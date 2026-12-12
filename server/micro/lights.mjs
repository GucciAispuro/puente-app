// The colour of each project key, from what its agents are doing.

/** Most urgent first. "off" is not in the list: it is a key with no project or no agents. */
export const URGENCY = ['waiting', 'blocked', 'working', 'done', 'idle'];

const EFFECT_NUMBER = { off: 0, solid: 1, breath: 4 };

/** Colours from the Codex Micro's factory palette. */
export const LOOKS = {
  waiting: { c: 0xff6d00, b: 1, e: 'breath', s: 0.6 },
  blocked: { c: 0xff0033, b: 1, e: 'solid', s: 0 },
  working: { c: 0x304ffe, b: 1, e: 'breath', s: 0.3 },
  done: { c: 0x00ff4c, b: 1, e: 'solid', s: 0 },
  idle: { c: 0xffffff, b: 0.15, e: 'solid', s: 0 },
  off: { c: 0x000000, b: 0, e: 'off', s: 0 },
};

/** An agent's status, in the 5 words the lights understand. */
function lightOf(status) {
  if (status === 'thinking' || status === 'working') return 'working';
  return URGENCY.includes(status) ? status : 'idle';
}

/** The most urgent state among a project's live agents. */
export function projectState(agents, projectId) {
  if (!projectId) return 'off';
  let best = null;
  for (const a of agents) {
    if (a.projectId !== projectId || a.archived) continue;
    const s = lightOf(a.status);
    if (best === null || URGENCY.indexOf(s) < URGENCY.indexOf(best)) best = s;
  }
  return best ?? 'off';
}

/** One state per key, always six. */
export function slotStates(slots, agents) {
  return Array.from({ length: 6 }, (_, i) => projectState(agents, slots[i] ?? null));
}

/** The keys whose state changed. With no earlier state, all of them. */
export function changedSlots(before, after) {
  return after.map((s, i) => (!before || before[i] !== s ? i : -1)).filter((i) => i >= 0);
}

/** The v.oai.thstatus params for those keys. */
export function thstatusParams(states, indices, style = 'names') {
  return indices.map((id) => {
    const l = LOOKS[states[id]];
    return { id, c: l.c, b: l.b, e: style === 'numbers' ? EFFECT_NUMBER[l.e] : l.e, s: l.s };
  });
}
