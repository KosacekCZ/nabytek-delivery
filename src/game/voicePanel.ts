import type { Room } from '../net/room.ts';
import { hear, Voices } from '../net/voice.ts';
import { $, el, hex, text } from './hud.ts';
import { Microphone, type MicState } from './microphone.ts';
import { saveSettings, type Settings } from './settings.ts';

const NOTES: Record<MicState, string> = {
  off: 'Off. You still hear the others.',
  asking: 'Your browser is asking whether this page may use the microphone. Choose Allow.',
  on: 'On. Say something and watch the bar.',
  denied: 'The browser blocks the microphone for this page. Allow it with the icon beside the address, then turn it on again.',
  missing: 'No microphone found. Plug one in, then turn it on again.',
  failed: 'The microphone could not be started. Another program may be using it.',
  unsupported: 'This browser does not give this page a microphone.',
};

type Place = { x: number; y?: number; z: number };
/** What this player hears in the game, and where the player with a given id is. Undefined for someone who is not in the game. */
export interface Scene { ear: Place; yaw: number; mouth(id: number): Place | undefined }

/** Voice chat: the microphone's settings, the Talk button and the list of who is talking. */
export class VoicePanel {
  readonly mic = new Microphone();
  private ctx?: AudioContext;
  private out?: GainNode;
  private volume = 1;
  private muted = false;
  private room: Room | null = null;
  /** The key or button is held; with an open microphone, whether it is muted. */
  private held = false;
  private hushed = false;
  private shown = '';
  readonly voices = new Voices((to, s) => this.room?.signal(to, s), () => this.show());

  constructor(private settings: Settings) {
    const on = $<HTMLInputElement>('mic'), open = $<HTMLSelectElement>('micmode'), device = $<HTMLSelectElement>('micdevice'), talk = $('talk'), dialog = $<HTMLDialogElement>('settings');
    on.onchange = () => this.set({ mic: on.checked });
    open.onchange = () => this.set({ open: open.value === 'open' });
    device.onchange = () => {
      this.set({ device: device.value });
      this.mic.close();
      this.show();
      this.adjust();
    };
    $('roommic').onclick = () => {
      this.set({ mic: true });
      if (!dialog.open) dialog.showModal();
    };
    dialog.addEventListener('close', () => this.adjust());
    talk.addEventListener('pointerdown', (e) => {
      if (!this.mic.track || this.settings.open) return;
      e.preventDefault();
      talk.setPointerCapture(e.pointerId);
      this.hold(true);
    });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) talk.addEventListener(type, () => { if (!this.settings.open) this.hold(false); });
    talk.onclick = () => {
      if (!this.settings.mic) $('settingsbutton').click();
      else if (this.settings.open) this.press();
      talk.blur();
    };
    talk.oncontextmenu = (e) => e.preventDefault();
    addEventListener('blur', () => this.hold(false));
    this.mic.onChange = () => {
      const { state } = this.mic;
      this.voices.setTrack(this.mic.track);
      if (state === 'on') void this.list();
      // Leave it to the player to ask again.
      else if (state !== 'asking' && state !== 'off') this.set({ mic: false });
      this.show();
    };
    this.show();
  }

  /** Call from a click or key press, as browsers want one before there is sound. */
  start() {
    if (!this.ctx) {
      try { this.ctx = new AudioContext(); } catch { return; } // No audio device
      this.out = this.ctx.createGain();
      this.out.connect(this.ctx.destination);
      this.level(this.volume, this.muted);
      this.adjust();
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
  }

  /** Volume of the others' voices, 0 to 1. */
  level(volume: number, muted: boolean) {
    Object.assign(this, { volume, muted });
    if (this.ctx) this.out!.gain.setTargetAtTime(muted ? 0 : volume ** 2 * 1.6, this.ctx.currentTime, 0.02);
  }

  /** Call when the room or who is in it has changed. */
  enter(room: Room | null) {
    const state = room?.state;
    if (room !== this.room) this.voices.sync(-1, []);
    this.room = room;
    if (room) room.onSignal = (from, s) => this.voices.receive(from, s);
    else {
      this.shown = '';
      $('talkers').replaceChildren();
    }
    if (state) this.voices.sync(state.ids[state.you], state.ids);
    this.adjust();
    this.show();
  }

  /** The Talk key went down. */
  press() {
    if (this.settings.open) {
      this.hushed = !this.hushed;
      this.gate();
    } else this.hold(true);
  }
  hold(on: boolean) {
    this.held = on;
    this.gate();
  }

  /** Call every frame. Without a scene everyone hears everyone, as in the room before a game. */
  update(scene?: Scene) {
    if ($<HTMLDialogElement>('settings').open) $('miclevel').style.setProperty('--level', String(this.mic.level()));
    if (!this.room || !this.ctx) return;
    const talking: number[] = [];
    for (const [id, line] of this.voices.lines) {
      const at = scene?.mouth(id);
      line.update(this.ctx, this.out!, scene && at ? hear(scene.ear, scene.yaw, at) : { gain: 1, pan: 0 });
      if (line.heard) talking.push(id);
    }
    const key = talking.join();
    if (key === this.shown) return;
    this.shown = key;
    $('talkers').replaceChildren(...talking.map((id) => {
      const p = this.player(id), li = el('li', '', p?.name ?? '');
      if (p) li.style.setProperty('--car', hex(p.color));
      return li;
    }));
  }

  private player(id: number) {
    const state = this.room?.state;
    return state?.players[state.ids.indexOf(id)];
  }

  private set(change: Partial<Settings>) {
    Object.assign(this.settings, change);
    saveSettings(this.settings);
    this.hushed = this.held = false;
    this.adjust();
    this.gate();
  }

  /** The microphone is open only in a room, and while it is being set up. */
  private adjust() {
    const want = this.settings.mic && (!!this.room || $<HTMLDialogElement>('settings').open), { state } = this.mic, active = state === 'on' || state === 'asking';
    if (want && !active && this.ctx) void this.mic.open(this.ctx, this.settings.device);
    else if (!want && active) this.mic.close();
  }

  private gate() {
    this.mic.talking = this.settings.open ? !this.hushed : this.held;
    this.show();
  }

  private async list() {
    const found = await this.mic.devices(), box = $<HTMLSelectElement>('micdevice');
    box.replaceChildren(new Option('The browser\'s choice', ''), ...found.filter((d) => d.deviceId !== 'default').map((d) => new Option(d.label, d.deviceId)));
    box.value = this.settings.device;
    if (box.selectedIndex < 0) box.value = '';
  }

  private show() {
    const { settings: { mic, open }, mic: { state, talking } } = this, on = state === 'on';
    $<HTMLInputElement>('mic').checked = mic;
    $<HTMLSelectElement>('micmode').value = open ? 'open' : 'hold';
    for (const id of ['micdevice', 'miclevel']) $(id).closest<HTMLElement>('.line')!.hidden = !on;
    text('micnote', NOTES[state]);
    const names = (want: string) => [...this.voices.lines].filter(([, l]) => l.state === want).map(([id]) => this.player(id)?.name).join(', ');
    const [ready, waiting, blocked] = [names('open'), names('connecting'), names('blocked')];
    text('voicelines', [ready && `Connected with ${ready}.`, waiting && `Connecting with ${waiting}.`, blocked && `No direct connection with ${blocked}, so you cannot hear each other. A phone hotspot on one side can help.`].filter(Boolean).join(' '));
    $('voiceline').hidden = mic;
    $('talk').hidden = !this.room;
    $('talk').classList.toggle('live', on && talking);
    text('talk', !mic || !on ? 'Mic off' : open ? talking ? 'Mic on' : 'Mic muted' : talking ? 'Talking' : document.body.classList.contains('touch') ? 'Hold to talk' : 'Hold V to talk');
  }
}
