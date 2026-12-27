import { CHECKPOINTS } from '../sim/config.ts';
import { CRATE_PRICE } from './cosmetics.ts';

/**
 * What a finished game adds to the garage. The money on screen follows the prices of the furniture, which differ far too
 * much between the modes. So a game pays one crate for taking part and up to a second one for the money made in it.
 */
const PAY = {
  /** Share of a race to drive, and deliveries to make in a shift, for the whole first crate. */
  driven: 0.6, delivered: 2,
  /** Money that earns the whole second crate: per lap of a race, and per minute or in an open-ended shift. */
  perLap: 150000, perMinute: 6000, openEnded: 25000,
};
const pay = (part: number, result: number) => Math.round((CRATE_PRICE * (Math.min(1, part) + Math.min(1, result))) / 100) * 100;

/** `passed` counts the checkpoints reached, first or not. */
export const racePay = (money: number, passed: number, laps: number) => pay(passed / (laps * CHECKPOINTS * PAY.driven), money / (laps * PAY.perLap));

/** `minutes` is 0 for a shift in which deliveries add time. */
export const shiftPay = (money: number, deliveries: number, minutes: number) => pay(deliveries / PAY.delivered, money / (minutes * PAY.perMinute || PAY.openEnded));
