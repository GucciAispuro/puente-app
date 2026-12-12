// Persistent state: workspaces, projects, agents. One JSON file plus one
// JSONL transcript per agent, all under ~/.puente (override with PUENTE_HOME).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { t } from './i18n.mjs';

export const HOME = process.env.PUENTE_HOME || path.join(os.homedir(), '.puente');
const FILE = path.join(HOME, 'state.json');
const TRANSCRIPTS = path.join(HOME, 'transcripts');
fs.mkdirSync(TRANSCRIPTS, { recursive: true });

export const uid = () => crypto.randomUUID().replace(/-/g, '').slice(0, 10);

function load() {
  const blank = { workspaces: [], projects: [], agents: [], models: null };
  try {
    return { ...blank, ...JSON.parse(fs.readFileSync(FILE, 'utf8')) };
  } catch {
    return blank;
  }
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
  const tmp = FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(db, null, 1));
  fs.renameSync(tmp, FILE);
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

export function appendTranscript(agentId, item) {
  fs.appendFile(transcriptFile(agentId), JSON.stringify(item) + '\n', () => {});
}

export function writeTranscript(agentId, items) {
  fs.writeFileSync(transcriptFile(agentId), items.map((i) => JSON.stringify(i)).join('\n') + (items.length ? '\n' : ''));
}

export function deleteTranscript(agentId) {
  fs.rm(transcriptFile(agentId), { force: true }, () => {});
}
