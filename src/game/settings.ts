export interface Settings {
  /** Clouds in the sky. */
  clouds: boolean;
  /** Voice chat with this player's microphone. */
  mic: boolean;
  /** The microphone is always open, instead of only while the key is held. */
  open: boolean;
  /** Id of the chosen microphone, or empty for the browser's usual one. */
  device: string;
}
const KEY = 'coral-circuit.settings';
const DEFAULTS: Settings = { clouds: true, mic: false, open: false, device: '' };

/** The settings last chosen in this browser, with the usual ones in place of anything unreadable. */
export function loadSettings(): Settings {
  const settings: Settings = { ...DEFAULTS };
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null') ?? {};
    for (const key of Object.keys(DEFAULTS) as (keyof Settings)[]) if (typeof saved[key] === typeof DEFAULTS[key]) Object.assign(settings, { [key]: saved[key] });
  } catch { /* storage blocked or corrupt */ }
  return settings;
}

export function saveSettings(settings: Settings) {
  try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch { /* storage blocked: lasts until the page closes */ }
}
