import { NO_INPUT, type CarInput } from '../sim/car.ts';

const KEYS: Record<string, string> = {
  ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down', ArrowLeft: 'left', KeyA: 'left',
  ArrowRight: 'right', KeyD: 'right', Space: 'drift', ShiftLeft: 'boost', ShiftRight: 'boost', KeyR: 'reset', KeyE: 'use', Enter: 'enter', NumpadEnter: 'enter',
  // By place on the keyboard, so these are also + ě š on a Czech one and & é " on a French one.
  Digit1: 'slot1', Digit2: 'slot2', Digit3: 'slot3', Numpad1: 'slot1', Numpad2: 'slot2', Numpad3: 'slot3',
};
/** Some keyboards on a screen or over a remote desktop say only what was typed. */
const TYPED: Record<string, string> = { '1': 'slot1', '+': 'slot1', '&': 'slot1', '2': 'slot2', 'ě': 'slot2', 'ľ': 'slot2', '3': 'slot3', 'š': 'slot3', '"': 'slot3', Enter: 'enter' };
const actionOf = (e: KeyboardEvent) => KEYS[e.code] ?? (e.code ? undefined : TYPED[e.key]);
/** Act once for each press. */
const PRESSED = ['use', 'enter', 'slot1', 'slot2', 'slot3'];

/** Keyboard and touch, merged into one CarInput. Touch accelerates by itself. */
export class LocalInput {
  private held = new Set<string>();
  private touched = new Map<number, string>();
  /** Of PRESSED, those that went down since the last tick, so that a tap shorter than a frame counts. */
  private tapped = new Set<string>();
  /** Off on the menus, where arrow keys and Space belong to the form. */
  enabled = false;
  touch = matchMedia('(pointer: coarse)').matches;

  constructor(pads: HTMLElement) {
    addEventListener('keydown', (e) => {
      const action = actionOf(e);
      if (!action) return;
      // A key still held from the race must not press the results button that just took focus.
      if (this.enabled || (e.repeat && this.held.has(action))) e.preventDefault();
      if (!this.enabled) return;
      if (PRESSED.includes(action) && !e.repeat) this.tapped.add(action);
      this.held.add(action);
    });
    addEventListener('keyup', (e) => this.held.delete(actionOf(e) ?? ''));
    addEventListener('blur', () => this.clear());

    const track = (e: PointerEvent) => {
      const pad = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('[data-pad]');
      const name = pad?.dataset.pad ?? '';
      if (PRESSED.includes(name) && this.touched.get(e.pointerId) !== name) this.tapped.add(name);
      if (pad) this.touched.set(e.pointerId, pad.dataset.pad!);
      else this.touched.delete(e.pointerId);
      this.paint(pads);
    };
    pads.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      if (e.target instanceof Element && e.target.hasPointerCapture(e.pointerId)) e.target.releasePointerCapture(e.pointerId);
      track(e);
    });
    pads.addEventListener('pointermove', (e) => { if (this.touched.has(e.pointerId)) track(e); });
    for (const type of ['pointerup', 'pointercancel'] as const) {
      addEventListener(type, (e) => { this.touched.delete(e.pointerId); this.paint(pads); });
    }
  }

  private paint(pads: HTMLElement) {
    const on = new Set(this.touched.values());
    pads.querySelectorAll<HTMLElement>('[data-pad]').forEach((p) => p.classList.toggle('on', on.has(p.dataset.pad!)));
  }

  clear() {
    this.held.clear();
    this.touched.clear();
    this.tapped.clear();
  }

  /** Call once a tick has acted on what `read` returned. */
  taken() { this.tapped.clear(); }

  read(): CarInput {
    if (!this.enabled) return NO_INPUT;
    const on = (a: string) => this.held.has(a) || this.tapped.has(a) || [...this.touched.values()].includes(a);
    const brake = on('down');
    return {
      ...NO_INPUT,
      throttle: on('up') || (this.touch && !brake) ? 1 : 0,
      brake: brake ? 1 : 0,
      steer: (on('right') ? 1 : 0) - (on('left') ? 1 : 0),
      drift: on('drift'), boost: on('boost'), reset: on('reset'), use: on('use'), slot: [1, 2, 3].find((n) => on(`slot${n}`)) ?? 0, enter: on('enter'),
    };
  }
}
