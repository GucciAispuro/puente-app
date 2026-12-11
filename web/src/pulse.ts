// How much an agent is writing right now, as a level from 0 to 1. Every piece
// of text that arrives raises it and it falls back on its own, so whatever
// draws it can ask on every frame without the app rendering again.
type Meter = { energy: number; at: number };

const meters = new Map<string, Meter>();
/** Milliseconds for the level to fall by half once the text stops. */
const HALF_LIFE = 420;
/** Characters in one burst that fill the level. */
const FULL = 90;

const now = () => performance.now();
const settled = (m: Meter, t: number) => m.energy * 0.5 ** ((t - m.at) / HALF_LIFE);

export function beat(agentId: string, chars: number) {
  const t = now();
  const m = meters.get(agentId);
  meters.set(agentId, { energy: Math.min(1, (m ? settled(m, t) : 0) + chars / FULL), at: t });
}

export function levelOf(agentId: string) {
  const m = meters.get(agentId);
  return m ? settled(m, now()) : 0;
}
