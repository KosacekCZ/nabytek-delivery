import * as THREE from 'three';
import type { Body, Wheel } from './carParts.ts';
import { box, merge, tint } from './geo.ts';

const CHROME = 0xd5dae1, STEEL = 0x9aa1ab, DARK = 0x24272c, GOLD = 0xd9a62e, WOOD = 0xb67a45, WOOD_DARK = 0x7d4d28;

/** A flat round piece on the axle, which runs along x. */
const disc = (r: number, width: number, c: number, sides = 24) => tint(new THREE.CylinderGeometry(r, r, width, sides).rotateZ(Math.PI / 2), c);
/** A tyre with a hole of radius `hole`, so that a rim can lie deeper than its edge. */
const tyre = (r: number, hole: number, w: number) => {
  const outline = [[hole, -w / 2], [r, -w / 2], [r, w / 2], [hole, w / 2], [hole, -w / 2]].map(([x, y]) => new THREE.Vector2(x, y));
  const g = tint(new THREE.LatheGeometry(outline, 36).rotateZ(Math.PI / 2), 0x17181b);
  g.computeVertexNormals();
  return g;
};
/** A ring standing proud of both faces of the wheel. */
const ring = (r: number, thick: number, w: number, c: number) => [1, -1].map((s) => tint(new THREE.TorusGeometry(r, thick, 6, 28).rotateY(Math.PI / 2).translate(s * w / 2, 0, 0), c));
/** `n` copies of a piece round the axle. */
const around = (n: number, make: (i: number) => THREE.BufferGeometry, from = 0) => Array.from({ length: n }, (_, i) => make(i).rotateX(from + (i * Math.PI * 2) / n));
/** A spoke from the hub outwards, going through the whole wheel. `lean` turns it from the straight line to the rim. */
const spoke = (w: number, r: number, wide: number, c: number, lean = 0, from = 0.08) =>
  box(w, r - from, wide, 0, 0, 0, c).translate(0, (r + from) / 2, 0).rotateX(lean);

/** Everything inside the tyre, by style. `r` is the rim's radius and `w` its width over both faces. */
const STYLES: Record<string, (r: number, w: number) => THREE.BufferGeometry[]> = {
  steel: (r, w) => [
    disc(r, w, STEEL), ...ring(r * 0.96, r * 0.07, w, CHROME), ...around(8, () => disc(r * 0.13, w + 0.02, DARK, 10).translate(0, r * 0.66, 0)), disc(r * 0.34, w + 0.05, CHROME, 18),
  ],
  turbine: (r, w) => [
    disc(r, w, DARK), ...around(14, () => box(w + 0.03, r * 0.72, r * 0.1, 0, 0, 0, CHROME).rotateX(0.55).translate(0, r * 0.6, 0)), ...ring(r * 0.97, r * 0.06, w, CHROME), disc(r * 0.24, w + 0.05, STEEL, 16),
  ],
  mesh: (r, w) => [
    disc(r, w, DARK), ...around(12, () => spoke(w + 0.02, r, r * 0.07, GOLD).rotateX(0.2)), ...around(12, () => box(w + 0.03, r * 0.62, r * 0.07, 0, 0, 0, GOLD).rotateX(0.7).translate(0, r * 0.7, 0)),
    ...ring(r * 0.95, r * 0.09, w, GOLD), disc(r * 0.2, w + 0.05, GOLD, 12),
  ],
  star: (r, w) => {
    const shape = new THREE.Shape();
    for (let i = 0; i < 10; i++) {
      const a = (i * Math.PI) / 5, d = i % 2 ? r * 0.44 : r * 0.98;
      if (i) shape.lineTo(Math.sin(a) * d, Math.cos(a) * d);
      else shape.moveTo(0, d);
    }
    const star = new THREE.ExtrudeGeometry(shape, { depth: w + 0.04, bevelEnabled: false }).translate(0, 0, -(w + 0.04) / 2).rotateY(Math.PI / 2);
    return [disc(r, w, DARK), tint(star, 0xf6f3ea), ...ring(r * 0.97, r * 0.06, w, CHROME), disc(r * 0.2, w + 0.08, 0xd92d20, 16)];
  },
  twin: (r, w) => [
    disc(r, w, DARK), ...[-0.17, 0.17].flatMap((a) => around(5, () => spoke(w + 0.03, r, r * 0.12, CHROME), a)), ...ring(r * 0.97, r * 0.05, w, CHROME), disc(r * 0.27, w + 0.05, CHROME, 18),
  ],
  dish: (r, w) => [
    disc(r, w * 0.55, CHROME), ...ring(r * 0.95, r * 0.12, w, CHROME), ...around(6, () => spoke(w * 0.62, r * 0.7, r * 0.2, DARK)), disc(r * 0.22, w * 0.9, GOLD, 6), ...ring(r * 0.72, r * 0.05, w * 0.62, STEEL),
  ],
  blade: (r, w) => [
    disc(r, w, DARK), ...around(3, () => spoke(w + 0.03, r, r * 0.46, 0xeceff3)), ...around(3, () => spoke(w + 0.045, r * 0.94, r * 0.1, 0xd92d20)), ...ring(r * 0.97, r * 0.05, w, 0xeceff3), disc(r * 0.3, w + 0.06, STEEL, 18),
  ],
  // A slatted table top on four legs, from the shop's own range.
  table: (r, w) => [
    disc(r, w, WOOD_DARK), ...[-0.72, -0.43, -0.145, 0.145, 0.43, 0.72].map((z) => box(w + 0.03, 2 * r * Math.sqrt(1 - (Math.abs(z) + 0.13) ** 2), r * 0.24, 0, 0, z * r, WOOD)),
    ...ring(r * 0.96, r * 0.08, w, WOOD), ...around(4, () => disc(r * 0.07, w + 0.06, CHROME, 10).translate(0, r * 0.6, 0), Math.PI / 4),
  ],
};

const standard = (r: number, w: number) => [disc(r, w - 0.015, 0xc9ced6, 12), ...Array.from({ length: 5 }, (_, i) => box(w, r * 0.26, r * 1.74, 0, 0, 0, 0x4b5058).rotateX((i * Math.PI) / 5))];

/** Tyre and rim, with the axle along x. Without a known style it has the vehicle's `own` rim, or the plain one of the vans. */
export function wheelGeometry(wheel: Wheel, style = '', own?: Body['rim']) {
  const { r, w } = wheel;
  const make = STYLES[style];
  // Styled rims are bigger, so that they can be told apart from the driver's seat.
  if (make) return merge([tyre(r, r * 0.74, w), ...make(r * 0.74, w + 0.02)]);
  if (own) return merge([disc(r, w, 0x17181b, 18), ...own(wheel)]);
  return merge([disc(r, w, 0x17181b, 18), ...standard(r * 0.62, w + 0.03)]);
}
