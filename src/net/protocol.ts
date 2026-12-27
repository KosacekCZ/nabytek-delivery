import { angleDiff, NO_INPUT, type CarInput, type CarState } from '../sim/car.ts';
import type { City } from '../sim/city.ts';
import { DT } from '../sim/config.ts';
import type { PickupState } from '../sim/delivery.ts';
import { stepExpress, type Courier, type ExpressCar, type ExpressEvent, type ExpressWorld } from '../sim/express.ts';
import type { ItemState, Thing } from '../sim/items.ts';
import type { Track } from '../sim/track.ts';
import type { TrafficCar } from '../sim/traffic.ts';
import { stepWorld, type Driver, type World } from '../sim/world.ts';

/** Raise this whenever the messages or the simulation change, so old and new pages do not play together. */
export const VERSION = 2;
export const MAX_PLAYERS = 4;

/** What a player brings to a room. */
export interface Profile { name: string; look: string; color: number; model: number }
/** What the host decides for everyone. */
export interface Shared { game: 'race' | 'express'; map: string; laps: number; clock: number; difficulty: string }

/** Everything needed to set up the same game on every computer. `you` is the receiver's place in `drivers`. */
export interface Start { shared: Shared; drivers: Driver[]; you: number; seed: number; night: boolean }

export type ToHost =
  | { t: 'hello'; v: number; me: Profile }
  | { t: 'me'; me: Profile }
  | { t: 'in'; n: number; k: number[] }
  | { t: 'ping' };
export type ToGuest =
  | { t: 'room'; players: Profile[]; you: number; shared: Shared; playing: boolean }
  | { t: 'no'; reason: string }
  | ({ t: 'start' } & Start)
  | Snap
  | { t: 'ping' };

export type Game = { kind: 'race'; world: World; level: Track } | { kind: 'express'; world: ExpressWorld; level: City };

/** One tick of keys as a small number. Steering is always full left, straight or full right. */
export const packInput = (i: CarInput) =>
  (i.throttle > 0 ? 1 : 0) | (i.brake > 0 ? 2 : 0) | (i.steer < 0 ? 4 : 0) | (i.steer > 0 ? 8 : 0) | (i.drift ? 16 : 0) | (i.boost ? 32 : 0) | (i.reset ? 64 : 0) | (i.use ? 128 : 0);
const UNPACKED = Array.from({ length: 256 }, (_, k): CarInput => ({
  throttle: k & 1 ? 1 : 0, brake: k & 2 ? 1 : 0, steer: (k & 8 ? 1 : 0) - (k & 4 ? 1 : 0), drift: !!(k & 16), boost: !!(k & 32), reset: !!(k & 64), use: !!(k & 128),
}));
export const unpackInput = (k: number) => UNPACKED[k & 255] ?? NO_INPUT;
/** A held key carries on; asking to be put back on the road does not. */
export const holdInput = (k: number) => k & ~64;

/** The state of a game at one tick. Parts that rarely change are sent only when they have. */
export interface Snap {
  t: 'snap';
  k: number;
  r: number;
  over: boolean;
  /** Cars as bare values, in the order of their keys. */
  c: unknown[][];
  /** The input last used for each player, and the number of the last one taken from them. */
  i: number[];
  a: number[];
  /** 1 for places driven by the computer. */
  ai: number[];
  e: World['events'] | ExpressEvent[];
  /** Items, each only when changed: boxes as index, gen and readyAt; things on the road as bare values; ids of things that are gone. */
  boxes?: number[];
  things?: number[][];
  gone?: number[];
  /** How many things were ever put down. */
  laid?: number;
  /** Lamps and hydrants broken since the last message. */
  broken?: ItemState['broken'];
  pickups?: number[];
  sales?: World['sales'];
  couriers?: Omit<Courier, 'deliveries'>[];
  offers?: ExpressWorld['offers'];
  clock?: number;
  issued?: number;
  smashed?: ExpressWorld['smashed'];
  traffic?: number[];
}

const short = (v: unknown) => (typeof v === 'number' ? Math.round(v * 1e4) / 1e4 : v);
const TRAFFIC_FIELDS = 6;
const THING_KEYS: (keyof Thing)[] = ['id', 'kind', 'by', 'x', 'z', 'heading', 'vx', 'vz', 'impact', 'spin', 'y', 'vy', 'tip', 'roll', 'lean', 'at', 'born', 'until', 'hp'];

/** Turns a host's world into messages. */
export class Encoder {
  private events: unknown[] = [];
  private sent = new Map<string, string>();
  private brokenUpTo = -1;
  private onRoad: number[] = [];

  /** Call after every tick, so that no event is missed between messages. */
  note(world: World | ExpressWorld) { this.events.push(...world.events); }

  private changed<T>(key: string, value: T): T | undefined {
    const json = JSON.stringify(value);
    if (this.sent.get(key) === json) return undefined;
    this.sent.set(key, json);
    return value;
  }

  /** Leaves out whatever is as it was. */
  private encodeItems(items: ItemState): Pick<Snap, 'boxes' | 'things' | 'gone' | 'laid' | 'broken'> {
    const some = <T>(list: T[]) => (list.length ? list : undefined), ids = items.things.map((t) => t.id);
    const gone = this.onRoad.filter((id) => !ids.includes(id)), broken = Object.entries(items.broken).filter(([, b]) => b.tick > this.brokenUpTo);
    this.onRoad = ids;
    for (const id of gone) this.sent.delete(`thing${id}`);
    return {
      boxes: some(items.boxes.flatMap((b, i) => this.changed(`box${i}`, [i, b.gen, b.readyAt]) ?? [])),
      things: some(items.things.flatMap((t) => { const v = this.changed(`thing${t.id}`, THING_KEYS.map((key) => short(t[key]) as number)); return v ? [v] : []; })),
      gone: some(gone), laid: this.changed('laid', items.laid), broken: broken.length ? Object.fromEntries(broken) : undefined,
    };
  }

  encode({ kind, world }: Game, i: number[], a: number[]): Snap {
    const { items } = world;
    const snap: Snap = {
      t: 'snap', k: world.tick, r: world.raceTick, over: world.over, i, a, ai: world.drivers.map((d) => (d.kind === 'ai' ? 1 : 0)),
      c: world.cars.map((c) => Object.values(c).map(short)), e: this.events as Snap['e'],
      ...this.encodeItems(items),
    };
    this.events = [];
    if (kind === 'express') snap.smashed = Object.fromEntries(Object.entries(world.smashed).filter(([, s]) => s.tick > this.brokenUpTo));
    this.brokenUpTo = world.tick;
    if (kind === 'race') {
      snap.pickups = this.changed('pickups', world.pickups.flatMap((p) => [p.gen, p.readyAt]));
      snap.sales = this.changed('sales', world.sales);
      return snap;
    }
    snap.couriers = world.couriers.map(({ deliveries: _, ...c }) => c);
    snap.offers = this.changed('offers', world.offers);
    snap.clock = world.clock;
    snap.issued = world.issued;
    snap.traffic = world.traffic.flatMap((t) => [t.x * 50, t.z * 50, angleDiff(t.heading, 0) * 1000, t.vx * 20, t.vz * 20, t.loose].map(Math.round));
    return snap;
  }
}

/** Write a message into a guest's copy of the world. Messages must arrive in order. */
export function apply({ kind, world }: Game, s: Snap) {
  world.tick = s.k;
  world.raceTick = s.r;
  world.over = s.over;
  world.drivers.forEach((d, i) => { d.kind = s.ai[i] ? 'ai' : 'human'; });
  world.cars.forEach((c, i) => Object.keys(c).forEach((key, n) => { (c as unknown as Record<string, unknown>)[key] = s.c[i][n]; }));
  const { items } = world;
  for (let i = 0; i < (s.boxes?.length ?? 0); i += 3) items.boxes[s.boxes![i]] = { gen: s.boxes![i + 1], readyAt: s.boxes![i + 2] };
  if (s.gone) items.things = items.things.filter((t) => !s.gone!.includes(t.id));
  for (const v of s.things ?? []) {
    const t = Object.fromEntries(THING_KEYS.map((key, i) => [key, v[i]])) as unknown as Thing, at = items.things.findIndex((o) => o.id === t.id);
    items.things[at < 0 ? items.things.length : at] = t;
  }
  if (s.laid !== undefined) items.laid = s.laid;
  Object.assign(items.broken, s.broken);
  if (kind === 'race') {
    if (s.pickups) world.pickups = Array.from({ length: s.pickups.length / 2 }, (_, i): PickupState => ({ gen: s.pickups![i * 2], readyAt: s.pickups![i * 2 + 1] }));
    if (s.sales) world.sales = s.sales;
    return;
  }
  s.couriers?.forEach((c, i) => Object.assign(world.couriers[i], c));
  for (const e of s.e as ExpressEvent[]) if (e.type === 'deliver') world.couriers[e.car].deliveries.push(e.delivery);
  if (s.offers) world.offers = s.offers;
  if (s.clock !== undefined) world.clock = s.clock;
  if (s.issued !== undefined) world.issued = s.issued;
  Object.assign(world.smashed, s.smashed);
  const v = s.traffic;
  if (v) world.traffic.forEach((t, i) => {
    const n = i * TRAFFIC_FIELDS;
    Object.assign(t, { x: v[n] / 50, z: v[n + 1] / 50, heading: v[n + 2] / 1000, vx: v[n + 3] / 20, vz: v[n + 4] / 20, loose: v[n + 5] });
  });
}

/** Between messages a guest carries the traffic on in a straight line. */
export function coastTraffic(traffic: TrafficCar[]) {
  for (const t of traffic) {
    t.x += t.vx * DT;
    t.z += t.vz * DT;
  }
}

export function step(game: Game, inputs: (CarInput | undefined)[], predict = false) {
  if (game.kind === 'race') stepWorld(game.world, inputs, game.level, predict);
  else if (predict) stepExpress(game.world, inputs, game.level, coastTraffic);
  else stepExpress(game.world, inputs, game.level);
}

export type AnyCar = CarState | ExpressCar;
