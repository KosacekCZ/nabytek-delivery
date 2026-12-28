import * as THREE from 'three';
import type { P } from '../sim/city.ts';
import type { Site } from './environment.ts';
import { box, merge, Quads, tint } from './geo.ts';
import { weatherproof } from './weather.ts';

const UP = new THREE.Vector3(0, 1, 0);
/** How far the water and the river bed are below the banks. */
const WATER = 3.4, BED = 6;
const STONE = 0xc9bda4;

/** How far the ground drops under the river, at `bank` metres from its edge. */
export const riverBed = (bank: number) => (bank > 2 ? 0 : -BED * Math.min(1, (2 - bank) / 3));

/** Water between two stone quays. */
export function buildRiver({ scene, river, theme }: Site) {
  if (!river) return;
  const { points, half, level } = river, water = new Quads(), quay = new Quads(), stone = new THREE.Color(STONE), paving = new THREE.Color(theme.ground[1]);
  const blues = [0x3f8fb8, 0x4798bf].map((c) => new THREE.Color(c));
  const at = (i: number, d: number, y: number) => {
    const a = points[Math.max(0, i - 1)], b = points[Math.min(points.length - 1, i + 1)], l = Math.hypot(b.x - a.x, b.z - a.z);
    return new THREE.Vector3(points[i].x + ((b.z - a.z) / l) * d, y, points[i].z - ((b.x - a.x) / l) * d);
  };
  for (let i = 0; i < points.length - 1; i++) {
    const strip = (to: Quads, d0: number, y0: number, d1: number, y1: number, color: THREE.Color) => to.add(at(i, d0, y0), at(i + 1, d0, y0), at(i + 1, d1, y1), at(i, d1, y1), color, UP);
    for (let k = 0; k < 4; k++) strip(water, half * (k / 2 - 1), level - WATER, half * ((k + 1) / 2 - 1), level - WATER, blues[(i + k) % 2]);
    for (const side of [1, -1]) {
      strip(quay, side * half, level - BED, side * half, level - 0.06, stone);
      strip(quay, side * half, level - 0.06, side * (half + 1), level - 0.06, stone);
      strip(quay, side * (half + 1), level - 0.06, side * (half + 1), level - 0.3, stone);
      strip(quay, side * (half + 1), level - 0.08, side * (half + 8), level - 0.08, paving);
    }
  }
  const material = weatherproof(new THREE.MeshPhongMaterial({ vertexColors: true, side: THREE.DoubleSide, shininess: 90, specular: 0x9fd0e8 }));
  if (theme.lit) material.color.setScalar(theme.night ? 0.55 : 0.8);
  const surface = new THREE.Mesh(water.build(), material), walls = new THREE.Mesh(quay.build(), new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
  surface.receiveShadow = walls.receiveShadow = true;
  scene.add(surface, walls);
}

/** Stonework under a road wherever it crosses the river. `at` gives a place on the road; `half` is half the width of the deck. */
export function buildBridge({ scene, river, surface }: Site, length: number, at: (s: number, d: number) => P & { heading: number }, half: number, statues: boolean) {
  if (!river) return;
  const parts: THREE.BufferGeometry[] = [], m = new THREE.Matrix4(), step = 2;
  const place = (geo: THREE.BufferGeometry[], s: number, d: number, turn = 0) => {
    const p = at(s, d);
    m.makeRotationY(p.heading + turn).setPosition(p.x, deck(p.x, p.z), p.z);
    parts.push(...geo.map((g) => g.applyMatrix4(m)));
  };
  /** The road here, not the river bed below it. */
  const deck = (x: number, z: number) => surface(x, z) - riverBed(river.bank(x, z));
  let run = 0;
  for (let s = 0; s < length; s += step) {
    const c = at(s, 0), over = river.bank(c.x, c.z) < 3;
    if (!over) { run = 0; continue; }
    run += step;
    for (const side of [1, -1]) place([box(0.7, 1.9, step + 0.2, 0, -0.95, 0, STONE), box(1, 0.3, step + 0.2, 0, -0.1, 0, 0xe2d8c2)], s, side * half);
    if (run % 14 !== 6) continue;
    place([box(half * 2 + 3, BED, 2.6, 0, -BED / 2 - 0.4, 0, STONE), box(half * 2 + 1, 1, 6, 0, -1.7, 0, 0xb7aa90)], s, 0);
    if (statues) for (const side of [1, -1]) place(statue(), s, side * (half - 0.3), side > 0 ? -Math.PI / 2 : Math.PI / 2);
  }
  if (!parts.length) return;
  const mesh = new THREE.Mesh(merge(parts), new THREE.MeshLambertMaterial({ vertexColors: true }));
  mesh.castShadow = mesh.receiveShadow = true;
  scene.add(mesh);
}

const statue = () => {
  const dark = 0x4d4a44;
  return [
    box(1.5, 2.6, 1.5, 0, 1.3, 0, STONE), box(1.8, 0.3, 1.8, 0, 2.6, 0, 0xe2d8c2), tint(new THREE.CylinderGeometry(0.35, 0.75, 2.2, 8).translate(0, 3.8, 0), dark),
    tint(new THREE.SphereGeometry(0.34, 10, 8).translate(0, 5.2, 0), dark), box(0.25, 1.2, 0.25, 0.62, 4.6, 0.2, dark), box(0.12, 2.6, 0.12, 0.75, 4.7, 0.3, 0xd9b24a),
  ];
};
