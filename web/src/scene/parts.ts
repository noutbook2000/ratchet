// Small iron things that several parts of the lift are made of.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

type To = THREE.Object3D;

/** Puts a shape somewhere, with shadows. */
export function add<G extends THREE.BufferGeometry>(to: To, g: G, m: THREE.Material, x = 0, y = 0, z = 0) {
  const mesh = new THREE.Mesh(g, m);
  mesh.position.set(x, y, z);
  mesh.castShadow = mesh.receiveShadow = true;
  to.add(mesh);
  return mesh;
}
export const block = (w: number, h: number, d: number, round = 0.03) =>
  new RoundedBoxGeometry(w, h, d, 2, Math.min(round, w / 2.1, h / 2.1, d / 2.1));

/** A flat shape made thick, with its middle at zero and its edges broken. */
export function cutOut(points: [number, number][] | THREE.Shape, thick: number, edge = 0.018) {
  const shape = points instanceof THREE.Shape ? points : new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y)));
  const g = new THREE.ExtrudeGeometry(shape, {
    depth: thick - 2 * edge,
    bevelEnabled: true,
    bevelSize: edge,
    bevelOffset: -edge,
    bevelThickness: edge,
    bevelSegments: 2,
    curveSegments: 14,
  });
  g.translate(0, 0, -thick / 2 + edge);
  return g;
}

/** A steel channel: a beam with the section of a bracket, open to the front, `long` from left to right. */
export function channel(long: number, high: number, deep: number, wall = 0.055) {
  const [h, d] = [high / 2, deep];
  const g = cutOut(
    [
      [0, -h],
      [d, -h],
      [d, -h + wall],
      [wall, -h + wall],
      [wall, h - wall],
      [d, h - wall],
      [d, h],
      [0, h],
    ],
    long,
    0.012,
  );
  // Drawn as (z, y) and pulled along x.
  g.rotateY(-Math.PI / 2);
  return g;
}

const hex = (r: number, h: number) => {
  const side = [new THREE.Vector2(r, 0), new THREE.Vector2(r, h * 0.62), new THREE.Vector2(r * 0.78, h), new THREE.Vector2(0, h)];
  const g = new THREE.LatheGeometry(side, 6).toNonIndexed();
  g.computeVertexNormals();
  return g;
};
export type Bolt = [x: number, y: number, z: number, way?: 'front' | 'up' | 'down'];
/** Hexagonal heads, all of one size, drawn at once. The place is where the head meets the thing. */
export function bolts(to: To, m: THREE.Material, places: Bolt[], r = 0.07, h = 0.055) {
  const all = new THREE.InstancedMesh(hex(r, h), m, places.length);
  const [at, turn, one] = [new THREE.Matrix4(), new THREE.Quaternion(), new THREE.Vector3(1, 1, 1)];
  places.forEach(([x, y, z, way = 'front'], i) => {
    // Each was tightened by hand, so no two stand the same way.
    const twist = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), i * 0.7);
    turn.setFromAxisAngle(new THREE.Vector3(1, 0, 0), way === 'front' ? Math.PI / 2 : way === 'down' ? Math.PI : 0).multiply(twist);
    all.setMatrixAt(i, at.compose(new THREE.Vector3(x, y, z), turn, one));
  });
  all.castShadow = all.receiveShadow = true;
  all.frustumCulled = false;
  to.add(all);
  return all;
}

/** Two cheeks and a pin between them: what the loop of the rope is held by. The pin is at zero, the foot below it. */
export const PIN = 0.2;
export function clevis(m: THREE.Material) {
  const g = new THREE.Group();
  const cheek = new THREE.Shape();
  cheek.moveTo(-0.2, -PIN);
  cheek.lineTo(-0.13, 0.02);
  cheek.absarc(0, 0, 0.135, Math.PI, 0, true);
  cheek.lineTo(0.2, -PIN);
  cheek.closePath();
  const plate = cutOut(cheek, 0.07, 0.014);
  for (const z of [-0.17, 0.17]) add(g, plate, m, 0, 0, z);
  add(g, new THREE.CylinderGeometry(0.055, 0.055, 0.5, 18).rotateX(Math.PI / 2), m);
  bolts(g, m, [[0, 0, 0.205]], 0.085, 0.05);
  return g;
}
