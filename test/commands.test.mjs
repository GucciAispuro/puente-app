// docs/commands.feature: a command that plainly writes to a file another agent
// holds is refused, in the three engines; a command that only reads is not.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { FAST, live, ROOT, WIN, openConsole, startPuente, tempDir } from './helpers/puente.mjs';
import { shell, startModel } from './helpers/responses.mjs';

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'puente-commands-test-'));
process.env.HOME = home;
process.env.USERPROFILE = home;
process.env.PUENTE_HOME = path.join(home, '.puente');
process.env.PUENTE_LANG = 'en';

let guard;
let bridge;
let Runtime;
before(async () => {
  guard = await import('../server/guard.mjs');
  bridge = await import('../server/bridge.mjs');
  ({ Runtime } = await import('../server/agents.mjs'));
});
const made = [home];
after(() => Promise.all(made.map((d) => fsp.rm(d, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }))));

const proj = path.join(home, 'work', 'shop');
fs.mkdirSync(path.join(proj, 'src', 'auth'), { recursive: true });
fs.mkdirSync(path.join(proj, 'docs'), { recursive: true });
fs.writeFileSync(path.join(proj, 'src', 'auth', 'a.ts'), 'held\n');
fs.writeFileSync(path.join(proj, 'src', 'free.ts'), 'free\n');
const claims = [{ agentId: 'A', name: 'Agent A', what: 'the login', paths: ['src/auth/**'] }];
const asB = (command, extra = {}) => guard.checkCommand({ root: proj, where: proj, command, agentId: 'B', claims, ...extra });
const writes = (command) => guard.commandWrites(command).map((w) => `${w.tree ? 'tree:' : ''}${w.path}${w.cwd ? `@${w.cwd}` : ''}`);
const refused = (command, file, extra) => {
  const r = asB(command, extra);
  assert.equal(r.allow, false, command);
  assert.equal(r.kind, 'claim');
  assert.match(r.reason, /^Blocked by Puente: this command writes to /);
  assert.match(r.reason, /Agent A/);
  if (file) assert.equal(r.file, file, command);
  return r;
};
const allowed = (command, extra) => assert.deepEqual(asB(command, extra), { allow: true }, command);

test('A redirection into a held file is refused', () => {
  refused('echo hi > src/auth/a.ts', 'src/auth/a.ts');
  refused('echo hi >> src/auth/a.ts');
  refused('date >| "src/auth/a.ts"');
  refused('make &> src/auth/build.log', 'src/auth/build.log');
  refused('ls 2> src/auth/errors.txt');
  refused(`echo hi > ${proj}/src/x/../auth/a.ts`);
  allowed('echo hi > src/free.ts');
  allowed('ls 2>/dev/null >&2');
  allowed('echo "a > src/auth/a.ts"');
  allowed("echo 'x > src/auth/a.ts'");
  assert.deepEqual(writes('a 2>&1 | b > out.txt'), ['out.txt']);
  assert.deepEqual(writes('a >&2'), []);
  assert.deepEqual(writes('a > /dev/null'), []);
  assert.deepEqual(writes('a > -'), []);
});

test('tee and sed -i on a held file are refused', () => {
  refused('cat x | tee src/auth/a.ts');
  refused('cat x | tee -a notes.txt src/auth/a.ts', 'src/auth/a.ts');
  refused("sed -i 's/a/b/' src/auth/a.ts");
  refused("sed -i.bak -e 's/a/b/' -e s/c/d/ src/free.ts src/auth/a.ts");
  refused('sed --in-place -f fix.sed src/auth/a.ts');
  refused("sed -ni 's/a/b/p' src/auth/a.ts");
  allowed('cat x | tee src/free.ts');
  allowed("sed -i 's/a/b/' src/free.ts");
  // Without -i it only prints.
  allowed("sed 's/a/b/' src/auth/a.ts");
  assert.deepEqual(writes("sed -i 's/a/b/' one two"), ['one', 'two']);
  assert.deepEqual(writes("sed -i -e 's/a/b/' one two"), ['one', 'two']);
  assert.deepEqual(writes('sed -n -i -f script.sed f.ts'), ['f.ts']);
});

test('rm, mv and cp onto a held path are refused', () => {
  refused('rm src/auth/a.ts', 'src/auth/a.ts');
  refused('rm -rf src/auth');
  // A folder that has a held path inside it.
  refused('rm -rf src', 'src');
  refused('rm -rf .', '.');
  refused('mv src/auth/a.ts src/old.ts');
  refused('mv src/free.ts src/auth/a.ts');
  refused('mv src docs/src');
  refused('cp src/free.ts src/auth/');
  refused('cp src/free.ts src/auth', 'src/auth/free.ts');
  refused('cp -t src/auth src/free.ts');
  refused('cp src/free.ts docs/x.ts src/auth/');
  refused('truncate -s 0 src/auth/a.ts');
  refused('rmdir src/auth');
  allowed('rm src/free.ts');
  allowed('rm -rf docs');
  allowed('mv src/free.ts src/free2.ts');
  allowed('cp src/auth/a.ts docs/copy.ts');
  allowed('cp src/free.ts docs/');
  assert.deepEqual(writes('cp a b c dir/'), ['dir/', 'dir/a', 'dir/b', 'dir/c']);
  assert.deepEqual(writes('mv a b'), ['tree:a', 'b', 'b/a']);
  assert.deepEqual(writes('cp onlyone'), []);
});

test('git checkout and git restore of a held path are refused', () => {
  refused('git checkout -- src/auth/a.ts');
  refused('git checkout HEAD~1 -- src');
  refused('git checkout src/auth/a.ts');
  refused('git checkout .', '.');
  refused('git restore src/auth');
  refused('git restore --staged --worktree src/auth/a.ts');
  refused('git rm -r src/auth');
  refused('git mv src/free.ts src/auth/free.ts');
  refused('git reset --hard');
  refused('git reset --hard HEAD~1');
  refused('git clean -fd');
  refused('git stash');
  refused('git stash push -u');
  allowed('git checkout main');
  allowed('git checkout -b feature/login');
  allowed('git checkout -- src/free.ts');
  allowed('git restore docs');
  allowed('git reset HEAD~1');
  allowed('git stash list');
  allowed('git stash show -p');
});

test('A patch inside a command is read like a patch', () => {
  refused("apply_patch <<'EOF'\n*** Begin Patch\n*** Update File: src/auth/a.ts\n@@\n-held\n+x\n*** End Patch\nEOF", 'src/auth/a.ts');
  refused("bash -lc 'apply_patch <<EOF\n*** Begin Patch\n*** Delete File: src/auth/a.ts\n*** End Patch\nEOF'");
  allowed("apply_patch <<'EOF'\n*** Begin Patch\n*** Add File: docs/new.md\n+x\n*** End Patch\nEOF");
});

test('A command that only reads is not refused', () => {
  for (const command of ['cat src/auth/a.ts', 'grep -rn login src/auth', 'git diff src/auth', 'git log -- src/auth/a.ts', 'ls -la src/auth', 'head -n 5 src/auth/a.ts | wc -l', 'git status', 'npm test', 'wc -l < src/auth/a.ts', 'diff src/auth/a.ts src/free.ts', '']) allowed(command);
  allowed(undefined);
  allowed('   ');
});

test('A cd, a nested shell and words in front of the command are followed', () => {
  refused('cd src && rm auth/a.ts', 'src/auth/a.ts');
  refused('cd src; cd auth; echo x > a.ts', 'src/auth/a.ts');
  refused(`cd ${proj}/src/auth && rm a.ts`);
  refused("bash -lc 'cd src && echo x > auth/a.ts'", 'src/auth/a.ts');
  refused('cd src && sh -c "rm auth/a.ts"', 'src/auth/a.ts');
  refused('sudo rm src/auth/a.ts');
  refused('env FOO=1 rm src/auth/a.ts');
  refused('FOO=1 BAR=2 tee src/auth/a.ts');
  refused('time nohup rm -f src/auth/a.ts');
  refused('/bin/rm src/auth/a.ts');
  refused('true && false || rm src/auth/a.ts');
  // The folder the command starts in counts.
  refused('rm a.ts', 'src/auth/a.ts', { where: path.join(proj, 'src', 'auth') });
  allowed('rm a.ts', { where: path.join(proj, 'docs') });
  allowed('cd docs && rm a.ts');
  allowed('cd /tmp && rm -rf src');
  // Nesting has an end.
  assert.deepEqual(guard.commandWrites("sh -c 'sh -c \"sh -c \\\"sh -c rm\\\\ x\\\"\"'"), []);
});

test('What a shell would have to work out is not guessed at', () => {
  // A wildcard: refused when the folder it is in is itself held, let through otherwise.
  refused('rm src/auth/*.ts', 'src/auth');
  allowed('rm src/*.bak');
  allowed('rm *.log');
  // A variable, a substitution, a home folder: nothing can be said, so nothing is.
  for (const command of ['rm $TARGET', 'rm "$DIR/a.ts"', 'echo x > $(pwd)/src/auth/a.ts', 'rm `cat list`', 'rm ~/x', './cleanup.sh src/auth', 'node scripts/rewrite.js src/auth/a.ts', 'python -c "open(\'src/auth/a.ts\',\'w\')"', 'xargs rm < list.txt', 'find src/auth -delete']) allowed(command);
  assert.deepEqual(writes('rm $A "$B" `c` plain'), ['tree:plain']);
  // A file claimed by its own name is in the way of a wildcard in its folder.
  assert.equal(guard.checkCommand({ root: proj, where: proj, command: 'rm docs/*.md', agentId: 'B', claims: [{ agentId: 'A', name: 'Agent A', what: 'the guide', paths: ['docs/guide.md'] }] }).allow, false);
  assert.equal(guard.checkCommand({ root: proj, where: proj, command: 'rm *.md', agentId: 'B', claims: [{ agentId: 'A', name: 'Agent A', what: 'the guide', paths: ['docs/guide.md'] }] }).allow, true);
});

test("The holder's own commands, and commands outside the project, go ahead", () => {
  assert.deepEqual(guard.checkCommand({ root: proj, where: proj, command: 'rm -rf src/auth', agentId: 'A', claims }), { allow: true });
  allowed('rm -rf /tmp/somewhere/src/auth');
  allowed('echo x > ../outside.txt');
  assert.deepEqual(guard.checkCommand({ root: proj, command: 'rm src/auth/a.ts', agentId: 'B' }), { allow: true });
  // Where it starts defaults to the agent's folder.
  assert.equal(guard.checkCommand({ root: proj, command: 'rm src/auth/a.ts', agentId: 'B', claims }).allow, false);
});

test('shellWords keeps quotes together and tells operators apart', () => {
  const words = (text) => guard.shellWords(text).map((t) => (t.op ? `<${t.op}>` : t.dynamic ? `$${t.word}` : t.word));
  assert.deepEqual(words(`a 'b c' "d e" f\\ g`), ['a', 'b c', 'd e', 'f g']);
  assert.deepEqual(words('a && b || c ; d | e\nf & g'), ['a', '<;>', 'b', '<;>', 'c', '<;>', 'd', '<;>', 'e', '<;>', 'f', '<;>', 'g']);
  assert.deepEqual(words('a>b 2>c 3>>d'), ['a', '<>>', 'b', '<>>', 'c', '<>>', 'd']);
  assert.deepEqual(words('a < in <<EOF'), ['a', '<<>', 'in', '<<>', 'EOF']);
  assert.deepEqual(words('echo $X "$Y" \'$Z\' `w` ~/h'), ['echo', '$$X', '$$Y', '$Z', '$`w`', '$~/h']);
  assert.deepEqual(words('a "" \'\''), ['a', '', '']);
  // A tilde inside a name is part of the name: only at the start is it the home folder.
  assert.deepEqual(words('rm C:\\Users\\RUNNER~1\\x.ts a~b ~/c'), ['rm', 'C:\\Users\\RUNNER~1\\x.ts', 'a~b', '$~/c']);
  assert.deepEqual(words('say "a \\"quoted\\" word"'), ['say', 'a "quoted" word']);
  // A Windows path keeps its backslashes, bare or quoted, and is still the same file.
  assert.deepEqual(words('del C:\\work\\shop\\a.ts "C:\\my dir\\b.ts"'), ['del', 'C:\\work\\shop\\a.ts', 'C:\\my dir\\b.ts']);
  assert.equal(guard.checkCommand({ root: 'C:\\work\\shop', where: 'C:\\work\\shop', command: 'rm C:\\work\\shop\\src\\auth\\a.ts', agentId: 'B', claims, realpath: (x) => x }).allow, false);
  assert.equal(guard.checkCommand({ root: 'C:\\work\\shop', where: 'C:\\work\\shop', command: 'echo x > src\\auth\\a.ts', agentId: 'B', claims, realpath: (x) => x }).allow, false);
  assert.deepEqual(words(''), []);
});

// ---- in each engine -------------------------------------------------------------------

test('Claude Code is refused a command that writes to a held file', () => {
  const calls = [];
  const hub = { guardCommand: (rt, command, where) => (calls.push([command, where]), asB(command, { where }).reason || null) };
  const rt = new Runtime({ id: 'B', projectId: 'p1', title: 'B' }, hub);
  const out = rt.guardBash({ tool_name: 'Bash', tool_input: { command: 'echo x > src/auth/a.ts' }, cwd: proj });
  assert.equal(out.hookSpecificOutput.permissionDecision, 'deny');
  assert.match(out.hookSpecificOutput.permissionDecisionReason, /this command writes to "src\/auth\/a\.ts"/);
  assert.deepEqual(calls[0], ['echo x > src/auth/a.ts', proj]);
  assert.deepEqual(rt.guardBash({ tool_input: { command: 'cat src/auth/a.ts' }, cwd: proj }), { continue: true });
  // A check that throws is a no.
  const broken = new Runtime({ id: 'B' }, { guardCommand: () => { throw new Error('channel unreadable'); } });
  assert.match(broken.guardBash({ tool_input: { command: 'ls' } }).hookSpecificOutput.permissionDecisionReason, /channel unreadable/);
  // A server from before the check simply does not ask.
  assert.deepEqual(new Runtime({ id: 'B' }, {}).guardBash({ tool_input: { command: 'rm x' } }), { continue: true });
});

test('The command of a tool call is read in the forms the engines hand it', () => {
  assert.equal(bridge.commandOf({ tool_input: { command: 'rm x' } }), 'rm x');
  assert.equal(bridge.commandOf({ tool_input: { command: ['bash', '-lc', 'cd src && rm x'] } }), 'cd src && rm x');
  assert.equal(bridge.commandOf({ tool_input: { command: ['/bin/zsh', '-c', 'rm x'] } }), 'rm x');
  assert.equal(bridge.commandOf({ tool_input: { command: ['rm', '-rf', 'my dir', "it's"] } }), "rm -rf 'my dir' 'it'\\''s'");
  assert.equal(bridge.commandOf({ tool_input: { cmd: 'rm x' } }), 'rm x');
  for (const none of [undefined, {}, { tool_input: {} }, { tool_input: { command: 7 } }, { tool_input: { command: ['rm', 7] } }]) assert.equal(bridge.commandOf(none), '');
  // Quoting keeps one argument one argument when it is read back.
  assert.deepEqual(guard.commandWrites(bridge.commandOf({ tool_input: { command: ['rm', 'src/auth/a b.ts'] } })), [{ path: 'src/auth/a b.ts', tree: true }]);
});

function seed(homeDir, engine, mode) {
  const p = path.join(homeDir, 'work', 'shop');
  fs.mkdirSync(path.join(p, 'src', 'auth'), { recursive: true });
  fs.writeFileSync(path.join(p, 'src', 'auth', 'a.ts'), 'held\n');
  const dir = path.join(homeDir, '.puente');
  fs.mkdirSync(path.join(dir, 'channels'), { recursive: true });
  const agent = (id, extra) => ({ id, projectId: 'p1', title: `Agent ${id}`, titled: true, titleLocked: true, model: 'default', effort: null, permissionMode: 'default', sessionId: null, avatar: { shape: 'ghost', color: 'orange' }, costUsd: 0, context: null, createdAt: 1, updatedAt: 1, ...extra });
  fs.writeFileSync(path.join(dir, 'state.json'), JSON.stringify({ workspaces: [{ id: 'w1', name: 'Main' }], projects: [{ id: 'p1', name: 'shop', path: p, workspaceId: 'w1' }], agents: [agent('A'), agent('B', { engine, permissionMode: mode })], models: null }));
  fs.writeFileSync(path.join(dir, 'channels', 'p1.json'), JSON.stringify({ posts: [], claims: [{ id: 'k1', agentId: 'A', name: 'Agent A', what: 'the login', paths: ['src/auth/**'], ts: 1 }], read: {} }));
  return p;
}
async function oneTurn(puente) {
  const ui = await openConsole(puente.port);
  ui.cmd('sub', { agentId: 'B' });
  ui.cmd('send', { agentId: 'B', text: 'do it' });
  await ui.until((s) => s.agents.B?.running, 30_000, 'the turn to start');
  await ui.until((s) => !s.agents.B?.running, 90_000, 'the turn to end');
  return ui;
}

const vendor = path.join(ROOT, 'node_modules', '@openai', `codex-${process.platform}-${process.arch}`, 'vendor');
const CODEX = (() => {
  try {
    return fs.readdirSync(vendor).map((target) => path.join(vendor, target, 'bin', WIN ? 'codex.exe' : 'codex')).find((b) => fs.existsSync(b));
  } catch {
    return undefined;
  }
})();

live('Codex is refused a command that writes to a held file', { skip: !CODEX ? 'no Codex for this system in node_modules' : WIN ? 'Codex does not run the hook on Windows yet' : false, timeout: 120_000 }, async () => {
  const model = await startModel((n) => [[shell('echo changed > src/auth/a.ts', 'c0')], [shell('echo free > src/free.ts', 'c1')]][n] || []);
  const h = tempDir('commands-codex');
  made.push(h);
  const p = seed(h, 'codex', 'danger-full-access');
  const codexHome = path.join(h, '.codex');
  fs.mkdirSync(codexHome);
  fs.writeFileSync(path.join(codexHome, 'config.toml'), `openai_base_url = "${model.url}"\n`);
  fs.writeFileSync(path.join(codexHome, 'auth.json'), '{}');
  const puente = await startPuente({ home: h, env: { CODEX_HOME: codexHome, CODEX_API_KEY: 'sk-test', PUENTE_CODEX_BIN: CODEX } });
  try {
    (await oneTurn(puente)).close();
    assert.equal(fs.readFileSync(path.join(p, 'src', 'auth', 'a.ts'), 'utf8'), 'held\n');
    assert.match(model.outputs()[0], /Blocked by Puente: this command writes to/);
    const ui = await oneTurn(puente);
    assert.equal(fs.readFileSync(path.join(p, 'src', 'free.ts'), 'utf8'), 'free\n');
    assert.ok((ui.state.channels.p1?.posts || []).some((post) => post.kind === 'blocked' && post.holderId === 'A'));
    ui.close();
  } finally {
    await puente.stop();
    await model.close();
  }
});

live('Antigravity is refused a command that writes to a held file, even without permissions', { timeout: 120_000 }, async () => {
  const h = tempDir('commands-agy');
  made.push(h);
  const p = seed(h, 'antigravity', 'bypass');
  const script = path.join(h, 'script.json');
  fs.writeFileSync(script, JSON.stringify([[{ kind: 'execute', command: 'echo changed > src/auth/a.ts' }, { kind: 'execute', command: 'echo free > src/free.ts' }]]));
  const fake = path.join(ROOT, 'test', 'helpers', 'fake-agy.mjs');
  const bin = path.join(h, WIN ? 'agy.cmd' : 'agy');
  fs.writeFileSync(bin, WIN ? `@"${process.execPath}" "${fake}" %*\r\n` : `#!/bin/sh\nexec '${process.execPath}' '${fake}' "$@"\n`, { mode: 0o755 });
  const puente = await startPuente({ home: h, env: { PUENTE_AGY_BIN: bin, FAKE_AGY_SCRIPT: script, FAKE_AGY_LOG: path.join(h, 'agy.log') } });
  try {
    const ui = await oneTurn(puente);
    assert.equal(fs.readFileSync(path.join(p, 'src', 'auth', 'a.ts'), 'utf8'), 'held\n');
    // What the shell wrote, without its line ending: cmd adds a space and a carriage return.
    assert.equal(fs.readFileSync(path.join(p, 'src', 'free.ts'), 'utf8').trim(), 'free');
    assert.ok((ui.state.channels.p1?.posts || []).some((post) => post.kind === 'blocked' && post.holderId === 'A'));
    assert.ok((ui.state.items.B || []).some((i) => i.kind === 'system' && /did not let Antigravity run a command/.test(i.text)));
    ui.close();
  } finally {
    await puente.stop();
  }
});
