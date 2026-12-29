import * as THREE from 'three';
import { CATALOG } from '../sim/catalog.ts';
import { DT } from '../sim/config.ts';
import type { Field } from '../sim/field.ts';
import { BANG, BARRICADE, BLAST, BOMB, BURNT, CONE, CROWD, DOZER, GEYSER, GRAVEL, isBroken, isRare, ITEM, itemAt, ITEMS, oddsIn, OIL, STONE, SUV, WRECK, wreckAt, type ItemState, type Thing } from '../sim/items.ts';
import { buildLamps, type Placed } from './city.ts';
import { furniture } from './furniture.ts';
import { box, merge, tint } from './geo.ts';
import type { Theme } from './themes.ts';

const SHOWN = 260; // metres
const MAX = 64; // of one item in view
const BOARDS = 7; // pieces of a broken barricade
const STONE_SCALE = 0.9, STONE_HEIGHT = 1.94 * STONE_SCALE, STONE_RADIUS = 0.5;
/** Lamps fall in this time, and a broken hydrant sprays for this long, in seconds. */
const FALL = 0.55, SPRAY = 6;

const cylinder = (top: number, bottom: number, h: number, y: number, color: number, sides = 14) => tint(new THREE.CylinderGeometry(top, bottom, h, sides).translate(0, y, 0), color);

function bananaPeel() {
  const parts = [cylinder(0.05, 0.1, 0.3, 0.78, 0x6b4a1c, 8), cylinder(0.12, 0.17, 0.2, 0.56, 0xf6d02f, 8)];
  for (let i = 0; i < 4; i++) {
    const strip = (radius: number, lift: number, color: number) => {
      const curve = new THREE.CatmullRomCurve3([[0.06, 0.6], [0.34, 0.52], [0.62, 0.2], [0.98, 0.07]].map(([r, y]) => new THREE.Vector3(r, y + lift, 0)));
      return tint(new THREE.TubeGeometry(curve, 9, radius, 5).scale(1, 1, 1.9).rotateY((i / 4) * Math.PI * 2 + 0.4), color);
    };
    parts.push(strip(0.1, 0, 0xfbd52e), strip(0.075, -0.05, 0xfff3bd));
  }
  return merge(parts);
}

const oilCan = () => merge([
  box(0.95, 1.05, 0.5, 0, 0.55, 0, 0x23262b), box(0.97, 0.5, 0.52, 0, 0.5, 0, 0xf2a71b), box(0.6, 0.14, 0.54, 0, 0.5, 0, 0x23262b),
  box(0.12, 0.3, 0.14, -0.36, 1.2, 0, 0x23262b), box(0.6, 0.11, 0.14, -0.12, 1.33, 0, 0x23262b), box(0.12, 0.3, 0.14, 0.12, 1.2, 0, 0x23262b),
  tint(new THREE.CylinderGeometry(0.11, 0.13, 0.28, 12).rotateZ(-0.4).translate(0.4, 1.17, 0), 0xd42a2a),
]);

const nitroBottle = () => merge([
  cylinder(0.36, 0.36, 1, 0.56, 0x1f7bf2, 18), tint(new THREE.SphereGeometry(0.36, 18, 8, 0, 7, 0, Math.PI / 2).scale(1, 0.75, 1).translate(0, 1.06, 0), 0x1f7bf2), cylinder(0.4, 0.4, 0.1, 0.09, 0x23262b, 18),
  cylinder(0.37, 0.37, 0.26, 0.6, 0xf7f5ee, 18), cylinder(0.375, 0.375, 0.08, 0.6, 0xf0602a, 18), cylinder(0.11, 0.11, 0.24, 1.42, 0xb9bec4), box(0.5, 0.1, 0.1, 0, 1.55, 0, 0xf0602a), box(0.1, 0.1, 0.5, 0, 1.55, 0, 0xf0602a),
]);

/** Boards across, facing along z. */
function barricade() {
  const w = ITEM.barricade.halfWidth, stripes = 8, parts: THREE.BufferGeometry[] = [];
  for (const y of [0.55, 1.05]) for (let i = 0; i < stripes; i++) parts.push(box((w * 2) / stripes, 0.32, 0.1, -w + ((i + 0.5) * w * 2) / stripes, y, 0, (i + (y > 1 ? 1 : 0)) % 2 ? 0xd42a2a : 0xf7f5ee));
  for (const x of [-w + 0.45, w - 0.45]) {
    for (const s of [1, -1]) parts.push(box(0.12, 1.35, 0.1, 0, 0.66, 0, 0x8a5f38).rotateX(s * 0.32).translate(x, 0, s * 0.2));
    parts.push(cylinder(0.13, 0.13, 0.24, 1.36, 0xffb020).translate(x, 0, 0));
  }
  return merge(parts);
}

const stoneFigure = () => furniture[CATALOG.findIndex((p) => p.shape === 'stoneFigure')].clone().scale(STONE_SCALE, STONE_SCALE, STONE_SCALE);

const hydrant = () => [
  // What stays in the ground, and what flies off
  merge([cylinder(0.3, 0.3, 0.1, 0.05, 0x7f1d16, 12), cylinder(0.17, 0.17, 0.2, 0.15, 0x5a5f66, 12)]),
  merge([
    cylinder(0.21, 0.24, 0.75, 0.5, 0xd92d20, 14), cylinder(0.27, 0.27, 0.08, 0.86, 0xb3241a, 14), tint(new THREE.SphereGeometry(0.21, 14, 7, 0, 7, 0, Math.PI / 2).translate(0, 0.9, 0), 0xd92d20), cylinder(0.06, 0.06, 0.12, 1.14, 0xf2c14b, 6),
    tint(new THREE.CylinderGeometry(0.1, 0.1, 0.7, 10).rotateZ(Math.PI / 2).translate(0, 0.64, 0), 0xf2c14b),
    tint(new THREE.CylinderGeometry(0.12, 0.12, 0.34, 10).rotateX(Math.PI / 2).translate(0, 0.6, 0.2), 0xf2c14b),
  ]),
];

const trafficCone = (s = 1) => merge([
  box(0.72, 0.07, 0.72, 0, 0.035, 0, 0x23272d), cylinder(0.05, 0.27, 0.95, 0.54, 0xf0602a), cylinder(0.125, 0.175, 0.2, 0.6, 0xfafafa), cylinder(0.075, 0.1, 0.1, 0.84, 0xfafafa),
]).scale(s, s, s);

/** The triangular sign for men at work, over a striped board and a cone. */
function roadworkSign() {
  const triangle = (r: number, z: number, color: number) => tint(new THREE.CylinderGeometry(r, r, 0.05, 3).rotateX(Math.PI / 2).translate(0, 1.55, z), color);
  return merge([
    triangle(0.78, 0, 0xd42a2a), triangle(0.56, 0.02, 0xffd428), ball(0.02, 1.72, 0.06, 0.08, 0x15171a), box(0.1, 0.34, 0.04, -0.04, 1.48, 0.06, 0x15171a).rotateZ(0.06), box(0.42, 0.06, 0.04, 0.06, 1.4, 0.06, 0x15171a),
    ball(0.26, 1.28, 0.05, 0.12, 0x15171a), cylinder(0.05, 0.05, 1, 0.5, 0x8d9299),
    ...[0, 1, 2, 3, 4].map((i) => box(0.36, 0.3, 0.07, -0.72 + i * 0.36, 0.62, 0.1, i % 2 ? 0xf7f5ee : 0xd42a2a)), box(0.1, 0.65, 0.1, -0.7, 0.32, 0.1, 0x55595f), box(0.1, 0.65, 0.1, 0.7, 0.32, 0.1, 0x55595f),
  ]);
}

/** A sofa on a red podium with a percent sign. */
const saleStand = () => merge([
  cylinder(0.95, 1, 0.22, 0.11, 0xd42a2a, 24), box(1.3, 0.3, 0.6, 0, 0.45, 0, 0x2f6fb5), box(1.3, 0.5, 0.18, 0, 0.75, -0.24, 0x2f6fb5), ...[1, -1].map((s) => box(0.18, 0.46, 0.62, s * 0.62, 0.55, 0, 0x255a94)),
  tint(new THREE.CylinderGeometry(0.46, 0.46, 0.08, 24).rotateX(Math.PI / 2).translate(0, 1.5, 0), 0xffd428), box(0.09, 0.62, 0.05, 0, 0, 0, 0xd42a2a).rotateZ(-0.6).translate(0, 1.5, 0.05),
  ...[1, -1].map((s) => tint(new THREE.TorusGeometry(0.09, 0.035, 6, 14).translate(-s * 0.2, 1.5 + s * 0.16, 0.06), 0xd42a2a)),
]);

/** A cracked pipe with water shooting out. */
const burstPipe = () => merge([
  ...[1, -1].map((s) => tint(new THREE.CylinderGeometry(0.26, 0.26, 0.66, 16).rotateZ(Math.PI / 2 + s * 0.12).translate(s * 0.48, 0.32, 0), 0x3d7f8f)),
  ...[1, -1].map((s) => tint(new THREE.CylinderGeometry(0.33, 0.33, 0.12, 16).rotateZ(Math.PI / 2).translate(s * 0.82, 0.36, 0), 0x2b5d69)),
  cylinder(0.34, 0.1, 1.1, 0.98, 0xa9e2ff), ...[0, 1, 2, 3, 4].map((i) => ball(Math.cos(i * 1.257) * 0.42, 1.5 + (i % 2) * 0.16, Math.sin(i * 1.257) * 0.42, 0.13, 0xd8f4ff)),
]);
function ball(x: number, y: number, z: number, r: number, color: number) { return tint(new THREE.SphereGeometry(r, 10, 8).translate(x, y, z), color); }

function gravelHeap() {
  const geo = new THREE.SphereGeometry(1, 26, 10, 0, Math.PI * 2, 0, Math.PI / 2), at = geo.attributes.position, r = ITEM.radius[GRAVEL], colors = [0x8d8a85, 0xa29e97, 0x77746f, 0xb4afa6];
  for (let i = 0; i < at.count; i++) {
    const [x, y, z] = [at.getX(i), at.getY(i), at.getZ(i)], rough = 1 + Math.sin(x * 9 + z * 5) * 0.07 + Math.sin(z * 13 - x * 4) * 0.05, flat = Math.hypot(x, z);
    at.setXYZ(i, x * r * rough, Math.max(0, (1 - flat) * 1.5 + y * 0.12) * rough, z * r * rough);
  }
  geo.computeVertexNormals();
  return merge([tint(geo, 0x928e88), ...Array.from({ length: 46 }, (_, i) => {
    const a = i * 2.4, d = Math.sqrt(i / 46) * 0.98, s = 0.1 + (i * 7 % 5) * 0.035;
    return tint(new THREE.DodecahedronGeometry(s, 0).rotateY(i).translate(Math.cos(a) * d * r, (1 - d) * 1.55 + 0.05, Math.sin(a) * d * r), colors[i % 4]);
  })]);
}

export function bulldozer() {
  const yellow = 0xf2b01e, dark = 0x23262b, steel = 0x8d9299, parts = [
    box(1.5, 0.75, 2.3, 0, 1.05, 0.1, yellow), box(1.2, 0.6, 1.1, 0, 1.6, 0.8, yellow), box(1.25, 1.1, 1.05, 0, 2, -0.5, 0x1b232c), box(1.4, 0.12, 1.25, 0, 2.6, -0.5, yellow),
    ...[1, -1].flatMap((x) => [-1, 0.02].map((z) => box(0.1, 1.1, 0.1, x * 0.62, 2, z, yellow))),
    cylinder(0.07, 0.07, 0.7, 2.2, dark).translate(0.38, 0, 1), cylinder(0.14, 0.14, 0.2, 2.76, 0xff8a1e).translate(0, 0, -0.5),
    box(2.7, 0.95, 0.14, 0, 0.6, 2.05, steel), box(2.7, 0.16, 0.3, 0, 0.14, 2.12, 0x6c7178), box(2.7, 0.14, 0.24, 0, 1.08, 2.1, yellow),
  ];
  for (const s of [1, -1]) {
    parts.push(box(0.5, 0.72, 2.5, s * 0.98, 0.42, -0.1, dark), box(0.14, 0.16, 1.7, s * 0.72, 0.62, 1.3, yellow));
    for (const z of [-1, -0.35, 0.3, 0.85]) parts.push(tint(new THREE.CylinderGeometry(0.24, 0.24, 0.06, 12).rotateZ(Math.PI / 2).translate(s * 1.25, 0.4, z), steel));
    for (const z of [-1.35, 1.15]) parts.push(tint(new THREE.CylinderGeometry(0.36, 0.36, 0.5, 14).rotateZ(Math.PI / 2).translate(s * 0.98, 0.42, z), dark));
  }
  return merge(parts);
}

const wheel = (x: number, z: number, r = 0.36) => [tint(new THREE.CylinderGeometry(r, r, 0.28, 16).rotateZ(Math.PI / 2).translate(x, r, z), 0x15171a), tint(new THREE.CylinderGeometry(r * 0.55, r * 0.55, 0.3, 10).rotateZ(Math.PI / 2).translate(x, r, z), 0x9aa0a8)];
const wheels = (r: number, ...at: number[]) => at.flatMap((z) => [...wheel(0.84, z, r), ...wheel(-0.84, z, r)]);

/** A big black SUV with its nose pushed in and the bonnet up. */
const suv = () => merge([
  box(1.94, 0.72, 3.5, 0, 0.98, -0.45, 0x0d0f12), box(1.9, 0.6, 0.9, 0, 0.9, 1.65, 0x0d0f12), box(1.72, 0.62, 2.7, 0, 1.6, -0.75, 0x1f2a35), box(1.7, 0.12, 2.6, 0, 1.95, -0.8, 0x0d0f12),
  ...[1, -1].flatMap((s) => [box(0.06, 0.62, 0.12, s * 0.85, 1.6, -0.5, 0x0d0f12), box(0.06, 0.62, 0.12, s * 0.85, 1.6, -1.6, 0x0d0f12), box(0.07, 0.08, 2.3, s * 0.72, 2.05, -0.8, 0xaeb4bb), box(0.1, 0.12, 3.4, s * 1, 0.55, -0.2, 0xaeb4bb), box(0.34, 0.2, 0.08, s * 0.68, 1.12, -2.2, 0xc01818)]),
  box(1.98, 0.22, 4.2, 0, 0.5, -0.1, 0x24282d), tint(new THREE.BoxGeometry(1.7, 0.07, 1.15).translate(0, 0, 0.5).rotateX(-0.62).translate(0, 1.3, 0.95), 0x171a1f),
  tint(new THREE.BoxGeometry(1.5, 0.34, 0.12).rotateY(0.16).translate(0.06, 0.92, 2.1), 0x8d9299), box(0.5, 0.35, 0.5, 0.1, 1.12, 1.6, 0x55595f), box(0.34, 0.2, 0.1, -0.72, 1, 2.08, 0xfff6d5), ...wheels(0.44, 1.35, -1.55),
]);

/** An everyday car, white where the paint goes, with one side stove in. */
const wreck = () => merge([
  box(1.7, 0.6, 1.5, 0.06, 0.7, 1.3, 0xffffff).rotateY(0.09), box(1.8, 0.62, 2.7, 0, 0.7, -0.7, 0xffffff), box(1.54, 0.56, 2.1, 0, 1.26, -0.25, 0x1b232c), box(1.48, 0.1, 1.7, 0, 1.57, -0.3, 0xffffff), box(1.8, 0.2, 4.1, 0, 0.42, 0, 0x2a2e33),
  tint(new THREE.BoxGeometry(0.1, 0.5, 1.2).rotateY(0.32).translate(0.92, 0.74, 0.2), 0x7b8087), tint(new THREE.BoxGeometry(1.5, 0.06, 0.95).translate(0, 0, 0.45).rotateX(-0.5).translate(0, 1.04, 0.9), 0xe4e4e4),
  tint(new THREE.BoxGeometry(1.6, 0.16, 0.1).rotateZ(0.2).translate(0.1, 0.4, 2.12), 0x55595f), ...[1, -1].map((s) => box(0.36, 0.2, 0.06, s * 0.65, 0.8, -2.06, 0xc01818)), ...wheels(0.34, 1.3, -1.3),
]);
const WRECK_COLORS = [0xc8372d, 0x2f6fb5, 0xd9a321];

/** What a crash leaves on the asphalt: glass and bits of bumper. */
const shards = () => merge(Array.from({ length: 34 }, (_, i) => {
  const a = i * 2.4, d = Math.sqrt(i / 34) * 5.2, s = 0.1 + (i * 7 % 5) * 0.05;
  return box(s, 0.03, s * 1.6, 0, 0.03, 0, [0xd8f4ff, 0x9fb7c4, 0x23262b, 0xc01818][i % 4]).rotateY(i * 1.7).translate(Math.cos(a) * d, 0, Math.sin(a) * d);
}));

/** The black SUV nose to nose with a red car, and a bang between them. */
const crashSign = () => {
  const star = (r: number, z: number, color: number) => Array.from({ length: 2 }, (_, i) => tint(new THREE.CylinderGeometry(r, r, 0.05, 3).rotateX(Math.PI / 2).rotateZ(i * Math.PI).translate(0, 1.35, z), color));
  const car = (geo: THREE.BufferGeometry, s: number) => geo.scale(0.36, 0.42, 0.36).rotateY((s * Math.PI) / 2).translate(-s * 0.72, 0, 0), red = wreck(), paint = red.attributes.color;
  for (let i = 0; i < paint.count; i++) if (paint.getX(i) > 0.7 && paint.getZ(i) > 0.7) paint.setXYZ(i, 0.58, 0.04, 0.03);
  return merge([car(suv(), 1), car(red, -1), ...star(0.62, 0.3, 0xf0602a), ...star(0.4, 0.34, 0xffd428)]);
};

/** A dented orange bottle with a flame on it. */
const propane = () => merge([
  cylinder(0.42, 0.42, 1.05, 0.68, 0xf0602a, 20), tint(new THREE.SphereGeometry(0.42, 20, 8, 0, 7, 0, Math.PI / 2).scale(1, 0.7, 1).translate(0, 1.2, 0), 0xf0602a), cylinder(0.36, 0.4, 0.16, 0.1, 0x23262b, 20),
  cylinder(0.43, 0.43, 0.34, 0.72, 0xf7f5ee, 20), cylinder(0.24, 0.24, 0.24, 1.6, 0x8d9299, 14), cylinder(0.08, 0.08, 0.2, 1.72, 0xc9a227, 8),
  ...[0, 1, 2, 3].map((i) => tint(new THREE.ConeGeometry(0.11, 0.26, 4).translate(0, 0.73, 0.43), 0xd42a2a).rotateY((i * Math.PI) / 2)),
]);

/** One model for each of ITEMS, resting on y = 0, as it looks when it is on offer. */
const MODELS = [bananaPeel, oilCan, nitroBottle, barricade, stoneFigure, roadworkSign, saleStand, burstPipe, crashSign, propane];
const SIZES = [0.95, 0.85, 0.95, 0.42, 0.72, 0.72, 0.75, 0.8, 0.78, 0.95];

/** For the pictures on the item slot. */
export const itemModels = () => MODELS.map((make, i) => {
  const mesh = new THREE.Mesh(make(), new THREE.MeshLambertMaterial({ vertexColors: true })), size = [1.75, 1.45, 1.25, 0.58, 1, 1, 1.05, 1.15, 1.02, 1.1][i];
  mesh.scale.setScalar(size);
  mesh.position.y = i === 0 ? 0.35 : i === 3 ? 0.45 : 0;
  return mesh;
});

function puddle() {
  const shape = new THREE.Shape(), n = 40, r = ITEM.radius[OIL];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2, k = r * (1 + Math.sin(a * 3 + 1) * 0.09 + Math.sin(a * 5) * 0.06);
    if (i) shape.lineTo(Math.cos(a) * k, Math.sin(a) * k);
    else shape.moveTo(Math.cos(a) * k, Math.sin(a) * k);
  }
  return new THREE.ShapeGeometry(shape).rotateX(-Math.PI / 2);
}

/** What a puff is made of. */
export const PUFF = { water: 0, soot: 1, fire: 2, dust: 3 };
type Emit = (x: number, y: number, z: number, up: number, puff?: number) => void;
const HEAT = [0xfff1a8, 0xffb52e, 0xf2622e, 0x5a2a1c].map((c) => new THREE.Color(c));

/** Items on offer and on the road, lamp posts and hydrants. The same for both modes. */
export class ItemsView {
  private meshes: Record<string, THREE.InstancedMesh> = {};
  private counts: Record<string, number> = {};
  private lamps: Placed[][];
  private lampAt: THREE.Matrix4[];
  /** Index among the lamps of each fixture, or -1. */
  private lampOf: number[];
  private fallen = new Set<number>();
  private m = new THREE.Matrix4();
  private n = new THREE.Matrix4();
  private axis = new THREE.Vector3();
  private paint = new THREE.Color();
  private calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

  constructor(private scene: THREE.Scene, private field: Field, private ground: (x: number, z: number) => number, theme: Theme) {
    const matte = () => new THREE.MeshLambertMaterial({ vertexColors: true, color: new THREE.Color().setScalar(theme.night ? 1.7 : 1) });
    MODELS.forEach((make, i) => this.instances(ITEMS[i].id, make(), matte(), MAX));
    this.instances('puddle', puddle(), new THREE.MeshPhongMaterial({ color: 0x0a0a12, specular: 0x8a7bd0, shininess: 70, transparent: true, opacity: 0.9, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -7, polygonOffsetUnits: -14 }), ITEM.mostInMayhem, false);
    this.instances('cone', trafficCone(), matte(), ITEM.mostInMayhem);
    this.instances('gravel', gravelHeap(), matte(), 16);
    this.instances('dozer', bulldozer(), matte(), 16);
    this.instances('suv', suv(), matte(), 12);
    this.instances('wreck', wreck(), matte(), 36);
    this.instances('burnt', wreck(), new THREE.MeshLambertMaterial({ vertexColors: true, color: 0x33302e }), 24);
    this.instances('fire', new THREE.IcosahedronGeometry(1, 1), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.88, depthWrite: false, fog: false }), 420, false);
    this.instances('shards', shards(), matte(), 12, false);
    this.instances('gold', new THREE.SphereGeometry(1.2, 20, 14), new THREE.MeshLambertMaterial({ color: 0xffd45a, emissive: 0xf0a010, emissiveIntensity: 0.6, transparent: true, opacity: 0.32, depthWrite: false }), MAX, false);
    this.instances('goldring', new THREE.RingGeometry(1.25, 1.75, 28).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffb400, transparent: true, opacity: 0.95, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -12 }), MAX, false);
    this.instances('hole', new THREE.CircleGeometry(1.35, 11).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x14202a, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -8, polygonOffsetUnits: -16 }), MAX, false);
    this.instances('ring', new THREE.RingGeometry(1.15, 1.5, 28).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x35d6ff, transparent: true, opacity: 0.9, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -12 }), MAX, false);
    this.instances('bubble', new THREE.SphereGeometry(1.05, 20, 14), new THREE.MeshLambertMaterial({ color: 0x8fe8ff, emissive: 0x35b6e0, emissiveIntensity: 0.5, transparent: true, opacity: 0.24, depthWrite: false }), MAX, false);
    this.instances('board', new THREE.BoxGeometry(1.1, 0.3, 0.1), new THREE.MeshLambertMaterial(), ITEM.mostInMayhem * BOARDS + 200);
    this.instances('spray', new THREE.CylinderGeometry(0.62, 0.16, 1, 12, 1, true).translate(0, 0.5, 0), new THREE.MeshBasicMaterial({ color: theme.night ? 0x8fb4d0 : 0xd8f1ff, transparent: true, opacity: 0.6, depthWrite: false, side: THREE.DoubleSide }), 64, false);

    const [stump, top] = hydrant(), hydrants = field.fixtures.filter((f) => f.kind === 'hydrant').length;
    this.instances('stump', stump, matte(), hydrants);
    this.instances('hydrant', top, matte(), hydrants);
    const lamps = field.fixtures.filter((f) => f.kind === 'lamp');
    this.lampOf = field.fixtures.map((f) => lamps.indexOf(f));
    this.lampAt = lamps.map((f) => new THREE.Matrix4().makeRotationY(f.heading).setPosition(f.x, ground(f.x, f.z), f.z));
    this.lamps = buildLamps(scene, theme, this.lampAt);
  }

  private instances(name: string, geo: THREE.BufferGeometry, material: THREE.Material, max: number, shadow = true) {
    const mesh = this.meshes[name] = new THREE.InstancedMesh(geo, material, max);
    mesh.castShadow = shadow;
    mesh.frustumCulled = false;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.scene.add(mesh);
  }

  private put(name: string, m: THREE.Matrix4) {
    const mesh = this.meshes[name], i = this.counts[name] ?? 0;
    if (i >= mesh.instanceMatrix.count) return -1;
    mesh.setMatrixAt(i, m);
    return (this.counts[name] = i + 1) - 1;
  }

  /** `emit` throws up a drop of water, or another PUFF. */
  update(world: { items: ItemState; tick: number; mayhem?: unknown; settings?: { map: string; drift?: boolean } }, alpha: number, time: number, dt: number, at: THREE.Vector3, emit: Emit) {
    const { items, tick, mayhem } = world, odds = oddsIn(world), { m, ground } = this, near = (p: { x: number; z: number }) => (p.x - at.x) ** 2 + (p.z - at.z) ** 2 < SHOWN * SHOWN;
    this.counts = {};
    this.field.boxes.forEach((b, i) => {
      const { gen, readyAt } = items.boxes[i];
      if (tick < readyAt || !near(b)) return;
      const kind = itemAt(i, gen, odds), y = ground(b.x, b.z), bob = this.calm ? 0 : Math.sin(time * 2.4 + i) * 0.1, size = SIZES[kind];
      m.makeRotationY(time * 1.4 + i).scale(this.axis.setScalar(size)).setPosition(b.x, y + 0.62 + bob, b.z);
      this.put(ITEMS[kind].id, m);
      this.put(isRare(kind) ? 'gold' : 'bubble', m.makeTranslation(b.x, y + 1.25 + bob, b.z));
      this.put(isRare(kind) ? 'goldring' : 'ring', m.makeTranslation(b.x, y + 0.1, b.z));
    });
    for (const t of items.things) if (near(t)) this.thing(t, tick, alpha, mayhem ? ITEM.mayhem.stoneScale : 1, dt, emit);
    this.fixtures(items, tick, alpha, dt, near, emit);
    for (const [name, mesh] of Object.entries(this.meshes)) {
      mesh.count = this.counts[name] ?? 0;
      mesh.visible = mesh.count > 0;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  }

  /** Lay `m` on the slope at a point, turned by `heading`. */
  private rest(x: number, z: number, heading: number, lift: number) {
    const { m, ground } = this, y = ground(x, z), up = new THREE.Vector3(ground(x - 1, z) - ground(x + 1, z), 2, ground(x, z - 1) - ground(x, z + 1)).normalize();
    const tilt = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), up);
    return m.makeRotationFromQuaternion(tilt).multiply(this.n.makeRotationY(heading)).setPosition(x, y + lift, z);
  }

  /** Turn `m` by `angle` towards a heading. */
  private topple(towards: number, angle: number) {
    return this.m.makeRotationAxis(this.axis.set(Math.cos(towards), 0, -Math.sin(towards)), angle);
  }

  private thing(t: Thing, tick: number, alpha: number, stone: number, dt: number, emit: Emit) {
    if (t.kind === STONE) {
      // Drawn a little behind, where it was between the last two ticks.
      const back = (1 - alpha) * DT, x = t.x - t.vx * back, z = t.z - t.vz * back, tip = t.tip - t.roll * back;
      const centre = ((STONE_HEIGHT / 2) * Math.abs(Math.cos(tip)) + STONE_RADIUS * Math.abs(Math.sin(tip))) * stone;
      this.topple(t.lean, tip).setPosition(x, this.ground(x, z) + t.y + centre, z);
      this.m.multiply(this.n.makeRotationY(t.heading - t.spin * back)).multiply(this.n.makeScale(stone, stone, stone)).multiply(this.n.makeTranslation(0, -STONE_HEIGHT / 2, 0));
      this.put('stone', this.m);
    } else if (t.kind === GRAVEL || t.kind === DOZER) {
      // Rise out of the ground and sink back into it.
      const age = Math.min(tick + alpha - t.born, t.until - tick - alpha) * DT, up = Math.max(0.02, Math.min(1, age * 3)), shake = t.kind === DOZER && !this.calm ? Math.sin(tick * 0.9) * 0.012 : 0;
      this.put(t.kind === GRAVEL ? 'gravel' : 'dozer', this.rest(t.x, t.z, t.heading, 0.03 + shake).multiply(this.n.makeScale(1, up, 1)));
    } else if (t.kind === CONE) {
      if (t.hp > 0) return void this.put('cone', this.rest(t.x, t.z, t.heading, 0.03));
      const age = (tick - (t.until - ITEM.barricade.debris) + alpha) * DT, x = t.x + t.vx * 0.7 * Math.min(age, 1.2), z = t.z + t.vz * 0.7 * Math.min(age, 1.2);
      this.topple(Math.atan2(t.vx, t.vz), Math.min(age, 1.2) * 8).setPosition(x, this.ground(x, z) + Math.max(0.25, 6 * age - 9 * age * age), z);
      this.put('cone', this.m);
    } else if (t.kind === GEYSER) {
      const age = (tick + alpha - t.born) * DT, left = (t.until - tick - alpha) * DT, force = Math.min(1, age * 5, left), y = this.ground(t.x, t.z), wobble = this.calm ? 1 : 1 + Math.sin(age * 27) * 0.08;
      this.put('hole', this.rest(t.x, t.z, t.heading, 0.09));
      this.put('spray', this.m.makeScale(1.5 * force + 0.01, 5.5 * force * wobble + 0.01, 1.5 * force + 0.01).setPosition(t.x, y + 0.05, t.z));
      if (Math.random() < dt * 60 * force) emit(t.x + (Math.random() - 0.5) * 1.6, y + 1 + Math.random() * 4 * force, t.z + (Math.random() - 0.5) * 1.6, 3 * force);
    } else if (t.kind === BOMB && t.hp <= 0) this.blast(t, (tick + alpha - t.born) * DT, 1, dt, emit);
    else if (t.kind === BURNT) {
      const age = (tick + alpha - t.born) * DT, left = (t.until - tick - alpha) * DT, y = this.ground(t.x, t.z), burn = Math.min(1, left / 4);
      this.put('burnt', this.rest(t.x, t.z, t.heading, 0.04 + (this.calm ? 0 : Math.max(0, 2.4 * age - 4.6 * age * age))).multiply(this.n.makeScale(1, Math.max(0.01, Math.min(1, left)), 1)));
      this.blast(t, age, 1.15, dt, emit);
      // It burns on, with soot going up.
      for (let i = 0; i < 5; i++) {
        const lick = this.calm ? 0.7 : 0.55 + 0.45 * Math.sin(age * (7 + i) + i * 2.1), along = (i - 2) * 0.62, size = Math.max(0.01, (0.32 + (i % 2) * 0.16) * lick * burn);
        this.m.makeScale(size, size * 1.9, size).setPosition(t.x + Math.sin(t.heading) * along, y + 1.45 + size, t.z + Math.cos(t.heading) * along);
        this.glow(this.m, 0.35 + (i % 3) * 0.12);
      }
      if (Math.random() < dt * 14 * burn) emit(t.x + (Math.random() - 0.5) * 1.4, y + 2, t.z + (Math.random() - 0.5) * 1.4, 3, PUFF.soot);
    } else if (t.kind === SUV || t.kind === WRECK) this.crashed(t, tick, alpha, dt, emit);
    else if (t.kind === CROWD) return; // drawn with the pedestrians
    else if (t.kind !== BARRICADE) this.put(t.kind === OIL ? 'puddle' : ITEMS[t.kind].id, this.rest(t.x, t.z, t.heading, (t.kind === OIL ? 0.1 : 0.03) + (t.kind === BOMB ? t.y : 0)));
    else if (t.hp > 0) this.put('barricade', this.rest(t.x, t.z, t.heading, 0.03));
    else this.debris(t, (tick - (t.until - ITEM.barricade.debris) + alpha) * DT);
  }

  /** `heat` goes from white hot at 0 to soot at 1. */
  private glow(m: THREE.Matrix4, heat: number) {
    const k = this.put('fire', m), at = Math.max(0, Math.min(2.999, heat * 3)), i = Math.floor(at);
    if (k >= 0) this.meshes.fire.setColorAt(k, this.paint.copy(HEAT[i]).lerp(HEAT[i + 1], at - i));
  }

  /** A ball of fire that swells and goes out, with bits of metal flying off. */
  private blast(t: Thing, age: number, size: number, dt: number, emit: Emit) {
    const life = BLAST.smoke * DT, y = this.ground(t.x, t.z), k = age / 0.75, r = (n: number) => Math.sin(n * 12.9 + t.id * 3.7) % 1;
    if (age < 0 || age > life) return;
    if (k < 1) for (let i = 0; i < 13; i++) {
      const a = i * 2.4, out = (1 - (1 - k) ** 3) * (i ? 1.1 + (i % 4) * 0.75 : 0) * size, fat = Math.max(0.01, (i ? 0.75 + (i % 3) * 0.32 : 1.9) * size * Math.sin(Math.min(1, k * 1.15 + 0.12) * Math.PI) ** 0.6);
      this.m.makeScale(fat, fat, fat).setPosition(t.x + Math.cos(a) * out, y + 0.8 + (i % 5) * 0.5 * k * size + k * 1.6, t.z + Math.sin(a) * out);
      this.glow(this.m, k * 0.85 + (i % 3) * 0.08);
    }
    this.bits(t.x, y + 0.8, t.z, age, life, 14, 7 * size, [0x23262b, 0x55595f, 0xf0602a], r);
    if (Math.random() < dt * 90) emit(t.x + (Math.random() - 0.5) * 3, y + 1 + Math.random() * 2, t.z + (Math.random() - 0.5) * 3, 3, Math.random() < 0.6 ? PUFF.soot : PUFF.fire);
  }

  /** Pieces that fly off in all directions, bounce once and are gone. */
  private bits(x: number, y: number, z: number, age: number, life: number, count: number, speed: number, colors: number[], r: (n: number) => number) {
    if (age < 0 || age > life) return;
    const size = Math.max(0.01, Math.min(1, (life - age) * 3) * 0.5);
    for (let i = 0; i < count; i++) {
      const a = i * 2.4 + r(i) * 0.6, v = speed * (0.45 + Math.abs(r(i + 40)) * 0.75), px = x + Math.cos(a) * v * age, pz = z + Math.sin(a) * v * age, up = 5 + Math.abs(r(i + 9)) * 5, fall = up * age - 10 * age * age;
      this.m.makeRotationFromEuler(new THREE.Euler(age * (6 + i), a, age * (9 - i % 5))).scale(this.axis.set(size, size, size * 2)).setPosition(px, Math.max(this.ground(px, pz) + 0.08, y + fall), pz);
      const k = this.put('board', this.m);
      if (k >= 0) this.meshes.board.setColorAt(k, this.paint.setHex(colors[i % colors.length]));
    }
  }

  private crashed(t: Thing, tick: number, alpha: number, dt: number, emit: Emit) {
    const age = tick + alpha - t.born, { x, z, heading } = wreckAt(t, tick + alpha), size = Math.max(0.01, Math.min(1, age / 7, (t.until - tick - alpha) / 20)), after = (age - BANG) * DT;
    // Thrown up by the bang: the one that stood in the way turns over once, the others jump.
    const over = t.kind === WRECK && t.at === 1, length = over ? 0.95 : 0.55, up = after > 0 && after < length ? after / length : 0, hop = Math.sin(up * Math.PI) * (over ? 2 : 0.8);
    this.rest(x, z, heading, 0.04 + hop);
    if (up && !this.calm) {
      this.m.multiply(this.n.makeTranslation(0, 0.8, 0)).multiply(over ? new THREE.Matrix4().makeRotationZ(up * Math.PI * 2) : new THREE.Matrix4().makeRotationX(Math.sin(up * Math.PI) * (t.kind === SUV ? 0.32 : -0.22))).multiply(this.n.makeTranslation(0, -0.8, 0));
    }
    const k = this.put(t.kind === SUV ? 'suv' : 'wreck', this.m.multiply(this.n.makeScale(size, size, size)));
    // Rubber from the brakes, dust from the slide
    const smoking = after < 0 ? t.kind === SUV && after > -0.7 : after < 0.9;
    if (smoking && Math.random() < dt * 60) emit(x - Math.sin(heading) * 1.7 + (Math.random() - 0.5) * 1.6, this.ground(x, z) + 0.3, z - Math.cos(heading) * 1.7 + (Math.random() - 0.5) * 1.6, 0.6, PUFF.dust);
    if (t.kind === WRECK) {
      if (k >= 0) this.meshes.wreck.setColorAt(k, this.paint.setHex(WRECK_COLORS[t.at % 3]));
      return;
    }
    if (after < 0) return;
    const mid = { x: t.x + Math.sin(t.lean) * 0.8, z: t.z + Math.cos(t.lean) * 0.8 }, floor = this.ground(mid.x, mid.z);
    this.bits(mid.x, floor + 1, mid.z, after, 1.5, 26, 9, [0xd8f4ff, 0x9fb7c4, 0x0d0f12, 0xc8372d, 0x2f6fb5], (n) => Math.sin(n * 7.3 + t.id * 1.9));
    // A flash and sparks
    if (after < 0.32) for (let i = 0; i < 9; i++) {
      const a = i * 0.7, out = after * (i ? 12 : 0), fat = Math.max(0.01, (i ? 0.3 : 1.5) * (1 - after / 0.32));
      this.glow(this.m.makeScale(fat, fat, fat).setPosition(mid.x + Math.cos(a) * out, floor + 1 + (i % 3) * after * 5, mid.z + Math.sin(a) * out), after);
    }
    this.put('shards', this.rest(t.x, t.z, t.lean, 0.05).multiply(this.n.makeScale(Math.min(1, after * 6), 1, Math.min(1, after * 6))));
    // Steam from the radiator, a burst of it at first
    const y = this.ground(x, z) + 1.4, ahead = 1.7;
    if (Math.random() < dt * (after < 0.4 ? 70 : 9)) emit(x + Math.sin(heading) * ahead + (Math.random() - 0.5), y, z + Math.cos(heading) * ahead + (Math.random() - 0.5), 2.2);
  }

  private debris(t: Thing, age: number) {
    const life = ITEM.barricade.debris * DT, size = Math.min(1, (life - age) * 3), color = new THREE.Color();
    for (let i = 0; i < BOARDS; i++) {
      const r = (k: number) => Math.sin(i * 12.9 + k * 78.2 + t.id * 3.7) * 0.5, side = (i / (BOARDS - 1) - 0.5) * 3.6, slide = Math.min(age, 1.1);
      const x = t.x + Math.cos(t.heading) * side + (t.vx * (0.45 + r(1) * 0.4) + r(2) * 9) * slide, z = t.z - Math.sin(t.heading) * side + (t.vz * (0.45 + r(1) * 0.4) + r(3) * 9) * slide;
      const y = Math.max(0.08, 0.8 + (4 + r(4) * 4) * age - 11 * age * age), turn = Math.min(age, 0.95);
      this.m.makeRotationFromEuler(new THREE.Euler(y > 0.08 ? r(5) * 22 * turn : 0, t.heading + r(6) * 14 * turn, y > 0.08 ? r(7) * 18 * turn : 0, 'YXZ')).scale(this.axis.setScalar(Math.max(0.01, size))).setPosition(x, this.ground(x, z) + y, z);
      const k = this.put('board', this.m);
      if (k >= 0) this.meshes.board.setColorAt(k, color.setHex(i % 2 ? 0xd42a2a : 0xf7f5ee));
    }
  }

  private fixtures(items: ItemState, tick: number, alpha: number, dt: number, near: (p: { x: number; z: number }) => boolean, emit: Emit) {
    this.field.fixtures.forEach((f, i) => {
      const lamp = this.lampOf[i], hit = isBroken(items, i, tick) ? items.broken[i] : null, age = hit ? (tick - hit.tick + alpha) * DT : 0;
      if (lamp >= 0) {
        if (!hit) {
          if (this.fallen.delete(i)) this.moveLamp(lamp, this.lampAt[lamp], this.lampAt[lamp]);
          return;
        }
        if (age > FALL + 0.6 && this.fallen.has(i)) return;
        if (age > FALL + 0.6) this.fallen.add(i);
        else this.fallen.delete(i);
        // Falls faster and faster, then bounces once.
        const k = age / FALL, down = k < 1 ? k * k : 1 - Math.max(0, Math.sin(((k - 1) / 1.09) * Math.PI)) * 0.06, slide = Math.min(age, 0.5) * 0.12;
        this.topple(Math.atan2(hit.vx, hit.vz), down * 1.53).setPosition(f.x + hit.vx * slide, this.ground(f.x, f.z) + 0.1, f.z + hit.vz * slide);
        this.m.multiply(this.n.makeRotationY(f.heading));
        this.moveLamp(lamp, this.m, null);
        return;
      }
      if (!near(f)) return;
      const y = this.ground(f.x, f.z);
      this.put('stump', this.m.makeRotationY(f.heading).setPosition(f.x, y, f.z));
      if (!hit) return void this.put('hydrant', this.m);
      if (age < 2.2) {
        const top = Math.max(0.1, 10 * age - 9.5 * age * age);
        this.topple(Math.atan2(hit.vx, hit.vz), age * 7).setPosition(f.x + hit.vx * age * 0.55, this.ground(f.x + hit.vx * age * 0.55, f.z + hit.vz * age * 0.55) + top, f.z + hit.vz * age * 0.55);
        this.put('hydrant', this.m);
      }
      if (age > SPRAY) return;
      const force = Math.min(1, age * 7) * Math.min(1, (SPRAY - age) / 1.5), wobble = this.calm ? 1 : 1 + Math.sin(age * 31) * 0.07;
      this.put('spray', this.m.makeScale(0.55 + force * 0.6, Math.max(0.01, 4.2 * force * wobble), 0.55 + force * 0.6).setPosition(f.x, y + 0.2, f.z));
      if (Math.random() < dt * 45 * force) emit(f.x + (Math.random() - 0.5) * 0.7, y + 3.2 * force, f.z + (Math.random() - 0.5) * 0.7, 2.5 * force);
    });
  }

  /** Move a post with its light. A fallen one has gone out. */
  private moveLamp(lamp: number, post: THREE.Matrix4, lights: THREE.Matrix4 | null) {
    this.lamps.forEach((layer, i) => {
      const { mesh, slot } = layer[lamp];
      mesh.setMatrixAt(slot, i ? lights ?? this.n.makeScale(0, 0, 0) : post);
      mesh.instanceMatrix.needsUpdate = true;
    });
  }
}
