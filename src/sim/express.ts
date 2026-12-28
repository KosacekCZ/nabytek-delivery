import { dropBottles, fly } from './arsenal.ts';
import { deliver } from './cargo.ts';
import { angleDiff, clamp, collideCars, forwardSpeed, NO_INPUT, spawnState, stepCar, type CarInput, type CarState } from './car.ts';
import { CATALOG } from './catalog.ts';
import { City, STREET, type Spot } from './city.ts';
import { CAR, CAR_SPECS, COUNTDOWN_TICKS, DT, TICK_RATE, type CarSpec } from './config.ts';
import { cityField } from './field.ts';
import { BANANA, BARRICADE, BURNT, createItems, DOZER, GRAVEL, OIL, STONE, stepItems, SUV, WRECK, type ItemEvent, type ItemState } from './items.ts';
import { hash, kindAt } from './delivery.ts';
import { bounce } from './bounce.ts';
import { isOn, stepCity, STRIKE } from './cityEvents.ts';
import { actMayhem, coastPolice, createMayhem, inVan, KNOCKED, MAYHEM, onTheRoad, sabotage, settle, startStreets, stepMayhem, whereabouts, type Mayhem, type MayhemEvent } from './mayhem.ts';
import { driveIn, goesOver } from './overboard.ts';
import { crossing, hitPedestrians, type PedestrianEvent, type Struck } from './pedestrians.ts';
import { createTraffic, junctionsInUse, keepInside, stepTraffic, type TrafficCar } from './traffic.ts';
import { claimed, createTrams, hitTrams, rollTrams, stepTrams, TRAM, type Tram } from './trams.ts';
import { damage, driven, inTram, isHeavy, rammed, RIDE, specOf, stepParked, trapDamage, tramDriver, VEHICLES, shares } from './vehicles.ts';
import { WEATHER, type Weather } from './weather.ts';
import type { Driver } from './world.ts';

/** Rules and balance of the Express mode. Times are in seconds, money in Kč. */
export const EXPRESS = {
  offers: 11,
  /** More offers for each further player. */
  offersEach: 3,
  /** Offers kept within `nearby` metres of a van that has nothing on board. */
  close: 3,
  nearby: 230,
  /** The people who order: every driver of game/people.ts but the one playing. */
  customers: 5,
  zone: 7.5,
  stopSpeed: 6,
  handling: 0.6,
  /** The clock in the mode where deliveries earn time. */
  startTime: 70,
  /** Seconds added on loading, by tier. */
  loadTime: [5, 8, 12],
  /** Allowance for an order: a fixed part plus its distance at this pace. */
  baseTime: 9,
  pace: 17,
  /** Every fee is raised by this, to earn about as much as in a race. */
  payout: 3,
  /** Every delivery costs at least this much before `payout`, as the start button says. */
  baseFee: 600,
  perMetre: 2.2,
  perPiece: 120,
  valueShare: 0.02,
  /** Loss of the fee for each hard knock, and the lowest it can go. */
  knock: 0.1,
  worst: 0.5,
  knockSpeed: 10,
  tips: { close: 20, drift: 14, air: 45, smash: 5 },
  comboTicks: 5 * TICK_RATE,
  maxCombo: 5,
  gravity: 24,
};
/** `left` is the least share of the order's time that must remain. `time` is added to the clock. */
export const RATINGS = [
  { name: 'Express!', left: 0.45, bonus: 1.5, time: 14 },
  { name: 'On time', left: 0.15, bonus: 1.2, time: 9 },
  { name: 'Just made it', left: 0, bonus: 1, time: 5 },
];
/** Fixed length in minutes, or 0 to earn time with deliveries. */
export const CLOCK_CHOICES = [0, 3, 5];
/** Distances that make an order short, medium or long. */
export const TIERS = [300, 560, Infinity];

/** `owner` is the only player who can take it, or -1. */
export interface Offer { owner: number; spot: number; to: number; load: number[]; distance: number; tier: number; fee: number; who: number; golden?: 1 }
export interface Order extends Offer { left: number; limit: number; condition: number }
export interface Delivery { who: number; load: number[]; fee: number; rating: number }

export type Stunt = 'close' | 'drift' | 'air' | 'smash';
/** `car` is the player it happened to; `who` is always a customer. */
export type ExpressEvent = { car: number } & (
  | { type: 'load'; order: Order; seconds: number }
  | { type: 'deliver'; delivery: Delivery; seconds: number }
  | { type: 'cancel'; who: number }
  | { type: 'tip'; stunt: Stunt; value: number; combo: number }
  /** `loss` is the share of the fee that it costs. */
  | { type: 'knock'; loss: number }
  | { type: 'land'; seconds: number }
  | { type: 'smash' }
  /** A tram rings at whoever is in its way. */
  | { type: 'bell' }
) | ItemEvent | PedestrianEvent | MayhemEvent;

export interface ExpressCar extends CarState {
  /** Height of the wheels, and climb rate. */
  y: number; vy: number;
  /** Ticks since leaving the ground, 0 while on it. */
  air: number;
}

/** One player's work. */
export interface Courier {
  order: Order | null;
  /** Ticks left of loading or unloading, with the van held still. */
  handling: number;
  deliveries: Delivery[];
  tips: number;
  /** Earned in Mayhem with traps that others ran into. */
  sabotage: number;
  /** Paid at the end of Mayhem for the secret objective. */
  bonus: number;
  /** Won with bounties in Mayhem, less what was put on others. */
  bounty: number;
  combo: number;
  comboEnds: number;
  /** Ticks of the current drift. */
  drift: number;
  lastHit: number;
  lastKnock: number;
}

/** Full state of a shift as plain data, like World. Players share the offers, the traffic and the clock. */
export interface ExpressWorld {
  tick: number;
  raceTick: number;
  settings: { map: string; clock: number; seed: number; weather: Weather };
  drivers: Driver[];
  /** `drivers`, `cars` and `couriers` hold one entry per player. */
  cars: ExpressCar[];
  couriers: Courier[];
  traffic: TrafficCar[];
  /** One of each of TRAM_KINDS, or none in a city without a line. */
  trams: Tram[];
  offers: Offer[];
  /** Ticks left on the clock. */
  clock: number;
  /** Tick each prop was last knocked over, and by what velocity. */
  smashed: Record<number, { tick: number; vx: number; vz: number }>;
  /** Pedestrians who were knocked over. Where the others are follows from the tick. */
  struck: Struck;
  issued: number;
  /** What the Mayhem mode adds, or null in Express. */
  mayhem: Mayhem | null;
  items: ItemState;
  over: boolean;
  events: ExpressEvent[];
}

type MayhemWorld = ExpressWorld & { mayhem: Mayhem };

export const SMASH_TICKS = 25 * TICK_RATE;

/** With `mayhemPace`, how close to the limit the computer's players drive, it is a game of Mayhem. */
export function createExpress(city: City, drivers: Driver[], clock: number, seed: number, weather: Weather = 'clear', mayhemPace?: number): ExpressWorld {
  const { start } = city, { lane } = city.streets[start], apart = mayhemPace === undefined ? null : startStreets(city, drivers.length, seed);
  const world: ExpressWorld = {
    tick: 0, raceTick: -COUNTDOWN_TICKS, settings: { map: city.map.id, clock, seed, weather }, drivers,
    // Side by side in pairs, all facing the same way. In Mayhem each has a street to themselves.
    cars: drivers.map((_, i) => {
      if (apart) {
        const street = apart[i], along = city.part(street, 0.5), p = city.at(street, along, -city.streets[street].lane);
        return { ...spawnState(p.x, p.z, city.heading(street, along)), y: city.ground(p.x, p.z), vy: 0, air: 0 };
      }
      const along = city.part(start, 0.45) - Math.floor(i / 2) * 9, p = city.at(start, along, i % 2 ? lane : -lane);
      return { ...spawnState(p.x, p.z, city.heading(start, along)), y: city.ground(p.x, p.z), vy: 0, air: 0 };
    }),
    couriers: drivers.map(() => ({ order: null, handling: 0, deliveries: [], tips: 0, sabotage: 0, bonus: 0, bounty: 0, combo: 0, comboEnds: 0, drift: 0, lastHit: -999, lastKnock: -999 })),
    traffic: createTraffic(city, seed, start), trams: createTrams(city),
    offers: [], clock: (clock ? clock * 60 : EXPRESS.startTime) * TICK_RATE,
    smashed: {}, struck: {}, issued: 0, mayhem: null, items: createItems(cityField(city)), over: false, events: [],
  };
  if (mayhemPace !== undefined) {
    world.traffic = world.traffic.filter((t) => world.cars.every((c) => Math.hypot(t.x - c.x, t.z - c.z) > 22));
    createMayhem(world, mayhemPace, city, apart!);
    drivers.forEach((_, id) => { for (let i = 0; i < MAYHEM.offers; i++) world.offers.push(newOffer(world, id, city, i < EXPRESS.close)); });
  } else while (world.offers.length < offerCount(drivers.length)) world.offers.push(newOffer(world, 0, city, world.offers.length < EXPRESS.close));
  return world;
}

export const offerCount = (players: number) => EXPRESS.offers + (players - 1) * EXPRESS.offersEach;

/** Deterministic: depends only on the seed, how many offers came before and where van `id` is. */
export function newOffer(world: ExpressWorld, id: number, city: City, close: boolean): Offer {
  const n = world.issued++, { seed } = world.settings, car = whereabouts(world, id), owner = world.mayhem ? id : -1, taken = new Set(world.offers.filter((o) => o.owner === owner).map((o) => o.spot));
  const reach = (s: Spot) => Math.hypot(s.x - car.x, s.z - car.z);
  const free = city.spots.map((_, i) => i).filter((i) => {
    const d = reach(city.spots[i]);
    return !taken.has(i) && d > 45 && (!close || d < EXPRESS.nearby);
  });
  const spot = free[Math.floor(hash(seed, n, 31) * free.length)] ?? 0, from = city.spots[spot];
  const aim = [220, 430, 720][Math.floor(hash(seed, n, 32) * 3)] * (0.85 + 0.3 * hash(seed, n, 33));
  let to = 0, miss = Infinity;
  city.spots.forEach((s, i) => {
    const d = city.between(from, s), off = Math.abs(d - aim) + hash(seed + n, i, 34) * 60;
    if (i !== spot && d > 130 && off < miss) { miss = off; to = i; }
  });
  const most = Math.max(1, CAR_SPECS[world.drivers[id].model].capacity - 2);
  const load = Array.from({ length: 1 + Math.floor(hash(seed, n, 35) * most) }, (_, i) => kindAt(seed + n, i));
  const distance = Math.round(city.between(from, city.spots[to])), value = load.reduce((sum, k) => sum + CATALOG[k].price, 0);
  const payout = EXPRESS.payout * (world.mayhem ? MAYHEM.pay : 1);
  return {
    owner, spot, to, load, distance, tier: TIERS.findIndex((t) => distance < t), who: Math.floor(hash(seed, n, 36) * EXPRESS.customers),
    fee: Math.round(((EXPRESS.baseFee + distance * EXPRESS.perMetre + load.length * EXPRESS.perPiece + value * EXPRESS.valueShare) * payout) / 10) * 10,
  };
}

/** The offers that a player can see and take. */
export const offersFor = (world: Pick<ExpressWorld, 'offers' | 'mayhem'>, id: number) => (world.mayhem ? world.offers.filter((o) => o.owner === id) : world.offers);

/** Move the offers farthest from everyone closer to van `id`, so there is always something to do. */
export function refreshOffers(world: ExpressWorld, id: number, city: City) {
  const at = whereabouts(world, id), dist = (o: Offer, car: { x: number; z: number }) => Math.hypot(city.spots[o.spot].x - car.x, city.spots[o.spot].z - car.z);
  const reach = (o: Offer) => Math.min(...world.cars.map((c) => dist(o, c)));
  if (world.mayhem) {
    const mine = world.offers.filter((o) => o.owner === id).sort((a, b) => dist(a, at) - dist(b, at));
    world.offers = [...world.offers.filter((o) => o.owner !== id), ...mine];
  } else world.offers.sort((a, b) => reach(a) - reach(b));
  const near = offersFor(world, id).filter((o) => dist(o, at) < EXPRESS.nearby).length;
  for (let i = near; i < EXPRESS.close; i++) {
    world.offers.pop();
    world.offers.push(newOffer(world, id, city, true));
  }
}

export const earned = (c: Courier) => c.tips + c.sabotage + c.bonus + c.bounty + c.deliveries.reduce((sum, d) => sum + d.fee, 0);

/** Player ids by earnings, most first. */
export const ranking = (w: ExpressWorld) => w.couriers.map((_, i) => i).sort((a, b) => earned(w.couriers[b]) - earned(w.couriers[a]));

/**
 * Advance one tick. The only thing that changes a shift. `inputs` holds one entry per player.
 * `moveTraffic` lets a client that knows only where the traffic is carry it forward.
 */
export function stepExpress(world: ExpressWorld, inputs: (CarInput | undefined)[], city: City, moveTraffic = stepTraffic) {
  world.tick++;
  world.raceTick++;
  world.events = [];
  const known = moveTraffic === stepTraffic;
  if (world.mayhem) {
    world.mayhem.live = known;
    if (world.raceTick > 0 && !world.over) stepCity(world as MayhemWorld, city);
  }
  // Traffic queues at whatever stands in the road, and at people crossing it.
  const blocks = world.items.things.filter((t) => t.kind === STONE || t.kind === DOZER || t.kind === GRAVEL || t.kind === SUV || t.kind === WRECK || t.kind === BURNT || t.kind === BARRICADE && t.hp > 0), mayhem = world as MayhemWorld;
  const walking = known ? crossing(city, world.settings.seed, world.struck, world.tick) : [];
  if (known && world.mayhem) walking.push(...onTheRoad(mayhem));
  const still = isOn(world.mayhem, STRIKE), held = driven(world.mayhem);
  const { trams } = world, line = city.tram, rung: number[] = [];
  moveTraffic(world.traffic, city, [...world.cars, ...blocks, ...walking], world.settings.seed, world.settings.weather, line && claimed(trams, line), still);
  if (line && known) {
    // Cars in their lanes are clear of the track, but not those that have been knocked out of them.
    rung.push(...stepTrams(trams, line, world.cars, [...blocks, ...world.traffic.filter((t) => t.loose), ...walking], junctionsInUse(world.traffic, city), world.tick,
      (tick) => crossing(city, world.settings.seed, world.struck, tick, line.streets), held, still));
    for (const t of world.traffic) if (hitTrams(t, trams, line) > 1) t.loose = 100;
  } else if (line) rollTrams(trams, line);
  if (world.raceTick <= 0) return;
  for (const car of rung) world.events.push({ car, type: 'bell' });

  if (world.mayhem) inputs = actMayhem(mayhem, inputs, city, walking);
  world.couriers.forEach((me, id) => {
    const car = world.cars[id], p = world.mayhem?.players[id];
    // Nothing to drive, or on rails
    if (p && (p.ride < 0 || inTram(p))) return;
    // Whoever has left the game rolls to a stop, and so does a van that was left.
    const stop = world.over || (world.mayhem ? !inputs[id] : world.drivers[id].kind === 'ai');
    if (me.handling > 0) hold(world, id, city);
    else if (p?.ride === RIDE.heli) {
      fly(car, stop ? NO_INPUT : inputs[id] ?? NO_INPUT, city);
      serve(world, id, city);
    }
    else drive(world, id, stop ? { ...NO_INPUT, brake: forwardSpeed(car) > 1 ? 0.6 : 0 } : inputs[id] ?? NO_INPUT, city);
  });
  hitVans(world, city);
  if (world.mayhem) dropBottles(world, city);
  if (world.mayhem) stepParked(mayhem, city);
  stepItems(world, inputs, cityField(city), known ? world.traffic : []);
  hitPedestrians(world, city, known ? world.traffic : [], world.items.things, world.mayhem?.players.flatMap((p, id) => (inTram(p) ? [{ c: { ...p, y: city.ground(p.x, p.z) } as unknown as ExpressCar, id }] : [])));
  if (world.over) return;
  if (world.mayhem) {
    if (known) stepMayhem(mayhem, city);
    else coastPolice(world.mayhem, city);
  }
  for (const e of [...world.events]) {
    if (e.type !== 'trap') continue;
    if (world.mayhem) {
      const driving = inVan(world.mayhem, e.car);
      if (driving) knock(world, e.car, e.item === BANANA || e.item === OIL ? MAYHEM.slip : MAYHEM.smash);
      sabotage(mayhem, e.by, e.car, e.item);
      if (driving) damage(mayhem, e.car, trapDamage(e.item), e.by, city);
    }
    else if (e.item === STONE || e.item === BARRICADE) knock(world, e.car);
  }

  world.couriers.forEach((me, id) => {
    if (me.combo && world.tick > me.comboEnds) me.combo = 0;
    if (me.order && me.handling === 0 && --me.order.left <= 0) {
      world.events.push({ car: id, type: 'cancel', who: me.order.who });
      dropOrder(world, id, city);
    } else if (me.order && me.order.condition <= 0) {
      world.events.push({ car: id, type: 'ruined', who: me.order.who });
      me.handling = 0;
      dropOrder(world, id, city);
    }
  });
  if (world.mayhem && known) settle(mayhem, city);
  if (--world.clock <= 0) world.over = true;
}

/** Players bumping into each other. */
function hitVans(world: ExpressWorld, city: City) {
  const { cars } = world;
  for (let i = 0; i < cars.length; i++) for (let j = i + 1; j < cars.length; j++) {
    const a = cars[i], b = cars[j], rides = world.mayhem?.players, speeds = [a, b].map((c) => Math.hypot(c.vx, c.vz));
    if (Math.abs(a.y - b.y) > 1.2) continue;
    const before = [a.impact, b.impact];
    a.impact = b.impact = 0;
    if (rides) collideCars(a, b, ...shares(rides[i].ride, rides[j].ride));
    else collideCars(a, b);
    const hit = a.impact;
    [a.impact, b.impact] = [Math.max(before[0], hit), Math.max(before[1], hit)];
    if (hit > EXPRESS.knockSpeed && !world.over) { knock(world, i); knock(world, j); }
    if (rides) rammed(world as MayhemWorld, i, j, hit, speeds[0], speeds[1], city);
  }
}

export function dropOrder(world: ExpressWorld, id: number, city: City) {
  Object.assign(world.couriers[id], { order: null, combo: 0 });
  world.cars[id].load = [];
  refreshOffers(world, id, city);
}

/** Standing at the kerb while furniture is carried in or out. */
function hold(world: ExpressWorld, id: number, city: City) {
  const car = world.cars[id], me = world.couriers[id];
  Object.assign(car, { vx: 0, vz: 0, slip: 0, drifting: false, boosting: false, impact: 0 });
  if (--me.handling > 0) return;
  const { order } = me;
  if (order && world.mayhem) {
    // From an e-scooter it goes straight in at the door.
    world.mayhem.players[id].hands = order;
    me.order = null;
    car.load = [];
    return deliver(world as MayhemWorld, id, city);
  }
  if (order) {
    const share = order.left / order.limit, rating = RATINGS.findIndex((r) => share >= r.left);
    const delivery = { who: order.who, load: order.load, rating, fee: Math.round((order.fee * order.condition * RATINGS[rating].bonus) / 10) * 10 };
    // Time gets scarcer the longer the shift lasts.
    const seconds = world.settings.clock ? 0 : Math.round(RATINGS[rating].time * WEATHER[world.settings.weather].patience * Math.max(0.5, 1 - me.deliveries.length * 0.025));
    me.deliveries.push(delivery);
    world.clock += seconds * TICK_RATE;
    world.events.push({ car: id, type: 'deliver', delivery, seconds });
    const { combo } = me;
    dropOrder(world, id, city);
    me.combo = combo;
    return;
  }
  const offer = world.offers[offerAt(world, id, city)];
  if (!offer) return;
  me.order = claimOffer(world, id, offer, city);
  car.load = [...offer.load];
  const seconds = world.settings.clock ? 0 : Math.round(EXPRESS.loadTime[offer.tier] * WEATHER[world.settings.weather].patience);
  world.clock += seconds * TICK_RATE;
  world.events.push({ car: id, type: 'load', order: { ...me.order }, seconds });
}

/** Take an offer off the list, and put another there. */
export function claimOffer(world: ExpressWorld, id: number, offer: Offer, city: City): Order {
  const limit = Math.round((EXPRESS.baseTime + offer.distance / EXPRESS.pace) * WEATHER[world.settings.weather].patience * (world.mayhem ? MAYHEM.patience : 1) * TICK_RATE);
  world.offers.splice(world.offers.indexOf(offer), 1);
  world.offers.push(newOffer(world, id, city, false));
  return { ...offer, left: limit, limit, condition: 1 };
}

export const within = (car: { x: number; z: number }, spot: Spot) => (car.x - spot.x) ** 2 + (car.z - spot.z) ** 2 < EXPRESS.zone ** 2;
const offerAt = (world: ExpressWorld, id: number, city: City) => world.offers.findIndex((o) => (o.owner < 0 || o.owner === id) && within(world.cars[id], city.spots[o.spot]));

/** Move a van by one tick, over ramps and round whatever stands still. Returns how hard it hit something, for how long it was in the air if it has just landed, and the way out if it `falls` into the river. */
export function moveVan(world: ExpressWorld, car: ExpressCar, input: CarInput, spec: CarSpec, city: City, falls = false): { hit: number; landed: number; over?: { nx: number; nz: number } } {
  const { x, z } = car;
  // No grip in the air: coast, with a little say in where the nose points.
  if (car.air) input = { ...NO_INPUT, use: input.use, throttle: 0.1, steer: input.steer * 0.3 };
  car.d = 0;
  stepCar(car, input, spec, city.map.grip, WEATHER[world.settings.weather], () => putOnRoad(car, city));
  const over = falls ? goesOver(car, city) : undefined;
  if (over) return { hit: 0, landed: 0, over };
  car.offroad = !car.air && city.blockAt(car.x, car.z)?.kind === 'park' && city.distance(car.x, car.z, true) > STREET.wall;
  let hit = keepInside(car, city, CAR.halfWidth);
  for (const o of city.obstacles) {
    const dx = o.x - car.x, dz = o.z - car.z, d = Math.hypot(dx, dz), r = o.r + CAR.halfWidth;
    if (d >= r || d < 1e-6) continue;
    car.x = o.x - (dx / d) * r;
    car.z = o.z - (dz / d) * r;
    hit = Math.max(hit, bounce(car, dx / d, dz / d));
  }

  const ground = city.ground(car.x, car.z);
  if (car.air || ground <= car.y + 0.6) return { hit, landed: rideGround(car, ground) };
  // The tall end of a ramp
  hit = Math.max(hit, Math.hypot(car.vx, car.vz));
  car.impact = Math.max(car.impact, hit);
  Object.assign(car, { x, z, vx: -car.vx * 0.3, vz: -car.vz * 0.3 });
  return { hit, landed: 0 };
}

function drive(world: ExpressWorld, id: number, input: CarInput, city: City) {
  const car = world.cars[id];
  const moved = moveVan(world, car, input, world.mayhem ? specOf(world, id) : CAR_SPECS[world.drivers[id].model], city, !!world.mayhem?.live), { landed } = moved;
  if (moved.over) return driveIn(world as MayhemWorld, id, city, moved.over);
  let { hit } = moved;
  if (landed > 0.3) world.events.push({ car: id, type: 'land', seconds: landed });
  if (landed > 0.45) tip(world, id, 'air', EXPRESS.tips.air * landed * 1.5, 0.15);

  if (car.y - city.height(car.x, car.z) < 1.2) hit = Math.max(hit, hitTraffic(world, id));
  // A van in the air slides off the roof rather than jump to the ground.
  if (city.tram && car.y - city.height(car.x, car.z) < TRAM.height) {
    const rail = hitTrams(car, world.trams, city.tram, car.air ? 0.3 : undefined);
    hit = Math.max(hit, rail);
    if (world.mayhem && rail > 4) {
      const by = tramDriver(world as MayhemWorld, car, city), { driven: hard, line } = VEHICLES.tram;
      damage(world as MayhemWorld, id, by >= 0 ? hard : line, by, city);
      if (by >= 0) sabotage(world as MayhemWorld, by, id, KNOCKED);
    }
  }
  if (world.over) return;
  const { from, each } = VEHICLES.crash;
  if (world.mayhem?.players[id].ride === RIDE.scooter) { if (hit > VEHICLES.tumble) damage(world as MayhemWorld, id, hit, -1, city); }
  else if (world.mayhem && hit > from) damage(world as MayhemWorld, id, (hit - from) * each, -1, city);
  if (hit > EXPRESS.knockSpeed) knock(world, id);
  smashProps(world, id, city);
  stunts(world, id);
  serve(world, id, city);
}

/** Start loading or unloading for whoever stops in the right place. */
function serve(world: ExpressWorld, id: number, city: City) {
  const car = world.cars[id], me = world.couriers[id];
  if (world.over || car.air || Math.abs(forwardSpeed(car)) > EXPRESS.stopSpeed || !inVan(world.mayhem, id)) return;
  // In Mayhem someone has to carry it to the door, unless they come by e-scooter.
  if (me.order ? (!world.mayhem || world.mayhem.players[id].ride === RIDE.scooter) && within(car, city.spots[me.order.to]) : offerAt(world, id, city) >= 0) me.handling = Math.round(EXPRESS.handling * TICK_RATE);
}

/** Returns the seconds spent in the air if this is where that ends, or 0. */
function rideGround(car: ExpressCar, ground: number) {
  const vy = car.vy - EXPRESS.gravity * DT, fall = car.y + vy * DT;
  if (car.air) {
    car.air++;
    car.y = Math.max(fall, ground);
    car.vy = vy;
    if (fall > ground) return 0;
    const seconds = car.air * DT;
    car.air = 0;
    car.vy = 0;
    return seconds;
  }
  if (fall > ground + 0.05) {
    car.air = 1;
    car.vy = vy;
    car.y = fall;
  } else {
    // Clipping a ramp from the side lifts the van in one tick, which must not count as climbing.
    const steepest = Math.hypot(car.vx, car.vz) * 0.2;
    car.vy = clamp((ground - car.y) / DT, -steepest, steepest);
    car.y = ground;
  }
  return 0;
}

function hitTraffic(world: ExpressWorld, id: number) {
  const car = world.cars[id], me = world.couriers[id];
  let worst = 0;
  const fx = Math.sin(car.heading), fz = Math.cos(car.heading), v = forwardSpeed(car);
  for (const t of world.traffic) {
    const dx = t.x - car.x, dz = t.z - car.z, along = dx * fx + dz * fz, across = Math.abs(dx * fz - dz * fx);
    const passed = t.ahead[id] && along <= 0;
    t.ahead[id] = along > 0;
    if (Math.abs(along) > 8 || across > 6) continue;
    t.impact = 0;
    const before = car.impact;
    car.impact = 0;
    // Vans shove cars aside without losing much of their own speed.
    if (world.mayhem && isHeavy(world.mayhem.players[id].ride)) collideCars(car, t, 0.05, 2.2);
    else collideCars(car, t, 0.5, 1.5, world.mayhem?.players[id].ride === RIDE.scooter);
    const hard = car.impact;
    car.impact = Math.max(before, hard);
    if (hard > 1) {
      if (!t.loose) t.spin = (dx * fz - dz * fx > 0 ? 1 : -1) * Math.min(4, hard * 0.13) * (along > 0 ? 1 : -1);
      t.loose = 100;
      me.lastHit = world.tick;
      worst = Math.max(worst, hard);
    } else if (passed && across < 3.5 && v > 20 && !t.loose && world.tick - me.lastHit > 30) tip(world, id, 'close', EXPRESS.tips.close, 0.08);
  }
  return worst;
}

export function knock(world: ExpressWorld, id: number, loss = world.mayhem ? MAYHEM.knock : EXPRESS.knock) {
  const me = world.couriers[id];
  // One crash can touch several things over a few ticks.
  if (world.tick - me.lastKnock < 40) return;
  me.lastKnock = world.tick;
  me.combo = 0;
  me.drift = 0;
  if (!me.order) return;
  me.order.condition = Math.max(world.mayhem ? 0 : EXPRESS.worst, Math.round((me.order.condition - loss) * 100) / 100);
  world.events.push({ car: id, type: 'knock', loss });
}

function smashProps(world: ExpressWorld, id: number, city: City) {
  const car = world.cars[id], me = world.couriers[id];
  if (car.air || Math.hypot(car.vx, car.vz) < 5) return;
  city.props.forEach((p, i) => {
    if (Math.abs(p.x - car.x) > 3 || Math.abs(p.z - car.z) > 3 || (p.x - car.x) ** 2 + (p.z - car.z) ** 2 > 4.4) return;
    const last = world.smashed[i];
    if (last && world.tick - last.tick < SMASH_TICKS) return;
    world.smashed[i] = { tick: world.tick, vx: car.vx, vz: car.vz };
    world.events.push({ car: id, type: 'smash' });
    if (me.order) me.tips += EXPRESS.tips.smash;
  });
}

function stunts(world: ExpressWorld, id: number) {
  const car = world.cars[id], me = world.couriers[id];
  if (car.drifting && Math.abs(car.slip) > 4) { me.drift++; return; }
  const seconds = Math.min(3, me.drift * DT);
  me.drift = 0;
  if (seconds > 0.6) tip(world, id, 'drift', EXPRESS.tips.drift * seconds, 0);
}

/** Style pays only with an order on board, and more for each trick in a row. Boost comes either way. */
function tip(world: ExpressWorld, id: number, stunt: Stunt, base: number, boost: number) {
  const car = world.cars[id], me = world.couriers[id];
  car.boost = Math.min(1, car.boost + boost);
  if (!me.order) return;
  me.combo = Math.min(EXPRESS.maxCombo, me.combo + 1);
  me.comboEnds = world.tick + EXPRESS.comboTicks;
  const value = Math.round(base * me.combo);
  me.tips += value;
  world.events.push({ car: id, type: 'tip', stunt, value, combo: me.combo });
}

export function putOnRoad(car: ExpressCar, city: City) {
  const { street, along } = city.nearest(car.x, car.z), { length, lane, trim } = city.streets[street];
  const place = clamp(along, trim[0] + 2, length - trim[1] - 2), heading = city.heading(street, place), ahead = Math.cos(heading - car.heading) >= 0;
  const p = city.at(street, place, ahead ? -lane : lane);
  Object.assign(car, { ...p, heading: ahead ? heading : heading + Math.PI, vx: 0, vz: 0, steer: 0, slip: 0, y: city.ground(p.x, p.z), vy: 0, air: 0, spin: 0, resetCooldown: 90 });
}

/** Where to go next: the customer, or the nearest offer. */
export function destination(world: ExpressWorld, city: City, id = 0): Spot {
  const { order } = world.couriers[id], car = whereabouts(world, id);
  if (order) return city.spots[order.to];
  const offers = offersFor(world, id);
  let best = Infinity, spot = city.spots[offers[0].spot];
  for (const o of offers) {
    const s = city.spots[o.spot], d = Math.hypot(s.x - car.x, s.z - car.z);
    if (d < best) { best = d; spot = s; }
  }
  return spot;
}

/** Autopilot for tests and development. `pace` 0..1 is how close it drives to the limit. */
export function driveCourier(world: ExpressWorld, city: City, pace = 0.8, id = 0): CarInput {
  const car = world.cars[id], input = headFor(car, destination(world, city, id), city, world.settings.weather, pace);
  car.stuckTicks = Math.abs(forwardSpeed(car)) < 1.5 && world.couriers[id].handling === 0 ? car.stuckTicks + 1 : 0;
  return { ...input, reset: car.stuckTicks > 100 };
}

/** Drive to a spot by road, and `stop` there. */
export function headFor(car: ExpressCar, spot: Spot, city: City, weather: Weather, pace: number, stop = true): CarInput {
  const { points, length } = city.route(car.x, car.z, spot), v = forwardSpeed(car), feel = WEATHER[weather];
  const straight = Math.hypot(spot.x - car.x, spot.z - car.z);
  const aim = length < 30 ? spot : City.along(points, 9 + Math.max(0, v) * 0.35);
  // Keep right, so as not to meet every car head on.
  const a = Math.atan2(aim.x - car.x, aim.z - car.z), side = length < 30 ? 0 : -2;
  const dx = aim.x + Math.cos(a) * side - car.x, dz = aim.z - Math.sin(a) * side - car.z;
  const error = angleDiff(Math.atan2(dx, dz), car.heading);
  let limit = 50 * pace;
  // Slow for the bends ahead, and for the stop.
  let p = points[0], q = City.along(points, 8);
  for (let left = 0; left < Math.min(90, length - 16); left += 8) {
    const r = City.along(points, left + 16), bend = Math.abs(angleDiff(Math.atan2(r.x - q.x, r.z - q.z), Math.atan2(q.x - p.x, q.z - p.z)));
    if (bend > 0.15) limit = Math.min(limit, Math.sqrt((pace * Math.min(50, 19 * Math.sqrt(feel.grip / bend))) ** 2 + 40 * feel.brake * pace * Math.max(0, left - 6)));
    p = q; q = r;
  }
  if (stop) limit = Math.min(limit, Math.sqrt(9 + 46 * feel.brake * pace * Math.max(0, Math.min(length, straight) - 4)));
  if (Math.abs(error) > 0.9) limit = Math.min(limit, 9);
  return { ...NO_INPUT, steer: clamp(-error * 2.6, -1, 1), throttle: v < limit ? 1 : 0, brake: v > limit + 1 ? clamp((v - limit) / 6, 0.2, 1) : 0 };
}
