import { Color, Group, Vector3 } from 'three';
import { HAND, SIGN } from './street-props';
import type { TownBuild } from './town-build';
import { benchAt } from './town-buildings-apartments';
import { marketLights } from './town-buildings-bulbs';
import { fountain } from './town-buildings-fountain';
import { ball, Batch, Frame, rng, Signs } from './town-buildings-kit';
import { BENCHES, CHAIR_GAP, PIANO, TERRACE_TABLES } from './town-seats';
import { BLOCKS, groundAt, PLANTERS, SPOTS } from './town-plan';

/**
 * The market square: a row of stalls under striped awnings, the café terrace with
 * parasols, the fountain, the street piano and the notice board. Also the bandstand
 * and every bench in the seat list. Produce is out in the afternoon; after dark the
 * stalls are sheeted over.
 */

const M = BLOCKS.market;
export const STALLS = [12.4, 16.8, 21.2, 25.6, 30, 34.4, 38.8, 43.2];
export const STALL_Z = 36.6;

const STRIPES: [number, number][] = [[0xb8423a, 0xf1ead8], [0x2f5d7a, 0xf1ead8], [0x3f7a4a, 0xf1ead8], [0xd8a23a, 0xf4efe2], [0x7a3a5a, 0xeee6d6], [0x2f5d7a, 0xe8d8b0], [0xb8423a, 0xe8e0cc], [0x3f6a6a, 0xf1ead8]];
const GOODS: { name: string; colours: number[] }[] = [
  { name: 'Apples', colours: [0xb8322a, 0x9a2a22, 0x8aa83a, 0xc8a03a] },
  { name: 'Fish', colours: [0xb8c0c6, 0x9aa4ac, 0xd8dcde] },
  { name: 'Flowers', colours: [0xd84a6a, 0xf0d040, 0x9a5ad0, 0xf08a3a, 0xf4f0f0] },
  { name: 'Bread', colours: [0xc8904a, 0xa86a30, 0xe0b878] },
  { name: 'Cheese', colours: [0xf0d070, 0xe8c050, 0xf4e8b8] },
  { name: 'Greens', colours: [0x4a7a2a, 0x6a9a3a, 0x3a5a22, 0xd86a2a] },
  { name: 'Honey', colours: [0xd8901a, 0xb8701a, 0xe8b040] },
  { name: 'Plums', colours: [0x5a2a5a, 0x7a3a6a, 0x3a2a4a, 0xc84a3a] },
];

export async function market(c: TownBuild, batch: Batch): Promise<void> {
  const y = groundAt(28, 25);
  const F = new Frame(batch, 0, y, 0, 0);
  const r = rng(303);
  // Things that change with the hour live in their own groups, off the merged tiles.
  const open = new Batch(batch.p);
  const shut = new Batch(batch.p);
  const O = new Frame(open, 0, y, 0, 0);
  const S = new Frame(shut, 0, y, 0, 0);
  STALLS.forEach((x, i) => stall(c, F, O, S, x, i, r));
  const openG = new Group();
  const shutG = new Group();
  open.finish(c, openG);
  shut.finish(c, shutG);
  openG.name = 'market open';
  shutG.name = 'market shut';
  c.scene.add(openG, shutG);
  c.tints.push({ apply: (hour) => { openG.visible = hour === 'golden'; shutG.visible = hour !== 'golden'; } });
  for (const [k, x] of STALLS.entries()) { signBoard(c, F, x, k); stallBack(c, F, x, k, r); }
  marketLights(c, batch, STALLS, STALL_Z);

  terrace(c, F, r);
  fountain(c, F);
  piano(c, F);
  noticeBoard(c, F);
  // Bollards keep cars off the square along High Street and Quay Road, with gaps to walk in.
  for (let x = M.x0 + 0.6; x < M.x1; x += 2.1) {
    if (Math.abs(x - 30) > 2) post(c, F, x, M.z1 - 0.25);
    post(c, F, x, M.z0 + 0.25);
  }
  for (let z = M.z0 + 2.2; z < M.z1 - 1; z += 2.1) post(c, F, M.x1 - 0.25, z);
  // Planters with small trees at the corners of the terrace.
  for (const { x, z } of PLANTERS.market) planter(c, F, x, z, r);
  // Litter bins by the benches and the stalls.
  for (const [x, z] of [[21.6, 26.2], [34.4, 29.8], [9.6, 35.8], [47.4, 35.4], [7.6, 13.4]]) bin(c, F, x, z);
}

function post(c: TownBuild, F: Frame, x: number, z: number): void {
  F.cylinder('metal', x, -0.05, z, 0.1, 0.95, 0x22262a, 8, 0.09);
  F.cylinder('metal', x, 0.9, z, 0.09, 0.08, 0x9a8a5a, 8, 0.02);
  F.box('chrome', x, 0.72, z, 0.21, 0.04, 0.21, 0xb8a060, Math.PI / 8);
  c.world.post('bollard', x, z, 0.12, F.y + 1);
}

export function bin(c: TownBuild, F: Frame, x: number, z: number): void {
  F.cylinder('metal', x, 0, z, 0.27, 0.85, 0x1f3a2e, 10, 0.3);
  F.cylinder('metal', x, 0.85, z, 0.31, 0.12, 0x1a2e24, 10, 0.26);
  F.box('chrome', x, 0.6, z + 0.29, 0.22, 0.08, 0.02, 0xb8a060, 0);
  c.world.post('bin', x, z, 0.32, F.y + 1);
}

function planter(c: TownBuild, F: Frame, x: number, z: number, r: () => number): void {
  F.box('timber', x, 0.35, z, 1.0, 0.7, 1.0, 0x5a4a3a, 0, 1);
  F.box('dark', x, 0.66, z, 0.9, 0.04, 0.9, 0x2a2018, 0, 1);
  // The tree itself is one of the town's limes, grown small (town-land-streets, PLANTERS).
  // Kept: the draws, so every other random choice in the square stays where it was.
  for (let k = 0; k < 6 * 5 + 5 * 4; k++) r();
  c.world.box('planter', x, z, 1.0, 1.0, { y1: F.y + 0.7 });
}

/**
 * Cloth hung in vertical folds from local point `from` to `to` (x, z), between heights y0
 * and y1, seen from both sides. `colour(k)` paints the k-th fold.
 */
function pleated(F: Frame, from: [number, number], to: [number, number], y0: number, y1: number, folds: number, colour: (k: number) => Color, depth = 0.035): void {
  const dx = to[0] - from[0];
  const dz = to[1] - from[1];
  const len = Math.hypot(dx, dz) || 1;
  const nx = -dz / len;
  const nz = dx / len;
  const at = (k: number): [number, number] => {
    const t = k / folds;
    const o = (k % 2 ? 1 : -1) * depth;
    return [from[0] + dx * t + nx * o, from[1] + dz * t + nz * o];
  };
  for (let k = 0; k < folds; k++) {
    const [ax, az] = at(k);
    const [bx, bz] = at(k + 1);
    const col = colour(k);
    // The cloth sags a touch between the rings it hangs from.
    const top = y1 - (k % 2 ? 0.03 : 0);
    F.quad('canvas', [ax, y0, az], [bx, y0, bz], [bx, top, bz], [ax, top, az], col);
    F.quad('canvas', [bx, y0, bz], [ax, y0, az], [ax, top, az], [bx, top, bz], col.clone().multiplyScalar(0.9));
  }
}

/** A stall: posts, a counter with a skirt, a striped awning, and goods or a sheet. */
function stall(c: TownBuild, F: Frame, O: Frame, S: Frame, x: number, i: number, r: () => number): void {
  const w = 3.1;
  const zf = STALL_Z;
  const zb = STALL_Z + 2.0;
  const [a, b] = STRIPES[i % STRIPES.length];
  // Posts.
  for (const px of [x - w / 2 + 0.05, x + w / 2 - 0.05]) {
    F.box('timber', px, 1.0, zf - 0.6, 0.07, 2.1, 0.07, 0x5a4a38, 0);
    F.box('timber', px, 1.2, zb, 0.07, 2.5, 0.07, 0x5a4a38, 0);
  }
  // Counter, skirt cloth, a back table.
  F.box('timber', x, 0.88, zf + 0.35, w - 0.1, 0.06, 0.8, 0x7a5a3a, 0, 0);
  F.box('canvas', x, 0.45, zf - 0.04, w - 0.1, 0.82, 0.02, new Color(a).multiplyScalar(0.8), 0);
  for (const px of [x - w / 2 + 0.25, x + w / 2 - 0.25]) F.box('timber', px, 0.43, zf + 0.35, 0.06, 0.86, 0.7, 0x5a4a38, 0, 1);
  F.box('timber', x, 0.75, zb - 0.35, w - 0.3, 0.05, 0.6, 0x6a5038, 0, 0);
  // The back sheet hangs in soft folds, striped like its awning; the sides are sheeted down
  // to the counter in the darker colour, so from every side a stall reads as cloth and wood.
  const dark = new Color(a).multiplyScalar(0.82);
  const light = new Color(b).multiplyScalar(0.86);
  pleated(F, [x - w / 2, zb + 0.03], [x + w / 2, zb + 0.03], 0.22, 2.3, 16, (k) => (Math.floor(k / 2) % 2 ? light : dark));
  for (const sx of [x - w / 2 + 0.02, x + w / 2 - 0.02]) pleated(F, [sx, zf + 0.1], [sx, zb], 0.22, 2.3, 8, () => dark);
  // A frame of timber rails round the top, and a rail along the back at counter height.
  F.box('timber', x, 2.42, zb, w + 0.06, 0.07, 0.07, 0x5a4a38, 0);
  for (const sx of [x - w / 2 + 0.05, x + w / 2 - 0.05]) F.box('timber', sx, 2.3, (zf - 0.6 + zb) / 2, 0.06, 0.06, zb - zf + 0.6, 0x5a4a38, 0);
  F.box('timber', x, 0.98, zb + 0.07, w, 0.05, 0.04, 0x6a5038, 0);
  // The awning: a slope of stripes from the back down over the front, with a scalloped edge.
  const n = 8;
  const yb = 2.5;
  const yf = 2.12;
  const zo = zf - 0.75;
  for (let k = 0; k < n; k++) {
    const x0 = x - w / 2 - 0.05 + ((w + 0.1) * k) / n;
    const x1 = x - w / 2 - 0.05 + ((w + 0.1) * (k + 1)) / n;
    const col = k % 2 ? b : a;
    F.quad('canvas', [x0, yf, zo], [x1, yf, zo], [x1, yb, zb], [x0, yb, zb], col);
    F.quad('canvas', [x1, yf - 0.01, zo], [x0, yf - 0.01, zo], [x0, yb - 0.01, zb], [x1, yb - 0.01, zb], new Color(col).multiplyScalar(0.75));
    F.quad('canvas', [x0, yf - 0.26, zo], [x1, yf - 0.26, zo], [x1, yf, zo], [x0, yf, zo], col);
    F.quad('canvas', [x1, yf - 0.26, zo + 0.005], [x0, yf - 0.26, zo + 0.005], [x0, yf, zo + 0.005], [x1, yf, zo + 0.005], new Color(col).multiplyScalar(0.7));
    F.tri('canvas', [x0, yf - 0.26, zo], [(x0 + x1) / 2, yf - 0.36, zo], [x1, yf - 0.26, zo], new Color(col));
  }
  c.world.box('stall', x, (zf + zb) / 2 + 0.1, w, zb - zf + 0.3, { y1: F.y + 1.0 });
  // Goods in crates tipped toward the customer.
  const goods = GOODS[i % GOODS.length];
  for (let k = 0; k < 4; k++) {
    const cx = x - w / 2 + 0.45 + k * ((w - 0.9) / 3);
    const cz = zf + 0.35;
    O.box('timber', cx, 0.98, cz, 0.62, 0.14, 0.5, 0x8a6a48, 0, 1);
    const colour = goods.colours[k % goods.colours.length];
    for (let q = 0; q < 14; q++) {
      const px = cx + (r() - 0.5) * 0.52;
      const pz = cz + (r() - 0.5) * 0.4;
      const tint = new Color(colour).multiplyScalar(0.8 + r() * 0.35);
      if (goods.name === 'Fish') O.box('chrome', px, 1.06, pz, 0.32, 0.04, 0.08, tint, r() * 0.6 - 0.3);
      else if (goods.name === 'Bread') O.box('canvas', px, 1.09, pz, 0.24, 0.1, 0.12, tint, r() * 3);
      else if (goods.name === 'Flowers') { O.box('leaf', px, 1.2, pz, 0.02, 0.3, 0.02, 0x3a6a2a, 0); O.cylinder('canvas', px, 1.32, pz, 0.05, 0.06, tint, 6, 0.06); }
      else if (goods.name === 'Honey') { if (q < 8) O.cylinder('chrome', px, 1.05, pz, 0.045, 0.12, tint, 8); }
      else if (goods.name === 'Cheese') { if (q < 5) O.cylinder('canvas', px, 1.05, pz, 0.12, 0.09, tint, 10); }
      else ball(O, 'leaf', px, 1.09, pz, 0.045, tint, 0.9, 6, 3);
    }
  }
  // Boxes and a basket stacked on the back table.
  for (let k = 0; k < 3; k++) O.box('timber', x - 0.9 + k * 0.9, 0.95 + (k % 2) * 0.1, zb - 0.35, 0.55, 0.32 + (k % 2) * 0.2, 0.42, 0x9a7a52, r() * 0.2, 1);
  // Closed: a sheet tied over the counter.
  S.box('canvas', x, 1.08, zf + 0.35, w - 0.05, 0.36, 0.86, new Color(0x5a6a6a).multiplyScalar(0.8 + r() * 0.3), 0, 1);
  S.box('canvas', x, 0.55, zf - 0.08, w - 0.05, 0.9, 0.04, new Color(0x5a6a6a).multiplyScalar(0.85), 0);
}

/** Who keeps each stall, painted on the cloth at its back, which faces the promenade. */
const KEEPERS: [string, string][] = [
  ['Hollis Orchard', 'apples · pears · juice'], ['Pengelly & Daughter', 'caught this morning'], ['Wren Flowers', 'grown on Orchard Hill'], ['Fenwick Bakehouse', 'sourdough · buns'],
  ['Morrow Dairy', 'cheese from the farm'], ['Green Gate Farm', 'organic veg'], ['Bee Kind Honey', 'raw · local · wax'], ['Tamsin\'s Fruit', 'plums · damsons · jam'],
];

/** The back of a stall: a valance in its stripes, a painted banner, crates and gear stacked behind. */
function stallBack(c: TownBuild, F: Frame, x: number, i: number, r: () => number): void {
  const w = 3.1;
  // In front of the back sheet's folds.
  const zb = STALL_Z + 2.0 + 0.09;
  const [a, b] = STRIPES[i % STRIPES.length];
  const n = 8;
  for (let k = 0; k < n; k++) {
    const x0 = x - w / 2 + (w * k) / n;
    const x1 = x - w / 2 + (w * (k + 1)) / n;
    const col = k % 2 ? b : a;
    F.quad('canvas', [x1, 1.98, zb], [x0, 1.98, zb], [x0, 2.25, zb], [x1, 2.25, zb], col);
    F.tri('canvas', [x1, 1.98, zb], [(x0 + x1) / 2, 1.88, zb], [x0, 1.98, zb], new Color(col));
  }
  // A darker hem along the ground, so the cloth does not float.
  F.quad('canvas', [x + w / 2, 0.22, zb - 0.02], [x - w / 2, 0.22, zb - 0.02], [x - w / 2, 0.36, zb - 0.02], [x + w / 2, 0.36, zb - 0.02], new Color(a).multiplyScalar(0.5));
  const [name, sub] = KEEPERS[i % KEEPERS.length];
  const S = Signs.of(c);
  const ink = ['#f4efe2', '#1f2420'][i % 2];
  const ground = ['#2f4a40', '#e8dcc0', '#6a2a2a', '#f1e6c8', '#3a4f6a', '#e4ead8', '#7a5a2a', '#efe0e8'][i % 8];
  const uv = S.cell(240, 100, (g, W, H) => {
    g.fillStyle = ground;
    g.fillRect(0, 0, W, H);
    g.strokeStyle = ink;
    g.lineWidth = 3;
    g.strokeRect(6, 6, W - 12, H - 12);
    g.fillStyle = i % 2 ? '#1f2420' : '#f4efe2';
    g.textAlign = 'center';
    g.font = `600 30px ${SIGN}`;
    g.fillText(name, W / 2, 46, W - 24);
    g.font = `400 21px ${HAND}`;
    g.fillText(sub, W / 2, 78, W - 24);
  });
  S.put(c.fixed, uv, 1.9, 0.79, F.wx(x, zb + 0.01), F.y + 1.45, F.wz(x, zb + 0.01), 0);
  // Rope ties at the banner's corners.
  for (const s of [-1, 1]) F.box('timber', x + s * 0.98, 1.84, zb + 0.01, 0.05, 0.05, 0.02, 0xd8c8a0, 0);
  // Behind each stall something different: crates, a trestle, a gas bottle, a tarp.
  const back = zb + 0.45;
  const kind = i % 4;
  if (kind === 0 || kind === 2) for (let k = 0; k < 3; k++) {
    F.box('timber', x - 0.9 + k * 0.55, 0.18, back, 0.5, 0.36, 0.38, 0x9a7a52, (r() - 0.5) * 0.2, 1);
    if (k < 2) F.box('timber', x - 0.65 + k * 0.55, 0.54, back, 0.5, 0.36, 0.38, 0x8a6a48, (r() - 0.5) * 0.2, 1);
  }
  if (kind === 1) {
    F.cylinder('metal', x + 0.9, 0, back - 0.05, 0.16, 0.55, 0x2f6a9a, 10, 0.14);
    F.cylinder('metal', x + 0.9, 0.55, back - 0.05, 0.05, 0.08, 0x404040, 6);
    F.box('canvas', x - 0.5, 0.17, back, 1.2, 0.34, 0.55, 0x3a5a4a, 0.1, 1);
  }
  if (kind === 3) {
    F.box('timber', x, 0.6, back - 0.15, 1.6, 1.2, 0.05, 0x7a6048, 0.04, 0);
    F.box('canvas', x - 0.3, 0.15, back + 0.1, 1.1, 0.3, 0.4, 0x6a5a3a, -0.1, 1);
  }
  if (r() < 0.5) F.box('leaf', x + 1.1, 0.2, back, 0.4, 0.4, 0.3, 0x5a7a3a, 0.3, 1);
  // Spare stock waiting its turn: a crate or two with the stall's own goods showing on top.
  const goods = GOODS[i % GOODS.length];
  for (let k = 0; k < (kind === 1 ? 1 : 2); k++) {
    const cx = x + (kind === 3 ? 0.95 : -1.2) + k * 0.05;
    const cy = 0.16 + k * 0.32;
    const turn = (r() - 0.5) * 0.3;
    F.box('timber', cx, cy, back + 0.05, 0.5, 0.3, 0.36, 0xa07c52, turn, 1);
    for (const sx of [-0.22, 0.22]) F.box('dark', cx + sx * Math.cos(turn), cy + 0.02, back + 0.05 - sx * Math.sin(turn), 0.03, 0.22, 0.37, 0x5a4430, turn, 1);
    if (k === (kind === 1 ? 0 : 1)) F.box('leaf', cx, cy + 0.16, back + 0.05, 0.44, 0.03, 0.3, new Color(goods.colours[0]).multiplyScalar(0.85), turn, 1);
  }
  // A bucket, a folded stool or a broom against the back.
  const odd = i % 3;
  if (odd === 0) F.cylinder('metal', x + 0.35, 0, back - 0.1, 0.14, 0.3, 0x8a9096, 10, 0.17);
  else if (odd === 1) F.box('timber', x + 0.4, 0.45, zb + 0.1, 0.36, 0.9, 0.04, 0x6a5038, 0.12, 0);
  else F.box('timber', x + 0.5, 0.65, zb + 0.08, 0.035, 1.3, 0.035, 0x8a6a40, 0.2, 0);

  c.world.box('stall back', x, back, w - 0.4, 0.6, { y1: F.y + 0.7 });
}

function signBoard(c: TownBuild, F: Frame, x: number, i: number): void {
  const goods = GOODS[i % GOODS.length];
  const prices = ['3 for £2', '£4 a kilo', 'fresh today', 'local', '£1.20', 'ask inside'];
  const S = Signs.of(c);
  const uv = S.cell(256, 96, (g) => {
    g.fillStyle = '#1f2420';
    g.fillRect(0, 0, 256, 96);
    g.fillStyle = '#f4efe2';
    g.font = `500 40px ${HAND}`;
    g.textAlign = 'center';
    g.fillText(goods.name, 128, 44);
    g.font = `400 26px ${HAND}`;
    g.fillText(prices[i % prices.length], 128, 80);
  });
  S.put(c.fixed, uv, 0.8, 0.3, F.wx(x, STALL_Z - 0.75), F.y + 1.65, F.wz(x, STALL_Z - 0.75) - 0.02, Math.PI);
}

/** Round bistro tables, chairs facing them, parasols, a glazed kiosk that serves them. */
function terrace(c: TownBuild, F: Frame, r: () => number): void {
  const iron = 0x1c1e20;
  for (const [i, t] of TERRACE_TABLES.entries()) {
    F.cylinder('stone', t.x, 0.72, t.z, 0.36, 0.035, 0xe8e2d8, 16);
    F.cylinder('metal', t.x, 0.03, t.z, 0.03, 0.7, iron, 6);
    F.cylinder('metal', t.x, 0, t.z, 0.24, 0.035, iron, 10, 0.2);
    c.world.post('table', t.x, t.z, 0.38, F.y + 0.75);
    for (const side of [-1, 1]) chair(c, F, t.x + side * CHAIR_GAP, t.z, side < 0 ? Math.PI / 2 : -Math.PI / 2);
    // A cup and a glass on some.
    if (r() < 0.6) F.cylinder('chrome', t.x + 0.12, 0.755, t.z + 0.05, 0.04, 0.07, 0xf4f4f0, 8);
    // Parasols over every other table.
    if (i % 2 === 0 || i === 5) parasol(F, t.x, t.z, [0xefe7d6, 0x2f5d50, 0xb8423a][i % 3]);
  }
  // The kiosk: a little glazed pavilion with a serving hatch to the terrace.
  const K = new Frame(F.batch, 52.2, F.y, 20.2, -Math.PI / 2);
  K.box('timber', 0, 0.05, 0, 3.6, 0.1, 2.6, 0x4a3a2a, 0, 1);
  for (const [px, pz] of [[-1.7, 1.2], [1.7, 1.2], [-1.7, -1.2], [1.7, -1.2]]) K.box('paint', px, 1.35, pz, 0.12, 2.6, 0.12, 0x2f4a40, 0);
  K.box('paint', 0, 0.5, 1.24, 3.4, 0.9, 0.06, 0x2f4a40, 0);
  K.quad('glassA', [-1.65, 0.95, 1.21], [1.65, 0.95, 1.21], [1.65, 2.45, 1.21], [-1.65, 2.45, 1.21], [0.37, 0.5, 0.33], [[0.85, 0.95], [4.15, 0.95], [4.15, 2.45], [0.85, 2.45]]);
  for (const s of [-1, 1]) K.box('paint', s * 1.24, 1.35, 0, 0.06, 2.6, 2.4, 0x2f4a40, 0);
  K.box('paint', 0, 1.35, -1.24, 3.4, 2.6, 0.06, 0x2f4a40, 0);
  K.box('slate', 0, 2.75, 0, 4.0, 0.16, 3.0, 0x6a6f74, 0);
  K.box('neon', 0, 2.95, 1.25, 2.2, 0.3, 0.04, new Color(1.0, 0.85, 0.6), 0);
  K.box('timber', 0, 1.0, 1.45, 3.2, 0.05, 0.35, 0x7a5a3a, 0);
  c.world.box('kiosk', 52.2, 20.2, 2.7, 3.7, { y1: F.y + 3, camera: true });
  const S = Signs.of(c);
  const uv = S.cell(512, 64, (g) => {
    g.fillStyle = '#2f4a40';
    g.fillRect(0, 0, 512, 64);
    g.fillStyle = '#f4ead0';
    g.font = `600 40px ${SIGN}`;
    g.textAlign = 'center';
    g.fillText('THE GULL  ·  coffee & cake', 256, 46);
  });
  S.put(c.fixed, uv, 2.1, 0.26, K.wx(0, 1.28), F.y + 2.95, K.wz(0, 1.28), K.yaw);
  c.lamps.push({ at: new Vector3(K.wx(0, 2), F.y + 2.4, K.wz(0, 2)), color: 0xffd4a0, power: 4, reach: 7 });
}

/** A café chair whose sitter faces `yaw`, seat centre at (x, z). */
function chair(c: TownBuild, F: Frame, x: number, z: number, yaw: number): void {
  const fx = Math.sin(yaw);
  const fz = Math.cos(yaw);
  const rx = -fz;
  const rz = fx;
  F.box('timber', x, 0.45, z, 0.42, 0.03, 0.42, 0x9a7a4a, yaw);
  for (const [u, v] of [[-0.18, -0.18], [0.18, -0.18], [-0.18, 0.18], [0.18, 0.18]]) F.box('metal', x + rx * u + fx * v, 0.22, z + rz * u + fz * v, 0.025, 0.45, 0.025, 0x1c1e20, yaw);
  for (const u of [-0.18, 0.18]) F.box('metal', x + rx * u - fx * 0.2, 0.68, z + rz * u - fz * 0.2, 0.025, 0.46, 0.025, 0x1c1e20, yaw);
  for (let k = 0; k < 3; k++) F.box('timber', x - fx * 0.2, 0.62 + k * 0.12, z - fz * 0.2, 0.4, 0.05, 0.02, 0x9a7a4a, yaw);
  c.world.post('chair', x, z, 0.24, F.y + 0.9);
}

function parasol(F: Frame, x: number, z: number, colour: number): void {
  F.cylinder('metal', x, 0.75, z, 0.022, 1.7, 0xdddad2, 6);
  const n = 8;
  const top = 2.75;
  const rim = 2.28;
  const R = 1.35;
  for (let k = 0; k < n; k++) {
    const a0 = (k / n) * Math.PI * 2;
    const a1 = ((k + 1) / n) * Math.PI * 2;
    const p0: [number, number, number] = [x + Math.sin(a0) * R, rim, z + Math.cos(a0) * R];
    const p1: [number, number, number] = [x + Math.sin(a1) * R, rim, z + Math.cos(a1) * R];
    F.tri('canvas', p0, p1, [x, top, z], colour);
    F.tri('canvas', p1, p0, [x, top - 0.02, z], new Color(colour).multiplyScalar(0.6));
    F.quad('canvas', [p0[0], rim - 0.18, p0[2]], [p1[0], rim - 0.18, p1[2]], p1, p0, colour);
  }
}

/** The street piano, painted by somebody's school, with its bench. */
function piano(c: TownBuild, F: Frame): void {
  const { x, z, benchZ } = PIANO;
  const body = 0x2a6a6a;
  F.box('paint', x, 0.66, z, 1.5, 1.24, 0.6, body, 0, 1);
  F.box('paint', x, 1.3, z - 0.02, 1.56, 0.05, 0.66, 0x1f5050, 0);
  // Keyboard shelf and keys facing south.
  F.box('paint', x, 0.72, z + 0.42, 1.42, 0.06, 0.26, body, 0);
  F.box('stone', x, 0.765, z + 0.43, 1.24, 0.025, 0.16, 0xf2eee4, 0);
  for (let k = 0; k < 36; k++) {
    const oct = k % 7;
    if (oct === 2 || oct === 6) continue;
    F.box('dark', x - 0.6 + k * (1.2 / 36) + 0.017, 0.79, z + 0.4, 0.014, 0.025, 0.09, 0x111111, 0);
  }
  F.box('paint', x, 0.95, z + 0.31, 1.42, 0.32, 0.03, 0x1f5050, 0);
  // Flowers painted on its front.
  const flower = [0xf0d040, 0xe85a6a, 0xf4f0e8];
  for (let k = 0; k < 9; k++) F.cylinder('paint', x - 0.6 + k * 0.15, 0.25 + (k % 3) * 0.13, z + 0.305, 0.045, 0.004, flower[k % 3], 6);
  F.box('paint', x, 0.08, z + 0.15, 1.5, 0.12, 0.25, 0x1f5050, 0);
  // Its back, seen from the square: a framed panel, two braces, a stencilled name.
  F.box('paint', x, 0.7, z - 0.31, 1.36, 1.0, 0.03, 0x245e5e, 0, 1);
  for (const dx of [-0.42, 0.42]) F.box('timber', x + dx, 0.66, z - 0.335, 0.09, 1.1, 0.03, 0x6a4a2a, 0, 1);
  F.box('timber', x, 0.3, z - 0.335, 1.3, 0.08, 0.03, 0x6a4a2a, 0, 1);
  for (let k = 0; k < 7; k++) F.box('paint', x - 0.5 + k * 0.17, 0.98 + (k % 2) * 0.12, z - 0.352, 0.08, 0.08, 0.01, flower[k % 3], 0, 1);
  // Bench.
  F.box('timber', x, 0.46, benchZ, 0.9, 0.05, 0.36, 0x5a3a2a, 0);
  for (const dx of [-0.38, 0.38]) for (const dz of [-0.14, 0.14]) F.box('metal', x + dx, 0.22, benchZ + dz, 0.04, 0.44, 0.04, 0x1a1a1a, 0);
  c.world.box('piano', x, z, 1.56, 0.66, { y1: F.y + 1.3 });
  c.world.box('piano bench', x, benchZ, 0.9, 0.36, { y1: F.y + 0.5 });
  const S = Signs.of(c);
  const uv = S.cell(256, 96, (g) => {
    g.fillStyle = '#f4efe2';
    g.fillRect(0, 0, 256, 96);
    g.fillStyle = '#1f5050';
    g.font = `600 44px ${HAND}`;
    g.textAlign = 'center';
    g.fillText('Play me', 128, 50);
    g.font = `400 22px ${HAND}`;
    g.fillText("I'm yours till October", 128, 84);
  });
  S.put(c.fixed, uv, 0.42, 0.16, x + 0.4, F.y + 1.12, z + 0.335, 0);
}

/** A notice board with a little roof, papers pinned all over it. */
function noticeBoard(c: TownBuild, F: Frame): void {
  const x = SPOTS.noticeBoard.x - 1.25;
  const z = SPOTS.noticeBoard.z;
  const B = new Frame(F.batch, x, F.y, z, Math.PI / 2);
  for (const s of [-0.85, 0.85]) B.box('timber', s, 1.05, 0, 0.1, 2.1, 0.1, 0x3a2e22, 0);
  B.box('timber', 0, 1.45, -0.02, 1.7, 1.1, 0.06, 0x4a3828, 0);
  B.box('dark', 0, 1.45, 0.015, 1.56, 0.96, 0.02, 0x8a6a48, 0);
  B.box('slate', 0, 2.12, -0.02, 1.95, 0.06, 0.5, 0x6a6f74, 0);
  const S = Signs.of(c);
  const uv = S.cell(512, 320, (g) => {
    g.fillStyle = '#8a6a48';
    g.fillRect(0, 0, 512, 320);
    const papers: [number, number, number, number, string, string, string][] = [
      [14, 12, 150, 120, '#f4f0e4', 'LOST CAT', 'Ginger, answers to\nBiscuit. Mill Lane'],
      [176, 8, 160, 104, '#f2e2a0', 'Choir', 'Thursdays 7pm\nchurch hall, all welcome'],
      [348, 16, 150, 140, '#e4eef4', 'Lighthouse walk', 'Sunday 10am from\nthe quay. Bring boots'],
      [20, 146, 140, 160, '#f4d8d0', 'Room to let', 'Quiet, sea view\nask at the bakery'],
      [172, 124, 168, 112, '#ffffff', 'Ferry times', 'Winter timetable\nfrom 1 November'],
      [352, 168, 146, 138, '#e8f0d8', 'Piano lessons', 'Beginners, any age\nphone Ruth'],
      [178, 246, 160, 66, '#f4f0e4', 'Found: one glove', 'on the pier'],
    ];
    for (const [px, py, w, h, bg, title, body] of papers) {
      g.save();
      g.translate(px + w / 2, py + h / 2);
      g.rotate(((px * 7 + py) % 9 - 4) * 0.012);
      g.fillStyle = 'rgba(0,0,0,0.25)';
      g.fillRect(-w / 2 + 3, -h / 2 + 4, w, h);
      g.fillStyle = bg;
      g.fillRect(-w / 2, -h / 2, w, h);
      g.fillStyle = '#c0392b';
      g.beginPath(); g.arc(0, -h / 2 + 8, 4, 0, 7); g.fill();
      g.fillStyle = '#222';
      g.textAlign = 'center';
      g.font = `700 22px ${SIGN}`;
      g.fillText(title, 0, -h / 2 + 34);
      g.font = `400 16px ${HAND}`;
      body.split('\n').forEach((line, i) => g.fillText(line, 0, -h / 2 + 60 + i * 20));
      if (title === 'Room to let' || title === 'Piano lessons') for (let k = 0; k < 6; k++) { g.fillStyle = bg; g.fillRect(-w / 2 + 4 + k * (w - 8) / 6, h / 2 - 22, (w - 8) / 6 - 3, 22); g.strokeStyle = '#999'; g.strokeRect(-w / 2 + 4 + k * (w - 8) / 6, h / 2 - 22, (w - 8) / 6 - 3, 22); }
      g.restore();
    }
  });
  S.put(c.fixed, uv, 1.52, 0.95, B.wx(0, 0.03), F.y + 1.45, B.wz(0, 0.03), B.yaw);
  c.world.box('notice board', x, z, 0.3, 1.9, { y1: F.y + 2.2, camera: false });
}

/** The bandstand in the park: an iron octagon on a stone plinth, steps facing the path. */
export function bandstand(c: TownBuild, batch: Batch): void {
  const x = SPOTS.bandstand.x;
  const z = SPOTS.bandstand.z + 4.2;
  const F = new Frame(batch, 0, groundAt(x, z), 0, 0);
  const R = 3.2;
  const n = 8;
  F.cylinder('stone', x, -0.2, z, R + 0.1, 0.8, 0xcfc6b4, n, R + 0.05);
  F.cylinder('timber', x, 0.6, z, R - 0.05, 0.02, 0x8a6a4a, n);
  for (let k = 0; k < 3; k++) F.box('stone', x, 0.1 + k * 0.17, z - R - 0.55 + k * 0.3, 1.8, 0.2, 0.5, 0xcfc6b4, 0, 1);
  const iron = 0x2a3a34;
  for (let k = 0; k < n; k++) {
    const a = (k / n) * Math.PI * 2 + Math.PI / n;
    const px = x + Math.sin(a) * (R - 0.25);
    const pz = z + Math.cos(a) * (R - 0.25);
    F.cylinder('metal', px, 0.6, pz, 0.06, 2.6, iron, 8);
    // Railings between the columns, open toward the steps.
    const b = ((k + 1) / n) * Math.PI * 2 + Math.PI / n;
    const qx = x + Math.sin(b) * (R - 0.25);
    const qz = z + Math.cos(b) * (R - 0.25);
    const mid = (a + b) / 2;
    if (Math.abs(Math.cos(mid) + 1) < 0.1) continue;
    const len = Math.hypot(qx - px, qz - pz);
    F.box('metal', (px + qx) / 2, 1.5, (pz + qz) / 2, len, 0.05, 0.04, iron, mid + Math.PI / 2);
    F.box('metal', (px + qx) / 2, 0.75, (pz + qz) / 2, len, 0.04, 0.04, iron, mid + Math.PI / 2);
    for (let q = 1; q < 8; q++) F.box('metal', px + (qx - px) * q / 8, 1.12, pz + (qz - pz) * q / 8, 0.02, 0.74, 0.02, iron, 0);
  }
  // A frieze and an ogee roof with a finial.
  F.cylinder('paint', x, 3.2, z, R + 0.05, 0.35, 0xe8e2d4, n);
  // Painted, weathered sheet: a shiny metal roof caught the moon on one flat facet and glared.
  F.cylinder('dark', x, 3.55, z, R + 0.35, 1.0, 0x3f6a5a, n, 1.6);
  F.cylinder('dark', x, 4.55, z, 1.6, 0.9, 0x3f6a5a, n, 0.2);
  F.cylinder('chrome', x, 5.45, z, 0.06, 0.6, 0xc8a050, 6, 0.01);
  c.world.post('bandstand', x, z, R + 0.15, F.y + 4);
}

/** Every bench in the seat list, a bin beside some. */
export function benches(c: TownBuild, batch: Batch): void {
  for (const b of BENCHES) {
    if (b.id === 'court-1') continue;
    const F = new Frame(batch, 0, groundAt(b.x, b.z), 0, 0);
    benchAt(c, F, b.x, b.z, b.yaw, b.id.startsWith('prom') ? 0x1f3a4a : 0x2f4a3c);
    if (b.id.startsWith('prom') && b.x % 2 === 0) bin(c, F, b.x + 1.4, b.z - 0.4);
  }
}

