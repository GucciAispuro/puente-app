// Getting Codex to ask Puente before it changes a file.
//
// Codex runs a hook before each tool when one is configured, and the hook can
// say no. Puente passes its hook for the one process it starts, on the command
// line of that process: nothing is written to ~/.codex or to the person's
// repository.
//
// Codex only runs a hook it was told to trust, and skips one it was not
// without a word: the change would go through and Puente would look as if it
// had been asked. So before the first turn Puente asks Codex itself how it
// sees the hook (its identity and the hash of what it would run) and passes
// exactly that as trusted. Only that one: a general "trust every hook" switch
// would also run whatever a cloned repository brings in .codex/hooks.json.
//
// When Codex does not list the hook as trusted (another version, a failure),
// Puente does not pretend: the caller is told this Codex cannot be blocked,
// and says so to the person.
import { VERSION } from './version.mjs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const WIN = process.platform === 'win32';
const HOOK = path.join(path.dirname(fileURLToPath(import.meta.url)), 'codex-hook.mjs');
/** Seconds Codex gives the hook. The hook's own limit is shorter, so it is the hook that answers "no", not Codex that gives up on it. */
const HOOK_TIMEOUT_S = 10;

/** One argument for a shell, quoted so a path with spaces stays one argument. */
export function quote(arg, win = WIN) {
  const s = String(arg);
  if (win) return `"${s.replace(/"/g, '\\"')}"`;
  return `'${s.replace(/'/g, `'\\''`)}'`;
}

/**
 * The command Codex runs as the hook, and what its environment needs. In the
 * desktop app the program that runs JavaScript is the app itself, which only
 * does so when told to through ELECTRON_RUN_AS_NODE. On macOS and Linux that
 * goes in front of the command. On Windows there is no one way to write it
 * that every shell reads, so it goes in the environment Codex is started with.
 */
export function hookCommand({ execPath = process.execPath, electron = !!process.versions.electron, win = WIN, hook = HOOK } = {}) {
  const run = `${quote(execPath, win)} ${quote(hook, win)}`;
  if (!electron) return { command: run, env: {} };
  return win ? { command: run, env: { ELECTRON_RUN_AS_NODE: '1' } } : { command: `ELECTRON_RUN_AS_NODE=1 ${run}`, env: {} };
}

/** A value as TOML, for the -c overrides: the SDK's own `config` splits a key at its dots, and a hook's key has one. */
const toml = (v) => JSON.stringify(v);
const hooksOverride = (command) => `hooks.PreToolUse=[{matcher="*",hooks=[{type="command",command=${toml(command)},timeout=${HOOK_TIMEOUT_S}}]}]`;
const trustOverride = (key, hash) => `hooks.state={${toml(key)}={trusted_hash=${toml(hash)}}}`;

/**
 * Ask Codex how it sees the hooks it would run with these overrides, through
 * its app-server. Resolves with the list for `cwd`.
 */
export function listHooks({ bin, overrides, cwd, env = process.env, timeoutMs = 15_000 }) {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, [...overrides.flatMap((o) => ['-c', o]), 'app-server'], { cwd, env, stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
    let done = false;
    const finish = (err, value) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      child.kill();
      err ? reject(err) : resolve(value);
    };
    const timer = setTimeout(() => finish(new Error('Codex did not answer how it sees the hook')), timeoutMs);
    child.once('error', (err) => finish(err));
    child.once('exit', (code) => finish(new Error(`Codex ended before answering (code ${code})`)));
    child.stdin.on('error', () => {});
    const say = (msg) => child.stdin.write(`${JSON.stringify(msg)}\n`);
    let buffer = '';
    child.stdout.on('data', (d) => {
      buffer += d;
      let at;
      while ((at = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, at);
        buffer = buffer.slice(at + 1);
        let msg;
        try {
          msg = JSON.parse(line);
        } catch {
          continue;
        }
        if (msg.id === 1 && msg.result) {
          say({ method: 'initialized' });
          say({ id: 2, method: 'hooks/list', params: { cwds: [cwd] } });
        } else if (msg.id === 2) {
          if (msg.error) finish(new Error(msg.error.message || 'Codex has no hooks/list'));
          else finish(null, msg.result?.data?.[0]?.hooks || []);
        } else if (msg.id === 1 && msg.error) {
          finish(new Error(msg.error.message || 'Codex refused the question'));
        }
      }
    });
    say({ id: 1, method: 'initialize', params: { clientInfo: { name: 'puente', version: VERSION } } });
  });
}

/** Puente's own hook among the ones Codex lists: the one that came on the command line, running this command. */
const ours = (hooks, command) => hooks.find((h) => h.source === 'sessionFlags' && h.eventName === 'preToolUse' && h.command === command);

const cache = new Map(); // bin + command → what was found out, so Codex is asked once

/**
 * What to start Codex with so that it asks Puente before changing a file.
 * Resolves with:
 *   { guarded: true,  overrides, env }   pass `overrides` as configOverrides and merge `env`
 *   { guarded: false, why, overrides: [], env: {} }   this Codex cannot be made to ask
 * `url` and `token` are where the hook asks and what it shows; they go in the
 * environment of the Codex process, never on a command line.
 */
export async function codexGuard({ bin, cwd, url, token, hook, list = listHooks, fresh = false, win = WIN, trustWindows = process.env.PUENTE_CODEX_HOOK_WINDOWS === '1' }) {
  // On Windows the hook is listed as trusted and still does not stop anything: in the first run of the tests there, on
  // Codex 0.172, a held file was changed with the hook in place. Until that is understood on a Windows machine, Puente
  // does not claim a block it has seen fail. PUENTE_CODEX_HOOK_WINDOWS=1 turns the hook on there, to try it.
  if (win && !trustWindows) return { guarded: false, why: 'on Windows, Codex does not yet run the hook Puente passes it', overrides: [], env: {} };
  const { command, env: extra } = hook || hookCommand();
  const key = `${bin}\n${command}`;
  if (fresh) cache.delete(key);
  if (!cache.has(key)) {
    cache.set(
      key,
      (async () => {
        const base = [hooksOverride(command)];
        const seen = ours(await list({ bin, overrides: base, cwd }), command);
        if (!seen?.key || !seen.currentHash) throw new Error('this Codex does not list the hook Puente passes it');
        const overrides = [...base, trustOverride(seen.key, seen.currentHash)];
        // Asked again with the trust in place: what counts is that Codex itself now calls it trusted.
        const again = ours(await list({ bin, overrides, cwd }), command);
        if (again?.trustStatus !== 'trusted' || again.enabled === false) throw new Error(`this Codex still lists the hook as ${again?.trustStatus || 'missing'}`);
        return overrides;
      })(),
    );
  }
  try {
    const overrides = await cache.get(key);
    return { guarded: true, overrides, env: { ...extra, PUENTE_HOOK_URL: url, PUENTE_BRIDGE_TOKEN: token } };
  } catch (err) {
    // Not remembered: a Codex that is updated meanwhile gets asked again.
    cache.delete(key);
    return { guarded: false, why: err?.message || String(err), overrides: [], env: {} };
  }
}
