import { CAR_SPECS, CHECKPOINTS, DIFFICULTIES, LAP_CHOICES, type CarSpec } from '../sim/config.ts';
import type { City } from '../sim/city.ts';
import { CLOCK_CHOICES } from '../sim/express.ts';
import { MAPS } from '../sim/maps.ts';
import type { Track } from '../sim/track.ts';
import { worn, type Gear } from './cosmetics.ts';
import { deliveries, el } from './hud.ts';
import { PEOPLE } from './people.ts';

export type Game = 'race' | 'express' | 'mayhem';
export interface Options { game: Game; clock: number; driver: string; map: string; car: string; color: number; laps: number; difficulty: string }

export const COLORS: [name: string, value: number][] = [
  ['Red', 0xf0301c], ['Orange', 0xff7a1a], ['Yellow', 0xffc21a], ['Teal', 0x12b3a0],
  ['Blue', 0x1d6fe0], ['Pink', 0xf0569a], ['White', 0xf1f3f4], ['Graphite', 0x30353d],
];

const KEY = 'coral-circuit.options';
const DEFAULTS: Options = { game: 'race', clock: CLOCK_CHOICES[0], driver: PEOPLE[0].id, map: MAPS[0].id, car: CAR_SPECS[0].id, color: COLORS[0][1], laps: LAP_CHOICES[0], difficulty: 'medium' };

const STATS: [label: string, key: keyof CarSpec, min: number, max: number][] = [
  ['Speed', 'topSpeed', 0.92, 1.05], ['Acceleration', 'accel', 0.8, 1.18], ['Grip', 'grip', 0.84, 1.07], ['Boost charge', 'charge', 0.1, 1.35],
];
const MOST_SPACE = Math.max(...CAR_SPECS.map((c) => c.capacity));

/** The options form. Built from the simulation's own lists, so new maps or cars show up by themselves. */
export class OptionsForm {
  value: Options;

  constructor(private root: HTMLElement, private tracks: Track[], cities: City[], portraits: string[], onChange: (changed: string) => void) {
    this.value = load(tracks);
    const v = this.value;
    root.innerHTML = [
      group('game', 'Mode', [['race', 'Race', 'Race: beat three rivals to each checkpoint'], ['express', 'Express', 'Express: deliver orders in the open city against the clock'], ['mayhem', 'Mayhem', 'Mayhem: ten minutes of deliveries, sabotage and police']], v.game),
      group('driver', 'Driver', PEOPLE.map((p, i) => [p.id, `<img src="${portraits[i]}" alt="">${p.name}`]), v.driver),
      group('map', 'Map', tracks.map((t) => [t.map.id, `${outline(t)}${streetPlan(cities[tracks.indexOf(t)])}${t.map.name}`, t.map.name]), v.map),
      group('car', 'Vehicle', CAR_SPECS.map((c) => [c.id, c.name]), v.car, '<div id="stats"></div>'),
      group('color', 'Colour', COLORS.map(([name, c]) => [String(c), `<i style="background:#${c.toString(16).padStart(6, '0')}"></i>`, name]), String(v.color)),
      group('laps', 'Laps', LAP_CHOICES.map((n) => [String(n), String(n), `${n === 1 ? '1 lap' : `${n} laps`}, ${deliveries(n * CHECKPOINTS)}`]), String(v.laps)),
      group('clock', 'Shift', CLOCK_CHOICES.map((n) => [String(n), n ? `${n} min` : 'Earn time', n ? `${n} minutes` : 'Each delivery adds time to the clock']), String(v.clock)),
      group('difficulty', 'Rivals', DIFFICULTIES.map((d) => [d.id, d.name]), v.difficulty),
    ].join('');
    this.showStats();
    root.addEventListener('change', (e) => {
      const { name, value } = e.target as HTMLInputElement;
      const change = { [name]: ['color', 'laps', 'clock'].includes(name) ? Number(value) : value };
      this.value = { ...this.value, ...change };
      // In a friend's room `value` also holds what they chose, which is not for keeping.
      try { localStorage.setItem(KEY, JSON.stringify({ ...load(tracks), ...change })); } catch { /* storage blocked */ }
      this.showStats();
      onChange(name);
    });
  }

  /** Show what the host of a room has chosen, without saving it as this player's own choice. */
  follow(shared: Partial<Options>) {
    this.value = { ...this.value, ...shared };
    for (const [name, value] of Object.entries(shared)) {
      const input = this.root.querySelector<HTMLInputElement>(`input[name=${name}][value="${value}"]`);
      if (input) input.checked = true;
    }
    this.showStats();
  }

  /** Say what the player wears from crates, as it goes over the choices here. */
  dress(gear: Gear) {
    const car = worn(gear, 'car'), paint = worn(gear, 'paint');
    const note = (name: string, title: string, text: string) => {
      this.root.querySelector(`.${name} legend`)!.replaceChildren(title, ...(text ? [el('small', '', text)] : []));
    };
    note('car', 'Vehicle', car ? `Looks like ${car.name}, drives like the one picked here` : '');
    note('color', 'Colour', paint ? `${paint.name}, from your garage` : car ? `${car.name} has its own` : '');
    // A special vehicle is repainted in the garage only.
    this.root.querySelector<HTMLFieldSetElement>('.color')!.disabled = !!car;
    for (const input of this.root.querySelectorAll<HTMLInputElement>('input[name=color]')) input.checked = !car && !paint && Number(input.value) === this.value.color;
  }

  /** Back to this player's own choices. */
  restore() { this.follow(load(this.tracks)); }

  private showStats() {
    // Mayhem looks like Express, with more on top.
    document.body.dataset.game = this.value.game === 'race' ? 'race' : 'express';
    document.body.toggleAttribute('data-mayhem', this.value.game === 'mayhem');
    const spec = CAR_SPECS.find((c) => c.id === this.value.car)!;
    const space = `<div class="space"><span>Furniture space</span><b role="img" aria-label="${spec.capacity} pieces">${Array.from({ length: MOST_SPACE }, (_, i) => `<i${i < spec.capacity ? ' class="on"' : ''}></i>`).join('')}</b><span>${spec.capacity} pieces</span></div>`;
    this.root.querySelector('#stats')!.innerHTML = space + STATS.map(([label, key, min, max]) => {
      const share = Math.round((((spec[key] as number) - min) / (max - min)) * 100);
      return `<div><span>${label}</span><b style="--v:${share}%" role="img" aria-label="${share} out of 100"></b></div>`;
    }).join('');
  }
}

function group(name: string, title: string, items: [value: string, html: string, label?: string][], current: string, extra = '') {
  return `<fieldset class="${name}"><legend>${title}</legend><div class="row">${items.map(([value, html, label]) =>
    `<label${label ? ` title="${label}"` : ''}><input type="radio" name="${name}" value="${value}"${label ? ` aria-label="${label}"` : ''}${value === current ? ' checked' : ''}><span>${html}</span></label>`).join('')}</div>${extra}</fieldset>`;
}

function streetPlan({ streets, rounds, layout: { river } }: City) {
  const all = streets.flatMap((s) => s.points), xs = all.map((p) => p.x), zs = all.map((p) => p.z), x = Math.min(...xs) - 30, z = Math.min(...zs) - 30;
  const line = (points: { x: number; z: number }[]) => points.map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(0)} ${p.z.toFixed(0)}`).join('');
  const d = streets.map((s) => line(s.points)).join('') + rounds.map((o) => `M${o.x + 22} ${o.z}a22 22 0 1 0 -44 0a22 22 0 1 0 44 0`).join('');
  return `<svg class="plan" viewBox="${x} ${z} ${Math.max(...xs) + 30 - x} ${Math.max(...zs) + 30 - z}" aria-hidden="true">${river ? `<path class="river" d="${line(river.points)}"/>` : ''}<path d="${d}"/></svg>`;
}

function outline(track: Track) {
  const xs = track.samples.map((p) => p.x), zs = track.samples.map((p) => p.z), pad = 0.08 * Math.max(...xs.map(Math.abs), ...zs.map(Math.abs));
  const x = Math.min(...xs) - pad, z = Math.min(...zs) - pad;
  const points = track.samples.filter((_, i) => i % 6 === 0).map((p) => `${p.x.toFixed(0)},${p.z.toFixed(0)}`).join(' ');
  return `<svg class="lap" viewBox="${x} ${z} ${Math.max(...xs) + pad - x} ${Math.max(...zs) + pad - z}" aria-hidden="true"><polygon points="${points}"/>${track.rounds.map((o) => `<circle cx="${o.x.toFixed(0)}" cy="${o.z.toFixed(0)}" r="34"/>`).join('')}</svg>`;
}

/** Saved choices, dropping any that no longer exist. */
function load(tracks: Track[]): Options {
  let saved: Partial<Options> = {};
  try { saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') ?? {}; } catch { /* storage blocked or corrupt */ }
  const pick = <K extends keyof Options>(key: K, allowed: Options[K][]) =>
    allowed.includes(saved[key] as Options[K]) ? (saved[key] as Options[K]) : DEFAULTS[key];
  return {
    game: pick('game', ['race', 'express', 'mayhem']),
    clock: pick('clock', CLOCK_CHOICES),
    driver: pick('driver', PEOPLE.map((p) => p.id)),
    map: pick('map', tracks.map((t) => t.map.id)),
    car: pick('car', CAR_SPECS.map((c) => c.id)),
    color: pick('color', COLORS.map(([, c]) => c)),
    laps: pick('laps', LAP_CHOICES),
    difficulty: pick('difficulty', DIFFICULTIES.map((d) => d.id)),
  };
}
