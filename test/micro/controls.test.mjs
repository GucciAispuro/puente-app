// Scenarios from docs/micro.feature, feature "Controls".
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createControls } from '../../server/micro/controls.mjs';

const hid = (k, act, ag) => ({ method: 'v.oai.hid', params: { k, act, ...(ag !== undefined ? { ag } : {}) } });
const rad = (a, d) => ({ method: 'v.oai.rad', params: { a, d } });

function clock(start = 1000) {
  const c = { t: start, now: () => c.t };
  return c;
}

test('A short press on a project key opens the project', () => {
  const c = clock();
  const ctl = createControls({ now: c.now });
  assert.equal(ctl.handle(hid('AG02', 1, 2)), null);
  c.t += 200;
  assert.deepEqual(ctl.handle(hid('AG02', 0, 2)), { type: 'open', slot: 2 });
});

test('A long press on a project key creates an agent', () => {
  const c = clock();
  const ctl = createControls({ now: c.now, longPressMs: 600 });
  ctl.handle(hid('AG02', 1, 2));
  c.t += 600;
  assert.deepEqual(ctl.handle(hid('AG02', 0, 2)), { type: 'new', slot: 2 });
});

test('The project key is read from the name even when "ag" is missing', () => {
  const c = clock();
  const ctl = createControls({ now: c.now });
  ctl.handle(hid('AG05', 1));
  assert.deepEqual(ctl.handle(hid('AG05', 0)), { type: 'open', slot: 5 });
});

test('Releasing a key that was never seen going down does nothing', () => {
  const ctl = createControls();
  assert.equal(ctl.handle(hid('AG01', 0, 1)), null);
});

test('Action keys fire on the way down', () => {
  const ctl = createControls();
  const map = { ACT06: 'interrupt', ACT07: 'approve', ACT08: 'reject', ACT09: 'agent', ACT11: 'compose', ACT12: 'front' };
  for (const [k, type] of Object.entries(map)) {
    assert.deepEqual(ctl.handle(hid(k, 1)), { type }, k);
    assert.equal(ctl.handle(hid(k, 0)), null, `${k} on release`);
  }
});

test('The microphone key is held like the fn key', () => {
  const ctl = createControls();
  assert.deepEqual(ctl.handle(hid('ACT10', 1)), { type: 'dictate', down: true });
  assert.deepEqual(ctl.handle(hid('ACT10', 0)), { type: 'dictate', down: false });
});

test('The key map can be changed, and "none" turns a key off', () => {
  const ctl = createControls({ keys: { ACT06: 'compact', ACT10: 'none', ACT11: 'dictate' } });
  assert.deepEqual(ctl.handle(hid('ACT06', 1)), { type: 'compact' });
  assert.equal(ctl.handle(hid('ACT10', 1)), null);
  assert.deepEqual(ctl.handle(hid('ACT11', 1)), { type: 'dictate', down: true });
  // The ones that were not changed stay the same.
  assert.deepEqual(ctl.handle(hid('ACT07', 1)), { type: 'approve' });
});

test("The knob changes the active agent's effort", () => {
  const ctl = createControls();
  assert.deepEqual(ctl.handle(hid('ENC_CW', 2)), { type: 'effort', step: 1 });
  assert.deepEqual(ctl.handle(hid('ENC_CC', 2)), { type: 'effort', step: -1 });
  // The firmware does not always send act 2 on turns: they are accepted all the same.
  assert.deepEqual(ctl.handle(hid('ENC_CW', 1)), { type: 'effort', step: 1 });
});

test('Pressing the knob sends the message, like Enter', () => {
  const ctl = createControls();
  assert.deepEqual(ctl.handle(hid('ENC', 1)), { type: 'send' });
  assert.deepEqual(ctl.handle(hid('ENC_CLK', 1)), { type: 'send' });
  assert.equal(ctl.handle(hid('ENC', 0)), null);
});

test('The joystick navigates', () => {
  const ctl = createControls();
  const cases = [
    [0.75, 'prev'],
    [0.25, 'next'],
    [0.5, 'overview'],
    [0.0, 'changes'],
    [0.97, 'changes'],
  ];
  for (const [a, type] of cases) {
    assert.deepEqual(ctl.handle(rad(a, 1)), { type }, `angle ${a}`);
    assert.equal(ctl.handle(rad(0, 0)), null);
  }
});

test('The joystick fires once per push', () => {
  const ctl = createControls();
  assert.deepEqual(ctl.handle(rad(0.75, 1)), { type: 'prev' });
  assert.equal(ctl.handle(rad(0.75, 1)), null);
  assert.equal(ctl.handle(rad(0.25, 1)), null);
  assert.equal(ctl.handle(rad(0, 0)), null);
  assert.deepEqual(ctl.handle(rad(0.25, 1)), { type: 'next' });
});

test('A light push of the joystick does not count', () => {
  const ctl = createControls();
  assert.equal(ctl.handle(rad(0.25, 0.3)), null);
});

test('Messages that are not controls are ignored', () => {
  const ctl = createControls();
  assert.equal(ctl.handle({ id: 3, result: true }), null);
  assert.equal(ctl.handle({ method: 'v.oai.hid' }), null);
  assert.equal(ctl.handle({ method: 'v.oai.rad' }), null);
  assert.equal(ctl.handle(hid('TOUCH', 1)), null);
  assert.equal(ctl.handle(hid('AG09', 1)), null);
  assert.equal(ctl.handle(null), null);
});

test('reset forgets the pressed keys', () => {
  const ctl = createControls();
  ctl.handle(hid('AG00', 1, 0));
  ctl.handle(rad(0.25, 1));
  ctl.reset();
  assert.equal(ctl.handle(hid('AG00', 0, 0)), null);
  assert.deepEqual(ctl.handle(rad(0.25, 1)), { type: 'next' });
});
