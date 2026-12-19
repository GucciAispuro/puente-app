// docs/claude-login.feature. Claude Code is a stand-in: no account is touched.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { createClaudeLogin, needsClaudeLogin } from '../server/claude-login.mjs';
import { ROOT, WIN, live, send, startPuente, tempDir } from './helpers/puente.mjs';

const FAKE = path.join(ROOT, 'test', 'helpers', 'fake-claude.mjs');

/** A sign-in service over the stand-in, with its own folder of state. */
function service({ mode = 'code', signed = false, ends, ...options } = {}) {
  const dir = tempDir('claude');
  if (signed) fs.writeFileSync(path.join(dir, 'signed'), '');
  const env = { ...process.env, FAKE_CLAUDE_DIR: dir, FAKE_CLAUDE: mode, FAKE_CLAUDE_ENDS: ends || '' };
  const login = createClaudeLogin({ command: () => ({ file: process.execPath, args: [FAKE] }), env, ...options });
  const runs = () => (fs.existsSync(path.join(dir, 'runs')) ? fs.readFileSync(path.join(dir, 'runs'), 'utf8').trim().split('\n') : []);
  return { login, dir, runs };
}
const gone = async (pid) => {
  for (let i = 0; i < 100; i++) {
    try {
      process.kill(Number(pid), 0);
    } catch {
      return true;
    }
    await new Promise((r) => setTimeout(r, 30));
  }
  return false;
};

test('The status says the account is signed in and when the sign-in ends', async () => {
  const ends = new Date(Date.now() + 86_400_000).toISOString();
  const { login } = service({ signed: true, ends });
  assert.deepEqual(await login.status(), { available: true, auth: 'signedIn', expiresAt: Date.parse(ends) });
});

test('The status says signed out when Claude Code says so', async () => {
  const { login } = service();
  assert.deepEqual(await login.status(), { available: true, auth: 'signedOut', expiresAt: null });
});

test('A sign-in whose date has passed counts as expired', async () => {
  const ends = new Date(Date.now() - 60_000).toISOString();
  const { login } = service({ signed: true, ends });
  assert.deepEqual(await login.status(), { available: true, auth: 'expired', expiresAt: Date.parse(ends) });
});

test('A machine without Claude Code says so', async () => {
  const login = createClaudeLogin({ command: () => null });
  assert.deepEqual(await login.status(), { available: false, auth: 'unknown', expiresAt: null });
  await assert.rejects(login.start(), /not installed/);
  assert.equal(login.current().state, 'idle');
});

test('Starting the sign-in gives the page to open', async () => {
  const { login } = service();
  assert.deepEqual(await login.start(), { state: 'waiting', url: 'https://claude.ai/oauth/authorize?fake=1' });
  assert.deepEqual(login.current(), { state: 'waiting', url: 'https://claude.ai/oauth/authorize?fake=1' });
  login.cancel();
});

test('The right code finishes the sign-in', async () => {
  const { login } = service();
  await login.start();
  assert.deepEqual(await login.code('  good#code '), { state: 'done' });
  assert.equal((await login.status()).auth, 'signedIn');
});

test('A wrong code fails with a reason and a new start gives a new page', async () => {
  const { login } = service();
  await login.start();
  const answer = await login.code('wrong');
  assert.equal(answer.state, 'failed');
  assert.match(answer.error, /code was not accepted/);
  assert.equal((await login.status()).auth, 'signedOut');
  assert.deepEqual(await login.start(), { state: 'waiting', url: 'https://claude.ai/oauth/authorize?fake=2' });
  login.cancel();
});

test("A sign-in finished in the machine's own browser needs no code", async () => {
  const { login } = service({ mode: 'browser' });
  assert.equal((await login.start()).state, 'waiting');
  for (let i = 0; i < 100 && login.current().state === 'waiting'; i++) await new Promise((r) => setTimeout(r, 30));
  assert.deepEqual(login.current(), { state: 'done' });
});

test('A second start while one waits returns the same page', async () => {
  const { login, runs } = service();
  const [first, second] = await Promise.all([login.start(), login.start()]);
  const third = await login.start();
  assert.deepEqual(second, first);
  assert.deepEqual(third, first);
  assert.equal(runs().length, 1);
  login.cancel();
});

test('A sign-in nobody finishes is closed after the limit', async () => {
  const { login, runs } = service({ limitMs: 400 });
  await login.start();
  for (let i = 0; i < 100 && login.current().state === 'waiting'; i++) await new Promise((r) => setTimeout(r, 30));
  const now = login.current();
  assert.equal(now.state, 'failed');
  assert.match(now.error, /took too long/);
  assert.equal(await gone(runs()[0]), true);
});

test('A code with a line break is refused', async () => {
  const { login } = service();
  await login.start();
  for (const bad of ['good#code\nmore', '', '   ', 'x'.repeat(4001), 42, null]) await assert.rejects(login.code(bad), /code/i);
  assert.equal(login.current().state, 'waiting');
  assert.deepEqual(await login.code('good#code'), { state: 'done' });
});

test('Cancelling closes the sign-in', async () => {
  const { login, runs } = service();
  await login.start();
  login.cancel();
  assert.deepEqual(login.current(), { state: 'idle' });
  assert.equal(await gone(runs()[0]), true);
  await assert.rejects(login.code('good#code'), /No sign-in is waiting/);
});

test('An authentication failure is recognised so the conversation can offer the button', () => {
  for (const text of [
    'Failed to authenticate: this login reached its time limit and cannot be renewed. Run `claude auth login` to sign in again.',
    'Model error: authentication_failed',
    'Invalid API key · Please run /login',
    'OAuth token has expired. Please obtain a new token or refresh your existing token.',
  ]) {
    assert.equal(needsClaudeLogin(text), true, text);
  }
  for (const text of ['Reached the maximum number of turns', 'Model error: overloaded_error', '', undefined]) assert.equal(needsClaudeLogin(text), false, String(text));
});

live('The sign-in works over the API of a running Puente', { skip: WIN && 'a script cannot stand in for claude.exe' }, async () => {
  const dir = tempDir('claude');
  const puente = await startPuente({ env: { PUENTE_CLAUDE_BIN: FAKE, FAKE_CLAUDE_DIR: dir, FAKE_CLAUDE: 'code' } });
  try {
    const origin = { Origin: `http://127.0.0.1:${puente.port}`, 'Content-Type': 'application/json' };
    const call = async (method, target, body) => {
      const res = await send(puente.port, { method, path: target, headers: origin, body: body && JSON.stringify(body) });
      return { status: res.status, ...JSON.parse(res.body) };
    };
    assert.equal((await call('GET', '/api/subscriptions')).claude.auth, 'signedOut');
    // Another site cannot start it.
    assert.equal((await send(puente.port, { method: 'POST', path: '/api/claude/login', headers: { Origin: 'http://evil.example' } })).status, 403);
    const started = await call('POST', '/api/claude/login');
    assert.equal(started.state, 'waiting');
    assert.match(started.url, /^https:\/\/claude\.ai\//);
    assert.equal((await call('GET', '/api/subscriptions')).claude.login.url, started.url);
    assert.equal((await call('POST', '/api/claude/login/code', { code: 'a\nb' })).status, 400);
    assert.equal((await call('POST', '/api/claude/login/code', { code: 'good#code' })).state, 'done');
    const after = await call('GET', '/api/subscriptions');
    assert.equal(after.claude.auth, 'signedIn');
    assert.equal(after.claude.login.state, 'done');
  } finally {
    await puente.stop();
  }
});
