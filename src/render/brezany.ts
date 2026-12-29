import * as THREE from 'three';
import { TRACK } from '../sim/config.ts';
import type { MapDef } from '../sim/maps.ts';
import { BLOCKS, FIELDS, HOUSES, PARKS, PONDS, STREETS, WOODS } from './brezanyData.ts';
import { Chunks, FLOOR, gable, plantTrees, type Tree } from './city.ts';
import { banner, groundColor, type Distance, type Ground, type Site } from './environment.ts';
import { box, Quads, random, tint } from './geo.ts';
import { corners, overlap, type Lot } from './sightLots.ts';
import { SightBuilder, type STANDING } from './sights.ts';
import type { Theme } from './themes.ts';
import { asRoad, weatherproof } from './weather.ts';

type Pt = [x: number, z: number];
type Pen = Parameters<(typeof STANDING)[string]>[0];

/** Nothing solid may stand closer to the centreline than this. */
const CLEAR = TRACK.wall + 5;
/** How deep a pond is dug, and how far its water is below the lowest place on the shore. */
const DEEP = 2.6, WATER = 0.35;
/** Squares: middle and radius in town metres. */
const PAVED: [x: number, z: number, r: number][] = [[-152, 52, 26], [-108, 60, 22], [15, -162, 48], [-262, 72, 16]];

const rows = (text: string) => text.trim().split('\n').map((row) => row.split(' ').map(Number));

/** An outline with its bounds, to skip most of the work. */
class Shape {
  readonly points: Pt[] = [];
  readonly x0: number; readonly x1: number; readonly z0: number; readonly z1: number;
  constructor(row: number[], scale: number) {
    for (let i = 0; i < row.length; i += 2) this.points.push([row[i] * scale, row[i + 1] * scale]);
    const xs = this.points.map((p) => p[0]), zs = this.points.map((p) => p[1]);
    [this.x0, this.x1, this.z0, this.z1] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
  }

  has(x: number, z: number) {
    if (x < this.x0 || x > this.x1 || z < this.z0 || z > this.z1) return false;
    let inside = false;
    this.points.forEach(([ax, az], i) => {
      const [bx, bz] = this.points[(i + 1) % this.points.length];
      if (az > z !== bz > z && x < ax + ((z - az) / (bz - az)) * (bx - ax)) inside = !inside;
    });
    return inside;
  }

  /** Metres from the edge, negative inside. Only rough when far away. */
  edge(x: number, z: number) {
    const away = Math.hypot(Math.max(this.x0 - x, x - this.x1, 0), Math.max(this.z0 - z, z - this.z1, 0));
    if (away > 30) return away;
    const best = Math.min(...this.points.map(([ax, az], i) => {
      const [bx, bz] = this.points[(i + 1) % this.points.length], ux = bx - ax, uz = bz - az;
      const t = Math.max(0, Math.min(1, ((x - ax) * ux + (z - az) * uz) / (ux * ux + uz * uz || 1)));
      return Math.hypot(x - ax - ux * t, z - az - uz * t);
    }));
    return this.has(x, z) ? -best : best;
  }
}

/** The real Dolní Břežany round its race circuit: ground, ponds, and where everything stands. */
export class Town {
  readonly ponds: { shape: Shape; level: number }[];
  readonly woods: Shape[];
  readonly parks: Shape[];
  private fields: Shape[];

  constructor(readonly map: Pick<MapDef, 'scale' | 'height'>, private distance: Distance) {
    const shapes = (text: string) => rows(text).map((row) => new Shape(row, map.scale));
    this.ponds = shapes(PONDS).map((shape) => ({ shape, level: Math.min(...shape.points.map(([x, z]) => map.height(x, z))) - WATER }));
    [this.woods, this.parks, this.fields] = [WOODS, PARKS, FIELDS].map(shapes);
  }

  /** Metres from the nearest water, negative over it. The race road is wider than the real one, and pushes the shore away. */
  bank(x: number, z: number) {
    const shore = Math.min(...this.ponds.map(({ shape }) => shape.edge(x, z)));
    return shore < 0 ? Math.max(shore, CLEAR + 1 - this.distance(x, z)) : shore;
  }

  /** What the ponds take off the height of the ground. */
  bed(x: number, z: number) {
    const pond = this.ponds.find(({ shape }) => shape.has(x, z));
    if (!pond) return 0;
    const t = Math.max(0, Math.min(1, -this.bank(x, z) / 7));
    return (pond.level - DEEP - this.map.height(x, z)) * t * t * (3 - 2 * t);
  }

  ground(theme: Theme): Ground {
    const lawn = groundColor(theme), [wood, park, field, paving] = [0x4f7a38, theme.park, 0xc9b56a, 0xb9b2a6].map((c) => new THREE.Color(c)), { scale } = this.map;
    return (x, z, dist) => {
      if (PAVED.some(([px, pz, r]) => Math.hypot(x - px * scale, z - pz * scale) < r * scale)) return paving.clone();
      const c = lawn(x, z, dist);
      if (this.woods.some((s) => s.has(x, z))) return c.lerp(wood, 0.8);
      if (this.parks.some((s) => s.has(x, z))) return c.lerp(park, 0.7);
      return this.fields.some((s) => s.has(x, z)) ? c.lerp(field, 0.8) : c;
    };
  }

  /** Moves a lot straight back from the race road until it is clear, or gives up. */
  settle(lot: Lot): Lot | null {
    const near = (l: Lot) => {
      const c = corners(l);
      return Math.min(...c.flatMap((a, i) => { const b = c[(i + 1) % 4]; return [this.distance(a.x, a.z), this.distance((a.x + b.x) / 2, (a.z + b.z) / 2)]; }));
    };
    let at = lot;
    for (let i = 0; i < 5; i++) {
      const short = CLEAR - near(at);
      if (short <= 0) return at;
      const gx = this.distance(at.x + 1, at.z) - this.distance(at.x - 1, at.z), gz = this.distance(at.x, at.z + 1) - this.distance(at.x, at.z - 1), l = Math.hypot(gx, gz);
      if (l < 0.1) return null;
      at = { ...at, x: at.x + (gx / l) * (short + 0.3), z: at.z + (gz / l) * (short + 0.3) };
      if (Math.hypot(at.x - lot.x, at.z - lot.z) > 16) return null;
    }
    return null;
  }

  /** Plain houses that found room, and the famous buildings. */
  plots() {
    const { scale } = this.map, taken: Lot[] = [], sights: (Lot & { build: (p: Pen) => void })[] = [], houses: (Lot & { floors: number; flat: boolean })[] = [];
    for (const { x, z, ...rest } of SIGHTS) {
      const lot = this.settle({ x: x * scale, z: z * scale, ...rest });
      if (!lot) continue;
      taken.push(lot);
      sights.push({ ...lot, build: rest.build });
    }
    for (const [x, z, turn, w, d, floors, flat] of rows(HOUSES)) {
      const lot = this.settle({ x: x * scale, z: z * scale, turn: (turn * Math.PI) / 180, w, d });
      if (!lot || taken.some((o) => overlap(o, lot))) continue;
      taken.push(lot);
      houses.push({ ...lot, floors, flat: flat > 0 });
    }
    return { houses, sights, taken };
  }

  /** Buildings with an outline of their own: the middle, and the corners round it. */
  blocks(taken: Lot[]) {
    const { scale } = this.map;
    return rows(BLOCKS).flatMap(([floors, ...row]) => {
      const { points, x0, x1, z0, z1 } = new Shape(row, 1), cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
      let x = cx * scale, z = cz * scale;
      const shape = points.map(([px, pz]): Pt => [px - cx, pz - cz]);
      const short = () => CLEAR - Math.min(...shape.map(([px, pz]) => this.distance(x + px, z + pz)));
      for (let i = 0, s = short(); s > 0; s = short()) {
        const gx = this.distance(x + 1, z) - this.distance(x - 1, z), gz = this.distance(x, z + 1) - this.distance(x, z - 1), l = Math.hypot(gx, gz);
        if (++i > 5 || l < 0.1) return [];
        x += (gx / l) * (s + 0.3); z += (gz / l) * (s + 0.3);
      }
      if (taken.some((o) => shape.some(([px, pz]) => Math.abs(o.x - x - px) < o.w / 2 && Math.abs(o.z - z - pz) < o.d / 2))) return [];
      return [{ x, z, floors, shape }];
    });
  }
}

export function buildTown(site: Site, town: Town) {
  const { scene, track, theme, distance, surface, bounds: b } = site, r = random(77), chunks = new Chunks(), { walls, roofs } = theme.buildings;
  const pick = <T,>(list: T[]) => list[Math.floor(r() * list.length)], reach = 160;
  const near = (x: number, z: number) => x > b.x0 - reach && x < b.x1 + reach && z > b.z0 - reach && z < b.z1 + reach;
  const { houses, sights, taken } = town.plots(), trees: Tree[] = [];
  const plant = (x: number, z: number, size: number, clear = CLEAR + 1) => {
    if (near(x, z) && distance(x, z) > clear && town.bank(x, z) > 2 && !site.posters.near(x, z, 10)) trees.push({ x, z, size });
  };

  for (const { x, z, turn, w, d, floors, flat } of houses) {
    if (!near(x, z)) continue;
    const m = new THREE.Matrix4().makeRotationY(turn).setPosition(x, track.height(x, z) - 0.1, z), top = floors * FLOOR, shed = w * d < 45, parts: THREE.BufferGeometry[] = [];
    chunks.facade(m, w, d, floors, 0, flat && !shed ? pick([0xf1efe9, 0xdfe1df, 0xe9dcc6]) : pick(walls));
    if (flat || shed) parts.push(box(w + 0.3, 0.6, d + 0.3, 0, top + 0.2, 0, 0xe4e1d9), box(w - 0.6, 0.1, d - 0.6, 0, top + 0.5, 0, 0x7d8084));
    else {
      const rise = Math.min(6, d * 0.42);
      parts.push(gable(w, d, rise, top, pick(roofs)), box(w + 0.1, 0.3, d + 0.7, 0, top, 0, 0xf7f2e6), box(0.7, 1.8, 0.7, w * (r() - 0.5) * 0.6, top + rise * 0.85, d * 0.14, 0x9a5a42));
      // Skylights
      if (r() < 0.6) for (const u of [-0.22, 0.2]) parts.push(box(1, 0.12, 1.3, 0, 0, 0, 0x33485a).rotateX(Math.atan2(rise, d / 2 + 0.45)).translate(w * u, top + rise * 0.52, d * 0.25));
    }
    chunks.solid(m, parts);
    // A tree or two in the garden
    for (let i = 0; i < 2; i++) {
      const a = r() * Math.PI * 2, tx = x + Math.sin(a) * (w * 0.5 + 6), tz = z + Math.cos(a) * (w * 0.5 + 6);
      if (r() < 0.6 && !taken.some((o) => Math.hypot(o.x - tx, o.z - tz) < o.w / 2 + 2.5)) plant(tx, tz, 0.6 + r() * 0.5);
    }
  }
  for (const { x, z, floors, shape } of town.blocks(taken)) {
    if (!near(x, z)) continue;
    const m = new THREE.Matrix4().setPosition(x, track.height(x, z) - 0.1, z), lid = new THREE.Shape(shape.map(([px, pz]) => new THREE.Vector2(px, -pz)));
    chunks.outline(m, shape, floors, pick([...walls, 0xf1efe9, 0xdfe1df]));
    chunks.solid(m, [tint(new THREE.ExtrudeGeometry(lid, { depth: 0.6, bevelEnabled: false }).rotateX(-Math.PI / 2).translate(0, floors * FLOOR - 0.1, 0), pick([0x8a8d90, 0xb7b4ac, 0x9aa67c]))]);
  }
  chunks.build(scene, theme);

  const builder = new SightBuilder(scene, theme);
  for (const { x, z, turn, build } of sights) builder.add(build, x, track.height(x, z) - 0.1, z, turn);
  const lot = sights.find((s) => s.build === eli);
  if (lot) {
    const name = banner('ELI BEAMLINES', '#1f4e7a', '#ffffff', 15, 2.4, theme.night), at = new THREE.Vector3(-13, 9.4, -35.2).applyAxisAngle(new THREE.Vector3(0, 1, 0), lot.turn);
    name.position.set(lot.x + at.x, track.height(lot.x, lot.z) + at.y, lot.z + at.z);
    name.rotation.y = lot.turn + Math.PI;
    scene.add(name);
  }

  buildStreets(site, town);
  buildPonds(site, town);
  const open = (x: number, z: number) => !taken.some((o) => Math.hypot(o.x - x, o.z - z) < Math.max(o.w, o.d) * 0.6 + 2);
  for (const s of town.woods) for (let x = Math.max(s.x0, b.x0 - reach); x < Math.min(s.x1, b.x1 + reach); x += 15) for (let z = Math.max(s.z0, b.z0 - reach); z < Math.min(s.z1, b.z1 + reach); z += 15) {
    const tx = x + r() * 11, tz = z + r() * 11;
    if (s.has(tx, tz) && open(tx, tz)) plant(tx, tz, 1.1 + r() * 0.9);
  }
  // Loose trees in the parks and along the other streets
  for (const s of town.parks) for (let x = s.x0; x < s.x1; x += 24) for (let z = s.z0; z < s.z1; z += 24) {
    const tx = x + r() * 20, tz = z + r() * 20;
    if (r() < 0.6 && s.has(tx, tz) && open(tx, tz)) plant(tx, tz, 0.8 + r() * 0.8);
  }
  for (const [width, ...row] of rows(STREETS)) {
    if (width < 5) continue;
    const { points } = new Shape(row, town.map.scale), off = (width * town.map.scale) / 2 + 3;
    for (let i = 1; i < points.length; i++) {
      const [ax, az] = points[i - 1], [bx, bz] = points[i], l = Math.hypot(bx - ax, bz - az);
      for (let s = 10 + r() * 12; s < l - 8; s += 26 + r() * 14) {
        const side = r() < 0.5 ? 1 : -1, tx = ax + ((bx - ax) * s) / l + ((bz - az) / l) * off * side, tz = az + ((bz - az) * s) / l - ((bx - ax) / l) * off * side;
        if (open(tx, tz)) plant(tx, tz, 0.6 + r() * 0.35);
      }
    }
  }
  // Willows and alders round the ponds
  for (const { shape } of town.ponds) for (const [x, z] of shape.points) {
    const cx = (shape.x0 + shape.x1) / 2, cz = (shape.z0 + shape.z1) / 2, l = Math.hypot(x - cx, z - cz) || 1;
    if (r() < 0.55) plant(x + ((x - cx) / l) * 6, z + ((z - cz) / l) * 6, 0.9 + r() * 0.6);
  }
  // And along the race road, behind the barrier
  const { length } = track;
  for (let s = 14, i = 0; s < length; s += 21, i++) {
    const p = track.pose(s, (i % 2 ? 1 : -1) * 14.6);
    if (open(p.x, p.z)) plant(p.x, p.z, 0.65 + r() * 0.3, 14);
  }
  plantTrees({ ...site, track: { ...track, height: surface } as Site['track'] }, trees);
  return () => {};
}

/** The other streets and paths of the town, laid over the ground where the race does not go. */
function buildStreets(site: Site, town: Town) {
  const { scene, theme, distance, surface, bounds: b } = site, q = new Quads(), up = new THREE.Vector3(0, 1, 0), { scale } = town.map;
  const tar = new THREE.Color(theme.road).multiplyScalar(1.15), stone = new THREE.Color(0xb3ab9c), edge = new THREE.Color(0xc4beb2);
  for (const [width, ...row] of rows(STREETS)) {
    const { points } = new Shape(row, scale), half = (width * scale) / 2;
    for (let i = 1; i < points.length; i++) {
      const [ax, az] = points[i - 1], [bx, bz] = points[i], l = Math.hypot(bx - ax, bz - az), n = Math.ceil(l / 4), nx = (bz - az) / l, nz = (ax - bx) / l;
      for (let k = 0; k < n; k++) {
        const at = (t: number, d: number, lift: number) => { const x = ax + (bx - ax) * t + nx * d, z = az + (bz - az) * t + nz * d; return new THREE.Vector3(x, surface(x, z) + lift, z); };
        const t0 = Math.max(0, k / n - 0.3 / l), t1 = Math.min(1, (k + 1) / n + 0.3 / l), x = ax + ((bx - ax) * (k + 0.5)) / n, z = az + ((bz - az) * (k + 0.5)) / n;
        if (x < b.x0 - 160 || x > b.x1 + 160 || z < b.z0 - 160 || z > b.z1 + 160 || distance(x, z) < TRACK.wall + 2.5 + half * 0.6 || town.bank(x, z) < 1) continue;
        const strip = (d0: number, d1: number, lift: number, color: THREE.Color) => q.add(at(t0, d1, lift), at(t0, d0, lift), at(t1, d0, lift), at(t1, d1, lift), color, up);
        if (width >= 5) {
          strip(-half - 1.4, half + 1.4, 0.07, edge);
          strip(-half, 0, 0.1, tar);
          strip(0, half, 0.1, tar);
        } else strip(-half, half, 0.09, width >= 4 ? tar : stone);
      }
    }
  }
  const mesh = new THREE.Mesh(q.build(), asRoad(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 })));
  mesh.receiveShadow = true;
  scene.add(mesh);
}

function buildPonds({ scene, theme }: Site, town: Town) {
  const material = weatherproof(new THREE.MeshPhongMaterial({ color: 0x4a8a94, side: THREE.DoubleSide, shininess: 90, specular: 0x9fd0e8 }));
  if (theme.lit) material.color.multiplyScalar(theme.night ? 0.5 : 0.8);
  for (const { shape, level } of town.ponds) {
    const water = new THREE.ShapeGeometry(new THREE.Shape(shape.points.map(([x, z]) => new THREE.Vector2(x, -z)))).rotateX(-Math.PI / 2).translate(0, level - 0.5, 0);
    const mesh = new THREE.Mesh(water, material);
    mesh.receiveShadow = true;
    scene.add(mesh);
  }
}

const WHITE = 0xf6f3ec, TILE = 0xd9622b, COPPER = 0xa8593a, GRASS = 0x86a24e, STEEL = 0xaab2b8, WOOD = 0xb97a43;

/** The Renaissance castle: four wings round a court, a tower with a copper cap on the west side, and the chapel at its north-west corner. North is local -z. */
function castle(p: Pen) {
  const half = 17.5, wing = 10, eaves = 11, mid = half - wing / 2;
  for (const s of [1, -1]) {
    p.box(half * 2, eaves + 2, wing, 0, -2, s * mid, WHITE);
    p.box(wing, eaves + 2, half * 2 - wing * 2, s * mid, -2, 0, WHITE);
    p.ridge(half * 2 + 0.8, wing + 0.9, 5.6, 0, eaves, s * mid, TILE);
    p.gable(wing + 0.9, half * 2 - wing, 5.6, s * mid, eaves, 0, TILE);
    p.box(half * 2 + 0.5, 0.35, wing + 0.5, 0, eaves - 0.3, s * mid, 0xe6e0d2);
  }
  for (const turn of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) p.windows(6, 2, 26, 2.4, 4.6, half + 0.05, 1.2, 1.9, { turn, frame: 0xe2dccd });
  const tx = -half - 1.4;
  p.box(6.6, 23.5, 6.6, tx, -2, 1, WHITE);
  p.box(7.3, 0.5, 7.3, tx, 21.3, 1, 0xe6e0d2);
  p.windows(1, 4, 0, 4, 4.4, -tx + 3.35, 0.9, 1.4, { x: 1, turn: -Math.PI / 2, frame: 0xe2dccd });
  p.turned([[4.9, 0], [4.7, 0.9], [4.3, 2.2], [3.2, 3.5], [1.7, 4.3], [1.5, 4.6]], tx, 21.7, 1, COPPER, 8);
  p.round(1.35, 1.35, 3, tx, 26.2, 1, COPPER, 8);
  p.turned([[1.9, 0], [1.8, 0.5], [1.1, 1.2], [1, 1.6]], tx, 29.2, 1, COPPER, 8);
  p.round(0.85, 0.85, 1.7, tx, 30.7, 1, COPPER, 8);
  p.round(0.05, 1.2, 3, tx, 32.4, 1, COPPER, 8);
  p.ball(0.3, tx, 35.6, 1, 0xe0b040);
  // Porch with a balcony, north of the tower
  p.box(3.6, 4, 7.4, -half - 1.7, 0, -7, WHITE);
  p.box(4, 0.3, 7.8, -half - 1.7, 4, -7, 0x6b6f74);
  for (const z of [-9, -5]) p.pane(0.2, 2.8, 2.2, -half - 3.5, 0, z);
  // Chapel of St Mary Magdalene
  const cx = -9.6, cz = -26.4;
  p.box(10, 11, 18, cx, -2, cz, WHITE);
  p.gable(10.8, 18.4, 6.4, cx, 9, cz, TILE);
  p.round(4.4, 4.4, 10, cx, -2, cz - 9, WHITE, 18);
  p.round(0.1, 4.8, 4, cx, 8, cz - 9, TILE, 18);
  for (const s of [1, -1]) for (const z of [-6, -1.5, 3]) {
    p.box(0.2, 5.2, 1.9, cx + s * 5.02, 2.6, cz + z, 0xe2dccd);
    p.pane(0.3, 4.6, 1.3, cx + s * 5.02, 2.9, cz + z);
  }
  p.box(1.8, 3.6, 1.8, cx, 14, cz + 5, WHITE);
  p.spire(2.3, 2.6, cx, 17.6, cz + 5, COPPER);
  p.box(0.15, 1.6, 0.15, cx, 20.1, cz + 5, 0xe0b040);
  p.box(0.8, 0.15, 0.15, cx, 21, cz + 5, 0xe0b040);
}

/** ELI Beamlines offices: a blue glass block and a timber one under a wide steel canopy. */
function eli(p: Pen) {
  const wall = (w: number, d: number, x: number, z: number, h: number) => {
    p.box(w, h + 2, d, x, -2, z, 0x274a63);
    for (let y = 1; y < h - 1; y += 3.6) {
      p.pane(w + 0.3, 2.7, d + 0.3, x, y, z, 0x3f6f92);
      p.box(w + 0.5, 0.25, d + 0.5, x, y + 3, z, 0x8fa3b0);
    }
  };
  wall(20, 68, -13, 0, 13);
  wall(30, 18, 8, 25, 13);
  p.box(15, 7, 38, 15, 2.6, -14, WOOD);
  for (let y = 3.2; y < 9.4; y += 0.8) p.box(15.3, 0.25, 38.3, 15, y, -14, 0x8f5a2e);
  p.box(13, 4.8, 34, 15, -2, -14, 0xd8d4cb);
  for (let x = -26; x <= 26; x += 13) for (let z = -39; z <= 39; z += 13) if (Math.abs(x) === 26 || Math.abs(z) === 39) p.round(0.3, 0.3, 17.4, x, -2, z, STEEL, 8);
  for (let x = -29; x <= 29; x += 5.8) p.box(0.35, 0.8, 84, x, 15.4, 0, STEEL);
  for (let z = -42; z <= 42; z += 2.8) p.box(58, 0.18, 0.9, 0, 16.2, z, (z * 10) % 3 ? 0x8d979e : 0xc6cdd1);
}

/** The laser hall behind it: planted walls and a meadow on the roof. */
function lasers(p: Pen) {
  p.box(76, 18, 43, 0, -2, 0, 0x4c6b3a);
  for (let x = -36; x <= 36; x += 4) for (const s of [1, -1]) p.box(1.6, 15, 0.5, x, 0, s * 21.6, x % 8 ? 0x5c8044 : 0x3f5c31);
  p.box(77, 1, 44, 0, 15.6, 0, 0xd9dbd8);
  p.box(75, 0.5, 42, 0, 16.3, 0, GRASS);
}

/** HiLASE: low white laboratories with ribbon windows and a grass roof. */
function hilase(p: Pen) {
  for (const [w, d, x, z, h] of [[54, 22, 0, -8, 11], [38, 18, -5, 11, 8]]) {
    p.box(w, h + 2, d, x, -2, z, 0xe3e4e1);
    for (let y = 1.4; y < h - 1; y += 3.4) p.pane(w + 0.2, 1.5, d + 0.2, x, y, z);
    p.box(w + 0.8, 0.7, d + 0.8, x, h, z, 0x9ca3a6);
    p.box(w - 0.6, 0.4, d - 0.6, x, h + 0.5, z, GRASS);
  }
}

/** Town hall with a hipped roof and a rounded corner on the square. */
function townHall(p: Pen) {
  p.box(26, 9, 14, 0, -2, 0, 0xf3dca0);
  p.round(5, 5, 9.6, 1, -2, 4.5, 0xf3dca0, 20);
  p.box(26.4, 0.4, 14.4, 0, 3.4, 0, WHITE);
  p.hip(28, 16, 5, 0, 7, 0, 0xb54428, 0.35);
  p.round(0.2, 5.5, 3.6, 1, 7.6, 4.5, 0xb54428, 20);
  for (const turn of [0, Math.PI]) p.windows(7, 2, 22, 1, 3.4, 7.05, 1.2, 1.7, { turn });
  p.box(2.2, 3, 0.4, -6, 0, -7.1, 0x5d3b26);
}

/** School sports hall: a flattened dome in aluminium scales with round rooflights. */
function hall(p: Pen) {
  const rib = 26;
  for (let i = 0; i < 9; i++) {
    const at = (k: number): [number, number] => { const t = k / 9; return [Math.sqrt(Math.max(0, 1 - t ** 2.6)), t * 11 - 0.6]; };
    const [r0, y0] = at(i), [r1, y1] = at(i + 1);
    p.add(new THREE.CylinderGeometry(r1 * rib, r0 * rib + 0.12, y1 - y0, 56, 1, true).scale(1.08, 1, 0.94).translate(0, (y0 + y1) / 2, 0), i % 2 ? 0xb4bcc2 : 0x9fa9b1);
  }
  for (let i = 0; i < 26; i++) { const a = i * 2.4, d = 3 + ((i * 5) % 16); p.dome(0.8, Math.sin(a) * d, 10.4 - (d / 26) ** 2.4 * 7, Math.cos(a) * d, 0xe9eef0); }
  p.box(13, 4, 2, 0, -0.6, -23.6, 0x3a4046);
  p.pane(12, 3.4, 0.3, 0, -0.6, -24.7);
}

/** Fountain of Time: a round basin with jets. */
function fountain(p: Pen) {
  p.round(3.4, 3.6, 0.7, 0, -0.2, 0, 0xc9c2b4, 28);
  p.round(3, 3, 0.1, 0, 0.5, 0, 0x6fb3c9, 28);
  for (let i = 0; i < 9; i++) { const a = (i / 9) * Math.PI * 2; p.round(0.03, 0.12, 1.6 + (i % 3) * 0.5, Math.sin(a) * 1.9, 0.5, Math.cos(a) * 1.9, 0xe6f4f8, 6); }
}

/** The obelisk for the fallen by the western roundabout. */
function obelisk(p: Pen) {
  p.box(2.6, 1, 2.6, 0, -0.3, 0, 0x8f8a80);
  p.box(1.6, 1.4, 1.6, 0, 0.7, 0, 0xa8a297);
  p.spire(1.2, 4.6, 0, 2.1, 0, 0xa8a297, 0.6);
}

/** Calvary: a cross with a figure on each side. */
function calvary(p: Pen) {
  const stone = 0xc3b596;
  p.box(4.2, 1.2, 1.4, 0, -0.3, 0, stone);
  p.box(0.35, 4.4, 0.35, 0, 0.9, 0, stone);
  p.box(1.8, 0.35, 0.35, 0, 4, 0, stone);
  for (const x of [-1.5, 1.5]) { p.round(0.22, 0.45, 1.7, x, 0.9, 0, stone, 8); p.ball(0.24, x, 2.8, 0, stone); }
}

/** Where they stand in town metres, turned the way the real ones are. */
export const SIGHTS: { x: number; z: number; turn: number; w: number; d: number; build: (p: Pen) => void }[] = [
  { x: -66, z: 69.5, turn: 0.165, w: 44, d: 74, build: castle },
  { x: -262, z: 114, turn: -0.16, w: 58, d: 84, build: eli },
  { x: -236, z: 192, turn: -0.17, w: 77, d: 44, build: lasers },
  { x: -168, z: 111, turn: -0.12, w: 55, d: 40, build: hilase },
  { x: -149, z: 25.5, turn: 0, w: 27, d: 17, build: townHall },
  { x: 318, z: -118, turn: -0.12, w: 56, d: 50, build: hall },
  { x: -154, z: 62.5, turn: 0, w: 8, d: 8, build: fountain },
  { x: -378, z: 15, turn: 0, w: 3, d: 3, build: obelisk },
  { x: -176, z: -9, turn: 0, w: 5, d: 2, build: calvary },
];
