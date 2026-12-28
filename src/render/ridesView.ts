import * as THREE from 'three';
import { RIDE } from '../sim/vehicles.ts';
import { CAR_COLORS, TRAFFIC_MODELS } from './expressView.ts';
import { stack } from './furniture.ts';
import { headlightGlow } from './headlights.ts';
import { bulldozer } from './itemsView.ts';

/** A car, van or bulldozer that is not one of the players' own vans. */
class Ride {
  readonly root = new THREE.Group();
  readonly height: number;
  readonly cargo = new THREE.Group();
  used = true;
  private loaded = '';

  constructor(readonly ride: number, readonly paint: number, geometry: THREE.BufferGeometry, material: THREE.Material, glow: THREE.Object3D | null) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = mesh.receiveShadow = true;
    this.height = ride === RIDE.dozer ? 2.7 : ride === RIDE.wagon ? 2.3 : 1.65;
    this.cargo.position.set(0, this.height, ride === RIDE.dozer ? -0.5 : -0.35);
    this.root.add(mesh, this.cargo);
    if (glow) this.root.add(glow);
  }

  carry(load: number[]) {
    if (load.join() === this.loaded) return;
    this.loaded = load.join();
    this.cargo.clear();
    if (load.length) this.cargo.add(...stack(load, 0.42));
  }
}

/** Hijacked cars and bulldozers, driven, parked or going down in the river. */
export class RidesView {
  private rides = new Map<string, Ride>();
  private geometry: Record<number, THREE.BufferGeometry> = {};
  private materials = new Map<number, THREE.Material>();

  constructor(private scene: THREE.Scene, private night: boolean) {
    this.geometry = { [RIDE.car]: TRAFFIC_MODELS[0](), [RIDE.wagon]: TRAFFIC_MODELS[1](), [RIDE.dozer]: bulldozer() };
  }

  /** Call before the `take`s of a frame, and `sweep` after them. */
  begin() { for (const r of this.rides.values()) r.used = false; }

  /** The model that goes with a `key`, which stays the same from frame to frame. */
  take(key: string, ride: number, paint: number) {
    let r = this.rides.get(key);
    if (r && (r.ride !== ride || r.paint !== paint)) { r.root.removeFromParent(); r = undefined; }
    if (!r) {
      const color = ride === RIDE.dozer ? 0xffffff : CAR_COLORS[paint];
      if (!this.materials.has(color)) this.materials.set(color, new THREE.MeshLambertMaterial({ vertexColors: true, color }));
      this.rides.set(key, r = new Ride(ride, paint, this.geometry[ride], this.materials.get(color)!, this.night ? headlightGlow() : null));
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
    for (const o of [...Object.values(this.geometry), ...this.materials.values()]) o.dispose();
  }
}
