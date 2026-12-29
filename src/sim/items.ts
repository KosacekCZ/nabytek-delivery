import { bounce } from './bounce.ts';
import { angleDiff, collideCars, type Body, type CarInput, type CarState } from './car.ts';
import { DT, HOP, TICK_RATE } from './config.ts';
import { hash, type PickupState } from './delivery.ts';
import type { Field } from './field.ts';
import { policeCars, takers, type Mayhem } from './mayhem.ts';
import { RIDE } from './vehicles.ts';
import type { Driver } from './world.ts';

/**
 * What can be picked up. A car's `item` indexes this list; -1 is an empty hand. `weight` is how often it turns up, `mayhem` the same in that mode, and `drift` in
 * Drift, which leaves out whatever blocks the track. */
export const ITEMS = [
  { id: 'banana', name: 'Banana peel', weight: 10, mayhem: 10, drift: 10 },
  { id: 'oil', name: 'Engine oil', weight: 9, mayhem: 9, drift: 9 },
  { id: 'nitro', name: 'Super nitro', weight: 11, mayhem: 8, drift: 11 },
  { id: 'barricade', name: 'Barricade', weight: 8, mayhem: 10, drift: 0 },
  { id: 'stone', name: 'Dekorace', weight: 9, mayhem: 10, drift: 0 },
  // The rare ones, which change a whole stretch of road
  { id: 'roadworks', name: 'Road under construction', weight: 0, mayhem: 4, drift: 0 },
  { id: 'crowd', name: 'Furniture sale', weight: 0, mayhem: 3, drift: 0 },
  { id: 'geyser', name: 'Burst water main', weight: 0, mayhem: 4, drift: 5 },
  { id: 'crash', name: 'Car crash', weight: 0, mayhem: 4, drift: 0 },
  { id: 'bomb', name: 'Propane bottle', weight: 0, mayhem: 5, drift: 6 },
] as const;
export const [BANANA, OIL, NITRO, BARRICADE, STONE, ROADWORKS, CROWD, GEYSER, CRASH, BOMB] = ITEMS.map((_, i) => i);
/** What a road under construction is made of, besides barricades. Only ever on the road, never in a slot. */
export const [GRAVEL, DOZER, CONE] = [20, 21, 22];
/** The black SUV of a car crash, and the cars it runs into. */
export const [SUV, WRECK] = [23, 24];
/** What is left of a vehicle that blew up. */
export const BURNT = 25;
/** A propane bottle: how far it reaches, and how fast it throws whatever stands there up and away. */
export const BLAST = { reach: 6, up: 8, away: 9, smoke: 1.2 * TICK_RATE };
export const isRare = (item: number) => item >= ROADWORKS;

/** Balance. Times are in ticks, distances in metres, speeds in m/s. */
export const ITEM = {
  reach: 2.3,
  respawn: 10 * TICK_RATE,
  /** Distance behind the van at which things are put down. */
  behind: 4.6,
  /** Whoever puts something down cannot hit it for this long. */
  grace: 30,
  life: {
    [BANANA]: 60 * TICK_RATE, [OIL]: 45 * TICK_RATE, [BARRICADE]: 30 * TICK_RATE, [STONE]: 60 * TICK_RATE,
    [CROWD]: 22 * TICK_RATE, [GEYSER]: 25 * TICK_RATE, [GRAVEL]: 35 * TICK_RATE, [DOZER]: 35 * TICK_RATE, [CONE]: 35 * TICK_RATE,
    [SUV]: 30 * TICK_RATE, [WRECK]: 30 * TICK_RATE,
    [BOMB]: 60 * TICK_RATE, [BURNT]: 20 * TICK_RATE,
  } as Record<number, number>,
  /** The oldest goes when there are more. */
  most: 24,
  mostInMayhem: 90,
  nitro: 2.5 * TICK_RATE,
  spin: 54,
  slick: 75,
  radius: { [BANANA]: 0.4, [OIL]: 1.9, [STONE]: 0.5, [GEYSER]: 1.5, [GRAVEL]: 2.7, [DOZER]: 1.75, [CONE]: 0.3, [CROWD]: 0.35, [SUV]: 1.2, [WRECK]: 1.2, [BOMB]: 0.35, [BURNT]: 1.2 } as Record<number, number>,
  barricade: { halfWidth: 2.2, halfDepth: 0.3, breakSpeed: 5, keep: 0.4, patience: 40, debris: 2.5 * TICK_RATE },
  /** Share of a hit that goes into the stone and into the van, and how bouncy it is. */
  stone: { given: 0.95, felt: 0.32, bounce: 0.3, gravity: 22 },
  /** In Mayhem a barricade leaves this share of the speed and breaks at once, and the stone is larger and heavier. */
  mayhem: { keep: 0.05, stoneScale: 1.5, stoneGiven: 0.8, stoneFelt: 0.62 },
  /** Share of the speed kept in each tick on gravel, down to a crawl. */
  gravel: { keep: 0.93, crawl: 5 },
  cone: { keep: 0.98 },
  /** How fast a burst main throws up whoever drives over it: 12.5 m/s is a bit over 3 m. */
  geyser: 12.5,
  /** The SUV comes at `speed` from `run` metres away, another car the other way, and everything has stopped `settle` ticks after the bang. */
  crash: { speed: 24, run: 34, oncoming: 13, settle: 78 },
  crowd: { people: 9, across: 5.2, along: 8 },
  lamp: { radius: 0.2, keep: 0.8 },
  hydrant: { radius: 0.35, keep: 0.92 },
  /** Slowest hit that breaks street furniture. Anything gentler is stopped by it. */
  breakSpeed: 6,
};
/** Broken lamps and hydrants are replaced after this long. */
export const REPAIR_TICKS = 60 * TICK_RATE;

/** Something lying on the road. Only numbers, so it is cheap to send. */
export interface Thing {
  id: number; kind: number;
  /** The car that put it down, or last hit it. */
  by: number;
  x: number; z: number; heading: number;
  vx: number; vz: number; impact: number;
  /** Turning on the spot, for a stone. */
  spin: number;
  /** Height above the ground and climb rate. */
  y: number; vy: number;
  /** How far it has tipped over towards the heading `lean`, and how fast it does. */
  tip: number; roll: number; lean: number;
  /** Where to start looking for it along a track. */
  at: number;
  born: number; until: number;
  /** Ticks of leaning on a barricade before it gives way; 0 once broken, as for a cone or a bottle. For a crowd, a bit for each person on their feet. */
  hp: number;
}

/** Everything about items and street furniture that changes, as plain data. */
export interface ItemState {
  /** One entry per field.boxes, like the furniture. */
  boxes: PickupState[];
  things: Thing[];
  laid: number;
  /** When each of field.fixtures was last broken, and by what velocity. */
  broken: Record<number, { tick: number; vx: number; vz: number }>;
}

export type ItemEvent =
  | { type: 'item'; car: number; item: number }
  | { type: 'use'; car: number; item: number }
  /** Slid on a banana or oil, or drove into something. `by` is whose it was. */
  | { type: 'trap'; car: number; item: number; by: number }
  | { type: 'lamp'; car: number }
  | { type: 'hydrant'; car: number };

/** `mayhem` is set in that mode, where slots, people on foot and police cars come in. See mayhem.ts. */
export interface ItemWorld { tick: number; drivers: Driver[]; cars: CarState[]; over: boolean; items: ItemState; events: unknown[]; mayhem?: Mayhem | null; settings?: { map: string; drift?: boolean } }
/** Cars of the traffic, which also slip and get hit. */
export interface Bystander { x: number; z: number; heading: number; vx: number; vz: number; loose: number; spin: number; impact?: number }

export const createItems = (field: Field): ItemState => ({ boxes: field.boxes.map(() => ({ gen: 0, readyAt: 0 })), things: [], laid: 0, broken: {} });

export type Odds = 'weight' | 'mayhem' | 'drift';
export const oddsIn = ({ mayhem, settings }: { mayhem?: unknown; settings?: { map: string; drift?: boolean } }): Odds => (mayhem ? 'mayhem' : settings?.drift ? 'drift' : 'weight');

/** Which item a box currently holds. */
export function itemAt(box: number, gen: number, odds: Odds = 'weight') {
  let r = hash(box, gen, 77) * ITEMS.reduce((sum, i) => sum + i[odds], 0);
  for (let i = 0; i < ITEMS.length; i++) if ((r -= ITEMS[i][odds]) < 0) return i;
  return 0;
}

export const stoneRadius = (mayhem: boolean) => ITEM.radius[STONE] * (mayhem ? ITEM.mayhem.stoneScale : 1);

export function isBroken(items: ItemState, fixture: number, tick: number) {
  const b = items.broken[fixture];
  return !!b && tick - b.tick < REPAIR_TICKS;
}

/** Someone who can pick things up. */
export interface Taker { x: number; z: number; height: number; free: boolean; take(item: number): void }

/** Wheels this far up pass over what lies on the road. */
const CLEARS = 0.9;

/**
 * One tick of picking up, using and running into things. Call it once the cars have moved.
 * Without `traffic`, other road users are left alone.
 */
export function stepItems(world: ItemWorld, inputs: (CarInput | undefined)[], field: Field, traffic: Bystander[] = []) {
  const { items, mayhem } = world, players = world.cars.length, cars = mayhem ? [...world.cars, ...policeCars(mayhem)] : world.cars;
  // Police cars run into things like everyone else, but nobody has to hear of it.
  const emit = (e: ItemEvent) => { if (e.car < players) world.events.push(e); };
  const heights = cars.map((c) => field.lift(c));

  if (!mayhem) cars.forEach((c, id) => {
    const press = !!inputs[id]?.use;
    if (press && !c.held && c.item >= 0 && !c.spin && !world.over) use(world, id, field, emit);
    c.held = press ? 1 : 0;
  });

  const hands: Taker[] = mayhem ? takers(world, heights) : cars.map((c, id) => ({ x: c.x, z: c.z, height: heights[id], free: c.item < 0, take: (item) => { c.item = item; } }));
  if (!world.over) field.boxes.forEach((b, i) => {
    const box = items.boxes[i];
    if (world.tick < box.readyAt) return;
    let taker = -1, best = ITEM.reach ** 2;
    hands.forEach((h, id) => {
      const q = (h.x - b.x) ** 2 + (h.z - b.z) ** 2;
      if (q < best && h.free && h.height < 2) { best = q; taker = id; }
    });
    if (taker < 0) return;
    const item = itemAt(i, box.gen++, oddsIn(world));
    hands[taker].take(item);
    box.readyAt = world.tick + ITEM.respawn;
    emit({ type: 'item', car: taker, item });
  });

  items.things = items.things.filter((t) => world.tick < t.until);
  for (const t of items.things) {
    if (t.kind === STONE) moveStone(t, field, stoneRadius(!!mayhem));
    // Whoever walks in a crowd is hit like any other pedestrian.
    if (t.kind === SUV || t.kind === WRECK || t.kind === BURNT) { meetWreck(world, t, cars, heights, traffic, emit); continue; }
    if (t.kind === CROWD || t.kind === BOMB && t.y > 0 || (t.kind === BARRICADE || t.kind === CONE || t.kind === BOMB) && t.hp <= 0) continue;
    cars.forEach((c, id) => {
      if (id === t.by && world.tick - t.born < ITEM.grace) return;
      if ((c.x - t.x) ** 2 + (c.z - t.z) ** 2 > 36 || Math.abs(heights[id] - t.y) > CLEARS) return;
      meet(world, t, c, id, emit, field);
    });
    for (const c of traffic) if ((c.x - t.x) ** 2 + (c.z - t.z) ** 2 < 16) meetTraffic(world, t, c);
  }
  stones(world, field);

  field.fixtures.forEach((f, i) => {
    cars.forEach((c, id) => {
      const dx = f.x - c.x, dz = f.z - c.z;
      if (Math.abs(dx) > 4 || Math.abs(dz) > 4 || isBroken(items, i, world.tick)) return;
      const lamp = f.kind === 'lamp', { radius, keep } = lamp ? ITEM.lamp : ITEM.hydrant;
      if (heights[id] > (lamp ? 5 : CLEARS)) return;
      const hit = touch(c, f.x, f.z, radius);
      if (!hit) return;
      if (Math.hypot(c.vx, c.vz) < ITEM.breakSpeed) return void block(c, hit);
      items.broken[i] = { tick: world.tick, vx: c.vx, vz: c.vz };
      c.vx *= keep;
      c.vz *= keep;
      c.impact = Math.max(c.impact, lamp ? 9 : 7);
      emit({ type: f.kind, car: id });
      if (!lamp) field.launch(c, HOP.launch);
    });
  });
}

function use(world: ItemWorld, id: number, field: Field, emit: (e: ItemEvent) => void) {
  const c = world.cars[id], kind = c.item;
  c.item = -1;
  emit({ type: 'use', car: id, item: kind });
  if (kind === NITRO) c.turbo = ITEM.nitro;
  else lay(world, kind, id, c.x - Math.sin(c.heading) * ITEM.behind, c.z - Math.cos(c.heading) * ITEM.behind, c.heading, field, c.index);
}

/** Put something on the road. `at` is where to start looking for it along a track. */
export function lay(world: ItemWorld, kind: number, by: number, x: number, z: number, heading: number, field: Field, at = 0) {
  const { items } = world, most = world.mayhem ? ITEM.mostInMayhem : ITEM.most;
  const t: Thing = {
    id: items.laid++, kind, by, x, z, heading,
    vx: 0, vz: 0, impact: 0, spin: 0, y: 0, vy: 0, tip: 0, roll: 0, lean: 0, at, born: world.tick, until: world.tick + ITEM.life[kind],
    hp: kind === CROWD ? 2 ** ITEM.crowd.people - 1 : ITEM.barricade.patience,
  };
  field.confine(t, kind === BARRICADE ? 1.2 : kind === STONE ? stoneRadius(!!world.mayhem) : ITEM.radius[kind]);
  // `confine` turns a car's nose along the wall, which is not meant for these.
  Object.assign(t, { vx: 0, vz: 0, heading });
  items.things.push(t);
  if (items.things.length > most) items.things.shift();
  return t;
}

/** Close a street: a digger on one side, a heap of gravel on the other, barricades at both ends and cones all round. */
export function layRoadworks(world: ItemWorld, by: number, x: number, z: number, heading: number, half: number, field: Field) {
  const fx = Math.sin(heading), fz = Math.cos(heading), side = world.items.laid % 2 ? 1 : -1;
  const put = (kind: number, along: number, left: number, turn = 0) => lay(world, kind, by, x + fx * along + fz * left * side, z + fz * along - fx * left * side, heading + turn, field);
  put(DOZER, 0, half * 0.5, 0.25);
  put(GRAVEL, 1, -half * 0.45);
  for (const end of [-9, 9]) for (const left of [-half * 0.52, half * 0.52]) put(BARRICADE, end, left);
  for (const along of [-6, 0, 6]) for (const left of [-half, half]) put(CONE, along, left);
  for (const along of [-5, 5]) put(CONE, along, 0);
}

/** Stage a crash: a black SUV comes down the street along `heading` and leaves itself and the cars it hits across the road. */
export function layCrash(world: ItemWorld, by: number, x: number, z: number, heading: number, half: number, field: Field) {
  const fx = Math.sin(heading), fz = Math.cos(heading), side = world.items.laid % 2 ? 1 : -1;
  // `at` is which of the cars it is, and `lean` the way the street goes.
  const put = (kind: number, along: number, left: number, turn: number, at = 0) => {
    lay(world, kind, by, x + fx * along + fz * left * side, z + fz * along - fx * left * side, heading + turn * side, field, at).lean = heading;
  };
  put(SUV, 0, 0, 1.15);
  put(WRECK, 1.6, half * 0.72, 1.9);
  put(WRECK, 0.8, -half * 0.72, -1.3, 1);
  // A wide avenue takes one more.
  if (half > 8) put(WRECK, 4.6, half * 0.2, 2.6, 2);
}
/** Ticks from staging a crash to the bang. */
export const BANG = Math.round((ITEM.crash.run / ITEM.crash.speed) * TICK_RATE);

/** Where a car of a crash is. It follows from the tick, so nothing about it has to be sent. */
export function wreckAt(t: Thing, tick: number): Body {
  if (t.kind === BURNT) return { x: t.x, z: t.z, heading: t.heading, vx: 0, vz: 0, impact: 0 };
  const { speed, oncoming, settle } = ITEM.crash, age = tick - t.born, left = 1 - Math.max(0, Math.min(1, (age - BANG) / settle)), k = left ** 3, fx = Math.sin(t.lean), fz = Math.cos(t.lean);
  // The first car was coming the other way, the others stood in the SUV's path.
  const before = t.kind === WRECK && t.at === 0 ? t.lean + Math.PI : t.lean, early = Math.max(0, BANG - age) * DT;
  // Each car has a way of its own of coming to rest: the SUV slides on, the others are flung round.
  const round = t.kind === SUV ? 0 : [2.6, -5.4, 3.4][t.at] * k, v = early ? t.kind === SUV ? speed : t.at === 0 ? -oncoming : 0 : 0;
  const along = (t.kind === SUV ? -4.5 : t.at === 0 ? -1.2 : -6) * k - early * v;
  return { x: t.x + fx * along, z: t.z + fz * along, heading: t.heading + angleDiff(before, t.heading) * k + (early ? 0 : round), vx: fx * v, vz: fz * v, impact: 0 };
}

/** Everyone who runs into a crashed car, or into the way of the SUV. */
function meetWreck(world: ItemWorld, t: Thing, cars: CarState[], heights: number[], traffic: Bystander[], emit: (e: ItemEvent) => void) {
  const at = wreckAt(t, world.tick), near = (c: { x: number; z: number }) => (c.x - at.x) ** 2 + (c.z - at.z) ** 2 < 36;
  cars.forEach((c, id) => {
    if (!near(c) || heights[id] > 1.5) return;
    const before = c.impact, body = { ...at };
    c.impact = 0;
    collideCars(c, body, 1.5, 0);
    if (c.impact > 5 && t.kind !== BURNT) emit({ type: 'trap', car: id, item: t.kind, by: t.by });
    c.impact = Math.max(before, c.impact);
  });
  for (const c of traffic) {
    if (!near(c)) continue;
    c.impact = 0;
    collideCars({ ...at }, c as Body, 0, 1.4);
    if (c.impact <= 1) continue;
    if (!c.loose) c.spin = (t.id % 2 ? 1 : -1) * Math.min(4, c.impact * 0.13);
    c.loose = 100;
  }
}

/** Where person `k` of a crowd is, relative to nothing but the tick: they wander about in front of the bargains. */
export function shopper(t: Thing, k: number, tick: number) {
  const { across, along } = ITEM.crowd, s = (tick - t.born) / TICK_RATE, a = k * 2.4 + t.id, fx = Math.sin(t.heading), fz = Math.cos(t.heading);
  const u = along * Math.sin(a * 1.7 + s * (0.07 + (k % 4) * 0.012)), v = across * Math.sin(a + s * (0.13 + (k % 3) * 0.02));
  return { x: t.x + fx * u + fz * v, z: t.z + fz * u - fx * v };
}

interface Hit { nx: number; nz: number; deep: number }

/** Whether a round thing touches a car, which is a capsule. The normal points from the car to the thing. */
export function touch(c: { x: number; z: number; heading: number }, x: number, z: number, r: number): Hit | null {
  const fx = Math.sin(c.heading), fz = Math.cos(c.heading), dx = x - c.x, dz = z - c.z;
  const along = Math.max(-1.1, Math.min(1.1, dx * fx + dz * fz)), ex = dx - fx * along, ez = dz - fz * along, d = Math.hypot(ex, ez), deep = r + 1.05 - d;
  if (deep <= 0) return null;
  return d < 1e-6 ? { nx: fx, nz: fz, deep } : { nx: ex / d, nz: ez / d, deep };
}

/** Stop a car at something solid, with a little give. */
function block(c: CarState, { nx, nz, deep }: Hit) {
  c.x -= nx * deep;
  c.z -= nz * deep;
  const vn = c.vx * nx + c.vz * nz;
  if (vn <= 0) return;
  c.vx -= nx * vn * 1.1;
  c.vz -= nz * vn * 1.1;
  c.impact = Math.max(c.impact, vn);
}

function meet(world: ItemWorld, t: Thing, c: CarState, id: number, emit: (e: ItemEvent) => void, field: Field) {
  const trap = () => emit({ type: 'trap', car: id, item: t.kind, by: t.by });
  const plough = world.mayhem?.players[id]?.ride === RIDE.dozer;
  if (t.kind === BARRICADE) {
    const hit = touchBoard(t, c);
    if (!hit) return;
    const vn = c.vx * hit.nx + c.vz * hit.nz;
    if (world.mayhem) {
      breakBoard(world, t, c.vx, c.vz);
      if (plough) return;
      c.vx *= ITEM.mayhem.keep;
      c.vz *= ITEM.mayhem.keep;
      c.turbo = 0;
      c.impact = Math.max(c.impact, vn * 0.8);
      return trap();
    }
    if (vn < ITEM.barricade.breakSpeed && --t.hp > 0) return void block(c, hit);
    breakBoard(world, t, c.vx, c.vz);
    const lost = Math.max(0, vn) * (1 - ITEM.barricade.keep);
    c.vx -= hit.nx * lost;
    c.vz -= hit.nz * lost;
    c.impact = Math.max(c.impact, vn * 0.6);
    return trap();
  }
  const hit = touch(c, t.x, t.z, t.kind === STONE ? stoneRadius(!!world.mayhem) : ITEM.radius[t.kind]);
  if (!hit) return;
  if (t.kind === BOMB) return explode(world, t, field, emit);
  if (t.kind === DOZER) {
    const vn = c.vx * hit.nx + c.vz * hit.nz;
    block(c, hit);
    if (vn > 6) trap();
  } else if (t.kind === GRAVEL) {
    const speed = Math.hypot(c.vx, c.vz), { keep, crawl } = ITEM.gravel;
    if (speed <= crawl || plough) return;
    if (speed > 14) { c.impact = Math.max(c.impact, 8); trap(); }
    const share = Math.max(crawl / speed, keep);
    c.vx *= share;
    c.vz *= share;
  } else if (t.kind === CONE) {
    breakBoard(world, t, c.vx, c.vz);
    c.vx *= ITEM.cone.keep;
    c.vz *= ITEM.cone.keep;
    c.impact = Math.max(c.impact, 3.5);
  } else if (t.kind === GEYSER) {
    field.launch(c, ITEM.geyser);
    // Whoever stands still on it is pushed off.
    if (Math.hypot(c.vx, c.vz) < 5) { c.vx -= hit.nx * 5; c.vz -= hit.nz * 5; }
    c.impact = Math.max(c.impact, 7);
    trap();
  } else if (t.kind === BANANA) {
    if (c.spin) return;
    c.spin = ITEM.spin;
    t.until = world.tick;
    trap();
  } else if (t.kind === OIL) {
    if (!c.oil) trap();
    c.oil = ITEM.slick;
  } else {
    const vn = (c.vx - t.vx) * hit.nx + (c.vz - t.vz) * hit.nz;
    t.x += hit.nx * hit.deep;
    t.z += hit.nz * hit.deep;
    if (vn <= 0) return;
    const [given, felt] = world.mayhem ? [ITEM.mayhem.stoneGiven, ITEM.mayhem.stoneFelt] : [ITEM.stone.given, ITEM.stone.felt];
    push(t, hit.nx, hit.nz, vn * given);
    c.vx -= hit.nx * vn * felt;
    c.vz -= hit.nz * vn * felt;
    c.impact = Math.max(c.impact, vn * 0.6);
    if (vn > 5) trap();
    if (vn > 2) t.by = id;
  }
}

/** Set off a propane bottle, and any others close by. */
export function explode(world: ItemWorld, t: Thing, field: Field, emit: (e: ItemEvent) => void) {
  Object.assign(t, { hp: 0, born: world.tick, until: world.tick + BLAST.smoke });
  const cars = world.mayhem ? [...world.cars, ...policeCars(world.mayhem)] : world.cars;
  cars.forEach((c, id) => {
    const dx = c.x - t.x, dz = c.z - t.z, d = Math.hypot(dx, dz) || 1;
    if (d > BLAST.reach || field.lift(c) > 3) return;
    const force = 1 - (d / BLAST.reach) * 0.6;
    field.launch(c, BLAST.up * force);
    c.vx = c.vx * 0.5 + (dx / d) * BLAST.away * force;
    c.vz = c.vz * 0.5 + (dz / d) * BLAST.away * force;
    c.impact = Math.max(c.impact, 24);
    emit({ type: 'trap', car: id, item: BOMB, by: t.by });
  });
  for (const o of world.items.things) if (o.kind === BOMB && o.hp > 0 && Math.hypot(o.x - t.x, o.z - t.z) < BLAST.reach) explode(world, o, field, emit);
}

function meetTraffic(world: ItemWorld, t: Thing, c: Bystander) {
  if (t.kind === BARRICADE || c.loose || t.kind >= CROWD) return;
  const hit = touch(c, t.x, t.z, t.kind === STONE ? stoneRadius(!!world.mayhem) : ITEM.radius[t.kind]);
  if (!hit) return;
  if (t.kind === STONE) {
    const vn = (t.vx - c.vx) * -hit.nx + (t.vz - c.vz) * -hit.nz;
    t.x += hit.nx * hit.deep;
    t.z += hit.nz * hit.deep;
    if (vn <= 0) return;
    push(t, hit.nx, hit.nz, vn);
    if (vn < 6) return;
    c.vx -= hit.nx * vn * 0.3;
    c.vz -= hit.nz * vn * 0.3;
  } else if (Math.hypot(c.vx, c.vz) < 3) return;
  c.loose = 100;
  c.spin = (t.id % 2 ? 1 : -1) * (t.kind === STONE ? 2 : 5);
  if (t.kind === BANANA) t.until = world.tick;
}

/** Contact of a car, or of a stone, with the long side of a barricade. The normal points into the barricade. */
export function touchBoard(t: Thing, c: { x: number; z: number; heading: number }, r = 1.05, reach = 1.1): Hit | null {
  const { halfWidth, halfDepth } = ITEM.barricade, fx = Math.sin(t.heading), fz = Math.cos(t.heading);
  let best: Hit | null = null;
  for (const o of [-reach, reach]) {
    const dx = c.x + Math.sin(c.heading) * o - t.x, dz = c.z + Math.cos(c.heading) * o - t.z, u = dx * fz - dz * fx, v = dx * fx + dz * fz;
    const eu = u - Math.max(-halfWidth, Math.min(halfWidth, u)), ev = v - Math.max(-halfDepth, Math.min(halfDepth, v)), d = Math.hypot(eu, ev), deep = r - d;
    if (deep <= 0 || (best && best.deep >= deep)) continue;
    // Right in the middle of it: push back along the shorter way out.
    const [nu, nv] = d < 1e-6 ? [0, v > 0 ? -1 : 1] : [-eu / d, -ev / d];
    best = { nx: nu * fz + nv * fx, nz: -nu * fx + nv * fz, deep };
  }
  return best;
}

function breakBoard(world: ItemWorld, t: Thing, vx: number, vz: number) {
  Object.assign(t, { hp: 0, vx, vz, until: world.tick + ITEM.barricade.debris });
}

/** Knock a stone in a direction: it slides, topples and hops. */
function push(t: Thing, nx: number, nz: number, dv: number) {
  t.vx += nx * dv * (1 + ITEM.stone.bounce);
  t.vz += nz * dv * (1 + ITEM.stone.bounce);
  if (dv < 2) return;
  const towards = Math.atan2(nx, nz), standing = Math.abs(Math.sin(t.tip)) < 0.2;
  // A stone that already lies there keeps its axis and only rolls the other way.
  if (standing) t.lean = towards;
  t.roll += Math.min(9, dv * 0.55) * (Math.cos(towards - t.lean) < 0 ? -1 : 1);
  t.spin += Math.sin(t.id * 2.4 + t.x) * Math.min(5, dv * 0.25);
  if (t.y < 0.3) t.vy = Math.max(t.vy, Math.min(6.5, dv * 0.22));
}

const QUARTER = Math.PI / 2;

function moveStone(t: Thing, field: Field, radius: number) {
  const speed = Math.hypot(t.vx, t.vz);
  if (!speed && !t.roll && !t.vy && !t.y && !t.spin) return;
  t.impact = 0;
  t.vy -= ITEM.stone.gravity * DT;
  t.y += t.vy * DT;
  if (t.y <= 0) {
    t.y = 0;
    t.vy = t.vy < -2.5 ? -t.vy * 0.35 : 0;
    // Upright it scrapes along, on its side it rolls.
    const lying = Math.abs(Math.sin(t.tip)), keep = speed > 0 ? Math.max(0, speed - (13 - lying * 7) * DT) / speed : 0;
    t.vx *= keep;
    t.vz *= keep;
    t.spin *= 0.95;
    const along = t.vx * Math.sin(t.lean) + t.vz * Math.cos(t.lean);
    if (Math.abs(along) > 2 && lying > 0.3) t.roll += (along / 0.62 - t.roll) * 0.12;
    else {
      // Rock back to the nearest side.
      const rest = Math.round(t.tip / QUARTER) * QUARTER;
      t.roll += ((rest - t.tip) * 70 - t.roll * 9) * DT;
    }
  }
  t.x += t.vx * DT;
  t.z += t.vz * DT;
  t.heading += t.spin * DT;
  t.tip += t.roll * DT;
  // `bounce` turns a car's nose along the wall; a stone has none.
  const { heading } = t;
  field.confine(t, radius);
  t.heading = heading;
  if (t.y === 0 && t.vy === 0 && Math.hypot(t.vx, t.vz) < 0.05 && Math.abs(t.roll) < 0.05 && Math.abs(t.spin) < 0.05 && Math.abs(t.tip / QUARTER - Math.round(t.tip / QUARTER)) < 0.02) {
    t.vx = t.vz = t.vy = t.roll = t.spin = 0;
    t.tip = Math.round(t.tip / QUARTER) * QUARTER;
  }
}

/** What flying stones do to each other, to barricades and to street furniture. */
function stones(world: ItemWorld, field: Field) {
  const { items, tick } = world, radius = stoneRadius(!!world.mayhem);
  items.things.forEach((t, i) => {
    if (t.kind !== STONE) return;
    for (const o of items.things.slice(i + 1)) {
      if (o.kind !== STONE) continue;
      const dx = o.x - t.x, dz = o.z - t.z, d = Math.hypot(dx, dz), deep = radius * 2 - d;
      if (deep <= 0 || d < 1e-6) continue;
      const nx = dx / d, nz = dz / d, vn = (t.vx - o.vx) * nx + (t.vz - o.vz) * nz;
      t.x -= nx * deep / 2; t.z -= nz * deep / 2;
      o.x += nx * deep / 2; o.z += nz * deep / 2;
      if (vn <= 0) continue;
      push(o, nx, nz, vn * 0.5);
      push(t, -nx, -nz, vn * 0.5);
    }
    const speed = Math.hypot(t.vx, t.vz);
    if (speed < 0.5) return;
    for (const b of items.things) {
      if (b.kind !== BARRICADE || b.hp <= 0) continue;
      const hit = touchBoard(b, t, radius, 0);
      if (!hit) continue;
      if (speed > ITEM.breakSpeed) breakBoard(world, b, t.vx, t.vz);
      t.x -= hit.nx * hit.deep;
      t.z -= hit.nz * hit.deep;
      bounce(t, hit.nx, hit.nz);
    }
    field.fixtures.forEach((f, k) => {
      if (Math.abs(f.x - t.x) > 1 || Math.abs(f.z - t.z) > 1 || isBroken(items, k, tick)) return;
      const dx = f.x - t.x, dz = f.z - t.z, d = Math.hypot(dx, dz) || 1, deep = radius + (f.kind === 'lamp' ? ITEM.lamp : ITEM.hydrant).radius - d;
      if (deep <= 0) return;
      if (speed > ITEM.breakSpeed) items.broken[k] = { tick, vx: t.vx, vz: t.vz };
      t.x -= (dx / d) * deep;
      t.z -= (dz / d) * deep;
      bounce(t, dx / d, dz / d);
    });
  });
}
