// Per-project log of what agents did. One JSONL file per project under
// ~/.puente/history, and, when the project asks for it, the same entries as
// Markdown in the repo so they travel with the code and future agents can
// read them.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { HOME } from './store.mjs';

const DIR = path.join(HOME, 'history');
fs.mkdirSync(DIR, { recursive: true });

const fileFor = (projectId) => path.join(DIR, `${projectId}.jsonl`);
export const REPO_LOG = path.join('docs', 'bitacora.md');

const pad = (n) => String(n).padStart(2, '0');
const stamp = (ts) => {
  const d = new Date(ts);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
const duration = (ms) => {
  const s = Math.round(ms / 1000);
  return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${pad(s % 60)} s`;
};

function markdown(e) {
  const lines = [`## ${stamp(e.ts)} · ${e.agentTitle}`, '', `**Pedido:** ${e.prompt}`];
  if (e.summary) lines.push('', `**Resultado:** ${e.summary}`);
  if (e.outcome === 'interrupted') lines.push('', 'Se interrumpió antes de terminar.');
  if (e.outcome === 'error') lines.push('', 'Terminó con un error.');
  lines.push('');
  if (e.files.length) lines.push(`- Archivos: ${e.files.map((f) => `\`${f}\``).join(', ')}`);
  if (e.commits.length) lines.push(`- Commits: ${e.commits.map((c) => `\`${c}\``).join(', ')}`);
  lines.push(`- ${duration(e.durationMs)} · $${e.costUsd.toFixed(2)}`, '');
  return lines.join('\n');
}

/** Record one finished turn. Never throws: a log must not break the agent. */
export async function logTurn(project, entry) {
  try {
    await fsp.appendFile(fileFor(project.id), JSON.stringify(entry) + '\n');
    if (project.logToRepo) {
      const file = path.join(project.path, REPO_LOG);
      await fsp.mkdir(path.dirname(file), { recursive: true });
      const exists = await fsp.access(file).then(() => true, () => false);
      const head = exists ? '' : '# Bitácora\n\nLo que hicieron los agentes en este proyecto, turno por turno. La escribe Puente.\n\n';
      await fsp.appendFile(file, head + markdown(entry) + '\n');
    }
  } catch (err) {
    console.error('[history] could not write', err?.message);
  }
}

/** Newest first. */
export async function readHistory(projectId, limit = 400) {
  let text;
  try {
    text = await fsp.readFile(fileFor(projectId), 'utf8');
  } catch {
    return [];
  }
  const out = [];
  for (const line of text.split('\n')) {
    if (!line) continue;
    try {
      out.push(JSON.parse(line));
    } catch {
      // torn line
    }
  }
  return out.reverse().slice(0, limit);
}

export function deleteHistory(projectId) {
  fs.rm(fileFor(projectId), { force: true }, () => {});
}
