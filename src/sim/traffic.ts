import { bounce } from './bounce.ts';
import { angleDiff, type Body } from './car.ts';
import { STREET, type City, type P, type Round } from './city.ts';
import { DT } from './config.ts';
import { hash } from './delivery.ts';
import { WEATHER, type Weather } from './weather.ts';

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

/** `line` is how far before the end of its lane a car waits, to leave the zebra crossing free. */
export const TRAFFIC = { cars: 84, colors: 7, cruise: 12.5, gap: 8.5, line: 3.8 };

const endNode = (city: City, street: number, reverse: boolean) => (reverse ? city.streets[street].a : city.streets[street].b);
const laneLength = (city: City, street: number) => { const { length, trim } = city.streets[street]; return length - trim[0] - trim[1]; };

function lanePose(city: City, street: number, reverse: boolean, s: number) {
  const { length, lane, trim } = city.streets[street], along = reverse ? length - trim[1] - s : trim[0] + s;
  return { ...city.at(street, along, reverse ? lane : -lane), heading: city.heading(street, along) + (reverse ? Math.PI : 0) };
}

function curve(city: City, c: TrafficCar) {
  const node = endNode(city, c.street, c.reverse), back = city.streets[c.next].b === node;
  const p = lanePose(city, c.street, c.reverse, laneLength(city, c.street)), q = lanePose(city, c.next, back, 0);
  const path = city.roundAt[node] && city.path(node, c.street, c.next, p, q);
  return { node, back, p, q, path, length: path ? path.length : Math.hypot(q.x - p.x, q.z - p.z) * 1.08 };
}

function pose(city: City, c: TrafficCar) {
  if (!c.turning) return lanePose(city, c.street, c.reverse, c.s);
  const { p, q, path, length } = curve(city, c), t = Math.min(1, c.s / length), u = 1 - t, k = length * 0.38;
  if (path) {
    let i = 1;
    while (i < path.points.length - 1 && path.at[i] < c.s) i++;
    const a = path.points[i - 1], b = path.points[i], f = Math.min(1, (c.s - path.at[i - 1]) / Math.max(1e-6, path.at[i] - path.at[i - 1]));
    return { x: a.x + (b.x - a.x) * f, z: a.z + (b.z - a.z) * f, heading: Math.atan2(b.x - a.x, b.z - a.z) };
  }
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

/** Junctions with a car on them. */
export const junctionsInUse = (cars: TrafficCar[], city: City) => new Set(cars.filter((c) => c.turning).map((c) => endNode(city, c.street, c.reverse)));

/** Let car `i` go on somewhere else, as far as can be from everyone in `from`. */
export function sendAway(cars: TrafficCar[], i: number, city: City, from: P[], random: number) {
  let best = -1, lane: [number, boolean] = [0, false];
  city.streets.forEach((_, street) => [false, true].forEach((reverse, side) => {
    const p = lanePose(city, street, reverse, laneLength(city, street) * 0.4);
    if (cars.some((o) => Math.hypot(o.x - p.x, o.z - p.z) < TRAFFIC.gap * 2)) return;
    const room = Math.min(300, ...from.map((o) => Math.hypot(o.x - p.x, o.z - p.z))) + hash(street, side, Math.floor(random * 1000)) * 40;
    if (room > best) { best = room; lane = [street, reverse]; }
  }));
  const [street, reverse] = lane, s = laneLength(city, street) * 0.4;
  Object.assign(cars[i], {
    ...lanePose(city, street, reverse, s), vx: 0, vz: 0, impact: 0, street, reverse, s, turning: false, next: chooseExit(city, street, reverse, random),
    speed: 0, loose: 0, spin: 0, ox: 0, oz: 0, oh: 0, ahead: [],
  });
}

/** Nobody drives onto the junctions in `closed`, or anywhere while all stand `still`. */
export function stepTraffic(cars: TrafficCar[], city: City, players: { x: number; z: number }[], seed: number, weather: Weather = 'clear', closed = new Set<number>(), still = false) {
  const feel = WEATHER[weather];
  const busy = new Set([...closed, ...junctionsInUse(cars, city)]);
  const room = (self: TrafficCar, street: number, reverse: boolean, from: number) => {
    let gap = Infinity;
    for (const o of cars) if (o !== self && !o.turning && o.street === street && o.reverse === reverse && o.s > from) gap = Math.min(gap, o.s - from);
    return gap;
  };
  /** Metres round a roundabout from one place on it to another. */
  const round = (o: Round, from: P, to: P) => ((Math.atan2(to.x - o.x, to.z - o.z) - Math.atan2(from.x - o.x, from.z - o.z) + Math.PI * 4) % (Math.PI * 2)) * o.r;
  /** Cars on a roundabout go first, and it never fills up. */
  const mayEnter = (self: TrafficCar, o: Round) => {
    const there = cars.filter((c) => c !== self && c.turning && endNode(city, c.street, c.reverse) === o.node);
    return there.length < Math.max(3, o.r / 4) && there.every((c) => { const to = round(o, c, self); return to > 17 && to < Math.PI * 2 * o.r - 8; });
  };
  /** Of the cars waiting at an ordinary junction, the one that has crossed the fewest goes first, so that nobody waits forever. */
  const first = new Map<number, TrafficCar>();
  for (const c of cars) {
    const node = endNode(city, c.street, c.reverse), other = first.get(node);
    if (c.turning || c.loose || laneLength(city, c.street) - c.s >= 14 || other && other.turns <= c.turns) continue;
    // Only the car at the head of its lane, and only if there is room for it on the other side.
    if (room(c, c.street, c.reverse, c.s) === Infinity && room(c, c.next, city.streets[c.next].b === node, -1) >= TRAFFIC.gap + 2) first.set(node, c);
  }
  cars.forEach((c, id) => {
    if (c.loose > 0) {
      c.loose--;
      const v = Math.hypot(c.vx, c.vz), keep = v > 0.1 ? Math.max(0, v - 13 * feel.brake * DT) / v : 0;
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
      const { back, node, length } = curve(city, c), o = city.roundAt[node];
      gap = room(c, c.next, back, -1) + (o ? length - c.s : 6);
      if (o) for (const other of cars) {
        if (other === c || !other.turning || endNode(city, other.street, other.reverse) !== node) continue;
        const to = round(o, c, other);
        if (to > 0.1 && to < 20) gap = Math.min(gap, to);
      }
    } else {
      gap = room(c, c.street, c.reverse, c.s);
      const node = endNode(city, c.street, c.reverse), left = lane - c.s;
      const back = city.streets[c.next].b === node, o = city.roundAt[node];
      if (left < 14 && ((o ? !mayEnter(c, o) : busy.has(node) || (first.get(node) ?? c) !== c) || room(c, c.next, back, -1) < TRAFFIC.gap + 2)) gap = Math.min(gap, left + TRAFFIC.gap - (left > 2 ? TRAFFIC.line : 0));
    }
    for (const player of players) {
      const dx = player.x - c.x, dz = player.z - c.z, along = dx * fx + dz * fz;
      if (along > 0 && along < 16 && Math.abs(dx * fz - dz * fx) < 2.3) gap = Math.min(gap, along);
    }
    const want = still ? 0 : Math.max(0, Math.min(c.turning ? 7.5 : (TRAFFIC.cruise + (id % 4)) * feel.traffic, (gap - TRAFFIC.gap) * 1.4));
    c.speed += Math.max(-22 * feel.brake * DT, Math.min(6 * feel.accel * DT, want - c.speed));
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

/** Stop a body of radius `r` at the house fronts and at the islands of roundabouts. Returns the speed at which it hit them. */
export function keepInside(c: Body, city: City, r: number) {
  let hit = 0;
  for (const o of city.rounds) {
    const dx = o.x - c.x, dz = o.z - c.z, d = Math.hypot(dx, dz), reach = o.island + r;
    if (d >= reach || d < 1e-6) continue;
    c.x = o.x - (dx / d) * reach;
    c.z = o.z - (dz / d) * reach;
    hit = bounce(c, dx / d, dz / d);
  }
  const { dist, nx, nz } = city.edge(c.x, c.z), over = dist - (STREET.wall - r);
  if (over <= 0 || city.blockAt(c.x, c.z)) return hit;
  c.x -= nx * over;
  c.z -= nz * over;
  return Math.max(hit, bounce(c, nx, nz));
}
