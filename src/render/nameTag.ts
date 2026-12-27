import * as THREE from 'three';

const HEIGHT = 0.036; // metres per metre from the camera

/** A driver's name on a pill that floats above the vehicle and always faces the camera. */
export class NameTag {
  readonly sprite: THREE.Sprite;
  private aspect: number;

  constructor(name: string, color: number) {
    const c = document.createElement('canvas'), g = c.getContext('2d')!, font = '600 52px Inter, Arial, sans-serif';
    g.font = font;
    const w = Math.ceil(g.measureText(name).width) + 116, h = 88;
    c.width = w; c.height = h;
    g.font = font; // Resizing the canvas resets it.
    g.fillStyle = 'rgba(12,17,29,.82)';
    g.beginPath(); g.roundRect(0, 0, w, h, h / 2); g.fill();
    g.fillStyle = `#${color.toString(16).padStart(6, '0')}`;
    g.beginPath(); g.arc(46, h / 2, 16, 0, Math.PI * 2); g.fill();
    g.lineWidth = 4; g.strokeStyle = '#fff'; g.stroke();
    g.fillStyle = '#fff';
    g.textBaseline = 'middle';
    g.fillText(name, 78, h / 2 + 4);
    const map = new THREE.CanvasTexture(c);
    map.colorSpace = THREE.SRGBColorSpace;
    this.sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map, depthWrite: false, fog: false }));
    this.sprite.center.set(0.5, 0);
    this.aspect = w / h;
  }

  /** Keep the same size on screen at any distance, shrinking only when far away. */
  fit(camera: THREE.PerspectiveCamera) {
    const far = this.sprite.getWorldPosition(at).distanceTo(camera.position);
    const size = HEIGHT * Math.min(far, 60 + (far - 60) * 0.5);
    this.sprite.scale.set(size * this.aspect, size, 1);
  }

  dispose() {
    this.sprite.material.map!.dispose();
    this.sprite.material.dispose();
  }
}
const at = new THREE.Vector3();
