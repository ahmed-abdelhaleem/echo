import { BatchedMesh, Matrix4, type BufferGeometry, type Material, type Mesh, type Object3D } from 'three';

/**
 * One draw call per material for a whole place. Each merged piece under `fixed` (freeze's
 * `static_` meshes, the houses' `houses ...` batches) becomes one instance of a BatchedMesh,
 * still culled on its own: pieces behind the camera cost nothing and those in view cost one
 * call per material instead of one per square. Houses' fine work hidden by distance
 * (`... detail`, town-buildings-kit) keeps its own meshes. Returns how many batches were made.
 */
export function batch(fixed: Object3D): number {
  fixed.updateMatrixWorld(true);
  const sets = new Map<string, { material: Material; meshes: Mesh[]; cast: boolean; receive: boolean }>();
  fixed.traverse((o) => {
    const m = o as Mesh;
    if (!m.isMesh || (m as { isInstancedMesh?: boolean }).isInstancedMesh || (m as { isSkinnedMesh?: boolean }).isSkinnedMesh || (m as { isBatchedMesh?: boolean }).isBatchedMesh) return;
    if (!(m.name.startsWith('static_') || (m.name.startsWith('houses ') && !m.name.endsWith(' detail')))) return;
    const g = m.geometry;
    if (!g.attributes.position || g.index || !m.visible || m.children.length) return;
    const material = Array.isArray(m.material) ? (m.material.length === 1 ? m.material[0] : null) : m.material;
    if (!material) return;
    const layout = Object.keys(g.attributes).sort().map((n) => `${n}${g.attributes[n].itemSize}`).join();
    const key = `${material.uuid}|${m.castShadow}|${m.receiveShadow}|${layout}`;
    let set = sets.get(key);
    if (!set) sets.set(key, set = { material, meshes: [], cast: m.castShadow, receive: m.receiveShadow });
    set.meshes.push(m);
  });
  let made = 0;
  const into = fixed.matrixWorld.clone().invert();
  const m4 = new Matrix4();
  for (const { material, meshes, cast, receive } of sets.values()) {
    if (meshes.length < 2) continue;
    const geometries: BufferGeometry[] = meshes.map((m) => {
      const g = m.geometry;
      // Into `fixed`'s own space, where the batch hangs.
      m4.multiplyMatrices(into, m.matrixWorld);
      if (!m4.equals(IDENTITY)) g.applyMatrix4(m4);
      g.groups.length = 0;
      return g;
    });
    const vertices = geometries.reduce((n, g) => n + g.attributes.position.count, 0);
    const b = new BatchedMesh(geometries.length, vertices, 0, material);
    for (const g of geometries) b.addInstance(b.addGeometry(g));
    // Drawn front to back by default, which lets near walls hide what is behind them early.
    b.castShadow = cast;
    b.receiveShadow = receive;
    b.name = `batch ${material.name}`;
    for (const m of meshes) { m.removeFromParent(); m.geometry.dispose(); }
    fixed.add(b);
    made++;
  }
  return made;
}

const IDENTITY = new Matrix4();
