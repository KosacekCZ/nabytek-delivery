/**
 * Snapshots as few bytes as possible. Both ends remember the previous message, so this needs a channel that loses and
 * reorders nothing. A value that goes on changing as it did costs one bit, others only their distance from that guess.
 */

/** Top-level keys in a fixed order. Those in `FRESH` have nothing to do with their previous value. Add new keys here. */
const KEYS = ['k', 'r', 'over', 'c', 'i', 'a', 'ai', 'boxes', 'things', 'gone', 'laid', 'broken', 'pickups', 'couriers', 'offers', 'clock', 'issued', 'e', 'sales', 'smashed', 'traffic', 'struck', 'trams', 'mayhem', 'police', 'parked', 'sinking', 'goods', 'city'];
const FRESH = new Set(['e', 'boxes', 'things', 'gone', 'broken', 'sales', 'smashed', 'traffic', 'struck']);

class BitWriter {
  private bytes: number[] = [];
  private used = 0;

  bit(b: boolean) {
    if (this.used % 8 === 0) this.bytes.push(0);
    if (b) this.bytes[this.bytes.length - 1] |= 1 << this.used % 8;
    this.used++;
  }
  /** Groups of three bits, each followed by whether there are more. */
  uint(n: number) {
    do {
      for (let i = 0; i < 3; i++) this.bit(Math.floor(n / 2 ** i) % 2 === 1);
      n = Math.floor(n / 8);
      this.bit(n > 0);
    } while (n > 0);
  }
  int(n: number) { this.uint(n < 0 ? -n * 2 - 1 : n * 2); }
  text(s: string) {
    const bytes = new TextEncoder().encode(s);
    this.uint(bytes.length);
    for (const b of bytes) for (let i = 0; i < 8; i++) this.bit((b >> i & 1) === 1);
  }
  done() { return Uint8Array.from(this.bytes); }
}

class BitReader {
  private at = 0;
  constructor(private bytes: Uint8Array) {}

  bit() {
    if (this.at >= this.bytes.length * 8) throw new Error('Message too short');
    const b = this.bytes[this.at >> 3] >> this.at % 8 & 1;
    this.at++;
    return b === 1;
  }
  uint() {
    let n = 0, unit = 1;
    do {
      for (let i = 0; i < 3; i++, unit *= 2) if (this.bit()) n += unit;
    } while (this.bit());
    return n;
  }
  int() { const n = this.uint(); return n % 2 ? -(n + 1) / 2 : n / 2; }
  text() {
    const bytes = new Uint8Array(this.uint());
    for (let k = 0; k < bytes.length; k++) for (let i = 0; i < 8; i++) if (this.bit()) bytes[k] |= 1 << i;
    return new TextDecoder().decode(bytes);
  }
}

/** What both ends know about one value: its parts, or for a number how it last changed. */
interface Memory { value?: unknown; step: number; parts: Memory[]; keys: string[] | null }
const blank = (): Memory => ({ step: 0, parts: [], keys: null });

type Kind = 'int' | 'list' | 'object' | 'other';
const isInt = (v: unknown): v is number => Number.isSafeInteger(v) && Math.abs(v as number) < 2 ** 50;
const kindOf = (v: unknown): Kind => (isInt(v) ? 'int' : Array.isArray(v) ? 'list' : v && typeof v === 'object' ? 'object' : 'other');

/** Keep `value` as the new starting point, in the same way at both ends. */
function remember(m: Memory, value: unknown) {
  const kind = kindOf(value);
  m.value = value;
  m.step = 0;
  m.keys = kind === 'object' ? Object.keys(value as object) : null;
  m.parts = kind === 'list' || kind === 'object' ? Object.values(value as object).map((v) => { const p = blank(); remember(p, v); return p; }) : [];
}

function sameShape(m: Memory, value: unknown) {
  const kind = kindOf(value);
  if (kind !== kindOf(m.value)) return false;
  if (kind === 'list') return (value as unknown[]).length === m.parts.length;
  if (kind !== 'object') return kind === 'int';
  const keys = Object.keys(value as object);
  return keys.length === m.keys!.length && keys.every((k, i) => k === m.keys![i]);
}

function writeWhole(w: BitWriter, value: unknown) {
  const ints = Array.isArray(value) && value.every(isInt);
  w.bit(ints);
  if (!ints) return w.text(JSON.stringify(value));
  w.uint(value.length);
  value.forEach((n) => w.int(n));
}
const readWhole = (r: BitReader): unknown => (r.bit() ? Array.from({ length: r.uint() }, () => r.int()) : JSON.parse(r.text()));

/** Whether every part is what the other end expects. */
function expected(m: Memory, value: unknown): boolean {
  if (!sameShape(m, value)) return kindOf(value) === 'other' && value === m.value;
  if (isInt(value)) return value === (m.value as number) + m.step;
  return Object.values(value as object).every((v, i) => expected(m.parts[i], v));
}

/** Move on as `expected` foresaw. */
function carryOn(m: Memory): unknown {
  if (isInt(m.value)) m.value += m.step;
  else if (Array.isArray(m.value)) m.value = m.parts.map(carryOn);
  else if (m.keys) m.value = Object.fromEntries(m.keys.map((k, i) => [k, carryOn(m.parts[i])]));
  return m.value;
}

function write(w: BitWriter, m: Memory, value: unknown) {
  const known = expected(m, value);
  w.bit(known);
  if (known) return void carryOn(m);
  const same = sameShape(m, value);
  w.bit(same);
  if (!same) {
    writeWhole(w, value);
    remember(m, value);
  } else if (isInt(value)) {
    w.int(value - (m.value as number) - m.step);
    m.step = value - (m.value as number);
    m.value = value;
  } else {
    Object.values(value as object).forEach((v, i) => write(w, m.parts[i], v));
    m.value = value;
  }
}

function read(r: BitReader, m: Memory): unknown {
  if (r.bit()) return carryOn(m);
  if (!r.bit()) remember(m, readWhole(r));
  else if (isInt(m.value)) {
    m.step += r.int();
    m.value += m.step;
  } else {
    const parts = m.parts.map((p) => read(r, p));
    m.value = m.keys ? Object.fromEntries(m.keys.map((k, i) => [k, parts[i]])) : parts;
  }
  return m.value;
}

/** The first byte of a message in this format. Text messages start with `{`. */
const MARK = 1;

export class Packer {
  private memory = KEYS.map(blank);

  pack(message: object): Uint8Array<ArrayBuffer> {
    const w = new BitWriter(), fields = message as Record<string, unknown>;
    for (const key in fields) if (key !== 't' && !KEYS.includes(key)) throw new Error(`"${key}" is missing from KEYS`);
    KEYS.forEach((key, i) => {
      const value = fields[key];
      w.bit(value !== undefined);
      if (value === undefined) return;
      if (FRESH.has(key)) writeWhole(w, value);
      else write(w, this.memory[i], value);
    });
    const body = w.done(), out = new Uint8Array(body.length + 1);
    out[0] = MARK;
    out.set(body, 1);
    return out;
  }
}

export class Unpacker {
  private memory = KEYS.map(blank);

  unpack(bytes: Uint8Array): Record<string, unknown> {
    if (bytes[0] !== MARK) throw new Error('Unknown format');
    const r = new BitReader(bytes.subarray(1)), fields: Record<string, unknown> = {};
    // The values are remembered here, so what comes out must not be changed: `apply` copies it.
    KEYS.forEach((key, i) => { if (r.bit()) fields[key] = FRESH.has(key) ? readWhole(r) : read(r, this.memory[i]); });
    return structuredClone(fields);
  }
}

/** Seven bits to a byte, each saying whether there are more. */
function pushNumber(out: number[], n: number) {
  for (; n >= 128; n = Math.floor(n / 128)) out.push(n % 128 + 128);
  out.push(n);
}

/** A guest's keys, from input number `n` on: runs of the same value. */
export function packKeys(n: number, keys: number[]): Uint8Array<ArrayBuffer> {
  const out = [MARK];
  pushNumber(out, n);
  for (let i = 0; i < keys.length;) {
    let run = 1;
    while (run < 255 && keys[i + run] === keys[i]) run++;
    pushNumber(out, keys[i]);
    out.push(run);
    i += run;
  }
  return Uint8Array.from(out);
}

/** Null if it is not such a message. Guests can send anything, so no more than `most` keys come out. */
export function unpackKeys(bytes: Uint8Array, most: number): { n: number; k: number[] } | null {
  let at = 1;
  const number = () => {
    let v = 0;
    for (let unit = 1, i = 0; i < 6 && at < bytes.length; unit *= 128, i++) {
      const b = bytes[at++];
      v += (b & 127) * unit;
      if (b < 128) return v;
    }
    return -1;
  };
  if (bytes[0] !== MARK) return null;
  const n = number(), k: number[] = [];
  if (n < 0) return null;
  while (at < bytes.length && k.length < most) {
    const key = number(), run = bytes[at++];
    if (key < 0 || run === undefined) break;
    for (let i = 0; i < run && k.length < most; i++) k.push(key);
  }
  return { n, k };
}
