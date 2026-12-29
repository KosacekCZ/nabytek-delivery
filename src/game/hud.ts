import { forwardSpeed } from '../sim/car.ts';
import { CATALOG } from '../sim/catalog.ts';
import { CAR_SPECS, CHECKPOINTS, PICKUP, TICK_RATE } from '../sim/config.ts';
import { loadValue, salePrice } from '../sim/delivery.ts';
import type { Track } from '../sim/track.ts';
import { driftResults, showDrift } from './driftHud.ts';
import { roadOrder, standings, type World } from '../sim/world.ts';

export const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
export const hex = (c: number) => `#${c.toString(16).padStart(6, '0')}`;
/** Canvas pixels per unit of the minimap, to keep it sharp on dense screens. */
export const MAP_SCALE = 2;
const SUFFIX = ['st', 'nd', 'rd', 'th'];
/** 0 becomes 1st. */
export const ordinal = (place: number) => `${place + 1}${SUFFIX[place]}`;
const MESSAGE_TICKS = 3.2 * TICK_RATE, NOTE_TICKS = 2 * TICK_RATE;

const crowns = new Intl.NumberFormat('cs-CZ', { maximumFractionDigits: 0 });
export const formatMoney = (value: number) => `${crowns.format(value)}\u00a0Kč`;
/** Checkpoints are called "Dovážka" on screen, with Czech plurals. */
export const deliveries = (n: number) => `${n} ${n === 1 ? 'dovážka' : n >= 2 && n <= 4 ? 'dovážky' : 'dovážek'}`;
const pieces = (n: number) => (n === 1 ? '1 piece' : `${n} pieces`);

/** Set text only when it differs: update() runs every frame and layout is not free. */
export function text(id: string, value: string) {
  const el = $(id);
  if (el.textContent !== value) el.textContent = value;
}

export function el(tag: string, className = '', content = '') {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = content;
  return node;
}

/** Replay an element's entrance animation. */
export function pop(node: HTMLElement) {
  node.classList.remove('pop');
  void node.offsetWidth;
  node.classList.add('pop');
}

export class Hud {
  private map = $<HTMLCanvasElement>('map');
  private path!: Path2D;
  private toMap!: (x: number, z: number) => [number, number];
  private stops: [number, number][] = [];
  private wrongTicks = 0;
  private calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

  /** What the screen last showed. A different World object means a new race. */
  private world?: World;
  private sales = 0;
  private passed = 0;
  private load: number[] = [];
  private money = 0;
  private messageEnds = 0;
  private noteEnds = 0;
  private boostNoteEnds = 0;
  private built = new Map<string, string>();

  /** `icons` holds one picture URL per CATALOG entry. */
  constructor(private icons: string[]) {}

  setTrack(track: Track) {
    const size = 168, pad = 14;
    const xs = track.samples.map((p) => p.x), zs = track.samples.map((p) => p.z);
    const x0 = Math.min(...xs), z0 = Math.min(...zs), w = Math.max(...xs) - x0, h = Math.max(...zs) - z0;
    const k = (size - pad * 2) / Math.max(w, h);
    // Centre a tall, narrow map in its square.
    const left = (size - w * k) / 2;
    this.toMap = (x, z) => [left + (x - x0) * k, pad + (z - z0) * k];
    this.map.width = size * MAP_SCALE;
    this.map.height = Math.ceil(h * k + pad * 2) * MAP_SCALE;
    this.map.getContext('2d')!.scale(MAP_SCALE, MAP_SCALE);
    this.path = new Path2D();
    track.samples.forEach((p) => this.path.lineTo(...this.toMap(p.x, p.z)));
    this.path.closePath();
    for (const o of track.rounds) {
      const [x, y] = this.toMap(o.x, o.z);
      this.path.moveTo(x + 4, y);
      this.path.arc(x, y, 4, 0, 7);
    }
    this.stops = Array.from({ length: CHECKPOINTS }, (_, i) => {
      const p = track.pose(((i + 1) * track.length) / CHECKPOINTS);
      return this.toMap(p.x, p.z);
    });
  }

  update(world: World, me: number, track: Track) {
    if (world !== this.world) this.begin(world, me);
    const car = world.cars[me], order = standings(world), place = order.indexOf(me);
    text('place', String(place + 1));
    text('suffix', SUFFIX[place]);
    if (world.settings.drift) showDrift(world, me, track, this.once.bind(this));
    else {
      this.countMoney(car.money);
      this.once('board', order.map((i) => `${i}:${world.cars[i].money}`).join(), () => this.drawBoard(world, order, me));
      this.updateTarget(world, me, track);
      this.updateLoad(world, me);
      this.updateMessages(world, me);
    }

    text('speed', String(Math.round(Math.abs(forwardSpeed(car)) * 4.4)));
    $('fill').style.width = `${car.boost * 100}%`;
    $('boost').classList.toggle('hot', car.boosting);

    const p = track.samples[car.index];
    const against = car.vx * p.tx + car.vz * p.tz < -4 && forwardSpeed(car) > 4;
    this.wrongTicks = against ? this.wrongTicks + 1 : 0;
    $('wrong').hidden = this.wrongTicks < 40;
    this.drawMap(world, me);
  }

  /** Forget the last race. */
  private begin(world: World, me: number) {
    this.world = world;
    this.sales = world.sales.length;
    this.passed = world.cars[me].passed;
    this.load = [...world.cars[me].load];
    this.money = world.cars[me].money;
    this.messageEnds = this.noteEnds = this.boostNoteEnds = this.wrongTicks = 0;
    this.built.clear();
    $('message').hidden = true;
    text('boostnote', 'Boost');
  }

  /** Rebuild a part of the page only when what it shows has changed. */
  private once(part: string, key: string, build: () => void) {
    if (this.built.get(part) === key) return;
    this.built.set(part, key);
    build();
  }

  private countMoney(actual: number) {
    const left = actual - this.money;
    this.money = this.calm || Math.abs(left) < 60 ? actual : this.money + left * 0.12;
    text('money', formatMoney(Math.round(this.money)));
  }

  private drawBoard(world: World, order: number[], me: number) {
    $('board').replaceChildren(...order.map((id) => {
      const li = el('li', id === me ? 'me' : '');
      li.style.setProperty('--car', hex(world.drivers[id].color));
      li.append(el('span', '', world.drivers[id].name), el('b', '', formatMoney(world.cars[id].money)));
      return li;
    }));
  }

  /** The checkpoint this player reaches next, and whether it can still be won. */
  private updateTarget(world: World, me: number, track: Track) {
    const { laps } = world.settings, total = CHECKPOINTS * laps, car = world.cars[me], next = car.passed;
    this.once('pips', `${world.sales.length}/${next}`, () => {
      $('pips').replaceChildren(...Array.from({ length: total }, (_, i) => {
        const pip = el('i', i === next ? 'next' : ''), sale = world.sales[i];
        if (sale) pip.style.background = hex(world.drivers[sale.car].color);
        return pip;
      }));
    });
    if (next >= total || world.over) {
      text('goal', 'Last Dovážka sold');
      text('distance', '');
      text('rival', '');
      return;
    }
    text('goal', `Dovážka ${(next % CHECKPOINTS) + 1}${laps > 1 ? `, lap ${Math.floor(next / CHECKPOINTS) + 1} of ${laps}` : ''}`);
    text('distance', `${Math.max(0, Math.ceil(((next + 1) * track.length) / CHECKPOINTS - car.progress))} m`);

    const claimed = world.sales[next], road = roadOrder(world), first = road[0] === me;
    const gap = Math.round(Math.abs(world.cars[first ? road[1] : road[0]].progress - car.progress));
    text('rival', claimed ? `${world.drivers[claimed.car].name} already sold here`
      : world.raceTick <= 0 ? 'First one there sells their load'
      : first ? `You are ${gap} m ahead on the road` : `${world.drivers[road[0]].name} is ${gap} m ahead of you`);
    $('target').classList.toggle('lost', !!claimed);
  }

  private updateLoad(world: World, me: number) {
    const { load } = world.cars[me], { capacity } = CAR_SPECS[world.drivers[me].model];
    this.once('load', `${capacity}:${load}`, () => {
      // A pickup always goes to the end of the list, also when it replaces something cheaper.
      const added = load.length > 0 && (load.length > this.load.length || load.some((k, i) => k !== this.load[i]));
      this.load = [...load];
      text('value', formatMoney(loadValue(load)));
      $('slots').replaceChildren(...Array.from({ length: capacity }, (_, i) => {
        const slot = el('li', i < load.length ? 'full' : '');
        if (i < load.length) slot.append(this.icon(load[i]));
        if (added && i === load.length - 1) slot.classList.add('pop');
        return slot;
      }));
      if (!added) return;
      const kind = load.at(-1)!;
      text('note', `${CATALOG[kind].name}, ${formatMoney(salePrice(kind))}`);
      this.noteEnds = world.tick + NOTE_TICKS;
    });
    if (world.tick >= this.noteEnds) text('note', load.length === 0 ? 'Drive over furniture to load it' : load.length === capacity ? 'Full, only pricier pieces swap in' : '');
  }

  private updateMessages(world: World, me: number) {
    const car = world.cars[me];
    if (world.sales.length > this.sales) {
      this.sales = world.sales.length;
      const { car: seller, load, value } = world.sales[this.sales - 1], mine = seller === me;
      const stop = `Dovážka ${((this.sales - 1) % CHECKPOINTS) + 1}`;
      if (mine) {
        text('headline', load.length ? `+${formatMoney(value)}` : 'Nothing to sell');
        text('detail', load.length ? `First to ${stop}, ${pieces(load.length)} sold` : `First to ${stop}, but with no furniture on board`);
      } else {
        text('headline', `${world.drivers[seller].name} got there first`);
        text('detail', `${load.length ? `${pieces(load.length)} sold for ${formatMoney(value)}` : 'Nothing on board to sell'}${car.load.length && !world.over ? '. You keep your load.' : ''}`);
      }
      const box = $('message');
      box.className = mine && load.length ? 'won' : '';
      box.hidden = false;
      pop(box);
      this.messageEnds = world.tick + MESSAGE_TICKS;
    }
    if (world.tick >= this.messageEnds) $('message').hidden = true;

    if (car.passed > this.passed) {
      this.passed = car.passed;
      if (world.sales[car.passed - 1].car !== me) this.boostNoteEnds = world.tick + NOTE_TICKS;
    }
    text('boostnote', world.tick < this.boostNoteEnds ? `Boost +${PICKUP.lateBoost * 100}%` : 'Boost');
  }

  private icon(kind: number) {
    const img = document.createElement('img');
    img.src = this.icons[kind];
    img.alt = img.title = CATALOG[kind].name;
    return img;
  }

  private drawMap(world: World, me: number) {
    const g = this.map.getContext('2d')!, next = world.cars[me].passed;
    g.clearRect(0, 0, 400, 400);
    g.lineJoin = 'round';
    g.strokeStyle = 'rgba(12,17,29,.75)'; g.lineWidth = 8; g.stroke(this.path);
    g.strokeStyle = '#fff'; g.lineWidth = 3.5; g.stroke(this.path);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    this.stops.forEach(([x, y], i) => {
      const target = i === next % CHECKPOINTS && !world.over, r = target ? 9 : 6;
      g.fillStyle = target ? '#ffc928' : '#0c111d';
      g.fillRect(x - r, y - r, r * 2, r * 2);
      g.fillStyle = target ? '#0c111d' : '#fff';
      g.font = `700 ${target ? 14 : 10}px Inter, sans-serif`;
      g.fillText(String(i + 1), x, y + 1);
    });
    const order = world.cars.map((_, i) => i).filter((i) => i !== me).concat(me);
    for (const i of order) {
      const c = world.cars[i];
      g.beginPath();
      g.arc(...this.toMap(c.x, c.z), i === me ? 6 : 4.5, 0, 7);
      g.fillStyle = hex(world.drivers[i].color);
      g.fill();
      g.lineWidth = i === me ? 2.5 : 1.5;
      g.strokeStyle = i === me ? '#fff' : '#0c111d';
      g.stroke();
    }
  }

  countdown(world: { raceTick: number }, sound: { tone(f: number, l: number, v?: number): void }) {
    const t = world.raceTick;
    if (t < 0 && t % TICK_RATE === 0) {
      $('count').textContent = String(-t / TICK_RATE);
      sound.tone(440, 0.25);
    } else if (t === 0) {
      $('count').textContent = 'Go!';
      sound.tone(880, 0.6, 0.4);
    } else if (t === 70) $('count').textContent = '';
    else return;
    pop($('count'));
  }

  /** Big centre text. Clear it by passing an empty string. */
  announce(message: string) {
    $('count').textContent = message;
    pop($('count'));
  }

  /** `best` is the player's highest earnings on this map and lap count, or fastest time in the Drift mode; `record` says it was set just now. */
  results(world: World, me: number, best: number | null, record: boolean) {
    if (world.settings.drift) return this.once('results', `${best}/${record}/${world.cars.map((c) => c.finished)}`, () => driftResults(world, me, best, record));
    this.once('results', `${world.sales.length}/${best}/${record}`, () => this.drawResults(world, me, best, record));
  }

  private drawResults(world: World, me: number, best: number | null, record: boolean) {
    const order = standings(world), place = order.indexOf(me), mine = world.cars[me];
    $('verdict').textContent = place === 0 ? 'You win!' : `You finished ${ordinal(place)}`;
    $('earned').textContent = `${formatMoney(mine.money)} earned, ${pieces(mine.sold)} sold`;
    $('best').textContent = [
      record && best ? 'Your new record on this map.' : best ? `Your record on this map is ${formatMoney(best)}.` : '',
      mine.load.length ? `${formatMoney(loadValue(mine.load))} of furniture was still on board.` : '',
    ].filter(Boolean).join(' ');

    $('table').replaceChildren(...order.map((id, i) => {
      const li = el('li', id === me ? 'me' : ''), { money, sold, wins } = world.cars[id];
      li.style.setProperty('--car', hex(world.drivers[id].color));
      const who = el('span', 'who', world.drivers[id].name);
      who.append(el('small', '', `${deliveries(wins)}, ${pieces(sold)}`));
      li.append(el('span', '', String(i + 1)), who, el('b', '', formatMoney(money)));
      return li;
    }));

    const { laps } = world.settings;
    $('sales').replaceChildren(...Array.from({ length: laps }, (_, lap) => {
      const block = el('div'), list = el('ol');
      block.append(el('h3', '', laps > 1 ? `Dovážky, lap ${lap + 1}` : 'Dovážky'), list);
      list.append(...world.sales.slice(lap * CHECKPOINTS, (lap + 1) * CHECKPOINTS).map((sale, i) => {
        const li = el('li', sale.car === me ? 'me' : ''), goods = el('div', 'goods');
        li.style.setProperty('--car', hex(world.drivers[sale.car].color));
        goods.append(...sale.load.map((k) => this.icon(k)));
        if (!sale.load.length) goods.textContent = 'Empty';
        li.append(el('span', '', `${i + 1}. ${sale.car === me ? 'You' : world.drivers[sale.car].name}`), goods, el('b', '', formatMoney(sale.value)));
        return li;
      }));
      return block;
    }));
  }
}
