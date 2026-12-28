import * as THREE from 'three';
import { TRAM_KINDS } from '../sim/trams.ts';
import { banner } from './environment.ts';
import { box, merge, Quads, tint } from './geo.ts';

/** The front and back of a cab, the rounded corners beside them, and all other walls. */
type Part = 'front' | 'corner' | 'side' | 'back';
/** Outline of a section at one height: half width, how far the front face leans back, and what covers the band above. */
type Level = [y: number, half: number, lean: number, cover: (part: Part) => number | null];
/** Bands are painted in a colour, or glazed where the cover is null. */
interface Shell { paint: Quads; glass: Quads }

/** One section of a tram: solid parts, windows, and lamps that shine at night. */
interface Section { body: THREE.BufferGeometry[]; windows: THREE.BufferGeometry; lamps: THREE.BufferGeometry[]; signs: THREE.Object3D[] }

/**
 * Walls and roof of a section, `length` long about the origin with the front at +z. A cab is round at its end
 * by `nose` metres, and `front` and `back` say which ends have one.
 */
function shell(length: number, levels: Level[], nose: number, front: boolean, back: boolean) {
  const out: Shell = { paint: new Quads(), glass: new Quads() }, half = length / 2;
  const ring = (y: number, w: number, lean: number) => {
    /** One end, from its +x side round to -x. */
    const end = (cab: boolean) => (cab ? [[1, nose], [0.93, nose * 0.38], [0.7, nose * 0.1], [0, 0], [-0.7, nose * 0.1], [-0.93, nose * 0.38], [-1, nose]].map(([x, z], i) => [x * w, half - z - lean * (i === 0 || i === 6 ? 0 : 1)]) : [[w, half], [0, half], [-w, half]]);
    return [...end(front).map(([x, z]) => new THREE.Vector3(x, y, z)), ...end(back).map(([x, z]) => new THREE.Vector3(-x, y, -z))];
  };
  const parts = [...(front ? ['corner', 'front', 'front', 'front', 'front', 'corner'] : ['side', 'side']), 'side', ...(back ? ['corner', 'back', 'back', 'back', 'back', 'corner'] : ['side', 'side']), 'side'] as Part[];
  levels.forEach(([y, w, lean, cover], i) => {
    const next = levels[i + 1], low = ring(y, w, lean);
    if (!next) {
      const top = new THREE.Vector3(0, y + 0.04, 0), color = new THREE.Color(cover('side')!);
      low.forEach((p, k) => out.paint.add(p, low[(k + 1) % low.length], top, top, color, new THREE.Vector3(0, 1, 0)));
      return;
    }
    const high = ring(next[0], next[1], next[2]);
    parts.forEach((part, k) => {
      const j = (k + 1) % low.length, color = cover(part);
      // Seen from outside the outline runs clockwise from above.
      out[color === null ? 'glass' : 'paint'].add(low[j], low[k], high[k], high[j], new THREE.Color(color ?? 0xffffff));
    });
  });
  return { paint: flip(out.paint.build()), glass: flip(out.glass.build()) };
}

/** Make every wall face away from the middle of the section. */
function flip(geo: THREE.BufferGeometry) {
  const p = geo.attributes.position, n = geo.attributes.normal, a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), out = new THREE.Vector3();
  for (let i = 0; i < p.count; i += 3) {
    a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1); c.fromBufferAttribute(p, i + 2);
    out.crossVectors(b.clone().sub(a), c.clone().sub(a)).normalize();
    const mid = a.clone().add(b).add(c).divideScalar(3), facing = Math.abs(out.y) > 0.9 ? out.y : out.x * mid.x + out.z * mid.z;
    if (facing < 0) {
      out.negate();
      p.setXYZ(i + 1, c.x, c.y, c.z);
      p.setXYZ(i + 2, b.x, b.y, b.z);
    }
    for (let k = 0; k < 3; k++) n.setXYZ(i + k, out.x, out.y, out.z);
  }
  return geo;
}

const both = (make: (side: 1 | -1) => THREE.BufferGeometry[]) => [...make(1), ...make(-1)];
const bar = (a: [number, number, number], b: [number, number, number], r: number, color: number) => {
  const from = new THREE.Vector3(...a), way = new THREE.Vector3(...b).sub(from), geo = new THREE.CylinderGeometry(r, r, way.length(), 6);
  geo.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), way.clone().normalize()));
  return tint(geo.translate(from.x + way.x / 2, from.y + way.y / 2, from.z + way.z / 2), color);
};
const disc = (x: number, y: number, z: number, r: number, color: number, deep = 0.08) => tint(new THREE.CylinderGeometry(r, r, deep, 16).rotateX(Math.PI / 2).translate(x, y, z), color);
/** Two axles under the floor, between dark frames. */
const bogie = (z: number) => [
  box(2, 0.34, 2.5, 0, 0.36, z, 0x1b1d20),
  ...[-0.8, 0.8].flatMap((dz) => both((s) => [tint(new THREE.CylinderGeometry(0.33, 0.33, 0.14, 14).rotateZ(Math.PI / 2).translate(s * 0.72, 0.33, z + dz), 0x55585c)])),
];
/** Height of the overhead wire. */
export const WIRE = 5.5;
const skate = (z: number, color: number) => [
  ...[-0.18, 0.18].map((dz) => box(1.5, 0.05, 0.07, 0, WIRE - 0.04, z + dz, 0x2c2f33)),
  ...both((s) => [bar([s * 0.75, WIRE - 0.04, z], [s * 1.02, WIRE - 0.24, z], 0.03, 0x2c2f33), bar([s * 0.45, WIRE - 0.05, z - 0.18], [s * 0.45, WIRE - 0.05, z + 0.18], 0.025, color)]),
];
/** A pantograph with one arm, as on both modern trams. */
const arm = (z: number, roof: number, color: number) => {
  const elbow = roof + (WIRE - roof) * 0.42;
  return [
    box(1.1, 0.12, 1.3, 0, roof + 0.06, z, 0x3a3e43), bar([0, roof + 0.1, z + 0.4], [0, elbow, z - 0.75], 0.065, color),
    ...both((s) => [bar([0, elbow, z - 0.75], [s * 0.42, WIRE - 0.08, z + 0.25], 0.04, color)]), ...skate(z + 0.25, color),
  ];
};
/** The diamond of older trams. */
const diamond = (z: number, roof: number, color: number) => {
  const knee = (roof + WIRE) / 2;
  return [
    ...both((s) => [
      box(0.08, 0.1, 2, s * 0.55, roof + 0.14, z, color), bar([s * 0.55, roof + 0.15, z + 0.35], [s * 0.5, knee, z + 1.15], 0.045, color), bar([s * 0.55, roof + 0.15, z - 0.35], [s * 0.5, knee, z - 1.15], 0.045, color),
      bar([s * 0.5, knee, z + 1.15], [s * 0.38, WIRE - 0.06, z + 0.15], 0.035, color), bar([s * 0.5, knee, z - 1.15], [s * 0.38, WIRE - 0.06, z - 0.15], 0.035, color),
    ]),
    ...[-1.15, 1.15].map((dz) => bar([-0.5, knee, z + dz], [0.5, knee, z + dz], 0.03, color)), ...skate(z, color),
  ];
};
const mirrors = (z: number, y: number, w: number) => both((s) => [bar([s * (w - 0.05), y + 0.35, z], [s * (w + 0.24), y + 0.3, z + 0.12], 0.03, 0x17191c), box(0.12, 0.46, 0.2, s * (w + 0.26), y, z + 0.12, 0x17191c)]);

/** A lit text on the front or, with `back`, the rear of a section. */
function sign(text: string, bg: string, fg: string, w: number, h: number, y: number, z: number, lean: number, night: boolean) {
  const m = banner(text, bg, fg, w, h, true);
  if (!night) (m.material as THREE.MeshLambertMaterial).emissiveIntensity = 0.45;
  m.rotation.x = -lean;
  m.position.set(0, y, z);
  return m;
}

/** Silver and red, low and square-shouldered, with one tall windscreen. */
function t15(i: number, n: number, length: number, night: boolean): Section {
  const silver = 0xc3c9ce, red = 0xd8262c, white = 0xe9ebec, black = 0x14171b, front = i === 0, back = i === n - 1, cab = front || back, half = length / 2;
  const { paint, glass } = shell(length, [
    [0.2, 1.2, 0, (p) => (p === 'side' ? 0x8c5a5c : red)],
    [0.72, 1.25, 0, (p) => (p === 'side' ? 0xa7aeb4 : white)],
    [1.02, 1.25, 0.02, (p) => (p === 'side' ? silver : black)],
    [1.22, 1.25, 0.06, () => null],
    [2.72, 1.2, 0.42, (p) => (p === 'side' ? silver : black)],
    [2.98, 1.15, 0.5, (p) => (p === 'side' ? 0x8f979e : red)],
    [3.16, 0.95, 0.62, () => 0x9aa1a8],
  ], 0.55, front, back);
  const doors = cab ? [0.6, 2.3].map((z) => (front ? -z + 1.4 : z - 1.4)) : [-1.9, 1.9];
  return {
    windows: glass, body: [
      paint, ...bogie(cab ? (front ? 1.4 : -1.4) : 0),
      ...both((s) => [...doors.map((z) => box(0.04, 2.05, 1.25, s * 1.235, 1.75, z, 0x2b3239)), ...doors.map((z) => box(0.05, 2.05, 0.05, s * 1.25, 1.75, z, silver)), box(0.03, 0.1, length - (cab ? 1.4 : 0.2), s * 1.2, 2.82, front ? -0.5 : back ? 0.5 : 0, 0xf2f4f5)]),
      // Boxes with the machinery on the roof
      box(1.6, 0.26, length * 0.5, 0, 3.28, 0, 0x7f878e),
      ...(front ? [...mirrors(half - 0.6, 2.1, 1.25), box(1.5, 0.07, 0.05, 0, 0.58, half + 0.01, black), bar([0.1, 1.2, half - 0.02], [-0.35, 2.1, half - 0.24], 0.02, black)] : []),
      ...(i === 1 ? arm(0, 3.4, 0x4a4038) : []),
    ],
    lamps: [
      ...(front ? both((s) => [disc(s * 0.98, 0.88, half - 0.2, 0.1, 0xfff6d8, 0.2), disc(s * 0.78, 0.88, half - 0.06, 0.08, 0xfff6d8, 0.1), box(0.3, 0.07, 0.06, s * 0.72, 0.5, half - 0.03, 0xfff6d8)]) : []),
      ...(back ? both((s) => [box(0.3, 0.16, 0.12, s * 0.85, 0.88, -half + 0.12, 0xd01818)]) : []),
    ],
    signs: front ? [sign('18  Vozovna Pankrác', '#0b0d10', '#ff7a2a', 1.7, 0.26, 2.56, half - 0.33, 0.24, night)] : [],
  };
}

/** Red below cream, ribbed sides, round lamps, a bumper and a diamond pantograph. */
function k2(i: number, n: number, length: number, night: boolean): Section {
  const red = 0xc8281e, cream = 0xf0dc8c, grey = 0x77736a, front = i === 0, back = i === n - 1, half = length / 2;
  const { paint, glass } = shell(length, [
    [0.3, 1.18, 0.02, () => cream],
    [0.72, 1.23, 0, () => red],
    [1.5, 1.24, 0, () => cream],
    [1.66, 1.23, 0.04, () => null],
    [2.55, 1.2, 0.3, () => cream],
    [2.95, 1.08, 0.36, (p) => (p === 'side' ? grey : cream)],
    [3.14, 0.75, 0.6, () => grey],
  ], 0.75, front, back);
  const middle = front ? -0.3 : 0.3, count = 6, pitch = (length - 1.5) / count, posts = Array.from({ length: count + 1 }, (_, k) => middle + (k - count / 2) * pitch);
  return {
    windows: glass, body: [
      paint, ...bogie(front ? 1.6 : -1.6), ...(front ? bogie(-half + 0.3) : []),
      ...both((s) => [
        ...posts.map((z) => box(0.05, 0.96, 0.16, s * 1.215, 2.1, z, cream)), box(0.04, 0.05, length - 1.5, s * 1.215, 2.35, middle, cream),
        // Ribs along the side
        ...[0.86, 0.98, 1.1, 1.22, 1.34].map((y) => box(0.03, 0.035, length - 1.5, s * 1.245, y, middle, 0xa81f17)),
        box(0.05, 0.5, 0.7, s * 1.25, 1.1, front ? -1.6 : 0, 0x8f1b14),
      ]),
      // Doors, on the right only
      ...[posts[1], posts[4]].map((z) => box(0.05, 1.95, 1.1, -1.235, 1.55, z + pitch / 2, 0x9c2119)), ...[posts[1], posts[4]].flatMap((z) => [-0.27, 0.27].map((d) => box(0.06, 1, 0.42, -1.24, 2, z + pitch / 2 + d, 0x1f262d))),
      ...(front ? [
        box(2.2, 0.14, 0.2, 0, 0.68, half - 0.02, 0xb9bec2), ...both((s) => [disc(s * 0.62, 1.05, half - 0.02, 0.19, 0xb9bec2, 0.12), bar([s * 1.1, 2.8, half - 0.6], [s * 1.42, 2.75, half - 0.4], 0.02, cream), bar([s * 1.42, 2.75, half - 0.4], [s * 1.42, 2.3, half - 0.4], 0.02, cream), box(0.1, 0.4, 0.16, s * 1.42, 2.1, half - 0.4, 0x17191c)]),
        box(0.07, 0.95, 0.06, 0, 2.1, half - 0.14, cream), box(0.75, 0.36, 0.3, 0, 2.86, half - 0.42, 0x2a2d31), bar([0, 0.4, half - 0.3], [0, 0.4, half + 0.12], 0.07, 0x3a3d41), ...diamond(-1, 3.12, 0xe2562a),
      ] : []),
    ],
    lamps: [
      ...(front ? both((s) => [disc(s * 0.62, 1.05, half + 0.02, 0.15, 0xfff6d8, 0.12)]) : []),
      ...(back ? both((s) => [disc(s * 0.85, 1.05, -half + 0.1, 0.1, 0xd01818, 0.16)]) : []),
    ],
    signs: front ? [sign('22', '#1d63b8', '#ffffff', 0.62, 0.3, 2.86, half - 0.26, 0, night)] : [],
  };
}

/** Five short sections: silver cabs with a drooping nose, and red panels between the glass. */
function t14(i: number, n: number, length: number, night: boolean): Section {
  const silver = 0xc9c8c4, red = 0xcb2a28, front = i === 0, back = i === n - 1, cab = front || back, half = length / 2;
  const { paint, glass } = shell(length, [
    [0.22, 1.18, 0.12, (p) => (p === 'side' && !cab ? red : silver)],
    [0.62, 1.24, 0, (p) => (p === 'side' && !cab ? red : silver)],
    [1.36, 1.25, 0.1, (p) => (p === 'corner' ? silver : null)],
    [2.72, 1.18, 0.5, () => silver],
    [3.02, 1, 0.75, () => silver],
    [3.2, 0.7, 1.1, () => 0xb3b2ae],
  ], 0.95, front, back);
  const panels = cab ? [front ? -2.6 : 2.6] : [-half + 0.35, half - 0.35], door = cab ? (front ? -1.4 : 1.4) : length > 5 ? 0 : null;
  return {
    windows: glass, body: [
      paint, ...(i % 2 === 0 ? bogie(cab ? (front ? 0.9 : -0.9) : 0) : []),
      ...both((s) => [
        // Red from floor to roof beside each joint
        ...panels.map((z) => box(0.05, 2.3, cab ? 0.9 : 0.6, s * 1.235, 1.6, z, red)),
        ...(cab ? [box(0.05, 1.4, 1.3, s * 1.225, 2.05, front ? 1.7 : -1.7, silver), box(0.06, 0.72, 0.95, s * 1.23, 2.15, front ? 1.75 : -1.75, 0x232b33)] : []),
        ...(door === null ? [] : [box(0.05, 2.15, 1.3, s * 1.235, 1.65, door, 0x39424a), box(0.06, 2.15, 0.05, s * 1.245, 1.65, door, silver)]),
      ]),
      ...(i % 2 ? [box(1.5, 0.3, length * 0.7, 0, 3.3, 0, 0x8f918f)] : []),
      ...(front ? [...mirrors(half - 0.95, 2, 1.24), box(1.7, 0.03, 0.04, 0, 0.62, half - 0.01, 0x8d8c88), bar([0.55, 1.42, half - 0.14], [0.25, 2.1, half - 0.33], 0.02, 0x17191c)] : []),
      ...(i === 1 ? arm(0, 3.42, 0xd99a1e) : []),
    ],
    lamps: [
      ...(front ? both((s) => [0.8, 1, 1.2].map((y, k) => disc(s * 0.92, y, half - 0.22 - k * 0.02, 0.085, k === 2 ? 0xff9a2a : 0xfff6d8, 0.3))) : []),
      ...(back ? both((s) => [0.85, 1.1].map((y) => disc(s * 0.92, y, -half + 0.24, 0.09, 0xd01818, 0.3))) : []),
    ],
    signs: front ? [sign('10  Sídliště Řepy', '#0b0d10', '#6fe04a', 1.5, 0.26, 2.52, half - 0.42, 0.28, night)] : [],
  };
}

const MODELS = [t15, k2, t14];
/** A black folding wall behind each section but the last. */
const bellows = (length: number, joint: number) => [0, 1, 2].map((k) => box(k % 2 ? 2.2 : 2.02, 2.45, joint / 3 + 0.12, 0, 1.75, -length / 2 - (joint * (k + 0.5)) / 3, 0x24272b));

/** The sections of each of TRAM_KINDS, every one a group centred on its own middle. */
export function buildTram(kind: number, joint: number, night: boolean): THREE.Group[] {
  const { sections } = TRAM_KINDS[kind], paint = new THREE.MeshLambertMaterial({ vertexColors: true });
  // By night the lights are on inside.
  const windows = night ? new THREE.MeshBasicMaterial({ color: 0xe8cf94 }) : new THREE.MeshPhongMaterial({ color: 0x24303b, specular: 0x9fc4dd, shininess: 70 });
  const shine = new THREE.MeshBasicMaterial({ vertexColors: true });
  return sections.map((length, i) => {
    const { body, windows: glass, lamps, signs } = MODELS[kind](i, sections.length, length, night), g = new THREE.Group();
    if (i < sections.length - 1) body.push(...bellows(length, joint));
    const solid = new THREE.Mesh(merge(body), paint);
    solid.castShadow = solid.receiveShadow = true;
    g.add(solid, new THREE.Mesh(glass, windows), ...signs);
    if (lamps.length) g.add(new THREE.Mesh(merge(lamps), shine));
    return g;
  });
}
