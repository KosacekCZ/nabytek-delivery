import { angleDiff } from './car.ts';
import type { City, P } from './city.ts';
import type { ExpressWorld } from './express.ts';
import { advance, GOAL } from './goals.ts';
import { CROWD, ITEM, shopper } from './items.ts';
import { knockDown, MAYHEM, type Mayhem } from './mayhem.ts';
import { isDown, walkerAt, walkers } from './pedestrians.ts';

/** Punching, on foot. Times are in ticks, distances in metres, speeds in m/s. */
export const PUNCH = {
  reach: 1.9,
  /** Half the angle in front of someone that it covers. */
  wide: 0.95,
  /** Until the next one. */
  pause: 28,
  /** How fast whoever is hit goes off. */
  throws: 6.5,
  /** Nobody can be punched again so soon after getting up. */
  mercy: 75,
};

/** `hit` tells whether it met anyone. */
export type PunchEvent = { type: 'punch'; car: number; hit: boolean };
type World = ExpressWorld & { mayhem: Mayhem };

export function punch(world: World, id: number, city: City) {
  const { players } = world.mayhem, p = players[id], { tick } = world;
  if (!p.out || p.down || p.hands || tick - p.punch < PUNCH.pause) return;
  p.punch = tick;
  const before = (o: P) => {
    const dx = o.x - p.x, dz = o.z - p.z;
    return Math.hypot(dx, dz) < PUNCH.reach && Math.abs(angleDiff(Math.atan2(dx, dz), p.heading)) < PUNCH.wide;
  };
  const vx = Math.sin(p.heading) * PUNCH.throws, vz = Math.cos(p.heading) * PUNCH.throws;
  world.events.push({ type: 'punch', car: id, hit: strike() });

  function strike() {
    const foe = players.findIndex((o, k) => k !== id && !!o.out && !o.down && tick - o.hurt > MAYHEM.foot.down + PUNCH.mercy && before(o));
    if (foe >= 0) {
      players[foe].hurt = tick;
      knockDown(world, foe, vx, vz, city, id);
      advance(world, id, GOAL.punch, foe);
      advance(world, id, GOAL.brawl);
      return true;
    }
    const passer = walkers(city, world.settings.seed).findIndex((w, i) => !isDown(world.struck, i, tick) && before(walkerAt(city, w, tick)));
    if (passer >= 0) {
      world.struck[passer] = { tick, vx: Math.round(vx * 10) / 10, vz: Math.round(vz * 10) / 10 };
      world.events.push({ type: 'pedestrian', car: id, fist: true });
      advance(world, id, GOAL.brawl);
      return true;
    }
    for (const t of world.items.things) if (t.kind === CROWD) for (let k = 0; k < ITEM.crowd.people; k++) {
      if (!(t.hp >> k & 1) || !before(shopper(t, k, tick))) continue;
      t.hp &= ~(1 << k);
      world.events.push({ type: 'pedestrian', car: id, fist: true });
      advance(world, id, GOAL.brawl);
      return true;
    }
    return false;
  }
}
