// docs/guard.feature: the block on files another agent holds.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { WIN } from './helpers/puente.mjs';

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'puente-guard-test-'));
process.env.HOME = home;
process.env.USERPROFILE = home;
process.env.PUENTE_HOME = path.join(home, '.puente');
process.env.PUENTE_LANG = 'en';

let guard;
let channel;
let Runtime;
let AntigravityRuntime;
before(async () => {
  guard = await import('../server/guard.mjs');
  channel = await import('../server/channel.mjs');
  ({ Runtime } = await import('../server/agents.mjs'));
  ({ AntigravityRuntime } = await import('../server/antigravity.mjs'));
});
after(() => fsp.rm(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));

// A project on disk: src/auth/a.ts and src/billing/b.ts, a link to src/auth inside it, and a link to the project from outside.
const proj = path.join(home, 'work', 'shop');
const elsewhere = path.join(home, 'elsewhere');
const worktree = path.join(home, 'worktrees', 'shop-abc');
for (const dir of [path.join(proj, 'src', 'auth'), path.join(proj, 'src', 'billing'), path.join(proj, 'src', 'x'), elsewhere, path.join(worktree, 'src', 'auth')]) fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(path.join(proj, 'src', 'auth', 'a.ts'), 'a');
fs.writeFileSync(path.join(proj, 'src', 'billing', 'b.ts'), 'b');
fs.writeFileSync(path.join(worktree, 'src', 'auth', 'a.ts'), 'a');
const links = { skip: WIN ? 'making a link needs a privilege on Windows' : false };
if (!WIN) {
  fs.symlinkSync(path.join(proj, 'src', 'auth'), path.join(proj, 'shortcut'));
  fs.symlinkSync(proj, path.join(elsewhere, 'shop-link'));
}

const claims = [{ agentId: 'A', name: 'Auth work', what: 'login', paths: ['src/auth/**'] }];
const asB = (file, extra = {}) => guard.checkEdit({ root: proj, file, agentId: 'B', claims, ...extra });
const refused = (r, kind = 'claim') => {
  assert.equal(r.allow, false);
  assert.equal(r.kind, kind);
  assert.match(r.reason, /^Blocked by Puente/);
};

test('A path that goes out and back in with ".." is blocked', () => {
  refused(asB(path.join(proj, 'src', 'x') + '/../auth/a.ts'));
  refused(asB('src/x/../auth/a.ts'));
  refused(asB('src/billing/../../src/auth/a.ts'));
  // The same through the channel's own reading of a path, which used to give up at "..".
  assert.equal(channel.relPath(proj, `${proj}/src/x/../auth/a.ts`), 'src/auth/a.ts');
  assert.equal(channel.relPath(proj, 'src/x/../auth/a.ts'), 'src/auth/a.ts');
  assert.equal(channel.relPath(proj, '../outside.ts'), null);
  assert.equal(channel.relPath(proj, 'src/../../outside.ts'), null);
});

test('A path that starts with "./" is blocked', () => {
  refused(asB('./src/auth/a.ts'));
  refused(asB('././src//auth/./a.ts'));
  assert.equal(asB('./src/auth/a.ts').rel, 'src/auth/a.ts');
});

test('A path written with backslashes is blocked', () => {
  refused(asB('src\\auth\\a.ts'));
  refused(asB('.\\src\\x\\..\\auth\\a.ts'));
});

test('A path in other capital letters is blocked', () => {
  refused(asB('SRC/Auth/A.ts'));
  refused(asB(proj.toUpperCase() + '/src/auth/a.ts'));
});

test('A path that reaches the file through a symbolic link is blocked', links, () => {
  refused(asB('shortcut/a.ts'));
  refused(asB(path.join(proj, 'shortcut', 'a.ts')));
  // An absolute path that comes in through a link to the project from somewhere else.
  refused(asB(path.join(elsewhere, 'shop-link', 'src', 'auth', 'a.ts')));
  // And an agent whose own folder is that link.
  refused(guard.checkEdit({ root: path.join(elsewhere, 'shop-link'), file: 'src/auth/a.ts', agentId: 'B', claims }));
  refused(guard.checkEdit({ root: path.join(elsewhere, 'shop-link'), file: path.join(proj, 'src', 'auth', 'a.ts'), agentId: 'B', claims }));
});

test('A new file in a held folder is blocked', links, () => {
  refused(asB('src/auth/new/deep/file.ts'));
  refused(asB('shortcut/new/deep/file.ts'));
  refused(asB(path.join(proj, 'src', 'auth', 'brand-new.ts')));
});

test('A held path applies in a worktree of the project', () => {
  refused(guard.checkEdit({ root: worktree, file: 'src/auth/a.ts', agentId: 'B', claims }));
  refused(guard.checkEdit({ root: worktree, file: path.join(worktree, 'src', 'x', '..', 'auth', 'a.ts'), agentId: 'B', claims }));
});

test('A file nobody holds can be edited', () => {
  assert.deepEqual(asB('src/billing/b.ts'), { allow: true, where: 'inside', rel: 'src/billing/b.ts' });
  assert.deepEqual(asB(path.join(proj, 'src', 'billing', 'new.ts')), { allow: true, where: 'inside', rel: 'src/billing/new.ts' });
  assert.equal(asB('src/authentic.ts').allow, true);
  assert.deepEqual(guard.checkEdit({ root: proj, file: 'src/auth/a.ts', agentId: 'B' }), { allow: true, where: 'inside', rel: 'src/auth/a.ts' });
  assert.equal(guard.checkEdit({ root: proj, file: 'src/auth/a.ts', agentId: 'B', claims: [{ agentId: 'A', name: 'x', what: 'no paths' }] }).allow, true);
});

test('The holder edits its own files', () => {
  assert.equal(guard.checkEdit({ root: proj, file: 'src/auth/a.ts', agentId: 'A', claims }).allow, true);
});

test("A file outside the project is not the channel's to decide", () => {
  assert.deepEqual(asB(path.join(elsewhere, 'note.txt')), { allow: true, where: 'outside' });
  assert.deepEqual(asB('../../elsewhere/note.txt'), { allow: true, where: 'outside' });
  // A folder whose name merely starts like the project's is outside it.
  assert.deepEqual(asB(`${proj}-copy/src/auth/a.ts`), { allow: true, where: 'outside' });
  assert.deepEqual(guard.locate(proj, proj), { where: 'inside', rel: '' });
  assert.deepEqual(guard.locate(proj, '.'), { where: 'inside', rel: '' });
  assert.deepEqual(guard.locate('/', '/etc/hosts', { realpath: (p) => p }), { where: 'inside', rel: 'etc/hosts' });
});

test('A path that cannot be worked out is refused', () => {
  for (const file of ['', '   ', undefined, null, 7, 'a\0b']) refused(asB(file), 'unknown');
  refused(guard.checkEdit({ root: '', file: 'a.ts', agentId: 'B', claims }), 'unknown');
  refused(guard.checkEdit({ root: undefined, file: 'a.ts', agentId: 'B', claims }), 'unknown');
  // The folder cannot be read: not "outside", and not "free".
  const denied = (p) => {
    throw Object.assign(new Error('no'), { code: 'EACCES' });
  };
  const r = asB('src/billing/b.ts', { realpath: denied });
  refused(r, 'unknown');
  assert.match(r.reason, /could not check/);
  assert.match(r.reason, /EACCES/);
  // The agent's folder is gone.
  refused(guard.checkEdit({ root: path.join(home, 'no-such-folder'), file: 'a.ts', agentId: 'B', claims }), 'unknown');
  // Nothing on the path exists at all.
  const nothing = (p) => {
    if (p === proj) return p;
    throw Object.assign(new Error('gone'), { code: 'ENOENT' });
  };
  refused(asB('/nowhere/at/all.ts', { realpath: nothing }), 'unknown');
  // A file where a folder was expected is walked past, not fatal.
  assert.equal(asB('src/billing/b.ts/under').allow, true);
});

test('A file another agent is changing right now in the same folder is blocked', () => {
  const busy = [{ rel: 'src/billing/b.ts', title: 'Billing agent', id: 'C' }];
  const r = asB('src/billing/B.ts', { busy });
  refused(r, 'busy');
  assert.match(r.reason, /Billing agent/);
  assert.deepEqual(r.holder, { id: 'C', title: 'Billing agent' });
  assert.equal(asB('src/billing/other.ts', { busy }).allow, true);
  // A claim is said before a passing edit.
  const both = asB('src/auth/a.ts', { busy: [{ rel: 'src/auth/a.ts', title: 'X', id: 'C' }] });
  refused(both, 'claim');
  assert.deepEqual(both.holder, { id: 'A', title: 'Auth work' });
  assert.match(both.reason, /Auth work/);
  assert.match(both.reason, /login/);
});

test('Windows paths are read the same on any system', () => {
  const same = (p) => p;
  assert.deepEqual(guard.locate('C:\\work\\shop', 'C:\\work\\shop\\src\\x\\..\\auth\\a.ts', { realpath: same }), { where: 'inside', rel: 'src/auth/a.ts' });
  assert.deepEqual(guard.locate('C:\\work\\shop', 'c:/WORK/shop/src/auth/a.ts', { realpath: same }), { where: 'inside', rel: 'src/auth/a.ts' });
  assert.deepEqual(guard.locate('C:\\work\\shop', 'D:\\work\\shop\\a.ts', { realpath: same }), { where: 'outside' });
  assert.deepEqual(guard.locate('C:\\work\\shop', 'src\\auth\\a.ts', { realpath: same }), { where: 'inside', rel: 'src/auth/a.ts' });
  assert.deepEqual(guard.locate('C:\\work\\shop', '..\\..\\..\\..\\a.ts', { realpath: same }), { where: 'outside' });
});

// ---- when the check itself fails ------------------------------------------------

const brokenHub = {
  guard() {
    throw new Error('the channel file is unreadable');
  },
};

test('Claude Code is refused when the check throws', () => {
  const rt = new Runtime({ id: 'B', projectId: 'p1', title: 'B' }, brokenHub);
  const out = rt.guardEdit({ tool_name: 'Edit', tool_input: { file_path: path.join(proj, 'src', 'billing', 'b.ts') } });
  assert.equal(out.hookSpecificOutput?.permissionDecision, 'deny');
  assert.match(out.hookSpecificOutput.permissionDecisionReason, /check .* failed/);
  assert.match(out.hookSpecificOutput.permissionDecisionReason, /unreadable/);
  // A check that passes lets it through, and one that names a holder says so.
  assert.deepEqual(new Runtime({ id: 'B' }, { guard: () => null }).guardEdit({ tool_input: { file_path: 'a.ts' } }), { continue: true });
  assert.equal(new Runtime({ id: 'B' }, { guard: () => 'Blocked by Puente: held' }).guardEdit({ tool_input: { notebook_path: 'a.ipynb' } }).hookSpecificOutput.permissionDecisionReason, 'Blocked by Puente: held');
  // An edit tool that names no file cannot be checked, so it does not go through.
  assert.equal(new Runtime({ id: 'B' }, { guard: () => null }).guardEdit({ tool_name: 'Edit', tool_input: {} }).hookSpecificOutput?.permissionDecision, 'deny');
});

test('Antigravity is refused when the check throws', async () => {
  const rt = new AntigravityRuntime({ id: 'B', projectId: 'p1', title: 'B', permissionMode: 'default' }, { ...brokenHub, item() {}, agentChanged() {}, attention() {} });
  rt.items = [];
  const options = [{ kind: 'allow_once', optionId: 'yes' }, { kind: 'reject_once', optionId: 'no' }];
  const answer = await rt.onPermission({ toolCall: { toolCallId: 't1', kind: 'edit', locations: [{ path: path.join(proj, 'src', 'billing', 'b.ts') }] }, options });
  assert.deepEqual(answer, { outcome: { outcome: 'selected', optionId: 'no' } });
  assert.equal(rt.pending.size, 0, 'the person was asked');
});

test('Claude Code can edit checkout only after Codex releases it', () => {
  const projectId = 'checkout';
  const codex = { id: 'codex', title: 'Codex', projectId };
  const claude = { id: 'claude', title: 'Claude Code', projectId };
  const check = (agent, file) => guard.checkEdit({ root: proj, file, agentId: agent.id, claims: channel.claimsOf(projectId) });
  const rt = new Runtime(claude, { guard: (who, file) => check(who.agent, file).reason });
  const edit = (file) => rt.guardEdit({ tool_name: 'Edit', tool_input: { file_path: path.join(proj, file) } });

  assert.equal(channel.claim(projectId, codex, proj, 'Fix checkout', ['checkout.ts']).ok, true);
  const denied = edit('checkout.ts').hookSpecificOutput;
  assert.equal(denied.permissionDecision, 'deny');
  assert.match(denied.permissionDecisionReason, /Codex/);
  assert.equal(check(codex, 'checkout.ts').allow, true);
  assert.equal(edit('login.ts').continue, true);
  assert.equal(channel.release(projectId, codex.id), true);
  assert.equal(edit('checkout.ts').continue, true);
});
