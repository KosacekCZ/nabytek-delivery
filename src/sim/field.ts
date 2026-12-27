import { bounce } from './bounce.ts';
import type { Body, CarState } from './car.ts';
import { STREET, type City, type P } from './city.ts';
import { CHECKPOINTS, TRACK } from './config.ts';
import { hash } from './delivery.ts';
import type { ExpressCar } from './express.ts';
import type { Thing } from './items.ts';
import type { Track } from './track.ts';
import { keepInside } from './traffic.ts';

/** A lamp post or fire hydrant that can be run over. A lamp's arm points along (cos, -sin) of its heading. */
export interface Fixture extends P { kind: 'lamp' | 'hydrant'; heading: number }
/** A place where items appear, with its position along the road in a race. */
export interface Box extends P { s: number; d: number }

/** What the rules for items need to know about a race track or an open city. */
export interface Field {
  boxes: Box[];
  fixtures: Fixture[];
  /** Keep something of radius `r` between the walls. */
  confine(t: Thing, r: number): void;
  /** Height of a car's wheels above the ground, and a way to throw it up. */
  lift(c: CarState): number;
  launch(c: CarState, speed: number): void;
}

const fields = new WeakMap<Track | City, Field>();

function cached(level: Track | City, build: () => Field) {
  let field = fields.get(level);
  if (!field) fields.set(level, (field = build()));
  return field;
}

/** Metres between rows of items on a track. */
const ROW = 184;

export const trackField = (track: Track) => cached(track, () => {
  const boxes: Box[] = [], fixtures: Fixture[] = [], leg = track.length / CHECKPOINTS;
  const nearCheckpoint = (s: number, before: number, after: number) => s % leg < after || s % leg > leg - before;
  // Halfway between two rows of furniture.
  for (let s = 93, row = 0; s < track.length - 40; s += ROW, row++) {
    if (nearCheckpoint(s, 25, 25)) continue;
    const side = hash(row, 41) < 0.5 ? 1 : -1;
    for (const d of [side * 3, side * -3]) {
      const { x, z } = track.pose(s, d);
      boxes.push({ x, z, s, d });
    }
  }
  const add = (kind: Fixture['kind'], s: number, d: number) => {
    const { x, z, heading } = track.pose(s, d);
    fixtures.push({ kind, x, z, heading: heading + (d > 0 ? Math.PI : 0) });
  };
  // On the pavement, inside the barrier. Goods are set down just after each checkpoint.
  for (let s = 8, i = 0; s < track.length - 6; s += 31, i++) if (!nearCheckpoint(s, 3, 24)) add('lamp', s, i % 2 ? 9.4 : -9.4);
  for (let s = 55, i = 0; s < track.length - 20; s += 124, i++) if (!nearCheckpoint(s, 6, 24)) add('hydrant', s, hash(i, 42) < 0.5 ? 8.7 : -8.7);
  return {
    boxes, fixtures,
    confine(t, r) {
      const p = track.project(t.x, t.z, t.at), limit = TRACK.wall - r;
      t.at = p.index;
      if (Math.abs(p.d) <= limit) return;
      const { tx, tz } = track.samples[p.index], side = Math.sign(p.d), over = Math.abs(p.d) - limit;
      t.x -= tz * side * over;
      t.z += tx * side * over;
      bounce(t, tz * side, -tx * side);
    },
    lift: (c) => c.hop,
    launch: (c, speed) => { c.hopV = speed; },
  };
});

export const cityField = (city: City) => cached(city, () => {
  const boxes: Box[] = [], fixtures: Fixture[] = [], seed = city.map.id.length * 13;
  city.streets.forEach(({ length, tx, tz }, i) => {
    // Clear of the ramps in the middle and of the stops at 0.3 and 0.7.
    if (hash(seed, i, 43) < 0.7) {
      const s = length * (hash(seed, i, 44) < 0.5 ? 0.38 : 0.62), d = hash(seed, i, 45) < 0.5 ? STREET.lane : -STREET.lane;
      boxes.push({ ...city.at(i, s, d), s: 0, d: 0 });
    }
    const add = (kind: Fixture['kind'], along: number, side: number, d: number) => {
      const p = city.at(i, along, side * d);
      if (city.props.some((o) => Math.hypot(o.x - p.x, o.z - p.z) < 1.7)) return;
      fixtures.push({ ...p, kind, heading: Math.atan2(tx, tz) + (side > 0 ? Math.PI : 0) });
    };
    [0.18, 0.42, 0.62, 0.85].forEach((share, k) => add('lamp', length * share, (i + k) % 2 ? 1 : -1, STREET.wall - 1.7));
    if (hash(seed, i, 46) < 0.65) add('hydrant', length * 0.52, hash(seed, i, 47) < 0.5 ? 1 : -1, 8.8);
  });
  return {
    boxes, fixtures,
    confine(t: Thing & Body, r) {
      keepInside(t, city, r);
      for (const o of city.obstacles) {
        const dx = o.x - t.x, dz = o.z - t.z, d = Math.hypot(dx, dz), reach = o.r + r;
        if (d >= reach || d < 1e-6) continue;
        t.x = o.x - (dx / d) * reach;
        t.z = o.z - (dz / d) * reach;
        bounce(t, dx / d, dz / d);
      }
    },
    lift: (c) => (c as ExpressCar).y - city.ground(c.x, c.z),
    launch: (c, speed) => { 
      const car = c as ExpressCar;
      car.air = 1;
      // On top of any climb, so that it is as high above a hill.
      car.vy = speed + Math.max(0, car.vy);
    },
  };
});
