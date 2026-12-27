import { CATALOG } from './catalog.ts';
import { CAR_SPECS, CHECKPOINTS, PICKUP } from './config.ts';
import type { Track } from './track.ts';
import type { World } from './world.ts';

/** A fixed place on the road where furniture appears. */
export interface Slot { s: number; d: number }

/** One entry for each place on the road; `gen` counts how often it has been emptied. */
export interface PickupState { gen: number; readyAt: number }

/** `load` holds CATALOG indexes and may be empty; `value` is in Kč; `raceTick` counts from the green light. */
export interface Sale { car: number; value: number; load: number[]; raceTick: number }

export type DeliveryEvent =
  | { type: 'pickup'; car: number; kind: number }
  | { type: 'sale'; car: number; checkpoint: number; value: number; load: number[] }
  | { type: 'late'; car: number; checkpoint: number; winner: number };

/** Repeatable pseudo-random number in 0..1 from integers. */
export function hash(a: number, b: number, c = 0) {
  let h = (Math.imul(a + 1, 374761393) + Math.imul(b + 1, 668265263) + Math.imul(c + 1, 2147483647)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export function buildSlots(track: Track): Slot[] {
  const lanes = [-4.4, -1.5, 1.5, 4.4], slots: Slot[] = [], leg = track.length / CHECKPOINTS;
  for (let s = 70, row = 0; s < track.length - 40; s += PICKUP.spacing, row++) {
    const intoLeg = s % leg;
    if (intoLeg < 22 || intoLeg > leg - 22) continue; // Keep the checkpoints clear.
    if (track.onRound(s, 4)) continue;
    const first = Math.floor(hash(row, 1) * 4);
    slots.push({ s, d: lanes[first] });
    if (hash(row, 2) < 0.6) slots.push({ s: s + 5, d: lanes[(first + 2) % 4] });
  }
  return slots;
}

/** Indexes of slots from `s` to `s + range`, wrapping at the start line. Slots are sorted by distance. */
export function slotsAhead(track: Track, s: number, range: number): number[] {
  const { slots } = track, from = track.wrap(s), found: number[] = [];
  let lo = 0, hi = slots.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (slots[mid].s < from) lo = mid + 1;
    else hi = mid;
  }
  for (let k = 0; k < slots.length; k++) {
    const i = (lo + k) % slots.length;
    if (track.wrap(slots[i].s - from) > range) break;
    found.push(i);
  }
  return found;
}

const TOTAL = CATALOG.reduce((sum, p) => sum + p.weight, 0);
/** Which product a slot currently holds. */
export function kindAt(slot: number, gen: number): number {
  let r = hash(slot, gen, 7) * TOTAL;
  for (let i = 0; i < CATALOG.length; i++) if ((r -= CATALOG[i].weight) < 0) return i;
  return 0;
}

/** What a product sells for in a race. */
export const salePrice = (kind: number) => Math.round((CATALOG[kind].price * PICKUP.saleShare) / 10) * 10;
export const loadValue = (load: number[]) => load.reduce((sum, k) => sum + salePrice(k), 0);

const cheapest = (load: number[]) => load.reduce((m, k, i) => (CATALOG[k].price < CATALOG[load[m]].price ? i : m), 0);

/** Whether taking this product would add to the car's load, either in free space or by swapping out a cheaper one. */
export function wants(world: World, id: number, kind: number) {
  const { load } = world.cars[id];
  return load.length < CAR_SPECS[world.drivers[id].model].capacity || CATALOG[kind].price > CATALOG[load[cheapest(load)]].price;
}

export function collect(world: World, track: Track) {
  const { slots } = track;
  const near = new Set(world.cars.flatMap((c) => slotsAhead(track, c.s - PICKUP.reachAlong, PICKUP.reachAlong * 2)));
  // The nearest car gets it, so order in the driver list gives no advantage.
  for (const i of [...near].sort((a, b) => a - b)) {
    const p = world.pickups[i];
    if (world.raceTick < p.readyAt) continue;
    let taker = -1, best = Infinity;
    const kind = kindAt(i, p.gen);
    world.cars.forEach((c, id) => {
      const ds = track.delta(slots[i].s, c.s), dd = slots[i].d - c.d;
      if (Math.abs(ds) > PICKUP.reachAlong || Math.abs(dd) > PICKUP.reachAcross) return;
      const q = ds * ds + dd * dd;
      if (q < best && wants(world, id, kind)) { best = q; taker = id; }
    });
    if (taker < 0) continue;
    const { load } = world.cars[taker];
    if (load.length >= CAR_SPECS[world.drivers[taker].model].capacity) load.splice(cheapest(load), 1);
    load.push(kind);
    p.gen++;
    p.readyAt = world.raceTick + PICKUP.respawnTicks;
    world.events.push({ type: 'pickup', car: taker, kind });
  }
}

/** Settle checkpoint crossings. The first car through each one sells its whole load; the rest keep theirs. */
export function deliver(world: World, before: number[], track: Track) {
  const leg = track.length / CHECKPOINTS, total = CHECKPOINTS * world.settings.laps;
  const crossings: { id: number; at: number }[] = [];
  world.cars.forEach((c, id) => {
    const line = (c.passed + 1) * leg;
    if (c.passed < total && c.progress >= line) crossings.push({ id, at: (line - before[id]) / Math.max(1e-6, c.progress - before[id]) });
  });
  crossings.sort((a, b) => a.at - b.at);
  for (const { id } of crossings) {
    const c = world.cars[id], checkpoint = c.passed++;
    const earlier = world.sales[checkpoint];
    if (earlier) {
      c.boost = Math.min(1, c.boost + PICKUP.lateBoost);
      world.events.push({ type: 'late', car: id, checkpoint, winner: earlier.car });
      continue;
    }
    const value = loadValue(c.load);
    world.sales.push({ car: id, value, load: c.load, raceTick: world.raceTick });
    world.events.push({ type: 'sale', car: id, checkpoint, value, load: c.load });
    c.money += value;
    c.sold += c.load.length;
    c.wins++;
    c.load = [];
    c.unloading = PICKUP.unloadTicks;
    if (checkpoint === total - 1) world.over = true;
  }
}
