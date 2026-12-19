// The machine's screen in the browser. Puente does not capture anything
// itself: a VNC server on this same machine does (UltraVNC as a Windows
// service, Screen Sharing on macOS), because it is the one that can show the
// real console session, the sign-in screen and administrator prompts. This
// file is only the bridge between the browser's WebSocket and that server,
// and it never connects anywhere but this machine.
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { HOME } from './store.mjs';

const FILE = path.join(HOME, 'screen.json');
const HOST = '127.0.0.1';

function read() {
  try {
    return JSON.parse(fs.readFileSync(FILE, 'utf8'));
  } catch {
    return {};
  }
}

const port = () => Number(process.env.PUENTE_VNC_PORT || read().port || 5900);

/** Is something answering on the VNC port of this machine? */
function listening() {
  return new Promise((resolve) => {
    const socket = net.connect({ host: HOST, port: port() });
    const done = (ok) => {
      socket.destroy();
      resolve(ok);
    };
    socket.setTimeout(800, () => done(false));
    socket.once('connect', () => done(true));
    socket.once('error', () => done(false));
  });
}

/** Whether a password is saved, never the password itself: the answer to a GET can end up in a cache, a log or another program on this machine. */
export async function screenStatus() {
  return { available: await listening(), port: port(), platform: process.platform, saved: typeof read().password === 'string' };
}

/** The saved password, handed only to Puente's own page at the moment it connects: a POST, so it has to come from that page. */
export function savedPassword() {
  const saved = read().password;
  return typeof saved === 'string' ? saved : null;
}

/**
 * Remember the VNC password of this machine, so its screen opens without
 * typing it on every device. An empty password forgets it.
 */
export function savePassword(password) {
  const saved = read();
  if (password) saved.password = String(password).slice(0, 64);
  else delete saved.password;
  fs.writeFileSync(FILE, JSON.stringify(saved, null, 1), { mode: 0o600 });
}

/** Carry bytes both ways between a browser WebSocket and the local VNC server. */
export function bridge(ws) {
  const socket = net.connect({ host: HOST, port: port() });
  socket.setNoDelay(true);
  const close = () => {
    socket.destroy();
    if (ws.readyState <= 1) ws.close();
  };
  socket.on('data', (chunk) => {
    if (ws.readyState !== 1) return;
    ws.send(chunk);
    // A slow phone must not make the server buffer the whole screen in memory.
    if (ws.bufferedAmount > 8 << 20) {
      socket.pause();
      const wait = setInterval(() => {
        if (ws.readyState !== 1 || ws.bufferedAmount < 1 << 20) {
          clearInterval(wait);
          socket.resume();
        }
      }, 50);
    }
  });
  socket.on('error', close);
  socket.on('close', close);
  ws.on('message', (data) => socket.writable && socket.write(data));
  ws.on('close', close);
  ws.on('error', close);
}
