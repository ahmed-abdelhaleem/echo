import { Color, Vector3 } from 'three';
import type { OpenBuild } from '../../open/build';
import { house, type HouseSpec, type ShopFront, type ShopKind, type Style } from './houses';
import { hashed, meltedBlock, vary, type Mason } from './mason';
import type { Palette } from './materials';
import { BLOCKS, SHALI, SPOTS, shaliMass } from './plan';

/**
 * Where the town's houses stand: rows round the market square, along Market Road and the two
 * lanes, and an older ring of kershef houses round the foot of Shali. Omar's house and its yard.
 */

const E = Math.PI / 2;
const W = -Math.PI / 2;
const S = Math.PI;

export interface Town {
  shops: ShopFront[];
  /** Footprints of everything built, for keeping crowds and props out. */
  houses: HouseSpec[];
}

interface Row {
  /** Along the front: from a to b, fronts on the line `at` (x or z), facing `yaw`. */
  axis: 'x' | 'z'; at: number; a: number; b: number; yaw: number;
  depth: [number, number]; storeys: [number, number]; kershef: number; seed: number;
  shops?: { at: number; kind: ShopKind; w?: number }[];
  /** Gaps left open (lanes, a gate). */
  gaps?: [number, number][];
}

const ROWS: Row[] = [
  // The square, west side: fronts on x -24 looking east. The olive shop and the phone shop.
  { axis: 'z', at: -24, a: -46, b: -8.6, yaw: E, depth: [9, 11], storeys: [2, 3], kershef: 0.25, seed: 11, shops: [{ at: -30, kind: 'olives' }, { at: -18, kind: 'phone' }, { at: -40, kind: 'grocer' }] },
  // The square, north side, under Shali: the barber's, a craft shop; the gap for the path's foot.
  { axis: 'x', at: -45, a: -24, b: 3, yaw: 0, depth: [7, 8], storeys: [1, 2], kershef: 0.6, seed: 23, shops: [{ at: -8, kind: 'barber', w: 3 }, { at: -19, kind: 'crafts' }] },
  { axis: 'x', at: -45, a: 13.5, b: 30, yaw: 0, depth: [7, 8], storeys: [1, 2], kershef: 0.6, seed: 29, shops: [{ at: 22, kind: 'crafts' }] },
  // The square, east side: fronts on x 30 looking west. A tea house.
  { axis: 'z', at: 30, a: -46, b: -17.4, yaw: W, depth: [9, 11], storeys: [2, 3], kershef: 0.2, seed: 37, shops: [{ at: -26, kind: 'tea', w: 3.6 }, { at: -38, kind: 'grocer' }] },
  // Market Road, north side.
  { axis: 'x', at: -5.2, a: -56, b: -24.8, yaw: 0, depth: [8, 11], storeys: [1, 3], kershef: 0.3, seed: 41, shops: [{ at: -45, kind: 'grocer' }, { at: -32, kind: 'closed' }] },
  { axis: 'x', at: -5.2, a: 30.2, b: 57, yaw: 0, depth: [9, 12], storeys: [2, 3], kershef: 0.2, seed: 53, shops: [{ at: 36, kind: 'dates' }, { at: 49, kind: 'phone' }] },
  { axis: 'x', at: -5.2, a: 86, b: 158, yaw: 0, depth: [8, 12], storeys: [1, 3], kershef: 0.4, seed: 61, gaps: [[112, 116], [137, 140]] },
  { axis: 'x', at: -19, a: 86, b: 158, yaw: 0, depth: [7, 10], storeys: [1, 2], kershef: 0.6, seed: 67, gaps: [[112, 116]] },
  // Market Road, south side: fronts on z 5.2 looking north; the lay-by for the microbus; lanes into the palms.
  { axis: 'x', at: 5.2, a: -55, b: 7, yaw: S, depth: [8, 11], storeys: [1, 2], kershef: 0.45, seed: 71, gaps: [[-36, -32], [-14, -10]], shops: [{ at: -20, kind: 'grocer' }, { at: 0, kind: 'crafts' }] },
  { axis: 'x', at: 11.2, a: 7, b: 17, yaw: S, depth: [8, 9], storeys: [2, 2], kershef: 0, seed: 79, shops: [{ at: 12, kind: 'tea', w: 3.6 }] },
  { axis: 'x', at: 5.2, a: 17, b: 96.8, yaw: S, depth: [8, 11], storeys: [1, 3], kershef: 0.4, seed: 83, gaps: [[38, 42], [62, 66]], shops: [{ at: 26, kind: 'closed' }, { at: 52, kind: 'grocer' }] },
  { axis: 'x', at: 5.2, a: 103.2, b: 158, yaw: S, depth: [8, 11], storeys: [1, 2], kershef: 0.5, seed: 89, gaps: [[124, 128]] },
  // East Lane, west side: fronts on x 56.6 looking east.
  { axis: 'z', at: 56.6, a: -62, b: -18, yaw: E, depth: [9, 12], storeys: [1, 3], kershef: 0.4, seed: 97, gaps: [[-38, -34]] },
  // Matruh Road, east side: fronts on x -56.4 looking west.
  { axis: 'z', at: -56.4, a: -62, b: -18, yaw: W, depth: [9, 12], storeys: [1, 3], kershef: 0.4, seed: 101, gaps: [[-42, -38]] },
  // Behind the square's west row, facing a back lane.
  { axis: 'x', at: -60.5, a: -54, b: -26, yaw: S, depth: [7, 9], storeys: [1, 2], kershef: 0.7, seed: 107 },
  { axis: 'x', at: -60.5, a: 33, b: 54, yaw: S, depth: [7, 9], storeys: [1, 2], kershef: 0.7, seed: 109 },
];

export function town(b: OpenBuild, p: Palette, m: Mason): Town {
  const shops: ShopFront[] = [];
  const houses: HouseSpec[] = [];
  const r = hashed(4401);
  const lay = (s: HouseSpec): void => {
    houses.push(s);
    const shop = house(b, p, m, s);
    if (shop) shops.push(shop);
  };

  for (const row of ROWS) {
    let at = row.a;
    let n = 0;
    while (at < row.b - 4) {
      const gap = row.gaps?.find(([g0, g1]) => at + 0.1 >= g0 && at < g1);
      if (gap) { at = gap[1]; continue; }
      const nextGap = row.gaps?.find(([g0]) => g0 > at);
      const room = Math.min(row.b, nextGap ? nextGap[0] : Infinity) - at;
      if (room < 4.5) { at += room; continue; }
      let w = Math.min(room, 6 + r() * 5);
      if (room - w < 4.5) w = room;
      const shop = row.shops?.find((s) => s.at > at + 1 && s.at < at + w - 1);
      const mid = at + w / 2;
      const d = row.depth[0] + r() * (row.depth[1] - row.depth[0]);
      // Forward of the front, in world terms; the house's middle is half its depth behind.
      const fx = Math.sin(row.yaw);
      const fz = Math.cos(row.yaw);
      const x = row.axis === 'x' ? mid : row.at - fx * (d / 2);
      const z = row.axis === 'x' ? row.at - fz * (d / 2) : mid;
      const style: Style = r() < row.kershef ? 'kershef' : 'concrete';
      const storeys = row.storeys[0] + Math.floor(r() * (row.storeys[1] - row.storeys[0] + 1));
      // Offset along the front in the house's own x, which is world (cos yaw, -sin yaw).
      const lx = (v: number): number => (row.axis === 'x' ? (v - mid) * Math.cos(row.yaw) : -(v - mid) * Math.sin(row.yaw));
      lay({
        x, z, w: w - 0.06, d, yaw: row.yaw, style, storeys: style === 'kershef' ? Math.min(storeys, 2) : storeys, seed: row.seed * 100 + n,
        shop: shop ? { w: shop.w ?? 3, kind: shop.kind, at: lx(shop.at) } : undefined, lit: 0.6,
      });
      at += w;
      n++;
    }
  }

  // An older ring of kershef houses round the foot of Shali, looking out from the rock.
  for (let i = 0; i < 26; i++) {
    const a = (i / 26) * Math.PI * 2 + 0.06;
    const rr = SHALI.radius + 6 + r() * 5;
    const x = SHALI.centre.x + Math.cos(a) * rr;
    const z = SHALI.centre.z + Math.sin(a) * rr;
    // Not on the square, the lanes, nor in the other rows' way.
    if (z > -58 || z < -131 || x < -51 || x > 51) { r(); r(); continue; }
    const w = 6 + r() * 3;
    const d = 6 + r() * 2;
    lay({ x, z, w, d, yaw: Math.atan2(x - SHALI.centre.x, z - SHALI.centre.z), style: r() < 0.85 ? 'kershef' : 'concrete', storeys: 1 + Math.floor(r() * 2), seed: 9000 + i, lit: 0.5 });
  }

  // Omar's house: two storeys, the lower newer plaster and the upper kershef-coloured, door to the south at (76, -4.6).
  const h = BLOCKS.house;
  lay({ x: (h.x0 + h.x1) / 2, z: (h.z0 + h.z1) / 2, w: h.x1 - h.x0, d: h.z1 - h.z0, yaw: 0, style: 'concrete', storeys: 2, seed: 7601, door: SPOTS.homeDoor.x - (h.x0 + h.x1) / 2, lit: 0.6 });
  yard(b, p, m);
  dateShop(b, p, m, shops);
  void shaliMass;
  return { shops, houses };
}

/** The side yard: a low wall with a palm-frond fence on top to the west and north, open to the road; a date palm, a tank, a cage of pigeons. */
function yard(b: OpenBuild, p: Palette, m: Mason): void {
  const y = BLOCKS.yard;
  const r = hashed(651);
  const wallC = 0xc9b593;
  m.box(p.kershef, wallC, y.x0 - 0.2, 0.6, (y.z0 + y.z1) / 2 - 0.3, 0.4, 1.2, y.z1 - y.z0 - 0.6);
  m.box(p.kershef, wallC, (y.x0 + y.x1) / 2 + 0.25, 0.6, y.z0 - 0.2, y.x1 - y.x0 + 0.9, 1.2, 0.4);
  for (let z = y.z0; z < y.z1 - 0.8; z += 0.18) m.box(p.frond, vary(0xb49a6a, r, 0.12), y.x0 - 0.2, 1.75, z, 0.08, 1.1 + r() * 0.2, 0.2, 0, { roll: (r() - 0.5) * 0.12 });
  b.world.box('yard-west', y.x0 - 0.2, (y.z0 + y.z1) / 2 - 0.3, 0.4, y.z1 - y.z0 - 0.6, { y1: 2.2, camera: true });
  b.world.box('yard-north', (y.x0 + y.x1) / 2 + 0.25, y.z0 - 0.2, y.x1 - y.x0 + 0.9, 0.4, { y1: 1.2 });
  // Concrete floor where the Toyota stands, oil-stained.
  m.box(p.stone, 0x9e9283, (y.x0 + y.x1) / 2, -0.01, (y.z0 + y.z1) / 2, y.x1 - y.x0, 0.06, y.z1 - y.z0, 0, { cast: false });
  m.box(p.dark, 0x3a332b, 68.5, 0.025, -9.6, 1.2, 0.005, 1.8, 0.2, { cast: false });
  // A jerrycan, a spare wheel and a coil of hose against the house wall.
  m.box(p.paint, 0x2f6b3a, 71.1, 0.3, -14.6, 0.35, 0.6, 0.2);
  m.box(p.metal, 0x2a2a2a, 71.0, 0.4, -12.6, 0.25, 0.8, 0.8);
}

/** The date shop on the square's south-east corner: open to the square, its counter at hand height along x 20, crates and stacked boxes behind. */
function dateShop(b: OpenBuild, p: Palette, m: Mason, shops: ShopFront[]): void {
  const s = BLOCKS.dateShop;
  const c = new Color(0xd4c2a2);
  const H = 3.3;
  // Back and side walls, roof: a single deep room open on its west side.
  m.box(p.plaster, c, s.x1 - 0.15, H / 2, (s.z0 + s.z1) / 2, 0.3, H, s.z1 - s.z0);
  m.box(p.plaster, c, (s.x0 + s.x1) / 2, H / 2, s.z0 + 0.15, s.x1 - s.x0, H, 0.3);
  m.box(p.plaster, c, (s.x0 + s.x1) / 2, H / 2, s.z1 - 0.15, s.x1 - s.x0, H, 0.3);
  m.box(p.plaster, c, (s.x0 + s.x1) / 2, H + 0.15, (s.z0 + s.z1) / 2, s.x1 - s.x0 + 0.3, 0.3, s.z1 - s.z0 + 0.2);
  m.box(p.plaster, new Color(c).multiplyScalar(0.9), s.x0 + 0.1, H - 0.25, (s.z0 + s.z1) / 2, 0.3, 0.5, s.z1 - s.z0);
  // Upper storey of plain plaster with two windows' worth of dark.
  m.put(p.plaster, meltedBlock(s.x1 - s.x0, 3, s.z1 - s.z0, 0.05, 3, 1.2), c, (s.x0 + s.x1) / 2, H + 0.3, (s.z0 + s.z1) / 2);
  for (const z of [-14.5, -10.8]) m.box(p.dark, 0x1c1610, s.x0 - 0.01, H + 1.8, z, 0.04, 1.2, 0.9);
  m.box(p.stone, 0x8e7e68, (s.x0 + s.x1) / 2, 0.03, (s.z0 + s.z1) / 2, s.x1 - s.x0, 0.06, s.z1 - s.z0, 0, { cast: false });
  b.world.box('date-shop-back', s.x1 - 0.15, (s.z0 + s.z1) / 2, 0.3, s.z1 - s.z0, { y1: H, camera: true });
  b.world.box('date-shop-south', (s.x0 + s.x1) / 2, s.z0 + 0.15, s.x1 - s.x0, 0.3, { y1: H, camera: true });
  b.world.box('date-shop-north', (s.x0 + s.x1) / 2, s.z1 - 0.15, s.x1 - s.x0, 0.3, { y1: H, camera: true });
  shops.push({ kind: 'dates', x: s.x0, z: (s.z0 + s.z1) / 2, yaw: W, w: s.z1 - s.z0 - 0.6, depth: s.x1 - s.x0 - 0.3, seed: 2012, counter: s.x0 - SPOTS.dateCounter.x });
  void Vector3;
}
