import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/** Bake a flat colour into vertex colours so parts can share one material and one draw call. */
export function tint(geo: THREE.BufferGeometry, color: THREE.ColorRepresentation) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const c = new THREE.Color(color), n = g.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.toArray(a, i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  g.deleteAttribute('uv');
  return g;
}

export function merge(parts: THREE.BufferGeometry[]) {
  return mergeGeometries(parts)!;
}

export function box(w: number, h: number, d: number, x: number, y: number, z: number, color: THREE.ColorRepresentation) {
  return tint(new THREE.BoxGeometry(w, h, d).translate(x, y, z), color);
}

/** Triangle list built quad by quad with hard-edged colours. */
export class Quads {
  private pos: number[] = [];
  private col: number[] = [];
  private nor: number[] = [];

  add(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3, colors: THREE.Color | THREE.Color[], normal?: THREE.Vector3) {
    const n = normal ?? new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(d, a)).normalize();
    const v = [a, b, c, d];
    for (const i of [0, 1, 2, 0, 2, 3]) {
      v[i].toArray(this.pos, this.pos.length);
      n.toArray(this.nor, this.nor.length);
      (Array.isArray(colors) ? colors[i] : colors).toArray(this.col, this.col.length);
    }
  }

  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    return g;
  }
}

/** Small seeded generator for scenery, so every client sees the same island. */
export function random(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Rows of paving stones, light enough to be tinted. Repeats in both directions. */
export function cobbleTexture(anisotropy = 4) {
  const c = document.createElement('canvas'), g = c.getContext('2d')!, r = random(23), n = 16, cell = 512 / n;
  c.width = c.height = 512;
  g.fillStyle = '#77706a';
  g.fillRect(0, 0, 512, 512);
  for (let i = 0; i < n; i++) for (let j = -1; j < n; j++) {
    const v = 168 + r() * 52, x = j * cell + (i % 2 ? cell / 2 : 0);
    g.fillStyle = `rgb(${v},${v * 0.965},${v * 0.91})`;
    // The stone that is cut off on the right carries on at the left edge.
    for (const at of j < 0 ? [x, x + 512] : [x]) g.fillRect(at + 1.5, i * cell + 1.5, cell - 3 - r() * 2, cell - 3 - r() * 2);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = anisotropy;
  return t;
}
