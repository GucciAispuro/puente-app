// The furniture is built at toy scale. Only the moving pieces get their own joints.
import * as THREE from 'three';
import type { Status } from '../store';
import { HIP, type Station } from './plush';
import type { Look, RoomSpec } from './world';
import { Workshop } from './workshop';
import { glowTexture, Screens, skyTexture } from './surfaces';

export const WALL = 2.02;
const DESK = 0.58;
export const CELL_W = 2.5;
export const CELL_D = 2.2;
const palette = {
  dark: { base: '#171a24', floor: '#282d3b', seam: '#333848', wall: '#363b4e', trim: '#202431', wood: '#c29568', edge: '#9d704f', metal: '#71788e', chair: '#242835', seat: '#41495c', leaf: '#3f9662', bud: '#70bd88', pot: '#b7775d', board: '#977759', paper: '#e8d8b4' },
  light: { base: '#d6d3cb', floor: '#eeeae0', seam: '#ddd8cc', wall: '#faf8f2', trim: '#dedad0', wood: '#d8b68e', edge: '#b68a62', metal: '#9aa0ad', chair: '#3c404c', seat: '#626c79', leaf: '#458866', bud: '#75ac78', pot: '#bd7759', board: '#c5a27f', paper: '#fff3d7' },
};
type Desk = Station & {
  display: THREE.Mesh;
  bulb: THREE.MeshStandardMaterial;
  halo: THREE.Sprite;
  shadow: THREE.Mesh;
  alert: THREE.Mesh;
  phase: number;
  lastStatus?: Status;
};
type Toy = { body: THREE.Group; moving: THREE.Group; kind: 'plant' | 'cooler'; seed: number; kicked: number; glass?: THREE.Mesh[] };
type Resource = { dispose(): void };

export function seedOf(text: string) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

function group(parent: THREE.Object3D, x: number, y: number, z: number) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  parent.add(g);
  return g;
}

function put<G extends THREE.BufferGeometry, M extends THREE.Material>(parent: THREE.Object3D, geo: G, mat: M, x: number, y: number, z: number) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  parent.add(m);
  return m;
}

export class Studio {
  readonly root = new THREE.Group();
  readonly desks = new Map<string, Desk>();
  private kit = new Workshop();
  private screens = new Screens();
  private soft = glowTexture();
  private plane = new THREE.PlaneGeometry();
  private ball = new THREE.SphereGeometry(1, 12, 8);
  private ring = new THREE.RingGeometry(0.368, 0.435, 48);
  private amber = new THREE.MeshBasicMaterial({ color: '#f5ab45', transparent: true, opacity: 0.88, depthWrite: false });
  private contact = new THREE.MeshBasicMaterial({ map: this.soft, color: '#141520', transparent: true, opacity: 0.46, depthWrite: false, toneMapped: false });
  private glass = new THREE.MeshStandardMaterial({ color: '#91d8e9', roughness: 0.16, metalness: 0.08, transparent: true, opacity: 0.48, depthWrite: false });
  private air = new THREE.MeshBasicMaterial({ color: '#def9ff' });
  private mote = new THREE.PointsMaterial({ size: 0.024, color: '#ffe4bd', map: this.soft, transparent: true, opacity: 0.55, depthWrite: false });
  private sky: THREE.MeshBasicMaterial;
  private colors: typeof palette.dark;
  private toys: Toy[] = [];
  private motes: THREE.Points[] = [];
  private owned: Resource[] = [];
  private ray = new THREE.Raycaster();
  private occluders: THREE.Box3[] = [];
  private hit = new THREE.Vector3();
  private disks: THREE.MeshBasicMaterial[] = [];

  constructor(private look: Look) {
    this.colors = palette[look.dark ? 'dark' : 'light'];
    this.sky = new THREE.MeshBasicMaterial({ map: skyTexture(look.dark), toneMapped: false });
  }

  private own<T extends Resource>(resource: T) {
    this.owned.push(resource);
    return resource;
  }

  private shadow(parent: THREE.Object3D, x: number, z: number, w: number, d: number, y = 0.017) {
    const m = put(parent, this.plane, this.contact, x, y, z);
    m.rotation.x = -Math.PI / 2;
    m.scale.set(w, d, 1);
    m.renderOrder = 1;
    return m;
  }

  room(room: RoomSpec, x0: number, z0: number, w: number, d: number, cols: number, hue: number) {
    const p = group(this.root, x0, 0, z0);
    this.occlude(x0 - 0.12, -0.3, z0 - 0.12, w + 0.22, 0.3, d + 0.22);
    this.occlude(x0 - 0.095, 0, z0, 0.1, WALL - 0.045, d);
    this.occlude(x0 - 0.095, 0, z0 - 0.09, w + 0.14, WALL - 0.045, 0.1);
    const c = this.colors;
    const k = this.kit;
    const dark = this.look.dark;
    const accent = `hsl(${hue}, 49%, ${dark ? 66 : 58}%)`;
    const rug = `hsl(${hue}, ${dark ? '30%, 26%' : '36%, 80%'})`;
    const binding = `hsl(${hue}, 25%, ${dark ? 38 : 69}%)`;
    k.box(p, w / 2 - 0.04, -0.16, d / 2 - 0.04, w + 0.22, 0.3, d + 0.22, c.base, 'enamel', 0.11);
    k.box(p, w / 2, -0.044, d / 2, w + 0.04, 0.088, d + 0.04, c.floor, 'wood', 0.04);
    for (let z = 0.29, row = 0; z < d; z += 0.38, row++) {
      k.box(p, w / 2, 0.001, z, w - 0.04, 0.002, 0.009, c.seam);
      for (let x = row % 2 ? 0.77 : 1.57; x < w; x += 1.61)
        k.box(p, x, 0.001, z - 0.15, 0.009, 0.002, 0.29, c.seam);
    }
    k.box(p, w / 2, WALL / 2 - 0.045, -0.04, w + 0.09, WALL, 0.1, c.wall);
    k.box(p, -0.044, WALL / 2 - 0.045, d / 2, 0.1, WALL, d, c.wall);
    k.box(p, w / 2, 0.064, 0.02, w, 0.128, 0.055, c.trim);
    k.box(p, 0.02, 0.064, d / 2, 0.055, 0.128, d, c.trim);
    k.box(p, w / 2, WALL - 0.036, -0.04, w + 0.11, 0.052, 0.13, accent, 'wood');
    k.box(p, -0.045, WALL - 0.036, d / 2, 0.13, 0.052, d, accent, 'wood');
    const rd = d - 1;
    k.box(p, w / 2, 0.006, rd / 2 + 0.16, w - 0.36, 0.012, rd, rug, 'cloth');
    for (const z of [0.23, rd + 0.08]) {
      k.box(p, w / 2, 0.013, z, w - 0.5, 0.003, 0.035, binding, 'cloth');
      for (let x = 0.36; x < w - 0.28; x += 0.18)
        k.box(p, x, 0.013, z + 0.048, 0.074, 0.003, 0.016, binding, 'cloth');
    }

    k.box(p, w / 2, 0.012, d - 0.10, w - 0.32, 0.018, 0.035, accent, 'enamel');
    const bx = w - 0.64;
    k.box(p, bx, 1.38, 0.043, 0.97, 0.65, 0.065, c.edge, 'wood', 0.028);
    k.box(p, bx, 1.38, 0.08, 0.88, 0.56, 0.02, c.board, 'cloth');
    for (let i = 0; i < 4; i++) {
      const x = bx - 0.25 + (i % 3) * 0.23;
      const y = 1.49 - Math.floor(i / 3) * 0.23;
      k.box(p, x, y, 0.099, 0.155, 0.175, 0.013, i % 2 ? c.paper : accent).rotation.z = Math.sin(i + hue) * 0.09;
      k.oval(p, x, y + 0.059, 0.11, 0.013, 0.013, 0.008, c.chair);
    }
    this.window(p, Math.min(d - 1.25, 1.85));
    const seed = seedOf(room.id);
    this.extra(p, w - 0.48, seed, accent);

    const zl = d - 0.48;
    this.plant(p, 0.37, zl, seed);
    this.cooler(p, w - 0.36, zl, seed);
    const lounges = [
      { at: { x: x0 + w - 1.04, z: z0 + zl }, by: { x: x0 + w - 0.36, z: z0 + zl } },
      { at: { x: x0 + 1.04, z: z0 + zl }, by: { x: x0 + 0.37, z: z0 + zl } },
    ];
    room.agents.forEach((agent, i) => {
      const cx = 0.29 + i % cols * CELL_W;
      const cz = 0.23 + Math.floor(i / cols) * CELL_D;
      const seat = { x: x0 + cx + 0.95, z: z0 + cz + 0.55 };
      const desk = this.desk(p, cx + 0.95, cz + 0.55, accent, agent.avatar.accessoryColor || agent.avatar.color, seedOf(agent.id));
      this.desks.set(agent.id, { ...desk, seat, side: { x: x0 + cx + 2.07, z: seat.z }, stand: { x: x0 + cx + 2.07, z: z0 + cz + 2.06 }, lounges });
    });
  }

  private window(p: THREE.Object3D, z: number) {
    const k = this.kit;
    const c = this.colors;
    const pane = put(p, this.plane, this.sky, 0.031, 1.18, z);
    pane.scale.set(1.48, 0.76, 1);
    pane.rotation.y = Math.PI / 2;
    for (const dz of [-0.75, 0, 0.75]) k.box(p, 0.06, 1.18, z + dz, 0.082, 0.85, 0.043, c.trim, 'wood');
    for (const dy of [-0.4, 0.11, 0.4]) k.box(p, 0.058, 1.18 + dy, z, 0.08, 0.041, 1.54, c.trim, 'wood');
    k.box(p, 0.11, 0.755, z, 0.25, 0.065, 1.65, c.wood, 'wood', 0.024);
    const data = [];
    for (let i = 0; i < 14; i++) data.push(0.18 + ((i * 37) % 79) / 86, 0.37 + ((i * 57) % 83) / 87, ((i * 29) % 53) / 43 - 0.64);
    const geo = this.own(new THREE.BufferGeometry());
    geo.setAttribute('position', new THREE.Float32BufferAttribute(data, 3));
    const dust = new THREE.Points(geo, this.mote);
    dust.position.set(0, 0, z);
    p.add(dust);
    this.motes.push(dust);
  }

  private plant(p: THREE.Object3D, x: number, z: number, seed: number) {
    const c = this.colors;
    const k = this.kit;
    this.shadow(p, x, z, 0.73, 0.62);
    const pot = group(p, x, 0, z);
    k.drum(pot, 0, 0.17, 0, 0.18, 0.135, 0.31, c.pot, 'wood');
    k.drum(pot, 0, 0.31, 0, 0.196, 0.195, 0.067, c.pot, 'wood');
    k.drum(pot, 0, 0.345, 0, 0.17, 0.17, 0.013, c.trim, 'cloth');
    const leaves = group(pot, 0, 0.34, 0);
    for (let i = 0; i < 9; i++) {
      const angle = i * 2.4 + seed % 6;
      const height = 0.1 + i % 4 * 0.066;
      const sx = Math.sin(angle) * 0.072;
      const sz = Math.cos(angle) * 0.072;
      k.drum(leaves, sx, height / 2, sz, 0.009, 0.012, height, c.leaf, 'leaf');
      k.blade(leaves, sx, height, sz, 0.28 + i % 3 * 0.077, angle, i % 2 ? c.leaf : c.bud).rotation.x = -0.12;
    }
    this.toys.push({ body: pot, moving: leaves, seed: seed % 19, kind: 'plant', kicked: -20 });
  }

  private cooler(p: THREE.Object3D, x: number, z: number, seed: number) {
    const k = this.kit;
    const c = this.colors;
    this.shadow(p, x, z, 0.76, 0.68);
    const body = group(p, x, 0, z);
    k.box(body, 0, 0.34, 0, 0.37, 0.64, 0.34, '#c1cfd2', 'enamel', 0.04);
    k.box(body, 0, 0.39, 0.169, 0.23, 0.24, 0.02, c.chair, 'enamel', 0.009);
    k.box(body, 0, 0.285, 0.19, 0.23, 0.02, 0.07, c.metal, 'steel');
    for (const side of [-1, 1]) k.box(body, side * 0.058, 0.47, 0.197, 0.046, 0.045, 0.064, side < 0 ? '#81bddc' : '#ce8980', 'enamel');
    k.drum(body, 0, 0.67, 0, 0.115, 0.13, 0.075, c.metal, 'steel');
    const jug = group(body, 0, 0.7, 0);
    const bottle = put(jug, this.ball, this.glass, 0, 0.167, 0);
    bottle.scale.set(0.168, 0.218, 0.168);
    for (const y of [0.13, 0.25]) k.hoop(jug, 0, y, 0, 0.158, 0.009, '#8bc4d7').rotation.x = Math.PI / 2;
    const bubbles = [0, 1, 2].map(i => {
      const b = put(jug, this.ball, this.air, (i - 1) * 0.041, 0.11 + i * 0.063, 0.07);
      b.scale.setScalar(0.014 + i * 0.004);
      return b;
    });
    this.toys.push({ body, moving: jug, seed: seed % 13, kind: 'cooler', kicked: -20, glass: bubbles });
  }

  private extra(p: THREE.Object3D, x: number, seed: number, accent: string) {
    this.shadow(p, x, 0.24, 0.82, 0.57);
    const k = this.kit;
    const c = this.colors;
    if (seed % 3 === 0) {
      k.box(p, x, 0.39, 0.22, 0.52, 0.73, 0.36, c.trim, 'enamel', 0.035);
      for (let i = 0; i < 4; i++) {
        k.box(p, x, 0.2 + i * 0.13, 0.406, 0.41, 0.084, 0.022, c.metal, 'steel');
        if (i) k.oval(p, x + 0.15, 0.2 + i * 0.13, 0.422, 0.015, 0.015, 0.008, accent);
        else {
          const led = this.own(new THREE.MeshBasicMaterial({ color: '#91cbb1' }));
          put(p, this.ball, led, x + 0.15, 0.2, 0.422).scale.set(0.017, 0.015, 0.009);
          this.disks.push(led);
        }
      }
    } else if (seed % 3 === 1) {
      for (const side of [-1, 1]) k.box(p, x + side * 0.29, 0.48, 0.2, 0.05, 0.88, 0.31, c.edge, 'wood');
      for (const y of [0.11, 0.47, 0.9]) k.box(p, x, y, 0.2, 0.6, 0.045, 0.31, c.wood, 'wood');
      for (let i = 0; i < 8; i++)
        k.box(p, x - 0.22 + i % 4 * 0.1, 0.25 + Math.floor(i / 4) * 0.36, 0.23, 0.074, 0.23, 0.22, [accent, c.chair, c.pot, c.paper][i % 4], 'cloth').rotation.z = i % 4 === 3 ? -0.18 : 0;
    } else {
      k.box(p, x, 0.24, 0.23, 0.58, 0.45, 0.39, c.edge, 'wood', 0.025);
      k.box(p, x, 0.48, 0.23, 0.62, 0.042, 0.42, c.wood, 'wood');
      k.box(p, x - 0.08, 0.64, 0.18, 0.23, 0.29, 0.18, accent, 'enamel', 0.025);
      k.box(p, x - 0.08, 0.73, 0.27, 0.23, 0.087, 0.16, c.chair, 'enamel');
      this.mug(p, x - 0.08, 0.501, 0.3, c.paper);
    }
  }

  private mug(p: THREE.Object3D, x: number, y: number, z: number, color: string) {
    const k = this.kit;
    k.drum(p, x, y + 0.052, z, 0.052, 0.043, 0.1, color);
    k.drum(p, x, y + 0.104, z, 0.043, 0.043, 0.003, '#503831');
    k.hoop(p, x + 0.055, y + 0.058, z, 0.032, 0.009, color);
  }

  private keepsake(p: THREE.Object3D, x: number, z: number, kind: number, accent: string) {
    const k = this.kit;
    const c = this.colors;
    if (kind === 0) this.mug(p, x, DESK, z, accent);
    else if (kind === 1) {
      k.drum(p, x, DESK + 0.054, z, 0.073, 0.053, 0.108, c.pot);
      for (let i = 0; i < 5; i++) k.blade(p, x, DESK + 0.102, z, 0.116, i * 2.4, i % 2 ? c.leaf : c.bud);
    } else if (kind === 2) {
      for (let i = 0; i < 2; i++) {
        k.box(p, x, DESK + 0.017 + i * 0.043, z, 0.17, 0.032, 0.125, c.paper);
        k.box(p, x - 0.007, DESK + 0.036 + i * 0.043, z, 0.19, 0.009, 0.14, i ? accent : c.chair, 'cloth');
      }
    } else {
      k.oval(p, x, DESK + 0.055, z, 0.08, 0.05, 0.058, '#e7b64d');
      k.oval(p, x + 0.035, DESK + 0.107, z, 0.046, 0.048, 0.046, '#f3c957');
      k.oval(p, x + 0.075, DESK + 0.101, z + 0.018, 0.035, 0.014, 0.026, '#db7740');
      k.oval(p, x + 0.059, DESK + 0.12, z + 0.036, 0.01, 0.01, 0.009, c.chair);
    }
  }

  private desk(p: THREE.Object3D, x: number, z: number, accent: string, personal: string, seed: number) {
    const k = this.kit;
    const c = this.colors;
    const dz = z + 0.67;
    this.occlude(p.position.x + x - 0.76, DESK - 0.07, p.position.z + dz - 0.36, 1.52, 0.07, 0.72);
    this.shadow(p, x, dz, 1.93, 1.02);
    k.box(p, x, DESK - 0.035, dz, 1.55, 0.07, 0.75, c.wood, 'wood', 0.033);
    k.box(p, x, DESK - 0.086, dz + 0.265, 1.39, 0.045, 0.052, c.edge, 'wood');
    for (const side of [-1, 1]) {
      for (const end of [-1, 1]) k.box(p, x + side * 0.67, 0.26, dz + end * 0.27, 0.049, 0.52, 0.052, c.metal, 'steel');
      k.box(p, x + side * 0.67, 0.05, dz, 0.059, 0.065, 0.59, c.chair, 'enamel', 0.02);
    }
    k.box(p, x + 0.35, DESK - 0.13, dz, 0.42, 0.15, 0.49, c.edge, 'wood', 0.026);
    k.box(p, x + 0.35, DESK - 0.12, dz + 0.254, 0.14, 0.014, 0.015, c.metal, 'steel');
    k.box(p, x, DESK + 0.009, dz - 0.16, 0.39, 0.018, 0.146, c.chair, 'enamel', 0.009);
    for (let row = 0; row < 3; row++) for (let i = 0; i < 8; i++) {
      k.box(p, x - 0.154 + i * 0.044, DESK + 0.02, dz - 0.204 + row * 0.041, 0.033, 0.006, 0.026, c.seat);
    }

    const mx = x - 0.26;
    k.box(p, mx, DESK + 0.014, dz + 0.06, 0.22, 0.028, 0.14, c.chair, 'enamel', 0.013);
    k.drum(p, mx, DESK + 0.104, dz + 0.06, 0.027, 0.034, 0.174, c.metal, 'steel');
    // The swivel crosses the desk. Both the worker and the camera see its lit face.
    const monitor = group(p, mx, DESK + 0.277, dz + 0.06);
    monitor.rotation.order = 'YXZ';
    monitor.rotation.set(-0.35, 0.96, 0, 'YXZ');
    k.box(monitor, 0, 0, 0, 0.534, 0.354, 0.045, c.chair, 'enamel', 0.02);
    const display = put(monitor, this.screens.frame('idle'), this.screens.material, 0, 0.003, 0.024);
    this.keepsake(p, x - 0.59, dz - 0.14, seed % 4, personal);
    this.keepsake(p, x + 0.53, dz - 0.15, (seed % 4 + 1 + (seed >>> 3) % 3) % 4, accent);

    const lx = x + 0.59;
    const lz = dz + 0.18;
    k.drum(p, lx, DESK + 0.018, lz, 0.086, 0.094, 0.036, c.chair);
    k.drum(p, lx, DESK + 0.156, lz, 0.016, 0.017, 0.26, c.metal, 'steel');
    k.box(p, lx - 0.052, DESK + 0.288, lz, 0.134, 0.025, 0.026, c.metal, 'steel').rotation.z = -0.22;
    const shade = group(p, lx - 0.12, DESK + 0.247, lz);
    shade.rotation.z = -0.32;
    k.drum(shade, 0, 0, 0, 0.038, 0.087, 0.094, accent);
    const bulb = this.own(new THREE.MeshStandardMaterial({ color: '#ffe0a6', emissive: '#ffc477', roughness: 0.24 }));
    const light = put(shade, this.ball, bulb, 0, -0.048, 0);
    light.scale.set(0.071, 0.027, 0.071);
    const halo = new THREE.Sprite(this.own(new THREE.SpriteMaterial({ map: this.soft, color: '#ffc987', transparent: true, blending: THREE.AdditiveBlending, depthWrite: false })));
    halo.position.set(0, -0.064, 0);
    halo.scale.setScalar(0.29);
    shade.add(halo);

    const chair = group(p, x, 0, z);
    k.box(chair, 0, HIP - 0.006, 0, 0.48, 0.102, 0.43, c.seat, 'cloth', 0.05);
    k.box(chair, 0, HIP + 0.217, -0.211, 0.455, 0.384, 0.093, c.seat, 'cloth', 0.044).rotation.x = -0.1;
    k.box(chair, 0, HIP + 0.087, -0.255, 0.082, 0.31, 0.042, c.chair, 'enamel');
    k.drum(chair, 0, 0.168, 0, 0.032, 0.042, 0.19, c.metal, 'steel');
    for (let i = 0; i < 5; i++) {
      const a = i * Math.PI * 0.4;
      k.box(chair, Math.sin(a) * 0.103, 0.078, Math.cos(a) * 0.103, 0.037, 0.034, 0.21, c.metal, 'steel').rotation.y = a;
      k.oval(chair, Math.sin(a) * 0.195, 0.044, Math.cos(a) * 0.195, 0.042, 0.036, 0.036, c.chair);
    }
    for (const side of [-1, 1]) {
      k.box(chair, side * 0.241, HIP + 0.081, -0.05, 0.026, 0.15, 0.026, c.metal, 'steel');
      k.box(chair, side * 0.241, HIP + 0.158, -0.028, 0.056, 0.042, 0.217, c.chair, 'enamel', 0.018);
    }
    this.shadow(chair, 0, 0, 0.65, 0.62, 0.018);
    const shadow = this.shadow(this.root, 0, 0, 0.71, 0.61, 0.019);
    const alert = put(this.root, this.ring, this.amber, 0, 0.023, 0);
    alert.rotation.x = -Math.PI / 2;
    alert.visible = false;
    alert.renderOrder = 2;
    return { chair, chairZ: z, display, bulb, halo, shadow, alert, phase: seed % 8 };
  }

  // An open bay between unequal rows can hold a little shared reading terrace.
  terrace(x: number, z: number, gap: number) {
    const p = group(this.root, x, 0, z);
    const k = this.kit;
    const c = this.colors;
    // The deck shares its neighbour's floor level and opens onto the side aisle.
    const bridge = -1.21 - gap / 2;
    k.box(p, bridge, -0.11, 0, gap + 0.18, 0.19, 0.85, c.base, 'wood', 0.045);
    for (let i = 0; i < 4; i++)
      k.box(p, -1.21 - (i + 0.5) * gap / 4, -0.005, 0, gap / 4 - 0.009, 0.041, 0.80, c.wood, 'wood', 0.012);
    k.box(p, 0, -0.15, 0, 2.42, 0.28, 1.86, c.base, 'wood', 0.12);
    k.box(p, 0, -0.014, 0, 2.28, 0.07, 1.72, c.wood, 'wood', 0.034);
    for (const side of [-1, 1]) {
      this.shadow(p, side * 0.66, 0, 0.84, 0.79, 0.023);
      const seat = group(p, side * 0.66, 0.03, 0);
      seat.rotation.y = side * -0.48;
      k.oval(seat, 0, 0.164, 0, 0.326, 0.177, 0.31, c.seat, 'cloth');
      k.oval(seat, 0, 0.32, -0.13, 0.31, 0.26, 0.16, c.seat, 'cloth');
    }
    k.drum(p, 0, 0.195, 0.13, 0.057, 0.09, 0.32, c.metal, 'steel');
    k.drum(p, 0, 0.36, 0.13, 0.255, 0.25, 0.045, c.edge, 'wood');
    // A ginger cat claimed one of the cushions before the office opened.
    const cat = group(p, 0.66, 0.34, 0.07);
    k.oval(cat, 0, 0.061, 0, 0.177, 0.094, 0.124, '#c48857', 'cloth');
    k.oval(cat, -0.089, 0.095, 0.07, 0.087, 0.078, 0.078, '#d89c68', 'cloth');
    for (const side of [-1, 1]) {
      k.drum(cat, -0.09 + side * 0.043, 0.166, 0.057, 0.003, 0.034, 0.065, '#c48857', 'cloth');
      k.box(cat, -0.09 + side * 0.031, 0.102, 0.141, 0.026, 0.009, 0.006, c.chair).rotation.z = side * 0.13;
    }
    k.oval(cat, 0.038, 0.052, 0.094, 0.11, 0.035, 0.041, '#a46c4c', 'cloth');
    this.mug(p, 0.08, 0.383, 0.17, c.paper);
    k.box(p, -0.08, 0.404, 0.07, 0.14, 0.039, 0.19, c.leaf, 'cloth').rotation.y = -0.19;
  }

  finish() { this.kit.bake(); }

  deskFrame(id: string, x: number, z: number, status: Status, level: number, hovered: boolean, t: number, dt: number, repaint: boolean, still: boolean) {
    const d = this.desks.get(id)!;
    const working = status === 'working';
    if (!still) d.phase += dt * (working ? 1.2 + level * 5.3 : status === 'thinking' ? 2.1 : 0.8);
    if (repaint || status !== d.lastStatus) {
      d.display.geometry = this.screens.frame(status, still ? 0 : d.phase);
      d.lastStatus = status;
    }
    const lit = hovered ? 1.35 : status === 'idle' ? 0 : working ? 0.76 + (still ? 0 : level * 0.22) : 0.76;
    d.bulb.emissiveIntensity = lit;
    d.halo.visible = lit > 0;
    d.halo.material.opacity = lit * 0.46;
    d.shadow.position.set(x, 0.019, z);
    d.alert.visible = status === 'waiting';
    if (d.alert.visible) {
      d.alert.position.set(x, 0.023, z);
      d.alert.scale.setScalar(still ? 1 : 1.04 + 0.12 * Math.sin(t * 3.4));
    }
  }

  ambient(t: number) {
    for (let i = 0; i < this.disks.length; i++) {
      const led = this.disks[i];
      const power = 0.6 + 0.32 * Math.sin(t * 1.9 + i);
      led.color.setRGB(0.28 * power, 0.69 * power, 0.46 * power);
    }
    for (const toy of this.toys) {
      const age = t - toy.kicked;
      const kick = Math.exp(-age * 3);
      if (toy.kind === 'plant') {
        toy.moving.rotation.z = 0.018 * Math.sin(t * 0.79 + toy.seed) + kick * Math.sin(age * 21) * 0.24;
        toy.moving.rotation.x = 0.013 * Math.sin(t + toy.seed);
      } else {
        toy.moving.rotation.z = kick * Math.sin(age * 16) * 0.085;
        for (let i = 0; toy.glass && i < toy.glass.length; i++) {
          const b = toy.glass[i];
          const u = (t * 0.34 + i * 0.31 + toy.seed + (1 - kick) * 0.65) % 1;
          b.position.y = 0.064 + u * 0.24;
          b.scale.setScalar((0.011 + i * 0.003) * Math.sin(u * Math.PI));
        }
      }
    }
    for (let i = 0; i < this.motes.length; i++) {
      const m = this.motes[i];
      m.position.y = 0.061 * Math.sin(t * 0.35 + i);
      m.position.x = 0.053 * Math.cos(t * 0.27 + i);
      m.rotation.z = 0.035 * Math.sin(t * 0.32 + i);
    }
  }

  private occlude(x: number, y: number, z: number, w: number, h: number, d: number) {
    this.occluders.push(new THREE.Box3(new THREE.Vector3(x, y, z), new THREE.Vector3(x + w, y + h, z + d)));
  }

  toyAt(cursor: THREE.Vector2, camera: THREE.Camera) {
    this.ray.setFromCamera(cursor, camera);
    let nearest: { toy: Toy; distance: number } | undefined;
    for (const toy of this.toys) {
      const hit = this.ray.intersectObject(toy.body)[0];
      if (hit && (!nearest || nearest.distance > hit.distance)) nearest = { toy, distance: hit.distance };
    }
    if (nearest) {
      const distance = nearest.distance;
      const ray = this.ray.ray;
      if (this.occluders.some(box => ray.intersectBox(box, this.hit) && this.hit.distanceTo(ray.origin) < distance - 0.008)) return;
    }
    return nearest;
  }

  clear() {
    this.root.clear();
    this.kit.clear();
    for (const r of this.owned) r.dispose();
    this.owned = [];
    this.desks.clear();
    this.toys = [];
    this.motes = [];
    this.occluders = [];
    this.disks = [];
  }

  dispose() {
    this.clear();
    this.kit.dispose();
    this.screens.dispose();
    this.sky.map?.dispose();
    for (const r of [this.sky, this.soft, this.plane, this.ball, this.ring, this.amber, this.contact, this.glass, this.air, this.mote]) r.dispose();
  }
}
