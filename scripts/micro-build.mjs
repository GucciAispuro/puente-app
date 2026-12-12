// Builds the AI Micro's helper (native/micro-helper.swift) into build/micro-helper.
// Only on macOS and with swiftc (Xcode's Command Line Tools). Otherwise it says so and
// exits cleanly, so `npm run dist` does not fail on a machine without the micro.
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const src = path.join(root, 'native', 'micro-helper.swift');
const out = path.join(root, 'build', 'micro-helper');

if (process.platform !== 'darwin') {
  console.log('[micro] the helper is only built on macOS; skipping.');
  process.exit(0);
}
try {
  execFileSync('xcrun', ['--find', 'swiftc'], { stdio: 'ignore' });
} catch {
  console.log('[micro] swiftc is missing. Install the Command Line Tools with: xcode-select --install');
  process.exit(0);
}
execFileSync('xcrun', ['swiftc', '-O', src, '-o', out, '-framework', 'IOKit', '-framework', 'CoreFoundation', '-framework', 'ApplicationServices'], { stdio: 'inherit' });
console.log(`[micro] helper ready at ${path.relative(root, out)}`);
