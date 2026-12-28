import { angleDiff, forwardSpeed } from '../sim/car.ts';
import { CATALOG } from '../sim/catalog.ts';
import type { City } from '../sim/city.ts';
import { TICK_RATE } from '../sim/config.ts';
import { ARSENAL } from '../sim/arsenal.ts';
import { BOMB, CRASH, ITEMS, ROADWORKS, SUV } from '../sim/items.ts';
import { handling, isOwn, jobOf, worth } from '../sim/cargo.ts';
import { BLACKOUT, CITY_EVENTS, golden, isOn } from '../sim/cityEvents.ts';
import { awards, GOALS } from '../sim/goals.ts';
import { KNOCKED, MAYHEM, watched, whereabouts, WRECKED, type Mayhem } from '../sim/mayhem.ts';
import { boarding, hullOf, inTram, RIDE } from '../sim/vehicles.ts';
import { priceOn } from '../sim/bounty.ts';
import { destination, earned, offersFor, ranking, RATINGS, type ExpressEvent, type ExpressWorld, type Stunt } from '../sim/express.ts';
import { TARGET_COLOR, TIER_COLORS } from '../render/expressView.ts';
import { $, el, formatMoney, hex, MAP_SCALE, ordinal, pop, text } from './hud.ts';
import type { Shift } from './records.ts';

const STUNTS: Record<Stunt, string> = { close: 'Close call', drift: 'Drift', air: 'Big air', smash: 'Smash' };
/** Titles by earnings. */
const TITLES: [from: number, title: string][] = [
  [40000, 'Legend of Nábytek'], [28000, 'Express king'], [18000, 'Master mover'], [10000, 'Trusted courier'], [4000, 'Apprentice courier'], [0, 'Lost with a wardrobe'],
];
const HANDS = { load: 'Load it into the vehicle', put: 'Put it down', take: 'Pick up the furniture', steal: 'Steal the furniture', fetch: 'Pick up the order' };
const GOLD = 0xffc928;
const NAMES: Record<number, string> = { [RIDE.dozer]: 'bulldozer', [RIDE.scooter]: 'e-scooter', [RIDE.tank]: 'tank', [RIDE.heli]: 'helicopter' };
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
    $('heat').hidden = $('news').hidden = $('prompt').hidden = true;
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
      if (e.type === 'city') { this.message(world, CITY_EVENTS[e.kind].name, `${e.voted ? 'The audience wanted it. ' : ''}${CITY_EVENTS[e.kind].text}`, 'city'); continue; }
      if (e.type === 'stake' || e.type === 'claim') { this.price(world, e); continue; }
      if (e.type === 'finale') { this.message(world, 'Final minute!', 'Double fees, and the police are after everyone.', 'police'); continue; }
      if (e.car !== this.me) {
        if (e.type === 'found') this.message(world, `${world.drivers[e.car].name} has found a ${NAMES[e.ride]}`, 'It was hidden in the city all along. Take cover.', 'police');
        else if (e.type === 'wrecked') this.feed(`${world.drivers[e.car].name}’s vehicle blew up`, '');
        else if (e.type === 'overboard') this.feed(`${world.drivers[e.car].name} went into the river`, '');
        else if (e.type === 'release') this.feed(`${world.drivers[e.car].name} is out again`, '');
        else if (e.type === 'steal' && e.victim === this.me) this.message(world, 'Your furniture was stolen', `${world.drivers[e.car].name} is carrying it away.`, 'police');
        else if (e.type === 'hijack' && e.victim === this.me) this.message(world, 'Your vehicle was stolen', `${world.drivers[e.car].name} drove off with it. Take another one.`, 'police');
        else if (e.type === 'along' && e.driver === this.me) this.feed(`${world.drivers[e.car].name} got in beside you`, '');
        if (e.type === 'arrest') this.feed(`${world.drivers[e.car].name} got arrested`, '');
        else if (e.type === 'deliver') this.feed(`${world.drivers[e.car].name} delivered`, `+${formatMoney(e.delivery.fee)}`);
        continue;
      }
      if (e.type === 'sabotage') {
        const who = world.drivers[e.victim].name, what = e.item === WRECKED ? 'vehicle destroyed' : e.item === KNOCKED ? 'knocked it out of their hands' : e.item === BOMB && world.mayhem?.players[this.me].ride === RIDE.tank ? 'Tank shell' : (ITEMS[e.item] ?? ITEMS[e.item >= SUV ? CRASH : ROADWORKS]).name;
        this.feed(e.ruin ? `${who} lost an order` : `${who}: ${what}`, `+${formatMoney(e.value)}`);
      } else if (e.type === 'tip') this.feed(`${STUNTS[e.stunt]} +${formatMoney(e.value)}`, e.combo > 1 ? `×${e.combo}` : '');
      else if (e.type === 'knock') this.feed('Damaged the furniture', `−${Math.round(e.loss * 100)}%`, 'bad');
      else if (e.type === 'strike') {
        if (e.count < MAYHEM.strikes) this.feed(`Pedestrian ${e.count} of ${MAYHEM.strikes}`, 'Careful', 'bad');
        else this.message(world, 'The police are after you', 'Get away from them. Stop near one and you are arrested.', 'police');
      } else if (e.type === 'escape') this.message(world, 'You lost the police', 'Your record is clean again.', 'won');
      else if (e.type === 'arrest') this.message(world, 'You are under arrest', 'Get someone with a trap and you are free again.', 'police');
      else if (e.type === 'found') this.message(world, `You have found a ${NAMES[e.ride]}!`, e.ride === RIDE.tank ? 'E fires. The police already know.' : 'Space goes up, Shift down. The police already know.', 'won');
      else if (e.type === 'release') this.message(world, 'You are out', 'Discharged from hospital, without a vehicle. Find one.', 'won');
      else if (e.type === 'goal') this.message(world, `+${formatMoney(e.pay)}`, `${this.objective(world, e.goal)}: done. Here is another.`, 'won');
      else if (e.type === 'wrecked') this.message(world, 'Your vehicle blew up', 'Walk up to any other one and press Enter.', 'police');
      else if (e.type === 'overboard') this.message(world, 'Into the river!', 'The vehicle is gone. Swim ashore and find another.', 'police');
      else if (e.type === 'hijack') this.feed(e.victim >= 0 ? `Stole ${world.drivers[e.victim].name}’s vehicle` : 'Hijacked', '');
      else if (e.type === 'along') this.feed(`${world.drivers[e.driver].name} is driving`, '');
      else if (e.type === 'wheel') this.message(world, 'You are at the wheel', 'The driver has left it to you.', '');
      else if (e.type === 'steal') this.message(world, 'Stolen goods', 'Carry them to the door for part of the fee.', 'won');
      else if (e.type === 'grab') this.message(world, `${this.name(e.order.who)}: ${e.order.load.map((k) => CATALOG[k].name).join(', ')}`, 'Take corners gently, or it falls.', '');
      else if (e.type === 'drop') this.feed('Dropped it', '', 'bad');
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

  /** Nobody is told who put the money there. */
  private price(world: ExpressWorld, e: Extract<ExpressEvent, { type: 'stake' | 'claim' }>) {
    const { name } = world.drivers[e.on], pays = formatMoney(e.value);
    if (e.type === 'stake') {
      if (e.on === this.me) this.message(world, 'Someone put a price on your head', `${formatMoney(priceOn(world as ExpressWorld & { mayhem: Mayhem }, this.me))} for whoever destroys your vehicle.`, 'police');
      else this.feed(e.car === this.me ? `Bounty on ${name}` : `Someone put a bounty on ${name}`, e.car === this.me ? `−${pays}` : `+${pays}`);
    } else if (e.car === e.on) this.feed(e.on === this.me ? 'You survived your bounty' : `${name} survived the bounty`, `+${pays}`);
    else if (e.car === this.me) this.message(world, `+${pays}`, `Bounty on ${name} collected`, 'won');
    else this.feed(`${world.drivers[e.car].name} collected the bounty on ${e.on === this.me ? 'you' : name}`, `+${pays}`);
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
    const eye = watched(world, this.me), self = world.mayhem?.players[this.me], car = world.cars[eye], mine = world.couriers[this.me], order = jobOf(world, this.me), actual = earned(mine), left = actual - this.money;
    this.money = this.calm || Math.abs(left) < 12 ? actual : this.money + left * 0.12;
    text('cash', formatMoney(Math.round(this.money)));
    text('count2', `${mine.deliveries.length} delivered`);
    if (world.drivers.length > 1) this.drawCrew(world);
    text('clock', clockText(world.clock));
    $('shift').classList.toggle('low', world.clock < 10 * TICK_RATE);

    const at = whereabouts(world, eye), key = order ? `${order.who},${order.load},${order.to}` : 'none';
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
      text('far', `${Math.round(this.city.route(at.x, at.z, spot).length)} m`);
      text('fee', formatMoney(worth(world, order, this.me)));
      const share = order.left / order.limit, rating = RATINGS.findIndex((r) => share >= r.left);
      $('patience').style.width = `${share * 100}%`;
      $('patience').className = ['good', 'fair', 'poor'][rating] ?? 'poor';
      text('condition', self && !isOwn(order, this.me) ? `Stolen, ${Math.ceil(order.left / TICK_RATE)} s left` : self && this.near(at, spot) ? self.hands ? 'Carry it to the door' : 'Get out: Enter brings the furniture along' : order.condition < 1 ? `Condition ${Math.round(order.condition * 100)}%` : `${Math.ceil(order.left / TICK_RATE)} s before ${this.name(order.who)} cancels`);
    } else if (self?.arrested) {
      text('who', `Watching ${world.drivers[eye].name}`);
      text('far', '');
      text('fee', '');
      text('condition', '1 2 3 drop a trap in front of them. One hit sets you free. Left and right switch player.');
    } else {
      text('who', 'Stop in a coloured ring to load an order');
      text('far', '');
      text('fee', '');
      text('condition', 'Orange is near, blue is further, purple is far and pays most');
    }

    if (self) {
      this.showHeat(world);
      this.showMayhem(world as ExpressWorld & { mayhem: Mayhem });
      if (self.with >= 0) { if (!order) text('who', `Riding with ${world.drivers[self.with].name}`); text('condition', 'You can use your items. Enter gets you out.'); }
      else if (!order && !self.arrested && (self.out || self.ride < 0)) {
        text('who', self.wet ? 'In the river' : 'On foot');
        text('condition', self.ride < 0 ? 'You have no vehicle. Take any car, bulldozer or tram' : 'The arrow points to your vehicle');
      }
    }
    text('speed', String(Math.round(Math.abs(forwardSpeed({ ...car, ...whereabouts(world, eye) })) * 4.4)));
    $('fill').style.width = `${car.boost * 100}%`;
    $('boost').classList.toggle('hot', car.boosting);
    this.drawMap(world);
  }

  private near = (a: { x: number; z: number }, spot: { x: number; z: number }) => Math.hypot(a.x - spot.x, a.z - spot.z) < 14;

  /** The keys that do something right here, and what. */
  private keys(world: ExpressWorld & { mayhem: Mayhem }, hands: ReturnType<typeof handling>, seat: ReturnType<typeof boarding>) {
    const { players } = world.mayhem, p = players[this.me], keys: [string, string][] = [], name = seat && NAMES[seat.ride];
    if (hands) keys.push(['E', HANDS[hands.does]]);
    if (seat) keys.push(['Enter', seat.beside >= 0 ? `Ride with ${world.drivers[seat.beside].name}` : seat.ride >= RIDE.tram ? 'Drive the tram' : seat.ride === p.ride ? 'Get in' : name ? `Take the ${name}` : 'Steal this vehicle']);
    const loaded = (ticks: number) => world.tick - p.fired >= ticks;
    if (this.drives(p, RIDE.tank)) keys.push(['E', loaded(ARSENAL.tank.reload) ? 'Fire' : 'Reloading']);
    // On a touch screen those two are on the buttons.
    if (this.drives(p, RIDE.heli)) keys.push(...(document.body.classList.contains('touch') ? [] : [['Space', 'Up'], ['Shift', 'Down']] as [string, string][]), ['E', loaded(ARSENAL.heli.reload) ? 'Drop a bottle' : 'Reloading']);
    if (p.out && !p.down && !p.hands && players.some((o, i) => i !== this.me && o.out && !o.down && Math.hypot(o.x - p.x, o.z - p.z) < 3)) keys.push(['F', 'Punch']);
    return keys;
  }
  private drives = (p: Mayhem['players'][number], ride: number) => p.ride === ride && !p.out && !p.arrested;

  /** What the keys do right here, the state of the vehicle, the event in town and the secret objective. */
  private showMayhem(world: ExpressWorld & { mayhem: Mayhem }) {
    const { mayhem } = world, p = mayhem.players[this.me], { event } = mayhem, hands = handling(world, this.me, this.city), seat = boarding(world, this.me, this.city);
    const keys = this.keys(world, hands, seat);
    document.querySelector<HTMLElement>('[data-pad=punch]')!.style.display = p.out ? '' : 'none';
    const said = keys.join();
    if (said !== this.prompt) {
      this.prompt = said;
      $('prompt').hidden = !keys.length;
      // The same buttons do something else in a helicopter.
      const flies = this.drives(p, RIDE.heli);
      document.querySelector('[data-pad=drift]')!.textContent = flies ? 'Up' : 'Drift';
      document.querySelector('[data-pad=boost]')!.textContent = flies ? 'Down' : 'Boost';
      $('prompt').replaceChildren(...keys.map(([key, what]) => { const s = el('span', '', what); s.prepend(el('kbd', '', key)); return s; }));
    }
    const driver = p.with >= 0 ? mayhem.players[p.with] : p, share = driver.ride < 0 || inTram(driver) || p.arrested ? -1 : Math.max(0, driver.hull / hullOf(driver.ride));
    $('hull').hidden = share < 0;
    $('hull').className = share < 0.25 ? 'poor' : share < 0.5 ? 'fair' : '';
    ($('hull').firstElementChild as HTMLElement).style.width = `${share * 100}%`;

    const prize = golden(world), left = Math.max(0, Math.ceil((event.until - world.tick) / TICK_RATE));
    $('news').hidden = event.kind < 0 && !mayhem.finale;
    $('news').classList.toggle('gold', !!prize);
    text('news', event.kind < 0 ? 'Final minute: double fees' : prize ? `Golden sofa: ${prize.id < 0 ? 'nobody has it' : prize.id === this.me ? 'you have it' : world.drivers[prize.id].name}` : `${CITY_EVENTS[event.kind].name.replace('!', '')}: ${left} s`);

    const { need, pay } = GOALS[p.goal];
    text('objective', this.objective(world, p.goal, p.prey));
    text('progress', `${need > 1 ? `${p.done} of ${need}, ` : ''}pays ${formatMoney(pay)}${p.won.length ? `. ${p.won.length} done` : ''}`);
  }
  /** Who an objective was about is forgotten once it is done. */
  private objective = (world: ExpressWorld, goal: number, prey = -1) => GOALS[goal].text.replace('{prey}', world.drivers[prey]?.name ?? 'someone');
  private prompt = '';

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
    const self = world.mayhem?.players[this.me], car = whereabouts(world, this.me), order = jobOf(world, this.me);
    // To the door with full hands, back to the vehicle without.
    const spot = order ? self?.hands ? this.city.spots[order.to].door : this.city.spots[order.to] : self?.out && self.ride >= 0 ? world.cars[this.me] : destination(world, this.city, this.me), wanted = Math.atan2(spot.x - car.x, spot.z - car.z);
    this.aim = this.aim === undefined ? wanted : this.aim + angleDiff(wanted, this.aim) * (1 - Math.exp(-9 * dt));
    $('arrow').style.rotate = `${(look - this.aim).toFixed(3)}rad`;
    $('arrow').classList.toggle('loaded', !!order);
    $('arrow').style.visibility = self?.arrested || isOn(world.mayhem, BLACKOUT) ? 'hidden' : '';
  }

  private drawCrew(world: ExpressWorld) {
    const order = ranking(world), out = (i: number) => !!world.mayhem?.players[i].arrested;
    const price = (i: number) => (world.mayhem ? priceOn(world as ExpressWorld & { mayhem: Mayhem }, i) : 0), key = order.map((i) => `${i}:${earned(world.couriers[i])}${out(i)}${price(i)}`).join();
    if (key === this.standings) return;
    this.standings = key;
    $('crew').replaceChildren(...order.map((i) => {
      const li = el('li', `${i === this.me ? 'me' : ''}${out(i) ? ' out' : ''}`.trim());
      li.style.setProperty('--car', hex(world.drivers[i].color));
      li.append(el('span', '', world.drivers[i].name), el('b', '', formatMoney(earned(world.couriers[i]))));
      if (price(i)) {
        const tag = el('i', 'price', `+${Math.round(price(i) / 1000)}k`);
        tag.title = `Bounty ${formatMoney(price(i))}`;
        li.insertBefore(tag, li.lastChild);
      }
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
    const g = this.map.getContext('2d')!, { city } = this, eye = watched(world, this.me), self = world.mayhem?.players[this.me], car = whereabouts(world, eye), order = jobOf(world, this.me);
    $('map').classList.toggle('dark', isOn(world.mayhem, BLACKOUT));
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

    world.cars.forEach((_, i) => { const p = whereabouts(world, i); if (i !== eye && !world.mayhem?.players[i].arrested) dot(p.x, p.z, 6, world.drivers[i].color); });
    if (world.mayhem) {
      const prize = golden(world as ExpressWorld & { mayhem: Mayhem });
      if (prize && prize.id !== eye) dot(prize.at.x, prize.at.z, this.calm || world.tick % 40 < 20 ? 8 : 6, GOLD);
      if (world.mayhem.players[eye].out && world.mayhem.players[eye].ride >= 0) dot(world.cars[eye].x, world.cars[eye].z, 5, world.drivers[eye].color);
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

  /** Everyone's secret objective, and the awards. */
  private honours(world: ExpressWorld) {
    const m = world.mayhem, box = $('honours');
    box.replaceChildren();
    if (!m) return;
    const line = (id: number, head: string, detail: string, extra: string) => {
      const li = el('li', id === this.me ? 'me' : ''), what = el('span', '', head);
      li.style.setProperty('--car', hex(world.drivers[id].color));
      what.append(el('small', '', detail));
      li.append(what, el('b', '', extra));
      return li;
    };
    const block = (title: string, items: HTMLElement[]) => {
      const div = el('div'), list = el('ol');
      list.append(...items);
      div.append(el('h3', '', title), list);
      return div;
    };
    const won = awards(m);
    box.append(block('Secret objectives', m.players.map((p, id) => line(id, `${world.drivers[id].name}: ${p.won.length} done`, p.won.map((g) => this.objective(world, g)).join('. ') || 'None this time', p.won.length ? `+${formatMoney(p.won.reduce((sum, g) => sum + GOALS[g].pay, 0))}` : ''))));
    if (won.length) box.append(block('Awards', won.map((a) => line(a.id, a.title, a.text, world.drivers[a.id].name))));
  }

  /** `top` is the best shifts on this device, or everyone in this one if friends played, with `rank` the place of this player or -1. */
  results(world: ExpressWorld, top: Shift[], rank: number) {
    const mine = world.couriers[this.me], total = earned(mine), { deliveries } = mine, together = world.drivers.length > 1, express = deliveries.filter((d) => d.rating === 0).length;
    $('verdict').textContent = together ? rank === 0 ? 'You win!' : `You came ${ordinal(rank)}` : TITLES.find(([from]) => total >= from)![1];
    $('earned').textContent = `${formatMoney(total)} earned, ${deliveries.length} delivered, ${express} of them express`;
    $('best').textContent = [rank === 0 && !together ? 'Best shift here so far.' : '', mine.tips ? `${formatMoney(mine.tips)} came from tips.` : '', mine.sabotage ? `${formatMoney(mine.sabotage)} came from sabotage.` : '', mine.bounty ? `Bounties ${mine.bounty > 0 ? 'brought' : 'cost'} ${formatMoney(Math.abs(mine.bounty))}.` : ''].filter(Boolean).join(' ');
    this.honours(world);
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
