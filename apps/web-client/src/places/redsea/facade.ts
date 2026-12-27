import { BufferGeometry, Color, DataTexture, Float32BufferAttribute, LinearMipmapLinearFilter, RepeatWrapping, SRGBColorSpace } from 'three';
import { Frame, pick, rng, vary, type Batch } from './kit';

/**
 * Houses seen from further off, at a fraction of the cost of `house()`: each storey of each face is
 * one quad whose picture carries the windows (recessed glass, frames, sills, shutters open or shut,
 * balconies with railings, air conditioners) and, on the ground floor, doors, rolled shutters and
 * shop boards. The picture is neutral, so the vertex tint paints the plaster; a second picture of
 * the same layout lights some windows at night. Roofs keep real tanks, dishes and washing.
 *
 * The pictures are computed (no file), the same every time.
 */

/** Pixels a bay is wide and a storey tall; four bays across, four kinds of storey up. */
const CELL = 128;
export const FACADE_SIZE = CELL * 4;
/** Rows of the picture, bottom up. */
const ROW = { open: 0, shut: 1, balcony: 2, street: 3 } as const;
export const BAY = 3.0;

export function facadeTextures(): { map: DataTexture; lit: DataTexture } {
  const N = FACADE_SIZE;
  const px = new Uint8Array(N * N * 4);
  const em = new Uint8Array(N * N * 4);
  const r = rng(4711);
  const set = (x: number, y: number, c: readonly number[], a: Uint8Array = px): void => {
    if (x < 0 || y < 0 || x >= N || y >= N) return;
    const i = (y * N + x) * 4;
    a[i] = c[0]; a[i + 1] = c[1]; a[i + 2] = c[2]; a[i + 3] = 255;
  };
  const fill = (x0: number, y0: number, x1: number, y1: number, c: readonly number[] | ((x: number, y: number) => readonly number[]), a: Uint8Array = px): void => {
    for (let y = Math.max(0, Math.floor(y0)); y < Math.min(N, Math.ceil(y1)); y++) for (let x = Math.max(0, Math.floor(x0)); x < Math.min(N, Math.ceil(x1)); x++) set(x, y, typeof c === 'function' ? c(x, y) : c, a);
  };
  // Plaster everywhere: near white with grain, a little dirt toward the foot of each storey.
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const g = 232 + Math.floor((Math.sin(x * 12.9898 + y * 78.233) * 43758.5453 % 1 + 1) % 1 * 14) - 7;
    const foot = Math.max(0, 14 - (y % CELL)) * 1.2;
    set(x, y, [g - foot, g - foot - 2, g - foot - 5]);
    set(x, y, [0, 0, 0], em);
  }
  const SHUT = [[70, 130, 110], [70, 110, 150], [120, 90, 64], [150, 80, 64], [96, 130, 80], [170, 150, 110]];
  for (let row = 0; row < 4; row++) for (let bay = 0; bay < 4; bay++) {
    const X = bay * CELL; const Y = row * CELL;
    // A floor band at the top of each storey.
    fill(X, Y + CELL - 6, X + CELL, Y + CELL, [214, 210, 200]);
    fill(X, Y + CELL - 7, X + CELL, Y + CELL - 6, [190, 186, 178]);
    if (row === ROW.street) {
      // The street storey: a darker painted dado, then a door, a rolled shop shutter or a barred window per bay.
      fill(X, Y, X + CELL, Y + 18, [196, 186, 170]);
      fill(X, Y + 18, X + CELL, Y + 20, [226, 222, 212]);
      const kind = (bay + Math.floor(r() * 3)) % 3;
      if (kind === 0) {
        const c = pick([[40, 70, 110], [110, 40, 40], [60, 90, 60], [70, 70, 76]], r);
        fill(X + 40, Y, X + 88, Y + 96, [150, 146, 138]);
        fill(X + 44, Y, X + 84, Y + 92, c);
        for (const yy of [22, 46, 70]) fill(X + 48, Y + yy, X + 80, Y + yy + 3, c.map((v) => v * 0.7));
        fill(X + 38, Y + 96, X + 90, Y + 100, [210, 206, 196]);
        // A lamp over the door, lit at night.
        fill(X + 60, Y + 104, X + 68, Y + 110, [250, 236, 200]);
        fill(X + 60, Y + 104, X + 68, Y + 110, [255, 200, 130], em);
      } else if (kind === 1) {
        // A shop: shutter half up over a lit room, a coloured board with lettering above.
        const board = pick([[31, 95, 139], [47, 107, 90], [139, 47, 42], [165, 104, 42], [233, 194, 59]], r);
        fill(X + 8, Y, X + 120, Y + 70, [60, 52, 44]);
        fill(X + 12, Y, X + 116, Y + 40, [150, 120, 90]);
        fill(X + 12, Y, X + 116, Y + 40, [200, 150, 90], em);
        fill(X + 8, Y + 40, X + 120, Y + 72, (_x, y) => ((y - Y) % 4 < 2 ? [160, 162, 164] : [128, 130, 132]));
        fill(X + 6, Y + 76, X + 122, Y + 100, board);
        for (let k = 0; k < 5; k++) fill(X + 18 + k * 18 + r() * 4, Y + 84, X + 28 + k * 18, Y + 92, [242, 238, 228]);
      } else {
        fill(X + 36, Y + 34, X + 92, Y + 90, [40, 46, 52]);
        for (let k = 0; k <= 5; k++) fill(X + 36 + k * 11, Y + 34, X + 38 + k * 11, Y + 90, [40, 40, 40]);
        fill(X + 32, Y + 30, X + 96, Y + 34, [236, 232, 222]);
      }
      continue;
    }
    // A window: recessed glass darker at the top (the reveal's shadow), a white frame with a middle bar, a sill and its shadow.
    const x0 = X + 34; const x1 = X + 94; const y0 = Y + 38; const y1 = Y + 100;
    fill(x0 - 4, y0 - 2, x1 + 4, y1 + 4, [176, 170, 160]);
    fill(x0, y0, x1, y1, (_x, y) => { const t = (y - y0) / (y1 - y0); return [44 - t * 16, 52 - t * 16, 60 - t * 14]; });
    fill(x0, y0, x1, y0 + 3, [228, 224, 214]); fill(x0, y1 - 3, x1, y1, [228, 224, 214]);
    fill(x0, y0, x0 + 3, y1, [228, 224, 214]); fill(x1 - 3, y0, x1, y1, [228, 224, 214]);
    fill((x0 + x1) / 2 - 1, y0, (x0 + x1) / 2 + 2, y1, [228, 224, 214]);
    fill(x0 + 3, y1 - 8, x1 - 3, y1 - 3, [24, 26, 30]);
    fill(x0 - 6, y0 - 6, x1 + 6, y0 - 1, [246, 244, 238]);
    fill(x0 - 6, y0 - 9, x1 + 6, y0 - 6, [150, 146, 138]);
    // Lit at night on some.
    if (r() < 0.5) fill(x0 + 3, y0 + 3, x1 - 3, y1 - 8, r() < 0.85 ? [255, 176, 100] : [120, 150, 255], em);
    const sc = pick(SHUT, r);
    const louvre = (a: number, b: number, top: number): void => fill(a, y0, b, top, (_x, y) => ((y - y0) % 5 < 3 ? sc : sc.map((v) => v * 0.7)));
    if (row === ROW.open) {
      // Shutters folded back against the wall either side.
      louvre(x0 - 30, x0 - 2, y1);
      louvre(x1 + 2, x1 + 30, y1);
      if (r() < 0.3) fill(x0 + 6, y0 - 22, x0 + 40, y0 - 8, [232, 232, 228]);
    } else if (row === ROW.shut) {
      const top = r() < 0.5 ? y1 : y0 + (y1 - y0) * (0.4 + r() * 0.4);
      louvre(x0 + 2, x1 - 2, top);
      if (r() < 0.4) { fill(x0 + 8, y0 - 26, x0 + 46, y0 - 8, [236, 236, 232]); fill(x0 + 10, y0 - 24, x0 + 44, y0 - 22, [190, 190, 186]); }
    } else {
      // A balcony: its slab, a shadow under it, iron railing, washing on some.
      fill(X + 6, y0 - 12, X + 122, y0 - 4, [226, 222, 212]);
      fill(X + 6, y0 - 16, X + 122, y0 - 12, [140, 136, 128]);
      fill(X + 6, y0 + 32, X + 122, y0 + 35, [44, 44, 46]);
      for (let x = X + 8; x < X + 122; x += 6) fill(x, y0 - 4, x + 2, y0 + 33, [50, 50, 52]);
      if (r() < 0.6) {
        fill(X + 10, y0 + 58, X + 118, y0 + 59, [200, 200, 200]);
        for (let x = X + 14; x < X + 112; x += 14 + r() * 8) fill(x, y0 + 36 + r() * 8, x + 9 + r() * 6, y0 + 58, pick([[216, 32, 42], [242, 242, 238], [31, 58, 138], [233, 194, 59], [122, 176, 224], [232, 106, 154]], r));
      }
    }
  }
  const tex = (a: Uint8Array, srgb: boolean): DataTexture => {
    const t = new DataTexture(a, N, N);
    t.wrapS = RepeatWrapping;
    t.magFilter = 1006; // LinearFilter
    t.minFilter = LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    t.anisotropy = 4;
    if (srgb) t.colorSpace = SRGBColorSpace;
    t.needsUpdate = true;
    return t;
  };
  return { map: tex(px, true), lit: tex(em, true) };
}

/** Pick a row of the picture: v from the bottom of that storey kind to its top, a hair inside. */
const vOf = (row: number): [number, number] => [(row * CELL + 1) / FACADE_SIZE, ((row + 1) * CELL - 1) / FACADE_SIZE];

/** One face of storeys: a quad per storey along the line a..b (world x, z) from `y` up, outward to the right of a→b. */
function face(batch: Batch, ax: number, az: number, bx: number, bz: number, y: number, storeys: number, ground: number, rows: readonly number[], colour: Color, r: () => number): void {
  const len = Math.hypot(bx - ax, bz - az);
  const bays = Math.max(1, Math.round(len / BAY));
  const nx = -(bz - az) / len; const nz = (bx - ax) / len;
  const pos: number[] = []; const nor: number[] = []; const uv: number[] = [];
  let y0 = y;
  for (let s = 0; s < storeys; s++) {
    const h = s === 0 ? ground : BAY;
    const [v0, v1] = vOf(rows[Math.min(s, rows.length - 1)]);
    const u0 = Math.floor(r() * 4) / 4;
    const u1 = u0 + bays / 4;
    const P = [[ax, y0, az, u0, v0], [bx, y0, bz, u1, v0], [bx, y0 + h, bz, u1, v1], [ax, y0 + h, az, u0, v1]];
    for (const i of [0, 1, 2, 0, 2, 3]) { pos.push(P[i][0], P[i][1], P[i][2]); nor.push(nx, 0, nz); uv.push(P[i][3], P[i][4]); }
    y0 += h;
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  batch.geometry('facade', g, colour, false);
}

export interface Block { x0: number; x1: number; z0: number; z1: number; y: number; storeys: number; seed: number; colour?: number; front?: 'n' | 's' | 'e' | 'w'; street?: boolean; unfinished?: boolean }

const WALLS = [0xe8dfcf, 0xe8dfcf, 0xd8c7a8, 0xeee6d6, 0xd9cdb6, 0x9ec3d6, 0xa9d3b8, 0xe6a58c, 0xe2cf9a, 0xc9b8d6, 0xf0d8b8, 0xb8d0c8, 0xe9c9b0, 0xdcd4c4];
const WASHING = [0xd8202a, 0xf2f2ee, 0x1f3a8a, 0xf2f2ee, 0xe9c23b, 0x2a2a2a, 0x7ab0e0, 0xe86a9a, 0x3a8a4a];

/**
 * A cheap house: a block of storeys whose faces are the facade picture, a plinth into the slope,
 * a roof slab and parapet, and real things on the roof (tank, dish, washing, stair hut, bare columns).
 */
export function cheapHouse(batch: Batch, o: Block): void {
  const r = rng(o.seed);
  const wall = vary(o.colour ?? pick(WALLS, r), r, 0.05);
  const n = Math.max(1, o.storeys);
  const gh = 3.2;
  const upper = pick([ROW.open, ROW.shut, ROW.open, ROW.balcony], r);
  const rows = [o.street === false ? upper : ROW.street, upper, r() < 0.5 ? ROW.balcony : upper, pick([ROW.open, ROW.shut], r), upper];
  const side = [upper, upper, upper, upper, upper];
  const { x0, x1, z0, z1, y } = o;
  const front = o.front ?? 's';
  // Faces, each outward: the front gets the street storey, the others plain windows.
  const F = new Frame(batch, 0, 0, 0, 0);
  F.span('stone', x0 - 0.02, x1 + 0.02, y - 2.5, y + 0.3, z0 - 0.02, z1 + 0.02, vary(0xb8a888, r, 0.05), 1);
  const faces: [string, number, number, number, number][] = [['s', x0, z1, x1, z1], ['n', x1, z0, x0, z0], ['e', x1, z1, x1, z0], ['w', x0, z0, x0, z1]];
  for (const [id, ax, az, bx, bz] of faces) face(batch, ax, az, bx, bz, y + 0.3, n, gh - 0.3, id === front ? rows : side, wall, r);
  // Roof slab, parapet.
  const top = y + 0.3 + (gh - 0.3) + (n - 1) * BAY;
  F.span('concrete', x0 - 0.05, x1 + 0.05, top - 0.02, top + 0.14, z0 - 0.05, z1 + 0.05, 0xc8c2b4, 1);
  const pp = 0.7 + r() * 0.4;
  for (const [a0, a1, b0, b1] of [[x0, x1, z0, z0 + 0.15], [x0, x1, z1 - 0.15, z1], [x0, x0 + 0.15, z0, z1], [x1 - 0.15, x1, z0, z1]]) F.span('plaster', a0, a1, top + 0.14, top + 0.14 + pp, b0, b1, wall, 1);
  const cx = (x0 + x1) / 2; const cz = (z0 + z1) / 2; const w = x1 - x0; const d = z1 - z0;
  if (o.unfinished ?? r() < 0.35) {
    // Bare columns and rebar of the floor still to come, a little red brick.
    for (const px of [x0 + 0.25, x1 - 0.25]) for (const pz of [z0 + 0.25, z1 - 0.25]) {
      F.span('concrete', px - 0.15, px + 0.15, top, top + 2.6, pz - 0.15, pz + 0.15, 0x9a9890);
      F.rod('metal', [px, top + 2.6, pz], [px + (r() - 0.5) * 0.1, top + 3.2, pz + (r() - 0.5) * 0.1], 0.012, 0x6a3a2a, 3);
    }
    if (r() < 0.7) F.span('brick', x0 + 0.3, x1 - 0.3, top + 0.14, top + 0.9 + r() * 1.4, z0 + 0.2, z0 + 0.42, 0xffffff);
  } else {
    if (r() < 0.6 && n >= 2) { F.span('plaster', x0 + 0.3, x0 + 2.4, top, top + 2.3, z0 + 0.3, z0 + 2.6, wall); F.span('concrete', x0 + 0.2, x0 + 2.5, top + 2.3, top + 2.42, z0 + 0.2, z0 + 2.7, 0xc8c2b4); }
  }
  batch.small(140, () => {
    // Water tanks: black plastic drums on a stand, or a white one.
    for (let k = 0; k < 1 + Math.floor(r() * 2); k++) {
      const tx = cx + (r() - 0.5) * (w - 1.6); const tz = cz + (r() - 0.5) * (d - 1.6);
      F.cylinder('paint', tx, top + 0.14, tz, 0.5, 1.0, pick([0x2a2a2a, 0x2a2a2a, 0xe8e4da, 0x3a6a9a], r), 7);
    }
    // A satellite dish or two, tipped up to the south.
    for (let k = 0; k < (r() < 0.7 ? 1 + Math.floor(r() * 2) : 0); k++) {
      const dx = cx + (r() - 0.5) * (w - 1); const dz = cz + (r() - 0.5) * (d - 1);
      F.rod('metal', [dx, top + 0.14, dz], [dx, top + 0.8, dz], 0.03, 0x9a9a9a, 3);
      F.dome('metal', dx, top + 0.9, dz, 0.45, 0xe8e8e2, 0.3, true, 8, 1);
    }
    // Washing on a line across the roof.
    if (r() < 0.55) {
      const z = cz + (r() - 0.5) * (d - 2);
      F.rod('metal', [x0 + 0.4, top + 1.7, z], [x1 - 0.4, top + 1.7, z], 0.008, 0xd8d8d8, 3);
      for (let x = x0 + 0.6; x < x1 - 0.9; x += 0.55 + r() * 0.3) F.quad('cloth', [x, top + 1.7 - 0.4 - r() * 0.4, z], [x + 0.4, top + 1.25, z], [x + 0.4, top + 1.7, z], [x, top + 1.7, z], pick(WASHING, r));
    }
  });
}

/** A low wall round a yard, with a gate on the side named, from (x0, z0) to (x1, z1) at height h. */
export function yardWall(batch: Batch, x0: number, x1: number, z0: number, z1: number, y: (x: number, z: number) => number, colour: number, gate: 'n' | 's' | 'e' | 'w', r: () => number, h = 2.0): void {
  const F = new Frame(batch, 0, 0, 0, 0);
  const c = vary(colour, r, 0.05);
  const run = (ax: number, az: number, bx: number, bz: number, hasGate: boolean): void => {
    const len = Math.hypot(bx - ax, bz - az);
    const mid = 0.5 * len;
    const segs: [number, number][] = hasGate ? [[0, mid - 1.4], [mid + 1.4, len]] : [[0, len]];
    for (const [s0, s1] of segs) {
      const p0x = ax + ((bx - ax) * s0) / len; const p0z = az + ((bz - az) * s0) / len;
      const p1x = ax + ((bx - ax) * s1) / len; const p1z = az + ((bz - az) * s1) / len;
      const yy = Math.min(y(p0x, p0z), y(p1x, p1z));
      F.span('plaster', Math.min(p0x, p1x) - 0.1, Math.max(p0x, p1x) + 0.1, yy - 1.5, yy + h, Math.min(p0z, p1z) - 0.1, Math.max(p0z, p1z) + 0.1, c);
      F.span('stone', Math.min(p0x, p1x) - 0.13, Math.max(p0x, p1x) + 0.13, yy + h, yy + h + 0.08, Math.min(p0z, p1z) - 0.13, Math.max(p0z, p1z) + 0.13, 0xd8d0c0);
    }
    if (hasGate) {
      const gx = ax + ((bx - ax) * mid) / len; const gz = az + ((bz - az) * mid) / len;
      const along = Math.abs(bx - ax) > Math.abs(bz - az);
      const gc = pick([0x2f6fb3, 0x2f6b5a, 0x6a2a2a, 0x2a2a2a], r);
      const yy = y(gx, gz);
      if (along) F.span('metal', gx - 1.3, gx + 1.3, yy, yy + h - 0.1, gz - 0.04, gz + 0.04, gc);
      else F.span('metal', gx - 0.04, gx + 0.04, yy, yy + h - 0.1, gz - 1.3, gz + 1.3, gc);
    }
  };
  run(x0, z0, x1, z0, gate === 'n');
  run(x0, z1, x1, z1, gate === 's');
  run(x0, z0, x0, z1, gate === 'w');
  run(x1, z0, x1, z1, gate === 'e');
}

/** A parked car in a few boxes: body, cabin with dark glass, wheels; a pick-up has a bed instead of a back. */
export function boxCar(batch: Batch, x: number, y: number, z: number, yaw: number, colour: number, pickup: boolean): void {
  const F = new Frame(batch, x, y, z, yaw);
  F.box('paint', 0, 0.62, 0, 1.75, 0.65, 4.2, colour, 0, 1);
  if (pickup) {
    F.box('paint', 0, 1.25, 0.6, 1.65, 0.7, 1.7, colour, 0, 1);
    F.box('glass', 0, 1.3, 0.62, 1.67, 0.45, 1.6, new Color(0.04, 0.05, 0.06), 0, 1);
    F.span('paint', -0.86, 0.86, 0.95, 1.2, -2.08, -0.3, colour);
  } else {
    F.box('paint', 0, 1.25, -0.2, 1.6, 0.62, 2.3, colour, 0, 1);
    F.box('glass', 0, 1.27, -0.2, 1.62, 0.42, 2.2, new Color(0.04, 0.05, 0.06), 0, 1);
  }
  for (const sx of [-0.8, 0.8]) for (const sz of [-1.35, 1.35]) F.box('paint', sx, 0.33, sz, 0.22, 0.62, 0.62, 0x1e1e1e, 0, 1);
  F.span('glow', -0.7, -0.45, 0.65, 0.78, 2.09, 2.11, new Color(0.9, 0.9, 0.85));
  F.span('glow', 0.45, 0.7, 0.65, 0.78, 2.09, 2.11, new Color(0.9, 0.9, 0.85));
}
