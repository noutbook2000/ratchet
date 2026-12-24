// A rope that hangs, and that can be cut anywhere. Points tied by lengths; no springs, so it never stretches.
import * as THREE from 'three';

type P = { x: number; y: number; z: number; px: number; py: number; pz: number };
const LINK = 0.34;

function strands(color: string, dark: string) {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  g.fillStyle = color;
  g.fillRect(0, 0, 64, 64);
  g.strokeStyle = dark;
  g.lineWidth = 9;
  for (let i = -64; i <= 128; i += 32) {
    g.beginPath();
    g.moveTo(i, 70);
    g.lineTo(i + 64, -6);
    g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

class Chain {
  readonly mesh: THREE.Mesh;
  constructor(
    public points: P[],
    material: THREE.Material,
    private radius: number,
  ) {
    this.mesh = new THREE.Mesh(new THREE.BufferGeometry(), material);
    this.mesh.castShadow = true;
    this.mesh.frustumCulled = false;
    this.draw();
  }
  /** `hold` says where the fixed end is: the first point follows it. */
  step(dt: number, hold: THREE.Vector3, gravity: number) {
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
      for (let i = 1; i < this.points.length; i++) {
        const [a, b] = [this.points[i - 1], this.points[i]];
        const [dx, dy, dz] = [b.x - a.x, b.y - a.y, b.z - a.z];
        const d = Math.hypot(dx, dy, dz) || 1e-6;
        const off = (d - LINK) / d;
        const half = i === 1 ? 0 : 0.5;
        a.x += dx * off * half;
        a.y += dy * off * half;
        a.z += dz * off * half;
        b.x -= dx * off * (1 - half);
        b.y -= dy * off * (1 - half);
        b.z -= dz * off * (1 - half);
      }
    }
  }
  /** Nothing goes through the roof of the car. */
  rest(floor: number, half: number) {
    for (const p of this.points) if (Math.abs(p.x) < half && p.y < floor) p.y = floor;
  }
  draw() {
    this.mesh.geometry.dispose();
    const curve = new THREE.CatmullRomCurve3(this.points.map((p) => new THREE.Vector3(p.x, p.y, p.z)));
    const g = new THREE.TubeGeometry(curve, Math.max(4, this.points.length * 3), this.radius, 10, false);
    const uv = g.getAttribute('uv') as THREE.BufferAttribute;
    const long = this.points.length * LINK * 2.6;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * long, uv.getY(i) * 2);
    this.mesh.geometry = g;
  }
}

export class Rope {
  readonly group = new THREE.Group();
  private material: THREE.MeshStandardMaterial;
  private upper: Chain | null = null;
  private lower: Chain | null = null;
  private whole: THREE.Mesh | null = null;
  private wholeKey = '';
  cut = false;
  constructor(
    color: string,
    dark: string,
    private radius = 0.085,
    patch: (m: THREE.MeshStandardMaterial) => THREE.MeshStandardMaterial = (m) => m,
  ) {
    this.material = patch(new THREE.MeshStandardMaterial({ map: strands(color, dark), roughness: 0.9 }));
  }
  private clear() {
    for (const m of [this.upper?.mesh, this.lower?.mesh, this.whole]) {
      if (!m) continue;
      this.group.remove(m);
      m.geometry.dispose();
    }
    this.upper = this.lower = this.whole = null;
    this.wholeKey = '';
  }
  /** Straight and tight, from the car to somewhere above the picture. */
  tight(from: THREE.Vector3, to: THREE.Vector3) {
    if (this.cut || this.upper) this.clear();
    this.cut = false;
    if (!this.whole) {
      this.whole = new THREE.Mesh(new THREE.CylinderGeometry(this.radius, this.radius, 1, 12, 1, true), this.material);
      this.whole.castShadow = true;
      this.whole.frustumCulled = false;
      this.group.add(this.whole);
    }
    const long = from.distanceTo(to);
    const key = long.toFixed(1);
    if (key !== this.wholeKey) {
      const uv = this.whole.geometry.getAttribute('uv') as THREE.BufferAttribute;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, i < 13 ? long * 2.6 : 0, (i % 13) / 6);
      uv.needsUpdate = true;
      this.wholeKey = key;
    }
    this.whole.position.copy(from).add(to).multiplyScalar(0.5);
    this.whole.scale.set(1, long, 1);
    this.whole.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), to.clone().sub(from).normalize());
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
      this.group.add(c.mesh);
      return c;
    };
    const mid = new THREE.Vector3(from.x, at, from.z);
    this.upper = chain(to, mid, push * 0.05, 0.2);
    this.lower = chain(from, mid, push * 0.07, 0.03);
  }
  step(dt: number, from: THREE.Vector3, to: THREE.Vector3, roof: number, half: number) {
    if (!this.cut || !this.upper || !this.lower) return;
    this.upper.step(dt, to, 16);
    this.lower.step(dt, from, 16);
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
  }
}
