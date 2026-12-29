import * as THREE from 'three';
import { CHECKPOINTS } from '../sim/config.ts';
import { kindAt } from '../sim/delivery.ts';
import type { Track } from '../sim/track.ts';
import type { World } from '../sim/world.ts';
import { furniture, furnitureMaterial } from './furniture.ts';

const SHOWN = 260; // metres
const MAX = 24; // instances of one product in view

const LEAN = new THREE.Matrix4();
const FLAT = furniture.map((geo) => {
  geo.computeBoundingBox();
  return geo.boundingBox!.max.y < 0.7;
});

/** Furniture on the road, the checkpoint curtain and goods unloaded beside it. */
export class DeliveryView {
  private items: THREE.InstancedMesh[];
  private rings: THREE.InstancedMesh;
  private curtain: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private piles = new THREE.Group();
  private pilesFor = 0;
  private m = new THREE.Matrix4();
  private places: { x: number; y: number; z: number }[];

  constructor(scene: THREE.Scene, private track: Track) {
    this.places = track.slots.map(({ s, d }) => {
      const p = track.pose(s, d);
      return { x: p.x, y: track.height(p.x, p.z), z: p.z };
    });
    this.items = furniture.map((geo) => {
      const mesh = new THREE.InstancedMesh(geo, furnitureMaterial, MAX);
      mesh.castShadow = true;
      return mesh;
    });
    this.rings = new THREE.InstancedMesh(
      new THREE.RingGeometry(1.15, 1.5, 28).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0xffd23c, transparent: true, opacity: 0.85, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3 }),
      MAX * 3,
    );
    for (const mesh of [...this.items, this.rings]) {
      mesh.frustumCulled = false;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    }

    const c = document.createElement('canvas'), g = c.getContext('2d')!, fade = g.createLinearGradient(0, 0, 0, 64);
    c.width = 4; c.height = 64;
    fade.addColorStop(0, 'rgba(255,255,255,.05)'); fade.addColorStop(1, 'rgba(255,255,255,.75)');
    g.fillStyle = fade;
    g.fillRect(0, 0, 4, 64);
    this.curtain = new THREE.Mesh(new THREE.PlaneGeometry(22, 7).translate(0, 3.4, 0), new THREE.MeshBasicMaterial({
      map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false, side: THREE.DoubleSide,
    }));
    scene.add(...this.items, this.rings, this.curtain, this.piles);
  }

  reset() {
    this.piles.clear();
    this.pilesFor = 0;
  }

  update(world: World, me: number, time: number) {
    const car = world.cars[me], counts = this.items.map(() => 0);
    let ring = 0;
    this.places.forEach((p, i) => {
      const state = world.pickups[i];
      if (!state || world.raceTick < state.readyAt && state.readyAt > 0) return;
      if ((p.x - car.x) ** 2 + (p.z - car.z) ** 2 > SHOWN * SHOWN) return;
      const kind = kindAt(i, state.gen);
      if (counts[kind] >= MAX || ring >= MAX * 3) return;
      const size = 0.9;
      // Low, flat goods lean back so they can be seen from behind the wheel.
      const lean = FLAT[kind] ? 0.9 : 0;
      this.m.makeRotationY(time * 1.3 + i).multiply(LEAN.makeRotationX(lean)).scale(new THREE.Vector3(size, size, size)).setPosition(p.x, p.y + (FLAT[kind] ? 1.15 : 0.55) + Math.sin(time * 2.6 + i) * 0.13, p.z);
      this.items[kind].setMatrixAt(counts[kind]++, this.m);
      this.rings.setMatrixAt(ring++, this.m.makeTranslation(p.x, p.y + 0.09, p.z));
    });
    this.items.forEach((mesh, k) => { mesh.count = counts[k]; mesh.visible = counts[k] > 0; mesh.instanceMatrix.needsUpdate = true; });
    this.rings.count = ring;
    this.rings.instanceMatrix.needsUpdate = true;

    // Curtain at the player's next checkpoint: gold while it can be won, grey once someone has sold there.
    const next = car.passed, left = next < CHECKPOINTS * world.settings.laps;
    // Without deliveries only the start line matters.
    this.curtain.visible = left && !world.over && (!world.settings.drift || (next + 1) % CHECKPOINTS === 0);
    if (left) {
      const p = this.track.pose(((next + 1) / CHECKPOINTS) * this.track.length);
      this.curtain.position.set(p.x, this.track.height(p.x, p.z), p.z);
      this.curtain.rotation.y = p.heading;
      this.curtain.material.color.setHex(world.sales[next] ? 0x9aa3aa : 0xffcf33);
      this.curtain.material.opacity = 0.62 + Math.sin(time * 3) * 0.12;
    }
    while (this.pilesFor < world.sales.length) this.unload(this.pilesFor, world.sales[this.pilesFor++].load);
  }

  /** Set the sold goods down on the pavement just past the checkpoint. */
  private unload(checkpoint: number, load: number[]) {
    const at = ((checkpoint + 1) / CHECKPOINTS) * this.track.length, side = Math.floor(checkpoint / CHECKPOINTS) % 2 ? -1 : 1;
    load.forEach((kind, i) => {
      const p = this.track.pose(at + 7 + i * 2.6, side * 9.6), mesh = new THREE.Mesh(furniture[kind], furnitureMaterial);
      mesh.position.set(p.x, this.track.height(p.x, p.z) + 0.03, p.z);
      mesh.rotation.y = p.heading - (side * Math.PI) / 2;
      mesh.castShadow = true;
      this.piles.add(mesh);
    });
  }
}
