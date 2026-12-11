// Rigid toy parts are baked together by finish so the little details cost few draw calls.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { finishTexture } from './surfaces';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const finishes = {
  plaster: [0.98, 0], wood: [0.57, 0], enamel: [0.29, 0.08],
  steel: [0.33, 0.72], cloth: [0.96, 0], leaf: [0.51, 0],
} as const;
type Finish = keyof typeof finishes;
type Piece = { object: THREE.Object3D; geometry: THREE.BufferGeometry; finish: Finish; color: THREE.Color };

export class Workshop {
  private grain = finishTexture('wood');
  private shapes = new Map<string, THREE.BufferGeometry>();
  private coats = new Map<Finish, THREE.MeshStandardMaterial>();
  private batches = new Map<THREE.Object3D, Piece[]>();
  private baked: THREE.BufferGeometry[] = [];

  private shape(key: string, make: () => THREE.BufferGeometry) {
    let g = this.shapes.get(key);
    if (!g) {
      g = make();
      this.shapes.set(key, g);
    }
    return g;
  }

  private add(parent: THREE.Object3D, geometry: THREE.BufferGeometry, color: string, finish: Finish, x: number, y: number, z: number) {
    const object = new THREE.Object3D();
    object.position.set(x, y, z);
    let batch = this.batches.get(parent);
    if (!batch) this.batches.set(parent, batch = []);
    batch.push({ object, geometry, color: new THREE.Color(color), finish });
    return object;
  }

  box(p: THREE.Object3D, x: number, y: number, z: number, w: number, h: number, d: number, color: string, finish: Finish = 'plaster', radius = 0) {
    const g = radius
      ? this.shape(`round/${w}/${h}/${d}/${radius}`, () => new RoundedBoxGeometry(w, h, d, radius < 0.035 ? 1 : 2, radius))
      : this.shape('cube', () => new THREE.BoxGeometry());
    const part = this.add(p, g, color, finish, x, y, z);
    if (!radius) part.scale.set(w, h, d);
    return part;
  }

  oval(p: THREE.Object3D, x: number, y: number, z: number, rx: number, ry: number, rz: number, color: string, finish: Finish = 'enamel') {
    const obj = this.add(p, this.shape('oval', () => new THREE.SphereGeometry(1, 12, 8)), color, finish, x, y, z);
    obj.scale.set(rx, ry, rz);
    return obj;
  }

  drum(p: THREE.Object3D, x: number, y: number, z: number, top: number, bottom: number, height: number, color: string, finish: Finish = 'enamel') {
    const ratio = top / bottom;
    const g = this.shape(`drum/${ratio}`, () => new THREE.CylinderGeometry(ratio, 1, 1, 16));
    const part = this.add(p, g, color, finish, x, y, z);
    part.scale.set(bottom, height, bottom);
    return part;
  }

  hoop(p: THREE.Object3D, x: number, y: number, z: number, radius: number, tube: number, color: string) {
    const g = this.shape(`hoop/${radius}/${tube}`, () => new THREE.TorusGeometry(radius, tube, 6, 16));
    return this.add(p, g, color, 'enamel', x, y, z);
  }

  // A folded blade with a central ridge, tapered tip and a different colour on each side.
  blade(p: THREE.Object3D, x: number, y: number, z: number, size: number, yaw: number, color: string) {
    const g = this.shape('blade', () => {
      const leaf = new THREE.BufferGeometry();
      leaf.setAttribute('position', new THREE.Float32BufferAttribute([
        0, 0, 0, -0.23, 0.48, 0.23, 0, 0.56, 0.36,
        0, 0, 0, 0, 0.56, 0.36, 0.23, 0.48, 0.23,
        -0.23, 0.48, 0.23, 0, 0.82, 0.88, 0, 0.56, 0.36,
        0, 0.56, 0.36, 0, 0.82, 0.88, 0.23, 0.48, 0.23,
      ], 3));
      leaf.computeVertexNormals();
      return leaf;
    });
    const part = this.add(p, g, color, 'leaf', x, y, z);
    part.scale.setScalar(size);
    part.rotation.y = yaw;
    return part;
  }

  bake() {
    for (const [parent, parts] of this.batches) {
      const buckets = new Map<Finish, THREE.BufferGeometry[]>();
      for (const { object, geometry, color, finish } of parts) {
        object.updateMatrix();
        const g = geometry.index ? geometry.toNonIndexed() : geometry.clone();
        g.applyMatrix4(object.matrix);
        if (finish !== 'wood') g.deleteAttribute('uv');
        const n = g.getAttribute('position').count;
        const rgb = new Float32Array(n * 3);
        for (let i = 0; i < n; i++) color.toArray(rgb, i * 3);
        g.setAttribute('color', new THREE.BufferAttribute(rgb, 3));
        let bucket = buckets.get(finish);
        if (!bucket) buckets.set(finish, bucket = []);
        bucket.push(g);
      }
      for (const [finish, pieces] of buckets) {
        const g = mergeGeometries(pieces)!;
        for (const piece of pieces) piece.dispose();
        let mat = this.coats.get(finish);
        if (!mat) {
          const [roughness, metalness] = finishes[finish];
          mat = new THREE.MeshStandardMaterial({ roughness, metalness, map: finish === 'wood' ? this.grain : null, vertexColors: true, side: finish === 'leaf' ? THREE.DoubleSide : THREE.FrontSide });
          this.coats.set(finish, mat);
        }
        const m = new THREE.Mesh(g, mat);
        m.castShadow = m.receiveShadow = true;
        parent.add(m);
        this.baked.push(g);
      }
    }
    this.batches.clear();
    for (const shape of this.shapes.values()) shape.dispose();
    this.shapes.clear();
  }

  clear() {
    for (const geo of this.baked) geo.dispose();
    this.baked = [];
  }

  dispose() {
    this.clear();
    this.grain.dispose();
    for (const mat of this.coats.values()) mat.dispose();
  }
}
