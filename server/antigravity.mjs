// Agents that run on Antigravity (Google): Gemini, and whatever else the
// account's plan offers. They use the Antigravity CLI (`agy`) installed on this
// machine, with the Google login that CLI already has. Puente keeps no
// credential and never touches the CLI's own: it starts the official binary
// and talks to it over the Agent Client Protocol, which is what Antigravity
// offers to interfaces like this one.
//
// One AntigravityRuntime per agent, with the same surface as the other two
// engines. Like Claude Code and unlike Codex, this one stops and asks before
// an edit or a command, and the answer comes from a person in Puente.
import { VERSION } from './version.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, execFile } from 'node:child_process';
import { db, save, uid, readTranscript, appendTranscript } from './store.mjs';
import { isTrusted } from './trust.mjs';
import { filesNote } from './extras.mjs';
import { t } from './i18n.mjs';
import { locate } from './guard.mjs';
import { geminiUsd } from './prices.mjs';
import { recordUsage } from './usage.mjs';

const WIN = process.platform === 'win32';
const IDLE_MS = Number(process.env.PUENTE_IDLE_MINUTES || 30) * 60_000;

/**
 * What an Antigravity agent does without asking the person.
 *
 * Antigravity only lets Puente in before an edit in its own "default" mode, by
 * asking permission. In its "accept-edits" and "auto" modes it edits without
 * asking anyone, and a file another agent holds would be changed with nothing
 * in the way. So the session always runs in "default" (or "plan"), and the
 * mode the person chose decides how Puente answers what Antigravity asks,
 * after the check for held files:
 *   default       a card for everything
 *   accept-edits  yes to edits inside the project; a card for the rest
 *   auto          the same as accept-edits, which is stricter than Antigravity's own "auto": commands get a card
 *   bypass        yes to everything, except a held file and an edit that names no file
 *   plan          Antigravity's own planning mode, unchanged
 */
export const AGY_MODES = ['default', 'accept-edits', 'auto', 'plan', 'bypass'];
export const AGY_BYPASS = 'bypass';
export const AGY_DEFAULT_MODE = 'default';
const LEVELS = ['low', 'medium', 'high', 'xhigh', 'max'];

const oneLine = (s, n = 90) => {
  const flat = String(s ?? '').replace(/\s+/g, ' ').trim();
  return flat.length > n ? flat.slice(0, n - 1) + '…' : flat;
};
const clip = (s, n) => (s.length > n ? `${s.slice(0, n)}\n${t('… {n} more characters', { n: s.length - n })}` : s);

// ---- finding Antigravity ----------------------------------------------------------

/** Where the `agy` launcher is, or null when it is not installed. */
export function agyBin() {
  const names = WIN ? ['agy.exe', 'agy.cmd'] : ['agy'];
  const standard = WIN
    ? [path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'agy', 'bin')]
    : [path.join(os.homedir(), '.local', 'bin'), '/opt/homebrew/bin', '/usr/local/bin'];
  const dirs = [...standard, ...(process.env.PATH || '').split(path.delimiter).filter(Boolean)];
  const places = [process.env.PUENTE_AGY_BIN, ...dirs.flatMap((dir) => names.map((name) => path.join(dir, name)))].filter(Boolean);
  return places.find((p) => fs.existsSync(p)) || null;
}

// What this account can use, as `agy models` lists it: one line per model and
// thinking level ("gemini-4-neon-high	Gemini 4 Neon (High)"). Asked in the
// background and kept for a while, because it goes to Google.
let known = { at: 0, models: [], loggedIn: null, tier: '' };
let asking = false;
let whenKnown = () => {};
/** Called when what is known about Antigravity on this machine changes. */
export const onAgyChange = (fn) => (whenKnown = fn);

function readModels(text) {
  const families = new Map();
  for (const line of text.split('\n')) {
    const [slug, label] = line.split('\t').map((s) => s?.trim());
    if (!slug || !label || /\s/.test(slug)) continue;
    const level = LEVELS.find((l) => slug.endsWith(`-${l}`) && /\([^)]+\)$/.test(label));
    const value = level ? slug.slice(0, -level.length - 1) : slug;
    // The level in brackets goes, and only that: "Orchestrator (Neon)" is the name of a model.
    const family = families.get(value) || { value, name: level ? label.replace(/\s*\([^)]+\)$/, '') : label, description: '', efforts: [] };
    if (level && !family.efforts.includes(level)) family.efforts.push(level);
    families.set(value, family);
  }
  return [...families.values()].map((f) => ({ ...f, efforts: LEVELS.filter((l) => f.efforts.includes(l)) }));
}

function askModels(bin) {
  if (asking) return;
  asking = true;
  // .cmd launchers on Windows only start through a shell. The command is fixed text.
  execFile(bin, ['models'], { timeout: 45_000, windowsHide: true, shell: WIN && bin.endsWith('.cmd') }, (err, stdout, stderr) => {
    asking = false;
    const models = readModels(String(stdout || ''));
    const loggedIn = models.length ? true : /auth|log ?in|sign ?in|credential/i.test(String(stderr || '') + String(stdout || '')) ? false : known.loggedIn;
    const changed = JSON.stringify([models, loggedIn]) !== JSON.stringify([known.models, known.loggedIn]);
    known = { ...known, at: Date.now(), ...(models.length ? { models } : {}), loggedIn };
    if (changed) whenKnown();
  });
}

/** Can this machine run Antigravity agents, is the CLI signed in, and what does the account offer? */
export function agyStatus() {
  const bin = agyBin();
  if (bin && Date.now() - known.at > 10 * 60_000) askModels(bin);
  return { available: !!bin, loggedIn: known.loggedIn, models: known.models, tier: known.tier };
}

export function setAgyLogin(loggedIn) {
  if (known.loggedIn === loggedIn) return false;
  known = { ...known, loggedIn, at: loggedIn ? 0 : Date.now(), models: loggedIn ? known.models : [] };
  return true;
}

// ---- the protocol -----------------------------------------------------------------

/** JSON-RPC over the stdio of one `agy acp` process: a line per message, in both directions. */
class Acp {
  constructor(bin, cwd, { onUpdate, onRequest, onExit }) {
    this.waiting = new Map();
    this.next = 0;
    this.dead = false;
    this.child = spawn(bin, ['acp'], { cwd, env: process.env, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, shell: WIN && bin.endsWith('.cmd') });
    let buf = '';
    this.child.stdout.on('data', (d) => {
      buf += d;
      let end;
      while ((end = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, end).trim();
        buf = buf.slice(end + 1);
        if (!line) continue;
        let m;
        try {
          m = JSON.parse(line);
        } catch {
          continue; // a log line that slipped into stdout
        }
        if (m.method && m.id !== undefined) {
          Promise.resolve()
            .then(() => onRequest(m.method, m.params || {}))
            .then(
              (result) => this.write({ jsonrpc: '2.0', id: m.id, result }),
              (err) => this.write({ jsonrpc: '2.0', id: m.id, error: { code: -32601, message: String(err?.message || err) } }),
            );
        } else if (m.method) {
          if (m.method === 'session/update') onUpdate(m.params?.update || {});
        } else {
          const w = this.waiting.get(m.id);
          this.waiting.delete(m.id);
          if (w) m.error ? w.reject(new Error(m.error.message || JSON.stringify(m.error))) : w.resolve(m.result);
        }
      }
    });
    this.stderr = '';
    this.child.stderr.on('data', (d) => (this.stderr = (this.stderr + d).slice(-2000)));
    const gone = (why) => {
      if (this.dead) return;
      this.dead = true;
      for (const w of this.waiting.values()) w.reject(new Error(why));
      this.waiting.clear();
      onExit(why);
    };
    this.child.on('error', (err) => gone(err.message));
    this.child.on('exit', (code) => gone(oneLine(this.stderr.split('\n').filter(Boolean).pop() || t('Antigravity closed (code {code})', { code }), 240)));
  }

  write(m) {
    if (!this.dead) this.child.stdin.write(JSON.stringify(m) + '\n');
  }

  call(method, params) {
    if (this.dead) return Promise.reject(new Error(t('Antigravity is not running')));
    return new Promise((resolve, reject) => {
      const id = ++this.next;
      this.waiting.set(id, { resolve, reject });
      this.write({ jsonrpc: '2.0', id, method, params });
    });
  }

  notify(method, params) {
    this.write({ jsonrpc: '2.0', method, params });
  }

  kill() {
    this.dead = true;
    this.child.kill();
  }
}

// ---- what Antigravity does, in the words the rest of Puente uses --------------------

const textOf = (content) => (content || []).map((c) => (c.type === 'content' ? c.content?.text || '' : '')).filter(Boolean).join('\n');

/** One of Antigravity's tool calls as the tool name and input Puente already knows how to show. */
function asTool(u) {
  const args = u.args || u.rawInput || {};
  const file = args.Path || args.TargetFile || u.locations?.[0]?.path || '';
  const diff = (u.content || []).find((c) => c.type === 'diff');
  if (u.kind === 'execute') return { name: 'Bash', input: { command: String(args.CommandLine || u.title || ''), ...(args.toolSummary ? { description: String(args.toolSummary) } : {}) } };
  if (u.kind === 'read') return { name: 'Read', input: { file_path: file } };
  if (u.kind === 'edit') {
    if (diff && diff.oldText) return { name: 'Edit', input: { file_path: diff.path || file, old_string: diff.oldText, new_string: diff.newText ?? '' } };
    const content = diff ? diff.newText : args.Content;
    return typeof content === 'string' ? { name: 'Write', input: { file_path: diff?.path || file, content } } : { name: 'Edit', input: { file_path: file } };
  }
  if (u.kind === 'delete') return { name: 'Delete', input: { file_path: file } };
  if (u.kind === 'search') return { name: 'Grep', input: { pattern: String(args.Query || args.Pattern || u.title || '') } };
  if (u.kind === 'fetch') return { name: 'WebFetch', input: { url: String(args.Url || args.URL || u.title || '') } };
  return { name: String(u.name || u.title || t('tool')), input: args && typeof args === 'object' ? args : {} };
}

/** The kinds of tool call that change files. */
const CHANGES = new Set(['edit', 'delete', 'move']);

/**
 * Every file a tool call names: where it says it acts, what its content
 * touches, and any argument that carries a path, which is how the place a
 * file is moved to arrives. Antigravity does not document the names of those
 * arguments, so they are recognised by what they are called, and an edit that
 * names no file at all is shown to the person instead of being approved.
 */
export function filesOf(call) {
  const found = new Set();
  const add = (v) => {
    if (typeof v === 'string' && v.trim()) found.add(v);
    else if (Array.isArray(v)) v.forEach(add);
  };
  for (const loc of call?.locations || []) add(loc?.path);
  for (const c of call?.content || []) if (c?.type === 'diff') add(c.path);
  const args = call?.args || call?.rawInput;
  if (args && typeof args === 'object') {
    for (const [key, value] of Object.entries(args)) if (/path|file|target|dest|source|from|to$/i.test(key) && !/content|text|summary|line/i.test(key)) add(value);
  }
  return [...found];
}

// ---- one agent --------------------------------------------------------------------

export class AntigravityRuntime {
  constructor(agent, hub) {
    this.agent = agent;
    this.hub = hub;
    this.items = null;
    this.acp = null;
    this.applied = {}; // model, effort and mode as the session last heard them
    this.byCall = new Map(); // Antigravity tool call id → transcript item
    this.pending = new Map(); // what waits for a person's yes or no
    this.held = new Set(); // files in this agent's hands during the current turn
    this.cleared = new Set(); // tool calls Antigravity asked about, already checked against other agents
    this.reported = new Set(); // edits already recorded as done
    this.queue = [];
    this.running = false;
    this.phase = 'model';
    this.activity = '';
    this.turnStartedAt = 0;
    this.lastActive = Date.now();
    this.interrupting = false;
    this.turn = null;
    this.open = null; // the text or thought being written right now
  }

  status() {
    if (this.pending.size) return 'waiting';
    if (this.running) return this.phase === 'model' ? 'thinking' : 'working';
    if (this.agent.error) return 'blocked';
    if (this.agent.unseen) return 'done';
    return 'idle';
  }

  snapshot() {
    return { ...this.agent, status: this.status(), running: this.running, live: !!this.acp, activity: this.activity, turnStartedAt: this.running ? this.turnStartedAt : 0, pending: [...this.pending.values()].map((p) => p.req) };
  }

  changed() {
    this.agent.updatedAt = Date.now();
    save();
    this.hub.agentChanged(this);
  }

  loadItems() {
    if (!this.items) this.items = readTranscript(this.agent.id);
    return this.items;
  }

  addItem(item, { persist = true } = {}) {
    const full = { id: uid(), ts: Date.now(), ...item };
    this.loadItems().push(full);
    if (persist) appendTranscript(this.agent.id, full);
    this.hub.item(this, full);
    return full;
  }

  updateItem(item, patch) {
    Object.assign(item, patch);
    appendTranscript(this.agent.id, item);
    this.hub.item(this, item);
  }

  note(text, tone = 'info') {
    return this.addItem({ kind: 'system', text, tone });
  }

  cwd() {
    if (this.agent.cwd) return this.agent.cwd;
    return db.projects.find((p) => p.id === this.agent.projectId)?.path;
  }

  // ---- commands from the UI ------------------------------------------------------

  send(text, images = [], { via, files = [] } = {}) {
    const a = this.agent;
    text = text.trim();
    if (!text && !images.length && !files.length) return;
    this.addItem({ kind: 'user', text, ...(images.length ? { images: images.map((i) => i.name) } : {}), ...(files.length ? { files: files.map(({ name, label, size }) => ({ name, label, size })) } : {}), ...(via ? { via } : {}) });
    if (!a.titled) {
      // A placeholder from the first message, until Antigravity names the conversation itself.
      a.title = oneLine(text || files[0]?.label || t('Attached image'), 52);
      a.titled = true;
    }
    a.error = null;
    a.unseen = false;
    a.summary = '';
    a.activeAt = Date.now();
    this.queue.push({ text, images, files });
    this.changed();
    if (!this.running) this.runNext();
  }

  /** The `agy acp` process of this agent with its conversation open, started or picked up again as needed. */
  async connect() {
    if (this.acp && !this.acp.dead) return this.acp;
    const a = this.agent;
    const bin = agyBin();
    // Marked as Puente's own words: they mention signing in, and must not be read below as a sign that the login is missing.
    if (!bin) throw Object.assign(new Error(t('Antigravity CLI is not installed on this machine. Install it from antigravity.google and sign in by running: agy')), { ours: true });
    const cwd = this.cwd();
    if (!cwd) throw new Error(t("This agent's project no longer exists"));
    // It runs the hooks and MCP servers of the folder as soon as it opens a session there, and has no switch to leave them out.
    if (!isTrusted(a)) throw Object.assign(new Error(t('Antigravity runs the hooks and MCP servers a folder brings without asking, so it does not start in one you have not trusted. If you know where this folder comes from, press "Trust this folder" and send your message again.')), { ours: true });
    const acp = new Acp(bin, cwd, {
      onUpdate: (u) => this.acp === acp && this.onUpdate(u),
      onRequest: (method, params) => {
        if (method === 'session/request_permission' && this.acp === acp) return this.onPermission(params);
        throw new Error(`${method} is not offered by this client`);
      },
      onExit: () => {
        if (this.acp === acp) this.acp = null;
      },
    });
    this.acp = acp;
    this.applied = {};
    // Puente reads and writes nothing for it: Antigravity uses its own tools, and asks before the ones that change something.
    const hello = await acp.call('initialize', { protocolVersion: 1, clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false }, clientInfo: { name: 'puente', version: VERSION } });
    // The project's channel as tools (claim, release, post, read), when this Antigravity says it takes MCP servers over HTTP. Puente's is on this machine only, behind the bridge's token.
    const link = this.hub.bridge?.(this);
    let mcpServers = hello?.agentCapabilities?.mcpCapabilities?.http === true && link ? [{ type: 'http', name: 'puente', url: link.url, headers: [{ name: 'Authorization', value: `Bearer ${link.token}` }] }] : [];
    if (!mcpServers.length) this.withoutChannelTools();
    this.channelTools = mcpServers.length > 0;
    let opened;
    if (a.sessionId) {
      // Pick the conversation up where it was. `load` is the older way and repeats the whole history first, which is already in the transcript.
      opened = await acp
        .call('session/resume', { sessionId: a.sessionId, cwd, mcpServers })
        .catch(async () => {
          this.replaying = true;
          try {
            return await acp.call('session/load', { sessionId: a.sessionId, cwd, mcpServers });
          } finally {
            this.replaying = false;
          }
        })
        .catch((err) => {
          if (acp.dead) throw err;
          // The conversation is no longer where Antigravity keeps them. What was said stays here; it starts over there.
          this.note(t('Antigravity no longer has this conversation saved, so it does not remember what came before. It continues in a new one.'));
          return null;
        });
    }
    if (!opened) {
      opened = await acp.call('session/new', { cwd, mcpServers }).catch((err) => {
        // It said it takes them and then would not: the agent still has to work, without the tools.
        if (acp.dead || !mcpServers.length) throw err;
        mcpServers = [];
        this.channelTools = false;
        this.withoutChannelTools();
        return acp.call('session/new', { cwd, mcpServers });
      });
      a.sessionId = opened.sessionId;
    }
    const tier = opened?._meta?.antigravity?.tier?.name;
    if (tier && (tier !== known.tier || known.loggedIn !== true)) {
      known = { ...known, tier, loggedIn: true };
      whenKnown();
    }
    for (const o of opened?.configOptions || []) this.applied[o.id] = o.currentValue;
    this.changed();
    return acp;
  }

  /** Said once per agent: this Antigravity cannot be handed the channel's tools. */
  withoutChannelTools() {
    if (this.agent.noChannelTools) return;
    this.agent.noChannelTools = true;
    this.note(t('This Antigravity does not take the tools Puente offers, so this agent cannot claim files or write on the channel itself. It is still told what others hold at the start of each turn, and Puente still stops it from changing a file another agent holds.'));
  }

  /** Tell the session the model, thinking level and mode this agent is set to, when they are not what it has. */
  async configure(acp) {
    const a = this.agent;
    // The session runs in the mode that asks, so that every edit passes by Puente first. See AGY_MODES.
    const want = { model: a.model && a.model !== 'default' ? a.model : null, thought_level: a.effort || null, mode: a.permissionMode === 'plan' ? 'plan' : AGY_DEFAULT_MODE };
    // The model goes first: which thinking levels exist depends on it.
    for (const id of ['model', 'thought_level', 'mode']) {
      if (!want[id] || this.applied[id] === want[id]) continue;
      try {
        const r = await acp.call('session/set_config_option', { sessionId: a.sessionId, configId: id, value: want[id] });
        for (const o of r?.configOptions || []) this.applied[o.id] = o.currentValue;
      } catch (err) {
        const said = { value: want[id], error: oneLine(err.message, 160) };
        this.note(
          id === 'model'
            ? t('Antigravity did not accept the model "{value}": {error}. It keeps the one it had.', said)
            : id === 'mode'
              ? t('Antigravity did not accept the mode "{value}": {error}. It keeps the one it had.', said)
              : t('Antigravity did not accept the reasoning level "{value}": {error}. It keeps the one it had.', said),
          'error',
        );
        this.applied[id] = want[id]; // said once, not before every turn
      }
    }
  }

  async runNext() {
    const next = this.queue.shift();
    if (!next) return;
    const a = this.agent;
    this.running = true;
    this.phase = 'model';
    this.activity = '';
    this.turnStartedAt = Date.now();
    this.interrupting = false;
    this.lastUsage = null;
    this.lastUsd = 0;
    this.plan = null;
    this.turn = { prompt: oneLine(next.text || next.files?.[0]?.label || t('Attached image'), 400), files: new Set(), commands: 0, startedAt: Date.now() };
    this.changed();

    let outcome = 'ok';
    try {
      const acp = await this.connect();
      await this.configure(acp);
      // What other agents hold and what is new on the project's channel rides ahead of the message.
      const brief = this.hub.brief?.(this) || '';
      const said = [brief, next.text, filesNote(next.files)].filter(Boolean).join('\n\n');
      const prompt = [...next.images.map((i) => ({ type: 'image', mimeType: i.mediaType, data: i.data })), ...(said ? [{ type: 'text', text: said }] : [])];
      const r = await acp.call('session/prompt', { sessionId: a.sessionId, prompt });
      const u = r?.usage;
      if (u) {
        this.lastUsage = { input: (u.inputTokens || 0) + (u.cachedReadTokens || 0), output: u.outputTokens || 0 };
        a.tokens = (a.tokens || 0) + (u.totalTokens || this.lastUsage.input + this.lastUsage.output);
        // Antigravity reports tokens and no price: the dollars are an estimate at Google's API prices.
        this.lastUsd = geminiUsd(a.model && a.model !== 'default' ? a.model : '', u);
        a.tokensUsd = (a.tokensUsd || 0) + this.lastUsd;
        // Whatever the total has beyond input and output is thinking, counted as output.
        const fresh = u.inputTokens || 0;
        const hit = u.cachedReadTokens || 0;
        recordUsage(a, { plan: 'google', model: a.model || 'default', input: fresh, cached: hit, output: Math.max(u.outputTokens || 0, (u.totalTokens || 0) - fresh - hit), usd: this.lastUsd });
      }
      if (r?.stopReason === 'cancelled') outcome = 'interrupted';
      else if (r?.stopReason === 'refusal') this.note(t('Antigravity refused to go on with this turn'), 'error');
      else if (r?.stopReason === 'max_tokens' || r?.stopReason === 'max_turn_requests') this.note(t('Antigravity cut the turn short at its own limit. Tell it to continue if needed.'));
    } catch (err) {
      if (this.interrupting) {
        outcome = 'interrupted';
      } else {
        outcome = 'error';
        a.error = oneLine(err?.message || String(err), 240);
        const noLogin = !err?.ours && /auth|log ?in|sign ?in|credential|unauthenticated|401/i.test(a.error);
        this.note(noLogin ? t('Antigravity is not signed in on this machine. Sign in by running in a terminal: agy ({error})', { error: a.error }) : t('Antigravity ended with an error: {error}', { error: a.error }), 'error');
      }
    }
    this.finishTurn(outcome);
  }

  finishTurn(outcome) {
    const a = this.agent;
    const turn = this.turn;
    this.turn = null;
    this.closeOpen();
    for (const p of this.pending.values()) p.respond({ outcome: { outcome: 'cancelled' } });
    this.pending.clear();
    for (const item of this.loadItems()) {
      if (item.kind === 'tool' && item.status === 'running') this.updateItem(item, { status: 'denied', result: outcome === 'interrupted' ? t('Interrupted') : t('Did not finish') });
    }
    this.byCall.clear();
    this.held.clear();
    this.cleared.clear();
    this.reported.clear();
    if (outcome === 'interrupted') {
      this.note(this.declined ? t('Stopped because you denied the action') : t('Interrupted'));
      // What was waiting behind the turn was meant for the work that just got cancelled.
      this.queue = [];
    } else {
      this.addItem({ kind: 'result', durationMs: Date.now() - this.turnStartedAt, costUsd: this.lastUsd || 0, turns: 1, ...(this.lastUsage ? { tokens: this.lastUsage } : {}) });
      a.unseen = true;
    }
    this.declined = false;
    this.running = false;
    this.interrupting = false;
    this.phase = 'model';
    this.activity = '';
    this.lastActive = Date.now();
    a.turns = (a.turns || 0) + 1;
    if (turn) {
      const lastAnswer = [...this.loadItems()].reverse().find((i) => i.kind === 'assistant')?.text || '';
      a.summary = outcome === 'ok' ? oneLine(lastAnswer, 160) : '';
      this.hub.logTurn(this, {
        ts: Date.now(),
        agentId: a.id,
        agentTitle: a.title,
        sessionId: a.sessionId,
        branch: a.worktree?.branch || '',
        prompt: turn.prompt,
        summary: a.summary,
        outcome,
        files: [...turn.files],
        commands: turn.commands,
        commits: [],
        committed: !!turn.committed,
        cwd: this.cwd(),
        durationMs: Date.now() - turn.startedAt,
        costUsd: 0,
      });
    }
    this.changed();
    if (outcome !== 'interrupted') this.hub.turnEnded(this, outcome === 'error');
    // Antigravity takes a no without a reason: what the person wrote with it goes as their next message.
    const said = this.afterDecline;
    this.afterDecline = '';
    if (said) this.send(said);
    else if (this.queue.length) this.runNext();
  }

  // ---- what Antigravity says and does ----------------------------------------------

  /** End the text or thought being written, keeping it only if it says something. */
  closeOpen() {
    const item = this.open;
    if (!item) return;
    this.open = null;
    if (!item.text.trim()) {
      const items = this.loadItems();
      const i = items.indexOf(item);
      if (i >= 0) items.splice(i, 1);
      this.hub.itemRemoved(this, item.id);
      return;
    }
    delete item.streaming;
    // Antigravity links the files it names with file:// addresses, which a browser will not open: the name stays, as code.
    this.updateItem(item, item.kind === 'assistant' ? { text: item.text.replace(/\[([^\]\n]+)\]\(file:\/\/[^)\s]*\)/g, '`$1`') } : {});
  }

  write(kind, text) {
    if (!text) return;
    if (this.open?.kind !== kind) {
      this.closeOpen();
      this.open = this.addItem({ kind, text: '', streaming: true }, { persist: false });
    }
    this.open.text += text;
    this.hub.delta(this, this.open.id, text);
    if (this.phase !== 'model') {
      this.phase = 'model';
      this.activity = '';
      this.hub.agentChanged(this);
    }
  }

  onUpdate(u) {
    // While an old conversation is loaded the history comes by again; it is already in the transcript.
    if (this.replaying) return;
    const a = this.agent;
    switch (u.sessionUpdate) {
      case 'agent_message_chunk':
        if (this.running && u.content?.type === 'text') this.write('assistant', u.content.text);
        break;
      case 'agent_thought_chunk':
        if (this.running && u.content?.type === 'text') this.write('thinking', u.content.text);
        break;
      case 'tool_call':
      case 'tool_call_update':
        if (this.running) this.onTool(u);
        break;
      case 'plan':
        if (this.running && Array.isArray(u.entries)) {
          this.closeOpen();
          const todos = u.entries.map((e) => ({ content: String(e.content || ''), status: e.status === 'completed' ? 'completed' : e.status === 'in_progress' ? 'in_progress' : 'pending' }));
          if (this.plan) this.updateItem(this.plan, { input: { todos } });
          else this.plan = this.addItem({ kind: 'tool', toolUseId: uid(), name: 'TodoWrite', status: 'ok', input: { todos } });
        }
        break;
      case 'usage_update':
        // How full its context is, as it says it.
        if (u.size > 0) {
          a.context = { used: u.used || 0, max: u.size, pct: Math.round(((u.used || 0) / u.size) * 100) };
          this.hub.agentChanged(this);
        }
        break;
      case 'session_info_update':
        // Antigravity names its conversations. A name the person chose stays.
        if (u.title && !a.titleLocked && a.title !== oneLine(u.title, 60)) {
          Object.assign(a, { title: oneLine(u.title, 60), titled: true, selfTitled: true });
          this.changed();
        }
        break;
      case 'config_option_update':
        for (const o of u.configOptions || []) this.applied[o.id] = o.currentValue;
        break;
      default:
        break;
    }
  }

  /** Create or update the transcript entry for one tool call. */
  onTool(u) {
    const id = u.toolCallId;
    if (!id) return;
    this.closeOpen();
    const root = this.cwd() || '';
    const relative = (p) => (typeof p === 'string' && p.startsWith(root) ? p.slice(root.length).replace(/^[\\/]/, '') : p);
    const { name, input } = asTool(u);
    const done = u.status === 'completed' || u.status === 'failed';
    const status = u.status === 'completed' ? 'ok' : u.status === 'failed' ? 'error' : 'running';
    const out = typeof u.rawOutput?.output === 'string' ? u.rawOutput.output : textOf(u.content);
    const existing = this.byCall.get(id);
    // A later notice about the same call can come without saying what it was: what is already known stays.
    const patch = { ...(existing && !u.kind ? {} : { name, input }), status, ...(out ? { result: clip(out, 12_000) } : {}), ...(done ? { endedAt: Date.now() } : {}) };
    if (existing) {
      // A call that a person turned down stays as turned down, whatever Antigravity calls it afterwards.
      if (existing.status === 'denied') return;
      this.updateItem(existing, patch);
    } else {
      this.byCall.set(id, this.addItem({ kind: 'tool', toolUseId: id, ...patch }));
      if (u.kind === 'execute' && this.turn) {
        this.turn.commands++;
        if (/\bgit\b[^|;&]*\bcommit\b/.test(input.command || '')) this.turn.committed = true;
      }
    }
    const kept = this.byCall.get(id);
    const file = kept?.input?.file_path;
    if (['Edit', 'Write', 'Delete'].includes(kept?.name) && file && u.status === 'completed') {
      if (this.turn && this.turn.files.size < 60) this.turn.files.add(relative(file));
      // An edit that was never asked about got past Puente: the CLI's own permission rules let it through. It is reported afterwards, and the agent says it cannot be counted on to be stopped.
      if (!this.cleared.has(id)) {
        this.cleared.add(id);
        if (!this.agent.unguarded) {
          this.agent.unguarded = "Antigravity's own permission rules let an edit through without asking";
          this.note(t("Antigravity changed {file} without asking: its own permission rules allow it. Puente cannot stop such a change before it happens, and will say so afterwards when the file is another agent's.", { file: path.basename(file) }), 'error');
          this.changed();
        }
      }
      // Whether it was asked about or not, the change is recorded, and said on the channel when the file was someone else's.
      if (!this.reported.has(id)) {
        this.reported.add(id);
        this.hub.touched?.(this, file);
      }
    }
    this.phase = 'tool';
    this.activity = oneLine(`${kept.name} ${kept.name === 'Bash' ? kept.input?.command || '' : relative(file) || ''}`, 80);
    this.hub.agentChanged(this);
  }

  /** Antigravity wants to do something that needs a yes. Resolves with what the person chose. */
  onPermission(params) {
    const call = params.toolCall || {};
    const options = params.options || [];
    const pick = (...kinds) => options.find((o) => kinds.includes(o.kind))?.optionId;
    const answer = (optionId) => (optionId ? { outcome: { outcome: 'selected', optionId } } : { outcome: { outcome: 'cancelled' } });
    const { name, input } = asTool(call);
    const yes = () => Promise.resolve(answer(pick('allow_once', 'allow_always')));
    const changes = CHANGES.has(call.kind);
    const files = changes ? filesOf(call) : [];
    // It asked, so Puente saw it before it happened.
    if (call.toolCallId) this.cleared.add(call.toolCallId);
    // A change to a file another agent holds is turned down before a person is asked, in every mode. Every file the call names counts: the one moved and where it goes, each of several.
    for (const file of files) {
      let why = null;
      let failed = false;
      try {
        why = this.hub.guard?.(this, file);
      } catch (err) {
        // A check that fails is a no: the edit must not go ahead unchecked.
        console.error(`[${this.agent.id}] edit guard failed`, err);
        failed = true;
        why = String(err?.message || err);
      }
      if (why) {
        const shown = path.basename(file);
        this.note(failed || !/held by agent|changing this same file/.test(why) ? t('Puente did not let Antigravity change {file}: it could not check whether another agent holds it.', { file: shown }) : t('Puente did not let Antigravity change {file}: another agent holds it.', { file: shown }));
        return Promise.resolve(answer(pick('reject_once', 'reject_always')));
      }
    }
    // A command that plainly writes to a held path is turned down the same way.
    if (call.kind === 'execute' && input.command) {
      let why = null;
      try {
        why = this.hub.guardCommand?.(this, input.command, this.cwd()) || null;
      } catch (err) {
        console.error(`[${this.agent.id}] command guard failed`, err);
        why = String(err?.message || err);
      }
      if (why) {
        this.note(t('Puente did not let Antigravity run a command that writes to a file another agent holds: {command}', { command: oneLine(input.command, 120) }));
        return Promise.resolve(answer(pick('reject_once', 'reject_always')));
      }
    }
    // What the person chose decides the rest. A change that names no file cannot be checked against anything, so it is theirs to decide in every mode.
    const mode = this.agent.permissionMode;
    const nameless = changes && !files.length;
    if (!nameless) {
      if (mode === AGY_BYPASS) return yes();
      // Edits inside the project go ahead; a command, or an edit somewhere else, gets a card.
      if ((mode === 'accept-edits' || mode === 'auto') && changes && files.every((file) => locate(this.cwd(), file).where === 'inside')) return yes();
    }
    return new Promise((resolve) => {
      const id = uid();
      const req = { id, toolName: name, input, title: '', description: String(call.args?.toolSummary || ''), reason: '', blockedPath: '', canAlways: !!pick('allow_always'), alwaysLabel: '', ts: Date.now() };
      const respond = (result) => {
        if (this.pending.delete(id)) resolve(result);
      };
      this.pending.set(id, { req, respond, toolCallId: call.toolCallId, allow: pick('allow_once', 'allow_always'), always: pick('allow_always'), deny: pick('reject_once', 'reject_always'), answer });
      this.changed();
      this.hub.attention(this, 'waiting');
    });
  }

  resolvePermission(id, decision, payload = {}) {
    const p = this.pending.get(id);
    if (!p) return;
    if (decision === 'deny') {
      const tool = this.byCall.get(p.toolCallId);
      if (tool) this.updateItem(tool, { status: 'denied', endedAt: Date.now() });
      p.respond(p.answer(p.deny));
      this.afterDecline = payload.message?.trim() || '';
      // Declining stops the turn, as it does with Claude Code: it does not go on to try another way.
      this.declined = true;
      this.interrupt();
    } else {
      p.respond(p.answer(decision === 'always' && p.always ? p.always : p.allow));
    }
    this.lastActive = Date.now();
    this.changed();
  }

  interrupt() {
    if (!this.running || this.interrupting) return;
    this.interrupting = true;
    this.activity = t('Interrupting');
    for (const p of [...this.pending.values()]) p.respond({ outcome: { outcome: 'cancelled' } });
    this.hub.agentChanged(this);
    if (this.acp && !this.acp.dead && this.agent.sessionId) this.acp.notify('session/cancel', { sessionId: this.agent.sessionId });
    else this.acp?.kill();
  }

  /** Stop whatever is running and let the process go. The conversation stays with Antigravity and the next message picks it up. */
  stop() {
    this.queue = [];
    if (this.running) this.interrupt();
    const acp = this.acp;
    // Give a turn being cancelled a moment to close properly.
    setTimeout(() => acp?.kill(), this.running ? 3000 : 0);
    if (!this.running) this.acp = null;
  }

  setModel(model) {
    this.agent.model = model || 'default';
    this.changed();
  }

  setEffort(effort) {
    this.agent.effort = effort || null;
    this.changed();
  }

  setMode(mode) {
    if (!AGY_MODES.includes(mode)) return;
    this.agent.permissionMode = mode;
    // What was waiting for a yes gets it: that is what the person just chose.
    if (mode === AGY_BYPASS) for (const p of [...this.pending.values()]) p.respond(p.answer(p.allow));
    this.changed();
    // A turn in progress takes the new mode right away: that is when asking less, or more, matters.
    if (this.running && this.acp && !this.acp.dead) this.configure(this.acp).catch(() => {});
  }

  seen() {
    if (this.agent.unseen) {
      this.agent.unseen = false;
      this.changed();
    }
  }

  reapIfIdle(now) {
    if (this.acp && !this.running && !this.pending.size && now - this.lastActive > IDLE_MS) {
      this.acp.kill();
      this.acp = null;
      this.hub.agentChanged(this);
    }
  }
}
