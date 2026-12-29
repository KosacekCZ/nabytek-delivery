import { angleDiff } from './car.ts';
import { hash } from './delivery.ts';
import { LAYOUTS, type Layout, type OpenKind, type StreetKind } from './layouts.ts';
import type { MapDef } from './maps.ts';
import { TramLine } from './trams.ts';

export interface P { x: number; z: number }
/** Half widths of the carriageway and of everything between the house fronts, and how far from the middle traffic drives. */
export interface Profile { road: number; wall: number; lane: number }
/** A two-way street from node `a` to node `b`, as evenly spaced points. */
export interface Street extends Profile {
  a: number; b: number; kind: StreetKind; length: number;
  points: P[];
  step: number;
  /** Distance from each end at which lanes, markings and queues stop. */
  trim: [a: number, b: number];
  box: [x0: number, z0: number, x1: number, z1: number];
}
/** A roundabout. `r` is added to the street round it, and `island` is the solid middle. Traffic goes anticlockwise. */
export interface Round extends P { node: number; r: number; island: number }
/** A block without buildings that can be driven across, bounded by four streets. */
export interface OpenBlock { kind: OpenKind; quad: P[]; center: P }
export interface Ramp extends P { heading: number }
/** Somewhere to stop at the kerb. `door` is where the customer stands, facing the road. */
export interface Spot extends P { street: number; along: number; door: P & { heading: number } }
/** Something light on the pavement that flies off when it is hit. `kind` is one of PROP. */
export interface Prop extends P { kind: number; heading: number }
export const PROP = { boxes: 0, cone: 1, bench: 2, bin: 3 };
/** Solid all round. A `sight` has the id of what stands there, or none if it only belongs to the one before. */
export interface Obstacle extends P { r: number; kind: 'tree' | 'fountain' | 'tank' | 'church' | 'sight'; id?: string; heading?: number }
/** A tram stop behind the pavement of an avenue, on its left or right side. */
export interface Stop { street: number; along: number; side: 1 | -1; name: string }

export const STREETS: Record<StreetKind, Profile> = {
  lane: { road: 5.5, wall: 9.5, lane: 2.7 },
  street: { road: 7, wall: 12, lane: 3.4 },
  avenue: { road: 10.5, wall: 15.5, lane: 5.6 },
};
/** The ordinary street. Distances to the edge of others are given as if they were as wide as this one. */
export const STREET = STREETS.street;
/** Metres kept free of lanes at an ordinary junction. */
const TRIM = 13;
/** The island of a roundabout is this much smaller than its `r`. */
export const ISLAND = 4;
export const RAMP = { length: 10, halfWidth: 2.2, height: 1.7 };

/** Way across a roundabout: points with the distance to each. */
export interface Path { points: P[]; at: number[]; length: number }

/** The open street network of a city, for driving anywhere. Built from the map id alone, so every machine gets the same one. */
/** Whether a map has a street plan for the open city. Without one it is only a race circuit. */
export const hasCity = (map: MapDef) => map.id in LAYOUTS;

export class City {
  readonly nodes: P[] = [];
  readonly streets: Street[] = [];
  /** Street indexes at each node. */
  readonly exits: number[][] = [];
  readonly rounds: Round[] = [];
  /** The roundabout at each node that is one. */
  readonly roundAt: (Round | undefined)[] = [];
  readonly open: OpenBlock[] = [];
  readonly ramps: Ramp[] = [];
  readonly spots: Spot[] = [];
  readonly props: Prop[] = [];
  readonly obstacles: Obstacle[] = [];
  readonly stops: Stop[] = [];
  /** The street where a shift starts. */
  readonly start: number;
  readonly layout: Layout;
  readonly tram?: TramLine;
  /** The pavement in front of the hospital, facing the road. */
  readonly hospital: P & { heading: number };
  /** Shortest street distance and first node on the way, for every pair of nodes. */
  private far: number[][] = [];
  private via: number[][] = [];
  /** Street between neighbouring nodes. */
  private link: number[][] = [];
  private paths = new Map<number, Path>();

  constructor(readonly map: MapDef) {
    const seed = [...map.id].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 9973, 7);
    this.layout = LAYOUTS[map.id];
    this.start = this.layStreets();
    this.findRoutes();
    const ids = Object.keys(this.layout.nodes), stops = this.layout.tram?.split(' ').map((n) => ids.indexOf(n));
    this.placeStops();
    if (stops) this.tram = new TramLine(this, stops);
    this.furnish(seed);
    this.hospital = this.findHospital();
  }

  private layStreets() {
    const { nodes, streets, open, start } = this.layout, ids = Object.keys(nodes), ends = (s: string) => s.split(' ').map((n) => ids.indexOf(n));
    ids.forEach((id, node) => {
      const [x, z, r] = nodes[id], round = r ? { x, z, node, r, island: r - ISLAND } : undefined;
      this.nodes.push({ x, z });
      this.exits.push([]);
      this.roundAt.push(round);
      if (round) this.rounds.push(round);
    });
    for (const [names, kind = 'street', bow = 0, bow2 = bow] of streets) {
      const [a, b] = ends(names);
      this.exits[a].push(this.streets.length);
      this.exits[b].push(this.streets.length);
      this.streets.push({ a, b, kind, ...STREETS[kind], ...bend(this.nodes[a], this.nodes[b], bow, bow2), trim: [0, 0] });
    }
    // Lanes stop short of whatever crosses them, and further from a sharp corner.
    this.streets.forEach((s, i) => {
      s.trim = [s.a, s.b].map((node) => {
        const round = this.roundAt[node];
        if (round) return round.r + TRIM;
        const out = this.leaving(i, node);
        return Math.min(28, Math.max(TRIM, ...this.exits[node].filter((e) => e !== i).map((e) => {
          const turn = Math.abs(angleDiff(this.leaving(e, node), out));
          return turn > 2.4 ? 0 : (this.streets[e].road + s.road * Math.cos(turn)) / Math.sin(turn) + 5;
        })));
      }) as [number, number];
    });
    for (const [kind, corners] of open) {
      const quad = ends(corners).map((n) => this.nodes[n]);
      this.open.push({ kind, quad, center: { x: quad.reduce((s, p) => s + p.x, 0) / 4, z: quad.reduce((s, p) => s + p.z, 0) / 4 } });
    }
    const [a, b] = ends(start);
    return this.streets.findIndex((s) => s.a === a && s.b === b);
  }

  /** Heading in which a street leaves one of its nodes. */
  private leaving(street: number, node: number) {
    const s = this.streets[street];
    return s.a === node ? this.heading(street, 0) : this.heading(street, s.length) + Math.PI;
  }

  private findRoutes() {
    const n = this.nodes.length;
    this.far = this.nodes.map((_, i) => this.nodes.map((_, j) => (i === j ? 0 : Infinity)));
    this.via = this.nodes.map(() => this.nodes.map((_, j) => j));
    this.link = this.nodes.map(() => []);
    this.streets.forEach(({ a, b, length }, i) => {
      this.far[a][b] = this.far[b][a] = length;
      this.link[a][b] = this.link[b][a] = i;
    });
    for (let k = 0; k < n; k++) for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      const d = this.far[i][k] + this.far[k][j];
      if (d < this.far[i][j]) { this.far[i][j] = d; this.via[i][j] = this.via[i][k]; }
    }
  }

  /** On both sides of every avenue that is long enough and not a bridge, or of every other one if there are many. */
  private placeStops() {
    const { river, stops: names, tram } = this.layout, avenues = this.streets.flatMap(({ kind, length, trim }, i) => (kind === 'avenue' && length - trim[0] - trim[1] > 50
      && [0, 0.25, 0.5, 0.75, 1].every((t) => { const p = this.at(i, t * length, 0); return !river || river.bank(p.x, p.z) > 12; }) ? [i] : []));
    avenues.filter((_, n) => tram || n % 2 === 0).forEach((street, n) => {
      for (const side of [1, -1] as const) this.stops.push({ street, along: this.part(street, 0.5), side, name: names[n % names.length] });
    });
  }

  private findHospital() {
    const { hospital: [name, share, side], nodes } = this.layout, ids = Object.keys(nodes), [a, b] = name.split(' ').map((n) => ids.indexOf(n));
    const street = this.streets.findIndex((s) => s.a === a && s.b === b), { length, wall } = this.streets[street], along = share * length;
    return { ...this.at(street, along, side * (wall - 2)), heading: this.heading(street, along) - (side * Math.PI) / 2 };
  }

  private furnish(seed: number) {
    this.streets.forEach((street, i) => {
      const { road, wall, kind } = street, room = street.length - street.trim[0] - street.trim[1];
      for (const [side, share] of [[1, 0.23], [-1, 0.77]] as const) {
        const along = this.part(i, share), zone = this.at(i, along, side * road), door = this.at(i, along, side * (wall - 1.4));
        this.spots.push({ ...zone, street: i, along, door: { ...door, heading: Math.atan2(zone.x - door.x, zone.z - door.z) } });
      }
      if (kind !== 'lane' && room > 60 && !this.tram?.streets.has(i) && hash(seed, i, 5) < (this.tram ? 0.4 : 0.27)) {
        const along = this.part(i, 0.5);
        this.ramps.push({ ...this.at(i, along, 0), heading: this.heading(i, along) + (hash(seed, i, 6) < 0.5 ? Math.PI : 0) });
      }
      for (let k = 0; k < 5; k++) {
        const side = hash(seed, i * 8 + k, 8) < 0.5 ? 1 : -1, share = 0.05 + hash(seed, i * 8 + k, 9) * 0.9;
        if (Math.abs(share - (side > 0 ? 0.23 : 0.77)) * room < 10) continue;
        this.props.push({ ...this.at(i, this.part(i, share), side * (wall - 2.4 + hash(seed, i * 8 + k, 10))), kind: k % 2, heading: hash(seed, i * 8 + k, 11) * 6.28 });
      }
      // Benches by the house fronts, each with a trash can. Clear of the spots, which are on the other side there.
      for (const [side, share] of [[-1, 0.3], [1, 0.7]] as const) {
        const along = this.part(i, share), sit = this.at(i, along, side * (wall - 1.1)), heading = this.heading(i, along) - (side * Math.PI) / 2;
        const bin = this.at(i, along + (share < 0.5 ? -1.7 : 1.7), side * (wall - 1));
        if ([sit, bin].some((p) => this.props.some((o) => Math.hypot(o.x - p.x, o.z - p.z) < 1.6))) continue;
        this.props.push({ ...sit, kind: PROP.bench, heading }, { ...bin, kind: PROP.bin, heading });
      }
    });
    for (const [id, x, z, r, heading] of this.layout.standing) {
      this.obstacles.push({ x, z, r, kind: 'sight', id, heading });
      // The letters are a long row, not a round thing.
      if (id === 'letters') for (let k = -4; k <= 4; k++) if (k) this.obstacles.push({ x: x + k * 2.7 - 0.4, z, r, kind: 'sight' });
    }
    this.open.forEach(({ kind, quad, center }, i) => {
      if (kind === 'plaza') {
        this.obstacles.push({ ...center, r: 5.2, kind: 'fountain' });
        this.seats(center, 9, 6);
        return;
      }
      if (kind === 'church') return void this.obstacles.push({ ...center, r: 15, kind: 'church' });
      const across = quad[i % 2 ? 1 : 2], heading = Math.atan2(across.x - center.x, across.z - center.z);
      this.ramps.push({ ...center, heading });
      const fx = Math.sin(heading), fz = Math.cos(heading), yard = kind === 'yard', r = yard ? 3.6 : 0.5;
      const reach = Math.max(...quad.map((p) => Math.max(Math.abs(p.x - center.x), Math.abs(p.z - center.z)))) * 2;
      for (let k = 0; k < (yard ? 40 : 160); k++) {
        const x = center.x + (hash(seed + i, k, 12) - 0.5) * reach, z = center.z + (hash(seed + i, k, 13) - 0.5) * reach;
        const beside = Math.abs((x - center.x) * fz - (z - center.z) * fx);
        // Leave the way to and from the ramp clear.
        if (beside < 9 + r || !inside(quad, x, z) || this.distance(x, z, true) < STREET.wall + 4 + r) continue;
        if (this.obstacles.some((o) => Math.hypot(o.x - x, o.z - z) < 8 + r * 2.5)) continue;
        this.obstacles.push({ x, z, r, kind: yard ? 'tank' : 'tree' });
      }
    });
    for (const o of this.obstacles) if (o.id === 'petrin' || o.id === 'metronome') this.seats(o, o.r + 3, 4);
  }

  /** Benches round something worth looking at, with a trash can beside every other one. */
  private seats({ x, z }: P, r: number, n: number) {
    const free = (p: P) => this.obstacles.every((o) => Math.hypot(o.x - p.x, o.z - p.z) > o.r + 1.2);
    for (let k = 0; k < n; k++) {
      const a = ((k + 0.5) / n) * Math.PI * 2, on = (b: number) => ({ x: x + Math.sin(b) * r, z: z + Math.cos(b) * r }), seat = on(a), bin = on(a + 1.8 / r);
      if (free(seat)) this.props.push({ ...seat, kind: PROP.bench, heading: a + Math.PI });
      if (k % 2 && free(bin)) this.props.push({ ...bin, kind: PROP.bin, heading: a });
    }
  }

  /** Metres from the start of a street to a share of the part between its junctions. */
  part(street: number, share: number) {
    const { length, trim: [a, b] } = this.streets[street];
    return a + (length - a - b) * share;
  }

  /** Point on a street, `along` metres from its start and `d` metres left of the centre. Carries straight on past the ends. */
  at(street: number, along: number, d: number): P {
    const { points, step } = this.streets[street], i = Math.max(0, Math.min(points.length - 2, Math.floor(along / step))), t = along / step - i;
    const a = points[i], b = points[i + 1], h = d ? this.heading(street, along) : 0;
    return { x: a.x + (b.x - a.x) * t + Math.cos(h) * d, z: a.z + (b.z - a.z) * t - Math.sin(h) * d };
  }

  /** Direction from a to b at a place on a street. */
  heading(street: number, along: number) {
    const { points, step } = this.streets[street], n = points.length - 1, f = Math.max(0, Math.min(n, along / step)), i = Math.min(n - 1, Math.floor(f));
    // Direction at a point is that of its neighbours, so it changes smoothly in between.
    const dir = (k: number) => {
      const a = points[Math.max(0, k - 1)], b = points[Math.min(n, k + 1)];
      return Math.atan2(b.x - a.x, b.z - a.z);
    };
    const from = dir(i);
    return from + angleDiff(dir(i + 1), from) * (f - i);
  }

  /** Terrain without ramps. */
  height(x: number, z: number) {
    const { relief, river } = this.layout, h = 12 + (this.map.height(x, z) - 6) * 1.8 + (relief?.(x, z) ?? 0);
    return river ? river.valley(h, x, z) : h;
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

  /** Closest street by its centreline, with the closest point there. */
  nearest(x: number, z: number) {
    let best = Infinity, street = 0, along = 0;
    this.streets.forEach((s, i) => {
      if (boxDistance(s, x, z) >= best) return;
      const c = closest(s, x, z);
      if (c.dist < best) { best = c.dist; street = i; along = c.along; }
    });
    return { street, along, dist: best, ...this.at(street, along, 0) };
  }

  /** Distance from the middle of the road, as if every street and roundabout were as wide as STREET, and the direction away from it. */
  edge(x: number, z: number) {
    let dist = Infinity, px = x, pz = z;
    for (const s of this.streets) {
      const extra = s.wall - STREET.wall;
      if (boxDistance(s, x, z) - extra >= dist) continue;
      const c = closest(s, x, z);
      if (c.dist - extra < dist) { dist = c.dist - extra; px = c.x; pz = c.z; }
    }
    for (const o of this.rounds) {
      const d = Math.hypot(x - o.x, z - o.z) - o.r;
      if (d < dist) { dist = d; px = o.x; pz = o.z; }
    }
    const l = Math.hypot(x - px, z - pz) || 1;
    return { dist, nx: (x - px) / l, nz: (z - pz) / l };
  }

  blockAt(x: number, z: number) {
    return this.open.find((o) => inside(o.quad, x, z));
  }

  /** Metres from the middle of the road, as in `edge`, and 0 anywhere in an open block unless only `streets` count. */
  distance = (x: number, z: number, streets = false) => (!streets && this.blockAt(x, z) ? 0 : this.edge(x, z).dist);

  /** Way across a roundabout from the end of one lane to the start of another. */
  path(node: number, from: number, to: number, p: P, q: P): Path {
    const key = from * 1000 + to, known = this.paths.get(key);
    if (known) return known;
    let points = [p, ...arc(this.roundAt[node]!, p, q, 1.5, 0.45), q];
    // Round off where the lanes meet the circle.
    for (let i = 0; i < 3; i++) {
      points = [p, ...points.slice(1).flatMap((b, k) => {
        const a = points[k];
        return [{ x: a.x * 0.75 + b.x * 0.25, z: a.z * 0.75 + b.z * 0.25 }, { x: a.x * 0.25 + b.x * 0.75, z: a.z * 0.25 + b.z * 0.75 }];
      }), q];
    }
    const at = [0];
    for (let i = 1; i < points.length; i++) at.push(at[i - 1] + Math.hypot(points[i].x - points[i - 1].x, points[i].z - points[i - 1].z));
    const path = { points, at, length: at[at.length - 1] };
    this.paths.set(key, path);
    return path;
  }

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

  /** Way to a spot from anywhere: points along the streets in driving order, ending at the spot. */
  route(x: number, z: number, to: Spot): { points: P[]; length: number } {
    const here = this.nearest(x, z), points: P[] = [];
    /** Follow a street from one place to another, leaving out the far end. */
    const follow = (street: number, from: number, end: number) => {
      const { step, points: all } = this.streets[street];
      points.push(this.at(street, from, 0));
      if (end > from) for (let i = Math.floor(from / step) + 1; i * step < end - 0.1; i++) points.push(all[i]);
      else for (let i = Math.ceil(from / step) - 1; i * step > end + 0.1; i--) points.push(all[i]);
    };
    if (here.street === to.street) {
      follow(here.street, here.along, to.along);
      return { points: [...points, to], length: Math.abs(here.along - to.along) };
    }
    const { nodes, length } = this.way(here.street, here.along, to), endOf = (street: number, node: number) => (this.streets[street].a === node ? 0 : this.streets[street].length);
    follow(here.street, here.along, endOf(here.street, nodes[0]));
    for (let i = 1; i < nodes.length; i++) {
      const street = this.link[nodes[i - 1]][nodes[i]];
      follow(street, endOf(street, nodes[i - 1]), endOf(street, nodes[i]));
    }
    follow(to.street, endOf(to.street, nodes[nodes.length - 1]), to.along);
    points.push(to);
    for (const node of nodes) {
      const round = this.roundAt[node];
      if (round) goRound(points, round, x, z);
    }
    return { points, length };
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

/** Points round a roundabout, anticlockwise from beside `p` to beside `q`. */
function arc(o: Round, p: P, q: P, out: number, ease: number): P[] {
  const from = Math.atan2(p.x - o.x, p.z - o.z), r = o.r + out;
  let span = (Math.atan2(q.x - o.x, q.z - o.z) - from + Math.PI * 4) % (Math.PI * 2);
  if (span < 0.3) span += Math.PI * 2;
  const cut = Math.min(ease, span * 0.4), n = Math.max(2, Math.ceil((span - cut * 2) / 0.25));
  return Array.from({ length: n + 1 }, (_, i) => {
    const a = from + cut + ((span - cut * 2) * i) / n;
    return { x: o.x + Math.sin(a) * r, z: o.z + Math.cos(a) * r };
  });
}

/** Replace the part of a route that crosses a roundabout with the way round it. */
function goRound(points: P[], o: Round, x: number, z: number) {
  const near = (p: P) => Math.hypot(p.x - o.x, p.z - o.z) < o.r + 5, first = points.findIndex(near);
  if (first < 0) return;
  let last = first;
  while (last < points.length - 1 && near(points[last + 1])) last++;
  if (last === points.length - 1) return;
  // A van on the roundabout already carries on from where it is.
  const here = { x, z }, from = first > 0 ? points[first - 1] : near(here) ? here : points[0];
  points.splice(first, last - first + 1, ...arc(o, from, points[last + 1], 1, 0.15));
}

/** Smooth street between two nodes, bowing `u` and `v` metres to the left at a third and two thirds of the way. */
function bend(a: P, b: P, u: number, v: number): Pick<Street, 'points' | 'step' | 'length' | 'box'> {
  const dx = b.x - a.x, dz = b.z - a.z, l = Math.hypot(dx, dz), nx = dz / l, nz = -dx / l, n = u || v ? 64 : 1;
  const fine = Array.from({ length: n + 1 }, (_, i) => {
    // A curve through both offsets that is 0 at the ends
    const t = i / n, d = 13.5 * t * (1 - t) * (u * (2 / 3 - t) + v * (t - 1 / 3));
    return { x: a.x + dx * t + nx * d, z: a.z + dz * t + nz * d };
  });
  const at = [0];
  for (let i = 1; i <= n; i++) at.push(at[i - 1] + Math.hypot(fine[i].x - fine[i - 1].x, fine[i].z - fine[i - 1].z));
  const length = at[n], count = n > 1 ? Math.round(length / 9) : 1, step = length / count, points: P[] = [];
  for (let i = 0, j = 0; i <= count; i++) {
    while (j < n - 1 && at[j + 1] < i * step) j++;
    const p = fine[j], q = fine[j + 1], t = i === count ? 1 : (i * step - at[j]) / (at[j + 1] - at[j]);
    points.push(i === count ? { ...b } : { x: p.x + (q.x - p.x) * t, z: p.z + (q.z - p.z) * t });
  }
  const xs = points.map((p) => p.x), zs = points.map((p) => p.z);
  return { points, step, length, box: [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)] };
}

/** Never more than the distance to the street. */
function boxDistance({ box: [x0, z0, x1, z1] }: Street, x: number, z: number) {
  const dx = Math.max(x0 - x, 0, x - x1), dz = Math.max(z0 - z, 0, z - z1);
  return Math.sqrt(dx * dx + dz * dz);
}

function closest({ points, step, length }: Street, x: number, z: number) {
  let best = Infinity, along = 0, px = 0, pz = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i], ux = b.x - a.x, uz = b.z - a.z;
    const t = Math.max(0, Math.min(1, ((x - a.x) * ux + (z - a.z) * uz) / (ux * ux + uz * uz))), ex = a.x + ux * t, ez = a.z + uz * t, q = (x - ex) ** 2 + (z - ez) ** 2;
    if (q < best) { best = q; along = (i - 1 + t) * step; px = ex; pz = ez; }
  }
  return { dist: Math.sqrt(best), along: Math.min(length, along), x: px, z: pz };
}
