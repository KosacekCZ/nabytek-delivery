import { NO_INPUT, type CarInput } from '../sim/car.ts';

const KEYS: Record<string, string> = {
  ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down', ArrowLeft: 'left', KeyA: 'left',
  ArrowRight: 'right', KeyD: 'right', Space: 'drift', ShiftLeft: 'boost', ShiftRight: 'boost', KeyR: 'reset',
};

/** Keyboard and touch, merged into one CarInput. Touch accelerates by itself. */
export class LocalInput {
  private held = new Set<string>();
  private touched = new Map<number, string>();
  /** Off on the menus, where arrow keys and Space belong to the form. */
  enabled = false;
  touch = matchMedia('(pointer: coarse)').matches;

  constructor(pads: HTMLElement) {
    addEventListener('keydown', (e) => {
      const action = KEYS[e.code];
      if (!action) return;
      // A key still held from the race must not press the results button that just took focus.
      if (this.enabled || (e.repeat && this.held.has(action))) e.preventDefault();
      if (!this.enabled) return;
      this.held.add(action);
    });
    addEventListener('keyup', (e) => this.held.delete(KEYS[e.code]));
    addEventListener('blur', () => this.clear());

    const track = (e: PointerEvent) => {
      const pad = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('[data-pad]');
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
  }

  read(): CarInput {
    if (!this.enabled) return NO_INPUT;
    const on = (a: string) => this.held.has(a) || [...this.touched.values()].includes(a);
    const brake = on('down');
    return {
      ...NO_INPUT,
      throttle: on('up') || (this.touch && !brake) ? 1 : 0,
      brake: brake ? 1 : 0,
      steer: (on('right') ? 1 : 0) - (on('left') ? 1 : 0),
      drift: on('drift'), boost: on('boost'), reset: on('reset'),
    };
  }
}
