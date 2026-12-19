// Skills: folders with a SKILL.md that an agent loads when the work calls for it.
// Each engine looks for them in a folder of its own, and one skill can be in
// several at once. Puente keeps a skill in one shared place (~/.agents/skills,
// where the `skills` command line tool also puts them) and connects it to an
// engine with a link in that engine's folder, so there is one copy to edit.
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { t } from './i18n.mjs';
import { frontmatter, toTrash, writeWhole } from './memory.mjs';
import { shallowClone } from './github.mjs';

const WIN = process.platform === 'win32';
const FILE_LIMIT = 256_000;
const home = (...parts) => path.join(os.homedir(), ...parts);
const STORE = () => home('.agents', 'skills');
/** Where each engine looks for skills, and the folder that says the engine is on this machine. */
const ENGINES = {
  claude: { dir: () => home('.claude', 'skills'), root: () => home('.claude') },
  codex: { dir: () => home('.codex', 'skills'), root: () => home('.codex') },
  antigravity: { dir: () => home('.gemini', 'antigravity', 'skills'), root: () => home('.gemini', 'antigravity') },
};
export const SKILL_ENGINES = Object.keys(ENGINES);
const NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const fail = (message, code = 400) => Object.assign(new Error(message), { code });
const exists = (file) => fsp.lstat(file).then(() => true, () => false);

/** The skills in `dir`: each folder (or link to one) that holds a SKILL.md. */
async function scan(dir) {
  const entries = await fsp.readdir(dir, { withFileTypes: true }).catch(() => []);
  const found = await Promise.all(
    entries.map(async (e) => {
      if (e.name.startsWith('.') || !NAME.test(e.name) || !(e.isDirectory() || e.isSymbolicLink())) return null;
      const at = path.join(dir, e.name);
      const real = await fsp.realpath(at).catch(() => '');
      if (!real || !(await fsp.stat(path.join(real, 'SKILL.md')).then((s) => s.isFile(), () => false))) return null;
      return { name: e.name, at, real, link: e.isSymbolicLink() };
    }),
  );
  return found.filter(Boolean);
}

async function everywhere() {
  const [store, ...engines] = await Promise.all([scan(STORE()), ...SKILL_ENGINES.map((id) => scan(ENGINES[id].dir()))]);
  return { store, engines: Object.fromEntries(SKILL_ENGINES.map((id, i) => [id, engines[i]])) };
}

/** Every place `name` is, and the folder that is the skill itself. */
async function locate(name) {
  if (!NAME.test(String(name || ''))) throw fail(t('That is not the name of a skill'));
  const all = await everywhere();
  const inStore = all.store.find((s) => s.name === name) || null;
  const inEngine = Object.fromEntries(SKILL_ENGINES.map((id) => [id, all.engines[id].find((s) => s.name === name) || null]));
  const first = inStore || SKILL_ENGINES.map((id) => inEngine[id]).find(Boolean);
  if (!first) throw fail(t('That skill is no longer on this machine'), 404);
  return { real: first.real, inStore, inEngine };
}

export async function listSkills() {
  const all = await everywhere();
  const byName = new Map();
  const add = (s, engine) => {
    const skill = byName.get(s.name) || { name: s.name, real: s.real, engines: {}, copies: false };
    if (skill.real !== s.real) skill.copies = true;
    if (engine) skill.engines[engine] = true;
    byName.set(s.name, skill);
  };
  for (const s of all.store) add(s, '');
  for (const id of SKILL_ENGINES) for (const s of all.engines[id]) add(s, id);
  const skills = await Promise.all(
    [...byName.values()].map(async (s) => {
      const head = frontmatter(await fsp.readFile(path.join(s.real, 'SKILL.md'), 'utf8').catch(() => ''));
      return { name: s.name, description: String(head.description || '').slice(0, 400), path: s.real, engines: Object.fromEntries(SKILL_ENGINES.map((id) => [id, !!s.engines[id]])), copies: s.copies };
    }),
  );
  skills.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
  const present = await Promise.all(SKILL_ENGINES.map((id) => exists(ENGINES[id].root())));
  return { skills, engines: Object.fromEntries(SKILL_ENGINES.map((id, i) => [id, { installed: present[i], path: ENGINES[id].dir() }])), store: STORE(), home: os.homedir() };
}

const link = (target, at) => fsp.symlink(target, at, WIN ? 'junction' : 'dir');

/** Move the folder of a skill, keeping the links that pointed at it. */
async function move(from, to, inEngine) {
  const real = await fsp.realpath(from);
  const pointing = SKILL_ENGINES.filter((id) => inEngine[id]?.link && inEngine[id].real === real);
  await fsp.mkdir(path.dirname(to), { recursive: true });
  await fsp.rename(from, to).catch(async (err) => {
    if (err.code !== 'EXDEV') throw err;
    await fsp.cp(from, to, { recursive: true });
    await fsp.rm(from, { recursive: true, force: true });
  });
  for (const id of pointing) {
    await fsp.unlink(inEngine[id].at).catch(() => {});
    await link(to, inEngine[id].at);
  }
}

/** Put a skill within reach of an engine, or take it away. Taking it away never deletes the skill. */
export async function connectSkill(name, engine, on) {
  if (!ENGINES[engine]) throw fail(t('Unknown engine'));
  const { real, inStore, inEngine } = await locate(name);
  const there = inEngine[engine];
  if (on) {
    if (there) return;
    await fsp.mkdir(ENGINES[engine].dir(), { recursive: true });
    await link(real, path.join(ENGINES[engine].dir(), name));
    return;
  }
  if (!there) return;
  if (there.link) return void (await fsp.unlink(there.at));
  // The engine's folder holds the skill itself, not a link to it.
  if (inStore) await toTrash(there.at, 'skills');
  else await move(there.at, path.join(STORE(), name), { ...inEngine, [engine]: null });
}

export async function readSkill(name) {
  const { real } = await locate(name);
  const file = path.join(real, 'SKILL.md');
  const stat = await fsp.stat(file);
  if (stat.size > FILE_LIMIT) throw fail(t('That file is too large to open here'));
  const files = (await fsp.readdir(real, { withFileTypes: true }).catch(() => []))
    .filter((e) => !e.name.startsWith('.') && e.name !== 'SKILL.md')
    .map((e) => (e.isDirectory() ? `${e.name}/` : e.name))
    .sort()
    .slice(0, 60);
  return { name, path: real, text: await fsp.readFile(file, 'utf8'), mtime: Math.floor(stat.mtimeMs), files };
}

export async function writeSkill(name, text, mtime) {
  const { real } = await locate(name);
  const file = path.join(real, 'SKILL.md');
  const body = String(text ?? '').replace(/\r\n/g, '\n');
  if (!body.trim()) throw fail(t('A skill cannot be left empty'));
  if (Buffer.byteLength(body) > FILE_LIMIT) throw fail(t('That is too long to save from here'));
  const stat = await fsp.stat(file);
  if (Math.floor(stat.mtimeMs) !== Number(mtime)) throw fail(t('The file changed while you were editing it. Open it again to see what is there now.'), 409);
  await writeWhole(file, body);
  return readSkill(name);
}

const oneLine = (text) => String(text || '').replace(/\s+/g, ' ').trim();

/** A new skill, connected to the engines given (all the ones on this machine when none is). */
export async function createSkill({ name, description, body, engines }) {
  name = String(name || '').trim().toLowerCase().replace(/[\s_]+/g, '-');
  if (!NAME.test(name)) throw fail(t('Name it with letters, numbers and dashes, such as weekly-report'));
  const what = oneLine(description);
  if (!what) throw fail(t('Say when the skill is to be used: agents decide by that line'));
  const all = await everywhere();
  if (all.store.some((s) => s.name === name) || SKILL_ENGINES.some((id) => all.engines[id].some((s) => s.name === name))) throw fail(t('There is already a skill called {name}', { name }));
  const dir = path.join(STORE(), name);
  await writeWhole(path.join(dir, 'SKILL.md'), `---\nname: ${name}\ndescription: ${JSON.stringify(what)}\n---\n\n${String(body || '').replace(/\r\n/g, '\n').trim() || `# ${name}\n`}\n`);
  await connectAll(name, engines);
  return name;
}

async function connectAll(name, engines) {
  const wanted = Array.isArray(engines) && engines.length ? engines.filter((id) => ENGINES[id]) : null;
  for (const id of SKILL_ENGINES) {
    if (wanted ? !wanted.includes(id) : !(await exists(ENGINES[id].root()))) continue;
    await connectSkill(name, id, true);
  }
}

/** Take a skill off this machine: its links go, and its folder goes to Puente's trash. */
export async function removeSkill(name) {
  const { inStore, inEngine } = await locate(name);
  const folders = new Set();
  for (const id of SKILL_ENGINES) {
    const there = inEngine[id];
    if (!there) continue;
    if (there.link) await fsp.unlink(there.at);
    else folders.add(there.at);
  }
  if (inStore) folders.add(inStore.link ? inStore.at : inStore.real);
  for (const dir of folders) {
    if ((await fsp.lstat(dir).catch(() => null))?.isSymbolicLink()) await fsp.unlink(dir);
    else if (await exists(dir)) await toTrash(dir, 'skills');
  }
}

// ---- from GitHub ----------------------------------------------------------------

/** "owner/name" and the folder inside it, out of a repository's address or "owner/name/folder". */
export function skillSource(text) {
  const clean = String(text || '').trim().replace(/^(?:https?:\/\/)?(?:www\.)?github\.com\//i, '').replace(/\.git$/i, '').replace(/\/+$/, '');
  const parts = clean.split('/').filter(Boolean);
  if (parts.length < 2) return null;
  let sub = parts.slice(2);
  // An address copied from the browser: /tree/<branch>/<folder> or /blob/<branch>/<folder>/SKILL.md.
  if (sub[0] === 'tree' || sub[0] === 'blob') sub = sub.slice(2);
  if (sub[sub.length - 1] === 'SKILL.md') sub = sub.slice(0, -1);
  if (sub.some((p) => p === '..' || p === '.' || /[\\\0]/.test(p))) return null;
  return { repo: `${parts[0]}/${parts[1]}`, sub: sub.join('/') };
}

/** The skills under `root`, down to five folders deep. A skill is not looked into for more. */
async function skillsIn(root, repoName) {
  const found = [];
  const walk = async (dir, depth) => {
    const entries = await fsp.readdir(dir, { withFileTypes: true }).catch(() => []);
    if (entries.some((e) => e.isFile() && e.name === 'SKILL.md')) {
      const head = frontmatter(await fsp.readFile(path.join(dir, 'SKILL.md'), 'utf8').catch(() => ''));
      const base = dir === root && !NAME.test(path.basename(dir)) ? repoName : path.basename(dir);
      const name = [String(head.name || ''), dir === root ? repoName : base, base].map((n) => n.trim().toLowerCase().replace(/[\s_]+/g, '-')).find((n) => NAME.test(n));
      if (name && !found.some((f) => f.name === name)) found.push({ name, description: String(head.description || '').slice(0, 400), dir });
      return;
    }
    if (depth >= 5 || found.length >= 200) return;
    for (const e of entries) if (e.isDirectory() && !e.name.startsWith('.git') && e.name !== 'node_modules') await walk(path.join(dir, e.name), depth + 1);
  };
  await walk(root, 0);
  return found.sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * Bring skills from a repository on GitHub. With one skill in it (or a folder
 * given), it is installed; with several, the answer lists them under `choose`
 * and a second call says which with `names`. A skill already here is replaced,
 * and what it was goes to Puente's trash.
 */
export async function installSkills(source, names) {
  const from = skillSource(source);
  if (!from) throw fail(t('Write the repository as owner/name, or paste its address on GitHub'));
  const tmp = await fsp.mkdtemp(path.join(os.tmpdir(), 'puente-skill-'));
  try {
    const clone = path.join(tmp, 'repo');
    const got = await shallowClone(from.repo, clone);
    if (got.error) throw fail(got.error);
    const root = path.join(clone, ...from.sub.split('/').filter(Boolean));
    if (!(await fsp.stat(root).then((s) => s.isDirectory(), () => false))) throw fail(t('That folder is not in the repository'));
    const found = await skillsIn(root, from.repo.split('/')[1].toLowerCase());
    if (!found.length) throw fail(t('No skill was found there: a skill is a folder with a SKILL.md file'));
    const wanted = Array.isArray(names) && names.length ? found.filter((f) => names.includes(f.name)) : found.length === 1 ? found : null;
    if (!wanted) return { choose: found.map(({ name, description }) => ({ name, description })), repo: got.slug };
    if (!wanted.length) throw fail(t('None of those skills is in the repository'));
    const installed = [];
    for (const skill of wanted) {
      const dest = path.join(STORE(), skill.name);
      const before = await fsp.lstat(dest).catch(() => null);
      if (before?.isSymbolicLink()) await fsp.unlink(dest);
      else if (before) await toTrash(dest, 'skills');
      await fsp.mkdir(STORE(), { recursive: true });
      await fsp.cp(skill.dir, dest, { recursive: true, filter: (src) => path.basename(src) !== '.git' });
      await connectAll(skill.name);
      installed.push(skill.name);
    }
    return { installed, repo: got.slug };
  } finally {
    await fsp.rm(tmp, { recursive: true, force: true }).catch(() => {});
  }
}
