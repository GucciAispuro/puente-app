// One Runtime per agent. It owns the Claude Code process (through the Agent
// SDK), turns the SDK's message stream into transcript items the UI renders,
// and tracks what the agent is doing right now.
import { CHANNEL_TOOL_NAMES } from './channel.mjs';
import { claudeLaunch } from './claude.mjs';
import { CREW_FREE } from './crew.mjs';
import { REASONS } from './guard.mjs';
import { filesNote } from './extras.mjs';
import { t } from './i18n.mjs';
import { needsClaudeLogin } from './claude-login.mjs';
import { query, listSessions, getSessionMessages } from '@anthropic-ai/claude-agent-sdk';
import { db, save, uid, readTranscript, appendTranscript, writeTranscript } from './store.mjs';
import { isTrusted, settingSourcesFor } from './trust.mjs';
import { recordClaude } from './usage.mjs';

const RESULT_LIMIT = 12_000;
const IDLE_MS = Number(process.env.PUENTE_IDLE_MINUTES || 30) * 60_000;

const clip = (s, n) => (s.length > n ? `${s.slice(0, n)}\n${t('… {n} more characters', { n: s.length - n })}` : s);
const oneLine = (s, n = 90) => {
  const flat = String(s ?? '').replace(/\s+/g, ' ').trim();
  return flat.length > n ? flat.slice(0, n - 1) + '…' : flat;
};

/** Short "what is it doing" line for a tool call. */
function describeTool(name, input = {}) {
  const target = input.file_path || input.path || input.command || input.pattern || input.url || input.query || input.description || input.prompt || '';
  const short = typeof target === 'string' ? target.replace(/^.*\/(?=[^/]+\/[^/]+$)/, '') : '';
  return oneLine(`${name} ${short}`.trim(), 80);
}

function resultText(content) {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content
    .map((c) => (c.type === 'text' ? c.text : c.type === 'image' ? t('[image]') : ''))
    .filter(Boolean)
    .join('\n');
}

const EDIT_TOOLS = ['Edit', 'MultiEdit', 'Write', 'NotebookEdit'];
// Puente's own channel tools only talk to Puente: they never wait on a permission card.
// Puente's own tools that only read, or only concern the agent itself, need no card. Starting another agent does.
const OWN_TOOLS = new Set([...CHANNEL_TOOL_NAMES, ...CREW_FREE].map((name) => `mcp__puente__${name}`));

const fmtTokens = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n));

export class Runtime {
  /** @param {object} agent  record from db.agents  @param {object} hub  callbacks into the server */
  constructor(agent, hub) {
    this.agent = agent;
    this.hub = hub;
    this.items = null; // loaded on first use
    this.q = null;
    this.queue = [];
    this.wake = null;
    this.closed = true;
    this.pending = new Map(); // permission requests waiting for the user
    this.running = false;
    this.phase = 'model'; // model | tool | compacting
    this.activity = '';
    this.turnStartedAt = 0;
    this.openText = null; // assistant text item currently streaming
    this.lastTotal = null;
    this.lastTokens = null; // last total_cost_usd reported by the current process
    this.lastModels = null; // each model's totals as the current process last reported them
    this.resumed = false; // the current process continued an earlier session
    this.turnCostStart = 0;
    this.lastActive = Date.now();
    this.bypassAtLaunch = false;
    this.interrupting = false;
    this.declined = false;
    this.turn = null; // what the current turn did, for the project's history
    this.held = new Set(); // files in this agent's hands during the current turn
  }

  // ---- public snapshot -----------------------------------------------------

  status() {
    if (this.pending.size) return 'waiting';
    if (this.running) return this.phase === 'model' ? 'thinking' : 'working';
    if (this.agent.error) return 'blocked';
    if (this.agent.unseen) return 'done';
    return 'idle';
  }

  snapshot() {
    return {
      ...this.agent,
      status: this.status(),
      running: this.running,
      live: !!this.q,
      activity: this.activity,
      turnStartedAt: this.running ? this.turnStartedAt : 0,
      pending: [...this.pending.values()].map((p) => p.req),
    };
  }

  changed() {
    this.agent.updatedAt = Date.now();
    save();
    this.hub.agentChanged(this);
  }

  // ---- transcript ------------------------------------------------------------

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

  updateItem(item, patch, { persist = true } = {}) {
    Object.assign(item, patch);
    if (persist) appendTranscript(this.agent.id, item);
    this.hub.item(this, item);
  }

  findTool(toolUseId) {
    const items = this.loadItems();
    for (let i = items.length - 1; i >= 0; i--) {
      if (items[i].kind === 'tool' && items[i].toolUseId === toolUseId) return items[i];
    }
    return null;
  }

  note(text, tone = 'info') {
    // An error that signing in again fixes carries the button for it.
    return this.addItem({ kind: 'system', text, tone, ...(tone === 'error' && needsClaudeLogin(text) ? { action: 'claude-login' } : {}) });
  }

  // ---- process lifecycle -----------------------------------------------------

  cwd() {
    if (this.agent.cwd) return this.agent.cwd;
    const project = db.projects.find((p) => p.id === this.agent.projectId);
    return project?.path;
  }

  start() {
    if (this.q) return;
    const a = this.agent;
    const cwd = this.cwd();
    if (!cwd) throw new Error(t("This agent's project no longer exists"));
    this.closed = false;
    // Each process has its own queue: one that was just stopped wakes up after the next has started, and must not take its messages.
    const queue = [];
    this.queue = queue;
    const self = this;
    async function* input() {
      while (!self.closed && self.queue === queue) {
        while (queue.length) yield queue.shift();
        await new Promise((r) => (self.wake = r));
      }
    }
    const options = {
      ...claudeLaunch(),
      cwd,
      includePartialMessages: true,
      settingSources: settingSourcesFor(a),
      systemPrompt: { type: 'preset', preset: 'claude_code' },
      permissionMode: a.permissionMode || 'default',
      canUseTool: (name, toolInput, o) => this.askPermission(name, toolInput, o),
      stderr: () => {},
    };
    if (a.permissionMode === 'bypassPermissions') options.allowDangerouslySkipPermissions = true;
    this.bypassAtLaunch = a.permissionMode === 'bypassPermissions';
    this.trustedAtLaunch = isTrusted(a);
    if (a.model && a.model !== 'default') options.model = a.model;
    if (a.effort) options.effort = a.effort;
    if (a.sessionId) options.resume = a.sessionId;
    // Tools Puente adds on top of Claude Code's own: the project's channel, and handing a task to the other engine.
    const extra = this.hub.tools?.(this);
    if (extra) options.mcpServers = { puente: extra };
    // An edit to a file another agent holds is stopped before it happens, in every permission mode.
    // A command that plainly writes to a held path is stopped the same way.
    options.hooks = { PreToolUse: [{ matcher: EDIT_TOOLS.join('|'), hooks: [async (hookInput) => this.guardEdit(hookInput)] }, { matcher: 'Bash', hooks: [async (hookInput) => this.guardBash(hookInput)] }] };

    const q = query({ prompt: input(), options });
    this.q = q;
    this.lastTotal = null;
    this.lastTokens = null;
    this.lastModels = null;
    this.resumed = !!a.sessionId;
    (async () => {
      try {
        for await (const m of q) {
          if (this.q !== q) break;
          try {
            this.onMessage(m);
          } catch (err) {
            console.error(`[${a.id}] message handling failed`, err);
          }
        }
      } catch (err) {
        if (this.q === q && !this.closed) {
          a.error = oneLine(err?.message || String(err), 240);
          this.note(t('The Claude Code process ended with an error: {error}', { error: a.error }), 'error');
        }
      } finally {
        if (this.q === q) this.afterExit();
      }
    })();
  }

  afterExit() {
    this.q = null;
    this.closed = true;
    this.wake?.();
    this.lastTotal = null;
    this.lastTokens = null;
    this.lastModels = null;
    this.finishOpenText();
    this.interrupting = false;
    for (const p of this.pending.values()) p.resolve({ behavior: 'deny', message: 'Session closed' });
    this.pending.clear();
    if (this.running) {
      this.running = false;
      this.activity = '';
      this.settleRunningTools(t('The process closed'));
      this.closeTurn('interrupted');
    }
    this.changed();
  }

  /** Stop the process but keep the session; the next message resumes it. */
  stop() {
    const q = this.q;
    if (!q) return;
    this.afterExit();
    try {
      q.close();
    } catch {
      // already gone
    }
  }

  reapIfIdle(now) {
    if (this.q && !this.running && !this.pending.size && now - this.lastActive > IDLE_MS) this.stop();
  }

  // ---- commands from the UI --------------------------------------------------

  /** `via` says who wrote it when it was not a person in Puente, such as another agent through MCP. */
  /** Answer to Claude Code's question "may this edit go ahead?", as far as other agents are concerned. */
  guardEdit(hookInput) {
    const file = hookInput?.tool_input?.file_path ?? hookInput?.tool_input?.notebook_path;
    let why = null;
    try {
      // An edit that names no file cannot be checked, and what cannot be checked does not go through.
      why = typeof file === 'string' && file ? this.hub.guard?.(this, file) : REASONS.unknown('', 'the tool call names no file');
    } catch (err) {
      console.error(`[${this.agent.id}] edit guard failed`, err);
      why = REASONS.failed(err?.message || String(err));
    }
    return why ? { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: why } } : { continue: true };
  }

  /** Answer to "may this command run?", as far as files held by other agents are concerned. */
  guardBash(hookInput) {
    let why = null;
    try {
      why = this.hub.guardCommand?.(this, hookInput?.tool_input?.command, hookInput?.cwd) || null;
    } catch (err) {
      console.error(`[${this.agent.id}] command guard failed`, err);
      why = REASONS.failed(err?.message || String(err));
    }
    return why ? { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: why } } : { continue: true };
  }

  send(text, images = [], { via, files = [] } = {}) {
    const a = this.agent;
    text = text.trim();
    if (!text && !images.length && !files.length) return;
    const isCompact = text === '/compact' || text.startsWith('/compact ');
    if (isCompact && !a.sessionId) {
      this.note(t('There is no conversation to compact yet'));
      return;
    }
    // The folder was trusted after this process started: a new one picks the conversation up with the folder's configuration on.
    if (this.q && !this.running && !this.pending.size && this.trustedAtLaunch !== isTrusted(a)) this.stop();
    this.start();
    if (!isCompact) {
      this.addItem({ kind: 'user', text, ...(images.length ? { images: images.map((i) => i.name) } : {}), ...(files.length ? { files: files.map(({ name, label, size }) => ({ name, label, size })) } : {}), ...(via ? { via } : {}) });
      if (a.autoTitle !== false && !a.titled) {
        // A placeholder from the first message, until the agent names its own conversation.
        a.title = oneLine(text || files[0]?.label || t('Attached image'), 52);
        a.titled = true;
      }
    }
    // What other agents hold and what is new on the project's channel rides ahead of the message. Slash commands go as typed.
    // A summary may not keep the user's standing instructions: they go again with the next message.
    if (isCompact) this.rulesSeen = undefined;
    const brief = isCompact || text.startsWith('/') ? '' : this.hub.brief?.(this) || '';
    // Files go as where they are on disk, and the short text ones in full: the agent opens the rest with its own tools.
    const said = [brief, text, isCompact ? '' : filesNote(files)].filter(Boolean).join('\n\n');
    const content = images.length
      ? [...images.map((i) => ({ type: 'image', source: { type: 'base64', media_type: i.mediaType, data: i.data } })), ...(said ? [{ type: 'text', text: said }] : [])]
      : said;
    this.queue.push({ type: 'user', message: { role: 'user', content }, parent_tool_use_id: null });
    this.wake?.();
    a.error = null;
    a.unseen = false;
    a.activeAt = Date.now();
    if (!isCompact) a.summary = '';
    if (!isCompact && !this.turn) this.turn = { prompt: oneLine(text || files[0]?.label || t('Attached image'), 400), files: new Set(), commands: 0, commits: [], startedAt: Date.now(), costStart: a.costUsd || 0 };
    if (!this.running) {
      this.running = true;
      this.turnStartedAt = Date.now();
      this.turnCostStart = a.costUsd || 0;
    }
    this.phase = isCompact ? 'compacting' : 'model';
    this.activity = isCompact ? t('Compacting the context') : '';
    this.lastActive = Date.now();
    this.changed();
  }

  async interrupt() {
    if (!this.q || !this.running || this.interrupting) return;
    const q = this.q;
    this.interrupting = true;
    this.activity = t('Interrupting');
    this.hub.agentChanged(this);
    try {
      await q.interrupt();
    } catch {
      // the turn may have ended on its own
    }
    // The turn's closing result normally confirms the stop; don't wait forever for it.
    setTimeout(() => {
      if (this.interrupting && this.q === q) this.endInterrupted();
    }, 4000);
  }

  endInterrupted(text = t('Interrupted')) {
    this.interrupting = false;
    this.declined = false;
    this.finishOpenText();
    this.settleRunningTools(t('Interrupted'));
    this.running = false;
    this.phase = 'model';
    this.activity = '';
    this.agent.unseen = false;
    this.agent.error = null;
    this.note(text);
    this.closeTurn('interrupted');
    this.changed();
    this.refreshContext();
  }

  /** Remember what a tool call touched, for the project's history. */
  trackTool(name, input = {}) {
    const turn = this.turn;
    if (!turn) return;
    if (name === 'Bash') {
      turn.commands++;
      if (/\bgit\b[^|;&]*\bcommit\b/.test(String(input.command || ''))) turn.committed = true;
    }
  }

  /** A file the turn really changed: the edit went through and it is not Claude's own plan file. */
  trackFile(name, input = {}) {
    const turn = this.turn;
    if (!turn || !EDIT_TOOLS.includes(name) || typeof input.file_path !== 'string') return;
    if (/[\\/]\.claude[\\/]plans[\\/]/.test(input.file_path)) return;
    const root = this.cwd() || '';
    const rel = input.file_path.startsWith(root) ? input.file_path.slice(root.length).replace(/^[\\/]/, '') : input.file_path;
    if (turn.files.size < 60) turn.files.add(rel);
  }

  /** Hand the finished turn to the project's history. */
  closeTurn(outcome) {
    this.held.clear();
    const turn = this.turn;
    this.turn = null;
    if (!turn) return;
    const a = this.agent;
    this.hub.logTurn(this, {
      ts: Date.now(),
      agentId: a.id,
      agentTitle: a.title,
      sessionId: a.sessionId,
      branch: a.worktree?.branch || '',
      prompt: turn.prompt,
      summary: outcome === 'ok' ? a.summary || '' : '',
      outcome,
      files: [...turn.files],
      commands: turn.commands,
      commits: turn.commits,
      committed: !!turn.committed,
      cwd: this.cwd(),
      durationMs: Date.now() - turn.startedAt,
      costUsd: Math.max(0, (a.costUsd || 0) - turn.costStart),
    });
  }

  /** Tool calls that never got a result, because the turn was cut short. */
  settleRunningTools(why) {
    for (const item of this.loadItems()) {
      if (item.kind === 'tool' && item.status === 'running') this.updateItem(item, { status: 'denied', result: why });
    }
  }

  async setModel(model) {
    const a = this.agent;
    a.model = model;
    if (this.q) {
      try {
        await this.q.setModel(model === 'default' ? undefined : model);
      } catch (err) {
        this.note(t('Could not change the model: {error}', { error: oneLine(err.message) }), 'error');
      }
    }
    this.changed();
  }

  async setEffort(effort) {
    const a = this.agent;
    a.effort = effort || null;
    if (this.q) {
      try {
        await this.q.applyFlagSettings({ effortLevel: effort || null });
      } catch (err) {
        this.note(t('Could not change the effort: {error}', { error: oneLine(err.message) }), 'error');
      }
    }
    this.changed();
  }

  async setMode(mode) {
    const a = this.agent;
    if (mode === 'bypassPermissions' && this.q && !this.bypassAtLaunch) {
      // Bypass has to be granted when the process starts.
      if (this.running) {
        this.hub.error(t('Interrupt the agent before turning on bypass permissions mode'));
        return;
      }
      a.permissionMode = mode;
      this.stop();
      this.changed();
      return;
    }
    a.permissionMode = mode;
    if (this.q) {
      try {
        await this.q.setPermissionMode(mode);
      } catch (err) {
        this.note(t('Could not change the mode: {error}', { error: oneLine(err.message) }), 'error');
      }
    }
    this.changed();
  }

  seen() {
    if (this.agent.unseen) {
      this.agent.unseen = false;
      this.changed();
    }
  }

  // ---- permissions -----------------------------------------------------------

  askPermission(toolName, input, o) {
    if (OWN_TOOLS.has(toolName) || this.hub.free?.(this, toolName)) return Promise.resolve({ behavior: 'allow', updatedInput: input });
    return new Promise((resolve) => {
      const id = uid();
      const req = {
        id,
        toolName,
        input,
        title: o.title || '',
        description: o.description || '',
        reason: o.decisionReason || '',
        blockedPath: o.blockedPath || '',
        canAlways: !!o.suggestions?.length && !o.suppressAlwaysAllowRule,
        alwaysLabel: alwaysLabel(o.suggestions),
        ts: Date.now(),
      };
      this.pending.set(id, { req, resolve, suggestions: o.suggestions, input, toolUseId: o.toolUseID });
      // The plan put in front of the user comes from Claude's plan file; the tool
      // call itself can carry an older draft or none, so keep the one they saw.
      if (toolName === 'ExitPlanMode' && typeof input?.plan === 'string') {
        const tool = o.toolUseID ? this.findTool(o.toolUseID) : null;
        if (tool) this.updateItem(tool, { input: { ...tool.input, plan: input.plan } });
      }
      o.signal?.addEventListener('abort', () => {
        if (this.pending.delete(id)) {
          resolve({ behavior: 'deny', message: 'Cancelled' });
          this.changed();
        }
      });
      this.changed();
      this.hub.attention(this, 'waiting');
    });
  }

  resolvePermission(id, decision, payload = {}) {
    const p = this.pending.get(id);
    if (!p) return;
    this.pending.delete(id);
    if (decision === 'deny') {
      const extra = payload.message?.trim();
      p.resolve({
        behavior: 'deny',
        message: extra
          ? `The user declined this action and said: ${extra}`
          : "The user doesn't want to proceed with this action. Stop and wait for them to tell you how to continue.",
        interrupt: !extra,
      });
      // Declining without a note stops the turn; its closing result is not an error.
      if (!extra) this.declined = true;
    } else {
      const result = { behavior: 'allow', updatedInput: payload.updatedInput ?? p.input };
      const answers = payload.updatedInput?.answers;
      const tool = answers && p.toolUseId ? this.findTool(p.toolUseId) : null;
      if (tool) this.updateItem(tool, { answers });
      if (decision === 'always' && p.suggestions?.length) result.updatedPermissions = p.suggestions;
      p.resolve(result);
    }
    this.lastActive = Date.now();
    this.changed();
  }

  // ---- SDK message stream ----------------------------------------------------

  markRunning() {
    if (!this.running) {
      this.running = true;
      this.turnStartedAt = Date.now();
      this.turnCostStart = this.agent.costUsd || 0;
    }
  }

  finishOpenText() {
    if (!this.openText) return;
    const item = this.openText;
    this.openText = null;
    if (!item.text.trim()) {
      const items = this.loadItems();
      const i = items.indexOf(item);
      if (i >= 0) items.splice(i, 1);
      this.hub.itemRemoved(this, item.id);
      return;
    }
    delete item.streaming;
    this.updateItem(item, {});
  }

  onMessage(m) {
    const a = this.agent;
    this.lastActive = Date.now();
    switch (m.type) {
      case 'system':
        return this.onSystem(m);
      case 'stream_event':
        return this.onStream(m);
      case 'assistant':
        return this.onAssistant(m);
      case 'user':
        return this.onUser(m);
      case 'result':
        return this.onResult(m);
      case 'rate_limit_event':
        return this.hub.rateLimit(m.rate_limit_info);
      case 'tool_progress':
        if (!m.parent_tool_use_id && m.tool_name) {
          this.activity = `${m.tool_name} · ${Math.round(m.elapsed_time_seconds || 0)} s`;
          this.hub.agentChanged(this);
        }
        return;
      default:
        return;
    }
  }

  onSystem(m) {
    const a = this.agent;
    switch (m.subtype) {
      case 'init':
        a.sessionId = m.session_id;
        a.resolvedModel = m.model;
        if (m.permissionMode) a.permissionMode = m.permissionMode;
        this.hub.learnModels(this.q);
        this.changed();
        return;
      case 'status':
        if (m.permissionMode) a.permissionMode = m.permissionMode;
        if (m.status === 'compacting') {
          this.markRunning();
          this.phase = 'compacting';
          this.activity = t('Compacting the context');
        } else if (m.status === 'requesting') {
          this.markRunning();
          this.phase = 'model';
        }
        if (m.compact_result === 'failed') this.note(m.compact_error ? t('Could not compact: {error}', { error: oneLine(m.compact_error) }) : t('Could not compact: unknown error'), 'error');
        this.changed();
        return;
      case 'task_summary':
        if (m.detail) {
          this.activity = oneLine(m.detail, 100);
          this.hub.agentChanged(this);
        }
        return;
      case 'post_turn_summary':
        a.summary = oneLine(m.status_detail || '', 160);
        this.changed();
        return;
      case 'compact_boundary': {
        const meta = m.compact_metadata || {};
        const before = fmtTokens(meta.pre_tokens || 0);
        this.note(meta.post_tokens != null ? t('Context compacted · {before} → {after} tokens', { before, after: fmtTokens(meta.post_tokens) }) : t('Context compacted · {before} tokens', { before }));
        return;
      }
      case 'api_retry':
        this.activity = t('Retrying the request ({attempt})', { attempt: m.attempt ?? '…' });
        this.hub.agentChanged(this);
        return;
      default:
        return;
    }
  }

  onStream(m) {
    if (m.parent_tool_use_id) return;
    const e = m.event;
    if (e.type === 'message_start') {
      this.markRunning();
      if (this.phase !== 'model') {
        this.phase = 'model';
        this.hub.agentChanged(this);
      }
    } else if (e.type === 'content_block_start' && e.content_block?.type === 'text') {
      this.finishOpenText();
      this.openText = this.addItem({ kind: 'assistant', text: '', streaming: true }, { persist: false });
    } else if (e.type === 'content_block_delta' && e.delta?.type === 'text_delta' && this.openText) {
      this.openText.text += e.delta.text;
      this.hub.delta(this, this.openText.id, e.delta.text);
    }
  }

  onAssistant(m) {
    const a = this.agent;
    const blocks = m.message?.content || [];
    if (m.parent_tool_use_id) {
      // Work done by a subagent: fold it into the tool call that spawned it.
      const parent = this.findTool(m.parent_tool_use_id);
      if (!parent) return;
      const lines = blocks.filter((b) => b.type === 'tool_use').map((b) => describeTool(b.name, b.input));
      if (!lines.length) return;
      const children = [...(parent.children || []), ...lines].slice(-40);
      this.updateItem(parent, { children, childCount: (parent.childCount || 0) + lines.length }, { persist: false });
      return;
    }
    this.markRunning();
    for (const b of blocks) {
      if (b.type === 'text') {
        if (this.openText) {
          this.openText.text = b.text;
          this.finishOpenText();
        } else if (b.text.trim()) {
          this.addItem({ kind: 'assistant', text: b.text });
        }
      } else if (b.type === 'thinking') {
        if (b.thinking?.trim()) this.addItem({ kind: 'thinking', text: b.thinking });
      } else if (b.type === 'tool_use') {
        this.finishOpenText();
        this.addItem({ kind: 'tool', toolUseId: b.id, name: b.name, input: b.input, status: 'running' });
        this.trackTool(b.name, b.input);
        this.phase = 'tool';
        this.activity = describeTool(b.name, b.input);
      }
    }
    const u = m.message?.usage;
    if (u && a.context) {
      // Live estimate between the exact readings taken at the end of each turn.
      const used = (u.input_tokens || 0) + (u.cache_creation_input_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.output_tokens || 0);
      if (used > 0) {
        a.context = { ...a.context, used, pct: Math.round((used / a.context.max) * 100) };
      }
    }
    if (m.error) {
      a.error = m.error;
      this.note(t('Model error: {error}', { error: m.error }), 'error');
    }
    this.hub.agentChanged(this);
  }

  onUser(m) {
    const content = m.message?.content;
    if (typeof content === 'string') {
      const out = content.match(/<local-command-stdout>([\s\S]*?)<\/local-command-stdout>/);
      if (out && !m.parent_tool_use_id) {
        const text = oneLine(out[1].replace(/\[if \[[\s\S]*?fi\]/g, '').trim(), 200);
        const model = text.match(/^Set model to `?(.+?)`?$/);
        if (model) this.note(t('Model changed to {model}', { model: model[1] }));
        else if (text && !/^Compacted/.test(text)) this.note(text);
      }
      return;
    }
    if (!Array.isArray(content)) return;
    for (const c of content) {
      if (c.type !== 'tool_result') continue;
      const tool = this.findTool(c.tool_use_id);
      if (!tool) continue;
      const text = resultText(c.content);
      const denied = c.is_error && /doesn't want to proceed|declined this action/i.test(text);
      if (this.turn && tool.name === 'Bash' && !c.is_error && /git\s+commit/.test(String(tool.input?.command || ''))) {
        const hash = text.match(/\[[^\]\s]+(?: \([^)]*\))? ([0-9a-f]{7,12})\]/);
        if (hash && !this.turn.commits.includes(hash[1])) this.turn.commits.push(hash[1]);
      }
      if (!c.is_error) this.trackFile(tool.name, tool.input);
      this.updateItem(tool, {
        status: denied ? 'denied' : c.is_error ? 'error' : 'ok',
        result: clip(text, RESULT_LIMIT),
        endedAt: Date.now(),
      });
    }
    if (!m.parent_tool_use_id) {
      this.phase = 'model';
      this.hub.agentChanged(this);
    }
  }

  onResult(m) {
    const a = this.agent;
    this.finishOpenText();
    const had = { usd: a.costUsd || 0, tokens: a.tokens || 0 };
    // A session brought in from the terminal has never been measured: its per-model totals are all new here.
    const unmeasured = this.lastTotal == null && this.resumed && a.sdkTotal == null;
    if (typeof m.total_cost_usd === 'number') this.addCost(m.total_cost_usd);
    this.addTokens(m.modelUsage);
    this.addUsage(m.modelUsage, { usd: (a.costUsd || 0) - had.usd, tokens: (a.tokens || 0) - had.tokens }, unmeasured);
    if (this.interrupting) return this.endInterrupted();
    if (this.declined && (m.subtype !== 'success' || m.is_error)) return this.endInterrupted(t('Stopped because you denied the action'));
    this.declined = false;
    const wasCompact = this.phase === 'compacting';
    const failed = m.subtype !== 'success' || m.is_error;
    if (failed) {
      const why = m.subtype === 'error_max_turns' ? t('Reached the maximum number of turns') : oneLine(m.result || (m.errors || []).join(' ') || m.subtype, 240);
      a.error = why;
      this.note(why, 'error');
    }
    if (this.running && !wasCompact) {
      this.addItem({
        kind: 'result',
        durationMs: Date.now() - this.turnStartedAt,
        costUsd: Math.max(0, (a.costUsd || 0) - this.turnCostStart),
        turns: m.num_turns || 0,
      });
      a.unseen = true;
      this.closeTurn(failed ? 'error' : 'ok');
    }
    this.running = false;
    this.phase = 'model';
    this.activity = '';
    a.turns = (a.turns || 0) + 1;
    this.changed();
    this.refreshContext();
    this.hub.turnEnded(this, failed);
  }

  /**
   * The SDK reports a running total, not what each turn cost, and a resumed
   * session starts from the total its transcript saved. Only the difference
   * from the last reading is new spend; adding the totals counts turns twice.
   */
  addCost(total) {
    const a = this.agent;
    const before = this.lastTotal ?? (this.resumed ? a.sdkTotal : 0);
    this.lastTotal = total;
    a.sdkTotal = total;
    if (before == null) {
      // A session Puente never measured this way (brought in from the terminal,
      // or from before this accounting): its own total is the best figure.
      a.costUsd = total;
      return;
    }
    // A total below the last reading means the count restarted, as after /clear.
    a.costUsd = (a.costUsd || 0) + (total >= before ? total - before : total);
  }

  /** Tokens follow the same running total as the cost, so only the difference since the last reading is new. */
  addTokens(modelUsage) {
    if (!modelUsage) return;
    const a = this.agent;
    const total = Object.values(modelUsage).reduce((n, u) => n + (u.inputTokens || 0) + (u.outputTokens || 0) + (u.cacheReadInputTokens || 0) + (u.cacheCreationInputTokens || 0), 0);
    const before = this.lastTokens ?? (this.resumed ? a.sdkTokens : 0);
    this.lastTokens = total;
    a.sdkTokens = total;
    // A session whose tokens were never counted: its own total is the best figure.
    if (before == null) a.tokens = total;
    else a.tokens = (a.tokens || 0) + (total >= before ? total - before : total);
  }

  /** The same reading, per model and dated, for the usage board. */
  addUsage(modelUsage, grew, unmeasured) {
    if (!modelUsage) return;
    const a = this.agent;
    const before = this.lastModels ?? (this.resumed && !unmeasured ? a.sdkModels ?? null : {});
    this.lastModels = a.sdkModels = recordClaude(a, before, modelUsage, grew, a.resolvedModel);
  }

  async refreshContext() {
    if (!this.q) return;
    try {
      const c = await this.q.getContextUsage({ detail: 'summary' });
      this.agent.context = {
        used: c.totalTokens ?? c.total_tokens ?? 0,
        max: c.maxTokens ?? c.rawMaxTokens ?? c.raw_max_tokens ?? 200_000,
        pct: c.percentage ?? 0,
        parts: (c.categories || [])
          .filter((x) => x.tokens > 0 && x.kind !== 'free' && !/free space/i.test(x.name))
          .map((x) => ({ name: x.name, tokens: x.tokens })),
      };
      this.changed();
    } catch {
      // the process may have closed in the meantime
    }
  }
}

function alwaysLabel(suggestions) {
  const rule = suggestions?.find((s) => s.type === 'addRules')?.rules?.[0];
  if (!rule) return '';
  return rule.ruleContent ? `${rule.toolName}(${rule.ruleContent})` : rule.toolName;
}

// ---- existing Claude Code sessions -----------------------------------------

export async function sessionsFor(dir) {
  const list = await listSessions({ dir, limit: 40 });
  return list.map((s) => ({
    sessionId: s.sessionId,
    title: oneLine(s.customTitle || s.summary || s.firstPrompt || t('Untitled'), 90),
    lastModified: s.lastModified,
    branch: s.gitBranch || '',
  }));
}

/** Build transcript items from a session that was started somewhere else, like the terminal. */
export async function importSession(agentId, sessionId, dir) {
  const messages = await getSessionMessages(sessionId, { dir });
  const items = [];
  const tools = new Map();
  for (const m of messages) {
    if (m.parent_tool_use_id) continue;
    const content = m.message?.content;
    if (m.type === 'assistant' && Array.isArray(content)) {
      for (const b of content) {
        if (b.type === 'text' && b.text.trim()) items.push({ id: uid(), ts: 0, kind: 'assistant', text: b.text });
        else if (b.type === 'tool_use') {
          const item = { id: uid(), ts: 0, kind: 'tool', toolUseId: b.id, name: b.name, input: b.input, status: 'ok' };
          tools.set(b.id, item);
          items.push(item);
        }
      }
    } else if (m.type === 'user') {
      if (typeof content === 'string') {
        if (!/^\s*</.test(content) && !content.startsWith('This session is being continued')) items.push({ id: uid(), ts: 0, kind: 'user', text: content });
      } else if (Array.isArray(content)) {
        for (const c of content) {
          if (c.type === 'tool_result') {
            const tool = tools.get(c.tool_use_id);
            if (tool) {
              tool.status = c.is_error ? 'error' : 'ok';
              tool.result = clip(resultText(c.content), RESULT_LIMIT);
            }
          } else if (c.type === 'text' && c.text.trim() && !/^\s*</.test(c.text)) {
            items.push({ id: uid(), ts: 0, kind: 'user', text: c.text });
          }
        }
      }
    }
  }
  items.push({ id: uid(), ts: Date.now(), kind: 'system', tone: 'info', text: t('Session resumed from Claude Code') });
  writeTranscript(agentId, items);
  return items;
}
