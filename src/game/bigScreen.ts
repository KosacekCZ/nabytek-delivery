import { joinRoom } from '../net/peer.ts';
import { GuestPlay } from '../net/play.ts';
import type { Board } from '../net/audience.ts';
import type { Game, Start } from '../net/protocol.ts';
import { Spectator } from '../net/room.ts';
import type { View } from '../render/view.ts';
import { NO_INPUT } from '../sim/car.ts';
import { CITY_EVENTS } from '../sim/cityEvents.ts';
import { DT } from '../sim/config.ts';
import type { ExpressEvent, ExpressWorld } from '../sim/express.ts';
import { awards } from '../sim/goals.ts';
import type { World } from '../sim/world.ts';
import { Director } from './director.ts';
import { $, el, formatMoney, hex } from './hud.ts';
import { audienceLink } from './links.ts';
import { qrCode } from './qr.ts';
import { momentOf, Recorder } from './replay.ts';
import { ReplayView } from './replayView.ts';

const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
/** Ticks between the end of a game and its best moments. */
const PAUSE = 130;
const RETRY_MS = 3000;

/** The game on a television: follows the action, and shows the audience's votes and bets. It only watches. */
export class BigScreen {
  private seat: Spectator | null = null;
  private play: GuestPlay | null = null;
  private director = new Director();
  private recorder = new Recorder();
  private replays: ReplayView;
  private board: Board | null = null;
  private accumulator = 0;
  private over = 0;
  private looks: string[] = [];
  private newsUntil = 0;
  private built: Record<string, string> = {};

  /** `setUp` loads a game like for any player. `idle` draws what is behind the waiting screen. */
  constructor(private code: string, private view: View, private on: { setUp(start: Start): { game: Game; looks: string[] }; idle(dt: number): void; hear(e: ExpressEvent): void; music(name: string): void }) {
    this.replays = new ReplayView(view);
    document.body.dataset.mode = 'screen';
    $('big').hidden = false;
    const link = audienceLink(code);
    $('bigqr').replaceChildren(qrCode(link));
    $('bigcode').textContent = code;
    void this.connect();
  }

  private async connect() {
    this.say('Looking for the room…');
    try {
      const s = new Spectator(await joinRoom(this.code), 'screen', 'screen', '');
      this.seat = s;
      s.onBoard = (b) => { this.board = b; this.say(''); this.show(); };
      s.onStart = (start) => this.begin(start);
      s.onSnap = (snap) => this.play?.receive(snap);
      s.onIdle = () => this.idle();
      s.onEnd = (reason, refused) => {
        this.idle();
        this.say(refused ? reason : 'The room is gone. Waiting for it to come back…');
        if (!refused) setTimeout(() => void this.connect(), RETRY_MS);
      };
    } catch (error) {
      this.say((error as Error).message);
      setTimeout(() => void this.connect(), RETRY_MS);
    }
  }

  private say(text: string) { $('bigstatus').textContent = text; }

  private begin(start: Start) {
    this.replays.stop();
    const { game, looks } = this.on.setUp(start);
    this.looks = looks;
    this.play = new GuestPlay(game, -1, () => {});
    this.director = new Director();
    this.recorder = new Recorder();
    this.accumulator = this.over = this.newsUntil = 0;
    $('bignews').hidden = true;
    this.on.music(start.shared.map);
    this.show();
  }

  private idle() {
    this.replays.stop();
    this.play = null;
    this.on.music('menu');
    this.show();
  }

  frame(elapsed: number) {
    const { play, view } = this;
    if (!play) return this.on.idle(elapsed);
    this.accumulator += Math.min(elapsed, 0.25);
    try {
      while (this.accumulator >= DT) { this.accumulator -= DT; this.tick(play); }
    } catch (error) {
      // Nobody stands by to reload this page: join again, which starts from a clean copy of the game.
      console.error(error);
      this.seat?.close();
      this.idle();
      void this.connect();
      return;
    }
    if (this.replays.on) return this.replays.render(Math.min(elapsed, 0.1), null);
    const world = play.game.world as World & ExpressWorld, { cars, traffic, mayhem } = play.shown;
    view.render(play.before, { ...world, cars, ...(play.game.kind === 'express' ? { traffic, mayhem } : {}) } as World | ExpressWorld, this.accumulator / DT, Math.min(elapsed, 0.1), this.director.focus, 'chase');
  }

  private tick(play: GuestPlay) {
    play.tick(NO_INPUT);
    const world = play.game.world as World | ExpressWorld;
    if (this.replays.on) return;
    this.recorder.note(world, play.shown);
    for (const e of world.events as ExpressEvent[]) {
      this.on.hear(e);
      const m = momentOf(world, e), text = e.type === 'city' ? `${CITY_EVENTS[e.kind].name}${e.voted ? ' You wanted it.' : ''}` : m && m.score >= 38 ? m.title : '';
      if (text) this.news(text, world.tick);
    }
    if (this.director.tick(world)) this.show();
    if (world.tick > this.newsUntil) $('bignews').hidden = true;
    if (!world.over) this.over = 0;
    else if (++this.over === PAUSE) { this.replays.start(this.recorder, world, this.looks); this.show(); }
  }

  private news(text: string, tick: number) {
    $('bignews').textContent = text;
    $('bignews').hidden = false;
    this.newsUntil = tick + 240;
  }

  /** Replace what is in an element if it has changed. */
  private put(id: string, key: string, make: () => (Node | string)[]) {
    if (this.built[id] === key) return;
    this.built[id] = key;
    $(id).replaceChildren(...make());
  }

  private show() {
    const b = this.board;
    if (!b) return;
    const stage = !this.play ? 'room' : this.replays.on ? 'over' : 'live', { focus } = this.director;
    $('big').dataset.stage = stage;
    $('bigclock').textContent = stage === 'live' && b.clock >= 0 ? clock(b.clock) : '';
    $('bigtitle').textContent = stage === 'room' ? 'Bet on your colleagues and vote on what happens to them' : stage === 'over' ? 'Final result' : b.finale ? 'Final minute: double fees' : b.event >= 0 ? CITY_EVENTS[b.event].name : b.mode;
    const order = b.players.map((p, i) => ({ ...p, i })).sort((x, y) => (stage === 'room' ? 0 : y.money - x.money));
    this.put('bigboard', JSON.stringify([stage, focus, order]), () => order.map((p) => {
      const li = el('li', stage === 'live' && p.i === focus ? 'on' : ''), name = el('span', '', p.name);
      li.style.setProperty('--car', hex(p.color));
      if (stage !== 'room') name.append(el('small', '', [p.out ? 'Under arrest' : '', p.price && !p.out ? `Bounty ${formatMoney(p.price)}` : '', stage === 'live' && b.open ? `Bet pays ${p.odds.toFixed(1)}×` : '', p.bets ? `${p.bets} ${p.bets === 1 ? 'fan' : 'fans'}` : ''].filter(Boolean).join(' · ')));
      li.append(name, el('b', '', stage === 'room' ? '' : formatMoney(p.money)));
      return li;
    }));
    this.put('bigrich', JSON.stringify([b.viewers, b.rich]), () => [el('h3', '', b.viewers ? `Audience: ${b.viewers} watching` : 'Scan the code to join in'), ...(b.rich.length ? [(() => {
      const list = el('ol');
      list.append(...b.rich.map((v) => { const li = el('li'); li.append(el('span', '', v.name), el('b', '', formatMoney(v.money))); return li; }));
      return list;
    })()] : [])]);
    $('bigballot').hidden = !b.ballot || stage !== 'live';
    if (b.ballot) {
      const { options, counts, seconds } = b.ballot, all = Math.max(1, counts.reduce((x, y) => x + y, 0));
      this.put('bigballot', JSON.stringify(b.ballot), () => [el('p', '', `What comes next? Vote on your phone: ${seconds} s`), ...options.map((k, i) => {
        const bar = el('div', '', CITY_EVENTS[k].name.replace('!', ''));
        bar.style.setProperty('--share', `${(counts[i] / all) * 100}%`);
        bar.append(el('b', '', String(counts[i])));
        return bar;
      })]);
    }
    const m = this.play?.game.kind === 'express' ? this.play.game.world.mayhem : null;
    $('bigawards').hidden = stage !== 'over' || !m;
    if (stage === 'over' && m) this.put('bigawards', 'awards', () => awards(m).slice(0, 5).map((a) => {
      const li = el('li', '', a.title);
      li.style.setProperty('--car', hex(b.players[a.id]?.color ?? 0));
      li.append(el('b', '', `${b.players[a.id]?.name}, ${a.text}`));
      return li;
    }));
    else delete this.built.bigawards;
  }
}
