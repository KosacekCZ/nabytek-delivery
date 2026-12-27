import * as THREE from 'three';
import { RARITIES, type Cosmetic, type Kind } from '../game/cosmetics.ts';
import { accessoryModel } from './accessories.ts';
import { carFor } from './driverCar.ts';
import type { CarModel } from './carModel.ts';
import { random } from './geo.ts';
import { paintLogo } from './logo.ts';
import { wheelGeometry } from './rims.ts';
import { Trail } from './trail.ts';

const W = 2, H = 1.5, D = 1.6, THICK = 0.045;
const CARDBOARD = '#c8995f', INK = '#1a1f2e', TAPE = 'rgba(232,205,150,.82)';
const wheelMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.1 });

/** One wheel of a rim style, face to the viewer. `size` is its radius and `y` the height of its hub. */
export function wheelModel(style: string, size: number, y: number) {
  const g = new THREE.Group(), wheel = new THREE.Mesh(wheelGeometry({ x: 0, z: 0, r: 1, w: 0.72 }, style), wheelMaterial);
  wheel.scale.setScalar(size);
  wheel.position.y = y;
  wheel.rotation.y = -0.85;
  wheel.castShadow = true;
  g.add(wheel);
  return g;
}

const boards = new Map<string, THREE.MeshStandardMaterial>();
/** Printed cardboard. Shared by all crates, so never dispose it. `tape` runs down from the top, or along the lower edge of a flap. */
function board(kind: 'side' | 'end' | 'flap' | 'plain', w: number, h: number) {
  const known = boards.get(kind);
  if (known) return known;
  const c = document.createElement('canvas'), g = c.getContext('2d')!, r = random(kind.length), k = 512;
  c.width = w * k; c.height = h * k;
  g.fillStyle = CARDBOARD;
  g.fillRect(0, 0, c.width, c.height);
  // Paper fibres, and the faint ribs of the corrugation.
  for (let i = 0; i < 2600; i++) {
    g.fillStyle = r() < 0.5 ? 'rgba(92,58,24,.1)' : 'rgba(255,232,190,.12)';
    g.fillRect(r() * c.width, r() * c.height, 4 + r() * 22, 1.5);
  }
  g.fillStyle = 'rgba(92,58,24,.05)';
  for (let x = 0; x < c.width; x += 14) g.fillRect(x, 0, 5, c.height);
  const shade = g.createLinearGradient(0, 0, 0, c.height);
  shade.addColorStop(0, 'rgba(80,48,18,.16)'); shade.addColorStop(0.08, 'rgba(80,48,18,0)'); shade.addColorStop(0.92, 'rgba(80,48,18,0)'); shade.addColorStop(1, 'rgba(80,48,18,.2)');
  g.fillStyle = shade;
  g.fillRect(0, 0, c.width, c.height);
  if (kind === 'side' || kind === 'end') {
    // The logo runs diagonally across the whole panel.
    const long = Math.hypot(c.width, c.height) * 0.8;
    g.save();
    g.translate(c.width / 2, c.height / 2);
    g.rotate(-Math.atan2(c.height, c.width) * 0.85);
    g.translate(-long / 2, (-long * 188) / 812 / 2);
    g.globalAlpha = 0.9;
    paintLogo(g, long, INK, CARDBOARD);
    g.restore();
  }
  g.fillStyle = TAPE;
  if (kind === 'end') g.fillRect(c.width / 2 - 48, 0, 96, c.height * 0.24);
  if (kind === 'flap') g.fillRect(0, c.height - 48, c.width, 48);
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  const material = new THREE.MeshStandardMaterial({ map, roughness: 0.92 });
  boards.set(kind, material);
  return material;
}

/** A closed cardboard box standing on the origin. `fold` opens its lid, from 0 (shut) to 1. */
export function crateModel(scale = 1) {
  const root = new THREE.Group(), flaps: { hinge: THREE.Group; late: number }[] = [], plain = board('plain', 0.5, 0.5);
  const panel = (w: number, h: number, face: THREE.Material) => {
    // Only the outside is printed.
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, THICK), [plain, plain, plain, plain, face, plain]);
    m.castShadow = m.receiveShadow = true;
    return m;
  };
  for (const [w, away, turn, kind] of [[W, D / 2, 0, 'side'], [W, D / 2, Math.PI, 'side'], [D, W / 2, Math.PI / 2, 'end'], [D, W / 2, -Math.PI / 2, 'end']] as const) {
    const side = new THREE.Group(), wall = panel(w, H, board(kind, w, H)), hinge = new THREE.Group(), long = kind === 'side', length = long ? D / 2 : D / 2 - 0.05;
    side.rotation.y = turn;
    wall.position.set(0, H / 2, away - THICK / 2);
    // Drawn upright with its hinge at the bottom, then folded inwards.
    const flap = panel(w - 0.01, length, long ? board('flap', W, D / 2) : plain);
    flap.position.set(0, length / 2, -THICK / 2);
    if (long) flap.scale.y = -1; // The taped edge is the one in the middle of the lid.
    hinge.position.set(0, H + (long ? THICK : 0), away);
    hinge.add(flap);
    side.add(wall, hinge);
    root.add(side);
    flaps.push({ hinge, late: long ? 0 : 0.25 });
  }
  const floor = panel(W, D, plain);
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = THICK / 2;
  root.add(floor);
  root.scale.setScalar(scale);
  const fold = (open: number) => {
    for (const { hinge, late } of flaps) {
      const t = Math.min(1, Math.max(0, (open - late) / (1 - late)));
      hinge.rotation.x = -Math.PI / 2 + t * 3.75;
    }
  };
  fold(0);
  return { root, fold };
}

const DROP = 0.5, SHAKES = [0.75, 1.15, 1.5], OPEN = 1.95, RISE = 2.1, SHOWN = 3.1;
const SCRAPS = 110;
const ease = (t: number) => 1 - (1 - Math.min(1, Math.max(0, t))) ** 3;
/** Shoots a little past the end and settles. */
const spring = (t: number) => { const u = Math.min(1, Math.max(0, t)) - 1; return 1 + 2.3 * u ** 3 + 1.3 * u ** 2; };

export type Cue = 'land' | 'shake' | 'open' | 'shown';

/** A crate drops in, shakes, bursts open and shows what was in it. */
export class Unboxing {
  onCue: (cue: Cue) => void = () => {};
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(36, 1, 0.1, 60);
  private crate = crateModel();
  private item = new THREE.Group();
  private light: THREE.PointLight;
  private glow: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private beam: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private rays: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private scraps: THREE.InstancedMesh;
  private flying = Array.from({ length: SCRAPS }, () => {
    const a = Math.random() * Math.PI * 2, out = 0.6 + Math.random() * 2.6;
    return { v: new THREE.Vector3(Math.cos(a) * out, 4 + Math.random() * 4.5, Math.sin(a) * out), spin: new THREE.Vector3(Math.random() * 9, Math.random() * 9, Math.random() * 9), size: 0.5 + Math.random() };
  });
  private car?: CarModel;
  private trail?: Trail;
  private time = 0;

  /** `calm` leaves out the shaking, for people who asked their system for less motion. */
  constructor(private subject: Cosmetic, private calm: boolean) {
    const { scene } = this, color = RARITIES[subject.rarity].color;
    scene.background = new THREE.Color(0x141b2b);
    scene.fog = new THREE.Fog(0x141b2b, 8, 19);
    const key = new THREE.DirectionalLight(0xfff1dc, 2.6);
    key.position.set(3, 7, 5);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.normalBias = 0.03;
    Object.assign(key.shadow.camera, { left: -4, right: 4, top: 5, bottom: -4, near: 1, far: 18 });
    scene.add(new THREE.HemisphereLight(0xdfe8ff, 0x6a5a4a, 1.7), key);
    const floor = new THREE.Mesh(new THREE.CircleGeometry(30, 48).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x1c263b, roughness: 0.95 }));
    floor.receiveShadow = true;
    floor.renderOrder = -2;
    this.light = new THREE.PointLight(color, 0, 9, 1.4);
    this.light.position.y = H;
    this.glow = new THREE.Mesh(new THREE.PlaneGeometry(W - 0.12, D - 0.12).rotateX(-Math.PI / 2).translate(0, H - 0.16, 0), new THREE.MeshBasicMaterial({ color, transparent: true }));
    const add = { color, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, side: THREE.DoubleSide };
    this.beam = new THREE.Mesh(new THREE.CylinderGeometry(2.1, 0.75, 5, 40, 1, true).translate(0, H + 2.4, 0), new THREE.MeshBasicMaterial({ ...add, alphaMap: fadeUp() }));
    this.rays = new THREE.Mesh(new THREE.PlaneGeometry(13, 13), new THREE.MeshBasicMaterial({ ...add, alphaMap: sunburst() }));
    this.rays.position.set(0, 2.5, -3.5);
    // Behind everything, floor included: drawn right after the floor, among the solid things.
    this.rays.material.transparent = this.rays.material.depthTest = false;
    this.rays.renderOrder = -1;
    this.scraps = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.11, 0.075), new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.8 }), SCRAPS);
    this.scraps.visible = this.scraps.frustumCulled = false;
    const tones = [new THREE.Color(color), new THREE.Color(CARDBOARD), new THREE.Color(0xffffff)];
    for (let i = 0; i < SCRAPS; i++) this.scraps.setColorAt(i, tones[i % 3]);
    this.build();
    this.item.visible = false;
    scene.add(floor, this.light, this.glow, this.beam, this.rays, this.scraps, this.crate.root, this.item);
    if (calm) this.time = OPEN - 0.25;
  }

  /** The thing itself, about two metres across with its middle at the group's origin. */
  private build() {
    const { subject, item } = this, { kind } = subject;
    if (kind === 'rim') return void item.add(wheelModel(subject.model, 0.72, 0));
    if (kind === 'hat' || kind === 'glasses') return void item.add(accessoryModel(kind, subject.model, 0.95));
    this.car = carFor({ kind: 'human', name: '', look: 'fringe', color: 0xf1f3f4, model: 0, skill: 0, gear: { [kind]: subject.id } });
    this.car.tag.sprite.visible = this.car.driver.root.visible = false;
    if (kind === 'trail') {
      this.trail = new Trail(subject.value);
      item.add(this.trail.mesh, this.car.root);
      item.scale.setScalar(0.34);
      return;
    }
    this.car.root.scale.setScalar(0.52);
    this.car.root.position.y = -0.5;
    item.add(this.car.root);
  }

  /** Go straight to the moment the lid opens, or if that has passed, to the end. */
  skip() {
    this.time = Math.max(this.time, this.time < OPEN ? OPEN - 0.01 : SHOWN - 0.01);
  }

  update(dt: number) {
    const before = this.time, t = this.time += dt, passed = (at: number) => before < at && t >= at;
    if (passed(DROP * 0.72)) this.onCue('land');
    for (const s of SHAKES) if (passed(s)) this.onCue('shake');
    if (passed(OPEN)) this.onCue('open');
    if (passed(SHOWN)) this.onCue('shown');

    // The box: falls, bounces, shakes harder each time, and drops out of the way once it is empty.
    const { root, fold } = this.crate, fall = t / DROP, shake = this.calm ? undefined : SHAKES.findIndex((s) => t >= s && t < s + 0.3);
    root.position.y = fall < 0.72 ? 6 * (1 - (fall / 0.72) ** 2) : fall < 1 ? 0.7 * (1 - ((fall - 0.86) / 0.14) ** 2) * 0.3 : 0;
    root.rotation.set(0, -0.42, 0);
    let gap = 0;
    if (shake !== undefined && shake >= 0) {
      const u = (t - SHAKES[shake]) / 0.3, power = (shake + 1) / 3 * Math.sin(u * Math.PI);
      root.rotation.z = Math.sin(u * 22) * 0.075 * power;
      root.rotation.y += Math.sin(u * 17) * 0.09 * power;
      root.position.y += 0.22 * power;
      gap = 0.075 * power;
    }
    const open = ease((t - OPEN) / 0.55), rise = (t - RISE) / (SHOWN - RISE), away = ease((t - RISE) / 1.1);
    fold(Math.max(gap, open));
    root.position.y -= away * 1.15;



    const flash = t > OPEN ? Math.exp(-(t - OPEN) * 2.2) : 0;
    this.glow.visible = gap > 0 || t > OPEN;
    this.glow.material.opacity = t > OPEN ? flash : 1;
    this.glow.position.y = root.position.y;
    this.glow.rotation.copy(root.rotation);
    this.light.intensity = gap * 220 + flash * 90 + (t > OPEN ? 14 : 0);
    this.beam.position.y = root.position.y;
    this.beam.material.opacity = t > OPEN ? flash * 0.75 + 0.07 : 0;
    this.rays.material.opacity = ease(rise) * 0.4;
    this.rays.rotation.z = this.calm ? 0 : t * 0.12;

    this.scraps.visible = t > OPEN;
    if (t > OPEN) {
      const s = t - OPEN;
      this.flying.forEach(({ v, spin, size }, i) => {
        // Paper: quick up, slow down.
        const drag = (1 - Math.exp(-1.6 * s)) / 1.6;
        body.position.set(v.x * drag, H + v.y * drag - 1.5 * s * s * 0.55, v.z * drag);
        body.scale.setScalar(body.position.y > 0.02 ? size : 0);
        body.rotation.set(spin.x * s, spin.y * s, spin.z * s);
        body.updateMatrix();
        this.scraps.setMatrixAt(i, body.matrix);
      });
      this.scraps.instanceMatrix.needsUpdate = true;
    }

    this.item.visible = t > RISE;
    if (this.item.visible) this.present(dt, t, spring(rise), ease(rise));

    const up = ease((t - RISE) / 1.2);
    this.camera.position.set(0, 2.6 + up * 0.75, 7.4 - up * 0.7);
    this.camera.lookAt(0, 0.85 + up * 1.2, 0);
  }

  private present(dt: number, t: number, grown: number, risen: number) {
    const { item, car, trail } = this, { kind } = this.subject, turn = (1 - risen) * 7 + (this.calm ? 0 : (t - RISE) * 0.55);
    item.position.y = 1.1 + risen * 1.5;
    if (trail && car) {
      // Round and round, drawing its own trail.
      const a = (t - RISE) * 2.1, r = 3.5;
      item.scale.setScalar(0.34 * Math.max(0.01, grown));
      item.rotation.set(0.32, 0, 0);
      car.root.position.set(Math.sin(a) * r, 0, Math.cos(a) * r);
      car.root.rotation.y = a + Math.PI / 2;
      trail.update(at.set(Math.sin(a - 0.4) * r, 0, Math.cos(a - 0.4) * r), side.set(Math.sin(a - 0.4), 0, Math.cos(a - 0.4)), 10, dt);
      car.animate(dt, 9, -0.5, 0, 0, false, false, false);
      return;
    }
    item.scale.setScalar(Math.max(0.01, grown));
    // Flames are at the back, so show that side first.
    item.rotation.y = turn + (({ flame: 2.4, rim: 0.45, hat: -0.35, glasses: -0.35 } as Partial<Record<Kind, number>>)[kind] ?? -0.75);
    car?.animate(dt, kind === 'flame' ? 12 : 0, 0, 0, 0, false, false, kind === 'flame');
  }

  render(renderer: THREE.WebGLRenderer, aspect: number) {
    // Tall screens need a wider lens to fit the box in.
    this.camera.aspect = aspect;
    this.camera.fov = aspect < 1 ? Math.min(75, 36 / aspect) : 36;
    this.camera.updateProjectionMatrix();
    renderer.render(this.scene, this.camera);
  }

  dispose() {
    this.trail?.dispose();
    this.car?.dispose();
    this.scene.traverse((o) => {
      if (o instanceof THREE.InstancedMesh) o.dispose();
      if (o instanceof THREE.DirectionalLight) o.shadow.dispose();
      if (o instanceof THREE.Mesh) o.geometry.dispose();
    });
    for (const m of [this.glow, this.beam, this.rays]) { m.material.alphaMap?.dispose(); m.material.dispose(); }
  }
}
const body = new THREE.Object3D(), at = new THREE.Vector3(), side = new THREE.Vector3();

function mask(size: number, paint: (g: CanvasRenderingContext2D) => void) {
  const c = document.createElement('canvas'), g = c.getContext('2d')!;
  c.width = c.height = size;
  g.fillStyle = '#000';
  g.fillRect(0, 0, size, size);
  paint(g);
  return new THREE.CanvasTexture(c);
}
/** Bright at the bottom, gone at the top. */
const fadeUp = () => mask(128, (g) => {
  const down = g.createLinearGradient(0, 0, 0, 128);
  down.addColorStop(0, '#000'); down.addColorStop(1, '#fff');
  g.fillStyle = down;
  g.fillRect(0, 0, 128, 128);
});
const sunburst = () => mask(512, (g) => {
  const fade = g.createRadialGradient(256, 256, 20, 256, 256, 250);
  fade.addColorStop(0, '#fff'); fade.addColorStop(0.35, '#777'); fade.addColorStop(1, '#000');
  g.fillStyle = fade;
  for (let i = 0; i < 14; i++) {
    const a = (i * Math.PI * 2) / 14;
    g.beginPath();
    g.moveTo(256, 256);
    g.arc(256, 256, 256, a, a + 0.2);
    g.fill();
  }
});
