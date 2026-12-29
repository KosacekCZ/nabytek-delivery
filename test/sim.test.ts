import { describe, expect, it } from 'vitest';
import { driveAi } from '../src/sim/ai.ts';
import { NO_INPUT, type CarInput } from '../src/sim/car.ts';
import { CAR_SPECS, CHECKPOINTS, DIFFICULTIES, TRACK, type Skill } from '../src/sim/config.ts';
import { loadValue } from '../src/sim/delivery.ts';
import { MAPS } from '../src/sim/maps.ts';
import { Track } from '../src/sim/track.ts';
import { createWorld, standings, stepWorld, type Driver, type World } from '../src/sim/world.ts';

const tracks = MAPS.map((m) => new Track(m));
const track = tracks[0];
const ai = (skill: number, model = 0): Driver => ({ kind: 'ai', name: `ai${skill}`, look: '', color: 0, model, skill });
const human = (model = 0): Driver => ({ kind: 'human', name: 'p', look: '', color: 0, model, skill: 0 });
const grid = (t: Track, laps = 1, level = 1, model = 0) =>
  createWorld(t, [ai(0, (model + 1) % 4), ai(1, (model + 2) % 4), ai(2, (model + 3) % 4), human(model)], laps, level);
type Drive = (w: World) => CarInput;
const run = (w: World, ticks: number, input?: Drive, slot = 3, t = track) => {
  for (let i = 0; i < ticks; i++) {
    const inputs: CarInput[] = [];
    if (input) inputs[slot] = input(w);
    stepWorld(w, inputs, t);
  }
  return w;
};
const runToEnd = (w: World, input: Drive, t: Track, each?: (w: World) => void) => {
  while (!w.over && w.tick < 60 * 500) { run(w, 1, input, 3, t); each?.(w); }
  return w;
};
/** Stand-ins for a strong, a decent and a weak player. */
const PLAYERS: Record<string, Skill> = {
  strong: { grip: 0.95, speed: 1, reaction: 10, greed: 1 },
  decent: { grip: 0.72, speed: 1, reaction: 15, greed: 0.75 },
  weak: { grip: 0.5, speed: 0.95, reaction: 25, greed: 0.5 },
};
/** Lengths of the three original circuits these replaced. */
const BEFORE = [1216, 1623, 1274];

describe.each(tracks.map((t, i) => [t.map.name, t, BEFORE[i]] as const))('%s', (name, t, before) => {
  it('is three times the old length, with room for its corners and buildings', () => {
    const { samples } = t, n = samples.length;
    const tightest = 1 / Math.max(...samples.map((s) => Math.abs(s.k)));
    let apart = Infinity;
    for (let i = 0; i < n; i += 3) for (let j = i + 70; j < n; j += 3) {
      if (n - j + i >= 70) apart = Math.min(apart, Math.hypot(samples[i].x - samples[j].x, samples[i].z - samples[j].z));
    }
    console.log(name, 'length', t.length.toFixed(0), `x${(t.length / before).toFixed(2)}`, 'tightest', tightest.toFixed(1), 'apart', apart.toFixed(0), 'slots', t.slots.length);
    // Dolní Břežany is new and has no original. It should take about as long as the others.
    expect(t.length / (before ?? 1372)).toBeGreaterThan(2.85);
    expect(t.length / (before ?? 1372)).toBeLessThan(3.15);
    expect(tightest).toBeGreaterThan(TRACK.wall + 7);
    expect(apart).toBeGreaterThan(62);
  });

  it('keeps the vehicles within 4% of each other on pace', () => {
    const times = CAR_SPECS.map((_, model) => {
      const w = createWorld(t, [human(model)]);
      while (!w.over && w.tick < 60 * 200) run(w, 1, (s) => driveAi(s, 0, t, { ...PLAYERS.strong, greed: 0 }), 0, t);
      return w.raceTick / 60;
    });
    console.log(name, 'solo', CAR_SPECS.map((c, i) => `${c.name} ${times[i].toFixed(1)}`).join('  '));
    expect(Math.max(...times) / Math.min(...times)).toBeLessThan(1.04);
  });

  it('gives each difficulty a different fight', () => {
    const rank: Record<string, number[]> = {}, wins: Record<string, number[]> = {};
    DIFFICULTIES.forEach((d, level) => {
      for (const [who, skill] of Object.entries(PLAYERS)) {
        rank[`${d.id} ${who}`] = [];
        wins[`${d.id} ${who}`] = [];
        for (let model = 0; model < 4; model++) {
          const w = runToEnd(grid(t, 1, level, model), (s) => driveAi(s, 3, t, skill), t);
          expect(w.over).toBe(true);
          rank[`${d.id} ${who}`].push(standings(w).indexOf(3) + 1);
          wins[`${d.id} ${who}`].push(w.cars[3].wins);
        }
      }
    });
    console.log(name, 'rank', JSON.stringify(rank), 'checkpoints', JSON.stringify(wins));
    const mean = (k: string) => rank[k].reduce((a, b) => a + b) / rank[k].length;
    expect(mean('easy decent')).toBeLessThan(1.5);
    expect(mean('medium strong')).toBeLessThan(2);
    expect(mean('hard weak')).toBeGreaterThan(2);
    expect(mean('hard decent')).toBeGreaterThan(mean('easy decent'));
  });
});

describe('delivery', () => {
  it('pays only the first car at each checkpoint, for its whole load', () => {
    let loads: number[][] = [], paid = 0, late = 0;
    const w = grid(track, 2);
    const drive: Drive = (s) => { loads = s.cars.map((c) => [...c.load]); return driveAi(s, 3, track, PLAYERS.decent); };
    runToEnd(w, drive, track, (s) => {
      for (const e of s.events) {
        if (e.type === 'sale') {
          expect(s.cars[e.car].load).toEqual([]);
          expect(e.value).toBe(loadValue(e.load));
          expect(e.load.length).toBeGreaterThanOrEqual(loads[e.car].length);
          paid += e.value;
        } else if (e.type === 'late') {
          expect(s.sales[e.checkpoint].car).not.toBe(e.car);
          expect(s.cars[e.car].load.length).toBeGreaterThanOrEqual(loads[e.car].length);
          late++;
        }
      }
    });
    expect(w.sales).toHaveLength(CHECKPOINTS * 2);
    expect(late).toBeGreaterThan(5);
    expect(w.cars.reduce((sum, c) => sum + c.money, 0)).toBe(paid);
    expect(w.cars.reduce((sum, c) => sum + c.wins, 0)).toBe(CHECKPOINTS * 2);
  });

  it('never overloads a vehicle', () => {
    runToEnd(grid(track, 1, 2), (s) => driveAi(s, 3, track, PLAYERS.strong), track, (w) =>
      w.cars.forEach((c, i) => expect(c.load.length).toBeLessThanOrEqual(CAR_SPECS[w.drivers[i].model].capacity)));
  });

  it('holds the grid until the green light', () => {
    const w = run(createWorld(track, [ai(0), human()]), 179, () => ({ ...NO_INPUT, throttle: 1 }), 1);
    expect(w.cars.every((c) => c.vx === 0 && c.vz === 0)).toBe(true);
  });

  it('is deterministic and resumes from a JSON snapshot', () => {
    const drive: Drive = (w) => ({ ...driveAi(w, 3, track, PLAYERS.decent), drift: w.tick % 200 < 40 });
    const a = run(grid(track), 4000, drive);
    const half: World = JSON.parse(JSON.stringify(run(grid(track), 2000, drive)));
    expect(JSON.stringify(run(half, 2000, drive))).toBe(JSON.stringify(a));
  });

  it('contains a driver who never steers and pays nothing for reversing over the line', () => {
    const w = run(createWorld(track, [human()]), 60 * 20, () => ({ ...NO_INPUT, throttle: 1 }), 0);
    expect(Math.abs(w.cars[0].d)).toBeLessThanOrEqual(TRACK.wall);
    const r = run(createWorld(track, [human()]), 60 * 30, () => ({ ...NO_INPUT, brake: 1 }), 0);
    expect(r.cars[0].progress).toBeLessThan(0);
    expect(r.cars[0].passed).toBe(0);
  });

  it('turns right for positive steer and charges boost in a drift', () => {
    const w = run(createWorld(track, [human()]), 300, () => ({ ...NO_INPUT, throttle: 1 }), 0);
    const { d, boost } = w.cars[0];
    run(w, 30, () => ({ ...NO_INPUT, throttle: 1, steer: 1, drift: true }), 0);
    expect(w.cars[0].d).toBeLessThan(d);
    expect(w.cars[0].boost).toBeGreaterThan(boost + 0.05);
  });
});

it('spreads sales over a longer race, so no rival ends with nothing', () => {
  tracks.forEach((t, i) => {
    const w = runToEnd(grid(t, 3, 1, i), (s) => driveAi(s, 3, t, PLAYERS.decent), t);
    expect(Math.min(...w.cars.map((c) => c.money)), t.map.name).toBeGreaterThan(0);
  });
});
