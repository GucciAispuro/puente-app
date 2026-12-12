// The interface is written in English. Spanish comes from the dictionary in i18n/es.ts,
// keyed by the English text: `t('Delete {name}?', { name })`.
//
// The language is fixed when the page loads, so text can be translated anywhere,
// module scope included. Changing it reloads the page.
import { Fragment, createElement, type ReactNode } from 'react';
import { es } from './i18n/es';

export type Lang = 'en' | 'es';
export const LANGS: { id: Lang; name: string }[] = [
  { id: 'en', name: 'English' },
  { id: 'es', name: 'Español' },
];

const KEY = 'puente.lang';

function detect(): Lang {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved === 'en' || saved === 'es') return saved;
  } catch {
    // Storage can be blocked; the browser's language still decides.
  }
  const wanted = typeof navigator === 'undefined' ? [] : navigator.languages?.length ? navigator.languages : [navigator.language];
  return /^es\b/i.test(wanted[0] || '') ? 'es' : 'en';
}

export const lang: Lang = detect();
/** For dates and numbers. */
export const locale = lang === 'es' ? 'es-MX' : 'en-US';
if (typeof document !== 'undefined') document.documentElement.lang = lang;

export function setLang(next: Lang) {
  if (next === lang) return;
  try {
    localStorage.setItem(KEY, next);
  } catch {
    return;
  }
  location.reload();
}

type Vars = Record<string, string | number>;
const missing = new Set<string>();

function lookup(key: string, text: string): string {
  if (lang === 'en') return text;
  const found = (es as Record<string, string>)[key];
  if (found !== undefined) return found;
  if (import.meta.env?.DEV && !missing.has(key)) {
    missing.add(key);
    console.warn(`[i18n] no Spanish for: ${key}`);
  }
  return text;
}

const fill = (text: string, vars?: Vars) => (vars ? text.replace(/\{(\w+)\}/g, (whole, name) => (name in vars ? String(vars[name]) : whole)) : text);

/** The text in the current language. `{name}` takes its value from `vars`. */
export function t(text: string, vars?: Vars): string {
  return fill(lookup(text, text), vars);
}

/** Like `t`, for a text whose translation depends on where it is used: `tc('verb', 'Open')`. Its dictionary key is 'Open@@verb'. */
export function tc(context: string, text: string, vars?: Vars): string {
  return fill(lookup(`${text}@@${context}`, text), vars);
}

/** Like `t`, when a value is an element: `tx('Press {key} to send', { key: <kbd>Enter</kbd> })`. */
export function tx(text: string, vars: Record<string, ReactNode>): ReactNode {
  const parts = lookup(text, text).split(/\{(\w+)\}/g);
  return createElement(Fragment, null, ...parts.map((part, i) => (i % 2 ? (part in vars ? vars[part] : `{${part}}`) : part)));
}

/** Marks a text for the dictionary without translating it yet: `const LABEL = { idle: tk('Idle') }`, then `t(LABEL[state])`. */
export const tk = (text: string) => text;
