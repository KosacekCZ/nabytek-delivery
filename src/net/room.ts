import { Audience, type Board, type FromPhone, type Purse } from './audience.ts';
import { MAX_PHONES, MAX_PLAYERS, MAX_SCREENS, VERSION, type Bytes, type Profile, type Shared, type Start, type ToGuest, type ToHost } from './protocol.ts';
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

/** Someone who only watches: on a big screen, or on a phone of theirs, which `id` tells from others. */
interface Watcher { link: Link<ToGuest, ToHost>; as: 'phone' | 'screen'; id: string; watch: ReturnType<typeof watch>; board: string; purse: string }

const sayNo = (link: Link<ToGuest, ToHost>, reason: string, after: () => void) => {
  link.send({ t: 'no', reason });
  // Let the message get there first.
  setTimeout(() => { link.close(); after(); }, 500);
};
const OLD = 'One of you has an older version of the game. Reload the page on both computers.';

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
  readonly audience = new Audience();
  private watchers: Watcher[] = [];
  /** A big screen has come, with how to send to it. */
  onScreen: (send: (m: ToGuest | Bytes) => void) => (() => void) | undefined = () => undefined;
  private hide = new Map<Watcher, (() => void) | undefined>();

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
      else if (m?.t === 'watch' && !seat.profile) this.admit(seat, m);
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
    const reason = m.v !== VERSION ? OLD
      : !seat.profile && this.guests.length >= MAX_PLAYERS - 1 ? `This room is full. It holds ${MAX_PLAYERS} players.` : '';
    if (reason) {
      sayNo(seat.link, reason, () => this.drop(seat));
      return;
    }
    seat.profile = this.clean(m.me);
    this.changed();
  }

  /** From here on, whoever is at the other end of `seat` is not a player but a watcher. */
  private admit(seat: Seat, { v, as, id, name }: { v: number; as: unknown; id: unknown; name: unknown }) {
    const { link } = seat, kind = as === 'screen' ? 'screen' : 'phone', key = String(id).slice(0, 40);
    const twin = this.watchers.find((w) => w.as === 'phone' && kind === 'phone' && w.id === key);
    // The same phone again, after it was locked or lost its connection.
    if (twin) { this.dismiss(twin); twin.link.close(); }
    const full = this.watchers.filter((w) => w.as === kind).length >= (kind === 'screen' ? MAX_SCREENS : MAX_PHONES);
    if (v !== VERSION || full) return sayNo(link, v !== VERSION ? OLD : 'There is no more room in the audience.', () => this.drop(seat));
    seat.watch.stop();
    this.seats = this.seats.filter((s) => s !== seat);
    const w: Watcher = { link, as: kind, id: key, board: '', purse: '', watch: watch(link as never, () => { this.dismiss(w); link.close(); }) };
    this.watchers.push(w);
    link.onClose = () => this.dismiss(w);
    link.onMessage = (m) => {
      w.watch.heard();
      if (m instanceof Uint8Array || w.as === 'screen' || !m) return;
      if (m.t === 'vote' || m.t === 'bet') { this.audience.receive(w.id, m); this.inform(w); }
    };
    if (kind === 'phone') this.audience.join(key, String(name ?? '').replace(/\s+/g, ' ').trim().slice(0, 16) || 'Someone');
    else this.hide.set(w, this.onScreen((m) => link.send(m)));
    this.inform(w);
    this.onChange();
  }

  private dismiss(w: Watcher) {
    if (!this.watchers.includes(w)) return;
    w.watch.stop();
    this.watchers = this.watchers.filter((o) => o !== w);
    if (w.as === 'phone') this.audience.leave(w.id);
    this.hide.get(w)?.();
    this.hide.delete(w);
    this.onChange();
  }

  /** How many big screens and phones are watching. */
  get watching() { return { screens: this.watchers.filter((w) => w.as === 'screen').length, phones: this.watchers.filter((w) => w.as === 'phone').length }; }

  /** The game that is about to start, for every big screen. */
  present() {
    for (const w of this.watchers) if (w.as === 'screen') { this.hide.get(w)?.(); this.hide.set(w, this.onScreen((m) => w.link.send(m))); }
  }

  /** Tell everyone who watches how things stand. Call about once a second, and when something has happened. */
  inform(only?: Watcher) {
    if (!this.watchers.length) return;
    const board = this.audience.board({ players: this.state.players, map: this.shared.map }), json = JSON.stringify(board);
    for (const w of only ? [only] : this.watchers) {
      if (w.board !== json) { w.link.send(board); w.board = json; }
      const purse = w.as === 'phone' ? this.audience.purse(w.id) : null, own = JSON.stringify(purse);
      if (purse && own !== w.purse) { w.link.send(purse); w.purse = own; }
    }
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
    this.inform();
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
    this.audience.stop();
    for (const w of this.watchers) if (w.as === 'screen') { this.hide.get(w)?.(); this.hide.set(w, undefined); w.link.send({ t: 'idle' }); }
    this.changed();
  }

  close() {
    for (const s of this.seats) { s.watch.stop(); s.link.onClose = () => {}; s.link.close(); }
    for (const w of this.watchers) { w.watch.stop(); w.link.onClose = () => {}; w.link.close(); }
    this.seats = [];
    this.watchers = [];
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

/** The room for someone who only watches, on a phone or a big screen. */
export class Spectator {
  onBoard: (b: Board) => void = () => {};
  onPurse: (p: Purse) => void = () => {};
  onStart: (s: Start) => void = () => {};
  onSnap: (s: Bytes) => void = () => {};
  onIdle = () => {};
  /** `refused` says that trying again is no use. */
  onEnd: (reason: string, refused: boolean) => void = () => {};
  private watch: ReturnType<typeof watch>;
  private ended = false;

  constructor(private link: Link<ToHost, ToGuest>, as: 'phone' | 'screen', id: string, name: string) {
    const lost = () => this.end('The connection to the room was lost.', false);
    this.watch = watch(link as never, lost);
    link.onClose = lost;
    link.onMessage = (m) => {
      if (this.ended) return; // What was still on its way
      this.watch.heard();
      if (m instanceof Uint8Array) this.onSnap(m);
      else if (m.t === 'board') this.onBoard(m);
      else if (m.t === 'purse') this.onPurse(m);
      else if (m.t === 'start') this.onStart(m);
      else if (m.t === 'idle') this.onIdle();
      else if (m.t === 'no') this.end(m.reason, true);
    };
    link.send({ t: 'watch', v: VERSION, as, id, name });
  }

  send(m: FromPhone) { if (!this.ended) this.link.send(m); }

  private end(reason: string, refused: boolean) {
    if (this.ended) return;
    this.close();
    this.onEnd(reason, refused);
  }

  close() {
    this.ended = true;
    this.watch.stop();
    this.link.onClose = () => {};
    this.link.close();
  }
}

export type Room = HostRoom | GuestRoom;
