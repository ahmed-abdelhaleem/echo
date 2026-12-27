import { BufferGeometry, Color, ConeGeometry, CylinderGeometry, Float32BufferAttribute, NormalBlending, Points, ShaderMaterial, SphereGeometry, TorusGeometry, Vector3 } from 'three';
import type { OpenBuild } from '../../open/build';
import { hashed, meltedBlock, vary, type Mason } from './mason';
import { marketStall, type StallKind } from './shops';
import type { Pastime } from '../../open/crowd';
import type { Palette } from './materials';
import { BLOCKS, DUNE_ROUTE, LAKE, PITCH, POOL_LIST, SPOTS, SPRING, ground } from './plan';

/**
 * What makes the places worth walking to: the salt works' crusted rims, heaps and stacks of cut
 * blocks, the crew's shade; the café on Fatnas under its slatted palm roof; the date shop's
 * street wall; the tyres and posts of the dune gate; the boys' pitch behind Omar's house; the
 * camp's cushions and lanterns.
 */

const PALM_LOG = 0x6e5a43;
const FROND = 0xb49a6a;
const SALT_WHITE = 0xf6f4ee;

export interface Dressing {
  /** Every frame: the morning's oven smoke and the mist on the water (design 2.1), 0..1 of each. */
  update(now: number, smoke: number, mist: number): void;
}

/**
 * The market stalls on the square, out in the open between the crowd's walks: where they stand,
 * which way the customer's side faces, what they sell. Clear of the palm bed, the walks between
 * the crowd's nodes (x -18, -6, 6, 16; z -12, -22, -32, -41) and the spots the moments use.
 */
export const MARKET: readonly { x: number; z: number; yaw: number; kind: StallKind }[] = [
  { x: -12, z: -16.6, yaw: Math.PI / 2, kind: 'dates' },
  { x: -12, z: -27, yaw: Math.PI / 2, kind: 'herbs' },
  { x: 11, z: -36.6, yaw: -Math.PI / 2, kind: 'veg' },
  { x: -1, z: -36.8, yaw: 0, kind: 'baskets' },
  { x: 22.4, z: -36.6, yaw: -Math.PI / 2, kind: 'dates' },
];

/** Where a shopper stands at each market stall. */
export function marketPastimes(): Pastime[] {
  return MARKET.map((q) => ({ kind: 'stall' as const, x: q.x + Math.sin(q.yaw) * 1.25, z: q.z + Math.cos(q.yaw) * 1.25, yaw: q.yaw + Math.PI }));
}

/**
 * Lanterns in the gardens: a tin lantern on a palm-rib post along Garden Track's verge and at the
 * paths' corners in the gardens, so after dark the beds and the water show in pools of warm light.
 * Their glass is the lit-window material (dark by day); each is a cheap grid lamp.
 */
function gardenLanterns(b: OpenBuild, p: Palette, m: Mason): void {
  const spots: [number, number][] = [[97.2, 18], [97.2, 34], [97.2, 52], [97.2, 70], [97.2, 92], [105.4, 47.2], [129.4, 47.2], [149.2, 55], [116.6, 70.6], [138, 70.6], [119.4, 89.6], [70, 46]];
  for (const [x, z] of spots) {
    const y = ground(x, z);
    m.log(p.palmWood, 0x6a5640, new Vector3(x, y - 0.1, z), new Vector3(x, y + 1.9, z), 0.04, 5);
    m.log(p.metal, 0x2a2a2a, new Vector3(x, y + 1.85, z), new Vector3(x + 0.32, y + 1.85, z), 0.012, 4);
    m.box(p.lit, 0xffc27a, x + 0.32, y + 1.62, z, 0.12, 0.18, 0.12, 0, { cast: false });
    m.put(p.metal, new ConeGeometry(0.1, 0.08, 6), 0x2a2a2a, x + 0.32, y + 1.75, z, 0, { cast: false });
    m.box(p.metal, 0x2a2a2a, x + 0.32, y + 1.52, z, 0.13, 0.02, 0.13, 0, { cast: false });
    b.world.post('lantern', x, z, 0.06, 1.9);
    b.lamps.push({ at: new Vector3(x + 0.32, y + 1.62, z), color: 0xffb060, power: 3.2, reach: 9 });
  }
}

export function dressing(b: OpenBuild, p: Palette, m: Mason): Dressing {
  const air = morningAir(b);
  gardenLanterns(b, p, m);
  saltWorks(b, p, m);
  fatnasCafe(b, p, m);
  dateShopWall(b, p, m);
  duneGate(b, p, m);
  pitch(b, p, m);
  campThings(b, p, m);
  squareThings(b, p, m);
  duneRoute(b, p, m);
  return air;
}

/** A roof of palm fronds laid as slats over beams, light falling between them. */
function slatRoof(p: Palette, m: Mason, r: () => number, cx: number, cz: number, w: number, d: number, y: number, yaw = 0): void {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  const at = (lx: number, lz: number): [number, number] => [cx + c * lx + s * lz, cz - s * lx + c * lz];
  // Beams along the width, slats across them.
  for (const lz of [-d / 2 + 0.2, 0, d / 2 - 0.2]) {
    const [x0, z0] = at(-w / 2 - 0.2, lz);
    const [x1, z1] = at(w / 2 + 0.2, lz);
    m.log(p.palmWood, PALM_LOG, new Vector3(x0, y, z0), new Vector3(x1, y, z1), 0.07, 6);
  }
  for (let lx = -w / 2; lx <= w / 2; lx += 0.26) {
    if (r() < 0.14) continue;
    const [x, z] = at(lx + (r() - 0.5) * 0.06, (r() - 0.5) * 0.2);
    m.box(p.frond, vary(FROND, r, 0.16), x, y + 0.1 + r() * 0.03, z, 0.21, 0.035, d + 0.3 + r() * 0.4, yaw, { roll: (r() - 0.5) * 0.12, pitch: (r() - 0.5) * 0.04 });
  }
}

// ---------------------------------------------------------------- the salt works

function saltWorks(b: OpenBuild, p: Palette, m: Mason): void {
  const r = hashed(8801);
  // Crust along every cut edge: lumps and plates of salt that overhang the brine a little.
  for (const q of POOL_LIST) {
    const edges: [number, number, number, number, number, number][] = [
      [q.x0, q.z0, q.x1, q.z0, 0, -1], [q.x0, q.z1, q.x1, q.z1, 0, 1], [q.x0, q.z0, q.x0, q.z1, -1, 0], [q.x1, q.z0, q.x1, q.z1, 1, 0],
    ];
    for (const [x0, z0, x1, z1, nx, nz] of edges) {
      const len = Math.hypot(x1 - x0, z1 - z0);
      for (let s = 0.3; s < len; s += 0.8 + r() * 0.7) {
        const k = s / len;
        const w = 0.9 + r() * 1.2;
        const d = 0.4 + r() * 0.7;
        const h = 0.07 + r() * 0.1;
        const x = x0 + (x1 - x0) * k + nx * (d / 2 - 0.14);
        const z = z0 + (z1 - z0) * k + nz * (d / 2 - 0.14);
        m.put(p.salt, meltedBlock(w, h, d, 0.95, s * 7.1 + x0 + z0, 0.3), vary(SALT_WHITE, r, 0.03), x, 0.04, z, nx ? Math.PI / 2 : 0, { cast: false });
      }
    }
  }
  // The flat's outer edge breaks up into plates on the sand.
  const sw = BLOCKS.saltWorks;
  for (let i = 0; i < 64; i++) {
    const side = i % 4;
    const k = r();
    const out = r() * 3.2 - 0.6;
    const x = side === 0 ? sw.x0 - out : side === 1 ? sw.x1 + out : sw.x0 + k * (sw.x1 - sw.x0);
    const z = side === 2 ? sw.z0 - out : side === 3 ? sw.z1 + out : sw.z0 + k * (sw.z1 - sw.z0);
    m.put(p.salt, meltedBlock(2.2 + r() * 3.6, 0.1, 1.4 + r() * 2.6, 1, i * 3.7, 0.5), vary(0xeeeae0, r, 0.04), x, ground(x, z) - 0.03, z, r() * 3, { cast: false });
  }
  // The flat's south lip, out to where the sand sheet begins.
  m.box(p.salt, 0xeeeae0, (sw.x0 + sw.x1) / 2, 0.0, sw.z1 + 0.3, sw.x1 - sw.x0, 0.1, 0.9, 0, { cast: false });
  // Heaps of raked salt along the north side, drying.
  for (let i = 0; i < 4; i++) {
    const x = -106 + i * 4.6 + r();
    const z = 100.3 + r() * 0.6;
    const rad = 1.0 + r() * 0.5;
    const h = 0.8 + r() * 0.5;
    m.put(p.salt, new ConeGeometry(rad, h, 12, 3), vary(SALT_WHITE, r, 0.02), x, h / 2 + 0.05, z, r() * 3);
    m.put(p.salt, meltedBlock(rad * 2.3, 0.14, rad * 2.2, 1, i + 0.5, 0.4), SALT_WHITE, x, 0.04, z, r() * 3, { cast: false });
    b.world.post('salt-heap', x, z, rad * 0.85, h);
  }
  // Bigger heaps along the east edge by the truck, raked into ridges, a shovel and baskets at one.
  for (let i = 0; i < 3; i++) {
    const x = -82.2 + r() * 0.6;
    const z = 123.6 + i * 4.0;
    if (Math.hypot(x - SPOTS.changingScreen.x, z - SPOTS.changingScreen.z) < 4) continue;
    const rad = 1.3 + r() * 0.4;
    const h = 1.1 + r() * 0.4;
    m.put(p.salt, new ConeGeometry(rad, h, 14, 4), vary(SALT_WHITE, r, 0.02), x, h / 2 + 0.05, z, r() * 3, { scale: new Vector3(1, 1, 1.5) });
    b.world.post('salt-heap', x, z, rad, h);
    m.put(p.frond, new CylinderGeometry(0.26, 0.2, 0.3, 12, 1, true), vary(0xc9a86a, r, 0.08), x - rad - 0.5, 0.15, z + 0.4);
  }
  // Cut blocks stacked to dry along the west side, each course turned a little.
  for (const [sx, sz, rows] of [[-113.6, 106.5, 4], [-113.4, 117.5, 6], [-113.7, 127, 3]] as const) {
    for (let j = 0; j < rows; j++) for (let i = 0; i < 5; i++) for (let k = 0; k < 2; k++) {
      if (j === rows - 1 && r() < 0.4) continue;
      m.box(p.salt, vary(0xe9e5d8, r, 0.05), sx + k * 0.34 + (r() - 0.5) * 0.03, 0.2 + j * 0.25, sz + (i - 2) * 0.56 + (r() - 0.5) * 0.04, 0.3, 0.24, 0.52, (r() - 0.5) * 0.06);
    }
    b.world.box('salt-stack', sx + 0.17, sz, 0.8, 2.9, { y1: 0.2 + rows * 0.25 });
  }
  // The crew's shade at the south-east corner: a bench, a kettle on a little stove, the water jar, sacks.
  const cx = -82.4;
  const cz = 135.2;
  for (const [a, c] of [[-1.5, -1.3], [1.5, -1.3], [-1.5, 1.3], [1.5, 1.3]] as const) {
    m.log(p.palmWood, PALM_LOG, new Vector3(cx + a, 0, cz + c), new Vector3(cx + a, 2.3, cz + c), 0.07, 6);
    b.world.post('crew-shade', cx + a, cz + c, 0.1, 2.3);
  }
  slatRoof(p, m, r, cx, cz, 3.3, 2.8, 2.32);
  m.box(p.wood, 0x7a5c3e, cx + 0.9, 0.42, cz, 0.36, 0.06, 1.8);
  for (const dz of [-0.75, 0.75]) m.box(p.wood, 0x5f4830, cx + 0.9, 0.2, cz + dz, 0.3, 0.4, 0.08);
  b.world.box('crew-bench', cx + 0.9, cz, 0.4, 1.8, { y1: 0.45 });
  m.put(p.kershef, new CylinderGeometry(0.2, 0.26, 0.55, 10), 0x9a6a4a, cx - 1.0, 0.3, cz - 0.8);
  m.put(p.metal, new CylinderGeometry(0.13, 0.15, 0.2, 8), 0x3a3a3a, cx - 0.8, 0.1, cz + 0.7);
  m.put(p.metal, new CylinderGeometry(0.08, 0.1, 0.14, 8), 0x8a8a84, cx - 0.8, 0.27, cz + 0.7);
  for (let i = 0; i < 5; i++) m.put(p.cloth, meltedBlock(0.75, 0.24, 0.45, 1, i * 5.3, 0.25), vary(0xe4dfd0, r, 0.05), -84.6 + (i % 2) * 0.2, 0.06 + Math.floor(i / 2) * 0.22, 136.6 + (i % 2) * 0.5, 0.2 + r() * 0.3);
  // A wheelbarrow with a load of salt, and a shovel stood in a heap.
  const wx = -84.2;
  const wz = 121.8;
  m.box(p.metal, 0x4a6a4a, wx, 0.5, wz, 0.62, 0.3, 0.95, 0.5, { pitch: -0.12 });
  m.put(p.salt, new SphereGeometry(0.3, 8, 5, 0, Math.PI * 2, 0, Math.PI / 2), SALT_WHITE, wx, 0.6, wz, 0, { scale: new Vector3(1, 0.6, 1.3) });
  m.put(p.metal, new CylinderGeometry(0.2, 0.2, 0.08, 12).rotateZ(Math.PI / 2), 0x2a2a2a, wx + 0.3, 0.2, wz + 0.52, 0.5);
  for (const sgn of [-1, 1]) m.log(p.wood, 0x6a5038, new Vector3(wx - 0.2 + sgn * 0.25, 0.45, wz - 0.35), new Vector3(wx - 0.62 + sgn * 0.25, 0.62, wz - 1.05), 0.022, 5);
  b.world.box('barrow', wx, wz, 0.8, 1.4, { yaw: 0.5, y1: 0.7 });
  m.log(p.wood, 0x7a6a4a, new Vector3(-101.6, 0.5, 100.5), new Vector3(-101.2, 1.75, 100.1), 0.02, 5);
}

// ---------------------------------------------------------------- Fatnas

function fatnasCafe(b: OpenBuild, p: Palette, m: Mason): void {
  const r = hashed(3030);
  const fv = SPOTS.fatnasView;
  const cx = fv.x + 5.6;
  const cz = fv.z + 1.4;
  const W = 7;
  const D = 5;
  for (const lx of [-W / 2, 0, W / 2]) for (const lz of [-D / 2 + 0.2, D / 2 - 0.2]) {
    const y = ground(cx + lx, cz + lz);
    m.log(p.palmWood, vary(PALM_LOG, r, 0.1), new Vector3(cx + lx, y - 0.1, cz + lz), new Vector3(cx + lx + (r() - 0.5) * 0.08, 2.72, cz + lz), 0.09, 7);
    b.world.post('cafe-post', cx + lx, cz + lz, 0.12, 2.7);
  }
  slatRoof(p, m, r, cx, cz, W, D, 2.74);
  // Low tables on rugs, cushions round them, glasses of tea left on a tray.
  const cushions = [0xc2272d, 0x2f8f3a, 0xe8731e, 0x4a6fa5, 0xd9a23a, 0x7a3a6a];
  const tables: [number, number][] = [[-2.2, -1.1], [0.4, 0.9], [2.4, -1.0]];
  for (const [i, [lx, lz]] of tables.entries()) {
    const x = cx + lx;
    const z = cz + lz;
    const y = ground(x, z);
    m.box(p.cloth, [0x8a2a2a, 0x2a4a6a, 0x6a4a2a][i], x, y + 0.015, z, 2.5, 0.02, 1.9, r() * 0.4, { cast: false });
    m.box(p.wood, 0x6a5038, x, y + 0.36, z, 0.9, 0.05, 0.6);
    for (const [a, c] of [[-0.38, -0.24], [0.38, -0.24], [-0.38, 0.24], [0.38, 0.24]] as const) m.box(p.wood, 0x5a4228, x + a, y + 0.17, z + c, 0.05, 0.34, 0.05);
    m.put(p.metal, new CylinderGeometry(0.17, 0.17, 0.012, 14), 0xc9a94a, x + 0.1, y + 0.392, z, 0, { cast: false });
    for (let k = 0; k < 3; k++) m.put(p.glass, new CylinderGeometry(0.028, 0.022, 0.08, 8), 0xb8682a, x + 0.04 + (k % 2) * 0.1, y + 0.44, z - 0.05 + Math.floor(k / 2) * 0.1, 0, { cast: false });
    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * Math.PI * 2 + 0.6 + i;
      m.put(p.cloth, meltedBlock(0.55, 0.14, 0.55, 0.55, k * 3.3 + i, 0.2), vary(cushions[(k + i * 2) % cushions.length], r, 0.06), x + Math.cos(a) * 0.95, y + 0.02, z + Math.sin(a) * 0.72, a);
    }
    b.world.box('cafe-table', x, z, 0.9, 0.6, { y1: 0.4 });
  }
  // The kiosk: a little kershef room with a serving hatch, shelves of glasses and bottles behind it.
  const kx = cx + 5.4;
  const kz = cz - 0.6;
  const ky = ground(kx, kz);
  m.put(p.kershef, meltedBlock(2.8, 2.5, 2.4, 0.5, 71, 0.5), 0xc4b193, kx, ky - 0.05, kz, 0);
  m.box(p.dark, 0x1c1610, kx - 1.41, ky + 1.55, kz, 0.06, 0.9, 1.4);
  m.box(p.wood, 0x7a5c3e, kx - 1.55, ky + 1.06, kz, 0.4, 0.06, 1.7);
  m.log(p.palmWood, PALM_LOG, new Vector3(kx - 1.45, ky + 2.06, kz - 0.95), new Vector3(kx - 1.45, ky + 2.06, kz + 0.95), 0.07, 6);
  for (let k = 0; k < 6; k++) m.put(p.goods, new CylinderGeometry(0.04, 0.04, 0.2, 8), [0xc23a2a, 0xe8a03a, 0x3f7a2a, 0xe8e2d2][k % 4], kx - 1.5, ky + 1.2, kz - 0.6 + k * 0.24, 0, { cast: false });
  m.box(p.frond, FROND, kx, ky + 2.5, kz, 3.3, 0.1, 2.9);
  b.world.box('cafe-kiosk', kx, kz, 2.8, 2.4, { y1: 2.5, camera: true });
  // Crates of bottles and a gas ring beside it.
  for (let k = 0; k < 3; k++) m.box(p.goods, [0xb8322a, 0x2a5a9a, 0xd9a23a][k], kx - 0.6 + k * 0.1, ky + 0.16 + k * 0.3, kz + 1.6, 0.42, 0.28, 0.32, k * 0.15);
  // Two palm-log benches at the water's edge, looking west.
  for (const dz of [-3.2, 0.4]) {
    const x = fv.x - 3.4;
    const z = fv.z + dz;
    const y = ground(x, z);
    m.log(p.palmWood, PALM_LOG, new Vector3(x, y + 0.34, z - 0.9), new Vector3(x, y + 0.34, z + 0.9), 0.17, 8);
    for (const e of [-0.6, 0.6]) m.box(p.palmWood, 0x5a4a38, x, y + 0.1, z + e, 0.3, 0.2, 0.2);
    b.world.box('cafe-log', x, z, 0.4, 1.9, { y1: 0.5 });
  }
}

// ---------------------------------------------------------------- the date shop's wall on Market Road

function dateShopWall(b: OpenBuild, p: Palette, m: Mason): void {
  const r = hashed(2014);
  const s = BLOCKS.dateShop;
  const z = s.z1;
  const mid = (s.x0 + s.x1) / 2;
  const wall = new Color(0xd4c2a2);
  // A painted dado, two shuttered windows upstairs, a grilled one below.
  m.box(p.plaster, new Color(0x8b9aa3), mid, 0.5, z + 0.02, s.x1 - s.x0 + 0.04, 1.0, 0.05, 0, { cast: false });
  for (const x of [22.6, 26.6]) {
    m.box(p.dark, 0x1c1610, x, 5.0, z + 0.01, 1.0, 1.3, 0.05, 0, { cast: false });
    m.box(p.paint, vary(0x3f6e5a, r, 0.06), x - 0.5, 5.0, z + 0.1, 0.48, 1.3, 0.04, 0.5);
    m.box(p.paint, vary(0x3f6e5a, r, 0.06), x + 0.27, 5.0, z + 0.05, 0.48, 1.3, 0.04);
    m.box(p.stone, 0xd6ccba, x, 4.31, z + 0.08, 1.3, 0.08, 0.2);
  }
  m.box(p.dark, 0x1c1610, 27.2, 1.9, z + 0.01, 0.9, 1.0, 0.05, 0, { cast: false });
  for (let i = 0; i < 5; i++) m.box(p.metal, 0x2b2926, 26.84 + i * 0.18, 1.9, z + 0.06, 0.025, 1.0, 0.025);
  m.box(p.stone, 0xd6ccba, 27.2, 1.36, z + 0.08, 1.2, 0.08, 0.2);
  m.box(p.plaster, wall.clone().multiplyScalar(0.9), mid, 3.3, z + 0.05, s.x1 - s.x0 + 0.1, 0.2, 0.12);
  // A mud bench along the wall under a lean-to of fronds; sacks of dates and a stack of crates on it and by it.
  m.put(p.kershef, meltedBlock(3.4, 0.46, 0.55, 0.6, 12, 0.4), 0xc4b193, 23.0, 0, z + 0.3, 0);
  b.world.box('date-bench', 23.0, z + 0.3, 3.4, 0.55, { y1: 0.46 });
  for (const x of [21.4, 24.6]) m.log(p.palmWood, PALM_LOG, new Vector3(x, 0, z + 1.5), new Vector3(x, 2.5, z + 1.5), 0.06, 6);
  for (const x of [21.4, 24.6]) b.world.post('date-lean', x, z + 1.5, 0.09, 2.5);
  for (let x = 21.1; x < 25; x += 0.27) m.box(p.frond, vary(FROND, r, 0.15), x, 2.72, z + 0.8, 0.22, 0.035, 1.9, 0, { pitch: 0.24, roll: (r() - 0.5) * 0.1 });
  m.log(p.palmWood, PALM_LOG, new Vector3(21.1, 2.52, z + 1.5), new Vector3(24.9, 2.52, z + 1.5), 0.05, 6);
  for (let i = 0; i < 3; i++) m.put(p.cloth, meltedBlock(0.5, 0.62, 0.42, 0.9, i * 9.1, 0.22), vary(0xc9b48a, r, 0.07), 24.0 - i * 0.62, 0.46, z + 0.3, (r() - 0.5) * 0.3);
  for (let i = 0; i < 6; i++) m.box(p.wood, vary(0x9a7a52, r, 0.1), 25.9 + (i % 2) * 0.62, 0.17 + Math.floor(i / 2) * 0.34, z + 0.32, 0.58, 0.32, 0.4, (r() - 0.5) * 0.1);
  b.world.box('date-crates', 26.2, z + 0.32, 1.3, 0.5, { y1: 1.1 });
  // Water for whoever passes: two clay jars in a wooden stand, a tin cup on a nail.
  const jx = 28.2;
  m.box(p.wood, 0x6a5038, jx, 0.5, z + 0.36, 0.95, 0.05, 0.5);
  for (const [a, c] of [[-0.42, -0.2], [0.42, -0.2], [-0.42, 0.2], [0.42, 0.2]] as const) m.box(p.wood, 0x5a4228, jx + a, 0.25, z + 0.36 + c, 0.05, 0.5, 0.05);
  for (const a of [-0.22, 0.22]) {
    m.put(p.kershef, new SphereGeometry(0.2, 10, 7), 0xa8704c, jx + a, 0.74, z + 0.36, 0, { scale: new Vector3(1, 1.25, 1) });
    m.put(p.kershef, new CylinderGeometry(0.09, 0.11, 0.12, 8), 0x9a6644, jx + a, 1.02, z + 0.36);
  }
  b.world.box('date-jars', jx, z + 0.36, 0.95, 0.5, { y1: 1.05 });
}

// ---------------------------------------------------------------- the dune gate

function duneGate(b: OpenBuild, p: Palette, m: Mason): void {
  const r = hashed(1281);
  const g = SPOTS.duneGate;
  // Two palm trunks either side of the track, a strip of faded cloth on each: where the gardens end.
  for (const s of [-1, 1]) {
    const x = g.x + s * 3.4;
    const y = ground(x, g.z);
    m.log(p.palmWood, PALM_LOG, new Vector3(x, y - 0.2, g.z), new Vector3(x + s * 0.12, y + 3.1, g.z), 0.16, 8);
    m.box(p.cloth, s < 0 ? 0xc2272d : 0x2f8f3a, x + s * 0.3, y + 2.7, g.z, 0.5, 0.34, 0.02, 0, { roll: 0.1 * s });
    b.world.post('dune-gate', x, g.z, 0.2, 3);
    // Frond fence running away from each post along the last palms.
    for (let k = 0.5; k < 12; k += 0.22) {
      const fx = x + s * k;
      m.box(p.frond, vary(FROND, r, 0.14), fx, ground(fx, g.z) + 0.7, g.z + Math.sin(k * 0.6) * 0.3, 0.2, 1.4 + r() * 0.4, 0.08, 0, { roll: (r() - 0.5) * 0.18 });
    }
    b.world.box('dune-fence', x + s * 6.2, g.z, 11.4, 0.5, { y1: 1.6 });
  }
  // Old tyres half sunk in the sand mark the track out to the camp, some painted white.
  const line: [number, number][] = [[100, 131], [96.5, 133.6], [92.6, 136], [88.6, 138], [84.4, 139.6], [80.2, 140.6]];
  for (const [i, [x, z]] of line.entries()) {
    for (const s of [-1, 1]) {
      const yaw = Math.atan2(-14, -8) + (r() - 0.5) * 0.3;
      const tx = x + s * 3.3 * 0.5;
      const tz = z + s * 3.3 * 0.86;
      m.put(p.paint, new TorusGeometry(0.27, 0.1, 7, 14), (i + (s > 0 ? 1 : 0)) % 2 ? 0xe2ddd0 : 0x24211e, tx, ground(tx, tz) + 0.1, tz, yaw + Math.PI / 2);
    }
  }
  // An oil drum and jerrycans where he lets the air out, and a foot pump for the way back.
  const dx = g.x + 4.6;
  const dz = g.z - 2.2;
  m.put(p.metal, new CylinderGeometry(0.3, 0.3, 0.9, 12), 0x2a5a8a, dx, 0.45, dz);
  m.box(p.paint, 0x2f6b3a, dx + 0.55, 0.24, dz + 0.2, 0.34, 0.48, 0.18, 0.3);
  m.box(p.paint, 0xb8322a, dx + 0.5, 0.24, dz - 0.3, 0.34, 0.48, 0.18, -0.2);
  b.world.box('gate-drum', dx + 0.25, dz, 1.1, 0.9, { y1: 0.9 });
}

// ---------------------------------------------------------------- the pitch behind the house

function pitch(b: OpenBuild, p: Palette, m: Mason): void {
  const r = hashed(7474);
  const a = PITCH.area;
  const mid = (a.x0 + a.x1) / 2;
  // Goals of palm poles lashed together; the south one has a net of old fishing line.
  for (const [z, net] of [[PITCH.goal.z, 1], [a.z0 + 0.6, -1]] as const) {
    for (const s of [-1, 1]) {
      const x = mid + s * PITCH.goal.half;
      m.log(p.palmWood, vary(PALM_LOG, r, 0.1), new Vector3(x, -0.1, z), new Vector3(x, PITCH.goal.bar, z), 0.06, 6);
      m.log(p.palmWood, PALM_LOG, new Vector3(x, PITCH.goal.bar, z), new Vector3(x, 0, z + net * PITCH.goal.depth), 0.03, 5, { cast: false });
      b.world.post('goal-post', x, z, 0.08, PITCH.goal.bar);
    }
    m.log(p.palmWood, PALM_LOG, new Vector3(mid - PITCH.goal.half - 0.1, PITCH.goal.bar, z), new Vector3(mid + PITCH.goal.half + 0.1, PITCH.goal.bar, z), 0.055, 6);
    // The net: thin cords, back and sides.
    for (let x = -PITCH.goal.half; x <= PITCH.goal.half + 0.01; x += 0.3) m.log(p.cloth, 0xd8d2c2, new Vector3(mid + x, PITCH.goal.bar, z), new Vector3(mid + x, 0.02, z + net * PITCH.goal.depth), 0.006, 3, { cast: false });
    for (let y = 0.3; y < PITCH.goal.bar; y += 0.3) {
      const k = 1 - y / PITCH.goal.bar;
      m.log(p.cloth, 0xd8d2c2, new Vector3(mid - PITCH.goal.half, y, z + net * PITCH.goal.depth * k), new Vector3(mid + PITCH.goal.half, y, z + net * PITCH.goal.depth * k), 0.006, 3, { cast: false });
    }
  }
  // Stones at the corners; a bench of palm log for whoever watches.
  for (const [x, z] of [[a.x0 + 1, a.z0 + 0.6], [a.x1 - 1, a.z0 + 0.6], [a.x0 + 1, PITCH.goal.z], [a.x1 - 1, PITCH.goal.z]] as const) m.put(p.stone, new SphereGeometry(0.2, 7, 5), 0x8a7e6e, x, 0.05, z, r() * 3, { scale: new Vector3(1.2, 0.7, 1) });
  const bx = a.x1 + 1.0;
  const bz = (a.z0 + a.z1) / 2;
  m.log(p.palmWood, PALM_LOG, new Vector3(bx, 0.32, bz - 1.4), new Vector3(bx, 0.32, bz + 1.4), 0.18, 8);
  b.world.box('pitch-log', bx, bz, 0.4, 2.9, { y1: 0.5 });
  // Somebody's sandals and a water bottle left by it.
  m.box(p.goods, 0x2a5a9a, bx - 0.5, 0.13, bz + 0.6, 0.08, 0.26, 0.08);
  for (const dz of [0, 0.14]) m.box(p.goods, 0x3a2a1a, bx - 0.45, 0.02, bz - 0.5 + dz, 0.26, 0.03, 0.1, 0.2, { cast: false });
}

// ---------------------------------------------------------------- the camp

function campThings(b: OpenBuild, p: Palette, m: Mason): void {
  const r = hashed(1460);
  const c = SPOTS.campFire;
  const y = ground(c.x, c.z);
  const gy = (dx: number, dz: number): number => ground(c.x + dx, c.z + dz);
  // Patterns woven into the two rugs (props lays their ground colour): a border, bands, and a row of lozenges.
  const rugs: [number, number, number, number, number, number[]][] = [[-2.6, 1.2, 2.2, 1.4, 0.4, [0xd9a23a, 0x1e1a18, 0xe8e2d2]], [2.4, 2.0, 2.4, 1.4, -0.3, [0xc2272d, 0xe8e2d2, 0xd9a23a]]];
  for (const [dx, dz, w, d, yaw, cols] of rugs) {
    const ry = gy(dx, dz) + 0.038;
    const cs = Math.cos(yaw);
    const sn = Math.sin(yaw);
    const at = (lx: number, lz: number): [number, number] => [c.x + dx + cs * lx + sn * lz, c.z + dz - sn * lx + cs * lz];
    for (const s of [-1, 1]) {
      const [ax, az] = at(0, s * (d / 2 - 0.1));
      m.box(p.cloth, cols[0], ax, ry, az, w - 0.12, 0.006, 0.08, yaw, { cast: false });
      const [bx, bz] = at(s * (w / 2 - 0.1), 0);
      m.box(p.cloth, cols[0], bx, ry, bz, 0.08, 0.006, d - 0.12, yaw, { cast: false });
      const [ex, ez] = at(0, s * (d / 2 - 0.26));
      m.box(p.cloth, cols[1], ex, ry, ez, w - 0.4, 0.006, 0.05, yaw, { cast: false });
    }
    for (let k = 0; k < 5; k++) {
      const [lx, lz] = at(-w / 2 + 0.4 + k * ((w - 0.8) / 4), 0);
      m.box(p.cloth, cols[2], lx, ry + 0.001, lz, 0.22, 0.006, 0.22, yaw + Math.PI / 4, { cast: false });
      m.box(p.cloth, cols[1], lx, ry + 0.002, lz, 0.09, 0.006, 0.09, yaw + Math.PI / 4, { cast: false });
    }
  }
  // A low round table (tabliya) at the west rug's far end with a dish of dates and the bread: an arm's
  // length from where Leila sits on the rug's middle (PEOPLE.leila), never on her place.
  {
    const tx = c.x - 3.85;
    const tz = c.z + 1.25;
    const ty = gy(-3.85, 1.25);
    m.put(p.wood, new CylinderGeometry(0.42, 0.42, 0.04, 16), 0x6a4a30, tx, ty + 0.3, tz);
    for (let k = 0; k < 3; k++) m.put(p.wood, new CylinderGeometry(0.025, 0.03, 0.3, 5), 0x5a3e28, tx + Math.cos(k * 2.1) * 0.3, ty + 0.15, tz + Math.sin(k * 2.1) * 0.3);
    m.put(p.goods, new CylinderGeometry(0.14, 0.1, 0.04, 12), 0xd8d2c4, tx + 0.12, ty + 0.34, tz - 0.05);
    for (let k = 0; k < 10; k++) m.put(p.goods, new SphereGeometry(0.018, 5, 3), vary(0x5a2a14, r, 0.08), tx + 0.12 + (r() - 0.5) * 0.14, ty + 0.37, tz - 0.05 + (r() - 0.5) * 0.14, r() * 3, { scale: new Vector3(1.6, 1, 1), cast: false });
    m.put(p.goods, new CylinderGeometry(0.13, 0.13, 0.03, 12), 0xd8b47a, tx - 0.16, ty + 0.335, tz + 0.1);
    b.world.post('camp-table', tx, tz, 0.44, 0.34);
  }
  // The oud, leaning on the palm log: a pear-shaped bowl, a short neck bent back at the pegbox.
  {
    const ox = c.x + 1.7;
    const oz = c.z - 1.72;
    const oy = gy(1.7, -1.72);
    m.put(p.wood, new SphereGeometry(0.2, 12, 8), 0x7a4a24, ox, oy + 0.22, oz, 0, { scale: new Vector3(0.75, 1.3, 0.45) });
    m.box(p.wood, 0x3a2414, ox, oy + 0.24, oz + 0.085, 0.24, 0.32, 0.01, 0, { pitch: -0.25 });
    m.log(p.wood, 0x2a1a10, new Vector3(ox, oy + 0.45, oz - 0.03), new Vector3(ox, oy + 0.66, oz - 0.1), 0.022, 5);
    m.log(p.wood, 0x2a1a10, new Vector3(ox, oy + 0.66, oz - 0.1), new Vector3(ox, oy + 0.72, oz - 0.22), 0.018, 5);
  }
  // The tent: a black goat-hair roof on poles, open on the side toward the fire, lit inside.
  {
    const tx = c.x - 6.8;
    const tz = c.z + 4.4;
    const ty = gy(-6.8, 4.4);
    const yaw = -0.7;
    const cs = Math.cos(yaw);
    const sn = Math.sin(yaw);
    const at = (lx: number, lz: number): [number, number] => [tx + cs * lx + sn * lz, tz - sn * lx + cs * lz];
    const W = 4.2;
    const D = 3.0;
    for (const lx of [-W / 2, 0, W / 2]) for (const lz of [-D / 2, D / 2]) {
      const [px, pz] = at(lx, lz);
      const h = lz < 0 ? 1.7 : 1.5;
      m.log(p.palmWood, 0x5a4630, new Vector3(px, ty - 0.1, pz), new Vector3(px, ty + h + (lx === 0 ? 0.25 : 0), pz), 0.04, 5);
    }
    // Roof in strips of woven goat hair, sagging between the poles; the back wall drops to the sand.
    // One cloth under the strips, so the roof is whole from below and from the dune above; the strips are its weave.
    {
      const [rx, rz] = at(0, 0);
      m.box(p.cloth, 0x2a2420, rx, ty + 1.69, rz, W + 0.25, 0.025, D + 0.5, yaw, { pitch: 0.07 });
    }
    for (let k = 0; k < 6; k++) {
      const lx = -W / 2 + (k + 0.5) * (W / 6);
      const sag = k % 2 ? 0.015 : 0;
      const [px, pz] = at(lx, 0);
      m.box(p.cloth, k % 2 ? 0x3a322a : 0x2e2822, px, ty + 1.72 - sag, pz, W / 6 + 0.1, 0.03, D + 0.5, yaw, { pitch: 0.07 });
    }
    const [bx, bz] = at(0, D / 2 + 0.15);
    m.box(p.cloth, 0x241f1b, bx, ty + 0.75, bz, W + 0.3, 1.5, 0.03, yaw);
    for (const s of [-1, 1]) {
      const [sx, sz] = at(s * (W / 2 + 0.15), 0.5);
      m.box(p.cloth, 0x241f1b, sx, ty + 0.75, sz, 0.03, 1.5, D - 0.6, yaw);
    }
    // The inside: a woven wall hanging in red and white across the back, glowing warm by lamp light after dark; mattresses and cushions.
    const [hx, hz] = at(0, D / 2 + 0.1);
    m.box(p.cloth, 0x9a2a22, hx, ty + 0.85, hz, W - 0.3, 1.1, 0.02, yaw, { cast: false });
    for (let k = 0; k < 4; k++) {
      const [sx, sz] = at(0, D / 2 + 0.08);
      m.box(p.cloth, [0xe8e2d2, 0x1e1a18, 0xd9a23a, 0xe8e2d2][k], sx, ty + 0.45 + k * 0.26, sz, W - 0.3, 0.06, 0.01, yaw, { cast: false });
    }
    // A hurricane lamp hung from the ridge pole, and the valance along the open front.
    const [lhx, lhz] = at(0, 0.3);
    m.put(p.lit, new CylinderGeometry(0.06, 0.07, 0.16, 8), 0xffc27a, lhx, ty + 1.35, lhz, 0, { cast: false });
    m.put(p.metal, new ConeGeometry(0.09, 0.06, 8), 0x3a3a3a, lhx, ty + 1.46, lhz, 0, { cast: false });
    const [vx, vz] = at(0, -D / 2 - 0.2);
    m.box(p.cloth, 0x2e2822, vx, ty + 1.62, vz, W + 0.1, 0.22, 0.02, yaw);
    for (let k = 0; k < 9; k++) {
      const [tx2, tz2] = at(-W / 2 + 0.25 + k * ((W - 0.5) / 8), -D / 2 - 0.21);
      m.box(p.cloth, k % 2 ? 0xc2272d : 0xe8e2d2, tx2, ty + 1.48, tz2, 0.05, 0.08, 0.01, yaw, { cast: false });
    }
    for (let k = 0; k < 3; k++) {
      const [mx, mz] = at(-1.3 + k * 1.3, 0.8);
      m.put(p.cloth, meltedBlock(1.1, 0.14, 0.7, 0.6, k * 2.7, 0.15), [0x8a2a2a, 0x2a4a6a, 0x6a4a2a][k], mx, ty + 0.02, mz, yaw);
      const [cx2, cz2] = at(-1.3 + k * 1.3, 1.25);
      m.put(p.cloth, meltedBlock(0.6, 0.3, 0.22, 0.6, k * 1.3, 0.2), vary(0xd9a23a, r, 0.1), cx2, ty + 0.14, cz2, yaw);
    }
    const [lx, lz] = at(0, 0.6);
    b.lamps.push({ at: new Vector3(lx, ty + 1.3, lz), color: 0xffb46a, power: 5, reach: 7 });
    b.world.box('camp-tent', tx, tz, W + 0.4, D + 0.4, { yaw, y1: 9 });
  }
  // Cushions on the rugs, a storm lantern, a jerrycan of water and a basket of bread by the wood pile.
  const cols = [0xc2272d, 0xd9a23a, 0x2f6f8f, 0x7a3a6a, 0xe8e2d2];
  for (const [i, [dx, dz, yaw]] of ([[-3.5, 2.0, 0.4], [-3.4, 0.5, 0.4], [1.3, 2.7, -0.3], [4.1, 1.1, -0.3], [3.9, 3.0, -0.3]] as const).entries()) {
    m.put(p.cloth, meltedBlock(0.6, 0.16, 0.45, 0.55, i * 4.1, 0.2), vary(cols[i], r, 0.05), c.x + dx, ground(c.x + dx, c.z + dz) + 0.03, c.z + dz, yaw + r() * 0.4);
  }
  m.put(p.metal, new CylinderGeometry(0.07, 0.09, 0.05, 8), 0x3a3a3a, c.x - 1.6, y + 0.03, c.z + 2.1);
  m.put(p.glass, new CylinderGeometry(0.055, 0.06, 0.16, 8), 0xd9c8a0, c.x - 1.6, y + 0.13, c.z + 2.1);
  m.put(p.metal, new CylinderGeometry(0.03, 0.07, 0.06, 8), 0x3a3a3a, c.x - 1.6, y + 0.24, c.z + 2.1);
  m.box(p.paint, 0x2a5a9a, c.x - 3.6, y + 0.25, c.z - 1.5, 0.34, 0.5, 0.2, 0.5);
  m.put(p.frond, new CylinderGeometry(0.26, 0.2, 0.2, 10), 0xa8865a, c.x - 3.9, y + 0.1, c.z - 0.9);
  for (let i = 0; i < 4; i++) m.put(p.goods, new CylinderGeometry(0.15, 0.15, 0.025, 10), vary(0xd8b47a, r, 0.06), c.x - 3.9 + (r() - 0.5) * 0.08, y + 0.21 + i * 0.022, c.z - 0.9 + (r() - 0.5) * 0.08);
}

// ---------------------------------------------------------------- the square

function squareThings(b: OpenBuild, p: Palette, m: Mason): void {
  const r = hashed(4646);
  MARKET.forEach((q, i) => {
    marketStall(m, p, q.x, q.z, q.yaw, 700 + i, q.kind);
    b.world.box(`market-stall-${i}`, q.x, q.z, Math.abs(Math.sin(q.yaw)) > 0.5 ? 1.0 : 2.3, Math.abs(Math.sin(q.yaw)) > 0.5 ? 2.3 : 1.0, { y1: 2.3 });
  });
  // Tea tables out in the shade of the tea house on the east side: a tin tray, glasses, low stools.
  for (const [x, z] of [[26.2, -16.5], [26.4, -40]] as const) {
    m.put(p.metal, new CylinderGeometry(0.32, 0.32, 0.03, 14), 0x9a8a5a, x, 0.6, z, 0);
    m.put(p.metal, new CylinderGeometry(0.03, 0.05, 0.6, 6), 0x3a3a38, x, 0.3, z, 0);
    for (let k = 0; k < 4; k++) m.put(p.glass, new CylinderGeometry(0.022, 0.018, 0.07, 7), 0xc98a4a, x + Math.cos(k * 1.7) * 0.16, 0.65, z + Math.sin(k * 1.7) * 0.16, 0);
    m.put(p.metal, new SphereGeometry(0.07, 8, 6), 0xb8b2a4, x - 0.05, 0.68, z + 0.05, 0);
    b.world.post('tea-table', x, z, 0.36, 0.7);
  }
  // Sacks of grain and baskets stood out on the paving by the shops' doors, a hand barrow, pots of basil at the bed.
  const sacks: [number, number][] = [[-22.2, -24.6], [-22.4, -35.2], [28.4, -31.4], [-14.5, -43.6], [18.6, -43.5]];
  for (const [i, [x, z]] of sacks.entries()) {
    for (let k = 0; k < 3; k++) {
      const sx = x + (k % 2) * 0.55;
      const sz = z + Math.floor(k / 2) * 0.5 + (k % 2) * 0.1;
      m.put(p.cloth, meltedBlock(0.48, 0.66, 0.42, 0.9, i * 7 + k, 0.22), vary(0xc9b48a, r, 0.08), sx, 0, sz, r() * 0.6);
      m.put(p.goods, new CylinderGeometry(0.19, 0.19, 0.04, 10), [0x6b3a1e, 0xb9862e, 0x8a2a22, 0x3f5a2a][(i + k) % 4], sx, 0.67, sz, 0, { cast: false });
    }
    b.world.box('square-sacks', x + 0.28, z + 0.28, 1.1, 1.0, { y1: 0.7 });
  }
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2 + 0.2;
    if (i % 3 === 1) continue;
    const x = 1.8 + Math.cos(a) * 2.6;
    const z = -27.8 + Math.sin(a) * 2.6;
    m.put(p.kershef, new CylinderGeometry(0.17, 0.12, 0.26, 9), 0xa8704c, x, 0.66, z);
    m.put(p.goods, new SphereGeometry(0.2, 7, 5), vary(0x4f7a34, r, 0.1), x, 0.9, z, r() * 3, { scale: new Vector3(1, 0.8, 1) });
  }
}

// ---------------------------------------------------------------- the drivers' way up the big dune

/** Poles of palm rib with a strip of cloth, every sixteen metres or so along the way, on alternate sides, and a tyre at some. */
function duneRoute(b: OpenBuild, p: Palette, m: Mason): void {
  const r = hashed(3178);
  let carry = 8;
  let side = 1;
  let n = 0;
  for (let i = 1; i < DUNE_ROUTE.length; i++) {
    const a = DUNE_ROUTE[i - 1];
    const c = DUNE_ROUTE[i];
    const len = Math.hypot(c.x - a.x, c.z - a.z);
    const dx = (c.x - a.x) / len;
    const dz = (c.z - a.z) / len;
    for (let s = carry; s < len; s += 16) {
      carry = s + 16 - len;
      side = -side;
      n++;
      const x = a.x + dx * s - dz * side * 4.6;
      const z = a.z + dz * s + dx * side * 4.6;
      const y = ground(x, z);
      const lean = (r() - 0.5) * 0.16;
      m.log(p.palmWood, 0x8a7350, new Vector3(x, y - 0.3, z), new Vector3(x + lean, y + 2.3, z + lean * 0.5), 0.035, 5);
      m.box(p.cloth, n % 2 ? 0xc2272d : 0xe8e2d2, x + lean - dz * 0.02 + dx * 0.24, y + 2.08, z + dx * 0.02 + dz * 0.24, 0.5, 0.28, 0.015, Math.atan2(dx, dz) + Math.PI / 2, { roll: 0.08 });
      b.world.post('route-pole', x, z, 0.06, 2.3);
      if (n % 3 === 0) m.put(p.paint, new TorusGeometry(0.27, 0.1, 7, 14), 0x24211e, x + dx * 0.6, y + 0.1, z + dz * 0.6, Math.atan2(dx, dz));
    }
  }
}

// ---------------------------------------------------------------- the morning's air

/**
 * Smoke standing up from the bread ovens on a few roofs, leaning with the wind as it rises, and
 * a low mist lying on the spring and along the lake's shore: soft round puffs, each on its own
 * slow clock. One draw call; nothing at all when both are off.
 */
function morningAir(b: OpenBuild): Dressing {
  const r = hashed(808);
  const base: number[] = [];
  const param: number[] = [];
  // Ovens: on roofs round the square and along Market Road.
  const ovens: [number, number, number][] = [[-30, 7.4, -22], [38, 7.6, -30], [-44, 4.6, 12], [50, 7.4, 12], [118, 4.6, -12], [-8, 5.2, -52], [92, 4.4, 12]];
  for (const [x, y, z] of ovens) for (let i = 0; i < 26; i++) { base.push(x, y, z); param.push(0, r(), r(), r()); }
  // Mist: over the spring, and in a band along the lake's east shore and round Fatnas.
  for (let i = 0; i < 46; i++) { const a = r() * Math.PI * 2; const d = Math.sqrt(r()) * (SPRING.r + 3); base.push(SPRING.x + Math.cos(a) * d, 0.5 + r() * 0.5, SPRING.z + Math.sin(a) * d); param.push(1, r(), r(), r()); }
  for (let i = 0; i < 120; i++) { const z = -60 + r() * 150; base.push(-112 - r() * 70, 0.3 + r() * 0.7, z); param.push(1, r(), r(), r()); }
  for (let i = 0; i < 30; i++) { const a = r() * Math.PI * 2; base.push(LAKE.fatnas.x + Math.cos(a) * (LAKE.fatnas.r + r() * 14), 0.3 + r() * 0.6, LAKE.fatnas.z + Math.sin(a) * (LAKE.fatnas.r + r() * 14)); param.push(1, r(), r(), r()); }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(base, 3));
  g.setAttribute('aParam', new Float32BufferAttribute(param, 4));
  const mat = new ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uSmoke: { value: 0 }, uMist: { value: 0 }, uScale: { value: 600 } },
    vertexShader: /* glsl */ `
      attribute vec4 aParam;
      uniform float uTime;
      uniform float uSmoke;
      uniform float uMist;
      uniform float uScale;
      varying float vAlpha;
      varying float vKind;
      void main() {
        vec3 p = position;
        float size;
        if (aParam.x < 0.5) {
          // Smoke: up eleven metres in half a minute, widening, drifting east with the wind.
          float life = fract(uTime * (0.028 + aParam.y * 0.012) + aParam.z);
          p.y += life * (8.0 + aParam.w * 5.0);
          p.x += life * life * (5.0 + aParam.y * 4.0) + sin(uTime * 0.4 + aParam.z * 40.0) * 0.3 * life;
          p.z += (aParam.w - 0.5) * 1.6 * life - life * life * 1.8;
          size = 0.7 + life * 3.2;
          vAlpha = uSmoke * 0.3 * smoothstep(0.0, 0.08, life) * (1.0 - life) * (1.0 - life);
        } else {
          // Mist: lying where it is, breathing, sliding a little along the water.
          float t = uTime * (0.02 + aParam.y * 0.02) + aParam.z * 6.2832;
          p.x += sin(t) * 3.0;
          p.z += cos(t * 0.7) * 3.0;
          size = 5.0 + aParam.w * 6.0;
          vAlpha = uMist * (0.05 + 0.05 * sin(t * 1.3 + aParam.w * 9.0));
        }
        vKind = aParam.x;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = min(420.0, size * uScale / max(1.0, -mv.z));
        // A puff is one flat disc: walked into, the ground and the trunks cut it into a hard-edged patch. Mist thins
        // to nothing as one comes up to it, as mist does.
        vAlpha *= smoothstep(7.0, 26.0, -mv.z);
      }`,
    fragmentShader: /* glsl */ `
      varying float vAlpha;
      varying float vKind;
      void main() {
        vec2 q = gl_PointCoord - 0.5;
        float d = 1.0 - smoothstep(0.0, 0.5, length(q));
        vec3 col = mix(vec3(0.78, 0.76, 0.74), vec3(0.93, 0.94, 0.95), vKind);
        gl_FragColor = vec4(col, d * d * vAlpha);
      }`,
    transparent: true, depthWrite: false, blending: NormalBlending,
  });
  const points = new Points(g, mat);
  points.frustumCulled = false;
  points.name = 'siwa morning air';
  points.renderOrder = 4;
  points.visible = false;
  b.scene.add(points);
  return {
    update: (now, smoke, mist) => {
      points.visible = smoke > 0.01 || mist > 0.01;
      if (!points.visible) return;
      mat.uniforms.uTime.value = now;
      mat.uniforms.uSmoke.value = smoke;
      mat.uniforms.uMist.value = mist;
      mat.uniforms.uScale.value = b.stage.renderer.domElement.height * 0.9;
    },
  };
}
