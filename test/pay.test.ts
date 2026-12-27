import { expect, test } from 'vitest';
import { CRATE_PRICE } from '../src/game/cosmetics.ts';
import { racePay, shiftPay } from '../src/game/pay.ts';

test('a game that was really played pays one to two crates, whatever its mode and length', () => {
  const games = [
    ...[1, 2, 3].flatMap((laps) => [0, 40000, 130000, 900000].map((money) => racePay(money * laps, 4 * laps, laps))),
    ...[0, 3, 5].flatMap((minutes) => [5000, 12000, 80000].map((money) => shiftPay(money, 2, minutes))),
  ];
  for (const p of games) {
    expect(p).toBeGreaterThanOrEqual(CRATE_PRICE);
    expect(p).toBeLessThanOrEqual(2 * CRATE_PRICE);
  }
});

test('more money pays more, and doing nothing pays nothing', () => {
  expect(racePay(120000, 5, 1)).toBeGreaterThan(racePay(60000, 5, 1));
  expect(shiftPay(16000, 6, 3)).toBeGreaterThan(shiftPay(9000, 4, 3));
  expect(racePay(0, 0, 1)).toBe(0);
  expect(shiftPay(0, 0, 0)).toBe(0);
  expect(racePay(0, 1, 1)).toBeLessThan(CRATE_PRICE / 2);
});
