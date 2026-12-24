// A backer's money as a pile of cast plates on two rods: one for every thousand, thinner ones for hundreds, tens and ones.
import * as THREE from 'three';
import { Sign } from './paint';
import { add, block, bolts, cutOut } from './parts';
import type { Palette, Patch } from './lift';

const SIZES = [
  { of: 100_000, w: 6.2, h: 1.25, paint: 'car' },
  { of: 10_000, w: 5.7, h: 1.05, paint: 'rope' },
  { of: 1_000, w: 5.1, h: 0.9, paint: 'ink' },
  { of: 100, w: 4.4, h: 0.66, paint: 'cover' },
  { of: 10, w: 3.7, h: 0.5, paint: 'ink' },
  { of: 1, w: 3.1, h: 0.4, paint: 'cover' },
] as const;
/** Half the distance between the rods. */
const RODS = 1.05;
const DEEP = 2.2;
const GAP = 0.035;
type Paint = (typeof SIZES)[number]['paint'] | 'car' | 'rope';
type Plate = { group: THREE.Group; sign: Sign; of: number; paint: Paint; h: number; y: number; goal: number; speed: number; still: boolean };
/** Where plates that were taken off are out of sight. */
const AWAY = 18;

export class Weights {
  readonly group = new THREE.Group();
  private plates: Plate[] = [];
  private paints = new Map<string, THREE.Material>();
  private shapes = new Map<number, [slab: THREE.BufferGeometry, rim: THREE.BufferGeometry]>();
  /** The height of the whole pile. */
  high = 0;
  /** A plate has landed, with this much force. */
  onLand: (y: number, force: number) => void = () => {};
  private foot = 0.2;
  private sum: Sign | null = null;
  /** Plates on their way up the rods and out. */
  private leaving: (Plate & { wait: number })[] = [];
  /** With an owner the pile stands on a block that says whose it is and how much. */
  constructor(
    private patch: Patch,
    private palette: Palette,
    owner?: string,
  ) {
    const steel = patch(new THREE.MeshStandardMaterial({ color: '#8d9791', roughness: 0.3, metalness: 0.55 }));
    for (const x of [-RODS, RODS]) add(this.group, new THREE.CylinderGeometry(0.1, 0.1, 80, 24), steel, x, 40);
    if (owner) {
      this.foot = 2.3;
      const [wide, deep] = [5.9, DEEP + 0.3];
      const white = patch(new THREE.MeshPhysicalMaterial({ color: palette.cover, roughness: 0.45, clearcoat: 0.4, clearcoatRoughness: 0.3 }));
      add(this.group, block(wide, this.foot, deep, 0.1), white, 0, this.foot / 2);
      const name = new Sign(owner, palette.paint, 160, patch).place(0, this.foot * 0.77, deep / 2 + 0.005, wide * 0.8, 0.62);
      this.sum = new Sign('0', palette.paint, 260, patch);
      this.group.add(name.mesh, this.sum.mesh);
      const heads = [-1, 1].flatMap((x) => [0.25, this.foot - 0.25].map((y) => [x * (wide / 2 - 0.27), y, deep / 2] as [number, number, number]));
      bolts(this.group, steel, heads, 0.09, 0.05);
      return;
    }
    add(this.group, block(6.7, this.foot, DEEP + 0.35, 0.04), steel, 0, this.foot / 2);
    bolts(
      this.group,
      steel,
      [-3.1, 3.1].flatMap((x) => [-0.95, 0.95].map((z) => [x, this.foot, z, 'up'] as const)).map((b) => [...b]),
      0.12,
      0.09,
    );
  }
  private paint(name: Paint) {
    let m = this.paints.get(name);
    if (!m)
      this.paints.set(
        name,
        (m = this.patch(
          new THREE.MeshPhysicalMaterial({ color: this.palette[name], roughness: 0.5, metalness: 0, clearcoat: 0.4, clearcoatRoughness: 0.35 }),
        )),
      );
    return m;
  }
  /** Puts plates on or takes them off until the pile is worth this much. `top` lies above it, each part in one paint. */
  pile(amount: number, top: [amount: number, paint: Paint][] = []) {
    const plates = (worth: number, paint?: Paint) => {
      let rest = Math.max(0, Math.min(999_999, Math.floor(worth || 0)));
      return SIZES.flatMap((s) => {
        const n = Math.floor(rest / s.of);
        rest -= n * s.of;
        return Array.from({ length: n }, () => ({ ...s, paint: paint ?? s.paint }));
      });
    };
    const want = [...plates(amount), ...top.flatMap(([worth, paint]) => plates(worth, paint))];
    const kept: Plate[] = [];
    let y = this.foot;
    let wait = 0;
    const old = [...this.plates];
    for (const s of want) {
      const i = old.findIndex((p) => p.of === s.of && p.paint === s.paint);
      const p = i >= 0 ? old.splice(i, 1)[0] : this.make(s, Math.max(y, this.high) + 6 + wait++ * 1.6);
      p.goal = y + s.h / 2;
      p.still = false;
      y += s.h + GAP;
      kept.push(p);
    }
    if (this.sum) this.leaving.push(...old.reverse().map((p, i) => ({ ...p, speed: 0, wait: i * 0.16 })));
    else old.forEach((p) => this.drop(p));
    this.plates = kept;
    this.high = y;
  }
  /** How much the block says there is. */
  write(text: string) {
    this.sum?.write(text);
    this.sum?.place(0, this.foot * 0.36, (DEEP + 0.3) / 2 + 0.005, 4.4, 1.15);
  }
  private drop(p: Plate) {
    this.group.remove(p.group);
    p.sign.dispose();
  }
  private make(s: { of: number; w: number; h: number; paint: Paint }, y: number): Plate {
    const group = new THREE.Group();
    let shape = this.shapes.get(s.of);
    if (!shape) this.shapes.set(s.of, (shape = [slab(s.w, s.h), rim(s.w, s.h)]));
    const m = this.paint(s.paint);
    add(group, shape[0], m);
    add(group, shape[1], m, 0, 0, DEEP / 2 + 0.02);
    const sign = new Sign(s.of.toLocaleString('en-US'), s.paint === 'ink' ? '#ffffff' : this.palette.paint, 200, this.patch);
    sign.place(0, 0, DEEP / 2 + 0.004, s.w * 0.66, s.h * 0.66);
    group.add(sign.mesh);
    group.position.y = y;
    group.rotation.y = (Math.random() - 0.5) * 0.045;
    this.group.add(group);
    return { group, sign, of: s.of, paint: s.paint, h: s.h, y, goal: y, speed: 0, still: false };
  }
  step(dt: number) {
    let busy = this.leaving.length > 0;
    for (const p of this.leaving) {
      if ((p.wait -= dt) > 0) continue;
      p.speed += 45 * dt;
      p.group.position.y += p.speed * dt;
      if (p.group.position.y > AWAY) this.drop(p);
    }
    this.leaving = this.leaving.filter((p) => p.group.position.y <= AWAY);
    for (const p of this.plates) {
      if (p.still) continue;
      busy = true;
      if (p.y < p.goal) p.y += (p.goal - p.y) * (1 - Math.exp(-dt * 18));
      p.speed -= 30 * dt;
      const next = p.y + p.speed * dt;
      if (next <= p.goal) {
        const force = -p.speed;
        p.y = Math.abs(p.goal - p.y) < 0.2 || next > p.goal - 0.6 ? p.goal : p.y;
        if (force > 3) this.onLand(p.goal, force);
        p.speed = force > 4 ? force * 0.12 : 0;
        if (p.speed === 0 && Math.abs(p.y - p.goal) < 0.01) {
          p.y = p.goal;
          p.still = true;
        }
      } else p.y = next;
      p.group.position.y = p.y;
    }
    return busy;
  }
}

const rounded = (path: THREE.Path, w: number, h: number, r: number) => {
  const [x, y] = [w / 2, h / 2];
  path.moveTo(-x + r, -y);
  path.lineTo(x - r, -y).absarc(x - r, -y + r, r, -Math.PI / 2, 0, false);
  path.lineTo(x, y - r).absarc(x - r, y - r, r, 0, Math.PI / 2, false);
  path.lineTo(-x + r, y).absarc(-x + r, y - r, r, Math.PI / 2, Math.PI, false);
  path.lineTo(-x, -y + r).absarc(-x + r, -y + r, r, Math.PI, Math.PI * 1.5, false);
  return path;
};
/** Cast lying down: rounded corners, and holes for the rods. */
function slab(w: number, h: number) {
  const s = rounded(new THREE.Shape(), w, DEEP, 0.24) as THREE.Shape;
  for (const x of [-RODS, RODS]) s.holes.push(new THREE.Path().absarc(x, 0, 0.16, 0, Math.PI * 2, true));
  return cutOut(s, h, 0.05).rotateX(-Math.PI / 2);
}
/** The raised edge around the number. */
function rim(w: number, h: number) {
  const [wide, high, edge] = [w - 0.42, h - 0.08, Math.min(0.09, h * 0.11)];
  const s = rounded(new THREE.Shape(), wide, high, Math.min(0.16, high / 3)) as THREE.Shape;
  s.holes.push(rounded(new THREE.Path(), wide - 2 * edge, high - 2 * edge, Math.min(0.1, high / 4)));
  return cutOut(s, 0.09, 0.02);
}
