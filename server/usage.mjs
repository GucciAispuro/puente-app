// The usage ledger: what every turn used, when, in which project and on which
// model. The agents themselves only keep running totals; this is what lets the
// usage board answer "per day" and "per model". One JSON line per reading in
// ~/.puente/usage.jsonl, never rewritten, so it outlives the agents and
// projects it talks about.
//
// A line: { ts, p: project id, pn: its name, a: agent id, an: its title,
// plan: claude | chatgpt | google, m: model, t: tokens, i: fresh input,
// c: cached input, o: output, usd, est? }. `t` is always the total; i + c + o
// add up to it only when the split was known. `est` marks what the first run
// rebuilt from the totals that existed before this file did.
import fs from 'node:fs';
import path from 'node:path';
import { HOME, db, readTranscript } from './store.mjs';
import { LEGACY_USD_PER_TOKEN, LEGACY_GEMINI_USD_PER_TOKEN } from './prices.mjs';

const FILE = path.join(HOME, 'usage.jsonl');
const HOUR = 3_600_000;

/** One model under one name: "claude-opus-5-5-20261001[1m]" and "claude-opus-5-5" are the same thing to compare. */
const modelKey = (name) =>
  String(name || '')
    .trim()
    .toLowerCase()
    .replace(/\[[^\]]*\]$/, '')
    .replace(/-20\d{6}$/, '') || 'unknown';

// What the board reads: the lines summed per hour, agent, plan and model.
const buckets = new Map();
const agents = new Map(); // id → { title, p }
const projects = new Map(); // id → name, kept for projects that were removed since
let exactSince = 0; // the first reading that was measured, not rebuilt

function add(line) {
  const hour = Math.floor(line.ts / HOUR);
  const key = `${hour}|${line.a}|${line.plan}|${line.m}|${line.est ? 1 : 0}`;
  let b = buckets.get(key);
  if (!b) buckets.set(key, (b = { h: hour, a: line.a, plan: line.plan, m: line.m, t: 0, i: 0, c: 0, o: 0, usd: 0, n: 0, ...(line.est ? { est: 1 } : {}) }));
  b.t += line.t || 0;
  b.i += line.i || 0;
  b.c += line.c || 0;
  b.o += line.o || 0;
  b.usd += line.usd || 0;
  b.n += 1;
  agents.set(line.a, { title: line.an || agents.get(line.a)?.title || '', p: line.p });
  if (line.pn) projects.set(line.p, line.pn);
  if (!line.est && (!exactSince || line.ts < exactSince)) exactSince = line.ts;
}

function lineFor(agent, u) {
  const i = Math.max(0, Math.round(u.input || 0));
  const c = Math.max(0, Math.round(u.cached || 0));
  const o = Math.max(0, Math.round(u.output || 0));
  const t = Math.max(0, Math.round(u.tokens ?? i + c + o));
  const usd = Math.max(0, +u.usd || 0);
  if (!t && !usd) return null;
  return {
    ts: u.ts || Date.now(),
    p: agent.projectId,
    pn: db.projects.find((p) => p.id === agent.projectId)?.name || '',
    a: agent.id,
    an: agent.title || '',
    plan: u.plan,
    m: modelKey(u.model),
    t,
    i,
    c,
    o,
    usd,
    ...(u.est ? { est: 1 } : {}),
  };
}

/**
 * Note what an agent just used: { plan, model, input, cached, output, usd },
 * or { tokens } alone when the split is not known. Never throws: the ledger
 * must not break a turn.
 */
export function recordUsage(agent, u) {
  try {
    const line = lineFor(agent, u);
    if (!line) return;
    add(line);
    fs.appendFile(FILE, JSON.stringify(line) + '\n', () => {});
  } catch (err) {
    console.error('[usage] could not record', err?.message);
  }
}

const snapshot = (modelUsage) =>
  Object.fromEntries(
    Object.entries(modelUsage || {}).map(([name, u]) => [
      name,
      { i: (u.inputTokens || 0) + (u.cacheCreationInputTokens || 0), c: u.cacheReadInputTokens || 0, o: u.outputTokens || 0, usd: u.costUSD || 0 },
    ]),
  );

/**
 * Claude Code reports each model's running total for the session, not what the
 * turn used: only the growth since `before` (the last reading) is new. A total
 * below the last one means the count restarted, as after /clear.
 *
 * `before` is null for a session whose per-model totals were never read (it
 * started before this ledger). Its history cannot be told from this turn, so
 * the turn's known growth (`grew`: { usd, tokens }) goes to the model the
 * session runs on. Returns the reading to keep as the next `before`.
 */
export function recordClaude(agent, before, modelUsage, grew, fallbackModel) {
  const now = snapshot(modelUsage);
  if (!modelUsage) return before;
  if (before == null) {
    const main = fallbackModel || Object.entries(now).sort((x, y) => y[1].usd - x[1].usd)[0]?.[0] || 'claude';
    recordUsage(agent, { plan: 'claude', model: main, tokens: grew?.tokens || 0, usd: grew?.usd || 0 });
    return now;
  }
  const d = (cur, prev) => (cur >= (prev || 0) ? cur - (prev || 0) : cur);
  for (const [name, u] of Object.entries(now)) {
    const was = before[name] || {};
    recordUsage(agent, { plan: 'claude', model: name, input: d(u.i, was.i), cached: d(u.c, was.c), output: d(u.o, was.o), usd: d(u.usd, was.usd) });
  }
  return now;
}

/** Everything the board needs, summed per hour. The page cuts it by day, week or month in its own time zone. */
export function readUsage() {
  const names = Object.fromEntries(projects);
  for (const p of db.projects) names[p.id] = p.name;
  const who = Object.fromEntries(agents);
  for (const a of db.agents) if (who[a.id]) who[a.id] = { title: a.title || who[a.id].title, p: who[a.id].p };
  return { rows: [...buckets.values()], agents: who, projects: names, exactSince };
}

// ---- the first run ------------------------------------------------------------------

/**
 * Before this file existed only each agent's totals were kept. They are spread
 * over the agent's finished turns, whose dates its transcript has, in
 * proportion to what each turn cost (or used, for the engines that report no
 * price), under the model the agent is set to. The totals are exact; which day
 * and which model got how much is a reconstruction, and is marked as one.
 */
function rebuild() {
  const lines = [];
  for (const a of db.agents) {
    const own = a.engine === 'codex' ? 'chatgpt' : a.engine === 'antigravity' ? 'google' : 'claude';
    const legacy = a.engine === 'antigravity' ? LEGACY_GEMINI_USD_PER_TOKEN : LEGACY_USD_PER_TOKEN;
    const parts = [
      { plan: own, model: own === 'claude' ? a.resolvedModel || a.model : a.model, tokens: a.tokens || 0, usd: own === 'claude' ? a.costUsd || 0 : (a.tokensUsd ?? (a.tokens || 0) * legacy) },
      // What it spent on the other plan through a consultation. Which model answered was not kept.
      { plan: 'chatgpt', model: 'codex?', tokens: a.codexTokens || 0, usd: a.codexUsd ?? (a.codexTokens || 0) * LEGACY_USD_PER_TOKEN },
      { plan: 'claude', model: 'claude?', tokens: a.claudeTokens || 0, usd: a.claudeCostUsd || 0 },
    ].filter((x) => x.tokens > 0 || x.usd > 0);
    if (!parts.length) continue;
    const turns = readTranscript(a.id).filter((x) => x.kind === 'result' && x.ts);
    const weight = (x) => (own === 'claude' ? x.costUsd || 0 : (x.tokens?.input || 0) + (x.tokens?.output || 0));
    const sum = turns.reduce((n, x) => n + weight(x), 0);
    const spread = turns.length ? turns.map((x) => ({ ts: x.ts, share: sum > 0 ? weight(x) / sum : 1 / turns.length })) : [{ ts: a.updatedAt || a.createdAt || Date.now(), share: 1 }];
    for (const part of parts) {
      for (const s of spread) {
        if (!s.share) continue;
        const line = lineFor(a, { ts: s.ts, plan: part.plan, model: part.model, tokens: part.tokens * s.share, usd: part.usd * s.share, est: true });
        if (line) lines.push(line);
      }
    }
  }
  return lines.sort((x, y) => x.ts - y.ts);
}

function load() {
  let text = null;
  try {
    text = fs.readFileSync(FILE, 'utf8');
  } catch {
    // First run: there is no ledger yet.
  }
  if (text === null) {
    const lines = rebuild();
    try {
      fs.writeFileSync(FILE, lines.map((l) => JSON.stringify(l) + '\n').join(''));
    } catch (err) {
      console.error('[usage] could not start the ledger', err?.message);
    }
    lines.forEach(add);
    return;
  }
  for (const raw of text.split('\n')) {
    if (!raw) continue;
    try {
      add(JSON.parse(raw));
    } catch {
      // A torn last line after a crash is dropped.
    }
  }
}

load();
