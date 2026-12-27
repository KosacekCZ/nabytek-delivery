import { beforeEach, expect, test, vi } from 'vitest';
import { cleanName, PlayerProfile } from '../src/game/profile.ts';
import { bestEarnings, saveEarnings, saveShift } from '../src/game/records.ts';

/** A browser with nothing stored in it. */
const freshDevice = () => {
  const items = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (k: string) => items.get(k) ?? null, setItem: (k: string, v: string) => void items.set(k, v) });
};
beforeEach(freshDevice);
const encode = (data: unknown) => `NABYTEK1-${Buffer.from(JSON.stringify(data)).toString('base64url')}`;

test('names', () => {
  expect(cleanName('  Mikoláš   P. ')).toBe('Mikoláš P.');
  for (const bad of ['', 'a', '<b>x</b>', 'x'.repeat(15), 'a\u202eb', '😀😀', 5, null]) expect(cleanName(bad)).toBeNull();
});

test('a profile survives a reload and counts games', () => {
  const p = new PlayerProfile();
  p.add({ races: 1 }); // no profile yet
  expect(p.data).toBeNull();
  expect(p.rename('!')).toBe(false);
  expect(p.rename('Žofie')).toBe(true);
  p.add({ races: 1, wins: 1, money: 5000 });
  p.add({ races: 1, money: 100 });
  const { id } = p.data!;
  p.rename('Žofka');
  expect(new PlayerProfile().data).toEqual({ id, name: 'Žofka', stats: { races: 2, wins: 1, shifts: 0, deliveries: 0, pieces: 0, money: 5100 } });
});

test('a name from the first version with rooms is kept', () => {
  localStorage.setItem('coral-circuit.name', 'Eva');
  const { id } = new PlayerProfile().data!;
  expect(new PlayerProfile().data).toMatchObject({ id, name: 'Eva' });
});

test('a code moves the player and keeps the better records', () => {
  const a = new PlayerProfile();
  a.rename('Žofie');
  a.add({ shifts: 3, money: 900 });
  saveEarnings('praha', 1, 7000);
  saveEarnings('brno', 2, 100);
  saveShift('ostrava', 3, { name: 'Žofie', color: 255, money: 4000 });
  const code = a.code();

  freshDevice();
  saveEarnings('praha', 1, 50);
  saveEarnings('brno', 2, 8000);
  saveShift('ostrava', 3, { name: 'Dan', color: 1, money: 5000 });
  const b = new PlayerProfile();
  b.use(PlayerProfile.read(` ${code.slice(0, 30)}\n${code.slice(30)} `)!);
  expect(b.data).toEqual(a.data);
  expect(bestEarnings('praha', 1)).toBe(7000);
  expect(bestEarnings('brno', 2)).toBe(8000);
  b.use(PlayerProfile.read(code)!); // twice adds nothing
  expect(saveShift('ostrava', 3, { name: '', color: 0, money: 0 }).top.map((s) => s.name)).toEqual(['Dan', 'Žofie']);

  b.add({ shifts: 1 });
  b.use(PlayerProfile.read(code)!); // an old backup of the same player
  expect(b.data!.stats.shifts).toBe(4);
});

test('bad codes are refused, and bad parts of one ignored', () => {
  const p = new PlayerProfile();
  p.rename('Dan');
  for (const bad of ['', 'hello', 'NABYTEK1-', p.code().slice(0, -9), encode({ id: 'x', name: 'Dan' }), encode({ id: p.data!.id, name: '<img>' })]) expect(PlayerProfile.read(bad)).toBeNull();
  const found = PlayerProfile.read(encode({
    id: '0123456789abcdef', name: 'Eva', stats: { races: -5, money: 'lots', wins: 1.5, extra: 1 },
    records: { races: [['praha', 1, 1e300], ['paris', 1, 5], ['praha', 99, 5], null], shifts: [['praha', 3, [{ name: 'x', color: 'red', money: 5 }, null]], 7] },
  }))!;
  p.use(found);
  expect(p.data!.stats).toEqual({ races: 0, wins: 0, shifts: 0, deliveries: 0, pieces: 0, money: 0 });
  expect(bestEarnings('praha', 1)).toBeNull();
});

test('race records from when furniture sold for its full price are worth what it sells for now', () => {
  localStorage.setItem('coral-circuit.earned.praha.1', '130000');
  expect(bestEarnings('praha', 1)).toBe(78000);
  saveEarnings('praha', 1, 80000);
  expect(bestEarnings('praha', 1)).toBe(80000);
  const code = (records: object) => PlayerProfile.read(`NABYTEK1-${Buffer.from(JSON.stringify({ id: '0123456789abcdef', name: 'Eva', stats: {}, records })).toString('base64url')}`)!;
  new PlayerProfile().use(code({ races: [['praha', 1, 131000], ['brno', 2, 200000]] }));
  expect(bestEarnings('praha', 1)).toBe(80000);
  expect(bestEarnings('brno', 2)).toBe(120000);
  new PlayerProfile().use(code({ sales: [['brno', 2, 150000]] }));
  expect(bestEarnings('brno', 2)).toBe(150000);
});
