import { chord, melody, type BassVoice, type Section, type Tune, type Voice } from './score.ts';

const RATE = 32000;
const TAIL = 3; // seconds of echo folded back into the start of the loop
const RING = 0.9; // seconds a note may ring on after its bar and the one it is held into
const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

/**
 * Render a tune to a buffer that loops without a seam, off the main thread. Each bar gets a context of its own,
 * because a browser spends time on every scheduled note for as long as its context runs.
 */
export async function renderTune(tune: Tune): Promise<AudioBuffer> {
  const step = 60 / tune.bpm / 4, bars = tune.sections.flatMap((section) => section.chords.split(' ').map((_, bar) => ({ section, bar })));
  const length = Math.round(bars.length * 16 * step * RATE);
  // Dry, echo and room, each in stereo.
  const mix = new AudioBuffer({ numberOfChannels: 6, length: length + TAIL * RATE, sampleRate: RATE });
  let next = 0;
  const work = async () => {
    while (next < bars.length) {
      const i = next++, { section, bar } = bars[i];
      const ctx = new OfflineAudioContext(6, Math.ceil((32 * step + RING) * RATE), RATE);
      playBar(new Band(ctx), section, bar, step, tune.bass);
      const part = await ctx.startRendering(), start = Math.round(i * 16 * step * RATE);
      for (let c = 0; c < 6; c++) {
        const from = part.getChannelData(c), to = mix.getChannelData(c), n = Math.min(from.length, to.length - start);
        for (let k = 0; k < n; k++) to[start + k] += from[k];
      }
    }
  };
  await Promise.all([work(), work()]);
  return fold(await finish(mix), length);
}

function playBar(band: Band, s: Section, bar: number, step: number, bassVoice: BassVoice) {
  const chords = s.chords.split(' ').map(chord), now = chords[bar], last = bar === chords.length - 1;
  const hits = (pattern: string | undefined, play: (t: number, mark: string, i: number) => void) => {
    // A touch of swing on the off sixteenths.
    if (pattern) [...pattern].forEach((c, i) => { if (c !== '.' && c !== '_') play((i + (i % 2 ? 0.08 : 0)) * step, c, i); });
  };
  hits(s.kick, (t, c) => band.kick(t, c === 'X' ? 1 : 0.7));
  hits(s.snare, (t, c, i) => { if (!(s.fill && last && i >= 8)) band.snare(t, c === 'X' ? 1 : 0.35); });
  if (s.fill && last) for (let i = 8; i < 16; i++) band.snare(i * step, 0.35 + (i - 8) * 0.08);
  hits(s.hat, (t, c, i) => band.hat(t, c === 'o', i % 4 ? 0.6 : 1));
  hits(s.bass, (t, c, i) => {
    const held = /^_*/.exec(s.bass.slice(i + 1))![0].length + 1, root = 28 + ((now[0] + 8) % 12);
    const up = { 1: 0, 3: (now[1] - now[0] + 12) % 12, 5: 7, 8: 12 }[c]!;
    band.bass(t, root + up, Math.max(held, 1.6) * step, bassVoice);
  });

  // Keep chords in one octave, so they move by the smallest steps.
  const voicing = now.map((p) => 57 + ((p + 3) % 12)).sort((a, b) => a - b), { comp, melody: tune } = s;
  if (comp?.voice === 'arp') hits(comp.pattern, (t, _, i) => band.play('arp', t, voicing[i % voicing.length] + (i % 8 > 3 ? 24 : 12), step, 0.5, i % 2 ? 0.5 : -0.5));
  else if (comp) hits(comp.pattern, (t) => voicing.forEach((m, k) => band.play(comp.voice, t, m, step * 1.4, 0.36, k * 0.3 - 0.3)));
  if (s.pad) voicing.forEach((m, k) => band.play('pad', 0, m, 16 * step, 0.3, k * 0.5 - 0.5));
  if (tune) for (const n of melody(tune.notes)) {
    if (Math.floor(n.at / 16) !== bar) continue;
    const t = (n.at % 16) * step, long = n.length * step * 0.92;
    band.play(tune.voice, t, n.midi, long, 1, 0);
    if (!tune.harmony) continue;
    // The next chord note at least a minor third below.
    let below = n.midi - 3;
    while (!now.includes(below % 12)) below--;
    band.play(tune.voice, t, below, long, 0.55, 0.35);
  }
}

/** The same noise every time, so a tune always renders alike. */
function hissSource() {
  let seed = 7;
  return () => ((seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff) / 0x3fffffff) - 1;
}

/** Echo, room and glue compression over the whole tune. */
function finish(mix: AudioBuffer) {
  const ctx = new OfflineAudioContext(2, mix.length, RATE), glue = ctx.createDynamicsCompressor(), dry = ctx.createGain();
  glue.threshold.value = -14; glue.ratio.value = 4; glue.attack.value = 0.004; glue.release.value = 0.12;
  dry.gain.value = 0.5;
  dry.connect(glue).connect(ctx.destination);
  const pair = (c: number) => {
    const src = ctx.createBufferSource(), two = ctx.createBuffer(2, mix.length, RATE);
    for (const side of [0, 1]) two.copyToChannel(mix.getChannelData(c + side), side);
    src.buffer = two;
    src.start();
    return src;
  };
  pair(0).connect(dry);

  const delay = ctx.createDelay(1), back = ctx.createGain(), soft = ctx.createBiquadFilter();
  delay.delayTime.value = 0.29; back.gain.value = 0.33;
  soft.type = 'lowpass'; soft.frequency.value = 2600;
  pair(2).connect(delay).connect(soft).connect(dry);
  soft.connect(back).connect(delay);

  const hall = ctx.createConvolver(), tail = ctx.createBuffer(2, RATE * 1.3, RATE), random = hissSource();
  for (const c of [0, 1]) tail.getChannelData(c).forEach((_, i, a) => { a[i] = random() * (1 - i / a.length) ** 3; });
  hall.buffer = tail;
  pair(4).connect(hall).connect(dry);
  return ctx.startRendering();
}

/** Add what rings past the end onto the beginning, and bring every tune to the same loudness. */
function fold(raw: AudioBuffer, length: number) {
  const out = new AudioBuffer({ numberOfChannels: 2, length, sampleRate: RATE });
  let sum = 0, peak = 0;
  const sides = [0, 1].map((c) => {
    const from = raw.getChannelData(c), to = from.slice(0, length);
    for (let i = length; i < from.length; i++) to[i - length] += from[i];
    for (const v of to) { sum += v * v; peak = Math.max(peak, Math.abs(v)); }
    return to;
  });
  const gain = Math.min(0.16 / Math.sqrt(sum / (2 * length)), 0.97 / peak);
  sides.forEach((s, c) => out.copyToChannel(s.map((v) => v * gain), c));
  return out;
}

/** The instruments, on one context. */
class Band {
  private dry: GainNode;
  private echo: GainNode;
  private room: GainNode;
  private noise: AudioBuffer;

  constructor(private ctx: OfflineAudioContext) {
    const out = ctx.createChannelMerger(6);
    ctx.destination.channelInterpretation = 'discrete';
    out.connect(ctx.destination);
    [this.dry, this.echo, this.room] = [0, 2, 4].map((c) => {
      const bus = ctx.createGain(), split = ctx.createChannelSplitter(2);
      bus.channelCount = 2;
      bus.channelCountMode = 'explicit';
      bus.connect(split);
      split.connect(out, 0, c);
      split.connect(out, 1, c + 1);
      return bus;
    });
    this.noise = ctx.createBuffer(1, RATE, RATE);
    const n = this.noise.getChannelData(0), random = hissSource();
    for (let i = 0; i < n.length; i++) n[i] = random();
  }

  private filter(type: BiquadFilterType, frequency: number, q = 0.7) {
    const f = this.ctx.createBiquadFilter();
    f.type = type; f.frequency.value = frequency; f.Q.value = q;
    return f;
  }

  /** A gain that rises to `level`, sinks to `sustain` of it, and closes at `t + length`. */
  private shape(t: number, length: number, level: number, attack: number, decay: number, sustain: number, release = 0.05) {
    const end = Math.max(t + length, t + attack + 0.01), node = this.ctx.createGain();
    node.gain.setValueAtTime(0, t);
    node.gain.linearRampToValueAtTime(level, t + attack);
    node.gain.setTargetAtTime(level * sustain, t + attack, decay);
    node.gain.setTargetAtTime(0, end, release);
    return node;
  }

  private osc(type: OscillatorType, frequency: number, t: number, end: number, to: AudioNode, detune = 0) {
    const o = this.ctx.createOscillator();
    o.type = type; o.frequency.value = frequency; o.detune.value = detune;
    o.connect(to);
    o.start(t); o.stop(end);
    return o;
  }

  private hiss(t: number, length: number, to: AudioNode) {
    const s = this.ctx.createBufferSource();
    s.buffer = this.noise;
    s.connect(to);
    s.start(t, (t * 7.3) % 0.5, length);
  }

  kick(t: number, level: number) {
    const g = this.shape(t, 0.1, level * 0.95, 0.002, 0.09, 0.25, 0.05), o = this.osc('sine', 150, t, t + 0.4, g);
    o.frequency.setValueAtTime(165, t);
    o.frequency.exponentialRampToValueAtTime(48, t + 0.09);
    g.connect(this.dry);
  }

  snare(t: number, level: number) {
    const g = this.shape(t, 0.05, level * 0.5, 0.001, 0.05, 0.2, 0.05), high = this.filter('highpass', 1500);
    this.hiss(t, 0.3, high);
    high.connect(g);
    this.osc('triangle', 190, t, t + 0.12, g);
    g.connect(this.dry);
    const wet = this.ctx.createGain();
    wet.gain.value = 0.1;
    g.connect(wet).connect(this.room);
  }

  hat(t: number, open: boolean, level: number) {
    const g = this.shape(t, open ? 0.09 : 0.015, level * 0.17, 0.001, 0.05, 0.5, open ? 0.04 : 0.012), high = this.filter('highpass', 7500);
    this.hiss(t, 0.35, high);
    high.connect(g).connect(this.dry);
  }

  bass(t: number, midi: number, length: number, voice: BassVoice) {
    const f = hz(midi), g = this.shape(t, length * 0.85, 0.34, 0.006, 0.15, 0.6, 0.03), end = t + length + 0.3;
    const low = this.filter('lowpass', 400, voice === 'saw' ? 5 : 1);
    const [open, closed] = { tuba: [900, 420], saw: [1900, 380], round: [800, 330] }[voice];
    low.frequency.setValueAtTime(open, t);
    low.frequency.setTargetAtTime(closed, t, 0.07);
    this.osc(voice === 'round' ? 'triangle' : 'sawtooth', f, t, end, low);
    this.osc(voice === 'saw' ? 'square' : 'sine', voice === 'saw' ? f : f * 2, t, end, low, 6);
    low.connect(g).connect(this.dry);
  }

  play(voice: Voice, t: number, midi: number, length: number, level: number, pan: number) {
    const f = hz(midi), side = this.ctx.createStereoPanner();
    side.pan.value = pan;
    let g: GainNode, echo = 0, room = 0.05;
    const through = (filter: BiquadFilterNode) => (filter.connect(g), filter);
    const end = (release: number) => t + length + release * 7;
    if (voice === 'accordion') {
      g = this.shape(t, length, level * 0.23, 0.015, 0.2, 0.8, 0.03);
      const low = through(this.filter('lowpass', 3400));
      // Three reeds slightly out of tune, for the musette tremble.
      for (const d of [-14, 0, 13]) this.osc('square', f, t, end(0.03), low, d);
      this.osc('sawtooth', f / 2, t, end(0.03), low);
      room = 0.08;
    } else if (voice === 'brass') {
      g = this.shape(t, length, level * 0.29, 0.025, 0.15, 0.75, 0.04);
      const low = through(this.filter('lowpass', 900, 1.2));
      low.frequency.setValueAtTime(700, t);
      low.frequency.linearRampToValueAtTime(3800, t + 0.05);
      low.frequency.setTargetAtTime(1900, t + 0.05, 0.12);
      for (const d of [-7, 0, 8]) this.osc('sawtooth', f, t, end(0.04), low, d);
      room = 0.12;
    } else if (voice === 'lead') {
      g = this.shape(t, length, level * 0.28, 0.008, 0.2, 0.75, 0.05);
      const low = through(this.filter('lowpass', 4600)), wobble = this.ctx.createGain();
      wobble.gain.setValueAtTime(0, t);
      wobble.gain.linearRampToValueAtTime(length > 0.3 ? 16 : 0, t + 0.35);
      this.osc('sine', 5.8, t, end(0.05), wobble);
      for (const d of [-11, 0, 11]) wobble.connect(this.osc('sawtooth', f, t, end(0.05), low, d).detune);
      echo = 0.28;
    } else if (voice === 'pluck' || voice === 'arp') {
      g = this.shape(t, 0.06, level * (voice === 'arp' ? 0.3 : 0.55), 0.003, 0.09, 0.1, 0.07);
      const low = through(this.filter('lowpass', 3000, 3));
      low.frequency.setValueAtTime(5000, t);
      low.frequency.setTargetAtTime(700, t, 0.07);
      this.osc('sawtooth', f, t, t + 0.6, low, -5);
      this.osc('square', f, t, t + 0.6, low, 5);
      echo = 0.35;
    } else if (voice === 'vibes') {
      g = this.shape(t, length, level * 0.52, 0.003, 0.5, 0.15, 0.25);
      this.osc('sine', f, t, end(0.25), g);
      const ping = this.shape(t, 0.1, 0.25, 0.002, 0.08, 0.05);
      this.osc('sine', f * 4, t, t + 0.8, ping);
      ping.connect(g);
      echo = 0.2; room = 0.15;
    } else if (voice === 'organ') {
      g = this.shape(t, length, level * 0.36, 0.006, 0.12, 0.6, 0.04);
      [1, 2, 3].forEach((k, i) => {
        const part = this.ctx.createGain();
        part.gain.value = [1, 0.5, 0.25][i];
        this.osc('sine', f * k, t, end(0.04), part);
        part.connect(g);
      });
    } else {
      g = this.shape(t, length, level * 0.24, 0.12, 0.5, 0.9, 0.15);
      const low = through(this.filter('lowpass', 1300));
      for (const d of [-9, 9]) this.osc('sawtooth', f, t, end(0.15), low, d);
      room = 0.15;
    }
    g.connect(side).connect(this.dry);
    for (const [amount, bus] of [[echo, this.echo], [room, this.room]] as const) {
      if (!amount) continue;
      const send = this.ctx.createGain();
      send.gain.value = amount;
      side.connect(send).connect(bus);
    }
  }
}
