import { Color, ConeGeometry, SphereGeometry, TorusGeometry, Vector3 } from 'three';
import type { OpenBuild } from '../../open/build';
import { breadTray, counter, crate, monobloc, shelves, shisha, slatCrate } from './goods';
import { house, washing } from './houses';
import { Frame, pick, rng, vary, type Batch } from './kit';
import { bulbs } from './light';
import { BLOCKS, ground, QUAY_Y, SPOTS, TOWN_Y } from './plan';

/**
 * The places everybody knows: the white mosque with its twin minarets (the silhouette of the
 * whole level), the fish market, the harbour ahwa and its terrace, the harbour light, the
 * school, the hotel with its bougainvillea, the bakery's window, Yara's home and its yard.
 */

const WHITE = 0xf4f2ec;
const MOSQUE_TRIM = 0x2f7a5a;

/** A pointed arch window or door: a dark recess with a pointed top, in a frame looking along +z. */
function arch(F: Frame, x: number, y: number, w: number, h: number, z: number, glass: Color, depth = 0.3): void {
  const top = y + h;
  F.quad('glass', [x - w / 2, y, z - depth], [x + w / 2, y, z - depth], [x + w / 2, top - w * 0.5, z - depth], [x - w / 2, top - w * 0.5, z - depth], glass);
  F.tri('glass', [x - w / 2, top - w * 0.5, z - depth], [x + w / 2, top - w * 0.5, z - depth], [x, top, z - depth], glass);
  // Reveal: the sides and a pointed hood.
  F.span('plaster', x - w / 2 - 0.12, x - w / 2, y, top - w * 0.5, z - depth, z + 0.05, WHITE);
  F.span('plaster', x + w / 2, x + w / 2 + 0.12, y, top - w * 0.5, z - depth, z + 0.05, WHITE);
  F.quad('plaster', [x - w / 2 - 0.12, top - w * 0.5, z + 0.05], [x - w / 2, top - w * 0.5, z + 0.05], [x, top, z + 0.05], [x, top + 0.14, z + 0.05], 0xe8e4da);
  F.quad('plaster', [x + w / 2, top - w * 0.5, z + 0.05], [x + w / 2 + 0.12, top - w * 0.5, z + 0.05], [x, top + 0.14, z + 0.05], [x, top, z + 0.05], 0xe8e4da);
}

/** One minaret: square base, octagonal shaft, two balconies, a columned top and a pointed cap with its crescent. */
function minaret(batch: Batch, b: OpenBuild, x: number, z: number, y: number): void {
  const F = new Frame(batch, x, y, z, 0);
  F.span('plaster', -1.8, 1.8, -0.5, 12, -1.8, 1.8, WHITE);
  F.span('stone', -1.95, 1.95, 11.6, 12.2, -1.95, 1.95, 0xe2ddd0);
  for (let yy = 1.5; yy < 11; yy += 1.3) F.span('stone', -1.815, 1.815, yy, yy + 0.55, -1.815, 1.815, 0xe0c08c, 1);
  for (const s of [-1, 1]) for (const k of [0, 1]) {
    // Tall slit windows on each face of the base.
    const yy = 4 + k * 4;
    F.span('glass', -0.18, 0.18, yy, yy + 1.6, s * 1.81 - 0.01, s * 1.81 + 0.01, new Color(0.05, 0.06, 0.06));
    F.span('glass', s * 1.81 - 0.01, s * 1.81 + 0.01, yy, yy + 1.6, -0.18, 0.18, new Color(0.05, 0.06, 0.06));
  }
  F.cylinder('plaster', 0, 12.2, 0, 1.45, 12, WHITE, 8, 1.35);
  // First balcony, on corbels, with its railing and a ring of green light at night.
  F.cylinder('stone', 0, 23.6, 0, 1.4, 0.7, 0xe8e4da, 8, 2.15);
  F.cylinder('plaster', 0, 24.3, 0, 2.15, 0.12, WHITE, 12, 2.15);
  for (let i = 0; i < 24; i++) { const a = (i / 24) * Math.PI * 2; F.rod('metal', [Math.sin(a) * 2.05, 24.42, Math.cos(a) * 2.05], [Math.sin(a) * 2.05, 25.4, Math.cos(a) * 2.05], 0.03, WHITE, 3); }
  F.geo('glow', new TorusGeometry(2.08, 0.05, 4, 32).rotateX(Math.PI / 2).translate(0, 25.42, 0), new Color(0.3, 1.0, 0.5));
  F.cylinder('plaster', 0, 24.4, 0, 1.15, 6.6, WHITE, 8, 1.05);
  F.cylinder('stone', 0, 30.6, 0, 1.05, 0.5, 0xe8e4da, 8, 1.7);
  F.cylinder('plaster', 0, 31.1, 0, 1.7, 0.1, WHITE, 12, 1.7);
  F.geo('glow', new TorusGeometry(1.62, 0.04, 4, 28).rotateX(Math.PI / 2).translate(0, 31.95, 0), new Color(0.3, 1.0, 0.5));
  for (let i = 0; i < 18; i++) { const a = (i / 18) * Math.PI * 2; F.rod('metal', [Math.sin(a) * 1.62, 31.2, Math.cos(a) * 1.62], [Math.sin(a) * 1.62, 32, Math.cos(a) * 1.62], 0.025, WHITE, 3); }
  // The columned pavilion and the cap.
  for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; F.cylinder('plaster', Math.sin(a) * 0.75, 31.2, Math.cos(a) * 0.75, 0.1, 2.2, WHITE, 6); }
  F.cylinder('plaster', 0, 31.2, 0, 0.45, 2.2, new Color(0.9, 0.88, 0.84), 8);
  F.cylinder('plaster', 0, 33.4, 0, 0.95, 0.3, WHITE, 8, 0.95);
  F.geo('plaster', new ConeGeometry(0.95, 3.2, 8).translate(0, 33.7 + 1.6, 0), new Color(MOSQUE_TRIM));
  F.rod('metal', [0, 36.9, 0], [0, 37.6, 0], 0.035, 0xc9a43a);
  F.geo('metal', new SphereGeometry(0.12, 8, 6).translate(0, 37.3, 0), 0xc9a43a);
  F.geo('metal', new TorusGeometry(0.22, 0.035, 4, 12, Math.PI * 1.3).rotateZ(-Math.PI * 0.15).translate(0, 37.9, 0), 0xc9a43a);
  b.world.box(`minaret-${x}`, x, z, 3.6, 3.6, { y1: 38, camera: true });
  // Floodlights wash the minaret from its foot at night.
  b.lamps.push({ at: new Vector3(x, y + 1.5, z + 2.6), color: 0xfff2dc, power: 10, reach: 12 });
  b.lamps.push({ at: new Vector3(x, y + 24.8, z), color: 0x9affb8, power: 3, reach: 6, glow: false });
}

export function mosque(batch: Batch, b: OpenBuild): void {
  const M = BLOCKS.mosque;
  const y = TOWN_Y;
  // The front faces south, onto the plaza. Frame at the front's middle.
  const cx = (M.x0 + M.x1) / 2;
  const F = new Frame(batch, cx, y, M.z1 - 1, 0);
  const W = M.x1 - M.x0 - 4;
  const D = M.z1 - M.z0 - 4;
  const H = 10;
  // Prayer hall: a white block on a plinth, crenellated parapet, arched windows on every side.
  F.span('stone', -W / 2 - 0.6, W / 2 + 0.6, -0.5, 0.9, -D - 0.6, 0.6, 0xe6e0d2, 1);
  F.span('plaster', -W / 2, W / 2, 0.9, H, -D, -0.3, WHITE, 1);
  F.span('stone', -W / 2 - 0.2, W / 2 + 0.2, H, H + 0.4, -D - 0.2, -0.1, 0xe8e4da, 1);
  for (let x = -W / 2 + 0.3; x < W / 2; x += 1.2) {
    F.span('plaster', x, x + 0.6, H + 0.4, H + 1.1, -0.35, -0.05, WHITE);
    F.span('plaster', x, x + 0.6, H + 0.4, H + 1.1, -D - 0.05, -D + 0.25, WHITE);
  }
  for (let z = -D + 0.3; z < -0.3; z += 1.2) for (const x of [-W / 2 - 0.05, W / 2 - 0.25]) F.span('plaster', x, x + 0.3, H + 0.4, H + 1.1, z, z + 0.6, WHITE);
  // Ablaq: courses of honey stone between the white, as on every old mosque of the coast. A finger proud of the wall.
  const HONEY = 0xe0c08c;
  for (let yy = 1.5; yy < H - 1.2; yy += 1.3) F.span('stone', -W / 2 - 0.015, W / 2 + 0.015, yy, yy + 0.55, -D - 0.015, -0.285, HONEY, 1);
  const dark = new Color(0.05, 0.06, 0.07);
  const lit = new Color(1, 0.82, 0.55);
  // Front: a deep portal in the middle, arches either side.
  for (const x of [-9, -6, -3, 3, 6, 9]) arch(F, x, 2.2, 1.4, 5.0, -0.3, x % 2 ? lit : dark, 0.35);
  F.span('plaster', -2.2, 2.2, 0.9, 9.6, -0.3, 0.7, 0xece8de);
  arch(F, 0, 0.9, 2.6, 7.4, 0.7, new Color(0.35, 0.25, 0.16), 1.0);
  F.span('paint', -1.0, 1.0, 0.9, 3.4, -0.28, -0.2, new Color(0x5a3a22));
  F.span('plaster', -2.4, 2.4, 9.6, 10.4, -0.35, 0.8, new Color(MOSQUE_TRIM).lerp(new Color(WHITE), 0.15));
  // A portico across the front between the minarets: columns, pointed arches, a flat roof with a green band.
  {
    const pd = 3.8;
    const half = W / 2 - 2.4;
    const n = 7;
    const xs = Array.from({ length: n }, (_, i) => -half + (2 * half * i) / (n - 1));
    F.span('stone', -half - 0.6, half + 0.6, -0.5, 0.95, -0.3, pd + 0.5, 0xe6e0d2, 1);
    for (const x of xs) {
      F.cylinder('plaster', x, 0.95, pd, 0.3, 4.3, WHITE, 10, 0.26);
      F.span('stone', x - 0.42, x + 0.42, 5.25, 5.5, pd - 0.42, pd + 0.42, 0xe2ddd0);
      b.world.post('portico-col', F.wx(x, pd), F.wz(x, pd), 0.36, 5.5);
    }
    for (let i = 0; i < n - 1; i++) {
      const a = xs[i] + 0.42;
      const c = xs[i + 1] - 0.42;
      const m = (a + c) / 2;
      for (const z of [pd + 0.42, pd - 0.42]) {
        const front = z > pd;
        const L = (p: [number, number, number][]): void => (front ? F.quad('plaster', p[0], p[1], p[2], p[3], WHITE) : F.quad('plaster', p[1], p[0], p[3], p[2], WHITE));
        L([[a, 5.5, z], [m, 7.3, z], [m, 7.6, z], [a, 7.6, z]]);
        L([[m, 7.3, z], [c, 5.5, z], [c, 7.6, z], [m, 7.6, z]]);
        L([[a - 0.42, 5.5, z], [a, 5.5, z], [a, 7.6, z], [a - 0.42, 7.6, z]]);
      }
      // The soffit of the arch, so it has thickness.
      F.quad('plaster', [a, 5.5, pd - 0.42], [a, 5.5, pd + 0.42], [m, 7.3, pd + 0.42], [m, 7.3, pd - 0.42], 0xe8e4da);
      F.quad('plaster', [m, 7.3, pd - 0.42], [m, 7.3, pd + 0.42], [c, 5.5, pd + 0.42], [c, 5.5, pd - 0.42], 0xe8e4da);
    }
    F.span('plaster', -half - 0.5, half + 0.5, 7.6, 8.4, -0.3, pd + 0.5, WHITE, 0);
    F.span('paint', -half - 0.52, half + 0.52, 7.75, 8.0, pd + 0.48, pd + 0.53, new Color(MOSQUE_TRIM));
    for (let x = -half - 0.4; x < half + 0.4; x += 0.9) F.span('plaster', x, x + 0.45, 8.4, 8.95, pd + 0.2, pd + 0.5, WHITE);
    // Lamps hung in each bay.
    for (let i = 0; i < n - 1; i++) {
      const m = (xs[i] + xs[i + 1]) / 2;
      F.rod('metal', [m, 7.6, pd], [m, 6.4, pd], 0.01, 0x333333, 3);
      F.box('glow', m, 6.2, pd, 0.3, 0.42, 0.3, new Color(1, 0.85, 0.55), 0, 0);
      b.lamps.push({ at: new Vector3(F.wx(m, pd), y + 6.0, F.wz(m, pd)), color: 0xffd8a0, power: 3, reach: 7, glow: false });
    }
  }
  // A green band of tile under the parapet all round.
  F.span('paint', -W / 2 - 0.02, W / 2 + 0.02, H - 0.9, H - 0.6, -D - 0.02, -0.28, new Color(MOSQUE_TRIM), 1);
  // Sides and back: arched windows.
  const side = new Frame(batch, M.x1 - 2, y, M.z1 - 1 - D / 2, Math.PI / 2);
  const side2 = new Frame(batch, M.x0 + 2, y, M.z1 - 1 - D / 2, -Math.PI / 2);
  const back = new Frame(batch, cx, y, M.z0 + 1 + 0.0, Math.PI);
  for (const S of [side, side2]) for (let x = -D / 2 + 3; x < D / 2 - 2; x += 3.2) arch(S, x, 2.2, 1.3, 4.8, 0.02, (Math.round(x) & 1) ? lit : dark, 0.3);
  for (let x = -W / 2 + 3; x < W / 2 - 2; x += 3.2) arch(back, x, 2.2, 1.3, 4.8, 0.02, dark, 0.3);
  // The great dome on its drum, and four small domes at the corners.
  const dz = -D / 2;
  F.cylinder('plaster', 0, H, dz, 6.4, 2.6, WHITE, 24);
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    F.span('glass', Math.sin(a) * 6.42 - 0.25, Math.sin(a) * 6.42 + 0.25, H + 0.6, H + 2.0, dz + Math.cos(a) * 6.42 - 0.25, dz + Math.cos(a) * 6.42 + 0.25, dark);
  }
  F.dome('plaster', 0, H + 2.6, dz, 6.4, WHITE, 1.05, true, 24, 8);
  F.cylinder('metal', 0, H + 2.6 + 6.6, dz, 0.18, 1.4, 0xc9a43a, 6, 0.06);
  F.geo('metal', new TorusGeometry(0.3, 0.05, 4, 12, Math.PI * 1.3).rotateZ(-Math.PI * 0.15).translate(0, H + 2.6 + 8.3, dz), 0xc9a43a);
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    const x = sx * (W / 2 - 3.2);
    const z = dz + sz * (D / 2 - 3.2);
    F.cylinder('plaster', x, H, z, 2.2, 0.9, WHITE, 16);
    F.dome('plaster', x, H + 0.9, z, 2.2, WHITE, 1, true, 16, 5);
  }
  b.world.box('mosque', cx, M.z1 - 1 - D / 2, W + 1.2, D + 1.2, { y1: 20, camera: true });
  minaret(batch, b, M.x0 + 2.2, M.z1 - 1.6, y);
  minaret(batch, b, M.x1 - 2.2, M.z1 - 1.6, y);
  // Steps up to the portico across its whole front: people sit on them after prayers.
  {
    const half = W / 2 - 2.4 + 0.6;
    for (const [k, h] of [0.63, 0.32].entries()) F.span('stone', -half - 0.2 * (k + 1), half + 0.2 * (k + 1), -0.5, h, 4.3, 4.3 + 0.42 * (k + 1), k ? 0xe2dccc : 0xe8e2d4, 1);
    b.world.box('portico-steps', cx, M.z1 - 1 + 2.3, 2 * half + 0.8, 5.4, { y1: 0.95 });
  }
  // Shoes are left at the door: wooden racks either side of the portal, pairs on the shelves and a few on the step.
  batch.small(60, () => {
    const r = rng(3);
    for (const rx of [-3.9, 2.5]) {
      F.span('wood', rx, rx + 1.4, 0.95, 2.05, 0.4, 0.75, 0x6a4a30);
      for (const yy of [1.3, 1.65]) F.span('wood', rx + 0.04, rx + 1.36, yy - 0.03, yy, 0.42, 0.75, 0x8a6a48);
      for (let i = 0; i < 15; i++) {
        const sx = rx + 0.16 + (i % 5) * 0.27;
        const sy = 0.97 + Math.floor(i / 5) * 0.35;
        if (r() < 0.25) continue;
        const c = pick([0x2a2a2a, 0x6a4a30, 0xe8e4da, 0x3a2a22, 0x2f4a6a], r);
        for (const dx of [-0.05, 0.05]) F.geo('paint', new SphereGeometry(0.5, 7, 3).scale(0.08, 0.07, 0.26).translate(sx + dx, sy + 0.03, 0.6), c);
      }
    }
    for (let i = 0; i < 7; i++) {
      const sx = -2 + r() * 4; const sz = 4.0 + r() * 0.25;
      for (const dx of [-0.05, 0.05]) F.geo('paint', new SphereGeometry(0.5, 7, 3).scale(0.08, 0.06, 0.26).rotateY((r() - 0.5) * 0.8).translate(sx + dx, 0.98, sz), pick([0x2a2a2a, 0x6a4a30, 0xe8e4da], r));
    }
    // Plastic prayer mats rolled by the door, a water cooler with its cup on a chain.
    F.span('metal', 3.5 + 1.4 + 0.2, 3.5 + 1.4 + 0.8, 0.95, 2.2, 0.5, 1.0, 0xe8e8e2);
    F.span('metal', 3.5 + 1.4 + 0.25, 3.5 + 1.4 + 0.75, 1.75, 2.1, 1.0, 1.02, 0x2f6fb3);
    const T = new Frame(batch, M.x1 - 0.5, y, M.z1 - 12, Math.PI / 2);
    T.span('stone', -5, 5, 0, 0.45, -0.6, 0.2, 0xe2ddd0);
    T.span('stone', -5, 5, 0, 1.6, -0.8, -0.6, 0xe8e4da);
    for (let x = -4.5; x < 5; x += 1) T.rod('metal', [x, 1.2, -0.6], [x, 1.2, -0.4], 0.02, 0xc0c0c0);
    // The plaza's paving: bands of honey stone in squares between the planters.
    const P = new Frame(batch, 0, y, 0, 0);
    for (let x = 33; x < 62; x += 6) P.span('stone', x - 0.15, x + 0.15, 0.03, 0.045, -127.5, -100.5, 0xcfae80, 1);
    for (let z = -124; z < -100; z += 6) P.span('stone', 30.5, 61.5, 0.03, 0.045, z - 0.15, z + 0.15, 0xcfae80, 1);
  });
  // Arched windows of the front get a stone sill and a lattice of wood in front of the dark glass.
  for (const x of [-9, -6, -3, 3, 6, 9]) {
    F.span('stone', x - 0.85, x + 0.85, 2.05, 2.2, -0.35, 0.12, 0xe2ddd0);
    for (let k = 1; k < 4; k++) F.span('wood', x - 0.7 + k * 0.35 - 0.02, x - 0.7 + k * 0.35 + 0.02, 2.2, 6.4, -0.6, -0.56, 0x4a3422);
    for (let yy = 2.6; yy < 6.3; yy += 0.45) F.span('wood', x - 0.7, x + 0.7, yy, yy + 0.04, -0.6, -0.56, 0x4a3422);
  }
  // Lit from the plaza at night.
  b.lamps.push({ at: new Vector3(cx, y + 6, M.z1 + 6), color: 0xfff0d8, power: 14, reach: 22 });
  b.lamps.push({ at: new Vector3(cx, y + 2.8, M.z1 + 0.8), color: 0xffd8a0, power: 5, reach: 8 });
  // The plaza: low palms in round planters and a few benches are added by the plants and life parts.
}

/**
 * The fish market: an open hall under a tin roof on painted columns, striped awnings along its
 * open sides, tiled counters at 0.97 m with the morning's catch on crushed ice, scales hanging
 * over them, price boards, blue boxes, a hose and a wet floor.
 */
export function fishMarket(batch: Batch, b: OpenBuild): void {
  const M = BLOCKS.fishMarket;
  const y = ground(M.x0 + 6, (M.z0 + M.z1) / 2);
  const F = new Frame(batch, 0, y, 0, 0);
  const r = rng(11);
  const BLUE = 0x2f6fb3;
  // The back wall to the north: white above a blue dado, with a tiled panel and hooks.
  F.span('plaster', M.x0, M.x1, -0.4, 4.2, M.z0, M.z0 + 0.3, 0xf0ece2);
  F.span('paint', M.x0, M.x1, 0, 1.3, M.z0 + 0.3, M.z0 + 0.33, BLUE);
  F.span('paint', M.x0, M.x1, 1.3, 1.42, M.z0 + 0.3, M.z0 + 0.34, 0xf2efe6);
  // A wall: nobody and no camera goes through it.
  b.world.box('market-back', (M.x0 + M.x1) / 2, M.z0 + 0.15, M.x1 - M.x0, 0.36, { y1: y + 4.2, camera: true });
  // Its outer face, toward the plaza: the same dado, a row of high grilles and two painted fish.
  F.span('paint', M.x0, M.x1, 0, 1.3, M.z0 - 0.03, M.z0, BLUE);
  F.span('stone', M.x0 - 0.1, M.x1 + 0.1, 4.2, 4.45, M.z0 - 0.12, M.z0 + 0.42, 0xe2ddd0);
  for (let x = M.x0 + 2.2; x < M.x1 - 1; x += 4.33) {
    F.span('glass', x - 0.7, x + 0.7, 2.6, 3.5, M.z0 - 0.04, M.z0 - 0.02, new Color(0.05, 0.06, 0.07));
    for (let k = -2; k <= 2; k++) F.span('metal', x + k * 0.28 - 0.015, x + k * 0.28 + 0.015, 2.6, 3.5, M.z0 - 0.07, M.z0 - 0.05, 0x2a3a4a);
    F.span('stone', x - 0.82, x + 0.82, 2.48, 2.6, M.z0 - 0.14, M.z0, 0xe2ddd0);
  }
  for (let x = M.x0; x <= M.x1; x += 4.33) for (const z of [M.z0 + 0.15, (M.z0 + M.z1) / 2, M.z1 - 0.15]) {
    F.span('concrete', x - 0.2, x + 0.2, 0, 5, z - 0.2, z + 0.2, 0xf0ece2);
    F.span('paint', x - 0.215, x + 0.215, 0, 1.3, z - 0.215, z + 0.215, BLUE);
    F.span('stone', x - 0.3, x + 0.3, 4.75, 5, z - 0.3, z + 0.3, 0xe2ddd0);
    b.world.post('market-col', x, z, 0.28, 5);
  }
  // The roof: tin on timber purlins, a raised clerestory along the middle.
  F.span('metal', M.x0 - 0.9, M.x1 + 0.9, 5, 5.1, M.z0 - 0.9, M.z1 + 0.9, 0xb8c0c2, 0);
  for (let z = M.z0; z <= M.z1 + 0.1; z += 3) F.span('wood', M.x0 - 0.6, M.x1 + 0.6, 4.86, 5, z - 0.06, z + 0.06, 0x6a5038);
  F.span('metal', M.x0 + 4, M.x1 - 4, 6.2, 6.3, M.z0 + 6, M.z1 - 6, 0xa8b0b2, 0);
  for (const z of [M.z0 + 6, M.z1 - 6]) F.span('glass', M.x0 + 4, M.x1 - 4, 5.1, 6.2, z - 0.02, z + 0.02, new Color(0.9, 0.95, 1).multiplyScalar(0.3));
  // Striped awnings hung from the eaves on the open sides, scalloped at the hem.
  const stripes = [0xf2efe6, BLUE];
  for (let x = M.x0 - 0.9, i = 0; x < M.x1 + 0.9; x += 0.9, i++) {
    F.quad('cloth', [x, 5, M.z1 + 0.9], [x + 0.9, 5, M.z1 + 0.9], [x + 0.9, 3.9, M.z1 + 1.9], [x, 3.9, M.z1 + 1.9], stripes[i % 2]);
    F.tri('cloth', [x, 3.9, M.z1 + 1.9], [x + 0.9, 3.9, M.z1 + 1.9], [x + 0.45, 3.68, M.z1 + 1.94], stripes[i % 2]);
  }
  for (let z = M.z0 - 0.9, i = 0; z < M.z1 + 0.9; z += 0.9, i++) for (const [x, o] of [[M.x1 + 0.9, 1], [M.x0 - 0.9, -1]] as const) {
    F.quad('cloth', [x, 5, z], [x, 5, z + 0.9], [x + o, 3.9, z + 0.9], [x + o, 3.9, z], stripes[i % 2]);
    F.tri('cloth', [x + o, 3.9, z], [x + o, 3.9, z + 0.9], [x + o * 1.04, 3.68, z + 0.45], stripes[i % 2]);
  }
  // Counters in two rows: tiled fronts in blue and white, a white top, fish laid out on crushed ice.
  const kinds: [number, number, number][] = [[0xb8c4cc, 1, 0.22], [0xe06a5a, 0.9, 0.3], [0x8aa0b0, 1.3, 0.2], [0xf0a090, 0.7, 0.3], [0x5a6a7a, 1.6, 0.16], [0xd8c46a, 0.8, 0.3]];
  for (const z of [M.z0 + 6.5, M.z0 + 15.5]) {
    for (let x = M.x0 + 3; x < M.x1 - 3; x += 5.5) {
      F.span('stone', x, x + 4.6, 0, 0.92, z - 0.6, z + 0.6, 0xf2f0ea);
      F.span('stone', x - 0.04, x + 4.64, 0.92, 0.97, z - 0.64, z + 0.64, 0xf6f8f8);
      // Tiles on the customers' side (south): a chequer band under the top.
      for (let i = 0; i < 23; i++) F.span('paint', x + i * 0.2, x + i * 0.2 + 0.2, i % 2 ? 0.5 : 0.7, i % 2 ? 0.7 : 0.9, z + 0.6, z + 0.615, BLUE);
      F.span('paint', x, x + 4.6, 0, 0.12, z + 0.6, z + 0.615, BLUE);
      b.world.box('fish-counter', x + 2.3, z, 4.6, 1.2, { y1: 0.97 });
      batch.small(55, () => {
        // Crushed ice heaped along the top, then the catch in rows by kind.
        F.span('paint', x + 0.1, x + 4.5, 0.97, 1.03, z - 0.5, z + 0.5, 0xf4f8fa);
        for (let i = 0; i < 9; i++) F.dome('paint', x + 0.4 + i * 0.47, 1.0, z + (i % 2 ? 0.2 : -0.2), 0.3, 0xfafcfd, 0.3, true, 6, 2);
        for (let i = 0; i < 18; i++) {
          const [c, len, fat] = kinds[Math.floor(i / 3) % kinds.length];
          const fx = x + 0.4 + (i % 9) * 0.47 + (r() - 0.5) * 0.05;
          const fz = z - 0.26 + Math.floor(i / 9) * 0.52;
          const turn = Math.PI / 2 + (r() - 0.5) * 0.4;
          const col = vary(c, r, 0.06);
          F.geo('paint', new SphereGeometry(0.1, 7, 5).scale(2.0 * len, fat * 2, 0.75).rotateY(turn).translate(fx, 1.11, fz), col);
          F.geo('paint', new ConeGeometry(0.075, 0.13, 4).rotateZ(Math.PI / 2).translate(0.2 * len + 0.05, 0, 0).rotateY(turn).translate(fx, 1.11, fz), col);
        }
        // A scale hung from the roof over the counter's end, its pan on three chains; a price board on a stake.
        F.rod('metal', [x + 4.2, 5, z], [x + 4.2, 2.1, z], 0.012, 0x3a3a3a, 3);
        F.cylinder('metal', x + 4.2, 1.82, z, 0.16, 0.28, 0xd8d8d2, 10);
        for (let k = 0; k < 3; k++) { const a = (k / 3) * Math.PI * 2; F.rod('metal', [x + 4.2, 1.82, z], [x + 4.2 + Math.sin(a) * 0.2, 1.42, z + Math.cos(a) * 0.2], 0.006, 0x8a8a8a, 3); }
        F.cylinder('metal', x + 4.2, 1.4, z, 0.22, 0.03, 0xc8c8c2, 10);
        for (const px of [x + 0.7, x + 2.4]) { F.rod('wood', [px, 1.0, z - 0.5], [px, 1.36, z - 0.5], 0.012, 0x6a5038, 3); F.span('paint', px - 0.14, px + 0.14, 1.26, 1.44, z - 0.52, z - 0.5, pick([0xe9c23b, 0xf2efe6, 0xe87a3a], r)); }
      });
    }
  }
  // Blue plastic fish boxes stacked along the back, ice chests, buckets, a coiled hose, a wet shine on the floor.
  batch.small(60, () => {
    for (let x = M.x0 + 1.5; x < M.x1 - 1; x += 1.4) {
      const n = 1 + Math.floor(r() * 4);
      for (let k = 0; k < n; k++) slatCrate(F, x, k * 0.29, M.z0 + 1.2, r, { plastic: true, colour: k % 2 ? BLUE : 0x3a7ac0, w: 0.8, h: 0.28, d: 0.5, turn: (r() - 0.5) * 0.2 });
    }
    for (let i = 0; i < 6; i++) crate(F, M.x0 + 2 + r() * (M.x1 - M.x0 - 4), 0, M.z1 - 1.5 - r() * 2, r, r() < 0.5 ? 0xb8c4cc : null, true);
    for (const [x, z] of [[M.x0 + 2.2, M.z0 + 9.5], [M.x1 - 2.4, M.z0 + 9.8], [M.x0 + 12.6, M.z0 + 11.2]]) {
      F.box('paint', x, 0.3, z, 1.1, 0.6, 0.6, 0xf4f4f0, 0.2);
      F.box('paint', x, 0.63, z, 1.14, 0.07, 0.64, BLUE, 0.2);
    }
    for (const [x, z] of [[M.x0 + 5.5, M.z0 + 3.2], [M.x0 + 17, M.z0 + 12], [M.x1 - 5, M.z0 + 19.5]]) F.cylinder('paint', x, 0, z, 0.16, 0.3, pick([0xd8402f, 0xe9c23b, 0x3a9a5a], r), 8, 0.2);
    F.geo('paint', new TorusGeometry(0.28, 0.035, 5, 14).rotateX(Math.PI / 2).translate(M.x0 + 1.2, 0.04, M.z0 + 4.4), 0x3a9a5a);
    F.geo('paint', new TorusGeometry(0.2, 0.035, 5, 12).rotateX(Math.PI / 2).translate(M.x0 + 1.2, 0.1, M.z0 + 4.4), 0x3a9a5a);
  });
  // A hand-painted board over the south side.
  F.span('paint', (M.x0 + M.x1) / 2 - 3.2, (M.x0 + M.x1) / 2 + 3.2, 5.12, 5.9, M.z1 + 0.86, M.z1 + 0.9, BLUE);
  F.span('paint', (M.x0 + M.x1) / 2 - 3.05, (M.x0 + M.x1) / 2 + 3.05, 5.22, 5.8, M.z1 + 0.9, M.z1 + 0.91, 0xf2efe6);
  // Bulbs under the roof for the night.
  for (const z of [M.z0 + 6.5, M.z0 + 15.5]) bulbs(batch, b, [M.x0 + 1, y + 4.6, z], [M.x1 - 1, y + 4.6, z], 1.2, 0xfff0d0, 3);
}

/** The harbour ahwa: a small room open to the south, its terrace of plastic chairs and tin tables. */
export function ahwa(batch: Batch, b: OpenBuild): { chairs: { x: number; z: number; yaw: number }[] } {
  const A = BLOCKS.ahwa;
  const T = BLOCKS.ahwaTerrace;
  const y = ground(33, -56);
  const r = rng(21);
  house(batch, { x: (A.x0 + A.x1) / 2, z: A.z1, y, yaw: 0, w: A.x1 - A.x0, d: A.z1 - A.z0, storeys: 1, seed: 4242, ground: 'blank', colour: 0x9ec3d6, plain: true });
  b.world.box('ahwa', (A.x0 + A.x1) / 2, (A.z0 + A.z1) / 2, A.x1 - A.x0, A.z1 - A.z0, { y1: y + 3.4, camera: true });
  const F = new Frame(batch, 0, y, 0, 0);
  // The walls toward the Mamsha and the market are not left blank: a dark blue dado, a white line over it,
  // and shuttered windows with sills, so the room reads as a room from every side.
  for (const [x0, x1, z0, z1] of [[A.x0 - 0.02, A.x0, A.z0, A.z1], [A.x1, A.x1 + 0.02, A.z0, A.z1], [A.x0, A.x1, A.z0 - 0.02, A.z0]] as const) {
    F.span('paint', x0, x1, 0, 1.1, z0, z1, 0x2f5f8a);
    F.span('paint', x0, x1, 1.1, 1.2, z0, z1, 0xf2efe6);
  }
  const sp = (k: 'glass' | 'wood' | 'stone', x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, c: number | Color): void => F.span(k, Math.min(x0, x1), Math.max(x0, x1), y0, y1, Math.min(z0, z1), Math.max(z0, z1), c);
  for (const z of [A.z0 + 3, A.z0 + 8.5]) for (const [x, o] of [[A.x0, -1], [A.x1, 1]] as const) {
    sp('glass', x + o * 0.03, x + o * 0.05, 1.3, 2.5, z - 0.5, z + 0.5, new Color(0.5, 0.34, 0.17));
    for (const s of [-1, 1]) sp('wood', x + o * 0.03, x + o * 0.09, 1.25, 2.55, z + s * 0.5, z + s * 0.5 + s * 0.5, 0x3a7a5a);
    sp('stone', x + o * 0.0, x + o * 0.16, 1.17, 1.25, z - 1.1, z + 1.1, 0xe2ddd0);
  }
  for (const x of [A.x0 + 2.5, A.x0 + 7.5]) {
    sp('glass', x - 0.5, x + 0.5, 1.3, 2.5, A.z0 - 0.05, A.z0 - 0.03, new Color(0.5, 0.34, 0.17));
    for (const s of [-1, 1]) sp('wood', x + s * 0.5, x + s * 1.0, 1.25, 2.55, A.z0 - 0.09, A.z0 - 0.03, 0x3a7a5a);
    sp('stone', x - 1.1, x + 1.1, 1.17, 1.25, A.z0 - 0.16, A.z0, 0xe2ddd0);
  }
  // A wide opening on the front: the counter inside with tea glasses, a television high on the wall.
  F.span('glass', A.x0 + 1, A.x1 - 1, 0.3, 2.6, A.z1 + 0.01, A.z1 + 0.03, new Color(0.5, 0.34, 0.17));
  F.span('wood', A.x0 + 1.5, A.x0 + 4.5, 0, 0.95, A.z1 + 0.05, A.z1 + 0.6, 0x6a4a30);
  F.span('glow', A.x1 - 3.4, A.x1 - 1.8, 2.0, 2.9, A.z1 + 0.06, A.z1 + 0.1, new Color(0.5, 0.7, 1));
  // An awning of green cloth over the front of the terrace.
  for (let i = 0; i < 8; i++) {
    const x0 = A.x0 + (i * (T.x1 - A.x0)) / 8;
    const x1 = A.x0 + ((i + 1) * (T.x1 - A.x0)) / 8;
    F.quad('cloth', [x0, 3.1, A.z1], [x0, 2.6, A.z1 + 4], [x1, 2.6, A.z1 + 4], [x1, 3.1, A.z1], i % 2 ? 0x2f7a5a : 0xeeeae0);
  }
  for (const x of [A.x0 + 0.2, T.x1 - 0.2]) { F.rod('metal', [x, 0, A.z1 + 4], [x, 2.6, A.z1 + 4], 0.04, 0x555555); b.world.post('awning-pole', x, A.z1 + 4, 0.08, 2.6); }
  // Tables with two to four chairs each; backgammon boards, tea glasses, a shisha here and there.
  const chairs: { x: number; z: number; yaw: number }[] = [];
  const tables: [number, number][] = [];
  // Set wide enough apart that she can walk between any two tables' chairs (0.6 m of body) and never be shut in,
  // and none where she stands to call across the terrace.
  const E = SPOTS.ahwaTerraceEdge;
  for (let x = A.x0 + 1.6; x < T.x1 - 1; x += 3.1) for (let z = A.z1 + 1.4; z < T.z1 - 0.6; z += 3.0) {
    const t: [number, number] = [x + (r() - 0.5) * 0.2, z + (r() - 0.5) * 0.16];
    if (Math.hypot(t[0] - E.x, t[1] - E.z) > 2.1) tables.push(t);
  }
  for (const x of [A.x1 + 1.8, A.x1 + 5.0]) for (const z of [T.z0 + 1.2, T.z0 + 4.0, T.z0 + 6.8]) tables.push([x, z]);
  for (const [tx, tz] of tables) {
    F.cylinder('metal', tx, 0, tz, 0.05, 0.7, 0x8a8a8a, 6);
    F.cylinder('metal', tx, 0.7, tz, 0.32, 0.03, 0xb8bcc0, 10);
    b.world.post('ahwa-table', tx, tz, 0.34, 0.75);
    batch.small(45, () => {
      if (r() < 0.5) { F.box('wood', tx, 0.76, tz, 0.4, 0.04, 0.26, 0x8a5a2a); }
      for (let k = 0; k < 2; k++) F.cylinder('glass', tx - 0.12 + k * 0.22, 0.73, tz + 0.12, 0.025, 0.08, new Color(0.6, 0.25, 0.1).multiplyScalar(0.4), 6);
      if (r() < 0.3) shisha(F, tx + 0.55, tz + 0.4, r);
    });
    for (let k = 0; k < 4; k++) {
      if (k > 1 && r() < 0.4) continue;
      const a = (k / 4) * Math.PI * 2 + 0.3;
      const cx = tx + Math.sin(a) * 0.72;
      const cz = tz + Math.cos(a) * 0.72;
      chairs.push({ x: cx, z: cz, yaw: a + Math.PI });
    }
  }
  // The chairs themselves are drawn with the kit's monobloc model by the life part, which owns the seats.
  bulbs(batch, b, [A.x0, y + 3.2, T.z1], [T.x1, y + 3.4, T.z1], 0.6, 0, 3);
  b.lamps.push({ at: new Vector3(A.x1 - 2, y + 2.6, A.z1 + 1.5), color: 0xffd8a0, power: 4, reach: 8 });
  // The terrace is where the town sits at night: two warm lamps on the awning's poles, so the tables are in a pool of light.
  for (const x of [A.x0 + 5, T.x1 - 4]) b.lamps.push({ at: new Vector3(x, y + 2.7, A.z1 + 3.6), color: 0xffc98a, power: 5, reach: 11 });
  b.lamps.push({ at: new Vector3(A.x1 + 4.5, y + 2.9, T.z0 + 5), color: 0xffc98a, power: 4, reach: 10 });
  return { chairs };
}

/** The harbour light on the north mole's head: a white tower, green lantern. And the red one on the south mole. */
export function harbourLight(batch: Batch, b: OpenBuild): void {
  const F = new Frame(batch, SPOTS.moleLight.x, QUAY_Y, SPOTS.moleLight.z, 0);
  F.cylinder('plaster', 0, 0, 0, 1.5, 8.5, WHITE, 12, 1.15);
  for (const y of [2.5, 5.5]) F.cylinder('paint', 0, y, 0, 1.4 - y * 0.03, 1.0, 0x2f8a5a, 12, 1.37 - y * 0.03);
  F.cylinder('stone', 0, 8.5, 0, 1.6, 0.2, 0xe0dcd0, 12);
  for (let i = 0; i < 16; i++) { const a = (i / 16) * Math.PI * 2; F.rod('metal', [Math.sin(a) * 1.5, 8.7, Math.cos(a) * 1.5], [Math.sin(a) * 1.5, 9.6, Math.cos(a) * 1.5], 0.025, 0x2a2a2a, 3); }
  F.cylinder('glow', 0, 8.7, 0, 0.6, 1.2, new Color(0.3, 1.0, 0.55), 10);
  F.dome('metal', 0, 9.9, 0, 0.75, 0x2f8a5a, 0.8, true, 10, 3);
  F.span('wood', -0.45, 0.45, 0, 2.0, 1.1, 1.3, 0x2a4a3a);
  b.world.post('harbour-light', SPOTS.moleLight.x, SPOTS.moleLight.z, 1.6, 10);
  b.lamps.push({ at: new Vector3(SPOTS.moleLight.x, QUAY_Y + 9.3, SPOTS.moleLight.z), color: 0x6aff9a, power: 6, reach: 14 });
  const R = new Frame(batch, 122.5, QUAY_Y, -8, 0);
  R.cylinder('plaster', 0, 0, 0, 0.6, 4, 0xc83a2a, 10, 0.45);
  R.cylinder('glow', 0, 4, 0, 0.3, 0.6, new Color(1, 0.25, 0.2), 8);
  b.world.post('red-light', 122.5, -8, 0.7, 4.6);
  b.lamps.push({ at: new Vector3(122.5, QUAY_Y + 4.3, -8), color: 0xff4a3a, power: 3, reach: 8 });
}

/** The school on Sharia El Madrasa: two storeys, a yard wall with a gate and a flagpole. */
export function school(batch: Batch, b: OpenBuild): void {
  const S = BLOCKS.school;
  const y = ground(-117, -42);
  house(batch, { x: -116, z: -42, y, yaw: Math.PI / 2, w: 30, d: 12, storeys: 3, seed: 515, ground: 'blank', colour: 0xe2cf9a, plain: true });
  b.world.box('school', -122, -42, 12, 30, { y1: 9.4, camera: true });
  const F = new Frame(batch, 0, y, 0, 0);
  // Yard wall along the street with a gate, painted with a band of blue.
  for (const [z0, z1] of [[S.z0, -44], [-40, S.z1]]) {
    F.span('plaster', S.x1 - 0.3, S.x1, 0, 2.4, z0, z1, 0xe2cf9a);
    F.span('plaster', S.x1 - 0.32, S.x1 + 0.02, 1.0, 1.3, z0, z1, 0x2f6fb3);
    b.world.box(`school-wall-${z0}`, S.x1 - 0.15, (z0 + z1) / 2, 0.3, z1 - z0, { y1: 2.4 });
  }
  F.span('metal', S.x1 - 0.2, S.x1 - 0.1, 0, 2.2, -44, -42.1, 0x2a4a6a);
  F.rod('metal', [-108, 0, -50], [-108, 9, -50], 0.05, 0xd8d8d8);
  F.quad('cloth', [-108, 8.9, -50], [-108, 8.9, -48.2], [-108, 8.3, -48.2], [-108, 8.3, -50], 0xc8202a);
  F.quad('cloth', [-108, 8.3, -50], [-108, 8.3, -48.2], [-108, 7.7, -48.2], [-108, 7.7, -50], 0xf2f2f2);
  F.quad('cloth', [-108, 7.7, -50], [-108, 7.7, -48.2], [-108, 7.1, -48.2], [-108, 7.1, -50], 0x1a1a1a);
}

/** The hotel at the south end: cream, terracotta domes, balconies, a garden wall with bougainvillea and a gate with Christmas lights. */
export function hotel(batch: Batch, b: OpenBuild): void {
  const H = BLOCKS.hotel;
  const y = TOWN_Y;
  for (const [i, z] of [138, 154].entries()) {
    house(batch, { x: H.x0 + 14, z: z + 8, y, yaw: Math.PI / 2, w: 16, d: 14, storeys: 5, seed: 900 + i, ground: 'blank', colour: 0xeadbc2 });
    b.world.box(`hotel-${i}`, H.x0 + 7, z + 8, 14, 16, { y1: 16, camera: true });
    const F = new Frame(batch, H.x0 + 7, y + 15.6, z + 8, 0);
    F.cylinder('plaster', 0, 0, 0, 3, 1, 0xeadbc2, 16);
    F.dome('paint', 0, 1, 0, 3, 0xc7774e, 0.9, true, 16, 5);
  }
  const F = new Frame(batch, 0, y, 0, 0);
  // Garden wall on the corniche with the gate at (14, 148).
  for (const [z0, z1] of [[H.z0, 146.2], [149.8, H.z1]]) {
    F.span('plaster', 13.6, 14.2, 0, 2.4, z0, z1, 0xeadbc2);
    F.span('stone', 13.5, 14.3, 2.4, 2.55, z0, z1, 0xd8c8a8);
    b.world.box(`hotel-wall-${z0}`, 13.9, (z0 + z1) / 2, 0.6, z1 - z0, { y1: 2.5 });
  }
  for (const z of [146, 150]) F.span('plaster', 13.4, 14.4, 0, 3.0, z - 0.3, z + 0.3, 0xe0d0b4);
  F.span('plaster', 13.4, 14.4, 3.0, 3.5, 145.6, 150.4, 0xe0d0b4);
  // Bougainvillea spilling over the wall: magenta clumps on green.
  const r = rng(150);
  batch.small(120, () => {
    // Leaves first, then flowers over them: small, many, flattened onto the wall and hanging over its top.
    for (let i = 0; i < 160; i++) {
      const z = 150.6 + r() * 9.5;
      const over = r() < 0.4;
      const yy = over ? 2.3 + r() * 0.6 : 0.6 + r() * 1.9 + (z - 150) * 0.05;
      const flower = r() < 0.62;
      F.geo('paint', new SphereGeometry(0.1 + r() * 0.14, 5, 3).scale(0.55, 1, 1.3).translate(14.25 + r() * 0.12 + (over ? 0.1 : 0), yy, z), flower ? vary(0xc8287a, r, 0.12) : vary(0x3a6a2a, r, 0.1));
    }
  });
  // Christmas lights on the gate: coloured bulbs up and over.
  bulbs(batch, b, [14.5, y + 3.0, 145.6], [14.5, y + 3.0, 150.4], 0.25, 0, 2);
  bulbs(batch, b, [14.5, y + 0.2, 145.6], [14.5, y + 3.0, 145.6], 0.25, 0, 1);
  bulbs(batch, b, [14.5, y + 0.2, 150.4], [14.5, y + 3.0, 150.4], 0.25, 0, 1);
  // A small tree of lights inside the gate.
  F.geo('paint', new ConeGeometry(0.8, 2.4, 8).translate(11.6, 1.2, 148), 0x2a5a3a);
  for (let i = 0; i < 18; i++) { const a = i * 2.4; const h = (i / 18) * 2.2; F.box('glow', 11.6 + Math.sin(a) * (0.8 - h * 0.33), h + 0.1, 148 + Math.cos(a) * (0.8 - h * 0.33), 0.08, 0.08, 0.08, new Color().setHSL((i * 0.17) % 1, 0.9, 0.6), 0, 0); }
  b.lamps.push({ at: new Vector3(15, y + 3.2, 148), color: 0xffd0a0, power: 4, reach: 8 });
}

/** The bakery: a shop window with a counter at hand height, bread on trays, the oven's glow inside. */
export function bakery(batch: Batch, b: OpenBuild): void {
  const B = BLOCKS.bakery;
  const y = ground(-22, -116);
  const w = B.x1 - B.x0;
  house(batch, { x: (B.x0 + B.x1) / 2, z: B.z0, y, yaw: Math.PI, w, d: B.z1 - B.z0, storeys: 3, seed: 2222, ground: 'shop', shop: 'bakery', colour: 0xe8dfcf, out: 0.5 });
  // The box starts behind the baker; the counter and the walls beside the window block on their own.
  b.world.box('bakery', (B.x0 + B.x1) / 2, (B.z0 + 1.0 + B.z1) / 2, w, B.z1 - B.z0 - 1.0, { y1: 9.4, camera: true });
  b.world.box('bakery-counter', -22, B.z0 + 0.3, 3.6, 0.08, { y1: 1.0 });
  for (const s of [-1, 1]) b.world.box('bakery-front', -22 + s * (w / 4 + 0.9), B.z0 + 0.5, w / 2 - 1.8, 1.0, { y1: 3, camera: true });
  const F = new Frame(batch, -22, y, B.z0, Math.PI);
  const r = rng(31);
  // The window: a counter across the opening at 0.95 m, bread stacked on trays behind.
  counter(F, -1.8, 1.8, -0.35, r);
  F.span('plaster', -w / 2 + 0.45, -1.8, 0, 0.95, -0.6, -0.1, 0xe8dfcf);
  F.span('plaster', 1.8, w / 2 - 0.45, 0, 0.95, -0.6, -0.1, 0xe8dfcf);
  for (const x of [-1.2, 0, 1.2]) breadTray(F, x, 0.99, -0.35, r);
  for (let k = 0; k < 4; k++) for (const x of [-1.6, 0.2]) breadTray(F, x, 0.4 + k * 0.45, -2.2, r);
  // The oven's mouth glowing at the back.
  F.span('glow', -0.6, 0.6, 0.6, 1.2, -2.5, -2.45, new Color(1, 0.45, 0.15));
  // Palm-fibre trays leaning outside, a bicycle-delivery crate.
  batch.small(50, () => { for (let i = 0; i < 4; i++) F.span('wood', -w / 2 + 0.6 + i * 0.12, -w / 2 + 0.66 + i * 0.12, 0, 1.0, 0.15, 0.95, 0x9a7a52); });
  b.lamps.push({ at: new Vector3(-22, y + 2.6, B.z0 - 0.6), color: 0xffd2a0, power: 4, reach: 7 });
}

/** Yara's home: a yard behind a wall with a gate (the home door), a three-storey house with its top floor unfinished. */
export function home(batch: Batch, b: OpenBuild): void {
  const H = BLOCKS.home;
  const y = ground(-60, -116);
  house(batch, { x: (H.x0 + H.x1) / 2, z: -110, y, yaw: Math.PI, w: H.x1 - H.x0, d: 10, storeys: 3, seed: 6060, ground: 'door', unfinished: true, colour: 0xa9d3b8 });
  b.world.box('home', (H.x0 + H.x1) / 2, -105, H.x1 - H.x0, 10, { y1: 9.4, camera: true });
  const F = new Frame(batch, 0, y, 0, 0);
  const wall = 0xa9d3b8;
  // The yard wall along the street, with the gate opening at x -60.
  for (const [x0, x1] of [[H.x0, -60.8], [-59.2, H.x1]]) {
    // A low wall with an iron railing on it, not a blank high one: from the pavement (where the day begins, the camera
    // an arm's length from it) she and the player see over it into the yard, and the house front behind.
    F.span('plaster', x0, x1, -0.4, 1.0, -116.1, -115.8, wall);
    F.span('stone', x0 - 0.03, x1 + 0.03, 1.0, 1.1, -116.14, -115.76, 0xd8d0c0);
    F.span('metal', x0, x1, 1.86, 1.9, -115.97, -115.93, 0x2a3a4a);
    for (let x = x0 + 0.12; x < x1; x += 0.24) F.rod('metal', [x, 1.1, -115.95], [x, 1.86, -115.95], 0.016, 0x2a3a4a);
    b.world.box(`home-wall-${x0}`, (x0 + x1) / 2, -115.95, x1 - x0, 0.3, { y1: 2.4 });
  }
  for (const x of [H.x0, H.x1 - 0.3]) { F.span('plaster', x, x + 0.3, -0.4, 1.35, -116.1, -110, wall); F.span('stone', x - 0.03, x + 0.33, 1.35, 1.44, -116.14, -110, 0xd8d0c0); b.world.box(`home-side-${x}`, x + 0.15, -113, 0.3, 6, { y1: 2.4 }); }
  // Gate posts and the gate's two leaves standing open inward, painted blue.
  // Low, like the wall, with an iron arch over them that carries the gate's lantern.
  for (const x of [-60.9, -59.1]) F.span('plaster', x - 0.15, x + 0.15, -0.4, 1.5, -116.2, -115.7, 0xe8e2d6);
  F.span('metal', -60.75, -60.7, 0.08, 1.35, -115.7, -114.95, 0x2f6fb3);
  F.span('metal', -59.3, -59.25, 0.08, 1.35, -115.7, -114.95, 0x2f6fb3);
  for (const [x, o] of [[-60.9, 1], [-59.1, -1]] as const) {
    F.rod('metal', [x, 1.5, -115.95], [x, 2.4, -115.95], 0.02, 0x2a3a4a);
    F.rod('metal', [x, 2.4, -115.95], [x + o * 0.45, 2.74, -115.95], 0.02, 0x2a3a4a);
    F.rod('metal', [x + o * 0.45, 2.74, -115.95], [-60, 2.78, -115.95], 0.02, 0x2a3a4a);
  }
  F.rod('metal', [-60, 2.78, -115.95], [-60, 2.78, -116.3], 0.015, 0x2a3a4a);
  F.box('glow', -60, 2.85, -116.3, 0.2, 0.22, 0.2, new Color(1, 0.8, 0.5), 0, 0);
  // In the yard: a bench, potted geraniums, a washing line, a tin of plants, the water jar.
  const r = rng(61);
  F.span('wood', -65.6, -63.2, 0, 0.45, -111.2, -110.7, 0x7a5a3c);
  for (let i = 0; i < 5; i++) {
    F.cylinder('paint', -65.3 + i * 0.55, 0, -115.4, 0.16, 0.3, 0xa8583a, 8, 0.2);
    F.geo('paint', new SphereGeometry(0.2, 6, 4).translate(-65.3 + i * 0.55, 0.42, -115.4), r() < 0.5 ? 0x3a7a2a : 0xd8303a);
  }
  washing(F, -64.5, -57, 2.0, -111.6, r);
  b.lamps.push({ at: new Vector3(-60, y + 2.7, -116.6), color: 0xffc890, power: 4, reach: 7 });
  void shelves; void monobloc;
}
