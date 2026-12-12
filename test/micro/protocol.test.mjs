// Scenarios from docs/micro.feature, feature "The keyboard's protocol".
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { encodeRequest, frame, Decoder, ALLOWED_METHODS } from '../../server/micro/protocol.mjs';

const body = (report) => {
  const start = report[0] === 0x06 ? 1 : 0;
  return report.subarray(start + 2, start + 2 + report[start + 1]).toString('utf8');
};

test('A command goes out in the full form and ends with a line feed', () => {
  const out = encodeRequest('device.status', {}, 7).toString('utf8');
  assert.ok(out.endsWith('\n'));
  assert.ok(!out.endsWith('\r\n'));
  assert.deepEqual(JSON.parse(out), { method: 'device.status', params: {}, id: 7 });
});

test('encodeRequest sends empty params when none are given', () => {
  assert.deepEqual(JSON.parse(encodeRequest('sys.version', undefined, 1).toString()), { method: 'sys.version', params: {}, id: 1 });
});

test('A long message is split into 63-byte reports over USB', () => {
  const payload = Buffer.from('x'.repeat(150));
  const reports = frame(payload, 'usb');
  assert.equal(reports.length, 3);
  for (const r of reports) {
    assert.equal(r.length, 63);
    assert.equal(r[0], 0x02);
  }
  assert.deepEqual(reports.map((r) => r[1]), [61, 61, 28]);
  assert.equal(reports.map(body).join(''), payload.toString());
  // The rest of the report is zeros.
  assert.ok(reports[2].subarray(2 + 28).every((b) => b === 0));
});

test('Over Bluetooth every report carries ID 6 in front', () => {
  const reports = frame(Buffer.from('hello\n'), 'ble');
  assert.equal(reports.length, 1);
  assert.equal(reports[0].length, 64);
  assert.equal(reports[0][0], 0x06);
  assert.equal(reports[0][1], 0x02);
  assert.equal(reports[0][2], 6);
  assert.equal(body(reports[0]), 'hello\n');
});

test('frame rejects an unknown transport', () => {
  assert.throws(() => frame(Buffer.from('x'), 'wifi'), /unknown transport/i);
});

test('frame of an empty message produces no reports', () => {
  assert.deepEqual(frame(Buffer.alloc(0), 'usb'), []);
});

test('Puente never sends commands outside the allowed list', () => {
  for (const m of ['sys.bootloader', 'fs.write', 'fs.delete', 'lights.preview', '']) {
    assert.throws(() => encodeRequest(m, {}, 1), /not allowed/);
  }
  assert.deepEqual([...ALLOWED_METHODS].sort(), ['device.status', 'sys.version', 'v.oai.thstatus']);
});

test('Messages split across several reports are read', () => {
  const msg = { id: 12, result: { version: '0.1.60-ai-micro-idf-nimble', battery: 94, filler: 'y'.repeat(80) } };
  const reports = frame(Buffer.from(JSON.stringify(msg) + '\n'), 'ble');
  assert.equal(reports.length, 3);
  const d = new Decoder();
  assert.deepEqual(d.feed(reports[0]), []);
  assert.deepEqual(d.feed(reports[1]), []);
  assert.deepEqual(d.feed(reports[2]), [msg]);
});

test('Messages ending in "\\n" or in "\\r\\n" are accepted', () => {
  const d = new Decoder();
  const a = d.feed(frame(Buffer.from('{"a":1}\n'), 'usb')[0]);
  const b = d.feed(frame(Buffer.from('{"b":2}\r\n'), 'usb')[0]);
  assert.deepEqual([...a, ...b], [{ a: 1 }, { b: 2 }]);
});

test('The decoder accepts reports with and without ID 6 in front', () => {
  const d = new Decoder();
  const bare = frame(Buffer.from('{"k":1}\n'), 'usb')[0];
  const withId = Buffer.concat([Buffer.from([0x06]), bare]);
  assert.deepEqual(d.feed(bare), [{ k: 1 }]);
  assert.deepEqual(d.feed(withId), [{ k: 1 }]);
});

test('The decoder ignores reports that are not from the data channel', () => {
  const d = new Decoder();
  assert.deepEqual(d.feed(Buffer.from([0x01, 0x05, 0x41])), []);
  assert.deepEqual(d.feed(Buffer.alloc(0)), []);
  assert.deepEqual(d.feed(Buffer.from([0x06])), []);
});

test('The decoder drops lines that are not JSON or not objects', () => {
  const d = new Decoder();
  const out = d.feed(frame(Buffer.from('junk\n[1,2]\n42\n{"ok":1}\n'), 'usb')[0]);
  assert.deepEqual(out, [{ ok: 1 }]);
});

test('The decoder trims a length larger than what fits', () => {
  const d = new Decoder();
  const r = Buffer.alloc(63);
  r[0] = 0x02;
  r[1] = 200; // a lie: 200 bytes do not fit
  Buffer.from('{"x":1}\n').copy(r, 2);
  assert.deepEqual(d.feed(r), [{ x: 1 }]);
});

test('A message that starts with {"method" discards what was incomplete before it', () => {
  const d = new Decoder();
  d.feed(frame(Buffer.from('{"id":3,"res'), 'usb')[0]);
  const out = d.feed(frame(Buffer.from('{"method":"v.oai.hid","params":{"k":"AG00","act":1}}\n'), 'usb')[0]);
  assert.deepEqual(out, [{ method: 'v.oai.hid', params: { k: 'AG00', act: 1 } }]);
});

test('The buffer does not grow without limit if an end of line never arrives', () => {
  const d = new Decoder();
  const chunk = frame(Buffer.from('a'.repeat(61)), 'usb')[0];
  for (let i = 0; i < 300; i++) d.feed(chunk);
  assert.ok(d.pending() <= 8192);
});
