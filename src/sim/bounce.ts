import { angleDiff, type Body } from './car.ts';

/** Take out the speed towards a surface whose normal into the wall is (nx, nz). */
export function bounce(c: Body, nx: number, nz: number) {
  const vn = c.vx * nx + c.vz * nz;
  if (vn <= 0) return 0;
  const tx = nz, tz = -nx, vt = (c.vx * tx + c.vz * tz) * (1 - Math.min(0.3, vn * 0.015));
  c.vx = tx * vt - nx * vn * 0.25;
  c.vz = tz * vt - nz * vn * 0.25;
  const dir = Math.sign(vt) || 1, turn = angleDiff(Math.atan2(tx * dir, tz * dir), c.heading);
  if (Math.abs(turn) < Math.PI / 2) c.heading += turn * 0.12;
  c.impact = Math.max(c.impact, vn);
  return vn;
}
