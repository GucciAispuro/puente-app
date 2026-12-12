// Scenarios from docs/micro.feature: live lights, controls wired to Puente and "Safety".
import './fixtures/english.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMicro } from '../../server/micro/index.mjs';
import { Decoder, frame } from '../../server/micro/protocol.mjs';

const hidMsg = (k, act, ag) => ({ method: 'v.oai.hid', params: { k, act, ...(ag !== undefined ? { ag } : {}) } });
const radMsg = (a, d) => ({ method: 'v.oai.rad', params: { a, d } });

function fakeHelper() {
  const handlers = {};
  const sent = [];
  return {
    sent,
    stopped: false,
    on(ev, fn) {
      handlers[ev] = fn;
    },
    keys: [],
    send(report) {
      sent.push(Buffer.from(report));
    },
    key(name, down) {
      this.keys.push([name, down]);
    },
    stop() {
      this.stopped = true;
    },
    emit(ev, arg) {
      return handlers[ev]?.(arg);
    },
    // What the keyboard sends, already built into reports the way the firmware would.
    async press(msg) {
      for (const r of frame(Buffer.from(JSON.stringify(msg) + '\n'), 'usb')) await handlers.report?.(Buffer.concat([Buffer.from([6]), r]));
    },
    messages() {
      const d = new Decoder();
      return sent.flatMap((r) => d.feed(r));
    },
  };
}

function fakeSurface(over = {}) {
  const calls = [];
  const rec = (name) => (...args) => {
    calls.push([name, ...args]);
  };
  const s = {
    calls,
    agentsList: [],
    projectsList: [
      { id: 'p1', name: 'Website' },
      { id: 'p2', name: 'Shop' },
    ],
    modelsList: [
      { value: 'opus', efforts: ['low', 'medium', 'high', 'xhigh'] },
      { value: 'haiku', efforts: [] },
    ],
    view: null,
    agents: () => s.agentsList,
    projects: () => s.projectsList,
    models: () => s.modelsList,
    viewing: () => s.view,
    select: rec('select'),
    board: rec('board'),
    overview: rec('overview'),
    changes: rec('changes'),
    compose: rec('compose'),
    send: rec('send'),
    front: rec('front'),
    permission: rec('permission'),
    interrupt: rec('interrupt'),
    compact: rec('compact'),
    setEffort: rec('setEffort'),
    notify: rec('notify'),
    async createAgent(projectId, opts) {
      calls.push(['createAgent', projectId, opts]);
      return 'created';
    },
    ...over,
  };
  return s;
}

const config = { enabled: true, slots: ['p1', 'p2', null, null, null, null], longPressMs: 600, effectStyle: 'names' };

function setup(over = {}, cfg = {}) {
  const surface = fakeSurface(over);
  const helper = fakeHelper();
  const logs = [];
  const micro = createMicro({ surface, helper, config: { ...config, ...cfg }, log: (m) => logs.push(m) });
  return { surface, helper, micro, logs };
}

const lightMsgs = (helper) => helper.messages().filter((m) => m.method === 'v.oai.thstatus');

test('On connect the 6 keys are painted', () => {
  const { surface, helper } = setup();
  surface.agentsList = [{ id: 'a1', projectId: 'p1', status: 'waiting', createdAt: 1 }];
  helper.emit('connected', 'usb');
  const [m] = lightMsgs(helper);
  assert.equal(m.params.length, 6);
  assert.equal(m.params[0].e, 'breath');
  assert.equal(m.params[1].e, 'off');
  assert.equal(typeof m.id, 'number');
});

test('Only the keys that changed are repainted (live)', () => {
  const { surface, helper, micro } = setup();
  surface.agentsList = [{ id: 'a1', projectId: 'p1', status: 'working', createdAt: 1 }];
  helper.emit('connected', 'usb');
  helper.sent.length = 0;
  micro.refresh();
  assert.equal(helper.sent.length, 0, 'with no changes nothing is sent');
  surface.agentsList = [{ id: 'a1', projectId: 'p1', status: 'done', createdAt: 1 }];
  micro.refresh();
  const [m] = lightMsgs(helper);
  assert.deepEqual(m.params.map((p) => p.id), [0]);
  assert.equal(m.params[0].c, 0x00ff4c);
});

test('With no keyboard connected nothing is sent', () => {
  const { helper, micro } = setup();
  micro.refresh();
  assert.equal(helper.sent.length, 0);
});

test('On reconnect all of them are repainted (live)', () => {
  const { helper } = setup();
  helper.emit('connected', 'ble');
  helper.emit('disconnected');
  helper.sent.length = 0;
  helper.emit('connected', 'ble');
  assert.equal(helper.sent[0].length, 64, 'over Bluetooth the report carries ID 6');
  assert.equal(lightMsgs(helper)[0].params.length, 6);
});

test('A short press opens the project on its most urgent agent and brings Puente to the front', async () => {
  const { surface, helper } = setup();
  surface.agentsList = [
    { id: 'a1', projectId: 'p2', status: 'working', createdAt: 1, updatedAt: 5 },
    { id: 'a2', projectId: 'p2', status: 'waiting', createdAt: 2, updatedAt: 1 },
    { id: 'a3', projectId: 'p2', status: 'done', createdAt: 3, updatedAt: 9 },
  ];
  helper.emit('connected', 'usb');
  await helper.press(hidMsg('AG01', 1, 1));
  await helper.press(hidMsg('AG01', 0, 1));
  assert.deepEqual(surface.calls, [['select', 'a2'], ['front']]);
});

test('Among equally urgent agents the most recent one wins', async () => {
  const { surface, helper } = setup();
  surface.agentsList = [
    { id: 'older', projectId: 'p1', status: 'idle', createdAt: 1, updatedAt: 1 },
    { id: 'newer', projectId: 'p1', status: 'idle', createdAt: 2, updatedAt: 9 },
  ];
  await helper.press(hidMsg('AG00', 1, 0));
  await helper.press(hidMsg('AG00', 0, 0));
  assert.deepEqual(surface.calls[0], ['select', 'newer']);
});

test('A project with no agents opens its board', async () => {
  const { surface, helper } = setup();
  await helper.press(hidMsg('AG00', 1, 0));
  await helper.press(hidMsg('AG00', 0, 0));
  assert.deepEqual(surface.calls, [['board', 'p1'], ['front']]);
});

test('A key with no project does nothing', async () => {
  const { surface, helper } = setup();
  await helper.press(hidMsg('AG04', 1, 4));
  await helper.press(hidMsg('AG04', 0, 4));
  assert.deepEqual(surface.calls, []);
});

test('A long press creates an agent in the project and opens it', async () => {
  const { surface, helper } = setup();
  const t0 = Date.now();
  const realNow = Date.now;
  Date.now = () => t0;
  try {
    await helper.press(hidMsg('AG01', 1, 1));
    Date.now = () => t0 + 700;
    await helper.press(hidMsg('AG01', 0, 1));
  } finally {
    Date.now = realNow;
  }
  assert.deepEqual(surface.calls, [['createAgent', 'p2', { worktree: false }], ['select', 'created'], ['front']]);
});

const pendingAgent = (pending) => ({ id: 'a1', projectId: 'p1', status: 'waiting', createdAt: 1, pending });

test('Approve only what is on screen', async () => {
  const { surface, helper } = setup();
  surface.agentsList = [pendingAgent([{ id: 'r1', toolName: 'Bash' }])];
  surface.view = { agentId: 'a1', visible: true };
  await helper.press(hidMsg('ACT07', 1));
  assert.deepEqual(surface.calls, [['permission', 'a1', 'r1', 'allow']]);
});

test('Deny what is on screen', async () => {
  const { surface, helper } = setup();
  surface.agentsList = [pendingAgent([{ id: 'r1', toolName: 'Edit' }])];
  surface.view = { agentId: 'a1', visible: true };
  await helper.press(hidMsg('ACT08', 1));
  assert.deepEqual(surface.calls, [['permission', 'a1', 'r1', 'deny']]);
});

test('With no visible permission nothing is approved', async () => {
  const cases = [
    [null, [{ id: 'r1', toolName: 'Bash' }]],
    [{ agentId: 'a1', visible: false }, [{ id: 'r1', toolName: 'Bash' }]],
    [{ agentId: 'a1', visible: true }, []],
    [{ agentId: 'a1', visible: true }, undefined],
    [{ agentId: 'a1', visible: true }, [{ id: 'r1', toolName: 'Bash' }, { id: 'r2', toolName: 'Edit' }]],
    [{ agentId: 'other', visible: true }, [{ id: 'r1', toolName: 'Bash' }]],
  ];
  for (const [view, pending] of cases) {
    const { surface, helper } = setup();
    surface.agentsList = [pendingAgent(pending)];
    surface.view = view;
    await helper.press(hidMsg('ACT07', 1));
    await helper.press(hidMsg('ACT08', 1));
    assert.deepEqual(surface.calls, [], JSON.stringify(view));
  }
});

test('Questions are not answered with a key', async () => {
  const { surface, helper } = setup();
  surface.agentsList = [pendingAgent([{ id: 'r1', toolName: 'AskUserQuestion' }])];
  surface.view = { agentId: 'a1', visible: true };
  await helper.press(hidMsg('ACT07', 1));
  await helper.press(hidMsg('ACT08', 1));
  assert.deepEqual(surface.calls, []);
});

test("The joystick moves between the active project's agents, in order and wrapping around", async () => {
  const { surface, helper } = setup();
  surface.agentsList = [
    { id: 'b', projectId: 'p1', status: 'idle', createdAt: 2 },
    { id: 'a', projectId: 'p1', status: 'idle', createdAt: 1 },
    { id: 'x', projectId: 'p2', status: 'idle', createdAt: 0 },
    { id: 'z', projectId: 'p1', status: 'idle', createdAt: 3, archived: true },
  ];
  surface.view = { agentId: 'a', visible: true };
  await helper.press(radMsg(0.25, 1));
  await helper.press(radMsg(0, 0));
  assert.deepEqual(surface.calls.at(-1), ['select', 'b']);
  surface.view = { agentId: 'b', visible: true };
  await helper.press(radMsg(0.25, 1));
  await helper.press(radMsg(0, 0));
  assert.deepEqual(surface.calls.at(-1), ['select', 'a']);
  surface.view = { agentId: 'a', visible: true };
  await helper.press(radMsg(0.75, 1));
  await helper.press(radMsg(0, 0));
  assert.deepEqual(surface.calls.at(-1), ['select', 'b']);
});

test('With no active agent, joystick up or down does nothing', async () => {
  const { surface, helper } = setup();
  await helper.press(radMsg(0.25, 1));
  assert.deepEqual(surface.calls, []);
});

test('With no window, the active agent is the last one the micro opened', async () => {
  const { surface, helper } = setup();
  surface.agentsList = [
    { id: 'a', projectId: 'p1', status: 'waiting', createdAt: 1 },
    { id: 'b', projectId: 'p1', status: 'idle', createdAt: 2 },
  ];
  await helper.press(hidMsg('AG00', 1, 0));
  await helper.press(hidMsg('AG00', 0, 0));
  await helper.press(radMsg(0.25, 1));
  assert.deepEqual(surface.calls.at(-1), ['select', 'b']);
});

test("Joystick left opens the inbox and right the active agent's changes", async () => {
  const { surface, helper } = setup();
  surface.agentsList = [{ id: 'a', projectId: 'p1', status: 'idle', createdAt: 1 }];
  surface.view = { agentId: 'a', visible: true };
  await helper.press(radMsg(0.5, 1));
  await helper.press(radMsg(0, 0));
  await helper.press(radMsg(0, 1));
  assert.deepEqual(surface.calls, [['overview'], ['changes', 'a']]);
});

test('Changes with no active agent does nothing', async () => {
  const { surface, helper } = setup();
  await helper.press(radMsg(0, 1));
  assert.deepEqual(surface.calls, []);
});

test('The knob raises and lowers the effort without overshooting, and says so on screen', async () => {
  const { surface, helper } = setup();
  const agent = { id: 'a', projectId: 'p1', status: 'idle', createdAt: 1, model: 'opus', effort: 'high' };
  surface.agentsList = [agent];
  surface.view = { agentId: 'a', visible: true };
  await helper.press(hidMsg('ENC_CW', 2));
  assert.deepEqual(surface.calls, [['setEffort', 'a', 'xhigh'], ['notify', 'Effort: extra high']]);
  agent.effort = 'xhigh';
  surface.calls.length = 0;
  await helper.press(hidMsg('ENC_CW', 2));
  assert.deepEqual(surface.calls, [['notify', 'Effort: extra high (the highest)']], 'already at the highest');
  agent.effort = 'low';
  surface.calls.length = 0;
  await helper.press(hidMsg('ENC_CC', 2));
  assert.deepEqual(surface.calls, [['notify', 'Effort: low (the lowest)']], 'already at the lowest');
  agent.effort = null;
  surface.calls.length = 0;
  await helper.press(hidMsg('ENC_CW', 2));
  assert.deepEqual(surface.calls[0], ['setEffort', 'a', 'high'], 'with no effort it starts from the middle one');
});

test('With the default model, the knob uses the first model, like the interface', async () => {
  const { surface, helper } = setup();
  surface.agentsList = [{ id: 'a', projectId: 'p1', status: 'idle', createdAt: 1, model: 'default', effort: 'low' }];
  surface.view = { agentId: 'a', visible: true };
  await helper.press(hidMsg('ENC_CW', 2));
  assert.deepEqual(surface.calls[0], ['setEffort', 'a', 'medium']);
});

test("A Codex agent uses Codex's levels", async () => {
  const { surface, helper } = setup();
  surface.agentsList = [{ id: 'a', projectId: 'p1', status: 'idle', createdAt: 1, engine: 'codex', model: 'gpt-5', effort: 'high' }];
  surface.view = { agentId: 'a', visible: true };
  await helper.press(hidMsg('ENC_CW', 2));
  assert.deepEqual(surface.calls[0], ['setEffort', 'a', 'xhigh']);
});

test('With no agent or a model without levels, the knob only says so', async () => {
  const { surface, helper } = setup();
  surface.agentsList = [{ id: 'a', projectId: 'p1', status: 'idle', createdAt: 1, model: 'haiku', effort: null }];
  await helper.press(hidMsg('ENC_CW', 2));
  surface.view = { agentId: 'a', visible: true };
  await helper.press(hidMsg('ENC_CW', 2));
  surface.agentsList = [{ id: 'a', projectId: 'p1', status: 'idle', createdAt: 1, engine: 'antigravity', model: 'default' }];
  await helper.press(hidMsg('ENC_CW', 2));
  surface.agentsList = [{ id: 'a', projectId: 'p1', status: 'idle', createdAt: 1, model: 'default' }];
  surface.modelsList = null;
  await helper.press(hidMsg('ENC_CW', 2));
  assert.deepEqual(surface.calls, [
    ['notify', 'Open an agent to change its effort'],
    ['notify', 'This model has no effort levels'],
    ['notify', 'This model has no effort levels'],
    ['notify', 'This model has no effort levels'],
  ]);
});

test('Interrupt only an agent that is running', async () => {
  const { surface, helper } = setup();
  const agent = { id: 'a', projectId: 'p1', status: 'idle', createdAt: 1, running: false };
  surface.agentsList = [agent];
  surface.view = { agentId: 'a', visible: true };
  await helper.press(hidMsg('ACT06', 1));
  assert.deepEqual(surface.calls, []);
  agent.running = true;
  await helper.press(hidMsg('ACT06', 1));
  assert.deepEqual(surface.calls, [['interrupt', 'a']]);
});

test('Compose and bring to the front', async () => {
  const { surface, helper } = setup();
  await helper.press(hidMsg('ACT11', 1));
  await helper.press(hidMsg('ACT12', 1));
  assert.deepEqual(surface.calls, [['compose'], ['front']]);
});

test('Compact the active agent when a key is assigned to it', async () => {
  const { surface, helper } = setup({}, { keys: { ACT06: 'compact' } });
  await helper.press(hidMsg('ACT06', 1));
  assert.deepEqual(surface.calls, [], 'with no active agent it does nothing');
  surface.agentsList = [{ id: 'a', projectId: 'p1', status: 'idle', createdAt: 1 }];
  surface.view = { agentId: 'a', visible: true };
  await helper.press(hidMsg('ACT06', 1));
  assert.deepEqual(surface.calls, [['compact', 'a']]);
});

test('The microphone key puts the cursor in the message and holds the fn key', async () => {
  const { surface, helper } = setup();
  helper.emit('connected', 'usb');
  await helper.press(hidMsg('ACT10', 1));
  await helper.press(hidMsg('ACT10', 0));
  assert.deepEqual(helper.keys, [['fn', true], ['fn', false]]);
  assert.deepEqual(surface.calls, [['compose']], 'only on the way down');
});

test("Pressing the knob sends the agent's message", async () => {
  const { surface, helper } = setup();
  await helper.press(hidMsg('ENC', 1));
  assert.deepEqual(surface.calls, [['send']]);
});

test('A key with no function is logged so its name is known', async () => {
  const { surface, helper, logs } = setup({}, { keys: { ACT06: 'none' } });
  await helper.press(hidMsg('ACT06', 1));
  await helper.press(hidMsg('TOUCH', 1));
  await helper.press(hidMsg('AG00', 1, 0));
  assert.deepEqual(surface.calls, []);
  assert.match(logs.join('\n'), /ACT06/);
  assert.match(logs.join('\n'), /TOUCH/);
  assert.doesNotMatch(logs.join('\n'), /AG00/);
});


test('The two arrows open another agent in the active project', async () => {
  const { surface, helper } = setup();
  surface.agentsList = [{ id: 'a', projectId: 'p2', status: 'idle', createdAt: 1 }];
  surface.view = { agentId: 'a', visible: true };
  await helper.press(hidMsg('ACT09', 1));
  assert.deepEqual(surface.calls, [['createAgent', 'p2', { worktree: false }], ['select', 'created'], ['front']]);
});

test('A key assigned to worktree creates the agent on its own branch', async () => {
  const { surface, helper } = setup({}, { keys: { ACT09: 'worktree' } });
  surface.agentsList = [{ id: 'a', projectId: 'p2', status: 'idle', createdAt: 1 }];
  surface.view = { agentId: 'a', visible: true };
  await helper.press(hidMsg('ACT09', 1));
  assert.deepEqual(surface.calls[0], ['createAgent', 'p2', { worktree: true }]);
});

test('New agent with no active agent does nothing', async () => {
  const { surface, helper } = setup();
  await helper.press(hidMsg('ACT09', 1));
  assert.deepEqual(surface.calls, []);
});

test('If creating the agent fails, nothing is selected', async () => {
  const { surface, helper } = setup({
    async createAgent() {
      return null;
    },
  });
  surface.agentsList = [{ id: 'a', projectId: 'p2', status: 'idle', createdAt: 1 }];
  surface.view = { agentId: 'a', visible: true };
  await helper.press(hidMsg('ACT09', 1));
  assert.deepEqual(surface.calls, []);
});

test('An error from Puente while acting is logged and does not bring the micro down', async () => {
  const { surface, helper, logs } = setup({
    front() {
      throw new Error('no window');
    },
  });
  await helper.press(hidMsg('ACT12', 1));
  assert.match(logs.join('\n'), /front failed: no window/);
  surface.view = null;
  await helper.press(hidMsg('ACT11', 1));
  assert.deepEqual(surface.calls, [['compose']]);
});

test("The keyboard's replies and the helper's notices are logged", async () => {
  const { helper, logs } = setup();
  await helper.press({ id: 1, error: { code: -32601, message: 'Method not found' } });
  helper.emit('error', 'no Input Monitoring permission');
  assert.match(logs.join('\n'), /Method not found/);
  assert.match(logs.join('\n'), /Input Monitoring/);
});

test('Effects go out as numbers if configured that way', () => {
  const surface = fakeSurface();
  const helper = fakeHelper();
  createMicro({ surface, helper, config: { ...config, effectStyle: 'numbers' }, log: () => {} });
  helper.emit('connected', 'usb');
  assert.equal(lightMsgs(helper)[0].params[0].e, 0);
});

test('stop releases the keyboard', () => {
  const { helper, micro } = setup();
  micro.stop();
  assert.equal(helper.stopped, true);
});
