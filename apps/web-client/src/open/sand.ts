import {
  BufferGeometry, Color, DoubleSide, Float32BufferAttribute, InstancedBufferAttribute, InstancedBufferGeometry, MeshStandardMaterial, Mesh, Points,
  ShaderMaterial, Vector2, type Texture, type WebGLProgramParametersWithUniforms,
} from 'three';
import type { Kit } from '../world/kit';
import { AIR, FOG_GLSL } from '../places/town-sky-dome';
import type { Stage } from '../render/stage';
import type { Disposables } from './dispose';
import { patch } from './patch';
import { GROUND_GLSL, TRAIL_GLSL, type Trail } from './trail';
import type { Point, Rect } from './types';

/**
 * Sand: the heights of a beach and of a field of dunes, the sand material that both wear,
 * sand streaming off the crests in the wind and plumes from spinning wheels.
 *
 * The shape of the sand is written in the shader, so it holds at any distance without a tiling
 * pattern: wind ripples a hand's width apart that only show close by, the long swells seen from a
 * dune top, the streaks down a slip face, wet sand, the wrack line and shells on a beach, quartz
 * that glints in a low sun and every track from the trail map. Given a kit, two photographs add
 * what a shader does badly: the grain of real sand underfoot and the patches of a beach seen from afar.
 */

// ---------------------------------------------------------------- beach

/** Height along a line through given (distance, height) points; flat beyond the ends. */
export function profile(points: readonly (readonly [number, number])[]): (s: number) => number {
  return (s) => {
    if (s <= points[0][0]) return points[0][1];
    for (let i = 1; i < points.length; i++) {
      const [s1, h1] = points[i];
      if (s <= s1) {
        const [s0, h0] = points[i - 1];
        const t = (s - s0) / (s1 - s0);
        // Eased at each point, so the beach bends rather than kinks.
        const k = t * t * (3 - 2 * t);
        return h0 + (h1 - h0) * (t * 0.5 + k * 0.5);
      }
    }
    return points[points.length - 1][1];
  };
}

export interface BeachOptions {
  /** (distance seaward, height) from the top of the beach out over the bed. */
  points: readonly (readonly [number, number])[];
  /** Which way is seaward: +1 when the sea is toward +x. Distances are measured along x. */
  seaward?: 1 | -1;
  /** Beach cusps: the waterline swings in and out by this much, metres, every `cuspEvery` metres along the shore. */
  cusps?: number;
  cuspEvery?: number;
  /** Where the cusps are felt, from and to a distance along x: only round the waterline. */
  cuspBand?: [number, number];
}

/** Marsa Sadaf (design 1.2): beach falling from 1.6 at x 30 to 0 at the waterline near x 94, the lagoon bed, the reef crest no shallower than 1.1 m, the drop-off. */
export const MARSA_SADAF_BEACH: BeachOptions = {
  points: [[30, 1.6], [56, 1.2], [80, 0.62], [92, 0.12], [95, -0.1], [96, -0.4], [112, -0.8], [128, -1.2], [150, -1.8], [156, -1.4], [158, -1.35], [178, -1.35], [182, -1.6], [190, -9]],
  cusps: 1.6, cuspEvery: 23, cuspBand: [70, 104],
};

/** A beach's height at any point. Along the shore it only varies by its cusps, so it can be laid along any coast that runs north to south. */
export function beach(o: BeachOptions): (x: number, z: number) => number {
  const h = profile(o.points);
  const sign = o.seaward ?? 1;
  const [b0, b1] = o.cuspBand ?? [-Infinity, Infinity];
  const amp = o.cusps ?? 0;
  const every = o.cuspEvery ?? 25;
  return (x, z) => {
    const s = x * sign;
    // Felt fully in the middle of the band, fading to nothing at its edges.
    const k = s <= b0 || s >= b1 ? 0 : Math.sin(((s - b0) / (b1 - b0)) * Math.PI);
    const swing = amp * k * (Math.sin((z / every) * Math.PI * 2) * 0.8 + Math.sin((z / every) * Math.PI * 5.3 + 1.3) * 0.2);
    return h(s - swing);
  };
}

// ---------------------------------------------------------------- dunes

/** One long ridge of a dune field. */
export interface Ridge {
  /** Where its crest runs, metres across the field from its origin (toward the slip side). */
  u: number;
  /** Crest height, metres: the highest it reaches. */
  height: number;
  /** The crest swings from side to side by this much, metres, every `wave` metres along it: an S, not a ruled line. */
  wiggle?: number;
  wave?: number;
  phase?: number;
  /** Where along the field (metres from its origin toward the crests' far end) the ridge starts and ends; for ever if left out. */
  v0?: number;
  v1?: number;
  /**
   * The crest rises to peaks and sinks to saddles along its length: by up to this share of its
   * height, every `swell` metres, peaking where `swellPhase` (radians) puts the sine's top.
   * Peaks are held level for a stretch so the highest point is exactly `height`.
   */
  dip?: number;
  swell?: number;
  swellPhase?: number;
}

export interface DuneOptions {
  /** The field's own (0, 0): crest offsets are measured from here. */
  origin: Point;
  /** Bearing of the crests, radians from north (-z) toward east (+x): NNW is -22.5 degrees. */
  trend: number;
  /** Slope of the side the wind climbs and of the slip face beyond the crest, degrees. */
  windward: number;
  slip: number;
  ridges: readonly Ridge[];
  /** A flat place on top of one crest, big enough to park and look out from. */
  pad?: { x: number; z: number; y: number; r: number };
  /** The dunes rise out of the plain between these two z: they do not reach into what lies north. */
  rise?: [number, number];
  /** The line where they rise wanders north and south by up to this much, metres, so it is never ruled straight. */
  riseWander?: number;
  /** Low swells of the sand floor between the ridges, metres (at most 0.4): a corridor is never a flat sheet. */
  floor?: number;
}

/** Siwa's sand sea (design 2.2, 2.5): ridges trending NNW to SSE, 12 degrees on the wind side, 32 on the slip face, up to 22 m, a pad on the big dune at (36, 178). */
export const SIWA_DUNES: DuneOptions = {
  origin: { x: 36, z: 178 },
  trend: (-22.5 * Math.PI) / 180,
  windward: 12,
  slip: 32,
  ridges: [
    { u: -265, height: 12, wiggle: 24, wave: 320, phase: 2.6, dip: 0.45, swell: 300, swellPhase: 0.4 },
    { u: -135, height: 16, wiggle: 22, wave: 330, phase: 1.7, dip: 0.42, swell: 320, swellPhase: 2.2 },
    { u: 0, height: 22, wiggle: 12, wave: 300, phase: 3.4, dip: 0.22, swell: 360, swellPhase: Math.PI / 2 },
    { u: 125, height: 14, wiggle: 22, wave: 310, phase: 4.1, dip: 0.42, swell: 300, swellPhase: 5.0 },
    { u: 238, height: 10, wiggle: 20, wave: 300, phase: 5.3, dip: 0.45, swell: 280, swellPhase: 1.1 },
  ],
  pad: { x: 36, z: 178, y: 22, r: 6 },
  rise: [128, 168],
  riseWander: 10,
  floor: 0.35,
};

const deg = (d: number): number => (d * Math.PI) / 180;

export interface DuneField {
  readonly options: DuneOptions;
  /** Ground height, metres. */
  height(x: number, z: number): number;
  /** Steepest slope at a point, degrees. */
  slope(x: number, z: number): number;
  /** Across and along the field at a point: u toward the slip side, v along the crests. */
  frame(x: number, z: number): { u: number; v: number };
  /** The ridge whose surface is highest at a point, and how far across from its crest the point lies, square to the crest (negative on the wind side). */
  nearest(x: number, z: number): { ridge: number; d: number } | null;
  /** Each ridge's crest inside `area` where it stands higher than `above`, sampled every `step` metres along it. */
  crests(area: Rect, step?: number, above?: number): { x: number; y: number; z: number }[][];
  /**
   * Where ridge `i`'s crest crosses `v` (across, u), how fast that changes along it (du/dv), and
   * how far either side of it the top is level (`w`, metres; 0 but at the pad, where the crest is a flat summit).
   */
  crest(i: number, v: number): { u: number; du: number; w: number };
  /** The wind's direction over the field (from the wind side across the crests), unit x and z. */
  readonly wind: Point;
}

const smooth = (a: number, b: number, x: number): number => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/**
 * A field of long dunes: each ridge is a triangle in section, a long gentle climb on the wind
 * side and the steep slip face past a sharp crest. The crest runs in an S, rises to peaks and
 * falls to saddles along its length, and the ridges rise out of the plain along a wandering
 * line. Distances across are taken square to the crest wherever it bends, so the faces keep
 * their angles on every curve.
 */
export function dunes(o: DuneOptions): DuneField {
  const tx = Math.sin(o.trend);
  const tz = -Math.cos(o.trend);
  // Across the crests, toward the slip side: the along direction turned a right angle clockwise.
  const nx = Math.cos(o.trend);
  const nz = Math.sin(o.trend);
  const tw = Math.tan(deg(o.windward));
  const ts = Math.tan(deg(o.slip));
  const [r0, r1] = o.rise ?? [-Infinity, -Infinity];
  const wander = o.riseWander ?? 0;
  const floor = Math.min(0.4, o.floor ?? 0);
  const pad = o.pad;

  const bend = (i: number, v: number): { u: number; du: number; ddu: number } => {
    const r = o.ridges[i];
    if (!r.wiggle) return { u: r.u, du: 0, ddu: 0 };
    const w = (Math.PI * 2) / (r.wave ?? 140);
    const ph = r.phase ?? 0;
    // A main swing and a small one at 1.7 times the pace: the S is never quite the same twice, and never bends tighter than the faces are long.
    const a = r.wiggle;
    const w2 = w * 1.7;
    const u = r.u + a * (Math.sin(v * w + ph) - Math.sin(ph)) + a * 0.12 * (Math.sin(v * w2 + ph * 1.7) - Math.sin(ph * 1.7));
    const du = a * w * Math.cos(v * w + ph) + a * 0.12 * w2 * Math.cos(v * w2 + ph * 1.7);
    const ddu = -a * w * w * Math.sin(v * w + ph) - a * 0.12 * w2 * w2 * Math.sin(v * w2 + ph * 1.7);
    return { u, du, ddu };
  };

  /** Signed distance from (u, v) to ridge i's crest line, and where along the ridge the nearest crest point is. */
  const across = (i: number, u: number, v: number): { d: number; v: number } => {
    let t = v;
    let b = bend(i, t);
    if (b.du !== 0 || b.ddu !== 0) {
      // Newton on the foot of the perpendicular from (u, v) to the curve (c(t), t).
      for (let k = 0; k < 4; k++) {
        const f = -(u - b.u) * b.du - (v - t);
        const df = b.du * b.du - (u - b.u) * b.ddu + 1;
        if (df <= 1e-6) break;
        t -= f / df;
        b = bend(i, t);
      }
    }
    const d = Math.hypot(u - b.u, v - t);
    return { d: u >= b.u ? d : -d, v: t };
  };
  // Peaks held level, saddles between.
  const along = (r: Ridge, v: number): number => {
    if (!r.dip) return 1;
    const s = 0.5 + 0.5 * Math.sin((v * Math.PI * 2) / (r.swell ?? 200) + (r.swellPhase ?? 0));
    return Math.min(1, 1 - r.dip + r.dip * 1.3 * s);
  };
  const ends = (r: Ridge, v: number): number => (r.v0 === undefined ? 1 : smooth(r.v0, r.v0 + 40, v)) * (r.v1 === undefined ? 1 : 1 - smooth(r.v1 - 40, r.v1, v));
  // How far north of `z` the dunes may begin at this x.
  const shift = (x: number): number => wander * (0.6 * Math.sin(x * 0.019 + 0.7) + 0.4 * Math.sin(x * 0.047 + 2.3));
  const rising = (x: number, z: number): number => (r0 === -Infinity ? 1 : smooth(r0 + shift(x), r1 + shift(x), z));
  // The pad is a broad flat summit on the crest of the ridge it stands on: for `pad.r` either
  // side of the pad the crest is widened into a level top `2 * pad.r` across, both faces moved
  // out by as much, the wind side rounding onto it, and the widening eases away along the ridge
  // over 40 m. So it reads as the dune's own summit, never as a plate set on it, and the climb runs straight onto it.
  // (Considered: a disc with its own rim; from any side it stood up as a round table.)
  const frame = (x: number, z: number): { u: number; v: number } => ({ u: (x - o.origin.x) * nx + (z - o.origin.z) * nz, v: (x - o.origin.x) * tx + (z - o.origin.z) * tz });
  const padAt = pad ? frame(pad.x, pad.z) : null;
  let padRidge = -1;
  const widen = (i: number, v: number): number => (i === padRidge && pad && padAt ? pad.r * (1 - smooth(pad.r, pad.r + 40, Math.abs(v - padAt.v))) : 0);
  /** Ridge i's height at a point, and the signed distance square to its crest. */
  const ridgeAt = (i: number, x: number, z: number, u: number, v: number): { h: number; d: number } => {
    const r = o.ridges[i];
    const { d, v: foot } = across(i, u, v);
    // The crest's height where the perpendicular meets it, so each face keeps its angle all the way down.
    const h = r.height * ends(r, foot) * along(r, foot) * rising(x, z);
    const w = widen(i, foot);
    // A summit's wind-side brink is rounded over `w` metres, the face moved out to keep the top
    // level for `w`; its slip-side brink stays a knife edge.
    const ww = w * 1.5;
    const e = d < -ww ? d + ww : d > w ? d - w : 0;
    if (w > 0 && d < -w) { const f = d + w; return { h: f > -w ? h - (tw * f * f) / (2 * w) : h + tw * (e + 0), d }; }
    return { h: e < 0 ? h + e * tw : h - e * ts, d };
  };
  const crest = (i: number, v: number): { u: number; du: number; w: number } => { const b = bend(i, v); return { u: b.u, du: b.du, w: widen(i, v) }; };
  if (pad && padAt) {
    let top = -Infinity;
    o.ridges.forEach((_, i) => { const h = ridgeAt(i, pad.x, pad.z, padAt.u, padAt.v).h; if (h > top) { top = h; padRidge = i; } });
  }
  // Where two surfaces meet in a hollow (a face and the floor, two faces) the sand rounds the
  // corner off over `k` metres of height, as it does at the foot of every slip face. Above `k`
  // the faces are untouched.
  const meet = (a: number, b: number, k = 0.8): number => { const q = Math.max(k - Math.abs(a - b), 0) / k; return Math.max(a, b) + (k * q * q) / 4; };
  const dunesAt = (x: number, z: number): number => {
    const { u, v } = frame(x, z);
    let h = -0.8;
    for (let i = 0; i < o.ridges.length; i++) h = meet(h, ridgeAt(i, x, z, u, v).h);
    return h;
  };
  // The corridors between ridges swell and sink a little, a few tens of metres across.
  const floorAt = (x: number, z: number): number => {
    if (!floor || r0 === -Infinity) return 0;
    const k = smooth(r1 + shift(x), r1 + shift(x) + 25, z);
    if (k <= 0) return 0;
    const s = 0.5 + 0.25 * Math.sin(x * 0.071 + z * 0.043) + 0.15 * Math.sin(x * -0.031 + z * 0.113 + 1.7) + 0.1 * Math.sin(x * 0.19 - z * 0.07 + 4.1);
    return floor * k * s * s;
  };
  const height = (x: number, z: number): number => {
    const d = dunesAt(x, z);
    const f = floorAt(x, z);
    // Out on the flat the ground is the floor alone: no rounding where there is nothing to meet.
    return d <= 0 && f === 0 ? 0 : meet(Math.max(d, 0), f, 0.4);
  };
  const slope = (x: number, z: number): number => {
    const e = 0.05;
    const gx = (height(x + e, z) - height(x - e, z)) / (2 * e);
    const gz = (height(x, z + e) - height(x, z - e)) / (2 * e);
    return (Math.atan(Math.hypot(gx, gz)) * 180) / Math.PI;
  };
  const nearest = (x: number, z: number): { ridge: number; d: number } | null => {
    const { u, v } = frame(x, z);
    let best = -1;
    let top = 0;
    let d = 0;
    for (let i = 0; i < o.ridges.length; i++) { const a = ridgeAt(i, x, z, u, v); if (a.h > top) { top = a.h; best = i; d = a.d; } }
    return best < 0 ? null : { ridge: best, d };
  };
  const crests = (area: Rect, step = 3, above = 2): { x: number; y: number; z: number }[][] => {
    const corners = [[area.x0, area.z0], [area.x1, area.z0], [area.x0, area.z1], [area.x1, area.z1]].map(([x, z]) => frame(x, z).v);
    const lo = Math.min(...corners);
    const hi = Math.max(...corners);
    return o.ridges.map((_, i) => {
      const line: { x: number; y: number; z: number }[] = [];
      for (let v = lo; v <= hi; v += step) {
        const u = crest(i, v).u;
        const x = o.origin.x + nx * u + tx * v;
        const z = o.origin.z + nz * u + tz * v;
        if (x < area.x0 || x > area.x1 || z < area.z0 || z > area.z1) continue;
        const y = height(x, z);
        if (y > above) line.push({ x, y, z });
      }
      return line;
    }).filter((l) => l.length > 1);
  };
  return { options: o, height, slope, frame, nearest, crests, crest, wind: { x: nx, z: nz } };
}

/**
 * The dune field as one mesh over `area`, a row of vertices every `step` metres of z, with
 * every crest cut sharp: in each row a vertex is put exactly on each crest and doubled, one copy
 * shaded as the wind side and one as the slip face, and the rows are stitched so that each
 * crest runs along triangle edges from row to row however it bends. So the brink is a clean
 * line in light and in shadow, never a bulge or a row of teeth. Positions are world metres; uv is world x and z.
 */
export function duneGeometry(field: DuneField, area: Rect, step = 1): BufferGeometry {
  const nxCount = Math.round((area.x1 - area.x0) / step);
  const nzCount = Math.round((area.z1 - area.z0) / step);
  const o = field.options;
  const tx = Math.sin(o.trend);
  const tz = -Math.cos(o.trend);
  const nx = Math.cos(o.trend);
  const nz = Math.sin(o.trend);

  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  let count = 0;
  const normalAt = (x: number, z: number): void => {
    const e = 0.2;
    const gx = (field.height(x + e, z) - field.height(x - e, z)) / (2 * e);
    const gz = (field.height(x, z + e) - field.height(x, z - e)) / (2 * e);
    const l = Math.hypot(gx, 1, gz);
    nor.push(-gx / l, 1 / l, -gz / l);
  };
  const add = (x: number, z: number, side: number): number => {
    pos.push(x, field.height(x, z), z);
    uv.push(x, z);
    // A crest vertex takes its normal a little way down its own side.
    normalAt(x + nx * side * 0.35, z + nz * side * 0.35);
    return count++;
  };

  /** One vertex of a row: where it is, its index, and for a crest its ridge and slip-side copy. */
  interface V { x: number; i: number; ridge: number; slip: number }
  const rows: V[][] = [];
  for (let j = 0; j <= nzCount; j++) {
    const z = area.z0 + j * step;
    const crestXs: { x: number; ridge: number; foot: boolean }[] = [];
    o.ridges.forEach((r, ri) => {
      // Solve for the place along the ridge whose crest lies on this row.
      let v = (z - o.origin.z - nz * r.u) / tz;
      for (let k = 0; k < 6; k++) { const c = field.crest(ri, v); v -= (o.origin.z + nz * c.u + tz * v - z) / (nz * c.du + tz); }
      const c = field.crest(ri, v);
      const x = o.origin.x + nx * c.u + tx * v;
      if (field.height(x, z) < 1) return;
      const n = field.nearest(x, z);
      if (!n || n.ridge !== ri) return;
      // Where the crest is a flat summit, its slip-side brink is the line to keep sharp, not its middle (the wind side is rounded).
      // Along a row a step in x moves (nx - tx du) across the bending crest.
      const off = c.w > 0.15 ? (c.w * Math.sqrt(1 + c.du * c.du)) / Math.max(0.2, nx - tx * c.du) : 0;
      // Each brink is found on the row itself: the last place out from the middle still level with it.
      const brink = (dir: number): number => {
        const top = field.height(x, z) - 0.01;
        let lo = x;
        let hi = x + dir * (off * 2 + 1.5);
        for (let n = 0; n < 24; n++) { const m = (lo + hi) / 2; if (field.height(m, z) >= top) lo = m; else hi = m; }
        return (lo + hi) / 2;
      };
      const lines: [number, number, boolean][] = off > 0 ? [[brink(1), ri * 5 + 2, false]] : [[x, ri * 5, false]];
      // And the foot of each face, where it rounds into the floor or the next dune: the first
      // place outward where the ground has lost half its fall. A line there keeps the hollow from
      // being cut across by triangles, which showed as a row of teeth in a low light.
      const crease = (from: number, dir: number): number | null => {
        const fall = (a: number): number => Math.abs(field.height(a + dir * 0.25, z) - field.height(a, z)) / 0.25;
        const face = fall(from + dir * 1.5);
        if (face < 0.05) return null;
        let a = from + dir * 1.5;
        for (let n = 0; n < 600 && fall(a) > face * 0.5; n++) a += dir * 0.25;
        if (fall(a) > face * 0.5) return null;
        let lo = a - dir * 0.25;
        let hi = a;
        for (let n = 0; n < 12; n++) { const m = (lo + hi) / 2; if (fall(m) > face * 0.5) lo = m; else hi = m; }
        return (lo + hi) / 2;
      };
      const windFoot = crease(lines[0][0], -1);
      const slipFoot = crease(lines[lines.length - 1][0], 1);
      if (windFoot !== null) lines.push([windFoot, ri * 5 + 3, true]);
      if (slipFoot !== null) lines.push([slipFoot, ri * 5 + 4, true]);
      for (const [lx, id, foot] of lines) if (lx > area.x0 + step * 0.3 && lx < area.x1 - step * 0.3) crestXs.push({ x: lx, ridge: id, foot });
    });
    const row: { x: number; ridge: number; foot: boolean }[] = [];
    for (let i = 0; i <= nxCount; i++) {
      const x = area.x0 + i * step;
      // A grid vertex too close to a line gives way to it, so no sliver is left beside the brink.
      if (i > 0 && i < nxCount && crestXs.some((c) => Math.abs(c.x - x) < step * 0.3)) continue;
      row.push({ x, ridge: -1, foot: false });
    }
    // Two lines closer than a few centimetres (a foot meeting the next dune's foot) are one.
    crestXs.sort((a, b) => a.x - b.x);
    for (const c of crestXs) if (!(c.foot && row.some((r) => r.ridge >= 0 && Math.abs(r.x - c.x) < 0.05))) row.push(c);
    row.sort((a, b) => a.x - b.x);
    // A foot is a line to stitch along but one surface: one vertex. A crest is two, one for each face.
    rows.push(row.map((p) => {
      if (p.ridge < 0) return { x: p.x, i: add(p.x, z, 0), ridge: -1, slip: -1 };
      if (p.foot) { const i = add(p.x, z, 0); return { x: p.x, i, ridge: p.ridge, slip: i }; }
      return { x: p.x, i: add(p.x, z, -1), ridge: p.ridge, slip: add(p.x, z, 1) };
    }));
  }

  const index: number[] = [];
  /**
   * Stitch one piece of a strip between two rows, each run sorted by x, into triangles facing up.
   * A piece starts just past one crest line and ends just before the next, so a crest vertex at
   * its left end gives its slip-side copy (or a summit's top) and one at its right end its wind
   * side. A crest met in only one of the two rows goes by which side of it the triangle lies.
   */
  const zip = (p: V[], zp: number, q: V[], zq: number, cutLeft: boolean, cutRight: boolean): void => {
    const lefts = cutLeft ? [p[0], q[0]] : [];
    const rights = cutRight ? [p[p.length - 1], q[q.length - 1]] : [];
    const tri = (a: V, za: number, b: V, zb: number, c: V, zc: number): void => {
      const cx = (a.x + b.x + c.x) / 3;
      const pick = (v: V): number => {
        if (v.ridge < 0) return v.i;
        if (lefts.includes(v)) return v.slip;
        if (rights.includes(v)) return v.i;
        return cx > v.x ? v.slip : v.i;
      };
      // Counter-clockwise seen from above: (b - a) x (c - a) points up.
      const up = (zb - za) * (c.x - a.x) - (b.x - a.x) * (zc - za);
      if (up > 0) index.push(pick(a), pick(b), pick(c));
      else index.push(pick(a), pick(c), pick(b));
    };
    let i = 0;
    let k = 0;
    while (i < p.length - 1 || k < q.length - 1) {
      const nextP = i < p.length - 1 ? p[i + 1].x : Infinity;
      const nextQ = k < q.length - 1 ? q[k + 1].x : Infinity;
      if (nextP <= nextQ) { tri(p[i], zp, p[i + 1], zp, q[k], zq); i++; } else { tri(p[i], zp, q[k + 1], zq, q[k], zq); k++; }
    }
  };
  for (let j = 0; j < nzCount; j++) {
    const a = rows[j];
    const b = rows[j + 1];
    const za = area.z0 + j * step;
    const zb = za + step;
    // Crest lines found in both rows, in order, cut the strip into pieces that each lie on one side of them.
    const cuts: [number, number][] = [];
    let last = -1;
    a.forEach((p, ia) => {
      if (p.ridge < 0) return;
      const ib = b.findIndex((q, k) => k > last && q.ridge === p.ridge);
      if (ib < 0) return;
      cuts.push([ia, ib]);
      last = ib;
    });
    let fromA = 0;
    let fromB = 0;
    cuts.push([a.length - 1, b.length - 1]);
    cuts.forEach(([ia, ib], n) => {
      zip(a.slice(fromA, ia + 1), za, b.slice(fromB, ib + 1), zb, n > 0, n < cuts.length - 1);
      fromA = ia;
      fromB = ib;
    });
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  g.computeBoundingSphere();
  return g;
}

/** Any height function as one mesh over `area`, a vertex every `step` metres, normals from the function itself; uv is world x and z. For a beach, or the plain round the dunes. */
export function groundGeometry(height: (x: number, z: number) => number, area: Rect, step = 1): BufferGeometry {
  const nx = Math.round((area.x1 - area.x0) / step);
  const nz = Math.round((area.z1 - area.z0) / step);
  const pos = new Float32Array((nx + 1) * (nz + 1) * 3);
  const nor = new Float32Array(pos.length);
  const uv = new Float32Array((nx + 1) * (nz + 1) * 2);
  const e = Math.min(0.25, step / 2);
  for (let j = 0, k = 0; j <= nz; j++) for (let i = 0; i <= nx; i++, k++) {
    const x = area.x0 + i * step;
    const z = area.z0 + j * step;
    pos.set([x, height(x, z), z], k * 3);
    const gx = (height(x + e, z) - height(x - e, z)) / (2 * e);
    const gz = (height(x, z + e) - height(x, z - e)) / (2 * e);
    const l = Math.hypot(gx, 1, gz);
    nor.set([-gx / l, 1 / l, -gz / l], k * 3);
    uv.set([x, z], k * 2);
  }
  const index: number[] = [];
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const a = j * (nx + 1) + i;
    index.push(a, a + nx + 1, a + 1, a + 1, a + nx + 1, a + nx + 2);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  return g;
}

// ---------------------------------------------------------------- the sand material

export interface SandOptions {
  /**
   * A beach has wet sand below `wetLine`, shells and a wrack line; dunes have none, and their
   * slip faces streak. `salt` is a salt flat's crust: white, buckled into polygons a metre or
   * so across with raised rims and dark cracks, grey-brown mud showing in places, sparkling
   * hard at a low sun; no ripples.
   */
  kind: 'beach' | 'dune' | 'salt';
  /** Colour of dry sand in full light (sRGB hex): Red Sea beach sand is pale cream, Siwa's dunes pale gold to apricot. */
  tone?: number;
  /** Depth of a footprint or a tyre's rut, metres. */
  prints?: number;
  /** Height of the waterline the wet sand reaches up to (beach). Changeable through `sand.uniforms.uSandWet`. */
  wetLine?: number;
}

/** Dry sand in full light when no tone is given. */
export const SAND_TONE = { beach: 0xf2e6cc, dune: 0xf0c68e, salt: 0xf2f0ea } as const;

const f3 = (v: number): string => v.toFixed(3);

/** Mean linear luminance of the photos, so their detail can be laid over any tone without changing it. */
const GRAIN_MEAN = 0.118;
const BROAD_MEAN = 0.245;

/**
 * A salt crust's polygons: for a point (in cell units), the distance to the nearest edge
 * between cells, a value 0..1 for its cell, and the distance to the cell's centre. The edges
 * wander (each cell's seed is moved by noise) so plates are not a regular honeycomb.
 */
const SALT_GLSL = /* glsl */ `
          vec3 saltCells( vec2 p ) {
            vec2 n = floor( p ), f = fract( p );
            vec2 mg, mr; float md = 8.0;
            for ( int j = -1; j <= 1; j++ ) for ( int i = -1; i <= 1; i++ ) {
              vec2 g = vec2( float( i ), float( j ) );
              vec2 r = g + ogHash2( n + g ) * 0.85 + 0.075 - f;
              float d = dot( r, r );
              if ( d < md ) { md = d; mr = r; mg = g; }
            }
            float ed = 8.0;
            for ( int j = -2; j <= 2; j++ ) for ( int i = -2; i <= 2; i++ ) {
              vec2 g = mg + vec2( float( i ), float( j ) );
              vec2 r = g + ogHash2( n + g ) * 0.85 + 0.075 - f;
              if ( dot( mr - r, mr - r ) > 1e-5 ) ed = min( ed, dot( 0.5 * ( mr + r ), normalize( r - mr ) ) );
            }
            return vec3( ed, ogHash( n + mg + 0.37 ), sqrt( md ) );
          }
          // Height of the crust, metres: the rim of each plate pushed up into a ridge, a groove
          // down the crack, the plate a shallow dish; its rims crooked.
          vec2 saltWarp( vec2 p ) { return p + vec2( ogNoise( p * 1.3 ), ogNoise( p * 1.3 + 4.0 ) ) * 0.18; }
          float saltHeight( vec2 p ) {
            vec3 c = saltCells( saltWarp( p ) / 0.9 );
            float e = c.x * 0.9;
            // Some cracks heal over or never opened: plates merge into bigger, odder ones, cracks end.
            float open_ = smoothstep( 0.3, 0.55, ogNoise( p * 1.1 + 3.0 ) );
            float rim = exp( -e * e / 0.004 ) * 0.025 * ( 0.3 + 1.1 * ogNoise( p * 2.3 + 1.0 ) ) * ( 0.35 + 0.65 * open_ );
            float groove = exp( -e * e / 0.0002 ) * 0.012 * open_;
            return rim - groove + c.z * 0.006;
          }`;

/** The GLSL of a sand material, and the key that names everything written into it. */
export function sandShader(o: { kind: 'beach' | 'dune' | 'salt'; tone: number; prints: number; trail: boolean }): { key: string; apply(s: WebGLProgramParametersWithUniforms): void } {
  const prints = o.trail && o.prints > 0;
  const tone = new Color(o.tone);
  const beachy = o.kind === 'beach';
  const salt = o.kind === 'salt';
  const key = `sand:${o.kind}:tone=${tone.getHexString()}:prints=${prints ? f3(o.prints) : 'off'}`;
  const v3 = `vec3( ${f3(tone.r)}, ${f3(tone.g)}, ${f3(tone.b)} )`;
  return {
    key,
    apply(s) {
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', `#include <common>\n${GROUND_GLSL}\n${prints ? TRAIL_GLSL : ''}
          uniform vec2 uSandWind;
          uniform float uSandWet, uSandGlint, uSandPhoto;
          uniform sampler2D uSandGrain, uSandGrainN, uSandBroad;
          // A wind ripple in section, 0 in the trough to 1 at the crest, against its phase: a long
          // gentle climb on the side the wind comes from and a shorter, steeper fall, smooth all through.
          // Returns the slope in height per unit of phase.
          float saRipSlope( float ph ) {
            float f = fract( ph );
            float g = f < 0.68 ? 0.5 * f / 0.68 : 0.5 + 0.5 * ( f - 0.68 ) / 0.32;
            float dg = f < 0.68 ? 0.5 / 0.68 : 0.5 / 0.32;
            return 3.14159 * sin( 6.28318 * g ) * dg;
          }
          float saLum( vec3 c ) { return dot( c, vec3( 0.2126, 0.7152, 0.0722 ) ); }${salt ? SALT_GLSL : ''}`)
        .replace('#include <color_fragment>', /* glsl */ `#include <color_fragment>
          vec3 saWp = ogWorld( -vViewPosition );
          vec3 saWn = normalize( ogWorldDir( normalize( vNormal ) ) );
          float saPx = length( fwidth( saWp ) );
          float saDist = length( saWp - cameraPosition );
          // Slip faces (32 degrees) against the wind side (12) and the flats.
          float saSteep = smoothstep( 0.07, 0.13, 1.0 - saWn.y );
          // Which way the ground faces against the wind: wind sides are pale and polished, slip faces finer and warmer.
          float saLee = clamp( dot( saWn.xz, uSandWind ) * 3.0, -1.0, 1.0 );
          float saN1 = ogNoise( saWp.xz * 0.021 ) * 0.6 + ogNoise( saWp.xz * 0.057 + 17.0 ) * 0.4;
          float saN2 = ogNoise( saWp.xz * 0.6 );
          vec3 saAlb = ${v3} * ( 0.94 + 0.12 * saN1 ) * ( 0.98 + 0.04 * saN2 );
          ${beachy || salt ? '' : `saAlb *= mix( vec3( 1.0 ), saLee > 0.0 ? vec3( 0.99, 0.95, 0.88 ) : vec3( 1.03, 1.025, 1.02 ), abs( saLee ) );`}
          // The photos, when the kit has handed them over: the aerial picture's patches far off,
          // the grain of real sand near, each laid over the tone by its own brightness only.
          if ( uSandPhoto > 0.5 ) {
            float b1 = saLum( texture2D( uSandBroad, saWp.xz / ${beachy ? '34.0' : '46.0'} ).rgb );
            float b2 = saLum( texture2D( uSandBroad, mat2( 0.8, -0.6, 0.6, 0.8 ) * saWp.xz / ${beachy ? '71.0' : '97.0'} + 0.31 ).rgb );
            saAlb *= mix( 1.0, ( b1 + b2 ) * 0.5 / ${f3(BROAD_MEAN)}, ${beachy ? '0.55' : salt ? '0.2' : '0.4'} );
            float near = 1.0 - smoothstep( 6.0, 22.0, saDist );
            if ( near > 0.0 ) {
              float g1 = saLum( texture2D( uSandGrain, saWp.xz / 0.85 ).rgb );
              float g2 = saLum( texture2D( uSandGrain, mat2( 0.6, 0.8, -0.8, 0.6 ) * saWp.xz / 2.1 + 0.57 ).rgb );
              saAlb *= mix( 1.0, clamp( ( g1 * 0.6 + g2 * 0.4 ) / ${f3(GRAIN_MEAN)}, 0.6, 1.5 ), ${salt ? '0.25' : '0.7'} * near );
            }
          }
          // Grain flows streak a slip face from brink to foot: soft lines running down the slope.
          vec2 saDown = normalize( saWn.xz + 1e-4 );
          float saStreak = ogNoise( vec2( dot( saWp.xz, vec2( -saDown.y, saDown.x ) ) * 0.9, dot( saWp.xz, saDown ) * 0.08 ) );
          saAlb *= mix( 1.0, 0.95 + 0.08 * saStreak, saSteep );
          ${beachy ? `
          // Wet sand below the swash line: darker, a little warmer and glossy; its edge ragged.
          float saWet = 1.0 - smoothstep( uSandWet - 0.06, uSandWet + 0.16, saWp.y + ( saN2 - 0.5 ) * 0.1 + ( ogNoise( saWp.xz * 0.15 ) - 0.5 ) * 0.12 );
          // Damp sand just above it, drying in patches.
          float saDamp = ( 1.0 - smoothstep( uSandWet + 0.1, uSandWet + 0.45, saWp.y + ( ogNoise( saWp.xz * 0.4 + 3.0 ) - 0.5 ) * 0.25 ) ) * ( 1.0 - saWet );
          // (Warmer it read as pink under a warm sky: wet sand is darker and cooler, the red goes first.)
          saAlb *= mix( vec3( 1.0 ), vec3( 0.4, 0.45, 0.47 ), saWet ) * ( 1.0 - 0.1 * saDamp );
          // Where the last swash stopped: a thin broken line of foam along the top of the wet.
          float saFoamY = uSandWet + 0.05 + ( saN2 - 0.5 ) * 0.1 + ( ogNoise( saWp.xz * 0.15 ) - 0.5 ) * 0.12;
          float saFoam = ( 1.0 - smoothstep( 0.004, 0.02, abs( saWp.y - saFoamY ) ) ) * smoothstep( 0.3, 0.6, ogNoise( saWp.xz * 2.1 + 5.0 ) ) * ( 1.0 - smoothstep( 0.05, 0.2, saPx ) );
          saAlb = mix( saAlb, vec3( 0.93, 0.95, 0.94 ), saFoam * 0.8 );
          // The last tide's wrack: a ragged band of darker grit and bits of weed above the damp.
          float saWrackY = uSandWet + 0.55 + ( ogNoise( saWp.xz * 0.09 ) - 0.5 ) * 0.25;
          float saWrack = ( 1.0 - smoothstep( 0.0, 0.1, abs( saWp.y - saWrackY ) ) ) * smoothstep( 0.45, 0.75, ogNoise( saWp.xz * 1.3 ) );
          saAlb *= 1.0 - 0.14 * saWrack;
          // Shells and bits of coral, a few to a square metre, thickest toward the water; seen only near.
          {
            vec2 sc = saWp.xz / 0.32;
            vec2 sid = floor( sc );
            float pick = ogHash( sid + 7.31 );
            float many = 0.975 - 0.03 * ( 1.0 - smoothstep( uSandWet, uSandWet + 0.9, saWp.y ) );
            if ( pick > many && saPx < 0.03 ) {
              vec2 at = ogHash2( sid ) * 0.6 + 0.2;
              vec2 dd = ( fract( sc ) - at ) * 0.32;
              float ang = ogHash( sid + 3.1 ) * 6.28;
              dd = mat2( cos( ang ), -sin( ang ), sin( ang ), cos( ang ) ) * dd;
              float size = 0.008 + 0.014 * ogHash( sid + 1.7 );
              float shell = 1.0 - smoothstep( size * 0.8, size, length( dd * vec2( 1.0, 1.6 ) ) );
              float kind = ogHash( sid + 5.5 );
              vec3 sCol = kind < 0.5 ? vec3( 0.95, 0.92, 0.86 ) : kind < 0.8 ? vec3( 0.93, 0.8, 0.74 ) : vec3( 0.74, 0.7, 0.62 );
              saAlb = mix( saAlb, sCol * mix( 1.0, 0.7, saWet ), shell * ( 1.0 - smoothstep( 0.012, 0.03, saPx ) ) );
            }
          }` : 'float saWet = 0.0;'}
          ${salt ? `
          // The crust: polygons a metre or so across (and finer ones inside them near by), each
          // plate's rim pushed up white and its crack dark; grey-brown mud in patches between plates.
          vec3 saV = saltCells( saltWarp( saWp.xz ) / 0.9 );
          vec3 saV2 = saltCells( saWp.xz / 0.32 + 7.7 );
          float saFine = 1.0 - smoothstep( 0.01, 0.03, saPx );
          float saOpen = smoothstep( 0.3, 0.55, ogNoise( saWp.xz * 1.1 + 3.0 ) );
          float saCrack = ( 1.0 - smoothstep( 0.0, ( 0.012 + 0.03 * ogNoise( saWp.xz * 1.7 ) ) + saPx * 1.2, saV.x * 0.9 ) ) * ( 1.0 - smoothstep( 0.03, 0.15, saPx ) ) * saOpen;
          float saCrack2 = ( 1.0 - smoothstep( 0.0, 0.035, saV2.x * 0.32 ) ) * saFine * 0.6;
          float saRim = ( 1.0 - smoothstep( 0.03, 0.16, saV.x * 0.9 ) ) * ( 0.35 + 0.65 * saOpen );
          float saMud = smoothstep( 0.62, 0.8, ogNoise( saWp.xz * 0.18 ) * 0.6 + ogNoise( saWp.xz * 0.9 ) * 0.4 );
          vec3 saPlate = saAlb * ( 0.93 + 0.1 * saV.y ) * mix( vec3( 1.0 ), vec3( 0.9, 0.88, 0.84 ), saMud * 0.6 );
          saPlate *= 1.0 + 0.05 * saRim;
          // Wind-blown sand and mud fill the cracks: brown-grey, lighter as they recede.
          float saFar = smoothstep( 0.005, 0.05, saPx );
          saAlb = mix( saPlate, vec3( 0.5, 0.45, 0.38 ), max( saCrack * ( 0.6 + 0.3 * saMud ), saCrack2 * 0.45 ) * ( 1.0 - 0.55 * saFar ) );
          // Seen from afar, the cracks are a faint grey mesh, not a flat white sheet.
          saAlb *= 1.0 - 0.06 * smoothstep( 0.04, 0.2, saPx ) * ( 1.0 - smoothstep( 0.4, 1.2, saPx ) );` : ''}
          ${prints ? 'vec4 saT = trailSample( saWp.xz );' : 'vec4 saT = vec4( 0.0 );'}
          float saM = clamp( saT.x, 0.0, 1.0 );
          // Turned sand is a shade darker: its ripples are broken and it is full of small shadows.
          saAlb *= 1.0 - saM * ( 0.1 + 0.12 * saWet );
          // The berm pushed up beside a rut or a print is loose, dry and catches the light.
          saAlb *= 1.0 + clamp( saT.w * 2.0, 0.0, 1.0 ) * 0.06;
          diffuseColor.rgb = saAlb;`)
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
          roughnessFactor = mix( ${salt ? '0.8' : '0.95'}, 0.3, saWet );`)
        .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
          metalnessFactor = 0.0;`)
        .replace('#include <normal_fragment_maps>', /* glsl */ `#include <normal_fragment_maps>
          {
            vec2 wind = uSandWind;
            vec2 slope = vec2( 0.0 );
            // Wind ripples 8 to 15 cm apart and a few millimetres high, in patches, their crests
            // wandering and forking. They are only a soft shading close by: gone by 25 m, and
            // faded before they are fine enough to shimmer. None on a slip face or in the wet.
            float calm = ( 1.0 - saSteep ) * ( 1.0 - saM ) * ( 1.0 - saWet )${salt ? ' * 0.0' : ''};
            // Spacing wanders over tens of metres: crowded in one place, spread out in the next. The
            // phase is the base spacing plus a smooth offset whose gradient does the crowding (a
            // spacing divided into the position would draw contour rings).
            const float LAMBDA0 = 0.11;
            float crowd = ogNoise( saWp.xz * 0.035 + 2.0 ) * 26.0 + ogNoise( saWp.xz * 0.11 + 9.0 ) * 5.0;
            float lambda = LAMBDA0;
            float nearR = calm * ( 1.0 - smoothstep( 9.0, 25.0, saDist ) ) * ( 1.0 - smoothstep( lambda * 0.12, lambda * 0.3, saPx ) );
            if ( nearR > 0.0 ) {
              // Crests bend over a metre or two and kink, fork and end over a few spacings: the
              // phase wanders at several scales, and each crest is broken where a noise drawn
              // long along it and short across it dips.
              vec2 along = vec2( -wind.y, wind.x );
              float warp = ogFbm( saWp.xz * 0.32 ) * 7.0 + ogNoise( saWp.xz * 1.15 ) * 1.7 + ogNoise( saWp.xz * 3.3 + 7.0 ) * 0.55;
              float ph = dot( saWp.xz, wind ) / LAMBDA0 + warp + crowd;
              vec2 cq = vec2( dot( saWp.xz, along ) * 2.2, ph * 0.9 );
              float broken = smoothstep( 0.18, 0.55, ogNoise( cq ) * 0.7 + ogNoise( cq * 2.3 + 5.0 ) * 0.3 );
              float patchy = 0.4 + 0.6 * smoothstep( 0.2, 0.65, ogNoise( saWp.xz * 0.09 + 4.0 ) * 0.6 + ogNoise( saWp.xz * 0.21 ) * 0.4 );
              // A couple of millimetres high, more in one stretch, less in the next: its slope, metres per metre.
              float tall = 0.55 + 0.9 * ogNoise( saWp.xz * 0.37 + 11.0 );
              slope += wind * saRipSlope( ph ) * ( 0.0022 / lambda ) * nearR * patchy * broken * tall;
              // Where the wind veered, a fainter set laid at an angle over the first.
              vec2 w2 = normalize( wind + along * 0.7 );
              float ph2 = dot( saWp.xz, w2 ) / ( LAMBDA0 * 1.25 ) + warp * 0.8 + crowd * 0.7 + 3.0;
              float cross_ = smoothstep( 0.55, 0.8, ogNoise( saWp.xz * 0.13 + 23.0 ) );
              slope += w2 * saRipSlope( ph2 ) * ( 0.0012 / lambda ) * nearR * cross_ * broken;
            }
            // Coarse ripples of grit, a metre or so apart, very low: they carry the pattern out to
            // 60 m where the fine ripples have gone, in long uneven streaks rather than rows.
            {
              float farR = calm * ( 1.0 - smoothstep( 30.0, 70.0, saDist ) ) * ( 1.0 - smoothstep( 0.08, 0.25, saPx ) );
              if ( farR > 0.0 ) {
                vec2 along = vec2( -wind.y, wind.x );
                const float L = 1.1;
                float ph3 = dot( saWp.xz, wind ) / L + ogNoise( saWp.xz * 0.02 + 5.0 ) * 9.0 + ogFbm( saWp.xz * 0.09 ) * 5.0 + ogNoise( saWp.xz * 0.4 ) * 0.8;
                float streaks = smoothstep( 0.35, 0.75, ogNoise( vec2( dot( saWp.xz, along ) * 0.25, ph3 * 0.35 ) ) );
                slope += wind * saRipSlope( ph3 ) * ( 0.0035 / L ) * farR * streaks;
              }
            }
            // Wide soft swells a few tens of metres across, and the long undulation beyond: a far
            // slope is never a flat colour.
            vec2 q = saWp.xz * 0.045;
            float a0 = ogNoise( q ), ax = ogNoise( q + vec2( 0.03, 0.0 ) ), az = ogNoise( q + vec2( 0.0, 0.03 ) );
            vec2 r = saWp.xz * 0.011;
            float b0 = ogNoise( r ), bx = ogNoise( r + vec2( 0.03, 0.0 ) ), bz = ogNoise( r + vec2( 0.0, 0.03 ) );
            slope += ( vec2( ax - a0, az - a0 ) * 0.8 + vec2( bx - b0, bz - b0 ) * 0.9 ) * ( 1.0 - saSteep * 0.8 )${salt ? ' * 0.3' : ''};${salt ? `
            // Each plate a shallow dish with its rim pushed up a couple of centimetres into a ridge,
            // the crack a groove down its middle; its surface knobbly. Tilt by the gradient of
            // the distance to the edge, taken by finite differences.
            {
              float fade = 1.0 - smoothstep( 0.05, 0.25, saPx );
              if ( fade > 0.0 ) {
                float e = 0.02;
                float h0 = saltHeight( saWp.xz ), hx = saltHeight( saWp.xz + vec2( e, 0.0 ) ), hz = saltHeight( saWp.xz + vec2( 0.0, e ) );
                slope += vec2( hx - h0, hz - h0 ) / e * fade;
                vec2 kq = saWp.xz * 14.0;
                float k0 = ogNoise( kq ), kx = ogNoise( kq + vec2( 0.2, 0.0 ) ), kz = ogNoise( kq + vec2( 0.0, 0.2 ) );
                slope += vec2( kx - k0, kz - k0 ) * 0.25 * saFine;
              }
            }` : ''}
            ${prints ? `// A print or a rut, ${o.prints} m deep, its walls catching the light across, its floor churned.
            slope += -saT.yz * ${f3(o.prints)};
            if ( saM > 0.01 ) {
              vec2 churn;
              if ( uSandPhoto > 0.5 ) churn = ( texture2D( uSandGrainN, saWp.xz / 0.85 ).xy * 2.0 - 1.0 ) * 0.6;
              else {
                vec2 cq = saWp.xz * 9.0;
                float c0 = ogNoise( cq ), cx = ogNoise( cq + vec2( 0.2, 0.0 ) ), cz = ogNoise( cq + vec2( 0.0, 0.2 ) );
                churn = vec2( cx - c0, cz - c0 ) * 0.9;
              }
              slope += churn * saM;
            }` : ''}
            normal = ogTilt( normal, slope );
          }`)
        .replace('#include <opaque_fragment>', /* glsl */ `{
            vec3 eye = normalize( saWp - cameraPosition );
            // Quartz catching a low sun: a scatter of sparks close by, none in the distance.
            float g = uSandGlint > 0.0 ? ogGlint( saWp, eye, 0.009, 0.0025, saPx ) * ( 1.0 - saWet ) * ( 1.0 - saM ) * uSandGlint * ( 1.0 - smoothstep( 6.0, 18.0, saDist ) ) : 0.0;${salt ? `
            // Salt crystals catch a low sun far more than quartz does, and further off; the
            // sparkle comes and goes as the light grazes, none in the cracks.
            float low = 0.0;
            #if NUM_DIR_LIGHTS > 0
              low = 1.0 - smoothstep( 0.25, 0.7, dot( normalize( directionalLights[ 0 ].direction ), viewMatrix[ 1 ].xyz ) );
            #endif
            g += uSandGlint > 0.0 ? ( ogGlint( saWp * 1.7, eye, 0.03, 0.008, saPx * 1.7 ) + ogGlint( saWp * 3.1 + 0.5, eye, 0.035, 0.01, saPx * 3.1 ) ) * ( 1.0 - saCrack ) * uSandGlint * ( 0.4 + 2.0 * low ) * ( 1.0 - smoothstep( 10.0, 36.0, saDist ) ) : 0.0;` : ''}
            vec3 incoming = reflectedLight.directDiffuse / max( diffuseColor.rgb, vec3( 0.05 ) );
            outgoingLight += incoming * g * vec3( 6.0, 5.7, 5.0 );
          }
          #include <opaque_fragment>`);
    },
  };
}

/** What every part of the sand needs from the place. */
export interface SandContext { stage: Stage; own: Disposables }

/** Where the sand's photographs come from: a place's kit. */
export type SandPhotos = Pick<Kit, 'texture'>;

/** One per sandy place: the materials share its wind and waterline, and read its trail. */
export class Sand {
  readonly uniforms = {
    /** The wind over the sand, unit x and z: ripples run across it, streamers and plumes go with it. */
    uSandWind: { value: new Vector2(1, 0) },
    uSandWet: { value: 0.25 },
    /** 0 turns the quartz glints off (by night, when nothing is low enough to catch). */
    uSandGlint: { value: 1 },
    /** 1 once the photographs have arrived (see `photos`). */
    uSandPhoto: { value: 0 },
    uSandGrain: { value: null as Texture | null },
    uSandGrainN: { value: null as Texture | null },
    uSandBroad: { value: null as Texture | null },
  };

  /** Settles when the photographs given to the constructor have arrived (at once when none were). */
  readonly ready: Promise<void>;

  /**
   * `o.kit`: lay the photographs over the sand (`sand_03` for the grain and for churned sand,
   * `aerial_beach_01` for the patches seen from afar). Without it the sand is all shader.
   */
  constructor(private readonly trail: Trail | null = null, wind: Point = { x: 1, z: 0 }, o: { kit?: SandPhotos } = {}) {
    this.uniforms.uSandWind.value.set(wind.x, wind.z).normalize();
    // The photographs only dress the sand: a kit without them (a test's) or one that fails to
    // fetch them leaves it all shader, and `ready` still settles. `photos` itself does reject.
    this.ready = typeof o.kit?.texture === 'function' ? this.photos(o.kit).catch(() => undefined) : Promise.resolve();
  }

  /** Fetch the photographs through a place's kit (which frees them with the place) and use them in every material of this sand. */
  async photos(kit: SandPhotos): Promise<void> {
    const [grain, grainN, broad] = await Promise.all([kit.texture('sand_03_color', true), kit.texture('sand_03_normal', false), kit.texture('aerial_beach_01_color', true)]);
    this.uniforms.uSandGrain.value = grain;
    this.uniforms.uSandGrainN.value = grainN;
    this.uniforms.uSandBroad.value = broad;
    this.uniforms.uSandPhoto.value = 1;
  }

  /** Sand all through: a new material, or `base` cloned and turned to sand (its colour is replaced; its maps are not read). */
  material(o: SandOptions, base?: MeshStandardMaterial): MeshStandardMaterial {
    const shader = sandShader({ kind: o.kind, tone: o.tone ?? SAND_TONE[o.kind], prints: o.prints ?? (o.kind === 'beach' ? 0.03 : o.kind === 'salt' ? 0.015 : 0.09), trail: !!this.trail });
    if (o.wetLine !== undefined) this.uniforms.uSandWet.value = o.wetLine;
    const plain = base ?? new MeshStandardMaterial({ name: 'sand', color: 0xffffff, roughness: 0.95, metalness: 0, envMapIntensity: 0.35 });
    const made = patch(plain, 'sand', shader.key, (s) => {
      Object.assign(s.uniforms, this.uniforms, this.trail?.uniforms ?? {});
      shader.apply(s);
    });
    if (!base) plain.dispose();
    return made;
  }
}

// ---------------------------------------------------------------- streamers off the crests

const STREAM_GLSL_VERTEX = /* glsl */ `
  attribute vec4 aStart; // crest point, and a seed
  attribute vec2 aSize;  // length down-wind, height
  uniform vec2 uWind;
  varying vec2 vUv;
  varying float vSeed, vDepth;
  varying vec3 vToEye;
  void main() {
    vec3 along = normalize( vec3( uWind.x, -0.08, uWind.y ) );
    vec3 toEye = normalize( cameraPosition - aStart.xyz );
    // Turned about its own long axis to face the eye, so a sheet of blown sand never shows its edge.
    vec3 side = normalize( cross( along, toEye ) );
    vec3 up = normalize( cross( side, along ) );
    if ( up.y < 0.0 ) up = -up;
    vec3 p = aStart.xyz + along * position.x * aSize.x + up * ( position.y - 0.12 ) * aSize.y * ( 0.5 + position.x );
    vUv = position.xy;
    vSeed = aStart.w;
    vToEye = toEye;
    vec4 mv = viewMatrix * vec4( p, 1.0 );
    vDepth = -mv.z;
    gl_Position = projectionMatrix * mv;
  }`;

/**
 * Sand streaming off the crests in the wind: a sheet a few metres long behind every few
 * metres of brink, blowing down-wind over the slip face. Bright where the low sun shines
 * through it, all in one draw.
 */
export class Streamers {
  readonly object: Mesh<InstancedBufferGeometry, ShaderMaterial>;

  constructor(c: SandContext, crests: readonly (readonly { x: number; y: number; z: number }[])[], o: { wind: Point; tone?: number; every?: number; seed?: number }) {
    const every = o.every ?? 3;
    const starts: number[] = [];
    const sizes: number[] = [];
    let seed = o.seed ?? 1;
    const next = (): number => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    for (const line of crests) {
      // Walk the crest, dropping a sheet every `every` metres of it.
      let due = 0;
      for (let i = 1; i < line.length; i++) {
        const a = line[i - 1];
        const b = line[i];
        const len = Math.hypot(b.x - a.x, b.z - a.z);
        for (; due < len; due += every) {
          const t = due / len;
          const y = a.y + (b.y - a.y) * t;
          // Taller crests stream further and higher.
          starts.push(a.x + (b.x - a.x) * t, y + 0.05, a.z + (b.z - a.z) * t, next());
          sizes.push(4 + next() * 5 + y * 0.12, 0.5 + next() * 0.9 + y * 0.02);
        }
        due -= len;
      }
    }
    const g = new InstancedBufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    g.setAttribute('aStart', new InstancedBufferAttribute(new Float32Array(starts), 4));
    g.setAttribute('aSize', new InstancedBufferAttribute(new Float32Array(sizes), 2));
    g.instanceCount = starts.length / 4;
    const tone = new Color(o.tone ?? 0xe0b07a);
    const m = new ShaderMaterial({
      uniforms: { ...AIR, uWind: { value: new Vector2(o.wind.x, o.wind.z).normalize() }, uTone: { value: tone }, uStrength: { value: 1 }, uTime: { value: 0 } },
      transparent: true, depthWrite: false, side: DoubleSide, fog: false,
      vertexShader: STREAM_GLSL_VERTEX,
      fragmentShader: /* glsl */ `
        uniform vec3 uTone, uZenith, uHorizon, uLightColor, uLight, uFog;
        uniform float uStrength, uTime, uFogDensity;
        varying vec2 vUv;
        varying float vSeed, vDepth;
        varying vec3 vToEye;
        ${FOG_GLSL}
        float h( vec2 p ) { return fract( sin( dot( p, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 ); }
        float n( vec2 p ) { vec2 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f );
          return mix( mix( h( i ), h( i + vec2( 1, 0 ) ), f.x ), mix( h( i + vec2( 0, 1 ) ), h( i + vec2( 1, 1 ) ), f.x ), f.y ); }
        void main() {
          float x = vUv.x;
          float y = vUv.y;
          // Thick at the brink, thinning and spreading as it blows out; lowest part densest.
          float env = smoothstep( 0.0, 0.08, x ) * pow( 1.0 - x, 1.4 ) * exp( -y * y * 5.0 ) * smoothstep( 0.0, 0.1, y + 0.02 );
          // Gusts of grains rushing down-wind.
          float t = uTime * ( 2.6 + vSeed );
          float d = n( vec2( x * 9.0 - t, y * 3.0 + vSeed * 40.0 ) ) * 0.65 + n( vec2( x * 23.0 - t * 1.7, y * 8.0 - vSeed * 13.0 ) ) * 0.35;
          float gust = 0.55 + 0.45 * sin( uTime * 0.7 + vSeed * 20.0 );
          float a = env * smoothstep( 0.35, 0.85, d ) * gust * uStrength * 0.42;
          if ( a < 0.003 ) discard;
          // Sunlit from behind it shines; otherwise it is sand in shade and sky.
          float back = pow( max( dot( uLight, -vToEye ), 0.0 ), 4.0 );
          vec3 col = uTone * ( mix( uHorizon, uZenith, 0.4 ) * 0.6 + uLightColor * ( 0.12 + 0.55 * back ) );
          col = mix( col, uFog, fogAmount( vDepth, uFogDensity ) );
          gl_FragColor = vec4( col, a * ( 1.0 - fogAmount( vDepth, uFogDensity ) * 0.5 ) );
        }`,
    });
    this.object = new Mesh(g, m);
    this.object.frustumCulled = false;
    this.object.name = 'sand streamers';
    this.object.renderOrder = 4;
    c.own.add(this);
  }

  /** How hard the wind blows sand off the crests, 0 calm to 1 the afternoon wind; and its clock. */
  update(now: number, strength = 1): void {
    this.object.material.uniforms.uTime.value = now;
    this.object.material.uniforms.uStrength.value = strength;
  }

  get count(): number { return this.object.geometry.instanceCount; }

  dispose(): void {
    this.object.geometry.dispose();
    this.object.material.dispose();
  }
}

// ---------------------------------------------------------------- plumes from wheels

const PLUMES = 160;

/** Sand thrown up by spinning or fast wheels: soft puffs that billow, drift down-wind and settle. One draw. */
export class Plumes {
  readonly object: Points<BufferGeometry, ShaderMaterial>;
  private readonly pos = new Float32Array(PLUMES * 3);
  private readonly vel = new Float32Array(PLUMES * 3);
  private readonly age = new Float32Array(PLUMES).fill(1);
  private readonly life = new Float32Array(PLUMES).fill(2);
  private readonly grow = new Float32Array(PLUMES).fill(1);
  private next = 0;
  private seed = 7;
  private readonly size = new Vector2();
  readonly wind = new Vector2(1, 0);

  constructor(private readonly c: SandContext, o: { tone?: number } = {}) {
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(this.pos, 3));
    g.setAttribute('aAge', new Float32BufferAttribute(new Float32Array(PLUMES).fill(1), 1));
    g.setAttribute('aGrow', new Float32BufferAttribute(new Float32Array(PLUMES).fill(1), 1));
    const m = new ShaderMaterial({
      uniforms: { ...AIR, uScale: { value: 800 }, uTone: { value: new Color(o.tone ?? 0xd8a66e) } },
      transparent: true, depthWrite: false, fog: false,
      vertexShader: /* glsl */ `
        attribute float aAge, aGrow;
        uniform float uScale;
        uniform vec3 uZenith, uHorizon, uLightColor, uLight, uTone;
        varying vec3 vCol;
        varying float vAlpha, vSeed;
        void main() {
          vec4 mv = viewMatrix * vec4( position, 1.0 );
          float a = clamp( aAge, 0.0, 1.0 );
          float size = mix( 0.35, 2.6, sqrt( a ) ) * aGrow;
          gl_PointSize = clamp( size * uScale / max( -mv.z, 0.2 ), 0.0, 384.0 );
          gl_Position = projectionMatrix * mv;
          vAlpha = aAge >= 1.0 ? 0.0 : smoothstep( 0.0, 0.05, a ) * pow( 1.0 - a, 1.3 ) * 0.5;
          vSeed = fract( position.x * 1.3 + position.z * 0.7 );
          vec3 toEye = normalize( cameraPosition - position );
          float back = pow( max( dot( uLight, -toEye ), 0.0 ), 4.0 );
          vCol = uTone * ( mix( uHorizon, uZenith, 0.4 ) * 0.7 + uLightColor * ( 0.2 + 0.45 * back ) );
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 vCol;
        varying float vAlpha, vSeed;
        float h( vec2 p ) { return fract( sin( dot( p, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 ); }
        float n( vec2 p ) { vec2 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f );
          return mix( mix( h( i ), h( i + vec2( 1, 0 ) ), f.x ), mix( h( i + vec2( 0, 1 ) ), h( i + vec2( 1, 1 ) ), f.x ), f.y ); }
        void main() {
          vec2 p = gl_PointCoord - 0.5;
          float r = length( p ) * 2.0;
          float billow = n( p * 4.0 + vSeed * 31.0 ) * 0.6 + n( p * 9.0 - vSeed * 7.0 ) * 0.4;
          float a = ( 1.0 - smoothstep( 0.3, 1.0, r ) ) * smoothstep( 0.2, 0.7, billow ) * vAlpha;
          if ( a < 0.003 ) discard;
          gl_FragColor = vec4( vCol, a );
        }`,
    });
    this.object = new Points(g, m);
    this.object.frustumCulled = false;
    this.object.name = 'sand plumes';
    this.object.renderOrder = 5;
    c.own.add(this);
  }

  /**
   * Throw sand up at (x, y, z), from a wheel moving at (vx, vz) m/s. `amount` 0..1: a wheel
   * spinning on a climb is 1, a fast run over soft sand a third. Call it every frame; it
   * thins itself out to the pool's size.
   */
  emit(x: number, y: number, z: number, vx: number, vz: number, amount: number, dt: number): void {
    const rate = 30 * amount;
    let n = Math.floor(rate * dt + this.rand());
    while (n-- > 0) {
      const i = this.next;
      this.next = (this.next + 1) % PLUMES;
      const j = i * 3;
      this.pos.set([x + (this.rand() - 0.5) * 0.4, y + 0.1, z + (this.rand() - 0.5) * 0.4], j);
      // Thrown back from the wheel and up.
      this.vel.set([-vx * 0.25 + (this.rand() - 0.5) * 1.2, 0.9 + this.rand() * 1.3 * amount, -vz * 0.25 + (this.rand() - 0.5) * 1.2], j);
      this.life[i] = 1.6 + this.rand() * 1.6;
      this.grow[i] = 0.6 + amount * 0.8;
      this.age[i] = 0;
    }
  }

  update(dt: number): void {
    const pos = this.object.geometry.getAttribute('position') as Float32BufferAttribute;
    const ages = this.object.geometry.getAttribute('aAge') as Float32BufferAttribute;
    const grows = this.object.geometry.getAttribute('aGrow') as Float32BufferAttribute;
    const drag = Math.exp(-1.6 * dt);
    for (let i = 0; i < PLUMES; i++) {
      if (this.age[i] >= 1) { ages.setX(i, 1); continue; }
      this.age[i] = Math.min(1, this.age[i] + dt / this.life[i]);
      const j = i * 3;
      this.vel[j] = this.vel[j] * drag + this.wind.x * 1.5 * (1 - drag);
      this.vel[j + 1] = this.vel[j + 1] * drag - 0.25 * dt;
      this.vel[j + 2] = this.vel[j + 2] * drag + this.wind.y * 1.5 * (1 - drag);
      for (let k = 0; k < 3; k++) this.pos[j + k] += this.vel[j + k] * dt;
      pos.setXYZ(i, this.pos[j], this.pos[j + 1], this.pos[j + 2]);
      ages.setX(i, this.age[i]);
      grows.setX(i, this.grow[i]);
    }
    pos.needsUpdate = ages.needsUpdate = grows.needsUpdate = true;
    this.c.stage.renderer.getDrawingBufferSize(this.size);
    this.object.material.uniforms.uScale.value = this.size.y / (2 * Math.tan((this.c.stage.camera.fov * Math.PI) / 360));
  }

  /** Puffs in the air, for the lab's numbers. */
  get alive(): number { let n = 0; for (const a of this.age) if (a < 1) n++; return n; }

  private rand(): number { this.seed = (this.seed * 16807) % 2147483647; return this.seed / 2147483647; }

  dispose(): void {
    this.object.geometry.dispose();
    this.object.material.dispose();
  }
}
