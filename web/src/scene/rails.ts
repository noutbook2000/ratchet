// The two rails of a lift. A tooth is flat on top, where a bolt lands, and sloped below, so that a car can go up past it.
import * as THREE from 'three';
import type { Palette, Patch } from './lift';
import { add, block, bolts, cutOut, type Bolt } from './parts';
import { TOOTH } from './size';

/** Where the teeth grow from, and how long they are. */
export type Track = { rail: number; bite: number; /** Above the middle of a car: the level of its bolts. */ level: number };

export class Rails {
  readonly group = new THREE.Group();
  private teeth: THREE.InstancedMesh[] = [];
  private start: number;
  private count: number;
  private steel: THREE.Color;
  private white: THREE.Color;
  private marks: THREE.CanvasTexture | null = null;

  constructor(
    palette: Palette,
    private patch: Patch,
    private track: Track,
    low: number,
    high: number,
  ) {
    const { rail, bite, level } = track;
    this.steel = new THREE.Color(palette.ink);
    this.white = new THREE.Color(palette.cover);
    const { metal = 0.3 } = palette;
    const iron = patch(new THREE.MeshStandardMaterial({ color: palette.ink, roughness: 0.44, metalness: metal }));
    const edge = patch(new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.38, metalness: metal * 0.55 }));
    const count = (this.count = Math.ceil((high - low) / TOOTH));
    const from = Math.round(low / TOOTH) * TOOTH;
    this.start = from + (level % TOOTH);
    const long = count * TOOTH;
    const tooth = cutOut(
      [
        [0.03, 0],
        [-bite, 0],
        [-bite, -0.035],
        [0.03, -TOOTH * 0.93],
      ],
      0.58,
      0.011,
    );
    const flipped = tooth.clone().rotateY(Math.PI);
    const at = new THREE.Matrix4();
    for (const s of [-1, 1]) {
      const mid = from + long / 2;
      // The bar the teeth are cut from, a cap that holds it, and the leg that goes back to the wall.
      add(this.group, new THREE.BoxGeometry(0.2, long, 0.86), iron, s * (rail + 0.11), mid);
      add(this.group, new THREE.BoxGeometry(0.25, long, 0.1), iron, s * (rail + 0.325), mid, 0.4);
      add(this.group, new THREE.BoxGeometry(0.1, long, 1.5), iron, s * (rail + 0.4), mid, -0.35);
      const teeth = new THREE.InstancedMesh(s > 0 ? tooth : flipped, edge, count);
      for (let i = 0; i < count; i++) {
        teeth.setMatrixAt(i, at.makeTranslation(s * rail, this.start + i * TOOTH, 0));
        teeth.setColorAt(i, this.steel);
      }
      teeth.castShadow = teeth.receiveShadow = true;
      this.teeth.push(teeth);
      this.group.add(teeth);
      const heads: Bolt[] = [];
      const far: Bolt[] = [];
      for (let i = 2; i < count; i += 5) heads.push([s * (rail + 0.105), this.start + (i - 0.5) * TOOTH, 0.43]);
      bolts(this.group, iron, heads, 0.058, 0.045);
      // Brackets that hold the rail off the wall. Only a studio shows them: in a bright room they would be spots beside the words.
      for (let i = 7; palette.studio && i < count; i += 16) {
        const y = this.start + (i - 0.5) * TOOTH;
        add(this.group, block(0.36, 0.42, 0.08, 0.02), iron, s * (rail + 0.6), y, -1.05);
        add(this.group, block(0.3, 0.09, 0.62, 0.02), iron, s * (rail + 0.57), y, -1.38);
        for (const b of [0.11, -0.11]) far.push([s * (rail + 0.62), y + b, -1.01]);
      }
      if (far.length) bolts(this.group, iron, far, 0.05, 0.045);
    }
    this.group.traverse((o) => (o.frustumCulled = false));
  }
  /** Turns the teeth of the values between two into the colour of the cover, `much` from 0 to 1, with the wave running down from the top. */
  light(from: number, to: number, much: number, valueAt: (y: number) => number) {
    const c = new THREE.Color();
    for (const t of this.teeth) {
      for (let i = 0; i < this.count; i++) {
        const v = valueAt(this.start + i * TOOTH - this.track.level);
        const inside = v <= from + 0.001 && v >= to - 0.001;
        const wave = inside ? THREE.MathUtils.smoothstep(much * 1.25 - ((from - v) / (from - to)) * 1.1, 0, 0.12) : 0;
        t.setColorAt(i, c.lerpColors(this.steel, this.white, wave));
      }
      t.instanceColor!.needsUpdate = true;
    }
  }
  /** Writes the value of every tooth beside it. */
  number(from: number, to: number, color: string, valueAt: (y: number) => number) {
    const rows: { y: number; text: string }[] = [];
    for (let i = 0; i < this.count; i++) {
      const y = this.start + i * TOOTH;
      const v = valueAt(y - this.track.level);
      if (v <= from + 0.001 && v >= to - 0.001) rows.push({ y, text: v.toFixed(2) });
    }
    const px = 480;
    const wide = 0.23;
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(wide * px);
    canvas.height = Math.round(rows.length * TOOTH * px);
    const g = canvas.getContext('2d')!;
    g.fillStyle = color;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = `800 ${Math.round(px * 0.078)}px 'Anybody Variable'`;
    const top = rows[rows.length - 1].y;
    for (const r of rows) g.fillText(r.text, canvas.width / 2, (top - r.y + TOOTH * 0.45) * px);
    this.marks = new THREE.CanvasTexture(canvas);
    this.marks.colorSpace = THREE.SRGBColorSpace;
    this.marks.anisotropy = 8;
    const m = this.patch(
      new THREE.MeshStandardMaterial({ map: this.marks, transparent: true, roughness: 0.8, polygonOffset: true, polygonOffsetFactor: -2 }),
    );
    const high = rows.length * TOOTH;
    for (const s of [-1, 1]) {
      const strip = add(this.group, new THREE.PlaneGeometry(wide, high), m, s * (this.track.rail + 0.325), top - high / 2, 0.453);
      strip.castShadow = false;
    }
  }
  dispose() {
    this.marks?.dispose();
  }
}
