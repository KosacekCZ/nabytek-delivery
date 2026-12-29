import { forwardSpeed, type CarState } from '../sim/car.ts';
import type { Weather } from '../sim/weather.ts';
import { Music } from './music.ts';

/** Synthesised engine, tyre, boost and signal sounds. Call `start` from a click. */
export class Sound {
  private ctx?: AudioContext;
  private master!: GainNode;
  /** Everything but the music. */
  private effects!: GainNode;
  private effectsLevel = 1;
  private engine!: { a: OscillatorNode; b: OscillatorNode; filter: BiquadFilterNode; gain: GainNode };
  private tyres!: GainNode;
  private rush!: GainNode;
  private rain!: GainNode;
  private wind!: GainNode;
  /** Two seconds of it. */
  private noise!: AudioBuffer;
  weather: Weather = 'clear';
  muted = false;
  readonly music = new Music();

  start() {
    if (this.ctx) return void this.ctx.resume();
    try {
      const ctx = (this.ctx = new AudioContext());
      this.master = ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.5;
      this.master.connect(ctx.destination);
      this.effects = ctx.createGain();
      this.effects.gain.value = this.effectsLevel;
      this.effects.connect(this.master);

      const filter = ctx.createBiquadFilter(), gain = ctx.createGain();
      filter.type = 'lowpass';
      gain.gain.value = 0;
      const osc = (type: OscillatorType) => {
        const o = ctx.createOscillator();
        o.type = type;
        o.connect(filter);
        o.start();
        return o;
      };
      this.engine = { a: osc('sawtooth'), b: osc('square'), filter, gain };
      filter.connect(gain).connect(this.effects);

      const buffer = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate), data = buffer.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
      this.noise = buffer;
      const noise = (freq: number, q: number) => {
        const src = ctx.createBufferSource(), band = ctx.createBiquadFilter(), g = ctx.createGain();
        src.buffer = buffer;
        src.loop = true;
        band.type = 'bandpass';
        band.frequency.value = freq;
        band.Q.value = q;
        g.gain.value = 0;
        src.connect(band).connect(g).connect(this.effects);
        src.start();
        return g;
      };
      this.tyres = noise(1150, 5);
      this.rush = noise(520, 0.6);
      this.rain = noise(2400, 0.35);
      this.wind = noise(330, 1.4);
      this.music.connect(ctx, this.master);
    } catch {
      this.ctx = undefined; // No audio device: play silently.
    }
  }

  setMuted(muted: boolean) {
    this.muted = muted;
    if (this.ctx) this.master.gain.setTargetAtTime(muted ? 0 : 0.5, this.ctx.currentTime, 0.02);
  }

  /** Levels from 0 to 1. Squared, because hearing is not linear. */
  setVolume({ music, effects }: { music: number; effects: number }) {
    this.effectsLevel = effects ** 2;
    if (this.ctx) this.effects.gain.setTargetAtTime(this.effectsLevel, this.ctx.currentTime, 0.02);
    this.music.setVolume(music ** 2);
  }

  /** Silence everything while the page is in the background. */
  setHidden(hidden: boolean) {
    if (!this.ctx) return;
    void (hidden ? this.ctx.suspend() : this.ctx.resume());
  }

  /** `throttle` revs the engine on the grid too. */
  update(car: CarState, throttle: number, active: boolean, engine = true) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime, v = Math.abs(forwardSpeed(car));
    const gears = [0, 13, 23, 34, 45, 80];
    const g = gears.findIndex((top) => v < top) - 1;
    const revs = v < 1 ? 0.15 + throttle * 0.5 : 0.35 + (0.65 * (v - gears[g])) / (gears[g + 1] - gears[g]);
    const hz = 48 + revs * 105 + g * 7;
    this.engine.a.frequency.setTargetAtTime(hz, t, 0.04);
    this.engine.b.frequency.setTargetAtTime(hz / 2, t, 0.04);
    this.engine.filter.frequency.setTargetAtTime(350 + revs * 1100 + throttle * 700, t, 0.05);
    this.engine.gain.gain.setTargetAtTime(active && engine ? 0.1 + throttle * 0.09 : 0, t, 0.06);
    const slide = active && !car.offroad ? Math.min(1, Math.max(0, Math.abs(car.slip) - 4) / 8) : 0;
    // Tyres hiss on a wet road rather than screech, and are quiet on snow.
    this.tyres.gain.setTargetAtTime(slide * { clear: 0.28, rain: 0.16, snow: 0.05 }[this.weather], t, 0.05);
    this.rain.gain.setTargetAtTime(active && this.weather === 'rain' ? 0.1 + v * 0.0012 : 0, t, 0.3);
    this.wind.gain.setTargetAtTime(active && this.weather === 'snow' ? 0.2 + Math.sin(t * 0.7) * 0.08 + v * 0.002 : 0, t, 0.3);
    this.rush.gain.setTargetAtTime(active ? (car.turbo ? 0.9 : car.burst ? 0.7 : car.boosting ? 0.5 : 0) + (car.offroad ? Math.min(v / 60, 0.35) : 0) + v * 0.0015 : 0, t, 0.08);
  }

  tone(freq: number, length: number, volume = 0.3, type: OscillatorType = 'triangle', delay = 0) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + delay, o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = type;
    o.frequency.value = freq;
    g.gain.setValueAtTime(volume, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + length);
    o.connect(g).connect(this.effects);
    o.start(t);
    o.stop(t + length);
  }

  hit(strength: number) {
    this.tone(70 + Math.random() * 30, 0.16, Math.min(0.6, strength * 0.04), 'square');
  }

  /** Rises as the vehicle fills up. */
  pickup(count: number) {
    this.tone(520 + count * 70, 0.12, 0.28);
    this.tone(780 + count * 105, 0.16, 0.22, 'triangle', 0.07);
  }

  /** An item picked up, used, or run into. */
  item() {
    [660, 880, 1175].forEach((f, i) => this.tone(f, 0.12, 0.22, 'triangle', i * 0.05));
  }

  drop() {
    this.tone(300, 0.12, 0.3);
    this.tone(200, 0.14, 0.3, 'triangle', 0.06);
  }

  nitro() {
    this.sweep(180, 1400, 0.7, 0.3, 'sawtooth');
  }

  /** The burst after a drift, 1 to 3. */
  letGo(tier: number) {
    this.sweep(160 + tier * 40, 500 + tier * 300, 0.25 + tier * 0.12, 0.2 + tier * 0.03, 'sawtooth');
  }

  slip() {
    this.sweep(1300, 260, 0.6, 0.3);
  }

  /** Metal, for a lamp post. */
  clang() {
    [410, 623, 1130].forEach((f) => this.tone(f, 0.5, 0.16, 'square'));
  }

  /** A thud and a cartoon yelp, for a pedestrian. */
  oof() {
    const pitch = 0.8 + Math.random() * 0.7;
    this.hit(9);
    this.sweep(620 * pitch, 210 * pitch, 0.42, 0.24, 'sawtooth');
  }

  /** Two strokes on the bell of a tram. */
  bell() {
    for (const delay of [0, 0.22]) [1320, 2093, 2794].forEach((f, i) => this.tone(f, 0.45, 0.2 / (i + 1), 'triangle', delay));
  }

  /** One note of the police, high or low. `near` is 0 to 1. */
  siren(high: boolean, near: number) {
    this.tone(high ? 960 : 720, 0.42, 0.03 + near * 0.13, 'sawtooth');
  }

  /** Tyres, then metal and glass. `near` is 0 to 1. */
  crash(near: number) {
    for (const [f, delay] of [[62, 0], [88, 0.05], [51, 0.13]]) this.tone(f, 0.4, 0.6 * near, 'square', delay);
    [523, 811, 1370, 2210].forEach((f, i) => this.tone(f, 0.5, 0.16 * near, 'square', 0.03 + i * 0.05));
  }

  /** A roar that gets duller as it dies away. */
  private burst(length: number, volume: number, from: number, to: number) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime, src = this.ctx.createBufferSource(), low = this.ctx.createBiquadFilter(), g = this.ctx.createGain();
    src.buffer = this.noise;
    low.type = 'lowpass';
    low.frequency.setValueAtTime(from, t);
    low.frequency.exponentialRampToValueAtTime(to, t + length);
    g.gain.setValueAtTime(volume, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + length);
    src.connect(low).connect(g).connect(this.effects);
    src.start(t, Math.random() * 0.3);
    src.stop(t + length);
  }

  /** `near` is 0 to 1. */
  explosion(near: number) {
    this.burst(1.5, near, 2600, 60);
    this.sweep(150, 28, 0.9, 0.9 * near);
  }

  /** A fist through the air, and into someone. */
  swing(hit: boolean) {
    this.burst(0.16, 0.35, 3000, 500);
    if (!hit) return;
    this.tone(110, 0.14, 0.7, 'square');
    this.burst(0.12, 0.8, 1800, 200);
  }

  /** The gun of a tank. `near` is 0 to 1. */
  cannon(near: number) {
    this.burst(0.9, near, 4000, 90);
    this.sweep(210, 34, 0.5, 0.9 * near, 'square');
  }

  /** One beat of a rotor. */
  chop(near: number) {
    this.burst(0.09, 0.34 * near, 700, 120);
  }

  /** Locked wheels, just before a crash. */
  screech(near: number) {
    this.sweep(1500, 1050, 0.6, 0.16 * near, 'sawtooth');
    this.sweep(1130, 900, 0.6, 0.12 * near, 'sawtooth');
  }

  /** Someone or something falls into the river. */
  plunge() {
    this.burst(1.1, 0.7, 5000, 300);
    this.sweep(300, 70, 0.4, 0.4);
  }

  /** Lift furniture up, or let it fall. */
  grab() {
    this.tone(330, 0.09, 0.3);
    this.tone(495, 0.12, 0.26, 'triangle', 0.06);
  }

  tumble() {
    [170, 120, 145, 90].forEach((f, i) => this.tone(f, 0.12, 0.4, 'square', i * 0.07));
  }

  /** Something happens to the whole city: one of CITY_EVENTS. */
  news(kind: number) {
    const tunes = [[392, 392, 523], [523, 370, 262, 185], [784, 740, 698, 659], [784, 988, 1175, 1568]];
    tunes[kind].forEach((f, i) => this.tone(f, 0.4, 0.34, kind === 3 ? 'triangle' : 'square', i * 0.15));
  }

  /** A sly little tune: someone fell for it. */
  sabotage() {
    [392, 370, 392, 587].forEach((f, i) => this.tone(f, 0.12, 0.26, 'triangle', i * 0.09));
  }

  /** A cell door. */
  arrest() {
    this.clang();
    [330, 262, 196].forEach((f, i) => this.tone(f, 0.5, 0.3, 'triangle', 0.15 + i * 0.2));
  }

  door() {
    this.tone(150, 0.1, 0.4, 'square');
    this.tone(95, 0.12, 0.4, 'square', 0.05);
  }

  splash() {
    this.sweep(240, 900, 0.5, 0.35);
    this.clang();
  }

  private sweep(from: number, to: number, length: number, volume: number, type: OscillatorType = 'triangle') {
    if (!this.ctx) return;
    const t = this.ctx.currentTime, o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(from, t);
    o.frequency.exponentialRampToValueAtTime(to, t + length);
    g.gain.setValueAtTime(volume, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + length);
    o.connect(g).connect(this.effects);
    o.start(t);
    o.stop(t + length);
  }

  /** A blip for a trick, higher for each one in a row. */
  tip(combo: number) {
    this.tone(620 + combo * 110, 0.14, 0.24);
  }

  /** Cash register, or a flat note for arriving empty. */
  sale(paid: boolean) {
    if (paid) [1319, 1760, 2093].forEach((f, i) => this.tone(f, 0.4, 0.26, 'triangle', i * 0.09));
    else this.tone(330, 0.3, 0.25);
  }

  /** Tape tearing and a chord, with more on top for the best finds. */
  unbox(best: boolean) {
    this.sweep(2400, 300, 0.22, 0.25, 'sawtooth');
    [392, 523, 659, 784, ...(best ? [1047, 1319, 1568] : [])].forEach((f, i) => this.tone(f, 0.7, 0.26, 'triangle', 0.12 + i * 0.08));
  }

  fanfare(win: boolean) {
    (win ? [523, 659, 784, 1047] : [440, 523, 587]).forEach((f, i) => this.tone(f, 0.45, 0.35, 'triangle', i * 0.13));
  }
}
