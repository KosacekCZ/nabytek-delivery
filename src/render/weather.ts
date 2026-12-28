import * as THREE from 'three';
import type { Theme } from './themes.ts';

/** Mark a material as part of the road, which gets glossier in rain and keeps less snow than the rest. */
export const asRoad = <T extends THREE.Material>(material: T): T => {
  material.userData.road = true;
  return material;
};
/** Mark a material that the weather leaves alone. */
export const weatherproof = <T extends THREE.Material>(material: T): T => {
  material.userData.weatherproof = true;
  return material;
};

const NOISE = `varying vec3 vPlace, vUpward;
  float speck(vec2 p){ p = fract(p * vec2(.1031, .1130)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
  float patches(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
    return mix(mix(speck(i), speck(i + vec2(1., 0.)), f.x), mix(speck(i + vec2(0., 1.)), speck(i + 1.), f.x), f.y); }
  float level(){ float n = normalize(vUpward).y;
    #ifdef DOUBLE_SIDED
      if (!gl_FrontFacing) n = -n;
    #endif
    return smoothstep(.45, .8, n); }
`;

/** Lay snow on everything that faces up, or make it wet. Call once the scenery stands; it adds no draw calls. */
export function weatherSurfaces(scene: THREE.Scene, theme: Theme) {
  const { weather } = theme;
  if (weather === 'clear') return;
  const uniforms = { skyTop: { value: new THREE.Color(theme.sky.top) }, skyLow: { value: new THREE.Color(theme.sky.horizon) } };
  const done = new Set<THREE.Material>();
  scene.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    for (const m of [o.material].flat() as THREE.Material[]) {
      const lit = m instanceof THREE.MeshLambertMaterial || m instanceof THREE.MeshPhongMaterial || m instanceof THREE.MeshStandardMaterial;
      if (!lit || m.transparent || m.userData.weatherproof || done.has(m)) continue;
      done.add(m);
      const road = !!m.userData.road;
      // More snow lies in some places than in others, and the road is driven half clear.
      const cover = weather === 'snow'
        ? `float white = level() * ${road ? '(.3 + .5 * smoothstep(.25, .8, patches(vPlace.xz * .16) * .7 + patches(vPlace.xz * .9) * .3))' : '.9'};
           diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.84, .89, .95), white);`
        : `diffuseColor.rgb *= 1. - level() * ${road ? '.42' : '.22'};`;
      const shine = weather === 'rain' && road
        ? `{ float puddle = smoothstep(.5, .68, patches(vPlace.xz * .13) * .75 + patches(vPlace.xz * .6) * .25);
             vec3 look = normalize(vPlace - cameraPosition), back = reflect(look, vec3(0., 1., 0.));
             float glance = pow(1. - clamp(-look.y, 0., 1.), 4.) * level();
             outgoingLight = mix(outgoingLight, mix(skyLow, skyTop, sqrt(clamp(back.y, 0., 1.))), glance * (.2 + .65 * puddle)); }`
        : '';
      m.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, uniforms);
        shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vPlace, vUpward;').replace('#include <begin_vertex>', `#include <begin_vertex>
          { vec4 place = vec4(transformed, 1.); vec3 upward = objectNormal;
            #ifdef USE_INSTANCING
              place = instanceMatrix * place; upward = mat3(instanceMatrix) * upward;
            #endif
            vPlace = (modelMatrix * place).xyz; vUpward = mat3(modelMatrix) * upward; }`);
        shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>\nuniform vec3 skyTop, skyLow;\n${NOISE}`)
          .replace('#include <color_fragment>', `#include <color_fragment>\n${cover}`).replace('#include <opaque_fragment>', `${shine}\n#include <opaque_fragment>`);
      };
      m.customProgramCacheKey = () => `${weather}${road}`;
      m.needsUpdate = true;
    }
  });
}

/** Size of the box of falling drops or flakes that travels with the camera, in metres. */
const BOX = new THREE.Vector3(44, 22, 44);
const FALL = {
  rain: { count: 2600, speed: new THREE.Vector3(3, -26, 1.5) },
  snow: { count: 3600, speed: new THREE.Vector3(1.6, -3.4, 0.8) },
};

/** Rain or snow in the air. The graphics card moves it all; the page only sets a few numbers per frame. */
export class Falling {
  private mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  private speed: THREE.Vector3;
  /** Where the subject was in the last frame. */
  private eye = new THREE.Vector3();
  private ahead = new THREE.Vector3();
  private moved = new THREE.Vector3();
  private seen = false;

  constructor(scene: THREE.Scene, weather: 'rain' | 'snow', night: boolean, share: number) {
    const { count, speed } = FALL[weather], geo = new THREE.InstancedBufferGeometry(), rain = weather === 'rain';
    this.speed = speed;
    geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    geo.setIndex([0, 1, 2, 0, 2, 3]);
    geo.setAttribute('seed', new THREE.InstancedBufferAttribute(Float32Array.from({ length: count * 3 }, () => Math.random()), 3));
    geo.instanceCount = Math.round(count * share);
    const tone = rain ? (night ? [0.55, 0.65, 0.8, 0.3] : [0.86, 0.91, 0.96, 0.42]) : night ? [0.72, 0.78, 0.9, 0.8] : [1, 1, 1, 0.92];
    this.mesh = new THREE.Mesh(geo, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, defines: rain ? { RAIN: 1 } : {},
      uniforms: { box: { value: BOX }, drift: { value: new THREE.Vector3() }, middle: { value: new THREE.Vector3() }, streak: { value: new THREE.Vector3() }, tone: { value: new THREE.Vector4(...tone) }, time: { value: 0 } },
      vertexShader: `attribute vec3 seed; uniform vec3 box, drift, middle, streak; uniform float time; varying vec2 at; varying float fade;
        void main(){
          at = position.xy;
          vec3 p = mod(seed * box + drift - middle, box) - box * .5;
          #ifndef RAIN
            p.xz += vec2(sin(time * 1.3 + seed.x * 40.), cos(time * 1.1 + seed.z * 40.)) * .35;
          #endif
          vec3 rim = 1. - smoothstep(.36, .5, abs(p / box)), world = p + middle;
          vec3 a = (viewMatrix * vec4(world, 1.)).xyz, along = mat3(viewMatrix) * streak * .5;
          float far = max(-a.z, .1);
          fade = rim.x * rim.y * rim.z * smoothstep(1.2, 4., far);
          #ifdef RAIN
            // A thin ribbon along the way it flies, never thinner than about a pixel
            vec3 side = normalize(cross(along, a) + 1e-6);
            a += along * position.y + side * position.x * max(.009, far * .0009);
          #else
            float size = max(.05 + .05 * seed.y, far * .002);
            a += vec3(position.xy * size, 0.) + along * position.y;
          #endif
          gl_Position = projectionMatrix * vec4(a, 1.);
        }`,
      fragmentShader: `uniform vec4 tone; varying vec2 at; varying float fade;
        void main(){
          #ifdef RAIN
            float a = 1. - at.y * at.y;
          #else
            float a = smoothstep(1., .35, length(at));
          #endif
          gl_FragColor = vec4(tone.rgb, tone.a * a * fade);
        }`,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
    scene.add(this.mesh);
  }

  /** Call after the camera has moved. `subject` is whom it follows: their speed slants the rain, not that of a camera swinging round them. `dt` is 0 while paused. */
  update(camera: THREE.Camera, subject: THREE.Vector3, dt: number) {
    const { drift, middle, streak, time } = this.mesh.material.uniforms;
    if (dt > 0) {
      this.moved.copy(subject).sub(this.eye).divideScalar(dt);
      // The first frame, and a van put back on the road, are not speed.
      if (!this.seen || this.moved.length() > 120) this.moved.set(0, 0, 0);
      this.eye.copy(subject);
      this.seen = true;
      time.value = (time.value + dt) % 1000;
      const { x, y, z } = this.speed;
      drift.value.set((drift.value.x + x * dt) % BOX.x, (drift.value.y + y * dt) % BOX.y, (drift.value.z + z * dt) % BOX.z);
      // What the eye sees in a short moment: the fall less its own movement
      streak.value.copy(this.speed).sub(this.moved).multiplyScalar('RAIN' in this.mesh.material.defines! ? 0.028 : 0.004);
    }
    camera.getWorldDirection(this.ahead).setY(0).normalize();
    middle.value.copy(camera.position).addScaledVector(this.ahead, BOX.z * 0.36);
  }

  set visible(on: boolean) { this.mesh.visible = on; }

  /** Fewer of them, for a slow computer. */
  thin() { this.mesh.geometry.instanceCount = Math.max(500, Math.round(this.mesh.geometry.instanceCount * 0.6)); }
}
