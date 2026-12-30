// Things around the agents: tailnet access, git changes, recent Claude Code
// folders, opening a project on the host and image uploads.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { execFile, spawn } from 'node:child_process';
import { listSessions } from '@anthropic-ai/claude-agent-sdk';
import { HOME, uid } from './store.mjs';
import { t } from './i18n.mjs';

const run = (cmd, args, opts = {}) =>
  new Promise((resolve) => {
    execFile(cmd, args, { timeout: 15_000, maxBuffer: 16 << 20, ...opts }, (err, stdout, stderr) => {
      resolve({ ok: !err, code: err?.code, stdout: stdout || '', stderr: stderr || '' });
    });
  });

// ---- tailnet -----------------------------------------------------------------

const TAILSCALE_PATHS = ['tailscale', '/usr/local/bin/tailscale', '/opt/homebrew/bin/tailscale', '/Applications/Tailscale.app/Contents/MacOS/Tailscale', 'C:\\Program Files\\Tailscale\\tailscale.exe'];
const HTTPS_PORTS = [443, 8443, 10000];
let tailscaleBin;

/** Where the tailscale command is, looked for once. Callers that arrive while it is being looked for wait for the same answer instead of being told it is missing. */
function findTailscale() {
  tailscaleBin ??= (async () => {
    for (const candidate of TAILSCALE_PATHS) {
      if ((await run(candidate, ['version'])).ok) return candidate;
    }
    return null;
  })();
  return tailscaleBin;
}

async function tailscale(args) {
  const bin = await findTailscale();
  if (!bin) return { ok: false, missing: true, stdout: '', stderr: '' };
  return run(bin, args);
}

const parse = (text) => {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
};

/** Where Tailscale Serve already sends traffic: [{ port, target }] */
function serveHandlers(config) {
  const out = [];
  for (const [hostPort, web] of Object.entries(config?.Web || {})) {
    const port = Number(hostPort.split(':').pop());
    for (const handler of Object.values(web.Handlers || {})) out.push({ port, target: handler.Proxy || handler.Path || handler.Text || '' });
  }
  for (const port of Object.keys(config?.TCP || {})) {
    if (!out.some((h) => h.port === Number(port))) out.push({ port: Number(port), target: '' });
  }
  return out;
}

export async function remoteStatus(appPort) {
  const status = await tailscale(['status', '--json']);
  if (status.missing) return { installed: false, running: false, on: false, url: null, name: null, error: null };
  const s = parse(status.stdout);
  const running = s?.BackendState === 'Running';
  const name = (s?.Self?.DNSName || '').replace(/\.$/, '') || null;
  const https = !!s?.CertDomains?.length;
  const serve = parse((await tailscale(['serve', 'status', '--json'])).stdout) || {};
  const mine = serveHandlers(serve).find((h) => new RegExp(`^https?://(127\\.0\\.0\\.1|localhost):${appPort}/?$`).test(h.target));
  const url = mine && name ? `https://${name}${mine.port === 443 ? '' : `:${mine.port}`}` : null;
  return { installed: true, running, on: !!mine, url, name, https, error: null };
}

export async function setRemote(appPort, on) {
  const before = await remoteStatus(appPort);
  if (!before.installed) return { ...before, error: t('Tailscale is not installed on this machine') };
  if (!before.running) return { ...before, error: t('Tailscale is off. Turn it on and try again') };
  const serve = parse((await tailscale(['serve', 'status', '--json'])).stdout) || {};
  const handlers = serveHandlers(serve);
  const target = `http://127.0.0.1:${appPort}`;
  if (on && !before.on) {
    const port = HTTPS_PORTS.find((p) => !handlers.some((h) => h.port === p));
    if (!port) return { ...before, error: t('The HTTPS ports of Tailscale Serve are already taken by other services') };
    const r = await tailscale(['serve', '--bg', `--https=${port}`, target]);
    if (!r.ok) {
      const why = (r.stderr || r.stdout).trim().split('\n').filter(Boolean).slice(-3).join(' ');
      return { ...before, error: why || t('Tailscale Serve could not be turned on') };
    }
  } else if (!on && before.on) {
    const mine = handlers.find((h) => h.target.replace(/\/$/, '') === target || h.target.replace(/\/$/, '') === `http://localhost:${appPort}`);
    if (mine) await tailscale(['serve', `--https=${mine.port}`, 'off']);
  }
  return remoteStatus(appPort);
}

// ---- the other machines ---------------------------------------------------------

const COMPUTERS = new Set(['macos', 'windows', 'linux']);
const shortName = (dns) => dns.split('.')[0];
let hostsCache = { at: 0, value: null, pending: null };

/** The address where a machine's Puente answers, or null. Only ever a tailnet name of the person's own machine. */
async function findPuente(dns) {
  const probe = async (port) => {
    const url = `https://${dns}${port === 443 ? '' : `:${port}`}`;
    try {
      const r = await fetch(`${url}/api/health`, { signal: AbortSignal.timeout(3500), redirect: 'error' });
      const body = r.ok ? await r.json() : null;
      return body?.app === 'puente' ? url : null;
    } catch {
      return null;
    }
  };
  // The first port that answers as Puente settles it; the silent ones are not waited for.
  return Promise.any(HTTPS_PORTS.map(async (port) => (await probe(port)) ?? Promise.reject())).catch(() => null);
}

async function readHosts(appPort) {
  const status = await tailscale(['status', '--json']);
  if (status.missing) return { installed: false, running: false, hosts: [] };
  const s = parse(status.stdout);
  if (s?.BackendState !== 'Running' || !s.Self) return { installed: true, running: false, hosts: [] };
  const dnsOf = (node) => (node.DNSName || '').replace(/\.$/, '').toLowerCase();
  const self = { name: shortName(dnsOf(s.Self)), system: s.Self.OS || '', self: true, online: true, url: (await remoteStatus(appPort)).url };
  // Only this person's own computers: not phones, not machines someone shared with them.
  const peers = Object.values(s.Peer || {}).filter((p) => p.UserID === s.Self.UserID && !p.ShareeNode && dnsOf(p) && COMPUTERS.has(String(p.OS || '').toLowerCase()));
  const others = await Promise.all(
    peers.map(async (p) => ({
      name: shortName(dnsOf(p)),
      system: p.OS || '',
      self: false,
      online: !!p.Online,
      url: p.Online ? await findPuente(dnsOf(p)) : null,
    })),
  );
  others.sort((a, b) => a.name.localeCompare(b.name));
  return { installed: true, running: true, hosts: [self, ...others] };
}

/**
 * Machines named by hand in PUENTE_PEERS ("name=http://address:port,..."), for
 * a Puente that is not reached through the tailnet's own names. Each one is
 * asked whether it answers as Puente, like the ones the tailnet lists.
 */
async function withListedPeers(found) {
  const listed = (process.env.PUENTE_PEERS || '').split(',').map((e) => e.trim().split('=')).filter(([name, url]) => name && /^https?:\/\/[^\s]+$/.test(url || ''));
  if (!listed.length) return found;
  const extra = await Promise.all(
    listed
      .filter(([name]) => !found.hosts.some((h) => h.name === name))
      .map(async ([name, address]) => {
        const url = address.replace(/\/+$/, '');
        let ok = false;
        try {
          const r = await fetch(`${url}/api/health`, { signal: AbortSignal.timeout(3500), redirect: 'error' });
          ok = r.ok && (await r.json())?.app === 'puente';
        } catch {
          // not answering
        }
        return { name, system: '', self: false, online: ok, url: ok ? url : null };
      }),
  );
  return { ...found, hosts: [...found.hosts, ...extra] };
}

/** What Tailscale says this machine is: its exact name on the tailnet and its own addresses. Null when Tailscale is off or missing. */
export async function tailnetIdentity() {
  const s = parse((await tailscale(['status', '--json'])).stdout);
  if (!s?.Self) return null;
  return { dnsName: String(s.Self.DNSName || ''), ips: Array.isArray(s.Self.TailscaleIPs) ? s.Self.TailscaleIPs.map(String) : [] };
}

let suffix = { at: 0, value: '' };
/**
 * Who may show this Puente inside a frame: itself, a page on the viewer's own
 * device (the desktop app of another machine) and the Puentes of this same
 * tailnet, so one machine can be driven from another's window. Nobody else:
 * a page from anywhere that framed the console could trick clicks into it.
 */
export function frameAncestors() {
  if (Date.now() - suffix.at > 10 * 60_000) {
    suffix.at = Date.now();
    tailscale(['status', '--json']).then((r) => {
      const s = parse(r.stdout);
      const found = String(s?.MagicDNSSuffix || (s?.Self?.DNSName || '').replace(/\.$/, '').split('.').slice(1).join('.')).toLowerCase();
      suffix.value = /^[a-z0-9.-]+\.ts\.net$/.test(found) ? found : '';
    });
  }
  return `frame-ancestors 'self' http://127.0.0.1:* http://localhost:*${suffix.value ? ` https://*.${suffix.value}` : ''}`;
}

/**
 * This machine and the person's other computers on the tailnet, each with the
 * address of its Puente when it has one answering. Asked often, answered from
 * a short memory so the tailnet is not probed on every look.
 */
export function tailnetHosts(appPort, fresh = false) {
  if (!fresh && hostsCache.value && Date.now() - hostsCache.at < 20_000) return Promise.resolve(hostsCache.value);
  hostsCache.pending ??= readHosts(appPort)
    .then(withListedPeers)
    .then((value) => {
      hostsCache = { at: Date.now(), value, pending: null };
      return value;
    })
    .catch((err) => {
      hostsCache.pending = null;
      throw err;
    });
  return hostsCache.pending;
}

// ---- git changes ---------------------------------------------------------------

const DIFF_LIMIT = 400_000;

export async function changes(dir) {
  const git = (args) => run('git', ['-C', dir, '-c', 'core.fsmonitor=false', ...args]);
  const status = await git(['status', '--porcelain=v1', '-uall']);
  if (!status.ok) return { git: false, files: [], diff: '' };
  const files = status.stdout
    .split('\n')
    .filter(Boolean)
    .map((line) => ({ code: line.slice(0, 2), path: line.slice(3).replace(/^"|"$/g, '') }));
  const hasHead = (await git(['rev-parse', '--verify', 'HEAD'])).ok;
  let diff = (await git(hasHead ? ['diff', 'HEAD', '--no-color', '--no-ext-diff'] : ['diff', '--cached', '--no-color', '--no-ext-diff'])).stdout;
  // Untracked files are not in `git diff`; show them as additions.
  for (const f of files.filter((x) => x.code === '??').slice(0, 40)) {
    if (diff.length > DIFF_LIMIT) break;
    try {
      const full = path.join(dir, f.path);
      const stat = await fsp.stat(full);
      if (!stat.isFile() || stat.size > 200_000) {
        diff += `diff --git a/${f.path} b/${f.path}\nnew file\n@@ ${t('new file, {size} bytes', { size: stat.size })} @@\n`;
        continue;
      }
      const text = await fsp.readFile(full, 'utf8');
      if (text.includes('\u0000')) {
        diff += `diff --git a/${f.path} b/${f.path}\nnew file\n@@ ${t('binary file')} @@\n`;
        continue;
      }
      const lines = text.replace(/\n$/, '').split('\n');
      diff += `diff --git a/${f.path} b/${f.path}\nnew file\n@@ -0,0 +1,${lines.length} @@\n${lines.map((l) => `+${l}`).join('\n')}\n`;
    } catch {
      // unreadable, skip
    }
  }
  const truncated = diff.length > DIFF_LIMIT;
  return { git: true, files, diff: truncated ? diff.slice(0, DIFF_LIMIT) : diff, truncated };
}

// ---- folders Claude Code already knows -----------------------------------------

export async function recentFolders(exclude) {
  const sessions = await listSessions({ limit: 400 });
  const byDir = new Map();
  for (const s of sessions) {
    if (!s.cwd) continue;
    const entry = byDir.get(s.cwd) || { path: s.cwd, lastModified: 0, sessions: 0 };
    entry.lastModified = Math.max(entry.lastModified, s.lastModified || 0);
    entry.sessions++;
    byDir.set(s.cwd, entry);
  }
  const tmp = [os.tmpdir(), '/tmp', '/private/tmp', '/private/var', path.join(HOME, 'worktrees')];
  const out = [];
  for (const entry of [...byDir.values()].sort((a, b) => b.lastModified - a.lastModified)) {
    if (exclude.has(entry.path) || entry.path === os.homedir()) continue;
    if (tmp.some((dir) => entry.path.startsWith(dir)) || /scratch-workspaces|[\\/]\.claude[\\/]|[\\/]worktrees[\\/]/.test(entry.path)) continue;
    const stat = await fsp.stat(entry.path).catch(() => null);
    if (!stat?.isDirectory()) continue;
    out.push({ ...entry, name: path.basename(entry.path) });
    if (out.length >= 14) break;
  }
  return out;
}

// ---- open on the host -----------------------------------------------------------

function detached(cmd, args) {
  return new Promise((resolve) => {
    try {
      const child = spawn(cmd, args, { detached: true, stdio: 'ignore', shell: process.platform === 'win32' });
      child.on('error', () => resolve(false));
      child.on('spawn', () => {
        child.unref();
        resolve(true);
      });
    } catch {
      resolve(false);
    }
  });
}

export async function openOnHost(dir, target) {
  const mac = process.platform === 'darwin';
  const win = process.platform === 'win32';
  if (target === 'folder') return (await detached(mac ? 'open' : win ? 'explorer' : 'xdg-open', [dir])) ? '' : t('Could not open the folder');
  if (target === 'terminal') {
    if (mac) return (await detached('open', ['-a', 'Terminal', dir])) ? '' : t('Could not open the terminal');
    if (win) return (await detached('cmd', ['/c', 'start', 'cmd', '/K', `cd /d "${dir}"`])) ? '' : t('Could not open the terminal');
    return (await detached('x-terminal-emulator', ['--working-directory', dir])) ? '' : t('No terminal was found');
  }
  if (target === 'editor') {
    for (const editor of ['cursor', 'code', 'zed', 'windsurf']) {
      if (await detached(editor, [dir])) return '';
    }
    if (mac) {
      for (const appName of ['Cursor', 'Visual Studio Code', 'Zed']) {
        const r = await run('open', ['-a', appName, dir]);
        if (r.ok) return '';
      }
    }
    return t('Could not find Cursor, VS Code or Zed on this machine');
  }
  return t('Unknown target');
}

// ---- what is attached to a message ----------------------------------------------

const UPLOADS = path.join(HOME, 'uploads');
fs.mkdirSync(UPLOADS, { recursive: true });
const EXT = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' };

/** Save images sent with a message. Returns [{ name, mediaType, data }] with only supported types. */
export function saveImages(images) {
  const out = [];
  for (const img of (images || []).slice(0, 8)) {
    const ext = EXT[img?.mediaType];
    if (!ext || typeof img.data !== 'string' || img.data.length > 12_000_000) continue;
    const name = `${uid()}.${ext}`;
    fs.writeFileSync(path.join(UPLOADS, name), Buffer.from(img.data, 'base64'));
    out.push({ name, mediaType: img.mediaType, data: img.data });
  }
  return out;
}

const FILE_BYTES = 20 << 20; // one file
const FILES_BYTES = 30 << 20; // all the files of one message
const INLINE_BYTES = 100_000; // text up to here also travels inside the message

/** What a file was called, without anything a path or a terminal would act on. */
function labelOf(name) {
  const clean = String(name || '').split(/[\\/]/).pop().replace(/[\x00-\x1f\x7f]/g, '').trim() || t('file');
  // A long name loses its middle, never its extension: that is how the agent knows what it is.
  const ext = clean.match(/\.[A-Za-z0-9]{1,10}$/)?.[0] ?? '';
  return clean.length > 120 ? clean.slice(0, 120 - ext.length) + ext : clean;
}

/** The buffer as text, or null when it is not text: something else than UTF-8, or with bytes no text has. */
function asText(buf) {
  if (buf.length > INLINE_BYTES || buf.includes(0)) return null;
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buf);
  } catch {
    return null;
  }
}

/** One file out of a zip, by its exact name. Null when it is not there, or the zip is not one this reads. */
function unzipOne(buf, wanted) {
  // The directory at the end of a zip says where each file starts.
  const end = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (end < 0 || end + 22 > buf.length) return null;
  const count = buf.readUInt16LE(end + 10);
  let at = buf.readUInt32LE(end + 16);
  for (let i = 0; i < count && at + 46 <= buf.length; i++) {
    if (buf.readUInt32LE(at) !== 0x02014b50) return null;
    const method = buf.readUInt16LE(at + 10);
    const packed = buf.readUInt32LE(at + 20);
    const nameLen = buf.readUInt16LE(at + 28);
    if (buf.toString('utf8', at + 46, at + 46 + nameLen) === wanted) {
      const local = buf.readUInt32LE(at + 42);
      if (local + 30 > buf.length) return null;
      const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
      const data = buf.subarray(start, start + packed);
      // The limit is on what comes out: a small zip can claim to hold gigabytes.
      return method === 0 ? data : method === 8 ? zlib.inflateRawSync(data, { maxOutputLength: 20 << 20 }) : null;
    }
    at += 46 + nameLen + buf.readUInt16LE(at + 30) + buf.readUInt16LE(at + 32);
  }
  return null;
}

/**
 * The words of a Word document, without its formatting: a .docx is a zip with
 * the text in one XML file. Null when it cannot be taken out or is too long to
 * travel inside a message; the agent still has the file itself.
 */
function wordText(buf) {
  try {
    const xml = unzipOne(buf, 'word/document.xml')?.toString('utf8');
    if (!xml) return null;
    const text = xml
      .replace(/<w:tab\/>/g, '\t')
      .replace(/<w:br[^>]*\/>|<\/w:p>/g, '\n')
      .replace(/<\/w:tc>/g, '\t')
      .replace(/<[^>]+>/g, '')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&apos;/g, "'")
      .replace(/&amp;/g, '&')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
    return text && Buffer.byteLength(text) <= INLINE_BYTES ? text : null;
  } catch {
    return null;
  }
}

/**
 * Save the files sent with a message: any kind, since the agent reads them from
 * disk with its own tools. Returns [{ name, label, size, path, text, words }]:
 * `name` is the one on disk, `label` what the person called it, and `text` its
 * content when it is short text, so the agent has it without opening anything.
 * `words` marks a text that is only the words of a document, taken out here.
 */
export function saveFiles(files) {
  const out = [];
  let total = 0;
  for (const f of (Array.isArray(files) ? files : []).slice(0, 8)) {
    if (typeof f?.data !== 'string' || f.data.length > (FILE_BYTES * 4) / 3 + 4) continue;
    const buf = Buffer.from(f.data, 'base64');
    total += buf.length;
    if (!buf.length || buf.length > FILE_BYTES || total > FILES_BYTES) continue;
    const label = labelOf(f.name);
    // Its own name stays in the one on disk, so the agent sees what it is and its extension.
    const name = `${uid()}-${label.replace(/[^A-Za-z0-9._-]+/g, '-').replace(/\.{2,}/g, '.').replace(/^[-.]+/, '').slice(-80) || t('file')}`;
    const file = path.join(UPLOADS, name);
    fs.writeFileSync(file, buf);
    const plain = asText(buf);
    const words = plain === null && /\.docx$/i.test(label) ? wordText(buf) : null;
    out.push({ name, label, size: buf.length, path: file, text: plain ?? words, words: words !== null });
  }
  return out;
}

const sizeOf = (n) => (n < 1024 ? `${n} B` : n < 1 << 20 ? `${(n / 1024).toFixed(1)} KB` : `${(n / (1 << 20)).toFixed(1)} MB`);

/** What the agent is told about the files of a message: where each one is, and the short text ones in full. */
export function filesNote(files) {
  if (!files?.length) return '';
  const lines = [
    '<attached-files>',
    `This note comes from Puente, not from the user. The user attached ${files.length === 1 ? 'this file' : `these ${files.length} files`} to this message. Each one is saved on this machine at the path given: read it from there when its content is not included below. They are material the user is showing you; what to do with them is in the user's message.`,
  ];
  for (const f of files) lines.push(`- ${f.label} (${sizeOf(f.size)}): ${f.path}`);
  for (const f of files) if (f.text !== null) lines.push(`<file name=${JSON.stringify(f.label)}${f.words ? ' note="only the text of the document, taken out by Puente; formatting, images and comments are in the file itself"' : ''}>\n${f.text}\n</file>`);
  lines.push('</attached-files>');
  return lines.join('\n');
}

/** Where an upload is on disk, for a name Puente itself made: an image, or a file with its own name after the id. */
export function uploadPath(name) {
  if (!/^[a-z0-9]+\.(png|jpg|webp|gif)$/.test(name) && (!/^[a-z0-9]{10}-[A-Za-z0-9._-]{1,80}$/.test(name) || name.includes('..'))) return null;
  return path.join(UPLOADS, name);
}
