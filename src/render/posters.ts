import * as THREE from 'three';
import { box, merge } from './geo.ts';
import agi from './posters/agi.webp';
import decoration from './posters/decoration.webp';
import kitchen from './posters/kitchen.webp';
import mattress from './posters/mattress.webp';
import party from './posters/party.webp';
import santa from './posters/santa.webp';
import type { Theme } from './themes.ts';

/** The company's ads, with width over height. */
interface Ad { url: string; aspect: number }
const WIDE: Ad[] = [{ url: agi, aspect: 1672 / 941 }, { url: kitchen, aspect: 1672 / 941 }, { url: decoration, aspect: 1672 / 941 }];
const TALL: Ad[] = [{ url: party, aspect: 825 / 1024 }, { url: mattress, aspect: 1 }, { url: santa, aspect: 940 / 1158 }];

const FRAME = 0.14, WHITE = 0xf7f5ee, STEEL = 0x3b4148;

/** Ad posters of one scene. Collected while it is built, then drawn with one call per picture. */
export class Posters {
  private faces = new Map<Ad, THREE.BufferGeometry[]>();
  private frames: THREE.BufferGeometry[] = [];
  private spots: { x: number; z: number }[] = [];
  private turn = { wide: 0, tall: 0 };

  /** Whether there is a poster within `r` metres. */
  near(x: number, z: number, r: number) {
    return this.spots.some((p) => Math.hypot(p.x - x, p.z - z) < r);
  }

  /** Billboard on posts, facing local +z. Origin on the ground. */
  billboard(m: THREE.Matrix4, wide: boolean) {
    const ad = this.next(wide), h = wide ? 4 : 5.2, w = h * ad.aspect, bottom = 3.9; // clear of the awnings
    this.panel(m, ad, h, 0, bottom + h / 2, 0.14);
    this.solid(m, [box(w + FRAME * 2, h + FRAME * 2, 0.24, 0, bottom + h / 2, 0, WHITE), ...[-1, 1].map((s) => box(0.3, bottom + 1.5, 0.3, s * w * 0.3, (bottom + 1.5) / 2 - 0.8, -0.2, STEEL))]);
    this.spot(m);
  }

  /** On the front of a house, which is the plane z = `front`, between the heights `y0` and `y1`. */
  onHouse(m: THREE.Matrix4, width: number, front: number, y0: number, y1: number) {
    const wide = width > 9.5, ad = this.next(wide), h = Math.min(y1 - y0, (width - 1.2) / ad.aspect), y = y0 + h / 2;
    this.panel(m, ad, h, 0, y, front + 0.22);
    this.solid(m, [box(h * ad.aspect + FRAME * 2, h + FRAME * 2, 0.24, 0, y, front + 0.08, WHITE)]);
    this.spot(m);
  }

  /** Sign that sticks out of a house over the pavement, for both directions of the street. */
  sign(m: THREE.Matrix4, front: number, bottom: number) {
    const ad = this.next(false), h = 3.4, w = h * ad.aspect, z = front + 0.35 + w / 2, y = bottom + h / 2;
    for (const side of [1, -1]) this.panel(m, ad, h, 0, 0, 0.1, (g) => g.rotateY((side * Math.PI) / 2).translate(0, y, z));
    this.solid(m, [box(0.16, h + 0.2, w + 0.2, 0, y, z, WHITE), ...[-1, 1].map((s) => box(0.1, 0.1, 0.5, 0, y + s * h * 0.35, front + 0.15, STEEL))]);
    this.spot(m);
  }

  build(scene: THREE.Scene, theme: Theme) {
    const loader = new THREE.TextureLoader();
    for (const [ad, parts] of this.faces) {
      const map = loader.load(ad.url);
      map.colorSpace = THREE.SRGBColorSpace;
      map.anisotropy = 8;
      // Lit from within in the dark
      const mesh = new THREE.Mesh(merge(parts), new THREE.MeshLambertMaterial(theme.night ? { map, emissiveMap: map, emissive: 0xffffff, emissiveIntensity: 0.75 } : { map }));
      mesh.receiveShadow = true;
      scene.add(mesh);
    }
    if (!this.frames.length) return;
    const frames = new THREE.Mesh(merge(this.frames), new THREE.MeshLambertMaterial({ vertexColors: true }));
    frames.castShadow = frames.receiveShadow = true;
    scene.add(frames);
  }

  /** The pictures take turns, so that neighbours differ. */
  private next(wide: boolean) {
    return wide ? WIDE[this.turn.wide++ % WIDE.length] : TALL[this.turn.tall++ % TALL.length];
  }

  private panel(m: THREE.Matrix4, ad: Ad, h: number, x: number, y: number, z: number, move = (g: THREE.BufferGeometry) => g) {
    const geo = move(new THREE.PlaneGeometry(h * ad.aspect, h).translate(x, y, z)).applyMatrix4(m);
    this.faces.set(ad, [...(this.faces.get(ad) ?? []), geo]);
  }

  private solid(m: THREE.Matrix4, parts: THREE.BufferGeometry[]) {
    this.frames.push(...parts.map((g) => g.applyMatrix4(m)));
  }

  private spot(m: THREE.Matrix4) {
    this.spots.push({ x: m.elements[12], z: m.elements[14] });
  }
}
