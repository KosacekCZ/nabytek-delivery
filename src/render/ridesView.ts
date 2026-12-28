import * as THREE from 'three';
import { RIDE } from '../sim/vehicles.ts';
import { CAR_COLORS, TRAFFIC_MODELS } from './expressView.ts';
import { stack } from './furniture.ts';
import { headlightGlow } from './headlights.ts';
import { box, merge, tint } from './geo.ts';
import type { Character } from './character.ts';
import { bulldozer } from './itemsView.ts';

const SCOOTERS = [0x19c37d, 0xf2622e, 0x8e5bd6];
const tube = (r: number, length: number, color: number, sides = 10) => tint(new THREE.CylinderGeometry(r, r, length, sides), color);

/** Its colour goes on the parts that are white. */
function scooter() {
  const dark = 0x24282d, wheel = (z: number) => [tube(0.17, 0.09, 0x15171a, 16).rotateZ(Math.PI / 2).translate(0, 0.17, z), tube(0.08, 0.11, 0xb9bec4).rotateZ(Math.PI / 2).translate(0, 0.17, z)];
  return merge([
    box(0.3, 0.09, 1.15, 0, 0.24, -0.08, 0xffffff), box(0.24, 0.02, 0.95, 0, 0.295, -0.12, dark), ...wheel(0.72), ...wheel(-0.68), box(0.14, 0.05, 0.32, 0, 0.37, -0.66, dark),
    tube(0.04, 1.2, 0xffffff).rotateX(-0.13).translate(0, 0.86, 0.6), tube(0.03, 0.66, dark).rotateZ(Math.PI / 2).translate(0, 1.44, 0.52), box(0.12, 0.09, 0.06, 0, 1.4, 0.58, 0xfff3c4), box(0.1, 0.06, 0.03, 0, 0.3, -0.86, 0xb01818),
  ]);
}

function tank() {
  const olive = 0x5c6b3a, light = 0x74844b, dark = 0x2a2d28, parts = [
    box(2, 0.7, 4.7, 0, 0.95, 0, olive), box(1.9, 0.5, 0.9, 0, 0.85, 2.4, light), box(2.7, 0.14, 5, 0, 1.22, 0, light),
    tint(new THREE.CylinderGeometry(0.85, 1.12, 0.72, 8).rotateY(Math.PI / 8).scale(1, 1, 1.25).translate(0, 1.66, -0.25), olive),
    tube(0.13, 3.1, light, 12).rotateX(Math.PI / 2).translate(0, 1.7, 2.45), tube(0.19, 0.42, dark, 12).rotateX(Math.PI / 2).translate(0, 1.7, 3.95), tube(0.46, 0.1, dark, 16).translate(0, 2.05, -0.45),
    ...[[-1.02, 0.9], [1.02, 0.9]].map(([x, y]) => box(0.16, 0.16, 0.1, x * 0.8, y + 0.15, 2.88, 0xfff3c4)), box(0.5, 0.5, 0.5, 0.5, 1.55, -1.9, dark), tube(0.02, 1.8, dark, 5).translate(-0.6, 2.8, -0.9),
  ];
  for (const s of [1, -1]) {
    parts.push(box(0.56, 0.86, 4.5, s * 1.14, 0.5, 0, dark), box(0.05, 0.34, 1, s * 0.9, 1.72, -0.3, 0xffffff));
    for (let i = 0; i < 6; i++) parts.push(tube(0.3, 0.6, i === 0 || i === 5 ? light : olive, 14).rotateZ(Math.PI / 2).translate(s * 1.14, 0.46, -1.8 + i * 0.72));
  }
  return merge(parts);
}

function helicopter() {
  const red = 0xd8262c, white = 0xf4f6f7, dark = 0x24282d, parts = [
    tint(new THREE.SphereGeometry(1, 20, 14).scale(1.02, 1, 1.75).translate(0, 1.55, 0.3), red), tint(new THREE.SphereGeometry(1, 20, 14).scale(0.9, 0.84, 1.2).translate(0, 1.68, 0.98), 0x9fd0e6),
    tint(new THREE.CylinderGeometry(0.42, 0.14, 4.2, 12).rotateX(Math.PI / 2).translate(0, 1.8, -3), red), box(0.1, 1.5, 0.8, 0, 2.35, -5, white), box(1.7, 0.08, 0.5, 0, 1.85, -4.5, white),
    tube(0.11, 0.7, dark).translate(0, 2.75, 0), box(1.96, 0.24, 1.5, 0, 1.3, -0.3, white),
  ];
  for (const s of [1, -1]) parts.push(tube(0.06, 3.4, dark).rotateX(Math.PI / 2).translate(s * 0.95, 0.1, 0.2), ...[1.1, -0.7].map((z) => tube(0.045, 0.75, dark).rotateZ(s * 0.35).translate(s * 0.82, 0.42, z)));
  return merge(parts);
}
const blades = (n: number, length: number, wide: number) => merge(Array.from({ length: n }, (_, i) => box(length, 0.05, wide, length / 2, 0, 0, 0x2a2e33).rotateY((i / n) * Math.PI * 2)));

/** For each ride: the height of the camera's aim, where its load goes, and where the head of whoever drives sticks out, if it does. */
const SHAPES: Record<number, { tall: number; load: [number, number, number]; seat?: [number, number, number] }> = {
  [RIDE.car]: { tall: 1.65, load: [0, 1.65, -0.35] }, [RIDE.wagon]: { tall: 2.3, load: [0, 2.3, -0.35] }, [RIDE.dozer]: { tall: 2.7, load: [0, 2.7, -0.5] },
  [RIDE.scooter]: { tall: 1.7, load: [0, 0.32, -1.25] }, [RIDE.tank]: { tall: 2.5, load: [0, 1.3, -1.7], seat: [0, 2.45, -0.45] }, [RIDE.heli]: { tall: 2.9, load: [0, 2.55, -1.4] },
};

/** A car, van or bulldozer that is not one of the players' own vans. */
class Ride {
  readonly root = new THREE.Group();
  readonly height: number;
  readonly cargo = new THREE.Group();
  used = true;
  private rotors: THREE.Object3D[] = [];
  private spin = 0;
  private loaded = '';

  constructor(readonly ride: number, readonly paint: number, geometry: THREE.BufferGeometry, material: THREE.Material, glow: THREE.Object3D | null, wings?: THREE.BufferGeometry[]) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = mesh.receiveShadow = true;
    this.height = SHAPES[ride].tall;
    this.cargo.position.set(...SHAPES[ride].load);
    this.rotors = (wings ?? []).map((g) => new THREE.Mesh(g, material));
    this.rotors[0]?.position.set(0, 3.1, 0);
    this.rotors[1]?.position.set(0.16, 2.5, -5.1);
    if (this.rotors.length) this.root.add(...this.rotors);
    this.root.add(mesh, this.cargo);
    if (glow) this.root.add(glow);
  }

  /** Rotors take a moment to get going, and to stop. */
  turn(dt: number, on: boolean) {
    if (!this.rotors.length) return;
    this.spin += ((on ? 24 : 0) - this.spin) * Math.min(1, dt * 1.4);
    this.rotors[0].rotation.y += this.spin * dt;
    this.rotors[1].rotation.set(this.rotors[1].rotation.x + this.spin * 1.7 * dt, 0, Math.PI / 2, 'XYZ');
  }

  /** Show the driver, where one can see them. */
  board(who: Character) {
    const { seat } = SHAPES[this.ride];
    if (!seat) return;
    if (who.root.parent !== this.root) this.root.add(who.root);
    who.root.position.set(...seat);
    who.root.visible = true;
  }

  carry(load: number[]) {
    if (load.join() === this.loaded) return;
    this.loaded = load.join();
    this.cargo.clear();
    if (load.length) this.cargo.add(...stack(load, this.ride === RIDE.scooter ? 0.32 : 0.42));
  }
}

/** Everything but the players' own vans, driven, parked or going down in the river. */
export class RidesView {
  private rides = new Map<string, Ride>();
  private geometry: Record<number, THREE.BufferGeometry> = {};
  private wings: THREE.BufferGeometry[];
  private materials = new Map<number, THREE.Material>();

  constructor(private scene: THREE.Scene, private night: boolean) {
    this.geometry = { [RIDE.car]: TRAFFIC_MODELS[0](), [RIDE.wagon]: TRAFFIC_MODELS[1](), [RIDE.dozer]: bulldozer(), [RIDE.scooter]: scooter(), [RIDE.tank]: tank(), [RIDE.heli]: helicopter() };
    this.wings = [blades(4, 4.9, 0.3), blades(3, 0.8, 0.16)];
  }

  /** Call before the `take`s of a frame, and `sweep` after them. */
  begin() { for (const r of this.rides.values()) r.used = false; }

  /** The model that goes with a `key`, which stays the same from frame to frame. */
  take(key: string, ride: number, paint: number) {
    let r = this.rides.get(key);
    if (r && (r.ride !== ride || r.paint !== paint)) { r.root.removeFromParent(); r = undefined; }
    if (!r) {
      const color = ride === RIDE.car || ride === RIDE.wagon ? CAR_COLORS[paint] : ride === RIDE.scooter ? SCOOTERS[paint] : 0xffffff;
      if (!this.materials.has(color)) this.materials.set(color, new THREE.MeshLambertMaterial({ vertexColors: true, color }));
      this.rides.set(key, r = new Ride(ride, paint, this.geometry[ride], this.materials.get(color)!, this.night && ride !== RIDE.scooter && ride !== RIDE.heli ? headlightGlow() : null, ride === RIDE.heli ? this.wings : undefined));
      this.scene.add(r.root);
    }
    r.used = true;
    return r;
  }

  sweep() {
    for (const [key, r] of this.rides) if (!r.used) { r.root.removeFromParent(); this.rides.delete(key); }
  }

  dispose() {
    this.begin();
    this.sweep();
    for (const o of [...Object.values(this.geometry), ...this.wings, ...this.materials.values()]) o.dispose();
  }
}
