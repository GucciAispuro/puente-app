// How an agent looks: one of the plush bots of bot-avatars (libraries.dev),
// drawn by the browser. Everything about it is picked at random when the agent
// is created and then kept, so an agent is recognised by its face.

const TYPES = ['clover', 'flower', 'triangle', 'square', 'blob', 'ghost', 'circle', 'drop', 'star', 'droid', 'mech', 'alien', 'hexagon', 'cat', 'cloud', 'pill', 'pebble', 'puddle'];
const HATS = ['beret', 'beanie', 'party', 'crown'];
const GLASSES = ['round', 'square', 'shades'];
// What a hat, the headphones and the bow tie are made in when not the library's soft black.
const WEAR = ['#f4efe6', '#c8443c', '#27406b', '#2f6b4f', '#d9a441', '#d977a8', '#6b4fa3'];

const pick = (list) => list[Math.floor(Math.random() * list.length)];
const chance = (p) => Math.random() < p;
const between = (a, b) => Math.round((a + Math.random() * (b - a)) * 100) / 100;

/** A vivid color of any hue, as #rrggbb. */
function color() {
  const h = Math.random() * 360;
  const s = 0.62 + Math.random() * 0.28;
  const l = 0.56 + Math.random() * 0.14;
  const k = (n) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n) => Math.round(255 * (l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1))));
  return `#${[f(0), f(8), f(4)].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}

/**
 * A look of its own. `avoid` holds the bodies its neighbours already have,
 * so the agents of one project are told apart by shape while there are shapes
 * left.
 */
export function randomAvatar(avoid = []) {
  const free = TYPES.filter((t) => !avoid.includes(t));
  const fabric = chance(0.7);
  const hat = chance(0.45) ? pick(HATS) : 'none';
  const avatar = {
    type: pick(free.length ? free : TYPES),
    color: color(),
    face: chance(0.4) ? 'mouth' : 'eyes',
    shading: fabric ? 'fabric' : 'plastic',
    hat,
    glasses: chance(0.35) ? pick(GLASSES) : 'none',
    // Headphones sit where a hat does.
    headphones: hat === 'none' && chance(0.3),
    bowTie: chance(0.3),
    seed: between(0, 1),
  };
  if (fabric) Object.assign(avatar, { furLength: between(0.7, 1.7), furCurl: between(0.3, 1) });
  if (chance(0.5)) avatar.accessoryColor = pick(WEAR);
  return avatar;
}

/**
 * Agents without one of these bodies get a look, once: those from before the
 * avatars, and those created while Puente drew three characters of its own.
 * Returns whether any changed.
 */
export function upgradeAvatars(agents) {
  let changed = false;
  for (const a of agents) {
    if (TYPES.includes(a.avatar?.type)) continue;
    a.avatar = randomAvatar(agents.filter((b) => b.projectId === a.projectId && TYPES.includes(b.avatar?.type)).map((b) => b.avatar.type));
    changed = true;
  }
  return changed;
}
