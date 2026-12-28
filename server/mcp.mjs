// Puente as an MCP server, so other agents on this machine (Hermes, Grok Bot)
// can hand work to the Claude Code agents: see projects and agents, start an
// agent, write to one and read what it answered.
//
// The line it never crosses: nothing here approves a permission, answers an
// agent's question or changes a permission mode. Those stay in the interface,
// with a person. Otherwise a chat message to another agent could end up
// approving commands on this machine.
//
// Transport: MCP's Streamable HTTP, answering every request with plain JSON.
// It has its own Bearer token, because an MCP client is not a browser: it has
// no cookie and sends no Origin.
import { VERSION } from './version.mjs';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { HOME } from './store.mjs';

const FILE = path.join(HOME, 'mcp.json');
const LOG = path.join(HOME, 'mcp.log');
const VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
const MAX_TEXT = 20_000;

function read() {
  try {
    return JSON.parse(fs.readFileSync(FILE, 'utf8'));
  } catch {
    return {};
  }
}

const write = (data) => fs.writeFileSync(FILE, JSON.stringify(data, null, 1), { mode: 0o600 });
const newToken = () => crypto.randomBytes(24).toString('base64url');

export const mcpConfig = () => {
  const saved = read();
  return { enabled: !!saved.enabled && !!saved.token, token: saved.token || '' };
};

/** Turn the MCP server on or off. Turning it on for the first time creates its token. */
export function mcpEnable(on) {
  const saved = read();
  write({ ...saved, enabled: !!on, token: saved.token || newToken() });
}

/** A new token: whoever had the old one is out. */
export function mcpRotate() {
  write({ ...read(), token: newToken() });
}

function record(line) {
  try {
    if (fs.existsSync(LOG) && fs.statSync(LOG).size > 300_000) fs.writeFileSync(LOG, '');
    fs.appendFileSync(LOG, JSON.stringify({ ts: Date.now(), ...line }) + '\n');
  } catch {
    // a log must never break a call
  }
}

/** The latest calls, newest first, for the panel. */
export function mcpActivity(limit = 30) {
  let text = '';
  try {
    text = fs.readFileSync(LOG, 'utf8');
  } catch {
    return [];
  }
  const out = [];
  for (const line of text.split('\n').slice(-limit - 1)) {
    if (!line) continue;
    try {
      out.push(JSON.parse(line));
    } catch {
      // torn line
    }
  }
  return out.reverse().slice(0, limit);
}

// ---- tools -----------------------------------------------------------------------

const text = { type: 'string' };

const TOOLS = [
  {
    name: 'list_projects',
    description: 'List the projects (folders on this machine) that Puente knows. Use a project id with start_agent.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'list_agents',
    description:
      'List the agents in Puente (Claude Code and Codex, see "engine") with their status: idle, thinking, working, waiting (needs a person to approve or answer something in Puente), done (finished, result not yet read by the user) or blocked (stopped on an error).',
    inputSchema: { type: 'object', properties: { project_id: { ...text, description: 'Only the agents of this project.' } }, additionalProperties: false },
  },
  {
    name: 'start_agent',
    description:
      'Start a new Claude Code agent in a project and give it its first instruction. It works on its own in that folder. It always starts asking for permission: when it needs to edit a file or run a command, a person approves it in Puente. Codex agents cannot be started from here, because they act without asking. Returns the agent id; follow it with get_agent.',
    inputSchema: {
      type: 'object',
      properties: {
        project_id: { ...text, description: 'Project id from list_projects.' },
        instruction: { ...text, description: 'What the agent should do, in plain language.' },
        title: { ...text, description: 'Optional short name for the agent.' },
      },
      required: ['project_id', 'instruction'],
      additionalProperties: false,
    },
  },
  {
    name: 'send_message',
    description:
      'Write to an existing agent, as a follow-up instruction. If it is working, the message waits its turn. This cannot approve a permission or answer a question the agent asked: those are answered in Puente by a person, and while one is pending the agent takes no messages.',
    inputSchema: {
      type: 'object',
      properties: { agent_id: { ...text, description: 'Agent id from list_agents or start_agent.' }, message: { ...text, description: 'The message for the agent.' } },
      required: ['agent_id', 'message'],
      additionalProperties: false,
    },
  },
  {
    name: 'get_agent',
    description: "Read one agent: its status, its last instruction, the last thing it answered and what it is waiting on, if anything. Pending approvals and questions are shown here but can only be answered in Puente.",
    inputSchema: { type: 'object', properties: { agent_id: { ...text, description: 'Agent id.' } }, required: ['agent_id'], additionalProperties: false },
  },
];

const INSTRUCTIONS =
  'Puente runs Claude Code and Codex agents on this machine. Use list_projects and list_agents to look around, start_agent to give work to a new Claude Code agent, send_message to follow up, and get_agent to read the result. Agents you start ask a person for permission in Puente before editing files or running commands; you cannot approve that from here, so an agent with status "waiting" stays that way until its owner answers. You cannot start Codex agents: they act without asking, so only the owner starts them, in Puente.';

const need = (args, key) => {
  const value = typeof args?.[key] === 'string' ? args[key].trim() : '';
  if (!value) throw new Error(`Missing "${key}".`);
  if (value.length > MAX_TEXT) throw new Error(`"${key}" is too long (limit ${MAX_TEXT} characters).`);
  return value;
};

/** A message from MCP is an instruction in plain words. A leading "/" would run a Claude Code command, and commands can carry their own pre-approved tools. */
const plainWords = (value) => {
  if (value.startsWith('/')) throw new Error('Messages sent through MCP cannot start with "/": slash commands are run from Puente.');
  return value;
};

/** Run one tool. `puente` is what the server lets MCP do; it has no way to approve anything. */
function call(name, args, puente) {
  switch (name) {
    case 'list_projects':
      return { projects: puente.projects() };
    case 'list_agents':
      return { agents: puente.agents(typeof args?.project_id === 'string' ? args.project_id : '') };
    case 'start_agent':
      // Said out loud instead of quietly starting a Claude Code agent in its place.
      if (args?.engine !== undefined && args.engine !== 'claude') throw new Error('Only Claude Code agents can be started from here. A Codex agent acts without asking, so its owner starts it in Puente.');
      return puente.start(need(args, 'project_id'), plainWords(need(args, 'instruction')), typeof args?.title === 'string' ? args.title.trim().slice(0, 80) : '');
    case 'send_message':
      return puente.send(need(args, 'agent_id'), plainWords(need(args, 'message')));
    case 'get_agent':
      return puente.detail(need(args, 'agent_id'));
    default:
      throw new Error(`Unknown tool "${name}".`);
  }
}

// ---- protocol --------------------------------------------------------------------

function answer(msg, puente) {
  const reply = (result) => ({ jsonrpc: '2.0', id: msg.id, result });
  const fail = (code, message) => ({ jsonrpc: '2.0', id: msg.id ?? null, error: { code, message } });
  if (!msg || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') return fail(-32600, 'Invalid request');
  // Notifications expect no answer.
  if (msg.id === undefined) return null;
  switch (msg.method) {
    case 'initialize':
      return reply({
        protocolVersion: VERSIONS.includes(msg.params?.protocolVersion) ? msg.params.protocolVersion : VERSIONS[0],
        capabilities: { tools: {} },
        serverInfo: { name: 'puente', title: 'Puente', version: VERSION },
        instructions: INSTRUCTIONS,
      });
    case 'ping':
      return reply({});
    case 'tools/list':
      return reply({ tools: TOOLS });
    case 'tools/call': {
      const name = msg.params?.name;
      try {
        const result = call(name, msg.params?.arguments || {}, puente);
        record({ tool: name, ok: true, detail: result.agent_id || msg.params?.arguments?.agent_id || msg.params?.arguments?.project_id || '' });
        return reply({ content: [{ type: 'text', text: JSON.stringify(result, null, 1) }] });
      } catch (err) {
        record({ tool: String(name), ok: false, detail: err.message });
        // A tool that fails is an answer the model should read, not a protocol error.
        return reply({ content: [{ type: 'text', text: err.message }], isError: true });
      }
    }
    default:
      return fail(-32601, `Method not found: ${msg.method}`);
  }
}

function authorized(req, token) {
  const given = /^Bearer\s+(.+)$/i.exec(req.headers.authorization || '')?.[1] || '';
  const a = crypto.createHash('sha256').update(given).digest();
  const b = crypto.createHash('sha256').update(token).digest();
  return crypto.timingSafeEqual(a, b);
}

/** Answer a request to the MCP endpoint. */
export async function handleMcp(req, res, puente) {
  const send = (code, body, headers = {}) => {
    res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers });
    res.end(body === undefined ? '' : JSON.stringify(body));
  };
  const config = mcpConfig();
  if (!config.enabled) return send(404, { error: 'The MCP server of Puente is turned off.' });
  if (!authorized(req, config.token)) return send(401, { error: 'Missing or wrong Bearer token.' }, { 'www-authenticate': 'Bearer' });
  // This server only answers; it has no stream of its own to offer.
  if (req.method === 'GET') return send(405, { error: 'This server does not open a stream.' }, { allow: 'POST' });
  if (req.method === 'DELETE') return send(200, {});
  if (req.method !== 'POST') return send(405, { error: 'Use POST.' }, { allow: 'POST' });

  let body = '';
  for await (const chunk of req) {
    body += chunk;
    if (body.length > 1 << 20) return send(413, { error: 'Request too large.' });
  }
  let msg;
  try {
    msg = JSON.parse(body);
  } catch {
    return send(400, { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } });
  }
  if (Array.isArray(msg)) {
    const replies = msg.map((m) => answer(m, puente)).filter(Boolean);
    return replies.length ? send(200, replies) : send(202);
  }
  const reply = answer(msg, puente);
  return reply ? send(200, reply) : send(202);
}
