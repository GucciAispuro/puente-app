// Real terminals on the host. Each one lives on the server and remembers its
// recent output, so a phone that drops its connection finds the terminal as it
// left it. The PTY comes from a package with prebuilt binaries; when it cannot
// load on this machine the rest of Puente keeps working and says why.
import os from 'node:os';
import { uid } from './store.mjs';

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

const describe = (t) => ({ id: t.id, title: t.title, createdAt: t.createdAt, cols: t.cols, rows: t.rows, exited: t.exited });

export async function terminalSupport() {
  await load();
  return { available: !!pty, error: ptyError, shell: shell().name, max: MAX_TERMINALS };
}

export const listTerminals = () => [...terminals.values()].map(describe);

/** Start a terminal. Returns its description, or { error }. */
export async function openTerminal({ cols, rows }) {
  await load();
  if (!pty) return { error: `La terminal no está disponible en esta máquina: ${ptyError}` };
  if (terminals.size >= MAX_TERMINALS) return { error: `Ya hay ${MAX_TERMINALS} terminales abiertas. Cierra alguna` };
  const sh = shell();
  const env = { ...process.env, TERM: 'xterm-256color', COLORTERM: 'truecolor' };
  // Variables Electron sets for itself make no sense inside the user's shell.
  for (const key of Object.keys(env)) if (key.startsWith('ELECTRON_') || key.startsWith('PUENTE_')) delete env[key];
  const size = { cols: clamp(cols, 20, 400, 80), rows: clamp(rows, 5, 200, 24) };
  let proc;
  try {
    proc = pty.spawn(sh.file, sh.args, { name: 'xterm-256color', ...size, cwd: os.homedir(), env });
  } catch (err) {
    return { error: `No se pudo abrir ${sh.name}: ${err.message}` };
  }
  const t = { id: uid(), title: sh.name, createdAt: Date.now(), ...size, exited: false, proc, buffer: '', listeners: new Set() };
  terminals.set(t.id, t);
  proc.onData((data) => {
    t.buffer += data;
    if (t.buffer.length > SCROLLBACK) t.buffer = t.buffer.slice(-SCROLLBACK);
    for (const fn of t.listeners) fn({ t: 'term.out', id: t.id, data });
  });
  proc.onExit(({ exitCode }) => {
    t.exited = true;
    for (const fn of t.listeners) fn({ t: 'term.exit', id: t.id, code: exitCode });
    terminals.delete(t.id);
  });
  return describe(t);
}

const clamp = (n, min, max, fallback) => (Number.isFinite(Number(n)) ? Math.max(min, Math.min(max, Math.floor(Number(n)))) : fallback);

/** Follow a terminal's output. Returns what it printed so far, or null when it does not exist. */
export function attachTerminal(id, listener) {
  const t = terminals.get(id);
  if (!t) return null;
  t.listeners.add(listener);
  return t.buffer;
}

export function detachTerminal(id, listener) {
  terminals.get(id)?.listeners.delete(listener);
}

export function writeTerminal(id, data) {
  const t = terminals.get(id);
  if (t && typeof data === 'string' && data.length <= 100_000) t.proc.write(data);
}

export function resizeTerminal(id, cols, rows) {
  const t = terminals.get(id);
  if (!t) return;
  t.cols = clamp(cols, 20, 400, t.cols);
  t.rows = clamp(rows, 5, 200, t.rows);
  try {
    t.proc.resize(t.cols, t.rows);
  } catch {
    // the process may have just exited
  }
}

export function killTerminal(id) {
  const t = terminals.get(id);
  if (!t) return;
  try {
    t.proc.kill();
  } catch {
    // already gone
  }
}

export function killAllTerminals() {
  for (const id of [...terminals.keys()]) killTerminal(id);
}
