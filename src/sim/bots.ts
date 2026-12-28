import { angleDiff, forwardSpeed, NO_INPUT, type CarInput } from './car.ts';
import { CARGO } from './cargo.ts';
import { golden } from './cityEvents.ts';
import { City, STREET, type P, type Spot } from './city.ts';
import { hash } from './delivery.ts';
import { BOUNTY, leader } from './bounty.ts';
import { driveCourier, earned, EXPRESS, headFor, within, type ExpressWorld } from './express.ts';
import { NITRO, touch } from './items.ts';
import { MAYHEM, type Mayhem, type Runner } from './mayhem.ts';
import { PUNCH } from './fists.ts';
import { isSecret } from './arsenal.ts';
import { RIDE, VEHICLES } from './vehicles.ts';

type World = ExpressWorld & { mayhem: Mayhem };

/** What the computer's players do in Mayhem. They decide afresh in every tick, so nothing has to be remembered. */
export function bot(world: World, id: number, city: City, people: P[]): CarInput {
  const mark = wager(world, id);
  return mark ? { ...act(world, id, city, people), mark } : act(world, id, city, people);
}

/** Whoever is well off puts money on the leader's head now and then. */
function wager(world: World, id: number) {
  if ((world.tick + id * 977) % 1800 || hash(world.settings.seed + id, world.tick, 106) > 0.35) return 0;
  const first = leader(world);
  return first >= 0 && first !== id && earned(world.couriers[id]) > BOUNTY.stake * 3 ? first + 1 : 0;
}

function act(world: World, id: number, city: City, people: P[]): CarInput {
  const p = world.mayhem.players[id];
  if (p.arrested) return jailed(world, id);
  if (p.with >= 0) return { ...NO_INPUT, enter: tap(world) };
  return p.out ? onFoot(world, id, city) : driving(world, id, city, people);
}

/** Keys act once for each press, so press every other tick. */
const tap = (world: World) => world.tick % 2 === 0;

function jailed(world: World, id: number): CarInput {
  const { players } = world.mayhem, p = players[id], slot = p.slots.findIndex((s) => s >= 0), now = world.tick + id * 41;
  // Rather a person than another computer.
  const person = world.drivers.findIndex((d, i) => d.kind === 'human' && !players[i].arrested);
  const due = slot >= 0 && now % 240 === 0 && hash(world.settings.seed + id, world.tick, 92) < 0.6;
  return { ...NO_INPUT, steer: person >= 0 && p.watch !== person && now % 30 === 0 ? 1 : 0, slot: due ? slot + 1 : 0 };
}

/** Something without an owner nearby that is worth stopping for: the golden sofa, or what others left behind. */
function loot(world: World, id: number, at: P, reach: number): P | undefined {
  const { players, goods, parked } = world.mayhem, near = (o: P, r = reach) => Math.hypot(o.x - at.x, o.z - at.z) < r;
  const prize = golden(world);
  // Two of the four go for it, not all.
  if (prize && prize.id < 0 && hash(world.settings.seed + id, prize.order.distance, 101) < 0.6 && near(prize.at, Math.max(reach, 420))) return prize.at;
  // They think it over every 20 seconds, so that they do not try forever.
  if (hash(world.settings.seed + id, Math.floor(world.tick / 1200), 102) > 0.45) return;
  const free = goods.find((g) => near(g));
  if (free) return free;
  const van = parked.find((v) => v.order && near(v.car));
  if (van) return van.car;
  const k = players.findIndex((o, i) => i !== id && o.out && o.ride >= 0 && world.couriers[i].order && near(world.cars[i]));
  return k >= 0 ? world.cars[k] : undefined;
}

const asSpot = (p: P, city: City): Spot => { const near = city.nearest(p.x, p.z); return { ...near, x: p.x, z: p.z, door: { x: p.x, z: p.z, heading: 0 } }; };

function driving(world: World, id: number, city: City, people: P[]): CarInput {
  const { mayhem } = world, p = mayhem.players[id], c = world.cars[id], { order } = world.couriers[id], slot = p.slots.findIndex((s) => s >= 0);
  const now = world.tick + id * 41, roll = hash(world.settings.seed + id, world.tick, 92), v = forwardSpeed(c), fx = Math.sin(c.heading), fz = Math.cos(c.heading);
  const pace = p.wanted ? 0.95 : mayhem.pace, prey = order ? undefined : loot(world, id, c, 45);
  // Left with one by someone who has gone: down to the street and out.
  if (p.ride === RIDE.heli) return c.air ? { ...NO_INPUT, boost: true, throttle: city.distance(c.x, c.z) > STREET.wall ? 1 : 0 } : { ...NO_INPUT, enter: tap(world) };
  // From an e-scooter it is delivered without getting off.
  if (order && p.ride === RIDE.scooter && within(c, city.spots[order.to]) && Math.abs(v) < 6) return { ...NO_INPUT, brake: v > 0.5 ? 1 : 0 };
  const there = order ? within(c, city.spots[order.to]) : !!prey && Math.hypot(prey.x - c.x, prey.z - c.z) < 9;
  if (there && Math.abs(v) < 6) return { ...NO_INPUT, brake: v > 0.5 ? 1 : 0, enter: Math.abs(v) < 2 && tap(world) };
  const input = prey ? headFor(c, asSpot(prey, city), city, world.settings.weather, pace) : driveCourier(world, city, pace, id);
  if (prey) {
    c.stuckTicks = Math.abs(v) < 1.5 ? c.stuckTicks + 1 : 0;
    input.reset = c.stuckTicks > 100;
  }
  if (p.wanted) input.boost = input.throttle > 0 && Math.abs(input.steer) < 0.3;
  // Mind the people.
  else if (v > 5 && people.some((o) => {
    const dx = o.x - c.x, dz = o.z - c.z, along = dx * fx + dz * fz;
    return along > 0 && along < 5 + v * v * 0.022 && Math.abs(dx * fz - dz * fx) < 2.2;
  })) Object.assign(input, { throttle: 0, brake: 1 });
  if (slot < 0 || now % 45) return input;
  const followed = world.cars.some((o, i) => {
    if (i === id || mayhem.players[i].arrested) return false;
    const dx = o.x - c.x, dz = o.z - c.z, along = dx * fx + dz * fz;
    return along < -7 && along > -45 && Math.abs(dx * fz - dz * fx) < 9;
  });
  const want = p.slots[slot] === NITRO ? v > 25 && Math.abs(c.steer) < 0.1 : v > 8 && (followed || roll < 0.05);
  return want ? { ...input, slot: slot + 1 } : input;
}

/** Walk towards a place: by the streets if it is far, straight on if not. */
function walkTo(world: World, id: number, to: P, city: City, run: boolean): CarInput {
  const p = world.mayhem.players[id], far = Math.hypot(to.x - p.x, to.z - p.z) > 28, aim = far ? City.along(city.route(p.x, p.z, asSpot(to, city)).points, 9) : to;
  let look = Math.atan2(aim.x - p.x, aim.z - p.z);
  // Something in the way: a few steps to one side.
  const spell = Math.floor(world.tick / 50);
  if (Math.hypot(p.vx, p.vz) < 1.5 || hash(id, spell, 103) < 0.12) look += (hash(id, spell, 104) < 0.5 ? 1 : -1) * 1.2;
  // Heavy things do not like sudden turns.
  if (p.hands) look = p.heading + Math.max(-0.05, Math.min(0.05, angleDiff(look, p.heading)));
  return { ...NO_INPUT, throttle: 1, look, boost: run && !p.hands };
}

function onFoot(world: World, id: number, city: City): CarInput {
  const { players, parked } = world.mayhem, p = players[id], me = world.couriers[id], car = world.cars[id], away = (o: P) => Math.hypot(o.x - p.x, o.z - p.z);
  if (p.down) return NO_INPUT;
  // Someone's face is right there.
  if (!p.hands && (world.tick + id * 17) % 50 === 0 && players.some((o, k) => k !== id && o.out && !o.down && away(o) < PUNCH.reach - 0.3)) return { ...NO_INPUT, punch: true, look: p.heading };
  const use = (): CarInput => ({ ...NO_INPUT, use: tap(world) }), enter = (): CarInput => ({ ...NO_INPUT, enter: tap(world) });
  if (p.hands) {
    const { door } = city.spots[p.hands.to];
    if (away(door) < 70 || p.ride < 0 && !vehicle(world, p, id)) return walkTo(world, id, door, city, false);
  } else {
    if (p.ride >= 0 && me.order && Math.hypot(city.spots[me.order.to].x - car.x, city.spots[me.order.to].z - car.z) < EXPRESS.zone + 1) return touch(car, p.x, p.z, CARGO.van) ? use() : walkTo(world, id, car, city, true);
    const prey = me.order ? undefined : loot(world, id, p, 25);
    if (prey) {
      const lies = !('heading' in prey);
      if (lies ? away(prey) < CARGO.ground - 0.2 : touch(prey as never, p.x, p.z, CARGO.van)) return use();
      if (away(prey) < 60 || p.ride < 0) return walkTo(world, id, prey, city, true);
    }
  }
  // They would rather not fly.
  const mine = p.ride >= 0 && p.ride !== RIDE.heli ? car : vehicle(world, p, id) ?? parked.find((v) => !isSecret(v.ride))?.car;
  if (!mine) return NO_INPUT;
  return touch(mine, p.x, p.z, MAYHEM.foot.enter - 0.3) && Math.hypot(mine.vx, mine.vz) < VEHICLES.board ? enter() : walkTo(world, id, mine, city, true);
}

/** The closest thing to drive away with. */
function vehicle(world: World, p: Runner, id: number) {
  const cars = [
    ...world.mayhem.parked.filter((v) => !isSecret(v.ride)).map((v) => ({ c: v.car, more: v.ride < 10 ? 0 : 25 })), ...world.traffic.map((c) => ({ c, more: Math.hypot(c.vx, c.vz) * 3 })),
    ...world.cars.flatMap((c, k) => (k !== id && world.mayhem.players[k].out && world.mayhem.players[k].ride >= 0 ? [{ c, more: 10 }] : [])),
  ];
  let best = 400, found: { x: number; z: number; heading: number; vx: number; vz: number } | undefined;
  for (const { c, more } of cars) {
    const d = Math.hypot(c.x - p.x, c.z - p.z) + more;
    if (d < best) { best = d; found = c; }
  }
  return found;
}
