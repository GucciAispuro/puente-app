// Updating Puente from Puente, for a machine that runs it from the repository:
// pull, install, build and restart, the same steps a person would type. Nothing
// restarts unless every step before it worked, so a failed update leaves the
// running Puente as it was.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { HOME } from './store.mjs';
import { t } from './i18n.mjs';

const WIN = process.platform === 'win32';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.dirname(HERE);
const STARTED = Date.now();
export const RESTART_LOG = path.join(HOME, 'reinicio.log');

const plain = (s) => String(s).replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '').replace(/\r/g, '');

const git = (args, timeout = 60_000) =>
  new Promise((resolve) => {
    execFile('git', args, { cwd: ROOT, timeout, maxBuffer: 4 << 20, windowsHide: true, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } }, (err, stdout, stderr) =>
      resolve({ ok: !err, out: plain(stdout || '').trim(), err: plain(stderr || '').trim() }),
    );
  });

/** Why this Puente cannot update itself, or '' when it can. */
function unsupported(embedded) {
  if (embedded) return t('This is the desktop app. It is updated by installing a new version of the app.');
  if (!fs.existsSync(path.join(ROOT, '.git'))) return t('This Puente does not run from a git repository.');
  return '';
}

const job = { running: false, step: '', log: [], error: '', restarting: false };

const say = (line) => {
  for (const l of plain(line).split('\n')) if (l.trim()) job.log.push(l.trimEnd().slice(0, 400));
  if (job.log.length > 300) job.log.splice(0, job.log.length - 300);
};

/** What is installed, what is waiting upstream, and how the last update went. */
export async function updateStatus({ embedded, check, agentsRunning }) {
  const reason = unsupported(embedded);
  const base = { supported: !reason, reason, startedAt: STARTED, agentsRunning, running: job.running, restarting: job.restarting, step: job.step, log: job.log.slice(-60), error: job.error };
  if (reason) return base;
  if (check && !job.running) await git(['fetch', '--quiet'], 30_000);
  const [branch, head, behind, incoming] = await Promise.all([
    git(['rev-parse', '--abbrev-ref', 'HEAD']),
    git(['log', '-1', '--format=%h%x09%s%x09%ct']),
    git(['rev-list', '--count', 'HEAD..@{u}']),
    git(['log', '--format=%s', '-n', '6', 'HEAD..@{u}']),
  ]);
  const [commit = '', subject = '', when = ''] = head.out.split('\t');
  return {
    ...base,
    branch: branch.out,
    commit,
    subject,
    committedAt: Number(when) * 1000 || 0,
    // Without an upstream there is nothing to compare with.
    tracked: behind.ok,
    behind: behind.ok ? Number(behind.out) || 0 : 0,
    incoming: incoming.ok && incoming.out ? incoming.out.split('\n') : [],
  };
}

function step(name, cmd, args, timeout) {
  job.step = name;
  say(`> ${cmd} ${args.join(' ')}`);
  return new Promise((resolve, reject) => {
    // npm is a .cmd on Windows, which only a shell can start. The command is fixed text, never something a person typed.
    const child = spawn(cmd, args, { cwd: ROOT, shell: WIN && cmd === 'npm', windowsHide: true, env: { ...process.env, GIT_TERMINAL_PROMPT: '0', CI: '1' }, stdio: ['ignore', 'pipe', 'pipe'] });
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error(t('{step}: did not finish in {minutes} minutes', { step: name, minutes: Math.round(timeout / 60_000) })));
    }, timeout);
    child.stdout.on('data', (d) => say(d));
    child.stderr.on('data', (d) => say(d));
    child.on('error', (err) => {
      clearTimeout(timer);
      reject(new Error(`${name}: ${err.message}`));
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) resolve();
      else reject(new Error(t('{step} failed (code {code})', { step: name, code })));
    });
  });
}

/**
 * Start again with the code that is on disk now. Under a supervisor (pm2,
 * systemd) leaving is enough, and it has to look like a failure for systemd's
 * Restart=on-failure. Otherwise a process of its own waits for the port and
 * becomes the new server; what it prints goes to ~/.puente/reinicio.log.
 */
function restart({ port, shutdown }) {
  job.restarting = true;
  job.step = t('Restarting Puente');
  const supervised = process.env.pm_id !== undefined || !!process.env.INVOCATION_ID;
  if (!supervised) {
    const out = fs.openSync(RESTART_LOG, 'w');
    const child = spawn(process.execPath, [path.join(HERE, 'relaunch.mjs'), String(port)], { cwd: ROOT, env: process.env, detached: true, windowsHide: true, stdio: ['ignore', out, out] });
    child.unref();
  }
  // Let the answer reach the browser first.
  setTimeout(() => {
    shutdown();
    process.exit(supervised ? 1 : 0);
  }, 1000);
}

/**
 * Pull, install, build and restart; with `only: 'restart'` just restart.
 * `confirm` has to be the machine's own name, as with the power actions.
 * Returns an error message, or '' once it is on its way: progress is read
 * from updateStatus.
 */
export function startUpdate({ embedded, confirm, only, port, shutdown }) {
  const reason = unsupported(embedded);
  if (reason) return reason;
  if (confirm !== os.hostname()) return t('The action was not confirmed');
  if (job.running || job.restarting) return t('An update is already in progress');
  Object.assign(job, { running: true, step: '', log: [], error: '' });
  (async () => {
    try {
      if (only !== 'restart') {
        // npm rewrites the lockfile on some platforms; that change is npm's, not a person's, and it would block the pull.
        const dirty = await git(['status', '--porcelain', '--untracked-files=no']);
        // Matched by its end: the output arrives trimmed, so the two status columns of the first line cannot be counted on.
        if (dirty.out.split('\n').some((l) => /(^|\s)package-lock\.json$/.test(l))) await git(['checkout', '--', 'package-lock.json']);
        await step(t('Pull the changes'), 'git', ['pull', '--ff-only'], 3 * 60_000);
        await step(t('Install dependencies'), 'npm', ['install', '--no-audit', '--no-fund'], 15 * 60_000);
        await step(t('Build the interface'), 'npm', ['run', 'build'], 10 * 60_000);
      }
      if (process.env.PUENTE_DRY_RUN) say(t('Dry run: Puente would restart here.'));
      else restart({ port, shutdown });
    } catch (err) {
      job.error = err.message;
      say(err.message);
    } finally {
      job.running = false;
      if (!job.restarting) job.step = '';
    }
  })();
  return '';
}
