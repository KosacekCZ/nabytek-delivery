import { angleDiff, clamp, forwardSpeed, maxYawRate, type CarInput } from './car.ts';
import { CAR, CAR_SPECS, DIFFICULTIES, TRACK, type Skill } from './config.ts';
import { hash, kindAt, slotsAhead, wants } from './delivery.ts';
import { CATALOG } from './catalog.ts';
import type { World } from './world.ts';
import type { Track } from './track.ts';

/** Drives car `id` along the racing line. Reads the world and writes only that car's `dodge`. */
export function driveAi(world: World, id: number, track: Track, skill: Skill): CarInput {
  const car = world.cars[id];
  const spec = CAR_SPECS[world.drivers[id].model];
  const carGrip = spec.grip * track.map.grip;
  const { catchUp, ease, share } = DIFFICULTIES[world.settings.difficulty];
  const v = forwardSpeed(car);

  if (world.raceTick < skill.reaction) return { throttle: 0, brake: 0, steer: 0, drift: false, boost: false, reset: false };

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
  car.dodge += clamp(dodge - car.dodge, -0.09, 0.09);

  // Pure pursuit towards a point on the line.
  const look = 6 + Math.max(v, 0) * 0.34;
  const edge = TRACK.halfWidth - 1.3;
  const wanted = dodge === 0 ? furnitureAhead(world, id, track, skill, look) : null;
  const aim = wanted ?? track.lineOffsetAt(car.s + look) + car.dodge;
  const target = track.pose(car.s + look, clamp(aim, -edge, edge));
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
  const band = lag * (lag > 0 ? catchUp : ease);
  // Push harder after winning fewer checkpoints than an even split, and ease off after winning more.
  const owed = car.passed / world.cars.length - car.wins;
  const push = clamp(owed * share, -0.2, 0.2);
  const pace = Math.min(1.02, skill.speed + band + push * 0.3);
  const grip = CAR.latGrip * carGrip * Math.min(0.95, skill.grip * (1 + band) + push);
  let limit = CAR.boostTopSpeed * spec.topSpeed;
  const range = Math.ceil((v * v) / (2 * 22) / track.step) + 4;
  const n = track.samples.length;
  for (let i = 0; i < range; i++) {
    const corner2 = grip / Math.max(1e-4, track.racingLine.curvature[(car.index + i) % n]);
    limit = Math.min(limit, Math.sqrt(corner2 + 2 * 22 * i * track.step));
  }
  const straight = limit > CAR.topSpeed * spec.topSpeed && Math.abs(error) < 0.08;
  const boost = car.boost > (car.boosting ? 0.05 : 0.75) && straight && band > -0.03 && !blocked;
  limit = Math.min(limit, (boost ? CAR.boostTopSpeed : CAR.topSpeed * pace) * spec.topSpeed);
  if (blocked) limit = Math.min(limit, v - 1);

  car.stuckTicks = Math.abs(v) < 2 ? car.stuckTicks + 1 : 0;
  return {
    throttle: v < limit ? 1 : 0,
    brake: v > limit + 1.5 ? clamp((v - limit) / 6, 0.2, 1) : 0,
    steer,
    drift: false,
    boost,
    reset: car.stuckTicks > 120,
  };
}

/** Lateral position of the most worthwhile furniture coming up, or null to stay on the racing line. */
function furnitureAhead(world: World, id: number, track: Track, skill: Skill, look: number): number | null {
  const car = world.cars[id], n = track.samples.length;
  let best = 0, d: number | null = null;
  for (const i of slotsAhead(track, car.s + 3, look + 31)) {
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
  return d;
}
