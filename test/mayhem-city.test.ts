import { describe, expect, it } from 'vitest';
import { NO_INPUT, type CarInput } from '../src/sim/car.ts';
import { jobOf, worth } from '../src/sim/cargo.ts';
import { City } from '../src/sim/city.ts';
import { BLACKOUT, eventAt, FINALE, GOLDEN, golden, STORM, STRIKE } from '../src/sim/cityEvents.ts';
import { TICK_RATE } from '../src/sim/config.ts';
import { createExpress, offersFor, stepExpress, type ExpressEvent, type Order } from '../src/sim/express.ts';
import { advance, awards, GOAL, GOALS, nextGoal, TALLY } from '../src/sim/goals.ts';
import { BANANA, BOMB, BURNT } from '../src/sim/items.ts';
import { MAPS } from '../src/sim/maps.ts';
import { MAYHEM, PACES, watched } from '../src/sim/mayhem.ts';
import { abandon, boarding, RIDE, wreckedBy } from '../src/sim/vehicles.ts';
import type { Driver } from '../src/sim/world.ts';

const city = new City(MAPS[0]);
const human = (i: number): Driver => ({ kind: 'human', name: `P${i}`, look: '', color: 0, model: 0, skill: 0 });

/** Two people in vans on a straight street without traffic. Player 1 is 40 m ahead of player 0. */
function game() {
  const w = createExpress(city, [human(0), human(1)], MAYHEM.minutes, 4, 'clear', PACES[1]), m = w.mayhem!;
  w.raceTick = 1;
  w.traffic = [];
  w.trams = [];
  m.parked = [];
  const street = city.streets.findIndex((s, i) => s.kind === 'street' && s.length > 90 && !city.tram?.streets.has(i) && !city.ramps.some((r) => city.nearest(r.x, r.z).street === i));
  /** A place on the street, `d` metres to its left. */
  const at = (share: number, d = 0) => { const along = city.part(street, share), p = city.at(street, along, d); return { x: p.x, z: p.z, heading: city.heading(street, along) }; };
  w.cars.forEach((c, i) => { const p = at(0.3 + i * 0.4); Object.assign(c, p, { vx: 0, vz: 0, y: city.ground(p.x, p.z) }); });
  const seen: ExpressEvent[] = [], step = (ticks: number, ...inputs: Partial<CarInput>[]) => {
    for (let i = 0; i < ticks; i++) { stepExpress(w, w.drivers.map((_, id) => ({ ...NO_INPUT, ...inputs[id] })), city); seen.push(...w.events); }
  };
  /** Player `id` presses a key. */
  const press = (id: number, keys: Partial<CarInput>) => { step(1, ...(id ? [{}, keys] : [keys])); step(1); };
  /** Player `id` stands somewhere, without a van if `ride` is none. */
  const stand = (id: number, p: { x: number; z: number }, ride = m.players[id].ride) => Object.assign(m.players[id], { out: 1, down: 0, x: p.x, z: p.z, vx: 0, vz: 0, ride });
  const order = (owner: number): Order => ({ ...offersFor(w, owner)[0], owner, left: 99999, limit: 99999, condition: 1 }) as Order;
  const load = (id: number) => { const o = order(id); w.couriers[id].order = o; w.cars[id].load = [...o.load]; return o; };
  const beside = (id: number, d = 1.7) => { const c = w.cars[id]; return { x: c.x + Math.cos(c.heading) * d, z: c.z - Math.sin(c.heading) * d }; };
  return { w, m, seen, step, press, stand, order, load, beside, at, has: (type: string) => seen.some((e) => e.type === type) };
}

describe('carrying furniture', () => {
  it('steals it from a van and is paid less at the door', () => {
    const { w, m, press, step, stand, load, beside, has } = game(), o = load(1);
    stand(1, beside(1, 12));
    stand(0, beside(1));
    press(0, { use: true });
    expect(m.players[0].hands?.to).toBe(o.to);
    expect([w.couriers[1].order, w.cars[1].load.length, has('steal')]).toEqual([null, 0, true]);
    expect(jobOf(w, 0)).toBe(m.players[0].hands);
    expect(worth(w, o, 0)).toBeLessThan(worth(w, o, 1) * 0.65);
    stand(0, city.spots[o.to].door);
    step(2);
    expect(m.players[0].hands).toBeNull();
    expect(w.couriers[0].deliveries).toHaveLength(1);
    expect(m.players[0].tally[TALLY.stolen]).toBe(1);
  });

  it('is only delivered by hand, and comes along when the driver gets out', () => {
    const { w, m, press, step, load } = game(), o = load(0), spot = city.spots[o.to];
    Object.assign(w.cars[0], { x: spot.x, z: spot.z, y: city.ground(spot.x, spot.z) });
    step(120);
    expect(w.couriers[0].deliveries).toHaveLength(0);
    press(0, { enter: true });
    expect([m.players[0].out, !!m.players[0].hands, w.couriers[0].order]).toEqual([1, true, null]);
  });

  it('can be fetched on foot, put down and picked up', () => {
    const { w, m, press, stand } = game(), offer = offersFor(w, 0)[0];
    stand(0, city.spots[offer.spot]);
    press(0, { use: true });
    expect(m.players[0].hands?.to).toBe(offer.to);
    press(0, { use: true });
    expect([m.players[0].hands, m.goods.length]).toEqual([null, 1]);
    press(0, { use: true });
    expect([!!m.players[0].hands, m.goods.length]).toEqual([true, 0]);
  });

  it('falls when its bearer is run into', () => {
    const { m, step, stand, order, at, has } = game(), p = at(0.5);
    stand(0, p);
    m.players[0].hands = order(0);
    stand(1, { x: p.x + 1.2, z: p.z });
    Object.assign(m.players[1], { heading: -Math.PI / 2 });
    step(40, {}, { throttle: 1, look: -Math.PI / 2 });
    expect(has('drop')).toBe(true);
    expect(m.goods[0].order.condition).toBeLessThan(1);
  });
});

describe('vehicles', () => {
  it('lets anyone take a van without a driver, and leaves the own one behind', () => {
    const { w, m, press, stand, beside, load } = game(), o = load(1);
    stand(1, beside(1, 12));
    stand(0, beside(1));
    press(0, { enter: true });
    expect([m.players[0].ride, m.players[0].out, m.players[1].ride]).toEqual([1, 0, RIDE.none]);
    expect(m.parked.map((v) => v.ride)).toEqual([0]);
    expect(w.couriers[0].order).toBe(o);
  });

  it('takes a second person along, who gets the wheel when the driver leaves', () => {
    const { w, m, press, step, stand, beside } = game();
    stand(0, beside(1));
    expect(boarding(w as never, 0, city)?.beside).toBe(1);
    press(0, { enter: true });
    expect([m.players[0].with, watched(w, 0)]).toEqual([1, 1]);
    const { x, z } = w.cars[1];
    step(60, {}, { throttle: 1 });
    expect(Math.hypot(w.cars[1].x - x, w.cars[1].z - z)).toBeGreaterThan(3);
    expect(m.players[0].x).toBeCloseTo(w.cars[1].x, 1);
    Object.assign(w.cars[1], { vx: 0, vz: 0 });
    press(1, { enter: true });
    expect([m.players[1].out, m.players[1].ride, m.players[0].with, m.players[0].ride]).toEqual([1, RIDE.none, -1, 1]);
  });

  it('turns to a wreck by a propane bottle, which pays whoever left it there', () => {
    const { w, m, step, press, beside, has } = game(), p = m.players[1];
    m.players[0].slots = [BOMB, -1, -1];
    p.hull = 40;
    Object.assign(m.players[0], { out: 1, ...beside(1, 3.5) });
    press(0, { slot: 1 });
    expect(w.items.things.some((t) => t.kind === BOMB)).toBe(true);
    Object.assign(m.players[0], { ...beside(1, 20) });
    const t = w.items.things.find((o) => o.kind === BOMB)!, c = w.cars[1];
    Object.assign(c, { x: t.x - Math.sin(c.heading) * 6, z: t.z - Math.cos(c.heading) * 6, vx: Math.sin(c.heading) * 14, vz: Math.cos(c.heading) * 14 });
    step(40, {}, { throttle: 1 });
    expect(has('wrecked')).toBe(true);
    expect([p.ride, p.out]).toEqual([RIDE.none, 1]);
    expect(w.items.things.some((o) => o.kind === BURNT)).toBe(true);
    expect(w.couriers[0].sabotage).toBeGreaterThanOrEqual(MAYHEM.sabotage.wreck);
  });

  it('goes through the railing into the river, and its driver swims ashore', () => {
    const { w, m, step, has } = game(), { river } = city.layout, p = m.players[0];
    const places = city.streets.flatMap((s, i) => [1, -1].flatMap((side) => [0.3, 0.5, 0.7].map((share) => {
      const along = city.part(i, share), q = city.at(i, along, side * (s.wall - 3)), wall = city.at(i, along, side * (s.wall - 0.3)), { nx, nz } = city.edge(wall.x, wall.z);
      return { ...q, nx, nz, wet: river!.bank(wall.x + nx * 6, wall.z + nz * 6) < 0 };
    }))), way = places.find((q) => q.wet)!;
    Object.assign(w.cars[0], { x: way.x, z: way.z, y: city.ground(way.x, way.z), heading: Math.atan2(way.nx, way.nz), vx: way.nx * 20, vz: way.nz * 20 });
    step(30, { throttle: 1 });
    expect([has('overboard'), p.ride, m.sinking.length]).toEqual([true, RIDE.none, 1]);
    step(60 * 6);
    expect([has('splash'), p.wet, p.down, p.out, m.sinking.length]).toEqual([true, 0, 0, 1, 0]);
    expect(city.distance(p.x, p.z)).toBeLessThan(city.streets[city.nearest(p.x, p.z).street].wall);
  });
});

describe('prison', () => {
  it('lets out whoever sabotages someone, on foot at the hospital', () => {
    const { w, m, step, press } = game(), p = m.players[0];
    abandon(w as never, 0);
    Object.assign(p, { arrested: 1, watch: 1, slots: [BANANA, -1, -1] });
    press(0, { slot: 1 });
    step(150, {}, { throttle: 1 });
    expect(p.arrested).toBe(0);
    expect([p.out, p.ride]).toEqual([1, RIDE.none]);
    expect(Math.hypot(p.x - city.hospital.x, p.z - city.hospital.z)).toBeLessThan(3);
    expect(w.couriers[0].sabotage).toBeGreaterThan(0);
  });
});

describe('the city', () => {
  it('has a different event every two minutes', () => {
    for (const seed of [1, 2, 3]) expect([0, 1, 2, 3].map((n) => eventAt(seed, n)).sort()).toEqual([STRIKE, BLACKOUT, STORM, GOLDEN]);
    const { w, m, step, seen } = game(), kinds: number[] = [];
    for (const minutes of [8, 6, 4, 2]) {
      w.clock = minutes * 60 * TICK_RATE + 1;
      step(2);
      kinds.push(m.event.kind);
      expect(w.settings.weather).toBe(m.event.kind === STORM ? 'snow' : 'clear');
      if (m.event.kind === GOLDEN) expect(golden(w as never)).toMatchObject({ id: -1, order: { golden: 1 } });
    }
    expect(kinds.sort()).toEqual([0, 1, 2, 3]);
    expect(seen.filter((e) => e.type === 'city')).toHaveLength(4);
  });

  it('pays double in the final minute, with the police after everyone', () => {
    const { w, m, step, order } = game(), o = order(0), before = worth(w, o, 0);
    w.clock = FINALE + 1;
    step(3);
    expect([m.finale, worth(w, o, 0)]).toEqual([true, before * 2]);
    expect(m.players.every((p) => p.wanted)).toBe(true);
  });

  it('has objectives that never come twice, nor ones about a river where there is none', () => {
    for (const seed of [1, 2, 3]) {
      const won: number[] = [];
      for (let n = 0; n < 12; n++) won.push(nextGoal(4, seed, 1, won, false).goal);
      expect(new Set(won).size).toBe(12);
      expect(won.some((g) => GOALS[g].river)).toBe(false);
      expect(new Set([0, 1, 2, 3].map((id) => nextGoal(4, seed, id, [], true).goal)).size).toBe(4);
    }
    expect(Object.values(GOAL).sort((a, b) => a - b)).toEqual(GOALS.map((_, i) => i));
  });

  it('pays for a secret objective, and has awards', () => {
    const { w, m, step } = game(), p = m.players[0];
    expect(m.players[0].goal).not.toBe(m.players[1].goal);
    Object.assign(p, { goal: GOAL.wreck, prey: 1, done: 0 });
    m.players[1].tally[TALLY.drops] = 3;
    p.tally[TALLY.wrecks] = 1;
    expect(awards(m).map((a) => [a.title, a.id])).toEqual([['Demolition expert', 0], ['Butterfingers', 1]]);
    wreckedBy(w as never, 0, 1);
    // It pays, and the next one is something else.
    expect(w.couriers[0].bonus).toBe(GOALS[GOAL.wreck].pay);
    expect([p.won, p.done]).toEqual([[GOAL.wreck], 0]);
    expect(p.goal).not.toBe(GOAL.wreck);
    Object.assign(p, { goal: GOAL.deliver, done: GOALS[GOAL.deliver].need - 1 });
    advance(w as never, 0, GOAL.deliver);
    expect(p.won).toEqual([GOAL.wreck, GOAL.deliver]);
    step(1);
    expect(w.couriers[1].bonus).toBe(0);
  });
});
