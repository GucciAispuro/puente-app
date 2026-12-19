// docs/antigravity-guard.feature: Antigravity is stopped before it changes a
// file another agent holds, in every mode that lets it edit. A real Puente
// runs against a stand-in for the Antigravity CLI (test/helpers/fake-agy.mjs)
// that speaks its protocol and, like the real one, only asks before an edit
// in its "default" mode. No account, no quota.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { after, test } from 'node:test';
import { ROOT, WIN, openConsole, startPuente, tempDir } from './helpers/puente.mjs';

const made = [];
after(() => Promise.all(made.map((d) => fsp.rm(d, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }))));
const opts = { timeout: 120_000 };

/** A home with one project, agent A holding src/auth/**, and agent B on Antigravity in `mode`, whose turns follow `script`. */
function world(mode, script, { mcp = '', claims = true } = {}) {
  const home = tempDir('agy-guard');
  made.push(home);
  const proj = path.join(home, 'work', 'shop');
  fs.mkdirSync(path.join(proj, 'src', 'auth'), { recursive: true });
  fs.writeFileSync(path.join(proj, 'src', 'auth', 'a.ts'), 'held\n');
  fs.writeFileSync(path.join(proj, 'src', 'free.ts'), 'free\n');
  const dir = path.join(home, '.puente');
  fs.mkdirSync(path.join(dir, 'channels'), { recursive: true });
  const agent = (id, extra) => ({ id, projectId: 'p1', title: `Agent ${id}`, titled: true, titleLocked: true, model: 'default', effort: null, permissionMode: 'default', sessionId: null, avatar: { shape: 'ghost', color: 'orange' }, costUsd: 0, context: null, createdAt: 1, updatedAt: 1, ...extra });
  fs.writeFileSync(path.join(dir, 'state.json'), JSON.stringify({ workspaces: [{ id: 'w1', name: 'Main' }], projects: [{ id: 'p1', name: 'shop', path: proj, workspaceId: 'w1' }], agents: [agent('A'), agent('B', { engine: 'antigravity', permissionMode: mode })], models: null }));
  if (claims) fs.writeFileSync(path.join(dir, 'channels', 'p1.json'), JSON.stringify({ posts: [], claims: [{ id: 'k1', agentId: 'A', name: 'Agent A', what: 'the login', paths: ['src/auth/**'], ts: 1 }], read: {} }));
  const scriptFile = path.join(home, 'script.json');
  fs.writeFileSync(scriptFile, JSON.stringify(script));
  const logFile = path.join(home, 'agy.log');
  // The CLI as a program on disk: a wrapper that runs the stand-in with this same Node.
  const fake = path.join(ROOT, 'test', 'helpers', 'fake-agy.mjs');
  const bin = path.join(home, WIN ? 'agy.cmd' : 'agy');
  fs.writeFileSync(bin, WIN ? `@"${process.execPath}" "${fake}" %*\r\n` : `#!/bin/sh\nexec '${process.execPath}' '${fake}' "$@"\n`, { mode: 0o755 });
  const log = () => (fs.existsSync(logFile) ? fs.readFileSync(logFile, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
  return { home, proj, log, env: { PUENTE_AGY_BIN: bin, FAKE_AGY_SCRIPT: scriptFile, FAKE_AGY_LOG: logFile, FAKE_AGY_MCP: mcp } };
}

/** Give agent B one instruction. Resolves with the console once the turn ended, or once it waits for the person when `untilAsked`. */
async function turn(puente, { untilAsked = false } = {}) {
  const ui = await openConsole(puente.port);
  ui.cmd('sub', { agentId: 'B' });
  ui.cmd('send', { agentId: 'B', text: 'do it' });
  await ui.until((s) => s.agents.B?.running, 30_000, 'the turn to start');
  if (untilAsked) await ui.until((s) => s.agents.B?.pending?.length > 0, 30_000, 'a card for the person');
  else await ui.until((s) => !s.agents.B?.running, 60_000, 'the turn to end');
  return ui;
}
const blocked = (ui) => (ui.state.channels.p1?.posts || []).filter((p) => p.kind === 'blocked');
const read = (w, rel) => fs.readFileSync(path.join(w.proj, rel), 'utf8');
const held = [
  { kind: 'edit', path: 'src/auth/a.ts', content: 'changed\n' },
  { kind: 'edit', path: 'src/auth/new.ts', content: 'new\n' },
  { kind: 'delete', path: 'src/auth/a.ts' },
  { kind: 'move', path: 'src/free.ts', to: 'src/auth/moved.ts' },
  { kind: 'edit', paths: ['src/also-free.ts', 'src/x/../auth/a.ts'], content: 'changed\n' },
];

for (const mode of ['accept-edits', 'auto', 'bypass']) {
  test(`Antigravity in ${mode} cannot edit, create, delete or move a file another agent holds`, opts, async () => {
    const w = world(mode, [held]);
    const puente = await startPuente({ home: w.home, env: w.env });
    try {
      const ui = await turn(puente);
      assert.equal(read(w, 'src/auth/a.ts'), 'held\n');
      assert.equal(read(w, 'src/free.ts'), 'free\n');
      for (const gone of ['src/auth/new.ts', 'src/auth/moved.ts', 'src/also-free.ts']) assert.equal(fs.existsSync(path.join(w.proj, gone)), false, gone);
      // Every one of them was asked about, and turned down without a card for the person.
      const asked = w.log().filter((l) => l.asked);
      assert.equal(asked.length, held.length);
      for (const a of asked) assert.equal(a.answer?.optionId, 'no');
      assert.equal(ui.state.agents.B.pending.length, 0);
      assert.ok(blocked(ui).length >= 1, 'no block on the board');
      assert.equal(blocked(ui)[0].holderId, 'A');
      assert.ok((ui.state.items.B || []).some((i) => i.kind === 'system' && /did not let Antigravity change/.test(i.text)));
      // The session itself runs in the mode that asks, whatever the person chose.
      assert.deepEqual(w.log().filter((l) => l.setConfig?.[0] === 'mode').map((l) => l.setConfig[1]).filter((m) => m !== 'default'), []);
      ui.close();
    } finally {
      await puente.stop();
    }
  });
}

test('Antigravity in the mode that asks is turned down before the person is asked', opts, async () => {
  const w = world('default', [[held[0]]]);
  const puente = await startPuente({ home: w.home, env: w.env });
  try {
    const ui = await turn(puente);
    assert.equal(read(w, 'src/auth/a.ts'), 'held\n');
    assert.equal(ui.state.agents.B.pending.length, 0);
    assert.ok(blocked(ui).length >= 1);
    ui.close();
  } finally {
    await puente.stop();
  }
});

test('Accept edits and Automatic approve an edit inside the project and show a card for a command', opts, async () => {
  for (const mode of ['accept-edits', 'auto']) {
    const w = world(mode, [[{ kind: 'edit', path: 'src/free.ts', content: 'edited\n' }, { kind: 'execute', command: 'echo ran > ran.txt' }]]);
    const puente = await startPuente({ home: w.home, env: w.env });
    try {
      const ui = await turn(puente, { untilAsked: true });
      // The edit went through on its own; the command waits for the person.
      assert.equal(read(w, 'src/free.ts'), 'edited\n', mode);
      assert.equal(ui.state.agents.B.pending.length, 1);
      assert.equal(ui.state.agents.B.pending[0].toolName, 'Bash');
      assert.equal(fs.existsSync(path.join(w.proj, 'ran.txt')), false);
      ui.cmd('permission', { agentId: 'B', requestId: ui.state.agents.B.pending[0].id, decision: 'allow' });
      await ui.until((s) => !s.agents.B?.running, 30_000, 'the turn to end');
      assert.equal(fs.existsSync(path.join(w.proj, 'ran.txt')), true);
      ui.close();
    } finally {
      await puente.stop();
    }
  }
});

test('Accept edits shows a card for an edit outside the project', opts, async () => {
  const outside = path.join(tempDir('agy-outside'), 'note.txt');
  made.push(path.dirname(outside));
  const w = world('accept-edits', [[{ kind: 'edit', path: outside, content: 'x\n' }]]);
  const puente = await startPuente({ home: w.home, env: w.env });
  try {
    const ui = await turn(puente, { untilAsked: true });
    assert.equal(fs.existsSync(outside), false);
    assert.equal(ui.state.agents.B.pending.length, 1);
    ui.cmd('permission', { agentId: 'B', requestId: ui.state.agents.B.pending[0].id, decision: 'deny' });
    await ui.until((s) => !s.agents.B?.running, 30_000, 'the turn to end');
    assert.equal(fs.existsSync(outside), false);
    ui.close();
  } finally {
    await puente.stop();
  }
});

test('Bypass approves edits and commands, and still asks about an edit that names no file', opts, async () => {
  const w = world('bypass', [[{ kind: 'edit', path: 'src/free.ts', content: 'edited\n' }, { kind: 'execute', command: 'echo ran > ran.txt' }, { kind: 'edit', noPath: true }]]);
  const puente = await startPuente({ home: w.home, env: w.env });
  try {
    const ui = await turn(puente, { untilAsked: true });
    assert.equal(read(w, 'src/free.ts'), 'edited\n');
    assert.equal(fs.existsSync(path.join(w.proj, 'ran.txt')), true);
    // An edit Puente cannot check against anything is the person's to decide, in every mode.
    assert.equal(ui.state.agents.B.pending.length, 1);
    ui.cmd('permission', { agentId: 'B', requestId: ui.state.agents.B.pending[0].id, decision: 'deny' });
    await ui.until((s) => !s.agents.B?.running, 30_000, 'the turn to end');
    ui.close();
  } finally {
    await puente.stop();
  }
});

test('Antigravity edits a held file once it is released', opts, async () => {
  const step = { kind: 'edit', path: 'src/auth/a.ts', content: 'after release\n' };
  const w = world('accept-edits', [[step], [step]]);
  const puente = await startPuente({ home: w.home, env: w.env });
  try {
    (await turn(puente)).close();
    assert.equal(read(w, 'src/auth/a.ts'), 'held\n');
    const ui = await openConsole(puente.port);
    ui.cmd('channelRelease', { projectId: 'p1', agentId: 'A' });
    await ui.until((s) => s.channels.p1 && s.channels.p1.claims.length === 0, 10_000, 'the release');
    ui.close();
    (await turn(puente)).close();
    assert.equal(read(w, 'src/auth/a.ts'), 'after release\n');
  } finally {
    await puente.stop();
  }
});

test("An edit the CLI's own rules let through without asking is reported afterwards", opts, async () => {
  const w = world('accept-edits', [[{ kind: 'edit', path: 'src/auth/a.ts', content: 'changed\n', ruleAllowed: true }]]);
  const puente = await startPuente({ home: w.home, env: w.env });
  try {
    const ui = await turn(puente);
    // Nothing could stop it: it never asked. Puente says so instead of showing a block that is not there.
    assert.equal(read(w, 'src/auth/a.ts'), 'changed\n');
    assert.match(ui.state.agents.B.unguarded, /without asking/);
    assert.ok((ui.state.channels.p1?.posts || []).some((p) => p.kind === 'collision' && p.holderId === 'A'), 'no collision note');
    assert.ok((ui.state.items.B || []).some((i) => i.kind === 'system' && /without asking/.test(i.text)));
    ui.close();
  } finally {
    await puente.stop();
  }
});

test('Antigravity is given the channel tools when it accepts MCP servers over HTTP', opts, async () => {
  const w = world('default', [[]], { mcp: 'http', claims: false });
  const puente = await startPuente({ home: w.home, env: w.env });
  try {
    (await turn(puente)).close();
    const servers = w.log().find((l) => l.sessionNew)?.sessionNew.mcpServers;
    assert.equal(servers.length, 1);
    assert.equal(servers[0].name, 'puente');
    assert.equal(servers[0].type, 'http');
    assert.match(servers[0].url, new RegExp(`^http://127\\.0\\.0\\.1:${puente.port}/bridge/B$`));
    const auth = servers[0].headers.find((h) => h.name.toLowerCase() === 'authorization').value;
    // Through that address it can claim, release, post and read: exactly those, and they work for this agent.
    const call = async (method, params) => (await fetch(servers[0].url, { method: 'POST', headers: { authorization: auth, 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) })).json();
    const tools = (await call('tools/list')).result.tools.map((t) => t.name).sort();
    assert.deepEqual(tools, ['channel_post', 'channel_read', 'claim', 'release']);
    const claimed = await call('tools/call', { name: 'claim', arguments: { what: 'billing', paths: ['src/billing/**'] } });
    assert.notEqual(claimed.result.isError, true);
    const ui = await openConsole(puente.port);
    await ui.until((s) => s.channels.p1?.claims.some((k) => k.agentId === 'B' && k.what === 'billing'), 10_000, "B's claim");
    ui.close();
    // A tool that is another engine's is not offered here.
    assert.equal((await call('tools/call', { name: 'claude', arguments: { prompt: 'x' } })).result.isError, true);
  } finally {
    await puente.stop();
  }
});

test('An Antigravity that does not say it accepts MCP servers over HTTP is given none, and says so once', opts, async () => {
  const w = world('default', [[], []], { mcp: '' });
  const puente = await startPuente({ home: w.home, env: w.env });
  try {
    const ui = await turn(puente);
    assert.deepEqual(w.log().find((l) => l.sessionNew)?.sessionNew.mcpServers, []);
    const said = () => (ui.state.items.B || []).filter((i) => i.kind === 'system' && /cannot claim files/.test(i.text)).length;
    assert.equal(said(), 1);
    ui.close();
  } finally {
    await puente.stop();
  }
});
