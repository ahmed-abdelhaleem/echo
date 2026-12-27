import { Vector3 } from 'three';
import { seeded } from '../world/models';
import { AXIS_Y, Grid, Shape, Skull, empty, lerp, mixW, one, smoothstep, weightsOf, type Body, type Fabric, type Made, type Skin, type W } from './clothing';

/*
 * Garments that hang: coats, puffer jackets, robes, tunics, scarves and head cloths.
 *
 * None of these follows the body's surface. Each is lofted from level sections of the body:
 * at every height the convex outline of the torso and legs (cloth bridges a hollow, it does not
 * line it), then a hanging rule going down (cloth may come in toward the body only so steeply)
 * and a flare below the hips. A coat is therefore one surface from the collar to the hem, with
 * no join at the waist. Sleeves are tubes round the arm's bones, set into the body of the
 * garment, with the armhole seam where the two meet. What the garment hides of the body is
 * not drawn at all (`Made.drop`), so nothing of the outfit underneath can show through.
 *
 * Bind space as in clothing.ts: +z up, -y forward, +x to the body's left. Angles round the
 * body (`theta`) are 0 at the front and positive toward the body's left.
 */

const TWO_PI = Math.PI * 2;

/** Convex outline of flat [x, y, x, y, ...] points, counter-clockwise, flat. */
function convex(pts: readonly number[]): number[] {
  const n = pts.length / 2;
  if (n < 3) return [];
  const idx = Array.from({ length: n }, (_, i) => i).sort((a, b) => pts[a * 2] - pts[b * 2] || pts[a * 2 + 1] - pts[b * 2 + 1]);
  const cross = (o: number, a: number, b: number): number => (pts[a * 2] - pts[o * 2]) * (pts[b * 2 + 1] - pts[o * 2 + 1]) - (pts[a * 2 + 1] - pts[o * 2 + 1]) * (pts[b * 2] - pts[o * 2]);
  const h: number[] = [];
  for (const i of idx) { while (h.length >= 2 && cross(h[h.length - 2], h[h.length - 1], i) <= 0) h.pop(); h.push(i); }
  const lower = h.length + 1;
  for (let k = n - 2; k >= 0; k--) { const i = idx[k]; while (h.length >= lower && cross(h[h.length - 2], h[h.length - 1], i) <= 0) h.pop(); h.push(i); }
  h.pop();
  return h.flatMap((i) => [pts[i * 2], pts[i * 2 + 1]]);
}

/** How far a ray from (ox, oy) along (dx, dy) goes before it leaves a convex outline. */
function reach(h: readonly number[], ox: number, oy: number, dx: number, dy: number): number {
  let best = 0;
  const n = h.length / 2;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const ax = h[i * 2] - ox;
    const ay = h[i * 2 + 1] - oy;
    const ex = h[j * 2] - h[i * 2];
    const ey = h[j * 2 + 1] - h[i * 2 + 1];
    const den = dx * ey - dy * ex;
    if (Math.abs(den) < 1e-12) continue;
    const t = (ax * ey - ay * ex) / den;
    const u = (ax * dy - ay * dx) / den;
    if (t > best && u >= -1e-6 && u <= 1 + 1e-6) best = t;
  }
  return best;
}

/** Radius of a surface round the body's middle axis, by angle and height. */
export type Surface = (theta: number, z: number) => number;

/** What the garments of one suit tell each other: the outermost hanging surface so far, and where its collar ends. */
export interface Fit { cut?: 'short' | 'long'; surface?: Surface; collarTop?: (theta: number) => number; /** Which bones the hanging garment's cloth goes with at an angle, a height, the body's radius there and its x: what lies on it (an apron) moves as it does. */ weight?: (theta: number, z: number, r: number, x: number) => W; /** Is this body vertex cloth (and not skin), by its texture? Unknown without a DOM. */ isCloth?: (s: Skin, v: number) => boolean }

/**
 * The body in level sections: for each height, how far its convex outline reaches from the
 * middle axis in each direction. Only triangles whose three corners all belong to `allow`ed
 * bone groups count (the torso and legs for a coat; the arms too for a cape).
 */
export class Sections {
  static readonly N = 48;
  readonly rows: number;
  readonly r: Float32Array;

  constructor(b: Body, skins: readonly Skin[], allow: (group: string, p: Vector3) => boolean, readonly top: number, readonly bottom: number, readonly dz = 0.01) {
    const N = Sections.N;
    this.rows = Math.ceil((top - bottom) / dz) + 1;
    const cuts: number[][] = Array.from({ length: this.rows }, () => []);
    for (const s of skins) {
      const ok = new Uint8Array(s.n);
      const p = new Vector3();
      for (let v = 0; v < s.n; v++) ok[v] = allow(b.group(s.dom[v]), p.fromArray(s.pos, v * 3)) ? 1 : 0;
      for (let t = 0; t < s.tri.length; t += 3) {
        const v = [s.tri[t], s.tri[t + 1], s.tri[t + 2]];
        if (!ok[v[0]] || !ok[v[1]] || !ok[v[2]]) continue;
        const z = v.map((i) => s.pos[i * 3 + 2]);
        const j0 = Math.max(0, Math.ceil((top - Math.max(...z)) / dz));
        const j1 = Math.min(this.rows - 1, Math.floor((top - Math.min(...z)) / dz));
        for (let j = j0; j <= j1; j++) {
          const zj = top - j * dz;
          for (let e = 0; e < 3; e++) {
            const [a, c] = [v[e], v[(e + 1) % 3]];
            const [za, zc] = [z[e], z[(e + 1) % 3]];
            if ((za - zj) * (zc - zj) > 0 || za === zc) continue;
            const k = (zj - za) / (zc - za);
            cuts[j].push(lerp(s.pos[a * 3], s.pos[c * 3], k), lerp(s.pos[a * 3 + 1], s.pos[c * 3 + 1], k));
          }
        }
      }
    }
    this.r = new Float32Array(this.rows * N);
    const empty: boolean[] = [];
    for (let j = 0; j < this.rows; j++) {
      const h = convex(cuts[j]);
      empty.push(h.length < 6);
      for (let i = 0; i < N; i++) {
        const th = (i / N) * TWO_PI - Math.PI;
        this.r[j * N + i] = h.length < 6 ? 0 : reach(h, 0, AXIS_Y, Math.sin(th), -Math.cos(th));
      }
    }
    // Levels with nothing in them take the nearest level that has.
    for (let j = 0; j < this.rows; j++) {
      if (!empty[j]) continue;
      let near = -1;
      for (let d = 1; d < this.rows && near < 0; d++) near = j - d >= 0 && !empty[j - d] ? j - d : j + d < this.rows && !empty[j + d] ? j + d : -1;
      if (near >= 0) for (let i = 0; i < N; i++) this.r[j * N + i] = this.r[near * N + i];
    }
  }

  at(theta: number, z: number): number {
    const N = Sections.N;
    const fi = ((theta + Math.PI) / TWO_PI) * N;
    const i0 = Math.floor(fi);
    const ti = fi - i0;
    const fj = Math.min(this.rows - 1.001, Math.max(0, (this.top - z) / this.dz));
    const j0 = Math.floor(fj);
    const tj = fj - j0;
    const g = (j: number, i: number): number => this.r[j * N + (((i % N) + N) % N)];
    return lerp(lerp(g(j0, i0), g(j0, i0 + 1), ti), lerp(g(j0 + 1, i0), g(j0 + 1, i0 + 1), ti), tj);
  }
}

/** A point at an angle, radius and height round the body's axis. */
const round = (theta: number, r: number, z: number, out = new Vector3()): Vector3 => out.set(Math.sin(theta) * r, AXIS_Y - Math.cos(theta) * r, z);
const angle = (p: Vector3): number => Math.atan2(p.x, -(p.y - AXIS_Y));

/** Where the hips end and the legs begin. */
const hipsOf = (b: Body): number => b.at('Bip01_Pelvis').z - 0.035;

/** The torso's own vertices (and the legs'), to copy skin weights from: never an arm's, which hangs beside it. */
function torsoGrid(b: Body): { grid: Grid; owner: [Skin, number][] } {
  const grid = new Grid(0.04);
  const owner: [Skin, number][] = [];
  for (const s of [...b.body, ...b.head]) for (let v = 0; v < s.n; v++) {
    const g = b.group(s.dom[v]);
    if (g !== 'torso' && !g.startsWith('leg')) continue;
    grid.add(s.pos[v * 3], s.pos[v * 3 + 1], s.pos[v * 3 + 2]);
    owner.push([s, v]);
  }
  return { grid, owner };
}

/** Skin weights with some bones left out (a collar does not turn with the head, a sleeve does not curl with the fingers). */
function without(b: Body, w: W, drop: RegExp, fallback: string): W {
  const m = new Map<number, number>();
  for (let k = 0; k < 4; k++) if (w.w[k] > 0 && !drop.test(b.skeleton.bones[w.i[k]]?.name ?? '')) m.set(w.i[k], (m.get(w.i[k]) ?? 0) + w.w[k]);
  if (!m.size) return one(b.bone(fallback));
  return mixW([...m].map(([i, x]) => [one(i), x] as const));
}

const HEAD_BONES = /Bip01_(Head|[LRM][A-Z][a-z])/;
const HAND_BONES = /_(Hand|Finger\d+)$/;

export interface GownSpec {
  fabric: Fabric;
  /** Metres between the body's outline and the cloth. */
  ease: number;
  /** Height of the hem, bind-space metres. */
  hem: number;
  /** The neck: how far above the neck bone the collar ends at the back and at the front, and how close it sits. */
  collar: { back: number; front: number; ease: number; thick?: number };
  /** Steepest the cloth comes in toward the body going down between chest and hips, metres per metre. */
  cling: number;
  /** How much it widens below the hips, metres per metre. */
  flare: number;
  /** Hanging folds toward the hem: how many round, and how deep at the hem. */
  folds: { count: number; depth: number };
  /** Sleeves: ease at the shoulder and at the cuff, how far down the forearm they reach (1 is the wrist), and whether the cuff is gathered. */
  sleeve: { top: number; cuff: number; wrist: number; gathered?: boolean };
  /** Quilted channels: their pitch and how far the filling stands out. */
  quilt?: { pitch: number; puff: number };
  front: 'buttons' | 'zip' | 'placket' | 'none';
  pockets?: boolean;
  /** Metres between rows below the armpits. */
  step?: number;
}

/**
 * A garment from collar to hem in one surface, with set-in sleeves. See the note at the top.
 */
export function gown(b: Body, o: GownSpec, seed: number, fit: Fit): Made {
  const m = empty();
  const N = 26;
  const neck = b.at('Bip01_Neck').z;
  const shoulder = b.at('Bip01_L_UpperArm').z;
  const chest = b.at('Bip01_Spine2').z;
  const hips = hipsOf(b);
  const armpit = shoulder - 0.09;
  const top = neck + o.collar.back;
  const hem = Math.min(o.hem, hips + 0.02);
  const all = [...b.body, ...b.head];
  const ends: Record<string, { S: Vector3; dU: Vector3; lenU: number; E: Vector3; dF: Vector3; lenF: number; end: number }> = {};
  for (const sd of ['L', 'R'] as const) {
    const S = b.at(`Bip01_${sd}_UpperArm`);
    const E = b.at(`Bip01_${sd}_Forearm`);
    const dU = E.clone().sub(S);
    const dF = b.at(`Bip01_${sd}_Hand`).sub(E);
    const [lenU, lenF] = [dU.length(), dF.length()];
    ends[sd] = { S, dU: dU.normalize(), lenU, E, dF: dF.normalize(), lenF, end: lenU + lenF * o.sleeve.wrist };
  }
  // The body of the garment covers the torso, the legs and the caps of the shoulders: the sleeves are set in below them.
  const F = new Sections(b, all, (g, p) => {
    if (g === 'torso' || g.startsWith('leg')) return true;
    if (!g.startsWith('arm')) return false;
    const e = ends[g.slice(3)];
    return alongArm(p, e.S, e.dU, e.lenU, e.E, e.dF).s < 0.03;
  }, top + 0.03, hem - 0.03);
  const rand = seeded(seed);
  const phase = [rand() * TWO_PI, rand() * TWO_PI];

  // Rows from the collar's top to the hem: close together over the shoulders, wider below.
  const step = o.quilt ? o.quilt.pitch / 3 : o.step ?? 0.05;
  const zs: number[] = [];
  for (let z = top; z > armpit; z -= 0.022) zs.push(z);
  // Below the armpits rows fall on the quilting's seams, so every channel has its crease.
  for (let k = Math.ceil((top - zs[zs.length - 1] + 0.008) / step); top - k * step > hem + step * 0.5; k++) zs.push(top - k * step);
  zs.push(hem);
  const seam = (z: number): number => (o.quilt ? Math.pow(Math.abs(Math.sin((Math.PI * (top - z)) / o.quilt.pitch)), 0.5) : 1);
  const rows = zs.length;
  // The collar's top edge dips toward the front; the dip fades out by the shoulders.
  const dip = (th: number): number => (o.collar.back - o.collar.front) * (0.5 + 0.5 * Math.cos(th));
  const zAt = (j: number, th: number): number => zs[j] - dip(th) * smoothstep(shoulder - 0.03, top, zs[j]);
  const thetaOf = (i: number): number => (i / N) * TWO_PI - Math.PI;
  const body = new Float32Array(rows * N);
  const g = new Float32Array(rows * N);
  for (let i = 0; i < N; i++) {
    const th = thetaOf(i);
    for (let j = 0; j < rows; j++) {
      const z = zAt(j, th);
      const f = F.at(th, z);
      body[j * N + i] = f;
      const ease = lerp(o.ease, o.collar.ease, smoothstep(neck - 0.035, neck + 0.005, z));
      let r = f + ease;
      if (j > 0) {
        const dz = zAt(j - 1, th) - z;
        const slope = z > shoulder - 0.02 ? 4 : z > chest ? 2 : z > hips ? o.cling : -o.flare;
        r = Math.max(r, g[(j - 1) * N + i] - slope * dz);
      }
      g[j * N + i] = r;
    }
  }
  // Smooth round each row, never inside the body.
  for (let pass = 0; pass < 2; pass++) {
    const was = g.slice();
    for (let j = 0; j < rows; j++) for (let i = 0; i < N; i++) {
      const s = (was[j * N + ((i + N - 1) % N)] + 2 * was[j * N + i] + was[j * N + ((i + 1) % N)]) / 4;
      g[j * N + i] = Math.max(s, body[j * N + i] + 0.004);
    }
  }
  for (let j = 0; j < rows; j++) for (let i = 0; i < N; i++) {
    const th = thetaOf(i);
    const z = zs[j];
    let r = g[j * N + i];
    // Hanging folds that deepen toward the hem.
    const t = Math.max(0, (hips - z) / Math.max(hips - hem, 0.05));
    const fold = 0.5 + 0.5 * Math.sin(th * o.folds.count + phase[0] + 0.8 * Math.sin(th * 3 + phase[1]));
    r += o.folds.depth * Math.pow(Math.min(t, 1), 1.2) * fold * fold;
    // One front laid over the other.
    if (o.front === 'buttons') r += 0.005 * smoothstep(-0.11, -0.04, th) * (1 - smoothstep(0.7, 1.3, th)) * smoothstep(neck + 0.01, neck - 0.04, z);
    if (o.quilt && z < neck - 0.03) r += o.quilt.puff * (seam(z) - 0.35);
    if (z > neck - 0.01) r += o.collar.thick ?? 0;
    if (j === rows - 1) r -= 0.004;
    g[j * N + i] = r;
  }
  const surface: Surface = (theta, z) => {
    let j = 0;
    while (j < rows - 2 && zs[j + 1] > z) j++;
    const tj = Math.min(1, Math.max(0, (zs[j] - z) / (zs[j] - zs[j + 1])));
    const fi = ((theta + Math.PI) / TWO_PI) * N;
    const i0 = Math.floor(fi);
    const ti = fi - i0;
    const at = (jj: number, ii: number): number => g[jj * N + (((ii % N) + N) % N)];
    return lerp(lerp(at(j, i0), at(j, i0 + 1), ti), lerp(at(j + 1, i0), at(j + 1, i0 + 1), ti), tj);
  };

  // Weights: the torso's own above the hips; below, the leg on that side, so the cloth goes with a stride and lies over a sitter's thighs.
  const tg = torsoGrid(b);
  const knee = b.at('Bip01_L_Calf').z;
  const bones = { L: [b.bone('Bip01_L_Thigh'), b.bone('Bip01_L_Calf')], R: [b.bone('Bip01_R_Thigh'), b.bone('Bip01_R_Calf')] };
  const pelvis = b.bone('Bip01_Pelvis');
  const q = new Vector3();
  const torsoW = (th: number, z: number, r: number): W => {
    round(th, r, z, q);
    // On the back seam sin(pi) and sin(-pi) differ in the last bit; between mirrored vertices that picks a side.
    q.x = Math.round(q.x * 1e6) / 1e6;
    const k = tg.grid.nearest(q);
    if (k < 0) return one(b.bone('Bip01_Spine2'));
    const [s, v] = tg.owner[k];
    return without(b, weightsOf(s, v), HEAD_BONES, 'Bip01_Neck');
  };
  const weight = (th: number, z: number, r: number, x: number): W => {
    if (z >= hips) return torsoW(th, z, r);
    const down = smoothstep(hips, hips - 0.2, z);
    // Down at the hem the cloth is the shins' to push about.
    // In front the shin pushes the hem forward; behind, a shin kicked up in a stride must not lift the cloth with it,
    // or the back of the hem folds up into a fan of stretched triangles.
    const calf = smoothstep(knee + 0.04, knee - 0.12, z) * lerp(0.6, 1, smoothstep(hem + 0.25, hem + 0.05, z)) * lerp(0.3, 1, smoothstep(-0.85, 0.1, Math.cos(th)));
    // Rounded: the two columns of the back seam (at -pi and pi) must make the same choice, or the seam opens.
    const left = smoothstep(-0.12, 0.12, Math.round(x * 1e6) / 1e6);
    const leg = (sd: 'L' | 'R'): W => mixW([[one(bones[sd][0]), 1 - calf], [one(bones[sd][1]), calf]]);
    // Behind, the cloth hangs from the hips more than it follows a leg swung back.
    const legs = down * lerp(1, 0.6, smoothstep(0.1, -0.8, Math.cos(th)));
    return mixW([[torsoW(th, hips + 0.01, F.at(th, hips + 0.01)), 1 - down], [one(pelvis), down - legs], [leg('L'), legs * left], [leg('R'), legs * (1 - left)]]);
  };
  interface V { p: Vector3; n: Vector3; w: W; f: { theta: number; along: number; drape: number; ring: number }; tone?: number }
  const grid: V[][] = [];
  for (let j = 0; j < rows; j++) {
    const row: V[] = [];
    for (let i = 0; i <= N; i++) {
      const th = thetaOf(i);
      const z = zAt(j, th);
      const p = round(th, g[j * N + (i % N)], z, new Vector3());
      const t = Math.max(0, (hips - z) / Math.max(hips - hem, 0.05));
      row.push({ p, n: new Vector3(), w: weight(th, z, body[j * N + (i % N)], p.x), f: { theta: th, along: 1.6 - z, drape: o.quilt ? 0 : 0.25 + 0.75 * Math.min(t, 1), ring: o.quilt ? 0 : 0.08 }, tone: o.quilt && zs[j] < neck - 0.03 ? 0.78 + 0.22 * seam(zs[j]) : 1 });
    }
    grid.push(row);
  }
  gridNormals(grid, true);
  const shape = new Shape(o.fabric);
  for (let j = 0; j < rows - 1; j++) for (let i = 0; i < N; i++) {
    const [a, bb, c, d] = [grid[j][i], grid[j][i + 1], grid[j + 1][i + 1], grid[j + 1][i]];
    for (const v of [a, d, c, a, c, bb]) shape.vertex(v.p, v.n, v.w, v.f, v.tone ?? 1);
  }
  // The collar's edge and the hem are turned in, so the cloth has a thickness.
  const turn = (row: V[], up: number, into: number): void => {
    for (let i = 0; i < N; i++) {
      const [a, bb] = [row[i], row[i + 1]];
      const a2 = a.p.clone().addScaledVector(a.n, -into).setZ(a.p.z + up);
      const b2 = bb.p.clone().addScaledVector(bb.n, -into).setZ(bb.p.z + up);
      const nn = new Vector3(0, 0, up > 0 ? -1 : 1);
      const order = up > 0 ? [[a.p, a, 1], [b2, bb, 0.5], [bb.p, bb, 1], [a.p, a, 1], [a2, a, 0.5], [b2, bb, 0.5]] as const : [[a.p, a, 1], [bb.p, bb, 1], [b2, bb, 0.5], [a.p, a, 1], [b2, bb, 0.5], [a2, a, 0.5]] as const;
      // The hem's turn-up faces inward: lit as the inside of the cloth, not as a ledge facing the sky, so a hem
      // lifted by a stride shows a shadowed inside and not bright shards.
      for (const [p, v, tone] of order) shape.vertex(p, up > 0 ? v.n.clone().negate() : nn, v.w, v.f, up > 0 ? tone * 0.6 : tone);
    }
  };
  turn(grid[0], -0.018, 0.009);
  turn(grid[rows - 1], 0.016, 0.009);
  m.skinned.push(shape);

  // What lies on the surface: a patch that follows it, a little way out.
  const onSurface = (th: number, z: number, out: number): V => {
    const p = round(th, surface(th, z) + out, z, new Vector3());
    return { p, n: new Vector3(Math.sin(th), -Math.cos(th), 0), w: weight(th, z, F.at(th, z), p.x), f: { theta: th, along: 1.6 - z, drape: 0, ring: 0 } };
  };
  const patchOn = (into: Shape, tha: number, thb: number, z0: number, z1: number, out: number, tone: number, cols = 4, rws = 2): void => {
    const [th0, th1] = [Math.min(tha, thb), Math.max(tha, thb)];
    const pts: V[][] = [];
    for (let a = 0; a <= rws; a++) { const row: V[] = []; for (let c = 0; c <= cols; c++) row.push(onSurface(lerp(th0, th1, c / cols), lerp(z0, z1, a / rws), out)); pts.push(row); }
    for (let a = 0; a < rws; a++) for (let c = 0; c < cols; c++) {
      const [p0, p1, p2, p3] = [pts[a][c], pts[a][c + 1], pts[a + 1][c + 1], pts[a + 1][c]];
      for (const v of [p0, p3, p2, p0, p2, p1]) into.vertex(v.p, v.n, v.w, v.f, tone);
    }
    // Its edges, down to the cloth.
    const edge = [...pts[0], ...pts.slice(1).map((r) => r[cols]), ...[...pts[rws]].reverse(), ...pts.slice(0, -1).reverse().map((r) => r[0])];
    for (let k = 0; k < edge.length; k++) {
      const [a, c] = [edge[k], edge[(k + 1) % edge.length]];
      const a2 = a.p.clone().addScaledVector(a.n, -out);
      const c2 = c.p.clone().addScaledVector(c.n, -out);
      for (const [p, v] of [[a.p, a], [c.p, c], [c2, c], [a.p, a], [c2, c], [a2, a]] as const) into.vertex(p, v.n, v.w, v.f, tone * 0.8);
    }
  };
  const stud = (into: Shape, th: number, z: number, radius: number): void => {
    const c = onSurface(th, z, 0.005);
    const rim: Vector3[] = [];
    const base = onSurface(th, z, 0.0005);
    const side = new Vector3(Math.cos(th), Math.sin(th), 0);
    for (let k = 0; k < 8; k++) rim.push(base.p.clone().addScaledVector(side, Math.cos((k / 8) * TWO_PI) * radius).add(new Vector3(0, 0, Math.sin((k / 8) * TWO_PI) * radius)));
    for (let k = 0; k < 8; k++) for (const p of [c.p, rim[k], rim[(k + 1) % 8]]) into.vertex(p, c.n, c.w, c.f, p === c.p ? 1 : 0.75);
  };
  const trim = new Shape(o.front === 'zip' ? 'rubber' : 'plastic', true);
  if (o.front === 'buttons') {
    const from = chest + 0.03;
    const to = hips + 0.01;
    for (let k = 0; k < 4; k++) stud(trim, 0.08 / Math.max(surface(0, lerp(from, to, k / 3)), 0.1) * 0.12 + 0.02, lerp(from, to, k / 3), 0.012);
  }
  if (o.front === 'zip') {
    // The zip's tape from the collar to the hem.
    const zTop = neck + o.collar.front - 0.012;
    const n = Math.max(6, Math.round((zTop - hem) / 0.045));
    // One strip: its sides stand on the cloth, its rungs follow the channels.
    const tape: V[][] = [];
    for (let k = 0; k <= n; k++) { const z = lerp(zTop, hem + 0.01, k / n); tape.push([onSurface(-0.06, z, (o.quilt ? o.quilt.puff * 0.5 : 0) + 0.002), onSurface(0.06, z, (o.quilt ? o.quilt.puff * 0.5 : 0) + 0.002)]); }
    for (let k = 0; k < n; k++) for (const v of [tape[k][0], tape[k + 1][0], tape[k + 1][1], tape[k][0], tape[k + 1][1], tape[k][1]]) trim.vertex(v.p, v.n, v.w, v.f, 0.8);
  }
  if (o.front === 'placket') {
    patchOn(shape, -0.07, 0.07, neck + o.collar.front - 0.01, chest - 0.1, 0.003, 0.94, 2, 6);
    for (let k = 0; k < 3; k++) stud(trim, 0, lerp(neck - 0.03, chest - 0.07, k / 2), 0.006);
  }
  if (o.pockets) for (const s of [-1, 1]) patchOn(shape, s * 0.5, s * 1.0, hips + 0.035, hips - 0.02, 0.005, 0.96);
  if (trim.count) m.skinned.push(trim);

  // Sleeves.
  for (const sd of ['L', 'R'] as const) {
    const { S, dU, lenU, E, dF, end } = ends[sd];
    const start = -0.03;
    const pitch = o.quilt ? o.quilt.pitch * 1.15 : 0;
    const count = Math.max(8, Math.round((end - start) / (o.quilt ? pitch / 3 : 0.045)));
    const puffAt = (s: number): number => Math.pow(Math.abs(Math.sin((Math.PI * (s - start)) / (((end - start) / count) * 3))), 0.5);
    const M = 10;
    const frame = (s: number): { c: Vector3; d: Vector3; ref: Vector3; side: Vector3 } => {
      const d = dU.clone().lerp(dF, smoothstep(lenU - 0.05, lenU + 0.05, s)).normalize();
      const c = s <= lenU ? S.clone().addScaledVector(dU, s) : E.clone().addScaledVector(dF, s - lenU);
      const ref = new Vector3(0, -1, 0).addScaledVector(d, d.y).normalize();
      return { c, d, ref, side: d.clone().cross(ref) };
    };
    // How far the arm reaches from its bones, ring by ring and direction by direction: its outline, not a circle round it.
    const reachAt = new Float32Array((count + 1) * M);
    const frames = Array.from({ length: count + 1 }, (_, k) => frame(lerp(start, end, k / count)));
    const rel = new Vector3();
    for (const s of b.body) for (let v = 0; v < s.n; v++) {
      const grp = b.group(s.dom[v]);
      if (grp !== `arm${sd}` && grp !== `hand${sd}`) continue;
      q.fromArray(s.pos, v * 3);
      const k0 = Math.round(((alongArm(q, S, dU, lenU, E, dF).s - start) / (end - start)) * count);
      for (let k = Math.max(0, k0 - 1); k <= Math.min(count, k0 + 1); k++) {
        const f = frames[k];
        rel.subVectors(q, f.c);
        const [x, y] = [rel.dot(f.ref), rel.dot(f.side)];
        for (let i = 0; i < M; i++) { const a = (i / M) * TWO_PI; reachAt[k * M + i] = Math.max(reachAt[k * M + i], x * Math.cos(a) + y * Math.sin(a)); }
      }
    }
    for (let i = 0; i < M; i++) {
      for (let k = 1; k <= count; k++) if (reachAt[k * M + i] <= 0) reachAt[k * M + i] = reachAt[(k - 1) * M + i];
      for (let k = count - 1; k >= 0; k--) if (reachAt[k * M + i] <= 0) reachAt[k * M + i] = reachAt[(k + 1) * M + i];
    }
    const rad = new Float32Array((count + 1) * M);
    for (let k = 0; k <= count; k++) for (let i = 0; i < M; i++) rad[k * M + i] = Math.max(reachAt[k * M + i], 0.02) + lerp(o.sleeve.top, o.sleeve.cuff, Math.pow(k / count, 1.5));
    for (let pass = 0; pass < 3; pass++) {
      const was = rad.slice();
      for (let k = 0; k <= count; k++) for (let i = 0; i < M; i++) {
        const [up, dn] = [Math.max(k - 1, 0), Math.min(k + 1, count)];
        const sm = (was[up * M + i] + was[dn * M + i] + was[k * M + ((i + 1) % M)] + was[k * M + ((i + M - 1) % M)] + 2 * was[k * M + i]) / 6;
        rad[k * M + i] = Math.max(sm, reachAt[k * M + i] + 0.005);
      }
    }
    const rings: V[][] = [];
    for (let k = 0; k <= count; k++) {
      const s = lerp(start, end, k / count);
      const { c, d, ref, side: sideV } = frames[k];
      void d;
      const t = (s - start) / (end - start);
      const ring: V[] = [];
      for (let i = 0; i <= M; i++) {
        const a = (i / M) * TWO_PI;
        // Set in: near the shoulder the sleeve narrows inside the body of the garment, so the armhole is a seam and not a ridge.
        let r = rad[k * M + (i % M)] * lerp(0.72, 1, smoothstep(start, start + 0.13, s));
        if (o.quilt) r += o.quilt.puff * 0.8 * (puffAt(s) - 0.35);
        if (o.sleeve.gathered) r -= (o.sleeve.cuff - 0.011) * smoothstep(end - 0.05, end, s);
        else r += 0.003 * smoothstep(end - 0.07, end - 0.055, s);
        const dir = ref.clone().multiplyScalar(Math.cos(a)).addScaledVector(sideV, Math.sin(a));
        const p = c.clone().addScaledVector(dir, r);
        const w = without(b, b.weightsNear(c.clone().addScaledVector(dir, Math.max(reachAt[k * M + (i % M)], 0.02) * 0.85)), HAND_BONES, `Bip01_${sd}_Forearm`);
        ring.push({ p, n: dir, w, f: { theta: a, along: s, drape: o.quilt ? 0 : 0.3, ring: o.quilt ? 0 : 0.35 + Math.exp(-(((t - 0.52) / 0.12) ** 2)) * 1.3 + (o.sleeve.gathered ? smoothstep(0.8, 1, t) : 0) }, tone: o.quilt ? 0.78 + 0.22 * puffAt(s) : 1 });
      }
      rings.push(ring);
    }
    gridNormals(rings, false);
    for (const ring of rings) ring[M].n.copy(ring[0].n);
    const sleeve = shape;
    for (let k = 0; k < count; k++) for (let i = 0; i < M; i++) {
      const [a, bb, c, d] = [rings[k][i], rings[k][i + 1], rings[k + 1][i + 1], rings[k + 1][i]];
      for (const v of [a, bb, c, a, c, d]) sleeve.vertex(v.p, v.n, v.w, v.f, v.tone ?? 1);
    }
    // Closed inside the shoulder; turned in at the cuff.
    const apex = S.clone().addScaledVector(dU, start - 0.04);
    const aw = b.weightsNear(apex);
    for (let i = 0; i < M; i++) for (const [p, v] of [[apex, rings[0][i]], [rings[0][i + 1].p, rings[0][i + 1]], [rings[0][i].p, rings[0][i]]] as const) sleeve.vertex(p, v.n, p === apex ? aw : v.w, v.f, 1);
    const last = rings[count];
    const dEnd = dF;
    for (let i = 0; i < M; i++) {
      const [a, bb] = [last[i], last[i + 1]];
      const a2 = a.p.clone().addScaledVector(a.n, -0.008).addScaledVector(dEnd, -0.02);
      const b2 = bb.p.clone().addScaledVector(bb.n, -0.008).addScaledVector(dEnd, -0.02);
      for (const [p, v, tone] of [[a.p, a, 1], [bb.p, bb, 1], [b2, bb, 0.45], [a.p, a, 1], [b2, bb, 0.45], [a2, a, 0.45]] as const) sleeve.vertex(p, dEnd, v.w, v.f, tone);
    }
  }

  // What the garment hides of the body is not drawn.
  const topAt = (th: number): number => top - dip(th);
  for (const s of all) {
    const drop = new Uint8Array(s.n);
    const cover = new Float32Array(s.n);
    for (let v = 0; v < s.n; v++) {
      const grp = b.group(s.dom[v]);
      q.fromArray(s.pos, v * 3);
      let under = false;
      // `deep` is well inside, away from every opening: a hand comes out of a cuff and a neck out of a collar, and that is not poking through.
      let deep = false;
      if (grp === 'torso') {
        const t = topAt(angle(q));
        // Under the garment; and above its collar, whatever is cloth: the collar of what was worn before.
        under = q.z > hem + 0.012 && (q.z < t - 0.014 || (q.z < neck + 0.14 && !!fit.isCloth?.(s, v)));
        deep = q.z > hem + 0.05 && q.z < t - 0.05;
      } else if (grp.startsWith('leg')) {
        under = q.z > hem + 0.07;
        deep = q.z > hem + 0.12;
      } else if (grp.startsWith('arm')) {
        const e = ends[grp.slice(3)];
        const along = alongArm(q, e.S, e.dU, e.lenU, e.E, e.dF).s;
        under = along < e.end - 0.006;
        deep = along < e.end - 0.05;
      }
      if (under) drop[v] = 1;
      if (under && deep) cover[v] = 1;
    }
    m.drop.set(s, drop);
    if (b.body.includes(s)) m.covers.set(s, cover);
  }
  fit.surface = surface;
  fit.collarTop = topAt;
  fit.weight = (th, z, r, x) => weight(th, Math.max(z, hem), r, x);
  return m;
}

/** How far along an arm's two bones a point is, and how far from them. */
function alongArm(p: Vector3, S: Vector3, dU: Vector3, lenU: number, E: Vector3, dF: Vector3): { s: number; r: number } {
  const u = (p.x - S.x) * dU.x + (p.y - S.y) * dU.y + (p.z - S.z) * dU.z;
  if (u <= lenU) return { s: u, r: Math.sqrt(Math.max(0, (p.x - S.x) ** 2 + (p.y - S.y) ** 2 + (p.z - S.z) ** 2 - u * u)) };
  const f = (p.x - E.x) * dF.x + (p.y - E.y) * dF.y + (p.z - E.z) * dF.z;
  return { s: lenU + f, r: Math.sqrt(Math.max(0, (p.x - E.x) ** 2 + (p.y - E.y) ** 2 + (p.z - E.z) ** 2 - f * f)) };
}

/** Normals of a grid of rows from its neighbours, turned outward (as each vertex's `n` hints, or away from the body's axis). */
function gridNormals(grid: { p: Vector3; n: Vector3 }[][], roundAxis: boolean): void {
  const du = new Vector3();
  const dv = new Vector3();
  const out = new Vector3();
  for (let j = 0; j < grid.length; j++) {
    const row = grid[j];
    const cols = row.length - 1;
    for (let i = 0; i <= cols; i++) {
      du.subVectors(row[(i + 1) % cols].p, row[(i + cols - 1) % cols].p);
      dv.subVectors(grid[Math.min(j + 1, grid.length - 1)][i].p, grid[Math.max(j - 1, 0)][i].p);
      if (roundAxis) out.set(row[i].p.x, row[i].p.y - AXIS_Y, 0); else out.copy(row[i].n);
      const n = new Vector3().crossVectors(dv, du).normalize();
      if (n.dot(out) < 0) n.negate();
      row[i].n.copy(n);
    }
  }
}

/** A band of cloth swept along a path: `wide` across (along side = tangent x out) and `thick` through (along out). */
function band(into: (t: number) => Shape, path: readonly { p: Vector3; out: Vector3; w: W }[], wide: (t: number) => number, thick: (t: number) => number, ring = 0.5, K = 7, twist: (t: number) => number = () => 0): void {
  const n = path.length;
  const rows: { p: Vector3; n: Vector3; w: W; f: { theta: number; along: number; drape: number; ring: number }; tone: number }[][] = [];
  let along = 0;
  for (let k = 0; k < n; k++) {
    const t = k / (n - 1);
    const tan = path[Math.min(k + 1, n - 1)].p.clone().sub(path[Math.max(k - 1, 0)].p).normalize();
    const flat = path[k].out.clone().addScaledVector(tan, -path[k].out.dot(tan)).normalize();
    const across = tan.clone().cross(flat);
    // Turned a little about its own length, as a wound cloth never lies quite flat.
    const tw = twist(t);
    const out = flat.clone().multiplyScalar(Math.cos(tw)).addScaledVector(across, Math.sin(tw));
    const side = tan.clone().cross(out);
    if (k) along += path[k].p.distanceTo(path[k - 1].p);
    const [hw, ht] = [wide(t), thick(t)];
    const row = [];
    for (let i = 0; i <= K; i++) {
      const a = (i / K) * TWO_PI;
      const [c, s] = [Math.cos(a), Math.sin(a)];
      // A rounded band, flatter than an ellipse.
      const [ex, ey] = [Math.sign(c) * Math.pow(Math.abs(c), 0.7), Math.sign(s) * Math.pow(Math.abs(s), 0.7)];
      const p = path[k].p.clone().addScaledVector(out, ex * ht).addScaledVector(side, ey * hw);
      const nn = out.clone().multiplyScalar(c / ht).addScaledVector(side, s / hw).normalize();
      row.push({ p, n: nn, w: path[k].w, f: { theta: ey * hw / 0.16, along, drape: 0, ring }, tone: 1 - 0.22 * Math.abs(s) ** 3 });
    }
    rows.push(row);
  }
  for (let k = 0; k < n - 1; k++) {
    const shape = into((k + 0.5) / (n - 1));
    for (let i = 0; i < K; i++) {
      const [a, bb, c, d] = [rows[k][i], rows[k][i + 1], rows[k + 1][i + 1], rows[k + 1][i]];
      for (const v of [a, bb, c, a, c, d]) shape.vertex(v.p, v.n, v.w, v.f, v.tone);
    }
  }
  for (const k of [0, n - 1]) {
    const shape = into(k ? 1 : 0);
    const nn = path[k].p.clone().sub(path[k ? n - 2 : 1].p).normalize();
    for (let i = 0; i < K; i++) {
      const [a, c] = k ? [rows[k][i], rows[k][i + 1]] : [rows[k][i + 1], rows[k][i]];
      shape.vertex(path[k].p, nn, path[k].w, rows[k][0].f, 0.85);
      shape.vertex(a.p, nn, a.w, a.f, 0.85);
      shape.vertex(c.p, nn, c.w, c.f, 0.85);
    }
  }
}

/**
 * A knitted scarf wound twice round the neck, snug on the collar, its two ends hanging down
 * the chest and resting on whatever is worn there.
 */
export function scarf(b: Body, seed: number, fit: Fit): Made {
  const m = empty();
  const neck = b.at('Bip01_Neck').z;
  const chest = b.at('Bip01_Spine2').z;
  const all = [...b.body, ...b.head];
  const bare = new Sections(b, all, (g) => g === 'torso', neck + 0.12, chest - 0.4);
  const surface: Surface = (th, z) => Math.max(fit.surface && z < (fit.collarTop?.(th) ?? neck) ? fit.surface(th, z) : 0, bare.at(th, z) + 0.004);
  const tg = torsoGrid(b);
  const q = new Vector3();
  const weightAt = (th: number, z: number): W => {
    const k = tg.grid.nearest(round(th, bare.at(th, z), z, q));
    if (k < 0) return one(b.bone('Bip01_Neck'));
    const [s, v] = tg.owner[k];
    return without(b, weightsOf(s, v), HEAD_BONES, 'Bip01_Neck');
  };
  const rand = seeded(seed + 5);
  const start = 0.42 + rand() * 0.1;
  const turns = 2 - start / Math.PI;
  // Sized to the wearer: a child's neck is short, and a grown-up's scarf would bury it to the ears.
  const size = Math.min(1, Math.max(0.62, (neck - b.at('Bip01_Pelvis').z) / 0.56));
  const [hw, ht] = [0.026 * size, 0.014 * lerp(0.8, 1, size)];
  const coil: { p: Vector3; out: Vector3; w: W; th: number; r: number }[] = [];
  const steps = 30;
  const radii: number[] = [];
  const lump = [rand() * TWO_PI, rand() * TWO_PI, rand() * TWO_PI];
  // Two turns, the second over and a little above the first, sagging at the front where the ends come out; never an even ring.
  const zOf = (u: number, th: number): number => neck + 0.004 * size + 0.034 * size * turns * u - 0.016 * size * Math.cos(th) * (0.6 + 0.4 * u) + 0.007 * size * Math.sin(u * 13 + lump[0]);
  for (let k = 0; k <= steps; k++) {
    const u = k / steps;
    const th = start + TWO_PI * turns * u;
    const wrapped = Math.atan2(Math.sin(th), Math.cos(th));
    const z = zOf(u, wrapped);
    // Snug: on the collar or the neck over the band's whole height; the outer turn rides on the inner one, and the knit bunches.
    const bunch = 0.55 * Math.sin(u * 19 + lump[1]) + 0.45 * Math.sin(u * 7.3 + lump[2]);
    radii.push(Math.max(surface(wrapped, z - hw * 0.3), surface(wrapped, z + hw * 0.8) * 0.97) + ht * (0.9 + 0.35 * bunch) + 0.011 * u * size);
  }
  for (let pass = 0; pass < 3; pass++) { const was = radii.slice(); for (let k = 1; k < steps; k++) radii[k] = Math.max(was[k] - 0.003, (was[k - 1] + 2 * was[k] + was[k + 1]) / 4); }
  for (let k = 0; k <= steps; k++) {
    const u = k / steps;
    const th = start + TWO_PI * turns * u;
    const wrapped = Math.atan2(Math.sin(th), Math.cos(th));
    const z = zOf(u, wrapped);
    coil.push({ p: round(wrapped, radii[k], z, new Vector3()), out: new Vector3(Math.sin(wrapped), -Math.cos(wrapped), 0), w: weightAt(wrapped, z), th: wrapped, r: radii[k] });
  }
  const main = new Shape('knit');
  const ends = new Shape('knit', true);
  // An end: off the coil, over its lower turn and down the chest.
  const tail = (from: (typeof coil)[number], length: number, lean: number): { p: Vector3; out: Vector3; w: W }[] => {
    const out: { p: Vector3; out: Vector3; w: W }[] = [];
    const n = Math.round(length / 0.03);
    for (let k = 0; k <= n; k++) {
      const z = from.p.z - k * 0.03 * size;
      const th = from.th + lean * k * 0.03;
      const on = surface(th, z) + 0.011 + (k < 3 ? ht * 2.2 * (1 - k / 3) : 0);
      const r = lerp(from.r, on, smoothstep(0, 2, k));
      out.push({ p: round(th, r, z, new Vector3()), out: new Vector3(Math.sin(th), -Math.cos(th), 0), w: weightAt(th, Math.min(z, neck - 0.02)) });
    }
    return out;
  };
  const whole = [...tail(coil[0], 0.3, -0.25).reverse(), ...coil.slice(1, -1), ...tail(coil[steps], 0.21, 0.3)];
  const n0 = Math.round(0.3 / 0.03) + 1;
  const n1 = whole.length - (Math.round(0.21 / 0.03) + 1);
  const flat = (t: number): number => { const k = t * (whole.length - 1); return Math.max(smoothstep(n0 - 1, n0 - 4, k), smoothstep(n1, n1 + 3, k)); };
  band((t) => { const k = t * (whole.length - 1); return k < 2.2 || k > whole.length - 3.2 ? ends : main; }, whole, (t) => lerp(hw, 0.055 * size, flat(t)) * (1 + (1 - flat(t)) * 0.22 * Math.sin(t * 37 + lump[1]) + 0.08 * Math.sin(t * 13 + start * 7)), (t) => lerp(ht, 0.007, flat(t)) * (1 + (1 - flat(t)) * 0.25 * Math.sin(t * 29 + lump[2])), 1.6, 7, (t) => (1 - flat(t)) * 0.55 * Math.sin(t * 17 + start * 13));
  m.skinned.push(main, ends);
  return m;
}

/** Where a hat's edge is, as an elevation from the middle of the skull: at the front, the sides and the back. */
interface Edge { front: number; side: number; back: number }
const edgeOf = (e: Edge, az: number): number => { const c = Math.cos(az); return c >= 0 ? lerp(e.side, e.front, c * c) : lerp(e.side, e.back, c * c); };

/** The skull without what stands off it (ears, a bun, a ponytail, a cap's peak): a median of the head's reach, smoothed. */
function bareSkull(k: Skull): Float32Array {
  // Worked out once a head: it is the same for every hat and scarf that head wears, nobody
  // writes to it, and sorting 135 numbers for each of 3,072 directions took 80 ms a time
  // (a second of Stockholm's loading, where everybody has something on their head).
  return (k.bare ??= bareSkullOf(k));
}

function bareSkullOf(k: Skull): Float32Array {
  const [A, E] = [Skull.AZ, Skull.EL];
  const med = new Float32Array(A * E);
  // The scalp's own kind of number, so the plain numeric sort puts them in the same order as before.
  const win = new Float32Array(9 * 15);
  for (let j = 0; j < E; j++) for (let i = 0; i < A; i++) {
    let n = 0;
    for (let dj = -4; dj <= 4; dj++) for (let di = -7; di <= 7; di++) win[n++] = k.scalp[Math.min(E - 1, Math.max(0, j + dj)) * A + ((i + di + A) % A)];
    win.sort();
    med[j * A + i] = Math.min(k.scalp[j * A + i], win[Math.floor(win.length * 0.3)] * 1.02 + 0.002);
  }
  for (let pass = 0; pass < 3; pass++) {
    const was = med.slice();
    for (let j = 0; j < E; j++) for (let i = 0; i < A; i++) {
      let sum = 0;
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) sum += was[Math.min(E - 1, Math.max(0, j + dj)) * A + ((i + di + A) % A)];
      med[j * A + i] = sum / 9;
    }
  }
  return med;
}

interface HatSpec { fabric: Fabric; edge: Edge; ease: number; cuff?: { height: number; thick: number }; crown?: number; flat?: number; hair: Made['hair']; ring?: number }

/**
 * A hat that fits the skull: rigid on the head, its edge at `edge`, over the bare skull and
 * not over whatever hair stands off it. Hair and the like above the edge that would come
 * through the cloth is left out of the head (`Made.drop`), and loose hair is tucked.
 */
/**
 * Under a bob or any full head of hair the head mesh is the hair's outline, and a hat fitted to
 * it sits on top of the hair like a pot. The skull under it is guessed: the head's skin (face,
 * forehead, ears, nape) as it is, the rest an egg of a skull's proportions sized by the eyes.
 * Where the head is bare anyway, nothing changes. Needs the head's texture; without it, null.
 */
function underHair(b: Body, k: Skull): Float32Array | null {
  const skins = b.head.map((s) => {
    const flags = b.cloth(s);
    if (!flags) return null;
    const tri: number[] = [];
    for (let t = 0; t < s.tri.length; t += 3) if (!flags[s.tri[t]] && !flags[s.tri[t + 1]] && !flags[s.tri[t + 2]]) tri.push(s.tri[t], s.tri[t + 1], s.tri[t + 2]);
    return { ...s, tri: Uint32Array.from(tri) };
  });
  if (skins.some((s) => !s)) return null;
  const skin = k.fit(skins as Skin[]);
  const eyes = b.has('Bip01_LEye') && b.has('Bip01_REye') ? b.at('Bip01_LEye').distanceTo(b.at('Bip01_REye')) : 0.062;
  const s = Math.min(1.15, Math.max(0.8, eyes / 0.062));
  const [A, E] = [Skull.AZ, Skull.EL];
  const out = new Float32Array(A * E);
  const d = new Vector3();
  for (let j = 0; j < E; j++) for (let i = 0; i < A; i++) {
    k.dir(((i + 0.5) / A) * TWO_PI - Math.PI, ((j + 0.5) / E) * Math.PI - Math.PI / 2, d);
    // The egg: 7.6 cm to the side, 9.6 cm back and front, 11.2 cm up from the middle, for eyes 6.2 cm apart.
    const egg = 1 / Math.sqrt((d.x / (0.076 * s)) ** 2 + (d.y / (0.096 * s)) ** 2 + (Math.max(d.z, 0) / (0.112 * s)) ** 2 + (Math.min(d.z, 0) / (0.09 * s)) ** 2);
    out[j * A + i] = Math.min(k.scalp[j * A + i], Math.max(egg, Math.min(skin[j * A + i], k.scalp[j * A + i])));
  }
  return out;
}

function hat(b: Body, k: Skull, o: HatSpec): { made: Made; radii: (az: number, el: number) => number } {
  const m = empty();
  const bare = bareSkull(k);
  // A hat that tucks the hair under it fits the skull, not the hair.
  const inner = o.hair === 'tuck' ? underHair(b, k) : null;
  const base = inner ? bare.map((x, i) => Math.min(x, inner[i])) : bare;
  const topR = k.radius(base, 0, Math.PI / 2 - 0.05);
  const radii = (az: number, el: number): number => {
    let r = k.radius(base, az, el) + o.ease + (o.crown ?? 0) * Math.pow(Math.max(0, Math.sin(el)), 3);
    // A flat top: nothing above a level plane.
    if (o.flat !== undefined && Math.sin(el) > 0.05) r = Math.min(r, (topR + o.flat) / Math.sin(el));
    return r;
  };
  const AZ = 24;
  const rows = 7;
  const w = one(b.bone('Bip01_Head'));
  interface V { p: Vector3; n: Vector3; f: { theta: number; along: number; drape: number; ring: number }; cuff: number }
  const grid: V[][] = [];
  for (let j = 0; j <= rows; j++) {
    const row: V[] = [];
    for (let i = 0; i <= AZ; i++) {
      const az = (i / AZ) * TWO_PI - Math.PI;
      const low = edgeOf(o.edge, az);
      const el = lerp(low, Math.PI / 2 - 0.03, 1 - Math.pow(1 - j / rows, 1.3));
      let r = radii(az, el);
      const cuff = o.cuff ? 1 - smoothstep(o.cuff.height * 0.9, o.cuff.height, (el - low) * r) : 0;
      r += cuff * (o.cuff?.thick ?? 0);
      const d = k.dir(az, el);
      row.push({ p: k.c.clone().addScaledVector(d, r), n: d.clone(), f: { theta: az, along: 1.9 - k.c.z - d.z * r, drape: 0.15 * (1 - cuff), ring: (o.ring ?? 0.15) }, cuff });
    }
    grid.push(row);
  }
  gridNormals(grid, false);
  for (const row of grid) row[AZ].n.copy(row[0].n);
  const shape = new Shape(o.fabric);
  for (let j = 0; j < rows; j++) for (let i = 0; i < AZ; i++) {
    const [a, bb, c, d] = [grid[j][i], grid[j][i + 1], grid[j + 1][i + 1], grid[j + 1][i]];
    for (const v of [a, bb, c, a, c, d]) shape.vertex(v.p, v.n, w, v.f, 1 - 0.1 * v.cuff);
  }
  const pole = k.c.clone().add(new Vector3(0, 0, radii(0, Math.PI / 2 - 0.001)));
  for (let i = 0; i < AZ; i++) for (const v of [grid[rows][i], grid[rows][i + 1], null]) shape.vertex(v ? v.p : pole, v ? v.n : new Vector3(0, 0, 1), w, v ? v.f : { ...grid[rows][i].f, along: 1.9 - pole.z }, 1);
  // The edge, rolled under.
  for (let i = 0; i < AZ; i++) {
    const [a, bb] = [grid[0][i], grid[0][i + 1]];
    const down = a.p.clone().sub(grid[1][i].p).normalize();
    const a2 = a.p.clone().addScaledVector(a.n, -0.009).addScaledVector(down, -0.006);
    const b2 = bb.p.clone().addScaledVector(bb.n, -0.009).addScaledVector(down, -0.006);
    for (const [p, v, t] of [[a.p, a, 0.9], [b2, bb, 0.45], [bb.p, bb, 0.9], [a.p, a, 0.9], [a2, a, 0.45], [b2, bb, 0.45]] as const) shape.vertex(p, down, w, v.f, t);
  }
  m.rigid.push({ bone: 'Bip01_Head', shape });
  // Whatever of the head stands through the hat above its edge is not drawn.
  const d = new Vector3();
  for (const s of b.head) {
    const drop = new Uint8Array(s.n);
    for (let v = 0; v < s.n; v++) {
      d.fromArray(s.pos, v * 3).sub(k.c);
      const len = d.length();
      const az = Math.atan2(d.x, -d.y);
      const el = Math.asin(Math.max(-1, Math.min(1, d.z / len)));
      // What stands through the cloth just above the edge, and everything well up inside the hat.
      const up = el - edgeOf(o.edge, az);
      if ((up > 0.05 && len > radii(az, el) - 0.004) || up > 0.16) drop[v] = 1;
    }
    m.drop.set(s, drop);
  }
  if (o.hair === 'tuck') for (const s of b.hair) {
    const drop = new Uint8Array(s.n);
    for (let v = 0; v < s.n; v++) {
      d.fromArray(s.pos, v * 3).sub(k.c);
      const len = d.length();
      if (Math.asin(Math.max(-1, Math.min(1, d.z / len))) - edgeOf(o.edge, Math.atan2(d.x, -d.y)) > 0.14) drop[v] = 1;
    }
    m.drop.set(s, drop);
  }
  m.head = { radii, edge: o.edge };
  m.hair = o.hair;
  return { made: m, radii };
}

/**
 * A turban: a close cap, and a long cloth wound round it. Each turn lies across the last at a
 * slant, so the front shows the crossing, and the cap's crown shows in the middle.
 */
function turban(b: Body, k: Skull, seed: number): Made {
  // The cap sits close and high at the back: a turban is worn on the head, not down the nape.
  const edge = { front: 0.36, side: 0.0, back: -0.2 };
  const { made, radii } = hat(b, k, { fabric: 'cotton', edge, ease: 0.004, hair: 'hide', ring: 0.3 });
  const w = one(b.bone('Bip01_Head'));
  const rand = seeded(seed + 3);
  const wraps = new Shape('cotton');
  const turns = 3;
  for (let turn = 0; turn < turns; turn++) {
    // Alternate turns slant the other way; each sits a little higher and closer in than the one under it.
    // A turn goes once round and a little over, starting somewhere new, and thins to nothing at both ends:
    // a wound cloth has no ends showing, and capped ends make lumps.
    const slant = (turn % 2 ? 1 : -1) * (0.09 + rand() * 0.04);
    const a0 = -Math.PI + 0.4 + turn * 1.9 + rand() * 0.5;
    const span = TWO_PI + 0.6;
    const path: { p: Vector3; out: Vector3; w: W }[] = [];
    for (let i = 0; i <= 22; i++) {
      const az = a0 + (span * i) / 22;
      const wrapped = Math.atan2(Math.sin(az), Math.cos(az));
      const el = edgeOf(edge, wrapped) + 0.1 + turn * 0.135 + slant * Math.sin(az) + 0.012 * Math.sin(az * 3 + turn);
      const d = k.dir(wrapped, el);
      path.push({ p: k.c.clone().addScaledVector(d, radii(wrapped, el) + 0.006 + 0.0028 * (turns - 1 - turn) + (turn % 2 ? 0.002 : 0) + 0.0025 * (i / 22)), out: d, w });
    }
    const taper = (t: number): number => Math.max(0.12, smoothstep(0, 0.09, t) * smoothstep(1, 0.91, t));
    band(() => wraps, path, (t) => 0.029 * lerp(0.55, 1, taper(t)), (t) => 0.0075 * taper(t), 0.9, 6, (t) => 0.25 * Math.sin(t * 9 + turn));
  }
  made.rigid.push({ bone: 'Bip01_Head', shape: wraps });
  return made;
}

/**
 * A headscarf of soft cotton, as it is worn pinned: one cloth over the head, framing the face in
 * a smooth oval from the forehead past the cheeks to under the chin, falling in soft folds under
 * the chin and down the throat, and draped over the shoulders, longer at the chest and the back
 * than over the arms. Hair goes under it (a bob does not make the head a pot: the cloth fits
 * the skull, see `underHair`), and so does everything of the head but the face.
 *
 * One grid of columns round the head and rows from the crown to the hem. The face is the hole
 * between two rows that follow the oval: the columns across the face are spaced as on a circle,
 * so they crowd at the oval's sides where its edge turns. Down to the chin the cloth is placed
 * round the middle of the skull; below it, round the body's own axis, as a coat is. The head
 * part turns with the head, the drape lies on the shoulders, and between them it blends.
 */
function headscarf(b: Body, k: Skull, seed: number, fit: Fit): Made {
  const m = empty();
  const shape = new Shape('cotton');
  const rand = seeded(seed + 11);
  const phase = [rand() * TWO_PI, rand() * TWO_PI, rand() * TWO_PI];
  const shoulder = b.at('Bip01_L_UpperArm').z;
  const neckZ = b.at('Bip01_Neck').z;
  const eyes = b.has('Bip01_LEye') && b.has('Bip01_REye') ? b.at('Bip01_LEye').distanceTo(b.at('Bip01_REye')) : 0.062;
  const s = Math.min(1.15, Math.max(0.8, eyes / 0.062));
  // The skull the cloth fits, and the face it frames.
  const bare = bareSkull(k);
  const inner = underHair(b, k);
  const skull = inner ? bare.map((x, i) => Math.min(x, inner[i])) : bare;
  const ease = 0.011;
  // Near the crown the bins crowd and disagree: the cloth there is one smooth dome, not a point.
  let crown = 0;
  for (let i = 0; i < 16; i++) crown += k.radius(skull, (i / 16) * TWO_PI - Math.PI, 1.2) / 16;
  const R = (az: number, el: number): number => lerp(k.radius(skull, az, el), crown, smoothstep(0.95, 1.3, el)) + ease;
  // The face's oval in directions from the middle of the skull: elevation of its middle, half its height above and below, half its width.
  const elOf = (z: number): number => Math.atan2(z - k.c.z, 0.085 * s);
  const top = elOf(k.eyes.z + 0.052 * s);
  const chin = elOf(k.eyes.z - 0.128 * s);
  const el0 = (top + chin) / 2 + 0.06;
  const [Bt, Bb] = [top - el0, el0 - chin];
  const A = 0.8;
  const round01 = (az: number): number => Math.sqrt(Math.max(0, 1 - (az / A) ** 2));
  // The face's own surface, for the rim to lie on: the head mesh where it is skin.
  const faceR = (az: number, el: number): number => k.radius(k.scalp, az, el) + 0.004;
  // Columns: across the face as on a circle, then evenly round the back.
  const nF = 10;
  const azs: number[] = [];
  for (let i = 0; i <= nF; i++) azs.push(A * Math.sin(-Math.PI / 2 + (Math.PI * i) / nF));
  const nB = 22;
  for (let i = 1; i < nB; i++) azs.push(A + ((TWO_PI - 2 * A) * i) / nB);
  azs.push(-A + TWO_PI);
  const cols = azs.length - 1;
  const front = (i: number): boolean => i > 0 && i < nF;
  const head = b.bone('Bip01_Head');
  const neckBone = b.bone('Bip01_Neck');
  interface V { p: Vector3; n: Vector3; w: W; f: { theta: number; along: number; drape: number; ring: number }; tone: number }
  const point = (az: number, el: number, r: number): Vector3 => k.c.clone().addScaledVector(k.dir(az, el), r);
  const headW = (z: number): W => { const t = smoothstep(k.eyes.z - 0.1 * s, neckZ - 0.01, z); return mixW([[one(head), t], [one(neckBone), 1 - t]]); };
  const vert = (p: Vector3, az: number, drape: number, tone = 1, w?: W): V => ({ p, n: p.clone().sub(k.c).normalize(), w: w ?? headW(p.z), f: { theta: az, along: 1.9 - p.z, drape, ring: 0.06 }, tone });
  // Top: from the crown down to the oval's upper edge (at the sides and back, down to its middle).
  const nTop = 7;
  const topRows: V[][] = [];
  for (let j = 0; j <= nTop; j++) {
    const row: V[] = [];
    for (let i = 0; i <= cols; i++) {
      const az = Math.atan2(Math.sin(azs[i]), Math.cos(azs[i]));
      const edge = el0 + Bt * round01(Math.abs(az) < A ? az : A);
      const t = Math.pow(j / nTop, 0.85);
      const el = lerp(Math.PI / 2 - 0.03, edge, t);
      // At the rim the cloth comes onto the face; the last rows ease from the skull to it.
      const onFace = front(i) || Math.abs(az) < A + 0.01 ? smoothstep(0.6, 1, t) * round01(Math.min(Math.abs(az), A)) : 0;
      const r = lerp(R(az, el), Math.max(faceR(az, el), R(az, el) - 0.008), onFace);
      row.push(vert(point(az, el, r), azs[i], 0.25 + 0.2 * t));
    }
    topRows.push(row);
  }
  // Below: from the oval's lower edge (at the sides and back, its middle) down to the hem, as one fall of cloth.
  // At the back it follows the skull and the nape; from the chin it falls straight to the chest, a cone and not
  // a tube round the neck, in soft folds that deepen toward the hem. Placed round the body's axis, and kept off
  // the skull, the neck and the shoulders.
  const F = new Sections(b, [...b.body, ...b.head], (g, p) => g === 'torso' || (g.startsWith('arm') && p.z > shoulder - 0.12), k.eyes.z, shoulder - 0.32);
  const tg = torsoGrid(b);
  const q = new Vector3();
  const dd = new Vector3();
  // What the drape lies on: the body, or a robe or coat already worn over it.
  const on = (th: number, z: number): number => Math.max(F.at(th, z), fit.surface && z < (fit.collarTop?.(th) ?? neckZ) - 0.01 ? fit.surface(th, z) - 0.004 : 0);
  const nL = 12;
  // Longer at the chest and the back, short over the arms, a soft curve between.
  const hemAt = (th: number): number => shoulder - lerp(0.05, 0.2, Math.pow(Math.abs(Math.cos(th)), 1.5)) * s;
  const lowZ = k.eyes.z - 0.17 * s;
  const lower: V[][] = Array.from({ length: nL + 1 }, () => []);
  for (let i = 0; i <= cols; i++) {
    const az = Math.atan2(Math.sin(azs[i]), Math.cos(azs[i]));
    const edgeEl = el0 - Bb * round01(Math.abs(az) < A ? az : A);
    const P0 = point(az, edgeEl, front(i) ? Math.max(faceR(az, edgeEl), R(az, edgeEl) - 0.008) : R(az, edgeEl));
    const th0 = angle(P0);
    const rho0 = Math.hypot(P0.x, P0.y - AXIS_Y);
    const hz = hemAt(th0);
    const rhoHem = on(th0, hz) + 0.02;
    const back = smoothstep(0.2, -0.6, Math.cos(az));
    for (let j = 0; j <= nL; j++) {
      const t = j / nL;
      const z = lerp(P0.z, hz, Math.pow(t, lerp(1.15, 0.85, back)));
      // A cone from the edge to the hem; the back hugs the head and the nape for longer before it falls.
      let r = lerp(rho0, rhoHem, Math.pow(t, lerp(1, 1.6, back)));
      r = Math.max(r, on(th0, Math.min(z, lowZ)) * smoothstep(lowZ + 0.04, lowZ - 0.02, z) + 0.013, z < lowZ ? on(th0, z) + 0.013 : 0);
      const fold = 0.5 + 0.5 * Math.sin(th0 * 7 + phase[2] + 0.8 * Math.sin(th0 * 3 + phase[0]));
      const soft = 0.5 + 0.5 * Math.sin(th0 * 11 + phase[1]);
      r += 0.014 * Math.pow(t, 1.5) * fold * fold + 0.004 * Math.sin(Math.PI * Math.min(1, t * 1.6)) * soft * Math.max(0, Math.cos(az));
      const p = round(th0, r, z, new Vector3());
      // Kept off the skull and the jaw.
      dd.subVectors(p, k.c);
      const len = dd.length();
      const azh = Math.atan2(dd.x, -dd.y);
      const elh = Math.asin(Math.max(-1, Math.min(1, dd.z / len)));
      if (j > 0 && elh > -1.25) { const need = Math.max(R(azh, elh), faceR(azh, elh) + 0.006); if (len < need) p.copy(k.c).addScaledVector(dd, need / len); }
      // Weights: the head's down to the jaw, the neck's below it, then the body's under the drape.
      q.set(Math.round(Math.sin(th0) * F.at(th0, z) * 1e6) / 1e6, AXIS_Y - Math.cos(th0) * F.at(th0, z), z);
      const near = tg.grid.nearest(q);
      const torso = near < 0 ? one(b.bone('Bip01_Spine2')) : without(b, weightsOf(tg.owner[near][0], tg.owner[near][1]), HEAD_BONES, 'Bip01_Neck');
      const k0 = smoothstep(lowZ + 0.01, lowZ - 0.08, z);
      lower[j].push({ p, n: new Vector3(Math.sin(th0), -Math.cos(th0), 0.8).normalize(), w: mixW([[headW(z), 1 - k0], [torso, k0]]), f: { theta: azs[i], along: 1.9 - z, drape: 0.4 + 0.8 * t, ring: 0.04 }, tone: 1 });
    }
  }
  // Normals per part (the face's hole lies between the top and the under part).
  gridNormals(topRows, false);
  gridNormals(lower, false);
  // Where the two parts meet (everywhere but across the face) they share one normal, so no crease shows.
  for (let i = 0; i <= cols; i++) if (!front(i)) { const n = topRows[nTop][i].n.clone().add(lower[0][i].n).normalize(); topRows[nTop][i].n.copy(n); lower[0][i].n.copy(n); }
  for (const rows of [topRows, lower]) for (const row of rows) row[cols].n.copy(row[0].n);
  const quads = (rows: V[][]): void => {
    for (let j = 0; j < rows.length - 1; j++) for (let i = 0; i < cols; i++) {
      const [a, bb, c, d] = [rows[j][i], rows[j][i + 1], rows[j + 1][i + 1], rows[j + 1][i]];
      for (const v of [a, d, c, a, c, bb]) shape.vertex(v.p, v.n, v.w, v.f, v.tone);
    }
  };
  quads(topRows);
  quads(lower);
  const pole = k.c.clone().add(new Vector3(0, 0, R(0, Math.PI / 2 - 0.001)));
  for (let i = 0; i < cols; i++) for (const v of [topRows[0][i], topRows[0][i + 1], null]) shape.vertex(v ? v.p : pole, v ? v.n : new Vector3(0, 0, 1), one(head), v ? v.f : { ...topRows[0][i].f, along: 1.9 - pole.z }, 1);
  // Round the face the cloth's edge is turned under, so it has a soft thickness; the same under the hem.
  const rim: V[] = [];
  for (let i = 0; i <= nF; i++) rim.push(topRows[nTop][i]);
  for (let i = nF - 1; i > 0; i--) rim.push(lower[0][i]);
  for (let e = 0; e < rim.length; e++) {
    const [a, c] = [rim[e], rim[(e + 1) % rim.length]];
    const a2 = a.p.clone().addScaledVector(a.n, -0.006);
    const c2 = c.p.clone().addScaledVector(c.n, -0.006);
    for (const [p, v, tone] of [[a.p, a, 0.92], [c2, c, 0.55], [c.p, c, 0.92], [a.p, a, 0.92], [a2, a, 0.55], [c2, c, 0.55]] as const) shape.vertex(p, v.n, v.w, v.f, tone);
  }
  const hemRow = lower[nL];
  for (let i = 0; i < cols; i++) {
    const [a, c] = [hemRow[i], hemRow[i + 1]];
    const a2 = a.p.clone().addScaledVector(a.n, -0.007).setZ(a.p.z + 0.012);
    const c2 = c.p.clone().addScaledVector(c.n, -0.007).setZ(c.p.z + 0.012);
    for (const [p, v, tone] of [[a.p, a, 0.6], [c.p, c, 0.6], [c2, c, 0.4], [a.p, a, 0.6], [c2, c, 0.4], [a2, a, 0.4]] as const) shape.vertex(p, v.n.clone().negate(), v.w, v.f, tone);
  }
  m.skinned.push(shape);
  // Under the cloth nothing of the head, the neck or the shoulders is drawn: all of the head but the face.
  const d = new Vector3();
  for (const sk of [...b.body, ...b.head]) {
    const drop = new Uint8Array(sk.n);
    const isHead = b.head.includes(sk);
    for (let v = 0; v < sk.n; v++) {
      q.fromArray(sk.pos, v * 3);
      const grp = b.group(sk.dom[v]);
      if (isHead) {
        d.subVectors(q, k.c);
        const az = Math.atan2(d.x, -d.y);
        const el = Math.asin(Math.max(-1, Math.min(1, d.z / d.length())));
        const inOval = Math.abs(az) < A && el < el0 + Bt * round01(az) + 0.04 && el > el0 - Bb * round01(az) - 0.05;
        if (!inOval && q.z > lowZ - 0.03) drop[v] = 1;
      } else if (grp === 'torso' && q.z >= lowZ - 0.01) {
        // The neck and whatever collar stands up into the head part.
        const th = angle(q);
        if (Math.hypot(q.x, q.y - AXIS_Y) < F.at(th, Math.min(q.z, lowZ + 0.02)) + 0.03 || fit.isCloth?.(sk, v)) drop[v] = 1;
      } else if (grp === 'torso' || grp.startsWith('arm')) {
        const th = angle(q);
        const r = Math.hypot(q.x, q.y - AXIS_Y);
        if (q.z < lowZ - 0.01 && q.z > hemAt(th) + 0.04 && r < F.at(th, q.z) + 0.01 && (grp === 'torso' || q.z > shoulder - 0.06)) drop[v] = 1;
      }
    }
    m.drop.set(sk, drop);
  }
  m.head = 'all';
  m.hair = 'hide';
  return m;
}

/**
 * Close-cropped hair for a head that has no back: the robed man's body (`galabeya`) is a face
 * without a skull behind it, as its headcloth was taken off. A cap or turban on it would show
 * the inside of the face from behind; this dome, dark as cut hair, closes the head from the
 * hairline over the crown down to the nape. Null for a head that is whole.
 */
export function openHeadHair(b: Body, k: Skull): Shape | null {
  let behind = 0;
  for (const s of b.head) for (let v = 0; v < s.n; v++) if (s.pos[v * 3 + 1] - k.c.y > 0.03 && s.pos[v * 3 + 2] > k.c.z - 0.06) behind++;
  if (behind > 40) return null;
  const { made } = hat(b, k, { fabric: 'cotton', edge: { front: 0.66, side: -0.8, back: -1.3 }, ease: 0, hair: 'keep', ring: 0 });
  const shape = made.rigid[0].shape;
  // Cut hair, not cloth: very dark whatever the cap's colour, and no folds.
  for (let i = 0; i < shape.count; i++) { shape.tone[i] *= 0.045; shape.fold[i * 4 + 2] = 0; shape.fold[i * 4 + 3] = 0; }
  return shape;
}

/**
 * A cook's or a seller's apron: a bib on the chest and a skirt to above the knee, across the
 * front only, hung from a loop round the neck and tied behind at the waist. It lies on whatever
 * is worn under it (a robe, a shirt) and hides none of it.
 */
export function apron(b: Body, fit: Fit): Made {
  const m = empty();
  const neck = b.at('Bip01_Neck').z;
  const chest = b.at('Bip01_Spine2').z;
  const hips = hipsOf(b);
  const knee = b.at('Bip01_L_Calf').z;
  const top = lerp(chest, neck, 0.55);
  const waist = lerp(hips, chest, 0.42);
  const hem = knee + 0.09;
  const all = [...b.body, ...b.head];
  const F = new Sections(b, all, (g) => g === 'torso' || g.startsWith('leg'), neck + 0.05, hem - 0.03);
  const under = (th: number, z: number): number => Math.max(F.at(th, z), fit.surface?.(th, z) ?? 0);
  const tg = torsoGrid(b);
  const q = new Vector3();
  const torsoW = (th: number, z: number): W => {
    const k = tg.grid.nearest(round(th, F.at(th, z), z, q));
    if (k < 0) return one(b.bone('Bip01_Spine2'));
    const [s, v] = tg.owner[k];
    return without(b, weightsOf(s, v), HEAD_BONES, 'Bip01_Neck');
  };
  const thigh = { L: one(b.bone('Bip01_L_Thigh')), R: one(b.bone('Bip01_R_Thigh')) };
  const weight = (th: number, z: number, x: number): W => {
    // Over a robe or a coat it goes exactly as that does, or the cloth under it would come through in a stride.
    if (fit.weight) return fit.weight(th, z, F.at(th, z), x);
    if (z >= hips) return torsoW(th, z);
    // Below the hips it hangs from the waist and is pushed about by the thighs, each on its own side.
    const down = smoothstep(hips, hips - 0.2, z);
    const left = smoothstep(-0.1, 0.1, x);
    // Wholly the thigh's in front of it: a thigh that moves more than the cloth lying on it comes through the cloth.
    return mixW([[torsoW(th, hips + 0.01), 1 - down], [thigh.L, down * left], [thigh.R, down * (1 - left)]]);
  };
  // Half its width, as an angle round the body: a narrow bib, widening at the waist to wrap the hips.
  const half = (z: number): number => lerp(1.05, lerp(0.4, 0.52, smoothstep(top, waist, z)), smoothstep(waist - 0.07, waist + 0.03, z));
  const M = 14;
  const zs: number[] = [];
  for (let z = top; z > hem + 0.02; z -= 0.035) zs.push(z);
  zs.push(hem);
  const rows = zs.length;
  const r = new Float32Array(rows * (M + 1));
  for (let i = 0; i <= M; i++) for (let j = 0; j < rows; j++) {
    const z = zs[j];
    const th = (i / M * 2 - 1) * half(z);
    let v = under(th, z) + (fit.surface ? 0.014 : lerp(0.011, 0.02, smoothstep(hips, hips - 0.15, z)));
    // Cloth hangs: below the waist tie it comes in toward the body only gently, and stands a little off the thighs.
    if (j > 0 && z < waist) v = Math.max(v, r[(j - 1) * (M + 1) + i] - 0.1 * (zs[j - 1] - z));
    r[j * (M + 1) + i] = v;
  }
  interface V { p: Vector3; n: Vector3; w: W; f: { theta: number; along: number; drape: number; ring: number } }
  const grid: V[][] = zs.map((z, j) => Array.from({ length: M + 1 }, (_, i) => {
    const th = (i / M * 2 - 1) * half(z);
    // Soft folds in the skirt, none on the bib.
    const t = smoothstep(waist, hem, z);
    const p = round(th, r[j * (M + 1) + i] + 0.006 * t * (0.5 + 0.5 * Math.sin(th * 9 + 1.3)), z, new Vector3());
    return { p, n: new Vector3(), w: weight(th, z, p.x), f: { theta: th, along: 1.6 - z, drape: 0.2 + 0.6 * t, ring: 0.05 } };
  }));
  // An open panel: its edges have a neighbour on one side only.
  const du = new Vector3();
  const dv = new Vector3();
  for (let j = 0; j < rows; j++) for (let i = 0; i <= M; i++) {
    du.subVectors(grid[j][Math.min(i + 1, M)].p, grid[j][Math.max(i - 1, 0)].p);
    dv.subVectors(grid[Math.min(j + 1, rows - 1)][i].p, grid[Math.max(j - 1, 0)][i].p);
    const n = grid[j][i].n.crossVectors(dv, du).normalize();
    if (n.x * grid[j][i].p.x + n.y * (grid[j][i].p.y - AXIS_Y) < 0) n.negate();
  }
  const cloth = new Shape('cotton');
  for (let j = 0; j < rows - 1; j++) for (let i = 0; i < M; i++) {
    const [a, bb, c, d] = [grid[j][i], grid[j][i + 1], grid[j + 1][i + 1], grid[j + 1][i]];
    // A little darker along the hem and the bib's top edge, as a turned and stitched edge is.
    for (const v of [a, d, c, a, c, bb]) cloth.vertex(v.p, v.n, v.w, v.f, v.p.z < hem + 0.012 || v.p.z > top - 0.012 ? 0.86 : 1);
  }
  m.skinned.push(cloth);
  // The neck loop: from the bib's corners up over the collarbones and round the back of the neck.
  const strap = (th: number, z: number, lift = 0.006): { p: Vector3; out: Vector3; w: W } => {
    const p = round(th, under(th, z) + lift, z, new Vector3());
    return { p, out: new Vector3(Math.sin(th), -Math.cos(th), 0.35).normalize(), w: torsoW(th, z) };
  };
  const corner = half(top);
  const loop = [-1, 1].map((sd) => [strap(sd * corner, top - 0.01), strap(sd * lerp(corner, 0.75, 0.5), lerp(top, neck, 0.6)), strap(sd * 1.15, neck - 0.005), strap(sd * 2.1, neck + 0.012), strap(sd * 2.85, neck + 0.018)]);
  band(() => cloth, [...loop[0], ...loop[1].reverse()], () => 0.011, () => 0.0025, 0.1, 5);
  // The ties: from the skirt's top corners round the back, knotted in the middle.
  const side = half(waist - 0.05);
  const ties: { p: Vector3; out: Vector3; w: W }[] = [];
  for (let k = 0; k <= 12; k++) { const th = lerp(side - 0.06, Math.PI * 2 - side + 0.06, k / 12); ties.push(strap(th > Math.PI ? th - Math.PI * 2 : th, waist - 0.055, 0.005)); }
  band(() => cloth, ties, () => 0.012, () => 0.0025, 0.1, 5);
  const knot = round(Math.PI, under(Math.PI, waist - 0.055) + 0.012, waist - 0.055, new Vector3());
  const kw = torsoW(Math.PI, waist - 0.055);
  // Two short ends hang from the knot.
  for (const sd of [-1, 1]) band(() => cloth, [0, 0.5, 1].map((e) => ({ p: knot.clone().add(new Vector3(sd * (0.006 + 0.04 * e), 0.004 * e, -0.08 * e)), out: new Vector3(0, 1, 0), w: kw })), () => 0.009, () => 0.002, 0.1, 5);
  return m;
}

/** The garments made here, or null for one clothing.ts makes itself. */
export function tailored(g: string, b: Body, skull: () => Skull, seed: number, fit: Fit): Made | null {
  const knee = b.at('Bip01_L_Calf').z;
  const hips = hipsOf(b);
  switch (g) {
    case 'coat':
      return gown(b, { fabric: 'wool', ease: 0.016, hem: fit.cut === 'short' ? knee + 0.2 : knee + 0.03, collar: { back: 0.05, front: 0.012, ease: 0.01, thick: 0.004 }, cling: 0.12, flare: 0.07, folds: { count: 5, depth: 0.012 }, sleeve: { top: 0.01, cuff: 0.018, wrist: 0.98 }, front: 'buttons', pockets: true }, seed, fit);
    case 'puffer':
      return gown(b, { fabric: 'down', ease: 0.012, hem: fit.cut === 'long' ? knee + 0.16 : hips - 0.03, collar: { back: 0.06, front: 0.03, ease: 0.012, thick: 0.006 }, cling: 0.6, flare: 0, folds: { count: 0, depth: 0 }, sleeve: { top: 0.006, cuff: 0.016, wrist: 0.95, gathered: true }, quilt: { pitch: 0.1, puff: 0.012 }, front: 'zip' }, seed, fit);
    case 'galabeya':
      return gown(b, { fabric: 'cotton', ease: 0.02, hem: b.at('Bip01_L_Foot').z + 0.06, collar: { back: 0.04, front: 0.005, ease: 0.007, thick: 0.002 }, cling: 0.05, flare: 0.05, folds: { count: 9, depth: 0.022 }, sleeve: { top: 0.01, cuff: 0.035, wrist: 1 }, front: 'placket', step: 0.07 }, seed, fit);
    case 'swim-tunic':
      return gown(b, { fabric: 'lycra', ease: 0.012, hem: knee + 0.12, collar: { back: 0.035, front: 0.01, ease: 0.005 }, cling: 0.5, flare: 0.1, folds: { count: 7, depth: 0.012 }, sleeve: { top: 0.008, cuff: 0.008, wrist: 0.95 }, front: 'none' }, seed, fit);
    case 'apron':
      return apron(b, fit);
    case 'scarf':
      return scarf(b, seed, fit);
    case 'beanie':
    case 'bobble-beanie': {
      const k = skull();
      const { made, radii } = hat(b, k, { fabric: 'knit', edge: { front: 0.4, side: -0.06, back: -0.5 }, ease: 0.006, cuff: { height: 0.05, thick: 0.007 }, crown: g === 'beanie' ? 0.018 : 0.028, hair: 'tuck' });
      if (g === 'bobble-beanie') {
        const bob = new Shape('knit', true);
        const at = k.c.clone().add(new Vector3(0, 0.012, radii(0, Math.PI / 2 - 0.01) + 0.028));
        const w = one(b.bone('Bip01_Head'));
        for (let j = 0; j < 6; j++) for (let i = 0; i < 10; i++) {
          const P = (jj: number, ii: number): Vector3 => { const el = (jj / 6) * Math.PI - Math.PI / 2; const az = (ii / 10) * TWO_PI; return new Vector3(Math.cos(el) * Math.sin(az), Math.cos(el) * Math.cos(az), Math.sin(el)); };
          const c = [P(j, i), P(j, i + 1), P(j + 1, i + 1), P(j + 1, i)];
          for (const n of [c[0], c[2], c[1], c[0], c[3], c[2]]) bob.vertex(at.clone().addScaledVector(n, 0.036), n, w, { theta: (i / 10) * TWO_PI, along: j * 0.012, drape: 0, ring: 0.4 });
        }
        made.rigid.push({ bone: 'Bip01_Head', shape: bob });
      }
      return made;
    }
    case 'cap':
      // A taqiyah: close, flat on top.
      return hat(b, skull(), { fabric: 'cotton', edge: { front: 0.42, side: 0.06, back: -0.22 }, ease: 0.004, flat: 0.002, hair: 'tuck', ring: 0.1 }).made;
    case 'turban':
      return turban(b, skull(), seed);
    case 'helmet': {
      // A skating helmet: a hard shell standing off the head, with its chin strap.
      const k = skull();
      const edge = { front: 0.38, side: 0.1, back: -0.12 };
      const { made, radii } = hat(b, k, { fabric: 'plastic', edge, ease: 0.02, crown: 0.01, hair: 'tuck', ring: 0 });
      const strap = new Shape('rubber', true);
      const w = one(b.bone('Bip01_Head'));
      for (const sd of [-1, 1]) {
        const ear = k.c.clone().addScaledVector(k.dir(sd * 1.5, edgeOf(edge, sd * 1.5)), radii(sd * 1.5, edgeOf(edge, sd * 1.5)) - 0.006);
        const chin = k.c.clone().addScaledVector(k.dir(sd * 0.12, -0.9), k.radius(k.scalp, sd * 0.12, -0.9) + 0.005);
        const mid = ear.clone().lerp(chin, 0.5).add(new Vector3(sd * 0.012, -0.006, -0.008));
        band(() => strap, [ear, mid, chin].map((p) => ({ p, out: new Vector3(sd, -0.3, 0).normalize(), w })), () => 0.007, () => 0.002, 0, 4);
      }
      made.rigid.push({ bone: 'Bip01_Head', shape: strap });
      return made;
    }
    case 'headscarf':
      return headscarf(b, skull(), seed, fit);
    case 'swim-cap':
      return hat(b, skull(), { fabric: 'lycra', edge: { front: 0.42, side: -0.3, back: -0.7 }, ease: 0.003, hair: 'hide', ring: 0 }).made;
    default:
      return null;
  }
}
