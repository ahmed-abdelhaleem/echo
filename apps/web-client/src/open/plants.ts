import {
  BufferGeometry, CanvasTexture, Color, DoubleSide, Float32BufferAttribute, FrontSide, Group, InstancedMesh, Matrix4, MeshStandardMaterial, PlaneGeometry, Quaternion,
  NoColorSpace, RepeatWrapping, Vector2, Vector3, type Texture,
} from 'three';
import { AIR } from '../places/town-sky-dome';
import { SEE_THROUGH, SEE_THROUGH_GLSL } from '../render/see-through';
import { painted, seeded } from '../world/models';
import type { Disposables } from './dispose';
import { patch } from './patch';

/**
 * Trees and palms for the open places: date palms by the hundred round Siwa, doum palms and
 * Washingtonias in Egyptian gardens, olives, bare winter birches and limes, and pines under
 * snow in Sweden.
 *
 * Every kind is built from its parts (trunk, fronds or branches, leaves, fruit) in a few seeded
 * variants, and drawn instanced. Past `near` metres each tree becomes one card that turns to face
 * the eye, painted from the same shape, and the two cross-fade over a few metres in a dither,
 * so a grove of hundreds costs a few draw calls and the change is not seen.
 *
 * Everything here belongs to one `grove`: no textures or materials are shared between places,
 * and `own` frees them with the place.
 */

export type PlantKind = 'date-palm' | 'doum-palm' | 'washingtonia' | 'olive' | 'birch' | 'lime' | 'snow-pine';
export const PLANT_KINDS: readonly PlantKind[] = ['date-palm', 'doum-palm', 'washingtonia', 'olive', 'birch', 'lime', 'snow-pine'];

export interface PlantSpot {
  kind: PlantKind;
  x: number; y: number; z: number;
  /** 1 is a grown tree of its kind (date palm about 11 m). */
  scale?: number;
  yaw?: number;
  /** Picks the variant and the tint; from the position when left out. */
  seed?: number;
}

export interface GroveOptions {
  /** Metres from the eye within which trees are drawn whole. Default 55. */
  near?: number;
  /** Metres over which whole trees give way to cards (and to their middle version). Default 6. */
  band?: number;
  /**
   * Cross-fade every tree in a screen-door dither across the band (as before). Default false:
   * each tree changes whole at its own distance inside the band, so no stippled crowns are seen.
   */
  dither?: boolean;
  /** Whole trees cast shadows. Default true. */
  shadows?: boolean;
  /** Built shapes per kind. Default 3. */
  variants?: number;
  /**
   * Metres from the eye within which kinds that have a middle version (date palms) are drawn
   * whole; from there to `near` they are drawn in their middle version. Default the smaller of
   * 22 and half of `near`.
   */
  mid?: number;
}

export interface Grove {
  readonly object: Group;
  /** Call when the eye moves: trees near it are drawn whole, the rest as cards. Cheap when it has moved less than two metres. */
  update(eye: Vector3): void;
  /** How many trees are drawn whole and as cards since the last update. */
  readonly drawn: { near: number; far: number };
}

/** A built tree in its own space: metres, +y up, the foot of the trunk at the origin. */
export interface PlantShape {
  wood: BufferGeometry;
  leaves: BufferGeometry;
  height: number;
  /** Half the crown's width. */
  radius: number;
  /** The same tree in far fewer triangles, for the middle distance (date palms). */
  mid?: { wood: BufferGeometry; leaves: BufferGeometry };
}

interface KindLook {
  height: number;
  radius: number;
  /** Bark colour, painted pattern and how many metres one repeat of the bark covers. */
  bark: { base: string; pattern: 'boots' | 'rings' | 'fissured' | 'birch' | 'smooth' | 'pine'; repeat: number };
  /** The leaf colour the atlas is tinted with (green, grey-green, dark needle). */
  leaf: number;
}

const LOOK: Record<PlantKind, KindLook> = {
  'date-palm': { height: 11, radius: 4.6, bark: { base: '#7f7568', pattern: 'boots', repeat: 1.0 }, leaf: 0x7d8f5c },
  'doum-palm': { height: 9, radius: 4.2, bark: { base: '#8a8478', pattern: 'rings', repeat: 0.8 }, leaf: 0x8e9d6a },
  washingtonia: { height: 17, radius: 3.4, bark: { base: '#8f8070', pattern: 'rings', repeat: 0.7 }, leaf: 0x5f8a3c },
  olive: { height: 6, radius: 3.2, bark: { base: '#9b968b', pattern: 'fissured', repeat: 0.8 }, leaf: 0x8a9a78 },
  birch: { height: 13, radius: 3.0, bark: { base: '#dcd8cf', pattern: 'birch', repeat: 1.2 }, leaf: 0x4a4038 },
  lime: { height: 14, radius: 5.0, bark: { base: '#5d564d', pattern: 'fissured', repeat: 1.0 }, leaf: 0x3e352c },
  'snow-pine': { height: 15, radius: 3.0, bark: { base: '#7a5a42', pattern: 'pine', repeat: 0.9 }, leaf: 0x3d5236 },
};

/** Half the crown's width and the height of a grown tree of a kind, in metres at scale 1. */
export const plantSize = (kind: PlantKind): { height: number; radius: number } => ({ height: LOOK[kind].height, radius: LOOK[kind].radius });

/** Trunk radius at the foot, for blockers. */
export const plantTrunk = (kind: PlantKind, scale = 1): number => ({ 'date-palm': 0.32, 'doum-palm': 0.24, washingtonia: 0.42, olive: 0.3, birch: 0.16, lime: 0.36, 'snow-pine': 0.24 })[kind] * scale;

// ---------------------------------------------------------------------------------------------
// The leaf atlas. Every kind's leaves are one texture of four quarters, so each kind's crown is
// one material: the living leaf, a second leaf (dead, snow, or fan), a plain opaque square for
// fruit and stalks, and the fan of a fan palm. The quarters' corners in UV, as [u0, v0, u1, v1].
// ---------------------------------------------------------------------------------------------

type Rect = readonly [number, number, number, number];
const LEAF: Rect = [0.004, 0.504, 0.496, 0.996];
const SECOND: Rect = [0.504, 0.504, 0.996, 0.996];
const SOLID: Rect = [0.1, 0.1, 0.4, 0.4];
const FAN: Rect = [0.504, 0.004, 0.996, 0.496];

// ---------------------------------------------------------------------------------------------
// Geometry. One indexed builder: position, normal, uv, colour, and `bend` (x: how far along the
// tree's height, for the whole tree leaning in the wind; y: how loose, for leaves fluttering).
// ---------------------------------------------------------------------------------------------

class Build {
  readonly pos: number[] = [];
  readonly nor: number[] = [];
  readonly uv: number[] = [];
  readonly col: number[] = [];
  readonly bend: number[] = [];
  readonly index: number[] = [];
  constructor(readonly height: number) {}

  vertex(p: Vector3, n: Vector3, u: number, v: number, c: Color, flutter: number): number {
    this.pos.push(p.x, p.y, p.z);
    this.nor.push(n.x, n.y, n.z);
    this.uv.push(u, v);
    this.col.push(c.r, c.g, c.b);
    this.bend.push(Math.max(0, p.y / this.height), flutter);
    return this.pos.length / 3 - 1;
  }

  /** A grid of rows × cols already laid out: quads between neighbouring rows and columns. */
  grid(first: number, rows: number, cols: number, wrap = false): void {
    const across = wrap ? cols : cols - 1;
    for (let j = 0; j < rows - 1; j++) for (let i = 0; i < across; i++) {
      const a = first + j * cols + i;
      const b = first + j * cols + ((i + 1) % cols);
      const c = a + cols;
      const d = b + cols;
      this.index.push(a, b, d, a, d, c);
    }
  }

  geometry(): BufferGeometry {
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new Float32BufferAttribute(this.col, 3));
    g.setAttribute('bend', new Float32BufferAttribute(this.bend, 2));
    g.setIndex(this.index);
    g.computeBoundingSphere();
    return g;
  }
}

const UP = new Vector3(0, 1, 0);
const WHITE = new Color(1, 1, 1);

/** Any vector square to `d`. */
const across = (d: Vector3): Vector3 => (Math.abs(d.y) < 0.95 ? new Vector3().crossVectors(d, UP) : new Vector3(1, 0, 0)).normalize();

/**
 * A round tube along a path, `radius(t, angle)` from foot to tip. UVs run in metres of bark: u
 * round the girth (whole repeats only, so no seam), v up the length.
 */
function tube(b: Build, path: readonly Vector3[], radius: (t: number, a: number) => number, sides: number, repeat: number, colour: Color | ((t: number) => Color) = WHITE, flutter = 0, v0 = 0, twist = 0): number {
  const first = b.pos.length / 3;
  let side = across(path[1].clone().sub(path[0]));
  let along = 0;
  const round = Math.max(1, Math.round((radius(0, 0) * Math.PI * 2) / repeat));
  const p = new Vector3();
  const n = new Vector3();
  for (let j = 0; j < path.length; j++) {
    const d = path[Math.min(j + 1, path.length - 1)].clone().sub(path[Math.max(j - 1, 0)]).normalize();
    // Carry the side vector along the path so the tube does not twist.
    side = side.sub(d.clone().multiplyScalar(side.dot(d))).normalize();
    const up = new Vector3().crossVectors(d, side);
    if (j > 0) along += path[j].distanceTo(path[j - 1]);
    const t = j / (path.length - 1);
    for (let i = 0; i <= sides; i++) {
      const a = (i / sides) * Math.PI * 2;
      n.copy(side).multiplyScalar(Math.cos(a)).addScaledVector(up, Math.sin(a));
      p.copy(path[j]).addScaledVector(n, radius(t, a));
      // `twist` turns the bark's pattern round the trunk as it climbs, as leaf bases spiral.
      b.vertex(p, n, (i / sides) * round + twist * (along / repeat), v0 + along / repeat, typeof colour === 'function' ? colour(t) : colour, flutter * t);
    }
  }
  b.grid(first, path.length, sides + 1);
  return along;
}

/** Points along a curve that starts at `from` heading `dir` and bends by `turn(t)` (a vector added to the heading per metre). */
function curve(from: Vector3, dir: Vector3, length: number, steps: number, turn: (t: number, d: Vector3) => Vector3): Vector3[] {
  const out = [from.clone()];
  const d = dir.clone().normalize();
  const p = from.clone();
  const step = length / steps;
  for (let i = 1; i <= steps; i++) {
    d.add(turn(i / steps, d).multiplyScalar(step)).normalize();
    p.addScaledVector(d, step);
    out.push(p.clone());
  }
  return out;
}

/**
 * A flat blade along a path: the leaf atlas rectangle `rect` laid with v along the path and u
 * across it, the blade's two halves each tilted up from the midrib by `vee` (radians), as a
 * palm frond's leaflets stand in a V. `width(t)` is the full width of one half.
 */
function blade(b: Build, path: readonly Vector3[], width: (t: number) => number, rect: Rect, vee: number, colour: Color, flutter: number, outward: Vector3, halves: 1 | 2 = 2, roll = 0): void {
  const p = new Vector3();
  const n = new Vector3();
  const [u0, v0, u1, v1] = rect;
  for (const s of halves === 2 ? [-1, 1] : [1]) {
    const first = b.pos.length / 3;
    for (let j = 0; j < path.length; j++) {
      const t = j / (path.length - 1);
      const d = path[Math.min(j + 1, path.length - 1)].clone().sub(path[Math.max(j - 1, 0)]).normalize();
      const flat = across(d).applyAxisAngle(d, roll * t);
      const lift = new Vector3().crossVectors(flat, d);
      // Each half rises from the midrib by `vee`; the far side of the V is mirrored.
      const out = flat.clone().multiplyScalar(s * Math.cos(vee)).addScaledVector(lift, Math.sin(vee));
      const face = new Vector3().crossVectors(d, out).multiplyScalar(s).normalize();
      // Leaves shade like the crown they belong to, not like a flat card: mostly the crown's
      // outward direction, partly the blade's own face.
      n.copy(outward).lerp(face.y < 0 ? face.negate() : face, 0.35).normalize();
      for (const k of [0, 1]) {
        p.copy(path[j]).addScaledVector(out, k * width(t));
        // The texture's left edge is the midrib, for both halves.
        const u = u0 + k * (u1 - u0);
        b.vertex(p, n, u, v0 + t * (v1 - v0), colour, flutter * (0.3 + 0.7 * t) * (0.6 + 0.4 * k));
      }
    }
    b.grid(first, path.length, 2);
  }
}

/** A small round lump (a date, an olive), as a low octahedron stretched along `axis`. */
function lump(b: Build, at: Vector3, axis: Vector3, length: number, radius: number, colour: Color, flutter: number, sides = 5): void {
  const [u0, v0, u1, v1] = SOLID;
  const u = (u0 + u1) / 2;
  const v = (v0 + v1) / 2;
  const side = across(axis);
  const up = new Vector3().crossVectors(axis, side);
  const first = b.pos.length / 3;
  const n = new Vector3();
  b.vertex(at.clone().addScaledVector(axis, length / 2), axis, u, v, colour, flutter);
  for (let i = 0; i < sides; i++) {
    const a = (i / sides) * Math.PI * 2;
    n.copy(side).multiplyScalar(Math.cos(a)).addScaledVector(up, Math.sin(a));
    b.vertex(at.clone().addScaledVector(n, radius), n, u, v, colour, flutter);
  }
  b.vertex(at.clone().addScaledVector(axis, -length / 2), axis.clone().negate(), u, v, colour.clone().multiplyScalar(0.7), flutter);
  for (let i = 0; i < sides; i++) {
    const a = first + 1 + i;
    const c = first + 1 + ((i + 1) % sides);
    b.index.push(first, c, a, first + sides + 1, a, c);
  }
}

/** A flat card of the atlas, centred at `at`, spanned by `a` and `bVec` (half sizes). */
function card(b: Build, at: Vector3, a: Vector3, bv: Vector3, rect: Rect, colour: Color, flutter: number, normal: Vector3): void {
  const first = b.pos.length / 3;
  const [u0, v0, u1, v1] = rect;
  for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    b.vertex(at.clone().addScaledVector(a, x).addScaledVector(bv, y), normal, x < 0 ? u0 : u1, y < 0 ? v0 : v1, colour, flutter);
  }
  b.index.push(first, first + 1, first + 2, first, first + 2, first + 3);
}

// --- Palms -----------------------------------------------------------------------------------

/** A steady number in -1..1 from two whole numbers, for roughness that does not depend on the order things are built in. */
const jag = (i: number, j: number): number => {
  const x = Math.sin(i * 127.1 + j * 311.7) * 43758.5453;
  return (x - Math.floor(x)) * 2 - 1;
};

interface TrunkBuild {
  /** Rings up the trunk and sides round it. */
  rings?: number;
  sides?: number;
  /** Use every n-th point of the full path: a cheaper trunk on the same line. */
  every?: number;
}

/**
 * A palm trunk: gently curved, wider at the foot, and on a date palm rough with the cut bases
 * of old fronds in a spiral, which the bark texture paints (turning round as it climbs) and the
 * radius roughens with. The line is the same however many rings are drawn, so a cheaper trunk
 * stands exactly where the whole one does.
 */
function palmTrunk(b: Build, r: () => number, height: number, foot: number, top: number, lean: number, boots: boolean, o: TrunkBuild = {}): Vector3[] {
  const dir = new Vector3(Math.cos(r() * 6.3) * lean, 1, Math.sin(r() * 6.3) * lean).normalize();
  // Bend per metre: a date palm curves as it grows toward the light; a tall fan palm barely.
  const sway = new Vector3(r() - 0.5, 0, r() - 0.5).multiplyScalar(boots ? 0.05 : 0.012);
  const rings = o.rings ?? 16;
  const every = o.every ?? 1;
  const full = curve(new Vector3(), dir, height, rings, (t) => sway.clone().multiplyScalar(1 - t));
  const path = full.filter((_, i) => i % every === 0 || i === full.length - 1);
  const sides = o.sides ?? (boots ? 14 : 12);
  const drawn = path.length - 1;
  tube(b, path, (t, a) => {
    // A fan palm swells only in its first metre or so; a date palm tapers over more of its height.
    if (!boots) return top + (foot - top) * Math.exp((-t * height) / 1.4);
    const flare = foot + (top - foot) * Math.min(1, t * 1.6) + Math.max(0, 0.06 - t) * foot * 2.5;
    // Old leaf bases make the outline rough, worn smoother near the ground, and stand out more
    // in the last metre or so under the crown, where they were cut most recently.
    const k = Math.round(t * drawn);
    const i = Math.round((a / (Math.PI * 2)) * sides) % sides;
    const rough = 0.02 * jag(k * every, i) * Math.min(1, t * 3);
    return flare + rough + Math.max(0, t - 0.88) * 0.5;
  }, sides, LOOK[boots ? 'date-palm' : 'washingtonia'].bark.repeat,
  // Weathered grey low down, where the stubs have worn to fibre.
  boots ? (t) => new Color().setScalar(0.9 + 0.1 * Math.min(1, t * 2.5)) : WHITE, 0, 0, boots ? 0.17 : 0);
  return path;
}

/** Points `every` steps apart along a path, always keeping its last point. */
const thin = (path: readonly Vector3[], every: number): Vector3[] => path.filter((_, i) => i % every === 0 || i === path.length - 1);

/** A tube on the leaf material that takes its colour from the atlas's plain square, as stalks and stems do. */
function stalk(b: Build, path: readonly Vector3[], radius: (t: number) => number, sides: number, colour: Color, flutter: number): void {
  const first = b.uv.length / 2;
  tube(b, path, radius, sides, 1, colour, flutter);
  const [u0, v0, u1, v1] = SOLID;
  for (let i = first; i < b.uv.length / 2; i++) { b.uv[i * 2] = (u0 + u1) / 2; b.uv[i * 2 + 1] = (v0 + v1) / 2; }
}

/**
 * The date palm's crown: eighty-odd feather fronds in a spiral making a full ball, the young
 * ones upright in the middle and the older ones arching out and down to below the crown's foot;
 * each frond's leaflets stand in two ranks either side of the rib, as a real one's do, so the
 * frond is full from any side. Under them a few dead brown fronds hang against the trunk, and
 * bunches of dates on golden stalks hang between.
 *
 * `mid` builds the same tree (the same seeds, the same lines) in about a sixth of the
 * triangles, for the middle distance: one rank of leaflets on fewer segments, a coarser trunk,
 * and each bunch of dates as a few lumps.
 */
function datePalm(seed: number, mid = false): PlantShape {
  const r = seeded(seed * 7919 + 11);
  const fr = seeded(seed * 7919 + 12);
  const dr = seeded(seed * 7919 + 13);
  const height = 9.5 + r() * 3;
  const wood = new Build(height);
  const leaves = new Build(height);
  // Real trunks are 35 to 50 cm across.
  const path = palmTrunk(wood, r, height, 0.22, 0.19, 0.05 + r() * 0.08, true, mid ? { rings: 40, sides: 7, every: 4 } : { rings: 40, sides: 12 });
  const top = path[path.length - 1];
  const green = new Color(1, 1, 1);
  const fronds = 74 + Math.floor(fr() * 13);
  for (let i = 0; i < fronds; i++) {
    // Oldest first: lowest, longest out and most arched. Youngest last: they rise in the middle.
    const age = 1 - i / fronds;
    // Fronds come out on a spiral at the golden angle, as they grow.
    const az = i * 2.39996 + fr() * 0.2;
    const out = new Vector3(Math.cos(az), 0, Math.sin(az));
    const rise = 1.36 - age * 2.0 + (fr() - 0.5) * 0.24;
    const dir = out.clone().multiplyScalar(Math.cos(rise)).addScaledVector(UP, Math.sin(rise));
    const length = (3.7 + fr() * 1.2) * (0.6 + 0.4 * Math.min(1, age * 2.2 + 0.15));
    const droop = 0.08 + age * 0.42 + fr() * 0.1;
    const roll = (fr() - 0.5) * 0.9;
    const shade = 0.8 + fr() * 0.28 - age * 0.12;
    // Older fronds come out lower on the crown's head, which is a metre or so tall.
    const base = top.clone().addScaledVector(out, 0.14 + age * 0.12).add(new Vector3(0, 0.15 - age * 0.95, 0));
    const spine = curve(base, dir, length, 8, (t) => new Vector3(0, -droop * (0.3 + t * 1.5), 0));
    // A short bare stalk, then leaflets longest a little before the middle, shortening to the tip.
    const width = (t: number): number => (t < 0.1 ? 0.04 + t * 0.6 : 0.07 + 0.36 * Math.sin(Math.min(1, (t - 0.1) / 0.9) * Math.PI) ** 0.6 * (1 - 0.3 * t));
    // Leaves shade as the crown does, lit more from above than from the side: a far crown is not
    // a dark side and a pale side, light gets through and bounces round inside it.
    const lit = out.clone().add(new Vector3(0, 0.9, 0)).normalize();
    const colour = green.clone().multiplyScalar(shade);
    if (mid) {
      blade(leaves, thin(spine, 2), width, LEAF, 0.35 - age * 0.1, colour, 0.8, lit, 2, roll);
      continue;
    }
    // Two ranks: one standing up in a V, one lying flatter under it.
    blade(leaves, spine, width, LEAF, 0.62 - age * 0.2, colour, 0.8, lit, 2, roll);
    blade(leaves, spine, (t) => width(t) * 0.9, LEAF, 0.02, colour.clone().multiplyScalar(0.9), 0.8, lit, 2, roll);
    stalk(leaves, spine.slice(0, 4), (t) => 0.04 * (1 - t * 0.6), 3, new Color(0.78, 0.72, 0.5), 0.3);
  }
  // A few dead fronds hanging down round the top of the trunk, their leaflets folded in.
  const skirt = 10 + Math.floor(dr() * 8);
  for (let i = 0; i < skirt; i++) {
    const az = (i / skirt) * Math.PI * 2 + dr() * 0.4;
    const out = new Vector3(Math.cos(az), 0, Math.sin(az));
    const hang = -1.2 - dr() * 0.3;
    const dir = out.clone().multiplyScalar(Math.cos(hang)).addScaledVector(UP, Math.sin(hang));
    const base = top.clone().addScaledVector(out, 0.22).add(new Vector3(0, -0.75 - dr() * 0.35, 0));
    const spine = curve(base, dir, 2.2 + dr() * 1.0, 6, () => new Vector3(0, -0.12, 0));
    const tint = new Color(0.85, 0.8, 0.72).multiplyScalar(0.8 + dr() * 0.3);
    blade(leaves, mid ? thin(spine, 2) : spine, (t) => (t < 0.1 ? 0.02 : 0.3 * Math.sin(Math.min(1, t) * Math.PI * 0.9) + 0.05), SECOND, 1.05, tint, 0.3, out, 2, 0);
  }
  // Date bunches: a golden stalk arching out from among the frond bases and hanging, its
  // strands loaded with dates.
  const ripe = [new Color(0xd8a238), new Color(0xb84a26), new Color(0x6e3418)][Math.floor(dr() * 3)];
  const gold = new Color(0xe0a838);
  const bunches = 4 + Math.floor(dr() * 3);
  for (let i = 0; i < bunches; i++) {
    const az = (i / bunches) * Math.PI * 2 + dr() * 0.5;
    const out = new Vector3(Math.cos(az), 0, Math.sin(az));
    const base = top.clone().addScaledVector(out, 0.2).add(new Vector3(0, -0.45, 0));
    const reach = 1.1 + dr() * 0.4;
    const line = curve(base, out.clone().add(new Vector3(0, 0.55, 0)), reach, 8, (t) => new Vector3(0, -2.4 * t, 0));
    stalk(leaves, mid ? thin(line, 2) : line, (t) => 0.04 * (1 - t * 0.4), mid ? 3 : 4, gold, 0.15);
    const end = line[line.length - 1];
    const br = seeded(seed * 131 + i * 7 + 5);
    if (mid) {
      // A bunch from the middle distance: three heavy lumps the colour of the dates.
      for (let k = 0; k < 3; k++) lump(leaves, end.clone().add(new Vector3((br() - 0.5) * 0.15, -0.12 - k * 0.14, (br() - 0.5) * 0.15)), new Vector3(0, -1, 0), 0.26, 0.13 - k * 0.02, ripe, 0.2, 4);
      continue;
    }
    // A bunch is heavy and dense: a dozen golden strands fanning out and down, each loaded along its length.
    for (let st = 0; st < 12; st++) {
      const sa = (st / 12) * Math.PI * 2 + br();
      const spread = new Vector3(Math.cos(sa), 0, Math.sin(sa)).multiplyScalar(0.05 + br() * 0.07);
      for (let k = 0; k < 8; k++) {
        const at = end.clone().add(spread.clone().multiplyScalar(1 + k * 0.3)).add(new Vector3((br() - 0.5) * 0.04, -0.04 - k * 0.065, (br() - 0.5) * 0.04));
        const axis = new Vector3((br() - 0.5) * 0.8, -1, (br() - 0.5) * 0.8).normalize();
        lump(leaves, at, axis, 0.055, 0.022, ripe.clone().multiplyScalar(0.8 + br() * 0.35), 0.2, 3);
      }
    }
  }
  return { wood: wood.geometry(), leaves: leaves.geometry(), height: height + 1.6, radius: 4.6 };
}

/** A fan leaf: a pleated round blade on a stalk, split into points at its edge (in the texture). */
function fan(b: Build, at: Vector3, out: Vector3, size: number, colour: Color, sweep: number, flutter: number, outward: Vector3, droop: number, facing = false, roll = 0): void {
  // `roll` turns the blade's plane about its stalk: fans held at all angles fill a crown from every side.
  const side = across(out).applyAxisAngle(out, roll);
  let up = new Vector3().crossVectors(side, out).normalize();
  if (facing) {
    // A living fan is held across its stalk, opening upward and a little outward, so from
    // outside the crown each one is seen nearly face on: the blade spreads from the stalk's tip
    // in the plane of `side` and `rise`, its face toward the stalk's way.
    const rise = UP.clone().addScaledVector(out, -UP.dot(out)).normalize().multiplyScalar(0.94).addScaledVector(out, 0.34).normalize();
    up = out.clone().addScaledVector(rise, -out.dot(rise)).normalize();
    out = rise;
  }
  const first = b.pos.length / 3;
  const rings = 5;
  const spokes = 14;
  const [u0, v0, u1, v1] = FAN;
  const p = new Vector3();
  const n = new Vector3();
  for (let j = 0; j <= rings; j++) {
    const rr = (j / rings) * size;
    for (let i = 0; i <= spokes; i++) {
      const a = (i / spokes - 0.5) * sweep;
      // Pleats: every other spoke a little up, and the whole fan curling down at its rim.
      const pleat = (i % 2 ? 1 : -1) * 0.04 * size * (j / rings);
      // The rim curls back from the face, or for a fan held up, its points hang under their own weight.
      p.copy(at).addScaledVector(out, Math.cos(a) * rr).addScaledVector(side, Math.sin(a) * rr).addScaledVector(up, pleat - (facing ? 0.4 : 1) * droop * (rr / size) ** 2 * size);
      if (facing) p.y -= droop * (rr / size) ** 3 * size * (0.6 + 0.4 * Math.abs(Math.sin(a)));
      n.copy(up).lerp(outward, 0.5).normalize();
      // The texture is a full fan drawn from the centre of its bottom edge.
      // (Its radius is half the quarter both ways: the whole blade's outline, not its middle half.)
      const tu = 0.5 + 0.5 * Math.sin(a) * (j / rings);
      const tv = 0.004 + 0.5 * Math.cos(a) * (j / rings);
      b.vertex(p, n, u0 + tu * (u1 - u0), v0 + Math.max(0, tv) * (v1 - v0), colour, flutter * (0.3 + 0.7 * j / rings));
    }
  }
  b.grid(first, rings + 1, spokes + 1);
}

/**
 * A head of fan leaves on long stalks, at the end of a trunk or a branch of one. `round`: a full
 * ball of leaves (a Washingtonia), the oldest hanging well below the top, the youngest upright.
 */
function fanCrown(b: Build, r: () => number, top: Vector3, count: number, size: number, stalk: number, colour: Color, deadBelow: number, round = false): void {
  for (let i = 0; i < count; i++) {
    const az = i * 2.399 + r() * 0.3;
    // Round crowns spread their leaves evenly from straight up to well down; the others in five tiers.
    const age = round ? i / count : (i % 5) / 5;
    const out = new Vector3(Math.cos(az), 0, Math.sin(az));
    const rise = round ? 1.35 - age * 2.25 + (r() - 0.5) * 0.25 : 1.25 - age * 1.75 + (r() - 0.5) * 0.3;
    const dir = out.clone().multiplyScalar(Math.cos(rise)).addScaledVector(UP, Math.sin(rise));
    // In a round crown the older, lower leaves stand further out on longer stalks.
    const stem = curve(top.clone().add(new Vector3(0, -0.1 * age, 0)), dir, stalk * (0.8 + r() * 0.3) * (round ? 0.85 + 0.45 * age : 1), 5, (t) => new Vector3(0, -0.25 * t, 0));
    tube(b, stem, (t) => 0.025 * (1 - t * 0.5), 3, 0.5, new Color(0.7, 0.7, 0.55), 0.5);
    const end = stem[stem.length - 1];
    const face = end.clone().sub(stem[stem.length - 2]).normalize();
    fan(b, end, face, size * (0.85 + r() * 0.3), colour.clone().multiplyScalar(0.85 + r() * 0.3), round ? 3.9 : 3.6, 0.9, out.clone().add(UP).normalize(), round ? 0.32 + age * 0.2 : 0.18 + age * 0.15, round);
  }
  // Dead fans folded down against the trunk below the green ones.
  for (let i = 0; i < deadBelow; i++) {
    const az = (i / deadBelow) * Math.PI * 2 + r() * 0.3;
    const out = new Vector3(Math.cos(az), 0, Math.sin(az));
    const at = top.clone().addScaledVector(out, 0.15).add(new Vector3(0, -0.25 - r() * 0.3, 0));
    const dir = out.clone().multiplyScalar(0.25).add(new Vector3(0, -1, 0)).normalize();
    fan(b, at, dir, size * 0.8, new Color(0.62, 0.52, 0.4).multiplyScalar(0.8 + r() * 0.3), 1.6, 0.2, out, -0.05);
  }
}

/** Doum palm: a grey trunk that forks, and forks again, each branch ending in a head of fans. */
function doumPalm(seed: number): PlantShape {
  const r = seeded(seed * 104729 + 3);
  const height = 7.5 + r() * 2.5;
  const wood = new Build(height);
  const leaves = new Build(height);
  const fork = (from: Vector3, dir: Vector3, length: number, radius: number, depth: number): void => {
    const path = curve(from, dir, length, 8, (t) => new Vector3(dir.x, 0, dir.z).multiplyScalar(-0.15 * t));
    tube(wood, path, (t) => radius * (1 - t * 0.2), 10, 0.8);
    const end = path[path.length - 1];
    if (depth === 0) {
      fanCrown(leaves, r, end, 14 + Math.floor(r() * 4), 1.0, 1.2, new Color(1, 1, 1), 5);
      return;
    }
    const az = r() * Math.PI;
    for (const s of [-1, 1]) {
      const spread = 0.45 + r() * 0.2;
      const d = new Vector3(Math.cos(az) * s * Math.sin(spread), Math.cos(spread), Math.sin(az) * s * Math.sin(spread)).normalize();
      fork(end, d, length * (0.7 + r() * 0.2), radius * 0.78, depth - 1);
    }
  };
  fork(new Vector3(), new Vector3((r() - 0.5) * 0.1, 1, (r() - 0.5) * 0.1), height * 0.42, 0.24, 2);
  return { wood: wood.geometry(), leaves: leaves.geometry(), height: height + 1.5, radius: LOOK['doum-palm'].radius };
}

/**
 * Washingtonia: a tall slim trunk swelling at the foot; under the crown a hanging skirt of dead
 * leaves, thatch held tight to the trunk with a ragged hem; and the crown itself, a dense round
 * head of forty-odd fan leaves on long stalks, the young ones upright, the old ones drooping.
 */
function washingtonia(seed: number): PlantShape {
  const r = seeded(seed * 15485863 + 5);
  const height = 15 + r() * 5;
  const wood = new Build(height);
  const leaves = new Build(height);
  const path = palmTrunk(wood, r, height, 0.36, 0.2, 0.02 + r() * 0.04, false);
  const top = path[path.length - 1];
  // The skirt: dead leaves hanging in a thatch from just under the crown, widest at the top
  // where they are still attached, narrowing as they hang against the trunk. On a town's
  // corniche it is kept short, and its hem is ragged: dead blades hang to different lengths.
  const skirt = 0.9 + r() * 1.4;
  const first = leaves.pos.length / 3;
  const rows = 6;
  const cols = 26;
  const [u0, v0, u1, v1] = SECOND;
  const hem: number[] = Array.from({ length: cols }, () => (r() - 0.3) * 1.1);
  for (let j = 0; j <= rows; j++) {
    const t = j / rows;
    for (let i = 0; i <= cols; i++) {
      const a = (i / cols) * Math.PI * 2;
      const rr = 0.62 - 0.3 * Math.sqrt(t) + (r() - 0.5) * 0.06;
      const drop = -0.25 - t * Math.max(0.3, skirt + hem[i % cols] * t);
      const p = top.clone().add(new Vector3(Math.cos(a) * rr, drop, Math.sin(a) * rr));
      const shade = 0.55 + 0.25 * (1 - t) + r() * 0.12;
      leaves.vertex(p, new Vector3(Math.cos(a), 0.15, Math.sin(a)).normalize(), u0 + ((i % 13) / 13) * (u1 - u0), v1 - t * (v1 - v0), new Color(0.9, 0.84, 0.76).multiplyScalar(shade), 0.04 * t);
    }
  }
  leaves.grid(first, rows + 1, cols + 1);
  // The crown: a dense round head of forty-odd fans on long stalks, young ones upright in the
  // middle, old ones spreading level and drooping below. Each blade spreads on from its stalk's
  // tip, a metre and a half across, split deep into stiff pointed segments that hang at the rim,
  // and held at its own angle: seen from anywhere, a ball of spiky fans.
  const crown = top.clone().add(new Vector3(0, 0.1, 0));
  const count = 46 + Math.floor(r() * 8);
  for (let i = 0; i < count; i++) {
    const age = i / count;
    const az = i * 2.399 + r() * 0.3;
    const out = new Vector3(Math.cos(az), 0, Math.sin(az));
    const rise = 1.3 - age * 2.1 + (r() - 0.5) * 0.3;
    const dir = out.clone().multiplyScalar(Math.cos(rise)).addScaledVector(UP, Math.sin(rise));
    const stem = curve(crown.clone().add(new Vector3(0, -0.3 * age, 0)), dir, (1.1 + r() * 0.5) * (0.75 + 0.5 * age), 4, (t) => new Vector3(0, -0.3 * t, 0));
    stalk(leaves, stem, (t) => 0.03 * (1 - t * 0.5), 3, new Color(0.62, 0.56, 0.4), 0.5);
    const end = stem[stem.length - 1];
    const face = end.clone().sub(stem[stem.length - 2]).normalize();
    const roll = (r() - 0.5) * 2.2;
    fan(leaves, end, face, 0.95 + r() * 0.25, new Color(1, 1, 1).multiplyScalar(0.82 + r() * 0.3 - age * 0.1), 3.0, 0.9, out.clone().add(new Vector3(0, 0.8, 0)).normalize(), 0.22 + age * 0.22, false, roll);
  }
  // Dead fans folded down against the trunk below the green ones, over the skirt.
  for (let i = 0; i < 9; i++) {
    const az = (i / 9) * Math.PI * 2 + r() * 0.3;
    const out = new Vector3(Math.cos(az), 0, Math.sin(az));
    const at = crown.clone().addScaledVector(out, 0.2).add(new Vector3(0, -0.3 - r() * 0.3, 0));
    const dir = out.clone().multiplyScalar(0.3).add(new Vector3(0, -1, 0)).normalize();
    fan(leaves, at, dir, 0.8, new Color(0.62, 0.52, 0.4).multiplyScalar(0.8 + r() * 0.3), 1.5, 0.2, out, -0.05);
  }
  return { wood: wood.geometry(), leaves: leaves.geometry(), height: height + 2.4, radius: LOOK.washingtonia.radius };
}

// --- Branching trees ---------------------------------------------------------------------------

interface BranchSpec {
  height: number;
  /** Trunk radius at the foot and where the crown starts, as a share of the height. */
  foot: number;
  crownFrom: number;
  /** Limbs off the trunk, branches per limb, and how steeply they climb (radians from level). */
  limbs: number;
  branches: number;
  climb: number;
  /** How the twigs hang: 0 stiff, 1 weeping like a birch. */
  weep: number;
  /** Twig or leaf cards per branch, their size, and which atlas quarter. */
  cards: number;
  card: number;
  rect: Rect;
  /** Lean and wander of the trunk, for olives. */
  gnarl: number;
  /** Trunk splits into this many stems near the ground (olives). */
  stems: number;
  /** Limb length as a share of the usual: narrow crowns (birch) under 1. */
  spread?: number;
  /** How deeply the trunk is fluted and twisted (an old olive's), 0 for a round one. */
  lobes?: number;
}

/**
 * A tree of trunk, limbs and branches as tubes, with twig or leaf cards at the branch ends.
 * Cards' normals point out from the crown's middle, so a crown shades as one mass.
 */
function branching(seed: number, o: BranchSpec, extra?: (leaves: Build, at: Vector3, dir: Vector3, r: () => number) => void): PlantShape {
  const r = seeded(seed * 2654435761 + 7);
  const h = o.height * (0.88 + r() * 0.24);
  const wood = new Build(h);
  const leaves = new Build(h);
  const centre = new Vector3(0, h * (o.crownFrom + 1) / 2, 0);
  const tint = new Color();
  const twigs = (at: Vector3, dir: Vector3, size: number): void => {
    for (let k = 0; k < o.cards; k++) {
      const p = at.clone().addScaledVector(dir, -r() * size * 1.5).add(new Vector3(r() - 0.5, r() - 0.5, r() - 0.5).multiplyScalar(size));
      // A twig card hangs from its top edge along the branch: drooping for weeping kinds.
      const hang = dir.clone().lerp(new Vector3(0, -1, 0), o.weep * (0.6 + r() * 0.4)).normalize();
      const flat = across(hang).applyAxisAngle(hang, r() * Math.PI);
      const n = p.clone().sub(centre).normalize().lerp(UP, 0.25).normalize();
      const s = o.card * (0.75 + r() * 0.5);
      tint.setRGB(0.85 + r() * 0.3, 0.85 + r() * 0.3, 0.85 + r() * 0.3);
      card(leaves, p.clone().addScaledVector(hang, s), flat.multiplyScalar(s * 0.6), hang.clone().multiplyScalar(-s), o.rect, tint, 0.7, n);
      if (extra) extra(leaves, p, hang, r);
    }
  };
  const limb = (from: Vector3, dir: Vector3, length: number, radius: number, depth: number, v0: number): void => {
    // Bend per metre: a trunk stays nearly straight, branches wander, twigs most.
    const wander = new Vector3(r() - 0.5, (r() - 0.5) * 0.3, r() - 0.5).multiplyScalar(depth === 2 ? 0.02 + o.gnarl * 0.12 : depth === 1 ? 0.12 + o.gnarl * 0.1 : 0.4);
    const gnarled = depth === 2 && (o.lobes ?? 0) > 0;
    const steps = depth === 0 ? 4 : gnarled ? 9 : 6;
    const path = curve(from, dir, length, steps, (t) => wander.clone().add(new Vector3(0, -o.weep * 0.4 * t * (depth === 0 ? 1.5 : 0.5), 0)));
    if (gnarled) {
      // An old olive's stem: fluted into twisting ridges and hollows, swollen at the foot.
      const lobes = o.lobes ?? 0;
      const ph = r() * 6.3;
      tube(wood, path, (t, a) => radius * (1 - t * 0.55) * (1 + lobes * (0.6 * Math.sin(3 * a + t * 6 + ph) + 0.35 * Math.sin(5 * a - t * 9 + ph * 2))) * (1 + Math.max(0, 0.2 - t) * 1.3), 12, 0.6, WHITE, 0.1, v0);
    } else tube(wood, path, (t) => radius * (1 - t * 0.65), depth === 0 ? 4 : 6, 0.6, WHITE, depth === 0 ? 0.3 : 0.1, v0);
    const end = path[path.length - 1];
    const tipDir = end.clone().sub(path[path.length - 2]).normalize();
    if (depth === 0) { twigs(end, tipDir, length * 0.5); return; }
    const kids = depth === 2 ? o.limbs : o.branches;
    for (let k = 0; k < kids; k++) {
      const t = depth === 2 ? 0.35 + (k / kids) * 0.6 : 0.3 + r() * 0.65;
      const at = path[Math.min(path.length - 1, Math.round(t * steps))];
      const az = k * 2.399 + r() * 0.8;
      const climb = o.climb + (r() - 0.5) * 0.4 + (depth === 1 ? 0.15 : 0);
      const d = new Vector3(Math.cos(az) * Math.cos(climb), Math.sin(climb), Math.sin(az) * Math.cos(climb)).lerp(dir, 0.25).normalize();
      limb(at, d, length * (depth === 2 ? 0.48 * (o.spread ?? 1) : 0.55) * (1 - t * 0.35) * (0.8 + r() * 0.4), radius * (depth === 2 ? 0.42 : 0.5), depth - 1, v0);
    }
    if (depth === 1) twigs(end, tipDir, length * 0.4);
  };
  // The trunk, and for olives two or three stems leaning out of one gnarled foot.
  for (let s = 0; s < o.stems; s++) {
    const az = (s / o.stems) * Math.PI * 2 + r();
    const lean = o.stems > 1 ? 0.25 + r() * 0.2 : (r() - 0.5) * 0.08;
    const dir = new Vector3(Math.cos(az) * Math.sin(lean), Math.cos(lean), Math.sin(az) * Math.sin(lean));
    limb(new Vector3(), dir, h * (o.stems > 1 ? 0.75 : 0.95), h * o.foot / Math.sqrt(o.stems), 2, s * 0.37);
  }
  return { wood: wood.geometry(), leaves: leaves.geometry(), height: h * 1.05, radius: LOOK[o.cards ? 'lime' : 'birch'].radius };
}

const olive = (seed: number): PlantShape => {
  const s = branching(seed, { height: 5.5, foot: 0.062, crownFrom: 0.35, limbs: 6, branches: 4, climb: 0.5, weep: 0.2, cards: 6, card: 0.62, rect: LEAF, gnarl: 0.9, stems: 2 + (seed % 2), lobes: 0.28 });
  return { ...s, radius: LOOK.olive.radius };
};
const birch = (seed: number): PlantShape => {
  const s = branching(seed, { height: 13, foot: 0.014, crownFrom: 0.3, limbs: 10, branches: 5, climb: 0.85, weep: 0.9, cards: 5, card: 1.0, rect: LEAF, gnarl: 0, stems: 1, spread: 0.65 });
  return { ...s, radius: LOOK.birch.radius };
};
const lime = (seed: number): PlantShape => {
  const s = branching(seed, { height: 14, foot: 0.03, crownFrom: 0.22, limbs: 12, branches: 6, climb: 0.75, weep: 0.15, cards: 5, card: 1.3, rect: LEAF, gnarl: 0.1, stems: 1 });
  return { ...s, radius: LOOK.lime.radius };
};

/**
 * Scots pine under snow: a tall straight trunk, orange high up, with level branches only in its
 * upper third ending in clumps of needles, and snow lying on each clump.
 */
function snowPine(seed: number): PlantShape {
  const r = seeded(seed * 97 + 13);
  const h = 13 + r() * 4;
  const wood = new Build(h);
  const leaves = new Build(h);
  const trunkPath = curve(new Vector3(), new Vector3((r() - 0.5) * 0.04, 1, (r() - 0.5) * 0.04), h, 12, () => new Vector3((r() - 0.5) * 0.02, 0, (r() - 0.5) * 0.02));
  tube(wood, trunkPath, (t) => 0.24 * (1 - t * 0.85), 10, 0.9);
  const tint = new Color();
  const centre = new Vector3(0, h * 0.78, 0);
  const whorls = 13;
  for (let w = 0; w < whorls; w++) {
    const t = 0.45 + (w / whorls) * 0.53 + (r() - 0.5) * 0.03;
    const at = trunkPath[0].clone().lerp(trunkPath[trunkPath.length - 1], t);
    // Longest branches low in the crown; the top of an old pine is flat-ish, not a spike.
    const reach = Math.sin((1 - t) / 0.55 * Math.PI * 0.6) * 3.2 + 0.4;
    const n = 4 + Math.floor(r() * 3);
    for (let k = 0; k < n; k++) {
      const az = (k / n) * Math.PI * 2 + w * 1.1 + r() * 0.5;
      const climb = -0.05 + r() * 0.25 - (1 - t) * 0.1;
      const d = new Vector3(Math.cos(az) * Math.cos(climb), Math.sin(climb), Math.sin(az) * Math.cos(climb));
      const path = curve(at, d, reach * (0.6 + r() * 0.6), 5, () => new Vector3((r() - 0.5) * 0.2, -0.05 + (r() - 0.3) * 0.12, (r() - 0.5) * 0.2));
      tube(wood, path, (s) => 0.06 * (1 - s * 0.8) * (0.5 + reach / 8), 4, 0.5, WHITE, 0.2);
      // Needle clumps along the outer half of the branch, each a level plate with snow on it.
      for (let c = 1; c < path.length; c++) {
        const p = path[c];
        const size = 0.45 + r() * 0.4;
        const out = p.clone().sub(centre).normalize().lerp(UP, 0.3).normalize();
        const flat = d.clone().applyAxisAngle(UP, (r() - 0.5) * 0.9);
        const side = new Vector3().crossVectors(UP, flat).normalize().applyAxisAngle(flat, (r() - 0.5) * 0.6);
        tint.setRGB(0.8 + r() * 0.3, 0.8 + r() * 0.3, 0.8 + r() * 0.3);
        // Two crossed plates make a clump with depth; snow lies on the upper one.
        card(leaves, p, flat.clone().multiplyScalar(size), side.clone().multiplyScalar(size * 0.8).add(new Vector3(0, 0.12, 0)), LEAF, tint, 0.4, out);
        card(leaves, p.clone().add(new Vector3(0, -0.08, 0)), flat.clone().multiplyScalar(size * 0.9), new Vector3(0, size * 0.45, 0), LEAF, tint.clone().multiplyScalar(0.8), 0.4, out);
        // Snow in a low ridge along the clump: two cards leaning together, so it shows from the side too.
        for (const tilt of [-0.4, 0.4]) {
          const slope = side.clone().applyAxisAngle(flat, tilt).multiplyScalar(size * 0.45);
          card(leaves, p.clone().add(new Vector3(0, 0.09, 0)).addScaledVector(slope, 0.9), flat.clone().multiplyScalar(size * 0.85), slope, SECOND, new Color(1, 1, 1), 0.3, UP);
        }
      }
    }
  }
  // The leader: a last tuft at the very top.
  const tip = trunkPath[trunkPath.length - 1];
  card(leaves, tip, new Vector3(0.5, 0, 0), new Vector3(0, 0.5, 0), LEAF, WHITE, 0.3, UP);
  card(leaves, tip, new Vector3(0, 0, 0.5), new Vector3(0, 0.5, 0), LEAF, WHITE, 0.3, UP);
  return { wood: wood.geometry(), leaves: leaves.geometry(), height: h + 0.5, radius: LOOK['snow-pine'].radius };
}

/** A tree of a kind, built from a seed: the same seed always gives the same tree. No textures: safe in node. */
export function plant(kind: PlantKind, seed: number): PlantShape {
  const s = ((): PlantShape => {
    switch (kind) {
      case 'date-palm': {
        const m = datePalm(seed, true);
        return { ...datePalm(seed), mid: { wood: m.wood, leaves: m.leaves } };
      }
      case 'doum-palm': return doumPalm(seed);
      case 'washingtonia': return washingtonia(seed);
      case 'olive': return olive(seed);
      case 'birch': return birch(seed);
      case 'lime': return lime(seed);
      case 'snow-pine': return snowPine(seed);
    }
  })();
  // Height and reach as built, not as planned: the far card is cut to them.
  let height = 0;
  let radius = 0;
  for (const g of [s.wood, s.leaves]) {
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      height = Math.max(height, p.getY(i));
      radius = Math.max(radius, Math.hypot(p.getX(i), p.getZ(i)));
    }
  }
  return { ...s, height, radius };
}

// ---------------------------------------------------------------------------------------------
// Textures: painted on canvases, once per grove.
// ---------------------------------------------------------------------------------------------

/**
 * One kind's leaf atlas (see LEAF, SECOND, SOLID, FAN): painted white-to-green so the material
 * colour and the vertex colours tint it.
 */
function atlas(kind: PlantKind): CanvasTexture {
  const S = 1024;
  const H = S / 2;
  const r = seeded(kind.length * 131 + kind.charCodeAt(0));
  const t = painted(S, S, (c) => {
    c.clearRect(0, 0, S, S);
    // Canvas y runs down; the atlas v runs up. Quarter origins in canvas pixels:
    const leafAt = [0, 0];
    const secondAt = [H, 0];
    const fanAt = [H, H];
    // The plain square for fruit and stalks.
    c.fillStyle = '#ffffff';
    c.fillRect(0, H, H, H);
    const pinnate = (ox: number, oy: number, hue: number, sat: number, light: number, ragged: number, fold: number): void => {
      // The midrib runs up the left edge, the frond's tip at the top. The quarter is stretched
      // about ten times along the frond (a 4 m frond in 512 pixels, half a metre of leaflet
      // across them), so a leaflet that leaves the rib at forty degrees and is half a metre
      // long climbs only some fifty pixels while it crosses the whole width, and one 2.5 cm wide
      // is three pixels thick. About ninety a side, close as on a real frond.
      const n = 92;
      for (let i = 0; i < n; i++) {
        if (r() < ragged) continue;
        const y = oy + H - 4 - ((i + r() * 0.6) / n) * (H - 8);
        const len = (H - 10) * (0.82 + r() * 0.18);
        const rise = (38 + r() * 26) * (1 + fold * 2.5);
        const thick = 2.6 + r() * 1.4;
        const x0 = ox + 5;
        c.fillStyle = `hsl(${hue + (r() - 0.5) * 12}, ${sat + (r() - 0.5) * 8}%, ${light + (r() - 0.5) * 12}%)`;
        c.beginPath();
        c.moveTo(x0, y + thick / 2);
        // A leaflet arches a little: out from the rib, then on toward the tip.
        c.quadraticCurveTo(x0 + len * 0.45, y - rise * 0.25 + thick * 0.4, x0 + len, y - rise);
        c.quadraticCurveTo(x0 + len * 0.45, y - rise * 0.25 - thick * 0.6, x0, y - thick / 2);
        c.closePath();
        c.fill();
        // A paler fold along each leaflet.
        c.strokeStyle = `hsla(${hue}, ${sat}%, ${light + 16}%, 0.35)`;
        c.lineWidth = 0.8;
        c.beginPath();
        c.moveTo(x0, y);
        c.quadraticCurveTo(x0 + len * 0.45, y - rise * 0.25, x0 + len * 0.9, y - rise * 0.9);
        c.stroke();
      }
      c.fillStyle = `hsl(${hue - 25}, ${sat + 5}%, ${light + 14}%)`;
      c.fillRect(ox, oy, 6, H);
    };
    const sprig = (ox: number, oy: number, leafy: (x: number, y: number, a: number) => void, line: string, width: number): void => {
      const twig = (x: number, y: number, a: number, len: number, depth: number): void => {
        const steps = 8;
        for (let i = 0; i < steps; i++) {
          a += (r() - 0.5) * 0.3;
          const nx = x + Math.cos(a) * (len / steps);
          const ny = y + Math.sin(a) * (len / steps);
          c.strokeStyle = line;
          c.lineWidth = width * (depth + 1) * (1 - i / steps * 0.6);
          c.beginPath();
          c.moveTo(x, y);
          c.lineTo(nx, ny);
          c.stroke();
          x = nx;
          y = ny;
          if (depth > 0 && r() < 0.5) twig(x, y, a + (r() < 0.5 ? -1 : 1) * (0.5 + r() * 0.5), len * 0.45, depth - 1);
          leafy(x, y, a);
        }
      };
      // The card hangs from the top edge: twigs grow from the top middle downward.
      twig(ox + H / 2, oy + 8, Math.PI / 2 + (r() - 0.5) * 0.3, H * 0.9, 2);
      twig(ox + H / 2, oy + 8, Math.PI / 2 - 0.6, H * 0.7, 2);
      twig(ox + H / 2, oy + 8, Math.PI / 2 + 0.6, H * 0.7, 2);
    };
    const fanLeaf = (ox: number, oy: number, hue: number, sat: number, light: number): void => {
      // A full round fan from the middle of the bottom edge, its segments splitting into
      // drooping points at the rim.
      const cx = ox + H / 2;
      const cy = oy + H - 2;
      const segs = 40;
      for (let i = 0; i < segs; i++) {
        const a0 = Math.PI + (i / segs) * Math.PI;
        const a1 = Math.PI + ((i + 1) / segs) * Math.PI;
        const rr = H * (0.46 + r() * 0.04);
        const split = rr * (0.72 + r() * 0.1);
        c.fillStyle = `hsl(${hue + (r() - 0.5) * 8}, ${sat}%, ${light + (i % 2 ? 6 : -4)}%)`;
        c.beginPath();
        c.moveTo(cx, cy);
        c.lineTo(cx + Math.cos(a0) * split, cy + Math.sin(a0) * split);
        c.lineTo(cx + Math.cos((a0 + a1) / 2) * rr, cy + Math.sin((a0 + a1) / 2) * rr);
        c.lineTo(cx + Math.cos(a1) * split, cy + Math.sin(a1) * split);
        c.closePath();
        c.fill();
      }
    };
    const deepFan = (ox: number, oy: number, hue: number, sat: number, light: number): void => {
      // A Washingtonia's fan: split halfway in to some fifty stiff segments, each narrowing to
      // a point with a gap to the next, the outer ones hanging; a pale rib down each.
      const cx = ox + H / 2;
      const cy = oy + H - 2;
      const segs = 52;
      for (let i = 0; i < segs; i++) {
        const a0 = Math.PI + (i / segs) * Math.PI;
        const a1 = Math.PI + ((i + 1) / segs) * Math.PI;
        const am = (a0 + a1) / 2;
        const rr = H * (0.44 + r() * 0.055);
        const split = rr * (0.45 + r() * 0.12);
        const pinch = (a1 - a0) * 0.18;
        const l = light + (i % 2 ? 5 : -3) + (r() - 0.5) * 6;
        c.fillStyle = `hsl(${hue + (r() - 0.5) * 8}, ${sat}%, ${l}%)`;
        c.beginPath();
        c.moveTo(cx, cy);
        c.lineTo(cx + Math.cos(a0) * split, cy + Math.sin(a0) * split);
        c.lineTo(cx + Math.cos(a0 + pinch) * split * 1.15, cy + Math.sin(a0 + pinch) * split * 1.15);
        c.lineTo(cx + Math.cos(am) * rr, cy + Math.sin(am) * rr);
        c.lineTo(cx + Math.cos(a1 - pinch) * split * 1.15, cy + Math.sin(a1 - pinch) * split * 1.15);
        c.lineTo(cx + Math.cos(a1) * split, cy + Math.sin(a1) * split);
        c.closePath();
        c.fill();
        c.strokeStyle = `hsla(${hue - 10}, ${sat}%, ${l + 14}%, 0.5)`;
        c.lineWidth = 1;
        c.beginPath();
        c.moveTo(cx, cy);
        c.lineTo(cx + Math.cos(am) * rr * 0.97, cy + Math.sin(am) * rr * 0.97);
        c.stroke();
        // A loose thread or two at the tip.
        if (r() < 0.5) {
          c.strokeStyle = `hsla(${hue - 30}, ${sat - 10}%, ${l + 10}%, 0.8)`;
          c.beginPath();
          c.moveTo(cx + Math.cos(am) * rr * 0.9, cy + Math.sin(am) * rr * 0.9);
          c.lineTo(cx + Math.cos(am + 0.03) * H * 0.495, cy + Math.sin(am + 0.03) * H * 0.495);
          c.stroke();
        }
      }
    };
    if (kind === 'date-palm') {
      // Living fronds: the date palm's grey, glaucous green.
      pinnate(leafAt[0], leafAt[1], 88, 30, 32, 0.03, 0);
      // Dead fronds: dry straw brown, leaflets broken and folded down onto the rib.
      pinnate(secondAt[0], secondAt[1], 32, 32, 44, 0.3, 0.45);
    } else if (kind === 'doum-palm' || kind === 'washingtonia') {
      // Washingtonia leaves are a fresh bright green; the doum's a duller grey-green.
      if (kind === 'washingtonia') deepFan(fanAt[0], fanAt[1], 102, 34, 30); else fanLeaf(fanAt[0], fanAt[1], 85, 28, 55);
      // Dead thatch for the petticoat: hanging brown strands.
      for (let i = 0; i < 380; i++) {
        const x = secondAt[0] + r() * H;
        c.strokeStyle = `hsl(${28 + r() * 10}, ${25 + r() * 15}%, ${30 + r() * 25}%)`;
        c.lineWidth = 4 + r() * 6;
        c.beginPath();
        c.moveTo(x, secondAt[1]);
        c.lineTo(x + (r() - 0.5) * 20, secondAt[1] + H * (0.7 + r() * 0.3));
        c.stroke();
      }
    } else if (kind === 'olive') {
      sprig(leafAt[0], leafAt[1], (x, y, a) => {
        for (const s of [-1, 1]) {
          if (r() < 0.25) continue;
          c.save();
          c.translate(x, y);
          c.rotate(a + s * (0.5 + r() * 0.4));
          // Narrow olive leaves: grey-green above, silver below; the wind shows both.
          // (Not white: the silver is a grey-green sheen, and only a third of the leaves show it.)
          c.fillStyle = r() < 0.32 ? `hsl(${72 + r() * 8}, 8%, ${58 + r() * 8}%)` : `hsl(${78 + r() * 10}, 12%, ${40 + r() * 10}%)`;
          c.beginPath();
          c.ellipse(16, 0, 18, 4, 0, 0, Math.PI * 2);
          c.fill();
          c.restore();
        }
        if (r() < 0.04) { c.fillStyle = '#3a3a2a'; c.beginPath(); c.arc(x, y + 6, 5, 0, 7); c.fill(); }
      }, '#5b5446', 1.4);
    } else if (kind === 'birch' || kind === 'lime') {
      // Bare winter twigs: fine, dark, many; birch twigs thinner and purplish.
      sprig(leafAt[0], leafAt[1], (x, y, a) => {
        if (r() < 0.5) return;
        c.strokeStyle = kind === 'birch' ? '#4b3a3a' : '#3d3328';
        c.lineWidth = 1.2;
        c.beginPath();
        c.moveTo(x, y);
        c.lineTo(x + Math.cos(a + (r() - 0.5) * 1.5) * 26, y + Math.sin(a + (r() - 0.5) * 1.5) * 26);
        c.stroke();
      }, kind === 'birch' ? '#4b3a3a' : '#3d3328', 1.1);
    } else {
      // A pine clump seen from anywhere: tufts of needles radiating from twigs.
      for (let k = 0; k < 70; k++) {
        const x = leafAt[0] + H * (0.15 + r() * 0.7);
        const y = leafAt[1] + H * (0.15 + r() * 0.7);
        for (let i = 0; i < 26; i++) {
          const a = r() * Math.PI * 2;
          const len = 18 + r() * 28;
          c.strokeStyle = `hsl(${110 + r() * 25}, ${22 + r() * 12}%, ${22 + r() * 16}%)`;
          c.lineWidth = 2.2;
          c.beginPath();
          c.moveTo(x, y);
          c.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len);
          c.stroke();
        }
      }
      // Snow: soft lumpy white with blue shadow underneath.
      for (let k = 0; k < 60; k++) {
        const x = secondAt[0] + H * (0.12 + r() * 0.76);
        const y = secondAt[1] + H * (0.2 + r() * 0.6);
        const rr = 20 + r() * 40;
        const g = c.createRadialGradient(x, y - rr * 0.3, rr * 0.1, x, y, rr);
        g.addColorStop(0, '#ffffff');
        g.addColorStop(0.75, '#e6ecf4');
        g.addColorStop(1, 'rgba(200, 212, 230, 0)');
        c.fillStyle = g;
        c.beginPath();
        c.arc(x, y, rr, 0, Math.PI * 2);
        c.fill();
      }
    }
  });
  t.premultiplyAlpha = false;
  return t;
}

/**
 * A date palm's trunk, one metre of it: the cut bases of old fronds ("boots") in staggered rows,
 * each a wedge whose cut face is a pale rough ledge at the top, tapering down into the trunk,
 * with dark fibrous gaps between; every boot a little different in size, place and shade.
 * `height` paints the same boots as a height map instead (ledges high, gaps low), for the bump.
 */
function bootsPaint(c: CanvasRenderingContext2D, S: number, r: () => number, height: boolean): void {
  const cols = 8;
  const rows = 8;
  const W = S / cols;
  const H = S / rows;
  c.fillStyle = height ? '#000000' : '#4a3f35';
  c.fillRect(0, 0, S, S);
  // Fibre in the gaps: short hairs hanging down.
  for (let i = 0; i < 900; i++) {
    const x = r() * S;
    const y = r() * S;
    const l = r();
    c.strokeStyle = height ? `rgba(90, 90, 90, ${0.3 + l * 0.4})` : `rgba(${l < 0.5 ? '78, 62, 46' : '112, 98, 80'}, ${0.4 + r() * 0.4})`;
    c.lineWidth = 1 + r();
    c.beginPath();
    c.moveTo(x, y);
    c.lineTo(x + (r() - 0.5) * 5, y + 4 + r() * 9);
    c.stroke();
  }
  const wrap = (fn: (dx: number, dy: number) => void): void => { for (const dx of [0, -S, S]) for (const dy of [0, -S, S]) fn(dx, dy); };
  // Top rows first, so each row's ledge lies over the tips of the row above it.
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const x = ((i + (j % 2) * 0.5 + (r() - 0.5) * 0.3) / cols) * S;
    const y = ((j + (r() - 0.5) * 0.35) / rows) * S;
    const w = W * (0.4 + r() * 0.22);
    const h = H * (0.9 + r() * 0.5);
    const tone = 0.78 + r() * 0.4;
    const tilt = (r() - 0.5) * 0.3;
    // Some have worn away to fibre.
    const gone = r() < 0.08;
    // A ragged outline: the cut edge across the top, the sides drawn in to a blunt, torn foot.
    const edge = Array.from({ length: 14 }, () => 0.75 + r() * 0.5);
    const lean = (r() - 0.5) * 0.3;
    const strands = Array.from({ length: 12 }, () => [r(), r(), r(), r()]);
    wrap((dx, dy) => {
      if (gone) return;
      const cx = x + dx;
      const cy = y + dy;
      c.beginPath();
      for (let k = 0; k <= 13; k++) {
        const a = (k / 13) * Math.PI * 2;
        // Wide and flat over the top (the cut), deeper below.
        const ry = Math.sin(a) > 0 ? h * 0.75 : H * 0.18;
        const px = cx + Math.cos(a) * w * edge[k] + (Math.sin(a) > 0 ? lean * w * Math.sin(a) : 0);
        const py = cy + Math.sin(a) * ry * edge[(k + 3) % 14] + Math.cos(a) * w * tilt;
        if (k === 0) c.moveTo(px, py); else c.lineTo(px, py);
      }
      c.closePath();
      const g = c.createLinearGradient(0, cy - H * 0.18, 0, cy + h * 0.75);
      if (height) {
        g.addColorStop(0, '#f0f0f0');
        g.addColorStop(0.3, '#b0b0b0');
        g.addColorStop(1, '#303030');
      } else {
        const v = (k: number): string => `rgb(${Math.round(k * 168 * tone)}, ${Math.round(k * 160 * tone)}, ${Math.round(k * 148 * tone)})`;
        g.addColorStop(0, v(1));
        g.addColorStop(0.3, v(0.8));
        g.addColorStop(1, v(0.52));
      }
      c.fillStyle = g;
      c.fill();
      if (!height) {
        // Fibres run down the boot.
        for (const [a1, a2, a3, a4] of strands) {
          const fx = cx + (a1 - 0.5) * w * 1.6;
          c.strokeStyle = `rgba(${a3 < 0.55 ? '62, 52, 42' : '196, 186, 170'}, ${0.15 + a4 * 0.3})`;
          c.lineWidth = 1;
          c.beginPath();
          c.moveTo(fx, cy - 2);
          c.lineTo(fx + (a2 - 0.5) * 4, cy + h * (0.3 + a2 * 0.45));
          c.stroke();
        }
      }
    });
  }
  // Weather over all of it: blotches of grey and of darker brown, and loose hairs.
  if (!height) {
    for (let i = 0; i < 140; i++) {
      const x = r() * S;
      const y = r() * S;
      const rr = 6 + r() * 26;
      wrap((dx, dy) => {
        c.fillStyle = r() < 0.5 ? `rgba(150, 148, 142, ${0.08 + r() * 0.12})` : `rgba(60, 48, 36, ${0.08 + r() * 0.12})`;
        c.beginPath();
        c.ellipse(x + dx, y + dy, rr, rr * 0.6, 0, 0, Math.PI * 2);
        c.fill();
      });
    }
    for (let i = 0; i < 500; i++) {
      const x = r() * S;
      const y = r() * S;
      c.strokeStyle = `rgba(${r() < 0.5 ? '55, 45, 35' : '170, 160, 145'}, ${0.15 + r() * 0.25})`;
      c.lineWidth = 0.8;
      c.beginPath();
      c.moveTo(x, y);
      c.lineTo(x + (r() - 0.5) * 8, y + 3 + r() * 12);
      c.stroke();
    }
  }
}

/** A height map for a bark whose relief its colour does not show well (date palm boots); null for the rest. */
function barkBump(kind: PlantKind): CanvasTexture | null {
  if (LOOK[kind].bark.pattern !== 'boots') return null;
  const r = seeded(kind.length * 17 + 5);
  const t = painted(512, 512, (c) => bootsPaint(c, 512, r, true));
  t.wrapS = t.wrapT = RepeatWrapping;
  t.colorSpace = NoColorSpace;
  return t;
}

/** Bark in metres: one repeat of the trunk's pattern, tiling round and up. */
function barkMap(kind: PlantKind): CanvasTexture {
  const { base, pattern } = LOOK[kind].bark;
  const r = seeded(kind.length * 17 + 5);
  const S = pattern === 'boots' ? 512 : 256;
  const t = painted(S, S, (c) => {
    c.fillStyle = base;
    c.fillRect(0, 0, S, S);
    const wrap = (fn: (dx: number, dy: number) => void): void => { for (const dx of [0, -S, S]) for (const dy of [0, -S, S]) fn(dx, dy); };
    if (pattern === 'boots') {
      bootsPaint(c, S, r, false);
    } else if (pattern === 'rings') {
      // Fan palms: close rings of old leaf scars, grey and weathered.
      for (let j = 0; j < 14; j++) {
        const y = (j / 14) * S + (r() - 0.5) * 4;
        c.fillStyle = `rgba(50, 44, 38, ${0.35 + r() * 0.25})`;
        c.fillRect(0, y, S, 3 + r() * 3);
        c.fillStyle = 'rgba(200, 190, 175, 0.25)';
        c.fillRect(0, y + 5, S, 2);
      }
      for (let i = 0; i < 300; i++) { c.fillStyle = `rgba(${r() < 0.5 ? '60,55,48' : '180,170,155'}, 0.2)`; c.fillRect(r() * S, r() * S, 1 + r() * 3, 4 + r() * 12); }
    } else if (pattern === 'birch') {
      for (let i = 0; i < 90; i++) {
        const x = r() * S;
        const y = r() * S;
        const w = 10 + r() * 40;
        wrap((dx, dy) => { c.fillStyle = `rgba(30, 26, 24, ${0.4 + r() * 0.5})`; c.fillRect(x + dx, y + dy, w, 1.5 + r() * 4); });
      }
      for (let i = 0; i < 40; i++) { c.fillStyle = 'rgba(160, 140, 120, 0.25)'; c.fillRect(r() * S, r() * S, 20 + r() * 40, 2); }
    } else if (pattern === 'pine') {
      // Scots pine: grey-brown plates low, thin flaking orange high (the material colour lifts it).
      for (let i = 0; i < 160; i++) {
        const x = r() * S;
        const y = r() * S;
        wrap((dx, dy) => {
          c.fillStyle = r() < 0.5 ? 'rgba(60, 40, 28, 0.5)' : 'rgba(190, 120, 70, 0.35)';
          c.fillRect(x + dx, y + dy, 14 + r() * 22, 8 + r() * 18);
        });
      }
    } else {
      // Deep fissures running up the trunk.
      for (let i = 0; i < 260; i++) {
        const x = r() * S;
        const y = r() * S;
        wrap((dx, dy) => {
          c.fillStyle = r() < 0.6 ? `rgba(25, 22, 18, ${0.3 + r() * 0.4})` : `rgba(170, 160, 145, ${0.15 + r() * 0.2})`;
          c.fillRect(x + dx, y + dy, 2 + r() * 4, 14 + r() * 50);
        });
      }
    }
  });
  t.wrapS = t.wrapT = RepeatWrapping;
  return t;
}

/** Where a far card's picture puts a point of the tree, and how big the card is: the same numbers for its colour and its normals. */
function cardFrame(shape: PlantShape): { W: number; H: number; half: number; sx: number; sy: number } {
  const W = 256;
  const H = 512;
  const half = Math.max(shape.radius * 1.25, 1);
  return { W, H, half, sx: W / (half * 2), sy: H / (shape.height * 1.05) };
}

/**
 * Every triangle of a tree, farthest first, as the card draws it: side-on, x across and y up,
 * the eye toward -z. Painting in this order leaves in front over leaves behind, as the eye sees them.
 */
function cardTriangles(shape: PlantShape): { g: BufferGeometry; wood: boolean; a: number; b: number; c: number; z: number }[] {
  const out: { g: BufferGeometry; wood: boolean; a: number; b: number; c: number; z: number }[] = [];
  for (const [g, wood] of [[shape.wood, true], [shape.leaves, false]] as const) {
    const p = g.attributes.position;
    const idx = g.index!;
    for (let i = 0; i < idx.count; i += 3) {
      const [a, b, c] = [idx.getX(i), idx.getX(i + 1), idx.getX(i + 2)];
      out.push({ g, wood, a, b, c, z: (p.getZ(a) + p.getZ(b) + p.getZ(c)) / 3 });
    }
  }
  return out.sort((x, y) => y.z - x.z);
}

/** Whether a leaf triangle's texture coordinates fall in the atlas's plain square (fruit, stalks), which only vertex colour tints. */
const inSolid = (u: number, v: number): boolean => u < 0.5 && v < 0.5;

/**
 * A far card of a kind: the very tree drawn side-on into a canvas, every leaf with the atlas the
 * near tree wears mapped onto it, fruit and stalks in their own colours, the trunk in its bark
 * colour as the near tree's material tints it. So far off it is the same colour, shape and
 * brightness as close to; the light on it comes from `cardNormals`. Its foot is the middle of the bottom edge.
 */
function cardMap(kind: PlantKind, shape: PlantShape, leafAtlas: CanvasTexture): CanvasTexture {
  const { W, H, sx, sy } = cardFrame(shape);
  const image = leafAtlas.image as HTMLCanvasElement;
  const bark = new Color(LOOK[kind].bark.base).multiply(new Color(BARK_TINT[kind]));
  // Inside a crown the leaves lie in each other's shade, as the near tree's shadows show: the
  // deeper a leaf sits, and the more it faces down, the darker the card paints it.
  const lp = shape.leaves.attributes.position;
  let lo = Infinity;
  let hi = -Infinity;
  for (let i = 0; i < lp.count; i++) { lo = Math.min(lo, lp.getY(i)); hi = Math.max(hi, lp.getY(i)); }
  const mid = new Vector3(0, (lo + hi) / 2, 0);
  const reach = Math.max(shape.radius, (hi - lo) / 2, 0.5);
  const at = new Vector3();
  const shade = (g: BufferGeometry, a: number, b: number, d: number): number => {
    const p = g.attributes.position;
    const n = g.attributes.normal;
    at.set((p.getX(a) + p.getX(b) + p.getX(d)) / 3, (p.getY(a) + p.getY(b) + p.getY(d)) / 3, (p.getZ(a) + p.getZ(b) + p.getZ(d)) / 3);
    const out = Math.min(1, at.distanceTo(mid) / reach);
    const down = Math.max(0, -(n.getY(a) + n.getY(b) + n.getY(d)) / 3);
    return (0.6 + 0.4 * out * out) * (1 - 0.25 * down);
  };
  const t = painted(W, H, (c) => {
    c.clearRect(0, 0, W, H);
    const px = (g: BufferGeometry, i: number): number => W / 2 + g.attributes.position.getX(i) * sx;
    const py = (g: BufferGeometry, i: number): number => H - g.attributes.position.getY(i) * sy;
    for (const { g, wood, a, b, c: d } of cardTriangles(shape)) {
      const uv = g.attributes.uv;
      const col = g.attributes.color;
      const flat = (colour: Color): void => {
        c.fillStyle = `#${colour.getHexString()}`;
        c.beginPath();
        c.moveTo(px(g, a), py(g, a));
        c.lineTo(px(g, b), py(g, b));
        c.lineTo(px(g, d), py(g, d));
        c.closePath();
        c.fill();
      };
      // Bark is darker than its base colour by its pattern's fissures and plates.
      if (wood) { flat(bark.clone().multiplyScalar(col.getX(a) * 0.72)); continue; }
      // Bare twigs read dark against the sky, as the near tree's do.
      const dim = kind === 'birch' || kind === 'lime' ? 0.55 : shade(g, a, b, d);
      if (BARE.includes(kind)) {
        // A twig card squeezed into a few pixels would smear into a blob: draw its twigs as a few
        // hair-fine strokes instead, so far off the crown is a lace with the sky through it.
        // Once per card (its first triangle), from the edge it hangs by.
        if (b !== a + 1) continue;
        const ax = px(g, a), ay = py(g, a), bx = px(g, b), by = py(g, b), dx = px(g, d), dy = py(g, d);
        c.strokeStyle = kind === 'birch' ? 'rgba(74, 58, 60, 0.7)' : 'rgba(58, 50, 42, 0.7)';
        c.lineWidth = 0.6;
        c.beginPath();
        for (const [f, k] of [[0.6, 0.9], [0.15, 0.6]]) {
          const tx = bx + (dx - bx) * f;
          const ty = by + (dy - by) * f;
          c.moveTo(ax, ay);
          c.lineTo(ax + (tx - ax) * k, ay + (ty - ay) * k);
        }
        c.stroke();
        continue;
      }
      if (inSolid(uv.getX(a), uv.getY(a))) { flat(new Color(col.getX(a), col.getY(a), col.getZ(a)).multiplyScalar(dim)); continue; }
      // The atlas laid on the triangle: one affine map per triangle, clipped to it.
      const u = (i: number): number => uv.getX(i) * image.width;
      const v = (i: number): number => (1 - uv.getY(i)) * image.height;
      const x = (i: number): number => px(g, i);
      const y = (i: number): number => py(g, i);
      const den = u(a) * (v(b) - v(d)) + u(b) * (v(d) - v(a)) + u(d) * (v(a) - v(b));
      if (Math.abs(den) < 1e-6) continue;
      const m11 = (x(a) * (v(b) - v(d)) + x(b) * (v(d) - v(a)) + x(d) * (v(a) - v(b))) / den;
      const m12 = (y(a) * (v(b) - v(d)) + y(b) * (v(d) - v(a)) + y(d) * (v(a) - v(b))) / den;
      const m21 = (x(a) * (u(d) - u(b)) + x(b) * (u(a) - u(d)) + x(d) * (u(b) - u(a))) / den;
      const m22 = (y(a) * (u(d) - u(b)) + y(b) * (u(a) - u(d)) + y(d) * (u(b) - u(a))) / den;
      c.save();
      c.beginPath();
      c.moveTo(x(a), y(a));
      c.lineTo(x(b), y(b));
      c.lineTo(x(d), y(d));
      c.closePath();
      c.clip();
      c.setTransform(m11, m12, m21, m22, x(a) - m11 * u(a) - m21 * v(a), y(a) - m12 * u(a) - m22 * v(a));
      c.drawImage(image, 0, 0);
      // Its own shade (vertex colour) and its place in the crown, as a dimming of what was just laid.
      const k = Math.max(0, Math.min(1, dim * (col.getX(a) + col.getY(a) + col.getZ(a)) / 3));
      if (k < 0.995) {
        c.setTransform(1, 0, 0, 1, 0, 0);
        c.globalCompositeOperation = 'source-atop';
        c.fillStyle = `rgba(0, 0, 0, ${(1 - k).toFixed(3)})`;
        c.fillRect(0, 0, W, H);
      }
      c.restore();
    }
    solidify(c, W, H, BARE.includes(kind) ? 1.15 : 2.6);
  });
  t.premultiplyAlpha = false;
  return t;
}

/**
 * From far off the gaps between leaflets close up: what the canvas drew half covered (thin
 * leaflets squeezed into a few pixels) is made solid, what it barely touched is dropped, and the
 * empty pixels take the picture's mean colour, so smaller mips do not bleed black or stray
 * colours into the crown's edge.
 */
function solidify(c: CanvasRenderingContext2D, W: number, H: number, gain: number): void {
  const img = c.getImageData(0, 0, W, H);
  const d = img.data;
  let r = 0;
  let g = 0;
  let b = 0;
  let n = 0;
  for (let i = 0; i < d.length; i += 4) {
    const a = d[i + 3];
    if (a < 28) { d[i + 3] = 0; continue; }
    d[i + 3] = Math.min(255, Math.round(a * gain));
    r += d[i]; g += d[i + 1]; b += d[i + 2]; n++;
  }
  if (n) for (let i = 0; i < d.length; i += 4) if (d[i + 3] === 0) { d[i] = r / n; d[i + 1] = g / n; d[i + 2] = b / n; }
  c.putImageData(img, 0, 0);
}

/**
 * The card's normals, as a tangent-space normal map: each leaf and branch painted with the way
 * it faces, seen side-on, turned toward the eye. A card lit with it is bright on the sun's side
 * and shaded on the other, as the near crown is, from whichever side it is seen.
 */
function cardNormals(shape: PlantShape, bare = false): CanvasTexture {
  const { W, H, sx, sy } = cardFrame(shape);
  const n = new Vector3();
  const t = painted(W, H, (c) => {
    c.fillStyle = 'rgb(128, 128, 255)';
    c.fillRect(0, 0, W, H);
    for (const { g, wood, a, b, c: d } of cardTriangles(shape)) {
      // A bare crown's twigs are lit alike from every side: no crown to shade, no square patches
      // where twig cards were painted.
      if (bare && !wood) continue;
      const p = g.attributes.position;
      const nn = g.attributes.normal;
      n.set(nn.getX(a) + nn.getX(b) + nn.getX(d), nn.getY(a) + nn.getY(b) + nn.getY(d), nn.getZ(a) + nn.getZ(b) + nn.getZ(d));
      if (n.lengthSq() < 1e-8) continue;
      n.normalize();
      // Seen from -z: the picture's right is -x. Whatever faces away is mirrored toward the eye
      // (the card has only a front), and every leaf faces the eye a little.
      // Leaves facing away are seen from behind, in their own shade: the card's normals lean
      // toward the eye more than the crown's, and up less, so a crown with the sun behind it
      // does not light up white from leaves the eye cannot see the lit side of.
      const tx = -n.x * 0.6;
      const ty = n.y * 0.45;
      const tz = Math.abs(n.z) * 0.5 + 0.65;
      const l = Math.hypot(tx, ty, tz);
      c.fillStyle = `rgb(${Math.round((tx / l * 0.5 + 0.5) * 255)}, ${Math.round((ty / l * 0.5 + 0.5) * 255)}, ${Math.round((tz / l * 0.5 + 0.5) * 255)})`;
      c.beginPath();
      c.moveTo(W / 2 + p.getX(a) * sx, H - p.getY(a) * sy);
      c.lineTo(W / 2 + p.getX(b) * sx, H - p.getY(b) * sy);
      c.lineTo(W / 2 + p.getX(d) * sx, H - p.getY(d) * sy);
      c.closePath();
      c.fill();
    }
  });
  t.colorSpace = NoColorSpace;
  return t;
}

// ---------------------------------------------------------------------------------------------
// Materials: wind, see-through, and the cross-fade between whole trees and cards.
// ---------------------------------------------------------------------------------------------

/** Drawn from `uFrom` (fading in over the band below it) out to `uNear` (fading out over the band below it). */
const PALMS: readonly PlantKind[] = ['date-palm', 'doum-palm', 'washingtonia'];
/** Kinds with no leaves in winter: their crowns are mostly air, from near and far. */
const BARE: readonly PlantKind[] = ['birch', 'lime'];

interface Fade { uNear: { value: number }; uBand: { value: number }; uFrom: { value: number } }

/**
 * Leaves and wood: the tree leans in the wind with height, loose leaves flutter on top of
 * that, each tree on its own beat; leaves near the lens or across the line to the followed
 * head thin away; and the whole tree dithers out between `near - band` and `near`.
 */
function living(m: MeshStandardMaterial, kind: PlantKind, fade: Fade, leaves: boolean): MeshStandardMaterial {
  return patch(m, 'plant', `${kind}-${leaves ? 'l' : 'w'}-3`, (s) => {
    Object.assign(s.uniforms, { uTime: AIR.uTime, ...SEE_THROUGH, ...fade });
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 bend;\nuniform float uTime;\nvarying vec3 vPlantAt;\nvarying float vPlantFar;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        {
          vec3 base = vec3( 0.0 );
          #ifdef USE_INSTANCING
            base = instanceMatrix[3].xyz;
          #endif
          float ph = base.x * 0.37 + base.z * 0.23;
          float gust = 0.6 + 0.4 * sin( uTime * 0.31 + base.x * 0.02 );
          float lean = bend.x * bend.x * gust;
          transformed.x += sin( uTime * 0.8 + ph ) * 0.12 * lean;
          transformed.z += cos( uTime * 0.7 + ph ) * 0.09 * lean;
          // Leaves: quicker, smaller, out of step along the leaf.
          float f = bend.y * gust;
          transformed += vec3( sin( uTime * 2.6 + ph * 3.0 + position.y * 1.7 ), sin( uTime * 3.3 + position.x * 2.1 ) * 0.6, cos( uTime * 2.2 + position.z * 1.9 ) ) * 0.05 * f;
        }`)
      .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
        {
          vec4 at = vec4( transformed, 1.0 );
          #ifdef USE_INSTANCING
            at = instanceMatrix * at;
          #endif
          vPlantAt = ( modelMatrix * at ).xyz;
          vec3 foot = vec3( 0.0 );
          #ifdef USE_INSTANCING
            foot = instanceMatrix[3].xyz;
          #endif
          foot = ( modelMatrix * vec4( foot, 1.0 ) ).xyz;
          vPlantFar = length( foot.xz - cameraPosition.xz );
        }`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform float uNear, uBand, uFrom;\nvarying vec3 vPlantAt;\nvarying float vPlantFar;\n${SEE_THROUGH_GLSL}`)
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
        if ( smoothstep( uNear - uBand, uNear, vPlantFar ) > seeDither() ) discard;
        if ( smoothstep( uFrom - uBand, uFrom, vPlantFar ) <= seeDither() ) discard;
        if ( seeFade( vPlantAt, ${leaves ? '1.4, 2.6, 1.25' : '0.6, 1.4, 0.001'} ) > seeDither() ) discard;`);
    if (leaves) {
      s.fragmentShader = s.fragmentShader
        // Undo three's two-sided flip: a leaf shades as its part of the crown does, whichever side is seen.
        .replace('#include <normal_fragment_begin>', `#include <normal_fragment_begin>
          normal *= faceDirection;
          ${PALMS.includes(kind) || kind === 'olive' ? `{
            // Palm leaves are thick and waxy, not translucent: a frond on the far side of a crown,
            // facing away and seen from behind through the gaps, shows its shaded back. Lean the
            // crown's normal toward the side of the blade the eye sees, so leaves lit only from
            // behind do not glow white against the sky.
            // vViewPosition runs from the fragment to the eye.
            vec3 toEye = normalize( vViewPosition );
            vec3 seen = normalize( cross( dFdx( vViewPosition ), dFdy( vViewPosition ) ) );
            if ( dot( seen, toEye ) < 0.0 ) seen = -seen;
            normal = normalize( mix( normal, seen, 0.15 + 0.5 * smoothstep( 0.1, -0.5, dot( normal, toEye ) ) ) );
          }` : ''}`)
        // Far leaves keep their fullness: smaller mips average alpha into the gaps.
        .replace('#include <alphatest_fragment>', `#ifdef USE_MAP
          {
            vec2 texel = vMapUv * 1024.0;
            float lod = max( 0.5 * log2( max( dot( dFdx( texel ), dFdx( texel ) ), dot( dFdy( texel ), dFdy( texel ) ) ) ), 0.0 );
            diffuseColor.a *= 1.0 + lod * 0.3;
          }
          #endif
          #include <alphatest_fragment>`);
    }
  });
}

/**
 * Far cards: a quad that turns about its own upright axis to face the eye, drawn only beyond
 * `near - band`, fading in across the band. It sways a little at the top like the tree.
 */
function farCard(m: MeshStandardMaterial, kind: PlantKind, fade: Fade): MeshStandardMaterial {
  // Bare crowns are mostly air and must thin out with distance as the near twigs do; leafy ones keep their fullness.
  const boost = kind === 'birch' || kind === 'lime' ? 0.2 : 0.6;
  return patch(m, 'plant-card', `${kind}-4-boost=${boost.toFixed(2)}`, (s) => {
    Object.assign(s.uniforms, { uTime: AIR.uTime, ...fade });
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;\nvarying float vPlantFar;')
      .replace('#include <project_vertex>', `
        vec3 foot = vec3( 0.0 );
        float size = 1.0;
        #ifdef USE_INSTANCING
          foot = instanceMatrix[3].xyz;
          size = length( instanceMatrix[0].xyz );
        #endif
        foot = ( modelMatrix * vec4( foot, 1.0 ) ).xyz;
        vec3 toEye = cameraPosition - foot;
        toEye.y = 0.0;
        toEye = normalize( toEye + vec3( 1e-5, 0.0, 0.0 ) );
        vec3 right = normalize( cross( vec3( 0.0, 1.0, 0.0 ), toEye ) );
        float ph = foot.x * 0.37 + foot.z * 0.23;
        vec3 world = foot + right * ( position.x * size + sin( uTime * 0.8 + ph ) * 0.12 * position.y * position.y / 100.0 * size ) + vec3( 0.0, position.y * size, 0.0 );
        vPlantFar = length( foot.xz - cameraPosition.xz );
        vec4 mvPosition = viewMatrix * vec4( world, 1.0 );
        gl_Position = projectionMatrix * mvPosition;`)
      .replace('#include <defaultnormal_vertex>', `#include <defaultnormal_vertex>
        {
          vec3 f = vec3( 0.0 );
          #ifdef USE_INSTANCING
            f = instanceMatrix[3].xyz;
          #endif
          vec3 e = cameraPosition - ( modelMatrix * vec4( f, 1.0 ) ).xyz;
          e.y = 0.0;
          transformedNormal = normalize( ( viewMatrix * vec4( normalize( normalize( e + vec3( 1e-5, 0.0, 0.0 ) ) + vec3( 0.0, 0.45, 0.0 ) ), 0.0 ) ).xyz );
        }`)
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nworldPosition = vec4( world, 1.0 );');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uNear, uBand;\nvarying float vPlantFar;\nfloat cardBayer( vec2 a ) { a = floor( a ); return fract( dot( a, vec2( 0.5, a.y * 0.75 ) ) ); }\nfloat cardDither() { vec2 p = gl_FragCoord.xy; return cardBayer( 0.5 * p ) * 0.25 + cardBayer( p ) + 0.03125; }')
      .replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\nif ( smoothstep( uNear - uBand, uNear, vPlantFar ) <= cardDither() ) discard;')
      // As for the near leaves: smaller mips average the gaps into the alpha, so lift it with the
      // mip level and a far crown keeps its fullness instead of fraying to rags.
      .replace('#include <alphatest_fragment>', `#ifdef USE_MAP
        {
          vec2 texel = vMapUv * vec2( 256.0, 512.0 );
          float lod = max( 0.5 * log2( max( dot( dFdx( texel ), dFdx( texel ) ), dot( dFdy( texel ), dFdy( texel ) ) ) ), 0.0 );
          diffuseColor.a *= 1.0 + lod * ${boost.toFixed(2)};
        }
        #endif
        #include <alphatest_fragment>`);
  });
}

// ---------------------------------------------------------------------------------------------
// The grove.
// ---------------------------------------------------------------------------------------------

/** A stable number from a position, for trees placed without a seed. */
const hash = (x: number, z: number): number => Math.abs(Math.floor(Math.sin(x * 12.9898 + z * 78.233) * 43758.5453));

/** Material colours of a kind's whole-tree wood. Pine bark is orange high up: lifted by the tint. */
const BARK_TINT: Record<PlantKind, number> = { 'date-palm': 0xe4ded4, 'doum-palm': 0xc8c4bc, washingtonia: 0xc8bcae, olive: 0xd8d4ca, birch: 0xffffff, lime: 0xb0a898, 'snow-pine': 0xe0b090 };

/**
 * Trees at their spots, as one group. Call `update(eye)` when the eye moves. Textures and
 * materials go in `own`; geometry is freed with them.
 */
export function grove(spots: readonly PlantSpot[], own: Disposables, options: GroveOptions = {}): Grove {
  const near = options.near ?? 55;
  const band = options.band ?? 6;
  const variants = Math.max(1, options.variants ?? 3);
  const shadows = options.shadows ?? true;
  const midAt = Math.min(options.mid ?? Math.min(22, near / 2), near);
  const dither = options.dither ?? false;
  // Without the dither the shaders only keep a tree from being drawn twice as the eye moves on
  // between updates (up to two metres): each tree's own distance inside the band, picked on the
  // CPU, decides which version draws it.
  const slack = dither ? 0 : 2.5;
  const fade: Fade = { uNear: { value: near + slack }, uBand: { value: dither ? band : 0.01 }, uFrom: { value: -1e4 } };
  const object = new Group();
  object.name = 'grove';
  const kinds = PLANT_KINDS.filter((k) => spots.some((s) => s.kind === k));
  const tint = new Color();
  interface Pair { wood: InstancedMesh; leaves: InstancedMesh }
  interface Set { kind: PlantKind; whole: Pair[]; middle: Pair[] | null; card: InstancedMesh; list: { spot: PlantSpot; variant: number; matrix: Matrix4; colour: Color; at: number }[] }
  const sets: Set[] = [];
  const q = new Quaternion();
  for (const kind of kinds) {
    const list = spots.filter((s) => s.kind === kind).map((spot) => {
      const seed = spot.seed ?? hash(spot.x, spot.z);
      const rr = seeded(seed + 1);
      const scale = (spot.scale ?? 1) * (0.9 + rr() * 0.2);
      const matrix = new Matrix4().compose(new Vector3(spot.x, spot.y, spot.z), q.setFromAxisAngle(UP, spot.yaw ?? rr() * Math.PI * 2), new Vector3(scale, scale, scale));
      const colour = tint.setRGB(0.88 + rr() * 0.24, 0.88 + rr() * 0.24, 0.85 + rr() * 0.2).clone();
      // Where inside the band this tree changes, when not dithered.
      return { spot, variant: seed % variants, matrix, colour, at: dither ? 0 : rr() };
    });
    const map = own.add(atlas(kind));
    const barkTex = own.add(barkMap(kind));
    const bump = barkBump(kind);
    if (bump) own.add(bump);
    const shapes = Array.from({ length: variants }, (_, v) => plant(kind, v * 101 + 17));
    const hasMid = shapes.every((sh) => sh.mid) && midAt < near;
    // Whole trees end where the middle ones begin; those end where the cards begin.
    const wholeFade: Fade = hasMid ? { ...fade, uNear: { value: midAt + slack } } : fade;
    const midFade: Fade = { ...fade, uFrom: { value: midAt - (dither ? 0 : band + slack) } };
    const cardFade: Fade = { ...fade, uNear: { value: dither ? near : near - band - slack } };
    const materials = (f: Fade): { leaf: MeshStandardMaterial; wood: MeshStandardMaterial } => ({
      leaf: own.add(living(new MeshStandardMaterial({ name: `${kind} leaves`, map, color: 0xffffff, vertexColors: true, alphaTest: 0.5, side: DoubleSide, roughness: 0.9, envMapIntensity: 0.2 }), kind, f, true)),
      wood: own.add(living(new MeshStandardMaterial({ name: `${kind} bark`, map: barkTex, bumpMap: bump ?? barkTex, bumpScale: bump ? 3 : 2, color: BARK_TINT[kind], vertexColors: true, roughness: 0.95, envMapIntensity: 0.3, side: FrontSide }), kind, f, false)),
    });
    const pairs = (f: Fade, part: (sh: PlantShape) => { wood: BufferGeometry; leaves: BufferGeometry }, label: string): Pair[] => {
      const m = materials(f);
      return shapes.map((shape, v) => {
        const count = list.filter((l) => l.variant === v).length;
        const make = (g: BufferGeometry, mat: MeshStandardMaterial, what: string): InstancedMesh => {
          own.add(g);
          const mesh = new InstancedMesh(g, mat, Math.max(1, count));
          mesh.name = `${kind} ${what}${label} ${v}`;
          mesh.count = 0;
          mesh.castShadow = shadows;
          mesh.receiveShadow = true;
          object.add(mesh);
          return mesh;
        };
        const g = part(shape);
        return { wood: make(g.wood, m.wood, 'wood'), leaves: make(g.leaves, m.leaf, 'leaves') };
      });
    };
    const whole = pairs(wholeFade, (sh) => sh, '');
    const middle = hasMid ? pairs(midFade, (sh) => sh.mid!, ' mid') : null;
    if (!hasMid) for (const sh of shapes) if (sh.mid) { sh.mid.wood.dispose(); sh.mid.leaves.dispose(); }
    // The card is painted from the middle version where there is one: the same tree, in fewer triangles to paint.
    const painted0 = shapes[0].mid ? { ...shapes[0], ...shapes[0].mid } : shapes[0];
    const cardTex = own.add(cardMap(kind, painted0, map));
    const cardNormal = own.add(cardNormals(painted0, BARE.includes(kind)));
    // The near leaves' material, so the card is lit as they are.
    const cardMaterial = own.add(farCard(new MeshStandardMaterial({
      name: `${kind} card`, map: cardTex, normalMap: cardNormal, normalScale: new Vector2(1, 1), alphaTest: 0.5, side: DoubleSide, roughness: 0.9, envMapIntensity: 0.2,
    }), kind, cardFade));
    const half = Math.max(shapes[0].radius * 1.25, 1);
    const quad = own.add(new PlaneGeometry(half * 2, shapes[0].height * 1.05).translate(0, (shapes[0].height * 1.05) / 2, 0));
    const card = new InstancedMesh(quad, cardMaterial, list.length);
    card.name = `${kind} cards`;
    card.count = 0;
    card.castShadow = false;
    card.receiveShadow = false;
    // The quad turns in the shader: its own bounds say nothing about where it is drawn.
    card.frustumCulled = false;
    object.add(card);
    sets.push({ kind, whole, middle, card, list });
  }
  const drawn = { near: 0, far: 0 };
  const last = new Vector3(Infinity, 0, 0);
  const update = (eye: Vector3): void => {
    if (eye.distanceToSquared(last) < 4) return;
    last.copy(eye);
    drawn.near = 0;
    drawn.far = 0;
    for (const s of sets) {
      const all = s.middle ? [...s.whole, ...s.middle] : s.whole;
      for (const w of all) { w.wood.count = 0; w.leaves.count = 0; }
      s.card.count = 0;
      const put = (w: Pair, l: Set['list'][number]): void => {
        w.wood.setMatrixAt(w.wood.count, l.matrix);
        w.leaves.setMatrixAt(w.leaves.count, l.matrix);
        w.leaves.setColorAt(w.leaves.count, l.colour);
        w.wood.count++;
        w.leaves.count++;
      };
      for (const l of s.list) {
        const d = Math.hypot(l.spot.x - eye.x, l.spot.z - eye.z);
        // Dithered: inside each band both versions are drawn and dither into each other.
        // Otherwise each tree changes at its own point inside the band.
        const toCard = dither ? near : near - band * l.at;
        const toMid = dither ? midAt : midAt - band * l.at;
        if (s.middle) {
          if (d < toMid) put(s.whole[l.variant], l);
          if ((dither ? d > midAt - band : d >= toMid) && d < toCard) put(s.middle[l.variant], l);
          if (d < toCard) drawn.near++;
        } else if (d < toCard) {
          put(s.whole[l.variant], l);
          drawn.near++;
        }
        if (dither ? d > near - band : d >= toCard) {
          s.card.setMatrixAt(s.card.count, l.matrix);
          s.card.setColorAt(s.card.count, l.colour);
          s.card.count++;
          drawn.far++;
        }
      }
      for (const w of all) for (const m of [w.wood, w.leaves]) {
        m.instanceMatrix.needsUpdate = true;
        if (m.instanceColor) m.instanceColor.needsUpdate = true;
        if (m.count) m.computeBoundingSphere();
      }
      s.card.instanceMatrix.needsUpdate = true;
      if (s.card.instanceColor) s.card.instanceColor.needsUpdate = true;
    }
  };
  return { object, update, drawn };
}

/** For tests: the painted maps of a kind, without a grove. Needs a DOM canvas. */
export function plantMaps(kind: PlantKind): { atlas: Texture; bark: Texture; card: Texture; cardNormal: Texture } {
  const leaves = atlas(kind);
  const whole = plant(kind, 17);
  const shape = whole.mid ? { ...whole, ...whole.mid } : whole;
  return { atlas: leaves, bark: barkMap(kind), card: cardMap(kind, shape, leaves), cardNormal: cardNormals(shape, BARE.includes(kind)) };
}
