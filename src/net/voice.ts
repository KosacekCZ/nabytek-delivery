import { STUN } from './peer.ts';

/** What two browsers tell each other to set up a voice connection. `n` counts the attempts, so that leftovers of an old one are ignored. With only a number it asks to be called again. */
export interface Signal { n: number; sdp?: RTCSessionDescriptionInit; ice?: RTCIceCandidateInit }

/** Metres within which a voice is at full volume, and from which it cannot be heard. */
export const EARSHOT = { full: 12, end: 160 };
/** Loudness from which someone counts as talking, and for how many seconds after. */
const TALKING = 0.012, HOLD = 0.35;
const TRIES = 3, RETRY_MS = 2000;

interface Place { x: number; y?: number; z: number }

/** How loud a voice at `mouth` is for someone at `ear`, 0 to 1, and from where: -1 is left, 1 is right. `yaw` is the heading they look along. */
export function hear(ear: Place, yaw: number, mouth: Place) {
  const dx = mouth.x - ear.x, dz = mouth.z - ear.z, flat = Math.hypot(dx, dz), far = Math.hypot(flat, (mouth.y ?? 0) - (ear.y ?? 0));
  const near = Math.max(0, Math.min(1, (EARSHOT.end - far) / (EARSHOT.end - EARSHOT.full)));
  // Never in one ear only, and in the middle when right beside.
  const side = flat ? (dz * Math.sin(yaw) - dx * Math.cos(yaw)) / flat : 0;
  return { gain: near ** 2, pan: side * 0.75 * Math.min(1, flat / 8) };
}

export type LineState = 'connecting' | 'open' | 'blocked';

/** The voice connection to one other player. */
class Line {
  state: LineState = 'connecting';
  heard = false;
  private pc?: RTCPeerConnection;
  private sender?: RTCRtpSender;
  private n = 0;
  private tries = 0;
  private timer?: ReturnType<typeof setTimeout>;
  /** Signals are handled one after another. */
  private queue = Promise.resolve();
  private early: RTCIceCandidateInit[] = [];
  private stream?: MediaStream;
  private audio?: { element: HTMLAudioElement; source: AudioNode; meter: AnalyserNode; gain: GainNode; pan: StereoPannerNode };
  private samples = new Float32Array(512);
  private spoke = -1e9;

  /** `calls` is true on the side that makes the offer. */
  constructor(private calls: boolean, private track: MediaStreamTrack | null, private send: (s: Signal) => void, private changed: () => void) {
    if (calls) void this.call();
  }

  private open(n: number) {
    this.pc?.close();
    this.early = [];
    this.sender = undefined;
    this.n = n;
    const pc = this.pc = new RTCPeerConnection({ iceServers: STUN });
    pc.onicecandidate = ({ candidate }) => { if (candidate) this.send({ n, ice: candidate.toJSON() }); };
    pc.ontrack = ({ track }) => {
      this.stream = new MediaStream([track]);
      this.unplug();
    };
    pc.onconnectionstatechange = () => {
      if (pc !== this.pc) return;
      if (pc.connectionState === 'connected') { this.tries = 0; this.set('open'); }
      else if (pc.connectionState === 'failed') this.failed();
    };
    return pc;
  }

  private set(state: LineState) {
    this.state = state;
    this.changed();
  }

  private failed() {
    if (!this.calls || ++this.tries >= TRIES) return this.set('blocked');
    this.set('connecting');
    this.timer = setTimeout(() => void this.call(), RETRY_MS);
  }

  private async call() {
    const pc = this.open(this.n + 1), { n } = this;
    try {
      this.join(pc.addTransceiver('audio', { direction: 'sendrecv' }));
      await pc.setLocalDescription();
      if (pc === this.pc) this.send({ n, sdp: pc.localDescription!.toJSON() });
    } catch { if (pc === this.pc) this.failed(); }
  }

  /** Both ways from the start, so turning a microphone on or off later needs no new negotiation. */
  private join(way: RTCRtpTransceiver) {
    way.direction = 'sendrecv';
    this.sender = way.sender;
    this.setTrack(this.track);
  }

  receive(s: Signal) {
    this.queue = this.queue.then(() => this.take(s)).catch(() => { /* A broken signal: the connection fails and is tried again. */ });
  }

  private async take({ n, sdp, ice }: Signal) {
    if (sdp?.type === 'offer' && !this.calls) {
      const pc = this.open(n);
      this.set('connecting');
      await pc.setRemoteDescription(sdp);
      this.join(pc.getTransceivers()[0]);
      await pc.setLocalDescription();
      this.send({ n, sdp: pc.localDescription!.toJSON() });
    } else if (!sdp && !ice) return this.again();
    else if (n !== this.n || !this.pc) return;
    else if (sdp?.type === 'answer' && this.calls) await this.pc.setRemoteDescription(sdp);
    else if (ice && !this.pc.remoteDescription) return void this.early.push(ice);
    else if (ice) return this.pc.addIceCandidate(ice);
    for (const c of this.early.splice(0)) await this.pc!.addIceCandidate(c);
  }

  /** Try once more. With permission for the microphone a browser gives out its local address, which can be all that was missing. */
  again() {
    if (this.state === 'open') return;
    if (!this.calls) return this.send({ n: this.n });
    clearTimeout(this.timer);
    this.tries = 0;
    this.set('connecting');
    void this.call();
  }

  setTrack(track: MediaStreamTrack | null) {
    this.track = track;
    void this.sender?.replaceTrack(track).catch(() => {});
  }

  /** Call every frame. A gain of 0 is out of earshot. */
  update(ctx: AudioContext, out: AudioNode, { gain, pan }: { gain: number; pan: number }) {
    if (!this.audio && this.stream) this.plug(ctx, out);
    if (!this.audio) return;
    const now = ctx.currentTime;
    this.audio.gain.gain.setTargetAtTime(gain, now, 0.06);
    this.audio.pan.pan.setTargetAtTime(pan, now, 0.06);
    if (loudness(this.audio.meter, this.samples) > TALKING) this.spoke = now;
    this.heard = gain > 0.004 && now - this.spoke < HOLD;
  }

  private plug(ctx: AudioContext, out: AudioNode) {
    // Chrome keeps a remote stream silent in Web Audio unless an element plays it as well.
    const element = new Audio();
    element.muted = true;
    element.srcObject = this.stream!;
    void element.play().catch(() => {});
    const source = ctx.createMediaStreamSource(this.stream!), meter = ctx.createAnalyser(), gain = ctx.createGain(), pan = ctx.createStereoPanner();
    meter.fftSize = this.samples.length;
    gain.gain.value = 0;
    source.connect(meter);
    source.connect(gain).connect(pan).connect(out);
    this.audio = { element, source, meter, gain, pan };
  }

  private unplug() {
    if (!this.audio) return;
    this.audio.element.srcObject = null;
    this.audio.source.disconnect();
    this.audio.pan.disconnect();
    this.audio = undefined;
    this.heard = false;
  }

  close() {
    clearTimeout(this.timer);
    this.unplug();
    const { pc } = this;
    this.pc = undefined;
    pc?.close();
  }
}

/** Root mean square of what an analyser hears now. */
export function loudness(meter: AnalyserNode, samples: Float32Array<ArrayBuffer>) {
  meter.getFloatTimeDomainData(samples);
  return Math.sqrt(samples.reduce((sum, v) => sum + v * v, 0) / samples.length);
}

/**
 * Voices of the players in a room. Every pair of browsers has a connection of its own; the room only carries the signals
 * that set it up. It never uses the relay, whose free data volume would be gone in an evening.
 */
export class Voices {
  readonly lines = new Map<number, Line>();
  private me = 0;
  private track: MediaStreamTrack | null = null;

  constructor(private send: (to: number, s: Signal) => void, private changed: () => void) {}

  /** Bring the connections in line with who is in the room. Whoever came later calls. */
  sync(me: number, ids: number[]) {
    this.me = me;
    for (const [id, line] of this.lines) if (!ids.includes(id)) { line.close(); this.lines.delete(id); }
    if (typeof RTCPeerConnection === 'undefined') return;
    for (const id of ids) if (id !== me && !this.lines.has(id)) this.lines.set(id, new Line(this.me > id, this.track, (s) => this.send(id, s), this.changed));
  }

  receive(from: number, s: Signal) { this.lines.get(from)?.receive(s); }

  /** What the others hear from here, or null. */
  setTrack(track: MediaStreamTrack | null) {
    const fresh = track && !this.track;
    this.track = track;
    for (const line of this.lines.values()) {
      line.setTrack(track);
      if (fresh) line.again();
    }
  }
}
