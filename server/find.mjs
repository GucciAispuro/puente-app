// Finding a folder by what it is called, for whoever remembers the name of a
// project and not where it lives. It reads folder names and, for a repository,
// its branch and where it was cloned from; never a file of the project itself.
//
// The machine is walked once, within limits, and the answer is kept for a
// while: every search after the first is a filter over what was seen.
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const MAC = process.platform === 'darwin';
const DEPTH = 6; // levels below a starting folder
const INSIDE = 2; // levels looked at inside a repository
const MAX_DIRS = 60_000;
const BUDGET = 8000; // ms for one walk
const KEEP = 2 * 60_000; // how long a walk is good for
const AT_ONCE = 12;

// Where projects do not live, and reading them costs the most.
const NEVER = new Set(['node_modules', 'library', 'appdata', 'applications', 'music', 'movies', 'pictures', 'photos', '$recycle.bin', 'system volume information', 'windows', 'program files', 'program files (x86)', 'programdata']);
// Inside a repository these are what it produces or brings, not what it is.
const NOT_SOURCE = new Set(['dist', 'build', 'out', 'target', 'vendor', 'venv', 'env', '__pycache__', 'pods', 'deriveddata', 'coverage', 'release']);
const skip = (name, inRepo) => {
  const n = name.toLowerCase();
  return n.startsWith('.') || NEVER.has(n) || /\.(app|nosync|photoslibrary|bundle|xcodeproj|framework)$/.test(n) || (inRepo && NOT_SOURCE.has(n));
};

/**
 * A small text file, or '' when it is missing, large, or its content is not on
 * this disk: iCloud leaves the name and takes the bytes, and reading one of
 * those waits on the network.
 */
async function small(file) {
  const stat = await fsp.stat(file).catch(() => null);
  if (!stat?.isFile() || stat.size > 64_000) return '';
  if (MAC && stat.size > 0 && stat.blocks === 0) return '';
  return fsp.readFile(file, 'utf8').catch(() => '');
}

/** "owner/name" out of a remote's address, whatever its form. Credentials in the address never leave here. */
function slug(url) {
  // "https://user:secret@host/name.git" and "git@host:owner/name.git": what comes before the @ is dropped first.
  const parts = url.trim().replace(/^(?:[a-z][a-z0-9+.-]*:\/\/)?[^/@]*@/i, '').replace(/\.git$/, '').split(/[/:]/).filter(Boolean);
  return parts.length >= 2 ? parts.slice(-2).join('/') : '';
}

/** Branch and origin of the repository at `dir`, from its own files: no process is started for each of hundreds. */
async function repoInfo(dir) {
  let gitDir = path.join(dir, '.git');
  let common = gitDir;
  // A worktree has a file there that says where its part of the repository is.
  const pointer = (await small(gitDir)).match(/^gitdir:\s*(.+)$/m);
  if (pointer) {
    gitDir = path.resolve(dir, pointer[1].trim());
    const shared = (await small(path.join(gitDir, 'commondir'))).trim();
    common = shared ? path.resolve(gitDir, shared) : gitDir;
  }
  const head = (await small(path.join(gitDir, 'HEAD'))).trim();
  const origin = (await small(path.join(common, 'config'))).match(/\[remote "origin"\][^[]*?\burl\s*=\s*(\S+)/);
  return { branch: head.startsWith('ref: refs/heads/') ? head.slice(16) : '', remote: origin ? slug(origin[1]) : '' };
}

let seen = { at: 0, key: '', dirs: [], partial: false };
let walking = null;

async function walk(roots) {
  const started = Date.now();
  const dirs = [];
  let partial = false;
  let queue = roots.map((dir) => ({ dir, depth: 0, repo: null, inside: 0 }));
  const visited = new Set();
  // Level by level, so what is near the top is found even when the time runs out.
  while (queue.length) {
    const next = [];
    for (let i = 0; i < queue.length; i += AT_ONCE) {
      if (Date.now() - started > BUDGET || dirs.length >= MAX_DIRS) {
        partial = true;
        queue = [];
        break;
      }
      await Promise.all(
        queue.slice(i, i + AT_ONCE).map(async (at) => {
          if (visited.has(at.dir)) return;
          visited.add(at.dir);
          const entries = await fsp.readdir(at.dir, { withFileTypes: true }).catch(() => []);
          const isRepo = entries.some((e) => e.name === '.git');
          const repo = isRepo ? at.dir : at.repo;
          const inside = isRepo ? 0 : at.inside;
          const info = isRepo ? await repoInfo(at.dir) : null;
          if (at.depth > 0) dirs.push({ path: at.dir, name: path.basename(at.dir), depth: at.depth, repo: isRepo ? null : at.repo, git: isRepo, ...info });
          if (at.depth >= DEPTH || (repo && inside >= INSIDE)) return;
          for (const e of entries) {
            // Links are not followed: one that points up would never end.
            if (!e.isDirectory() || skip(e.name, !!repo)) continue;
            next.push({ dir: path.join(at.dir, e.name), depth: at.depth + 1, repo, inside: repo ? inside + 1 : 0 });
          }
        }),
      );
    }
    queue = next;
  }
  return { dirs, partial };
}

async function index(roots) {
  const key = roots.join('\n');
  if (seen.key === key && Date.now() - seen.at < KEEP) return seen;
  // One walk at a time: whoever asks meanwhile waits for the same one.
  walking ??= walk(roots)
    .then((made) => (seen = { at: Date.now(), key, ...made }))
    .finally(() => (walking = null));
  return walking;
}

/** The home folder, and where the projects already in Puente live when that is somewhere else. */
function startingAt(projectPaths) {
  const roots = [os.homedir(), ...[...projectPaths].map((p) => path.dirname(p))].map((p) => path.resolve(p));
  const under = (child, parent) => child === parent || child.startsWith(parent.endsWith(path.sep) ? parent : parent + path.sep);
  return [...new Set(roots)].filter((r) => path.dirname(r) !== r && !roots.some((other) => other !== r && under(r, other))).sort();
}

/**
 * Folders that could be the project someone means by `query`: one called that,
 * a repository cloned from something called that, or a repository with a
 * folder called that inside it (the repository is what gets offered).
 * `added` is the paths already in Puente.
 */
export async function findFolders(query, added) {
  const words = String(query || '').toLowerCase().split(/\s+/).filter(Boolean).slice(0, 6);
  if (words.join('').length < 2) return { results: [], partial: false };
  const { dirs, partial } = await index(startingAt(added));
  const has = (text) => words.every((w) => text.includes(w));
  const byPath = new Map(dirs.map((d) => [d.path, d]));
  const found = new Map();
  const offer = (dir, rank, inside = '') => {
    const before = found.get(dir.path);
    if (!before || rank < before.rank) found.set(dir.path, { dir, rank, inside });
  };
  for (const d of dirs) {
    const name = d.name.toLowerCase();
    if (d.repo) {
      // A folder of a repository: what opens in Puente is the repository.
      const repo = byPath.get(d.repo);
      if (repo && has(name)) offer(repo, 4, path.relative(d.repo, d.path));
    } else if (has(name)) {
      offer(d, name === words.join(' ') ? 0 : name.startsWith(words[0]) ? 1 : 2);
    } else if (d.git && d.remote && has(d.remote.toLowerCase())) {
      offer(d, 3);
    }
  }
  const results = [...found.values()]
    .sort((a, b) => a.rank - b.rank || Number(b.dir.git) - Number(a.dir.git) || a.dir.depth - b.dir.depth || a.dir.name.localeCompare(b.dir.name, undefined, { sensitivity: 'base' }))
    .slice(0, 40)
    .map(({ dir, inside }) => ({ path: dir.path, name: dir.name, git: dir.git, branch: dir.branch || '', remote: dir.remote || '', inside, added: added.has(dir.path) }));
  return { results, partial, home: os.homedir() };
}

/**
 * Where each repository cloned from somewhere already is on this machine:
 * "owner/name" in lower case to its folder. Of two copies of one, the one
 * already in Puente (`added`), or else the one nearer the top.
 */
export async function reposByRemote(added) {
  const { dirs } = await index(startingAt(added));
  const out = new Map();
  for (const d of dirs) {
    if (!d.git || !d.remote) continue;
    const key = d.remote.toLowerCase();
    if (!out.has(key) || (added.has(d.path) && !added.has(out.get(key)))) out.set(key, d.path);
  }
  return out;
}
