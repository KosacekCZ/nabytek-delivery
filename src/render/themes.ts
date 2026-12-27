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

const DAY: Record<string, Theme> = {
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
};

/** What changes after dark. Each city keeps a tint of its own in the sky. */
const NIGHT: Record<string, Pick<Theme, 'sky' | 'cloud' | 'fog'>> = {
  praha: { sky: { top: 0x050a20, horizon: 0x2c4478 }, cloud: 0x2b3a63, fog: [170, 720] },
  brno: { sky: { top: 0x04111d, horizon: 0x1f5668 }, cloud: 0x24475a, fog: [180, 760] },
  ostrava: { sky: { top: 0x0a0a18, horizon: 0x57383f }, cloud: 0x4a3140, fog: [160, 700] },
};

export const themeFor = (map: string, night: boolean): Theme => (night ? {
  ...DAY[map], ...NIGHT[map], lit: true, night: true,
  sun: { color: 0xa9c1ff, intensity: 1.3, dir: DAY[map].sun.dir },
  hemi: { sky: 0x7f97d8, ground: 0x4a4658, intensity: 1.6 },
} : DAY[map]);
