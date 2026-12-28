import type { ExpressWorld } from './express.ts';
import { hash } from './delivery.ts';
import type { Mayhem } from './mayhem.ts';

/** A side objective. `{prey}` in the text is one of the others. */
interface Objective { text: string; need: number; pay: number; prey?: boolean; /** Only in a city with trams and a river. */ river?: boolean }
/** What a player's `goal` indexes. Whoever completes one gets another. Append only, as the network sends places in this list. */
export const GOALS: Objective[] = [
  { text: 'Get {prey} with your traps twice', need: 2, pay: 8000, prey: true },
  { text: 'Destroy a vehicle with {prey} at the wheel, or their van', need: 1, pay: 10_000, prey: true },
  { text: 'Ruin an order of {prey}', need: 1, pay: 10_000, prey: true },
  { text: 'Deliver furniture stolen from someone else', need: 1, pay: 8000 },
  { text: 'Deliver 3 orders without a scratch', need: 3, pay: 8000 },
  { text: 'Hijack 4 vehicles', need: 4, pay: 5000 },
  { text: 'Shake off the police', need: 1, pay: 6000 },
  { text: 'Knock down 8 pedestrians', need: 8, pay: 6000 },
  { text: 'Punch {prey}', need: 1, pay: 6000, prey: true },
  { text: 'Punch 5 people, whoever they are', need: 5, pay: 4000 },
  { text: 'Deliver 2 orders by e-scooter', need: 2, pay: 6000 },
  { text: 'Ride along with someone for 15 seconds', need: 15, pay: 5000 },
  { text: 'Deliver 4 orders', need: 4, pay: 5000 },
  { text: 'Steal furniture from {prey}', need: 1, pay: 6000, prey: true },
  { text: 'Take the vehicle of {prey}', need: 1, pay: 6000, prey: true },
  { text: 'Drive a tram for 20 seconds', need: 20, pay: 5000, river: true },
  { text: 'End up in the river', need: 1, pay: 4000, river: true },
  { text: 'Get anyone with your traps 4 times', need: 4, pay: 7000 },
  { text: 'Carry furniture on foot for 25 seconds', need: 25, pay: 4000 },
  { text: 'Smash 12 boxes, cones and benches', need: 12, pay: 4000 },
  { text: 'Destroy 2 vehicles', need: 2, pay: 10_000 },
  { text: 'Knock furniture out of someone\'s hands', need: 1, pay: 6000 },
];
export const GOAL = {
  trap: 0, wreck: 1, ruin: 2, steal: 3, perfect: 4, hijack: 5, escape: 6, pedestrians: 7, punch: 8, brawl: 9, scooter: 10, along: 11, deliver: 12, rob: 13, take: 14, tram: 15, swim: 16, traps: 17, carry: 18, smash: 19,
  wrecks: 20, disarm: 21,
};

/** What is counted for the awards at the end. A player's `tally` holds these in order. */
export const TALLY = { traps: 0, stolen: 1, wrecks: 2, pedestrians: 3, hunted: 4, drops: 5, hijacks: 6, delivered: 7, arrests: 8 };
export const AWARDS: { title: string; of: number; text(n: number): string }[] = [
  { title: 'Biggest saboteur', of: TALLY.traps, text: (n) => `${n} ${n === 1 ? 'victim' : 'victims'}` },
  { title: 'Demolition expert', of: TALLY.wrecks, text: (n) => `${n} ${n === 1 ? 'vehicle' : 'vehicles'} destroyed` },
  { title: 'Master thief', of: TALLY.stolen, text: (n) => `${n} stolen ${n === 1 ? 'order' : 'orders'} delivered` },
  { title: 'Most wanted', of: TALLY.hunted, text: (n) => `${n} s on the run` },
  { title: 'Joyrider', of: TALLY.hijacks, text: (n) => `${n} ${n === 1 ? 'vehicle' : 'vehicles'} hijacked` },
  { title: 'Butterfingers', of: TALLY.drops, text: (n) => `dropped it ${n === 1 ? 'once' : `${n} times`}` },
  { title: 'Menace to pedestrians', of: TALLY.pedestrians, text: (n) => `${n} knocked down` },
  { title: 'Regular customer', of: TALLY.arrests, text: (n) => `arrested ${n === 1 ? 'once' : `${n} times`}` },
];

/** The awards that someone has earned, and by whom. Nobody gets one for a draw. */
export function awards(m: Mayhem) {
  return AWARDS.flatMap(({ title, of, text }) => {
    const n = m.players.map((p) => p.tally[of]), most = Math.max(...n);
    return most > 0 && n.filter((v) => v === most).length === 1 ? [{ title, id: n.indexOf(most), text: text(most) }] : [];
  });
}

/** The ones that the computer's players come by without trying. */
const EASY = [GOAL.traps, GOAL.deliver, GOAL.hijack, GOAL.pedestrians, GOAL.perfect, GOAL.escape, GOAL.smash, GOAL.wrecks];

/** An objective for player `id`, other than those that they have `won` and those that the others start with. */
export function nextGoal(players: number, seed: number, id: number, won: number[], river: boolean, easy = false) {
  const n = won.length, open = GOALS.map((_, i) => i).filter((i) => !won.includes(i) && (river || !GOALS[i].river) && (players > 1 || !GOALS[i].prey) && (!easy || EASY.includes(i)));
  // Everyone goes through the same shuffled list, from a place of their own.
  const order = open.sort((a, b) => hash(seed, a, 98) - hash(seed, b, 98)), goal = n ? order[Math.floor(hash(seed + id, n, 97) * order.length)] : order[id % order.length];
  // After the last one it starts over.
  return { goal: goal ?? won[0], prey: players > 1 ? (id + 1 + Math.floor(hash(seed + n * 7, id, 99) * (players - 1))) % players : -1, done: 0 };
}

/** Count something towards the objective of player `id`, if that is what it asks for. It pays at once, and the next one follows. */
export function advance(world: Pick<ExpressWorld, 'events' | 'couriers' | 'settings' | 'trams' | 'over' | 'drivers'> & { mayhem: Mayhem }, id: number, goal: number, victim = -1) {
  const { players, live } = world.mayhem, p = players[id], { need, prey, pay } = GOALS[p.goal];
  if (!live || world.over || p.goal !== goal || prey && p.prey !== victim || ++p.done < need) return;
  world.couriers[id].bonus += pay;
  p.won.push(goal);
  world.events.push({ type: 'goal', car: id, goal, pay });
  Object.assign(p, nextGoal(players.length, world.settings.seed, id, p.won, world.trams.length > 0, world.drivers[id].kind === 'ai'));
}
