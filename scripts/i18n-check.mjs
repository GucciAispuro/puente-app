// Checks the translations: every text the code marks has its Spanish, nothing in the
// dictionaries is left over, and no Spanish is written directly in the code.
//
//   npm run i18n            (add -- --all to list everything)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const walk = (dir, keep) => fs.readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap((entry) => {
  // Forward slashes on every system: the filters below, and what is printed, name paths that way.
  const rel = `${dir}/${entry.name}`;
  if (entry.isDirectory()) return walk(rel, keep);
  return keep(rel) ? [rel] : [];
});

const LITERAL = String.raw`(?:'((?:\\.|[^'\\\n])*)'|"((?:\\.|[^"\\\n])*)"|` + '`((?:\\\\.|[^`\\\\$]|\\$(?!\\{))*)`)';
const CALL = new RegExp(String.raw`(?<![\w.$])(t|tx|tk)\(\s*${LITERAL}`, 'g');
const CONTEXT = new RegExp(String.raw`(?<![\w.$])tc\(\s*${LITERAL}\s*,\s*${LITERAL}`, 'g');
const LOOSE = /(?<![\w.$])(t|tx|tc)\(\s*(?!['"`])([^)\s][^,)]*)/g;
const unescape = (text) => text.replace(/\\(u\{[0-9a-f]+\}|u[0-9a-f]{4}|x[0-9a-f]{2}|[^])/gi, (whole) => {
  try {
    return JSON.parse(`"${whole === "\\'" ? "'" : whole === '\\`' ? '`' : whole}"`);
  } catch {
    return whole.slice(1);
  }
});
const pick = (m, from) => unescape(m[from] ?? m[from + 1] ?? m[from + 2] ?? '');

function keysOf(files) {
  const keys = new Map();
  const loose = [];
  for (const file of files) {
    const source = fs.readFileSync(path.join(root, file), 'utf8');
    for (const m of source.matchAll(CALL)) keys.set(pick(m, 2), file);
    for (const m of source.matchAll(CONTEXT)) keys.set(`${pick(m, 4)}@@${pick(m, 1)}`, file);
    for (const m of source.matchAll(LOOSE)) loose.push(`${file}: ${m[0]}`);
  }
  return { keys, loose };
}

// Spanish written in the code: accents and marks, or words English does not have.
const SPANISH = /[áéíóúñ¿¡«»]|\b(?:el|la|los|las|del|para|con|sin|que|una?|esta?|este|pero|cuando|donde|ningún|todos?|nuevo|nueva|abrir|cerrar|guardar|borrar|quitar|agregar|carpeta|archivos?|proyectos?|agentes?|máquina|pantalla|mensajes?|permisos?|cuenta|sesión|falló|hecho|listo|ahora|aquí|también|otra?|ya|aún|más|muy|está|están|hay|tiene|puede|usa|elige|escribe|pega|sí)\b/i;
const STRINGS = new RegExp(`${LITERAL}|>([^<>{}\\n]*[A-Za-zÀ-ÿ][^<>{}\\n]*)<`, 'g');

function leftovers(files) {
  const found = [];
  for (const file of files) {
    const lines = fs.readFileSync(path.join(root, file), 'utf8').split('\n');
    lines.forEach((line, i) => {
      const code = line.replace(/\/\/.*$/, '');
      const comment = line.slice(code.length);
      if (/[áéíóúñ¿¡«»]/.test(comment)) found.push(`${file}:${i + 1}: ${comment.trim().slice(0, 100)}`);
      for (const m of code.matchAll(STRINGS)) {
        const text = m[1] ?? m[2] ?? m[3] ?? m[4] ?? '';
        if (text.length > 2 && SPANISH.test(text) && !/^[\w./:@-]+$/.test(text)) found.push(`${file}:${i + 1}: ${text.slice(0, 100)}`);
      }
    });
  }
  return found;
}

const areas = [
  {
    name: 'interface',
    files: walk('web/src', (f) => /\.tsx?$/.test(f) && !f.includes('/stageshow/') && !f.includes('/i18n')),
    dictionary: async () => {
      // The fragments are plain objects in TypeScript files: read them without a compiler.
      const merged = {};
      const repeated = [];
      for (const file of walk('web/src/i18n/es', (f) => f.endsWith('.ts'))) {
        const source = fs.readFileSync(path.join(root, file), 'utf8');
        const body = source.slice(source.indexOf('{'), source.lastIndexOf('}') + 1);
        const part = new Function(`return (${body});`)();
        for (const [key, value] of Object.entries(part)) {
          if (key in merged && merged[key] !== value) repeated.push(`${key} → "${merged[key]}" and "${value}" (${file})`);
          merged[key] = value;
        }
      }
      return { merged, repeated };
    },
  },
  {
    name: 'server',
    files: [...walk('server', (f) => f.endsWith('.mjs') && !f.includes('/i18n')), ...walk('electron', (f) => /\.(mjs|cjs)$/.test(f))],
    dictionary: async () => {
      const merged = {};
      const repeated = [];
      for (const file of walk('server/i18n', (f) => /es-.*\.mjs$/.test(f))) {
        const part = (await import(pathToFileURL(path.join(root, file)).href)).default;
        for (const [key, value] of Object.entries(part)) {
          if (key in merged && merged[key] !== value) repeated.push(`${key} → "${merged[key]}" and "${value}" (${file})`);
          merged[key] = value;
        }
      }
      return { merged, repeated };
    },
  },
];

let failed = false;
const verbose = process.argv.includes('--all');
for (const area of areas) {
  const { keys, loose } = keysOf(area.files);
  const { merged, repeated } = await area.dictionary();
  const missing = [...keys].filter(([key]) => !(key in merged));
  const unused = Object.keys(merged).filter((key) => !keys.has(key));
  const spanish = leftovers(area.files);
  const placeholders = Object.entries(merged).filter(([key, value]) => {
    const names = (text) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(',');
    return names(key.split('@@')[0]) !== names(value);
  });
  console.log(`\n${area.name}: ${keys.size} texts, ${Object.keys(merged).length} in the dictionary`);
  const report = (title, list, fails = true) => {
    if (!list.length) return;
    if (fails) failed = true;
    console.log(`  ${title}: ${list.length}`);
    for (const line of list.slice(0, verbose ? Infinity : 40)) console.log(`    ${line}`);
  };
  report('No Spanish', missing.map(([key, file]) => `${file}: ${key}`));
  report('Two different translations', repeated);
  report('Different {…} values in English and Spanish', placeholders.map(([key, value]) => `${key} → ${value}`));
  report('In the dictionary but unused', unused);
  report('Spanish written in the code', spanish);
  report('Calls whose text is not a literal (check it comes from tk)', loose, false);
}
process.exitCode = failed ? 1 : 0;
