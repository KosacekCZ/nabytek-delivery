import { describe, expect, it } from 'vitest';
import { packInput, unpackInput } from '../src/net/protocol.ts';
import { ARSENAL, secretAt, secretRide } from '../src/sim/arsenal.ts';
import { NO_INPUT, type CarInput } from '../src/sim/car.ts';
import { City, hasCity, STREET } from '../src/sim/city.ts';
import { TICK_RATE } from '../src/sim/config.ts';
import { createExpress, offersFor, stepExpress, type ExpressEvent, type Order } from '../src/sim/express.ts';
import { PUNCH } from '../src/sim/fists.ts';
import { BOMB } from '../src/sim/items.ts';
import { MAPS } from '../src/sim/maps.ts';
import { MAYHEM, PACES } from '../src/sim/mayhem.ts';
import { walkerAt, walkers } from '../src/sim/pedestrians.ts';
import { hullOf, park, RIDE, standing } from '../src/sim/vehicles.ts';
import type { Driver } from '../src/sim/world.ts';

const cities = MAPS.filter(hasCity).map((m) => new City(m)), city = cities[0];
const human = (i: number): Driver => ({ kind: 'human', name: `P${i}`, look: '', color: 0, model: 0, skill: 0 });

/** Two people on foot on a straight street, a step apart. Player 0 faces player 1. */
function game() {
  const w = createExpress(city, [human(0), human(1)], MAYHEM.minutes, 4, 'clear', PACES[1]), m = w.mayhem!;
  w.raceTick = 1;
  w.traffic = [];
  w.trams = [];
  m.parked = [];
  const street = city.streets.findIndex((s, i) => s.kind === 'street' && s.length > 90 && !city.tram?.streets.has(i) && !city.ramps.some((r) => city.nearest(r.x, r.z).street === i));
  const at = (share: number, d = 0) => { const along = city.part(street, share), p = city.at(street, along, d); return { x: p.x, z: p.z, heading: city.heading(street, along) }; };
  w.cars.forEach((c, i) => { const p = at(0.1 + i * 0.8); Object.assign(c, p, { vx: 0, vz: 0, y: city.ground(p.x, p.z) }); });
  const p = at(0.5), fx = Math.sin(p.heading), fz = Math.cos(p.heading);
  Object.assign(m.players[0], { out: 1, ...p });
  Object.assign(m.players[1], { out: 1, ...p, x: p.x + fx * 1.3, z: p.z + fz * 1.3 });
  const seen: ExpressEvent[] = [], step = (ticks: number, ...inputs: Partial<CarInput>[]) => {
    for (let i = 0; i < ticks; i++) { stepExpress(w, w.drivers.map((_, id) => ({ ...NO_INPUT, ...inputs[id] })), city); seen.push(...w.events); }
  };
  const press = (keys: Partial<CarInput>) => { step(1, keys); step(1); };
  /** Put player 0 on something. */
  const mount = (ride: number, share = 0.5) => { const q = at(share); Object.assign(m.players[0], { out: 0, ride, hull: hullOf(ride) }); w.cars[0] = standing(q.x, q.z, q.heading, city); return w.cars[0]; };
  const order = (): Order => ({ ...offersFor(w, 0)[0], owner: 0, left: 99999, limit: 99999, condition: 1 }) as Order;
  return { w, m, at, seen, step, press, mount, order, has: (type: string) => seen.some((e) => e.type === type) };
}

describe('fists', () => {
  it('knock down whoever stands in front, who drops what they carry', () => {
    const { w, m, press, step, order } = game(), p = m.players[1];
    p.hands = order();
    press({ punch: true });
    expect(p.down).toBeGreaterThan(0);
    expect([p.hands, m.goods.length, w.couriers[0].sabotage]).toEqual([null, 1, MAYHEM.sabotage.hit]);
    // Not again before they have had a chance to get away
    step(MAYHEM.foot.down);
    Object.assign(p, { x: m.players[0].x + Math.sin(m.players[0].heading), z: m.players[0].z + Math.cos(m.players[0].heading) });
    press({ punch: true });
    expect(p.down).toBe(0);
  });

  it('need free hands, and miss whoever stands behind', () => {
    const { m, press, order, seen } = game();
    m.players[0].heading += Math.PI;
    press({ punch: true });
    expect(m.players[1].down).toBe(0);
    m.players[0].hands = order();
    press({ punch: true });
    expect(seen.filter((e) => e.type === 'punch')).toHaveLength(1);
  });

  it('hit passers-by, for which the police come', () => {
    const { w, m, press, step } = game(), p = m.players[0];
    m.players[1].x += 30;
    for (let k = 0; k < MAYHEM.strikes; k++) {
      const i = walkers(city, w.settings.seed).findIndex((_, n) => !w.struck[n]), o = walkerAt(city, walkers(city, w.settings.seed)[i], w.tick + 1);
      Object.assign(p, { x: o.x - Math.sin(p.heading), z: o.z - Math.cos(p.heading), vx: 0, vz: 0 });
      press({ punch: true });
      step(PUNCH.pause);
    }
    expect(p.wanted).toBe(1);
  });

  it('travel to the host', () => {
    for (const look of [0, 1, 6]) expect(unpackInput(packInput({ ...NO_INPUT, punch: true, look })).punch).toBe(true);
    expect(unpackInput(packInput({ ...NO_INPUT, look: 3 })).punch).toBeFalsy();
  });
});

describe('e-scooters', () => {
  it('stand about in every city', () => {
    for (const c of cities) {
      const w = createExpress(c, [human(0)], 10, 3, 'clear', PACES[1]), all = w.mayhem!.parked.filter((v) => v.ride === RIDE.scooter);
      expect(all.length).toBeGreaterThan(12);
      for (const { car } of all) expect(c.distance(car.x, car.z)).toBeLessThan(STREET.wall);
    }
  });

  it('are ridden, and deliver without getting off', () => {
    const { w, m, at, press, step, order } = game(), q = at(0.5, 1.5);
    park(w as never, { ride: RIDE.scooter, paint: 0, hull: 30, order: null, car: standing(q.x, q.z, q.heading, city) });
    m.players[1].x += 30;
    press({ enter: true });
    expect([m.players[0].ride, m.players[0].out]).toEqual([RIDE.scooter, 0]);
    const o = order(), spot = city.spots[o.to];
    w.couriers[0].order = o;
    Object.assign(w.cars[0], { x: spot.x, z: spot.z, y: city.ground(spot.x, spot.z), vx: 0, vz: 0 });
    step(90);
    expect(w.couriers[0].deliveries).toHaveLength(1);
    expect([m.players[0].ride, m.players[0].out]).toEqual([RIDE.scooter, 0]);
  });

  it('throw off whoever is hit, and stay where they are', () => {
    const { w, m, step, mount, order } = game(), c = mount(RIDE.scooter), van = w.cars[1];
    Object.assign(m.players[1], { out: 0 });
    w.couriers[0].order = order();
    Object.assign(van, { x: c.x - Math.sin(c.heading) * 6, z: c.z - Math.cos(c.heading) * 6, heading: c.heading, vx: Math.sin(c.heading) * 22, vz: Math.cos(c.heading) * 22, y: c.y });
    step(30, {}, { throttle: 1 });
    const p = m.players[0];
    expect([p.out, p.ride, p.down > 0]).toEqual([1, RIDE.none, true]);
    expect(m.parked.map((v) => v.ride)).toEqual([RIDE.scooter]);
    expect([w.couriers[0].order, m.goods.length]).toEqual([null, 1]);
    expect(m.players[1].hull).toBe(hullOf(1));
  });
});

describe('the secret', () => {
  it('comes without a word, somewhere out of the way', () => {
    expect(new Set([1, 2, 3, 4, 5, 6, 7, 8].map(secretRide))).toEqual(new Set([RIDE.tank, RIDE.heli]));
    for (const c of cities) for (const seed of [1, 2, 3, 4]) {
      const w = createExpress(c, [human(0), human(1), human(2), human(3)], 10, seed, 'clear', PACES[1]);
      w.raceTick = 1;
      w.clock = secretAt(seed) + 1;
      const seen: string[] = [];
      for (let i = 0; i < 3; i++) { stepExpress(w, [], c); seen.push(...w.events.map((e) => e.type)); }
      const v = w.mayhem!.parked.find((o) => o.ride === secretRide(seed))!;
      expect(v).toBeDefined();
      expect(seen).not.toContain('found');
      expect(Math.min(...w.cars.map((o) => Math.hypot(o.x - v.car.x, o.z - v.car.z)))).toBeGreaterThan(60);
      expect(c.distance(v.car.x, v.car.z)).toBeLessThan(STREET.wall);
    }
  });

  it('is a tank that shoots, and whoever takes it is wanted', () => {
    const { w, m, at, press, step, has } = game(), q = at(0.5, 2);
    park(w as never, { ride: RIDE.tank, paint: 0, hull: hullOf(RIDE.tank), order: null, car: standing(q.x, q.z, q.heading, city) });
    const target = m.players[1];
    Object.assign(target, { out: 0, hull: 60 });
    m.players[0].x = q.x - 1.5 * Math.cos(q.heading); m.players[0].z = q.z + 1.5 * Math.sin(q.heading);
    press({ enter: true });
    expect([m.players[0].ride, m.players[0].wanted, has('found')]).toEqual([RIDE.tank, 1, true]);
    const c = w.cars[0], v = w.cars[1];
    Object.assign(c, at(0.4));
    Object.assign(v, at(0.7), { vx: 0, vz: 0 });
    c.heading = Math.atan2(v.x - c.x, v.z - c.z);
    press({ use: true });
    step(5);
    expect(target.ride).toBe(RIDE.none);
    expect(w.couriers[0].sabotage).toBeGreaterThanOrEqual(MAYHEM.sabotage.wreck);
    const shots = w.items.things.filter((t) => t.kind === BOMB).length;
    press({ use: true });
    expect(w.items.things.filter((t) => t.kind === BOMB)).toHaveLength(shots);
  });

  it('is a helicopter that flies over the houses and lands only in the open', () => {
    const { w, m, step, press, mount } = game(), c = mount(RIDE.heli), high = () => c.y - city.ground(c.x, c.z);
    step(60, { throttle: 1 });
    expect(Math.hypot(c.vx, c.vz)).toBeLessThan(0.1);
    step(60 * 6, { drift: true });
    expect(high()).toBeGreaterThan(ARSENAL.roofs);
    expect(m.players[0].out).toBe(0);
    c.heading += Math.PI / 2;
    step(75, { throttle: 1 });
    step(60 * 8, { boost: true });
    if (city.distance(c.x, c.z) > STREET.wall) expect(high()).toBeGreaterThan(ARSENAL.roofs - 0.5);
    press({ enter: true });
    expect(m.players[0].out).toBe(0);
    // Its bottles go off where they land.
    press({ use: true });
    expect(w.items.things.at(-1)).toMatchObject({ kind: BOMB, hp: expect.any(Number) });
    step(4 * TICK_RATE);
    expect(w.items.things.filter((t) => t.kind === BOMB && t.hp > 0)).toHaveLength(0);
  });
});
