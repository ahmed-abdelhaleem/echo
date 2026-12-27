import { BufferGeometry, Color, Float32BufferAttribute, Mesh, MeshStandardMaterial, type Material } from 'three';
import type { OpenBuild } from '../../open/build';
import { patch } from '../../open/patch';
import { groundGeometry, type Sand } from '../../open/sand';
import type { Rect } from '../../open/types';
import { cheapHouse } from './facade';
import { boulder, Frame, pick, rng, vary, type Batch } from './kit';
import { BEACH_STEPS, beachHeight as beachHeightAt, BLOCKS, ground, MAMSHA, MOLES, MOLE_Y, QUAY_Y, onRoad, ROAD_RECTS, SEA_WALL, SLIP, TOWN_Y } from './plan';

/**
 * What everything stands on: the town's dusty paving, the gravel plain to the west, the roads
 * with their black-and-white kerbs, the Mamsha's pavers, the mosque plaza's pale stone, the
 * quays, moles and their armour stones, the sea wall and its steps, the beach, and far off the
 * bare layered mountains and the plain that runs to them.
 */

/** Coral sand: warm and pale, never white; the yard's is trodden and darker. */
const BEACH_SAND = 0xe9cfa2;
const YARD_SAND = 0xcdb088;

const sheet = (b: OpenBuild, g: BufferGeometry, m: Material, name: string, lift = 0): Mesh => {
  if (lift) g.translate(0, lift, 0);
  const mesh = new Mesh(g, m);
  mesh.receiveShadow = true;
  mesh.name = name;
  b.scene.add(mesh);
  return mesh;
};

/** A flat rectangle that follows the ground, `lift` above it. */
const patchOf = (r: Rect, step: number, lift: number): BufferGeometry => groundGeometry((x, z) => ground(x, z) + lift, r, step);

export async function buildGround(b: OpenBuild, batch: Batch, sand: Sand): Promise<void> {
  const k = b.kit;
  const [paving, gravel, asphalt, pavers, marble, quay, earth] = await Promise.all([
    k.surface('concrete_pavement_02', { size: 3.2, color: 0xe6d6bc, normal: 0.6, env: 0.25 }),
    k.surface('gravel_floor', { size: 3.5, color: 0xe8c9a0 }),
    // Sun-bleached, dusty tarmac: the asphalt photograph made grey, its colour given per vertex (roadColours).
    k.surface('asphalt_02', { size: 4.5, grey: true, normal: 0.45, roughness: 0.96 }),
    k.surface('cobblestone_square', { size: 1.6, color: 0xf2dcc4, normal: 0.6, env: 0.25 }),
    // The plaza: warm stone slabs, not a white tiled grid.
    k.surface('concrete_pavement_02', { size: 1.9, color: 0xf4e6d0, normal: 0.7, roughness: 0.9, env: 0.25 }),
    k.surface('concrete_pavement_02', { size: 2.2, color: 0xe2d2b6, normal: 0.8, env: 0.25 }),
    k.surface('mud_cracked_dry_03', { size: 4, color: 0xe0c49a }),
  ]);

  // ---- the town and the plain
  sheet(b, patchOf({ x0: -110, x1: 30, z0: -195, z1: 195 }, 2, 0), paving, 'town ground');
  sheet(b, patchOf({ x0: -160, x1: -110, z0: -195, z1: 195 }, 2, 0), gravel, 'plain ground');
  // Dusty earth on the open lots: the microbus yard and the lookout.
  sheet(b, patchOf(BLOCKS.microbusYard, 2, 0.02), earth, 'yard ground');
  sheet(b, patchOf({ x0: -152, x1: -124, z0: 138, z1: 166 }, 1, 0.02), earth, 'lookout ground');
  // Roads, the promenade and the plaza, a little above the ground.
  const tarmac = b.own.add(patch(asphalt, 'rs-road-tint', 0, () => {}));
  tarmac.vertexColors = true;
  tarmac.color.set(0xffffff);
  tarmac.name = 'rs-road';
  // Rough dusty tarmac hardly mirrors the sky: at the photograph's 0.5 the blue sky sheen washed it out to one pale grey.
  tarmac.envMapIntensity = 0.1;
  for (const [i, r] of ROAD_RECTS.entries()) sheet(b, roadColours(patchOf(r, 0.5, 0.025)), tarmac, `road ${i}`);
  sheet(b, patchOf(MAMSHA, 2, 0.03), pavers, 'mamsha');
  sheet(b, patchOf({ x0: 30, x1: 62, z0: -128, z1: -100 }, 2, 0.03), marble, 'mosque plaza');
  sheet(b, patchOf({ x0: 30, x1: 62, z0: -170, z1: -128 }, 2, 0.02), marble, 'mosque court');

  // ---- the harbour land: quay, the land north of it, the boatyard (sand)
  sheet(b, patchOf({ x0: 30, x1: 60, z0: -100, z1: -6 }, 1, 0), quay, 'quay');
  sheet(b, patchOf({ x0: 30, x1: 62, z0: -195, z1: -170 }, 2, 0), paving, 'north shore');
  sheet(b, patchOf({ x0: 30, x1: 82, z0: 2, z1: 46 }, 1, 0), sand.material({ kind: 'beach', tone: YARD_SAND, prints: 0.06 }), 'boatyard ground');
  sheet(b, patchOf({ x0: 30, x1: 60, z0: -6, z1: 2 }, 1, 0), quay, 'yard apron');
  sheet(b, patchOf(SLIP, 0.5, 0.01), quay, 'slip');
  sheet(b, patchOf(BLOCKS.slipway, 0.5, 0.01), quay, 'boatyard slip');

  // ---- the beach, from the sea wall down past the waterline
  sheet(b, groundGeometry(ground, { x0: 30, x1: 98, z0: 44, z1: 195 }, 1), sand.material({ kind: 'beach', tone: BEACH_SAND, wetLine: 0.22 }), 'beach');

  // ---- edges: kerbs, the quay and mole walls, armour stones, the sea wall and its steps
  const F = new Frame(batch, 0, 0, 0, 0);
  const r = rng(77);
  // Kerbs painted black and white on the main roads (the Corniche and Tariq El Gabal); plain worn concrete,
  // chipped and dusty, on the town's own streets. Low, so feet do not catch.
  for (const [ri, rr] of ROAD_RECTS.entries()) {
    const main = ri === 0 || ri === 3;
    const alongX = rr.x1 - rr.x0 > rr.z1 - rr.z0;
    const [a0, a1] = alongX ? [rr.x0, rr.x1] : [rr.z0, rr.z1];
    for (const side of alongX ? [rr.z0, rr.z1] : [rr.x0, rr.x1]) {
      for (let a = a0; a < a1 - 0.5; a += 1) {
        const x = alongX ? a + 0.5 : side;
        const z = alongX ? side : a + 0.5;
        if (ROAD_RECTS.some((o) => o !== rr && x > o.x0 - 0.3 && x < o.x1 + 0.3 && z > o.z0 - 0.3 && z < o.z1 + 0.3)) continue;
        const y = ground(x, z);
        const c = main ? (Math.floor(a) % 2 ? 0x222222 : 0xeeeae2) : vary(0xb4ab9a, r, 0.07);
        if (alongX) F.span('paint', a, a + 1, y, y + 0.07, side - 0.1, side + 0.1, c);
        else F.span('paint', side - 0.1, side + 0.1, y, y + 0.07, a, a + 1, c);
      }
    }
  }
  streetDetail(F, r);
  // The quay's edge: a wall into the basin with a stone coping.
  const wall = (x0: number, x1: number, z0: number, z1: number, top: number): void => {
    F.span('concrete', x0, x1, -4.6, top - 0.02, z0, z1, 0xb4ac9c);
    F.span('stone', x0 - 0.05, x1 + 0.05, top - 0.02, top + 0.1, z0 - 0.05, z1 + 0.05, 0xd8d0bc);
  };
  wall(59.4, 60.2, -100, SLIP.z0, QUAY_Y);
  wall(59.4, 60.2, SLIP.z1, -6, QUAY_Y);
  wall(60, 82.2, 1.6, 2.4, QUAY_Y);
  wall(81.8, 82.6, 2, BLOCKS.slipway.z0, QUAY_Y);
  wall(81.8, 82.6, BLOCKS.slipway.z1, 46, QUAY_Y);
  // Armour stones: quarried limestone boulders bleached by the sun, pale buff and grey, worn round at
  // every edge; where the sea washes them, the skin is dark and wet up to a hand over the still water line.
  // Each big one has a smaller one or two lodged half into it and the next, so the heap reads as boulders
  // in three sizes, not as a row of tipped boxes. (The draws from `r` are the same as the boxes' were,
  // so nothing built after the stones moves; the small stones draw from a generator of their own.)
  const small = rng(4471);
  const stone = (x: number, y: number, z: number, w: number, h: number, d: number, tipX: number, tipZ: number, turn: number, colour: Color, wet: number, dark: Color, detail: number): void => {
    const g = boulder(Math.floor(small() * 1e9), w, h, d, detail, wet - y, dark)
      .rotateX(tipX).rotateZ(tipZ).rotateY(turn).translate(x, y, z);
    F.batch.geometry('stone', g, colour, false);
  };
  const armour = (x: number, y: number, z: number, s: number, turn: number): void => {
    // Tipped every way, as they fell when they were dumped: not a flight of steps.
    const tipX = (r() - 0.5) * 0.5; const tipZ = (r() - 0.5) * 0.5;
    const colour = vary(pick([0xd9ccb2, 0xcfc4ae, 0xe2d6bf, 0xc9bca2], r), r, 0.05);
    const wet = 0.22 + r() * 0.12;
    const bottom = y - s / 2;
    const dark = bottom < wet ? vary(0x5e5446, r, 0.06) : new Color(0x5e5446);
    // The wet skin's colour as a share of the dry stone's, so the vertex shade can carry it.
    // (Kept a little lighter and warmer than the dark itself: under the blue sky's mirror the full dark read violet.)
    const share = (a: number, b: number, warm: number): number => Math.min(1, 0.3 + 0.7 * (a / b)) * warm;
    const ratio = new Color(share(dark.r, colour.r, 1), share(dark.g, colour.g, 0.97), share(dark.b, colour.b, 0.88));
    stone(x, y, z, s * 1.45, s * 1.05, s * 1.2, tipX, tipZ, turn, colour, wet, ratio, 2);
    // One or two smaller ones wedged into its flank, half buried in it and in the ground.
    const n = 1 + Math.floor(small() * 2);
    for (let i = 0; i < n; i++) {
      const a = turn + small() * Math.PI * 2;
      const m = s * (i === 0 ? 0.55 + small() * 0.15 : 0.3 + small() * 0.12);
      const sx = x + Math.cos(a) * s * 0.75; const sz = z + Math.sin(a) * s * 0.65;
      const sy = y - s * 0.35 + m * 0.2;
      stone(sx, sy, sz, m * 1.35, m, m * 1.15, (small() - 0.5) * 0.8, (small() - 0.5) * 0.8, small() * 6.3, vary(colour.getHex(), small, 0.06), wet, ratio, 1);
    }
  };
  // Moles: concrete tops on walls, and armour stones on the sea side.
  for (const m of MOLES) {
    // A finger above the sea bed's sheet, which follows the ground over the moles too.
    F.span('concrete', m.x0, m.x1, -4.6, MOLE_Y + 0.025, m.z0, m.z1, 0xc2baa8, 1);
    const alongX = m.x1 - m.x0 > m.z1 - m.z0;
    const len = alongX ? m.x1 - m.x0 : m.z1 - m.z0;
    for (let a = 0; a < len; a += 1.3) {
      for (const side of [-1, 1]) {
        // Inside the basin the wall is plain; outside, a heap of grey-brown blocks.
        const inside = (m.id === 'north' && side > 0) || (m.id === 'north-arm' && side < 0) || (m.id === 'south' && side < 0);
        if (inside) continue;
        const s = 0.9 + r() * 0.8;
        const off = 2.6 + r() * 1.6;
        const x = alongX ? m.x0 + a : (m.x0 + m.x1) / 2 + side * off;
        const z = alongX ? (m.z0 + m.z1) / 2 + side * off : m.z0 + a;
        armour(x, MOLE_Y - 0.9 - r() * 0.8, z, s, r() * 3);
        // A second, lower row further out, half sunk.
        if (r() < 0.7) {
          const off2 = off + 1.3 + r() * 1.2;
          const x2 = alongX ? m.x0 + a + (r() - 0.5) * 0.8 : (m.x0 + m.x1) / 2 + side * off2;
          const z2 = alongX ? (m.z0 + m.z1) / 2 + side * off2 : m.z0 + a + (r() - 0.5) * 0.8;
          armour(x2, -0.2 - r() * 0.6, z2, 0.8 + r() * 0.7, r() * 3);
        }
      }
    }
  }
  // The mole head under the light: a round drum.
  F.cylinder('concrete', 140, -4.6, -34, 3.4, 4.6 + MOLE_Y + 0.025, 0xc2baa8, 16);
  // A stone revetment north of the harbour, below the mosque plaza.
  for (let z = -194; z < -101; z += 1.4) for (let k = 0; k < 3; k++) {
    const s = 0.9 + r() * 0.9;
    armour(62.5 + k * 1.6 + r() * 0.6, TOWN_Y - 0.9 - k * 1.3, z + r() * 0.6, s * 1.07, r() * 3);
  }
  // The plaza's sea edge: a railing on a low wall.
  F.span('stone', 61.6, 62.2, TOWN_Y, TOWN_Y + 0.5, -195, -101, 0xe8e2d6);
  // The sea wall at the top of the beach: plastered, people sit on it; gaps with steps.
  const gaps = BEACH_STEPS.map((s) => [s - 1.7, s + 1.7] as const);
  let z0 = SEA_WALL.from;
  for (const [g0, g1] of [...gaps, [SEA_WALL.to, SEA_WALL.to] as const]) {
    if (g0 > z0) {
      F.span('plaster', 29.7, 30.3, TOWN_Y - 0.8, TOWN_Y + SEA_WALL.top, z0, g0, 0xeee8dc);
      F.span('stone', 29.62, 30.38, TOWN_Y + SEA_WALL.top, TOWN_Y + SEA_WALL.top + 0.06, z0, g0, 0xd8d0bc);
      b.world.box(`sea-wall-${z0.toFixed(0)}`, 30, (z0 + g0) / 2, 0.6, g0 - z0, { y1: TOWN_Y + SEA_WALL.top });
    }
    z0 = g1;
  }
  for (const s of BEACH_STEPS) for (let i = 0; i < 3; i++) F.span('stone', 30 + i * 0.8, 30.8 + i * 0.8, 0, TOWN_Y - (i + 1) * 0.13, s - 1.6, s + 1.6, 0xd8d0bc);
  // Quay and mole edges are solid: nobody walks off into the basin (the slip is the way down).
  b.world.box('quay-edge-n', 60.3, (-100 + SLIP.z0) / 2, 0.5, SLIP.z0 + 100, { y1: 2.4 });
  b.world.box('quay-edge-s', 60.3, (SLIP.z1 - 6) / 2, 0.5, -6 - SLIP.z1, { y1: 2.4 });
  b.world.box('slip-chain', SLIP.x1 - 2, (SLIP.z0 + SLIP.z1) / 2, 0.4, SLIP.z1 - SLIP.z0, { y1: 1 });
  b.world.box('yard-edge-n', 71, 2, 22, 0.6, { y1: 2.4 });
  b.world.box('yard-edge-e1', 82.2, 7, 0.6, 10, { y1: 2.4 });
  b.world.box('yard-edge-e2', 82.2, 34, 0.6, 24, { y1: 2.4 });
  b.world.box('yard-slip-chain', 88, 17, 0.4, 10, { y1: 1 });
  b.world.box('revetment', 63, -148, 1.2, 94, { y1: 3 });
  for (const m of MOLES) {
    const alongX = m.x1 - m.x0 > m.z1 - m.z0;
    if (alongX) for (const z of [m.z0 - 0.3, m.z1 + 0.3]) b.world.box(`mole-${m.id}-${z}`, (m.x0 + m.x1) / 2, z, m.x1 - m.x0, 0.6, { y1: 2.4 });
    else for (const x of [m.x0 - 0.3, m.x1 + 0.3]) b.world.box(`mole-${m.id}-${x}`, x, (m.z0 + m.z1) / 2, 0.6, m.z1 - m.z0, { y1: 2.4 });
  }

  // ---- past the ends of the walkable town: more town to the north (El Dahar), hotels and beach to the south
  const rise = (x: number): number => TOWN_Y + Math.max(0, -110 - x) * 0.06;
  sheet(b, groundGeometry((x) => rise(x), { x0: -160, x1: 64, z0: -1400, z1: -195 }, 16), paving, 'north beyond');
  sheet(b, groundGeometry((x) => rise(x), { x0: -160, x1: 30, z0: 195, z1: 1400 }, 16), paving, 'south beyond');
  sheet(b, groundGeometry((x, z) => Math.max(beachHeightAt(x, z), 0.02), { x0: 30, x1: 94, z0: 195, z1: 1400 }, 4), sand.material({ kind: 'beach', tone: BEACH_SAND, prints: 0 }), 'beach beyond');
  farTown(batch, r);

  // ---- far off: the plain and the mountains behind the town, never dunes
  sheet(b, farLand(), farMaterial(b), 'far land');
}

/** A smooth 0..1 value noise of the world position: the same everywhere a road overlaps another. */
function noise(x: number, z: number): number {
  const h = (i: number, j: number): number => { const v = Math.sin(i * 127.1 + j * 311.7) * 43758.5453; return v - Math.floor(v); };
  const i = Math.floor(x); const j = Math.floor(z);
  const fx = x - i; const fz = z - j;
  const u = fx * fx * (3 - 2 * fx); const v = fz * fz * (3 - 2 * fz);
  return h(i, j) * (1 - u) * (1 - v) + h(i + 1, j) * u * (1 - v) + h(i, j + 1) * (1 - u) * v + h(i + 1, j + 1) * u * v;
}

/** How far a point of road is from the nearest kerb, looking along the four axes (up to 3 m). */
function kerbDistance(x: number, z: number): number {
  let best = 3;
  for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
    for (let d = 0.25; d < best; d += 0.25) if (!onRoad(x + dx * d, z + dz * d)) { best = d; break; }
  }
  return best;
}

/**
 * Colours a road sheet per vertex, all from the world position (two roads crossing agree): dusty
 * pale-grey tarmac, mottled; patches of newer black tar and of older sun-bleached surface; sand
 * blown in along the kerbs, wider here and there; a grey that the grey photograph is multiplied by.
 */
function roadColours(g: BufferGeometry): BufferGeometry {
  const p = g.attributes.position;
  const col = new Float32Array(p.count * 3);
  // The grey photograph averages about 0.2: these are the colours wanted divided by it.
  const tar: [number, number, number] = [1.25, 1.17, 1.06];
  const sand: [number, number, number] = [2.9, 2.35, 1.62];
  const cell = (x: number, z: number): number => { const v = Math.sin(Math.floor(x / 3.3) * 91.7 + Math.floor(z / 2.6) * 47.3) * 9631.7; return v - Math.floor(v); };
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i); const z = p.getZ(i);
    const mottle = 0.9 + 0.2 * noise(x * 0.31, z * 0.31) + 0.06 * noise(x * 1.7, z * 1.7);
    const c = cell(x, z);
    // About one cell in six is patched: darker new tar, or older bleached surface.
    const patchTone = c < 0.1 ? 0.62 : c > 0.9 ? 1.16 : 1;
    const e = Math.max(0, kerbDistance(x, z) - 0.25);
    // Blown sand lies in the gutter, a forearm wide, and drifts out a metre or two here and there.
    const reach = 0.55 + 1.9 * noise(x * 0.09 + 3, z * 0.09) ** 2 + 0.35 * noise(x * 0.6, z * 0.6);
    const t = Math.max(0, Math.min(1, 1 - e / reach));
    const s2 = t * t * (3 - 2 * t);
    for (let k = 0; k < 3; k++) col[i * 3 + k] = tar[k] * mottle * patchTone * (1 - s2) + sand[k] * (0.9 + 0.2 * noise(x * 2.1, z * 2.1)) * s2;
  }
  g.setAttribute('color', new Float32BufferAttribute(col, 3));
  return g;
}

/**
 * What a street has on it: iron manhole covers, drain grates at the kerb, black strips over old
 * trenches, and paint worn to a ghost: the zebra crossings on the Corniche, a stop line at the souk.
 */
function streetDetail(F: Frame, r: () => number): void {
  const top = (x: number, z: number): number => ground(x, z) + 0.026;
  const cover = (x: number, z: number, round: boolean): void => {
    const y = top(x, z);
    if (round) {
      F.cylinder('rock', x, y, z, 0.36, 0.014, 0x6a645c, 14);
      F.cylinder('rock', x, y + 0.014, z, 0.3, 0.004, 0x7a7268, 14);
    } else F.span('rock', x - 0.35, x + 0.35, y, y + 0.014, z - 0.35, z + 0.35, 0x6e675e);
  };
  for (const [ri, rr] of ROAD_RECTS.entries()) {
    const alongX = rr.x1 - rr.x0 > rr.z1 - rr.z0;
    const [a0, a1] = alongX ? [rr.x0, rr.x1] : [rr.z0, rr.z1];
    const [c0, c1] = alongX ? [rr.z0, rr.z1] : [rr.x0, rr.x1];
    const mid = (c0 + c1) / 2;
    const at = (a: number, c: number): [number, number] => (alongX ? [a, c] : [c, a]);
    // Manholes in the lanes every thirty-odd metres; drain grates in the gutter between.
    for (let a = a0 + 12 + r() * 10; a < a1 - 8; a += 26 + r() * 16) {
      const [x, z] = at(a, mid + (r() < 0.5 ? -1 : 1) * (1 + r() * 0.8));
      cover(x, z, r() < 0.75);
      const side = r() < 0.5 ? c0 + 0.32 : c1 - 0.32;
      const [gx, gz] = at(a + 9 + r() * 6, side);
      const y = top(gx, gz);
      const [w, d] = alongX ? [0.8, 0.36] : [0.36, 0.8];
      F.span('rock', gx - w / 2, gx + w / 2, y, y + 0.01, gz - d / 2, gz + d / 2, 0x4a4540);
    }
    // Old trenches across the road, filled with black tar.
    for (let a = a0 + 20 + r() * 30; a < a1 - 10; a += 45 + r() * 40) {
      const w = 0.5 + r() * 0.4;
      const [x0, z0] = at(a, c0 + 0.2); const [x1, z1] = at(a + w, c1 - 0.2 - r() * (c1 - c0) * 0.4);
      F.span('paint', Math.min(x0, x1), Math.max(x0, x1), top(x0, z0) - 0.004, top(x0, z0) + 0.006, Math.min(z0, z1), Math.max(z0, z1), vary(0x5a5650, r, 0.06));
    }
    void ri;
  }
  // Zebra crossings on the Corniche, worn through where the wheels run.
  for (const z of [-110, -95, -63.6, 41, 96]) {
    for (let x = 16.6; x < 23.6; x += 0.9) {
      const y = top(x, z);
      // A bar in pieces: worn away in the wheel tracks, chipped elsewhere.
      for (let k = 0; k < 6; k++) {
        const z0 = z - 1.5 + k * 0.5;
        if (r() < 0.35) continue;
        const tone = 0xb9b4a8 + 0; // faded white
        F.span('paint', x, x + 0.45, y, y + 0.004, z0 + r() * 0.08, z0 + 0.42 - r() * 0.12, vary(tone, r, 0.05));
      }
    }
  }
  // A stop line where Sharia El Souk meets the Corniche, mostly gone.
  for (let z = -122.6; z < -117.4; z += 0.6) if (r() < 0.6) F.span('paint', 14.6, 15.0, top(14.8, z), top(14.8, z) + 0.004, z, z + 0.45, 0xbcb6a8);
}

/** Blocks of town seen past the ends of the walkable part: low-detail, but with windows, roofs and colour. */
function farTown(batch: Batch, r: () => number): void {
  const F = new Frame(batch, 0, 0, 0, 0);
  const COLS = [0xe8dfcf, 0xd8c7a8, 0xeee6d6, 0x9ec3d6, 0xa9d3b8, 0xe6a58c, 0xe2cf9a, 0xeadbc2, 0xd9cdb6];
  // Each block is a cheap house: its windows, shutters and balconies are in the facade picture.
  let n = 0;
  const block = (x0: number, x1: number, z0: number, z1: number, h: number, c: number): void => {
    const y = TOWN_Y + Math.max(0, -110 - (x0 + x1) / 2) * 0.06;
    cheapHouse(F.batch, { x0, x1, z0, z1, y, storeys: Math.max(1, Math.round(h / 3)), seed: 50000 + n++, colour: c, front: 'e', street: true });
  };
  // North: El Dahar, dense and low, its streets running east-west.
  for (let z = -205; z > -520; z -= 22) for (let x = -150; x < 52; x += 12 + r() * 10) {
    if (Math.abs(x - 20) < 9) continue;
    const w = 8 + r() * 8;
    block(x, Math.min(x + w, 58), z - 14, z, 6 + Math.floor(r() * 4) * 3, pick(COLS, r));
  }
  // South: hotels and flats, taller, with domes on some.
  for (let z = 205; z < 560; z += 30) for (let x = -150; x < 14; x += 20 + r() * 12) {
    const w = 12 + r() * 10;
    const h = 9 + Math.floor(r() * 4) * 3;
    block(x, Math.min(x + w, 14), z, z + 18, h, pick(COLS, r));
    if (r() < 0.35) F.dome('paint', x + w / 2, TOWN_Y + h, z + 9, 2.4, 0xc7774e, 0.9, true, 10, 3);
  }
}

/**
 * The far plain and the bare mountains behind the town, in vertex colours: a gravel plain cut by
 * pale wadis, then range behind range of jagged rust-brown rock, lying in level beds, paler and
 * bluer with distance. Smooth-shaded, so a long thin triangle never shows as a stripe.
 */
function farLand(): BufferGeometry {
  const r = rng(5);
  // Ranges: (distance west of town, height, phases). Nearer ones lower, so each shows over the last.
  const ranges = Array.from({ length: 6 }, (_, i) => ({ d: 330 + i * 170 + r() * 50, h: 120 + i * 75 + r() * 60, f: r() * 6.28, g: r() * 6.28, w: 0.0035 + r() * 0.002 }));
  const wave = (v: number): number => 1 - Math.abs(Math.sin(v));
  const height = (x: number, z: number): number => {
    const west = -160 - x;
    let h = 2 + west * 0.035;
    for (const R of ranges) {
      const crest = R.d + Math.sin(z * R.w + R.f) * 70 + Math.sin(z * R.w * 2.7 + R.g) * 26;
      const t = Math.abs(west - crest) / (R.h * 1.25);
      if (t >= 1) continue;
      // Peaks and saddles along the crest; a sharp top over flanks that fan out at the foot.
      const along = 0.5 + 0.3 * wave(z * 0.0061 + R.f * 2) ** 2 + 0.2 * wave(z * 0.0173 + R.g * 3);
      const profile = (1 - t) ** 1.35;
      // Gullies run down the flanks: ribs across the range, deeper lower down.
      const rib = wave(z * 0.045 + Math.sin(west * 0.012 + R.f) * 2.2) * wave(z * 0.019 + R.g + west * 0.004);
      h = Math.max(h, 2 + west * 0.035 + R.h * along * profile * (0.74 + 0.26 * rib));
    }
    return h;
  };
  const x0 = -1500; const x1 = -158; const z0 = -1500; const z1 = 1500;
  const nx = 150; const nz = 240;
  const xs = Array.from({ length: nx + 1 }, (_, i) => x1 + (x0 - x1) * Math.pow(i / nx, 1.25));
  const pos: number[] = []; const col: number[] = []; const nor: number[] = []; const uv: number[] = []; const index: number[] = [];
  const rust = new Color(0x9a5c40); const rose = new Color(0xc98a6e); const buff = new Color(0xd9b086); const plum = new Color(0x7a5868);
  const plain = new Color(0xcfae82); const wadi = new Color(0xe6d0a8); const hazy = new Color(0xb9a6b4);
  const c = new Color();
  for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) {
    const x = xs[i];
    const z = z0 + ((z1 - z0) * j) / nz;
    const y = height(x, z);
    const e = 6;
    const sx = (height(x + e, z) - height(x - e, z)) / (2 * e);
    const sz = (height(x, z + e) - height(x, z - e)) / (2 * e);
    const l = Math.hypot(sx, 1, sz);
    pos.push(x, y, z); nor.push(-sx / l, 1 / l, -sz / l); uv.push(x / 8, z / 8);
    const west = -160 - x;
    const up = y - (2 + west * 0.035);
    if (up < 3) {
      // The plain: gravel, with paler braided wadis running down to the sea.
      const w = wave(z * 0.013 + Math.sin(x * 0.006) * 2.4) ** 6;
      c.copy(plain).lerp(wadi, Math.min(1, w * 0.9));
    } else {
      // Level beds of rock, a little tilted, in rust, rose and buff; steep faces darker and cooler.
      const bed = Math.sin(y * 0.055 + z * 0.002 + Math.sin(z * 0.004) * 1.5) * 0.5 + 0.5;
      const thin = Math.sin(y * 0.21 + x * 0.003) * 0.5 + 0.5;
      c.copy(rust).lerp(rose, bed * 0.8).lerp(buff, thin * thin * 0.35).lerp(plum, Math.min(0.75, Math.max(0, l - 1.05) * 0.9));
      c.lerp(plain, Math.max(0, 1 - up / 30) * 0.6);
    }
    // Air between here and there: the far ranges go pale and a little blue.
    c.lerp(hazy, Math.min(0.5, Math.max(0, west - 300) / 2200));
    col.push(c.r, c.g, c.b);
  }
  const at = (i: number, j: number): number => j * (nx + 1) + i;
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) index.push(at(i, j), at(i + 1, j), at(i, j + 1), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1));
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new Float32BufferAttribute(col, 3));
  g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  g.computeBoundingSphere();
  return g;
}

function farMaterial(b: OpenBuild): MeshStandardMaterial {
  return b.own.add(new MeshStandardMaterial({ name: 'rs-far', vertexColors: true, roughness: 0.95, metalness: 0, envMapIntensity: 0.3 }));
}
