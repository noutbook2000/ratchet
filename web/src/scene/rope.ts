// A rope that hangs, and that can be cut anywhere. Points tied by lengths; no springs, so it never stretches.
// It is drawn as three strands laid around each other. Where it was cut they come apart.
import * as THREE from 'three';

type P = { x: number; y: number; z: number; px: number; py: number; pz: number };
const LINK = 0.34;
const STRANDS = 3;
const ROUND = 8;
/** The length in which a strand goes around once, in thicknesses of the rope. */
const PITCH = 3.4;
const RINGS_PER_LINK = 6;

/** Thin lines along a strand: the yarns it is made of. */
function yarns(color: string, dark: string) {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  g.fillStyle = color;
  g.fillRect(0, 0, 64, 64);
  g.strokeStyle = dark;
  for (let i = -64; i <= 64; i += 16) {
    g.globalAlpha = 0.5;
    g.lineWidth = 4;
    g.beginPath();
    g.moveTo(-4, i);
    g.lineTo(68, i + 72);
    g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

/** Three strands around a line of points. Made once for a number of rings, then moved as often as needed. */
export class Twine {
  readonly mesh: THREE.Mesh;
  private position: THREE.BufferAttribute;
  private normal: THREE.BufferAttribute;
  constructor(
    readonly rings: number,
    private radius: number,
    material: THREE.Material,
  ) {
    const g = new THREE.BufferGeometry();
    const n = STRANDS * rings * (ROUND + 1);
    this.position = new THREE.BufferAttribute(new Float32Array(n * 3), 3);
    this.normal = new THREE.BufferAttribute(new Float32Array(n * 3), 3);
    const color = new Float32Array(n * 3);
    const uv = new Float32Array(n * 2);
    const index: number[] = [];
    for (let s = 0, v = 0; s < STRANDS; s++)
      for (let i = 0; i < rings; i++)
        for (let k = 0; k <= ROUND; k++, v++) {
          // Light does not get in between the strands.
          const deep = 0.3 + 0.7 * THREE.MathUtils.smoothstep(Math.cos((k / ROUND) * Math.PI * 2), -0.5, 0.75);
          color.fill(deep, v * 3, v * 3 + 3);
          uv[v * 2] = i / 7;
          uv[v * 2 + 1] = k / ROUND;
          if (i < rings - 1 && k < ROUND) index.push(v, v + 1, v + ROUND + 1, v + 1, v + ROUND + 2, v + ROUND + 1);
        }
    g.setAttribute('position', this.position);
    g.setAttribute('normal', this.normal);
    g.setAttribute('color', new THREE.BufferAttribute(color, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setIndex(index);
    this.mesh = new THREE.Mesh(g, material);
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
  }
  /** `at` writes the middle of ring `i`; `open` says how far apart the strands are there, 1 when laid tight. */
  lay(at: (i: number, out: THREE.Vector3) => void, open: (i: number) => number = () => 1) {
    const { rings, radius } = this;
    const mid = Array.from({ length: rings }, (_, i) => {
      const v = new THREE.Vector3();
      at(i, v);
      return v;
    });
    const p = this.position.array as Float32Array;
    const q = this.normal.array as Float32Array;
    const [t, n, b, d, e, last] = [0, 0, 0, 0, 0, 0].map(() => new THREE.Vector3());
    let turn = 0;
    for (let i = 0; i < rings; i++) {
      t.copy(mid[Math.min(rings - 1, i + 1)])
        .sub(mid[Math.max(0, i - 1)])
        .normalize();
      if (i === 0) n.set(1, 0, 0).addScaledVector(t, -t.x).normalize();
      else {
        turn += ((mid[i].distanceTo(last) / (radius * 2 * PITCH)) * Math.PI * 2) / open(i) ** 2;
        n.addScaledVector(t, -n.dot(t)).normalize();
      }
      if (n.lengthSq() < 0.5) n.set(0, 0, 1);
      last.copy(mid[i]);
      b.crossVectors(t, n);
      const wide = open(i);
      const thick = radius * 0.53 * Math.min(1, 1.25 - 0.25 * wide);
      for (let s = 0; s < STRANDS; s++) {
        const a = turn + (s / STRANDS) * Math.PI * 2;
        d.copy(n).multiplyScalar(Math.cos(a)).addScaledVector(b, Math.sin(a));
        e.crossVectors(t, d);
        const out = radius * 0.52 * wide;
        for (let k = 0; k <= ROUND; k++) {
          const r = (k / ROUND) * Math.PI * 2;
          const [c, w] = [Math.cos(r), Math.sin(r)];
          const o = (s * rings * (ROUND + 1) + i * (ROUND + 1) + k) * 3;
          for (let x = 0; x < 3; x++) {
            const way = d.getComponent(x) * c + e.getComponent(x) * w;
            q[o + x] = way;
            p[o + x] = mid[i].getComponent(x) + d.getComponent(x) * out + way * thick;
          }
        }
      }
    }
    this.position.needsUpdate = this.normal.needsUpdate = true;
  }
}

class Chain {
  readonly twine: Twine;
  constructor(
    public points: P[],
    material: THREE.Material,
    radius: number,
  ) {
    this.twine = new Twine((points.length - 1) * RINGS_PER_LINK + 1, radius, material);
    this.draw();
  }
  /** `hold` says where the fixed end is: the first point follows it, and the second one leaves it in the direction `out`. */
  step(dt: number, hold: THREE.Vector3, gravity: number, out?: THREE.Vector3) {
    const drag = 0.992;
    for (const p of this.points) {
      const [vx, vy, vz] = [(p.x - p.px) * drag, (p.y - p.py) * drag, (p.z - p.pz) * drag];
      [p.px, p.py, p.pz] = [p.x, p.y, p.z];
      p.x += vx;
      p.y += vy - gravity * dt * dt;
      p.z += vz;
    }
    for (let pass = 0; pass < 14; pass++) {
      const first = this.points[0];
      [first.x, first.y, first.z] = [hold.x, hold.y, hold.z];
      if (out) [this.points[1].x, this.points[1].y, this.points[1].z] = [hold.x + out.x * LINK, hold.y + out.y * LINK, hold.z + out.z * LINK];
      for (let i = 1; i < this.points.length; i++) {
        const [a, b] = [this.points[i - 1], this.points[i]];
        const [dx, dy, dz] = [b.x - a.x, b.y - a.y, b.z - a.z];
        const d = Math.hypot(dx, dy, dz) || 1e-6;
        const off = (d - LINK) / d;
        const half = i === 1 || (out && i === 2) ? 0 : 0.5;
        a.x += dx * off * half;
        a.y += dy * off * half;
        a.z += dz * off * half;
        b.x -= dx * off * (1 - half);
        b.y -= dy * off * (1 - half);
        b.z -= dz * off * (1 - half);
      }
    }
  }
  /** Nothing goes through the roof of the car. What lies on it does not slide far. */
  rest(floor: number, half: number) {
    for (const p of this.points)
      if (Math.abs(p.x) < half && p.y < floor) {
        p.y = floor;
        p.px += (p.x - p.px) * 0.35;
        p.pz += (p.z - p.pz) * 0.35;
      }
  }
  draw() {
    const { points } = this;
    const last = points.length - 1;
    const tip = this.twine.rings - 1;
    this.twine.lay(
      (i, out) => {
        const at = i / RINGS_PER_LINK;
        const j = Math.min(last - 1, Math.floor(at));
        const u = at - j;
        const [a, b, c, d] = [points[Math.max(0, j - 1)], points[j], points[j + 1], points[Math.min(last, j + 2)]];
        const mix = (a: number, b: number, c: number, d: number) =>
          0.5 * (2 * b + (c - a) * u + (2 * a - 5 * b + 4 * c - d) * u * u + (3 * b - a - 3 * c + d) * u * u * u);
        out.set(mix(a.x, b.x, c.x, d.x), mix(a.y, b.y, c.y, d.y), mix(a.z, b.z, c.z, d.z));
      },
      (i) => 1 + 1.7 * Math.max(0, 1 - (tip - i) / (RINGS_PER_LINK * 1.1)) ** 1.5,
    );
  }
}

/** Where the rope is worn: yarns that have let go already. */
function loose(material: THREE.Material, radius: number) {
  const g = new THREE.Group();
  for (let i = 0; i < 13; i++) {
    const luck = (n: number) => Math.abs(Math.sin((i + 1) * n) * 43758.5453) % 1;
    const a = i * 2.4;
    const [x, z] = [Math.cos(a), Math.sin(a)];
    const [long, up] = [0.12 + luck(12.9) * 0.17, luck(4.1) > 0.45 ? 1 : -1];
    const y = (luck(7.7) - 0.5) * 0.16;
    const way = [
      [radius * 0.7, 0],
      [radius * 1.5, 0.35],
      [radius * 1.5 + long * 0.6, 0.7],
      [radius * 1.5 + long, 0.55 + luck(3.3) * 0.5],
    ].map(([out, rise]) => new THREE.Vector3(x * out, y + rise * long * up, z * out));
    const m = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(way), 8, 0.011, 5), material);
    m.castShadow = true;
    g.add(m);
  }
  return g;
}

/** How far above the pin the straight rope begins: below that it is a loop. */
export const LOOP = 0.66;
/** The end of the rope: a loop around the pin with an iron eye in it, and a neck bound with twine. */
function loopEnd(rope: THREE.Material, iron: THREE.Material, twine: THREE.Material, radius: number) {
  const g = new THREE.Group();
  const drop = (wide: number, low: number) =>
    new THREE.CatmullRomCurve3(
      [
        [0.02, 0.46],
        [wide * 0.62, 0.3],
        [wide, 0.1],
        [wide * 0.72, low * 0.72],
        [0, low],
        [-wide * 0.72, low * 0.72],
        [-wide, 0.1],
        [-wide * 0.62, 0.3],
        [-0.02, 0.46],
      ].map(([x, y]) => new THREE.Vector3(x, y, 0)),
    );
  const outer = drop(0.2, -0.13);
  const t = new Twine(72, radius * 0.92, rope);
  t.lay((i, out) => outer.getPointAt(i / 71, out));
  const eye = new THREE.Mesh(new THREE.TubeGeometry(drop(0.115, -0.045), 48, 0.035, 8), iron);
  const bound = new THREE.Mesh(
    new THREE.LatheGeometry(
      Array.from(
        { length: 61 },
        (_, i) => new THREE.Vector2(radius * (1.16 + 0.1 * Math.abs(Math.sin((i / 60) * Math.PI * 9))), 0.36 + (i / 60) * 0.34),
      ),
      20,
    ),
    twine,
  );
  for (const m of [t.mesh, eye, bound]) {
    m.castShadow = m.receiveShadow = true;
    g.add(m);
  }
  return g;
}

export class Rope {
  readonly group = new THREE.Group();
  /** The loop at the lower end. Whoever holds the rope says where it is. */
  readonly end: THREE.Group;
  readonly material: THREE.MeshStandardMaterial;
  private twine: THREE.MeshStandardMaterial;
  private upper: Chain | null = null;
  private lower: Chain | null = null;
  private whole: Twine | null = null;
  private long = 0;
  /** How far above its lower end it is worn, if it is. */
  worn: number | null = null;
  private laid: number | null = null;
  private yarns: THREE.Group;
  /** A blow that did not cut it: where, which way, and how long ago. */
  private blow: { at: number; push: number; age: number } | null = null;
  cut = false;
  constructor(
    color: string,
    dark: string,
    private radius: number,
    patch: (m: THREE.MeshStandardMaterial) => THREE.MeshStandardMaterial,
    iron: THREE.Material,
  ) {
    this.material = patch(new THREE.MeshStandardMaterial({ map: yarns(color, dark), roughness: 0.78, vertexColors: true }));
    this.twine = patch(new THREE.MeshStandardMaterial({ color: '#2a241a', roughness: 0.8 }));
    this.end = loopEnd(this.material, iron, this.twine, radius);
    this.yarns = loose(patch(new THREE.MeshStandardMaterial({ color, roughness: 0.8 })), radius);
    this.yarns.visible = false;
    this.group.add(this.end, this.yarns);
  }
  private clear() {
    for (const m of [this.upper?.twine.mesh, this.lower?.twine.mesh, this.whole?.mesh]) {
      if (!m) continue;
      this.group.remove(m);
      m.geometry.dispose();
    }
    this.upper = this.lower = this.whole = null;
    this.laid = null;
    this.yarns.visible = false;
  }
  pluck(at: number, push: number) {
    this.blow = { at, push, age: 0 };
  }
  hum(dt: number) {
    if (this.blow && (this.blow.age += dt) > 0.9) this.blow = { ...this.blow, push: 0 };
  }
  /** Straight and tight, from the car to somewhere above the picture. */
  tight(from: THREE.Vector3, to: THREE.Vector3) {
    if (this.cut || this.upper) this.clear();
    this.cut = false;
    const long = from.distanceTo(to);
    if (!this.whole || Math.abs(long / this.long - 1) > 0.06) {
      this.clear();
      const rings = Math.max(8, Math.round(long / (this.radius * 2 * PITCH)) * 14);
      this.whole = new Twine(rings, this.radius, this.material);
      this.long = long;
      this.group.add(this.whole.mesh);
    }
    const { worn, blow, whole } = this;
    if (blow || this.laid === null || Math.abs(this.laid - (worn ?? 0)) > 0.01) {
      // A rope that is hit bends where it was hit, and hums.
      const swing = blow ? blow.push * 0.17 * Math.exp(-blow.age * 5.5) * Math.sin(blow.age * 62) : 0;
      const bend = (y: number) => (blow ? swing * Math.min(1, y / blow.at, (this.long - y) / (this.long - blow.at) + 0.3) : 0);
      whole.lay(
        (i, out) => {
          const y = (i / (whole.rings - 1)) * this.long;
          out.set(bend(y), y, 0);
        },
        (i) => (worn === null ? 1 : 1 + 0.75 * Math.exp(-((((i / (whole.rings - 1)) * this.long - worn) / 0.13) ** 2))),
      );
      this.laid = worn ?? 0;
      this.yarns.visible = worn !== null;
      if (worn !== null) this.yarns.position.set(from.x + bend(worn), from.y + worn, from.z);
      if (blow?.push === 0) this.blow = null;
    } else if (worn !== null) this.yarns.position.set(from.x, from.y + worn, from.z);
    this.whole.mesh.position.copy(from);
    this.whole.mesh.scale.set(1, long / this.long, 1);
    this.whole.mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), to.clone().sub(from).normalize());
  }
  /** Cuts it at a height. `push` is the direction of the hand. */
  sever(from: THREE.Vector3, to: THREE.Vector3, at: number, push: number) {
    this.clear();
    this.cut = true;
    const chain = (start: THREE.Vector3, end: THREE.Vector3, kick: number, up: number) => {
      const n = Math.max(3, Math.round(start.distanceTo(end) / LINK));
      const pts: P[] = [];
      for (let i = 0; i <= n; i++) {
        const v = start.clone().lerp(end, i / n);
        const free = (i / n) ** 2;
        const z = v.z + Math.sin(i * 1.7) * 0.004;
        pts.push({ x: v.x, y: v.y, z, px: v.x - kick * free, py: v.y - up * free, pz: z - Math.sin(i) * 0.012 });
      }
      const c = new Chain(pts, this.material, this.radius);
      this.group.add(c.twine.mesh);
      return c;
    };
    const mid = new THREE.Vector3(from.x, at, from.z);
    this.upper = chain(to, mid, push * 0.05, 0.2);
    this.lower = chain(from, mid, push * 0.07, 0.03);
  }
  step(dt: number, from: THREE.Vector3, out: THREE.Vector3, to: THREE.Vector3, roof: number, half: number) {
    if (!this.cut || !this.upper || !this.lower) return;
    this.upper.step(dt, to, 16);
    this.lower.step(dt, from, 16, out);
    this.lower.rest(roof, half);
  }
  draw() {
    this.upper?.draw();
    this.lower?.draw();
  }
  dispose() {
    this.clear();
    this.material.map?.dispose();
    this.material.dispose();
    this.twine.dispose();
  }
}
