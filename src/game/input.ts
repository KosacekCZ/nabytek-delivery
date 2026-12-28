import { NO_INPUT, type CarInput } from '../sim/car.ts';

const KEYS: Record<string, string> = {
  ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down', ArrowLeft: 'left', KeyA: 'left',
  ArrowRight: 'right', KeyD: 'right', Space: 'drift', ShiftLeft: 'boost', ShiftRight: 'boost', KeyR: 'reset', KeyE: 'use', KeyF: 'punch', Enter: 'enter', NumpadEnter: 'enter',
  // By place on the keyboard, so these are also + ě š on a Czech one and & é " on a French one.
  KeyB: 'bounty',
  Digit1: 'slot1', Digit2: 'slot2', Digit3: 'slot3', Numpad1: 'slot1', Numpad2: 'slot2', Numpad3: 'slot3',
};
/** Some keyboards on a screen or over a remote desktop say only what was typed. */
const TYPED: Record<string, string> = { '1': 'slot1', '+': 'slot1', '&': 'slot1', '2': 'slot2', 'ě': 'slot2', 'ľ': 'slot2', '3': 'slot3', 'š': 'slot3', '"': 'slot3', Enter: 'enter' };
const actionOf = (e: KeyboardEvent) => KEYS[e.code] ?? (e.code ? undefined : TYPED[e.key]);
/** Act once for each press. */
const PRESSED = ['use', 'enter', 'punch', 'bounty', 'slot1', 'slot2', 'slot3'];

/** Keyboard and touch, merged into one CarInput. Touch accelerates by itself. */
export class LocalInput {
  private held = new Set<string>();
  private touched = new Map<number, string>();
  /** Of PRESSED, those that went down since the last tick, so that a tap shorter than a frame counts. */
  private tapped = new Set<string>();
  private on = false;
  /** Off on the menus, where arrow keys and Space belong to the form. */
  get enabled() { return this.on; }
  set enabled(on: boolean) {
    this.on = on;
    this.grab();
  }
  /** Whether the slot keys pick one of `rivals` to put money on, which B turns on and off. */
  marking = false;
  rivals: number[] = [];
  private mark = 0;
  touch = matchMedia('(pointer: coarse)').matches;
  /** Where the camera looks while on foot, as a heading and an angle down. Null in the van. */
  look: { yaw: number; pitch: number } | null = null;
  /** The mouse is being given back because the game asked for it. */
  private freeing = false;
  /** Called when the browser gives the mouse back to the player, who pressed Escape. */
  onRelease = () => {};

  constructor(pads: HTMLElement, private stage: HTMLElement) {
    const turn = (x: number, y: number, rate: number) => {
      if (!this.look || !this.on) return;
      // Some browsers report a huge jump now and then.
      const step = (v: number) => Math.max(-150, Math.min(150, v)) * rate;
      this.look.yaw -= step(x);
      this.look.pitch = Math.max(-0.35, Math.min(1.1, this.look.pitch + step(y) * 0.8));
    };
    // It works without the lock too, as a page in a frame may be refused one.
    addEventListener('mousemove', (e) => { if (!this.touch) turn(e.movementX, e.movementY, 0.0026); });
    stage.addEventListener('click', () => this.grab());
    // The first click only takes the mouse.
    addEventListener('mousedown', (e) => { if (e.button === 0 && this.on && this.look && document.pointerLockElement === stage) this.tapped.add('punch'); });
    const fingers = new Map<number, { x: number; y: number }>();
    stage.addEventListener('pointerdown', (e) => { if (e.pointerType === 'touch') fingers.set(e.pointerId, { x: e.clientX, y: e.clientY }); });
    addEventListener('pointermove', (e) => {
      const last = fingers.get(e.pointerId);
      if (!last) return;
      turn(e.clientX - last.x, e.clientY - last.y, 0.006);
      fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    });
    for (const type of ['pointerup', 'pointercancel'] as const) addEventListener(type, (e) => fingers.delete(e.pointerId));
    document.addEventListener('pointerlockchange', () => {
      if (document.pointerLockElement) return;
      const own = this.freeing;
      this.freeing = false;
      // Back on foot before the browser had let go: take it again.
      if (own) this.grab();
      else if (this.on && this.look) this.onRelease();
    });

    addEventListener('keydown', (e) => {
      const action = actionOf(e);
      if (!action) return;
      // A key still held from the race must not press the results button that just took focus.
      if (this.enabled || (e.repeat && this.held.has(action))) e.preventDefault();
      if (!this.enabled) return;
      if (!e.repeat && this.pressed(action)) return;
      if (PRESSED.includes(action) && !e.repeat) this.tapped.add(action);
      this.held.add(action);
    });
    addEventListener('keyup', (e) => this.held.delete(actionOf(e) ?? ''));
    addEventListener('blur', () => this.clear());

    const track = (e: PointerEvent) => {
      const pad = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('[data-pad]');
      const name = pad?.dataset.pad ?? '';
      if (this.touched.get(e.pointerId) !== name && this.pressed(name)) return;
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

  /** Keys of the list of rivals. Returns whether this was one, so that it does nothing else. */
  private pressed(name: string) {
    if (name === 'bounty') { this.marking = !this.marking && this.rivals.length > 0; return true; }
    if (!this.marking || !name.startsWith('slot')) return false;
    this.pick(Number(name.slice(4)));
    return true;
  }

  /** Put money on the `n`th of `rivals`, from 1 on. */
  pick(n: number) {
    this.mark = (this.rivals[n - 1] ?? -1) + 1;
    this.marking = false;
  }

  private paint(pads: HTMLElement) {
    const on = new Set(this.touched.values());
    pads.querySelectorAll<HTMLElement>('[data-pad]').forEach((p) => p.classList.toggle('on', on.has(p.dataset.pad!)));
  }

  clear() {
    this.held.clear();
    this.touched.clear();
    this.tapped.clear();
    this.marking = false;
    this.mark = 0;
  }

  /** Take the mouse while someone walks, and give it back otherwise. */
  private grab() {
    const want = this.on && !!this.look && !this.touch, locked = document.pointerLockElement === this.stage;
    if (locked && !want) { this.freeing = true; document.exitPointerLock(); }
    // Refused right after Escape: the next click on the picture tries again.
    else if (want && !locked) void Promise.resolve(this.stage.requestPointerLock?.()).catch(() => {});
  }

  /** Call every frame with the heading of a player on foot, or null. Buttons on the screen turn the camera, as there is no mouse. */
  walk(heading: number | null, dt: number) {
    if ((heading === null) !== (this.look === null)) {
      this.look = heading === null ? null : { yaw: heading, pitch: 0.22 };
      this.grab();
    }
    if (!this.look) return;
    const held = [...this.touched.values()];
    this.look.yaw += ((held.includes('left') ? 1 : 0) - (held.includes('right') ? 1 : 0)) * 2.6 * dt;
  }

  /** Call once a tick has acted on what `read` returned. */
  taken() { this.tapped.clear(); this.mark = 0; }

  read(): CarInput {
    if (!this.enabled) return NO_INPUT;
    const on = (a: string) => this.held.has(a) || this.tapped.has(a) || [...this.touched.values()].includes(a);
    const brake = on('down'), keys = (a: string) => (this.look ? this.held.has(a) : on(a));
    return {
      ...NO_INPUT,
      throttle: on('up') || (this.touch && !brake) ? 1 : 0,
      brake: brake ? 1 : 0,
      steer: (keys('right') ? 1 : 0) - (keys('left') ? 1 : 0),
      drift: on('drift'), boost: on('boost'), reset: on('reset'), use: on('use'), slot: [1, 2, 3].find((n) => on(`slot${n}`)) ?? 0, enter: on('enter'), punch: on('punch'), mark: this.mark, look: this.look?.yaw ?? 0,
    };
  }
}
