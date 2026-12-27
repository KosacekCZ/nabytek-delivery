const key = (map: string, laps: number) => `coral-circuit.earned.${map}.${laps}`;

/** Most money earned in one race on this map and lap count, in this browser. */
export function bestEarnings(map: string, laps: number): number | null {
  try { return Number(localStorage.getItem(key(map, laps))) || null; } catch { return null; }
}

export function saveEarnings(map: string, laps: number, money: number) {
  try { localStorage.setItem(key(map, laps), String(money)); } catch { /* storage blocked */ }
}
