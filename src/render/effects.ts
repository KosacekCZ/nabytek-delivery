import * as THREE from 'three';

const MAX = 260;

/** Pooled soft particles for tyre smoke and dust. */
export class Smoke {
  private pos = new Float32Array(MAX * 3);
  private col = new Float32Array(MAX * 4);
  private size = new Float32Array(MAX);
  private vel = new Float32Array(MAX * 3);
  private life = new Float32Array(MAX);
  private next = 0;
  private geo = new THREE.BufferGeometry();

  constructor(scene: THREE.Scene) {
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    this.geo.setAttribute('tone', new THREE.BufferAttribute(this.col, 4));
    this.geo.setAttribute('size', new THREE.BufferAttribute(this.size, 1));
    const points = new THREE.Points(this.geo, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      vertexShader: `attribute vec4 tone; attribute float size; varying vec4 c;
        void main(){ c = tone; vec4 p = modelViewMatrix * vec4(position, 1.); gl_Position = projectionMatrix * p; gl_PointSize = min(size * 620. / -p.z, 220.); }`,
      fragmentShader: `varying vec4 c; void main(){ float r = length(gl_PointCoord - .5) * 2.; gl_FragColor = vec4(c.rgb, c.a * smoothstep(1., .2, r)); }`,
    }));
    points.frustumCulled = false;
    scene.add(points);
  }

  emit(x: number, y: number, z: number, color: THREE.Color, alpha: number, up = 0) {
    const i = this.next;
    this.next = (i + 1) % MAX;
    this.pos.set([x, y, z], i * 3);
    this.vel.set([(Math.random() - 0.5) * 2, 0.8 + up + Math.random(), (Math.random() - 0.5) * 2], i * 3);
    this.col.set([color.r, color.g, color.b, alpha], i * 4);
    this.size[i] = 0.7;
    this.life[i] = 1;
  }

  update(dt: number) {
    for (let i = 0; i < MAX; i++) {
      if (this.life[i] <= 0) continue;
      this.life[i] -= dt * 1.5;
      for (let j = 0; j < 3; j++) this.pos[i * 3 + j] += this.vel[i * 3 + j] * dt;
      this.size[i] += dt * 2.6;
      this.col[i * 4 + 3] *= Math.exp(-2.6 * dt);
      if (this.life[i] <= 0) this.size[i] = 0;
    }
    for (const k of ['position', 'tone', 'size']) this.geo.attributes[k].needsUpdate = true;
  }

  clear() {
    this.life.fill(0);
    this.size.fill(0);
  }
}

const MARKS = 1400;

/** Tyre marks: a ring buffer of quads joined to each wheel's previous position. */
export class SkidMarks {
  private pos = new Float32Array(MARKS * 12);
  private next = 0;
  private last = new Map<string, THREE.Vector3[]>();
  private geo = new THREE.BufferGeometry();

  /** `snow` makes them look like ruts. */
  constructor(scene: THREE.Scene, snow = false) {
    const index: number[] = [];
    for (let i = 0; i < MARKS; i++) index.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4 + 2, i * 4 + 1, i * 4 + 3);
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    this.geo.setIndex(index);
    const mesh = new THREE.Mesh(this.geo, new THREE.MeshBasicMaterial({
      color: snow ? 0x4c535c : 0x101114, transparent: true, opacity: snow ? 0.42 : 0.38, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2,
    }));
    mesh.frustumCulled = false;
    scene.add(mesh);
  }

  mark(key: string, p: THREE.Vector3, rightX: number, rightZ: number) {
    const edge = [-0.14, 0.14].map((o) => new THREE.Vector3(p.x + rightX * o, p.y + 0.06, p.z + rightZ * o));
    const prev = this.last.get(key);
    if (prev && prev[0].distanceToSquared(edge[0]) < 0.2) return;
    if (prev && prev[0].distanceToSquared(edge[0]) < 16) {
      [...prev, ...edge].forEach((v, i) => v.toArray(this.pos, this.next * 12 + i * 3));
      this.next = (this.next + 1) % MARKS;
      this.geo.attributes.position.needsUpdate = true;
    }
    this.last.set(key, edge);
  }

  lift(key: string) {
    this.last.delete(key);
  }

  clear() {
    this.pos.fill(0);
    this.last.clear();
    this.geo.attributes.position.needsUpdate = true;
  }
}
