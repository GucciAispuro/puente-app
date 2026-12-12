// Scenarios from docs/micro.feature: "The micro is off by default" and "An invalid configuration turns nothing on".
import './fixtures/english.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseConfig, loadConfig } from '../../server/micro/config.mjs';

const projects = [
  { id: 'p1', name: 'Website', path: '/Users/you/projects/website', pinned: true },
  { id: 'p2', name: 'Shop', path: '/Users/you/projects/shop' },
  { id: 'p3', name: 'Puente', path: '/Users/you/projects/puente', pinned: true },
  { id: 'p4', name: 'Docs', path: '/Users/you/projects/docs' },
];

test('The micro is off by default without a file', () => {
  const cfg = loadConfig(path.join(os.tmpdir(), `does-not-exist-${Date.now()}.json`), projects);
  assert.equal(cfg.enabled, false);
  assert.equal(cfg.error, undefined);
});

test('The micro is off by default with enabled false', () => {
  assert.equal(parseConfig({ enabled: false }, projects).enabled, false);
});

test('An invalid configuration turns nothing on', () => {
  for (const raw of [null, 'hello', 42, { enabled: 'yes' }, { enabled: true, slots: 'Website' }, { enabled: true, longPressMs: 5 }, { enabled: true, slots: Array(7).fill('x') }, { enabled: true, efectos: 'colours' }, { enabled: true, teclas: { ACT07: 'delete-everything' } }, { enabled: true, teclas: { AG00: 'front' } }]) {
    const cfg = parseConfig(raw, projects);
    assert.equal(cfg.enabled, false, JSON.stringify(raw));
    assert.ok(cfg.error, JSON.stringify(raw));
  }
});

test('Broken JSON in the file turns nothing on and explains why', () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'micro-')), 'micro.json');
  fs.writeFileSync(file, '{ enabled: true');
  const cfg = loadConfig(file, projects);
  assert.equal(cfg.enabled, false);
  assert.match(cfg.error, /not valid JSON/);
});

test('Reads the file when it exists', () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'micro-')), 'micro.json');
  fs.writeFileSync(file, JSON.stringify({ enabled: true, slots: ['Docs'] }));
  const cfg = loadConfig(file, projects);
  assert.equal(cfg.enabled, true);
  assert.deepEqual(cfg.slots, ['p4', null, null, null, null, null]);
});

test('With no keys configured it uses the pinned projects first and then the rest', () => {
  const cfg = parseConfig({ enabled: true }, projects);
  assert.deepEqual(cfg.slots, ['p1', 'p3', 'p2', 'p4', null, null]);
  assert.equal(cfg.longPressMs, 600);
  assert.equal(cfg.effectStyle, 'names');
});

test('Keys can be given by id, name or folder, and null leaves one empty', () => {
  const cfg = parseConfig({ enabled: true, slots: ['shop', null, '/Users/you/projects/puente', 'p1'] }, projects);
  assert.deepEqual(cfg.slots, ['p2', null, 'p3', 'p1', null, null]);
  assert.deepEqual(cfg.warnings, []);
});

test('A project that does not exist leaves the key empty and warns', () => {
  const cfg = parseConfig({ enabled: true, slots: ['Ghost'] }, projects);
  assert.equal(cfg.enabled, true);
  assert.equal(cfg.slots[0], null);
  assert.match(cfg.warnings[0], /Ghost/);
});

test('The long press and the effect style can be adjusted', () => {
  const cfg = parseConfig({ enabled: true, longPressMs: 900, efectos: 'numbers' }, projects);
  assert.equal(cfg.longPressMs, 900);
  assert.equal(cfg.effectStyle, 'numbers');
});

test('Extra fields are not accepted', () => {
  assert.equal(parseConfig({ enabled: true, command: 'rm -rf /' }, projects).enabled, false);
});

test('Action keys come with a default function and can be changed', () => {
  const def = parseConfig({ enabled: true }, projects);
  assert.deepEqual(def.keys, { ACT06: 'interrupt', ACT07: 'approve', ACT08: 'reject', ACT09: 'agent', ACT10: 'dictate', ACT11: 'compose', ACT12: 'front', ENC: 'send' });
  const cfg = parseConfig({ enabled: true, teclas: { ACT06: 'compact', ACT12: 'none' } }, projects);
  assert.equal(cfg.keys.ACT06, 'compact');
  assert.equal(cfg.keys.ACT12, 'none');
  assert.equal(cfg.keys.ACT07, 'approve');
});
