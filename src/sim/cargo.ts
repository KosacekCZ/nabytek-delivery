import type { Body } from './car.ts';
import type { City } from './city.ts';
import { GOLDEN_SOFA } from './catalog.ts';
import { DT, TICK_RATE } from './config.ts';
import { claimOffer, newOffer, offersFor, RATINGS, refreshOffers, within, type ExpressCar, type ExpressWorld, type Order } from './express.ts';
import { advance, GOAL, TALLY } from './goals.ts';
import { touch } from './items.ts';
import { KNOCKED, MAYHEM, sabotage, type Mayhem } from './mayhem.ts';
import { loadUp, RIDE } from './vehicles.ts';

/** Furniture on foot. Times are in ticks, distances in metres. */
export const CARGO = {
  /** How close one has to be to a door, to something on the ground, and to a vehicle to unload it. */
  door: 2.3, ground: 2, van: 1.6,
  /** Fastest that a vehicle may go for someone to take things out of it. */
  still: 2.5,
  /** Share of the walking pace with full hands. */
  pace: 0.62,
  /** Lost each time it falls. */
  fall: 0.12,
  /** Share of the fee for someone else's order, and how many times the golden sofa pays. */
  stolen: 0.6, golden: 5,
  /** Things on the ground are swept up after this. */
  left: 60 * TICK_RATE,
  /** A stack leans by a turn, and swings back like a spring. It falls beyond 1. */
  sway: { turn: 0.3, spring: 14, damp: 1.8, each: 0.13 },
};

/** An order lying about, for anyone to take. */
export interface Goods { id: number; x: number; z: number; until: number; order: Order }

export type CargoEvent = { car: number } & (
  | { type: 'grab'; order: Order }
  /** Took it out of the vehicle of `victim`, or -1 if nobody's. */
  | { type: 'steal'; victim: number; order: Order }
  | { type: 'drop'; who: number }
);

type World = ExpressWorld & { mayhem: Mayhem };
const cm = (v: number) => Math.round(v * 100) / 100;

/** Set down what someone carries, or let it fall. */
export function putDown(world: World, id: number, city: City, fallen = false, by = -1) {
  const p = world.mayhem.players[id], order = p.hands;
  if (!order) return;
  Object.assign(p, { hands: null, lean: 0, swing: 0 });
  if (fallen) {
    order.condition = Math.round((order.condition - CARGO.fall) * 100) / 100;
    p.tally[TALLY.drops]++;
    if (order.condition <= 0) {
      world.events.push({ type: 'ruined', car: id, who: order.who });
      refreshOffers(world, id, city);
      if (by >= 0) sabotage(world, by, id, KNOCKED, true);
      return;
    }
    world.events.push({ type: 'drop', car: id, who: order.who });
  }
  world.mayhem.goods.push({ id: world.mayhem.made++, x: cm(p.x + Math.sin(p.heading) * 0.8), z: cm(p.z + Math.cos(p.heading) * 0.8), until: world.tick + (order.golden ? order.left : CARGO.left), order });
}

/** What the hands can do right now. */
export interface Handling { does: 'load' | 'put' | 'take' | 'steal' | 'fetch'; go(): void }

/** Take the closest furniture, load it or put it down. */
export function handling(world: World, id: number, city: City): Handling | undefined {
  const { players, parked, goods } = world.mayhem, p = players[id];
  if (!p.out || p.down) return;
  const still = (c: Body) => Math.hypot(c.vx, c.vz) < CARGO.still && !!touch(c, p.x, p.z, CARGO.van);
  if (p.hands) {
    // Into one's own vehicle, or any that is empty
    if (p.ride >= 0 && !world.couriers[id].order && still(world.cars[id])) return { does: 'load', go: () => loadUp(world, id, city) };
    const v = parked.find((o) => !o.order && still(o.car));
    return v ? { does: 'load', go: () => {
      v.order = p.hands;
      v.car.load = [...p.hands!.load];
      p.hands = null;
    } } : { does: 'put', go: () => putDown(world, id, city) };
  }
  const hold = (order: Order) => Object.assign(p, { hands: order, lean: 0, swing: 0 }), away = (g: Goods) => Math.hypot(g.x - p.x, g.z - p.z);
  const near = goods.filter((g) => away(g) < CARGO.ground).sort((a, b) => away(a) - away(b))[0];
  if (near) return { does: 'take', go: () => {
    world.mayhem.goods = goods.filter((g) => g !== near);
    hold(near.order);
    world.events.push({ type: 'grab', car: id, order: near.order });
  } };
  /** Out of a vehicle that belongs to player `victim`, or to nobody. */
  const from = (car: ExpressCar, order: Order, victim: number, empty: () => void): Handling => ({ does: victim === id ? 'take' : 'steal', go: () => {
    empty();
    car.load = [];
    hold(order);
    world.events.push(victim === id ? { type: 'grab', car: id, order } : { type: 'steal', car: id, victim, order });
    if (victim !== id) advance(world, id, GOAL.rob, victim);
    // Whoever has nothing to do any more finds something close by.
    if (victim >= 0 && victim !== id) refreshOffers(world, victim, city);
  } });
  for (const k of [id, ...players.keys()]) {
    const me = world.couriers[k], { order } = me;
    if (order && players[k].ride >= 0 && still(world.cars[k])) return from(world.cars[k], order, k, () => Object.assign(me, { order: null, handling: 0 }));
  }
  for (const v of parked) if (v.order && still(v.car)) return from(v.car, v.order, v.order.owner, () => { v.order = null; });
  // An order can be fetched at its ring without a vehicle.
  const offer = offersFor(world, id).find((o) => within(p, city.spots[o.spot]));
  return offer && { does: 'fetch', go: () => {
    const order = claimOffer(world, id, offer, city);
    hold(order);
    world.events.push({ type: 'grab', car: id, order });
  } };
}

export const useHands = (world: World, id: number, city: City) => handling(world, id, city)?.go();

/** A stack in someone's arms leans outwards when they turn. Too far, and it falls. */
export function sway(world: World, id: number, turned: number, city: City) {
  const p = world.mayhem.players[id];
  if (!p.hands) return;
  const { turn, spring, damp, each } = CARGO.sway, size = 0.75 + p.hands.load.length * each, v = Math.hypot(p.vx, p.vz);
  p.swing += turned * v * turn * size + (-p.lean * spring - p.swing * damp + Math.sin(world.tick * 0.09 + id) * v * 0.25 * size) * DT;
  p.lean += p.swing * DT;
  if (Math.abs(p.lean) > 1) putDown(world, id, city, true);
}

/** Furniture that is carried, lies about or stands in a vehicle without a driver: time runs out, and doors open. */
export function stepCargo(world: World, city: City) {
  const { mayhem } = world, late = (o: Order) => --o.left <= 0;
  mayhem.players.forEach((p, id) => {
    if (!p.hands) return;
    if (late(p.hands)) {
      world.events.push({ type: 'cancel', car: id, who: p.hands.who });
      p.hands = null;
      refreshOffers(world, id, city);
      return;
    }
    const { door } = city.spots[p.hands.to];
    if (!p.down && Math.hypot(door.x - p.x, door.z - p.z) < CARGO.door) deliver(world, id, city);
  });
  mayhem.goods = mayhem.goods.filter((g) => {
    if (!late(g.order) && world.tick < g.until) return true;
    if (g.order.owner >= 0) refreshOffers(world, g.order.owner, city);
    return false;
  });
  for (const v of mayhem.parked) if (v.order && late(v.order)) { v.order = null; v.car.load = []; }
}

/** Whether an order pays its bearer in full. */
export const isOwn = (order: Order, id: number) => order.owner === id || !!order.golden;

/** What an order would pay player `id` now. */
export function worth(world: Pick<ExpressWorld, 'clock' | 'mayhem'>, order: Order, id: number) {
  return Math.round((order.fee * order.condition * (isOwn(order, id) ? 1 : CARGO.stolen) * (world.mayhem?.finale ? 2 : 1)) / 10) * 10;
}

export function deliver(world: World, id: number, city: City) {
  const p = world.mayhem.players[id], me = world.couriers[id], order = p.hands!, share = order.left / order.limit, rating = RATINGS.findIndex((r) => share >= r.left);
  const delivery = { who: order.who, load: order.load, rating, fee: Math.round((worth(world, order, id) * RATINGS[rating].bonus) / 10) * 10 };
  p.hands = null;
  me.deliveries.push(delivery);
  world.events.push({ type: 'deliver', car: id, delivery, seconds: 0 });
  p.tally[TALLY.delivered]++;
  if (!isOwn(order, id)) { p.tally[TALLY.stolen]++; advance(world, id, GOAL.steal); }
  advance(world, id, GOAL.deliver);
  if (order.condition === 1) advance(world, id, GOAL.perfect);
  if (p.ride === RIDE.scooter && !p.out) advance(world, id, GOAL.scooter);
  if (!me.order) refreshOffers(world, id, city);
}

/** The golden sofa appears in the middle of a street, far from everyone. */
export function layGolden(world: World, city: City, street: number, limit: number) {
  const offer = newOffer(world, 0, city, false), at = city.at(street, city.part(street, 0.5), 0), away = Math.hypot(city.spots[offer.to].x - at.x, city.spots[offer.to].z - at.z);
  const order: Order = { ...offer, owner: -1, golden: 1, load: [GOLDEN_SOFA], fee: offer.fee * CARGO.golden, distance: Math.round(away), left: limit, limit, condition: 1 };
  world.mayhem.goods.push({ id: world.mayhem.made++, x: cm(at.x), z: cm(at.z), until: world.tick + limit, order });
}

/** Runners bump into each other, and whoever has their hands full drops it. */
export function bump(world: World, city: City) {
  const { players } = world.mayhem;
  players.forEach((a, i) => players.forEach((b, k) => {
    if (i === k || !a.out || !b.out || a.down || b.down) return;
    const dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz) || 1e-6;
    if (d > 0.85) return;
    b.x += (dx / d) * (0.85 - d) * 0.5;
    b.z += (dz / d) * (0.85 - d) * 0.5;
    // Who runs into whom
    const speed = (a.vx * dx + a.vz * dz) / d;
    if (speed < 5 || speed < -(b.vx * dx + b.vz * dz) / d) return;
    if (!b.hands) return;
    putDown(world, k, city, true, i);
    Object.assign(b, { down: Math.round(MAYHEM.foot.down * 0.6), vx: (dx / d) * 5, vz: (dz / d) * 5 });
    world.events.push({ type: 'hurt', car: k });
    sabotage(world, i, k, KNOCKED);
  }));
}


/** What player `id` is busy with: in their hands, on board, or on board of whoever they ride with. */
export function jobOf(world: Pick<ExpressWorld, 'couriers' | 'mayhem'>, id: number): Order | null {
  const p = world.mayhem?.players[id];
  return p?.hands ?? world.couriers[p && p.with >= 0 ? p.with : id].order;
}
