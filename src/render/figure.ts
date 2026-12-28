import * as THREE from 'three';
import { Character, outfit, torsoOnly, type Worn } from './character.ts';
import { tint } from './geo.ts';
import { ELBOW_L, FOOT_L, HAND_L, HEAD, HIP_L, HIP_R, KNEE_L, SHOULDER_L, SHOULDER_R } from './ragdoll.ts';

/** From the middle of the head, and of the body, to the neck, for someone of size 1. */
const HEAD_UP = 0.381, NECK_UP = 0.36;

/** A driver with joints, who can walk and fall. The one in the van and on the title screen is a Character. */
export class Figure {
  readonly root = new THREE.Group();
  private head: THREE.Object3D;
  private torso: THREE.Mesh;
  private limbs: { mesh: THREE.Mesh; from: number; to: number; thick: number }[] = [];
  private ends: { mesh: THREE.Mesh; at: number; knee?: number }[] = [];
  private a = new THREE.Vector3(); private b = new THREE.Vector3(); private c = new THREE.Vector3();
  private side = new THREE.Vector3(); private up = new THREE.Vector3(); private front = new THREE.Vector3(); private x = new THREE.Vector3();
  private turn = new THREE.Matrix4(); private q = new THREE.Quaternion(); private readonly y = new THREE.Vector3(0, 1, 0);

  constructor(look: string, worn: Worn) {
    const wears = outfit(look), material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, side: THREE.DoubleSide });
    const add = (geo: THREE.BufferGeometry) => {
      const mesh = new THREE.Mesh(geo, material);
      mesh.castShadow = true;
      this.root.add(mesh);
      return mesh;
    };
    const person = new Character(look, false, worn);
    this.head = new THREE.Group().add(person.head);
    this.root.add(this.head);
    this.torso = add(torsoOnly(look));
    const capsule = (color: number) => tint(new THREE.CapsuleGeometry(0.078, 0.235, 3, 10), color);
    for (const k of [0, 1]) {
      this.limbs.push(
        { mesh: add(capsule(wears.top)), from: SHOULDER_L + k, to: ELBOW_L + k, thick: 1 }, { mesh: add(capsule(wears.sleeves)), from: ELBOW_L + k, to: HAND_L + k, thick: 0.85 },
        { mesh: add(capsule(wears.legs)), from: HIP_L + k, to: KNEE_L + k, thick: 1.35 }, { mesh: add(capsule(wears.shins)), from: KNEE_L + k, to: FOOT_L + k, thick: 1.05 },
      );
      this.ends.push(
        { mesh: add(tint(new THREE.SphereGeometry(0.08, 10, 8), wears.skin)), at: HAND_L + k },
        { mesh: add(tint(new THREE.SphereGeometry(1, 12, 8).scale(0.09, 0.066, 0.16).translate(0, -0.01, 0.05), wears.shoes)), at: FOOT_L + k, knee: KNEE_L + k },
      );
    }
  }

  /** Bend it into shape. `j` holds the joints in the world. */
  pose(j: Float64Array, size: number) {
    const { a, b, c, side, up } = this, at = (v: THREE.Vector3, k: number) => v.fromArray(j, k * 3);
    at(a, SHOULDER_L).add(at(c, SHOULDER_R)).multiplyScalar(0.5);
    at(b, HIP_L).add(at(c, HIP_R)).multiplyScalar(0.5);
    at(side, SHOULDER_L).sub(at(c, SHOULDER_R)).add(at(c, HIP_L)).sub(at(c, HIP_R));
    this.stand(this.torso, c.copy(a).add(b).multiplyScalar(0.5), up.copy(a).sub(b), NECK_UP * size, size);
    this.stand(this.head, at(c, HEAD), up.copy(c).sub(a), -HEAD_UP * size, size);
    for (const { mesh, from, to, thick } of this.limbs) {
      at(a, from);
      at(b, to).sub(a);
      mesh.position.copy(a).addScaledVector(b, 0.5);
      mesh.quaternion.setFromUnitVectors(this.y, c.copy(b).normalize());
      mesh.scale.set(thick * size, size, thick * size);
    }
    for (const { mesh, at: end, knee } of this.ends) {
      if (knee === undefined) { at(mesh.position, end); mesh.scale.setScalar(size); } else this.stand(mesh, at(c, end), at(up, knee).sub(c), 0, size);
    }
  }

  /** Place a part `lift` along `up` from a point, turned so that its left is as near to `side` as can be. */
  private stand(o: THREE.Object3D, at: THREE.Vector3, up: THREE.Vector3, lift: number, size: number) {
    up.normalize();
    this.front.crossVectors(this.side, up).normalize();
    this.turn.makeBasis(this.x.crossVectors(up, this.front), up, this.front);
    o.quaternion.copy(this.q.setFromRotationMatrix(this.turn));
    o.position.copy(at).addScaledVector(up, lift);
    o.scale.setScalar(size);
  }

  dispose() {
    this.root.removeFromParent();
    this.root.traverse((o) => { if (o instanceof THREE.Mesh) o.geometry.dispose(); });
    (this.torso.material as THREE.Material).dispose();
  }
}
