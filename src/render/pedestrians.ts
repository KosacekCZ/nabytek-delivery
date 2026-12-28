import * as THREE from 'three';
import { STREET, type City } from '../sim/city.ts';
import { DT } from '../sim/config.ts';
import { hash } from '../sim/delivery.ts';
import type { ExpressWorld } from '../sim/express.ts';
import { CROWD, ITEM, shopper, touch, type Thing } from '../sim/items.ts';
import { isDown, PEDESTRIANS, walkerAt, walkers, type Walker } from '../sim/pedestrians.ts';
import { box, merge, random, tint } from './geo.ts';
import { ELBOW_L, FOOT_L, HAND_L, HEAD, HIP_L, HIP_R, JOINTS, KNEE_L, Ragdoll, SHOULDER_L, SHOULDER_R, stride, type Surroundings } from './ragdoll.ts';

const SHOWN = 170;
/** Seconds until someone who was hit is gone, and those that they take to go and to come back. */
const LIES = 9, FADES = 0.5;
/** Larger than life, though less so than the customers, who have to be found. */
const LARGER = 1.2;

/** Most people of furniture sales at a time. */
const SHOPPERS = 90;

const SKIN = [0xf4c9a8, 0xf0bd9c, 0xe3a981, 0xc68a5f, 0x8f5f3f];
const HAIR = [0x2a201d, 0x4a3426, 0x7a5233, 0xb98a4e, 0xd8c08a, 0x9b9a98, 0xa4452a];
const TOP = [0xc8372d, 0x2f6fb5, 0xd9a321, 0x5d8a57, 0xf0ece2, 0x7a4c8f, 0x2c3a52, 0xe58a9b, 0x3f9c95, 0x8a5a3a];
const LEGS = [0x2f3b52, 0x23262b, 0x6d6455, 0x44505e, 0x8b7a5e, 0x34507a];
const SHOES = [0xf5f4ef, 0x23262b, 0x6d4a30, 0xc8372d];

const ball = (x: number, y: number, z: number, sx: number, sy: number, sz: number, color: number, detail = 10) =>
  tint(new THREE.SphereGeometry(1, detail, Math.ceil(detail * 0.7)).scale(sx, sy, sz).translate(x, y, z), color);
const WHITE = 0xffffff, DARK = 0x2b2422, R = 0.34;
/** Everything is white where the person's own colour goes. Heads have their middle at the origin and face +z. */
const MODELS = {
  head: () => merge([
    ball(0, 0, 0, 0.88, 1.02, 0.92, WHITE, 16), ball(0, -0.14, 0.93, 0.11, 0.13, 0.13, 0xf2d3c8, 6), ball(0, -0.42, 0.79, 0.22, 0.035, 0.05, 0x9c4a3e, 8),
    ...[1, -1].flatMap((s) => [ball(s * 0.88, -0.04, 0, 0.11, 0.2, 0.15, WHITE, 6), ball(s * 0.3, 0.08, 0.85, 0.085, 0.12, 0.05, DARK, 8), ball(s * 0.32, 0.35, 0.83, 0.16, 0.04, 0.05, 0x6b5142, 6)]),
  ]).scale(R, R, R),
  // Short, long and tied up
  short: () => merge([crown(1.7, 0.7), ball(0, 0.85, 0.3, 0.66, 0.24, 0.52, WHITE)]).scale(R, R, R),
  long: () => merge([crown(1.8, 0.72), ball(0, -0.32, -0.55, 0.86, 0.86, 0.42, WHITE), ...[1, -1].map((s) => ball(s * 0.86, -0.2, -0.05, 0.17, 0.72, 0.36, WHITE))]).scale(R, R, R),
  bun: () => merge([crown(1.75, 0.72), ball(0, 0.95, -0.62, 0.4, 0.38, 0.4, WHITE)]).scale(R, R, R),
  // From the middle between hips and shoulders. The neck is left to the head.
  torso: () => merge([tint(new THREE.CapsuleGeometry(0.21, 0.22, 4, 12).scale(1.2, 1, 0.92), WHITE), box(0.03, 0.34, 0.02, 0, 0.02, 0.19, 0xd0d0d0)]),
  limb: () => tint(new THREE.CapsuleGeometry(0.078, 0.235, 3, 8), WHITE),
  hand: () => ball(0, 0, 0, 0.078, 0.078, 0.078, WHITE, 8),
  shoe: () => ball(0, -0.01, 0.05, 0.088, 0.066, 0.16, WHITE, 8),
};
type Part = keyof typeof MODELS;
const PER_PERSON: Record<Part, number> = { head: 1, short: 1, long: 1, bun: 1, torso: 1, limb: 8, hand: 2, shoe: 2 };
const STYLES: Part[] = ['short', 'long', 'bun', 'short'];
function crown(reach: number, tilt: number) { return tint(new THREE.SphereGeometry(1, 16, 9, 0, Math.PI * 2, 0, reach).scale(0.97, 1.08, 1.02).rotateX(-tilt), WHITE); }

interface Person { size: number; width: number; hair: Part; skin: THREE.Color; hairColor: THREE.Color; top: THREE.Color; sleeves: THREE.Color; legs: THREE.Color; shoes: THREE.Color }

/** Passers-by in the open city: they walk where the simulation says, and go limp when it says they were hit. */
export class PedestriansView {
  private meshes = {} as Record<Part, THREE.InstancedMesh>;
  private counts = {} as Record<Part, number>;
  private people: Person[] = [];
  private crowd: Walker[] = [];
  private fallen = new Map<number, Ragdoll>();
  private lastTime = 0;
  /** How far each of the people at a sale has walked. */
  private walked = new Map<number, number>();
  private joints = new Float64Array(JOINTS * 3);
  private world = new Float64Array(JOINTS * 3);
  private around: Surroundings;
  private a = new THREE.Vector3(); private b = new THREE.Vector3(); private c = new THREE.Vector3();
  private side = new THREE.Vector3(); private up = new THREE.Vector3(); private front = new THREE.Vector3();
  private turn = new THREE.Matrix4(); private m = new THREE.Matrix4(); private q = new THREE.Quaternion(); private s = new THREE.Vector3();
  private readonly y = new THREE.Vector3(0, 1, 0);

  constructor(scene: THREE.Scene, private city: City) {
    const most = city.streets.length * PEDESTRIANS.perStreet + SHOPPERS, material = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
    for (const part of Object.keys(MODELS) as Part[]) {
      const mesh = this.meshes[part] = new THREE.InstancedMesh(MODELS[part](), material, most * PER_PERSON[part]);
      mesh.castShadow = true;
      mesh.frustumCulled = false;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      scene.add(mesh);
    }
    this.around = {
      vans: [], ground: (x, z) => city.ground(x, z) + 0.05,
      wall: (x, z, r) => {
        const { dist, nx, nz } = city.edge(x, z), over = dist - (STREET.wall - r);
        return over > 0 && !city.blockAt(x, z) ? { nx, nz, over } : null;
      },
    };
  }

  /** Forget who was lying about. */
  reset() { this.fallen.clear(); }

  private dress(seed: number) {
    const crowd = walkers(this.city, seed);
    if (crowd === this.crowd) return;
    this.crowd = crowd;
    this.people = crowd.map((w, i) => {
      const r = (n: number) => hash(seed + 7, i, n), one = (list: number[], n: number) => new THREE.Color(list[Math.floor(r(n) * list.length)]);
      const skin = one(SKIN, 61), top = one(TOP, 63), runs = Math.abs(w.pace) > 2;
      return {
        size: LARGER * (0.93 + r(64) * 0.14), width: runs ? 0.95 : 0.92 + r(65) ** 2 * 0.34, hair: STYLES[Math.floor(r(66) * STYLES.length)],
        skin, hairColor: one(HAIR, 62), top, sleeves: runs || r(67) < 0.4 ? skin : top, legs: runs && r(68) < 0.6 ? skin : one(LEGS, 69), shoes: one(SHOES, 70),
      };
    });
  }

  update(world: ExpressWorld, alpha: number, time: number, van: THREE.Vector3) {
    const { city, fallen, joints } = this, { struck, tick } = world, now = tick - 1 + alpha, dt = Math.max(0, time - this.lastTime);
    this.lastTime = time;
    this.dress(world.settings.seed);
    for (const part of Object.keys(MODELS) as Part[]) this.counts[part] = 0;
    this.around.vans = world.cars;
    this.crowd.forEach((w, i) => {
      const person = this.people[i], hit = struck[i];
      if (hit && isDown(struck, i, tick)) {
        const seconds = (now - hit.tick) * DT;
        if (seconds > LIES + FADES) return void fallen.delete(i);
        let body = fallen.get(i);
        if (!body) {
          const p = walkerAt(city, w, hit.tick);
          if (Math.hypot(p.x - van.x, p.z - van.z) > SHOWN) return;
          this.stand(w, person, hit.tick, p);
          fallen.set(i, body = new Ragdoll(joints, person.size, hit.vx, hit.vz, random(i * 977 + hit.tick)));
        }
        body.move(dt, this.around);
        const left = Math.min(1, (LIES + FADES - seconds) / FADES);
        this.draw(person, left < 1 ? this.shrink(body.at, left) : body.at, person.size * left);
        return;
      }
      fallen.delete(i);
      const p = walkerAt(city, w, now);
      if (Math.hypot(p.x - van.x, p.z - van.z) > SHOWN) return;
      // Squeeze past whatever stands in the way.
      for (const c of [...world.cars, ...world.traffic]) {
        if (Math.abs(c.x - p.x) > 4 || Math.abs(c.z - p.z) > 4 || Math.hypot(c.vx, c.vz) > PEDESTRIANS.topple) continue;
        const near = touch(c, p.x, p.z, PEDESTRIANS.radius + 0.1);
        if (near) { p.x += near.nx * near.deep; p.z += near.nz * near.deep; }
      }
      this.stand(w, person, now, p);
      const grown = hit ? Math.min(1, ((now - hit.tick - PEDESTRIANS.back) * DT) / FADES) : 1;
      if (grown <= 0) return;
      this.draw(person, grown < 1 ? this.shrink(joints, grown) : joints, person.size * grown);
    });
    if (world.mayhem) for (const t of world.items.things) if (t.kind === CROWD) this.shoppers(t, world, now, dt, van);
    for (const [part, mesh] of Object.entries(this.meshes) as [Part, THREE.InstancedMesh][]) {
      mesh.count = this.counts[part];
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  }

  /** The people of a furniture sale. Whoever was hit has lost their bit. */
  private shoppers(t: Thing, world: ExpressWorld, now: number, dt: number, van: THREE.Vector3) {
    if (Math.hypot(t.x - van.x, t.z - van.z) > SHOWN) return;
    const share = Math.max(0.01, Math.min(1, ((now - t.born) * DT) / FADES, ((t.until - now) * DT) / FADES));
    for (let k = 0; k < ITEM.crowd.people; k++) {
      const person = this.people[(t.id * 37 + k * 11) % this.people.length], key = 1e6 + t.id * 32 + k, up = t.hp >> k & 1;
      let body = this.fallen.get(key);
      if (up || !body) {
        const p = shopper(t, k, now), a = shopper(t, k, now - 6), b = shopper(t, k, now + 6), speed = Math.hypot(b.x - a.x, b.z - a.z) / (12 * DT);
        // Their pace changes all the time, so the steps follow the way they have come.
        const way = (this.walked.get(key) ?? k) + speed * dt;
        this.walked.set(key, way);
        this.step(p, Math.atan2(b.x - a.x, b.z - a.z), way, 0, person.size);
        if (up) {
          this.draw(person, share < 1 ? this.shrink(this.joints, share) : this.joints, person.size * share);
          continue;
        }
        const by = [...world.cars].sort((c, d) => Math.hypot(c.x - p.x, c.z - p.z) - Math.hypot(d.x - p.x, d.z - p.z))[0];
        this.fallen.set(key, body = new Ragdoll(this.joints, person.size, by.vx * PEDESTRIANS.fling, by.vz * PEDESTRIANS.fling, random(key)));
      }
      body.move(dt, this.around);
      this.draw(person, share < 1 ? this.shrink(body.at, share) : body.at, person.size * share);
    }
  }

  /** Put a walker's joints at `p` into `joints`, in mid-step. */
  private stand(w: Walker, { size }: Person, tick: number, p: { x: number; z: number }) {
    const { city } = this, a = walkerAt(city, w, tick, -0.4), b = walkerAt(city, w, tick, 0.4);
    this.step(p, Math.atan2(b.x - a.x, b.z - a.z), Math.abs(w.pace) * tick * DT, Math.abs(w.pace) > 2 ? 1 : 0, size);
  }

  private step(p: { x: number; z: number }, h: number, way: number, run: number, size: number) {
    const { city, joints } = this, sin = Math.sin(h), cos = Math.cos(h);
    const swing = run ? 0.75 : 0.48, step = 4 * 0.52 * Math.sin(swing) * size * (run ? 1.5 : 1);
    stride((way / step) * Math.PI * 2, swing, run, joints);
    const y = city.ground(p.x, p.z) + 0.05;
    for (let k = 0; k < joints.length; k += 3) {
      const x = joints[k] * size, z = joints[k + 2] * size;
      joints[k] = p.x + x * cos + z * sin;
      joints[k + 1] = y + joints[k + 1] * size;
      joints[k + 2] = p.z - x * sin + z * cos;
    }
  }

  /** The same pose, smaller, about the point on the ground below its middle. */
  private shrink(from: Float64Array, share: number) {
    const x = (from[HIP_L * 3] + from[HIP_R * 3]) / 2, z = (from[HIP_L * 3 + 2] + from[HIP_R * 3 + 2]) / 2, y = this.city.ground(x, z);
    const middle = [x, y, z];
    for (let k = 0; k < from.length; k++) this.world[k] = middle[k % 3] + (from[k] - middle[k % 3]) * share;
    return this.world;
  }

  private draw(p: Person, j: Float64Array, size: number) {
    const at = (v: THREE.Vector3, k: number) => v.fromArray(j, k * 3), { a, b, c, side, up } = this;
    at(a, SHOULDER_L).add(at(c, SHOULDER_R)).multiplyScalar(0.5);
    at(b, HIP_L).add(at(c, HIP_R)).multiplyScalar(0.5);
    side.fromArray(j, SHOULDER_L * 3).sub(c.fromArray(j, SHOULDER_R * 3)).add(c.fromArray(j, HIP_L * 3)).sub(c.fromArray(j, HIP_R * 3));
    up.copy(a).sub(b);
    this.put('torso', c.copy(a).add(b).multiplyScalar(0.5), size * p.width, size, p.top);
    at(c, HEAD);
    up.copy(c).sub(a);
    this.put('head', c, size, size, p.skin);
    this.put(p.hair, c, size, size, p.hairColor);
    for (const k of [0, 1]) {
      this.limb(j, SHOULDER_L + k, ELBOW_L + k, size, p.top);
      this.limb(j, ELBOW_L + k, HAND_L + k, size, p.sleeves);
      this.limb(j, HIP_L + k, KNEE_L + k, size * 1.25, p.legs, size);
      this.limb(j, KNEE_L + k, FOOT_L + k, size, p.legs);
      this.put('hand', at(c, HAND_L + k), size, size, p.skin);
      up.fromArray(j, (KNEE_L + k) * 3).sub(at(c, FOOT_L + k));
      this.put('shoe', c, size, size, p.shoes);
    }
  }

  /** Place a part along `up`, turned so that its left is as near to `side` as can be. */
  private put(part: Part, at: THREE.Vector3, wide: number, tall: number, color: THREE.Color) {
    const { front, up, turn, m } = this;
    up.normalize();
    front.crossVectors(this.side, up).normalize();
    turn.makeBasis(this.s.crossVectors(up, front), up, front);
    this.q.setFromRotationMatrix(turn);
    this.add(part, m.compose(at, this.q, this.s.set(wide, tall, wide)), color);
  }

  private limb(j: Float64Array, from: number, to: number, thick: number, color: THREE.Color, long = thick) {
    const { a, b, c } = this;
    a.fromArray(j, from * 3);
    b.fromArray(j, to * 3).sub(a);
    this.q.setFromUnitVectors(this.y, c.copy(b).normalize());
    this.add('limb', this.m.compose(a.addScaledVector(b, 0.5), this.q, this.s.set(thick, long, thick)), color);
  }

  private add(part: Part, matrix: THREE.Matrix4, color: THREE.Color) {
    const n = this.counts[part]++;
    this.meshes[part].setMatrixAt(n, matrix);
    this.meshes[part].setColorAt(n, color);
  }
}
