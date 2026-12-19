// Persistent state: workspaces, projects, agents. One JSON file plus one
// JSONL transcript per agent, all under ~/.puente (override with PUENTE_HOME).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { t } from './i18n.mjs';
import { privateDir, readJson, tighten, writeJson } from './safefile.mjs';

export const HOME = process.env.PUENTE_HOME || path.join(os.homedir(), '.puente');
const FILE = path.join(HOME, 'state.json');
const TRANSCRIPTS = path.join(HOME, 'transcripts');
// For the owner only: the folder holds conversations, tokens and the screen's password.
privateDir(HOME);
privateDir(TRANSCRIPTS);
// An earlier Puente left all of it readable by others. The worktrees are checkouts of the person's repositories and keep their modes.
tighten(HOME, ['transcripts', 'channels', 'uploads', 'external']);

// ---- what went wrong with a file, for the person to read ----------------------------

const notices = [];
let noticeListener = () => {};
/** Things the person should know about their saved state. They stay until Puente is restarted. */
export const storeNotices = () => [...notices];
export function onStoreNotice(fn) {
  noticeListener = fn;
}
export function addStoreNotice(text) {
  notices.push(text);
  console.error(`[store] ${text}`);
  noticeListener();
}

/**
 * Say what happened to a file that was there and could not be used. `what`
 * names it for the person; `lostText` is what its absence means when there
 * was no copy to recover from.
 */
export function reportDamage(read, what, lostText) {
  if (read.state !== 'recovered' && read.state !== 'lost') return;
  const kept = read.kept ? path.basename(read.kept) : '';
  const cause = read.reason === 'unreadable' ? t('{what} could not be read.', { what }) : read.reason === 'gone' ? t('{what} was missing after an interrupted save.', { what }) : t('{what} was damaged.', { what });
  const where = !kept ? '' : read.locked ? t('It is still in place as {kept}, and Puente will not write over it: nothing of this is being saved until you move it.', { kept }) : t('The original is kept as {kept}.', { kept });
  const now = read.state === 'recovered' ? t('Puente is using the copy from the save before it.') : lostText;
  addStoreNotice([cause, where, now].filter(Boolean).join(' '));
}

export const uid = () => crypto.randomUUID().replace(/-/g, '').slice(0, 10);

/** A state is an object whose lists are lists. Valid JSON of another shape is a damaged state. */
const isState = (v) => !Array.isArray(v) && ['workspaces', 'projects', 'agents'].every((k) => v[k] === undefined || Array.isArray(v[k]));

// True when the state file is still in place and could be neither read nor moved: saving would destroy it.
let locked = false;

function load() {
  const blank = { workspaces: [], projects: [], agents: [], models: null };
  const read = readJson(FILE, { valid: isState });
  locked = !!read.locked;
  reportDamage(read, 'state.json', t('There was no earlier copy, so Puente started without projects or agents. Your conversations are still in the transcripts folder.'));
  return { ...blank, ...(read.value || {}) };
}

export const db = load();
if (!db.workspaces.length) db.workspaces.push({ id: uid(), name: t('Main') });

let timer = null;
export function save() {
  clearTimeout(timer);
  timer = setTimeout(flush, 200);
}
export function flush() {
  clearTimeout(timer);
  if (locked) return;
  writeJson(FILE, JSON.stringify(db, null, 1));
}

const transcriptFile = (agentId) => path.join(TRANSCRIPTS, `${agentId}.jsonl`);

/** Items are appended as they settle; a later line with the same id replaces the earlier one. */
export function readTranscript(agentId) {
  let text;
  try {
    text = fs.readFileSync(transcriptFile(agentId), 'utf8');
  } catch {
    return [];
  }
  const order = [];
  const byId = new Map();
  for (const line of text.split('\n')) {
    if (!line) continue;
    try {
      const item = JSON.parse(line);
      if (!byId.has(item.id)) order.push(item.id);
      byId.set(item.id, item);
    } catch {
      // A torn last line after a crash is dropped.
    }
  }
  return order.map((id) => byId.get(id));
}

// One agent's lines are written one after another. Several appends started at once can land in any order, and a later line replaces an earlier one with the same id: out of order, a tool would read as still running after it had finished.
const writing = new Map();
export function appendTranscript(agentId, item) {
  const line = JSON.stringify(item) + '\n';
  const file = transcriptFile(agentId);
  const next = (writing.get(agentId) || Promise.resolve()).then(() => fs.promises.appendFile(file, line)).catch(() => {});
  writing.set(agentId, next);
  next.then(() => {
    if (writing.get(agentId) === next) writing.delete(agentId);
  });
}

export function writeTranscript(agentId, items) {
  fs.writeFileSync(transcriptFile(agentId), items.map((i) => JSON.stringify(i)).join('\n') + (items.length ? '\n' : ''));
}

export function deleteTranscript(agentId) {
  fs.rm(transcriptFile(agentId), { force: true }, () => {});
}
