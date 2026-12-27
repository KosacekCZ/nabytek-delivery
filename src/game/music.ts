import { TUNES, type TuneId } from './score.ts';
import { renderTune } from './synth.ts';

const LEVEL = 1; // a little above the engine, below the pickup sounds
const KEEP = 3; // rendered tunes held in memory, about 14 MB each

/** Plays one looping tune at a time, rendering each when it is first needed. */
export class Music {
  private volume = 1;
  private ready = new Map<TuneId, Promise<AudioBuffer>>();
  private wanted?: TuneId;
  private playing?: { id: TuneId; src: AudioBufferSourceNode; gain: GainNode };
  private ctx?: AudioContext;
  private duck!: BiquadFilterNode;
  private level!: GainNode;
  private quiet = false;
  private rate = 1;

  /** Call once there is an audio context, which needs a click or key press first. */
  connect(ctx: AudioContext, out: AudioNode) {
    if (this.ctx) return;
    this.ctx = ctx;
    this.duck = ctx.createBiquadFilter();
    this.duck.type = 'lowpass';
    this.duck.frequency.value = 16000;
    this.level = ctx.createGain();
    this.level.gain.value = LEVEL * this.volume;
    this.duck.connect(this.level).connect(out);
    this.setQuiet(this.quiet);
    if (this.wanted) void this.play(this.wanted);
  }

  /** Start rendering a tune that will be wanted soon. */
  prepare(id: TuneId) {
    if (!this.volume) return;
    const known = this.ready.get(id);
    this.ready.delete(id);
    this.ready.set(id, known ?? renderTune(TUNES[id]));
    for (const old of this.ready.keys()) {
      if (this.ready.size <= KEEP) break;
      this.ready.delete(old);
    }
  }

  /** Fade over to a tune. Does nothing if it is already playing, unless `restart`. */
  async play(id: TuneId, restart = false) {
    this.wanted = id;
    if (!this.volume || (!restart && this.playing?.id === id)) return;
    this.prepare(id);
    if (!this.ctx) return;
    this.stop();
    let buffer: AudioBuffer;
    try { buffer = await this.ready.get(id)!; } catch (error) {
      console.error('Could not render the music', error);
      return void this.ready.delete(id);
    }
    // Something else may have been asked for while this was rendering.
    if (this.wanted !== id || !this.volume || this.playing) return;
    const src = this.ctx.createBufferSource(), gain = this.ctx.createGain();
    src.buffer = buffer;
    src.loop = true;
    src.playbackRate.value = this.rate;
    src.connect(gain).connect(this.duck);
    src.start();
    this.playing = { id, src, gain };
  }

  private stop() {
    if (!this.playing || !this.ctx) return;
    const { src, gain } = this.playing, t = this.ctx.currentTime;
    gain.gain.setTargetAtTime(0, t, 0.12);
    src.stop(t + 0.8);
    this.playing = undefined;
  }

  /** Muffled and low while paused. */
  setQuiet(quiet: boolean) {
    this.quiet = quiet;
    if (!this.ctx) return;
    this.duck.frequency.setTargetAtTime(quiet ? 500 : 16000, this.ctx.currentTime, 0.08);
    this.applyLevel(0.08);
  }

  /** Speed up, and rise in pitch, for a finish. */
  setHurry(hurry: boolean) {
    this.rate = hurry ? 1.06 : 1;
    if (this.playing && this.ctx) this.playing.src.playbackRate.setTargetAtTime(this.rate, this.ctx.currentTime, 0.15);
  }

  /** From 0, which stops the music, to 1. */
  setVolume(volume: number) {
    const was = this.volume;
    this.volume = volume;
    this.applyLevel(0.02);
    if (!volume) this.stop();
    else if (!was && this.wanted) void this.play(this.wanted);
  }

  private applyLevel(time: number) {
    if (this.ctx) this.level.gain.setTargetAtTime(this.volume * LEVEL * (this.quiet ? 0.6 : 1), this.ctx.currentTime, time);
  }
}
