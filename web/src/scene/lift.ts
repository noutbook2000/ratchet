// One lift: a car on a rope, between two rails with teeth. A tooth is a hundredth of the vault's number.
//
// The white part is Otis's idea of 1854. A leaf spring sits on the roof and the rope pulls it up by the
// middle, so its ends stay clear of the rails. When the rope goes, the spring snaps flat and its ends
// shoot into the teeth. Without it the car has only the rope.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { add, block, bolts, channel, clevis, cutOut, PIN, type Bolt } from './parts';
import { LOOP, Rope } from './rope';
import { FLAT, SOLE, Spring, TAUT } from './spring';
import { Sign } from './paint';
import type { Track } from './rails';
import { SCALE, TOOTH } from './size';

export const CAR = { w: 4.1, h: 2.9, d: 2.1 };
const ROOF = CAR.h / 2;
/** Above the middle of the car: the top of its iron beam, and the zero of the spring that sits on it. */
const BEAM = ROOF + 0.42;
const SEAT = ROOF + 0.62;
export const TRACK: Track = { rail: CAR.w / 2 + 0.62, bite: 0.3, level: SEAT - SOLE };
const GRAVITY = 23;
/** The front of the plate with the number. */
const FACE = CAR.d / 2 + 0.06;

/** `ink` is the iron, `metal` how much it shines, `paint` the numbers on the car, `dark` what is left where no light gets. */
export type Palette = {
  wall: string;
  car: string;
  ink: string;
  metal?: number;
  dark: string;
  paint: string;
  cover: string;
  rope: string;
  ropeDark: string;
  /** A dark room, lit like a studio. */
  studio?: boolean;
};
export type LiftSize = {
  /** Units of height for a whole 1.00. */ unit?: number;
  scale?: number;
  name?: string;
  /** Hangs in no shaft, so it needs no shoes. */ bare?: boolean;
};
export type Patch = <M extends THREE.Material>(m: M) => M;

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
  private spring: Spring;
  private ring: THREE.Group;
  /** The plate with the number, around its first screw. */
  private front = new THREE.Group();
  private face = new THREE.Group();
  private loose = 0;
  private looseSpeed = 0;
  private broken = false;
  private tip = 0;
  private tipSpeed = 0;
  private truth = 1;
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
    { unit = SCALE, scale = 1, name, bare }: LiftSize = {},
  ) {
    this.unit = unit;
    this.scale = scale;
    const { metal = 0.3 } = palette;
    const enamel = patch(new THREE.MeshPhysicalMaterial({ color: palette.car, roughness: 0.42, clearcoat: 0.6, clearcoatRoughness: 0.22 }));
    const iron = patch(new THREE.MeshStandardMaterial({ color: palette.ink, roughness: 0.42, metalness: metal }));
    const white = patch(new THREE.MeshPhysicalMaterial({ color: palette.cover, roughness: 0.4, clearcoat: 0.5, clearcoatRoughness: 0.25 }));
    const { car } = this;
    // The car: a box with a plate screwed to its front, where the number is.
    add(car, new RoundedBoxGeometry(CAR.w, CAR.h, CAR.d, 4, 0.14), enamel);
    // It hangs on its first screw: the others give way when the car hits the floor.
    const hole = { x: -CAR.w / 2 + 0.29, y: CAR.h / 2 - 0.29 };
    this.front.position.set(hole.x, hole.y, 0);
    this.face.position.set(-hole.x, -hole.y, 0);
    this.front.add(this.face);
    car.add(this.front);
    add(car, block(CAR.w - 0.3, CAR.h - 0.3, 0.02, 0.01), new THREE.MeshBasicMaterial({ color: palette.dark }), 0, 0, CAR.d / 2);
    add(this.face, block(CAR.w - 0.26, CAR.h - 0.26, 0.12, 0.05), enamel, 0, 0, CAR.d / 2);
    const heads: Bolt[] = [];
    for (const x of [-1, 1]) for (const y of [-1, 1]) heads.push([x * hole.x, y * hole.y, FACE]);
    bolts(this.face, iron, heads, 0.055, 0.03);
    // The frame it hangs in: channels above and below, bars at the sides, plates over the corners, shoes on the rails.
    const beam = channel(CAR.w + 0.5, 0.28, 0.22);
    const more: Bolt[] = [];
    for (const [y, h] of [
      [ROOF + 0.28, 1],
      [-ROOF - 0.16, 0.78],
    ]) {
      const front = add(car, beam, iron, 0, y, 0.24);
      const back = add(car, beam, iron, 0, y, -0.24);
      back.rotation.y = Math.PI;
      front.scale.y = back.scale.y = h;
      for (const x of [-1.25, -0.42, 0.42, 1.25]) more.push([x, y, 0.295]);
    }
    const corner = new THREE.Shape();
    corner.moveTo(-0.17, 0.2);
    corner.lineTo(0.3, 0.2);
    corner.lineTo(0.3, 0.06);
    corner.lineTo(0.05, -0.34);
    corner.lineTo(-0.17, -0.34);
    corner.closePath();
    const plate = cutOut(corner, 0.07, 0.014);
    const shoe = cutOut(
      [
        [-0.16, -0.24],
        [0.2, -0.24],
        [0.27, -0.15],
        [0.27, 0.15],
        [0.2, 0.24],
        [-0.16, 0.24],
      ],
      0.09,
      0.014,
    );
    for (const s of [-1, 1]) {
      const x = s * (CAR.w / 2 + 0.11);
      add(car, block(0.2, CAR.h + 0.86, 0.5, 0.03), iron, x, 0.06);
      for (const [y, up] of [
        [ROOF + 0.22, 1],
        [-ROOF - 0.12, -1],
      ]) {
        const p = add(car, plate, iron, x + s * 0.03, y, 0.49);
        p.scale.set(-s, up, 1);
        more.push([x - s * 0.15, y + up * 0.1, 0.525], [x + s * 0.09, y + up * 0.1, 0.525], [x + s * 0.09, y - up * 0.2, 0.525]);
      }
      for (const y of bare ? [] : [ROOF - 0.26, -ROOF + 0.26]) {
        for (const z of [-0.37, 0.37]) add(car, shoe, iron, x + s * 0.25, y, z).scale.x = s;
        add(car, block(0.12, 0.4, 0.72, 0.02), iron, x + s * 0.12, y);
        more.push([x + s * 0.34, y + 0.1, 0.415], [x + s * 0.34, y - 0.1, 0.415]);
      }
    }
    bolts(car, iron, more, 0.062, 0.05);
    // What the rope is tied to when there is no spring.
    this.ring = new THREE.Group();
    this.ring.add(clevis(iron));
    add(this.ring, block(0.62, 0.07, 0.7, 0.02), iron, 0, -PIN - 0.03);
    this.ring.position.y = BEAM + 0.06 + PIN;
    car.add(this.ring);

    this.spring = new Spring(white, iron);
    this.spring.group.position.y = SEAT;
    this.spring.group.visible = false;
    car.add(this.spring.group);

    this.plate = new Sign('1.0000', palette.paint, 300, patch);
    this.face.add(this.plate.mesh);
    if (name) {
      this.title = new Sign(name, palette.paint, 200, patch);
      this.title.place(0, CAR.h * 0.27, FACE + 0.004, CAR.w * 0.84, 0.72);
      this.face.add(this.title.mesh);
    }
    this.write('1.00');

    this.rope = new Rope(palette.rope, palette.ropeDark, 0.105, patch, iron);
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
  write(text: string) {
    if (text === this.seen) return;
    this.seen = text;
    this.plate.write(text);
    this.plate.place(0, this.title ? -CAR.h * 0.17 : 0, FACE + 0.004, CAR.w * (this.title ? 0.84 : 0.9), CAR.h * 0.5);
  }

  /** The pin that the loop of the rope goes around, above the middle of the car. */
  private get pin() {
    return this.cover && this.stays === null ? SEAT + Spring.pin(this.bow) : BEAM + 0.06 + PIN;
  }
  /** Where the loop ends and the rope begins. */
  private hitch(y = this.y) {
    return new THREE.Vector3(Math.sin(this.tip) * LOOP, y + this.pin + Math.cos(this.tip) * LOOP, 0);
  }
  /** A car on its bolts stands at a whole tooth, the nearest one. */
  private rest(value: number) {
    const y = this.high(value);
    return this.cover ? Math.round(y / TOOTH) * TOOTH : y;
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
    this.tip = this.tipSpeed = 0;
    this.broken = false;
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
    this.stop = this.rest(value);
    this.truth = value;
    this.speed = 0;
    this.leanSpeed = push * 0.25;
    this.tipSpeed = push * 2;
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
    this.truth = value;
    this.speed = 0;
  }
  /** Leaves the spring in the teeth where a car of this value would stand, while the car itself goes elsewhere. */
  leave(value: number | null) {
    this.stays = value === null ? null : Math.round(this.high(value) / TOOTH) * TOOTH;
  }
  private stays: number | null = null;
  /** The height of the spring in the shaft. */
  get springAt() {
    return this.group.position.y + ((this.stays ?? this.y) + SEAT) * this.scale;
  }
  /** Moves the car after a hand that pulls it. */
  pull(value: number) {
    if (this.rope.cut) this.hang(value, this.cover);
    this.mode = 'pull';
    this.to = this.high(value);
  }
  /** The rope is worn thin at this height in the world, with the car at 1.00. */
  wear(at: number) {
    this.wornAt = at / this.scale;
  }
  private wornAt: number | null = null;
  /** The rope is hit at this height in the world and does not give. */
  pluck(at: number, push: number) {
    if (this.mode !== 'hang') return;
    this.rope.pluck(at / this.scale - this.hitch().y, push);
    this.leanSpeed += push * 0.12;
  }
  /** Gives the car a push. */
  sway(push: number) {
    this.leanSpeed += push;
  }

  get value() {
    if (this.mode === 'still') return this.truth;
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
        this.broken = !this.cover && hard > 0.3;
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

    this.rope.hum(dt);
    this.joltAt += dt;
    const shake = this.jolt * Math.exp(-this.joltAt * 7) * Math.sin(this.joltAt * 34);
    this.leanSpeed += ((this.bent - this.lean) * 90 - this.leanSpeed * 7) * dt;
    this.lean += this.leanSpeed * dt;
    const drawn = this.y + Math.abs(shake);
    this.looseSpeed += (((this.broken ? 0.085 : 0) - this.loose) * 60 - this.looseSpeed * 4) * dt;
    this.loose += this.looseSpeed * dt;
    this.front.rotation.z = -Math.max(0, this.loose);

    this.car.position.set(0, drawn, 0);
    this.car.rotation.z = THREE.MathUtils.clamp(this.lean, -0.05, 0.05) * (this.cover && this.mode === 'still' ? 0.35 : 1);
    this.spring.group.visible = this.cover;
    this.ring.visible = !this.cover || this.stays !== null;
    if (this.cover) {
      const fall = this.coverIn ** 2;
      this.spring.group.position.y = SEAT + fall * 5 + (this.stays === null ? 0 : this.stays - drawn);
      this.spring.set(this.bow, this.stays !== null);
    }
    // With nothing to pull it up, the loop falls over.
    if (this.rope.cut) {
      const side = Math.sign(this.tipSpeed || this.tip || 1);
      this.tipSpeed += (Math.sin(this.tip || side * 0.01) * 30 - this.tipSpeed * 3) * dt;
      this.tip += this.tipSpeed * dt;
      if (Math.abs(this.tip) > 1.35) {
        this.tip = 1.35 * Math.sign(this.tip);
        this.tipSpeed *= -0.25;
      }
      const roof = drawn + (this.cover && this.stays === null ? SEAT + this.bow + 0.36 : BEAM + 0.14);
      this.rope.step(dt, this.hitch(drawn), new THREE.Vector3(Math.sin(this.tip), Math.cos(this.tip), 0), this.topFixed, roof, CAR.w / 2 + 0.3);
    }
    this.rope.end.position.set(0, drawn + this.pin, 0);
    this.rope.end.rotation.z = -this.tip;
  }
  draw() {
    if (this.rope.cut) return this.rope.draw();
    // What is worn is a piece of the rope: it goes up and down with the car.
    this.rope.worn = this.wornAt === null ? null : this.wornAt - this.hitch(0).y;
    this.rope.tight(this.hitch(), this.above());
  }
  dispose() {
    this.rope.dispose();
    this.plate.dispose();
    this.title?.dispose();
  }
}
