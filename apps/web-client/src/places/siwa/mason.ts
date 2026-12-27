import {
  BoxGeometry, BufferGeometry, Color, CylinderGeometry, Euler, Float32BufferAttribute, Matrix4, Mesh, Object3D, Quaternion, Vector3,
  type ColorRepresentation, type Material,
} from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * Collects the place's fixed geometry by material and by square of ground, each piece with a
 * colour of its own in its vertices, and hands back one mesh per material per square. That is
 * how a hundred houses of one material but a hundred colours cost a few draw calls, and why
 * nothing of a house goes through `b.fixed` (whose merging keeps no vertex colours).
 *
 * Every piece must have position, normal and uv; uv is in metres for the textured materials.
 */
export class Mason {
  private readonly sets = new Map<string, { material: Material; key: string; cast: boolean; parts: BufferGeometry[] }>();
  private readonly colour = new Color();
  private readonly m = new Matrix4();
  private readonly q = new Quaternion();
  private readonly s = new Vector3();
  private readonly p = new Vector3();
  private readonly up = new Vector3(0, 1, 0);
  /** Triangles added, for the budget. */
  triangles = 0;

  constructor(private readonly tile = 48) {}

  /** Add a geometry already placed in world space. It is taken over (and changed). */
  add(material: Material, g: BufferGeometry, colour: ColorRepresentation | null, o: { cast?: boolean; tileOf?: Vector3 } = {}): void {
    const flat = g.index ? g.toNonIndexed() : g;
    if (flat !== g) g.dispose();
    const keep = colour === null && !!flat.attributes.color;
    for (const n of Object.keys(flat.attributes)) if (n !== 'position' && n !== 'normal' && n !== 'uv' && !(keep && n === 'color')) flat.deleteAttribute(n);
    if (!flat.attributes.normal) flat.computeVertexNormals();
    if (!flat.attributes.uv) flat.setAttribute('uv', new Float32BufferAttribute(new Float32Array(flat.attributes.position.count * 2), 2));
    const count = flat.attributes.position.count;
    if (!keep) {
      const c = this.colour.set(colour ?? 0xffffff);
      const cols = new Float32Array(count * 3);
      for (let i = 0; i < count; i++) { cols[i * 3] = c.r; cols[i * 3 + 1] = c.g; cols[i * 3 + 2] = c.b; }
      flat.setAttribute('color', new Float32BufferAttribute(cols, 3));
    }
    flat.morphAttributes = {};
    flat.clearGroups();
    let mid = o.tileOf;
    if (!mid) { flat.computeBoundingBox(); mid = flat.boundingBox!.getCenter(this.p); }
    const cast = o.cast ?? true;
    const key = `${material.uuid}|${cast}|${Math.floor(mid.x / this.tile)},${Math.floor(mid.z / this.tile)}`;
    let set = this.sets.get(key);
    if (!set) this.sets.set(key, set = { material, key, cast, parts: [] });
    set.parts.push(flat);
    this.triangles += count / 3;
  }

  /** A local geometry, moved to (x, y, z), turned by `yaw` (and optionally tilted), scaled. `colour` null keeps the geometry's own vertex colours. */
  put(material: Material, g: BufferGeometry, colour: ColorRepresentation | null, x: number, y: number, z: number, yaw = 0, o: { cast?: boolean; scale?: Vector3; pitch?: number; roll?: number } = {}): void {
    this.q.setFromAxisAngle(this.up, yaw);
    if (o.pitch || o.roll) {
      this.q.multiply(new Quaternion().setFromEuler(new Euler(o.pitch ?? 0, 0, o.roll ?? 0)));
    }
    this.m.compose(this.p.set(x, y, z), this.q, o.scale ?? this.s.set(1, 1, 1));
    g.applyMatrix4(this.m);
    this.add(material, g, colour, { cast: o.cast });
  }

  /** A plain box with metre uvs, its middle at (x, y, z). */
  box(material: Material, colour: ColorRepresentation, x: number, y: number, z: number, w: number, h: number, d: number, yaw = 0, o: { cast?: boolean; pitch?: number; roll?: number } = {}): void {
    this.put(material, metreBox(w, h, d), colour, x, y, z, yaw, o);
  }

  /** A log or pole between two points. */
  log(material: Material, colour: ColorRepresentation, a: Vector3, b: Vector3, r: number, sides = 6, o: { cast?: boolean } = {}): void {
    const len = a.distanceTo(b);
    const g = new CylinderGeometry(r * 0.92, r, len, sides, 1, false);
    // uv in metres: round and along.
    const uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * Math.PI * 2 * r, uv.getY(i) * len);
    const dir = new Vector3().subVectors(b, a).normalize();
    const q = new Quaternion().setFromUnitVectors(this.up, dir);
    const m = new Matrix4().compose(new Vector3().addVectors(a, b).multiplyScalar(0.5), q, new Vector3(1, 1, 1));
    g.applyMatrix4(m);
    this.add(material, g, colour, o);
  }

  /** Hand everything over: one mesh per material per square, added to `parent`. Returns how many. */
  build(parent: Object3D, name: string): number {
    let n = 0;
    for (const set of this.sets.values()) {
      const g = mergeGeometries(set.parts, false);
      for (const p of set.parts) p.dispose();
      if (!g) continue;
      g.computeBoundingSphere();
      const mesh = new Mesh(g, set.material);
      mesh.name = `${name} ${set.key}`;
      mesh.castShadow = set.cast;
      mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false;
      mesh.updateMatrix();
      parent.add(mesh);
      n++;
    }
    this.sets.clear();
    return n;
  }
}

/** A box with uvs in metres on every face. */
export function metreBox(w: number, h: number, d: number, segments?: [number, number, number]): BufferGeometry {
  const g = new BoxGeometry(w, h, d, ...(segments ?? [1, 1, 1]));
  const pos = g.attributes.position;
  const nor = g.attributes.normal;
  const uv = g.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    const nx = Math.abs(nor.getX(i));
    const ny = Math.abs(nor.getY(i));
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    if (ny > 0.5) uv.setXY(i, x, z); else if (nx > 0.5) uv.setXY(i, z, y); else uv.setXY(i, x, y);
  }
  return g;
}

/** Deterministic small hash noise in 3D, -1..1, smooth. */
export function noise3(x: number, y: number, z: number): number {
  const h = (a: number, b: number, c: number): number => {
    const s = Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453;
    return s - Math.floor(s);
  };
  const xi = Math.floor(x); const yi = Math.floor(y); const zi = Math.floor(z);
  const xf = x - xi; const yf = y - yi; const zf = z - zi;
  const u = xf * xf * (3 - 2 * xf); const v = yf * yf * (3 - 2 * yf); const w = zf * zf * (3 - 2 * zf);
  const l = (a: number, b: number, t: number): number => a + (b - a) * t;
  const r = l(
    l(l(h(xi, yi, zi), h(xi + 1, yi, zi), u), l(h(xi, yi + 1, zi), h(xi + 1, yi + 1, zi), u), v),
    l(l(h(xi, yi, zi + 1), h(xi + 1, yi, zi + 1), u), l(h(xi, yi + 1, zi + 1), h(xi + 1, yi + 1, zi + 1), u), v),
    w,
  );
  return r * 2 - 1;
}

/**
 * A melted block of kershef: a box with rounded, slumped top edges, bulging and sagging walls
 * and drip runs, in its own space (bottom at y 0, middle of the footprint at x = z = 0).
 * `melt` 0 is a new, crisp house; 1 is a ruin of Shali. Bottom stays flat on the ground.
 */
export function meltedBlock(w: number, h: number, d: number, melt: number, seed: number, cell = 0.7): BufferGeometry {
  const sx = Math.max(2, Math.round(w / cell));
  const sy = Math.max(2, Math.round(h / cell));
  const sz = Math.max(2, Math.round(d / cell));
  let g: BufferGeometry = new BoxGeometry(w, h, d, sx, sy, sz);
  g.deleteAttribute('uv');
  g.deleteAttribute('normal');
  g = mergeVertices(g, 1e-4);
  g.translate(0, h / 2, 0);
  const pos = g.attributes.position;
  const r = Math.min(0.15 + melt * 0.9, w / 3, d / 3, h / 3);
  const v = new Vector3();
  const inner = new Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const bottom = v.y < 1e-3;
    // Rounded edges round an inner box; the bottom stays square on the ground.
    inner.set(Math.max(-w / 2 + r, Math.min(w / 2 - r, v.x)), Math.max(r, Math.min(h - r, v.y)), Math.max(-d / 2 + r, Math.min(d / 2 - r, v.z)));
    if (v.y < h - r) inner.y = v.y;
    const out = new Vector3().subVectors(v, inner);
    const len = out.length();
    if (len > 1e-5) v.copy(inner).addScaledVector(out, r / len);
    if (bottom) v.y = 0;
    // Slump: the top sags more in the middle of long walls; walls bulge low and lean in high.
    const t = v.y / h;
    const n1 = noise3(v.x * 0.45 + seed, v.y * 0.35, v.z * 0.45 - seed);
    const n2 = noise3(v.x * 1.6 - seed, v.y * 0.25, v.z * 1.6 + seed * 0.5);
    const lean = 1 - melt * 0.06 * t * t;
    v.x *= lean * (1 + melt * 0.035 * Math.sin(t * Math.PI));
    v.z *= lean * (1 + melt * 0.035 * Math.sin(t * Math.PI));
    if (!bottom) {
      const k = (0.06 + melt * 0.22) * (0.4 + t);
      v.x += n1 * k * Math.sign(v.x) * 0.6;
      v.z += n1 * k * Math.sign(v.z) * 0.6;
      // Drip runs: vertical grooves that bite into the top more than the foot.
      v.y -= Math.max(0, n2) * melt * 0.6 * t * t;
      if (t > 0.98) v.y -= (0.5 + 0.5 * n1) * melt * 0.45;
    }
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  return boxUV(g);
}

/** Metre uvs projected from the dominant axis of each vertex normal (shared vertices: a seam is fine on plaster). */
export function boxUV(g: BufferGeometry): BufferGeometry {
  const pos = g.attributes.position;
  const nor = g.attributes.normal;
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    const nx = Math.abs(nor.getX(i));
    const ny = Math.abs(nor.getY(i));
    const nz = Math.abs(nor.getZ(i));
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    if (ny > nx && ny > nz) { uv[i * 2] = x; uv[i * 2 + 1] = z; } else if (nx > nz) { uv[i * 2] = z; uv[i * 2 + 1] = y; } else { uv[i * 2] = x; uv[i * 2 + 1] = y; }
  }
  g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  return g;
}

/** Seeded random 0..1 from a number, for picking variations without touching the place's stream. */
export function hashed(seed: number): () => number {
  let s = (Math.imul(seed | 0, 2654435761) ^ 0x9e3779b9) >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Shift a colour by a random amount in lightness and a little in hue. */
export function vary(hex: number, r: () => number, amount = 0.06): Color {
  const c = new Color(hex);
  const hsl = { h: 0, s: 0, l: 0 };
  c.getHSL(hsl);
  return c.setHSL(hsl.h + (r() - 0.5) * amount * 0.25, Math.max(0, hsl.s + (r() - 0.5) * amount), Math.min(1, Math.max(0, hsl.l + (r() - 0.5) * amount)));
}
