// docs/access.feature, against a real Puente with a stand-in Tailscale.
import assert from 'node:assert/strict';
import fsp from 'node:fs/promises';
import { after, before, test } from 'node:test';
import { createAccess, splitHost, splitOrigin, startupRefusal } from '../server/access.mjs';
import { FAST, live, WIN, fakeTailscale, send, startPuente, tailnetStatus, tempDir, upgrade } from './helpers/puente.mjs';

const MINE = 'mine.tail1234.ts.net';
const OTHER = 'https://x.other-net.ts.net';
const needsTailscale = { skip: WIN ? 'a script cannot stand in for tailscale.exe' : false };
const post = (port, extra) => send(port, { method: 'POST', path: '/api/machine/power', body: '{}', ...extra, headers: { 'Content-Type': 'application/json', ...extra?.headers } });

const dir = tempDir('access');
let puente;
let tailscale;
before(async () => {
  if (FAST) return;
  if (!WIN) tailscale = fakeTailscale(dir, tailnetStatus(MINE));
  puente = await startPuente({ home: dir, pathFirst: tailscale?.bin, env: { PUENTE_ALLOWED_HOSTS: 'puente.example.test' } });
});
after(async () => {
  await puente?.stop();
  await fsp.rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

live('A name from another tailnet is not this machine', async () => {
  assert.equal((await send(puente.port, { path: '/api/health', host: 'x.other-net.ts.net' })).status, 403);
});

live("This machine's own tailnet name and address are answered", needsTailscale, async () => {
  assert.equal((await send(puente.port, { path: '/api/health', host: MINE })).status, 200);
  assert.equal((await send(puente.port, { path: '/api/health', host: `100.101.102.103:${puente.port}` })).status, 200);
});

live("A tailnet address that is not this machine's is refused", async () => {
  assert.equal((await send(puente.port, { path: '/api/health', host: `100.64.0.9:${puente.port}` })).status, 403);
});

live('Until Tailscale has said who this machine is, tailnet names are refused', async () => {
  const lone = await startPuente({ pathFirst: tempDir('empty-bin'), env: { PATH: tempDir('empty-bin') } });
  try {
    assert.equal((await send(lone.port, { path: '/api/health', host: MINE })).status, 403);
    assert.equal((await send(lone.port, { path: '/api/health' })).status, 200);
  } finally {
    await lone.stop();
  }
});

live('Tailscale turned on after Puente is recognised without a restart', needsTailscale, async () => {
  const home = tempDir('late');
  const late = fakeTailscale(home, null);
  const p = await startPuente({ home, pathFirst: late.bin, env: { PUENTE_TAILNET_RETRY_MS: '0' } });
  try {
    assert.equal((await send(p.port, { path: '/api/health', host: MINE })).status, 403);
    late.write(tailnetStatus(MINE));
    assert.equal((await send(p.port, { path: '/api/health', host: MINE })).status, 200);
  } finally {
    await p.stop();
  }
});

live('Localhost and 127.0.0.1 are answered on their own port', async () => {
  for (const host of [`localhost:${puente.port}`, `127.0.0.1:${puente.port}`]) {
    assert.equal((await send(puente.port, { path: '/api/health', host })).status, 200);
    assert.equal(await upgrade(puente.port, { host, origin: `http://${host}` }), 101);
    assert.notEqual((await post(puente.port, { host, headers: { Origin: `http://${host}` } })).status, 403);
  }
});

live('A host named in PUENTE_ALLOWED_HOSTS is answered', async () => {
  assert.equal((await send(puente.port, { path: '/api/health', host: 'puente.example.test' })).status, 200);
});

live("A page from another tailnet cannot open the console's socket", async () => {
  assert.equal(await upgrade(puente.port, { path: '/ws', origin: OTHER }), 403);
});

live("A page from another tailnet cannot open the screen's socket", async () => {
  assert.equal(await upgrade(puente.port, { path: '/vnc', origin: OTHER }), 403);
});

live('A page from another tailnet cannot send a command', async () => {
  assert.equal((await post(puente.port, { headers: { Origin: OTHER } })).status, 403);
});

live('Another local app on another port is not this console', async () => {
  const origin = 'http://localhost:3000';
  assert.equal(await upgrade(puente.port, { origin }), 403);
  assert.equal(await upgrade(puente.port, { path: '/vnc', origin }), 403);
  assert.equal((await post(puente.port, { headers: { Origin: origin } })).status, 403);
});

live("A page on this machine's own tailnet name is this console", needsTailscale, async () => {
  assert.equal(await upgrade(puente.port, { host: MINE, origin: `https://${MINE}` }), 101);
  assert.notEqual((await post(puente.port, { host: MINE, headers: { Origin: `https://${MINE}` } })).status, 403);
  // Its name with another tailnet's page in front is still another page.
  assert.equal(await upgrade(puente.port, { host: MINE, origin: OTHER }), 403);
});

live('A command without an Origin is refused', async () => {
  assert.equal((await post(puente.port)).status, 403);
});

live('Another machine of the same owner can still be shown in a frame', needsTailscale, async () => {
  // The answer to the first page may come before Tailscale's; the policy is on every page after it.
  let policy = '';
  for (let i = 0; i < 40 && !policy.includes('ts.net'); i++) {
    const page = await send(puente.port, { path: '/' });
    policy = /content-security-policy: ([^\r\n]+)/i.exec(page.raw)?.[1] || '';
    if (!policy.includes('ts.net')) await new Promise((r) => setTimeout(r, 100));
  }
  if (!policy) return; // the interface is not built on this machine, so no page carries the policy
  assert.match(policy, /https:\/\/\*\.tail1234\.ts\.net/);
  assert.doesNotMatch(policy, /other-net/);
});

live('The development server\'s origin is allowed only when Puente was started by it', async () => {
  const origin = 'http://localhost:5173';
  assert.equal(await upgrade(puente.port, { origin }), 403);
  const dev = await startPuente({ env: { PUENTE_DEV_ORIGIN: origin } });
  try {
    assert.equal(await upgrade(dev.port, { origin }), 101);
    assert.equal(await upgrade(dev.port, { origin: 'http://localhost:5174' }), 403);
    assert.equal(await upgrade(dev.port, { origin: 'https://localhost:5173' }), 403);
  } finally {
    await dev.stop();
  }
});

live('Listening outside loopback without a token does not start', async () => {
  const ended = await startPuente({ env: { PUENTE_HOST: '0.0.0.0' }, expectExit: true });
  await ended.stop();
  assert.equal(ended.timedOut, undefined, 'it kept running');
  assert.notEqual(ended.code, 0);
  assert.match(ended.output, /PUENTE_TOKEN/);
  assert.doesNotMatch(ended.output, /Puente at /);
});

live('Listening outside loopback with a token starts', async () => {
  const open = await startPuente({ env: { PUENTE_HOST: '0.0.0.0', PUENTE_TOKEN: 'a-long-token-for-the-test' } });
  try {
    assert.equal((await send(open.port, { path: '/api/health', headers: { Cookie: 'puente_token=a-long-token-for-the-test' } })).status, 200);
    assert.equal((await send(open.port, { path: '/api/health' })).status, 401);
  } finally {
    await open.stop();
  }
});

// ---- the rules on their own -------------------------------------------------

test('splitHost reads names, ports and bracketed addresses, and refuses what is not a host', () => {
  assert.deepEqual(splitHost('LocalHost:4517'), { host: 'localhost', port: '4517' });
  assert.deepEqual(splitHost('mine.ts.net'), { host: 'mine.ts.net', port: '' });
  assert.deepEqual(splitHost('[::1]:4517'), { host: '::1', port: '4517' });
  assert.deepEqual(splitHost('[::1]'), { host: '::1', port: '' });
  for (const bad of [undefined, '', ' ', 'a b', 'a/b', 'user@host', '[::1', '[::1]x', 'host:port', 'a:1:2', 'host:123456']) assert.equal(splitHost(bad), null, String(bad));
});

test('splitOrigin fills in the port of the scheme and refuses what is not an origin', () => {
  assert.deepEqual(splitOrigin('https://Mine.ts.net'), { host: 'mine.ts.net', port: '443', scheme: 'https:' });
  assert.deepEqual(splitOrigin('http://localhost:4517'), { host: 'localhost', port: '4517', scheme: 'http:' });
  assert.deepEqual(splitOrigin('http://[::1]:8080'), { host: '::1', port: '8080', scheme: 'http:' });
  assert.deepEqual(splitOrigin('http://localhost'), { host: 'localhost', port: '80', scheme: 'http:' });
  for (const bad of [undefined, '', 'null', 'localhost:4517', 'http://localhost/path', 'http://a b', 'file:///x', 'ftp://host', 'http://user:pw@host', 'http://u@host']) assert.equal(splitOrigin(bad), null, String(bad));
});

test('sameOrigin compares host and port, with the scheme\'s own port for a Host without one', () => {
  const a = createAccess();
  assert.equal(a.sameOrigin('http://localhost:4517', 'localhost:4517'), true);
  assert.equal(a.sameOrigin('http://localhost:3000', 'localhost:4517'), false);
  assert.equal(a.sameOrigin('http://127.0.0.1:4517', 'localhost:4517'), false);
  assert.equal(a.sameOrigin('https://mine.ts.net', 'mine.ts.net'), true);
  assert.equal(a.sameOrigin('https://mine.ts.net', 'mine.ts.net:443'), true);
  assert.equal(a.sameOrigin('https://mine.ts.net:8443', 'mine.ts.net'), false);
  assert.equal(a.sameOrigin('http://mine.ts.net', 'mine.ts.net'), true);
  assert.equal(a.sameOrigin('https://x.other.ts.net', 'mine.ts.net'), false);
  assert.equal(a.sameOrigin(undefined, 'localhost:4517'), false);
  assert.equal(a.sameOrigin('http://localhost:4517', undefined), false);
  assert.equal(a.sameOrigin('null', 'localhost:4517'), false);
});

test('the development origin has to match in scheme, host and port', () => {
  const a = createAccess({ devOrigin: 'http://localhost:5173' });
  assert.equal(a.sameOrigin('http://localhost:5173', 'localhost:4517'), true);
  assert.equal(a.sameOrigin('http://localhost:5174', 'localhost:4517'), false);
  assert.equal(a.sameOrigin('https://localhost:5173', 'localhost:4517'), false);
  assert.equal(a.sameOrigin('http://127.0.0.1:5173', 'localhost:4517'), false);
  // Something that is not an origin allows nothing.
  assert.equal(createAccess({ devOrigin: 'localhost:5173' }).sameOrigin('http://localhost:5173', 'localhost:4517'), false);
});

test('hostAllowed knows the machine by its name, its listening address and the extra hosts', async () => {
  const a = createAccess({ hostname: 'Studio.local', bindHost: '192.168.1.20', extraHosts: [' Puente.Example.test ', ''] });
  for (const ok of ['localhost', '127.0.0.1:4517', '[::1]:4517', 'studio.local', 'studio', 'STUDIO:4517', '192.168.1.20:4517', 'puente.example.test']) assert.equal(await a.hostAllowed(ok), true, ok);
  for (const no of ['', undefined, 'other', '192.168.1.21', 'evil.ts.net', 'a b']) assert.equal(await a.hostAllowed(no), false, String(no));
  // "Every address" is not a name of this machine.
  assert.equal(await createAccess({ bindHost: '0.0.0.0' }).hostAllowed('0.0.0.0'), false);
  assert.equal(await createAccess({ bindHost: '::' }).hostAllowed('[::]'), false);
});

test('hostAllowed asks Tailscale again only for names that could be ours, and not more often than it should', async () => {
  let who = null;
  let asked = 0;
  let clock = 1000;
  const a = createAccess({ identity: async () => (asked++, who), now: () => clock, keepMs: 60_000, retryMs: 3000 });
  assert.equal(await a.hostAllowed('mine.tail1234.ts.net'), false);
  assert.equal(asked, 1);
  who = { dnsName: 'Mine.tail1234.ts.net.', ips: ['100.101.102.103', 'fd7a:115c:a1e0::1'] };
  // Asked a moment ago: not again yet.
  assert.equal(await a.hostAllowed('mine.tail1234.ts.net'), false);
  assert.equal(asked, 1);
  clock += 3001;
  assert.equal(await a.hostAllowed('mine.tail1234.ts.net:443'), true);
  assert.equal(asked, 2);
  assert.equal(await a.hostAllowed('100.101.102.103'), true);
  assert.equal(await a.hostAllowed('[fd7a:115c:a1e0::1]:4517'), true);
  clock += 3001;
  // A name that could not be Tailscale's is not worth asking about.
  assert.equal(await a.hostAllowed('example.com'), false);
  assert.equal(asked, 2);
  assert.equal(await a.hostAllowed('100.64.0.9'), false);
  assert.equal(asked, 3);
  assert.equal(await a.hostAllowed('x.other-net.ts.net'), false);
  assert.equal(await a.hostAllowed('10.0.0.1'), false);
  assert.equal(await a.hostAllowed('100.63.0.1'), false);
  assert.equal(await a.hostAllowed('100.128.0.1'), false);
  assert.equal(asked, 3);
  // What it said is refreshed once it is old, and forgotten when Tailscale goes away.
  clock += 60_001;
  who = null;
  assert.equal(await a.hostAllowed('mine.tail1234.ts.net'), false);
  assert.equal(asked, 4);
});

test('a Tailscale that fails to answer leaves nothing allowed, and two askers share one question', async () => {
  let asked = 0;
  let fail = true;
  let clock = 0;
  const a = createAccess({
    identity: async () => {
      asked++;
      if (fail) throw new Error('down');
      return { dnsName: 'mine.tail1234.ts.net' };
    },
    now: () => clock,
    retryMs: 10,
  });
  assert.deepEqual(await Promise.all([a.hostAllowed('mine.tail1234.ts.net'), a.hostAllowed('mine.tail1234.ts.net')]), [false, false]);
  assert.equal(asked, 1);
  fail = false;
  clock = 11;
  assert.equal(await a.hostAllowed('mine.tail1234.ts.net'), true);
  fail = true;
  await a.refresh();
  assert.equal(await a.hostAllowed('mine.tail1234.ts.net'), false);
});

test('startupRefusal lets loopback through and asks for a token everywhere else', () => {
  for (const host of ['127.0.0.1', 'localhost', '::1', '[::1]', '127.0.0.2', 'LOCALHOST']) assert.equal(startupRefusal({ bindHost: host, token: '' }), '', host);
  for (const host of ['0.0.0.0', '::', '192.168.1.20', '100.101.102.103']) {
    assert.match(startupRefusal({ bindHost: host, token: '' }), /PUENTE_TOKEN/, host);
    assert.equal(startupRefusal({ bindHost: host, token: 'x' }), '', host);
  }
});
