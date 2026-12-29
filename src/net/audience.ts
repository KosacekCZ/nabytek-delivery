import { priceOn } from '../sim/bounty.ts';
import { CITY_EVENTS, eventAt, FINALE, untilEvent, upcoming } from '../sim/cityEvents.ts';
import { CHECKPOINTS, TICK_RATE } from '../sim/config.ts';
import { formatTime } from '../sim/drift.ts';
import { earned, ranking, type ExpressWorld } from '../sim/express.ts';
import type { Mayhem } from '../sim/mayhem.ts';
import { standings } from '../sim/world.ts';
import type { Game } from './protocol.ts';

/** Rules for the people who watch on their phones: they bet play money on the players and vote on the city events of Mayhem. */
export const AUDIENCE = {
  purse: 5000,
  /** Nobody starts a game with less than this. */
  least: 1000,
  chips: [500, 1000, 5000],
  /** Share of the game after which no more bets are taken. */
  closes: 0.75,
  /** A vote opens and closes this many seconds before the event, on this many of them. */
  opens: 40, ends: 5, options: 3,
  /** The house keeps this share. Odds stay within the limits. */
  house: 0.08, low: 1.1, high: 15,
  /** In a shift that has no fixed length, bets are taken for this many seconds. */
  openEnded: 90,
};

export interface Bet { on: number; value: number; odds: number }
export interface Ballot { options: number[]; counts: number[]; seconds: number }
/** What everyone who watches gets to see, about once a second. */
export interface Board {
  t: 'board';
  stage: 'room' | 'live' | 'over';
  mode: string;
  map: string;
  players: { name: string; color: number; money: number; out: boolean; price: number; odds: number; bets: number;
    /** Place among the players from 0 on, and in the Drift mode what to show in place of money. */
    rank: number; label: string }[];
  /** Seconds left, or -1 if the game does not end by the clock. */
  clock: number;
  event: number;
  finale: boolean;
  /** Whether bets are taken. */
  open: boolean;
  ballot: Ballot | null;
  viewers: number;
  /** The best of the audience. */
  rich: { name: string; money: number }[];
}
/** What only one phone gets to see. `won` is what the bets of the last game brought in, before what was put in. */
export interface Purse { t: 'purse'; money: number; bets: Bet[]; vote: number; won: number | null }
export type FromPhone = { t: 'vote'; kind: number } | { t: 'bet'; on: number; value: number };

interface Viewer { name: string; money: number; bets: Bet[]; vote: number; won: number | null; here: boolean }

const MODES = { race: 'Race', drift: 'Drift', express: 'Express', mayhem: 'Mayhem' };

const rankOf = ({ kind, world }: Game) => (kind === 'race' ? standings(world) : ranking(world));
const moneyOf = ({ kind, world }: Game) => (kind === 'race' ? world.cars.map((c) => c.money) : world.couriers.map(earned));
const isDrift = (g: Game): g is Extract<Game, { kind: 'race' }> => g.kind === 'race' && g.world.settings.drift;
/** What the odds go by. Without money, a metre of road counts for as much as this many koruna. */
const METRE = 60;
function leads(g: Game) {
  if (!isDrift(g)) return moneyOf(g);
  const most = Math.max(...g.world.cars.map((c) => c.progress));
  return g.world.cars.map((c) => (c.progress - most) * METRE);
}
function labels(g: Game): string[] {
  if (!isDrift(g)) return g.world.drivers.map(() => '');
  const { cars } = g.world, most = Math.max(...cars.map((c) => c.progress));
  return cars.map((c) => (c.finished ? formatTime(c.finished) : c.progress === most ? 'Leads' : `−${Math.round(most - c.progress)} m`));
}

/** How much of the game is over, 0 to 1. */
export function progress(game: Game): number {
  const { kind, world } = game;
  if (world.over) return 1;
  if (isDrift(game)) return Math.min(1, Math.max(0, ...game.world.cars.map((c) => c.progress)) / (game.world.settings.laps * game.level.length));
  if (kind === 'race') return world.sales.length / (world.settings.laps * CHECKPOINTS);
  const { clock } = world.settings;
  return Math.min(1, clock ? 1 - world.clock / (clock * 60 * TICK_RATE) : (Math.max(0, world.raceTick) / (AUDIENCE.openEnded * TICK_RATE)) * AUDIENCE.closes);
}

/** What a bet on each player pays back for every koruna. Leads count for more as the end comes closer. */
export function odds(money: number[], done: number): number[] {
  const mean = money.reduce((a, b) => a + b, 0) / money.length, spread = Math.max(mean, 4000) * (0.2 + 1.1 * (1 - done)), most = Math.max(...money);
  const weight = money.map((m) => Math.exp((m - most) / spread)), all = weight.reduce((a, b) => a + b, 0), { house, low, high } = AUDIENCE;
  return weight.map((w) => Math.round(Math.max(low, Math.min(high, (1 - house) * all / w)) * 10) / 10);
}

/** The events to vote on: the one that would come anyway and others, but not the latest. */
export function choices(world: ExpressWorld & { mayhem: Mayhem }): number[] {
  const next = upcoming(world), { last } = world.mayhem.event, rest = CITY_EVENTS.map((_, n) => eventAt(world.settings.seed + world.clock, n)).filter((k) => k !== next && k !== last);
  return [next, ...rest].slice(0, AUDIENCE.options).sort((a, b) => a - b);
}

/** The audience of a room. It lives on the host's computer, for as long as the room does. */
export class Audience {
  private viewers = new Map<string, Viewer>();
  private options: number[] = [];
  private game?: Game;
  private mode = '';

  /** Someone has opened the page, or is back. `id` is their phone's secret. */
  join(id: string, name: string) {
    const known = this.viewers.get(id);
    if (known) Object.assign(known, { name, here: true });
    else this.viewers.set(id, { name, money: AUDIENCE.purse, bets: [], vote: -1, won: null, here: true });
  }
  leave(id: string) {
    const v = this.viewers.get(id);
    if (v) v.here = false;
  }

  /** A new game. Whoever is broke gets something to play with. */
  begin(game: Game, mode: keyof typeof MODES) {
    this.stop();
    this.game = game;
    this.mode = MODES[mode];
    for (const v of this.viewers.values()) Object.assign(v, { money: Math.max(v.money, AUDIENCE.least), won: null });
  }

  /** Back to the room. Bets on a game that was called off are paid back. */
  stop() {
    for (const v of this.viewers.values()) {
      v.money += v.bets.reduce((sum, b) => sum + b.value, 0);
      Object.assign(v, { bets: [], vote: -1 });
    }
    this.options = [];
    this.game = undefined;
  }

  private get open() { return !!this.game && this.game.world.drivers.length > 1 && progress(this.game) < AUDIENCE.closes; }
  private mayhem() {
    const g = this.game;
    return g?.kind === 'express' && g.world.mayhem && !g.world.over ? g.world as ExpressWorld & { mayhem: Mayhem } : null;
  }

  /** Call after every tick of the game. */
  tick() {
    const { game } = this, world = this.mayhem();
    if (!game) return;
    if (game.world.over) return this.settle(game);
    if (!world || world.raceTick <= 0) return;
    const left = untilEvent(world.clock), { opens, ends } = AUDIENCE;
    if (left >= 0 && left <= opens * TICK_RATE && left > ends * TICK_RATE) { if (!this.options.length) this.options = choices(world); }
    else if (this.options.length) this.close(world);
  }

  /** The event with the most votes comes. Without any, or with a draw, it is what would have come. */
  private close(world: ExpressWorld & { mayhem: Mayhem }) {
    const counts = this.counts(), most = Math.max(...counts), first = this.options.filter((_, i) => counts[i] === most);
    if (most > 0) world.mayhem.ballot = first.includes(upcoming(world)) ? upcoming(world) : first[0];
    this.options = [];
    for (const v of this.viewers.values()) v.vote = -1;
  }
  private counts() { return this.options.map((k) => [...this.viewers.values()].filter((v) => v.vote === k).length); }

  private settle(game: Game) {
    this.options = [];
    const winner = rankOf(game)[0];
    for (const v of this.viewers.values()) {
      if (!v.bets.length) continue;
      v.won = Math.round(v.bets.reduce((sum, b) => sum + (b.on === winner ? b.value * b.odds : 0), 0));
      v.money += v.won;
      v.bets = [];
    }
  }

  /** Something a phone has sent, which may be anything. */
  receive(id: string, m: FromPhone) {
    const v = this.viewers.get(id), { game } = this;
    if (!v || !game) return;
    if (m.t === 'vote' && this.options.includes(m.kind)) v.vote = m.kind;
    if (m.t !== 'bet' || !this.open || !Number.isSafeInteger(m.on) || !Number.isSafeInteger(m.value) || m.value <= 0 || m.value > v.money || !game.world.drivers[m.on]) return;
    const now = this.odds()[m.on], same = v.bets.find((b) => b.on === m.on && b.odds === now);
    v.money -= m.value;
    if (same) same.value += m.value;
    else v.bets.push({ on: m.on, value: m.value, odds: now });
  }
  private odds() { return odds(leads(this.game!), progress(this.game!)); }

  board(room: { players: { name: string; color: number }[]; map: string }): Board {
    const { game } = this, world = this.mayhem(), here = [...this.viewers.values()].filter((v) => v.here);
    const base = {
      t: 'board' as const, map: room.map, viewers: here.length,
      rich: [...this.viewers.values()].filter((v) => v.here || v.money !== AUDIENCE.purse).map((v) => ({ name: v.name, money: v.money + v.bets.reduce((s, b) => s + b.value, 0) })).sort((a, b) => b.money - a.money).slice(0, 5),
    };
    if (!game) return { ...base, stage: 'room', mode: '', players: room.players.map(({ name, color }) => ({ name, color, money: 0, out: false, price: 0, odds: 0, bets: 0, rank: 0, label: '' })), clock: -1, event: -1, finale: false, open: false, ballot: null };
    const money = moneyOf(game), order = rankOf(game), label = labels(game), pays = this.odds(), express = game.kind === 'express' ? game.world : null;
    return {
      ...base, stage: game.world.over ? 'over' : 'live', mode: this.mode, open: this.open,
      players: game.world.drivers.map(({ name, color }, i) => ({
        name, color, rank: order.indexOf(i), label: label[i], money: money[i], out: !!express?.mayhem?.players[i].arrested, price: world ? priceOn(world, i) : 0, odds: pays[i], bets: [...this.viewers.values()].filter((v) => v.bets.some((b) => b.on === i)).length,
      })),
      clock: express ? Math.ceil(express.clock / TICK_RATE) : -1, event: world ? world.mayhem.event.kind : -1, finale: !!world && world.clock <= FINALE,
      ballot: world && this.options.length ? { options: this.options, counts: this.counts(), seconds: Math.ceil(untilEvent(world.clock) / TICK_RATE) - AUDIENCE.ends } : null,
    };
  }

  purse(id: string): Purse | null {
    const v = this.viewers.get(id);
    return v ? { t: 'purse', money: v.money, bets: v.bets, vote: v.vote, won: v.won } : null;
  }
}
