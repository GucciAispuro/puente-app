// What Codex and Antigravity usage would cost at their makers' public API
// prices. Both report tokens and no price, and on a ChatGPT or Google plan
// nothing is charged per token, so this is an equivalent, like the figure
// Claude Code reports for a Claude plan.
//
// USD per million tokens: [input, cached input, output], from OpenAI's pricing
// page as read on 2026-11-30. The Gemini ones are the rates in force since
// 2026-12-01 as price trackers listed them on 2026-12-09 (Google's own page was
// not read); Neon's cached rate was not listed and is taken as 5% of its input,
// the ratio the other two have. The first entry whose words all appear in the
// model's name wins. To correct or add prices without touching the code, put
// the same shape in ~/.puente/precios.json: { "gpt-6.2 astra": [8, 0.4, 40] }.
import fs from 'node:fs';
import path from 'node:path';
import { HOME } from './store.mjs';

const TABLE = {
  'gpt-6.2 astra': [8, 0.4, 40],
  'gpt-6.2 sol': [2, 0.1, 10],
  'gpt-5.6 sol': [4, 0.4, 20],
  'gpt-5.6 terra': [2, 0.2, 12],
  'gpt-5.3 codex': [1.75, 0.175, 14],
  'gpt-5.2': [1.75, 0.175, 14],
  'gpt-5': [1.25, 0.125, 10],
  'gemini neon': [3, 0.15, 15],
  'gemini carbon': [4, 0.2, 20],
  'gemini argon': [4, 0.2, 20],
  'gemini hydrogen': [1.5, 0.075, 7.5],
  // The orchestrator with no element in its name is the Carbon one.
  'gemini orchestrator': [4, 0.2, 20],
};
/** For a model the table does not know: a middle-of-the-range price, so the figure is an order of magnitude and not a zero. */
const FALLBACK = [2, 0.2, 12];

let custom = { stamp: -1, table: {} };
function overrides() {
  const file = path.join(HOME, 'precios.json');
  try {
    const stamp = fs.statSync(file).mtimeMs;
    if (stamp !== custom.stamp) custom = { stamp, table: JSON.parse(fs.readFileSync(file, 'utf8')) };
  } catch {
    custom = { stamp: -1, table: {} };
  }
  return custom.table;
}

function priceOf(model, fallback = FALLBACK) {
  const name = String(model || '').toLowerCase();
  for (const table of [overrides(), TABLE]) {
    for (const [key, price] of Object.entries(table)) {
      if (Array.isArray(price) && price.length === 3 && key.toLowerCase().split(/[\s_-]+/).every((w) => name.includes(w))) return price.map(Number);
    }
  }
  return fallback;
}

/** USD for one turn's usage as Codex reports it: input_tokens includes the cached ones. */
export function codexUsd(model, usage) {
  const [input, cached, output] = priceOf(model);
  const hit = Math.min(usage?.cached_input_tokens || 0, usage?.input_tokens || 0);
  const fresh = (usage?.input_tokens || 0) - hit;
  return (fresh * input + hit * cached + (usage?.output_tokens || 0) * output) / 1e6;
}

/** For a model Antigravity serves that the table does not know (its default, or another maker's): Neon's price. */
const GEMINI_FALLBACK = [3, 0.15, 15];

/**
 * USD for one turn's usage as Antigravity reports it: inputTokens leaves the
 * cached ones out, and whatever the total has beyond input and output is
 * thinking, billed as output.
 */
export function geminiUsd(model, usage) {
  const [input, cached, output] = priceOf(model, GEMINI_FALLBACK);
  const fresh = usage?.inputTokens || 0;
  const hit = usage?.cachedReadTokens || 0;
  const out = Math.max(usage?.outputTokens || 0, (usage?.totalTokens || 0) - fresh - hit);
  return (fresh * input + hit * cached + out * output) / 1e6;
}

/** The same guess as below for an Antigravity agent whose tokens were only summed. */
export const LEGACY_GEMINI_USD_PER_TOKEN = (0.9 * GEMINI_FALLBACK[1] + 0.08 * GEMINI_FALLBACK[0] + 0.02 * GEMINI_FALLBACK[2]) / 1e6;

/**
 * For tokens counted before prices were kept, when only the sum survived: an
 * agent's tokens are mostly cached input, so roughly 90% cached, 8% fresh
 * input and 2% output at the fallback price.
 */
export const LEGACY_USD_PER_TOKEN = (0.9 * FALLBACK[1] + 0.08 * FALLBACK[0] + 0.02 * FALLBACK[2]) / 1e6;
