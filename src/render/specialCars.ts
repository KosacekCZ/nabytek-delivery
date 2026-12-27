import * as THREE from 'three';
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import { BLACK, both, CHROME, type Body, type Wheel } from './carParts.ts';
import { box, tint } from './geo.ts';

type P2 = [number, number];
type Paint = THREE.ColorRepresentation;
const RED = 0xa8101a, DARK = 0x0d0e10, AMBER = 0xf08a1c, LENS = 0xe6e9ec, SEAT = 0x9c1520;

/** Smooth curve through `rows`, sorted by their first value, that never overshoots them. */
function curve(rows: number[][]) {
  const slopes = rows[0].map((_, c) => {
    const d = rows.slice(1).map((r, i) => (r[c] - rows[i][c]) / (r[0] - rows[i][0]));
    return rows.map((_, i) => (i === 0 ? d[0] : i === d.length ? d[i - 1] : d[i - 1] * d[i] <= 0 ? 0 : (2 * d[i - 1] * d[i]) / (d[i - 1] + d[i])));
  });
  return (z: number) => {
    let i = 0;
    while (i < rows.length - 2 && z > rows[i + 1][0]) i++;
    const a = rows[i], b = rows[i + 1], h = b[0] - a[0], t = Math.min(1, Math.max(0, (z - a[0]) / h)), t2 = t * t, t3 = t2 * t;
    return a.map((v, c) => v * (2 * t3 - 3 * t2 + 1) + b[c] * (3 * t2 - 2 * t3) + h * (slopes[c][i] * (t3 - 2 * t2 + t) + slopes[c][i + 1] * (t3 - t2)));
  };
}

/** Round the corners of a polygon by up to `r`. */
function rounded(points: P2[], r: number): P2[] {
  return points.flatMap((p, i) => {
    const toward = (q: P2): P2 => {
      const d = Math.hypot(q[0] - p[0], q[1] - p[1]), k = Math.min(r, d / 2) / d;
      return [p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k];
    };
    const a = toward(points[(i + points.length - 1) % points.length]), b = toward(points[(i + 1) % points.length]);
    return [0, 0.25, 0.5, 0.75, 1].map((t): P2 => [0, 1].map((c) => a[c] * (1 - t) ** 2 + 2 * p[c] * t * (1 - t) + b[c] * t * t) as P2);
  });
}

/**
 * A mirrored shell. `ring` gives half of the cross-section at z, from the sill up to the middle. Panels are
 * thin patches that follow its surface: windows, seams and mouldings.
 */
class Shell {
  constructor(private z0: number, private z1: number, private ring: (z: number) => P2[]) {}

  section(z: number) {
    return this.ring(z);
  }

  /** `inside` colours the strips from that ring point on, between two z. */
  build(color: Paint, steps = 30, inside?: { from: number; z: P2; color: Paint }, cuts: number[] = []) {
    const zs = Array.from({ length: steps + 1 }, (_, i) => this.z0 + ((this.z1 - this.z0) * i) / steps).concat(cuts).sort((a, b) => a - b);
    const rings = zs.map((z) => {
      const half = this.ring(z);
      return [...half.map(([x, y]) => [x, y, z]), ...half.slice().reverse().map(([x, y]) => [-x, y, z])];
    });
    const n = rings[0].length, outer: number[] = [], inner: number[] = [];
    for (let i = 0; i + 1 < rings.length; i++) {
      const a = rings[i], b = rings[i + 1];
      for (let j = 0; j < n; j++) {
        const k = (j + 1) % n, into = inside && zs[i] >= inside.z[0] && zs[i + 1] <= inside.z[1] && j >= inside.from && j < n - 1 - inside.from ? inner : outer;
        into.push(...a[j], ...a[k], ...b[k], ...a[j], ...b[k], ...b[j]);
      }
    }
    for (let j = 1; j + 1 < n; j++) {
      const back = rings[0], front = rings[rings.length - 1];
      outer.push(...back[0], ...back[j + 1], ...back[j], ...front[0], ...front[j], ...front[j + 1]);
    }
    return [solid(outer, color), ...(inside ? [solid(inner, inside.color)] : [])];
  }

  /** Half width at height y. */
  side(z: number, y: number) {
    const r = this.ring(z);
    for (let i = 0; i + 1 < r.length; i++) if (y <= r[i + 1][1]) {
      const t = Math.max(0, (y - r[i][1]) / (r[i + 1][1] - r[i][1] || 1));
      return r[i][0] + (r[i + 1][0] - r[i][0]) * t;
    }
    return r[r.length - 1][0];
  }

  /** Panel on both flanks, from its outline as [z, y]. */
  flank(outline: P2[], color: Paint, lift = 0.014) {
    return both((s) => patch(outline, (z, y) => [s * (this.side(z, y) + lift), y, z], s < 0, color));
  }

  /** Panel on top, from its outline as [z, x], with x = 1 at the edge of the roof. */
  top(outline: P2[], color: Paint, lift = 0.014) {
    return patch(outline, (z, f) => {
      const last = (at: number) => this.ring(at)[this.ring(at).length - 1];
      const [x, y] = last(z), slope = (last(z + 0.01)[1] - last(z - 0.01)[1]) / 0.02, n = Math.hypot(1, slope);
      return [f * x, y + lift / n, z - (lift * slope) / n];
    }, true, color);
  }
}

/** Fill an outline whose every column at a given first coordinate is one interval, laid on `surface`. */
function patch(outline: P2[], surface: (a: number, b: number) => number[], flip: boolean, color: Paint) {
  const as = outline.map((p) => p[0]), lo = Math.min(...as), hi = Math.max(...as), e = 1e-4;
  const cols = [...new Set([lo + e, hi - e, ...as.filter((a) => a > lo + e && a < hi - e), ...Array.from({ length: Math.floor((hi - lo) / 0.07) }, (_, i) => lo + e + i * 0.07)])].sort((a, b) => a - b);
  const span = cols.map((a) => {
    const hits = outline.flatMap((p, i) => {
      const q = outline[(i + 1) % outline.length];
      return (p[0] - a) * (q[0] - a) <= 0 && p[0] !== q[0] ? [p[1] + ((q[1] - p[1]) * (a - p[0])) / (q[0] - p[0])] : [];
    });
    return [Math.min(...hits), Math.max(...hits)];
  });
  const pos: number[] = [], rows = 4;
  for (let i = 0; i + 1 < cols.length; i++) for (let j = 0; j < rows; j++) {
    const at = (c: number, t: number) => surface(cols[c], span[c][0] + ((span[c][1] - span[c][0]) * t) / rows);
    const a = at(i, j), b = at(i + 1, j), c = at(i + 1, j + 1), d = at(i, j + 1);
    pos.push(...(flip ? [...a, ...b, ...c, ...a, ...c, ...d] : [...a, ...c, ...b, ...a, ...d, ...c]));
  }
  return solid(pos, color);
}

/** Smooth-shaded where the surface bends gently. */
function solid(pos: number[], color: Paint) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  return tint(toCreasedNormals(g, 0.55), color);
}

/** Bodywork below the windows. Rows: z, bottom, top, half width, half width of the top. */
function hull(rows: number[][], cockpit?: { from: number; to: number; floor: number }) {
  const at = curve(rows);
  return new Shell(rows[0][0], rows[rows.length - 1][0], (z) => {
    const [, y0, y1, w, wt] = at(z), h = y1 - y0;
    const ring: P2[] = [[w - 0.07, y0], [w - 0.01, y0 + h * 0.16], [w, y0 + h * 0.5], [w - 0.02, y0 + h * 0.7], [w * 0.55 + wt * 0.45, y0 + h * 0.9], [wt, y1]];
    if (cockpit) {
      const open = z > cockpit.from && z < cockpit.to;
      ring.push([wt - 0.07, y1 + 0.005], [wt - 0.09, open ? cockpit.floor : y1 + 0.01]);
    } else ring.push([wt * 0.5, y1 + 0.025]);
    return ring;
  });
}

/** Roof and pillars. Rows: z and height; the sides lean in by `lean` per metre from half width `w` at `base`. */
function cabin(rows: number[][], base: number, w: number, lean: number) {
  const at = curve(rows);
  return new Shell(rows[0][0], rows[rows.length - 1][0], (z) => {
    const y = Math.max(at(z)[1], base + 0.01), c = Math.min(0.07, (y - base) / 2), x = (v: number) => w - lean * (v - base);
    return [[x(base), base], [x(y - c), y - c], [x(y) - c * 0.45, y - c * 0.3], [x(y) - c * 1.3, y]];
  });
}

/** Upright shape in the x-y plane, `d` thick and centred on z. */
const plate = (points: P2[], z: number, d: number, color: Paint) =>
  tint(new THREE.ExtrudeGeometry(new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y))), { depth: d, bevelEnabled: false }).translate(0, 0, z - d / 2), color);
/** Upright shape in the z-y plane, `d` thick and centred on x. */
const fin = (points: P2[], x: number, d: number, color: Paint) =>
  tint(new THREE.ExtrudeGeometry(new THREE.Shape(points.map(([z, y]) => new THREE.Vector2(-z, y))), { depth: d, bevelEnabled: false }).rotateY(Math.PI / 2).translate(x - d / 2, 0, 0), color);
const oval = (x: number, y: number, z: number, w: number, h: number, d: number, color: Paint) =>
  tint(new THREE.SphereGeometry(1, 16, 12).scale(w, h, d).translate(x, y, z), color);
const rod = (from: THREE.Vector3Tuple, to: THREE.Vector3Tuple, r: number, color: Paint) => {
  const a = new THREE.Vector3(...from), d = new THREE.Vector3(...to).sub(a);
  return tint(new THREE.CylinderGeometry(r, r, d.length(), 8).translate(0, d.length() / 2, 0)
    .applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize())).translate(...from), color);
};
/** Thin line along the flank through [z, y] points. */
const seam = (shell: Shell, points: P2[], color: Paint, w = 0.018) => points.slice(1).flatMap(([z, y], i) => {
  const [a, b] = points[i], d = Math.hypot(z - a, y - b), nz = ((y - b) / d) * w * 0.5, ny = ((a - z) / d) * w * 0.5;
  return shell.flank([[a - nz, b - ny], [z - nz, y - ny], [z + nz, y + ny], [a + nz, b + ny]], color, 0.008);
});
/**
 * Tail lights in one piece: from `inner` across the back at z, around the corner and along the flank up to
 * the line from [z, y] `low` to `high`.
 */
const wrapLights = (shell: Shell, back: number, inner: number, low: P2, high: P2) => both((s) => {
  const rows = 8, pos: number[] = [], lift = 0.022;
  const row = (j: number) => {
    const t = j / rows, y = low[1] + (high[1] - low[1]) * t, trim = 0.05 * (2 * t - 1) ** 4;
    const end = low[0] + (high[0] - low[0]) * t - trim, corner = shell.side(back, y);
    const path: P2[] = [[inner + trim * 0.5, back - lift], [corner - 0.02, back - lift], [corner + lift * 0.7, back - lift * 0.4]];
    for (let i = 1; i <= 6; i++) {
      const z = back + ((end - back) * i) / 6;
      path.push([shell.side(z, y) + lift, z]);
    }
    return path.map(([x, z]) => [s * x, y, z]);
  };
  for (let j = 0; j < rows; j++) {
    const a = row(j), b = row(j + 1);
    for (let i = 0; i + 1 < a.length; i++) {
      const [p, q, u, v] = [a[i], a[i + 1], b[i + 1], b[i]];
      pos.push(...(s > 0 ? [...p, ...u, ...q, ...p, ...v, ...u] : [...p, ...q, ...u, ...p, ...u, ...v]));
    }
  }
  return solid(pos, 0xffffff);
});
const mirrors = (x: number, y: number, z: number, color: Paint) => both((s) => oval(s * x, y, z, 0.13, 0.095, 0.075, color));
const handles = (shell: Shell, y: number, zs: number[], color: Paint) =>
  zs.flatMap((z) => shell.flank(rounded([[z - 0.09, y - 0.025], [z + 0.09, y - 0.025], [z + 0.09, y + 0.025], [z - 0.09, y + 0.025]], 0.02), color, 0.025));
/** Blank number plate. */
const numberPlate = (y: number, z: number) => [box(0.6, 0.17, 0.03, 0, y, z, DARK), box(0.56, 0.13, 0.03, 0, y, z - 0.008, 0xf3f4f1)];
/** Lip around the wheel openings. */
const arches = (wheels: Body['wheels'], x: number, color: Paint, width = 0.06, depth = 0.34) => [wheels.front, wheels.rear].flatMap((w) => both((s) => {
  const r = w.r + 0.075, shape = new THREE.Shape();
  shape.absarc(0, 0, r + width, -0.25, Math.PI + 0.25, false);
  shape.absarc(0, 0, r, Math.PI + 0.25, -0.25, true);
  return tint(new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 18 }).rotateY(Math.PI / 2).translate(s * (x + 0.05 - depth / 2) - depth / 2, w.r, w.z), color);
}));
/** Load platform on posts that stand on the bodywork: its height, extent along z, and the foot of each post pair. */
const platform = (y: number, back: number, front: number, posts: P2[]) => [
  ...both((s) => box(0.06, 0.06, front - back, s * 0.72, y - 0.05, (front + back) / 2, BLACK)),
  ...Array.from({ length: 6 }, (_, i) => box(1.44, 0.04, 0.09, 0, y - 0.03, back + 0.05 + ((front - back - 0.1) * i) / 5, BLACK)),
  ...posts.flatMap(([z, foot]) => both((s) => box(0.05, y - 0.05 - foot, 0.05, s * 0.68, (y - 0.05 + foot) / 2, z, BLACK))),
];

const disc = (r: number, w: number, color: Paint, sides = 20) => tint(new THREE.CylinderGeometry(r, r, w, sides).rotateZ(Math.PI / 2), color);
/** Ring on both faces of a wheel. */
const band = (r: number, tube: number, x: number, color: Paint) => both((s) => tint(new THREE.TorusGeometry(r, tube, 6, 24).rotateY(Math.PI / 2).translate(s * x, 0, 0), color));
/** Rim with `n` spokes, `inner` and `outer` wide at their ends, and swept by `twist` radians. */
function spokes({ r, w }: Wheel, n: number, inner: number, outer: number, color: Paint, { hub = 0.2, twist = 0, behind = 0x25282d as Paint } = {}) {
  const R = r * 0.7, parts = [disc(R, w + 0.004, 0x25282d), disc(R * 0.55, w + 0.01, behind), ...band(R, r * 0.05, w / 2, color), disc(R * hub * 1.3, w + 0.05, color, 12)];
  for (let i = 0; i < n; i++) {
    const at = (radius: number, off: number, turn: number): P2 => [Math.cos(turn) * radius - Math.sin(turn) * off, Math.sin(turn) * radius + Math.cos(turn) * off];
    const outline = [at(R * hub, -inner * r, 0), at(R, -outer * r, twist), at(R, outer * r, twist), at(R * hub, inner * r, 0)];
    parts.push(fin(outline, 0, w + 0.036, color).rotateX((i * Math.PI * 2) / n));
  }
  return parts;
}

const wheels = (front: number, rear: number, r: number, w = 0.28, x = 0.9): Body['wheels'] => ({ front: { x, z: front, r, w }, rear: { x, z: rear, r, w } });

/** Red coupe: a wedge with a falling beltline, teardrop windows, a bonnet scoop, a tall wing and white star rims. */
function coupe(): Body {
  const on = wheels(1.29, -1.45, 0.37, 0.27);
  const low = hull([
    [-2.1, 0.5, 1.09, 0.88, 0.72], [-2.0, 0.35, 1.155, 0.94, 0.78], [-1.66, 0.28, 1.18, 0.985, 0.82], [-1.0, 0.25, 1.13, 1.0, 0.86], [-0.5, 0.25, 1.08, 0.99, 0.86],
    [0.5, 0.25, 0.99, 0.985, 0.85], [1.0, 0.25, 1.0, 0.985, 0.8], [1.3, 0.25, 0.99, 0.99, 0.74], [1.6, 0.26, 0.94, 0.98, 0.7], [1.85, 0.28, 0.84, 0.94, 0.62],
    [2.04, 0.26, 0.72, 0.88, 0.54], [2.15, 0.26, 0.63, 0.79, 0.46], [2.2, 0.28, 0.57, 0.7, 0.4],
  ]);
  const bumper = hull([[-2.2, 0.42, 0.79, 0.84, 0.8], [-2.13, 0.32, 0.83, 0.94, 0.89], [-1.98, 0.28, 0.835, 0.995, 0.94], [-1.8, 0.28, 0.83, 1.0, 0.94]]);
  const roof = cabin([
    [-1.76, 1.12], [-1.66, 1.2], [-1.39, 1.31], [-1.1, 1.4], [-0.86, 1.46], [-0.51, 1.495], [-0.04, 1.49], [0.2, 1.44], [0.41, 1.354], [0.61, 1.225], [0.82, 1.106], [1.06, 0.97],
  ], 0.92, 0.94, 0.6);
  /** Point on the bonnet's shoulder, from above, `lift` off the surface. */
  const onShoulder = (z: number, x: number, lift: number): THREE.Vector3Tuple => {
    const r = low.section(z), i = Math.max(1, r.findIndex((q, k) => k > 3 && q[0] <= x)), [a, b] = [r[i - 1], r[i]];
    const t = Math.min(1, Math.max(0, (a[0] - x) / (a[0] - b[0]))), nx = b[1] - a[1], ny = a[0] - b[0], n = Math.hypot(nx, ny);
    return [x + (lift * nx) / n, a[1] + (b[1] - a[1]) * t + (lift * ny) / n, z + lift * 0.4];
  };
  const shoulder = (outline: P2[], color: Paint, lift: number) => both((s) => patch(outline, (z, x) => {
    const [px, py, pz] = onShoulder(z, x, lift);
    return [s * px, py, pz];
  }, s > 0, color));
  /** Round parts that face `+z` are turned a little up and outwards, so that they sit in the housing but still look ahead. */
  const headlight = (z: number, x: number, part: () => THREE.BufferGeometry) => both((s) => {
    const [px, py, pz] = onShoulder(z, x, 0.042);
    return part().rotateX(-0.42).rotateY(s * 0.2).translate(s * px, py, pz);
  });
  const LIGHTS: [z: number, x: number, r: number][] = [[1.74, 0.86, 0.05], [1.95, 0.775, 0.062]];
  const round = (r: number, back: number, front: number, color: Paint) => tint(new THREE.CylinderGeometry(r, r, front - back, 22).rotateX(Math.PI / 2).translate(0, 0, (front + back) / 2), color);
  // The wing's uprights lean in towards the top.
  const upright = (outline: P2[], d: number, color: Paint) => both((s) => fin(outline, 0, d, color).translate(0, -1.17, 0).rotateZ(s * 0.24).translate(s * 0.8, 1.17, 0));
  return {
    wheels: on,
    cargo: { y: 1.58, z: -0.78 },
    carrier: platform(1.58, -1.95, -0.48, [[-0.55, 1.28], [-1.56, 1.14]]),
    hatch: { y: 1.495, z: -0.2 },
    exhaust: [0.5, 0.25, -2.24],
    pipes: [[-0.52, 0.25, -2.2, 0.085]],
    paint: (base, dark) => [
      ...low.build(base, 44), ...bumper.build(base, 10), ...roof.build(base, 40), ...arches(on, 0.965, base, 0.035),
      // Long door, and the crease that rises into the rear wing
      ...seam(low, [[-0.61, 1.06], [-0.65, 0.76], [-0.57, 0.3]], dark), ...seam(low, [[0.72, 0.96], [0.78, 0.76], [0.72, 0.3]], dark),
      ...seam(low, [[-0.98, 0.58], [-0.78, 0.5], [-0.58, 0.45], [0.72, 0.4]], dark, 0.014), ...handles(low, 0.89, [-0.46], dark),
      ...both((s) => box(0.16, 0.05, 0.08, s * 0.92, 1.02, 0.64, base)), ...both((s) => oval(s * 1.04, 1.07, 0.62, 0.125, 0.085, 0.085, base)),
      // Bonnet scoop, and the creases running from it
      ...both((s) => fin([[1.1, 0.98], [1.1, 1.06], [1.38, 1.1], [1.62, 0.94]], s * 0.27, 0.05, base)), box(0.54, 0.035, 0.3, 0, 0, 0, base).rotateX(-0.14).translate(0, 1.075, 1.25),
      ...both((s) => box(0.025, 0.08, 0.16, s * 0.09, 1.035, 1.34, base)),
      ...both((s) => low.top([[1.64, s * 0.66], [2.12, s * 0.7], [2.12, s * 0.74], [1.64, s * 0.69]], dark, 0.006)),
      // Wing
      ...upright(rounded([[-2.08, 1.44], [-1.92, 1.43], [-1.62, 1.2], [-1.66, 1.16], [-2.02, 1.14], [-2.07, 1.24]], 0.04), 0.07, base),
      box(1.44, 0.04, 0.2, 0, 0, 0, base).rotateX(-0.06).translate(0, 1.43, -1.97), ...both((s) => box(0.24, 0.05, 0.26, s * 0.68, 1.19, -1.84, base)),
      // Recess around the plate
      box(0.76, 0.018, 0.03, 0, 1.075, -2.105, dark), ...both((s) => box(0.018, 0.2, 0.03, s * 0.38, 0.97, -2.105, dark)),
    ],
    trim: () => [
      ...roof.flank(rounded([[-1.43, 1.145], [-0.92, 1.325], [-0.52, 1.415], [-0.1, 1.415], [0.15, 1.36], [0.4, 1.235], [0.62, 1.07], [0.62, 1.01], [-0.6, 1.085]], 0.03), DARK, 0.01),
      ...upright(rounded([[-2.055, 1.415], [-1.92, 1.41], [-1.84, 1.345], [-2.03, 1.345]], 0.04), 0.085, DARK),
      box(0.52, 0.09, 0.03, 0, 1.03, 1.29, DARK), box(0.5, 0.012, 0.16, 0, 1.02, 1.4, DARK),
      ...low.flank([[-0.98, 0.25], [0.84, 0.25], [0.84, 0.335], [-0.98, 0.335]], BLACK, 0.02), ...both((s) => box(0.3, 0.3, 0.02, s * 0.87, 0.27, -1.9, BLACK)),
      ...low.flank(rounded([[0.86, 0.73], [0.93, 0.73], [0.93, 0.77], [0.86, 0.77]], 0.015), BLACK, 0.02), rod([0.34, 1.44, 0.16], [0.34, 1.7, -0.22], 0.01, BLACK),
      // Tail: plate, brake reflectors, black diffuser strip, high brake light and the silencer
      ...numberPlate(0.96, -2.115), ...both((s) => box(0.21, 0.1, 0.03, s * 0.6, 0.66, -2.19, 0x4a070c)), ...both((s) => box(0.17, 0.065, 0.03, s * 0.6, 0.66, -2.2, 0xd8323a)), box(1.3, 0.075, 0.04, 0, 0.47, -2.19, DARK),
      box(0.42, 0.025, 0.06, 0, 1.455, -0.9, 0xd8323a), ...both((s) => oval(s * 0.765, 0.92, -2.12, 0.055, 0.055, 0.02, 0xe9b9a8)),
      rod([0.02, 1.2, -1.66], [0.36, 1.26, -1.58], 0.014, BLACK), rod([-0.52, 0.25, -1.75], [-0.52, 0.25, -2.16], 0.125, 0x8d9299),
      tint(new THREE.CylinderGeometry(0.07, 0.07, 0.02, 14).rotateX(Math.PI / 2).translate(-0.52, 0.25, -2.296), DARK),
      // Face: black headlight housings, a slit under the bonnet, the lower grille and fog lights
      ...shoulder(rounded([[1.47, 0.9], [1.6, 0.8], [2.09, 0.55], [2.085, 0.74], [1.9, 0.9], [1.7, 0.955]], 0.05), 0x15171b, 0.012), ...LIGHTS.flatMap(([z, x, r]) => [...headlight(z, x, () => round(r * 1.16, -0.12, 0, 0x15171b)), ...headlight(z, x, () => round(r * 0.72, 0, 0.012, 0x35506a)), ...headlight(z, x, () => round(r * 0.3, 0, 0.018, 0xb9cbd8))]),
      box(0.74, 0.035, 0.03, 0, 0.555, 2.2, DARK), box(0.6, 0.14, 0.03, 0, 0.465, 2.215, DARK), box(0.56, 0.1, 0.03, 0, 0.465, 2.223, 0xf3f4f1),
      plate([[-0.32, 0.385], [0.32, 0.385], [0.47, 0.3], [-0.47, 0.3]], 2.2, 0.03, DARK), box(0.05, 0.16, 0.02, 0.2, 0.3, 2.225, BLACK), box(0.05, 0.05, 0.022, 0.2, 0.245, 2.226, RED),
      ...both((s) => box(0.17, 0.075, 0.04, 0, 0, 0, LENS).rotateY(s * 0.32).translate(s * 0.65, 0.4, 2.205)),
    ],
    glass: [
      ...roof.flank(rounded([[-1.3, 1.16], [-0.9, 1.295], [-0.66, 1.355], [-0.72, 1.12]], 0.03), 0xffffff, 0.02),
      ...roof.flank(rounded([[-0.6, 1.11], [-0.52, 1.385], [-0.1, 1.385], [0.14, 1.33], [0.37, 1.212], [0.55, 1.075], [0.55, 1.04]], 0.03), 0xffffff, 0.02),
      roof.top(rounded([[-1.64, -0.94], [-0.96, -0.94], [-0.96, 0.94], [-1.64, 0.94]], 0.08), 0xffffff),
      roof.top(rounded([[0.2, -0.95], [0.97, -0.96], [0.97, 0.96], [0.2, 0.95]], 0.06), 0xffffff),
      roof.top(rounded([[-0.8, -0.88], [0.1, -0.88], [0.1, 0.88], [-0.8, 0.88]], 0.05), 0xffffff),
      ...both((s) => oval(s * 1.05, 1.07, 0.56, 0.1, 0.065, 0.045, 0xffffff)),
    ],
    tails: wrapLights(low, -2.1, 0.67, [-1.97, 0.845], [-1.9, 1.08]),
    lamps: [
      ...LIGHTS.flatMap(([z, x, r]) => headlight(z, x, () => tint(new THREE.TorusGeometry(r * 0.88, r * 0.17, 8, 24), 0xffffff))),
      ...[[1.88, 0.675], [1.94, 0.655], [1.995, 0.635], [2.045, 0.615]].flatMap(([z, x]) => headlight(z, x, () => oval(0, 0, -0.028, 0.015, 0.015, 0.015, 0xffffff))),
    ],
    rim: (w) => spokes(w, 5, 0.12, 0.075, 0xf4f5f6, { behind: 0xe0b010 }),
  };
}

/** White hatchback: egg-shaped, with teardrop tail lights and swirled wheel covers. */
function hatchback(): Body {
  const on = wheels(1.32, -1.26, 0.37, 0.26);
  const low = hull([
    [-2.1, 0.46, 0.88, 0.76, 0.6], [-1.98, 0.32, 1.04, 0.9, 0.74], [-1.5, 0.28, 1.1, 0.98, 0.84], [0.7, 0.28, 1.08, 0.98, 0.84],
    [1.2, 0.29, 1.04, 0.98, 0.8], [1.7, 0.33, 0.94, 0.95, 0.7], [1.98, 0.38, 0.77, 0.83, 0.56], [2.1, 0.46, 0.62, 0.66, 0.44],
  ]);
  const roof = cabin([[-2.0, 1.02], [-1.88, 1.28], [-1.66, 1.56], [-1.35, 1.7], [-0.5, 1.77], [0.2, 1.73], [0.6, 1.57], [1.0, 1.28], [1.32, 1.02]], 0.96, 0.89, 0.24);
  return {
    wheels: on,
    cargo: { y: 1.83, z: -0.5 },
    carrier: platform(1.83, -1.6, -0.2, [[-0.3, 1.7], [-1.4, 1.62]]),
    hatch: { y: 1.76, z: 0.1 },
    exhaust: [0.5, 0.3, -2.05],
    pipes: [[0.5, 0.29, -2.03, 0.06]],
    paint: (base, dark) => [
      ...low.build(base), ...roof.build(base),
      ...seam(low, [[0.94, 1.0], [0.96, 0.62], [0.86, 0.36]], dark), ...seam(low, [[0.05, 1.04], [0.06, 0.36]], dark), ...seam(low, [[-0.78, 1.04], [-0.8, 0.8], [-0.62, 0.36]], dark),
      ...seam(low, [[-0.4, 0.6], [0.92, 0.64]], dark, 0.03), ...arches(on, 0.975, base, 0.05),
      box(1.5, 0.018, 0.03, 0, 0.62, -2.095, dark),
    ],
    trim: () => [
      oval(0, 0.98, -2.05, 0.3, 0.04, 0.05, CHROME), ...numberPlate(0.79, -2.11), ...both((s) => box(0.26, 0.06, 0.04, s * 0.56, 0.52, -2.085, RED)),
      ...both((s) => oval(s * 0.82, 0.83, -1.985, 0.115, 0.075, 0.13, LENS)),
      rod([0.02, 1.14, -1.98], [-0.42, 1.2, -1.95], 0.016, BLACK), ...both((s) => box(0.22, 0.26, 0.02, s * 0.88, 0.28, -1.72, BLACK)),
      ...handles(low, 0.93, [-0.6, 0.2], BLACK), ...mirrors(1.0, 1.16, 0.86, BLACK), box(0.8, 0.1, 0.05, 0, 0.52, 2.08, DARK),
    ],
    glass: [
      ...roof.flank(rounded([[-1.44, 1.32], [-1.2, 1.1], [-0.86, 1.09], [-0.86, 1.6], [-1.2, 1.58]], 0.12), 0xffffff),
      ...roof.flank(rounded([[-0.79, 1.09], [-0.02, 1.09], [-0.02, 1.63], [-0.79, 1.61]], 0.05), 0xffffff),
      ...roof.flank(rounded([[0.06, 1.09], [1.0, 1.08], [0.82, 1.28], [0.5, 1.53], [0.3, 1.61], [0.06, 1.63]], 0.05), 0xffffff),
      roof.top(rounded([[-1.96, -0.86], [-1.5, -0.93], [-1.5, 0.93], [-1.96, 0.86]], 0.12), 0xffffff),
      roof.top(rounded([[0.42, -0.92], [1.2, -0.94], [1.2, 0.94], [0.42, 0.92]], 0.08), 0xffffff),
    ],
    tails: both((s) => oval(s * 0.82, 0.92, -1.96, 0.12, 0.22, 0.14, 0xffffff)),
    lamps: both((s) => oval(s * 0.62, 0.8, 1.86, 0.15, 0.11, 0.17, 0xffffff)),
    rim: (w) => [...spokes(w, 7, 0.1, 0.075, 0xc3c8ce, { hub: 0.36, twist: 0.55 })],
  };
}

/** Dark green hatchback: upright and boxy, with roof rails, high tail lamps and black steel wheels. */
function tallHatch(): Body {
  const on = wheels(1.32, -1.26, 0.41, 0.27);
  const low = hull([
    [-2.1, 0.46, 0.94, 0.88, 0.8], [-2.0, 0.36, 1.12, 0.97, 0.86], [-1.5, 0.34, 1.16, 0.99, 0.89], [0.8, 0.34, 1.13, 0.99, 0.89],
    [1.3, 0.34, 1.09, 0.98, 0.82], [1.8, 0.38, 1.01, 0.96, 0.78], [2.03, 0.42, 0.88, 0.89, 0.7], [2.12, 0.48, 0.74, 0.8, 0.62],
  ]);
  const roof = cabin([[-2.0, 1.08], [-1.95, 1.3], [-1.8, 1.74], [-1.68, 1.85], [-0.6, 1.91], [0.25, 1.88], [0.5, 1.78], [0.95, 1.4], [1.26, 1.06]], 1.02, 0.93, 0.17);
  return {
    wheels: on,
    cargo: { y: 2.06, z: -0.52 },
    carrier: [-1.5, -1.15, -0.8, -0.45].map((z) => box(1.4, 0.05, 0.09, 0, 2.03, z, BLACK)),
    hatch: { y: 1.9, z: 0.1 },
    exhaust: [0.5, 0.34, -2.05],
    pipes: [[-0.5, 0.33, -2.04, 0.06]],
    paint: (base, dark) => [
      ...low.build(base), ...roof.build(base),
      ...seam(low, [[0.94, 1.06], [0.96, 0.7], [0.88, 0.42]], dark), ...seam(low, [[0.05, 1.08], [0.06, 0.42]], dark), ...seam(low, [[-0.78, 1.08], [-0.8, 0.9], [-0.66, 0.42]], dark),
      ...handles(low, 0.98, [-0.62, 0.22], dark), box(1.9, 0.24, 0.12, 0, 0.64, -2.09, base), ...mirrors(1.03, 1.22, 0.84, base),
      box(0.8, 0.018, 0.03, 0, 1.06, -2.055, dark),
    ],
    trim: () => [
      ...numberPlate(0.89, -2.105), box(1.84, 0.12, 0.12, 0, 0.47, -2.08, BLACK), box(1.6, 0.14, 0.1, 0, 0.5, 2.1, BLACK), box(0.8, 0.12, 0.04, 0, 0.72, 2.1, DARK),
      ...both((s) => box(0.32, 0.08, 0.04, s * 0.58, 0.61, -2.15, RED)),
      ...low.flank([[-0.8, 0.35], [0.86, 0.35], [0.86, 0.46], [-0.8, 0.46]], BLACK, 0.025), ...arches(on, 0.985, BLACK, 0.07),
      // Roof rails
      ...both((s) => rod([s * 0.68, 2.0, -1.62], [s * 0.68, 2.0, 0.3], 0.035, BLACK)),
      ...[-1.62, -0.66, 0.3].flatMap((z) => both((s) => box(0.07, 0.17, 0.12, s * 0.68, 1.93, z, BLACK))),
      rod([0.05, 1.2, -2.02], [-0.45, 1.25, -2.01], 0.016, BLACK), ...both((s) => box(0.13, 0.12, 0.05, s * 0.79, 1.29, -1.96, LENS).rotateZ(s * 0.03)),
    ],
    glass: [
      ...roof.flank(rounded([[-1.5, 1.24], [-0.88, 1.24], [-0.88, 1.7], [-1.44, 1.7]], 0.05), 0xffffff),
      ...roof.flank(rounded([[-0.79, 1.18], [-0.02, 1.17], [-0.02, 1.76], [-0.79, 1.74]], 0.05), 0xffffff),
      ...roof.flank(rounded([[0.06, 1.17], [0.98, 1.15], [0.48, 1.68], [0.32, 1.76], [0.06, 1.76]], 0.05), 0xffffff),
      roof.top(rounded([[-1.985, -0.84], [-1.76, -0.88], [-1.76, 0.88], [-1.985, 0.84]], 0.04), 0xffffff),
      roof.top(rounded([[0.42, -0.94], [1.14, -0.95], [1.14, 0.95], [0.42, 0.94]], 0.08), 0xffffff),
    ],
    tails: both((s) => tint(new THREE.BoxGeometry(0.15, 0.52, 0.12).rotateX(0.27).rotateZ(s * 0.12).translate(s * 0.79, 1.45, -1.875), 0xffffff)),
    lamps: both((s) => box(0.3, 0.2, 0.2, 0, 0, 0, 0xffffff).rotateY(s * 0.25).translate(s * 0.66, 0.83, 1.98)),
    rim: (w) => [
      disc(w.r * 0.68, w.w + 0.01, 0x3a3e44), ...band(w.r * 0.66, w.r * 0.05, w.w / 2, 0x50555c), disc(w.r * 0.2, w.w + 0.05, 0x6a7078, 12),
      ...Array.from({ length: 8 }, (_, i) => disc(w.r * 0.09, w.w + 0.02, 0x0a0b0c, 8).translate(0, Math.cos((i * Math.PI) / 4) * w.r * 0.44, Math.sin((i * Math.PI) / 4) * w.r * 0.44)),
    ],
  };
}

/** Teal five-door: low and long, with a lip spoiler on three feet and a tail light panel across its width. */
function fastback(): Body {
  const on = wheels(1.38, -1.26, 0.38);
  const low = hull([
    [-2.2, 0.46, 0.94, 0.84, 0.7], [-2.1, 0.32, 1.06, 0.93, 0.76], [-1.6, 0.28, 1.1, 0.98, 0.82], [-0.8, 0.27, 1.05, 0.99, 0.86], [0.7, 0.27, 0.98, 0.98, 0.85],
    [1.3, 0.28, 0.92, 0.99, 0.82], [1.85, 0.32, 0.8, 0.95, 0.74], [2.08, 0.36, 0.67, 0.83, 0.6], [2.2, 0.42, 0.56, 0.68, 0.48],
  ]);
  const roof = cabin([[-1.78, 1.05], [-1.5, 1.22], [-1.1, 1.43], [-0.75, 1.54], [-0.1, 1.6], [0.35, 1.55], [0.8, 1.32], [1.38, 0.9]], 0.92, 0.9, 0.34);
  return {
    wheels: on,
    cargo: { y: 1.65, z: -0.5 },
    carrier: platform(1.65, -1.7, -0.2, [[-0.3, 1.52], [-1.6, 1.12]]),
    hatch: { y: 1.6, z: 0.12 },
    exhaust: [0.56, 0.3, -2.16],
    pipes: [[0.64, 0.3, -2.14, 0.06], [0.5, 0.3, -2.14, 0.06]],
    paint: (base, dark) => [
      ...low.build(base), ...roof.build(base),
      ...seam(low, [[0.86, 0.88], [0.94, 0.68], [0.86, 0.36]], dark), ...seam(low, [[0.0, 0.95], [0.02, 0.36]], dark), ...seam(low, [[-0.82, 0.98], [-0.78, 0.7], [-0.6, 0.36]], dark),
      ...mirrors(1.0, 1.05, 0.8, base), ...arches(on, 0.985, base, 0.045),
      // Lip above the rear window, and the spoiler
      box(1.16, 0.035, 0.16, 0, 0, 0, base).rotateX(-0.3).translate(0, 1.535, -0.86),
      box(1.62, 0.04, 0.26, 0, 0, 0, base).rotateX(-0.06).translate(0, 1.22, -2.06), ...both((s) => box(0.16, 0.13, 0.24, s * 0.74, 1.15, -2.02, base)), box(0.14, 0.13, 0.2, 0, 1.15, -2.02, base),
      box(1.2, 0.02, 0.04, 0, 0.5, -2.185, dark),
    ],
    trim: () => [
      ...numberPlate(0.65, -2.205), ...both((s) => box(0.14, 0.09, 0.03, s * 0.42, 0.9, -2.225, s > 0 ? 0xd8323a : LENS)), ...both((s) => box(0.2, 0.08, 0.12, 0, 0, 0, AMBER).rotateY(-s * 0.5).translate(s * 0.785, 0.93, -2.155)),
      ...low.flank([[-0.72, 0.66], [0.8, 0.64], [0.8, 0.7], [-0.72, 0.72]], BLACK, 0.022), ...handles(low, 0.86, [-0.6, 0.18], BLACK),
      ...low.flank(rounded([[0.98, 0.76], [1.06, 0.76], [1.06, 0.8], [0.98, 0.8]], 0.015), AMBER, 0.02),
      rod([-0.72, 1.1, -1.75], [-0.72, 1.95, -1.95], 0.01, BLACK), box(0.9, 0.12, 0.05, 0, 0.45, 2.18, DARK),
    ],
    glass: [
      ...roof.flank(rounded([[-1.24, 1.08], [-0.92, 1.08], [-0.92, 1.36]], 0.04), 0xffffff),
      ...roof.flank(rounded([[-0.86, 1.07], [-0.02, 1.05], [-0.02, 1.46], [-0.4, 1.45], [-0.86, 1.39]], 0.05), 0xffffff),
      ...roof.flank(rounded([[0.04, 1.05], [0.96, 1.03], [0.7, 1.22], [0.4, 1.4], [0.04, 1.46]], 0.05), 0xffffff),
      roof.top(rounded([[-1.7, -0.92], [-0.92, -0.92], [-0.92, 0.92], [-1.7, 0.92]], 0.1), 0xffffff),
      roof.top(rounded([[0.46, -0.9], [1.24, -0.95], [1.24, 0.95], [0.46, 0.9]], 0.08), 0xffffff),
    ],
    tails: [box(1.3, 0.2, 0.05, 0, 0.88, -2.195, 0xffffff), ...both((s) => box(0.26, 0.2, 0.12, 0, 0, 0, 0xffffff).rotateY(-s * 0.5).translate(s * 0.77, 0.88, -2.14))],
    lamps: both((s) => oval(s * 0.64, 0.66, 1.98, 0.17, 0.065, 0.2, 0xffffff)),
    rim: (w) => spokes(w, 5, 0.1, 0.13, 0xe4e7ea, { hub: 0.3 }),
  };
}

/** Silver roadster: round wings, round lights, red seats and a red roof folded behind them. */
function roadster(): Body {
  const on = wheels(1.36, -1.26, 0.4, 0.27);
  const pit = { from: -0.98, to: 0.72, floor: 0.5 };
  const low = hull([
    [-2.14, 0.46, 0.7, 0.66, 0.4], [-2.02, 0.34, 0.92, 0.82, 0.5], [-1.7, 0.29, 1.1, 0.9, 0.62], [-1.2, 0.27, 1.16, 0.92, 0.78], [-0.6, 0.27, 1.12, 0.93, 0.82], [0.7, 0.27, 1.1, 0.93, 0.82],
    [1.2, 0.28, 1.08, 0.9, 0.66], [1.7, 0.32, 0.95, 0.82, 0.5], [2.0, 0.38, 0.74, 0.68, 0.36], [2.14, 0.46, 0.58, 0.5, 0.26],
  ], pit);
  const at = 0.4;
  /** Domed wing over a wheel. */
  const wing = (s: number, z: number, color: Paint) => {
    const r = 0.475, shape = new THREE.Shape();
    shape.absarc(0, 0, r + 0.13, -0.3, Math.PI + 0.3, false);
    shape.absarc(0, 0, r, Math.PI + 0.3, -0.3, true);
    const g = new THREE.ExtrudeGeometry(shape, { depth: 0.14, bevelThickness: 0.09, bevelSize: 0.09, bevelOffset: -0.09, bevelSegments: 4, curveSegments: 20 });
    return tint(toCreasedNormals(g, 0.8).rotateY(Math.PI / 2).translate(s * 0.9 - 0.07, on.front.r, z), color);
  };
  const seat = (x: number, z: number) => [
    box(0.5, 0.16, 0.5, x, 0.6, z + 0.14, SEAT), tint(new THREE.CapsuleGeometry(0.13, 0.36, 4, 12).scale(1.75, 1, 0.7).rotateX(-0.18).translate(x, 0.92, z - 0.2), SEAT),
    tint(new THREE.CapsuleGeometry(0.075, 0.13, 4, 10).rotateZ(Math.PI / 2).scale(1.1, 1.25, 0.9).translate(x, 1.36, z - 0.3), SEAT), ...both((s) => rod([x + s * 0.06, 1.1, z - 0.26], [x + s * 0.06, 1.34, z - 0.3], 0.012, CHROME)),
  ];
  // Windscreen frame: two pillars and a header
  const foot: THREE.Vector3Tuple = [0.76, 1.08, 0.92], head: THREE.Vector3Tuple = [0.64, 1.6, 0.42];
  return {
    wheels: on,
    cargo: { y: 1.5, z: -0.92 },
    carrier: platform(1.5, -2.1, -0.62, [[-0.7, 1.12], [-1.62, 1.08]]),
    hatch: { y: 1.5, z: -0.1 },
    seat: { x: at, y: 1.2, z: -0.08 },
    exhaust: [0.4, 0.3, -2.1],
    pipes: [[0.46, 0.3, -2.08, 0.055], [0.34, 0.3, -2.08, 0.055]],
    paint: (base, dark) => [
      ...low.build(base, 34, { from: 6, z: [pit.from, pit.to], color: 0x1f2126 }, [pit.from, pit.from + 0.002, pit.to - 0.002, pit.to]),
      ...[on.front.z, on.rear.z].flatMap((z) => both((s) => wing(s, z, base))),
      ...both((s) => rod([s * foot[0], foot[1], foot[2]], [s * head[0], head[1], head[2]], 0.035, base)),
      ...seam(low, [[0.62, 1.06], [0.68, 0.4]], dark), ...seam(low, [[-0.52, 1.08], [-0.54, 0.4]], dark), ...both((s) => box(0.12, 0.09, 1.3, s * 0.93, 0.35, 0.05, base)),
      oval(0, 0.53, -1.93, 0.74, 0.15, 0.24, base), oval(0, 0.53, 1.93, 0.68, 0.14, 0.24, base),
      ...mirrors(1.0, 1.2, 0.62, base),
    ],
    trim: () => [
      // Folded roof: a puffed cushion above the tail, dark underneath
      tint(new THREE.CapsuleGeometry(0.22, 0.98, 6, 18).rotateZ(Math.PI / 2).scale(1.02, 0.62, 2).rotateX(0.1).translate(0, 1.29, -1.42), 0xb3202b),
      tint(new THREE.CapsuleGeometry(0.2, 0.96, 4, 14).rotateZ(Math.PI / 2).scale(1, 0.4, 1.6).translate(0, 1.17, -1.38), DARK),
      ...seat(at, -0.1), ...seat(-at, -0.1), box(1.2, 0.36, 0.16, 0, 0.86, -0.84, SEAT),
      box(1.44, 0.16, 0.26, 0, 1.06, 0.66, BLACK), tint(new THREE.TorusGeometry(0.17, 0.022, 8, 20).rotateX(0.5).translate(at, 1.05, 0.42), DARK), rod([at, 1.05, 0.42], [at, 0.96, 0.6], 0.025, DARK),
      rod([-head[0], head[1], head[2]], [head[0], head[1], head[2]], 0.04, BLACK), box(0.2, 0.06, 0.03, 0, 1.5, 0.47, DARK),
      ...numberPlate(0.7, -2.155), box(0.22, 0.05, 0.05, 0, 1.0, -1.98, 0xd8323a),
      ...both((s) => oval(s * 0.72, 0.84, -1.99, 0.07, 0.075, 0.075, LENS)),
      ...[-0.42, -0.3, -0.18].flatMap((z) => both((s) => box(0.012, 0.075, 0.07, s * 0.996, 0.35, z, 0xb3202b))),
      ...handles(low, 0.93, [-0.34], CHROME), box(0.7, 0.08, 0.04, 0, 0.5, 2.165, DARK),
    ],
    glass: [box(0.14, 0.035, 0.02, 0, 1.5, 0.452, 0xffffff), ...both((s) => oval(s * 1.0, 1.2, 0.565, 0.1, 0.07, 0.03, 0xffffff))],
    clear: [solid([-foot[0], foot[1], foot[2], foot[0], foot[1], foot[2], head[0], head[1], head[2], -foot[0], foot[1], foot[2], head[0], head[1], head[2], -head[0], head[1], head[2]], 0xffffff)],
    tails: both((s) => oval(s * 0.74, 0.86, -1.92, 0.15, 0.15, 0.13, 0xffffff)),
    lamps: both((s) => oval(s * 0.68, 0.82, 1.86, 0.15, 0.15, 0.15, 0xffffff)),
    rim: (w) => [...spokes(w, 12, 0.05, 0.045, 0xd3d7dc), disc(w.r * 0.13, w.w + 0.06, 0xb3202b, 12)],
  };
}

/** Silver hatchback: a long bonnet with twin grilles, the cabin set back, and L-shaped tail lights. */
function longNose(): Body {
  const on = wheels(1.42, -1.3, 0.39);
  const low = hull([
    [-2.14, 0.46, 0.92, 0.84, 0.68], [-2.04, 0.32, 1.06, 0.94, 0.78], [-1.5, 0.28, 1.11, 0.99, 0.84], [0.4, 0.28, 1.06, 0.99, 0.84],
    [0.95, 0.28, 1.02, 0.99, 0.82], [1.6, 0.3, 0.95, 0.98, 0.78], [2.0, 0.34, 0.86, 0.91, 0.68], [2.13, 0.38, 0.8, 0.84, 0.6], [2.2, 0.44, 0.74, 0.76, 0.54],
  ]);
  const roof = cabin([[-2.02, 1.04], [-1.86, 1.3], [-1.62, 1.54], [-1.3, 1.63], [-0.6, 1.67], [-0.05, 1.62], [0.3, 1.48], [0.7, 1.23], [1.02, 1.0]], 0.96, 0.9, 0.28);
  return {
    wheels: on,
    cargo: { y: 1.73, z: -0.72 },
    carrier: platform(1.73, -1.82, -0.42, [[-0.52, 1.62], [-1.6, 1.5]]),
    hatch: { y: 1.66, z: -0.12 },
    exhaust: [0.56, 0.3, -2.1],
    pipes: [[0.6, 0.3, -2.1, 0.055], [0.48, 0.3, -2.1, 0.055]],
    paint: (base, dark) => [
      ...low.build(base), ...roof.build(base),
      ...seam(low, [[0.66, 0.98], [0.76, 0.7], [0.68, 0.36]], dark), ...seam(low, [[-0.2, 1.02], [-0.2, 0.36]], dark), ...seam(low, [[-0.96, 1.04], [-0.92, 0.78], [-0.7, 0.36]], dark),
      // Crease under the door handles, and the sill
      ...seam(low, [[-1.7, 0.94], [0.95, 0.88]], dark, 0.014), ...low.flank([[-0.76, 0.29], [0.88, 0.29], [0.88, 0.39], [-0.76, 0.39]], base, 0.03),
      ...handles(low, 0.89, [-0.76, 0.0], base), ...mirrors(1.01, 1.12, 0.6, base), ...arches(on, 0.985, base, 0.045),
      box(1.12, 0.035, 0.18, 0, 0, 0, base).rotateX(-0.35).translate(0, 1.55, -1.6),
      box(1.3, 0.018, 0.03, 0, 0.66, -2.135, dark),
    ],
    trim: () => [
      // Twin grilles in chrome frames, with upright slats
      ...both((s) => plate(rounded([[s * 0.04, 0.585], [s * 0.3, 0.6], [s * 0.33, 0.7], [s * 0.29, 0.775], [s * 0.05, 0.78]], 0.05), 2.205, 0.05, CHROME)),
      ...both((s) => plate(rounded([[s * 0.06, 0.605], [s * 0.285, 0.618], [s * 0.308, 0.7], [s * 0.275, 0.755], [s * 0.07, 0.76]], 0.04), 2.21, 0.06, DARK)),
      ...[0.11, 0.16, 0.21, 0.26].flatMap((x) => both((s) => box(0.01, 0.12, 0.02, s * x, 0.685, 2.235, 0x3a3f46))),
      ...low.flank(rounded([[1.84, 0.76], [1.98, 0.64], [2.195, 0.61], [2.195, 0.73], [2.0, 0.8]], 0.03), 0x2b3038, 0.02), ...both((s) => plate(rounded([[s * 0.4, 0.63], [s * 0.77, 0.6], [s * 0.77, 0.73], [s * 0.42, 0.75]], 0.03), 2.2, 0.03, 0x2b3038)),
      box(1.0, 0.07, 0.04, 0, 0.45, 2.2, DARK), ...both((s) => oval(s * 0.62, 0.48, 2.19, 0.07, 0.04, 0.03, LENS)),
      box(0.52, 0.13, 0.03, 0, 0.53, 2.215, DARK), box(0.48, 0.09, 0.03, 0, 0.53, 2.223, 0xf3f4f1),
      ...numberPlate(0.8, -2.15), ...both((s) => box(0.2, 0.05, 0.03, s * 0.6, 0.54, -2.135, RED)), ...both((s) => box(0.13, 0.05, 0.03, s * 0.7, 0.86, -2.165, LENS)),
      ...low.flank(rounded([[0.84, 0.84], [0.96, 0.835], [0.96, 0.875], [0.84, 0.88]], 0.015), AMBER, 0.02),
      rod([0, 1.64, -1.3], [0, 1.84, -1.6], 0.012, BLACK), rod([0.02, 1.13, -2.0], [-0.42, 1.18, -1.97], 0.016, BLACK), box(1.1, 0.07, 0.04, 0, 0.42, -2.13, BLACK),
    ],
    glass: [
      // The rear side window ends in a forward kink
      ...roof.flank(rounded([[-1.3, 1.09], [-1.0, 1.09], [-1.0, 1.51], [-1.32, 1.46], [-1.46, 1.26]], 0.05), 0xffffff),
      ...roof.flank(rounded([[-0.95, 1.09], [-0.24, 1.08], [-0.24, 1.55], [-0.95, 1.52]], 0.05), 0xffffff),
      ...roof.flank(rounded([[-0.16, 1.08], [0.76, 1.05], [0.5, 1.24], [0.24, 1.41], [0.0, 1.52], [-0.16, 1.55]], 0.05), 0xffffff),
      roof.top(rounded([[-1.96, -0.86], [-1.66, -0.9], [-1.66, 0.9], [-1.96, 0.86]], 0.08), 0xffffff),
      roof.top(rounded([[0.08, -0.92], [0.92, -0.95], [0.92, 0.95], [0.08, 0.92]], 0.08), 0xffffff),
      roof.top(rounded([[-1.25, -0.68], [-0.1, -0.68], [-0.1, 0.68], [-1.25, 0.68]], 0.08), 0xffffff),
    ],
    tails: [
      ...wrapLights(low, -2.14, 0.63, [-1.94, 0.71], [-1.85, 0.915]),
      ...both((s) => box(0.18, 0.09, 0.03, s * 0.55, 0.755, -2.15, 0xffffff)),
    ],
    lamps: both((s) => oval(s * 0.5, 0.688, 2.21, 0.05, 0.05, 0.03, 0xffffff)).concat(both((s) => oval(s * 0.66, 0.678, 2.21, 0.058, 0.055, 0.03, 0xffffff))),
    rim: (w) => [0, 1].flatMap((k) => spokes(w, 5, 0.045, 0.05, 0xc3c8ce, { hub: 0.28 }).map((g) => g.rotateX(k * 0.42))),
  };
}

/** The vans' counterpart for special cars, by id. */
export const SPECIAL_BODIES: Record<string, Body> = { mikovo1: coupe(), mikovo2: hatchback(), mikovo3: tallHatch(), mikovo4: fastback(), karkulka: roadster(), samovo: longNose() };
