import type { CarState } from './car.ts';
import type { City, P } from './city.ts';
import { TICK_RATE } from './config.ts';
import { hash } from './delivery.ts';
import { STONE, touch, type Bystander, type Thing } from './items.ts';

/** Balance of the people on the pavements. Times are in ticks, distances in metres, speeds in m/s. */
export const PEDESTRIANS = {
  /** The first of each street goes round it, over the crossings. The others go up and down one pavement. */
  perStreet: 4,
  radius: 0.35,
  /** Anything lower than this over the ground hits them. */
  height: 1.7,
  /** Slowest hit that knocks someone over. */
  topple: 3,
  /** Someone else takes their place after this long. */
  back: 20 * TICK_RATE,
  /** Share of its speed that a van keeps. */
  keep: 0.97,
  /** How fast they fly off, as a share of the speed of what hit them, and how much of that goes away from its middle and to the side. */
  fling: 1.1, away: 0.2, aside: 0.28,
};

/**
 * Someone walking in a loop: up a street, over to the way back, and down again. Where they are depends only on the
 * city, the seed and the tick, so nothing has to be stepped or sent.
 */
export interface Walker {
  street: number;
  /** Walking speed, negative for the other way round, and metres into the round at tick 0. */
  pace: number; from: number;
  /** Metres left of the middle of the road on the way up and on the way back, and where along the street they turn. */
  up: number; back: number; start: number; end: number;
}
/** When each walker was last knocked over, and the velocity they were sent off with. */
export type Struck = Record<number, { tick: number; vx: number; vz: number }>;
export type PedestrianEvent = { type: 'pedestrian'; car: number; /** Punched by the player rather than run over. */ fist?: boolean };

const crowds = new WeakMap<City, { seed: number; walkers: Walker[] }>();

export function walkers(city: City, seed: number): Walker[] {
  const known = crowds.get(city);
  if (known?.seed === seed) return known.walkers;
  const list = city.streets.flatMap(({ road, length, trim }, street) => Array.from({ length: PEDESTRIANS.perStreet }, (_, k): Walker => {
    const r = (n: number) => hash(seed + street, k, n);
    // One in eight is out for a run.
    const pace = r(51) < 0.125 ? 2.7 + r(52) * 0.6 : 1.15 + r(52) * 0.55;
    // By the kerb, clear of hydrants and lamps. The zebra crossings are 2.6 m wide.
    const near = road + 0.7 + r(53) * 0.15, side = r(58) < 0.5 ? 1 : -1, up = near * side, back = k ? (near + 0.4) * side : -up;
    const start = trim[0] + 0.5 + r(54) * 0.7, end = length - trim[1] - 0.5 - r(55) * 0.7;
    return { street, pace: r(56) < 0.5 ? pace : -pace, from: r(57) * 2 * (end - start + Math.abs(up - back)), up, back, start, end };
  }));
  crowds.set(city, { seed, walkers: list });
  return list;
}

/** Place on the loop, from the start of the way up. `ahead` looks that many metres further on. */
function round(w: Walker, tick: number, ahead = 0) {
  const long = w.end - w.start, over = Math.abs(w.up - w.back), all = (long + over) * 2, turn = Math.sign(w.back - w.up);
  const at = (((w.from + w.pace * (tick / TICK_RATE) + Math.sign(w.pace) * ahead) % all) + all) % all;
  if (at < long) return { along: w.start + at, d: w.up };
  if (at < long + over) return { along: w.end, d: w.up + turn * (at - long) };
  if (at < long * 2 + over) return { along: w.end - (at - long - over), d: w.back };
  return { along: w.start, d: w.back - turn * (at - long * 2 - over) };
}

export function walkerAt(city: City, w: Walker, tick: number, ahead = 0): P {
  const { along, d } = round(w, tick, ahead);
  return city.at(w.street, along, d);
}

export const isDown = (struck: Struck, i: number, tick: number) => !!struck[i] && tick - struck[i].tick < PEDESTRIANS.back;

/** Everyone who is on the road at a tick, or only on some `streets`. Traffic stops for them. */
export function crossing(city: City, seed: number, struck: Struck, tick: number, streets?: Set<number>): P[] {
  const out: P[] = [];
  walkers(city, seed).forEach((w, i) => {
    if (streets && !streets.has(w.street)) return;
    const { along, d } = round(w, tick);
    if (Math.abs(d) < city.streets[w.street].road && !isDown(struck, i, tick)) out.push(city.at(w.street, along, d));
  });
  return out;
}

interface Street { tick: number; cars: CarState[]; struck: Struck; settings: { seed: number }; events: unknown[] }
type Moving = P & { heading: number; vx: number; vz: number };

/** Knock over whoever is hit by a van, by one of `trams` that a player drives, by a car that was knocked off its lane, or by a flying stone. */
export function hitPedestrians(world: Street, city: City, traffic: Bystander[], things: Thing[], trams: { c: CarState; id: number }[] = []) {
  const { cars, struck, tick } = world, moving = (o: Moving) => Math.hypot(o.vx, o.vz) > PEDESTRIANS.topple;
  const vans = cars.map((c, id) => ({ c, id })).filter(({ c }) => moving(c) && (c as CarState & { y: number }).y - city.ground(c.x, c.z) < PEDESTRIANS.height);
  vans.push(...trams.filter(({ c }) => moving(c)));
  const others: { o: Moving; stone: boolean }[] = [
    ...traffic.filter((c) => c.loose && moving(c)).map((o) => ({ o, stone: false })),
    ...things.filter((t) => t.kind === STONE && moving(t) && t.y < PEDESTRIANS.height).map((o) => ({ o, stone: true })),
  ];
  if (!vans.length && !others.length) return;
  const movers = [...vans.map(({ c }) => c), ...others.map(({ o }) => o)];
  walkers(city, world.settings.seed).forEach((w, i) => {
    const { box: [x0, z0, x1, z1] } = city.streets[w.street], margin = 20;
    if (!movers.some((m) => m.x > x0 - margin && m.x < x1 + margin && m.z > z0 - margin && m.z < z1 + margin) || isDown(struck, i, tick)) return;
    const p = walkerAt(city, w, tick);
    const strike = (o: Moving, nx: number, nz: number) => {
      // Someone who walks into the side of a van stays on their feet.
      const vn = o.vx * nx + o.vz * nz, v = Math.hypot(o.vx, o.vz);
      if (vn < PEDESTRIANS.topple) return false;
      const { fling, away, aside } = PEDESTRIANS, tenth = (n: number) => Math.round(n * 10) / 10;
      // Off to the side they were on, out of the way and into view.
      const s = o.vz * nx - o.vx * nz >= 0 ? aside : -aside;
      struck[i] = { tick, vx: tenth(o.vx * fling + nx * v * away + o.vz * s), vz: tenth(o.vz * fling + nz * v * away - o.vx * s) };
      return true;
    };
    for (const { c, id } of vans) {
      const hit = touch(c, p.x, p.z, PEDESTRIANS.radius);
      if (!hit || !strike(c, hit.nx, hit.nz)) continue;
      c.vx *= PEDESTRIANS.keep;
      c.vz *= PEDESTRIANS.keep;
      const event: PedestrianEvent = { type: 'pedestrian', car: id };
      world.events.push(event);
      return;
    }
    for (const { o, stone } of others) {
      const dx = p.x - o.x, dz = p.z - o.z, d = Math.hypot(dx, dz);
      const hit = !stone ? touch(o, p.x, p.z, PEDESTRIANS.radius) : d > 1e-6 && d < 0.5 + PEDESTRIANS.radius ? { nx: dx / d, nz: dz / d } : null;
      if (hit && strike(o, hit.nx, hit.nz)) return;
    }
  });
}
