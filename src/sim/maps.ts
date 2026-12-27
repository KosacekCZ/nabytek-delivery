export interface MapDef {
  id: string;
  name: string;
  /** Start line position, on the straight between the last corner and the first. */
  start: [number, number];
  /** Street corners in driving order: position and corner radius. */
  corners: [x: number, z: number, radius: number][];
  scale: number;
  /** Share of dry-road grip the surface gives. */
  grip: number;
  /** Ground height under the road. */
  height(x: number, z: number): number;
}

export const MAPS: MapDef[] = [
  {
    id: 'praha', name: 'Praha', scale: 1.27, grip: 1, start: [0, 0],
    corners: [
      [230, 0, 35], [230, 150, 30], [400, 190, 38], [420, 420, 42], [250, 500, 45], [170, 330, 36], [60, 350, 32],
      [40, 540, 42], [-180, 560, 45], [-230, 400, 34], [-90, 300, 36], [-110, 170, 34], [-400, 200, 42], [-400, 0, 45],
    ],
    height: (x, z) => 6 + 3 * Math.sin(x * 0.006 + 0.8) * Math.cos(z * 0.0055) + 1.2 * Math.sin(z * 0.011 + x * 0.004),
  },
  {
    id: 'brno', name: 'Brno', scale: 1.28, grip: 1, start: [0, 0],
    corners: [
      [300, 0, 50], [420, 120, 45], [420, 300, 40], [280, 340, 35], [260, 480, 40], [430, 560, 45], [380, 720, 50],
      [150, 700, 45], [90, 520, 40], [100, 330, 36], [-60, 300, 38], [-90, 480, 45], [-70, 660, 48], [-280, 700, 50],
      [-380, 540, 45], [-250, 400, 38], [-270, 230, 38], [-430, 180, 42], [-440, 0, 45],
    ],
    height: (x, z) => 7 + 4.5 * Math.sin(x * 0.005 - 0.4) * Math.cos(z * 0.0045 + 0.4) + 1.2 * Math.sin(z * 0.01 - x * 0.006),
  },
  {
    id: 'ostrava', name: 'Ostrava', scale: 1.14, grip: 0.95, start: [0, 0],
    corners: [
      [180, 0, 36], [200, 130, 32], [60, 160, 32], [80, 300, 33], [250, 300, 36], [340, 180, 40], [460, 240, 38],
      [450, 430, 42], [280, 450, 38], [240, 590, 42], [60, 580, 38], [20, 440, 33], [-110, 420, 36], [-130, 570, 40],
      [-310, 560, 42], [-330, 400, 36], [-230, 300, 36], [-90, 290, 33], [-80, 150, 32], [-260, 130, 36], [-330, 0, 42],
    ],
    height: (x, z) => 6 + 2 * Math.sin(x * 0.007 + 0.2) * Math.cos(z * 0.006) + 0.8 * Math.sin(z * 0.012),
  },
];
