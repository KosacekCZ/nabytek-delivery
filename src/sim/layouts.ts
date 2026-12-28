import { hill, River } from './river.ts';

/** Narrow and cobbled, ordinary, or wide with a tram line down the middle. */
export type StreetKind = 'lane' | 'street' | 'avenue';
/** `yard` is an industrial site; `church` is a square with a cathedral. */
export type OpenKind = 'park' | 'plaza' | 'yard' | 'church';

/**
 * The street plan of an open city, in metres from its middle. x runs east and z south.
 * Every node needs two streets or more, and streets should meet at 40 degrees or more.
 */
export interface Layout {
  /** Position, and for a roundabout the radius that it adds to the junction. */
  nodes: Record<string, [x: number, z: number, round?: number]>;
  /** The nodes at both ends, and how far the street bows to the left at a third and at two thirds of its length. */
  streets: [ends: string, kind?: StreetKind, bow?: number, bow2?: number][];
  /** Blocks to drive across, by their corners, clockwise on the map. Keep the streets around them nearly straight. */
  open: [kind: OpenKind, corners: string][];
  /** The street where a shift starts. */
  start: string;
  /** Junctions along a closed tram line, in driving order. Not lanes or roundabouts. */
  tram?: string;
  river?: River;
  /** Famous buildings among the houses: which (see render/sights.ts), the street they face, how far along it, and on its left (1) or right (-1). */
  sights: [id: string, street: string, share: number, side: 1 | -1][];
  /** Where the hospital is, in the same way. */
  hospital: [street: string, share: number, side: 1 | -1];
  /** Those that stand free in an open block, solid within `r`, and the way they face. */
  standing: [id: string, x: number, z: number, r: number, heading: number][];
  /** Names for the tram stops along the avenues. */
  stops: string[];
  /** Added to the height of the ground. */
  relief?(x: number, z: number): number;
}

export const LAYOUTS: Record<string, Layout> = {
  // A river with five bridges, winding embankments, and cobbled lanes round the Old Town square in its bend
  praha: {
    nodes: {
      E1: [-60, 330], E2: [-62, 200], E3: [-75, 85], E4: [-40, -30], E5: [40, -95], E6: [150, -125], E7: [265, -135], E8: [375, -165],
      S1: [35, 5], S2: [118, -12], S3: [126, 80], S4: [32, 92], M1: [215, -25], M2: [228, 75], N2: [38, 190], N3: [132, 185], N4: [238, 180],
      P2: [50, 305, 13], W: [240, 325], V1: [340, -55], V2: [350, 60], V3: [350, 190, 14], V4: [345, 325],
      L1: [-180, 335], L2: [-178, 200], L3: [-185, 85], L4: [-155, -40], L5: [-78, -150], L6: [35, -215], L7: [160, -245], L8: [275, -272],
      D: [-195, -235, 17], T1: [-70, -285], T2: [50, -322], T3: [180, -345], H1: [-305, -120], H2: [-290, 10], H3: [-305, 135], H4: [-295, 285], X1: [-350, -275],
    },
    streets: [
      ['E1 E2', 'street', 4], ['E2 E3', 'street', -5], ['E3 E4', 'street', 6], ['E4 E5', 'street', 10], ['E5 E6', 'street', 6], ['E6 E7'], ['E7 E8', 'street', -6],
      ['S1 S2', 'lane'], ['S2 S3', 'lane'], ['S3 S4', 'lane'], ['S4 S1', 'lane'], ['E3 S4', 'lane', 8, -8], ['E4 S1', 'lane', -7], ['E5 S1', 'lane', 9, -7],
      ['E6 S2', 'lane', 5, -5], ['S2 M1', 'lane', -4, 5], ['S3 M2', 'lane', -7, 7], ['M1 M2', 'lane', 10], ['E7 M1', 'street', -8], ['S4 N2', 'lane', 8], ['S3 N3', 'lane', -6, 6],
      ['E2 N2', 'avenue'], ['N2 N3', 'avenue'], ['N3 N4'], ['M2 N4'], ['N3 W', 'avenue'], ['N4 W', 'street', 7], ['N2 P2'], ['E1 P2'], ['P2 W', 'street', -14],
      ['N4 V3'], ['M2 V2', 'street', 6], ['M1 V1', 'street', -8], ['V1 V2', 'street', 5], ['V2 V3'], ['V3 V4'], ['W V4'], ['E8 V1', 'street', 12],
      ['L3 E3', 'lane'], ['L2 E2', 'avenue'], ['L1 E1'], ['L6 E5'], ['L8 E7'],
      ['L1 L2'], ['L2 L3', 'street', 6], ['L3 L4', 'street', -5], ['L4 L5', 'street', -8], ['L5 L6'], ['L6 L7', 'street', 7], ['L7 L8'],
      ['L5 D', 'street', 3], ['L5 T1'], ['T1 T2'], ['T2 L6'], ['T2 T3', 'street', 5], ['T3 L7'], ['T3 L8'], ['D T1'], ['D X1'], ['D H1', 'street', -4], ['X1 H1', 'street', 6],
      ['H1 L4', 'lane', 9, -9], ['H1 H2', 'street', -12], ['H2 L3', 'lane', 12, -9], ['H2 H3', 'lane', 12], ['H3 L2'], ['H3 H4'], ['H4 L1'],
    ],
    open: [['plaza', 'S1 S2 S3 S4'], ['park', 'T1 T2 L6 L5'], ['park', 'H3 L2 L1 H4']],
    start: 'E2 N2',
    // Along both embankments and over two bridges
    tram: 'W N3 N2 E2 L2 L3 L4 L5 L6 E5 E6 E7 M1 V1 V2 M2 N4',
    sights: [['tyn', 'S2 S3', 0.5, 1], ['theatre', 'E2 E3', 0.45, -1], ['dancing', 'E1 E2', 0.6, -1], ['museum', 'N4 W', 0.5, 1], ['nicholas', 'L2 L3', 0.5, 1]],
    hospital: ['P2 W', 0.5, 1],
    standing: [['orloj', 58, 64, 6.4, 2.4], ['petrin', -265, 254, 6.2, 0], ['metronome', 3, -227, 4.6, 0.5]],
    stops: ['Národní třída', 'Staroměstská', 'Karlovo náměstí', 'Malostranská'],
    river: new River([[-130, 620], [-120, 420], [-121, 260], [-130, 110], [-98, -20], [-20, -130], [95, -178], [230, -196], [340, -245], [480, -300], [680, -330]], 26, 12),
    relief: (x, z) => 13 * hill(x + 330, z + 40, 170),
  },
  // Ring roads round a cathedral on its hill, with streets fanning out from it
  brno: {
    nodes: {
      C1: [-48, -46], C2: [46, -50], C3: [50, 46], C4: [-44, 50],
      I0: [0, -145], I1: [138, -78], I2: [142, 70], I3: [6, 146], I4: [-134, 78], I5: [-140, -70],
      M0: [4, -250, 14], M1: [150, -212], M2: [252, -122], M3: [285, 10], M4: [250, 132, 14], M5: [142, 218], M6: [0, 255], M7: [-142, 224], M8: [-246, 128, 15], M9: [-292, -5], M10: [-250, -130], M11: [-134, -220],
      O0: [30, -365], O1: [205, -335], O2: [345, -225], O3: [405, -40, 16], O4: [385, 130], O5: [250, 290], O6: [80, 368], O7: [-110, 350], O8: [-285, 285], O9: [-400, 170], O10: [-420, -30], O11: [-360, -215], O12: [-190, -330],
    },
    streets: [
      ['C1 C2', 'lane'], ['C2 C3', 'lane'], ['C3 C4', 'lane'], ['C4 C1', 'lane'], ['C1 I0', 'lane', -5], ['C2 I1', 'lane', 6], ['C3 I3', 'lane', -6], ['C4 I4', 'lane', 6],
      ['I0 I1', 'avenue', 17], ['I1 I2', 'avenue', 18], ['I2 I3', 'avenue', 17], ['I3 I4', 'avenue', 17], ['I4 I5', 'avenue', 18], ['I5 I0', 'avenue', 17],
      ['I0 M0'], ['I1 M2', 'street', -5], ['I2 M4'], ['I3 M6', 'street', 5], ['I4 M8'], ['I5 M10', 'street', -6], ['I1 M1'],
      ['M0 M1', 'street', 8], ['M1 M2', 'street', 10], ['M2 M3', 'street', 9], ['M3 M4', 'street', 8], ['M4 M5', 'street', 9], ['M5 M6', 'street', 9], ['M7 M8', 'street', 9], ['M8 M9', 'street', 10], ['M10 M11', 'street', 10], ['M11 M0', 'street', 8],
      ['M0 O0'], ['M1 O1'], ['M2 O2'], ['M3 O3'], ['M4 O4'], ['M5 O5'], ['M6 O6'], ['M6 M7'], ['M7 O7'], ['M8 O8'], ['M8 O9'], ['M9 O10'], ['M10 O11'], ['M11 O12'], ['M9 M10', 'street', 9],
      ['O0 O1', 'street', 14], ['O1 O2', 'street', 15], ['O2 O3', 'street', 17], ['O3 O4', 'street', 12], ['O4 O5', 'street', 18], ['O5 O6', 'street', 15], ['O6 O7', 'street', 12],
      ['O7 O8', 'street', 12], ['O8 O9', 'street', 16], ['O9 O10', 'street', 16], ['O10 O11', 'street', 15], ['O11 O12', 'street', 17], ['O12 O0', 'street', 16],
    ],
    open: [['church', 'C1 C2 C3 C4'], ['park', 'M7 M6 O6 O7'], ['plaza', 'I1 M2 M3 I2']],
    start: 'I2 I3',
    sights: [['oldhall', 'I4 I5', 0.22, -1], ['janacek', 'I1 I2', 0.5, -1], ['redchurch', 'I5 M10', 0.5, 1], ['pavilion', 'M8 M9', 0.5, 1], ['tugendhat', 'O2 O3', 0.5, -1]],
    hospital: ['M4 M5', 0.5, -1],
    standing: [['jost', 180, -52, 2.6, 0.8]],
    stops: ['Česká', 'Hlavní nádraží', 'Moravské náměstí', 'Malinovského náměstí', 'Šilingrovo náměstí', 'Komenského náměstí'],
    relief: (x, z) => 17 * hill(x, z, 270),
  },
  // Long straight avenues, one of them diagonal, a crescent in the west and works yards between them
  ostrava: {
    nodes: {
      A0: [-490, 62], A1: [-335, 42, 18], A2: [-190, 24], A3: [-50, 6], A4: [100, -13], A5: [250, -32, 17], A6: [385, -49], A7: [500, -64],
      K1: [-487, -78], K2: [-375, -218], K3: [-255, -215], N2: [-205, -115], N3: [-62, -133], N4: [84, -152], N5: [236, -171], N6: [372, -188, 15],
      U3: [-78, -262], U4: [68, -282], U5: [222, -302], G0: [-470, 195], G1: [-318, 185], S2: [-172, 166], S3: [-32, 148], S4: [118, 129, 15], S5: [268, 110], S6: [405, 93],
      Q2: [-155, 290], R3: [-15, 285], R4: [135, 268], R5: [285, 248, 13],
    },
    streets: [
      ['A0 A1', 'avenue'], ['A1 A2', 'avenue'], ['A2 A3', 'avenue'], ['A3 A4', 'avenue'], ['A4 A5', 'avenue'], ['A5 A6', 'avenue'], ['A6 A7', 'avenue'],
      ['R3 S4', 'avenue'], ['S4 A5', 'avenue'], ['A5 N6', 'avenue'], ['N2 N3'], ['N3 N4'], ['N4 N5'], ['N5 N6'], ['U3 U4'], ['U4 U5'], ['N3 U3'], ['N4 U4'], ['N5 U5'], ['N6 U5'],
      ['A2 N2'], ['A3 N3'], ['A4 N4'], ['A5 N5'], ['A6 N6'], ['A7 N6', 'street', -24], ['A0 K1', 'street', 20], ['K1 K2', 'street', 22], ['K2 K3', 'street', 14], ['K3 N2', 'street', 8], ['K3 U3'],
      ['A1 K1'], ['A1 K2'], ['A1 N2'], ['A0 G0'], ['G0 G1'], ['G1 A1'], ['G1 S2'], ['G1 Q2'], ['S2 S3'], ['S3 S4'], ['S4 S5'], ['S5 S6'], ['A2 S2'], ['A3 S3'], ['A5 S5'], ['A6 S6'], ['A7 S6', 'street', 16],
      ['S2 Q2'], ['Q2 R3'], ['R3 R4'], ['R4 R5'], ['R4 S4'], ['R5 S5'], ['R5 S6', 'street', -18], ['S3 R3'],
    ],
    open: [['yard', 'U4 U5 N5 N4'], ['yard', 'A5 A6 S6 S5'], ['park', 'S2 S3 R3 Q2'], ['plaza', 'N2 N3 A3 A2']],
    start: 'A3 A4',
    sights: [['cityhall', 'N2 N3', 0.5, 1], ['saviour', 'S3 S4', 0.5, 1], ['castle', 'G1 S2', 0.5, 1], ['gong', 'N4 N5', 0.5, -1]],
    hospital: ['A3 S3', 0.5, 1],
    standing: [['letters', -127, -26, 1.5, 0]],
    stops: ['Nová radnice', 'Náměstí Republiky', 'Karolina', 'Stodolní', 'Dolní Vítkovice', 'Výstaviště', 'Elektra', 'Hlavní nádraží'],
  },
};
