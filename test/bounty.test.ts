import { describe, expect, it } from 'vitest';
import { best, momentOf, Recorder, Replay, type Clip } from '../src/game/replay.ts';
import { BOUNTY, leader, priceOn } from '../src/sim/bounty.ts';
import { NO_INPUT } from '../src/sim/car.ts';
import { City } from '../src/sim/city.ts';
import { createExpress, earned, stepExpress, type ExpressWorld } from '../src/sim/express.ts';
import { MAPS } from '../src/sim/maps.ts';
import { PACES, type Mayhem } from '../src/sim/mayhem.ts';
import { damage } from '../src/sim/vehicles.ts';
import { human } from './network.ts';

const city = new City(MAPS[1]);
type World = ExpressWorld & { mayhem: Mayhem };
function game() {
  const w = createExpress(city, [0, 1, 2, 3].map(human), 10, 4, 'clear', PACES[1]) as World;
  w.raceTick = 1;
  return w;
}
const step = (w: World, by = -1, mark = 0) => stepExpress(w, w.drivers.map((_, i) => ({ ...NO_INPUT, mark: i === by ? mark : 0 })), city);

describe('bounties', () => {
  it('takes the money of whoever puts one on a head, once for each press', () => {
    const w = game();
    step(w, 0, 3);
    expect(w.mayhem.players[2].pot).toBe(0); // Broke
    step(w);
    w.couriers[0].tips = 5000;
    for (let i = 0; i < 5; i++) step(w, 0, 3);
    expect([w.mayhem.players[2].pot, earned(w.couriers[0])]).toEqual([BOUNTY.stake, 5000 - BOUNTY.stake]);
    step(w);
    step(w, 0, 1); // On themselves
    expect(w.mayhem.players[0].pot).toBe(0);
    step(w);
    step(w, 0, 3);
    step(w);
    step(w, 0, 3);
    expect([w.mayhem.players[2].pot, earned(w.couriers[0])]).toEqual([2 * BOUNTY.stake, 1000]);
  });

  it('pays whoever destroys the vehicle, with the house adding to it for the leader', () => {
    const w = game();
    expect(leader(w)).toBe(-1);
    w.couriers[2].tips = 9000;
    w.mayhem.players[2].pot = 4000;
    expect(priceOn(w, 2)).toBe(4000 + BOUNTY.house);
    damage(w, 2, 1e6, 1, city);
    expect(w.couriers[1].bounty).toBe(4000 + BOUNTY.house);
    expect(w.mayhem.players[2].pot).toBe(0);
    // The house takes a break, so that nobody lives off the same leader.
    w.couriers[2].tips = 90_000;
    expect([leader(w), priceOn(w, 2)]).toEqual([2, 0]);
    w.tick += BOUNTY.rest;
    expect(priceOn(w, 2)).toBe(BOUNTY.house);
  });

  it('does not mind who or what was to blame', () => {
    const w = game();
    damage(w, 2, 1e6, 7, city); // A police car's number
    expect(w.events.find((e) => e.type === 'wrecked')).toMatchObject({ car: 2, by: -1 });
  });

  it('leaves the money to whoever got away', () => {
    const w = game();
    w.mayhem.players[3].pot = 6000;
    w.clock = 2;
    step(w);
    step(w);
    expect(w.over).toBe(true);
    expect(w.couriers[3].bounty).toBe(6000);
  });
});

describe('best moments', () => {
  const clip = (kind: string, score: number) => ({ kind, score, title: '', focus: 0, frames: [], hit: 0 }) as Clip;

  it('prefers variety', () => {
    expect(best([clip('a', 100), clip('a', 90), clip('b', 60), clip('c', 30), clip('a', 80)]).map((c) => `${c.kind}${c.score}`)).toEqual(['a100', 'b60', 'a90', 'c30']);
  });

  it('films a crash from before to after, and plays it over and over', () => {
    const w = game(), film = new Recorder();
    for (let i = 0; i < 260; i++) { step(w); film.note(w); }
    step(w);
    damage(w, 2, 1e6, 1, city);
    film.note(w);
    const at = w.tick;
    for (let i = 0; i < 300; i++) { step(w); film.note(w); }
    const [c] = film.clips();
    expect(c).toMatchObject({ title: 'P1 blew up P2', focus: 2, kind: 'wrecked' });
    expect(c.frames[c.hit].world.tick).toBe(at);
    expect([c.hit, c.frames.length - c.hit]).toEqual([209, 151]);
    expect((c.frames[0].world as World).mayhem.players[2].ride).toBe(2);
    expect((c.frames.at(-1)!.world as World).mayhem.players[2].ride).toBe(-1);
    const show = new Replay(film.clips(), w);
    let started = 0, slow = 0;
    show.onClip = () => { started++; };
    for (let i = 0; i < 60 * 60; i++) {
      const s = show.step(1 / 60);
      expect(s.alpha).toBeGreaterThanOrEqual(0);
      expect(s.alpha).toBeLessThanOrEqual(1);
      if (s.slow) slow++;
      expect('traffic' in s.world && s.world.traffic.length).toBe(w.traffic.length);
    }
    expect(started).toBeGreaterThan(5);
    expect(slow).toBeGreaterThan(500);
  });

  it('does not dwell on trifles', () => {
    const w = game();
    expect(momentOf(w, { type: 'smash', car: 0 })).toBeNull();
  });
});
