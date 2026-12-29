import type { AnyCar } from '../net/protocol.ts';
import { CHECKPOINTS } from '../sim/config.ts';
import type { ExpressEvent, ExpressWorld } from '../sim/express.ts';
import { BANANA, ITEMS, OIL } from '../sim/items.ts';
import type { Mayhem } from '../sim/mayhem.ts';
import { RIDE } from '../sim/vehicles.ts';
import type { TrafficCar } from '../sim/traffic.ts';
import type { World } from '../sim/world.ts';
import type { Before } from '../render/view.ts';

/** Ticks kept before and after a moment, how many moments, and how near in time two of them are one. */
const LEAD = 210, TAIL = 150, KEEP = 4, SAME = 170;
/** Slow motion: its speed, from this many ticks before the moment to this many after. */
const SLOW = { speed: 0.35, from: 24, to: 50 };
/** A second good moment of the same kind counts for less. */
const AGAIN = 0.55;

/** One tick of a game, with only what the picture needs. */
interface Frame { world: World | ExpressWorld; traffic: Float32Array }
export interface Clip { title: string; score: number; kind: string; focus: number; frames: Frame[]; hit: number }
type Moment = Pick<Clip, 'title' | 'score' | 'kind' | 'focus'>;

const nameOf = (world: World | ExpressWorld, id: number) => world.drivers[id]?.name.replace(/ \(you\)$/, '') ?? 'someone';

/** What is worth seeing again, and how much. */
export function momentOf(world: World | ExpressWorld, e: ExpressEvent | World['events'][number]): Moment | null {
  const who = nameOf(world, e.car), other = (id: number) => (id >= 0 && id !== e.car && world.drivers[id] ? nameOf(world, id) : '');
  const moment = (kind: string, score: number, title: string, focus = e.car): Moment => ({ kind, score, title, focus });
  switch (e.type) {
    case 'wrecked': return moment(e.type, other(e.by) ? 100 : 80, other(e.by) ? `${other(e.by)} blew up ${who}` : `${who} blew up`);
    case 'overboard': return moment(e.type, other(e.by) ? 98 : 84, other(e.by) ? `${other(e.by)} sent ${who} into the river` : `${who} went for a swim`);
    case 'claim': return e.car === e.on ? null : moment(e.type, 110, `${who} collected the bounty on ${nameOf(world, e.on)}`, e.on);
    case 'sabotage': return e.ruin ? moment('ruin', 70, `${who} ruined ${nameOf(world, e.victim)}’s order`, e.victim) : moment(e.type, 45, `${who} got ${nameOf(world, e.victim)}`, e.victim);
    case 'found': return moment(e.type, 65, `${who} found ${e.ride === RIDE.tank ? 'a tank' : 'a helicopter'}`);
    case 'arrest': return moment(e.type, 60, `${who} got arrested`);
    case 'steal': return moment(e.type, 58, `${who} stole ${nameOf(world, e.victim)}’s furniture`);
    case 'hurt': return moment(e.type, 40, `${who} was knocked down`);
    case 'trap': return moment(e.type, e.item === BANANA ? 50 : e.item === OIL ? 38 : 42, `${who} ran into ${other(e.by) ? `${other(e.by)}’s ` : ''}${ITEMS[e.item]?.name.toLowerCase() ?? 'a trap'}`);
    case 'hydrant': return moment(e.type, 44, `${who} took off on a hydrant`);
    case 'pedestrian': return moment(e.type, 30, `${who} hit a pedestrian`);
    case 'land': return e.seconds > 0.9 ? moment(e.type, 25 + Math.min(25, e.seconds * 10), `${who} flew for ${e.seconds.toFixed(1)} seconds`) : null;
    case 'sale': return e.value > 0 ? moment(e.type, ('sales' in world && world.over ? 48 : 12) + Math.min(20, e.value / 4000), 'sales' in world && world.over ? `${who} sold the last load` : `${who} sold it all at stop ${(world.cars[e.car] as { passed: number }).passed % CHECKPOINTS || CHECKPOINTS}`) : null;
    case 'finish': return e.place ? null : moment(e.type, 55, `${who} won the race`);
    case 'burst': return e.tier > 2 ? moment(e.type, 26, `${who} held a long drift`) : null;
    case 'deliver': return moment(e.type, 10 + Math.min(20, e.delivery.fee / 1000), `${who} delivered for ${e.delivery.fee.toLocaleString('cs')} Kč`);
    default: return null;
  }
}

const TRAFFIC = ['x', 'z', 'heading', 'vx', 'vz', 'loose'] as const;

function shoot(world: World | ExpressWorld, shown: { cars: AnyCar[]; traffic: TrafficCar[]; mayhem: Mayhem | null } | undefined): Frame {
  const { items } = world, w = world as ExpressWorld, traffic = shown?.traffic ?? w.traffic ?? [], numbers = new Float32Array(traffic.length * TRAFFIC.length);
  traffic.forEach((t, i) => TRAFFIC.forEach((key, k) => { numbers[i * TRAFFIC.length + k] = t[key]; }));
  return {
    traffic: numbers,
    world: {
      ...world, events: [], cars: structuredClone(shown?.cars ?? world.cars),
      items: { ...items, boxes: items.boxes.map((b) => ({ ...b })), things: items.things.map((t) => ({ ...t })), broken: { ...items.broken } },
      ...('traffic' in world ? {
        trams: world.trams.map((t) => ({ ...t })), smashed: { ...world.smashed }, struck: { ...world.struck }, offers: [], mayhem: structuredClone(shown?.mayhem ?? world.mayhem),
        couriers: world.couriers.map((c) => ({ ...c, order: c.order && { ...c.order } })), settings: { ...world.settings },
      } : { pickups: world.pickups.map((p) => ({ ...p })), sales: [...world.sales] }),
    } as World | ExpressWorld,
  };
}

/** Films a game as it goes and keeps its best moments. */
export class Recorder {
  private ring: Frame[] = [];
  private pending: { clip: Clip; left: number } | null = null;
  private done: Clip[] = [];

  /** Call after every tick. A guest passes on what their screen shows, which has been smoothed. */
  note(world: World | ExpressWorld, shown?: { cars: AnyCar[]; traffic: TrafficCar[]; mayhem: Mayhem | null }) {
    const frame = shoot(world, shown);
    this.ring.push(frame);
    if (this.ring.length > LEAD) this.ring.shift();
    if (this.pending) {
      this.pending.clip.frames.push(frame);
      if (--this.pending.left <= 0) this.finish();
    }
    for (const e of world.events) {
      const m = momentOf(world, e as ExpressEvent), held = this.pending?.clip;
      if (!m || held && held.score >= m.score) continue;
      // Something better in the middle of another moment takes its place, with what led to it.
      if (held && held.frames.length - held.hit > SAME) this.finish();
      this.pending = { left: TAIL, clip: { ...m, frames: this.pending?.clip.frames ?? [...this.ring], hit: (this.pending?.clip.frames ?? this.ring).length - 1 } };
      const { clip } = this.pending, extra = clip.frames.length - LEAD;
      if (extra > 0) { clip.frames.splice(0, extra); clip.hit -= extra; }
    }
  }

  private finish() {
    if (this.pending) this.done = best([...this.done, this.pending.clip]);
    this.pending = null;
  }

  /** The best moments so far, the very best first. */
  clips(): Clip[] {
    return best([...this.done, ...(this.pending ? [this.pending.clip] : [])]).filter((c) => c.frames.length > 40);
  }
}

/** The highest scores, with each further one of a kind marked down. */
export function best(clips: Clip[]): Clip[] {
  const left = [...clips], out: Clip[] = [], worth = (c: Clip) => c.score * AGAIN ** out.filter((o) => o.kind === c.kind).length;
  while (left.length && out.length < KEEP) {
    const next = left.reduce((a, b) => (worth(b) > worth(a) ? b : a));
    out.push(next);
    left.splice(left.indexOf(next), 1);
  }
  return out;
}

/** Plays clips one after another, over and over, with slow motion where it matters. */
export class Replay {
  index = 0;
  private at = 0;
  private base: TrafficCar[];
  /** Called at the start of each clip. */
  onClip: (clip: Clip, index: number) => void = () => {};
  private fresh = true;

  constructor(readonly clips: Clip[], world: World | ExpressWorld) { this.base = 'traffic' in world ? structuredClone(world.traffic) : []; }

  get clip() { return this.clips[this.index]; }

  private traffic(f: Frame): TrafficCar[] {
    return this.base.map((t, i) => ({ ...t, ...Object.fromEntries(TRAFFIC.map((key, k) => [key, f.traffic[i * TRAFFIC.length + k]])) }));
  }

  /** Move on by `dt` seconds. Returns what to draw. */
  step(dt: number): { before: Before; world: World | ExpressWorld; alpha: number; dt: number; focus: number; turn: number; slow: boolean } {
    if (!this.fresh && this.at >= this.clip.frames.length - 1.001) {
      this.index = (this.index + 1) % this.clips.length;
      this.fresh = true;
    }
    if (this.fresh) {
      this.fresh = false;
      this.at = 0;
      this.onClip(this.clip, this.index);
    }
    const { frames, hit, focus } = this.clip, off = this.at - hit, slow = off > -SLOW.from && off < SLOW.to, pace = slow ? SLOW.speed : 1;
    this.at = Math.min(frames.length - 1.001, this.at + dt * 60 * pace);
    const i = Math.max(0, Math.floor(this.at)), a = frames[i], b = frames[i + 1], was = a.world as ExpressWorld;
    return {
      before: { cars: a.world.cars, traffic: this.traffic(a), mayhem: was.mayhem },
      world: 'traffic' in b.world ? { ...b.world, traffic: this.traffic(b) } : b.world,
      alpha: this.at - i, dt: dt * pace, focus, slow,
      // Round the scene, from the side where it is going.
      turn: 2.3 - (this.at / frames.length) * 1.5 * (this.index % 2 ? -1 : 1),
    };
  }
}
