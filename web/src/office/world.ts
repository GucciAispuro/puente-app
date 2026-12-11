// The office itself: one room per project, a desk per agent, and the camera
// that looks at it. It is told who is in which room and what each is doing;
// the agents (plush.ts) take it from there.
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { Studio, WALL, CELL_W, CELL_D, seedOf } from './studio';
import { levelOf } from '../pulse';
import type { Avatar, Status } from '../store';
import { Plush, TAG_GAP, disposeShared, type Inks, type Scene } from './plush';

export type RoomSpec = { id: string; name: string; agents: { id: string; avatar: Avatar; status: Status }[] };
export type Look = { dark: boolean; text: string; accent: string; inks: Inks };
export type Anchor = { x: number; y: number; unit: number; shown: boolean };

const blankAnchor = (): Anchor => ({ x: 0, y: 0, unit: 0, shown: false });
const faceAnchor = () => ({ ...blankAnchor(), radius: 0, left: 0, right: 0, top: 0, bottom: 0, badgeX: 0, badgeY: 0, badgeRadius: 0 });
type Actor = { plush: Plush; head: Anchor; tag: Anchor; face: ReturnType<typeof faceAnchor> };

type Options = {
  /** Motion kept to what a status needs: nobody wanders, nothing bobs. */
  still: boolean;
  onTap(id: string | null): void;
  onHover(id: string | null): void;
  /** After every frame, so what is drawn over the scene can follow it. */
  onFrame(): void;
};

const GAP = 0.58;
const AISLE = 0.76;
const VIEW = { wide: { polar: 0.92, azimuth: 0.48 }, tall: { polar: 0.66, azimuth: 0.2 } };
const HUES = [258, 152, 22, 200, 330, 46, 176, 290, 96, 6];
type Footprint = { x: number; z: number; w: number; d: number; height: number };

export class World {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(30, 1, 0.5, 300);
  private controls: OrbitControls;
  private sun: THREE.DirectionalLight;
  private studio: Studio;
  private environment: THREE.WebGLRenderTarget;
  private actors: Actor[] = [];
  private anchors = new Map<string, Actor>();
  private fronts = new Map<string, Footprint & { ink: string }>();
  private frame: Scene;
  private projected = blankAnchor();
  private width = 1;
  private height = 1;
  private navigating = false;
  private footprints: Footprint[] = [];
  private glide: { eye: THREE.Vector3; target: THREE.Vector3 } | null = null;
  private nextPaint = 0;
  private interval: number;
  private dirty = true;
  private lastOverlay = 0;
  private cameraActiveUntil = 0;
  private cursor = new THREE.Vector2();
  private anchor = new THREE.Vector3();
  private ring: THREE.Mesh;
  private plushes = new Map<string, Plush>();
  private avatars = new Map<string, string>();
  private layout = '';
  private bounds = { x0: -4, x1: 4, z0: -4, z1: 4 };
  private selected: string | null = null;
  private hovered: string | null = null;
  private time = 0;
  private last = performance.now() / 1000;
  private resize: ResizeObserver;
  private down: { x: number; y: number; at: number } | null = null;
  private v = new THREE.Vector3();
  private w = new THREE.Vector3();
  private fitted = false;
  private overview = true;
  private rooms: RoomSpec[] = [];
  private shape = 0;

  constructor(
    private host: HTMLElement,
    private look: Look,
    private opts: Options,
  ) {
    this.frame = { camera: this.camera, dt: 0, time: 0, level: 0, still: opts.still };
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
    const touch = window.matchMedia('(any-pointer: coarse)').matches;
    this.interval = 1 / (touch ? 30 : 60);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, touch ? 1.5 : 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = look.dark ? 1.03 : 0.96;
    this.renderer.setClearColor(0, 0);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    const canvas = this.renderer.domElement;
    canvas.className = 'office-canvas';
    host.prepend(canvas);

    const generator = new THREE.PMREMGenerator(this.renderer);
    const room = new RoomEnvironment();
    try {
      this.environment = generator.fromScene(room, 0.04, 0.1, 100, { size: 64 });
    } finally {
      room.dispose();
      generator.dispose();
    }
    this.scene.environment = this.environment.texture;
    this.scene.environmentIntensity = look.dark ? 0.34 : 0.43;
    this.scene.add(new THREE.HemisphereLight('#ccddff', look.dark ? '#686079' : '#c4aaa0', look.dark ? 1.13 : 1.24));
    const hour = new Date().getHours();
    this.sun = new THREE.DirectionalLight(hour < 8 || hour >= 17 ? '#ffd5ad' : '#ffe7c9', look.dark ? 2.15 : 2.05);
    this.sun.castShadow = true;
    const resolution = touch ? 1024 : 2048;
    this.sun.shadow.mapSize.set(resolution, resolution);
    this.sun.shadow.bias = -0.00028;
    this.sun.shadow.normalBias = 0.012;
    this.sun.shadow.radius = 2.4;
    const rim = new THREE.DirectionalLight('#a5caff', look.dark ? 1.44 : 1);
    rim.position.set(-4, 3, -3);
    this.studio = new Studio(look);
    this.scene.add(this.sun, this.sun.target, rim, this.studio.root);

    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.53, 0.565, 48), new THREE.MeshBasicMaterial({ color: look.accent, transparent: true, opacity: 0.9, depthWrite: false }));
    this.ring.rotation.x = -Math.PI / 2;
    this.ring.visible = false;
    this.scene.add(this.ring);

    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = !opts.still;
    this.controls.dampingFactor = touch ? 0.21 : 0.12;
    this.controls.screenSpacePanning = false;
    this.controls.zoomToCursor = true;
    this.controls.mouseButtons = { LEFT: THREE.MOUSE.PAN, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.ROTATE };
    this.controls.touches = { ONE: THREE.TOUCH.PAN, TWO: THREE.TOUCH.DOLLY_ROTATE };
    // The rooms are open toward the front and the right: the camera stays on that side.
    this.controls.minPolarAngle = 0.5;
    this.controls.maxPolarAngle = 1.2;
    this.controls.minAzimuthAngle = -0.15;
    this.controls.maxAzimuthAngle = 1.25;
    this.controls.minDistance = 2.8;
    this.controls.addEventListener('start', this.beginGesture);
    this.controls.addEventListener('end', this.endGesture);
    this.controls.addEventListener('change', this.redraw);

    canvas.addEventListener('pointerdown', this.onDown);
    canvas.addEventListener('pointerup', this.onUp);
    canvas.addEventListener('pointermove', this.onMove);
    canvas.addEventListener('pointerleave', this.onLeave);
    canvas.addEventListener('contextmenu', this.noMenu);
    canvas.addEventListener('pointercancel', this.cancelTap);
    document.addEventListener('visibilitychange', this.visibility);

    this.resize = new ResizeObserver(() => this.size());
    this.resize.observe(host);
    this.visibility();
  }

  // ---- what is in it ---------------------------------------------------------------

  /** Who is in which room, and what each is doing. The rooms are rebuilt only when someone comes, goes or moves. */
  sync(rooms: RoomSpec[]) {
    this.dirty = true;
    this.rooms = rooms;
    if (document.hidden) return;
    const layout = rooms.map((r) => `${r.id}:${r.name}:${r.agents.map((a) => a.id).join(',')}`).join('|');
    const rebuilt = layout !== this.layout;
    if (rebuilt) {
      this.layout = layout;
      this.build(rooms);
    }
    this.actors.length = 0;
    const seen = new Set<string>();
    for (const room of rooms) {
      const crew: Plush[] = [];
      for (const a of room.agents) {
        seen.add(a.id);
        const signature = JSON.stringify(a.avatar);
        if (this.avatars.get(a.id) !== signature) {
          this.plushes.get(a.id)?.dispose();
          this.plushes.delete(a.id);
          this.avatars.set(a.id, signature);
        }
        let plush = this.plushes.get(a.id);
        const fresh = !plush;
        if (!plush) {
          plush = new Plush(a.id, a.avatar, this.look.inks);
          this.plushes.set(a.id, plush);
          this.scene.add(plush.root);
        }
        plush.station = this.studio.desks.get(a.id)!;
        if (fresh || rebuilt) plush.settle(a.status);
        else plush.status = a.status;
        let actor = this.anchors.get(a.id);
        if (!actor || actor.plush !== plush) {
          actor = { plush, head: blankAnchor(), tag: blankAnchor(), face: faceAnchor() };
          this.anchors.set(a.id, actor);
        }
        this.actors.push(actor);
        crew.push(plush);
      }
      for (const p of crew) p.peers = crew.filter((o) => o !== p);
    }
    for (const [id, plush] of this.plushes) {
      if (seen.has(id)) continue;
      plush.dispose();
      this.plushes.delete(id);
      this.avatars.delete(id);
      this.anchors.delete(id);
    }
    if (this.selected && !seen.has(this.selected)) this.selected = null;
    if (!rooms.length) this.fitted = false;
    if (rebuilt && (!this.fitted || this.overview) && rooms.length) {
      this.fit();
      this.fitted = true;
    }
  }

  setSelected(id: string | null) {
    if (id === this.selected) return;
    this.dirty = true;
    this.selected = id;
    this.glide = null;
    const plush = id ? this.plushes.get(id) : null;
    if (!plush) return;
    if (!this.opts.still) plush.greet(true);
    if (this.navigating || document.hidden || performance.now() / 1000 < this.cameraActiveUntil) return;
    const a = this.project(plush.target(this.anchor));
    const face = this.faceOf(plush.id);
    const mx = Math.min(28, this.width * 0.035), my = Math.min(32, this.height * 0.045);
    const left = face?.unit ? face.left : a.x, right = face?.unit ? face.right : a.x;
    const top = face?.unit ? face.top : a.y, bottom = face?.unit ? face.bottom : a.y;
    const dx = left < mx ? left - mx : Math.max(0, right - this.width + mx);
    const dy = top < my ? top - my : Math.max(0, bottom - this.height + my);
    if (Math.abs(dx) + Math.abs(dy) < 1 || a.unit <= 0) return;
    // Pan just far enough to clear the edge. The bubble can flip above or below.
    this.overview = false;
    this.v.setFromMatrixColumn(this.camera.matrixWorld, 0).multiplyScalar(dx / a.unit);
    this.w.setFromMatrixColumn(this.camera.matrixWorld, 1).multiplyScalar(-dy / a.unit);
    this.v.add(this.w);
    this.moveCamera(this.camera.position.clone().add(this.v), this.controls.target.clone().add(this.v), this.opts.still);
  }

  /** How this agent behaves with nothing to do, in a word. */
  temperOf(id: string) {
    return this.plushes.get(id)?.temper ?? '';
  }

  // ---- building ------------------------------------------------------------------

  private build(rooms: RoomSpec[]) {
    this.studio.clear();
    this.fronts.clear();
    this.glide = null;
    const pack = (cap: number, limit: number) => {
      let x = 0, z = 0, deep = 0;
      const placed = [];
      for (const room of rooms) {
        const n = Math.max(1, room.agents.length);
        const cols = Math.min(n, cap, n <= 4 ? 2 : 3);
        const w = Math.max(3.1, cols * CELL_W + 0.28);
        const d = Math.ceil(n / cols) * CELL_D + 1.31;
        if (x > 0 && x + w > limit) { x = 0; z += deep + AISLE; deep = 0; }
        placed.push({ room, x, z, w, d, cols, height: WALL });
        x += w + GAP;
        deep = Math.max(deep, d);
      }
      const width = Math.max(1, ...placed.map(p => p.x + p.w));
      const depth = Math.max(1, ...placed.map(p => p.z + p.d));
      for (const p of placed) { p.x -= width / 2; p.z -= depth / 2; }
      return { placed, width, depth, distance: this.framing(placed).distance };
    };
    let best = pack(3, Infinity);
    for (const cap of this.camera.aspect < 0.8 ? [1, 2, 3] : [2, 3]) {
      const across = pack(cap, Infinity);
      for (const end of across.placed) {
        const candidate = pack(cap, end.x + across.width / 2 + end.w + 0.01);
        if (candidate.distance < best.distance - 0.06) best = candidate;
      }
    }
    const { placed, width, depth } = best;
    this.bounds = { x0: -width / 2, x1: width / 2, z0: -depth / 2, z1: depth / 2 };
    this.footprints = [...placed];
    const taken = new Set<number>();
    for (const p of placed) {
      let hue = seedOf(p.room.id) % HUES.length;
      for (let i = 0; i < HUES.length && taken.has(hue); i++) hue = (hue + 1) % HUES.length;
      taken.add(hue);
      this.fronts.set(p.room.id, { ...p, ink: `hsl(${HUES[hue]}, ${this.look.dark ? '68%, 82%' : '48%, 29%'})` });
      this.studio.room(p.room, p.x, p.z, p.w, p.d, p.cols, HUES[hue]);
    }

    // Leave the aisles clear. A terrace only fits inside a genuinely empty bay.
    for (const r of placed) {
      const x = r.x + r.w + GAP;
      const z = r.z + (r.d - 1.86) / 2;
      if (x + 2.42 > width / 2 || placed.some(p => p.x < x + 2.6 && p.x + p.w > x - 0.18 && p.z < z + 2.04 && p.z + p.d > z - 0.18)) continue;
      this.studio.terrace(x + 1.21, z + 0.93, GAP);
      this.footprints.push({ x, z, w: 2.42, d: 1.86, height: 0.68 });
      break;
    }
    this.studio.finish();
    const reach = Math.hypot(width, depth) / 2 + 1.3;
    this.sun.position.set(reach * 0.88, reach * 1.6, reach * 0.65);
    this.sun.target.position.set(0, 0, 0);
    const cam = this.sun.shadow.camera;
    cam.left = cam.bottom = -reach;
    cam.right = cam.top = reach;
    cam.near = 1;
    cam.far = reach * 4;
    cam.updateProjectionMatrix();
  }

  // Fit the occupied islands in camera space. Empty corners between rows cost no margin.
  private framing(rooms: Footprint[]) {
    const { polar, azimuth } = this.camera.aspect < 0.8 ? VIEW.tall : VIEW.wide;
    const from = new THREE.Vector3(Math.sin(polar) * Math.sin(azimuth), Math.cos(polar), Math.sin(polar) * Math.cos(azimuth));
    const right = new THREE.Vector3(from.z, 0, -from.x).normalize();
    const up = from.clone().cross(right);
    const tv = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)) * 0.94;
    const th = tv * this.camera.aspect;
    let l = Infinity, r = -Infinity, b = Infinity, t = -Infinity;
    for (const room of rooms) {
      for (const x of [room.x - 0.17, room.x + room.w + 0.13])
        for (const z of [room.z - 0.17, room.z + room.d + 0.13])
          for (const y of [-0.32, room.height + 0.12]) {
            const v = this.v.set(x, y, z);
            const near = v.dot(from);
            l = Math.min(l, v.dot(right) - near * th);
            r = Math.max(r, v.dot(right) + near * th);
            b = Math.min(b, v.dot(up) - near * tv);
            t = Math.max(t, v.dot(up) + near * tv);
          }
    }
    const target = new THREE.Vector3();
    let distance = 5;
    if (rooms.length) {
      target.addScaledVector(right, (l + r) / 2).addScaledVector(up, (b + t) / 2);
      const offset = (0.62 - target.y) / from.y;
      target.addScaledVector(from, offset);
      distance = Math.max(3, Math.max((r - l) / (2 * th), (t - b) / (2 * tv)) - offset);
    }
    return { target, eye: target.clone().addScaledVector(from, distance), distance };
  }

  fit() {
    this.overview = true;
    const { eye, target, distance } = this.framing(this.footprints);
    this.controls.maxDistance = distance * 1.85;
    this.camera.far = Math.max(100, distance * 4);
    this.camera.updateProjectionMatrix();
    this.moveCamera(eye, target, !this.fitted || this.opts.still);
  }

  private moveCamera(eye: THREE.Vector3, target: THREE.Vector3, immediate: boolean) {
    if (this.navigating) return;
    const dx = THREE.MathUtils.clamp(target.x, this.bounds.x0 - 1, this.bounds.x1 + 1) - target.x;
    const dz = THREE.MathUtils.clamp(target.z, this.bounds.z0 - 1, this.bounds.z1 + 1) - target.z;
    target.x += dx; eye.x += dx;
    target.z += dz; eye.z += dz;
    if (!immediate) {
      this.glide = { eye, target };
      return;
    }
    this.glide = null;
    this.camera.position.copy(eye);
    this.controls.target.copy(target);
    this.controls.update();
  }

  private redraw = () => {
    this.dirty = true;
    this.cameraActiveUntil = performance.now() / 1000 + 0.18;
  };
  private beginGesture = () => { this.navigating = true; this.cancelGlide(); };
  private endGesture = () => { this.navigating = false; };
  private cancelGlide = () => { this.glide = null; this.overview = false; };
  private cancelTap = () => { this.down = null; };

  private size() {
    if (document.hidden) return;
    const w = this.width = Math.max(1, this.host.clientWidth);
    const h = this.height = Math.max(1, this.host.clientHeight);
    this.renderer.setSize(w, h, false);
    this.dirty = true;
    const changed = this.camera.aspect !== w / h;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    // A window of another shape (a phone turned on its side) wraps the rooms another way.
    const shape = Math.round(Math.log2(w / h) * 2);
    if (shape !== this.shape) {
      this.shape = shape;
      if (this.rooms.length) {
        this.layout = '';
        this.fitted = false;
        this.sync(this.rooms);
      }
    } else if (changed && this.fitted && this.overview) this.fit();
  }

  /** Where a point of the scene lands on the host element, and how many pixels a unit of it measures there. */
  private project(p: THREE.Vector3): Anchor {
    const view = this.v.copy(p).applyMatrix4(this.camera.matrixWorldInverse);
    return this.fromView(view.x, view.y, -view.z, this.projected);
  }

  private fromView(x: number, y: number, depth: number, out: Anchor) {
    out.unit = this.height * this.camera.projectionMatrix.elements[5] / (2 * Math.max(0.001, depth));
    out.x = this.width * 0.5 + x * out.unit;
    out.y = this.height * 0.5 - y * out.unit;
    out.shown = depth > 0 && out.x >= -16 && out.x <= this.width + 16 && out.y >= -16 && out.y <= this.height + 16;
    return out;
  }

  private measureActor(actor: Actor) {
    const { left, right, bottom, top, radius, depth } = actor.plush.outline;
    const x = (left + right) / 2;
    const peak = actor.plush.crown(this.anchor).applyMatrix4(this.camera.matrixWorldInverse);
    this.fromView(peak.x, peak.y, -peak.z, actor.head);
    this.fromView(x, top + TAG_GAP, depth, actor.tag);
    const f = actor.face;
    this.fromView(x, (bottom + top) / 2, depth, f);
    f.radius = radius * f.unit;
    f.badgeX = this.width / 2 + actor.plush.outline.badgeX * f.unit;
    f.badgeY = this.height / 2 - actor.plush.outline.badgeY * f.unit;
    f.badgeRadius = actor.plush.outline.badgeRadius * f.unit;
    f.left = this.width / 2 + left * f.unit;
    f.right = this.width / 2 + right * f.unit;
    f.top = this.height / 2 - top * f.unit;
    f.bottom = this.height / 2 - bottom * f.unit;
    f.shown = depth > 0 && f.right >= 0 && f.left <= this.width && f.bottom >= 0 && f.top <= this.height;
  }

  headOf(id: string) { return this.anchors.get(id)?.head ?? null; }
  tagOf(id: string) { return this.anchors.get(id)?.tag ?? null; }
  faceOf(id: string) { return this.anchors.get(id)?.face ?? null; }

  roomInk(id: string) { return this.fronts.get(id)?.ink; }

  // Alternate locations keep a room title visible while panning.
  roomLabelOf(id: string, spot: number) {
    const room = this.fronts.get(id);
    if (!room) return null;
    if (spot === 9) {
      // At close zoom the aisle can be offscreen while the room still fills the window.
      let l = Infinity, r = -Infinity, t = Infinity, b = -Infinity;
      for (let i = 0; i < 8; i++) {
        const at = this.project(this.anchor.set(room.x + (i & 1 ? room.w : 0), i & 2 ? WALL : 0, room.z + (i & 4 ? room.d : 0)));
        if (this.v.z >= -0.01) continue;
        l = Math.min(l, at.x); r = Math.max(r, at.x);
        t = Math.min(t, at.y); b = Math.max(b, at.y);
      }
      l = Math.max(0, l); r = Math.min(this.width, r);
      t = Math.max(0, t); b = Math.min(this.height, b);
      if (r - l < 24 || b - t < 20) return null;
      const at = this.projected;
      at.x = (l + r) / 2; at.y = Math.max(t + 10, b - 19);
      at.shown = true;
      return at;
    }
    const x = room.x + room.w * (spot % 3 === 0 ? 0.5 : spot % 3 === 1 ? 0.26 : 0.74);
    // Along the top of its own back wall first: from the usual camera the next room's wall hides the front
    // aisle, and a title down there reads as the name of that other room.
    const z = spot < 3 ? room.z + 0.02 : spot < 6 ? room.z + room.d - 0.52 : room.z + room.d - 0.95;
    return this.project(this.anchor.set(x, spot < 3 ? WALL + 0.2 : 0.05, z));
  }

  private pick(clientX: number, clientY: number) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const px = clientX - rect.left;
    const py = clientY - rect.top;
    let best: string | null = null;
    let nearest = Infinity;
    let onHead = false;
    for (let i = 0; i < this.actors.length; i++) {
      const { plush, face } = this.actors[i];
      if (!face.shown) continue;
      const offset = Math.hypot(px - face.x, py - face.y);
      const badge = face.badgeRadius > 0 && Math.hypot(px - face.badgeX, py - face.badgeY) <= face.badgeRadius + 2;
      if (!badge && offset > Math.max(18, face.radius + 3)) continue;
      const depth = plush.target(this.anchor).distanceTo(this.camera.position);
      if (depth >= nearest) continue;
      nearest = depth;
      best = plush.id;
      onHead = badge || offset <= face.radius;
    }
    this.cursor.set(2 * px / rect.width - 1, 1 - 2 * py / rect.height);
    const prop = this.studio.toyAt(this.cursor, this.camera);
    if (prop && (!onHead || prop.distance < nearest)) return { id: null, toy: prop.toy };
    if (best) {
      this.dirty = true;
      const plush = this.plushes.get(best)!;
      const face = this.anchors.get(best)!.face;
      plush.lookX = THREE.MathUtils.clamp((px - face.x) / (face.unit * 0.42), -1, 1);
      plush.lookY = THREE.MathUtils.clamp((face.y - py) / (face.unit * 0.42), -1, 1);
    }
    return { id: best, toy: null };
  }

  private onDown = (e: PointerEvent) => {
    this.cancelGlide();
    this.down = e.isPrimary ? { x: e.clientX, y: e.clientY, at: performance.now() } : null;
  };

  private onUp = (e: PointerEvent) => {
    const d = this.down;
    this.down = null;
    // A click, not the end of a drag.
    if (!d || e.button !== 0 || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 7 || performance.now() - d.at > 600) return;
    const { id, toy } = this.pick(e.clientX, e.clientY);
    if (toy) {
      if (!this.opts.still) toy.kicked = this.time;
      return;
    }
    this.opts.onTap(id);
  };

  private onMove = (e: PointerEvent) => {
    if (this.down && Math.hypot(e.clientX - this.down.x, e.clientY - this.down.y) > 7) this.down = null;
    if (e.pointerType !== 'mouse' || e.buttons || this.down) return;
    const hit = this.pick(e.clientX, e.clientY);
    this.hover(hit.id);
    this.renderer.domElement.style.cursor = hit.id || hit.toy ? 'pointer' : '';
  };

  private onLeave = () => { this.hover(null); this.renderer.domElement.style.cursor = ''; };

  private noMenu = (e: Event) => e.preventDefault();

  private hover(id: string | null) {
    if (id === this.hovered) return;
    this.dirty = true;
    this.hovered = id;
    if (id && !this.opts.still) this.plushes.get(id)?.greet(false);
    this.renderer.domElement.style.cursor = id ? 'pointer' : '';
    this.opts.onHover(id);
  }

  // ---- every frame -----------------------------------------------------------------

  private tick = () => {
    if (document.hidden) return;
    const now = performance.now() / 1000;
    const elapsed = now - this.last;
    const interval = this.glide || now < this.cameraActiveUntil ? 1 / 60 : this.interval;
    if (elapsed < interval - 0.001) return;
    const dt = Math.min(0.05, elapsed);
    this.last = now;
    this.time += dt;
    if (this.glide) {
      const k = 1 - Math.exp(-dt * 6.4);
      this.camera.position.lerp(this.glide.eye, k);
      this.controls.target.lerp(this.glide.target, k);
      if (this.camera.position.distanceToSquared(this.glide.eye) + this.controls.target.distanceToSquared(this.glide.target) < 0.00003) {
        this.moveCamera(this.glide.eye, this.glide.target, true);
      }
    }
    const t = this.controls.target;
    t.x = Math.max(this.bounds.x0 - 1, Math.min(this.bounds.x1 + 1, t.x));
    t.z = Math.max(this.bounds.z0 - 1, Math.min(this.bounds.z1 + 1, t.z));

    this.controls.update();
    if (this.opts.still && !this.dirty) {
      // Text can reflow even while the entire floor is still.
      if (now - this.lastOverlay > 0.16) { this.opts.onFrame(); this.lastOverlay = now; }
      return;
    }
    this.dirty = false;
    this.camera.updateMatrixWorld();

    const scene = this.frame;
    scene.dt = dt;
    scene.time = this.time;
    const repaint = this.time >= this.nextPaint;
    if (repaint) this.nextPaint = this.time + 1 / 6;
    for (let i = 0; i < this.actors.length; i++) {
      const actor = this.actors[i];
      const plush = actor.plush;
      const id = plush.id;
      scene.level = levelOf(id);
      plush.hovered = id === this.hovered;
      plush.update(scene);
      this.measureActor(actor);
      this.studio.deskFrame(id, plush.x, plush.z, plush.status, scene.level, plush.hovered, this.time, dt, repaint, this.opts.still);
    }
    if (!this.opts.still) this.studio.ambient(this.time);

    const chosen = this.selected ? this.plushes.get(this.selected) : null;
    this.ring.visible = !!chosen;
    if (chosen) {
      this.ring.position.set(chosen.x, 0.028, chosen.z);
      this.ring.scale.setScalar(this.opts.still ? 1 : 1 + Math.sin(this.time * 4) * 0.04);
    }

    this.renderer.render(this.scene, this.camera);
    this.opts.onFrame();
  };

  private visibility = () => {
    this.last = performance.now() / 1000;
    if (!document.hidden) {
      this.size();
      this.sync(this.rooms);
    }
    this.renderer.setAnimationLoop(document.hidden ? null : this.tick);
  };

  dispose() {
    this.renderer.setAnimationLoop(null);
    this.resize.disconnect();
    const canvas = this.renderer.domElement;
    canvas.removeEventListener('pointerdown', this.onDown);
    canvas.removeEventListener('pointerup', this.onUp);
    canvas.removeEventListener('pointermove', this.onMove);
    canvas.removeEventListener('pointerleave', this.onLeave);
    canvas.removeEventListener('contextmenu', this.noMenu);
    canvas.removeEventListener('pointercancel', this.cancelTap);
    document.removeEventListener('visibilitychange', this.visibility);
    this.controls.removeEventListener('start', this.beginGesture);
    this.controls.removeEventListener('end', this.endGesture);
    this.controls.removeEventListener('change', this.redraw);
    this.controls.dispose();
    for (const plush of this.plushes.values()) plush.dispose();
    this.plushes.clear();
    this.actors.length = 0;
    this.anchors.clear();
    this.fronts.clear();
    this.studio.dispose();
    this.sun.shadow.dispose();
    this.scene.environment = null;
    this.environment.dispose();
    this.ring.geometry.dispose();
    (this.ring.material as THREE.Material).dispose();
    disposeShared();
    this.renderer.dispose();
    canvas.remove();
  }
}
