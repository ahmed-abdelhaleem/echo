import { BufferGeometry, Color, CylinderGeometry, Matrix4, Quaternion, SphereGeometry, TorusGeometry, Vector3, type Material } from 'three';
import type { OpenBuild } from '../../open/build';
import { wall, type Opening } from '../../world/build';
import { hashed, meltedBlock, metreBox, vary, type Mason } from './mason';
import type { Palette } from './materials';

/**
 * The houses of the living town: kershef houses with rounded parapets, palm-log beams and
 * small deep windows beside plain plastered concrete blocks with painted metal doors, iron
 * grilles, satellite dishes, water tanks and rebar left for the next storey. Each is drawn
 * from its seed: height, colour, windows, doors, roof clutter and what hangs on it, so no two
 * neighbours match. Walls have real thickness: every window and door is a hole with a reveal.
 */

export type Style = 'kershef' | 'concrete';

export interface HouseSpec {
  /** Middle of the footprint. */
  x: number; z: number;
  /** Width along the front, depth back from it. */
  w: number; d: number;
  /** The way the front looks: forward = (sin yaw, cos yaw). */
  yaw: number;
  style: Style;
  storeys: number;
  seed: number;
  /** A shop on the ground floor, opening onto the street (its goods are put in by the market). */
  shop?: { w: number; kind: ShopKind; at?: number };
  /** A door at this offset along the front from the middle (left out: chosen by seed). */
  door?: number;
  /** Lights in the windows after dark: share of windows lit. */
  lit?: number;
  /** Left out: no collision (the caller has its own). */
  solid?: boolean;
}

export type ShopKind = 'dates' | 'olives' | 'phone' | 'barber' | 'grocer' | 'crafts' | 'tea' | 'closed';

/** Where a shop's opening is, in world terms, for its goods. */
export interface ShopFront { kind: ShopKind; x: number; z: number; yaw: number; w: number; depth: number; seed: number; /** Where the counter's middle is, metres out from the front (inside is negative). */ counter?: number }

const KERSHEF = [0xb9a78c, 0xc4b193, 0xad9a7e, 0xcdbea3];
const CONCRETE = [0xd8c9ae, 0xefe9dd, 0xe2d2b4, 0xcfb894, 0xe8dcc6, 0xd6c3a5, 0xc9b89c];
const DOORS = [0x2d6e9e, 0x4e8f5c, 0x6b3d2a, 0x2f5f6f, 0x7a2f2a, 0x3d6b8f, 0x8a6a3a, 0x2c4a3a];
const PALM_LOG = 0x6e5a43;
const DARK = 0x16110d;
const IRON = 0x2b2926;

/** A house's own frame: local metres (front toward +z) to the world. */
class Frame {
  private readonly m = new Matrix4();
  private readonly l = new Matrix4();
  private readonly q = new Quaternion();
  private readonly up = new Vector3(0, 1, 0);
  constructor(readonly mason: Mason, x: number, y: number, z: number, yaw: number) {
    this.m.compose(new Vector3(x, y, z), new Quaternion().setFromAxisAngle(this.up, yaw), new Vector3(1, 1, 1));
  }
  add(material: Material, g: BufferGeometry, colour: number | Color, x: number, y: number, z: number, yaw = 0): void {
    this.l.compose(new Vector3(x, y, z), this.q.setFromAxisAngle(this.up, yaw), new Vector3(1, 1, 1));
    g.applyMatrix4(this.l).applyMatrix4(this.m);
    this.mason.add(material, g, colour);
  }
  box(material: Material, colour: number | Color, x: number, y: number, z: number, w: number, h: number, d: number, yaw = 0): void {
    this.add(material, metreBox(w, h, d), colour, x, y, z, yaw);
  }
  log(material: Material, colour: number | Color, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, r: number): void {
    const a = new Vector3(x0, y0, z0).applyMatrix4(this.m);
    const b = new Vector3(x1, y1, z1).applyMatrix4(this.m);
    this.mason.log(material, colour, a, b, r, 6, { cast: false });
  }
  /** Local point to world. */
  world(x: number, y: number, z: number): Vector3 { return new Vector3(x, y, z).applyMatrix4(this.m); }
}

const STOREY = 3.0;
interface Win { x: number; y: number; w: number; h: number; side: 'front' | 'right' | 'left' | 'back' }

/** Build one house; returns its shop front, if it has one. */
export function house(b: OpenBuild, p: Palette, m: Mason, s: HouseSpec, ground = 0): ShopFront | null {
  const r = hashed(s.seed);
  const f = new Frame(m, s.x, ground, s.z, s.yaw);
  const k = s.style === 'kershef';
  const wallMat = k ? p.kershef : p.plaster;
  const colour = vary((k ? KERSHEF : CONCRETE)[Math.floor(r() * (k ? KERSHEF.length : CONCRETE.length))], r, 0.05);
  // Some newer houses have their ground floor in one colour and the floor above in another.
  const upper = !k && r() < 0.35 ? vary(CONCRETE[Math.floor(r() * CONCRETE.length)], r, 0.05) : colour;
  const t = k ? 0.42 : 0.26;
  const H = s.storeys * STOREY;
  const parapet = k ? 0.8 + r() * 0.3 : (r() < 0.6 ? 1.0 : 0.25);
  const doorColour = DOORS[Math.floor(r() * DOORS.length)];
  const w = s.w;
  const d = s.d;
  const litShare = s.lit ?? 0.62;

  // ---- the front: door, shop, windows on every storey
  const front: Opening[] = [];
  const windows: Win[] = [];
  let doorX = s.door ?? (s.shop ? 0 : (r() - 0.5) * Math.max(0, w - 3));
  let shopX = 0;
  if (s.shop) {
    shopX = s.shop.at ?? -w / 2 + s.shop.w / 2 + 0.7 + r() * Math.max(0, w - s.shop.w - 2.8);
    // The house door beside the shop.
    doorX = shopX + s.shop.w / 2 + 0.9 < w / 2 - 0.7 ? shopX + s.shop.w / 2 + 0.95 : shopX - s.shop.w / 2 - 0.95;
    front.push({ x: shopX, y: 0, w: s.shop.w, h: 2.7 });
  }
  const doorW = k ? 1.0 : 1.1;
  const doorH = 2.1;
  if (Math.abs(doorX) + doorW / 2 < w / 2 - 0.3) front.push({ x: doorX, y: 0, w: doorW, h: doorH });
  const winW = k ? 0.6 + r() * 0.25 : 0.9 + r() * 0.5;
  const winH = k ? 0.75 + r() * 0.25 : 1.2 + r() * 0.2;
  const perRow = Math.max(1, Math.floor((w - 1) / (k ? 2.4 : 2.8)));
  for (let st = 0; st < s.storeys; st++) {
    const y = st * STOREY + (k ? 1.3 : 1.0);
    for (let i = 0; i < perRow; i++) {
      if (r() < (k ? 0.3 : 0.15)) continue;
      const x = -w / 2 + ((i + 0.5) * w) / perRow + (r() - 0.5) * 0.3;
      // Never over the door or the shop on the ground floor.
      if (st === 0 && front.some((o) => Math.abs(o.x - x) < o.w / 2 + winW / 2 + 0.25)) continue;
      front.push({ x, y, w: winW, h: winH });
      windows.push({ x, y, w: winW, h: winH, side: 'front' });
    }
  }
  const total = H + parapet;
  if (upper !== colour && s.storeys > 1) {
    // Ground floor in one colour, the floors above in another: two walls, each with its own holes.
    f.add(wallMat, wall(w, STOREY, front.filter((o) => o.y < STOREY), wallMat, t).geometry, colour, 0, 0, d / 2);
    const above = front.filter((o) => o.y >= STOREY).map((o) => ({ ...o, y: o.y - STOREY }));
    f.add(wallMat, wall(w, total - STOREY, above, wallMat, t).geometry, upper, 0, STOREY, d / 2);
  } else f.add(wallMat, wall(w, total, front, wallMat, t).geometry, colour, 0, 0, d / 2);
  // Back and sides: every wall that can be seen has its own windows, so no face of a house is blank.
  const holes = (side: 'right' | 'left' | 'back', len: number, chance: number): Opening[] => {
    const out: Opening[] = [];
    const per = Math.max(1, Math.floor((len - 1.2) / (k ? 2.8 : 3.2)));
    for (let st = 0; st < s.storeys; st++) {
      for (let i = 0; i < per; i++) {
        if (r() > chance) continue;
        const x = -len / 2 + ((i + 0.5) * len) / per + (r() - 0.5) * 0.4;
        if (Math.abs(x) + winW / 2 > len / 2 - 0.5) continue;
        const y = st * STOREY + (k ? 1.45 : 1.15);
        out.push({ x, y, w: winW, h: winH });
        windows.push({ x, y, w: winW, h: winH, side });
      }
    }
    return out;
  };
  const rightOpen = holes('right', d - 2 * t, 0.6);
  const leftOpen = holes('left', d - 2 * t, 0.6);
  const backOpen = holes('back', w, 0.5);
  f.add(wallMat, wall(w, total, backOpen, wallMat, t).geometry, colour, 0, 0, -d / 2, Math.PI);
  f.add(wallMat, wall(d - 2 * t, total, rightOpen, wallMat, t).geometry, colour, w / 2, 0, 0, Math.PI / 2);
  f.add(wallMat, wall(d - 2 * t, total, leftOpen, wallMat, t).geometry, colour, -w / 2, 0, 0, -Math.PI / 2);
  // Floors: the roof, and a slab at each storey so a window never shows the sky through the house.
  for (let st = 1; st <= s.storeys; st++) f.box(k ? p.kershef : p.plaster, vary(0xa89a86, r, 0.04), 0, st * STOREY - 0.12, 0, w - 0.02, 0.24, d - 0.02);
  // Inside each window: the dark room, a glass or shutters set back in the reveal.
  for (const wv of windows) windowIn(f, p, r, wv, k, d, w, t, litShare, doorColour);
  // The door, set back in its reveal, with a step.
  if (Math.abs(doorX) + doorW / 2 < w / 2 - 0.3) {
    f.box(p.paint, doorColour, doorX, doorH / 2, d / 2 - t + 0.08, doorW - 0.04, doorH - 0.02, 0.06);
    if (!k) {
      // Metal door panels and a handle.
      f.box(p.metal, 0x8f8a80, doorX + doorW * 0.32, 1.0, d / 2 - t + 0.13, 0.04, 0.12, 0.04);
      for (const yy of [0.6, 1.5]) f.box(p.paint, new Color(doorColour).multiplyScalar(0.85), doorX, yy, d / 2 - t + 0.12, doorW - 0.25, 0.6, 0.02);
    } else {
      // Palm planks with their dark joints.
      for (let i = 0; i < 4; i++) f.box(p.palmWood, vary(PALM_LOG, r, 0.15), doorX - doorW / 2 + (i + 0.5) * (doorW / 4), doorH / 2, d / 2 - t + 0.12, doorW / 4 - 0.02, doorH - 0.04, 0.05);
      f.log(p.palmWood, PALM_LOG, doorX - doorW / 2 - 0.3, doorH + 0.1, d / 2 + 0.06, doorX + doorW / 2 + 0.3, doorH + 0.1, d / 2 + 0.06, 0.09);
    }
    f.box(p.stone, 0xbfb29b, doorX, 0.06, d / 2 + 0.25, doorW + 0.5, 0.12, 0.5);
  }
  // A shop: its hole goes into a room with a floor, walls and a back; the goods come later.
  let shop: ShopFront | null = null;
  if (s.shop) {
    const depth = Math.min(d - 1, 4.2);
    const room = 0x5a4c3e;
    f.box(p.stone, 0x9a8a74, shopX, 0.04, d / 2 - depth / 2, s.shop.w, 0.08, depth);
    f.box(wallMat, room, shopX, 1.6, d / 2 - depth, s.shop.w, 3.2, 0.1);
    f.box(wallMat, vary(room, r, 0.04), shopX - s.shop.w / 2 + 0.05, 1.6, d / 2 - depth / 2, 0.1, 3.2, depth);
    f.box(wallMat, vary(room, r, 0.04), shopX + s.shop.w / 2 - 0.05, 1.6, d / 2 - depth / 2, 0.1, 3.2, depth);
    f.box(wallMat, 0x6a5a48, shopX, 2.75, d / 2 - depth / 2, s.shop.w, 0.08, depth);
    // A rolled-up shutter in its box over the opening.
    f.box(p.metal, 0x7d7a72, shopX, 2.92, d / 2 + 0.12, s.shop.w + 0.2, 0.36, 0.3);
    const at = f.world(shopX, 0, d / 2);
    shop = { kind: s.shop.kind, x: at.x, z: at.z, yaw: s.yaw, w: s.shop.w, depth, seed: s.seed };
  }

  // ---- details by style
  if (k) kershefDetails(f, p, r, w, d, H, parapet, colour);
  else concreteDetails(f, p, r, w, d, H, parapet, upper, s.storeys);
  roofClutter(f, p, r, w, d, H, k);
  streetLife(b, f, p, s, r, w, d, H, k, front, colour);
  if (s.solid !== false) b.world.box(`house-${s.seed}`, s.x, s.z, w, d, { yaw: s.yaw, y1: H + parapet, camera: true });
  return shop;
}

function windowIn(f: Frame, p: Palette, r: () => number, wv: Win, k: boolean, d: number, w: number, t: number, lit: number, doorColour: number): void {
  // Local placement of the window plane, set back 2/3 of the wall. `dz` is outward from the wall, `dx` along it.
  const set = (dx: number, dy: number, dz: number, ww: number, hh: number, dd: number, mat: Material, col: number | Color): void => {
    const y = wv.y + wv.h / 2 + dy;
    if (wv.side === 'front') f.box(mat, col, wv.x + dx, y, d / 2 - t * 0.7 + dz, ww, hh, dd);
    else if (wv.side === 'back') f.box(mat, col, -(wv.x + dx), y, -(d / 2 - t * 0.7 + dz), ww, hh, dd);
    else if (wv.side === 'right') f.box(mat, col, w / 2 - t * 0.7 + dz, y, -(wv.x + dx), dd, hh, ww);
    else f.box(mat, col, -(w / 2 - t * 0.7 + dz), y, wv.x + dx, dd, hh, ww);
  };
  const glow = r() < lit;
  const kind = k ? (r() < 0.55 ? 'shutter' : 'dark') : (r() < 0.6 ? 'glass' : 'shutter');
  if (kind === 'dark') {
    set(0, 0, -0.04, wv.w, wv.h, 0.04, glow ? p.lit : p.dark, glow ? 0xffb56b : DARK);
    // Wooden bars across a small kershef window.
    for (let i = 1; i < 3; i++) set(-wv.w / 2 + (i * wv.w) / 3, 0, 0.06, 0.05, wv.h, 0.05, p.palmWood, PALM_LOG);
  } else if (kind === 'glass') {
    set(0, 0, -0.04, wv.w, wv.h, 0.03, glow ? p.lit : p.glass, glow ? 0xffc58a : 0x2a3a44);
    set(0, 0, -0.01, 0.05, wv.h, 0.05, p.paint, 0xe8e2d6);
    set(0, wv.h / 2 - 0.03, -0.01, wv.w, 0.05, 0.05, p.paint, 0xe8e2d6);
    set(0, -wv.h / 2 + 0.03, -0.01, wv.w, 0.05, 0.05, p.paint, 0xe8e2d6);
    // A grille on the ground floor.
    if (wv.y < 2) for (let i = 1; i < 5; i++) set(-wv.w / 2 + (i * wv.w) / 5, 0, t * 0.6, 0.025, wv.h, 0.025, p.metal, IRON);
  } else {
    // Shutters, one leaf ajar on some, the dark room behind.
    const col = k ? vary(PALM_LOG, r, 0.1) : vary(r() < 0.5 ? doorColour : 0x3f6e5a, r, 0.08);
    set(0, 0, -0.08, wv.w, wv.h, 0.03, glow ? p.lit : p.dark, glow ? 0xffb56b : DARK);
    const ajar = r() < 0.4;
    set(-wv.w / 4, 0, -0.02, wv.w / 2 - 0.02, wv.h - 0.02, 0.04, k ? p.palmWood : p.paint, col);
    if (!ajar) set(wv.w / 4, 0, -0.02, wv.w / 2 - 0.02, wv.h - 0.02, 0.04, k ? p.palmWood : p.paint, col);
  }
  // A sill.
  set(0, -wv.h / 2 - 0.04, t * 0.7 + 0.04, wv.w + 0.2, 0.08, 0.16, k ? p.kershef : p.stone, k ? 0xb3a083 : 0xd6ccba);
}

function kershefDetails(f: Frame, p: Palette, r: () => number, w: number, d: number, H: number, parapet: number, colour: Color): void {
  const top = H + parapet;
  // Rounded corners and a rounded, slightly wavy parapet top: the melted look of kershef.
  for (const [cx, cz] of [[-w / 2, -d / 2], [w / 2, -d / 2], [-w / 2, d / 2], [w / 2, d / 2]]) {
    const g = new CylinderGeometry(0.3, 0.36, top, 8, 1);
    f.add(p.kershef, uvRound(g, 0.33, top), colour, cx, top / 2, cz);
  }
  const runs: [number, number, number, number][] = [[-w / 2, d / 2, w / 2, d / 2], [-w / 2, -d / 2, w / 2, -d / 2], [-w / 2, -d / 2, -w / 2, d / 2], [w / 2, -d / 2, w / 2, d / 2]];
  for (const [x0, z0, x1, z1] of runs) {
    const len = Math.hypot(x1 - x0, z1 - z0);
    const n = Math.max(1, Math.round(len / 2.2));
    for (let i = 0; i < n; i++) {
      const a = i / n;
      const bb = (i + 1) / n;
      const xm = x0 + (x1 - x0) * (a + bb) / 2;
      const zm = z0 + (z1 - z0) * (a + bb) / 2;
      const seg = len / n + 0.25;
      const g = meltedBlock(seg, 0.4 + r() * 0.15, 0.5, 0.4, xm * 1.7 + zm, 0.5);
      f.add(p.kershef, g, colour, xm, top - 0.3, zm, x1 === x0 ? Math.PI / 2 : 0);
    }
  }
  // Palm-log beam ends under the roof line, front and side.
  const n = Math.max(2, Math.round(w / 1.1));
  for (let st = 1; st <= Math.round(H / STOREY); st++) {
    if (r() < 0.25) continue;
    const y = st * STOREY - 0.18;
    for (let i = 0; i < n; i++) {
      if (r() < 0.2) continue;
      const x = -w / 2 + ((i + 0.5) * w) / n;
      f.log(p.palmWood, vary(PALM_LOG, r, 0.12), x, y, d / 2 - 0.2, x + (r() - 0.5) * 0.05, y - 0.03, d / 2 + 0.35 + r() * 0.35, 0.085);
    }
  }
  // Water spouts of palm wood, and the dark stain they leave.
  if (r() < 0.7) {
    const x = (r() - 0.5) * (w - 1);
    f.log(p.palmWood, PALM_LOG, x, top - parapet - 0.1, d / 2 - 0.1, x, top - parapet - 0.25, d / 2 + 0.7, 0.07);
    f.box(p.kershef, new Color(colour).multiplyScalar(0.8), x, (top - parapet) / 2, d / 2 + 0.01, 0.4, top - parapet - 0.4, 0.02);
  }
}

function concreteDetails(f: Frame, p: Palette, r: () => number, w: number, d: number, H: number, parapet: number, colour: Color, storeys: number): void {
  // A painted dado round the back and sides (the front's is broken by its door and shop, so it has none):
  // the lower metre in a darker tone, a hand proud of the wall.
  {
    const dado = r() < 0.5 ? new Color(colour).multiplyScalar(0.74) : new Color([0x8b9aa3, 0xa98a62, 0x8a9474, 0x9a8f86][Math.floor(r() * 4)]);
    f.box(p.plaster, dado, 0, 0.5, -d / 2 - 0.02, w + 0.08, 1.0, 0.05);
    for (const sx of [-1, 1]) f.box(p.plaster, dado, sx * (w / 2 + 0.02), 0.5, 0, 0.05, 1.0, d + 0.04);
    // A drain pipe down the back, and a meter box by a side.
    const px = (r() - 0.5) * (w - 1.2);
    f.box(p.metal, 0x8d8a82, px, (H + 0.2) / 2, -d / 2 - 0.08, 0.09, H + 0.2, 0.09);
    f.box(p.metal, 0xb9b5aa, (r() < 0.5 ? -1 : 1) * (w / 2 + 0.07), 1.5, (r() - 0.5) * (d - 2), 0.12, 0.45, 0.35);
  }
  // A band at each floor, a cornice at the roof.
  for (let st = 1; st <= storeys; st++) f.box(p.plaster, new Color(colour).multiplyScalar(0.9), 0, st * STOREY - 0.1, d / 2 + 0.06, w + 0.12, 0.2, 0.14);
  if (parapet > 0.5 && r() < 0.6) {
    // An open parapet of pierced blocks on some.
    for (let x = -w / 2 + 0.3; x < w / 2 - 0.2; x += 0.6) f.box(p.dark, 0x2a2420, x + 0.15, H + parapet * 0.55, d / 2 - 0.13, 0.25, 0.25, 0.3);
  }
  // A balcony on a house of two storeys or more.
  if (storeys >= 2 && r() < 0.45) {
    const bw = Math.min(w - 1, 2.4 + r() * 1.5);
    const bx = (r() - 0.5) * (w - bw - 0.5);
    const y = STOREY;
    f.box(p.plaster, new Color(colour).multiplyScalar(0.95), bx, y + 0.06, d / 2 + 0.45, bw, 0.14, 0.9);
    for (let x = -bw / 2 + 0.05; x <= bw / 2; x += 0.12) f.box(p.metal, IRON, bx + x, y + 0.6, d / 2 + 0.87, 0.02, 0.9, 0.02);
    f.box(p.metal, IRON, bx, y + 1.06, d / 2 + 0.87, bw, 0.04, 0.05);
    // Washing on the rail, or a plant.
    if (r() < 0.6) for (let i = 0; i < 3; i++) f.box(p.cloth, [0xd9d4c8, 0x3d5a8a, 0xb84a3a, 0xe2c26a][Math.floor(r() * 4)], bx - bw / 3 + i * (bw / 3), y + 0.75, d / 2 + 0.9, 0.5 + r() * 0.3, 0.6, 0.01);
  }
  // A split air conditioner on some walls.
  if (r() < 0.4) {
    const x = (r() - 0.5) * (w - 1.5);
    const y = STOREY * Math.floor(r() * storeys) + 2.3;
    f.box(p.metal, 0xdcdad4, x, y, d / 2 + 0.17, 0.8, 0.55, 0.3);
    f.box(p.dark, 0x1d1d1d, x, y, d / 2 + 0.33, 0.6, 0.4, 0.01);
  }
}

function roofClutter(f: Frame, p: Palette, r: () => number, w: number, d: number, H: number, k: boolean): void {
  // A water tank on legs, a satellite dish or two, a palm-frond shade, rebar for the next storey.
  if (r() < 0.6) {
    const x = (r() - 0.5) * (w - 2);
    const z = (r() - 0.5) * (d - 2);
    const blue = r() < 0.4;
    for (const [a, c] of [[-0.45, -0.45], [0.45, -0.45], [-0.45, 0.45], [0.45, 0.45]]) f.box(p.metal, IRON, x + a, H + 0.45, z + c, 0.06, 0.9, 0.06);
    const g = new CylinderGeometry(0.55, 0.55, 1.1, 12);
    f.add(p.metal, uvRound(g, 0.55, 1.1), blue ? 0x2f5f9e : 0xd9d6cc, x, H + 1.45, z);
  }
  const dishes = k ? (r() < 0.4 ? 1 : 0) : 1 + Math.floor(r() * 2.2);
  for (let i = 0; i < dishes; i++) {
    const x = (r() - 0.5) * (w - 1.2);
    const z = d / 2 - 0.6 - r() * 1.2;
    const g = new CylinderGeometry(0.45, 0.04, 0.22, 14, 1, true);
    g.rotateX(-1.1);
    f.add(p.metal, g, 0xe6e4de, x, H + 1.0, z, (r() - 0.5) * 0.8);
    f.box(p.metal, 0x8a8780, x, H + 0.45, z - 0.1, 0.05, 0.9, 0.05);
  }
  if (r() < 0.35) {
    // A shade of palm fronds on poles over part of the roof.
    const sw = Math.min(w - 1, 3 + r() * 2);
    const sd = Math.min(d - 1, 2.5 + r() * 2);
    const x = (r() - 0.5) * (w - sw - 0.4);
    const z = (r() - 0.5) * (d - sd - 0.4);
    for (const [a, c] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) f.box(p.palmWood, PALM_LOG, x + (a * sw) / 2, H + 1.1, z + (c * sd) / 2, 0.1, 2.2, 0.1);
    f.box(p.frond, vary(0xb49a6a, r, 0.1), x, H + 2.22, z, sw + 0.3, 0.06, sd + 0.3);
  }
  if (!k && r() < 0.45) {
    // Rebar standing up from the corner columns: the floor that is still to come.
    for (const [a, c] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      for (let i = 0; i < 4; i++) f.box(p.metal, 0x5a3a2a, x0(w, a) + (i % 2) * 0.12, H + 0.6 + r() * 0.2, x0(d, c) + Math.floor(i / 2) * 0.12, 0.02, 1.2, 0.02);
    }
  }
}

const x0 = (s: number, sign: number): number => (sign * s) / 2 - sign * 0.3;

/** Cylinder uvs in metres. */
function uvRound(g: CylinderGeometry, r: number, h: number): BufferGeometry {
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * Math.PI * 2 * r, uv.getY(i) * h);
  return g;
}

/**
 * What lives along a front in the old lanes: a mud bench against the wall (mastaba) where men sit
 * in the evening, a water jar on its stand by the door, the small triangular and square vents high
 * in kershef walls, a power cable along the front to a meter, now and then a bicycle leaning or a
 * cat on the bench or the step.
 */
function streetLife(b: OpenBuild, f: Frame, p: Palette, s: HouseSpec, r: () => number, w: number, d: number, H: number, k: boolean, front: Opening[], colour: Color): void {
  const free = (x: number, half: number): boolean => front.every((o) => o.y > 0.5 || Math.abs(o.x - x) > o.w / 2 + half + 0.35);
  // Vents high in the wall: triangles in a row, or small squares.
  if (k) {
    const n = 2 + Math.floor(r() * 4);
    const tri = r() < 0.6;
    const y = H - 0.6 - r() * 0.4;
    const x0 = (r() - 0.5) * Math.max(0, w - n * 0.4 - 1);
    for (let i = 0; i < n; i++) {
      const x = x0 + (i - (n - 1) / 2) * 0.38;
      if (tri) {
        const g = new CylinderGeometry(0.13, 0.13, 0.2, 3).rotateX(Math.PI / 2).rotateZ(Math.PI);
        f.add(p.dark, g, DARK, x, y, d / 2 - 0.05);
      } else f.box(p.dark, DARK, x, y, d / 2 - 0.05, 0.16, 0.16, 0.14);
    }
  }
  // A mud bench along the front, clear of the door and the shop.
  if ((k ? 0.55 : 0.25) > r()) {
    const len = 1.8 + r() * 1.6;
    const bx = (r() - 0.5) * Math.max(0, w - len - 0.8);
    if (free(bx, len / 2) && Math.abs(bx) + len / 2 < w / 2 - 0.3) {
      f.add(p.kershef, meltedBlock(len, 0.44, 0.5, 0.65, s.seed * 0.37, 0.4), new Color(colour).multiplyScalar(0.94), bx, 0, d / 2 + 0.25);
      const at = f.world(bx, 0, d / 2 + 0.25);
      b.world.box(`mastaba-${s.seed}`, at.x, at.z, len, 0.5, { yaw: s.yaw, y1: 0.46 });
      // A cat asleep on it, now and then.
      if (r() < 0.3) cat(f, p, r, bx + (r() - 0.5) * (len - 0.5), 0.45, d / 2 + 0.25, r() * 6);
    }
  }
  // A water jar on a little wooden stand by the door, a tin cup on its lid.
  if (r() < (k ? 0.4 : 0.15)) {
    const jx = (r() < 0.5 ? -1 : 1) * (w / 2 - 0.55);
    if (free(jx, 0.3)) {
      f.box(p.wood, 0x5a4228, jx, 0.3, d / 2 + 0.28, 0.42, 0.04, 0.42);
      for (const [a, c] of [[-0.18, -0.18], [0.18, -0.18], [-0.18, 0.18], [0.18, 0.18]] as const) f.box(p.wood, 0x4a3820, jx + a, 0.15, d / 2 + 0.28 + c, 0.04, 0.3, 0.04);
      f.add(p.kershef, new CylinderGeometry(0.17, 0.12, 0.5, 10), vary(0xa8704c, r, 0.06), jx, 0.57, d / 2 + 0.28);
      f.add(p.kershef, new CylinderGeometry(0.1, 0.17, 0.12, 10), vary(0xa8704c, r, 0.06), jx, 0.88, d / 2 + 0.28);
      f.add(p.metal, new CylinderGeometry(0.035, 0.03, 0.07, 8), 0x9a968c, jx + 0.06, 0.97, d / 2 + 0.28);
      const at = f.world(jx, 0, d / 2 + 0.28);
      b.world.post(`jar-${s.seed}`, at.x, at.z, 0.24, 1);
    }
  }
  // The power cable along the front under the roof line, dropping to a meter box.
  if (r() < 0.6) {
    const y = Math.min(H - 0.3, 3.4 + r() * 0.5);
    const sag = 0.06 + r() * 0.08;
    const n = 6;
    for (let i = 0; i < n; i++) {
      const a = -w / 2 + (i / n) * w;
      const c = -w / 2 + ((i + 1) / n) * w;
      const ya = y - Math.sin((i / n) * Math.PI) * sag;
      const yc = y - Math.sin(((i + 1) / n) * Math.PI) * sag;
      f.log(p.metal, 0x161616, a, ya, d / 2 + 0.05, c, yc, d / 2 + 0.05, 0.008);
    }
    const mx = (r() - 0.5) * (w - 1.2);
    f.log(p.metal, 0x161616, mx, y, d / 2 + 0.05, mx, 1.9, d / 2 + 0.05, 0.008);
    f.box(p.metal, 0xb9b5aa, mx, 1.65, d / 2 + 0.07, 0.24, 0.34, 0.1);
  }
  // A bicycle leaning on the wall.
  if (r() < 0.07) {
    const bx = (r() - 0.5) * (w - 2);
    if (free(bx, 0.9)) bicycleAt(f, p, bx, d / 2 + 0.22, r);
  }
  // A cat on the step or in the shade of the wall.
  if (r() < 0.08) cat(f, p, r, (r() - 0.5) * (w - 1), 0, d / 2 + 0.6 + r() * 0.4, r() * 6);
}

/** A cat sitting, tail round its feet: dusty ginger, grey or black-and-white. */
function cat(f: Frame, p: Palette, r: () => number, x: number, y: number, z: number, yaw: number): void {
  const fur = [0xb8783a, 0x7a746c, 0x2a2622, 0xd8cfc0, 0x9a6a3a][Math.floor(r() * 5)];
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  const at = (lx: number, lz: number): [number, number] => [x + c * lx + s * lz, z - s * lx + c * lz];
  const part = (g: BufferGeometry, lx: number, ly: number, lz: number, col: number): void => { const [px, pz] = at(lx, lz); f.add(p.goods, g, col, px, y + ly, pz, yaw); };
  part(new SphereGeometry(0.1, 8, 6).scale(0.9, 1.25, 1.3), 0, 0.12, 0, fur);
  part(new SphereGeometry(0.065, 8, 6), 0, 0.27, 0.07, fur);
  for (const e of [-1, 1]) part(new CylinderGeometry(0, 0.025, 0.05, 4), e * 0.035, 0.33, 0.07, fur);
  part(new CylinderGeometry(0.018, 0.012, 0.22, 5).rotateZ(Math.PI / 2), 0.02, 0.025, 0.12, fur);
}

/** A plain black bicycle leaning on the wall: two wheels, a frame, the bars. */
function bicycleAt(f: Frame, p: Palette, x: number, z: number, r: () => number): void {
  const col = [0x1a1a1a, 0x2a4a7a, 0x7a1f1a][Math.floor(r() * 3)];
  for (const dx of [-0.52, 0.52]) f.add(p.metal, new TorusGeometry(0.33, 0.018, 4, 18), 0x1a1a1a, x + dx, 0.34, z);
  f.log(p.metal, col, x - 0.52, 0.34, z, x + 0.05, 0.62, z, 0.016);
  f.log(p.metal, col, x + 0.05, 0.62, z, x + 0.45, 0.78, z, 0.016);
  f.log(p.metal, col, x - 0.52, 0.34, z, x - 0.1, 0.8, z, 0.016);
  f.log(p.metal, col, x - 0.1, 0.8, z, x + 0.45, 0.78, z, 0.016);
  f.log(p.metal, col, x + 0.52, 0.34, z, x + 0.45, 0.95, z, 0.016);
  f.log(p.metal, 0x1a1a1a, x + 0.45, 0.95, z - 0.25, x + 0.45, 0.95, z + 0.25, 0.012);
  f.box(p.goods, 0x2a2420, x - 0.12, 0.86, z, 0.22, 0.05, 0.09);
}
