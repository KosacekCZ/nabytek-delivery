import { expect, it } from 'vitest';
import { Packer, packKeys, Unpacker, unpackKeys } from '../src/net/codec.ts';

it('brings back every message as it was, whatever changes', () => {
  const packer = new Packer(), unpacker = new Unpacker(), pick = (n: number) => Math.floor(Math.random() * n);
  const values = [0, -1, 7, 1.5, -(2 ** 40), 1e300, true, false, null, 'dovážka', [], [1, 2], [1, 'a'], {}, { a: 1, b: [2] }, { b: 1, a: 1 }];
  for (let i = 0; i < 3000; i++) {
    const message: Record<string, unknown> = { k: i * 3, c: [[i * 5, pick(9), values[pick(values.length)]], [i, 5 - i, pick(3) > 0]] };
    if (pick(2)) message.offers = Array.from({ length: pick(4) }, () => ({ spot: pick(5), load: Array(pick(3)).fill(1) }));
    if (pick(3) === 0) message.couriers = [{ order: pick(2) ? null : { left: 900 - i, condition: 0.9 }, tips: i }];
    if (pick(3) === 0) message.e = [{ type: 'smash', car: 1 }];
    if (pick(3) === 0) message.traffic = [pick(80), pick(900) - 450];
    if (pick(5) === 0) message.sales = values[pick(values.length)];
    expect(unpacker.unpack(packer.pack(message))).toEqual(message);
  }
});

it('sends next to nothing while values change steadily', () => {
  const packer = new Packer();
  let size = 0;
  for (let i = 0; i < 5; i++) size = packer.pack({ k: i * 3, c: Array.from({ length: 4 }, () => Array.from({ length: 30 }, (_, n) => n * i)) }).length;
  expect(size).toBeLessThan(6);
});

it('refuses a key it would have dropped', () => {
  expect(() => new Packer().pack({ t: 'snap', novelty: 1 })).toThrow('novelty');
});

it('packs keys in runs, and limits what comes out', () => {
  for (const [n, k] of [[1, [5, 5, 5]], [127, [1, 2]], [128, [0]], [70000, [9, 9, 63, 0]]] as [number, number[]][]) expect(unpackKeys(packKeys(n, k), 120)).toEqual({ n, k });
  expect(unpackKeys(packKeys(1, Array(400).fill(3)), 120)?.k).toHaveLength(120);
  expect(unpackKeys(Uint8Array.of(123, 1), 120)).toBeNull();
});
