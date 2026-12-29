import { describe, expect, it } from 'vitest';
import { packInput, unpackInput } from '../src/net/protocol.ts';
import { NO_INPUT, type CarInput } from '../src/sim/car.ts';
import { City, hasCity, STREET } from '../src/sim/city.ts';
import { TICK_RATE } from '../src/sim/config.ts';
import { createExpress, earned, offersFor, stepExpress, type ExpressEvent } from '../src/sim/express.ts';
import { cityField } from '../src/sim/field.ts';
import { BANANA, BANG, BARRICADE, CRASH, CROWD, DOZER, GEYSER, isRare, ITEM, itemAt, ITEMS, NITRO, ROADWORKS, shopper, STONE, SUV, WRECK, wreckAt } from '../src/sim/items.ts';
import { MAPS } from '../src/sim/maps.ts';
import { MAYHEM, PACES, policeCars, watched, type Runner } from '../src/sim/mayhem.ts';
import type { Driver } from '../src/sim/world.ts';

const cities = MAPS.filter(hasCity).map((m) => new City(m)), city = cities[0];
const player = (kind: Driver['kind'], i: number): Driver => ({ kind, name: `P${i}`, look: '', color: 0, model: 0, skill: 0 });

/** A quiet game of people, on a straight street of its own. */
function game(players = 2) {
  const w = createExpress(city, Array.from({ length: players }, (_, i) => player('human', i)), MAYHEM.minutes, 4, 'clear', PACES[1]);
  w.raceTick = 1;
  w.traffic = [];
  w.trams = [];
  const street = city.streets.findIndex((s, i) => s.kind === 'street' && s.length > 90 && !city.tram?.streets.has(i) && !city.ramps.some((r) => city.nearest(r.x, r.z).street === i));
  const place = (id: number, share: number, d = 0) => {
    const along = city.part(street, share), p = city.at(street, along, d);
    Object.assign(w.cars[id], { ...p, heading: city.heading(street, along), vx: 0, vz: 0, y: city.ground(p.x, p.z) });
    return w.cars[id];
  };
  w.cars.forEach((_, i) => place(i, 0.1 + i * 0.25));
  const seen: ExpressEvent[] = [], step = (ticks: number, inputs: Partial<CarInput>[] = []) => {
    for (let i = 0; i < ticks; i++) { stepExpress(w, w.drivers.map((_, id) => ({ ...NO_INPUT, ...inputs[id] })), city); seen.push(...w.events); }
  };
  const push = (id: number, speed: number) => Object.assign(w.cars[id], { vx: Math.sin(w.cars[id].heading) * speed, vz: Math.cos(w.cars[id].heading) * speed });
  return { w, m: w.mayhem!, seen, step, place, push, order: (id: number) => { w.couriers[id].order = { ...offersFor(w, id)[0], left: 99999, limit: 99999, condition: 1 }; } };
}

describe('mayhem', () => {
  it('lasts ten minutes and gives everyone offers of their own', () => {
    const { w, step } = game();
    expect(w.clock).toBe(10 * 60 * TICK_RATE);
    for (const id of [0, 1]) expect(offersFor(w, id)).toHaveLength(MAYHEM.offers);
    const [mine, theirs] = [offersFor(w, 0)[0], offersFor(w, 1)];
    // Standing in someone else's ring does nothing.
    const spot = city.spots[theirs[0].spot];
    if (!offersFor(w, 0).some((o) => o.spot === theirs[0].spot)) {
      Object.assign(w.cars[0], { x: spot.x, z: spot.z, y: city.ground(spot.x, spot.z) });
      step(60);
      expect(w.couriers[0].order).toBeNull();
    }
    const own = city.spots[mine.spot];
    Object.assign(w.cars[0], { x: own.x, z: own.z, y: city.ground(own.x, own.z) });
    step(60);
    expect(w.couriers[0].order?.to).toBe(mine.to);
    expect(offersFor(w, 0)).toHaveLength(MAYHEM.offers);
    expect(offersFor(w, 1)).toEqual(theirs);
  });

  it('lets a driver out and back in, once per press', () => {
    const { w, m, step } = game(), van = w.cars[0], p = m.players[0];
    step(20, [{ enter: true }]);
    expect(p.out).toBe(1);
    step(60, [{ throttle: 1, enter: false }]);
    expect(Math.hypot(p.x - van.x, p.z - van.z)).toBeGreaterThan(4);
    expect(Math.hypot(van.vx, van.vz)).toBeLessThan(0.5);
    // Too far away to get in
    step(2, [{ enter: true }]);
    expect(p.out).toBe(1);
    step(1);
    Object.assign(p, { x: van.x + Math.cos(van.heading) * 2, z: van.z - Math.sin(van.heading) * 2 });
    step(2, [{ enter: true }]);
    expect(p.out).toBe(0);
  });

  it('walks where the camera looks', () => {
    for (const [keys, turn] of [[{ throttle: 1 }, 0], [{ brake: 1 }, Math.PI], [{ steer: 1 }, -Math.PI / 2], [{ throttle: 1, steer: -1 }, Math.PI / 4]] as const) {
      const { w, m, step } = game(), p = m.players[0], along = w.cars[0].heading;
      step(1, [{ enter: true }]);
      Object.assign(p, { x: w.cars[1].x, z: w.cars[1].z });
      Object.assign(w.cars[1], w.cars[0]);
      const from = { x: p.x, z: p.z };
      // A look along the street, so that no wall is in the way.
      step(30, [{ ...keys, look: along - turn }]);
      expect(Math.cos(Math.atan2(p.x - from.x, p.z - from.z) - along)).toBeGreaterThan(0.99);
      expect(Math.cos(p.heading - along)).toBeGreaterThan(0.99);
      expect(Math.hypot(p.vx, p.vz)).toBeCloseTo(MAYHEM.foot.walk, 1);
    }
  });

  it('starts everyone in a different part of the city', () => {
    for (const c of cities) for (let seed = 0; seed < 12; seed++) {
      const w = createExpress(c, [0, 1, 2, 3].map((i) => player('human', i)), 10, seed, 'clear', PACES[1]);
      w.cars.forEach((a, i) => {
        w.cars.slice(i + 1).forEach((b) => expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThan(200));
        w.traffic.forEach((t) => expect(Math.hypot(a.x - t.x, a.z - t.z)).toBeGreaterThan(20));
      });
    }
  });

  it('stages a crash that closes the street', () => {
    const { w, m, step, place, push } = game(), c = w.cars[1];
    place(0, 0.7);
    place(1, 0.95);
    m.players[0].slots = [CRASH, -1, -1];
    step(1, [{ slot: 1 }]);
    const { things } = w.items, suv = things.find((t) => t.kind === SUV)!;
    expect(things.filter((t) => t.kind === WRECK).length).toBeGreaterThan(1);
    expect(Math.hypot(wreckAt(suv, suv.born).x - suv.x, wreckAt(suv, suv.born).z - suv.z)).toBeGreaterThan(20);
    step(BANG + ITEM.crash.settle);
    expect(wreckAt(suv, w.tick)).toMatchObject({ x: suv.x, z: suv.z });
    // Straight at it
    const back = 14, h = suv.lean;
    Object.assign(c, { x: suv.x - Math.sin(h) * back, z: suv.z - Math.cos(h) * back, heading: h, y: city.ground(suv.x, suv.z) });
    push(1, 25);
    step(90, [{}, { throttle: 1 }]);
    expect((c.x - suv.x) * Math.sin(h) + (c.z - suv.z) * Math.cos(h)).toBeLessThan(0);
    expect(w.couriers[0].sabotage).toBe(MAYHEM.sabotage.hit);
    step(ITEM.life[SUV]);
    expect(w.items.things).toHaveLength(0);
  });

  it('pays for sabotage, once per victim in a while, and more for a ruined order', () => {
    const { w, m, step, place, push, order, seen } = game(), { hit, ruin, spare } = MAYHEM.sabotage;
    const peel = (by: number) => {
      const c = place(0, 0.4);
      w.items.things = [{ id: w.items.laid++, kind: BANANA, by, x: c.x + Math.sin(c.heading) * 3, z: c.z + Math.cos(c.heading) * 3, heading: 0, vx: 0, vz: 0, impact: 0, spin: 0, y: 0, vy: 0, tip: 0, roll: 0, lean: 0, at: 0, born: -99, until: 1e6, hp: 1 }];
      Object.assign(c, { spin: 0 });
      push(0, 15);
      step(30);
    };
    peel(0);
    expect(w.couriers.map((c) => c.sabotage)).toEqual([0, 0]);
    peel(1);
    expect(w.couriers.map((c) => c.sabotage)).toEqual([0, hit]);
    peel(1);
    expect(w.couriers[1].sabotage).toBe(hit);
    step(spare);
    order(0);
    w.couriers[0].order!.condition = MAYHEM.slip / 2;
    peel(1);
    expect(w.couriers[1].sabotage).toBe(hit + ruin);
    expect(earned(w.couriers[1])).toBe(hit + ruin);
    expect(w.couriers[0].order).toBeNull();
    expect(seen.filter((e) => e.type === 'sabotage')).toHaveLength(2);
    expect(m.players[1].spared).toBe(0);
  });

  it('does not let anyone out at speed', () => {
    const { m, step, push } = game();
    push(0, 25);
    step(1, [{ enter: true }]);
    expect(m.players[0].out).toBe(0);
  });

  it('keeps people on foot between the houses', () => {
    const { m, step } = game(), p = m.players[0];
    step(1, [{ enter: true }]);
    for (let i = 0; i < 40; i++) {
      step(30, [{ throttle: 1, boost: true, steer: (i % 3) - 1, look: i * 1.3 }]);
      expect(city.distance(p.x, p.z)).toBeLessThan(STREET.wall);
    }
  });

  it('uses each slot with its own key, from the van and on foot', () => {
    const { w, m, step } = game(), p = m.players[0];
    p.slots = [BANANA, STONE, BARRICADE];
    step(10, [{ slot: 2 }]);
    expect(p.slots).toEqual([BANANA, -1, BARRICADE]);
    expect(w.items.things.map((t) => t.kind)).toEqual([STONE]);
    step(1);
    step(1, [{ enter: true }]);
    step(1, [{ slot: 1 }]);
    step(1);
    step(1, [{ slot: 3 }]);
    expect(p.slots).toEqual([-1, -1, -1]);
    expect(w.items.things.map((t) => t.kind).sort()).toEqual([STONE, BANANA, BARRICADE].sort());
  });

  it('fills three slots, and then leaves items where they are', () => {
    const { w, m, step } = game(), p = m.players[0];
    p.slots = [BANANA, -1, BANANA];
    const at = cityField(city).boxes[0];
    Object.assign(w.cars[0], { x: at.x, z: at.z, y: city.ground(at.x, at.z) });
    step(2);
    expect(p.slots[1]).toBe(itemAt(0, 0, 'mayhem'));
    w.items.boxes[0].readyAt = 0;
    step(2);
    expect(w.items.boxes[0].gen).toBe(1);
  });

  it('has barricades that take 95 % of the speed and break', () => {
    const { w, m, step, push, place, order } = game(), c = w.cars[0];
    place(1, 0.55);
    m.players[1].slots = [BARRICADE, -1, -1];
    step(1, [{}, { slot: 1 }]);
    place(1, 0.95);
    order(0);
    push(0, 40);
    let before = 0;
    for (let i = 0; i < 120 && w.items.things[0]?.hp; i++) { before = Math.hypot(c.vx, c.vz); step(1, [{ throttle: 1 }]); }
    expect(w.items.things[0].hp).toBe(0);
    expect(Math.hypot(c.vx, c.vz) / before).toBeCloseTo(0.05, 1);
    expect(Math.hypot(c.vx, c.vz) / before).toBeLessThan(0.07);
    expect(w.couriers[0].order?.condition).toBeCloseTo(1 - MAYHEM.smash);
  });

  it('has a larger Dekorace that costs more speed than in Express', () => {
    const loss = [false, true].map((mayhem) => {
      const { w, step, push, place } = game(), c = w.cars[0];
      if (!mayhem) w.mayhem = null;
      const stone = place(1, 0.4), { x, z } = stone;
      place(1, 0.95);
      w.items.things.push({ id: 0, kind: STONE, by: 1, x, z, heading: 0, vx: 0, vz: 0, impact: 0, spin: 0, y: 0, vy: 0, tip: 0, roll: 0, lean: 0, at: 0, born: -99, until: 9999, hp: 1 });
      push(0, 30);
      let before = 30;
      for (let i = 0; i < 120; i++) {
        before = Math.hypot(c.vx, c.vz);
        step(1, [{ throttle: 1 }]);
        const now = Math.hypot(c.vx, c.vz);
        if (now < before * 0.9) return 1 - now / before;
      }
      return 0;
    });
    expect(loss[0]).toBeGreaterThan(0.1);
    expect(loss[1]).toBeGreaterThan(loss[0] * 1.6);
  });

  it('ruins an order after enough damage', () => {
    const { w, step, order, seen } = game();
    order(0);
    w.couriers[0].order!.condition = 0;
    step(1);
    expect(w.couriers[0].order).toBeNull();
    expect(seen.some((e) => e.type === 'ruined')).toBe(true);
  });

  it('closes a street for roadworks, draws a crowd, and bursts a main', () => {
    const { w, m, step, place } = game();
    place(0, 0.6);
    m.players[0].slots = [ROADWORKS, CROWD, GEYSER];
    step(1, [{ slot: 1 }]);
    const kinds = w.items.things.map((t) => t.kind);
    expect(kinds).toContain(DOZER);
    expect(kinds.filter((k) => k === BARRICADE)).toHaveLength(4);
    expect(kinds.length).toBeGreaterThan(12);
    step(1);
    step(1, [{ slot: 2 }]);
    const crowd = w.items.things.find((t) => t.kind === CROWD)!;
    for (let k = 0; k < ITEM.crowd.people; k++) for (let t = 0; t < 900; t += 60) {
      const p = shopper(crowd, k, crowd.born + t);
      expect(city.distance(p.x, p.z)).toBeLessThan(STREET.wall);
    }
    w.items.things = [];
    step(1);
    step(1, [{ slot: 3 }]);
    const { x, z } = w.items.things[0];
    Object.assign(w.cars[1], { x, z, y: city.ground(x, z) });
    let top = 0;
    for (let i = 0; i < 60; i++) { step(1); top = Math.max(top, w.cars[1].y - city.height(w.cars[1].x, w.cars[1].z)); }
    expect(top).toBeGreaterThan(2.5);
  });

  it('knocks down whoever is run over on foot, and lets them get up', () => {
    const { m, w, step, push, place, seen } = game(), p = m.players[1];
    place(1, 0.45);
    step(1, [{}, { enter: true }]);
    Object.assign(p, city.at(city.nearest(w.cars[0].x, w.cars[0].z).street, city.part(city.nearest(w.cars[0].x, w.cars[0].z).street, 0.3), 0));
    push(0, 25);
    step(60);
    expect(seen.some((e) => e.type === 'hurt' && e.car === 1)).toBe(true);
    // That is no crime against a passer-by.
    expect(m.players[0].strikes).toBe(0);
    Object.assign(w.cars[0], { vx: 0, vz: 0 });
    step(200);
    expect(p.down).toBe(0);
  });

  /** Player 0 runs over people of a sale until the police come. */
  const wanted = (players = 2) => {
    const g = game(players), { w, m, step, place, push, seen } = g;
    place(0, 0.5);
    for (let n = 0; n < MAYHEM.strikes; n++) {
      expect(m.players[0].wanted).toBe(0);
      const c = place(0, 0.5);
      w.items.things = [{ id: n, kind: CROWD, by: 1, x: c.x, z: c.z, heading: c.heading, vx: 0, vz: 0, impact: 0, spin: 0, y: 0, vy: 0, tip: 0, roll: 0, lean: 0, at: 0, born: w.tick, until: 1e6, hp: 1 }];
      const p = shopper(w.items.things[0], 0, w.tick);
      Object.assign(c, { x: p.x - Math.sin(c.heading) * 3, z: p.z - Math.cos(c.heading) * 3 });
      push(0, 20);
      step(15);
    }
    expect(seen.filter((e) => e.type === 'strike' && e.car === 0)).toHaveLength(3);
    w.items.things = [];
    return g;
  };

  it('sends the police after three pedestrians, who arrest whoever stops', () => {
    const { w, m, step, seen, order } = wanted(), p = m.players[0];
    expect(p.wanted).toBe(1);
    expect(policeCars(m)).toHaveLength(MAYHEM.police.each);
    order(0);
    step(60 * 40);
    expect(p.arrested).toBe(1);
    expect(seen.filter((e) => e.type === 'arrest')).toEqual([{ type: 'arrest', car: 0 }]);
    expect(w.couriers[0].order).toBeNull();
    // The other plays on, and the police leave.
    expect(w.over).toBe(false);
    expect(policeCars(m)).toHaveLength(0);
    expect(watched(w, 0)).toBe(1);
    // No more driving, but traps in front of the other.
    const { x, z } = w.cars[0];
    expect(p.slots.some((s) => s >= 0) && p.slots.every((s) => s !== NITRO)).toBe(true);
    p.slots = [BANANA, -1, -1];
    w.items.things = [];
    step(1, [{ slot: 1, throttle: 1 }]);
    const t = w.items.things[0], prey = w.cars[1];
    expect((t.x - prey.x) * Math.sin(prey.heading) + (t.z - prey.z) * Math.cos(prey.heading)).toBeGreaterThan(8);
    step(120, [{ throttle: 1 }]);
    expect(Math.hypot(w.cars[0].x - x, w.cars[0].z - z)).toBeLessThan(1);
  });

  it('forgets everything once the police are lost', () => {
    const { m, step, seen } = wanted(), p = m.players[0];
    for (let i = 0; i < MAYHEM.police.escape + 5 && p.wanted; i++) {
      const far = city.spots.reduce((a, b) => {
        const reach = (s: { x: number; z: number }) => Math.min(...policeCars(m).map((c) => Math.hypot(c.x - s.x, c.z - s.z)), 1e9);
        return reach(b) > reach(a) ? b : a;
      });
      Object.assign(p, { out: 1, x: far.x, z: far.z });
      step(1);
    }
    expect(seen.some((e) => e.type === 'escape')).toBe(true);
    expect([p.strikes, p.wanted, p.arrested]).toEqual([0, 0, 0]);
  });

  it('lets the first one go when everyone has been arrested', () => {
    const { w, m, step } = game();
    m.players.forEach((p: Runner) => { p.arrested = 1; });
    step(MAYHEM.police.hold + MAYHEM.mercy + 5);
    expect(w.over).toBe(false);
    expect(m.players.map((p) => p.arrested)).toEqual([0, 1]);
  });

  it('keeps the rare items to itself', () => {
    const drawn = (mayhem: boolean) => Array.from({ length: 3000 }, (_, i) => itemAt(i, 1, mayhem ? 'mayhem' : 'weight'));
    expect(drawn(false).some(isRare)).toBe(false);
    const share = drawn(true).filter(isRare).length / 3000;
    expect(share).toBeGreaterThan(0.1);
    expect(share).toBeLessThan(0.32);
    expect(new Set(drawn(true)).size).toBe(ITEMS.length);
  });

  it('sends every key', () => {
    for (const slot of [0, 1, 2, 3]) for (const enter of [true, false]) {
      const i = { ...NO_INPUT, slot, enter, throttle: 1, steer: -1 };
      expect(unpackInput(packInput(i))).toEqual(i);
    }
    for (const look of [0.5, 3, 6, -1, 20]) expect(Math.cos(unpackInput(packInput({ ...NO_INPUT, enter: true, look })).look - look)).toBeGreaterThan(0.9998);
  });
});
