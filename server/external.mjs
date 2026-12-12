// Agents that are not Claude Code but live on the same machine: Hermes (Nous
// Research) and Grok Bot (xAI). Puente does not run them; it shows whether
// they are up and offers what each one really exposes.
//
// Hermes has a CLI and a local API compatible with OpenAI, so Puente can
// start and stop its gateway, read its logs and chat with it. Grok Bot has no
// API, CLI or webhook: only a link that opens its app with a message typed in
// the box, not sent. Nothing here pretends otherwise.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { HOME, uid } from './store.mjs';
import { t, tk } from './i18n.mjs';

const WIN = process.platform === 'win32';
const MAC = process.platform === 'darwin';
const DRY = !!process.env.PUENTE_DRY_RUN;
const DIR = path.join(HOME, 'external');
fs.mkdirSync(DIR, { recursive: true });

const run = (cmd, args, timeout = 20_000) =>
  new Promise((resolve) => {
    execFile(cmd, args, { timeout, maxBuffer: 8 << 20, windowsHide: true }, (err, stdout, stderr) => resolve({ ok: !err, code: err?.code, stdout: stdout || '', stderr: stderr || '' }));
  });

// Colors and cursor moves a terminal would interpret, and that a web page would show as noise.
const plain = (s) => String(s).replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '').replace(/\r/g, '');

const exists = (p) => fsp.access(p).then(() => true, () => false);

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

/** Open a link with the system's handler, without a shell in between. */
async function openUrl(url) {
  if (DRY) {
    console.log('[external] dry run:', url);
    return true;
  }
  const r = WIN ? await run('rundll32.exe', ['url.dll,FileProtocolHandler', url]) : await run(MAC ? 'open' : 'xdg-open', [url]);
  return r.ok;
}

/**
 * Is the Grok Bot app running? xAI does not document its process name, so this
 * goes by the app's own name: the process name on Windows, the path of the app
 * on macOS and Linux.
 */
async function grokRunning() {
  if (WIN) {
    const r = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', "@(Get-Process | Where-Object { $_.ProcessName -match 'grok ?bot' }).Count"], 15_000);
    return r.ok && Number(r.stdout.trim()) > 0;
  }
  return (await run('pgrep', ['-fi', MAC ? 'Grok Bot\\.app/' : '(^|/)grok-?bot( |$)'], 5000)).ok;
}

// ---- Hermes ----------------------------------------------------------------------

const hermesHome = () => process.env.HERMES_HOME || (WIN ? path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'hermes') : path.join(os.homedir(), '.hermes'));

let hermesBinCache;

/** Where the `hermes` launcher is, or null when it is not installed. */
async function hermesBin() {
  if (hermesBinCache !== undefined) return hermesBinCache;
  const name = WIN ? 'hermes.exe' : 'hermes';
  const places = [
    process.env.PUENTE_HERMES_BIN,
    path.join(hermesHome(), 'bin', name),
    ...(WIN ? [] : [path.join(os.homedir(), '.local', 'bin', name), '/usr/local/bin/hermes', '/opt/homebrew/bin/hermes']),
    ...(process.env.PATH || '').split(path.delimiter).filter(Boolean).map((dir) => path.join(dir, name)),
  ].filter(Boolean);
  for (const p of places) {
    if (await exists(p)) return (hermesBinCache = p);
  }
  // Not found now does not mean never: look again next time.
  return null;
}

/** The API server's settings, as Hermes itself reads them from its .env. */
function hermesApi() {
  const env = {};
  try {
    for (const line of fs.readFileSync(path.join(hermesHome(), '.env'), 'utf8').split('\n')) {
      const m = line.match(/^\s*(?:export\s+)?([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
      if (m) env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
    }
  } catch {
    // no .env yet
  }
  return {
    enabled: /^(true|1|yes|on)$/i.test(env.API_SERVER_ENABLED || ''),
    key: env.API_SERVER_KEY || '',
    port: Number(env.API_SERVER_PORT) || 8642,
    model: env.API_SERVER_MODEL_NAME || 'hermes-agent',
  };
}

const apiUrl = (api, route) => `http://127.0.0.1:${api.port}${route}`;

async function hermesHealthy(api) {
  try {
    const res = await fetch(apiUrl(api, '/health'), { signal: AbortSignal.timeout(1500) });
    return res.ok;
  } catch {
    return false;
  }
}

let hermesSeen = { at: 0, value: null };
let gatewaySeen = { at: 0, text: '' };

/** `hermes gateway status`, as Hermes words it. Asked at most every few seconds: it starts a process. */
export async function hermesGatewayText() {
  if (Date.now() - gatewaySeen.at < 10_000) return gatewaySeen.text;
  const bin = await hermesBin();
  if (!bin) return '';
  const r = await run(bin, ['gateway', 'status'], 30_000);
  gatewaySeen = { at: Date.now(), text: plain(r.stdout + r.stderr).trim() };
  return gatewaySeen.text;
}

/**
 * Is the gateway up? Its API answering is proof. Without the API all there is
 * is the wording of `hermes gateway status`, whose format is not documented:
 * read what it clearly says and admit it when it says neither.
 */
function readGatewayText(text) {
  if (/not running|stopped|inactive|not installed|no gateway/i.test(text)) return 'down';
  if (/running|active|\bpid\b/i.test(text)) return 'up';
  return 'unknown';
}

/** What the card shows. */
export async function hermesStatus() {
  if (Date.now() - hermesSeen.at < 6000) return hermesSeen.value;
  const bin = await hermesBin();
  const api = hermesApi();
  const value = { installed: !!bin, apiEnabled: api.enabled, apiKey: !!api.key, apiUp: false, gateway: 'unknown', busy: hermesBusy, trouble: bin ? trouble() : '' };
  if (bin) {
    value.apiUp = api.enabled && (await hermesHealthy(api));
    value.gateway = value.apiUp ? 'up' : readGatewayText(await hermesGatewayText());
  }
  hermesSeen = { at: Date.now(), value };
  return value;
}

export async function hermesGateway(action) {
  if (!['start', 'stop', 'restart'].includes(action)) return { error: t('Unknown action') };
  const bin = await hermesBin();
  if (!bin) return { error: t('Hermes is not installed on this machine') };
  const r = await run(bin, ['gateway', action], 120_000);
  // Whoever restarts it has usually just fixed it; if not, the next message says so again.
  if (r.ok && action !== 'stop') setTrouble('');
  hermesSeen.at = 0;
  gatewaySeen.at = 0;
  const output = plain(r.stdout + r.stderr).trim();
  return r.ok ? { output } : { error: output.split('\n').filter(Boolean).slice(-3).join(' ') || t('hermes gateway {action} failed', { action }) };
}

export async function hermesLogs(lines = 200) {
  const bin = await hermesBin();
  if (!bin) return { error: t('Hermes is not installed on this machine') };
  const n = Math.max(10, Math.min(2000, Number(lines) || 200));
  const r = await run(bin, ['logs', '-n', String(n), 'gateway'], 30_000);
  const text = plain(r.stdout || r.stderr).trim();
  return r.ok ? { text } : { error: text.split('\n').slice(-2).join(' ') || t('Could not read the logs') };
}

// A gateway that is up can still be unable to answer. Hermes only says why in its
// log, so after a failed message Puente looks there, and remembers the causes it
// knows how to explain until a message goes through.

const TROUBLE = path.join(DIR, 'hermes-trouble.json');
const NO_MODEL = /No LLM provider configured|no inference provider configured|ProviderNotConfiguredError/i;
const NO_MODEL_TEXT = tk('Hermes has no model configured, so it cannot answer. In a terminal on this machine run "hermes model", choose a provider and sign in or paste its key, then write to it again. The steps are in "Status".');
let troubleNow;

/** '' or 'no-model'. */
const trouble = () => (troubleNow ??= readJson(TROUBLE, {}).code || '');

function setTrouble(code) {
  if (trouble() === code) return;
  troubleNow = code;
  hermesSeen.at = 0;
  try {
    if (code) fs.writeFileSync(TROUBLE, JSON.stringify({ code, at: Date.now() }));
    else fs.rmSync(TROUBLE, { force: true });
  } catch {
    // remembered until Puente restarts, then
  }
}

/**
 * Why the message just sent failed, from what the gateway logged since it
 * arrived: { code } for a cause Puente can explain, { line } for the error as
 * Hermes wrote it, {} when the log says nothing.
 */
async function whyItFailed(bin) {
  const r = await run(bin, ['logs', '-n', '120', 'gateway'], 30_000);
  const lines = plain(r.stdout || '').split('\n');
  const since = lines.findLastIndex((l) => /inbound message:/.test(l));
  const mine = since < 0 ? lines : lines.slice(since);
  if (mine.some((l) => NO_MODEL.test(l))) return { code: 'no-model' };
  // The last line of a traceback: "package.SomeError: what happened".
  const line = mine.findLast((l) => /^[\w.]*(Error|Exception)\w*: \S/.test(l));
  return line ? { line: line.trim().slice(0, 400) } : {};
}

// The conversation with Hermes is kept on the server, so every device sees the same one.

const CHAT = path.join(DIR, 'hermes.jsonl');
const SESSION = path.join(DIR, 'hermes.json');
let hermesBusy = false;

export function hermesChat() {
  let text = '';
  try {
    text = fs.readFileSync(CHAT, 'utf8');
  } catch {
    // nothing said yet
  }
  const messages = [];
  for (const line of text.split('\n')) {
    if (!line) continue;
    try {
      messages.push(JSON.parse(line));
    } catch {
      // torn line
    }
  }
  return { messages: messages.slice(-200), busy: hermesBusy };
}

const remember = (role, text, images = []) => fsp.appendFile(CHAT, JSON.stringify({ id: uid(), role, text, ...(images.length ? { images } : {}), ts: Date.now() }) + '\n');

export function hermesReset() {
  fs.rmSync(CHAT, { force: true });
  fs.rmSync(SESSION, { force: true });
}

function sessionId() {
  const saved = readJson(SESSION, {});
  if (saved.sessionId) return saved.sessionId;
  const id = `puente-${uid()}`;
  fs.writeFileSync(SESSION, JSON.stringify({ sessionId: id }));
  return id;
}

/**
 * Send a message to Hermes and write its answer to `res` as it arrives.
 * With the API server it is one continuing conversation; without it each
 * message goes on its own through `hermes -z`, which takes no images.
 * `images` is what saveImages returned: [{ name, mediaType, data }].
 */
export async function hermesSay(text, images, res) {
  text = String(text || '').trim();
  const fail = (code, error) => {
    res.writeHead(code, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error }));
  };
  if (!text && !images.length) return fail(400, t('Write a message'));
  if (hermesBusy) return fail(409, t('Hermes is still answering the previous message'));
  const bin = await hermesBin();
  if (!bin) return fail(400, t('Hermes is not installed on this machine'));
  const api = hermesApi();
  const viaApi = api.enabled && (await hermesHealthy(api));
  if (images.length && !viaApi) return fail(400, t('Sending images to Hermes needs its API server running. "Status" says how to turn it on.'));
  hermesBusy = true;
  hermesSeen.at = 0;
  let answer = '';
  // Hermes answers 200 before it starts working, so a failure only shows up inside the stream.
  let failure = '';
  try {
    const history = hermesChat().messages.slice(-40).filter((m) => m.role !== 'error').map((m) => ({ role: m.role, content: m.images?.length ? `${m.text}\n[${m.images.length === 1 ? t('Image attached to this message') : t('{n} images attached to this message', { n: m.images.length })}]`.trim() : m.text }));
    await remember('user', text, images.map((i) => i.name));
    // Only this message carries its images; earlier ones stay in Hermes' own session.
    const content = images.length ? [...(text ? [{ type: 'text', text }] : []), ...images.map((i) => ({ type: 'image_url', image_url: { url: `data:${i.mediaType};base64,${i.data}` } }))] : text;
    if (viaApi) {
      const upstream = await fetch(apiUrl(api, '/v1/chat/completions'), {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${api.key}`, 'x-hermes-session-id': sessionId() },
        body: JSON.stringify({ model: api.model, stream: true, messages: [...history, { role: 'user', content }] }),
        signal: AbortSignal.timeout(30 * 60_000),
      });
      if (!upstream.ok || !upstream.body) {
        const detail = images.length ? await upstream.text().then((raw) => JSON.parse(raw)?.error?.message || '', () => '') : '';
        const why =
          upstream.status === 401 || upstream.status === 403
            ? t('Hermes rejected the key of its API server (API_SERVER_KEY)')
            : detail
              ? t('The Hermes API server answered {status}: {detail}', { status: upstream.status, detail })
              : t('The Hermes API server answered {status}', { status: upstream.status });
        await remember('error', why);
        return fail(502, why);
      }
      res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store', 'x-accel-buffering': 'no' });
      const decoder = new TextDecoder();
      let pending = '';
      for await (const chunk of upstream.body) {
        pending += decoder.decode(chunk, { stream: true });
        const lines = pending.split('\n');
        pending = lines.pop();
        for (const line of lines) {
          if (!line.startsWith('data:')) continue;
          const data = line.slice(5).trim();
          if (!data || data === '[DONE]') continue;
          try {
            const event = JSON.parse(data);
            const choice = event.choices?.[0];
            const piece = choice?.delta?.content;
            if (typeof piece === 'string' && piece) {
              answer += piece;
              res.write(piece);
            }
            const said = event.error?.message || event.hermes?.error;
            if (said) failure = String(said).slice(0, 600);
            else if (choice?.finish_reason === 'error' && !failure) failure = t('it did not say why');
          } catch {
            // an event that is not a text chunk, such as tool progress
          }
        }
      }
    } else {
      res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store', 'x-accel-buffering': 'no' });
      const r = await run(bin, ['-z', text], 20 * 60_000);
      answer = plain(r.stdout).trim();
      if (NO_MODEL.test(r.stdout + r.stderr)) {
        answer = '';
        failure = 'No LLM provider configured';
      } else {
        if (!answer) answer = r.ok ? '' : plain(r.stderr).trim().split('\n').slice(-3).join('\n') || t('Hermes returned no text');
        res.write(answer);
      }
    }
    if (answer) await remember('assistant', answer);
    if (failure || !answer) {
      // What reaches the chat is "something went wrong"; the reason is in the gateway's log.
      const why = NO_MODEL.test(failure) ? { code: 'no-model' } : await whyItFailed(bin).catch(() => ({}));
      setTrouble(why.code || '');
      if (why.code === 'no-model') await remember('error', t(NO_MODEL_TEXT));
      else if (failure)
        await remember(
          'error',
          why.line
            ? t('Hermes could not answer: its log says "{line}". The details are in "Logs".', { line: why.line })
            : t('Hermes could not answer: {reason}. The details are in "Logs".', { reason: failure }),
        );
      else
        await remember(
          'error',
          why.line
            ? t('Hermes finished without writing anything; its log says "{line}". "Logs" shows what it did with the message.', { line: why.line })
            : t('Hermes finished without writing anything. "Logs" shows what it did with the message.'),
        );
    } else {
      setTrouble('');
    }
    res.end();
  } catch (err) {
    const why = t('The answer from Hermes was cut off: {reason}', { reason: err?.cause?.code || err?.message || err });
    if (answer) await remember('assistant', answer).catch(() => {});
    await remember('error', why).catch(() => {});
    if (res.headersSent) res.end();
    else fail(502, why);
  } finally {
    hermesBusy = false;
    hermesSeen.at = 0;
  }
}

// ---- Grok Bot --------------------------------------------------------------------

const GROK = path.join(DIR, 'grok.json');
let grokSeen = { at: 0, value: null };

/** Can this machine open grokbot:// links? That is all the integration there is. */
async function grokInstalled() {
  if (DRY) return true;
  if (WIN) return (await run('reg.exe', ['query', 'HKCR\\grokbot', '/ve'], 8000)).ok;
  if (MAC) return (await exists('/Applications/Grok Bot.app')) || (await exists(path.join(os.homedir(), 'Applications', 'Grok Bot.app')));
  return (await run('xdg-mime', ['query', 'default', 'x-scheme-handler/grokbot'], 5000)).stdout.trim() !== '';
}

export async function grokStatus() {
  if (Date.now() - grokSeen.at < 6000) return grokSeen.value;
  const installed = await grokInstalled();
  const value = { installed, running: installed && (await grokRunning()), botId: readJson(GROK, {}).botId || '' };
  grokSeen = { at: Date.now(), value };
  return value;
}

export function grokConfig({ botId }) {
  const id = String(botId || '').trim().slice(0, 120);
  if (id && !/^[A-Za-z0-9_-]+$/.test(id)) return t('That does not look like a Bot ID');
  fs.writeFileSync(GROK, JSON.stringify({ botId: id }));
  grokSeen.at = 0;
  return '';
}

/**
 * Open Grok Bot, with `text` typed in the message box when given. The app
 * does not send it: someone has to press send there.
 */
export async function grokOpen(text = '') {
  text = String(text).trim();
  if (text.length > 1000) return t('The Grok Bot link takes up to 1,000 characters');
  if (!(await grokInstalled())) return t('Grok Bot is not installed on this machine');
  const params = new URLSearchParams();
  const botId = readJson(GROK, {}).botId;
  if (botId) params.set('id', botId);
  if (text) params.set('text', text);
  // URLSearchParams writes a space as "+"; the app's documentation asks for %20.
  const query = params.toString().replace(/\+/g, '%20');
  grokSeen.at = 0;
  return (await openUrl(`grokbot://app/v1/prompt${query ? `?${query}` : ''}`)) ? '' : t('Could not open Grok Bot');
}
