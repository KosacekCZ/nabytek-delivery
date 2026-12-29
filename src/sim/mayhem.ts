import { blowUp, fire, isSecret, type ArsenalEvent } from './arsenal.ts';
import { stake, survive, type BountyEvent } from './bounty.ts';
import { bot } from './bots.ts';
import { angleDiff, collideCars, forwardSpeed, NO_INPUT, spawnState, type Body, type CarInput } from './car.ts';
import type { City, P, Spot } from './city.ts';
import { CAR, DT, TICK_RATE, type CarSpec } from './config.ts';
import { bump, CARGO, putDown, stepCargo, sway, useHands, type CargoEvent, type Goods } from './cargo.ts';
import type { CityEvent, CityNews } from './cityEvents.ts';
import { hash } from './delivery.ts';
import { headFor, knock, moveVan, putOnRoad, refreshOffers, within, type ExpressCar, type ExpressWorld, type Order } from './express.ts';
import { cityField } from './field.ts';
import { punch, type PunchEvent } from './fists.ts';
import { advance, GOAL, nextGoal, TALLY } from './goals.ts';
import {
  BANANA, BARRICADE, BLAST, BOMB, BURNT, CONE, CRASH, CROWD, DOZER, GEYSER, GRAVEL, ITEM, itemAt, lay, layCrash, layRoadworks, NITRO, OIL, ROADWORKS, shopper, STONE, stoneRadius,
  SUV, touch, touchBoard, WRECK, wreckAt,
  type ItemWorld, type Taker,
} from './items.ts';
import { rollIn, swim } from './overboard.ts';
import { PEDESTRIANS } from './pedestrians.ts';
import { keepInside } from './traffic.ts';
import { hitTrams } from './trams.ts';
import { abandon, board, damage, driveTram, handOver, heal, hullOf, inTram, leaveTram, parkSpares, RIDE, rideAlong, VEHICLES, type Parked, type VehicleEvent } from './vehicles.ts';

/** Rules and balance of the Mayhem mode, which is Express with sabotage. Times are in ticks unless noted, distances in metres, speeds in m/s. */
export const MAYHEM = {
  minutes: 10,
  /** The computer drives for whoever is missing. */
  players: 4,
  slots: 3,
  /** Offers that each player has to themselves. */
  offers: 6,
  /** An order may take this much longer than in Express, and pays this share of what it would there. */
  patience: 1.6, pay: 0.6,
  /** Share of the fee lost to a crash, to sliding on something, and to running into a barricade and the like. Nothing left means no order. */
  knock: 0.12, slip: 0.08, smash: 0.2,
  /** Pay for each hit with a trap, more if it was the end of an order or of a vehicle, and ticks until the same victim is worth anything again. */
  sabotage: { hit: 1500, ruin: 4000, wreck: 6000, spare: 4 * TICK_RATE },
  /** Pedestrians hit before the police come. */
  strikes: 3,
  police: {
    each: 2, spawn: 85,
    /** Out of reach of every police car for this long, and they give up. */
    lose: 80, escape: 8 * TICK_RATE,
    /** Whoever is this close to a police car and no faster than `slow` for `hold` is arrested. On foot, speed does not help. */
    reach: 7.5, footReach: 3.6, slow: 3, hold: 1.5 * TICK_RATE,
    /** How long they stay at the scene. */
    leave: 6 * TICK_RATE,
    knockSpeed: 12,
  },
  foot: {
    walk: 7.15, run: 11, rush: 18, turn: 14, radius: 0.35,
    /** How close to the van one has to be to get in, and how slow it must be to get out. */
    enter: 2.4, leave: 8,
    /** Slowest hit that knocks someone down, and for how long. */
    hurt: 4, down: 2.2 * TICK_RATE,
  },
  /** An arrested player gets something to drop this often, and it lands this many seconds of driving ahead of the one they watch. */
  /** If nobody is left on the streets, the first to be arrested is let go after this. */
  mercy: 5 * TICK_RATE,
  supply: 8 * TICK_RATE, ahead: 1.3, leastAhead: 16, mostAhead: 55,
};
const POLICE_SPEC: CarSpec = { id: 'police', name: 'Police', topSpeed: 1, accel: 1.15, grip: 1.04, charge: 1, capacity: 0 };

/** What takes the place of an item where it was no trap: their vehicle was destroyed, or they were run into on foot. */
export const [WRECKED, KNOCKED] = [-1, -2];

/** What a player is besides their vehicle. Plain numbers for the most part, as they are sent like that. The place counts only out of a car. */
export interface Runner extends Body {
  slots: number[];
  /** Slot, hands and Enter key held in the last tick, as each press acts once. */
  keys: number;
  /** 1 while on foot. */
  out: number;
  /** Ticks left of lying on the ground, and of running on a super nitro. */
  down: number; rush: number;
  strikes: number;
  wanted: number;
  /** Ticks held by the police, which run on after the arrest, and ticks out of their sight. */
  caught: number; hidden: number;
  arrested: number;
  /** For whoever is arrested: the player they watch, and ticks until they get another item. */
  watch: number; supply: number;
  /** Tick from which hitting them with a trap pays again. */
  spared: number;
  /** What they drive or have left standing, as in vehicles.ts, its paint and what it can still take. */
  ride: number; paint: number; hull: number;
  /** The player they sit beside, or -1. They have no vehicle of their own then. */
  with: number;
  /** Ticks left in the river, and height there and climb rate. */
  wet: number; y: number; vy: number;
  /** Tick of the last damage, and who last did any, when. */
  hurt: number; foe: number; foeAt: number;
  /** Tick of the last punch, and of the last shot from a tank or a helicopter. */
  punch: number; fired: number;
  /** What they carry, and how far it leans to one side: 1 is too far. */
  hands: Order | null;
  lean: number; swing: number;
  /** Their secret objective in GOALS, whom it is about, how far they are, and those they have reached before. */
  goal: number; prey: number; done: number; won: number[];
  /** What rivals have put on their head, and the tick from which the house does if they lead. */
  pot: number; safe: number;
  /** Counted for the awards, in the order of TALLY. */
  tally: number[];
}
/** A police car, off the map while `target` is -1. */
export interface Police { target: number; car: ExpressCar }
export interface Mayhem {
  players: Runner[]; police: Police[]; pace: number;
  /** Vehicles without a driver and furniture on the ground, with the number of the next one. */
  parked: Parked[]; sinking: Parked[]; goods: Goods[]; made: number;
  event: CityEvent;
  /** Whether the last minute has begun. */
  finale: boolean;
  /** The next event as the audience chose it, a place in CITY_EVENTS, or -1. Only the host's copy knows. */
  ballot: number;
  /** Whether this copy of the game decides what happens, rather than guess it between news from the host. */
  live: boolean;
}

export type MayhemEvent = { car: number } & (
  /** Another pedestrian hit, the third of which brings the police. */
  | { type: 'strike'; count: number }
  | { type: 'escape' } | { type: 'arrest' }
  /** Let go in front of the hospital. */
  | { type: 'release' }
  /** Reached a secret objective. */
  | { type: 'goal'; goal: number; pay: number }
  | { type: 'leave' } | { type: 'enter' }
  /** Knocked down while on foot. */
  | { type: 'hurt' }
  /** The furniture on board is beyond saving. */
  | { type: 'ruined'; who: number }
  /** `car` is the player whose trap it was. */
  | { type: 'sabotage'; victim: number; item: number; value: number; ruin: boolean }
) | VehicleEvent | CargoEvent | CityNews | PunchEvent | ArsenalEvent | BountyEvent;

type MayhemWorld = ExpressWorld & { mayhem: Mayhem };

export function createMayhem(world: ExpressWorld, pace: number, city: City, taken: number[]): MayhemWorld {
  const { players, slots, police } = MAYHEM;
  world.mayhem = {
    pace, parked: [], sinking: [], goods: [], made: 0, event: { kind: -1, until: 0, calm: world.settings.weather, last: -1 }, finale: false, ballot: -1, live: true,
    players: world.cars.map((c, id) => ({
      x: c.x, z: c.z, heading: c.heading, vx: 0, vz: 0, impact: 0, slots: Array(slots).fill(-1), keys: 0, out: 0, down: 0, rush: 0,
      strikes: 0, wanted: 0, caught: 0, hidden: 0, arrested: 0, watch: -1, supply: MAYHEM.supply / 2, spared: 0,
      ride: id, paint: 0, hull: hullOf(id), with: -1, wet: 0, y: 0, vy: 0, hurt: -999, foe: -1, foeAt: -999, punch: -999, fired: -999, hands: null, lean: 0, swing: 0, ...nextGoal(world.cars.length, world.settings.seed, id, [], !!city.tram, world.drivers[id].kind === 'ai'), won: [], pot: 0, safe: 0, tally: Object.values(TALLY).map(() => 0),
    })),
    police: Array.from({ length: players * police.each }, () => ({ target: -1, car: { ...spawnState(0, 0, 0), y: 0, vy: 0, air: 0 } })),
  };
  parkSpares(world as MayhemWorld, city, taken);
  return world as MayhemWorld;
}

/** A street for each player, as far from the others' as the city allows. */
export function startStreets(city: City, players: number, seed: number) {
  const middle = (i: number) => city.at(i, city.part(i, 0.5), 0), ramps = new Set(city.ramps.map((r) => city.nearest(r.x, r.z).street));
  const free = city.streets.map((_, i) => i).filter((i) => city.part(i, 1) - city.part(i, 0) > 40 && !ramps.has(i) && !city.tram?.streets.has(i));
  const chosen = [free[Math.floor(hash(seed, 0, 93) * free.length)]];
  while (chosen.length < players) {
    const room = (i: number) => {
      const p = middle(i);
      return Math.min(...chosen.map((c) => { const q = middle(c); return Math.hypot(p.x - q.x, p.z - q.z); })) * (0.75 + 0.25 * hash(seed, i, 94));
    };
    chosen.push(free.reduce((a, b) => (room(b) > room(a) ? b : a)));
  }
  return chosen;
}

/** Pay player `by` for what happened to player `id`, by a trap of theirs or otherwise. */
export function sabotage(world: MayhemWorld, by: number, id: number, item: number, ruined = item !== WRECKED && item !== KNOCKED && world.couriers[id].order?.condition === 0) {
  const victim = world.mayhem.players[id], { hit, ruin, wreck, spare } = MAYHEM.sabotage, big = ruined || item === WRECKED;
  // Things knocked about by a police car are nobody's.
  if (!world.mayhem.live || by === id || !world.mayhem.players[by] || victim.arrested && !big || world.tick < victim.spared && !big) return;
  victim.spared = world.tick + spare;
  const value = item === WRECKED ? wreck : ruined ? ruin : hit;
  world.couriers[by].sabotage += value;
  world.mayhem.players[by].tally[TALLY.traps]++;
  advance(world, by, GOAL.trap, id);
  if (item === KNOCKED) advance(world, by, GOAL.disarm);
  else advance(world, by, GOAL.traps);
  if (ruined) advance(world, by, GOAL.ruin, id);
  world.events.push({ type: 'sabotage', car: by, victim: id, item, value, ruin: ruined });
}

export const policeCars = (m: Mayhem) => m.police.filter((p) => p.target >= 0).map((p) => p.car);
/** Whether a player is at the wheel of a car, van or bulldozer. */
export const inVan = (m: Mayhem | null, id: number) => !m || m.players[id].ride >= 0 && !m.players[id].out && !m.players[id].arrested && !inTram(m.players[id]);
/** Where a player is: in a car, in a tram or on foot. */
export const whereabouts = (world: Pick<ExpressWorld, 'cars' | 'mayhem'>, id: number): Body => {
  const p = world.mayhem?.players[id];
  return p && (p.out || p.ride < 0 || inTram(p)) ? p : world.cars[id];
};
/** The player on the screen of player `id`, which is someone else after an arrest and beside a driver. */
export const watched = (world: Pick<ExpressWorld, 'mayhem'>, id: number) => {
  const p = world.mayhem?.players[id];
  if (!p) return id;
  const seen = p.arrested && p.watch >= 0 ? p.watch : id, { with: driver } = world.mayhem!.players[seen];
  return driver >= 0 ? driver : seen;
};

/** Who can pick up an item, for stepItems. */
export function takers(world: ItemWorld, heights: number[]): Taker[] {
  return world.mayhem!.players.map((p, id) => {
    const at = whereabouts(world as ExpressWorld, id), empty = p.slots.indexOf(-1);
    return { x: at.x, z: at.z, height: at === p ? 0 : heights[id], free: empty >= 0 && !p.arrested && !p.down, take: (item) => { p.slots[empty] = item; } };
  });
}

/** The next player who is still in the game, from `from` on, or -1. */
function another(m: Mayhem, from: number, step = 1) {
  const n = m.players.length;
  for (let k = 1; k <= n; k++) {
    const id = (((from + step * k) % n) + n) % n;
    if (!m.players[id].arrested) return id;
  }
  return -1;
}

/** Everyone's keys for this tick: getting in and out, using items and walking. Returns what is left for the vans, undefined for one without a driver. */
export function actMayhem(world: MayhemWorld, inputs: (CarInput | undefined)[], city: City, people: P[]): (CarInput | undefined)[] {
  const { players } = world.mayhem;
  return players.map((p, id) => {
    const raw = world.over ? NO_INPUT : world.drivers[id].kind === 'ai' ? bot(world, id, city, people) : inputs[id] ?? NO_INPUT;
    const keys = (raw.slot || (raw.use ? 4 : 0)) | (raw.enter ? 8 : 0) | (raw.punch ? 64 : 0), pressed = (keys & 7) !== (p.keys & 7) ? keys & 7 : 0, enter = keys & 8 && !(p.keys & 8), swung = keys & 64 && !(p.keys & 64);
    // Steering switches to another player when there is no van to steer.
    const turn = Math.sign(raw.steer), turned = turn && !(p.keys & (turn > 0 ? 16 : 32)) ? turn : 0;
    if (raw.mark && raw.mark !== p.keys >> 7) stake(world, id, raw.mark - 1);
    p.keys = keys | (turn > 0 ? 16 : turn < 0 ? 32 : 0) | raw.mark << 7;
    if (swung) punch(world, id, city);
    // On foot, that key is for the hands, and in a tank for the gun.
    if (pressed === 4 && p.out) useHands(world, id, city);
    else if (pressed === 4 && isSecret(p.ride) && !p.arrested && p.with < 0) fire(world, id, city);
    else if (pressed) useSlot(world, id, pressed === 4 ? p.slots.findIndex((s) => s >= 0) : pressed - 1, city);
    if (p.arrested) {
      if (p.watch < 0 || world.mayhem.players[p.watch].arrested || turned) p.watch = another(world.mayhem, p.watch < 0 ? id : p.watch, turned || 1);
      if (--p.supply <= 0) resupply(world, id);
      return undefined;
    }
    if (p.with >= 0) {
      rideAlong(world, id);
      if (enter) hopOff(world, id, city);
      return undefined;
    }
    if (enter) p.out ? board(world, id, city) : inTram(p) ? leaveTram(world, id, city) : getOut(world, id, city);
    if (inTram(p)) return void driveTram(world, id, raw, city);
    if (!p.out) return raw;
    walk(world, id, raw, city);
    return undefined;
  });
}

/** Out on the passenger's side. */
function hopOff(world: MayhemWorld, id: number, city: City) {
  const p = world.mayhem.players[id];
  if (Math.hypot(p.vx, p.vz) > MAYHEM.foot.leave || world.cars[p.with].air) return;
  Object.assign(p, { with: -1, out: 1, down: 0, x: p.x - Math.cos(p.heading) * 1.6, z: p.z + Math.sin(p.heading) * 1.6, vx: 0, vz: 0 });
  confine(p, city);
  world.events.push({ type: 'leave', car: id });
}

function getOut(world: MayhemWorld, id: number, city: City) {
  const c = world.cars[id], p = world.mayhem.players[id];
  if (c.air || c.spin || world.couriers[id].handling || Math.hypot(c.vx, c.vz) > MAYHEM.foot.leave) return;
  // The driver sits on the left.
  Object.assign(p, { out: 1, down: 0, heading: c.heading, vx: 0, vz: 0, x: c.x + Math.cos(c.heading) * 1.6, z: c.z - Math.sin(c.heading) * 1.6 });
  confine(p, city);
  world.events.push({ type: 'leave', car: id });
  // At the customer's, the furniture comes along.
  const me = world.couriers[id];
  if (me.order && within(c, city.spots[me.order.to])) {
    Object.assign(p, { hands: me.order, lean: 0, swing: 0 });
    me.order = null;
    c.load = [];
  }
  handOver(world, id);
}

function resupply(world: MayhemWorld, id: number) {
  const p = world.mayhem.players[id], empty = p.slots.indexOf(-1);
  p.supply = MAYHEM.supply;
  if (empty < 0) return;
  const item = itemAt(id * 31 + world.settings.seed, world.tick, 'mayhem');
  p.slots[empty] = item === NITRO ? BARRICADE : item;
  world.events.push({ type: 'item', car: id, item: p.slots[empty] });
}

/** How far behind someone each thing is put down, if not the usual distance. */
const BEHIND: Record<string, number> = { roadworks: 17, crowd: 15, geyser: 7, crash: 19 };

function useSlot(world: MayhemWorld, id: number, slot: number, city: City) {
  const p = world.mayhem.players[id], c = whereabouts(world, id) as ExpressCar, item = p.slots[slot] ?? -1;
  if (item < 0 || p.down || !p.out && !p.arrested && c.spin) return;
  const field = cityField(city);
  let x: number, z: number, heading: number;
  if (p.arrested) {
    if (p.watch < 0) return;
    const prey = whereabouts(world, p.watch), v = Math.hypot(prey.vx, prey.vz), ahead = Math.max(MAYHEM.leastAhead, Math.min(MAYHEM.mostAhead, v * MAYHEM.ahead));
    heading = v > 3 ? Math.atan2(prey.vx, prey.vz) : prey.heading;
    x = prey.x + Math.sin(heading) * ahead;
    z = prey.z + Math.cos(heading) * ahead;
  } else {
    const at = c, back = inTram(p) ? TRAM_BEHIND : item === ROADWORKS ? BEHIND.roadworks : item === CROWD ? BEHIND.crowd : item === CRASH ? BEHIND.crash : p.out ? 2.2 : item === GEYSER ? BEHIND.geyser : ITEM.behind + (item === STONE ? 0.4 : 0);
    ({ heading } = at);
    x = at.x - Math.sin(heading) * back;
    z = at.z - Math.cos(heading) * back;
  }
  p.slots[slot] = -1;
  world.events.push({ type: 'use', car: id, item });
  if (item === NITRO) {
    if (p.out) p.rush = ITEM.nitro;
    else if (inTram(p)) world.trams[p.ride - RIDE.tram].v += 8;
    else c.turbo = ITEM.nitro;
    return;
  }
  if (item !== ROADWORKS && item !== CROWD && item !== CRASH) return void lay(world, item, id, x, z, heading, field);
  // These fill the road from side to side, clear of junctions unless that would bring them down on whoever uses them.
  const near = city.nearest(x, z), { length, trim, road, wall } = city.streets[near.street], me = whereabouts(world, id);
  let half = STREET_HALF;
  if (near.dist < wall) {
    const along = Math.max(trim[0] + 10, Math.min(length - trim[1] - 10, near.along)), clear = city.at(near.street, along, 0);
    const place = Math.hypot(clear.x - me.x, clear.z - me.z) > 13 ? along : near.along;
    ({ x, z } = city.at(near.street, place, 0));
    const street = city.heading(near.street, place);
    heading = Math.cos(street - heading) < 0 ? street + Math.PI : street;
    half = road;
  }
  if (item === ROADWORKS) layRoadworks(world, id, x, z, heading, half, field);
  // The SUV comes from behind whoever stages it, but towards the player it is meant for after an arrest.
  else if (item === CRASH) layCrash(world, id, x, z, heading + (p.arrested ? Math.PI : 0), half, field);
  else lay(world, CROWD, id, x, z, heading, field);
}
const STREET_HALF = 7;
/** Past the last car. */
const TRAM_BEHIND = 34;

/** Keep someone on foot out of walls. */
function confine(p: Runner, city: City) {
  const { heading } = p;
  cityField(city).confine(p as never, MAYHEM.foot.radius);
  p.heading = heading;
}

/** `by` is whoever did it. They are paid if something was dropped. */
export function knockDown(world: MayhemWorld, id: number, vx: number, vz: number, city: City, by = -1) {
  const p = world.mayhem.players[id];
  if (p.down) return;
  Object.assign(p, { down: MAYHEM.foot.down, vx, vz, rush: 0 });
  if (by >= 0) Object.assign(p, { foe: by, foeAt: world.tick });
  world.events.push({ type: 'hurt', car: id });
  if (!p.hands) return;
  putDown(world, id, city, true, by);
  if (by >= 0) sabotage(world, by, id, KNOCKED);
}

function walk(world: MayhemWorld, id: number, input: CarInput, city: City) {
  const p = world.mayhem.players[id], { foot } = MAYHEM, { things } = world.items, faced = p.heading;
  if (p.wet) return swim(world, id, city);
  if (p.rush) p.rush--;
  if (p.down) {
    p.down--;
    p.vx *= 0.97;
    p.vz *= 0.97;
  } else {
    const onGravel = things.some((t) => t.kind === GRAVEL && Math.hypot(t.x - p.x, t.z - p.z) < ITEM.radius[GRAVEL]);
    // Any direction as seen by the camera, and they turn to face it.
    const ahead = (input.throttle ? 1 : 0) - (input.brake ? 1 : 0), side = Math.sign(input.steer), going = ahead || side, way = input.look - Math.atan2(side, ahead);
    const pace = going ? (p.rush ? foot.rush : input.boost ? foot.run : foot.walk) * (onGravel ? 0.5 : 1) * (p.hands ? CARGO.pace : 1) : 0, k = Math.min(1, 12 * DT);
    if (going) p.heading += Math.max(-foot.turn * DT, Math.min(foot.turn * DT, angleDiff(way, p.heading)));
    p.vx += (Math.sin(way) * pace - p.vx) * k;
    p.vz += (Math.cos(way) * pace - p.vz) * k;
  }
  p.x += p.vx * DT;
  p.z += p.vz * DT;
  if (p.down && world.mayhem.live && rollIn(world, id, city)) return;
  confine(p, city);
  if (p.down) return;

  if (p.hands && world.tick % TICK_RATE === 0 && Math.hypot(p.vx, p.vz) > 2) advance(world, id, GOAL.carry);
  sway(world, id, angleDiff(p.heading, faced), city);
  const push = (c: Body, nx: number, nz: number, deep: number, by = -1) => {
    p.x += nx * deep;
    p.z += nz * deep;
    // Running into something is one thing, being run into another.
    if (c.vx * nx + c.vz * nz > foot.hurt) knockDown(world, id, c.vx * 0.8 + nx * 3, c.vz * 0.8 + nz * 3, city, by);
  };
  [...world.cars, ...policeCars(world.mayhem), ...world.traffic, ...world.mayhem.parked.map((v) => v.car)].forEach((c, i) => {
    if (Math.abs(c.x - p.x) > 4 || Math.abs(c.z - p.z) > 4 || 'y' in c && (c as ExpressCar).y - city.ground(c.x, c.z) > PEDESTRIANS.height) return;
    const hit = touch(c, p.x, p.z, foot.radius);
    if (hit) push(c, hit.nx, hit.nz, hit.deep, i !== id && i < world.cars.length && inVan(world.mayhem, i) ? i : -1);
  });
  for (const t of things) {
    if (t.kind !== SUV && t.kind !== WRECK && t.kind !== BURNT) continue;
    const c = wreckAt(t, world.tick), hit = touch(c, p.x, p.z, foot.radius);
    if (!hit) continue;
    push(c, hit.nx, hit.nz, hit.deep);
    if (p.down) world.events.push({ type: 'trap', car: id, item: t.kind, by: t.by });
  }
  if (city.tram && hitTrams(p, world.trams, city.tram) > foot.hurt) knockDown(world, id, p.vx, p.vz, city);
  for (const t of things) {
    const dx = p.x - t.x, dz = p.z - t.z, d = Math.hypot(dx, dz) || 1e-6;
    if (d > 4 || t.by === id && world.tick - t.born < ITEM.grace) continue;
    const trip = () => {
      world.events.push({ type: 'trap', car: id, item: t.kind, by: t.by });
      knockDown(world, id, p.vx * 1.2, p.vz * 1.2, city);
    };
    // The blast comes to them later in the tick.
    if (t.kind === BOMB) { if (t.hp > 0 && d < 0.8) blowUp(world, t, city); continue; }
    if (t.kind === BARRICADE) {
      const hit = t.hp > 0 && touchBoard(t, p, foot.radius, 0);
      if (hit) { p.x -= hit.nx * hit.deep; p.z -= hit.nz * hit.deep; }
    } else if (t.kind === BANANA && d < 0.7) {
      trip();
      t.until = world.tick;
    } else if (t.kind === OIL && d < ITEM.radius[OIL] && Math.hypot(p.vx, p.vz) > foot.walk + 1) trip();
    else if (t.kind === GEYSER && d < ITEM.radius[GEYSER]) {
      // Off the jet, or they would never get up.
      trip();
      if (p.down) Object.assign(p, { vx: (dx / d) * 7, vz: (dz / d) * 7 });
    }
    else if (t.kind === STONE || t.kind === DOZER) {
      const deep = foot.radius + (t.kind === STONE ? stoneRadius(true) : ITEM.radius[DOZER]) - d;
      if (deep > 0) push(t, dx / d, dz / d, deep, t.by === id ? -1 : t.by);
    } else if (t.kind === CONE && t.hp > 0 && d < 0.6) { p.x += (dx / d) * (0.6 - d); p.z += (dz / d) * (0.6 - d); }
  }
}

/** Once everybody has moved: people hit, the police, and arrests. Only the host's copy of the game decides these. */
export function stepMayhem(world: MayhemWorld, city: City) {
  const { players, police } = world.mayhem;
  hitCrowds(world, city);
  blasts(world, city);
  bump(world, city);
  stepCargo(world, city);
  heal(world);
  for (const e of [...world.events]) {
    if (e.type === 'smash') advance(world, e.car, GOAL.smash);
    if (e.type !== 'pedestrian' || players[e.car].out && !e.fist || players[e.car].arrested) continue;
    const p = players[e.car];
    p.tally[TALLY.pedestrians]++;
    advance(world, e.car, GOAL.pedestrians);
    if (p.wanted) continue;
    world.events.push({ type: 'strike', car: e.car, count: ++p.strikes });
    if (p.strikes >= MAYHEM.strikes) Object.assign(p, { wanted: 1, hidden: 0, caught: 0 });
  }
  if (world.mayhem.finale) for (const p of players) if (!p.arrested && !p.wanted) Object.assign(p, { wanted: 1, hidden: 0, caught: 0 });
  players.forEach((p, id) => {
    if (!p.wanted || p.arrested) return;
    if (world.tick % TICK_RATE === 0) p.tally[TALLY.hunted]++;
    for (let have = police.filter((c) => c.target === id).length; have < MAYHEM.police.each; have++) callPolice(world, id, have, city);
  });
  for (const c of police) if (c.target >= 0) chase(world, c, city);
  players.forEach((p, id) => {
    if (p.arrested) { p.caught++; return; }
    if (p.wanted) judge(world, id, city);
  });
}

/** The end of a tick: whoever got someone out of a cell gets out of theirs. */
export function settle(world: MayhemWorld, city: City) {
  const { players } = world.mayhem;
  for (const e of [...world.events]) if (e.type === 'sabotage' && players[e.car].arrested) release(world, e.car, city);
  const first = players.reduce((a, p, id) => (p.caught > players[a].caught ? id : a), 0);
  if (players.every((p) => p.arrested) && players[first].caught > MAYHEM.police.hold + MAYHEM.mercy) release(world, first, city);
  if (world.clock <= 1) survive(world);
}

/** Out of the arms of the law and into the street, without a car. */
function release(world: MayhemWorld, id: number, city: City) {
  Object.assign(world.mayhem.players[id], { ...city.hospital, vx: 0, vz: 0, arrested: 0, out: 1, with: -1, down: 0, wet: 0, strikes: 0, wanted: 0, caught: 0, hidden: 0, watch: -1 });
  world.events.push({ type: 'release', car: id });
  refreshOffers(world, id, city);
}

/** People on foot near an exploding propane bottle. */
function blasts(world: MayhemWorld, city: City) {
  for (const t of world.items.things) if (t.kind === BOMB && t.hp <= 0 && t.born === world.tick) world.mayhem.players.forEach((p, id) => {
    const dx = p.x - t.x, dz = p.z - t.z, d = Math.hypot(dx, dz) || 1;
    if (!p.out || p.down || d > BLAST.reach) return;
    world.events.push({ type: 'trap', car: id, item: BOMB, by: t.by });
    knockDown(world, id, (dx / d) * 11, (dz / d) * 11, city, t.by === id ? -1 : t.by);
  });
}

/** People of a sale who are run over. */
function hitCrowds(world: MayhemWorld, city: City) {
  for (const t of world.items.things) {
    if (t.kind !== CROWD || !t.hp) continue;
    world.cars.forEach((c, id) => {
      if (Math.hypot(c.vx, c.vz) < PEDESTRIANS.topple || Math.abs(c.x - t.x) > 14 || Math.abs(c.z - t.z) > 14 || c.y - city.ground(c.x, c.z) > PEDESTRIANS.height) return;
      for (let k = 0; k < ITEM.crowd.people; k++) {
        if (!(t.hp >> k & 1)) continue;
        const p = shopper(t, k, world.tick), hit = touch(c, p.x, p.z, PEDESTRIANS.radius);
        if (!hit || c.vx * hit.nx + c.vz * hit.nz < PEDESTRIANS.topple) continue;
        t.hp &= ~(1 << k);
        c.vx *= PEDESTRIANS.keep;
        c.vz *= PEDESTRIANS.keep;
        world.events.push({ type: 'pedestrian', car: id });
        sabotage(world, t.by, id, CROWD);
      }
    });
  }
}

/** Put a police car on a street some way off, the `n`th for this player, coming towards them. */
function callPolice(world: MayhemWorld, id: number, n: number, city: City) {
  const free = world.mayhem.police.find((c) => c.target < 0), prey = whereabouts(world, id);
  if (!free) return;
  let best = Infinity, street = 0, share = 0.5;
  city.streets.forEach((_, i) => [0.2, 0.5, 0.8].forEach((s) => {
    const p = city.at(i, city.part(i, s), 0), dx = p.x - prey.x, dz = p.z - prey.z, d = Math.hypot(dx, dz);
    // The first comes from behind, the second from the front.
    const facing = (dx * Math.sin(prey.heading) + dz * Math.cos(prey.heading)) / d, off = Math.abs(d - MAYHEM.police.spawn) + (n % 2 ? 1 - facing : 1 + facing) * 25 + hash(world.tick, i, 91) * 10;
    if (off < best) { best = off; street = i; share = s; }
  }));
  const { x, z } = city.at(street, city.part(street, share), 0);
  free.target = id;
  Object.assign(free.car, spawnState(x, z, Math.atan2(prey.x - x, prey.z - z)));
  putOnRoad(free.car, city);
}

function chase(world: MayhemWorld, unit: Police, city: City) {
  const { car, target } = unit, p = world.mayhem.players[target], prey = whereabouts(world, target);
  if (!p.wanted || p.caught > MAYHEM.police.hold + MAYHEM.police.leave) { unit.target = -1; return; }
  const dx = prey.x - car.x, dz = prey.z - car.z, d = Math.hypot(dx, dz), v = forwardSpeed(car), speed = Math.hypot(prey.vx, prey.vz);
  let input: CarInput;
  if (p.arrested || d < 9 && speed < MAYHEM.police.slow) input = { ...NO_INPUT, brake: v > 0.5 ? 1 : 0 };
  else if (d < 45) {
    // Aim at where they are about to be.
    const lead = Math.min(0.9, d / 40), error = angleDiff(Math.atan2(dx + prey.vx * lead, dz + prey.vz * lead), car.heading), limit = Math.abs(error) > 1 ? 9 : Math.max(speed + 13, 16);
    input = { ...NO_INPUT, steer: Math.max(-1, Math.min(1, -error * 2.6)), throttle: v < limit ? 1 : 0, brake: v > limit + 3 ? 0.7 : 0, boost: d > 15 && Math.abs(error) < 0.3 };
  } else {
    const near = city.nearest(prey.x, prey.z), to: Spot = { ...near, door: { x: near.x, z: near.z, heading: 0 } };
    input = { ...headFor(car, to, city, world.settings.weather, 0.95, false), boost: d > 60 };
  }
  car.stuckTicks = Math.abs(v) < 1.5 && !p.arrested && d > 9 ? car.stuckTicks + 1 : 0;
  if (car.stuckTicks > 80) {
    car.stuckTicks = 0;
    // Too far behind to matter: start again closer.
    if (d > MAYHEM.police.lose) { unit.target = -1; return; }
    input.reset = true;
  }
  moveVan(world, car, input, POLICE_SPEC, city);
  for (const t of world.traffic) {
    if (Math.abs(t.x - car.x) > 6 || Math.abs(t.z - car.z) > 6) continue;
    t.impact = 0;
    collideCars(car, t, 0.3, 1.6);
    if (t.impact > 1) t.loose = 100;
  }
  if (city.tram) hitTrams(car, world.trams, city.tram, car.air ? 0.3 : undefined);
  for (const other of world.mayhem.police) if (other !== unit && other.target >= 0) collideCars(car, other.car);
  world.cars.forEach((c, id) => {
    if (Math.abs(c.y - car.y) > 1.2) return;
    const before = c.impact;
    c.impact = 0;
    collideCars(car, c, 0.8, 0.9);
    if (c.impact > MAYHEM.police.knockSpeed) { knock(world, id, MAYHEM.knock); damage(world, id, VEHICLES.police, -1, city); }
    c.impact = Math.max(before, c.impact);
  });
}

/** Whether the police have got someone, or lost them. */
function judge(world: MayhemWorld, id: number, city: City) {
  const p = world.mayhem.players[id], at = whereabouts(world, id), { police } = MAYHEM;
  const near = Math.min(...world.mayhem.police.filter((c) => c.target >= 0).map(({ car }) => Math.hypot(car.x - at.x, car.z - at.z)));
  const held = p.wet || !p.out && world.cars[id].air && p.ride === RIDE.heli ? false : p.out ? near < police.footReach : near < police.reach && Math.hypot(at.vx, at.vz) < police.slow;
  p.caught = held ? p.caught + 1 : Math.max(0, p.caught - 1);
  p.hidden = near > police.lose && !world.mayhem.finale ? p.hidden + 1 : 0;
  if (p.hidden >= police.escape) {
    Object.assign(p, { wanted: 0, strikes: 0, hidden: 0, caught: 0 });
    advance(world, id, GOAL.escape);
    world.events.push({ type: 'escape', car: id });
  } else if (p.caught >= police.hold) {
    putDown(world, id, city);
    abandon(world, id);
    p.tally[TALLY.arrests]++;
    Object.assign(p, { x: at.x, z: at.z, arrested: 1, out: 0, with: -1, down: 0, rush: 0, watch: another(world.mayhem, id), slots: p.slots.map(() => -1), supply: MAYHEM.supply / 2 });
    world.events.push({ type: 'arrest', car: id });
  }
}

/** Everyone the traffic should stop for: people on foot and in a crowd. */
export function onTheRoad(world: MayhemWorld) {
  const crowd = world.items.things.filter((t) => t.kind === CROWD).flatMap((t) => Array.from({ length: ITEM.crowd.people }, (_, k) => k).filter((k) => t.hp >> k & 1).map((k) => shopper(t, k, world.tick)));
  return [...world.mayhem.players.filter((p) => p.out), ...policeCars(world.mayhem), ...world.mayhem.parked.map((v) => v.car), ...crowd];
}

/** What a guest assumes about police cars between news. */
export function coastPolice(m: Mayhem, city: City) {
  for (const { target, car } of m.police) if (target >= 0) {
    car.x += car.vx * DT;
    car.z += car.vz * DT;
    keepInside(car, city, CAR.halfWidth);
    car.y = car.air ? car.y : city.ground(car.x, car.z);
  }
}

/** How close to the limit the computer's players drive, for each of DIFFICULTIES. */
export const PACES = [0.58, 0.7, 0.82];
