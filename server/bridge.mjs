// One engine asking the other for help, when the person tells it to.
//
// A Claude Code agent gets a tool named "codex": it hands Codex a task in the
// same folder. A Codex agent gets a tool named "claude": it asks Claude Code
// for a second opinion. Each call runs on the other subscription, and what it
// used is added to the agent's own tally so the interface can show it.
//
// The Claude → Codex call goes through Puente's permission card like any
// other tool, so a person sees the request before it runs. The Codex → Claude
// call cannot ask anyone, so that consultation is read-only by construction.
import { VERSION } from './version.mjs';
import crypto from 'node:crypto';
import { claudeLaunch } from './claude.mjs';
import { createSdkMcpServer, tool, query } from '@anthropic-ai/claude-agent-sdk';
import { z } from 'zod';
import { codexStatus, consultCodex, codexModels, codexDefaultModel } from './codex.mjs';
import { recordUsage, recordClaude } from './usage.mjs';
import { CHANNEL_TOOLS, CHANNEL_TOOL_NAMES, channelActions } from './channel.mjs';
import { CREW_TOOLS, CREW_TOOL_NAMES, crewCall } from './crew.mjs';
import { REASONS, checkAll, patchTargets } from './guard.mjs';
import { settingSourcesFor } from './trust.mjs';

const clip = (s, n) => (s.length > n ? s.slice(0, n) + `\n… ${s.length - n} more characters` : s);

// ---- the project's channel, for both engines --------------------------------------

const channelContext = (rt) => ({ projectId: rt.agent.projectId, agent: rt.agent, root: rt.cwd(), others: () => rt.hub.peers?.(rt) || [] });

/** Run one channel tool for this agent and shape the answer as an MCP tool result. */
function channelCall(rt, name, args) {
  const r = channelActions[name](channelContext(rt), args || {});
  return r.error ? { content: [{ type: 'text', text: r.error }], isError: true } : { content: [{ type: 'text', text: r.text }] };
}

const CHANNEL_SHAPES = {
  claim: { what: z.string().describe(CHANNEL_TOOLS[0].properties.what.description), paths: z.array(z.string()).optional().describe(CHANNEL_TOOLS[0].properties.paths.description) },
  release: {},
  channel_post: { text: z.string().describe('The note.') },
  channel_read: {},
};

/**
 * The in-process MCP server a Claude Code agent is started with: the project's
 * channel always, and Codex when this machine has it.
 */
const CREW_SHAPES = {
  set_title: { title: z.string().describe(CREW_TOOLS[0].properties.title.description) },
  spawn_agent: {
    task: z.string().describe(CREW_TOOLS[1].properties.task.description),
    title: z.string().describe(CREW_TOOLS[1].properties.title.description),
    engine: z.enum(['claude', 'codex']).optional().describe(CREW_TOOLS[1].properties.engine.description),
  },
  agent_message: { agent_id: z.string().describe(CREW_TOOLS[2].properties.agent_id.description), message: z.string().describe(CREW_TOOLS[2].properties.message.description) },
  agents_wait: { agent_ids: z.array(z.string()).optional().describe(CREW_TOOLS[3].properties.agent_ids.description), minutes: z.number().optional().describe(CREW_TOOLS[3].properties.minutes.description) },
};

export function toolsFor(rt, more = []) {
  const tools = CHANNEL_TOOLS.map((t) => tool(t.name, t.description, CHANNEL_SHAPES[t.name], async (args) => channelCall(rt, t.name, args)));
  for (const t of CREW_TOOLS) tools.push(tool(t.name, t.description, CREW_SHAPES[t.name], async (args) => crewCall(rt, t.name, args)));
  const codex = codexTool(rt);
  if (codex) tools.push(codex);
  // Tools only some agents get, such as the one that answers the glasses.
  tools.push(...more);
  return createSdkMcpServer({ name: 'puente', version: VERSION, tools });
}

// ---- Claude Code → Codex ----------------------------------------------------------

/** The tool that hands Codex a task, or null when this machine has no Codex to offer. */
function codexTool(rt) {
  const codex = codexStatus();
  if (!codex.available || !codex.loggedIn) return null;
  const models = codexModels();
  const usual = codexDefaultModel();
  const offered = models.length ? ` Models on this account, newest first: ${models.map((m) => `${m.value} (${m.description})`).join(' ')}` : '';
  return tool(
        'codex',
        "Hand a task to Codex, OpenAI's coding agent, which runs on the user's ChatGPT plan in this same project folder. Use it only when the user asks for Codex, for GPT, for a second opinion from the other model, or to split work between both. Codex starts with no knowledge of this conversation: put everything it needs in the prompt. By default it can read and run commands but not change files; set allow_edits to true only when the user wants Codex to make the changes itself. Returns Codex's final answer and the files it changed.",
        {
          prompt: z.string().describe('The complete task or question for Codex.'),
          allow_edits: z.boolean().optional().describe('Let Codex edit files inside the project folder. Default false.'),
          model: z
            .string()
            .optional()
            .describe(`Which Codex model runs the task. Set it only when the user names one, by family ("terra") or in full; otherwise leave it out and Codex uses the user's default${usual ? ` (${usual})` : ''}.${offered}`),
          effort: z.enum(['low', 'medium', 'high', 'xhigh']).optional().describe("Reasoning effort for Codex. Set it only when the user asks for one; otherwise leave it out."),
        },
        async (args) => {
          try {
            // The Codex that does it asks Puente before each change, in the name of this agent: what others hold stays held.
            const r = await consultCodex({ cwd: rt.cwd(), prompt: String(args.prompt || ''), allowEdits: !!args.allow_edits, threadId: rt.agent.codexThread, model: args.model, effort: args.effort, forRuntime: rt });
            rt.agent.codexThread = r.threadId || rt.agent.codexThread;
            rt.agent.codexTokens = (rt.agent.codexTokens || 0) + r.tokens;
            rt.agent.codexUsd = (rt.agent.codexUsd || 0) + r.usd;
            recordUsage(rt.agent, r.usage);
            rt.changed();
            const changed = r.files.length ? `\n\nFiles Codex changed: ${r.files.join(', ')}` : '';
            const ran = r.model ? `\n\nCodex model: ${r.model}` : '';
            return { content: [{ type: 'text', text: clip(r.text || '(Codex returned no text)', 30_000) + changed + ran }] };
          } catch (err) {
            return { content: [{ type: 'text', text: `Codex could not do it: ${err?.message || err}` }], isError: true };
          }
        },
      );
}

// ---- Codex → Claude Code ----------------------------------------------------------

/** A token that exists only while this server runs: it lets the Codex processes Puente starts call back, and nobody else. */
export const BRIDGE_TOKEN = crypto.randomBytes(24).toString('base64url');

const READ_ONLY = ['Read', 'Grep', 'Glob'];
const CHANGES = ['Edit', 'Write', 'MultiEdit', 'NotebookEdit', 'Bash', 'KillShell', 'Agent', 'Task', 'WebFetch', 'WebSearch'];

/** Ask Claude Code a question about the project. It can read files and nothing else. */
async function consultClaude({ cwd, prompt, sessionId, settingSources }) {
  const q = query({
    prompt,
    options: {
      ...claudeLaunch(),
      cwd,
      settingSources,
      systemPrompt: { type: 'preset', preset: 'claude_code' },
      permissionMode: 'default',
      allowedTools: READ_ONLY,
      disallowedTools: CHANGES,
      stderr: () => {},
      ...(sessionId ? { resume: sessionId } : {}),
    },
  });
  let text = '';
  let session = sessionId || null;
  let total = 0;
  let tokens = 0;
  let models = null;
  for await (const m of q) {
    if (m.type === 'system' && m.subtype === 'init') session = m.session_id;
    if (m.type === 'result') {
      text = typeof m.result === 'string' ? m.result : '';
      total = typeof m.total_cost_usd === 'number' ? m.total_cost_usd : 0;
      models = m.modelUsage || null;
      tokens = Object.values(m.modelUsage || {}).reduce((n, u) => n + (u.inputTokens || 0) + (u.outputTokens || 0) + (u.cacheReadInputTokens || 0) + (u.cacheCreationInputTokens || 0), 0);
      if (m.subtype !== 'success' || m.is_error) throw new Error(text || m.subtype);
    }
  }
  return { text, sessionId: session, total, tokens, models };
}

const CLAUDE_TOOL = {
  name: 'claude',
  description:
    "Ask Claude Code, Anthropic's coding agent, which runs on the user's Claude plan in this same project folder. Use it only when the user asks for Claude, for a second opinion from the other model, or for a review by it. It can read the project's files but cannot change anything or run commands. It starts with no knowledge of your conversation: put everything it needs in the prompt. Returns its answer.",
  inputSchema: { type: 'object', properties: { prompt: { type: 'string', description: 'The complete question or review request for Claude.' } }, required: ['prompt'], additionalProperties: false },
  annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
};

const bearerOk = (req) => {
  const given = /^Bearer\s+(.+)$/i.exec(req.headers.authorization || '')?.[1] || '';
  return given.length === BRIDGE_TOKEN.length && crypto.timingSafeEqual(Buffer.from(given), Buffer.from(BRIDGE_TOKEN));
};

/**
 * What a tool call would change, as paths: the files of a patch, whatever
 * form the engine hands it in. Null when the call changes no file that can be
 * named, which is not this check's business.
 */
export function targetsOf(call) {
  const input = call?.tool_input;
  const texts = [];
  if (typeof input === 'string') texts.push(input);
  else if (input && typeof input === 'object') {
    for (const value of [input.command, input.patch, input.input]) {
      if (typeof value === 'string') texts.push(value);
      else if (Array.isArray(value)) texts.push(value.filter((v) => typeof v === 'string').join('\n'));
    }
  }
  for (const text of texts) {
    const files = patchTargets(text);
    if (files) return files;
  }
  return null;
}

/** The command line of a tool call that runs one, however the engine hands it: a string, or the list of arguments of a shell. */
export function commandOf(call) {
  const value = call?.tool_input?.command ?? call?.tool_input?.cmd;
  if (typeof value === 'string') return value;
  if (!Array.isArray(value) || !value.every((v) => typeof v === 'string')) return '';
  // ["bash", "-lc", "the command"]: the last word is the command line itself.
  if (value.length >= 3 && /^(.*\/)?(ba|z|da|k)?sh$/.test(value[0]) && /^-[a-z]*c$/.test(value[1])) return value.slice(2).join(' ');
  return value.map((v) => (/[\s'"$`\\|&;<>*?]/.test(v) ? `'${v.replace(/'/g, `'\\''`)}'` : v)).join(' ');
}

/**
 * The question Codex's hook asks before a tool runs: may this agent do this?
 * `rt` is the agent the Codex process works for, which for a task handed over
 * by Claude Code is the Claude Code agent. Answers { allow } or { allow:
 * false, reason }. The hook treats anything else, and any failure, as a no.
 */
export async function handleGuard(req, res, rt) {
  const send = (code, body) => {
    res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    res.end(JSON.stringify(body));
  };
  if (!bearerOk(req) || !rt) return send(401, { error: 'unauthorized' });
  if (req.method !== 'POST') return send(405, { error: 'method' });
  let body = '';
  for await (const chunk of req) {
    body += chunk;
    if (body.length > 8 << 20) return send(413, { error: 'too large' });
  }
  let call;
  try {
    call = JSON.parse(body);
  } catch {
    return send(400, { error: 'not json' });
  }
  // The hook is alive for this agent: without this, a change that arrives unasked means the hook never ran.
  rt.hookSeen = Date.now();
  let why = null;
  try {
    const files = targetsOf(call);
    const cwd = typeof call.cwd === 'string' && call.cwd ? call.cwd : rt.cwd();
    if (files) {
      for (const file of files) rt.asked?.add(String(file));
      why = checkAll(files, cwd, (file) => rt.hub.guard(rt, file));
    } else {
      // Not a patch: a command, which is refused when it plainly writes to a held path.
      const command = commandOf(call);
      if (command) why = rt.hub.guardCommand?.(rt, command, cwd) || null;
    }
  } catch (err) {
    console.error(`[${rt.agent?.id}] guard question failed`, err);
    why = REASONS.failed(err?.message || String(err));
  }
  return send(200, why ? { allow: false, reason: why } : { allow: true });
}

/**
 * The MCP endpoint a Codex agent started by Puente is pointed at. `rt` is that
 * agent's runtime. Plain JSON answers, like Puente's public MCP server.
 */
export async function handleBridge(req, res, rt) {
  const send = (code, body) => {
    res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    res.end(body === undefined ? '' : JSON.stringify(body));
  };
  if (!bearerOk(req) || !rt) return send(401, { error: 'unauthorized' });
  if (req.method === 'GET') return send(405, { error: 'no stream' });
  if (req.method !== 'POST') return send(200, {});
  let body = '';
  for await (const chunk of req) body += chunk;
  let msg;
  try {
    msg = JSON.parse(body);
  } catch {
    return send(400, { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } });
  }
  if (msg.id === undefined) return send(202);
  const reply = (result) => send(200, { jsonrpc: '2.0', id: msg.id, result });
  // Antigravity gets the project's channel and nothing else: the other tools are Codex's, tested with it.
  const channelOnly = rt.agent.engine === 'antigravity';
  switch (msg.method) {
    case 'initialize':
      return reply({ protocolVersion: msg.params?.protocolVersion || '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'puente', version: VERSION } });
    case 'ping':
      return reply({});
    case 'tools/list':
      return reply({ tools: [...(channelOnly ? [] : [CLAUDE_TOOL]), ...[...CHANNEL_TOOLS, ...(channelOnly ? [] : CREW_TOOLS)].map((t) => ({ name: t.name, description: t.description, inputSchema: { type: 'object', properties: t.properties, required: t.required, additionalProperties: false } }))] });
    case 'tools/call': {
      if (CHANNEL_TOOL_NAMES.includes(msg.params?.name)) return reply(channelCall(rt, msg.params.name, msg.params.arguments));
      if (channelOnly) return reply({ content: [{ type: 'text', text: 'Unknown tool.' }], isError: true });
      if (CREW_TOOL_NAMES.includes(msg.params?.name)) return reply(await crewCall(rt, msg.params.name, msg.params.arguments || {}));
      if (msg.params?.name !== 'claude') return reply({ content: [{ type: 'text', text: 'Unknown tool.' }], isError: true });
      const prompt = String(msg.params?.arguments?.prompt || '').trim();
      if (!prompt) return reply({ content: [{ type: 'text', text: 'Missing "prompt".' }], isError: true });
      // Codex reports this call itself, so the conversation already shows it.
      try {
        const r = await consultClaude({ cwd: rt.cwd(), prompt, sessionId: rt.agent.claudeSession, settingSources: settingSourcesFor(rt.agent) });
        // The session carries its running total, so this is what the consultations cost so far, not a sum to add to.
        const a = rt.agent;
        const grew = { usd: Math.max(0, r.total - (a.claudeCostUsd || 0)), tokens: Math.max(0, r.tokens - (a.claudeTokens || 0)) };
        // Consultations from before the ledger have no per-model reading to grow from.
        a.claudeModels = recordClaude(a, a.claudeModels ?? (a.claudeCostUsd || a.claudeTokens ? null : {}), r.models, grew);
        rt.agent.claudeSession = r.sessionId;
        rt.agent.claudeCostUsd = Math.max(rt.agent.claudeCostUsd || 0, r.total);
        rt.agent.claudeTokens = Math.max(rt.agent.claudeTokens || 0, r.tokens);
        rt.changed();
        return reply({ content: [{ type: 'text', text: clip(r.text || '(Claude returned no text)', 30_000) }] });
      } catch (err) {
        return reply({ content: [{ type: 'text', text: `Claude could not answer: ${err?.message || err}` }], isError: true });
      }
    }
    default:
      return send(200, { jsonrpc: '2.0', id: msg.id, error: { code: -32601, message: `Method not found: ${msg.method}` } });
  }
}
