import { angleDiff, type Body, type CarState } from './car.ts';
import { STREET, type City } from './city.ts';
import { DT } from './config.ts';
import { hash } from './delivery.ts';

/** A car going about its day. It follows lanes until something hits it, slides, then finds its way back. */
export interface TrafficCar extends Body {
  model: number;
  color: number;
  /** Current street, and whether it is driven from b to a. */
  street: number;
  reverse: boolean;
  /** Metres into the lane, or into the junction curve while `turning`. */
  s: number;
  turning: boolean;
  next: number;
  turns: number;
  speed: number;
  /** Ticks left of sliding after a hit, then the offset from the lane that is still to be made up. */
  loose: number;
  spin: number;
  ox: number; oz: number; oh: number;
  /** Whether each player was behind it last tick, for close calls. */
  ahead: boolean[];
}

export const TRAFFIC = { cars: 84, colors: 7, cruise: 12.5, gap: 8.5 };

const endNode = (city: City, street: number, reverse: boolean) => (reverse ? city.streets[street].a : city.streets[street].b);
const laneLength = (city: City, street: number) => city.streets[street].length - STREET.trim * 2;

function lanePose(city: City, street: number, reverse: boolean, s: number) {
  const { length, tx, tz } = city.streets[street], along = STREET.trim + s;
  const p = city.at(street, reverse ? length - along : along, reverse ? STREET.lane : -STREET.lane);
  return { ...p, heading: reverse ? Math.atan2(-tx, -tz) : Math.atan2(tx, tz) };
}

function curve(city: City, c: TrafficCar) {
  const node = endNode(city, c.street, c.reverse), back = city.streets[c.next].b === node;
  const p = lanePose(city, c.street, c.reverse, laneLength(city, c.street)), q = lanePose(city, c.next, back, 0);
  return { node, back, p, q, length: Math.hypot(q.x - p.x, q.z - p.z) * 1.08 };
}

function pose(city: City, c: TrafficCar) {
  if (!c.turning) return lanePose(city, c.street, c.reverse, c.s);
  const { p, q, length } = curve(city, c), t = Math.min(1, c.s / length), u = 1 - t, k = length * 0.38;
  const bx = p.x + Math.sin(p.heading) * k, bz = p.z + Math.cos(p.heading) * k, cx = q.x - Math.sin(q.heading) * k, cz = q.z - Math.cos(q.heading) * k;
  const at = (a: number, b: number, d: number, e: number) => u * u * u * a + 3 * u * u * t * b + 3 * u * t * t * d + t * t * t * e;
  const slope = (a: number, b: number, d: number, e: number) => u * u * (b - a) + 2 * u * t * (d - b) + t * t * (e - d);
  return { x: at(p.x, bx, cx, q.x), z: at(p.z, bz, cz, q.z), heading: Math.atan2(slope(p.x, bx, cx, q.x), slope(p.z, bz, cz, q.z)) };
}

function chooseExit(city: City, street: number, reverse: boolean, random: number) {
  const exits = city.exits[endNode(city, street, reverse)].filter((e) => e !== street);
  return exits[Math.floor(random * exits.length)];
}

/** Spread cars over the lanes, keeping `clear` streets empty for the start. */
export function createTraffic(city: City, seed: number, clear: number): TrafficCar[] {
  const lanes = city.streets.flatMap((_, i) => (i === clear ? [] : [[i, false], [i, true]] as [number, boolean][]))
    .map((l, i) => ({ l, order: hash(seed, i, 21) })).sort((a, b) => a.order - b.order);
  return Array.from({ length: TRAFFIC.cars }, (_, id) => {
    const [street, reverse] = lanes[id % lanes.length].l, s = laneLength(city, street) * (0.1 + 0.6 * hash(seed, id, 22));
    return {
      ...lanePose(city, street, reverse, s), vx: 0, vz: 0, impact: 0, model: id % 3 ? 0 : 1, color: Math.floor(hash(seed, id, 23) * TRAFFIC.colors),
      street, reverse, s, turning: false, next: chooseExit(city, street, reverse, hash(seed, id, 24)), turns: 0, speed: 8,
      loose: 0, spin: 0, ox: 0, oz: 0, oh: 0, ahead: [],
    };
  });
}

export function stepTraffic(cars: TrafficCar[], city: City, players: CarState[], seed: number) {
  const busy = new Set(cars.filter((c) => c.turning).map((c) => endNode(city, c.street, c.reverse)));
  const room = (self: TrafficCar, street: number, reverse: boolean, from: number) => {
    let gap = Infinity;
    for (const o of cars) if (o !== self && !o.turning && o.street === street && o.reverse === reverse && o.s > from) gap = Math.min(gap, o.s - from);
    return gap;
  };
  cars.forEach((c, id) => {
    if (c.loose > 0) {
      c.loose--;
      const v = Math.hypot(c.vx, c.vz), keep = v > 0.1 ? Math.max(0, v - 13 * DT) / v : 0;
      c.vx *= keep; c.vz *= keep; c.spin *= 0.97;
      c.x += c.vx * DT; c.z += c.vz * DT; c.heading += c.spin * DT;
      keepInside(c, city, 1.05);
      if (c.loose === 0) {
        const home = pose(city, c);
        c.ox = c.x - home.x; c.oz = c.z - home.z; c.oh = angleDiff(c.heading, home.heading);
        c.speed = 0;
      }
      return;
    }
    const lane = laneLength(city, c.street), fx = Math.sin(c.heading), fz = Math.cos(c.heading);
    let gap = Infinity;
    if (c.turning) {
      const { back } = curve(city, c);
      gap = room(c, c.next, back, -1) + 6;
    } else {
      gap = room(c, c.street, c.reverse, c.s);
      const node = endNode(city, c.street, c.reverse), left = lane - c.s;
      const back = city.streets[c.next].b === node;
      if (left < 14 && (busy.has(node) || room(c, c.next, back, -1) < TRAFFIC.gap + 2)) gap = Math.min(gap, left + TRAFFIC.gap);
    }
    for (const player of players) {
      const dx = player.x - c.x, dz = player.z - c.z, along = dx * fx + dz * fz;
      if (along > 0 && along < 16 && Math.abs(dx * fz - dz * fx) < 2.3) gap = Math.min(gap, along);
    }
    const want = Math.max(0, Math.min(c.turning ? 7.5 : TRAFFIC.cruise + (id % 4), (gap - TRAFFIC.gap) * 1.4));
    c.speed += Math.max(-22 * DT, Math.min(6 * DT, want - c.speed));
    c.s += c.speed * DT;

    if (!c.turning && c.s >= lane) {
      c.turning = true;
      c.s -= lane;
      busy.add(endNode(city, c.street, c.reverse));
    } else if (c.turning) {
      const { back, length } = curve(city, c);
      if (c.s >= length) {
        Object.assign(c, { turning: false, s: c.s - length, street: c.next, reverse: back, turns: c.turns + 1 });
        c.next = chooseExit(city, c.street, c.reverse, hash(seed + id, c.turns, 25));
      }
    }
    c.ox *= 0.97; c.oz *= 0.97; c.oh *= 0.95;
    const p = pose(city, c);
    c.x = p.x + c.ox; c.z = p.z + c.oz; c.heading = p.heading + c.oh;
    c.vx = Math.sin(p.heading) * c.speed; c.vz = Math.cos(p.heading) * c.speed;
  });
}

/** Stop a body of radius `r` at the house fronts. Returns the speed at which it hit them. */
export function keepInside(c: Body, city: City, r: number) {
  const p = city.nearest(c.x, c.z), limit = STREET.wall - r;
  if (p.dist <= limit || city.blockAt(c.x, c.z)) return 0;
  const nx = (c.x - p.x) / p.dist, nz = (c.z - p.z) / p.dist;
  c.x = p.x + nx * limit;
  c.z = p.z + nz * limit;
  return bounce(c, nx, nz);
}

/** Take out the speed towards a surface whose normal into the wall is (nx, nz). */
export function bounce(c: Body, nx: number, nz: number) {
  const vn = c.vx * nx + c.vz * nz;
  if (vn <= 0) return 0;
  const tx = nz, tz = -nx, vt = (c.vx * tx + c.vz * tz) * (1 - Math.min(0.3, vn * 0.015));
  c.vx = tx * vt - nx * vn * 0.25;
  c.vz = tz * vt - nz * vn * 0.25;
  const dir = Math.sign(vt) || 1, turn = angleDiff(Math.atan2(tx * dir, tz * dir), c.heading);
  if (Math.abs(turn) < Math.PI / 2) c.heading += turn * 0.12;
  c.impact = Math.max(c.impact, vn);
  return vn;
}
