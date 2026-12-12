// Puente as the assistant of a pair of smart glasses (Even Realities G2, "custom
// agent" in the Even app). The phone app posts what the person said to an
// OpenAI-style chat completions address and shows the text that comes back.
//
// What was said goes to one agent of Puente, always the same, and its answer
// returns shortened to what the display can show. Nothing here approves a
// permission or answers an agent's question: those wait in Puente, and the
// glasses only say so.
//
// That agent can also look at the other agents of Puente, write to them and
// start new ones, so the person can direct any of them by voice.
//
// It has its own Bearer token, as MCP does: the app is not a browser. It is off
// until ~/.puente/glasses.json says { "enabled": true, "token": "..." }.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { tool } from '@anthropic-ai/claude-agent-sdk';
import { z } from 'zod';
import { HOME } from './store.mjs';
import { t } from './i18n.mjs';

const FILE = path.join(HOME, 'glasses.json');
export const GLASSES_PATH = '/v1/chat/completions';
// When the address is saved, the app checks it by asking for the model list next to it.
export const GLASSES_MODELS = '/v1/models';

// The app gives up at about five minutes; answering before that with "still on it" keeps the answer for the next time it asks.
const WAIT_MS = 100_000;
// The app sends each request twice, milliseconds apart.
const TWICE_MS = 6000;
// An answer nobody came back for stops being offered.
const OWED_MS = 10 * 60_000;
// Past about 400 characters the display stops drawing.
const MAX_CHARS = 380;

/** Rides ahead of every message to the agent of the glasses. */
export const GLASSES_NOTE =
  '<puente-note>This note comes from Puente, not from the user. The user is talking to you through smart glasses: their words arrive transcribed from speech, so expect transcription mistakes, and your answer is read on a tiny display. Answer in the language the user speaks, in plain sentences with no markdown, lists, code or emoji, in at most 350 characters, with the answer first. From the glasses they cannot approve a permission or answer a question: if something needs that, say it is waiting in Puente. You are also their way to every other agent in Puente: with list_agents, get_agent, send_message, wait_agent, list_projects and start_agent you see what each agent is doing, pass on what the user asks of one, and report what it answered. When they name an agent or a project, find it in list_agents by title or project, allowing for a misheard name; if two fit equally, ask which. Pass their request on in full and in their words, and then say which agent you wrote to. Work that belongs to another agent or project goes to that agent, not to you.</puente-note>';

// ---- the other agents, from the glasses ---------------------------------------------

const TOOLS = {
  list_projects: 'List the projects (folders on this machine) that Puente knows. Use a project id with start_agent.',
  list_agents: 'List the other agents in Puente with their project, title, status (idle, thinking, working, waiting for the user in Puente, done, blocked on an error) and what each is doing.',
  get_agent: 'Read one agent: its status, its last instruction, the last thing it answered and what it is waiting on, if anything.',
  send_message: 'Write to an existing agent on behalf of the user. If it is working, the message waits its turn. It cannot approve a permission or answer a question that agent asked: while one is pending the agent takes no messages.',
  wait_agent: 'Wait until an agent finishes its turn, stops on an error or needs the user, and read what it answered. Use it right after send_message or start_agent when the user wants the answer now. Returns after the time limit with the agent still working if it has not finished.',
  start_agent: 'Start a new Claude Code agent in a project with its first instruction. It asks the user for permission in Puente before editing files or running commands. Use it when the user asks for a new agent or no existing agent fits.',
};

/** The tools of the agent of the glasses that need no permission card. */
export const GLASSES_FREE = new Set(Object.keys(TOOLS).map((name) => `mcp__puente__${name}`));

/** `puente` is what the server lets other programs do with its agents; it has no way to approve anything. */
export function glassesTools(rt, puente) {
  const via = () => `agent:${rt.agent.title}`;
  const other = (id) => {
    if (id === rt.agent.id) throw new Error('That is you. Pick another agent from list_agents.');
    return id;
  };
  // A leading "/" would run a command of the agent instead of telling it something.
  const words = (text) => {
    text = String(text || '').trim();
    if (!text) throw new Error('The message is empty.');
    if (text.startsWith('/')) throw new Error('A message cannot start with "/": slash commands are run by the user in Puente.');
    return text.slice(0, 8000);
  };
  const make = (name, shape, fn) =>
    tool(name, TOOLS[name], shape, async (args) => {
      try {
        return { content: [{ type: 'text', text: JSON.stringify(await fn(args), null, 1) }] };
      } catch (err) {
        // A refusal is an answer the agent should read and act on.
        return { content: [{ type: 'text', text: err?.message || String(err) }], isError: true };
      }
    });
  const id = z.string().describe('Agent id from list_agents or start_agent.');
  return [
    make('list_projects', {}, () => ({ projects: puente.projects() })),
    make('list_agents', { project_id: z.string().optional().describe('Only the agents of this project.') }, (a) => ({ agents: puente.agents(a.project_id || '').filter((x) => x.id !== rt.agent.id) })),
    make('get_agent', { agent_id: id }, (a) => puente.detail(a.agent_id)),
    make('send_message', { agent_id: id, message: z.string().describe('What the user asks of that agent, in full.') }, (a) => puente.send(other(a.agent_id), words(a.message), via())),
    make('wait_agent', { agent_id: id, seconds: z.number().optional().describe('How long to wait at most. Default 45, limit 75.') }, async (a) => {
      const until = Date.now() + Math.min(Math.max(Number(a.seconds) || 45, 1), 75) * 1000;
      let seen = puente.detail(other(a.agent_id));
      while (Date.now() < until && (seen.status === 'thinking' || seen.status === 'working') && rt.running && !rt.interrupting) {
        await new Promise((r) => setTimeout(r, 1000));
        seen = puente.detail(a.agent_id);
      }
      return seen;
    }),
    make('start_agent', { project_id: z.string().describe('Project id from list_projects.'), instruction: z.string().describe('What the new agent should do, in full.'), title: z.string().optional().describe('A short name for the agent, 3 to 6 words.') }, (a) =>
      puente.start(a.project_id, words(a.instruction), String(a.title || '').trim().slice(0, 80), via()),
    ),
  ];
}

function read() {
  try {
    return JSON.parse(fs.readFileSync(FILE, 'utf8'));
  } catch {
    return {};
  }
}

function authorized(req, token) {
  const given = /^Bearer\s+(.+)$/i.exec(req.headers.authorization || '')?.[1] || '';
  const a = crypto.createHash('sha256').update(given).digest();
  const b = crypto.createHash('sha256').update(token).digest();
  return crypto.timingSafeEqual(a, b);
}

/** An agent's answer as the display can show it: no markup, one paragraph, short. */
export function forDisplay(text, max = MAX_CHARS) {
  let shown = String(text ?? '')
    .replace(/```[a-z]*\n?/gi, '')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^\s{0,3}#{1,6}\s+/gm, '')
    .replace(/^\s*[-*+]\s+/gm, '')
    .replace(/^\s*>\s?/gm, '')
    .replace(/[*_`~|]/g, '')
    .replace(/\p{Extended_Pictographic}|️|‍/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (shown.length <= max) return shown;
  shown = shown.slice(0, max - 3);
  const space = shown.lastIndexOf(' ');
  return (space > max * 0.6 ? shown.slice(0, space) : shown).replace(/[\s,;:]+$/, '') + '...';
}

/** What the person said: the last user message, whether its content is text or parts. */
function utterance(body) {
  const last = [...(Array.isArray(body?.messages) ? body.messages : [])].reverse().find((m) => m?.role === 'user');
  const content = last?.content;
  const text = Array.isArray(content) ? content.map((p) => (typeof p === 'string' ? p : p?.text || '')).join(' ') : content;
  return typeof text === 'string' ? text.trim().slice(0, 4000) : '';
}

let flight = null; // the request being answered, shared by its twin
let owed = null; // { from, at }: a turn whose answer did not reach the glasses yet

const settled = (rt) => !rt.running || rt.pending.size > 0;

async function ask(text, puente) {
  const saved = read();
  const rt = puente.agent(saved);
  if (rt.agent.id !== saved.agentId) fs.writeFileSync(FILE, JSON.stringify({ ...read(), agentId: rt.agent.id }, null, 1), { mode: 0o600 });

  if (owed && Date.now() - owed.at > OWED_MS) owed = null;
  let from = owed?.from;
  // With an earlier turn still open or unanswered, this request collects that one instead of piling a second question on it.
  if (from === undefined) {
    if (rt.pending.size) return t('Something is waiting for your approval in Puente: {what}', { what: puente.describe([...rt.pending.values()].at(-1).req) });
    from = rt.loadItems().length;
    if (!rt.running) rt.send(text, [], { via: 'glasses' });
  }
  owed = { from, at: owed?.at ?? Date.now() };

  const until = Date.now() + WAIT_MS;
  while (Date.now() < until && !settled(rt)) await new Promise((r) => setTimeout(r, 250));

  if (rt.pending.size) return t('I need your approval in Puente to continue: {what}', { what: puente.describe([...rt.pending.values()].at(-1).req) });
  if (rt.running) return t('I am still working on that. Ask me again in a moment.');
  owed = null;
  const answer = rt.loadItems().slice(from).reverse().find((i) => i.kind === 'assistant' && i.text?.trim())?.text;
  if (answer) return answer;
  return rt.agent.error ? t('I could not answer: {error}', { error: rt.agent.error }) : t('I finished, but I have nothing to say.');
}

/** Answer a request from the Even app. */
export async function handleGlasses(req, res, puente) {
  const send = (code, body, headers = {}) => {
    res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers });
    res.end(JSON.stringify(body));
  };
  const saved = read();
  if (!saved.enabled || !saved.token) return send(404, { error: 'The glasses door of Puente is turned off.' });
  if (!authorized(req, saved.token)) return send(401, { error: 'Missing or wrong Bearer token.' }, { 'www-authenticate': 'Bearer' });
  if (req.method === 'GET' && new URL(req.url, 'http://x').pathname === GLASSES_MODELS) return send(200, { object: 'list', data: [{ id: 'puente', object: 'model', created: 0, owned_by: 'puente' }] });
  if (req.method !== 'POST') return send(405, { error: 'Use POST.' }, { allow: 'POST' });

  let raw = '';
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 1 << 20) return send(413, { error: 'Request too large.' });
  }
  let body;
  try {
    body = JSON.parse(raw);
  } catch {
    return send(400, { error: 'Invalid JSON.' });
  }
  const text = utterance(body);
  if (!text) return send(400, { error: 'No user message.' });

  if (!(flight && flight.text === text && (flight.open || Date.now() - flight.at < TWICE_MS))) {
    const mine = { text, at: Date.now(), open: true };
    mine.promise = ask(text, puente)
      .catch((err) => {
        console.error('[glasses]', err);
        return t('Puente could not handle this: {error}', { error: err.message });
      })
      .finally(() => {
        mine.open = false;
        mine.at = Date.now();
      });
    flight = mine;
  }
  const content = forDisplay(await flight.promise, Number(saved.maxChars) || MAX_CHARS);
  send(200, {
    id: `chatcmpl-${crypto.randomUUID()}`,
    object: 'chat.completion',
    created: Math.floor(Date.now() / 1000),
    model: typeof body.model === 'string' ? body.model : 'puente',
    choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: 'stop' }],
    usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 },
  });
}
