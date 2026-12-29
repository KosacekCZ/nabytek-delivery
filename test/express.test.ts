import { describe, expect, it } from 'vitest';
import { NO_INPUT } from '../src/sim/car.ts';
import { City, hasCity, RAMP, STREET } from '../src/sim/city.ts';
import { CAR_SPECS } from '../src/sim/config.ts';
import { createExpress, driveCourier, EXPRESS, RATINGS, stepExpress } from '../src/sim/express.ts';
import { MAPS } from '../src/sim/maps.ts';

const cities = MAPS.filter(hasCity).map((m) => new City(m));
const van = (model = 0) => ({ kind: 'human' as const, name: 'p', look: '', color: 0, model, skill: 0 });

describe.each(cities.map((c) => [c.map.name, c] as const))('%s streets', (_, city) => {
  it('connect every spot', () => {
    expect(city.spots.length).toBeGreaterThan(90);
    for (const s of city.spots) expect(city.between(city.spots[0], s)).toBeLessThan(2500);
    for (const s of city.spots) expect(city.nearest(s.x, s.z).dist).toBeLessThan(STREET.wall - 1);
    for (const e of city.exits) expect(e.length).toBeGreaterThan(1);
  });

  it('keep traffic moving', () => {
    const w = createExpress(city, [van()], 5, 3);
    const { x, z } = city.open[0].center;
    Object.assign(w.cars[0], { x: x + 9, z }); // Parked in a park, out of the way.
    for (let i = 0; i < 60 * 120; i++) stepExpress(w, [NO_INPUT], city);
    const before = structuredClone(w.traffic);
    // Long enough for any queue to clear: a car can well wait 20 seconds at a busy junction.
    for (let i = 0; i < 60 * 60; i++) stepExpress(w, [NO_INPUT], city);
    const stuck = w.traffic.filter((t, i) => Math.hypot(t.x - before[i].x, t.z - before[i].z) < 1);
    expect(stuck.length).toBeLessThan(4);
  });
});

describe('express rules', () => {
  const city = cities[0];
  it('replays the same from a snapshot', () => {
    const w = createExpress(city, [van()], 3, 5);
    for (let i = 0; i < 2000; i++) stepExpress(w, [driveCourier(w, city)], city);
    const copy = JSON.parse(JSON.stringify(w)) as typeof w;
    for (let i = 0; i < 1500; i++) for (const s of [w, copy]) stepExpress(s, [driveCourier(s, city)], city);
    expect(copy).toEqual(w);
  });

  it('launches off ramps and pays for the air only with an order on board', () => {
    for (const loaded of [false, true]) {
      const w = createExpress(city, [van()], 3, 5), car = w.cars[0], r = city.ramps[0];
      w.raceTick = 1;
      w.traffic = [];
      if (loaded) w.couriers[0].order = { ...w.offers[0], left: 9999, limit: 9999, condition: 1 };
      const fx = Math.sin(r.heading), fz = Math.cos(r.heading), back = RAMP.length;
      Object.assign(car, { x: r.x - fx * back, z: r.z - fz * back, heading: r.heading, vx: fx * 40, vz: fz * 40 });
      car.y = city.ground(car.x, car.z);
      let peak = 0;
      for (let i = 0; i < 90; i++) {
        stepExpress(w, [{ ...NO_INPUT, throttle: 1 }], city);
        if (car.air) peak = Math.max(peak, car.y - city.height(car.x, car.z));
      }
      expect(peak).toBeGreaterThan(RAMP.height);
      expect(car.air).toBe(0);
      expect(w.couriers[0].tips > 0).toBe(loaded);
    }
  });

  it('loads, delivers and pays at least the advertised fee', () => {
    const w = createExpress(city, [van()], 0, 9), o = w.offers[0];
    w.raceTick = 1;
    w.traffic = [];
    Object.assign(w.cars[0], city.spots[o.spot]);
    w.cars[0].y = city.ground(w.cars[0].x, w.cars[0].z);
    for (let i = 0; i < 60; i++) stepExpress(w, [NO_INPUT], city);
    expect(w.couriers[0].order?.to).toBe(o.to);
    expect(w.cars[0].load).toEqual(o.load);
    const clock = w.clock;
    Object.assign(w.cars[0], { x: city.spots[o.to].x, z: city.spots[o.to].z });
    w.cars[0].y = city.ground(w.cars[0].x, w.cars[0].z);
    for (let i = 0; i < 60; i++) stepExpress(w, [NO_INPUT], city);
    expect(w.couriers[0].order).toBeNull();
    expect(w.couriers[0].deliveries[0].rating).toBe(0);
    expect(w.couriers[0].deliveries[0].fee).toBeGreaterThanOrEqual(EXPRESS.baseFee * EXPRESS.payout * 1.5);
    expect(w.clock).toBe(clock - 60 + RATINGS[0].time * 60);
  });

  it('never leaves the streets, whatever the driver does', () => {
    CAR_SPECS.forEach((_, model) => {
      const w = createExpress(city, [van(model)], 3, model), car = w.cars[0];
      for (let i = 0; i < 60 * 60; i++) {
        const k = Math.floor(i / 40);
        stepExpress(w, [{ ...NO_INPUT, throttle: 1, steer: ((k * 7 + model) % 3) - 1, drift: k % 4 === 0, boost: k % 5 === 0 }], city);
        expect(city.distance(car.x, car.z)).toBeLessThan(STREET.wall);
        expect(car.y - city.height(car.x, car.z)).toBeLessThan(6);
        expect(car.y).toBeGreaterThanOrEqual(city.height(car.x, car.z) - 0.7);
        expect(Number.isFinite(car.x + car.z + car.y + car.heading)).toBe(true);
      }
    });
  });
});
