import { TICK_RATE } from './config.ts';
import { earned, ranking, type ExpressWorld } from './express.ts';
import type { Mayhem } from './mayhem.ts';

type World = ExpressWorld & { mayhem: Mayhem };

/** Prices on heads in Mayhem. Money in Kč, times in ticks. */
export const BOUNTY = {
  /** What a player puts on someone with each press, and how much rivals can put on one head. */
  stake: 2000, most: 20_000,
  /** The house puts this on whoever is in the lead, and waits this long after paying it out. */
  house: 5000, rest: 45 * TICK_RATE,
};

export type BountyEvent = { car: number } & (
  /** `car` has put money on the head of player `on`. */
  | { type: 'stake'; on: number; value: number }
  /** `car` has collected it. For `on` themselves it is what rivals had put on them in vain. */
  | { type: 'claim'; on: number; value: number }
);

/** The player ahead of everybody else, or -1. */
export function leader(world: ExpressWorld) {
  const [first, second] = ranking(world), money = earned(world.couriers[first]);
  return money > 0 && (second === undefined || money > earned(world.couriers[second])) ? first : -1;
}

/** What destroying the vehicle of player `id` pays right now, on top of the usual. */
export const priceOn = (world: World, id: number) => {
  const p = world.mayhem.players[id];
  return p.pot + (world.tick >= p.safe && leader(world) === id ? BOUNTY.house : 0);
};

export const canStake = (world: World, by: number, on: number) =>
  !world.over && by !== on && !!world.mayhem.players[on] && earned(world.couriers[by]) >= BOUNTY.stake && world.mayhem.players[on].pot + BOUNTY.stake <= BOUNTY.most;

/** Player `by` puts money of their own on the head of player `on`. */
export function stake(world: World, by: number, on: number) {
  if (!world.mayhem.live || !canStake(world, by, on)) return;
  world.couriers[by].bounty -= BOUNTY.stake;
  world.mayhem.players[on].pot += BOUNTY.stake;
  world.events.push({ type: 'stake', car: by, on, value: BOUNTY.stake });
}

/** Player `by` has destroyed the vehicle of player `on`. Call before they are paid anything else for it, as that may change who leads. */
export function claim(world: World, by: number, on: number) {
  const p = world.mayhem.players[on], value = priceOn(world, on);
  if (!world.mayhem.live || by === on || !value) return;
  if (value > p.pot) p.safe = world.tick + BOUNTY.rest;
  p.pot = 0;
  world.couriers[by].bounty += value;
  world.events.push({ type: 'claim', car: by, on, value });
}

/** At the end, whoever got away keeps what rivals had put on them. */
export function survive(world: World) {
  world.mayhem.players.forEach((p, id) => {
    if (!p.pot) return;
    world.couriers[id].bounty += p.pot;
    world.events.push({ type: 'claim', car: id, on: id, value: p.pot });
    p.pot = 0;
  });
}
