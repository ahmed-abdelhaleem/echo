import { Frame, rng, type V3 } from './batch';

/**
 * A Norway spruce under snow, built branch by branch into the batch: a straight trunk, whorls of
 * branches that leave it a little downward, sag along their length and turn up at the tip, each
 * a ragged spray of needles (dark beneath, lighter on top) with a ridge of snow lying along it,
 * the lowest branches longest. A dark core fills the gaps between whorls, so the tree is dense
 * and never stacked discs. Strung with hundreds of small warm bulbs and a star on top when asked.
 *
 * Every number comes from `seed`; the same tree is made every time.
 */

export interface SpruceOptions {
  /** Height to the leader's tip, metres. */
  h: number;
  seed: number;
  /** Small warm bulbs on the branches; 0 for an unlit tree. */
  bulbs?: number;
  /** A star on the leader. */
  star?: boolean;
  /** How much snow lies on the branches, 0..1. */
  snow?: number;
  /** Width against height (Norway spruce about 0.36). */
  spread?: number;
}

const NEEDLE: readonly number[] = [0x2b4a2f, 0x2f5134, 0x27442b, 0x34573a, 0x2a4930, 0x3a5a3a];
const UNDER = 0x15271a;
const CORE = 0x14261a;
const WARM: readonly V3[] = [[1.6, 0.82, 0.34], [1.5, 0.7, 0.28], [1.7, 1.2, 0.62]];

/**
 * Needles: a spray's uvs carry `NEEDLES` + how far out from its ridge (0 at the ridge, 1 at the
 * edge) in u and metres along it in v. The goods material draws fine needles in that (streaks
 * slanting out from the ridge, a ragged fringe at the edge cut out of the sheet), so a branch is
 * no longer a flat card; anything else of the goods keeps its uvs under it and is untouched.
 */
export const NEEDLES = 1000;

/** A quad, wound so that it faces `up` (+1: its normal points up; -1: down); uvs follow the corners. */
function faced(F: Frame, key: string, a: V3, b: V3, c: V3, d: V3, colour: number | V3, up: 1 | -1, uv?: [number, number][]): void {
  const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  const ny = e1[2] * e2[0] - e1[0] * e2[2];
  if (ny * up >= 0) F.quad(key, a, b, c, d, colour, uv); else F.quad(key, d, c, b, a, colour, uv ? [uv[3], uv[2], uv[1], uv[0]] : undefined);
}

export function spruce(F: Frame, x: number, y: number, z: number, o: SpruceOptions): void {
  const r = rng(o.seed);
  const h = o.h;
  const spread = o.spread ?? 0.36;
  const snow = o.snow ?? 1;
  const reach = h * spread;
  // Trunk and the dark core that fills the tree.
  F.cylinder('wood', x, y, z, h * 0.028, h * 0.2, 0x3a2a1e, 6, h * 0.022);
  F.cylinder('goods', x, y + h * 0.1, z, reach * 0.4, h * 0.82, CORE, 9, 0.02, false);
  const tips: { p: V3; side: V3; w: number }[] = [];
  // Whorls from a little above the ground to under the leader, closer together toward the top.
  let t = 0.09;
  let whorl = 0;
  while (t < 0.95) {
    const y0 = y + t * h;
    const left = 1 - t;
    const n = t > 0.82 ? 5 : t > 0.6 ? 6 + Math.floor(r() * 2) : 7 + Math.floor(r() * 3);
    const turn = r() * Math.PI * 2;
    for (let i = 0; i < n; i++) {
      const a = turn + (i / n) * Math.PI * 2 + (r() - 0.5) * 0.7;
      const sa = Math.sin(a);
      const ca = Math.cos(a);
      // Longest low down, a few short or broken, all a little different.
      const L = Math.max(0.12, reach * Math.pow(left, 0.92) * (0.72 + 0.45 * r()) + h * 0.015);
      const pitch = -0.28 + t * 0.55 + (r() - 0.5) * 0.2;
      const sag = (0.32 - t * 0.2) * (0.8 + 0.4 * r());
      const curl = 0.16 + 0.1 * r();
      const S = L > 1.2 ? 6 : L > 0.5 ? 4 : 3;
      const P = (u: number): V3 => {
        const d = u * L;
        return [x + sa * d, y0 + Math.sin(pitch) * d - sag * L * u * u + curl * L * u * u * u, z + ca * d];
      };
      const col = NEEDLE[Math.floor(r() * NEEDLE.length)];
      // The branch's own spray along its axis, narrow…
      const ws = tent(F, r, P, sa, ca, L * 0.13, S, col, snow > 0 && t < 0.93 && r() < 0.5 + 0.5 * snow ? snow : 0);
      // …and side shoots off it all along, angled forward and drooping, shorter toward the tip:
      // the feathered, ragged outline of a real spruce branch.
      for (let k = 1; k < S; k++) {
        const u = k / S;
        const base = P(u);
        for (const side of [-1, 1]) {
          if (r() < 0.12) continue;
          const ls = L * (0.42 - 0.26 * u) * (0.7 + 0.5 * r());
          if (ls < 0.06) continue;
          const b = a + side * (0.85 + 0.35 * r());
          const sb = Math.sin(b);
          const cb = Math.cos(b);
          const droop = 0.25 + 0.25 * r();
          const Q = (v: number): V3 => {
            const d = v * ls;
            return [base[0] + sb * d, base[1] - droop * ls * v * v - 0.02, base[2] + cb * d];
          };
          tent(F, r, Q, sb, cb, ls * 0.34, ls > 0.35 ? 3 : 2, NEEDLE[Math.floor(r() * NEEDLE.length)], snow > 0 && t < 0.93 && r() < 0.25 + 0.5 * snow ? snow * 0.8 : 0);
        }
      }
      // (No hanging twigs: drawn as sheets under the branch they read as dark cards inside the tree.)
      const sx = ca;
      const sz = -sa;
      if (L > 0.3) tips.push({ p: P(0.6 + 0.35 * r()), side: [sx, 0, sz], w: L * 0.3 });
      if (L > 0.8) tips.push({ p: P(0.35 + 0.2 * r()), side: [sx, 0, sz], w: L * 0.4 });
      void ws;
    }
    whorl++;
    t += (0.034 - 0.01 * t) * (0.85 + 0.3 * r());
  }
  // The leader: a narrow spike of needles to the top.
  const top = y + h;
  F.cylinder('goods', x, y + 0.92 * h, z, reach * 0.09, h * 0.08, NEEDLE[0], 6, 0.01);
  F.cylinder('snow', x, y + 0.945 * h, z, reach * 0.055, h * 0.02, 0xffffff, 6, reach * 0.02, false);
  // Bulbs: small, warm, on the branches near their ends and along them.
  const bulbs = o.bulbs ?? 0;
  const size = Math.min(0.07, Math.max(0.028, h * 0.0045));
  for (let i = 0; i < bulbs && tips.length; i++) {
    const tip = tips[Math.floor(r() * tips.length)];
    const off = (r() - 0.5) * tip.w * 1.2;
    const c = WARM[i % 7 === 0 ? 2 : Math.floor(r() * 2)];
    F.box('glow', tip.p[0] + tip.side[0] * off, tip.p[1] - 0.04 - r() * 0.06, tip.p[2] + tip.side[2] * off, size, size * 1.2, size, c, r() * 3);
  }
  if (o.star) star(F, x, top + h * 0.025, z, Math.max(0.12, h * 0.045));
  void whorl;
}

/**
 * A spray of needles along the curve `P` (0..1), facing `sa, ca` along the ground: a ragged tent,
 * lighter on top, dark beneath, with a soft ridge of snow on it when `snow` is over 0. Returns
 * the half-widths along it.
 */
function tent(F: Frame, r: () => number, P: (u: number) => V3, sa: number, ca: number, width: number, S: number, col: number, snow: number): number[] {
  const sx = ca;
  const sz = -sa;
  const ridge: V3[] = [];
  const lft: V3[] = [];
  const rgt: V3[] = [];
  const ws: number[] = [];
  for (let k = 0; k <= S; k++) {
    const u = k / S;
    const p = P(u);
    // Widest past the middle, pointed at the tip, ragged: every other section reaches out further.
    const w = width * Math.pow(Math.sin(Math.PI * Math.min(1, 0.12 + u * 0.94)), 0.6) * (k % 2 ? 1.0 : 0.65 + 0.25 * r()) + 0.012;
    const drop = w * (0.5 + 0.3 * r());
    ridge.push(p);
    lft.push([p[0] + sx * w, p[1] - drop, p[2] + sz * w]);
    rgt.push([p[0] - sx * w, p[1] - drop, p[2] - sz * w]);
    ws.push(w);
  }
  // Metres along the ridge, for the needles' rows.
  const along: number[] = [0];
  for (let k = 1; k <= S; k++) along.push(along[k - 1] + Math.hypot(ridge[k][0] - ridge[k - 1][0], ridge[k][1] - ridge[k - 1][1], ridge[k][2] - ridge[k - 1][2]));
  const o = r() * 7;
  for (let k = 0; k < S; k++) {
    const a0 = along[k] + o;
    const a1 = along[k + 1] + o;
    const edge: [number, number][] = [[NEEDLES + 1, a0], [NEEDLES + 1, a1], [NEEDLES, a1], [NEEDLES, a0]];
    const edgeR: [number, number][] = [[NEEDLES, a0], [NEEDLES, a1], [NEEDLES + 1, a1], [NEEDLES + 1, a0]];
    faced(F, 'goods', lft[k], lft[k + 1], ridge[k + 1], ridge[k], col, 1, edge);
    faced(F, 'goods', ridge[k], ridge[k + 1], rgt[k + 1], rgt[k], col, 1, edgeR);
    faced(F, 'goods', lft[k], lft[k + 1], ridge[k + 1], ridge[k], UNDER, -1, edge);
    faced(F, 'goods', ridge[k], ridge[k + 1], rgt[k + 1], rgt[k], UNDER, -1, edgeR);
  }
  if (snow > 0) {
    for (let k = 0; k < S; k++) {
      const lift = (k2: number): number => (0.018 + 0.05 * snow * width / 0.3) * Math.sin(Math.PI * Math.min(1, (k2 / S) * 1.1 + 0.05)) + 0.01;
      const a0: V3 = [ridge[k][0], ridge[k][1] + lift(k), ridge[k][2]];
      const a1: V3 = [ridge[k + 1][0], ridge[k + 1][1] + lift(k + 1), ridge[k + 1][2]];
      const f = 0.62;
      const L0: V3 = [ridge[k][0] + (lft[k][0] - ridge[k][0]) * f, ridge[k][1] + (lft[k][1] - ridge[k][1]) * f + 0.01, ridge[k][2] + (lft[k][2] - ridge[k][2]) * f];
      const L1: V3 = [ridge[k + 1][0] + (lft[k + 1][0] - ridge[k + 1][0]) * f, ridge[k + 1][1] + (lft[k + 1][1] - ridge[k + 1][1]) * f + 0.01, ridge[k + 1][2] + (lft[k + 1][2] - ridge[k + 1][2]) * f];
      const R0: V3 = [ridge[k][0] + (rgt[k][0] - ridge[k][0]) * f, ridge[k][1] + (rgt[k][1] - ridge[k][1]) * f + 0.01, ridge[k][2] + (rgt[k][2] - ridge[k][2]) * f];
      const R1: V3 = [ridge[k + 1][0] + (rgt[k + 1][0] - ridge[k + 1][0]) * f, ridge[k + 1][1] + (rgt[k + 1][1] - ridge[k + 1][1]) * f + 0.01, ridge[k + 1][2] + (rgt[k + 1][2] - ridge[k + 1][2]) * f];
      faced(F, 'snow', L0, L1, a1, a0, 0xffffff, 1);
      faced(F, 'snow', a0, a1, R1, R0, 0xffffff, 1);
    }
  }
  return ws;
}

/** A five-pointed star standing upright, seen from both sides, glowing. */
export function star(F: Frame, x: number, y: number, z: number, R: number): void {
  const pts: V3[] = [];
  for (let k = 0; k < 10; k++) {
    const a = (k / 10) * Math.PI * 2;
    const rr = k % 2 ? R * 0.42 : R;
    pts.push([x + Math.sin(a) * rr, y + Math.cos(a) * rr, z]);
  }
  const t = R * 0.18;
  const front: V3 = [x, y, z + t];
  const back: V3 = [x, y, z - t];
  const col: V3 = [2.2, 1.9, 1.2];
  for (let k = 0; k < 10; k++) {
    const a = pts[k];
    const b = pts[(k + 1) % 10];
    F.tri('glow', front, b, a, col);
    F.tri('glow', back, a, b, col);
  }
  // A smaller one across it, so it reads from every side.
  for (let k = 0; k < 10; k++) {
    const a0 = (k / 10) * Math.PI * 2;
    const a1 = ((k + 1) / 10) * Math.PI * 2;
    const r0 = k % 2 ? R * 0.3 : R * 0.7;
    const r1 = (k + 1) % 2 ? R * 0.3 : R * 0.7;
    const p0: V3 = [x, y + Math.cos(a0) * r0, z + Math.sin(a0) * r0];
    const p1: V3 = [x, y + Math.cos(a1) * r1, z + Math.sin(a1) * r1];
    F.tri('glow', [x + t, y, z], p0, p1, col);
    F.tri('glow', [x - t, y, z], p1, p0, col);
  }
}
