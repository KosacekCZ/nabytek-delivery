import { hash } from './delivery.ts';
import type { MapDef } from './maps.ts';

export interface P { x: number; z: number }
/** A straight two-way street from node `a` to node `b`. (tx, tz) is its direction; left of it is (tz, -tx). */
export interface Street extends P { a: number; b: number; length: number; tx: number; tz: number }
/** A block without buildings that can be driven across, bounded by four streets. */
export interface OpenBlock { kind: 'park' | 'plaza'; quad: P[]; center: P }
export interface Ramp extends P { heading: number }
/** Somewhere to stop at the kerb. `door` is where the customer stands, facing the road. */
export interface Spot extends P { street: number; along: number; door: P & { heading: number } }
export interface Prop extends P { kind: number; heading: number }
export interface Obstacle extends P { r: number; kind: 'tree' | 'fountain' }

export const STREET = {
  /** Half widths of the carriageway and of everything between the house fronts. */
  road: 7,
  wall: 12,
  lane: 3.4,
  /** Distance from a junction at which lanes, markings and queues end. */
  trim: 13,
};
export const RAMP = { length: 10, halfWidth: 2.2, height: 1.7 };

const COLS = 7, ROWS = 6, SPACING = 130, JITTER = 17;
const REMOVED = 8, OPEN = 5;

/** The open street network of a city, for driving anywhere. Built from the map id alone, so every machine gets the same one. */
export class City {
  readonly nodes: P[] = [];
  readonly streets: Street[] = [];
  /** Street indexes at each node. */
  readonly exits: number[][] = [];
  readonly open: OpenBlock[] = [];
  readonly ramps: Ramp[] = [];
  readonly spots: Spot[] = [];
  readonly props: Prop[] = [];
  readonly obstacles: Obstacle[] = [];
  /** Shortest street distance and first node on the way, for every pair of nodes. */
  private far: number[][] = [];
  private via: number[][] = [];

  constructor(readonly map: MapDef) {
    const seed = [...map.id].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 9973, 7);
    this.layStreets(seed);
    this.findRoutes();
    this.furnish(seed);
  }

  private layStreets(seed: number) {
    const id = (c: number, r: number) => r * COLS + c;
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
      this.nodes.push({
        x: (c - (COLS - 1) / 2) * SPACING + (hash(seed, id(c, r), 1) - 0.5) * 2 * JITTER,
        z: (r - (ROWS - 1) / 2) * SPACING + (hash(seed, id(c, r), 2) - 0.5) * 2 * JITTER,
      });
    }
    // Open blocks first: they keep all four of their streets.
    const kept = new Set<string>(), key = (a: number, b: number) => `${Math.min(a, b)}-${Math.max(a, b)}`;
    const blocks: [number, number][] = [];
    for (let r = 0; r < ROWS - 1; r++) for (let c = 0; c < COLS - 1; c++) blocks.push([c, r]);
    blocks.sort((p, q) => hash(seed, id(...p), 3) - hash(seed, id(...q), 3));
    const chosen: [number, number][] = [];
    for (const [c, r] of blocks) {
      if (chosen.length === OPEN) break;
      if (chosen.some(([x, y]) => Math.abs(x - c) + Math.abs(y - r) < 2)) continue;
      chosen.push([c, r]);
      const ring = [id(c, r), id(c + 1, r), id(c + 1, r + 1), id(c, r + 1)], quad = ring.map((n) => this.nodes[n]);
      ring.forEach((n, i) => kept.add(key(n, ring[(i + 1) % 4])));
      this.open.push({
        kind: chosen.length % 2 ? 'park' : 'plaza', quad,
        center: { x: quad.reduce((s, p) => s + p.x, 0) / 4, z: quad.reduce((s, p) => s + p.z, 0) / 4 },
      });
    }
    // Take out some inner streets, so blocks vary and the map is less of a grid.
    const links: [number, number][] = [], degree = this.nodes.map(() => 0);
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
      if (c < COLS - 1) links.push([id(c, r), id(c + 1, r)]);
      if (r < ROWS - 1) links.push([id(c, r), id(c, r + 1)]);
    }
    for (const l of links) for (const n of l) degree[n]++;
    const gone = new Set<string>();
    for (const [a, b] of [...links].sort((p, q) => hash(seed, p[0], p[1]) - hash(seed, q[0], q[1]))) {
      if (gone.size === REMOVED) break;
      if (degree[a] < 4 || degree[b] < 4 || kept.has(key(a, b))) continue;
      gone.add(key(a, b));
      degree[a]--; degree[b]--;
    }
    this.nodes.forEach(() => this.exits.push([]));
    for (const [a, b] of links) {
      if (gone.has(key(a, b))) continue;
      const p = this.nodes[a], q = this.nodes[b], length = Math.hypot(q.x - p.x, q.z - p.z);
      this.exits[a].push(this.streets.length);
      this.exits[b].push(this.streets.length);
      this.streets.push({ a, b, x: p.x, z: p.z, length, tx: (q.x - p.x) / length, tz: (q.z - p.z) / length });
    }
  }

  private findRoutes() {
    const n = this.nodes.length;
    this.far = this.nodes.map((_, i) => this.nodes.map((_, j) => (i === j ? 0 : Infinity)));
    this.via = this.nodes.map(() => this.nodes.map((_, j) => j));
    for (const { a, b, length } of this.streets) this.far[a][b] = this.far[b][a] = length;
    for (let k = 0; k < n; k++) for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      const d = this.far[i][k] + this.far[k][j];
      if (d < this.far[i][j]) { this.far[i][j] = d; this.via[i][j] = this.via[i][k]; }
    }
  }

  private furnish(seed: number) {
    this.streets.forEach((street, i) => {
      for (const [side, share] of [[1, 0.3], [-1, 0.7]] as const) {
        const along = street.length * share, zone = this.at(i, along, side * 7), door = this.at(i, along, side * 10.6);
        this.spots.push({ ...zone, street: i, along, door: { ...door, heading: Math.atan2(zone.x - door.x, zone.z - door.z) } });
      }
      if (hash(seed, i, 5) < 0.24) {
        this.ramps.push({ ...this.at(i, street.length / 2, 0), heading: Math.atan2(street.tx, street.tz) + (hash(seed, i, 6) < 0.5 ? Math.PI : 0) });
      }
      for (let k = 0; k < 5; k++) {
        const side = hash(seed, i * 8 + k, 8) < 0.5 ? 1 : -1, along = 20 + hash(seed, i * 8 + k, 9) * (street.length - 40);
        if (Math.abs(along - street.length * (side > 0 ? 0.3 : 0.7)) < 10) continue;
        this.props.push({ ...this.at(i, along, side * (9.6 + hash(seed, i * 8 + k, 10))), kind: k % 2, heading: hash(seed, i * 8 + k, 11) * 6.28 });
      }
    });
    this.open.forEach(({ kind, quad, center }, i) => {
      if (kind === 'plaza') return void this.obstacles.push({ ...center, r: 5.2, kind: 'fountain' });
      const across = quad[i % 2 ? 1 : 2], heading = Math.atan2(across.x - center.x, across.z - center.z);
      this.ramps.push({ ...center, heading });
      const fx = Math.sin(heading), fz = Math.cos(heading);
      for (let k = 0; k < 40; k++) {
        const x = center.x + (hash(seed + i, k, 12) - 0.5) * SPACING, z = center.z + (hash(seed + i, k, 13) - 0.5) * SPACING;
        const beside = Math.abs((x - center.x) * fz - (z - center.z) * fx);
        // Leave the way to and from the ramp clear.
        if (beside < 9 || !inside(quad, x, z) || this.nearest(x, z).dist < STREET.wall + 4) continue;
        if (this.obstacles.some((o) => Math.hypot(o.x - x, o.z - z) < 9)) continue;
        this.obstacles.push({ x, z, r: 0.5, kind: 'tree' });
      }
    });
  }

  /** Point on a street, `along` metres from its start and `d` metres left of the centre. */
  at(street: number, along: number, d: number): P {
    const { x, z, tx, tz } = this.streets[street];
    return { x: x + tx * along + tz * d, z: z + tz * along - tx * d };
  }

  /** Terrain without ramps. */
  height(x: number, z: number) {
    return 12 + (this.map.height(x, z) - 6) * 1.8;
  }

  /** What wheels rest on: the terrain and any ramp. */
  ground(x: number, z: number) {
    let y = this.height(x, z);
    for (const r of this.ramps) {
      const dx = x - r.x, dz = z - r.z;
      if (Math.abs(dx) > 8 || Math.abs(dz) > 8) continue;
      const fx = Math.sin(r.heading), fz = Math.cos(r.heading), u = dx * fx + dz * fz;
      if (Math.abs(u) < RAMP.length / 2 && Math.abs(dx * fz - dz * fx) < RAMP.halfWidth) y += RAMP.height * (u / RAMP.length + 0.5);
    }
    return y;
  }

  /** Closest street, with the closest point on its centreline. */
  nearest(x: number, z: number) {
    let best = Infinity, street = 0, along = 0;
    for (let i = 0; i < this.streets.length; i++) {
      const s = this.streets[i], dx = x - s.x, dz = z - s.z;
      const t = Math.max(0, Math.min(s.length, dx * s.tx + dz * s.tz)), ex = dx - s.tx * t, ez = dz - s.tz * t, q = ex * ex + ez * ez;
      if (q < best) { best = q; street = i; along = t; }
    }
    return { street, along, dist: Math.sqrt(best), ...this.at(street, along, 0) };
  }

  blockAt(x: number, z: number) {
    return this.open.find((o) => inside(o.quad, x, z));
  }

  /** Metres from the nearest drivable centreline, and 0 anywhere in an open block. */
  distance = (x: number, z: number) => (this.blockAt(x, z) ? 0 : this.nearest(x, z).dist);

  /** Street distance between two spots. */
  between(from: Spot, to: Spot) {
    if (from.street === to.street) return Math.abs(from.along - to.along);
    return this.way(from.street, from.along, to).length;
  }

  /** Street distance to a spot and the nodes on the way, from a point on a street. */
  private way(street: number, along: number, to: Spot) {
    const s = this.streets[street], t = this.streets[to.street];
    let length = Infinity, first = -1, last = -1;
    for (const [n, d] of [[s.a, along], [s.b, s.length - along]]) for (const [m, e] of [[t.a, to.along], [t.b, t.length - to.along]]) {
      const all = d + this.far[n][m] + e;
      if (all < length) { length = all; first = n; last = m; }
    }
    const nodes = [first];
    while (nodes.at(-1) !== last) nodes.push(this.via[nodes.at(-1)!][last]);
    return { length, nodes };
  }

  /** Way to a spot from anywhere: corner points in driving order, ending at the spot. */
  route(x: number, z: number, to: Spot): { points: P[]; length: number } {
    const here = this.nearest(x, z);
    const from = { x: here.x, z: here.z };
    if (here.street === to.street) return { points: [from, to], length: Math.abs(here.along - to.along) };
    const { nodes, length } = this.way(here.street, here.along, to);
    return { points: [from, ...nodes.map((n) => this.nodes[n]), to], length };
  }

  /** Point `ahead` metres along a route, or its end. */
  static along(points: P[], ahead: number): P {
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1], b = points[i], d = Math.hypot(b.x - a.x, b.z - a.z);
      if (d >= ahead) return { x: a.x + ((b.x - a.x) * ahead) / d, z: a.z + ((b.z - a.z) * ahead) / d };
      ahead -= d;
    }
    return points[points.length - 1];
  }
}

export function inside(quad: P[], x: number, z: number) {
  let sign = 0;
  for (let i = 0; i < quad.length; i++) {
    const a = quad[i], b = quad[(i + 1) % quad.length], c = Math.sign((b.x - a.x) * (z - a.z) - (b.z - a.z) * (x - a.x));
    if (c && sign && c !== sign) return false;
    sign ||= c;
  }
  return true;
}
