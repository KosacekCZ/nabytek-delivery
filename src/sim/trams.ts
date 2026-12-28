import { angleDiff, type Body } from './car.ts';
import type { City, P } from './city.ts';
import { CAR, DT, TICK_RATE } from './config.ts';

/** The kinds of tram, with the lengths of their sections from the front, in metres. Their models are in render/tramModels.ts. */
export const TRAM_KINDS = [
  { id: 'T15', sections: [8.6, 8, 8.6] },
  { id: 'K2', sections: [9.2, 9.2] },
  { id: 'T14', sections: [6.6, 4, 5.6, 4, 6.6] },
] as const;
export const TRAM = {
  halfWidth: 1.25,
  height: 3.3,
  /** Between two sections. */
  joint: 0.5,
  cruise: 11,
  accel: 1.6,
  brake: 5,
  /** Sideways acceleration in bends, and the slowest it takes one. */
  bend: 2.4,
  slowest: 4.5,
  /** How far ahead it keeps junctions clear and looks for things on the track. */
  claim: 45,
  look: 32,
  /** Free space it leaves in front of an obstacle, and before a junction for its zebra crossing. */
  gap: 3.5,
  /** Foresight for people about to cross, in ticks, and the pace at which it expects to pass them at least. */
  foresee: 8 * TICK_RATE, passing: 4.5,
  /** Distance of each track of a double line from the middle of the street. */
  track: 1.3,
  /** Ticks at each stop, and how far the nose goes past the middle of the shelter. */
  dwell: 3.5 * TICK_RATE, past: 11,
  /** Ticks between two rings of the bell. */
  bell: 90,
};
export const tramLength = (kind: number) => TRAM_KINDS[kind].sections.reduce((sum, l) => sum + l + TRAM.joint, -TRAM.joint);

/** A tram, by the place of its nose along the line. `call` is the last stop it was at and `wait` the time it has stood at the next. Only `s` and `v` are sent to guests. */
export interface Tram { s: number; v: number; rang: number; call: number; wait: number }

const STEP = 2;

/** A closed line through the streets: one track in the middle, and on avenues one on each side of it. */
export class TramLine {
  readonly length: number;
  readonly points: P[];
  readonly step: number;
  readonly streets = new Set<number>();
  /** Where the line crosses other traffic, by the place along it. */
  readonly junctions: { node: number; from: number; to: number }[] = [];
  /** Where the nose is when it stands at a stop. */
  readonly calls: number[];
  /** Speed a tram may have at each point. */
  private limit: number[];

  /** `side` is 1 for the track on the right of an avenue and -1 for the one on the left. */
  constructor(city: City, nodes: number[], side: 1 | -1 = 1) {
    const legs = nodes.map((from, i) => {
      const to = nodes[(i + 1) % nodes.length], id = city.exits[from].find((e) => city.streets[e].a === to || city.streets[e].b === to);
      if (id === undefined) throw new Error(`No street for trams from node ${from} to ${to}`);
      this.streets.add(id);
      const s = city.streets[id], back = s.b === from, d = (s.kind === 'avenue' ? TRAM.track * side : 0) * (back ? 1 : -1);
      const [enter, leave] = back ? [s.length - s.trim[1], s.trim[0]] : [s.trim[0], s.length - s.trim[1]];
      const pose = (along: number) => ({ ...city.at(id, along, d), heading: city.heading(id, along) + (back ? Math.PI : 0) });
      return { id, back, to, pose, enter, leave };
    });
    const rough: P[] = [], ends: { node: number; p: P; q: P }[] = [];
    legs.forEach(({ to, pose, enter, leave }, i) => {
      const n = Math.ceil(Math.abs(leave - enter) / STEP);
      for (let k = 0; k <= n; k++) rough.push(pose(enter + ((leave - enter) * k) / n));
      const next = legs[(i + 1) % legs.length], p = pose(leave), q = next.pose(next.enter), curve = across(p, q);
      rough.push(...curve);
      ends.push({ node: to, p, q });
    });
    const line = resample(smooth(rough));
    this.points = line.points; this.step = line.step; this.length = line.points.length * line.step;
    for (const { node, p, q } of ends) this.junctions.push({ node, from: this.closest(p.x, p.z).s, to: this.closest(q.x, q.z).s });
    // Doors open on the right
    this.calls = legs.flatMap(({ id, back, pose }) => city.stops.filter((o) => o.street === id && o.side === (back ? 1 : -1)).map(({ along }) => {
      const p = pose(along);
      return this.wrap(this.closest(p.x, p.z).s + TRAM.past);
    }));
    this.limit = this.speeds();
  }

  /** Slow in bends, and in time for them. */
  private speeds() {
    const n = this.points.length, v = this.points.map((_, i) => {
      const turn = Math.abs(angleDiff(this.pose((i + 2) * this.step).heading, this.pose((i - 2) * this.step).heading)) / (4 * this.step);
      return Math.max(TRAM.slowest, Math.min(TRAM.cruise, Math.sqrt(TRAM.bend / Math.max(1e-4, turn))));
    });
    for (let k = 0; k < n * 2; k++) {
      const i = k % n, j = n - 1 - i;
      v[i] = Math.min(v[i], Math.sqrt(v[(i + n - 1) % n] ** 2 + 2 * TRAM.accel * this.step));
      v[j] = Math.min(v[j], Math.sqrt(v[(j + 1) % n] ** 2 + TRAM.brake * 0.4 * this.step));
    }
    return v;
  }

  wrap(s: number) { return ((s % this.length) + this.length) % this.length; }
  /** Metres from one place forward to another. */
  ahead(from: number, to: number) { return this.wrap(to - from); }
  speed(s: number) { return this.limit[Math.floor(this.wrap(s) / this.step) % this.limit.length]; }

  pose(s: number) {
    const { points, step } = this, n = points.length, f = this.wrap(s) / step, i = Math.floor(f) % n, t = f - Math.floor(f);
    const a = points[i], b = points[(i + 1) % n], z = points[(i + n - 1) % n], c = points[(i + 2) % n];
    const from = Math.atan2(b.x - z.x, b.z - z.z), to = Math.atan2(c.x - a.x, c.z - a.z);
    return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, heading: from + angleDiff(to, from) * t };
  }

  /** Closest place on `span` metres of the line from `start` on, by default all of it. */
  closest(x: number, z: number, start = 0, span = this.length) {
    const { points, step } = this, n = points.length, first = Math.floor(start / step), last = Math.ceil((start + span) / step);
    let best = Infinity, s = start;
    for (let k = first; k < last; k++) {
      const a = points[((k % n) + n) % n], b = points[(((k + 1) % n) + n) % n], ux = b.x - a.x, uz = b.z - a.z;
      const at = Math.max(start, Math.min(start + span, (k + Math.max(0, Math.min(1, ((x - a.x) * ux + (z - a.z) * uz) / (ux * ux + uz * uz)))) * step)), t = at / step - k;
      const q = (a.x + ux * t - x) ** 2 + (a.z + uz * t - z) ** 2;
      if (q < best) { best = q; s = at; }
    }
    return { s, dist: Math.sqrt(best) };
  }
}

/** Curve over a junction from one heading to another. */
function across(p: P & { heading: number }, q: P & { heading: number }): P[] {
  const l = Math.hypot(q.x - p.x, q.z - p.z), k = l * 0.38, n = Math.ceil(l / STEP);
  const bx = p.x + Math.sin(p.heading) * k, bz = p.z + Math.cos(p.heading) * k, cx = q.x - Math.sin(q.heading) * k, cz = q.z - Math.cos(q.heading) * k;
  return Array.from({ length: n - 1 }, (_, i) => {
    const t = (i + 1) / n, u = 1 - t, mix = (a: number, b: number, c: number, d: number) => u * u * u * a + 3 * u * u * t * b + 3 * u * t * t * c + t * t * t * d;
    return { x: mix(p.x, bx, cx, q.x), z: mix(p.z, bz, cz, q.z) };
  });
}

/** Take the corners off where straight pieces meet. */
function smooth(points: P[]) {
  for (let pass = 0; pass < 6; pass++) points = points.map((p, i) => {
    const a = points[(i + points.length - 1) % points.length], b = points[(i + 1) % points.length];
    return { x: (a.x + p.x * 2 + b.x) / 4, z: (a.z + p.z * 2 + b.z) / 4 };
  });
  return points;
}

/** The same closed line with its points evenly spaced. */
function resample(points: P[]) {
  const legs = points.map((a, i) => { const b = points[(i + 1) % points.length]; return Math.hypot(b.x - a.x, b.z - a.z); });
  const length = legs.reduce((s, l) => s + l, 0), n = Math.round(length / STEP), step = length / n;
  let i = 0, passed = 0;
  return {
    step, points: Array.from({ length: n }, (_, k) => {
      while (passed + legs[i] < k * step && i < legs.length - 1) passed += legs[i++];
      const a = points[i], b = points[(i + 1) % points.length], t = legs[i] ? (k * step - passed) / legs[i] : 0;
      return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t };
    }),
  };
}

/** One of each kind, evenly spread over the city's line. */
export const createTrams = (city: City): Tram[] => (city.tram ? TRAM_KINDS.map((_, i) => ({ s: (city.tram!.length * (i + 0.5)) / TRAM_KINDS.length, v: TRAM.cruise, rang: -TRAM.bell, call: -1, wait: 0 })) : []);

/** Junctions that a tram is on or about to cross, which other traffic keeps clear. */
export function claimed(trams: Tram[], line: TramLine) {
  const nodes = new Set<number>();
  trams.forEach((t, kind) => {
    for (const { node, from, to } of line.junctions) if (line.ahead(t.s, from) < TRAM.claim || line.ahead(from, t.s) < line.ahead(from, to) + tramLength(kind) + 2) nodes.add(node);
  });
  return nodes;
}

/**
 * One tick of the trams. They wait for whatever is on the track, and at junctions in `busy`.
 * `walking` tells who will be on the road at a later tick, as people cross without looking.
 * A player drives those in `held`, and none of the others moves on while they stand `still`.
 * Returns the players that a tram rang its bell at.
 */
export function stepTrams(trams: Tram[], line: TramLine, players: P[], others: P[], busy: Set<number>, tick: number, walking: (tick: number) => P[] = () => [], held = new Set<number>(), still = false) {
  const rung: number[] = [], every = TICK_RATE / 2, later = new Map<number, P[]>();
  trams.forEach((t, kind) => {
    if (held.has(kind)) return;
    let gap = Infinity;
    for (const { node, from } of line.junctions) {
      const left = line.ahead(t.s, from);
      if (left < TRAM.claim && busy.has(node)) gap = Math.min(gap, left > TRAM.gap ? left - TRAM.gap : left);
    }
    line.calls.forEach((s, i) => {
      // It may roll a little too far.
      const left = Math.max(0, line.ahead(t.s - 1, s) - 1);
      if (i === t.call || left > TRAM.look) return;
      gap = Math.min(gap, left);
      if (left > 0.6 || t.v > 0 || ++t.wait < TRAM.dwell) return;
      t.call = i;
      t.wait = 0;
    });
    const nose = line.pose(t.s);
    const inTheWay = (p: P) => {
      if (Math.abs(p.x - nose.x) > TRAM.look || Math.abs(p.z - nose.z) > TRAM.look) return false;
      const { s, dist } = line.closest(p.x, p.z, t.s, TRAM.look);
      // What stands beside the nose is not ahead of it.
      if (dist > TRAM.halfWidth + CAR.halfWidth || s <= t.s) return false;
      gap = Math.min(gap, Math.max(0, s - t.s - TRAM.gap));
      return true;
    };
    others.forEach(inTheWay);
    if (held.size || still) trams.forEach((o, i) => { if (i !== kind) gap = Math.min(gap, Math.max(0, line.ahead(t.s, o.s - tramLength(i)) - TRAM.gap)); });
    // Nobody may step in front of it, or walk into its side.
    const v = Math.max(t.v, TRAM.passing), long = tramLength(kind);
    if (line.junctions.some(({ from, to }) => line.ahead(t.s, from) < TRAM.look || line.ahead(t.s, to) < TRAM.look)) for (let k = every; k <= TRAM.foresee; k += every) {
      if (!later.has(k)) later.set(k, walking(tick + k));
      for (const p of later.get(k)!) {
        if (Math.abs(p.x - nose.x) > TRAM.look || Math.abs(p.z - nose.z) > TRAM.look) continue;
        const { s, dist } = line.closest(p.x, p.z, t.s, TRAM.look), left = s - t.s;
        if (dist > TRAM.halfWidth + 0.6 || left < 0.5 || k * DT < left / v - 0.5 || k * DT > (left + long) / v + 0.5) continue;
        gap = Math.min(gap, Math.max(0, left - TRAM.gap));
      }
    }
    players.forEach((p, id) => {
      if (!inTheWay(p) || t.v < 2 || tick - t.rang < TRAM.bell) return;
      t.rang = tick;
      rung.push(id);
    });
    const want = still ? 0 : Math.min(line.speed(t.s), gap < 0.1 ? 0 : Math.sqrt(2 * TRAM.brake * 0.7 * gap));
    t.v = Math.max(0, t.v + Math.max(-TRAM.brake * DT, Math.min(TRAM.accel * DT, want - t.v)));
  });
  rollTrams(trams, line);
  return rung;
}

/** Carry on at the same speed. */
export function rollTrams(trams: Tram[], line: TramLine) {
  for (const t of trams) t.s = line.wrap(t.s + t.v * DT);
}

/** Push a car out of any tram, which does not budge. Returns the speed of the hit. */
export function hitTrams(c: Body, trams: Tram[], line: TramLine, most = Infinity) {
  let worst = 0;
  const off = CAR.halfLength - CAR.halfWidth, reach = TRAM.halfWidth + CAR.halfWidth;
  trams.forEach((t, kind) => {
    const length = tramLength(kind), nose = line.pose(t.s);
    if (Math.abs(c.x - nose.x) > length + 4 || Math.abs(c.z - nose.z) > length + 4) return;
    for (const o of [off, -off]) {
      const x = c.x + Math.sin(c.heading) * o, z = c.z + Math.cos(c.heading) * o;
      const { s, dist } = line.closest(x, z, t.s - length + TRAM.halfWidth, length - TRAM.halfWidth * 2), deep = reach - dist;
      if (deep <= 0) continue;
      const p = line.pose(s), nx = dist > 1e-6 ? (p.x - x) / dist : Math.cos(p.heading), nz = dist > 1e-6 ? (p.z - z) / dist : -Math.sin(p.heading);
      const push = Math.min(deep, most);
      c.x -= nx * push;
      c.z -= nz * push;
      const hit = (c.vx - Math.sin(p.heading) * t.v) * nx + (c.vz - Math.cos(p.heading) * t.v) * nz;
      if (hit <= 0) continue;
      c.vx -= nx * hit * 1.3;
      c.vz -= nz * hit * 1.3;
      worst = Math.max(worst, hit);
    }
  });
  c.impact = Math.max(c.impact, worst);
  return worst;
}
