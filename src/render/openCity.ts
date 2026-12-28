import * as THREE from 'three';
import { RAMP, STREET, type City } from '../sim/city.ts';
import { buildBlocks, buildLandmarks, Chunks, houseBuilder, instanced, plantTrees, type Tree } from './city.ts';
import { banner, buildSky, buildTerrain, dry, groundColor, type Road, type Site } from './environment.ts';
import { box, cobbleTexture, merge, Quads, random, tint } from './geo.ts';
import { Posters } from './posters.ts';
import { buildIslands } from './roundabout.ts';
import type { Theme } from './themes.ts';
import { hangWires, layRails } from './trams.ts';
import { buildBridge, buildRiver, riverBed } from './water.ts';
import { asRoad } from './weather.ts';

const UP = new THREE.Vector3(0, 1, 0);
/** Heights of the flat layers above the terrain, lowest first. */
const LAYER = { block: 0, pavement: 0.03, cobble: 0.045, road: 0.06, paint: 0.08, rail: 0.09 };
/** Distance of the house fronts from the centre of an ordinary street, and from the edge of any. */
const FRONT = STREET.wall + 0.8, GAP = 0.8;
/** Houses on an avenue stand behind a row of trees. */
const GARDEN = 5;

interface Lot { x: number; z: number; turn: number; w: number; d: number }

/** Builds the static open city. Returns a callback that animates the scenery. */
export function buildOpenCity(scene: THREE.Scene, city: City, theme: Theme) {
  const all = city.streets.flatMap((s) => s.points), xs = all.map((p) => p.x), zs = all.map((p) => p.z);
  const [x0, x1, z0, z1] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
  const { river } = city.layout;
  const site: Site = {
    scene, track: outerStreets(city), theme, distance: city.distance, river, surface: (x, z) => city.height(x, z) + (river ? riverBed(river.bank(x, z)) : 0), ground: groundColor(theme),
    posters: new Posters(), bounds: { x0, x1, z0, z1, cx: (x0 + x1) / 2, cz: (z0 + z1) / 2 },
  };
  scene.fog = new THREE.Fog(theme.sky.horizon, ...theme.fog);
  buildSky(site);
  buildTerrain(site);
  buildRiver(site);
  paveStreets(site, city);
  city.streets.forEach(({ length, wall, kind }, i) => buildBridge(site, length, (s, d) => ({ ...city.at(i, s, d), heading: city.heading(i, s) }), wall + 0.9, kind === 'lane'));
  for (const r of new Set(city.rounds.map((o) => o.island))) buildIslands(site, city.rounds.filter((o) => o.island === r), r);
  buildRamps(site, city);

  const before = scene.children.length, animate = buildLandmarks(site);
  const landmarks = scene.children.slice(before).filter((o) => o instanceof THREE.Group).map((o) => o.position);
  const r = random(city.map.id.length * 57 + 3), chunks = new Chunks(), house = houseBuilder(site, chunks, r);
  const lots = buildTerraces(site, city, house, r, landmarks), avenue = avenueTrees(site, city, lots);
  const trees = buildBlocks(site, house, r, (x, z) => landmarks.every((p) => Math.hypot(p.x - x, p.z - z) > 36));
  chunks.build(scene, theme);
  closeGaps(site, city, lots);
  for (const o of city.obstacles) if (o.kind === 'tree') trees.push({ x: o.x, z: o.z, size: 0.9 + r() * 0.5 });
  plantTrees(site, [...trees, ...avenue]);
  city.obstacles.forEach((o) => { if (o.kind === 'fountain') buildFountain(site, o.x, o.z); });
  buildSolids(site, city);
  if (city.tram) hangWires(scene, city);
  site.posters.build(scene, theme);
  return animate;
}

/** The streets round the edge of the city as one closed road, for placing the skyline. */
function outerStreets(city: City): Road {
  const line: { x: number; z: number }[] = [], first = city.nodes.reduce((m, p, i) => (p.x < city.nodes[m].x ? i : m), 0);
  // Walk the outline from the westernmost corner: at each node take the leftmost way on.
  for (let node = first, back = -Math.PI / 2, k = 0; k < 200; k++) {
    const ways = city.exits[node].map((i) => {
      const s = city.streets[i], along = s.a === node, points = along ? s.points : [...s.points].reverse(), q = points[1], p = points[0];
      return { points, to: along ? s.b : s.a, turn: (back - Math.atan2(q.x - p.x, q.z - p.z) + Math.PI * 6) % (Math.PI * 2) };
    }).filter((w) => w.turn > 0.05 && w.turn < Math.PI * 2 - 0.05);
    const next = ways.sort((a, b) => a.turn - b.turn)[0], [p, q] = next.points.slice(-2);
    line.push(...next.points.slice(0, -1));
    back = Math.atan2(p.x - q.x, p.z - q.z);
    node = next.to;
    if (node === first) break;
  }
  const legs = line.map((a, i) => {
    const b = line[(i + 1) % line.length];
    return { a, b, length: Math.hypot(b.x - a.x, b.z - a.z) };
  });
  const length = legs.reduce((s, l) => s + l.length, 0);
  return {
    map: city.map, length, height: (x, z) => city.height(x, z),
    pose(s, d = 0) {
      let rest = ((s % length) + length) % length, i = 0;
      while (rest > legs[i].length && i < legs.length - 1) rest -= legs[i++].length;
      const { a, b, length: l } = legs[i], tx = (b.x - a.x) / l, tz = (b.z - a.z) / l;
      return { x: a.x + tx * rest + tz * d, z: a.z + tz * rest - tx * d, heading: Math.atan2(tx, tz) };
    },
  };
}

function paveStreets({ scene, theme }: Site, city: City) {
  const [base, light, dark] = theme.ground.map((c) => new THREE.Color(c)), white = new THREE.Color(0xf4f2ea), park = new THREE.Color(theme.park);
  const asphalt = new THREE.Color(theme.road), worn = asphalt.clone().multiplyScalar(0.93), kerb = new THREE.Color(0xe3dfd6);
  const rail = new THREE.Color(0x3c4046), track = asphalt.clone().lerp(new THREE.Color(0xb7a98f), 0.35), stones = [0xc9b796, 0xbfad8d].map((c) => new THREE.Color(c));
  const layers = { block: new Quads(), pavement: new Quads(), cobble: new Quads(), road: new Quads(), paint: new Quads(), rail: new Quads() };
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
  /** Flat ring, or a disc if `inner` is 0. */
  const disc = (layer: Layer, x: number, z: number, radius: number, color: THREE.Color, inner = 0) => {
    const n = radius > 18 ? 40 : 20, rows = Math.max(1, Math.round((radius - inner) / 5));
    for (let j = 0; j < rows; j++) for (let k = 0; k < n; k++) {
      const at = (a: number, r: number) => lift(layer, x + Math.sin(a) * r, z + Math.cos(a) * r), a = (k / n) * Math.PI * 2, b = ((k + 1) / n) * Math.PI * 2;
      const r0 = inner + ((radius - inner) * j) / rows, r1 = inner + ((radius - inner) * (j + 1)) / rows;
      layers[layer].add(at(a, r1), at(b, r1), at(b, r0), at(a, r0), color, UP);
    }
  };

  city.streets.forEach(({ length, road, wall, trim: [t0, t1], kind }, i) => {
    strip('pavement', i, 0, length, -wall - 1.5, wall + 1.5, (r) => (r % 2 ? base : light));
    if (kind === 'lane') strip('cobble', i, 0, length, -road, road, (r) => stones[r % 2]);
    else strip('road', i, 0, length, -road, road, (r) => (r % 3 ? asphalt : worn));
    for (const side of [1, -1]) {
      const pair = (a: number, b: number): [number, number] => (side > 0 ? [a, b] : [-b, -a]);
      strip('paint', i, t0 - 2, length - t1 + 2, ...pair(road - 0.1, road + 0.3), () => kerb);
      if (kind === 'lane') continue;
      strip('paint', i, t0, length - t1, ...pair(road - 0.75, road - 0.55), () => white);
      if (kind !== 'avenue') continue;
      // Tram track, and a line between it and the cars
      strip('paint', i, t0, length - t1, ...pair(2.75, 2.95), () => white);
    }
    const tram = city.tram?.streets.has(i);
    if (tram) {
      // The line itself is laid below. Cars keep off it.
      if (kind === 'street') for (const d of [-1.6, 1.5]) strip('paint', i, t0, length - t1, d, d + 0.1, () => white);
    } else if (kind === 'avenue') {
      strip('road', i, t0 - 4, length - t1 + 4, -2.6, 2.6, () => track);
      for (const d of [-1.95, -0.75, 0.65, 1.85]) strip('rail', i, t0 - 4, length - t1 + 4, d, d + 0.12, () => rail);
    } else if (kind === 'street') for (let s = t0 + 5; s < length - t1 - 6; s += 8) strip('paint', i, s, s + 3.6, -0.11, 0.11, () => white);
    if (kind === 'lane') return;
    // Zebra crossings at both ends
    for (const s of [t0, length - t1 - 2.6]) for (let d = -road + 1.2; d < road - 1; d += 1.5) strip('paint', i, s, s + 2.6, d, d + 0.75, () => white);
  });
  city.nodes.forEach(({ x, z }, i) => {
    const met = city.exits[i].map((e) => city.streets[e]), wall = Math.max(...met.map((s) => s.wall)), round = city.roundAt[i];
    if (round) {
      disc('pavement', x, z, round.r + STREET.wall + 1.5, base);
      disc('road', x, z, round.r + STREET.road, asphalt);
      disc('paint', x, z, round.island + 0.8, white, round.island + 0.5);
      return;
    }
    disc('pavement', x, z, wall + 1.5, base);
    if (met.every((s) => s.kind === 'lane')) disc('cobble', x, z, met[0].road, stones[0]);
    else disc('road', x, z, Math.max(...met.filter((s) => s.kind !== 'lane').map((s) => s.road)), asphalt);
  });

  if (city.tram) layRails(city, layers.rail, layers.paint, track, { rail: LAYER.rail, bed: LAYER.road + 0.01 });

  for (const { kind, quad } of city.open) {
    const n = 36, at = (u: number, v: number) => {
      const [a, b, c, d] = quad, mix = (p: number, q: number, r: number, s: number) => (p * (1 - u) + q * u) * (1 - v) + (s * (1 - u) + r * u) * v;
      return lift('block', mix(a.x, b.x, c.x, d.x), mix(a.z, b.z, c.z, d.z));
    };
    const tones = kind === 'park' ? [park, park.clone().multiplyScalar(0.93)] : kind === 'yard' ? [0x8b8a86, 0x82817d].map((c) => new THREE.Color(c)) : [light, dark];
    // The quad runs clockwise seen from above, so take v first.
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      layers.block.add(at(i / n, j / n), at(i / n, (j + 1) / n), at((i + 1) / n, (j + 1) / n), at((i + 1) / n, j / n), tones[(i + j) % 2], UP);
    }
  }
  Object.entries(layers).forEach(([name, quads], i) => {
    const geo = quads.build(), pos = geo.attributes.position;
    if (!pos.count) return;
    const map = name === 'cobble' ? cobbleTexture() : null;
    // Laid out by place on the map, so that streets and junctions match.
    if (map) geo.setAttribute('uv', new THREE.Float32BufferAttribute(Array.from({ length: pos.count }, (_, k) => [pos.getX(k) / 5, pos.getZ(k) / 5]).flat(), 2));
    const material = new THREE.MeshLambertMaterial({ map, vertexColors: true, polygonOffset: true, polygonOffsetFactor: -i, polygonOffsetUnits: -i * 2 });
    const mesh = new THREE.Mesh(geo, name === 'block' || name === 'pavement' ? material : asRoad(material));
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

function buildTerraces(site: Site, city: City, house: ReturnType<typeof houseBuilder>, r: () => number, landmarks: THREE.Vector3[]) {
  const [low, high] = site.theme.buildings.floors, lots: Lot[] = [];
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
    return points.every((q) => city.distance(q.x, q.z) > FRONT - 0.2 && dry(site, q.x, q.z, 9)) && landmarks.every((l) => Math.hypot(l.x - lot.x, l.z - lot.z) > 24) && !lots.some((o) => overlap(o, lot));
  };
  city.streets.forEach(({ length, wall, kind }, i) => {
    const back = wall + GAP + (kind === 'avenue' ? GARDEN : 0), tall = kind === 'avenue' ? 1 : 0;
    for (const side of [1, -1]) for (let s = 0; s < length;) {
      const left = length - s;
      let placed = false;
      for (const w of [10 + r() * 7, 8, 5.5]) {
        if (w > left + 2) continue;
        const turn = city.heading(i, s + w / 2), bend = Math.abs(Math.sin(city.heading(i, s) - city.heading(i, s + w))), d = 10 + r() * 3;
        // On a bend the middle of a straight front would come too close.
        const p = city.at(i, s + w / 2, side * (back + (bend * w) / 7 + d / 2)), lot = { ...p, turn: turn + (side > 0 ? -Math.PI / 2 : Math.PI / 2), w, d };
        if (!fits(lot)) continue;
        lots.push(lot);
        house(lot.x, lot.z, lot.turn, w - 0.1, d, low + tall + Math.floor(r() * (high - low + 1 - (kind === 'lane' ? 1 : 0))), true);
        s += w;
        placed = true;
        break;
      }
      if (!placed) s += 1;
    }
  });
  // Round the roundabouts
  for (const o of city.rounds) for (let a = 0; a < Math.PI * 2; a += 0.06) {
    const w = 8, d = 10, reach = o.r + FRONT + 0.5 + d / 2, lot = { x: o.x + Math.sin(a) * reach, z: o.z + Math.cos(a) * reach, turn: a + Math.PI, w, d };
    if (!fits(lot)) continue;
    lots.push(lot);
    house(lot.x, lot.z, lot.turn, w - 0.1, d, high, true);
  }
  return lots;
}

/** Trees between an avenue and its houses. */
function avenueTrees(site: Site, city: City, lots: Lot[]) {
  const trees: Tree[] = [];
  city.streets.forEach(({ kind, length, wall }, i) => {
    if (kind !== 'avenue') return;
    for (const side of [1, -1]) for (let s = 16; s < length - 12; s += 13) {
      const p = city.at(i, s, side * (wall + 3));
      if (city.distance(p.x, p.z) < STREET.wall + 2 || !dry(site, p.x, p.z, 4) || site.posters.near(p.x, p.z, 11) || lots.some((l) => Math.hypot(l.x - p.x, l.z - p.z) < l.d / 2 + 1)) continue;
      trees.push({ ...p, size: 0.8 + ((s * 7 + i) % 5) * 0.06 });
    }
  });
  return trees;
}

/** Garden hedges wherever a street has no house to stop at, and a stone parapet by the river. */
function closeGaps(site: Site, city: City, lots: Lot[]) {
  const { scene } = site, hedge: THREE.Matrix4[] = [], parapet: THREE.Matrix4[] = [], step = 2;
  const built = (x: number, z: number) => lots.some((l) => {
    const dx = x - l.x, dz = z - l.z, c = Math.cos(l.turn), s = Math.sin(l.turn);
    return Math.abs(dx * c - dz * s) < l.w / 2 + 0.1 && Math.abs(dx * s + dz * c) < l.d / 2;
  });
  const put = (x: number, z: number, turn: number) => (dry(site, x, z, 22) ? hedge : parapet).push(new THREE.Matrix4().makeRotationY(turn).setPosition(x, city.height(x, z), z));
  city.streets.forEach(({ length, wall }, i) => {
    for (const side of [1, -1]) for (let s = 0; s < length; s += step) {
      const p = city.at(i, s + step / 2, side * (wall + 0.3)), q = city.at(i, s + step / 2, side * (wall + GAP + 1.5));
      if (city.distance(p.x, p.z) < STREET.wall + 0.1 || built(q.x, q.z)) continue;
      put(p.x, p.z, city.heading(i, s + step / 2));
    }
  });
  // Round the outsides of junctions and roundabouts
  city.nodes.forEach(({ x, z }, i) => {
    const radius = 0.3 + (city.roundAt[i] ? city.roundAt[i]!.r + STREET.wall : Math.max(...city.exits[i].map((e) => city.streets[e].wall))), n = Math.ceil((radius * Math.PI * 2) / step);
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2, px = x + Math.sin(a) * radius, pz = z + Math.cos(a) * radius;
      if (city.distance(px, pz) > STREET.wall + 0.2 && !built(x + Math.sin(a) * (radius + 2), z + Math.cos(a) * (radius + 2))) put(px, pz, a + Math.PI / 2);
    }
  });
  const material = () => new THREE.MeshLambertMaterial({ vertexColors: true });
  instanced(scene, merge([box(0.7, 1.5, step + 0.15, 0, 0.7, 0, 0x4f7f3c), box(0.5, 0.25, step + 0.15, 0, 1.52, 0, 0x639a49)]), material(), hedge);
  instanced(scene, merge([box(0.55, 1.1, step + 0.15, 0, 0.5, 0, 0xc9bda4), box(0.8, 0.2, step + 0.15, 0, 1.12, 0, 0xe2d8c2)]), material(), parapet);
}

/** Tanks in the works yards, and the cathedral on its square. */
function buildSolids({ scene, theme }: Site, city: City) {
  const parts: THREE.BufferGeometry[] = [], m = new THREE.Matrix4();
  for (const [i, o] of city.obstacles.entries()) {
    const geo = o.kind === 'tank' ? tank(o.r, i) : o.kind === 'church' ? church() : [];
    m.makeTranslation(o.x, city.height(o.x, o.z) - 0.1, o.z);
    parts.push(...geo.map((g) => g.applyMatrix4(m)));
  }
  if (!parts.length) return;
  const mesh = new THREE.Mesh(merge(parts), new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
  if (theme.night) mesh.material.color.setRGB(1.7, 1.45, 1.15);
  mesh.castShadow = mesh.receiveShadow = true;
  scene.add(mesh);
}

const tank = (r: number, i: number) => {
  const h = 6 + (i % 3) * 2.5, color = [0xd6dade, 0x9a4a2c, 0xc8ccc9, 0xe0a93a][i % 4];
  return [
    tint(new THREE.CylinderGeometry(r, r, h + 1, 20).translate(0, h / 2 - 0.5, 0), color), tint(new THREE.SphereGeometry(r, 20, 6, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.35, 1).translate(0, h, 0), color),
    ...[0.3, 0.65].map((y) => tint(new THREE.CylinderGeometry(r + 0.08, r + 0.08, 0.35, 20).translate(0, h * y, 0), 0x3d4046)), box(0.5, h, 0.25, 0, h / 2, r + 0.1, 0x2a2d33),
  ];
};

/** Twin spires and a tall nave, inside a round plinth. */
function church() {
  const stone = 0xb3a48d, slate = 0x43534f, light = 0xc9bca6;
  const roof = (w: number, d: number, h: number, y: number) => tint(new THREE.ExtrudeGeometry(new THREE.Shape([new THREE.Vector2(-w / 2, 0), new THREE.Vector2(w / 2, 0), new THREE.Vector2(0, h)]), { depth: d, bevelEnabled: false }).translate(0, y, -d / 2), slate);
  const tower = (x: number) => [
    box(5, 30, 5, x, 15, 8, stone), box(5.6, 0.7, 5.6, x, 30, 8, light), box(5.4, 0.5, 5.4, x, 18, 8, light), tint(new THREE.ConeGeometry(3.4, 24, 4).rotateY(Math.PI / 4).translate(x, 42, 8), slate),
    ...[[1, 1], [1, -1], [-1, 1], [-1, -1]].map(([a, b]) => tint(new THREE.ConeGeometry(0.7, 6, 4).translate(x + a * 2.2, 33, 8 + b * 2.2), slate)), box(1.2, 5, 5.2, x, 24, 8, 0x2c3036), box(5.2, 5, 1.2, x, 24, 8, 0x2c3036),
  ];
  return [
    tint(new THREE.CylinderGeometry(15, 15, 2.4, 36).translate(0, -0.3, 0), light), tint(new THREE.CylinderGeometry(14, 14, 0.5, 36).translate(0, 1.1, 0), 0xddd2bd),
    box(11, 15, 18, 0, 8, -2, stone), roof(12, 18, 9, 15.5).translate(0, 0, -2), box(4, 9, 0.4, 0, 5.5, 10.6, 0x4a3226), tint(new THREE.CylinderGeometry(1.7, 1.7, 0.4, 20).rotateX(Math.PI / 2).translate(0, 14, 7.2), 0x5d86a6),
    ...[-7, -3, 1].flatMap((z) => [1, -1].flatMap((s) => [box(1.4, 11, 1, s * 6.2, 6.5, z, light), box(0.2, 7, 1.6, s * 5.6, 9, z + 2, 0x35506a)])), box(4.6, 12, 4, 0, 7, 8, stone), ...tower(-4.4), ...tower(4.4),
    tint(new THREE.ConeGeometry(1.3, 14, 6).translate(0, 30, -3), slate),
  ];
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
