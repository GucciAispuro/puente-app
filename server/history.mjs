// Per-project log of what agents did. One JSONL file per project under
// ~/.puente/history, and, when the project asks for it, the same entries as
// Markdown in the repo so they travel with the code and future agents can
// read them.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { HOME } from './store.mjs';
import { t } from './i18n.mjs';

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
  const lines = [`## ${stamp(e.ts)} · ${e.agentTitle}`, '', t('**Request:** {prompt}', { prompt: e.prompt })];
  if (e.summary) lines.push('', t('**Result:** {summary}', { summary: e.summary }));
  if (e.outcome === 'interrupted') lines.push('', t('It was interrupted before finishing.'));
  if (e.outcome === 'error') lines.push('', t('It ended with an error.'));
  lines.push('');
  if (e.files.length) lines.push(t('- Files: {files}', { files: e.files.map((f) => `\`${f}\``).join(', ') }));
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
      const head = exists ? '' : `# ${t('Log')}\n\n${t('What the agents did in this project, turn by turn. Puente writes it.')}\n\n`;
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
