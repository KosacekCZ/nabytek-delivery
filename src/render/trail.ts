import * as THREE from 'three';

const POINTS = 44, WIDTH = 0.62;
/** Metres between points, so that a trail is about 24 m long at any speed. */
const STEP = 0.55;

/** A band of light on the road behind a vehicle. `color` null is a rainbow. */
export class Trail {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private spine: { p: THREE.Vector3; side: THREE.Vector3; hue: number }[] = [];
  private pos = new Float32Array(POINTS * 9);
  private col = new Float32Array(POINTS * 12);
  private tone = new THREE.Color();
  private travelled = 0;
  private strength = 0;

  constructor(private color: number | null) {
    const geo = new THREE.BufferGeometry(), index: number[] = [];
    // Three points across: bright in the middle, gone at the edges.
    for (let i = 0; i + 1 < POINTS; i++) for (const k of [0, 1]) {
      const a = i * 3 + k, b = a + 3;
      index.push(a, a + 1, b, b, a + 1, b + 1);
    }
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(this.col, 4));
    geo.setIndex(index);
    this.mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -4 }));
    this.mesh.frustumCulled = false;
  }

  /** `at` is the middle of the rear axle on the ground, `right` a unit vector to the vehicle's right. */
  update(at: THREE.Vector3, right: THREE.Vector3, speed: number, dt: number) {
    this.strength += ((speed > 5 ? 1 : 0) - this.strength) * (1 - Math.exp(-4 * dt));
    const head = this.spine[0], moved = head ? head.p.distanceTo(at) : Infinity;
    if (moved > 12) this.spine = []; // put back on the road, or a new start
    if (!this.spine.length || moved >= STEP) {
      if (this.spine.length) this.travelled += moved;
      this.spine.unshift({ p: at.clone(), side: right.clone(), hue: this.travelled / 14 });
      this.spine.length = Math.min(this.spine.length, POINTS - 1);
    }
    const last = this.spine.length;
    for (let i = 0; i < POINTS; i++) {
      // The first point is always at the vehicle, the last one is repeated to fill up.
      const s = i ? this.spine[Math.min(i, last) - 1] : { p: at, side: right, hue: this.spine[0].hue }, fade = i >= last ? 0 : (1 - i / last) * this.strength;
      if (this.color === null) this.tone.setHSL(s.hue % 1, 1, 0.55);
      else this.tone.set(this.color);
      for (const k of [0, 1, 2]) {
        const o = (k - 1) * WIDTH, n = i * 3 + k;
        this.pos.set([s.p.x + s.side.x * o, s.p.y + 0.09, s.p.z + s.side.z * o], n * 3);
        this.col.set([this.tone.r, this.tone.g, this.tone.b, k === 1 ? fade * 0.95 : fade * 0.25], n * 4);
      }
    }
    this.mesh.geometry.attributes.position.needsUpdate = this.mesh.geometry.attributes.color.needsUpdate = true;
  }

  dispose() {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
