import { GuestPlay, HostPlay } from '../src/net/play.ts';
import type { Bytes, Game } from '../src/net/protocol.ts';
import type { CarInput } from '../src/sim/car.ts';
import type { Driver } from '../src/sim/world.ts';

export const human = (i: number): Driver => ({ kind: 'human', name: `P${i}`, look: '', color: i, model: i, skill: 0 });
export const robot: Driver = { kind: 'ai', name: 'AI', look: '', color: 9, model: 0, skill: 0 };

/** Delivers messages in order, `delay` to `delay + jitter` ticks late. */
class Wire {
  private queue: { at: number; data: Bytes }[] = [];
  private last = 0;
  sent = 0;
  largest = 0;
  constructor(private delay: number, private jitter: number, private to: (data: Bytes) => void) {}
  send(data: Bytes, now: number) {
    this.sent += data.length;
    this.largest = Math.max(this.largest, data.length);
    this.last = Math.max(this.last, now + this.delay + Math.floor(Math.random() * (this.jitter + 1)));
    this.queue.push({ at: this.last, data });
  }
  deliver(now: number) { while (this.queue[0]?.at <= now) this.to(this.queue.shift()!.data); }
}

/** A host and guests, each with a world of their own. `drive` steers a player by what their own screen shows. */
export function network(make: () => Game, hostSeat: number, guestSeats: number[], drive: (g: Game, seat: number) => CarInput, delay = 4, jitter = 3) {
  let now = 0;
  const down: Wire[] = [], up: Wire[] = [];
  const host = new HostPlay(make(), hostSeat, (s) => down.forEach((w) => w.send(s, now)));
  const guests = guestSeats.map((seat, i) => new GuestPlay(make(), seat, (m) => up[i].send(m, now)));
  guests.forEach((g, i) => {
    down.push(new Wire(delay, jitter, (s) => g.receive(s)));
    up.push(new Wire(delay, jitter, (m) => host.receive(guestSeats[i], m)));
  });
  const events: { type: string; car: number }[][] = [[], ...guests.map(() => [])];
  let worstJump = 0;
  return {
    host, guests, down, events, get worstJump() { return worstJump; },
    run(ticks: number, stop = () => false) {
      for (let i = 0; i < ticks && !stop(); i++, now++) {
        [...down, ...up].forEach((w) => w.deliver(now));
        host.tick(drive(host.game, hostSeat));
        events[0].push(...host.game.world.events);
        guests.forEach((g, k) => {
          g.tick(drive(g.game, guestSeats[k]));
          events[k + 1].push(...g.game.world.events);
          // What the player sees of their own van: movement beyond what its speed explains.
          const a = g.before.cars[g.me], b = g.shown.cars[g.me];
          worstJump = Math.max(worstJump, Math.hypot(b.x - a.x, b.z - a.z) - Math.hypot(b.vx, b.vz) / 60);
        });
      }
    },
  };
}
