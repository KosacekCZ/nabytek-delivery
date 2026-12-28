import * as THREE from 'three';
import type { Theme } from './themes.ts';
import { box, merge, tint } from './geo.ts';

type Color = number;
const GLASS = 0x35505f, WHITE = 0xf7f2e6, GOLD = 0xe0b040;

/** Collects the parts of a building. Heights are given from the bottom of each part. */
class Pen {
  readonly solid: THREE.BufferGeometry[] = [];
  /** Windows, which shine when the city's lights are on. */
  readonly glass: THREE.BufferGeometry[] = [];

  add(geo: THREE.BufferGeometry, color: Color) { this.solid.push(tint(geo, color)); }
  box(w: number, h: number, d: number, x: number, y: number, z: number, color: Color) { this.solid.push(box(w, h, d, x, y + h / 2, z, color)); }
  pane(w: number, h: number, d: number, x: number, y: number, z: number, color = GLASS) { this.glass.push(box(w, h, d, x, y + h / 2, z, color)); }
  /** Column or cone, `top` and `foot` being its radii. */
  round(top: number, foot: number, h: number, x: number, y: number, z: number, color: Color, sides = 16) {
    this.add(new THREE.CylinderGeometry(top, foot, h, sides).translate(x, y + h / 2, z), color);
  }
  /** Four-sided roof over a square of width `w`. */
  spire(w: number, h: number, x: number, y: number, z: number, color: Color, top = 0) {
    this.add(new THREE.CylinderGeometry(top * Math.SQRT1_2, w * Math.SQRT1_2, h, 4).rotateY(Math.PI / 4).translate(x, y + h / 2, z), color);
  }
  /** Four-sided roof that need not be square. */
  hip(w: number, d: number, h: number, x: number, y: number, z: number, color: Color, top = 0.4) {
    this.add(new THREE.CylinderGeometry(top * Math.SQRT1_2, Math.SQRT1_2, h, 4).rotateY(Math.PI / 4).scale(w, 1, d).translate(x, y + h / 2, z), color);
  }
  dome(r: number, x: number, y: number, z: number, color: Color, tall = 1) {
    this.add(new THREE.SphereGeometry(r, 20, 8, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, tall, 1).translate(x, y, z), color);
  }
  ball(r: number, x: number, y: number, z: number, color: Color) { this.add(new THREE.SphereGeometry(r, 12, 8).translate(x, y, z), color); }
  turned(profile: [r: number, y: number][], x: number, y: number, z: number, color: Color, sides = 16) {
    this.add(new THREE.LatheGeometry(profile.map(([r, h]) => new THREE.Vector2(r, h)), sides).translate(x, y, z), color);
  }
  /** Pitched roof with its gable to the front. */
  gable(w: number, d: number, h: number, x: number, y: number, z: number, color: Color) {
    this.add(new THREE.ExtrudeGeometry(new THREE.Shape([new THREE.Vector2(-w / 2, 0), new THREE.Vector2(w / 2, 0), new THREE.Vector2(0, h)]), { depth: d, bevelEnabled: false }).translate(x, y, z - d / 2), color);
  }
  /** Pitched roof with its ridge along the front. */
  ridge(w: number, d: number, h: number, x: number, y: number, z: number, color: Color) {
    this.add(new THREE.ExtrudeGeometry(new THREE.Shape([new THREE.Vector2(-d / 2, 0), new THREE.Vector2(d / 2, 0), new THREE.Vector2(0, h)]), { depth: w, bevelEnabled: false }).translate(0, 0, -w / 2).rotateY(Math.PI / 2).translate(x, y, z), color);
  }
  beam(r: number, a: [number, number, number], b: [number, number, number], color: Color, sides = 6) {
    const from = new THREE.Vector3(...a), way = new THREE.Vector3(...b).sub(from), q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), way.clone().normalize());
    this.add(new THREE.CylinderGeometry(r, r, way.length(), sides).applyQuaternion(q).translate(...from.addScaledVector(way, 0.5).toArray()), color);
  }
  /** Rows of windows on a front that faces +z, or the way it is `turn`ed round the origin. */
  windows(across: number, up: number, width: number, y: number, floor: number, front: number, w: number, h: number, { x = 0, turn = 0, arch = false, frame = WHITE }: { x?: number; turn?: number; arch?: boolean; frame?: Color } = {}) {
    for (let i = 0; i < across; i++) for (let j = 0; j < up; j++) {
      const at = x + (across > 1 ? (i / (across - 1) - 0.5) * width : 0), low = y + j * floor, turned = (g: THREE.BufferGeometry) => g.rotateY(turn);
      this.solid.push(turned(box(w + 0.5, h + 0.5, 0.16, at, low + h / 2, front, frame)));
      this.glass.push(turned(box(w, h, 0.16, at, low + h / 2, front + 0.08, GLASS)));
      if (!arch) continue;
      const half = (r: number, z: number) => new THREE.CylinderGeometry(r, r, 0.16, 14, 1, false, Math.PI / 2, Math.PI).rotateX(Math.PI / 2).translate(at, low + h, z);
      this.solid.push(turned(tint(half(w / 2 + 0.25, front), frame)));
      this.glass.push(turned(tint(half(w / 2, front + 0.08), GLASS)));
    }
  }
  clock(r: number, x: number, y: number, z: number, turn = 0) {
    const put = (g: THREE.BufferGeometry, c: Color) => this.solid.push(tint(g, c).translate(x, y, z).rotateY(turn));
    put(new THREE.CylinderGeometry(r * 1.12, r * 1.12, 0.2, 24).rotateX(Math.PI / 2), 0x2a2d33);
    put(new THREE.CylinderGeometry(r, r, 0.2, 24).rotateX(Math.PI / 2).translate(0, 0, 0.06), WHITE);
    put(new THREE.BoxGeometry(r * 0.14, r * 0.85, 0.1).translate(0, r * 0.38, 0).rotateZ(-0.6).translate(0, 0, 0.2), 0x17181b);
    put(new THREE.BoxGeometry(r * 0.16, r * 0.6, 0.1).translate(0, r * 0.25, 0).rotateZ(1).translate(0, 0, 0.2), 0x17181b);
  }
  battlements(w: number, d: number, x: number, y: number, z: number, color: Color) {
    const nx = Math.round(w / 2), nz = Math.round(d / 2);
    for (let i = 0; i < nx; i++) for (const s of [1, -1]) this.box(w / nx / 2, 1, 0.7, x + ((i + 0.5) / nx - 0.5) * w, y, z + s * (d / 2 - 0.35), color);
    for (let i = 0; i < nz; i++) for (const s of [1, -1]) this.box(0.7, 1, d / nz / 2, x + s * (w / 2 - 0.35), y, z + ((i + 0.5) / nz - 0.5) * d, color);
  }
}

const CORNERS = [[1, 1], [1, -1], [-1, 1], [-1, -1]] as const;

/** Tall Gothic roof with a small spire on each corner. */
function gothic(p: Pen, w: number, h: number, x: number, y: number, z: number, slate: Color) {
  p.box(w + 0.8, 0.7, w + 0.8, x, y, z, slate);
  p.spire(w * 0.86, h, x, y + 0.7, z, slate);
  for (const [a, b] of CORNERS) {
    p.round(w * 0.1, w * 0.1, h * 0.16, x + a * w * 0.42, y + 0.7, z + b * w * 0.42, slate, 8);
    p.round(0, w * 0.15, h * 0.42, x + a * w * 0.42, y + 0.7 + h * 0.16, z + b * w * 0.42, slate, 8);
    p.round(0, w * 0.09, h * 0.24, x + a * w * 0.18, y + h * 0.5, z + b * w * 0.18, slate, 8);
  }
  p.ball(0.3, x, y + h + 0.8, z, GOLD);
}

export interface Sight {
  /** Width along the street and depth, in metres. The front faces +z and the origin is the middle of the lot. */
  w: number; d: number;
  build(p: Pen): void;
}

/** Famous buildings that stand among the houses, much simplified and smaller than the real ones. */
export const SIGHTS: Record<string, Sight> = {
  // Where whoever gets out of police custody is let go in Mayhem. Not a famous one.
  hospital: { w: 24, d: 16, build(p) {
    const wall = 0xf4f6f7, band = 0x2f7fc4, red = 0xd92b2b;
    p.box(24, 17, 13, 0, -4, -1.5, wall);
    p.box(24.3, 0.7, 13.3, 0, 13, -1.5, band);
    for (const y of [3.8, 7.1, 10.4]) p.windows(6, 1, 19, y, 0, 5.05, 2.2, 1.7, { frame: 0xdfe5e9 });
    // Entrance under a canopy, with a red cross over it
    p.pane(5.4, 2.8, 0.3, 0, 0, 5.1);
    p.box(8.4, 0.45, 4, 0, 3.1, 6, red);
    for (const s of [1, -1]) p.box(0.3, 7.1, 0.3, s * 3.9, -4, 7.7, 0xb9c2c9);
    p.box(6.4, 5, 0.6, 0, 8.6, 5.2, 0xffffff);
    p.box(1.3, 4, 0.4, 0, 9.1, 5.5, red);
    p.box(4, 1.3, 0.42, 0, 10.45, 5.5, red);
    // Helicopter pad
    p.round(4.6, 4.6, 0.4, 5.5, 13.7, -1.5, 0x7f8890, 28);
    for (const s of [1, -1]) p.box(0.6, 0.06, 3.4, 5.5 + s * 1.2, 14.1, -1.5, 0xffffff);
    p.box(2.4, 0.06, 0.6, 5.5, 14.1, -1.5, 0xffffff);
    p.box(5, 2.6, 5, -7, 13.7, -3, 0xdfe5e9);
  } },
  // Church of Our Lady before Týn, behind the houses on the square
  tyn: { w: 26, d: 32, build(p) {
    const stone = 0xb8a88c, slate = 0x2e3338;
    p.box(15, 24, 22, 0, -4, -5, stone);
    p.gable(16, 22, 11, 0, 20, -5, slate);
    for (const s of [1, -1]) {
      p.box(7, 40, 7, s * 7, -4, 3, stone);
      for (const y of [18, 27]) p.box(7.5, 0.6, 7.5, s * 7, y, 3, 0xcfc1a6);
      for (const [y, h] of [[20, 5], [29, 4.5]]) { p.windows(1, 1, 0, y, 0, 6.55, 1.5, h, { x: s * 7, arch: true, frame: 0xcfc1a6 }); p.box(7.2, h, 1.4, s * 7, y, 3, 0x33383d); }
      gothic(p, 7, 17, s * 7, 36, 3, slate);
    }
    p.gable(7.4, 1, 10, 0, 23, 6, 0xcfc1a6);
    p.box(1.4, 3.4, 0.4, 0, 25, 6.7, GOLD);
    p.windows(1, 1, 0, 13, 0, 6.2, 3.6, 7, { arch: true, frame: 0xcfc1a6 });
    // Houses with an arcade
    for (const [x, w, color, h] of [[-6.6, 12.4, 0xf1dcae, 10], [6.4, 13, 0xe9b99a, 11]]) {
      p.box(w, h + 3, 8, x, -3, 11.5, color);
      p.windows(4, 2, w - 3, 5, 3, 15.55, 1.1, 1.8, { x });
      for (let i = 0; i < 3; i++) { const at = x + (i - 1) * w * 0.31; p.box(2.6, 2.2, 0.3, at, 0.2, 15.45, 0x3a3430); p.add(new THREE.CylinderGeometry(1.3, 1.3, 0.3, 14, 1, false, Math.PI / 2, Math.PI).rotateX(Math.PI / 2).translate(at, 2.4, 15.45), 0x3a3430); }
      p.ridge(w, 8, 4, x, h, 11.5, 0xb54428);
      for (const s of [1, -1]) { p.box(w * 0.4, 2, 0.7, x + s * w * 0.24, h, 15.3, color); p.gable(w * 0.42, 0.7, 2.6, x + s * w * 0.24, h + 2, 15.3, WHITE); }
    }
  } },
  // Dancing House: a glass tower leaning on a round one
  dancing: { w: 24, d: 18, build(p) {
    const wall = 0xd9d3c4, n = 14, height = 25;
    p.box(13, height + 3, 14, -4.6, -4, -1.5, wall);
    p.round(5.6, 5.6, height + 5, 3.4, -4, 2.6, wall, 28);
    // The windows go up and down along the front
    for (let j = 0; j < 6; j++) for (let i = 0; i < 4; i++) {
      const x = -10 + i * 3.1, y = 3 + j * 3.6 + Math.sin(i * 1.5 + j) * 0.6;
      p.box(2, 2.3, 0.5, x, y - 0.2, 5.6, 0xb9b3a4);
      p.pane(1.5, 1.9, 0.2, x, y, 5.85);
      if (i < 3) p.box(3.1, 0.14, 0.2, x + 1.5, y + 2.4, 5.5, 0xb9b3a4);
    }
    for (let j = 0; j < 7; j++) for (let i = 0; i < 5; i++) {
      const a = -0.7 + i * 0.5, g = box(1.4, 1.8, 0.5, 0, 3 + j * 3.3 + Math.sin(i * 1.4 + j) * 0.5 + 0.9, 5.5, GLASS).rotateY(a).translate(3.4, 0, 2.6);
      p.glass.push(g);
    }
    // The dancer in glass, narrow at the waist
    const lean = (y: number) => 7.6 + 1.2 * Math.cos((y / height) * 3), waist = (y: number) => 2.3 + 1.6 * ((y / height - 0.45) / 0.55) ** 2;
    const skirt = new THREE.LatheGeometry(Array.from({ length: n + 1 }, (_, i) => { const y = 4 + ((height - 4) * i) / n; return new THREE.Vector2(waist(y), y); }), 18), pos = skirt.attributes.position;
    for (let i = 0; i < pos.count; i++) pos.setX(i, pos.getX(i) + lean(pos.getY(i)));
    skirt.computeVertexNormals();
    p.glass.push(tint(skirt.translate(0, 0, 3.6), 0x86b4bd));
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2, at = (y: number): [number, number, number] => [lean(y) + Math.sin(a) * (waist(y) + 0.12), y, 3.6 + Math.cos(a) * (waist(y) + 0.12)];
      for (let k = 0; k < 5; k++) p.beam(0.1, at(4 + k * 4.2), at(8.2 + k * 4.2), 0xe8eef0);
      if (i % 2) p.beam(0.35, [lean(4) + Math.sin(a) * 2.8, -2, 3.6 + Math.cos(a) * 2.8], at(4.2), 0xc9c3b4);
    }
    p.box(5.4, 0.4, 5.4, lean(height), height, 3.6, 0xc3cbd0);
    // The wire head on the round tower
    p.round(5.9, 5.9, 0.6, 3.4, height + 1, 2.6, 0xb9b3a4, 28);
    for (let i = 0; i < 6; i++) p.add(new THREE.TorusGeometry(3, 0.12, 5, 24).rotateX(0.5 * (i % 2)).rotateY((i / 6) * Math.PI).translate(3.4, height + 4.4, 2.6), 0x4b5257);
    p.ball(1.6, 3.4, height + 4.2, 2.6, 0x7d868c);
  } },
  // National Theatre with its golden crown
  theatre: { w: 36, d: 30, build(p) {
    const stone = 0xd8c08f, light = 0xeadbb4, roof = 0x35506e;
    p.box(33, 20, 26, 0, -4, -1.5, stone);
    p.box(34, 0.9, 27, 0, 15.6, -1.5, light);
    p.box(34, 0.6, 27, 0, 5.8, -1.5, light);
    // Loggia of five arches over the entrance
    p.box(23, 18.5, 3, 0, -3, 12.5, light);
    p.windows(5, 1, 17, 0.4, 0, 14.05, 2.2, 3.4, { arch: true, frame: stone });
    p.windows(5, 1, 17, 7.2, 0, 14.05, 2.4, 4, { arch: true, frame: stone });
    for (let i = 0; i < 6; i++) p.round(0.4, 0.45, 7, (i - 2.5) * 3.45, 6.5, 14.3, WHITE, 10);
    p.box(23.6, 1.2, 3.6, 0, 14.4, 12.5, stone);
    for (let i = 0; i < 6; i++) { p.round(0.25, 0.5, 1.9, (i - 2.5) * 3.45, 15.6, 13.6, WHITE, 8); p.ball(0.3, (i - 2.5) * 3.45, 17.7, 13.6, WHITE); }
    for (const s of [1, -1]) {
      p.windows(1, 2, 0, 2, 6.2, 11.55, 1.8, 3.2, { x: s * 14, arch: true, frame: light });
      p.windows(6, 2, 20, 2, 6.2, 16.5, 1.7, 3.2, { turn: s * Math.PI / 2, x: s * 1.5, arch: true, frame: light });
      // Chariots on the corners
      p.box(5, 5, 5, s * 13.6, 15.6, 9, light);
      for (const dx of [-1, 0, 1]) { p.box(0.6, 1.3, 2.2, s * 13.6 + dx, 21.6, 10, 0x3f4a3c); p.box(0.45, 1.5, 0.6, s * 13.6 + dx, 22.4, 11.1, 0x3f4a3c); }
      p.round(0.3, 0.6, 2.8, s * 13.6, 20.6, 8, 0x3f4a3c, 8);
    }
    p.hip(31, 23, 6, 0, 16, -3, roof, 0.86);
    p.hip(26.6, 19.8, 5, 0, 22, -3, roof, 0.62);
    for (let i = 0; i < 7; i++) for (const s of [1, -1]) p.box(0.7, 0.7, 0.4, (i - 3) * 3.6, 18.4, -3 + s * 10.75, GOLD);
    p.box(17.4, 0.8, 13, 0, 26.8, -3, GOLD);
    for (let i = 0; i < 9; i++) for (const s of [1, -1]) p.round(0, 0.35, 1.8, (i - 4) * 2.05, 27.6, -3 + s * 6.1, GOLD, 6);
  } },
  // National Museum at the top of Wenceslas Square
  museum: { w: 50, d: 26, build(p) {
    const stone = 0xd9c9a6, light = 0xeee3c8, roof = 0x3f5a57;
    p.box(46, 19, 16, 0, -4, -4, stone);
    p.box(47, 0.8, 17, 0, 15, -4, light);
    p.box(46.6, 0.6, 16.6, 0, 5.2, -4, light);
    p.ridge(45, 15, 4, 0, 15.8, -4, roof);
    p.windows(5, 2, 13, 1.4, 6, 4.1, 1.7, 3, { x: 13.5, arch: true, frame: light });
    p.windows(5, 2, 13, 1.4, 6, 4.1, 1.7, 3, { x: -13.5, arch: true, frame: light });
    // Portico, tower and golden lantern
    p.box(13, 21, 5, 0, -3, 5, light);
    p.windows(3, 1, 8, 7.4, 0, 7.6, 2, 5, { arch: true, frame: stone });
    p.windows(3, 1, 8, 1.4, 0, 7.6, 1.8, 2.4, { arch: true, frame: stone });
    for (const x of [-5.7, -2, 2, 5.7]) p.round(0.45, 0.55, 9.5, x, 6, 7.9, WHITE, 10);
    p.box(13.6, 1.2, 6, 0, 15.6, 5, stone);
    p.gable(13.6, 5, 4, 0, 16.8, 5, light);
    p.box(10, 12, 10, 0, 15.8, -2.5, stone);
    p.windows(3, 1, 6, 21, 0, 2.55, 1.3, 3.4, { arch: true, frame: light });
    for (const [a, b] of CORNERS) p.round(0, 0.9, 3, a * 4.4, 28, -2.5 + b * 4.4, GOLD, 8);
    p.box(10.8, 0.8, 10.8, 0, 27.6, -2.5, light);
    p.turned([[4.9, 0], [4.8, 2], [4, 4.6], [2.4, 6.6], [1.3, 7.4], [1.3, 10], [1.7, 10.2], [0, 12]], 0, 28.4, -2.5, roof, 4);
    p.turned([[1.8, 0], [1.5, 1], [0.3, 2.4], [0, 4]], 0, 38.4, -2.5, GOLD, 10);
    for (const x of [-20, 20]) { p.box(7, 21, 17.2, x, -4, -4, stone); p.box(7.6, 0.7, 17.8, x, 16.6, -4, light); p.turned([[3.6, 0], [3.4, 2.6], [2, 4.6], [0.7, 5.2], [0.7, 6.6], [0, 8]], x, 17.3, 0, roof, 12); p.windows(2, 2, 3.4, 1.4, 6, 4.7, 1.5, 3, { x, arch: true, frame: light }); }
    // Steps and ramps
    for (let i = 0; i < 5; i++) p.box(16 - i * 0.8, 3.6 + i * 0.35, 1.1, 0, -4, 12 - i, 0xc9b996);
    for (const s of [1, -1]) p.box(12, 4.6, 1.2, s * 14, -4, 9, 0xc9b996);
  } },
  // St Nicholas in the Lesser Town: a green dome beside a slim belfry
  nicholas: { w: 28, d: 30, build(p) {
    const wall = 0xf0dfb4, light = 0xfbf4e0, copper = 0x5fa08a;
    p.box(20, 21, 26, -3, -4, -1, wall);
    p.ridge(20.6, 26, 5, -3, 17, -1, 0xb54428);
    p.box(21, 0.8, 1.6, -3, 16.4, 12, light);
    // Curved front
    p.round(5, 5, 22, -3, -4, 9, light, 24);
    p.gable(9, 1, 4, -3, 18, 12.6, light);
    for (const x of [-11, -7.6, 1.6, 5]) { p.box(1, 17, 0.8, x, -0.5, 12.2, light); p.round(0.2, 0.45, 2, x, 17.2, 12, 0xcfc4a8, 8); }
    p.windows(1, 1, 0, 0.4, 0, 14, 2.4, 3.6, { x: -3, arch: true });
    p.windows(1, 1, 0, 8, 0, 14, 2.2, 4, { x: -3, arch: true });
    p.windows(2, 2, 12.6, 1.4, 7, 12.05, 1.4, 3, { x: -3, arch: true });
    p.round(7.4, 7.4, 9, -3, 17, -4, wall, 24);
    for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; p.glass.push(box(1.5, 4.4, 0.3, 0, 22, 7.35, GLASS).rotateY(a).translate(-3, 0, -4)); p.add(new THREE.BoxGeometry(0.9, 8, 0.8).translate(0, 21.4, 7.5).rotateY(a + Math.PI / 8).translate(-3, 0, -4), light); }
    p.round(8, 8, 0.8, -3, 26, -4, light, 24);
    p.dome(7.6, -3, 26.8, -4, copper, 1.1);
    p.turned([[1.8, 0], [1.7, 3], [2, 3.2], [1.2, 4.6], [0.3, 5.4], [0, 8]], -3, 34.6, -4, copper, 12);
    p.box(6, 34, 6, 10.4, -4, 2, wall);
    for (const y of [9, 19, 29.4]) p.box(6.7, 0.7, 6.7, 10.4, y, 2, light);
    p.windows(1, 2, 0, 12, 10, 5.05, 1.6, 4, { x: 10.4, arch: true });
    p.turned([[3.6, 0], [3.4, 1.4], [2, 3], [1.7, 5.4], [2.1, 5.6], [1, 7.6], [0.25, 8.4], [0, 12]], 10.4, 30.1, 2, copper, 12);
  } },
  // Old Town Hall in Brno, with the crooked pinnacle, the dragon and the wheel
  oldhall: { w: 24, d: 16, build(p) {
    const wall = 0xf3e3bd, stone = 0xb9a98c, copper = 0x5fa08a;
    p.box(23, 15, 13, 0, -4, -1, wall);
    p.ridge(23.4, 13, 5.5, 0, 11, -1, 0xb6552f);
    p.box(23.4, 0.6, 13.5, 0, 10.6, -1, WHITE);
    p.windows(3, 2, 7, 3, 4, 5.55, 1.2, 2, { x: 7 });
    p.windows(2, 2, 3.4, 3, 4, 5.55, 1.2, 2, { x: -9 });
    p.box(7.4, 32, 7.4, -3, -4, 1, wall);
    p.windows(1, 3, 0, 11, 5, 4.75, 1.2, 2.2, { x: -3 });
    p.box(9.4, 0.8, 9.4, -3, 28, 1, stone);
    for (const s of [1, -1]) { p.box(9.4, 1, 0.3, -3, 28.8, 1 + s * 4.5, WHITE); p.box(0.3, 1, 9.4, -3 + s * 4.5, 28.8, 1, WHITE); }
    p.box(5.6, 5, 5.6, -3, 28.5, 1, wall);
    p.clock(1.4, -3, 31.3, 3.9);
    p.turned([[3.9, 0], [3.7, 1.4], [2, 3], [1.4, 3.6], [1.4, 5.8], [1.9, 6], [0.8, 8], [0.2, 8.8], [0, 13]], -3, 33.5, 1, copper, 8);
    for (const [a, b] of CORNERS) { p.round(0.7, 0.7, 2.6, -3 + a * 4, 28.8, 1 + b * 4, wall, 8); p.round(0, 1, 3, -3 + a * 4, 31.4, 1 + b * 4, copper, 8); }
    // Gothic portal, its middle pinnacle bent
    p.box(4.4, 5.2, 0.7, -3, 0, 5.6, stone);
    p.box(2.6, 3.4, 0.4, -3, 0, 5.85, 0x2b2622);
    for (const x of [-2, -1, 1, 2]) { const h = 3.6 - Math.abs(x) * 0.5; p.box(0.5, h, 0.5, -3 + x, 5.2, 5.7, stone); p.spire(0.7, 1.4, -3 + x, 5.2 + h, 5.7, stone); }
    const bent: [number, number][] = [[0, 5.2], [0, 7.4], [0.7, 8.6], [-0.2, 9.8], [0.5, 11.2]];
    for (let i = 1; i < bent.length; i++) p.beam(0.42 - i * 0.05, [-3 + bent[i - 1][0], bent[i - 1][1], 5.9], [-3 + bent[i][0], bent[i][1], 5.9], 0xd9cba9);
    // The dragon is a stuffed crocodile
    p.box(3.4, 0.6, 0.8, 4.4, 1.6, 6.6, 0x4f6b35); p.box(1.3, 0.35, 0.55, 6.6, 1.65, 6.6, 0x5c7a3e); p.box(1.3, 0.2, 0.5, 6.6, 1.35, 6.6, 0x5c7a3e);
    p.add(new THREE.ConeGeometry(0.36, 2.8, 6).rotateZ(Math.PI / 2).translate(1.4, 1.9, 6.6), 0x4f6b35);
    for (const x of [3.3, 5.5]) for (const s of [1, -1]) p.box(0.25, 0.6, 0.25, x, 1.2, 6.6 + s * 0.45, 0x4f6b35);
    for (const x of [3.3, 5.5]) p.beam(0.04, [x, 2.2, 6.6], [x, 4.2, 6.2], 0x3a3430);
    p.add(new THREE.TorusGeometry(1.1, 0.14, 6, 20).translate(9.6, 1.6, 5.8), 0x6b4a2c);
    for (let i = 0; i < 4; i++) p.add(new THREE.BoxGeometry(2.1, 0.12, 0.12).rotateZ((i * Math.PI) / 4).translate(9.6, 1.6, 5.8), 0x6b4a2c);
  } },
  // Villa Tugendhat: white boxes and one long wall of glass
  tugendhat: { w: 34, d: 20, build(p) {
    const white = 0xfaf8f2, steel = 0x3b4148;
    p.box(32, 6, 15, 0, -4, -2, white);
    p.pane(24, 4, 0.3, -3, 2.4, 6.1, 0x54788a);
    p.box(32, 4.6, 14, 0, 2, -2.4, 0xe9e4d8);
    for (let i = 0; i < 9; i++) p.box(0.16, 4.2, 0.4, -15 + i * 3, 2.2, 6.2, steel);
    p.box(32.8, 0.9, 17.4, 0, 6.6, -1.6, white);
    p.box(32.8, 1, 0.2, 0, 7.5, 7, white);
    p.box(11, 4.2, 9, -10, 7.5, -4, white); p.box(9, 4.2, 10, 8, 7.5, -4, white);
    p.box(12, 0.5, 10.4, -10, 11.7, -3.8, white); p.box(26, 0.5, 11, 3, 11.7, -3.8, white);
    p.windows(3, 1, 7, 8.4, 0, 0.55, 2, 2.6, { x: -10, frame: steel }); p.windows(2, 1, 4, 8.4, 0, 1.05, 2.2, 2.6, { x: 8, frame: steel });
    p.glass.push(tint(new THREE.CylinderGeometry(2.4, 2.4, 4.2, 18).translate(0, 9.6, -1), 0xcfe2e4));
    p.box(1.6, 5, 1.6, 4, 11, -6, white);
    // Steps down to the garden, and the bench round the terrace
    for (let i = 0; i < 6; i++) p.box(1, 2.4 - i * 0.4, 3, 11.5 + i, 0, 7.6, 0xd9d4c6);
    p.box(6, 2.4, 3, 8, 0, 7.6, 0xd9d4c6);
    for (let i = 0; i < 4; i++) p.ball(1.1, -14 + i * 4, 0.5, 8.6, 0x6f9a45);
  } },
  // Janáček Theatre: a white screen of slim pillars
  janacek: { w: 42, d: 32, build(p) {
    const white = 0xf4f0e6, grey = 0xc9c6bd;
    p.box(38, 16, 20, 0, -4, -5, 0xe4ded0);
    p.box(22, 11, 12, 0, 12, -8, white);
    p.box(41, 1.8, 26, 0, 12, -2.5, white);
    p.pane(36, 9, 0.3, 0, 2.6, 5.2, 0x4f7384);
    for (let i = 0; i < 15; i++) p.box(0.55, 11, 1.3, (i - 7) * 2.75, 1, 9.6, white);
    p.box(40, 1.2, 15.5, 0, 0, 2.6, grey); p.box(38, 0.4, 5, 0, 6.6, 7.4, white);
    for (let i = 0; i < 4; i++) p.box(24 - i * 1.5, 0.3 + i * 0.3, 0.9, 0, 0, 12.6 - i * 0.8, grey);
    // Fountain
    p.box(26, 1, 0.5, 0, -0.2, 15.6, 0xdcd6c8); p.box(26, 0.7, 2, 0, -0.2, 14.4, 0x58b7d8);
    for (let i = 0; i < 9; i++) p.round(0.05, 0.16, 1.8, (i - 4) * 2.8, 0.5, 14.4, 0xd6efff, 6);
  } },
  // The Red Church
  redchurch: { w: 18, d: 28, build(p) {
    const brick = 0xa63f2b, light = 0xe6d3b5, slate = 0x3f4a50;
    p.box(13, 17, 20, 0, -4, -3, brick);
    p.gable(14.4, 20.6, 10, 0, 13, -3, slate);
    p.gable(13, 0.8, 10.6, 0, 13, 7.2, brick);
    p.box(13.4, 0.6, 20.4, 0, 12.6, -3, light);
    for (const s of [1, -1]) {
      p.windows(4, 1, 14, 3, 0, 6.55, 1.4, 6, { turn: s * Math.PI / 2, x: s * 3, arch: true, frame: light });
      for (let i = 0; i < 5; i++) p.box(1.2, 13, 1, s * 7, -2, -12 + i * 4.6, brick);
      p.box(1.4, 18, 1.4, s * 6.4, -2, 7.4, brick); p.spire(1.6, 5, s * 6.4, 16, 7.4, slate);
      p.windows(1, 1, 0, 3, 0, 7.65, 1.3, 5, { x: s * 4.8, arch: true, frame: light });
    }
    p.box(6, 32, 6, 0, -4, 8.6, brick);
    for (const y of [8, 17, 27.4]) p.box(6.6, 0.6, 6.6, 0, y, 8.6, light);
    p.windows(1, 1, 0, 0.3, 0, 11.65, 2.4, 3.6, { arch: true, frame: light });
    p.windows(1, 1, 0, 10, 0, 11.65, 2, 4, { arch: true, frame: light });
    p.windows(2, 1, 2.2, 19.4, 0, 11.65, 1, 5, { arch: true, frame: light });
    for (const [a, b] of CORNERS) p.spire(1.3, 6, a * 2.7, 28, 8.6 + b * 2.7, light);
    p.round(0, 3.5, 21, 0, 28, 8.6, slate, 8);
    p.ball(0.35, 0, 49.2, 8.6, GOLD);
  } },
  // Pavilion A of the exhibition grounds: parabolas in concrete
  pavilion: { w: 38, d: 30, build(p) {
    const concrete = 0xefeae0, bow = (half: number, h: number) => Array.from({ length: 25 }, (_, i) => { const t = i / 12 - 1; return new THREE.Vector2(t * half, h * (1 - t * t)); });
    for (let i = 0; i < 7; i++) {
      const arch = new THREE.Shape([...bow(16, 21), ...bow(14.7, 19.6).reverse()]);
      p.add(new THREE.ExtrudeGeometry(arch, { depth: 1, bevelEnabled: false }).translate(0, 0, -13 + i * 4), concrete);
    }
    p.glass.push(tint(new THREE.ExtrudeGeometry(new THREE.Shape(bow(14.8, 19.7)), { depth: 24, bevelEnabled: false }).translate(0, 0, -12.6), 0x9cc0c8));
    // Steps of the roof, the mullions in front, and the low wings
    for (let i = 0; i < 4; i++) for (const s of [1, -1]) p.box(1.2, 0.5, 25, s * (4.2 + i * 3), 19.6 - ((4.2 + i * 3) / 14.7) ** 2 * 19.6, -0.6, concrete);
    for (let i = -4; i <= 4; i++) { const x = i * 3; p.box(0.25, 19.4 * (1 - (x / 14.7) ** 2), 0.3, x, 0, 11.6, concrete); }
    for (const y of [5, 9.5, 14]) p.box(29 * Math.sqrt(1 - y / 19.7), 0.25, 0.3, 0, y, 11.6, concrete);
    for (const s of [1, -1]) { p.box(4.6, 9, 24, s * 16.4, -4, -1, concrete); p.pane(3.4, 2.6, 0.3, s * 16.4, 1.2, 11.1, 0x54788a); }
    p.box(16, 0.6, 4, 0, 3.6, 13, concrete); for (const s of [1, -1]) p.box(0.4, 3.8, 0.4, s * 7.4, 0, 14.4, concrete);
    p.box(34, 4, 28, 0, -3.9, -0.5, 0xcfc9bc);
  } },
  // New City Hall in Ostrava, with the tallest town hall tower in the country
  cityhall: { w: 54, d: 20, build(p) {
    const wall = 0xd9c6a0, base = 0xb3a58c, copper = 0x5fa08a, steel = 0x8d979d;
    p.box(52, 22, 14, 0, -4, -2, wall);
    p.box(52.4, 8, 14.4, 0, -4, -2, base);
    p.box(53, 0.9, 15, 0, 18, -2, WHITE);
    p.windows(7, 4, 18, 5, 3.4, 5.1, 1.5, 2, { x: 16 }); p.windows(7, 4, 18, 5, 3.4, 5.1, 1.5, 2, { x: -16 });
    p.box(16, 20, 4, 0, -3, 6, wall);
    p.windows(4, 3, 10, 6.4, 3.6, 8.05, 1.6, 2.4);
    for (let i = 0; i < 5; i++) { p.box(1, 5.2, 1, (i - 2) * 3.4, 0, 8.6, base); if (i < 4) p.box(2, 3.8, 0.3, (i - 1.5) * 3.4, 0, 8.1, 0x3a3430); }
    p.box(16.6, 0.8, 5.4, 0, 5.2, 6.6, WHITE);
    for (const x of [-5.1, -1.7, 1.7, 5.1]) { p.round(0.3, 0.6, 2.2, x, 17.2, 7, 0x5b6a4a, 8); p.ball(0.35, x, 19.6, 7, 0x5b6a4a); }
    // Tower with the clock and the glazed lookout
    p.box(9, 48, 9, 0, 0, -1, wall);
    for (const [a, b] of CORNERS) p.box(1.4, 30, 1.4, a * 4.4, 18, -1 + b * 4.4, WHITE);
    p.windows(3, 5, 4.6, 20, 4, 3.55, 0.9, 2.4);
    p.solid.push(box(10.4, 7, 10.4, 0, 46, -1, base));
    for (let k = 0; k < 4; k++) {
      const before = p.solid.length;
      p.clock(2.9, 0, 46, 5.2, (k * Math.PI) / 2);
      for (const g of p.solid.slice(before)) g.translate(0, 0, -1);
    }
    p.pane(8.4, 3.6, 8.4, 0, 50, -1, 0x7fb0c0);
    p.box(11, 0.7, 11, 0, 49.6, -1, steel); p.box(11, 0.6, 11, 0, 53.6, -1, copper);
    p.spire(9.6, 6, 0, 54.2, -1, copper, 4.4);
    for (const [a, b] of CORNERS) p.beam(0.22, [a * 2, 60, -1 + b * 2], [a * 0.5, 69, -1 + b * 0.5], copper);
    p.ball(1.2, 0, 69.6, -1, GOLD); p.round(0.08, 0.2, 7, 0, 70, -1, steel, 6);
  } },
  // Cathedral of the Divine Saviour
  saviour: { w: 26, d: 34, build(p) {
    const wall = 0xe3c48d, light = 0xf6ead0, roof = 0x5b4a44;
    p.box(20, 14, 26, 0, -4, -3, wall); p.ridge(20.6, 26, 0.6, 0, 10, -3, roof);
    p.box(12, 22, 27, 0, -4, -3, wall); p.gable(13, 27.4, 5, 0, 18, -3, roof);
    p.gable(12, 0.8, 5, 0, 18, 11, light);
    for (const s of [1, -1]) {
      p.windows(6, 1, 19, 2.4, 0, 10.05, 1.4, 3.4, { turn: s * Math.PI / 2, x: s * 3, arch: true, frame: light });
      p.box(6.2, 34, 6.2, s * 9, -4, 10.4, wall);
      for (const y of [9, 18, 29.4]) p.box(6.9, 0.7, 6.9, s * 9, y, 10.4, light);
      p.windows(1, 1, 0, 2, 0, 13.55, 1.5, 3.4, { x: s * 9, arch: true, frame: light }); p.windows(1, 1, 0, 11, 0, 13.55, 1.5, 3.4, { x: s * 9, arch: true, frame: light });
      p.windows(2, 1, 2.6, 21, 0, 13.55, 1.2, 4.6, { x: s * 9, arch: true, frame: light });
      p.clock(1.1, s * 9, 28.2, 13.6);
      p.spire(7, 9, s * 9, 30, 10.4, 0x5fa08a); p.box(0.2, 2.6, 0.2, s * 9, 38.8, 10.4, GOLD); p.box(1.2, 0.2, 0.2, s * 9, 40.2, 10.4, GOLD);
    }
    p.box(11, 0.7, 1, 0, 9, 11, light);
    p.windows(3, 1, 7, 0.4, 0, 11.1, 1.8, 4, { arch: true, frame: light });
    p.add(new THREE.CylinderGeometry(2.5, 2.5, 0.3, 24).rotateX(Math.PI / 2).translate(0, 14, 10.9), light); p.glass.push(tint(new THREE.CylinderGeometry(2, 2, 0.3, 24).rotateX(Math.PI / 2).translate(0, 14, 11.05), 0x5d86a6));
    for (let i = 0; i < 3; i++) p.box(12 - i, 0.3 + i * 0.3, 1, 0, 0, 14.6 - i, 0xcfc4ae);
  } },
  // Silesian Ostrava Castle
  castle: { w: 40, d: 28, build(p) {
    const stone = 0xa99a86, plaster = 0xe6d6b4, roof = 0x9a4a2c;
    for (const s of [1, -1]) {
      p.box(13, 11, 2, s * 12.6, -4, 11, stone); p.battlements(13, 2, s * 12.6, 7, 11, stone);
      p.box(2, 11, 24, s * 18, -4, -1, stone); p.battlements(2, 24, s * 18, 7, -1, stone);
      p.round(3.6, 4, 17, s * 17, -4, 10, stone, 18); p.round(4.2, 4.2, 1.4, s * 17, 12, 10, plaster, 18); p.round(0, 4.8, 6, s * 17, 13.4, 10, roof, 18);
    }
    p.box(38, 11, 2, 0, -4, -12.6, stone);
    // Gatehouse, and the palace behind it
    p.box(12, 22, 9, 0, -4, 8.4, plaster); p.box(12.6, 7, 9.6, 0, -4, 8.4, stone);
    p.battlements(12.6, 9.6, 0, 18.6, 8.4, plaster); p.box(12.6, 0.8, 9.6, 0, 17.8, 8.4, stone); p.hip(9, 6.4, 6, 0, 18.6, 8.4, roof, 0.3);
    p.box(4, 4.4, 0.5, 0, 0, 13.1, 0x33291f); p.add(new THREE.CylinderGeometry(2, 2, 0.5, 18, 1, false, Math.PI / 2, Math.PI).rotateX(Math.PI / 2).translate(0, 4.4, 13.1), 0x33291f);
    p.windows(3, 1, 7, 9, 0, 12.95, 1.1, 2); p.windows(3, 1, 7, 13.4, 0, 12.95, 1.1, 2);
    p.box(26, 17, 9, 2, -4, -6.4, plaster); p.ridge(26.6, 9, 6, 2, 13, -6.4, roof); p.windows(7, 1, 20, 9, 0, -1.85, 1.2, 2, { x: 2 });
    for (const s of [1, -1]) { p.box(2.4, 3.6, 0.2, s * 9, 1.4, 12.1, s > 0 ? 0x1d4f9c : 0xffc928); p.box(1.2, 1.4, 0.24, s * 9, 2.6, 12.12, WHITE); }
  } },
  // Gong, the hall in the old gasholder of Dolní Vítkovice
  gong: { w: 32, d: 32, build(p) {
    const steel = 0x6f7a82, rust = 0x9a4a2c, dark = 0x3d4046;
    p.round(14, 14, 18, 0, -4, -1, steel, 36);
    p.round(12.6, 12.6, 9, 0, 14, -1, rust, 36);
    p.dome(12.6, 0, 23, -1, 0x85919a, 0.32);
    for (const y of [4, 9, 13.6]) p.round(14.25, 14.25, 0.5, 0, y, -1, dark, 36);
    p.round(12.9, 12.9, 0.5, 0, 22.6, -1, dark, 36);
    for (let i = 0; i < 16; i++) { const a = (i / 16) * Math.PI * 2, x = Math.sin(a) * 14.2, z = -1 + Math.cos(a) * 14.2; p.box(0.5, 27, 0.5, x, -4, z, dark); }
    p.add(new THREE.TorusGeometry(14.2, 0.25, 6, 40).rotateX(Math.PI / 2).translate(0, 23, -1), dark);
    p.box(15, 8.6, 4, 0, -2, 12.6, 0xd9dcd9); p.pane(13, 4.6, 0.3, 0, 0.6, 14.6, 0x5d9db5); p.box(16, 0.7, 5, 0, 6.6, 12.8, 0xe2571f);
    // G O N G
    [...'GONG'].forEach((letter, i) => glyph(p, letter, (i - 1.5) * 3.1, 7.6, 14.9, 0.46, WHITE));
  } },
};

/** Five by seven dots, by rows from the top. */
const FONT: Record<string, string> = {
  A: '01110100011000111111100011000110001', G: '01111100001000010011100011000101111', N: '10001110011010110011100011000110001', O: '01110100011000110001100011000101110',
  R: '11110100011000111110101001001010001', S: '01111100001000001110000010000111110', T: '11111001000010000100001000010000100', V: '10001100011000110001100010101000100', '!': '00100001000010000100001000000000100',
};
function glyph(p: Pen, letter: string, x: number, y: number, z: number, dot: number, color: Color, deep = 0.4) {
  [...FONT[letter]].forEach((on, i) => { if (on === '1') p.box(dot * 1.02, dot * 1.02, deep, x + ((i % 5) - 2) * dot, y + (6 - Math.floor(i / 5)) * dot, z, color); });
}

/** Sights that stand free in a square or a park, within the radius they have in the street plan. */
export const STANDING: Record<string, (p: Pen) => void> = {
  // Old Town Hall tower with the astronomical clock
  orloj(p) {
    const stone = 0xa8987c, light = 0xcdbd9f, blue = 0x2f6fb5, disc = (r: number, y: number, z: number, c: Color) => p.add(new THREE.CylinderGeometry(r, r, 0.2, 28).rotateX(Math.PI / 2).translate(0, y, z), c);
    p.box(8.4, 36, 8.4, 0, -2, 0, stone);
    for (const y of [12.6, 24, 33]) p.box(9, 0.6, 9, 0, y, 0, light);
    for (let k = 0; k < 4; k++) { p.windows(2, 1, 3.2, 15, 0, 4.25, 1.2, 4, { turn: (k * Math.PI) / 2, arch: true, frame: light }); p.windows(2, 1, 3.2, 27, 0, 4.25, 1.2, 3.4, { turn: (k * Math.PI) / 2, arch: true, frame: light }); if (k) p.clock(1.7, 0, 22, 4.3, (k * Math.PI) / 2); }
    gothic(p, 8.4, 13, 0, 34, 0, 0x2e3338);
    // The dials, in a carved frame under a little roof with the windows of the apostles
    p.box(6, 12, 0.8, 0, 0, 4.3, light);
    for (const s of [1, -1]) { p.box(0.6, 12.4, 0.7, s * 3, 0, 4.7, stone); p.spire(0.9, 2.4, s * 3, 12.4, 4.7, stone); }
    disc(2.5, 7, 4.75, GOLD); disc(2.3, 7, 4.8, 0x23262b); disc(1.9, 7, 4.85, blue);
    p.add(new THREE.CylinderGeometry(1.9, 1.9, 0.2, 20, 1, false, -Math.PI / 3 - Math.PI / 2, Math.PI * 0.66).rotateX(Math.PI / 2).translate(0, 7, 4.88), 0xd9702c);
    p.add(new THREE.TorusGeometry(1.1, 0.13, 6, 24).translate(0.35, 7.3, 5), GOLD); p.add(new THREE.BoxGeometry(0.14, 3.6, 0.1).rotateZ(-0.7).translate(0, 7, 5.05), GOLD); disc(0.34, 7, 5, 0x8fc0dd);
    for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; p.box(0.22, 0.22, 0.1, Math.sin(a) * 2.1, 6.89 + Math.cos(a) * 2.1, 4.95, GOLD); }
    disc(2.1, 2.5, 4.75, GOLD); disc(1.85, 2.5, 4.8, 0x3f7f66); disc(1.1, 2.5, 4.86, GOLD); disc(0.7, 2.5, 4.92, 0x7d3b2a);
    p.windows(2, 1, 2, 10, 0, 4.7, 0.9, 1.2, { frame: blue });
    p.gable(6.6, 1.6, 1.6, 0, 12, 4.7, 0x2e3338); p.ball(0.3, 0, 13.9, 4.7, GOLD);
  },
  // Lookout tower on Petřín
  petrin(p) {
    const steel = 0x7a6a5a, reach = (y: number) => 5.4 * (1 - y / 52) ** 1.7 + 1.1, levels = [0, 6, 12, 18, 24, 30, 36, 42], at = (i: number, y: number): [number, number, number] => { const a = (i / 8) * Math.PI * 2 + Math.PI / 8; return [Math.sin(a) * reach(y), y, Math.cos(a) * reach(y)]; };
    p.round(6, 6.2, 2.4, 0, -1.8, 0, 0xc9bda4, 8);
    for (let k = 1; k < levels.length; k++) for (let i = 0; i < 8; i++) {
      p.beam(0.2, at(i, levels[k - 1]), at(i, levels[k]), steel, 4); p.beam(0.1, at(i, levels[k - 1]), at(i + 1, levels[k]), steel, 4);
      p.beam(0.1, at(i + 1, levels[k - 1]), at(i, levels[k]), steel, 4); p.beam(0.12, at(i, levels[k]), at(i + 1, levels[k]), steel, 4);
    }
    p.round(1, 1, 42, 0, 0, 0, 0x8f8172, 10);
    p.round(4.2, 4.2, 0.5, 0, 18, 0, 0x5d5046, 8); p.round(3.4, 2.4, 1, 0, 41, 0, 0x5d5046, 8); p.glass.push(tint(new THREE.CylinderGeometry(3, 3, 2.4, 8).translate(0, 43.2, 0), 0x86a9b5));
    p.round(2, 3.6, 1.4, 0, 44.4, 0, 0x5d5046, 8); p.round(1.4, 1.4, 2, 0, 45.8, 0, 0x8f8172, 8); p.round(0.1, 1.7, 2.4, 0, 47.8, 0, 0x5d5046, 8); p.round(0.06, 0.16, 8, 0, 50, 0, 0xe23222, 6);
  },
  // The Letná metronome. Its arm moves, so `buildArm` makes that.
  metronome(p) {
    p.box(7.4, 3.4, 5.4, 0, -1, 0, 0xc9bda4); p.box(8, 0.5, 6, 0, 2.4, 0, 0xe2d8c2);
    p.add(new THREE.CylinderGeometry(0.35, 1, 9, 4).rotateY(Math.PI / 4).scale(3, 1, 1.2).translate(0, 7.2, -0.7), 0x3d4046);
    p.add(new THREE.CylinderGeometry(0.9, 0.9, 1.6, 16).rotateX(Math.PI / 2).translate(0, 4.4, 0.4), 0x23262b);
  },
  // Margrave Jošt on a horse with very long legs
  jost(p) {
    const steel = 0x6a747c, dark = 0x4b545b;
    p.round(2.4, 2.5, 0.9, 0, -0.5, 0, 0xc9c4b8, 28);
    for (const [x, z, bend] of [[0.55, 1.3, 0.3], [-0.55, 1.5, -0.5], [0.55, -1.5, 0.4], [-0.55, -1.3, -0.3]]) { p.beam(0.2, [x, 0.3, z + bend], [x, 4.4, z], steel, 8); p.beam(0.3, [x, 4.4, z], [x * 0.9, 8.4, z * 0.85], steel, 8); p.box(0.55, 0.4, 0.8, x, 0.3, z + bend, dark); }
    p.add(new THREE.CapsuleGeometry(1, 2.4, 6, 14).rotateX(Math.PI / 2).translate(0, 9, 0), steel);
    p.beam(0.55, [0, 9.4, 1.6], [0, 11.6, 2.8], steel, 10); p.beam(0.4, [0, 11.7, 2.6], [0, 11, 4], steel, 10); p.beam(0.16, [0, 9.4, -2], [0, 7, -2.8], dark);
    p.round(0.5, 0.75, 2, 0, 9.8, -0.2, dark, 12); p.ball(0.42, 0, 12.4, -0.2, steel); p.round(0.05, 0.46, 0.7, 0, 12.5, -0.2, dark, 10);
    for (const s of [1, -1]) p.beam(0.24, [s * 0.7, 10, -0.1], [s * 1.15, 8, 0.5], dark);
    p.beam(0.24, [0.6, 11.4, -0.2], [1.2, 10.6, 0.6], dark); p.beam(0.07, [1.2, 7.4, 0.4], [1.2, 16, 0.9], 0xb9c1c6);
  },
  // The city's own logo
  letters(p) {
    [...'OSTRAVA!!!'].forEach((letter, i) => glyph(p, letter, (i - 4.5) * 2.6 - (i > 6 ? (i - 6) * 1 : 0), 0.1, 0, 0.46, i > 6 ? 0x24b3e8 : 0x0f4c9c, 1.1));
    p.box(24.4, 0.6, 1.8, -0.4, -0.4, 0, WHITE);
  },
};

/** The arm of the metronome, turning at the origin. */
const arm = () => merge([
  tint(new THREE.CylinderGeometry(0.16, 0.42, 21, 8).translate(0, 8.5, 0), 0xd42a2a), tint(new THREE.ConeGeometry(0.3, 2, 8).translate(0, 20, 0), 0xd42a2a), box(1.3, 1.6, 0.7, 0, 6, 0, 0x2a2d33),
]);

const drawn = (theme: Theme) => {
  const solid = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  // Floodlit at night
  if (theme.night) solid.color.setRGB(1.9, 1.6, 1.2);
  else if (theme.lit) solid.color.setRGB(1.4, 1.2, 1);
  const glass = theme.lit ? new THREE.MeshBasicMaterial({ color: theme.night ? 0xf2c070 : 0xd9a868, side: THREE.DoubleSide }) : solid;
  return { solid, glass };
};

/** Puts finished sights into a scene. They share their materials. */
export class SightBuilder {
  private material;
  private arms: THREE.Mesh[] = [];
  constructor(private scene: THREE.Scene, theme: Theme) { this.material = drawn(theme); }

  add(build: (p: Pen) => void, x: number, y: number, z: number, turn: number) {
    const pen = new Pen(), { solid, glass } = this.material;
    build(pen);
    const put = (parts: THREE.BufferGeometry[], material: THREE.Material) => {
      const mesh = new THREE.Mesh(merge(parts.map((g) => { g.deleteAttribute('uv'); return g; })), material);
      mesh.position.set(x, y, z);
      mesh.rotation.y = turn;
      mesh.castShadow = mesh.receiveShadow = true;
      this.scene.add(mesh);
      return mesh;
    };
    if (glass === solid) put([...pen.solid, ...pen.glass], solid);
    else { put(pen.solid, solid); if (pen.glass.length) put(pen.glass, glass); }
    if (build !== STANDING.metronome) return;
    const mesh = put([arm()], solid);
    mesh.position.add(new THREE.Vector3(Math.sin(turn), 0, Math.cos(turn)).multiplyScalar(1.4)).y += 4.4;
    this.arms.push(mesh);
  }

  animate(time: number) {
    for (const a of this.arms) a.rotation.z = Math.sin(time * 1.1) * 0.55;
  }
}
