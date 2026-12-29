import { RELIEF } from './brezanyRelief.ts';
import { hill, River } from './river.ts';

export interface MapDef {
  id: string;
  name: string;
  /** Start line position, on the straight between the last corner and the first. */
  start: [number, number];
  /** Street corners in driving order: position and corner radius. */
  corners: [x: number, z: number, radius: number][];
  /** Roundabouts, near the road and clear of tight corners. The road leads straight at them, and vans may pass on either side. */
  rounds: [x: number, z: number][];
  /** Metres for each unit of the plan above. */
  scale: number;
  /** Share of dry-road grip the surface gives. */
  grip: number;
  /** Ground height under the road. */
  height(x: number, z: number): number;
  /** In metres. */
  river?: River;
  /** Where the road is cobbled, as circles in metres. */
  cobbles: [x: number, z: number, radius: number][];
}

/** Smooth ground through the height grid of Dolní Břežany, by cubic B-splines. Takes metres of the real town. */
function brezanyGround(x: number, z: number) {
  const { x0, z0, step, rows } = RELIEF, u = (x - x0) / step, v = (z - z0) / step, i = Math.floor(u), j = Math.floor(v);
  const weights = (t: number) => [(1 - t) ** 3 / 6, (3 * t ** 3 - 6 * t * t + 4) / 6, (-3 * t ** 3 + 3 * t * t + 3 * t + 1) / 6, t ** 3 / 6];
  const across = weights(u - i), down = weights(v - j), clamp = (n: number, top: number) => Math.max(0, Math.min(top, n));
  let h = 0;
  for (let b = 0; b < 4; b++) {
    const row = rows[clamp(j - 1 + b, rows.length - 1)];
    for (let a = 0; a < 4; a++) h += down[b] * across[a] * row[clamp(i - 1 + a, row.length - 1)];
  }
  return h - 326;
}

const vltava = new River([[-130, 1000], [-110, 640], [-115, 340], [-112, 190], [-55, 40], [50, -45], [220, -72], [430, -62], [760, -100], [1100, -60]], 27, 6.5);

export const MAPS: MapDef[] = [
  {
    // Down from the castle, over the river into the lanes of the Old Town, along the embankment and back over a bridge
    id: 'praha', name: 'Praha', scale: 1, grip: 1, start: [130, -190],
    corners: [
      [-60, -170, 90], [-190, -110, 60], [-340, -160, 45], [-390, 20, 42], [-215, 90, 27], [-365, 215, 27], [-270, 345, 45],
      [30, 345, 34], [30, 530, 38], [210, 540, 34], [215, 410, 30], [425, 395, 36], [425, 215, 34], [170, 235, 34], [55, 130, 60], [190, 45, 80], [500, 50, 40], [510, -180, 45],
    ],
    rounds: [[320, -185], [-187, 345]],
    height: (x, z) => vltava.valley(8 + 3 * Math.sin(x * 0.006 + 0.8) * Math.cos(z * 0.0055) + 13 * hill(x + 400, z - 40, 330), x, z),
    river: vltava, cobbles: [[190, 400, 235], [-330, 110, 150]],
  },
  {
    // Fast sweeps round the outer ring, then in and once round the cathedral hill
    id: 'brno', name: 'Brno', scale: 1.28, grip: 1, start: [-60, 430],
    corners: [
      [330, 430, 130], [500, 170, 150], [470, -150, 130], [270, -350, 140], [-30, -345, 48], [-25, -165, 42], [150, -150, 90], [200, 40, 110], [80, 190, 90],
      [-110, 170, 90], [-195, 30, 80], [-170, -130, 45], [-400, -190, 75], [-480, 60, 170], [-400, 330, 130], [-230, 430, 110],
    ],
    rounds: [[140, 430], [120, -348], [-285, -160]],
    height: (x, z) => 6 + 2.5 * Math.sin(x * 0.005 - 0.4) * Math.cos(z * 0.0045 + 0.4) + 15 * hill(x, z - 10, 420),
    cobbles: [[0, 10, 330]],
  },
  {
    // One very long avenue, then zigzags on long diagonals between the works
    id: 'ostrava', name: 'Ostrava', scale: 1.08, grip: 0.95, start: [60, 85],
    corners: [
      [560, 40, 40], [530, -170, 40], [150, -60, 36], [330, -370, 36], [60, -430, 45], [-110, -100, 40], [-250, -380, 40], [-440, -340, 80],
      [-600, -130, 110], [-560, 145, 60],
    ],
    rounds: [[250, 67], [-200, 111], [340, -115]],
    height: (x, z) => 6 + 2 * Math.sin(x * 0.007 + 0.2) * Math.cos(z * 0.006) + 0.8 * Math.sin(z * 0.012),
    cobbles: [],
  },
  {
    // The real streets, a fifth larger. Down Pražská, by the school and the Pazderák pond to the castle, along 5. května past the
    // town hall and ELI Beamlines, then Trnková, V Úvozu, V Půstkách, Jasmínová, Pampelišková, Za Sídlištěm and Ke Kapličce
    id: 'brezany', name: 'Dolní Břežany', scale: 1.2, grip: 1, start: [285, -646],
    corners: [
      [193, -416, 28], [272, -388, 24], [185, -310, 45], [189, -255, 60], [190, -60, 120], [222, 45, 90], [255, 103, 40], [215, 157, 28],
      [60, 52, 150], [0, -7, 80], [-115, 16, 90], [-175, 0, 60], [-243, 56, 45], [-363, 33, 80], [-475, -128, 80], [-493, -225, 60], [-466, -285, 100],
      [-407, -505, 26], [-472, -539, 26], [-413, -747, 40], [-127, -668, 120], [75, -679, 45], [147, -884, 40], [357, -814, 40],
    ],
    rounds: [[0, -7], [-363, 33], [-475, -128]],
    height: (x, z) => brezanyGround(x / 1.2, z / 1.2),
    cobbles: [],
  },
];
