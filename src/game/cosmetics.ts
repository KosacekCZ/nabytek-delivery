/** Everything a crate can hold. Items are only for show and never change how a vehicle drives. */
export const CRATE_PRICE = 50000;
/** Share of the crate's price paid back for an item already owned. */
export const REFUND = 0.5;

export type Kind = 'paint' | 'rim' | 'flame' | 'trail' | 'car' | 'hat' | 'glasses';
export interface Rarity { name: string; color: number; chance: number }
/** Chances are in percent and add up to 100. */
export const RARITIES = {
  common: { name: 'Common', color: 0x98a2b3, chance: 55 },
  uncommon: { name: 'Uncommon', color: 0x19c37d, chance: 25 },
  rare: { name: 'Rare', color: 0x3b82f6, chance: 15 },
  super: { name: 'Super rare', color: 0xffc928, chance: 5 },
} satisfies Record<string, Rarity>;
export type RarityId = keyof typeof RARITIES;

/** `value` is a colour, or null for a rainbow. `model` names a rim style, a car body, a hat or glasses. */
export interface Cosmetic { id: string; kind: Kind; name: string; rarity: RarityId; value: number | null; model: string }

export const KINDS: Record<Kind, { title: string; letter: string; rarity: RarityId }> = {
  car: { title: 'Special vehicles', letter: 's', rarity: 'super' },
  paint: { title: 'Colours', letter: 'c', rarity: 'common' },
  rim: { title: 'Rims', letter: 'r', rarity: 'uncommon' },
  flame: { title: 'Nitro flames', letter: 'f', rarity: 'rare' },
  trail: { title: 'Trails', letter: 't', rarity: 'rare' },
  hat: { title: 'Hats', letter: 'h', rarity: 'uncommon' },
  glasses: { title: 'Glasses', letter: 'g', rarity: 'uncommon' },
};

type Row = [name: string, value: number | null, model?: string];
/** An item's id is its place in these lists, and is saved in players' browsers. Add at the end, never reorder or remove. */
const LISTS: Record<Kind, Row[]> = {
  car: [
    ['Mikovo auto 1', 0xc4101c, 'mikovo1'], ['Mikovo auto 2', 0xf1f3f4, 'mikovo2'], ['Mikovo auto 3', 0x0d4a35, 'mikovo3'],
    ['Mikovo auto 4', 0x04807a, 'mikovo4'], ['Karkulka', 0xb4bac1, 'karkulka'], ['Samovo Milf grade BMW', 0xa9aeb5, 'samovo'],
  ],
  paint: [
    ['Mint', 0x8fe3c0], ['Lime', 0xa4d81e], ['Forest', 0x1f6b3a], ['Olive', 0x7a7d2b], ['Sky', 0x7cc4f5], ['Cyan', 0x10c4e0], ['Navy', 0x16285e], ['Violet', 0x6d3bd6],
    ['Lavender', 0xb9a2ee], ['Magenta', 0xd01c8b], ['Burgundy', 0x7b1230], ['Coral', 0xff7f6b], ['Sand', 0xd9bf8c], ['Chocolate', 0x5a3522], ['Gold', 0xd8a520], ['Silver', 0xaab2bd],
  ],
  rim: [
    ['Steel', null, 'steel'], ['Turbine', null, 'turbine'], ['Gold mesh', null, 'mesh'], ['Star', null, 'star'],
    ['Twin spoke', null, 'twin'], ['Deep dish', null, 'dish'], ['Three blade', null, 'blade'], ['Round table', null, 'table'],
  ],
  flame: [
    ['Red', 0xff1f1f], ['Ember', 0xff5a14], ['Amber', 0xffa000], ['Yellow', 0xffe600], ['Lime', 0xa8ff00], ['Green', 0x1fe03a], ['Emerald', 0x00d890], ['Turquoise', 0x00e0d0],
    ['Azure', 0x1a9cff], ['Blue', 0x2448ff], ['Indigo', 0x5a28ff], ['Violet', 0x9a2cff], ['Magenta', 0xf01cff], ['Pink', 0xff4fa8], ['Rose', 0xff8f9c], ['White', 0xf4f8ff],
  ],
  trail: [['Red', 0xff2d2d], ['Orange', 0xff8a1c], ['Gold', 0xffd21c], ['Lime', 0x8df01c], ['Cyan', 0x1ce4f0], ['Blue', 0x2f6bff], ['Violet', 0xa03cff], ['Rainbow', null]],
  hat: [
    ['Courier cap', null, 'cap'], ['Bobble hat', null, 'bobble'], ['Hard hat', null, 'hardhat'], ['Cowboy hat', null, 'cowboy'],
    ['Top hat', null, 'tophat'], ['Crown', null, 'crown'], ['Traffic cone', null, 'cone'], ['Lampshade', null, 'lampshade'],
    ['Umbrella hat', null, 'umbrella'],
  ],
  glasses: [
    ['Aviators', null, 'aviator'], ['Round glasses', null, 'round'], ['Thick frames', null, 'thick'], ['Hearts', null, 'heart'],
    ['Stars', null, 'star'], ['3D glasses', null, 'cinema'], ['Ski goggles', null, 'goggles'], ['Pixel shades', null, 'pixel'],
  ],
};

export const COSMETICS: Cosmetic[] = (Object.keys(KINDS) as Kind[]).flatMap((kind) => LISTS[kind].map(([name, value, model = ''], i) => (
  { id: KINDS[kind].letter + i.toString(36), kind, name, value, model, rarity: KINDS[kind].rarity })));
const byId = new Map(COSMETICS.map((c) => [c.id, c]));
export const cosmetic = (id: unknown) => byId.get(id as string);

/** The items worn, at most one of each kind, by id. */
export type Gear = Partial<Record<Kind, string>>;
export const worn = (gear: Gear | undefined, kind: Kind) => cosmetic(gear?.[kind]);

/** Keeps only what exists and passes `allowed`. */
export function cleanGear(input: unknown, allowed: (id: string) => boolean = () => true): Gear {
  const gear: Gear = {};
  for (const kind of Object.keys(KINDS) as Kind[]) {
    const id = (input as Gear | null | undefined)?.[kind];
    if (cosmetic(id)?.kind === kind && allowed(id!)) gear[kind] = id;
  }
  return gear;
}

/** The colour gear gives a vehicle: crate paint first, then a special vehicle's own. */
export const gearColor = (gear?: Gear) => (worn(gear, 'paint') ?? worn(gear, 'car'))?.value ?? undefined;

/** Draw an item: first how rare, then any one of that rarity. Both numbers are from 0 up to 1. */
export function draw(rarityRoll: number, itemRoll: number): Cosmetic {
  let left = rarityRoll * 100;
  const ids = Object.keys(RARITIES) as RarityId[], rarity = ids.find((r) => (left -= RARITIES[r].chance) < 0) ?? ids[0];
  const pool = COSMETICS.filter((c) => c.rarity === rarity);
  return pool[Math.floor(itemRoll * pool.length)];
}
