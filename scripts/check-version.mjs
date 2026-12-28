// Run after the web build, before packaging.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { VERSION } from '../server/version.mjs';

const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
const lock = JSON.parse(read('package-lock.json'));
assert.equal(lock.version, VERSION, 'package-lock.json has a different version');
assert.equal(lock.packages[''].version, VERSION, 'The root package in the lockfile has a different version');
const html = read('dist/index.html');
assert.ok(html.includes(`<meta name="generator" content="Puente ${VERSION}"`), 'Rebuild the web app to match package.json');
console.log(`Puente ${VERSION} matches the lockfile and web build.`);
