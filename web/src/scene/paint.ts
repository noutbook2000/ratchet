// Words and numbers painted onto things: a canvas per phrase, used as a texture.
import * as THREE from 'three';

export const FACE = "900 {}px 'Anybody Variable'";
let ready: Promise<unknown> | null = null;
/** The letters have to be there before they can be painted. */
export const lettersReady = () =>
  (ready ??= Promise.all([
    document.fonts.load(FACE.replace('{}', '80'), '0123456789.'),
    document.fonts.load(FACE.replace('{}', '80'), 'Cut it.'),
  ]).catch(() => {}));

export class Sign {
  readonly mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshStandardMaterial>;
  private canvas = document.createElement('canvas');
  private texture: THREE.CanvasTexture;
  private text = '';
  /** Width over height of the letters as painted. */
  shape = 1;
  constructor(
    text: string,
    private color: string,
    private size = 300,
    material: (m: THREE.MeshStandardMaterial) => THREE.MeshStandardMaterial = (m) => m,
  ) {
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = 8;
    this.mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      material(
        new THREE.MeshStandardMaterial({
          map: this.texture,
          transparent: true,
          roughness: 0.85,
          metalness: 0,
          polygonOffset: true,
          polygonOffsetFactor: -2,
        }),
      ),
    );
    this.mesh.receiveShadow = true;
    this.write(text);
  }
  write(text: string) {
    if (text === this.text) return;
    this.text = text;
    const c = this.canvas.getContext('2d')!;
    const font = FACE.replace('{}', String(this.size));
    c.font = font;
    c.letterSpacing = `${-this.size * 0.035}px`;
    const w = Math.max(8, Math.ceil(c.measureText(text).width + this.size * 0.06));
    const h = Math.ceil(this.size * 1.02);
    if (w !== this.canvas.width || h !== this.canvas.height) {
      this.canvas.width = w;
      this.canvas.height = h;
      this.texture.dispose();
    }
    c.clearRect(0, 0, w, h);
    c.font = font;
    c.letterSpacing = `${-this.size * 0.035}px`;
    c.fillStyle = this.color;
    c.textBaseline = 'alphabetic';
    c.fillText(text, this.size * 0.03, this.size * 0.84);
    this.shape = w / h;
    this.texture.needsUpdate = true;
  }
  /** Fits the phrase into a box around a point, `anchor` -1 left, 0 middle, 1 right. */
  place(x: number, y: number, z: number, width: number, height: number, anchor = 0) {
    const h = Math.min(height, width / this.shape);
    const w = h * this.shape;
    this.mesh.scale.set(w, h, 1);
    this.mesh.position.set(x - (anchor * w) / 2, y, z);
    return this;
  }
  dispose() {
    this.texture.dispose();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
