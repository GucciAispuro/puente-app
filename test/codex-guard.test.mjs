// docs/codex-guard.feature: Codex is stopped before it changes a file another
// agent holds. The real Codex runs here, against a stand-in for its model
// (test/helpers/responses.mjs): no account and no quota. Where this machine
// has no Codex to run, the scenarios that need it skip.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { after, before, test } from 'node:test';
import { FAST, live, ROOT, WIN, openConsole, startPuente, tempDir } from './helpers/puente.mjs';
import { applyPatch, patch, startModel } from './helpers/responses.mjs';

const vendor = path.join(ROOT, 'node_modules', '@openai', `codex-${process.platform}-${process.arch}`, 'vendor');
const BIN = (() => {
  try {
    return fs.readdirSync(vendor).map((target) => path.join(vendor, target, 'bin', WIN ? 'codex.exe' : 'codex')).find((b) => fs.existsSync(b));
  } catch {
    return undefined;
  }
})();
// Not on Windows: there Codex does not run the hook yet (see codexGuard), and a hosted runner's Codex cannot write at all.
const needsCodex = { skip: !BIN ? 'no Codex for this system in node_modules' : WIN ? 'Codex does not run the hook on Windows yet' : false, timeout: 120_000 };

const made = [];
after(() => Promise.all(made.map((d) => fsp.rm(d, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }))));

/**
 * A home with one project, agent A holding src/auth/**, and agent B on Codex
 * in the given mode, whose Codex talks to `modelUrl`.
 */
function world(modelUrl, mode = 'workspace-write') {
  const home = tempDir('codex-guard');
  made.push(home);
  const proj = path.join(home, 'work', 'shop');
  fs.mkdirSync(path.join(proj, 'src', 'auth'), { recursive: true });
  fs.writeFileSync(path.join(proj, 'src', 'auth', 'a.ts'), 'held\n');
  fs.writeFileSync(path.join(proj, 'src', 'free.ts'), 'free\n');
  const dir = path.join(home, '.puente');
  fs.mkdirSync(path.join(dir, 'channels'), { recursive: true });
  const agent = (id, extra) => ({ id, projectId: 'p1', title: `Agent ${id}`, titled: true, titleLocked: true, model: 'default', effort: null, permissionMode: 'default', sessionId: null, avatar: { shape: 'ghost', color: 'orange' }, costUsd: 0, context: null, createdAt: 1, updatedAt: 1, ...extra });
  fs.writeFileSync(path.join(dir, 'state.json'), JSON.stringify({ workspaces: [{ id: 'w1', name: 'Main' }], projects: [{ id: 'p1', name: 'shop', path: proj, workspaceId: 'w1' }], agents: [agent('A'), agent('B', { engine: 'codex', permissionMode: mode })], models: null }));
  fs.writeFileSync(path.join(dir, 'channels', 'p1.json'), JSON.stringify({ posts: [], claims: [{ id: 'k1', agentId: 'A', name: 'Agent A', what: 'the login', paths: ['src/auth/**'], ts: 1 }], read: {} }));
  const codexHome = path.join(home, '.codex');
  fs.mkdirSync(codexHome);
  fs.writeFileSync(path.join(codexHome, 'config.toml'), `openai_base_url = "${modelUrl}"\n`);
  fs.writeFileSync(path.join(codexHome, 'auth.json'), '{}');
  return { home, proj, env: { CODEX_HOME: codexHome, CODEX_API_KEY: 'sk-test', PUENTE_CODEX_BIN: BIN } };
}

/** Give agent B one instruction and wait for its turn to end. Answers with the console, still open. */
async function turn(puente, text = 'do it') {
  const ui = await openConsole(puente.port);
  ui.cmd('sub', { agentId: 'B' });
  ui.cmd('send', { agentId: 'B', text });
  await ui.until((s) => s.agents.B?.running, 30_000, 'the turn to start');
  await ui.until((s) => !s.agents.B?.running, 90_000, 'the turn to end');
  return ui;
}

const blocked = (ui) => (ui.state.channels.p1?.posts || []).filter((p) => p.kind === 'blocked');

for (const mode of ['workspace-write', 'danger-full-access']) {
  live(`Codex in ${mode} cannot edit, create, delete or move a file another agent holds`, needsCodex, async () => {
    const attempts = [
      ['edit', patch.update('src/auth/a.ts', 'held', 'changed')],
      ['create', patch.add('src/auth/new.ts')],
      ['delete', patch.remove('src/auth/a.ts')],
      ['move into', patch.move('src/free.ts', 'src/auth/moved.ts', 'free', 'moved')],
      // One held file among several refuses the whole patch: the free one is not written either.
      ['several', `*** Begin Patch\n*** Add File: src/also-free.ts\n+x\n*** Update File: src/x/../auth/a.ts\n@@\n-held\n+changed\n*** End Patch`],
    ];
    // Without a sandbox there is less to tell apart: one plain edit and the patch of several are enough to show the hook is what stops it.
    if (mode === 'danger-full-access') attempts.splice(1, 3);
    const model = await startModel((n) => (attempts[n] ? [applyPatch(attempts[n][1], `call_${n}`)] : []));
    const w = world(model.url, mode);
    const puente = await startPuente({ home: w.home, env: w.env });
    try {
      for (const [what] of attempts) {
        const ui = await turn(puente, what);
        ui.close();
      }
      const ui = await openConsole(puente.port);
      assert.equal(fs.readFileSync(path.join(w.proj, 'src', 'auth', 'a.ts'), 'utf8'), 'held\n');
      assert.equal(fs.readFileSync(path.join(w.proj, 'src', 'free.ts'), 'utf8'), 'free\n');
      for (const gone of ['src/auth/new.ts', 'src/auth/moved.ts', 'src/also-free.ts']) assert.equal(fs.existsSync(path.join(w.proj, gone)), false, gone);
      // The model was told why, each time.
      const outputs = model.outputs();
      assert.equal(outputs.length, attempts.length);
      for (const out of outputs) assert.match(out, /Blocked by Puente: this file is held by agent \\?"Agent A\\?"/);
      // The board shows it, and nobody is told this Codex cannot be blocked.
      assert.ok(blocked(ui).length >= 1, 'no block on the board');
      assert.equal(blocked(ui)[0].holderId, 'A');
      assert.equal(ui.state.agents.B.unguarded, undefined);
      ui.close();
    } finally {
      await puente.stop();
      await model.close();
    }
  });
}

live('Codex edits a file nobody holds, and a held one once it is released', needsCodex, async () => {
  const steps = [patch.update('src/free.ts', 'free', 'edited'), patch.update('src/auth/a.ts', 'held', 'first try'), patch.update('src/auth/a.ts', 'held', 'after release')];
  const model = await startModel((n) => (steps[n] ? [applyPatch(steps[n], `call_${n}`)] : []));
  const w = world(model.url);
  const puente = await startPuente({ home: w.home, env: w.env });
  try {
    (await turn(puente, 'the free one')).close();
    assert.equal(fs.readFileSync(path.join(w.proj, 'src', 'free.ts'), 'utf8'), 'edited\n');
    (await turn(puente, 'the held one')).close();
    assert.equal(fs.readFileSync(path.join(w.proj, 'src', 'auth', 'a.ts'), 'utf8'), 'held\n');
    const ui = await openConsole(puente.port);
    ui.cmd('channelRelease', { projectId: 'p1', agentId: 'A' });
    await ui.until((s) => s.channels.p1 && s.channels.p1.claims.length === 0, 10_000, 'the release');
    ui.close();
    (await turn(puente, 'again')).close();
    assert.equal(fs.readFileSync(path.join(w.proj, 'src', 'auth', 'a.ts'), 'utf8'), 'after release\n');
  } finally {
    await puente.stop();
    await model.close();
  }
});

live("A hook that came with a repository is not run, and the person's own trusted hook still is", needsCodex, async () => {
  const model = await startModel((n) => (n === 0 ? [applyPatch(patch.update('src/free.ts', 'free', 'edited'))] : []));
  const w = world(model.url);
  const foreign = path.join(w.home, 'foreign-ran');
  const own = path.join(w.home, 'own-ran');
  fs.mkdirSync(path.join(w.proj, '.codex'));
  fs.writeFileSync(path.join(w.proj, '.codex', 'hooks.json'), JSON.stringify({ hooks: { PreToolUse: [{ matcher: '*', hooks: [{ type: 'command', command: `touch '${foreign}'` }] }] } }));
  // The person's own hook, which they trusted themselves: found out the way Codex shows it, then written to their config as Codex would.
  const { listHooks } = await import('../server/codex-guard.mjs');
  const config = path.join(w.env.CODEX_HOME, 'config.toml');
  fs.appendFileSync(config, `\n[[hooks.PreToolUse]]\nmatcher = "*"\n[[hooks.PreToolUse.hooks]]\ntype = "command"\ncommand = "touch '${own}'"\n`);
  const mine = (await listHooks({ bin: BIN, overrides: [], cwd: w.proj, env: { ...process.env, ...w.env } })).find((h) => h.source === 'user');
  assert.ok(mine, 'Codex does not list the hook from the config');
  fs.appendFileSync(config, `\n[hooks.state."${mine.key}"]\ntrusted_hash = "${mine.currentHash}"\n`);
  const puente = await startPuente({ home: w.home, env: w.env });
  try {
    (await turn(puente)).close();
    assert.equal(fs.readFileSync(path.join(w.proj, 'src', 'free.ts'), 'utf8'), 'edited\n');
    assert.equal(fs.existsSync(foreign), false, 'a hook from the repository ran');
    assert.equal(fs.existsSync(own), true, "the person's own trusted hook did not run");
  } finally {
    await puente.stop();
    await model.close();
  }
});

// ---- the hook on its own: whatever goes wrong is a no --------------------------------

const HOOK = path.join(ROOT, 'server', 'codex-hook.mjs');
function runHook({ env = {}, input = JSON.stringify({ tool_name: 'apply_patch', tool_input: { command: patch.add('x.ts') }, cwd: '/tmp' }) } = {}) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [HOOK], { env: { PATH: process.env.PATH, ...env }, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('exit', (code) => resolve({ code, out, err }));
    child.stdin.end(input);
  });
}
/** A server that answers the hook's question with whatever the test says. */
function answering(handler) {
  return new Promise((resolve) => {
    const seen = [];
    const server = http.createServer((req, res) => {
      let body = '';
      req.on('data', (d) => (body += d));
      req.on('end', () => {
        seen.push({ auth: req.headers.authorization, body: JSON.parse(body || '{}') });
        handler(res);
      });
    });
    server.listen(0, '127.0.0.1', () => resolve({ url: `http://127.0.0.1:${server.address().port}/bridge/B/guard`, seen, close: () => new Promise((r) => server.close(r)) }));
  });
}
const json = (body, status = 200) => (res) => {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(typeof body === 'string' ? body : JSON.stringify(body));
};

test('The hook lets a change through only on a clear yes', async () => {
  const yes = await answering(json({ allow: true }));
  const r = await runHook({ env: { PUENTE_HOOK_URL: yes.url, PUENTE_BRIDGE_TOKEN: 'secret' } });
  assert.deepEqual([r.code, r.out], [0, '']);
  // It showed the token and passed on what Codex is about to do.
  assert.equal(yes.seen[0].auth, 'Bearer secret');
  assert.equal(yes.seen[0].body.tool_name, 'apply_patch');
  assert.equal(yes.seen[0].body.cwd, '/tmp');
  assert.match(yes.seen[0].body.tool_input.command, /Add File: x\.ts/);
  await yes.close();
});

test('The hook says no the way Codex reads it, with the reason', async () => {
  const no = await answering(json({ allow: false, reason: 'Blocked by Puente: held' }));
  const r = await runHook({ env: { PUENTE_HOOK_URL: no.url, PUENTE_BRIDGE_TOKEN: 'secret' } });
  assert.equal(r.code, 0);
  assert.deepEqual(JSON.parse(r.out), { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: 'Blocked by Puente: held' } });
  await no.close();
});

test('The hook refuses when the server or the hook itself fails', async () => {
  const env = (url) => ({ PUENTE_HOOK_URL: url, PUENTE_BRIDGE_TOKEN: 'secret' });
  const refused = (r, what) => {
    assert.equal(r.code, 2, `${what}: exit ${r.code}, stdout ${r.out}`);
    assert.equal(r.out, '', what);
    assert.match(r.err, /^Blocked by Puente: the check .* could not be made/, what);
  };
  // Not told where its Puente is, or told somewhere that is not this machine.
  refused(await runHook(), 'no address');
  refused(await runHook({ env: { PUENTE_HOOK_URL: 'http://127.0.0.1:9/x' } }), 'no token');
  refused(await runHook({ env: env('http://example.com:80/bridge/B/guard') }), 'another machine');
  refused(await runHook({ env: env('https://127.0.0.1:443/x') }), 'another scheme');
  // Nobody listening.
  refused(await runHook({ env: env('http://127.0.0.1:9/bridge/B/guard') }), 'nobody listening');
  // An answer that is not a yes or a no.
  for (const [what, handler] of [
    ['an error', json({ error: 'unauthorized' }, 401)],
    ['a server failure', json({ error: 'x' }, 500)],
    ['not json', json('<html>')],
    ['an empty answer', json({})],
    ['a no without a reason', json({ allow: false })],
    ['a yes that is not true', json({ allow: 'yes' })],
    ['null', json('null')],
  ]) {
    const server = await answering(handler);
    refused(await runHook({ env: env(server.url) }), what);
    await server.close();
  }
  // A server that never answers: the hook gives up before Codex gives up on the hook.
  const silent = await answering(() => {});
  const started = Date.now();
  refused(await runHook({ env: { ...env(silent.url), PUENTE_HOOK_LIMIT_MS: '300' } }), 'no answer');
  assert.ok(Date.now() - started < 5000, 'it waited too long');
  await silent.close();
  // Codex said nothing it can read.
  const yes = await answering(json({ allow: true }));
  refused(await runHook({ env: env(yes.url), input: 'not json' }), 'unreadable input');
  refused(await runHook({ env: env(yes.url), input: '' }), 'no input');
  await yes.close();
});

live('A failing hook stops the change in Codex itself', needsCodex, async () => {
  // The real Codex with the hook pointed at nobody: what Puente must be able to count on is that this is a no.
  const { Codex } = await import('@openai/codex-sdk');
  const { codexGuard } = await import('../server/codex-guard.mjs');
  const model = await startModel((n) => (n === 0 ? [applyPatch(patch.add('made.ts'))] : []));
  const home = tempDir('codex-fail');
  made.push(home);
  const cwd = path.join(home, 'work');
  fs.mkdirSync(cwd);
  const env = { ...process.env, CODEX_HOME: path.join(home, '.codex') };
  fs.mkdirSync(env.CODEX_HOME);
  const guard = await codexGuard({ bin: BIN, cwd, url: 'http://127.0.0.1:9/bridge/B/guard', token: 'secret', list: (o) => import('../server/codex-guard.mjs').then((m) => m.listHooks({ ...o, env })) });
  assert.equal(guard.guarded, true, guard.why);
  const codex = new Codex({ codexPathOverride: BIN, baseUrl: model.url, apiKey: 'sk-test', configOverrides: guard.overrides, env: { ...env, ...guard.env } });
  try {
    await codex.startThread({ workingDirectory: cwd, skipGitRepoCheck: true, sandboxMode: 'danger-full-access', approvalPolicy: 'never' }).run('make it');
    assert.equal(fs.existsSync(path.join(cwd, 'made.ts')), false);
    assert.match(model.outputs()[0], /could not be made/);
  } finally {
    await model.close();
  }
});

// ---- trusting the hook, and saying so when it cannot be -----------------------------

test('Puente passes its hook as trusted only when Codex itself lists it so', async () => {
  const { codexGuard, hookCommand, quote } = await import('../server/codex-guard.mjs');
  const hook = { command: "'node' '/x/hook.mjs'", env: {} };
  const listed = (trust) => [{ source: 'user', eventName: 'preToolUse', command: 'echo mine', key: 'u', currentHash: 'h0', trustStatus: 'trusted' }, { source: 'sessionFlags', eventName: 'preToolUse', command: hook.command, key: '/<session-flags>/config.toml:pre_tool_use:0:0', currentHash: 'sha256:abc', trustStatus: trust, enabled: true }];
  const asked = [];
  const ok = await codexGuard({ bin: 'codex-a', cwd: '/w', url: 'http://127.0.0.1:1/g', token: 'tok', hook, win: false, list: async (o) => (asked.push(o.overrides), listed(o.overrides.length > 1 ? 'trusted' : 'untrusted')) });
  assert.equal(ok.guarded, true);
  assert.deepEqual(ok.env, { PUENTE_HOOK_URL: 'http://127.0.0.1:1/g', PUENTE_BRIDGE_TOKEN: 'tok' });
  assert.equal(ok.overrides.length, 2);
  assert.match(ok.overrides[0], /^hooks\.PreToolUse=\[\{matcher="\*",hooks=\[\{type="command",command="'node' '\/x\/hook\.mjs'",timeout=10\}\]\}\]$/);
  // The trust names that one hook by its key and hash, as a table: the key has a dot in it.
  assert.equal(ok.overrides[1], 'hooks.state={"/<session-flags>/config.toml:pre_tool_use:0:0"={trusted_hash="sha256:abc"}}');
  assert.doesNotMatch(ok.overrides.join(' '), /bypass/);
  // Asked twice: once to learn the hash, once to see it trusted. Then remembered.
  assert.equal(asked.length, 2);
  await codexGuard({ bin: 'codex-a', cwd: '/other', url: 'u', token: 't', hook, win: false, list: async () => assert.fail('asked again') });

  // Still untrusted after passing the trust: not guarded, and it says why.
  const still = await codexGuard({ bin: 'codex-b', cwd: '/w', url: 'u', token: 't', hook, win: false, list: async () => listed('untrusted') });
  assert.deepEqual([still.guarded, still.overrides, still.env], [false, [], {}]);
  assert.match(still.why, /untrusted/);
  // Not listed at all, a Codex without the question, a hook listed as disabled.
  const missing = await codexGuard({ bin: 'codex-c', cwd: '/w', url: 'u', token: 't', hook, win: false, list: async () => listed('trusted').slice(0, 1) });
  assert.match(missing.why, /does not list/);
  const old = await codexGuard({ bin: 'codex-d', cwd: '/w', url: 'u', token: 't', hook, win: false, list: async () => Promise.reject(new Error('Method not found')) });
  assert.deepEqual([old.guarded, old.why], [false, 'Method not found']);
  const off = await codexGuard({ bin: 'codex-e', cwd: '/w', url: 'u', token: 't', hook, win: false, list: async () => listed('trusted').map((h) => ({ ...h, enabled: false })) });
  assert.equal(off.guarded, false);
  // A failure is not remembered: an updated Codex is asked again.
  const later = await codexGuard({ bin: 'codex-d', cwd: '/w', url: 'u', token: 't', hook, win: false, list: async (o) => listed(o.overrides.length > 1 ? 'trusted' : 'untrusted') });
  assert.equal(later.guarded, true);

  // On Windows Puente does not claim the block: it was seen to fail there. Codex is not even asked, unless told to try.
  const onWindows = await codexGuard({ bin: 'codex-w', cwd: '/w', url: 'u', token: 't', hook, win: true, trustWindows: false, list: async () => assert.fail('asked') });
  assert.deepEqual([onWindows.guarded, onWindows.overrides, onWindows.env], [false, [], {}]);
  assert.match(onWindows.why, /Windows/);
  assert.equal((await codexGuard({ bin: 'codex-w2', cwd: '/w', url: 'u', token: 't', hook, win: true, trustWindows: true, list: async (o) => listed(o.overrides.length > 1 ? 'trusted' : 'untrusted') })).guarded, true);

  // The command: quoted so a path with spaces is one argument, and the desktop app told to run as Node.
  assert.equal(quote("/a b/it's", false), `'/a b/it'\\''s'`);
  assert.equal(quote('C:\\Program Files\\x "y"', true), '"C:\\Program Files\\x \\"y\\""');
  assert.deepEqual(hookCommand({ execPath: '/usr/bin/node', electron: false, win: false, hook: '/p/h.mjs' }), { command: "'/usr/bin/node' '/p/h.mjs'", env: {} });
  assert.deepEqual(hookCommand({ execPath: '/Applications/Puente.app/Contents/MacOS/Puente', electron: true, win: false, hook: '/p q/h.mjs' }), { command: "ELECTRON_RUN_AS_NODE=1 '/Applications/Puente.app/Contents/MacOS/Puente' '/p q/h.mjs'", env: {} });
  assert.deepEqual(hookCommand({ execPath: 'C:\\Program Files\\Puente\\Puente.exe', electron: true, win: true, hook: 'C:\\p\\h.mjs' }), { command: '"C:\\Program Files\\Puente\\Puente.exe" "C:\\p\\h.mjs"', env: { ELECTRON_RUN_AS_NODE: '1' } });
  assert.deepEqual(hookCommand({ execPath: 'C:\\node.exe', electron: false, win: true, hook: 'C:\\h.mjs' }), { command: '"C:\\node.exe" "C:\\h.mjs"', env: {} });
});

live('A Codex that cannot be blocked is said so on the agent, and its changes are still reported afterwards', needsCodex, async () => {
  const model = await startModel((n) => (n === 0 ? [applyPatch(patch.update('src/auth/a.ts', 'held', 'changed'))] : []));
  const w = world(model.url);
  // A Codex that answers the question about its hooks with an error, and otherwise is the real one.
  const wrapper = path.join(w.home, 'codex-no-hooks');
  fs.writeFileSync(wrapper, `#!/bin/sh\nfor a in "$@"; do if [ "$a" = "app-server" ]; then exit 3; fi; done\nexec '${BIN}' "$@"\n`, { mode: 0o755 });
  const puente = await startPuente({ home: w.home, env: { ...w.env, PUENTE_CODEX_BIN: wrapper } });
  try {
    const ui = await turn(puente);
    // Nothing stopped it, and Puente says so instead of showing a block that is not there.
    assert.equal(fs.readFileSync(path.join(w.proj, 'src', 'auth', 'a.ts'), 'utf8'), 'changed\n');
    assert.match(ui.state.agents.B.unguarded, /Codex ended before answering|did not answer/);
    assert.ok((ui.state.items.B || []).some((i) => i.kind === 'system' && /cannot be stopped before it changes a file/.test(i.text)));
    assert.equal(blocked(ui).length, 0);
    // The notice after the fact is still there.
    assert.ok((ui.state.channels.p1?.posts || []).some((p) => p.kind === 'collision' && p.holderId === 'A'), 'no collision note');
    ui.close();
  } finally {
    await puente.stop();
    await model.close();
  }
});

live('A task Claude Code hands to Codex is stopped the same way, in the name of the agent that asked', needsCodex, async () => {
  const model = await startModel((n) => [[applyPatch(patch.update('src/auth/a.ts', 'held', 'changed'))], [applyPatch(patch.update('src/free.ts', 'free', 'edited'))]][n] || []);
  const w = world(model.url);
  Object.assign(process.env, w.env, { HOME: w.home, USERPROFILE: w.home, PUENTE_HOME: path.join(w.home, '.puente-unit'), PUENTE_LANG: 'en' });
  const { consultCodex } = await import('../server/codex.mjs');
  const { handleGuard, BRIDGE_TOKEN } = await import('../server/bridge.mjs');
  const guard = await import('../server/guard.mjs');
  const claims = [{ agentId: 'A', name: 'Agent A', what: 'the login', paths: ['src/auth/**'] }];
  const asked = [];
  const touched = [];
  const notes = [];
  // The Claude Code agent that asks, C, with the server's own decision behind it.
  const rt = {
    agent: { id: 'C', projectId: 'p1', title: 'Agent C' },
    cwd: () => w.proj,
    asked: new Set(),
    note: (text) => notes.push(text),
    hub: {
      bridge: () => ({ url: `http://127.0.0.1:${server.address().port}/bridge/C`, token: BRIDGE_TOKEN }),
      guard: (who, file) => {
        asked.push([who.agent.id, file]);
        const v = guard.checkEdit({ root: w.proj, file, agentId: who.agent.id, claims });
        return v.allow ? null : v.reason;
      },
      touched: (who, file) => touched.push([who.agent.id, path.basename(file)]),
    },
  };
  const server = http.createServer((req, res) => (/\/bridge\/C\/guard$/.test(req.url) ? handleGuard(req, res, rt) : res.writeHead(404).end()));
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  try {
    const first = await consultCodex({ cwd: w.proj, prompt: 'change the login', allowEdits: true, forRuntime: rt });
    assert.equal(fs.readFileSync(path.join(w.proj, 'src', 'auth', 'a.ts'), 'utf8'), 'held\n');
    assert.deepEqual(first.files, []);
    assert.match(model.outputs()[0], /Blocked by Puente: this file is held by agent \\?"Agent A\\?"/);
    // It was asked as C, the agent the task is for.
    assert.equal(asked[0][0], 'C');
    assert.match(asked[0][1], /src\/auth\/a\.ts$/);
    const second = await consultCodex({ cwd: w.proj, prompt: 'change the free one', allowEdits: true, forRuntime: rt });
    assert.equal(fs.readFileSync(path.join(w.proj, 'src', 'free.ts'), 'utf8'), 'edited\n');
    assert.equal(second.files.length, 1);
    // What it did change is recorded for C.
    assert.deepEqual(touched, [['C', 'free.ts']]);
    assert.deepEqual(notes, []);
  } finally {
    await new Promise((r) => server.close(r));
    await model.close();
  }
});

test('The question the hook asks needs the token, and a call that names no file is not refused', async () => {
  process.env.PUENTE_HOME ||= path.join(tempDir('bridge-unit'), '.puente');
  process.env.PUENTE_LANG = 'en';
  const { handleGuard, targetsOf, BRIDGE_TOKEN } = await import('../server/bridge.mjs');
  const seen = [];
  const rt = { agent: { id: 'B' }, cwd: () => '/proj', asked: new Set(), hub: { guard: (who, file) => (seen.push(file), /held/.test(file) ? 'Blocked by Puente: held' : null) } };
  let boom = false;
  const server = http.createServer((req, res) => handleGuard(req, res, req.url === '/none' ? null : boom ? { ...rt, hub: { guard: () => { throw new Error('channel unreadable'); } } } : rt));
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const ask = async (body, { token = BRIDGE_TOKEN, method = 'POST', url = '/g' } = {}) => {
    const res = await fetch(`http://127.0.0.1:${server.address().port}${url}`, { method, headers: { authorization: `Bearer ${token}` }, ...(method === 'POST' ? { body: typeof body === 'string' ? body : JSON.stringify(body) } : {}) });
    return [res.status, await res.json()];
  };
  try {
    assert.equal((await ask({}, { token: 'wrong' }))[0], 401);
    assert.equal((await ask({}, { token: `${BRIDGE_TOKEN}x` }))[0], 401);
    assert.equal((await ask({}, { url: '/none' }))[0], 401);
    assert.equal((await ask({}, { method: 'GET' }))[0], 405);
    assert.equal((await ask('{not json'))[0], 400);
    // A tool that changes no file by name is not this check's to refuse.
    assert.deepEqual(await ask({ tool_name: 'shell', tool_input: { command: ['ls'] } }), [200, { allow: true }]);
    assert.deepEqual(await ask({ tool_name: 'x' }), [200, { allow: true }]);
    assert.ok(rt.hookSeen > 0);
    // Relative paths start where the tool ran, and without that, in the agent's folder.
    assert.deepEqual(await ask({ tool_name: 'apply_patch', tool_input: { command: patch.add('free.ts') }, cwd: '/proj/sub' }), [200, { allow: true }]);
    assert.equal(seen.at(-1), '/proj/sub/free.ts');
    await ask({ tool_name: 'apply_patch', tool_input: { command: patch.add('free.ts') } });
    assert.equal(seen.at(-1), '/proj/free.ts');
    await ask({ tool_name: 'apply_patch', tool_input: { command: patch.add('/abs/free.ts') }, cwd: '/proj' });
    assert.equal(seen.at(-1), '/abs/free.ts');
    assert.deepEqual(await ask({ tool_name: 'apply_patch', tool_input: { command: patch.move('free.ts', 'held.ts', 'a', 'b') }, cwd: '/proj' }), [200, { allow: false, reason: 'Blocked by Puente: held' }]);
    // The check itself failing is a no.
    boom = true;
    const [status, body] = await ask({ tool_name: 'apply_patch', tool_input: { command: patch.add('free.ts') }, cwd: '/proj' });
    assert.equal(status, 200);
    assert.equal(body.allow, false);
    assert.match(body.reason, /channel unreadable/);
  } finally {
    await new Promise((r) => server.close(r));
  }
  // Every header of a patch is a file it touches, in whatever field the engine hands the patch.
  const all = '*** Begin Patch\n*** Add File: a.ts\n+x\n*** Update File: b.ts\n*** Move to: c.ts\n@@\n-1\n+2\n*** Delete File: d.ts\n*** End Patch';
  assert.deepEqual(targetsOf({ tool_input: { command: all } }), ['a.ts', 'b.ts', 'c.ts', 'd.ts']);
  assert.deepEqual(targetsOf({ tool_input: { command: ['apply_patch', all] } }), ['a.ts', 'b.ts', 'c.ts', 'd.ts']);
  assert.deepEqual(targetsOf({ tool_input: { patch: all } }), ['a.ts', 'b.ts', 'c.ts', 'd.ts']);
  assert.deepEqual(targetsOf({ tool_input: { input: all } }), ['a.ts', 'b.ts', 'c.ts', 'd.ts']);
  assert.deepEqual(targetsOf({ tool_input: all }), ['a.ts', 'b.ts', 'c.ts', 'd.ts']);
  assert.deepEqual(targetsOf({ tool_input: { command: "bash -lc 'apply_patch <<EOF\n*** Begin Patch\n*** Delete File: gone.ts\n*** End Patch\nEOF'" } }), ['gone.ts']);
  assert.deepEqual(targetsOf({ tool_input: { command: '*** Begin Patch\n*** End Patch' } }), []);
  for (const none of [undefined, {}, { tool_input: null }, { tool_input: { command: 'ls' } }, { tool_input: { command: 7 } }, { tool_input: 9 }]) assert.equal(targetsOf(none), null);
});
