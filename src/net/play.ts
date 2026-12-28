import { angleDiff, type CarInput } from '../sim/car.ts';
import type { TrafficCar } from '../sim/traffic.ts';
import type { World } from '../sim/world.ts';
import type { ExpressWorld } from '../sim/express.ts';
import type { Mayhem } from '../sim/mayhem.ts';
import { Packer, packKeys, Unpacker, unpackKeys } from './codec.ts';
import { ALL_KEYS, apply, Encoder, holdInput, packInput, PRESSES, step, unpackInput, type AnyCar, type Game, type Bytes, type Snap } from './protocol.ts';

/** Ticks between messages from the host, and from a guest. */
const SNAP_EVERY = 3, INPUT_EVERY = 3;
/** The same once the game has been over for a second. */
const IDLE_EVERY = 12;
/** Inputs a guest may have waiting at the host before the oldest are skipped. */
const BACKLOG = 8;
/** Ticks without news from a guest before their van stops accelerating. */
const SILENCE = 40;
/** Ticks a guest drives on without hearing from the host. */
const BLIND = 90;

/** The host's side of a running game: the one true world, fed by everybody's inputs. */
export class HostPlay {
  private encoder: Encoder;
  private packer = new Packer();
  private queues: number[][];
  private last: number[];
  private acks: number[];
  private quiet: number[];
  /** Ticks since the game ended. */
  private ended = 0;
  /** The world before the first tick, where everyone starts from. */
  private first: Game;
  private screens: { send: (snap: Bytes) => void; encoder: Encoder; packer: Packer }[] = [];

  constructor(readonly game: Game, readonly me: number, private broadcast: (snap: Bytes) => void) {
    this.first = { ...game, world: structuredClone(game.world) } as Game;
    this.encoder = new Encoder(game);
    const n = game.world.drivers.length;
    this.queues = Array.from({ length: n }, () => []);
    this.last = Array(n).fill(0);
    this.acks = Array(n).fill(0);
    this.quiet = Array(n).fill(0);
  }

  /** Send the game to a big screen too, which may come at any time. Returns how to stop. */
  show(send: (snap: Bytes) => void) {
    const { world } = this.game, past = 'couriers' in world ? world.couriers.flatMap((c, car) => c.deliveries.map((delivery) => ({ type: 'deliver' as const, car, delivery, seconds: 0 }))) : [];
    const screen = { send, encoder: new Encoder({ ...this.first, world: structuredClone(this.first.world) } as Game, past), packer: new Packer() };
    this.screens.push(screen);
    return () => { this.screens = this.screens.filter((s) => s !== screen); };
  }

  /** Inputs from the player in place `seat`. */
  receive(seat: number, bytes: Uint8Array) {
    const message = unpackKeys(bytes, 120);
    if (!message) return;
    const { n, k: keys } = message;
    const queue = this.queues[seat], due = this.acks[seat] + queue.length + 1;
    // The channel keeps order, so anything else is a broken or tampered client.
    if (n !== due) return;
    queue.push(...keys.map((k) => k & ALL_KEYS));
  }

  tick(control: CarInput) {
    const { world } = this.game, inputs = world.drivers.map((d, seat): CarInput | undefined => {
      if (seat === this.me) this.last[seat] = packInput(control);
      else if (d.kind === 'human') this.take(seat);
      else return undefined;
      return unpackInput(this.last[seat]);
    });
    step(this.game, inputs);
    this.encoder.note(world);
    for (const s of this.screens) s.encoder.note(world);
    if (world.over) this.ended++;
    if (world.tick % (this.ended > 60 ? IDLE_EVERY : SNAP_EVERY) === 0) {
      const inputs = this.last.map(holdInput);
      this.broadcast(this.packer.pack(this.encoder.encode(this.game, inputs, [...this.acks])));
      for (const s of this.screens) s.send(s.packer.pack(s.encoder.encode(this.game, inputs, [...this.acks])));
    }
  }

  private take(seat: number) {
    const queue = this.queues[seat];
    if (queue.length > BACKLOG) {
      const skipped = queue.splice(0, queue.length - 2);
      this.acks[seat] += skipped.length;
      const press = skipped.find((k) => k & PRESSES);
      if (press && !(queue[0] & PRESSES)) queue[0] |= press & PRESSES;
    }
    if (queue.length) {
      this.last[seat] = queue.shift()!;
      this.acks[seat]++;
      this.quiet[seat] = 0;
    } else this.last[seat] = ++this.quiet[seat] > SILENCE ? 0 : holdInput(this.last[seat]);
  }

  /** Someone has gone. In a race and in Mayhem the computer takes over their van; in Express it rolls to a stop. */
  leave(seat: number) { this.game.world.drivers[seat].kind = 'ai'; }
}

interface Shown { cars: AnyCar[]; traffic: TrafficCar[]; mayhem: Mayhem | null }
interface Offset { x: number; z: number; y: number; h: number }
type Pose = { x: number; z: number; y?: number; heading: number };

/**
 * A guest's side. Their own keys act at once: each message from the host rewinds the world to what really
 * happened, and the inputs the host had not seen yet are played again on top.
 * A big screen has no keys, and -1 for `me`: it only carries on what the others do.
 */
export class GuestPlay {
  /** What the screen should show for this and the previous tick, with corrections spread over a few frames. */
  shown: Shown;
  before: Shown;
  private truth: Game;
  private inbox: Snap[] = [];
  private unpacker = new Unpacker();
  private pending: number[] = [];
  /** Number of the last input made, and of the last one sent. */
  private made = 0;
  private sent = 0;
  private others: number[];
  private offsets: { cars: Offset[]; traffic: Offset[] };

  constructor(readonly game: Game, readonly me: number, private send: (m: Bytes) => void) {
    this.truth = { ...game, world: structuredClone(game.world) } as Game;
    this.others = game.world.drivers.map(() => 0);
    const none = (): Offset => ({ x: 0, z: 0, y: 0, h: 0 }), { cars } = game.world;
    this.offsets = { cars: cars.map(none), traffic: this.traffic.map(none) };
    this.shown = this.before = structuredClone({ cars, traffic: this.traffic, mayhem: this.mayhem });
  }

  private get mayhem() { return this.game.kind === 'express' ? this.game.world.mayhem : null; }
  private get traffic(): TrafficCar[] { return this.game.kind === 'express' ? this.game.world.traffic : []; }

  receive(bytes: Uint8Array) { this.inbox.push(this.unpacker.unpack(bytes) as unknown as Snap); }

  /** Afterwards `game.world` is the predicted present, and its `events` are what the host has reported. */
  tick(control: CarInput) {
    const { game, truth } = this, world = game.world as World & ExpressWorld, events: unknown[] = [];
    if (this.inbox.length) {
      const old = structuredClone({ cars: world.cars as Pose[], traffic: this.traffic as Pose[] });
      for (const snap of this.inbox) {
        apply(truth, snap);
        events.push(...(snap.e ?? []));
      }
      const last = this.inbox.at(-1)!;
      this.inbox = [];
      this.others = last.i;
      this.pending = this.me < 0 ? [] : this.pending.slice(Math.max(0, this.pending.length - (this.made - last.a[this.me])));
      // The same object throughout, as the display takes a new one for a new game.
      Object.assign(world, structuredClone(truth.world));
      for (const k of this.pending) this.predict(k);
      absorb(this.offsets.cars, old.cars, world.cars);
      absorb(this.offsets.traffic, old.traffic, this.traffic);
    }
    if (this.pending.length < BLIND) {
      const k = packInput(control);
      this.pending.push(k);
      this.made++;
      this.predict(k);
    }
    if (this.me >= 0 && this.made - this.sent >= (world.over ? IDLE_EVERY : INPUT_EVERY)) {
      this.send(packKeys(this.sent + 1, this.pending.slice(this.sent - this.made)));
      this.sent = this.made;
    }
    world.events = events as never;
    world.over = truth.world.over;
    this.before = this.shown;
    this.shown = { cars: shift(world.cars, this.offsets.cars), traffic: shift(this.traffic, this.offsets.traffic), mayhem: structuredClone(this.mayhem) };
  }

  private predict(k: number) {
    const inputs = this.others.map((o, seat) => unpackInput(seat === this.me ? k : o));
    step(this.game, inputs, true);
  }
}

/** Remember how far each thing jumped, so that it can be drawn sliding there. Long jumps are real ones. */
function absorb(offsets: Offset[], from: Pose[], to: Pose[]) {
  offsets.forEach((o, i) => {
    const a = from[i], b = to[i];
    o.x += a.x - b.x;
    o.z += a.z - b.z;
    o.y += (a.y ?? 0) - (b.y ?? 0);
    o.h += angleDiff(a.heading, b.heading);
    if (Math.hypot(o.x, o.z) > 9) o.x = o.z = o.y = o.h = 0;
  });
}

function shift<T extends Pose>(things: T[], offsets: Offset[]): T[] {
  return things.map((t, i) => {
    const o = offsets[i];
    o.x *= 0.88; o.z *= 0.88; o.y *= 0.8; o.h *= 0.85;
    const moved = { ...t, x: t.x + o.x, z: t.z + o.z, heading: t.heading + o.h };
    if (t.y !== undefined) moved.y = t.y + o.y;
    return moved;
  });
}
