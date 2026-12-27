import { BufferGeometry, DoubleSide, Float32BufferAttribute, Mesh, MeshStandardMaterial } from 'three';
import { seeded } from './models';

export interface Solid { x0: number; x1: number; y1: number; z0: number; z1: number }

interface ClothOptions {
  width: number;
  depth: number;
  nx: number;
  nz: number;
  /** Starting position of a cloth point, given 0..1 coordinates. */
  start: (u: number, v: number) => [number, number, number];
  solids: Solid[];
  steps?: number;
  seed?: number;
  thickness?: number;
  /** Points that never move. */
  pinned?: (u: number, v: number) => boolean;
  friction?: number;
}

/**
 * Drop a sheet onto boxes and let it settle, once, at load time. Real folds come out
 * of the simulation rather than being painted on.
 */
export function drape(o: ClothOptions, material: MeshStandardMaterial): Mesh {
  const { nx, nz } = o;
  const n = nx * nz;
  const p = new Float32Array(n * 3);
  const old = new Float32Array(n * 3);
  const random = seeded(o.seed ?? 1);
  const pin = new Uint8Array(n);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const k = (j * nx + i) * 3;
    const [x, y, z] = o.start(i / (nx - 1), j / (nz - 1));
    p[k] = x + (random() - 0.5) * 0.004;
    p[k + 1] = y + (random() - 0.5) * 0.012;
    p[k + 2] = z + (random() - 0.5) * 0.004;
    pin[j * nx + i] = o.pinned?.(i / (nx - 1), j / (nz - 1)) ? 1 : 0;
  }
  old.set(p);
  const dx = o.width / (nx - 1);
  const dz = o.depth / (nz - 1);
  const links: [number, number, number, number][] = [];
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const k = j * nx + i;
    if (i + 1 < nx) links.push([k, k + 1, dx, 1]);
    if (j + 1 < nz) links.push([k, k + nx, dz, 1]);
    if (i + 1 < nx && j + 1 < nz) { links.push([k, k + nx + 1, Math.hypot(dx, dz), 0.5], [k + 1, k + nx, Math.hypot(dx, dz), 0.5]); }
    if (i + 2 < nx) links.push([k, k + 2, dx * 2, 0.16]);
    if (j + 2 < nz) links.push([k, k + nx * 2, dz * 2, 0.16]);
  }
  const t = o.thickness ?? 0.012;
  const steps = o.steps ?? 170;
  for (let s = 0; s < steps; s++) {
    for (let k = 0; k < n; k++) {
      if (pin[k]) continue;
      const a = k * 3;
      for (let c = 0; c < 3; c++) {
        const v = (p[a + c] - old[a + c]) * 0.965;
        old[a + c] = p[a + c];
        p[a + c] += v - (c === 1 ? 0.0009 : 0);
      }
    }
    for (let it = 0; it < 5; it++) {
      for (const [a, b, rest, stiff] of links) {
        const i = a * 3;
        const j = b * 3;
        const ex = p[j] - p[i];
        const ey = p[j + 1] - p[i + 1];
        const ez = p[j + 2] - p[i + 2];
        const l = Math.sqrt(ex * ex + ey * ey + ez * ez) || 1e-6;
        const f = ((l - rest) / l) * 0.5 * stiff;
        const wa = pin[a] ? 0 : pin[b] ? 2 : 1;
        const wb = pin[b] ? 0 : pin[a] ? 2 : 1;
        p[i] += ex * f * wa; p[i + 1] += ey * f * wa; p[i + 2] += ez * f * wa;
        p[j] -= ex * f * wb; p[j + 1] -= ey * f * wb; p[j + 2] -= ez * f * wb;
      }
      for (let k = 0; k < n; k++) {
        if (pin[k]) continue;
        const a = k * 3;
        let hit = false;
        if (p[a + 1] < t) { p[a + 1] = t; hit = true; }
        for (const b of o.solids) {
          const inX = Math.min(p[a] - b.x0 + t, b.x1 + t - p[a]);
          const inZ = Math.min(p[a + 2] - b.z0 + t, b.z1 + t - p[a + 2]);
          const inY = b.y1 + t - p[a + 1];
          if (inX <= 0 || inZ <= 0 || inY <= 0) continue;
          hit = true;
          if (inY < inX && inY < inZ) p[a + 1] = b.y1 + t;
          else if (inX < inZ) p[a] = p[a] - b.x0 < b.x1 - p[a] ? b.x0 - t : b.x1 + t;
          else p[a + 2] = p[a + 2] - b.z0 < b.z1 - p[a + 2] ? b.z0 - t : b.z1 + t;
        }
        if (hit) {
          const f = o.friction ?? 0.35;
          old[a] += (p[a] - old[a]) * f;
          old[a + 2] += (p[a + 2] - old[a + 2]) * f;
        }
      }
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(p, 3));
  const uv = new Float32Array(n * 2);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { uv[(j * nx + i) * 2] = i * dx; uv[(j * nx + i) * 2 + 1] = j * dz; }
  g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  const index: number[] = [];
  for (let j = 0; j < nz - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const k = j * nx + i;
    index.push(k, k + nx, k + 1, k + 1, k + nx, k + nx + 1);
  }
  g.setIndex(index);
  g.computeVertexNormals();
  const mat = material.clone();
  mat.side = DoubleSide;
  mat.onBeforeCompile = material.onBeforeCompile;
  mat.customProgramCacheKey = material.customProgramCacheKey;
  const mesh = new Mesh(g, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}
