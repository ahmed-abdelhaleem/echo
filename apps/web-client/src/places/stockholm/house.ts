import { Color } from 'three';
import { icicleGeometry } from '../../open/snow';
import { Frame, rng, type V3 } from './batch';
import { INK, paneColour } from './materials';
import { pillow, roll, sub } from './snowy';

/**
 * One Gamla stan house from its numbers: a lime-washed front with real openings, so every
 * window sits in a deep reveal behind a stone or painted surround; a carved portal round the
 * door; iron wall anchors at the floor lines; a cornice; a black sheet-metal roof under snow
 * with a white lip at the eaves and icicles; a stepped or curved gable where the house turns
 * its end to the street; a shop front with a display of goods where the lane is a shopping one.
 *
 * Local frame (see `Frame`): the front is the plane z = 0 facing +z, x runs 0..w along it
 * (left to right seen from the lane), the house goes back to z = -d, y = 0 is the ground floor.
 */

export type Gable = 'none' | 'stepped' | 'curved' | 'plain';
export type FaceUse = 'front' | 'side' | 'blank' | 'none';

export interface HouseSpec {
  w: number;
  d: number;
  floors: number;
  /** Ground floor and upper storey heights. */
  gh: number;
  fh: number;
  /** Where the walls start, below the ground floor (negative): the lowest ground along the house, less a little. */
  base: number;
  colour: Color;
  /** Painted window surrounds and bands, a little lighter or darker than the wall. */
  trim: Color;
  seed: number;
  /** What each face shows. */
  front: FaceUse;
  left: FaceUse;
  right: FaceUse;
  back: FaceUse;
  /** Ground floor: a shop, a door, or both; where along the front the door is (0..1), or null. */
  shop: boolean;
  door: number | null;
  /** Ground height under the door, relative to the ground floor (for steps). */
  doorGround: number;
  gable: Gable;
  /** Grand quay fronts: stone ground floor, pediments, a heavier cornice. */
  grand: boolean;
  /** Window lights: 0..1 of them dark; the Advent light is decided per window by its seed. */
  darkShare: number;
  /** A window that must be dark, as (column, floor), for the story: Henrik's stairwell. */
  darkAt?: [number, number];
  icicles: boolean;
  /** Where along the front the shop window is centred (0..1); its own choice if left out. */
  shopAt?: number;
}

export interface HouseOut { eaves: number; ridge: number; windows: { x: number; y: number; w: number; h: number; face: 'front' | 'back' | 'left' | 'right' }[]; doorX: number | null; shop: [number, number] | null }

interface Hole { s0: number; s1: number; y0: number; y1: number; kind: 'window' | 'door' | 'shop'; seed: number; depth: number }

/** A wall plane: s runs along it seen from outside, `at(s, y, inward)` gives local coordinates. */
interface Plane { length: number; at(s: number, y: number, inward: number): V3; uv0: number; turn: number }

const planes = (w: number, d: number): Record<'front' | 'back' | 'left' | 'right', Plane> => ({
  front: { length: w, at: (s, y, i) => [s, y, -i], uv0: 0, turn: 0 },
  right: { length: d, at: (s, y, i) => [w - i, y, -s], uv0: w, turn: Math.PI / 2 },
  back: { length: w, at: (s, y, i) => [w - s, y, -d + i], uv0: w + d, turn: Math.PI },
  left: { length: d, at: (s, y, i) => [i, y, -d + s], uv0: 2 * w + d, turn: -Math.PI / 2 },
});

const darker = (c: Color, k: number): Color => c.clone().multiplyScalar(k);

/** A wall with rectangular holes, as horizontal bands of quads round them. */
function wall(F: Frame, p: Plane, y0: number, y1: number, holes: readonly Hole[], colour: Color, key = 'lime'): void {
  const ys = [y0, y1, ...holes.flatMap((h) => [h.y0, h.y1])].filter((y) => y >= y0 && y <= y1).sort((a, b) => a - b);
  const uniq = ys.filter((y, i) => i === 0 || y - ys[i - 1] > 1e-4);
  for (let i = 0; i + 1 < uniq.length; i++) {
    const ya = uniq[i];
    const yb = uniq[i + 1];
    const mid = (ya + yb) / 2;
    const cut = holes.filter((h) => h.y0 <= mid && h.y1 >= mid).sort((a, b) => a.s0 - b.s0);
    let s = 0;
    for (const h of [...cut, { s0: p.length, s1: p.length }]) {
      if (h.s0 - s > 1e-4) {
        const a = p.at(s, ya, 0);
        const b = p.at(h.s0, ya, 0);
        const c = p.at(h.s0, yb, 0);
        const d = p.at(s, yb, 0);
        F.quad(key, a, b, c, d, colour, [[p.uv0 + s, ya], [p.uv0 + h.s0, ya], [p.uv0 + h.s0, yb], [p.uv0 + s, yb]]);
      }
      s = Math.max(s, h.s1);
    }
  }
}

/** The inside faces of an opening, `depth` deep, each facing into the opening. */
function reveal(F: Frame, p: Plane, h: Hole, colour: Color): void {
  const q = (a: V3, b: V3, c: V3, d: V3): void => F.quad('lime', a, d, c, b, colour);
  q(p.at(h.s0, h.y0, h.depth), p.at(h.s0, h.y0, 0), p.at(h.s0, h.y1, 0), p.at(h.s0, h.y1, h.depth));
  q(p.at(h.s1, h.y0, 0), p.at(h.s1, h.y0, h.depth), p.at(h.s1, h.y1, h.depth), p.at(h.s1, h.y1, 0));
  q(p.at(h.s0, h.y1, 0), p.at(h.s1, h.y1, 0), p.at(h.s1, h.y1, h.depth), p.at(h.s0, h.y1, h.depth));
  if (h.kind !== 'door') q(p.at(h.s0, h.y0, h.depth), p.at(h.s1, h.y0, h.depth), p.at(h.s1, h.y0, 0), p.at(h.s0, h.y0, 0));
}

/** A box laid on a wall plane: centred at s, from y0 to y1, standing `out` proud, `inward` 0 at the face. */
function onWall(F: Frame, p: Plane, key: string, s: number, y0: number, y1: number, width: number, out: number, colour: number | Color, at = 0): void {
  const [x, , z] = p.at(s, 0, at - out / 2);
  F.box(key, x, (y0 + y1) / 2, z, width, y1 - y0, out, colour, p.turn);
}

export function house(F: Frame, o: HouseSpec): HouseOut {
  const r = rng(o.seed * 7919 + 13);
  const P = planes(o.w, o.d);
  const eaves = o.gh + (o.floors - 1) * o.fh;
  const out: HouseOut = { eaves, ridge: eaves, windows: [], doorX: null, shop: null };
  const stoneTint = o.grand || r() < 0.35 ? INK.granite : INK.sandstone;
  const winW = 0.92 + r() * 0.18;
  const winH = Math.min(o.fh - 1.25, 1.62 + r() * 0.24);
  const surround = r();
  const anchors = r() < 0.7;
  const anchorKind = Math.floor(r() * 3);

  for (const face of ['front', 'right', 'back', 'left'] as const) {
    const use = o[face];
    if (use === 'none') continue;
    const p = P[face];
    const L = p.length;
    const holes: Hole[] = [];
    if (use === 'front' || use === 'side') {
      // Window columns evenly over the face; 2 to 4 on a front, fewer on a side.
      // A wide front (the quay houses, the Bourse, the palace) keeps its rhythm: a window every 2.5 m or so,
      // never four lost in a long bare wall.
      const wide = L > 9.5;
      const cols = wide
        ? Math.max(1, Math.floor((L - 0.8) / (use === 'front' ? 2.5 : 3.1)))
        : Math.max(1, Math.min(use === 'front' ? 4 : 3, Math.floor((L - 0.8) / (use === 'front' ? 2.0 : 2.8))));
      const pitch = L / cols;
      const ground: Hole[] = [];
      if (face === 'front') {
        if (o.shop) {
          const sw = Math.min(L - (o.door !== null ? 2.4 : 1.2), 2.2 + r() * 1.2);
          const left = o.door !== null && o.door > 0.5 ? 0.6 : L - 0.6 - sw;
          const s0 = o.shopAt !== undefined ? Math.min(Math.max(o.shopAt * L - sw / 2, 0.4), L - 0.4 - sw) : o.door !== null && o.door > 0.5 ? 0.6 : Math.max(0.6, left);
          ground.push({ s0, s1: s0 + sw, y0: 0.45, y1: 2.75, kind: 'shop', seed: 0.02 + r() * 0.2, depth: 0.72 });
          out.shop = [s0, s0 + sw];
        }
        if (o.door !== null) {
          const dw = o.grand ? 1.5 : 1.15 + r() * 0.15;
          let s = Math.min(Math.max(o.door * L - dw / 2, 0.55), L - 0.55 - dw);
          const clash = ground.find((h) => s < h.s1 + 0.5 && s + dw > h.s0 - 0.5);
          if (clash) s = clash.s0 > L / 2 ? Math.max(0.5, clash.s0 - 0.7 - dw) : Math.min(L - 0.5 - dw, clash.s1 + 0.7);
          ground.push({ s0: s, s1: s + dw, y0: Math.min(0, o.doorGround), y1: o.grand ? 3.2 : 2.85, kind: 'door', seed: 0.03 + r() * 0.5, depth: 0.34 });
          out.doorX = s + dw / 2;
        }
      }
      // Ground floor windows where nothing else is, sills higher.
      for (let c = 0; c < cols; c++) {
        const s = pitch * (c + 0.5);
        const h: Hole = { s0: s - winW / 2, s1: s + winW / 2, y0: 1.05, y1: Math.min(o.gh - 0.45, 1.05 + winH), kind: 'window', seed: 0, depth: 0.3 };
        if (!ground.some((g) => h.s0 < g.s1 + 0.35 && h.s1 > g.s0 - 0.35) && h.s0 > 0.3 && h.s1 < L - 0.3) ground.push(h);
      }
      holes.push(...ground);
      for (let f = 1; f < o.floors; f++) {
        const y0 = o.gh + (f - 1) * o.fh + 0.85;
        for (let c = 0; c < cols; c++) {
          const s = pitch * (c + 0.5);
          const hw = (o.grand && f === 1 ? winW * 1.1 : winW) / 2;
          const hh = o.grand && f === 1 ? winH * 1.12 : f === o.floors - 1 ? winH * 0.9 : winH;
          holes.push({ s0: s - hw, s1: s + hw, y0, y1: y0 + hh, kind: 'window', seed: 0, depth: 0.3 });
        }
      }
      // Each window's seed: what is behind it and its Advent light. Some are left dark.
      holes.forEach((h, i) => {
        if (h.kind !== 'window') return;
        const floor = h.y0 < o.gh ? 0 : Math.round((h.y0 - o.gh - 0.85) / o.fh) + 1;
        const col = Math.round((h.s0 + h.s1) / 2 / pitch - 0.5);
        const forced = face === 'front' && o.darkAt && o.darkAt[0] === col && o.darkAt[1] === floor;
        h.seed = forced || r() < o.darkShare ? 0 : 0.004 + ((o.seed * 0.618 + i * 0.137 + r() * 0.5) % 0.995);
        out.windows.push({ x: (h.s0 + h.s1) / 2, y: (h.y0 + h.y1) / 2, w: h.s1 - h.s0, h: h.y1 - h.y0, face });
      });
    }
    const colour = face === 'front' ? o.colour : face === 'back' || use === 'blank' ? darker(o.colour, 0.9) : darker(o.colour, 0.96);
    wall(F, p, o.base, eaves, holes, colour);
    // Gable ends: the triangle under the roof on the two sides (or the front, for a gable to the lane).
    if (o.gable === 'none' && (face === 'left' || face === 'right')) {
      const rise = o.d * 0.5 * 0.78;
      const a = p.at(0, eaves, 0);
      const b = p.at(L, eaves, 0);
      const c = p.at(L / 2, eaves + rise, 0);
      F.tri('lime', a, b, c, colour);
      // An attic window in the gable: over the lower roofs next door these are the lights the
      // town shows the heights, hundreds of them from the cliff path.
      if (rise > 2.2 && L > 5) {
        const ay = eaves + Math.min(rise * 0.22, 1.1);
        const aw = 0.72;
        const ah = Math.min(1.05, rise * 0.34);
        const seed = r() < 0.22 ? 0 : 0.004 + ((o.seed * 0.731 + (face === 'left' ? 0.37 : 0.11) + r() * 0.5) % 0.995);
        F.quad('glass', p.at(L / 2 - aw / 2, ay, -0.03), p.at(L / 2 + aw / 2, ay, -0.03), p.at(L / 2 + aw / 2, ay + ah, -0.03), p.at(L / 2 - aw / 2, ay + ah, -0.03), paneColour(seed, aw, ah), [[0, 0], [aw, 0], [aw, ah], [0, ah]]);
        F.batch.small(90, () => onWall(F, p, 'stone', L / 2, ay - 0.08, ay, aw + 0.2, 0.1, stoneTint));
      }
    }
    // Plinth: granite along the foot of the wall.
    if (use !== 'blank') {
      const top = Math.max(0.3, Math.min(0.5, (holes.find((h) => h.kind === 'window' && h.y0 < o.gh)?.y0 ?? 1) - 0.35));
      let s = 0;
      const doors = holes.filter((h) => h.y0 < top);
      for (const h of [...doors.sort((a, b) => a.s0 - b.s0), { s0: L, s1: L } as Hole]) {
        if (h.s0 - s > 0.05) onWall(F, p, o.grand ? 'stone' : 'stone', (s + h.s0) / 2, o.base, top, h.s0 - s, 0.05, stoneTint);
        s = Math.max(s, h.s1);
      }
    }
    // Detail on the faces that are seen.
    for (const h of holes) {
      reveal(F, p, h, darker(colour, 0.82));
      const w = h.s1 - h.s0;
      const cx = (h.s0 + h.s1) / 2;
      if (h.kind === 'window') {
        const [a, b, c, d] = [p.at(h.s0, h.y0, h.depth), p.at(h.s1, h.y0, h.depth), p.at(h.s1, h.y1, h.depth), p.at(h.s0, h.y1, h.depth)];
        F.quad('glass', a, b, c, d, paneColour(h.seed, w, h.y1 - h.y0), [[0, 0], [w, 0], [w, h.y1 - h.y0], [0, h.y1 - h.y0]]);
        F.batch.small(70, () => {
          // Sill: a sloped sheet-metal or stone sill, and the surround.
          onWall(F, p, surround < 0.5 ? 'paint' : 'stone', cx, h.y0 - 0.07, h.y0, w + 0.22, 0.14, surround < 0.5 ? darker(o.trim, 0.8) : stoneTint);
          // The snow lying on it, days deep, curling over its front.
          const [sx, , sz] = p.at(cx, 0, -0.06);
          pillow(sub(F, sx, h.y0, sz, p.turn), w + 0.16, 0.16, 0.06 + 0.03 * ((h.seed * 7.3) % 1), Math.floor(h.s0 * 131 + h.y0 * 17 + o.seed * 7));
          if (surround > 0.25 || o.grand) {
            const band = o.grand ? 0.16 : 0.12;
            const col = o.grand || surround > 0.92 ? new Color(stoneTint) : o.trim;
            const key = o.grand || surround > 0.92 ? 'stone' : 'lime';
            onWall(F, p, key, h.s0 - band / 2, h.y0, h.y1 + band, band, 0.03, col);
            onWall(F, p, key, h.s1 + band / 2, h.y0, h.y1 + band, band, 0.03, col);
            onWall(F, p, key, cx, h.y1, h.y1 + band, w, 0.03, col);
            // A small cornice or pediment over the windows of the main floor.
            if ((o.grand || surround > 0.85) && h.y0 > o.gh && h.y0 < o.gh + o.fh) {
              onWall(F, p, key, cx, h.y1 + band, h.y1 + band + 0.1, w + band * 2 + 0.16, 0.12, col);
              if (o.grand) {
                const [lx, , lz] = p.at(h.s0 - band - 0.08, 0, -0.06);
                const [rx, , rz] = p.at(h.s1 + band + 0.08, 0, -0.06);
                const [mx, , mz] = p.at(cx, 0, -0.06);
                const y = h.y1 + band + 0.1;
                F.tri('stone', [lx, y, lz], [rx, y, rz], [mx, y + 0.42, mz], col);
              }
            }
          }
        });
      } else if (h.kind === 'door') {
        const hh = h.y1 - Math.max(0, h.y0);
        const leafTop = h.y1 - (hh > 2.6 ? 0.55 : 0);
        const doorCol = INK.door[Math.floor(r() * INK.door.length)];
        // The leaf, set back, with raised panels.
        F.quad('wood', p.at(h.s0, h.y0, h.depth), p.at(h.s1, h.y0, h.depth), p.at(h.s1, leafTop, h.depth), p.at(h.s0, leafTop, h.depth), doorCol, [[0, 0], [w, 0], [w, leafTop - h.y0], [0, leafTop - h.y0]]);
        if (leafTop < h.y1) {
          const fw = w;
          F.quad('glass', p.at(h.s0, leafTop + 0.06, h.depth), p.at(h.s1, leafTop + 0.06, h.depth), p.at(h.s1, h.y1, h.depth), p.at(h.s0, h.y1, h.depth), paneColour(0.004 + h.seed * 0.5, fw, h.y1 - leafTop - 0.06), [[0, 0], [fw, 0], [fw, h.y1 - leafTop - 0.06], [0, h.y1 - leafTop - 0.06]]);
          onWall(F, p, 'wood', cx, leafTop, leafTop + 0.06, w, 0.05, doorCol, h.depth);
        }
        F.batch.small(45, () => {
          const leaves = w > 1.3 ? 2 : 1;
          for (let k = 0; k < leaves; k++) {
            const lw = w / leaves;
            const lx = h.s0 + lw * (k + 0.5);
            onWall(F, p, 'wood', lx, h.y0 + 0.25, h.y0 + 1.0, lw * 0.62, 0.03, darker(new Color(doorCol), 1.15), h.depth);
            onWall(F, p, 'wood', lx, h.y0 + 1.2, leafTop - 0.2, lw * 0.62, 0.03, darker(new Color(doorCol), 1.15), h.depth);
          }
          onWall(F, p, 'iron', h.s0 + w * (leaves === 2 ? 0.46 : 0.82), 1.0, 1.16, 0.05, 0.06, 0xb08a4a, h.depth);
          // The carved portal: pilasters, a lintel, a pediment or an arch of stones, a keystone.
          const pw = o.grand ? 0.42 : 0.3;
          const top = h.y1 + 0.32;
          onWall(F, p, 'stone', h.s0 - pw / 2, h.y0, top, pw, 0.13, stoneTint);
          onWall(F, p, 'stone', h.s1 + pw / 2, h.y0, top, pw, 0.13, stoneTint);
          for (const s of [h.s0 - pw / 2, h.s1 + pw / 2]) {
            onWall(F, p, 'stone', s, h.y0 + 0.9, h.y0 + 1.0, pw + 0.06, 0.16, stoneTint);
            onWall(F, p, 'stone', s, top - 0.18, top, pw + 0.08, 0.18, stoneTint);
          }
          onWall(F, p, 'stone', cx, h.y1, top, w, 0.1, stoneTint);
          onWall(F, p, 'stone', cx, top, top + 0.16, w + pw * 2 + 0.24, 0.22, stoneTint);
          const kind = (o.seed * 3.7) % 1;
          if (kind < 0.45) {
            const [lx, , lz] = p.at(h.s0 - pw - 0.1, 0, -0.12);
            const [rx, , rz] = p.at(h.s1 + pw + 0.1, 0, -0.12);
            const [mx, , mz] = p.at(cx, 0, -0.12);
            F.tri('stone', [lx, top + 0.16, lz], [rx, top + 0.16, rz], [mx, top + 0.16 + 0.55, mz], new Color(stoneTint).multiplyScalar(1.05));
            onWall(F, p, 'stone', cx, top + 0.2, top + 0.45, 0.34, 0.16, darker(new Color(stoneTint), 0.92));
          } else {
            // A cartouche with the year, and a keystone.
            onWall(F, p, 'stone', cx, h.y1 - 0.05, top + 0.05, 0.26, 0.16, darker(new Color(stoneTint), 1.08));
            onWall(F, p, 'stone', cx, top + 0.16, top + 0.62, 0.7, 0.1, new Color(stoneTint));
          }
          // Steps up to a door that stands above the lane.
          if (o.doorGround < -0.12) {
            const n = Math.ceil(-o.doorGround / 0.17);
            for (let k = 0; k < n; k++) {
              const y = o.doorGround + (k + 1) * (-o.doorGround / n);
              const [sx, , sz] = p.at(cx, 0, -0.18 - (n - k) * 0.3 + 0.15);
              F.box('stone', sx, y - 0.1, sz, w + 0.5, 0.2, 0.3 * (n - k) + 0.3, stoneTint, p.turn);
            }
          }
        });
      } else {
        // A shop: a deep display with shelves of goods, lit from above, the room glowing behind.
        F.quad('glass', p.at(h.s0, h.y0, h.depth), p.at(h.s1, h.y0, h.depth), p.at(h.s1, h.y1, h.depth), p.at(h.s0, h.y1, h.depth), paneColour(h.seed, w, h.y1 - h.y0), [[0, 0], [w, 0], [w, h.y1 - h.y0], [0, h.y1 - h.y0]]);
        onWall(F, p, 'paint', cx, h.y0 - 0.45, h.y0 + 0.02, w + 0.1, 0.06, darker(o.trim, 0.55));
        onWall(F, p, 'wood', cx, h.y0, h.y0 + 0.05, w, h.depth - 0.02, 0x4a3324, h.depth - 0.01);
        F.batch.small(55, () => {
          shopGoods(F, p, h, r);
          // Light strip under the lintel, and the frame round the glass line.
          onWall(F, p, 'glow', cx, h.y1 - 0.06, h.y1 - 0.02, w - 0.1, 0.05, 0xffd49a, 0.2);
          onWall(F, p, 'paint', h.s0 + 0.04, h.y0, h.y1, 0.08, 0.08, darker(o.trim, 0.5), 0.06);
          onWall(F, p, 'paint', h.s1 - 0.04, h.y0, h.y1, 0.08, 0.08, darker(o.trim, 0.5), 0.06);
          onWall(F, p, 'paint', cx, h.y1 - 0.06, h.y1, w, 0.08, darker(o.trim, 0.5), 0.06);
          // A painted fascia board over it.
          const fascia = darker(new Color(INK.door[Math.floor(r() * INK.door.length)]), 1.2);
          onWall(F, p, 'paint', cx, h.y1 + 0.12, h.y1 + 0.55, w + 0.3, 0.06, fascia);
          // A sign hung out over the lane on an iron arm, as every shop in these lanes has: a
          // painted board with a gilt edge, seen end-on from far down the lane.
          const ss = h.s0 > L - h.s1 ? h.s0 - 0.35 : h.s1 + 0.35;
          const sy = Math.min(o.gh + 0.5, 3.55);
          const shape = Math.floor(r() * 3);
          const boardC = [0x7a2620, 0x1f3a2c, 0x1d2c44, 0x2a2420, 0x8a6a2a][Math.floor(r() * 5)];
          const [bx, , bz] = p.at(ss, 0, -0.62);
          const [ax, , az] = p.at(ss, 0, -0.5);
          F.box('iron', ax, sy + 0.42, az, 0.035, 0.035, 1.0, INK.iron, p.turn);
          F.box('iron', bx, sy + 0.3, bz, 0.02, 0.24, 0.02, INK.iron, p.turn);
          if (shape === 0) {
            F.box('paint', bx, sy - 0.08, bz, 0.05, 0.52, 0.62, boardC, p.turn);
            F.box('paint', bx, sy - 0.08, bz, 0.06, 0.4, 0.5, 0xd9b45a, p.turn);
            F.box('paint', bx, sy - 0.08, bz, 0.07, 0.3, 0.4, boardC, p.turn);
          } else if (shape === 1) {
            // A round board (a kringla's or a key-cutter's disc).
            const [dx2, , dz2] = p.at(ss, 0, -0.62);
            F.box('paint', dx2, sy - 0.1, dz2, 0.05, 0.5, 0.5, 0xd9b45a, p.turn);
            F.box('paint', dx2, sy - 0.1, dz2, 0.06, 0.38, 0.38, boardC, p.turn);
          } else {
            F.box('paint', bx, sy - 0.02, bz, 0.05, 0.34, 0.8, boardC, p.turn);
            F.box('paint', bx, sy - 0.02, bz, 0.06, 0.06, 0.66, 0xe8dcc0, p.turn);
          }
          F.box('snow', bx, sy + 0.47, bz, 0.07, 0.04, 0.8, 0xffffff, p.turn);
        });
      }
    }
    // Bands: a string course over the ground floor; anchors at the floor lines.
    if (use === 'front' || use === 'side') {
      onWall(F, p, o.grand ? 'stone' : 'lime', L / 2, o.gh - 0.12, o.gh + 0.06, L, o.grand ? 0.12 : 0.06, o.grand ? new Color(stoneTint) : o.trim);
      if (o.grand) {
        // Rustication: grooves in the stone of the ground floor.
        F.batch.small(60, () => {
          for (let y = 0.7; y < o.gh - 0.3; y += 0.45) onWall(F, p, 'stone', L / 2, y, y + 0.03, L, 0.02, darker(new Color(stoneTint), 0.7));
        });
      }
      if (anchors && use === 'front') {
        F.batch.small(50, () => {
          for (let f = 1; f < o.floors; f++) {
            const y = o.gh + (f - 1) * o.fh - 0.1;
            for (const s of [0.35, L - 0.35]) {
              if (anchorKind === 0) {
                onWall(F, p, 'iron', s, y - 0.45, y + 0.45, 0.06, 0.035, INK.iron);
              } else if (anchorKind === 1) {
                onWall(F, p, 'iron', s, y - 0.32, y + 0.32, 0.06, 0.035, INK.iron);
                onWall(F, p, 'iron', s, y - 0.03, y + 0.03, 0.42, 0.035, INK.iron);
                onWall(F, p, 'iron', s, y + 0.26, y + 0.32, 0.18, 0.035, INK.iron);
                onWall(F, p, 'iron', s, y - 0.32, y - 0.26, 0.18, 0.035, INK.iron);
              } else {
                // A fleur: a bar with curled ends, drawn as short pieces.
                onWall(F, p, 'iron', s, y - 0.28, y + 0.28, 0.05, 0.035, INK.iron);
                onWall(F, p, 'iron', s - 0.08, y + 0.2, y + 0.34, 0.05, 0.035, INK.iron);
                onWall(F, p, 'iron', s + 0.08, y + 0.2, y + 0.34, 0.05, 0.035, INK.iron);
                onWall(F, p, 'iron', s - 0.08, y - 0.34, y - 0.2, 0.05, 0.035, INK.iron);
                onWall(F, p, 'iron', s + 0.08, y - 0.34, y - 0.2, 0.05, 0.035, INK.iron);
              }
            }
          }
        });
      }
    }
    if (use === 'front' && !o.grand) {
      // A stream of its own (the house's other choices stay as they were).
      const q = rng(Math.floor(o.seed * 7919) + 29);
      // A drainpipe down one end of the front: a hopper under the eaves, brackets, a shoe at the foot.
      const ds = q() < 0.5 ? 0.13 : L - 0.13;
      // In the big squares' meshes (painted sheet metal: paint is drawn there already): a square of fine work of its
      // own for these would be a draw call more in every view.
      F.batch.small(0, () => {
        onWall(F, p, 'paint', ds, Math.max(o.base, -0.2) + 0.25, eaves - 0.25, 0.1, 0.1, 0x2a2c2e, -0.03);
        onWall(F, p, 'paint', ds, eaves - 0.42, eaves - 0.12, 0.22, 0.16, 0x2a2c2e, -0.01);
        for (let y = 1.6; y < eaves - 0.6; y += 2.1) onWall(F, p, 'paint', ds, y, y + 0.05, 0.16, 0.07, 0x1e2022);
        onWall(F, p, 'paint', ds, Math.max(o.base, -0.2) + 0.02, Math.max(o.base, -0.2) + 0.14, 0.12, 0.3, 0x2a2c2e, -0.03);
      });
      // Shutters beside the upper windows on some houses, folded back against the wall.
      if (q() < 0.3) {
        const SHUT = [0x2f4a3b, 0x55605a, 0x6a2a20, 0x2b3e57, 0x4a3a2a];
        const col = SHUT[Math.floor(q() * SHUT.length)];
        const wins = holes.filter((h) => h.kind === 'window' && h.y0 > o.gh).sort((a, c) => a.s0 - c.s0);
        F.batch.small(0, () => {
          wins.forEach((h, i) => {
            const w = h.s1 - h.s0;
            const sw = w * 0.5;
            const gapL = i > 0 && wins[i - 1].y0 === h.y0 ? h.s0 - wins[i - 1].s1 : h.s0;
            const gapR = i + 1 < wins.length && wins[i + 1].y0 === h.y0 ? wins[i + 1].s0 - h.s1 : L - h.s1;
            if (gapL < sw + 0.45 || gapR < sw + 0.45) return;
            for (const sc of [h.s0 - 0.16 - sw / 2, h.s1 + 0.16 + sw / 2]) {
              onWall(F, p, 'paint', sc, h.y0 - 0.02, h.y1 + 0.02, sw, 0.035, col);
              for (const yy of [h.y0 + 0.25, h.y1 - 0.25]) onWall(F, p, 'paint', sc, yy - 0.04, yy + 0.04, sw - 0.04, 0.05, darker(new Color(col), 0.8));
            }
          });
        });
      }
    }
  }

  // ---- the roof
  const cornice = o.grand ? 0.55 : 0.32 + r() * 0.12;
  const W = o.w;
  const D = o.d;
  if (o.front !== 'none') {
    // Cornice along the front and back eaves.
    F.box('lime', W / 2, eaves - cornice * 0.35, cornice * 0.3, W + 0.1, cornice * 0.7, cornice * 0.6, darker(o.trim, 0.97), 0, 4);
    F.box('lime', W / 2, eaves + 0.04, cornice * 0.45, W + 0.2, 0.14, cornice * 0.9, darker(o.trim, 1.02), 0, 4);
  }
  if (o.gable === 'none') {
    const pitch = 0.66 + r() * 0.14;
    const rise = D * 0.5 * Math.tan(pitch) * 0.98;
    out.ridge = eaves + rise;
    const over = 0.45;
    const ex = 0.12;
    const yE = eaves + 0.12;
    const slope = (zEave: number, zRidge: number): void => {
      F.quad('roof', [-ex, yE, zEave], [W + ex, yE, zEave], [W + ex, yE + rise, zRidge], [-ex, yE + rise, zRidge], INK.roof);
    };
    slope(over, -D / 2);
    // Back slope: from the ridge down to the back eave, facing back.
    F.quad('roof', [W + ex, yE, -D - over], [-ex, yE, -D - over], [-ex, yE + rise, -D / 2], [W + ex, yE + rise, -D / 2], INK.roof);
    // The snow lip at the front eave and the dark edge of the sheet under it.
    F.quad('roof', [-ex, yE - 0.06, over], [W + ex, yE - 0.06, over], [W + ex, yE, over], [-ex, yE, over], 0x1a1b1d);
    // A thick roll of snow along both eaves, curling over the edge.
    const slopeAt = (z: number): number => yE + (Math.abs(z - over) / (over + D / 2)) * rise;
    // Only seen from near by: beyond 90 m the rolls along the eaves are not drawn (the roofs keep their snow).
    F.batch.small(90, () => {
      roll(F, [-ex, slopeAt(over - 0.18) + 0.04, over - 0.18], [W + ex, slopeAt(over - 0.18) + 0.04, over - 0.18], 0.16, Math.floor(o.seed * 31), [0, 1]);
      roll(F, [-ex, slopeAt(over - 0.18) + 0.04, -D - over + 0.18], [W + ex, slopeAt(over - 0.18) + 0.04, -D - over + 0.18], 0.16, Math.floor(o.seed * 37), [0, -1]);
    });
    // Ridge capping, then chimneys with snow on them.
    F.box('roof', W / 2, yE + rise + 0.05, -D / 2, W + ex * 2, 0.1, 0.22, 0x232427);
    const chimneys = 1 + Math.floor(r() * 2);
    for (let k = 0; k < chimneys; k++) {
      const cx = W * (0.2 + 0.6 * r());
      const cz = -D / 2 + (r() - 0.5) * D * 0.35;
      const ch = rise * (1 - Math.abs(cz + D / 2) / (D / 2)) + 1.2;
      F.box('lime', cx, yE + rise - ch / 2 + 1.0, cz, 0.7, ch, 0.55, darker(o.colour, 0.85));
      pillow(sub(F, cx, yE + rise + 1.0, cz), 0.72, 0.57, 0.14, Math.floor(o.seed * 13 + k));
    }
    // A dormer on some fronts, with its own window and its own snow.
    if (r() < 0.45 && W > 5.5) {
      const k = rise / (over + D / 2);
      const zf = over - (rise * 0.3) / k;
      const dx = W * (0.3 + r() * 0.4);
      const dy = yE + rise * 0.3 - 0.15;
      const dw = 1.3;
      const dh = 1.5;
      const dc = darker(o.colour, 0.95);
      F.face('lime', dx - dw / 2, dy, dx + dw / 2, dy + dh, zf, dc);
      F.box('lime', dx - dw / 2 + 0.05, dy + dh / 2, zf - 0.55, 0.1, dh, 1.1, darker(o.colour, 0.88));
      F.box('lime', dx + dw / 2 - 0.05, dy + dh / 2, zf - 0.55, 0.1, dh, 1.1, darker(o.colour, 0.88));
      F.quad('glass', [dx - 0.42, dy + 0.25, zf + 0.02], [dx + 0.42, dy + 0.25, zf + 0.02], [dx + 0.42, dy + 1.3, zf + 0.02], [dx - 0.42, dy + 1.3, zf + 0.02], paneColour(0.01 + r() * 0.98, 0.84, 1.05), [[0, 0], [0.84, 0], [0.84, 1.05], [0, 1.05]]);
      F.quad('roof', [dx - dw / 2 - 0.12, dy + dh, zf + 0.18], [dx + dw / 2 + 0.12, dy + dh, zf + 0.18], [dx + dw / 2 + 0.12, dy + dh + 0.5, zf - 1.3], [dx - dw / 2 - 0.12, dy + dh + 0.5, zf - 1.3], INK.roof);
      F.quad('snow', [dx - dw / 2 - 0.12, dy + dh + 0.03, zf + 0.24], [dx + dw / 2 + 0.12, dy + dh + 0.03, zf + 0.24], [dx + dw / 2 + 0.12, dy + dh + 0.2, zf + 0.05], [dx - dw / 2 - 0.12, dy + dh + 0.2, zf + 0.05], 0xffffff);
      out.windows.push({ x: dx, y: dy + 0.8, w: 0.84, h: 1.05, face: 'front' });
    }
    // Roof windows: from the cliff path and the heights the town is its roofs, and these are its
    // lights. One or two on the back slope, and on the front where there is no dormer. A random
    // stream of their own, so nothing else about the house changes.
    {
      const q = rng(Math.floor(o.seed * 7919) + 17);
      const L = over + D / 2;
      const sky = (back: boolean, dx: number): void => {
        const t0 = 0.3 + q() * 0.12;
        const t1 = t0 + 1.15 / Math.hypot(rise, L);
        const zAt = (t: number): number => (back ? -D - over + t * L : over - t * L);
        const yAt = (t: number): number => yE + t * rise + 0.06;
        const w = 0.9;
        const h = 1.15;
        const seed = q() < 0.1 ? 0 : 0.01 + q() * 0.98;
        const [x0, x1] = back ? [dx + w / 2, dx - w / 2] : [dx - w / 2, dx + w / 2];
        F.quad('glass', [x0, yAt(t0), zAt(t0)], [x1, yAt(t0), zAt(t0)], [x1, yAt(t1), zAt(t1)], [x0, yAt(t1), zAt(t1)], paneColour(seed, w, h), [[0, 0], [w, 0], [w, h], [0, h]]);
        F.quad('roof', [x0 + (back ? 0.08 : -0.08), yAt(t1) - 0.03, zAt(t1 + 0.02)], [x1 + (back ? -0.08 : 0.08), yAt(t1) - 0.03, zAt(t1 + 0.02)], [x1 + (back ? -0.08 : 0.08), yAt(t1) + 0.05, zAt(t1 + 0.06)], [x0 + (back ? 0.08 : -0.08), yAt(t1) + 0.05, zAt(t1 + 0.06)], 0x1a1b1d);
      };
      if (W > 4.5 && q() < 0.9) sky(true, W * (0.22 + q() * 0.16));
      if (W > 6.5 && q() < 0.8) sky(true, W * (0.62 + q() * 0.16));
      const dormer = out.windows.some((w) => w.y > yE);
      if (W > 4.5 && q() < (dormer ? 0.35 : 0.75)) sky(false, dormer ? (out.windows[out.windows.length - 1].x > W / 2 ? W * 0.2 : W * 0.8) : W * (0.25 + q() * 0.15));
      if (!dormer && W > 7 && q() < 0.5) sky(false, W * (0.65 + q() * 0.15));
    }
    if (o.icicles) {
      F.batch.small(60, () => F.geometry('ice', icicleGeometry({ x: 0.2, y: yE - 0.04, z: over }, { x: W - 0.2, y: yE - 0.04, z: over }, { perMetre: 2.6, longest: 0.5, seed: o.seed })));
    }
  } else {
    // A gable to the lane: the roof's ridge runs back from it, the front rises in steps or a curve.
    const rise = W * 0.5 * Math.tan(o.gable === 'plain' ? 0.75 : 0.95);
    out.ridge = eaves + rise;
    const yE = eaves;
    // Roof slopes to left and right.
    F.quad('roof', [-0.1, yE, 0.05], [W / 2, yE + rise, 0.05], [W / 2, yE + rise, -D], [-0.1, yE, -D], INK.roof);
    F.quad('roof', [W / 2, yE + rise, 0.05], [W + 0.1, yE, 0.05], [W + 0.1, yE, -D], [W / 2, yE + rise, -D], INK.roof);
    const gc = o.colour;
    for (const z of [0, -D]) {
      const back = z < 0;
      if (o.gable === 'stepped') {
        const steps = 5;
        for (let k = 0; k < steps; k++) {
          const a = (k / steps) * (W / 2);
          const y0 = yE + (k / steps) * rise * 1.02;
          const y1 = yE + ((k + 1) / steps) * rise * 1.02 + 0.3;
          F.face('lime', a, yE, W - a, y1, z, gc, back);
          // Coping on each step, with its snow.
          F.box('stone', a + 0.22, y1 + 0.06, z - 0.15, 0.55, 0.12, 0.5, INK.sandstone);
          F.box('stone', W - a - 0.22, y1 + 0.06, z - 0.15, 0.55, 0.12, 0.5, INK.sandstone);
          pillow(sub(F, a + 0.22, y1 + 0.12, z - 0.15), 0.55, 0.5, 0.12, Math.floor(o.seed * 17 + k));
          pillow(sub(F, W - a - 0.22, y1 + 0.12, z - 0.15), 0.55, 0.5, 0.12, Math.floor(o.seed * 19 + k));
          void y0;
        }
        F.box('stone', W / 2, yE + rise * 1.02 + 0.65, z - 0.1, 0.25, 0.7, 0.25, INK.sandstone);
      } else {
        // A curved (Dutch) or plain gable as a fan of triangles.
        const n = o.gable === 'curved' ? 8 : 1;
        let prevL: V3 = [0, yE, z];
        let prevR: V3 = [W, yE, z];
        for (let k = 1; k <= n; k++) {
          const t = k / n;
          const bulge = o.gable === 'curved' ? Math.sin(t * Math.PI) * 0.18 * W : 0;
          const hx = (W / 2) * t - bulge * (1 - t);
          const y = yE + rise * (o.gable === 'curved' ? Math.sin((t * Math.PI) / 2) : t) * 1.05;
          const L2: V3 = [Math.min(W / 2, Math.max(0, hx)), y, z];
          const R2: V3 = [W - Math.min(W / 2, Math.max(0, hx)), y, z];
          if (back) { F.quad('lime', prevR, prevL, L2, R2, gc); } else F.quad('lime', prevL, prevR, R2, L2, gc);
          prevL = L2;
          prevR = R2;
        }
        F.box('stone', W / 2, yE + rise * 1.05 + 0.18, z - 0.1, 0.55, 0.36, 0.3, INK.sandstone);
        F.box('snow', W / 2, yE + rise * 1.05 + 0.4, z - 0.1, 0.6, 0.08, 0.34, 0xffffff);
      }
      // A window, a hoist beam or an oval in the gable.
      if (!back) {
        const gy = yE + rise * 0.3;
        F.quad('glass', [W / 2 - 0.45, gy, -0.3], [W / 2 + 0.45, gy, -0.3], [W / 2 + 0.45, gy + 1.3, -0.3], [W / 2 - 0.45, gy + 1.3, -0.3], paneColour(0.01 + ((o.seed * 0.37) % 0.98), 0.9, 1.3), [[0, 0], [0.9, 0], [0.9, 1.3], [0, 1.3]]);
        F.face('lime', W / 2 - 0.45, gy, W / 2 + 0.45, gy + 1.3, -0.3, darker(gc, 0.8));
        F.box('lime', W / 2 - 0.47, gy + 0.65, -0.15, 0.04, 1.3, 0.3, darker(gc, 0.8));
        F.box('lime', W / 2 + 0.47, gy + 0.65, -0.15, 0.04, 1.3, 0.3, darker(gc, 0.8));
        F.box('wood', W / 2, gy + 1.75, 0.35, 0.18, 0.18, 0.9, 0x2b1f17);
        out.windows.push({ x: W / 2, y: gy + 0.65, w: 0.9, h: 1.3, face: 'front' });
      }
    }
    if (o.icicles) {
      F.batch.small(60, () => F.geometry('ice', icicleGeometry({ x: -0.05, y: yE - 0.02, z: 0.05 }, { x: -0.05, y: yE - 0.02, z: -D }, { perMetre: 2, longest: 0.45, seed: o.seed })));
    }
  }
  return out;
}

/** What a shop shows: knitwear, candles, ceramics, books, sweets, wooden horses, on two shelves. */
function shopGoods(F: Frame, p: Plane, h: Hole, r: () => number): void {
  const w = h.s1 - h.s0;
  const kind = Math.floor(r() * 6);
  const palettes: number[][] = [
    [0xb8322a, 0xe8e0d0, 0x2f4a6b, 0x6b7b3a, 0xd8a445],          // knitwear
    [0xf4efe2, 0xc83a2c, 0xf0c46a, 0x8a2a22],                    // candles
    [0x3e6f86, 0xe8e2d4, 0x6a8f7c, 0xc9b28a],                    // ceramics
    [0x7a2e26, 0x23395a, 0x3f5a3a, 0xc9a85a, 0xe6dcc6],          // books
    [0xd23a3a, 0xf2f2f2, 0x46a05a, 0xf0b0c0],                    // polkagris, sweets
    [0xc8372d, 0x2b5d8a, 0xe2b13c, 0xf3ede0],                    // wooden horses, toys
  ];
  const cols = palettes[kind];
  // Two shelves across the display, a step at the back.
  for (const [y, inset] of [[h.y0 + 0.05, 0.28], [h.y0 + 0.75, 0.5]] as const) {
    const [sx, , sz] = p.at((h.s0 + h.s1) / 2, 0, inset);
    F.box('wood', sx, y + (inset > 0.3 ? 0.02 : 0), sz, w - 0.1, inset > 0.3 ? 0.04 : 0.04, inset > 0.3 ? 0.26 : 0.4, 0x5a3e2a, p.turn);
    const n = Math.max(3, Math.floor(w / (kind === 1 ? 0.14 : 0.22)));
    for (let i = 0; i < n; i++) {
      const s = h.s0 + 0.12 + (i + 0.5) * ((w - 0.24) / n);
      const c = cols[Math.floor(r() * cols.length)];
      const [gx, , gz] = p.at(s, 0, inset + (r() - 0.5) * 0.08);
      const top = y + 0.04;
      if (kind === 1) F.cylinder('goods', gx, top, gz, 0.035, 0.12 + r() * 0.16, c, 6);
      else if (kind === 2) { F.cylinder('goods', gx, top, gz, 0.06 + r() * 0.03, 0.08 + r() * 0.1, c, 7, 0.05); }
      else if (kind === 3) F.box('goods', gx, top + 0.11, gz, 0.04 + r() * 0.03, 0.18 + r() * 0.07, 0.16, c, p.turn);
      else if (kind === 0) F.box('goods', gx, top + 0.05, gz, 0.17, 0.08 + r() * 0.06, 0.2, c, p.turn + (r() - 0.5) * 0.3);
      else if (kind === 4) F.cylinder('goods', gx, top, gz, 0.03, 0.22, i % 2 ? 0xf2f2f2 : c, 6);
      else {
        // A Dala horse: body, legs block, neck and head.
        F.box('goods', gx, top + 0.07, gz, 0.12, 0.07, 0.05, c, p.turn);
        F.box('goods', gx + 0.04, top + 0.13, gz, 0.04, 0.09, 0.04, c, p.turn);
        F.box('goods', gx, top + 0.02, gz, 0.1, 0.04, 0.04, c, p.turn);
      }
    }
  }
}
