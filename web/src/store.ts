// Client state: one store fed by the server's WebSocket.
import { useSyncExternalStore } from 'react';
import { beat } from './pulse';

export type Status = 'idle' | 'thinking' | 'working' | 'waiting' | 'blocked' | 'done';

export type PermissionRequest = {
  id: string;
  toolName: string;
  input: Record<string, any>;
  title: string;
  description: string;
  reason: string;
  blockedPath: string;
  canAlways: boolean;
  alwaysLabel: string;
  ts: number;
};

export type Agent = {
  id: string;
  projectId: string;
  title: string;
  model: string;
  resolvedModel?: string;
  effort: string | null;
  permissionMode: string;
  sessionId: string | null;
  /** Absent for Claude Code agents. */
  engine?: 'codex' | 'antigravity';
  /** What it used on the engines it ran on before being moved to this one, by plan. */
  past?: Partial<Record<'claude' | 'chatgpt' | 'google', { usd: number; tokens: number }>>;
  /** The agent that started this one, when it was not a person. */
  parentId?: string;
  /** Tokens this agent has used on its own plan: ChatGPT for a Codex agent, Claude otherwise. */
  tokens?: number;
  /** What a Codex agent's tokens would cost at API prices. An estimate: Codex reports no price. */
  tokensUsd?: number;
  /** Tokens a Claude Code agent spent on Codex, when asked to use it, and their estimated price. */
  codexTokens?: number;
  codexUsd?: number;
  /** Tokens a Codex agent's consultations with Claude Code used. */
  claudeTokens?: number;
  /** What a Codex agent's consultations with Claude Code cost, on the Claude plan. */
  claudeCostUsd?: number;
  avatar: Avatar;
  costUsd: number;
  context: { used: number; max: number; pct: number; parts?: { name: string; tokens: number }[] } | null;
  worktree?: { path: string; branch: string };
  cwd?: string;
  archived?: boolean;
  summary?: string;
  error?: string | null;
  status: Status;
  running: boolean;
  live: boolean;
  activity: string;
  turnStartedAt: number;
  pending: PermissionRequest[];
  createdAt: number;
  updatedAt: number;
};

export type Project = { id: string; workspaceId: string; name: string; path: string; git: { branch: string; dirty: number } | null; pinned?: boolean; logToRepo?: boolean };
export type Workspace = { id: string; name: string };
export type Model = { value: string; name: string; description: string; efforts: string[] };
export type Limit = { key: string; utilization: number; resetsAt: number; status: string };

export type Item = {
  id: string;
  ts: number;
  kind: 'user' | 'assistant' | 'thinking' | 'tool' | 'system' | 'result';
  text?: string;
  images?: string[];
  /** Files sent with the message: the name on the server, what the person called it, and its size. */
  files?: { name: string; label: string; size: number }[];
  /** Who wrote a user message when it was not a person in Puente. */
  via?: string;
  streaming?: boolean;
  tone?: 'info' | 'error';
  name?: string;
  toolUseId?: string;
  input?: Record<string, any>;
  status?: 'running' | 'ok' | 'error' | 'denied';
  result?: string;
  answers?: Record<string, string>;
  children?: string[];
  childCount?: number;
  durationMs?: number;
  costUsd?: number;
  /** Tokens of a turn, for engines that report no cost. */
  tokens?: { input: number; output: number };
  turns?: number;
};

export type Command = { name: string; description: string; hint: string };
/** What an agent has said it is working on, so the others in its project stay off it. */
export type ChannelClaim = { id: string; agentId: string; name: string; what: string; paths: string[]; ts: number };
/** One line of a project's channel: a note, a claim, a release, or a file changed under someone else's claim. */
export type ChannelPost = {
  id: string;
  ts: number;
  /** A note, a claim, a release, Puente stopping an agent, or a file changed under someone else's claim. */
  kind: 'post' | 'claim' | 'release' | 'blocked' | 'collision';
  /** Who wrote or did it. Null for the person, and for a collision (see byId). */
  agentId: string | null;
  name: string;
  text: string;
  paths?: string[];
  by?: string;
  byId?: string;
  holderId?: string;
  holder?: string;
  what?: string;
  why?: 'claim' | 'busy' | 'refused';
};
export type Channel = { claims: ChannelClaim[]; posts: ChannelPost[] };

/** A model Codex offers this account, as its CLI last listed them. */
export type CodexModel = { value: string; name: string; description: string };

export type Modal = { kind: 'add' } | { kind: 'remote' } | { kind: 'mcp' } | { kind: 'subscriptions' } | { kind: 'palette' } | { kind: 'sessions'; projectId: string } | { kind: 'changes'; agentId?: string; projectId?: string } | { kind: 'history'; projectId: string } | null;
export type SessionInfo = { sessionId: string; title: string; lastModified: number; branch: string };

/** `trouble`: why Hermes could not answer the last message, when Puente knows. Absent on a Puente from before it existed. */
export type HermesStatus = { installed: boolean; apiEnabled: boolean; apiKey: boolean; apiUp: boolean; gateway: 'up' | 'down' | 'unknown'; busy: boolean; trouble?: '' | 'no-model' };
export type GrokStatus = { installed: boolean; running: boolean; botId: string };
export type External = { hermes: HermesStatus; grok: GrokStatus };

/** One of the person's computers on the tailnet. `url` is where its Puente answers, when it has one running. */
/** How an agent looks: a plush bot picked at random when it is created (server/avatars.mjs). */
export type Avatar = {
  color: string;
  type?: string;
  face?: 'eyes' | 'mouth';
  shading?: 'fabric' | 'plastic';
  hat?: 'none' | 'beret' | 'beanie' | 'party' | 'crown';
  glasses?: 'none' | 'round' | 'square' | 'shades';
  headphones?: boolean;
  bowTie?: boolean;
  accessoryColor?: string;
  furLength?: number;
  furCurl?: number;
  seed?: number;
  /** Only from a Puente that has not been updated: the shape of the old avatars. */
  shape?: string;
};

export type TailnetHost = { name: string; system: string; self: boolean; online: boolean; url: string | null };

type Toast = { id: number; text: string };

export type State = {
  connected: boolean;
  ready: boolean;
  workspaces: Workspace[];
  projects: Project[];
  agents: Agent[];
  models: Model[] | null;
  commands: Command[] | null;
  limits: Limit[] | null;
  host: { name: string; home: string; platform: string; sep: string } | null;
  /** This machine and the person's other computers on the tailnet. Null until the server has been asked. */
  hosts: TailnetHost[] | null;
  /** The other machine whose Puente is being shown in this window, in place of this one's, and the agent to open there. */
  visiting: (TailnetHost & { agent?: string }) | null;
  /** The agents of the person's other machines, as each one's Puente reports them. Null until asked. */
  others: RemoteHost[] | null;
  /** The other engines this machine can run agents on, besides Claude Code. */
  engines: {
    codex: { available: boolean; loggedIn: boolean; models?: CodexModel[]; defaultModel?: string | null };
    /** Absent on a Puente from before it had this engine. `loggedIn` is null until its CLI has been asked. */
    antigravity?: { available: boolean; loggedIn: boolean | null; models: Model[]; tier: string };
  } | null;
  /** Each project's channel, by project id. Projects with an empty channel are absent. */
  channels: Record<string, Channel>;
  items: Record<string, Item[]>;
  workspaceId: string | null;
  agentId: string | null;
  collapsed: Record<string, boolean>;
  toasts: Toast[];
  sessions: { projectId: string; sessions: SessionInfo[]; error?: string } | null;
  navOpen: boolean;
  showAll: boolean;
  historyTick: number;
  modal: Modal;
  theme: 'dark' | 'light';
  notify: boolean;
  /** What the main area shows when no Claude Code agent is open: the fleet, the fleet as an office, the host machine, or one of the other agents. */
  section: 'agents' | 'office' | 'usage' | 'machine' | 'hermes' | 'grok';
  /** The project whose board is on screen, when no agent is selected. */
  boardId: string | null;
  /** The agents on this machine that are not Claude Code. Null until the server has been asked. */
  external: External | null;
  /** This device gets the server's pushes, also with Puente closed. */
  pushOn: boolean;
  /** The invitation to turn notifications on was dismissed on this device. */
  pushHintOff: boolean;
};

const saved = (() => {
  try {
    return JSON.parse(localStorage.getItem('puente') || '{}');
  } catch {
    return {};
  }
})();

let state: State = {
  connected: false,
  ready: false,
  workspaces: [],
  projects: [],
  agents: [],
  models: null,
  commands: null,
  limits: null,
  host: null,
  hosts: null,
  visiting: null,
  others: null,
  engines: null,
  channels: {},
  items: {},
  workspaceId: saved.workspaceId ?? null,
  agentId: saved.agentId ?? null,
  collapsed: saved.collapsed ?? {},
  toasts: [],
  sessions: null,
  navOpen: false,
  showAll: saved.showAll ?? false,
  historyTick: 0,
  modal: null,
  theme: saved.theme ?? 'dark',
  notify: saved.notify ?? !!(globalThis as any).puenteDesktop,
  section: ['office', 'usage', 'machine', 'hermes', 'grok'].includes(saved.section) ? saved.section : 'agents',
  boardId: null,
  external: null,
  pushOn: false,
  pushHintOff: saved.pushHintOff ?? false,
};

const listeners = new Set<() => void>();

export function set(patch: Partial<State>) {
  state = { ...state, ...patch };
  const { workspaceId, agentId, collapsed, theme, notify, showAll, pushHintOff, section } = state;
  localStorage.setItem('puente', JSON.stringify({ workspaceId, agentId, collapsed, theme, notify, showAll, pushHintOff, section }));
  listeners.forEach((l) => l());
}

export const get = () => state;

export function useStore<T>(selector: (s: State) => T): T {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => selector(state),
  );
}

// ---- connection -------------------------------------------------------------

let ws: WebSocket | null = null;
let retry = 0;
let toastId = 0;

export function toast(text: string) {
  const id = ++toastId;
  set({ toasts: [...state.toasts, { id, text }] });
  setTimeout(() => set({ toasts: state.toasts.filter((t) => t.id !== id) }), 6000);
}

export function cmd(t: string, payload: Record<string, unknown> = {}) {
  if (ws?.readyState === 1) ws.send(JSON.stringify({ t, ...payload }));
  else toast('Sin conexión con el servidor');
}

/** Like cmd, but silent when offline: for streams such as keystrokes, where a warning per message would be noise. */
export function say(t: string, payload: Record<string, unknown> = {}) {
  if (ws?.readyState === 1) ws.send(JSON.stringify({ t, ...payload }));
}

// Terminal traffic goes straight to whoever is drawing the terminal, not through the store.
const termListeners = new Set<(m: any) => void>();
export function onTerm(fn: (m: any) => void) {
  termListeners.add(fn);
  return () => {
    termListeners.delete(fn);
  };
}

function applyMeta(m: any) {
  // Archived agents live only in the project's history.
  const patch: Partial<State> = { workspaces: m.workspaces, projects: m.projects, agents: m.agents.filter((a: Agent) => !a.archived), ready: true };
  if (m.models !== undefined) patch.models = m.models;
  if (m.commands !== undefined) patch.commands = m.commands;
  if (m.limits !== undefined) patch.limits = m.limits;
  if (m.host) patch.host = m.host;
  if (m.engines) patch.engines = m.engines;
  if (m.channels) patch.channels = m.channels;
  if (!m.workspaces.some((w: Workspace) => w.id === state.workspaceId)) patch.workspaceId = m.workspaces[0]?.id ?? null;
  if (state.agentId && !m.agents.some((a: Agent) => a.id === state.agentId && !a.archived)) patch.agentId = null;
  set(patch);
}

function onMessage(m: any) {
  switch (m.t) {
    case 'hello': {
      applyMeta(m);
      // A tapped notification opens Puente on the agent it was about.
      const wanted = new URLSearchParams(location.search).get('agent');
      if (wanted) history.replaceState(null, '', location.pathname);
      if (wanted && state.agents.some((a) => a.id === wanted)) selectAgent(wanted);
      else if (state.agentId) cmd('sub', { agentId: state.agentId });
      break;
    }
    case 'meta':
      applyMeta(m);
      break;
    case 'agent': {
      const exists = state.agents.some((a) => a.id === m.agent.id);
      if (m.agent.archived) set({ agents: state.agents.filter((a) => a.id !== m.agent.id) });
      else set({ agents: exists ? state.agents.map((a) => (a.id === m.agent.id ? m.agent : a)) : [...state.agents, m.agent] });
      break;
    }
    case 'project':
      set({ projects: state.projects.map((p) => (p.id === m.project.id ? m.project : p)) });
      break;
    case 'models':
      set({ models: m.models, ...(m.commands ? { commands: m.commands } : {}) });
      break;
    case 'limits':
      set({ limits: m.limits });
      break;
    case 'items':
      set({ items: { ...state.items, [m.agentId]: m.items } });
      break;
    case 'item': {
      const list = state.items[m.agentId] || [];
      const i = list.findIndex((x) => x.id === m.item.id);
      const next = i >= 0 ? list.map((x, j) => (j === i ? m.item : x)) : [...list, m.item];
      set({ items: { ...state.items, [m.agentId]: next } });
      break;
    }
    case 'itemRemoved': {
      const list = state.items[m.agentId] || [];
      set({ items: { ...state.items, [m.agentId]: list.filter((x) => x.id !== m.itemId) } });
      break;
    }
    case 'delta': {
      beat(m.agentId, m.text.length);
      const list = state.items[m.agentId];
      if (!list) break;
      set({ items: { ...state.items, [m.agentId]: list.map((x) => (x.id === m.itemId ? { ...x, text: (x.text || '') + m.text } : x)) } });
      break;
    }
    case 'created':
      if (m.kind === 'agent') selectAgent(m.id);
      else if (m.kind === 'workspace') set({ workspaceId: m.id, agentId: null });
      else if (m.kind === 'project') set({ collapsed: { ...state.collapsed, [m.id]: false } });
      break;
    case 'sessions':
      set({ sessions: { projectId: m.projectId, sessions: m.sessions, error: m.error } });
      break;
    case 'history':
      set({ historyTick: state.historyTick + 1 });
      break;
    case 'channel':
      set({ channels: { ...state.channels, [m.projectId]: m.channel } });
      break;
    case 'attention':
      notifyAttention(m.agentId, m.kind);
      break;
    case 'error':
      toast(m.message);
      break;
    default:
      if (typeof m.t === 'string' && m.t.startsWith('term.')) termListeners.forEach((fn) => fn(m));
  }
}

export function connect() {
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  ws = new WebSocket(`${proto}://${location.host}/ws`);
  ws.onopen = () => {
    retry = 0;
    set({ connected: true });
    sendPresence();
    refreshExternal();
  };
  startNotifications();
  startExternal();
  ws.onmessage = (e) => onMessage(JSON.parse(e.data));
  ws.onclose = () => {
    set({ connected: false });
    retry = Math.min(retry + 1, 6);
    setTimeout(connect, 400 * 2 ** retry);
  };
}

/** JSON request to the server. Throws with the server's message when it fails. */
export async function api<T = any>(path: string, body?: unknown): Promise<T> {
  const res = await fetch(path, body === undefined ? undefined : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'El servidor no respondió');
  return data;
}

export const openModal = (modal: Modal) => set({ modal, navOpen: false });

/** True when the browser runs on the same machine as the server. */
export const isLocal = () => ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);

// ---- the other machines --------------------------------------------------------

let hostsAt = 0;
/** Ask the server which of the person's computers are on the tailnet and which have a Puente answering. */
export function loadHosts(fresh = false) {
  // Shown inside another machine's window, this Puente offers no way further on: the bar above it is the way back.
  if (framed || (!fresh && Date.now() - hostsAt < 15_000)) return;
  hostsAt = Date.now();
  api<{ hosts: TailnetHost[] }>(`/api/hosts${fresh ? '?fresh' : ''}`).then(
    (r) => set({ hosts: r.hosts }),
    () => {},
  );
}

/** True when this Puente is itself being shown inside another machine's window. */
export const framed = window.parent !== window;

/** What to say about a machine that is not this one. */
export function hostHint(h: TailnetHost) {
  if (h.self) return 'Esta máquina';
  if (!h.online) return 'Apagada o sin conexión';
  return h.url ? 'Usarla desde aquí' : 'Encendida, pero su Puente no responde';
}

/**
 * Use another machine from this window. Each machine runs its own Puente at
 * its own tailnet address; this one stays loaded underneath, so its agents
 * keep reporting, and the other is shown over it until the person comes back.
 */
export function visitHost(h: TailnetHost, agent?: string) {
  if (!h.url) return toast(h.online ? `${h.name} está encendida, pero su Puente no responde. Ábrelo allá y activa el acceso desde tu tailnet` : `${h.name} está apagada o sin conexión`);
  set({ visiting: agent ? { ...h, agent } : h, navOpen: false, modal: null });
}

export const leaveHost = () => set({ visiting: null });

/** An agent of another machine: what a list needs to show it. Working with it happens in that machine's Puente. */
export type RemoteAgent = {
  id: string;
  title: string;
  projectId: string;
  project: string;
  workspace: string;
  engine: 'claude' | 'codex' | 'antigravity';
  status: Status;
  activity: string;
  waitingOn: string;
  summary: string;
  error: string;
  usd: number;
  avatar: Avatar;
  parentId: string | null;
  activeAt: number;
  updatedAt: number;
};
/** `note` says why a machine that is on shows no agents: its Puente is from before this list, or it did not answer. */
export type RemoteHost = TailnetHost & { agents: RemoteAgent[]; note?: 'old' | 'silent' };

let othersAt = 0;
/** Ask this machine's Puente for the agents of the person's other machines. */
export function loadOthers() {
  if (framed || Date.now() - othersAt < 5000) return;
  othersAt = Date.now();
  api<{ hosts: RemoteHost[] }>('/api/fleet/others').then(
    (r) => Array.isArray(r.hosts) && set({ others: r.hosts }),
    () => {},
  );
}

// ---- selection ---------------------------------------------------------------

export function selectAgent(agentId: string | null) {
  const agent = state.agents.find((a) => a.id === agentId);
  const project = agent && state.projects.find((p) => p.id === agent.projectId);
  set({ agentId, navOpen: false, section: 'agents', boardId: null, ...(project ? { workspaceId: project.workspaceId } : {}) });
  cmd('sub', { agentId });
}

/** Show a project's board: its agents, what each holds and what they tell each other. */
export function openBoard(projectId: string) {
  const project = state.projects.find((p) => p.id === projectId);
  set({ agentId: null, navOpen: false, section: 'agents', boardId: projectId, modal: null, ...(project ? { workspaceId: project.workspaceId } : {}) });
  cmd('sub', { agentId: null });
}

/** Show the fleet as an office: a room per project, every agent at its desk. */
export function openOffice() {
  set({ agentId: null, navOpen: false, section: 'office', boardId: null });
  cmd('sub', { agentId: null });
}

/** Show what has been used: by model, by project and over time. */
export function openUsage() {
  set({ agentId: null, navOpen: false, section: 'usage', boardId: null });
  cmd('sub', { agentId: null });
}

/** Show the host machine: its load, a terminal and its files. */
export function openMachine() {
  set({ agentId: null, navOpen: false, section: 'machine', boardId: null });
  cmd('sub', { agentId: null });
}

/** Show one of the agents that are not Claude Code. */
export function openExternal(which: 'hermes' | 'grok') {
  set({ agentId: null, navOpen: false, section: which, boardId: null });
  cmd('sub', { agentId: null });
}

/** Ask the server how Hermes and Grok Bot are doing. */
export function refreshExternal() {
  return api<External>('/api/external').then((external) => set({ external }), () => {});
}

export function selectWorkspace(workspaceId: string) {
  set({ workspaceId, agentId: null, boardId: null });
  cmd('sub', { agentId: null });
}

let watchingExternal = false;

/** Keep the other agents' state fresh while someone is looking. */
function startExternal() {
  if (watchingExternal) return;
  watchingExternal = true;
  setInterval(() => !document.hidden && state.connected && refreshExternal(), 15_000);
  document.addEventListener('visibilitychange', () => !document.hidden && refreshExternal());
}

// ---- notifications -----------------------------------------------------------
// Two ways to reach you: a notification from this page while it is open, and a
// push from the server to this device when it is not (see server/push.mjs).

let pushEndpoint: string | null = null;
let worker: ServiceWorkerRegistration | null = null;
let started = false;

const isDesktopApp = () => !!(globalThis as any).puenteDesktop;
const canPush = () => !isDesktopApp() && 'serviceWorker' in navigator && 'PushManager' in window;
const isIOS = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isInstalled = () => (navigator as any).standalone === true || matchMedia('(display-mode: standalone)').matches;

const toBytes = (b64u: string) => Uint8Array.from(atob(b64u.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const toB64u = (buf: ArrayBuffer | null) => (buf ? btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') : '');

/** Tell the server whether this device is looking at Puente, so it does not push what is already on screen. */
function sendPresence() {
  if (ws?.readyState !== 1) return;
  // What this device can do about notifications goes along, so a phone that never gets them can be diagnosed from the server.
  const can = { support: pushSupport(), permission: typeof Notification === 'undefined' ? 'sin API' : Notification.permission, installed: isInstalled(), on: state.notify, push: !!pushEndpoint };
  ws.send(JSON.stringify({ t: 'presence', visible: !document.hidden, endpoint: pushEndpoint, can }));
}

/**
 * What this device can do about notifications with Puente closed:
 * 'ready' it can subscribe, 'install' an iPhone that has to add Puente to the
 * Home Screen first, 'none' not possible here.
 */
export function pushSupport(): 'ready' | 'install' | 'none' {
  if (isDesktopApp()) return 'none';
  if (canPush()) return 'ready';
  return isIOS() && !isInstalled() ? 'install' : 'none';
}

const within = <T,>(p: Promise<T>, ms: number, what: string) => Promise.race([p, new Promise<never>((_, no) => setTimeout(() => no(new Error(what)), ms))]);

/**
 * Subscribe this device to the server's pushes. `welcome` asks for a first
 * notification as proof. Returns '' when it worked, or what went wrong.
 */
async function enablePush(welcome: boolean): Promise<string> {
  if (!canPush()) return 'este navegador no recibe avisos con la página cerrada';
  let step = 'registrar el service worker';
  try {
    worker = await navigator.serviceWorker.register('/sw.js');
    step = 'activar el service worker';
    await within(navigator.serviceWorker.ready, 10_000, 'no respondió a tiempo');
    step = 'pedir la llave al servidor';
    const { key } = await api<{ key: string }>('/api/push/key');
    step = 'suscribir el dispositivo';
    let sub = await worker.pushManager.getSubscription();
    // A subscription made with another server key cannot be reused.
    if (sub && toB64u(sub.options.applicationServerKey) !== key) {
      await sub.unsubscribe();
      sub = null;
    }
    sub ??= await within(worker.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: toBytes(key) }), 20_000, 'el servicio de avisos no respondió a tiempo');
    step = 'guardar la suscripción en el servidor';
    const saved = await api<{ sent?: number }>('/api/push/subscribe', { subscription: sub.toJSON(), welcome });
    pushEndpoint = sub.endpoint;
    set({ pushOn: true });
    sendPresence();
    if (welcome && saved.sent === 0) return 'el servicio de avisos rechazó el envío de prueba';
    return '';
  } catch (err: any) {
    const error = `${step}: ${err?.name && err.name !== 'Error' ? err.name + ' ' : ''}${err?.message || err}`;
    api('/api/push/report', { step, error }).catch(() => {});
    return error;
  }
}

async function disablePush() {
  const endpoint = pushEndpoint;
  pushEndpoint = null;
  set({ pushOn: false });
  sendPresence();
  try {
    const sub = await (worker ?? (await navigator.serviceWorker?.getRegistration()))?.pushManager.getSubscription();
    const gone = sub?.endpoint || endpoint;
    if (gone) await api('/api/push/unsubscribe', { endpoint: gone });
    await sub?.unsubscribe();
  } catch {
    // the server forgets a dead subscription on its own
  }
}

function startNotifications() {
  if (started) return;
  started = true;
  document.addEventListener('visibilitychange', sendPresence);
  navigator.serviceWorker?.addEventListener('message', (e) => {
    if (e.data?.t !== 'open') return;
    const id = new URL(e.data.url, location.origin).searchParams.get('agent');
    if (id && state.agents.some((a) => a.id === id)) selectAgent(id);
  });
  // Notifications were turned on here before: keep the subscription current.
  if (state.notify && typeof Notification !== 'undefined' && Notification.permission === 'granted') enablePush(false);
}

function notifyAttention(agentId: string, kind: string) {
  const viewing = agentId === state.agentId && !document.hidden;
  if (viewing || !state.notify || typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
  // With the page out of sight, the push to this device says it.
  if (pushEndpoint && document.hidden) return;
  const agent = state.agents.find((a) => a.id === agentId);
  if (!agent) return;
  const project = state.projects.find((p) => p.id === agent.projectId);
  const what = kind === 'waiting' ? 'necesita tu respuesta' : kind === 'blocked' ? 'se detuvo con un error' : 'terminó';
  const title = `${agent.title} ${what}`;
  try {
    const n = new Notification(title, { body: project?.name, tag: agentId });
    n.onclick = () => {
      window.focus();
      selectAgent(agentId);
    };
  } catch {
    // Phones only allow notifications through the service worker.
    worker?.showNotification(title, { body: project?.name, tag: agentId, data: { url: `/?agent=${agentId}` } });
  }
}

/** Turn notifications on for this device: the open page and, where the browser can, pushes with Puente closed. */
export async function enableNotifications() {
  const report = (step: string, error: string) => api('/api/push/report', { step, error }).catch(() => {});
  if (typeof Notification === 'undefined') {
    report('pedir permiso', pushSupport() === 'install' ? 'iPhone sin agregar a la pantalla de inicio' : 'el navegador no tiene notificaciones');
    return toast(pushSupport() === 'install' ? 'En iPhone, primero agrega Puente a la pantalla de inicio (Compartir → Agregar a inicio) y activa los avisos desde ahí' : 'Este navegador no permite notificaciones');
  }
  // Asking for permission has to be the first thing after the tap.
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    report('pedir permiso', `el permiso quedó en ${permission}`);
    return toast('Las notificaciones están bloqueadas para este sitio. Permítelas en los ajustes del navegador o del teléfono');
  }
  set({ notify: true });
  if (isDesktopApp()) return;
  const problem = await enablePush(true);
  toast(problem ? `Avisos activos solo con Puente abierto. No se pudo dejarlos con Puente cerrado: ${problem}` : 'Avisos activados en este dispositivo, también con Puente cerrado. Te mandé uno de prueba');
}

export function toggleNotify() {
  if (!state.notify) return enableNotifications();
  set({ notify: false });
  disablePush();
}
