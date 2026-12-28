import type { ExpressEvent, ExpressWorld } from '../sim/express.ts';
import { golden } from '../sim/cityEvents.ts';
import type { Mayhem } from '../sim/mayhem.ts';
import type { World } from '../sim/world.ts';
import { momentOf } from './replay.ts';

/** Seconds that the camera stays with someone at least, and at most while others are about as interesting. */
const LEAST = 5, MOST = 14;

/** Picks whom the big screen follows: wherever something is going on, and everybody in turn. */
export class Director {
  focus = 0;
  private since = 0;
  private heat: number[] = [];
  private seen: number[] = [];

  /** Call after every tick. Returns whether there was a cut. */
  tick(world: World | ExpressWorld) {
    const n = world.drivers.length, now = world.tick / 60, m = 'mayhem' in world ? world.mayhem : null;
    if (this.heat.length !== n) { this.heat = Array(n).fill(0); this.seen = Array(n).fill(0); this.since = now; }
    this.heat = this.heat.map((h) => h * 0.996);
    for (const e of world.events) {
      const moment = momentOf(world, e as ExpressEvent);
      if (moment && moment.focus >= 0) this.heat[moment.focus] = Math.max(this.heat[moment.focus], moment.score);
    }
    this.seen[this.focus] = now;
    const prize = m ? golden(world as ExpressWorld & { mayhem: Mayhem })?.id ?? -1 : -1;
    // The longer someone has been out of the picture, the sooner they are back in it.
    const pull = (i: number) => (m?.players[i].arrested ? -100 : this.heat[i] + Math.min(40, (now - this.seen[i]) * 1.5) + (m?.players[i].wanted ? 22 : 0) + (prize === i ? 25 : 0));
    const next = this.heat.reduce((a, _, i) => (pull(i) > pull(a) ? i : a), 0), here = now - this.since;
    const gone = !!m?.players[this.focus]?.arrested;
    if (next === this.focus || !gone && (here < LEAST || here < MOST && pull(next) < pull(this.focus) + 30)) return false;
    this.focus = next;
    this.since = now;
    return true;
  }
}
