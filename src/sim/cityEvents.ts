import { hideSecret, secretAt } from './arsenal.ts';
import { layGolden } from './cargo.ts';
import type { City, P } from './city.ts';
import { TICK_RATE } from './config.ts';
import { hash } from './delivery.ts';
import type { ExpressWorld, Order } from './express.ts';
import { whereabouts, type Mayhem } from './mayhem.ts';
import type { Weather } from './weather.ts';

/** What happens to the whole city every two minutes. `seconds` is how long it lasts. */
export const CITY_EVENTS = [
  { id: 'strike', name: 'Strike!', text: 'Trams and traffic stand still. Help yourself to a vehicle.', seconds: 45 },
  { id: 'blackout', name: 'Blackout!', text: 'No street lamps, no map, no arrow.', seconds: 40 },
  { id: 'storm', name: 'Snowstorm!', text: 'Slippery roads and poor sight.', seconds: 45 },
  { id: 'golden', name: 'Golden sofa!', text: 'It pays five times the fee. Whoever has it is on everyone\'s map.', seconds: 115 },
] as const;
export const [STRIKE, BLACKOUT, STORM, GOLDEN] = CITY_EVENTS.map((_, i) => i);
/** Ticks left on the clock when they come. */
const EVERY = 120 * TICK_RATE, FIRST = 480 * TICK_RATE;
/** Everyone is wanted and fees double from here on. */
export const FINALE = 60 * TICK_RATE;

/** `kind` is a place in CITY_EVENTS, or -1. `calm` is the weather outside of a storm, `last` the latest that came. */
export interface CityEvent { kind: number; until: number; calm: Weather; last: number }
export type CityNews = { car: number } & ({ type: 'city'; kind: number; voted: boolean } | { type: 'finale' });

type World = ExpressWorld & { mayhem: Mayhem };

export const isOn = (m: Mayhem | null, kind: number) => m?.event.kind === kind;

/** Which event comes `n`th: all four in a different order each time. */
export const eventAt = (seed: number, n: number) => CITY_EVENTS.map((_, i) => i).sort((a, b) => hash(seed, a, 100) - hash(seed, b, 100))[n % CITY_EVENTS.length];

/** The event that comes next if the audience has no say, never the same twice in a row. */
export function upcoming({ clock, settings: { seed }, mayhem }: World) {
  const n = Math.max(0, Math.ceil((FIRST - clock) / EVERY)), kind = eventAt(seed, n);
  return kind === mayhem.event.last ? eventAt(seed, n + 1) : kind;
}

/** Ticks until the next event, or -1 if there are no more. */
export const untilEvent = (clock: number) => (clock > FIRST ? clock - FIRST : clock < EVERY ? -1 : clock % EVERY);

/** Start and end events by the clock. A guest only hears of them. */
export function stepCity(world: World, city: City) {
  const { mayhem, clock } = world, { event } = mayhem;
  if (mayhem.live) {
    if (event.kind >= 0 && (world.tick >= event.until || event.kind === GOLDEN && !golden(world))) event.kind = -1;
    if (clock <= FIRST && clock >= EVERY && clock % EVERY === 0) {
      const voted = mayhem.ballot >= 0, kind = voted ? mayhem.ballot : upcoming(world), length = CITY_EVENTS[kind].seconds * TICK_RATE;
      Object.assign(event, { kind, until: world.tick + length, last: kind });
      mayhem.ballot = -1;
      world.events.push({ type: 'city', car: -1, kind, voted });
      if (kind === GOLDEN) layGolden(world, city, farthest(world, city), length);
    }
    if (clock === secretAt(world.settings.seed)) hideSecret(world, city);
    if (clock === FINALE) world.events.push({ type: 'finale', car: -1 });
  }
  mayhem.finale = clock <= FINALE;
  world.settings.weather = isOn(mayhem, STORM) ? 'snow' : event.calm;
}

/** The street whose middle is about as far from every player, so that nobody has it on their doorstep. */
function farthest(world: World, city: City) {
  const at = world.mayhem.players.map((_, id) => whereabouts(world, id));
  let best = Infinity, street = 0;
  city.streets.forEach((s, i) => {
    if (city.tram?.streets.has(i) || city.part(i, 1) - city.part(i, 0) < 30) return;
    const p = city.at(i, s.length / 2, 0), d = at.map((o) => Math.hypot(o.x - p.x, o.z - p.z)), unfair = Math.max(...d) - Math.min(...d) + Math.max(0, 120 - Math.min(...d)) * 4;
    if (unfair < best) { best = unfair; street = i; }
  });
  return street;
}

/** Where the golden sofa is and who has it, or -1. Undefined if there is none. */
export function golden(world: Pick<ExpressWorld, 'cars' | 'couriers'> & { mayhem: Mayhem }): { at: P; id: number; order: Order } | undefined {
  const { players, goods, parked } = world.mayhem;
  for (const g of goods) if (g.order.golden) return { at: g, id: -1, order: g.order };
  for (const v of parked) if (v.order?.golden) return { at: v.car, id: -1, order: v.order };
  for (let id = 0; id < players.length; id++) {
    const { hands } = players[id], { order } = world.couriers[id];
    if (hands?.golden) return { at: players[id], id, order: hands };
    if (order?.golden) return { at: world.cars[id], id, order };
  }
}
