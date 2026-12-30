// Puente server: serves the console, keeps the agents running and talks to
// every open browser over one WebSocket.
import http from 'node:http';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { db, save, flush, uid, HOME, deleteTranscript, storeNotices, onStoreNotice } from './store.mjs';
import { randomAvatar, upgradeAvatars } from './avatars.mjs';
import { Runtime, sessionsFor, importSession } from './agents.mjs';
import { CodexRuntime, codexStatus, CODEX_MODES, CODEX_DEFAULT_MODE } from './codex.mjs';
import { AntigravityRuntime, agyStatus, onAgyChange, AGY_MODES, AGY_DEFAULT_MODE } from './antigravity.mjs';
import { toolsFor, handleBridge, handleGuard, BRIDGE_TOKEN } from './bridge.mjs';
import { CREW_LIMITS } from './crew.mjs';
import { LEGACY_USD_PER_TOKEN, LEGACY_GEMINI_USD_PER_TOKEN } from './prices.mjs';
import { onChannelChange, channelView, channelViews, briefFor, claimsOf, postToChannel, release, forgetAgent, deleteChannel, noteCollision, noteBlocked, covers } from './channel.mjs';
import { checkCommand, checkEdit, locate, REASONS } from './guard.mjs';
import { createAccess, startupRefusal } from './access.mjs';
import { keepTrusted } from './trust.mjs';
import { remoteStatus, setRemote, tailnetHosts, tailnetIdentity, frameAncestors, changes, recentFolders, openOnHost, saveImages, saveFiles, uploadPath } from './extras.mjs';
import { findFolders, reposByRemote } from './find.mjs';
import { githubRepos, cloneRepo } from './github.mjs';
import { rulesOf, saveRules, rulesKey, standingNote, listMemory, readMemory, writeMemory, deleteMemory } from './memory.mjs';
import { listSkills, readSkill, writeSkill, connectSkill, createSkill, removeSkill, installSkills } from './skills.mjs';
import { logTurn, readHistory, deleteHistory, REPO_LOG } from './history.mjs';
import { readUsage } from './usage.mjs';
import { forgetSubscriptionStatus, subscriptionStatus } from './subscriptions.mjs';
import { claudeLogin } from './claude-login.mjs';
import { pushKey, subscribe, unsubscribe, notify, deviceCount, pushLog } from './push.mjs';
import { machineStatus, topProcesses, power } from './machine.mjs';
import { updateStatus, startUpdate } from './update.mjs';
import { terminalSupport, listTerminals, openTerminal, attachTerminal, detachTerminal, writeTerminal, resizeTerminal, killTerminal, killAllTerminals } from './terminal.mjs';
import { listFiles, listError, sendFile, receiveFile, makeFolder } from './files.mjs';
import { screenStatus, savePassword, savedPassword, bridge } from './screen.mjs';
import { handleMcp, mcpConfig, mcpEnable, mcpRotate, mcpActivity } from './mcp.mjs';
import { handleGlasses, glassesTools, GLASSES_FREE, GLASSES_PATH, GLASSES_MODELS, GLASSES_NOTE } from './glasses.mjs';
import { startMicroFor } from './micro/start.mjs';
import { t, setLang } from './i18n.mjs';
import { hermesStatus, hermesGatewayText, hermesGateway, hermesLogs, hermesChat, hermesReset, hermesSay, grokStatus, grokConfig, grokOpen } from './external.mjs';

const PORT = Number(process.env.PUENTE_PORT || process.env.PORT || 4517);
const HOST = process.env.PUENTE_HOST || '127.0.0.1';
const TOKEN = process.env.PUENTE_TOKEN || '';
const EMBEDDED = !!process.env.PUENTE_EMBEDDED;
const DIST = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist');

// Agents saved before the plush avatars get one now, and keep it.
if (upgradeAvatars(db.agents)) save();
if (keepTrusted(db.projects)) save();

// ---- access control --------------------------------------------------------
// The console can run commands on this machine, so it only answers to names
// that are this machine's own and takes orders only from a page it served.
// The rules are in access.mjs.

const machine = os.hostname().toLowerCase();
const access = createAccess({
  hostname: machine,
  bindHost: HOST,
  extraHosts: (process.env.PUENTE_ALLOWED_HOSTS || '').split(','),
  // Set by scripts/dev.mjs: the page then comes from Vite's own port.
  devOrigin: process.env.PUENTE_DEV_ORIGIN || '',
  identity: tailnetIdentity,
  ...(process.env.PUENTE_TAILNET_RETRY_MS !== undefined ? { retryMs: Number(process.env.PUENTE_TAILNET_RETRY_MS) } : {}),
});
const hostAllowed = (hostHeader) => access.hostAllowed(hostHeader);

/** Compared by digest, so neither the length nor the first wrong character shows in the time it takes. */
function sameToken(given) {
  const a = crypto.createHash('sha256').update(String(given)).digest();
  const b = crypto.createHash('sha256').update(TOKEN).digest();
  return crypto.timingSafeEqual(a, b);
}

function tokenOk(req) {
  if (!TOKEN) return true;
  const cookie = (req.headers.cookie || '').split(';').map((c) => c.trim()).find((c) => c.startsWith('puente_token='));
  let given = '';
  try { given = cookie ? decodeURIComponent(cookie.slice('puente_token='.length)) : ''; } catch { /* a malformed cookie is a wrong one */ }
  return sameToken(given);
}

// Tokens Codex and Antigravity used before prices were kept get an estimate once, so each plan's figure does not start from zero.
for (const a of db.agents) {
  if (a.engine === 'codex' && a.tokens && a.tokensUsd === undefined) a.tokensUsd = a.tokens * LEGACY_USD_PER_TOKEN;
  if (a.engine === 'antigravity' && a.tokens && a.tokensUsd === undefined) a.tokensUsd = a.tokens * LEGACY_GEMINI_USD_PER_TOKEN;
  if (a.codexTokens && a.codexUsd === undefined) a.codexUsd = a.codexTokens * LEGACY_USD_PER_TOKEN;
}

// ---- runtimes and broadcasting --------------------------------------------

const runtimes = new Map();
const clients = new Set();
/** The AI Micro, once it is set up further down (docs/micro.md). */
let micro = { changed() {}, stop() {}, status: () => ({ enabled: false, slots: [] }) };
let limits = null;
let learnedModels = false;

function runtime(agentId) {
  let rt = runtimes.get(agentId);
  if (!rt) {
    const agent = db.agents.find((a) => a.id === agentId);
    if (!agent) return null;
    // Three kinds of agent, one surface: Claude Code by default, Codex or Antigravity when the agent was created as one.
    rt = agent.engine === 'codex' ? new CodexRuntime(agent, hub) : agent.engine === 'antigravity' ? new AntigravityRuntime(agent, hub) : new Runtime(agent, hub);
    runtimes.set(agentId, rt);
  }
  return rt;
}

const send = (ws, msg) => ws.readyState === 1 && ws.send(JSON.stringify(msg));
const broadcast = (msg) => {
  const text = JSON.stringify(msg);
  for (const ws of clients) if (ws.readyState === 1) ws.send(text);
};
const toSubscribers = (agentId, msg) => {
  const text = JSON.stringify(msg);
  for (const ws of clients) if (ws.readyState === 1 && ws.sub === agentId) ws.send(text);
};

const publicAgents = () => db.agents.map((a) => runtime(a.id).snapshot());
const meta = () => ({
  workspaces: db.workspaces,
  projects: db.projects,
  agents: publicAgents(),
  models: db.models,
  commands: db.commands || null,
  limits,
  host: { name: machine, home: os.homedir(), platform: process.platform, sep: path.sep },
  engines: { codex: codexStatus(), antigravity: agyStatus() },
  micro: micro.status(),
});
// A file of the saved state that was damaged: every open window is told, as it happens.
onStoreNotice(() => broadcast({ t: 'notices', notices: storeNotices() }));
const broadcastMeta = () => {
  broadcast({ t: 'meta', ...meta() });
  microChanged();
};
// What the Antigravity account offers arrives a moment after it is first asked for.
onAgyChange(() => broadcastMeta());
onChannelChange((projectId) => broadcast({ t: 'channel', projectId, channel: channelView(projectId) }));

// ---- notifications to devices where Puente is closed ---------------------------

const oneLine = (s, n) => {
  const line = String(s ?? '').replace(/[`*_#>]/g, '').replace(/\s+/g, ' ').trim();
  return line.length > n ? line.slice(0, n - 1) + '…' : line;
};

/** What a pending request is asking for, in a line. */
function describeRequest(req) {
  if (!req) return '';
  const input = req.input || {};
  if (req.toolName === 'AskUserQuestion') return input.questions?.[0]?.question || t('Has a question');
  if (req.toolName === 'ExitPlanMode') return t('Finished the plan and is waiting for your approval');
  if (req.toolName === 'mcp__puente__spawn_agent') return t('Wants to start another agent: {what}', { what: input.title || input.task || '' });
  if (req.toolName === 'Bash') return t('Wants to run: {command}', { command: input.command || '' });
  if (typeof input.file_path === 'string') return t('Wants to edit {file}', { file: path.basename(input.file_path) });
  return t('Wants to use {tool}', { tool: req.toolName.replace(/^mcp__/, '').replace(/__/g, ' · ') });
}

const pushedAt = new Map();

function alertDevices(rt, kind) {
  if (!deviceCount()) return;
  // Several requests in a burst are one interruption, not several.
  const key = rt.agent.id + kind;
  if (Date.now() - (pushedAt.get(key) || 0) < 3000) return;
  pushedAt.set(key, Date.now());
  const project = db.projects.find((p) => p.id === rt.agent.projectId);
  const where = project?.name || 'Puente';
  let title;
  let body;
  if (kind === 'waiting') {
    title = t('Needs you: {where}', { where });
    body = describeRequest([...rt.pending.values()].at(-1)?.req);
  } else if (kind === 'blocked') {
    title = t('Stopped: {where}', { where });
    body = rt.agent.error;
  } else {
    title = t('Finished: {where}', { where });
    body = [...rt.loadItems()].reverse().find((i) => i.kind === 'assistant')?.text;
  }
  // A device that is showing Puente right now already sees it happen.
  const watching = new Set([...clients].filter((ws) => ws.readyState === 1 && ws.visible && ws.pushEndpoint).map((ws) => ws.pushEndpoint));
  notify({ title, body: oneLine(body, 180) || oneLine(rt.agent.title, 180), tag: rt.agent.id, url: `/?agent=${rt.agent.id}` }, watching);
}

const hub = {
  // What Puente adds to an agent's tools: the project's channel, and a way to ask the other engine.
  tools: (rt) => toolsFor(rt, rt.agent.via === 'glasses' ? glassesTools(rt, mcpSurface) : []),
  // The agent of the glasses reaches the other agents without a permission card: nobody could answer one from the glasses.
  free: (rt, toolName) => rt.agent.via === 'glasses' && GLASSES_FREE.has(toolName),
  /**
   * The other agents of this agent's project that are in play: working now,
   * given something to do in the last hour, or holding a claim. An agent left
   * from last week is not company.
   */
  peers(rt) {
    const held = new Set(claimsOf(rt.agent.projectId).map((k) => k.agentId));
    return db.agents
      .filter((a) => a.projectId === rt.agent.projectId && a.id !== rt.agent.id && !a.archived && (runtimes.get(a.id)?.running || Date.now() - (a.activeAt || 0) < 3_600_000 || held.has(a.id)))
      .map((a) => ({ id: a.id, title: a.title, running: !!runtimes.get(a.id)?.running }));
  },
  brief(rt) {
    const a = rt.agent;
    // Until the agent has named its conversation, each message reminds it to.
    // Antigravity names its conversations on its own, and has no set_title tool to do it with.
    const naming = a.titleLocked || a.selfTitled || a.engine === 'antigravity' ? '' : '<puente-note>This note comes from Puente, not from the user. Name this conversation with the set_title tool as soon as you understand the task: 3 to 6 words, in the language the user writes in.</puente-note>';
    // The user's standing instructions go once, and again when they change.
    const rules = standingNote(rulesKey(db.projects.find((p) => p.id === a.projectId)), rt.rulesSeen);
    rt.rulesSeen = rules.mark;
    return [a.via === 'glasses' ? t(GLASSES_NOTE) : '', rules.note, naming, handoffNote(rt), briefFor(a.projectId, a, hub.peers(rt), a.engine !== 'antigravity' || !!rt.channelTools)].filter(Boolean).join('\n\n');
  },
  crew: {
    setTitle(rt, title) {
      const a = rt.agent;
      const name = oneLine(title, 60);
      if (!name) throw new Error('Give a title of 3 to 6 words.');
      if (a.titleLocked) return 'The user chose the name of this conversation, so it stays as it is. Do not call set_title again.';
      Object.assign(a, { title: name, titled: true, selfTitled: true });
      rt.changed();
      return `This conversation is now called "${name}".`;
    },
    /** The agents this one started that still exist. */
    children: (rt) => db.agents.filter((a) => a.parentId === rt.agent.id && !a.archived),
    spawn(rt, { task, title, engine }) {
      const parent = rt.agent;
      const project = db.projects.find((p) => p.id === parent.projectId);
      if (!project) throw new Error('This project no longer exists.');
      task = String(task || '').trim();
      if (!task) throw new Error('Say what the new agent should do in "task".');
      if (task.length > CREW_LIMITS.taskChars) throw new Error(`"task" is too long (limit ${CREW_LIMITS.taskChars} characters).`);
      if (task.startsWith('/')) throw new Error('A task cannot start with "/": slash commands are run by the user in Puente.');
      if (engine !== undefined && engine !== 'claude' && engine !== 'codex') throw new Error('"engine" is "claude" or "codex".');
      // One level only: a helper that could start helpers is how this runs away.
      if (parent.parentId) throw new Error('You were started by another agent, and a helper cannot start helpers. Do the work yourself, or tell the agent that started you what else is needed.');
      const mine = db.agents.filter((a) => a.parentId === parent.id);
      if (mine.length >= CREW_LIMITS.inTotal) throw new Error(`You already started ${mine.length} agents in this conversation, which is the limit. Do the rest yourself or ask the user.`);
      const busy = (a) => !a.archived && (runtimes.get(a.id)?.running || runtimes.get(a.id)?.pending.size);
      if (mine.filter(busy).length >= CREW_LIMITS.atOnce) throw new Error(`${CREW_LIMITS.atOnce} of your agents are still working or waiting for the user, which is the limit at once. Use agents_wait first.`);
      if (db.agents.filter((a) => a.projectId === project.id && busy(a)).length >= CREW_LIMITS.perProject) throw new Error(`${CREW_LIMITS.perProject} agents are already working in this project, which is the limit. Wait for some to finish.`);
      const codex = engine === 'codex';
      if (codex) {
        if (!codexStatus().available) throw new Error('Codex is not installed or not signed in on this machine. Use engine "claude".');
        // A Codex agent acts without asking, so starting one needs a person to have seen this request on a permission card.
        const asked = parent.engine !== 'codex' && ['default', 'acceptEdits', 'plan'].includes(parent.permissionMode || 'default');
        if (!asked) throw new Error('A Codex helper edits without asking, so it can only be started when the user approves the request on a card, and your permission mode shows none. Use engine "claude", which asks the user before acting.');
      }
      // Never inherited: Claude Code asks before acting, and Codex stays inside the project folder.
      const kind = codex ? { engine: 'codex', model: 'default', effort: null, permissionMode: CODEX_DEFAULT_MODE } : { permissionMode: 'default' };
      const agent = newAgent(project, { ...kind, parentId: parent.id, title: oneLine(title, 60) || oneLine(task, 52), titled: true, selfTitled: true, ...(parent.cwd ? { cwd: parent.cwd } : {}) });
      broadcastMeta();
      runtime(agent.id).send(task, [], { via: `agent:${parent.title}` });
      return JSON.stringify({ agent_id: agent.id, engine: codex ? 'codex' : 'claude', status: 'thinking', note: codex ? 'Started with Codex. It edits and runs commands on its own inside the project folder. Collect its result with agents_wait.' : 'Started. It asks the user for permission in Puente before editing files or running commands. Collect its result with agents_wait.' }, null, 1);
    },
    child(rt, agentId) {
      const a = db.agents.find((x) => x.id === agentId && x.parentId === rt.agent.id && !x.archived);
      if (!a) throw new Error(`"${agentId}" is not an agent you started. You can only reach the ones spawn_agent returned.`);
      return runtime(a.id);
    },
    message(rt, agentId, message) {
      const child = hub.crew.child(rt, String(agentId || ''));
      message = String(message || '').trim();
      if (!message) throw new Error('Missing "message".');
      if (message.length > CREW_LIMITS.taskChars) throw new Error(`"message" is too long (limit ${CREW_LIMITS.taskChars} characters).`);
      if (message.startsWith('/')) throw new Error('A message cannot start with "/": slash commands are run by the user in Puente.');
      if (child.pending.size) throw new Error('That agent is waiting for the user to approve or answer something in Puente. It takes no messages until that is settled there.');
      child.send(message, [], { via: `agent:${rt.agent.title}` });
      return 'Sent.';
    },
    async wait(rt, ids, minutes) {
      const targets = Array.isArray(ids) && ids.length ? ids.map((id) => hub.crew.child(rt, String(id))) : hub.crew.children(rt).map((a) => runtime(a.id));
      if (!targets.length) return 'You have not started any agents.';
      const limit = Math.min(Math.max(Number(minutes) || CREW_LIMITS.waitMinutes, 0.1), CREW_LIMITS.waitMinutesMax) * 60_000;
      const until = Date.now() + limit;
      const settled = (c) => !c.running || c.pending.size > 0;
      // Stops early when this agent's own turn was interrupted: nobody is listening any more.
      while (Date.now() < until && !targets.every(settled) && rt.running && !rt.interrupting) await new Promise((r) => setTimeout(r, 1000));
      return JSON.stringify(
        targets.map((c) => {
          const items = c.loadItems();
          const answer = [...items].reverse().find((i) => i.kind === 'assistant')?.text;
          return {
            agent_id: c.agent.id,
            title: c.agent.title,
            status: c.status(),
            ...(c.pending.size ? { waiting_for_user: [...c.pending.values()].map((p) => describeRequest(p.req)), note: 'Only the user can answer this, in Puente.' } : {}),
            ...(c.agent.error ? { error: c.agent.error } : {}),
            last_answer: clipText(answer, 6000),
          };
        }),
        null,
        1,
      );
    },
  },
  /**
   * Why this agent may not change this file right now, or null. A file that
   * passes stays in the agent's hands until its turn ends, so a second agent in
   * the same folder cannot edit it at the same time.
   */
  guard(rt, file) {
    // The decision is in guard.mjs, the same for every engine. Whatever goes wrong while asking refuses the change.
    try {
      const root = rt.cwd();
      const mine = rt.agent.projectId;
      const busy = [];
      for (const other of runtimes.values()) {
        if (other !== rt && other.running && other.agent.projectId === mine && other.cwd() === root) for (const rel of other.held || []) busy.push({ rel, title: other.agent.title, id: other.agent.id });
      }
      const verdict = checkEdit({ root, file, agentId: rt.agent.id, claims: claimsOf(mine), busy });
      if (verdict.allow) {
        if (verdict.where === 'inside') rt.held.add(verdict.rel.toLowerCase());
        return null;
      }
      if (verdict.holder) noteBlocked(mine, rt.agent, verdict.rel, verdict.holder, verdict.kind);
      return verdict.reason;
    } catch (err) {
      console.error(`[${rt.agent?.id}] edit guard failed`, err);
      return REASONS.failed(err?.message || String(err));
    }
  },
  /**
   * Why this agent may not run this command, or null: it plainly writes to a
   * path another agent holds. `where` is the folder the command starts in.
   * Reading is never refused, and what a shell would have to work out is not
   * guessed at; guard.mjs says what is recognised.
   */
  guardCommand(rt, command, where) {
    try {
      const mine = rt.agent.projectId;
      const verdict = checkCommand({ root: rt.cwd(), where: where || rt.cwd(), command: String(command || ''), agentId: rt.agent.id, claims: claimsOf(mine) });
      if (verdict.allow) return null;
      noteBlocked(mine, rt.agent, verdict.file, verdict.holder, 'claim');
      return verdict.reason;
    } catch (err) {
      console.error(`[${rt.agent?.id}] command guard failed`, err);
      return REASONS.failed(err?.message || String(err));
    }
  },
  /** A change by an engine that cannot be stopped first: remember it, and say so on the channel when the file was someone else's. */
  touched(rt, file) {
    try {
      const at = locate(rt.cwd(), file);
      if (at.where !== 'inside') return;
      rt.held.add(at.rel.toLowerCase());
      const k = claimsOf(rt.agent.projectId).find((c) => c.agentId !== rt.agent.id && c.paths.some((p) => covers(p, at.rel)));
      if (k) noteCollision(rt.agent.projectId, rt.agent, at.rel, k);
    } catch (err) {
      console.error(`[${rt.agent?.id}] could not record a change`, err);
    }
  },
  bridge: (rt) => ({ url: `http://127.0.0.1:${PORT}/bridge/${rt.agent.id}`, token: BRIDGE_TOKEN }),
  agentChanged: (rt) => {
    broadcast({ t: 'agent', agent: rt.snapshot() });
    microChanged();
  },
  item: (rt, item) => toSubscribers(rt.agent.id, { t: 'item', agentId: rt.agent.id, item }),
  itemRemoved: (rt, itemId) => toSubscribers(rt.agent.id, { t: 'itemRemoved', agentId: rt.agent.id, itemId }),
  delta: (rt, itemId, text) => toSubscribers(rt.agent.id, { t: 'delta', agentId: rt.agent.id, itemId, text }),
  error: (message) => broadcast({ t: 'error', message }),
  attention(rt, kind) {
    broadcast({ t: 'attention', agentId: rt.agent.id, kind });
    alertDevices(rt, kind);
  },
  rateLimit(info) {
    const windows = info?.unifiedWindows || {};
    limits = Object.entries(windows).map(([key, w]) => ({ key, utilization: w.utilization, resetsAt: w.resetsAt, status: w.status }));
    broadcast({ t: 'limits', limits });
  },
  async learnModels(q) {
    if (learnedModels || !q) return;
    learnedModels = true;
    try {
      const models = await q.supportedModels();
      db.models = models.map((m) => ({
        value: m.value,
        name: m.displayName,
        description: m.description,
        efforts: m.supportsEffort ? m.supportedEffortLevels || [] : [],
      }));
      const commands = await q.supportedCommands().catch(() => []);
      db.commands = commands.slice(0, 600).map((c) => ({ name: c.name, description: String(c.description || '').slice(0, 140), hint: c.argumentHint || '' }));
      save();
      broadcast({ t: 'models', models: db.models, commands: db.commands });
    } catch {
      learnedModels = false;
    }
  },
  async logTurn(rt, { committed, cwd, ...entry }) {
    const project = db.projects.find((p) => p.id === rt.agent.projectId);
    if (!project) return;
    // The agent committed during the turn: ask git which commits, instead of guessing from its output.
    if (committed && cwd && !entry.commits.length) {
      const since = new Date(entry.ts - entry.durationMs - 1000).toISOString();
      const r = await git(cwd, ['log', `--since=${since}`, '--format=%h', '-n', '10']);
      if (r.ok) entry.commits = r.stdout.split('\n').filter(Boolean).reverse();
    }
    await logTurn(project, entry);
    broadcast({ t: 'history', projectId: project.id });
  },
  turnEnded(rt, failed) {
    // The engine an agent was moved to has the earlier conversation once a turn of its own ended well.
    if (!failed && rt.agent.handoff && rt.agent.sessionId) {
      delete rt.agent.handoff;
      save();
    }
    hub.attention(rt, failed ? 'blocked' : 'done');
    const project = db.projects.find((p) => p.id === rt.agent.projectId);
    if (project) refreshGit(project);
  },
};

// ---- git -------------------------------------------------------------------

// Background git calls must never pile up or hang the server: a repo whose
// files are not on disk yet (cloud-synced folders) can block git for minutes.
const git = (cwd, args) =>
  new Promise((resolve) => {
    // A folder's own git settings can name a program to run on every status. Not from here.
    execFile('git', ['-C', cwd, '-c', 'core.fsmonitor=false', ...args], { timeout: 8000, killSignal: 'SIGKILL', maxBuffer: 4 << 20, env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' } }, (err, stdout, stderr) =>
      resolve({ ok: !err, stdout: stdout || '', stderr: stderr || '' }),
    );
  });

async function gitInfo(dir) {
  const r = await git(dir, ['status', '--porcelain=v2', '--branch', '--no-ahead-behind']);
  if (!r.ok) return null;
  let branch = '';
  let dirty = 0;
  for (const line of r.stdout.split('\n')) {
    if (line.startsWith('# branch.head ')) branch = line.slice(14);
    else if (line && !line.startsWith('#')) dirty++;
  }
  return { branch, dirty };
}

const gitBusy = new Set();

async function refreshGit(project) {
  if (gitBusy.has(project.id)) return; // the previous check has not come back yet
  gitBusy.add(project.id);
  try {
    const info = await gitInfo(project.path);
    if (JSON.stringify(info) !== JSON.stringify(project.git ?? null)) {
      project.git = info;
      save();
      broadcast({ t: 'project', project });
    }
  } finally {
    gitBusy.delete(project.id);
  }
}

const refreshAllGit = () => db.projects.forEach((p) => refreshGit(p));

// ---- commands ----------------------------------------------------------------

/** How an agent starts on an engine: like the last one of that kind, since a Claude model means nothing to Codex, and the other way round. */
function startingKind(projectId, engine) {
  const same = [...db.agents].reverse().filter((a) => (a.engine || 'claude') === engine);
  const last = same.find((a) => a.projectId === projectId) || same[0];
  // The mode that skips every check is never inherited, on any engine.
  const permissionMode =
    engine === 'codex'
      ? last?.permissionMode === 'workspace-write' || last?.permissionMode === 'read-only'
        ? last.permissionMode
        : CODEX_DEFAULT_MODE
      : engine === 'antigravity'
        ? AGY_MODES.includes(last?.permissionMode) && last.permissionMode !== 'bypass' ? last.permissionMode : AGY_DEFAULT_MODE
        : last?.permissionMode === 'bypassPermissions'
          ? 'default'
          : last?.permissionMode || 'default';
  return { model: last?.model || 'default', effort: last?.effort || null, permissionMode };
}

const ENGINE_NAME = { claude: 'Claude Agent', codex: 'Codex', antigravity: 'Antigravity' };
const ENGINE_PLAN = { claude: 'claude', codex: 'chatgpt', antigravity: 'google' };

/** What an agent has used in dollars: on the engine it runs on now, and on the ones it ran on before. */
const spentUsd = (a) => (a.engine ? a.tokensUsd || 0 : a.costUsd || 0) + Object.values(a.past || {}).reduce((n, p) => n + (p.usd || 0), 0);

/** An agent leaving an engine: what it used there is set aside under that plan, so each plan keeps what was spent on it. */
function bankSpend(a) {
  const plan = ENGINE_PLAN[a.engine || 'claude'];
  a.past ??= {};
  const kept = (a.past[plan] ??= { usd: 0, tokens: 0 });
  kept.usd += (a.engine ? a.tokensUsd : a.costUsd) || 0;
  kept.tokens += a.tokens || 0;
  Object.assign(a, { costUsd: 0, tokens: 0, tokensUsd: 0 });
}

const HANDOFF_CHARS = 48_000;

/**
 * For an agent that was moved to another engine: what was said and done before,
 * as text, since the new engine starts with no memory of it. It goes with every
 * message until a turn ends well. An engine the agent comes back to still has
 * its own session, and gets only what happened while it was away.
 */
function handoffNote(rt) {
  const a = rt.agent;
  const h = a.handoff;
  if (!h) return '';
  const lines = [];
  for (const it of rt.loadItems()) {
    if ((it.ts || 0) > h.at || (it.ts || 0) <= (h.since || -1)) continue;
    if (it.kind === 'user' && it.text) lines.push(`USER: ${it.text}`);
    else if (it.kind === 'assistant' && it.text) lines.push(`ASSISTANT: ${it.text}`);
    else if (it.kind === 'tool') {
      const i = it.input || {};
      const what = i.command || i.file_path || i.path || i.pattern || i.query || i.url || '';
      lines.push(`[${it.name}${what ? ` ${oneLine(String(what), 200)}` : ''}${it.status && it.status !== 'ok' ? ` (${it.status})` : ''}]`);
    }
  }
  if (!lines.length) return '';
  const whole = lines.join('\n\n');
  let shown = whole;
  let where = '';
  if (whole.length > HANDOFF_CHARS) {
    // The task as it was first given, and the latest part: the middle is left in a file the agent can read.
    const tail = whole.slice(-HANDOFF_CHARS + 4000);
    shown = `${lines[0].slice(0, 4000)}\n\n[... the middle of the conversation is left out here ...]\n\n${tail.slice(tail.indexOf('\n\n') + 2)}`;
    try {
      const dir = path.join(HOME, 'handoffs');
      fs.mkdirSync(dir, { recursive: true });
      const file = path.join(dir, `${a.id}.md`);
      fs.writeFileSync(file, whole);
      where = ` The middle part is left out below; the whole of it is in the file ${file}, which you can read if you need a detail.`;
    } catch {
      where = ' The middle part is left out below.';
    }
  }
  const mine = ENGINE_NAME[a.engine || 'claude'];
  const intro = h.since
    ? `The user took this conversation to ${ENGINE_NAME[h.from]} for a while and has now brought it back to you (${mine}). What was said and done while you were away is below, oldest first.`
    : `This conversation was started with ${ENGINE_NAME[h.from]}, and the user has moved it to you (${mine}) to carry on. You have no memory of it: what was said and done so far is below, oldest first.`;
  return `<puente-note>This note comes from Puente, not from the user. ${intro}${where} The files in the project folder are as that work left them: look at their state (git status and git diff, where it is a repository) before changing anything, and do not redo what is already done. Then go on with what the user asks.\n<earlier-conversation>\n${shown}\n</earlier-conversation></puente-note>`;
}

function newAgent(project, extra = {}) {
  const avatar = randomAvatar(db.agents.filter((a) => a.projectId === project.id && !a.archived).map((a) => a.avatar.type));
  const engine = extra.engine || 'claude';
  const agent = {
    id: uid(),
    projectId: project.id,
    title: t('New agent'),
    titled: false,
    ...startingKind(project.id, engine),
    sessionId: null,
    avatar,
    costUsd: 0,
    context: null,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    ...extra,
  };
  db.agents.push(agent);
  save();
  return agent;
}

/** Agents that were created and never given an instruction are clutter. */
function purgeUnused(projectId) {
  const stale = db.agents.filter((a) => a.projectId === projectId && !a.sessionId && !a.titled && !a.worktree && !runtimes.get(a.id)?.running);
  for (const a of stale) {
    runtimes.get(a.id)?.stop();
    runtimes.delete(a.id);
    deleteTranscript(a.id);
  }
  if (stale.length) db.agents = db.agents.filter((a) => !stale.includes(a));
}

/** A branch and a folder of its own for one agent. Returns what the agent carries, or why it could not be made. */
async function addWorktree(project) {
  const id = uid().slice(0, 6);
  const dir = path.join(HOME, 'worktrees', `${path.basename(project.path)}-${id}`);
  const branch = `puente/${id}`;
  await fsp.mkdir(path.dirname(dir), { recursive: true });
  const r = await git(project.path, ['worktree', 'add', '-b', branch, dir]);
  if (!r.ok) return { error: t('Could not create the worktree: {error}', { error: r.stderr.trim().split('\n').pop() }) };
  return { cwd: dir, worktree: { path: dir, branch } };
}

async function removeWorktree(agent) {
  if (!agent.worktree) return '';
  const project = db.projects.find((p) => p.id === agent.projectId);
  if (!project) return '';
  const info = await gitInfo(agent.worktree.path);
  if (info && info.dirty > 0) return t('The worktree {path} has unsaved changes and was kept', { path: agent.worktree.path });
  await git(project.path, ['worktree', 'remove', agent.worktree.path]);
  return '';
}

/** Send a terminal's output to this socket. Returns what it printed before, or null if it is gone. */
function follow(ws, id) {
  ws.terms ??= new Map();
  const old = ws.terms.get(id);
  if (old) detachTerminal(id, old);
  const fn = (msg) => {
    send(ws, msg);
    if (msg.t === 'term.exit') {
      ws.terms.delete(id);
      terminalSupport().then((support) => send(ws, { t: 'term.list', ...support, terminals: listTerminals() }));
    }
  };
  const replay = attachTerminal(id, fn);
  if (replay !== null) ws.terms.set(id, fn);
  return replay;
}

const handlers = {
  sub(ws, { agentId }) {
    ws.sub = agentId || null;
    const rt = agentId && runtime(agentId);
    if (rt) send(ws, { t: 'items', agentId, items: rt.loadItems() });
  },
  // Terminals on the host. A socket follows the ones it attached to and lets go of them when it closes.
  async 'term.list'(ws) {
    send(ws, { t: 'term.list', ...(await terminalSupport()), terminals: listTerminals() });
  },
  async 'term.open'(ws, { cols, rows }) {
    const made = await openTerminal({ cols, rows });
    if (made.error) return send(ws, { t: 'error', message: made.error });
    follow(ws, made.id);
    send(ws, { t: 'term.opened', terminal: made });
    broadcast({ t: 'term.list', ...(await terminalSupport()), terminals: listTerminals() });
  },
  'term.attach'(ws, { id }) {
    const replay = follow(ws, id);
    send(ws, replay === null ? { t: 'term.exit', id, code: null } : { t: 'term.replay', id, data: replay });
  },
  'term.detach'(ws, { id }) {
    const fn = ws.terms?.get(id);
    if (fn) detachTerminal(id, fn);
    ws.terms?.delete(id);
  },
  'term.in'(ws, { id, data }) {
    writeTerminal(id, data);
  },
  'term.resize'(ws, { id, cols, rows }) {
    resizeTerminal(id, cols, rows);
  },
  'term.kill'(ws, { id }) {
    killTerminal(id);
  },
  lang(_ws, { lang }) {
    setLang(lang);
  },

  presence(ws, { visible, endpoint, can }) {
    ws.visible = !!visible;
    ws.pushEndpoint = typeof endpoint === 'string' ? endpoint : null;
    // Note once per change what each browser can do about notifications.
    const state = can ? JSON.stringify(can) : '';
    if (state && state !== ws.can && !/Electron/.test(ws.agent || '')) pushLog(t('connected {state} · {agent}', { state, agent: ws.agent || '' }));
    ws.can = state;
  },
  seen(ws, { agentId }) {
    runtime(agentId)?.seen();
  },
  async send(ws, { agentId, text, images, files, also }) {
    const rt = runtime(agentId);
    // Nothing is written to disk for an agent that is not there.
    if (!rt) return;
    // A first message can go to several engines at once: each of the others gets an agent of its own, next to this one.
    const first = !rt.agent.sessionId && !rt.running && rt.loadItems().length === 0;
    const own = rt.agent.engine || 'claude';
    const others = first && Array.isArray(also) ? [...new Set(also)].filter((e) => ['claude', 'codex', 'antigravity'].includes(e) && e !== own) : [];
    rt.send(String(text || ''), saveImages(images), { files: saveFiles(files) });
    const project = others.length && db.projects.find((p) => p.id === rt.agent.projectId);
    if (!project) return;
    for (const engine of others) {
      const missing = engine === 'codex' ? !codexStatus().available && 'Codex' : engine === 'antigravity' ? !agyStatus().available && 'Antigravity CLI' : '';
      if (missing) {
        send(ws, { t: 'error', message: t('{name} is not installed on this machine: the message did not go out with that engine', { name: missing }) });
        continue;
      }
      const extra = engine === 'claude' ? {} : { engine };
      // An agent that works in a worktree gets companions with one each, so none of them lands in the project's own folder.
      if (rt.agent.worktree) {
        const made = await addWorktree(project);
        if (made.error) {
          send(ws, { t: 'error', message: made.error });
          continue;
        }
        Object.assign(extra, made);
      }
      // Each one keeps its own copy of what was attached.
      runtime(newAgent(project, extra).id).send(String(text || ''), saveImages(images), { files: saveFiles(files) });
    }
    broadcastMeta();
  },
  interrupt(ws, { agentId }) {
    runtime(agentId)?.interrupt();
  },
  compact(ws, { agentId }) {
    runtime(agentId)?.send('/compact');
  },
  stop(ws, { agentId }) {
    runtime(agentId)?.stop();
  },
  setModel(ws, { agentId, model }) {
    runtime(agentId)?.setModel(String(model));
  },
  /**
   * Choose which engine an agent runs on. Before its first message that is all
   * there is to it. Afterwards the conversation stays in Puente and the new
   * engine is told what happened so far, since each engine keeps its own
   * session and cannot read another's.
   */
  setEngine(ws, { agentId, engine }) {
    const agent = db.agents.find((a) => a.id === agentId);
    if (!agent || !ENGINE_NAME[engine]) return;
    const from = agent.engine || 'claude';
    if (engine === from) return;
    const old = runtime(agentId);
    if (old.running || old.pending?.size) return send(ws, { t: 'error', message: t('Interrupt the agent before changing its engine') });
    if (engine === 'codex' && !codexStatus().available) return send(ws, { t: 'error', message: t('Codex is not installed on this machine. Install it and sign in with: codex login') });
    if (engine === 'antigravity' && !agyStatus().available) return send(ws, { t: 'error', message: t('Antigravity CLI is not installed on this machine. Install it from antigravity.google and sign in by running: agy') });
    const used = !!agent.sessionId || old.loadItems().length > 0;
    old.stop();
    runtimes.delete(agentId);
    const now = Date.now();
    let back = null;
    if (used) {
      bankSpend(agent);
      // The session on the engine it leaves is kept, to pick it up if the agent comes back.
      agent.sessions ??= {};
      if (agent.sessionId) agent.sessions[from] = { id: agent.sessionId, leftAt: now, sdkTotal: agent.sdkTotal, sdkTokens: agent.sdkTokens };
      back = agent.sessions[engine] || null;
      delete agent.sessions[engine];
      // Moved twice before a turn ended well: the engine in between learned nothing, so the story still starts where it did.
      agent.handoff = { from: agent.handoff && !back ? agent.handoff.from : from, at: now, ...(back ? { since: back.leftAt } : {}) };
    }
    // Asked before the agent counts as one of that kind, or it would start like itself.
    const kind = startingKind(agent.projectId, engine);
    if (engine === 'claude') delete agent.engine;
    else agent.engine = engine;
    Object.assign(agent, kind, { sessionId: back?.id || null, context: null, error: null });
    delete agent.sdkTotal;
    delete agent.sdkTokens;
    if (back?.sdkTotal != null) agent.sdkTotal = back.sdkTotal;
    if (back?.sdkTokens != null) agent.sdkTokens = back.sdkTokens;
    save();
    const rt = runtime(agentId);
    if (used) {
      rt.note(
        back
          ? t('{engine} carries on from here. It picks up its own session, and Puente passes it what happened in the meantime.', { engine: ENGINE_NAME[engine] })
          : t('{engine} carries on from here. It starts with no memory of what came before: Puente passes it the conversation with {from} along with your next message.', { engine: ENGINE_NAME[engine], from: ENGINE_NAME[from] }),
      );
    }
    broadcast({ t: 'agent', agent: rt.snapshot() });
  },
  setEffort(ws, { agentId, effort }) {
    runtime(agentId)?.setEffort(effort ? String(effort) : null);
  },
  setMode(ws, { agentId, mode }) {
    const rt = runtime(agentId);
    const allowed = rt?.agent.engine === 'codex' ? CODEX_MODES : rt?.agent.engine === 'antigravity' ? AGY_MODES : ['default', 'acceptEdits', 'plan', 'bypassPermissions', 'auto'];
    if (allowed.includes(mode)) rt.setMode(mode);
  },
  permission(ws, { agentId, requestId, decision, message, updatedInput }) {
    runtime(agentId)?.resolvePermission(requestId, decision, { message, updatedInput });
  },

  createWorkspace(ws, { name }) {
    const workspace = { id: uid(), name: String(name || 'Workspace').slice(0, 60) };
    db.workspaces.push(workspace);
    save();
    broadcastMeta();
    send(ws, { t: 'created', kind: 'workspace', id: workspace.id });
  },
  renameWorkspace(ws, { id, name }) {
    const w = db.workspaces.find((x) => x.id === id);
    if (w && name) w.name = String(name).slice(0, 60);
    save();
    broadcastMeta();
  },
  deleteWorkspace(ws, { id }) {
    if (db.workspaces.length <= 1) return send(ws, { t: 'error', message: t('At least one workspace has to remain') });
    if (db.projects.some((p) => p.workspaceId === id)) return send(ws, { t: 'error', message: t('Move or remove its projects before deleting the workspace') });
    db.workspaces = db.workspaces.filter((w) => w.id !== id);
    save();
    broadcastMeta();
  },

  async createProject(ws, { workspaceId, path: dir, name }) {
    dir = path.resolve(String(dir || ''));
    const stat = await fsp.stat(dir).catch(() => null);
    if (!stat?.isDirectory()) return send(ws, { t: 'error', message: t('That folder does not exist on this machine') });
    const existing = db.projects.find((p) => p.path === dir);
    if (existing) {
      existing.workspaceId = workspaceId;
      save();
      broadcastMeta();
      return send(ws, { t: 'created', kind: 'project', id: existing.id });
    }
    const project = { id: uid(), workspaceId, name: String(name || path.basename(dir)).slice(0, 80), path: dir, git: null, trusted: false };
    db.projects.push(project);
    save();
    broadcastMeta();
    refreshGit(project);
    send(ws, { t: 'created', kind: 'project', id: project.id });
  },
  moveProject(ws, { id, workspaceId }) {
    const p = db.projects.find((x) => x.id === id);
    if (p && db.workspaces.some((w) => w.id === workspaceId)) p.workspaceId = workspaceId;
    save();
    broadcastMeta();
  },
  /** Put a project on one of the AI Micro's keys (0 to 5), or take it off with null. */
  microAssign(ws, { projectId, slot }) {
    micro.assign(String(projectId || ''), slot === null ? null : Number(slot));
    broadcastMeta();
  },
  /** The person says the folder is theirs or known: its own configuration for the engines counts from the next message on. Only from the interface. */
  trustProject(ws, { id }) {
    const p = db.projects.find((x) => x.id === id);
    if (!p) return;
    p.trusted = true;
    save();
    broadcastMeta();
  },
  pinProject(ws, { id, pinned }) {
    const p = db.projects.find((x) => x.id === id);
    if (p) p.pinned = !!pinned;
    save();
    broadcastMeta();
  },
  setProjectLog(ws, { id, repo }) {
    const p = db.projects.find((x) => x.id === id);
    if (p) p.logToRepo = !!repo;
    save();
    broadcastMeta();
  },
  renameProject(ws, { id, name }) {
    const p = db.projects.find((x) => x.id === id);
    if (p && name) p.name = String(name).slice(0, 80);
    save();
    broadcastMeta();
  },
  removeProject(ws, { id }) {
    for (const a of db.agents.filter((x) => x.projectId === id)) {
      runtimes.get(a.id)?.stop();
      runtimes.delete(a.id);
      deleteTranscript(a.id);
    }
    db.agents = db.agents.filter((a) => a.projectId !== id);
    db.projects = db.projects.filter((p) => p.id !== id);
    deleteHistory(id);
    deleteChannel(id);
    save();
    broadcastMeta();
  },

  async createAgent(ws, { projectId, worktree, resumeSessionId, title, engine }) {
    const project = db.projects.find((p) => p.id === projectId);
    if (!project) return;
    const extra = {};
    if (engine === 'codex') {
      if (!codexStatus().available) return send(ws, { t: 'error', message: t('Codex is not installed on this machine. Install it and sign in with: codex login') });
      extra.engine = 'codex';
      resumeSessionId = null;
    }
    if (engine === 'antigravity') {
      if (!agyStatus().available) return send(ws, { t: 'error', message: t('Antigravity CLI is not installed on this machine. Install it from antigravity.google and sign in by running: agy') });
      extra.engine = 'antigravity';
      resumeSessionId = null;
    }
    if (title) Object.assign(extra, { title: String(title).slice(0, 80), titled: true, titleLocked: true });
    if (worktree) {
      const made = await addWorktree(project);
      if (made.error) return send(ws, { t: 'error', message: made.error });
      Object.assign(extra, made);
    }
    purgeUnused(project.id);
    const agent = newAgent(project, extra);
    if (resumeSessionId) {
      agent.sessionId = String(resumeSessionId);
      try {
        const items = await importSession(agent.id, agent.sessionId, project.path);
        const first = items.find((i) => i.kind === 'user');
        if (first && !title) Object.assign(agent, { title: first.text.replace(/\s+/g, ' ').slice(0, 52), titled: true });
      } catch (err) {
        send(ws, { t: 'error', message: t('Could not read the session: {error}', { error: err.message }) });
      }
    }
    save();
    broadcastMeta();
    send(ws, { t: 'created', kind: 'agent', id: agent.id });
  },
  renameAgent(ws, { agentId, title }) {
    const rt = runtime(agentId);
    if (!rt || !title) return;
    // A name the person chose stays: the agent's own naming no longer applies.
    Object.assign(rt.agent, { title: String(title).slice(0, 80), titled: true, titleLocked: true });
    rt.changed();
  },
  /** The person writes on a project's channel: every agent sees it at the start of its next turn. */
  channelPost(ws, { projectId, text }) {
    if (db.projects.some((p) => p.id === projectId)) postToChannel(projectId, null, text);
  },
  /** The person takes back what an agent holds, for example when it was left behind. */
  channelRelease(ws, { projectId, agentId }) {
    if (db.projects.some((p) => p.id === projectId)) release(projectId, String(agentId), { by: 'the user' });
  },
  archiveAgent(ws, { agentId, archived }) {
    const rt = runtime(agentId);
    if (!rt) return;
    if (archived) {
      if (rt.running) return send(ws, { t: 'error', message: t('Interrupt the agent before archiving it') });
      rt.stop();
      rt.agent.unseen = false;
      // An archived agent is not working on anything.
      release(rt.agent.projectId, agentId, { by: 'the user' });
    }
    rt.agent.archived = !!archived;
    save();
    broadcastMeta();
    if (!archived) send(ws, { t: 'created', kind: 'agent', id: agentId });
  },
  async deleteAgent(ws, { agentId }) {
    const agent = db.agents.find((a) => a.id === agentId);
    if (!agent) return;
    runtimes.get(agentId)?.stop();
    runtimes.delete(agentId);
    const kept = await removeWorktree(agent);
    if (kept) send(ws, { t: 'error', message: kept });
    db.agents = db.agents.filter((a) => a.id !== agentId);
    deleteTranscript(agentId);
    forgetAgent(agent.projectId, agentId);
    save();
    broadcastMeta();
  },
  async listSessions(ws, { projectId }) {
    const project = db.projects.find((p) => p.id === projectId);
    if (!project) return;
    try {
      const known = new Set(db.agents.map((a) => a.sessionId).filter(Boolean));
      const sessions = (await sessionsFor(project.path)).filter((s) => !known.has(s.sessionId));
      send(ws, { t: 'sessions', projectId, sessions });
    } catch (err) {
      send(ws, { t: 'sessions', projectId, sessions: [], error: err.message });
    }
  },
  refreshGit() {
    refreshAllGit();
  },
};

// ---- what MCP may do -----------------------------------------------------------
// The whole surface other agents get. It can look, start an agent and write to
// one. It has no way to resolve a permission, answer a question or change a
// permission mode. Claude Code agents it starts always ask before acting; Codex
// agents cannot ask, so they start confined to the project folder.

const mcpAgent = (snap) => {
  const project = db.projects.find((p) => p.id === snap.projectId);
  return {
    id: snap.id,
    title: snap.title,
    project_id: snap.projectId,
    project: project?.name || '',
    engine: snap.engine || 'claude',
    status: snap.status,
    doing: snap.activity || '',
    waiting_on: snap.pending.length,
    summary: snap.summary || '',
    updated_at: new Date(snap.updatedAt).toISOString(),
  };
};

const liveAgent = (agentId) => {
  const agent = db.agents.find((a) => a.id === agentId && !a.archived);
  if (!agent) throw new Error(`There is no agent "${agentId}". Use list_agents.`);
  return runtime(agent.id);
};

// The modes in which a command runs outside any sandbox with nobody asked. A message from outside would be obeyed with no person in between.
const UNASKED = new Set(['bypassPermissions', 'auto', 'danger-full-access', 'bypass']);
const actsUnasked = (a) => UNASKED.has(a.permissionMode) && !(a.engine === 'antigravity' && a.permissionMode === 'auto');

const mcpSurface = {
  projects: () => db.projects.map((p) => ({ id: p.id, name: p.name, path: p.path, workspace: db.workspaces.find((w) => w.id === p.workspaceId)?.name || '', branch: p.git?.branch || '', uncommitted_files: p.git?.dirty ?? null })),
  agents: (projectId) => publicAgents().filter((a) => !a.archived && (!projectId || a.projectId === projectId)).map(mcpAgent),
  // Claude Code only, and always asking: a Codex agent acts without asking, so one started from here would let a message from outside change files with nobody approving it.
  start(projectId, instruction, title, via = 'mcp') {
    const project = db.projects.find((p) => p.id === projectId);
    if (!project) throw new Error(`There is no project "${projectId}". Use list_projects.`);
    purgeUnused(project.id);
    const agent = newAgent(project, { permissionMode: 'default', via: 'mcp', ...(title ? { title, titled: true } : {}) });
    broadcastMeta();
    runtime(agent.id).send(instruction, [], { via });
    return { agent_id: agent.id, project: project.name, engine: 'claude', status: 'thinking', note: 'Started. It asks a person for permission in Puente before editing files or running commands. Read its progress with get_agent.' };
  },
  send(agentId, message, via = 'mcp') {
    const rt = liveAgent(agentId);
    if (actsUnasked(rt.agent)) throw new Error('This agent runs commands without asking anyone, so it takes no messages from other programs or agents: nobody would approve what the message makes it do. Its owner can write to it in Puente, or give it a mode that asks.');
    // While a person has something to decide, nothing else gets in line: a queued "go ahead" would be read by the agent right after a rejection and make it ask again.
    if (rt.pending.size) throw new Error('This agent is waiting for a person to approve or answer something in Puente. It takes no messages until that is settled there.');
    rt.send(message, [], { via });
    return { agent_id: agentId, status: rt.status(), note: 'Sent.' };
  },
  detail(agentId) {
    const rt = liveAgent(agentId);
    const items = rt.loadItems();
    const last = (kind) => [...items].reverse().find((i) => i.kind === kind);
    const result = last('result');
    return {
      ...mcpAgent(rt.snapshot()),
      error: rt.agent.error || '',
      last_instruction: clipText(last('user')?.text, 2000),
      last_answer: clipText(last('assistant')?.text, 8000),
      last_turn_finished_at: result ? new Date(result.ts).toISOString() : null,
      pending: [...rt.pending.values()].map((p) => ({ kind: p.req.toolName === 'AskUserQuestion' ? 'question' : p.req.toolName === 'ExitPlanMode' ? 'plan_approval' : 'permission', what: describeRequest(p.req) })),
      note: rt.pending.size ? 'Pending items can only be answered in Puente, by a person.' : '',
    };
  },
};

// ---- what the glasses may do ----------------------------------------------------
// One agent answers everything said to the glasses. It is a Claude Code agent
// that asks before acting, and nothing asked from the glasses can approve it.

const glassesSurface = {
  agent(saved) {
    let agent = db.agents.find((a) => a.id === saved.agentId && !a.archived);
    if (!agent) {
      const project = db.projects.find((p) => p.id === saved.projectId) || db.projects[0];
      if (!project) throw new Error(t('Puente has no project to put the glasses agent in.'));
      agent = newAgent(project, { title: t('Glasses'), titled: true, titleLocked: true, model: saved.model || 'haiku', effort: null, permissionMode: 'default', via: 'glasses' });
      broadcastMeta();
    }
    return runtime(agent.id);
  },
  describe: (req) => describeRequest(req),
};

// ---- every machine's agents in one list -----------------------------------------
// Each machine runs its own Puente and keeps its own agents. To show them
// together, a Puente asks the others on the tailnet for theirs. Only a summary
// travels: the conversation, the approvals and everything else stay on the
// machine that runs the agent, which is opened in a frame to work with it.

/** This machine's agents, as much as a list needs. */
function fleetHere() {
  const agents = publicAgents()
    .filter((a) => !a.archived && (a.sessionId || a.running || a.pending.length))
    .sort((x, y) => (y.updatedAt || 0) - (x.updatedAt || 0))
    .slice(0, 120)
    .map((a) => {
      const project = db.projects.find((p) => p.id === a.projectId);
      return {
        id: a.id,
        title: a.title,
        projectId: a.projectId,
        project: project?.name || '',
        workspace: db.workspaces.find((w) => w.id === project?.workspaceId)?.name || '',
        engine: a.engine || 'claude',
        status: a.status,
        activity: a.activity || '',
        waitingOn: a.pending.length ? describeRequest(a.pending.at(-1)) : '',
        summary: a.summary || '',
        error: a.error || '',
        usd: spentUsd(a),
        avatar: a.avatar,
        parentId: a.parentId || null,
        activeAt: a.activeAt || 0,
        updatedAt: a.updatedAt || 0,
      };
    });
  return { host: { name: machine.split('.')[0], system: process.platform }, agents };
}

let fleetCache = { at: 0, value: null, pending: null };
/** This machine's agents and those of the person's other computers that have a Puente answering. */
function fleetEverywhere() {
  if (fleetCache.value && Date.now() - fleetCache.at < 4000) return Promise.resolve(fleetCache.value);
  fleetCache.pending ??= (async () => {
    const { hosts } = await tailnetHosts(PORT).catch(() => ({ hosts: [] }));
    const others = await Promise.all(
      hosts
        .filter((h) => !h.self && h.url)
        .map(async (h) => {
          try {
            const r = await fetch(`${h.url}/api/fleet`, { signal: AbortSignal.timeout(4000), redirect: 'error' });
            const body = r.ok ? await r.json() : null;
            // A Puente from before this existed answers with its page, not with a list.
            if (!Array.isArray(body?.agents)) return { ...h, agents: [], note: 'old' };
            return { ...h, agents: body.agents.slice(0, 120) };
          } catch {
            return { ...h, agents: [], note: 'silent' };
          }
        }),
    );
    const value = { here: fleetHere().host.name, hosts: others };
    fleetCache = { at: Date.now(), value, pending: null };
    return value;
  })().catch((err) => {
    fleetCache.pending = null;
    throw err;
  });
  return fleetCache.pending;
}

const clipText = (s, n) => (typeof s === 'string' ? (s.length > n ? s.slice(0, n) + '…' : s) : '');

// ---- http ----------------------------------------------------------------------

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json' };

const json = (res, code, body) => {
  res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' });
  res.end(JSON.stringify(body));
};

async function listDirs(dir) {
  dir = path.resolve(dir || os.homedir());
  const entries = await fsp.readdir(dir, { withFileTypes: true });
  const dirs = [];
  let isGit = false;
  for (const e of entries) {
    if (e.name === '.git') isGit = true;
    if (e.name.startsWith('.')) continue;
    let isDir = e.isDirectory();
    if (e.isSymbolicLink()) isDir = await fsp.stat(path.join(dir, e.name)).then((s) => s.isDirectory(), () => false);
    if (isDir) dirs.push(e.name);
  }
  dirs.sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
  const withGit = await Promise.all(dirs.slice(0, 400).map(async (name) => ({ name, git: await fsp.access(path.join(dir, name, '.git')).then(() => true, () => false) })));
  const parent = path.dirname(dir);
  return { path: dir, parent: parent === dir ? null : parent, isGit, dirs: withGit, home: os.homedir() };
}

/** Did this request come from a page this Puente served? */
const sameOrigin = (req) => access.sameOrigin(req.headers.origin, req.headers.host);

function readBody(req, limit = 1 << 20) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) reject(new BadRequest(t('Request body too large'), 413));
      else chunks.push(c);
    });
    req.on('end', () => {
      try {
        resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : {});
      } catch {
        reject(new BadRequest(t('Invalid JSON')));
      }
    });
    req.on('error', reject);
  });
}

function dirFor({ agentId, projectId }) {
  const agent = agentId && db.agents.find((a) => a.id === agentId);
  const project = db.projects.find((p) => p.id === (agent?.projectId || projectId));
  return agent?.cwd || project?.path || null;
}

/** JSON endpoints. Returns true when the request was answered. */
async function api(req, res, url) {
  const route = `${req.method} ${url.pathname}`;
  if (route === 'GET /api/subscriptions') {
    const { changed, ...status } = await subscriptionStatus();
    if (changed) broadcastMeta();
    return json(res, 200, status), true;
  }
  // Signing in to Claude Code again: start it, hand it the code from the page, or drop it.
  if (route === 'POST /api/claude/login' || route === 'POST /api/claude/login/code' || route === 'DELETE /api/claude/login') {
    try {
      let answer = { state: 'idle' };
      if (req.method === 'DELETE') claudeLogin.cancel();
      else if (url.pathname.endsWith('/code')) answer = await claudeLogin.code((await readBody(req))?.code);
      else {
        if ((await readBody(req))?.restart) claudeLogin.cancel();
        answer = await claudeLogin.start();
      }
      forgetSubscriptionStatus();
      return json(res, 200, answer), true;
    } catch (error) {
      if (error instanceof BadRequest) throw error;
      return json(res, 400, { error: error.message }), true;
    }
  }
  if (route === 'GET /api/remote') return json(res, 200, { ...(await remoteStatus(PORT)), port: PORT }), true;
  if (route === 'POST /api/remote') {
    const body = await readBody(req);
    return json(res, 200, { ...(await setRemote(PORT, !!body.on)), port: PORT }), true;
  }
  if (route === 'GET /api/fleet') return json(res, 200, fleetHere()), true;
  if (route === 'GET /api/fleet/others') return json(res, 200, await fleetEverywhere()), true;
  if (route === 'GET /api/hosts') return json(res, 200, await tailnetHosts(PORT, url.searchParams.has('fresh'))), true;
  if (route === 'GET /api/changes') {
    const dir = dirFor({ agentId: url.searchParams.get('agentId'), projectId: url.searchParams.get('projectId') });
    if (!dir) return json(res, 404, { error: t('That project does not exist') }), true;
    return json(res, 200, await changes(dir)), true;
  }
  if (route === 'GET /api/history') {
    const project = db.projects.find((p) => p.id === url.searchParams.get('projectId'));
    if (!project) return json(res, 404, { error: t('That project does not exist') }), true;
    const byId = new Map(db.agents.filter((a) => a.sessionId).map((a) => [a.sessionId, a]));
    const sessions = (await sessionsFor(project.path).catch(() => [])).map((s) => {
      const a = byId.get(s.sessionId);
      return { ...s, agentId: a?.id || null, archived: !!a?.archived, title: a?.title || s.title };
    });
    return json(res, 200, { entries: await readHistory(project.id), sessions, logToRepo: !!project.logToRepo, repoFile: REPO_LOG }), true;
  }
  if (route === 'GET /api/usage') return json(res, 200, readUsage()), true;
  if (route === 'GET /api/machine') return json(res, 200, { ...(await machineStatus()), desktop: EMBEDDED }), true;
  if (route === 'GET /api/machine/processes') return json(res, 200, { processes: await topProcesses() }), true;
  if (route === 'POST /api/machine/power') {
    const body = await readBody(req);
    const error = await power(String(body.action || ''), body.confirm);
    return json(res, error ? 400 : 200, error ? { error } : { ok: true }), true;
  }
  if (route === 'GET /api/machine/update') {
    const agentsRunning = [...runtimes.values()].filter((rt) => rt.running).length;
    return json(res, 200, await updateStatus({ embedded: EMBEDDED, check: url.searchParams.has('check'), agentsRunning })), true;
  }
  if (route === 'POST /api/machine/update') {
    const body = await readBody(req);
    const error = startUpdate({ embedded: EMBEDDED, confirm: body.confirm, only: body.only === 'restart' ? 'restart' : '', port: PORT, shutdown });
    return json(res, error ? 400 : 200, error ? { error } : { ok: true }), true;
  }
  if (route === 'GET /api/files') {
    try {
      return json(res, 200, await listFiles(url.searchParams.get('path') || '')), true;
    } catch (err) {
      return json(res, 400, { error: listError(err) }), true;
    }
  }
  if (route === 'GET /api/files/download') {
    if (!(await sendFile(res, url.searchParams.get('path')))) json(res, 404, { error: t('That file no longer exists') });
    return true;
  }
  if (route === 'POST /api/files/upload') {
    // The body is the file itself and goes straight to disk.
    const made = await receiveFile(req, url.searchParams.get('dir'), url.searchParams.get('name'));
    return json(res, made.error ? 400 : 200, made), true;
  }
  if (route === 'POST /api/files/mkdir') {
    const body = await readBody(req);
    const made = await makeFolder(body.dir, body.name);
    return json(res, made.error ? 400 : 200, made), true;
  }
  if (route === 'GET /api/mcp') return json(res, 200, { ...mcpConfig(), url: `http://127.0.0.1:${PORT}/mcp`, activity: mcpActivity() }), true;
  if (route === 'POST /api/mcp') {
    mcpEnable(!!(await readBody(req)).enabled);
    return json(res, 200, { ok: true }), true;
  }
  if (route === 'POST /api/mcp/rotate') {
    mcpRotate();
    return json(res, 200, { ok: true }), true;
  }
  // Agents that are not Claude Code: Hermes and Grok Bot.
  if (route === 'GET /api/external') return json(res, 200, { hermes: await hermesStatus(), grok: await grokStatus() }), true;
  if (route === 'GET /api/external/hermes/gateway') return json(res, 200, { text: await hermesGatewayText() }), true;
  if (route === 'POST /api/external/hermes/gateway') {
    const made = await hermesGateway(String((await readBody(req)).action || ''));
    return json(res, made.error ? 400 : 200, made), true;
  }
  if (route === 'GET /api/external/hermes/logs') {
    const made = await hermesLogs(url.searchParams.get('lines'));
    return json(res, made.error ? 400 : 200, made), true;
  }
  if (route === 'GET /api/external/hermes/chat') return json(res, 200, hermesChat()), true;
  if (route === 'POST /api/external/hermes/chat') {
    // Room for a few images: the page shrinks each one before sending.
    const body = await readBody(req, 10 << 20);
    await hermesSay(body.text, saveImages(Array.isArray(body.images) ? body.images.slice(0, 4) : []), res);
    return true;
  }
  if (route === 'POST /api/external/hermes/reset') {
    hermesReset();
    return json(res, 200, { ok: true }), true;
  }
  if (route === 'POST /api/external/grok/config') {
    const error = grokConfig(await readBody(req));
    return json(res, error ? 400 : 200, error ? { error } : { ok: true }), true;
  }
  if (route === 'POST /api/external/grok/open') {
    const error = await grokOpen((await readBody(req)).text);
    return json(res, error ? 400 : 200, error ? { error } : { ok: true }), true;
  }
  if (route === 'GET /api/screen') return json(res, 200, await screenStatus()), true;
  if (route === 'POST /api/screen/credentials') return json(res, 200, { password: savedPassword() }), true;
  if (route === 'POST /api/screen/password') {
    const body = await readBody(req);
    savePassword(body.password);
    return json(res, 200, { ok: true }), true;
  }
  if (route === 'GET /api/push/key') return json(res, 200, { key: pushKey() }), true;
  if (route === 'POST /api/push/subscribe') {
    const body = await readBody(req);
    const error = subscribe(body.subscription, req.headers['user-agent'] || '');
    if (error) pushLog(t('subscription rejected · {agent}', { agent: req.headers['user-agent'] || '' }));
    if (error) return json(res, 400, { error }), true;
    if (!body.welcome) return json(res, 200, { ok: true }), true;
    // A first notification right away shows the device that it works.
    const sent = await notify({ title: t('Notifications turned on'), body: t('You will be told here when an agent needs you or finishes.'), tag: 'puente', url: '/' }, new Set(), body.subscription.endpoint);
    return json(res, 200, { ok: true, sent }), true;
  }
  if (route === 'POST /api/push/report') {
    // A device that could not turn notifications on says where it got stuck.
    const body = await readBody(req);
    pushLog(t('the device could not: {step} · {error} · {agent}', { step: body.step, error: body.error, agent: req.headers['user-agent'] || '' }));
    return json(res, 200, { ok: true }), true;
  }
  if (route === 'POST /api/push/unsubscribe') {
    const body = await readBody(req);
    unsubscribe(String(body.endpoint || ''));
    return json(res, 200, { ok: true }), true;
  }
  if (route === 'POST /api/project/new') {
    // A project that does not exist yet: make its folder, start its repo and open a first agent in it.
    const body = await readBody(req);
    const name = String(body.name || '').trim();
    if (!name || name.length > 80 || name.startsWith('.') || /[\\/:\0]/.test(name)) return json(res, 400, { error: t('That name will not work for a folder') }), true;
    const parent = path.resolve(String(body.parent || ''));
    const parentStat = await fsp.stat(parent).catch(() => null);
    if (!body.parent || !parentStat?.isDirectory()) return json(res, 400, { error: t('The folder where it would be created does not exist') }), true;
    if (!db.workspaces.some((w) => w.id === body.workspaceId)) return json(res, 400, { error: t('That workspace no longer exists') }), true;
    const dir = path.join(parent, name);
    try {
      await fsp.mkdir(dir);
    } catch (err) {
      const why = err.code === 'EEXIST' ? t('A folder with that name already exists there') : err.code === 'EACCES' || err.code === 'EPERM' ? t('No permission to create folders there') : t('Could not create the folder');
      return json(res, 400, { error: why }), true;
    }
    let warning = '';
    if (body.git && !(await git(dir, ['init', '-q'])).ok) warning = t('The folder was created, but git could not start the repository');
    const project = { id: uid(), workspaceId: body.workspaceId, name, path: dir, git: null, trusted: true };
    db.projects.push(project);
    const agent = newAgent(project);
    broadcastMeta();
    refreshGit(project);
    return json(res, 200, { projectId: project.id, agentId: agent.id, path: dir, warning }), true;
  }
  if (url.pathname.startsWith('/api/memory') || url.pathname.startsWith('/api/skills')) {
    // What the agents are told before any message, and the skills within their reach.
    const body = req.method === 'POST' ? await readBody(req) : {};
    const projectId = String((req.method === 'POST' ? body.projectId : url.searchParams.get('projectId')) || '');
    const project = projectId ? db.projects.find((p) => p.id === projectId) : null;
    try {
      if (projectId && !project) throw Object.assign(new Error(t('That project no longer exists')), { code: 404 });
      if (route === 'GET /api/memory') return json(res, 200, { rules: { all: rulesOf(''), own: project ? rulesOf(rulesKey(project)) : '' }, files: await listMemory(project), home: os.homedir() }), true;
      if (route === 'POST /api/memory/rules') return json(res, 200, { text: await saveRules(rulesKey(project), body.text) }), true;
      if (route === 'GET /api/memory/file') return json(res, 200, await readMemory(url.searchParams.get('id'), project)), true;
      if (route === 'POST /api/memory/file') return json(res, 200, await writeMemory(body.id, project, body.text, body.mtime)), true;
      if (route === 'POST /api/memory/file/delete') return await deleteMemory(body.id, project), json(res, 200, { ok: true }), true;
      if (route === 'GET /api/skills') return json(res, 200, await listSkills()), true;
      if (route === 'GET /api/skills/read') return json(res, 200, await readSkill(url.searchParams.get('name'))), true;
      if (route === 'POST /api/skills/save') return json(res, 200, await writeSkill(body.name, body.text, body.mtime)), true;
      if (route === 'POST /api/skills/connect') return await connectSkill(body.name, body.engine, !!body.on), json(res, 200, { ok: true }), true;
      if (route === 'POST /api/skills/new') return json(res, 200, { name: await createSkill(body) }), true;
      if (route === 'POST /api/skills/remove') return await removeSkill(body.name), json(res, 200, { ok: true }), true;
      if (route === 'POST /api/skills/install') return json(res, 200, await installSkills(body.source, body.names)), true;
    } catch (err) {
      // What these modules refuse comes with a number; anything else is the disk saying no.
      if (typeof err.code !== 'number') console.error('[memory]', err);
      return json(res, typeof err.code === 'number' ? err.code : 400, { error: typeof err.code === 'number' ? err.message : t('Could not do that on this machine: {why}', { why: err.code || err.message }) }), true;
    }
  }
  if (route === 'GET /api/github/repos') {
    // The account's repositories, each with where it already is on this machine, if it is.
    const paths = new Set(db.projects.map((p) => p.path));
    const [list, local] = await Promise.all([githubRepos(url.searchParams.has('fresh')), reposByRemote(paths).catch(() => new Map())]);
    const repos = list.repos.map((r) => {
      const at = local.get(r.slug.toLowerCase()) || '';
      return { ...r, local: at, added: paths.has(at) };
    });
    return json(res, 200, { repos, error: list.error || '', home: os.homedir() }), true;
  }
  if (route === 'POST /api/github/clone') {
    // A repository that is not on this machine: clone it and open a first agent in it.
    const body = await readBody(req);
    if (!db.workspaces.some((w) => w.id === body.workspaceId)) return json(res, 400, { error: t('That workspace no longer exists') }), true;
    const made = await cloneRepo(body.repo, body.parent);
    if (made.error) return json(res, 400, { error: made.error }), true;
    let project = db.projects.find((p) => p.path === made.path);
    if (!project) {
      project = { id: uid(), workspaceId: body.workspaceId, name: path.basename(made.path), path: made.path, git: null, trusted: false };
      db.projects.push(project);
    }
    const agent = newAgent(project);
    broadcastMeta();
    refreshGit(project);
    return json(res, 200, { projectId: project.id, agentId: agent.id, path: made.path }), true;
  }
  if (route === 'GET /api/recents') {
    return json(res, 200, { folders: await recentFolders(new Set(db.projects.map((p) => p.path))) }), true;
  }
  if (route === 'GET /api/find') {
    return json(res, 200, await findFolders(url.searchParams.get('q'), new Set(db.projects.map((p) => p.path)))), true;
  }
  if (route === 'POST /api/open') {
    const body = await readBody(req);
    const dir = dirFor(body);
    if (!dir) return json(res, 404, { error: t('That project does not exist') }), true;
    const error = await openOnHost(dir, body.target);
    return json(res, error ? 400 : 200, error ? { error } : { ok: true }), true;
  }
  if (req.method === 'GET' && url.pathname.startsWith('/api/upload/')) {
    const file = uploadPath(url.pathname.slice('/api/upload/'.length));
    const stat = file && (await fsp.stat(file).catch(() => null));
    if (!stat) return json(res, 404, { error: t('Not found') }), true;
    const image = MIME[path.extname(file)]?.startsWith('image/') && !path.basename(file).includes('-');
    // Only the images Puente made itself are shown. Anything a person attached is handed over as a download: a page or a drawing with script, opened here, would act as Puente.
    const head = image
      ? { 'content-type': MIME[path.extname(file)] }
      : { 'content-type': 'application/octet-stream', 'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(path.basename(file).replace(/^[a-z0-9]+-/, ''))}`, 'x-content-type-options': 'nosniff' };
    res.writeHead(200, { ...head, 'cache-control': 'private, max-age=31536000, immutable' });
    fs.createReadStream(file).pipe(res);
    return true;
  }
  return false;
}

/** A request that cannot be understood: answered with this status instead of the server's own failure. */
class BadRequest extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

/** Is `file` the folder `dir` or something inside it? A sibling whose name merely starts the same is not. */
const inside = (dir, file) => file === dir || file.startsWith(dir.endsWith(path.sep) ? dir : dir + path.sep);

/**
 * Whatever one request does wrong ends in an answer to that request. Nothing
 * it throws, at any point, reaches the process: a single malformed line from
 * anyone who can reach the port would otherwise stop every agent.
 */
const server = http.createServer((req, res) => {
  handleRequest(req, res).catch((err) => {
    const status = err instanceof BadRequest ? err.status : 500;
    if (status === 500) console.error('[http]', req.method, req.url, err);
    if (res.headersSent) return res.destroy();
    try {
      json(res, status, { error: status === 500 ? t('Something went wrong on the server') : err.message });
    } catch {
      res.destroy();
    }
  });
});

async function handleRequest(req, res) {
  if (!(await hostAllowed(req.headers.host))) {
    res.writeHead(403, { 'content-type': 'text/plain' });
    return res.end('Host not allowed. Add it to PUENTE_ALLOWED_HOSTS.');
  }
  // The request line is whatever the other side typed: "//" is not a URL and "/%" is not a path.
  let url;
  let pathname;
  try {
    url = new URL(req.url, 'http://x');
    pathname = decodeURIComponent(url.pathname);
  } catch {
    throw new BadRequest('Malformed URL');
  }
  if (url.pathname.startsWith('/bridge/')) {
    // Only the Codex processes this server started know the token, and only from this machine.
    if (req.headers.origin) return json(res, 403, { error: 'origin' });
    // The question a Codex hook asks before a change, in the name of whichever agent that Codex works for.
    const asking = /^\/bridge\/([^/]+)\/guard$/.exec(url.pathname);
    if (asking) {
      const who = db.agents.find((a) => a.id === asking[1] && !a.archived);
      return handleGuard(req, res, who ? runtime(who.id) : null);
    }
    const agent = db.agents.find((a) => a.id === url.pathname.slice('/bridge/'.length) && (a.engine === 'codex' || a.engine === 'antigravity'));
    return handleBridge(req, res, agent ? runtime(agent.id) : null).catch((err) => {
      console.error('[bridge]', err);
      if (!res.headersSent) json(res, 500, { error: t('Something went wrong on the server') });
    });
  }
  if (url.pathname === '/mcp') {
    // Other programs, not browsers: their own Bearer token instead of the cookie. A web page has no business here.
    if (req.headers.origin && !sameOrigin(req)) return json(res, 403, { error: 'origin' });
    return handleMcp(req, res, mcpSurface).catch((err) => {
      console.error('[mcp]', err);
      if (!res.headersSent) json(res, 500, { error: t('Something went wrong on the server') });
    });
  }
  if (url.pathname === GLASSES_PATH || url.pathname === GLASSES_MODELS) {
    // The Even app, not a browser: its own Bearer token, as with MCP.
    if (req.headers.origin) return json(res, 403, { error: 'origin' });
    return handleGlasses(req, res, glassesSurface).catch((err) => {
      console.error('[glasses]', err);
      if (!res.headersSent) json(res, 500, { error: t('Something went wrong on the server') });
    });
  }
  if (TOKEN && url.searchParams.get('token')) {
    const given = url.searchParams.get('token');
    if (sameToken(given)) {
      // Back to the page without the token, and nothing that keeps it: not a cache, not a Referer.
      res.writeHead(302, { 'set-cookie': `puente_token=${encodeURIComponent(given)}; Path=/; HttpOnly; SameSite=Strict; Max-Age=31536000`, location: '/', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' });
      return res.end();
    }
  }
  if (!tokenOk(req)) {
    res.writeHead(401, { 'content-type': 'text/plain; charset=utf-8' });
    return res.end(t('The access token is missing. Open /?token=YOUR_TOKEN once on this device.'));
  }
  if (url.pathname === '/api/health') return json(res, 200, { ok: true, app: 'puente' });
  if (url.pathname.startsWith('/api/') && req.method !== 'GET' && !sameOrigin(req)) return json(res, 403, { error: 'origin' });
  try {
    const handled = await api(req, res, url);
    if (handled) return;
  } catch (err) {
    if (err instanceof BadRequest) throw err;
    console.error('[api]', url.pathname, err);
    if (res.headersSent) return res.destroy();
    return json(res, 500, { error: err?.message || t('Something went wrong on the server') });
  }
  if (url.pathname === '/api/fs') {
    try {
      return json(res, 200, await listDirs(url.searchParams.get('path') || ''));
    } catch (err) {
      return json(res, 400, { error: err.code === 'EACCES' ? t('No permission to read that folder') : t('Could not open that folder') });
    }
  }
  if (req.method !== 'GET') return json(res, 405, { error: 'method' });
  // Static files, falling back to the app shell.
  let file = path.normalize(path.join(DIST, pathname));
  if (!inside(DIST, file)) file = path.join(DIST, 'index.html');
  let stat = await fsp.stat(file).catch(() => null);
  if (!stat || stat.isDirectory()) {
    file = path.join(DIST, 'index.html');
    stat = await fsp.stat(file).catch(() => null);
  }
  if (!stat) {
    res.writeHead(503, { 'content-type': 'text/plain; charset=utf-8' });
    return res.end(t('The interface is not built. Run: npm run build'));
  }
  const ext = path.extname(file);
  res.writeHead(200, {
    'content-type': MIME[ext] || 'application/octet-stream',
    'cache-control': file.includes(`${path.sep}assets${path.sep}`) ? 'public, max-age=31536000, immutable' : 'no-cache',
    ...(ext === '.html' ? { 'content-security-policy': `${frameAncestors()}; img-src 'self' data: blob:`, 'referrer-policy': 'same-origin' } : {}),
  });
  fs.createReadStream(file).on('error', () => res.destroy()).pipe(res);
}

frameAncestors(); // learn the tailnet's name before the first page is asked for
access.refresh(); // and this machine's own name on it

// Uploads can take longer than Node's default limit for receiving one request.
server.requestTimeout = 0;

const screens = new WebSocketServer({ noServer: true, maxPayload: 64 << 20 });
const wss = new WebSocketServer({ noServer: true, maxPayload: 64 << 20 });

server.on('upgrade', async (req, socket, head) => {
  const refuse = () => {
    socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
    socket.destroy();
  };
  socket.on('error', () => {});
  // The path alone decides which socket this is; a request line that is not a URL is neither.
  let where = '';
  try {
    where = new URL(req.url, 'http://x').pathname;
  } catch {
    return refuse();
  }
  const toScreen = where === '/vnc';
  let allowed = false;
  try {
    // Both sockets, the console's and the screen's, open only for a page this Puente served, addressed by one of its own names.
    allowed = (where === '/ws' || toScreen) && sameOrigin(req) && tokenOk(req) && (await hostAllowed(req.headers.host));
  } catch (err) {
    console.error('[upgrade]', err);
  }
  if (!allowed) return refuse();
  // The screen has its own socket: raw VNC bytes, not Puente's messages.
  if (toScreen) return screens.handleUpgrade(req, socket, head, (ws) => bridge(ws));
  wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
});

wss.on('connection', (ws, req) => {
  ws.agent = req.headers['user-agent'] || '';
  // Opened on this same machine by its own address, not through the tailnet (Tailscale Serve also arrives from loopback, but with the tailnet's name).
  ws.local = ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress) && /^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/.test(req.headers.host || '');
  if (/iPhone|iPad|Android|Mobile/.test(ws.agent)) pushLog(t('a phone or tablet connected · {agent}', { agent: ws.agent }));
  clients.add(ws);
  ws.sub = null;
  ws.alive = true;
  ws.on('pong', () => (ws.alive = true));
  // The channels are read first: a damaged one adds a notice, and the notices go in this same message.
  const channels = channelViews(db.projects.map((p) => p.id));
  send(ws, { t: 'hello', ...meta(), channels, notices: storeNotices() });
  ws.on('message', async (raw) => {
    let msg;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      return;
    }
    const fn = handlers[msg.t];
    if (!fn) return;
    try {
      await fn(ws, msg);
    } catch (err) {
      console.error(`[ws] ${msg.t} failed`, err);
      send(ws, { t: 'error', message: err?.message || t('Something went wrong on the server') });
    }
  });
  ws.on('close', () => {
    clients.delete(ws);
    for (const [id, fn] of ws.terms || []) detachTerminal(id, fn);
  });
});

setInterval(() => {
  for (const ws of clients) {
    if (!ws.alive) {
      ws.terminate();
      continue;
    }
    ws.alive = false;
    ws.ping();
  }
  const now = Date.now();
  for (const rt of runtimes.values()) rt.reapIfIdle(now);
}, 30_000);

setInterval(() => clients.size && refreshAllGit(), 60_000);


// ---- the AI Micro ------------------------------------------------------------
// A macro pad on this machine: a light per project and keys for the agents.
// Off until ~/.puente/micro.json says { "enabled": true }. See docs/micro.md.

/** The desktop window, when it is the one showing Puente. Only it follows the pad. */
const desktopClients = () => [...clients].filter((ws) => ws.readyState === 1 && ws.local && /Electron/.test(ws.agent || ''));
const toDesktop = (msg) => {
  for (const ws of desktopClients()) send(ws, { t: 'micro', ...msg });
};
let microFront = () => {};
/** The desktop shell tells Puente how to bring its window forward. */
export const onMicroFront = (fn) => {
  microFront = typeof fn === 'function' ? fn : () => {};
};

const microSurface = {
  agents: () => publicAgents(),
  projects: () => db.projects,
  models: () => db.models,
  viewing() {
    const ws = desktopClients().find((c) => c.visible) || null;
    return ws ? { agentId: ws.sub, visible: true } : null;
  },
  select: (agentId) => toDesktop({ do: 'select', agentId }),
  board: (projectId) => toDesktop({ do: 'board', projectId }),
  overview: () => toDesktop({ do: 'overview' }),
  changes: (agentId) => toDesktop({ do: 'changes', agentId }),
  compose: () => toDesktop({ do: 'compose' }),
  notify: (text) => toDesktop({ do: 'toast', text }),
  send: () => toDesktop({ do: 'send' }),
  front: () => microFront(),
  permission: (agentId, requestId, decision) => runtime(agentId)?.resolvePermission(requestId, decision === 'deny' ? 'deny' : 'allow'),
  interrupt: (agentId) => runtime(agentId)?.interrupt(),
  compact: (agentId) => runtime(agentId)?.send('/compact'),
  setEffort: (agentId, effort) => runtime(agentId)?.setEffort(effort),
  async createAgent(projectId, { worktree }) {
    let id = null;
    let error = null;
    const capture = { readyState: 1, send: (text) => {
      const m = JSON.parse(text);
      if (m.t === 'created' && m.kind === 'agent') id = m.id;
      if (m.t === 'error') error = m.message;
    } };
    await handlers.createAgent(capture, { projectId, worktree: !!worktree });
    if (error) {
      hub.error(error);
      throw new Error(error);
    }
    return id;
  },
};

micro = startMicroFor({ surface: microSurface, home: HOME });
function microChanged() {
  micro.changed();
}

/** Stop every agent process and write state to disk. */
export function shutdown() {
  micro.stop();
  for (const rt of runtimes.values()) rt.stop();
  killAllTerminals();
  claudeLogin.cancel();
  flush();
  server.close();
}

if (!EMBEDDED) {
  const exit = () => {
    shutdown();
    process.exit(0);
  };
  process.on('SIGINT', exit);
  process.on('SIGTERM', exit);
}

/** Resolves with the port once the server is listening. */
export const ready = new Promise((resolve, reject) => {
  server.once('error', (err) => {
    if (EMBEDDED) return reject(err);
    console.error(err.code === 'EADDRINUSE' ? `Port ${PORT} is already in use. Is Puente already open?` : err);
    process.exit(1);
  });
  // Reachable from other machines and no token: anyone on that network could run commands here.
  const refusal = startupRefusal({ bindHost: HOST, token: TOKEN });
  if (refusal) {
    if (EMBEDDED) return reject(new Error(refusal));
    console.error(refusal);
    process.exit(1);
  }
  server.listen(PORT, HOST, () => {
    refreshAllGit();
    console.log(`Puente at http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}`);
    resolve(PORT);
  });
});

export const agentCounts = () => {
  const counts = { working: 0, attention: 0 };
  for (const a of publicAgents()) {
    if (a.status === 'thinking' || a.status === 'working') counts.working++;
    else if (a.status !== 'idle') counts.attention++;
  }
  return counts;
};
