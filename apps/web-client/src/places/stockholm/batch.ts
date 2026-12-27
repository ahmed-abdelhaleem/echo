import { BufferGeometry, Color, Float32BufferAttribute, Mesh, type Material, type Object3D, type Vector3 } from 'three';
import type { OpenBuild } from '../../open/build';

/**
 * Writes many small pieces straight into one buffer per square and material, with a colour
 * per vertex, so a lane of differently painted houses is one draw call per material. Fine
 * work (lanterns, anchors, goods) goes into smaller squares hidden beyond their reach.
 */

export type V3 = [number, number, number];

interface Bucket { material: Material; pos: number[]; nor: number[]; uv: number[]; col: number[]; shadow: boolean; reach: number; x0: number; z0: number; size: number }

/** Squares the big pieces (walls, roofs) are cut into: big, because draw calls cost more than triangles here. */
const TILE = 96;
/** Squares fine work is cut into, each hidden whole beyond its reach. */
const DETAIL = 48;
/**
 * The few distances fine work is hidden at: whatever reach is asked for is taken up to the next
 * of these, so sills, anchors, goods and lantern arms of one square share a mesh per material
 * and not one for each builder's own figure. Draw calls, not triangles, are what a frame costs here.
 */
const REACHES = [48, 64, 90, 160] as const;
const reachOf = (r: number): number => (r ? REACHES.find((q) => r <= q) ?? r : 0);

export class Batch {
  private readonly buckets = new Map<string, Bucket>();
  /** Metres from the camera beyond which what is added now is hidden; 0 always shows it. */
  detail = 0;
  /**
   * Held open: `finish` does nothing until the place lets go (`Palette.flush`), so the houses,
   * the ground's stonework and everything standing on it end up in one mesh per square and
   * material between them, not one each. Draw calls are what a frame costs here.
   */
  hold = false;
  private readonly scratch = new Color();

  constructor(readonly materials: Readonly<Record<string, Material>>, readonly shadows: ReadonlySet<string>) {}

  /** Something small and whole (a boat): its fine work goes in with the rest, never hidden apart. */
  whole = false;

  /** Add small things through `fn`, hidden beyond `reach` metres. */
  small(reach: number, fn: () => void): void {
    const was = this.detail;
    this.detail = this.whole ? was : reach;
    try { fn(); } finally { this.detail = was; }
  }

  bucket(key: string, wx: number, wz: number): Bucket {
    const reach = reachOf(this.detail);
    const size = reach ? DETAIL : TILE;
    const tx = Math.floor(wx / size);
    const tz = Math.floor(wz / size);
    const id = `${tx},${tz}|${key}|${reach}`;
    let b = this.buckets.get(id);
    if (!b) {
      const material = this.materials[key];
      if (!material) throw new Error(`No material "${key}"`);
      this.buckets.set(id, b = { material, pos: [], nor: [], uv: [], col: [], shadow: this.shadows.has(key) && !reach, reach, x0: tx * size, z0: tz * size, size });
    }
    return b;
  }

  colour(c: number | Color | V3): V3 {
    if (Array.isArray(c)) return c;
    const k = typeof c === 'number' ? this.scratch.set(c) : c;
    return [k.r, k.g, k.b];
  }

  /** Turn the buffers into meshes in `parent` (each lists its material in an array, so the tiler leaves it merged as it is). */
  finish(b: OpenBuild, parent: Object3D = b.fixed): { meshes: number; triangles: number } {
    if (this.hold) return { meshes: 0, triangles: 0 };
    let triangles = 0;
    let meshes = 0;
    const far: { mesh: Object3D; x0: number; z0: number; size: number; reach: number }[] = [];
    for (const k of this.buckets.values()) {
      if (!k.pos.length) continue;
      const g = new BufferGeometry();
      g.setAttribute('position', new Float32BufferAttribute(k.pos, 3));
      g.setAttribute('normal', new Float32BufferAttribute(k.nor, 3));
      g.setAttribute('uv', new Float32BufferAttribute(k.uv, 2));
      g.setAttribute('color', new Float32BufferAttribute(k.col, 3));
      g.addGroup(0, k.pos.length / 3, 0);
      g.computeBoundingSphere();
      const mesh = new Mesh(g, [k.material]);
      mesh.castShadow = k.shadow;
      mesh.receiveShadow = true;
      mesh.name = `sth ${k.material.name}${k.reach ? ' detail' : ''}`;
      parent.add(mesh);
      if (k.reach) far.push({ mesh, x0: k.x0, z0: k.z0, size: k.size, reach: k.reach });
      triangles += k.pos.length / 9;
      meshes++;
    }
    this.buckets.clear();
    if (far.length) {
      b.ticks.push((_dt: number, _now: number, camera: Vector3) => {
        for (const f of far) {
          const dx = Math.max(f.x0 - camera.x, 0, camera.x - f.x0 - f.size);
          const dz = Math.max(f.z0 - camera.z, 0, camera.z - f.z0 - f.size);
          f.mesh.visible = dx * dx + dz * dz < f.reach * f.reach;
        }
      });
    }
    return { meshes, triangles };
  }
}

/**
 * A local frame, e.g. one house: +Z is its front's outward normal, +X runs along the front
 * (to the right seen from outside), y is up from `y`. Texture coordinates are metres in this
 * frame unless given, so plaster runs on unbroken across the pieces of one wall.
 */
export class Frame {
  readonly cos: number;
  readonly sin: number;
  constructor(readonly batch: Batch, readonly x: number, readonly y: number, readonly z: number, readonly yaw: number, private readonly uvShift = 0) {
    this.cos = Math.cos(yaw);
    this.sin = Math.sin(yaw);
  }

  wx(x: number, z: number): number { return this.x + x * this.cos + z * this.sin; }
  wz(x: number, z: number): number { return this.z - x * this.sin + z * this.cos; }

  private push(b: Bucket, p: V3, n: V3, u: number, v: number, col: V3, exact = false): void {
    b.pos.push(this.wx(p[0], p[2]), this.y + p[1], this.wz(p[0], p[2]));
    b.nor.push(n[0] * this.cos + n[2] * this.sin, n[1], -n[0] * this.sin + n[2] * this.cos);
    if (exact) b.uv.push(u, v); else b.uv.push(u + this.uvShift, v + this.uvShift * 0.37);
    b.col.push(col[0], col[1], col[2]);
  }

  /** A flat four-sided piece; corners counter-clockwise seen from the side it faces. Without uvs it is mapped in metres. */
  quad(key: string, a: V3, b: V3, c: V3, d: V3, colour: number | Color | V3, uvs?: readonly [number, number][]): void {
    const e1: V3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const e2: V3 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const n: V3 = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    const l = Math.hypot(n[0], n[1], n[2]) || 1;
    n[0] /= l; n[1] /= l; n[2] /= l;
    const col = this.batch.colour(colour);
    const bk = this.batch.bucket(key, this.wx((a[0] + c[0]) / 2, (a[2] + c[2]) / 2), this.wz((a[0] + c[0]) / 2, (a[2] + c[2]) / 2));
    const ax = Math.abs(n[0]);
    const ay = Math.abs(n[1]);
    const az = Math.abs(n[2]);
    const map = (p: V3): [number, number] => (ay >= ax && ay >= az ? [p[0], p[2]] : ax >= az ? [p[2], p[1]] : [p[0], p[1]]);
    const pts = [a, b, c, d];
    const tex = uvs ?? pts.map(map);
    for (const i of [0, 1, 2, 0, 2, 3]) this.push(bk, pts[i], n, tex[i][0], tex[i][1], col, !!uvs);
  }

  /** A rectangle in the plane z = `z` facing +z (or -z with `back`), from (x0, y0) to (x1, y1). */
  face(key: string, x0: number, y0: number, x1: number, y1: number, z: number, colour: number | Color | V3, back = false, uvs?: readonly [number, number][]): void {
    if (x1 - x0 < 1e-4 || y1 - y0 < 1e-4) return;
    if (back) this.quad(key, [x1, y0, z], [x0, y0, z], [x0, y1, z], [x1, y1, z], colour, uvs);
    else this.quad(key, [x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z], colour, uvs);
  }

  tri(key: string, a: V3, b: V3, c: V3, colour: number | Color | V3): void {
    const e1: V3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const e2: V3 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const n: V3 = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    const l = Math.hypot(n[0], n[1], n[2]) || 1;
    n[0] /= l; n[1] /= l; n[2] /= l;
    const col = this.batch.colour(colour);
    const bk = this.batch.bucket(key, this.wx(a[0], a[2]), this.wz(a[0], a[2]));
    const ax = Math.abs(n[0]);
    const az = Math.abs(n[2]);
    for (const p of [a, b, c]) this.push(bk, p, n, ax >= az ? p[2] : p[0], p[1], col);
  }

  /**
   * An upright box centred at (x, y, z), w along local x, h up, d along local z, turned by
   * `turn` about its own centre. `skip`: 1 bottom, 2 top, 4 back, 8 sides.
   */
  box(key: string, x: number, y: number, z: number, w: number, h: number, d: number, colour: number | Color | V3, turn = 0, skip = 0): void {
    const col = this.batch.colour(colour);
    const c = Math.cos(turn);
    const s = Math.sin(turn);
    const bk = this.batch.bucket(key, this.wx(x, z), this.wz(x, z));
    const hw = w / 2;
    const hh = h / 2;
    const hd = d / 2;
    const P = (q: V3): V3 => [x + q[0] * c + q[2] * s, y + q[1], z - q[0] * s + q[2] * c];
    const N = (n: V3): V3 => [n[0] * c + n[2] * s, n[1], -n[0] * s + n[2] * c];
    const put = (corners: V3[], n: V3): void => {
      const pts = corners.map(P);
      const nn = N(n);
      const ax = Math.abs(nn[0]);
      const ay = Math.abs(nn[1]);
      const az = Math.abs(nn[2]);
      for (const i of [0, 1, 2, 0, 2, 3]) {
        const q = pts[i];
        const [u, v] = ay >= ax && ay >= az ? [q[0], q[2]] : ax >= az ? [q[2], q[1]] : [q[0], q[1]];
        this.push(bk, q, nn, u, v, col);
      }
    };
    put([[-hw, -hh, hd], [hw, -hh, hd], [hw, hh, hd], [-hw, hh, hd]], [0, 0, 1]);
    if (!(skip & 4)) put([[hw, -hh, -hd], [-hw, -hh, -hd], [-hw, hh, -hd], [hw, hh, -hd]], [0, 0, -1]);
    if (!(skip & 8)) {
      put([[hw, -hh, hd], [hw, -hh, -hd], [hw, hh, -hd], [hw, hh, hd]], [1, 0, 0]);
      put([[-hw, -hh, -hd], [-hw, -hh, hd], [-hw, hh, hd], [-hw, hh, -hd]], [-1, 0, 0]);
    }
    if (!(skip & 2)) put([[-hw, hh, hd], [hw, hh, hd], [hw, hh, -hd], [-hw, hh, -hd]], [0, 1, 0]);
    if (!(skip & 1)) put([[-hw, -hh, -hd], [hw, -hh, -hd], [hw, -hh, hd], [-hw, -hh, hd]], [0, -1, 0]);
  }

  /** A round post or drum of `sides` flat faces standing on (x, y0, z); `top` is the radius at the top. */
  cylinder(key: string, x: number, y0: number, z: number, r: number, h: number, colour: number | Color | V3, sides = 8, top = r, cap = true): void {
    const col = this.batch.colour(colour);
    const bk = this.batch.bucket(key, this.wx(x, z), this.wz(x, z));
    for (let i = 0; i < sides; i++) {
      const a0 = (i / sides) * Math.PI * 2;
      const a1 = ((i + 1) / sides) * Math.PI * 2;
      const am = (a0 + a1) / 2;
      const p: V3[] = [[x + Math.sin(a0) * r, y0, z + Math.cos(a0) * r], [x + Math.sin(a1) * r, y0, z + Math.cos(a1) * r], [x + Math.sin(a1) * top, y0 + h, z + Math.cos(a1) * top], [x + Math.sin(a0) * top, y0 + h, z + Math.cos(a0) * top]];
      const k = Math.hypot(1, (r - top) / h);
      const n: V3 = [Math.sin(am) / k, (r - top) / h / k, Math.cos(am) / k];
      const u0 = (i / sides) * Math.PI * 2 * r;
      const u1 = ((i + 1) / sides) * Math.PI * 2 * r;
      const uv = [[u0, y0], [u1, y0], [u1, y0 + h], [u0, y0 + h]];
      for (const q of [0, 1, 2, 0, 2, 3]) this.push(bk, p[q], n, uv[q][0], uv[q][1], col);
      if (!cap || top < 0.02) continue;
      this.push(bk, [x, y0 + h, z], [0, 1, 0], x, z, col);
      this.push(bk, p[3], [0, 1, 0], p[3][0], p[3][2], col);
      this.push(bk, p[2], [0, 1, 0], p[2][0], p[2][2], col);
    }
  }

  /** A geometry given in this frame's local space, every vertex the same colour; its own uvs kept when it has them. */
  geometry(key: string, g: BufferGeometry, colour: number | Color | V3 = 0xffffff): void {
    const s = g.index ? g.toNonIndexed() : g;
    if (!s.attributes.normal) s.computeVertexNormals();
    const p = s.attributes.position;
    const vc = s.attributes.color;
    const n = s.attributes.normal;
    const t = s.attributes.uv;
    const col = this.batch.colour(colour);
    s.computeBoundingBox();
    const m = s.boundingBox!;
    const bk = this.batch.bucket(key, this.wx((m.min.x + m.max.x) / 2, (m.min.z + m.max.z) / 2), this.wz((m.min.x + m.max.x) / 2, (m.min.z + m.max.z) / 2));
    for (let i = 0; i < p.count; i++) {
      const c: V3 = vc ? [col[0] * vc.getX(i), col[1] * vc.getY(i), col[2] * vc.getZ(i)] : col;
      this.push(bk, [p.getX(i), p.getY(i), p.getZ(i)], n ? [n.getX(i), n.getY(i), n.getZ(i)] : [0, 1, 0], t ? t.getX(i) : p.getX(i), t ? t.getY(i) : p.getZ(i), c);
    }
    if (s !== g) s.dispose();
  }
}

/** Small deterministic random numbers from one seed. */
export function rng(seed: number): () => number {
  let s = (Math.floor(seed * 2654435761) ^ 0x5bd1e995) >>> 0 || 1;
  return () => {
    s ^= s << 13; s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5; s >>>= 0;
    return s / 4294967296;
  };
}

/** A tint varied a little, so no two walls match exactly. */
export function vary(hex: number, r: () => number, amount = 0.06): Color {
  const c = new Color(hex);
  const k = 1 + (r() - 0.5) * 2 * amount;
  return c.multiplyScalar(k);
}
