import { describe, expect, it } from 'vitest';
import { Audience } from '../src/net/audience.ts';
import type { Game } from '../src/net/protocol.ts';
import { driveAi } from '../src/sim/ai.ts';
import { angleDiff, NO_INPUT, spawnState, stepCar, type CarInput, type CarState } from '../src/sim/car.ts';
import { CAR_SPECS, CHECKPOINTS, TRACK } from '../src/sim/config.ts';
import { formatTime, placing, RACE, SLIDE, tierOf } from '../src/sim/drift.ts';
import { BARRICADE, CRASH, CROWD, itemAt, ROADWORKS, STONE } from '../src/sim/items.ts';
import { MAPS } from '../src/sim/maps.ts';
import { Track } from '../src/sim/track.ts';
import { WEATHER } from '../src/sim/weather.ts';
import { createWorld, standings, stepWorld, type World } from '../src/sim/world.ts';
import { human, network, robot } from './network.ts';

const tracks = MAPS.map((m) => new Track(m)), track = tracks[0];
const PLAYER = { grip: 0.8, speed: 1, reaction: 10, greed: 0.9 };
const race = (t = track, laps = 1, people = 1) => createWorld(t, [0, 1, 2, 3].map((i) => (i < 4 - people ? { ...robot, skill: i, model: i } : human(i))), laps, 1, 'clear', true);
const toEnd = (w: World, t: Track, each?: () => void, change: (i: CarInput) => CarInput = (i) => i) => {
  while (!w.over && w.tick < 60 * 400) {
    stepWorld(w, w.drivers.map((d, i) => (d.kind === 'human' ? change(driveAi(w, i, t, PLAYER)) : undefined)), t);
    each?.();
  }
  return w;
};

describe('drift handling', () => {
  /** One van at speed on endless tarmac. */
  const rolling = (): CarState => ({ ...spawnState(0, 0, 0), vz: 40 });
  const go = (c: CarState, ticks: number, keys: Partial<CarInput>, sport = true) => {
    for (let i = 0; i < ticks; i++) stepCar(c, { ...NO_INPUT, throttle: 1, ...keys }, CAR_SPECS[0], 1, WEATHER.clear, () => {}, sport);
    return c;
  };
  const speed = (c: CarState) => Math.hypot(c.vx, c.vz);

  it('points the nose into the bend and keeps the speed', () => {
    const c = go(rolling(), 60, { steer: 1, drift: true });
    expect(c.slide).toBe(1);
    expect(angleDiff(Math.atan2(c.vx, c.vz), c.heading)).toBeGreaterThan(0.45);
    expect(speed(c)).toBeGreaterThan(38);
  });

  it('holds its side while the wheel only widens or tightens the line', () => {
    const turned = (steer: number) => {
      const c = go(rolling(), 12, { steer: 1, drift: true }), from = Math.atan2(c.vx, c.vz);
      go(c, 40, { steer, drift: true });
      expect(c.slide).toBe(1);
      return angleDiff(from, Math.atan2(c.vx, c.vz));
    };
    const [out, straight, into] = [-1, 0, 1].map(turned);
    expect(out).toBeGreaterThan(0);
    expect(straight).toBeGreaterThan(out * 1.5);
    expect(into).toBeGreaterThan(straight * 1.3);
  });

  it('pays out a burst for a long drift, none for a short one or after a crash', () => {
    expect(go(go(rolling(), 15, { steer: 1, drift: true }), 1, {}).burst).toBe(0);
    const c = go(rolling(), 100, { steer: 1, drift: true }), v = speed(c);
    expect(tierOf(c.charge)).toBe(2);
    expect(go(c, 1, {})).toMatchObject({ slide: 0, burst: SLIDE.tiers[1].burst - 1 });
    expect(speed(go(c, 40, {}))).toBeGreaterThan(v + 6);
    const hit = go(rolling(), 100, { steer: 1, drift: true });
    hit.impact = 12;
    expect(go(hit, 1, {}).burst).toBe(0);
  });

  it('leaves the other modes as they were', () => {
    const c = go(rolling(), 40, { steer: 1, drift: true }, false);
    expect(c.drifting).toBe(true);
    expect(c).toMatchObject({ slide: 0, charge: 0, burst: 0, slid: 0, finished: 0 });
  });
});

describe('drift race', () => {
  it.each(tracks.map((t) => [t.map.name, t] as const))('%s: rivals drift, stay on the road and all of it adds up', (_, t) => {
    const w = race(t), bursts = [0, 0, 0, 0];
    let gates = 0;
    toEnd(w, t, () => {
      for (const c of w.cars) expect(Math.abs(c.load.length + c.unloading)).toBe(0);
      for (const e of w.events) {
        if (e.type === 'burst') bursts[e.car]++;
        if (e.type === 'gate') gates++;
        if ('item' in e) expect([BARRICADE, STONE, ROADWORKS, CROWD, CRASH]).not.toContain(e.item);
      }
    });
    expect(w.over).toBe(true);
    expect(w.cars[3].finished).toBeGreaterThan(30000);
    expect(gates).toBe(w.cars.reduce((sum, c) => sum + c.passed, 0));
    expect(Math.min(...bursts)).toBeGreaterThan(0);
    const place = standings(w).indexOf(3);
    expect(w.cars[3].money).toBe(RACE.prizes[place]);
    expect(w.sales).toEqual([]);
    // The others drive on and get their times, which changes nothing for those before them.
    const order = standings(w).slice(0, place + 1);
    for (let i = 0; i < 60 * 60; i++) stepWorld(w, [], t);
    expect(w.cars.every((c) => c.finished)).toBe(true);
    expect(standings(w).slice(0, place + 1)).toEqual(order);
    expect(w.cars[3].money).toBe(RACE.prizes[place]);
    for (const c of w.cars) if (!t.rounds.some((o) => Math.hypot(o.x - c.x, o.z - c.z) < 40)) expect(Math.abs(c.d)).toBeLessThanOrEqual(TRACK.wall);
  });

  it('is faster with drifting than without', () => {
    const time = (drift: boolean) => toEnd(createWorld(track, [human(0)], 1, 1, 'clear', true), track, undefined, (i) => (drift ? i : { ...i, drift: false })).cars[0].finished;
    expect(time(true)).toBeLessThan(time(false));
  });

  it('ranks by time at the finish, then by distance', () => {
    const w = race();
    [[0, 900], [61000, 1000], [0, 950], [60000, 1001]].forEach(([finished, progress], i) => Object.assign(w.cars[i], { finished, progress }));
    expect(placing(w)).toEqual([3, 1, 2, 0]);
  });

  it('waits for every player, but not for ever', () => {
    const w = race(track, 1, 2), last = CHECKPOINTS * track.length / CHECKPOINTS;
    Object.assign(w, { raceTick: 3000 });
    Object.assign(w.cars[3], { progress: last - 0.1, passed: CHECKPOINTS - 1, vx: Math.sin(w.cars[3].heading) * 40, vz: Math.cos(w.cars[3].heading) * 40 });
    const idle = () => stepWorld(w, [undefined, undefined, NO_INPUT, NO_INPUT], track);
    idle();
    expect(w.events).toContainEqual({ type: 'finish', car: 3, place: 0 });
    expect(w.over).toBe(false);
    for (let i = 0; i < RACE.wait - 60; i++) idle();
    expect(w.over).toBe(false);
    for (let i = 0; i < 90; i++) idle();
    expect(w.over).toBe(true);
    expect(w.cars[2]).toMatchObject({ finished: 0, money: 0 });
    expect(w.cars[3].money).toBe(RACE.prizes[0]);
  });

  it('never offers anything that blocks the track', () => {
    const seen = new Set(Array.from({ length: 3000 }, (_, i) => itemAt(i, 1, 'drift')));
    for (const item of [BARRICADE, STONE, ROADWORKS, CROWD, CRASH]) expect(seen).not.toContain(item);
    expect(seen.size).toBe(5);
  });

  it('writes times', () => expect([83456, 600009].map(formatTime)).toEqual(['1:23.45', '10:00.00']));
});

it('comes out the same for everyone over a slow connection', () => {
  const make = (): Game => ({ kind: 'race', level: track, world: race(track, 1, 3) });
  const n = network(make, 1, [2, 3], (g, seat) => {
    const i = driveAi(g.world as never, seat, track, PLAYER);
    return { ...i, steer: Math.abs(i.steer) > 0.25 ? Math.sign(i.steer) : 0, brake: i.brake > 0.3 ? 1 : 0 };
  });
  n.run(60 * 200, () => n.host.game.world.over && n.guests.every((g) => g.game.world.over));
  const { world } = n.host.game as Extract<Game, { kind: 'race' }>;
  expect(world.over).toBe(true);
  for (const g of n.guests) {
    const w = g.game.world as World;
    expect(w.cars.map((c) => [c.finished, c.money])).toEqual(world.cars.map((c) => [c.finished, c.money]));
    expect(standings(w)).toEqual(standings(world));
  }
  expect(n.events[1].filter((e) => e.type === 'burst').length).toBeGreaterThan(3);
  expect(n.worstJump).toBeLessThan(1.5);
});

it('gives the audience places and times in place of money', () => {
  const w = race(), a = new Audience(), game: Game = { kind: 'race', level: track, world: w };
  a.join('x', 'X');
  a.begin(game, 'drift');
  for (let i = 0; i < 60 * 25; i++) { stepWorld(w, [undefined, undefined, undefined, NO_INPUT], track); a.tick(); }
  const live = a.board({ players: [], map: 'praha' });
  expect(live).toMatchObject({ mode: 'Drift', stage: 'live', open: true });
  expect(live.players[3]).toMatchObject({ rank: 3 });
  expect(live.players[3].odds).toBeGreaterThan(Math.min(...live.players.map((p) => p.odds)));
  expect(live.players.find((p) => p.rank === 0)!.label).toBe('Leads');
});
