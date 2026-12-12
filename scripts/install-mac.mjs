// Builds Puente.app from what is in this repository and puts it in /Applications,
// replacing the one that was there. The previous one is kept at
// ~/.puente/Puente-anterior.app in case you need to go back. macOS only.
//
//   npm run install:mac
//
// It quits Puente before replacing it: agents that are working stop
// (their conversations are kept and resume when you write to them).
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const DEST = '/Applications/Puente.app';
const BACKUP = path.join(os.homedir(), '.puente', 'Puente-anterior.app');
const run = (cmd, args, opts = {}) => execFileSync(cmd, args, { stdio: 'inherit', cwd: root, ...opts });

if (process.platform !== 'darwin') {
  console.log('This installer is for macOS. On another platform use npm run dist.');
  process.exit(1);
}

console.log('1/4 Building Puente.app (the micro helper, the interface and the app)...');
run('npm', ['run', 'dist']);

const built = ['mac-arm64', 'mac', 'mac-universal'].map((d) => path.join(root, 'release', d, 'Puente.app')).find((p) => fs.existsSync(p));
if (!built) {
  console.error('Puente.app was not found in release/. Check the output of npm run dist.');
  process.exit(1);
}

console.log('2/4 Quitting the Puente that is open...');
try {
  execFileSync('osascript', ['-e', 'if application "Puente" is running then tell application "Puente" to quit']);
} catch {
  // It was not open, or did not answer: it is replaced all the same.
}
// Waits for it to finish quitting, up to 15 seconds.
for (let i = 0; i < 30; i++) {
  try {
    execFileSync('pgrep', ['-x', 'Puente'], { stdio: 'ignore' });
  } catch {
    break;
  }
  execFileSync('sleep', ['0.5']);
}

console.log('3/4 Replacing /Applications/Puente.app (the previous one is kept at ~/.puente/Puente-anterior.app)...');
if (fs.existsSync(DEST)) {
  fs.rmSync(BACKUP, { recursive: true, force: true });
  run('ditto', [DEST, BACKUP]);
  fs.rmSync(DEST, { recursive: true, force: true });
}
run('ditto', [built, DEST]);

console.log('4/4 Opening Puente...');
run('open', [DEST]);
console.log("Done. If the micro's keys do not respond, check Puente's Input Monitoring and Accessibility permissions in System Settings > Privacy & Security.");
