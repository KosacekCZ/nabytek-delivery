/** Joints of a person, three numbers each: x, y, z. The same ones serve for walking and for falling. */
export const [HEAD, SHOULDER_L, SHOULDER_R, HIP_L, HIP_R, ELBOW_L, ELBOW_R, HAND_L, HAND_R, KNEE_L, KNEE_R, FOOT_L, FOOT_R] = Array.from({ length: 13 }, (_, i) => i);
export const JOINTS = 13;

const ARM = 0.22, FOREARM = 0.21, THIGH = 0.25, SHIN = 0.27, SOLE = 0.07;

/** Someone in mid-step, standing at the origin and facing +z. `swing` is how far the legs go, `run` 0..1 bends arms and knees. */
export function stride(phase: number, swing: number, run: number, out: Float64Array) {
  const put = (j: number, x: number, y: number, z: number) => { out[j * 3] = x; out[j * 3 + 1] = y; out[j * 3 + 2] = z; };
  const lean = run * 0.1;
  put(HEAD, 0, 1.57, 0.02 + lean * 1.6);
  for (const [k, s] of [[0, 1], [1, -1]]) {
    const a = Math.sin(phase + k * Math.PI) * swing, bend = Math.max(0, Math.cos(phase + k * Math.PI)) * (0.55 + run * 0.8) + 0.08;
    const kneeY = 0.6 - THIGH * Math.cos(a), kneeZ = THIGH * Math.sin(a);
    put(HIP_L + k, s * 0.12, 0.6, 0);
    put(KNEE_L + k, s * 0.13, kneeY, kneeZ);
    put(FOOT_L + k, s * 0.14, kneeY - SHIN * Math.cos(a - bend), kneeZ + SHIN * Math.sin(a - bend));
    const arm = -a * 0.8, fore = arm + 0.3 + run * 1.2, z = lean, elbowY = 1.06 - ARM * Math.cos(arm), elbowZ = z + ARM * Math.sin(arm);
    put(SHOULDER_L + k, s * 0.27, 1.06, z);
    put(ELBOW_L + k, s * 0.36, elbowY, elbowZ);
    put(HAND_L + k, s * 0.37, elbowY - FOREARM * Math.cos(fore), elbowZ + FOREARM * Math.sin(fore));
  }
  // Rest on the lower foot.
  const drop = Math.min(out[FOOT_L * 3 + 1], out[FOOT_R * 3 + 1]) - SOLE;
  for (let j = 0; j < JOINTS; j++) out[j * 3 + 1] -= drop;
}

const REST = new Float64Array(JOINTS * 3);
stride(0, 0, 0, REST);
/** Pairs of joints with the distance they keep, or with the least distance if `loose`. */
const LINKS = ([
  [SHOULDER_L, SHOULDER_R], [HIP_L, HIP_R], [SHOULDER_L, HIP_L], [SHOULDER_R, HIP_R], [SHOULDER_L, HIP_R], [SHOULDER_R, HIP_L],
  [HEAD, SHOULDER_L], [HEAD, SHOULDER_R], [HEAD, HIP_L, 0.86], [HEAD, HIP_R, 0.86],
  ...[0, 1].flatMap((k) => [
    [SHOULDER_L + k, ELBOW_L + k], [ELBOW_L + k, HAND_L + k], [HIP_L + k, KNEE_L + k], [KNEE_L + k, FOOT_L + k],
    [SHOULDER_L + k, HAND_L + k, 0.6], [HIP_L + k, FOOT_L + k, 0.6], [SHOULDER_L + k, KNEE_L + k, 0.65], [SHOULDER_R - k, KNEE_L + k, 0.6], [HIP_R - k, KNEE_L + k, 0.85],
  ]),
  [KNEE_L, KNEE_R, 0.7], [FOOT_L, FOOT_R, 0.6], [HEAD, HAND_L, 0.5], [HEAD, HAND_R, 0.5],
] as [number, number, number?][]).map(([a, b, loose]) => {
  const d = Math.hypot(...[0, 1, 2].map((i) => REST[a * 3 + i] - REST[b * 3 + i]));
  return { a: a * 3, b: b * 3, length: d * (loose ?? 1), loose: loose !== undefined };
});
/** How far each joint stays off the ground. */
const SIZE = Array.from({ length: JOINTS }, (_, j) => (j === HEAD ? 0.32 : j <= HIP_R ? 0.17 : 0.07));

const STEP = 1 / 120, GRAVITY = 17, FASTEST = 50 * STEP;

/** What a falling person can run into. */
export interface Surroundings {
  ground(x: number, z: number): number;
  /** Way out of a wall: the direction into it and how deep, or null. */
  wall(x: number, z: number, r: number): { nx: number; nz: number; over: number } | null;
  /** Vans, in metres and m/s, with the height of their wheels. */
  vans: { x: number; y: number; z: number; heading: number }[];
}

/** A limp body: joints held together by links (Verlet integration). Only for show, so it need not match between computers. */
export class Ragdoll {
  /** Joints now and one step ago, in the world. */
  readonly at: Float64Array;
  private old: Float64Array;
  private rest = 0;

  /** `vx`, `vz` is how it is sent off. `size` scales the person. */
  constructor(joints: Float64Array, private size: number, vx: number, vz: number, random: () => number) {
    this.at = Float64Array.from(joints);
    this.old = Float64Array.from(joints);
    const speed = Math.hypot(vx, vz), up = 4 + Math.min(6, speed * 0.2), floor = Math.min(joints[FOOT_L * 3 + 1], joints[FOOT_R * 3 + 1]);
    for (let j = 0; j < JOINTS; j++) {
      // The bumper takes the legs away first, which starts a somersault.
      const h = (joints[j * 3 + 1] - floor) / (1.6 * size), share = 1.16 - 0.32 * h, jolt = () => (random() - 0.5) * Math.min(6, speed * 0.25);
      [vx * share + jolt(), up + jolt(), vz * share + jolt()].forEach((v, i) => { this.old[j * 3 + i] -= v * STEP; });
    }
  }

  move(seconds: number, around: Surroundings) {
    this.rest = Math.min(this.rest + seconds, 0.1);
    for (; this.rest >= STEP; this.rest -= STEP) this.step(around);
  }

  private step({ ground, wall, vans }: Surroundings) {
    const { at, old, size } = this;
    for (let k = 0; k < at.length; k += 3) {
      let dx = (at[k] - old[k]) * 0.999, dy = (at[k + 1] - old[k + 1]) * 0.999 - GRAVITY * STEP * STEP, dz = (at[k + 2] - old[k + 2]) * 0.999;
      const d = Math.hypot(dx, dy, dz);
      if (d > FASTEST) { const f = FASTEST / d; dx *= f; dy *= f; dz *= f; }
      for (let i = 0; i < 3; i++) old[k + i] = at[k + i];
      at[k] += dx; at[k + 1] += dy; at[k + 2] += dz;
    }
    for (let n = 0; n < 7; n++) for (const { a, b, length, loose } of LINKS) {
      const x = at[b] - at[a], y = at[b + 1] - at[a + 1], z = at[b + 2] - at[a + 2], d = Math.hypot(x, y, z) || 1e-6, want = length * size;
      if (loose && d >= want) continue;
      const f = (d - want) / d / 2;
      at[a] += x * f; at[a + 1] += y * f; at[a + 2] += z * f;
      at[b] -= x * f; at[b + 1] -= y * f; at[b + 2] -= z * f;
    }
    for (let j = 0; j < JOINTS; j++) {
      const k = j * 3, r = SIZE[j] * size;
      const floor = ground(at[k], at[k + 2]);
      for (const v of vans) {
        // A van drives over whoever lies flat.
        const up = at[k + 1] - v.y;
        if (up < 0.4 || up > 2.4) continue;
        const fx = Math.sin(v.heading), fz = Math.cos(v.heading), dx = at[k] - v.x, dz = at[k + 2] - v.z, along = Math.max(-1.2, Math.min(1.2, dx * fx + dz * fz));
        const ex = dx - fx * along, ez = dz - fz * along, d = Math.hypot(ex, ez), deep = 1 + r - d;
        if (deep <= 0 || d < 1e-6) continue;
        at[k] += (ex / d) * deep;
        at[k + 2] += (ez / d) * deep;
      }
      const w = wall(at[k], at[k + 2], r);
      if (w) {
        at[k] -= w.nx * w.over;
        at[k + 2] -= w.nz * w.over;
        // Drop off the wall with a little bounce.
        const into = (at[k] - old[k]) * w.nx + (at[k + 2] - old[k + 2]) * w.nz;
        if (into > 0) { old[k] += w.nx * into * 1.3; old[k + 2] += w.nz * into * 1.3; }
      }
      const deep = floor + r - at[k + 1];
      if (deep <= 0) continue;
      const fall = old[k + 1] - at[k + 1];
      at[k + 1] += deep;
      old[k + 1] = at[k + 1] - (fall > 1.5 * STEP ? fall * 0.3 : 0);
      // Scrape along the ground, and lie still in the end.
      const vx = at[k] - old[k], vz = at[k + 2] - old[k + 2], v = Math.hypot(vx, vz), keep = v < 0.12 * STEP ? 0 : Math.max(0, 1 - (20 * STEP * STEP) / v) * 0.992;
      old[k] = at[k] - vx * keep;
      old[k + 2] = at[k + 2] - vz * keep;
    }
  }
}
