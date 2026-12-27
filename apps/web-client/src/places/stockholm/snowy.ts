import { BufferGeometry, Float32BufferAttribute } from 'three';
import { Frame, rng, type V3 } from './batch';

/**
 * Snow after days of it, as geometry in the batch: soft pillows on sills, benches and saddles,
 * rolls along eaves and rails that hang over the edge, drifts heaped against the foot of walls,
 * and the broken clods a plough throws up. All in the solid snow material ('snow'), lumpy and
 * never twice the same (a seed each).
 */

/** A quad wound to face up (normal y >= 0) or down. */
function up(F: Frame, key: string, a: V3, b: V3, c: V3, d: V3, colour: number | V3, dir: 1 | -1 = 1): void {
  const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  const ny = e1[2] * e2[0] - e1[0] * e2[2];
  if (ny * dir >= 0) F.quad(key, a, b, c, d, colour); else F.quad(key, d, c, b, a, colour);
}

/** A quad wound to face away from `c`. */
function away(F: Frame, key: string, a: V3, b: V3, q: V3, d: V3, c: V3, colour: number | V3 = 0xffffff): void {
  const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const e2 = [q[0] - a[0], q[1] - a[1], q[2] - a[2]];
  const n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
  const m = [(a[0] + q[0]) / 2 - c[0], (a[1] + q[1]) / 2 - c[1], (a[2] + q[2]) / 2 - c[2]];
  if (n[0] * m[0] + n[1] * m[1] + n[2] * m[2] >= 0) F.quad(key, a, b, q, d, colour); else F.quad(key, d, q, b, a, colour);
}

/** A sub-frame of F at its local (lx, ly, lz), turned `turn` further. */
export const sub = (F: Frame, lx: number, ly: number, lz: number, turn = 0): Frame => new Frame(F.batch, F.wx(lx, lz), F.y + ly, F.wz(lx, lz), F.yaw + turn);

/**
 * A pillow of snow lying on a top w (along local x) by d (along z), centred on the frame's
 * origin, its underside at y = 0: thick in the middle, round-shouldered, hanging a little over
 * the edges, lumpy along its length.
 */
export function pillow(F: Frame, w: number, d: number, h: number, seed: number, o: { over?: number; droop?: number; key?: string } = {}): void {
  const r = rng(seed);
  const key = o.key ?? 'snow';
  const over = o.over ?? Math.min(0.04, d * 0.2);
  const droop = o.droop ?? h * 0.4;
  const k = Math.max(2, Math.ceil(w / 0.32));
  // Section across d: five points, rounded.
  const across = [[-d / 2 - over, -droop], [-d / 2 + d * 0.18, 0.72], [0, 1], [d / 2 - d * 0.18, 0.72], [d / 2 + over, -droop]] as const;
  const sections: V3[][] = [];
  for (let i = 0; i <= k; i++) {
    const u = i / k;
    const end = Math.min(u, 1 - u) * k;
    const taper = Math.min(1, 0.35 + end * 0.65);
    const lump = 0.78 + 0.44 * r();
    const x = -w / 2 - over + u * (w + 2 * over) + (i > 0 && i < k ? (r() - 0.5) * 0.04 : 0);
    sections.push(across.map(([z, f], j) => [x, (j === 0 || j === 4 ? f : f * h * lump * taper), z * (j === 0 || j === 4 ? 1 : taper * 0.98 + 0.02)] as V3));
  }
  for (let i = 0; i < k; i++) for (let j = 0; j < 4; j++) up(F, key, sections[i][j], sections[i + 1][j], sections[i + 1][j + 1], sections[i][j + 1], 0xffffff);
  // Rounded ends.
  for (const [s, sign] of [[sections[0], -1], [sections[k], 1]] as const) {
    const tipX = s[2][0] + sign * Math.min(0.06, h);
    const tip: V3 = [tipX, s[2][1] * 0.45, 0];
    for (let j = 0; j < 4; j++) {
      if (sign < 0) F.tri(key, s[j], s[j + 1], tip, 0xffffff); else F.tri(key, s[j + 1], s[j], tip, 0xffffff);
    }
  }
}

/**
 * A roll of snow along an edge from a to b (local points of F): a lumpy half-round that sits on
 * the edge and curls over it toward `out` (a horizontal unit vector, local), as snow does on
 * eaves, rails and walls after days of it.
 */
export function roll(F: Frame, a: V3, b: V3, radius: number, seed: number, out: [number, number] = [0, 0], o: { step?: number; gaps?: number } = {}): void {
  const r = rng(seed);
  const len = Math.hypot(b[0] - a[0], b[2] - a[2], b[1] - a[1]);
  const k = Math.max(1, Math.ceil(len / (o.step ?? 0.6)));
  const tx = (b[0] - a[0]) / len;
  const tz = (b[2] - a[2]) / len;
  // Across: level, perpendicular to the run.
  const nx = -tz;
  const nz = tx;
  const bias = out[0] * nx + out[1] * nz;
  const ring = [-0.25, 0.6, 1.57, 2.5, 3.4];
  let gap = false;
  let prev: V3[] | null = null;
  let prevC: V3 | null = null;
  for (let i = 0; i <= k; i++) {
    const u = i / k;
    const end = Math.min(u, 1 - u) * len;
    const taper = Math.min(1, 0.3 + end / Math.max(radius * 3, 0.05));
    const rr = radius * (0.7 + 0.6 * r()) * taper;
    const c: V3 = [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u];
    // Squashed: wider than high, leaning outward.
    const pts = ring.map((ang) => {
      const sx = Math.cos(ang) * rr * 1.25;
      const sy = Math.sin(ang) * rr * 0.85;
      const lean = sy > 0 ? 0 : bias * rr * 0.4;
      return [c[0] + nx * (sx + lean + bias * rr * 0.25), c[1] + Math.max(sy, -rr * 0.55), c[2] + nz * (sx + lean + bias * rr * 0.25)] as V3;
    });
    const skip = gap;
    if (o.gaps && r() < o.gaps) gap = !gap;
    const mid: V3 = [c[0], c[1] - rr * 0.3, c[2]];
    if (prev && prevC && !skip) {
      const cc: V3 = [(mid[0] + prevC[0]) / 2, (mid[1] + prevC[1]) / 2, (mid[2] + prevC[2]) / 2];
      for (let j = 0; j + 1 < ring.length; j++) away(F, 'snow', prev[j + 1], pts[j + 1], pts[j], prev[j], cc);
    }
    prev = pts;
    prevC = mid;
  }
}

/**
 * Snow heaped against the foot of a wall: along local x from 0 to `len`, reaching out to z =
 * `reach` from the wall at z = 0, highest against it. `skip` lists stretches (x0, x1) to leave
 * clear (doors).
 */
export function drift(F: Frame, len: number, reach: number, height: number, seed: number, skip: readonly [number, number][] = [], ground: (lx: number, lz: number) => number = () => 0): void {
  const r = rng(seed);
  const step = 0.45;
  const k = Math.max(2, Math.ceil(len / step));
  // Across, from the wall out: a rounded shoulder, then a long thin toe that dies into the ground.
  const across = [0, 0.14, 0.32, 0.52, 0.74, 1.0];
  const rise = [1, 0.93, 0.7, 0.4, 0.15, 0];
  const m = across.length;
  const hs: number[] = [];
  // Swells and hollows along the wall, now and then almost nothing.
  for (let i = 0; i <= k; i++) hs.push(r() < 0.12 ? 0.2 : 0.5 + 0.9 * r());
  // Smoothed twice, so the drift swells and dips rather than jitters.
  const once = hs.map((v, i) => (v * 2 + (hs[i - 1] ?? v) + (hs[i + 1] ?? v)) / 4);
  const sm = once.map((v, i) => (v * 2 + (once[i - 1] ?? v) + (once[i + 1] ?? v)) / 4);
  // Every point once: neighbours share their corners, so the surface is whole and shades as one soft heap.
  const pos: number[] = [];
  const live: boolean[] = [];
  for (let i = 0; i <= k; i++) {
    const x = (i / k) * len;
    const cleared = Math.min(1, skip.reduce((q, [s0, s1]) => Math.min(q, Math.max(0, Math.max(s0 - x, x - s1)) / 0.7), 1));
    // The ends die away too, so a drift never stops in a cut face.
    const ends = Math.min(1, Math.min(x, len - x) / 0.5);
    const swell = sm[i] * cleared * ends;
    live.push(cleared > 0);
    const edge = 0.8 + 0.4 * r();
    for (let j = 0; j < m; j++) {
      const t = across[j];
      const z = reach * t * (0.5 + 0.5 * sm[i]) * (j === m - 1 ? edge : 1);
      const lump = j > 0 && j < m - 1 ? 0.9 + 0.2 * r() : 1;
      const y = height * swell * rise[j] * lump - (j === m - 1 ? 0.03 : 0);
      pos.push(x, ground(x, z) + y + 0.004, z);
    }
  }
  const index: number[] = [];
  for (let i = 0; i < k; i++) {
    if (!live[i] && !live[i + 1]) continue;
    for (let j = 0; j + 1 < m; j++) {
      const a = i * m + j;
      const b = (i + 1) * m + j;
      index.push(a, a + 1, b + 1, a, b + 1, b);
    }
  }
  if (!index.length) return;
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  F.geometry('snow', g, 0xffffff);
  g.dispose();
}

/**
 * A clod of thrown-up snow: a squashed lump of eight faces, its corners pulled about, centred at
 * (x, y, z) of F's local space.
 */
export function clod(F: Frame, key: string, x: number, y: number, z: number, size: number, r: () => number, colour: number | V3 = 0xffffff): void {
  const s = size;
  const j = (): number => 0.7 + 0.6 * r();
  const yaw = r() * Math.PI;
  const c = Math.cos(yaw);
  const n = Math.sin(yaw);
  const P = (px: number, py: number, pz: number): V3 => [x + px * c + pz * n, y + py, z - px * n + pz * c];
  const top = P(0, s * 0.62 * j(), 0);
  const bot = P(0, -s * 0.18, 0);
  const ring = [P(s * j(), 0, 0), P(0, s * 0.1 * r(), s * j()), P(-s * j(), 0, 0), P(0, s * 0.1 * r(), -s * j())];
  for (let i = 0; i < 4; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % 4];
    F.tri(key, a, b, top, colour);
    F.tri(key, b, a, bot, colour);
  }
}
