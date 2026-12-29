import { describe, expect, it } from 'vitest';
import { NO_INPUT } from '../src/sim/car.ts';
import { City, hasCity, STREET } from '../src/sim/city.ts';
import { createExpress, stepExpress } from '../src/sim/express.ts';
import { MAPS } from '../src/sim/maps.ts';
import { crossing, isDown, PEDESTRIANS, walkerAt, walkers } from '../src/sim/pedestrians.ts';
import type { Game } from '../src/net/protocol.ts';
import { HEAD, HIP_L, JOINTS, KNEE_L, Ragdoll, stride } from '../src/render/ragdoll.ts';
import { human, network } from './network.ts';

const cities = MAPS.filter(hasCity).map((m) => new City(m));
const SEED = 5;

describe.each(cities.map((c) => [c.map.name, c] as const))('%s pedestrians', (_, city) => {
  it('walk without jumps, between the houses, and cross only at the ends of a street', () => {
    for (const w of walkers(city, SEED)) {
      const s = city.streets[w.street];
      let last = walkerAt(city, w, 0);
      for (let t = 6; t < 60 * 200; t += 6) {
        const p = walkerAt(city, w, t), near = city.nearest(p.x, p.z);
        expect(Math.hypot(p.x - last.x, p.z - last.z)).toBeLessThan(0.6);
        expect(city.distance(p.x, p.z)).toBeLessThan(STREET.wall);
        if (near.street === w.street && near.dist < s.road - 0.5) expect(Math.min(near.along - s.trim[0], s.length - s.trim[1] - near.along)).toBeLessThan(2.6);
        last = p;
      }
    }
  });

  it('are not run over by traffic that nobody has hit', () => {
    const w = createExpress(city, [human(0)], 5, SEED), { x, z } = city.open[0].center;
    Object.assign(w.cars[0], { x: x + 9, z });
    let touching = 0, seen = 0;
    for (let i = 0; i < 60 * 90; i++) {
      stepExpress(w, [NO_INPUT], city);
      for (const p of crossing(city, SEED, w.struck, w.tick)) {
        seen++;
        if (w.traffic.some((c) => c.speed > 3 && Math.hypot(c.x - p.x, c.z - p.z) < 1.6)) touching++;
      }
    }
    console.log(`${city.map.name}: ${(seen / 5400).toFixed(1)} people crossing at a time, ${((touching / seen) * 100).toFixed(2)}% touched, traffic at ${(w.traffic.reduce((s, c) => s + c.speed, 0) / w.traffic.length).toFixed(1)} m/s`);
    expect(Object.keys(w.struck)).toHaveLength(0);
    expect(touching / seen).toBeLessThan(0.02);
  });
});

/** Point a van at walker `i`, a second away. */
function aim(w: ReturnType<typeof createExpress>, city: City, i: number, speed: number) {
  const p = walkerAt(city, walkers(city, w.settings.seed)[i], w.tick), q = city.nearest(p.x, p.z), h = city.heading(q.street, q.along);
  const x = p.x - Math.sin(h) * 5, z = p.z - Math.cos(h) * 5;
  Object.assign(w.cars[0], { x, z, y: city.ground(x, z), heading: h, vx: Math.sin(h) * speed, vz: Math.cos(h) * speed });
}
/** Someone in the middle of a pavement. */
const target = (city: City) => walkers(city, SEED).findIndex((w) => {
  const p = walkerAt(city, w, 1), s = city.streets[w.street], { along, dist } = city.nearest(p.x, p.z);
  return dist > s.road && along > s.trim[0] + 15 && along < s.length - s.trim[1] - 15;
});

describe('hitting pedestrians', () => {
  const city = cities[0], i = target(city);
  const world = () => {
    const w = createExpress(city, [human(0), human(1)], 3, SEED);
    w.raceTick = 1;
    w.traffic = [];
    return w;
  };

  it('sends them off ahead of the van, and somebody walks there again later', () => {
    const w = world(), events: string[] = [];
    aim(w, city, i, 25);
    const { heading } = w.cars[0];
    for (let t = 0; t < 40; t++) { stepExpress(w, [NO_INPUT], city); events.push(...w.events.map((e) => e.type)); }
    expect(events.filter((e) => e === 'pedestrian')).toHaveLength(1);
    const hit = w.struck[i];
    expect(hit.vx * Math.sin(heading) + hit.vz * Math.cos(heading)).toBeGreaterThan(20);
    expect(Math.hypot(w.cars[0].vx, w.cars[0].vz)).toBeGreaterThan(18);
    expect(isDown(w.struck, i, hit.tick + PEDESTRIANS.back - 1)).toBe(true);
    expect(isDown(w.struck, i, hit.tick + PEDESTRIANS.back)).toBe(false);
  });

  it('takes some speed', () => {
    const w = world();
    aim(w, city, i, 2);
    w.cars[0].x += w.cars[0].vx * 1.2;
    w.cars[0].z += w.cars[0].vz * 1.2;
    for (let t = 0; t < 60; t++) stepExpress(w, [NO_INPUT], city);
    expect(w.struck[i]).toBeUndefined();
  });

  it('looks the same to everyone in a room', () => {
    const make = (): Game => ({ kind: 'express', level: city, world: world() }), n = network(make, 0, [1], () => NO_INPUT);
    // Only the host knows about this at first.
    aim(n.host.game.world as ReturnType<typeof world>, city, i, 25);
    n.run(90);
    const [a, b] = [n.host.game, n.guests[0].game].map((g) => (g.world as ReturnType<typeof world>).struck);
    expect(Object.keys(a)).toContain(String(i));
    expect(b).toEqual(a);
    expect(n.events[1].filter((e) => e.type === 'pedestrian')).toHaveLength(n.events[0].filter((e) => e.type === 'pedestrian').length);
  });
});

describe('ragdolls', () => {
  const city = cities[0], around = {
    vans: [], ground: (x: number, z: number) => city.ground(x, z),
    wall: (x: number, z: number, r: number) => { const { dist, nx, nz } = city.edge(x, z), over = dist - (STREET.wall - r); return over > 0 && !city.blockAt(x, z) ? { nx, nz, over } : null; },
  };
  it.each([5, 20, 45])('fly off at %i m/s, stay in one piece and come to rest', (speed) => {
    const w = walkers(city, SEED)[target(city)], p = walkerAt(city, w, 1), joints = new Float64Array(JOINTS * 3), h = city.heading(w.street, city.nearest(p.x, p.z).along);
    stride(1, 0.5, 0, joints);
    for (let k = 0; k < joints.length; k += 3) { joints[k] += p.x; joints[k + 1] += city.ground(p.x, p.z); joints[k + 2] += p.z; }
    const body = new Ragdoll(joints, 1, Math.sin(h) * speed, Math.cos(h) * speed, () => 0.7), span = (a: number, b: number) => Math.hypot(...[0, 1, 2].map((i) => body.at[a * 3 + i] - body.at[b * 3 + i]));
    let top = 0;
    for (let i = 0; i < 60 * 8; i++) {
      body.move(1 / 60, around);
      top = Math.max(top, body.at[1] - city.ground(body.at[0], body.at[2]));
      expect(span(HEAD, HIP_L)).toBeLessThan(1.6);
      expect(span(HIP_L, KNEE_L)).toBeLessThan(0.45);
    }
    const still = Float64Array.from(body.at);
    for (let i = 0; i < 30; i++) body.move(1 / 60, around);
    console.log(`${speed} m/s: up to ${top.toFixed(1)} m high, ${Math.hypot(body.at[0] - p.x, body.at[2] - p.z).toFixed(1)} m away`);
    expect(Math.max(...body.at.map((v, i) => Math.abs(v - still[i])))).toBeLessThan(0.05);
    expect(Math.hypot(body.at[0] - p.x, body.at[2] - p.z)).toBeGreaterThan(speed * 0.4);
    expect(body.at[1] - city.ground(body.at[0], body.at[2])).toBeLessThan(0.8);
  });
});
