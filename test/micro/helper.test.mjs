// The helper process: it starts, speaks JSON lines, restarts if it crashes and stops with stop().
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startHelper, parseHelperLine } from '../../server/micro/helper.mjs';

const fake = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'fake-helper.mjs');

const waitFor = (fn, ms = 3000) =>
  new Promise((resolve, reject) => {
    const t0 = Date.now();
    const tick = () => {
      if (fn()) return resolve();
      if (Date.now() - t0 > ms) return reject(new Error('timed out'));
      setTimeout(tick, 10);
    };
    tick();
  });

test('parseHelperLine understands every message from the helper', () => {
  assert.deepEqual(parseHelperLine('{"t":"connected","transport":"ble"}'), { event: 'connected', arg: 'ble' });
  assert.deepEqual(parseHelperLine('{"t":"connected","transport":"Bluetooth Low Energy"}'), { event: 'connected', arg: 'ble' });
  assert.deepEqual(parseHelperLine('{"t":"connected","transport":"USB"}'), { event: 'connected', arg: 'usb' });
  assert.deepEqual(parseHelperLine('{"t":"disconnected"}'), { event: 'disconnected', arg: undefined });
  assert.deepEqual(parseHelperLine('{"t":"in","hex":"0602"}'), { event: 'report', arg: Buffer.from([6, 2]) });
  assert.deepEqual(parseHelperLine('{"t":"error","message":"x"}'), { event: 'error', arg: 'x' });
  for (const bad of ['', 'nothing', '[]', '{"t":"in","hex":"zz"}', '{"t":"in"}', '{"t":"other"}', 'null']) assert.equal(parseHelperLine(bad), null, bad);
});

test('The helper connects, sends reports and receives them', async () => {
  const seen = [];
  const h = startHelper({ command: process.execPath, args: [fake], log: () => {} });
  h.on('connected', (t) => seen.push(['connected', t]));
  h.on('report', (b) => seen.push(['report', b.toString('hex')]));
  h.on('disconnected', () => seen.push(['disconnected']));
  await waitFor(() => seen.length >= 1);
  h.send(Buffer.from([0x02, 0x01, 0x0a]));
  h.send(Buffer.from([0xff]));
  await waitFor(() => seen.length >= 3);
  h.stop();
  assert.deepEqual(seen, [['connected', 'usb'], ['report', '02010a'], ['report', 'ff'], ['disconnected']].slice(0, seen.length));
});

test('If the helper crashes, it is logged and restarted', async () => {
  const logs = [];
  let errors = 0;
  const h = startHelper({ command: process.execPath, args: [fake], env: { FAKE_MODE: 'crash' }, log: (m) => logs.push(m), backoffMs: [20, 20] });
  h.on('error', () => errors++);
  await waitFor(() => errors >= 2);
  h.stop();
  assert.match(logs.join('\n'), /restarting in 20 ms/);
});

test('If the binary does not exist, it is logged once and not retried', async () => {
  const logs = [];
  const h = startHelper({ command: '/does/not/exist/micro-helper', args: [], log: (m) => logs.push(m), backoffMs: [10] });
  await waitFor(() => logs.length >= 1);
  await new Promise((r) => setTimeout(r, 80));
  h.stop();
  assert.equal(logs.filter((l) => /is not at/.test(l)).length, 1);
});

test('Sending with the helper stopped does not throw', () => {
  const h = startHelper({ command: process.execPath, args: [fake], log: () => {} });
  h.stop();
  h.stop();
  assert.doesNotThrow(() => h.send(Buffer.from([1])));
});

test('The helper presses and releases the fn key, and no other', async () => {
  const seen = [];
  const h = startHelper({ command: process.execPath, args: [fake], log: () => {} });
  h.on('error', (m) => seen.push(m));
  h.on('connected', () => {
    h.key('cmd', true);
    h.key('fn', true);
    h.key('fn', false);
  });
  await waitFor(() => seen.length >= 2);
  h.stop();
  assert.deepEqual(seen, ['key fn true', 'key fn false']);
  assert.doesNotThrow(() => h.key('fn', true));
});
