import { describe, expect, it } from 'vitest';
import { AUDIENCE, Audience, choices, odds, type Board, type Purse } from '../src/net/audience.ts';
import { GuestPlay, HostPlay } from '../src/net/play.ts';
import { MAX_PHONES, MAX_PLAYERS, VERSION, type Bytes, type Game, type Profile, type Shared, type ToGuest, type ToHost } from '../src/net/protocol.ts';
import { HostRoom, Spectator, type Link } from '../src/net/room.ts';
import { NO_INPUT } from '../src/sim/car.ts';
import { City } from '../src/sim/city.ts';
import { TICK_RATE } from '../src/sim/config.ts';
import { createExpress, earned, stepExpress, type ExpressWorld } from '../src/sim/express.ts';
import { MAPS } from '../src/sim/maps.ts';
import { PACES, type Mayhem } from '../src/sim/mayhem.ts';
import { Track } from '../src/sim/track.ts';
import { createWorld } from '../src/sim/world.ts';
import { human, robot } from './network.ts';

const city = new City(MAPS[0]);
type World = ExpressWorld & { mayhem: Mayhem };
const mayhem = (drivers = [0, 1, 2, 3].map(human)) => ({ kind: 'express' as const, level: city, world: createExpress(city, structuredClone(drivers), 10, 7, 'clear', PACES[1]) as World });
const room = { players: [], map: 'praha' };

describe('odds', () => {
  it('are even at the start and favour the leader more and more', () => {
    expect(new Set(odds([0, 0, 0, 0], 0))).toEqual(new Set([3.7]));
    const early = odds([10_000, 2000, 5000, 0], 0.1), late = odds([10_000, 2000, 5000, 0], 0.7);
    expect(early[0]).toBeLessThan(early[2]);
    expect(late[0]).toBeLessThan(early[0]);
    expect(late[3]).toBeGreaterThan(early[3]);
    for (const o of [...early, ...late]) expect(o).toBeGreaterThanOrEqual(AUDIENCE.low);
  });
});

describe('audience', () => {
  it('takes bets, and pays them by the odds at that time', () => {
    const a = new Audience(), g = mayhem();
    a.join('x', 'Eva');
    a.join('y', 'Ota');
    a.receive('x', { t: 'bet', on: 0, value: 500 }); // No game yet
    a.begin(g, 'mayhem');
    a.receive('x', { t: 'bet', on: 2, value: 1000 });
    a.receive('y', { t: 'bet', on: 1, value: 5000 });
    for (const bad of [{ on: 2, value: 1e9 }, { on: 9, value: 5 }, { on: 1, value: -5 }, { on: 1, value: 0.5 }, { on: '__proto__', value: 5 }]) a.receive('x', { t: 'bet', ...bad } as never);
    expect(a.purse('x')).toMatchObject({ money: 4000, bets: [{ on: 2, value: 1000, odds: 3.7 }] });
    g.world.couriers[2].tips = 1e5;
    g.world.over = true;
    a.tick();
    a.tick();
    expect(a.purse('x')).toMatchObject({ money: 7700, won: 3700, bets: [] });
    expect(a.purse('y')).toMatchObject({ money: 0, won: 0 });
    a.begin(mayhem(), 'mayhem');
    expect(a.purse('y')).toMatchObject({ money: AUDIENCE.least, won: null });
  });

  it('stops taking bets late in the game, and pays them back if it is called off', () => {
    const a = new Audience(), g = mayhem();
    a.join('x', 'Eva');
    a.begin(g, 'mayhem');
    a.receive('x', { t: 'bet', on: 2, value: 1000 });
    g.world.clock = 140 * TICK_RATE;
    expect(a.board(room).open).toBe(false);
    a.receive('x', { t: 'bet', on: 2, value: 1000 });
    expect(a.purse('x')!.money).toBe(4000);
    a.stop();
    expect(a.purse('x')!.money).toBe(5000);
  });

  it('decides which event comes next', () => {
    const a = new Audience(), g = mayhem(), w = g.world;
    for (const id of ['x', 'y', 'z']) a.join(id, id);
    a.begin(g, 'mayhem');
    w.raceTick = 1;
    w.clock = 522 * TICK_RATE;
    const run = (seconds: number) => { for (let i = 0; i < seconds * TICK_RATE; i++) { stepExpress(w, w.drivers.map(() => NO_INPUT), city); a.tick(); } };
    a.tick();
    expect(a.board(room).ballot).toBeNull();
    run(3);
    const { options } = a.board(room).ballot!, unlikely = options.find((k) => k !== choices(w)[0])!;
    expect(options.length).toBe(3);
    a.receive('x', { t: 'vote', kind: options[0] });
    a.receive('x', { t: 'vote', kind: unlikely });
    a.receive('y', { t: 'vote', kind: unlikely });
    a.receive('z', { t: 'vote', kind: 99 });
    expect(a.board(room).ballot!.counts.reduce((p, q) => p + q)).toBe(2);
    run(35);
    expect(a.board(room).ballot).toBeNull();
    let news;
    for (let i = 0; i < 6 * TICK_RATE && !news; i++) { stepExpress(w, w.drivers.map(() => NO_INPUT), city); news = w.events.find((e) => e.type === 'city'); }
    expect(news).toMatchObject({ kind: unlikely, voted: true });
    expect(w.mayhem.ballot).toBe(-1);
  });
});

/** Two ends of a connection that delivers at once. */
function pair(): [Link<ToGuest, ToHost>, Link<ToHost, ToGuest>] {
  const end = () => ({ onMessage: () => {}, onClose: () => {} }) as never as Link<never, never>, a = end(), b = end();
  const copy = (m: unknown) => (m instanceof Uint8Array ? m : JSON.parse(JSON.stringify(m)));
  Object.assign(a, { send: (m: unknown) => b.onMessage(copy(m) as never), close: () => b.onClose() });
  Object.assign(b, { send: (m: unknown) => a.onMessage(copy(m) as never), close: () => a.onClose() });
  return [a, b] as never;
}
const me: Profile = { name: 'Host', look: '', color: 1, model: 0 }, shared: Shared = { game: 'mayhem', map: 'praha', laps: 1, clock: 3, difficulty: 'normal' };

describe('watching a room', () => {
  const host = () => new HostRoom('ABCDE', me, shared, (p) => p as Profile, () => {});
  const phone = (h: HostRoom, id: string) => {
    const [a, b] = pair(), got = { board: null as Board | null, purse: null as Purse | null, end: '', refused: false };
    h.accept(a);
    const s = new Spectator(b, 'phone', id, `  ${id}  `);
    Object.assign(s, { onBoard: (x: Board) => { got.board = x; }, onPurse: (x: Purse) => { got.purse = x; }, onEnd: (end: string, refused: boolean) => Object.assign(got, { end, refused }) });
    h.inform();
    return { s, got };
  };

  it('takes no player\'s place, and gives a returning phone its money back', () => {
    const h = host(), many = Array.from({ length: 6 }, (_, i) => phone(h, `p${i}`));
    expect(h.state.players.length).toBe(1);
    expect(h.watching.phones).toBe(6);
    const g = mayhem();
    h.audience.begin(g, 'mayhem');
    many[0].s.send({ t: 'bet', on: 1, value: 1000 });
    expect(many[0].got.purse!.money).toBe(4000);
    many[0].s.close();
    expect(h.watching.phones).toBe(5);
    const back = phone(h, 'p0');
    h.inform();
    g.world.clock -= 60;
    h.inform();
    expect(h.audience.purse('p0')).toMatchObject({ money: 4000, bets: [{ on: 1, value: 1000 }] });
    expect(back.got.board!.players.length).toBe(MAX_PLAYERS);
    // Nobody learns the secret of someone else's phone.
    expect(JSON.stringify(back.got.board)).not.toContain('"id"');
    h.close();
  });

  it('turns away an old version, and more than fit in', () => {
    const h = host(), [a, b] = pair(), said: ToGuest[] = [];
    h.accept(a);
    b.onMessage = (m) => said.push(m as ToGuest);
    b.send({ t: 'watch', v: VERSION - 1, as: 'phone', id: 'x', name: 'x' });
    expect(said.some((m) => m.t === 'no')).toBe(true);
    for (let i = 0; i < MAX_PHONES + 3; i++) phone(h, `q${i}`);
    expect(h.watching.phones).toBe(MAX_PHONES);
    h.close();
  });
});

describe('big screen', () => {
  /** Joins after `late` ticks and compares its copy with the host's. */
  function watch(make: () => Game, late: number, then: number) {
    const host = new HostPlay(make(), 0, () => {}), screens: GuestPlay[] = [];
    const join = () => { const s = new GuestPlay(make(), -1, () => { throw new Error('a screen has nothing to say'); }); host.show((m: Bytes) => s.receive(m)); screens.push(s); return s; };
    const run = (n: number) => { for (let i = 0; i < n; i++) { host.tick({ ...NO_INPUT, throttle: 1 }); for (const s of screens) s.tick(NO_INPUT); } };
    join();
    run(late);
    join();
    run(then);
    return { host: host.game.world, screens: screens.map((s) => s.game.world) };
  }

  it('can come in the middle of a game of mayhem', () => {
    const { host, screens } = watch(() => mayhem([human(0), robot, robot, robot]), 60 * 75, 60 * 5), h = host as World;
    for (const w of screens as World[]) {
      // Carried on by a tick since the last message
      expect(w.tick - h.tick).toBe(1);
      expect(w.couriers.map(earned)).toEqual(h.couriers.map(earned));
      expect(w.couriers.map((c) => c.deliveries.length)).toEqual(h.couriers.map((c) => c.deliveries.length));
      expect(w.mayhem.players.map((p) => [p.ride, p.out, p.arrested, p.pot])).toEqual(h.mayhem.players.map((p) => [p.ride, p.out, p.arrested, p.pot]));
      expect(w.items.things.map((t) => t.id).sort()).toEqual(h.items.things.map((t) => t.id).sort());
      expect(Object.keys(w.smashed)).toEqual(Object.keys(h.smashed));
      h.cars.forEach((c, i) => { if (h.mayhem.players[i].ride >= 0) expect(Math.hypot(c.x - w.cars[i].x, c.z - w.cars[i].z)).toBeLessThan(1.5); });
      const off = h.traffic.map((t, i) => Math.hypot(t.x - w.traffic[i].x, t.z - w.traffic[i].z)).sort((a, b) => a - b);
      expect(off[Math.floor(off.length * 0.9)]).toBeLessThan(1);
    }
  });

  it('can come in the middle of a race', () => {
    const track = new Track(MAPS[0]), { host, screens } = watch(() => ({ kind: 'race', level: track, world: createWorld(track, structuredClone([human(0), robot, robot, robot])) }), 60 * 40, 60 * 3);
    for (const w of screens) {
      expect(w.tick - host.tick).toBe(1);
      expect('sales' in w && w.sales).toEqual('sales' in host && host.sales);
      host.cars.forEach((c, i) => expect(Math.hypot(c.x - w.cars[i].x, c.z - w.cars[i].z)).toBeLessThan(1.5));
    }
  });
});
