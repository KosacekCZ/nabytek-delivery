import * as THREE from 'three';
import { CATALOG } from '../sim/catalog.ts';
import { box, merge, tint } from './geo.ts';

type P = [x: number, y: number, z: number];
const OAK = 0xd0a56c, OAK_LINE = 0xa87b47, BLACK = 0x23262b, WHITE = 0xf4f1ea, NAVY = 0x2d4260, GOLD = 0xe3a920, ROPE = 0xb5814f, ROPE_DARK = 0x8f6238, TEAK = 0xc07f42, TEAK_DARK = 0xa3672f;

const both = (make: (side: number) => THREE.BufferGeometry[]) => [...make(1), ...make(-1)];
const range = <T>(n: number, make: (i: number) => T) => Array.from({ length: n }, (_, i) => make(i));

/** Square bar from a to b, `w` wide and `t` thick. */
function bar(a: P, b: P, w: number, c: number, t = w) {
  const from = new THREE.Vector3(...a), to = new THREE.Vector3(...b), dir = to.clone().sub(from), len = dir.length();
  const up = Math.abs(dir.y) > len * 0.99 ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(0, 1, 0);
  const m = new THREE.Matrix4().lookAt(to, from, up).setPosition(from.add(to).multiplyScalar(0.5));
  return tint(new THREE.BoxGeometry(w, t, len).applyMatrix4(m), c);
}
/** Bars through a list of points, overlapping at the corners. */
const path = (points: P[], w: number, c: number) => points.slice(1).map((p, i) => {
  const a = new THREE.Vector3(...points[i]), b = new THREE.Vector3(...p), over = b.clone().sub(a).setLength(w / 2);
  return bar(a.sub(over).toArray(), b.add(over).toArray(), w, c);
});
/** Box with rounded edges across x and y. */
const soft = (w: number, h: number, d: number, x: number, y: number, z: number, c: number) => {
  const s = new THREE.Shape(), r = Math.min(w, h) * 0.28, a = w / 2 - r, b = h / 2 - r;
  s.absarc(a, b, r, 0, Math.PI / 2); s.absarc(-a, b, r, Math.PI / 2, Math.PI); s.absarc(-a, -b, r, Math.PI, Math.PI * 1.5); s.absarc(a, -b, r, Math.PI * 1.5, Math.PI * 2);
  return tint(new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: false, curveSegments: 4 }).translate(x, y, z - d / 2), c);
};
/** Square seat pad with a domed top. */
const cushion = (w: number, h: number, y: number, c: number) => {
  const g = new THREE.BoxGeometry(w, h, w, 6, 1, 6), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) if (p.getY(i) > 0) {
    const u = (p.getX(i) / w) * 2, v = (p.getZ(i) / w) * 2;
    p.setY(i, h / 2 - h * 0.75 * Math.max(u * u, v * v) ** 1.5);
  }
  g.computeVertexNormals();
  return tint(g.translate(0, y + h / 2, 0), c);
};

/** Outline of the stone figure: height, half width, half depth. */
const STONE: P[] = [[0, 0.3, 0.27], [0.05, 0.36, 0.33], [0.15, 0.39, 0.36], [0.34, 0.41, 0.38], [0.64, 0.43, 0.4], [0.8, 0.44, 0.4], [0.9, 0.41, 0.36], [0.95, 0.4, 0.35], [1.04, 0.44, 0.4], [1.32, 0.44, 0.41], [1.5, 0.41, 0.38], [1.63, 0.33, 0.3], [1.69, 0.2, 0.18]];
const ROUND = 2.7;
/** Point on the front of the figure, `out` metres proud of the stone. */
function onStone(x: number, y: number, out = 0): P {
  const i = Math.max(1, STONE.findIndex(([h]) => h >= y)), [y0, w0, d0] = STONE[i - 1], [y1, w1, d1] = STONE[i], k = (y - y0) / (y1 - y0);
  const w = w0 + (w1 - w0) * k, d = d0 + (d1 - d0) * k;
  return [x, y, d * (1 - Math.min(1, Math.abs(x) / w) ** ROUND) ** (1 / ROUND) + out];
}
function stoneBody(c: number) {
  const N = 24, pos: number[] = [], index: number[] = [];
  for (const [y, w, d] of STONE) for (let j = 0; j < N; j++) {
    const a = (j / N) * Math.PI * 2, s = Math.sin(a), q = Math.cos(a), r = (Math.abs(s) ** ROUND + Math.abs(q) ** ROUND) ** (-1 / ROUND);
    pos.push(s * r * w, y, q * r * d);
  }
  for (let i = 0; i + 1 < STONE.length; i++) for (let j = 0; j < N; j++) {
    const a = i * N + j, b = i * N + ((j + 1) % N);
    index.push(a, b, b + N, a, b + N, a + N);
  }
  const top = (STONE.length - 1) * N;
  for (let j = 1; j + 1 < N; j++) index.push(top, top + j, top + j + 1, 0, j + 1, j);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return tint(g, c);
}

/** Folding slatted chair facing +x. */
const foldingChair = () => [
  ...range(6, (i) => box(0.07, 0.035, 0.56, -0.18 + i * 0.09, 0.66, 0, i % 2 ? TEAK : TEAK_DARK)),
  ...range(4, (i) => box(0.035, 0.085, 0.6, -0.27 - i * 0.035, 0.97 + i * 0.115, 0, i % 2 ? TEAK : TEAK_DARK)),
  ...both((s) => [
    bar([-0.39, 1.38, s * 0.22], [-0.17, 0.62, s * 0.22], 0.05, TEAK, 0.06), bar([-0.17, 0.62, s * 0.22], [0.26, 0, s * 0.22], 0.05, TEAK, 0.06),
    bar([0.27, 0.62, s * 0.27], [-0.38, 0, s * 0.27], 0.05, TEAK_DARK, 0.06),
  ]),
  box(0.05, 0.05, 0.5, 0.13, 0.19, 0, TEAK), box(0.05, 0.05, 0.56, -0.2, 0.17, 0, TEAK_DARK),
];

/** Stylised models of real products, about two metres across, resting on y = 0 and facing +z. Thin parts are thickened to read at speed. */
const SHAPES: Record<string, () => THREE.BufferGeometry[]> = {
  console: () => [
    box(2.1, 0.42, 0.7, 0, 1.25, 0, NAVY),
    ...both((s) => [
      box(0.98, 0.32, 0.02, s * 0.51, 1.25, 0.355, 0x1f3049), ...range(13, (i) => box(0.045, 0.29, 0.03, s * 0.51 - 0.444 + i * 0.074, 1.25, 0.37, 0x3a5377)), box(0.26, 0.05, 0.07, s * 0.51, 1.4, 0.39, BLACK),
      box(0.06, 1.04, 0.06, s * 1.01, 0.52, 0.31, BLACK), box(0.06, 1.04, 0.06, s * 1.01, 0.52, -0.31, BLACK), box(0.05, 0.05, 0.6, s * 1.01, 0.36, 0, BLACK),
    ]),
    box(2, 0.05, 0.05, 0, 0.36, 0, BLACK),
  ],
  roundTable: () => [
    tint(new THREE.CylinderGeometry(1.05, 1.05, 0.1, 36).translate(0, 1.46, 0), OAK), tint(new THREE.CylinderGeometry(0.98, 0.98, 0.14, 36).translate(0, 1.34, 0), WHITE),
    ...[-0.75, -0.45, -0.15, 0.15, 0.45, 0.75].map((x) => box(0.018, 0.012, 2 * Math.sqrt(1.02 - x * x), x, 1.514, 0, OAK_LINE)),
    ...range(30, (i) => box(0.035, 1.3, 0.09, 0, 0, 0, WHITE).rotateX(-0.12).translate(0, 0.645, 0.46).rotateY((i / 30) * Math.PI * 2)),
    tint(new THREE.CylinderGeometry(0.5, 0.5, 0.05, 24).translate(0, 0.05, 0), 0xdcd9d0),
  ],
  crossTable: () => [
    box(2.1, 0.1, 1.25, 0, 1.43, 0, OAK), ...[-0.42, -0.14, 0.14, 0.42].map((z) => box(2.08, 0.012, 0.018, 0, 1.483, z, OAK_LINE)), box(0.02, 0.014, 1.23, 0.25, 1.483, 0, OAK_LINE),
    ...range(4, (i) => {
      const a = Math.PI / 4 + (i * Math.PI) / 2, b = a + 2.35;
      return bar([Math.cos(a) * 0.5, 1.38, Math.sin(a) * 0.42], [Math.cos(b) * 0.72, 0.03, Math.sin(b) * 0.6], 0.13, BLACK);
    }),
  ],
  blackStool: () => [
    cushion(0.86, 0.17, 1.3, 0x3a3136), box(0.86, 0.06, 0.86, 0, 1.28, 0, BLACK),
    ...both((s) => [
      ...path([[s * 0.4, 1.26, 0.4], [s * 0.44, 0.03, 0.46], [s * 0.44, 0.03, -0.46], [s * 0.4, 1.26, -0.4], [s * 0.4, 1.5, -0.42], [s * 0.4, 2.1, -0.62]], 0.065, BLACK),
    ]),
    bar([-0.44, 0.34, 0.44], [0.44, 0.34, 0.44], 0.06, BLACK), box(0.92, 0.46, 0.12, 0, 0, 0, 0x3a3136).rotateX(-0.32).translate(0, 1.9, -0.51),
  ],
  kitchenUnit: () => [
    ...both((s) => [box(0.05, 1.55, 1.1, s * 0.475, 0.98, 0, 0xe6e9ea)]), box(0.9, 1.55, 0.05, 0, 0.98, -0.52, 0xdde1e3), box(0.9, 1.2, 1.02, 0, 0.82, 0, 0xc9cfd2), box(0.9, 0.05, 0.12, 0, 1.73, 0.47, 0xe6e9ea),
    box(0.98, 0.36, 0.06, 0, 1.575, 0.58, 0xfdfdfc), box(0.98, 1.17, 0.06, 0, 0.795, 0.58, 0xfdfdfc), box(0.64, 0.045, 0.06, 0, 1.68, 0.63, BLACK), box(0.64, 0.045, 0.06, 0, 1.3, 0.63, BLACK),
    box(0.96, 0.2, 0.05, 0, 0.1, 0.46, 0xeceeee), ...both((s) => [tint(new THREE.CylinderGeometry(0.05, 0.06, 0.22, 8).translate(s * 0.38, 0.11, -0.42), BLACK)]),
  ],
  goldStool: () => {
    const h = 0.46;
    return [
      ...path([[-h, 0.05, -h], [h, 0.05, -h], [h, 0.05, h], [-h, 0.05, h], [-h, 0.05, -h]], 0.1, GOLD), ...path([[-h, 1.35, -h], [h, 1.35, -h], [h, 1.35, h], [-h, 1.35, h], [-h, 1.35, -h]], 0.1, GOLD),
      ...path([[-h, 1.35, -h], [-h, 1.95, -h], [h, 1.95, -h], [h, 1.35, -h]], 0.1, GOLD), ...path([[-h, 0.05, -h], [-h, 1.12, -h], [h, 1.12, -h], [h, 0.05, -h]], 0.1, GOLD),
      ...path([[h, 1.35, h], [h, 0.58, h], [-h, 0.58, h], [-h, 0.05, h]], 0.1, GOLD), ...path([[-h, 1.35, h], [-h, 1.02, h], [-h, 0.92, 0], [h, 0.74, 0], [h, 0.05, 0]], 0.1, GOLD),
      cushion(0.86, 0.2, 1.38, 0x2347a8),
    ];
  },
  ropeChair: () => {
    const N = 16;
    const rail = (i: number, top: boolean): P => {
      const a = (i / N) * Math.PI, s = Math.sin(a);
      return [-0.68 * Math.cos(a), top ? 1.27 + 0.55 * s ** 0.8 : 1.2, 0.48 - 1.05 * s ** 0.75 - (top ? 0.08 * s : 0)];
    };
    return [
      ...range(N, (i) => bar(rail(i, true), rail(i + 1, true), 0.1, i % 2 ? ROPE : 0xbd8a58)), ...range(N, (i) => bar(rail(i, false), rail(i + 1, false), 0.07, ROPE_DARK)),
      ...range(N * 2 - 3, (i) => bar(rail(i / 2 + 1, false), rail(i / 2 + 1, true), 0.035, i % 2 ? ROPE : ROPE_DARK)),
      ...both((s) => [
        tint(new THREE.CylinderGeometry(0.065, 0.04, 1.32, 10).translate(s * 0.68, 0.66, 0.5), BLACK), tint(new THREE.CylinderGeometry(0.055, 0.035, 1.24, 10).translate(s * 0.5, 0.62, -0.44), BLACK),
      ]),
      // Seat woven towards its middle
      ...range(5, (i) => {
        const r = 0.56 - i * 0.11, y = 0.78 - i * 0.012, c = i % 2 ? ROPE_DARK : ROPE;
        return [...both((s) => [box(r * 2, 0.08, 0.11, 0, y, s * (r - 0.055) + 0.03, c), box(0.11, 0.08, r * 2 - 0.22, s * (r - 0.055), y, 0.03, c)])];
      }).flat(),
      bar([-0.66, 0.77, 0.5], [0.66, 0.77, 0.5], 0.13, ROPE),
    ];
  },
  bistroSet: () => [
    ...range(9, (i) => box(0.075, 0.04, 0.7, -0.34 + i * 0.085, 1, 0, i % 2 ? TEAK : TEAK_DARK)), ...both((s) => [
      box(0.72, 0.07, 0.04, 0, 0.95, s * 0.31, TEAK_DARK), bar([-0.3, 0.96, s * 0.26], [0.36, 0, s * 0.26], 0.05, TEAK, 0.07), bar([0.3, 0.96, s * 0.21], [-0.36, 0, s * 0.21], 0.05, TEAK_DARK, 0.07), box(0.05, 0.05, 0.5, s * 0.24, 0.17, 0, TEAK),
    ]),
    ...foldingChair().map((g) => g.translate(-0.82, 0, 0)), ...foldingChair().map((g) => g.rotateY(Math.PI).translate(0.82, 0, 0)),
  ],
  paddedBed: () => [
    box(1.8, 0.62, 2.1, 0, 0.31, 0, 0xc9a77c), box(1.84, 1.4, 0.12, 0, 0.7, -1.1, 0xc9a77c), ...range(5, (i) => box(0.31, 0.66, 0.05, -0.7 + i * 0.35, 1, -1.03, BLACK)),
    ...range(6, (i) => box(0.045, 0.6, 0.05, 0.57 + i * 0.062, 0.31, 1.07, i % 2 ? 0x8a6446 : 0x6e4c33)), box(0.03, 0.62, 0.03, -0.9, 0.31, 1.05, 0x5d5148),
    soft(1.68, 0.3, 1.98, 0, 0.72, 0, 0xfbfaf6), ...range(5, (i) => box(0.02, 0.01, 1.94, -0.56 + i * 0.28, 0.872, 0, 0xd9dde0)), ...range(6, (i) => box(1.46, 0.01, 0.02, 0, 0.872, -0.8 + i * 0.32, 0xd9dde0)),
  ],
  goldSofa: () => {
    const gold = 0xffc21e, deep = 0xd9920a, pale = 0xffe27a;
    return [
      box(2.3, 0.34, 0.95, 0, 0.36, 0, deep), soft(1.02, 0.24, 0.86, -0.53, 0.62, 0.05, gold), soft(1.02, 0.24, 0.86, 0.53, 0.62, 0.05, gold), soft(2.3, 0.86, 0.28, 0, 0.82, -0.42, gold),
      ...both((s) => [soft(0.3, 0.66, 1, s * 1.16, 0.62, 0, gold), box(0.12, 0.2, 0.12, s * 1.05, 0.1, 0.36, pale), box(0.12, 0.2, 0.12, s * 1.05, 0.1, -0.36, pale), soft(0.44, 0.4, 0.16, s * 0.66, 0.92, -0.2, pale)]),
    ];
  },
  mattress: () => [
    soft(1.5, 0.42, 2.1, 0, 0.36, 0, 0xfdfcf8), box(1.52, 0.06, 2.12, 0, 0.36, 0, 0x7fb6dc), ...range(15, (i) => box(0.09, 0.02, 0.09, -0.48 + (i % 3) * 0.48, 0.575, -0.8 + Math.floor(i / 3) * 0.4, 0xb9d6ea)),
  ],
  // 5.5 x 10 x 5.5 cm in stone, scaled up to be visible.
  stoneFigure: () => {
    const LINE = 0xa98a70, groove = (points: [number, number][], w = 0.022) => points.slice(1).flatMap(([x, y], i) => {
      // Short steps, so the line follows the curved stone.
      const [u, v] = points[i], n = Math.ceil(Math.hypot(x - u, y - v) / 0.09), at = (k: number) => onStone(u + ((x - u) * k) / n, v + ((y - v) * k) / n, 0.003);
      return range(n, (k) => bar(at(k), at(k + 1), w, LINE));
    });
    const across = (y: number) => groove([[-0.37, y], [0.37, y]]);
    return [
      stoneBody(0xe6d2be),
      ...both((s) => [
        soft(0.1, 0.24, 0.16, s * 0.45, 1.29, 0, 0xdcc5ae),
        tint(new THREE.CylinderGeometry(0.07, 0.07, 0.04, 14).rotateX(Math.PI / 2).translate(...onStone(s * 0.16, 1.32, -0.012)), LINE), tint(new THREE.CylinderGeometry(0.05, 0.05, 0.05, 14).rotateX(Math.PI / 2).translate(...onStone(s * 0.16, 1.32, -0.01)), 0xeedccb),
        bar(onStone(s * 0.05, 1.43, -0.005), onStone(s * 0.25, 1.42, -0.01), 0.045, 0xdcc5ae),
      ]),
      tint(new THREE.CylinderGeometry(0.05, 0.1, 0.27, 4, 1).rotateY(Math.PI / 4).translate(...onStone(0, 1.27, -0.02)), 0xdcc5ae), ...groove([[-0.11, 1.07], [0, 1.05], [0.11, 1.07]]),
      ...across(0.64), ...across(0.17), ...groove([[-0.36, 0.2], [-0.29, 0.58], [-0.05, 0.2], [0.17, 0.58], [0.36, 0.2]], 0.026),
    ].map((g) => g.scale(1.15, 1.15, 1.15));
  },
};

/** One geometry per CATALOG entry, centred on x/z and resting on y = 0, shared by everything that draws furniture. */
export const furniture = CATALOG.map((p) => {
  const g = merge(SHAPES[p.shape]());
  g.computeBoundingBox();
  const { min, max } = g.boundingBox!;
  g.translate(-(min.x + max.x) / 2, -min.y, -(min.z + max.z) / 2);
  g.computeBoundingBox();
  return g;
});
export const furnitureMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7 });

/** Pieces of furniture on top of each other, two to a layer, as one pile that rests on y = 0. */
export function stack(load: number[], size: number) {
  let top = 0;
  return load.map((kind, i) => {
    const m = new THREE.Mesh(furniture[kind], furnitureMaterial), pair = load.length > 1 && !(i === load.length - 1 && i % 2 === 0), tall = (k: number) => (k < load.length ? furniture[load[k]].boundingBox!.max.y * size : 0);
    m.scale.setScalar(size);
    m.position.set(pair ? (i % 2 ? 0.95 : -0.95) * size : 0, top, 0);
    m.rotation.y = i % 2 ? Math.PI : 0;
    m.castShadow = true;
    if (i % 2) top += Math.max(tall(i), tall(i - 1)) * 0.9;
    return m;
  });
}
