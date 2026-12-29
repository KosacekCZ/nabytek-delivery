import { driveAi } from './ai.ts';
import { collideCars, constrainToTrack, NO_INPUT, resetToTrack, spawnCar, stepCar, type CarInput, type CarState } from './car.ts';
import { CAR_SPECS, COUNTDOWN_TICKS, DIFFICULTIES } from './config.ts';
import { collect, deliver, type DeliveryEvent, type PickupState, type Sale } from './delivery.ts';
import { passGates, placing, SLIDE, type RaceEvent } from './drift.ts';
import { trackField } from './field.ts';
import { createItems, stepItems, type ItemEvent, type ItemState } from './items.ts';
import type { Track } from './track.ts';
import { WEATHER, type Weather } from './weather.ts';

/** `look` names the character to draw. `model` indexes CAR_SPECS; `skill` indexes the difficulty's skill list. `gear` is cosmetics to draw. */
export interface Driver { kind: 'human' | 'ai'; name: string; look: string; color: number; model: number; skill: number; gear?: Partial<Record<string, string>> }

/** `map` is a MapDef id; `difficulty` indexes DIFFICULTIES. `drift` is the mode without deliveries, see drift.ts. */
export interface RaceSettings { map: string; laps: number; difficulty: number; weather: Weather; drift: boolean }

/** Full race state as plain data. `structuredClone(world)` or JSON is a complete snapshot. */
export interface World {
  tick: number;
  /** Ticks since the green light; negative during the countdown. */
  raceTick: number;
  settings: RaceSettings;
  drivers: Driver[];
  cars: CarState[];
  /** One entry per track.slots, or none in the Drift mode. */
  pickups: PickupState[];
  items: ItemState;
  /** Sales log: entry i is the car that reached checkpoint i first, counted over all laps. */
  sales: Sale[];
  /** Set once the last checkpoint is claimed: there is nothing left to earn. */
  over: boolean;
  /** What happened this tick, for sound and messages. */
  events: (DeliveryEvent | ItemEvent | RaceEvent)[];
}

/** Drivers are listed in grid order, front first. */
export function createWorld(track: Track, drivers: Driver[], laps = 1, difficulty = 1, weather: Weather = 'clear', drift = false): World {
  return {
    tick: 0,
    raceTick: -COUNTDOWN_TICKS,
    settings: { map: track.map.id, laps, difficulty, weather, drift },
    drivers,
    pickups: drift ? [] : track.slots.map(() => ({ gen: 0, readyAt: 0 })),
    items: createItems(trackField(track)),
    sales: [],
    over: false,
    events: [],
    cars: drivers.map((_, i) => spawnCar(track, -7 - i * 7, i % 2 ? -2.8 : 2.8)),
  };
}

/**
 * Advance one tick. `inputs` holds one entry per human slot; AI slots ignore theirs.
 * Mutates `world` and depends on nothing else, so a server or a rollback client can run it as is.
 * A client that only `predicts` moves the cars and items, and leaves who sells what to the host.
 */
export function stepWorld(world: World, inputs: (CarInput | undefined)[], track: Track, predict = false) {
  world.tick++;
  world.raceTick++;
  world.events = [];
  if (world.raceTick <= 0) return;

  const { drift, difficulty, weather } = world.settings;
  // Decide every input before moving any car, so slot order gives no advantage.
  const applied = world.cars.map((_, i) => {
    const driver = world.drivers[i];
    if (driver.kind === 'ai' || world.over || world.cars[i].finished) return driveAi(world, i, track, DIFFICULTIES[difficulty].skills[driver.skill]);
    return inputs[i] ?? NO_INPUT;
  });
  const before = world.cars.map((c) => c.progress), bursts = world.cars.map((c) => c.burst);
  world.cars.forEach((c, i) => stepCar(c, applied[i], CAR_SPECS[world.drivers[i].model], track.map.grip, WEATHER[weather], () => resetToTrack(c, track), drift));
  world.cars.forEach((c, i) => { if (c.burst > bursts[i]) world.events.push({ type: 'burst', car: i, tier: SLIDE.tiers.filter((t) => c.burst >= t.burst - 1).length }); });
  for (let i = 0; i < world.cars.length; i++) {
    for (let j = i + 1; j < world.cars.length; j++) {
      // One may be flying over the other.
      if (Math.abs(world.cars[i].hop - world.cars[j].hop) < 1.2) collideCars(world.cars[i], world.cars[j]);
    }
  }
  for (const c of world.cars) constrainToTrack(c, track);
  stepItems(world, applied, trackField(track));
  if (drift && !predict) passGates(world, before, track);
  if (drift || world.over || predict) return;
  collect(world, track);
  deliver(world, before, track);
}

/** Car ids by earnings, most first; level cars rank by position on the road. In the Drift mode only the place counts. */
export function standings(world: World): number[] {
  if (world.settings.drift) return placing(world);
  return world.cars.map((_, i) => i).sort((a, b) => world.cars[b].money - world.cars[a].money || world.cars[b].progress - world.cars[a].progress);
}

/** Car ids by position on the road. */
export function roadOrder(world: World): number[] {
  return world.cars.map((_, i) => i).sort((a, b) => world.cars[b].progress - world.cars[a].progress);
}
