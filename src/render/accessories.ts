import * as THREE from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { box, merge, tint } from './geo.ts';

/**
 * Hats and glasses for the drivers, in units of the head radius: the middle of the head is the origin and +z the face.
 * Hats are drawn level with their edge at `RIM`, then tilted back. Hair above that line is flattened by `underHat`.
 */
type Parts = THREE.BufferGeometry[];
type V3 = [number, number, number];
const RIM = 0.36, TILT = 0.2;

/** Smooth shading again after points of a tinted part were moved. */
function smooth(g: THREE.BufferGeometry) {
  g.deleteAttribute('normal');
  const joined = mergeVertices(g);
  joined.computeVertexNormals();
  return joined.toNonIndexed();
}

/** Hair under a hat: whatever is above its edge stays within a smooth head. */
export function underHat(hair: THREE.BufferGeometry) {
  const at = hair.attributes.position;
  for (let i = 0; i < at.count; i++) {
    const x = at.getX(i), y = at.getY(i), z = at.getZ(i), out = Math.hypot(x / 0.98, y / 1.07, z / 1.01);
    if (y > RIM - 0.08 + z * TILT && out > 1) at.setXYZ(i, x / out, y / out, z / out);
  }
  return smooth(hair);
}

/** A shape turned round the vertical axis, given as [radius, height] from the bottom up. */
const lathe = (points: [number, number][], color: number, sides = 40) =>
  tint(new THREE.LatheGeometry(points.map(([x, y]) => new THREE.Vector2(x, y)), sides), color);
const ring = (radius: number, y: number, thick: number, color: number) => tint(new THREE.TorusGeometry(radius, thick, 8, 40).rotateX(Math.PI / 2).translate(0, y, 0), color);
/** Rounded crown of a cap or helmet, from its edge to the top. */
const dome = (radius: number, height: number, color: number) =>
  lathe(Array.from({ length: 13 }, (_, i) => { const a = (i / 12) * (Math.PI / 2); return [Math.cos(a) ** 0.8 * radius, RIM + Math.sin(a) * height]; }), color);
/** Peak at the front, bent down at its sides. */
const peak = (radius: number, length: number, color: number) => {
  const g = new THREE.PlaneGeometry(2, 1, 20, 5), at = g.attributes.position;
  for (let i = 0; i < at.count; i++) {
    const u = at.getX(i), v = at.getY(i) + 0.5, a = u * 1.15, x = Math.sin(a) * radius;
    at.setXYZ(i, x, RIM + 0.04 - v * 0.1 - x * x * 0.14, Math.cos(a) * radius + v * length * Math.sqrt(Math.max(0, 1 - u * u)));
  }
  g.computeVertexNormals();
  return tint(g, color);
};

const HATS: Record<string, () => Parts> = {
  cap: () => [
    dome(1.07, 0.9, 0x16285e), peak(1.05, 0.72, 0xffc928), tint(new THREE.SphereGeometry(0.09, 10, 6).scale(1, 0.6, 1).translate(0, RIM + 0.91, 0), 0xffc928),
    // An N on the front.
    ...[-0.13, 0.13].map((x) => tint(new THREE.BoxGeometry(0.075, 0.36, 0.06).rotateX(-0.28).translate(x, RIM + 0.36, 0.985), 0xffffff)),
    tint(new THREE.BoxGeometry(0.075, 0.4, 0.06).rotateZ(0.62).rotateX(-0.28).translate(0, RIM + 0.36, 0.99), 0xffffff),
  ],
  bobble: () => [
    dome(1.09, 0.98, 0xc8202f),
    lathe([[1.08, RIM - 0.14], [1.17, RIM - 0.1], [1.18, RIM + 0.14], [1.09, RIM + 0.18]], 0xf5f4ef),
    lathe([[1.075, RIM + 0.36], [1.1, RIM + 0.4], [1.05, RIM + 0.52], [1.0, RIM + 0.55]], 0xf5f4ef),
    ...Array.from({ length: 22 }, (_, i) => {
      const y = 1 - (2 * i + 1) / 22, a = i * 2.4, r = Math.sqrt(1 - y * y) * 0.17;
      return tint(new THREE.IcosahedronGeometry(0.14, 1).translate(Math.cos(a) * r, RIM + 1.12 + y * 0.17, Math.sin(a) * r), 0xf5f4ef);
    }),
  ],
  hardhat: () => [
    dome(1.1, 0.92, 0xffc21a), peak(1.08, 0.36, 0xffc21a), ring(1.11, RIM + 0.02, 0.045, 0xe5a800),
    ...[-0.3, 0, 0.3].map((x) => tint(new THREE.TorusGeometry(1, 0.055, 6, 30, Math.PI).rotateY(Math.PI / 2).scale(1, 0.96 - x * x * 0.5, 1.06 - x * x * 0.4).translate(x, RIM + 0.01, 0), 0xffd24d)),
  ],
  cowboy: () => {
    const brown = 0x9a6233, crown = lathe([[1.03, RIM], [1.0, RIM + 0.4], [0.9, RIM + 0.85], [0.78, RIM + 0.98], [0.5, RIM + 0.96], [0, RIM + 0.88]], brown);
    const brim = lathe([[1.0, RIM], [1.35, RIM - 0.01], [1.7, RIM + 0.02], [1.74, RIM + 0.05], [1.7, RIM + 0.07], [1.0, RIM + 0.06]], brown, 56);
    // The crown is pinched at the front, the brim turned up at the sides.
    const c = crown.attributes.position, b = brim.attributes.position;
    for (let i = 0; i < c.count; i++) {
      const up = Math.max(0, (c.getY(i) - RIM - 0.4) / 0.6), front = Math.max(0, c.getZ(i));
      c.setX(i, c.getX(i) * (1 - up * front * 0.45));
      c.setY(i, c.getY(i) - up * 0.16 * Math.max(0, 1 - Math.abs(c.getX(i)) / 0.3));
    }
    for (let i = 0; i < b.count; i++) {
      const x = b.getX(i), z = b.getZ(i), out = Math.max(0, Math.hypot(x, z) - 1);
      b.setY(i, b.getY(i) + (x * x - z * z * 0.35) / (x * x + z * z) * out * 0.62);
      b.setX(i, x * (1 - out * 0.12));
    }
    return [smooth(crown), smooth(brim), lathe([[1.045, RIM + 0.05], [1.045, RIM + 0.2]], 0x3c2415), box(0.2, 0.17, 0.05, 0, RIM + 0.13, 1.05, 0xe0b040)];
  },
  tophat: () => [
    lathe([[1.0, RIM], [1.5, RIM + 0.03], [1.54, RIM + 0.07], [1.5, RIM + 0.1], [1.03, RIM + 0.07], [0.99, RIM + 0.7], [1.1, RIM + 1.42], [1.06, RIM + 1.46], [0, RIM + 1.46]], 0x1d1f26),
    lathe([[1.05, RIM + 0.07], [1.02, RIM + 0.34]], 0xb3202c),
  ],
  crown: () => {
    const gold = 0xf2b824, points = 8, at = 0.92;
    const band = new THREE.CylinderGeometry(at + 0.12, at, 0.62, points * 8, 4, true).translate(0, RIM + 0.43, 0), p = band.attributes.position;
    for (let i = 0; i < p.count; i++) {
      // The upper half is stretched into points.
      const y = p.getY(i) - RIM - 0.12, wave = Math.abs(((Math.atan2(p.getX(i), p.getZ(i)) / (Math.PI * 2)) * points + points) % 1 - 0.5) * 2;
      p.setY(i, RIM + 0.12 + y * (0.55 + 0.75 * wave));
    }
    band.computeVertexNormals();
    return [
      tint(band, gold), ring(at + 0.02, RIM + 0.14, 0.055, 0xffd65c), ring(at + 0.05, RIM + 0.4, 0.03, 0xffd65c),
      ...Array.from({ length: points }, (_, i) => {
        const a = (i / points) * Math.PI * 2;
        return [
          tint(new THREE.SphereGeometry(0.075, 10, 8).translate(Math.sin(a) * (at + 0.14), RIM + 0.96, Math.cos(a) * (at + 0.14)), 0xffe08a),
          tint(new THREE.OctahedronGeometry(0.085).translate(Math.sin(a) * (at + 0.06), RIM + 0.27, Math.cos(a) * (at + 0.06)), [0xd3202f, 0x2f6bff][i % 2]),
        ];
      }).flat(),
    ];
  },
  cone: () => {
    const radius = (y: number) => 0.97 - y * 0.46, stripe = (from: number, to: number, color: number) => lathe([[radius(from), RIM + 0.14 + from], [radius(to), RIM + 0.14 + to]], color);
    return [
      box(2.3, 0.12, 2.3, 0, RIM + 0.08, 0, 0xe8501a), stripe(0, 0.4, 0xff6a1f), stripe(0.4, 0.8, 0xffffff), stripe(0.8, 1.15, 0xff6a1f), stripe(1.15, 1.45, 0xffffff),
      stripe(1.45, 1.7, 0xff6a1f), lathe([[radius(1.7), RIM + 1.84], [0, RIM + 1.86]], 0xe8501a),
    ];
  },
  lampshade: () => {
    const shade = new THREE.CylinderGeometry(0.74, 1.3, 1.25, 72, 1, true).translate(0, RIM + 0.6, 0), p = shade.attributes.position;
    // Pleats.
    for (let i = 0; i < p.count; i++) { const k = i % 73 % 2 ? 0.975 : 1; p.setX(i, p.getX(i) * k); p.setZ(i, p.getZ(i) * k); }
    const cloth = shade.toNonIndexed();
    cloth.computeVertexNormals();
    return [
      tint(cloth, 0xf3dfae), ring(1.3, RIM - 0.02, 0.045, 0xb98a3c), ring(0.74, RIM + 1.22, 0.04, 0xb98a3c),
      ...[0, 1, 2].map((i) => tint(new THREE.CylinderGeometry(0.022, 0.022, 0.74, 6).rotateX(Math.PI / 2).translate(0, 0, 0.37).rotateY((i * Math.PI * 2) / 3).translate(0, RIM + 1.22, 0), 0x8a6a34)),
      tint(new THREE.SphereGeometry(0.1, 12, 8).translate(0, RIM + 1.27, 0), 0xb98a3c),
    ];
  },
  // An umbrella on a headband.
  umbrella: () => {
    const panels = 8, colors = [0x2fbf4a, 0x2440a8, 0xf5d020, 0xd3202f], wide = 2.15, top = RIM + 1.5, white = 0xf5f4ef, grey = 0xa7adb5, parts: Parts = [];
    /** A point on a rib, from the top (0) to its tip (1). */
    const rib = (i: number, t: number, under = 0): V3 => {
      const a = ((i - 0.5) / panels) * Math.PI * 2;
      return [Math.sin(a) * wide * t, top - 0.8 * t ** 1.7 - under, Math.cos(a) * wide * t];
    };
    for (let i = 0; i < panels; i++) {
      const g = new THREE.PlaneGeometry(1, 1, 8, 10), at = g.attributes.position;
      for (let k = 0; k < at.count; k++) {
        // Cloth is straight between two ribs, and its edge is cut in a little.
        const u = at.getX(k) + 0.5, t = 0.5 - at.getY(k), cut = t * (1 - 0.32 * u * (1 - u) * t ** 3), a = rib(i, cut), b = rib(i + 1, cut);
        at.setXYZ(k, a[0] + (b[0] - a[0]) * u, a[1], a[2] + (b[2] - a[2]) * u);
      }
      parts.push(smooth(tint(g, colors[i % 4])));
      for (let k = 0; k < 4; k++) parts.push(bar(rib(i, k / 4, 0.025), rib(i, (k + 1) / 4, 0.025), 0.014, grey));
      parts.push(tint(new THREE.SphereGeometry(0.05, 8, 6).translate(...rib(i, 1.01, 0.01)), white));
    }
    parts.push(
      tint(new THREE.CylinderGeometry(0.06, 0.09, 0.24, 12).translate(0, top + 0.1, 0), white), tint(new THREE.SphereGeometry(0.075, 12, 8).translate(0, top + 0.24, 0), white),
      lathe([[1.0, RIM - 0.02], [1.035, RIM], [1.02, RIM + 0.2], [0.985, RIM + 0.22]], white),
    );
    // Four stays hold it up, clipped to the band.
    for (const x of [1, -1]) for (const z of [1, -1]) {
      parts.push(bar([x * 0.71, RIM + 0.1, z * 0.71], [x * 0.3, top - 0.1, z * 0.3], 0.03, grey));
      parts.push(tint(new THREE.BoxGeometry(0.2, 0.26, 0.06).rotateY(Math.atan2(x, z)).translate(x * 0.725, RIM + 0.1, z * 0.725), white));
    }
    return parts;
  },
};

type Outline = [number, number][];
const round = (rx: number, ry: number, power = 1): Outline => Array.from({ length: 32 }, (_, i) => {
  const a = (i / 32) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
  return [Math.sign(c) * Math.abs(c) ** power * rx, Math.sign(s) * Math.abs(s) ** power * ry];
});
const shape = (points: Outline) => new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y)));

/** Two lenses, a bridge and arms back to the ears. `outline` is the left lens as the viewer sees the right one: +x points away from the nose. */
function pair(outline: Outline, frame: number, lens: number | null | [number, number], thick = 0.045, y = 0.1) {
  const parts: Parts = [], AT = 0.335, wide = Math.max(...outline.map(([x]) => x));
  for (const s of [1, -1]) {
    const own: Outline = outline.map(([x, h]) => [x * s, h]), place = (g: THREE.BufferGeometry, z: number) => g.translate(0, 0, z).rotateY(s * 0.24).translate(s * AT, y, 0.96);
    const middle = own.reduce((sum, [x, h]) => [sum[0] + x / own.length, sum[1] + h / own.length], [0, 0]);
    const inner: Outline = own.map(([x, h]) => {
      const dx = x - middle[0], dy = h - middle[1], k = Math.max(0.1, 1 - thick / Math.hypot(dx, dy));
      return [middle[0] + dx * k, middle[1] + dy * k];
    });
    const rim = shape(own);
    rim.holes.push(new THREE.Path(inner.map(([x, h]) => new THREE.Vector2(x, h))));
    parts.push(tint(place(new THREE.ExtrudeGeometry(rim, { depth: 0.06, bevelEnabled: false }), 0), frame));
    if (lens !== null) parts.push(tint(place(new THREE.ShapeGeometry(shape(inner)), 0.03), Array.isArray(lens) ? lens[s > 0 ? 0 : 1] : lens));
    parts.push(bar([s * (AT + wide * 0.96), y + 0.06, 0.985 - wide * 0.24], [s * 0.95, y + 0.03, 0.05], 0.026, frame));
  }
  parts.push(bar([-0.13, y + 0.07, 1.03], [0.13, y + 0.07, 1.03], 0.026, frame));
  return parts;
}
function bar(from: V3, to: V3, r: number, color: number) {
  const a = new THREE.Vector3(...from), d = new THREE.Vector3(...to).sub(a), length = d.length();
  return tint(new THREE.CylinderGeometry(r, r, length, 8).translate(0, length / 2, 0)
    .applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize())).translate(...from), color);
}

const GLASSES: Record<string, () => Parts> = {
  aviator: () => pair(round(0.255, 0.24).map(([x, y]) => [x + (y < 0 ? -y * 0.12 : 0), y < 0 ? y * 1.12 : y * 0.8]), 0xd9a92e, 0x2c3327, 0.03),
  round: () => pair(round(0.22, 0.22), 0xb98a3c, null, 0.035),
  thick: () => pair(round(0.25, 0.2, 0.55), 0x17191e, null, 0.06),
  heart: () => pair(Array.from({ length: 40 }, (_, i): [number, number] => {
    const a = (i / 40) * Math.PI * 2;
    return [Math.sin(a) ** 3 * 0.27, (13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a)) * 0.0165 + 0.03];
  }), 0xf0308c, 0x8c1450),
  star: () => pair(Array.from({ length: 10 }, (_, i): [number, number] => {
    const a = (i / 10) * Math.PI * 2 + Math.PI / 2, r = i % 2 ? 0.17 : 0.32;
    return [Math.cos(a) * r, Math.sin(a) * r];
  }), 0xffc928, 0x5a28a8),
  cinema: () => pair([[-0.2, -0.17], [0.27, -0.17], [0.27, 0.19], [-0.2, 0.19]], 0xf5f4ef, [0x12b8d6, 0xe0202c], 0.05),
  // One big visor held by a strap round the head.
  goggles: () => {
    const visor = (r: number, h: number, wide: number, color: number) => {
      const g = new THREE.CylinderGeometry(r, r, 1, 36, 6, true, -wide, wide * 2), at = g.attributes.position;
      for (let i = 0; i < at.count; i++) {
        const u = Math.atan2(at.getX(i), at.getZ(i)) / wide, edge = Math.max(0, 1 - Math.abs(u) ** 5) ** 0.5, v = at.getY(i) * 2;
        // Lower half is cut out for the nose.
        at.setY(i, 0.12 + v * h * (0.35 + 0.65 * edge) + (v < 0 ? -v * Math.exp(-((u / 0.17) ** 2)) * h * 0.4 : 0));
        at.setX(i, at.getX(i) * 0.93);
      }
      g.computeVertexNormals();
      return tint(g, color);
    };
    return [visor(1.04, 0.31, 0.86, 0xf5f4ef), visor(1.055, 0.24, 0.79, 0xff7a1c), tint(new THREE.CylinderGeometry(1, 1, 0.17, 40, 1, true, 0.7, Math.PI * 2 - 1.4).scale(1.0, 1, 1.05).translate(0, 0.12, 0), 0x1d2740)];
  },
  // Stepped black bar, like a picture with too few pixels.
  pixel: () => {
    const p = 0.095, black = 0x101114, parts: Parts = [box(p * 13, p, 0.07, 0, 0.1 + p * 1.5, 1.0, black)];
    for (const s of [1, -1]) {
      for (const [row, from, to] of [[0, 1, 6], [1, 1, 5], [2, 2, 4]]) parts.push(box((to - from) * p, p, 0.07, s * ((from + to) / 2) * p, 0.1 + p * (0.5 - row), 1.0, black));
      parts.push(bar([s * p * 6.4, 0.1 + p * 1.5, 0.98], [s * 0.95, 0.13, 0.05], 0.035, black));
    }
    // The shine runs the same way on both sides.
    for (const x of [-4.5, 2.5]) for (const [dx, dy] of [[0, 0], [1, 1], [1, 0], [2, 1]]) parts.push(box(p, p, 0.02, (x + dx) * p, 0.1 + p * (0.5 - dy), 1.04, 0xffffff));
    return parts;
  },
};

/** A hat or glasses, by the `model` of a cosmetic. */
export function accessoryGeometry(kind: 'hat' | 'glasses', model: string) {
  const g = merge((kind === 'hat' ? HATS : GLASSES)[model]());
  return kind === 'hat' ? g.scale(1, 1, 1.03).rotateX(-TILT) : g;
}
export const accessoryMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, side: THREE.DoubleSide });

/** On its own, with its middle at the origin. */
export function accessoryModel(kind: 'hat' | 'glasses', model: string, size: number) {
  const mesh = new THREE.Mesh(accessoryGeometry(kind, model).center(), accessoryMaterial);
  mesh.geometry.computeBoundingSphere();
  mesh.scale.setScalar(size / mesh.geometry.boundingSphere!.radius);
  mesh.castShadow = true;
  return mesh;
}
