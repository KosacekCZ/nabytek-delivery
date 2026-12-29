import type { Board, FromPhone, Purse } from './audience.ts';
import type { Gear } from '../game/cosmetics.ts';
import { angleDiff, NO_INPUT, type CarInput, type CarState } from '../sim/car.ts';
import type { City } from '../sim/city.ts';
import { DT } from '../sim/config.ts';
import type { PickupState } from '../sim/delivery.ts';
import { stepExpress, type Courier, type ExpressCar, type ExpressEvent, type ExpressWorld } from '../sim/express.ts';
import type { Goods } from '../sim/cargo.ts';
import type { ItemState, Thing } from '../sim/items.ts';
import type { Track } from '../sim/track.ts';
import type { TrafficCar } from '../sim/traffic.ts';
import type { Parked } from '../sim/vehicles.ts';
import type { Weather } from '../sim/weather.ts';
import type { Signal } from './voice.ts';
import { stepWorld, type Driver, type World } from '../sim/world.ts';

/** Raise this whenever the messages or the simulation change, so old and new pages do not play together. */
export const VERSION = 17;
export const MAX_PLAYERS = 4;
/** How many can watch beside them, on phones and on big screens. */
export const MAX_PHONES = 40, MAX_SCREENS = 3;

/** Snapshots and inputs travel as bytes, everything else as JSON. See codec.ts. */
export type Bytes = Uint8Array<ArrayBuffer>;

/** What a player brings to a room. */
export interface Profile { name: string; look: string; color: number; model: number; gear?: Gear }
/** What the host decides for everyone. */
export interface Shared { game: 'race' | 'drift' | 'express' | 'mayhem'; map: string; laps: number; clock: number; difficulty: string }

/** Everything needed to set up the same game on every computer. `you` is the receiver's place in `drivers`. */
export interface Start { shared: Shared; drivers: Driver[]; you: number; seed: number; night: boolean; weather: Weather }

export type ToHost =
  | { t: 'hello'; v: number; me: Profile }
  | { t: 'me'; me: Profile }
  | { t: 'voice'; to: number; signal: Signal }
  /** Someone who only watches. `id` is a secret that brings a phone its money back. */
  | { t: 'watch'; v: number; as: 'phone' | 'screen'; id: string; name: string }
  | FromPhone
  | { t: 'ping' };
export type ToGuest =
  | { t: 'room'; players: Profile[]; ids: number[]; you: number; shared: Shared; playing: boolean }
  | { t: 'no'; reason: string }
  | { t: 'voice'; from: number; signal: Signal }
  | ({ t: 'start' } & Start)
  /** To those who watch. A big screen gets `start` as well, with `you` at -1, and `idle` once the game is over and done. */
  | Board | Purse | { t: 'idle' }
  | { t: 'ping' };

export type Game = { kind: 'race'; world: World; level: Track } | { kind: 'express'; world: ExpressWorld; level: City };

/** Directions that a player on foot can look in, as sent. */
const LOOKS = 256;
/** The bit after those. */
const PUNCHES = 1 << 22;
/** One tick of keys as a small number. Steering is always full left, straight or full right. */
export const packInput = (i: CarInput) =>
  (i.throttle > 0 ? 1 : 0) | (i.brake > 0 ? 2 : 0) | (i.steer < 0 ? 4 : 0) | (i.steer > 0 ? 8 : 0) | (i.drift ? 16 : 0) | (i.boost ? 32 : 0) | (i.reset ? 64 : 0) | (i.use ? 128 : 0) | (i.slot & 3) << 8 | (i.enter ? 1024 : 0)
  | (Math.round((i.look / (Math.PI * 2)) * LOOKS) & LOOKS - 1) << 11 | i.mark << 19 | (i.punch ? PUNCHES : 0);
/** Keys that act once for each press, which must not get lost. */
export const PRESSES = 128 | 3 << 8 | 1024 | 7 << 19 | PUNCHES;
export const ALL_KEYS = 2048 * LOOKS * 8 - 1 | PUNCHES;
const UNPACKED = Array.from({ length: 2048 }, (_, k): CarInput => ({
  ...NO_INPUT,
  throttle: k & 1 ? 1 : 0, brake: k & 2 ? 1 : 0, steer: (k & 8 ? 1 : 0) - (k & 4 ? 1 : 0), drift: !!(k & 16), boost: !!(k & 32), reset: !!(k & 64), use: !!(k & 128), slot: k >> 8 & 3, enter: !!(k & 1024),
}));
export const unpackInput = (k: number): CarInput => (k > 2047 ? { ...UNPACKED[k & 2047], look: ((k >> 11 & LOOKS - 1) / LOOKS) * Math.PI * 2, mark: k >> 19 & 7, punch: !!(k & PUNCHES) } : UNPACKED[k & 2047] ?? NO_INPUT);
/** A held key carries on; asking to be put back on the road does not. */
export const holdInput = (k: number) => k & ~64;

/** The state of a game at one tick. Parts that rarely change are sent only when they have. */
export interface Snap {
  t: 'snap';
  k: number;
  r: number;
  over: boolean;
  /** Cars as bare values, in the order of their keys and in the units of SCALE. */
  c: unknown[][];
  /** The input last used for each player, and the number of the last one taken from them. */
  i: number[];
  a: number[];
  /** 1 for places driven by the computer. */
  ai: number[];
  e?: World['events'] | ExpressEvent[];
  /** Items, each only when changed: boxes as index, gen and readyAt; things on the road as bare values, like cars, one after another; ids of things that are gone. */
  boxes?: number[];
  things?: number[];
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
  /** Pedestrians knocked over since the last message. */
  struck?: ExpressWorld['struck'];
  /** What traffic does other than going straight on: the car, then its changes. */
  traffic?: number[];
  /** Place and speed of each tram. */
  trams?: number[];
  /** In Mayhem: each player's Runner as bare values, like cars, and the police cars one after another. */
  mayhem?: unknown[][];
  police?: number[];
  /** Vehicles without a driver, each as its own values and then those of its car; furniture on the ground; what is going on in the city, and until when. */
  parked?: unknown[][];
  sinking?: unknown[][];
  goods?: Goods[];
  city?: number[];
}

/** Units per metre, radian, and so on. Finer than anyone can see. Values not listed are whole numbers or sent as they are. */
const SCALE: Record<string, number> = {
  x: 200, z: 200, y: 200, heading: 2000, vx: 100, vz: 100, vy: 100, slip: 100, steer: 100, boost: 500, impact: 10, s: 50, d: 50, progress: 50, dodge: 50,
  hop: 200, hopV: 100, spin: 500, tip: 500, roll: 500, lean: 500, swing: 500,
};
const pack = (key: string, v: unknown) => (key in SCALE ? Math.round((v as number) * SCALE[key]) : v);
const unpack = (key: string, v: unknown) => (key in SCALE ? (v as number) / SCALE[key] : v);
const THING_KEYS: (keyof Thing)[] = ['id', 'kind', 'by', 'x', 'z', 'heading', 'vx', 'vz', 'impact', 'spin', 'y', 'vy', 'tip', 'roll', 'lean', 'at', 'born', 'until', 'hp'];

/** Units for the traffic, and how far it may stray from a straight line before the guests are told: metres, radians, m/s. */
const TRAFFIC_SCALE = [50, 50, 200, 20, 20], TRAFFIC_FIELDS = 7;
const NEAR = { range: 140, place: 0.05, turn: 0.02, speed: 0.5 }, FAR = { place: 0.4, turn: 0.15, speed: 2 };

const PARKED_KEYS = ['id', 'ride', 'paint', 'hull', 'since', 'order'] as const;
const POLICE_KEYS = ['x', 'z', 'heading', 'vx', 'vz', 'y', 'vy', 'air', 'boosting'] as const;

/** Units per metre for the place and speed of a tram. */
const TRAM_SCALE = 100;

type Moving = Pick<TrafficCar, 'x' | 'z' | 'heading' | 'vx' | 'vz' | 'loose'>;
/** What a guest assumes about the traffic between news. */
function coast(cars: Moving[], ticks: number) {
  for (const t of cars) {
    t.x += t.vx * DT * ticks;
    t.z += t.vz * DT * ticks;
    t.loose = Math.max(0, t.loose - ticks);
  }
}
const changeTo = (t: Moving, [x, z, h, vx, vz, loose]: number[]) => {
  const [a, b, c, d, e] = TRAFFIC_SCALE;
  Object.assign(t, { x: t.x + x / a, z: t.z + z / b, heading: t.heading + h / c, vx: t.vx + vx / d, vz: t.vz + vz / e, loose });
};

/** Turns a host's world into messages. */
export class Encoder {
  private events: unknown[] = [];
  private sent = new Map<string, string>();
  private brokenUpTo = -1;
  private onRoad: number[] = [];
  /** The traffic as the guests have it. */
  private traffic?: { tick: number; cars: Moving[] };

  /**
   * Give it the world as it was before the first tick, as the guests start from the same one. For someone who comes later,
   * the first message holds all that has changed since, but for what only events tell: those are in `past`.
   */
  constructor({ kind, world }: Game, past: ExpressEvent[] = []) {
    this.events = past;
    if (kind === 'express') this.traffic = { tick: world.tick, cars: world.traffic.map(({ x, z, heading, vx, vz, loose }) => ({ x, z, heading, vx, vz, loose })) };
  }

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
      things: some(items.things.flatMap((t) => this.changed(`thing${t.id}`, THING_KEYS.map((key) => pack(key, t[key]) as number)) ?? [])),
      gone: some(gone), laid: this.changed('laid', items.laid), broken: broken.length ? Object.fromEntries(broken) : undefined,
    };
  }

  encode({ kind, world }: Game, i: number[], a: number[]): Snap {
    const { items } = world;
    const snap: Snap = {
      t: 'snap', k: world.tick, r: world.raceTick, over: world.over, i, a, ai: world.drivers.map((d) => (d.kind === 'ai' ? 1 : 0)),
      c: world.cars.map((c) => Object.entries(c).map(([key, v]) => pack(key, v))), e: this.events.length ? this.events as Snap['e'] : undefined,
      ...this.encodeItems(items),
    };
    this.events = [];
    if (kind === 'express') {
      const smashed = Object.entries(world.smashed).filter(([, s]) => s.tick > this.brokenUpTo);
      if (smashed.length) snap.smashed = Object.fromEntries(smashed);
      const struck = Object.entries(world.struck).filter(([, s]) => s.tick > this.brokenUpTo);
      if (struck.length) snap.struck = Object.fromEntries(struck);
    }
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
    snap.traffic = this.strayed(world);
    if (world.trams.length) snap.trams = world.trams.flatMap((t) => [t.s, t.v].map((v) => Math.round(v * TRAM_SCALE)));
    if (world.mayhem) {
      snap.mayhem = world.mayhem.players.map((p) => Object.entries(p).map(([key, v]) => pack(key, v)));
      snap.police = world.mayhem.police.flatMap(({ target, car }) => [target, ...POLICE_KEYS.map((key) => (target < 0 ? 0 : pack(key, Number(car[key])) as number))]);
      const { parked, sinking, goods, event } = world.mayhem, standing = (list: Parked[]) => list.map((v) => [...PARKED_KEYS.map((key) => v[key]), ...Object.entries(v.car).map(([key, w]) => pack(key, w))]);
      Object.assign(snap, { parked: standing(parked), sinking: standing(sinking), goods, city: [event.kind, event.until] });
    }
    return snap;
  }

  /** The traffic that is not where the guests think it is. They see less of what is far from every van. */
  private strayed(world: ExpressWorld): number[] | undefined {
    const { cars, tick } = this.traffic!, out: number[] = [];
    coast(cars, world.tick - tick);
    this.traffic!.tick = world.tick;
    let last = 0;
    world.traffic.forEach((t, i) => {
      const g = cars[i], turn = angleDiff(t.heading, g.heading), near = world.cars.some((c) => Math.abs(c.x - t.x) < NEAR.range && Math.abs(c.z - t.z) < NEAR.range);
      const most = near ? NEAR : FAR;
      if (Math.hypot(t.x - g.x, t.z - g.z) < most.place && Math.abs(turn) < most.turn && Math.hypot(t.vx - g.vx, t.vz - g.vz) < most.speed && t.loose === g.loose) return;
      const change = [...[t.x - g.x, t.z - g.z, turn, t.vx - g.vx, t.vz - g.vz].map((v, k) => Math.round(v * TRAFFIC_SCALE[k])), t.loose];
      changeTo(g, change);
      out.push(i - last, ...change);
      last = i;
    });
    return out.length ? out : undefined;
  }
}

/** Write a message into a guest's copy of the world. Every message must arrive, in order. */
export function apply({ kind, world }: Game, s: Snap) {
  const ticks = s.k - world.tick;
  world.tick = s.k;
  world.raceTick = s.r;
  world.over = s.over;
  world.drivers.forEach((d, i) => { d.kind = s.ai[i] ? 'ai' : 'human'; });
  world.cars.forEach((c, i) => Object.keys(c).forEach((key, n) => { (c as unknown as Record<string, unknown>)[key] = unpack(key, s.c[i][n]); }));
  const { items } = world;
  for (let i = 0; i < (s.boxes?.length ?? 0); i += 3) items.boxes[s.boxes![i]] = { gen: s.boxes![i + 1], readyAt: s.boxes![i + 2] };
  if (s.gone) items.things = items.things.filter((t) => !s.gone!.includes(t.id));
  for (let n = 0; n < (s.things?.length ?? 0); n += THING_KEYS.length) {
    const t = Object.fromEntries(THING_KEYS.map((key, i) => [key, unpack(key, s.things![n + i])])) as unknown as Thing, at = items.things.findIndex((o) => o.id === t.id);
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
  for (const e of (s.e ?? []) as ExpressEvent[]) if (e.type === 'deliver') world.couriers[e.car].deliveries.push(e.delivery);
  if (s.offers) world.offers = s.offers;
  if (s.clock !== undefined) world.clock = s.clock;
  if (s.issued !== undefined) world.issued = s.issued;
  Object.assign(world.smashed, s.smashed);
  Object.assign(world.struck, s.struck);
  s.trams?.forEach((v, i) => { world.trams[i >> 1][i % 2 ? 'v' : 's'] = v / TRAM_SCALE; });
  if (world.mayhem) {
    const { mayhem } = world, { players, police } = mayhem, keys = Object.keys(world.cars[0]), each = POLICE_KEYS.length + 1;
    s.mayhem?.forEach((values, i) => Object.keys(players[i]).forEach((key, n) => { (players[i] as unknown as Record<string, unknown>)[key] = unpack(key, values[n]); }));
    police.forEach((unit, i) => {
      if (!s.police) return;
      unit.target = s.police[i * each];
      POLICE_KEYS.forEach((key, n) => { (unit.car as unknown as Record<string, unknown>)[key] = unpack(key, s.police![i * each + n + 1]); });
      unit.car.boosting = !!unit.car.boosting;
    });
    const standing = (list: unknown[][]) => list.map((values) => ({
      ...Object.fromEntries(PARKED_KEYS.map((key, n) => [key, values[n]])), car: Object.fromEntries(keys.map((key, n) => [key, unpack(key, values[PARKED_KEYS.length + n])])),
    }) as unknown as Parked);
    if (s.parked) mayhem.parked = standing(s.parked);
    if (s.sinking) mayhem.sinking = standing(s.sinking);
    if (s.goods) mayhem.goods = s.goods;
    if (s.city) [mayhem.event.kind, mayhem.event.until] = s.city;
  }
  coast(world.traffic, ticks);
  const v = s.traffic ?? [];
  for (let n = 0, i = 0; n < v.length; n += TRAFFIC_FIELDS) changeTo(world.traffic[i += v[n]], v.slice(n + 1, n + TRAFFIC_FIELDS));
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
