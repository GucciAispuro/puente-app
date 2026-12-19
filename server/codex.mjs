// Agents that run on Codex (OpenAI) instead of Claude Code. They use the
// Codex CLI through its official SDK, with whatever login that CLI has on this
// machine: normally the ChatGPT subscription from `codex login`. Puente keeps
// no key of its own.
//
// One CodexRuntime per agent, with the same surface as the Claude Code one so
// the rest of the server treats both alike. The difference that matters: Codex
// cannot stop and ask a person before each action when driven this way. What
// it may do is fixed up front by a sandbox level, chosen per agent.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { db, save, uid, HOME, readTranscript, appendTranscript } from './store.mjs';
import { filesNote } from './extras.mjs';
import { t } from './i18n.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const WIN = process.platform === 'win32';

/** What a Codex agent may touch. There is no "ask me each time" here. */
export const CODEX_MODES = ['read-only', 'workspace-write', 'danger-full-access'];
export const CODEX_DEFAULT_MODE = 'workspace-write';

const oneLine = (s, n = 90) => {
  const flat = String(s ?? '').replace(/\s+/g, ' ').trim();
  return flat.length > n ? flat.slice(0, n - 1) + '…' : flat;
};
const clip = (s, n) => (s.length > n ? `${s.slice(0, n)}\n${t('… {n} more characters', { n: s.length - n })}` : s);

// ---- finding Codex ----------------------------------------------------------------

/**
 * The CLI to run, or undefined to let the SDK use the one it brings. A packaged
 * app can leave that copy out (it is several hundred MB) and use the Codex
 * already installed on the machine, which is needed anyway to sign in.
 */
function cliOverride() {
  if (process.env.PUENTE_CODEX_BIN) return process.env.PUENTE_CODEX_BIN;
  if (fs.existsSync(path.join(HERE, '..', 'node_modules', '@openai', `codex-${process.platform}-${process.arch}`))) return undefined;
  const name = WIN ? 'codex.exe' : 'codex';
  const places = [...(WIN ? [] : [path.join(os.homedir(), '.local', 'bin', name), '/opt/homebrew/bin/codex', '/usr/local/bin/codex']), ...(process.env.PATH || '').split(path.delimiter).filter(Boolean).map((dir) => path.join(dir, name))];
  return places.find((p) => fs.existsSync(p)) || null;
}

const codexHome = () => process.env.CODEX_HOME || path.join(os.homedir(), '.codex');

let modelCache = { stamp: -1, list: [] };
/**
 * The models Codex offers this account, newest first, as its CLI last saw
 * them. The CLI keeps that list in a cache file of its own, which is not a
 * documented interface: when the file is missing or shaped differently this is
 * an empty list, and model names are passed to Codex as typed.
 */
export function codexModels() {
  const file = path.join(codexHome(), 'models_cache.json');
  try {
    const stamp = fs.statSync(file).mtimeMs;
    if (stamp !== modelCache.stamp) {
      const list = JSON.parse(fs.readFileSync(file, 'utf8')).models
        .filter((m) => typeof m?.slug === 'string' && m.visibility === 'list')
        .map((m) => ({ value: m.slug, name: String(m.display_name || m.slug), description: String(m.description || '') }));
      modelCache = { stamp, list };
    }
    return modelCache.list;
  } catch {
    return [];
  }
}

/** The model Codex uses when none is named: the one in its own config file, if it sets one. */
export function codexDefaultModel() {
  try {
    const top = fs.readFileSync(path.join(codexHome(), 'config.toml'), 'utf8').split(/^\s*\[/m)[0];
    return /^\s*model\s*=\s*["']([^"']+)["']/m.exec(top)?.[1] || null;
  } catch {
    return null;
  }
}

/**
 * Turn what a person or an agent called a model ("terra", "GPT-6.1 Terra")
 * into the name Codex uses. Null means Codex's own default. A name that
 * matches nothing known goes through as typed, and Codex answers for it.
 */
export function resolveCodexModel(name) {
  const want = String(name ?? '').trim();
  if (!want || want.toLowerCase() === 'default') return null;
  const models = codexModels();
  const key = want.toLowerCase();
  const words = key.split(/[\s_]+/).filter(Boolean);
  const hit =
    models.find((m) => m.value.toLowerCase() === key || m.name.toLowerCase() === key) ||
    models.find((m) => words.every((w) => `${m.value} ${m.name}`.toLowerCase().includes(w)));
  return hit ? hit.value : want;
}

/** Can this machine run Codex agents, and is Codex signed in? */
export function codexStatus() {
  const override = cliOverride();
  return { available: override !== null, loggedIn: checkedLogin ?? fs.existsSync(path.join(codexHome(), 'auth.json')), models: codexModels(), defaultModel: codexDefaultModel() };
}

let checkedLogin;
export function setCodexLogin(loggedIn) {
  const changed = codexStatus().loggedIn !== loggedIn;
  checkedLogin = loggedIn;
  return changed;
}

/** Use the same CLI for setup and agent turns, including the SDK's bundled build. */
export function codexBin() {
  const override = cliOverride();
  if (override !== undefined) return override;
  const vendor = path.join(HERE, '..', 'node_modules', '@openai', `codex-${process.platform}-${process.arch}`, 'vendor');
  try {
    const executable = WIN ? 'codex.exe' : 'codex';
    return fs.readdirSync(vendor).map((target) => path.join(vendor, target, 'bin', executable)).find((bin) => fs.existsSync(bin)) || null;
  } catch {
    return null;
  }
}

let sdk = null;
async function client(extra = {}) {
  const override = cliOverride();
  if (override === null) throw new Error(t('Codex is not installed on this machine. Install it and sign in with: codex login'));
  sdk ??= await import('@openai/codex-sdk');
  return new sdk.Codex({ ...(override ? { codexPathOverride: override } : {}), ...extra });
}

import { codexUsd } from './prices.mjs';
import { codexGuard } from './codex-guard.mjs';

/**
 * What a Codex started for this agent needs so that it asks Puente before it
 * changes a file: { guarded, overrides, env, why }. `rt` is the agent it works
 * for. Without a server to ask, or with a Codex that will not run the hook, it
 * is not guarded and `why` says so.
 */
async function guardFor(rt, cwd) {
  const link = rt?.hub?.bridge?.(rt);
  const bin = codexBin();
  if (!link || !bin) return { guarded: false, why: 'Puente has no way to be asked from this Codex', overrides: [], env: {} };
  return codexGuard({ bin, cwd, url: `${link.url}/guard`, token: link.token });
}
import { recordUsage } from './usage.mjs';

/** One turn's usage as the ledger wants it: Codex counts the cached tokens inside the input ones. */
const ledger = (model, usage, usd) => {
  const cached = Math.min(usage?.cached_input_tokens || 0, usage?.input_tokens || 0);
  return { plan: 'chatgpt', model, input: (usage?.input_tokens || 0) - cached, cached, output: usage?.output_tokens || 0, usd };
};

const spent = (usage) => (usage?.input_tokens || 0) + (usage?.output_tokens || 0);

/**
 * One task for Codex on behalf of another agent, in `cwd`. Read-only unless
 * `allowEdits`. Resolves with its final answer, the files it changed and the
 * tokens it used.
 */
export async function consultCodex({ cwd, prompt, allowEdits, threadId, model, effort, forRuntime }) {
  if (!prompt.trim()) throw new Error('empty prompt');
  // A task that may edit goes with the same question before each change as a Codex agent's own turn.
  const guard = allowEdits && forRuntime ? await guardFor(forRuntime, cwd) : null;
  if (guard && !guard.guarded) forRuntime.note?.(t('This Codex cannot be stopped before it changes a file another agent holds ({why}). Puente will still say so afterwards.', { why: guard.why }), 'error');
  const codex = await client(guard?.guarded ? { configOverrides: guard.overrides, env: { ...process.env, ...guard.env } } : {});
  const picked = resolveCodexModel(model);
  const options = {
    workingDirectory: cwd,
    skipGitRepoCheck: true,
    sandboxMode: allowEdits ? 'workspace-write' : 'read-only',
    approvalPolicy: 'never',
    ...(picked ? { model: picked } : {}),
    ...(effort ? { modelReasoningEffort: effort } : {}),
  };
  const thread = threadId ? codex.resumeThread(threadId, options) : codex.startThread(options);
  const turn = await thread.run(prompt);
  const files = [...new Set(turn.items.filter((i) => i.type === 'file_change' && i.status !== 'failed').flatMap((i) => i.changes.map((c) => c.path)))];
  // What it changed is recorded for the agent that asked, and said on the channel when the file was someone else's.
  if (forRuntime) for (const file of files) forRuntime.hub.touched?.(forRuntime, file);
  const ran = picked || codexDefaultModel();
  const usd = codexUsd(ran, turn.usage);
  return { text: turn.finalResponse || '', threadId: thread.id, files, tokens: spent(turn.usage), usd, model: ran, usage: ledger(ran, turn.usage, usd) };
}

// ---- one agent --------------------------------------------------------------------

export class CodexRuntime {
  constructor(agent, hub) {
    this.agent = agent;
    this.hub = hub;
    this.items = null;
    this.byCodexId = new Map(); // Codex item id → transcript item
    this.pending = new Map(); // always empty: Codex does not ask
    this.held = new Set(); // files in this agent's hands during the current turn
    this.asked = new Set(); // what the hook asked about in the current turn
    this.hookSeen = 0; // when Codex's hook last asked anything for this agent
    this.reported = new Set(); // file changes already told to the server
    this.queue = [];
    this.running = false;
    this.phase = 'model';
    this.activity = '';
    this.turnStartedAt = 0;
    this.abort = null;
    this.interrupting = false;
    this.turn = null;
  }

  status() {
    if (this.running) return this.phase === 'model' ? 'thinking' : 'working';
    if (this.agent.error) return 'blocked';
    if (this.agent.unseen) return 'done';
    return 'idle';
  }

  snapshot() {
    return { ...this.agent, status: this.status(), running: this.running, live: this.running, activity: this.activity, turnStartedAt: this.running ? this.turnStartedAt : 0, pending: [] };
  }

  changed() {
    this.agent.updatedAt = Date.now();
    save();
    this.hub.agentChanged(this);
  }

  /**
   * Whether this agent's Codex asks Puente before changing a file. When it
   * does not, the agent carries the reason, shown on it and on the board, and
   * a note goes into the conversation the first time.
   */
  setGuarded(guard) {
    const a = this.agent;
    if (guard.guarded) {
      if (a.unguarded) {
        delete a.unguarded;
        this.changed();
      }
      return;
    }
    const first = a.unguarded !== guard.why;
    a.unguarded = guard.why;
    if (first) {
      this.note(t('This Codex cannot be stopped before it changes a file another agent holds ({why}). Puente will still say so afterwards.', { why: guard.why }), 'error');
      this.changed();
    }
  }

  loadItems() {
    if (!this.items) this.items = readTranscript(this.agent.id);
    return this.items;
  }

  addItem(item) {
    const full = { id: uid(), ts: Date.now(), ...item };
    this.loadItems().push(full);
    appendTranscript(this.agent.id, full);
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
    if (text === '/compact' || text.startsWith('/compact ')) {
      this.note(t('Codex compacts its context on its own; there is nothing to compact by hand here'));
      return;
    }
    this.addItem({ kind: 'user', text, ...(images.length ? { images: images.map((i) => i.name) } : {}), ...(files.length ? { files: files.map(({ name, label, size }) => ({ name, label, size })) } : {}), ...(via ? { via } : {}) });
    if (!a.titled) {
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

  async runNext() {
    const next = this.queue.shift();
    if (!next) return;
    const a = this.agent;
    const cwd = this.cwd();
    this.running = true;
    this.phase = 'model';
    this.activity = '';
    this.turnStartedAt = Date.now();
    this.interrupting = false;
    this.abort = new AbortController();
    this.turn = { prompt: oneLine(next.text || t('Attached image'), 400), files: new Set(), commands: 0, startedAt: Date.now() };
    this.changed();

    let outcome = 'ok';
    try {
      if (!cwd) throw new Error(t("This agent's project no longer exists"));
      // When the server offers it, Codex gets a way to ask Claude Code for a second opinion.
      // Its one tool only reads, and nobody could answer an approval prompt here, so it is approved in advance.
      const link = this.hub.bridge?.(this);
      // Before each change Codex asks Puente whether another agent holds the file. If this Codex cannot be made to ask, the person is told instead of being shown a block that is not there.
      const guard = await guardFor(this, cwd);
      this.setGuarded(guard);
      this.asked = new Set();
      this.hookSeen = 0;
      const codex = await client({
        ...(link ? { config: { mcp_servers: { puente: { url: link.url, bearer_token_env_var: 'PUENTE_BRIDGE_TOKEN', tool_timeout_sec: 1800, default_tools_approval_mode: 'approve' } } } } : {}),
        ...(guard.guarded ? { configOverrides: guard.overrides } : {}),
        ...(link || guard.guarded ? { env: { ...process.env, ...(link ? { PUENTE_BRIDGE_TOKEN: link.token } : {}), ...guard.env } } : {}),
      });
      const options = {
        workingDirectory: cwd,
        skipGitRepoCheck: true,
        sandboxMode: CODEX_MODES.includes(a.permissionMode) ? a.permissionMode : CODEX_DEFAULT_MODE,
        // Nobody can answer a prompt from here: what the sandbox does not allow simply fails.
        approvalPolicy: 'never',
        ...(resolveCodexModel(a.model) ? { model: resolveCodexModel(a.model) } : {}),
        ...(a.effort ? { modelReasoningEffort: a.effort } : {}),
      };
      const thread = a.sessionId ? codex.resumeThread(a.sessionId, options) : codex.startThread(options);
      const uploads = path.join(HOME, 'uploads');
      // What other agents hold and what is new on the project's channel rides ahead of the message.
      const brief = this.hub.brief?.(this) || '';
      const said = [brief, next.text, filesNote(next.files)].filter(Boolean).join('\n\n');
      const input = next.images.length ? [...next.images.map((i) => ({ type: 'local_image', path: path.join(uploads, i.name) })), ...(said ? [{ type: 'text', text: said }] : [])] : said;
      const { events } = await thread.runStreamed(input, { signal: this.abort.signal });
      for await (const event of events) {
        const failed = this.onEvent(event);
        if (failed) outcome = 'error';
      }
    } catch (err) {
      if (this.interrupting || this.abort?.signal.aborted) {
        outcome = 'interrupted';
      } else {
        outcome = 'error';
        a.error = oneLine(err?.message || String(err), 240);
        this.note(/login|auth|401|unauthorized/i.test(a.error) ? t('Codex is not signed in on this machine. Sign in with: codex login ({error})', { error: a.error }) : t('Codex ended with an error: {error}', { error: a.error }), 'error');
      }
    }
    this.finishTurn(outcome);
  }

  finishTurn(outcome) {
    const a = this.agent;
    const turn = this.turn;
    this.turn = null;
    this.abort = null;
    for (const item of this.loadItems()) {
      if (item.kind === 'tool' && item.status === 'running') this.updateItem(item, { status: 'denied', result: outcome === 'interrupted' ? t('Interrupted') : t('Did not finish') });
    }
    this.byCodexId.clear();
    this.held.clear();
    this.reported.clear();
    if (outcome === 'interrupted') {
      this.note(t('Interrupted'));
      // What was waiting behind the turn was meant for the work that just got cancelled.
      this.queue = [];
    } else {
      this.addItem({ kind: 'result', durationMs: Date.now() - this.turnStartedAt, costUsd: this.lastUsd || 0, turns: 1, ...(this.lastUsage ? { tokens: this.lastUsage } : {}) });
      a.unseen = true;
    }
    this.running = false;
    this.interrupting = false;
    this.phase = 'model';
    this.activity = '';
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
    if (this.queue.length) this.runNext();
  }

  /** Turn one SDK event into transcript items. Returns true when it reports the turn failed. */
  onEvent(event) {
    const a = this.agent;
    switch (event.type) {
      case 'thread.started':
        a.sessionId = event.thread_id;
        this.changed();
        return false;
      case 'turn.completed':
        this.lastUsage = { input: event.usage?.input_tokens || 0, output: event.usage?.output_tokens || 0 };
        a.tokens = (a.tokens || 0) + spent(event.usage);
        // Codex reports no price: this is what the turn would cost at API prices.
        const ran = resolveCodexModel(a.model) || codexDefaultModel();
        this.lastUsd = codexUsd(ran, event.usage);
        a.tokensUsd = (a.tokensUsd || 0) + this.lastUsd;
        recordUsage(a, ledger(ran, event.usage, this.lastUsd));
        return false;
      case 'turn.failed':
      case 'error': {
        const why = oneLine(event.error?.message || event.message || t('Codex could not finish the turn'), 240);
        a.error = why;
        this.note(why, 'error');
        return true;
      }
      case 'item.started':
      case 'item.updated':
      case 'item.completed':
        this.onItem(event.item, event.type === 'item.completed');
        return false;
      default:
        return false;
    }
  }

  /** Create or update the transcript entry for one thing Codex said or did. */
  onItem(item, done) {
    const root = this.cwd() || '';
    const relative = (p) => (typeof p === 'string' && p.startsWith(root) ? p.slice(root.length).replace(/^[\\/]/, '') : p);
    const upsert = (key, fresh, patch) => {
      const existing = this.byCodexId.get(key);
      if (existing) this.updateItem(existing, patch);
      else this.byCodexId.set(key, this.addItem({ ...fresh, ...patch }));
    };
    const settle = (status) => (done ? (status === 'failed' ? 'error' : 'ok') : 'running');

    switch (item.type) {
      case 'agent_message':
        if (item.text?.trim()) upsert(item.id, { kind: 'assistant' }, { text: item.text });
        this.phase = 'model';
        break;
      case 'reasoning':
        if (item.text?.trim()) upsert(item.id, { kind: 'thinking' }, { text: item.text });
        break;
      case 'command_execution': {
        // Codex wraps commands in a shell call; the command itself is what matters to a reader.
        const command = String(item.command || '').replace(/^\S*(?:zsh|bash|sh)\s+-lc\s+(['"])([\s\S]*)\1$/, '$2');
        if (!this.byCodexId.has(item.id) && this.turn) {
          this.turn.commands++;
          if (/\bgit\b[^|;&]*\bcommit\b/.test(command)) this.turn.committed = true;
        }
        upsert(item.id, { kind: 'tool', toolUseId: item.id, name: 'Bash', input: { command } }, { status: settle(item.status), result: clip(String(item.aggregated_output || ''), 12_000), ...(done ? { endedAt: Date.now() } : {}) });
        this.phase = 'tool';
        this.activity = oneLine(`Bash ${command}`, 80);
        break;
      }
      case 'file_change':
        (item.changes || []).forEach((change, i) => {
          const file = relative(change.path);
          if (this.turn && item.status !== 'failed' && this.turn.files.size < 60) this.turn.files.add(file);
          // Whatever the hook did or did not stop, the server hears of each change afterwards, once.
          if (item.status === 'completed' && !this.reported.has(`${item.id}:${i}`)) {
            this.reported.add(`${item.id}:${i}`);
            // A change nobody asked about means the hook did not run for it: the block cannot be counted on.
            if (!this.agent.unguarded && !this.hookSeen) this.setGuarded({ guarded: false, why: 'a file was changed without Codex asking first' });
            this.hub.touched?.(this, change.path);
          }
          upsert(`${item.id}:${i}`, { kind: 'tool', toolUseId: `${item.id}:${i}`, name: change.kind === 'add' ? 'Write' : change.kind === 'delete' ? 'Delete' : 'Edit', input: { file_path: change.path } }, { status: settle(item.status) });
          this.activity = oneLine(`Edit ${file}`, 80);
        });
        this.phase = 'tool';
        break;
      case 'mcp_tool_call':
        upsert(
          item.id,
          { kind: 'tool', toolUseId: item.id, name: `mcp__${item.server}__${item.tool}`, input: item.arguments && typeof item.arguments === 'object' ? item.arguments : {} },
          { status: settle(item.status), result: item.error?.message ? clip(item.error.message, 4000) : item.result ? clip(JSON.stringify(item.result.structured_content ?? item.result.content ?? '', null, 1), 8000) : '' },
        );
        this.phase = 'tool';
        this.activity = oneLine(`${item.tool} ${item.server}`, 80);
        break;
      case 'web_search':
        upsert(item.id, { kind: 'tool', toolUseId: item.id, name: 'WebSearch', input: { query: item.query } }, { status: done ? 'ok' : 'running' });
        this.phase = 'tool';
        this.activity = oneLine(`WebSearch ${item.query}`, 80);
        break;
      case 'todo_list':
        upsert(item.id, { kind: 'tool', toolUseId: item.id, name: 'TodoWrite' }, { status: 'ok', input: { todos: (item.items || []).map((todo) => ({ content: todo.text, status: todo.completed ? 'completed' : 'pending' })) } });
        break;
      case 'error':
        if (item.message) this.note(oneLine(item.message, 240), 'error');
        break;
      default:
        break;
    }
    this.hub.agentChanged(this);
  }

  interrupt() {
    if (!this.running || this.interrupting) return;
    this.interrupting = true;
    this.activity = t('Interrupting');
    this.hub.agentChanged(this);
    this.abort?.abort();
  }

  /** Stop whatever is running. The thread stays on disk and the next message resumes it. */
  stop() {
    this.queue = [];
    if (this.running) this.interrupt();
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
    if (!CODEX_MODES.includes(mode)) return;
    this.agent.permissionMode = mode;
    this.changed();
  }

  seen() {
    if (this.agent.unseen) {
      this.agent.unseen = false;
      this.changed();
    }
  }

  resolvePermission() {}
  reapIfIdle() {}
}
