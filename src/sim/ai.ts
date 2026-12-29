import { angleDiff, clamp, forwardSpeed, maxYawRate, NO_INPUT, type CarInput } from './car.ts';
import { CAR, CAR_SPECS, DIFFICULTIES, TURBO, type Skill } from './config.ts';
import { lockFor } from './drift.ts';
import { hash, kindAt, slotsAhead, wants } from './delivery.ts';
import { trackField } from './field.ts';
import { BANANA, BARRICADE, BOMB, ITEM, NITRO, OIL } from './items.ts';
import { CATALOG } from './catalog.ts';
import { WEATHER } from './weather.ts';
import type { World } from './world.ts';
import type { Track } from './track.ts';

/** Drives car `id` along the racing line. Reads the world and writes only that car's `dodge`. */
export function driveAi(world: World, id: number, track: Track, skill: Skill): CarInput {
  const car = world.cars[id];
  const spec = CAR_SPECS[world.drivers[id].model];
  const feel = WEATHER[world.settings.weather], braking = 22 * feel.brake;
  const carGrip = spec.grip * track.map.grip * feel.grip;
  const { catchUp, ease, share } = DIFFICULTIES[world.settings.difficulty];
  const v = forwardSpeed(car);

  if (world.raceTick < skill.reaction) return { ...NO_INPUT, throttle: 0, brake: 0, steer: 0, drift: false, boost: false, reset: false, use: false };

  // Traffic: move to the side with more room around the nearest slower car ahead.
  let dodge = 0, nearest = 8 + v * 0.45, blocked = false;
  const lineHere = track.lineOffsetAt(car.s + 8);
  world.cars.forEach((o, i) => {
    if (i === id) return;
    // Distance along the track, whichever lap each car is on.
    const gap = track.delta(o.s, car.s);
    if (gap < -3 || gap > nearest) return;
    if (gap > 5 && forwardSpeed(o) > v + 1) return;
    if (Math.abs(o.d - (lineHere + car.dodge)) > 3.2 && Math.abs(o.d - car.d) > 2.6) return;
    nearest = Math.max(gap, 0);
    const side = Math.abs(gap) < 5 ? Math.sign(car.d - o.d) || 1 : o.d > 0 ? -1 : 1;
    dodge = o.d + side * 3.1 - lineHere;
    blocked = gap > 3 && gap < 9 && Math.abs(o.d - car.d) < 2 && forwardSpeed(o) < v;
  });
  // Things on the road, if this driver notices them in time.
  for (const t of world.items.things) {
    if ((t.kind === BARRICADE || t.kind === BOMB) && t.hp <= 0 || hash(t.id, id, 9) > skill.greed) continue;
    const p = track.project(t.x, t.z, t.at), gap = track.delta(p.s, car.s);
    if (gap < -2 || gap > Math.max(nearest, 14 + v * 0.8)) continue;
    const clear = (t.kind === BARRICADE ? ITEM.barricade.halfWidth : ITEM.radius[t.kind]) + CAR.halfWidth + 0.6, line = track.lineOffsetAt(p.s);
    if (Math.abs(p.d - line - car.dodge) > clear && Math.abs(p.d - car.d) > clear) continue;
    nearest = Math.max(gap, 0);
    const [low, high] = track.range(p.s, 1.3), side = p.d + clear > high ? -1 : p.d - clear < low ? 1 : car.d < p.d ? -1 : 1;
    dodge = p.d + side * clear - line || 1e-6;
    blocked = false;
  }
  car.dodge += clamp(dodge - car.dodge, -0.09, 0.09);

  // Pure pursuit towards a point on the line.
  // Shorter round an island, so as not to cut across it.
  const look = 6 + Math.max(v, 0) * (track.onRound(car.s, 12) ? 0.2 : 0.34);
  // Stay on the side of an island where the van already is.
  const left = car.d > 3 && track.onRound(car.s), [lo, hi] = track.range(car.s + look, 1.3, left);
  const wanted = dodge === 0 && !track.onRound(car.s + look, 10) ? furnitureAhead(world, id, track, skill, look) : null;
  let aim = wanted ?? track.lineOffsetAt(car.s + look) + car.dodge;
  if (track.onRound(car.s + look, 4)) {
    // Go round others on the outside only: the line already passes close to the island.
    const line = Math.abs(track.lineOffsetAt(car.s + look));
    aim = left ? Math.max(line, aim) : Math.min(-line, aim);
  }
  const target = track.pose(car.s + look, clamp(aim, lo, hi));
  const dx = target.x - car.x, dz = target.z - car.z;
  const error = angleDiff(Math.atan2(dx, dz), car.heading);
  const yaw = (Math.max(v, 4) * 2 * Math.sin(error)) / Math.hypot(dx, dz);
  const steer = clamp(-yaw / Math.max(0.2, maxYawRate(Math.max(v, 4), false, carGrip)), -1, 1);

  // Highest speed from which every corner within braking range can still be made.
  let gapToHuman = Infinity;
  world.cars.forEach((o, i) => {
    if (world.drivers[i].kind !== 'human') return;
    const gap = o.progress - car.progress;
    if (Math.abs(gap) < Math.abs(gapToHuman)) gapToHuman = gap;
  });
  const lag = Number.isFinite(gapToHuman) ? clamp(gapToHuman / 50, -1, 1) : 0;
  // Without stops to unload, rivals that catch up as hard would never be shaken off.
  const band = lag * (lag > 0 ? catchUp * (world.settings.drift ? 0.3 : 1) : ease);
  // Push harder after winning fewer checkpoints than an even split, and ease off after winning more.
  const owed = car.passed / world.cars.length - car.wins;
  const push = world.settings.drift ? 0 : clamp(owed * share, -0.2, 0.2);
  const pace = Math.min(1.02, skill.speed + band + push * 0.3);
  const grip = CAR.latGrip * carGrip * Math.min(0.95, skill.grip * (1 + band) + push);
  let limit = CAR.boostTopSpeed * spec.topSpeed;
  const range = Math.ceil((v * v) / (2 * braking) / track.step) + 4;
  const n = track.samples.length;
  for (let i = 0; i < range; i++) {
    const corner2 = grip / Math.max(1e-4, track.racingLine.curvature[(car.index + i) % n]);
    limit = Math.min(limit, Math.sqrt(corner2 + 2 * braking * i * track.step));
  }
  const straight = limit > CAR.topSpeed * spec.topSpeed && Math.abs(error) < 0.08;
  const boost = car.boost > (car.boosting ? 0.05 : 0.75) && straight && band > -0.03 && !blocked;
  limit = Math.min(limit, (car.turbo ? TURBO.topSpeed : boost ? CAR.boostTopSpeed : CAR.topSpeed * pace) * spec.topSpeed);
  if (blocked) limit = Math.min(limit, v - 1);

  car.stuckTicks = Math.abs(v) < 2 ? car.stuckTicks + 1 : 0;
  const slide = world.settings.drift ? slideNow(world, id, track, skill, Math.atan2(dx, dz), Math.hypot(dx, dz), carGrip) : null;
  return {
    ...NO_INPUT,
    throttle: v < limit ? 1 : 0,
    brake: v > limit + 1.5 ? clamp((v - limit) / 6, 0.2, 1) : 0,
    steer: slide ?? steer,
    drift: slide !== null,
    boost,
    reset: car.stuckTicks > 120,
    use: itemNow(world, id, track, skill, straight && band > -0.03 && !blocked),
  };
}

/** The wheel for drifting through the bend ahead towards a point `far` metres off, or null to drive on normally. */
function slideNow(world: World, id: number, track: Track, skill: Skill, bearing: number, far: number, grip: number): number | null {
  const car = world.cars[id], v = Math.hypot(car.vx, car.vz), n = track.samples.length;
  if (v < 15 || car.spin || car.oil || track.onRound(car.s, 14)) return null;
  // How sharply the line bends from here on, positive to the left, and whether it keeps to one side.
  const bend = (from: number, to: number) => {
    let sum = 0, count = 0;
    for (let i = Math.floor(from / track.step); i <= to / track.step; i++, count++) sum += track.racingLine.curvature[(car.index + i) % n] * Math.sign(track.at(car.index + i).k);
    return sum / count;
  };
  const yaw = (v * 2 * Math.sin(angleDiff(bearing, Math.atan2(car.vx, car.vz)))) / far, limit = maxYawRate(v, false, grip);
  if (car.slide) {
    const lock = lockFor(car, yaw, v, grip);
    return lock < -1.15 || -bend(0, v * 0.35) * car.slide * v < limit * 0.12 ? null : clamp(lock, -1, 1) * car.slide;
  }
  // Weaker drivers slide through fewer of the bends.
  if (hash(Math.floor(car.s / 90), id, 31) > skill.greed) return null;
  const near = bend(2, v * 0.5), later = bend(v * 0.5, v), side = -Math.sign(near);
  if (Math.abs(near) * v < limit * 0.42 || later * -side * v < limit * 0.3 || yaw * -side < limit * 0.3) return null;
  return side;
}

/** Whether this is the moment for the item on board: open road for a nitro, someone close behind for the rest. */
function itemNow(world: World, id: number, track: Track, skill: Skill, clear: boolean) {
  const car = world.cars[id];
  if (car.item < 0 || car.held) return false;
  if (car.item === NITRO) return clear;
  // Think about it twice a second. Weaker drivers miss more chances.
  if (world.tick % 30 !== id || hash(world.tick, id, 5) > skill.greed) return false;
  const across = car.item === BANANA ? 2 : car.item === OIL ? 3.2 : 3.5;
  return world.cars.some((o, i) => {
    const gap = track.delta(o.s, car.s);
    return i !== id && gap < -8 && gap > -45 && Math.abs(o.d - car.d) < across;
  });
}

/** Lateral position of the most worthwhile furniture coming up, or null to stay on the racing line. */
function furnitureAhead(world: World, id: number, track: Track, skill: Skill, look: number): number | null {
  const car = world.cars[id], n = track.samples.length;
  let best = 0, d: number | null = null;
  if (!world.settings.drift) for (const i of slotsAhead(track, car.s + 3, look + 31)) {
    const slot = track.slots[i], gap = track.delta(slot.s, car.s), p = world.pickups[i];
    if (world.raceTick < p.readyAt || hash(i, id, p.gen) > skill.greed) continue;
    const kind = kindAt(i, p.gen);
    if (!wants(world, id, kind)) continue;
    const across = Math.abs(slot.d - car.d);
    // Too far over to reach in time, or mid-corner where leaving the line would run wide.
    if (across > 1 + gap * 0.16 || track.racingLine.curvature[Math.round(slot.s / track.step) % n] > 0.021) continue;
    const score = CATALOG[kind].price / (gap + 12 + across * 6);
    if (score > best) { best = score; d = slot.d; }
  }
  if (car.item < 0) trackField(track).boxes.forEach((b, i) => {
    const gap = track.delta(b.s, car.s), box = world.items.boxes[i], across = Math.abs(b.d - car.d);
    if (gap < 3 || gap > look + 31 || world.tick < box.readyAt || hash(i, id, box.gen + 50) > skill.greed) return;
    if (across > 1 + gap * 0.16 || track.racingLine.curvature[Math.round(b.s / track.step) % n] > 0.021) return;
    const score = 6000 / (gap + 12 + across * 6);
    if (score > best) { best = score; d = b.d; }
  });
  return d;
}
