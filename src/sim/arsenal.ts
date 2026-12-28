import type { CarInput } from './car.ts';
import { STREET, type City, type P } from './city.ts';
import { DT, TICK_RATE } from './config.ts';
import { hash } from './delivery.ts';
import type { ExpressCar, ExpressWorld } from './express.ts';
import { cityField } from './field.ts';
import { BARRICADE, BLAST, BOMB, explode, lay } from './items.ts';
import { policeCars, whereabouts, type Mayhem } from './mayhem.ts';
import { keepInside } from './traffic.ts';
import { hullOf, park, RIDE, standing } from './vehicles.ts';

/** The tank and the helicopter, one of which turns up somewhere without a word. Times are in ticks, distances in metres, speeds in m/s. */
export const ARSENAL = {
  /** Ticks left on the clock between which it comes. */
  from: 510 * TICK_RATE, to: 330 * TICK_RATE,
  tank: { reload: 3 * TICK_RATE, near: 9, far: 75, wide: 1.5 },
  heli: { reload: 4 * TICK_RATE, speed: 30, back: 12, turn: 1.9, up: 9, down: 8, ceiling: 62, least: 0.4 },
  /** Higher than any house, so that one can fly over the blocks. */
  roofs: 30,
};
/** `ride` is what player `car` has found, or fires with. */
export type ArsenalEvent = { car: number } & ({ type: 'found'; ride: number } | { type: 'fire'; ride: number });
type World = ExpressWorld & { mayhem: Mayhem };

export const isSecret = (ride: number) => ride === RIDE.tank || ride === RIDE.heli;
export const secretRide = (seed: number) => (hash(seed, 0, 110) < 0.5 ? RIDE.tank : RIDE.heli);
export const secretAt = (seed: number) => ARSENAL.to + Math.round(hash(seed, 1, 111) * (ARSENAL.from - ARSENAL.to));

/** Leave it where nobody is: in a park, on a square or in a yard, or else by the kerb. No event tells of it. */
export function hideSecret(world: World, city: City) {
  const { seed } = world.settings, players = world.mayhem.players.map((_, id) => whereabouts(world, id)), places: (P & { heading: number })[] = [];
  city.open.forEach(({ center, quad }) => quad.forEach((q) => [0.45, 0.6].forEach((k) => {
    const x = center.x + (q.x - center.x) * k, z = center.z + (q.z - center.z) * k;
    places.push({ x, z, heading: Math.atan2(center.x - x, center.z - z) });
  })));
  city.streets.forEach((s, i) => { if (!city.tram?.streets.has(i)) { const along = city.part(i, 0.5); places.push({ ...city.at(i, along, s.road + 1.6), heading: city.heading(i, along) }); } });
  const free = places.filter((p) => city.obstacles.every((o) => Math.hypot(o.x - p.x, o.z - p.z) > o.r + 5) && city.ramps.every((r) => Math.hypot(r.x - p.x, r.z - p.z) > 11));
  const far = (p: P) => Math.min(...players.map((o) => Math.hypot(o.x - p.x, o.z - p.z)));
  const spot = free.reduce((a, b) => (Math.min(far(b), 160) + hash(seed, Math.round(b.x), 112) * 60 > Math.min(far(a), 160) + hash(seed, Math.round(a.x), 112) * 60 ? b : a)), ride = secretRide(seed);
  park(world, { ride, paint: 0, hull: hullOf(ride), order: null, car: standing(spot.x, spot.z, spot.heading, city) });
}

/** Whoever takes it is wanted at once, and everybody hears of it. */
export function found(world: World, id: number, ride: number) {
  Object.assign(world.mayhem.players[id], { wanted: 1, hidden: 0, caught: 0 });
  world.events.push({ type: 'found', car: id, ride });
}

/** The gun of the tank, or a propane bottle out of the helicopter. */
export function fire(world: World, id: number, city: City) {
  const p = world.mayhem.players[id], c = world.cars[id], field = cityField(city), { tank, heli } = ARSENAL;
  if (world.over || world.tick - p.fired < (p.ride === RIDE.tank ? tank : heli).reload) return;
  p.fired = world.tick;
  world.events.push({ type: 'fire', car: id, ride: p.ride });
  if (p.ride === RIDE.heli) {
    const t = lay(world, BOMB, id, c.x, c.z, c.heading, field);
    Object.assign(t, { x: c.x, z: c.z, y: Math.max(0, c.y - city.ground(c.x, c.z)), vx: c.vx * 0.6, vz: c.vz * 0.6 });
    return;
  }
  const fx = Math.sin(c.heading), fz = Math.cos(c.heading), targets: P[] = [
    ...world.cars.filter((o, i) => i !== id && Math.abs(o.y - city.ground(o.x, o.z)) < 3), ...world.traffic, ...world.mayhem.parked.map((v) => v.car), ...policeCars(world.mayhem),
    ...world.mayhem.players.filter((o) => o.out && !o.wet), ...world.items.things.filter((t) => t.kind === BARRICADE && t.hp > 0),
  ];
  // Along the street until something or a house is in the way
  let d = tank.near;
  for (; d < tank.far; d++) {
    const x = c.x + fx * d, z = c.z + fz * d;
    if (city.distance(x, z) > STREET.wall || targets.some((o) => Math.hypot(o.x - x, o.z - z) < tank.wide)) break;
  }
  const t = lay(world, BOMB, id, c.x + fx * d, c.z + fz * d, c.heading, field);
  blowUp(world, t, city);
}

/** Set off a bottle or a shell. It throws the traffic about too. */
export function blowUp(world: ExpressWorld, t: Parameters<typeof explode>[1], city: City) {
  explode(world, t, cityField(city), (e) => { if (e.car < world.cars.length) world.events.push(e); });
  for (const c of world.traffic) {
    const dx = c.x - t.x, dz = c.z - t.z, d = Math.hypot(dx, dz) || 1;
    if (d > BLAST.reach) continue;
    c.vx += (dx / d) * BLAST.away;
    c.vz += (dz / d) * BLAST.away;
    c.spin = (dx * c.vz > dz * c.vx ? 1 : -1) * 4;
    c.loose = 130;
  }
}

/** Fly the helicopter: throttle and brake go forward and back, `drift` up and `boost` down. */
export function fly(car: ExpressCar, input: CarInput, city: City) {
  const { heli, roofs } = ARSENAL, { x, z } = car, toward = (v: number, want: number, rate: number) => v + (want - v) * Math.min(1, rate * DT);
  const alt = car.y - city.ground(x, z), aloft = alt > heli.least, over = city.distance(x, z) > STREET.wall;
  const v = aloft ? input.throttle ? heli.speed : input.brake ? -heli.back : 0 : 0, k = aloft ? 1.3 : 6;
  if (aloft) car.heading -= input.steer * heli.turn * DT;
  car.vx = toward(car.vx, Math.sin(car.heading) * v, k);
  car.vz = toward(car.vz, Math.cos(car.heading) * v, k);
  car.vy = toward(car.vy, input.drift ? heli.up : input.boost ? -heli.down : 0, 4);
  Object.assign(car, { steer: toward(car.steer, input.steer, 6), slip: 0, impact: 0, spin: 0, drifting: false, boosting: false, turbo: 0, offroad: false, d: 0 });
  car.x += car.vx * DT;
  car.z += car.vz * DT;
  // Between the houses it stays in the street, above them it goes anywhere.
  if (alt < roofs && !over) {
    const { heading } = car;
    keepInside(car, city, 1.8);
    car.heading = heading;
  }
  const { x0, z0, x1, z1 } = reach(city);
  car.x = Math.max(x0, Math.min(x1, car.x));
  car.z = Math.max(z0, Math.min(z1, car.z));
  const ground = city.ground(car.x, car.z), least = city.distance(car.x, car.z) > STREET.wall ? roofs : 0;
  car.y += car.vy * DT;
  // Over the hills it rises with the ground, not all at once.
  if (car.y < ground + least) {
    car.y = Math.max(ground, Math.min(ground + least, car.y + 14 * DT));
    car.vy = Math.max(0, car.vy);
  }
  if (car.y > ground + heli.ceiling) { car.y = ground + heli.ceiling; car.vy = Math.min(0, car.vy); }
  car.air = car.y - ground > heli.least ? 1 : 0;
}

const edges = new WeakMap<City, { x0: number; z0: number; x1: number; z1: number }>();
function reach(city: City) {
  let e = edges.get(city);
  if (!e) {
    const xs = city.nodes.map((n) => n.x), zs = city.nodes.map((n) => n.z), more = 40;
    edges.set(city, e = { x0: Math.min(...xs) - more, z0: Math.min(...zs) - more, x1: Math.max(...xs) + more, z1: Math.max(...zs) + more });
  }
  return e;
}

/** Bottles on their way down. */
export function dropBottles(world: ExpressWorld, city: City) {
  for (const t of world.items.things) {
    if (t.kind !== BOMB || t.hp <= 0 || t.y <= 0) continue;
    t.vy -= 20 * DT;
    t.x += t.vx * DT;
    t.z += t.vz * DT;
    t.y += t.vy * DT;
    if (t.y <= 0) { Object.assign(t, { y: 0, vx: 0, vz: 0 }); blowUp(world, t, city); }
  }
}
