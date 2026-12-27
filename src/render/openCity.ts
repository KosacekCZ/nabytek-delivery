import * as THREE from 'three';
import { RAMP, STREET, type City } from '../sim/city.ts';
import { buildBlocks, buildLamps, buildLandmarks, Chunks, houseBuilder, instanced, plantTrees } from './city.ts';
import { banner, buildSky, buildTerrain, groundColor, type Road, type Site } from './environment.ts';
import { box, merge, Quads, random, tint } from './geo.ts';
import type { Theme } from './themes.ts';

const UP = new THREE.Vector3(0, 1, 0);
/** Heights of the flat layers above the terrain, lowest first. */
const LAYER = { block: 0, pavement: 0.03, road: 0.06, paint: 0.08 };
/** Distance of the house fronts from the centre of the street. */
const FRONT = STREET.wall + 0.8;

interface Lot { x: number; z: number; turn: number; w: number; d: number }

/** Builds the static open city. Returns a callback that animates the scenery. */
export function buildOpenCity(scene: THREE.Scene, city: City, theme: Theme) {
  const xs = city.nodes.map((p) => p.x), zs = city.nodes.map((p) => p.z);
  const [x0, x1, z0, z1] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
  const site: Site = {
    scene, track: outerStreets(city), theme, distance: city.distance, surface: (x, z) => city.height(x, z), ground: groundColor(theme),
    bounds: { x0, x1, z0, z1, cx: (x0 + x1) / 2, cz: (z0 + z1) / 2 },
  };
  scene.fog = new THREE.Fog(theme.sky.horizon, ...theme.fog);
  buildSky(site);
  buildTerrain(site);
  paveStreets(site, city);
  buildRamps(site, city);

  const before = scene.children.length, animate = buildLandmarks(site);
  const landmarks = scene.children.slice(before).filter((o) => o instanceof THREE.Group).map((o) => o.position);
  const r = random(city.map.id.length * 57 + 3), chunks = new Chunks(), house = houseBuilder(site, chunks, r);
  const lots = buildTerraces(site, city, house, r, landmarks);
  const trees = buildBlocks(site, house, r, (x, z) => landmarks.every((p) => Math.hypot(p.x - x, p.z - z) > 36));
  chunks.build(scene, theme);
  closeGaps(site, city, lots);
  for (const o of city.obstacles) if (o.kind === 'tree') trees.push({ x: o.x, z: o.z, size: 0.9 + r() * 0.5 });
  plantTrees(site, trees);
  city.obstacles.forEach((o) => { if (o.kind === 'fountain') buildFountain(site, o.x, o.z); });

  const poles = city.streets.flatMap((s, i) => [0.18, 0.42, 0.62, 0.85].map((share, k) => {
    const side = (i + k) % 2 ? 1 : -1, p = city.at(i, s.length * share, side * (STREET.wall + 0.1));
    return new THREE.Matrix4().makeRotationY(Math.atan2(s.tx, s.tz) + (side > 0 ? Math.PI : 0)).setPosition(p.x, city.height(p.x, p.z), p.z);
  }));
  buildLamps(scene, theme, poles);
  return animate;
}

/** The streets round the edge of the city as one closed road, for placing the skyline. */
function outerStreets(city: City): Road {
  const loop = [0];
  // Walk the outline: at each node take the leftmost way on.
  for (let from = -1, node = 0; loop.length < 200;) {
    const p = city.nodes[node], q = from < 0 ? { x: p.x - 1, z: p.z } : city.nodes[from], base = Math.atan2(q.z - p.z, q.x - p.x);
    const ways = city.exits[node].map((e) => (city.streets[e].a === node ? city.streets[e].b : city.streets[e].a)).filter((n) => n !== from)
      .map((n) => ({ n, turn: (Math.atan2(city.nodes[n].z - p.z, city.nodes[n].x - p.x) - base + Math.PI * 4) % (Math.PI * 2) }));
    const next = ways.sort((a, b) => a.turn - b.turn)[0].n;
    if (next === 0) break;
    loop.push(next);
    from = node;
    node = next;
  }
  const legs = loop.map((n, i) => {
    const a = city.nodes[n], b = city.nodes[loop[(i + 1) % loop.length]];
    return { a, b, length: Math.hypot(b.x - a.x, b.z - a.z) };
  });
  const length = legs.reduce((s, l) => s + l.length, 0);
  return {
    map: city.map, length, height: (x, z) => city.height(x, z),
    pose(s, d = 0) {
      let rest = ((s % length) + length) % length, i = 0;
      while (rest > legs[i].length) rest -= legs[i++].length;
      const { a, b, length: l } = legs[i], tx = (b.x - a.x) / l, tz = (b.z - a.z) / l;
      return { x: a.x + tx * rest + tz * d, z: a.z + tz * rest - tx * d, heading: Math.atan2(tx, tz) };
    },
  };
}

function paveStreets({ scene, theme }: Site, city: City) {
  const [base, light, dark] = theme.ground.map((c) => new THREE.Color(c)), white = new THREE.Color(0xf4f2ea), park = new THREE.Color(theme.park);
  const asphalt = new THREE.Color(theme.road), worn = asphalt.clone().multiplyScalar(0.93), kerb = new THREE.Color(0xe3dfd6);
  const layers = { block: new Quads(), pavement: new Quads(), road: new Quads(), paint: new Quads() };
  type Layer = keyof typeof layers;
  const lift = (layer: Layer, x: number, z: number) => new THREE.Vector3(x, city.height(x, z) + LAYER[layer], z);

  /** Strip of a street, fine enough to follow the terrain. */
  const strip = (layer: Layer, i: number, from: number, to: number, d0: number, d1: number, color: (row: number) => THREE.Color, step = 4) => {
    const rows = Math.max(1, Math.round((to - from) / step)), across = Math.max(1, Math.ceil((d1 - d0) / 4));
    for (let r = 0; r < rows; r++) for (let k = 0; k < across; k++) {
      const s0 = from + ((to - from) * r) / rows, s1 = from + ((to - from) * (r + 1)) / rows, e0 = d0 + ((d1 - d0) * k) / across, e1 = d0 + ((d1 - d0) * (k + 1)) / across;
      const at = (s: number, d: number) => { const p = city.at(i, s, d); return lift(layer, p.x, p.z); };
      layers[layer].add(at(s0, e0), at(s1, e0), at(s1, e1), at(s0, e1), color(r), UP);
    }
  };
  const disc = (layer: Layer, x: number, z: number, radius: number, color: THREE.Color) => {
    for (let k = 0; k < 20; k++) {
      const at = (a: number, r: number) => lift(layer, x + Math.sin(a) * r, z + Math.cos(a) * r), a = (k / 20) * Math.PI * 2, b = ((k + 1) / 20) * Math.PI * 2;
      layers[layer].add(at(a, radius), at(b, radius), at(b, 0), at(a, 0), color, UP);
    }
  };

  city.streets.forEach(({ length }, i) => {
    const { road, wall, trim } = STREET;
    strip('pavement', i, 0, length, -wall - 1.5, wall + 1.5, (r) => (r % 2 ? base : light));
    strip('road', i, 0, length, -road, road, (r) => (r % 3 ? asphalt : worn));
    for (const side of [1, -1]) {
      const pair = (a: number, b: number): [number, number] => (side > 0 ? [a, b] : [-b, -a]);
      strip('paint', i, trim - 2, length - trim + 2, ...pair(road - 0.1, road + 0.3), () => kerb);
      strip('paint', i, trim, length - trim, ...pair(road - 0.75, road - 0.55), () => white);
    }
    for (let s = trim + 5; s < length - trim - 6; s += 8) strip('paint', i, s, s + 3.6, -0.11, 0.11, () => white);
    // Zebra crossings at both ends
    for (const s of [trim, length - trim - 2.6]) for (let d = -road + 1.2; d < road - 1; d += 1.5) strip('paint', i, s, s + 2.6, d, d + 0.75, () => white);
  });
  for (const { x, z } of city.nodes) {
    disc('pavement', x, z, STREET.wall + 1.5, base);
    disc('road', x, z, STREET.road, asphalt);
  }

  for (const { kind, quad } of city.open) {
    const n = 36, at = (u: number, v: number) => {
      const [a, b, c, d] = quad, mix = (p: number, q: number, r: number, s: number) => (p * (1 - u) + q * u) * (1 - v) + (s * (1 - u) + r * u) * v;
      return lift('block', mix(a.x, b.x, c.x, d.x), mix(a.z, b.z, c.z, d.z));
    };
    const tones = kind === 'park' ? [park, park.clone().multiplyScalar(0.93)] : [light, dark];
    // The quad runs clockwise seen from above, so take v first.
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      layers.block.add(at(i / n, j / n), at(i / n, (j + 1) / n), at((i + 1) / n, (j + 1) / n), at((i + 1) / n, j / n), tones[(i + j) % 2], UP);
    }
  }
  Object.values(layers).forEach((quads, i) => {
    const mesh = new THREE.Mesh(quads.build(), new THREE.MeshLambertMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -i, polygonOffsetUnits: -i * 2 }));
    mesh.receiveShadow = true;
    scene.add(mesh);
  });
}

/** Wooden loading ramps with a chevron on the deck. */
function buildRamps({ scene }: Site, city: City) {
  const { length: l, halfWidth: w, height: h } = RAMP, parts: THREE.BufferGeometry[] = [];
  const side = new THREE.Shape([new THREE.Vector2(-l / 2, 0), new THREE.Vector2(l / 2, 0), new THREE.Vector2(l / 2, h), new THREE.Vector2(-l / 2, 0.02)]);
  const slope = Math.atan2(h, l), deck = Math.hypot(h, l);
  const solid = () => tint(new THREE.ExtrudeGeometry(side, { depth: w * 2, bevelEnabled: false }).translate(0, 0, -w).rotateY(-Math.PI / 2), 0xb98350);
  const onDeck = (g: THREE.BufferGeometry, along: number) => g.translate(0, 0.03, along).rotateX(-slope).translate(0, h / 2, 0);
  const one = merge([
    solid(),
    ...[-1, 1].map((s) => onDeck(box(0.25, 0.06, deck, s * (w - 0.15), 0, 0, 0xf7f2e6), 0)),
    ...[-2.6, 0, 2.6].flatMap((z) => [-1, 1].map((s) => onDeck(tint(new THREE.BoxGeometry(2.1, 0.05, 0.6).rotateY(s * 0.6).translate(s * 0.78, 0, 0), 0xffc928), z))),
  ]);
  const m = new THREE.Matrix4();
  for (const r of city.ramps) parts.push(one.clone().applyMatrix4(m.makeRotationY(r.heading).setPosition(r.x, city.height(r.x, r.z) + 0.04, r.z)));
  const mesh = new THREE.Mesh(merge(parts), new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
  mesh.castShadow = mesh.receiveShadow = true;
  scene.add(mesh);
}

function buildTerraces({ theme }: Site, city: City, house: ReturnType<typeof houseBuilder>, r: () => number, landmarks: THREE.Vector3[]) {
  const [low, high] = theme.buildings.floors, lots: Lot[] = [];
  const corners = ({ x, z, turn, w, d }: Lot) => {
    const c = Math.cos(turn), s = Math.sin(turn);
    return [[0.5, 0.5], [-0.5, 0.5], [-0.5, -0.5], [0.5, -0.5]].map(([u, v]) => ({ x: x + u * w * c + v * d * s, z: z - u * w * s + v * d * c }));
  };
  const overlap = (a: Lot, b: Lot) => {
    if (Math.hypot(a.x - b.x, a.z - b.z) > 24) return false;
    const p = corners(a), q = corners(b);
    return [a.turn, a.turn + Math.PI / 2, b.turn, b.turn + Math.PI / 2].every((t) => {
      const ax = Math.cos(t), az = -Math.sin(t), P = p.map((v) => v.x * ax + v.z * az), Q = q.map((v) => v.x * ax + v.z * az);
      return Math.min(...P) < Math.max(...Q) - 0.1 && Math.min(...Q) < Math.max(...P) - 0.1;
    });
  };
  const fits = (lot: Lot) => {
    const p = corners(lot), points = [...p, ...p.map((a, i) => ({ x: (a.x + p[(i + 1) % 4].x) / 2, z: (a.z + p[(i + 1) % 4].z) / 2 }))];
    return points.every((q) => city.distance(q.x, q.z) > FRONT - 0.15) && landmarks.every((l) => Math.hypot(l.x - lot.x, l.z - lot.z) > 24) && !lots.some((o) => overlap(o, lot));
  };
  city.streets.forEach((street, i) => {
    for (const side of [1, -1]) for (let s = 0; s < street.length;) {
      const left = street.length - s;
      let placed = false;
      for (const w of [10 + r() * 7, 8, 5.5]) {
        if (w > left + 2) continue;
        const d = 10 + r() * 3, p = city.at(i, s + w / 2, side * (FRONT + d / 2));
        const lot = { ...p, turn: Math.atan2(street.tx, street.tz) + (side > 0 ? -Math.PI / 2 : Math.PI / 2), w, d };
        if (!fits(lot)) continue;
        lots.push(lot);
        house(lot.x, lot.z, lot.turn, w - 0.1, d, low + Math.floor(r() * (high - low + 1)), true);
        s += w;
        placed = true;
        break;
      }
      if (!placed) s += 1;
    }
  });
  return lots;
}

/** Garden hedges wherever a street has no house to stop at. */
function closeGaps({ scene }: Site, city: City, lots: Lot[]) {
  const at: THREE.Matrix4[] = [], step = 2;
  const built = (x: number, z: number) => lots.some((l) => {
    const dx = x - l.x, dz = z - l.z, c = Math.cos(l.turn), s = Math.sin(l.turn);
    return Math.abs(dx * c - dz * s) < l.w / 2 + 0.1 && Math.abs(dx * s + dz * c) < l.d / 2;
  });
  city.streets.forEach((street, i) => {
    for (const side of [1, -1]) for (let s = -STREET.wall; s < street.length + STREET.wall; s += step) {
      const p = city.at(i, s + step / 2, side * (STREET.wall + 0.3)), q = city.at(i, s + step / 2, side * (FRONT + 1.5));
      if (city.distance(p.x, p.z) < STREET.wall + 0.1 || built(q.x, q.z)) continue;
      at.push(new THREE.Matrix4().makeRotationY(Math.atan2(street.tx, street.tz)).setPosition(p.x, city.height(p.x, p.z), p.z));
    }
  });
  // Round the outer corners, where the streets end in an arc
  for (const [i, exits] of city.exits.entries()) {
    if (exits.length > 2) continue;
    const { x, z } = city.nodes[i], radius = STREET.wall + 0.3;
    for (let k = 0; k < 38; k++) {
      const a = (k / 38) * Math.PI * 2, px = x + Math.sin(a) * radius, pz = z + Math.cos(a) * radius;
      if (city.distance(px, pz) > STREET.wall + 0.25) at.push(new THREE.Matrix4().makeRotationY(a + Math.PI / 2).setPosition(px, city.height(px, pz), pz));
    }
  }
  instanced(scene, merge([box(0.7, 1.5, step + 0.15, 0, 0.7, 0, 0x4f7f3c), box(0.5, 0.25, step + 0.15, 0, 1.52, 0, 0x639a49)]), new THREE.MeshLambertMaterial({ vertexColors: true }), at);
}

function buildFountain({ scene, surface, theme }: Site, x: number, z: number) {
  const g = new THREE.Group(), stone = 0xd9d2c3;
  const solid = new THREE.Mesh(merge([
    tint(new THREE.CylinderGeometry(5.2, 5.4, 1, 28, 1, true).translate(0, 0.5, 0), stone), tint(new THREE.RingGeometry(4.6, 5.25, 28).rotateX(-Math.PI / 2).translate(0, 1, 0), 0xf0ebdf),
    tint(new THREE.CylinderGeometry(0.7, 1.1, 3.2, 12).translate(0, 1.6, 0), stone), tint(new THREE.CylinderGeometry(2.1, 0.8, 0.6, 20).translate(0, 3.2, 0), stone),
    // An oversized armchair on top: this is a furniture town.
    box(2.2, 0.7, 2, 0, 4.1, 0, 0x1d4f9c), box(2.2, 1.7, 0.55, 0, 5, -0.75, 0x1d4f9c), box(0.5, 1.2, 2, 1, 4.5, 0, 0x2a62b8), box(0.5, 1.2, 2, -1, 4.5, 0, 0x2a62b8), box(1.4, 0.3, 1.4, 0, 4.6, 0.2, 0xf7f2e6),
  ]), new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
  const water = new THREE.Mesh(new THREE.CircleGeometry(4.7, 28).rotateX(-Math.PI / 2).translate(0, 0.75, 0), new THREE.MeshLambertMaterial({ color: 0x58b7d8 }));
  const sign = banner('NÁBYTEK.CZ', '#0c111d', '#ffffff', 5, 1, theme.night);
  sign.position.set(0, 1.9, 1.15);
  solid.castShadow = solid.receiveShadow = true;
  g.add(solid, water, sign);
  g.position.set(x, surface(x, z) - 0.05, z);
  scene.add(g);
}
