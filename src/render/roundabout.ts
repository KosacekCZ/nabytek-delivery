import * as THREE from 'three';
import type { P } from '../sim/city.ts';
import type { Site } from './environment.ts';
import { box, merge, tint } from './geo.ts';

/** Solid middles of roundabouts: a kerb, a lawn with flowers, direction signs, and something each city is known for. */
export function buildIslands({ scene, theme, surface, track }: Site, rounds: P[], radius: number) {
  const parts: THREE.BufferGeometry[] = [], m = new THREE.Matrix4(), lawn = new THREE.Color(theme.park);
  for (const { x, z } of rounds) {
    // Deep enough to reach the ground on a slope.
    const geo = [
      ...Array.from({ length: 28 }, (_, i) => tint(new THREE.CylinderGeometry(radius, radius, 3.2, 3, 1, false, (i / 28) * Math.PI * 2, Math.PI / 14).translate(0, -1, 0), theme.kerb[i % 2])),
      tint(new THREE.CylinderGeometry(radius - 0.5, radius - 0.45, 0.3, 40).translate(0, 0.7, 0), lawn), tint(new THREE.SphereGeometry(radius * 1.6, 28, 6, 0, Math.PI * 2, 0, 0.52).translate(0, 1.1 - radius * 1.6 * 0.93, 0), lawn),
      ...Array.from({ length: 22 }, (_, i) => {
        const a = (i / 22) * Math.PI * 2;
        return tint(new THREE.IcosahedronGeometry(0.42, 0).translate(Math.sin(a) * (radius - 1.6), 1.05, Math.cos(a) * (radius - 1.6)), [0xe23222, 0xffc928, 0xf7f2e6][i % 3]);
      }),
      ...[0, 1, 2, 3, 4, 5].flatMap((i) => signs().map((g) => g.translate(0, 0.8, radius - 0.9).rotateY((i / 6) * Math.PI * 2))),
      ...MONUMENTS[track.map.id](),
    ];
    m.makeTranslation(x, surface(x, z), z);
    parts.push(...geo.map((g) => g.applyMatrix4(m)));
  }
  if (!parts.length) return;
  const mesh = new THREE.Mesh(merge(parts), new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
  mesh.castShadow = mesh.receiveShadow = true;
  scene.add(mesh);
}

/** Blue disc with a white arrow to the right of whoever drives up to it. */
const signs = () => [
  box(0.12, 1.4, 0.12, 0, 0.6, 0, 0x6c747c), tint(new THREE.CylinderGeometry(0.62, 0.62, 0.1, 20).rotateX(Math.PI / 2).translate(0, 1.7, 0), 0x1d5fc4),
  box(0.6, 0.14, 0.08, -0.05, 1.7, 0.06, 0xffffff), box(0.36, 0.14, 0.08, 0, 0, 0, 0xffffff).rotateZ(-0.8).translate(0.2, 1.81, 0.06), box(0.36, 0.14, 0.08, 0, 0, 0, 0xffffff).rotateZ(0.8).translate(0.2, 1.59, 0.06),
];

const MONUMENTS: Record<string, () => THREE.BufferGeometry[]> = {
  // Column with a gilded figure
  praha: () => {
    const stone = 0xd9cdb4, gold = 0xe0b040;
    return [
      box(4.4, 1.6, 4.4, 0, 1.6, 0, stone), box(3, 1.6, 3, 0, 3, 0, 0xc7b999), tint(new THREE.CylinderGeometry(0.75, 0.95, 10, 14).translate(0, 8.6, 0), stone), box(2.2, 0.6, 2.2, 0, 13.8, 0, 0xc7b999),
      tint(new THREE.CylinderGeometry(0.4, 0.85, 2.4, 10).translate(0, 15.3, 0), gold), tint(new THREE.SphereGeometry(0.42, 12, 10).translate(0, 16.9, 0), gold), tint(new THREE.TorusGeometry(0.75, 0.07, 6, 18).translate(0, 17.1, 0), gold),
      ...[[1.8, 1.8], [-1.8, 1.8], [1.8, -1.8], [-1.8, -1.8]].map(([x, z]) => tint(new THREE.CylinderGeometry(0.25, 0.45, 1.5, 8).translate(x, 3.1, z), gold)),
    ];
  },
  // The black stone clock
  brno: () => [
    tint(new THREE.LatheGeometry([[0, 0], [2.5, 0], [2.5, 0.7], [2, 0.9], [1.95, 6], [2.1, 6.2], [1.85, 6.5], [1.6, 8.6], [1, 10.4], [0, 11.2]].map(([x, y]) => new THREE.Vector2(x, y)), 28).translate(0, 1, 0), 0x1a1c20),
    ...[2, 3.4, 4.8].map((y) => tint(new THREE.TorusGeometry(2, 0.07, 6, 28).rotateX(Math.PI / 2).translate(0, y + 1, 0), 0xb9a36a)),
  ],
  // Celtic cross between standing stones, for the oppidum above the town
  brezany: () => {
    const stone = 0x9a958a, dark = 0x7f7a70;
    return [
      box(1.1, 6.4, 0.8, 0, 4, 0, stone), box(3.4, 1, 0.8, 0, 5.6, 0, stone), tint(new THREE.TorusGeometry(1.25, 0.22, 8, 28).translate(0, 5.6, 0), dark), box(2.4, 0.9, 1.8, 0, 1.2, 0, dark),
      ...[0, 1, 2, 3, 4].map((i) => { const a = (i / 5) * Math.PI * 2, h = 2.2 + (i % 3) * 0.6; return tint(new THREE.CylinderGeometry(0.35, 0.62, h, 5).rotateY(i).translate(Math.sin(a) * 4, 1 + h / 2, Math.cos(a) * 4), i % 2 ? stone : dark); }),
    ];
  },
  // Winding wheel of a colliery
  ostrava: () => [
    ...[-1.2, 1.2].flatMap((z) => [-1, 1].map((s) => box(0.6, 9.4, 0.5, 0, 0, z, 0x3d4046).rotateZ(s * 0.42).translate(s * 1.9, 5, 0))), box(3, 0.6, 3.2, 0, 9.2, 0, 0x3d4046),
    tint(new THREE.TorusGeometry(3.4, 0.32, 8, 32).translate(0, 9.6, 0), 0xe2571f), ...[0, 1, 2, 3].map((i) => box(6.6, 0.2, 0.2, 0, 0, 0, 0xe2571f).rotateZ((i * Math.PI) / 4).translate(0, 9.6, 0)),
    tint(new THREE.CylinderGeometry(0.5, 0.5, 3, 12).rotateX(Math.PI / 2).translate(0, 9.6, 0), 0x2a2d33),
  ],
};
