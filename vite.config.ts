import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

const target = `http://127.0.0.1:${process.env.PUENTE_PORT || 4517}`;

const here = path.dirname(fileURLToPath(import.meta.url));
const manifest = JSON.parse(fs.readFileSync(path.join(here, 'package.json'), 'utf8'));

/**
 * Writes dist/THIRD_PARTY_LICENSES.txt: every package whose code ends up in the
 * bundle, plus the ones the server loads at run time, each with the licence
 * text it ships. Built from what Rollup actually bundled, so it cannot drift
 * from the dependencies.
 */
function thirdPartyLicenses(): Plugin {
  const describe = (dir: string) => {
    try {
      const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
      if (!pkg.name || !pkg.version) return null;
      const texts = fs.readdirSync(dir).filter((f) => /^(licen[sc]e|copying|notice)/i.test(f)).sort()
        .map((f) => fs.readFileSync(path.join(dir, f), 'utf8').trim()).filter(Boolean);
      const repo = typeof pkg.repository === 'string' ? pkg.repository : pkg.repository?.url;
      return {
        key: `${pkg.name}@${pkg.version}`,
        licence: typeof pkg.license === 'string' ? pkg.license : pkg.license?.type || 'sin declarar',
        source: pkg.homepage || repo || `https://www.npmjs.com/package/${pkg.name}`,
        text: texts.join('\n\n') || 'The published package does not include the text of its licence; it is the one declared above.',
      };
    } catch {
      return null;
    }
  };
  return {
    name: 'puente-third-party-licenses',
    apply: 'build',
    generateBundle() {
      const dirs = new Set<string>();
      for (const id of this.getModuleIds()) {
        const file = id.replace(/^\0/, '').split('?')[0];
        const found = [...file.matchAll(/[\\/]node_modules(?:\.nosync)?[\\/]((?:@[^\\/]+[\\/])?[^\\/]+)/g)].pop();
        if (found?.index !== undefined) dirs.add(file.slice(0, found.index + found[0].length));
      }
      const runtime = Object.keys(manifest.dependencies || {});
      for (const name of [...runtime, '@openai/codex']) dirs.add(path.join(here, 'node_modules', name));
      const found = new Map<string, NonNullable<ReturnType<typeof describe>>>();
      for (const dir of dirs) {
        const info = describe(dir);
        if (info) found.set(info.key, info);
      }
      const rule = '='.repeat(72);
      const body = [...found.values()].sort((a, b) => a.key.localeCompare(b.key))
        .map((p) => `${rule}\n${p.key} · ${p.licence}\n${p.source}\n${rule}\n\n${p.text}\n`);
      this.emitFile({
        type: 'asset',
        fileName: 'THIRD_PARTY_LICENSES.txt',
        source: `Puente includes or loads these third-party components. Each one keeps its own licence.\nThe terms of each component are summarised in THIRD_PARTY_NOTICES.md.\n\n${body.join('\n')}`,
      });
    },
  };
}

export default defineConfig({
  root: 'web',
  define: { 'import.meta.env.PUENTE_VERSION': JSON.stringify(manifest.version) },
  plugins: [react(), thirdPartyLicenses()],
  // noVNC uses top-level await, which the dev server's dependency pre-bundle rejects below es2022.
  optimizeDeps: { esbuildOptions: { target: 'es2022' } },
  build: { outDir: '../dist', emptyOutDir: true, chunkSizeWarningLimit: 1200, target: 'es2022' },
  server: {
    port: 5173,
    proxy: {
      '/api': target,
      '/ws': { target, ws: true },
    },
  },
});
