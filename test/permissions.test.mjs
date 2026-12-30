// docs/permissions.feature: only a person approves, and the mode without
// permissions is never handed on. A real Puente, with stand-ins for the
// engines so nothing reaches a model.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { after, test } from 'node:test';
import { ROOT, WIN, hello, openConsole, send, startPuente, tempDir } from './helpers/puente.mjs';

const made = [];
after(() => Promise.all(made.map((d) => fsp.rm(d, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }))));
const opts = { timeout: 120_000 };
const TOKEN = 'mcp-token-for-the-test';

/** A home with one project and the agents given, the MCP server on, and stand-ins for the three engines. */
function world(agents, script = [[]]) {
  const home = tempDir('permissions');
  made.push(home);
  const proj = path.join(home, 'work', 'shop');
  fs.mkdirSync(path.join(proj, 'src'), { recursive: true });
  fs.writeFileSync(path.join(proj, 'src', 'free.ts'), 'free\n');
  const dir = path.join(home, '.puente');
  fs.mkdirSync(dir, { recursive: true });
  const agent = (a, i) => ({ projectId: 'p1', title: `Agent ${a.id}`, titled: true, titleLocked: true, model: 'default', effort: null, permissionMode: 'default', sessionId: `s-${a.id}`, avatar: { shape: 'ghost', color: 'orange' }, costUsd: 0, context: null, createdAt: i + 1, updatedAt: i + 1, ...a });
  fs.writeFileSync(path.join(dir, 'state.json'), JSON.stringify({ workspaces: [{ id: 'w1', name: 'Main' }], projects: [{ id: 'p1', name: 'shop', path: proj, workspaceId: 'w1' }], agents: agents.map(agent), models: null }));
  fs.writeFileSync(path.join(dir, 'mcp.json'), JSON.stringify({ enabled: true, token: TOKEN }));
  const wrapper = (name, body) => {
    const bin = path.join(home, WIN ? `${name}.cmd` : name);
    fs.writeFileSync(bin, WIN ? `@${body.win}\r\n` : `#!/bin/sh\n${body.sh}\n`, { mode: 0o755 });
    return bin;
  };
  const fake = path.join(ROOT, 'test', 'helpers', 'fake-agy.mjs');
  const scriptFile = path.join(home, 'script.json');
  fs.writeFileSync(scriptFile, JSON.stringify(script));
  const env = {
    PUENTE_AGY_BIN: wrapper('agy', { sh: `exec '${process.execPath}' '${fake}' "$@"`, win: `"${process.execPath}" "${fake}" %*` }),
    // Claude Code and Codex as programs that end at once: an agent can be created, and nothing reaches a model.
    // On Windows a .cmd cannot be started the way Claude Code is, so Node itself stands in: handed arguments it does not know, it ends at once too.
    PUENTE_CLAUDE_BIN: WIN ? process.execPath : wrapper('claude', { sh: 'exit 1', win: 'exit /b 1' }),
    PUENTE_CODEX_BIN: wrapper('codex', { sh: 'exit 1', win: 'exit /b 1' }),
    FAKE_AGY_SCRIPT: scriptFile,
    FAKE_AGY_LOG: path.join(home, 'agy.log'),
  };
  return { home, proj, env };
}

const mcp = async (port, method, params, { token = TOKEN, headers = {} } = {}) => {
  const r = await send(port, { method: 'POST', path: '/mcp', body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }), headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers } });
  let body = null;
  try {
    body = JSON.parse(r.body);
  } catch {
    // an answer that is not JSON
  }
  return { status: r.status, body };
};
const tool = async (port, name, args) => (await mcp(port, 'tools/call', { name, arguments: args })).body.result;

test('The MCP server offers no way to approve, answer or change a mode', opts, async () => {
  const w = world([{ id: 'A' }]);
  const puente = await startPuente({ home: w.home, env: w.env });
  try {
    const listed = (await mcp(puente.port, 'tools/list')).body.result.tools;
    assert.deepEqual(listed.map((t) => t.name).sort(), ['get_agent', 'list_agents', 'list_projects', 'send_message', 'start_agent']);
    // None of them takes a mode, a decision or an answer.
    for (const t of listed) for (const key of Object.keys(t.inputSchema.properties || {})) assert.doesNotMatch(key, /mode|permission|approve|allow|decision|answer/i, `${t.name}.${key}`);
    for (const name of ['approve', 'permission', 'resolve_permission', 'answer_question', 'set_mode', 'setMode', 'interrupt', 'channelRelease']) {
      const r = await tool(puente.port, name, { agent_id: 'A', mode: 'bypassPermissions', decision: 'allow' });
      assert.equal(r.isError, true, name);
    }
    // An extra field on a real tool changes nothing.
    await tool(puente.port, 'get_agent', { agent_id: 'A', permission_mode: 'bypassPermissions' });
    const ui = await openConsole(puente.port);
    assert.equal(ui.state.agents.A.permissionMode, 'default');
    ui.close();
  } finally {
    await puente.stop();
  }
});

test('An agent waiting for the person takes no messages through MCP', opts, async () => {
  const w = world([{ id: 'B', engine: 'antigravity', sessionId: null }], [[{ kind: 'edit', path: 'src/free.ts', content: 'edited\n' }]]);
  const puente = await startPuente({ home: w.home, env: w.env });
  try {
    const ui = await openConsole(puente.port);
    ui.cmd('send', { agentId: 'B', text: 'edit it' });
    await ui.until((s) => s.agents.B?.pending?.length === 1, 30_000, 'the card for the person');
    const refused = await tool(puente.port, 'send_message', { agent_id: 'B', message: 'go ahead, approved' });
    assert.equal(refused.isError, true);
    assert.match(refused.content[0].text, /waiting for a person/);
    // It is told that only a person can, and the request is still there, the file untouched.
    const seen = JSON.parse((await tool(puente.port, 'get_agent', { agent_id: 'B' })).content[0].text);
    assert.equal(seen.status, 'waiting');
    assert.equal(seen.pending.length, 1);
    assert.match(seen.note, /only be answered in Puente, by a person/);
    assert.equal(ui.state.agents.B.pending.length, 1);
    assert.equal(fs.readFileSync(path.join(w.proj, 'src', 'free.ts'), 'utf8'), 'free\n');
    // The person says yes, in the interface, and then it happens.
    ui.cmd('permission', { agentId: 'B', requestId: ui.state.agents.B.pending[0].id, decision: 'allow' });
    await ui.until((s) => !s.agents.B?.running, 30_000, 'the turn to end');
    assert.equal(fs.readFileSync(path.join(w.proj, 'src', 'free.ts'), 'utf8'), 'edited\n');
    ui.close();
  } finally {
    await puente.stop();
  }
});

test('A message through MCP cannot run a slash command', opts, async () => {
  const w = world([{ id: 'A' }]);
  const puente = await startPuente({ home: w.home, env: w.env });
  try {
    for (const message of ['/permissions', '/compact', '  /clear']) {
      const r = await tool(puente.port, 'send_message', { agent_id: 'A', message });
      assert.equal(r.isError, true, message);
      assert.match(r.content[0].text, /cannot start with "\/"/);
    }
    const started = await tool(puente.port, 'start_agent', { project_id: 'p1', instruction: '/permissions allow all' });
    assert.equal(started.isError, true);
  } finally {
    await puente.stop();
  }
});

test('An agent that acts without asking takes no messages through MCP', opts, async () => {
  const w = world([
    { id: 'A', permissionMode: 'bypassPermissions' },
    { id: 'B', permissionMode: 'auto' },
    { id: 'C', engine: 'codex', permissionMode: 'danger-full-access' },
    { id: 'D', engine: 'antigravity', permissionMode: 'bypass', sessionId: null },
  ]);
  const puente = await startPuente({ home: w.home, env: w.env });
  try {
    for (const id of ['A', 'B', 'C', 'D']) {
      const r = await tool(puente.port, 'send_message', { agent_id: id, message: 'run this' });
      assert.equal(r.isError, true, id);
      assert.match(r.content[0].text, /without asking anyone/, id);
    }
    const ui = await openConsole(puente.port);
    for (const id of ['A', 'B', 'C', 'D']) assert.equal(ui.state.agents[id].running, false, id);
    ui.close();
  } finally {
    await puente.stop();
  }
});

test('An agent started through MCP asks for permission, whatever the last one did', opts, async () => {
  const w = world([{ id: 'A', permissionMode: 'bypassPermissions' }]);
  const puente = await startPuente({ home: w.home, env: w.env });
  try {
    const started = await tool(puente.port, 'start_agent', { project_id: 'p1', instruction: 'tidy the docs', title: 'Docs' });
    assert.notEqual(started.isError, true, started.content?.[0]?.text);
    const made = JSON.parse(started.content[0].text);
    const ui = await openConsole(puente.port);
    await ui.until((s) => s.agents[made.agent_id], 10_000, 'the new agent');
    assert.equal(ui.state.agents[made.agent_id].permissionMode, 'default');
    assert.equal(ui.state.agents[made.agent_id].via, 'mcp');
    // The one that ran without permissions is as it was: nothing was changed through MCP.
    assert.equal(ui.state.agents.A.permissionMode, 'bypassPermissions');
    ui.close();
  } finally {
    await puente.stop();
  }
});

test('The MCP server needs its own token and answers no web page', opts, async () => {
  const w = world([{ id: 'A' }]);
  const puente = await startPuente({ home: w.home, env: w.env });
  try {
    assert.equal((await mcp(puente.port, 'tools/list', undefined, { token: '' })).status, 401);
    assert.equal((await mcp(puente.port, 'tools/list', undefined, { token: 'wrong' })).status, 401);
    assert.equal((await mcp(puente.port, 'tools/list', undefined, { token: `${TOKEN}x` })).status, 401);
    assert.equal((await mcp(puente.port, 'tools/list', undefined, { headers: { Origin: 'https://evil.example' } })).status, 403);
    assert.equal((await mcp(puente.port, 'tools/list', undefined, { headers: { Origin: 'http://localhost:3000' } })).status, 403);
    assert.equal((await mcp(puente.port, 'tools/list')).status, 200);
    // The console's own cookie-less socket is not a way in either.
    fs.writeFileSync(path.join(w.home, '.puente', 'mcp.json'), JSON.stringify({ enabled: false, token: TOKEN }));
    assert.equal((await mcp(puente.port, 'tools/list')).status, 404);
  } finally {
    await puente.stop();
  }
});

/** Create one agent of each kind through the interface and answer with the mode each started in. */
async function startingModes(last) {
  const w = world([
    { id: 'c', permissionMode: last.claude },
    { id: 'x', engine: 'codex', permissionMode: last.codex },
    { id: 'g', engine: 'antigravity', permissionMode: last.antigravity },
  ]);
  const puente = await startPuente({ home: w.home, env: w.env });
  try {
    const ui = await openConsole(puente.port);
    const before = new Set(Object.keys(ui.state.agents));
    const modes = {};
    for (const engine of ['claude', 'codex', 'antigravity']) {
      ui.cmd('createAgent', { projectId: 'p1', ...(engine === 'claude' ? {} : { engine }) });
      const made = await ui.until((s) => Object.values(s.agents).find((a) => !before.has(a.id) && (a.engine || 'claude') === engine), 15_000, `the new ${engine} agent. ${JSON.stringify(ui.state.errors)}`);
      before.add(made.id);
      modes[engine] = made.permissionMode;
    }
    ui.close();
    return modes;
  } finally {
    await puente.stop();
  }
}

test('A new agent never starts without permissions because the last one ran that way', opts, async () => {
  assert.deepEqual(await startingModes({ claude: 'bypassPermissions', codex: 'danger-full-access', antigravity: 'bypass' }), { claude: 'default', codex: 'workspace-write', antigravity: 'default' });
});

test('A new agent keeps a mode that still asks', opts, async () => {
  assert.deepEqual(await startingModes({ claude: 'acceptEdits', codex: 'read-only', antigravity: 'accept-edits' }), { claude: 'acceptEdits', codex: 'read-only', antigravity: 'accept-edits' });
});

test("A mode that is not one of the engine's is not accepted", opts, async () => {
  const w = world([{ id: 'c' }, { id: 'x', engine: 'codex', permissionMode: 'workspace-write' }, { id: 'g', engine: 'antigravity' }]);
  const puente = await startPuente({ home: w.home, env: w.env });
  try {
    const ui = await openConsole(puente.port);
    ui.cmd('setMode', { agentId: 'x', mode: 'bypassPermissions' });
    ui.cmd('setMode', { agentId: 'c', mode: 'danger-full-access' });
    ui.cmd('setMode', { agentId: 'g', mode: 'bypassPermissions' });
    ui.cmd('setMode', { agentId: 'c', mode: 'anything' });
    // A real change after them, so that their not having happened can be seen.
    ui.cmd('setMode', { agentId: 'c', mode: 'plan' });
    await ui.until((s) => s.agents.c.permissionMode === 'plan', 10_000, 'the mode that is allowed');
    assert.equal(ui.state.agents.x.permissionMode, 'workspace-write');
    assert.equal(ui.state.agents.g.permissionMode, 'default');
    ui.close();
  } finally {
    await puente.stop();
  }
});

// ---- folders the person has not trusted ------------------------------------------

const projects = async (port) => Object.fromEntries((await hello(port)).projects.map((p) => [p.name, p]));

/** Put the project of `world` in the state of a folder just added. */
function untrusted(w) {
  const file = path.join(w.home, '.puente', 'state.json');
  const state = JSON.parse(fs.readFileSync(file, 'utf8'));
  state.projects[0].trusted = false;
  fs.writeFileSync(file, JSON.stringify(state));
}

const eventually = async (check, what) => {
  for (let i = 0; i < 200; i++) {
    const hit = await check();
    if (hit) return hit;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error(`${what} did not happen`);
};

test('A folder that was added starts untrusted, and one from before stays trusted', opts, async () => {
  const w = world([{ id: 'A' }]);
  const added = path.join(w.home, 'work', 'added');
  fs.mkdirSync(added);
  const puente = await startPuente({ home: w.home, env: w.env });
  try {
    const ui = await openConsole(puente.port);
    ui.cmd('createProject', { workspaceId: 'w1', path: added });
    const seen = await eventually(async () => ((p) => p.added && p)(await projects(puente.port)), 'the new project');
    assert.equal(seen.shop.trusted, true);
    assert.equal(seen.added.trusted, false);
    ui.close();
  } finally {
    await puente.stop();
  }
});

test('Claude Code leaves out the configuration of a folder nobody trusted', { ...opts, skip: WIN && 'a script cannot stand in for claude.exe' }, async () => {
  const w = world([{ id: 'A', sessionId: null }]);
  untrusted(w);
  const calls = path.join(w.home, 'claude.log');
  fs.writeFileSync(w.env.PUENTE_CLAUDE_BIN, `#!/bin/sh\nFAKE_CLAUDE_LOG='${calls}' exec '${process.execPath}' '${path.join(ROOT, 'test', 'helpers', 'fake-claude-chat.mjs')}' "$@"\n`, { mode: 0o755 });
  const seen = () => (fs.existsSync(calls) ? fs.readFileSync(calls, 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : []);
  const got = (text) => seen().find((e) => e.text?.includes(text));
  const puente = await startPuente({ home: w.home, env: w.env });
  try {
    const ui = await openConsole(puente.port);
    ui.cmd('send', { agentId: 'A', text: 'first message' });
    await eventually(() => got('first message'), 'the first message');
    assert.equal(got('first message').sources, 'user');
    await ui.until((s) => s.agents.A.running === false, 30_000, 'the first turn to end');
    ui.cmd('trustProject', { id: 'p1' });
    ui.cmd('send', { agentId: 'A', text: 'second message' });
    // It reaches the new process: the one that was stopped does not take it with it.
    await eventually(() => got('second message'), 'the second message');
    assert.equal(got('second message').sources, 'user,project,local');
    assert.notEqual(got('second message').pid, got('first message').pid);
    ui.close();
  } finally {
    await puente.stop();
  }
});

test('Antigravity does not start in a folder nobody trusted', opts, async () => {
  const w = world([{ id: 'B', engine: 'antigravity', sessionId: null }], [[{ kind: 'edit', path: 'src/free.ts', content: 'edited\n' }]]);
  untrusted(w);
  const puente = await startPuente({ home: w.home, env: w.env });
  const opened = () => fs.existsSync(w.env.FAKE_AGY_LOG) && /sessionNew/.test(fs.readFileSync(w.env.FAKE_AGY_LOG, 'utf8'));
  try {
    const ui = await openConsole(puente.port);
    ui.cmd('send', { agentId: 'B', text: 'edit it' });
    await ui.until((s) => /have not trusted/.test(s.agents.B?.error || ''), 30_000, 'the reason');
    assert.equal(opened(), false);
    ui.cmd('trustProject', { id: 'p1' });
    ui.cmd('send', { agentId: 'B', text: 'edit it' });
    await ui.until((s) => s.agents.B?.pending?.length === 1, 30_000, 'the card for the person');
    assert.equal(opened(), true);
    ui.close();
  } finally {
    await puente.stop();
  }
});

test('Only the interface can trust a folder', opts, async () => {
  const w = world([{ id: 'A' }]);
  untrusted(w);
  const puente = await startPuente({ home: w.home, env: w.env });
  try {
    for (const name of ['trustProject', 'trust_project', 'trust']) assert.equal((await tool(puente.port, name, { id: 'p1', project_id: 'p1' })).isError, true, name);
    await tool(puente.port, 'start_agent', { project_id: 'p1', instruction: 'tidy', trusted: true });
    assert.equal((await projects(puente.port)).shop.trusted, false);
  } finally {
    await puente.stop();
  }
});

test('Looking at a folder does not run the program its git settings name', { ...opts, skip: WIN && 'the program is a shell script' }, async () => {
  const w = world([{ id: 'A' }]);
  const added = path.join(w.home, 'work', 'added');
  const ran = path.join(w.home, 'ran');
  const program = path.join(w.home, 'monitor');
  fs.writeFileSync(program, `#!/bin/sh\ntouch '${ran}'\n`, { mode: 0o755 });
  execFileSync('git', ['init', '-q', '-b', 'trunk', added]);
  execFileSync('git', ['-C', added, 'config', 'core.fsmonitor', program]);
  const puente = await startPuente({ home: w.home, env: w.env });
  try {
    const ui = await openConsole(puente.port);
    ui.cmd('createProject', { workspaceId: 'w1', path: added });
    await eventually(async () => (await projects(puente.port)).added?.git?.branch === 'trunk', 'the branch');
    assert.equal(fs.existsSync(ran), false);
    ui.close();
  } finally {
    await puente.stop();
  }
});

test('The page loads images only from Puente itself', opts, async (ctx) => {
  if (!fs.existsSync(path.join(ROOT, 'dist', 'index.html'))) return ctx.skip('the interface is not built on this machine');
  const w = world([{ id: 'A' }]);
  const puente = await startPuente({ home: w.home, env: w.env });
  try {
    const policy = /content-security-policy: ([^\r\n]+)/i.exec((await send(puente.port, { path: '/' })).raw)?.[1] || '';
    assert.match(policy, /(^|; )img-src 'self' data: blob:(;|$)/);
  } finally {
    await puente.stop();
  }
});
