import { describe, expect, it } from 'vitest';
import type { Game } from '../src/net/protocol.ts';
import { driveAi } from '../src/sim/ai.ts';
import { NO_INPUT, type CarInput, type CarState } from '../src/sim/car.ts';
import { City, hasCity } from '../src/sim/city.ts';
import { TRACK } from '../src/sim/config.ts';
import { createExpress, driveCourier, stepExpress, type ExpressWorld } from '../src/sim/express.ts';
import { cityField, trackField, type Field } from '../src/sim/field.ts';
import { BANANA, BARRICADE, isBroken, ITEM, ITEMS, isRare, itemAt, NITRO, OIL, STONE } from '../src/sim/items.ts';
import { MAPS } from '../src/sim/maps.ts';
import { Track } from '../src/sim/track.ts';
import { createWorld, stepWorld, type World } from '../src/sim/world.ts';
import { human, network, robot } from './network.ts';

const track = new Track(MAPS[0]), city = new City(MAPS[0]);
const GO: CarInput = { ...NO_INPUT, throttle: 1 }, USE: CarInput = { ...GO, use: true };

/** The same checks for both modes: a world with players only, and a way to step it. */
interface Rig { world: World | ExpressWorld; field: Field; step(inputs: CarInput[]): void; place(car: number, x: number, z: number, heading: number, speed: number): void }
const rigs: Record<string, (players: number) => Rig> = {
  race(players) {
    const world = createWorld(track, Array.from({ length: players }, (_, i) => human(i)));
    world.raceTick = 1;
    return {
      world, field: trackField(track), step: (inputs) => stepWorld(world, inputs, track),
      place(car, x, z, heading, speed) {
        let index = 0;
        track.samples.forEach((p, i) => { if (Math.hypot(p.x - x, p.z - z) < Math.hypot(track.samples[index].x - x, track.samples[index].z - z)) index = i; });
        const { s, d } = track.project(x, z, index);
        Object.assign(world.cars[car], { x, z, heading, vx: Math.sin(heading) * speed, vz: Math.cos(heading) * speed, index, s, d });
      },
    };
  },
  express(players) {
    const world = createExpress(city, Array.from({ length: players }, (_, i) => human(i)), 3, 5);
    world.raceTick = 1;
    world.traffic.length = 0;
    return {
      world, field: cityField(city), step: (inputs) => stepExpress(world, inputs, city),
      place: (car, x, z, heading, speed) => { Object.assign(world.cars[car], { x, z, y: city.ground(x, z), heading, vx: Math.sin(heading) * speed, vz: Math.cos(heading) * speed }); },
    };
  },
};
const speed = (c: CarState) => Math.hypot(c.vx, c.vz);

describe.each(Object.entries(rigs))('items in %s', (_, rig) => {
  /** Two vans in line on a straight, 18 m apart, with the first holding an item. */
  const chase = (item: number, v = 25) => {
    const r = rig(2), b = r.field.boxes[0], lane = r.field.boxes[0];
    const heading = 's' in lane && lane.s ? track.pose(lane.s).heading : (() => { const n = city.nearest(b.x, b.z); return city.heading(n.street, n.along); })();
    const fx = Math.sin(heading), fz = Math.cos(heading);
    r.world.items.boxes.forEach((box) => { box.readyAt = 1e9; });
    r.place(0, b.x + fx * 6, b.z + fz * 6, heading, v);
    r.place(1, b.x - fx * 14, b.z - fz * 14, heading, v);
    r.world.cars[0].item = item;
    return { ...r, cars: r.world.cars as CarState[] };
  };

  it('are picked up one at a time and used once for each press', () => {
    const { world, field, step, place } = rig(1), car = world.cars[0], [a, b] = field.boxes;
    place(0, a.x, a.z, 0, 0);
    step([NO_INPUT]);
    expect(car.item).toBe(itemAt(0, 0));
    expect(world.events).toContainEqual({ type: 'item', car: 0, item: car.item });
    const first = car.item;
    place(0, b.x, b.z, 0, 0);
    step([NO_INPUT]);
    expect(car.item).toBe(first);
    expect(world.items.boxes[1].gen).toBe(0);
    step([USE]);
    // Holding the key does not use the next one as well.
    car.item = STONE;
    const laid = world.items.laid;
    for (let i = 0; i < 20; i++) step([USE]);
    expect(car.item).toBe(STONE);
    step([NO_INPUT]);
    step([USE]);
    expect(car.item).toBe(-1);
    expect(world.items.laid).toBe(laid + 1);
  });

  it('nitro is faster than the boost', () => {
    const top = (item: number, input: CarInput) => {
      const { step, cars } = chase(item, 40);
      cars[0].boost = 1;
      let best = 0;
      for (let i = 0; i < 55; i++) { step([input, NO_INPUT]); best = Math.max(best, speed(cars[0])); }
      return best;
    };
    expect(top(NITRO, USE)).toBeGreaterThan(top(-1, { ...GO, boost: true }) + 8);
  });

  it.each([BANANA, OIL, BARRICADE, STONE])('%i catches the van behind, not its owner', (item) => {
    const { world, step, cars } = chase(item);
    const traps: { car: number; by: number; item: number }[] = [];
    let slowest = 99;
    for (let i = 0; i < 60; i++) {
      step([i ? GO : USE, GO]);
      for (const e of world.events) if (e.type === 'trap') traps.push(e);
      if (traps.length) slowest = Math.min(slowest, speed(cars[1]));
    }
    expect(traps[0]).toMatchObject({ car: 1, by: 0, item });
    expect(traps.every((t) => t.car === 1)).toBe(true);
    if (item === BARRICADE || item === STONE) expect(slowest).toBeLessThan(23);
    if (item === BANANA) expect(world.items.things).toHaveLength(0);
    if (item === OIL) expect(world.items.things).toHaveLength(1);
  });

  it('a stone flies, tumbles and comes to rest between the walls', () => {
    const { world, step, cars, field } = chase(STONE, 45);
    step([USE, GO]);
    const t = world.items.things[0], from = { x: t.x, z: t.z };
    let high = 0, tipped = 0;
    for (let i = 0; i < 600; i++) {
      step([NO_INPUT, i < 30 ? GO : { ...NO_INPUT, brake: speed(cars[1]) > 1 ? 1 : 0 }]);
      high = Math.max(high, t.y);
      tipped = Math.max(tipped, Math.abs(t.tip));
    }
    expect(Math.hypot(t.x - from.x, t.z - from.z)).toBeGreaterThan(8);
    expect(high).toBeGreaterThan(0.3);
    expect(tipped).toBeGreaterThan(1);
    expect(Math.hypot(t.vx, t.vz) + Math.abs(t.roll) + t.y).toBe(0);
    const at = { x: t.x, z: t.z };
    field.confine(t, ITEM.radius[STONE]);
    expect(Math.hypot(t.x - at.x, t.z - at.z)).toBeLessThan(0.01);
  });

  it('a barricade holds a slow van, but not for ever', () => {
    const { world, step, cars } = chase(BARRICADE, 0);
    step([{ ...NO_INPUT, use: true }, NO_INPUT]);
    const [t] = world.items.things, heading = cars[1].heading;
    cars[1].x = t.x - Math.sin(heading) * 2.6;
    cars[1].z = t.z - Math.cos(heading) * 2.6;
    let ticks = 0;
    while (t.hp > 0 && ticks < 300) { step([NO_INPUT, GO]); ticks++; }
    expect(ticks).toBeGreaterThan(20);
    expect(ticks).toBeLessThan(120);
  });

  it('a hydrant throws the van about 2 m up, and a lamp post only falls', () => {
    for (const kind of ['hydrant', 'lamp'] as const) {
      const { world, field, step, place } = rig(1), car = world.cars[0], i = field.fixtures.findIndex((f, k) => f.kind === kind && k > 2), f = field.fixtures[i];
      place(0, f.x - Math.sin(f.heading) * 4, f.z - Math.cos(f.heading) * 4, f.heading, 20);
      let high = 0;
      const seen: string[] = [];
      for (let k = 0; k < 90; k++) {
        step([NO_INPUT]);
        high = Math.max(high, field.lift(car));
        for (const e of world.events) seen.push(e.type);
      }
      expect(seen.filter((t) => t === kind)).toHaveLength(1);
      expect(isBroken(world.items, i, world.tick)).toBe(true);
      if (kind === 'hydrant') { expect(high).toBeGreaterThan(1.7); expect(high).toBeLessThan(2.4); }
      else expect(high).toBeLessThan(0.3);
      expect(field.lift(car)).toBeLessThan(0.1);
    }
  });
});

it('places nothing outside the walls or on top of each other', () => {
  for (const m of MAPS) for (const field of [trackField(new Track(m)), ...(hasCity(m) ? [cityField(new City(m))] : [])]) {
    const all = [...field.boxes, ...field.fixtures];
    expect(field.boxes.length).toBeGreaterThan(20);
    expect(field.fixtures.filter((f) => f.kind === 'hydrant').length).toBeGreaterThan(15);
    all.forEach((a, i) => all.slice(i + 1).forEach((b) => expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThan(1)));
  }
  const t = new Track(MAPS[2]);
  for (const b of trackField(t).boxes) expect(Math.abs(b.d)).toBeLessThan(TRACK.halfWidth - 1);
  // The rare ones are for Mayhem only.
  const seen = (mayhem: boolean) => [...new Set(Array.from({ length: 400 }, (_, i) => itemAt(i, 0, mayhem ? 'mayhem' : 'weight')))].sort();
  expect(seen(false)).toEqual(ITEMS.map((_, i) => i).filter((i) => !isRare(i)));
  expect(seen(true)).toEqual(ITEMS.map((_, i) => i));
});

it('computer drivers pick items up, use them and fall for some', () => {
  const count: Record<string, number> = {};
  for (const m of MAPS) {
    const t = new Track(m), w = createWorld(t, [0, 1, 2, 3].map((i) => ({ ...robot, model: i, skill: i % 3 })), 1, 1);
    while (!w.over && w.tick < 60 * 300) {
      stepWorld(w, [], t);
      for (const e of w.events) {
        const key = e.type === 'use' || e.type === 'trap' ? `${e.type} ${ITEMS[e.item].id}` : e.type;
        count[key] = (count[key] ?? 0) + 1;
      }
    }
    expect(w.over).toBe(true);
  }
  console.log('three races between computer drivers:', JSON.stringify(count));
  expect(count.item).toBeGreaterThan(15);
  ITEMS.forEach((item, i) => isRare(i) ? expect(count[`use ${item.id}`]).toBeUndefined() : expect(count[`use ${item.id}`], item.id).toBeGreaterThan(0));
});

describe('items over a slow connection', () => {
  const keys = (i: CarInput, tick: number) => ({ ...i, steer: Math.abs(i.steer) > 0.22 ? Math.sign(i.steer) : 0, brake: i.brake > 0.3 ? 1 : 0, use: tick % 120 < 4 });
  const games: Record<string, [() => Game, (g: Game, seat: number) => CarInput]> = {
    race: [() => ({ kind: 'race', level: track, world: createWorld(track, [robot, human(1), human(2), human(3)], 1, 1) }),
      (g, seat) => keys(driveAi(g.world as World, seat, track, { grip: 0.8, speed: 1, reaction: 5, greed: 1 }), g.world.tick)],
    express: [() => ({ kind: 'express', level: city, world: createExpress(city, [human(0), human(1), human(2), human(3)], 3, 11) }),
      (g, seat) => keys(driveCourier(g.world as ExpressWorld, city, 0.75, seat), g.world.tick)],
  };
  it.each(Object.entries(games))('%s: everyone sees the same items and broken lamps', (_, [make, drive]) => {
    const n = network(make, 1, [2, 3], drive);
    // Hand everyone something now and then, so that it does not depend on what they happen to drive over.
    for (let k = 0; k < 8; k++) {
      n.host.game.world.cars.forEach((c, i) => { if (c.item < 0) c.item = (k + i) % ITEMS.length; });
      n.run(60 * 8);
    }
    const { items } = n.host.game.world, used = n.events[0].filter((e) => e.type === 'use');
    expect(items.laid).toBeGreaterThan(3);
    expect(new Set(used.map((e) => e.car)).size).toBeGreaterThan(1);
    for (const [k, g] of n.guests.entries()) {
      const w = g.game.world, late = n.host.game.world.tick - 30;
      const settled = (list: typeof items.things) => list.filter((t) => t.born < late && t.until > late + 90 && !t.vx && !t.vz);
      const theirs = settled(w.items.things), ours = settled(items.things), same = ours.filter((t) => theirs.some((o) => o.id === t.id && o.kind === t.kind && Math.hypot(o.x - t.x, o.z - t.z) < 0.1));
      // One may be gone on one side only, if someone has driven into it just now.
      expect(same.length).toBeGreaterThanOrEqual(Math.max(ours.length, theirs.length) - 1);
      const old = (b: typeof items.broken) => Object.entries(b).filter(([, x]) => x.tick < late).map(([i]) => i);
      expect(old(w.items.broken)).toEqual(expect.arrayContaining(old(items.broken)));
      // A guest hears of every use, give or take what is still on its way.
      expect(Math.abs(n.events[k + 1].filter((e) => e.type === 'use').length - used.length)).toBeLessThanOrEqual(1);
    }
  });
});
