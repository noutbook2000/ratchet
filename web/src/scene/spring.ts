// The cover: a leaf spring with a bolt at each end.
//
// The rope pulls the spring up by the middle, which draws its ends, and the bolts pinned to them, away from
// the rails. Without the rope the spring snaps flat and shoots both bolts into the teeth.
import * as THREE from 'three';
import { add, block, bolts, clevis, cutOut, PIN } from './parts';

/** Half the length of the longest leaf, along the bow. */
const LONG = 2.37;
export const TAUT = 1.3;
export const FLAT = 0.1;
/** The underside of a bolt, below the zero of the spring: this is what comes to rest on a tooth. */
export const SOLE = 0.14;
/** How high above the zero the pins at the ends are. */
const EYE = 0.13;
const THICK = 0.088;
const STEP = THICK + 0.012;
const WIDE = 0.31;
const PARTS = [1, 0.63, 0.43, 0.25];

const reachOf = (bow: number) => LONG / (1 + (2 / 3) * (bow / LONG) ** 2);
/** A place on the bow: `u` from -1 to 1 along the longest leaf, `off` away from its middle line. */
function onBow(bow: number, u: number, off: number) {
  const reach = reachOf(bow);
  const slope = Math.atan2(-2 * bow * u, reach);
  return { x: u * reach - Math.sin(slope) * off, y: EYE + bow * (1 - u * u) + Math.cos(slope) * off, slope };
}

/** One leaf. Its edges are broken, and it gets narrower towards a round nose. */
class Leaf {
  readonly mesh: THREE.Mesh;
  private rings: { u: number; wide: number; thick: number }[] = [];
  constructor(
    material: THREE.Material,
    private part: number,
    private drop: number,
  ) {
    const n = 56;
    const nose = part === 1 ? 0 : 0.1 / (LONG * part);
    for (let i = 0; i <= n; i++) {
      const s = (i / n) * 2 - 1;
      const u = Math.sign(s) * (1 - (1 - Math.abs(s)) ** 1.9);
      const out = Math.abs(u);
      const slim = THREE.MathUtils.smoothstep(out, part === 1 ? 0.62 : 0.55, 1);
      const round = out > 1 - nose ? Math.sqrt(Math.max(0, 1 - ((out - 1 + nose) / nose) ** 2)) : 1;
      this.rings.push({ u, wide: WIDE * (1 - slim * (part === 1 ? 0.46 : 0.3)) * Math.max(0.02, round), thick: (THICK / 2) * (1 - slim * 0.25) });
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.rings.length * 8 * 3), 3));
    const index: number[] = [];
    for (let i = 0; i < n; i++)
      for (let k = 0; k < 8; k++) {
        const [a, b, c, d] = [i * 8 + k, i * 8 + ((k + 1) % 8), (i + 1) * 8 + k, (i + 1) * 8 + ((k + 1) % 8)];
        index.push(a, b, c, b, d, c);
      }
    for (let k = 1; k < 7; k++) index.push(0, k + 1, k, n * 8, n * 8 + k, n * 8 + k + 1);
    g.setIndex(index);
    this.mesh = new THREE.Mesh(g, material);
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
  }
  bend(bow: number) {
    const p = this.mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
    this.rings.forEach(({ u, wide, thick }, i) => {
      const e = Math.min(0.02, wide / 2);
      const ring = [
        [wide - e, thick],
        [wide, thick - e],
        [wide, e - thick],
        [wide - e, -thick],
        [e - wide, -thick],
        [-wide, e - thick],
        [-wide, thick - e],
        [e - wide, thick],
      ];
      ring.forEach(([z, off], k) => {
        const at = onBow(bow, u * this.part, off - this.drop);
        p.setXYZ(i * 8 + k, at.x, at.y, z);
      });
    });
    p.needsUpdate = true;
    this.mesh.geometry.computeVertexNormals();
  }
}

export class Spring {
  readonly group = new THREE.Group();
  private leaves: Leaf[];
  private middle = new THREE.Group();
  /** What only makes sense while the spring sits on the car. */
  private onCar = new THREE.Group();
  private held: THREE.Group;
  private clips: THREE.Mesh[];
  private ends: { side: number; group: THREE.Group }[];

  constructor(white: THREE.Material, iron: THREE.Material) {
    this.leaves = PARTS.map((part, i) => new Leaf(white, part, i * STEP));
    for (const l of this.leaves) this.group.add(l.mesh);

    // The middle: the leaves between two plates, drawn together by four long bolts.
    const under = -THICK / 2 - 3 * STEP - 0.05;
    const over = THICK / 2 + 0.05;
    add(this.middle, block(0.6, 0.1, 0.84, 0.035), white, 0, over);
    add(this.middle, block(0.6, 0.1, 0.84, 0.035), white, 0, under);
    const rod = new THREE.CylinderGeometry(0.036, 0.036, over - under + 0.32, 12);
    const corners = [-1, 1].flatMap((x) => [-1, 1].map((z) => [x * 0.21, z * 0.365] as const));
    for (const [x, z] of corners) add(this.middle, rod, iron, x, (over + under) / 2, z);
    bolts(
      this.middle,
      iron,
      corners.flatMap(([x, z]) => [
        [x, over + 0.05, z, 'up'] as [number, number, number, 'up'],
        [x, under - 0.05, z, 'down'] as [number, number, number, 'down'],
      ]),
      0.075,
      0.075,
    );
    this.held = clevis(iron);
    this.held.position.y = over + 0.05 + PIN;
    this.middle.add(this.held);

    this.clips = [-1, 1].map(() => add(this.group, block(0.1, THICK + STEP + 0.07, 2 * WIDE + 0.08, 0.02), iron));

    // An end: the rolled eye of the longest leaf, a pin through it, and the bolt that hangs on the pin.
    const nose = 0.29;
    const body = cutOut(
      [
        [-0.74, 0.05 - 0.03],
        [-0.7, 0.05],
        [0.0, 0.05],
        [nose, 0.035 - SOLE],
        [nose, -SOLE],
        [-0.74, -SOLE],
      ],
      0.5,
      0.014,
    );
    const ear = new THREE.Shape();
    ear.moveTo(-0.2, 0);
    ear.lineTo(-0.105, EYE + 0.02);
    ear.absarc(0, EYE, 0.105, Math.PI, 0, true);
    ear.lineTo(0.13, 0);
    ear.closePath();
    const cheek = cutOut(ear, 0.06, 0.012);
    this.ends = [-1, 1].map((side) => {
      const g = new THREE.Group();
      add(g, body, white);
      for (const z of [-0.22, 0.22]) add(g, cheek, white, 0, 0, z);
      add(g, new THREE.CylinderGeometry(0.088, 0.088, 0.36, 20).rotateX(Math.PI / 2), white, 0, EYE);
      add(g, new THREE.CylinderGeometry(0.05, 0.05, 0.56, 16).rotateX(Math.PI / 2), iron, 0, EYE);
      bolts(g, iron, [[0, EYE, 0.25]], 0.072, 0.045);
      if (side < 0) g.scale.x = -1;
      this.group.add(g);
      return { side, group: g };
    });

    // Keepers: the bolts slide through them, so they can only go in and out.
    for (const s of [-1, 1]) {
      add(this.onCar, block(0.13, 0.27, 0.64, 0.03), iron, s * 1.7, -0.045);
      add(this.onCar, block(0.26, 0.06, 1.0, 0.02), iron, s * 1.7, -SOLE - 0.035);
      bolts(
        this.onCar,
        iron,
        [
          [s * 1.7, -SOLE - 0.005, 0.41, 'up'],
          [s * 1.7, -SOLE - 0.005, -0.41, 'up'],
        ],
        0.06,
        0.05,
      );
    }
    this.group.add(this.middle, this.onCar);
  }
  /** Bends it. `alone` is a spring that stayed in the teeth while its car went on without it. */
  set(bow: number, alone: boolean) {
    for (const l of this.leaves) l.bend(bow);
    this.middle.position.y = EYE + bow;
    this.held.visible = this.onCar.visible = !alone;
    for (const { side, group } of this.ends) group.position.x = side * reachOf(bow);
    this.clips.forEach((c, i) => {
      const at = onBow(bow, (i ? 1 : -1) * 0.5, -STEP / 2);
      c.position.set(at.x, at.y, 0);
      c.rotation.z = at.slope;
    });
  }
  /** The height of the pin that the rope is tied to. */
  static pin(bow: number) {
    return EYE + bow + THICK / 2 + 0.1 + PIN;
  }
}
