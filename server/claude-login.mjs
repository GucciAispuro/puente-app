// Sign in to Claude Code again from Puente. Claude Code's own `auth login`
// does the signing in: Puente starts it, shows the page it prints, and hands
// it the code the page gives. Nothing of the account passes through Puente
// except that one-use code, and none of the CLI's output is sent to a browser
// other than the address of the sign-in page.
import { execFile, spawn } from 'node:child_process';
import { claudeCli } from './claude.mjs';
import { t } from './i18n.mjs';

const defaultCommand = () => {
  const file = claudeCli();
  return file ? { file, args: [] } : null;
};

/** What Claude Code says when the login ended, in a conversation's error. */
export function needsClaudeLogin(text) {
  return /authentication_failed|failed to authenticate|claude auth login|run \/login|oauth token has expired|invalid api key/i.test(String(text || ''));
}

export function createClaudeLogin({ command = defaultCommand, env = process.env, now = Date.now, limitMs = 600_000, urlWaitMs = 15_000, answerWaitMs = 30_000 } = {}) {
  /** The sign-in under way, or how the last one ended. */
  let session = null;

  const view = () => {
    if (!session) return { state: 'idle' };
    const { state, url, error } = session;
    return { state, ...(state === 'waiting' && url ? { url } : {}), ...(error ? { error } : {}) };
  };

  function status() {
    const cmd = command();
    if (!cmd) return Promise.resolve({ available: false, auth: 'unknown', expiresAt: null });
    return new Promise((resolve) => {
      execFile(cmd.file, [...cmd.args, 'auth', 'status'], { env, timeout: 8_000, maxBuffer: 65_536, windowsHide: true }, (_error, stdout) => {
        let answer;
        try {
          answer = JSON.parse(String(stdout));
        } catch {}
        if (typeof answer?.loggedIn !== 'boolean') return resolve({ available: true, auth: 'unknown', expiresAt: null });
        const ends = answer.loginExpiresAt == null ? NaN : typeof answer.loginExpiresAt === 'number' ? answer.loginExpiresAt : Date.parse(answer.loginExpiresAt);
        const expiresAt = Number.isFinite(ends) ? ends : null;
        const auth = !answer.loggedIn ? 'signedOut' : expiresAt !== null && expiresAt <= now() ? 'expired' : 'signedIn';
        resolve({ available: true, auth, expiresAt });
      });
    });
  }

  /** Start `auth login`, or join the one already waiting. Answers once the page is known. */
  function start() {
    if (session?.state === 'waiting') return session.ready;
    const cmd = command();
    if (!cmd) return Promise.reject(new Error(t('Claude Code is not installed on this machine.')));
    const mine = { state: 'waiting', url: '', error: '' };
    session = mine;
    let child;
    try {
      child = spawn(cmd.file, [...cmd.args, 'auth', 'login'], { env, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    } catch {
      session = null;
      return Promise.reject(new Error(t('Could not start Claude Code.')));
    }
    mine.child = child;
    let output = '';
    let known;
    // Not `view`: that reads the current sign-in, and this answer is about this one.
    const answer = () => {
      const { state, url, error } = mine;
      return { state, ...(state === 'waiting' && url ? { url } : {}), ...(error ? { error } : {}) };
    };
    mine.ready = new Promise((resolve) => (known = () => resolve(answer())));
    mine.closed = new Promise((resolve) => (mine.onClosed = resolve));
    const end = (state, error = '') => {
      if (mine.state !== 'waiting') return;
      mine.state = state;
      mine.error = error;
      clearTimeout(limit);
      clearTimeout(urlWait);
      known();
      mine.onClosed();
    };
    const read = (chunk) => {
      output = (output + chunk).slice(-8_192);
      if (mine.url) return;
      const found = /https:\/\/[^\s"'<>]+/.exec(output);
      // The address is whole once something follows it.
      if (found && found.index + found[0].length < output.length) {
        mine.url = found[0];
        known();
      }
    };
    child.stdout.on('data', read);
    child.stderr.on('data', read);
    child.stdin.on('error', () => {});
    child.once('error', () => end('failed', t('Could not start Claude Code.')));
    child.once('close', (code) => {
      if (code === 0) end('done');
      else if (/code wasn.t accepted|invalid code/i.test(output)) end('failed', t('That code was not accepted. Start again to get a new one.'));
      else end('failed', t('The sign-in closed without confirmation. Start again.'));
    });
    const limit = setTimeout(() => {
      end('failed', t('The sign-in took too long. Start again.'));
      child.kill();
    }, limitMs);
    const urlWait = setTimeout(() => {
      if (mine.url || mine.state !== 'waiting') return;
      end('failed', t('Claude Code did not give a sign-in page. Sign in with "claude auth login" in a terminal on this machine.'));
      child.kill();
    }, urlWaitMs);
    limit.unref?.();
    urlWait.unref?.();
    return mine.ready.then((first) => {
      if (first.state === 'failed') throw new Error(first.error);
      return first;
    });
  }

  /** Hand Claude Code the code from the sign-in page and wait for its verdict. */
  async function code(text) {
    if (typeof text !== 'string' || !text.trim() || text.length > 4_000 || /[\r\n\0]/.test(text.trim())) throw new Error(t('That does not look like a sign-in code.'));
    const mine = session;
    if (mine?.state !== 'waiting') throw new Error(t('No sign-in is waiting. Start again.'));
    mine.child.stdin.write(`${text.trim()}\n`);
    let timer;
    await Promise.race([mine.closed, new Promise((resolve) => (timer = setTimeout(resolve, answerWaitMs)))]);
    clearTimeout(timer);
    const { state, error } = mine;
    return { state, ...(error ? { error } : {}) };
  }

  function cancel() {
    const mine = session;
    session = null;
    if (mine?.state === 'waiting') {
      mine.state = 'failed';
      mine.child.kill();
      mine.onClosed();
    }
  }

  return { status, start, code, cancel, current: view };
}

/** The one sign-in of this Puente. */
export const claudeLogin = createClaudeLogin();
