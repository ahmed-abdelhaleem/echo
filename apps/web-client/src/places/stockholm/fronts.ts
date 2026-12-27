import { Color } from 'three';
import type { OpenBuild } from '../../open/build';
import type { Rect } from '../../open/types';
import { Frame, rng, vary } from './batch';
import { house, type FaceUse, type Gable } from './house';
import { FRONTS } from './materials';
import { drift } from './snowy';
import type { Palette } from './materials';
import { BLOCKS, LANES, SPOTS, SQUARE, ground, inBlock, onRoad, walkable, type Block } from './plan';

/**
 * Every house of the old town, laid out block by block: plots of 5 to 9 m along the fronts
 * that face a lane, the square, a road or the quay; deeper blocks get a second row and a
 * courtyard. Neighbours never share a colour, height or window rhythm by construction of
 * their seeds. The doors and windows the story needs are reserved first.
 */

export type Side = 'n' | 's' | 'e' | 'w';
/** One house front, in world terms, for whatever hangs on fronts (lanterns, signs, wires). */
export interface FrontInfo {
  /** Left end of the front seen from the lane, the outward normal's yaw, its width. */
  x: number; z: number; yaw: number; w: number;
  /** Ground floor level and eaves height above it. */
  y: number; eaves: number;
  lane: string | null;
  shop: [number, number] | null;
  door: number | null;
}

const MAIN = new Set(['vasterlanggatan', 'osterlanggatan', 'prastgatan', 'kopmangatan']);

/** What lies just outside a point on a block's edge: the lane's id, 'square', 'road', or null. */
export function laneAt(x: number, z: number): string | null {
  if (onRoad(x, z)) return 'road';
  if (x >= SQUARE.x0 && x <= SQUARE.x1 && z >= SQUARE.z0 && z <= SQUARE.z1 && !inBlock(x, z)) return 'square';
  for (const l of LANES) if (x >= l.rect.x0 && x <= l.rect.x1 && z >= l.rect.z0 && z <= l.rect.z1) return l.id;
  return walkable(x, z) ? 'open' : null;
}

interface SideGeo { side: Side; ox: number; oz: number; dx: number; dz: number; yaw: number; length: number }

function sideOf(r: Rect, side: Side): SideGeo {
  switch (side) {
    case 's': return { side, ox: r.x0, oz: r.z1, dx: 1, dz: 0, yaw: 0, length: r.x1 - r.x0 };
    case 'n': return { side, ox: r.x1, oz: r.z0, dx: -1, dz: 0, yaw: Math.PI, length: r.x1 - r.x0 };
    case 'e': return { side, ox: r.x1, oz: r.z1, dx: 0, dz: -1, yaw: Math.PI / 2, length: r.z1 - r.z0 };
    case 'w': return { side, ox: r.x0, oz: r.z0, dx: 0, dz: 1, yaw: -Math.PI / 2, length: r.z1 - r.z0 };
  }
}

/** How much a side matters: 2 for a main lane, the square, a road or the quay; 1 for a gränd; 0 for nothing. */
function rank(g: SideGeo, from = 0, to = g.length): { rank: number; lane: string | null } {
  const nx = Math.sin(g.yaw);
  const nz = Math.cos(g.yaw);
  const seen = new Map<string, number>();
  for (let k = 0; k < 5; k++) {
    const s = from + ((k + 0.5) / 5) * (to - from);
    const id = laneAt(g.ox + g.dx * s + nx * 1.4, g.oz + g.dz * s + nz * 1.4);
    if (id) seen.set(id, (seen.get(id) ?? 0) + 1);
  }
  let best: string | null = null;
  let n = 0;
  for (const [id, c] of seen) if (c > n) { n = c; best = id; }
  if (!best || n < 2) return { rank: 0, lane: null };
  const r = best === 'road' || best === 'square' || MAIN.has(best) ? 2 : 1;
  return { rank: r, lane: best };
}

/** A reserved front: a door or shop window that must be exactly here. */
interface Reserve { x: number; z: number; kind: 'door' | 'shop'; dark?: boolean }
const RESERVED: readonly Reserve[] = [
  { ...SPOTS.homeDoor, kind: 'door' },
  { ...SPOTS.cellarDoor, kind: 'door' },
  { ...SPOTS.lussekatterWindow, kind: 'shop' },
  { ...SPOTS.ingridDoor, kind: 'door', dark: true },
];

/** Cut a side into plot widths that add up exactly, with any reserved point in the middle of its own plot. */
function cut(length: number, reserved: readonly number[], r: () => number, lo = 5.2, hi = 8.8): { s0: number; s1: number; reserve: number | null }[] {
  const out: { s0: number; s1: number; reserve: number | null }[] = [];
  const fixed = reserved.map((c) => ({ s0: Math.max(0, c - 3.2), s1: Math.min(length, c + 3.2), reserve: c })).sort((a, b) => a.s0 - b.s0);
  let s = 0;
  const fill = (to: number): void => {
    const gap = to - s;
    if (gap < 0.01) return;
    const n = Math.max(1, Math.round(gap / ((lo + hi) / 2)));
    const ws = Array.from({ length: n }, () => 0.75 + r() * 0.5);
    const sum = ws.reduce((a, b) => a + b, 0);
    for (const w of ws) { out.push({ s0: s, s1: s + (w / sum) * gap, reserve: null }); s += (w / sum) * gap; }
    s = to;
  };
  for (const f of fixed) { fill(f.s0); out.push(f); s = f.s1; }
  fill(length);
  return out;
}

export interface Town { fronts: FrontInfo[]; houses: number; triangles: number; meshes: number }

/** Lay out and build every house. Blockers for each block go into the world. */
export function buildFronts(b: OpenBuild, pal: Palette): Town {
  const batch = pal.batch();
  const fronts: FrontInfo[] = [];
  let count = 0;
  const lastColour = { v: -1, w: -1 };

  const plot = (blk: Block, g: SideGeo, s0: number, s1: number, depth: number, seed: number, use: { left: FaceUse; right: FaceUse; back: FaceUse }, reserve: Reserve | null, lane: string | null, rk: number): void => {
    const r = rng(seed);
    const w = s1 - s0;
    if (w < 2.5 || depth < 2.5) return;
    const ox = g.ox + g.dx * s0;
    const oz = g.oz + g.dz * s0;
    const nx = Math.sin(g.yaw);
    const nz = Math.cos(g.yaw);
    // Ground along the front, just outside it.
    let lo = Infinity;
    let hi = -Infinity;
    let hiAt = 0.5;
    for (let k = 0; k <= 6; k++) {
      const t = 0.08 + (k / 6) * 0.84;
      const y = ground(ox + g.dx * w * t + nx * 0.6, oz + g.dz * w * t + nz * 0.6);
      if (y < lo) lo = y;
      if (y > hi) { hi = y; hiAt = t; }
    }
    // Behind the front the ground may fall further (a block on a slope): reach below it all.
    for (const t of [0.1, 0.9]) for (const dd of [0.5, 0.95]) lo = Math.min(lo, ground(ox + g.dx * w * t - nx * depth * dd, oz + g.dz * w * t - nz * depth * dd));
    const y = hi + 0.06;
    const kind = blk.kind;
    const grand = kind === 'grand' && g.side === 'e';
    const north = kind === 'north';
    const soder = kind === 'soder';
    const floors = grand ? 5 + Math.floor(r() * 2) : north ? 6 + Math.floor(r() * 2) : soder ? 3 + Math.floor(r() * 2) : kind === 'gables' ? 5 : oz > 66 ? 4 + Math.floor(r() * 2) : 4 + Math.floor(r() * 3);
    const gh = grand ? 4.3 : 3.35 + r() * 0.45;
    const fh = grand ? 3.55 : 3.0 + r() * 0.3;
    // A colour unlike the neighbour's.
    let ci = Math.floor(r() * FRONTS.length);
    if (ci === lastColour.v || ci === lastColour.w) ci = (ci + 3 + Math.floor(r() * 4)) % FRONTS.length;
    lastColour.w = lastColour.v;
    lastColour.v = ci;
    let base = FRONTS[ci];
    if (grand) base = [0xe6d6b8, 0xd9c7a6, 0xe8dfcf, 0xcfb08a, 0xd6b9a0][Math.floor(r() * 5)];
    if (north) base = [0xd8cdb8, 0xc9b79c, 0xe3d7c2, 0xb9a991][Math.floor(r() * 4)];
    const colour = vary(base, r, 0.05);
    const trim = new Color(colour).lerp(new Color(0xf4efe2), 0.35 + r() * 0.3);
    const narrow = lane !== null && LANES.find((l) => l.id === lane && Math.min(l.rect.x1 - l.rect.x0, l.rect.z1 - l.rect.z0) < 2.6);
    let door: number | null = narrow ? null : Math.abs(hi - lo) < 0.15 ? 0.2 + r() * 0.6 : hiAt;
    let shop = rk === 2 && !north && !soder && lane !== 'road' && r() < (lane === 'vasterlanggatan' || lane === 'square' || lane === 'kopmangatan' ? 0.72 : lane === 'osterlanggatan' ? 0.5 : 0.18) && w > 4.2;
    if (grand && r() < 0.3) shop = true;
    let shopAt: number | undefined;
    let darkAt: [number, number] | undefined;
    if (reserve) {
      const along = Math.abs(g.dx) > 0 ? (reserve.x - ox) * g.dx : (reserve.z - oz) * g.dz;
      if (reserve.kind === 'door') { door = along / w; shop = false; }
      else { shop = true; shopAt = along / w; door = along / w > 0.5 ? 0.15 : 0.85; }
      if (reserve.dark) {
        const cols = Math.max(1, Math.min(4, Math.floor((w - 0.8) / 2.0)));
        darkAt = [Math.min(cols - 1, Math.max(0, Math.round(along / (w / cols) - 0.5))), 2];
      }
    }
    if (!door && door !== 0 && !reserve && rk === 0) door = null;
    const gable: Gable = kind === 'gables' ? (['stepped', 'curved', 'stepped', 'plain', 'curved'] as const)[Math.floor(r() * 5)] : !grand && !north && r() < 0.08 && w < 7.5 && rk === 2 ? 'stepped' : 'none';
    const front: FaceUse = rk > 0 ? 'front' : 'blank';
    const F = new Frame(batch, ox, y, oz, g.yaw, r() * 7);
    const out = house(F, {
      w, d: depth, floors, gh, fh, base: lo - y - 0.6, colour, trim, seed: seed % 100000 + r(),
      front, left: use.left, right: use.right, back: use.back,
      shop, door: rk > 0 ? door : null, doorGround: door !== null ? ground(ox + g.dx * w * door + nx * 0.6, oz + g.dz * w * door + nz * 0.6) - y : 0,
      gable, grand, darkShare: north ? 0.25 : soder ? 0.1 : 0.06, darkAt, icicles: r() < 0.55, shopAt,
    });
    count++;
    // Snow heaped against the foot of the front, days of it, clear of the door.
    if (rk > 0 && !narrow && lane !== 'open') {
      const skip: [number, number][] = out.doorX !== null ? [[out.doorX - 0.8, out.doorX + 0.8]] : [];
      const sy = y;
      const laneW = LANES.find((l) => l.id === lane);
      const tight = laneW ? Math.min(laneW.rect.x1 - laneW.rect.x0, laneW.rect.z1 - laneW.rect.z0) < 4 : false;
      drift(F, w, tight ? 0.28 + 0.12 * r() : 0.4 + 0.3 * r(), lane === 'road' ? 0.36 : tight ? 0.16 : 0.24, Math.floor(seed * 3 + 11), skip, (lx, lz) => ground(F.wx(lx, lz), F.wz(lx, lz)) - sy);
    }
    if (rk > 0) fronts.push({ x: ox, z: oz, yaw: g.yaw, w, y, eaves: out.eaves, lane, shop: out.shop, door: out.doorX });
  };

  BLOCKS.forEach((blk, bi) => {
    if (blk.kind === 'palace' || blk.kind === 'cathedral' || blk.kind === 'bourse') return;
    const rect = blk.rect;
    const sides: Record<Side, SideGeo> = { n: sideOf(rect, 'n'), s: sideOf(rect, 's'), e: sideOf(rect, 'e'), w: sideOf(rect, 'w') };
    const ranks = { n: rank(sides.n), s: rank(sides.s), e: rank(sides.e), w: rank(sides.w) };
    const wx = rect.x1 - rect.x0;
    const dz = rect.z1 - rect.z0;
    // The pair of sides the houses face: the one that matters more; the longer one on a tie.
    const scoreEW = ranks.e.rank + ranks.w.rank;
    const scoreNS = ranks.n.rank + ranks.s.rank;
    const along: [Side, Side] = blk.kind === 'gables' ? ['e', 'w'] : scoreEW > scoreNS || (scoreEW === scoreNS && dz >= wx) ? ['e', 'w'] : ['n', 's'];
    const other: [Side, Side] = along[0] === 'e' ? ['n', 's'] : ['e', 'w'];
    const span = along[0] === 'e' ? wx : dz;
    const otherSpan = along[0] === 'e' ? dz : wx;
    const depthMax = blk.kind === 'grand' ? 13 : blk.kind === 'north' ? 16 : 12.5;
    const r = rng(bi * 131 + 7);
    if (blk.kind === 'gables') {
      // One row facing the square, the backs on Prästgatan, gables to the square.
      const g = sides.e;
      cut(g.length, [], r, 5, 7.2).forEach((p, i) => plot(blk, g, p.s0, p.s1, span, bi * 1000 + i + 1, { left: i === 0 && ranks.n.rank ? 'side' : 'blank', right: 'blank', back: 'side' }, null, 'square', 2));
      b.world.box(`block-${blk.id}`, (rect.x0 + rect.x1) / 2, (rect.z0 + rect.z1) / 2, wx, dz, { y1: 90, camera: true });
      return;
    }
    const d = Math.min(depthMax, span / 2);
    for (const sd of along) {
      const g = sides[sd];
      const rk = ranks[sd];
      const res = RESERVED.filter((q) => {
        const on = sd === 'e' || sd === 'w' ? Math.abs(q.x - (sd === 'e' ? rect.x1 : rect.x0)) < 0.6 && q.z > rect.z0 && q.z < rect.z1 : Math.abs(q.z - (sd === 's' ? rect.z1 : rect.z0)) < 0.6 && q.x > rect.x0 && q.x < rect.x1;
        return on;
      });
      const resS = res.map((q) => (g.dx ? (q.x - g.ox) * g.dx : (q.z - g.oz) * g.dz));
      const plots = cut(g.length, resS, r, blk.kind === 'grand' && sd === 'e' ? 10 : blk.kind === 'north' ? 12 : 5.2, blk.kind === 'grand' && sd === 'e' ? 16 : blk.kind === 'north' ? 20 : 8.8);
      plots.forEach((p, i) => {
        // End plots show their sides to the cross lanes.
        const first = i === 0;
        const last = i === plots.length - 1;
        // Seen from the lane, the left end of this side meets the side that comes before it clockwise.
        const leftSide: Side = { s: 'w', n: 'e', e: 's', w: 'n' }[sd] as Side;
        const rightSide: Side = { s: 'e', n: 'w', e: 'n', w: 's' }[sd] as Side;
        const reserve = p.reserve !== null ? res[resS.indexOf(p.reserve)] : null;
        plot(blk, g, p.s0, p.s1, d, bi * 1000 + (sd.charCodeAt(0) * 37) + i + 1,
          { left: first && ranks[leftSide].rank ? 'side' : 'blank', right: last && ranks[rightSide].rank ? 'side' : 'blank', back: 'blank' }, reserve, rk.lane, rk.rank);
      });
    }
    // The middle of a deep block: houses along the cross lanes between the two rows, then a courtyard.
    if (span > 2 * d + 3) {
      for (const sd of other) {
        const g = sides[sd];
        if (!ranks[sd].rank) continue;
        const from = d;
        const to = span - d;
        const rk = rank(g, from, to);
        const od = Math.min(depthMax, otherSpan / 2);
        cut(to - from, [], r).forEach((p, i) => plot(blk, g, from + p.s0, from + p.s1, od, bi * 1000 + 500 + sd.charCodeAt(0) * 11 + i, { left: 'blank', right: 'blank', back: 'blank' }, null, rk.lane, Math.max(rk.rank, 1)));
      }
      // A low courtyard roof so nothing gapes from the heights.
      const F = new Frame(batch, 0, 0, 0, 0);
      const cx = (rect.x0 + rect.x1) / 2;
      const cz = (rect.z0 + rect.z1) / 2;
      const iw = (along[0] === 'e' ? span : otherSpan) - 2 * (along[0] === 'e' ? d : 0) - 1;
      const id = (along[0] === 'e' ? otherSpan : span) - 2 * (along[0] === 'e' ? 0 : d) - 1;
      const gy = ground(cx, cz);
      F.box('roof', cx, gy + 6.2, cz, Math.max(1, iw - (along[0] === 'e' ? 0 : 2 * Math.min(depthMax, wx / 2))), 0.3, Math.max(1, id - (along[0] === 'e' ? 2 * Math.min(depthMax, dz / 2) : 0)), 0x34363a);
    }
    // Houses stop the camera, as they stop her. Not the row behind the cliff path: each stretch's
    // opening flies in from behind its spawn, and the night's begins over those roofs.
    b.world.box(`block-${blk.id}`, (rect.x0 + rect.x1) / 2, (rect.z0 + rect.z1) / 2, wx, dz, { y1: 90, camera: blk.id !== 'soder-top' });
  });
  const done = batch.finish(b);
  return { fronts, houses: count, triangles: done.triangles, meshes: done.meshes };
}
