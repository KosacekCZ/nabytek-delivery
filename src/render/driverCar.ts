import { worn } from '../game/cosmetics.ts';
import { CAR_SPECS } from '../sim/config.ts';
import type { Driver } from '../sim/world.ts';
import { CarModel } from './carModel.ts';

/** A driver's vehicle with the cosmetics they wear. A special vehicle only replaces the body. */
export function carFor(d: Driver, night = false) {
  const paint = worn(d.gear, 'paint') ?? worn(d.gear, 'car');
  return new CarModel(worn(d.gear, 'car')?.model ?? CAR_SPECS[d.model].id, d.color, d.look, d.name.replace(' (you)', ''), night,
    { paint: paint?.value ?? undefined, rim: worn(d.gear, 'rim')?.model, flame: worn(d.gear, 'flame')?.value ?? undefined });
}
