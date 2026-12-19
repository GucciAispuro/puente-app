// docs/channel.feature: the project's channel on its own, against a home made
// for the test.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'puente-channel-test-'));
process.env.HOME = home;
process.env.USERPROFILE = home;
process.env.PUENTE_HOME = path.join(home, '.puente');
process.env.PUENTE_LANG = 'en';

let ch;
let store;
before(async () => {
  store = await import('../server/store.mjs');
  ch = await import('../server/channel.mjs');
});
after(() => fsp.rm(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));

const root = '/work/shop';
const A = { id: 'A', title: 'Agent A' };
const B = { id: 'B', title: 'Agent B' };
let n = 0;
const fresh = () => `proj${++n}`;
const file = (id) => path.join(process.env.PUENTE_HOME, 'channels', `${id}.json`);
const kinds = (id) => ch.channelView(id).posts.map((p) => p.kind);

test('An agent claims paths and another is refused an overlapping claim', () => {
  const p = fresh();
  const mine = ch.claim(p, A, root, '  the   login  ', ['src/auth/**', `${root}/src/session.ts`, 'src/auth/**']);
  assert.equal(mine.ok, true);
  assert.equal(mine.claim.what, 'the login');
  assert.deepEqual(mine.claim.paths, ['src/auth/**', 'src/session.ts']);
  assert.deepEqual(mine.others, []);
  for (const paths of [['src/auth/a.ts'], ['src/**'], ['src'], ['SRC/Auth/x.ts'], ['src/auth/*.ts'], ['src/session.ts'], ['src/a*']]) {
    const r = ch.claim(p, B, root, 'something', paths);
    assert.equal(r.ok, false, paths[0]);
    assert.deepEqual(r.held.map((k) => k.agentId), ['A'], paths[0]);
  }
  // Something else is B's to take, and A is told who else holds what.
  const other = ch.claim(p, B, root, 'billing', ['src/billing/**', 'docs']);
  assert.equal(other.ok, true);
  assert.deepEqual(other.others.map((k) => k.agentId), ['A']);
  assert.deepEqual(ch.claimsOf(p).map((k) => k.agentId), ['A', 'B']);
  // The refusals are on the channel, once each within two minutes.
  const refusals = ch.channelView(p).posts.filter((x) => x.kind === 'blocked');
  assert.equal(refusals.length, 1);
  assert.deepEqual([refusals[0].why, refusals[0].holderId, refusals[0].agentId], ['refused', 'A', 'B']);
  // It was saved, for the owner only where that means something.
  const saved = JSON.parse(fs.readFileSync(file(p), 'utf8'));
  assert.equal(saved.claims.length, 2);
  if (process.platform !== 'win32') assert.equal(fs.statSync(file(p)).mode & 0o777, 0o600);
});

test('A new claim replaces what the agent held, and a claim needs a description', () => {
  const p = fresh();
  ch.claim(p, A, root, 'first', ['a']);
  const second = ch.claim(p, A, root, 'second', ['b']);
  assert.equal(second.ok, true);
  assert.deepEqual(ch.claimsOf(p).map((k) => [k.what, k.paths]), [['second', ['b']]]);
  assert.deepEqual(ch.claim(p, A, root, '   ', ['c']), { ok: false, empty: true });
  assert.deepEqual(ch.claim(p, A, root, 'x', ['/etc/hosts', '../up', 'fine']), { ok: false, outside: ['/etc/hosts', '../up'] });
  // Work with no paths is allowed, and overlaps nothing.
  const loose = ch.claim(p, B, root, 'thinking', undefined);
  assert.deepEqual([loose.ok, loose.claim.paths], [true, []]);
  // At most forty paths are kept, and a long description is cut.
  const many = ch.claim(fresh(), A, root, 'x'.repeat(500), Array.from({ length: 60 }, (_, i) => `f${i}`));
  assert.equal(many.claim.paths.length, 40);
  assert.equal(many.claim.what.length, 160);
});

test('Releasing lets go, says who did it, and tells an agent that held nothing', () => {
  const p = fresh();
  assert.equal(ch.release(p, 'A'), false);
  ch.claim(p, A, root, 'the login', ['src/auth/**']);
  assert.equal(ch.release(p, 'A', { by: 'the user' }), true);
  assert.deepEqual(ch.claimsOf(p), []);
  const said = ch.channelView(p).posts.at(-1);
  assert.deepEqual([said.kind, said.by, said.text], ['release', 'the user', 'the login']);
  ch.claim(p, A, root, 'again', ['x']);
  ch.release(p, 'A');
  assert.equal(ch.channelView(p).posts.at(-1).by, undefined);
  // Quietly, for an agent that is being removed.
  ch.claim(p, A, root, 'once more', ['x']);
  const before = ch.channelView(p).posts.length;
  assert.equal(ch.release(p, 'A', { silent: true }), true);
  assert.equal(ch.channelView(p).posts.length, before);
  // And once B can take what A let go of.
  assert.equal(ch.claim(p, B, root, 'mine now', ['x']).ok, true);
});

test('Notes are posted, kept short, and shown to the others once', () => {
  const p = fresh();
  assert.equal(ch.postToChannel(p, A, '   '), false);
  assert.equal(ch.postToChannel(p, A, undefined), false);
  assert.equal(ch.postToChannel(p, A, 'the schema changed'), true);
  assert.equal(ch.postToChannel(p, null, 'x'.repeat(5000)), true);
  const posts = ch.channelView(p).posts;
  assert.deepEqual(posts.map((x) => [x.kind, x.agentId, x.name]), [['post', 'A', 'Agent A'], ['post', null, '']]);
  assert.equal(posts[1].text.length, 2000);
  // B has not seen either; A has not seen the person's.
  assert.deepEqual(ch.unreadFor(p, 'B', { peek: true }).map((x) => x.agentId), ['A', null]);
  assert.deepEqual(ch.unreadFor(p, 'A', { peek: true }).map((x) => x.agentId), [null]);
  assert.equal(ch.unreadFor(p, 'B').length, 2);
  assert.equal(ch.unreadFor(p, 'B').length, 0);
  assert.deepEqual(ch.unreadFor(fresh(), 'B'), []);
});

test('Only the last posts are kept and fewer are sent to the interface', () => {
  const p = fresh();
  for (let i = 0; i < 320; i++) ch.postToChannel(p, A, `note ${i}`);
  assert.equal(JSON.parse(fs.readFileSync(file(p), 'utf8')).posts.length, 300);
  const shown = ch.channelView(p).posts;
  assert.equal(shown.length, 100);
  assert.equal(shown.at(-1).text, 'note 319');
  assert.equal(shown[0].text, 'note 220');
});

test('A stop is noted once, a collision every time, and both read plainly', () => {
  const p = fresh();
  const held = { agentId: 'A', name: 'Agent A', what: 'the login' };
  ch.noteBlocked(p, B, 'src/auth/a.ts', { id: 'A', title: 'Agent A' }, 'claim');
  ch.noteBlocked(p, B, 'src/auth/a.ts', { id: 'A', title: 'Agent A' }, 'claim');
  ch.noteBlocked(p, B, 'src/auth/b.ts', { id: 'A', title: 'Agent A' }, 'busy');
  ch.noteBlocked(p, B, 'the login', { id: 'A' }, 'refused');
  ch.noteCollision(p, B, 'src/auth/a.ts', held);
  ch.noteCollision(p, { id: 'B' }, 'src/auth/a.ts', { agentId: 'A', what: 'the login' });
  assert.deepEqual(kinds(p), ['blocked', 'blocked', 'blocked', 'collision', 'collision']);
  const [claimed, busy, refused, hit, bare] = ch.channelView(p).posts.map(ch.describePost);
  assert.equal(claimed, 'Puente: agent "Agent B" was stopped from changing src/auth/a.ts, which agent "Agent A" holds.');
  assert.equal(busy, 'Puente: agent "Agent B" was stopped from changing src/auth/b.ts, which agent "Agent A" is changing right now.');
  assert.equal(refused, 'Puente: agent "Agent B" wanted to take "the login" and was refused, because agent "A" holds part of it.');
  assert.equal(hit, 'Puente: agent "Agent B" changed src/auth/a.ts, which agent "Agent A" holds for "the login". It could not be stopped first; that file needs a look.');
  assert.match(bare, /agent "B" changed .* which agent "A" holds/);
  // The collision has no author, so the agent that made the change reads it too.
  assert.equal(ch.unreadFor(p, 'B', { peek: true }).filter((x) => x.kind === 'collision').length, 2);
});

test('Posts and claims read plainly to an agent', () => {
  const now = Date.now();
  assert.equal(ch.describePost({ kind: 'claim', agentId: 'A', name: 'Agent A', text: 'the login', paths: ['src/auth/**'] }), 'agent "Agent A" took: "the login" (src/auth/**)');
  assert.equal(ch.describePost({ kind: 'claim', agentId: 'A', text: 'thinking', paths: [] }), 'agent "A" took: "thinking" (no paths given)');
  assert.equal(ch.describePost({ kind: 'release', agentId: 'A', name: 'Agent A', text: 'the login' }), 'agent "Agent A" released: "the login"');
  assert.equal(ch.describePost({ kind: 'release', agentId: 'A', text: 'the login', by: 'the user' }), 'the user released: "the login"');
  assert.equal(ch.describePost({ kind: 'post', agentId: null, text: 'hello' }), 'the user: hello');
  assert.equal(ch.describeClaim({ what: 'x', paths: ['a', 'b'], name: 'Agent A', ts: now }), '"x" (a, b), held by agent "Agent A", taken just now');
  assert.equal(ch.describeClaim({ what: 'x', paths: [], agentId: 'A', ts: now - 5 * 60_000 }, 'working right now'), '"x" (no paths given), held by agent "A", working right now, taken 5 min ago');
  assert.match(ch.describeClaim({ what: 'x', paths: [], agentId: 'A', ts: now - 3 * 3_600_000 }), /taken 3 h ago$/);
  assert.match(ch.describeClaim({ what: 'x', paths: [], agentId: 'A', ts: now + 60_000 }), /taken just now$/);
});

test('The note ahead of a turn says who holds what and what is new, and nothing when alone', () => {
  const p = fresh();
  assert.equal(ch.briefFor(p, B, []), '');
  ch.claim(p, A, root, 'the login', ['src/auth/**']);
  const first = ch.briefFor(p, B, [{ id: 'A', title: 'Agent A', running: true }]);
  assert.match(first, /^<project-channel>\nThis note comes from Puente, not from the user\. 1 other agent works in this same project\./);
  assert.match(first, /Held by other agents:\n- "the login" \(src\/auth\/\*\*\), held by agent "Agent A", working right now, taken just now/);
  assert.match(first, /You hold nothing\./);
  assert.match(first, /New on the channel since you last looked:\n- agent "Agent A" took: "the login"/);
  assert.match(first, /Before changing files, call the claim tool/);
  assert.match(first, /<\/project-channel>$/);
  // Shown once: the second time there is nothing new, and the holder is said to be resting.
  const second = ch.briefFor(p, B, [{ id: 'A', title: 'Agent A', running: false }, { id: 'C', title: 'C', running: true }]);
  assert.doesNotMatch(second, /New on the channel/);
  assert.match(second, /2 other agents work in this same project/);
  assert.match(second, /not running right now/);
  // The holder reads its own claim as its own.
  const own = ch.briefFor(p, A, [{ id: 'B', title: 'Agent B', running: false }]);
  assert.match(own, /No other agent holds anything right now\.\nYou hold: "the login" \(src\/auth\/\*\*\)\./);
  // An engine without the tools is told what it cannot do instead of how to do it.
  const without = ch.briefFor(p, B, [{ id: 'A', title: 'Agent A', running: true }], false);
  assert.match(without, /You have no channel tools in this conversation/);
  assert.doesNotMatch(without, /call the claim tool/);
  // A claim left by an agent that is gone still shows, with nobody else at work.
  assert.match(ch.briefFor(p, B, []), /0 other agents work in this same project/);
});

test('The channel tools answer in words an agent can act on', () => {
  const p = fresh();
  const others = [{ id: 'A', running: true }, { id: 'B', running: false }];
  const ctx = (agent) => ({ projectId: p, agent, root, others: () => others });
  assert.deepEqual(ch.channelActions.release(ctx(A)), { text: 'You held nothing.' });
  assert.match(ch.channelActions.channel_read(ctx(A)).text, /^Nobody holds anything right now\.\nNothing new on the channel\.$/);
  assert.match(ch.channelActions.claim(ctx(A), { what: 'the login', paths: ['src/auth/**'] }).text, /^Yours: "the login" \(src\/auth\/\*\*\)\. Call release when you finish\.$/);
  assert.match(ch.channelActions.claim(ctx(A), { what: 'the login', paths: [] }).text, /You gave no paths, so Puente cannot block other agents/);
  ch.channelActions.claim(ctx(A), { what: 'the login', paths: ['src/auth/**'] });
  const refused = ch.channelActions.claim(ctx(B), { what: 'tokens', paths: ['src/auth/token.ts'] });
  assert.match(refused.error, /^Refused: this overlaps work another agent holds\.\n- "the login" .* working right now/);
  assert.match(refused.error, /You still hold what you held before\.$/);
  assert.match(ch.channelActions.claim(ctx(B), { what: 'x', paths: ['/elsewhere'] }).error, /outside the project and cannot be claimed: \/elsewhere/);
  assert.equal(ch.channelActions.claim(ctx(B), { what: '', paths: ['x'] }).error, 'Say what you are taking in "what".');
  assert.match(ch.channelActions.claim(ctx(B), { what: 'billing', paths: ['src/billing'] }).text, /Also held by others:\n- "the login"/);
  assert.deepEqual(ch.channelActions.channel_post(ctx(B), { text: '' }), { error: 'Nothing to post.' });
  assert.match(ch.channelActions.channel_post(ctx(B), { text: 'the schema changed' }).text, /^Posted\./);
  const read = ch.channelActions.channel_read(ctx(A)).text;
  assert.match(read, /Held right now:\n- yours: "the login" \(src\/auth\/\*\*\)\n- "billing" \(src\/billing\), held by agent "Agent B", not running right now/);
  assert.match(read, /New on the channel:\n(.*\n)*- agent "Agent B": the schema changed/);
  assert.deepEqual(ch.channelActions.release(ctx(A)), { text: 'Released.' });
  // The tools are described for both engines from one list.
  assert.deepEqual(ch.CHANNEL_TOOL_NAMES, ['claim', 'release', 'channel_post', 'channel_read']);
  for (const tool of ch.CHANNEL_TOOLS) assert.ok(tool.description.length > 20 && Array.isArray(tool.required));
});

test('An agent that is gone holds nothing, and a deleted project leaves no channel', async () => {
  const p = fresh();
  ch.claim(p, A, root, 'the login', ['src/auth/**']);
  ch.postToChannel(p, B, 'a note');
  ch.unreadFor(p, 'A');
  ch.forgetAgent(p, 'A');
  assert.deepEqual(ch.claimsOf(p), []);
  assert.deepEqual(JSON.parse(fs.readFileSync(file(p), 'utf8')).claims, []);
  // Nothing to forget is nothing to save.
  const q = fresh();
  ch.forgetAgent(q, 'A');
  assert.equal(fs.existsSync(file(q)), false);
  ch.deleteChannel(p);
  await new Promise((r) => setTimeout(r, 100));
  assert.equal(fs.existsSync(file(p)), false);
  // Nor the copy of its last save, which would otherwise be taken for a channel to recover.
  assert.equal(fs.existsSync(`${file(p)}.bak`), false);
  assert.deepEqual(ch.channelView(p), { claims: [], posts: [] });
  assert.deepEqual(store.storeNotices(), []);
});

test('Every change is told to whoever listens, and only channels with something in them are sent', () => {
  const told = [];
  ch.onChannelChange((id) => told.push(id));
  const p = fresh();
  const empty = fresh();
  ch.postToChannel(p, A, 'hello');
  ch.claim(p, A, root, 'x', ['a']);
  ch.release(p, 'A');
  assert.deepEqual(told, [p, p, p]);
  assert.deepEqual(Object.keys(ch.channelViews([p, empty])), [p]);
  ch.onChannelChange(() => {});
});

test('A path is covered by a file, a folder or a pattern, without regard to case', () => {
  const yes = [['src/auth', 'src/auth/a.ts'], ['src/auth', 'src/auth'], ['src/auth/a.ts', 'SRC/AUTH/A.TS'], ['src/auth/**', 'src/auth/deep/a.ts'], ['src/*.ts', 'src/a.ts'], ['src/**/*.ts', 'src/x/y/a.ts'], ['**/*.md', 'docs/guide.md'], ['', 'anything'], ['src/*', 'src/dir/under'], ['a.b', 'a.b']];
  const no = [['src/auth', 'src/authentic.ts'], ['src/*.ts', 'src/x/a.ts'], ['src/auth/**', 'src/billing/a.ts'], ['a.b', 'axb'], ['src/auth/a.ts', 'src/auth'], ['src/a+b', 'src/aab']];
  for (const [pattern, f] of yes) assert.equal(ch.covers(pattern, f), true, `${pattern} should cover ${f}`);
  for (const [pattern, f] of no) assert.equal(ch.covers(pattern, f), false, `${pattern} should not cover ${f}`);
});

test('Two patterns that could name the same file overlap, whichever way round', () => {
  const p = fresh();
  const tries = [
    [['src/auth/**'], ['src/auth/*.ts'], false],
    [['docs/*.md'], ['src/*.md'], true],
    [['docs'], ['src'], true],
    [['docs/a.md'], ['docs/b.md'], true],
    [['*.md'], ['docs'], true],
    [['src/auth/**'], ['src'], false],
    [['src/*.ts'], ['src/a.ts'], false],
  ];
  for (const [mine, theirs, free] of tries) {
    const id = fresh();
    ch.claim(id, A, root, 'a', mine);
    assert.equal(ch.claim(id, B, root, 'b', theirs).ok, free, `${mine} vs ${theirs}`);
    const back = fresh();
    ch.claim(back, A, root, 'a', theirs);
    assert.equal(ch.claim(back, B, root, 'b', mine).ok, free, `${theirs} vs ${mine}`);
  }
  assert.equal(ch.claimsOf(p).length, 0);
});

test('A path is read relative to the project, and null when it leaves it', () => {
  assert.equal(ch.relPath(root, `${root}/src/a.ts`), 'src/a.ts');
  assert.equal(ch.relPath(root, root), '');
  assert.equal(ch.relPath(`${root}/`, `${root.toUpperCase()}/src/a.ts`), 'src/a.ts');
  assert.equal(ch.relPath(root, './src//a.ts/'), 'src/a.ts');
  assert.equal(ch.relPath(root, '.'), '');
  assert.equal(ch.relPath(root, ''), '');
  assert.equal(ch.relPath(root, 'src\\auth\\a.ts'), 'src/auth/a.ts');
  assert.equal(ch.relPath('C:\\work\\shop', 'C:\\work\\shop\\src\\a.ts'), 'src/a.ts');
  assert.equal(ch.relPath(root, '/etc/hosts'), null);
  assert.equal(ch.relPath(root, 'C:/other'), null);
  assert.equal(ch.relPath(root, `${root}-copy/a.ts`), null);
  assert.equal(ch.relPath('', 'src/a.ts'), 'src/a.ts');
  assert.equal(ch.relPath(undefined, undefined), '');
});

test('A channel that cannot be saved does not stop the agent, and the failure is not silent', () => {
  const p = fresh();
  const dir = path.join(process.env.PUENTE_HOME, 'channels');
  // A folder where the file should go: the write fails.
  fs.mkdirSync(path.join(dir, `${p}.json.tmp`), { recursive: true });
  const said = [];
  const original = console.error;
  console.error = (...args) => said.push(args.join(' '));
  try {
    assert.equal(ch.postToChannel(p, A, 'still said'), true);
  } finally {
    console.error = original;
  }
  assert.equal(ch.channelView(p).posts.length, 1);
  assert.ok(said.some((line) => /could not save the channel/.test(line)));
  assert.equal(typeof store.HOME, 'string');
});
