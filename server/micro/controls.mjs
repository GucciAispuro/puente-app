// Turns the keyboard's events into Puente actions. It knows nothing about Puente:
// it only says what was asked for. micro/index.mjs does it.

/** What each action key does unless micro.json says otherwise. */
export const DEFAULT_KEYS = {
  ACT06: 'interrupt',
  ACT07: 'approve',
  ACT08: 'reject',
  ACT09: 'agent',
  ACT10: 'dictate',
  ACT11: 'compose',
  ACT12: 'front',
  ENC: 'send',
};

/** What an action key can be assigned in micro.json. */
export const KEY_ACTIONS = ['interrupt', 'approve', 'reject', 'agent', 'worktree', 'compact', 'compose', 'send', 'front', 'dictate', 'overview', 'changes', 'none'];

// This clone's joystick is digital: angle 0 is right, 0.25 down, 0.5 left, 0.75 up.
const DIRECTIONS = ['changes', 'next', 'overview', 'prev'];
const PUSHED = 0.5;

export function createControls({ longPressMs = 600, now = () => Date.now(), keys = {} } = {}) {
  const actionKeys = { ...DEFAULT_KEYS, ...keys };
  const downAt = new Map();
  let stickHeld = false;

  function agentKey(k, act, ag) {
    const slot = Number.isInteger(ag) ? ag : Number(k.slice(2));
    if (!(slot >= 0 && slot <= 5)) return null;
    if (act === 1) {
      downAt.set(slot, now());
      return null;
    }
    if (act !== 0 || !downAt.has(slot)) return null;
    const held = now() - downAt.get(slot);
    downAt.delete(slot);
    return { type: held >= longPressMs ? 'new' : 'open', slot };
  }

  function stick({ a, d }) {
    if (!(d >= PUSHED)) {
      stickHeld = false;
      return null;
    }
    if (stickHeld) return null;
    stickHeld = true;
    const quadrant = Math.round((((Number(a) || 0) % 1) + 1) * 4) % 4;
    return { type: DIRECTIONS[quadrant] };
  }

  function handle(msg) {
    if (!msg || typeof msg !== 'object') return null;
    const p = msg.params;
    if (!p || typeof p !== 'object') return null;
    if (msg.method === 'v.oai.rad') return stick(p);
    if (msg.method !== 'v.oai.hid' || typeof p.k !== 'string') return null;
    const { k, act } = p;
    if (/^AG0\d$/.test(k)) return agentKey(k, act, p.ag);
    if (k === 'ENC_CW') return { type: 'effort', step: 1 };
    if (k === 'ENC_CC') return { type: 'effort', step: -1 };
    // Pressing the knob arrives as ENC or ENC_CLK depending on the firmware.
    const action = actionKeys[k === 'ENC_CLK' ? 'ENC' : k];
    // Dictation is held: down with the key and up when it is released, like the fn key.
    if (action === 'dictate' && (act === 1 || act === 0)) return { type: 'dictate', down: act === 1 };
    if (act !== 1) return null;
    return action && action !== 'none' ? { type: action } : null;
  }

  function reset() {
    downAt.clear();
    stickHeld = false;
  }

  return { handle, reset };
}
