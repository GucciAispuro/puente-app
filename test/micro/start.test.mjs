// Scenarios "The micro is off by default" and start/restart with micro.json.
import './fixtures/english.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startMicroFor } from '../../server/micro/start.mjs';
import { Decoder } from '../../server/micro/protocol.mjs';

const messages = (sent) => {
  const d = new Decoder();
  return sent.flatMap((r) => d.feed(r));
};

const tmpHome = () => fs.mkdtempSync(path.join(os.tmpdir(), 'micro-home-'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function fakeHelperFactory() {
  const made = [];
  const factory = () => {
    const handlers = {};
    const h = {
      sent: [],
      stopped: false,
      on: (ev, fn) => (handlers[ev] = fn),
      send: (r) => h.sent.push(r),
      stop: () => (h.stopped = true),
      emit: (ev, a) => handlers[ev]?.(a),
    };
    made.push(h);
    return h;
  };
  return { made, factory };
}

const surface = {
  agents: () => [{ id: 'a', projectId: 'p1', status: 'working' }],
  projects: () => [{ id: 'p1', name: 'Website' }],
  models: () => [],
  viewing: () => null,
};

test('Without micro.json the keyboard is not opened', () => {
  const { made, factory } = fakeHelperFactory();
  const m = startMicroFor({ surface, home: tmpHome(), platform: 'darwin', makeHelper: factory, log: () => {} });
  assert.equal(m.running(), false);
  assert.equal(made.length, 0);
  m.changed();
  m.stop();
});

test('With enabled true on macOS the keyboard is opened', () => {
  const home = tmpHome();
  fs.writeFileSync(path.join(home, 'micro.json'), JSON.stringify({ enabled: true }));
  const { made, factory } = fakeHelperFactory();
  const m = startMicroFor({ surface, home, platform: 'darwin', makeHelper: factory, log: () => {} });
  assert.equal(m.running(), true);
  assert.equal(made.length, 1);
  m.stop();
  assert.equal(made[0].stopped, true);
  assert.equal(m.running(), false);
});

test('Off macOS it says so once and opens nothing', () => {
  const home = tmpHome();
  fs.writeFileSync(path.join(home, 'micro.json'), JSON.stringify({ enabled: true }));
  const logs = [];
  const { made, factory } = fakeHelperFactory();
  const m = startMicroFor({ surface, home, platform: 'linux', makeHelper: factory, log: (l) => logs.push(l) });
  assert.equal(made.length, 0);
  assert.match(logs.join('\n'), /macOS/);
  m.stop();
});

test('An invalid configuration is logged and turns nothing on', () => {
  const home = tmpHome();
  fs.writeFileSync(path.join(home, 'micro.json'), JSON.stringify({ enabled: true, slots: ['Ghost'], extra: 1 }));
  const logs = [];
  const { made, factory } = fakeHelperFactory();
  const m = startMicroFor({ surface, home, platform: 'darwin', makeHelper: factory, log: (l) => logs.push(l) });
  assert.equal(made.length, 0);
  assert.match(logs.join('\n'), /micro\.json is not valid/);
  m.stop();
});

test('Warnings about empty keys are logged', () => {
  const home = tmpHome();
  fs.writeFileSync(path.join(home, 'micro.json'), JSON.stringify({ enabled: true, slots: ['Ghost'] }));
  const logs = [];
  const { factory } = fakeHelperFactory();
  const m = startMicroFor({ surface, home, platform: 'darwin', makeHelper: factory, log: (l) => logs.push(l) });
  assert.match(logs.join('\n'), /Ghost/);
  m.stop();
});

test('Many changes together repaint only once', async () => {
  const home = tmpHome();
  fs.writeFileSync(path.join(home, 'micro.json'), JSON.stringify({ enabled: true }));
  const { made, factory } = fakeHelperFactory();
  const agents = [{ id: 'a', projectId: 'p1', status: 'working' }];
  const m = startMicroFor({ surface: { ...surface, agents: () => agents }, home, platform: 'darwin', makeHelper: factory, log: () => {} });
  made[0].emit('connected', 'usb');
  const before = messages(made[0].sent).length;
  agents[0].status = 'waiting';
  m.changed();
  m.changed();
  m.changed();
  await sleep(150);
  assert.equal(messages(made[0].sent).length, before + 1);
  m.stop();
});

test('If micro.json changes, the micro restarts', async () => {
  const home = tmpHome();
  const file = path.join(home, 'micro.json');
  fs.writeFileSync(file, JSON.stringify({ enabled: true }));
  const { made, factory } = fakeHelperFactory();
  const m = startMicroFor({ surface, home, platform: 'darwin', makeHelper: factory, log: () => {}, watchMs: 20 });
  await sleep(50);
  fs.writeFileSync(file, JSON.stringify({ enabled: false }));
  fs.utimesSync(file, new Date(), new Date(Date.now() + 5000));
  for (let i = 0; i < 100 && !made[0].stopped; i++) await sleep(20);
  assert.equal(made[0].stopped, true);
  assert.equal(m.running(), false);
  m.stop();
});

const twoProjects = {
  ...surface,
  projects: () => [
    { id: 'p1', name: 'Website', pinned: true },
    { id: 'p2', name: 'Shop' },
  ],
};

test('status says whether the micro is on and what is on each key', () => {
  const home = tmpHome();
  const { factory } = fakeHelperFactory();
  const off = startMicroFor({ surface: twoProjects, home, platform: 'darwin', makeHelper: factory, log: () => {} });
  assert.deepEqual(off.status(), { enabled: false, slots: [] });
  off.stop();
  fs.writeFileSync(path.join(home, 'micro.json'), JSON.stringify({ enabled: true }));
  const on = startMicroFor({ surface: twoProjects, home, platform: 'darwin', makeHelper: factory, log: () => {} });
  assert.deepEqual(on.status(), { enabled: true, slots: ['p1', 'p2', null, null, null, null] });
  on.stop();
});

test('Assigning a project to a key saves micro.json, takes it off any other key and turns the micro on', async () => {
  const home = tmpHome();
  const file = path.join(home, 'micro.json');
  fs.writeFileSync(file, JSON.stringify({ enabled: true, slots: ['Website', 'Shop'], longPressMs: 800 }));
  const { made, factory } = fakeHelperFactory();
  const m = startMicroFor({ surface: twoProjects, home, platform: 'darwin', makeHelper: factory, log: () => {}, watchMs: 20 });
  m.assign('p1', 4);
  const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.deepEqual(saved.slots, [null, 'p2', null, null, 'p1', null]);
  assert.equal(saved.longPressMs, 800, 'the rest is kept');
  assert.deepEqual(m.status().slots, [null, 'p2', null, null, 'p1', null]);
  await sleep(120);
  assert.equal(made.length, 2, 'it restarts only once, not again because of the file watcher');
  m.stop();
});

test('Assigning without micro.json creates it turned on', () => {
  const home = tmpHome();
  const { made, factory } = fakeHelperFactory();
  const m = startMicroFor({ surface: twoProjects, home, platform: 'darwin', makeHelper: factory, log: () => {} });
  m.assign('p2', 0);
  const saved = JSON.parse(fs.readFileSync(path.join(home, 'micro.json'), 'utf8'));
  assert.equal(saved.enabled, true);
  assert.equal(saved.slots[0], 'p2');
  assert.equal(made.length, 1);
  m.stop();
});

test("Removing a project's key leaves it empty", () => {
  const home = tmpHome();
  fs.writeFileSync(path.join(home, 'micro.json'), JSON.stringify({ enabled: true, slots: ['p1', 'p2'] }));
  const { factory } = fakeHelperFactory();
  const m = startMicroFor({ surface: twoProjects, home, platform: 'darwin', makeHelper: factory, log: () => {} });
  m.assign('p2', null);
  assert.deepEqual(m.status().slots, ['p1', null, null, null, null, null]);
  m.stop();
});

test('Assigning with odd data touches nothing', () => {
  const home = tmpHome();
  const { factory } = fakeHelperFactory();
  const m = startMicroFor({ surface: twoProjects, home, platform: 'darwin', makeHelper: factory, log: () => {} });
  for (const [p, slot] of [['p1', 6], ['p1', -1], ['p1', 1.5], ['nobody', 0], ['p1', '2']]) assert.throws(() => m.assign(p, slot), /key must be between|project does not exist/);
  assert.equal(fs.existsSync(path.join(home, 'micro.json')), false);
  m.stop();
});

test('A broken micro.json is not overwritten when assigning', () => {
  const home = tmpHome();
  const file = path.join(home, 'micro.json');
  fs.writeFileSync(file, '{ broken');
  const { factory } = fakeHelperFactory();
  const m = startMicroFor({ surface: twoProjects, home, platform: 'darwin', makeHelper: factory, log: () => {} });
  assert.throws(() => m.assign('p1', 0), /micro\.json is not valid JSON/);
  assert.equal(fs.readFileSync(file, 'utf8'), '{ broken');
  m.stop();
});
