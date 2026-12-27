import * as THREE from 'three';
import { box, tint } from './geo.ts';

/** Cross-section of the shell: half widths at sill, waist and top, with their heights. */
export type Section = [z: number, sill: number, waist: number, top: number, y0: number, y1: number, y2: number];

export function loft(sections: Section[], color: THREE.ColorRepresentation) {
  const rings = sections.map(([z, sill, waist, top, y0, y1, y2]) => [
    [sill, y0, z], [waist, y1, z], [top, y2, z], [-top, y2, z], [-waist, y1, z], [-sill, y0, z],
  ]);
  const pos: number[] = [];
  const tri = (...p: number[][]) => p.forEach((q) => pos.push(...q));
  for (let i = 0; i + 1 < rings.length; i++) {
    const a = rings[i], b = rings[i + 1];
    for (let j = 0; j < 6; j++) {
      const k = (j + 1) % 6;
      tri(a[j], a[k], b[k]);
      tri(a[j], b[k], b[j]);
    }
  }
  const back = rings[0], front = rings[rings.length - 1];
  for (let j = 1; j < 5; j++) {
    tri(back[0], back[j + 1], back[j]);
    tri(front[0], front[j], front[j + 1]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return tint(g, color);
}

export interface Body {
  /** Front pair then rear pair: x, z, radius and width. */
  wheels: { front: Wheel; rear: Wheel };
  /** Height of exhausts, and their distance from the centre. */
  exhaust: [x: number, y: number, z: number];
  /** Exhausts that differ from the usual pair: position and radius. The flame sizes with the radius. */
  pipes?: [x: number, y: number, z: number, r: number][];
  tail?: { x: number; y: number; z: number; w: number; h: number };
  /** Shaped lights drawn instead of the `tail` and `lamp` blocks. */
  tails?: THREE.BufferGeometry[];
  lamps?: THREE.BufferGeometry[];
  lamp?: { x: number; y: number; z: number; w: number; h: number; round?: boolean };
  /** Height of the logo's middle, and the shell options it has to follow. */
  logo?: { y: number; tall: number; up?: number; cap?: boolean };
  paint(base: THREE.Color, dark: THREE.Color, stripe: THREE.ColorRepresentation): THREE.BufferGeometry[];
  trim(): THREE.BufferGeometry[];
  glass: THREE.BufferGeometry[];
  /** Glass that the driver must be visible through. */
  clear?: THREE.BufferGeometry[];
  /** Where the first row of cargo stands on the roof. */
  cargo: { y: number; z: number };
  /** Rack that only shows while there is cargo on it. */
  carrier?: THREE.BufferGeometry[];
  /** Roof opening the driver looks out of. */
  hatch: { y: number; z: number };
  /** Neck of a driver who sits in an open car, which then has no hatch. */
  seat?: { x: number; y: number; z: number };
  /** The vehicle's own rim, without the tyre: tinted, centred at the origin, axle along x. */
  rim?(wheel: Wheel): THREE.BufferGeometry[];
}
export interface Wheel { x: number; z: number; r: number; w: number }

export const BLACK = 0x1b1d21;
export const CHROME = 0xc9ced6;
export const both = (make: (side: number) => THREE.BufferGeometry) => [make(1), make(-1)];

/** Flat window or panel, `lean` tipping its top inwards on the sides or backwards at the front. */
export const sidePane = (s: number, x: number, y: number, z: number, h: number, len: number, lean: number, c: THREE.ColorRepresentation = 0xffffff) =>
  box(0.04, h, len, 0, 0, 0, c).rotateZ(s * lean).translate(s * x, y, z);
export const frontPane = (w: number, h: number, x: number, y: number, z: number, lean: number) =>
  box(w, h, 0.04, 0, 0, 0, 0xffffff).rotateX(-lean).translate(x, y, z);
