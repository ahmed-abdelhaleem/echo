import { Color, CylinderGeometry, TorusGeometry, Vector3 } from 'three';
import type { OpenBuild } from '../../open/build';
import { grove, plantTrunk, type Grove, type PlantKind, type PlantSpot } from '../../open/plants';
import type { HouseSpec } from './houses';
import { hashed, meltedBlock, vary, type Mason } from './mason';
import type { Palette } from './materials';
import {
  BASINS, BERM, BLOCKS, DITCH, LAKE, POOL_LIST, ROAD_RECTS, SHALI, SLUICES, SPOTS, SPRING, TRACKS, ground, inLake, onFatnas, shaliMass,
} from './plan';
import { nearChannel } from './land';

/**
 * The palm and olive gardens: thick groves south of the town to the edge of the sand, Grandfather's
 * garden with its basins, ditch and sluice boards, Hagg Idris's wall over the channel, Abu Bakr's
 * gate, palm-frond fences, palms dying in white salt at the east edge, palms round the spring
 * and on Fatnas, a few in the town's yards. Trunks are solid.
 */

const PALM_LOG = 0x6e5a43;
const FROND_DRY = 0xb49a6a;
const MUD = 0xa48a6a;

export interface Garden { trees: Grove; spots: PlantSpot[] }

export function garden(b: OpenBuild, p: Palette, m: Mason, houses: readonly HouseSpec[]): Garden {
  const r = hashed(777);
  const spots: PlantSpot[] = [];
  const clear = (x: number, z: number, room: number): boolean => {
    for (const q of ROAD_RECTS) if (x > q.x0 - room && x < q.x1 + room && z > q.z0 - room && z < q.z1 + room) return false;
    for (const h of houses) {
      const dx = x - h.x;
      const dz = z - h.z;
      const c = Math.cos(h.yaw);
      const s = Math.sin(h.yaw);
      const lx = c * dx - s * dz;
      const lz = s * dx + c * dz;
      if (Math.abs(lx) < h.w / 2 + room && Math.abs(lz) < h.d / 2 + room) return false;
    }
    if (Math.abs(x - TRACKS.garden.points[0].x) < 3.6 + room && z > 0 && z < 130) return false;
    if (nearChannel(x, z, 1.3 + room)) return false;
    if (Math.abs(z - DITCH.z) < 1.2 + room && x > DITCH.x0 - 1 && x < DITCH.x1 + 1) return false;
    if (Math.hypot(x - SPRING.x, z - SPRING.z) < SPRING.r + 2.5 + room) return false;
    if (Math.abs(z - 30) < 3 + room && x < -60 && x > -146) return false;
    if (shaliMass(x, z) > 0) return false;
    if (inLake(x, z)) return false;
    for (const q of POOL_LIST) if (x > q.x0 - 4 && x < q.x1 + 4 && z > q.z0 - 4 && z < q.z1 + 4) return false;
    // Named places stay open.
    for (const s of [SPOTS.trestle, SPOTS.gardenGate, SPOTS.abuBakrGate, SPOTS.channelBank, SPOTS.sluice, SPOTS.donkeyGarden, SPOTS.duneGate, SPOTS.hamzaCart, SPOTS.hamzaCorner]) if (Math.hypot(x - s.x, z - s.z) < 3.2 + room) return false;
    return true;
  };
  const add = (kind: PlantKind, x: number, z: number, scale: number, posts = true): void => {
    if (!clear(x, z, kind === 'olive' ? 1.2 : 0.6)) return;
    const seed = Math.floor(r() * 1e6);
    spots.push({ kind, x, y: ground(x, z) - 0.05, z, scale, seed });
    if (posts) b.world.post(`tree-${kind}`, x, z, plantTrunk(kind, scale) + 0.05, 3);
  };

  // The big groves: date palms on a loose grid, olives among them in rows, some young palms.
  const groves = [BLOCKS.groveWest, BLOCKS.groveSouthWest, BLOCKS.groveEast];
  for (const g of groves) {
    for (let z = g.z0 + 2; z < g.z1 - 1; z += 5.6) {
      for (let x = g.x0 + 2; x < g.x1 - 1; x += 5.6) {
        const jx = x + (r() - 0.5) * 3.2;
        const jz = z + (r() - 0.5) * 3.2;
        const k = r();
        if (k < 0.68) add('date-palm', jx, jz, 0.7 + r() * 0.5);
        else if (k < 0.82) add('olive', jx, jz, 0.7 + r() * 0.4);
        else if (k < 0.9) add('date-palm', jx, jz, 0.35 + r() * 0.2);
      }
    }
  }
  // Grandfather's garden: palms in the basins, olives along the south, the trestle's clearing open.
  for (const bs of BASINS) {
    const cx = (bs.x0 + bs.x1) / 2;
    const cz = (bs.z0 + bs.z1) / 2;
    for (let i = 0; i < 3; i++) add('date-palm', cx + (i - 1) * 2.6 + (r() - 0.5), cz + (r() - 0.5) * 3, 0.75 + r() * 0.35);
  }
  const gg = BLOCKS.geddiGarden;
  for (let x = gg.x0 + 3; x < gg.x1 - 2; x += 6) add('olive', x + (r() - 0.5) * 2, 63 + (r() - 0.5) * 2, 0.8 + r() * 0.3);
  for (let x = gg.x0 + 4; x < gg.x1 - 3; x += 7) if (Math.abs(x - SPOTS.trestle.x) > 6) add('date-palm', x, 52 + (r() - 0.5) * 3, 0.8 + r() * 0.4);
  const ab = BLOCKS.abuBakrGarden;
  for (let z = ab.z0 + 3; z < ab.z1 - 2; z += 5.5) for (let x = ab.x0 + 4; x < ab.x1 - 2; x += 6) add(r() < 0.75 ? 'date-palm' : 'olive', x + (r() - 0.5) * 2, z + (r() - 0.5) * 2, 0.7 + r() * 0.5);
  const ig = BLOCKS.idrisGarden;
  for (let z = ig.z0 + 3; z < ig.z1 - 2; z += 6) for (let x = ig.x0 + 3; x < ig.x1 - 2; x += 6) add(r() < 0.6 ? 'olive' : 'date-palm', x + (r() - 0.5) * 2, z + (r() - 0.5) * 2, 0.7 + r() * 0.5);
  // Round the spring, and doum palms by it.
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2 + 0.3;
    const rr = SPRING.r + 4 + r() * 4;
    add(i % 3 === 0 ? 'doum-palm' : 'date-palm', SPRING.x + Math.cos(a) * rr, SPRING.z + Math.sin(a) * rr, 0.8 + r() * 0.4);
  }
  // Fatnas: palms crowded on the islet.
  for (let i = 0; i < 26; i++) {
    const a = r() * Math.PI * 2;
    const rr = Math.sqrt(r()) * (LAKE.fatnas.r - 3);
    const x = LAKE.fatnas.x + Math.cos(a) * rr;
    const z = LAKE.fatnas.z + Math.sin(a) * rr;
    if (Math.hypot(x - SPOTS.fatnasView.x, z - SPOTS.fatnasView.z) < 4) continue;
    if (onFatnas(x, z)) add('date-palm', x, z, 0.7 + r() * 0.5);
  }
  // Palms in the town: in yards and by the square.
  for (const [x, z] of [[67, -14.5], [-20, -40], [26, -40], [-40, -30], [45, -30], [-48, -50], [48, -48], [90, -30], [130, -32], [-10, -22], [14, -24], [0.6, -29.6], [3.6, -27.6], [1.2, -26.2]] as const) add('date-palm', x, z, 0.7 + r() * 0.3);
  // Along the causeway, a few on the lake side.
  for (let x = -70; x > -104; x -= 7) { add('date-palm', x, 36 + r() * 2, 0.6 + r() * 0.4); add('date-palm', x - 3, 24 - r() * 2, 0.6 + r() * 0.4); }
  // Tamarisk-like scrub and palms where the town meets the desert to the north.
  for (let x = -55; x < 55; x += 9) add('olive', x + r() * 3, -146 - r() * 8, 0.5 + r() * 0.3, false);

  const trees = grove(spots, b.own, { near: 34, band: 6, variants: 3 });
  b.scene.add(trees.object);

  dyingPalms(b, p, m);
  walls(b, p, m);
  structures(b, p, m);
  return { trees, spots };
}

/** At the garden's east edge palms stand dead or yellowing in white salt (egypt.md B4): scenery, true and unclichéd. */
function dyingPalms(b: OpenBuild, p: Palette, m: Mason): void {
  const r = hashed(1561);
  for (let i = 0; i < 9; i++) {
    const x = SPOTS.saltEdgePalms.x - 3 + r() * 12;
    const z = SPOTS.saltEdgePalms.z - 10 + r() * 22;
    const h = 5 + r() * 6;
    const lean = (r() - 0.5) * 0.25;
    const top = new Vector3(x + Math.sin(lean) * h, h, z + (r() - 0.5) * 0.6);
    m.log(p.palmWood, vary(0x8a7a66, r, 0.1), new Vector3(x, -0.2, z), top, 0.22, 7);
    // Broken grey fronds hanging, a few still yellow-green.
    const n = i % 3 === 0 ? 0 : 4 + Math.floor(r() * 5);
    for (let k = 0; k < n; k++) {
      const a = r() * Math.PI * 2;
      const len = 1.6 + r() * 1.8;
      const end = new Vector3(top.x + Math.cos(a) * len * 0.7, top.y - len * (0.5 + r() * 0.4), top.z + Math.sin(a) * len * 0.7);
      m.log(p.frond, k < 2 && i % 2 ? 0xa8a050 : vary(0x9a8e78, r, 0.1), top, end, 0.06, 4);
    }
    b.world.post('dead-palm', x, z, 0.3, 3);
  }
  // Salt crust pans between them.
  for (let i = 0; i < 14; i++) {
    const x = SPOTS.saltEdgePalms.x - 6 + r() * 16;
    const z = SPOTS.saltEdgePalms.z - 14 + r() * 28;
    // Ragged patches, not sheets: a low many-sided pan with two or three smaller ones run into its edge.
    const w = 0.8 + r() * 1.5;
    const d = 0.6 + r() * 1.2;
    const turn = r() * 3;
    m.put(p.salt, new CylinderGeometry(1, 1.12, 0.035, 5 + Math.floor(r() * 4)), 0xe9e5da, x, 0.012, z, turn, { cast: false, scale: new Vector3(w, 1, d) });
    for (let k = 0; k < 3; k++) {
      const a = r() * Math.PI * 2;
      const q = 0.35 + r() * 0.45;
      m.put(p.salt, new CylinderGeometry(1, 1.15, 0.03, 5 + Math.floor(r() * 3)), 0xdedacd, x + Math.cos(a) * w * 0.9, 0.01, z + Math.sin(a) * d * 0.9, r() * 3, { cast: false, scale: new Vector3(w * q, 1, d * q * 1.2) });
    }
  }
}

/** Garden walls of mud and palm-frond fences; Idris's wall 1.1 m high over the channel; the gates. */
function walls(b: OpenBuild, p: Palette, m: Mason): void {
  const r = hashed(303);
  const mudWall = (x0: number, z0: number, x1: number, z1: number, h: number, gaps: [number, number][] = []): void => {
    const len = Math.hypot(x1 - x0, z1 - z0);
    const yaw = Math.atan2(x1 - x0, z1 - z0);
    const n = Math.max(1, Math.round(len / 3));
    for (let i = 0; i < n; i++) {
      const a = i / n;
      const c = (i + 1) / n;
      const s0 = a * len;
      const s1 = c * len;
      if (gaps.some(([g0, g1]) => s1 > g0 && s0 < g1)) continue;
      const mx = x0 + (x1 - x0) * (a + c) / 2;
      const mz = z0 + (z1 - z0) * (a + c) / 2;
      m.put(p.kershef, meltedBlock(0.45, h, len / n + 0.15, 0.35, mx * 0.7 + mz, 0.5), vary(MUD, r, 0.06), mx, 0, mz, yaw);
      b.world.box('garden-wall', mx, mz, 0.45, len / n + 0.1, { yaw, y1: h, camera: h > 1.5 });
    }
  };
  const fence = (x0: number, z0: number, x1: number, z1: number, gaps: [number, number][] = []): void => {
    const len = Math.hypot(x1 - x0, z1 - z0);
    const yaw = Math.atan2(x1 - x0, z1 - z0);
    for (let s = 0; s < len; s += 0.2) {
      if (gaps.some(([g0, g1]) => s > g0 && s < g1)) continue;
      const x = x0 + (x1 - x0) * (s / len);
      const z = z0 + (z1 - z0) * (s / len);
      m.box(p.frond, vary(FROND_DRY, r, 0.14), x, 0.9, z, 0.09, 1.8 + r() * 0.5, 0.22, yaw, { roll: (r() - 0.5) * 0.15 });
    }
    const n = Math.max(1, Math.round(len / 4));
    for (let i = 0; i < n; i++) {
      const a = (i + 0.5) / n;
      const s0 = a * len;
      if (gaps.some(([g0, g1]) => s0 > g0 - 2 && s0 < g1 + 2)) continue;
      b.world.box('frond-fence', x0 + (x1 - x0) * a, z0 + (z1 - z0) * a, 0.2, len / n + 0.05, { yaw, y1: 2, camera: true });
    }
  };
  // Grandfather's garden: mud wall along the track side with the gate at (100, 42) and the sluice board in it at (104, 34); frond fence north and east.
  mudWall(103.6, 30, 103.6, 68.5, 1.3, [[10, 14.6], [3.2, 4.8]]);
  fence(103.6, 29.6, 150, 29.6, []);
  fence(150.2, 29.6, 150.2, 68.5, [[12, 16]]);
  mudWall(103.6, 68.8, 150, 68.8, 1.0, [[20, 24]]);
  // Abu Bakr's garden: mud wall on the track side with his gate at (100, 84).
  mudWall(103.6, 69.2, 103.6, 90, 1.4, [[13.4, 16.4]]);
  fence(103.6, 90.4, 150, 90.4, [[14, 35]]);
  // Hagg Idris: his wall over the channel, 1.1 m, the length of his garden's north side.
  mudWall(66, 31.4, 97.4, 31.4, 1.1, []);
  fence(97.6, 31.6, 97.6, 66, [[16, 20]]);
  fence(66, 66.2, 97.4, 66.2, []);
  // The gates: palm-trunk posts and a palm-plank leaf, open.
  for (const [gz, w] of [[SPOTS.gardenGate.z, 1.6], [SPOTS.abuBakrGate.z, 1.4]] as const) {
    for (const s of [-1, 1]) m.log(p.palmWood, PALM_LOG, new Vector3(103.6, 0, gz + s * (w / 2 + 0.15)), new Vector3(103.6, 2.1, gz + s * (w / 2 + 0.15)), 0.14, 7);
    m.log(p.palmWood, PALM_LOG, new Vector3(103.6, 2.15, gz - w / 2 - 0.4), new Vector3(103.6, 2.15, gz + w / 2 + 0.4), 0.12, 6);
    for (let i = 0; i < 5; i++) m.box(p.palmWood, vary(PALM_LOG, r, 0.12), 104.2 + (i * w) / 5 * 0.15, 0.95, gz - w / 2 - 0.05 - i * 0.02, 0.06, 1.8, w / 5 - 0.02, 0.9 + (r() - 0.5) * 0.05);
  }
  // Berms round the basins: low rounded earth.
  for (const bs of BASINS) {
    const sides: [number, number, number, number][] = [[bs.x0, bs.z0, bs.x1, bs.z0], [bs.x0, bs.z1, bs.x1, bs.z1], [bs.x0, bs.z0, bs.x0, bs.z1], [bs.x1, bs.z0, bs.x1, bs.z1]];
    for (const [x0, z0, x1, z1] of sides) {
      const len = Math.hypot(x1 - x0, z1 - z0) + BERM.width;
      const yaw = Math.atan2(x1 - x0, z1 - z0);
      m.put(p.kershef, meltedBlock(BERM.width, BERM.height + 0.05, len, 0.9, x0 + z0, 0.35), new Color(0x5f4b36), (x0 + x1) / 2, -0.05, (z0 + z1) / 2, yaw);
    }
  }
}

/** The trestle, the sluice boards, the donkey's post, a garden hut, a water jar; the bicycle rack's shade. */
function structures(b: OpenBuild, p: Palette, m: Mason): void {
  const r = hashed(919);
  // The trestle (112, 58): a palm-wood table at hand height for twisting rope, standing, with fibre on it.
  const t = SPOTS.trestle;
  m.box(p.wood, 0x7a5c3e, t.x, 0.92, t.z, 2.4, 0.08, 0.8);
  for (const [a, c] of [[-1.05, -0.3], [1.05, -0.3], [-1.05, 0.3], [1.05, 0.3]]) m.box(p.palmWood, PALM_LOG, t.x + a, 0.45, t.z + c, 0.1, 0.9, 0.1);
  // Palm fibre waiting to be twisted: three loose hanks of thin pale strands, each a little fanned out, and a coil of finished rope.
  for (let h = 0; h < 3; h++) {
    const hx = t.x - 0.25 + h * 0.36 + (r() - 0.5) * 0.08;
    const hz = t.z - 0.12 + (r() - 0.5) * 0.2;
    const lay = (r() - 0.5) * 0.5;
    for (let i = 0; i < 7; i++) {
      const off = (i - 3) * 0.016;
      m.put(p.frond, new CylinderGeometry(0.008, 0.011, 0.62 + r() * 0.2, 4).rotateZ(Math.PI / 2), vary(0xcdb489, r, 0.1), hx + (r() - 0.5) * 0.05, 0.972 + (i % 2) * 0.012, hz + off, lay + (i - 3) * 0.035, { cast: false });
    }
  }
  for (let i = 0; i < 3; i++) m.put(p.frond, new TorusGeometry(0.15 - i * 0.012, 0.022, 5, 14).rotateX(Math.PI / 2), vary(0xa98a5c, r, 0.06), t.x + 0.86, 0.985 + i * 0.04, t.z + 0.05, i * 0.7);
  b.world.box('trestle', t.x, t.z, 2.4, 0.8, { y1: 0.96 });
  // A shade of fronds over the trestle on four palm poles.
  for (const [a, c] of [[-2, -1.8], [2, -1.8], [-2, 1.8], [2, 1.8]]) {
    m.log(p.palmWood, PALM_LOG, new Vector3(t.x + a, 0, t.z + c), new Vector3(t.x + a, 2.6, t.z + c), 0.09, 6);
    b.world.post('trestle-pole', t.x + a, t.z + c, 0.12, 2.6);
  }
  m.box(p.frond, FROND_DRY, t.x, 2.65, t.z, 4.6, 0.08, 4.2);
  // Sluice boards: a palm plank in a slot of the knee-high wall, a hand-hold on top.
  for (const s of SLUICES) {
    // The plank itself is the stories' (it lifts): only its slot is built here.
    if (s.id === 'sluice') {
      // The sluice: a knee-high stretch of the garden wall, thin enough to reach over, the plank standing in it.
      m.put(p.kershef, meltedBlock(0.34, 0.5, 1.4, 0.5, 31, 0.3), MUD, 103.6, 0, s.z, 0);
      b.world.box('sluice-wall', 103.6, s.z, 0.34, 1.4, { y1: 0.5 });
      continue;
    }
    // A board in the ditch's south bank: two low mud cheeks it slides between.
    for (const side of [-1, 1]) m.put(p.kershef, meltedBlock(0.2, 0.26, 0.4, 0.6, s.x + side, 0.2), MUD, s.x + side * 0.47, -0.04, s.z + 0.06, 0);
  }
  // The donkey's post and trough by the garden's north wall.
  const d = SPOTS.donkeyGarden;
  m.log(p.palmWood, PALM_LOG, new Vector3(d.x - 1.2, 0, d.z - 1.4), new Vector3(d.x - 1.2, 1.3, d.z - 1.4), 0.1, 6);
  m.box(p.stone, 0x9a8a74, d.x + 1.4, 0.2, d.z - 1.2, 1.2, 0.4, 0.5);
  b.world.post('donkey-post', d.x - 1.2, d.z - 1.4, 0.12, 1.3);
  // A garden hut of mud and fronds in the north-east corner, door dark.
  m.put(p.kershef, meltedBlock(3.6, 2.4, 3, 0.5, 5, 0.5), vary(MUD, r, 0.05), 144, 0, 34.5, 0);
  m.box(p.frond, FROND_DRY, 144, 2.5, 34.5, 4, 0.12, 3.4);
  m.box(p.dark, 0x1a140f, 144, 0.95, 36.02, 0.9, 1.8, 0.1);
  b.world.box('garden-hut', 144, 34.5, 3.6, 3, { y1: 2.4, camera: true });
  // A clay water jar on a stand by the gate.
  m.put(p.kershef, new CylinderGeometry(0.22, 0.3, 0.7, 10), 0x9a6a4a, 105.2, 0.55, 44.6);
  // The bicycle rack's palm-frond shade by the square.
  const k = SPOTS.bikeRack;
  for (const [a, c] of [[-1.5, -0.8], [1.5, -0.8]]) m.log(p.palmWood, PALM_LOG, new Vector3(k.x + a, 0, k.z + c), new Vector3(k.x + a, 2.4, k.z + c), 0.08, 6);
  void SHALI;
}
