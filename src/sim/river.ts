import type { P } from './city.ts';

/** Water across a map. `half` is half its width; `level` is the height of the banks and bridges. */
export class River {
  readonly points: P[] = [];

  /** Runs smoothly through `course`. */
  constructor(course: [x: number, z: number][], readonly half: number, readonly level: number) {
    const at = (i: number) => course[Math.max(0, Math.min(course.length - 1, i))];
    for (let i = 0; i < course.length - 1; i++) {
      const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)], steps = Math.ceil(Math.hypot(c[0] - b[0], c[1] - b[1]) / 25);
      for (let j = 0; j < steps; j++) {
        const t = j / steps, mix = (k: 0 | 1) => 0.5 * (2 * b[k] + (c[k] - a[k]) * t + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * t * t + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * t ** 3);
        this.points.push({ x: mix(0), z: mix(1) });
      }
    }
    const [x, z] = course[course.length - 1];
    this.points.push({ x, z });
  }

  /** Metres from the bank, negative over the water. */
  bank(x: number, z: number) {
    let best = Infinity;
    for (let i = 1; i < this.points.length; i++) {
      const a = this.points[i - 1], b = this.points[i], ux = b.x - a.x, uz = b.z - a.z;
      const t = Math.max(0, Math.min(1, ((x - a.x) * ux + (z - a.z) * uz) / (ux * ux + uz * uz)));
      best = Math.min(best, (x - a.x - ux * t) ** 2 + (z - a.z - uz * t) ** 2);
    }
    return Math.sqrt(best) - this.half;
  }

  /** Bring the ground down, or up, to the level of the banks on the way to the water. */
  valley(h: number, x: number, z: number) {
    const t = Math.max(0, Math.min(1, (this.bank(x, z) - 20) / 100));
    return this.level + (h - this.level) * t * t * (3 - 2 * t);
  }
}

/** A round hill, 1 at the top and 0 from `radius` on. */
export const hill = (x: number, z: number, radius: number) => {
  const d = Math.hypot(x, z) / radius;
  return d < 1 ? 0.5 + 0.5 * Math.cos(d * Math.PI) : 0;
};
