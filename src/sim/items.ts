import { bounce } from './bounce.ts';
import type { CarInput, CarState } from './car.ts';
import { DT, HOP, TICK_RATE } from './config.ts';
import { hash, type PickupState } from './delivery.ts';
import type { Field } from './field.ts';
import type { Driver } from './world.ts';

/** What can be picked up. A car's `item` indexes this list; -1 is an empty hand. `weight` is how often it turns up. */
export const ITEMS = [
  { id: 'banana', name: 'Banana peel', weight: 10 },
  { id: 'oil', name: 'Engine oil', weight: 9 },
  { id: 'nitro', name: 'Super nitro', weight: 11 },
  { id: 'barricade', name: 'Barricade', weight: 8 },
  { id: 'stone', name: 'Dekorace', weight: 9 },
] as const;
export const [BANANA, OIL, NITRO, BARRICADE, STONE] = ITEMS.map((_, i) => i);

/** Balance. Times are in ticks, distances in metres, speeds in m/s. */
export const ITEM = {
  reach: 2.3,
  respawn: 10 * TICK_RATE,
  /** Distance behind the van at which things are put down. */
  behind: 4.6,
  /** Whoever puts something down cannot hit it for this long. */
  grace: 30,
  life: { [BANANA]: 60 * TICK_RATE, [OIL]: 45 * TICK_RATE, [BARRICADE]: 30 * TICK_RATE, [STONE]: 60 * TICK_RATE } as Record<number, number>,
  /** The oldest goes when there are more. */
  most: 24,
  nitro: 2.5 * TICK_RATE,
  spin: 54,
  slick: 75,
  radius: { [BANANA]: 0.4, [OIL]: 1.9, [STONE]: 0.5 } as Record<number, number>,
  barricade: { halfWidth: 2.2, halfDepth: 0.3, breakSpeed: 5, keep: 0.4, patience: 40, debris: 2.5 * TICK_RATE },
  /** Share of a hit that goes into the stone and into the van, and how bouncy it is. */
  stone: { given: 0.95, felt: 0.32, bounce: 0.3, gravity: 22 },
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
  /** Ticks of leaning on a barricade before it gives way; 0 once broken. */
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

interface ItemWorld { tick: number; drivers: Driver[]; cars: CarState[]; over: boolean; items: ItemState; events: unknown[] }
/** Cars of the traffic, which also slip and get hit. */
export interface Bystander { x: number; z: number; heading: number; vx: number; vz: number; loose: number; spin: number }

export const createItems = (field: Field): ItemState => ({ boxes: field.boxes.map(() => ({ gen: 0, readyAt: 0 })), things: [], laid: 0, broken: {} });

const TOTAL = ITEMS.reduce((sum, i) => sum + i.weight, 0);
/** Which item a box currently holds. */
export function itemAt(box: number, gen: number) {
  let r = hash(box, gen, 77) * TOTAL;
  for (let i = 0; i < ITEMS.length; i++) if ((r -= ITEMS[i].weight) < 0) return i;
  return 0;
}

export function isBroken(items: ItemState, fixture: number, tick: number) {
  const b = items.broken[fixture];
  return !!b && tick - b.tick < REPAIR_TICKS;
}

/** Wheels this far up pass over what lies on the road. */
const CLEARS = 0.9;

/**
 * One tick of picking up, using and running into things. Call it once the cars have moved.
 * Without `traffic`, other road users are left alone.
 */
export function stepItems(world: ItemWorld, inputs: (CarInput | undefined)[], field: Field, traffic: Bystander[] = []) {
  const { items, cars } = world, emit = (e: ItemEvent) => { world.events.push(e); };
  const heights = cars.map((c) => field.lift(c));

  cars.forEach((c, id) => {
    const press = !!inputs[id]?.use;
    if (press && !c.held && c.item >= 0 && !c.spin && !world.over) use(world, id, field, emit);
    c.held = press ? 1 : 0;
  });

  if (!world.over) field.boxes.forEach((b, i) => {
    const box = items.boxes[i];
    if (world.tick < box.readyAt) return;
    let taker = -1, best = ITEM.reach ** 2;
    cars.forEach((c, id) => {
      const q = (c.x - b.x) ** 2 + (c.z - b.z) ** 2;
      if (q < best && c.item < 0 && heights[id] < 2) { best = q; taker = id; }
    });
    if (taker < 0) return;
    cars[taker].item = itemAt(i, box.gen++);
    box.readyAt = world.tick + ITEM.respawn;
    emit({ type: 'item', car: taker, item: cars[taker].item });
  });

  items.things = items.things.filter((t) => world.tick < t.until);
  for (const t of items.things) {
    if (t.kind === STONE) moveStone(t, field);
    if (t.kind === BARRICADE && t.hp <= 0) continue;
    cars.forEach((c, id) => {
      if (id === t.by && world.tick - t.born < ITEM.grace) return;
      if ((c.x - t.x) ** 2 + (c.z - t.z) ** 2 > 36 || Math.abs(heights[id] - t.y) > CLEARS) return;
      meet(world, t, c, id, emit);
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
  const c = world.cars[id], { items } = world, kind = c.item;
  c.item = -1;
  emit({ type: 'use', car: id, item: kind });
  if (kind === NITRO) {
    c.turbo = ITEM.nitro;
    return;
  }
  const t: Thing = {
    id: items.laid++, kind, by: id, x: c.x - Math.sin(c.heading) * ITEM.behind, z: c.z - Math.cos(c.heading) * ITEM.behind, heading: c.heading,
    vx: 0, vz: 0, impact: 0, spin: 0, y: 0, vy: 0, tip: 0, roll: 0, lean: 0, at: c.index, born: world.tick, until: world.tick + ITEM.life[kind], hp: ITEM.barricade.patience,
  };
  field.confine(t, kind === BARRICADE ? 1.2 : ITEM.radius[kind]);
  t.vx = t.vz = 0;
  items.things.push(t);
  if (items.things.length > ITEM.most) items.things.shift();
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

function meet(world: ItemWorld, t: Thing, c: CarState, id: number, emit: (e: ItemEvent) => void) {
  const trap = () => emit({ type: 'trap', car: id, item: t.kind, by: t.by });
  if (t.kind === BARRICADE) {
    const hit = touchBoard(t, c);
    if (!hit) return;
    const vn = c.vx * hit.nx + c.vz * hit.nz;
    if (vn < ITEM.barricade.breakSpeed && --t.hp > 0) return void block(c, hit);
    breakBoard(world, t, c.vx, c.vz);
    const lost = Math.max(0, vn) * (1 - ITEM.barricade.keep);
    c.vx -= hit.nx * lost;
    c.vz -= hit.nz * lost;
    c.impact = Math.max(c.impact, vn * 0.6);
    return trap();
  }
  const hit = touch(c, t.x, t.z, ITEM.radius[t.kind]);
  if (!hit) return;
  if (t.kind === BANANA) {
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
    push(t, hit.nx, hit.nz, vn * ITEM.stone.given);
    c.vx -= hit.nx * vn * ITEM.stone.felt;
    c.vz -= hit.nz * vn * ITEM.stone.felt;
    c.impact = Math.max(c.impact, vn * 0.6);
    if (vn > 5) trap();
    if (vn > 2) t.by = id;
  }
}

function meetTraffic(world: ItemWorld, t: Thing, c: Bystander) {
  if (t.kind === BARRICADE || c.loose) return;
  const hit = touch(c, t.x, t.z, ITEM.radius[t.kind]);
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
function touchBoard(t: Thing, c: { x: number; z: number; heading: number }, r = 1.05, reach = 1.1): Hit | null {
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

function moveStone(t: Thing, field: Field) {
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
  field.confine(t, ITEM.radius[STONE]);
  t.heading = heading;
  if (t.y === 0 && t.vy === 0 && Math.hypot(t.vx, t.vz) < 0.05 && Math.abs(t.roll) < 0.05 && Math.abs(t.spin) < 0.05 && Math.abs(t.tip / QUARTER - Math.round(t.tip / QUARTER)) < 0.02) {
    t.vx = t.vz = t.vy = t.roll = t.spin = 0;
    t.tip = Math.round(t.tip / QUARTER) * QUARTER;
  }
}

/** What flying stones do to each other, to barricades and to street furniture. */
function stones({ items, tick }: ItemWorld, field: Field) {
  const world = { items, tick } as ItemWorld;
  items.things.forEach((t, i) => {
    if (t.kind !== STONE) return;
    for (const o of items.things.slice(i + 1)) {
      if (o.kind !== STONE) continue;
      const dx = o.x - t.x, dz = o.z - t.z, d = Math.hypot(dx, dz), deep = ITEM.radius[STONE] * 2 - d;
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
      const hit = touchBoard(b, t, ITEM.radius[STONE], 0);
      if (!hit) continue;
      if (speed > ITEM.breakSpeed) breakBoard(world, b, t.vx, t.vz);
      t.x -= hit.nx * hit.deep;
      t.z -= hit.nz * hit.deep;
      bounce(t, hit.nx, hit.nz);
    }
    field.fixtures.forEach((f, k) => {
      if (Math.abs(f.x - t.x) > 1 || Math.abs(f.z - t.z) > 1 || isBroken(items, k, tick)) return;
      const dx = f.x - t.x, dz = f.z - t.z, d = Math.hypot(dx, dz) || 1, deep = ITEM.radius[STONE] + (f.kind === 'lamp' ? ITEM.lamp : ITEM.hydrant).radius - d;
      if (deep <= 0) return;
      if (speed > ITEM.breakSpeed) items.broken[k] = { tick, vx: t.vx, vz: t.vz };
      t.x -= (dx / d) * deep;
      t.z -= (dz / d) * deep;
      bounce(t, dx / d, dz / d);
    });
  });
}
