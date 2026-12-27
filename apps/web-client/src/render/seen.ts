import type { Object3D } from 'three';

/**
 * Object3D.updateMatrixWorld, skipping hidden branches: nothing under them is drawn or casts a
 * shadow. A branch skipped while its parent moved is marked, so it catches up when it shows.
 */
export function updateSeen(o: Object3D, force: boolean): void {
  if (!o.visible) {
    if (force) o.matrixWorldNeedsUpdate = true;
    return;
  }
  if (o.matrixAutoUpdate) o.updateMatrix();
  if (o.matrixWorldNeedsUpdate || force) {
    if (o.matrixWorldAutoUpdate) {
      if (o.parent === null) o.matrixWorld.copy(o.matrix);
      else o.matrixWorld.multiplyMatrices(o.parent.matrixWorld, o.matrix);
    }
    o.matrixWorldNeedsUpdate = false;
    force = true;
  }
  const children = o.children;
  for (let i = 0, n = children.length; i < n; i++) updateSeen(children[i], force);
}
