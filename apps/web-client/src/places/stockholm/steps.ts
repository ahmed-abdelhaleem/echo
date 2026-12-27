import { Vector3 } from 'three';
import type { OpenBuild } from '../../open/build';
import { Frame, rng, vary, type V3 } from './batch';
import { INK, paneColour } from './materials';
import { pillow, sub } from './snowy';
import { STEPS_SLUSSEN, STEPS_TROTZIG, ground } from './plan';

/**
 * Dressing for the stairs a walker climbs:
 *  - the Slussen steps: the walls along every flight faced in coursed granite blocks (rows level,
 *    joints staggered, each block a shade of its own), snow lying on the copings, an iron handrail
 *    on brackets along the flights, and low lanterns on the copings that light the treads from
 *    the side, so the way up reads warm and safe from the foot;
 *  - Mårten Trotzigs gränd (36 steps, 0.9 m wide): its two house walls given windows with a
 *    light behind them, a door with its step, a drainpipe, wall anchors and a lantern.
 *
 * Everything goes into the place's shared batch with materials it already draws (stone, iron,
 * glow, glass, snow, wood, paint): no draw call of its own.
 */

const GRANITE: readonly number[] = [0x8c857b, 0x958e83, 0x837c73, 0x9c958a, 0x7d776f];
/** Lanterns on the copings: warm, low and short-reaching, light across the treads. */
const STEP_LAMP = { color: 0xffc27a, power: 5, reach: 7 } as const;

/** A wall face: runs along `axis` at `at` (the face's plane), faces `n` (+1/-1 toward the walk). */
interface Face { axis: 'x' | 'z'; at: number; n: 1 | -1; s0: number; s1: number; bottom(s: number): number; top(s: number): number }

/** Coursed granite on a wall face: level rows, staggered joints, each block a little proud and its own grey. */
function masonry(F: Frame, f: Face, seed: number): void {
  const r = rng(seed);
  const ROW = 0.42;
  const JOINT = 0.03;
  const lo = Math.min(f.bottom(f.s0), f.bottom(f.s1));
  const hi = Math.max(f.top(f.s0), f.top(f.s1));
  for (let y0 = Math.floor(lo / ROW) * ROW, row = 0; y0 < hi; y0 += ROW, row++) {
    let s = f.s0 - (row % 2 ? 0.45 : 0) - r() * 0.3;
    while (s < f.s1) {
      const len = 0.8 + r() * 0.7;
      const a = Math.max(s, f.s0);
      const b = Math.min(s + len, f.s1);
      s += len;
      if (b - a < 0.25) continue;
      const mid = (a + b) / 2;
      const y1 = y0 + ROW;
      // Only where the face shows: above what lies at its foot and under its top at both ends.
      if (y1 > Math.min(f.top(a), f.top(b)) + 0.01 || y0 < Math.max(f.bottom(a), f.bottom(b)) - ROW * 0.5) continue;
      const proud = 0.03 + r() * 0.025;
      const w = b - a - JOINT;
      const h = ROW - JOINT;
      const c = vary(GRANITE[Math.floor(r() * GRANITE.length)], r, 0.05);
      const off = f.at + f.n * proud * 0.5;
      if (f.axis === 'z') F.box('stone', off, y0 + ROW / 2, mid, proud, h, w, c);
      else F.box('stone', mid, y0 + ROW / 2, off, w, h, proud, c);
    }
  }
}

/** A round iron rail from p to q (four flat sides), on brackets back to the wall every metre and a half. */
function rail(F: Frame, p: V3, q: V3, wallDx: number, wallDz: number): void {
  const d = [q[0] - p[0], q[1] - p[1], q[2] - p[2]];
  const len = Math.hypot(d[0], d[1], d[2]);
  // Two directions across the rail: level across it, and up across it.
  const ax = [-d[2] / Math.hypot(d[0], d[2]), 0, d[0] / Math.hypot(d[0], d[2])];
  const up = [d[1] * ax[2] - d[2] * ax[1], d[2] * ax[0] - d[0] * ax[2], d[0] * ax[1] - d[1] * ax[0]].map((v) => v / len);
  const R = 0.025;
  const corner = (o: V3, i: number): V3 => {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const u = Math.cos(a) * R;
    const v = Math.sin(a) * R;
    return [o[0] + ax[0] * u + up[0] * v, o[1] + ax[1] * u + up[1] * v, o[2] + ax[2] * u + up[2] * v];
  };
  for (let i = 0; i < 4; i++) F.quad('iron', corner(p, i), corner(p, i + 1), corner(q, i + 1), corner(q, i), INK.iron);
  const n = Math.max(1, Math.round(len / 1.5));
  for (let k = 0; k <= n; k++) {
    const t = k / n;
    const x = p[0] + d[0] * t;
    const y = p[1] + d[1] * t;
    const z = p[2] + d[2] * t;
    F.box('iron', x + wallDx / 2, y - 0.03, z + wallDz / 2, Math.abs(wallDx) + 0.03, 0.03, Math.abs(wallDz) + 0.03, INK.iron);
  }
}

/** A low lantern standing on a coping, its glass and cap; its light listed with the place's lamps. */
function copingLamp(b: OpenBuild, F: Frame, x: number, y: number, z: number, lx: number, lz: number, treads: number): void {
  F.box('iron', x, y + 0.05, z, 0.22, 0.1, 0.22, INK.iron);
  F.box('glow', x, y + 0.24, z, 0.15, 0.28, 0.15, 0xffc27a);
  F.box('iron', x, y + 0.42, z, 0.24, 0.06, 0.24, INK.iron);
  F.box('snow', x, y + 0.47, z, 0.2, 0.04, 0.2, 0xffffff);
  b.lamps.push({ at: new Vector3(lx, treads + 1.35, lz), color: STEP_LAMP.color, power: STEP_LAMP.power, reach: STEP_LAMP.reach });
}

export function dressSlussen(b: OpenBuild, F: Frame): void {
  const sl = STEPS_SLUSSEN;
  const f = sl.first.rect;
  const cx = (f.x0 + f.x1) / 2;
  const tread = (x: number, z: number): number => ground(x, z);
  // ---- the flight from the bridge: both walls' inner faces, from the treads to the coping (five
  // level runs, each topped at its upper end), snow on the copings, rails, lanterns.
  const segTop = (z: number): number => {
    const k = Math.min(4, Math.max(0, Math.floor(((z - f.z0) / (f.z1 - f.z0)) * 5)));
    const z1 = f.z0 + ((f.z1 - f.z0) * (k + 1)) / 5;
    return ground(cx, z1 - 0.05) + 1.05;
  };
  for (const [side, x] of [[-1, f.x0], [1, f.x1]] as const) {
    masonry(F, { axis: 'z', at: x, n: side === -1 ? 1 : -1, s0: f.z0, s1: f.z1, bottom: (z) => tread(cx, z) - 0.1, top: segTop }, 901 + side);
    for (let k = 0; k < 5; k++) {
      const z0 = f.z0 + ((f.z1 - f.z0) * k) / 5;
      const z1 = f.z0 + ((f.z1 - f.z0) * (k + 1)) / 5;
      const top = ground(cx, z1 - 0.05) + 1.05 + 0.1;
      pillow(sub(F, x + side * 0.2, top, (z0 + z1) / 2, Math.PI / 2), z1 - z0 - 0.05, 0.44, 0.09, 930 + k + (side + 1) * 10);
    }
    const wx = x - side * 0.09;
    rail(F, [wx, tread(cx, f.z0 + 0.3) + 0.9, f.z0 + 0.3], [wx, tread(cx, f.z1 - 0.3) + 0.9, f.z1 - 0.3], side * 0.09, 0);
  }
  // Lanterns on the west coping (the east wall has its two bracket lanterns already), and one at the foot.
  for (const z of [131.5, 141.5, 148.5]) {
    const top = segTop(z) + 0.1;
    copingLamp(b, F, f.x0 - 0.2, top, z, f.x0 + 0.6, z, tread(cx, z));
  }

  // ---- the two flights along the face: the parapet on the open side and the rock side, both faced
  // in granite up to a little over head height; rails along the rock side; lanterns on the parapet.
  const flights = [
    { r: sl.second.rect, x0: sl.turn.x0, x1: sl.landing.x1, lamps: [-17.5, -25, -32.5] },
    { r: sl.third.rect, x0: sl.top.x0, x1: sl.third.rect.x1, lamps: [-43.5, -51, -58.5] },
  ];
  flights.forEach(({ r, x0, x1, lamps }, i) => {
    const zc = (r.z0 + r.z1) / 2;
    const n = Math.ceil((x1 - x0) / 3.6);
    const parapetTop = (x: number): number => {
      const k = Math.min(n - 1, Math.max(0, Math.floor(((x - x0) / (x1 - x0)) * n)));
      const a = x0 + ((x1 - x0) * k) / n;
      const c = x0 + ((x1 - x0) * (k + 1)) / n;
      return Math.max(ground(a + 0.05, zc), ground(c - 0.05, zc)) + 1.05;
    };
    masonry(F, { axis: 'x', at: r.z0, n: 1, s0: r.x0, s1: r.x1, bottom: (x) => ground(x, zc) - 0.1, top: parapetTop }, 950 + i);
    masonry(F, { axis: 'x', at: r.z1, n: -1, s0: r.x0, s1: r.x1, bottom: (x) => ground(x, zc) - 0.1, top: (x) => ground(x, zc) + 2.6 }, 960 + i);
    for (let k = 0; k < n; k++) {
      const a = x0 + ((x1 - x0) * k) / n;
      const c = x0 + ((x1 - x0) * (k + 1)) / n;
      pillow(sub(F, (a + c) / 2, parapetTop((a + c) / 2) + 0.1, r.z0 - 0.2), c - a - 0.05, 0.44, 0.09, 970 + k + i * 30);
    }
    const wz = r.z1 - 0.09;
    rail(F, [r.x1 - 0.3, ground(r.x1 - 0.3, zc) + 0.9, wz], [r.x0 + 0.3, ground(r.x0 + 0.3, zc) + 0.9, wz], 0, 0.09);
    for (const x of lamps) copingLamp(b, F, x, parapetTop(x) + 0.1, r.z0 - 0.2, x, r.z0 + 0.7, ground(x, zc));
  });
}

/**
 * Mårten Trotzigs gränd: the two walls a walker climbs between, 0.9 m apart, were blank. Each
 * gets what such a wall has: small windows with a lamp behind (deep set, a stone surround and a
 * sill), on the north wall a door with its own step, a drainpipe down the south wall, iron wall
 * anchors, and a lantern on a bracket over the middle of the flight.
 */
export function dressTrotzig(b: OpenBuild, F: Frame): void {
  const s = STEPS_TROTZIG.rect;
  const g = (x: number): number => ground(x, (s.z0 + s.z1) / 2);
  const stone = INK.sandstone;
  // On the wall at z (facing n), a window centred at x, sill at height y over the ground there.
  const window = (z: number, n: 1 | -1, x: number, y: number, w: number, h: number, seed: number): void => {
    const y0 = g(x) + y;
    const zf = z + n * 0.012;
    const [a, c] = n > 0 ? [x - w / 2, x + w / 2] : [x + w / 2, x - w / 2];
    F.quad('glass', [a, y0, zf], [c, y0, zf], [c, y0 + h, zf], [a, y0 + h, zf], paneColour(seed, w, h), [[0, 0], [w, 0], [w, h], [0, h]]);
    F.box('stone', x - w / 2 - 0.06, y0 + h / 2, z + n * 0.03, 0.12, h + 0.12, 0.06, stone);
    F.box('stone', x + w / 2 + 0.06, y0 + h / 2, z + n * 0.03, 0.12, h + 0.12, 0.06, stone);
    F.box('stone', x, y0 + h + 0.06, z + n * 0.03, w + 0.24, 0.12, 0.06, stone);
    F.box('stone', x, y0 - 0.04, z + n * 0.05, w + 0.3, 0.08, 0.1, stone);
    F.box('snow', x, y0 + 0.02, z + n * 0.06, w + 0.24, 0.04, 0.08, 0xffffff);
  };
  // South wall (faces north, +z) and north wall (faces south, -z).
  const S = s.z0;
  const N = s.z1;
  window(S, 1, -35.4, 2.3, 0.7, 0.95, 0.37);
  window(S, 1, -31.6, 2.0, 0.7, 0.95, 0.61);
  window(S, 1, -33.6, 4.9, 0.8, 1.1, 0.83);
  window(N, -1, -32.9, 2.4, 0.7, 0.95, 0.29);
  window(N, -1, -30.6, 4.6, 0.8, 1.1, 0.53);
  window(N, -1, -35.0, 5.2, 0.8, 1.1, 0.71);
  window(N, -1, -35.2, 2.5, 0.65, 0.9, 0.44);
  // A door low on the north wall: an oak leaf in a stone surround, a worn step under it.
  {
    const x = -36.7;
    const y0 = g(x);
    const w = 0.85;
    const h = 1.95;
    F.quad('wood', [x + w / 2, y0, N - 0.012], [x - w / 2, y0, N - 0.012], [x - w / 2, y0 + h, N - 0.012], [x + w / 2, y0 + h, N - 0.012], 0x4a2e1e);
    for (const yy of [0.35, 1.15]) F.box('wood', x, y0 + yy + 0.3, N - 0.03, w - 0.24, 0.55, 0.02, 0x5a3a26);
    F.box('stone', x - w / 2 - 0.08, y0 + h / 2, N - 0.035, 0.16, h + 0.1, 0.07, stone);
    F.box('stone', x + w / 2 + 0.08, y0 + h / 2, N - 0.035, 0.16, h + 0.1, 0.07, stone);
    F.box('stone', x, y0 + h + 0.1, N - 0.04, w + 0.4, 0.18, 0.08, stone);
    F.box('iron', x + w * 0.3, y0 + 1.0, N - 0.04, 0.05, 0.12, 0.03, 0xb08a4a);
  }
  // A drainpipe down the south wall from the eaves, its brackets and the shoe at its foot.
  {
    const x = -33.9;
    const y0 = g(x);
    F.cylinder('iron', x, y0 + 0.15, S + 0.09, 0.05, 9.4, 0x2a2c2e, 6);
    for (let y = 1.5; y < 9.4; y += 2.2) F.box('iron', x, y0 + y, S + 0.05, 0.14, 0.04, 0.08, 0x2a2c2e);
    F.box('iron', x, y0 + 0.12, S + 0.16, 0.1, 0.1, 0.22, 0x2a2c2e);
  }
  // Wall anchors: the iron S's that tie the floors to the front, on both walls.
  for (const [z, n, x, y] of [[S, 1, -36.2, 6.4], [S, 1, -30.8, 6.0], [N, -1, -33.8, 7.0], [N, -1, -31.2, 3.6]] as const) {
    const yy = g(x) + y;
    F.box('iron', x, yy, z + n * 0.025, 0.05, 0.5, 0.03, INK.iron);
    F.box('iron', x + 0.09, yy + 0.22, z + n * 0.025, 0.18, 0.05, 0.03, INK.iron);
    F.box('iron', x - 0.09, yy - 0.22, z + n * 0.025, 0.18, 0.05, 0.03, INK.iron);
  }
  // A lantern on a bracket over the middle of the flight, high enough to pass under.
  {
    const x = -33.0;
    const y = g(x) + 2.9;
    F.box('iron', x, y + 0.3, N - 0.22, 0.04, 0.04, 0.44, INK.iron);
    F.box('iron', x, y + 0.15, N - 0.05, 0.1, 0.4, 0.06, INK.iron);
    F.box('glow', x, y, N - 0.42, 0.18, 0.28, 0.18, 0xffb46b);
    F.box('iron', x, y + 0.18, N - 0.42, 0.24, 0.06, 0.24, INK.iron);
    F.box('snow', x, y + 0.23, N - 0.42, 0.18, 0.04, 0.18, 0xffffff);
    b.lamps.push({ at: new Vector3(x, y, (s.z0 + s.z1) / 2), color: 0xffb46b, power: 5.5, reach: 9 });
  }
}
