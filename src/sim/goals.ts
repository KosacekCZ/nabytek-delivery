import type { ExpressWorld } from './express.ts';
import { hash } from './delivery.ts';
import type { Mayhem } from './mayhem.ts';

/** What a player's `goal` indexes: the secret objective of a game of Mayhem. `{prey}` is one of the others. */
export const GOALS = [
  { text: 'Get {prey} with your traps twice', need: 2, prey: true },
  { text: 'Destroy a vehicle with {prey} at the wheel, or their van', need: 1, prey: true },
  { text: 'Ruin an order of {prey}', need: 1, prey: true },
  { text: 'Deliver furniture stolen from someone else', need: 1, prey: false },
  { text: 'Deliver 3 orders without a scratch', need: 3, prey: false },
  { text: 'Hijack 4 vehicles', need: 4, prey: false },
  { text: 'Shake off the police', need: 1, prey: false },
  { text: 'Knock down 8 pedestrians', need: 8, prey: false },
];
export const GOAL = { trap: 0, wreck: 1, ruin: 2, steal: 3, perfect: 4, hijack: 5, escape: 6, pedestrians: 7 };
export const GOAL_PAY = 10_000;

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

/** A different objective for each player. */
export function secretGoals(players: number, seed: number) {
  const order = GOALS.map((_, i) => i).sort((a, b) => hash(seed, a, 98) - hash(seed, b, 98));
  return Array.from({ length: players }, (_, id) => ({ goal: order[id % order.length], prey: players > 1 ? (id + 1 + Math.floor(hash(seed, id, 99) * (players - 1))) % players : -1, done: 0 }));
}

/** Count something towards the objective of player `id`, if that is what it asks for. */
export function advance(world: Pick<ExpressWorld, 'events'> & { mayhem: Mayhem }, id: number, goal: number, victim = -1) {
  const p = world.mayhem.players[id], { need, prey } = GOALS[p.goal];
  if (!world.mayhem.live || p.goal !== goal || prey && p.prey !== victim || p.done >= need) return;
  if (++p.done === need) world.events.push({ type: 'goal', car: id });
}
export const achieved = (m: Mayhem, id: number) => m.players[id].done >= GOALS[m.players[id].goal].need;
