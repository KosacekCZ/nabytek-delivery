import * as THREE from 'three';
import { CAR, CHECKPOINTS, TRACK } from '../sim/config.ts';
import type { River } from '../sim/river.ts';
import type { Track } from '../sim/track.ts';
import { buildCity } from './city.ts';
import { Town } from './brezany.ts';
import { box, cobbleTexture, merge, Quads, random, tint } from './geo.ts';
import { Posters } from './posters.ts';
import { buildIslands } from './roundabout.ts';
import { buildTrackSeats } from './streetFurniture.ts';
import type { Theme } from './themes.ts';
import { asRoad } from './weather.ts';
import { buildBridge, buildRiver, riverBed } from './water.ts';

export type Distance = (x: number, z: number) => number;
export type Surface = (x: number, z: number) => number;
export type Ground = (x: number, z: number, dist: number) => THREE.Color;
/** A road that scenery is placed along: a race track, or the outer streets of the open city. */
export type Road = Pick<Track, 'map' | 'length' | 'pose' | 'height'>;
export interface Site { scene: THREE.Scene; track: Road; theme: Theme; distance: Distance; surface: Surface; ground: Ground; bounds: Bounds; river?: River; town?: Town; posters: Posters }
export interface Bounds { x0: number; x1: number; z0: number; z1: number; cx: number; cz: number }

/** Name of the mesh, for switching it off. */
export const CLOUDS = 'clouds';
const UP = new THREE.Vector3(0, 1, 0);

const smooth = (a: number, b: number, v: number) => {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Whether a place is at least `margin` metres from the river. */
export const dry = ({ river, town }: Site, x: number, z: number, margin: number) => (!river || river.bank(x, z) > margin) && (!town || town.bank(x, z) > margin);

/** 0..1, where 1 is the middle of a park. Parks keep off the streets. */
export const parkiness = (x: number, z: number, dist: number) =>
  smooth(0.45, 0.62, Math.sin(x * 0.019 + 2) * Math.cos(z * 0.017 + 1)) * smooth(34, 46, dist);

export function groundColor(theme: Theme): Ground {
  const [base, light, dark] = theme.ground.map((c) => new THREE.Color(c)), park = new THREE.Color(theme.park);
  return (x, z, dist) => {
    const n = Math.sin(x * 0.07 + Math.sin(z * 0.05) * 2) * Math.cos(z * 0.06);
    return base.clone().lerp(n > 0 ? light : dark, Math.abs(n)).lerp(park, parkiness(x, z, dist));
  };
}

/** Builds the static world for a track. Returns a callback that animates water, weather and scenery. */
export function buildEnvironment(scene: THREE.Scene, track: Track, theme: Theme, anisotropy: number) {
  const xs = track.samples.map((p) => p.x), zs = track.samples.map((p) => p.z);
  const [x0, x1, z0, z1] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
  const bounds = { x0, x1, z0, z1, cx: (x0 + x1) / 2, cz: (z0 + z1) / 2 };
  const distance: Distance = (x, z) => {
    let best = Infinity;
    for (let i = 0; i < track.samples.length; i += 3) {
      const p = track.samples[i], q = (p.x - x) ** 2 + (p.z - z) ** 2;
      if (q < best) best = q;
    }
    best = Math.sqrt(best);
    for (const o of track.rounds) best = Math.min(best, Math.hypot(x - o.x, z - o.z) - TRACK.round);
    for (const { from, to } of sides) {
      const ux = to.x - from.x, uz = to.z - from.z, t = Math.max(0, Math.min(1, ((x - from.x) * ux + (z - from.z) * uz) / (ux * ux + uz * uz)));
      best = Math.min(best, Math.hypot(x - from.x - ux * t, z - from.z - uz * t));
    }
    return best;
  };
  const { river } = track.map, town = track.map.id === 'brezany' ? new Town(track.map, distance) : undefined, sides = town ? [] : sideStreets(track);
  const surface: Surface = (x, z) => track.height(x, z) + (river ? riverBed(river.bank(x, z)) : 0) + (town ? town.bed(x, z) : 0);
  const site: Site = { scene, track, theme, distance, surface, ground: town ? town.ground(theme) : groundColor(theme), bounds, river, town, posters: new Posters() };

  scene.fog = new THREE.Fog(theme.sky.horizon, ...theme.fog);
  buildSky(site);
  buildTerrain(site);
  buildRiver(site);
  buildRoad(site, track, anisotropy);
  buildRounds(site, track, sides);
  buildBridge(site, track.length, (s, d) => track.pose(s, d), TRACK.wall + 1.2, true);
  buildTrackside(site, track);
  const animate = buildCity(site);
  buildTrackSeats(site, track);
  site.posters.build(scene, theme);
  return animate;
}

interface SideStreet { from: { x: number; z: number }; to: { x: number; z: number } }

/** Streets that leave the roundabouts to the left and right of the race, where there is room for them. */
function sideStreets(track: Track): SideStreet[] {
  const { river } = track.map;
  return track.rounds.flatMap(({ x, z, s }) => [1, -1].flatMap((side) => {
    const to = track.pose(s, side * 95);
    const free = [50, 65, 80, 95, 110].every((d) => {
      const p = track.pose(s, side * d);
      return (!river || river.bank(p.x, p.z) > 25) && track.samples.every((q) => Math.hypot(q.x - p.x, q.z - p.z) > 45);
    });
    return free ? [{ from: { x, z }, to }] : [];
  }));
}

/** Keep the backdrop centred on the viewer, so a long map never reaches its edge. */
function followCamera(mesh: THREE.Mesh) {
  mesh.frustumCulled = false;
  mesh.onBeforeRender = (_r, _s, camera) => {
    mesh.matrixWorld.setPosition(camera.matrixWorld.elements[12], 0, camera.matrixWorld.elements[14]);
  };
}

export function buildSky({ scene, theme }: Site) {
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(1400, 32, 20),
    new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: {
        top: { value: new THREE.Color(theme.sky.top) }, horizon: { value: new THREE.Color(theme.sky.horizon) },
        sun: { value: new THREE.Vector3(...theme.sun.dir).normalize() }, night: { value: theme.night ? 1 : 0 }, covered: { value: theme.weather === 'clear' ? 0 : 1 },
      },
      vertexShader: 'varying vec3 d; void main(){ d = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
      fragmentShader: `uniform vec3 top, horizon, sun; uniform float night, covered; varying vec3 d;
        float hash(vec3 p){ p = fract(p * vec3(.1031, .1130, .0973)); p += dot(p, p.yzx + 33.33); return fract((p.x + p.y) * p.z); }
        void main(){ vec3 n = normalize(d); float s = max(dot(n, sun), 0.);
          vec3 c = mix(horizon, top, pow(clamp(n.y, 0., 1.), .5));
          if (covered > .5) {}
          else if (night < .5) c += vec3(1., .93, .75) * (pow(s, 900.) * 3. + pow(s, 12.) * .22);
          else {
            // Moon with a halo, and one star in a few cells of a grid
            c += vec3(.95, .97, 1.) * smoothstep(.9988, .9992, s) + vec3(.35, .45, .7) * pow(s, 60.) * .35;
            vec3 g = n * 90., cell = floor(g); float h = hash(cell);
            if (h > .93) c += vec3(.8, .88, 1.) * smoothstep(.16, .02, length(g - cell - .5)) * smoothstep(.04, .3, n.y) * (.35 + 9. * (h - .93));
          }
          gl_FragColor = vec4(c, 1.);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }),
  );
  sky.renderOrder = -1;
  followCamera(sky);
  scene.add(sky);

  const r = random(5), puffs: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 20; i++) {
    const a = (i / 20) * Math.PI * 2 + r() * 0.2, dist = 720 + r() * 260, y = 130 + r() * 130, size = 18 + r() * 22;
    for (let j = 0; j < 6; j++) {
      const s = size * (1 - Math.abs(j - 2.5) * 0.22);
      puffs.push(tint(new THREE.IcosahedronGeometry(s, 2).scale(1.35, 0.62, 1)
        .translate(Math.cos(a) * dist - Math.sin(a) * (j - 2.5) * size, y + s * 0.3, Math.sin(a) * dist + Math.cos(a) * (j - 2.5) * size), 0xffffff));
    }
  }
  const clouds = new THREE.Mesh(merge(puffs), new THREE.MeshLambertMaterial({ vertexColors: true, fog: false, color: theme.cloud, emissive: theme.cloud, emissiveIntensity: theme.lit ? 0.3 : 0.65 }));
  clouds.name = CLOUDS;
  followCamera(clouds);
  scene.add(clouds);
}

export function buildTerrain({ scene, theme, distance, surface, ground, bounds: b, river, town }: Site) {
  const margin = 168, w = b.x1 - b.x0 + margin * 2, d = b.z1 - b.z0 + margin * 2;
  const geo = new THREE.PlaneGeometry(w, d, Math.round(w / (river || town ? 6 : 8)), Math.round(d / (river || town ? 6 : 8))).rotateX(-Math.PI / 2).translate(b.cx, 0, b.cz);
  const pos = geo.attributes.position, colors = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i), dist = distance(x, z), y = surface(x, z);
    // Sink the coarse mesh beneath the finely sampled road strip.
    pos.setY(i, y - 0.7 * (1 - smooth(TRACK.wall + 3, TRACK.wall + 11, dist)));
    ground(x, z, dist).toArray(colors, i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true }));
  mesh.receiveShadow = true;
  scene.add(mesh);

  const plain = new THREE.Mesh(
    new THREE.CircleGeometry(1500, 48).rotateX(-Math.PI / 2).translate(b.cx, 0.5, b.cz),
    new THREE.MeshLambertMaterial({ color: theme.ground[2] }),
  );
  scene.add(plain);
}

function roadTexture(base: string, anisotropy: number) {
  const c = document.createElement('canvas'), g = c.getContext('2d')!, r = random(11);
  c.width = 512; c.height = 1024;
  g.fillStyle = base;
  g.fillRect(0, 0, 512, 1024);
  for (let i = 0; i < 14000; i++) {
    g.fillStyle = r() > 0.5 ? `rgba(255,255,255,${r() * 0.07})` : `rgba(0,0,0,${r() * 0.12})`;
    g.fillRect(r() * 512, r() * 1024, 2 + r() * 2, 2 + r() * 3);
  }
  for (const x of [170, 342]) {
    const lane = g.createLinearGradient(x - 60, 0, x + 60, 0);
    lane.addColorStop(0, 'rgba(20,22,28,0)'); lane.addColorStop(0.5, 'rgba(20,22,28,.2)'); lane.addColorStop(1, 'rgba(20,22,28,0)');
    g.fillStyle = lane;
    g.fillRect(x - 60, 0, 120, 1024);
  }
  g.fillStyle = '#f7f5ee';
  g.fillRect(16, 0, 11, 1024);
  g.fillRect(485, 0, 11, 1024);
  for (const y of [0, 512]) g.fillRect(252, y, 8, 250);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = anisotropy;
  return t;
}

function buildRoad({ scene, theme, ground, river }: Site, track: Track, anisotropy: number) {
  const n = track.samples.length, hw = TRACK.halfWidth;
  const at = (i: number, d: number, lift = 0) => {
    const p = track.at(i), x = p.x + p.tz * d, z = p.z - p.tx * d;
    return new THREE.Vector3(x, track.height(x, z) + lift, z);
  };
  const normal = (v: THREE.Vector3) => new THREE.Vector3(
    track.height(v.x - 1, v.z) - track.height(v.x + 1, v.z), 2, track.height(v.x, v.z - 1) - track.height(v.x, v.z + 1)).normalize();

  // Asphalt: an indexed ribbon with a repeating texture.
  const across = 4, pos: number[] = [], nor: number[] = [], uv: number[] = [], index: number[] = [], runs: { kind: number; start: number; count: number }[] = [];
  const cobbled = (p: { x: number; z: number }) => track.map.cobbles.some(([x, z, r]) => Math.hypot(p.x - x, p.z - z) < r);
  const repeats = Math.round(track.length / 24);
  for (let i = 0; i <= n; i++) {
    for (let j = 0; j <= across; j++) {
      const v = at(i, hw - (2 * hw * j) / across, 0.03);
      pos.push(v.x, v.y, v.z);
      nor.push(...normal(v).toArray());
      uv.push(j / across, (i / n) * repeats);
      if (i < n && j < across) {
        const a = i * (across + 1) + j, b = a + across + 1;
        index.push(a, a + 1, b, b, a + 1, b + 1);
      }
    }
    // Runs of the same surface share a draw call.
    const kind = cobbled(track.at(i)) ? 1 : 0, last = runs[runs.length - 1];
    if (i < n && last?.kind === kind) last.count += across * 6;
    else if (i < n) runs.push({ kind, start: i * across * 6, count: across * 6 });
  }
  const road = new THREE.BufferGeometry();
  road.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  road.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  road.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  road.setIndex(index);
  const stones = cobbleTexture(anisotropy);
  // The ribbon is 14 m wide and 24 m to a repeat.
  stones.repeat.set(3.5, 6);
  for (const { kind, start, count } of runs) road.addGroup(start, count, kind);
  const roadMesh = new THREE.Mesh(road, [{ map: roadTexture(theme.road, anisotropy), roughness: 0.88 }, { map: stones, roughness: 0.92, color: 0xb0a698 }].map((m) => asRoad(new THREE.MeshStandardMaterial(m))));
  roadMesh.receiveShadow = true;
  scene.add(roadMesh);

  // Verges, kerbs, barriers and the start line share one vertex-coloured mesh.
  const q = new Quads();
  const white = new THREE.Color(0xf7f5ee), black = new THREE.Color(0x17181b);
  const kerb = theme.kerb.map((c) => new THREE.Color(c)), panels = theme.wall.map((c) => new THREE.Color(c));
  const wall = TRACK.wall, cap = 0.95;
  const onRound = (i: number, side: number) => {
    const p = track.at(i), x = p.x + p.tz * wall * side, z = p.z - p.tx * wall * side;
    return track.rounds.some((o) => Math.hypot(x - o.x, z - o.z) < TRACK.round + wall);
  };
  for (let i = 0; i < n; i++) {
    const wet = river && river.bank(track.at(i).x, track.at(i).z) < 3;
    for (const side of [1, -1]) {
      if (onRound(i, side) && onRound(i + 1, side)) continue;
      const quad = (d0: number, l0: number, d1: number, l1: number, colors?: THREE.Color, up = true) => {
        const a = at(i, d0 * side, l0), b = at(i, d1 * side, l1), c = at(i + 1, d1 * side, l1), d = at(i + 1, d0 * side, l0);
        const paint = colors ?? [a, b, c, d].map((v) => ground(v.x, v.z, 0));
        // Wind each quad so its front faces up, or towards the road for barrier sides.
        const p = colors ?? (paint as THREE.Color[]);
        const nn = up ? normal(a) : undefined;
        if (side > 0) q.add(d, c, b, a, Array.isArray(p) ? [p[3], p[2], p[1], p[0]] : p, nn);
        else q.add(a, b, c, d, p, nn);
      };
      quad(hw, 0.02, 9.5, 0.02);
      quad(9.5, 0.02, wall + (wet ? 1.5 : 3), 0);
      if (!wet) quad(wall + 3, 0, wall + 7, -1.2);
      const bend = Math.max(Math.abs(track.at(i - 4).k), Math.abs(track.at(i).k), Math.abs(track.at(i + 4).k));
      if (bend > 0.0095) quad(hw - 0.35, 0.05, hw + 0.95, 0.09, kerb[i % 2]);
      const panel = panels[i % 8 < 2 ? 1 : i % 8 === 4 || i % 8 === 5 ? 2 : 0];
      quad(wall, 0, wall, cap, panel, false);
      quad(wall, cap, wall + 0.45, cap, white);
      quad(wall + 0.45, cap, wall + 0.45, -0.2, panel, false);
    }
  }
  const squares = 14;
  for (let j = 0; j < squares; j++) for (let k = 0; k < 2; k++) {
    const d0 = hw - (2 * hw * j) / squares, d1 = hw - (2 * hw * (j + 1)) / squares;
    const corner = (s: number, d: number) => {
      const p = track.pose(s, d);
      return new THREE.Vector3(p.x, track.height(p.x, p.z) + 0.05, p.z);
    };
    q.add(corner(k - 1, d0), corner(k - 1, d1), corner(k, d1), corner(k, d0), (j + k) % 2 ? white : black, UP);
  }
  // Grid boxes match the spawn positions in createWorld.
  for (let i = 0; i < 4; i++) {
    const front = -7 - i * 7 + CAR.halfLength + 0.35, d = i % 2 ? -2.8 : 2.8;
    const bar = (s0: number, s1: number, d0: number, d1: number) => {
      const v = [[s0, d0], [s0, d1], [s1, d1], [s1, d0]].map(([s, dd]) => {
        const p = track.pose(s, dd);
        return new THREE.Vector3(p.x, track.height(p.x, p.z) + 0.05, p.z);
      });
      q.add(v[0], v[1], v[2], v[3], white, UP);
    };
    bar(front, front + 0.18, d + 1.4, d - 1.4);
    bar(front - 1.6, front, d + 1.4, d + 1.24);
    bar(front - 1.6, front, d - 1.24, d - 1.4);
  }
  const trim = new THREE.Mesh(q.build(), new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
  trim.receiveShadow = true;
  scene.add(trim);
}

/** Tarmac, pavement and barriers of the roundabouts, with the closed ends of their side streets. */
function buildRounds(site: Site, track: Track, sides: SideStreet[]) {
  const { scene, theme } = site, q = new Quads(), road = new THREE.Color(theme.road), white = new THREE.Color(0xf7f5ee), [paving, light] = theme.ground.map((c) => new THREE.Color(c));
  const panels = theme.wall.map((c) => new THREE.Color(c)), outer = TRACK.round + TRACK.halfWidth, wall = TRACK.round + TRACK.wall, cap = 0.95, n = 48;
  const at = (x: number, z: number, lift: number) => new THREE.Vector3(x, track.height(x, z) + lift, z);
  for (const o of track.rounds) {
    const on = (a: number, r: number, lift: number) => at(o.x + Math.sin(a) * r, o.z + Math.cos(a) * r, lift);
    const ring = (r0: number, r1: number, lift: number, color: THREE.Color, from = 0, to = Math.PI * 2, count = n, lift1 = lift, normal: THREE.Vector3 | undefined = UP) => {
      for (let i = 0; i < count; i++) {
        const a = from + ((to - from) * i) / count, b = from + ((to - from) * (i + 1)) / count;
        q.add(on(a, r0, lift), on(a, r1, lift1), on(b, r1, lift1), on(b, r0, lift), color, normal);
      }
    };
    for (let r = TRACK.island - 1; r < outer; r += 3) ring(r, Math.min(outer, r + 3), 0.05, road);
    ring(TRACK.island + 0.5, TRACK.island + 0.75, 0.07, white);
    // Give way lines and the edge of the road, broken where the race comes through
    const { heading } = track.pose(o.s), gap = (r: number, d: number) => Math.asin(d / r);
    for (const side of [0, Math.PI]) {
      const open = gap(outer, TRACK.halfWidth), from = heading + side + open, to = heading + side + Math.PI - open;
      ring(outer - 0.6, outer - 0.35, 0.07, white, from, to, 24);
      ring(outer, wall, 0.045, paving, from, to, 24);
      const shut = gap(wall, TRACK.wall), a = heading + side + shut, b = heading + side + Math.PI - shut, count = 22;
      ring(wall, wall + 3, 0.03, light, a, b, count);
      ring(wall + 3, wall + 7, 0.03, light, a + 0.1, b - 0.1, count, -1.2);
      for (let i = 0; i < count; i++) {
        const u = a + ((b - a) * i) / count, v = a + ((b - a) * (i + 1)) / count, panel = panels[i % 4 === 1 ? 1 : i % 4 === 3 ? 2 : 0];
        ring(wall, wall, 0, panel, u, v, 1, cap, undefined);
        ring(wall, wall + 0.45, cap, white, u, v, 1);
        ring(wall + 0.45, wall + 0.45, -0.2, panel, u, v, 1, cap, undefined);
      }
    }
  }
  for (const { from, to } of sides) {
    const l = Math.hypot(to.x - from.x, to.z - from.z), tx = (to.x - from.x) / l, tz = (to.z - from.z) / l;
    const strip = (s0: number, s1: number, d0: number, d1: number, lift: number, color: THREE.Color) => {
      for (let s = s0; s < s1; s += 4) {
        const e = Math.min(s1, s + 4), p = (a: number, d: number) => at(from.x + tx * a + tz * d, from.z + tz * a - tx * d, lift);
        q.add(p(s, d0), p(e, d0), p(e, d1), p(s, d1), color, UP);
      }
    };
    for (let d = -13; d < 13; d += 13) strip(wall + 0.5, l, d, d + 13, 0.03, paving);
    for (const d of [-6, 0]) strip(wall + 0.5, l, d, d + 6, 0.06, road);
    for (let s = wall + 6; s < l - 4; s += 8) strip(s, s + 3.6, -0.11, 0.11, 0.09, white);
  }
  const mesh = new THREE.Mesh(q.build(), asRoad(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 })));
  mesh.receiveShadow = true;
  scene.add(mesh);
  buildIslands(site, track.rounds, TRACK.island);
}

/** `glow` lights the sign from within. */
export function banner(text: string, bg: string, fg: string, w: number, h: number, glow = false) {
  const c = document.createElement('canvas'), g = c.getContext('2d')!;
  c.width = 1024; c.height = Math.round((1024 * h) / w);
  g.fillStyle = bg;
  g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = fg;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  let size = c.height * 0.62;
  g.font = `700 ${size}px Inter, Arial, sans-serif`;
  size *= Math.min(1, 900 / g.measureText(text).width);
  g.font = `700 ${size}px Inter, Arial, sans-serif`;
  g.fillText(text, 512, c.height * 0.53);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshLambertMaterial(glow ? { map: t, emissiveMap: t, emissive: 0xffffff, emissiveIntensity: 0.75 } : { map: t }));
}

/** Group placed beside the track with +z pointing along it and +x to the left. */
export function anchor(track: Road, s: number, d: number) {
  const p = track.pose(s, d), g = new THREE.Group();
  g.position.set(p.x, track.height(p.x, p.z), p.z);
  g.rotation.y = p.heading;
  return g;
}

/** Names of the signs over the checkpoints, in Race and in Drift. */
export const SIGNS = { race: 'racesigns', drift: 'driftsigns' };

function buildTrackside(site: Site, track: Track) {
  const { scene, theme, posters } = site;
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true }), [main, accent, third] = theme.wall;
  const css = (c: number) => `#${c.toString(16).padStart(6, '0')}`;
  const solid = (parts: THREE.BufferGeometry[]) => {
    const m = new THREE.Mesh(merge(parts), mat);
    m.castShadow = m.receiveShadow = true;
    return m;
  };

  // An arch over the start line and each checkpoint
  for (let i = 0; i < CHECKPOINTS; i++) {
    const finish = i === 0, arch = anchor(track, (i / CHECKPOINTS) * track.length + (finish ? 0.5 : 0), 0), beam = finish ? accent : third;
    arch.add(solid([
      box(0.7, 9, 0.7, 12.2, 3.5, 0, main), box(0.7, 9, 0.7, -12.2, 3.5, 0, main),
      box(25.2, 2.4, 0.6, 0, 8.2, 0, beam), box(25.6, 0.3, 0.9, 0, 9.5, 0, main),
    ]));
    const texts = { [SIGNS.race]: finish ? `${track.map.name.toUpperCase()}  ·  DOVÁŽKA ${CHECKPOINTS}` : `DOVÁŽKA ${i}`, [SIGNS.drift]: finish ? `${track.map.name.toUpperCase()}  ·  CÍL` : `SEKTOR ${i}` };
    for (const [name, text] of Object.entries(texts)) for (const side of [1, -1]) {
      const sign = banner(text, css(beam), '#fff6df', 20, 2, theme.night);
      sign.name = name;
      sign.visible = name === SIGNS.race;
      sign.position.set(0, 8.2, -0.32 * side);
      if (side > 0) sign.rotation.y = Math.PI;
      arch.add(sign);
    }
    scene.add(arch);
  }

  // Chevron boards on the outside of the corners
  const chevrons: THREE.BufferGeometry[] = [], m = new THREE.Matrix4(), e = new THREE.Euler();
  for (let i = 0; i < track.samples.length; i += 5) {
    const p = track.samples[i];
    if (Math.abs(p.k) < 0.013) continue;
    const out = p.k > 0 ? -1 : 1, pose = track.pose(p.s, out * 12.6), dir = out > 0 ? 1 : -1;
    m.makeRotationFromEuler(e.set(0, pose.heading + (out > 0 ? -Math.PI / 2 : Math.PI / 2), 0));
    m.setPosition(pose.x, track.height(pose.x, pose.z) + 1.9, pose.z);
    chevrons.push(box(3.4, 1.7, 0.15, 0, 0, 0, 0x17181b).applyMatrix4(m));
    for (const x of [-0.8, 0.7]) for (const y of [1, -1]) {
      chevrons.push(box(1.05, 0.34, 0.2, 0, 0, 0, 0xffc928).rotateZ(-y * dir * 0.75).translate(x, y * 0.33, 0.02).applyMatrix4(m));
    }
  }
  scene.add(solid(chevrons));

  // Billboards on the straights, turned back towards oncoming cars and in to the road
  const count = Math.round(track.length / 170);
  for (let i = 0; i < count; i++) {
    const s = ((i + 0.45) / count) * track.length, side = i % 2 ? 1 : -1, wide = i % 4 < 2;
    if (Math.abs(track.at(Math.round(s / track.step)).k) > 0.004 || track.onRound(s, 6)) continue;
    const { x, z, heading } = track.pose(s, side * 13.4);
    if (!dry(site, x, z, 3)) continue;
    posters.billboard(m.makeRotationY(heading + Math.PI + side * (wide ? 0.7 : 0.5)).setPosition(x, track.height(x, z), z), wide);
  }
}
