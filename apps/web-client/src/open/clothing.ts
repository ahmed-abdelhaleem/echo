import {
  BufferAttribute, BufferGeometry, CatmullRomCurve3, Color, DoubleSide, Float32BufferAttribute, Matrix4, Mesh, MeshStandardMaterial,
  Object3D, TextureSource, Uint16BufferAttribute, Vector2, Vector3,
  type ColorRepresentation, type Material, type Skeleton, type SkinnedMesh, type Texture,
} from 'three';
import { SkinnedMesh as SkinnedMeshClass } from 'three';
import { boundsLike } from '../character/bounds';
import type { Person } from '../character/person';
import { SEE_PEOPLE_GLSL, SEE_THROUGH, SEE_THROUGH_GLSL } from '../render/see-through';
import type { Disposables } from './dispose';
import { patch } from './patch';
import { paintBody, skinTone, type Paint, type PaintWork } from './clothing-paint';
import { openHeadHair, tailored, type Fit } from './clothing-wear';

/*
 * Clothes on the shipped bodies. Four files:
 *
 * - `clothing-outfits.ts`: who wears what. `outfit(name)` for every named person of the
 *   journeys, `crowd(place, seed, count)` for a place's passers-by. Start there.
 * - `clothing-paint.ts`: what a body already wears, repainted by zone. A modelled headscarf,
 *   jacket or robe in another colour costs nothing to draw and beats anything made in code.
 * - `clothing-wear.ts`: garments that hang, made where nothing modelled exists. Coats, puffer
 *   jackets, robes and tunics are one lofted surface from collar to hem with set-in sleeves;
 *   scarves are wound round the neck; hats, turbans and headscarves fit the skull.
 * - this file: the wardrobe that puts them on, close shells made from the body's own surface
 *   (mittens, leggings, skate boots), the mask and snorkel, and the checks.
 *
 * Everything a person wears is one skinned mesh in one cloth material (plus the glass of a
 * mask), coloured per vertex: one draw call more than the body, two with its shadow. What a
 * garment hides of the body is left out of the body's triangles, so the outfit underneath
 * cannot show through and a dressed body costs little more than a plain one (measured: 1.15
 * times on average for a winter crowd, never more than 1.4).
 *
 * All the work happens in the body's bind space, where this skeleton stands in an A pose with
 * +z up, -y forward and +x to the body's left.
 */

export type Garment =
  | 'galabeya' | 'turban' | 'cap' | 'headscarf'
  | 'swim-tunic' | 'leggings' | 'swim-cap'
  | 'coat' | 'puffer' | 'scarf' | 'beanie' | 'bobble-beanie' | 'mittens'
  | 'helmet' | 'skates' | 'mask' | 'apron';

export const GARMENTS: readonly Garment[] = [
  'galabeya', 'turban', 'cap', 'headscarf', 'swim-tunic', 'leggings', 'swim-cap',
  'coat', 'puffer', 'scarf', 'beanie', 'bobble-beanie', 'mittens', 'helmet', 'skates', 'mask', 'apron',
];

/** What someone wears, and in which colours. `trim` is a garment's second colour (a stripe, a band, a print, the snorkel's top). */
export interface Outfit {
  wear: readonly Garment[];
  /** A coat cut short (to mid thigh) or a puffer cut long (a parka); otherwise a knee-length coat and a hip-length puffer. */
  cut?: 'short' | 'long';
  /** What the body already wears, repainted (see clothing-paint.ts). Costs nothing to draw. */
  paint?: readonly Paint[];
  colour?: Partial<Record<Garment, ColorRepresentation>>;
  trim?: Partial<Record<Garment, ColorRepresentation>>;
}

/** A dressed person. */
export interface Dressed {
  readonly pieces: readonly Object3D[];
  /** How far the skates' blades stand below the soles, metres: whoever carries a skater raises the hips by this much. */
  readonly lift: number;
  /** Per body part: how far under the clothes each of its vertices is, 0..1. For checks. */
  readonly covered: ReadonlyMap<SkinnedMesh, Float32Array>;
  /** Take everything off again and give the body back its own geometry and hair. */
  remove(): void;
}

/** Only what clothing needs of the kit: its cached fabric maps. */
export interface FabricSource { texture(file: string, colour: boolean): Promise<Texture> }

// ---------------------------------------------------------------- fabrics

export type Fabric = 'cotton' | 'wool' | 'knit' | 'down' | 'lycra' | 'jersey' | 'plastic' | 'glass' | 'steel' | 'leather' | 'rubber';
/** How a fabric looks: maps from the kit (sized in metres), roughness, sheen and how deep its folds go. */
const FABRIC: Readonly<Record<Fabric, { tile?: number; roughness: number; metal?: number; drape: number; ring: number; cloth: boolean; kind: number; sheen: number }>> = {
  cotton: { tile: 0.22, roughness: 1, drape: 0.012, ring: 0.004, cloth: true, kind: 1, sheen: 0.25 },
  wool: { tile: 0.16, roughness: 1, drape: 0.009, ring: 0.0035, cloth: true, kind: 1, sheen: 0.5 },
  knit: { tile: 0.07, roughness: 1, drape: 0.004, ring: 0.002, cloth: true, kind: 2, sheen: 0.45 },
  down: { roughness: 0.82, drape: 0.003, ring: 0.004, cloth: true, kind: 0, sheen: 0.2 },
  lycra: { tile: 0.08, roughness: 0.86, drape: 0.003, ring: 0.002, cloth: true, kind: 0, sheen: 0.12 },
  jersey: { tile: 0.12, roughness: 1, drape: 0.01, ring: 0.003, cloth: true, kind: 1, sheen: 0.3 },
  plastic: { roughness: 0.5, drape: 0, ring: 0, cloth: false, kind: 0, sheen: 0 },
  glass: { roughness: 0.04, drape: 0, ring: 0, cloth: false, kind: 0, sheen: 0 },
  steel: { roughness: 0.3, metal: 1, drape: 0, ring: 0, cloth: false, kind: 0, sheen: 0 },
  leather: { roughness: 0.62, drape: 0, ring: 0.0015, cloth: true, kind: 0, sheen: 0.05 },
  rubber: { roughness: 0.85, drape: 0, ring: 0, cloth: false, kind: 0, sheen: 0 },
};

/** Colours a garment is made in unless the outfit says otherwise. */
const COLOUR: Readonly<Record<Garment, [number, number]>> = {
  galabeya: [0xe9e4d8, 0xb8ab90], turban: [0xf1ede4, 0xd9d2c2], cap: [0xf4f1ea, 0xd8d2c4], headscarf: [0x6b4a5e, 0x8a6a7c],
  'swim-tunic': [0x1d3550, 0x3f8f9a], leggings: [0x1a2433, 0x1a2433], 'swim-cap': [0x1d3550, 0x3f8f9a],
  coat: [0x4a3b33, 0x2a2420], puffer: [0x2f4a3c, 0x20262a], scarf: [0xa8332d, 0xe8dcc4], beanie: [0x2c4f72, 0xd8cfbd],
  'bobble-beanie': [0xb5462e, 0xeee6d6], mittens: [0x8e2f2a, 0xe8e0d0], helmet: [0x2f8fd0, 0xf2f2f2], skates: [0xf2efe8, 0xb9c0c8],
  mask: [0x1c2c3a, 0xe07a2a], apron: [0xf2efe6, 0xd8d2c4],
};

// ---------------------------------------------------------------- the body in bind space

/** One skinned part of a body, welded where UV seams split its vertices. Weights are in the body skeleton's bone order. */
export interface Skin {
  mesh: SkinnedMesh;
  /** The part's own geometry, as the cast shares it: not whatever a wardrobe has put on the mesh since. */
  geo: BufferGeometry;
  /** Welded vertex count. */
  n: number;
  pos: Float32Array;
  nor: Float32Array;
  si: Uint16Array;
  sw: Float32Array;
  /** Bone with the most weight, per welded vertex. */
  dom: Int16Array;
  tri: Uint32Array;
  /** Original vertex -> welded vertex. */
  weld: Int32Array;
}

export type W = { i: number[]; w: number[] };

const UP = new Vector3(0, 0, 1);
const FRONT = new Vector3(0, -1, 0);

/** Keep the four largest influences and make them add up to one. */
export function top4(m: Map<number, number>): W {
  const list = [...m].filter(([, w]) => w > 1e-5).sort((a, b) => b[1] - a[1] || a[0] - b[0]).slice(0, 4);
  const sum = list.reduce((s, [, w]) => s + w, 0) || 1;
  const i = list.map(([b]) => b);
  const w = list.map(([, x]) => x / sum);
  while (i.length < 4) { i.push(0); w.push(0); }
  return { i, w };
}

export function mixW(parts: readonly (readonly [W, number])[]): W {
  const m = new Map<number, number>();
  for (const [x, f] of parts) if (f > 0) for (let k = 0; k < 4; k++) if (x.w[k] > 0) m.set(x.i[k], (m.get(x.i[k]) ?? 0) + x.w[k] * f);
  return top4(m);
}

export const one = (bone: number): W => ({ i: [bone, 0, 0, 0], w: [1, 0, 0, 0] });

/** Welds a skinned mesh by position and gives its smooth normals in bind space, with weights remapped to `bones`. */
function weldSkin(mesh: SkinnedMesh, g: BufferGeometry, toBody: (local: number) => number, toBind: Matrix4): Skin {
  const p = g.attributes.position as BufferAttribute;
  const si = g.attributes.skinIndex as BufferAttribute;
  const sw = g.attributes.skinWeight as BufferAttribute;
  const index = g.index ? Array.from(g.index.array as ArrayLike<number>) : Array.from({ length: p.count }, (_, i) => i);
  const key = new Map<string, number>();
  const weld = new Int32Array(p.count);
  const v = new Vector3();
  const pos: number[] = [];
  const skI: number[] = [];
  const skW: number[] = [];
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).applyMatrix4(toBind);
    const k = `${Math.round(v.x * 2e4)},${Math.round(v.y * 2e4)},${Math.round(v.z * 2e4)}`;
    let w = key.get(k);
    if (w === undefined) {
      w = pos.length / 3;
      key.set(k, w);
      pos.push(v.x, v.y, v.z);
      for (let c = 0; c < 4; c++) { skI.push(toBody(si.getComponent(i, c))); skW.push(sw.getComponent(i, c)); }
    }
    weld[i] = w;
  }
  const n = pos.length / 3;
  const tri: number[] = [];
  for (let t = 0; t < index.length; t += 3) {
    const [a, b, c] = [weld[index[t]], weld[index[t + 1]], weld[index[t + 2]]];
    if (a !== b && b !== c && a !== c) tri.push(a, b, c);
  }
  // Area-weighted normals over the welded surface: no hard edges where the UVs were split.
  const nor = new Float32Array(n * 3);
  const A = new Vector3(); const B = new Vector3(); const C = new Vector3(); const N = new Vector3();
  for (let t = 0; t < tri.length; t += 3) {
    A.fromArray(pos, tri[t] * 3); B.fromArray(pos, tri[t + 1] * 3); C.fromArray(pos, tri[t + 2] * 3);
    N.subVectors(B, A).cross(C.sub(A));
    for (let k = 0; k < 3; k++) for (let c = 0; c < 3; c++) nor[tri[t + k] * 3 + c] += N.getComponent(c);
  }
  for (let i = 0; i < n; i++) { N.fromArray(nor, i * 3).normalize(); N.toArray(nor, i * 3); }
  const dom = new Int16Array(n);
  for (let i = 0; i < n; i++) {
    let best = 0;
    for (let c = 1; c < 4; c++) if (skW[i * 4 + c] > skW[i * 4 + best]) best = c;
    dom[i] = skI[i * 4 + best];
  }
  return { mesh, geo: g, n, pos: new Float32Array(pos), nor, si: new Uint16Array(skI), sw: new Float32Array(skW), dom, tri: new Uint32Array(tri), weld };
}

export const weightsOf = (s: Skin, v: number): W => ({ i: Array.from(s.si.subarray(v * 4, v * 4 + 4)), w: Array.from(s.sw.subarray(v * 4, v * 4 + 4)) });

/** Points in a uniform grid, to ask what is near. */
export class Grid {
  private readonly cells = new Map<string, number[]>();
  readonly pts: number[] = [];
  constructor(private readonly size = 0.04) {}
  add(x: number, y: number, z: number): number {
    const i = this.pts.length / 3;
    this.pts.push(x, y, z);
    const k = this.key(x, y, z);
    const c = this.cells.get(k);
    if (c) c.push(i); else this.cells.set(k, [i]);
    return i;
  }
  private key(x: number, y: number, z: number): string { return `${Math.floor(x / this.size)},${Math.floor(y / this.size)},${Math.floor(z / this.size)}`; }
  /** Every point within `r` of p (r at most a few cells). */
  near(p: Vector3, r: number, fn: (i: number, d2: number) => void): void {
    const s = this.size;
    const n = Math.ceil(r / s);
    const [cx, cy, cz] = [Math.floor(p.x / s), Math.floor(p.y / s), Math.floor(p.z / s)];
    for (let x = cx - n; x <= cx + n; x++) for (let y = cy - n; y <= cy + n; y++) for (let z = cz - n; z <= cz + n; z++) {
      const c = this.cells.get(`${x},${y},${z}`);
      if (!c) continue;
      for (const i of c) {
        const d2 = (this.pts[i * 3] - p.x) ** 2 + (this.pts[i * 3 + 1] - p.y) ** 2 + (this.pts[i * 3 + 2] - p.z) ** 2;
        if (d2 <= r * r) fn(i, d2);
      }
    }
  }
  nearest(p: Vector3): number {
    let best = -1;
    let bd = Infinity;
    for (let r = this.size; best < 0 && r < 2; r *= 2) this.near(p, r, (i, d2) => { if (d2 < bd) { bd = d2; best = i; } });
    return best;
  }
}

/** What is already worn: its points, for clearance, and its triangles, for fitting hats and hoods over it. */
export class Worn extends Grid {
  readonly tris: number[] = [];
}

/** A body read once per model: its parts welded in bind space, its bones and a grid of its surface. */
export class Body {
  readonly skeleton: Skeleton;
  readonly bindMatrix: Matrix4;
  readonly body: Skin[];
  readonly head: Skin[];
  readonly hair: Skin[];
  /** Every body and head vertex, for nearest-weight lookups. Index -> [skin, vertex]. */
  readonly surface = new Grid(0.03);
  readonly owner: [Skin, number][] = [];
  private readonly names = new Map<string, number>();

  constructor(meshes: { mesh: SkinnedMesh; part: 'body' | 'head' | 'hair'; geometry?: BufferGeometry }[]) {
    const main = meshes.filter((m) => m.part === 'body').sort((a, b) => (b.geometry ?? b.mesh.geometry).attributes.position.count - (a.geometry ?? a.mesh.geometry).attributes.position.count)[0];
    if (!main) throw new Error('A body to dress needs a skinned "body" part');
    this.skeleton = main.mesh.skeleton;
    this.bindMatrix = main.mesh.bindMatrix.clone();
    this.skeleton.bones.forEach((b, i) => this.names.set(b.name, i));
    // Not `bindMatrixInverse`: three rewrites that every frame from where the body stands now,
    // so a body that has been placed and moved would be read from the wrong place.
    const unbind = main.mesh.bindMatrix.clone().invert();
    const skins = meshes.map(({ mesh, part, geometry }) => {
      const map = mesh.skeleton.bones.map((b) => this.names.get(b.name) ?? 0);
      // Into the main body's bind space, whatever the part's own bind matrix is.
      const toBind = unbind.clone().multiply(mesh.bindMatrix);
      return { part, skin: weldSkin(mesh, geometry ?? mesh.geometry, (i) => map[i], toBind) };
    });
    this.body = skins.filter((s) => s.part === 'body').map((s) => s.skin);
    this.head = skins.filter((s) => s.part === 'head').map((s) => s.skin);
    this.hair = skins.filter((s) => s.part === 'hair').map((s) => s.skin);
    for (const s of [...this.body, ...this.head]) for (let v = 0; v < s.n; v++) { this.surface.add(s.pos[v * 3], s.pos[v * 3 + 1], s.pos[v * 3 + 2]); this.owner.push([s, v]); }
  }

  bone(name: string): number {
    const i = this.names.get(name);
    if (i === undefined) throw new Error(`Body has no bone ${name}`);
    return i;
  }

  has(name: string): boolean { return this.names.has(name); }

  private readonly clothOf = new Map<Skin, Uint8Array | null>();

  /**
   * Per welded vertex of a body part: is it cloth (1) or skin (0), by the colour of its texture
   * there? For hiding the collar of what a body wears under a made garment. Null without a DOM.
   */
  cloth(s: Skin): Uint8Array | null {
    let out = this.clothOf.get(s);
    if (out !== undefined) return out;
    out = null;
    const map = (s.mesh.material as MeshStandardMaterial).map;
    const img = map?.image as (CanvasImageSource & { width: number; height: number }) | undefined;
    const uv = s.geo.attributes.uv as BufferAttribute | undefined;
    if (typeof document !== 'undefined' && img?.width && uv) {
      const canvas = document.createElement('canvas');
      canvas.width = img.width;
      canvas.height = img.height;
      const c = canvas.getContext('2d', { willReadFrequently: true })!;
      c.drawImage(img, 0, 0);
      const d = c.getImageData(0, 0, canvas.width, canvas.height).data;
      out = new Uint8Array(s.n).fill(2);
      for (let i = 0; i < s.weld.length; i++) {
        const v = s.weld[i];
        if (out[v] !== 2) continue;
        const x = Math.min(canvas.width - 1, Math.max(0, Math.floor(uv.getX(i) * canvas.width)));
        const y = Math.min(canvas.height - 1, Math.max(0, Math.floor((map!.flipY ? 1 - uv.getY(i) : uv.getY(i)) * canvas.height)));
        const k = (y * canvas.width + x) * 4;
        out[v] = skinTone(d[k], d[k + 1], d[k + 2]) ? 0 : 1;
      }
    }
    this.clothOf.set(s, out);
    return out;
  }

  /** A bone's position in bind space. */
  at(name: string, out = new Vector3()): Vector3 {
    const j = this.bone(name);
    const m = new Matrix4().copy(this.skeleton.boneInverses[j]).invert().premultiply(new Matrix4().copy(this.bindMatrix).invert());
    return out.setFromMatrixPosition(m);
  }

  /** From bind space into a bone's own frame, for a rigid piece hung on that bone. */
  toBone(name: string): Matrix4 {
    return new Matrix4().copy(this.skeleton.boneInverses[this.bone(name)]).multiply(this.bindMatrix);
  }

  /** The skin weights of the nearest body or head vertex. */
  weightsNear(p: Vector3, allow?: (bone: number) => boolean): W {
    const i = this.surface.nearest(p);
    const [s, v] = this.owner[i];
    const w = weightsOf(s, v);
    if (!allow) return w;
    const m = new Map<number, number>();
    for (let k = 0; k < 4; k++) if (w.w[k] > 0 && allow(w.i[k])) m.set(w.i[k], w.w[k]);
    return m.size ? top4(m) : one(this.bone('Bip01_Spine2'));
  }

  /** What part a bone belongs to. */
  group(bone: number): string {
    const n = this.skeleton.bones[bone]?.name ?? '';
    if (/_(L|R)_(UpperArm|Forearm)$/.test(n)) return `arm${n.includes('_L_') ? 'L' : 'R'}`;
    if (/_(L|R)_(Hand|Finger\d+)$/.test(n)) return `hand${n.includes('_L_') ? 'L' : 'R'}`;
    if (/_(L|R)_(Thigh|Calf)$/.test(n)) return `leg${n.includes('_L_') ? 'L' : 'R'}`;
    if (/_(L|R)_(Foot|Toe0)$/.test(n)) return `foot${n.includes('_L_') ? 'L' : 'R'}`;
    if (/Bip01_(Head|[LRM][A-Z])/.test(n) && n !== 'Bip01_L_Clavicle' && n !== 'Bip01_R_Clavicle' && !/_(L|R)_/.test(n)) return 'head';
    return 'torso';
  }
}

// ---------------------------------------------------------------- building garments

/** Where on a garment a point is, for its folds and the weave: angle round, metres along, how much it hangs, how much it bunches. */
interface Param { theta: number; along: number; drape: number; ring: number }

/** A garment's geometry being made: vertices with weights, UVs and fold coordinates. Always built unindexed. */
export class Shape {
  readonly pos: number[] = [];
  readonly nor: number[] = [];
  readonly si: number[] = [];
  readonly sw: number[] = [];
  readonly uv: number[] = [];
  readonly fold: number[] = [];
  readonly tone: number[] = [];
  constructor(readonly fabric: Fabric, readonly trim = false) {}

  vertex(p: Vector3, n: Vector3, w: W, f: Param, tone = 1): void {
    this.pos.push(p.x, p.y, p.z);
    this.nor.push(n.x, n.y, n.z);
    this.si.push(...w.i);
    this.sw.push(...w.w);
    const tile = FABRIC[this.fabric].tile ?? 0.2;
    // The weave is measured in metres: round the angle at about a body's width.
    this.uv.push((f.theta * 0.16) / tile, f.along / tile);
    this.fold.push(f.theta, f.along, f.drape, f.ring);
    this.tone.push(tone);
  }

  get count(): number { return this.pos.length / 3; }

  geometry(skinned: boolean, toLocal?: Matrix4): BufferGeometry {
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new Float32BufferAttribute(this.uv, 2));
    g.setAttribute('fold', new Float32BufferAttribute(this.fold, 4));
    // Ambient shade made with the shape: under a collar, inside a sleeve, in a fold of the hood.
    g.setAttribute('color', new Float32BufferAttribute(this.tone.flatMap((t) => [t, t, t]), 3));
    if (skinned) {
      g.setAttribute('skinIndex', new Uint16BufferAttribute(this.si, 4));
      g.setAttribute('skinWeight', new Float32BufferAttribute(this.sw, 4));
    }
    if (toLocal) g.applyMatrix4(toLocal);
    g.computeBoundingSphere();
    g.computeBoundingBox();
    return g;
  }
}

/** A plane that keeps the side where n·p + d >= 0. A snug cut draws the cloth in to the body near it, as a neckline does. */
interface Cut { n: Vector3; d: number; hem?: number; snug?: boolean; round?: { x: number; y: number; r: number } }
const cutThrough = (n: Vector3, at: Vector3, hem = 0.006): Cut => { const u = n.clone().normalize(); return { n: u, d: -u.dot(at), hem }; };
/** How far inside a cut a point is. A round cut only cuts within `r` of a vertical axis: a neckline, not the shoulders beside it. */
const side = (c: Cut, p: Vector3): number => {
  const plane = c.n.dot(p) + c.d;
  return c.round ? Math.max(plane, Math.hypot(p.x - c.round.x, p.y - c.round.y) - c.round.r) : plane;
};

interface Pt { p: Vector3; n: Vector3; w: W; on: number }

/** How far round and along a body part a point is: the same fold coordinates on both sides of a triangle. */
type Frame = (p: Vector3) => { theta: number; along: number };

function limbFrame(a: Vector3, b: Vector3, c: Vector3): Frame {
  const ab = b.clone().sub(a);
  const bc = c.clone().sub(b);
  const lab = ab.length();
  const dirs = [ab.clone().normalize(), bc.clone().normalize()];
  const refs = dirs.map((d) => FRONT.clone().addScaledVector(d, -FRONT.dot(d)).normalize());
  const sides = dirs.map((d, i) => d.clone().cross(refs[i]));
  const v = new Vector3();
  return (p) => {
    const t = v.subVectors(p, a).dot(dirs[0]) / lab;
    const k = t < 1 ? 0 : 1;
    v.subVectors(p, k ? b : a);
    const along = k ? lab + v.dot(dirs[1]) : t * lab;
    return { theta: Math.atan2(v.dot(sides[k]), v.dot(refs[k])), along };
  };
}

const torsoFrame: Frame = (p) => ({ theta: Math.atan2(p.x, -(p.y - 0.02)), along: 1.6 - p.z });

/** Rules for a shell made from the body's own surface. */
interface ShellSpec {
  /** Which parts of the body it covers, by bone group. */
  groups: readonly string[];
  cuts: readonly Cut[];
  /** Metres out from the body at a point, given its group and how far along its limb it is (0 at the shoulder or hip, 1 at the wrist or ankle). */
  offset(group: string, t: number, p: Vector3): number;
  /** Folds per group. */
  folds(group: string, t: number, p: Vector3): { drape: number; ring: number };
  /** Bone groups whose weights are merged, for mittens: every finger moves as the middle one. */
  weights?(w: W): W;
  /** Below this height the body part hangs straight down from the chest instead of following the waist: robes. */
  hang?: number;
  /** Passes of smoothing over the pushed-out surface, so a loose garment does not show every facet of the body. */
  smooth?: number;
  /** Height of the hem a skirt continues from: the shell reports how far out it reaches just above it. */
  bottom?: number;
}

/** Bins round the body's middle, used by robes to hang and by skirts to continue them. */
const RING = 72;
export const AXIS_Y = 0.015;
const ringBin = (theta: number): number => ((Math.round((theta / (Math.PI * 2)) * RING) % RING) + RING) % RING;

/**
 * A shell from the body's own surface: kept where its bone group is listed and inside every
 * cut, pushed out by `offset`, smoothed, kept clear of whatever is already worn, and clipped
 * cleanly along the cuts. Each cut edge gets a turned-in hem so the cloth has thickness.
 * Returns the ring a robe hangs from, if asked to hang.
 */
function shell(b: Body, worn: Worn, spec: ShellSpec, fabric: Fabric): { shape: Shape; covered: Map<Skin, Float32Array>; hang: Float32Array | null; bottom: Float32Array | null } {
  const shape = new Shape(fabric);
  const frames = new Map<string, Frame>();
  for (const s of ['L', 'R'] as const) {
    frames.set(`arm${s}`, limbFrame(b.at(`Bip01_${s}_UpperArm`), b.at(`Bip01_${s}_Forearm`), b.at(`Bip01_${s}_Hand`)));
    frames.set(`hand${s}`, frames.get(`arm${s}`)!);
    frames.set(`leg${s}`, limbFrame(b.at(`Bip01_${s}_Thigh`), b.at(`Bip01_${s}_Calf`), b.at(`Bip01_${s}_Foot`)));
    frames.set(`foot${s}`, frames.get(`leg${s}`)!);
  }
  const lengths = new Map<string, number>();
  const limbLength = (g: string): number => {
    let l = lengths.get(g);
    if (l !== undefined) return l;
    const s = g.endsWith('L') ? 'L' : 'R';
    l = g.startsWith('arm') || g.startsWith('hand')
      ? b.at(`Bip01_${s}_UpperArm`).distanceTo(b.at(`Bip01_${s}_Forearm`)) + b.at(`Bip01_${s}_Forearm`).distanceTo(b.at(`Bip01_${s}_Hand`))
      : g.startsWith('leg') || g.startsWith('foot') ? b.at(`Bip01_${s}_Thigh`).distanceTo(b.at(`Bip01_${s}_Calf`)) + b.at(`Bip01_${s}_Calf`).distanceTo(b.at(`Bip01_${s}_Foot`)) : 1;
    lengths.set(g, l);
    return l;
  };
  const along = (g: string, p: Vector3): { theta: number; along: number; t: number } => {
    const f = (frames.get(g) ?? torsoFrame)(p);
    return { ...f, t: frames.has(g) ? clamp01(f.along / limbLength(g)) : 0 };
  };
  const covered = new Map<Skin, Float32Array>();
  let hang: Float32Array | null = null;
  const bottom = spec.bottom === undefined ? null : new Float32Array(RING);
  const tmp = new Vector3();
  const nn = new Vector3();
  for (const s of b.body) {
    const cover = new Float32Array(s.n);
    covered.set(s, cover);
    const keep = new Uint8Array(s.n);
    const group: string[] = [];
    for (let v = 0; v < s.n; v++) { group.push(b.group(s.dom[v])); keep[v] = spec.groups.includes(group[v]) ? 1 : 0; }
    for (let v = 0; v < s.n; v++) {
      if (!keep[v]) continue;
      tmp.fromArray(s.pos, v * 3);
      const inside = Math.min(...spec.cuts.map((c) => side(c, tmp)));
      // The body under the cloth is pulled in, fading out toward the garment's edges.
      if (inside > 0) cover[v] = smoothstep(0.005, 0.05, inside);
    }
    // Every kept vertex pushed out, then smoothed over its neighbours (Taubin, so it does not shrink).
    const disp = new Float32Array(s.n * 3);
    const least = new Float32Array(s.n);
    for (let v = 0; v < s.n; v++) {
      if (!keep[v]) continue;
      tmp.fromArray(s.pos, v * 3);
      nn.fromArray(s.nor, v * 3);
      const a = along(group[v], tmp);
      let off = spec.offset(group[v], a.t, tmp);
      for (const c of spec.cuts) if (c.snug) off = Math.min(off, 0.004 + Math.max(0, side(c, tmp)) * 0.3);
      least[v] = Math.max(off, clearance(worn, tmp, nn) + 0.006);
      tmp.addScaledVector(nn, least[v]).toArray(disp, v * 3);
    }
    const nbr: number[][] = Array.from({ length: s.n }, () => []);
    for (let t = 0; t < s.tri.length; t += 3) for (let k = 0; k < 3; k++) {
      const [x, y] = [s.tri[t + k], s.tri[t + ((k + 1) % 3)]];
      if (keep[x] && keep[y]) { nbr[x].push(y); nbr[y].push(x); }
    }
    const avg = new Vector3();
    const q = new Vector3();
    for (let pass = 0; pass < (spec.smooth ?? 2) * 2; pass++) {
      const was = disp.slice();
      const f = pass % 2 ? -0.53 : 0.5;
      for (let v = 0; v < s.n; v++) {
        if (!keep[v] || !nbr[v].length) continue;
        avg.set(0, 0, 0);
        for (const u of nbr[v]) avg.add(q.fromArray(was, u * 3));
        avg.divideScalar(nbr[v].length).sub(q.fromArray(was, v * 3));
        q.addScaledVector(avg, f).toArray(disp, v * 3);
      }
    }
    // Never closer to the body than 70% of what was asked for.
    for (let v = 0; v < s.n; v++) {
      if (!keep[v]) continue;
      tmp.fromArray(s.pos, v * 3);
      nn.fromArray(s.nor, v * 3);
      q.fromArray(disp, v * 3);
      const out = q.clone().sub(tmp).dot(nn);
      if (out < least[v] * 0.7) q.addScaledVector(nn, least[v] * 0.7 - out).toArray(disp, v * 3);
    }
    if (spec.hang !== undefined) {
      // The ring round the chest that a robe falls straight from.
      const ring = hang ?? new Float32Array(RING);
      for (let v = 0; v < s.n; v++) {
        if (!keep[v] || group[v] !== 'torso') continue;
        q.fromArray(disp, v * 3);
        if (q.z < spec.hang - 0.06 || q.z > spec.hang + 0.03) continue;
        const k = ringBin(Math.atan2(q.x, -(q.y - AXIS_Y)));
        ring[k] = Math.max(ring[k], Math.hypot(q.x, q.y - AXIS_Y));
      }
      hang = ringRadii(RING, (r) => r.set(ring), 2);
      for (let v = 0; v < s.n; v++) {
        if (!keep[v] || group[v] !== 'torso') continue;
        q.fromArray(disp, v * 3);
        if (q.z >= spec.hang) continue;
        const r = Math.hypot(q.x, q.y - AXIS_Y);
        const want = hang[ringBin(Math.atan2(q.x, -(q.y - AXIS_Y)))] * lerp(1, 0.97, smoothstep(spec.hang, spec.hang - 0.06, q.z));
        if (r < want) { q.x *= want / r; q.y = AXIS_Y + (q.y - AXIS_Y) * (want / r); q.toArray(disp, v * 3); }
      }
    }
    if (bottom && spec.bottom !== undefined) for (let v = 0; v < s.n; v++) {
      if (!keep[v] || group[v] !== 'torso' || s.pos[v * 3 + 2] > spec.bottom + 0.06 || s.pos[v * 3 + 2] < spec.bottom - 0.03) continue;
      q.fromArray(disp, v * 3);
      const k = ringBin(Math.atan2(q.x, -(q.y - AXIS_Y)));
      bottom[k] = Math.max(bottom[k], Math.hypot(q.x, q.y - AXIS_Y));
    }
    // Normals of the pushed-out surface itself.
    const dn = new Float32Array(s.n * 3);
    const A = new Vector3(); const B = new Vector3(); const C = new Vector3();
    for (let t = 0; t < s.tri.length; t += 3) {
      const ids = [s.tri[t], s.tri[t + 1], s.tri[t + 2]];
      if (!ids.every((v) => keep[v])) continue;
      A.fromArray(disp, ids[0] * 3); B.fromArray(disp, ids[1] * 3); C.fromArray(disp, ids[2] * 3);
      nn.subVectors(B, A).cross(C.sub(A));
      for (const v of ids) for (let c = 0; c < 3; c++) dn[v * 3 + c] += nn.getComponent(c);
    }
    for (let v = 0; v < s.n; v++) { if (!keep[v]) continue; nn.fromArray(dn, v * 3); if (nn.lengthSq() < 1e-16) nn.fromArray(s.nor, v * 3); nn.normalize().toArray(dn, v * 3); }

    type P = Pt & { d: Vector3; key: string };
    const edgeCache = new Map<string, P>();
    const pt = (v: number): P => ({ p: new Vector3().fromArray(s.pos, v * 3), n: new Vector3().fromArray(dn, v * 3), w: weightsOf(s, v), on: -1, d: new Vector3().fromArray(disp, v * 3), key: `${v}` });
    for (let t = 0; t < s.tri.length; t += 3) {
      const ids = [s.tri[t], s.tri[t + 1], s.tri[t + 2]];
      if (!ids.every((v) => keep[v])) continue;
      let poly: P[] = ids.map(pt);
      spec.cuts.forEach((c, ci) => {
        const out: P[] = [];
        for (let k = 0; k < poly.length; k++) {
          const A2 = poly[k];
          const B2 = poly[(k + 1) % poly.length];
          const da = side(c, A2.p);
          const db = side(c, B2.p);
          if (da >= 0) out.push(A2);
          if ((da >= 0) !== (db >= 0)) {
            const key = `${[A2.key, B2.key].sort().join('|')}#${ci}`;
            let x = edgeCache.get(key);
            if (!x) {
              const f = da / (da - db);
              x = { p: A2.p.clone().lerp(B2.p, f), n: A2.n.clone().lerp(B2.n, f).normalize(), w: mixW([[A2.w, 1 - f], [B2.w, f]]), on: ci, d: A2.d.clone().lerp(B2.d, f), key };
              edgeCache.set(key, x);
            }
            out.push(x);
          }
        }
        poly = out;
      });
      if (poly.length < 3) continue;
      // The whole triangle is measured in one part's coordinates, so its weave and folds do not smear; parts meet at a seam.
      const g = group[ids[1]] === group[ids[2]] ? group[ids[1]] : group[ids[0]];
      const made = poly.map((x) => {
        const a = along(g, x.p);
        return { p: x.d, n: x.n, w: spec.weights ? spec.weights(x.w) : x.w, f: { theta: a.theta, along: a.along, ...spec.folds(g, a.t, x.p) }, on: x.on };
      });
      unwrap(made.map((m) => m.f));
      for (let k = 1; k < made.length - 1; k++) for (const m of [made[0], made[k], made[k + 1]]) shape.vertex(m.p, m.n, m.w, m.f);
      // A turned-in hem along every cut edge.
      for (let k = 0; k < made.length; k++) {
        const A2 = made[k];
        const B2 = made[(k + 1) % made.length];
        if (A2.on < 0 || A2.on !== B2.on || spec.cuts[A2.on].hem === 0) continue;
        const hem = spec.cuts[A2.on].hem ?? 0.006;
        const out = spec.cuts[A2.on].n.clone().negate();
        const a2 = A2.p.clone().addScaledVector(A2.n, -hem * 1.6);
        const b2 = B2.p.clone().addScaledVector(B2.n, -hem * 1.6);
        for (const [p, w, f, tone] of [[A2.p, A2.w, A2.f, 1], [B2.p, B2.w, B2.f, 1], [b2, B2.w, B2.f, 0.55], [A2.p, A2.w, A2.f, 1], [b2, B2.w, B2.f, 0.55], [a2, A2.w, A2.f, 0.55]] as const) shape.vertex(p, out, w, f, tone);
      }
    }
  }
  return { shape, covered, hang, bottom: bottom ? ringRadii(RING, (r) => r.set(bottom), 1) : null };
}

/** How far out along n something already worn reaches from p, or 0. */
function clearance(worn: Worn, p: Vector3, n: Vector3): number {
  let most = 0;
  const q = new Vector3();
  worn.near(p, 0.06, (i) => {
    q.set(worn.pts[i * 3] - p.x, worn.pts[i * 3 + 1] - p.y, worn.pts[i * 3 + 2] - p.z);
    const along = q.dot(n);
    const off = Math.sqrt(Math.max(q.lengthSq() - along * along, 0));
    if (along > most && off < 0.035) most = along;
  });
  return most;
}

/** Angles in one polygon are brought within half a turn of each other, so a face never spans the seam backwards. */
function unwrap(fs: { theta: number }[]): void {
  for (const f of fs.slice(1)) {
    while (f.theta - fs[0].theta > Math.PI) f.theta -= Math.PI * 2;
    while (f.theta - fs[0].theta < -Math.PI) f.theta += Math.PI * 2;
  }
}

export const clamp01 = (x: number): number => Math.min(Math.max(x, 0), 1);
export const smoothstep = (a: number, b: number, x: number): number => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

/** A closed ring of radii round a centre, by angle, filled in and smoothed. */
function ringRadii(count: number, fill: (r: Float32Array) => void, smoothing = 2): Float32Array {
  const r = new Float32Array(count);
  fill(r);
  // Bins nobody fell into take their neighbours' radius.
  for (let pass = 0; pass < count && r.some((x) => x <= 0); pass++) {
    const was = r.slice();
    for (let i = 0; i < count; i++) if (was[i] <= 0) r[i] = Math.max(was[(i + count - 1) % count], was[(i + 1) % count]);
  }
  for (let pass = 0; pass < smoothing; pass++) {
    const was = r.slice();
    for (let i = 0; i < count; i++) r[i] = Math.max(was[i], (was[(i + count - 1) % count] + 2 * was[i] + was[(i + 1) % count]) / 4);
  }
  return r;
}

// ---------------------------------------------------------------- the head

/** A head read once: a centre, and how far the skull, face and hair reach in every direction. */
export class Skull {
  readonly c: Vector3;
  /** Radius of the head mesh by direction: AZ x EL bins, elevation -90..90. */
  readonly scalp: Float32Array;
  static readonly AZ = 64;
  static readonly EL = 48;
  readonly eyes: Vector3;
  readonly top: number;
  /** The skull without what stands off it, once `bareSkull` (clothing-wear.ts) has worked it out for this head. Read only. */
  bare?: Float32Array;

  constructor(readonly b: Body) {
    const lo = new Vector3(Infinity, Infinity, Infinity);
    const hi = new Vector3(-Infinity, -Infinity, -Infinity);
    const p = new Vector3();
    const head = b.at('Bip01_Head');
    for (const s of b.head) for (let v = 0; v < s.n; v++) { p.fromArray(s.pos, v * 3); if (p.z > head.z - 0.04) { lo.min(p); hi.max(p); } }
    this.top = hi.z;
    this.eyes = b.has('Bip01_LEye') && b.has('Bip01_REye') ? b.at('Bip01_LEye').add(b.at('Bip01_REye')).multiplyScalar(0.5) : new Vector3(0, lo.y + 0.02, hi.z - 0.1);
    // The middle of the skull: level with the eyes and about 8 cm behind them. Not the middle of
    // the head mesh, which on some bodies carries a bun of hair at the back.
    this.c = new Vector3(0, b.has('Bip01_LEye') ? this.eyes.y + 0.08 : (lo.y + hi.y) / 2 + 0.01, this.eyes.z + 0.008);
    this.scalp = this.fit([...b.head]);
  }

  /** Bin of a direction. */
  bin(d: Vector3): number {
    const az = Math.atan2(d.x, -d.y);
    const el = Math.asin(Math.max(-1, Math.min(1, d.z)));
    const i = Math.floor(((az + Math.PI) / (Math.PI * 2)) * Skull.AZ) % Skull.AZ;
    const j = Math.min(Skull.EL - 1, Math.floor(((el + Math.PI / 2) / Math.PI) * Skull.EL));
    return j * Skull.AZ + i;
  }

  /**
   * How far out a set of skins (and anything worn) reaches from the centre in each direction
   * bin: a ray from the centre through each bin is met with every triangle, and the outermost
   * hit kept. Bins no ray hits are filled from their neighbours; then a blur that never goes
   * inward smooths it.
   */
  fit(skins: readonly Skin[], extra?: Worn, above = -Infinity): Float32Array {
    const r = new Float32Array(Skull.AZ * Skull.EL);
    const A = new Vector3(); const B = new Vector3(); const C = new Vector3(); const N = new Vector3(); const d = new Vector3(); const P = new Vector3();
    const e1 = new Vector3(); const e2 = new Vector3(); const e3 = new Vector3(); const t1 = new Vector3();
    const splat = (): void => {
      N.subVectors(B, A).cross(e1.subVectors(C, A));
      if (N.lengthSq() < 1e-14) return;
      const az = [A, B, C].map((v) => Math.atan2(v.x, -v.y));
      for (let k = 1; k < 3; k++) { while (az[k] - az[0] > Math.PI) az[k] -= Math.PI * 2; while (az[k] - az[0] < -Math.PI) az[k] += Math.PI * 2; }
      const el = [A, B, C].map((v) => Math.asin(Math.max(-1, Math.min(1, v.z / v.length()))));
      const polar = el.some((x) => Math.abs(x) > 1.25);
      const i0 = polar ? 0 : Math.floor(((Math.min(...az) + Math.PI) / (Math.PI * 2)) * Skull.AZ) - 1;
      const i1 = polar ? Skull.AZ - 1 : Math.ceil(((Math.max(...az) + Math.PI) / (Math.PI * 2)) * Skull.AZ) + 1;
      const j0 = Math.max(0, Math.floor(((Math.min(...el) + Math.PI / 2) / Math.PI) * Skull.EL) - 1);
      const j1 = Math.min(Skull.EL - 1, Math.ceil(((Math.max(...el) + Math.PI / 2) / Math.PI) * Skull.EL) + 1);
      for (let j = j0; j <= j1; j++) for (let ii = i0; ii <= i1; ii++) {
        const i = ((ii % Skull.AZ) + Skull.AZ) % Skull.AZ;
        this.dir(((i + 0.5) / Skull.AZ) * Math.PI * 2 - Math.PI, ((j + 0.5) / Skull.EL) * Math.PI - Math.PI / 2, d);
        const den = N.dot(d);
        if (Math.abs(den) < 1e-12) continue;
        const t = N.dot(A) / den;
        if (t <= 0) continue;
        P.copy(d).multiplyScalar(t);
        // Inside the triangle: on the same side of all three edges.
        const s1 = t1.subVectors(B, A).cross(e2.subVectors(P, A)).dot(N);
        const s2 = t1.subVectors(C, B).cross(e2.subVectors(P, B)).dot(N);
        const s3 = t1.subVectors(A, C).cross(e3.subVectors(P, C)).dot(N);
        // Relative to the triangle's own size: tiny triangles have tiny products.
        const tol = -1e-4 * N.lengthSq();
        if (s1 < tol || s2 < tol || s3 < tol) continue;
        const k = j * Skull.AZ + i;
        r[k] = Math.max(r[k], t);
      }
    };
    for (const s of skins) for (let t = 0; t < s.tri.length; t += 3) {
      A.fromArray(s.pos, s.tri[t] * 3).sub(this.c);
      B.fromArray(s.pos, s.tri[t + 1] * 3).sub(this.c);
      C.fromArray(s.pos, s.tri[t + 2] * 3).sub(this.c);
      splat();
    }
    if (extra) for (let t = 0; t < extra.tris.length; t += 9) {
      A.fromArray(extra.tris, t).sub(this.c);
      if (A.length() > 0.4 || A.z + this.c.z < above) continue;
      B.fromArray(extra.tris, t + 3).sub(this.c);
      C.fromArray(extra.tris, t + 6).sub(this.c);
      splat();
    }
    // Fill empty bins from their neighbours, then a max-preserving blur so the surface is smooth.
    for (let pass = 0; pass < 40 && r.some((x) => x <= 0); pass++) {
      const was = r.slice();
      for (let j = 0; j < Skull.EL; j++) for (let i = 0; i < Skull.AZ; i++) {
        const k = j * Skull.AZ + i;
        if (was[k] > 0) continue;
        let sum = 0;
        let count = 0;
        for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const jj = j + dj;
          if (jj < 0 || jj >= Skull.EL) continue;
          const x = was[jj * Skull.AZ + ((i + di + Skull.AZ) % Skull.AZ)];
          if (x > 0) { sum += x; count++; }
        }
        if (count) r[k] = sum / count;
      }
    }
    for (let pass = 0; pass < 3; pass++) {
      const was = r.slice();
      for (let j = 0; j < Skull.EL; j++) for (let i = 0; i < Skull.AZ; i++) {
        let sum = 0;
        let wsum = 0;
        for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
          const jj = Math.min(Skull.EL - 1, Math.max(0, j + dj));
          const w = di === 0 && dj === 0 ? 4 : 1;
          sum += was[jj * Skull.AZ + ((i + di + Skull.AZ) % Skull.AZ)] * w;
          wsum += w;
        }
        r[j * Skull.AZ + i] = Math.max(was[j * Skull.AZ + i], sum / wsum);
      }
    }
    return r;
  }

  /** Radius in a direction, interpolated between bins. */
  radius(r: Float32Array, az: number, el: number): number {
    const fi = ((az + Math.PI) / (Math.PI * 2)) * Skull.AZ - 0.5;
    const fj = Math.min(Skull.EL - 1.001, Math.max(0, ((el + Math.PI / 2) / Math.PI) * Skull.EL - 0.5));
    const i0 = Math.floor(fi);
    const j0 = Math.floor(fj);
    const [ti, tj] = [fi - i0, fj - j0];
    const at = (i: number, j: number): number => r[j * Skull.AZ + ((i % Skull.AZ) + Skull.AZ) % Skull.AZ];
    return lerp(lerp(at(i0, j0), at(i0 + 1, j0), ti), lerp(at(i0, j0 + 1), at(i0 + 1, j0 + 1), ti), tj);
  }

  dir(az: number, el: number, out = new Vector3()): Vector3 {
    return out.set(Math.sin(az) * Math.cos(el), -Math.cos(az) * Math.cos(el), Math.sin(el));
  }
}

/** Rules for a fitted cap over the skull: where its edge is, how far it stands off, how it slouches. */
interface DomeSpec {
  /** Elevation of the edge, radians, at the front (az 0), the sides and the back. */
  edge: { front: number; side: number; back: number };
  /** Metres out from the skull or anything worn. */
  ease: number;
  /** Extra height at the crown, metres. */
  crown?: number;
  /** A turned-up cuff this tall, metres, with this much extra thickness. */
  cuff?: { height: number; thick: number };
  drape: number;
  ring: number;
  rows?: number;
}

const edgeAt = (e: DomeSpec['edge'], az: number): number => {
  const c = Math.cos(az);
  return c >= 0 ? lerp(e.side, e.front, c * c) : lerp(e.side, e.back, c * c);
};

/** A tube along a curve, rigid or skinned with one weight. */
function tube(shape: Shape, path: Vector3[], radius: (t: number) => number | [number, number], w: (p: Vector3) => W, opts: { closed?: boolean; sides?: number; up?: Vector3; drape?: number; ring?: number; segments?: number } = {}): void {
  const curve = new CatmullRomCurve3(path, opts.closed ?? false, 'centripetal');
  const segs = opts.segments ?? Math.max(8, Math.round(curve.getLength() / 0.012));
  const sides = opts.sides ?? 10;
  const frames = curve.computeFrenetFrames(segs, opts.closed ?? false);
  const rows: { p: Vector3; n: Vector3; w: W; f: Param }[][] = [];
  let along = 0;
  let last = curve.getPointAt(0);
  for (let s = 0; s <= segs; s++) {
    const t = s / segs;
    const c = curve.getPointAt(t);
    along += c.distanceTo(last);
    last = c;
    const rad = radius(t);
    const [ra, rb] = Array.isArray(rad) ? rad : [rad, rad];
    const N = frames.normals[s];
    const B = frames.binormals[s];
    const row = [];
    for (let k = 0; k <= sides; k++) {
      const a = (k / sides) * Math.PI * 2;
      const n = N.clone().multiplyScalar(Math.cos(a) * rb).addScaledVector(B, Math.sin(a) * ra).normalize();
      const p = c.clone().addScaledVector(N, Math.cos(a) * rb).addScaledVector(B, Math.sin(a) * ra);
      row.push({ p, n, w: w(p), f: { theta: a, along, drape: opts.drape ?? 0, ring: opts.ring ?? 0 } });
    }
    rows.push(row);
  }
  for (let s = 0; s < segs; s++) for (let k = 0; k < sides; k++) {
    const [a, b, c, d] = [rows[s][k], rows[s][k + 1], rows[s + 1][k + 1], rows[s + 1][k]];
    for (const v of [a, b, c, a, c, d]) shape.vertex(v.p, v.n, v.w, v.f);
  }
}

/** A flat-sided solid from an outline (in its own x, z plane) pushed `depth` along y, centred. */
function plate(shape: Shape, outline: Vector2[], depth: number, place: Matrix4, w: W, tone = 1): void {
  const n = outline.length;
  const centre = outline.reduce((s, p) => s.add(p), new Vector2()).divideScalar(n);
  const mk = (p: Vector2, y: number): Vector3 => new Vector3(p.x, y, p.y).applyMatrix4(place);
  const rot = new Matrix4().extractRotation(place);
  const front = new Vector3(0, -1, 0).applyMatrix4(rot);
  const f = { theta: 0, along: 0, drape: 0, ring: 0 };
  for (let i = 0; i < n; i++) {
    const a = outline[i];
    const b = outline[(i + 1) % n];
    for (const [y, nn] of [[-depth / 2, front], [depth / 2, front.clone().negate()]] as const) for (const p of [centre, a, b]) shape.vertex(mk(p, y), nn, w, f, tone);
    const side = new Vector3(b.y - a.y, 0, -(b.x - a.x)).normalize().applyMatrix4(rot);
    for (const [p, y] of [[a, -depth / 2], [b, -depth / 2], [b, depth / 2], [a, -depth / 2], [b, depth / 2], [a, depth / 2]] as const) shape.vertex(mk(p, y), side, w, f, tone * 0.9);
  }
}

// ---------------------------------------------------------------- garments

/** What one garment adds: its shapes (skinned in bind space, or rigid on a bone), what it covers, and what it does to hair. */
export interface Made {
  skinned: Shape[];
  rigid: { bone: string; shape: Shape }[];
  /** Per body skin: 0..1 how much each welded vertex is covered. */
  covers: Map<Skin, Float32Array>;
  /** How far covered body vertices are pulled in, metres. */
  pull: number;
  /** Further pulls in metres, per welded vertex, where a garment needs the body further in (under a collar). */
  extra: Map<Skin, Float32Array>;
  head?: { radii: (az: number, el: number) => number; edge: DomeSpec['edge'] } | 'all';
  hair: 'keep' | 'tuck' | 'hide';
  lift?: number;
  /** Per skin (body or head): welded vertices the garment hides outright. A triangle with all three hidden is not drawn. */
  drop: Map<Skin, Uint8Array>;
}

export const empty = (): Made => ({ skinned: [], rigid: [], covers: new Map(), pull: 0, extra: new Map(), hair: 'keep', drop: new Map() });

/** Where on the body the hips end and the legs begin, for hems and skirts. */
export const hipLine = (b: Body): number => b.at('Bip01_Pelvis').z - 0.035;

function make(g: Garment, b: Body, worn: Worn, skull: () => Skull, seed: number, fit: Fit): Made {
  const fresh = tailored(g, b, skull, seed, fit);
  if (fresh && (g === 'cap' || g === 'turban')) {
    // A head with no back (the robed man's body) gets cut hair under its cap, or it is hollow from behind.
    const hair = openHeadHair(b, skull());
    if (hair) fresh.rigid.unshift({ bone: 'Bip01_Head', shape: hair });
  }
  if (fresh) return fresh;
  const m = empty();
  const hips = hipLine(b);
  switch (g) {
    case 'leggings': {
      const s = shell(b, worn, {
        groups: ['torso', 'legL', 'legR', 'footL', 'footR'],
        cuts: [{ n: UP.clone().negate(), d: hips + 0.12, hem: 0.004 }, { n: UP.clone(), d: -(b.at('Bip01_L_Foot').z + 0.02), hem: 0.004 }],
        offset: () => 0.004,
        folds: (grp, t) => ({ drape: 0.15, ring: grp === 'torso' ? 0.2 : 0.4 + Math.exp(-(((t - 0.52) / 0.1) ** 2)) + smoothstep(0.85, 1, t) * 1.2 }),
      }, 'lycra');
      m.skinned.push(s.shape);
      for (const [skin, c] of s.covered) m.covers.set(skin, c);
      m.pull = 0.004;
      break;
    }
    case 'mittens':
      for (const sd of ['L', 'R']) {
        const e = b.at(`Bip01_${sd}_Forearm`);
        const w = b.at(`Bip01_${sd}_Hand`);
        // Every finger moves as the middle one, so the four sit in one pocket; the thumb has its own.
        const middle = ['1', '2', '3'].map((k) => (b.has(`Bip01_${sd}_Finger2${k === '1' ? '' : Number(k) - 1}`) ? b.bone(`Bip01_${sd}_Finger2${k === '1' ? '' : Number(k) - 1}`) : -1));
        const s = shell(b, worn, {
          groups: [`hand${sd}`, `arm${sd}`],
          cuts: [cutThrough(w.clone().sub(e), e.clone().lerp(w, 0.82), 0.006)],
          offset: () => 0.007,
          folds: () => ({ drape: 0.1, ring: 0.3 }),
          weights: (x) => ({
            i: x.i.map((bone) => {
              const name = b.skeleton.bones[bone]?.name ?? '';
              const f = /_Finger([1-4])(\d?)$/.exec(name);
              if (!f) return bone;
              const level = f[2] === '' ? 0 : Number(f[2]);
              return middle[level] >= 0 ? middle[level] : bone;
            }),
            w: x.w,
          }),
        }, 'knit');
        mitten(b, sd as 'L' | 'R', s.shape);
        m.skinned.push(s.shape);
        for (const [skin, c] of s.covered) { const had = m.covers.get(skin); if (had) for (let i = 0; i < c.length; i++) had[i] = Math.max(had[i], c[i]); else m.covers.set(skin, c); }
      }
      m.pull = 0.004;
      break;
    case 'skates': {
      const s = shell(b, worn, {
        groups: ['footL', 'footR', 'legL', 'legR'],
        cuts: [{ n: UP.clone().negate(), d: b.at('Bip01_L_Foot').z + 0.12, hem: 0.006 }],
        offset: (_g, _t, p) => 0.006 + 0.004 * smoothstep(0.08, 0.2, p.z),
        folds: () => ({ drape: 0, ring: 0.6 }),
      }, 'leather');
      m.skinned.push(s.shape);
      for (const [skin, c] of s.covered) m.covers.set(skin, c);
      m.pull = 0.004;
      const lift = 0.05;
      for (const sd of ['L', 'R']) m.rigid.push({ bone: `Bip01_${sd}_Foot`, shape: blade(b, sd as 'L' | 'R', lift) });
      m.lift = lift;
      break;
    }
    case 'mask':
      mask(skull(), m);
      break;
  }
  return m;
}

/**
 * A glove made a mitten: past the middle of the palm the four fingers are drawn into one
 * pocket. Each point is moved onto a rounded paddle round the fingers: as wide as the hand at
 * the knuckles, as thick as the fingers, closed in a round end past the fingertips. The sides
 * of the fingers fold into the paddle's inside and the gaps between them are covered. The thumb
 * keeps its own stall. Bind space, in place on the shape.
 */
function mitten(b: Body, sd: 'L' | 'R', shape: Shape): void {
  const name = (f: string): string => `Bip01_${sd}_${f}`;
  if (!b.has(name('Finger2')) || !b.has(name('Finger1')) || !b.has(name('Finger4'))) return;
  const H = b.at(name('Hand'));
  const M = b.at(name('Finger2'));
  const axis = M.clone().sub(H).normalize();
  const across = b.at(name('Finger1')).sub(b.at(name('Finger4')));
  across.addScaledVector(axis, -across.dot(axis)).normalize();
  const up = axis.clone().cross(across).normalize();
  const knuckle = M.clone().sub(H).dot(axis);
  // The hand's own fingers and palm, without the thumb, in this frame.
  const thumb = new Set<number>();
  for (const bone of b.skeleton.bones) if (bone.name.startsWith(name('Finger0'))) thumb.add(b.bone(bone.name));
  const pts: [number, number, number][] = [];
  const q = new Vector3();
  for (const skin of b.body) for (let v = 0; v < skin.n; v++) {
    if (b.group(skin.dom[v]) !== `hand${sd}` || thumb.has(skin.dom[v])) continue;
    q.fromArray(skin.pos, v * 3).sub(H);
    pts.push([q.dot(axis), q.dot(across), q.dot(up)]);
  }
  if (pts.length < 20) return;
  const tip = Math.max(...pts.map((p) => p[0]));
  const near = pts.filter((p) => p[0] > knuckle - 0.02 && p[0] < knuckle + 0.02);
  const halfW = (Math.max(...near.map((p) => p[1])) - Math.min(...near.map((p) => p[1]))) / 2 + 0.006;
  const midU = (Math.max(...near.map((p) => p[1])) + Math.min(...near.map((p) => p[1]))) / 2;
  const fingers = pts.filter((p) => p[0] > knuckle + 0.01);
  const vs = fingers.map((p) => p[2]).sort((x, y) => x - y);
  const midV = vs.length ? (vs[Math.floor(vs.length * 0.1)] + vs[Math.floor(vs.length * 0.9)]) / 2 : 0;
  const halfT = vs.length ? (vs[Math.floor(vs.length * 0.97)] - vs[Math.floor(vs.length * 0.03)]) / 2 + 0.008 : 0.016;
  const end = tip + 0.01;
  const round = Math.min(halfW, 0.035);
  // The middle finger's joints along the hand, and weights that blend across each.
  const chain = [name('Hand'), name('Finger2'), name('Finger21'), name('Finger22')].filter((x) => b.has(x));
  const joints = chain.map((x) => b.at(x).sub(H).dot(axis));
  const along = (t: number): W => {
    let parts: [W, number][] = [[one(b.bone(chain[0])), 1]];
    for (let j = 1; j < chain.length; j++) {
      const f = smoothstep(joints[j] - 0.012, joints[j] + 0.012, t);
      parts = [...parts.map(([w, x]) => [w, x * (1 - f)] as [W, number]), [one(b.bone(chain[j])), f]];
    }
    return mixW(parts);
  };
  const n = new Vector3();
  for (let i = 0; i < shape.count; i++) {
    q.fromArray(shape.pos, i * 3).sub(H);
    const t = q.dot(axis);
    // The knit's ribs run along the hand, round its own axis, the same on thumb, palm and pocket.
    shape.fold[i * 4] = Math.atan2(q.dot(up) - midV, (q.dot(across) - midU) * 0.6);
    shape.fold[i * 4 + 1] = t;
    shape.fold[i * 4 + 3] = 0.15;
    // Thumb points stay as they are.
    let onThumb = 0;
    for (let k = 0; k < 4; k++) if (thumb.has(shape.si[i * 4 + k])) onThumb += shape.sw[i * 4 + k];
    if (onThumb > 0.3) continue;
    const k = smoothstep(knuckle * 0.45, knuckle * 0.95, t) * (1 - smoothstep(0.35, 0.5, onThumb));
    if (k <= 0) continue;
    const u = q.dot(across) - midU;
    const v = q.dot(up) - midV;
    const t2 = Math.min(t, end);
    // Round at the end: narrower and thinner within `round` of it.
    const e = Math.sqrt(Math.max(0, 1 - Math.max(0, (t2 - (end - round)) / round) ** 2));
    const w = halfW * lerp(1, e, 0.85);
    const th = halfT * lerp(1, Math.max(e, 0.35), 0.7);
    // A soft paddle: a superellipse in (u, v), flatter than an ellipse.
    const uu = Math.max(-1, Math.min(1, u / w));
    const side = Math.sign(v || 1) * Math.min(1, Math.abs(v) / 0.003);
    const vv = side * Math.pow(Math.max(0, 1 - Math.abs(uu) ** 4), 0.25);
    const to = H.clone().addScaledVector(axis, t2).addScaledVector(across, midU + uu * w).addScaledVector(up, midV + vv * th);
    q.fromArray(shape.pos, i * 3).lerp(to, k);
    shape.pos[i * 3] = q.x; shape.pos[i * 3 + 1] = q.y; shape.pos[i * 3 + 2] = q.z;
    // The pocket bends along the middle finger by how far along it a point is, not by which finger it came from,
    // or the shorter fingers' tips curl from the middle of the pocket and its end frays.
    if (k > 0.5) {
      const own: W = { i: shape.si.slice(i * 4, i * 4 + 4), w: shape.sw.slice(i * 4, i * 4 + 4) };
      const w = mixW([[own, 1 - smoothstep(0.5, 0.9, k)], [along(t2), smoothstep(0.5, 0.9, k)]]);
      for (let c = 0; c < 4; c++) { shape.si[i * 4 + c] = w.i[c]; shape.sw[i * 4 + c] = w.w[c]; }
    }
    // Its normal: out of the paddle, blended with the glove's own.
    n.copy(across).multiplyScalar(uu ** 3 / w).addScaledVector(up, vv / th).normalize();
    q.fromArray(shape.nor, i * 3).lerp(n, k).normalize();
    shape.nor[i * 3] = q.x; shape.nor[i * 3 + 1] = q.y; shape.nor[i * 3 + 2] = q.z;
  }
}

/** A skate blade under one boot: holder, runner and toe pick, rigid on the foot. */
function blade(b: Body, sd: 'L' | 'R', lift: number): Shape {
  const shape = new Shape('steel', true);
  const foot = b.at(`Bip01_${sd}_Foot`);
  const toe = b.has(`Bip01_${sd}_Toe0`) ? b.at(`Bip01_${sd}_Toe0`) : foot.clone().add(new Vector3(0, -0.13, -0.09));
  const heel = new Vector3(foot.x, foot.y + 0.05, 0);
  const tip = new Vector3(toe.x, toe.y - 0.07, 0);
  const along = tip.clone().sub(heel).setZ(0).normalize();
  const yaw = Math.atan2(along.x, -along.y);
  const w = one(b.bone(`Bip01_${sd}_Foot`));
  const len = heel.distanceTo(tip) + 0.03;
  const mid = heel.clone().lerp(tip, 0.5);
  const place = new Matrix4().makeRotationZ(yaw).setPosition(mid.x, mid.y, -lift);
  // The runner: long, a gentle rocker, a little hook at the front.
  const runner: Vector2[] = [];
  for (let i = 0; i <= 16; i++) { const t = i / 16; const x = (t - 0.5) * len; runner.push(new Vector2(x, 0.0035 * Math.cos((t - 0.5) * Math.PI) * 0 + 0.004 * ((t - 0.5) * 2) ** 2 - 0.002)); }
  runner.push(new Vector2(len / 2, 0.03), new Vector2(-len / 2, 0.03));
  // Outline in (along, up) mapped to x (along) and z (up); flip so +x is toward the toe.
  const turn = new Matrix4().makeRotationZ(-Math.PI / 2).premultiply(place);
  plate(shape, runner.map((p) => new Vector2(p.x, p.y)), 0.004, turn, w);
  // Two posts up to the sole.
  for (const t of [-0.32, 0.3]) {
    const post: Vector2[] = [new Vector2(t * len - 0.02, 0.026), new Vector2(t * len + 0.02, 0.026), new Vector2(t * len + 0.025, lift + 0.004), new Vector2(t * len - 0.025, lift + 0.004)];
    plate(shape, post, 0.016, turn, w, 0.8);
  }
  return shape;
}

/** Mask and snorkel: the rubber skirt round eyes and nose, the glass, the strap round the back of the head, and the tube. */
function mask(k: Skull, m: Made): void {
  const b = k.b;
  const w = one(b.bone('Bip01_Head'));
  const rubber = new Shape('rubber');
  const glass = new Shape('glass');
  const snorkel = new Shape('plastic', true);
  const centre = k.eyes.clone().add(new Vector3(0, 0, -0.018));
  // The skirt: a ring on the face round eyes and nose, stepping out to the frame.
  const ring = (half: number, tall: number, out: number): Vector3[] => {
    const pts: Vector3[] = [];
    for (let i = 0; i < 28; i++) {
      const a = (i / 28) * Math.PI * 2;
      const x = Math.cos(a) * half * (1 + 0.12 * Math.abs(Math.sin(a)));
      const z = Math.sin(a) * tall * (Math.sin(a) < 0 ? 1.2 : 1);
      const az = Math.atan2(x, 0.09);
      const el = Math.atan2(centre.z + z - k.c.z, 0.09);
      const face = k.radius(k.scalp, az, el);
      const p = k.c.clone().add(k.dir(az, el).multiplyScalar(face + out));
      pts.push(p);
    }
    return pts;
  };
  const inner = ring(0.058, 0.028, 0.004);
  const outer = ring(0.066, 0.034, 0.026);
  for (let i = 0; i < inner.length; i++) {
    const j = (i + 1) % inner.length;
    const n = outer[i].clone().sub(k.c).normalize();
    for (const p of [inner[i], outer[i], outer[j], inner[i], outer[j], inner[j]]) rubber.vertex(p, n, w, { theta: 0, along: 0, drape: 0, ring: 0 });
  }
  // The lens closes the outer ring, flat.
  const mid = outer.reduce((s, p) => s.add(p), new Vector3()).divideScalar(outer.length).add(new Vector3(0, -0.006, 0));
  for (let i = 0; i < outer.length; i++) for (const p of [mid, outer[i], outer[(i + 1) % outer.length]]) glass.vertex(p, FRONT, w, { theta: 0, along: 0, drape: 0, ring: 0 });
  // The strap round the back of the head at the eyes' height.
  const strap: Vector3[] = [];
  for (let i = 0; i <= 16; i++) {
    const az = lerp(1.05, Math.PI * 2 - 1.05, i / 16) - Math.PI * 2 * 0;
    const a = az > Math.PI ? az - Math.PI * 2 : az;
    const el = Math.atan2(centre.z - k.c.z, 0.09) + 0.05 * Math.sin((i / 16) * Math.PI);
    strap.push(k.c.clone().add(k.dir(a, el).multiplyScalar(k.radius(k.scalp, a, el) + 0.006)));
  }
  tube(rubber, strap, () => [0.012, 0.002], () => w, { sides: 6 });
  // The snorkel on the left: mouthpiece, along the cheek, up past the ear.
  const mouth = k.c.clone().add(k.dir(0.12, -0.75).multiplyScalar(k.radius(k.scalp, 0.12, -0.75) + 0.012));
  const cheek = k.c.clone().add(k.dir(1.0, -0.35).multiplyScalar(k.radius(k.scalp, 1.0, -0.35) + 0.03));
  const ear = k.c.clone().add(k.dir(1.45, 0.1).multiplyScalar(k.radius(k.scalp, 1.45, 0.1) + 0.03));
  const top = k.c.clone().add(k.dir(1.5, 0.95).multiplyScalar(k.radius(k.scalp, 1.5, 0.95) + 0.08));
  tube(snorkel, [mouth, cheek, ear, top], (t) => 0.009 + 0.002 * t, () => w, { sides: 10 });
  m.rigid.push({ bone: 'Bip01_Head', shape: rubber }, { bone: 'Bip01_Head', shape: glass }, { bone: 'Bip01_Head', shape: snorkel });
}

// ---------------------------------------------------------------- the wardrobe

/** Garments from the inside out, so each is fitted over what is already on. */
const LAYER: Readonly<Record<Garment, number>> = {
  leggings: 0, mittens: 0.5, 'swim-tunic': 1, galabeya: 1, coat: 2, puffer: 2, apron: 2.5, skates: 3, scarf: 4,
  cap: 5, beanie: 5, 'bobble-beanie': 5, helmet: 5, turban: 6, headscarf: 5, 'swim-cap': 5, mask: 7,
};

/** One body and one set of garments, built once and shared by everyone with that body in that outfit. */
interface Suit {
  /** Everything worn, welded into one skinned geometry without its colours; and a mask's glass, if any. */
  cloth: BufferGeometry | null;
  glass: BufferGeometry | null;
  /** Per cloth vertex: which colour it takes (an index into `slots`) and its made-in shade. */
  slot: Uint8Array;
  tone: Float32Array;
  slots: { garment: Garment; trim: boolean }[];
  /** Vertex ranges of each garment in `cloth`, for checks. */
  ranges: Map<Garment, [number, number][]>;
  /** `cloth` in each set of colours asked for: the same buffers, with a colour attribute of its own. */
  tinted: Map<string, BufferGeometry>;
  /** Per part mesh (by its shared geometry): the body's own geometry with what is under the clothes pulled in or left out. */
  bodies: Map<BufferGeometry, BufferGeometry>;
  /** Per hair mesh: tucked under a hat, or null to hide it. */
  hair: Map<BufferGeometry, BufferGeometry | null>;
  /** Per part mesh (by its shared geometry): how covered each original vertex is. */
  cover: Map<BufferGeometry, Float32Array>;
  lift: number;
  triangles: number;
}

/**
 * Dresses people. One per place: it keeps what it has built (fitted geometry per body and
 * outfit, one cloth material for everybody) and registers all of it in the place's `own`,
 * so nothing outlives the place.
 *
 * A dressed body costs one draw call more than a bare one (two with its shadow), whatever it
 * wears: every garment is welded into one skinned mesh, coloured per vertex. Only the glass of
 * a diving mask is a mesh of its own.
 */
export class Wardrobe {
  /** By the body's own geometry, not its name: two models of one name are two bodies to fit. */
  private readonly bodies = new Map<BufferGeometry, { body: Body; suits: Map<string, Suit> }>();
  private readonly painted = new Map<string, Material>();
  /** Pictures read and masks drawn while a crowd is dressed in one go (clothing-paint.ts): let go of as soon as that is over. */
  private readonly paintWork: PaintWork = new Map();
  private paintWorkHeld = false;
  private working(): PaintWork {
    if (!this.paintWorkHeld && typeof setTimeout === 'function') {
      this.paintWorkHeld = true;
      setTimeout(() => { this.paintWork.clear(); this.paintWorkHeld = false; }, 0);
    }
    return this.paintWork;
  }
  /** Each dressed mesh's own geometry, however many outfits are on it. */
  private readonly originals = new WeakMap<Mesh, BufferGeometry>();
  private fabric: MeshStandardMaterial | null = null;
  private pane: MeshStandardMaterial | null = null;

  // The kit is no longer asked for fabric maps: weave, knit and folds are drawn by the cloth shader.
  constructor(_kit: FabricSource | null, private readonly own: Disposables) {}

  /** Put an outfit on a person. Garments come in layer order whatever order they are listed in. */
  async dress(person: Person, outfit: Outfit): Promise<Dressed> {
    return Promise.resolve(this.dressNow(person, outfit));
  }

  /** As `dress`, at once: nothing is loaded. */
  dressNow(person: Person, outfit: Outfit): Dressed {
    const parts = partsOf(person).map((p) => ({ ...p, geometry: this.originals.get(p.mesh) ?? p.mesh.geometry }));
    const name = person.model.name;
    const first = parts.find((p) => p.part === 'body')?.geometry ?? parts[0].geometry;
    let known = this.bodies.get(first);
    if (!known) this.bodies.set(first, known = { body: new Body(parts), suits: new Map() });
    const { body, suits } = known;
    const wear = [...new Set(outfit.wear)].sort((a, b) => LAYER[a] - LAYER[b] || a.localeCompare(b));
    const key = `${wear.join(',')}|${outfit.cut ?? ''}`;
    let suit = suits.get(key);
    if (!suit) suits.set(key, suit = this.tailor(body, wear, outfit.cut));
    const main = parts.find((p) => p.part === 'body' && p.mesh.skeleton.bones.length === body.skeleton.bones.length) ?? parts[0];
    const pieces: Object3D[] = [];
    const put = (geometry: BufferGeometry, material: Material, label: string): void => {
      const s = new SkinnedMeshClass(geometry, material);
      s.bind(main.mesh.skeleton, main.mesh.bindMatrix);
      s.name = label;
      s.castShadow = label === 'clothes';
      s.receiveShadow = true;
      s.userData.ranges = suit.ranges;
      main.mesh.parent!.add(s);
      // Culled as the body is: with bounds that follow its pelvis in the new places, never in Harbor.
      boundsLike(s, main.mesh, main.mesh.skeleton.bones.find((x) => x.name === 'Bip01_Pelvis') ?? main.mesh.skeleton.bones.find((x) => x.name === 'Bip01'));
      pieces.push(s);
    };
    if (suit.cloth) put(this.tint(suit, outfit), this.cloth(), 'clothes');
    if (suit.glass) put(suit.glass, this.glass(), 'glass');
    const swapped: [Mesh, BufferGeometry][] = [];
    const hidden: Mesh[] = [];
    const covered = new Map<SkinnedMesh, Float32Array>();
    for (const p of parts) {
      const shared = p.geometry;
      const c = suit.cover.get(shared);
      if (c) covered.set(p.mesh, c);
      const geo = p.part === 'hair' ? suit.hair.get(shared) : suit.bodies.get(shared);
      if (geo === undefined) continue;
      if (geo === null) { if (p.mesh.visible) { p.mesh.visible = false; hidden.push(p.mesh); } continue; }
      swapped.push([p.mesh, p.mesh.geometry]);
      this.originals.set(p.mesh, shared);
      p.mesh.geometry = geo;
      // A part the clothes cover whole has no triangle left, and an empty draw costs as much as a full one.
      if (geo.index?.count === 0 && p.mesh.visible) { p.mesh.visible = false; hidden.push(p.mesh); }
    }
    const unpaint = outfit.paint?.length ? paintBody(parts, body, name, outfit.paint, this.own, this.painted, this.working()) : null;
    let removed = false;
    return {
      pieces, lift: suit.lift, covered,
      remove: () => {
        if (removed) return;
        removed = true;
        for (const o of pieces) o.removeFromParent();
        for (const [mesh, geo] of swapped.reverse()) { mesh.geometry = geo; if (geo === this.originals.get(mesh)) this.originals.delete(mesh); }
        for (const h of hidden) h.visible = true;
        unpaint?.();
      },
    };
  }

  /** The suit's geometry in an outfit's colours. */
  private tint(suit: Suit, outfit: Outfit): BufferGeometry {
    const colours = suit.slots.map((s) => new Color((s.trim ? outfit.trim?.[s.garment] : outfit.colour?.[s.garment]) ?? COLOUR[s.garment][s.trim ? 1 : 0]));
    const key = colours.map((c) => c.getHexString()).join(',');
    let g = suit.tinted.get(key);
    if (g) return g;
    const base = suit.cloth!;
    g = new BufferGeometry();
    for (const [name, a] of Object.entries(base.attributes)) g.setAttribute(name, a);
    g.setIndex(base.index);
    const n = suit.slot.length;
    const rgb = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const c = colours[suit.slot[i]];
      rgb[i * 3] = c.r * suit.tone[i];
      rgb[i * 3 + 1] = c.g * suit.tone[i];
      rgb[i * 3 + 2] = c.b * suit.tone[i];
    }
    g.setAttribute('color', new BufferAttribute(rgb, 3));
    g.boundingSphere = base.boundingSphere;
    g.boundingBox = base.boundingBox;
    suit.tinted.set(key, this.own.add(g));
    return g;
  }

  private tailor(body: Body, wear: Garment[], cut?: Outfit['cut']): Suit {
    const worn = new Worn(0.03);
    let skull: Skull | null = null;
    const getSkull = (): Skull => (skull ??= new Skull(body));
    const suit: Suit = { cloth: null, glass: null, slot: new Uint8Array(0), tone: new Float32Array(0), slots: [], ranges: new Map(), tinted: new Map(), bodies: new Map(), hair: new Map(), cover: new Map(), lift: 0, triangles: 0 };
    const cover = new Map<Skin, { amount: Float32Array; pull: number; extra?: boolean }[]>();
    const drops = new Map<Skin, Uint8Array>();
    const heads: Made['head'][] = [];
    const state: { hair: Made['hair'] } = { hair: 'keep' };
    const fit: Fit = { cut, isCloth: (s, v) => body.cloth(s)?.[v] === 1 };
    const cloth = new Weld();
    const glass = new Weld();
    wear.forEach((g, gi) => {
      const made = make(g, body, worn, getSkull, 17 + gi * 31 + g.length, fit);
      const from = cloth.count;
      const keep = (shape: Shape, bone?: string): void => {
        (shape.fabric === 'glass' ? glass : cloth).add(shape, suit.slots, g, bone === undefined ? null : body.bone(bone));
        // Later garments fit over this one. Shapes are in bind space, rigid ones too.
        for (let i = 0; i < shape.pos.length; i += 3) worn.add(shape.pos[i], shape.pos[i + 1], shape.pos[i + 2]);
        for (const x of shape.pos) worn.tris.push(x);
      };
      for (const s of made.skinned) keep(s);
      // The garment's cloth, for checks of how it sits; its rigid pieces (a blade, a bobble) follow.
      if (cloth.count > from) suit.ranges.set(g, [[from, cloth.count]]);
      for (const r of made.rigid) keep(r.shape, r.bone);
      for (const [skin, c] of made.covers) { const list = cover.get(skin) ?? []; list.push({ amount: c, pull: made.pull }); cover.set(skin, list); }
      for (const [skin, e] of made.extra) { const list = cover.get(skin) ?? []; list.push({ amount: e, pull: 1, extra: true }); cover.set(skin, list); }
      // A close shell (mittens, boots, leggings) hides what it covers outright: nothing to pull in, nothing to draw.
      if (made.pull > 0 && !made.drop.size) for (const [skin, c] of made.covers) made.drop.set(skin, Uint8Array.from(c, (x) => (x > 0.95 ? 1 : 0)));
      for (const [skin, d] of made.drop) { const had = drops.get(skin); if (had) d.forEach((x, i) => { if (x) had[i] = 1; }); else drops.set(skin, d.slice()); }
      if (made.head) heads.push(made.head);
      if (made.hair === 'hide' || (made.hair === 'tuck' && state.hair === 'keep')) state.hair = made.hair;
      suit.lift = Math.max(suit.lift, made.lift ?? 0);
    });
    if (cloth.count) {
      const made = cloth.geometry();
      suit.cloth = this.own.add(made.geometry);
      suit.slot = made.slot;
      suit.tone = made.tone;
      suit.triangles = made.geometry.index!.count / 3;
    }
    if (glass.count) suit.glass = this.own.add(glass.geometry().geometry);
    // The body under the clothes, pulled in along its normals.
    for (const [skin, list] of cover) {
      suit.bodies.set(skin.geo, this.own.add(pulled(skin, (v) => Math.max(...list.map((c) => c.amount[v] * c.pull)))));
      suit.cover.set(skin.geo, Float32Array.from(skin.weld, (v) => Math.max(0, ...list.filter((c) => !c.extra).map((c) => c.amount[v]))));
    }
    if (heads.length) {
      const k = getSkull();
      const d = new Vector3();
      const p = new Vector3();
      // The scalp under a hat or cloth goes in a few millimetres, so nothing of it shows through.
      for (const skin of body.head) {
        suit.bodies.set(skin.geo, this.own.add(pulled(skin, (v) => {
          p.fromArray(skin.pos, v * 3);
          d.subVectors(p, k.c).normalize();
          const az = Math.atan2(d.x, -d.y);
          const el = Math.asin(d.z);
          let most = 0;
          for (const h of heads) {
            if (h === 'all') { most = Math.max(most, 0.004 * (1 - faceness(az, el))); continue; }
            if (!h) continue;
            most = Math.max(most, 0.004 * smoothstep(edgeAt(h.edge, az) + 0.02, edgeAt(h.edge, az) + 0.12, el));
          }
          return most;
        })));
      }
      for (const skin of body.hair) {
        if (state.hair === 'hide') { suit.hair.set(skin.geo, null); continue; }
        if (state.hair !== 'tuck') continue;
        suit.hair.set(skin.geo, this.own.add(tucked(skin, k, heads.filter((h): h is NonNullable<Exclude<Made['head'], 'all'>> => !!h && h !== 'all'))));
      }
    }
    // What a garment hides outright is left out of the body's triangles.
    for (const [skin, drop] of drops) {
      const shared = skin.geo;
      const hair = body.hair.includes(skin);
      if (hair && suit.hair.get(shared) === null) continue;
      const mine = (hair ? suit.hair.get(shared) : suit.bodies.get(shared)) ?? this.own.add(shared.clone());
      const index = mine.index ? Array.from(mine.index.array as ArrayLike<number>) : Array.from({ length: mine.attributes.position.count }, (_, i) => i);
      const keep: number[] = [];
      for (let t = 0; t < index.length; t += 3) {
        if (drop[skin.weld[index[t]]] && drop[skin.weld[index[t + 1]]] && drop[skin.weld[index[t + 2]]]) continue;
        keep.push(index[t], index[t + 1], index[t + 2]);
      }
      mine.setIndex(keep);
      if (hair) suit.hair.set(shared, mine); else suit.bodies.set(shared, mine);
    }
    return suit;
  }

  /** How many triangles a body's clothes add and how many of its own they hide: for the lab's cost table. */
  cost(person: Person, outfit: Outfit): { added: number; hidden: number } {
    const wear = [...new Set(outfit.wear)].sort((a, b) => LAYER[a] - LAYER[b] || a.localeCompare(b));
    const parts = partsOf(person).map((p) => ({ ...p, geometry: this.originals.get(p.mesh) ?? p.mesh.geometry }));
    const suit = this.bodies.get(parts.find((p) => p.part === 'body')?.geometry ?? parts[0]?.geometry)?.suits.get(`${wear.join(',')}|${outfit.cut ?? ''}`);
    if (!suit) return { added: 0, hidden: 0 };
    let hidden = 0;
    for (const [shared, mine] of [...suit.bodies, ...suit.hair]) if (mine) hidden += ((shared.index?.count ?? shared.attributes.position.count) - (mine.index?.count ?? mine.attributes.position.count)) / 3;
    return { added: suit.triangles, hidden };
  }

  private cloth(): MeshStandardMaterial {
    if (this.fabric) return this.fabric;
    const base = new MeshStandardMaterial({ name: 'cloth', color: 0xffffff, roughness: 1, metalness: 0, vertexColors: true, envMapIntensity: 0.35, side: DoubleSide });
    this.fabric = this.own.add(clothShader(base));
    base.dispose();
    return this.fabric;
  }

  private glass(): MeshStandardMaterial {
    return (this.pane ??= this.own.add(new MeshStandardMaterial({ name: 'cloth glass', color: 0x9fb6c4, roughness: 0.04, metalness: 0, transparent: true, opacity: 0.35, depthWrite: false, side: DoubleSide, envMapIntensity: 1.2 })));
  }
}

/** Shapes welded into one indexed, skinned geometry. Each vertex carries its fabric's look, so one material draws them all. */
class Weld {
  private readonly key = new Map<string, number>();
  private readonly pos: number[] = [];
  private readonly nor: number[] = [];
  private readonly si: number[] = [];
  private readonly sw: number[] = [];
  private readonly fold: number[] = [];
  private readonly stuff: number[] = [];
  private readonly slot: number[] = [];
  private readonly tone: number[] = [];
  private readonly index: number[] = [];

  get count(): number { return this.slot.length; }

  add(shape: Shape, slots: { garment: Garment; trim: boolean }[], garment: Garment, bone: number | null): void {
    let slot = slots.findIndex((s) => s.garment === garment && s.trim === shape.trim);
    if (slot < 0) slot = slots.push({ garment, trim: shape.trim }) - 1;
    const f = FABRIC[shape.fabric];
    const q = (x: number, k: number): number => Math.round(x * k);
    for (let i = 0; i < shape.count; i++) {
      const [p, n, fd] = [shape.pos, shape.nor, shape.fold];
      const k = `${slot}|${shape.fabric}|${q(p[i * 3], 5e4)},${q(p[i * 3 + 1], 5e4)},${q(p[i * 3 + 2], 5e4)}|${q(n[i * 3], 30)},${q(n[i * 3 + 1], 30)},${q(n[i * 3 + 2], 30)}|${q(fd[i * 4], 200)},${q(fd[i * 4 + 1], 500)}|${q(shape.tone[i], 20)}`;
      let v = this.key.get(k);
      if (v === undefined) {
        v = this.slot.length;
        this.key.set(k, v);
        this.pos.push(p[i * 3], p[i * 3 + 1], p[i * 3 + 2]);
        this.nor.push(n[i * 3], n[i * 3 + 1], n[i * 3 + 2]);
        if (bone === null) for (let c = 0; c < 4; c++) { this.si.push(shape.si[i * 4 + c]); this.sw.push(shape.sw[i * 4 + c]); }
        else { this.si.push(bone, 0, 0, 0); this.sw.push(1, 0, 0, 0); }
        this.fold.push(fd[i * 4], fd[i * 4 + 1], fd[i * 4 + 2] * f.drape, fd[i * 4 + 3] * f.ring);
        this.stuff.push(f.roughness, f.metal ?? 0, f.kind, f.sheen);
        this.slot.push(slot);
        this.tone.push(shape.tone[i]);
      }
      this.index.push(v);
    }
  }

  geometry(): { geometry: BufferGeometry; slot: Uint8Array; tone: Float32Array } {
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new Float32BufferAttribute(this.nor, 3));
    g.setAttribute('skinIndex', new Uint16BufferAttribute(this.si, 4));
    g.setAttribute('skinWeight', new Float32BufferAttribute(this.sw, 4));
    g.setAttribute('fold', new Float32BufferAttribute(this.fold, 4));
    g.setAttribute('stuff', new Float32BufferAttribute(this.stuff, 4));
    g.setAttribute('color', new Float32BufferAttribute(this.tone.flatMap((t) => [t, t, t]), 3));
    g.setIndex(this.index);
    g.computeBoundingSphere();
    g.computeBoundingBox();
    return { geometry: g, slot: Uint8Array.from(this.slot), tone: Float32Array.from(this.tone) };
  }
}

/** How far into the face opening a direction is (1 inside the face, 0 well outside). */
const faceness = (az: number, el: number): number => 1 - smoothstep(0.7, 1.1, (az / 0.82) ** 2 + ((el + 0.15) / 0.5) ** 2);

/** Finds the body's skinned parts by material name: `body`, `head` and hair (`opacity`). */
function partsOf(person: Person): { mesh: SkinnedMesh; part: 'body' | 'head' | 'hair' }[] {
  const out: { mesh: SkinnedMesh; part: 'body' | 'head' | 'hair' }[] = [];
  person.object.traverse((o) => {
    const mesh = o as SkinnedMesh;
    if (!mesh.isSkinnedMesh || !mesh.geometry.attributes.skinIndex) return;
    const name = (mesh.material as Material).name ?? '';
    const part = /(^|_)opacity$/.test(name) ? 'hair' : /(^|_)head$/.test(name) ? 'head' : /(^|_)body$/.test(name) ? 'body' : null;
    if (part) out.push({ mesh, part });
  });
  return out;
}

/** A copy of a part's geometry with each vertex moved in along its normal by `by(welded vertex)` metres. */
function pulled(skin: Skin, by: (v: number) => number): BufferGeometry {
  const g = skin.geo.clone();
  const p = g.attributes.position as BufferAttribute;
  // Welded normals are in the main body's bind space; for these bodies every part's bind matrix is the same, so the direction holds in the part's own space too.
  const amounts = new Float32Array(skin.n);
  for (let v = 0; v < skin.n; v++) amounts[v] = by(v);
  for (let i = 0; i < p.count; i++) {
    const v = skin.weld[i];
    const a = amounts[v];
    if (a <= 0) continue;
    p.setXYZ(i, p.getX(i) - skin.nor[v * 3] * a, p.getY(i) - skin.nor[v * 3 + 1] * a, p.getZ(i) - skin.nor[v * 3 + 2] * a);
  }
  p.needsUpdate = true;
  return g;
}

/** Hair under a hat: every hair vertex above the hat's edge is drawn in under the scalp. */
function tucked(skin: Skin, k: Skull, hats: { radii: (az: number, el: number) => number; edge: DomeSpec['edge'] }[]): BufferGeometry {
  const g = skin.geo.clone();
  const p = g.attributes.position as BufferAttribute;
  const v3 = new Vector3();
  const d = new Vector3();
  for (let i = 0; i < p.count; i++) {
    v3.fromBufferAttribute(p, i);
    d.subVectors(v3, k.c);
    const len = d.length();
    d.divideScalar(len);
    const az = Math.atan2(d.x, -d.y);
    const el = Math.asin(Math.max(-1, Math.min(1, d.z)));
    let inside = 0;
    // Under the scalp, and under the hat: a hat fitted to the skull under a bob is inside the hair's outline.
    let limit = k.radius(k.scalp, az, el) - 0.003;
    for (const h of hats) {
      const f = smoothstep(edgeAt(h.edge, az) - 0.04, edgeAt(h.edge, az) + 0.04, el);
      if (f > 0) limit = Math.min(limit, h.radii(az, el) - 0.007);
      inside = Math.max(inside, f);
    }
    if (inside <= 0) continue;
    // Above the edge: down to the scalp. At the edge: blended, so the hair comes out from under the hat.
    const to = Math.min(len, lerp(len, limit, inside));
    v3.copy(k.c).addScaledVector(d, to);
    p.setXYZ(i, v3.x, v3.y, v3.z);
  }
  p.needsUpdate = true;
  return g;
}

/**
 * The cloth shader, one for every garment. Per vertex: `fold` (angle round, metres along, how
 * deep the hanging folds and the bunched rings are) and `stuff` (roughness, metalness, what
 * kind of surface: 0 smooth, 1 woven, 2 knitted; and how much nap it has).
 *
 * - Folds are a bump from a function, so they hold up close and cost no geometry; their
 *   valleys are a little darker.
 * - Knit has ribs; woven cloth a fine mottle. Both fade out with distance instead of shimmering.
 * - Cloth is matte: roughness comes from the fabric and nothing mirrors. Nap catches light at
 *   grazing angles (wool and knit look soft at their edges, as real ones do).
 * - People who come between the camera and the player thin out, as bodies do.
 */
function clothShader(m: MeshStandardMaterial): MeshStandardMaterial {
  return patch(m, 'cloth', 'one-6', (s) => {
    Object.assign(s.uniforms, SEE_THROUGH);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 fold;\nattribute vec4 stuff;\nvarying vec4 vFold;\nvarying vec4 vStuff;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFold = fold;\nvStuff = stuff;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec4 vFold;
        varying vec4 vStuff;
        float foldHeight;
        ${SEE_THROUGH_GLSL}
        ${SEE_PEOPLE_GLSL}
        float clothHash( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }
        float clothNoise( vec2 p ) {
          vec2 i = floor( p );
          vec2 f = fract( p );
          f = f * f * ( 3.0 - 2.0 * f );
          return mix( mix( clothHash( i ), clothHash( i + vec2( 1.0, 0.0 ) ), f.x ), mix( clothHash( i + vec2( 0.0, 1.0 ) ), clothHash( i + vec2( 1.0, 1.0 ) ), f.x ), f.y );
        }
        // Height of the cloth surface at a point, metres: hanging folds, bunched rings, and the knit's ribs.
        // The angle round a garment wraps where its seam is: its rate of change is read from whichever
        // of two windings is smooth there, or the pixels on the seam see a whole turn and draw a line.
        float clothTurn( float a ) {
          float aw = mod( a + 3.14159265, 6.2831853 ) - 3.14159265;
          float ab = mod( a, 6.2831853 );
          return min( fwidth( aw ), fwidth( ab ) );
        }
        float clothHeight( vec4 f, float kind ) {
          float a = f.x;
          float l = f.y;
          // Fold frequencies fade out where a pixel spans more than half of one, so far cloth stays calm.
          float fa = clothTurn( a ) + 1e-4;
          float fl = fwidth( l ) + 1e-4;
          float k1 = 1.0 - smoothstep( 0.12, 0.3, fa * 7.0 );
          float k2 = 1.0 - smoothstep( 0.12, 0.3, fa * 15.0 );
          float hang = sin( a * 7.0 + 1.4 * sin( l * 2.1 + a * 3.0 ) ) * 0.6 * k1
            + sin( a * 15.0 + l * 1.3 + 2.0 + sin( l * 4.0 ) ) * 0.28 * k2
            + sin( a * 3.0 - l * 0.9 ) * 0.25;
          float r1 = 1.0 - smoothstep( 0.12, 0.3, fl * 9.0 );
          float r2 = 1.0 - smoothstep( 0.12, 0.3, fl * 14.0 );
          float rings = sin( l * 56.0 + 2.6 * sin( a * 3.0 + l * 7.0 ) ) * 0.6 * r1 + sin( l * 89.0 + a * 4.0 ) * 0.22 * r2;
          float h = hang * f.z + rings * f.w;
          if ( kind > 1.5 ) {
            // Ribs about 9 mm apart, each a rounded wale: a whole number of them round, so the seam does not show.
            float k = 1.0 - smoothstep( 0.25, 0.6, clothTurn( a ) * 17.8 );
            h += ( abs( sin( a * 56.0 ) ) - 0.64 ) * 0.0022 * k;
          }
          return h;
        }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        foldHeight = clothHeight( vFold, vStuff.z );
        // Valleys of folds get less light from the sky.
        diffuseColor.rgb *= 1.0 - clamp( -foldHeight / 0.008, 0.0, 1.0 ) * 0.22;
        if ( vStuff.z > 0.5 ) {
          // The yarn is never one colour: a fine mottle, and a slower one.
          // Read in two windings of the angle and crossed over away from both their seams, so it has none.
          float aw = mod( vFold.x + 3.14159265, 6.2831853 ) - 3.14159265;
          float ab = mod( vFold.x, 6.2831853 );
          float t = smoothstep( 2.3, 2.9, abs( aw ) );
          vec2 m = vec2( aw * 0.16, vFold.y );
          vec2 mb = vec2( ab * 0.16 + 7.3, vFold.y );
          float k = 1.0 - smoothstep( 0.15, 0.5, clothTurn( vFold.x ) * 64.0 + fwidth( m.y * 400.0 ) );
          float fine = mix( clothNoise( m * 400.0 ), clothNoise( mb * 400.0 ), t );
          float slow = mix( clothNoise( m * 37.0 ), clothNoise( mb * 37.0 ), t );
          diffuseColor.rgb *= 1.0 + ( fine - 0.5 ) * 0.1 * k + ( slow - 0.5 ) * 0.07;
        }
        if ( ! gl_FrontFacing ) diffuseColor.rgb *= 0.42;`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = vStuff.x;')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = vStuff.y;')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        {
          // Bump from the fold height, as three's bump map does it, but from a function.
          vec3 sp = - vViewPosition;
          vec3 dpx = dFdx( sp );
          vec3 dpy = dFdy( sp );
          float dhx = dFdx( foldHeight );
          float dhy = dFdy( foldHeight );
          vec3 r1 = cross( dpy, normal );
          vec3 r2 = cross( normal, dpx );
          float det = dot( dpx, r1 ) * faceDirection;
          vec3 grad = sign( det ) * ( dhx * r1 + dhy * r2 );
          normal = normalize( abs( det ) * normal - grad );
        }`)
      .replace('#include <opaque_fragment>', `{
          // Nap: fibres standing off the cloth catch the light where the surface turns away.
          float rim = pow( 1.0 - clamp( dot( normal, normalize( vViewPosition ) ), 0.0, 1.0 ), 3.0 );
          outgoingLight += ( reflectedLight.directDiffuse + reflectedLight.indirectDiffuse ) * rim * vStuff.w;
        }
        #include <opaque_fragment>`)
      .replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\nseePeople( - vViewPosition * mat3( viewMatrix ) );');
  });
}

// ---------------------------------------------------------------- tier 3: repainting

/**
 * Repaint the colour map of a body part: every texel `pick` chooses is recoloured to `to`,
 * keeping its light and shade. For crowds, and for the galabeya body's robe in another colour
 * (its hands and sandals are on the same map, so pick by colour, not by area). Needs a DOM.
 * Returns the person's new material, registered in `own`; the cached original is left alone.
 */
export function repaint(person: Person, part: 'body' | 'head', pick: (r: number, g: number, b: number) => number, to: ColorRepresentation, own: Disposables): MeshStandardMaterial | null {
  let done: MeshStandardMaterial | null = null;
  const target = new Color(to);
  person.object.traverse((o) => {
    const mesh = o as SkinnedMesh;
    if (!mesh.isSkinnedMesh) return;
    const m = mesh.material as MeshStandardMaterial;
    if (!(m.name === part || m.name.endsWith(`_${part}`)) || !m.map?.image) return;
    const img = m.map.image as CanvasImageSource & { width: number; height: number };
    const canvas = document.createElement('canvas');
    canvas.width = img.width;
    canvas.height = img.height;
    const c = canvas.getContext('2d')!;
    c.drawImage(img, 0, 0);
    const data = c.getImageData(0, 0, canvas.width, canvas.height);
    const d = data.data;
    const [tr, tg, tb] = [target.r, target.g, target.b].map((x) => Math.pow(x, 1 / 2.2) * 255);
    for (let i = 0; i < d.length; i += 4) {
      const k = pick(d[i], d[i + 1], d[i + 2]);
      if (k <= 0) continue;
      const light = (d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11) / 235;
      d[i] = lerp(d[i], Math.min(255, tr * light), k);
      d[i + 1] = lerp(d[i + 1], Math.min(255, tg * light), k);
      d[i + 2] = lerp(d[i + 2], Math.min(255, tb * light), k);
    }
    c.putImageData(data, 0, 0);
    // A clone shares its picture with the original: give this one a source of its own.
    const map = m.map.clone();
    map.source = new TextureSource(canvas);
    map.needsUpdate = true;
    const own2 = m.clone();
    own2.onBeforeCompile = m.onBeforeCompile;
    own2.customProgramCacheKey = m.customProgramCacheKey;
    own2.map = own.add(map);
    mesh.material = own.add(own2);
    done = own2;
  });
  return done;
}

/** Picks the near-white of a robe and not skin, leather or shadow: for `repaint` on the galabeya body. */
export const whiteCloth = (r: number, g: number, b: number): number => {
  const lo = Math.min(r, g, b);
  const hi = Math.max(r, g, b);
  return smoothstep(120, 165, lo) * (1 - smoothstep(18, 40, hi - lo));
};

// ---------------------------------------------------------------- checks

/** A skinned vertex in world space, as the GPU will draw it. */
function skinned(mesh: Mesh, i: number, out: Vector3, nudge?: Vector3): Vector3 {
  out.fromBufferAttribute(mesh.geometry.attributes.position as BufferAttribute, i);
  if (nudge) out.add(nudge);
  if ((mesh as SkinnedMesh).isSkinnedMesh) (mesh as SkinnedMesh).applyBoneTransform(i, out);
  return out.applyMatrix4(mesh.matrixWorld);
}

/**
 * Where a dressed body pokes through its clothes in its current pose. Only what is drawn can:
 * vertices a garment hides outright are counted in `hidden` and not measured.
 *
 * How it is measured: for every body vertex
 * well under a garment (`covered` at least one half), the nearest garment face is found, and
 * how far the vertex is on its outer side is measured, in metres. Faces turned against the
 * body's own normal there are ignored: they are the inner side of a neighbouring sleeve or
 * leg, inside the cloth anyway. Skinning is done on the CPU: for tests and labs, not frames.
 */
export function pokeThrough(person: Person, dressed: Dressed, tolerance = 0.004): { worst: number; count: number; checked: number; hidden: number } {
  person.object.updateMatrixWorld(true);
  const faces: { p: Vector3; n: Vector3 }[] = [];
  const grid = new Grid(0.03);
  const a = new Vector3(); const b = new Vector3(); const c = new Vector3(); const n = new Vector3(); const t = new Vector3();
  for (const o of dressed.pieces) {
    const mesh = o as Mesh;
    const nor = mesh.geometry.attributes.normal as BufferAttribute;
    const index = mesh.geometry.index;
    const count = index ? index.count : mesh.geometry.attributes.position.count;
    for (let f = 0; f + 2 < count; f += 3) {
      const i = index ? index.getX(f) : f;
      skinned(mesh, i, a); skinned(mesh, index ? index.getX(f + 1) : f + 1, b); skinned(mesh, index ? index.getX(f + 2) : f + 2, c);
      n.subVectors(b, a).cross(t.subVectors(c, a));
      if (n.lengthSq() < 1e-14) continue;
      n.normalize();
      // Which way is out: the stored normal, carried through the same skinning.
      const out = skinned(mesh, i, new Vector3(), t.fromBufferAttribute(nor, i).multiplyScalar(0.01)).sub(a);
      if (n.dot(out) < 0) n.negate();
      const centre = a.clone().add(b).add(c).divideScalar(3);
      faces.push({ p: centre, n: n.clone() });
      grid.add(centre.x, centre.y, centre.z);
    }
  }
  let worst = -Infinity;
  let count = 0;
  let checked = 0;
  let hidden = 0;
  const v = new Vector3();
  const vn = new Vector3();
  for (const [mesh, covered] of dressed.covered) {
    if (!mesh.visible) continue;
    const nor = mesh.geometry.attributes.normal as BufferAttribute;
    // What a garment hides outright is in no triangle any more: it cannot poke through, and is counted as hidden.
    const index = mesh.geometry.index;
    const drawn = index ? new Uint8Array(covered.length) : null;
    if (index && drawn) for (let k = 0; k < index.count; k++) drawn[index.getX(k)] = 1;
    for (let i = 0; i < covered.length; i++) {
      if (covered[i] < 0.5) continue;
      if (drawn && !drawn[i]) { hidden++; continue; }
      skinned(mesh, i, v);
      const k = grid.nearest(v);
      if (k < 0) continue;
      const f = faces[k];
      if (f.p.distanceTo(v) > 0.08) continue;
      vn.copy(skinned(mesh, i, new Vector3(), t.fromBufferAttribute(nor, i).multiplyScalar(0.01))).sub(v).normalize();
      if (vn.dot(f.n) < 0.3) continue;
      checked++;
      const d = t.subVectors(v, f.p).dot(f.n);
      worst = Math.max(worst, d);
      if (d > tolerance) count++;
    }
  }
  return { worst: checked ? worst : 0, count, checked, hidden };
}

/**
 * How far one garment's skinned vertices stand off the body in its current pose: the distance
 * from each to the nearest body vertex, as the median, 95th percentile and worst, in metres.
 * For tests and labs: a shell that follows the body keeps these steady through walk, sit and
 * reach; one whose weights are wrong leaves the body behind and they grow.
 */
export function standOff(person: Person, dressed: Dressed, garment: Garment): { median: number; p95: number; worst: number; count: number } {
  person.object.updateMatrixWorld(true);
  const body = new Grid(0.03);
  const v = new Vector3();
  for (const [mesh] of dressed.covered) {
    if (!mesh.visible) continue;
    const count = mesh.geometry.attributes.position.count;
    for (let i = 0; i < count; i++) { skinned(mesh, i, v); body.add(v.x, v.y, v.z); }
  }
  const d: number[] = [];
  const q = new Vector3();
  for (const o of dressed.pieces) {
    const ranges = (o.userData.ranges as Map<Garment, [number, number][]> | undefined)?.get(garment);
    if (o.name !== 'clothes' || !ranges) continue;
    const mesh = o as SkinnedMesh;
    for (const [from, to] of ranges) for (let i = from; i < to; i++) {
      skinned(mesh, i, v);
      const k = body.nearest(v);
      if (k < 0) continue;
      d.push(v.distanceTo(q.fromArray(body.pts, k * 3)));
    }
  }
  d.sort((a, b) => a - b);
  const at = (f: number): number => (d.length ? d[Math.min(d.length - 1, Math.floor(d.length * f))] : 0);
  return { median: at(0.5), p95: at(0.95), worst: d.length ? d[d.length - 1] : 0, count: d.length };
}
