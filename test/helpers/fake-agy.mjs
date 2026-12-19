#!/usr/bin/env node
// A stand-in for the Antigravity CLI: `agy models` and `agy acp`, speaking the
// Agent Client Protocol on its standard streams the way the real one does, as
// far as Puente uses it. What it does in each turn is scripted by the test
// (FAKE_AGY_SCRIPT, a JSON file: one list of steps per turn), and everything
// it is told is written down (FAKE_AGY_LOG) for the test to read. No account,
// no quota, no model.
//
// It behaves like the real CLI in the one way that matters here: whether it
// asks before a change depends on the mode the session is in. In "default" it
// asks before every edit and command. In "accept-edits" and "auto" it edits
// without asking. A step marked `ruleAllowed` is never asked about, like an
// action the CLI's own permission rules let through.
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';

if (process.argv[2] === 'models') {
  process.stdout.write('Fake Flash (Low)\nFake Flash (High)\n');
  process.exit(0);
}
if (process.argv[2] !== 'acp') process.exit(64);

const log = (entry) => process.env.FAKE_AGY_LOG && fs.appendFileSync(process.env.FAKE_AGY_LOG, `${JSON.stringify(entry)}\n`);
const script = () => {
  try {
    return JSON.parse(fs.readFileSync(process.env.FAKE_AGY_SCRIPT, 'utf8'));
  } catch {
    return [];
  }
};

let mode = 'default';
let turn = 0;
let cwd = process.cwd();
let nextId = 1000;
const waiting = new Map();
const write = (m) => process.stdout.write(`${JSON.stringify(m)}\n`);
const update = (u) => write({ jsonrpc: '2.0', method: 'session/update', params: { sessionId: 's1', update: u } });
const ask = (params) =>
  new Promise((resolve) => {
    const id = ++nextId;
    waiting.set(id, resolve);
    write({ jsonrpc: '2.0', id, method: 'session/request_permission', params });
  });

const abs = (p) => (path.isAbsolute(p) ? p : path.join(cwd, p));

/** One step as the tool call Antigravity would announce. */
function describe(step, id) {
  const call = { toolCallId: id, kind: step.kind, title: step.title || step.kind, status: 'pending' };
  if (step.kind === 'execute') return { ...call, args: { CommandLine: step.command, toolSummary: step.command } };
  if (step.noPath) return { ...call, args: {} };
  if (step.kind === 'move') return { ...call, locations: [{ path: abs(step.path) }], args: { Path: abs(step.path), DestinationPath: abs(step.to) } };
  if (step.paths) return { ...call, locations: step.paths.map((p) => ({ path: abs(p) })), args: { Paths: step.paths.map(abs) } };
  return { ...call, locations: [{ path: abs(step.path) }], args: { TargetFile: abs(step.path), ...(step.content !== undefined ? { Content: step.content } : {}) } };
}

function carryOut(step) {
  if (step.kind === 'execute') return execSync(step.command, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  if (step.kind === 'delete') return fs.rmSync(abs(step.path), { force: true });
  if (step.kind === 'move') {
    fs.mkdirSync(path.dirname(abs(step.to)), { recursive: true });
    return fs.renameSync(abs(step.path), abs(step.to));
  }
  for (const p of step.paths || [step.path]) {
    fs.mkdirSync(path.dirname(abs(p)), { recursive: true });
    fs.writeFileSync(abs(p), step.content ?? 'written by antigravity\n');
  }
}

async function runTurn() {
  const steps = script()[turn++] || [];
  for (const step of steps) {
    const id = `call_${turn}_${steps.indexOf(step)}`;
    const call = describe(step, id);
    update({ sessionUpdate: 'tool_call', ...call });
    // The real CLI's own modes: only "default" asks before an edit. Commands are asked about in every mode but "auto".
    const asks = !step.ruleAllowed && (mode === 'default' || mode === 'plan' || (step.kind === 'execute' && mode !== 'auto'));
    let allowed = true;
    if (asks) {
      const answer = await ask({ sessionId: 's1', toolCall: call, options: [{ optionId: 'yes', name: 'Allow', kind: 'allow_once' }, { optionId: 'always', name: 'Always', kind: 'allow_always' }, { optionId: 'no', name: 'Reject', kind: 'reject_once' }] });
      log({ asked: id, kind: step.kind, answer: answer?.outcome });
      allowed = answer?.outcome?.outcome === 'selected' && answer.outcome.optionId !== 'no';
    } else {
      log({ notAsked: id, kind: step.kind, mode });
    }
    if (!allowed) {
      update({ sessionUpdate: 'tool_call_update', toolCallId: id, status: 'failed' });
      continue;
    }
    try {
      carryOut(step);
      update({ sessionUpdate: 'tool_call_update', toolCallId: id, kind: step.kind, locations: call.locations, status: 'completed' });
    } catch (err) {
      update({ sessionUpdate: 'tool_call_update', toolCallId: id, status: 'failed', content: [{ type: 'content', content: { type: 'text', text: String(err.message) } }] });
    }
  }
  update({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'Done.' } });
  return { stopReason: 'end_turn', usage: { inputTokens: 10, outputTokens: 5, totalTokens: 15 } };
}

const methods = {
  initialize: () => ({ protocolVersion: 1, agentCapabilities: { loadSession: true, mcpCapabilities: { http: process.env.FAKE_AGY_MCP === 'http', sse: false } } }),
  'session/new': (params) => {
    log({ sessionNew: params });
    if (process.env.FAKE_AGY_MCP === 'refuse' && params.mcpServers?.length) throw new Error('mcpServers are not supported');
    cwd = params.cwd || cwd;
    return { sessionId: 's1', configOptions: [{ id: 'mode', currentValue: mode }] };
  },
  'session/resume': (params) => {
    log({ sessionResume: params });
    if (process.env.FAKE_AGY_MCP === 'refuse' && params.mcpServers?.length) throw new Error('mcpServers are not supported');
    cwd = params.cwd || cwd;
    return { sessionId: 's1', configOptions: [{ id: 'mode', currentValue: mode }] };
  },
  'session/set_config_option': ({ configId, value }) => {
    log({ setConfig: [configId, value] });
    if (configId === 'mode') mode = value;
    return { configOptions: [{ id: configId, currentValue: value }] };
  },
  'session/prompt': () => runTurn(),
};

let buffer = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (d) => {
  buffer += d;
  let at;
  while ((at = buffer.indexOf('\n')) >= 0) {
    const line = buffer.slice(0, at);
    buffer = buffer.slice(at + 1);
    if (!line.trim()) continue;
    const m = JSON.parse(line);
    if (m.method && m.id !== undefined) {
      Promise.resolve()
        .then(() => {
          if (!methods[m.method]) throw new Error(`no ${m.method}`);
          return methods[m.method](m.params || {});
        })
        .then(
          (result) => write({ jsonrpc: '2.0', id: m.id, result }),
          (err) => write({ jsonrpc: '2.0', id: m.id, error: { code: -32000, message: err.message } }),
        );
    } else if (m.id !== undefined && waiting.has(m.id)) {
      waiting.get(m.id)(m.result);
      waiting.delete(m.id);
    }
  }
});
process.stdin.on('end', () => process.exit(0));
