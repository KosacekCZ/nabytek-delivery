import { beforeEach, expect, test, vi } from 'vitest';
import { cleanGear, COSMETICS, CRATE_PRICE, draw, KINDS, RARITIES, type Kind } from '../src/game/cosmetics.ts';
import { PlayerProfile } from '../src/game/profile.ts';

type Store = Map<string, string>;
/** Switch to the browser of one device, new unless given. */
const device = (items: Store = new Map()) => {
  vi.stubGlobal('localStorage', { getItem: (k: string) => items.get(k) ?? null, setItem: (k: string, v: string) => void items.set(k, v) });
  return items;
};
beforeEach(() => void device());
const named = (money = 0) => {
  const p = new PlayerProfile();
  p.rename('Eva');
  if (money) p.add({ money });
  return p;
};
/** What the opened crates should have left. */
const expected = (p: PlayerProfile, openings: { refund: number }[]) => p.locker.total - openings.length * CRATE_PRICE + openings.reduce((s, o) => s + o.refund, 0);
const things = (p: PlayerProfile) => ({ balance: p.locker.balance, opened: [...p.locker.data.opened].sort() });

test('the catalogue is what was ordered', () => {
  const count = (kind: Kind) => COSMETICS.filter((c) => c.kind === kind).length;
  expect((Object.keys(KINDS) as Kind[]).map((k) => [k, count(k)])).toEqual([['car', 6], ['paint', 16], ['rim', 8], ['flame', 16], ['trail', 8], ['hat', 9], ['glasses', 8]]);
  expect(new Set(COSMETICS.map((c) => c.id)).size).toBe(COSMETICS.length);
  expect(Object.values(RARITIES).reduce((s, r) => s + r.chance, 0)).toBe(100);
});

test('draws follow the chances, and every item can come up', () => {
  const n = 1000, seen = new Map<string, number>(), rare = new Map<string, number>();
  for (let i = 0; i < n; i++) for (let j = 0; j < 48; j++) {
    const c = draw((i + 0.5) / n, (j + 0.5) / 48);
    seen.set(c.id, 1);
    rare.set(c.rarity, (rare.get(c.rarity) ?? 0) + 1 / 48 / n);
  }
  expect(seen.size).toBe(COSMETICS.length);
  for (const [id, r] of Object.entries(RARITIES)) expect(rare.get(id)! * 100).toBeCloseTo(r.chance);
  draw(0.9999999999, 0.9999999999);
});

test('money is kept without a name, and follows once there is one', () => {
  const p = new PlayerProfile();
  p.add({ races: 1, money: 25000 });
  expect(new PlayerProfile().locker.balance).toBe(25000);
  p.rename('Eva');
  expect(p.data!.stats.money).toBe(25000);
  expect(new PlayerProfile().locker.balance).toBe(25000);
});

test('money earned before there were crates counts, once', () => {
  localStorage.setItem('coral-circuit.profile', JSON.stringify({ id: '0123456789abcdef', name: 'Eva', stats: { races: 3, money: 90000 } }));
  for (let i = 0; i < 3; i++) expect(new PlayerProfile().locker.balance).toBe(90000);
  const p = new PlayerProfile();
  p.locker.open();
  p.add({ money: 100 });
  expect(new PlayerProfile().locker.total).toBe(90100);
});

test('crates cost money, pay back duplicates and survive a reload', () => {
  const p = named(CRATE_PRICE - 1);
  expect(p.locker.open()).toBeNull();
  p.add({ money: 60 * CRATE_PRICE });
  const openings = Array.from({ length: 60 }, () => p.locker.open()!), had = new Set<string>();
  for (const { item, refund } of openings) {
    expect(refund).toBe(had.has(item.id) ? CRATE_PRICE / 2 : 0);
    had.add(item.id);
  }
  expect(p.locker.balance).toBe(expected(p, openings));
  expect(things(new PlayerProfile())).toEqual(things(p));
});

test('an old code brings back neither spent money nor a second crate', () => {
  const p = named(5 * CRATE_PRICE), before = p.code();
  p.locker.open();
  p.locker.open();
  const now = things(p);
  p.use(PlayerProfile.read(before)!);
  expect(things(p)).toEqual(now);
  p.use(PlayerProfile.read(p.code())!);
  expect(things(p)).toEqual(now);
});

test('crates opened at the first price keep it', () => {
  // As saved by the first version: 100 000 earned, three crates at 20 000, one of them a second pair of the same rims.
  const old = { earned: { abcdefgh: 100000 }, opened: 'aaaaaaar0bbbbbbbr0cccccccc1', gear: { rim: 'r0' } };
  const id = '0123456789abcdef', profile = { id, name: 'Eva', stats: { money: 100000 } };
  localStorage.setItem('coral-circuit.profile', JSON.stringify(profile));
  localStorage.setItem('coral-circuit.locker', JSON.stringify({ owner: id, ...old }));
  const p = new PlayerProfile();
  expect(p.locker.balance).toBe(46000);
  p.add({ money: 1e6 });
  const more = Array.from({ length: 8 }, () => p.locker.open()!), left = 1046000 - 8 * CRATE_PRICE + more.reduce((s, o) => s + o.refund, 0);
  expect(p.locker.balance).toBe(left);
  expect(new PlayerProfile().locker.balance).toBe(left);
  // The order in which copies meet makes no difference.
  const code = p.code(), oldCode = `NABYTEK1-${Buffer.from(JSON.stringify({ ...profile, locker: old })).toString('base64url')}`;
  for (const codes of [[code, oldCode], [oldCode, code]]) {
    device();
    const q = new PlayerProfile();
    for (const c of codes) q.use(PlayerProfile.read(c)!);
    expect(q.locker.balance).toBe(left);
  }
});

test('duplicates found before the refund was a flat half keep theirs', () => {
  // At 50 000 each: a colour twice, a special vehicle three times. The last one is from now on.
  const old = ['aaaaaaac0', 'bbbbbbbc0', 'cccccccs0', 'ddddddds0'], tags = old.map((e) => e.slice(0, 7));
  const saved = { earned: { abcdefgh: 1000000 }, opened: old.join(''), paid: { 50000: tags.join('') }, gear: {} };
  const load = (locker: object) => {
    device();
    localStorage.setItem('coral-circuit.locker', JSON.stringify(locker));
    return new PlayerProfile().locker;
  };
  expect(load(saved).balance).toBe(1000000 - 4 * 50000 + 10000 + 50000);
  for (const opened of [[...old, 'eeeeeees0'], ['eeeeeees0', ...old]]) {
    const locker = load({ ...saved, opened: opened.join(''), paid: { 50000: [...tags, 'eeeeeee'].join('') }, half: 'eeeeeee' });
    expect(locker.balance).toBe(1000000 - 5 * 50000 + 10000 + 50000 + 25000);
  }
});

test('two devices used side by side add up', () => {
  const a = device(), one = named(3 * CRATE_PRICE);
  one.locker.open();
  const start = one.code(), b = device(), two = new PlayerProfile();
  two.use(PlayerProfile.read(start)!);
  expect(things(two)).toEqual(things(one));
  two.add({ money: 7000 });
  two.locker.open();
  const fromTwo = two.code();
  device(a);
  one.add({ money: 500 });
  one.locker.open();
  one.use(PlayerProfile.read(fromTwo)!);
  expect(one.locker.total).toBe(3 * CRATE_PRICE + 7500);
  expect(one.data!.stats.money).toBe(one.locker.total);
  expect(one.locker.crates).toBe(3);
  const fromOne = one.code();
  device(b);
  two.use(PlayerProfile.read(fromOne)!);
  expect(things(two)).toEqual(things(one));
});

test('two tabs do not undo each other', () => {
  const one = named(2 * CRATE_PRICE), two = new PlayerProfile();
  one.locker.open();
  two.add({ races: 1, money: 10 });
  expect(two.locker.crates).toBe(1);
  one.locker.open();
  one.locker.sync();
  expect(new PlayerProfile().locker.crates).toBe(2);
  expect(new PlayerProfile().data!.stats).toMatchObject({ races: 1, money: 2 * CRATE_PRICE + 10 });
});

test("another player's code replaces everything here", () => {
  const other = named(CRATE_PRICE);
  other.locker.open();
  const code = other.code();
  device();
  const p = named(9 * CRATE_PRICE);
  p.use(PlayerProfile.read(code)!);
  expect(things(p)).toEqual(things(other));
  expect(things(new PlayerProfile())).toEqual(things(other));
});

test('a code from before there were crates still works', () => {
  const p = new PlayerProfile();
  p.use(PlayerProfile.read(`NABYTEK1-${Buffer.from(JSON.stringify({ id: '0123456789abcdef', name: 'Eva', stats: { money: 30000 } })).toString('base64url')}`)!);
  expect(p.locker.balance).toBe(30000);
});

test('only items a player owns can be worn', () => {
  const p = named(CRATE_PRICE), { item } = p.locker.open()!, other = COSMETICS.find((c) => c.kind === item.kind && c.id !== item.id)!;
  p.locker.wear(item.kind, other.id);
  expect(p.locker.data.gear).toEqual({});
  p.locker.wear(item.kind, item.id);
  expect(new PlayerProfile().locker.data.gear).toEqual({ [item.kind]: item.id });
  p.locker.wear(item.kind, null);
  expect(new PlayerProfile().locker.data.gear).toEqual({});
  expect(cleanGear({ paint: 'r0', rim: 'r0', flame: '<b>', trail: 5, extra: 'c0' })).toEqual({ rim: 'r0' });
  expect(cleanGear(null)).toEqual({});
});

test('vans are unlocked once, for good, and only with enough money', () => {
  const p = named(49999), { locker } = p;
  expect(['courier', 'hauler', 'camper', 'scout', 'tank'].map((id) => locker.hasVan(id))).toEqual([true, false, false, false, false]);
  expect(locker.buyVan('hauler')).toBe(false);
  expect(locker.buyVan('tank')).toBe(false);
  p.add({ money: 70001 });
  const before = p.code();
  expect(locker.buyVan('courier')).toBe(true);
  expect(locker.balance).toBe(120000);
  for (let i = 0; i < 2; i++) expect(locker.buyVan('hauler')).toBe(true);
  expect(locker.balance).toBe(70000);
  expect(new PlayerProfile().locker.hasVan('hauler')).toBe(true);
  p.use(PlayerProfile.read(before)!);
  expect([locker.hasVan('hauler'), locker.balance]).toEqual([true, 70000]);
  const a = p.code();
  // The same van bought on another device is paid for once.
  device();
  const q = new PlayerProfile();
  q.use(PlayerProfile.read(before)!);
  expect(q.locker.hasVan('hauler')).toBe(false);
  q.locker.buyVan('hauler');
  q.locker.buyVan('scout');
  q.use(PlayerProfile.read(a)!);
  expect([q.locker.hasVan('hauler'), q.locker.hasVan('scout'), q.locker.balance]).toEqual([true, true, 20000]);
});

test('nonsense in a code is ignored', () => {
  const p = new PlayerProfile();
  p.use(PlayerProfile.read(`NABYTEK1-${Buffer.from(JSON.stringify({
    id: '0123456789abcdef', name: 'Eva', stats: {}, locker: { owner: 5, earned: { aaaa: -5, bbbb: 1e300, '<x>': 9, cccc: 70 }, opened: 'abcdefgzz!!', gear: { rim: 'r0' } },
  })).toString('base64url')}`)!);
  expect(p.locker.total).toBe(70);
  expect(p.locker.balance).toBe(0);
  expect(p.locker.data.gear).toEqual({});
});
