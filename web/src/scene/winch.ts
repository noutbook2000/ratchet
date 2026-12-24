// The winch that the rope comes from: a ratchet wheel, a reel of rope in front of it, and a pawl that lets it turn one way.
import * as THREE from 'three';
import type { Lift, Palette, Patch } from './lift';
import { add, block, bolts, cutOut, type Bolt } from './parts';
import { Twine } from './rope';

const TEETH = 26;
const TIP = 1.72;
const ROOT = 1.52;
const THICK = 0.105;
/** The middle of the outermost turn of rope on the reel. */
const DRUM = 1.26;
const TURNS = 3;
/** How far the reel stands in front of the wall. */
const FRONT = -0.78;
/** Where around the wheel the pawl stops it, and the pin that the pawl hangs on. */
const PAWL = 3.5;
const PIN = new THREE.Vector2(-2.12, 0.34);
const wrap = (a: number, n: number) => ((a % n) + n) % n;
/** The edge of the wheel at an angle: it climbs slowly and drops at once, so that a pawl rides up it one way and stops it the other. */
const edge = (a: number) => {
  const one = (Math.PI * 2) / TEETH;
  return TIP - (wrap(a, one) / one) * (TIP - ROOT);
};

export class Winch {
  readonly group = new THREE.Group();
  private wheel = new THREE.Group();
  private pawl = new THREE.Group();
  private line: Twine;
  /** At rest a tooth leans on the pawl. */
  private angle = wrap(PAWL, (Math.PI * 2) / TEETH) + 0.012;
  private last: number;
  /** How far the line hangs through, and how fast that changes. */
  private slack = 0;
  private slackSpeed = 0;
  private from = new THREE.Vector3();
  private to = new THREE.Vector3();

  constructor(
    palette: Palette,
    patch: Patch,
    private lift: Lift,
    x: number,
    y: number,
    wallZ: number,
  ) {
    const { metal = 0.3 } = palette;
    const iron = patch(new THREE.MeshStandardMaterial({ color: palette.ink, roughness: 0.42, metalness: metal }));
    const steel = patch(new THREE.MeshStandardMaterial({ color: '#4b5750', roughness: 0.36, metalness: 0.6 }));
    const rope = lift.rope.material;
    this.last = lift.y;
    this.group.position.set(x, y, 0);

    // The plate on the wall, and the axle that comes out of it.
    add(this.group, block(2.3, 2.7, 0.14, 0.05), iron, 0, 0, wallZ + 0.07);
    const heads: Bolt[] = [-0.95, 0.95].flatMap((x) => [-1.12, 1.12].map((y): Bolt => [x, y, wallZ + 0.14]));
    bolts(this.group, iron, heads, 0.1, 0.07);
    add(this.group, new THREE.CylinderGeometry(0.17, 0.17, 1.9, 28).rotateX(Math.PI / 2), steel, 0, 0, wallZ + 0.95);

    // The wheel with teeth.
    const rim = new THREE.Shape();
    for (let i = 0; i < TEETH; i++) {
      const [a, b] = [(i / TEETH) * Math.PI * 2, ((i + 0.985) / TEETH) * Math.PI * 2];
      if (i) rim.lineTo(Math.cos(a) * TIP, Math.sin(a) * TIP);
      else rim.moveTo(TIP, 0);
      rim.lineTo(Math.cos(b) * ROOT, Math.sin(b) * ROOT);
    }
    rim.closePath();
    add(this.wheel, cutOut(rim, 0.16, 0.02), iron, 0, 0, FRONT - 0.44);
    // The rope, wound flat, one turn outside the other, and a second layer behind it.
    for (const z of [FRONT - 0.21, FRONT])
      for (let i = 0; i < TURNS; i++) {
        const r = DRUM - i * THICK * 1.94;
        const n = Math.round(r * 190);
        const t = new Twine(n, THICK * 1.03, rope);
        t.lay((k, out) => out.set(Math.cos((k / (n - 1)) * Math.PI * 2 + i) * r, Math.sin((k / (n - 1)) * Math.PI * 2 + i) * r, z));
        this.wheel.add(t.mesh);
      }
    // What keeps it on: a hub with five arms that reach over the rope.
    const enamel = patch(new THREE.MeshPhysicalMaterial({ color: palette.car, roughness: 0.42, clearcoat: 0.6, clearcoatRoughness: 0.22 }));
    const front = new THREE.Shape();
    const ARMS = 5;
    for (let i = 0; i < ARMS; i++) {
      const a = (i / ARMS) * Math.PI * 2;
      const half = Math.PI / ARMS;
      const at = (r: number, d: number) => [Math.cos(a + d) * r, Math.sin(a + d) * r] as const;
      if (i) front.lineTo(...at(0.6, -0.3));
      else front.moveTo(...at(0.6, -0.3));
      front.lineTo(...at(1.36, -0.12));
      front.quadraticCurveTo(...at(1.5, 0), ...at(1.36, 0.12));
      front.lineTo(...at(0.6, 0.3));
      front.quadraticCurveTo(...at(0.5, half), ...at(0.6, half * 2 - 0.3));
    }
    const face = FRONT + 0.17;
    add(this.wheel, cutOut(front, 0.13, 0.028), enamel, 0, 0, face);
    const nuts = Array.from({ length: ARMS }, (_, i): Bolt => {
      const a = (i / ARMS) * Math.PI * 2;
      return [Math.cos(a) * 1.3, Math.sin(a) * 1.3, face + 0.065];
    });
    bolts(this.wheel, steel, nuts, 0.07, 0.055);
    add(this.wheel, new THREE.CylinderGeometry(0.36, 0.42, 0.2, 44).rotateX(Math.PI / 2), iron, 0, 0, face + 0.14);
    const ring = Array.from({ length: 6 }, (_, i): Bolt => {
      const a = (i / 6) * Math.PI * 2 + 0.3;
      return [Math.cos(a) * 0.27, Math.sin(a) * 0.27, face + 0.24];
    });
    bolts(this.wheel, steel, ring, 0.05, 0.04);
    bolts(this.wheel, steel, [[0, 0, face + 0.23]], 0.15, 0.13);
    this.group.add(this.wheel);

    // The pawl hangs on a pin of its own and leans on a tooth.
    const long = 0.86;
    const arm = new THREE.Shape();
    arm.moveTo(0, 0.19);
    arm.quadraticCurveTo(long * 0.6, 0.2, long, 0.02);
    arm.lineTo(long - 0.05, -0.13);
    arm.quadraticCurveTo(long * 0.5, -0.02, 0, -0.19);
    arm.absarc(0, 0, 0.19, -Math.PI / 2, Math.PI / 2, true);
    arm.closePath();
    add(this.pawl, cutOut(arm, 0.18, 0.025), steel);
    bolts(this.pawl, iron, [[0, 0, 0.09]], 0.11, 0.08);
    this.pawl.position.set(PIN.x, PIN.y, FRONT - 0.44);
    this.group.add(this.pawl);
    add(this.group, block(0.62, 0.9, 0.36, 0.05), iron, PIN.x, PIN.y + 0.05, wallZ + 0.18);
    bolts(
      this.group,
      steel,
      [0.36, -0.28].map((y): Bolt => [PIN.x, PIN.y + 0.05 + y, wallZ + 0.36]),
      0.075,
      0.06,
    );

    // The rope goes up to a wheel above the picture and comes down to the car.
    this.line = new Twine(210, THICK, rope);
    this.group.add(this.line.mesh);
    const way = new THREE.Vector2(lift.x - 0.3 - x, 9.4 - y);
    const lean = Math.atan2(way.y, way.x);
    this.from.set(-Math.sin(lean) * DRUM, Math.cos(lean) * DRUM, FRONT);
    this.to.set(way.x, way.y, 0);
    this.turn();
    this.draw();
  }
  private turn() {
    this.wheel.rotation.z = this.angle;
    const r = edge(PAWL - this.angle);
    this.pawl.rotation.z = Math.atan2(Math.sin(PAWL) * r - PIN.y, Math.cos(PAWL) * r - PIN.x);
  }
  private draw() {
    const side = new THREE.Vector3(this.to.y - this.from.y, this.from.x - this.to.x, 0).normalize();
    this.line.lay((i, out) => {
      const k = i / (this.line.rings - 1);
      out.lerpVectors(this.from, this.to, k).addScaledVector(side, 4 * k * (1 - k) * this.slack);
    });
  }
  /** Turns with the car, and says whether anything here still moves. */
  step(dt: number) {
    const { lift } = this;
    const by = lift.mode === 'wind' ? lift.y - this.last : 0;
    this.last = lift.y;
    if (by) {
      this.angle += by / DRUM;
      this.turn();
    }
    const goal = lift.rope.cut ? 0.62 : 0;
    this.slackSpeed += ((goal - this.slack) * (goal ? 60 : 400) - this.slackSpeed * (goal ? 3.2 : 26)) * dt;
    this.slack += this.slackSpeed * dt;
    const moves = Math.abs(goal - this.slack) + Math.abs(this.slackSpeed) > 0.004;
    if (moves) this.stale = true;
    return moves || by !== 0;
  }
  private stale = false;
  /** Called once per picture. */
  before() {
    if (this.stale) this.draw();
    this.stale = false;
  }
}
