import { ConeGeometry, CylinderGeometry, SphereGeometry, Vector3 } from 'three';
import type { OpenBuild } from '../../open/build';
import { hashed, meltedBlock, vary, type Mason } from './mason';
import type { Palette } from './materials';
import { BASINS, SPOTS, TOUR, onRoad } from './plan';

/**
 * The channel bank behind the houses and the garden edges, which were bare sand: weeds and grass
 * along both lips of the channel and at the feet of walls and fences, dry palm fronds lying about
 * and stacked against the wall, water jars on their stones, dates drying on palm mats, a low yard
 * wall and the garden wall cracked from top to foot where one walks by them. (The donkey tethered
 * on the bank is a live animal: vehicles.ts.) Everything is small and kept off the ways, the spots
 * and the tour's stands; only the jars, the mats' dates and the yard wall stop anyone.
 */

const MUD = 0xa48a6a;
const FROND_DRY = 0xb49a6a;
const CLAY = 0x9a6a4a;

/** Where the donkey stands on the bank behind the houses, tethered to its post (vehicles.ts puts it there). */
export const BANK_DONKEY = { x: 74.5, z: 25.6, yaw: Math.PI / 2 - 0.3, post: { x: 72.9, z: 25.2 } } as const;

export function banks(b: OpenBuild, p: Palette, m: Mason): void {
  const r = hashed(2929);
  const keep = [
    ...TOUR.map((t) => ({ x: t.x, z: t.z, r: 2.2 })),
    ...[SPOTS.channelBank, SPOTS.sluice, SPOTS.gardenGate, SPOTS.abuBakrGate, SPOTS.trestle, SPOTS.donkeyGarden].map((s) => ({ x: s.x, z: s.z, r: 3 })),
    { x: BANK_DONKEY.x, z: BANK_DONKEY.z, r: 2.2 },
  ];
  /** Free ground for something `room` across that stands in the way: off the roads and the channel, clear of the spots, stands and every blocker. */
  const free = (x: number, z: number, room: number): boolean => {
    if (onRoad(x, z)) return false;
    if (x > 64 && x < 103 && z > 28.1 && z < 29.9) return false;
    if (keep.some((k) => Math.hypot(x - k.x, z - k.z) < k.r + room)) return false;
    return b.world.blockers.every((q) => !q.enabled || Math.hypot(q.x - x, q.z - z) > Math.max(q.hw, q.hd) + room);
  };

  // The donkey's post, its rope, and the heap of clover it is working through.
  {
    const q = BANK_DONKEY.post;
    m.log(p.palmWood, 0x6e5a43, new Vector3(q.x, 0, q.z), new Vector3(q.x, 1.1, q.z), 0.08, 6);
    b.world.post('donkey-post', q.x, q.z, 0.1, 1.1);
    const head = new Vector3(BANK_DONKEY.x + Math.sin(BANK_DONKEY.yaw) * 0.9, 0.85, BANK_DONKEY.z + Math.cos(BANK_DONKEY.yaw) * 0.9);
    m.log(p.cloth, 0x8a7a5a, new Vector3(q.x, 0.9, q.z), head, 0.008, 4, { cast: false });
    const hx = BANK_DONKEY.x + Math.sin(BANK_DONKEY.yaw) * 1.5;
    const hz = BANK_DONKEY.z + Math.cos(BANK_DONKEY.yaw) * 1.5;
    for (let k = 0; k < 9; k++) m.put(p.goods, new SphereGeometry(0.16, 6, 4), vary(k % 3 ? 0x5a7230 : 0x8a8a40, r, 0.1), hx + (r() - 0.5) * 0.5, 0.05, hz + (r() - 0.5) * 0.5, r() * 3, { cast: false, scale: new Vector3(1.4, 0.45, 1.1) });
  }

  // ---- weeds: tufts of grass and young reeds where the water seeps, never on the channel itself.
  const tuft = (x: number, z: number, size: number, wet: number): void => {
    const n = 4 + Math.floor(r() * 5);
    for (let i = 0; i < n; i++) {
      const h = (0.16 + r() * 0.26) * size;
      const a = r() * Math.PI * 2;
      const lean = 0.15 + r() * 0.35;
      const green = r() < wet;
      m.put(p.goods, new ConeGeometry(0.012 * size + 0.004, h, 3).translate(0, h / 2, 0), vary(green ? 0x5f7434 : 0xa8975e, r, 0.12), x + Math.cos(a) * 0.05, -0.02, z + Math.sin(a) * 0.05, a, { cast: false, pitch: lean });
    }
  };
  const row = (x0: number, z0: number, x1: number, z1: number, every: number, spread: number, size: number, wet: number): void => {
    const len = Math.hypot(x1 - x0, z1 - z0);
    for (let s = r() * every; s < len; s += every * (0.5 + r())) {
      const t = s / len;
      const x = x0 + (x1 - x0) * t + (r() - 0.5) * spread;
      const z = z0 + (z1 - z0) * t + (r() - 0.5) * spread;
      if (onRoad(x, z)) continue;
      tuft(x, z, size * (0.7 + r() * 0.6), wet);
    }
  };
  // Both lips of the channel behind the houses, thick and green; the foot of Hagg Idris's wall; the open bank north of it, sparse and dry.
  row(66, 27.95, 102.2, 27.95, 0.55, 0.35, 1.2, 0.8);
  row(66, 30.05, 102.2, 30.05, 0.6, 0.3, 1.1, 0.75);
  row(66, 30.95, 97.2, 30.95, 0.9, 0.2, 0.9, 0.4);
  for (let i = 0; i < 70; i++) {
    const x = 66 + r() * 34;
    const z = 20 + r() * 7.5;
    if (free(x, z, 0.1)) tuft(x, z, 0.8 + r() * 0.5, 0.25);
  }
  // Inside the gardens: along the frond fences and the walls, and round the basins' berms.
  row(104.2, 30.1, 149.6, 30.1, 0.7, 0.3, 1, 0.55);
  row(149.8, 30.4, 149.8, 68, 0.8, 0.3, 1, 0.5);
  row(104.2, 68.3, 149.6, 68.3, 0.8, 0.3, 1, 0.5);
  row(97.2, 32, 97.2, 65.8, 0.8, 0.3, 1, 0.5);
  for (const bs of BASINS) {
    row(bs.x0 - 0.45, bs.z0 - 0.45, bs.x1 + 0.45, bs.z0 - 0.45, 0.8, 0.15, 0.9, 0.7);
    row(bs.x0 - 0.45, bs.z1 + 0.45, bs.x1 + 0.45, bs.z1 + 0.45, 0.8, 0.15, 0.9, 0.7);
  }

  // ---- palm fronds: lying on the bank where they were dropped, and stacked against the garden wall.
  const frond = (x: number, y: number, z: number, yaw: number, len: number, pitch: number): void => {
    const fx = Math.sin(yaw) * Math.cos(pitch);
    const fy = Math.sin(pitch);
    const fz = Math.cos(yaw) * Math.cos(pitch);
    const tone = vary(FROND_DRY, r, 0.12);
    m.log(p.frond, tone, new Vector3(x, y, z), new Vector3(x + fx * len, y + fy * len, z + fz * len), 0.022, 4, { cast: false });
    // Leaflets in a herring-bone along the rib, shorter toward the tip.
    for (let s = 0.35; s < len; s += 0.16) {
      const k = 1 - s / len;
      for (const side of [-1, 1]) {
        const lx = x + fx * s;
        const ly = y + fy * s + 0.01;
        const lz = z + fz * s;
        const l = 0.18 + 0.32 * k;
        m.box(p.frond, vary(FROND_DRY, r, 0.1), lx + Math.cos(yaw) * side * l * 0.45, ly, lz - Math.sin(yaw) * side * l * 0.45, l, 0.006, 0.035, yaw + Math.PI / 2 + side * 0.95, { cast: false, pitch: side * 0.25 });
      }
    }
  };
  for (let i = 0; i < 9; i++) {
    const x = 67 + r() * 32;
    const z = 21 + r() * 6.5;
    if (!free(x, z, 0.6)) continue;
    frond(x, 0.02, z, r() * Math.PI * 2, 2.2 + r() * 1.2, 0);
  }
  // Stacked against the north face of Hagg Idris's wall, butts on the ground, tips over its top.
  for (const sx of [71.5, 84.2, 93.5]) {
    if (keep.some((k) => Math.hypot(sx - k.x, 30.6 - k.z) < k.r)) continue;
    for (let k = 0; k < 4; k++) frond(sx + k * 0.22 + (r() - 0.5) * 0.1, 0.02, 30.25, (r() - 0.5) * 0.3, 2.6 + r() * 0.6, 0.9 + r() * 0.12);
  }
  // A pile at the garden's far side, by the hut, for the oven.
  for (let k = 0; k < 6; k++) frond(140 + r() * 1.5, 0.03 + k * 0.05, 31.4 + r() * 0.8, -Math.PI / 2 + (r() - 0.5) * 0.4, 2.4 + r() * 0.8, 0);

  // ---- water jars (zir) on three stones each, a tin plate over the mouth, a cup on a string.
  const jar = (x: number, z: number): void => {
    for (let k = 0; k < 3; k++) {
      const a = (k / 3) * Math.PI * 2 + r();
      m.put(p.stone, new SphereGeometry(0.1, 6, 4), vary(0x8a7e6e, r, 0.1), x + Math.cos(a) * 0.2, 0.05, z + Math.sin(a) * 0.2, r() * 3, { scale: new Vector3(1.3, 0.8, 1.1) });
    }
    m.put(p.kershef, new SphereGeometry(0.3, 12, 9), vary(CLAY, r, 0.06), x, 0.5, z, r() * 3, { scale: new Vector3(1, 1.3, 1) });
    m.put(p.kershef, new CylinderGeometry(0.13, 0.17, 0.12, 12), vary(CLAY, r, 0.06), x, 0.92, z);
    m.put(p.metal, new CylinderGeometry(0.17, 0.17, 0.012, 12), 0x8a8e90, x, 0.985, z);
    // The dark ring of seep where the clay sweats into the sand under it.
    m.put(p.kershef, new CylinderGeometry(0.4, 0.4, 0.01, 14), 0x6a5a48, x, 0.005, z, 0, { cast: false });
    b.world.post('water-jar', x, z, 0.34, 1);
  };
  const jars: [number, number][] = [[69.4, 22.4], [70.2, 22.9], [88.8, 22.2], [108.2, 31.2]];
  for (const [x, z] of jars) if (free(x, z, 0.4)) jar(x, z);

  // ---- dates drying on palm mats in the sun: amber to near black, a few in heaps.
  const mat = (x: number, z: number, yaw: number): void => {
    const w = 1.8;
    const d = 1.1;
    m.box(p.frond, vary(0xc2a46a, r, 0.05), x, 0.01, z, w, 0.015, d, yaw, { cast: false });
    // The mat's woven border.
    for (const s of [-1, 1]) m.box(p.frond, 0x9a7e4e, x + Math.cos(yaw) * s * (w / 2 - 0.03), 0.02, z - Math.sin(yaw) * s * (w / 2 - 0.03), 0.05, 0.02, d, yaw, { cast: false });
    const cs = Math.cos(yaw);
    const sn = Math.sin(yaw);
    for (let i = 0; i < 170; i++) {
      // Spread thin, thicker in two or three heaps that are raked out a little.
      const heap = i % 3 === 0;
      const lx = heap ? (r() < 0.5 ? -0.4 : 0.35) + (r() - 0.5) * 0.35 : (r() - 0.5) * (w - 0.2);
      const lz = heap ? (r() - 0.5) * 0.35 : (r() - 0.5) * (d - 0.2);
      const y = 0.03 + (heap ? r() * 0.05 : 0);
      const ripe = r();
      m.put(p.goods, new SphereGeometry(0.019, 5, 3), vary(ripe < 0.35 ? 0x9a5a1e : ripe < 0.75 ? 0x5a2a12 : 0x2e160c, r, 0.08), x + cs * lx + sn * lz, y, z - sn * lx + cs * lz, r() * 3, { cast: false, scale: new Vector3(1.5, 1, 1) });
    }
  };
  const mats: [number, number, number][] = [[78.6, 22.6, 0.1], [94.6, 23.6, -0.15], [118.5, 31.6, 0], [131, 31.5, 0.05]];
  for (const [x, z, yaw] of mats) if (free(x, z, 1.1)) { mat(x, z, yaw); b.world.box('date-mat', x, z, 1.8, 1.1, { yaw, y1: 0.08 }); }

  // ---- cracks: in the garden wall's north face along the bank, and a low yard wall behind the houses.
  // A crack is a dark seam a finger wide running down the face in short crooked runs, wider at the top where
  // the wall has slumped; a fin deep enough to show wherever the melted face bulges or sags.
  const crack = (x: number, top: number, z: number, yaw: number, faceOut: number): void => {
    let cx = 0;
    let cy = top;
    const runs = 4 + Math.floor(r() * 3);
    for (let k = 0; k < runs && cy > 0.15; k++) {
      const dy = 0.12 + r() * 0.16;
      const dx = (r() - 0.5) * 0.16;
      const wide = 0.011 * (1 - k / runs) + 0.005;
      const mx = cx + dx / 2;
      const my = cy - dy / 2;
      m.box(p.dark, 0x4a3828, x + Math.cos(yaw) * mx, my, z - Math.sin(yaw) * mx, wide, Math.hypot(dx, dy) + 0.01, 0.18, yaw, { cast: false, roll: Math.atan2(dx, dy) });
      cx += dx;
      cy -= dy;
    }
    void faceOut;
  };
  // Hagg Idris's wall faces the bank at z 31.4 - 0.225; its top is 1.1 m and slumps to a little under.
  for (let x = 67.4; x < 97; x += 2.6 + r() * 3.2) crack(x, 0.95 - r() * 0.15, 31.18, 0, -1);
  // The yard wall: three melted runs, a gap where a door once was, cracked through in places.
  const yw: [number, number, number][] = [[80.5, 20.6, 3.2], [84.4, 20.6, 2.6], [90.4, 20.6, 3.4]];
  for (const [x, z, len] of yw) {
    if (!free(x, z, len / 2)) continue;
    const h = 1.05 + r() * 0.3;
    m.put(p.kershef, meltedBlock(len, h, 0.42, 0.5, x * 1.3 + z, 0.5), vary(MUD, r, 0.06), x, 0, z, 0);
    b.world.box('yard-wall', x, z, len, 0.42, { y1: h });
    for (let k = 0; k < 2; k++) crack(x + (r() - 0.5) * (len - 0.6), h - 0.12, z + 0.2, 0, 1);
  }
}
