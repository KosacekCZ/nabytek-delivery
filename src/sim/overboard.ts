import type { Body } from './car.ts';
import { STREET, type City } from './city.ts';
import { CAR, DT, TICK_RATE } from './config.ts';
import { hash } from './delivery.ts';
import { advance, GOAL } from './goals.ts';
import { refreshOffers, type ExpressWorld } from './express.ts';
import { KNOCKED, sabotage, type Mayhem } from './mayhem.ts';
import { passenger, vacate, wreckedBy, type Parked } from './vehicles.ts';

/** Into the river, in a city that has one. Times are in ticks, distances in metres, speeds in m/s. */
export const OVERBOARD = {
  /** Slowest hit that takes a vehicle through the railing, and someone lying on the ground over it. */
  vehicle: 9, person: 2,
  /** The water has to be this close behind the railing. */
  near: 7,
  /** Speed at which they go over at least, and up. */
  out: 7, up: 3, gravity: 18,
  /** Surface of the water below the banks. */
  water: 3.4,
  /** How long someone is gone, and a vehicle takes to sink. */
  back: 3.4 * TICK_RATE, sinks: 5 * TICK_RATE,
};

type World = ExpressWorld & { mayhem: Mayhem };

/** The way over the railing if a body of radius `r` hits it hard enough with water behind it. */
export function breach(c: Body, city: City, r: number, least: number) {
  const { river } = city.layout;
  if (!river || river.bank(c.x, c.z) > 30) return;
  const { dist, nx, nz } = city.edge(c.x, c.z);
  if (dist < STREET.wall - r || c.vx * nx + c.vz * nz < least || city.blockAt(c.x, c.z)) return;
  // All the way, so that nobody lands on a quay.
  if (river.bank(c.x + nx * OVERBOARD.near, c.z + nz * OVERBOARD.near) < 0) return { nx, nz };
}

function throwOver(c: Body, { nx, nz }: { nx: number; nz: number }) {
  const v = c.vx * nx + c.vz * nz, more = Math.max(0, OVERBOARD.out - v);
  c.vx += nx * more;
  c.vz += nz * more;
}

/** Fly, splash and drift. Returns whether it has just hit the water. */
function fall(c: Body & { y: number; vy: number }, city: City, sink: number) {
  const river = city.layout.river!, level = river.level - OVERBOARD.water, above = c.y > level;
  c.x += c.vx * DT;
  c.z += c.vz * DT;
  if (above) {
    c.vy -= OVERBOARD.gravity * DT;
    c.y += c.vy * DT;
    const over = river.bank(c.x, c.z) < 0;
    if (!over) c.y = Math.max(c.y, city.height(c.x, c.z));
    if (c.y > level) return false;
    c.vy = 0;
    return true;
  }
  c.y -= sink * DT;
  c.vx *= 0.97;
  c.vz *= 0.97;
  // Not out on the other side
  if (river.bank(c.x, c.z) > -1.5) c.vx = c.vz = 0;
  return false;
}

/** The vehicle of player `id` goes into the river with all that is in it. */
export function driveIn(world: World, id: number, city: City, way: { nx: number; nz: number }) {
  const { players } = world.mayhem, p = players[id], c = world.cars[id], beside = passenger(world.mayhem, id), foe = world.tick - p.foeAt < 5 * TICK_RATE ? p.foe : -1;
  throwOver(c, way);
  sink(world, { ride: p.ride, paint: p.paint, car: { ...c } });
  const order = vacate(world, id);
  for (const k of [p.out || p.arrested ? -1 : id, beside]) if (k >= 0) plunge(world, k, c, c.y + 1);
  if (order) world.events.push({ type: 'ruined', car: id, who: order.who });
  world.events.push({ type: 'overboard', car: id, by: foe });
  if (order) refreshOffers(world, id, city);
  if (foe >= 0) wreckedBy(world, foe, id);
}

/** Leave a vehicle to the river. */
export function sink(world: World, { ride, paint, car }: Pick<Parked, 'ride' | 'paint' | 'car'>) {
  Object.assign(car, { vy: OVERBOARD.up, air: 1, load: [] });
  world.mayhem.sinking.push({ id: world.mayhem.made++, ride, paint, hull: 0, since: world.tick, order: null, car });
}

function plunge(world: World, id: number, { x, z, vx, vz, heading }: Body, y: number) {
  const side = hash(world.tick, id, 105) - 0.5, wet = OVERBOARD.back;
  advance(world, id, GOAL.swim);
  Object.assign(world.mayhem.players[id], { with: -1, out: 1, wet, down: wet, x, z, y, heading, vx: vx * 0.9 + Math.cos(heading) * side * 6, vz: vz * 0.9 - Math.sin(heading) * side * 6, vy: OVERBOARD.up + 2, rush: 0 });
}

/** Someone lying on the ground slides over the railing. */
export function rollIn(world: World, id: number, city: City) {
  const p = world.mayhem.players[id], way = breach(p, city, 0.35, OVERBOARD.person);
  if (!way) return false;
  throwOver(p, way);
  plunge(world, id, p, city.height(p.x, p.z));
  const foe = world.tick - p.foeAt < 5 * TICK_RATE ? p.foe : -1;
  world.events.push({ type: 'overboard', car: id, by: foe });
  sabotage(world, foe, id, KNOCKED);
  return true;
}

/** Someone in the river, until they have climbed out onto the nearest street. */
export function swim(world: World, id: number, city: City) {
  const p = world.mayhem.players[id];
  p.down = --p.wet;
  if (fall(p, city, 0)) world.events.push({ type: 'splash', car: id });
  if (p.wet > 0) return;
  const { street, along } = city.nearest(p.x, p.z), { length, trim, road } = city.streets[street], place = Math.max(trim[0] + 2, Math.min(length - trim[1] - 2, along));
  const river = city.layout.river!, sides = [road + 1.5, -road - 1.5].map((d) => city.at(street, place, d)).sort((a, b) => river.bank(b.x, b.z) - river.bank(a.x, a.z));
  Object.assign(p, { ...sides[0], y: 0, vy: 0, vx: 0, vz: 0, down: 0 });
}

export function stepSinking(world: World, city: City) {
  const { mayhem } = world;
  for (const v of mayhem.sinking) if (fall(v.car, city, 0.9)) world.events.push({ type: 'splash', car: -1 });
  mayhem.sinking = mayhem.sinking.filter((v) => world.tick - v.since < OVERBOARD.sinks);
}

/** Whether a vehicle is about to go through the railing. */
export const goesOver = (c: Body, city: City, least = OVERBOARD.vehicle) => breach(c, city, CAR.halfWidth, least);
