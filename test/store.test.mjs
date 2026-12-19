// docs/state.feature, last feature: the saved state and the conversations, in
// this process, against a home made for the test.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'puente-store-test-'));
process.env.HOME = home;
process.env.USERPROFILE = home;
process.env.PUENTE_HOME = path.join(home, '.puente');
process.env.PUENTE_LANG = 'en';

let store;
before(async () => {
  store = await import('../server/store.mjs');
});
after(() => fsp.rm(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));

const dir = process.env.PUENTE_HOME;
const stateFile = path.join(dir, 'state.json');
const transcript = (id) => path.join(dir, 'transcripts', `${id}.jsonl`);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const posix = process.platform !== 'win32';

test('A first start has one workspace and saves for the owner only', () => {
  assert.equal(store.HOME, dir);
  assert.deepEqual(store.db.projects, []);
  assert.deepEqual(store.db.agents, []);
  assert.equal(store.db.models, null);
  assert.deepEqual(store.db.workspaces.map((w) => w.name), ['Main']);
  assert.match(store.db.workspaces[0].id, /^[0-9a-f]{10}$/);
  assert.notEqual(store.uid(), store.uid());
  assert.deepEqual(store.storeNotices(), []);
  // Nothing is written until something is saved.
  assert.equal(fs.existsSync(stateFile), false);
  store.flush();
  assert.deepEqual(JSON.parse(fs.readFileSync(stateFile, 'utf8')).workspaces.map((w) => w.name), ['Main']);
  if (posix) {
    assert.equal(fs.statSync(dir).mode & 0o777, 0o700);
    assert.equal(fs.statSync(path.join(dir, 'transcripts')).mode & 0o777, 0o700);
    assert.equal(fs.statSync(stateFile).mode & 0o777, 0o600);
  }
});

test('Saving is put off a moment and then happens once', async () => {
  store.flush();
  const before = fs.statSync(stateFile).mtimeMs;
  store.db.projects.push({ id: 'p1', name: 'shop' });
  store.save();
  store.db.projects.push({ id: 'p2', name: 'docs' });
  store.save();
  // Not yet: the save is a moment away.
  assert.deepEqual(JSON.parse(fs.readFileSync(stateFile, 'utf8')).projects, []);
  await wait(450);
  assert.deepEqual(JSON.parse(fs.readFileSync(stateFile, 'utf8')).projects.map((p) => p.id), ['p1', 'p2']);
  assert.ok(fs.statSync(stateFile).mtimeMs >= before);
  // The version it replaced is the copy.
  assert.deepEqual(JSON.parse(fs.readFileSync(`${stateFile}.bak`, 'utf8')).projects, []);
  // A flush takes the pending save with it: nothing is written a second time later.
  store.db.projects.pop();
  store.save();
  store.flush();
  const stamp = fs.readFileSync(stateFile, 'utf8');
  await wait(350);
  assert.equal(fs.readFileSync(stateFile, 'utf8'), stamp);
  assert.deepEqual(JSON.parse(stamp).projects.map((p) => p.id), ['p1']);
});

test('A conversation is read back in order, with later lines replacing earlier ones', async () => {
  assert.deepEqual(store.readTranscript('nobody'), []);
  store.appendTranscript('a1', { id: 'i1', kind: 'user', text: 'hello' });
  store.appendTranscript('a1', { id: 'i2', kind: 'tool', status: 'running' });
  store.appendTranscript('a1', { id: 'i3', kind: 'assistant', text: 'hi' });
  store.appendTranscript('a1', { id: 'i2', kind: 'tool', status: 'ok' });
  await wait(150);
  assert.deepEqual(store.readTranscript('a1'), [{ id: 'i1', kind: 'user', text: 'hello' }, { id: 'i2', kind: 'tool', status: 'ok' }, { id: 'i3', kind: 'assistant', text: 'hi' }]);
  assert.equal(fs.readFileSync(transcript('a1'), 'utf8').split('\n').filter(Boolean).length, 4);
  // Many at once still land in the order they were given.
  for (let i = 0; i < 200; i++) store.appendTranscript('a1b', { id: 'same', n: i });
  // Two hundred writes one after another take as long as the disk takes: wait for the last one, not for a fixed time.
  const written = () => (fs.existsSync(transcript('a1b')) ? fs.readFileSync(transcript('a1b'), 'utf8').split('\n').filter(Boolean).length : 0);
  for (let tries = 0; written() < 200 && tries < 200; tries++) await wait(50);
  assert.deepEqual(fs.readFileSync(transcript('a1b'), 'utf8').trim().split('\n').map((l) => JSON.parse(l).n), Array.from({ length: 200 }, (_, i) => i));
  assert.deepEqual(store.readTranscript('a1b'), [{ id: 'same', n: 199 }]);
});

test('A torn last line of a conversation is dropped', () => {
  fs.writeFileSync(transcript('a2'), '{"id":"i1","text":"whole"}\n\n{"id":"i2","text":"also whole"}\n{"id":"i3","text":"cut sh');
  assert.deepEqual(store.readTranscript('a2').map((i) => i.id), ['i1', 'i2']);
});

test('A conversation can be rewritten and deleted', async () => {
  store.writeTranscript('a3', [{ id: 'i1' }, { id: 'i2' }]);
  assert.equal(fs.readFileSync(transcript('a3'), 'utf8'), '{"id":"i1"}\n{"id":"i2"}\n');
  store.writeTranscript('a3', []);
  assert.equal(fs.readFileSync(transcript('a3'), 'utf8'), '');
  assert.deepEqual(store.readTranscript('a3'), []);
  store.deleteTranscript('a3');
  store.deleteTranscript('never-there');
  await wait(150);
  assert.equal(fs.existsSync(transcript('a3')), false);
});

test('What went wrong with a file is kept for the person and told as it happens', () => {
  let told = 0;
  store.onStoreNotice(() => told++);
  const quiet = console.error;
  const logged = [];
  console.error = (...args) => logged.push(args.join(' '));
  try {
    // Nothing to say about a file that was fine or simply not there.
    store.reportDamage({ state: 'ok', value: {} }, 'state.json', 'lost');
    store.reportDamage({ state: 'missing' }, 'state.json', 'lost');
    assert.equal(told, 0);
    store.reportDamage({ state: 'recovered', reason: 'damaged', kept: '/x/state.json.corrupt-2026', value: {} }, 'state.json', 'It is lost.');
    store.reportDamage({ state: 'lost', reason: 'damaged', kept: '/x/state.json.corrupt-2027' }, 'state.json', 'It is lost.');
    store.reportDamage({ state: 'lost', reason: 'unreadable', kept: '/x/state.json', locked: true }, 'state.json', 'It is lost.');
    store.reportDamage({ state: 'recovered', reason: 'gone', value: {} }, 'The channel file of project shop', 'It is lost.');
  } finally {
    console.error = quiet;
    store.onStoreNotice(() => {});
  }
  assert.equal(told, 4);
  const [recovered, lost, locked, gone] = store.storeNotices();
  assert.equal(recovered, 'state.json was damaged. The original is kept as state.json.corrupt-2026. Puente is using the copy from the save before it.');
  assert.equal(lost, 'state.json was damaged. The original is kept as state.json.corrupt-2027. It is lost.');
  assert.equal(locked, 'state.json could not be read. It is still in place as state.json, and Puente will not write over it: nothing of this is being saved until you move it. It is lost.');
  assert.equal(gone, 'The channel file of project shop was missing after an interrupted save. Puente is using the copy from the save before it.');
  assert.equal(logged.length, 4);
  assert.match(logged[0], /^\[store\] state\.json was damaged/);
  // What is handed out is a copy: the list itself cannot be emptied from outside.
  store.storeNotices().length = 0;
  assert.equal(store.storeNotices().length, 4);
  store.addStoreNotice('one more');
  assert.equal(store.storeNotices().at(-1), 'one more');
});
