// The AI Micro inside Puente: a light per project and controls for the agents.
//
// It never touches Puente directly: everything goes through "surface", which index.mjs
// builds from the same functions the interface uses. That way it is tested with no
// keyboard and no server.
//
// Rules that are not up for discussion:
// - Approve and deny only act on the agent the Puente window is showing, visible,
//   with a single pending permission that is not a question.
// - Never "always allow".
// - Only the commands in protocol.mjs#ALLOWED_METHODS go out to the keyboard.
import { encodeRequest, frame, Decoder } from './protocol.mjs';
import { slotStates, changedSlots, thstatusParams } from './lights.mjs';
import { createControls } from './controls.mjs';
import { t, tk } from '../i18n.mjs';

const OPEN_ORDER = ['waiting', 'blocked', 'done', 'working', 'idle'];
/** Codex's levels, the same ones the interface offers (web/src/format.ts). */
const CODEX_EFFORTS = ['low', 'medium', 'high', 'xhigh'];
const EFFORT_NAME = { minimal: tk('minimal'), low: tk('low'), medium: tk('medium'), high: tk('high'), xhigh: tk('extra high'), max: tk('max') };
const NOT_BY_KEY = new Set(['AskUserQuestion']);

function openRank(status) {
  const s = status === 'thinking' ? 'working' : status;
  const i = OPEN_ORDER.indexOf(s);
  return i < 0 ? OPEN_ORDER.length : i;
}

export function createMicro({ surface, helper, config, log = console.log }) {
  const controls = createControls({ longPressMs: config.longPressMs, keys: config.keys });
  let decoder = new Decoder();
  let transport = null;
  let painted = null;
  let nextId = 1;
  let lastOpened = null;

  // ---- to the keyboard -----------------------------------------------------

  function request(method, params) {
    if (!transport) return;
    for (const r of frame(encodeRequest(method, params, nextId++), transport)) helper.send(r);
  }

  function refresh() {
    if (!transport) return;
    const states = slotStates(config.slots, surface.agents());
    const changed = changedSlots(painted, states);
    painted = states;
    if (changed.length) request('v.oai.thstatus', thstatusParams(states, changed, config.effectStyle));
  }

  // ---- which agent is "active" -------------------------------------------------

  const liveAgents = () => surface.agents().filter((a) => !a.archived);
  const agentById = (id) => (id ? liveAgents().find((a) => a.id === id) || null : null);

  function activeAgent() {
    return agentById(surface.viewing()?.agentId) || agentById(lastOpened);
  }

  function show(agentId) {
    lastOpened = agentId;
    surface.select(agentId);
  }

  // ---- actions ---------------------------------------------------------------

  function openSlot(slot) {
    const projectId = config.slots[slot];
    if (!projectId) return;
    const best = liveAgents()
      .filter((a) => a.projectId === projectId)
      .sort((a, b) => openRank(a.status) - openRank(b.status) || (b.updatedAt || 0) - (a.updatedAt || 0))[0];
    if (best) show(best.id);
    else surface.board(projectId);
    surface.front();
  }

  async function newAgent(projectId, worktree) {
    if (!projectId) return;
    const id = await surface.createAgent(projectId, { worktree });
    if (!id) return;
    show(id);
    surface.front();
  }

  function step(dir) {
    const current = activeAgent();
    if (!current) return;
    const siblings = liveAgents()
      .filter((a) => a.projectId === current.projectId)
      .sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
    const i = siblings.findIndex((a) => a.id === current.id);
    show(siblings[(i + dir + siblings.length) % siblings.length].id);
  }

  /** The only permission the window is showing now, or null. */
  function visibleRequest() {
    const view = surface.viewing();
    if (!view?.visible || !view.agentId) return null;
    const agent = agentById(view.agentId);
    const pending = agent?.pending || [];
    if (pending.length !== 1 || NOT_BY_KEY.has(pending[0].toolName)) return null;
    return { agentId: agent.id, requestId: pending[0].id };
  }

  function decide(decision) {
    const req = visibleRequest();
    if (req) surface.permission(req.agentId, req.requestId, decision);
  }

  /** The effort levels the interface offers for this agent. */
  function effortLevels(agent) {
    if (agent.engine === 'codex') return CODEX_EFFORTS;
    if (agent.engine === 'antigravity') return [];
    const models = surface.models() || [];
    // Same as the interface: a model that is not in the list is shown as the first one.
    return (models.find((m) => m.value === agent.model) ?? models[0])?.efforts || [];
  }

  function effort(stepBy) {
    const agent = activeAgent();
    if (!agent) return surface.notify(t('Open an agent to change its effort'));
    const levels = effortLevels(agent);
    if (!levels.length) return surface.notify(t('This model has no effort levels'));
    const at = levels.indexOf(agent.effort);
    const from = at >= 0 ? at : Math.floor((levels.length - 1) / 2);
    const to = Math.max(0, Math.min(levels.length - 1, from + stepBy));
    const name = EFFORT_NAME[levels[to]] ? t(EFFORT_NAME[levels[to]]) : levels[to];
    if (to === at) return surface.notify(to === 0 ? t('Effort: {name} (the lowest)', { name }) : t('Effort: {name} (the highest)', { name }));
    surface.setEffort(agent.id, levels[to]);
    surface.notify(t('Effort: {name}', { name }));
  }

  const actions = {
    open: (a) => openSlot(a.slot),
    new: (a) => newAgent(config.slots[a.slot], false),
    agent: () => newAgent(activeAgent()?.projectId, false),
    worktree: () => newAgent(activeAgent()?.projectId, true),
    // Holds the fn key (the globe key) while the microphone key is down: it dictates with whatever you have set up on it.
    // First it puts the cursor in the agent's message, so what is dictated lands there.
    dictate: (a) => {
      if (a.down) surface.compose();
      helper.key?.('fn', a.down);
    },
    send: () => surface.send(),
    prev: () => step(-1),
    next: () => step(1),
    overview: () => surface.overview(),
    changes: () => {
      const a = activeAgent();
      if (a) surface.changes(a.id);
    },
    effort: (a) => effort(a.step),
    approve: () => decide('allow'),
    reject: () => decide('deny'),
    interrupt: () => {
      const a = activeAgent();
      if (a?.running) surface.interrupt(a.id);
    },
    compact: () => {
      const a = activeAgent();
      if (a) surface.compact(a.id);
    },
    compose: () => surface.compose(),
    front: () => surface.front(),
  };

  // ---- from the keyboard ---------------------------------------------------

  async function onMessage(msg) {
    if (msg.error) log(`[micro] the keyboard answered with an error: ${msg.error.message || JSON.stringify(msg.error)}`);
    const action = controls.handle(msg);
    const k = msg.method === 'v.oai.hid' ? msg.params?.k : null;
    // A key that does nothing is logged by name, so it can be assigned in micro.json.
    if (!action && k && msg.params.act === 1 && !/^AG0\d$/.test(k)) log(`[micro] key ${k} has no function`);
    if (!action) return;
    try {
      await actions[action.type](action);
    } catch (err) {
      log(`[micro] ${action.type} failed: ${err.message}`);
    }
  }

  helper.on('connected', (via) => {
    transport = via;
    decoder = new Decoder();
    controls.reset();
    painted = null;
    log(`[micro] keyboard connected over ${via === 'ble' ? 'Bluetooth' : 'USB'}`);
    refresh();
  });
  helper.on('disconnected', () => {
    if (transport) log('[micro] keyboard disconnected');
    transport = null;
  });
  helper.on('error', (m) => log(`[micro] ${m}`));
  helper.on('report', async (report) => {
    for (const msg of decoder.feed(report)) await onMessage(msg);
  });

  return {
    refresh,
    stop: () => helper.stop(),
  };
}
