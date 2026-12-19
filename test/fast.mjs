// The tests that run inside the test process, and nothing that starts a
// Puente or an engine: about a second. This is what every mutant is tried
// against (stryker.config.json), and a quick check while working. It lives next to the tests because the
// mutation sandbox leaves the scripts folder out.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const micro = fs.readdirSync(path.join(root, 'test', 'micro')).filter((f) => f.endsWith('.test.mjs')).map((f) => path.join('test', 'micro', f));
// The files whose tests are all, or partly, in-process. In the mixed ones the tests that start something are declared with `live` and skip here.
const files = [...micro, ...['access', 'state', 'store', 'guard', 'channel', 'commands'].map((name) => path.join('test', `${name}.test.mjs`))];
const run = spawnSync(process.execPath, ['--test', ...files], { cwd: root, stdio: 'inherit', env: { ...process.env, PUENTE_TEST_FAST: '1' } });
process.exit(run.status ?? 1);
