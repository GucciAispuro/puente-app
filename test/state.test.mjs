// docs/state.feature: the files Puente keeps its state in, against a real
// Puente started on a home folder prepared for each case, and the reading
// and writing on their own.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { after, test } from 'node:test';
import { DIR_MODE, FILE_MODE, privateDir, readJson, tighten, writeJson } from '../server/safefile.mjs';
import { FAST, live, WIN, hello, startPuente, tempDir } from './helpers/puente.mjs';

const made = [];
const newHome = () => {
  const dir = tempDir('state');
  made.push(dir);
  fs.mkdirSync(path.join(dir, '.puente'), { recursive: true });
  return dir;
};
after(() => Promise.all(made.map((d) => fsp.rm(d, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }))));

const posix = { skip: WIN ? 'Windows has no such file modes' : false };
// As root nothing is unreadable, so the case cannot be set up.
const canDeny = { skip: WIN || process.getuid?.() === 0 ? 'this user can read every file' : false };
const mode = (file) => fs.statSync(file).mode & 0o777;
const state = (projects) => JSON.stringify({ workspaces: [{ id: 'w1', name: 'Main' }], projects, agents: [], models: null });
const project = (dir, name = 'shop') => ({ id: 'p1', name, path: dir, workspaceId: 'w1' });
const TRUNCATED = '{"workspaces":[{"id":"w1","name":"Main"}],"projects":[{"id":"p1","na';
const aside = (dir, base, label) => fs.readdirSync(dir).filter((f) => f.startsWith(`${base}.${label}-`));

/** Start on that home, read what the interface is told, close so it saves, and answer with both. */
async function session(home) {
  const p = await startPuente({ home });
  try {
    return await hello(p.port);
  } finally {
    await p.close();
  }
}

live('A truncated state file with a good copy is recovered from the copy', async () => {
  const home = newHome();
  const dir = path.join(home, '.puente');
  fs.writeFileSync(path.join(dir, 'state.json'), TRUNCATED);
  fs.writeFileSync(path.join(dir, 'state.json.bak'), state([project(home)]));
  const seen = await session(home);
  assert.deepEqual(seen.projects.map((p) => p.name), ['shop']);
  assert.equal(seen.notices.length, 1);
  assert.match(seen.notices[0], /state\.json/);
  assert.match(seen.notices[0], /copy/);
  const kept = aside(dir, 'state.json', 'corrupt');
  assert.equal(kept.length, 1);
  assert.equal(fs.readFileSync(path.join(dir, kept[0]), 'utf8'), TRUNCATED);
  // What it saved on closing is the recovered state, not an empty one. (Windows ends a process without letting it save.)
  if (!WIN) assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, 'state.json'), 'utf8')).projects.map((p) => p.name), ['shop']);
});

live('A truncated state file without a copy is kept and Puente starts empty', async () => {
  const home = newHome();
  const dir = path.join(home, '.puente');
  fs.writeFileSync(path.join(dir, 'state.json'), TRUNCATED);
  const seen = await session(home);
  assert.deepEqual(seen.projects, []);
  assert.equal(seen.notices.length, 1);
  assert.match(seen.notices[0], /corrupt-/);
  const kept = aside(dir, 'state.json', 'corrupt');
  assert.equal(kept.length, 1);
  assert.equal(fs.readFileSync(path.join(dir, kept[0]), 'utf8'), TRUNCATED);
  // The save on closing did not touch it.
  assert.equal(fs.readFileSync(path.join(dir, kept[0]), 'utf8'), TRUNCATED);
});

live('No state file is a first start', async () => {
  const home = newHome();
  const seen = await session(home);
  assert.deepEqual(seen.projects, []);
  assert.deepEqual(seen.notices, []);
  assert.deepEqual(aside(path.join(home, '.puente'), 'state.json', 'corrupt'), []);
});

live('A state file its owner cannot read is made readable and used', canDeny, async () => {
  const home = newHome();
  const dir = path.join(home, '.puente');
  const file = path.join(dir, 'state.json');
  fs.writeFileSync(file, state([project(home)]));
  fs.chmodSync(file, 0o000);
  const seen = await session(home);
  // Its owner can give the permission back, and narrowing the folder on start does.
  assert.deepEqual(seen.projects.map((p) => p.name), ['shop']);
  assert.deepEqual(seen.notices, []);
  assert.deepEqual(aside(dir, 'state.json', 'unreadable'), []);
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')).projects.map((p) => p.name), ['shop']);
});

live('Every save keeps the version it replaces', { skip: WIN ? 'Windows ends a process without letting it save on closing' : false }, async () => {
  const home = newHome();
  const dir = path.join(home, '.puente');
  fs.writeFileSync(path.join(dir, 'state.json'), state([project(home, 'first')]));
  await session(home);
  const bak = JSON.parse(fs.readFileSync(path.join(dir, 'state.json.bak'), 'utf8'));
  assert.deepEqual(bak.projects.map((p) => p.name), ['first']);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, 'state.json'), 'utf8')).projects.map((p) => p.name), ['first']);
});

live('A state file that is valid JSON but not a state is treated as damaged', async () => {
  const home = newHome();
  const dir = path.join(home, '.puente');
  fs.writeFileSync(path.join(dir, 'state.json'), '[1,2,3]');
  const seen = await session(home);
  assert.equal(seen.notices.length, 1);
  assert.equal(aside(dir, 'state.json', 'corrupt').length, 1);
  assert.ok(Array.isArray(seen.projects));
});

const channel = (claims) => JSON.stringify({ posts: [], claims, read: {} });
const claim = { id: 'k1', agentId: 'a1', name: 'Auth work', what: 'login', paths: ['src/auth/**'], ts: 1 };

live('A damaged channel file with a good copy keeps its claims', async () => {
  const home = newHome();
  const dir = path.join(home, '.puente');
  fs.writeFileSync(path.join(dir, 'state.json'), state([project(home)]));
  fs.mkdirSync(path.join(dir, 'channels'));
  fs.writeFileSync(path.join(dir, 'channels', 'p1.json'), '{"posts":[],"claims":[{"id":"k1","age');
  fs.writeFileSync(path.join(dir, 'channels', 'p1.json.bak'), channel([claim]));
  const seen = await session(home);
  assert.deepEqual(seen.channels.p1.claims.map((k) => k.what), ['login']);
  assert.equal(seen.notices.length, 1);
  assert.match(seen.notices[0], /shop/);
  assert.equal(aside(path.join(dir, 'channels'), 'p1.json', 'corrupt').length, 1);
});

live('A damaged channel file without a copy is kept and the loss is said', async () => {
  const home = newHome();
  const dir = path.join(home, '.puente');
  fs.writeFileSync(path.join(dir, 'state.json'), state([project(home)]));
  fs.mkdirSync(path.join(dir, 'channels'));
  const broken = '{"posts":[],"claims":[{"id":"k1","age';
  fs.writeFileSync(path.join(dir, 'channels', 'p1.json'), broken);
  const seen = await session(home);
  // A channel with nothing in it is not sent at all.
  assert.deepEqual(seen.channels.p1?.claims ?? [], []);
  assert.equal(seen.notices.length, 1);
  assert.match(seen.notices[0], /shop/);
  assert.match(seen.notices[0], /claims/i);
  const kept = aside(path.join(dir, 'channels'), 'p1.json', 'corrupt');
  assert.equal(kept.length, 1);
  assert.equal(fs.readFileSync(path.join(dir, 'channels', kept[0]), 'utf8'), broken);
});

live('A new home folder is created for the owner only', posix, async () => {
  const home = tempDir('fresh');
  made.push(home);
  await session(home);
  const dir = path.join(home, '.puente');
  assert.equal(mode(dir), 0o700);
  assert.equal(mode(path.join(dir, 'state.json')), 0o600);
  assert.equal(mode(path.join(dir, 'transcripts')), 0o700);
});

live('A home folder left open by an earlier version is narrowed', posix, async () => {
  const home = newHome();
  const dir = path.join(home, '.puente');
  fs.chmodSync(dir, 0o755);
  fs.writeFileSync(path.join(dir, 'state.json'), state([]), { mode: 0o644 });
  fs.chmodSync(path.join(dir, 'state.json'), 0o644);
  fs.mkdirSync(path.join(dir, 'transcripts'), { mode: 0o755 });
  fs.writeFileSync(path.join(dir, 'transcripts', 'a1.jsonl'), '{}\n', { mode: 0o644 });
  fs.chmodSync(path.join(dir, 'transcripts', 'a1.jsonl'), 0o644);
  fs.mkdirSync(path.join(dir, 'worktrees', 'shop-abc'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'worktrees', 'shop-abc', 'run.sh'), '#!/bin/sh\n');
  fs.chmodSync(path.join(dir, 'worktrees', 'shop-abc', 'run.sh'), 0o755);
  await session(home);
  assert.equal(mode(dir), 0o700);
  assert.equal(mode(path.join(dir, 'state.json')), 0o600);
  assert.equal(mode(path.join(dir, 'transcripts')), 0o700);
  assert.equal(mode(path.join(dir, 'transcripts', 'a1.jsonl')), 0o600);
  // A checkout of the person's repository keeps the modes git gave it.
  assert.equal(mode(path.join(dir, 'worktrees', 'shop-abc', 'run.sh')), 0o755);
});

// ---- reading and writing on their own ----------------------------------------

const isState = (v) => !Array.isArray(v) && Array.isArray(v.projects ?? []);
const scratch = () => {
  const dir = tempDir('safefile');
  made.push(dir);
  return path.join(dir, 'state.json');
};

test('readJson tells a file that is not there from one that cannot be used', () => {
  const file = scratch();
  assert.deepEqual(readJson(file), { state: 'missing', value: undefined });
  fs.writeFileSync(file, '{"projects":[1]}');
  assert.deepEqual(readJson(file, { valid: isState }), { state: 'ok', value: { projects: [1] } });
  assert.deepEqual(readJson(file), { state: 'ok', value: { projects: [1] } });
});

test('readJson sets a damaged file aside under a dated name and uses the copy', () => {
  const file = scratch();
  fs.writeFileSync(file, '{"projects":[1');
  fs.writeFileSync(`${file}.bak`, '{"projects":[2]}');
  const now = Date.UTC(2026, 0, 2, 3, 4, 5, 6);
  const r = readJson(file, { valid: isState, now });
  assert.equal(r.state, 'recovered');
  assert.equal(r.reason, 'damaged');
  assert.equal(r.locked, false);
  assert.deepEqual(r.value, { projects: [2] });
  assert.equal(r.kept, `${file}.corrupt-2026-01-02T03-04-05-006Z`);
  assert.equal(fs.readFileSync(r.kept, 'utf8'), '{"projects":[1');
  assert.equal(fs.existsSync(file), false);
  // A second damaged file at the same instant does not replace the first.
  fs.writeFileSync(file, 'again');
  const second = readJson(file, { valid: isState, now });
  assert.equal(second.kept, `${file}.corrupt-2026-01-02T03-04-05-006Z-2`);
  fs.writeFileSync(file, 'third');
  assert.equal(readJson(file, { valid: isState, now }).kept, `${file}.corrupt-2026-01-02T03-04-05-006Z-3`);
  assert.equal(fs.readFileSync(r.kept, 'utf8'), '{"projects":[1');
});

test('readJson without a usable copy says the content is lost and still keeps the original', () => {
  for (const backup of [undefined, '{"projects":', '[1]', 'null', '"text"', '7']) {
    const file = scratch();
    fs.writeFileSync(file, 'not json');
    if (backup !== undefined) fs.writeFileSync(`${file}.bak`, backup);
    const r = readJson(file, { valid: isState });
    assert.equal(r.state, 'lost', String(backup));
    assert.equal(r.value, undefined);
    assert.equal(fs.readFileSync(r.kept, 'utf8'), 'not json');
  }
});

test('readJson treats JSON of the wrong shape as damaged', () => {
  for (const text of ['[1,2]', 'null', '"x"', '3', '{"projects":"none"}']) {
    const file = scratch();
    fs.writeFileSync(file, text);
    const r = readJson(file, { valid: isState });
    assert.equal(r.state, 'lost', text);
    assert.equal(r.reason, 'damaged');
    assert.equal(fs.readFileSync(r.kept, 'utf8'), text);
  }
});

test('readJson uses the copy when a save was cut short and the file is gone', () => {
  const file = scratch();
  fs.writeFileSync(`${file}.bak`, '{"projects":[3]}');
  assert.deepEqual(readJson(file, { valid: isState }), { state: 'recovered', value: { projects: [3] }, reason: 'gone' });
  // A damaged copy and no file is the same as nothing.
  fs.writeFileSync(`${file}.bak`, '{');
  assert.deepEqual(readJson(file, { valid: isState }), { state: 'missing', value: undefined });
});

test('A state file that cannot be read or repaired is kept and not written over', canDeny, () => {
  const file = scratch();
  fs.writeFileSync(file, '{"projects":[4]}');
  fs.chmodSync(file, 0o000);
  const r = readJson(file, { valid: isState, now: 0 });
  assert.equal(r.state, 'lost');
  assert.equal(r.reason, 'unreadable');
  assert.equal(r.locked, false);
  assert.match(r.kept, /\.unreadable-1970-01-01T00-00-00-000Z$/);
  fs.chmodSync(r.kept, 0o600);
  assert.equal(fs.readFileSync(r.kept, 'utf8'), '{"projects":[4]}');

  // In a folder where nothing can be renamed, it stays, and the caller is told not to write there.
  const stuck = scratch();
  fs.writeFileSync(stuck, '{"projects":[5]}');
  fs.writeFileSync(`${stuck}.bak`, '{"projects":[6]}');
  fs.chmodSync(stuck, 0o000);
  fs.chmodSync(path.dirname(stuck), 0o500);
  try {
    const held = readJson(stuck, { valid: isState });
    assert.equal(held.locked, true);
    assert.equal(held.kept, stuck);
    assert.equal(held.state, 'recovered');
    assert.deepEqual(held.value, { projects: [6] });
    assert.equal(fs.existsSync(stuck), true);
  } finally {
    fs.chmodSync(path.dirname(stuck), 0o700);
  }
});

test('writeJson replaces the file in one step and keeps the earlier version as the copy', () => {
  const file = scratch();
  writeJson(file, '{"n":1}');
  assert.equal(fs.readFileSync(file, 'utf8'), '{"n":1}');
  assert.equal(fs.existsSync(`${file}.bak`), false);
  writeJson(file, '{"n":2}');
  assert.equal(fs.readFileSync(file, 'utf8'), '{"n":2}');
  assert.equal(fs.readFileSync(`${file}.bak`, 'utf8'), '{"n":1}');
  writeJson(file, '{"n":3}');
  assert.equal(fs.readFileSync(`${file}.bak`, 'utf8'), '{"n":2}');
  assert.equal(fs.existsSync(`${file}.tmp`), false);
});

test('writeJson writes for the owner only, even over a temporary file left open', posix, () => {
  const file = scratch();
  fs.writeFileSync(`${file}.tmp`, 'left behind', { mode: 0o644 });
  fs.chmodSync(`${file}.tmp`, 0o644);
  writeJson(file, '{}');
  assert.equal(mode(file), FILE_MODE);
});

test('writeJson does not hide a failure to keep the copy', posix, () => {
  const file = scratch();
  writeJson(file, '{"n":1}');
  // A folder where the copy should go: the rename fails with something other than "not there".
  fs.mkdirSync(`${file}.bak`);
  fs.writeFileSync(path.join(`${file}.bak`, 'x'), '');
  assert.throws(() => writeJson(file, '{"n":2}'));
  assert.equal(fs.readFileSync(file, 'utf8'), '{"n":1}');
});

test('privateDir makes a folder for the owner only and narrows one that was open', posix, () => {
  const dir = path.join(path.dirname(scratch()), 'a', 'b');
  privateDir(dir);
  assert.equal(mode(dir), DIR_MODE);
  fs.chmodSync(dir, 0o755);
  privateDir(dir);
  assert.equal(mode(dir), DIR_MODE);
});

test('tighten narrows the folder, its files and the named folders, and nothing else', posix, () => {
  const home = path.dirname(scratch());
  fs.chmodSync(home, 0o755);
  const put = (rel, m) => {
    const file = path.join(home, rel);
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o755 });
    fs.chmodSync(path.dirname(file), 0o755);
    fs.writeFileSync(file, 'x');
    fs.chmodSync(file, m);
    return file;
  };
  const top = put('mcp.json', 0o644);
  const deep = put('transcripts/sub/a.jsonl', 0o664);
  const fine = put('channels/p.json', 0o600);
  const theirs = put('worktrees/repo/run.sh', 0o755);
  fs.chmodSync(path.join(home, 'channels'), 0o700);
  fs.symlinkSync(theirs, path.join(home, 'link'));
  const changed = tighten(home, ['transcripts', 'channels', 'not-there']);
  assert.equal(mode(home), 0o700);
  assert.equal(mode(top), 0o600);
  assert.equal(mode(path.join(home, 'transcripts')), 0o700);
  assert.equal(mode(path.join(home, 'transcripts', 'sub')), 0o700);
  assert.equal(mode(deep), 0o600);
  assert.equal(mode(fine), 0o600);
  assert.equal(mode(theirs), 0o755);
  assert.equal(mode(path.join(home, 'worktrees')), 0o755);
  // home, mcp.json, transcripts, sub, a.jsonl: five things changed; the ones already narrow are not counted.
  assert.equal(changed, 5);
  assert.equal(tighten(home, ['transcripts', 'channels']), 0);
  assert.equal(tighten(path.join(home, 'nowhere'), ['x']), 0);
});
