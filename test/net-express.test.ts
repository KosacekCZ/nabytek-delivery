import { describe, expect, it } from 'vitest';
import type { Game } from '../src/net/protocol.ts';
import { NO_INPUT } from '../src/sim/car.ts';
import { City } from '../src/sim/city.ts';
import { createExpress, driveCourier, earned, type ExpressWorld } from '../src/sim/express.ts';
import { MAPS } from '../src/sim/maps.ts';
import { human, network } from './network.ts';

const city = new City(MAPS[0]);

describe('express over a slow connection', () => {
  const drivers = [human(0), human(1), human(2), human(3)];
  const make = (clock = 3): Game => ({ kind: 'express', level: city, world: createExpress(city, structuredClone(drivers), clock, 11) });
  const still = [0, 0, 0, 0];
  const drive = (g: Game, seat: number) => {
    const i = driveCourier(g.world as never, city, 0.75, seat), car = g.world.cars[seat];
    // The host's updates overwrite a guest's own count of being stuck, say behind the tall end of a ramp.
    const busy = Math.hypot(car.vx, car.vz) > 1.5 || (g.world as ExpressWorld).couriers[seat].handling > 0;
    still[seat] = busy || still[seat] > 120 ? 0 : still[seat] + 1;
    return { ...i, reset: still[seat] > 100, steer: Math.abs(i.steer) > 0.2 ? Math.sign(i.steer) : 0, brake: i.brake > 0.3 ? 1 : 0 };
  };

  it('ends with the same deliveries for everyone, and light messages', { timeout: 90000 }, () => {
    const n = network(make, 0, [1, 2, 3], drive);
    n.run(60 * 190, () => n.host.game.world.over && n.guests.every((g) => g.game.world.over));
    // A van that was unloading when time ran out still finishes.
    n.run(60);
    const { world } = n.host.game as Extract<Game, { kind: 'express' }>;
    expect(world.over).toBe(true);
    expect(world.couriers.reduce((s, c) => s + c.deliveries.length, 0)).toBeGreaterThan(4);
    for (const c of world.couriers.slice(1)) expect(c.deliveries.length).toBeGreaterThan(0);
    for (const g of n.guests) {
      const w = g.game.world as typeof world;
      expect(w.couriers.map((c) => c.deliveries)).toEqual(world.couriers.map((c) => c.deliveries));
      expect(w.couriers.map(earned)).toEqual(world.couriers.map(earned));
    }
    const perSecond = n.down[0].sent / (world.tick / 60);
    console.log(`express: ${(perSecond / 1024).toFixed(1)} kB/s to each guest, largest message ${n.down[0].largest} bytes, worst jump ${n.worstJump.toFixed(2)} m`);
    expect(perSecond).toBeLessThan(4_000);
    expect(n.down[0].largest).toBeLessThan(6_000);
  });

  it('gives an order to one player only, and starts vans apart', () => {
    const { world } = make() as Extract<Game, { kind: 'express' }>;
    for (const a of world.cars) for (const b of world.cars) if (a !== b) expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThan(5);
    const n = network(make, 0, [1], () => NO_INPUT, 0, 0), w = n.host.game.world as typeof world, spot = city.spots[w.offers[0].spot];
    w.raceTick = 1;
    w.traffic.length = 0;
    // Both stop in the same ring.
    w.cars.slice(0, 2).forEach((c, i) => Object.assign(c, { x: spot.x + (i ? 3 : -3), z: spot.z, y: city.ground(spot.x, spot.z) }));
    const { to } = w.offers[0];
    for (let i = 0; i < 90; i++) n.host.tick(NO_INPUT);
    expect(w.couriers.filter((c) => c.order?.to === to)).toHaveLength(1);
  });
});
