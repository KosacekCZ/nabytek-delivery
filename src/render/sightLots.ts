import * as THREE from 'three';
import type { City } from '../sim/city.ts';
import type { Track } from '../sim/track.ts';
import type { Site } from './environment.ts';
import { SIGHTS, SightBuilder, STANDING } from './sights.ts';

/** A piece of ground for one building, its front towards local +z. */
export interface Lot { x: number; z: number; turn: number; w: number; d: number }

/** Whether two lots share any ground. */
export function overlap(a: Lot, b: Lot) {
  if (Math.hypot(a.x - b.x, a.z - b.z) > (Math.hypot(a.w, a.d) + Math.hypot(b.w, b.d)) / 2) return false;
  const p = corners(a), q = corners(b);
  return [a.turn, a.turn + Math.PI / 2, b.turn, b.turn + Math.PI / 2].every((t) => {
    const ax = Math.cos(t), az = -Math.sin(t), P = p.map((v) => v.x * ax + v.z * az), Q = q.map((v) => v.x * ax + v.z * az);
    return Math.min(...P) < Math.max(...Q) - 0.1 && Math.min(...Q) < Math.max(...P) - 0.1;
  });
}

export function corners({ x, z, turn, w, d }: Lot) {
  const c = Math.cos(turn), s = Math.sin(turn);
  return [[0.5, 0.5], [-0.5, 0.5], [-0.5, -0.5], [0.5, -0.5]].map(([u, v]) => ({ x: x + u * w * c + v * d * s, z: z - u * w * s + v * d * c }));
}

export interface SightLot extends Lot { id: string }
type Place = (along: number, d: number) => { x: number; z: number; heading: number };

/** The free lot closest to `want` metres along a street, set back as little as possible. */
function find(id: string, want: number, from: number, to: number, side: number, front: number, place: Place, free: (x: number, z: number) => boolean, taken: SightLot[]): SightLot | null {
  const { w, d } = SIGHTS[id];
  for (let back = 0; back <= 16; back += 2) for (let k = 0; k * 4 <= Math.max(want - from, to - want); k++) for (const s of k ? [want + k * 4, want - k * 4] : [want]) {
    if (s < from || s > to) continue;
    const { x, z, heading } = place(s, side * (front + back + d / 2)), lot = { id, x, z, w, d, turn: heading - (side * Math.PI) / 2 }, c = corners(lot);
    const clear = c.every((a, i) => {
      const b = c[(i + 1) % 4], n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 4);
      return Array.from({ length: n }, (_, j) => j / n).every((t) => free(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t));
    });
    if (clear && !taken.some((o) => overlap(o, lot))) return lot;
  }
  return null;
}

/** Where the sights of an open city and its hospital go, `front` metres behind the edge of their street. */
export function citySights(city: City, distance: Site['distance'], isDry: (x: number, z: number) => boolean, front: number): SightLot[] {
  const ids = Object.keys(city.layout.nodes), lots: SightLot[] = [];
  for (const [id, street, share, side] of [...city.layout.sights, ['hospital', ...city.layout.hospital] as const]) {
    const [a, b] = street.split(' ').map((n) => ids.indexOf(n)), i = city.streets.findIndex((s) => s.a === a && s.b === b);
    if (i < 0) throw new Error(`No street ${street} for ${id}`);
    const { length, wall, kind } = city.streets[i], garden = kind === 'avenue' ? 5 : 0;
    const lot = find(id, share * length, 0, length, side, wall + 0.8 + garden, (s, d) => ({ ...city.at(i, s, d), heading: city.heading(i, s) }), (x, z) => distance(x, z) > front && isDry(x, z), lots);
    if (lot) lots.push(lot);
  }
  return lots;
}

/** The same buildings beside a race track, by their share of the lap and the side they are on. */
const RACE: Record<string, [id: string, share: number, side: 1 | -1][]> = {
  praha: [['nicholas', 0.1, 1], ['theatre', 0.22, -1], ['tyn', 0.5, 1], ['museum', 0.63, 1], ['dancing', 0.8, -1]],
  brno: [['pavilion', 0.06, 1], ['tugendhat', 0.2, -1], ['oldhall', 0.42, 1], ['redchurch', 0.58, 1], ['janacek', 0.75, -1]],
  ostrava: [['cityhall', 0.05, 1], ['saviour', 0.3, 1], ['gong', 0.52, 1], ['castle', 0.8, 1]],
};

export function trackSights(track: Pick<Track, 'map' | 'length' | 'pose'>, distance: Site['distance'], isDry: (x: number, z: number) => boolean, front: number): SightLot[] {
  const lots: SightLot[] = [], free = (x: number, z: number) => distance(x, z) > front - 0.5 && isDry(x, z);
  for (const [id, share, side] of RACE[track.map.id]) {
    const want = share * track.length, reach = track.length * 0.09;
    const [near, far] = [side, -side].map((s) => find(id, want, want - reach, want + reach, s, front, (at, d) => track.pose(at, d), free, lots));
    const lot = near ?? far;
    if (lot) lots.push(lot);
  }
  return lots;
}

/** Builds the sights on their lots, and those that stand free in an open city. Returns a callback that moves what moves. */
export function buildSights({ scene, theme, track, river }: Site, lots: SightLot[], city?: City) {
  const builder = new SightBuilder(scene, theme);
  for (const lot of lots) {
    // Level with the pavement in front. The walls reach down far enough for a slope.
    const x = lot.x + Math.sin(lot.turn) * lot.d * 0.5, z = lot.z + Math.cos(lot.turn) * lot.d * 0.5;
    builder.add(SIGHTS[lot.id].build, lot.x, track.height(x, z), lot.z, lot.turn);
  }
  for (const { id, x, z, heading = 0 } of city?.obstacles ?? []) if (id) builder.add(STANDING[id], x, city!.height(x, z), z, heading);
  if (city && river) {
    // Charles Bridge has a tower at both ends. The road goes through under the arch.
    city.streets.forEach(({ kind, length, wall }, i) => {
      if (kind !== 'lane') return;
      const over = Array.from({ length: Math.floor(length) }, (_, s) => s).filter((s) => { const p = city.at(i, s, 0); return river.bank(p.x, p.z) < 3; });
      if (over.length < river.half) return;
      for (const s of [over[0] - 2, over[over.length - 1] + 2]) {
        const p = city.at(i, s, 0);
        builder.add((pen) => bridgeTower(pen, wall), p.x, city.height(p.x, p.z), p.z, city.heading(i, s));
      }
    });
  }
  return (time: number) => builder.animate(time);
}

type Pen = Parameters<(typeof STANDING)[string]>[0];
/** Gothic gate over a road that is `half` metres wide on each side. */
function bridgeTower(p: Pen, half: number) {
  const stone = 0x8b7a62, light = 0xb3a184, slate = 0x2e3338, wide = half + 3.4, spring = 6.5, top = 21;
  const gate = new THREE.Shape([new THREE.Vector2(-wide, -4), new THREE.Vector2(-half - 0.3, -4), new THREE.Vector2(-half - 0.3, spring)]);
  // Pointed arch
  gate.quadraticCurveTo(-half * 0.75, spring + 5.6, 0, spring + 7.4);
  gate.quadraticCurveTo(half * 0.75, spring + 5.6, half + 0.3, spring);
  for (const [x, y] of [[half + 0.3, -4], [wide, -4], [wide, top], [-wide, top]]) gate.lineTo(x, y);
  p.add(new THREE.ExtrudeGeometry(gate, { depth: 7, bevelEnabled: false }).translate(0, 0, -3.5), stone);
  p.box(wide * 2 + 0.8, 0.8, 7.8, 0, top, 0, light);
  p.battlements(wide * 2 + 0.6, 7.6, 0, top + 0.8, 0, light);
  p.hip(wide * 2 - 2, 5.4, 11, 0, top + 0.8, 0, slate, 0.55);
  for (const s of [1, -1]) {
    p.windows(5, 1, wide * 1.5, 15.2, 0, 3.55, 1.1, 3, { turn: s > 0 ? 0 : Math.PI, arch: true, frame: light });
    for (const f of [1, -1]) { p.round(1, 1, 4, s * (wide - 0.4), top - 1, f * 3.2, light, 8); p.round(0, 1.4, 6, s * (wide - 0.4), top + 3, f * 3.2, slate, 8); }
    p.ball(0.35, s * wide * 0.5, top + 12, 0, 0xe0b040);
  }
}
