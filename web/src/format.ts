import { t, tc } from './i18n';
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
  if (s < 60) return t('just now');
  const m = Math.round(s / 60);
  if (m < 60) return t('{m} min ago', { m });
  const h = Math.round(m / 60);
  if (h < 24) return t('{h} h ago', { h });
  const d = Math.round(h / 24);
  return d === 1 ? t('yesterday') : t('{d} days ago', { d });
}

export const STATUS_LABEL: Record<Status, string> = {
  idle: t('Idle'),
  thinking: t('Working'),
  working: t('Working'),
  waiting: t('Needs you'),
  blocked: t('Stopped'),
  done: t('Done'),
};

export const EFFORT_LABEL: Record<string, string> = {
  low: tc('effort', 'Low'),
  medium: tc('effort', 'Medium'),
  high: tc('effort', 'High'),
  xhigh: tc('effort', 'Extra high'),
  max: tc('effort', 'Max'),
};

export const MODES: { value: string; label: string; hint: string }[] = [
  { value: 'default', label: t('Ask permission'), hint: t('Asks before editing or running anything') },
  { value: 'acceptEdits', label: t('Accept edits'), hint: t('Edits files without asking') },
  { value: 'plan', label: t('Plan'), hint: t('Researches and proposes, changes nothing') },
  { value: 'auto', label: t('Automatic'), hint: t('A classifier decides what is allowed') },
  { value: 'bypassPermissions', label: t('Bypass permissions'), hint: t('Runs everything without asking') },
];

/** Codex cannot ask before each action: what it may do is one of these levels. */
export const CODEX_MODES: { value: string; label: string; hint: string }[] = [
  { value: 'read-only', label: t('Read only'), hint: t('Reads and answers, changes nothing') },
  { value: 'workspace-write', label: t('Edit the project'), hint: t('Edits and runs inside the folder, with no network') },
  { value: 'danger-full-access', label: t('Full access'), hint: t('No sandbox: the whole machine and the network') },
];

export const CODEX_EFFORTS = ['low', 'medium', 'high', 'xhigh'];

/**
 * What an Antigravity agent does without asking you. Antigravity itself always runs in the mode that asks, so that
 * Puente sees every edit first and can stop one to a file another agent holds; these say how Puente answers for you.
 */
export const AGY_MODES: { value: string; label: string; hint: string }[] = [
  { value: 'default', label: t('Ask permission'), hint: t('Asks before editing or running anything') },
  { value: 'accept-edits', label: t('Accept edits'), hint: t('Edits project files without asking; asks before running a command') },
  { value: 'auto', label: t('Automatic'), hint: t("The same as Accept edits here: Puente asks before every command, which is stricter than Antigravity's own automatic mode") },
  { value: 'plan', label: t('Plan'), hint: t('Plans carefully before acting') },
  { value: 'bypass', label: t('Bypass permissions'), hint: t('Edits and runs everything without asking you, except files another agent holds') },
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
  { value: 'default', name: t('Default'), description: t('The model set in Claude Code'), efforts: ['low', 'medium', 'high', 'xhigh', 'max'] },
  { value: 'fable', name: 'Fable', description: t('The most capable, for long, hard tasks'), efforts: ['low', 'medium', 'high', 'xhigh', 'max'] },
  { value: 'opus', name: 'Opus', description: t('For complex everyday work'), efforts: ['low', 'medium', 'high', 'xhigh', 'max'] },
  { value: 'sonnet', name: 'Sonnet', description: t('Efficient for routine tasks'), efforts: ['low', 'medium', 'high', 'xhigh', 'max'] },
  { value: 'haiku', name: 'Haiku', description: t('The fastest'), efforts: ['low', 'medium', 'high', 'xhigh', 'max'] },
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
