import { beforeEach, expect, test, vi } from 'vitest';
import { loadVolume, saveVolume } from '../src/game/volume.ts';

let items: Map<string, string>;
beforeEach(() => {
  items = new Map();
  vi.stubGlobal('localStorage', { getItem: (k: string) => items.get(k) ?? null, setItem: (k: string, v: string) => void items.set(k, v) });
});

test('volume is remembered', () => {
  expect(loadVolume()).toEqual({ music: 1, effects: 1, voices: 1 });
  saveVolume({ music: 0, effects: 0.35, voices: 0.5 });
  expect(loadVolume()).toEqual({ music: 0, effects: 0.35, voices: 0.5 });
});

test('music switched off in an older version stays off', () => {
  items.set('coral-circuit.music', 'off');
  expect(loadVolume()).toEqual({ music: 0, effects: 1, voices: 1 });
});

test('nonsense in storage is ignored', () => {
  items.set('coral-circuit.volume', '{"music":7,"effects":"loud"}');
  expect(loadVolume()).toEqual({ music: 1, effects: 1, voices: 1 });
  items.set('coral-circuit.volume', '{');
  expect(loadVolume()).toEqual({ music: 1, effects: 1, voices: 1 });
});
