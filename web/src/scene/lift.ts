// One lift: a car on a rope, between two rails with teeth. A tooth is a hundredth of the vault's number.
//
// The white part is Otis's idea of 1854. A leaf spring sits on the roof and the rope pulls it up by the
// middle, so its ends stay clear of the rails. When the rope goes, the spring snaps flat and its ends
// shoot into the teeth. Without it the car has only the rope.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { Rope } from './rope';
import { Sign } from './paint';
import { SCALE, TOOTH } from './size';

export const CAR = { w: 4.1, h: 2.9, d: 2.1 };
const RAIL = CAR.w / 2 + 0.62;
const GRAVITY = 23;
const LEAF = RAIL - 0.3;

/** `ink` is the iron, `paint` the numbers on the car. */
export type Palette = { wall: string; car: string; ink: string; paint: string; cover: string; rope: string; ropeDark: string };
export type LiftSize = { /** Units of height for a whole 1.00. */ unit?: number; scale?: number; name?: string };
type Patch = <M extends THREE.Material>(m: M) => M;

/** A leaf of the spring: a thin box bent into a bow. Its length stays the same, so a flatter one reaches further. */
class Leaf {
  readonly mesh: THREE.Mesh;
  private readonly rest: Float32Array;
  constructor(
    material: THREE.Material,
    private part: number,
    private drop: number,
  ) {
    const g = new THREE.BoxGeometry(2, 0.13, 0.62, 28, 1, 1);
    this.rest = Float32Array.from(g.getAttribute('position').array);
    this.mesh = new THREE.Mesh(g, material);
    this.mesh.castShadow = this.mesh.receiveShadow = true;
  }
  bend(bow: number) {
    const reach = reachOf(bow) * this.part;
    const p = this.mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) {
      const u = this.rest[i * 3];
      const slope = Math.atan2(-2 * bow * u * this.part * this.part, reach);
      const off = this.rest[i * 3 + 1];
      p.setXYZ(i, u * reach - Math.sin(slope) * off, bow * (1 - (u * this.part) ** 2) + Math.cos(slope) * off - this.drop, this.rest[i * 3 + 2]);
    }
    p.needsUpdate = true;
    this.mesh.geometry.computeVertexNormals();
  }
}
const reachOf = (bow: number) => LEAF / (1 + (2 / 3) * (bow / LEAF) ** 2);
const TAUT = 1.12;
const FLAT = 0.1;

export type Mode = 'hang' | 'fall' | 'still' | 'wind' | 'pull';
export type LiftEvents = { crash?: (l: Lift) => void; bite?: (l: Lift) => void; arrive?: (l: Lift) => void; tick?: (l: Lift) => void };

export class Lift {
  readonly group = new THREE.Group();
  readonly car = new THREE.Group();
  readonly plate: Sign;
  private readonly title: Sign | null = null;
  private readonly unit: number;
  readonly scale: number;
  readonly rope: Rope;
  on: LiftEvents = {};
  mode: Mode = 'hang';
  y = 0;
  speed = 0;
  private spring = new THREE.Group();
  private leaves: Leaf[];
  private pawls: THREE.Mesh[] = [];
  private bow = TAUT;
  private bowSpeed = 0;
  private stop = -100;
  private from = 0;
  private to = 0;
  private wound = 0;
  private windFor = 1;
  private jolt = 0;
  private joltAt = 0;
  private coverIn = 0;
  private lean = 0;
  private bent = 0;
  private leanSpeed = 0;
  private lastTooth = 0;
  private seen = '';
  /** Whether the spring is on. */
  cover = false;
  ropeTop = 14;

  constructor(
    palette: Palette,
    patch: Patch,
    readonly x = 0,
    { unit = SCALE, scale = 1, name }: LiftSize = {},
  ) {
    this.unit = unit;
    this.scale = scale;
    const enamel = patch(new THREE.MeshPhysicalMaterial({ color: palette.car, roughness: 0.42, clearcoat: 0.55, clearcoatRoughness: 0.28 }));
    const iron = patch(new THREE.MeshStandardMaterial({ color: palette.ink, roughness: 0.55, metalness: 0.25 }));
    const white = patch(new THREE.MeshPhysicalMaterial({ color: palette.cover, roughness: 0.35, clearcoat: 0.6, clearcoatRoughness: 0.2 }));
    const add = (g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, to: THREE.Group = this.car) => {
      const mesh = new THREE.Mesh(g, m);
      mesh.position.set(x, y, z);
      mesh.castShadow = mesh.receiveShadow = true;
      to.add(mesh);
      return mesh;
    };
    // The car, hung in a frame of iron.
    add(new RoundedBoxGeometry(CAR.w, CAR.h, CAR.d, 4, 0.16), enamel, 0, 0, 0);
    const top = CAR.h / 2;
    for (const s of [-1, 1]) {
      add(new RoundedBoxGeometry(0.2, CAR.h + 0.7, 0.72, 2, 0.05), iron, s * (CAR.w / 2 + 0.09), 0.1, 0);
      for (const y of [-top + 0.1, top + 0.18]) add(new RoundedBoxGeometry(0.3, 0.34, 0.86, 2, 0.05), iron, s * (CAR.w / 2 + 0.24), y, 0);
    }
    add(new RoundedBoxGeometry(CAR.w + 0.5, 0.26, 0.8, 2, 0.06), iron, 0, top + 0.28, 0);
    add(new RoundedBoxGeometry(CAR.w + 0.5, 0.2, 0.8, 2, 0.06), iron, 0, -top - 0.14, 0);
    const ring = add(new THREE.TorusGeometry(0.2, 0.07, 10, 24), iron, 0, top + 0.56, 0);
    this.ring = ring;
    // The cover.
    this.leaves = [new Leaf(white, 1, 0), new Leaf(white, 0.72, 0.15), new Leaf(white, 0.44, 0.3)];
    for (const l of this.leaves) this.spring.add(l.mesh);
    this.clamp = add(new RoundedBoxGeometry(0.42, 0.52, 0.78, 2, 0.06), white, 0, 0, 0, this.spring);
    for (const s of [-1, 1]) {
      const shape = new THREE.Shape([
        new THREE.Vector2(-0.5, 0.15),
        new THREE.Vector2(0.18, 0.15),
        new THREE.Vector2(0.36, -0.13),
        new THREE.Vector2(-0.5, -0.13),
      ]);
      const g = new THREE.ExtrudeGeometry(shape, { depth: 0.62, bevelEnabled: true, bevelSize: 0.03, bevelThickness: 0.03, bevelSegments: 2 });
      g.translate(0, 0, -0.31);
      if (s < 0) g.rotateY(Math.PI);
      this.pawls.push(add(g, white, 0, 0, 0, this.spring));
    }
    this.spring.position.y = top + 0.62;
    this.spring.visible = false;
    this.car.add(this.spring);

    this.plate = new Sign('1.0000', palette.paint, 300, patch);
    this.car.add(this.plate.mesh);
    if (name) {
      this.title = new Sign(name, palette.paint, 200, patch);
      this.title.place(0, CAR.h * 0.27, CAR.d / 2 + 0.012, CAR.w * 0.84, 0.72);
      this.car.add(this.title.mesh);
    }
    this.write('1.00');

    this.rope = new Rope(palette.rope, palette.ropeDark, 0.09, patch);
    this.group.add(this.car, this.rope.group);
    this.group.position.x = x;
    this.group.scale.setScalar(scale);
  }
  private high(value: number) {
    return ((value - 1) * this.unit) / this.scale;
  }
  /** The height of its middle in the shaft. */
  get at() {
    return this.group.position.y + this.y * this.scale;
  }
  private ring: THREE.Mesh;
  private clamp: THREE.Mesh;

  write(text: string) {
    if (text === this.seen) return;
    this.seen = text;
    this.plate.write(text);
    this.plate.place(0, this.title ? -CAR.h * 0.17 : 0, CAR.d / 2 + 0.012, CAR.w * (this.title ? 0.84 : 0.9), CAR.h * 0.5);
  }

  /** Where the rope is tied. */
  private hitch() {
    const local = this.cover && this.stays === null ? this.spring.position.y + this.bow + 0.02 : CAR.h / 2 + 0.7;
    return new THREE.Vector3(0, this.y + local, 0);
  }
  private above() {
    return new THREE.Vector3(0, this.y + this.ropeTop, 0);
  }

  hang(value: number, cover: boolean) {
    this.mode = 'hang';
    this.y = this.high(value);
    this.speed = 0;
    this.jolt = 0;
    this.bent = 0;
    if (cover && !this.cover) this.coverIn = 1;
    this.cover = cover;
    this.bow = TAUT;
    this.lastTooth = Math.floor(this.y / TOOTH);
    this.rope.tight(this.hitch(), this.above());
  }
  /** Cuts the rope at a height in the world. The car comes to rest at `value`. */
  cut(value: number, at?: number, push = 1) {
    if (this.mode !== 'hang') return;
    const [from, to] = [this.hitch(), this.above()];
    this.rope.sever(from, to, Math.min(to.y - 1, Math.max(from.y + 0.8, at === undefined ? from.y + 2.4 : at / this.scale)), push);
    this.topFixed = to;
    this.mode = 'fall';
    this.stop = this.high(value);
    this.speed = 0;
    this.leanSpeed = push * 0.25;
  }
  private topFixed = new THREE.Vector3();
  /** Turns the car up (or down) to a value, as a winch would. */
  wind(value: number, seconds: number) {
    this.mode = 'wind';
    this.from = this.y;
    this.to = this.high(value);
    this.wound = 0;
    this.windFor = seconds;
  }
  /** Lets go of the car with the rope still on it. */
  drop(value: number) {
    this.mode = 'fall';
    this.stop = this.high(value);
    this.speed = 0;
  }
  /** Leaves the spring in the teeth where a car of this value would stand, while the car itself goes elsewhere. */
  leave(value: number | null) {
    this.stays = value === null ? null : this.high(value);
  }
  private stays: number | null = null;
  /** The height of the spring in the shaft. */
  get springAt() {
    return this.group.position.y + ((this.stays ?? this.y) + CAR.h / 2 + 0.62) * this.scale;
  }
  /** Moves the car after a hand that pulls it. */
  pull(value: number) {
    if (this.rope.cut) this.hang(value, this.cover);
    this.mode = 'pull';
    this.to = this.high(value);
  }
  /** Gives the car a push. */
  sway(push: number) {
    this.leanSpeed += push;
  }

  get value() {
    return 1 + (this.y * this.scale) / this.unit;
  }

  step(dt: number) {
    if (this.mode === 'fall') {
      this.speed -= GRAVITY * dt;
      this.y += this.speed * dt;
      if (this.y <= this.stop) {
        const hard = Math.min(1, -this.speed / 20);
        this.y = this.stop;
        this.mode = 'still';
        this.jolt = this.cover ? 0.16 : 0.1 + hard * 0.34;
        this.joltAt = 0;
        this.bent = this.cover ? 0 : 0.034 * Math.sign(this.leanSpeed || 1);
        this.leanSpeed += (this.cover ? 0.5 : 1.4) * (Math.random() > 0.5 ? 1 : -1);
        (this.cover ? this.on.bite : this.on.crash)?.(this);
      }
    } else if (this.mode === 'wind') {
      this.wound = Math.min(1, this.wound + dt / this.windFor);
      const p = this.wound < 0.5 ? 4 * this.wound ** 3 : 1 - (-2 * this.wound + 2) ** 3 / 2;
      this.y = this.from + (this.to - this.from) * p;
      if (this.wound === 1) {
        this.mode = this.rope.cut ? 'still' : 'hang';
        this.on.arrive?.(this);
      }
    }
    if (this.mode === 'pull') {
      this.y += (this.to - this.y) * (1 - Math.exp(-dt * 14));
      if (Math.abs(this.to - this.y) < 0.002) {
        this.y = this.to;
        this.mode = 'hang';
        this.on.arrive?.(this);
      }
    }
    const tooth = Math.floor(this.y / TOOTH);
    if (tooth !== this.lastTooth) {
      this.lastTooth = tooth;
      this.on.tick?.(this);
    }
    // The spring: pulled into a bow by the rope, thrown flat without it.
    const goal = this.rope.cut || this.stays !== null ? FLAT : TAUT;
    this.bowSpeed += ((goal - this.bow) * 1500 - this.bowSpeed * 46) * dt;
    this.bow += this.bowSpeed * dt;
    this.coverIn = Math.max(0, this.coverIn - dt * 1.9);

    this.joltAt += dt;
    const shake = this.jolt * Math.exp(-this.joltAt * 7) * Math.sin(this.joltAt * 34);
    this.leanSpeed += ((this.bent - this.lean) * 90 - this.leanSpeed * 7) * dt;
    this.lean += this.leanSpeed * dt;
    const drawn = this.y + Math.abs(shake);

    this.car.position.set(0, drawn, 0);
    this.car.rotation.z = THREE.MathUtils.clamp(this.lean, -0.05, 0.05) * (this.cover && this.mode === 'still' ? 0.35 : 1);
    this.spring.visible = this.cover;
    this.ring.visible = !this.cover || this.stays !== null;
    if (this.cover) {
      const fall = this.coverIn ** 2;
      this.spring.position.y = CAR.h / 2 + 0.62 + fall * 5 + (this.stays === null ? 0 : this.stays - drawn);
      this.leaves.forEach((l) => l.bend(this.bow));
      this.clamp.position.y = this.bow - 0.14;
      const reach = reachOf(this.bow);
      const slope = Math.atan2(2 * this.bow, reach);
      this.pawls.forEach((p, i) => {
        const s = i ? 1 : -1;
        p.position.set(s * (reach - 0.06), 0, 0);
        p.rotation.z = -s * slope * 0.55;
      });
    }
    if (this.rope.cut)
      this.rope.step(
        dt,
        new THREE.Vector3(0, drawn + CAR.h / 2 + (this.cover ? 0.9 + this.bow : 0.74), 0),
        this.topFixed,
        drawn + CAR.h / 2 + 0.5,
        CAR.w / 2 + 0.3,
      );
  }
  draw() {
    if (this.rope.cut) this.rope.draw();
    else this.rope.tight(this.hitch().setY(this.hitch().y), this.above());
  }
  dispose() {
    this.rope.dispose();
    this.plate.dispose();
    this.title?.dispose();
  }
}

/** The two rails of a lift, from one height to another. */
export function rails(palette: Palette, patch: Patch, x: number, low: number, high: number) {
  const group = new THREE.Group();
  const iron = patch(new THREE.MeshStandardMaterial({ color: palette.ink, roughness: 0.5, metalness: 0.3 }));
  const count = Math.ceil((high - low) / TOOTH);
  const start = Math.round(low / TOOTH) * TOOTH;
  const long = count * TOOTH;
  const tooth = new THREE.Shape([
    new THREE.Vector2(0.02, 0),
    new THREE.Vector2(-0.3, 0),
    new THREE.Vector2(-0.3, -0.05),
    new THREE.Vector2(0.02, -TOOTH * 0.94),
  ]);
  const g = new THREE.ExtrudeGeometry(tooth, { depth: 0.56, bevelEnabled: true, bevelSize: 0.012, bevelThickness: 0.02, bevelSegments: 1 });
  g.translate(0, 0, -0.28);
  const flipped = g.clone().rotateY(Math.PI);
  const at = new THREE.Matrix4();
  for (const s of [-1, 1]) {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(0.34, long, 0.74), iron);
    bar.position.set(x + s * (RAIL + 0.19), start + long / 2, 0);
    const flange = new THREE.Mesh(new THREE.BoxGeometry(0.12, long, 1.5), iron);
    flange.position.set(x + s * (RAIL + 0.4), start + long / 2, -0.3);
    const teeth = new THREE.InstancedMesh(s > 0 ? g : flipped, iron, count);
    // The top of a tooth is where a pawl comes to rest: the level of the spring's ends when the car stands at a hundredth.
    const level = CAR.h / 2 + 0.62 - 0.14;
    for (let i = 0; i < count; i++) teeth.setMatrixAt(i, at.makeTranslation(x + s * RAIL, start + i * TOOTH + (level % TOOTH), 0));
    for (const m of [bar, flange, teeth]) {
      m.castShadow = m.receiveShadow = true;
      m.frustumCulled = false;
      group.add(m);
    }
  }
  return group;
}
