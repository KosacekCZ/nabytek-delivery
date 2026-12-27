import { CAR, TRACK } from './config.ts';
import { buildSlots, type Slot } from './delivery.ts';
import type { MapDef } from './maps.ts';

export interface Sample {
  x: number; z: number;
  /** Unit tangent. The left normal is (tz, -tx). */
  tx: number; tz: number;
  /** Signed curvature, positive turning left. */
  k: number;
  s: number;
}

export interface Projection { index: number; s: number; d: number }

export class Track {
  readonly samples: Sample[];
  readonly length: number;
  readonly step: number;
  private line?: { offset: number[]; curvature: number[] };
  private slotList?: Slot[];

  constructor(readonly map: MapDef) {
    let path = resample(streets(map)).points;
    // Ease the straights into the corners.
    for (let pass = 0; pass < 30; pass++) {
      const m = path.length;
      path = path.map((p, i) => {
        const a = path[(i + m - 1) % m], b = path[(i + 1) % m];
        return { x: (a.x + 2 * p.x + b.x) / 4, z: (a.z + 2 * p.z + b.z) / 4 };
      });
    }
    const { points, length, step } = resample(path);
    const count = points.length;
    this.length = length;
    this.step = step;
    this.samples = points.map((p, i) => ({ ...p, tx: 0, tz: 1, k: 0, s: i * step }));
    for (let i = 0; i < count; i++) {
      const a = this.at(i - 1), b = this.at(i + 1), len = Math.hypot(b.x - a.x, b.z - a.z);
      this.samples[i].tx = (b.x - a.x) / len;
      this.samples[i].tz = (b.z - a.z) / len;
    }
    for (let i = 0; i < count; i++) this.samples[i].k = curvature(this.at(i - 2), this.at(i), this.at(i + 2));

  }

  /** Racing line: lateral offset and curvature for each sample. Solved on first use. */
  get racingLine() {
    if (this.line) return this.line;
    const offset = this.solveRacingLine(), count = offset.length;
    const pts = this.samples.map((p, i) => ({ x: p.x + p.tz * offset[i], z: p.z - p.tx * offset[i] }));
    return (this.line = { offset, curvature: pts.map((p, i) => Math.abs(curvature(pts[(i - 3 + count) % count], p, pts[(i + 3) % count]))) });
  }

  /** Places where furniture appears. */
  get slots() {
    return (this.slotList ??= buildSlots(this));
  }

  /** Signed distance along the track from `from` to `to`, whichever lap each is on. */
  delta(to: number, from: number) {
    return this.wrap(to - from + this.length / 2) - this.length / 2;
  }

  height(x: number, z: number) {
    return this.map.height(x, z);
  }

  at(i: number): Sample {
    const n = this.samples.length;
    return this.samples[((i % n) + n) % n];
  }

  wrap(s: number) {
    return ((s % this.length) + this.length) % this.length;
  }

  /** World pose at distance s along the track and d metres left of centre. */
  pose(s: number, d = 0) {
    const f = this.wrap(s) / this.step;
    const i = Math.floor(f), t = f - i;
    const a = this.at(i), b = this.at(i + 1);
    const tx = a.tx + (b.tx - a.tx) * t, tz = a.tz + (b.tz - a.tz) * t;
    return {
      x: a.x + (b.x - a.x) * t + tz * d,
      z: a.z + (b.z - a.z) * t - tx * d,
      heading: Math.atan2(tx, tz),
    };
  }

  lineOffsetAt(s: number) {
    const f = this.wrap(s) / this.step, i = Math.floor(f), n = this.samples.length;
    const { offset } = this.racingLine, a = offset[i % n], b = offset[(i + 1) % n];
    return a + (b - a) * (f - i);
  }

  /** Nearest centreline point, searched near `hint` so parts of the track that run close can't swap. */
  project(x: number, z: number, hint: number, window = 8): Projection {
    let best = Infinity, index = hint;
    for (let o = -window; o <= window; o++) {
      const p = this.at(hint + o), q = (p.x - x) ** 2 + (p.z - z) ** 2;
      if (q < best) { best = q; index = hint + o; }
    }
    const n = this.samples.length;
    index = ((index % n) + n) % n;
    const p = this.samples[index];
    const dx = x - p.x, dz = z - p.z;
    const along = Math.max(-this.step, Math.min(this.step, dx * p.tx + dz * p.tz));
    return { index, s: this.wrap(p.s + along), d: dx * p.tz - dz * p.tx };
  }

  /** Lateral offsets that minimise bending energy inside the usable width. */
  private solveRacingLine() {
    const n = this.samples.length, stride = 4, m = Math.floor(n / stride);
    const limit = TRACK.halfWidth - CAR.halfWidth - 0.7;
    const base = Array.from({ length: m }, (_, i) => this.at(Math.round((i * n) / m)));
    const o = new Array<number>(m).fill(0);
    const px = base.map((p) => p.x), pz = base.map((p) => p.z);
    for (let iter = 0; iter < 5000; iter++) {
      for (let i = 0; i < m; i++) {
        const a = (i - 2 + m) % m, b = (i - 1 + m) % m, c = (i + 1) % m, d = (i + 2) % m, p = base[i];
        const gx = px[a] - 4 * px[b] + 6 * px[i] - 4 * px[c] + px[d];
        const gz = pz[a] - 4 * pz[b] + 6 * pz[i] - 4 * pz[c] + pz[d];
        o[i] = Math.max(-limit, Math.min(limit, o[i] - (gx * p.tz - gz * p.tx) / 8));
        px[i] = p.x + p.tz * o[i];
        pz[i] = p.z - p.tx * o[i];
      }
    }
    return this.samples.map((_, i) => {
      const f = (i / n) * m, j = Math.floor(f);
      return o[j % m] + (o[(j + 1) % m] - o[j % m]) * (f - j);
    });
  }
}

type P = { x: number; z: number };

/** Straight streets joined by circular corners, starting at the start line. */
function streets({ start, corners, scale }: MapDef): P[] {
  const pts: P[] = [{ x: start[0] * scale, z: start[1] * scale }], n = corners.length;
  corners.forEach(([x, z, r], i) => {
    const prev = corners[(i - 1 + n) % n], next = corners[(i + 1) % n];
    const inLen = Math.hypot(x - prev[0], z - prev[1]), outLen = Math.hypot(next[0] - x, next[1] - z);
    const ax = (x - prev[0]) / inLen, az = (z - prev[1]) / inLen, bx = (next[0] - x) / outLen, bz = (next[1] - z) / outLen;
    const turn = Math.atan2(ax * bz - az * bx, ax * bx + az * bz), cut = r * Math.tan(Math.abs(turn) / 2), side = Math.sign(turn);
    const sx = x - ax * cut, sz = z - az * cut, cx = sx - az * side * r, cz = sz + ax * side * r;
    for (let j = 0; j <= 16; j++) {
      const t = (turn * j) / 16, dx = sx - cx, dz = sz - cz;
      pts.push({ x: (cx + dx * Math.cos(t) - dz * Math.sin(t)) * scale, z: (cz + dx * Math.sin(t) + dz * Math.cos(t)) * scale });
    }
  });
  return pts;
}

/** Evenly spaced points round a closed path. */
function resample(path: P[]) {
  const at = [0];
  for (let i = 1; i <= path.length; i++) {
    const a = path[i - 1], b = path[i % path.length];
    at.push(at[i - 1] + Math.hypot(b.x - a.x, b.z - a.z));
  }
  const length = at[path.length], count = Math.round(length / TRACK.sampleStep), step = length / count;
  const points: P[] = [];
  for (let i = 0, j = 0; i < count; i++) {
    while (at[j + 1] <= i * step) j++;
    const a = path[j], b = path[(j + 1) % path.length], t = (i * step - at[j]) / (at[j + 1] - at[j]);
    points.push({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t });
  }
  return { points, length, step };
}

function curvature(a: P, b: P, c: P) {
  const ux = b.x - a.x, uz = b.z - a.z, vx = c.x - b.x, vz = c.z - b.z;
  const cross = uz * vx - ux * vz;
  return (2 * cross) / (Math.hypot(ux, uz) * Math.hypot(vx, vz) * Math.hypot(c.x - a.x, c.z - a.z));
}
