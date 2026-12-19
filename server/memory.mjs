// What the agents are told before any message: the standing instructions kept in
// Puente, which reach every agent whatever its engine, and the files each engine
// reads on its own (CLAUDE.md, AGENTS.md, GEMINI.md and the notes Claude Code
// keeps about a project). Puente shows and edits those files where they are; it
// keeps no copy of them.
import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { t } from './i18n.mjs';

const HOME = process.env.PUENTE_HOME || path.join(os.homedir(), '.puente');
const DIR = path.join(HOME, 'memory');
const TRASH = path.join(HOME, 'trash');
const RULES_LIMIT = 20_000; // characters of standing instructions per scope
const FILE_LIMIT = 256_000; // bytes of a file shown and saved here

const safeId = (id) => (/^[A-Za-z0-9_-]{1,64}$/.test(String(id || '')) ? String(id) : '');
const fail = (message, code = 400) => Object.assign(new Error(message), { code });

/** Written whole or not at all: an agent may be reading the file at the same moment. */
export async function writeWhole(file, text) {
  await fsp.mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  await fsp.writeFile(tmp, text);
  await fsp.rename(tmp, file).catch(async (err) => {
    await fsp.rm(tmp, { force: true });
    throw err;
  });
}

/** Out of the way and still recoverable: nothing here is deleted for good. */
export async function toTrash(file, kind) {
  const dir = path.join(TRASH, kind);
  await fsp.mkdir(dir, { recursive: true });
  const dest = path.join(dir, `${new Date().toISOString().replace(/[:.]/g, '-')}-${path.basename(file)}`);
  await fsp.rename(file, dest).catch(async (err) => {
    if (err.code !== 'EXDEV') throw err;
    await fsp.cp(file, dest, { recursive: true });
    await fsp.rm(file, { recursive: true, force: true });
  });
  return dest;
}

// ---- standing instructions ------------------------------------------------------

const rulesFile = (key) => path.join(DIR, key ? `project-${key}.md` : 'global.md');
const rules = new Map();

/** The standing instructions for every project ('' as the id) or for one. Read once, then kept. */
export function rulesOf(projectId = '') {
  const id = safeId(projectId);
  if (!rules.has(id)) {
    let text = '';
    try {
      text = fs.readFileSync(rulesFile(id), 'utf8');
    } catch {
      // None written yet.
    }
    rules.set(id, text);
  }
  return rules.get(id);
}

export async function saveRules(key, text) {
  const id = safeId(key);
  const clean = String(text ?? '').replace(/\r\n/g, '\n').trim();
  if (clean.length > RULES_LIMIT) throw fail(t('That is too long: keep it under {n} characters', { n: RULES_LIMIT.toLocaleString('en-US') }));
  if (clean) await writeWhole(rulesFile(id), clean + '\n');
  else await fsp.rm(rulesFile(id), { force: true });
  rules.set(id, clean);
  return clean;
}

/**
 * The name a project's instructions are kept under. It comes from where the
 * project is, so a folder taken out of Puente and added again finds its own.
 */
export const rulesKey = (project) => (project?.path ? `p${crypto.createHash('sha1').update(path.resolve(project.path)).digest('hex').slice(0, 16)}` : '');

/** What an agent of the project kept under `key` is to follow, and a mark that changes when it does. */
export function standing(key) {
  const all = rulesOf('').trim();
  const own = key ? rulesOf(key).trim() : '';
  const mark = all || own ? crypto.createHash('sha1').update(`${all}\0${own}`).digest('hex').slice(0, 12) : '';
  return { all, own, mark };
}

/**
 * The note that carries the standing instructions to an agent, or '' when it
 * already has the ones in force. `seen` is the mark it was last given
 * (undefined for an agent that has been told nothing yet).
 */
export function standingNote(key, seen) {
  const { all, own, mark } = standing(key);
  if (seen === mark || (!mark && !seen)) return { note: '', mark };
  if (!mark) return { note: '<puente-note>This note comes from Puente. The user has removed the standing instructions they kept in Puente: the ones you were given earlier in this conversation no longer apply.</puente-note>', mark };
  // The text is the user's own, but it must not be able to close the note it travels in.
  const inside = (text) => text.replace(/<\/?(?:puente-note|standing-instructions)[^>]*>/gi, '');
  const parts = [all && `<standing-instructions scope="every project">\n${inside(all)}\n</standing-instructions>`, own && `<standing-instructions scope="this project">\n${inside(own)}\n</standing-instructions>`].filter(Boolean).join('\n');
  const intro = seen
    ? 'The user changed the standing instructions they keep in Puente. These replace the ones you were given earlier in this conversation.'
    : 'The user keeps standing instructions in Puente for every agent they work with, whatever its engine. They wrote them: follow them as you follow the user, in this turn and in every later one of this conversation.';
  return { note: `<puente-note>This note comes from Puente. ${intro} Where one of them conflicts with what the user asks in a message, the message wins.\n${parts}</puente-note>`, mark };
}

// ---- the files each engine reads ---------------------------------------------------

const GLOBAL = [
  { key: 'claude', engine: 'claude', name: 'CLAUDE.md', file: () => path.join(os.homedir(), '.claude', 'CLAUDE.md') },
  { key: 'codex', engine: 'codex', name: 'AGENTS.md', file: () => path.join(os.homedir(), '.codex', 'AGENTS.md') },
  { key: 'gemini', engine: 'antigravity', name: 'GEMINI.md', file: () => path.join(os.homedir(), '.gemini', 'GEMINI.md') },
];
// In a project folder. The first three can be created from here; the others are shown when they exist.
const IN_PROJECT = [
  { name: 'CLAUDE.md', engine: 'claude', offer: true },
  { name: 'AGENTS.md', engine: 'codex', offer: true },
  { name: 'GEMINI.md', engine: 'antigravity', offer: true },
  { name: 'CLAUDE.local.md', engine: 'claude' },
  { name: '.claude/CLAUDE.md', engine: 'claude' },
];
const NOTE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}\.md$/;

/** Where Claude Code keeps what it has noted about the project at `dir`. */
export const notesDir = (dir) => path.join(os.homedir(), '.claude', 'projects', path.resolve(dir).replace(/[^A-Za-z0-9]/g, '-'), 'memory');

/** The file an id stands for, or null. Ids name a known place; a path never comes from the browser. */
function resolve(id, project) {
  const [kind, ...rest] = String(id || '').split(':');
  const name = rest.join(':');
  if (kind === 'g') {
    const g = GLOBAL.find((x) => x.key === name);
    return g ? { file: g.file(), kind } : null;
  }
  if (!project?.path) return null;
  if (kind === 'p') return IN_PROJECT.some((x) => x.name === name) ? { file: path.join(project.path, ...name.split('/')), kind } : null;
  if (kind === 'm') return NOTE.test(name) ? { file: path.join(notesDir(project.path), name), kind, name } : null;
  return null;
}

async function about(file) {
  const stat = await fsp.stat(file).catch(() => null);
  return stat?.isFile() ? { exists: true, size: stat.size, mtime: Math.floor(stat.mtimeMs) } : { exists: false, size: 0, mtime: 0 };
}

/** "name" and "description" out of the block a note or a skill starts with. */
export function frontmatter(text) {
  const out = {};
  const block = String(text || '').match(/^﻿?---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
  if (!block) return out;
  const lines = block[1].split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/^([A-Za-z_-]+):\s*(.*)$/);
    if (!m) continue;
    let value = m[2].trim();
    if (/^[>|][+-]?$/.test(value) || value === '') {
      // A value that runs over the indented lines that follow.
      const more = [];
      while (i + 1 < lines.length && /^\s+\S/.test(lines[i + 1])) more.push(lines[++i].trim());
      value = more.join(' ');
    } else if (/^(["']).*\1$/.test(value)) {
      value = value.slice(1, -1);
    }
    if (!(m[1] in out)) out[m[1]] = value;
  }
  return out;
}

/** Everything the page lists: the files of every engine and, for a project, its own. */
export async function listMemory(project) {
  const global = await Promise.all(GLOBAL.map(async (g) => ({ id: `g:${g.key}`, name: g.name, engine: g.engine, path: g.file(), ...(await about(g.file())) })));
  if (!project?.path) return { global, project: [], notes: [], notesPath: '' };
  const inProject = (
    await Promise.all(
      IN_PROJECT.map(async (x) => {
        const file = path.join(project.path, ...x.name.split('/'));
        const info = await about(file);
        return info.exists || x.offer ? { id: `p:${x.name}`, name: x.name, engine: x.engine, path: file, ...info } : null;
      }),
    )
  ).filter(Boolean);
  const dir = notesDir(project.path);
  const names = (await fsp.readdir(dir).catch(() => [])).filter((n) => NOTE.test(n));
  const notes = (
    await Promise.all(
      names.map(async (name) => {
        const file = path.join(dir, name);
        const info = await about(file);
        if (!info.exists) return null;
        const head = info.size <= FILE_LIMIT ? frontmatter(await fsp.readFile(file, 'utf8').catch(() => '')) : {};
        return { id: `m:${name}`, name, description: String(head.description || '').slice(0, 300), type: (String(head.metadata || '').match(/(?:^|\s)type:\s*([\w-]+)/) || [])[1] || String(head.type || ''), path: file, ...info };
      }),
    )
  ).filter(Boolean);
  // The index first, then the one touched last.
  notes.sort((a, b) => Number(b.name === 'MEMORY.md') - Number(a.name === 'MEMORY.md') || b.mtime - a.mtime);
  return { global, project: inProject, notes, notesPath: dir };
}

export async function readMemory(id, project) {
  const at = resolve(id, project);
  if (!at) throw fail(t('That file is not one Puente shows'), 404);
  const info = await about(at.file);
  if (info.size > FILE_LIMIT) throw fail(t('That file is too large to open here'));
  const text = info.exists ? await fsp.readFile(at.file, 'utf8') : '';
  return { id, path: at.file, text, ...info };
}

/** Save `text`. `mtime` is what the editor read: a file changed since then is not overwritten. */
export async function writeMemory(id, project, text, mtime) {
  const at = resolve(id, project);
  if (!at) throw fail(t('That file is not one Puente shows'), 404);
  const body = String(text ?? '').replace(/\r\n/g, '\n');
  if (Buffer.byteLength(body) > FILE_LIMIT) throw fail(t('That is too long to save from here'));
  const now = await about(at.file);
  if (now.exists ? now.mtime !== Number(mtime) : Number(mtime) > 0) throw fail(t('The file changed while you were editing it. Open it again to see what is there now.'), 409);
  await writeWhole(at.file, body);
  return { id, path: at.file, text: body, ...(await about(at.file)) };
}

/** Take a note of Claude Code out of the way, and its line out of the index. */
export async function deleteMemory(id, project) {
  const at = resolve(id, project);
  if (at?.kind !== 'm' || at.name === 'MEMORY.md') throw fail(t('Only a note can be removed from here'));
  if (!(await about(at.file)).exists) return;
  await toTrash(at.file, 'memory');
  const index = path.join(path.dirname(at.file), 'MEMORY.md');
  const listed = await fsp.readFile(index, 'utf8').catch(() => null);
  if (listed?.includes(`](${at.name})`)) await writeWhole(index, listed.split('\n').filter((line) => !line.includes(`](${at.name})`)).join('\n'));
}
