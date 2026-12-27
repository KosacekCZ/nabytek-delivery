export interface Shift { name: string; color: number; money: number }
const shiftKey = (map: string, clock: number) => `coral-circuit.express.${map}.${clock}`;

/** Add a shift to the best five in this browser. Returns the list and the place it took, or -1. */
export function saveShift(map: string, clock: number, shift: Shift): { top: Shift[]; rank: number } {
  let top: Shift[] = [];
  try {
    const saved = JSON.parse(localStorage.getItem(shiftKey(map, clock)) ?? '[]');
    if (Array.isArray(saved)) top = saved.filter((s) => typeof s?.name === 'string' && Number.isFinite(s.money) && Number.isFinite(s.color));
  } catch { /* storage blocked or corrupt */ }
  if (shift.money > 0) top.push(shift);
  top = top.sort((a, b) => b.money - a.money).slice(0, 5);
  try { localStorage.setItem(shiftKey(map, clock), JSON.stringify(top)); } catch { /* storage blocked */ }
  return { top, rank: top.indexOf(shift) };
}

const key = (map: string, laps: number) => `coral-circuit.earned.${map}.${laps}`;

/** Most money earned in one race on this map and lap count, in this browser. */
export function bestEarnings(map: string, laps: number): number | null {
  try { return Number(localStorage.getItem(key(map, laps))) || null; } catch { return null; }
}

export function saveEarnings(map: string, laps: number, money: number) {
  try { localStorage.setItem(key(map, laps), String(money)); } catch { /* storage blocked */ }
}
