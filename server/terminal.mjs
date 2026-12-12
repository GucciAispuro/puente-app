// Real terminals on the host. Each one lives on the server and remembers its
// recent output, so a phone that drops its connection finds the terminal as it
// left it. The PTY comes from a package with prebuilt binaries; when it cannot
// load on this machine the rest of Puente keeps working and says why.
import os from 'node:os';
import { uid } from './store.mjs';
import { t } from './i18n.mjs';

const MAX_TERMINALS = 8;
const SCROLLBACK = 400_000; // characters kept per terminal for a client that attaches later

let pty = null;
let ptyError = '';
let loading = null;

function load() {
  loading ??= import('@lydell/node-pty').then(
    (m) => {
      pty = m.default ?? m;
    },
    (err) => {
      ptyError = String(err?.message || err).split('\n')[0];
    },
  );
  return loading;
}

const shell = () => (process.platform === 'win32' ? { file: 'powershell.exe', args: ['-NoLogo'], name: 'PowerShell' } : { file: process.env.SHELL || '/bin/zsh', args: ['-l'], name: (process.env.SHELL || '/bin/zsh').split('/').pop() });

const terminals = new Map();

const describe = (term) => ({ id: term.id, title: term.title, createdAt: term.createdAt, cols: term.cols, rows: term.rows, exited: term.exited });

export async function terminalSupport() {
  await load();
  return { available: !!pty, error: ptyError, shell: shell().name, max: MAX_TERMINALS };
}

export const listTerminals = () => [...terminals.values()].map(describe);

/** Start a terminal. Returns its description, or { error }. */
export async function openTerminal({ cols, rows }) {
  await load();
  if (!pty) return { error: t('The terminal is not available on this machine: {error}', { error: ptyError }) };
  if (terminals.size >= MAX_TERMINALS) return { error: t('{n} terminals are already open. Close one', { n: MAX_TERMINALS }) };
  const sh = shell();
  const env = { ...process.env, TERM: 'xterm-256color', COLORTERM: 'truecolor' };
  // Variables Electron sets for itself make no sense inside the user's shell.
  for (const key of Object.keys(env)) if (key.startsWith('ELECTRON_') || key.startsWith('PUENTE_')) delete env[key];
  const size = { cols: clamp(cols, 20, 400, 80), rows: clamp(rows, 5, 200, 24) };
  let proc;
  try {
    proc = pty.spawn(sh.file, sh.args, { name: 'xterm-256color', ...size, cwd: os.homedir(), env });
  } catch (err) {
    return { error: t('Could not open {name}: {error}', { name: sh.name, error: err.message }) };
  }
  const term = { id: uid(), title: sh.name, createdAt: Date.now(), ...size, exited: false, proc, buffer: '', listeners: new Set() };
  terminals.set(term.id, term);
  proc.onData((data) => {
    term.buffer += data;
    if (term.buffer.length > SCROLLBACK) term.buffer = term.buffer.slice(-SCROLLBACK);
    for (const fn of term.listeners) fn({ t: 'term.out', id: term.id, data });
  });
  proc.onExit(({ exitCode }) => {
    term.exited = true;
    for (const fn of term.listeners) fn({ t: 'term.exit', id: term.id, code: exitCode });
    terminals.delete(term.id);
  });
  return describe(term);
}

const clamp = (n, min, max, fallback) => (Number.isFinite(Number(n)) ? Math.max(min, Math.min(max, Math.floor(Number(n)))) : fallback);

/** Follow a terminal's output. Returns what it printed so far, or null when it does not exist. */
export function attachTerminal(id, listener) {
  const term = terminals.get(id);
  if (!term) return null;
  term.listeners.add(listener);
  return term.buffer;
}

export function detachTerminal(id, listener) {
  terminals.get(id)?.listeners.delete(listener);
}

export function writeTerminal(id, data) {
  const term = terminals.get(id);
  if (term && typeof data === 'string' && data.length <= 100_000) term.proc.write(data);
}

export function resizeTerminal(id, cols, rows) {
  const term = terminals.get(id);
  if (!term) return;
  term.cols = clamp(cols, 20, 400, term.cols);
  term.rows = clamp(rows, 5, 200, term.rows);
  try {
    term.proc.resize(term.cols, term.rows);
  } catch {
    // the process may have just exited
  }
}

export function killTerminal(id) {
  const term = terminals.get(id);
  if (!term) return;
  try {
    term.proc.kill();
  } catch {
    // already gone
  }
}

export function killAllTerminals() {
  for (const id of [...terminals.keys()]) killTerminal(id);
}
