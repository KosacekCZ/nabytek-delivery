import * as THREE from 'three';
import { golden } from '../sim/cityEvents.ts';
import type { City } from '../sim/city.ts';
import type { ExpressWorld } from '../sim/express.ts';
import type { Mayhem } from '../sim/mayhem.ts';
import { stack } from './furniture.ts';

const GOLD = 0xffc928, LOST = 0xffffff;

/** Furniture on the ground, with a ring to find it by, and a tall light over the golden sofa wherever it is. */
export class GoodsView {
  private piles = new Map<number, THREE.Group>();
  private ring = new THREE.RingGeometry(1.5, 1.9, 32).rotateX(-Math.PI / 2);
  private flat = (color: number) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -12 });
  private materials = [this.flat(LOST), this.flat(GOLD)];
  private beam: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;

  constructor(private scene: THREE.Scene, private city: City) {
    this.beam = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.9, 90, 20, 1, true).translate(0, 45, 0), new THREE.MeshBasicMaterial({ color: GOLD, transparent: true, opacity: 0.38, depthWrite: false, side: THREE.DoubleSide, fog: false }));
    this.beam.visible = false;
    scene.add(this.beam);
  }

  update(world: ExpressWorld & { mayhem: Mayhem }, time: number, calm: boolean) {
    const { goods } = world.mayhem, { city, piles } = this;
    for (const [id, pile] of piles) if (!goods.some((g) => g.id === id)) { pile.removeFromParent(); piles.delete(id); }
    for (const g of goods) {
      let pile = piles.get(g.id);
      if (!pile) {
        pile = new THREE.Group();
        const things = new THREE.Group().add(...stack(g.order.load, g.order.golden ? 1.1 : 0.7)), ring = new THREE.Mesh(this.ring, this.materials[g.order.golden ?? 0]);
        ring.position.y = 0.1;
        pile.add(things, ring);
        pile.position.set(g.x, city.ground(g.x, g.z) + 0.05, g.z);
        piles.set(g.id, pile);
        this.scene.add(pile);
      }
      if (!calm) pile.children[0].rotation.y = time * (g.order.golden ? 1.2 : 0.5);
    }
    const prize = golden(world);
    this.beam.visible = !!prize;
    if (prize) this.beam.position.set(prize.at.x, city.height(prize.at.x, prize.at.z), prize.at.z);
  }

  dispose() {
    for (const pile of this.piles.values()) pile.removeFromParent();
    this.beam.removeFromParent();
    for (const o of [this.ring, ...this.materials, this.beam.geometry, this.beam.material]) o.dispose();
  }
}
