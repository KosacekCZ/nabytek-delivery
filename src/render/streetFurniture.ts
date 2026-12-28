import * as THREE from 'three';
import type { City } from '../sim/city.ts';
import type { Track } from '../sim/track.ts';
import { instanced } from './city.ts';
import { banner, dry, type Site } from './environment.ts';
import { box, merge, tint } from './geo.ts';

const WOOD = 0xa8713c, IRON = 0x2f363c;

/** Park bench whose sitter looks along +z. */
export const bench = () => merge([
  ...[-0.12, 0.08, 0.28].map((z) => box(1.9, 0.07, 0.17, 0, 0.5, z, WOOD)), ...[0.72, 0.95].map((y) => box(1.9, 0.17, 0.06, 0, y, -0.28 - (y - 0.7) * 0.2, WOOD)),
  ...[-0.75, 0.75].flatMap((x) => [box(0.08, 0.5, 0.08, x, 0.25, 0.28, IRON), box(0.08, 1.05, 0.08, x, 0.52, -0.24, IRON), box(0.08, 0.06, 0.6, x, 0.44, 0.02, IRON), box(0.08, 0.05, 0.5, x, 0.75, 0, IRON)]),
]);
/** Round can with a lid on stilts. */
export const trashCan = () => merge([
  tint(new THREE.CylinderGeometry(0.31, 0.26, 0.85, 14).translate(0, 0.48, 0), 0x2f6b4a), tint(new THREE.CylinderGeometry(0.34, 0.34, 0.07, 14).translate(0, 0.9, 0), IRON), tint(new THREE.CylinderGeometry(0.24, 0.24, 0.03, 14).translate(0, 0.95, 0), 0x111417),
  tint(new THREE.CylinderGeometry(0.12, 0.36, 0.14, 14).translate(0, 1.2, 0), IRON), ...[-0.26, 0.26].map((x) => box(0.05, 0.3, 0.05, x, 1.02, 0, IRON)), box(0.3, 0.2, 0.03, 0, 0.6, 0.3, 0xf7f2e6),
]);

/** Shelter, 7 m wide and open to the road, which is towards +z. `ad` is the colour of the poster at its end. */
const shelter = (ad: number) => [
  box(7.4, 0.16, 2.3, 0, 2.75, 0.1, IRON), box(7.4, 0.22, 0.1, 0, 2.72, 1.26, 0xd42a2a), ...[-3.5, 0, 3.5].map((x) => box(0.12, 2.9, 0.12, x, 1.25, -0.9, IRON)), ...[-3.5, 3.5].map((x) => box(0.1, 2.9, 0.1, x, 1.25, 1, IRON)),
  box(7, 0.08, 0.08, 0, 0.35, -0.9, IRON), box(4.4, 0.09, 0.5, -0.8, 0.55, -0.55, WOOD), ...[-2.6, 1].map((x) => box(0.08, 0.6, 0.4, x, 0.25, -0.55, IRON)), box(0.16, 1.9, 1.3, 3.5, 1.4, 0.1, ad), box(0.2, 0.5, 0.9, 3.5, 1.7, 0.1, 0xf7f2e6),
  // Pole with the red board of a stop
  tint(new THREE.CylinderGeometry(0.06, 0.06, 3.6, 8).translate(-5, 1.5, 1), 0x8d979d), box(0.9, 0.62, 0.08, -5, 3, 1, 0xd42a2a), box(0.62, 0.2, 0.1, -5, 3.02, 1, 0xf7f2e6), box(0.6, 0.8, 0.06, -5, 1.6, 1, 0xf7f2e6),
];

/** The tram stops, in the gap between the pavement of an avenue and its houses. */
export function buildStops({ scene, theme, surface }: Site, city: City) {
  const parts: THREE.BufferGeometry[] = [], panes: THREE.BufferGeometry[] = [], bins: THREE.Matrix4[] = [], names = new Map<string, THREE.Mesh>();
  city.stops.forEach(({ street, along, side, name }, i) => {
    const p = city.at(street, along, side * (city.streets[street].wall + 1.5)), turn = city.heading(street, along) - (side * Math.PI) / 2, y = surface(p.x, p.z);
    const m = new THREE.Matrix4().makeRotationY(turn).setPosition(p.x, y, p.z);
    parts.push(...[...shelter([0x1d4f9c, 0xffc928, 0x14a08f][i % 3]), box(12, 0.5, 3.2, -0.6, -0.17, 0.1, 0xd6ccba)].map((g) => g.applyMatrix4(m)));
    panes.push(new THREE.BoxGeometry(7, 2, 0.05).translate(0, 1.5, -0.9).applyMatrix4(m), new THREE.BoxGeometry(0.05, 2, 1.7).translate(-3.5, 1.5, 0).applyMatrix4(m));
    bins.push(m.clone().multiply(new THREE.Matrix4().makeTranslation(4.6, 0.08, 0.6)));
    // Both sides of the street share a name.
    const known = names.get(name), sign = known ? known.clone() : banner(name, '#0c111d', '#ffffff', 4.6, 0.55, theme.lit);
    names.set(name, sign);
    sign.position.set(0, 3.12, 1.2).applyMatrix4(m);
    sign.rotation.y = turn;
    const board = box(4.8, 0.7, 0.1, 0, 3.12, 1.13, 0x0c111d).applyMatrix4(m);
    parts.push(board);
    scene.add(sign);
  });
  if (!parts.length) return;
  const mesh = new THREE.Mesh(merge(parts), new THREE.MeshLambertMaterial({ vertexColors: true }));
  mesh.castShadow = mesh.receiveShadow = true;
  scene.add(mesh, new THREE.Mesh(merge(panes), new THREE.MeshLambertMaterial({ color: 0xbfe0ea, transparent: true, opacity: 0.32, depthWrite: false })));
  instanced(scene, trashCan(), new THREE.MeshLambertMaterial({ vertexColors: true }), bins);
}

/** Benches and trash cans behind the barriers of a race track. */
export function buildTrackSeats(site: Site, track: Track) {
  const { scene, posters } = site, seats: THREE.Matrix4[] = [], bins: THREE.Matrix4[] = [];
  // Halfway between two street trees
  for (let s = 25.5, i = 0; s < track.length - 10; s += 46, i++) {
    const side = i % 2 ? 1 : -1, put = (to: THREE.Matrix4[], along: number) => {
      const { x, z, heading } = track.pose(along, side * 13);
      if (track.onRound(along, 6) || site.distance(x, z) < 12.4 || !dry(site, x, z, 3) || posters.near(x, z, 5)) return;
      to.push(new THREE.Matrix4().makeRotationY(heading - (side * Math.PI) / 2).setPosition(x, track.height(x, z) - 0.02, z));
    };
    put(seats, s);
    put(bins, s + 1.8);
  }
  for (const [geo, at] of [[bench(), seats], [trashCan(), bins]] as const) instanced(scene, geo, new THREE.MeshLambertMaterial({ vertexColors: true }), at);
}
