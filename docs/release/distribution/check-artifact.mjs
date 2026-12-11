import { existsSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';

const appPath = process.argv[2];
if (!appPath || process.argv.length !== 3) {
  console.error('Uso: node docs/release/distribution/check-artifact.mjs RUTA_A_RESOURCES_APP');
  process.exit(2);
}

const app = resolve(appPath);
if (!existsSync(join(app, 'server', 'index.mjs')) || !existsSync(join(app, 'dist', 'index.html'))) {
  console.error('Indica la carpeta app extraída de resources (configuración asar: false).');
  process.exit(2);
}

const pending = [];
const rootLicenses = ['LICENSE', 'LICENSE.md', 'LICENSE.txt'];
if (!rootLicenses.some((name) => existsSync(join(app, name)))) {
  pending.push('Falta la licencia del proyecto en el paquete.');
}
if (!existsSync(join(app, 'THIRD_PARTY_NOTICES.md'))) {
  pending.push('Falta THIRD_PARTY_NOTICES.md en el paquete.');
}
if (!existsSync(join(app, 'dist', 'THIRD_PARTY_LICENSES.txt'))) {
  pending.push('Falta dist/THIRD_PARTY_LICENSES.txt: se genera con npm run build.');
}

const anthropic = join(app, 'node_modules', '@anthropic-ai');
if (existsSync(anthropic)) {
  // The SDK library travels with the app; the platform packages hold Anthropic's executable and stay out.
  const binaries = readdirSync(anthropic).filter((name) => /^claude-agent-sdk-/.test(name));
  if (binaries.length) pending.push(`Eliminar del paquete el ejecutable de Anthropic: ${binaries.join(', ')}.`);
}

for (const relative of ['.git', '.dev-home', '.puente', '.env']) {
  if (existsSync(join(app, relative))) pending.push(`Eliminar del paquete: ${relative}.`);
}

if (pending.length) {
  for (const issue of pending) console.error(`- ${issue}`);
  process.exitCode = 1;
} else {
  console.log('Pasaron las comprobaciones locales del contenido del paquete.');
}
