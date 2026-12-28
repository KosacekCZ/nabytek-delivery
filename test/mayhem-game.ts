import { expect, it } from 'vitest';
import { City, STREET } from '../src/sim/city.ts';
import { createExpress, earned, stepExpress } from '../src/sim/express.ts';
import { MAPS } from '../src/sim/maps.ts';
import { whereabouts, PACES } from '../src/sim/mayhem.ts';
import { RIDE } from '../src/sim/vehicles.ts';

/** A whole game between computers. One file for each city, so that they run side by side. */
export function playGame(map: string) {
  const city = new City(MAPS.find((m) => m.id === map)!);
  it(`plays a whole game in ${city.map.name}`, () => {
    const w = createExpress(city, [0, 1, 2, 3].map((i) => ({ kind: 'ai', name: `P${i}`, look: '', color: 0, model: i, skill: 0 })), 10, 6, 'clear', PACES[1]);
    while (!w.over && w.raceTick < 60 * 601) {
      stepExpress(w, [], city);
      if (w.tick % 20) continue;
      // Without a vehicle, their car is nowhere. In the river they are out of the city.
      const { players, parked } = w.mayhem!;
      for (const c of [...w.cars.filter((_, i) => players[i].ride >= 0 && players[i].ride < RIDE.tram), ...parked.map((v) => v.car)]) expect(Number.isFinite(c.x + c.z + c.y) && city.distance(c.x, c.z) < STREET.wall).toBe(true);
      players.forEach((p, i) => { const at = whereabouts(w, i); expect(p.wet > 0 || p.arrested > 0 || p.with >= 0 || city.distance(at.x, at.z) < STREET.wall + 0.5).toBe(true); });
      expect(w.items.things.length).toBeLessThanOrEqual(90);
    }
    expect(w.over).toBe(true);
    expect(w.couriers.reduce((s, c) => s + c.deliveries.length, 0)).toBeGreaterThan(8);
    expect(Math.max(...w.couriers.map(earned))).toBeGreaterThan(15_000);
  });
}
