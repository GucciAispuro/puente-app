import type { Status } from './store';

export const fmtTokens = (n: number) => (n >= 1e6 ? `${+(n / 1e6).toFixed(1)}M` : n >= 1000 ? `${(n / 1000).toFixed(n >= 100_000 ? 0 : 1)}k` : String(n));

export const fmtCost = (usd: number) => `$${(usd || 0).toFixed(2)}`;

// Where a plan's totals share one narrow line: large figures lose the digits nobody reads, so the line never breaks.
export const fmtCostBrief = (usd: number) => (usd >= 10_000 ? `$${Math.round(usd / 1000)}k` : usd >= 100 ? `$${Math.round(usd)}` : fmtCost(usd));
export const fmtTokensBrief = (n: number) => (n >= 1e9 ? `${+(n / 1e9).toFixed(1)}B` : n >= 1e8 ? `${Math.round(n / 1e6)}M` : fmtTokens(n));

type Plan = 'claude' | 'chatgpt' | 'google';
type Spender = { engine?: 'codex' | 'antigravity'; past?: Partial<Record<Plan, { usd: number; tokens: number }>>; costUsd?: number; tokens?: number; tokensUsd?: number; codexTokens?: number; codexUsd?: number; claudeCostUsd?: number; claudeTokens?: number };
/** What an agent has used on the plan it runs on now, in dollars. For Codex and Antigravity it is an estimate at API prices. */
const nowUsd = (a: Spender) => (a.engine === 'codex' || a.engine === 'antigravity' ? a.tokensUsd || 0 : a.costUsd || 0);
/** What an agent has used in dollars, counting the engines it ran on before being moved. */
export const ownUsd = (a: Spender) => nowUsd(a) + Object.values(a.past ?? {}).reduce((n, p) => n + (p?.usd || 0), 0);
/** What a set of agents used of each plan. Each agent can touch both: its own, and the other through a consultation. */
export function planUse(agents: Spender[]) {
  const use = { claude: { usd: 0, tokens: 0 }, chatgpt: { usd: 0, tokens: 0 }, google: { usd: 0, tokens: 0 } };
  for (const a of agents) {
    // An agent moved from one engine to another left its spend on the plan it was using.
    for (const [plan, p] of Object.entries(a.past ?? {}) as [Plan, { usd: number; tokens: number }][]) {
      use[plan].usd += p.usd || 0;
      use[plan].tokens += p.tokens || 0;
    }
    if (a.engine === 'antigravity') {
      use.google.usd += nowUsd(a);
      use.google.tokens += a.tokens || 0;
      continue;
    }
    const [own, other] = a.engine === 'codex' ? [use.chatgpt, use.claude] : [use.claude, use.chatgpt];
    own.usd += nowUsd(a);
    own.tokens += a.tokens || 0;
    other.usd += (a.engine === 'codex' ? a.claudeCostUsd : a.codexUsd) || 0;
    other.tokens += (a.engine === 'codex' ? a.claudeTokens : a.codexTokens) || 0;
  }
  return use;
}
/** "$1.34 · 2.1M tokens", or just the part there is. */
export const fmtUse = (u: { usd: number; tokens: number }) => [fmtCost(u.usd), u.tokens ? `${fmtTokens(u.tokens)} tokens` : ''].filter(Boolean).join(' · ');

export function fmtDuration(ms: number) {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} min ${String(s % 60).padStart(2, '0')} s`;
  return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min`;
}

export function fmtAgo(ts: number) {
  const s = Math.round((Date.now() - ts) / 1000);
  if (s < 60) return 'hace un momento';
  const m = Math.round(s / 60);
  if (m < 60) return `hace ${m} min`;
  const h = Math.round(m / 60);
  if (h < 24) return `hace ${h} h`;
  const d = Math.round(h / 24);
  return d === 1 ? 'ayer' : `hace ${d} días`;
}

export const STATUS_LABEL: Record<Status, string> = {
  idle: 'Quieto',
  thinking: 'Trabajando',
  working: 'Trabajando',
  waiting: 'Te necesita',
  blocked: 'Se detuvo',
  done: 'Listo',
};

export const EFFORT_LABEL: Record<string, string> = {
  low: 'Bajo',
  medium: 'Medio',
  high: 'Alto',
  xhigh: 'Muy alto',
  max: 'Máximo',
};

export const MODES: { value: string; label: string; hint: string }[] = [
  { value: 'default', label: 'Pedir permiso', hint: 'Pregunta antes de editar o ejecutar' },
  { value: 'acceptEdits', label: 'Aceptar ediciones', hint: 'Edita archivos sin preguntar' },
  { value: 'plan', label: 'Plan', hint: 'Investiga y propone, no cambia nada' },
  { value: 'auto', label: 'Automático', hint: 'Un clasificador decide qué se permite' },
  { value: 'bypassPermissions', label: 'Sin permisos', hint: 'Ejecuta todo sin preguntar' },
];

/** Codex cannot ask before each action: what it may do is one of these levels. */
export const CODEX_MODES: { value: string; label: string; hint: string }[] = [
  { value: 'read-only', label: 'Solo lectura', hint: 'Lee y responde, no cambia nada' },
  { value: 'workspace-write', label: 'Editar el proyecto', hint: 'Edita y ejecuta dentro de la carpeta, sin red' },
  { value: 'danger-full-access', label: 'Acceso total', hint: 'Sin aislamiento: toda la máquina y la red' },
];

export const CODEX_EFFORTS = ['low', 'medium', 'high', 'xhigh'];

/** What an Antigravity agent does without asking. The last one is Puente's: it answers yes to everything Antigravity asks. */
export const AGY_MODES: { value: string; label: string; hint: string }[] = [
  { value: 'default', label: 'Pedir permiso', hint: 'Pregunta antes de editar o ejecutar' },
  { value: 'accept-edits', label: 'Aceptar ediciones', hint: 'Edita archivos del proyecto sin preguntar' },
  { value: 'auto', label: 'Automático', hint: 'Edita y corre comandos seguros; pregunta antes de lo irreversible' },
  { value: 'plan', label: 'Plan', hint: 'Planea con cuidado antes de ejecutar' },
  { value: 'bypass', label: 'Sin permisos', hint: 'Edita y ejecuta todo sin preguntarte' },
];

/**
 * The Codex model a loose name points at ("terra" → GPT-6.1 Terra), matched the
 * way the server does. Undefined when the name matches none of the known ones.
 */
export function findCodexModel<M extends { value: string; name: string }>(models: M[] | undefined, raw: unknown): M | undefined {
  const key = String(raw ?? '').trim().toLowerCase();
  if (!key || !models) return undefined;
  const words = key.split(/[\s_]+/).filter(Boolean);
  return models.find((m) => m.value.toLowerCase() === key || m.name.toLowerCase() === key) || models.find((m) => words.every((w) => `${m.value} ${m.name}`.toLowerCase().includes(w)));
}

export const FALLBACK_MODELS = [
  { value: 'default', name: 'Por defecto', description: 'El modelo configurado en Claude Code', efforts: ['low', 'medium', 'high', 'xhigh', 'max'] },
  { value: 'fable', name: 'Fable', description: 'El más capaz, para tareas largas y difíciles', efforts: ['low', 'medium', 'high', 'xhigh', 'max'] },
  { value: 'opus', name: 'Opus', description: 'Para trabajo complejo del día a día', efforts: ['low', 'medium', 'high', 'xhigh', 'max'] },
  { value: 'sonnet', name: 'Sonnet', description: 'Eficiente para tareas de rutina', efforts: ['low', 'medium', 'high', 'xhigh', 'max'] },
  { value: 'haiku', name: 'Haiku', description: 'El más rápido', efforts: ['low', 'medium', 'high', 'xhigh', 'max'] },
];

/** Last two path segments, enough to recognize a file without the noise. */
export function shortPath(p: string) {
  const parts = p.split(/[\\/]/).filter(Boolean);
  return parts.length <= 2 ? p : `…/${parts.slice(-2).join('/')}`;
}

export function tildePath(p: string, home?: string) {
  return home && p.startsWith(home) ? `~${p.slice(home.length)}` : p;
}

export function fmtBytes(n: number) {
  if (n < 1024) return `${n} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let i = -1;
  do {
    n /= 1024;
    i++;
  } while (n >= 1024 && i < units.length - 1);
  return `${n >= 100 ? Math.round(n) : n.toFixed(1)} ${units[i]}`;
}

/** "3 d 4 h", "5 h 12 min", "8 min": how long something has been up. */
export function fmtUptime(seconds: number) {
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  return d ? `${d} d ${h} h` : h ? `${h} h ${m} min` : `${m} min`;
}
