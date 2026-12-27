import type { Sound } from './audio.ts';
import { $ } from './hud.ts';

export interface Volume { music: number; effects: number }
const KEY = 'coral-circuit.volume';
/** Older versions only had music on or off. */
const OLD_KEY = 'coral-circuit.music';

const level = (v: unknown) => (typeof v === 'number' && v >= 0 && v <= 1 ? v : 1);

/** The levels last chosen in this browser, from 0 to 1. */
export function loadVolume(): Volume {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    return { music: level(saved ? saved.music : localStorage.getItem(OLD_KEY) === 'off' ? 0 : 1), effects: level(saved?.effects) };
  } catch { return { music: 1, effects: 1 }; } // storage blocked or corrupt
}

export function saveVolume(volume: Volume) {
  try { localStorage.setItem(KEY, JSON.stringify(volume)); } catch { /* storage blocked: lasts until the page closes */ }
}

/** The Volume button and the sliders it opens. */
export class VolumePanel {
  private volume = loadVolume();
  /** What the music returns to when it is switched back on. */
  private before = this.volume.music || 1;

  constructor(private sound: Sound) {
    const button = $('volume'), panel = $('levels');
    const open = (on: boolean) => {
      panel.hidden = !on;
      button.setAttribute('aria-expanded', String(on));
    };
    button.onclick = () => {
      open(!!panel.hidden);
      button.blur();
    };
    addEventListener('pointerdown', (e) => { if (!(e.target instanceof Element && e.target.closest('#tools'))) open(false); });
    for (const kind of ['music', 'effects'] as const) {
      const slider = $<HTMLInputElement>(kind);
      slider.oninput = () => {
        this.sound.setMuted(false);
        this.set({ [kind]: slider.valueAsNumber / 100 });
      };
      // Let the player hear the new level.
      if (kind === 'effects') slider.onchange = () => this.sound.tip(1);
    }
    this.set({});
  }

  toggleMute() {
    this.sound.setMuted(!this.sound.muted);
    this.show();
  }

  toggleMusic() {
    this.set({ music: this.volume.music ? 0 : this.before });
  }

  private set(change: Partial<Volume>) {
    this.volume = { ...this.volume, ...change };
    this.before = this.volume.music || this.before;
    this.sound.setVolume(this.volume);
    saveVolume(this.volume);
    this.show();
  }

  private show() {
    $('volume').textContent = this.sound.muted ? 'Muted' : 'Volume';
    for (const kind of ['music', 'effects'] as const) {
      const percent = Math.round(this.volume[kind] * 100);
      $<HTMLInputElement>(kind).value = String(percent);
      $(`${kind}level`).textContent = percent ? `${percent}%` : 'Off';
    }
  }
}
