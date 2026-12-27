import * as THREE from 'three';

/** The company logo redrawn as strokes, in the same coordinates as the SVG in index.html. */
const BOX = { x: 44, y: 60, w: 812, h: 188 };
const TILE_N = 'M119 181V136L160 177V132';
const WORD = 'M332 181V136L368 177V132M415 181L438 135L461 181M423 167H453M449 133H468M509 156H524a10 10 0 0 0 0-20H509V177H527a10 10 0 0 0 0-21M581 132L600 158L619 132M600 157V181M658 136H697M677 136V181M768 136H742V177H768M742 156H764M815 132V181M849 132L818 159M828 151L850 181';

export const LOGO_ASPECT = BOX.w / BOX.h;
const made = new Map<string, THREE.Material>();

/** Draw the logo with its top left corner at the origin, `width` wide. */
export function paintLogo(g: CanvasRenderingContext2D, width: number, ink: string, cut: string) {
  const k = width / BOX.w;
  g.save();
  g.scale(k, k);
  g.translate(-BOX.x, -BOX.y);
  g.fillStyle = g.strokeStyle = ink;
  g.beginPath();
  g.roundRect(45, 61, 189, 186, 44);
  g.fill();
  g.lineWidth = 11; // Heavier than the original, to stay readable at a distance.
  g.miterLimit = 8;
  g.stroke(new Path2D(WORD));
  g.strokeStyle = cut;
  g.stroke(new Path2D(TILE_N));
  g.restore();
}

/** Shared by all vehicles, so never dispose it. `ink` colours the tile and letters, `cut` the N in the tile. */
export function logoMaterial(ink: string, cut: string) {
  const key = ink + cut, known = made.get(key);
  if (known) return known;
  const c = document.createElement('canvas');
  c.width = 1024; c.height = Math.round(1024 / LOGO_ASPECT);
  paintLogo(c.getContext('2d')!, c.width, ink, cut);
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  const material = new THREE.MeshStandardMaterial({ map, transparent: true, roughness: 0.5, polygonOffset: true, polygonOffsetFactor: -2 });
  made.set(key, material);
  return material;
}
