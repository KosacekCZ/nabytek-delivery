import { expect, it } from 'vitest';
import { Town } from '../src/render/brezany.ts';
import { HOUSES } from '../src/render/brezanyData.ts';
import { corners, overlap } from '../src/render/sightLots.ts';
import { TRACK } from '../src/sim/config.ts';
import { MAPS } from '../src/sim/maps.ts';
import { Track } from '../src/sim/track.ts';

const map = MAPS.find((m) => m.id === 'brezany')!, track = new Track(map);
const distance = (x: number, z: number) => Math.min(...track.samples.map((p) => Math.hypot(p.x - x, p.z - z)), ...track.rounds.map((o) => Math.hypot(o.x - x, o.z - z) - TRACK.round));
const town = new Town(map, distance);

it('runs past the places it should, on their real spots', () => {
  // Pražská, Na Vršku, the castle roundabout, 5. května, Trnková and Pampelišková, in metres of the real town
  for (const [x, z] of [[260, -584], [188, -137], [0, -7], [-102, 16], [-461, -329], [10, -667], [294, -828]]) expect(distance(x * map.scale, z * map.scale)).toBeLessThan(20);
  // The hills are the real ones: the north of the town is some 20 m above the ponds.
  const rise = map.height(-400 * map.scale, -820 * map.scale) - map.height(-470 * map.scale, -225 * map.scale);
  expect(rise).toBeGreaterThan(18);
  expect(rise).toBeLessThan(28);
});

it('never crosses or crowds itself', () => {
  for (let i = 0; i < track.samples.length; i += 4) for (let j = i; j < track.samples.length; j += 4) {
    const a = track.samples[i], b = track.samples[j];
    if (Math.abs(track.delta(a.s, b.s)) > 90) expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThan(TRACK.wall * 2 + 8);
  }
});

it('has all its famous buildings and nearly all its houses, off the road and out of the water', () => {
  const { sights, houses, taken } = town.plots();
  expect(sights.length).toBe(9);
  expect(houses.length).toBeGreaterThan(HOUSES.trim().split('\n').length * 0.93);
  for (const lot of sights) for (const c of corners(lot)) expect(distance(c.x, c.z)).toBeGreaterThan(TRACK.wall + 4);
  houses.slice(0, 100).forEach((a, i) => taken.slice(i + 1 + sights.length).forEach((b) => expect(overlap(a, b)).toBe(false)));
  for (const s of track.samples) expect(town.bed(s.x, s.z)).toBe(0);
});
