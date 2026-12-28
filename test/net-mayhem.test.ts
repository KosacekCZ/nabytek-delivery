import { expect, it } from 'vitest';
import type { Game } from '../src/net/protocol.ts';
import { City } from '../src/sim/city.ts';
import { createExpress, driveCourier, earned, type ExpressWorld } from '../src/sim/express.ts';
import { BANANA, BARRICADE, STONE } from '../src/sim/items.ts';
import { MAPS } from '../src/sim/maps.ts';
import { MAYHEM, PACES } from '../src/sim/mayhem.ts';
import { human, network, robot } from './network.ts';

const city = new City(MAPS[0]);

it('keeps a game of mayhem the same for everyone over a slow connection', () => {
  const make = (): Game => {
    const world = createExpress(city, structuredClone([robot, human(1), human(2), human(3)]), MAYHEM.minutes, 11, 'clear', PACES[1]);
    for (const p of world.mayhem!.players) p.slots = [BANANA, STONE, BARRICADE];
    return { kind: 'express', level: city, world };
  };
  const n = network(make, 1, [2, 3], (g, seat) => {
    const w = g.world as ExpressWorld, p = w.mayhem!.players[seat], i = driveCourier(w, city, 0.75, seat), t = w.tick % 900;
    // Get out now and then to walk in a circle, and use whatever there is.
    const enter = t > 700 && t < 704 && !p.out || t > 800 && t < 804 && !!p.out, slot = w.tick % 200 < 4 ? 1 + Math.floor(w.tick / 200) % 3 : 0;
    // Stopped, so that the van can be left.
    const brake = t > 640 && t <= 704 ? 1 : i.brake > 0.3 ? 1 : 0;
    return { ...i, enter, slot, brake, look: p.out ? w.tick / 40 : 0, throttle: p.out ? 1 : brake ? 0 : i.throttle, steer: p.out ? 0 : Math.abs(i.steer) > 0.2 ? Math.sign(i.steer) : 0 };
  });
  n.run(60 * 150);
  const { world } = n.host.game as Extract<Game, { kind: 'express' }>;
  expect(n.events[0].some((e) => e.type === 'leave' && e.car === 2)).toBe(true);
  expect(n.events[0].some((e) => e.type === 'use' && e.car === 3)).toBe(true);
  for (const [k, g] of n.guests.entries()) {
    const w = g.game.world as ExpressWorld;
    expect(w.couriers.map(earned).reduce((a, b) => a + b, 0)).toBeGreaterThan(world.couriers.map(earned).reduce((a, b) => a + b, 0) * 0.9);
    expect(w.mayhem!.players.map((p) => [p.strikes, p.wanted, p.arrested, p.out])).toEqual(world.mayhem!.players.map((p) => [p.strikes, p.wanted, p.arrested, p.out]));
    expect(w.mayhem!.police.map((p) => p.target)).toEqual(world.mayhem!.police.map((p) => p.target));
    // Everything that happened reached the guests.
    const count = (events: { type: string }[], type: string) => events.filter((e) => e.type === type).length;
    for (const type of ['leave', 'enter', 'use', 'strike']) expect(count(n.events[k + 1], type)).toBeGreaterThanOrEqual(count(n.events[0], type) - 2);
  }
  const perSecond = n.down[0].sent / (world.tick / 60);
  console.log(`mayhem: ${(perSecond / 1024).toFixed(1)} kB/s to each guest, largest message ${n.down[0].largest} bytes, worst jump ${n.worstJump.toFixed(2)} m`);
  expect(perSecond).toBeLessThan(5_000);
});
