// Where Claude Code runs from. The Agent SDK installs its own copy as a
// platform package (several hundred MB, under Anthropic's terms). The packaged
// app leaves that copy out and uses the Claude Code already installed on the
// machine, the same way it does with Codex.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { t } from './i18n.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const WIN = process.platform === 'win32';

/** The SDK's own copy for this platform, present after a plain `npm install`. */
function bundled() {
  const prefix = `claude-agent-sdk-${process.platform}-${process.arch}`;
  try {
    return fs.readdirSync(path.join(HERE, '..', 'node_modules', '@anthropic-ai')).some((name) => name === prefix || name.startsWith(`${prefix}-`));
  } catch {
    return false;
  }
}

/**
 * `undefined` when the SDK runs its own copy, a path when Puente points it at
 * the installed one, `null` when this machine has neither. The SDK's copy goes
 * first because it is the version the SDK was built against.
 */
export function claudeBin() {
  if (process.env.PUENTE_CLAUDE_BIN) return process.env.PUENTE_CLAUDE_BIN;
  if (bundled()) return undefined;
  const name = WIN ? 'claude.exe' : 'claude';
  const home = os.homedir();
  const standard = WIN
    ? [path.join(home, '.local', 'bin')]
    : [path.join(home, '.local', 'bin'), path.join(home, '.claude', 'local'), '/opt/homebrew/bin', '/usr/local/bin'];
  // PATH first: it is the Claude Code this person runs, which can be newer than a copy left in a standard place.
  const dirs = [...(process.env.PATH || '').split(path.delimiter).filter(Boolean), ...standard];
  return dirs.map((dir) => path.join(dir, name)).find((p) => fs.existsSync(p)) || null;
}

export const claudeInstalled = () => claudeBin() !== null;

/** The Claude Code to run as a command (`claude auth ...`): the SDK's own copy when that is what the agents use. */
export function claudeCli() {
  const bin = claudeBin();
  if (bin !== undefined) return bin;
  const base = path.join(HERE, '..', 'node_modules', '@anthropic-ai');
  const prefix = `claude-agent-sdk-${process.platform}-${process.arch}`;
  const name = WIN ? 'claude.exe' : 'claude';
  const musl = process.platform === 'linux' && !process.report?.getReport?.().header?.glibcVersionRuntime;
  let found = [];
  try {
    found = fs.readdirSync(base).filter((dir) => dir === prefix || dir.startsWith(`${prefix}-`));
  } catch {}
  // On Linux both builds can be installed; only the one for this C library runs.
  found.sort((a, b) => Number(a.endsWith('-musl') !== musl) - Number(b.endsWith('-musl') !== musl));
  return found.map((dir) => path.join(base, dir, name)).find((file) => fs.existsSync(file)) || null;
}

/** What the SDK's `query` needs to find Claude Code. Throws when there is nothing to run. */
export function claudeLaunch() {
  const bin = claudeBin();
  if (bin === null) throw new Error(t('Claude Code is not installed on this machine. Install it (https://code.claude.com/docs/en/setup) or set its path with PUENTE_CLAUDE_BIN.'));
  return bin ? { pathToClaudeCodeExecutable: bin } : {};
}
