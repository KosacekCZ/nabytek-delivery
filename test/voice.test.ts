import { beforeEach, expect, test, vi } from 'vitest';
import { refusal } from '../src/game/microphone.ts';
import { loadSettings, saveSettings } from '../src/game/settings.ts';
import type { Profile, Shared, ToGuest, ToHost } from '../src/net/protocol.ts';
import { GuestRoom, HostRoom, type Link } from '../src/net/room.ts';
import { EARSHOT, hear } from '../src/net/voice.ts';

test('voices fade with distance, up as well as along the ground', () => {
  const at = (x: number, y = 0) => hear({ x: 0, z: 0 }, 0, { x, y, z: 0 }).gain;
  expect(at(0)).toBe(1);
  expect(at(EARSHOT.full)).toBe(1);
  expect(at(60)).toBeLessThan(at(30));
  expect(at(EARSHOT.end)).toBe(0);
  expect(at(5000)).toBe(0);
  expect(at(0, EARSHOT.end)).toBe(0);
});

test('voices come from the side the player is on', () => {
  // Heading 0 looks along +z, which has +x on the left.
  expect(hear({ x: 0, z: 0 }, 0, { x: 30, z: 0 }).pan).toBeLessThan(-0.5);
  expect(hear({ x: 0, z: 0 }, Math.PI, { x: 30, z: 0 }).pan).toBeGreaterThan(0.5);
  expect(hear({ x: 0, z: 0 }, Math.PI / 2, { x: 30, z: 0 }).pan).toBeCloseTo(0);
  expect(hear({ x: 0, z: 0 }, 0, { x: 0, z: 0 }).pan).toBeCloseTo(0);
});

test('voice signals reach only the player they are for, and ids survive someone leaving', () => {
  vi.useFakeTimers();
  const shared = { game: 'race', map: 'praha', laps: 1, clock: 3, difficulty: 'easy' } as Shared, me = (name: string) => ({ name, look: 'x', color: 0, model: 0 }) as Profile;
  const host = new HostRoom('ABCDE', me('Host'), shared, (p) => p as Profile, () => {}), heard: unknown[] = [];
  host.onSignal = (from, s) => heard.push(['host', from, s.n]);
  const join = (name: string) => {
    const make = () => ({ onMessage: () => {}, onClose: () => {} }) as unknown as Link<never, never>, a = make() as unknown as Link<ToGuest, ToHost>, b = make() as unknown as Link<ToHost, ToGuest>;
    a.send = (m) => b.onMessage(m as never);
    b.send = (m) => a.onMessage(m as never);
    a.close = () => b.onClose();
    b.close = () => a.onClose();
    host.accept(a);
    const guest = new GuestRoom('ABCDE', me(name), b);
    guest.onSignal = (from, s) => heard.push([name, from, s.n]);
    return guest;
  };
  const one = join('One'), two = join('Two');
  expect(two.state!.ids).toEqual([0, 1, 2]);
  two.signal(1, { n: 1 });
  two.signal(0, { n: 2 });
  host.signal(2, { n: 3 });
  two.signal(9, { n: 4 });
  expect(heard).toEqual([['One', 2, 1], ['host', 2, 2], ['Two', 0, 3]]);
  one.close();
  expect(two.state).toMatchObject({ ids: [0, 2], you: 1 });
  host.close();
  vi.useRealTimers();
});

let items: Map<string, string>;
beforeEach(() => {
  items = new Map();
  vi.stubGlobal('localStorage', { getItem: (k: string) => items.get(k) ?? null, setItem: (k: string, v: string) => void items.set(k, v) });
});

test('settings are remembered, and nonsense in storage is ignored', () => {
  const usual = { clouds: true, mic: false, open: false, device: '' };
  expect(loadSettings()).toEqual(usual);
  saveSettings({ ...usual, clouds: false, mic: true });
  expect(loadSettings()).toEqual({ ...usual, clouds: false, mic: true });
  items.set('coral-circuit.settings', '{"clouds":"no","mic":1,"device":7}');
  expect(loadSettings()).toEqual(usual);
  items.set('coral-circuit.settings', '{');
  expect(loadSettings()).toEqual(usual);
});

test('each refusal of the microphone has its own explanation', () => {
  expect(refusal('NotAllowedError')).toBe('denied');
  expect(refusal('NotFoundError')).toBe('missing');
  expect(refusal('NotReadableError')).toBe('failed');
});
