import { CHECKPOINTS } from '../sim/config.ts';
import { formatTime, SLIDE, tierOf } from '../sim/drift.ts';
import type { Track } from '../sim/track.ts';
import { standings, type World } from '../sim/world.ts';
import { $, el, formatMoney, hex, ordinal, text } from './hud.ts';

const metres = new Intl.NumberFormat('cs-CZ', { maximumFractionDigits: 0 });
const drifted = (slid: number) => `${metres.format(slid / 100)}\u00a0m`;

/** Rebuilds a part of the page only when `key` has changed. */
type Once = (part: string, key: string, build: () => void) => void;

/** What the Drift mode shows in place of money and deliveries. */
export function showDrift(world: World, me: number, track: Track, once: Once) {
  const car = world.cars[me], order = standings(world), place = order.indexOf(me), { laps } = world.settings, total = CHECKPOINTS * laps;
  text('money', formatTime(car.finished || Math.max(0, world.raceTick) * 1000 / 60));

  const gaps = order.map((i) => gap(world, i, me, Math.round));
  once('board', order.map((i, k) => `${i}:${gaps[k]}`).join(), () => $('board').replaceChildren(...order.map((id, k) => {
    const li = el('li', id === me ? 'me' : '');
    li.style.setProperty('--car', hex(world.drivers[id].color));
    li.append(el('span', '', world.drivers[id].name), el('b', '', gaps[k]));
    return li;
  })));

  once('pips', `${total}/${car.passed}`, () => $('pips').replaceChildren(...Array.from({ length: total }, (_, i) => {
    const pip = el('i', i === car.passed ? 'next' : '');
    if (i < car.passed) pip.style.background = hex(world.drivers[me].color);
    return pip;
  })));
  $('target').classList.remove('lost');
  if (car.finished) {
    text('goal', `You finished ${ordinal(place)}`);
    text('distance', formatTime(car.finished));
    text('rival', world.over ? '' : 'Waiting for the others');
  } else {
    text('goal', `Lap ${Math.min(laps, Math.floor(car.passed / CHECKPOINTS) + 1)} of ${laps}`);
    text('distance', `${Math.max(0, Math.ceil(laps * track.length - car.progress))} m`);
    const other = order[place ? place - 1 : 1], name = world.drivers[other]?.name, by = other === undefined ? 0 : Math.round(Math.abs(world.cars[other].progress - car.progress));
    text('rival', other === undefined ? '' : world.raceTick <= 0 ? 'First over the line wins' : world.cars[other].finished ? `${name} is at the finish` : place ? `${name} is ${by} m ahead of you` : `You are ${by} m ahead of ${name}`);
  }

  const tier = tierOf(car.charge), from = tier ? SLIDE.tiers[tier - 1].charge : 0, to = SLIDE.tiers[tier]?.charge ?? 0, meter = $('slide');
  meter.dataset.tier = String(tier);
  $('slidefill').style.width = `${car.slide ? (to ? (car.charge - from) / (to - from) : 1) * 100 : 0}%`;
  text('slidenote', !car.slide ? 'Drift' : tier === 3 ? 'Full, let go!' : tier ? `Burst ${tier}` : 'Drifting');
}

/** How far a van is from the player's, or its time. */
function gap(world: World, id: number, me: number, round: (v: number) => number) {
  const c = world.cars[id];
  if (c.finished) return formatTime(c.finished);
  if (id === me) return '';
  const ahead = round(c.progress - world.cars[me].progress);
  return world.cars[me].finished ? 'On track' : `${ahead < 0 ? '−' : '+'}${Math.abs(ahead)} m`;
}

/** `best` is the player's fastest time on this map and lap count; `record` says it was set just now. */
export function driftResults(world: World, me: number, best: number | null, record: boolean) {
  const order = standings(world), place = order.indexOf(me), mine = world.cars[me];
  $('verdict').textContent = !mine.finished ? 'Out of time' : place === 0 ? 'You win!' : `You finished ${ordinal(place)}`;
  $('earned').textContent = [mine.finished && formatTime(mine.finished), `${drifted(mine.slid)} drifted`, mine.money && `${formatMoney(mine.money)} prize`].filter(Boolean).join(', ');
  $('best').textContent = record ? 'Your new best time on this map.' : best ? `Your best time on this map is ${formatTime(best)}.` : '';
  $('table').replaceChildren(...order.map((id, i) => {
    const li = el('li', id === me ? 'me' : ''), c = world.cars[id], who = el('span', 'who', world.drivers[id].name);
    li.style.setProperty('--car', hex(world.drivers[id].color));
    who.append(el('small', '', `${drifted(c.slid)} drifted`));
    li.append(el('span', '', String(i + 1)), who, el('b', '', c.finished ? formatTime(c.finished) : world.drivers[id].kind === 'human' ? 'Not finished' : 'Still driving'));
    return li;
  }));
  $('sales').replaceChildren();
}
