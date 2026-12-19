// The one place that decides whether an agent may change a file.
//
// Every engine asks here, before the change when the engine lets Puente in
// first and after it when it does not. The answer depends on two things: what
// file the path really names, and whether another agent holds it.
//
// Naming the file is where a block can be slipped past, so it is done on the
// real path: relative paths start at the agent's folder, "." and ".." are
// worked out, backslashes count as separators, and symbolic links are
// followed through the nearest ancestor that exists, because the file itself
// may be about to be created. Two answers that used to be one are kept apart:
// "this file is outside the project", which is nobody's claim to check, and
// "this path could not be worked out", which is refused.
import fs from 'node:fs';
import path from 'node:path';
import { covers } from './channel.mjs';

/** Forward slashes, whatever the system: the same path written on Windows and on macOS compares equal. */
const slashes = (p) => String(p).replace(/\\/g, '/');
const isAbsolute = (p) => p.startsWith('/') || /^[a-z]:\//i.test(p);

/** Work out "." and ".." by hand, on forward slashes, so a Windows path is treated the same on any system. */
function normalize(p) {
  const drive = /^[a-z]:/i.exec(p)?.[0] || '';
  const rest = p.slice(drive.length);
  const out = [];
  for (const part of rest.split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') out.pop();
    else out.push(part);
  }
  return `${drive}/${out.join('/')}`;
}

/**
 * The real path of something that may not exist yet: the real path of its
 * nearest ancestor that does, plus the rest. Throws when not even that can be
 * read.
 */
function realish(target, realpath) {
  const parts = target.split('/');
  for (let n = parts.length; n > 0; n--) {
    const head = parts.slice(0, n).join('/') || '/';
    let real;
    try {
      real = slashes(realpath(head));
    } catch (err) {
      if (err?.code === 'ENOENT' || err?.code === 'ENOTDIR') continue;
      throw err;
    }
    const tail = parts.slice(n).join('/');
    return tail ? `${real.replace(/\/+$/, '')}/${tail}` : real;
  }
  throw Object.assign(new Error(`no part of ${target} exists`), { code: 'ENOENT' });
}

/**
 * Where a path an agent named really is, seen from the agent's folder.
 *  - { where: 'inside', rel }   in the project; rel is relative to it, forward slashes, '' for the folder itself
 *  - { where: 'outside' }       a real place that is not in the project
 *  - { where: 'unknown', why }  it could not be worked out
 */
export function locate(root, file, { realpath = fs.realpathSync.native } = {}) {
  if (typeof file !== 'string' || !file.trim() || file.includes('\0')) return { where: 'unknown', why: 'the path is empty or not text' };
  if (typeof root !== 'string' || !root.trim()) return { where: 'unknown', why: "the agent's folder is not known" };
  const base = normalize(slashes(root.trim()));
  const named = slashes(file.trim());
  const full = normalize(isAbsolute(named) ? named : `${base}/${named}`);
  let realBase;
  let realFull;
  try {
    realBase = slashes(realpath(base)).replace(/\/+$/, '') || '/';
    realFull = realish(full, realpath);
  } catch (err) {
    return { where: 'unknown', why: `the path could not be read (${err?.code || err?.message || err})` };
  }
  // Without case: the same file on macOS and Windows. On a system that tells them apart this blocks a little more, never less.
  const a = realBase.toLowerCase();
  const b = realFull.toLowerCase();
  if (b === a) return { where: 'inside', rel: '' };
  const prefix = a.endsWith('/') ? a : `${a}/`;
  if (b.startsWith(prefix)) return { where: 'inside', rel: realFull.slice(prefix.length) };
  return { where: 'outside' };
}

/** The text an agent is given when Puente stops it, so that it stops and says so instead of trying another way. */
export const REASONS = {
  claim: (k) => `Blocked by Puente: this file is held by agent "${k.name || k.agentId}" for "${k.what}". Do not change it by any other means either. Tell the user, or ask that agent with channel_post, and wait until it is released.`,
  busy: (title) => `Blocked by Puente: agent "${title}" is changing this same file right now, in this same folder. Wait for it to finish its turn or work on something else, and tell the user.`,
  unknown: (file, why) => `Blocked by Puente: it could not check whether "${file}" is held by another agent (${why}), so the change is refused. Use a plain path inside the project folder, and tell the user if this keeps happening.`,
  command: (file, k) => `Blocked by Puente: this command writes to "${file}", which is held by agent "${k.name || k.agentId}" for "${k.what}". Do not change it by any other means either. Tell the user, or ask that agent with channel_post, and wait until it is released.`,
  failed: (why) => `Blocked by Puente: the check for files held by other agents failed (${why}), so the change is refused. Tell the user.`,
};

/**
 * May this agent change this file?
 *   claims: the project's claims, each { agentId, name, what, paths }
 *   busy:   the files other agents working in this same folder have in their hands right now, as [{ rel, title, id }]
 * Answers { allow: true, where, rel? } or { allow: false, kind, reason, rel?, holder? }.
 */
export function checkEdit({ root, file, agentId, claims = [], busy = [], realpath }) {
  const at = locate(root, file, { realpath });
  if (at.where === 'unknown') return { allow: false, kind: 'unknown', reason: REASONS.unknown(String(file ?? ''), at.why) };
  // Outside the project there are no claims to check: the engine's own permissions decide.
  if (at.where === 'outside') return { allow: true, where: 'outside' };
  const held = claims.find((k) => k.agentId !== agentId && (k.paths || []).some((p) => covers(p, at.rel)));
  if (held) return { allow: false, kind: 'claim', reason: REASONS.claim(held), rel: at.rel, holder: { id: held.agentId, title: held.name } };
  const key = at.rel.toLowerCase();
  const other = busy.find((b) => b.rel === key);
  if (other) return { allow: false, kind: 'busy', reason: REASONS.busy(other.title), rel: at.rel, holder: { id: other.id, title: other.title } };
  return { allow: true, where: 'inside', rel: at.rel };
}

// ---- patches ------------------------------------------------------------------------

/**
 * Every file a Codex patch would create, change, delete or move to, as the
 * paths its headers name. Null when the text carries no patch at all. A patch
 * can touch several files, and one held file is enough to refuse all of it:
 * Codex applies a patch whole.
 */
export function patchTargets(text) {
  if (typeof text !== 'string' || !/^\s*\*\*\* Begin Patch/m.test(text)) return null;
  const files = [];
  for (const line of text.split(/\r?\n/)) {
    const m = /^\*\*\* (Add File|Update File|Delete File|Move to): (.+?)\s*$/.exec(line);
    if (m) files.push(m[2]);
  }
  return files;
}

/**
 * May this agent make a change that touches all of these files? The first
 * refusal is the answer. `cwd` is where relative paths start, which for a
 * patch is the folder the tool ran in. `ask(file)` is the check for one file
 * and answers a reason or null.
 */
export function checkAll(files, cwd, ask) {
  for (const file of files) {
    const named = slashes(String(file));
    const full = isAbsolute(named) || !cwd ? named : `${slashes(cwd).replace(/\/+$/, '')}/${named}`;
    const why = ask(full);
    if (why) return why;
  }
  return null;
}

// ---- shell commands -----------------------------------------------------------------
// A command can change a held file as surely as an edit. No engine lets Puente
// see inside one, so this reads the command the way a person would at a
// glance and refuses the ones that plainly write to a held path: a
// redirection, tee, sed -i, rm, mv, cp, git checkout/restore of a path, and a
// patch inside the command. It is not a shell: a script, a variable, a
// substitution or a wildcard that expands to a held file gets past it, and the
// README says so. Reading (cat, grep, git diff) is never refused.

/** Split a command line into words and operators, minding quotes. Not a shell: enough to see what is written where. */
export function shellWords(text) {
  const out = [];
  let word = null;
  let quote = '';
  // What the shell would have to work out is kept as it is and marked, so it is never taken for a plain path.
  let dynamic = false;
  const push = () => {
    if (word !== null) out.push({ word, dynamic });
    word = null;
    dynamic = false;
  };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quote) {
      if (c === quote) quote = '';
      // Inside double quotes a backslash only escapes what would otherwise mean something there; "C:\\dir" keeps its backslashes.
      else if (c === '\\' && quote === '"' && '$`"\\'.includes(text[i + 1] ?? '')) word += text[++i];
      else {
        if (quote === '"' && (c === '$' || c === '`')) dynamic = true;
        word += c;
      }
      continue;
    }
    if (c === "'" || c === '"') {
      quote = c;
      word ??= '';
    } else if (c === '\\' && i + 1 < text.length && !/[A-Za-z0-9_.-]/.test(text[i + 1])) {
      // An escape, when what follows would otherwise mean something. Before a letter it is a Windows path, and stays.
      word = (word ?? '') + text[++i];
    } else if (c === '\n' || c === ';') {
      push();
      out.push({ op: ';' });
    } else if (c === ' ' || c === '\t' || c === '\r') {
      push();
    } else if (c === '&' || c === '|') {
      // "2>&1" and ">&2" are part of a redirection, not a new command.
      if (c === '&' && (text[i + 1] === '>' || /[>]$/.test(word ?? ''))) {
        word = (word ?? '') + c;
        continue;
      }
      push();
      if (text[i + 1] === c) i++;
      out.push({ op: ';' });
    } else if (c === '>') {
      // A file descriptor in front ("2>") belongs to the redirection.
      const fd = word !== null && /^(\d+|&)$/.test(word) ? word : null;
      if (fd !== null) word = null;
      push();
      const append = text[i + 1] === '>';
      if (append) i++;
      if (text[i + 1] === '&') {
        // ">&2": to another descriptor, not to a file.
        i++;
        while (/\d/.test(text[i + 1] || '')) i++;
        continue;
      }
      if (text[i + 1] === '|') i++;
      out.push({ op: '>' });
    } else if (c === '<') {
      push();
      out.push({ op: '<' });
      while (text[i + 1] === '<' || text[i + 1] === '-') i++;
    } else {
      // A tilde means the home folder only at the start of a word; inside one it is part of a name, as in a short Windows path (RUNNER~1).
      if (c === '$' || c === '`' || (c === '~' && word === null)) dynamic = true;
      word = (word ?? '') + c;
    }
  }
  push();
  return out;
}

const WILD = /[*?[{]/;
/** Words in front of a command that are not the command: "sudo", "env A=b", "time", an assignment. */
const PREFIX = new Set(['sudo', 'env', 'time', 'nohup', 'command', 'exec', 'builtin', 'nice', 'stdbuf']);
const SHELLS = new Set(['sh', 'bash', 'zsh', 'dash', 'ksh']);
const base = (w) => w.split('/').pop();

/**
 * What a command plainly writes to: [{ path, tree, cwd? }]. `tree` means the
 * path and everything under it (rm -r, git checkout of a folder); otherwise
 * the file itself. Paths are as written; `cwd` is set when a "cd" in the same
 * command moved them, and is relative to where the command starts unless
 * absolute. Things the shell would have to work out are left out.
 */
export function commandWrites(command, depth = 0) {
  if (typeof command !== 'string' || !command.trim() || depth > 3) return [];
  const found = [];
  let cwd = '';
  const add = (w, tree = false) => {
    if (!w || w.dynamic || !w.word || w.word === '-' || w.word.startsWith('/dev/')) return;
    let p = w.word;
    let within = false;
    if (WILD.test(p)) {
      // A wildcard: the folder it is in is what can be said for sure. Refused when files directly in that folder are held, not for what lies deeper.
      const fixed = p.slice(0, p.search(WILD));
      p = fixed.includes('/') ? fixed.slice(0, fixed.lastIndexOf('/')) || '/' : '.';
      tree = false;
      within = true;
    }
    found.push({ path: p, tree, ...(within ? { within } : {}), ...(cwd ? { cwd } : {}) });
  };
  // A patch handed to apply_patch inside the command names its files itself.
  for (const file of patchTargets(command) || []) found.push({ path: file, tree: false });

  const tokens = shellWords(command);
  let i = 0;
  while (i < tokens.length) {
    // One simple command: up to the next separator.
    const cmd = [];
    const redirects = [];
    for (; i < tokens.length && tokens[i].op !== ';'; i++) {
      if (tokens[i].op === '>') redirects.push(tokens[++i]);
      else if (tokens[i].op === '<') i++;
      else cmd.push(tokens[i]);
    }
    i++;
    for (const r of redirects) add(r);
    while (cmd.length && !cmd[0].dynamic && (PREFIX.has(base(cmd[0].word)) || /^[A-Za-z_]\w*=/.test(cmd[0].word))) cmd.shift();
    if (!cmd.length || cmd[0].dynamic) continue;
    const name = base(cmd[0].word);
    const args = cmd.slice(1);
    const flags = args.filter((a) => !a.dynamic && a.word.startsWith('-') && a.word !== '-').map((a) => a.word);
    const plain = args.filter((a) => a.dynamic || !a.word.startsWith('-') || a.word === '-');
    const has = (...names) => flags.some((f) => names.includes(f) || (!f.startsWith('--') && names.some((n) => n.length === 2 && f.includes(n[1]))));

    if (name === 'cd' && plain[0] && !plain[0].dynamic) {
      const to = plain[0].word;
      cwd = /^(\/|[A-Za-z]:[\\/])/.test(to) ? to : cwd ? `${cwd}/${to}` : to;
    } else if (SHELLS.has(name)) {
      // sh -c '...': the same reading, one level in.
      const at = args.findIndex((a) => !a.dynamic && /^-[a-z]*c$/.test(a.word));
      if (at >= 0 && args[at + 1] && !args[at + 1].dynamic) for (const w of commandWrites(args[at + 1].word, depth + 1)) found.push({ ...w, ...(cwd && !w.cwd ? { cwd } : w.cwd && cwd ? { cwd: `${cwd}/${w.cwd}` } : {}) });
    } else if (name === 'tee') {
      plain.forEach((a) => add(a));
    } else if (name === 'sed' && flags.some((f) => /^-[a-zA-Z]*i/.test(f) || f.startsWith('--in-place'))) {
      // With -e or -f the script is an option's value and every other word is a file; without, the first word is the script.
      const scripted = flags.some((f) => /^-[a-zA-Z]*[ef]$/.test(f) || f === '--expression' || f === '--file');
      const skip = new Set();
      args.forEach((a, n) => {
        if (!a.dynamic && (/^-[a-zA-Z]*[ef]$/.test(a.word) || a.word === '--expression' || a.word === '--file')) skip.add(args[n + 1]);
      });
      plain.filter((a) => !skip.has(a)).slice(scripted ? 0 : 1).forEach((a) => add(a));
    } else if (name === 'rm' || name === 'rmdir' || name === 'unlink' || name === 'shred' || name === 'truncate') {
      const skip = new Set();
      args.forEach((a, n) => {
        if (name === 'truncate' && !a.dynamic && (a.word === '-s' || a.word === '--size' || a.word === '-r')) skip.add(args[n + 1]);
      });
      plain.filter((a) => !skip.has(a)).forEach((a) => add(a, true));
    } else if (name === 'mv' || name === 'cp' || name === 'install' || name === 'ln') {
      const tAt = args.findIndex((a) => !a.dynamic && (a.word === '-t' || a.word === '--target-directory'));
      const into = tAt >= 0 ? args[tAt + 1] : plain.at(-1);
      const sources = plain.filter((a) => a !== into);
      // What is moved leaves its place: the source and all under it.
      if (name === 'mv') sources.forEach((a) => add(a, true));
      if (into && sources.length) {
        add(into);
        // Into a folder, each lands under its own name.
        if (!into.dynamic) for (const s of sources) if (!s.dynamic && !WILD.test(s.word)) add({ word: `${into.word.replace(/\/+$/, '')}/${base(s.word.replace(/\/+$/, ''))}` });
      }
    } else if (name === 'git') {
      const sub = plain[0]?.word;
      const rest = args.slice(args.indexOf(plain[0]) + 1);
      const dashes = rest.findIndex((a) => !a.dynamic && a.word === '--');
      const after = dashes >= 0 ? rest.slice(dashes + 1) : null;
      const words = (list) => list.filter((a) => a.dynamic || !a.word.startsWith('-'));
      if (sub === 'restore' || sub === 'rm' || sub === 'mv') words(after || rest).forEach((a) => add(a, true));
      else if (sub === 'checkout') {
        // After "--" they are paths. Without it, a word that looks like a path is taken for one; a branch name is not a held file.
        if (after) words(after).forEach((a) => add(a, true));
        else words(rest).filter((a) => !a.dynamic && (a.word === '.' || /[/.]/.test(a.word))).forEach((a) => add(a, true));
      } else if (sub === 'clean' || (sub === 'reset' && rest.some((a) => a.word === '--hard')) || (sub === 'stash' && !['list', 'show', 'drop', 'clear', 'branch'].includes(words(rest)[0]?.word))) {
        // The whole working tree.
        add({ word: '.' }, true);
      }
    }
  }
  return found;
}

/** The part of a claimed pattern before its first wildcard, as a folder. */
const fixedPart = (pattern) => pattern.split('*')[0].replace(/\/+$/, '').toLowerCase();

/**
 * May this agent run this command? Refused when it plainly writes to a path
 * another agent holds, or removes or replaces a folder that has one inside.
 * Answers like checkEdit, with `file` set to the path that was refused.
 * `where` is the folder the command starts in.
 */
export function checkCommand({ root, where, command, agentId, claims = [], realpath }) {
  for (const target of commandWrites(command)) {
    const start = target.cwd ? (isAbsolute(slashes(target.cwd)) ? target.cwd : `${where || root}/${target.cwd}`) : where || root;
    const named = slashes(target.path);
    const full = isAbsolute(named) ? named : `${slashes(start)}/${named}`;
    const at = locate(root, full, { realpath });
    // A path that cannot be worked out is not refused here: the command may never touch it, and the edit tools have their own stricter check.
    if (at.where !== 'inside') continue;
    const rel = at.rel.toLowerCase();
    const held = claims.find(
      (k) =>
        k.agentId !== agentId &&
        (k.paths || []).some(
          (p) =>
            covers(p, at.rel) ||
            (target.tree && (rel === '' || fixedPart(p) === rel || fixedPart(p).startsWith(`${rel}/`))) ||
            // A wildcard in this folder: held when a file directly here would be, or when one of them is claimed by name.
            (target.within && (covers(p, rel ? `${rel}/x` : 'x') || (!p.includes('*') && p.toLowerCase().replace(/\/[^/]*$/, '') === rel))),
        ),
    );
    if (held) return { allow: false, kind: 'claim', file: at.rel || '.', rel: at.rel, holder: { id: held.agentId, title: held.name }, reason: REASONS.command(at.rel || 'the project folder', held) };
  }
  return { allow: true };
}
