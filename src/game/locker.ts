import { CAR_SPECS } from '../sim/config.ts';
import { cleanGear, cosmetic, CRATE_PRICE, draw, REFUND, type Cosmetic, type Gear, type Kind, type RarityId } from './cosmetics.ts';

const KEY = 'coral-circuit.locker', DEVICE_KEY = 'coral-circuit.device';
/** Money from before crates existed. */
const PAST = 'past';
/** What a crate cost at first. Those opened then stay at that price. */
const FIRST_PRICE = 20000;
/** What a duplicate paid back at first, as a share of the price. Crates opened then keep that too. */
const FIRST_REFUND: Record<RarityId, number> = { common: 0.2, uncommon: 0.3, rare: 0.5, super: 1 };
const TAG = 7, ENTRY = TAG + 2;

/**
 * Money and crates of one player. `earned` counts money per device and `opened` lists every crate ever opened, as
 * 7 random characters, its tag, and the item's id. `paid` lists tags by the price of the crate, leaving out those at the
 * first price, so a new price never changes what older crates cost. `half` lists the tags of crates whose duplicates pay
 * back `REFUND`, the others are at the first shares. `vans` holds what was paid for each unlocked van. All of these only grow, so merging two copies takes the higher counts and all
 * crates: nothing is lost, and nothing counts twice. The balance and the items owned follow from them.
 */
export interface LockerData { owner: string; earned: Record<string, number>; opened: string[]; paid: Record<string, string[]>; half: string[]; vans: Record<string, number>; gear: Gear }
export interface Opening { item: Cosmetic; /** Money back if the player had it already, or 0. */ refund: number }

const EMPTY = (): LockerData => ({ owner: '', earned: {}, opened: [], paid: {}, half: [], vans: {}, gear: {} });
const randomText = (n: number) => [...crypto.getRandomValues(new Uint8Array(n))].map((b) => (b % 36).toString(36)).join('');
/** A fair number from 0 up to 1. */
const roll = () => crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32;
const refundFor = (item: Cosmetic, price: number, half: boolean) => Math.round((half ? REFUND : FIRST_REFUND[item.rarity]) * price);
const sum = (amounts: Record<string, number>) => Object.values(amounts).reduce((a, b) => a + b, 0);

/** Checks data from storage or from a pasted code. Crates with items this version does not know are kept. */
function parse(input: unknown): LockerData {
  const { owner, earned, opened, paid, half, vans, gear } = (input ?? {}) as Record<string, unknown>, data = EMPTY();
  if (typeof owner === 'string') data.owner = owner;
  for (const [device, money] of Object.entries((typeof earned === 'object' && earned) || {}).slice(0, 100)) {
    if (/^[a-z0-9]{4,8}$/.test(device) && Number.isSafeInteger(money) && money > 0 && money < 1e12) data.earned[device] = money;
  }
  const list = typeof opened === 'string' ? opened.match(/.{1,9}/g) ?? [] : [];
  data.opened = [...new Map(list.filter((e) => /^[a-z0-9]{9}$/.test(e)).map((e) => [e.slice(0, TAG), e])).values()];
  const tags = new Set(data.opened.map(tagOf));
  for (const [price, list] of Object.entries((typeof paid === 'object' && paid) || {}).slice(0, 20)) {
    if (/^[1-9]\d{3,6}$/.test(price) && typeof list === 'string') data.paid[price] = [...new Set(list.match(/.{7}/g))].filter((t) => tags.has(t));
  }
  if (typeof half === 'string') data.half = [...new Set(half.match(/.{7}/g))].filter((t) => tags.has(t));
  for (const [van, price] of Object.entries((typeof vans === 'object' && vans) || {}).slice(0, 20)) {
    if (/^[a-z0-9]{1,16}$/.test(van) && Number.isSafeInteger(price) && price > 0 && price < 1e7) data.vans[van] = price;
  }
  const ids = new Set(data.opened.map(itemOf));
  data.gear = cleanGear(gear, (id) => ids.has(id));
  return data;
}
const tagOf = (entry: string) => entry.slice(0, TAG);
const itemOf = (entry: string) => entry.slice(TAG, ENTRY);
const pack = (d: LockerData) => ({ ...d, opened: d.opened.join(''), half: d.half.join(''), paid: Object.fromEntries(Object.entries(d.paid).map(([price, tags]) => [price, tags.join('')])) });

function merge(a: LockerData, b: LockerData): LockerData {
  const earned = { ...a.earned };
  for (const [device, money] of Object.entries(b.earned)) earned[device] = Math.max(earned[device] ?? 0, money);
  const tags = new Set(a.opened.map(tagOf)), paid = { ...a.paid };
  for (const [price, list] of Object.entries(b.paid)) paid[price] = [...new Set([...(paid[price] ?? []), ...list])];
  // A van bought on two devices is paid for once.
  const vans = { ...a.vans };
  for (const [van, price] of Object.entries(b.vans)) vans[van] = Math.min(vans[van] ?? price, price);
  return { owner: a.owner || b.owner, earned, opened: [...a.opened, ...b.opened.filter((e) => !tags.has(tagOf(e)))], paid, half: [...new Set([...a.half, ...b.half])], vans, gear: { ...b.gear, ...a.gear } };
}

/** What a player has: saved in this browser beside the profile, and moved with its code. */
export class Locker {
  data = EMPTY();
  private device = '';

  constructor() {
    try { this.device = localStorage.getItem(DEVICE_KEY) ?? ''; } catch { /* storage blocked */ }
    if (!/^[a-z0-9]{8}$/.test(this.device)) {
      this.device = randomText(8);
      try { localStorage.setItem(DEVICE_KEY, this.device); } catch { /* storage blocked */ }
    }
    this.sync();
  }

  /** Read what another tab may have saved since. Call before every change. */
  sync() {
    try {
      const saved = localStorage.getItem(KEY);
      if (saved) this.data = parse(JSON.parse(saved));
    } catch { /* storage blocked or corrupt */ }
  }

  get total() { return sum(this.data.earned); }

  get balance() {
    const { opened, paid } = this.data, prices = new Map(Object.entries(paid).flatMap(([price, tags]) => tags.map((t) => [t, Number(price)] as const))), seen = new Set<string>(), half = new Set(this.data.half);
    let money = this.total - sum(this.data.vans);
    // Cheapest and oldest terms first, so that which of two equal items counts as the duplicate does not depend on their order here.
    for (const [id, price, halved] of opened.map((e) => [itemOf(e), prices.get(tagOf(e)) ?? FIRST_PRICE, half.has(tagOf(e))] as const).sort((a, b) => a[1] - b[1] || Number(a[2]) - Number(b[2]))) {
      const item = cosmetic(id);
      money -= price;
      if (seen.has(id) && item) money += refundFor(item, price, halved);
      seen.add(id);
    }
    return Math.max(0, money);
  }

  owns(id: string) { return this.data.opened.some((e) => itemOf(e) === id); }
  hasVan(id: string) { return Object.hasOwn(this.data.vans, id) || CAR_SPECS.some((c) => c.id === id && !c.price); }
  get crates() { return this.data.opened.length; }

  earn(money: number) {
    if (!(money > 0)) return;
    this.sync();
    const { earned } = this.data;
    this.save({ ...this.data, earned: { ...earned, [this.device]: (earned[this.device] ?? 0) + Math.round(money) } });
  }

  /** Buy a crate and open it. It is saved at once, so closing the page during the animation loses nothing. Null if it costs too much. */
  open(): Opening | null {
    this.sync();
    if (this.balance < CRATE_PRICE) return null;
    const item = draw(roll(), roll()), refund = this.owns(item.id) ? refundFor(item, CRATE_PRICE, true) : 0, tag = randomText(TAG), { opened, paid, half } = this.data;
    this.save({ ...this.data, opened: [...opened, tag + item.id], half: [...half, tag], paid: { ...paid, [CRATE_PRICE]: [...(paid[CRATE_PRICE] ?? []), tag] } });
    return { item, refund };
  }

  /** Unlock a van for good. False if it costs too much. */
  buyVan(id: string) {
    this.sync();
    if (this.hasVan(id)) return true;
    const van = CAR_SPECS.find((c) => c.id === id);
    if (!van || this.balance < van.price) return false;
    this.save({ ...this.data, vans: { ...this.data.vans, [id]: van.price } });
    return true;
  }

  /** Put an item on, or take that kind off with null. */
  wear(kind: Kind, id: string | null) {
    this.sync();
    const gear = { ...this.data.gear };
    if (id && this.owns(id) && cosmetic(id)?.kind === kind) gear[kind] = id;
    else delete gear[kind];
    this.save({ ...this.data, gear });
  }

  /**
   * Tie this to the player `owner`, whose totals say `money`. Whatever the totals have on top was earned before
   * there were crates, or in an older version of the page since.
   */
  adopt(owner: string, money: number) {
    this.sync();
    const mine = this.data.owner && this.data.owner !== owner ? EMPTY() : this.data, missing = money - sum(mine.earned);
    if (mine.owner === owner && missing <= 0) return;
    const key = mine.owner === owner ? this.device : PAST;
    this.save({ ...mine, owner, earned: missing > 0 ? { ...mine.earned, [key]: (mine.earned[key] ?? 0) + missing } : mine.earned });
  }

  toCode() {
    const { owner: _, ...rest } = pack(this.data);
    return rest;
  }

  /** Take over from a code for player `owner`, whose totals say `money`. Another player's things here are replaced. */
  take(owner: string, code: unknown, money: number) {
    this.sync();
    let theirs = parse(code);
    // A code from before crates.
    if (!Object.keys(theirs.earned).length && money > 0) theirs = { ...theirs, earned: { [PAST]: money } };
    const same = !this.data.owner || this.data.owner === owner;
    this.save({ ...(same ? merge(this.data, theirs) : theirs), owner });
  }

  private save(data: LockerData) {
    this.data = data;
    try { localStorage.setItem(KEY, JSON.stringify(pack(data))); } catch { /* storage blocked: lasts until the page closes */ }
  }
}
