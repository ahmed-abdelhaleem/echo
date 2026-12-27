import { Color } from 'three';
import type { TownBuild } from './town-build';
import { house, type Facing, type HouseSpec } from './town-buildings-house';
import { ball, Frame, rng, vary, type Batch } from './town-buildings-kit';
import { BLOCKS, type Rect } from './town-plan';

/**
 * Terraced houses with small front gardens: runs of two to five houses that share a
 * style, each painted its own colour, with a gap between runs to walk through to the
 * back gardens.
 */

const RENDERS = [0xe9dcc4, 0xd7c6a8, 0xa9bfb4, 0x9fb3c6, 0xe3c7b5, 0xf0ead8, 0xc9d1c1, 0xd9b48f, 0xb8c4c9, 0xe8d9a8, 0xcfa79a, 0xf2efe6];
const BRICKS = [0xd09a86, 0xb98674, 0xe0b8a4, 0x9e7464];
const DOORS = [0x1f3a5a, 0x7a1f1f, 0x2f5a3a, 0x1d1d1d, 0x4f6a7a, 0x8a6a2a, 0x5a2a4a, 0xd8d2c4, 0x2a5a5a];

export interface Row {
  /** The ground the row stands on, front edge first. */
  facing: Facing;
  /** Along the street: from, to. */
  from: number; to: number;
  /** The street-side edge of the block, where the garden wall stands. */
  line: number;
  garden: number;
  depth: number;
  /** Back fence, measured from the line, inward. */
  yard: number;
  /** Open gaps along the row: [from, to]. */
  gaps: [number, number][];
  seed: number;
}

/** Map a row's (along, inward) to a world rect, given the facing. */
function rectOf(row: Row, a0: number, a1: number, i0: number, i1: number): Rect {
  const lo = Math.min(a0, a1);
  const hi = Math.max(a0, a1);
  if (row.facing === 's') return { x0: lo, x1: hi, z0: row.line - i1, z1: row.line - i0 };
  if (row.facing === 'n') return { x0: lo, x1: hi, z0: row.line + i0, z1: row.line + i1 };
  if (row.facing === 'e') return { x0: row.line - i1, x1: row.line - i0, z0: lo, z1: hi };
  return { x0: row.line + i0, x1: row.line + i1, z0: lo, z1: hi };
}

export function terraceRow(c: TownBuild, batch: Batch, row: Row): void {
  const r = rng(row.seed);
  let a = row.from;
  let run = 0;
  let style: Partial<HouseSpec> = {};
  let n = 0;
  let fresh = true;
  while (a < row.to - 4) {
    const gap = row.gaps.find(([g0, g1]) => a >= g0 - 0.01 && a < g1);
    if (gap) { a = gap[1]; run = 0; continue; }
    const nextGap = row.gaps.filter(([g0]) => g0 > a).sort((p, q) => p[0] - q[0])[0];
    const limit = Math.min(row.to, nextGap ? nextGap[0] : Infinity);
    if (run === 0) {
      // A new run: its own roof, height, wall and window style.
      run = 2 + Math.floor(r() * 4);
      const brick = r() < 0.35;
      style = {
        floors: r() < 0.3 ? 3 : 2, wall: brick ? 'brick' : 'render', roof: r() < 0.6 ? 'slate' : 'clay',
        ridge: r() < 0.18 ? 'z' : 'x', groundH: 2.9, floorH: 2.75, pitch: 0.55 + r() * 0.3,
        tint: brick ? BRICKS[Math.floor(r() * BRICKS.length)] : 0,
      };
    }
    let w = 4.8 + r() * 1.8;
    if (limit - (a + w) < 4.6) w = limit - a;
    if (w < 4) { a = limit; continue; }
    if (w > 7.5) w = Math.min(w, (limit - a) / 2);
    const tint = style.wall === 'brick' ? style.tint! : RENDERS[Math.floor(r() * RENDERS.length)];
    const rect = rectOf(row, a, a + w, row.garden, row.garden + row.depth);
    const doorLeft = r() < 0.5;
    const spec: HouseSpec = {
      rect, facing: row.facing, floors: style.floors!, wall: style.wall!, roof: style.roof!, ridge: style.ridge, groundH: style.groundH, floorH: style.floorH,
      pitch: style.pitch, tint, seed: row.seed * 100 + n, door: DOORS[Math.floor(r() * DOORS.length)],
      trim: r() < 0.8 ? 0xf1ede4 : 0x2d3a34,
      left: 'blank', right: 'blank', name: `terrace ${row.seed}-${n}`,
    };
    // The door sits to one side, a bay window on the other on some houses.
    const door = doorLeft ? 1.05 : w - 1.05;
    spec.doorAt = door;
    if (r() < 0.45 && w > 5) spec.bay = doorLeft ? [2.0, w - 0.5] : [0.5, w - 2.0];
    // Ends of a run show their side walls, with windows.
    const startIsLeft = row.facing === 's' || row.facing === 'w';
    const first = a === row.from || row.gaps.some(([, g1]) => Math.abs(g1 - a) < 0.01) || fresh;
    const last = run === 1 || a + w >= limit - 0.01;
    if (first) spec[startIsLeft ? 'left' : 'right'] = 'auto';
    if (last) spec[startIsLeft ? 'right' : 'left'] = 'auto';
    fresh = last;
    const built = house(c, batch, spec);
    garden(c, batch, row, w, door, built.frame, r);
    a += w;
    run--;
    n++;
  }
}

/** A low front wall with a gate gap, a path, a hedge; at the back a fence and sometimes a shed. */
function garden(c: TownBuild, batch: Batch, row: Row, w: number, door: number, house: Frame, r: () => number): void {
  // Work in the house's own frame: front at z = 0, the street at z = +garden.
  const F = new Frame(batch, house.x, house.y, house.z, house.yaw);
  const g = row.garden;
  const wallC = vary(r() < 0.5 ? 0xb9a58e : 0x9a8a7a, r, 0.08);
  const stoneTop = vary(0xd6cfc2, r, 0.05);
  const gate0 = door - 0.55;
  const gate1 = door + 0.55;
  const y = 0.0;
  for (const [s0, s1] of [[0, gate0], [gate1, w]]) {
    if (s1 - s0 < 0.05) continue;
    F.box('brick', (s0 + s1) / 2, y + 0.3, g - 0.15, s1 - s0, 0.8, 0.24, wallC, 0, 1);
    F.box('stone', (s0 + s1) / 2, y + 0.73, g - 0.15, s1 - s0 + 0.02, 0.07, 0.3, stoneTop, 0);
  }
  // Gate posts and a little iron gate, half open.
  for (const s of [gate0 - 0.12, gate1 + 0.12]) F.box('brick', s, y + 0.45, g - 0.15, 0.26, 1.1, 0.3, wallC.clone().multiplyScalar(0.9), 0, 1);
  const gate = new Color(0x1e2224);
  const open = 0.6 + r() * 0.6;
  const gx = gate0 + 0.02;
  const gz = g - 0.15;
  const len = 1.05;
  const cx = gx + (Math.cos(open) * len) / 2;
  const cz = gz - (Math.sin(open) * len) / 2;
  F.box('metal', cx, y + 0.55, cz, len, 0.04, 0.03, gate, open);
  F.box('metal', cx, y + 0.95, cz, len, 0.04, 0.03, gate, open);
  for (let k = 0; k < 7; k++) {
    const t = (k + 0.5) / 7 - 0.5;
    F.box('metal', cx + Math.cos(open) * len * t, y + 0.75, cz - Math.sin(open) * len * t, 0.02, 0.44, 0.02, gate, open);
  }
  // Path of slabs to the door.
  F.box('paving', door, y + 0.02, g / 2, 1.0, 0.04, g - 0.3, 0xc4bcb0, 0, 1);
  // Low dividing wall to the next garden.
  F.box('brick', w - 0.06, y + 0.25, g / 2, 0.14, 0.6, g - 0.3, wallC, 0, 1);
  // Hedge or shrubs on the side away from the path.
  const hs0 = door < w / 2 ? gate1 + 0.25 : 0.2;
  const hs1 = door < w / 2 ? w - 0.25 : gate0 - 0.25;
  if (hs1 - hs0 > 0.6) {
    const leaf = new Color(0x3d5a2c).multiplyScalar(0.75 + r() * 0.5);
    if (r() < 0.6) {
      // A clipped hedge: a box core with soft lumps along its top and face.
      F.box('leaf', (hs0 + hs1) / 2, y + 0.45, g - 0.6, hs1 - hs0 - 0.1, 0.9, 0.5, leaf, 0, 1);
      for (let s = hs0 + 0.25; s < hs1 - 0.2; s += 0.45) ball(F, 'leaf', s, y + 0.85, g - 0.6, 0.3, leaf.clone().multiplyScalar(0.9 + r() * 0.25), 0.6, 6, 3);
    } else for (let k = 0; k < 3; k++) ball(F, 'leaf', hs0 + (hs1 - hs0) * (k + 0.5) / 3, y + 0.35, g * (0.25 + r() * 0.4), 0.3 + r() * 0.2, leaf.clone().multiplyScalar(0.85 + r() * 0.3), 1.1);
  }
  // A wheelie bin by the wall on some.
  if (r() < 0.5) {
    const bin = [0x2a4a2a, 0x2a2a2a, 0x3a4a6a][Math.floor(r() * 3)];
    const bx = door < w / 2 ? w - 0.5 : 0.5;
    F.box('metal', bx, y + 0.5, g * 0.35, 0.58, 1.0, 0.72, bin, 0, 1);
    F.box('metal', bx, y + 1.02, g * 0.35 - 0.02, 0.62, 0.05, 0.78, new Color(bin).multiplyScalar(0.8), 0);
  }
  // Back fence and a shed.
  const back = row.yard - row.garden;
  F.box('timber', w / 2, y + 0.8, -back + 0.05, w, 1.7, 0.06, 0x8a6a4a, 0, 1);
  F.box('timber', w - 0.03, y + 0.8, -(row.depth + back) / 2, 0.06, 1.7, back - row.depth, 0x8a6a4a, 0, 1);
  if (r() < 0.45 && back - row.depth > 5) {
    const sx = 0.6 + r() * Math.max(0.1, w - 3.2);
    F.box('timber', sx + 1.1, y + 1.0, -back + 1.4, 2.2, 2.0, 2.4, 0x6a5a48, 0, 1);
    F.box('iron', sx + 1.1, y + 2.08, -back + 1.4, 2.4, 0.08, 2.6, 0x4a4e50, 0.0);
    c.world.box('shed', F.wx(sx + 1.1, -back + 1.4), F.wz(sx + 1.1, -back + 1.4), 2.4, 2.4, { yaw: F.yaw, y1: house.y + 2.1 });
  }
  // Blockers: the front wall (gate left open), the divider and the back fence.
  const wall = (s0: number, s1: number, z0: number, z1: number, h: number): void => {
    const x = (s0 + s1) / 2;
    const z = (z0 + z1) / 2;
    c.world.box('garden', F.wx(x, z), F.wz(x, z), Math.abs(s1 - s0), Math.abs(z1 - z0), { yaw: F.yaw, y1: house.y + h });
  };
  wall(0, gate0 - 0.25, g - 0.3, g, 0.8);
  wall(gate1 + 0.25, w, g - 0.3, g, 0.8);
  wall(w - 0.13, w, 0.1, g - 0.3, 0.7);
  wall(0, w, -back, -back + 0.1, 1.7);
  wall(w - 0.06, w, -back, -row.depth, 1.7);
}

/** Every terraced street: north of Mill Lane, west of West Street. */
export function terraces(c: TownBuild, batch: Batch): void {
  const north = BLOCKS.terraceNorth;
  terraceRow(c, batch, {
    facing: 's', from: north.x0 + 2, to: north.x1 - 1, line: north.z1, garden: 3.4, depth: 8.6, yard: north.z1 - north.z0 - 0.4,
    gaps: [[-63, -57], [-2.5, 2.5], [27, 30.5]], seed: 11,
  });
  const west = BLOCKS.terraceWest;
  terraceRow(c, batch, {
    facing: 'e', from: west.z0 + 1, to: 21, line: west.x1, garden: 3.4, depth: 8.6, yard: 24,
    gaps: [[-12, -9], [6, 9]], seed: 23,
  });
}
