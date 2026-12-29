import { CATALOG } from '../sim/catalog.ts';
import { LAP_CHOICES, PICKUP } from '../sim/config.ts';
import { CLOCK_CHOICES } from '../sim/express.ts';
import { MAPS } from '../sim/maps.ts';

export interface Shift { name: string; color: number; money: number }
const KEEP = 5;
/** More than anyone can earn, to refuse nonsense from a pasted code. */
const MOST = Math.max(...CATALOG.map((p) => p.price)) * 1e4;
const shiftKey = (map: string, clock: number) => `coral-circuit.express.${map}.${clock}`;
const raceKey = (map: string, laps: number) => `coral-circuit.sold.${map}.${laps}`;
/** Records from when furniture sold for its full shop price. */
const fullPriceKey = (map: string, laps: number) => `coral-circuit.earned.${map}.${laps}`;
const atSalePrice = (money: number) => Math.round((money * PICKUP.saleShare) / 10) * 10;

function read(key: string): unknown {
  try { return JSON.parse(localStorage.getItem(key) ?? 'null'); } catch { return null; } // storage blocked or corrupt
}
function write(key: string, value: unknown) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage blocked */ }
}

const isMoney = (v: unknown): v is number => typeof v === 'number' && v > 0 && v <= MOST;
const asShifts = (v: unknown): Shift[] => (Array.isArray(v) ? v : [])
  .filter((s) => typeof s?.name === 'string' && isMoney(s.money) && Number.isInteger(s.color) && s.color >= 0 && s.color <= 0xffffff)
  .map(({ name, color, money }) => ({ name: name.slice(0, 20), color, money }));
const best = (shifts: Shift[]) => shifts.sort((a, b) => b.money - a.money).slice(0, KEEP);

/** Add a shift to the best five in this browser. Returns the list and the place it took, or -1. */
export function saveShift(map: string, clock: number, shift: Shift): { top: Shift[]; rank: number } {
  const top = best([...asShifts(read(shiftKey(map, clock))), ...(shift.money > 0 ? [shift] : [])]);
  write(shiftKey(map, clock), top);
  return { top, rank: top.indexOf(shift) };
}

/** Most money earned in one race on this map and lap count, in this browser. */
export function bestEarnings(map: string, laps: number): number | null {
  const money = read(raceKey(map, laps)), old = read(fullPriceKey(map, laps));
  return Math.max(isMoney(money) ? money : 0, isMoney(old) ? atSalePrice(old) : 0) || null;
}

const timeKey = (map: string, laps: number) => `coral-circuit.drift.${map}.${laps}`;
/** In milliseconds. Nobody is faster than ten seconds a lap or slower than an hour. */
const isTime = (v: unknown): v is number => Number.isInteger(v) && (v as number) > 1e4 && (v as number) < 36e5;
/** Fastest time in the Drift mode on this map and lap count, in this browser. */
export function bestTime(map: string, laps: number): number | null {
  const time = read(timeKey(map, laps));
  return isTime(time) ? time : null;
}
export const saveTime = (map: string, laps: number, time: number) => write(timeKey(map, laps), time);

export const saveEarnings = (map: string, laps: number, money: number) => write(raceKey(map, laps), money);

/** `races` was the name while furniture sold for its full price, and is still read from older codes. */
export interface Records { sales: [map: string, laps: number, money: number][]; shifts: [map: string, clock: number, top: Shift[]][]; times: [map: string, laps: number, ms: number][] }

/** Every record in this browser, for moving to another one. */
export function allRecords(): Records {
  return {
    sales: MAPS.flatMap(({ id }) => LAP_CHOICES.map((laps) => [id, laps, bestEarnings(id, laps) ?? 0] as Records['sales'][number])).filter(([, , money]) => money),
    shifts: MAPS.flatMap(({ id }) => CLOCK_CHOICES.map((clock) => [id, clock, asShifts(read(shiftKey(id, clock)))] as Records['shifts'][number])).filter(([, , top]) => top.length),
    times: MAPS.flatMap(({ id }) => LAP_CHOICES.map((laps) => [id, laps, bestTime(id, laps) ?? 0] as Records['times'][number])).filter(([, , ms]) => ms),
  };
}

/** Merge records from elsewhere, keeping the better ones. Ignores anything malformed. */
export function addRecords(from: unknown) {
  const { sales, races, shifts, times } = (from ?? {}) as Partial<Record<keyof Records | 'races', unknown>>;
  const known = (map: unknown, n: unknown, choices: number[]) => MAPS.some((m) => m.id === map) && choices.includes(n as number);
  for (const [list, worth] of [[sales, (m: number) => m], [races, atSalePrice]] as const) for (const row of Array.isArray(list) ? list : []) {
    if (!Array.isArray(row) || !known(row[0], row[1], LAP_CHOICES) || !isMoney(row[2])) continue;
    const money = worth(row[2]);
    if (money > (bestEarnings(row[0], row[1]) ?? 0)) saveEarnings(row[0], row[1], money);
  }
  for (const row of Array.isArray(times) ? times : []) {
    if (Array.isArray(row) && known(row[0], row[1], LAP_CHOICES) && isTime(row[2]) && row[2] < (bestTime(row[0], row[1]) ?? Infinity)) saveTime(row[0], row[1], row[2]);
  }
  for (const row of Array.isArray(shifts) ? shifts : []) {
    if (!Array.isArray(row) || !known(row[0], row[1], CLOCK_CHOICES)) continue;
    const both = [...asShifts(read(shiftKey(row[0], row[1]))), ...asShifts(row[2])];
    write(shiftKey(row[0], row[1]), best([...new Map(both.map((s) => [`${s.name}/${s.color}/${s.money}`, s])).values()]));
  }
}
