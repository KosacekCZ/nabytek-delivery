import type { Weather } from '../sim/weather.ts';

export interface Theme {
  sky: { top: number; horizon: number };
  sun: { color: number; intensity: number; dir: [number, number, number] };
  hemi: { sky: number; ground: number; intensity: number };
  fog: [near: number, far: number];
  cloud: number;
  /** Paving base with light and dark patches. */
  ground: [number, number, number];
  park: number;
  road: string;
  kerb: [number, number];
  /** Main, second and third barrier panel colours. */
  wall: [number, number, number];
  dust: number;
  /** Windows, shops and street lamps are on. */
  lit: boolean;
  /** Moon and stars, headlights and lit signs. */
  night: boolean;
  weather: Weather;
  buildings: {
    /** Plaster or brick colours. */
    walls: number[];
    roofs: number[];
    /** Share of buildings with a pitched roof. */
    pitched: number;
    floors: [min: number, max: number];
    window: 'framed' | 'band' | 'brick';
  };
}

const DAY: Record<string, Omit<Theme, 'weather'>> = {
  // Old town on a clear day: pastel plaster and red tiles
  praha: {
    sky: { top: 0x2a7fd4, horizon: 0xd3ecf6 },
    sun: { color: 0xfff0d2, intensity: 2.8, dir: [0.5, 0.75, -0.42] },
    hemi: { sky: 0xdcefff, ground: 0xc4b59d, intensity: 2.0 },
    fog: [200, 780], cloud: 0xffffff,
    ground: [0xc9bda9, 0xd6ccba, 0xb9ac97], park: 0x6fae49,
    road: '#5a5e66', kerb: [0xf7f5ee, 0xd42a2a], wall: [0xf7f5ee, 0xd42a2a, 0x1d4f9c], dust: 0xc9bda9, lit: false, night: false,
    buildings: {
      walls: [0xf3d58f, 0xeab38c, 0xdfe6c4, 0xf6ead0, 0xbcd3e6, 0xefc2bd, 0xe8d9b5, 0xcfe0d2], roofs: [0xc4512f, 0xb54428, 0xd1613a, 0xa83e26],
      pitched: 0.94, floors: [3, 5], window: 'framed',
    },
  },
  // Modernist city in low golden sun: white blocks, flat roofs, ribbon windows
  brno: {
    sky: { top: 0x3a86bd, horizon: 0xffe0b4 },
    sun: { color: 0xffd6a0, intensity: 3.1, dir: [0.68, 0.55, -0.45] },
    hemi: { sky: 0xfff0dc, ground: 0xc2aa8c, intensity: 2.05 },
    fog: [220, 850], cloud: 0xffe9d0,
    ground: [0xbdb6ac, 0xcac4bb, 0xaaa398], park: 0x86a845,
    road: '#5c5a5c', kerb: [0xf7f5ee, 0x14a08f], wall: [0xf7f5ee, 0x14a08f, 0xe2571f], dust: 0xc4b69e, lit: false, night: false,
    buildings: {
      walls: [0xf7f3ea, 0xeee6d8, 0xd9dcd9, 0xf3dcb8, 0xe9c9a4, 0xc7d2d4], roofs: [0x8d8a86, 0x6f7377, 0xb6552f],
      pitched: 0.22, floors: [4, 8], window: 'band',
    },
  },
  // Steel town at dusk: brick, chimneys and lit windows
  ostrava: {
    sky: { top: 0x173a5e, horizon: 0xf0a878 },
    sun: { color: 0xffb27a, intensity: 1.9, dir: [0.62, 0.5, -0.5] },
    hemi: { sky: 0x9fc0e6, ground: 0x8a756a, intensity: 2.45 },
    fog: [180, 760], cloud: 0xe6a58c,
    ground: [0x85807d, 0x938e8a, 0x75706e], park: 0x567a42,
    road: '#50535b', kerb: [0xf7f5ee, 0xf2a71b], wall: [0xf7f5ee, 0xf2a71b, 0x2b2f36], dust: 0x9c948e, lit: true, night: false,
    buildings: {
      walls: [0xa8543a, 0x95452f, 0xb9694a, 0x8a5240, 0xc08a66, 0x9e9a94], roofs: [0x4a4d53, 0x5b4038, 0x3e4248],
      pitched: 0.5, floors: [3, 6], window: 'brick',
    },
  },
  // Small town in summer: gardens, cream plaster and red tiles
  brezany: {
    sky: { top: 0x2f86d6, horizon: 0xd8eef5 },
    sun: { color: 0xfff1d6, intensity: 2.8, dir: [0.55, 0.72, 0.42] },
    hemi: { sky: 0xdcefff, ground: 0xa9b58a, intensity: 2.0 },
    fog: [220, 850], cloud: 0xffffff,
    ground: [0x86ac58, 0x94b765, 0x779c4d], park: 0x5f9a42,
    road: '#5b5e64', kerb: [0xf7f5ee, 0xd42a2a], wall: [0xf7f5ee, 0xe2571f, 0x1d5fc4], dust: 0xb9ad8a, lit: false, night: false,
    buildings: {
      walls: [0xf6ead0, 0xf3dca0, 0xf7f3ea, 0xeec79a, 0xf1d3b8, 0xe4e6d4, 0xf0d98c], roofs: [0xc4512f, 0xb54428, 0xa8432c, 0xc9643f, 0x7a4a3c, 0x5d5f63],
      pitched: 0.9, floors: [1, 2], window: 'framed',
    },
  },
};

/** What changes after dark. Each city keeps a tint of its own in the sky. */
const NIGHT: Record<string, Pick<Theme, 'sky' | 'cloud' | 'fog'>> = {
  praha: { sky: { top: 0x050a20, horizon: 0x2c4478 }, cloud: 0x2b3a63, fog: [170, 720] },
  brno: { sky: { top: 0x04111d, horizon: 0x1f5668 }, cloud: 0x24475a, fog: [180, 760] },
  brezany: { sky: { top: 0x060c1e, horizon: 0x2b4a63 }, cloud: 0x2a3c55, fog: [170, 740] },
  ostrava: { sky: { top: 0x0a0a18, horizon: 0x57383f }, cloud: 0x4a3140, fog: [160, 700] },
};

type Air = Pick<Theme, 'sky' | 'sun' | 'hemi' | 'fog' | 'cloud'>;
/** The air under heavy cloud. The sun keeps its place, so that shadows still fall the same way. */
const OVERCAST: Record<'rain' | 'snow', { day: Air; night: Air }> = {
  rain: {
    day: { sky: { top: 0x55636f, horizon: 0x98a4ac }, sun: { color: 0xd5dee6, intensity: 0.9, dir: [0, 1, 0] }, hemi: { sky: 0xc6d1da, ground: 0x8d8a86, intensity: 2.1 }, fog: [50, 460], cloud: 0x74808a },
    night: { sky: { top: 0x060a12, horizon: 0x222e3f }, sun: { color: 0xa9c1ff, intensity: 0.6, dir: [0, 1, 0] }, hemi: { sky: 0x7f97c8, ground: 0x4a4658, intensity: 1.6 }, fog: [45, 420], cloud: 0x1d2736 },
  },
  snow: {
    day: { sky: { top: 0x93a6b8, horizon: 0xd3dce4 }, sun: { color: 0xf4f3ff, intensity: 1.15, dir: [0, 1, 0] }, hemi: { sky: 0xdfe9f5, ground: 0xb4bcc6, intensity: 1.85 }, fog: [45, 400], cloud: 0xb9c6d1 },
    night: { sky: { top: 0x0b1120, horizon: 0x38455f }, sun: { color: 0xb4c6ff, intensity: 0.7, dir: [0, 1, 0] }, hemi: { sky: 0x8299cc, ground: 0x565a70, intensity: 1.35 }, fog: [40, 380], cloud: 0x2c374c },
  },
};

/** Mix a little of one colour into another. */
const mix = (a: number, b: number, share: number) =>
  [16, 8, 0].reduce((sum, s) => sum + (Math.round(((a >> s) & 255) * (1 - share) + ((b >> s) & 255) * share) << s), 0);

export function themeFor(map: string, night: boolean, weather: Weather = 'clear'): Theme {
  const day = DAY[map], theme: Theme = night ? {
    ...day, ...NIGHT[map], lit: true, night: true, weather,
    sun: { color: 0xa9c1ff, intensity: 1.3, dir: day.sun.dir },
    hemi: { sky: 0x7f97d8, ground: 0x4a4658, intensity: 1.6 },
  } : { ...day, weather };
  if (weather === 'clear') return theme;
  const air = OVERCAST[weather][night ? 'night' : 'day'];
  return {
    // Windows and street lamps come on under dark clouds. Each city keeps a hint of its own sky.
    ...theme, ...air, lit: true, sun: { ...air.sun, dir: day.sun.dir },
    sky: { top: mix(air.sky.top, theme.sky.top, 0.15), horizon: mix(air.sky.horizon, theme.sky.horizon, 0.15) },
    dust: weather === 'snow' ? 0xeff4f9 : theme.dust,
  };
}
