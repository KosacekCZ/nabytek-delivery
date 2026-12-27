import { describe, expect, it } from 'vitest';
import type { Game } from '../src/net/protocol.ts';
import { driveAi } from '../src/sim/ai.ts';
import { forwardSpeed, NO_INPUT, spawnState, stepCar, type CarInput } from '../src/sim/car.ts';
import { City } from '../src/sim/city.ts';
import { CAR_SPECS, DT } from '../src/sim/config.ts';
import { createExpress, driveCourier, stepExpress } from '../src/sim/express.ts';
import { MAPS } from '../src/sim/maps.ts';
import { Track } from '../src/sim/track.ts';
import { WEATHER, weatherFor, type Weather } from '../src/sim/weather.ts';
import { createWorld, stepWorld } from '../src/sim/world.ts';
import { human, network, robot } from './network.ts';

const ALL: Weather[] = ['clear', 'rain', 'snow'];
const tracks = MAPS.map((m) => new Track(m));

it('is dry half of the time, and rain and snow share the rest', () => {
  const rolls = Array.from({ length: 1000 }, (_, i) => weatherFor(i / 1000));
  expect(ALL.map((w) => rolls.filter((r) => r === w).length)).toEqual([500, 250, 250]);
});

/** A van at 40 m/s on open ground, driven with fixed keys until `done`. */
function drive(weather: Weather, keys: Partial<CarInput>, done: (speed: number, turned: number) => boolean, oil = 0) {
  const car = { ...spawnState(0, 0, 0), vz: 40, oil };
  let ticks = 0, slide = 0;
  while (!done(forwardSpeed(car), Math.abs(car.heading)) && ticks < 1200) {
    stepCar(car, { ...NO_INPUT, ...keys }, CAR_SPECS[0], 1, WEATHER[weather], () => {});
    slide = Math.max(slide, Math.abs(Math.atan2(car.slip, forwardSpeed(car))));
    ticks++;
  }
  return { ticks, slide, distance: Math.hypot(car.x, car.z), seconds: ticks * DT };
}
const rising = (values: number[]) => { for (let i = 1; i < values.length; i++) expect(values[i]).toBeGreaterThan(values[i - 1] * 1.05); };

describe('handling', () => {
  it('needs more road to stop in rain, and most on snow', () => {
    const stops = ALL.map((w) => drive(w, { brake: 1 }, (v) => v < 0.5).distance);
    rising(stops);
    expect(stops[2]).toBeLessThan(stops[0] * 2);
  });

  it('turns wider and slides more, without spinning out in a drift', () => {
    const turn = (keys: Partial<CarInput>) => ALL.map((w) => drive(w, { steer: 1, throttle: 1, ...keys }, (_, turned) => turned > Math.PI / 2));
    rising(turn({}).map((t) => t.ticks));
    rising(turn({}).map((t) => t.slide));
    for (const t of turn({ drift: true })) expect(t.slide).toBeLessThan(0.75);
  });

  it('still makes oil worse in every weather', () => {
    for (const w of ALL) {
      const [dry, oily] = [0, 75].map((oil) => drive(w, { steer: 1, throttle: 1 }, (_, turned) => turned > 1, oil).ticks);
      expect(oily).toBeGreaterThan(dry * 1.3);
    }
  });
});

describe.each(['rain', 'snow'] as const)('%s', (weather) => {
  it.each(tracks.map((t) => [t.map.name, t] as const))('lets the computer finish in %s without getting stuck', (_, track) => {
    const w = createWorld(track, [0, 1, 2, 0].map((skill, model) => ({ ...robot, skill, model })), 1, 2, weather);
    let resets = 0;
    while (!w.over && w.tick < 60 * 240) {
      stepWorld(w, [], track);
      resets += w.cars.filter((c) => c.resetCooldown === 90).length;
    }
    expect(w.over).toBe(true);
    expect(resets).toBeLessThan(2);
  });

  it('slows the traffic, but keeps it moving', { timeout: 30000 }, () => {
    const city = new City(MAPS[1]), pace = (kind: Weather) => {
      const w = createExpress(city, [human(0)], 5, 3, kind), { x, z } = city.open[0].center;
      Object.assign(w.cars[0], { x: x + 9, z });
      let moved = 0;
      for (let i = 0; i < 60 * 40; i++) {
        stepExpress(w, [NO_INPUT], city);
        moved += w.traffic.reduce((sum, t) => sum + Math.hypot(t.vx, t.vz), 0) * DT;
      }
      return moved;
    };
    const dry = pace('clear'), wet = pace(weather);
    expect(wet).toBeLessThan(dry);
    expect(wet).toBeGreaterThan(dry * 0.6);
  });
});

describe('with friends on snow', () => {
  it('stays in step in a race', { timeout: 60000 }, () => {
    const track = tracks[0], make = (): Game => ({ kind: 'race', level: track, world: createWorld(track, [robot, human(1), human(2), human(3)], 1, 1, 'snow') });
    const n = network(make, 1, [2, 3], (g, seat) => {
      const i = driveAi(g.world as never, seat, track, { grip: 0.8, speed: 1, reaction: 5, greed: 1 });
      return { ...i, steer: Math.abs(i.steer) > 0.25 ? Math.sign(i.steer) : 0, brake: i.brake > 0.3 ? 1 : 0 };
    });
    n.run(60 * 60);
    expect(n.worstJump).toBeLessThan(1.5);
  });

  it('stays in step in Express', { timeout: 60000 }, () => {
    const city = new City(MAPS[0]), make = (): Game => ({ kind: 'express', level: city, world: createExpress(city, [human(0), human(1)], 3, 11, 'snow') });
    const n = network(make, 0, [1], (g, seat) => {
      const i = driveCourier(g.world as never, city, 0.75, seat);
      return { ...i, steer: Math.abs(i.steer) > 0.2 ? Math.sign(i.steer) : 0, brake: i.brake > 0.3 ? 1 : 0 };
    });
    n.run(60 * 40);
    expect(n.worstJump).toBeLessThan(1.5);
    const [a, b] = [n.host.game, n.guests[0].game].map((g) => (g as Extract<Game, { kind: 'express' }>).world.offers.map((o) => o.spot));
    expect(b).toEqual(a);
  });
});
