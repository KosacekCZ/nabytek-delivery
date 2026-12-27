import { addRecords, allRecords } from './records.ts';

const KEY = 'coral-circuit.profile';
const PREFIX = 'NABYTEK1-';
/** What fits on the name tags and the standings. */
export const NAME_LENGTH = 14;

export interface Stats { races: number; wins: number; shifts: number; deliveries: number; pieces: number; money: number }
const NONE: Stats = { races: 0, wins: 0, shifts: 0, deliveries: 0, pieces: 0, money: 0 };
/** `id` tells two players with the same name apart. */
export interface ProfileData { id: string; name: string; stats: Stats }

/** A name fit to show, or null. Any alphabet, no control or layout-changing characters. */
export function cleanName(input: unknown): string | null {
  if (typeof input !== 'string') return null;
  const name = input.normalize('NFKC').trim().replace(/\s+/g, ' ');
  return /^[\p{L}\p{N}][\p{L}\p{M}\p{N} ._-]*$/u.test(name) && name.length >= 2 && name.length <= NAME_LENGTH ? name : null;
}

/** Checks data from storage or from a pasted code. */
function parse(data: unknown): ProfileData | null {
  const { id, name, stats } = (data ?? {}) as Partial<Record<keyof ProfileData, unknown>>, shown = cleanName(name);
  if (!shown || typeof id !== 'string' || !/^[0-9a-f]{16}$/.test(id)) return null;
  const count = (key: keyof Stats) => {
    const v = (stats as Partial<Stats> | undefined)?.[key];
    return Number.isSafeInteger(v) && v! > 0 ? v! : 0;
  };
  return { id, name: shown, stats: Object.fromEntries(Object.keys(NONE).map((k) => [k, count(k as keyof Stats)])) as unknown as Stats };
}

const toText = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
const toBytes = (text: string) => Uint8Array.from(atob(text.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0));

/** The player, kept in this browser only. Nothing here is sent anywhere. */
export class PlayerProfile {
  data: ProfileData | null = null;

  constructor() {
    try { this.data = parse(JSON.parse(localStorage.getItem(KEY) ?? 'null')); } catch { /* storage blocked or corrupt */ }
    if (this.data) return;
    // The first version with rooms kept only a name.
    try { this.rename(localStorage.getItem('coral-circuit.name') ?? ''); } catch { /* storage blocked */ }
  }

  get name() { return this.data?.name ?? null; }

  /** Create the profile, or change its name. Returns false if the name is not allowed. */
  rename(input: string) {
    const name = cleanName(input);
    if (!name) return false;
    const id = this.data?.id ?? [...crypto.getRandomValues(new Uint8Array(8))].map((b) => b.toString(16).padStart(2, '0')).join('');
    this.save({ id, name, stats: this.data?.stats ?? { ...NONE } });
    return true;
  }

  /** Count a finished game. Does nothing until there is a profile. */
  add(result: Partial<Stats>) {
    if (!this.data) return;
    const stats = { ...this.data.stats };
    for (const k of Object.keys(result) as (keyof Stats)[]) stats[k] += result[k]!;
    this.save({ ...this.data, stats });
  }

  /** Everything about the player, as text to paste on another device. */
  code() {
    return PREFIX + toText(new TextEncoder().encode(JSON.stringify({ ...this.data, records: allRecords() })));
  }

  /** Read a code without using it yet. Null if it is not one. */
  static read(code: string): { profile: ProfileData; records: unknown } | null {
    const text = code.replace(/\s/g, '');
    if (!text.startsWith(PREFIX)) return null;
    try {
      const data = JSON.parse(new TextDecoder().decode(toBytes(text.slice(PREFIX.length)))), profile = parse(data);
      return profile && { profile, records: data.records };
    } catch {
      return null; // cut off or mistyped
    }
  }

  /** Take over the player from a code. An older code of the same player never lowers the totals. */
  use({ profile, records }: { profile: ProfileData; records: unknown }) {
    const stats = { ...profile.stats }, mine = this.data;
    if (mine?.id === profile.id) for (const k of Object.keys(stats) as (keyof Stats)[]) stats[k] = Math.max(stats[k], mine.stats[k]);
    addRecords(records);
    this.save({ ...profile, stats });
  }

  private save(data: ProfileData) {
    this.data = data;
    try { localStorage.setItem(KEY, JSON.stringify(data)); } catch { /* storage blocked: lasts until the page closes */ }
  }
}
