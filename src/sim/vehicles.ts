import { collideCars, spawnState, type Body, type CarInput } from './car.ts';
import type { City, P } from './city.ts';
import { CAR, CAR_SPECS, DT, TICK_RATE, type CarSpec } from './config.ts';
import { found, isSecret } from './arsenal.ts';
import { putDown } from './cargo.ts';
import { hash } from './delivery.ts';
import { refreshOffers, type ExpressCar, type ExpressWorld, type Order } from './express.ts';
import { cityField } from './field.ts';
import { BANANA, BARRICADE, BLAST, BOMB, BURNT, CROWD, CRASH, DOZER, GEYSER, lay, OIL, touch } from './items.ts';
import { advance, GOAL, TALLY } from './goals.ts';
import { claim } from './bounty.ts';
import { knockDown, MAYHEM, sabotage, whereabouts, WRECKED, type Mayhem, type Runner } from './mayhem.ts';
import { goesOver, sink, stepSinking } from './overboard.ts';
import { sendAway } from './traffic.ts';
import { TRAM, tramLength } from './trams.ts';

/** What a player drives: the van of player 0 to 3, one of these, a tram (`tram` and its place among the trams), or nothing. */
export const RIDE = { none: -1, car: 10, wagon: 11, dozer: 12, scooter: 13, tank: 14, heli: 15, tram: 20 };

/** Balance of vehicles in Mayhem. Damage is in points of hull, speeds in m/s, times in ticks. */
export const VEHICLES = {
  hull: { van: 100, car: 70, wagon: 90, dozer: 320, scooter: 30, tank: 650, heli: 150 },
  /** Damage by another player's vehicle: per m/s above `from`, times `dozer` for a bulldozer. The one who rams takes `own` of it. */
  ram: { from: 6, each: 3, own: 0.25, dozer: 2.4 },
  /** An e-scooter takes no damage. From this many points on, whoever rides it falls off. */
  throws: 4,
  /** Riding into something at this speed does it too. */
  tumble: 9,
  /** The same for walls and traffic, which are nobody's doing. */
  crash: { from: 16, each: 0.9 },
  /** By a trap, and by a tram with a player in the cab or without. */
  trap: { small: 4, middle: 16, large: 28, bomb: 65 },
  tram: { driven: 70, line: 12 },
  police: 4,
  /** Whoever was not hit for `rest` gets a point back every `every`. */
  heal: { rest: 8 * TICK_RATE, every: 45 },
  /** Between two hits that count. */
  pause: 20,
  /** Below this it smokes. */
  smoking: 45,
  /** A stolen car left alone disappears after this, if nobody is within `near` metres. */
  left: 40 * TICK_RATE, near: 35,
  /** Fastest that a car may go for someone to get in. */
  board: 4.5,
  dozers: 2, scooters: 18,
  tramDrive: { top: 19, accel: 3.2, brake: 7, over: 1.7 },
};
const SPECS: Record<number, CarSpec> = {
  [RIDE.car]: { id: 'car', name: 'Car', topSpeed: 0.98, accel: 1.02, grip: 1.04, charge: 1, capacity: 4 },
  [RIDE.wagon]: { id: 'wagon', name: 'Van', topSpeed: 0.92, accel: 0.95, grip: 0.96, charge: 1, capacity: 5 },
  [RIDE.dozer]: { id: 'dozer', name: 'Bulldozer', topSpeed: 0.34, accel: 0.75, grip: 1.3, charge: 0.4, capacity: 4 },
  [RIDE.scooter]: { id: 'scooter', name: 'E-scooter', topSpeed: 0.46, accel: 0.8, grip: 1.15, charge: 0.7, capacity: 3 },
  [RIDE.tank]: { id: 'tank', name: 'Tank', topSpeed: 0.36, accel: 0.7, grip: 1.3, charge: 0.3, capacity: 4 },
  [RIDE.heli]: { id: 'heli', name: 'Helicopter', topSpeed: 1, accel: 1, grip: 1, charge: 0, capacity: 4 },
};
const HULLS: Record<number, number> = {
  [RIDE.car]: VEHICLES.hull.car, [RIDE.wagon]: VEHICLES.hull.wagon, [RIDE.dozer]: VEHICLES.hull.dozer, [RIDE.scooter]: VEHICLES.hull.scooter, [RIDE.tank]: VEHICLES.hull.tank, [RIDE.heli]: VEHICLES.hull.heli,
};

/** A vehicle that nobody sits in. */
export interface Parked { id: number; ride: number; paint: number; hull: number; since: number; order: Order | null; car: ExpressCar }

export type VehicleEvent = { car: number } & (
  /** Took a vehicle that is not their own. `victim` is the player it was taken from, or -1. */
  | { type: 'hijack'; ride: number; victim: number }
  /** Their vehicle blew up, thanks to player `by` or -1. */
  | { type: 'wrecked'; by: number }
  /** Sat down beside player `driver`, or took over the wheel from them. */
  | { type: 'along'; driver: number }
  | { type: 'wheel'; from: number }
  /** Went through the railing into the river, and hit the water. */
  | { type: 'overboard'; by: number }
  | { type: 'splash' }
);

type World = ExpressWorld & { mayhem: Mayhem };

export const inTram = (p: Runner) => p.ride >= RIDE.tram;
export const hullOf = (ride: number) => HULLS[ride] ?? VEHICLES.hull.van;
/** Bulldozers and tanks push everything else aside, and everything pushes an e-scooter. */
export const isHeavy = (ride: number) => ride === RIDE.dozer || ride === RIDE.tank;
/** How much two vehicles that meet push each other about, for `collideCars`. */
export function shares(a: number, b: number): [number, number, boolean, boolean] {
  const weight = (ride: number) => (isHeavy(ride) ? 2 : ride === RIDE.scooter ? 0 : 1), d = weight(a) - weight(b);
  return [d > 0 ? 0.1 : d < 0 ? 1.6 : 1, d > 0 ? 1.6 : d < 0 ? 0.1 : 1, a === RIDE.scooter, b === RIDE.scooter];
}
export function specOf(world: Pick<ExpressWorld, 'drivers' | 'mayhem'>, id: number): CarSpec {
  const ride = world.mayhem ? world.mayhem.players[id].ride : id;
  return SPECS[ride] ?? CAR_SPECS[world.drivers[ride]?.model ?? world.drivers[id].model];
}

/** A car standing in the open city. */
export const standing = (x: number, z: number, heading: number, city: City): ExpressCar => ({ ...spawnState(x, z, heading), y: city.ground(x, z), vy: 0, air: 0 });
/** Where the car of a player without one is kept: far from everything. */
const nowhere = (id: number): ExpressCar => ({ ...spawnState(4000 + id * 60, 4000, 0), y: 0, vy: 0, air: 0 });

/** E-scooters, and a few bulldozers at the kerb, away from where players start. */
export function parkSpares(world: World, city: City, taken: number[]) {
  const free = city.streets.map((_, i) => i).filter((i) => city.streets[i].kind === 'street' && city.part(i, 1) - city.part(i, 0) > 50 && !taken.includes(i) && !city.tram?.streets.has(i))
    .sort((a, b) => hash(world.settings.seed, a, 95) - hash(world.settings.seed, b, 95));
  for (const street of free.slice(0, VEHICLES.dozers)) {
    const along = city.part(street, 0.4), { x, z } = city.at(street, along, -(city.streets[street].road + 1.6));
    park(world, { ride: RIDE.dozer, paint: 0, hull: VEHICLES.hull.dozer, order: null, car: standing(x, z, city.heading(street, along), city) });
  }
  // E-scooters stand about on the pavements everywhere.
  const all = city.streets.map((_, i) => i).filter((i) => city.part(i, 1) - city.part(i, 0) > 25).sort((a, b) => hash(world.settings.seed, a, 106) - hash(world.settings.seed, b, 106));
  all.slice(0, VEHICLES.scooters).forEach((street, k) => {
    const along = city.part(street, 0.3 + hash(world.settings.seed, k, 107) * 0.4), side = k % 2 ? 1 : -1, { x, z } = city.at(street, along, side * (city.streets[street].road + 1.6));
    park(world, { ride: RIDE.scooter, paint: k % 3, hull: VEHICLES.hull.scooter, order: null, car: standing(x, z, city.heading(street, along) + side * 1.2, city) });
  });
}

export function park(world: World, what: Omit<Parked, 'id' | 'since'>) {
  world.mayhem.parked.push({ id: world.mayhem.made++, since: world.tick, ...what });
}

/** Whoever sits beside player `id`, or -1. */
export const passenger = (m: Mayhem, id: number) => m.players.findIndex((o) => o.with === id);

/** The one beside the driver slides over and drives on, with the furniture on board. Returns whether there was anyone. */
export function handOver(world: World, id: number) {
  const { players } = world.mayhem, next = passenger(world.mayhem, id), p = players[id];
  if (next < 0) return false;
  Object.assign(players[next], { with: -1, ride: p.ride, paint: p.paint, hull: p.hull, hurt: p.hurt });
  world.cars[next] = world.cars[id];
  world.couriers[next].order = world.couriers[id].order;
  Object.assign(world.couriers[id], { order: null, handling: 0 });
  p.ride = RIDE.none;
  world.cars[id] = nowhere(id);
  world.events.push({ type: 'wheel', car: next, from: id });
  return true;
}

/** Keep a passenger where the vehicle is. */
export function rideAlong(world: World, id: number) {
  const p = world.mayhem.players[id], { x, z, heading, vx, vz } = world.cars[p.with];
  Object.assign(p, { x, z, heading, vx, vz });
  if (world.tick % TICK_RATE === 0) advance(world, id, GOAL.along);
}

/** Leave the vehicle of player `id` where it is, with all that is in it. */
export function abandon(world: World, id: number) {
  const p = world.mayhem.players[id], me = world.couriers[id];
  if (!inTram(p) && handOver(world, id)) return;
  if (p.ride >= 0 && !inTram(p)) {
    park(world, { ride: p.ride, paint: p.paint, hull: p.hull, order: me.order, car: { ...world.cars[id], load: [...world.cars[id].load] } });
    me.order = null;
  }
  me.handling = 0;
  p.ride = RIDE.none;
  world.cars[id] = nowhere(id);
}

function take(world: World, id: number, what: Omit<Parked, 'id' | 'since'>, victim: number, city: City) {
  const p = world.mayhem.players[id];
  abandon(world, id);
  Object.assign(p, { ride: what.ride, paint: what.paint, hull: what.hull, out: 0, vx: 0, vz: 0 });
  world.cars[id] = Object.assign(what.car, { held: 0, stuckTicks: 0 });
  world.couriers[id].order = what.order;
  if (what.ride === id) world.events.push({ type: 'enter', car: id });
  else {
    if (isSecret(what.ride)) found(world, id, what.ride);
    else world.events.push({ type: 'hijack', car: id, ride: what.ride, victim });
    // An e-scooter is there for everyone.
    if (what.ride !== RIDE.scooter) { p.tally[TALLY.hijacks]++; advance(world, id, GOAL.hijack); }
    if (victim >= 0) advance(world, id, GOAL.take, victim);
  }
  if (p.hands) loadUp(world, id, city);
}

/** What someone carries goes on board, or to the ground if there is no room. */
export function loadUp(world: World, id: number, city: City) {
  const p = world.mayhem.players[id], me = world.couriers[id];
  if (!p.hands) return;
  if (me.order || p.ride < 0 || inTram(p)) return putDown(world, id, city);
  me.order = p.hands;
  world.cars[id].load = [...p.hands.load];
  p.hands = null;
}

/** Something to get into. `beside` is the player at the wheel, or -1. */
export interface Boarding { ride: number; beside: number; go(): void }

/** What is closest to someone on foot: a vehicle without a driver or a passenger, a car of the traffic, a bulldozer or a tram. */
export function boarding(world: World, id: number, city: City): Boarding | undefined {
  const { players, parked } = world.mayhem, p = players[id], reach = MAYHEM.foot.enter;
  if (!p.out || p.down) return;
  let best = -Infinity, found: Boarding | undefined;
  const offer = (c: Body, ride: number, go: () => void, more = 0, beside = -1) => {
    const hit = touch(c, p.x, p.z, reach);
    if (!hit || 'y' in c && (c as ExpressCar).y - city.ground(c.x, c.z) > 1.2 || Math.hypot(c.vx, c.vz) > VEHICLES.board || hit.deep + more <= best) return;
    best = hit.deep + more;
    found = { ride, beside, go };
  };
  // One's own first
  if (p.ride >= 0) offer(world.cars[id], p.ride, () => { p.out = 0; world.events.push({ type: 'enter', car: id }); loadUp(world, id, city); }, 9);
  players.forEach((o, k) => {
    if (k === id || !o.out || o.ride < 0) return;
    offer(world.cars[k], o.ride, () => {
      const what = { ride: o.ride, paint: o.paint, hull: o.hull, order: world.couriers[k].order, car: world.cars[k] };
      world.couriers[k].order = null;
      o.ride = RIDE.none;
      world.cars[k] = nowhere(k);
      take(world, id, what, k, city);
    });
  });
  // The seat beside someone at the wheel
  players.forEach((o, k) => {
    if (k === id || o.out || o.arrested || o.ride < 0 || inTram(o) || passenger(world.mayhem, k) >= 0) return;
    offer(world.cars[k], o.ride, () => {
      abandon(world, id);
      Object.assign(p, { with: k, out: 0 });
      if (p.hands && !world.couriers[k].order) {
        world.couriers[k].order = p.hands;
        world.cars[k].load = [...p.hands.load];
        p.hands = null;
      } else putDown(world, id, city);
      rideAlong(world, id);
      world.events.push({ type: 'along', car: id, driver: k });
    }, 0, k);
  });
  parked.forEach((v) => offer(v.car, v.ride, () => {
    world.mayhem.parked = world.mayhem.parked.filter((o) => o !== v);
    take(world, id, v, v.ride < RIDE.car ? v.ride : -1, city);
  }, v.ride === id ? 5 : 0));
  world.traffic.forEach((t, i) => offer(t, t.model ? RIDE.wagon : RIDE.car, () => {
    const ride = t.model ? RIDE.wagon : RIDE.car, car = standing(t.x, t.z, t.heading, city);
    const paint = t.color;
    // Its place in the list stays, as another car somewhere else.
    sendAway(world.traffic, i, city, players.map((_, k): P => whereabouts(world, k)), hash(world.tick, i, 96));
    take(world, id, { ride, paint, hull: hullOf(ride), order: null, car }, -1, city);
  }));
  for (const t of world.items.things) if (t.kind === DOZER) offer(t, RIDE.dozer, () => {
    world.items.things = world.items.things.filter((o) => o !== t);
    take(world, id, { ride: RIDE.dozer, paint: 0, hull: VEHICLES.hull.dozer, order: null, car: standing(t.x, t.z, t.heading, city) }, -1, city);
  });
  if (found) return found;
  const line = city.tram;
  if (line) world.trams.forEach((t, k) => {
    if (found || players.some((o) => o.ride === RIDE.tram + k) || t.v > VEHICLES.board + 1) return;
    const { dist } = line.closest(p.x, p.z, t.s - tramLength(k), tramLength(k));
    if (dist > TRAM.halfWidth + reach) return;
    found = { ride: RIDE.tram + k, beside: -1, go: () => {
      abandon(world, id);
      if (p.hands) putDown(world, id, city);
      Object.assign(p, { ride: RIDE.tram + k, hull: 100, out: 0 });
      p.tally[TALLY.hijacks]++;
      advance(world, id, GOAL.hijack);
      world.events.push({ type: 'hijack', car: id, ride: p.ride, victim: -1 });
      ridden(world, id, city);
    } };
  });
  return found;
}

export const board = (world: World, id: number, city: City) => boarding(world, id, city)?.go();

/** Whoever drives a tram is where its nose is. */
function ridden(world: World, id: number, city: City) {
  const p = world.mayhem.players[id], t = world.trams[p.ride - RIDE.tram], at = city.tram!.pose(t.s - 2);
  Object.assign(p, at, { vx: Math.sin(at.heading) * t.v, vz: Math.cos(at.heading) * t.v });
}

/** Trams with a player in the cab. */
export const driven = (m: Mayhem | null) => new Set(m?.players.filter(inTram).map((p) => p.ride - RIDE.tram));

/** Drive a tram: it stays on its rails, and does not stop for anything but the next tram. */
export function driveTram(world: World, id: number, input: CarInput, city: City) {
  const p = world.mayhem.players[id], k = p.ride - RIDE.tram, t = world.trams[k], line = city.tram!, { top, accel, brake, over } = VEHICLES.tramDrive;
  const room = Math.min(...world.trams.map((o, i) => (i === k ? Infinity : line.ahead(t.s, o.s - tramLength(i)) - 3)));
  const most = Math.min(top, line.speed(t.s) * over, Math.sqrt(2 * brake * 0.6 * Math.max(0, room))), want = input.throttle ? most : input.brake ? 0 : t.v * 0.995;
  t.v = Math.max(0, t.v + Math.max(-brake * DT, Math.min(accel * DT, Math.min(want, most) - t.v)));
  Object.assign(t, { wait: 0, call: -1 });
  ridden(world, id, city);
  if (world.tick % TICK_RATE === 0 && t.v > 2) advance(world, id, GOAL.tram);
}

export function leaveTram(world: World, id: number, city: City) {
  const p = world.mayhem.players[id], t = world.trams[p.ride - RIDE.tram], at = city.tram!.pose(t.s - 2);
  // Doors are on the right.
  Object.assign(p, { ride: RIDE.none, out: 1, heading: at.heading, x: at.x - Math.cos(at.heading) * 2.4, z: at.z + Math.sin(at.heading) * 2.4, vx: 0, vz: 0 });
  world.events.push({ type: 'leave', car: id });
}

/** Player `id` has no vehicle any more. Returns the order that was in it. */
export function vacate(world: World, id: number) {
  const { order } = world.couriers[id];
  Object.assign(world.couriers[id], { order: null, handling: 0 });
  world.mayhem.players[id].ride = RIDE.none;
  world.cars[id] = nowhere(id);
  return order;
}

/** Take hull off the vehicle of player `id`. `by` is the player who did it, or -1. */
export function damage(world: World, id: number, points: number, by: number, city: City) {
  const p = world.mayhem.players[id];
  // Police cars knock things about too, and nobody is to be credited for that.
  if (!world.mayhem.players[by]) by = -1;
  if (!world.mayhem.live || world.over || points <= 0 || p.ride < 0 || inTram(p) || world.tick - p.hurt < VEHICLES.pause) return;
  if (p.ride === RIDE.scooter) return points < VEHICLES.throws ? undefined : throwOff(world, id, city, by === id ? -1 : by);
  p.hull = Math.max(0, p.hull - Math.round(points));
  p.hurt = world.tick;
  // Someone who was just hit may crash because of it.
  if (by >= 0 && by !== id) Object.assign(p, { foe: by, foeAt: world.tick });
  if (p.hull > 0) return;
  const c = world.cars[id], foe = by >= 0 && by !== id ? by : world.tick - p.foeAt < 5 * TICK_RATE ? p.foe : -1, { order } = world.couriers[id];
  burn(world, c, id, city);
  if (order) world.events.push({ type: 'ruined', car: id, who: order.who });
  const thrown = world.mayhem.players.filter((o, i) => (i === id ? !o.out && !o.arrested : o.with === id));
  vacate(world, id);
  thrown.forEach((o) => {
    const side = o === p ? 1 : -1;
    Object.assign(o, { with: -1, out: 1, down: MAYHEM.foot.down, heading: c.heading, x: c.x + Math.cos(c.heading) * 1.8 * side, z: c.z - Math.sin(c.heading) * 1.8 * side, vx: c.vx * 0.5 + Math.cos(c.heading) * 6 * side, vz: c.vz * 0.5 - Math.sin(c.heading) * 6 * side });
  });
  world.events.push({ type: 'wrecked', car: id, by: foe });
  if (order) refreshOffers(world, id, city);
  if (foe >= 0) wreckedBy(world, foe, id);
}

/** Off the e-scooter, which stays there, with what was on it. */
function throwOff(world: World, id: number, city: City, by: number) {
  if (by >= 0) claim(world, by, id);
  const { players } = world.mayhem, p = players[id], c = world.cars[id], beside = passenger(world.mayhem, id), { ride, paint, hull } = p;
  park(world, { ride, paint, hull, order: null, car: { ...c, load: [] } });
  p.hands = vacate(world, id);
  for (const k of [id, beside]) {
    if (k < 0) continue;
    Object.assign(players[k], { with: -1, out: 1, down: 0, heading: c.heading, x: c.x, z: c.z });
    knockDown(world, k, c.vx * 0.8, c.vz * 0.8, city, by);
  }
}

export function wreckedBy(world: World, by: number, victim: number) {
  const who = world.mayhem.players[by];
  if (!who) return;
  claim(world, by, victim);
  who.tally[TALLY.wrecks]++;
  advance(world, by, GOAL.wreck, victim);
  advance(world, by, GOAL.wrecks);
  sabotage(world, by, victim, WRECKED);
}

const burn = (world: World, c: Body, by: number, city: City) => {
  const t = lay(world, BURNT, by, c.x, c.z, c.heading, cityField(city));
  // Whoever crawls out of it is not held up.
  Object.assign(t, { vx: 0, vz: 0 });
};

/** The points that a trap takes off. */
export const trapDamage = (item: number) => {
  const { small, middle, large, bomb } = VEHICLES.trap;
  return item === BOMB ? bomb : item === BANANA || item === OIL ? small : item === BARRICADE || item === GEYSER ? middle : item === CROWD ? 0 : item >= CRASH ? large : middle;
};

/** Players' vehicles that ran into each other at `hit` m/s, with the speeds they had before. */
export function rammed(world: World, a: number, b: number, hit: number, va: number, vb: number, city: City) {
  const { from, each, own, dozer } = VEHICLES.ram, base = (hit - from) * each;
  if (base <= 0) return;
  const [by, victim] = va >= vb ? [a, b] : [b, a], rides = world.mayhem.players, heavy = isHeavy(rides[by].ride), light = rides[victim].ride === RIDE.scooter;
  // An e-scooter does no harm to a van, only to its rider.
  if (rides[by].ride !== RIDE.scooter || light) damage(world, victim, base * (heavy ? dozer : 1), by, city);
  if (rides[by]?.ride === RIDE.scooter) damage(world, by, base, -1, city);
  else if (!heavy && !light) damage(world, by, base * own, -1, city);
}

/** Vehicles without a driver: pushed about, blown up, and cleared away after a while. */
export function stepParked(world: World, city: City) {
  stepSinking(world, city);
  const m = world.mayhem, gone = new Set<Parked>(), { from, each, own, dozer } = VEHICLES.ram;
  for (const v of m.parked) {
    const { car, hull: whole } = v;
    if (car.vx || car.vz) {
      car.x += car.vx * DT;
      car.z += car.vz * DT;
      if (m.live && goesOver(car, city, 5)) {
        gone.add(v);
        sink(world, v);
        continue;
      }
      const keep = Math.hypot(car.vx, car.vz) < 0.3 ? 0 : 0.94;
      car.vx *= keep;
      car.vz *= keep;
      cityField(city).confine(car as never, CAR.halfWidth);
    }
    car.y = city.ground(car.x, car.z);
    car.air = 0;
    let by = -1;
    world.cars.forEach((c, id) => {
      if (Math.abs(c.y - car.y) > 1.2) return;
      const before = c.impact, heavy = isHeavy(m.players[id].ride), light = v.ride === RIDE.scooter, [mine, its, ...thin] = shares(m.players[id].ride, v.ride);
      c.impact = car.impact = 0;
      collideCars(c, car, mine === 1 ? 0.7 : mine, its, ...thin);
      const hit = c.impact, points = (hit - from) * each;
      if (points > 0 && !light) {
        v.hull -= points * (heavy ? dozer : 1);
        by = id;
        if (!heavy) damage(world, id, points * own, -1, city);
      }
      c.impact = Math.max(before, hit);
    });
    for (const o of m.police) if (o.target >= 0) collideCars(o.car, car, 0.8, 0.8, false, v.ride === RIDE.scooter);
    for (const t of world.traffic) if (t.loose) collideCars(t, car, 0.8, 0.8, false, v.ride === RIDE.scooter);
    for (const t of world.items.things) if (v.ride !== RIDE.scooter && t.kind === BOMB && t.hp <= 0 && t.born === world.tick && Math.hypot(t.x - car.x, t.z - car.z) < BLAST.reach) { v.hull -= VEHICLES.trap.bomb; by = t.by; }
    v.hull = Math.round(v.hull);
    if (!m.live) v.hull = whole;
    if (v.hull <= 0) {
      gone.add(v);
      burn(world, car, by, city);
      if (v.ride < RIDE.car && by >= 0 && by !== v.ride) {
        world.events.push({ type: 'wrecked', car: v.ride, by });
        wreckedBy(world, by, v.ride);
      }
    }
    // Vans wait for their owners, and so do things of value.
    if ((v.ride === RIDE.car || v.ride === RIDE.wagon) && !v.order && world.tick - v.since > VEHICLES.left && m.players.every((_, id) => { const p = whereabouts(world, id); return Math.hypot(p.x - car.x, p.z - car.z) > VEHICLES.near; })) gone.add(v);
  }
  if (gone.size) m.parked = m.parked.filter((v) => !gone.has(v));
}

/** Whoever is left in peace gets their vehicle back into shape, bit by bit. */
export function heal(world: World) {
  world.mayhem.players.forEach((p) => {
    if (p.ride >= 0 && !inTram(p) && p.hull < hullOf(p.ride) && world.tick - p.hurt > VEHICLES.heal.rest && world.tick % VEHICLES.heal.every === 0) p.hull++;
  });
}

/** Whether a tram with a player in it is what hit player `id`: that player, or -1. */
export function tramDriver(world: World, c: Body, city: City) {
  const line = city.tram!;
  let near = Infinity, by = -1;
  world.trams.forEach((t, k) => {
    const { dist } = line.closest(c.x, c.z, t.s - tramLength(k), tramLength(k));
    if (dist < near) { near = dist; by = world.mayhem.players.findIndex((p) => p.ride === RIDE.tram + k); }
  });
  return near < TRAM.halfWidth + CAR.halfWidth + 1.5 ? by : -1;
}
