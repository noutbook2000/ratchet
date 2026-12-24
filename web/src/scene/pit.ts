// The bottom of the shaft: a concrete floor, a ladder out of it, one caged lamp, and the torch in the visitor's hand.
import * as THREE from 'three';
import { add, block, bolts, type Bolt } from './parts';
import type { Stage } from './stage';

export class Pit {
  private torch = new THREE.SpotLight('#fff3d6', 0, 0, 0.17, 0.6, 1.6);
  private bulb: THREE.MeshBasicMaterial;
  private glow = new THREE.PointLight('#ffc873', 0, 11, 1.7);
  private at = new THREE.Vector2();
  private flick = 0;
  /** Where the torch points while nobody holds it. */
  aim = new THREE.Vector2();
  constructor(
    private stage: Stage,
    floor: number,
    lamp: [x: number, y: number],
    ladder: number,
  ) {
    const { patch, palette, scene, wallZ } = stage;
    const concrete = patch(new THREE.MeshStandardMaterial({ color: '#59635c', roughness: 0.95, ...rough() }));
    const iron = patch(new THREE.MeshStandardMaterial({ color: palette.ink, roughness: 0.45, metalness: palette.metal ?? 0.5 }));
    const slab = add(scene, new THREE.BoxGeometry(60, 6, 26), concrete, 0, floor - 3, 9);
    slab.castShadow = false;
    // The step between the floor and the wall, where the water used to stand.
    add(scene, block(60, 0.42, 0.5, 0.06), concrete, 0, floor + 0.2, wallZ + 0.22);

    const rungs = new THREE.Group();
    for (const x of [-0.62, 0.62]) add(rungs, block(0.13, 22, 0.3, 0.03), iron, x, 11.2);
    for (let i = 0; i < 26; i++) add(rungs, new THREE.CylinderGeometry(0.05, 0.05, 1.24, 14).rotateZ(Math.PI / 2), iron, 0, 0.9 + i * 0.82);
    const feet: Bolt[] = [];
    for (const x of [-0.62, 0.62])
      for (const y of [1.6, 6.4, 11.2]) {
        add(rungs, block(0.4, 0.34, 0.08, 0.02), iron, x + Math.sign(x) * 0.2, y, -0.38);
        add(rungs, block(0.1, 0.16, 0.5, 0.02), iron, x, y, -0.2);
        feet.push([x + Math.sign(x) * 0.27, y, -0.34]);
      }
    bolts(rungs, iron, feet, 0.06, 0.05);
    rungs.position.set(ladder, floor, wallZ + 0.44);
    scene.add(rungs);

    // A ship's lamp: a glass, and a cage over it.
    const light = new THREE.Group();
    this.bulb = new THREE.MeshBasicMaterial({ color: '#ffd99a', toneMapped: false });
    add(light, new THREE.CylinderGeometry(0.46, 0.5, 0.2, 32).rotateX(Math.PI / 2), iron, 0, 0, 0.1);
    const glass = add(light, new THREE.SphereGeometry(0.3, 28, 18).scale(1, 1.25, 0.9), this.bulb, 0, 0, 0.3);
    glass.castShadow = false;
    for (const [a, w] of [
      [0, 0.42],
      [Math.PI / 2, 0.44],
    ])
      for (const off of a ? [-0.16, 0.16] : [0]) {
        const bar = new THREE.CatmullRomCurve3(
          [-1, -0.8, 0, 0.8, 1].map((k) => new THREE.Vector3(off, k * w, k * k > 0.9 ? 0.16 : 0.62 - k * k * 0.22)),
        );
        add(light, new THREE.TubeGeometry(bar, 24, 0.028, 8), iron).rotation.z = a;
      }
    add(light, new THREE.CylinderGeometry(0.055, 0.055, 14, 12), iron, 0, 7.4, 0.08);
    light.position.set(lamp[0], lamp[1], wallZ);
    this.glow.position.set(lamp[0], lamp[1], wallZ + 1.5);
    scene.add(light, this.glow, this.torch, this.torch.target);
    this.torch.castShadow = true;
    this.torch.shadow.mapSize.set(1024, 1024);
    this.torch.shadow.radius = 4;
    this.torch.shadow.bias = -0.0006;
  }
  /** The lamp doesn't like it when something heavy lands. */
  jolt() {
    this.flick = 1.5;
  }
  /** Moves the torch after the hand. `held` is where on the picture it is, from -1 to 1, or null. */
  step(dt: number, held: { x: number; y: number } | null) {
    const { view, camera } = this.stage;
    const goal = held ? new THREE.Vector2((held.x * view.w) / 2, camera.position.y + (held.y * view.h) / 2) : this.aim;
    const off = goal.distanceTo(this.at);
    this.at.lerp(goal, 1 - Math.exp(-dt * 9));
    this.flick = Math.max(0, this.flick - dt);
    const f = this.flick;
    const on = f <= 0 ? 1 : Math.sin(f * 47) + Math.sin(f * 23) > 0.2 ? 0.95 : 0.08 + 0.3 * (1 - f / 1.5);
    this.bulb.color.set('#ffd99a').multiplyScalar(0.25 + 1.15 * on);
    this.glow.intensity = 90 * on;
    this.torch.intensity = 2400;
    this.torch.position.set(this.at.x * 0.45, camera.position.y + 1.4, camera.position.z - 3);
    this.torch.target.position.set(this.at.x, this.at.y, 0);
    return off > 0.01 || f > 0;
  }
}

/** Concrete: stains, and grains that catch the light. */
function rough() {
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const g = c.getContext('2d')!;
  g.fillStyle = '#b9b9b9';
  g.fillRect(0, 0, 512, 512);
  let seed = 7;
  const luck = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 60; i++) {
    const [x, y, r] = [luck() * 512, luck() * 512, 30 + luck() * 90];
    const stain = g.createRadialGradient(x, y, 0, x, y, r);
    const tone = luck() > 0.5 ? 255 : 40;
    stain.addColorStop(0, `rgba(${tone},${tone},${tone},0.13)`);
    stain.addColorStop(1, `rgba(${tone},${tone},${tone},0)`);
    g.fillStyle = stain;
    g.fillRect(0, 0, 512, 512);
  }
  for (let i = 0; i < 9000; i++) {
    const tone = Math.round(luck() * 255);
    g.fillStyle = `rgba(${tone},${tone},${tone},0.22)`;
    g.fillRect(luck() * 512, luck() * 512, 1 + luck() * 2, 1 + luck() * 2);
  }
  const map = new THREE.CanvasTexture(c);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(7, 3);
  map.anisotropy = 8;
  return { map, bumpMap: map, bumpScale: 3 };
}
