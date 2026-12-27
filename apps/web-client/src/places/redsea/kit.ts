import { BufferGeometry, Color, Float32BufferAttribute, IcosahedronGeometry, Mesh, MeshStandardMaterial, type Material, type Object3D } from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { OpenBuild } from '../../open/build';
import { patch } from '../../open/patch';
import { facadeTextures } from './facade';

/**
 * Marsa Sadaf's own building kit: a small set of materials that take a colour per vertex, and a
 * batcher that writes boxes, quads and drums straight into one buffer per square and material.
 * A street of differently painted houses is then one draw call per material (the buffers are
 * named `houses …` so the engine's batcher joins them across squares, culled square by square).
 * Small things go into `detail` squares hidden beyond their reach.
 *
 * Nothing here lives in the module: the palette and the batch hang on the build.
 */
export type Mat =
  | 'plaster' | 'brick' | 'concrete' | 'wood' | 'metal' | 'paint' | 'cloth' | 'glass' | 'glow' | 'stone' | 'rock' | 'facade' | 'vessel';

export type Palette = Record<Mat, MeshStandardMaterial>;

/** Only these throw shadows: walls, roofs, big wood. Small coloured things would cost a second draw in the shadow pass. */
const SHADOW = new Set<Mat>(['plaster', 'brick', 'concrete', 'wood', 'stone', 'rock', 'cloth', 'facade']);

/** Clone a kit surface so it takes the vertex tint, keeping its own shader changes. */
function tinted(m: MeshStandardMaterial, name: string): MeshStandardMaterial {
  const c = patch(m, `rs-tint-${name}`, 0, () => {});
  c.vertexColors = true;
  c.color.set(0xffffff);
  c.name = `rs-${name}`;
  return c;
}

const flat = (name: string, roughness: number, metalness = 0, extra: Partial<MeshStandardMaterial> = {}): MeshStandardMaterial => {
  const m = new MeshStandardMaterial({ color: 0xffffff, roughness, metalness, vertexColors: true, envMapIntensity: 0.6 });
  Object.assign(m, extra);
  m.name = `rs-${name}`;
  return m;
};

export async function palette(b: OpenBuild): Promise<Palette> {
  const k = b.kit;
  const [plaster, brick, concrete, wood, stone, rock, cloth] = await Promise.all([
    k.surface('painted_plaster_wall', { size: 2.4, grey: true, normal: 0.8 }),
    k.surface('red_brick_03', { size: 1.3 }),
    k.surface('concrete_pavement_02', { size: 2.6, grey: true, normal: 0.5, roughness: 0.92 }),
    k.surface('dark_wood', { size: 1.4, grey: true }),
    k.surface('beige_wall_001', { size: 2.0, grey: true, normal: 0.9 }),
    k.surface('dark_rock', { size: 3.2, grey: true }),
    k.surface('rough_linen', { size: 0.8, grey: true, normal: 0.6 }),
  ]);
  const glass = flat('glass', 0.08, 0.2, { emissive: new Color(0xffffff), emissiveIntensity: 0.0, envMapIntensity: 1.3 });
  // The glass's tint carries both its colour by day (dark) and its room light at night: emissive = vertex colour.
  const glassLit = patch(glass, 'rs-glass-lit', 1, (s) => {
    s.fragmentShader = s.fragmentShader
      .replace('#include <color_fragment>', '#include <color_fragment>\nvec3 rsRoom = diffuseColor.rgb; diffuseColor.rgb = vec3(0.05, 0.065, 0.075);')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance *= rsRoom;');
  });
  glassLit.name = 'rs-glass';
  const glow = patch(flat('glow', 0.4, 0, { emissive: new Color(0xffffff), emissiveIntensity: 0.2 }), 'rs-glow', 1, (s) => {
    s.fragmentShader = s.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance *= vColor.rgb;');
  });
  glow.name = 'rs-glow';
  // Houses seen from further off: their windows are in the picture (facade.ts), lit ones at night in the second.
  const pics = facadeTextures();
  b.own.add(pics.map);
  b.own.add(pics.lit);
  const facade = flat('facade', 0.9, 0, { map: pics.map, emissiveMap: pics.lit, emissive: new Color(0xffffff), emissiveIntensity: 0, envMapIntensity: 0.5 });
  const p: Palette = {
    plaster: tinted(plaster, 'plaster'), brick: tinted(brick, 'brick'), concrete: tinted(concrete, 'concrete'), wood: tinted(wood, 'wood'),
    stone: tinted(stone, 'stone'), rock: tinted(rock, 'rock'), cloth: tinted(cloth, 'cloth'),
    metal: flat('metal', 0.38, 0.65), paint: flat('paint', 0.62), glass: glassLit, glow, facade,
    // Coloured glass that is only glass: a shisha's base, a bottle. Glossy, the sky and the lamps in it, no light of its own.
    vessel: flat('vessel', 0.06, 0.05, { envMapIntensity: 1.6 }),
  };
  // Plaster, stone and cloth are matt: a strong mirror of the blue sky turned every wall and street in shade navy.
  for (const m of [p.plaster, p.brick, p.concrete, p.wood, p.stone, p.rock, p.cloth]) m.envMapIntensity = 0.22;
  p.paint.envMapIntensity = 0.3;
  p.cloth.side = 2;
  p.paint.side = 2;
  for (const m of Object.values(p)) b.own.add(m);
  // Lit windows and bulbs by the stretch's slot.
  b.glows.push({ material: glassLit, golden: 0.0, night: 1.25, late: 0.9 });
  b.glows.push({ material: glow, golden: 0.08, night: 2.2, late: 1.8 });
  b.glows.push({ material: facade, golden: 0.0, night: 1.1, late: 0.8 });
  return p;
}

interface Bucket { material: Material; key: Mat; pos: number[]; nor: number[]; uv: number[]; col: number[]; reach: number; x0: number; z0: number; size: number }
interface Far { mesh: Object3D; x0: number; z0: number; size: number; reach: number }

const TILE = 60;
const DETAIL_TILE = 36;
export type V3 = [number, number, number];

/** Writes geometry into one buffer per square and material; `finish` turns them into meshes. */
export class Batch {
  private readonly buckets = new Map<string, Bucket>();
  private readonly far: Far[] = [];
  /** Metres from the camera beyond which what is added now is hidden; 0 always shows it. */
  detail = 0;
  readonly scratch = new Color();
  constructor(readonly p: Palette) {}

  /** Add small things through `fn`, hidden beyond `reach` metres. */
  small(reach: number, fn: () => void): void {
    const was = this.detail;
    this.detail = reach;
    try { fn(); } finally { this.detail = was; }
  }

  bucket(key: Mat, wx: number, wz: number): Bucket {
    const reach = this.detail;
    const size = reach ? DETAIL_TILE : TILE;
    const tx = Math.floor(wx / size);
    const tz = Math.floor(wz / size);
    const id = `${tx},${tz}|${key}|${reach}`;
    let b = this.buckets.get(id);
    if (!b) this.buckets.set(id, b = { material: this.p[key], key, pos: [], nor: [], uv: [], col: [], reach, x0: tx * size, z0: tz * size, size });
    return b;
  }

  /** A geometry already in world space, tinted one colour; uvs in metres from its dominant axis when `planar`. */
  geometry(key: Mat, g: BufferGeometry, colour: number | Color, planar = true): void {
    const s = g.index ? g.toNonIndexed() : g;
    if (!s.attributes.normal) s.computeVertexNormals();
    s.computeBoundingBox();
    const box = s.boundingBox!;
    const b = this.bucket(key, (box.min.x + box.max.x) / 2, (box.min.z + box.max.z) / 2);
    const c = typeof colour === 'number' ? this.scratch.set(colour) : colour;
    const { position: p, normal: n, uv } = s.attributes;
    const vc = s.attributes.color;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i); const y = p.getY(i); const z = p.getZ(i);
      b.pos.push(x, y, z);
      const nx = n.getX(i); const ny = n.getY(i); const nz = n.getZ(i);
      b.nor.push(nx, ny, nz);
      if (!planar && uv) b.uv.push(uv.getX(i), uv.getY(i));
      else {
        const ax = Math.abs(nx); const ay = Math.abs(ny); const az = Math.abs(nz);
        if (ay >= ax && ay >= az) b.uv.push(x, z); else if (ax >= az) b.uv.push(z, y); else b.uv.push(x, y);
      }
      if (vc) b.col.push(vc.getX(i) * c.r, vc.getY(i) * c.g, vc.getZ(i) * c.b);
      else b.col.push(c.r, c.g, c.b);
    }
  }

  /** Turn the buffers into meshes under `parent` (normally `fixed`). Returns meshes and triangles made. */
  finish(b: OpenBuild, parent: Object3D = b.fixed): { meshes: number; triangles: number } {
    let triangles = 0;
    let meshes = 0;
    for (const k of this.buckets.values()) {
      if (!k.pos.length) continue;
      const g = new BufferGeometry();
      g.setAttribute('position', new Float32BufferAttribute(k.pos, 3));
      g.setAttribute('normal', new Float32BufferAttribute(k.nor, 3));
      g.setAttribute('uv', new Float32BufferAttribute(k.uv, 2));
      g.setAttribute('color', new Float32BufferAttribute(k.col, 3));
      g.addGroup(0, k.pos.length / 3, 0);
      g.computeBoundingSphere();
      // An array of one material: the engine's tile merger leaves it alone (it would drop the colours).
      const mesh = new Mesh(g, [k.material]);
      mesh.castShadow = SHADOW.has(k.key) && !k.reach;
      mesh.receiveShadow = true;
      mesh.name = `houses rs-${k.key}${k.reach ? ' detail' : ''}`;
      parent.add(mesh);
      if (k.reach) this.far.push({ mesh, x0: k.x0, z0: k.z0, size: k.size, reach: k.reach });
      triangles += k.pos.length / 9;
      meshes++;
    }
    this.buckets.clear();
    if (this.far.length) {
      const far = this.far;
      b.ticks.push((_dt, _now, camera) => {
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
 * A local frame, e.g. one building: +Z is its front's outward normal, +X runs along the front,
 * y up from (x, y, z). Texture coordinates are metres in this frame.
 */
export class Frame {
  private readonly cos: number;
  private readonly sin: number;
  constructor(readonly batch: Batch, readonly x: number, readonly y: number, readonly z: number, readonly yaw: number) {
    this.cos = Math.cos(yaw);
    this.sin = Math.sin(yaw);
  }

  wx(x: number, z: number): number { return this.x + x * this.cos + z * this.sin; }
  wz(x: number, z: number): number { return this.z - x * this.sin + z * this.cos; }

  private push(b: Bucket, p: V3, n: V3, u: number, v: number, c: Color): void {
    b.pos.push(this.wx(p[0], p[2]), this.y + p[1], this.wz(p[0], p[2]));
    b.nor.push(n[0] * this.cos + n[2] * this.sin, n[1], -n[0] * this.sin + n[2] * this.cos);
    b.uv.push(u, v);
    b.col.push(c.r, c.g, c.b);
  }

  private colour(c: number | Color): Color { return typeof c === 'number' ? new Color(c) : c; }

  /** A flat four-sided piece, corners counter-clockwise seen from the front. */
  quad(key: Mat, a: V3, b: V3, c: V3, d: V3, colour: number | Color): void {
    const e1: V3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const e2: V3 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const n: V3 = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    const l = Math.hypot(n[0], n[1], n[2]) || 1;
    n[0] /= l; n[1] /= l; n[2] /= l;
    const col = this.colour(colour);
    const bk = this.batch.bucket(key, this.wx((a[0] + c[0]) / 2, (a[2] + c[2]) / 2), this.wz((a[0] + c[0]) / 2, (a[2] + c[2]) / 2));
    const ax = Math.abs(n[0]); const ay = Math.abs(n[1]); const az = Math.abs(n[2]);
    const map = (p: V3): [number, number] => (ay >= ax && ay >= az ? [p[0], p[2]] : ax >= az ? [p[2], p[1]] : [p[0], p[1]]);
    const pts = [a, b, c, d];
    for (const i of [0, 1, 2, 0, 2, 3]) { const t = map(pts[i]); this.push(bk, pts[i], n, t[0], t[1], col); }
  }

  tri(key: Mat, a: V3, b: V3, c: V3, colour: number | Color): void {
    const e1: V3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const e2: V3 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const n: V3 = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    const l = Math.hypot(n[0], n[1], n[2]) || 1;
    n[0] /= l; n[1] /= l; n[2] /= l;
    const col = this.colour(colour);
    const bk = this.batch.bucket(key, this.wx(a[0], a[2]), this.wz(a[0], a[2]));
    const ax = Math.abs(n[0]); const az = Math.abs(n[2]);
    for (const p of [a, b, c]) this.push(bk, p, n, ax >= az ? p[2] : p[0], p[1], col);
  }

  /**
   * An upright box centred at (x, y, z) in this frame: w along x, h up, d along z, turned by
   * `turn` about its own centre. `skip` leaves out faces nobody sees: 1 bottom, 2 top, 4 back.
   */
  box(key: Mat, x: number, y: number, z: number, w: number, h: number, d: number, colour: number | Color, turn = 0, skip = 1): void {
    const col = this.colour(colour);
    const c = Math.cos(turn);
    const s = Math.sin(turn);
    const bk = this.batch.bucket(key, this.wx(x, z), this.wz(x, z));
    const hw = w / 2; const hh = h / 2; const hd = d / 2;
    const P = (px: number, py: number, pz: number): V3 => [x + px * c + pz * s, y + py, z - px * s + pz * c];
    const N = (nx: number, ny: number, nz: number): V3 => [nx * c + nz * s, ny, -nx * s + nz * c];
    const face = (corners: V3[], n: V3): void => {
      const pts = corners.map((q) => P(q[0], q[1], q[2]));
      const nn = N(n[0], n[1], n[2]);
      const ax = Math.abs(nn[0]); const ay = Math.abs(nn[1]); const az = Math.abs(nn[2]);
      for (const i of [0, 1, 2, 0, 2, 3]) {
        const q = pts[i];
        // World-ish texture coordinates, so neighbouring pieces of one wall line up.
        const wxv = this.wx(q[0], q[2]); const wzv = this.wz(q[0], q[2]);
        const [u, v] = ay >= ax && ay >= az ? [wxv, wzv] : ax >= az ? [q[2], q[1] + this.y] : [q[0], q[1] + this.y];
        this.push(bk, q, nn, u, v, col);
      }
    };
    face([[-hw, -hh, hd], [hw, -hh, hd], [hw, hh, hd], [-hw, hh, hd]], [0, 0, 1]);
    if (!(skip & 4)) face([[hw, -hh, -hd], [-hw, -hh, -hd], [-hw, hh, -hd], [hw, hh, -hd]], [0, 0, -1]);
    face([[hw, -hh, hd], [hw, -hh, -hd], [hw, hh, -hd], [hw, hh, hd]], [1, 0, 0]);
    face([[-hw, -hh, -hd], [-hw, -hh, hd], [-hw, hh, hd], [-hw, hh, -hd]], [-1, 0, 0]);
    if (!(skip & 2)) face([[-hw, hh, hd], [hw, hh, hd], [hw, hh, -hd], [-hw, hh, -hd]], [0, 1, 0]);
    if (!(skip & 1)) face([[-hw, -hh, -hd], [hw, -hh, -hd], [hw, -hh, hd], [-hw, -hh, hd]], [0, -1, 0]);
  }

  /** A box between two heights: x0..x1 along the front, y0..y1 up, z0..z1 out. */
  span(key: Mat, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, colour: number | Color, skip = 1): void {
    this.box(key, (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, x1 - x0, y1 - y0, z1 - z0, colour, 0, skip);
  }

  /** A round post or drum of `sides` faces standing on (x, y0, z); `top` is its radius at the top. */
  cylinder(key: Mat, x: number, y0: number, z: number, r: number, h: number, colour: number | Color, sides = 8, top = r, cap = true): void {
    const col = this.colour(colour);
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

  /** A round dome or ball segment: centre (x, y, z), radius r, squashed by sy; from the equator up when `half`. */
  dome(key: Mat, x: number, y: number, z: number, r: number, colour: number | Color, sy = 1, half = true, sides = 12, rings = 5): void {
    const start = half ? 0 : -Math.PI / 2;
    for (let i = 0; i < rings; i++) {
      const a0 = start + (i / rings) * (Math.PI / 2 - start);
      const a1 = start + ((i + 1) / rings) * (Math.PI / 2 - start);
      const r0 = Math.max(Math.cos(a0) * r, 0.001);
      const r1 = Math.max(Math.cos(a1) * r, 0.001);
      this.cylinder(key, x, y + Math.sin(a0) * r * sy, z, r0, Math.max((Math.sin(a1) - Math.sin(a0)) * r * sy, 0.001), colour, sides, r1, false);
    }
  }

  /** A geometry given in this frame's local space (y from the frame's base), tinted one colour. */
  geo(key: Mat, g: BufferGeometry, colour: number | Color): void {
    const s = g.index ? g.toNonIndexed() : g.clone();
    if (!s.attributes.normal) s.computeVertexNormals();
    const p = s.attributes.position;
    const n = s.attributes.normal;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i); const z = p.getZ(i);
      p.setXYZ(i, this.wx(x, z), p.getY(i) + this.y, this.wz(x, z));
      const nx = n.getX(i); const nz = n.getZ(i);
      n.setXYZ(i, nx * this.cos + nz * this.sin, n.getY(i), -nx * this.sin + nz * this.cos);
    }
    if (s.attributes.color) s.deleteAttribute('color');
    this.batch.geometry(key, s, typeof colour === 'number' ? new Color(colour) : colour);
  }

  /** A thin straight rod between two local points: rebar, a rope, a pole. */
  rod(key: Mat, a: V3, b: V3, r: number, colour: number | Color, sides = 4): void {
    const col = this.colour(colour);
    const d: V3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const len = Math.hypot(d[0], d[1], d[2]) || 1;
    const t: V3 = [d[0] / len, d[1] / len, d[2] / len];
    // Two axes across the rod.
    const up: V3 = Math.abs(t[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    const u: V3 = [t[1] * up[2] - t[2] * up[1], t[2] * up[0] - t[0] * up[2], t[0] * up[1] - t[1] * up[0]];
    const ul = Math.hypot(u[0], u[1], u[2]);
    u[0] /= ul; u[1] /= ul; u[2] /= ul;
    const v: V3 = [t[1] * u[2] - t[2] * u[1], t[2] * u[0] - t[0] * u[2], t[0] * u[1] - t[1] * u[0]];
    const bk = this.batch.bucket(key, this.wx(a[0], a[2]), this.wz(a[0], a[2]));
    for (let i = 0; i < sides; i++) {
      const a0 = (i / sides) * Math.PI * 2;
      const a1 = ((i + 1) / sides) * Math.PI * 2;
      const off = (ang: number): V3 => [(u[0] * Math.cos(ang) + v[0] * Math.sin(ang)) * r, (u[1] * Math.cos(ang) + v[1] * Math.sin(ang)) * r, (u[2] * Math.cos(ang) + v[2] * Math.sin(ang)) * r];
      const o0 = off(a0); const o1 = off(a1); const om = off((a0 + a1) / 2);
      const n: V3 = [om[0] / r, om[1] / r, om[2] / r];
      const p: V3[] = [[a[0] + o0[0], a[1] + o0[1], a[2] + o0[2]], [a[0] + o1[0], a[1] + o1[1], a[2] + o1[2]], [b[0] + o1[0], b[1] + o1[1], b[2] + o1[2]], [b[0] + o0[0], b[1] + o0[1], b[2] + o0[2]]];
      for (const q of [0, 1, 2, 0, 2, 3]) this.push(bk, p[q], n, q === 1 || q === 2 ? len : 0, i * 0.1, col);
    }
  }
}

/** Small deterministic random numbers from a seed. */
export function rng(seed: number): () => number {
  let s = (Math.floor(seed) ^ 0x9e3779b9) >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A colour nudged a little in lightness and hue, so no two neighbours are quite the same. */
export function vary(hex: number, r: () => number, amount = 0.06): Color {
  const c = new Color(hex);
  const hsl = { h: 0, s: 0, l: 0 };
  c.getHSL(hsl);
  return c.setHSL((hsl.h + (r() - 0.5) * amount * 0.3 + 1) % 1, Math.min(1, Math.max(0, hsl.s + (r() - 0.5) * amount)), Math.min(1, Math.max(0, hsl.l + (r() - 0.5) * amount)));
}

export const pick = <T>(list: readonly T[], r: () => number): T => list[Math.floor(r() * list.length) % list.length];

/**
 * A weathered boulder of quarried limestone, w x h x d, centred on the origin: a cube with its
 * edges and corners worn round (a superellipsoid), its faces gently dished and bulged, a few
 * broad flat facets where it split, and smooth normals so it reads as stone, not as a shard.
 * `wet` (a height in the boulder's own frame, or null) darkens the skin below it by `dark`.
 * uvs wrap it in metres so the stone's photograph keeps its scale.
 */
export function boulder(seed: number, w: number, h: number, d: number, detail = 2, wet: number | null = null, dark: Color | null = null): BufferGeometry {
  const r = rng(seed);
  const g = mergeVertices(new IcosahedronGeometry(1, detail).deleteAttribute('normal').deleteAttribute('uv'));
  const p = g.attributes.position;
  // Three broad split faces, each cutting a slice off: where the stone broke from the quarry.
  const cuts = [0, 1, 2, 3, 4].map((k) => {
    const a = (k / 5) * Math.PI * 2 + r() * 1.1; const b = (r() - 0.25) * 1.3;
    return { n: [Math.cos(a) * Math.cos(b), Math.sin(b), Math.sin(a) * Math.cos(b)], at: 0.6 + r() * 0.2 };
  });
  const ph = [r() * 6.3, r() * 6.3, r() * 6.3, r() * 6.3];
  const col: number[] = [];
  const uv: number[] = [];
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i); let y = p.getY(i); let z = p.getZ(i);
    // Toward a cube, with round edges: |v|^0.55 keeps the corners soft.
    const sq = (v: number): number => Math.sign(v) * Math.abs(v) ** 0.6;
    x = sq(x); y = sq(y); z = sq(z);
    // Worn lumps and hollows, low and broad.
    const bump = 1 + 0.07 * Math.sin(x * 2.3 + ph[0]) * Math.sin(z * 2.1 + ph[1]) + 0.05 * Math.sin(y * 3.1 + ph[2] + x * 1.7) + 0.03 * Math.sin((x + z) * 5.3 + ph[3]);
    x *= bump; y *= bump; z *= bump;
    // The split faces: points past a plane are pulled back onto it, a little softened.
    for (const c of cuts) {
      const t = x * c.n[0] + y * c.n[1] + z * c.n[2];
      if (t > c.at) { const k = (t - c.at) * 0.94; x -= c.n[0] * k; y -= c.n[1] * k; z -= c.n[2] * k; }
    }
    const wx = (x * w) / 2.2; const wy = (y * h) / 2.2; const wz = (z * d) / 2.2;
    p.setXYZ(i, wx, wy, wz);
    uv.push(Math.atan2(wz, wx) * Math.max(w, d) * 0.5, wy + Math.hypot(wx, wz) * 0.3);
    const low = wet !== null && dark ? Math.min(1, Math.max(0, (wet - wy) / 0.12)) : 0;
    // A shade darker in the hollows underneath, where dust and damp sit.
    const under = 0.86 + 0.14 * Math.min(1, Math.max(0, y * 0.8 + 0.6));
    // Weathering: blotches of grey and buff, darker pits, as sun and salt leave a limestone block.
    const blot = 0.9 + 0.1 * Math.sin(wx * 3.7 + ph[1] + Math.sin(wz * 2.9 + ph[2]) * 1.6) * Math.sin(wz * 3.3 + wy * 2.1 + ph[0]);
    col.push(...(low ? [1 + (dark!.r - 1) * low, 1 + (dark!.g - 1) * low, 1 + (dark!.b - 1) * low] : [1, 1, 1]).map((v) => v * under * blot));
  }
  g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}
