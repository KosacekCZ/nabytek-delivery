import * as THREE from 'three';
import type { City } from '../sim/city.ts';
import { DT } from '../sim/config.ts';
import { TRAM, TRAM_KINDS, TramLine, type Tram } from '../sim/trams.ts';
import { box, merge, type Quads } from './geo.ts';
import { headlightGlow } from './headlights.ts';
import { buildTram, WIRE } from './tramModels.ts';

const RAIL = new THREE.Color(0x3c4046), UP = new THREE.Vector3(0, 1, 0);
/** Distance from the middle of the track to each rail. */
const GAUGE = 0.62;

/** The two tracks, the second only where it runs beside the first one. */
function tracks(city: City) {
  const line = city.tram!, ids = Object.keys(city.layout.nodes), other = new TramLine(city, city.layout.tram!.split(' ').map((n) => ids.indexOf(n)), -1);
  return [{ line, on: () => true }, { line: other, on: (s: number) => { const p = other.pose(s); return line.closest(p.x, p.z).dist > 0.02; } }];
}

/** Rails and the paving between them, all the way round and through the junctions. */
export function layRails(city: City, rails: Quads, bed: Quads, paving: THREE.Color, height: { rail: number; bed: number }) {
  for (const { line, on } of tracks(city)) for (let k = 0; k < line.points.length; k++) {
    const s = k * line.step;
    if (!on(s) && !on(s + line.step)) continue;
    const a = line.pose(s), b = line.pose(s + line.step);
    const at = (p: typeof a, d: number, up: number) => {
      const x = p.x + Math.cos(p.heading) * d, z = p.z - Math.sin(p.heading) * d;
      return new THREE.Vector3(x, city.height(x, z) + up, z);
    };
    const strip = (to: Quads, d0: number, d1: number, up: number, color: THREE.Color) => to.add(at(a, d0, up), at(b, d0, up), at(b, d1, up), at(a, d1, up), color, UP);
    strip(bed, -1.3, 0, height.bed, paving);
    strip(bed, 0, 1.3, height.bed, paving);
    for (const d of [-GAUGE, GAUGE]) strip(rails, d - 0.06, d + 0.06, height.rail, RAIL);
  }
}

/** The overhead wire over each track, held up from posts by the house fronts. */
export function hangWires(scene: THREE.Scene, city: City) {
  const line: number[] = [], posts: THREE.BufferGeometry[] = [], add = (...p: number[]) => { line.push(...p); };
  for (const { line: track, on } of tracks(city)) for (let k = 0; k < track.points.length; k++) {
    const s = k * track.step;
    if (!on(s) && !on(s + track.step)) continue;
    const a = track.pose(s), b = track.pose(s + track.step);
    add(a.x, city.height(a.x, a.z) + WIRE, a.z, b.x, city.height(b.x, b.z) + WIRE, b.z);
  }
  for (const i of city.tram!.streets) {
    const { length, trim: [t0, t1], wall } = city.streets[i], n = Math.max(1, Math.round((length - t0 - t1) / 32)), out = wall + 0.4;
    for (let k = 0; k <= n; k++) {
      const s = t0 + ((length - t0 - t1) * k) / n, m = city.at(i, s, 0), y = city.height(m.x, m.z) + WIRE;
      for (const side of [1, -1]) {
        const p = city.at(i, s, side * out), foot = city.height(p.x, p.z) - 0.2, top = y + 0.9;
        add(p.x, top, p.z, m.x, y + 0.05, m.z);
        posts.push(box(0.18, top + 0.2 - foot, 0.18, p.x, (top + 0.2 + foot) / 2, p.z, 0x4a5157));
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(line, 3));
  const mesh = new THREE.Mesh(merge(posts), new THREE.MeshLambertMaterial({ vertexColors: true }));
  mesh.castShadow = true;
  scene.add(new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: 0x2a2d31 })), mesh);
}

/** The trams themselves. Each section has both of its ends on the track. */
export class TramView {
  private trams: THREE.Group[][];
  private front = new THREE.Vector3();
  private back = new THREE.Vector3();

  constructor(scene: THREE.Scene, private city: City, night: boolean) {
    this.trams = city.tram ? TRAM_KINDS.map((_, kind) => buildTram(kind, TRAM.joint, night)) : [];
    for (const sections of this.trams) {
      if (night) {
        const glow = headlightGlow();
        glow.position.z = TRAM_KINDS[0].sections[0] / 2 - 2;
        sections[0].add(glow);
      }
      scene.add(...sections);
    }
  }

  /** `alpha` blends from the previous tick, which each tram left at the speed it has. */
  update(trams: Tram[], alpha: number) {
    const { city, front, back } = this, line = city.tram;
    const put = (v: THREE.Vector3, s: number) => { const p = line!.pose(s); v.set(p.x, city.height(p.x, p.z) + 0.07, p.z); };
    trams.forEach((t, kind) => {
      let s = t.s - t.v * DT * (1 - alpha);
      TRAM_KINDS[kind].sections.forEach((length, i) => {
        const g = this.trams[kind][i];
        put(front, s);
        put(back, s - length);
        g.position.addVectors(front, back).multiplyScalar(0.5);
        g.lookAt(front);
        s -= length + TRAM.joint;
      });
    });
  }
}
