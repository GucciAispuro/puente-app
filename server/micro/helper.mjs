// The process that talks to the keyboard. It is a Swift binary (native/micro-helper.swift)
// because on macOS this keyboard only opens properly with IOKit. It speaks JSON lines:
//
//   helper -> Puente: {"t":"connected","transport":"USB"} {"t":"disconnected"}
//                     {"t":"in","hex":"0602..."} {"t":"error","message":"..."}
//   Puente -> helper: {"t":"out","hex":"02..."}
//                     {"t":"key","key":"fn","down":true}   (hold or release the fn key)
import { spawn } from 'node:child_process';
import readline from 'node:readline';

const BACKOFF_MS = [1000, 2000, 5000, 10000, 30000];
/** The only Mac keys the micro may press. */
const MAC_KEYS = new Set(['fn']);

function transportOf(name) {
  return /bluetooth|ble/i.test(String(name)) ? 'ble' : 'usb';
}

/** One line from the helper, as an event. Anything not understood is null. */
export function parseHelperLine(line) {
  let msg;
  try {
    msg = JSON.parse(line);
  } catch {
    return null;
  }
  if (!msg || typeof msg !== 'object') return null;
  if (msg.t === 'connected') return { event: 'connected', arg: transportOf(msg.transport) };
  if (msg.t === 'disconnected') return { event: 'disconnected', arg: undefined };
  if (msg.t === 'error') return { event: 'error', arg: String(msg.message ?? '') };
  if (msg.t === 'in' && typeof msg.hex === 'string' && /^([0-9a-f]{2})+$/i.test(msg.hex)) return { event: 'report', arg: Buffer.from(msg.hex, 'hex') };
  return null;
}

/** Starts the helper and keeps it alive until stop(). */
export function startHelper({ command, args = [], env = {}, log = console.log, backoffMs = BACKOFF_MS }) {
  const handlers = {};
  let child = null;
  let stopped = false;
  let failures = 0;
  let timer = null;

  const emit = (event, arg) => handlers[event]?.(arg);

  function launch() {
    if (stopped) return;
    const proc = spawn(command, args, { stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, ...env } });
    child = proc;
    let missing = false;
    proc.on('error', (err) => {
      if (err.code === 'ENOENT') {
        missing = true;
        log(`[micro] the helper is not at ${command}. Build it with: npm run micro:build`);
      } else log(`[micro] the helper failed: ${err.message}`);
    });
    proc.stdin.on('error', () => {});
    readline.createInterface({ input: proc.stdout }).on('line', (line) => {
      const ev = parseHelperLine(line);
      if (!ev) return;
      if (ev.event === 'connected') failures = 0;
      emit(ev.event, ev.arg);
    });
    readline.createInterface({ input: proc.stderr }).on('line', (line) => log(`[micro] ${line}`));
    proc.on('exit', (code) => {
      if (child === proc) child = null;
      emit('disconnected');
      if (stopped || missing) return;
      const wait = backoffMs[Math.min(failures, backoffMs.length - 1)];
      failures++;
      log(`[micro] the helper exited (code ${code}); restarting in ${wait} ms`);
      timer = setTimeout(launch, wait);
    });
  }

  launch();

  return {
    on(event, fn) {
      handlers[event] = fn;
    },
    send(report) {
      if (!child?.stdin.writable) return;
      child.stdin.write(JSON.stringify({ t: 'out', hex: Buffer.from(report).toString('hex') }) + '\n');
    },
    /** Presses (down true) or releases a Mac key. Only the ones in MAC_KEYS. */
    key(name, down) {
      if (!MAC_KEYS.has(name) || !child?.stdin.writable) return;
      child.stdin.write(JSON.stringify({ t: 'key', key: name, down: !!down }) + '\n');
    },
    stop() {
      stopped = true;
      clearTimeout(timer);
      child?.kill();
      child = null;
    },
  };
}
