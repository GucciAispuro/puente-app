// Boots Puente on a free port with a throwaway PUENTE_HOME and checks that
// state-changing requests and WebSocket upgrades are accepted only from
// Puente's own origin (or one opted in with PUENTE_ALLOWED_ORIGINS).
// Run with: npm test
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

const freePort = () =>
  new Promise((resolve) => {
    const s = net.createServer().listen(0, '127.0.0.1', () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
  });

const port = await freePort();
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'puente-test-'));
const OPTED_IN = 'https://other-puente.example.ts.net';
const server = spawn(process.execPath, ['server/index.mjs'], {
  cwd: root,
  env: { ...process.env, PUENTE_PORT: String(port), PUENTE_HOME: home, PUENTE_TOKEN: '', PUENTE_ALLOWED_ORIGINS: OPTED_IN, PUENTE_DRY_RUN: '1' },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let log = '';
server.stdout.on('data', (d) => (log += d));
server.stderr.on('data', (d) => (log += d));

const post = (pathname, headers) =>
  new Promise((resolve, reject) => {
    const body = '{}';
    const req = http.request({ host: '127.0.0.1', port, path: pathname, method: 'POST', headers: { 'content-type': 'application/json', 'content-length': body.length, ...headers } }, (res) => {
      res.resume();
      res.on('end', () => resolve(res.statusCode));
    });
    req.on('error', reject);
    req.end(body);
  });

const upgrade = (headers) =>
  new Promise((resolve) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, { headers });
    ws.on('open', () => {
      ws.close();
      resolve('open');
    });
    ws.on('unexpected-response', (_req, res) => resolve(res.statusCode));
    ws.on('error', () => resolve('error'));
  });

async function waitUntilUp() {
  for (let i = 0; i < 100; i++) {
    try {
      const code = await new Promise((resolve, reject) => {
        http.get({ host: '127.0.0.1', port, path: '/api/health', headers: { host: `localhost:${port}` } }, (res) => {
          res.resume();
          resolve(res.statusCode);
        }).on('error', reject);
      });
      if (code === 200) return;
    } catch {
      // not listening yet
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`server did not start\n${log}`);
}

const own = `localhost:${port}`;
const cases = [
  ['POST, own origin (localhost)', () => post('/api/push/unsubscribe', { host: own, origin: `http://${own}` }), 200],
  ['POST, own origin (127.0.0.1)', () => post('/api/push/unsubscribe', { host: `127.0.0.1:${port}`, origin: `http://127.0.0.1:${port}` }), 200],
  ['POST, opted-in origin', () => post('/api/push/unsubscribe', { host: own, origin: OPTED_IN }), 200],
  ['POST, localhost on another port', () => post('/api/push/unsubscribe', { host: own, origin: 'http://localhost:3000' }), 403],
  ['POST, another tailnet device', () => post('/api/push/unsubscribe', { host: own, origin: 'https://other.ts.net' }), 403],
  ['POST, unrelated site', () => post('/api/push/unsubscribe', { host: own, origin: 'http://evil.example' }), 403],
  ['POST, Origin: null', () => post('/api/push/unsubscribe', { host: own, origin: 'null' }), 403],
  ['POST, no Origin', () => post('/api/push/unsubscribe', { host: own }), 403],
  ['POST, foreign Host header', () => post('/api/push/unsubscribe', { host: 'evil.example', origin: 'http://evil.example' }), 403],
  ['WebSocket, own origin', () => upgrade({ host: own, origin: `http://${own}` }), 'open'],
  ['WebSocket, localhost on another port', () => upgrade({ host: own, origin: 'http://localhost:3000' }), 403],
  ['WebSocket, another tailnet device', () => upgrade({ host: own, origin: 'https://other.ts.net' }), 403],
  ['WebSocket, no Origin', () => upgrade({ host: own }), 403],
];

let failed = 0;
try {
  await waitUntilUp();
  for (const [name, run, want] of cases) {
    const got = await run();
    const ok = got === want;
    if (!ok) failed++;
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}: got ${got}, want ${want}`);
  }
} catch (err) {
  failed++;
  console.error(err);
} finally {
  server.kill();
  fs.rmSync(home, { recursive: true, force: true });
}
if (failed) {
  console.error(`\n${failed} check(s) failed`);
  process.exit(1);
}
console.log('\nall origin checks passed');
