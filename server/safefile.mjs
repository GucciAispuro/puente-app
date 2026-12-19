// Reading and writing the JSON files Puente keeps its state in, so that a
// damaged one is never taken for an empty one.
//
// A file that is not there means "nothing yet". A file that is there and
// cannot be read means something happened to it, and the next save must not
// be what destroys the evidence: the original is set aside under a dated
// name, the last good copy (.bak) is used when there is one, and the caller is
// told, so the person can be.
//
// Every save keeps the version it replaces as .bak. Files are written for the
// owner only (0600), in folders for the owner only (0700), on the systems
// that have such a thing.
import fs from 'node:fs';
import path from 'node:path';

const POSIX = process.platform !== 'win32';
export const FILE_MODE = 0o600;
export const DIR_MODE = 0o700;

const stamp = (now) => new Date(now).toISOString().replace(/[:.]/g, '-');

/** A name next to `file` that is not taken, for setting a damaged file aside. */
function asideName(file, label, now) {
  const base = `${file}.${label}-${stamp(now)}`;
  let name = base;
  for (let n = 2; fs.existsSync(name); n++) name = `${base}-${n}`;
  return name;
}

function parse(text, valid) {
  let value;
  try {
    value = JSON.parse(text);
  } catch {
    return undefined;
  }
  return value !== null && typeof value === 'object' && valid(value) ? value : undefined;
}

/** The last good copy, or undefined when there is none or it is damaged too. */
function fromBackup(file, valid) {
  try {
    return parse(fs.readFileSync(`${file}.bak`, 'utf8'), valid);
  } catch {
    return undefined;
  }
}

/**
 * Read a JSON file. Answers with:
 *  - state 'missing':   no file and no copy. value is undefined: start empty.
 *  - state 'ok':        value is what the file holds.
 *  - state 'recovered': the file was damaged, unreadable or gone, and value comes from the .bak copy.
 *  - state 'lost':      the file was damaged or unreadable and there is no good copy. value is undefined.
 * In the last two, `kept` is where the original now is (when there was one),
 * and `reason` is 'damaged', 'unreadable' or 'gone'. `locked` is true when
 * the original could be neither read nor moved: it is still in place, and
 * nothing may be written over it.
 */
export function readJson(file, { valid = () => true, now = Date.now() } = {}) {
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (err) {
    if (err?.code === 'ENOENT') {
      // No file, but a copy: a save was cut short between its two renames.
      const backup = fromBackup(file, valid);
      return backup === undefined ? { state: 'missing', value: undefined } : { state: 'recovered', value: backup, reason: 'gone' };
    }
    return setAside(file, 'unreadable', valid, now);
  }
  const value = parse(text, valid);
  if (value !== undefined) return { state: 'ok', value };
  return setAside(file, 'damaged', valid, now);
}

function setAside(file, reason, valid, now) {
  let kept;
  let locked = false;
  try {
    kept = asideName(file, reason === 'damaged' ? 'corrupt' : 'unreadable', now);
    fs.renameSync(file, kept);
  } catch {
    // It can be neither read nor moved. It stays where it is, and so it must not be written over.
    kept = file;
    locked = true;
  }
  const backup = fromBackup(file, valid);
  return { state: backup === undefined ? 'lost' : 'recovered', value: backup, reason, kept, locked };
}

/**
 * Write a JSON file in one step, keeping the version it replaces as .bak.
 * `text` is the JSON already serialised. The version being replaced was
 * written by this same function or read as good, so the copy is always a
 * good one.
 */
export function writeJson(file, text) {
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, text, { mode: FILE_MODE });
  // The mode given above only counts when the file is created; one left from an earlier, cut-short save keeps its own.
  if (POSIX) fs.chmodSync(tmp, FILE_MODE);
  try {
    fs.renameSync(file, `${file}.bak`);
  } catch (err) {
    if (err?.code !== 'ENOENT') throw err;
  }
  fs.renameSync(tmp, file);
}

/** Make a folder for the owner only, and narrow it if it was there with more. */
export function privateDir(dir) {
  fs.mkdirSync(dir, { recursive: true, mode: DIR_MODE });
  if (POSIX) fs.chmodSync(dir, DIR_MODE);
}

/**
 * Narrow what an earlier Puente left readable by others: the folder itself,
 * the files directly in it, and the named folders with what they hold. It
 * does not walk everything, on purpose: `worktrees` holds checkouts of the
 * person's repositories, whose file modes are theirs. Answers with how many
 * entries it changed. Does nothing on Windows, which has no such modes.
 */
export function tighten(home, folders = []) {
  if (!POSIX) return 0;
  let changed = 0;
  const narrow = (target, mode) => {
    try {
      const stat = fs.lstatSync(target);
      if (stat.isSymbolicLink()) return;
      if ((stat.mode & 0o777) !== mode) {
        fs.chmodSync(target, mode);
        changed++;
      }
    } catch {
      // gone meanwhile, or not ours to change
    }
  };
  const sweep = (dir, deep) => {
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const target = path.join(dir, entry.name);
      if (entry.isFile()) narrow(target, FILE_MODE);
      else if (entry.isDirectory() && deep) {
        narrow(target, DIR_MODE);
        sweep(target, true);
      }
    }
  };
  narrow(home, DIR_MODE);
  sweep(home, false);
  for (const name of folders) {
    const dir = path.join(home, name);
    if (!fs.existsSync(dir)) continue;
    narrow(dir, DIR_MODE);
    sweep(dir, true);
  }
  return changed;
}
