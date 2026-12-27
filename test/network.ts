import { GuestPlay, HostPlay } from '../src/net/play.ts';
import type { Game, Snap, ToHost } from '../src/net/protocol.ts';
import type { CarInput } from '../src/sim/car.ts';
import type { Driver } from '../src/sim/world.ts';

export const human = (i: number): Driver => ({ kind: 'human', name: `P${i}`, look: '', color: i, model: i, skill: 0 });
export const robot: Driver = { kind: 'ai', name: 'AI', look: '', color: 9, model: 0, skill: 0 };

/** Delivers messages in order, `delay` to `delay + jitter` ticks late, as text. */
class Wire<T> {
  private queue: { at: number; text: string }[] = [];
  private last = 0;
  sent = 0;
  largest = 0;
  constructor(private delay: number, private jitter: number, private to: (m: T) => void) {}
  send(m: T, now: number) {
    const text = JSON.stringify(m);
    this.sent += text.length;
    this.largest = Math.max(this.largest, text.length);
    this.last = Math.max(this.last, now + this.delay + Math.floor(Math.random() * (this.jitter + 1)));
    this.queue.push({ at: this.last, text });
  }
  deliver(now: number) { while (this.queue[0]?.at <= now) this.to(JSON.parse(this.queue.shift()!.text)); }
}

/** A host and guests, each with a world of their own. `drive` steers a player by what their own screen shows. */
export function network(make: () => Game, hostSeat: number, guestSeats: number[], drive: (g: Game, seat: number) => CarInput, delay = 4, jitter = 3) {
  let now = 0;
  const down: Wire<Snap>[] = [], up: Wire<ToHost>[] = [];
  const host = new HostPlay(make(), hostSeat, (s) => down.forEach((w) => w.send(s, now)));
  const guests = guestSeats.map((seat, i) => new GuestPlay(make(), seat, (m) => up[i].send(m, now)));
  guests.forEach((g, i) => {
    down.push(new Wire<Snap>(delay, jitter, (s) => g.receive(s)));
    up.push(new Wire<ToHost>(delay, jitter, (m) => { if (m.t === 'in') host.receive(guestSeats[i], m.n, m.k); }));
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
