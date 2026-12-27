import * as THREE from 'three';
import { Character } from './character.ts';
import { furniture, furnitureMaterial } from './furniture.ts';
import { box, merge, tint } from './geo.ts';
import { headlightGlow } from './headlights.ts';
import { LOGO_ASPECT, logoMaterial } from './logo.ts';
import { NameTag } from './nameTag.ts';

/** Cross-section of the shell: half widths at sill, waist and top, with their heights. */
type Section = [z: number, sill: number, waist: number, top: number, y0: number, y1: number, y2: number];

function loft(sections: Section[], color: THREE.ColorRepresentation) {
  const rings = sections.map(([z, sill, waist, top, y0, y1, y2]) => [
    [sill, y0, z], [waist, y1, z], [top, y2, z], [-top, y2, z], [-waist, y1, z], [-sill, y0, z],
  ]);
  const pos: number[] = [];
  const tri = (...p: number[][]) => p.forEach((q) => pos.push(...q));
  for (let i = 0; i + 1 < rings.length; i++) {
    const a = rings[i], b = rings[i + 1];
    for (let j = 0; j < 6; j++) {
      const k = (j + 1) % 6;
      tri(a[j], a[k], b[k]);
      tri(a[j], b[k], b[j]);
    }
  }
  const back = rings[0], front = rings[rings.length - 1];
  for (let j = 1; j < 5; j++) {
    tri(back[0], back[j + 1], back[j]);
    tri(front[0], front[j], front[j + 1]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return tint(g, color);
}

interface Body {
  /** Front pair then rear pair: x, z, radius and width. */
  wheels: { front: Wheel; rear: Wheel };
  /** Height of exhausts, and their distance from the centre. */
  exhaust: [x: number, y: number, z: number];
  tail: { x: number; y: number; z: number; w: number; h: number };
  lamp: { x: number; y: number; z: number; w: number; h: number; round?: boolean };
  /** Height of the logo's middle, and the shell options it has to follow. */
  logo: { y: number; tall: number; up?: number; cap?: boolean };
  paint(base: THREE.Color, dark: THREE.Color, stripe: THREE.ColorRepresentation): THREE.BufferGeometry[];
  trim(): THREE.BufferGeometry[];
  glass: THREE.BufferGeometry[];
  /** Where the first row of cargo stands on the roof. */
  cargo: { y: number; z: number };
  /** Roof opening the driver looks out of. */
  hatch: { y: number; z: number };
}
interface Wheel { x: number; z: number; r: number; w: number }

const BLACK = 0x1b1d21;
const both = (make: (side: number) => THREE.BufferGeometry) => [make(1), make(-1)];

/** Flat window or panel, `lean` tipping its top inwards on the sides or backwards at the front. */
const sidePane = (s: number, x: number, y: number, z: number, h: number, len: number, lean: number, c: THREE.ColorRepresentation = 0xffffff) =>
  box(0.04, h, len, 0, 0, 0, c).rotateZ(s * lean).translate(s * x, y, z);
const frontPane = (w: number, h: number, x: number, y: number, z: number, lean: number) =>
  box(w, h, 0.04, 0, 0, 0, 0xffffff).rotateX(-lean).translate(x, y, z);

/**
 * The shell every vehicle shares. `up` lifts it on its suspension, `tall` raises the roof, and `cap` paints
 * everything above the waist in a second colour.
 */
function vanShell(base: THREE.Color, dark: THREE.Color, { up = 0, tall = 0, cap }: { up?: number; tall?: number; cap?: THREE.ColorRepresentation } = {}) {
  const parts = [
    loft([
      [-2.15, 0.92, 0.98, 0.86, 0.38, 1.0, 1.82 + tall], [-2.0, 0.96, 1.02, 0.9, 0.3, 1.0, 1.88 + tall], [0.45, 0.96, 1.02, 0.88, 0.28, 1.0, 1.88 + tall], [0.75, 0.96, 1.02, 0.86, 0.28, 0.98, 1.84],
      [1.38, 0.96, 1.02, 0.86, 0.28, 0.88, 1.1], [1.98, 0.92, 0.98, 0.8, 0.34, 0.72, 0.94], [2.16, 0.82, 0.88, 0.7, 0.42, 0.64, 0.8],
    ], base),
    // Sliding door seam, rear door seam, mirrors
    ...both((s) => sidePane(s, 0.985, 1.22, -0.02, 1.15, 0.025, 0.14, dark)),
    box(0.025, 1.3, 0.02, 0, 1.08, -2.16, dark),
    ...both((s) => box(0.2, 0.26, 0.12, s * 1.06, 1.24, 0.86, dark)),
  ];
  if (cap !== undefined) parts.push(loft([
    [-2.17, 0.98, 0.995, 0.875, 1.0, 1.02, 1.835 + tall], [-2.0, 1.02, 1.035, 0.915, 1.0, 1.02, 1.895 + tall], [0.45, 1.02, 1.035, 0.895, 1.0, 1.02, 1.895 + tall], [0.76, 1.02, 1.035, 0.875, 0.98, 1.0, 1.855],
  ], cap));
  return parts.map((g) => g.translate(0, up, 0));
}
const vanGlass = (up = 0) => [
  frontPane(1.52, 0.84, 0, 1.49, 1.08, 0.7), ...both((s) => sidePane(s, 0.972, 1.42, 0.38, 0.46, 0.62, 0.15)),
  ...both((s) => box(0.6, 0.44, 0.04, s * 0.38, 1.46, -2.17, 0xffffff)),
].map((g) => g.translate(0, up, 0));
/** Roof rack at height `y`. */
const rack = (y: number, c: number) => [
  ...[-1.95, -1.4, -0.85, -0.3].map((z) => box(1.7, 0.06, 0.07, 0, y, z, c)), ...both((s) => box(0.06, 0.12, 1.75, s * 0.82, y + 0.04, -1.13, c)),
];
const CHROME = 0xc9ced6;

/** One entry per CAR_SPECS id: variants of one van. All fill about the same 2.1 x 4.3 m the simulation collides. */
const BODIES: Record<string, Body> = {
  // City van: striped, with a black rack
  courier: {
    wheels: { front: { x: 0.9, z: 1.36, r: 0.38, w: 0.3 }, rear: { x: 0.9, z: -1.32, r: 0.38, w: 0.3 } },
    cargo: { y: 1.97, z: -0.5 },
    hatch: { y: 1.88, z: 0.28 },
    logo: { y: 1.47, tall: 0 },
    exhaust: [0.62, 0.32, -2.2],
    tail: { x: 0.86, y: 0.98, z: -2.16, w: 0.13, h: 0.5 },
    lamp: { x: 0.62, y: 0.74, z: 2.13, w: 0.32, h: 0.2 },
    paint: (base, dark, stripe) => [
      ...vanShell(base, dark),
      ...both((s) => sidePane(s, 1.015, 0.93, -0.98, 0.14, 2.0, 0, stripe)), ...both((s) => sidePane(s, 1.005, 1.1, -0.98, 0.07, 2.0, 0.1, stripe)),
      box(0.62, 0.02, 0.5, 0, 0, 0, stripe).rotateX(0.26).translate(0, 1.04, 1.66),
    ],
    trim: () => [
      box(1.84, 0.18, 0.22, 0, 0.42, 2.1, BLACK), box(1.84, 0.16, 0.18, 0, 0.42, -2.14, BLACK), box(0.8, 0.14, 0.06, 0, 0.66, 2.15, 0x0d0e10),
      ...both((s) => box(0.08, 0.14, 1.9, s * 0.98, 0.36, 0, BLACK)),
      ...rack(1.93, BLACK),
    ],
    glass: vanGlass(),
  },
  // Heavy van: high roof, big chrome grille and side steps
  hauler: {
    wheels: { front: { x: 0.9, z: 1.38, r: 0.42, w: 0.34 }, rear: { x: 0.9, z: -1.3, r: 0.42, w: 0.38 } },
    cargo: { y: 2.23, z: -0.62 },
    hatch: { y: 2.14, z: 0.16 },
    logo: { y: 1.6, tall: 0.26 },
    exhaust: [0.66, 0.34, -2.2],
    tail: { x: 0.86, y: 1.0, z: -2.16, w: 0.15, h: 0.72 },
    lamp: { x: 0.66, y: 0.76, z: 2.12, w: 0.24, h: 0.28 },
    paint: (base, dark, stripe) => [
      ...vanShell(base, dark, { tall: 0.26 }),
      ...both((s) => sidePane(s, 1.0, 0.78, -0.3, 0.26, 3.0, 0, dark)), ...both((s) => sidePane(s, 1.018, 0.95, -0.3, 0.05, 3.0, 0, stripe)),
    ],
    trim: () => [
      box(0.96, 0.3, 0.06, 0, 0.72, 2.16, 0x0d0e10), ...[0.62, 0.72, 0.82].map((y) => box(0.9, 0.04, 0.05, 0, y, 2.19, CHROME)),
      box(1.88, 0.2, 0.22, 0, 0.44, 2.12, CHROME), box(1.86, 0.18, 0.2, 0, 0.42, -2.16, CHROME),
      ...both((s) => box(0.16, 0.07, 1.6, s * 1.02, 0.36, 0, CHROME)),
      ...both((s) => box(0.05, 0.1, 2.0, s * 0.8, 2.19, -1.0, CHROME)),
    ],
    glass: vanGlass(),
  },
  // Retro van: cream top, chrome and round headlights
  camper: {
    wheels: { front: { x: 0.9, z: 1.34, r: 0.37, w: 0.26 }, rear: { x: 0.9, z: -1.3, r: 0.37, w: 0.26 } },
    cargo: { y: 1.97, z: -0.42 },
    hatch: { y: 1.89, z: 0.32 },
    logo: { y: 1.47, tall: 0, cap: true },
    exhaust: [0.4, 0.32, -2.18],
    tail: { x: 0.84, y: 0.78, z: -2.16, w: 0.17, h: 0.26 },
    lamp: { x: 0.6, y: 0.74, z: 2.11, w: 0.3, h: 0.3, round: true },
    paint: (base, dark, stripe) => [
      ...vanShell(base, dark, { cap: base.r + base.g + base.b > 2.2 ? stripe : 0xfff3d9 }),
      ...both((s) => box(0.03, 0.05, 3.5, s * 1.025, 0.99, -0.35, CHROME)),
    ],
    trim: () => [
      box(1.76, 0.13, 0.18, 0, 0.44, 2.13, CHROME), box(1.8, 0.13, 0.18, 0, 0.44, -2.14, CHROME),
      tint(new THREE.CylinderGeometry(0.17, 0.17, 0.06, 20).rotateX(Math.PI / 2).translate(0, 0.76, 2.15), 0xfff3d9),
      ...rack(1.94, CHROME),
    ],
    glass: vanGlass(),
  },
  // Off-road van: lifted, with a bull bar, wide arches, roof lights and a snorkel
  scout: {
    wheels: { front: { x: 0.94, z: 1.36, r: 0.49, w: 0.4 }, rear: { x: 0.94, z: -1.3, r: 0.49, w: 0.4 } },
    cargo: { y: 2.17, z: -0.55 },
    hatch: { y: 2.08, z: 0.22 },
    logo: { y: 1.69, tall: 0, up: 0.2 },
    exhaust: [0.6, 0.54, -2.2],
    tail: { x: 0.86, y: 1.2, z: -2.16, w: 0.16, h: 0.34 },
    lamp: { x: 0.62, y: 0.95, z: 2.13, w: 0.26, h: 0.24 },
    paint: (base, dark, stripe) => [
      ...vanShell(base, dark, { up: 0.2 }),
      box(0.8, 0.08, 0.5, 0, 0, 0, dark).rotateX(0.26).translate(0, 1.25, 1.66),
      ...both((s) => sidePane(s, 1.025, 1.13, 0.0, 0.1, 1.3, 0, stripe)),
    ],
    trim: () => [
      box(1.6, 0.22, 0.24, 0, 0.6, 2.1, BLACK), box(1.86, 0.2, 0.18, 0, 0.6, -2.16, BLACK),
      ...both((s) => box(0.09, 0.56, 0.09, s * 0.36, 0.88, 2.26, BLACK)), box(0.84, 0.09, 0.09, 0, 1.16, 2.26, BLACK),
      ...[-0.48, -0.16, 0.16, 0.48].map((x) => box(0.24, 0.15, 0.12, x, 2.14, 0.72, 0xfff3b0)), box(1.36, 0.05, 0.1, 0, 2.05, 0.72, BLACK),
      box(0.1, 1.1, 0.1, 0.98, 1.62, 0.98, BLACK),
      ...[1.36, -1.3].flatMap((z) => both((s) => box(0.24, 0.1, 1.2, s * 1.0, 1.05, z, BLACK))),
      ...rack(2.13, BLACK),
    ],
    glass: vanGlass(0.2),
  },
};

function wheelGeometry({ r, w }: Wheel) {
  const disc = (radius: number, width: number, sides: number, c: number) =>
    tint(new THREE.CylinderGeometry(radius, radius, width, sides).rotateZ(Math.PI / 2), c);
  const parts = [disc(r, w, 18, 0x17181b), disc(r * 0.62, w + 0.015, 12, 0xc9ced6)];
  for (let i = 0; i < 5; i++) parts.push(box(w + 0.03, r * 0.16, r * 1.08, 0, 0, 0, 0x4b5058).rotateX((i * Math.PI) / 5));
  return merge(parts);
}

const paint = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.32, metalness: 0.15 });
const matte = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 });
const glass = new THREE.MeshStandardMaterial({ color: 0x10202c, roughness: 0.08, metalness: 0.6 });

export class CarModel {
  readonly root = new THREE.Group();
  private body = new THREE.Group();
  private wheels: { pivot: THREE.Group; r: number }[] = [];
  private brakeLight = new THREE.MeshBasicMaterial({ color: 0x7a0a0a });
  private flames: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>[] = [];
  private travel = 0;
  private cargo = new THREE.Group();
  private loaded = '';

  readonly driver: Character;
  readonly tag: NameTag;
  /** Roof height, for framing the car. */
  readonly height: number;

  constructor(model: string, color: number, look: string, name: string, private night = false) {
    const def = BODIES[model], base = new THREE.Color(color);
    const bright = base.r * 0.3 + base.g * 0.59 + base.b * 0.11 > 0.6;
    const dark = base.clone().multiplyScalar(0.55), stripe = bright ? 0x1b2a3a : 0xf6f3ea;
    const { front, rear } = def.wheels;

    const wells = [front, rear].flatMap((w) => both((s) =>
      tint(new THREE.CylinderGeometry(w.r + 0.08, w.r + 0.08, 0.24, 16).rotateZ(Math.PI / 2).translate(s * (w.x + 0.01), w.r, w.z), 0x0d0e10)));
    const [ex, ey, ez] = def.exhaust;
    const pipes = both((s) => tint(new THREE.CylinderGeometry(0.08, 0.08, 0.2, 10).rotateX(Math.PI / 2).translate(s * ex, ey, ez), 0x8d9299));
    const { hatch } = def;
    this.height = hatch.y;
    this.driver = new Character(look, true);
    this.driver.root.position.set(0, hatch.y + 0.14, hatch.z);
    const rim = tint(new THREE.CylinderGeometry(0.42, 0.46, 0.07, 20).translate(0, hatch.y + 0.01, hatch.z), 0x0d0e10);
    this.body.add(this.driver.root);
    const solids = [
      [merge(def.paint(base, dark, stripe)), paint],
      [merge([...def.trim(), ...wells, ...pipes, rim]), matte],
      [merge(def.glass.map((g) => g.clone())), glass],
    ] as const;
    for (const [geo, mat] of solids) {
      const m = new THREE.Mesh(geo, mat);
      m.castShadow = true;
      m.receiveShadow = true;
      this.body.add(m);
    }

    // Logo on both flanks, leaning with the panel. A white van has a dark cap, any other a cream one.
    const { y, tall, up = 0, cap = false } = def.logo, flank = Math.atan(0.12 / (0.88 + tall));
    const onLight = cap ? base.r + base.g + base.b <= 2.2 : bright;
    const ink = onLight ? logoMaterial('#0c111d', '#ffffff') : logoMaterial('#ffffff', '#0c111d');
    for (const s of [1, -1]) {
      const w = 1.78, side = new THREE.Mesh(new THREE.PlaneGeometry(w, w / LOGO_ASPECT).rotateY((s * Math.PI) / 2).rotateZ(s * flank), ink);
      side.position.set(s * (1.02 - (y - up - 1) * Math.tan(flank) + (cap ? 0.03 : 0.014)), y, -1.02);
      this.body.add(side);
    }

    this.tag = new NameTag(name, color);
    this.tag.sprite.position.y = hatch.y + 1.5;
    this.root.add(this.tag.sprite);

    const headlight = new THREE.MeshBasicMaterial({ color: 0xfff6d5 });
    const flameMat = new THREE.MeshBasicMaterial({ color: 0x7fe9ff, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false });
    for (const s of [1, -1]) {
      const { lamp, tail } = def;
      const l = new THREE.Mesh(lamp.round ? new THREE.CylinderGeometry(lamp.w / 2, lamp.w / 2, 0.12, 20).rotateX(Math.PI / 2) : new THREE.BoxGeometry(lamp.w, lamp.h, 0.12), headlight);
      l.position.set(s * lamp.x, lamp.y, lamp.z);
      l.rotation.y = s * 0.2;
      const t = new THREE.Mesh(new THREE.BoxGeometry(tail.w, tail.h, 0.06), this.brakeLight);
      t.position.set(s * tail.x, tail.y, tail.z);
      const flame = new THREE.Mesh(new THREE.ConeGeometry(0.15, 1.3, 10).rotateX(-Math.PI / 2).translate(0, 0, -0.65), flameMat);
      flame.position.set(s * ex, ey, ez - 0.05);
      flame.visible = false;
      this.flames.push(flame);
      this.body.add(l, t, flame);
    }
    if (night) this.root.add(headlightGlow());
    this.cargo.position.set(0, def.cargo.y, def.cargo.z);
    this.body.add(this.cargo);
    this.root.add(this.body);
    for (const w of [front, rear]) {
      const geo = wheelGeometry(w);
      for (const s of [1, -1]) {
        const pivot = new THREE.Group(), wheel = new THREE.Mesh(geo, matte);
        pivot.position.set(s * w.x, w.r, w.z);
        wheel.castShadow = true;
        pivot.add(wheel);
        this.root.add(pivot);
        this.wheels.push({ pivot, r: w.r });
      }
    }
  }

  /** Stack furniture (CATALOG indexes) in two columns, then a second layer. */
  carry(load: number[]) {
    const key = load.join();
    if (key === this.loaded) return;
    this.loaded = key;
    this.cargo.clear();
    // Tall pieces go to the back of each layer, where they hide less of the driver.
    const height = (kind: number) => {
      furniture[kind].computeBoundingBox();
      return furniture[kind].boundingBox!.max.y;
    };
    const layers = [load.slice(0, 4), load.slice(4)].map((l) => l.sort((a, b) => height(a) - height(b)));
    layers.flat().forEach((kind, i) => {
      const m = new THREE.Mesh(furniture[kind], furnitureMaterial), row = Math.floor((i % 4) / 2), layer = Math.floor(i / 4);
      m.scale.setScalar(0.42);
      m.position.set((i % 2 ? -1 : 1) * 0.4, layer * 0.72, -row * 0.82 - layer * 0.35);
      m.rotation.y = i % 2 ? Math.PI : 0;
      m.castShadow = true;
      this.cargo.add(m);
    });
  }

  dispose() {
    this.cargo.clear(); // Its geometry is shared.
    this.tag.dispose();
    this.root.removeFromParent();
    this.root.traverse((o) => { if (o instanceof THREE.Mesh) o.geometry.dispose(); });
  }

  /** `roll` and `pitch` are body lean on the suspension, in radians. */
  animate(dt: number, speed: number, steer: number, roll: number, pitch: number, braking: boolean, boosting: boolean, turbo: boolean) {
    this.travel += speed * dt;
    this.wheels.forEach(({ pivot, r }, i) => {
      pivot.rotation.y = i < 2 ? -steer * 0.42 : 0;
      pivot.children[0].rotation.x = (this.travel / r) % (Math.PI * 2);
    });
    const k = 1 - Math.exp(-10 * dt);
    this.body.rotation.z += (roll - this.body.rotation.z) * k;
    this.body.rotation.x += (pitch - this.body.rotation.x) * k;
    this.driver.root.rotation.z += (steer * 0.16 - this.driver.root.rotation.z) * k;
    this.driver.head.rotation.y += (-steer * 0.45 - this.driver.head.rotation.y) * k;
    this.brakeLight.color.setHex(braking ? 0xff2a1a : this.night ? 0xb81410 : 0x7a0a0a);
    for (const f of this.flames) {
      f.visible = boosting || turbo;
      const fat = turbo ? 1.8 : 1;
      f.scale.set(fat, fat, (turbo ? 2 : 0.75) + Math.random() * 0.6);
      f.material.color.setHex(turbo ? 0xff8a2b : 0x7fe9ff);
    }
  }
}
