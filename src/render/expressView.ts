import * as THREE from 'three';
import { City, type Spot } from '../sim/city.ts';
import { DT } from '../sim/config.ts';
import { destination, EXPRESS, offerCount, SMASH_TICKS, type ExpressWorld } from '../sim/express.ts';
import { TRAFFIC, type TrafficCar } from '../sim/traffic.ts';
import { angleDiff } from '../sim/car.ts';
import { Character } from './character.ts';
import { furniture, furnitureMaterial } from './furniture.ts';
import { box, merge, tint } from './geo.ts';
import { headlightGlow } from './headlights.ts';

/** Short, medium and long orders, on the road and on the map. */
export const TIER_COLORS = [0xf2622e, 0x2f8cff, 0xa04be0];
export const TARGET_COLOR = 0x19c37d;
const CAR_COLORS = [0xe9ecef, 0x3b4654, 0xc8372d, 0x2f6fb5, 0xd9a321, 0x5d8a57, 0x8f98a3];
const SHOWN = 330;
/** Customers are drawn larger than life, to be seen from down the street. */
const PERSON = 1.4;
const UP = new THREE.Vector3(0, 1, 0);

const both = (x: number, make: (x: number) => THREE.BufferGeometry) => [make(x), make(-x)];
const wheels = (front: number, rear: number) => [front, rear].flatMap((z) => both(0.82, (x) => tint(new THREE.CylinderGeometry(0.34, 0.34, 0.26, 12).rotateZ(Math.PI / 2).translate(x, 0.34, z), 0x15171a)));
const lights = (z: number, y: number, size = 1) => [z, -z].flatMap((at) => both(0.65, (x) => box(0.36 * size, 0.2 * size, 0.06 * size, x, y, at, at > 0 ? 0xfff3c4 : 0xb01818)));
/** Bodies are white where the paint goes, so each car can be coloured on its own. */
const TRAFFIC_MODELS = [
  () => merge([box(1.8, 0.62, 4.1, 0, 0.7, 0, 0xffffff), box(1.56, 0.56, 2.1, 0, 1.26, -0.25, 0x1b232c), box(1.5, 0.1, 1.7, 0, 1.57, -0.3, 0xffffff), box(1.84, 0.2, 4.2, 0, 0.42, 0, 0x2a2e33), ...wheels(1.3, -1.3), ...lights(2.05, 0.8)]),
  () => merge([box(1.9, 1.2, 4.2, 0, 1, 0, 0xffffff), box(1.8, 0.62, 3.9, 0, 1.85, -0.1, 0x1b232c), box(1.84, 0.14, 4, 0, 2.2, -0.1, 0xffffff), ...[-1.1, 0.1].map((z) => box(1.88, 0.62, 0.16, 0, 1.85, z, 0xffffff)), box(1.94, 0.2, 4.25, 0, 0.45, 0, 0x2a2e33), ...wheels(1.35, -1.35), ...lights(2.1, 0.9)]),
];
/** Where the lights of each traffic model are, along and up. */
const TRAFFIC_LIGHTS = [[2.05, 0.8], [2.1, 0.9]];
const PROP_MODELS = [
  // Moving boxes
  () => merge([box(0.9, 0.7, 0.8, 0, 0.35, 0, 0xc79a63), box(0.92, 0.08, 0.16, 0, 0.67, 0, 0xe7d3a8), box(0.7, 0.55, 0.6, 0.05, 0.97, 0, 0xb88a54), box(0.72, 0.07, 0.13, 0.05, 1.22, 0, 0xe7d3a8), box(0.6, 0.5, 0.6, 0.85, 0.25, 0.1, 0xd2a873)]),
  // Traffic cone
  () => merge([box(0.62, 0.06, 0.62, 0, 0.03, 0, 0x23272d), tint(new THREE.ConeGeometry(0.23, 0.85, 14).translate(0, 0.47, 0), 0xf0602a), tint(new THREE.CylinderGeometry(0.115, 0.155, 0.16, 14).translate(0, 0.5, 0), 0xfafafa)]),
];

function beamTexture() {
  const c = document.createElement('canvas'), g = c.getContext('2d')!, fade = g.createLinearGradient(0, 0, 0, 64);
  c.width = 4; c.height = 64;
  fade.addColorStop(0, 'rgba(255,255,255,0)'); fade.addColorStop(1, 'rgba(255,255,255,.8)');
  g.fillStyle = fade;
  g.fillRect(0, 0, 4, 64);
  return new THREE.CanvasTexture(c);
}

/** A stopping zone: ring on the road, beam of light, and the customer. */
class Marker {
  readonly root = new THREE.Group();
  private ring: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private beam: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private goods = new THREE.Group();
  private people: THREE.Object3D[];
  private key = '';

  constructor(private city: City, shapes: { ring: THREE.BufferGeometry; beam: THREE.BufferGeometry; map: THREE.Texture }, people: THREE.Group[]) {
    const flat = { transparent: true, depthWrite: false, side: THREE.DoubleSide };
    this.ring = new THREE.Mesh(shapes.ring, new THREE.MeshBasicMaterial({ ...flat, opacity: 0.85, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -12 }));
    this.beam = new THREE.Mesh(shapes.beam, new THREE.MeshBasicMaterial({ ...flat, map: shapes.map, opacity: 0.6, fog: false }));
    this.people = people.map((p) => p.clone());
    this.people.forEach((p) => p.scale.setScalar(PERSON));
    this.root.add(this.ring, this.beam, this.goods, ...this.people);
  }

  show(spot: Spot, color: number, tall: number, who: number, load: number[], time: number, calm: boolean) {
    this.root.visible = true;
    const { city } = this, key = `${spot.x},${who},${load}`;
    if (key !== this.key) {
      this.key = key;
      this.ring.position.set(spot.x, city.height(spot.x, spot.z) + 0.12, spot.z);
      this.beam.position.copy(this.ring.position);
      this.people.forEach((p, i) => {
        p.visible = i === who;
        p.position.set(spot.door.x, city.height(spot.door.x, spot.door.z) + 0.05 + Character.NECK_HEIGHT * PERSON, spot.door.z);
        p.rotation.y = spot.door.heading;
      });
      this.goods.clear();
      const fx = Math.sin(spot.door.heading), fz = Math.cos(spot.door.heading);
      load.forEach((kind, i) => {
        const m = new THREE.Mesh(furniture[kind], furnitureMaterial), d = (i % 2 ? -1 : 1) * (2 + Math.floor(i / 2) * 1.9);
        const x = spot.door.x + fz * d + fx * 0.3, z = spot.door.z - fx * d + fz * 0.3;
        m.position.set(x, city.height(x, z) + 0.05, z);
        m.rotation.y = spot.door.heading;
        m.castShadow = true;
        this.goods.add(m);
      });
    }
    this.ring.material.color.setHex(color);
    this.beam.material.color.setHex(color);
    this.beam.scale.set(1, tall, 1);
    const beat = calm ? 0 : Math.sin(time * 4);
    this.ring.scale.set(1 + beat * 0.03, 1, 1 + beat * 0.03);
    // Hop and turn to be noticed
    const p = this.people[who];
    if (!calm) {
      p.position.y = city.height(spot.door.x, spot.door.z) + 0.05 + Character.NECK_HEIGHT * PERSON + Math.abs(Math.sin(time * 5 + spot.x)) * 0.28;
      p.rotation.y = spot.door.heading + Math.sin(time * 2.5 + spot.x) * 0.35;
    }
  }
}

/** Everything that moves in the Express mode apart from the van. */
export class ExpressView {
  private traffic: THREE.InstancedMesh[];
  private props: THREE.InstancedMesh[];
  /** Lights that go with each traffic model at night. They share its matrices. */
  private lights: THREE.InstancedMesh[][] = [];
  private offers: Marker[] = [];
  private target?: Marker;
  private arrow = new THREE.Group();
  private aim = 0;
  private aimFresh = true;
  private calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler(0, 0, 0, 'YXZ');
  private one = new THREE.Vector3(1, 1, 1);
  private at = new THREE.Vector3();

  constructor(private scene: THREE.Scene, private city: City, night: boolean) {
    const instances = (geo: THREE.BufferGeometry, n: number, material: THREE.Material) => {
      const mesh = new THREE.InstancedMesh(geo, material, n);
      mesh.castShadow = true;
      mesh.frustumCulled = false;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      scene.add(mesh);
      return mesh;
    };
    this.traffic = TRAFFIC_MODELS.map((make) => instances(make(), TRAFFIC.cars, new THREE.MeshLambertMaterial({ vertexColors: true })));
    if (night) this.lights = TRAFFIC_LIGHTS.map(([z, y], i) => {
      const glow = headlightGlow();
      return [instances(merge(lights(z, y, 1.15)), TRAFFIC.cars, new THREE.MeshBasicMaterial({ vertexColors: true })), instances(glow.geometry, TRAFFIC.cars, glow.material)].map((mesh) => {
        mesh.castShadow = false;
        mesh.instanceMatrix = this.traffic[i].instanceMatrix;
        return mesh;
      });
    });
    this.props = PROP_MODELS.map((make) => instances(make(), city.props.length, new THREE.MeshLambertMaterial({ vertexColors: true })));

    const shape = new THREE.Shape([[0, 1.5], [1.15, 0.2], [0.48, 0.2], [0.48, -1.2], [-0.48, -1.2], [-0.48, 0.2], [-1.15, 0.2]].map(([x, y]) => new THREE.Vector2(x, y)));
    const part = (grow: number, depth: number, color: number, order: number) => {
      const mesh = new THREE.Mesh(
        new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: grow > 0, bevelSize: grow, bevelThickness: grow, bevelSegments: 1 }).rotateX(Math.PI / 2),
        new THREE.MeshBasicMaterial({ color, depthTest: false, transparent: true, fog: false }),
      );
      mesh.renderOrder = order;
      return mesh;
    };
    this.arrow.add(part(0.16, 0.2, 0x0c111d, 20), part(0, 0.05, 0xffffff, 21));
    this.arrow.children[1].position.y = 0.2;
    this.arrow.scale.setScalar(0.62);
    scene.add(this.arrow);
  }

  /** Start a shift. `looks` are the customers, in the order that orders number them. */
  reset(looks: string[], players: number) {
    for (const m of [...this.offers, this.target]) m?.root.removeFromParent();
    const people = looks.map((l) => new Character(l, false).root), r = EXPRESS.zone;
    const shapes = {
      ring: new THREE.RingGeometry(r - 0.7, r, 48).rotateX(-Math.PI / 2), beam: new THREE.CylinderGeometry(r - 0.4, r - 0.4, 1, 32, 1, true).translate(0, 0.5, 0), map: beamTexture(),
    };
    this.offers = Array.from({ length: offerCount(players) }, () => new Marker(this.city, shapes, people));
    this.target = new Marker(this.city, shapes, people);
    this.scene.add(...this.offers.map((m) => m.root), this.target.root);
    this.aimFresh = true;
  }

  /** `me` is the player whose orders are shown. */
  update(me: number, before: TrafficCar[], world: ExpressWorld, alpha: number, time: number, dt: number, van: THREE.Vector3, roof: number, look: number, playing: boolean) {
    const { city } = this, car = world.cars[me], near = (p: { x: number; z: number }) => Math.hypot(p.x - van.x, p.z - van.z) < SHOWN;
    const { order } = world.couriers[me];
    this.offers.forEach((m, i) => {
      const o = world.offers[i], spot = o && city.spots[o.spot];
      m.root.visible = false;
      if (o && !order && near(spot)) m.show(spot, TIER_COLORS[o.tier], 9, o.who, o.load, time, this.calm);
    });
    this.target!.root.visible = false;
    if (order) this.target!.show(city.spots[order.to], TARGET_COLOR, 60, order.who, [], time, this.calm);

    this.placeTraffic(before, world.traffic, alpha);
    this.placeProps(world, alpha);

    this.arrow.visible = playing && !world.over;
    const spot = destination(world, city, me), { points, length } = city.route(car.x, car.z, spot);
    const at = length < 45 ? spot : City.along(points, 32), wanted = Math.atan2(at.x - van.x, at.z - van.z);
    this.aim = this.aimFresh ? wanted : this.aim + angleDiff(wanted, this.aim) * (1 - Math.exp(-9 * dt));
    this.aimFresh = false;
    this.arrow.position.set(van.x, van.y + roof + 2 + (this.calm ? 0 : Math.sin(time * 5) * 0.08), van.z);
    // Lean the dial towards the camera, or a low camera sees only its edge.
    this.arrow.quaternion.setFromEuler(this.e.set(-0.85, look, 0)).multiply(this.q.setFromAxisAngle(UP, this.aim - look));
    ((this.arrow.children[1] as THREE.Mesh).material as THREE.MeshBasicMaterial).color.setHex(order ? TARGET_COLOR : 0xffffff);
  }

  private placeTraffic(before: TrafficCar[], now: TrafficCar[], alpha: number) {
    const counts = this.traffic.map(() => 0), color = new THREE.Color();
    now.forEach((b, i) => {
      const a = before[i] ?? b, x = a.x + (b.x - a.x) * alpha, z = a.z + (b.z - a.z) * alpha, heading = a.heading + angleDiff(b.heading, a.heading) * alpha;
      const fx = Math.sin(heading), fz = Math.cos(heading), h = (d: number) => this.city.height(x + fx * d, z + fz * d);
      this.e.set(-Math.atan2(h(1.4) - h(-1.4), 2.8), heading, 0);
      this.m.compose(this.at.set(x, h(0) + 0.07, z), this.q.setFromEuler(this.e), this.one);
      const mesh = this.traffic[b.model], k = counts[b.model]++;
      mesh.setMatrixAt(k, this.m);
      mesh.setColorAt(k, color.setHex(CAR_COLORS[b.color]));
    });
    this.traffic.forEach((mesh, i) => {
      mesh.count = counts[i];
      this.lights[i]?.forEach((l) => { l.count = counts[i]; });
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    });
  }

  private placeProps(world: ExpressWorld, alpha: number) {
    const counts = this.props.map(() => 0);
    this.city.props.forEach((p, i) => {
      let { x, z, heading } = p, y = this.city.height(x, z) + 0.04, tumble = 0;
      const hit = world.smashed[i], t = hit ? (world.tick - hit.tick + alpha) * DT : Infinity;
      if (t < SMASH_TICKS * DT) {
        if (t > 2.4) return;
        x += hit.vx * t * 0.8;
        z += hit.vz * t * 0.8;
        y += Math.max(0, 7 * t - 9 * t * t);
        tumble = t * 9;
        heading += t * 4;
      }
      this.e.set(tumble, heading, 0);
      this.m.compose(this.at.set(x, y, z), this.q.setFromEuler(this.e), this.one);
      this.props[p.kind].setMatrixAt(counts[p.kind]++, this.m);
    });
    this.props.forEach((mesh, i) => { mesh.count = counts[i]; mesh.instanceMatrix.needsUpdate = true; });
  }
}
