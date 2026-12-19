// A real Puente for a test: its own home folder, its own port and, when the
// test says what Tailscale should answer, a stand-in `tailscale` on its PATH.
// Nothing of the machine's own ~/.puente or tailnet is read or written.
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { WebSocket } from 'ws';

import { test } from 'node:test';

/**
 * A fast run (PUENTE_TEST_FAST=1) keeps only what runs inside the test
 * process. That is what every mutant is tried against, hundreds of times, so
 * the tests that start a Puente or an engine are declared with `live` and
 * stay out of it.
 */
export const FAST = !!process.env.PUENTE_TEST_FAST;
export const live = FAST ? (name, ...rest) => test.skip(name, ...rest) : test;

export const ROOT = path.dirname(path.dirname(path.dirname(fileURLToPath(import.meta.url))));
export const WIN = process.platform === 'win32';

export const tempDir = (label) => fs.mkdtempSync(path.join(os.tmpdir(), `puente-${label}-`));

export const freePort = () =>
  new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });

/**
 * A `tailscale` that answers `status --json` with whatever is in the file
 * next to it, so a test can change the answer while Puente runs. Not on
 * Windows, where a script cannot stand in for an .exe: those tests skip.
 */
export function fakeTailscale(dir, status) {
  const bin = path.join(dir, 'bin');
  fs.mkdirSync(bin, { recursive: true });
  const file = path.join(bin, 'status.json');
  const write = (next) => fs.writeFileSync(file, next === null ? '' : JSON.stringify(next));
  write(status);
  const script = path.join(bin, 'tailscale');
  fs.writeFileSync(
    script,
    `#!/bin/sh\ncase "$1" in\n  version) echo 1.0.0 ;;\n  status) if [ -s "${file}" ]; then cat "${file}"; else echo "Tailscale is stopped." >&2; exit 1; fi ;;\n  *) echo "{}" ;;\nesac\n`,
    { mode: 0o755 },
  );
  return { bin, write };
}

export const tailnetStatus = (dnsName, ips = ['100.101.102.103']) => ({ BackendState: 'Running', MagicDNSSuffix: dnsName.split('.').slice(1).join('.'), Self: { DNSName: `${dnsName}.`, TailscaleIPs: ips, OS: 'linux', UserID: 1, Online: true }, Peer: {} });

/** Start Puente and wait until it listens. `home` defaults to a new temp folder; `expectExit` resolves with how it ended instead. */
export async function startPuente({ env = {}, home, pathFirst, expectExit = false } = {}) {
  const dir = home || tempDir('home');
  const port = Number(env.PUENTE_PORT) || (await freePort());
  const child = spawn(process.execPath, [path.join(ROOT, 'server', 'index.mjs')], {
    cwd: ROOT,
    env: {
      ...process.env,
      HOME: dir,
      USERPROFILE: dir,
      PUENTE_HOME: path.join(dir, '.puente'),
      PUENTE_PORT: String(port),
      PUENTE_LANG: 'en',
      PUENTE_ALLOWED_HOSTS: '',
      PUENTE_TOKEN: '',
      PUENTE_HOST: '',
      // An empty folder first, so the machine's own tailscale is never asked unless the test supplies one.
      PATH: [pathFirst, process.env.PATH].filter(Boolean).join(path.delimiter),
      ...env,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  child.stdout.on('data', (d) => (output += d));
  child.stderr.on('data', (d) => (output += d));
  const exited = new Promise((resolve) => child.once('exit', (code, signal) => resolve({ code, signal, output })));
  const stop = async () => {
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    await exited;
  };
  if (expectExit) return { ...(await Promise.race([exited, new Promise((r) => setTimeout(() => r({ code: null, output, timedOut: true }), 8000))])), stop, port };
  const deadline = Date.now() + 15000;
  while (!/Puente at /.test(output)) {
    if (child.exitCode !== null) throw new Error(`Puente ended while starting:\n${output}`);
    if (Date.now() > deadline) {
      await stop();
      throw new Error(`Puente did not start:\n${output}`);
    }
    await new Promise((r) => setTimeout(r, 50));
  }
  /** Ask it to close as a person would, so it saves what it has, and wait for it. */
  const close = async () => {
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGTERM');
    const timer = setTimeout(() => child.kill('SIGKILL'), 5000);
    await exited;
    clearTimeout(timer);
  };
  return { port, home: dir, stop, close, exited, alive: () => child.exitCode === null && child.signalCode === null, output: () => output };
}

/**
 * One HTTP request with the headers exactly as given, the Host included, which
 * `fetch` would not let a test choose. `path` goes on the request line as it
 * is, so a malformed one reaches the server. Resolves with { status, body }.
 */
export function send(port, { method = 'GET', path: target = '/', host = `127.0.0.1:${port}`, headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const socket = net.connect({ port, host: '127.0.0.1' });
    let raw = '';
    const finish = () => {
      const status = Number(/^HTTP\/1\.1 (\d{3})/.exec(raw)?.[1] || 0);
      const split = raw.indexOf('\r\n\r\n');
      let body = raw.slice(split + 4);
      // An answer sent in chunks carries each one's length in front of it.
      if (/^transfer-encoding:\s*chunked/im.test(raw.slice(0, split))) {
        let whole = '';
        for (let at = 0; at < body.length; ) {
          const end = body.indexOf('\r\n', at);
          const size = parseInt(body.slice(at, end), 16);
          if (!(size > 0)) break;
          whole += Buffer.from(body, 'utf8').subarray(Buffer.byteLength(body.slice(0, end + 2)), Buffer.byteLength(body.slice(0, end + 2)) + size).toString('utf8');
          at = end + 2 + Buffer.from(body, 'utf8').subarray(Buffer.byteLength(body.slice(0, end + 2)), Buffer.byteLength(body.slice(0, end + 2)) + size).toString('utf8').length + 2;
        }
        body = whole;
      }
      resolve({ status, body, raw });
    };
    socket.setTimeout(5000, () => socket.destroy(new Error('no answer')));
    socket.once('error', (err) => (raw ? finish() : reject(err)));
    socket.on('data', (d) => (raw += d));
    socket.once('close', finish);
    const lines = [`${method} ${target} HTTP/1.1`, `Host: ${host}`, 'Connection: close', ...Object.entries(headers).map(([k, v]) => `${k}: ${v}`)];
    if (body !== undefined) lines.push(`Content-Length: ${Buffer.byteLength(body)}`);
    socket.write(`${lines.join('\r\n')}\r\n\r\n${body ?? ''}`);
  });
}

/** Ask for a WebSocket and report the status line: 101 when it was accepted. */
export function upgrade(port, { path: target = '/ws', host = `127.0.0.1:${port}`, origin, headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({
      port,
      host: '127.0.0.1',
      path: target,
      setHost: false,
      headers: { Host: host, Connection: 'Upgrade', Upgrade: 'websocket', 'Sec-WebSocket-Version': '13', 'Sec-WebSocket-Key': 'dGhlIHNhbXBsZSBub25jZQ==', ...(origin ? { Origin: origin } : {}), ...headers },
    });
    req.setTimeout(5000, () => req.destroy(new Error('no answer')));
    req.once('upgrade', (res, socket) => {
      socket.destroy();
      resolve(101);
    });
    req.once('response', (res) => {
      res.resume();
      resolve(res.statusCode);
    });
    req.once('error', reject);
    req.end();
  });
}

/** Open the console's socket as its own page would and resolve with its greeting, which carries the whole state. */
export function hello(port, { headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, { origin: `http://127.0.0.1:${port}`, headers });
    const timer = setTimeout(() => {
      ws.terminate();
      reject(new Error('no hello'));
    }, 5000);
    ws.on('message', (raw) => {
      const msg = JSON.parse(raw.toString());
      if (msg.t !== 'hello') return;
      clearTimeout(timer);
      ws.close();
      resolve(msg);
    });
    ws.once('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });
}

/**
 * The console's socket, kept open: send commands as the interface does and
 * wait for what the server says back. `state` is the latest of everything it
 * was told: agents by id and each project's channel.
 */
export function openConsole(port) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, { origin: `http://127.0.0.1:${port}` });
    const state = { agents: {}, channels: {}, items: {}, errors: [] };
    const waiting = new Set();
    const settle = () => {
      for (const w of [...waiting]) {
        let hit;
        try {
          hit = w.test(state);
        } catch (err) {
          waiting.delete(w);
          w.reject(err);
          continue;
        }
        if (hit) {
          waiting.delete(w);
          clearTimeout(w.timer);
          w.resolve(hit);
        }
      }
    };
    const api = {
      state,
      cmd: (t, payload = {}) => ws.send(JSON.stringify({ t, ...payload })),
      /** Resolves with the first truthy thing `test(state)` answers. */
      until: (test, ms = 60_000, what = 'what the test waits for') =>
        new Promise((res, rej) => {
          const w = { test, resolve: res, reject: rej };
          w.timer = setTimeout(() => {
            waiting.delete(w);
            rej(new Error(`${what} did not happen in ${ms} ms. Agents: ${JSON.stringify(Object.values(state.agents).map((a) => [a.id, a.status, a.error]))}. Errors: ${JSON.stringify(state.errors)}`));
          }, ms);
          waiting.add(w);
          settle();
        }),
      close: () => ws.close(),
    };
    ws.on('message', (raw) => {
      const m = JSON.parse(raw.toString());
      if (m.t === 'hello' || m.t === 'meta') for (const a of m.agents || []) state.agents[a.id] = a;
      if (m.t === 'hello') {
        Object.assign(state.channels, m.channels || {});
        resolve(api);
      }
      if (m.t === 'agent') state.agents[m.agent.id] = m.agent;
      if (m.t === 'channel') state.channels[m.projectId] = m.channel;
      if (m.t === 'items') state.items[m.agentId] = m.items;
      if (m.t === 'item') (state.items[m.agentId] ||= []).push(m.item);
      if (m.t === 'error') state.errors.push(m.message);
      settle();
    });
    ws.once('error', reject);
  });
}
