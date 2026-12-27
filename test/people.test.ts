import { expect, it } from 'vitest';
import { PEOPLE } from '../src/game/people.ts';
import { EXPRESS } from '../src/sim/express.ts';

it('has an Express customer for every driver but the one playing', () => {
  expect(new Set(PEOPLE.map((p) => p.id)).size).toBe(PEOPLE.length);
  expect(EXPRESS.customers).toBe(PEOPLE.length - 1);
});
