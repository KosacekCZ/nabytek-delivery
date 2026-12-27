import * as THREE from 'three';
import { CATALOG } from '../sim/catalog.ts';
import { DT } from '../sim/config.ts';
import type { Field } from '../sim/field.ts';
import { BARRICADE, isBroken, ITEM, itemAt, ITEMS, OIL, STONE, type ItemState, type Thing } from '../sim/items.ts';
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

/** One model for each of ITEMS, resting on y = 0, as it looks when it is on offer. */
const MODELS = [bananaPeel, oilCan, nitroBottle, barricade, stoneFigure];
const SIZES = [0.95, 0.85, 0.95, 0.42, 0.72];

/** For the pictures on the item slot. */
export const itemModels = () => MODELS.map((make, i) => {
  const mesh = new THREE.Mesh(make(), new THREE.MeshLambertMaterial({ vertexColors: true })), size = [1.75, 1.45, 1.25, 0.58, 1][i];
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

type Emit = (x: number, y: number, z: number, up: number) => void;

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
  private calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

  constructor(private scene: THREE.Scene, private field: Field, private ground: (x: number, z: number) => number, theme: Theme) {
    const matte = () => new THREE.MeshLambertMaterial({ vertexColors: true, color: new THREE.Color().setScalar(theme.night ? 1.7 : 1) });
    MODELS.forEach((make, i) => this.instances(ITEMS[i].id, make(), matte(), MAX));
    this.instances('puddle', puddle(), new THREE.MeshPhongMaterial({ color: 0x0a0a12, specular: 0x8a7bd0, shininess: 70, transparent: true, opacity: 0.9, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -7, polygonOffsetUnits: -14 }), ITEM.most, false);
    this.instances('ring', new THREE.RingGeometry(1.15, 1.5, 28).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x35d6ff, transparent: true, opacity: 0.9, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -12 }), MAX, false);
    this.instances('bubble', new THREE.SphereGeometry(1.05, 20, 14), new THREE.MeshLambertMaterial({ color: 0x8fe8ff, emissive: 0x35b6e0, emissiveIntensity: 0.5, transparent: true, opacity: 0.24, depthWrite: false }), MAX, false);
    this.instances('board', new THREE.BoxGeometry(1.1, 0.3, 0.1), new THREE.MeshLambertMaterial(), ITEM.most * BOARDS);
    this.instances('spray', new THREE.CylinderGeometry(0.62, 0.16, 1, 12, 1, true).translate(0, 0.5, 0), new THREE.MeshBasicMaterial({ color: theme.night ? 0x8fb4d0 : 0xd8f1ff, transparent: true, opacity: 0.6, depthWrite: false, side: THREE.DoubleSide }), 32, false);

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

  /** `emit` throws up a drop of water. */
  update({ items, tick }: { items: ItemState; tick: number }, alpha: number, time: number, dt: number, at: THREE.Vector3, emit: Emit) {
    const { m, ground } = this, near = (p: { x: number; z: number }) => (p.x - at.x) ** 2 + (p.z - at.z) ** 2 < SHOWN * SHOWN;
    this.counts = {};
    this.field.boxes.forEach((b, i) => {
      const { gen, readyAt } = items.boxes[i];
      if (tick < readyAt || !near(b)) return;
      const kind = itemAt(i, gen), y = ground(b.x, b.z), bob = this.calm ? 0 : Math.sin(time * 2.4 + i) * 0.1, size = SIZES[kind];
      m.makeRotationY(time * 1.4 + i).scale(this.axis.setScalar(size)).setPosition(b.x, y + 0.62 + bob, b.z);
      this.put(ITEMS[kind].id, m);
      this.put('bubble', m.makeTranslation(b.x, y + 1.25 + bob, b.z));
      this.put('ring', m.makeTranslation(b.x, y + 0.1, b.z));
    });
    for (const t of items.things) if (near(t)) this.thing(t, tick, alpha);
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

  private thing(t: Thing, tick: number, alpha: number) {
    if (t.kind === STONE) {
      // Drawn a little behind, where it was between the last two ticks.
      const back = (1 - alpha) * DT, x = t.x - t.vx * back, z = t.z - t.vz * back, tip = t.tip - t.roll * back;
      const centre = (STONE_HEIGHT / 2) * Math.abs(Math.cos(tip)) + STONE_RADIUS * Math.abs(Math.sin(tip));
      this.topple(t.lean, tip).setPosition(x, this.ground(x, z) + t.y + centre, z);
      this.m.multiply(this.n.makeRotationY(t.heading - t.spin * back)).multiply(this.n.makeTranslation(0, -STONE_HEIGHT / 2, 0));
      this.put('stone', this.m);
    } else if (t.kind !== BARRICADE) this.put(t.kind === OIL ? 'puddle' : ITEMS[t.kind].id, this.rest(t.x, t.z, t.heading, t.kind === OIL ? 0.1 : 0.03));
    else if (t.hp > 0) this.put('barricade', this.rest(t.x, t.z, t.heading, 0.03));
    else this.debris(t, (tick - (t.until - ITEM.barricade.debris) + alpha) * DT);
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
