import { CAR, DT, HOP, OIL_GRIP, PICKUP, TURBO, type CarSpec } from './config.ts';
import { dropSlide, holdSlide, SLIDE, slideOn } from './drift.ts';
import type { Track } from './track.ts';
import type { RoadFeel } from './weather.ts';

/** Everything a driver can do in one tick. This is all a client would send over the wire. */
export interface CarInput {
  throttle: number; // 0..1
  brake: number; // 0..1, reverses once stopped
  steer: number; // -1 left .. 1 right
  drift: boolean;
  boost: boolean;
  reset: boolean;
  /** Use the item on board. Acts once for each press. */
  use: boolean;
  /** In Mayhem: use the item in this slot, from 1 on, and get in or out of the van. Both act once for each press. */
  slot: number;
  enter: boolean;
  /** On foot: hit whoever is in front. Acts once for each press. */
  punch: boolean;
  /** In Mayhem: put money on the head of this player, counted from 1. Acts once for each press. */
  mark: number;
  /** On foot: the heading of the camera, which `throttle`, `brake` and `steer` move relative to. */
  look: number;
}

export const NO_INPUT: CarInput = { throttle: 0, brake: 0, steer: 0, drift: false, boost: false, reset: false, use: false, slot: 0, enter: false, punch: false, mark: 0, look: 0 };

/** Plain data only, so a snapshot is a JSON copy. Forward is (sin heading, cos heading). */
export interface CarState {
  x: number; z: number; heading: number;
  vx: number; vz: number;
  steer: number;
  boost: number;
  boosting: boolean; drifting: boolean; offroad: boolean;
  /** Sideways speed, positive to the left. */
  slip: number;
  /** Strength of this tick's hardest hit, for sound and camera shake. */
  impact: number;
  index: number; s: number; d: number;
  /** Unwrapped distance from the start line; negative on the grid. */
  progress: number;
  /** Checkpoints crossed since the start, over all laps. */
  passed: number;
  /** Furniture on board, as CATALOG indexes. */
  load: number[];
  /** Ticks left of slowing down to unload after a sale. */
  unloading: number;
  money: number;
  sold: number;
  /** Checkpoints reached first. */
  wins: number;
  stuckTicks: number;
  resetCooldown: number;
  /** Lateral shift an AI driver is using to get round traffic. */
  dodge: number;
  /** Index in ITEMS of the item on board, or -1. */
  item: number;
  /** 1 while the key to use it is down. */
  held: number;
  /** Ticks left of a super nitro, of spinning on a banana peel, and of driving on oily tyres. */
  turbo: number; spin: number; oil: number;
  /** Height above the road in a race and climb rate, after a hydrant. The open city has its own way to fly. */
  hop: number; hopV: number;
  /** In the Drift mode: the side a drift turns to, as in `steer`, or 0; its charge, the ticks left of the burst after it, and centimetres drifted. */
  slide: number; charge: number; burst: number; slid: number;
  /** In the Drift mode: the time at the finish in milliseconds, or 0. */
  finished: number;
}

/** What a collision needs to know. */
export type Body = Pick<CarState, 'x' | 'z' | 'heading' | 'vx' | 'vz' | 'impact'>;

/** A car standing still, away from any track. */
export function spawnState(x: number, z: number, heading: number): CarState {
  return {
    x, z, heading, vx: 0, vz: 0, steer: 0, boost: 0.35,
    boosting: false, drifting: false, offroad: false, slip: 0, impact: 0, index: 0, s: 0, d: 0,
    progress: 0, passed: 0, load: [], unloading: 0, money: 0, sold: 0, wins: 0, stuckTicks: 0, resetCooldown: 0, dodge: 0,
    item: -1, held: 0, turbo: 0, spin: 0, oil: 0, hop: 0, hopV: 0, slide: 0, charge: 0, burst: 0, slid: 0, finished: 0,
  };
}

export function spawnCar(track: Track, s: number, d: number): CarState {
  const p = track.pose(s, d), wrapped = track.wrap(s);
  return { ...spawnState(p.x, p.z, p.heading), index: Math.round(wrapped / track.step) % track.samples.length, s: wrapped, d, progress: s };
}

export function forwardSpeed(c: CarState) {
  return c.vx * Math.sin(c.heading) + c.vz * Math.cos(c.heading);
}

/** Yaw rate at full lock for a given speed; `grip` is a multiple of normal road grip. */
export function maxYawRate(speed: number, drift: boolean, grip: number) {
  const v = Math.abs(speed);
  return Math.min(CAR.maxYaw, v / CAR.minRadius, (CAR.latGrip * grip) / Math.max(v, 1)) * (drift ? CAR.driftYaw : 1);
}

/** `surface` is the share of normal grip that the road gives, before the weather. `reset` puts the car back on the road. `sport` is the handling of the Drift mode. */
export function stepCar(c: CarState, input: CarInput, spec: CarSpec, surface: number, feel: RoadFeel, reset: () => void, sport = false) {
  if (c.impact > SLIDE.knock) dropSlide(c);
  c.impact = 0;
  if (c.resetCooldown > 0) c.resetCooldown--;
  if (input.reset && c.resetCooldown === 0) reset();
  const flying = c.hop > 0 || c.hopV > 0;
  if (c.spin > 0) input = NO_INPUT;
  else if (flying) input = { ...NO_INPUT, throttle: 0.1, steer: input.steer * 0.3 };
  if (c.oil > 0) {
    input = { ...input, steer: input.steer + Math.sin(c.oil * 0.17) * 0.45 };
    surface *= OIL_GRIP;
    c.oil--;
  }

  const grip = spec.grip * surface * feel.grip;

  const fx = Math.sin(c.heading), fz = Math.cos(c.heading);
  let vf = c.vx * fx + c.vz * fz;
  let vl = c.vx * fz - c.vz * fx;

  c.steer += (clamp(input.steer, -1, 1) - c.steer) * Math.min(1, CAR.steerRate * DT);
  if (sport) holdSlide(c, input, vf, !flying && !c.spin);
  c.drifting = sport ? c.slide !== 0 : input.drift && vf > 12 && Math.abs(c.steer) > 0.15;
  let travel = c.heading;
  if (c.slide) {
    // The engine and the brakes work along the way it goes.
    travel = Math.atan2(c.vx, c.vz);
    vf = Math.hypot(vf, vl);
    vl = 0;
  }

  const turbo = c.turbo > 0, burst = c.burst > 0;
  if (turbo) c.turbo--;
  if (burst) c.burst--;
  c.boosting = !turbo && !burst && input.boost && c.boost > 0 && vf > 3;
  if (c.boosting) c.boost = Math.max(0, c.boost - CAR.boostDrain * DT);
  else c.boost += CAR.boostRegen * DT;
  if (c.slide || c.drifting && Math.abs(vl) > 3) c.boost += CAR.driftCharge * spec.charge * DT;
  c.boost = Math.min(1, c.boost);

  const top = (turbo ? TURBO.topSpeed : burst ? SLIDE.topSpeed : c.boosting ? CAR.boostTopSpeed : CAR.topSpeed) * spec.topSpeed;
  const power = CAR.accel * spec.accel * feel.accel + (turbo ? TURBO.accel : burst ? SLIDE.accel : c.boosting ? CAR.boostAccel : 0);
  const ratio = Math.max(0, vf) / top;
  vf += clamp(input.throttle, 0, 1) * power * (1 - ratio * ratio) * DT;
  if (input.brake > 0) {
    if (vf > 0.5) vf = Math.max(0, vf - CAR.brake * feel.brake * input.brake * DT);
    else vf = Math.max(-CAR.reverseMax, vf - CAR.reverseAccel * input.brake * DT);
  }
  if (input.throttle < 0.05) vf -= vf * CAR.drag * 3 * DT;
  if (c.spin > 0) { c.spin--; vf -= vf * 1.2 * DT; }
  if (c.offroad && !turbo && !flying && vf > CAR.grassTopSpeed) vf = Math.max(CAR.grassTopSpeed, vf - CAR.grassDrag * DT);

  if (c.unloading > 0) {
    c.unloading--;
    if (vf > PICKUP.unloadSpeed) vf = Math.max(PICKUP.unloadSpeed, vf - CAR.brake * DT);
  }

  if (c.slide) slideOn(c, travel, vf, grip);
  else turn(c, vf, vl, grip, surface, feel, sport);
  c.x += c.vx * DT;
  c.z += c.vz * DT;

  if (!flying) return;
  c.hopV -= HOP.gravity * DT;
  c.hop += c.hopV * DT;
  if (c.hop > 0) return;
  c.hop = c.hopV = 0;
  c.impact = 7;
}

/** Steer, with the tyres scrubbing off what goes sideways. */
function turn(c: CarState, vf: number, vl: number, grip: number, surface: number, feel: RoadFeel, sport: boolean) {
  let fx = Math.sin(c.heading), fz = Math.cos(c.heading);
  // Steering right lowers the heading (y-up, right-handed axes).
  c.heading -= c.steer * maxYawRate(vf, c.drifting, grip) * Math.sign(vf) * DT;

  // Rotate the body under its velocity, then scrub off the sideways part.
  const wx = fx * vf + fz * vl, wz = fz * vf - fx * vl;
  fx = Math.sin(c.heading); fz = Math.cos(c.heading);
  vf = wx * fx + wz * fz;
  vl = wx * fz - wz * fx;
  const before = vl * vl, caught = sport && vf > 0 && Math.abs(vl) > 4;
  vl *= Math.exp(-(c.drifting ? CAR.driftGripRate * feel.drift : (caught ? SLIDE.catch : CAR.gripRate) * feel.slide) * surface * DT);
  if (c.drifting || caught) vf = Math.sqrt(vf * vf + (caught ? SLIDE.keep : CAR.driftKeep) * (before - vl * vl));
  c.slip = vl;

  c.vx = fx * vf + fz * vl;
  c.vz = fz * vf - fx * vl;
}

/** Update track position and progress, and keep the car inside the barriers. */
export function constrainToTrack(c: CarState, track: Track) {
  const old = c.s;
  let p = track.project(c.x, c.z, c.index);
  const wall = track.wall(c.x, c.z, p, CAR.halfWidth);
  if (wall) {
    const { nx, nz, over } = wall, tx = -nz, tz = nx;
    c.x -= nx * over; c.z -= nz * over;
    const vn = c.vx * nx + c.vz * nz;
    if (vn > 0) {
      c.impact = Math.max(c.impact, vn);
      const scrub = 1 - Math.min(0.35, vn * 0.02);
      const vt = (c.vx * tx + c.vz * tz) * scrub;
      c.vx = tx * vt - nx * vn * 0.25;
      c.vz = tz * vt - nz * vn * 0.25;
      // Turn the nose along the wall so a hit doesn't pin the car.
      const dir = Math.sign(vt) || 1;
      const along = Math.atan2(tx * dir, tz * dir);
      if (Math.cos(along - c.heading) > 0) c.heading += angleDiff(along, c.heading) * 0.12;
    }
    p = track.project(c.x, c.z, p.index);
  }
  let ds = p.s - old;
  if (ds > track.length / 2) ds -= track.length;
  else if (ds < -track.length / 2) ds += track.length;
  c.progress += ds;
  c.index = p.index; c.s = p.s; c.d = p.d;
  c.offroad = track.offroad(c.x, c.z, c.d);
}

export function resetToTrack(c: CarState, track: Track) {
  const [lo, hi] = track.range(c.s, 3, c.d > 0), d = clamp(c.d, lo, hi), p = track.pose(c.s, d);
  Object.assign(c, { x: p.x, z: p.z, heading: p.heading, vx: 0, vz: 0, steer: 0, slip: 0, d, stuckTicks: 0, resetCooldown: 90, spin: 0, hop: 0, hopV: 0, slide: 0, charge: 0, burst: 0 });
}

/** The two circles of a car, and of something as thin as an e-scooter: their size, and how far they are from the middle. */
const WIDE = [CAR.halfWidth, CAR.halfLength - CAR.halfWidth], THIN = [0.4, 0.45];

/** Two circles per car. `pushA` and `pushB` scale how much each is thrown; 1 and 1 are equal masses. */
export function collideCars(a: Body, b: Body, pushA = 1, pushB = 1, thinA = false, thinB = false) {
  if ((a.x - b.x) ** 2 + (a.z - b.z) ** 2 > 36) return;
  const [ra, oa] = thinA ? THIN : WIDE, [rb, ob] = thinB ? THIN : WIDE, reach = ra + rb;
  for (const i of [-oa, oa]) for (const j of [-ob, ob]) {
    let nx = b.x + Math.sin(b.heading) * j - a.x - Math.sin(a.heading) * i;
    let nz = b.z + Math.cos(b.heading) * j - a.z - Math.cos(a.heading) * i;
    const dist = Math.hypot(nx, nz);
    if (dist >= reach || dist < 1e-6) continue;
    nx /= dist; nz /= dist;
    const push = (reach - dist) / 2;
    a.x -= nx * push; a.z -= nz * push;
    b.x += nx * push; b.z += nz * push;
    const rel = (a.vx - b.vx) * nx + (a.vz - b.vz) * nz;
    if (rel <= 0) continue;
    const impulse = rel * 0.65;
    a.vx -= nx * impulse * pushA; a.vz -= nz * impulse * pushA;
    b.vx += nx * impulse * pushB; b.vz += nz * impulse * pushB;
    a.impact = Math.max(a.impact, rel);
    b.impact = Math.max(b.impact, rel);
  }
}

export function clamp(v: number, lo: number, hi: number) {
  return Math.max(lo, Math.min(hi, v));
}

export function angleDiff(a: number, b: number) {
  const d = a - b;
  return Math.atan2(Math.sin(d), Math.cos(d));
}
