import { existsSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';

const appPath = process.argv[2];
if (!appPath || process.argv.length !== 3) {
  console.error('Usage: node docs/release/distribution/check-artifact.mjs PATH_TO_RESOURCES_APP');
  process.exit(2);
}

const app = resolve(appPath);
if (!existsSync(join(app, 'server', 'index.mjs')) || !existsSync(join(app, 'dist', 'index.html'))) {
  console.error('Give the app folder extracted from resources (the build uses asar: false).');
  process.exit(2);
}

const pending = [];
const rootLicenses = ['LICENSE', 'LICENSE.md', 'LICENSE.txt'];
if (!rootLicenses.some((name) => existsSync(join(app, name)))) {
  pending.push('The project licence is missing from the package.');
}
if (!existsSync(join(app, 'THIRD_PARTY_NOTICES.md'))) {
  pending.push('THIRD_PARTY_NOTICES.md is missing from the package.');
}
if (!existsSync(join(app, 'dist', 'THIRD_PARTY_LICENSES.txt'))) {
  pending.push('dist/THIRD_PARTY_LICENSES.txt is missing: npm run build generates it.');
}

const anthropic = join(app, 'node_modules', '@anthropic-ai');
if (existsSync(anthropic)) {
  // The SDK library travels with the app; the platform packages hold Anthropic's executable and stay out.
  const binaries = readdirSync(anthropic).filter((name) => /^claude-agent-sdk-/.test(name));
  if (binaries.length) pending.push(`Remove Anthropic's executable from the package: ${binaries.join(', ')}.`);
}

for (const relative of ['.git', '.dev-home', '.puente', '.env']) {
  if (existsSync(join(app, relative))) pending.push(`Remove from the package: ${relative}.`);
}

if (pending.length) {
  for (const issue of pending) console.error(`- ${issue}`);
  process.exitCode = 1;
} else {
  console.log('The local checks of the package contents passed.');
}
