// Repositories on GitHub that are not on this machine yet: the ones of whoever
// is signed in with GitHub's own command (gh), and cloning one of them. Puente
// keeps no token of its own: gh holds the session and does both.
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { t } from './i18n.mjs';

const WIN = process.platform === 'win32';
const KEEP = 60_000; // how long a list is good for
const LIST_LIMIT = 400;
const CLONE_TIMEOUT = 15 * 60_000;

// The desktop app starts with the system's short PATH, where neither gh nor a git from Homebrew is.
const EXTRA_DIRS = WIN ? ['C:\\Program Files\\GitHub CLI', 'C:\\Program Files\\Git\\cmd'] : ['/opt/homebrew/bin', '/usr/local/bin', path.join(os.homedir(), '.local', 'bin')];
const dirs = () => [...(process.env.PATH || '').split(path.delimiter).filter(Boolean), ...EXTRA_DIRS];

function ghPath() {
  const name = WIN ? 'gh.exe' : 'gh';
  return dirs().map((dir) => path.join(dir, name)).find((file) => fs.existsSync(file)) || '';
}

function gh(args, { timeout = 30_000, cwd } = {}) {
  return new Promise((resolve) => {
    const bin = ghPath();
    if (!bin) return resolve({ ok: false, missing: true, stdout: '', stderr: '' });
    const env = { ...process.env, PATH: dirs().join(path.delimiter), GH_PROMPT_DISABLED: '1', GIT_TERMINAL_PROMPT: '0', NO_COLOR: '1', CLICOLOR: '0' };
    execFile(bin, args, { timeout, killSignal: 'SIGKILL', maxBuffer: 16 << 20, env, cwd, windowsHide: true }, (err, stdout, stderr) =>
      resolve({ ok: !err, timedOut: !!err?.killed, stdout: stdout || '', stderr: stderr || '' }),
    );
  });
}

/** Why gh could not do it, in words for whoever is looking at the dialog. */
function reason(r, fallback) {
  if (r.missing) return t('The GitHub program (gh) is missing on this machine. Install it from cli.github.com and sign in with "gh auth login".');
  const text = r.stderr.trim();
  if (/gh auth login|not logged in|authentication|bad credentials|401/i.test(text)) return t('GitHub has no session on this machine. Open one with "gh auth login" in a terminal.');
  if (/could not resolve to a repository|repository not found|not found/i.test(text)) return t('That repository does not exist or this account cannot see it');
  if (/could not resolve host|network|timed out|connection/i.test(text)) return t('This machine cannot reach GitHub');
  const last = text.split('\n').filter(Boolean).pop() || '';
  return last ? `${fallback}: ${last.slice(0, 200)}` : fallback;
}

/**
 * "owner/name" out of what someone typed or pasted: that, or the repository's
 * address in any of its forms. '' when it is not one.
 */
export function repoSlug(text) {
  const parts = String(text || '')
    .trim()
    .replace(/^(?:https?:\/\/|ssh:\/\/)?(?:[^/@\s]*@)?(?:www\.)?github\.com[/:]/i, '')
    .replace(/\.git$/i, '')
    .replace(/\/+$/, '')
    .split('/');
  const part = /^[A-Za-z0-9_.][\w.-]{0,99}$/;
  if (parts.length !== 2 || !parts.every((p) => part.test(p) && p !== '.' && p !== '..')) return '';
  return parts.join('/');
}

let listed = { at: 0, repos: [] };
let listing = null;

/** The repositories of the account gh is signed in with, the one pushed to last first. */
export async function githubRepos(fresh = false) {
  if (!fresh && listed.at && Date.now() - listed.at < KEEP) return { repos: listed.repos };
  listing ??= gh(['repo', 'list', '--limit', String(LIST_LIMIT), '--json', 'nameWithOwner,description,isPrivate,isFork,isArchived,pushedAt'])
    .then((r) => {
      if (!r.ok) return { repos: [], error: reason(r, t('Could not read the list from GitHub')) };
      let rows;
      try {
        rows = JSON.parse(r.stdout);
      } catch {
        return { repos: [], error: t('GitHub answered something that could not be read') };
      }
      const repos = rows
        .map((x) => ({
          slug: String(x.nameWithOwner || ''),
          name: String(x.nameWithOwner || '').split('/')[1] || '',
          description: String(x.description || '').slice(0, 200),
          private: !!x.isPrivate,
          fork: !!x.isFork,
          archived: !!x.isArchived,
          pushedAt: Date.parse(x.pushedAt) || 0,
        }))
        .filter((x) => x.name)
        .sort((a, b) => b.pushedAt - a.pushedAt);
      listed = { at: Date.now(), repos };
      return { repos };
    })
    .finally(() => (listing = null));
  return listing;
}

/**
 * The latest state of `repo` and nothing of its history, into `dir` (which must
 * not exist): for reading what a repository holds, not for working in it.
 */
export async function shallowClone(repo, dir) {
  const slug = repoSlug(repo);
  if (!slug) return { error: t('That is not a GitHub repository. Write it as owner/name.') };
  const r = await gh(['repo', 'clone', slug, dir, '--', '--depth', '1', '--quiet'], { timeout: 5 * 60_000 });
  return r.ok ? { slug } : { error: r.timedOut ? t('GitHub took too long to answer') : reason(r, t('Could not clone')) };
}

const cloning = new Set();

/**
 * Bring `repo` ("owner/name" or its address) into a new folder inside `parent`.
 * Answers { path } or { error }; a clone that fails leaves nothing behind.
 */
export async function cloneRepo(repo, parent) {
  const slug = repoSlug(repo);
  if (!slug) return { error: t('That is not a GitHub repository. Write it as owner/name.') };
  if (!parent) return { error: t('Choose where to clone it first') };
  const into = path.resolve(String(parent));
  const stat = await fsp.stat(into).catch(() => null);
  if (!stat?.isDirectory()) return { error: t('The folder it would be cloned into does not exist') };
  const name = slug.split('/')[1];
  const dir = path.join(into, name);
  if (cloning.has(dir)) return { error: t('That repository is already being cloned there') };
  if (await fsp.lstat(dir).catch(() => null)) return { error: t('A folder "{name}" already exists there', { name }) };
  cloning.add(dir);
  try {
    const r = await gh(['repo', 'clone', slug, dir], { timeout: CLONE_TIMEOUT, cwd: into });
    if (r.ok) return { path: dir, slug };
    // The folder was not there before this call: what is in it is half a clone.
    await fsp.rm(dir, { recursive: true, force: true }).catch(() => {});
    return { error: r.timedOut ? t('Cloning took more than fifteen minutes and was cancelled') : reason(r, t('Could not clone')) };
  } finally {
    cloning.delete(dir);
  }
}
