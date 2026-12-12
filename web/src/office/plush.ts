// The agents as toys in the office: each one's plush from bot-avatars, given
// depth, a small body, and jointed limbs so it can sit, type, walk and
// raise a hand. What an agent is doing decides where it is and how it holds
// itself; what it does while nobody needs it comes from its own character.
import * as THREE from 'three';
import { ConvexHull } from 'three/examples/jsm/math/ConvexHull.js';
import { SVGLoader } from 'three/examples/jsm/loaders/SVGLoader.js';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { autoInk, botAvatarParts, botAvatarPresets, botAvatarShapes, botAvatarTypes, type BotAvatarType } from 'bot-avatars';
import { finishTexture } from './surfaces';
import { t } from '../i18n';
import type { Avatar, Status } from '../store';

export type Spot = { x: number; z: number };

/** A desk and what belongs to it: where its agent sits, how it gets out, and the parts that show its state. */
export type Station = {
  seat: Spot;
  /** Beside the chair, clear of the desk. */
  side: Spot;
  /** In the aisle in front of the desk: where it stands to ask for something. */
  stand: Spot;
  /** Places to hang around in the room, each with the thing it is next to. */
  lounges: { at: Spot; by: Spot }[];
  chair: THREE.Object3D;
  /** The chair rolls in the room's local space. */
  chairZ: number;
};

export type Inks = { warn: string; pos: string; neg: string; soft: string; paper: string; line: string };

// ---- the body ------------------------------------------------------------------

/** World units per unit of the 100×100 box the outlines are drawn in. */
const U = 0.0095;
const DEPTH = 19;
const BEVEL = 12;
/** Where the body's underside is, standing or seated: the chair is that high. */
export const HIP = 0.3;
const NECK = 0.405;

type Form = { geo: THREE.BufferGeometry; parts: THREE.BufferGeometry | null; top: number; mid: number; front: number; half: number };
const forms = new Map<BotAvatarType, Form>();

const shapesOf = (d: string) => new SVGLoader().parse(`<svg xmlns="http://www.w3.org/2000/svg"><path d="${d}"/></svg>`).paths.flatMap((p) => p.toShapes());

// Some SVGs describe nearly straight sides with dozens of curves. Keep the error below a fifth of a drawing unit.
function outline(path: THREE.Path) {
  const points = path.getPoints(18);
  const kept = [points[0]];
  function reduce(first: number, last: number) {
    const a = points[first], b = points[last];
    const dx = b.x - a.x, dy = b.y - a.y;
    const length = dx * dx + dy * dy;
    let error = 0.15 ** 2, split = 0;
    for (let i = first + 1; i < last; i++) {
      const x = points[i].x - a.x, y = points[i].y - a.y;
      const u = length ? THREE.MathUtils.clamp((x * dx + y * dy) / length, 0, 1) : 0;
      const d = (x - u * dx) ** 2 + (y - u * dy) ** 2;
      if (d > error) { error = d; split = i; }
    }
    if (split) { reduce(first, split); reduce(split, last); }
    else kept.push(b);
  }
  reduce(0, points.length - 1);
  return kept;
}

/** The outline as a cushion: extruded, its edge rounded inward so the silhouette stays the drawn one. */
function formOf(type: BotAvatarType): Form {
  const known = forms.get(type);
  if (known) return known;
  const shapes = shapesOf(botAvatarShapes[type]);
  const solid = (list: THREE.Shape[], depth: number, bevel: number) => {
    // Small ears need a narrower lip than the main cushion to keep their outline.
    const skins = list.map(shape => {
      const contour = outline(shape);
      const cushion = new THREE.Shape(contour);
      cushion.holes = shape.holes.map(hole => new THREE.Path(outline(hole)));
      const bounds = new THREE.Box2().setFromPoints(contour);
      const lip = Math.min(bevel, (bounds.max.x - bounds.min.x) * 0.25, (bounds.max.y - bounds.min.y) * 0.25);
      const raw = new THREE.ExtrudeGeometry(cushion, { depth, bevelEnabled: lip > 0, bevelThickness: bevel, bevelSize: lip, bevelOffset: -lip, bevelSegments: 7, curveSegments: 12 });
      raw.deleteAttribute('normal');
      raw.deleteAttribute('uv');
      return raw;
    });
    const joined = mergeGeometries(skins)!;
    for (const raw of skins) raw.dispose();
    const geo = mergeVertices(joined, 0.01);
    joined.dispose();
    geo.translate(-50, -50, -depth / 2);
    // The outlines are drawn with y running down.
    geo.rotateX(Math.PI);
    geo.scale(U, U, U);
    const xyz = geo.getAttribute('position');
    const uv = new Float32Array(xyz.count * 2);
    for (let i = 0; i < xyz.count; i++) {
      uv[i * 2] = (xyz.getX(i) + xyz.getZ(i) * 0.34) * 1.8;
      uv[i * 2 + 1] = (xyz.getY(i) - xyz.getZ(i) * 0.21) * 1.8;
    }
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    return geo;
  };
  // The cat's two drawn ears overlap its round head and can move behind it.
  const ears = type === 'cat' ? shapes.slice(1) : [];
  const geo = solid(ears.length ? shapes.slice(0, 1) : shapes, DEPTH, BEVEL);
  geo.computeBoundingBox();
  const box = geo.boundingBox!;
  const lift = -box.min.y;
  geo.translate(0, lift, 0);
  geo.computeVertexNormals();
  const partsPath = botAvatarParts[type];
  let parts: THREE.BufferGeometry | null = null;
  if (partsPath || ears.length) {
    parts = partsPath ? solid(shapesOf(partsPath), 5, 0) : solid(ears, DEPTH - 3, BEVEL - 3);
    parts.translate(0, lift, -0.02);
    parts.computeVertexNormals();
  }
  // The crown of the head, for a hat: the outline's highest point near the middle, not the tip of an ear.
  let crown = 100;
  for (const s of shapes) for (const p of s.getPoints(24)) if (Math.abs(p.x - 50) < 13 && p.y < crown) crown = p.y;
  const form = { geo, parts, top: (50 - crown) * U + lift, mid: lift, front: (DEPTH / 2 + BEVEL) * U, half: (box.max.x - box.min.x) / 2 };
  forms.set(type, form);
  return form;
}

const hash = (text: string) => {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
};

const typeOf = (avatar: Avatar): BotAvatarType =>
  botAvatarTypes.includes(avatar.type as BotAvatarType) ? (avatar.type as BotAvatarType) : botAvatarTypes[hash(`${avatar.shape ?? ''}${avatar.color}`) % botAvatarTypes.length];

const sphere = new THREE.SphereGeometry(1, 16, 12);
const linkShape = new THREE.CapsuleGeometry(1, 1, 3, 10);
const napTexture = finishTexture('felt');
const linkMaterial = new THREE.MeshStandardMaterial({ roughness: 0.8 });
const vertical = new THREE.Vector3(0, 1, 0);
let liveToys = 0;
const mesh = (geo: THREE.BufferGeometry, mat: THREE.Material, shadow = true) => {
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = shadow;
  return m;
};

// Only vertices on the convex hull can be outermost in a perspective view.
const hulls = new WeakMap<THREE.BufferGeometry, Float32Array>();
function hullPoints(geo: THREE.BufferGeometry) {
  const cached = hulls.get(geo);
  if (cached) return cached;
  const xyz = geo.getAttribute('position');
  const vertices = Array.from({ length: xyz.count }, (_, i) => new THREE.Vector3().fromBufferAttribute(xyz, i));
  const hull = new ConvexHull().setFromPoints(vertices);
  const points = new Set<THREE.Vector3>();
  for (const f of hull.faces) for (let i = 0; i < 3; i++) points.add(f.getEdge(i).head().point);
  const packed = new Float32Array(points.size * 3);
  let i = 0;
  for (const point of points) { point.toArray(packed, i); i += 3; }
  hulls.set(geo, packed);
  return packed;
}

export const TAG_GAP = 0.10;
const CHAT = ['…', '!', '?', '♪'];
const REPLY = ['…', '!', t('ha'), '?'];
const CODE = ['{ }', '</>', '=>', '01', '( )', '++'];
const CONFETTI = ['#efb352', '#73d4b0', '#f18c8c', '#97aff1'];

// ---- small signs above a head ----------------------------------------------------

const glyphs = new Map<string, THREE.Texture>();
const sheets: { ctx: CanvasRenderingContext2D; map: THREE.CanvasTexture; used: number }[] = [];
const GLYPH = 80;

/** A character on a round card, or bare when `paper` is empty. */
export function glyph(text: string, ink: string, paper = '', line = ''): THREE.Texture {
  const key = `${text}|${ink}|${paper}|${line}`;
  const known = glyphs.get(key);
  if (known) return known;
  let sheet = sheets[sheets.length - 1];
  if (!sheet || sheet.used === 32) {
    const ctx = document.createElement('canvas').getContext('2d')!;
    ctx.canvas.width = GLYPH * 8;
    ctx.canvas.height = GLYPH * 4;
    const map = new THREE.CanvasTexture(ctx.canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    map.generateMipmaps = false;
    map.minFilter = THREE.LinearFilter;
    sheets.push(sheet = { ctx, map, used: 0 });
  }
  const slot = sheet.used++;
  const col = slot % 8, row = Math.floor(slot / 8);
  const ctx = sheet.ctx;
  ctx.save();
  ctx.translate(col * GLYPH, row * GLYPH);
  const size = GLYPH;
  if (paper) {
    ctx.beginPath();
    ctx.arc(size / 2, size / 2, size / 2 - 4, 0, Math.PI * 2);
    ctx.fillStyle = paper;
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = line || ink;
    ctx.stroke();
  }
  ctx.fillStyle = ink;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `600 ${text.length > 2 ? 30 : paper ? 48 : 54}px 'Geist Mono Variable', 'Geist Variable', ui-monospace, monospace`;
  ctx.fillText(text, size / 2, size / 2 + 4);
  ctx.restore();
  const tex = sheet.map.clone();
  tex.offset.set(col / 8, (3 - row) / 4);
  tex.repeat.set(1 / 8, 1 / 4);
  tex.needsUpdate = true;
  glyphs.set(key, tex);
  return tex;
}

export function disposeShared() {
  if (liveToys) return;
  sphere.dispose();
  linkShape.dispose();
  linkMaterial.dispose();
  napTexture.dispose();
  for (const t of glyphs.values()) t.dispose();
  glyphs.clear();
  for (const sheet of sheets) sheet.map.dispose();
  sheets.length = 0;
  for (const f of forms.values()) {
    f.geo.dispose();
    f.parts?.dispose();
  }
  forms.clear();
}

// ---- character -------------------------------------------------------------------

type Pastime = 'rest' | 'nap' | 'phone' | 'spin' | 'fidget' | 'stretch' | 'peek' | 'cooler' | 'visit';

/** What each kind of agent tends to do with nothing to do, as weights. */
const TEMPERS: { name: string; tempo: number; likes: Partial<Record<Pastime, number>> }[] = [
  { name: t('sleepy'), tempo: 0.75, likes: { nap: 6, rest: 3, stretch: 2, cooler: 1 } },
  { name: t('sociable'), tempo: 1.05, likes: { visit: 6, cooler: 3, fidget: 1, phone: 1 } },
  { name: t('restless'), tempo: 1.4, likes: { spin: 4, fidget: 4, cooler: 2, stretch: 1, visit: 1 } },
  { name: t('curious'), tempo: 1, likes: { peek: 5, visit: 2, cooler: 2, phone: 1 } },
  { name: t('calm'), tempo: 0.85, likes: { rest: 5, stretch: 2, cooler: 2, peek: 1 } },
  { name: t('distracted'), tempo: 1, likes: { phone: 6, spin: 1, rest: 2, cooler: 1 } },
];

type Pose = {
  /** Body: lift off its hip height, pitch forward, roll to the side. */
  by: number;
  lean: number;
  tilt: number;
  /** Head: nod down, turn, roll. */
  hp: number;
  hy: number;
  hr: number;
  /** Hands and feet, in the character's own space: x across, y up, z ahead. */
  lx: number;
  ly: number;
  lz: number;
  rx: number;
  ry: number;
  rz: number;
  fy: number;
  fz: number;
  /** Face: how open the eyes are, worried brows, eyes smiling, eyes shut, mouth, and where it looks. */
  eye: number;
  brow: number;
  happy: number;
  shut: number;
  mouth: number;
  gx: number;
  gy: number;
};

const STAND: Pose = { by: 0, lean: 0, tilt: 0, hp: 0, hy: 0, hr: 0, lx: -0.27, ly: 0.5, lz: 0.03, rx: 0.27, ry: 0.5, rz: 0.03, fy: 0.045, fz: 0.02, eye: 1, brow: 0, happy: 0, shut: 0, mouth: 0, gx: 0, gy: 0 };
const SIT: Pose = { ...STAND, lx: -0.13, ly: 0.62, lz: 0.36, rx: 0.13, ry: 0.62, rz: 0.36, fy: 0.15, fz: 0.27 };
const KEYS = Object.keys(STAND) as (keyof Pose)[];

const mulberry = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

const turnTo = (from: number, to: number, k: number) => {
  let d = (to - from) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return from + d * k;
};

type Activity = { kind: Pastime; until: number; stage: 'go' | 'stay' | 'back'; partner?: Plush; lounge?: number };
type Spark = { sprite: THREE.Sprite; age: number; life: number; vx: number; vy: number; size: number };

export type Scene = { time: number; dt: number; camera: THREE.PerspectiveCamera; level: number; still: boolean };

export class Plush {
  readonly root = new THREE.Group();
  readonly temper: string;
  status: Status = 'idle';
  station!: Station;
  /** The others in the same room. */
  peers: Plush[] = [];
  /** Whoever walked over to talk. */
  guest: Plush | null = null;
  hovered = false;
  lookX = 0;
  lookY = 0;
  x = 0;
  z = 0;
  yaw = 0;
  seated = false;

  private torso = new THREE.Group();
  private head = new THREE.Group();
  private face = new THREE.Group();
  private trim = new THREE.Group();
  private antennae?: THREE.Mesh;
  private links: THREE.InstancedMesh;
  private joint = new THREE.Object3D();
  private start = new THREE.Vector3();
  private bend = new THREE.Vector3();
  private direction = new THREE.Vector3();
  private shell: { mesh: THREE.Mesh; points: Float32Array }[] = [];
  private toView = new THREE.Matrix4();
  readonly outline = { left: 0, right: 0, top: 0, bottom: 0, depth: 1, radius: 0, badgeX: 0, badgeY: 0, badgeRadius: 0 };
  private projected = new Float32Array(0);
  private goal: Pose = { ...SIT };
  private typePhase = 0;
  private marks: Record<string, THREE.Texture>;
  private sparkMaps = new Map<string, THREE.Texture>();
  readonly faceRadius: number;
  private headCenter = new THREE.Vector3();
  private tagInView = new THREE.Vector3();
  private crownPoint = new THREE.Vector3();
  private halfWidth: number;
  private mouthArc: THREE.Mesh;
  private spring = 0;
  private velocity = 0;
  private hop = 0;
  private lift = 0;
  private ready = 0;
  private seatedMix = 1;
  private chairBack = 0;
  private beatAge = 10;
  private hello = 0;
  private cheer = 0;
  private friend: Plush | null = null;
  private handL: THREE.Mesh;
  private handR: THREE.Mesh;
  private footL: THREE.Mesh;
  private footR: THREE.Mesh;
  private eyes: THREE.Mesh[] = [];
  private arcs: THREE.Mesh[] = [];
  private brows: THREE.Mesh[] = [];
  private mouth: THREE.Mesh;
  private phone: THREE.Mesh;
  private card: THREE.Sprite;
  private mark: THREE.Sprite;
  private sparks: Spark[] = [];
  private owned: (THREE.BufferGeometry | THREE.Material)[] = [];
  private pose: Pose = { ...SIT };
  private route: Spot[] = Array.from({ length: 6 }, () => ({ x: 0, z: 0 }));
  private stop = 0;
  private stops = 0;
  private destination: Spot = { x: 0, z: 0 };
  private activity: Activity = { kind: 'rest', stage: 'stay', until: 0 };
  private hurry = false;
  private stride = 0;
  private rand: () => number;
  private tempo: number;
  private likes: [Pastime, number][];
  private pastime: Activity | null = null;
  private nextSpark = 0;
  private headTop: number;
  private wasStatus: Status | null = null;

  constructor(
    readonly id: string,
    avatar: Avatar,
    private inks: Inks,
  ) {
    const type = typeOf(avatar);
    const form = formOf(type);
    const preset = botAvatarPresets[type];
    const seed = avatar.seed ?? hash(id);
    this.rand = mulberry(hash(`${id}${seed}`));
    const temper = TEMPERS[hash(`temper${id}`) % TEMPERS.length];
    this.temper = temper.name;
    this.tempo = temper.tempo * (0.9 + this.rand() * 0.2);
    this.likes = Object.entries(temper.likes) as [Pastime, number][];
    this.headTop = HIP + NECK + form.top;
    this.halfWidth = form.half;
    liveToys++;

    const own = <T extends THREE.BufferGeometry | THREE.Material>(x: T) => (this.owned.push(x), x);
    const plastic = avatar.shading === 'plastic';
    const skin = own(new THREE.MeshStandardMaterial({ color: avatar.color, roughness: plastic ? 0.27 : 0.84, bumpMap: plastic ? null : napTexture, bumpScale: 0.0017 }));
    const dye = skin.color.clone().multiplyScalar(0.47).lerp(new THREE.Color('#485165'), 0.24);
    const cloth = own(new THREE.MeshStandardMaterial({ color: dye, roughness: 0.94, bumpMap: napTexture, bumpScale: 0.0012 }));
    const shoe = own(new THREE.MeshStandardMaterial({ color: dye.clone().lerp(new THREE.Color('#252b3c'), 0.65), roughness: 0.57 }));
    const rib = own(new THREE.MeshStandardMaterial({ color: dye.clone().lerp(new THREE.Color('#cfbcab'), 0.21), roughness: 0.94 }));
    const ink = own(new THREE.MeshStandardMaterial({ color: autoInk(avatar.color), roughness: 0.25 }));
    const wear = own(new THREE.MeshStandardMaterial({ color: avatar.accessoryColor || '#27406b', roughness: 0.7 }));

    // Torso: the body, and the head on it, so a lean carries the head along.
    this.torso.position.y = HIP;
    const body = mesh(sphere, cloth);
    body.scale.set(0.224, 0.245, 0.187);
    body.position.y = 0.207;
    const hem = mesh(sphere, rib);
    hem.scale.set(0.184, 0.056, 0.16);
    hem.position.y = 0.06;
    const collar = mesh(sphere, rib);
    collar.scale.set(0.139, 0.052, 0.14);
    collar.position.y = 0.39;
    this.torso.add(body, hem, collar);
    this.head.position.y = NECK;
    const cushion = mesh(form.geo, skin);
    this.head.add(cushion);
    this.head.add(this.trim);
    if (form.parts) {
      this.antennae = mesh(form.parts, skin);
      this.head.add(this.antennae);
    }
    this.torso.add(this.head);
    this.root.add(this.torso);

    // Face: on the flat of the cushion, where the type wears it.
    const fs = preset.faceScale;
    const fx = (preset.faceX - 50) * U;
    const fy = (50 - preset.faceY) * U + form.mid;
    this.face.position.set(fx, fy, form.front + 0.002);
    this.head.add(this.face);
    const arc = own(new THREE.TorusGeometry(0.03 * fs, 0.009 * fs, 6, 14, Math.PI));
    const brow = own(new THREE.CapsuleGeometry(0.007 * fs, 0.05 * fs, 3, 8));
    const glint = own(new THREE.MeshBasicMaterial({ color: '#fff6e7' }));
    const blush = own(new THREE.MeshStandardMaterial({ color: skin.color.clone().lerp(new THREE.Color('#ea8c8b'), 0.47), roughness: 0.88 }));
    for (const side of [-1, 1]) {
      const eye = mesh(sphere, ink, false);
      eye.position.set(side * 0.085 * fs, 0, 0);
      eye.scale.set(0.03 * fs, 0.046 * fs, 0.012);
      eye.userData = { x: eye.position.x, sx: 0.03 * fs, sy: 0.046 * fs };
      const light = mesh(sphere, glint, false);
      light.scale.set(0.29, 0.21, 0.2);
      light.position.set(-0.26, 0.33, 0.91);
      eye.add(light);
      const cheek = mesh(sphere, blush, false);
      cheek.scale.set(0.039 * fs, 0.018 * fs, 0.006);
      cheek.position.set(side * 0.144 * fs, -0.046 * fs, -0.001);
      const smile = mesh(arc, ink, false);
      smile.position.set(side * 0.085 * fs, -0.008, 0.004);
      const lid = mesh(brow, ink, false);
      lid.position.set(side * 0.085 * fs, 0.075 * fs, 0.004);
      lid.userData = { side };
      this.eyes.push(eye);
      this.arcs.push(smile);
      this.brows.push(lid);
      this.face.add(eye, smile, lid, cheek);
    }
    this.mouth = mesh(sphere, ink, false);
    this.mouth.position.set(0, -0.078 * fs, 0);
    this.mouth.scale.set(0.02 * fs, 0.01 * fs, 0.01);
    this.mouth.userData = { always: avatar.face === 'mouth', s: 0.02 * fs };
    this.mouthArc = mesh(arc, ink, false);
    this.mouthArc.position.copy(this.mouth.position);
    this.face.add(this.mouth, this.mouthArc);

    // What it wears.
    if (avatar.glasses && avatar.glasses !== 'none') {
      const dark = own(new THREE.MeshStandardMaterial({ color: '#16161a', roughness: 0.2 }));
      const r = 0.058 * fs;
      for (const side of [-1, 1]) {
        const lens =
          avatar.glasses === 'shades'
            ? mesh(own(new THREE.CylinderGeometry(r, r, 0.008, 22)), dark, false)
            : mesh(own(new THREE.TorusGeometry(r, 0.008, 8, avatar.glasses === 'square' ? 4 : 24)), wear, false);
        if (avatar.glasses === 'shades') lens.rotation.x = Math.PI / 2;
        if (avatar.glasses === 'square') lens.rotation.z = Math.PI / 4;
        lens.position.set(side * 0.085 * fs, 0, 0.02);
        this.face.add(lens);
        this.shell.push({ mesh: lens, points: hullPoints(lens.geometry) });
      }
      const bridge = mesh(own(new THREE.BoxGeometry(0.06 * fs, 0.01, 0.008)), avatar.glasses === 'shades' ? dark : wear, false);
      bridge.position.set(0, 0.006, 0.02);
      this.face.add(bridge);
    }
    if (avatar.hat && avatar.hat !== 'none') {
      const hat = new THREE.Group();
      hat.position.set(0, form.top - 0.025, 0);
      if (avatar.hat === 'beret') {
        const top = mesh(sphere, wear);
        top.scale.set(0.2, 0.055, 0.15);
        top.position.set(0.035, 0.04, 0);
        top.rotation.z = -0.22;
        const stem = mesh(own(new THREE.CylinderGeometry(0.008, 0.008, 0.05, 6)), wear);
        stem.position.set(0.03, 0.105, 0);
        hat.add(top, stem);
      } else if (avatar.hat === 'beanie') {
        const dome = mesh(own(new THREE.SphereGeometry(0.19, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2)), wear);
        dome.scale.set(1, 0.85, 0.8);
        const rim = mesh(own(new THREE.TorusGeometry(0.185, 0.026, 8, 24)), wear);
        rim.rotation.x = Math.PI / 2;
        rim.scale.set(1, 0.8, 1);
        const bob = mesh(sphere, skin);
        bob.scale.setScalar(0.05);
        bob.position.y = 0.18;
        hat.add(dome, rim, bob);
      } else if (avatar.hat === 'party') {
        const cone = mesh(own(new THREE.ConeGeometry(0.1, 0.3, 18)), wear);
        cone.position.y = 0.15;
        const bob = mesh(sphere, skin);
        bob.scale.setScalar(0.035);
        bob.position.y = 0.31;
        hat.rotation.z = -0.16;
        hat.add(cone, bob);
      } else {
        const gold = own(new THREE.MeshStandardMaterial({ color: '#f0c24b', roughness: 0.35, metalness: 0.4 }));
        const band = mesh(own(new THREE.CylinderGeometry(0.13, 0.12, 0.07, 20, 1, true)), gold);
        gold.side = THREE.DoubleSide;
        band.position.y = 0.035;
        hat.add(band);
        const tip = own(new THREE.ConeGeometry(0.03, 0.07, 8));
        for (let i = 0; i < 5; i++) {
          const point = mesh(tip, gold);
          const a = (i / 5) * Math.PI * 2;
          point.position.set(Math.sin(a) * 0.125, 0.1, Math.cos(a) * 0.125);
          hat.add(point);
        }
      }
      this.trim.add(hat);
    }
    if (avatar.headphones) {
      const r = Math.max(form.half, form.top - form.mid) + 0.02;
      const band = mesh(own(new THREE.TorusGeometry(r, 0.016, 8, 28, Math.PI)), wear);
      band.position.y = form.mid;
      const cup = own(new THREE.CylinderGeometry(0.075, 0.075, 0.05, 18));
      this.trim.add(band);
      for (const side of [-1, 1]) {
        const ear = mesh(cup, wear);
        ear.rotation.z = Math.PI / 2;
        ear.position.set(side * r, form.mid, 0);
        this.trim.add(ear);
      }
    }
    if (avatar.bowTie) {
      const wing = own(new THREE.ConeGeometry(0.045, 0.075, 10));
      for (const side of [-1, 1]) {
        const half = mesh(wing, wear, false);
        half.rotation.z = (side * Math.PI) / 2;
        half.position.set(side * 0.04, 0.34, 0.158);
        this.torso.add(half);
      }
      const knot = mesh(sphere, wear, false);
      knot.scale.setScalar(0.018);
      knot.position.set(0, 0.34, 0.163);
      this.torso.add(knot);
    }

    const bodyBox = form.geo.boundingBox!;
    bodyBox.getCenter(this.headCenter);
    form.geo.computeBoundingSphere();
    this.faceRadius = form.geo.boundingSphere!.radius + (avatar.headphones ? 0.05 : 0);
    this.shell.push({ mesh: cushion, points: hullPoints(form.geo) });
    if (this.antennae) this.shell.push({ mesh: this.antennae, points: hullPoints(this.antennae.geometry) });
    this.trim.traverse(part => {
      if (part instanceof THREE.Mesh) this.shell.push({ mesh: part, points: hullPoints(part.geometry) });
    });
    let count = 0;
    for (const part of this.shell) {
      part.mesh.updateWorldMatrix(true, false);
      for (let i = 0; i < part.points.length; i += 3) {
        this.start.fromArray(part.points, i).applyMatrix4(part.mesh.matrixWorld);
        if (this.start.y >= this.crownPoint.y) this.crownPoint.copy(this.start);
        this.headTop = Math.max(this.headTop, this.start.y);
      }
      count += part.points.length / 3;
    }
    this.projected = new Float32Array(2 * count);
    this.marks = {
      '?': glyph('?', '#382717', '#f4b654', inks.warn),
      '!': glyph('!', inks.neg, inks.paper, inks.neg),
      '…': glyph('…', inks.soft, inks.paper, inks.soft),
    };
    for (const word of [...CHAT, ...REPLY, ...CODE, 'z', '●']) this.sparkMaps.set(word, glyph(word, inks.soft));
    for (const color of CONFETTI) this.sparkMaps.set(color, glyph('▰', color));

    // Eight padded segments share a single draw call, including their moving shadows.
    this.links = new THREE.InstancedMesh(linkShape, linkMaterial, 8);
    this.links.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.links.castShadow = true;
    this.links.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.85, 0), 1.3);
    for (let i = 0; i < 8; i++) {
      const color = i % 4 === 0 ? rib.color : i % 4 === 1 ? skin.color : shoe.color;
      this.links.setColorAt(i, color);
    }
    this.root.add(this.links);
    this.handL = mesh(sphere, skin);
    this.handR = mesh(sphere, skin);
    this.footL = mesh(sphere, shoe);
    this.footR = mesh(sphere, shoe);
    for (const hand of [this.handL, this.handR]) hand.scale.setScalar(0.075);
    for (const foot of [this.footL, this.footR]) foot.scale.set(0.085, 0.055, 0.115);
    this.root.add(this.handL, this.handR, this.footL, this.footR);

    this.phone = mesh(own(new THREE.BoxGeometry(0.9, 1.5, 0.16)), own(new THREE.MeshStandardMaterial({ color: '#1b1b20', roughness: 0.3, emissive: '#8fb4ff', emissiveIntensity: 0.25 })), false);
    this.phone.position.set(0, 0.9, 0.5);
    this.phone.rotation.x = -0.5;
    this.phone.visible = false;
    this.handR.add(this.phone);

    const sign = (tex: THREE.Texture | null, size: number) => {
      const s = new THREE.Sprite(own(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false })));
      s.scale.setScalar(size);
      s.visible = false;
      this.root.add(s);
      return s;
    };
    this.mark = sign(null, 0.3);
    this.card = sign(glyph('✓', inks.paper, inks.pos, inks.pos), 0.3);
    for (let i = 0; i < 4; i++) this.sparks.push({ sprite: sign(null, 0.2), age: 1, life: 1, vx: 0, vy: 0, size: 0.2 });
  }

  /** Put it where its status says it belongs, with no walk: on arrival and when the room is rearranged. */
  settle(status: Status) {
    this.status = status;
    this.wasStatus = status;
    this.stop = this.stops = 0;
    this.dropPastime();
    if (this.guest) this.guest.dropPastime();
    this.guest = this.friend = null;
    this.ready = this.hop = this.lift = this.spring = this.velocity = this.cheer = this.hello = 0;
    this.beatAge = 10;
    for (const spark of this.sparks) { spark.age = spark.life; spark.sprite.visible = false; }
    const at = status === 'waiting' ? this.station.stand : this.station.seat;
    this.x = at.x;
    this.z = at.z;
    this.seated = status !== 'waiting';
    this.yaw = this.seated ? 0 : 0.5;
    this.pose = { ...(this.seated ? SIT : STAND) };
    this.root.position.set(this.x, 0, this.z);
    this.root.scale.setScalar(1);
    this.seatedMix = this.seated ? 1 : 0;
    this.chairBack = this.seated ? 0 : 0.25;
  }

  // Measure the visible silhouette at the depth of its centre, once per pose and camera.
  private measureHead(camera: THREE.Camera) {
    const frame = this.outline;
    const center = this.target(this.start).applyMatrix4(camera.matrixWorldInverse);
    frame.depth = Math.max(0.001, -center.z);
    let left = Infinity, right = -Infinity, top = -Infinity, bottom = Infinity, n = 0;
    let peakX = 0, peakDepth = frame.depth;
    for (let j = 0; j < this.shell.length; j++) {
      const part = this.shell[j];
      part.mesh.updateWorldMatrix(true, false);
      const e = this.toView.multiplyMatrices(camera.matrixWorldInverse, part.mesh.matrixWorld).elements;
      const v = part.points;
      for (let i = 0; i < v.length; i += 3) {
        const x = v[i], y = v[i + 1], z = v[i + 2];
        const depth = -(e[2] * x + e[6] * y + e[10] * z + e[14]);
        if (depth < 0.001) continue;
        const k = frame.depth / depth;
        const u = (e[0] * x + e[4] * y + e[8] * z + e[12]) * k;
        const h = (e[1] * x + e[5] * y + e[9] * z + e[13]) * k;
        this.projected[n++] = u;
        this.projected[n++] = h;
        left = Math.min(left, u); right = Math.max(right, u);
        bottom = Math.min(bottom, h);
        if (h > top) { top = h; peakX = u; peakDepth = depth; }
      }
    }
    if (!n) { left = right = center.x; top = bottom = center.y; frame.depth = -1; }
    frame.left = left; frame.right = right; frame.top = top; frame.bottom = bottom;
    const midX = (left + right) / 2, midY = (top + bottom) / 2;
    let r2 = 0;
    for (let i = 0; i < n; i += 2)
      r2 = Math.max(r2, (this.projected[i] - midX) ** 2 + (this.projected[i + 1] - midY) ** 2);
    frame.radius = Math.sqrt(r2);
    this.tagInView.set(midX, top + TAG_GAP, -frame.depth);
    this.crownPoint.set(peakX * peakDepth / frame.depth, top * peakDepth / frame.depth, -peakDepth).applyMatrix4(camera.matrixWorld);
  }

  /** Where the bubble tail meets the highest visible point of the toy. */
  crown(out: THREE.Vector3) { return out.copy(this.crownPoint); }

  /** The middle of the head and how far it reaches, for a click. */
  target(out: THREE.Vector3) {
    return this.head.localToWorld(out.copy(this.headCenter));
  }

  greet(tapped: boolean) {
    this.velocity = tapped ? -2.1 : -1.05;
    this.hello = tapped ? 1.05 : 0.48;
    if (tapped && this.pastime?.kind === 'nap') this.lift = 1.1;
  }

  private statusBeat() {
    this.velocity = -1.35;
    if (this.status === 'done' || this.status === 'blocked') for (const spark of this.sparks) spark.age = spark.life;
    if (this.status === 'done') {
      this.lift = 1.85;
      for (const peer of this.peers) { peer.friend = this; peer.cheer = 1.45; }
      for (let i = 0; i < CONFETTI.length; i++)
        this.emit('▰', CONFETTI[i], (i - 1.5) * 0.14, this.headTop - 0.25, 0.24, 0.12, (i - 1.5) * 0.24);
    } else if (this.status === 'blocked') {
      this.emit('●', this.inks.soft, this.halfWidth, this.headTop - 0.33, 0.19, 0.15, 0.19);
      this.emit('●', this.inks.soft, this.halfWidth + 0.07, this.headTop - 0.29, 0.18, 0.095, 0.26);
    }
  }

  get busy() {
    return this.status !== 'idle';
  }

  private free() {
    return this.status === 'idle' && this.seated && !this.guest && !this.enRoute && (!this.pastime || (this.pastime.kind !== 'visit' && this.pastime.kind !== 'cooler'));
  }

  private get enRoute() { return this.stop < this.stops; }

  private waypoint(x: number, z: number) {
    const previous = this.stops ? this.route[this.stops - 1] : this;
    if (Math.hypot(previous.x - x, previous.z - z) < 0.05) return;
    const next = this.route[this.stops++];
    next.x = x; next.z = z;
  }

  private walkTo(at: Spot, route: 'direct' | 'leave' | 'return' | 'lounge') {
    const s = this.station;
    this.stop = this.stops = 0;
    if (route === 'leave' || route === 'lounge') {
      this.waypoint(s.side.x, s.side.z);
      this.waypoint(s.stand.x, s.stand.z);
    }
    const from = this.stops ? this.route[this.stops - 1] : this;
    if (route === 'return') {
      this.waypoint(s.stand.x, from.z);
      this.waypoint(s.stand.x, s.stand.z);
      this.waypoint(s.side.x, s.side.z);
    } else if (route === 'lounge') this.waypoint(from.x, at.z);
    else this.waypoint(at.x, from.z);
    this.waypoint(at.x, at.z);
    if (this.seated && this.enRoute) this.ready = 0.32;
    this.seated = false;
  }

  private span(a: number, b: number) { return (a + this.rand() * (b - a)) / this.tempo; }

  private choose(now: number) {
    let total = 0;
    for (const [, w] of this.likes) total += w;
    let pick = this.rand() * total;
    let kind: Pastime = 'rest';
    for (const [k, w] of this.likes) {
      pick -= w;
      if (pick <= 0) {
        kind = k;
        break;
      }
    }
    this.pastime = this.activity;
    this.activity.partner = undefined;
    this.activity.lounge = undefined;
    if (kind === 'visit') {
      let partner: Plush | undefined, available = 0;
      for (let i = 0; i < this.peers.length; i++)
        if (this.peers[i].free() && this.rand() * ++available < 1) partner = this.peers[i];
      if (!partner) kind = 'cooler';
      else {
        partner.guest = this;
        this.activity.kind = kind;
        this.activity.until = now + this.span(9, 15);
        this.activity.stage = 'go';
        this.activity.partner = partner;
        this.walkTo(partner.station.stand, 'leave');
        return;
      }
    }
    if (kind === 'peek') {
      kind = 'fidget';
      for (let i = 0; i < this.peers.length; i++) if (this.peers[i].busy) { kind = 'peek'; break; }
    }
    if (kind === 'cooler') {
      const lounge = Math.floor(this.rand() * this.station.lounges.length);
      const at = this.station.lounges[lounge].at;
      this.activity.kind = kind;
      this.activity.until = now + this.span(6, 11);
      this.activity.stage = 'go';
      this.activity.lounge = lounge;
      this.destination.x = at.x + (this.rand() - 0.5) * 0.5;
      this.destination.z = at.z + (this.rand() - 0.5) * 0.25;
      this.walkTo(this.destination, 'lounge');
      return;
    }
    this.activity.kind = kind;
    this.activity.until = now + (kind === 'spin' ? 3 : kind === 'stretch' ? 4 : this.span(7, 16));
    this.activity.stage = 'stay';
  }

  private dropPastime() {
    const p = this.pastime;
    if (p?.partner && p.partner.guest === this) p.partner.guest = null;
    this.pastime = null;
    this.activity.partner = undefined;
  }

  /** One frame: decide where to be, move there, take the pose of the moment. */
  update(s: Scene) {
    const { dt, still } = s;
    const t = still ? 0 : s.time;
    const st = this.station;
    const status = this.status;
    if (status !== this.wasStatus) {
      this.wasStatus = status;
      this.beatAge = 0;
      if (!still) this.statusBeat();
      if (status !== 'idle') {
        this.dropPastime();
        if (this.guest) this.guest.dropPastime();
      }
    }

    // ---- where to be ----
    const wantStand = status === 'waiting';
    if (status !== 'idle' || still) {
      const here = wantStand ? st.stand : st.seat;
      const final = this.enRoute ? this.route[this.stops - 1] : undefined;
      const going = final ? Math.hypot(final.x - here.x, final.z - here.z) < 0.05 : Math.hypot(this.x - here.x, this.z - here.z) < 0.05;
      if (!going) {
        if (still || Math.hypot(this.x - here.x, this.z - here.z) < 0.05) {
          this.ready = 0;
          this.x = here.x;
          this.z = here.z;
          this.seated = !wantStand;
          this.stop = this.stops = 0;
        } else if (wantStand) this.walkTo(st.stand, this.seated ? 'leave' : 'direct');
        else this.walkTo(st.seat, 'return');
      }
      this.hurry = true;
    } else {
      this.hurry = false;
      const p = this.pastime;
      if (!p && !this.enRoute) {
        if (!this.seated) this.walkTo(st.seat, 'return');
        else if (!this.guest) this.choose(s.time);
      } else if (p && !this.enRoute) {
        if (p.stage === 'go') p.stage = 'stay';
        const partnerGone = p.partner && (p.partner.status !== 'idle' || p.partner.guest !== this);
        if (p.stage === 'stay' && (s.time > p.until || partnerGone)) {
          if (this.seated) this.dropPastime();
          else {
            if (p.partner && p.partner.guest === this) p.partner.guest = null;
            p.stage = 'back';
            this.walkTo(st.seat, 'return');
          }
        } else if (p.stage === 'back') this.dropPastime();
      }
    }

    this.beatAge += dt;
    this.hello = Math.max(0, this.hello - dt);
    this.cheer = Math.max(0, this.cheer - dt);
    if (!this.cheer) this.friend = null;
    if (this.ready > 0) {
      this.ready = Math.max(0, this.ready - dt);
      if (!this.ready) {
        this.lift = status === 'waiting' ? 1.65 : 0.94;
        this.velocity = 1.15;
      }
    }

    // ---- walk ----
    let walking = false;
    if (this.enRoute && this.ready === 0 && !still) {
      const next = this.route[this.stop];
      const dx = next.x - this.x;
      const dz = next.z - this.z;
      const dist = Math.hypot(dx, dz);
      const step = (this.hurry ? 2.6 : 1.05 * this.tempo) * dt;
      if (dist <= step) {
        this.x = next.x;
        this.z = next.z;
        this.stop++;
        if (!this.enRoute && Math.hypot(this.x - st.seat.x, this.z - st.seat.z) < 0.05) {
          this.seated = true;
          this.velocity = -1.35;
          this.beatAge = status === 'working' ? 0 : this.beatAge;
        }
      } else {
        this.x += (dx / dist) * step;
        this.z += (dz / dist) * step;
        this.yaw = turnTo(this.yaw, Math.atan2(dx, dz), 1 - Math.exp(-dt * 12));
      }
      walking = this.enRoute;
      this.stride += Math.min(step, dist) * 8.7;
    }

    // ---- pose ----
    const g = Object.assign(this.goal, this.seated ? SIT : STAND);
    let faceYaw: number | null = null;
    let mark = '';
    let card = false;
    let phone = false;
    let spinning = false;
    const toCamera = Math.atan2(s.camera.position.x - this.x, s.camera.position.z - this.z);
    const beatTime = t * this.tempo;
    const breath = Math.sin(t * 1.7 + this.tempo * 9) * 0.008;
    g.by = breath;
    const blink = !still && (t * 0.31 + this.tempo * 3.7) % 1 < 0.035 ? 0.1 : 1;

    let waiting: Plush | undefined, busy: Plush | undefined, passer: Plush | undefined;
    for (let i = 0; i < this.peers.length; i++) {
      const other = this.peers[i];
      if (!waiting && other.status === 'waiting') waiting = other;
      if (!busy && other.busy) busy = other;
      if (!passer && other.enRoute && Math.hypot(other.x - this.x, other.z - this.z) < 1.52) passer = other;
    }
    if (walking) {
      const ph = this.stride;
      g.by = Math.abs(Math.sin(ph)) * 0.03;
      g.lean = this.hurry ? 0.2 : 0.07;
      g.tilt = Math.cos(ph) * 0.047;
      g.lz = -Math.cos(ph) * 0.19;
      g.rz = Math.cos(ph) * 0.19;
      g.ly = g.ry = 0.52;
      if (status === 'waiting') {
        g.rx = this.halfWidth + 0.08;
        g.ry = this.headTop - 0.09;
        g.rz = 0.08;
        mark = '?';

      } else if (status === 'blocked') {
        g.lean = 0.32;
        g.hp = 0.27;
        g.eye = 0.45;
        g.brow = 1;
        mark = '!';

      } else if (status === 'done') {
        g.rx = this.halfWidth + 0.09;
        g.ry = 1.02;
        g.happy = 1;
        card = true;
      }
    } else if (status === 'waiting') {
      // Out of the chair, facing whoever is looking, a hand up until someone answers.
      faceYaw = toCamera;
      const hop = Math.max(0, Math.sin(t * 2.4 * this.tempo)) ** 6;
      g.by = 0.026 + hop * 0.018;
      // Well clear of the head, so the hand reads from across the floor.
      g.rx = this.halfWidth + 0.12 + Math.sin(beatTime * 7) * 0.075;
      g.ry = Math.min(1.56, this.headTop + 0.025) + hop * 0.04;
      g.rz = 0.06;
      g.ly = 0.56;
      g.lx = -0.3;
      g.hp = -0.2;
      g.hr = Math.sin(beatTime * 3.5) * 0.05;
      g.eye = 1.25;
      g.brow = 1;
      g.mouth = 0.6 + Math.sin(beatTime * 5) * 0.25;
      g.gy = 0.6;
      mark = '?';

    } else if (!this.seated) {
      // Standing somewhere of its own accord.
      const p = this.pastime;
      if (p?.kind === 'visit' && p.partner) {
        const mine = Math.floor(t / 2.3 + this.tempo) % 2 === 0;
        faceYaw = Math.atan2(p.partner.x - this.x, p.partner.z - this.z);
        this.talk(g, t, mine);
        if (mine) this.say(s, CHAT);
      } else if (p?.kind === 'cooler' && p.lounge !== undefined) {
        const by = st.lounges[p.lounge].by;
        faceYaw = turnTo(Math.atan2(by.x - this.x, by.z - this.z), toCamera, 0.5);
        const sip = Math.sin(t * 0.9 * this.tempo) > 0.55;
        g.rx = sip ? 0.07 : 0.2;
        g.ry = sip ? 0.98 : 0.7;
        g.rz = sip ? 0.24 : 0.2;
        g.hp = sip ? -0.15 : 0.05;
        g.hy = sip ? 0 : Math.sin(beatTime * 0.5) * 0.5;
        g.shut = sip ? 1 : 0;
      }
    } else if (status === 'working') {
      if (!still) this.typePhase = (this.typePhase + dt * (6 + 12 * s.level)) % (Math.PI * 2);
      const strike = still ? 0 : Math.sin(this.typePhase);
      const lift = 0.072 + s.level * 0.065;
      g.lean = 0.1;
      g.hp = 0.2 + Math.sin(beatTime * 2) * 0.02;
      g.hy = -0.19;
      g.gx = -0.7;
      g.gy = -0.5;
      g.ly += Math.max(0, strike) * lift;
      g.ry += Math.max(0, -strike) * lift;
      g.lx += Math.sin(t * 3.1) * 0.03;
      g.rx += Math.sin(t * 2.3 + 1) * 0.03;
      g.tilt = strike * (0.018 + 0.03 * s.level);
      g.eye = 0.9;
      if (!still && this.beatAge < 0.66) {
        const press = Math.sin(this.beatAge / 0.66 * Math.PI);
        g.lx = -0.12 + press * 0.06;
        g.rx = -g.lx;
        g.ly = g.ry = 0.68 + press * 0.07;
        g.lz = g.rz = 0.25;
        g.hr = press * 0.09;
      }
      if (!still && s.time > this.nextSpark) {
        this.nextSpark = s.time + 1.15 - s.level * 0.85;
        this.emit(CODE[Math.floor(this.rand() * CODE.length)], this.inks.soft, 0, 0.92, 0.62, 0.16);
      }
    } else if (status === 'thinking') {
      g.lean = -0.1;
      g.hp = -0.22;
      g.hr = 0.1 + Math.sin(beatTime * 0.8) * 0.03;
      g.rx = 0.1;
      g.ry = 0.84;
      g.rz = 0.27;
      g.gy = 0.9;
      g.gx = Math.sin(beatTime * 0.6) * 0.5;
      mark = '…';
    } else if (status === 'blocked') {
      g.lean = 0.34;
      g.by = -0.057;
      g.tilt = -0.095;
      g.hp = 0.33;
      g.lx = -0.27;
      g.rx = 0.27;
      g.ly = g.ry = 0.43;
      g.lz = g.rz = 0.08;
      g.eye = 0.4;
      g.brow = 1;
      mark = '!';

    } else if (status === 'done') {
      // Turned to whoever is looking, holding up the proof.
      faceYaw = turnTo(0, toCamera, 0.75);
      g.rx = this.halfWidth + 0.09;
      g.ry = 1.02 + Math.sin(beatTime * 2.2) * 0.02;
      g.rz = 0.12;
      g.lz = 0.12;
      g.ly = 0.52;
      g.tilt = Math.sin(beatTime * 1.6) * 0.04;
      g.happy = 1;
      g.mouth = 0.5;
      card = true;
    } else if (this.guest && !this.guest.enRoute && !this.guest.seated) {
      const mine = Math.floor(t / 2.3 + this.guest.tempo) % 2 === 1;
      faceYaw = Math.atan2(this.guest.x - this.x, this.guest.z - this.z);
      this.talk(g, t, mine);
      g.lz = g.rz = 0.14;
      g.ly = g.ry = mine ? g.ly : 0.5;
      if (mine) this.say(s, REPLY);
    } else {
      const kind = this.pastime?.kind ?? 'rest';
      g.lz = g.rz = 0.15;
      g.ly = g.ry = 0.5;
      g.lx = -0.1;
      g.rx = 0.1;
      if (kind === 'nap') {
        g.lean = 0.12;
        g.hp = 0.42;
        g.hr = 0.16;
        g.shut = 1;
        g.by = Math.sin(t * 1.1) * 0.014;
        if (!still && this.hello === 0 && s.time > this.nextSpark) {
          this.nextSpark = s.time + 1.5;
          this.emit('z', this.inks.soft, 0.18, this.headTop + 0.05, 0.05, 0.17, 0.12);
        }
      } else if (kind === 'phone') {
        phone = true;
        g.rx = 0.08;
        g.ry = 0.74;
        g.rz = 0.3;
        g.hp = 0.3;
        g.gy = -0.7;
        const giggle = Math.sin(t * 0.37 * this.tempo) > 0.93;
        g.by = giggle ? Math.abs(Math.sin(t * 16)) * 0.025 : breath;
        g.happy = giggle ? 1 : 0;
      } else if (kind === 'spin') {
        spinning = true;
        this.yaw += dt * 2.6 * this.tempo;
        g.lx = -0.36;
        g.rx = 0.36;
        g.ly = g.ry = 1.05;
        g.lz = g.rz = 0;
        g.happy = 1;
        g.mouth = 0.7;
      } else if (kind === 'fidget') {
        g.lz = g.rz = 0.36;
        g.ly = 0.6 + Math.max(0, Math.sin(t * 11)) * 0.04;
        g.ry = 0.6 + Math.max(0, Math.sin(t * 11 + 1.6)) * 0.04;
        g.hy = Math.sin(beatTime * 0.45) * 0.6;
        g.gx = Math.sin(beatTime * 0.45) * 0.6;
      } else if (kind === 'stretch') {
        g.lean = -0.2;
        g.lx = -0.34;
        g.rx = 0.34;
        g.ly = g.ry = 1.5 + Math.sin(beatTime * 1.2) * 0.03;
        g.lz = g.rz = -0.05;
        g.shut = 1;
        g.mouth = 0.8;
        g.by = 0.03;
      } else if (kind === 'peek') {
        const who = waiting ?? busy;
        if (who) {
          const a = Math.atan2(who.x - this.x, who.z - this.z) - this.yaw;
          g.hy = Math.max(-1, Math.min(1, Math.atan2(Math.sin(a), Math.cos(a))));
          g.tilt = -g.hy * 0.12;
          g.gx = g.hy;
          g.eye = 1.12;
        }
      } else {
        g.lean = -0.16;
        g.hr = 0.07;
        g.eye = 0.55;
        g.lx = -0.08;
        g.rx = 0.08;
        g.ly = g.ry = 0.52;
        g.lz = g.rz = 0.17;
      }
    }

    // Attention crosses the room, but never takes the raised hand away from a question.
    if (status !== 'waiting' && status !== 'blocked' && !walking && !still) {
      const who = this.friend ?? waiting ?? passer;
      if (who && !this.hovered && g.shut < 0.5) {
        const to = Math.atan2(who.x - this.x, who.z - this.z);
        g.hy = THREE.MathUtils.clamp(turnTo(this.yaw, to, 1) - this.yaw, -0.87, 0.87);
        g.gx = Math.sign(g.hy);
        if (this.cheer > 0 || (passer === who && status === 'idle')) {
          g.happy = 1;
          g.lx = -this.halfWidth - 0.04;
          g.ly = 0.98 + Math.sin(t * 12) * 0.065;
          g.lz = 0.09;
        }
      }
    }

    const asleep = this.pastime?.kind === 'nap' && this.hello === 0;
    if ((this.hovered || this.hello > 0) && !walking && !asleep) {
      const a = toCamera - (faceYaw ?? this.yaw);
      g.hy = THREE.MathUtils.clamp(Math.atan2(Math.sin(a), Math.cos(a)) + this.lookX * 0.23, -0.95, 0.95);
      g.gx = this.lookX;
      g.gy = this.lookY;
      if (status !== 'blocked') g.hp = -0.12 - this.lookY * 0.09;
      g.shut = 0;
      g.eye = Math.max(g.eye, 1);
      if (!phone && (status === 'idle' || ((status === 'working' || status === 'thinking' || status === 'done') && this.hello > 0))) {
        g.lx = -this.halfWidth - 0.035 + Math.sin(t * 8) * 0.045;
        g.ly = 1.08;
        g.lz = 0.12;
        g.happy = status === 'done' || this.hello > 0.65 ? 1 : 0;
        g.mouth = 0.18;
      }
    }
    if (this.ready > 0) {
      const dip = Math.sin(Math.PI * this.ready / 0.32);
      g.by = -dip * 0.088;
      g.lean = dip * 0.32;
      g.ly = g.ry = 0.47;
      g.lx = -0.255;
      g.rx = 0.255;
    }

    if (faceYaw !== null) this.yaw = turnTo(this.yaw, faceYaw, still ? 1 : 1 - Math.exp(-dt * 7));
    else if (this.seated && !walking && !spinning) this.yaw = turnTo(this.yaw, 0, still ? 1 : 1 - Math.exp(-dt * 6));

    // ---- ease toward it and draw ----
    const p = this.pose;
    const k = still ? 1 : 1 - Math.exp(-dt * 11);
    for (const key of KEYS) p[key] += (g[key] - p[key]) * k;

    this.seatedMix += ((this.seated ? 1 : 0) - this.seatedMix) * (still ? 1 : 1 - Math.exp(-dt * 6));
    this.chairBack += ((this.seated ? 0 : 0.25) - this.chairBack) * (still ? 1 : 1 - Math.exp(-dt * 5));
    st.chair.position.z = st.chairZ - this.chairBack;
    if (this.seated) st.chair.rotation.y = this.yaw;
    if (!still) {
      if (this.lift > 0 || this.hop > 0) {
        this.lift -= 8 * dt;
        this.hop += this.lift * dt;
        if (this.hop <= 0) {
          this.hop = this.lift = 0;
          this.velocity = -1.45;
        }
      }
      this.velocity += (-118 * this.spring - 12 * this.velocity) * dt;
      this.spring = THREE.MathUtils.clamp(this.spring + this.velocity * dt, -0.15, 0.15);
    }
    const stretch = 1 + this.spring;
    const width = 1 / Math.sqrt(stretch);
    this.root.scale.set(width, stretch, width);
    this.root.position.set(this.x, this.hop, this.z);
    this.root.rotation.y = this.yaw;
    const rise = (1 - this.seatedMix) * 0.085;
    this.torso.position.y = HIP + p.by + rise;
    this.torso.rotation.set(p.lean, 0, p.tilt);
    this.torso.updateMatrix();
    this.head.rotation.set(p.hp, p.hy, p.hr);
    const lag = this.spring * 0.52 - this.velocity * 0.032 + (walking ? Math.cos(this.stride) * 0.037 : 0);
    this.trim.rotation.set(lag, 0, -lag * 0.53);
    if (this.antennae) this.antennae.rotation.z = lag * 0.7;
    this.handL.position.set(p.lx, p.ly + p.by + rise, p.lz);
    this.handR.position.set(p.rx, p.ry + p.by + rise, p.rz);
    this.placeFoot(this.footL, -1, walking, p);
    this.placeFoot(this.footR, 1, walking, p);
    this.limbs(-1, this.handL, this.footL, 0);
    this.limbs(1, this.handR, this.footR, 4);
    this.links.instanceMatrix.needsUpdate = true;

    const drawn = p.happy < 0.5 && p.shut < 0.5;
    for (const eye of this.eyes) {
      eye.visible = drawn;
      const d = eye.userData;
      eye.scale.set(d.sx * (0.9 + p.eye * 0.1), d.sy * Math.max(0.08, p.eye * blink), 0.012);
      eye.position.set(d.x + p.gx * 0.012, p.gy * 0.01, 0);
    }
    for (const arc of this.arcs) {
      arc.visible = !drawn;
      arc.rotation.z = p.happy >= 0.5 ? 0 : Math.PI;
      arc.position.y = p.happy >= 0.5 ? -0.008 : 0.012;
    }
    for (const lid of this.brows) {
      lid.visible = p.brow > 0.15 || status === 'thinking' || this.hello > 0;
      lid.rotation.z = Math.PI / 2 - lid.userData.side * 0.42 * p.brow;
    }
    const m = this.mouth.userData;
    const curved = p.happy > 0.4 || status === 'blocked' || this.hello > 0 || (this.hovered && !asleep);
    this.mouthArc.visible = curved;
    this.mouthArc.rotation.z = status === 'blocked' ? 0 : Math.PI;
    this.mouthArc.scale.set(0.84, status === 'blocked' ? 0.54 : 0.73, 0.85);
    this.mouth.visible = !curved && (m.always || p.mouth > 0.1);
    this.mouth.scale.set(m.s * (1 + p.mouth * 0.25), m.s * Math.max(0.28, p.mouth), 0.01);

    this.phone.visible = phone;
    this.card.visible = card && p.ry > 0.9;
    if (card) this.card.position.copy(this.handR.position).add(this.start.set(0.025, 0.13, 0.06));

    this.mark.visible = !!mark;
    this.measureHead(s.camera);
    this.outline.badgeRadius = 0;
    if (this.card.visible) {
      this.belowName(this.card, s.camera);
      const view = this.start.copy(this.card.position).applyMatrix4(this.root.matrixWorld).applyMatrix4(s.camera.matrixWorldInverse);
      const perspective = this.outline.depth / Math.max(0.001, -view.z);
      this.outline.badgeX = view.x * perspective;
      this.outline.badgeY = view.y * perspective;
      this.outline.badgeRadius = this.card.scale.y * stretch * perspective * 0.5;
    }
    if (mark) {
      const paper = this.marks[mark];
      this.mark.scale.setScalar(status === 'waiting' ? 0.30 : status === 'blocked' ? 0.27 : 0.22);
      const mat = this.mark.material;
      if (mat.map !== paper) {
        mat.map = paper;
        mat.needsUpdate = true;
      }
      // Place the badge in the camera plane so even the highest orbit leaves the name clear.
      const point = this.start.copy(this.tagInView);
      const radius = this.mark.scale.y * stretch / 2;
      point.x = status === 'waiting' ? this.outline.left - radius - 0.025 : this.outline.right + radius + 0.025;
      point.y = this.outline.top - radius - 0.025 + (still ? 0 : Math.sin(t * 3.3) * 0.015);
      this.outline.badgeX = point.x;
      this.outline.badgeY = point.y;
      this.outline.badgeRadius = radius;
      this.mark.position.copy(this.root.worldToLocal(point.applyMatrix4(s.camera.matrixWorld)));
    }

    for (const spark of this.sparks) {
      if (spark.age >= spark.life) {
        spark.sprite.visible = false;
        continue;
      }
      spark.age += dt;
      const f = Math.min(1, spark.age / spark.life);
      if (spark.sprite.userData.confetti) {
        spark.vy -= 1.9 * dt;
        spark.sprite.material.rotation += spark.vx * dt * 9;
      }
      spark.sprite.position.x += spark.vx * dt;
      spark.sprite.position.y += spark.vy * dt;
      spark.sprite.material.opacity = Math.min(1, f * 6) * (1 - f) ** 1.5;
      spark.sprite.scale.setScalar(spark.size * (0.8 + f * 0.6));
      this.belowName(spark.sprite, s.camera);
    }
  }

  private belowName(sprite: THREE.Sprite, camera: THREE.Camera) {
    const point = this.start.copy(sprite.position).applyMatrix4(this.root.matrixWorld).applyMatrix4(camera.matrixWorldInverse);
    if (this.tagInView.z >= -0.01 || point.z >= -0.01) return;
    // The card and the crown may be at different depths in a close view.
    const top = this.tagInView.y * point.z / this.tagInView.z - sprite.scale.y * this.root.scale.y / 2 - 0.035;
    if (point.y <= top) return;
    point.y = top;
    sprite.position.copy(this.root.worldToLocal(point.applyMatrix4(camera.matrixWorld)));
  }

  private placeFoot(foot: THREE.Mesh, side: number, walking: boolean, p: Pose) {
    let height = 0, reach = 0;
    if (walking) {
      const phase = (this.stride / (Math.PI * 2) + (side < 0 ? 0 : 0.5)) % 1;
      // The planted shoe travels back by exactly the distance the hip travels forward.
      const span = Math.PI / 8.7;
      if (phase < 0.5) reach = span * (0.5 - 2 * phase);
      else {
        const u = 2 * phase - 1;
        reach = span * (u * u * (3 - 2 * u) - 0.5);
        height = Math.sin(u * Math.PI) * 0.115;
      }
    }
    foot.position.set(side * 0.108, p.fy + height, p.fz + reach);
  }

  private segment(slot: number, a: THREE.Vector3, b: THREE.Vector3, radius: number) {
    const line = this.direction.subVectors(b, a);
    const length = line.length();
    this.joint.position.addVectors(a, b).multiplyScalar(0.5);
    this.joint.quaternion.setFromUnitVectors(vertical, line.multiplyScalar(1 / Math.max(0.0001, length)));
    this.joint.scale.set(radius, (length + radius * 0.78) / 3, radius);
    this.joint.updateMatrix();
    this.links.setMatrixAt(slot, this.joint.matrix);
  }

  private limbs(side: number, hand: THREE.Mesh, foot: THREE.Mesh, slot: number) {
    const shoulder = this.start.set(side * 0.159, 0.285, 0.015).applyMatrix4(this.torso.matrix);
    const elbow = this.bend.copy(shoulder).lerp(hand.position, 0.51);
    elbow.x += side * 0.058;
    elbow.y -= 0.039;
    this.segment(slot, shoulder, elbow, 0.072);
    this.segment(slot + 1, elbow, hand.position, 0.052);
    const hip = this.start.set(side * 0.105, 0.071, 0.028).applyMatrix4(this.torso.matrix);
    const knee = this.bend.copy(hip).lerp(foot.position, 0.51);
    knee.z += 0.045 + this.seatedMix * 0.121;
    knee.y += this.seatedMix * 0.065;
    this.segment(slot + 2, hip, knee, 0.076);
    this.segment(slot + 3, knee, foot.position, 0.064);
  }

  private talk(g: Pose, t: number, mine: boolean) {
    if (mine) {
      g.mouth = 0.45 + Math.sin(t * 13) * 0.35;
      g.ly = 0.62 + Math.sin(t * 5.3) * 0.08;
      g.ry = 0.66 + Math.sin(t * 4.1 + 1) * 0.1;
      g.lz = g.rz = 0.2;
      g.by = Math.abs(Math.sin(t * 5)) * 0.012;
      g.happy = Math.sin(t * 0.9) > 0.6 ? 1 : 0;
    } else {
      g.hp = 0.04 + Math.max(0, Math.sin(t * 4.2)) * 0.1;
      g.hr = 0.06;
    }
  }

  private say(s: Scene, words: string[]) {
    if (s.still || s.time < this.nextSpark) return;
    this.nextSpark = s.time + 1.3;
    this.emit(words[Math.floor(this.rand() * words.length)], this.inks.soft, 0.2, this.headTop + 0.1, 0.1, 0.2, 0.05);
  }

  private emit(text: string, ink: string, x: number, y: number, z: number, size: number, vx = 0) {
    let spark: Spark | undefined;
    for (let i = 0; i < this.sparks.length; i++) if (this.sparks[i].age >= this.sparks[i].life) { spark = this.sparks[i]; break; }
    if (!spark) return;
    const mat = spark.sprite.material;
    mat.map = this.sparkMaps.get(text === '▰' ? ink : text)!;
    mat.needsUpdate = true;
    spark.age = 0;
    const confetti = text === '▰';
    spark.sprite.userData.confetti = confetti;
    mat.rotation = 0;
    spark.life = confetti ? 1.12 : text === '●' ? 0.76 : 1.45;
    spark.size = size;
    spark.vx = vx + (this.rand() - 0.5) * 0.12;
    spark.vy = confetti ? 0.84 + this.rand() * 0.42 : 0.24;
    spark.sprite.position.set(x + (this.rand() - 0.5) * 0.2, y, z);
    spark.sprite.visible = true;
  }

  dispose() {
    this.dropPastime();
    if (this.guest) this.guest.dropPastime();
    this.root.removeFromParent();
    this.links.dispose();
    liveToys--;
    for (const x of this.owned) x.dispose();
  }
}
