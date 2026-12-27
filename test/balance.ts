import { expect, it } from 'vitest';
import { City } from '../src/sim/city.ts';
import { createExpress, driveCourier, earned, stepExpress, type ExpressEvent } from '../src/sim/express.ts';
import { MAPS } from '../src/sim/maps.ts';

const shift = (city: City, pace: number, clock: number, seed: number) => {
  const w = createExpress(city, [{ kind: 'human', name: 'p', look: '', color: 0, model: 0, skill: 0 }], clock, seed), log: ExpressEvent[] = [];
  while (!w.over && w.tick < 60 * 60 * 12) { stepExpress(w, [driveCourier(w, city, pace)], city); log.push(...w.events); }
  return { w, log };
};

/** One test file per city calls this, so the cities run in parallel. */
export function checkBalance(map: number) {
  const city = new City(MAPS[map]);
  it(`${city.map.name}: a shift rewards good driving`, { timeout: 60000 }, () => {
    const mean = (pace: number, clock: number) => {
      const runs = [1, 2, 3, 4].map((seed) => shift(city, pace, clock, seed));
      const avg = (f: (r: (typeof runs)[0]) => number) => runs.reduce((s, r) => s + f(r), 0) / runs.length;
      return {
        seconds: avg((r) => r.w.raceTick / 60), money: avg((r) => earned(r.w.couriers[0])), done: avg((r) => r.w.couriers[0].deliveries.length),
        express: avg((r) => r.w.couriers[0].deliveries.filter((d) => d.rating === 0).length), cancelled: avg((r) => r.log.filter((e) => e.type === 'cancel').length),
        knocks: avg((r) => r.log.filter((e) => e.type === 'knock').length), tips: avg((r) => r.w.couriers[0].tips),
      };
    };
    const [weak, decent, strong] = [0.45, 0.65, 0.95].map((p) => mean(p, 0)), fixed = mean(0.8, 3);
    console.log(city.map.name, JSON.stringify({ weak, decent, strong, fixed }, (_, v) => (typeof v === 'number' ? Math.round(v * 10) / 10 : v)));
    expect(weak.done).toBeGreaterThan(1);
    expect(weak.seconds).toBeLessThan(decent.seconds);
    expect(decent.money).toBeLessThan(strong.money);
    expect(strong.seconds).toBeLessThan(600);
    expect(fixed.seconds).toBeCloseTo(180, 0);
  });
}
