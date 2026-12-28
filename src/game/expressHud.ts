import { angleDiff, forwardSpeed } from '../sim/car.ts';
import { CATALOG } from '../sim/catalog.ts';
import type { City } from '../sim/city.ts';
import { TICK_RATE } from '../sim/config.ts';
import { CRASH, ITEMS, ROADWORKS, SUV } from '../sim/items.ts';
import { MAYHEM, watched, whereabouts } from '../sim/mayhem.ts';
import { destination, earned, offersFor, ranking, RATINGS, type ExpressWorld, type Stunt } from '../sim/express.ts';
import { TARGET_COLOR, TIER_COLORS } from '../render/expressView.ts';
import { $, el, formatMoney, hex, MAP_SCALE, ordinal, pop, text } from './hud.ts';
import type { Shift } from './records.ts';

const STUNTS: Record<Stunt, string> = { close: 'Close call', drift: 'Drift', air: 'Big air', smash: 'Smash' };
/** Titles by earnings. */
const TITLES: [from: number, title: string][] = [
  [40000, 'Legend of Nábytek'], [28000, 'Express king'], [18000, 'Master mover'], [10000, 'Trusted courier'], [4000, 'Apprentice courier'], [0, 'Lost with a wardrobe'],
];
const clockText = (ticks: number) => {
  const s = Math.max(0, Math.ceil(ticks / TICK_RATE));
  return s >= 100 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : String(s);
};

/** On-screen display and results of the Express mode. */
export class ExpressHud {
  private map = $<HTMLCanvasElement>('map');
  private city!: City;
  private streets!: Path2D;
  private river?: Path2D;
  private riverWidth = 0;
  private toMap!: (x: number, z: number) => [number, number];
  private money = 0;
  private messageEnds = 0;
  private built = '';
  private standings = '';
  private me = 0;
  /** Where the arrow points, as a heading in the city. Unset until a shift's first frame. */
  private aim?: number;
  private calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

  /** `icons` holds one picture per CATALOG entry; `faces` one per customer, set for each shift. */
  constructor(private icons: string[]) {}
  private customers: { name: string; face: string }[] = [];

  /** `me` is this player's place in the world's lists. */
  begin(world: ExpressWorld, me: number, city: City, customers: { name: string; face: string }[]) {
    this.me = me;
    this.city = city;
    this.customers = customers;
    this.money = this.messageEnds = 0;
    this.built = this.standings = '';
    this.aim = undefined;
    $('heat').hidden = true;
    $('crew').replaceChildren();
    $('message').hidden = $('wrong').hidden = true;
    $('tips').replaceChildren();
    text('boostnote', 'Boost');
    const size = 208, pad = 12, all = city.streets.flatMap((s) => s.points), xs = all.map((p) => p.x), zs = all.map((p) => p.z);
    const x0 = Math.min(...xs), z0 = Math.min(...zs), k = (size - pad * 2) / (Math.max(...xs) - x0), h = (Math.max(...zs) - z0) * k + pad * 2;
    this.toMap = (x, z) => [pad + (x - x0) * k, pad + (z - z0) * k];
    this.map.width = size * MAP_SCALE;
    this.map.height = Math.ceil(h) * MAP_SCALE;
    this.map.getContext('2d')!.scale(MAP_SCALE, MAP_SCALE);
    this.streets = new Path2D();
    const trace = (path: Path2D, points: { x: number; z: number }[]) => points.forEach((p, i) => path[i ? 'lineTo' : 'moveTo'](...this.toMap(p.x, p.z)));
    for (const { points } of city.streets) trace(this.streets, points);
    for (const o of city.rounds) {
      const [x, y] = this.toMap(o.x, o.z), r = Math.max(4.2, o.r * k);
      this.streets.moveTo(x + r, y);
      this.streets.arc(x, y, r, 0, 7);
    }
    const { river } = city.layout;
    this.river = river && new Path2D();
    if (river) trace(this.river!, river.points);
    this.riverWidth = river ? river.half * 2 * k : 0;
    this.update(world);
  }

  /** Call after each tick, to show what happened in it. */
  react(world: ExpressWorld) {
    for (const e of world.events) {
      if (e.car !== this.me) {
        if (e.type === 'arrest') this.feed(`${world.drivers[e.car].name} got arrested`, '');
        else if (e.type === 'deliver') this.feed(`${world.drivers[e.car].name} delivered`, `+${formatMoney(e.delivery.fee)}`);
        continue;
      }
      if (e.type === 'sabotage') {
        const { name } = ITEMS[e.item] ?? ITEMS[e.item >= SUV ? CRASH : ROADWORKS];
        this.feed(e.ruin ? `${world.drivers[e.victim].name} lost an order` : `${world.drivers[e.victim].name}: ${name}`, `+${formatMoney(e.value)}`);
      } else if (e.type === 'tip') this.feed(`${STUNTS[e.stunt]} +${formatMoney(e.value)}`, e.combo > 1 ? `×${e.combo}` : '');
      else if (e.type === 'knock') this.feed('Damaged the furniture', `−${Math.round(e.loss * 100)}%`, 'bad');
      else if (e.type === 'strike') {
        if (e.count < MAYHEM.strikes) this.feed(`Pedestrian ${e.count} of ${MAYHEM.strikes}`, 'Careful', 'bad');
        else this.message(world, 'The police are after you', 'Get away from them. Stop near one and you are arrested.', 'police');
      } else if (e.type === 'escape') this.message(world, 'You lost the police', 'Your record is clean again.', 'won');
      else if (e.type === 'arrest') this.message(world, 'You are under arrest', 'No more deliveries for you. Now ruin everyone else’s.', 'police');
      else if (e.type === 'ruined') this.message(world, 'The furniture is ruined', `${this.name(e.who)} does not want it any more.`, '');
      else if (e.type === 'cancel') this.message(world, `${this.name(e.who)} cancelled the order`, 'You took too long. Find another customer.', '');
      else if (e.type === 'load') {
        this.message(world, `${this.name(e.order.who)}: ${e.order.load.map((k) => CATALOG[k].name).join(', ')}`, `${formatMoney(e.order.fee)} delivery fee, ${e.order.distance} m${e.seconds ? `. +${e.seconds} s` : ''}`, '');
      } else if (e.type === 'deliver') {
        this.message(world, `+${formatMoney(e.delivery.fee)}`, `${RATINGS[e.delivery.rating].name}${e.seconds ? ` +${e.seconds} s on the clock` : ''}`, 'won');
      }
    }
    if (world.tick >= this.messageEnds) $('message').hidden = true;
  }

  private name = (who: number) => this.customers[who].name;

  private message(world: ExpressWorld, headline: string, detail: string, kind: string) {
    text('headline', headline);
    text('detail', detail);
    const box = $('message');
    box.className = kind;
    box.hidden = false;
    pop(box);
    this.messageEnds = world.tick + 2.6 * TICK_RATE;
  }

  private feed(label: string, extra: string, kind = '') {
    const li = el('li', kind, label);
    if (extra) li.append(el('b', '', extra));
    li.onanimationend = (e) => { if (e.animationName === 'fade') li.remove(); };
    $('tips').prepend(li);
    while ($('tips').children.length > 4) $('tips').lastChild!.remove();
  }

  update(world: ExpressWorld) {
    const eye = watched(world, this.me), self = world.mayhem?.players[this.me], car = world.cars[eye], mine = world.couriers[this.me], { order } = mine, actual = earned(mine), left = actual - this.money;
    this.money = this.calm || Math.abs(left) < 12 ? actual : this.money + left * 0.12;
    text('cash', formatMoney(Math.round(this.money)));
    text('count2', `${mine.deliveries.length} delivered`);
    if (world.drivers.length > 1) this.drawCrew(world);
    text('clock', clockText(world.clock));
    $('shift').classList.toggle('low', world.clock < 10 * TICK_RATE);

    const key = order ? `${order.who},${order.load},${order.to}` : 'none';
    if (key !== this.built) {
      this.built = key;
      $('job').classList.toggle('empty', !order);
      $('face').replaceChildren();
      $('goods').replaceChildren();
      if (order) {
        const face = document.createElement('img');
        face.src = this.customers[order.who].face;
        face.alt = '';
        $('face').append(face);
        $('goods').append(...order.load.map((k) => this.icon(k)));
      }
    }
    if (order) {
      const spot = this.city.spots[order.to];
      text('who', `Deliver to ${this.name(order.who)}`);
      text('far', `${Math.round(this.city.route(car.x, car.z, spot).length)} m`);
      text('fee', formatMoney(Math.round((order.fee * order.condition) / 10) * 10));
      const share = order.left / order.limit, rating = RATINGS.findIndex((r) => share >= r.left);
      $('patience').style.width = `${share * 100}%`;
      $('patience').className = ['good', 'fair', 'poor'][rating] ?? 'poor';
      text('condition', order.condition < 1 ? `Condition ${Math.round(order.condition * 100)}%` : `${Math.ceil(order.left / TICK_RATE)} s before ${this.name(order.who)} cancels`);
    } else if (self?.arrested) {
      text('who', `Watching ${world.drivers[eye].name}`);
      text('far', '');
      text('fee', '');
      text('condition', 'Left and right switch player. 1 2 3 drop a trap in front of them.');
    } else {
      text('who', 'Stop in a coloured ring to load an order');
      text('far', '');
      text('fee', '');
      text('condition', 'Orange is near, blue is further, purple is far and pays most');
    }

    if (self) this.showHeat(world);
    if (self?.out && !order) { text('who', 'On foot'); text('condition', 'Enter gets you back into your van, where the arrow points'); }
    text('speed', String(Math.round(Math.abs(forwardSpeed({ ...car, ...whereabouts(world, eye) })) * 4.4)));
    $('fill').style.width = `${car.boost * 100}%`;
    $('boost').classList.toggle('hot', car.boosting);
    this.drawMap(world);
  }

  /** Pedestrians hit so far, and how the chase is going. */
  private showHeat({ mayhem }: ExpressWorld) {
    const p = mayhem!.players[this.me], { strikes, police } = MAYHEM, hot = !!p.wanted && !p.arrested, box = $('heat');
    box.hidden = p.arrested ? true : !p.strikes;
    box.classList.toggle('hot', hot);
    text('strikes', hot ? 'Wanted by the police' : `Pedestrians hit: ${p.strikes} of ${strikes}`);
    text('heatnote', !hot ? `At ${strikes} the police come` : p.caught ? 'They have got you. Move!' : p.hidden ? `Stay away ${Math.ceil((police.escape - p.hidden) / TICK_RATE)} s more` : 'Get out of their reach');
    (box.querySelector('#grip i') as HTMLElement).style.width = `${100 * (p.caught ? p.caught / police.hold : p.hidden / police.escape)}%`;
  }

  /** Turn the arrow straight at the drop-off, or at an order to load. `look` is the camera's heading, so up is ahead. */
  point(world: ExpressWorld, look: number, dt: number) {
    const self = world.mayhem?.players[this.me], car = whereabouts(world, this.me), spot = self?.out ? world.cars[this.me] : destination(world, this.city, this.me), wanted = Math.atan2(spot.x - car.x, spot.z - car.z);
    this.aim = this.aim === undefined ? wanted : this.aim + angleDiff(wanted, this.aim) * (1 - Math.exp(-9 * dt));
    $('arrow').style.rotate = `${(look - this.aim).toFixed(3)}rad`;
    $('arrow').classList.toggle('loaded', !self?.out && !!world.couriers[this.me].order);
    $('arrow').style.visibility = self?.arrested ? 'hidden' : '';
  }

  private drawCrew(world: ExpressWorld) {
    const order = ranking(world), out = (i: number) => !!world.mayhem?.players[i].arrested, key = order.map((i) => `${i}:${earned(world.couriers[i])}${out(i)}`).join();
    if (key === this.standings) return;
    this.standings = key;
    $('crew').replaceChildren(...order.map((i) => {
      const li = el('li', `${i === this.me ? 'me' : ''}${out(i) ? ' out' : ''}`.trim());
      li.style.setProperty('--car', hex(world.drivers[i].color));
      li.append(el('span', '', world.drivers[i].name), el('b', '', formatMoney(earned(world.couriers[i]))));
      return li;
    }));
  }

  private icon(kind: number) {
    const img = document.createElement('img');
    img.src = this.icons[kind];
    img.alt = img.title = CATALOG[kind].name;
    return img;
  }

  private drawMap(world: ExpressWorld) {
    const g = this.map.getContext('2d')!, { city } = this, eye = watched(world, this.me), self = world.mayhem?.players[this.me], car = whereabouts(world, eye), { order } = world.couriers[this.me];
    const line = (points: { x: number; z: number }[]) => {
      g.beginPath();
      for (const p of points) g.lineTo(...this.toMap(p.x, p.z));
    };
    const dot = (x: number, z: number, r: number, color: number) => {
      g.beginPath();
      g.arc(...this.toMap(x, z), r, 0, 7);
      g.fillStyle = hex(color);
      g.fill();
      g.lineWidth = 1.5;
      g.strokeStyle = '#fff';
      g.stroke();
    };
    g.clearRect(0, 0, 400, 400);
    g.lineCap = g.lineJoin = 'round';
    if (this.river) { g.strokeStyle = 'rgba(88,166,214,.9)'; g.lineWidth = this.riverWidth; g.stroke(this.river); }
    for (const { kind, quad } of city.open) {
      line(quad);
      g.fillStyle = kind === 'park' ? 'rgba(96,170,80,.85)' : kind === 'yard' ? 'rgba(140,140,146,.85)' : 'rgba(214,204,186,.85)';
      g.fill();
    }
    g.strokeStyle = 'rgba(12,17,29,.75)'; g.lineWidth = 8; g.stroke(this.streets);
    g.strokeStyle = '#fff'; g.lineWidth = 3.5; g.stroke(this.streets);
    if (order) {
      const spot = city.spots[order.to];
      line(city.route(car.x, car.z, spot).points);
      g.strokeStyle = hex(TARGET_COLOR); g.lineWidth = 4.5; g.stroke();
      dot(spot.x, spot.z, 7, TARGET_COLOR);
    } else if (!self?.arrested) for (const o of offersFor(world, this.me)) dot(city.spots[o.spot].x, city.spots[o.spot].z, 4.5, TIER_COLORS[o.tier]);

    // In Mayhem nobody knows where the others are.
    if (!world.mayhem) world.cars.forEach((p, i) => { if (i !== eye) dot(p.x, p.z, 6, world.drivers[i].color); });
    if (world.mayhem) {
      if (world.mayhem.players[eye].out) dot(world.cars[eye].x, world.cars[eye].z, 5, world.drivers[eye].color);
      const blink = this.calm || world.tick % 30 < 15 ? 0x2a6cff : 0xe0322a;
      for (const { target, car: c } of world.mayhem.police) if (target >= 0) dot(c.x, c.z, 4.5, blink);
    }
    const [x, y] = this.toMap(car.x, car.z);
    g.save();
    g.translate(x, y);
    g.rotate(Math.atan2(Math.cos(car.heading), Math.sin(car.heading)));
    g.beginPath();
    for (const [px, py] of [[9, 0], [-6, 6], [-3, 0], [-6, -6]]) g.lineTo(px, py);
    g.closePath();
    g.fillStyle = hex(world.drivers[eye].color);
    g.fill();
    g.lineWidth = 2;
    g.strokeStyle = '#0c111d';
    g.stroke();
    g.restore();
  }

  /** `top` is the best shifts on this device, or everyone in this one if friends played, with `rank` the place of this player or -1. */
  results(world: ExpressWorld, top: Shift[], rank: number) {
    const mine = world.couriers[this.me], total = earned(mine), { deliveries } = mine, together = world.drivers.length > 1, express = deliveries.filter((d) => d.rating === 0).length;
    $('verdict').textContent = together ? rank === 0 ? 'You win!' : `You came ${ordinal(rank)}` : TITLES.find(([from]) => total >= from)![1];
    $('earned').textContent = `${formatMoney(total)} earned, ${deliveries.length} delivered, ${express} of them express`;
    $('best').textContent = [rank === 0 && !together ? 'Best shift here so far.' : '', world.mayhem?.players[this.me].arrested ? 'The police got you.' : '', mine.tips ? `${formatMoney(mine.tips)} came from tips.` : '', mine.sabotage ? `${formatMoney(mine.sabotage)} came from sabotage.` : ''].filter(Boolean).join(' ');
    $('table').replaceChildren(...top.map((s, i) => {
      const li = el('li', i === rank ? 'me' : '');
      li.style.setProperty('--car', hex(s.color));
      li.append(el('span', '', String(i + 1)), el('span', 'who', s.name), el('b', '', formatMoney(s.money)));
      return li;
    }));
    const block = el('div'), list = el('ol');
    block.append(el('h3', '', together ? 'Your deliveries' : 'Deliveries'), list);
    list.append(...deliveries.map((d) => {
      const li = el('li'), goods = el('div', 'goods');
      li.style.setProperty('--car', d.rating === 0 ? '#ffc928' : '#d0d5dd');
      goods.append(...d.load.map((k) => this.icon(k)));
      li.append(el('span', '', this.name(d.who)), goods, el('b', '', formatMoney(d.fee)));
      return li;
    }));
    $('sales').replaceChildren(...(deliveries.length ? [block] : [el('p', '', 'Nothing delivered this time. Stop inside a ring to load, then follow the green arrow.')]));
  }
}
