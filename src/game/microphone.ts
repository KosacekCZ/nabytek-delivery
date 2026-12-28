import { loudness } from '../net/voice.ts';

export type MicState = 'off' | 'asking' | 'on' | 'denied' | 'missing' | 'failed' | 'unsupported';

/** Why getUserMedia refused. */
export const refusal = (name: string): MicState =>
  name === 'NotAllowedError' || name === 'SecurityError' ? 'denied' : name === 'NotFoundError' || name === 'OverconstrainedError' ? 'missing' : 'failed';

/** The player's microphone. The browser asks for permission when it is opened. */
export class Microphone {
  state: MicState = 'off';
  track: MediaStreamTrack | null = null;
  onChange = () => {};
  /** Counts openings, so that a late answer to an old one is dropped. */
  private turn = 0;
  private live = false;
  private meter?: AnalyserNode;
  private source?: AudioNode;
  private samples = new Float32Array(512);

  /** Whether the others can hear it. */
  get talking() { return this.live; }
  set talking(on: boolean) {
    this.live = on;
    if (this.track) this.track.enabled = on;
  }

  async open(ctx: AudioContext, device = ''): Promise<void> {
    const turn = ++this.turn;
    this.release();
    if (!navigator.mediaDevices?.getUserMedia) return this.set('unsupported');
    this.set('asking');
    try {
      const clean = { echoCancellation: true, noiseSuppression: true, autoGainControl: true };
      const stream = await navigator.mediaDevices.getUserMedia({ audio: device ? { ...clean, deviceId: { exact: device } } : clean });
      const track = stream.getAudioTracks()[0];
      if (turn !== this.turn) return track.stop();
      track.onended = () => { if (track === this.track) { this.release(); this.set('missing'); } };
      // The meter has a copy, as it works also while nobody else can hear.
      const copy = track.clone();
      this.meter = ctx.createAnalyser();
      this.meter.fftSize = this.samples.length;
      this.source = ctx.createMediaStreamSource(new MediaStream([copy]));
      this.source.connect(this.meter);
      this.stopCopy = () => copy.stop();
      this.track = track;
      track.enabled = this.live;
      this.set('on');
    } catch (error) {
      if (turn !== this.turn) return;
      // A chosen microphone that is no longer plugged in: take the usual one.
      const why = refusal((error as Error).name);
      if (device && why === 'missing') return this.open(ctx);
      this.set(why);
    }
  }
  private stopCopy = () => {};

  close() {
    this.turn++;
    this.release();
    if (this.state !== 'off') this.set('off');
  }

  /** How loud it is now, 0 to 1. */
  level() { return this.meter ? Math.min(1, loudness(this.meter, this.samples) * 6) : 0; }

  /** Those to choose from. Their names are known only once there is permission. */
  async devices() {
    const all = await navigator.mediaDevices?.enumerateDevices().catch(() => []) ?? [];
    return all.filter((d) => d.kind === 'audioinput' && d.deviceId && d.label);
  }

  private release() {
    this.stopCopy();
    this.stopCopy = () => {};
    this.source?.disconnect();
    this.source = this.meter = undefined;
    this.track?.stop();
    this.track = null;
  }

  private set(state: MicState) {
    this.state = state;
    this.onChange();
  }
}
