import { describe, expect, it } from 'vitest';
import { angleDiff, NO_INPUT } from '../src/sim/car.ts';
import { City, hasCity } from '../src/sim/city.ts';
import { createExpress, stepExpress } from '../src/sim/express.ts';
import { BARRICADE } from '../src/sim/items.ts';
import { MAPS } from '../src/sim/maps.ts';
import { crossing } from '../src/sim/pedestrians.ts';
import { TRAM, TRAM_KINDS, tramLength } from '../src/sim/trams.ts';
import type { Game } from '../src/net/protocol.ts';
import { human, network } from './network.ts';

const cities = MAPS.filter(hasCity).map((m) => new City(m)), praha = cities[0], line = praha.tram!;
const shift = (seed = 3) => {
  const w = createExpress(praha, [human(0)], 5, seed), { x, z } = praha.open[1].center;
  w.raceTick = 1;
  Object.assign(w.cars[0], { x: x + 9, z, y: praha.ground(x + 9, z) }); // Out of the way
  return w;
};
const idle = (w: ReturnType<typeof shift>, ticks: number, each = () => {}) => { for (let i = 0; i < ticks; i++) { stepExpress(w, [NO_INPUT], praha); each(); } };

describe('trams', () => {
  it('run in Praha only, one of each kind', () => {
    expect(createExpress(praha, [human(0)], 3, 1).trams.length).toBe(TRAM_KINDS.length);
    for (const c of cities.slice(1)) expect(createExpress(c, [human(0)], 3, 1).trams).toEqual([]);
  });

  it('have a smooth line on the road, without ramps', () => {
    for (let s = 0; s < line.length; s++) {
      const p = line.pose(s), q = line.pose(s + 1);
      expect(Math.abs(angleDiff(p.heading, q.heading))).toBeLessThan(0.16);
      expect(Math.abs(Math.hypot(q.x - p.x, q.z - p.z) - 1)).toBeLessThan(0.05);
      expect(praha.nearest(p.x, p.z).dist).toBeLessThan(7.5);
      for (const r of praha.ramps) expect(Math.hypot(r.x - p.x, r.z - p.z)).toBeGreaterThan(8);
    }
  });

  it.each([3, 8])('go round and round without touching the traffic or stopping it, seed %i', (seed) => {
    const w = shift(seed), gone = w.trams.map(() => 0);
    let last = w.trams.map((t) => t.s), hits = 0, before: typeof w.traffic = [];
    for (let i = 0; i < 60 * 240; i++) {
      // A car can well wait 20 seconds at a busy junction.
      if (i === 60 * 180) before = structuredClone(w.traffic);
      idle(w, 1);
      hits += w.traffic.filter((t) => t.loose).length;
      w.trams.forEach((t, k) => { gone[k] += line.ahead(last[k], t.s); });
      last = w.trams.map((t) => t.s);
    }
    expect(hits).toBe(0);
    for (const g of gone) expect(g).toBeGreaterThan(line.length * 0.8);
    expect(w.traffic.filter((t, i) => Math.hypot(t.x - before[i].x, t.z - before[i].z) < 1).length).toBeLessThan(4);
  });

  it('call at every stop on their way, beside the shelter', () => {
    const w = shift(3), stood = w.trams.map(() => new Set<number>());
    expect(line.calls.length).toBeGreaterThan(2);
    for (const s of line.calls) {
      const p = line.pose(s - TRAM.past);
      expect(Math.min(...praha.stops.map(({ street, along, side }) => { const q = praha.at(street, along, side * praha.streets[street].wall); return Math.hypot(q.x - p.x, q.z - p.z); }))).toBeLessThan(praha.streets[0].wall + 4);
    }
    idle(w, 60 * 260, () => w.trams.forEach((t, k) => { if (t.wait > TRAM.dwell - 5) stood[k].add(line.calls.findIndex((s) => Math.abs(line.wrap(t.s - s + 50) - 50) < 1.5)); }));
    for (const s of stood) expect([...s].sort()).toEqual(line.calls.map((_, i) => i));
  });

  it('let people cross first', () => {
    const w = shift(8);
    let met = 0;
    idle(w, 60 * 120, () => {
      if (w.tick % 6) return;
      for (const p of crossing(praha, w.settings.seed, w.struck, w.tick, line.streets)) w.trams.forEach((t, kind) => {
        if (line.closest(p.x, p.z, t.s - tramLength(kind), tramLength(kind)).dist < TRAM.halfWidth) met++;
      });
    });
    expect(met).toBe(0);
  });

  it('ring at a van on the track, stop for it, and go on once it has left', () => {
    const w = shift(), t = w.trams[0], p = line.pose(t.s + 28);
    w.traffic = [];
    Object.assign(w.cars[0], { x: p.x, z: p.z, heading: p.heading, y: praha.ground(p.x, p.z) });
    let rings = 0;
    idle(w, 600, () => { rings += w.events.filter((e) => e.type === 'bell').length; });
    expect(rings).toBeGreaterThan(0);
    expect(t.v).toBe(0);
    expect(Math.hypot(w.cars[0].x - p.x, w.cars[0].z - p.z)).toBeLessThan(0.5);
    const { x, z } = praha.open[1].center;
    Object.assign(w.cars[0], { x: x + 9, z });
    idle(w, 300);
    expect(t.v).toBeGreaterThan(4);
  });

  it('are in the same place for guests', () => {
    const make = (): Game => ({ kind: 'express', level: praha, world: createExpress(praha, [human(0), human(1)], 3, 4) });
    const n = network(make, 0, [1], () => NO_INPUT), trams = (g: Game) => (g.kind === 'express' ? g.world.trams : []);
    for (let i = 0; i < 40; i++) {
      n.run(60);
      trams(n.host.game).forEach((t, k) => {
        const off = line.wrap(trams(n.guests[0].game)[k].s - t.s + line.length / 2) - line.length / 2;
        expect(Math.abs(off)).toBeLessThan(3);
      });
    }
  });

  it('wait for a barricade until it is gone', () => {
    const w = shift(), t = w.trams[0], p = line.pose(t.s + 30);
    w.traffic = [];
    w.items.things.push({ id: 0, kind: BARRICADE, by: 0, ...p, vx: 0, vz: 0, impact: 0, spin: 0, y: 0, vy: 0, tip: 0, roll: 0, lean: 0, at: 0, born: 0, until: 600, hp: 40 });
    idle(w, 590);
    expect(t.v).toBe(0);
    idle(w, 300);
    expect(t.v).toBeGreaterThan(4);
  });

  it('are solid from every side, and shove a van they run into', () => {
    TRAM_KINDS.forEach((_, kind) => {
      for (const [back, side] of [[6, 7], [tramLength(kind) - 5, -7], [tramLength(kind) + 9, 0]]) {
        const w = shift(), t = w.trams[kind], car = w.cars[0];
        w.traffic = [];
        // From the side at right angles, or from behind
        const p = line.pose(t.s - back), a = p.heading + (side ? -Math.sign(side) * Math.PI / 2 : 0), x = p.x + Math.cos(p.heading) * side, z = p.z - Math.sin(p.heading) * side;
        Object.assign(car, { x, z, heading: a, vx: Math.sin(a) * 30, vz: Math.cos(a) * 30, y: praha.ground(x, z) });
        let hit = 0;
        for (let i = 0; i < 60; i++) {
          stepExpress(w, [NO_INPUT], praha);
          hit = Math.max(hit, car.impact);
          expect(line.closest(car.x, car.z, t.s - tramLength(kind) + 1.5, tramLength(kind) - 3).dist).toBeGreaterThan(TRAM.halfWidth + 0.4);
        }
        expect(hit).toBeGreaterThan(8);
      }
    });
    const w = shift(), t = w.trams[1], p = line.pose(t.s + 4), car = w.cars[0];
    w.traffic = [];
    Object.assign(car, { x: p.x, z: p.z, heading: p.heading + Math.PI / 2, y: praha.ground(p.x, p.z) });
    idle(w, 20);
    expect(car.impact + Math.hypot(car.x - p.x, car.z - p.z)).toBeGreaterThan(1);
  });
});
