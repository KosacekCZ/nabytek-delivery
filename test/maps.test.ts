import { describe, expect, it } from 'vitest';
import { driveAi } from '../src/sim/ai.ts';
import { angleDiff, forwardSpeed } from '../src/sim/car.ts';
import { City, hasCity, STREET } from '../src/sim/city.ts';
import { CAR, CHECKPOINTS, DIFFICULTIES, TRACK } from '../src/sim/config.ts';
import { MAPS } from '../src/sim/maps.ts';
import { Track } from '../src/sim/track.ts';
import { createTraffic, stepTraffic } from '../src/sim/traffic.ts';
import { createWorld, stepWorld, type Driver } from '../src/sim/world.ts';

const cities = MAPS.filter(hasCity).map((m) => new City(m)), tracks = MAPS.map((m) => new Track(m));

describe.each(cities.map((c) => [c.map.name, c] as const))('%s street plan', (_, city) => {
  it('meets at open angles, with room for lanes on every street', () => {
    expect(city.rounds.length).toBeGreaterThan(2);
    expect(city.start).toBeGreaterThanOrEqual(0);
    for (const { length, trim } of city.streets) expect(length - trim[0] - trim[1]).toBeGreaterThan(40);
    city.exits.forEach((exits, node) => {
      const out = exits.map((i) => (city.streets[i].a === node ? city.heading(i, 0) : city.heading(i, city.streets[i].length) + Math.PI));
      out.forEach((a, i) => out.slice(i + 1).forEach((b) => expect(Math.abs(angleDiff(a, b)), Object.keys(city.layout.nodes)[node]).toBeGreaterThan(0.55)));
    });
  });

  it('sends routes round the right side of roundabouts, never over the island', () => {
    const { spots } = city;
    for (let i = 0; i < spots.length; i += 3) for (let j = 1; j < spots.length; j += 7) {
      const { points } = city.route(spots[i].x, spots[i].z, spots[j]);
      for (let k = 1; k < points.length; k++) for (const o of city.rounds) {
        const p = points[k - 1], q = points[k], x = (p.x + q.x) / 2 - o.x, z = (p.z + q.z) / 2 - o.z, r = Math.hypot(x, z);
        expect(r).toBeGreaterThan(o.island);
        // On the ring itself the way is anticlockwise.
        if (r < o.r + 2 && Math.hypot(q.x - p.x, q.z - p.z) > 1) expect((q.x - p.x) * z - (q.z - p.z) * x).toBeGreaterThan(0);
      }
    }
  });

  it('keeps traffic off the islands and flowing', () => {
    const cars = createTraffic(city, 5, city.start), crossed = new Set<number>();
    for (let i = 0; i < 60 * 90; i++) {
      stepTraffic(cars, city, [], 5);
      if (i % 10) continue;
      cars.forEach((c, id) => city.rounds.forEach((o) => {
        const d = Math.hypot(c.x - o.x, c.z - o.z);
        expect(d).toBeGreaterThan(o.island + CAR.halfWidth);
        if (d < o.r + 3) crossed.add(id);
      }));
    }
    expect(crossed.size).toBeGreaterThan(15);
    for (const c of cars) expect(city.distance(c.x, c.z)).toBeLessThan(STREET.wall);
  });
});

describe.each(tracks.map((t) => [t.map.name, t] as const))('%s circuit', (_, track) => {
  it('has roundabouts clear of the start and the checkpoints', () => {
    expect(track.rounds.length).toBeGreaterThan(1);
    const leg = track.length / CHECKPOINTS;
    for (const { s } of track.rounds) expect(Math.min(s % leg, leg - (s % leg))).toBeGreaterThan(TRACK.round + TRACK.wall + 20);
  });

  it('can be raced past every island on either side', () => {
    for (const o of track.rounds) for (const left of [true, false]) {
      const driver: Driver = { kind: 'ai', name: '', look: '', color: 0, model: 0, skill: 0 }, w = createWorld(track, [driver], 3, 2), car = w.cars[0], from = track.wrap(o.s - 60);
      const p = track.pose(from, left ? 5 : -5);
      w.raceTick = 100;
      // Start at speed, on the way to one side.
      Object.assign(car, { x: p.x, z: p.z, heading: p.heading + (left ? 0.12 : -0.12), vx: Math.sin(p.heading) * 25, vz: Math.cos(p.heading) * 25, index: Math.round(from / track.step) % track.samples.length, s: from, d: left ? 5 : -5, progress: from });
      const side = left ? 1 : -1;
      let passed = false;
      for (let i = 0; i < 60 * 6 && !passed; i++) {
        const steer = driveAi(w, 0, track, DIFFICULTIES[2].skills[0]);
        if (left) {
          // The computer keeps right, so steer this one by hand.
          const s = car.s + 10, aim = track.pose(s, 5 + 8 * Math.max(0, 1 - Math.abs(track.delta(s, o.s)) / 26));
          steer.throttle = forwardSpeed(car) < 22 ? 1 : 0;
          steer.steer = Math.max(-1, Math.min(1, -3 * angleDiff(Math.atan2(aim.x - car.x, aim.z - car.z), car.heading)));
          w.drivers[0].kind = 'human';
        }
        stepWorld(w, [steer], track);
        expect(car.impact).toBeLessThan(6);
        const at = track.delta(car.s, o.s);
        if (Math.abs(at) < 2) expect(car.d * side).toBeGreaterThan(TRACK.island);
        passed = at > 30 && at < 200;
      }
      expect(passed).toBe(true);
    }
  });
});
