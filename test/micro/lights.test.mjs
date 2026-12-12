// Scenarios from docs/micro.feature, feature "A light per project".
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { projectState, slotStates, changedSlots, thstatusParams, LOOKS, URGENCY } from '../../server/micro/lights.mjs';

const ag = (projectId, status, extra = {}) => ({ id: `${projectId}-${status}-${Math.random()}`, projectId, status, ...extra });

test('An agent waiting for permission wins over the others', () => {
  const agents = [ag('p1', 'working'), ag('p1', 'waiting'), ag('p1', 'done')];
  assert.equal(projectState(agents, 'p1'), 'waiting');
  const [light] = thstatusParams(['waiting'], [0]);
  assert.equal(light.c, 0xff6d00);
  assert.equal(light.e, 'breath');
});

test('Order of urgency', () => {
  assert.deepEqual(URGENCY, ['waiting', 'blocked', 'working', 'done', 'idle']);
  assert.equal(projectState([ag('p', 'blocked'), ag('p', 'working')], 'p'), 'blocked');
  assert.equal(projectState([ag('p', 'done'), ag('p', 'working')], 'p'), 'working');
  assert.equal(projectState([ag('p', 'idle'), ag('p', 'done')], 'p'), 'done');
  assert.equal(projectState([ag('p', 'idle')], 'p'), 'idle');
});

test('"Thinking" counts as working', () => {
  assert.equal(projectState([ag('p', 'thinking')], 'p'), 'working');
});

test('An unknown status counts as idle', () => {
  assert.equal(projectState([ag('p', 'odd')], 'p'), 'idle');
});

test('A project with no agents or a key with no project', () => {
  assert.equal(projectState([ag('other', 'waiting')], 'p'), 'off');
  assert.equal(projectState([ag('p', 'waiting', { archived: true })], 'p'), 'off');
  assert.equal(projectState([ag('p', 'waiting')], null), 'off');
  const [light] = thstatusParams(['off'], [0]);
  assert.equal(light.e, 'off');
  assert.equal(light.b, 0);
});

test('slotStates gives one state for each of the 6 keys', () => {
  const slots = ['a', null, 'c'];
  const states = slotStates(slots, [ag('a', 'working'), ag('c', 'done')]);
  assert.deepEqual(states, ['working', 'off', 'done', 'off', 'off', 'off']);
});

test('Only the keys that changed are repainted', () => {
  const before = ['idle', 'idle', 'working', 'off', 'off', 'off'];
  const after = ['idle', 'idle', 'waiting', 'off', 'off', 'off'];
  const changed = changedSlots(before, after);
  assert.deepEqual(changed, [2]);
  const params = thstatusParams(after, changed);
  assert.equal(params.length, 1);
  assert.equal(params[0].id, 2);
});

test('On reconnect all of them are repainted', () => {
  const states = ['idle', 'idle', 'idle', 'off', 'off', 'off'];
  assert.deepEqual(changedSlots(null, states), [0, 1, 2, 3, 4, 5]);
  assert.equal(thstatusParams(states, changedSlots(null, states)).length, 6);
});

test('Every state has its colour', () => {
  assert.deepEqual(Object.keys(LOOKS).sort(), ['blocked', 'done', 'idle', 'off', 'waiting', 'working']);
  assert.equal(LOOKS.blocked.c, 0xff0033);
  assert.equal(LOOKS.working.c, 0x304ffe);
  assert.equal(LOOKS.done.c, 0x00ff4c);
});

test('Effects can go as numbers if the firmware asks for them', () => {
  const [w] = thstatusParams(['waiting'], [0], 'numbers');
  const [b] = thstatusParams(['blocked'], [0], 'numbers');
  const [o] = thstatusParams(['off'], [0], 'numbers');
  assert.equal(w.e, 4);
  assert.equal(b.e, 1);
  assert.equal(o.e, 0);
});

test('Every light carries id, colour, brightness, effect and speed', () => {
  const [l] = thstatusParams(['working'], [0]);
  assert.deepEqual(Object.keys(l).sort(), ['b', 'c', 'e', 'id', 's']);
});
