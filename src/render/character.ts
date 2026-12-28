import * as THREE from 'three';
import { accessoryGeometry, accessoryMaterial, underHat } from './accessories.ts';
import { box, merge, tint } from './geo.ts';

type V3 = [number, number, number];
interface Look {
  skin: number;
  hair: number;
  brow: number;
  smile: 'open' | 'closed';
  /** Hair and facial hair, in units of the head radius with +z the face. */
  head(hair: number, skin: number): THREE.BufferGeometry[];
  top: number;
  sleeves: 'short' | 'long';
  legs: number;
  shorts?: boolean;
  shoes: number;
  /** Heavier build: belly, wider torso and legs, fuller cheeks and a double chin. */
  chubby?: boolean;
  /** Clothing details, on a torso about 0.6 wide with the neck at the origin. */
  outfit(): THREE.BufferGeometry[];
}

const ball = (at: V3, size: V3, color: number, turn: V3 = [0, 0, 0], detail = 12) =>
  tint(new THREE.SphereGeometry(1, detail, Math.ceil(detail * 0.7)).scale(...size)
    .applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...turn))).translate(...at), color);
const limb = (from: V3, to: V3, r: number, color: number) => {
  const a = new THREE.Vector3(...from), b = new THREE.Vector3(...to), d = b.clone().sub(a);
  const turn = new THREE.Matrix4().makeRotationFromQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize()));
  return tint(new THREE.CapsuleGeometry(r, d.length(), 4, 10).applyMatrix4(turn).translate(...a.add(b).multiplyScalar(0.5).toArray()), color);
};
/** Hair covering the crown and back. `reach` is how far down it comes, `tilt` lifts the hairline. */
const cap = (color: number, size: V3, reach: number, tilt: number) =>
  tint(new THREE.SphereGeometry(1, 22, 14, 0, Math.PI * 2, 0, reach).scale(...size).rotateX(-tilt), color);
/** Shadow of a beard over the jaw. */
const stubble = (color: number) =>
  tint(new THREE.SphereGeometry(1, 20, 8, 0, Math.PI, Math.PI * 0.63, Math.PI * 0.37).scale(0.895, 1.035, 0.935), color);
/** Full beard whose edge runs from the ears down along the cheeks and under the mouth. */
const fullBeard = (color: number) => {
  const g = new THREE.SphereGeometry(1, 28, 10, 0, Math.PI), at = g.attributes.position, uv = g.attributes.uv;
  for (let i = 0; i < at.count; i++) {
    const phi = uv.getX(i) * Math.PI, edge = Math.PI * (0.68 - 0.17 * Math.abs(Math.cos(phi)) ** 2.5), theta = edge + (1 - uv.getY(i)) * (Math.PI - edge);
    at.setXYZ(i, -Math.cos(phi) * Math.sin(theta) * 0.93, Math.cos(theta) * 1.09, Math.sin(phi) * Math.sin(theta) * 0.98);
  }
  g.computeVertexNormals();
  return tint(g, color);
};
/** Small light print on the chest. */
const print = (w: number, h: number, x: number, y: number, color: number, z = 0.2) => box(w, h, 0.02, x, y, z, color);

const LOOKS: Record<string, Look> = {
  // Dark straight hair with a long fringe, white printed tee, black shorts
  fringe: {
    skin: 0xf2c4a5, hair: 0x2a201d, brow: 0x2a201d, smile: 'closed',
    head: (h) => [
      cap(h, [0.97, 1.1, 1.02], 1.75, 0.56),
      ...[-0.62, -0.34, -0.04, 0.26, 0.54].map((x, i) => ball([x, 0.58 - Math.abs(x) * 0.12, 0.74 - x * x * 0.45], [0.23, 0.36, 0.17], h, [-0.5, x * 0.7, 0.28 - i * 0.03])),
      ...[1, -1].map((s) => ball([s * 0.86, 0.22, 0.2], [0.15, 0.42, 0.34], h)),
    ],
    top: 0xf5f4ef, sleeves: 'short', legs: 0x20242b, shorts: true, shoes: 0xf5f4ef,
    outfit: () => [print(0.22, 0.02, 0, -0.17, 0x9ba1a8), print(0.3, 0.05, 0, -0.23, 0x7f868e), print(0.24, 0.02, 0, -0.29, 0x9ba1a8)],
  },
  // Light brown hair swept to one side, wide smile, black sweatshirt with a small red mark
  swept: {
    skin: 0xf4c5a2, hair: 0x7a5233, brow: 0x5f4028, smile: 'open',
    head: (h) => [
      cap(h, [0.95, 1.08, 1.0], 1.68, 0.72),
      ball([0.05, 0.86, 0.3], [0.72, 0.3, 0.6], h, [0.1, 0, 0.12]),
      ...[-0.42, -0.1, 0.22, 0.5].map((x, i) => ball([x, 0.82 - i * 0.07, 0.68 - Math.abs(x) * 0.25], [0.34, 0.17, 0.22], h, [-0.2, x * 0.6, -0.42 - i * 0.12])),
    ],
    top: 0x23262b, sleeves: 'long', legs: 0x1b1d21, shoes: 0xf5f4ef,
    outfit: () => [print(0.07, 0.03, 0.12, -0.16, 0xf0502c), print(0.05, 0.02, 0.12, -0.2, 0xf5f4ef), box(0.36, 0.05, 0.36, 0, -0.55, 0, 0x33373d)],
  },
  // Tousled dark brown hair, wide smile, black fleece with a zip and a white mark
  tousled: {
    skin: 0xf1bf9d, hair: 0x3d291e, brow: 0x35241b, smile: 'open',
    head: (h) => [
      cap(h, [1.0, 1.1, 1.04], 1.78, 0.74),
      ...Array.from({ length: 13 }, (_, i) => {
        const a = i * 2.4, r = 0.2 + (i / 13) * 0.62;
        return ball([Math.cos(a) * r, 1.02 - r * r * 0.5, Math.sin(a) * r * 0.9], [0.3, 0.17, 0.2], h, [0.3 * Math.sin(a * 3), a, 0.45 * Math.cos(a * 2)]);
      }),
      ...[[-0.6, 0.55, -0.5], [-0.3, 0.68, -0.35], [0.12, 0.66, 0.5], [0.42, 0.6, 0.6], [0.68, 0.45, 0.35]].map(([x, y, t]) =>
        ball([x, y, 0.76 - x * x * 0.5], [0.19, 0.31, 0.16], h, [-0.4, x * 0.8, t])),
      ...[1, -1].map((s) => ball([s * 0.9, 0.12, 0.12], [0.16, 0.42, 0.32], h, [0, 0, s * 0.12])),
    ],
    top: 0x1f2226, sleeves: 'long', legs: 0x2a2e35, shoes: 0x3a3f47,
    outfit: () => [
      print(0.09, 0.02, 0.13, -0.15, 0xf5f4ef), print(0.09, 0.02, 0.13, -0.18, 0xf5f4ef), print(0.015, 0.42, 0, -0.27, 0x5b626b),
      tint(new THREE.CylinderGeometry(0.15, 0.17, 0.1, 14, 1).translate(0, 0.0, 0), 0x2c3036),
    ],
  },
  // Dark hair parted in the middle, moustache, black tee with white lettering
  moustache: {
    skin: 0xefbd9b, hair: 0x2f211b, brow: 0x2f211b, smile: 'open',
    head: (h, skin) => [
      cap(h, [0.99, 1.08, 1.03], 1.76, 0.8),
      ...[1, -1].flatMap((s) => [
        ball([s * 0.26, 0.78, 0.6], [0.32, 0.18, 0.24], h, [-0.3, s * 0.3, -s * 0.5]),
        ball([s * 0.58, 0.54, 0.56], [0.2, 0.36, 0.2], h, [-0.2, s * 0.6, s * 0.28]),
        ball([s * 0.89, 0.12, 0.2], [0.14, 0.46, 0.34], h),
        ball([s * 0.17, -0.28, 0.9], [0.22, 0.085, 0.1], h, [0, s * 0.3, -s * 0.22]),
      ]),
      stubble(new THREE.Color(skin).lerp(new THREE.Color(h), 0.16).getHex()),
    ],
    top: 0x202328, sleeves: 'short', legs: 0x34507a, shoes: 0xf5f4ef, chubby: true,
    outfit: () => [print(0.24, 0.025, 0, -0.18, 0xf5f4ef, 0.235), print(0.18, 0.025, 0.02, -0.225, 0xf5f4ef, 0.243), print(0.26, 0.025, 0, -0.27, 0xf5f4ef, 0.262)],
  },
  // Short brown hair brushed up at the front, light stubble, navy dotted shirt
  quiff: {
    skin: 0xf3c3a3, hair: 0x6b4730, brow: 0x5a3c29, smile: 'closed',
    head: (h, skin) => [
      cap(h, [0.92, 1.05, 0.96], 1.64, 0.64),
      ...[-0.44, -0.2, 0.06, 0.3, 0.5].map((x, i) => ball([x, 0.86 - x * x * 0.45, 0.6 - x * x * 0.55], [0.19, 0.27, 0.2], h, [-0.6, 0, -0.2 + i * 0.03])),
      ball([0, 0.88, 0.14], [0.66, 0.24, 0.58], h),
      stubble(new THREE.Color(skin).lerp(new THREE.Color(h), 0.2).getHex()),
    ],
    top: 0x22304a, sleeves: 'long', legs: 0x3b4048, shoes: 0x6d4a30,
    outfit: () => [
      ...[1, -1].map((s) => tint(new THREE.BoxGeometry(0.13, 0.09, 0.03).rotateZ(-s * 0.6).rotateX(-0.35).translate(s * 0.08, -0.03, 0.17), 0x2c3d5e)),
      ...[-0.13, -0.24, -0.35, -0.46].map((y) => ball([0, y, 0.215], [0.013, 0.013, 0.008], 0xf5f4ef, [0, 0, 0], 6)),
      ...[-0.2, -0.13, -0.06, 0.06, 0.13, 0.2].flatMap((x, i) => [0, 1, 2, 3, 4].map((j) =>
        ball([x, -0.12 - j * 0.085 - (i % 2) * 0.04, 0.198 - x * x * 0.9], [0.008, 0.008, 0.012], 0xc9d3e6, [0, 0, 0], 4))),
    ],
  },
  // Brown hair combed over to one side, short full beard, black tee with a grey arched print, thin chain
  beard: {
    skin: 0xf0bd9c, hair: 0x4a3426, brow: 0x4a3426, smile: 'closed',
    head: (h, skin) => {
      const beard = new THREE.Color(skin).lerp(new THREE.Color(h), 0.78).getHex();
      return [
        cap(h, [0.95, 1.07, 1.0], 1.68, 0.66),
        ball([-0.06, 0.88, 0.22], [0.7, 0.26, 0.62], h, [0.1, 0, 0.1]),
        ...[0.46, 0.2, -0.08, -0.36, -0.58].map((x, i) => ball([x, 0.84 - x * x * 0.4, 0.66 - x * x * 0.5], [0.3, 0.17, 0.2], h, [-0.25, x * 0.6, 0.18 + i * 0.13])),
        ...[1, -1].flatMap((s) => [
          ball([s * 0.85, 0.08, 0.22], [0.09, 0.42, 0.2], h),
          ball([s * 0.15, -0.265, 0.89], [0.2, 0.06, 0.08], beard, [0, s * 0.3, -s * 0.24]),
          ball([s * 0.34, -0.42, 0.79], [0.07, 0.17, 0.08], beard, [0, s * 0.4, s * 0.1]),
        ]),
        fullBeard(beard),
      ];
    },
    top: 0x1c1d20, sleeves: 'short', legs: 0x2f3b52, shoes: 0xf5f4ef,
    outfit: () => [
      tint(new THREE.TorusGeometry(0.19, 0.007, 5, 28).rotateX(Math.PI / 2 + 0.15).scale(1.04, 1, 0.87).translate(0, -0.042, 0.02), 0xd9dce0),
      ...[0.15, 0.105].map((r) => tint(new THREE.TorusGeometry(r, 0.007, 4, 20, Math.PI).translate(0, -0.4, 0.2), 0xb4b7bb)),
      ...[0.3, 0.8, 1.3, 1.84, 2.34, 2.84].map((a) => tint(new THREE.BoxGeometry(0.022, 0.022, 0.014).rotateZ(a).translate(Math.cos(a) * 0.128, -0.4 + Math.sin(a) * 0.128, 0.2), 0xb4b7bb)),
    ],
  },
};

const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, side: THREE.DoubleSide });
const HEAD = 0.34;

function headGeometry(look: Look, hat: boolean) {
  const { skin, hair, brow } = look, blush = new THREE.Color(skin).lerp(new THREE.Color(0xe8705a), 0.22).getHex();
  const parts = [ball([0, 0, 0], [0.88, 1.02, 0.92], skin, [0, 0, 0], 26), ball([0, -0.14, 0.93], [0.11, 0.13, 0.13], blush)];
  for (const s of [1, -1]) {
    parts.push(
      ball([s * 0.88, -0.04, 0], [0.11, 0.2, 0.15], skin),
      ball([s * 0.31, 0.1, 0.8], [0.15, 0.17, 0.08], 0xffffff, [0, s * 0.35, 0]),
      ball([s * 0.3, 0.09, 0.87], [0.082, 0.1, 0.04], 0x2b2422, [0, s * 0.3, 0]),
      ball([s * 0.275, 0.13, 0.905], [0.026, 0.03, 0.015], 0xffffff, [0, 0, 0], 6),
      ball([s * 0.32, 0.36, 0.83], [0.17, 0.042, 0.05], brow, [0, s * 0.35, -s * 0.1]),
    );
  }
  if (look.chubby) {
    // Below the eyes and ears only, so hats and glasses sit as on everyone else.
    const jaw = new THREE.Color(skin).lerp(new THREE.Color(hair), 0.16).getHex();
    parts.push(ball([0, -0.34, 0.05], [0.99, 0.6, 0.8], skin, [0, 0, 0], 26), ball([0, -0.76, 0.16], [0.64, 0.3, 0.56], jaw, [0, 0, 0], 20));
  }
  if (look.smile === 'open') {
    const half = (r: number, z: number, c: number) => tint(new THREE.CircleGeometry(r, 18, Math.PI, Math.PI).scale(1, 0.72, 1).translate(0, -0.37, z), c);
    parts.push(half(0.3, 0.862, 0x8f2f2a), half(0.265, 0.872, 0xffffff));
  } else {
    parts.push(tint(new THREE.TorusGeometry(0.27, 0.024, 6, 16, Math.PI * 0.6).rotateZ(Math.PI * 1.2).translate(0, -0.21, 0.835), 0x9c4a3e));
  }
  parts.push(...look.head(hair, skin).map((g) => hat ? underHat(g) : g));
  return merge(parts).scale(HEAD, HEAD, HEAD).translate(0, HEAD * 1.12, 0);
}

function torsoGeometry(look: Look, seated: boolean, arms = true) {
  const { top, skin, chubby } = look, wide = chubby && !seated ? 0.05 : 0, parts = [
    tint(new THREE.CylinderGeometry(0.1, 0.11, 0.16, 12).translate(0, 0.02, 0), skin),
    tint(new THREE.CapsuleGeometry(0.21, 0.24, 5, 16).scale(chubby ? 1.42 : 1.22, 1, chubby ? 1.08 : 0.95).translate(0, -0.28, 0), top),
    ...(chubby ? [ball([0, -0.37, 0.04], [0.325, 0.25, 0.24], top, [0, 0, 0], 22)] : []),
    ...look.outfit(),
  ];
  if (arms) for (const s of [1, -1]) {
    const shoulder: V3 = [s * (0.27 + wide), -0.13, 0];
    // Hands on the wheel when driving, relaxed at the sides when standing.
    const elbow: V3 = seated ? [s * (0.36 + wide), -0.3, 0.14] : [s * (0.37 + wide * 1.6), -0.34, 0.02];
    const hand: V3 = seated ? [s * 0.17, -0.22, 0.38] : [s * (0.38 + wide * 1.8), -0.54, 0.09];
    parts.push(limb(shoulder, elbow, chubby ? 0.092 : 0.078, top), limb(elbow, hand, (look.sleeves === 'long' ? 0.068 : 0.054) + wide * 0.2, look.sleeves === 'long' ? top : skin), ball(hand, [0.078, 0.078, 0.078], skin));
  }
  return merge(parts);
}

function legGeometry(look: Look) {
  const wide = look.chubby ? 0.025 : 0, parts = [ball([0, -0.55, 0], [0.24 + wide * 2, 0.12, 0.19 + wide * 2], look.legs)];
  for (const s of [1, -1]) {
    const hip: V3 = [s * (0.12 + wide), -0.6, 0], knee: V3 = [s * (0.13 + wide), -0.84, 0.02], foot: V3 = [s * 0.14, -1.08, 0];
    parts.push(limb(hip, knee, 0.105 + wide, look.legs), limb(knee, foot, look.shorts ? 0.062 : 0.085, look.shorts ? look.skin : look.legs));
    parts.push(ball([s * 0.14, -1.13, 0.05], [0.09, 0.065, 0.16], look.shoes));
  }
  return merge(parts);
}

/** For a driver whose limbs move: the body without arms, neck at the origin, and the colours of the rest. */
export const torsoOnly = (id: string) => torsoGeometry(LOOKS[id], false, false);
export function outfit(id: string) {
  const { top, sleeves, legs, shorts, shoes, skin } = LOOKS[id];
  return { top, sleeves: sleeves === 'long' ? top : skin, legs, shins: shorts ? skin : legs, shoes, skin };
}

/** What a driver has on their head: models of hats and glasses in accessories.ts. */
export interface Worn { hat?: string; glasses?: string }

/** Cartoon driver with the neck at the origin, facing +z. */
export class Character {
  static readonly NECK_HEIGHT = 1.19;
  readonly root = new THREE.Group();
  readonly head: THREE.Mesh;

  constructor(id: string, seated: boolean, worn: Worn = {}) {
    const look = LOOKS[id];
    this.head = new THREE.Mesh(headGeometry(look, !!worn.hat), material);
    for (const kind of ['hat', 'glasses'] as const) {
      const model = worn[kind];
      if (model) this.head.add(new THREE.Mesh(accessoryGeometry(kind, model).scale(HEAD, HEAD, HEAD).translate(0, HEAD * 1.12, 0), accessoryMaterial));
    }
    this.root.add(this.head, new THREE.Mesh(torsoGeometry(look, seated), material));
    if (!seated) this.root.add(new THREE.Mesh(legGeometry(look), material));
    this.root.traverse((o) => { o.castShadow = o.receiveShadow = true; });
  }

  dispose() {
    this.root.removeFromParent();
    this.root.traverse((o) => { if (o instanceof THREE.Mesh) o.geometry.dispose(); });
  }
}
