// The shaft: a wall, light from above that gives out further down, a camera that follows, and dust.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { CAR, Lift, rails, type LiftSize, type Palette } from './lift';
import { Sign } from './paint';

export type Dark = { from: number; to: number; least: number };
const WALL_Z = -1.75;

export class Stage {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(30, 1, 0.5, 120);
  readonly lifts: Lift[] = [];
  readonly signs: Sign[] = [];
  private renderer: THREE.WebGLRenderer;
  private key: THREE.DirectionalLight;
  private wall: THREE.Mesh;
  private lamp: THREE.PointLight;
  private dust: {
    mesh: THREE.InstancedMesh;
    parts: { p: THREE.Vector3; v: THREE.Vector3; spin: THREE.Vector3; turn: THREE.Euler; size: number; life: number }[];
  };
  private deep = { uFrom: { value: 0 }, uTo: { value: -13 }, uLeast: { value: 0.2 }, uTint: { value: new THREE.Color('#000') } };
  private frame = 0;
  private last = 0;
  private left = 0;
  private shaking = 0;
  private lookY = 0;
  private lookSpeed = 0;
  private lean = { x: 0, y: 0, gx: 0, gy: 0 };
  private watch: ResizeObserver;
  /** Size of the picture at the depth of the cars, in world units. */
  view = { w: 16, h: 10, tall: false };
  /** What to keep in the picture: the least width and height at the cars, how far above the followed car to look, from how far aside. */
  room: (tall: boolean) => { w: number; h: number; up: number; side: number; x?: number } = () => ({ w: 7.4, h: 10.4, up: 1.7, side: 0 });
  private up = 0;
  private side = 0;
  private aside = 0;
  /** The floor of the shaft, once it has one. */
  private floor: THREE.Group | null = null;
  follow: () => number = () => this.lifts[0]?.at ?? 0;
  layout: (s: Stage) => void = () => {};
  /** Called before every picture. */
  before: () => void = () => {};
  /** Other things that move by themselves. Each says whether it is still moving. */
  readonly things: { step: (dt: number) => boolean; group: THREE.Object3D }[] = [];
  private moving = false;
  stiff = 26;
  /** A closer look: how many times closer, and at what beside the followed car. */
  close = { by: 1, x: 0, y: 0 };
  private near = { by: 1, x: 0, y: 0 };
  private distance = 20;

  constructor(
    readonly canvas: HTMLCanvasElement,
    readonly palette: Palette,
  ) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    const env = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = env.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.42;
    env.dispose();
    this.scene.background = new THREE.Color(palette.wall);
    this.deep.uTint.value.set(palette.ink);

    this.wall = new THREE.Mesh(
      new THREE.PlaneGeometry(160, 90),
      this.patch(new THREE.MeshStandardMaterial({ color: palette.wall, roughness: 0.92 })),
    );
    this.wall.position.z = WALL_Z;
    this.wall.receiveShadow = true;
    this.scene.add(this.wall);

    this.key = new THREE.DirectionalLight('#fff4e2', 2.6);
    this.key.castShadow = true;
    this.key.shadow.mapSize.set(2048, 2048);
    this.key.shadow.radius = 5;
    this.key.shadow.bias = -0.0004;
    this.key.shadow.normalBias = 0.03;
    this.scene.add(this.key, this.key.target, new THREE.HemisphereLight('#ffffff', palette.wall, 0.55));
    this.lamp = new THREE.PointLight('#ffe2b0', 0, 9, 1.6);
    this.scene.add(this.lamp);

    const chips = new THREE.InstancedMesh(
      new THREE.TetrahedronGeometry(0.12),
      this.patch(new THREE.MeshStandardMaterial({ color: palette.ink, roughness: 0.8 })),
      60,
    );
    chips.frustumCulled = false;
    chips.count = 0;
    this.dust = { mesh: chips, parts: [] };
    this.scene.add(chips);

    this.watch = new ResizeObserver(() => this.resize());
    this.watch.observe(canvas);
    this.resize();
  }

  /** Further down everything loses its light. Works on any of the materials in the picture. */
  patch = <M extends THREE.Material>(m: M): M => {
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, this.deep);
      s.vertexShader = s.vertexShader
        .replace('#include <common>', '#include <common>\nvarying float vDeepY;')
        .replace(
          '#include <project_vertex>',
          '#include <project_vertex>\nvec4 deepAt = vec4(transformed, 1.0);\n#ifdef USE_INSTANCING\ndeepAt = instanceMatrix * deepAt;\n#endif\nvDeepY = (modelMatrix * deepAt).y;',
        );
      s.fragmentShader = s.fragmentShader
        .replace(
          '#include <common>',
          '#include <common>\nvarying float vDeepY;\nuniform float uFrom;\nuniform float uTo;\nuniform float uLeast;\nuniform vec3 uTint;',
        )
        .replace(
          '#include <opaque_fragment>',
          'float deepIn = smoothstep(uFrom, uTo, vDeepY) * (1.0 - uLeast);\noutgoingLight = mix(outgoingLight, uTint * 0.6, deepIn);\n#include <opaque_fragment>',
        );
    };
    return m;
  };
  dark(from: number, to: number, least: number) {
    this.deep.uFrom.value = from;
    this.deep.uTo.value = to;
    this.deep.uLeast.value = least;
  }

  addLift(x = 0, size: LiftSize = {}) {
    const l = new Lift(this.palette, this.patch, x, size);
    this.lifts.push(l);
    this.scene.add(l.group);
    return l;
  }
  /** Rails for a lift, between two heights of its car. */
  addRails(l: Lift, low: number, high: number) {
    const g = rails(this.palette, this.patch, 0, low / l.scale, high / l.scale);
    g.scale.setScalar(l.scale);
    g.position.x = l.x;
    this.scene.add(g);
  }
  addSign(text: string, color: string, size = 400) {
    const s = new Sign(text, color, size, this.patch);
    this.signs.push(s);
    this.scene.add(s.mesh);
    return s;
  }
  /** A floor for cars to land on, under a car whose middle is at this height. It can begin further right. */
  addFloor(y: number, scale = 1, from = -80) {
    if (!this.floor) {
      this.floor = new THREE.Group();
      const slab = new THREE.Mesh(new THREE.BoxGeometry(160, 40, 24), new THREE.MeshBasicMaterial({ color: this.palette.paint, toneMapped: false }));
      slab.position.set(80 + from, -20, 6);
      this.floor.add(slab);
      this.scene.add(this.floor);
    }
    this.floor.position.y = y - (CAR.h / 2 + 0.26) * scale;
  }
  addThing(t: { step: (dt: number) => boolean; group: THREE.Object3D }) {
    this.things.push(t);
    this.scene.add(t.group);
  }
  /** Just off the wall, and how much bigger the picture is there than at the cars. */
  get wallZ() {
    return WALL_Z + 0.02;
  }
  get wallGrow() {
    return (this.camera.position.z - WALL_Z) / this.camera.position.z;
  }

  resize() {
    const { clientWidth: w, clientHeight: h } = this.canvas;
    if (!w || !h) return;
    const small = Math.min(w, h) < 600;
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, small ? 1.75 : 2));
    this.renderer.setSize(w, h, false);
    const aspect = w / h;
    const tan = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    const tall = aspect < 0.9 || w < 800;
    const room = this.room(tall);
    const high = Math.max(room.h, room.w / aspect);
    this.up = room.up;
    this.side = room.side;
    this.aside = room.x ?? 0;
    this.camera.aspect = aspect;
    this.distance = high / 2 / tan;
    this.camera.position.z = this.distance;
    this.camera.updateProjectionMatrix();
    this.view = { w: high * aspect, h: high, tall };
    this.layout(this);
    this.wake();
  }
  /** Moves the camera to what it follows at once. */
  snap() {
    this.lookY = this.follow();
    this.lookSpeed = 0;
    this.near = { ...this.close };
  }
  shake(size: number) {
    this.shaking = Math.max(this.shaking, size);
  }
  burst(x: number, y: number, n: number, power: number) {
    for (let i = 0; i < n; i++) {
      const side = Math.random() * 2 - 1;
      this.dust.parts.push({
        p: new THREE.Vector3(x + side * 2.4, y, Math.random() * 1.6 - 0.4),
        v: new THREE.Vector3(side * power * 0.8, Math.random() * power, Math.random() * power * 0.5),
        spin: new THREE.Vector3(Math.random() * 12, Math.random() * 12, Math.random() * 12),
        turn: new THREE.Euler(),
        size: 0.3 + Math.random() ** 2 * 1.3,
        life: 1.6,
      });
    }
    this.dust.parts = this.dust.parts.slice(-60);
  }
  /** Where the pointer is, from -1 to 1. The picture leans with it a little. */
  look(x: number, y: number) {
    this.lean.gx = x;
    this.lean.gy = y;
    this.wake();
  }
  /** The place in the world, at the depth of the cars, under a point of the page. */
  under(clientX: number, clientY: number) {
    const r = this.canvas.getBoundingClientRect();
    const v = new THREE.Vector3(((clientX - r.left) / r.width) * 2 - 1, 1 - ((clientY - r.top) / r.height) * 2, 0.5).unproject(this.camera);
    const d = v.sub(this.camera.position);
    return this.camera.position.clone().add(d.multiplyScalar(-this.camera.position.z / d.z));
  }
  /** Where on the page a place in the world is. */
  over(x: number, y: number, z = 0) {
    const r = this.canvas.getBoundingClientRect();
    const v = new THREE.Vector3(x, y, z).project(this.camera);
    return { x: r.left + ((v.x + 1) / 2) * r.width, y: r.top + ((1 - v.y) / 2) * r.height };
  }

  /** Keeps drawing for a while. Nothing is drawn when nothing moves. */
  wake(seconds = 2.5) {
    this.left = Math.max(this.left, seconds);
    if (!this.frame) {
      this.last = performance.now();
      this.frame = requestAnimationFrame(this.tick);
    }
  }
  private tick = (now: number) => {
    const past = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    this.left -= past;
    const busy = this.lifts.some((l) => l.mode !== 'hang' && l.mode !== 'still') || this.dust.parts.length > 0 || this.moving;
    this.advance(past);
    this.render();
    this.frame = busy || this.left > 0 ? requestAnimationFrame(this.tick) : 0;
  };
  /** Moves everything on by some seconds, in small equal steps. */
  advance(seconds: number) {
    const n = Math.max(1, Math.round(seconds * 120));
    const dt = seconds / n;
    for (let i = 0; i < n; i++) {
      for (const l of this.lifts) l.step(dt);
      this.moving = this.things.map((t) => t.step(dt)).some(Boolean);
      const goal = this.follow();
      this.lookSpeed += ((goal - this.lookY) * this.stiff - this.lookSpeed * 2 * Math.sqrt(this.stiff)) * dt;
      this.lookY += this.lookSpeed * dt;
      const slow = 1 - Math.exp(-dt * 5);
      this.near.by += (this.close.by - this.near.by) * slow;
      this.near.x += (this.close.x - this.near.x) * slow;
      this.near.y += (this.close.y - this.near.y) * slow;
      this.shaking *= Math.exp(-dt * 6.5);
      this.lean.x += (this.lean.gx - this.lean.x) * dt * 4;
      this.lean.y += (this.lean.gy - this.lean.y) * dt * 4;
      for (const d of this.dust.parts) {
        d.v.y -= 20 * dt;
        d.p.addScaledVector(d.v, dt);
        d.turn.x += d.spin.x * dt;
        d.turn.y += d.spin.y * dt;
        d.life -= dt;
      }
      this.dust.parts = this.dust.parts.filter((d) => d.life > 0);
    }
  }
  private still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  render() {
    for (const l of this.lifts) l.draw();
    this.before();
    const t = performance.now() / 1000;
    const s = this.still ? 0 : this.shaking;
    const sx = (Math.sin(t * 71) + Math.sin(t * 113)) * s * 0.12;
    const sy = (Math.sin(t * 83) + Math.cos(t * 97)) * s * 0.16;
    // Coming closer slides the look from the middle of the picture onto the thing itself.
    const k = 1 / this.near.by;
    const lean = this.still ? 0 : 1;
    const x = this.aside * k + this.near.x;
    const y = this.lookY + this.up * k + this.near.y;
    this.camera.position.set(x + (this.side + this.lean.x * 0.9 * lean) * k + sx, y + this.lean.y * 0.4 * lean * k + sy, this.distance * k);
    this.camera.lookAt(x + sx * 0.6, y + sy * 0.6, 0);
    this.wall.position.y = this.lookY;
    this.key.position.set(-5.5, this.lookY + 13, 10);
    this.key.target.position.set(0, this.lookY, 0);
    const half = Math.max(this.view.w / 2 + 2, 8);
    const c = this.key.shadow.camera;
    if (c.right !== half) {
      [c.left, c.right, c.top, c.bottom, c.near, c.far] = [-half, half, half, -half, 1, 40];
      c.updateProjectionMatrix();
    }
    this.lamp.position.set(this.lifts[0]?.x ?? 0, this.lookY - 2.4, 3);
    const m = new THREE.Matrix4();
    this.dust.parts.forEach((d, i) =>
      this.dust.mesh.setMatrixAt(i, m.compose(d.p, new THREE.Quaternion().setFromEuler(d.turn), new THREE.Vector3(d.size, d.size, d.size))),
    );
    this.dust.mesh.count = this.dust.parts.length;
    this.dust.mesh.instanceMatrix.needsUpdate = true;
    this.renderer.render(this.scene, this.camera);
  }
  dispose() {
    cancelAnimationFrame(this.frame);
    this.watch.disconnect();
    for (const l of this.lifts) l.dispose();
    for (const s of this.signs) s.dispose();
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose();
      for (const x of Array.isArray(m.material) ? m.material : m.material ? [m.material] : []) x.dispose();
    });
    this.scene.environment?.dispose();
    this.renderer.dispose();
  }
}
