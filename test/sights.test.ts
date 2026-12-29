import { describe, expect, it } from 'vitest';
import { City, hasCity, PROP, STREET } from '../src/sim/city.ts';
import { cityField } from '../src/sim/field.ts';
import { MAPS } from '../src/sim/maps.ts';
import { Track } from '../src/sim/track.ts';
import { TRACK } from '../src/sim/config.ts';
import { citySights, overlap, trackSights } from '../src/render/sightLots.ts';
import { SIGHTS, STANDING } from '../src/render/sights.ts';

describe.each(MAPS.filter(hasCity).map((m) => [m.name, new City(m), new Track(m)] as const))('%s sights', (_, city, track) => {
  const { river } = city.layout;

  it('all find room by their street, clear of the road and each other', () => {
    const lots = citySights(city, city.distance, (x, z) => !river || river.bank(x, z) > 9, STREET.wall + 0.6);
    expect(lots.map((l) => l.id)).toEqual([...city.layout.sights.map(([id]) => id), 'hospital']);
    lots.forEach((a, i) => lots.slice(i + 1).forEach((b) => expect(overlap(a, b)).toBe(false)));
    for (const { id } of lots) expect(SIGHTS[id]).toBeDefined();
  });

  it('all stand by the race track too', () => {
    const away = (x: number, z: number) => Math.min(...track.samples.map((p) => Math.hypot(p.x - x, p.z - z)), ...track.rounds.map((o) => Math.hypot(o.x - x, o.z - z) - TRACK.round));
    const lots = trackSights(track, away, (x, z) => !track.map.river || track.map.river.bank(x, z) > 9, TRACK.wall + 5);
    expect(lots.map((l) => l.id).sort()).toEqual(city.layout.sights.map(([id]) => id).sort());
  });

  it('keeps what stands free inside its block and off the streets', () => {
    for (const [id, x, z, r] of city.layout.standing) {
      expect(STANDING[id]).toBeDefined();
      expect(city.blockAt(x, z)).toBeDefined();
      expect(city.distance(x, z, true) - r).toBeGreaterThan(STREET.wall);
    }
    for (const o of city.obstacles) if (o.kind === 'sight') for (const r of city.ramps) expect(Math.hypot(o.x - r.x, o.z - r.z)).toBeGreaterThan(o.r + 7);
  });

  it('has benches and trash cans off the road, and tram stops', () => {
    const count = (kind: number) => city.props.filter((p) => p.kind === kind).length;
    expect(count(PROP.bench)).toBeGreaterThan(40);
    expect(count(PROP.bin)).toBeGreaterThan(40);
    for (const p of city.props) if (p.kind >= PROP.bench && !city.blockAt(p.x, p.z)) expect(city.nearest(p.x, p.z).dist).toBeGreaterThan(city.streets[city.nearest(p.x, p.z).street].road + 1);
    expect(city.stops.length).toBeGreaterThan(3);
    expect(cityField(city).fixtures.filter((f) => f.kind === 'lamp').length).toBeGreaterThan(city.streets.length * 3);
  });
});
