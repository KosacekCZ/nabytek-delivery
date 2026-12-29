import * as THREE from 'three';
import { TRACK } from '../sim/config.ts';
import { anchor, dry, parkiness, type Site } from './environment.ts';
import { buildTown } from './brezany.ts';
import { box, merge, random, tint } from './geo.ts';
import { buildSights, overlap, trackSights } from './sightLots.ts';
import type { Theme } from './themes.ts';

export const FLOOR = 3.3, BAY = 3.2, TILE = 4, CHUNK = 170;
/** Nothing solid may stand closer to the centreline than this. */
const CLEAR = TRACK.wall + 5;

/** Four by four windows with a lit version for dusk. Walls stay white so vertex colours can tint them. */
function facadeTextures(style: Theme['buildings']['window']) {
  const size = 512, cell = size / TILE, r = random(style.length * 7);
  const make = () => {
    const c = document.createElement('canvas');
    c.width = c.height = size;
    return { c, g: c.getContext('2d')! };
  };
  const day = make(), lit = make();
  day.g.fillStyle = '#fff';
  day.g.fillRect(0, 0, size, size);
  lit.g.fillStyle = '#000';
  lit.g.fillRect(0, 0, size, size);
  if (style === 'brick') {
    for (let y = 0; y < size; y += 8) for (let x = (y / 8) % 2 ? -10 : 0; x < size; x += 20) {
      day.g.fillStyle = `rgba(30,10,0,${0.05 + r() * 0.12})`;
      day.g.fillRect(x + 1, y + 1, 18, 6);
    }
  }
  for (let i = 0; i < TILE; i++) for (let j = 0; j < TILE; j++) {
    const x = i * cell, y = j * cell, band = style === 'band';
    const [wx, wy, ww, wh] = band ? [4, 36, cell - 8, 52] : style === 'brick' ? [36, 28, 56, 66] : [38, 24, 52, 74];
    if (!band) {
      day.g.fillStyle = style === 'brick' ? '#e8d9c8' : '#fffdf6';
      day.g.fillRect(x + wx - 7, y + wy - 7, ww + 14, wh + 14);
      day.g.fillStyle = 'rgba(0,0,0,.22)';
      day.g.fillRect(x + wx - 9, y + wy + wh + 7, ww + 18, 5);
    }
    const sky = day.g.createLinearGradient(0, y + wy, 0, y + wy + wh);
    sky.addColorStop(0, '#6d8ea6'); sky.addColorStop(1, '#2c3f50');
    day.g.fillStyle = sky;
    day.g.fillRect(x + wx, y + wy, ww, wh);
    day.g.fillStyle = band ? '#dfe3e4' : '#fffdf6';
    for (const f of band ? [0.33, 0.67] : [0.5]) day.g.fillRect(x + wx + ww * f - 2, y + wy, 4, wh);
    if (!band) day.g.fillRect(x + wx, y + wy + wh * 0.36, ww, 4);
    if (r() < 0.45) {
      lit.g.fillStyle = ['#ffcf7a', '#ffdf9e', '#ffb95a'][Math.floor(r() * 3)];
      lit.g.fillRect(x + wx, y + wy, ww, wh);
    }
    if (style === 'framed' && j === TILE - 1) {
      day.g.fillStyle = 'rgba(0,0,0,.12)';
      day.g.fillRect(x, y + cell - 6, cell, 6);
    }
  }
  return [day.c, lit.c].map((c) => {
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 4;
    return t;
  });
}

/** Collects geometry by map square, so what is off screen or far away can be skipped. */
export class Chunks {
  private walls = new Map<string, THREE.BufferGeometry[]>();
  private solids = new Map<string, THREE.BufferGeometry[]>();
  private lights = new Map<string, THREE.BufferGeometry[]>();
  private static add(to: Map<string, THREE.BufferGeometry[]>, m: THREE.Matrix4, geos: THREE.BufferGeometry[]) {
    const key = `${Math.floor(m.elements[12] / CHUNK)},${Math.floor(m.elements[14] / CHUNK)}`;
    if (!to.has(key)) to.set(key, []);
    to.get(key)!.push(...geos.map((g) => g.applyMatrix4(m)));
  }

  solid(m: THREE.Matrix4, geos: THREE.BufferGeometry[]) {
    Chunks.add(this.solids, m, geos);
  }

  /** Like `solid`, but shines by itself. */
  light(m: THREE.Matrix4, geos: THREE.BufferGeometry[]) {
    Chunks.add(this.lights, m, geos);
  }

  /** Box with windows on all four sides. Origin at ground level in the middle. */
  facade(m: THREE.Matrix4, w: number, d: number, floors: number, base: number, color: number) {
    const h = floors * FLOOR, geo = new THREE.BoxGeometry(w, h + 3, d).translate(0, base + h / 2 - 1.5, 0).toNonIndexed();
    const uv = geo.attributes.uv, pos = geo.attributes.position, nor = geo.attributes.normal, c = new THREE.Color(color), col = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      c.toArray(col, i * 3);
      const across = Math.abs(nor.getX(i)) > 0.5 ? d : w, bays = Math.max(1, Math.round(across / BAY));
      // The top and bottom faces sample one spot of bare wall.
      if (Math.abs(nor.getY(i)) > 0.5) uv.setXY(i, 0.01, 0.01);
      else uv.setXY(i, (uv.getX(i) * bays) / TILE, (pos.getY(i) - base) / FLOOR / TILE);
    }
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    Chunks.add(this.walls, m, [geo]);
  }

  /** Walls with windows round any outline, whose corners run so that the outside is on their right. */
  outline(m: THREE.Matrix4, corners: [x: number, z: number][], floors: number, color: number) {
    const pos: number[] = [], nor: number[] = [], uv: number[] = [], top = floors * FLOOR, foot = -1.5;
    corners.forEach(([ax, az], i) => {
      const [bx, bz] = corners[(i + 1) % corners.length], l = Math.hypot(bx - ax, bz - az), bays = l < 2 ? 0.02 : Math.max(1, Math.round(l / BAY)) / TILE;
      for (const [x, y, z, u] of [[ax, foot, az, 0], [bx, top, bz, bays], [bx, foot, bz, bays], [ax, foot, az, 0], [ax, top, az, 0], [bx, top, bz, bays]]) {
        pos.push(x, y, z);
        nor.push((bz - az) / l, 0, (ax - bx) / l);
        uv.push(u, y / FLOOR / TILE);
      }
    });
    const geo = new THREE.BufferGeometry(), c = new THREE.Color(color);
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(corners.flatMap(() => Array.from({ length: 6 }, () => c.toArray()).flat()), 3));
    Chunks.add(this.walls, m, [geo]);
  }

  build(scene: THREE.Scene, theme: Theme) {
    const [map, lit] = facadeTextures(theme.buildings.window);
    const wall = new THREE.MeshLambertMaterial({ map, vertexColors: true });
    if (theme.lit) { wall.emissiveMap = lit; wall.emissive.set(0xffffff); wall.emissiveIntensity = 0.95; }
    else lit.dispose();
    const plain = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
    const bright = new THREE.MeshBasicMaterial({ vertexColors: true, color: 0xe6cdb0 });
    for (const [group, mat] of [[this.walls, wall], [this.solids, plain], [this.lights, bright]] as const) {
      for (const parts of group.values()) {
        const mesh = new THREE.Mesh(merge(parts), mat);
        mesh.castShadow = mesh.receiveShadow = mat !== bright;
        scene.add(mesh);
      }
    }
  }
}

/** Pitched roof with its ridge along x. */
export function gable(w: number, d: number, h: number, y: number, color: number) {
  const o = 0.45, x = w / 2 + 0.05, z = d / 2 + o, shape = new THREE.Shape([new THREE.Vector2(-z, 0), new THREE.Vector2(z, 0), new THREE.Vector2(0, h)]);
  return tint(new THREE.ExtrudeGeometry(shape, { depth: x * 2, bevelEnabled: false }).translate(0, 0, -x).rotateY(Math.PI / 2).translate(0, y, 0), color);
}

type House = (x: number, z: number, turn: number, w: number, d: number, floors: number, street: boolean) => void;

/** Returns a function that adds a house to `chunks`. */
export function houseBuilder({ track, theme, posters }: Site, chunks: Chunks, r: () => number): House {
  const { walls, roofs, pitched } = theme.buildings;
  const pick = <T,>(list: T[]) => list[Math.floor(r() * list.length)];
  let since = 0;
  const place = (x: number, z: number, turn: number) =>
    new THREE.Matrix4().makeRotationY(turn).setPosition(x, track.height(x, z) - 0.2, z);

  return (x, z, turn, w, d, floors, street) => {
    const m = place(x, z, turn), color = pick(walls), h = floors * FLOOR, base = street ? 0.9 : 0, top = base + h;
    chunks.facade(m, w, d, floors, base, color);
    const parts: THREE.BufferGeometry[] = [];
    if (r() < pitched) {
      const rise = Math.min(5.5, d * (0.32 + r() * 0.1)), roof = pick(roofs);
      parts.push(gable(w, d, rise, top, roof), box(0.8, 2, 0.8, w * (r() - 0.5) * 0.6, top + rise * 0.8, d * 0.16, 0x9a5a42));
      parts.push(box(w + 0.1, 0.35, d + 0.7, 0, top, 0, 0xf7f2e6));
      if (street) for (const dx of [-0.22, 0.22]) parts.push(box(1.3, 1.3, 1.6, w * dx, top + rise * 0.36, d * 0.27, 0xf7f2e6), box(0.85, 0.8, 0.1, w * dx, top + rise * 0.38, d * 0.27 + 0.81, 0x33485a));
    } else {
      parts.push(box(w + 0.3, 0.7, d + 0.3, 0, top + 0.3, 0, 0xe9e5dc), box(w - 0.6, 0.1, d - 0.6, 0, top + 0.68, 0, pick(roofs)));
      if (r() < 0.6) parts.push(box(w * 0.3, 2, d * 0.35, w * 0.12, top + 1.6, -d * 0.1, 0xb9bcbc));
    }
    if (street) {
      // Shopfront facing the road, which is towards local +z
      const awning = pick([0xd42a2a, 0x1d5fc4, 0x14a08f, 0xffc928, 0xe2571f]), glass = box(w * 0.8, 2.1, 0.12, 0, base + 1.4, d / 2 + 0.03, theme.lit ? 0xffd58a : 0x2f4658);
      parts.push(box(w + 0.05, 0.3, 0.3, 0, base + FLOOR + 0.1, d / 2 + 0.1, 0xf7f2e6));
      if (theme.night) chunks.light(m, [glass]);
      else parts.push(glass);
      parts.push(box(w * 0.84, 0.12, 1.5, 0, 0, 0, awning).rotateX(0.32).translate(0, base + 2.75, d / 2 + 0.7), box(1.2, 2.3, 0.16, w * 0.2, base + 1.1, d / 2 + 0.06, 0x5d3b26));
      // Every few houses an ad, by turns flat on the front and sticking out over the pavement
      if (++since % 3 === 0 && !posters.near(x, z, 16)) {
        if (since % 2) posters.onHouse(m, w, d / 2, base + FLOOR + 0.6, top - 0.4);
        else posters.sign(m, d / 2, base + FLOOR + 0.7);
      }
    }
    chunks.solid(m, parts);
  };
}

export function buildCity(site: Site) {
  if (site.town) return buildTown(site, site.town);
  const { scene, track, theme, distance } = site, r = random(track.map.id.length * 31 + 5), chunks = new Chunks();
  const [low, high] = theme.buildings.floors, house = houseBuilder(site, chunks, r);

  // Terraces along both sides of the street
  const free = (x: number, z: number, turn: number, w: number, d: number) => {
    const c = Math.cos(turn), s = Math.sin(turn);
    return [[0, 0.5], [0.5, 0.5], [-0.5, 0.5], [0.5, 0], [-0.5, 0], [0.5, -0.5], [-0.5, -0.5], [0, -0.5]]
      .every(([u, v]) => { const px = x + u * w * c + v * d * s, pz = z - u * w * s + v * d * c; return distance(px, pz) > CLEAR - 0.3 && dry(site, px, pz, 9); });
  };
  const before = scene.children.length, animate = buildLandmarks(site);
  const landmarks = scene.children.slice(before).filter((o) => o instanceof THREE.Group).map((o) => o.position);
  const sights = trackSights(track, distance, (x, z) => dry(site, x, z, 9), CLEAR), moveSights = buildSights(site, sights);
  for (const side of [1, -1]) {
    for (let s = 6; s < track.length - 8;) {
      const w = 10 + r() * 8, d = 10 + r() * 3, p = track.pose(s + w / 2, side * (CLEAR + d / 2));
      const turn = p.heading + (side > 0 ? -Math.PI / 2 : Math.PI / 2);
      // Outside a bend the terrace fans out, so keep lots only a little wider than their share.
      if (r() > 0.04 && free(p.x, p.z, turn, w, d) && !sights.some((l) => overlap(l, { x: p.x, z: p.z, turn, w, d }))) house(p.x, p.z, turn, w - 0.15, d, low + Math.floor(r() * (high - low + 1)), true);
      s += w;
    }
  }

  const trees = buildBlocks(site, house, r, (x, z) => landmarks.every((p) => Math.hypot(p.x - x, p.z - z) > 30) && !sights.some((l) => overlap(l, { x, z, turn: l.turn, w: 32, d: 32 })));
  chunks.build(scene, theme);

  // Street trees on the pavement
  for (let s = 14, i = 0; s < track.length; s += 23, i++) {
    const p = track.pose(s, (i % 2 ? 1 : -1) * 13.6);
    if (distance(p.x, p.z) > 13 && !site.posters.near(p.x, p.z, 10) && dry(site, p.x, p.z, 3)) trees.push({ x: p.x, z: p.z, size: 0.62 + r() * 0.2 });
  }
  plantTrees(site, trees);
  return (time: number) => { animate(time); moveSights(time); };
}

/** The skyline. An open city has each building `once`, along a race track some come up again. */
export const buildLandmarks = (site: Site, once = false) => ({ praha, brno, ostrava })[site.track.map.id]!(site, once);

export interface Tree { x: number; z: number; size: number }

/** Blocks behind the terraces. Returns the trees of the parks between them. */
export function buildBlocks(site: Site, house: House, r: () => number, free: (x: number, z: number) => boolean = () => true) {
  const { theme, distance, bounds: b } = site, [low, high] = theme.buildings.floors, trees: Tree[] = [], reach = 135;
  for (let x = b.x0 - reach; x < b.x1 + reach; x += 27) for (let z = b.z0 - reach; z < b.z1 + reach; z += 27) {
    const px = x + r() * 5, pz = z + r() * 5, dist = distance(px, pz);
    if (dist < 44 || dist > reach || !free(px, pz) || !dry(site, px, pz, 24)) continue;
    if (parkiness(px, pz, dist) > 0.25) {
      for (let i = 0; i < 5; i++) trees.push({ x: px + (r() - 0.5) * 24, z: pz + (r() - 0.5) * 24, size: 1 + r() * 0.8 });
    } else {
      const tall = low + 1 + Math.floor(r() * (high - low + 2)) + (dist > 85 ? 2 : 0);
      house(px, pz, r() < 0.5 ? 0 : Math.PI / 2, 15 + r() * 7, 14 + r() * 5, tall, false);
    }
  }
  return trees;
}

/** Where one of many copies ended up, to move it later. */
export interface Placed { mesh: THREE.InstancedMesh; slot: number }

export function instanced(scene: THREE.Scene, geo: THREE.BufferGeometry, mat: THREE.Material, at: THREE.Matrix4[], shadow = true) {
  // Split by area for culling, like the buildings.
  const cells = new Map<string, number[]>(), placed: Placed[] = [];
  for (const [i, m] of at.entries()) {
    const key = `${Math.floor(m.elements[12] / 260)},${Math.floor(m.elements[14] / 260)}`;
    cells.set(key, [...(cells.get(key) ?? []), i]);
  }
  for (const list of cells.values()) {
    const mesh = new THREE.InstancedMesh(geo, mat, list.length);
    list.forEach((i, slot) => {
      mesh.setMatrixAt(slot, at[i]);
      placed[i] = { mesh, slot };
    });
    mesh.castShadow = shadow;
    mesh.computeBoundingSphere();
    // Room for a lamp post that falls over
    mesh.boundingSphere!.radius += 8;
    scene.add(mesh);
  }
  return placed;
}

export function plantTrees({ scene, track, theme }: Site, trees: Tree[]) {
  const leaf = new THREE.Color(theme.park), dark = leaf.clone().multiplyScalar(0.72).getHex(), light = leaf.clone().multiplyScalar(1.12).getHex();
  const geo = merge([
    tint(new THREE.CylinderGeometry(0.18, 0.28, 3, 6).translate(0, 1.4, 0), 0x6d4f36),
    tint(new THREE.IcosahedronGeometry(1.7, 1).translate(0, 4.1, 0), leaf), tint(new THREE.IcosahedronGeometry(1.25, 1).translate(0.9, 3.4, 0.4), dark),
    tint(new THREE.IcosahedronGeometry(1.2, 1).translate(-0.7, 3.6, -0.6), dark), tint(new THREE.IcosahedronGeometry(1.1, 1).translate(0.1, 5.2, 0.2), light),
  ]);
  const up = new THREE.Vector3(0, 1, 0), q = new THREE.Quaternion();
  instanced(scene, geo, new THREE.MeshLambertMaterial({ vertexColors: true }), trees.map(({ x, z, size }, i) =>
    new THREE.Matrix4().compose(new THREE.Vector3(x, track.height(x, z) - 0.1, z), q.setFromAxisAngle(up, i * 1.7), new THREE.Vector3(size, size, size))));
}

/** Street lamps with the arm towards local +x. Returns the posts, the lights and any pools of light. */
export function buildLamps(scene: THREE.Scene, theme: Theme, poles: THREE.Matrix4[]) {
  // Arm reaches over the road, towards local +x
  const layers = [instanced(scene, merge([
    tint(new THREE.CylinderGeometry(0.08, 0.13, 7, 7).translate(0, 3.4, 0), 0x3b4148), box(2.4, 0.1, 0.1, 1.1, 6.9, 0, 0x3b4148), box(0.8, 0.14, 0.32, 2.2, 6.86, 0, 0x2a2e33),
  ]), new THREE.MeshLambertMaterial({ vertexColors: true }), poles),
  instanced(scene, new THREE.BoxGeometry(0.7, 0.06, 0.26).translate(2.2, 6.77, 0), new THREE.MeshBasicMaterial({ color: theme.lit ? 0xffe2a0 : 0xf4f1e4 }), poles, false)];
  if (!theme.lit) return layers;
  // Pools of light on the road
  const c = document.createElement('canvas'), g = c.getContext('2d')!, glow = g.createRadialGradient(64, 64, 4, 64, 64, 64);
  c.width = c.height = 128;
  glow.addColorStop(0, 'rgba(255,214,140,.75)'); glow.addColorStop(1, 'rgba(255,214,140,0)');
  g.fillStyle = glow;
  g.fillRect(0, 0, 128, 128);
  layers.push(instanced(scene, new THREE.PlaneGeometry(15, 15).rotateX(-Math.PI / 2).translate(4.5, 0.12, 0),
    new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: theme.weather === 'clear' || theme.night ? 0.55 : 0.22, polygonOffset: true, polygonOffsetFactor: -4 }), poles, false));
  return layers;
}

/** Stand a landmark behind the outside of the street at a share of the lap, clear of every road. */
function landmark(site: Site, share: number, clear: number, parts: THREE.BufferGeometry[], flat = false) {
  const { scene, track, distance, theme } = site;
  for (let d = clear; d < clear + 260; d += 8) for (const side of [1, -1]) {
    const p = track.pose(share * track.length, side * d);
    if (distance(p.x, p.z) < clear - 1 || !dry(site, p.x, p.z, Math.min(80, clear))) continue;
    const g = anchor(track, share * track.length, side * d);
    g.rotation.y += side > 0 ? -Math.PI / 2 : Math.PI / 2;
    const mesh = new THREE.Mesh(merge(parts), new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: flat, side: THREE.DoubleSide }));
    // Floodlit in the dark
    if (theme.night) mesh.material.color.setRGB(2.6, 2.1, 1.5);
    mesh.castShadow = true;
    g.add(mesh);
    scene.add(g);
    return g;
  }
  return null;
}

const spire = (w: number, h: number, x: number, z: number, stone: number, roof: number, top: number) => [
  box(w, h, w, x, h / 2, z, stone), box(w * 1.12, 0.8, w * 1.12, x, h, z, stone),
  tint(new THREE.ConeGeometry(w * 0.72, top, 4).rotateY(Math.PI / 4).translate(x, h + top / 2, z), roof),
  ...[[1, 1], [1, -1], [-1, 1], [-1, -1]].map(([a, b]) => tint(new THREE.ConeGeometry(w * 0.13, top * 0.42, 4).translate(x + a * w * 0.46, h + top * 0.2, z + b * w * 0.46), roof)),
];
const mound = (radius: number, h: number, color: number) => tint(new THREE.CylinderGeometry(radius * 0.62, radius, h, 22).translate(0, h / 2 - 1, 0), color);

function praha(site: Site, once: boolean) {
  const stone = 0xcdbd9f, slate = 0x3f5a57, red = 0xb54428;
  // Castle with a twin-spired cathedral on a wooded hill
  for (const share of once ? [0.13] : [0.13, 0.62]) landmark(site, share, 118, [
    mound(74, 24, 0x5f9a42), ...[box(92, 13, 14, 0, 29, 18, 0xf1e2bd), gable(92, 14, 6, 35.5, red).translate(0, 0, 18)],
    box(46, 22, 15, 4, 34, -4, stone), gable(46, 15, 9, 45, slate).translate(4, 0, -4),
    ...spire(8, 40, -18, 1, stone, slate, 24).map((g) => g.translate(0, 22, 0)), ...spire(8, 40, -18, -10, stone, slate, 24).map((g) => g.translate(0, 22, 0)), ...spire(9, 46, 10, 6, stone, slate, 17).map((g) => g.translate(0, 22, 0)),
  ]);
  // Gothic powder tower, and the television tower
  for (const share of once ? [0.3] : [0.3, 0.78]) landmark(site, share, 40, spire(11, 32, 0, 0, 0x7d6c56, 0x3a4246, 20));
  landmark(site, 0.45, 70, [
    ...[0, 1, 2].map((i) => tint(new THREE.CylinderGeometry(2, 2.4, 92 - i * 6, 12).translate(Math.cos(i * 2.1) * 5, 45 - i * 3, Math.sin(i * 2.1) * 5), 0xd6dade)),
    ...[38, 56, 72].map((y) => box(17, 6, 14, 0, y, 0, 0xb8c0c6)), tint(new THREE.CylinderGeometry(0.6, 1.2, 38, 8).translate(5, 108, 0), 0xe23222),
  ]);
  return balloons(site);
}

function brno(site: Site, once: boolean) {
  const stone = 0xa89a86, slate = 0x4a5a58;
  // Cathedral on its hill, which an open city has in its middle, and the hilltop fortress
  for (const share of once ? [] : [0.12, 0.6]) landmark(site, share, 100, [
    mound(56, 20, 0x7a9c40), box(40, 18, 14, 8, 28, 0, stone), gable(40, 14, 11, 37, slate).translate(8, 0, 0),
    ...spire(7.5, 34, -15, 6.5, stone, slate, 34).map((g) => g.translate(0, 19, 0)), ...spire(7.5, 34, -15, -6.5, stone, slate, 34).map((g) => g.translate(0, 19, 0)),
  ]);
  landmark(site, 0.38, 112, [
    mound(78, 26, 0x86a845), box(70, 12, 30, 0, 31, 0, 0xf3ead6), gable(70, 30, 8, 37, 0xb6552f), box(12, 24, 12, 24, 38, 0, 0xf3ead6),
    tint(new THREE.ConeGeometry(9.5, 9, 4).rotateY(Math.PI / 4).translate(24, 54, 0), 0xb6552f),
  ]);
  // Glass towers
  for (const [share, h, c] of [[0.24, 96, 0x6fa0b8], [0.5, 74, 0x88b0bd], [0.82, 108, 0x5f90ab]] as const) {
    landmark(site, share, 56, [box(20, h, 20, 0, h / 2, 0, c), ...Array.from({ length: Math.floor(h / 6) }, (_, i) => box(20.4, 0.7, 20.4, 0, i * 6 + 4, 0, 0xe8eef0)), box(9, 6, 9, 0, h + 3, 0, 0xc3cbd0)]);
  }
  return balloons(site);
}

function ostrava(site: Site, once: boolean) {
  const { scene, theme } = site, steel = 0x6d625c, rust = 0x9a4a2c, dark = 0x3d4046;
  const pipe = (r: number, from: [number, number, number], to: [number, number, number], c: number) => {
    const a = new THREE.Vector3(...from), d = new THREE.Vector3(...to).sub(a);
    return tint(new THREE.CylinderGeometry(r, r, d.length(), 9).applyMatrix4(new THREE.Matrix4().makeRotationFromQuaternion(
      new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize()))).translate(...a.addScaledVector(d, 0.5).toArray()), c);
  };
  // Blast furnaces with their stoves and skip bridge
  let furnace: THREE.Group | null = null;
  for (const share of once ? [0.1] : [0.1, 0.55]) {
    const built = landmark(site, share, 72, [
    tint(new THREE.CylinderGeometry(7, 9.5, 24, 14).translate(0, 14, 0), rust), tint(new THREE.CylinderGeometry(4, 7, 14, 14).translate(0, 33, 0), steel), tint(new THREE.CylinderGeometry(3, 3, 20, 10).translate(0, 48, 0), dark),
    box(20, 1, 20, 0, 26, 0, dark), box(15, 1, 15, 0, 41, 0, dark), box(10, 7, 10, 0, 61, 0, 0xc3cbd0), tint(new THREE.CylinderGeometry(0.4, 0.8, 16, 6).translate(0, 72, 0), 0xe23222),
    ...[0, 1, 2, 3].flatMap((i) => [tint(new THREE.CylinderGeometry(3.4, 3.4, 26, 14).translate(18 + i * 8, 13, 4), i % 2 ? steel : rust), tint(new THREE.SphereGeometry(3.4, 14, 8, 0, 7, 0, Math.PI / 2).translate(18 + i * 8, 26, 4), dark)]),
    pipe(1.6, [-34, 2, 0], [-4, 42, 0], steel), pipe(1.4, [0, 50, 0], [18, 29, 4], rust), pipe(1.2, [18, 28, 4], [42, 28, 4], rust),
    ...[-26, -18, -10].map((x) => box(0.8, (x + 36) * 1.3, 0.8, x, (x + 36) * 0.65, 0, dark)), box(56, 9, 14, 14, 4.5, 14, 0x8a4a34),
    ]);
    furnace ??= built;
  }
  // Bolt Tower: a glass spiral on top of the first furnace
  const crown: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 9; i++) crown.push(box(9 - i * 0.35, 1.7, 9 - i * 0.35, 0, 0, 0, i % 2 ? 0x8fc4d4 : 0x6fa9bd).rotateY(i * 0.16).translate(0, 66 + i * 2.1, 0), box(9.6 - i * 0.35, 0.35, 9.6 - i * 0.35, 0, 0, 0, 0xe8eef0).rotateY(i * 0.16).translate(0, 67 + i * 2.1, 0));
  if (furnace) {
    const mesh = new THREE.Mesh(merge(crown), new THREE.MeshLambertMaterial({ vertexColors: true, emissive: 0x3a7f95, emissiveIntensity: theme.night ? 1 : 0.35 }));
    mesh.castShadow = true;
    furnace.add(mesh);
  }
  // Pit head frames
  for (const share of [0.32, 0.72]) {
    const wheel = (x: number) => tint(new THREE.TorusGeometry(3.4, 0.35, 6, 20).rotateY(Math.PI / 2).translate(x, 33, 0), 0xe2571f);
    landmark(site, share, 44, [
      ...[[-4, -4], [4, -4], [-4, 4], [4, 4]].map(([x, z]) => pipe(0.6, [x, 0, z], [x * 0.6, 32, z * 0.6], dark)), ...[8, 16, 24, 31].map((y) => box(8 - y * 0.08, 0.5, 8 - y * 0.08, 0, y, 0, dark)),
      pipe(0.8, [-3, 0, 22], [-2, 32, 2], dark), pipe(0.8, [3, 0, 22], [2, 32, 2], dark), wheel(-1.6), wheel(1.6), box(16, 10, 12, 0, 5, -10, 0xa8543a),
    ]);
  }
  // Chimneys with drifting smoke
  const puffs: { m: THREE.Mesh; x: number; y: number; z: number; phase: number }[] = [];
  const smoke = new THREE.MeshLambertMaterial({ color: 0xd9c3bc, transparent: true, opacity: 0.55, depthWrite: false });
  const ball = new THREE.IcosahedronGeometry(1, 2);
  for (const share of [0.2, 0.44, 0.66, 0.9]) {
    const g = landmark(site, share, 60, [0, 1].flatMap((i) => [
      tint(new THREE.CylinderGeometry(1.7, 2.9, 62, 14).translate(i * 14, 31, 0), 0xa8543a), ...[46, 53, 60].map((y) => tint(new THREE.CylinderGeometry(2.05 - (y - 46) * 0.012, 2.1, 2.4, 14).translate(i * 14, y, 0), 0xf7f5ee)),
    ]));
    if (g) for (let i = 0; i < 6; i++) {
      const m = new THREE.Mesh(ball, smoke);
      scene.add(m);
      puffs.push({ m, x: g.position.x, y: g.position.y + 63, z: g.position.z, phase: i / 6 });
    }
  }
  // Ema, the spoil heap that still smoulders
  const ema = landmark(site, 0.82, 112, [
    tint(new THREE.CylinderGeometry(7, 78, 46, 26, 3).translate(0, 21, 0), 0x5d6b45), tint(new THREE.CylinderGeometry(4, 34, 21, 22).translate(6, 36, 4), 0x6b5a4c),
    ...Array.from({ length: 34 }, (_, i) => { const a = i * 2.4, d = 24 + (i * 7) % 44; return tint(new THREE.IcosahedronGeometry(2.6 + (i % 3) * 0.6, 0).translate(Math.sin(a) * d, 50 - d * 0.64, Math.cos(a) * d), i % 2 ? 0x55783c : 0x6f8f45); }),
  ]);
  if (ema) for (let i = 0; i < 5; i++) {
    const m = new THREE.Mesh(ball, smoke);
    scene.add(m);
    puffs.push({ m, x: ema.position.x, y: ema.position.y + 45, z: ema.position.z, phase: i / 5 });
  }
  return (time: number) => puffs.forEach(({ m, x, y, z, phase }) => {
    const t = (time * 0.07 + phase) % 1;
    m.position.set(x + t * 34, y + t * 24, z + Math.sin(t * 5 + x) * 3);
    m.scale.setScalar((1.6 + t * 9) * Math.min(1, (1 - t) * 4));
  });
}

function balloons({ scene, bounds: b, theme }: Site) {
  // Lit by their burners at night
  const mat = theme.night ? new THREE.MeshBasicMaterial({ vertexColors: true, color: 0xd8b48c }) : new THREE.MeshLambertMaterial({ vertexColors: true });
  const list = [[-0.3, -0.25, 105, 0xe23222], [0.2, 0.1, 125, 0xffc928], [0.4, 0.45, 110, 0x1d6fe0], [-0.45, 0.4, 130, 0x14a08f]].map(([u, v, y, c]) => {
    const parts: THREE.BufferGeometry[] = [box(2.4, 1.9, 2.4, 0, -13.5, 0, 0x86623c)];
    for (let i = 0; i < 12; i++) parts.push(tint(new THREE.SphereGeometry(9, 3, 14, (i / 12) * Math.PI * 2, Math.PI / 6, 0, Math.PI * 0.8).scale(1, 1.15, 1), i % 2 ? c : 0xfff1d6));
    for (const [px, pz] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) parts.push(box(0.12, 5, 0.12, px * 1.6, -10.4, pz * 1.6, 0x4a3a2a));
    const m = new THREE.Mesh(merge(parts), mat);
    m.position.set(b.cx + u * (b.x1 - b.x0), y, b.cz + v * (b.z1 - b.z0));
    scene.add(m);
    return { m, y };
  });
  return (time: number) => list.forEach(({ m, y }, i) => {
    m.position.y = y + Math.sin(time * 0.35 + i * 1.7) * 2.5;
    m.rotation.y = time * 0.05 + i;
  });
}
