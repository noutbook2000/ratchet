// Painted on the brick behind the rope: a broken line from rail to rail, and "Cut" and "here" on either side of the rope.
import * as THREE from 'three';
import { FACE } from './paint';

/** The size of the painting on the wall, and where its line runs, from the top. */
export const MARK = { w: 4.7, h: 0.98, line: 0.13 };
const PX = 320;

export function cutHere(color: string, patch: (m: THREE.MeshStandardMaterial) => THREE.MeshStandardMaterial) {
  const c = document.createElement('canvas');
  [c.width, c.height] = [MARK.w * PX, MARK.h * PX];
  const g = c.getContext('2d')!;
  g.fillStyle = color;
  const [mid, y, thick] = [c.width / 2, MARK.line * PX, 0.085 * PX];
  const [dash, gap] = [0.3 * PX, 0.17 * PX];
  // From the middle outwards, so that the rope hangs in a gap and both sides are alike. The ends lean, as a blade does.
  for (const way of [-1, 1])
    for (let x = gap; x < mid; x += dash + gap) {
      const [a, b] = [mid + way * x, mid + way * Math.min(mid, x + dash)];
      const [l, r] = [Math.min(a, b), Math.max(a, b)];
      g.beginPath();
      g.moveTo(l + thick * 0.45, y - thick / 2);
      g.lineTo(r + thick * 0.45, y - thick / 2);
      g.lineTo(r - thick * 0.45, y + thick / 2);
      g.lineTo(l - thick * 0.45, y + thick / 2);
      g.fill();
    }
  const size = 0.66 * PX;
  g.font = FACE.replace('{}', String(size));
  g.letterSpacing = `${-size * 0.035}px`;
  const [low, away] = [c.height - 0.09 * PX, 0.27 * PX];
  g.textAlign = 'right';
  g.fillText('Cut', mid - away, low);
  g.textAlign = 'left';
  g.fillText('here', mid + away, low);
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(MARK.w, MARK.h),
    patch(new THREE.MeshStandardMaterial({ map, transparent: true, opacity: 0.94, roughness: 0.85, polygonOffset: true, polygonOffsetFactor: -2 })),
  );
  mesh.receiveShadow = true;
  return mesh;
}
