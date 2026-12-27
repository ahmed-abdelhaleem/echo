import { Box3, Group, Vector3, type BatchedMesh, type BufferGeometry, type Mesh, type Object3D } from 'three';
import { freeze } from '../world/build';
import { batch } from './batch';

/**
 * Merge what never moves into squares, so what is behind the camera costs nothing. Each
 * direct child of `fixed` goes into the square its middle lies in; squares are merged by
 * material and then batched to one draw call per material. `size` is the side of a square
 * in metres.
 */
export function tile(fixed: Group, size = 45): void {
  // Whatever is merged away below may already be on the graphics card: a place that takes its
  // reflection picture before it tiles has drawn every piece once. Those copies are freed here,
  // or each build of a town would leave some 1,700 small geometries behind for good.
  const pieces = geometriesUnder(fixed);
  const tiles = new Map<string, Group>();
  const box = new Box3();
  const middle = new Vector3();
  for (const o of [...fixed.children] as Object3D[]) {
    box.setFromObject(o).getCenter(middle);
    const key = `${Math.floor(middle.x / size)},${Math.floor(middle.z / size)}`;
    let t = tiles.get(key);
    if (!t) tiles.set(key, t = new Group());
    t.add(o);
  }
  for (const [key, t] of tiles) {
    freeze(t);
    // A merged mesh that held children stays as an empty shell; three still sets up a program
    // for each one every frame, so they are taken off the camera's layers (children still draw).
    t.traverse((o) => { if ((o as Mesh).isMesh && !(o as Mesh).geometry.attributes.position) o.layers.disableAll(); });
    t.name = `tile ${key}`;
    fixed.add(t);
  }
  batch(fixed);
  const kept = geometriesUnder(fixed);
  // Freed, not destroyed: one that something outside `fixed` still draws is simply uploaded again.
  for (const g of pieces) if (!kept.has(g)) g.dispose();
  // The merged pieces and the squares never move again: three need not rebuild their matrices
  // every frame. Anything left unmerged keeps its own, in case a tick moves it.
  fixed.updateMatrixWorld(true);
  fixed.traverse((o) => {
    if (o === fixed || o.parent === fixed || (o as BatchedMesh).isBatchedMesh || o.name.startsWith('static_') || o.name.startsWith('houses ')) o.matrixAutoUpdate = false;
  });
}

function geometriesUnder(root: Object3D): Set<BufferGeometry> {
  const out = new Set<BufferGeometry>();
  root.traverse((o) => { const g = (o as Mesh).geometry as BufferGeometry | undefined; if (g) out.add(g); });
  return out;
}
