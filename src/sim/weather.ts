export type Weather = 'clear' | 'rain' | 'snow';

/** What the weather does to driving, as shares of a dry road. */
export interface RoadFeel {
  /** Cornering, which sets the speed a bend can be taken at. */
  grip: number;
  /** How quickly a sideways slide stops, in normal driving and in a drift. */
  slide: number;
  drift: number;
  brake: number;
  accel: number;
  /** Cruising speed of the traffic. */
  traffic: number;
  /** How much longer Express allows for a delivery, and how much more time it earns. */
  patience: number;
}

export const WEATHER: Record<Weather, RoadFeel> = {
  clear: { grip: 1, slide: 1, drift: 1, brake: 1, accel: 1, traffic: 1, patience: 1 },
  rain: { grip: 0.84, slide: 0.6, drift: 0.8, brake: 0.8, accel: 0.94, traffic: 0.9, patience: 1.08 },
  snow: { grip: 0.7, slide: 0.42, drift: 0.62, brake: 0.62, accel: 0.84, traffic: 0.75, patience: 1.18 },
};

/** Half of all games are dry, and the rest are split between rain and snow. `roll` is from 0 to 1. */
export const weatherFor = (roll: number): Weather => (roll < 0.5 ? 'clear' : roll < 0.75 ? 'rain' : 'snow');
