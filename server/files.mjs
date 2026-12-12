// The host's files from the browser: list a folder, download a file, upload
// one and create folders. Uploads are written as they arrive, so their size is
// not limited by memory.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { Transform } from 'node:stream';
import { t } from './i18n.mjs';

const WIN = process.platform === 'win32';
const MAX_ENTRIES = 3000;
const UPLOAD_LIMIT = Number(process.env.PUENTE_UPLOAD_MAX_MB || 8192) * 1024 * 1024;

/** On Windows the top of the tree is the list of drives, shown under this name. */
const DRIVES = 'drives:';

async function drives() {
  const out = [];
  for (const letter of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') {
    const root = `${letter}:\\`;
    if (await fsp.access(root).then(() => true, () => false)) out.push({ name: root, dir: true, size: 0, mtime: 0 });
  }
  return out;
}

export async function listFiles(dir) {
  if (WIN && dir === DRIVES) return { path: DRIVES, parent: null, home: os.homedir(), sep: path.sep, entries: await drives(), truncated: false };
  dir = path.resolve(dir || os.homedir());
  const names = await fsp.readdir(dir, { withFileTypes: true });
  const entries = [];
  for (const e of names.slice(0, MAX_ENTRIES)) {
    // stat follows links, so a link to a folder opens like a folder
    const s = await fsp.stat(path.join(dir, e.name)).catch(() => null);
    entries.push({ name: e.name, dir: s ? s.isDirectory() : e.isDirectory(), size: s?.isFile() ? s.size : 0, mtime: s ? s.mtimeMs : 0 });
  }
  entries.sort((a, b) => Number(b.dir) - Number(a.dir) || a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true }));
  const up = path.dirname(dir);
  return { path: dir, parent: up !== dir ? up : WIN ? DRIVES : null, home: os.homedir(), sep: path.sep, entries, truncated: names.length > MAX_ENTRIES };
}

const fsError = (err, fallback) =>
  err?.code === 'ENOENT'
    ? t('That no longer exists on this machine')
    : err?.code === 'EACCES' || err?.code === 'EPERM'
      ? t('No permission to do that there')
      : err?.code === 'ENOSPC'
        ? t('No space left on the disk')
        : err?.code === 'EEXIST'
          ? t('Something with that name already exists there')
          : fallback;

export const listError = (err) => fsError(err, t('Could not open that folder'));

/** Send a file to the browser as a download. */
export async function sendFile(res, file) {
  file = path.resolve(String(file || ''));
  const s = await fsp.stat(file).catch(() => null);
  if (!s?.isFile()) return false;
  const name = path.basename(file);
  res.writeHead(200, {
    'content-type': 'application/octet-stream',
    'content-length': s.size,
    'content-disposition': `attachment; filename="${name.replace(/[^\x20-\x7e]|["\\]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(name)}`,
    'cache-control': 'no-store',
  });
  await pipeline(fs.createReadStream(file), res).catch(() => {});
  return true;
}

/** A name a person typed or a browser sent, as one path segment or ''. */
function cleanName(name) {
  name = path.basename(String(name || '').replace(/\\/g, '/')).trim();
  if (!name || name === '.' || name === '..' || name.length > 240 || /[\0/]/.test(name) || (WIN && /[<>:"|?*]/.test(name))) return '';
  return name;
}

/** "report.pdf" → "report (2).pdf" when the first is taken. */
async function freeName(dir, name) {
  const ext = path.extname(name);
  const base = name.slice(0, name.length - ext.length);
  for (let n = 1; n < 1000; n++) {
    const candidate = n === 1 ? name : `${base} (${n})${ext}`;
    if (!(await fsp.access(path.join(dir, candidate)).then(() => true, () => false))) return candidate;
  }
  return '';
}

/**
 * Write the request body into `dir` as `name`, never over an existing file.
 * Resolves with { name, size } or { error }.
 */
export async function receiveFile(req, dir, name) {
  name = cleanName(name);
  if (!name) return { error: t('That file name will not work') };
  dir = path.resolve(String(dir || ''));
  const s = await fsp.stat(dir).catch(() => null);
  if (!s?.isDirectory()) return { error: t('The destination folder does not exist') };
  if (Number(req.headers['content-length'] || 0) > UPLOAD_LIMIT) return { error: t('The file is over the maximum upload size') };
  const final = await freeName(dir, name);
  if (!final) return { error: t('Too many files with that name already exist') };
  const partial = path.join(dir, `.${final}.subiendo`);
  let size = 0;
  const meter = new Transform({
    transform(chunk, _enc, done) {
      size += chunk.length;
      done(size > UPLOAD_LIMIT ? new Error('limit') : null, chunk);
    },
  });
  try {
    await pipeline(req, meter, fs.createWriteStream(partial, { flags: 'wx' }));
    await fsp.rename(partial, path.join(dir, final));
    return { name: final, size };
  } catch (err) {
    await fsp.rm(partial, { force: true }).catch(() => {});
    return { error: err?.message === 'limit' ? t('The file is over the maximum upload size') : fsError(err, t('The upload was cut off before it finished')) };
  }
}

export async function makeFolder(dir, name) {
  name = cleanName(name);
  if (!name) return { error: t('That name will not work for a folder') };
  try {
    await fsp.mkdir(path.join(path.resolve(String(dir || '')), name));
    return { name };
  } catch (err) {
    return { error: fsError(err, t('Could not create the folder')) };
  }
}
