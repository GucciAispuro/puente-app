// Web Push: notifications that reach a phone or browser while Puente is
// closed there. The server keeps one VAPID key pair and the devices that
// asked for notifications, encrypts each message for its device (RFC 8291)
// and hands it to that browser's push service. Nothing here needs an account.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { HOME } from './store.mjs';
import { t } from './i18n.mjs';

const FILE = path.join(HOME, 'push.json');
// Push services want a contact in the token. A neutral one is sent unless you set your own.
const CONTACT = process.env.PUENTE_PUSH_CONTACT || 'mailto:notifications@example.com';
const MAX_DEVICES = 20;

const LOG = path.join(HOME, 'push.log');

/** One line per attempt, so a notification that never arrived can be traced. */
export function pushLog(text) {
  try {
    if (fs.existsSync(LOG) && fs.statSync(LOG).size > 200_000) fs.writeFileSync(LOG, '');
    fs.appendFileSync(LOG, `${new Date().toISOString()} ${String(text).replace(/\s+/g, ' ').slice(0, 600)}\n`);
  } catch {
    // a log must never break a notification
  }
}

const b64u = (buf) => Buffer.from(buf).toString('base64url');
const fromB64u = (s) => Buffer.from(String(s), 'base64url');

function load() {
  try {
    const data = JSON.parse(fs.readFileSync(FILE, 'utf8'));
    if (data?.vapid?.publicKey && data?.vapid?.privateKey) return { vapid: data.vapid, devices: data.devices || [] };
  } catch {
    // first run, or an unreadable file: start over with new keys
  }
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const jwk = publicKey.export({ format: 'jwk' });
  const raw = Buffer.concat([Buffer.from([4]), fromB64u(jwk.x), fromB64u(jwk.y)]);
  return { vapid: { publicKey: b64u(raw), privateKey: privateKey.export({ format: 'pem', type: 'pkcs8' }) }, devices: [] };
}

const db = load();

function persist() {
  const tmp = FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(db, null, 1), { mode: 0o600 });
  fs.renameSync(tmp, FILE);
}
if (!fs.existsSync(FILE)) persist();

/** The key a browser needs to subscribe to this server's notifications. */
export const pushKey = () => db.vapid.publicKey;

export const deviceCount = () => db.devices.length;

/** Remember a browser's push subscription. Returns an error message, or '' when it was saved. */
export function subscribe(sub, label = '') {
  let url;
  try {
    url = new URL(sub?.endpoint);
  } catch {
    return t('Invalid subscription');
  }
  if (url.protocol !== 'https:') return t('Invalid subscription');
  const p256dh = fromB64u(sub?.keys?.p256dh || '');
  const auth = fromB64u(sub?.keys?.auth || '');
  if (p256dh.length !== 65 || p256dh[0] !== 4 || auth.length !== 16) return t('Invalid subscription');
  pushLog(`subscribed ${url.host} · ${label}`);
  db.devices = db.devices.filter((d) => d.endpoint !== sub.endpoint);
  db.devices.push({ endpoint: sub.endpoint, keys: { p256dh: b64u(p256dh), auth: b64u(auth) }, label: String(label).slice(0, 120), addedAt: Date.now() });
  if (db.devices.length > MAX_DEVICES) db.devices = db.devices.slice(-MAX_DEVICES);
  persist();
  return '';
}

export function unsubscribe(endpoint) {
  const before = db.devices.length;
  db.devices = db.devices.filter((d) => d.endpoint !== endpoint);
  if (db.devices.length !== before) persist();
}

/** Signed token that tells the push service which server is sending. */
function vapidToken(audience) {
  const part = (o) => b64u(JSON.stringify(o));
  const unsigned = `${part({ typ: 'JWT', alg: 'ES256' })}.${part({ aud: audience, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: CONTACT })}`;
  const signature = crypto.sign('sha256', Buffer.from(unsigned), { key: db.vapid.privateKey, dsaEncoding: 'ieee-p1363' });
  return `${unsigned}.${b64u(signature)}`;
}

/** Encrypt a message so only the subscribed browser can read it (aes128gcm, one record). */
export function encrypt(keys, plaintext) {
  const clientPublic = fromB64u(keys.p256dh);
  const authSecret = fromB64u(keys.auth);
  const ecdh = crypto.createECDH('prime256v1');
  const serverPublic = ecdh.generateKeys();
  const shared = ecdh.computeSecret(clientPublic);
  const hkdf = (ikm, salt, info, length) => Buffer.from(crypto.hkdfSync('sha256', ikm, salt, info, length));
  const ikm = hkdf(shared, authSecret, Buffer.concat([Buffer.from('WebPush: info\0'), clientPublic, serverPublic]), 32);
  const salt = crypto.randomBytes(16);
  const key = hkdf(ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16);
  const nonce = hkdf(ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12);
  const cipher = crypto.createCipheriv('aes-128-gcm', key, nonce);
  // 0x02 marks the last record.
  const body = Buffer.concat([cipher.update(Buffer.concat([Buffer.from(plaintext), Buffer.from([2])])), cipher.final(), cipher.getAuthTag()]);
  const header = Buffer.alloc(21);
  salt.copy(header, 0);
  header.writeUInt32BE(4096, 16);
  header[20] = serverPublic.length;
  return Buffer.concat([header, serverPublic, body]);
}

/** Deliver one message to one device. Resolves with the push service's HTTP status, 0 when it could not be reached. */
export const deliver = async (device, message) => (await post(device, message)).status;

/** The delivery itself, with what the push service answered when it refused. */
async function post(device, message) {
  const url = new URL(device.endpoint);
  try {
    const res = await fetch(device.endpoint, {
      method: 'POST',
      headers: {
        'content-type': 'application/octet-stream',
        'content-encoding': 'aes128gcm',
        ttl: '3600',
        urgency: 'high',
        authorization: `vapid t=${vapidToken(url.origin)}, k=${db.vapid.publicKey}`,
      },
      body: encrypt(device.keys, JSON.stringify(message)),
      signal: AbortSignal.timeout(10_000),
    });
    return { status: res.status, detail: res.ok ? '' : (await res.text().catch(() => '')).slice(0, 200) };
  } catch (err) {
    return { status: 0, detail: err?.cause?.code || err?.message || '' };
  }
}

/**
 * Send a message to every subscribed device except the ones in `skip`
 * (endpoints whose browser is showing Puente right now).
 * Returns how many devices accepted it.
 */
export async function notify(message, skip = new Set(), only = null) {
  const targets = db.devices.filter((d) => !skip.has(d.endpoint) && (!only || d.endpoint === only));
  const results = await Promise.all(targets.map(async (d) => ({ d, ...(await post(d, message)) })));
  let sent = 0;
  for (const { d, status, detail } of results) {
    pushLog(`delivery of "${message.title}" to ${new URL(d.endpoint).host}: ${status || 'no answer'} ${detail}`);
    if (status >= 200 && status < 300) sent++;
    // The browser dropped the subscription: stop sending to it.
    else if (status === 404 || status === 410) unsubscribe(d.endpoint);
  }
  return sent;
}
