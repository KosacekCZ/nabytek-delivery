import { angleDiff, clamp, maxYawRate, type CarInput, type CarState } from './car.ts';
import { CHECKPOINTS, DT, TICK_RATE } from './config.ts';
import type { Track } from './track.ts';
import type { World } from './world.ts';

/** The Drift mode: a plain race with vans that slide on command. Angles in radians, speeds in m/s, times in ticks. */
export const SLIDE = {
  /** Slowest speeds to start and to keep up a drift. */
  enter: 11, leave: 7,
  /** Tyres hold this much better in a drift, so that it is the fast way through a bend. */
  grip: 1.25,
  /** Share of the tightest line that a drift follows with the wheel straight, and what full lock adds or takes away. */
  line: 0.6, lock: 0.5,
  /** How far the nose points into the bend, the same two ways, and how fast it swings there. */
  angle: 0.42, swing: 0.26, ease: 7,
  /** Speed lost, as a share per second and radian. */
  scrub: 0.1,
  /** A drift gains 1 to 3 points a tick, most when steering into it. Letting go pays out a burst by the points. */
  tiers: [{ charge: 110, burst: 36 }, { charge: 260, burst: 62 }, { charge: 480, burst: 96 }],
  topSpeed: 66, accel: 36,
  /** A hit harder than this ends a drift and its charge. */
  knock: 6,
  /** After a drift the van goes where its nose points, at this rate (1/s), and keeps this share of the energy. */
  catch: 6, keep: 0.9,
};

export const RACE = {
  /** The race ends this long after the first van is home, or as soon as all players are. */
  wait: 45 * TICK_RATE,
  /** Kč for each lap, by place. */
  prizes: [80000, 50000, 30000, 15000],
};

/** How many of `SLIDE.tiers` a charge has reached. */
export const tierOf = (charge: number) => SLIDE.tiers.filter((t) => charge >= t.charge).length;

export function dropSlide(c: CarState) { c.slide = c.charge = 0; }

/** Start a drift, or end it and pay out its burst. `speed` is forward. */
export function holdSlide(c: CarState, input: CarInput, speed: number, able: boolean) {
  if (!able) return dropSlide(c);
  if (!c.slide) {
    if (input.drift && speed > SLIDE.enter && Math.abs(c.steer) > 0.2) c.slide = Math.sign(c.steer);
    return;
  }
  if (input.drift && speed > SLIDE.leave) return;
  const tier = tierOf(c.charge);
  if (tier) c.burst = Math.max(c.burst, SLIDE.tiers[tier - 1].burst);
  dropSlide(c);
}

/** Move a drifting van on by a tick. `travel` is the way it goes, at `speed`. */
export function slideOn(c: CarState, travel: number, speed: number, grip: number) {
  const into = clamp(c.steer * c.slide, -1, 1), nose = c.slide * angleDiff(travel, c.heading);
  travel -= c.slide * maxYawRate(speed, false, grip * SLIDE.grip) * (SLIDE.line + SLIDE.lock * into) * DT;
  const angle = nose + (SLIDE.angle + SLIDE.swing * into - nose) * Math.min(1, SLIDE.ease * DT);
  c.heading = travel - c.slide * angle;
  speed -= speed * SLIDE.scrub * Math.abs(angle) * DT;
  c.vx = Math.sin(travel) * speed;
  c.vz = Math.cos(travel) * speed;
  c.slip = c.vx * Math.cos(c.heading) - c.vz * Math.sin(c.heading);
  if (c.offroad) return;
  c.charge = Math.min(999, c.charge + (into > 0.3 ? 3 : into > -0.3 ? 2 : 1));
  c.slid += Math.round(speed * DT * 100);
}

/** The steering that makes a drifting van turn at `yaw`, positive to the left. Beyond -1 to 1 it cannot. */
export function lockFor(c: CarState, yaw: number, speed: number, grip: number) {
  return (-c.slide * yaw / maxYawRate(speed, false, grip * SLIDE.grip) - SLIDE.line) / SLIDE.lock;
}

export type RaceEvent =
  /** Let go of a drift with enough charge. */
  | { type: 'burst'; car: number; tier: number }
  | { type: 'gate'; car: number }
  | { type: 'finish'; car: number; place: number };

const MS = 1000 / TICK_RATE;

/** Count checkpoints, take the times at the finish, and end the race. Rivals still on the road then get their times too, but no prize. */
export function passGates(world: World, before: number[], track: Track) {
  const leg = track.length / CHECKPOINTS, total = CHECKPOINTS * world.settings.laps, home: number[] = [];
  world.cars.forEach((c, id) => {
    const line = (c.passed + 1) * leg;
    if (c.passed >= total || c.progress < line || world.over && world.drivers[id].kind === 'human') return;
    c.passed++;
    world.events.push({ type: 'gate', car: id });
    if (c.passed < total) return;
    c.finished = Math.round((world.raceTick - 1 + clamp((line - before[id]) / Math.max(1e-6, c.progress - before[id]), 0, 1)) * MS);
    home.push(id);
  });
  const order = placing(world), humans = world.cars.filter((_, i) => world.drivers[i].kind === 'human');
  for (const id of home) world.events.push({ type: 'finish', car: id, place: order.indexOf(id) });
  if (world.over) return;
  const times = world.cars.map((c) => c.finished).filter(Boolean);
  if (!(humans.length ? humans : world.cars).every((c) => c.finished) && !(times.length && world.raceTick * MS - Math.min(...times) > RACE.wait * MS)) return;
  world.over = true;
  order.forEach((id, place) => { if (world.cars[id].finished) world.cars[id].money = RACE.prizes[place] * world.settings.laps; });
}

/** Car ids by place: those at the finish by their time, the rest by how far they are. */
export function placing({ cars }: Pick<World, 'cars'>): number[] {
  return cars.map((_, i) => i).sort((a, b) => (cars[a].finished || Infinity) - (cars[b].finished || Infinity) || cars[b].progress - cars[a].progress);
}

/** 83456 becomes 1:23.45. */
export const formatTime = (ms: number) => {
  const c = Math.floor(ms / 10);
  return `${Math.floor(c / 6000)}:${String(Math.floor(c / 100) % 60).padStart(2, '0')}.${String(c % 100).padStart(2, '0')}`;
};
