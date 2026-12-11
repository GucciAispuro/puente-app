import * as THREE from 'three';
import type { Status } from '../store';

function canvas(w: number, h: number) {
  const paper = document.createElement('canvas');
  paper.width = w;
  paper.height = h;
  return paper.getContext('2d')!;
}

function texture(ctx: CanvasRenderingContext2D) {
  const map = new THREE.CanvasTexture(ctx.canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  return map;
}

// Small tiles give the wood a grain and the fabric a nap that disappear naturally at a distance.
export function finishTexture(kind: 'wood' | 'felt') {
  const w = kind === 'wood' ? 128 : 64, h = 64;
  const pixels = new Uint8Array(w * h * 4);
  let seed = 917;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const noise = seed / 4294967296;
    const u = 2 * Math.PI * x / w, v = 2 * Math.PI * y / h;
    const grain = Math.cos(v * 7 + 1.6 * Math.sin(u) + 0.6 * Math.sin(u * 2 + v));
    const value = kind === 'wood' ? 249 - 19 * Math.max(0, grain) ** 5 - 4 * noise : 90 + 73 * noise + 22 * Math.sin(u * 16) * Math.cos(v * 16);
    const at = (y * w + x) * 4;
    pixels[at] = pixels[at + 1] = pixels[at + 2] = value;
    pixels[at + 3] = 255;
  }
  const map = new THREE.DataTexture(pixels, w, h);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.magFilter = THREE.LinearFilter;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.generateMipmaps = true;
  map.needsUpdate = true;
  return map;
}

export function glowTexture() {
  const ctx = canvas(64, 64);
  const soft = ctx.createRadialGradient(32, 32, 0, 32, 32, 31);
  soft.addColorStop(0, 'rgba(255,255,255,0.96)');
  soft.addColorStop(0.4, 'rgba(255,255,255,0.62)');
  soft.addColorStop(0.78, 'rgba(255,255,255,0.12)');
  soft.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = soft;
  ctx.fillRect(0, 0, 64, 64);
  return texture(ctx);
}

// The view through the glass is printed once for the whole office.
export function skyTexture(dark: boolean) {
  const hour = new Date().getHours();
  const dusk = hour < 8 || hour >= 17;
  const ctx = canvas(256, 128);
  const sky = ctx.createLinearGradient(0, 0, 0, 128);
  sky.addColorStop(0, dark ? '#283a62' : dusk ? '#94abce' : '#81bcda');
  sky.addColorStop(1, dark ? (dusk ? '#be8792' : '#98a6bc') : '#ffdeaf');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, 256, 128);
  ctx.fillStyle = dark ? '#ffecbf' : '#fff1c5';
  ctx.beginPath();
  ctx.arc(183, dark ? 35 : 45, dark ? 10 : 17, 0, Math.PI * 2);
  ctx.fill();
  if (dark) {
    for (let i = 1; i < 25; i++) ctx.fillRect((i * 101) % 256, (i * 41) % 77, i % 3 ? 1 : 2, 2);
  } else {
    for (let i = 0; i < 3; i++) {
      ctx.beginPath();
      ctx.ellipse(43 + i * 79, 33 + i % 2 * 19, 19 - i * 3, 2.5, -0.04, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  for (let layer = 0; layer < 2; layer++) {
    ctx.fillStyle = dark ? ['#63708d', '#414e70'][layer] : ['#adc2ba', '#7f9d9e'][layer];
    ctx.beginPath();
    ctx.moveTo(0, 128);
    for (let x = 0; x <= 256; x += 4) ctx.lineTo(x, 88 + layer * 22 + 10 * Math.sin(x * 0.026 + layer) + 4 * Math.cos(x * 0.054));
    ctx.lineTo(256, 128);
    ctx.fill();
  }
  return texture(ctx);
}

const states: Status[] = ['idle', 'working', 'thinking', 'waiting', 'blocked', 'done'];
const tint = ['#527783', '#78dbbf', '#a7a3f7', '#ffbc59', '#f07e80', '#73dfab'];
const frames = 8;
const W = 72;
const H = 48;

// Each monitor can advance at its own pace without uploading another texture.
export class Screens {
  readonly material: THREE.MeshBasicMaterial;
  private tiles = new Map<Status, THREE.PlaneGeometry[]>();

  constructor() {
    const ctx = canvas(W * frames, H * states.length);
    states.forEach((status, row) => {
      const tiles: THREE.PlaneGeometry[] = [];
      for (let frame = 0; frame < frames; frame++) {
        ctx.save();
        ctx.translate(frame * W, row * H);
        ctx.beginPath();
        ctx.rect(0, 0, W, H);
        ctx.clip();
        const color = tint[row];
        ctx.fillStyle = '#15252f';
        ctx.fillRect(0, 0, W, H);
        ctx.fillStyle = '#30404a';
        ctx.fillRect(0, 0, W, 7);
        ctx.fillStyle = color;
        ctx.fillRect(4, 3, 3, 2);
        ctx.fillRect(10, 3, 16, 2);
        if (status === 'working') {
          for (let i = 0; i < 8; i++) {
            const y = 9 + ((i * 5 - frame * 5 + 40) % 40);
            const x = 5 + (i % 3) * 4;
            ctx.fillStyle = ['#80d9cb', '#e4ae85', '#a5b8eb'][i % 3];
            ctx.fillRect(x, y, 9 + i % 4 * 4, 2);
            ctx.fillStyle = '#607f91';
            ctx.fillRect(x + 25, y, 7 + i % 3 * 4, 2);
          }
        } else if (status === 'thinking') {
          for (let i = 0; i < 3; i++) {
            const beat = (1 + Math.cos((frame / frames - i / 3) * Math.PI * 2)) / 2;
            ctx.globalAlpha = 0.42 + beat * 0.58;
            ctx.beginPath();
            ctx.arc(23 + i * 13, 27, 2.2 + beat * 1.6, 0, Math.PI * 2);
            ctx.fill();
          }
        } else if (status === 'idle') {
          ctx.fillStyle = '#315262';
          ctx.beginPath();
          ctx.ellipse(32 + Math.sin(frame * Math.PI / 4) * 10, 28, 11, 6, -0.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#6d969c';
          ctx.fillRect(51, 15, 2, 2);
        } else {
          ctx.strokeStyle = color;
          ctx.lineWidth = 3.5;
          ctx.lineCap = ctx.lineJoin = 'round';
          ctx.beginPath();
          if (status === 'waiting') {
            ctx.moveTo(21, 19); ctx.lineTo(29, 26); ctx.lineTo(21, 33);
            ctx.moveTo(35, 33); ctx.lineTo(48, 33);
          } else if (status === 'done') {
            ctx.moveTo(23, 27); ctx.lineTo(32, 34); ctx.lineTo(48, 18);
          } else {
            ctx.moveTo(27, 18); ctx.lineTo(44, 35);
            ctx.moveTo(44, 18); ctx.lineTo(27, 35);
          }
          ctx.stroke();
        }
        ctx.restore();
        const tile = new THREE.PlaneGeometry(0.49, 0.31);
        const uv = tile.getAttribute('uv');
        for (let i = 0; i < uv.count; i++) {
          uv.setXY(i, (frame + (0.5 + uv.getX(i) * (W - 1)) / W) / frames, 1 - (row + (0.5 + (1 - uv.getY(i)) * (H - 1)) / H) / states.length);
        }
        tiles.push(tile);
      }
      this.tiles.set(status, tiles);
    });
    const map = texture(ctx);
    map.generateMipmaps = false;
    map.minFilter = THREE.LinearFilter;
    this.material = new THREE.MeshBasicMaterial({ map, toneMapped: false });
  }

  frame(status: Status, phase = 0) {
    return this.tiles.get(status)![Math.floor(phase) % frames];
  }

  dispose() {
    for (const tiles of this.tiles.values()) for (const tile of tiles) tile.dispose();
    this.material.map?.dispose();
    this.material.dispose();
  }
}
