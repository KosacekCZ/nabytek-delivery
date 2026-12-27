import { afterEach, describe, expect, it, vi } from 'vitest';
import { packKeys } from '../src/net/codec.ts';
import { HostPlay } from '../src/net/play.ts';
import { packInput, unpackInput, VERSION, type Game, type Profile, type Shared, type ToGuest, type ToHost } from '../src/net/protocol.ts';
import { GuestRoom, HostRoom, type Link } from '../src/net/room.ts';
import { driveAi } from '../src/sim/ai.ts';
import { NO_INPUT } from '../src/sim/car.ts';
import { MAPS } from '../src/sim/maps.ts';
import { Track } from '../src/sim/track.ts';
import { createWorld } from '../src/sim/world.ts';
import { human, network, robot } from './network.ts';

const track = new Track(MAPS[0]);

it('packs a tick of keys into a number and back', () => {
  for (let k = 0; k < 256; k++) if ((k & 12) !== 12) expect(packInput(unpackInput(k))).toBe(k);
});

describe('race over a slow connection', () => {
  const make = (): Game => ({ kind: 'race', level: track, world: createWorld(track, [robot, human(1), human(2), human(3)], 1, 1) });
  const drive = (g: Game, seat: number) => {
    const i = driveAi(g.world as never, seat, track, { grip: 0.8, speed: 1, reaction: 5, greed: 1 });
    // Players have keys, not analogue pedals.
    return { ...i, steer: Math.abs(i.steer) > 0.25 ? Math.sign(i.steer) : 0, brake: i.brake > 0.3 ? 1 : 0 };
  };

  it('ends with the same sales and money for everyone', { timeout: 60000 }, () => {
    const n = network(make, 1, [2, 3], drive);
    n.run(60 * 200, () => n.host.game.world.over && n.guests.every((g) => g.game.world.over));
    const { world } = n.host.game as Extract<Game, { kind: 'race' }>;
    expect(world.over).toBe(true);
    expect(world.sales).toHaveLength(5);
    for (const g of n.guests) {
      const w = g.game.world as typeof world;
      expect(w.sales).toEqual(world.sales);
      expect(w.cars.map((c) => c.money)).toEqual(world.cars.map((c) => c.money));
    }
    const sales = (e: { type: string }[]) => e.filter((x) => x.type === 'sale').length;
    expect(n.events.map(sales)).toEqual([5, 5, 5]);
    // Each guest got somewhere under their own steam.
    for (const seat of [2, 3]) expect(world.cars[seat].passed).toBeGreaterThanOrEqual(3);
    expect(n.worstJump).toBeLessThan(1.5);
  });

  it('hands the van of someone who left to the computer', () => {
    const n = network(make, 1, [2, 3], drive);
    n.run(400);
    n.host.leave(3);
    const from = n.host.game.world.cars[3].progress;
    n.run(400);
    expect(n.host.game.world.cars[3].progress).toBeGreaterThan(from + 80);
    expect(n.guests[0].game.world.drivers[3].kind).toBe('ai');
  });
});

it('ignores inputs that are out of order or nonsense', () => {
  const host = new HostPlay({ kind: 'race', level: track, world: createWorld(track, [human(0), human(1)], 1, 1) }, 0, () => {});
  host.receive(1, packKeys(50, [1, 1]));
  host.receive(1, Uint8Array.of());
  host.receive(1, Uint8Array.of(1, 255, 255, 255));
  host.receive(1, Uint8Array.of(1, 1, 255, 255, 200, 255, 9));
  for (let i = 0; i < 300; i++) host.tick(NO_INPUT);
  for (const c of host.game.world.cars) expect(Number.isFinite(c.x + c.z + c.heading)).toBe(true);
});

describe('room', () => {
  afterEach(() => { vi.useRealTimers(); });
  const profile = (name: string): Profile => ({ name, look: 'fringe', color: 1, model: 0, gear: { rim: 'r2' } });
  const shared: Shared = { game: 'race', map: 'praha', laps: 1, clock: 3, difficulty: 'medium' };
  /** Two ends of a connection within this process. */
  const pair = () => {
    let open = true;
    const end = <O, I>(): Link<O, I> => ({ send: () => {}, close: () => {}, onMessage: () => {}, onClose: () => {} });
    const a = end<ToGuest, ToHost>(), b = end<ToHost, ToGuest>();
    a.send = (m) => { if (open) queueMicrotask(() => b.onMessage(structuredClone(m))); };
    b.send = (m) => { if (open) queueMicrotask(() => a.onMessage(structuredClone(m))); };
    a.close = b.close = () => { if (!open) return; open = false; queueMicrotask(() => { a.onClose(); b.onClose(); }); };
    return { a, b, cut: () => { open = false; } };
  };
  const open = () => new HostRoom('ABCDE', profile('Host'), shared, (p) => p as Profile, () => {});
  const flush = () => vi.advanceTimersByTimeAsync(5);

  it('lets friends in up to the limit, starts everyone, and tells who left', async () => {
    vi.useFakeTimers();
    const host = open(), left: string[] = [], refused: string[] = [], started: unknown[][] = [];
    host.onLeave = (name, place) => left.push(`${name}@${place}`);
    const guests = ['A', 'B', 'C', 'D'].map((name) => {
      const { a, b } = pair();
      host.accept(a);
      const g = new GuestRoom('ABCDE', profile(name), b);
      g.onEnd = (r) => refused.push(`${name}: ${r}`);
      g.onStart = (s) => started.push([s.you, s.weather]);
      return g;
    });
    await flush();
    expect(host.state.players.map((p) => p.name)).toEqual(['Host', 'A', 'B', 'C']);
    await vi.advanceTimersByTimeAsync(600);
    expect(refused).toEqual(['D: This room is full. It holds 4 players.']);
    expect(guests[1].state?.you).toBe(2);
    // Everyone sees what the others wear.
    expect(guests[0].state?.players[2].gear).toEqual({ rim: 'r2' });
    host.start({ shared, drivers: [], seed: 1, night: false, weather: 'snow' }, [0, 1, 2, 3]);
    await flush();
    expect(started).toEqual([[1, 'snow'], [2, 'snow'], [3, 'snow']]);
    guests[1].close();
    await flush();
    expect(left).toEqual(['B@2']);
    host.close();
    await flush();
    expect(refused.slice(1).map((r) => r[0])).toEqual(['A', 'C']);
  });

  it('turns away another version, and drops a guest who goes silent', async () => {
    vi.useFakeTimers();
    const host = open(), old = pair(), mute = pair();
    let answer: ToGuest | undefined;
    host.accept(old.a);
    old.b.onMessage = (m) => { if ('t' in m && m.t === 'no') answer = m; };
    old.b.send({ t: 'hello', v: VERSION + 1, me: profile('Old') });
    host.accept(mute.a);
    const guest = new GuestRoom('ABCDE', profile('Mute'), mute.b);
    await flush();
    expect(answer?.t).toBe('no');
    expect(host.state.players).toHaveLength(2);
    mute.cut();
    await vi.advanceTimersByTimeAsync(20000);
    expect(host.state.players).toHaveLength(1);
    guest.close();
    host.close();
  });
});
