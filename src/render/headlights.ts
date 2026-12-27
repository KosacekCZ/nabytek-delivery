import * as THREE from 'three';

function glowTexture() {
  const c = document.createElement('canvas'), g = c.getContext('2d')!;
  c.width = 64; c.height = 128;
  // Two soft cones side by side, brightest close to the car, which is at the bottom
  g.globalCompositeOperation = 'lighter';
  for (const x of [23, 41]) {
    const fade = g.createRadialGradient(x, 112, 2, x, 78, 62);
    fade.addColorStop(0, 'rgba(255,240,205,.6)'); fade.addColorStop(0.45, 'rgba(255,236,195,.24)'); fade.addColorStop(1, 'rgba(255,236,195,0)');
    g.fillStyle = fade;
    g.beginPath();
    g.moveTo(x - 7, 126); g.lineTo(x + 7, 126); g.lineTo(x + 23, 0); g.lineTo(x - 23, 0);
    g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

let material: THREE.MeshBasicMaterial | undefined;

/** The light a car throws on the road ahead. Add it to a car whose front is towards +z. */
export function headlightGlow() {
  material ??= new THREE.MeshBasicMaterial({
    map: glowTexture(), transparent: true, opacity: 0.6, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -10,
  });
  return new THREE.Mesh(new THREE.PlaneGeometry(7, 13).rotateX(-Math.PI / 2).rotateY(Math.PI).translate(0, 0.12, 8.2), material);
}
