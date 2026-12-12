// What the server says to people and to agents is written in English. Spanish comes
// from the dictionary in i18n/es.mjs, keyed by the English text.
//
// The language can change while the server runs (the interface sends its own when it
// connects), so call `t` where the text is used, never at module scope. A text kept
// in a constant is marked with `tk` and translated when it is read.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { es } from './i18n/es.mjs';

// The same folder store.mjs uses; worked out here so store.mjs can import this module.
const HOME = process.env.PUENTE_HOME || path.join(os.homedir(), '.puente');
const FILE = path.join(HOME, 'lang.json');
const valid = (value) => (value === 'en' || value === 'es' ? value : null);

function initial() {
  const forced = valid((process.env.PUENTE_LANG || '').toLowerCase().slice(0, 2));
  if (forced) return forced;
  try {
    const saved = valid(JSON.parse(fs.readFileSync(FILE, 'utf8')).lang);
    if (saved) return saved;
  } catch {
    // Nothing saved yet: the system's language decides.
  }
  return /^es\b/i.test(Intl.DateTimeFormat().resolvedOptions().locale) ? 'es' : 'en';
}

let lang = initial();

export const getLang = () => lang;
/** For dates and numbers. */
export const locale = () => (lang === 'es' ? 'es-MX' : 'en-US');

/** The interface's language becomes the server's, unless PUENTE_LANG fixes it. */
export function setLang(next) {
  if (!valid(next) || next === lang || valid((process.env.PUENTE_LANG || '').toLowerCase().slice(0, 2))) return;
  lang = next;
  try {
    fs.mkdirSync(HOME, { recursive: true });
    fs.writeFileSync(FILE, `${JSON.stringify({ lang })}\n`);
  } catch {
    // It still holds until the server stops.
  }
}

const fill = (text, vars) => (vars ? text.replace(/\{(\w+)\}/g, (whole, name) => (name in vars ? String(vars[name]) : whole)) : text);
const lookup = (key, text) => (lang === 'es' ? es[key] ?? text : text);

/** The text in the current language. `{name}` takes its value from `vars`. */
export const t = (text, vars) => fill(lookup(text, text), vars);
/** Like `t`, for a text whose translation depends on where it is used. Its dictionary key is 'text@@context'. */
export const tc = (context, text, vars) => fill(lookup(`${text}@@${context}`, text), vars);
/** Marks a text for the dictionary without translating it yet. */
export const tk = (text) => text;
