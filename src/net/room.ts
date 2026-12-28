import { MAX_PLAYERS, VERSION, type Bytes, type Profile, type Shared, type Start, type ToGuest, type ToHost } from './protocol.ts';
import type { Signal } from './voice.ts';

/** An open connection to one other player, whatever carries it. Messages arrive in the order they were sent. */
export interface Link<Out, In> {
  send(message: Out | Bytes): void;
  close(): void;
  onMessage: (message: In | Bytes) => void;
  onClose: () => void;
}

const PING_MS = 2000, TIMEOUT_MS = 15000;

/** Give up on a connection that has gone silent. Closing a laptop does not close its connections. */
function watch(link: Link<{ t: 'ping' }, never>, gone: () => void) {
  let heard = Date.now();
  const timer = setInterval(() => {
    if (Date.now() - heard > TIMEOUT_MS) { stop(); gone(); } else link.send({ t: 'ping' });
  }, PING_MS);
  const stop = () => clearInterval(timer);
  return { heard: () => { heard = Date.now(); }, stop };
}

/** `ids[i]` belongs to player `i` and stays the same when others leave. */
export interface RoomState { players: Profile[]; ids: number[]; you: number; shared: Shared }

/** Checks what guests claim about themselves. */
export type Clean = (p: unknown) => Profile;

interface Seat { id: number; link: Link<ToGuest, ToHost>; profile?: Profile; place: number; watch: ReturnType<typeof watch> }

/** The room on the computer of whoever opened it. Players are the host, then guests in order of arrival. */
export class HostRoom {
  readonly role = 'host';
  playing = false;
  onChange = () => {};
  onInput: (place: number, keys: Bytes) => void = () => {};
  /** `place` is where they sat in the running game, or -1. */
  onLeave: (name: string, place: number) => void = () => {};
  /** Set up a voice connection with the player who has this id. */
  onSignal: (from: number, signal: Signal) => void = () => {};
  private seats: Seat[] = [];
  /** The host is 0. */
  private nextId = 1;

  constructor(readonly code: string, private me: Profile, private shared: Shared, private clean: Clean, private shut: () => void) {}

  get state(): RoomState { return { players: [this.me, ...this.guests.map((s) => s.profile!)], ids: [0, ...this.guests.map((s) => s.id)], you: 0, shared: this.shared }; }
  private get guests() { return this.seats.filter((s) => s.profile); }

  accept(link: Link<ToGuest, ToHost>) {
    const seat: Seat = { id: this.nextId++, link, place: -1, watch: watch(link as never, () => { link.close(); this.drop(seat); }) };
    this.seats.push(seat);
    link.onClose = () => this.drop(seat);
    link.onMessage = (m) => {
      seat.watch.heard();
      if (m instanceof Uint8Array) {
        if (seat.place >= 0) this.onInput(seat.place, m);
      } else if (m?.t === 'hello') this.greet(seat, m);
      else if (!seat.profile) return;
      else if (m?.t === 'me') { seat.profile = this.clean(m.me); this.changed(); }
      else if (m?.t === 'voice') this.pass(seat.id, m.to, m.signal);
    };
  }

  signal(to: number, signal: Signal) { this.pass(0, to, signal); }

  /** Hand a voice signal to the host or on to a guest. */
  private pass(from: number, to: number, signal: Signal) {
    if (to === 0) this.onSignal(from, signal);
    else this.guests.find((s) => s.id === to)?.link.send({ t: 'voice', from, signal });
  }

  private greet(seat: Seat, m: { v: number; me: Profile }) {
    const reason = m.v !== VERSION ? 'One of you has an older version of the game. Reload the page on both computers.'
      : !seat.profile && this.guests.length >= MAX_PLAYERS - 1 ? `This room is full. It holds ${MAX_PLAYERS} players.` : '';
    if (reason) {
      seat.link.send({ t: 'no', reason });
      // Let the message get there first.
      setTimeout(() => { seat.link.close(); this.drop(seat); }, 500);
      return;
    }
    seat.profile = this.clean(m.me);
    this.changed();
  }

  private drop(seat: Seat) {
    if (!this.seats.includes(seat)) return;
    seat.watch.stop();
    this.seats = this.seats.filter((s) => s !== seat);
    if (!seat.profile) return;
    this.onLeave(seat.profile.name, seat.place);
    this.changed();
  }

  update(me: Profile, shared: Shared) {
    this.me = me;
    this.shared = shared;
    this.changed();
  }

  private changed() {
    const state = this.state;
    this.guests.forEach((s, i) => s.link.send({ t: 'room', ...state, you: i + 1, playing: this.playing }));
    this.onChange();
  }

  /** `places[i]` is where player `i` sits in `drivers`. */
  start(start: Omit<Start, 'you'>, places: number[]) {
    this.playing = true;
    this.guests.forEach((s, i) => {
      s.place = places[i + 1];
      s.link.send({ t: 'start', ...start, you: s.place });
    });
  }

  broadcast(snap: Bytes) {
    for (const s of this.seats) if (s.place >= 0) s.link.send(snap);
  }

  /** Back to the room after a game. */
  finish() {
    if (!this.playing) return;
    this.playing = false;
    for (const s of this.seats) s.place = -1;
    this.changed();
  }

  close() {
    for (const s of this.seats) { s.watch.stop(); s.link.onClose = () => {}; s.link.close(); }
    this.seats = [];
    this.shut();
  }
}

/** The same room seen from a guest's computer. */
export class GuestRoom {
  readonly role = 'guest';
  state?: RoomState;
  playing = false;
  onChange = () => {};
  onStart: (s: Start) => void = () => {};
  onSnap: (s: Bytes) => void = () => {};
  onSignal: (from: number, signal: Signal) => void = () => {};
  /** The room is gone, or never let us in. */
  onEnd: (reason: string) => void = () => {};
  private watch: ReturnType<typeof watch>;
  private ended = false;

  constructor(readonly code: string, me: Profile, private link: Link<ToHost, ToGuest>) {
    const lost = () => this.end(this.state ? `${this.state.players[0].name} closed the room, or the connection was lost.` : 'The connection could not be made.');
    this.watch = watch(link as never, lost);
    link.onClose = lost;
    link.onMessage = (m) => {
      this.watch.heard();
      if (m instanceof Uint8Array) this.onSnap(m);
      else if (m.t === 'room') {
        this.state = { players: m.players, ids: m.ids, you: m.you, shared: m.shared };
        this.playing = m.playing;
        this.onChange();
      } else if (m.t === 'start') this.onStart(m);
      else if (m.t === 'voice') this.onSignal(m.from, m.signal);
      else if (m.t === 'no') this.end(m.reason);
    };
    link.send({ t: 'hello', v: VERSION, me });
  }

  send(m: ToHost | Bytes) { if (!this.ended) this.link.send(m); }
  update(me: Profile) { this.send({ t: 'me', me }); }
  signal(to: number, signal: Signal) { this.send({ t: 'voice', to, signal }); }

  private end(reason: string) {
    if (this.ended) return;
    this.close();
    this.onEnd(reason);
  }

  close() {
    this.ended = true;
    this.watch.stop();
    this.link.onClose = () => {};
    this.link.close();
  }
}

export type Room = HostRoom | GuestRoom;
