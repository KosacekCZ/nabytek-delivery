import * as THREE from 'three';
import { angleDiff } from '../sim/car.ts';
import type { City } from '../sim/city.ts';
import { DT } from '../sim/config.ts';
import type { ExpressWorld } from '../sim/express.ts';
import { CROWD } from '../sim/items.ts';
import type { Mayhem } from '../sim/mayhem.ts';
import { stack } from './furniture.ts';
import { GoodsView } from './goodsView.ts';
import { onHead } from './driverCar.ts';
import { Figure } from './figure.ts';
import { box, merge, random, tint } from './geo.ts';
import { NameTag } from './nameTag.ts';
import { RIDE } from '../sim/vehicles.ts';
import { headlightGlow } from './headlights.ts';
import { ELBOW_L, ELBOW_R, HAND_L, HAND_R, JOINTS, HIP_L, HIP_R, Ragdoll, stride } from './ragdoll.ts';

/** As large as the passers-by. */
const SIZE = 1.2;
/** Ticks that a punch is seen for. */
const PUNCHING = 18;

function lettering(text: string, color: string, ground: string | null, w = 512, h = 128) {
  const c = document.createElement('canvas'), g = c.getContext('2d')!;
  c.width = w; c.height = h;
  if (ground) { g.fillStyle = ground; g.beginPath(); g.roundRect(0, 0, w, h, h * 0.22); g.fill(); }
  g.fillStyle = color;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  let size = h * 0.72;
  do g.font = `700 ${size}px Inter, Arial, sans-serif`; while (g.measureText(text).width > w * 0.9 && (size -= 4) > 10);
  g.fillText(text, w / 2, h * 0.54);
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  return map;
}

/** An estate car in the silver, blue and yellow of the Czech police. */
function policeBody() {
  const silver = 0xdfe4e9, blue = 0x1747a6, yellow = 0xf5e216, glass = 0x1b232c, dark = 0x24282d, parts = [
    box(1.84, 0.6, 4.3, 0, 0.72, 0, silver), box(1.6, 0.56, 2.6, 0, 1.28, -0.5, glass), box(1.54, 0.1, 2.3, 0, 1.59, -0.55, silver), box(1.88, 0.2, 4.4, 0, 0.42, 0, dark),
    ...[1, -1].flatMap((s) => [
      box(0.03, 0.26, 4.1, s * 0.93, 0.83, 0, blue), box(0.03, 0.1, 4.1, s * 0.93, 0.64, 0, yellow), box(0.05, 0.56, 0.1, s * 0.79, 1.28, -0.5, silver),
      box(0.4, 0.18, 0.06, s * 0.66, 0.84, 2.15, 0xfff6d5), box(0.24, 0.34, 0.06, s * 0.76, 0.9, -2.15, 0xc01818),
    ]),
    box(1.3, 0.03, 0.9, 0, 1.03, 1.5, blue), box(1.2, 0.2, 0.05, 0, 0.62, 2.18, dark), box(1.3, 0.06, 0.34, 0, 1.67, -0.2, dark),
  ];
  for (const z of [1.4, -1.35]) for (const s of [1, -1]) parts.push(
    tint(new THREE.CylinderGeometry(0.36, 0.36, 0.27, 14).rotateZ(Math.PI / 2).translate(s * 0.84, 0.36, z), 0x15171a),
    tint(new THREE.CylinderGeometry(0.2, 0.2, 0.29, 10).rotateZ(Math.PI / 2).translate(s * 0.84, 0.36, z), 0xb9bec4),
  );
  return merge(parts);
}

class PoliceCar {
  readonly root = new THREE.Group();
  private lamps: THREE.MeshBasicMaterial[] = [];
  private halo: THREE.Sprite;

  constructor(shared: { body: THREE.BufferGeometry; paint: THREE.Material; sign: THREE.Material; glow: ReturnType<typeof headlightGlow> | null; halo: THREE.Texture }) {
    const body = new THREE.Mesh(shared.body, shared.paint);
    body.castShadow = true;
    this.root.add(body);
    for (const s of [1, -1]) {
      const sign = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 0.3).rotateY((s * Math.PI) / 2).translate(s * 0.955, 0.84, -0.1), shared.sign), lamp = new THREE.MeshBasicMaterial({ color: 0x2a6cff });
      this.lamps.push(lamp);
      this.root.add(sign, new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.17, 0.3).translate(s * 0.34, 1.78, -0.2), lamp));
    }
    this.halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: shared.halo, color: 0x3a78ff, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.halo.scale.setScalar(3.4);
    this.root.add(this.halo);
    if (shared.glow) this.root.add(new THREE.Mesh(shared.glow.geometry, shared.glow.material));
  }

  /** Two quick blinks on one side, then on the other. Steady for those who asked for less motion. */
  flash(time: number, calm: boolean) {
    const beat = (time * 1.9) % 1, side = beat < 0.5 ? 0 : 1, on = calm || (beat * 2 % 1) < 0.24 || (beat * 2 % 1 > 0.36 && beat * 2 % 1 < 0.6);
    this.lamps.forEach((l, i) => l.color.setHex(calm || on && i === side ? 0x6fb0ff : 0x12306e));
    this.halo.visible = on;
    this.halo.position.set(calm ? 0 : side ? -0.34 : 0.34, 1.85, -0.2);
  }

  dispose() {
    this.root.removeFromParent();
    this.lamps.forEach((l) => l.dispose());
    this.halo.material.dispose();
  }
}

function haloTexture() {
  const c = document.createElement('canvas'), g = c.getContext('2d')!, fade = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  c.width = c.height = 64;
  fade.addColorStop(0, 'rgba(255,255,255,1)'); fade.addColorStop(0.25, 'rgba(255,255,255,.45)'); fade.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = fade;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

/** Players on foot, police cars and the signs over a sale. */
export class MayhemView {
  private figures: Figure[];
  private fallen: (Ragdoll | undefined)[] = [];
  private steps: number[] = [];
  private police: PoliceCar[];
  private goods: GoodsView;
  /** What each player carries, and which order that is. */
  private arms: { root: THREE.Group; load: string }[];
  private signs: THREE.Sprite[] = [];
  private tags: NameTag[];
  private joints = new Float64Array(JOINTS * 3);
  private shared;
  private calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  /** Where each player on foot is drawn. */
  readonly places: THREE.Vector3[];

  constructor(private scene: THREE.Scene, private city: City, world: ExpressWorld & { mayhem: Mayhem }, night: boolean) {
    this.shared = {
      body: policeBody(), paint: new THREE.MeshLambertMaterial({ vertexColors: true }), glow: night ? headlightGlow() : null, halo: haloTexture(),
      sign: new THREE.MeshBasicMaterial({ map: lettering('POLICIE', '#ffffff', null, 512, 100), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }),
      sale: lettering('VÝPRODEJ −50 %', '#ffffff', '#e0322a', 640, 128),
    };
    this.figures = world.drivers.map((d) => new Figure(d.look, onHead(d)));
    this.goods = new GoodsView(scene, city);
    this.arms = world.drivers.map(() => ({ root: new THREE.Group(), load: '' }));
    this.tags = world.drivers.map((d) => new NameTag(d.name, d.color));
    this.places = world.drivers.map(() => new THREE.Vector3());
    this.steps = world.drivers.map(() => 0);
    this.police = world.mayhem.police.map(() => new PoliceCar(this.shared));
    scene.add(...this.figures.map((f) => f.root), ...this.arms.map((a) => a.root), ...this.tags.map((t) => t.sprite), ...this.police.map((p) => p.root));
  }

  update(before: Mayhem | null | undefined, world: ExpressWorld & { mayhem: Mayhem }, alpha: number, time: number, dt: number, seats: ({ root: THREE.Object3D } | undefined)[]) {
    const { mayhem } = world, { city } = this, mix = (a: number, b: number) => a + (b - a) * alpha;
    mayhem.players.forEach((p, i) => {
      const figure = this.figures[i], out = !!p.out;
      figure.root.visible = out;
      this.carry(i, p.hands?.load ?? []);
      if (!out) { this.fallen[i] = undefined; return this.ride(i, p, mayhem, seats, time); }
      const was = before?.players[i], a = was?.out ? was : p, x = mix(a.x, p.x), z = mix(a.z, p.z), h = a.heading + angleDiff(p.heading, a.heading) * alpha, y = p.wet ? p.y : city.ground(x, z) + 0.05, { joints } = this;
      this.places[i].set(x, y, z);
      if (!p.down) {
        this.fallen[i] = undefined;
        const ahead = p.vx * Math.sin(h) + p.vz * Math.cos(h), speed = Math.abs(ahead), run = Math.min(1, Math.max(0, speed - 5) / 3), swing = Math.min(1, speed / 3) * (0.5 + run * 0.35);
        this.steps[i] += (ahead * dt) / (0.62 + run * 0.35);
        stride(this.steps[i] * Math.PI, swing, run, joints);
        if (world.tick - p.punch < PUNCHING) this.swing(joints, (world.tick + alpha - p.punch) / PUNCHING);
        if (p.hands) this.lift(i, joints, x, y, z, h, mix(a.lean, p.lean));
        this.place(joints, x, y, z, h);
        figure.pose(joints, SIZE);
      } else {
        let body = this.fallen[i];
        if (!body) {
          stride(this.steps[i] * Math.PI, 0.4, 0, joints);
          this.place(joints, x, y, z, h);
          body = this.fallen[i] = new Ragdoll(joints, SIZE, p.vx, p.vz, random(world.tick + i));
        }
        body.move(dt, { ground: (gx, gz) => (p.wet ? -1e3 : city.ground(gx, gz) + 0.05), wall: () => null, vans: [] });
        // The simulation says where they are, the ragdoll only in which pose.
        const j = body.at, dx = x - (j[HIP_L * 3] + j[HIP_R * 3]) / 2, dz = z - (j[HIP_L * 3 + 2] + j[HIP_R * 3 + 2]) / 2, dy = p.wet ? y + 0.1 - (j[HIP_L * 3 + 1] + j[HIP_R * 3 + 1]) / 2 : 0;
        for (let k = 0; k < j.length; k += 3) { joints[k] = j[k] + dx; joints[k + 1] = j[k + 1] + dy; joints[k + 2] = j[k + 2] + dz; }
        figure.pose(joints, SIZE);
      }
    });

    mayhem.police.forEach(({ target, car }, i) => {
      const unit = this.police[i], was = before?.police[i];
      unit.root.visible = target >= 0;
      if (target < 0) return;
      const a = was && was.target >= 0 && Math.hypot(was.car.x - car.x, was.car.z - car.z) < 6 ? was.car : car, x = mix(a.x, car.x), z = mix(a.z, car.z), h = a.heading + angleDiff(car.heading, a.heading) * alpha;
      const fx = Math.sin(h), fz = Math.cos(h), at = (u: number, v: number) => city.ground(x + fx * u + fz * v, z + fz * u - fx * v);
      unit.root.position.set(x, Math.max(mix(a.y, car.y), city.height(x, z)) + 0.06, z);
      unit.root.rotation.set(car.air ? 0 : -Math.atan2(at(1.3, 0) - at(-1.3, 0), 2.6), h, car.air ? 0 : Math.atan2(at(0, 0.9) - at(0, -0.9), 1.8), 'YXZ');
      unit.flash(time + i * 0.37, this.calm);
    });

    this.goods.update(world, time, this.calm);

    const sales = world.items.things.filter((t) => t.kind === CROWD);
    while (this.signs.length < sales.length) {
      const sign = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.shared.sale, depthWrite: false, fog: false }));
      sign.scale.set(7, 1.4, 1);
      this.signs.push(sign);
      this.scene.add(sign);
    }
    this.signs.forEach((sign, i) => {
      const t = sales[i];
      sign.visible = !!t;
      if (t) sign.position.set(t.x, city.height(t.x, t.z) + 5 + (this.calm ? 0 : Math.sin(time * 2) * 0.15), t.z);
      if (t) sign.scale.set(7, 1.4, 1).multiplyScalar(Math.min(1, (world.tick - t.born) * DT * 3, (t.until - world.tick) * DT * 3) || 0.01);
    });
  }

  /** Someone on an e-scooter, or behind whoever rides it. */
  private ride(i: number, p: Mayhem['players'][number], mayhem: Mayhem, seats: ({ root: THREE.Object3D } | undefined)[], time: number) {
    const driver = p.with >= 0 ? p.with : i, seat = seats[driver], { joints } = this;
    if (mayhem.players[driver].ride !== RIDE.scooter || !seat || p.arrested) return;
    const back = driver === i ? 0.02 : -0.42, { root } = seat;
    stride(0.5, 0.12, 0, joints);
    for (const [elbow, hand, s] of [[ELBOW_L, HAND_L, 1], [ELBOW_R, HAND_R, -1]] as const) {
      joints.set([s * 0.36, 0.9, 0.16], elbow * 3);
      joints.set([s * 0.24, 0.94, driver === i ? 0.4 : 0.34], hand * 3);
    }
    const bob = this.calm ? 0 : Math.sin(time * 9 + i) * 0.01, at = this.at.set(0, 0.3 + bob, back);
    root.updateMatrixWorld();
    root.localToWorld(at);
    this.place(joints, at.x, at.y, at.z, root.rotation.y);
    this.figures[i].root.visible = true;
    this.figures[i].pose(joints, SIZE);
  }

  /** One fist forward and back again. `k` goes from 0 to 1. */
  private swing(j: Float64Array, k: number) {
    const out = Math.sin(Math.min(1, k) * Math.PI) ** 0.7;
    j.set([-0.3 + out * 0.08, 1.02, 0.08 + out * 0.2], ELBOW_R * 3);
    j.set([-0.26 + out * 0.2, 1.02 + out * 0.08, 0.2 + out * 0.42], HAND_R * 3);
    j.set([0.3, 0.92, 0.12], ELBOW_L * 3);
    j.set([0.2, 1.06, 0.3], HAND_L * 3);
  }

  /** Names over everybody but player `seen`, whose place on the screen needs none. Those who sit together share a place, one above the other. */
  label(world: ExpressWorld & { mayhem: Mayhem }, seats: ({ root: THREE.Object3D; height: number } | undefined)[], seen: number, camera: THREE.PerspectiveCamera, on: boolean) {
    world.mayhem.players.forEach((p, i) => {
      const { sprite } = this.tags[i], seat = seats[p.with >= 0 ? p.with : i], shown = on && i !== seen && !p.arrested && (!!p.out || !!seat);
      sprite.visible = shown;
      if (!shown) return;
      if (p.out) sprite.position.copy(this.places[i]).y += 2.6;
      else sprite.position.copy(seat!.root.position).y += seat!.height + (p.with >= 0 ? 2.2 : 1.1);
      this.tags[i].fit(camera);
    });
  }

  private at = new THREE.Vector3();

  private carry(i: number, load: number[]) {
    const arms = this.arms[i], key = load.join();
    arms.root.visible = load.length > 0;
    if (key === arms.load) return;
    arms.load = key;
    arms.root.clear();
    if (load.length) arms.root.add(...stack(load, 0.5));
  }

  /** Hands under the pile, which leans to one side as it is about to fall. */
  private lift(i: number, j: Float64Array, x: number, y: number, z: number, h: number, lean: number) {
    for (const [k, s] of [[0, 1], [1, -1]]) {
      j.set([s * 0.33, 0.86, 0.16], (ELBOW_L + k) * 3);
      j.set([s * 0.26, 0.84 - lean * s * 0.1, 0.4], (HAND_L + k) * 3);
    }
    const { root } = this.arms[i];
    root.position.set(x + Math.sin(h) * 0.72, y + 0.84 * SIZE, z + Math.cos(h) * 0.72);
    root.rotation.set(0, h, -lean * 0.75, 'YXZ');
  }

  private place(j: Float64Array, x: number, y: number, z: number, h: number) {
    const sin = Math.sin(h), cos = Math.cos(h);
    for (let k = 0; k < j.length; k += 3) {
      const u = j[k] * SIZE, w = j[k + 2] * SIZE;
      j[k] = x + u * cos + w * sin;
      j[k + 1] = y + j[k + 1] * SIZE;
      j[k + 2] = z - u * sin + w * cos;
    }
  }

  dispose() {
    this.figures.forEach((f) => f.dispose());
    this.police.forEach((p) => p.dispose());
    this.goods.dispose();
    this.tags.forEach((t) => { t.sprite.removeFromParent(); t.dispose(); });
    this.arms.forEach((a) => a.root.removeFromParent());
    this.signs.forEach((s) => { s.removeFromParent(); s.material.dispose(); });
    const { body, paint, sign, halo, sale, glow } = this.shared;
    for (const o of [body, paint, sign.map!, sign, halo, sale, glow?.geometry]) o?.dispose();
  }
}
