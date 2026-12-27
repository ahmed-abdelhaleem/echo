import { Color, CylinderGeometry, SphereGeometry } from 'three';
import type { OpenBuild } from '../../open/build';
import { counter, display, hanging, shelves, SHOP_KINDS, type ShopKind } from './goods';
import { Frame, pick, rng, vary, type Batch, type V3 } from './kit';
import { ground, HOUSE_ROWS, type HouseRow } from './plan';

/**
 * The ordinary houses of Marsa Sadaf, each different by its seed: width, storeys, colour,
 * windows and their shutters, balconies, laundry, satellite dishes and solar heaters, an
 * unfinished top floor of bare columns, rebar and red brick on many, a shop on the ground
 * floor of most on the busy streets with real depth and goods.
 */

/** Plaster colours: off-white and sand most, then faded pastels (egypt.md A2). */
const WALLS = [0xe8dfcf, 0xe8dfcf, 0xd8c7a8, 0xeee6d6, 0xd9cdb6, 0x9ec3d6, 0xa9d3b8, 0xe6a58c, 0xe2cf9a, 0xc9b8d6, 0xf0d8b8, 0xb8d0c8, 0xe9c9b0, 0xdcd4c4];
const SHUTTERS = [0x2f6b5a, 0x3b6e8f, 0x6a4a30, 0x8a3a2a, 0x2a4a6a, 0x5e7a3a, 0xa08a5a, 0x34505a];
const DOORS = [0x2a4a6a, 0x6a2a2a, 0x3a5a3a, 0x5a4a3a, 0x2f2f33, 0x1f5f8b, 0x8a6a3a];
// Canvas faded by years of sun: the reds gone to brick, the blues and greens chalky, the whites cream.
const AWNINGS = [[0xa8564a, 0xe6dfcf], [0x5d84a6, 0xe6dfcf], [0x5a8a70, 0xe2dccb], [0xcf9f5e, 0x86574a], [0x5a5a78, 0xd2bd78]] as const;
/** Football shirts and ordinary washing. */
const WASHING = [0xd8202a, 0xf2f2ee, 0x1f3a8a, 0xf2f2ee, 0xe9c23b, 0x2a2a2a, 0x7ab0e0, 0xe86a9a, 0x3a8a4a, 0xd8c8a8, 0x9a2a5a];

export interface HouseSpec {
  /** Middle of the front at the street, its ground height, and the way the front faces. */
  x: number; z: number; y: number; yaw: number;
  w: number; d: number; storeys: number;
  seed: number;
  ground: 'shop' | 'door' | 'blank';
  shop?: ShopKind;
  unfinished?: boolean;
  /** Plaster colour; seeded if left out. */
  colour?: number;
  /** How far goods may stand in front, metres. */
  out?: number;
  /** No balconies or laundry (a narrow lane). */
  plain?: boolean;
  /** Which faces besides the front have windows: the back, and the left and right ends (seen from the street). */
  faces?: { back?: boolean; left?: boolean; right?: boolean };
}

/** Plain windows on a face other than the front: glass, a sill, shutters on some. `F` looks out of that face. */
function plainWindows(F: Frame, width: number, gh: number, n: number, r: () => number, wall: Color): void {
  const count = Math.max(1, Math.floor((width - 1) / 3));
  for (let f = 1; f < n; f++) {
    const y0 = gh + (f - 1) * STOREY;
    for (let i = 0; i < count; i++) {
      if (r() < 0.2) continue;
      const x = -width / 2 + (width * (i + 0.5)) / count;
      const hw = 0.5 + r() * 0.15;
      F.quad('glass', [x - hw, y0 + 0.9, 0.02], [x + hw, y0 + 0.9, 0.02], [x + hw, y0 + 2.2, 0.02], [x - hw, y0 + 2.2, 0.02], room(r));
      F.span('stone', x - hw - 0.06, x + hw + 0.06, y0 + 0.82, y0 + 0.9, 0, 0.1, wall.clone().multiplyScalar(0.85), 5);
      if (r() < 0.4) F.span('wood', x - hw, x + hw, y0 + 0.9, y0 + 2.2, 0.02, 0.06, vary(pick(SHUTTERS, r), r, 0.08));
    }
  }
}

/**
 * The foot of a face other than the front, so a lane or a yard between houses is not a box of bare plaster: a dado in
 * the house's own darker tone or a paint, a plain back door on a step or a small barred window, and a pipe to the roof.
 * A dozen quads and boxes a face.
 */
function groundDress(F: Frame, width: number, H: number, r: () => number, wall: Color): void {
  const hw = width / 2;
  const dado = r() < 0.4 ? vary(pick(DADO, r), r, 0.05) : wall.clone().multiplyScalar(0.74);
  F.quad('paint', [-hw, 0, 0.012], [hw, 0, 0.012], [hw, 1.05, 0.012], [-hw, 1.05, 0.012], dado);
  F.quad('paint', [-hw, 1.05, 0.014], [hw, 1.05, 0.014], [hw, 1.11, 0.014], [-hw, 1.11, 0.014], 0xf2efe6);
  if (width < 3) return;
  const slots = Math.max(1, Math.floor(width / 3.2));
  for (let i = 0; i < slots; i++) {
    const x = -hw + (width * (i + 0.5)) / slots + (r() - 0.5) * 0.6;
    const k = r();
    if (k < 0.3) {
      // A back door, shut, on a stone step, its lintel a shade darker.
      const c = vary(pick(DOORS, r), r, 0.06);
      F.span('wood', x - 0.42, x + 0.42, 0.12, 2.05, 0, 0.05, c);
      F.span('stone', x - 0.55, x + 0.55, 2.05, 2.17, 0, 0.07, wall.clone().multiplyScalar(0.82));
      F.span('stone', x - 0.6, x + 0.6, -0.3, 0.12, 0, 0.45, 0xb8ad98);
    } else if (k < 0.8) {
      // A small window high in the wall behind three bars.
      F.quad('glass', [x - 0.4, 1.55, 0.02], [x + 0.4, 1.55, 0.02], [x + 0.4, 2.3, 0.02], [x - 0.4, 2.3, 0.02], room(r));
      F.span('stone', x - 0.48, x + 0.48, 1.47, 1.55, 0, 0.09, wall.clone().multiplyScalar(0.85));
      for (const b of [-0.14, 0.14]) F.rod('metal', [x + b, 1.55, 0.05], [x + b, 2.3, 0.05], 0.014, 0x2a2a2a, 3);
    }
  }
  // The drain from the roof down one end.
  const px = (r() < 0.5 ? -1 : 1) * (hw - 0.35);
  F.rod('metal', [px, 0, 0.06], [px, H, 0.06], 0.045, 0x8a8a86, 3);
  wornFace(F, width, H, r, wall, px);
}

/** A flat strip facing +z (out of the face) at depth z: two triangles where a span costs ten. */
function front(F: Frame, key: Parameters<Frame['quad']>[0], x0: number, x1: number, y0: number, y1: number, z: number, colour: number | Color): void {
  F.quad(key, [x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z], colour);
}

const SHOP_SHUTTER = [0x8a8c8e, 0x6a7a8a, 0x5a7a6a, 0x9a6a4a];

/**
 * What years leave on a side or back wall, after the door and windows: paint faded and patched in
 * broad blotches, a roller shutter pulled down over a store, the meter box and its cables, cables
 * strung along under the roof, posters pasted and torn, now and then an air conditioner. Near only.
 */
function wornFace(F: Frame, width: number, H: number, r: () => number, wall: Color, drain: number): void {
  const hw = width / 2;
  if (width < 2) return;
  // Faded and patched paint: lighter where the sun bleached it, darker where it was patched or the damp came up.
  const blotches = 2 + Math.floor(r() * 3);
  for (let i = 0; i < blotches; i++) {
    const w = 0.8 + r() * Math.min(3, width * 0.4);
    const x = -hw + 0.2 + r() * Math.max(0.1, width - w - 0.4);
    const y = 1.2 + r() * Math.max(0.2, H - 3.2);
    const h = 0.6 + r() * 1.8;
    const c = wall.clone().multiplyScalar(r() < 0.55 ? 1.07 + r() * 0.06 : 0.86 + r() * 0.06);
    F.quad('plaster', [x, y, 0.006], [x + w, y, 0.006], [x + w, y + h, 0.006], [x, y + h, 0.006], c);
  }
  F.batch.small(60, () => {
    // A roller shutter over a store room, on the half without the drain: slats, a bottom bar, the box above.
    if (width > 4.5 && r() < 0.45) {
      const sw = 1.8 + r() * 0.8;
      const sx = -Math.sign(drain || 1) * (hw - sw / 2 - 0.6);
      const c = vary(pick(SHOP_SHUTTER, r), r, 0.06);
      F.span('metal', sx - sw / 2, sx + sw / 2, 0.05, 2.3, 0, 0.04, c);
      const groove = c.clone().multiplyScalar(0.78);
      for (let y = 0.25; y < 2.3; y += 0.2) F.quad('metal', [sx - sw / 2, y, 0.045], [sx + sw / 2, y, 0.045], [sx + sw / 2, y + 0.025, 0.045], [sx - sw / 2, y + 0.025, 0.045], groove);
      F.span('metal', sx - sw / 2 - 0.05, sx + sw / 2 + 0.05, 2.3, 2.6, 0, 0.22, c.clone().multiplyScalar(0.9));
      F.span('metal', sx - sw / 2, sx + sw / 2, 0.05, 0.12, 0.04, 0.07, 0x3a3a3a);
      if (r() < 0.5) F.span('paint', sx - 0.35, sx + 0.35, 1.2, 1.32, 0.052, 0.055, pick([0xd8402f, 0x2f6fb3, 0xf2efe6], r));
    }
    // The meter box, its cable up the wall to the roof, and cables strung along under the parapet.
    const mx = Math.min(hw - 0.4, Math.max(-hw + 0.4, (r() - 0.5) * width * 0.6));
    F.span('metal', mx - 0.17, mx + 0.17, 1.45, 1.95, 0, 0.13, 0xa8aca8, 4);
    front(F, 'glass', mx - 0.07, mx + 0.07, 1.68, 1.82, 0.133, new Color(0.15, 0.18, 0.2));
    F.rod('metal', [mx, 1.95, 0.07], [mx, H - 0.35, 0.07], 0.012, 0x1e1e1e, 3);
    const sag = 0.12 + r() * 0.15;
    F.rod('metal', [-hw, H - 0.35, 0.09], [0, H - 0.35 - sag, 0.11], 0.009, 0x1e1e1e, 3);
    F.rod('metal', [0, H - 0.35 - sag, 0.11], [hw, H - 0.35, 0.09], 0.009, 0x1e1e1e, 3);
    // Posters pasted at eye height, one over another, some torn to the white.
    const posters = Math.floor(r() * 3);
    for (let i = 0; i < posters; i++) {
      const x = -hw + 0.5 + r() * Math.max(0.1, width - 1);
      if (Math.abs(x - mx) < 0.5 || Math.abs(x - drain) < 0.4) continue;
      const c = pick(POSTERS, r);
      const y = 1.3 + r() * 0.5;
      front(F, 'paint', x - 0.24, x + 0.24, y, y + 0.66, 0.014, c);
      front(F, 'paint', x - 0.19, x + 0.19, y + 0.36, y + 0.6, 0.017, c === 0xf2efe6 ? 0x2f6fb3 : 0xf2efe6);
      if (r() < 0.5) F.tri('paint', [x + 0.24, y, 0.019], [x + 0.02, y, 0.019], [x + 0.24, y + 0.3, 0.019], 0xe8e0cc);
    }
    // An air conditioner hung on a bracket on the floor above, its drip stain below.
    if (H > 5 && r() < 0.5) {
      const ax = Math.min(hw - 0.5, Math.max(-hw + 0.5, (r() - 0.5) * width * 0.7));
      const ay = 3.6 + Math.floor(r() * Math.max(1, (H - 4) / 3)) * 3;
      if (ay < H - 0.8) {
        F.box('metal', ax, ay, 0.22, 0.8, 0.55, 0.32, 0xe8e6de);
        F.span('metal', ax - 0.3, ax + 0.3, ay - 0.22, ay + 0.22, 0.38, 0.385, 0x9a9a96);
        F.quad('plaster', [ax - 0.06, 1.2, 0.007], [ax + 0.06, 1.2, 0.007], [ax + 0.04, ay - 0.3, 0.007], [ax - 0.04, ay - 0.3, 0.007], wall.clone().multiplyScalar(0.8));
      }
    }
  });
}

export const STOREY = 3.0;
export const groundFloor = (s: Pick<HouseSpec, 'ground'>): number => (s.ground === 'shop' ? 3.4 : 3.1);

/** The lit look of a window at night: warm, a television's blue, or dark. */
function room(r: () => number): Color {
  const k = r();
  if (k < 0.42) return new Color(0, 0, 0);
  if (k < 0.85) return new Color(1.0, 0.72, 0.42).multiplyScalar(0.6 + r() * 0.5);
  if (k < 0.93) return new Color(0.95, 0.95, 0.85).multiplyScalar(0.7);
  return new Color(0.45, 0.6, 1.0).multiplyScalar(0.7);
}

/** One window, set into the wall between `y0` and `y1`; the wall strips round it are the caller's. */
function windowPane(F: Frame, x0: number, x1: number, y0: number, y1: number, r: () => number, wall: Color, o: { shutters: number; grille: boolean; balcony: boolean }): void {
  F.quad('glass', [x0, y0, -0.2], [x1, y0, -0.2], [x1, y1, -0.2], [x0, y1, -0.2], room(r));
  // Frame and a middle bar.
  const fc = r() < 0.6 ? 0xe8e4da : 0x6a5a48;
  F.span('paint', x0, x1, y0, y0 + 0.05, -0.22, -0.16, fc, 5);
  F.span('paint', x0, x1, y1 - 0.05, y1, -0.22, -0.16, fc, 5);
  F.span('paint', (x0 + x1) / 2 - 0.025, (x0 + x1) / 2 + 0.025, y0, y1, -0.22, -0.17, fc, 5);
  if (!o.balcony) F.span('stone', x0 - 0.06, x1 + 0.06, y0 - 0.07, y0, -0.25, 0.08, vary(0xd8d0c0, r, 0.04));
  const w = x1 - x0;
  if (o.shutters > 0) {
    const sc = vary(pick(SHUTTERS, r), r, 0.08);
    if (o.shutters === 1) {
      // Open, folded back flat against the wall either side.
      F.span('wood', x0 - w / 2 - 0.02, x0 - 0.02, y0, y1, 0, 0.04, sc);
      F.span('wood', x1 + 0.02, x1 + w / 2 + 0.02, y0, y1, 0, 0.04, sc);
      // The louvres: thin strips seen only from the front, so a quad each (a box's five faces cost a fifth of the town's triangle budget).
      const lv = sc.clone().multiplyScalar(0.8);
      for (const a of [x0 - w / 2, x1 + 0.04]) for (let k = 1; k < 6; k++) front(F, 'wood', a, a + w / 2 - 0.06, y0 + (k * (y1 - y0)) / 6, y0 + (k * (y1 - y0)) / 6 + 0.025, 0.06, lv);
    } else {
      // Closed or half closed: louvres over the glass.
      const top = o.shutters === 2 ? y1 : y0 + (y1 - y0) * (0.4 + r() * 0.4);
      F.span('wood', x0, x1, y0, top, -0.14, -0.1, sc);
      const lv = sc.clone().multiplyScalar(0.78);
      for (let y = y0 + 0.08; y < top - 0.04; y += 0.1) front(F, 'wood', x0 + 0.03, x1 - 0.03, y, y + 0.03, -0.07, lv);
    }
  }
  if (o.grille) for (let k = 1; k < 5; k++) F.rod('metal', [x0 + (k * w) / 5, y0, 0.03], [x0 + (k * w) / 5, y1, 0.03], 0.012, 0x2a2a2a, 4);
  void wall;
}

/** A line of washing between two points of the front, out in front of it. */
export function washing(F: Frame, x0: number, x1: number, y: number, z: number, r: () => number): void {
  F.rod('metal', [x0, y, z], [x1, y, z], 0.006, 0xd8d8d8, 3);
  let x = x0 + 0.15;
  while (x < x1 - 0.35) {
    const w = 0.3 + r() * 0.35;
    const h = 0.35 + r() * 0.5;
    const c = pick(WASHING, r);
    const s = (r() - 0.5) * 0.08;
    F.quad('cloth', [x, y - h, z + s], [x + w, y - h, z + s], [x + w, y, z], [x, y, z], c);
    // A football shirt's stripe now and then.
    if (r() < 0.3) F.quad('cloth', [x + w * 0.4, y - h, z + s + 0.004], [x + w * 0.6, y - h, z + s + 0.004], [x + w * 0.6, y, z + 0.004], [x + w * 0.4, y, z + 0.004], c === 0xf2f2ee ? 0xd8202a : 0xf2f2ee);
    x += w + 0.1 + r() * 0.15;
  }
}

/** A satellite dish on a short mast, facing up and south-west. */
function dish(F: Frame, x: number, y: number, z: number, r: () => number): void {
  F.rod('metal', [x, y, z], [x, y + 0.7, z], 0.025, 0x9a9a9a);
  const g = new CylinderGeometry(0.42 + r() * 0.15, 0.06, 0.16, 12, 1, true).rotateX(-0.9).rotateY(r() * 6.28).translate(x, y + 0.85, z);
  F.geo('metal', g, 0xe8e8e2);
}

/** A rooftop solar water heater: a tilted panel and its white tank. */
function solar(F: Frame, x: number, y: number, z: number, turn: number): void {
  const c = Math.cos(turn);
  const s = Math.sin(turn);
  const P = (lx: number, ly: number, lz: number): [number, number, number] => [x + lx * c + lz * s, y + ly, z - lx * s + lz * c];
  F.quad('glass', P(-0.9, 0.2, 0.7), P(0.9, 0.2, 0.7), P(0.9, 1.1, -0.3), P(-0.9, 1.1, -0.3), new Color(0.02, 0.03, 0.06));
  F.quad('metal', P(0.9, 0.18, 0.72), P(-0.9, 0.18, 0.72), P(-0.9, 1.08, -0.32), P(0.9, 1.08, -0.32), 0x9a9a9a);
  const t = new CylinderGeometry(0.24, 0.24, 1.9, 10).rotateZ(Math.PI / 2).rotateY(turn).translate(...P(0, 1.3, -0.5));
  F.geo('metal', t, 0xf0f0ec);
  for (const lx of [-0.8, 0.8]) F.rod('metal', P(lx, 0, 0.6), P(lx, 1.2, -0.5), 0.02, 0x8a8a8a);
}

const DADO = [0x2f5f8a, 0x2f6b5a, 0x8a5a3a, 0xb8a080, 0x6a8aa0, 0x9a3a2a, 0xc8b48a];
const POSTERS = [0xe9c23b, 0xf2efe6, 0x2f8a5a, 0xd8402f, 0x2f6fb3];

/**
 * What a street wall carries beside its door: a painted dado, the electricity meter and the cables
 * from it up the wall and along under the roof, a poster or two, a potted plant on the step, a number.
 * Small, so drawn only near (it is what a walker sees at arm's length).
 */
function streetFront(F: Frame, hw: number, dx: number, dw: number, wall: Color, r: () => number, gh: number, plain: boolean): void {
  const dado = r() < 0.55 ? vary(pick(DADO, r), r, 0.05) : wall.clone().multiplyScalar(0.8);
  F.batch.small(70, () => {
    for (const [a, c] of [[-hw, dx - dw / 2 - 0.12], [dx + dw / 2 + 0.12, hw]]) {
      if (c - a < 0.2) continue;
      F.span('paint', a, c, 0.4, 1.05, 0, 0.012, dado);
      F.span('paint', a, c, 1.05, 1.1, 0, 0.016, 0xf2efe6);
    }
    // The meter in its grey box, its cable up to the roof and along under the parapet.
    const side = dx > 0 ? -1 : 1;
    const mx = dx + side * (dw / 2 + 0.55);
    if (Math.abs(mx) < hw - 0.3) {
      F.span('metal', mx - 0.18, mx + 0.18, 1.5, 2.0, 0, 0.14, 0xa8aca8);
      F.span('glass', mx - 0.08, mx + 0.08, 1.72, 1.86, 0.14, 0.145, new Color(0.15, 0.18, 0.2));
      F.rod('metal', [mx, 2.0, 0.08], [mx, gh + 2.4, 0.08], 0.012, 0x1e1e1e, 3);
      F.rod('metal', [-hw, gh + 2.4, 0.1], [hw, gh + 2.35, 0.1], 0.01, 0x1e1e1e, 3);
      if (r() < 0.5) F.rod('metal', [mx, gh + 2.4, 0.1], [mx + side * 1.2, gh + 2.9, 2.5], 0.008, 0x1e1e1e, 3);
    }
    // Posters and a painted number by the door.
    if (r() < 0.55) {
      const px = dx - side * (dw / 2 + 0.5 + r() * Math.max(0, hw - Math.abs(dx) - dw / 2 - 1));
      if (Math.abs(px) < hw - 0.4) {
        const c = pick(POSTERS, r);
        F.span('paint', px - 0.25, px + 0.25, 1.35, 2.05, 0.012, 0.016, c);
        F.span('paint', px - 0.2, px + 0.2, 1.6, 1.95, 0.016, 0.019, c === 0xf2efe6 ? 0x2f6fb3 : 0xf2efe6);
        F.span('paint', px - 0.2, px + 0.2, 1.42, 1.5, 0.016, 0.019, 0x2a2a2a);
      }
    }
    F.span('paint', dx + dw / 2 + 0.15, dx + dw / 2 + 0.38, 2.0, 2.18, 0.012, 0.016, 0x2f6fb3);
    // Plants in tins and pots either side of the step.
    if (!plain && r() < 0.6) for (const k of [-1, 1]) {
      if (r() < 0.35) continue;
      const px = dx + k * (dw / 2 + 0.35);
      F.cylinder('paint', px, 0, 0.26, 0.12, 0.26, pick([0xa8583a, 0xb8b8b4, 0x3a6a9a], r), 6, 0.15);
      F.geo('paint', new SphereGeometry(0.17, 6, 3).scale(1, 1.2, 1).translate(px, 0.44, 0.26), vary(pick([0x3a7a2a, 0x4a8a3a, 0x2f6a2a], r), r, 0.06));
      if (r() < 0.4) F.geo('paint', new SphereGeometry(0.06, 5, 3).translate(px + 0.06, 0.56, 0.32), pick([0xd8303a, 0xe86a9a, 0xf2efe6], r));
    }
  });
}

/** One house. Its frame: origin at the middle of the front at street level, +z out of the front. */
export function house(batch: Batch, s: HouseSpec): void {
  const r = rng(s.seed);
  const F = new Frame(batch, s.x, s.y, s.z, s.yaw);
  const wall = vary(s.colour ?? pick(WALLS, r), r, 0.05);
  const trim = wall.clone().multiplyScalar(0.86);
  const { w, d } = s;
  const hw = w / 2;
  const gh = groundFloor(s);
  const n = Math.max(1, s.storeys);
  const H = gh + (n - 1) * STOREY;
  const recess = s.ground === 'shop' ? 2.6 : 0;
  // Body behind the front strips (and behind the shop's room).
  F.span('plaster', -hw, hw, gh, H, -d, -0.25, wall, 0);
  F.span('plaster', -hw, hw, -0.6, gh, -d, -0.25 - recess, wall);
  // A darker, scuffed plinth.
  F.span('stone', -hw - 0.01, hw + 0.01, -0.6, 0.4, -0.26, 0.03, vary(0xb8a888, r, 0.05));
  // Roof slab and parapet.
  F.span('concrete', -hw, hw, H, H + 0.16, -d, 0.03, 0xc8c2b4, 1);
  const parapet = 0.8 + r() * 0.4;
  F.span('plaster', -hw, hw, H + 0.16, H + 0.16 + parapet, -0.12, 0.03, wall, 1);
  F.span('plaster', -hw, -hw + 0.15, H + 0.16, H + 0.16 + parapet, -d, -0.12, wall);
  F.span('plaster', hw - 0.15, hw, H + 0.16, H + 0.16 + parapet, -d, -0.12, wall);
  F.span('plaster', -hw, hw, H + 0.16, H + 0.16 + parapet, -d, -d + 0.15, wall);
  // Floor bands.
  for (let f = 1; f < n; f++) {
    const y = gh + (f - 1) * STOREY;
    F.span('plaster', -hw - 0.03, hw + 0.03, y - 0.14, y + 0.06, -0.25, 0.06, trim);
  }

  // Windows on the back and the open ends, so no face of a house is blank.
  const fr = rng(s.seed + 17);
  // And at the ground, where the camera is: a painted dado, a back door or a barred window, a drain pipe.
  const gr = rng(s.seed + 29);
  const other = (x: number, z: number, yaw: number, width: number): void => {
    const O = new Frame(batch, F.wx(x, z), s.y, F.wz(x, z), yaw);
    plainWindows(O, width, gh, n, fr, wall);
    groundDress(O, width, H, gr, wall);
  };
  // The back too, whatever the row says of it: where the row behind stops short, a back stands open to a lane.
  other(0, -d, s.yaw + Math.PI, w);
  // Both ends always: a neighbour that is shorter or not as deep leaves part of an end showing, and what it covers costs little.
  other(-hw, -d / 2, s.yaw - Math.PI / 2, d);
  other(hw, -d / 2, s.yaw + Math.PI / 2, d);

  // ---- ground floor
  if (s.ground === 'shop') {
    const ox0 = -hw + 0.45;
    const ox1 = hw - 0.45;
    const top = 2.75;
    F.span('plaster', -hw, ox0, 0.4, gh, -0.25 - recess, 0, wall);
    F.span('plaster', ox1, hw, 0.4, gh, -0.25 - recess, 0, wall);
    F.span('plaster', ox0, ox1, top, gh - 0.14, -0.25, 0, wall);
    // The room: floor, a warm light on the ceiling, shelves, a counter.
    F.span('concrete', ox0, ox1, -0.2, 0.04, -0.25 - recess, 0.02, 0xb8b0a0, 1);
    F.span('glow', ox0 + 0.4, ox1 - 0.4, top - 0.06, top - 0.02, -1.6, -1.4, new Color(1, 0.9, 0.7));
    const kind = s.shop ?? pick(SHOP_KINDS, r);
    shelves(F, ox0 + 0.05, ox1 - 0.05, -0.25 - recess, r, kind);
    if (w > 4.6) counter(F, ox0 + 0.1, ox0 + Math.min(1.6, (ox1 - ox0) * 0.4), -1.0, r);
    // Rolled-up shutter, a sign board, maybe an awning, goods outside.
    F.span('metal', ox0, ox1, top, top + 0.32, -0.02, 0.26, 0x8a8c8e);
    const board = vary(pick([0x1f5f8b, 0x2f6b5a, 0x8b2f2a, 0xa5682a, 0x4a3a6b, 0x2a2a2a, 0xe9c23b], r), r, 0.05);
    F.span('paint', ox0 + 0.1, ox1 - 0.1, top + 0.36, gh - 0.18, 0.0, 0.08, board);
    // Lettering, suggested: a bright bar and dots on the board, lit at night on some.
    F.span(r() < 0.4 ? 'glow' : 'paint', ox0 + 0.4, ox0 + 0.4 + (ox1 - ox0 - 0.8) * (0.5 + r() * 0.4), top + 0.5, top + 0.58, 0.08, 0.1, r() < 0.5 ? 0xf2efe6 : 0xffd27a);
    if (r() < 0.6 && !s.plain) {
      // Above the passer-by's head, not in her face: the hem is never under 2.85 m, the cloth reaches out at most
      // 0.8 m, its stripes are a hand wide and the valance is scalloped in the second colour with a white trim.
      // A third are rolled up on their bar for the hour.
      const [a, b] = pick(AWNINGS, r);
      const hi = gh - 0.22;
      const stripes = Math.max(6, Math.round((ox1 - ox0) / 0.25));
      const sx = (i: number): number => ox0 + ((ox1 - ox0) * i) / stripes;
      if (r() < 0.33) {
        // Rolled up on its bar: a slim roll of the striped canvas, the stripes running round it, and a
        // short flap of the hem left hanging from it.
        const roll = 0.085;
        for (let i = 0; i < stripes; i++) {
          const g = new CylinderGeometry(roll, roll, sx(i + 1) - sx(i), 8, 1, i > 0 && i < stripes - 1).rotateZ(Math.PI / 2).translate((sx(i) + sx(i + 1)) / 2, hi - 0.1, 0.16);
          F.geo('cloth', g, i % 2 ? a : b);
          F.quad('cloth', [sx(i), hi - 0.1 - roll - 0.12, 0.16 + roll * 0.9], [sx(i + 1), hi - 0.1 - roll - 0.12, 0.16 + roll * 0.9], [sx(i + 1), hi - 0.1, 0.16 + roll], [sx(i), hi - 0.1, 0.16 + roll], i % 2 ? a : b);
        }
        for (const x of [ox0 + 0.05, ox1 - 0.05]) F.rod('metal', [x, hi, 0.03], [x, hi - 0.1, 0.18], 0.015, 0x555555);
      } else {
        const out = Math.min(s.out ?? 0.8, 0.8);
        const lo = Math.max(2.85, hi - 0.55);
        // Each stripe sags a little between the bar and the front rail, and the cloth is folded at every
        // other seam, so it reads as canvas, not a painted board.
        for (let i = 0; i < stripes; i++) {
          const ya = (k: number): number => (k % 2 ? 0.03 : 0); const fold = (k: number): number => (k % 2 ? -0.025 : 0.0);
          const mid = (k: number): V3 => [sx(k), hi + (lo - hi) * 0.55 - 0.05 - ya(k), 0.05 + (out - 0.05) * 0.55 + fold(k)];
          const c = i % 2 ? a : b;
          F.quad('cloth', [sx(i), hi, 0.05], mid(i), mid(i + 1), [sx(i + 1), hi, 0.05], c);
          F.quad('cloth', mid(i), [sx(i), lo, out], [sx(i + 1), lo, out], mid(i + 1), c);
        }
        // The valance: a short skirt with a scalloped hem, in the dark colour with a pale band.
        const fall = 0.2;
        F.quad('cloth', [ox0, lo - fall * 0.55, out], [ox1, lo - fall * 0.55, out], [ox1, lo, out], [ox0, lo, out], a);
        for (let i = 0; i < stripes; i++) {
          const x0 = sx(i); const x1 = sx(i + 1); const xm = (x0 + x1) / 2;
          F.tri('cloth', [x0, lo - fall * 0.55, out], [x1, lo - fall * 0.55, out], [xm, lo - fall, out], a);
        }
        F.span('cloth', ox0, ox1, lo - 0.08, lo - 0.05, out + 0.003, out + 0.006, 0xf2efe6, 0);
        for (const x of [ox0 + 0.04, ox1 - 0.04]) F.rod('metal', [x, hi - 0.4, 0.02], [x, lo + 0.02, out - 0.02], 0.012, 0x555555);
      }
    }
    batch.small(70, () => {
      if (kind === 'clothes' || kind === 'towels' || kind === 'lamps' || kind === 'souvenir' || kind === 'household') hanging(F, ox0 + 0.1, ox1 - 0.1, 0.1, 2.68, r, kind);
      display(F, ox0, ox1, s.out ?? 0.9, r, kind);
    });
  } else {
    // A door in a shallow recess with a step, and small windows with grilles.
    const dx = (r() - 0.5) * Math.max(0, w - 2.6);
    const dw = 1.05 + r() * 0.2;
    F.span('plaster', -hw, dx - dw / 2, 0.4, gh - 0.14, -0.25, 0, wall);
    F.span('plaster', dx + dw / 2, hw, 0.4, gh - 0.14, -0.25, 0, wall);
    F.span('plaster', dx - dw / 2, dx + dw / 2, 2.25, gh - 0.14, -0.25, 0, wall);
    F.span('plaster', -hw, hw, 0, 0.4, -0.25, 0, wall);
    const dc = vary(pick(DOORS, r), r, 0.06);
    F.span('metal', dx - dw / 2, dx + dw / 2, 0, 2.25, -0.3, -0.22, dc);
    for (const y of [0.5, 1.2, 1.9]) F.span('metal', dx - dw / 2 + 0.08, dx + dw / 2 - 0.08, y, y + 0.05, -0.22, -0.19, dc.clone().multiplyScalar(0.7));
    F.span('concrete', dx - dw / 2 - 0.2, dx + dw / 2 + 0.2, -0.2, 0.14, 0, 0.3, 0xb8b0a0);
    F.span('stone', dx - dw / 2 - 0.12, dx + dw / 2 + 0.12, 2.25, 2.4, -0.25, 0.06, trim);
    // A lamp over the door, lit at night.
    F.box('glow', dx, 2.6, 0.12, 0.16, 0.2, 0.16, new Color(1, 0.8, 0.5), 0, 0);
    // Small windows either side.
    for (const side of [-1, 1]) {
      const cx = side < 0 ? (-hw + dx - dw / 2) / 2 : (hw + dx + dw / 2) / 2;
      const room0 = side < 0 ? dx - dw / 2 - -hw : hw - (dx + dw / 2);
      if (room0 < 1.4) continue;
      const ww = Math.min(1.0, room0 - 0.6);
      F.quad('glass', [cx - ww / 2, 1.3, -0.02], [cx + ww / 2, 1.3, -0.02], [cx + ww / 2, 2.1, -0.02], [cx - ww / 2, 2.1, -0.02], room(r));
      for (let k = 0; k <= 4; k++) F.rod('metal', [cx - ww / 2 + (k * ww) / 4, 1.28, 0.06], [cx - ww / 2 + (k * ww) / 4, 2.12, 0.06], 0.012, 0x2a2a2a, 4);
      F.span('stone', cx - ww / 2 - 0.05, cx + ww / 2 + 0.05, 1.24, 1.3, -0.02, 0.1, trim);
    }
    streetFront(F, hw, dx, dw, wall, r, gh, s.plain ?? false);
  }

  // ---- upper floors
  const nw = Math.max(1, Math.floor((w - 0.6) / 2.4));
  const ww = 1.0 + r() * 0.35;
  const shut = r();
  for (let f = 1; f < n; f++) {
    const y0 = gh + (f - 1) * STOREY;
    const balcony = !s.plain && f >= 1 && r() < 0.45 && w > 4.4;
    const xs = Array.from({ length: nw }, (_, i) => -hw + (w * (i + 0.5)) / nw);
    const sill = balcony ? 0.05 : 0.9;
    const head = 2.3;
    // Wall strips: below, above, and piers between the openings.
    F.span('plaster', -hw, hw, y0 + 0.06, y0 + sill, -0.25, 0, wall);
    F.span('plaster', -hw, hw, y0 + head, y0 + STOREY - 0.14, -0.25, 0, wall);
    let last = -hw;
    for (const x of xs) {
      const half = balcony ? Math.min(0.55, ww / 2) : ww / 2;
      F.span('plaster', last, x - half, y0 + sill, y0 + head, -0.25, 0, wall);
      last = x + half;
      const o = { shutters: shut < 0.55 ? (r() < 0.7 ? 1 : 2) : shut < 0.8 ? 3 : 0, grille: f === 1 && r() < 0.35, balcony };
      windowPane(F, x - half, x + half, y0 + sill, y0 + head, r, wall, o);
      // An air conditioner under some windows.
      if (!balcony && r() < 0.18) F.span('metal', x - 0.4, x + 0.4, y0 + 0.25, y0 + 0.75, 0, 0.32, 0xe8e8e4);
    }
    F.span('plaster', last, hw, y0 + sill, y0 + head, -0.25, 0, wall);
    if (balcony) {
      const bx0 = -hw + 0.3;
      const bx1 = hw - 0.3;
      F.span('concrete', bx0, bx1, y0 - 0.12, y0 + 0.06, 0, 1.05, 0xc8c2b4, 0);
      if (r() < 0.5) {
        // A solid plastered parapet.
        F.span('plaster', bx0, bx1, y0 + 0.06, y0 + 1.0, 0.92, 1.05, wall);
        for (const x of [bx0, bx1 - 0.13]) F.span('plaster', x, x + 0.13, y0 + 0.06, y0 + 1.0, 0, 0.92, wall);
      } else {
        // Iron railing.
        const rc = pick([0x2a2a2a, 0x2f4a5a, 0xe8e4da, 0x4a3a2a], r);
        F.span('metal', bx0, bx1, y0 + 0.98, y0 + 1.03, 0.97, 1.03, rc);
        // Bars seen from the street: a thin quad each, facing out (front and sides).
        for (let x = bx0 + 0.06; x < bx1; x += 0.14) front(F, 'metal', x - 0.01, x + 0.01, y0 + 0.06, y0 + 0.98, 1.0, rc);
        for (const [x, s] of [[bx0, -1], [bx1, 1]] as const) for (let z = 0.1; z < 1.0; z += 0.14) {
          F.quad('metal', [x, y0 + 0.06, z + 0.01 * s], [x, y0 + 0.06, z - 0.01 * s], [x, y0 + 0.98, z - 0.01 * s], [x, y0 + 0.98, z + 0.01 * s], rc);
        }
      }
      batch.small(80, () => {
        if (r() < 0.6) washing(F, bx0 + 0.1, bx1 - 0.1, y0 + 1.75, 0.8, r);
        if (r() < 0.5) F.cylinder('paint', bx1 - 0.4, y0 + 0.06, 0.6, 0.16, 0.3, 0xa8583a, 8, 0.2);
        if (r() < 0.3) dish(F, bx0 + 0.4, y0 + 0.06, 0.6, r);
      });
    } else if (!s.plain && r() < 0.22) {
      batch.small(80, () => washing(F, -hw + 0.3, hw - 0.3, y0 + 2.6, 0.4, r));
    }
  }

  // ---- the roof: an unfinished floor, or tanks, dishes and a heater
  const roofY = H + 0.16;
  if (s.unfinished) {
    const grey = 0x9a9890;
    const cols = [-hw + 0.2, w > 6 ? 0 : null, hw - 0.2].filter((x): x is number => x !== null);
    const deps = [-0.3, -d + 0.3];
    const ch = 2.4 + r() * 0.5;
    for (const x of cols) for (const z of deps) {
      F.span('concrete', x - 0.16, x + 0.16, roofY, roofY + ch, z - 0.16, z + 0.16, grey);
      for (const [a, b] of [[-0.08, -0.08], [0.08, -0.08], [-0.08, 0.08], [0.08, 0.08]]) F.rod('metal', [x + a, roofY + ch, z + b], [x + a + (r() - 0.5) * 0.12, roofY + ch + 0.6 + r() * 0.5, z + b + (r() - 0.5) * 0.12], 0.009, 0x6a3a2a, 3);
    }
    // Brick infill on part of the back and one side.
    const bh = 0.8 + r() * (ch - 0.8);
    F.span('brick', -hw + 0.36, hw - 0.36, roofY, roofY + bh, -d + 0.2, -d + 0.4, 0xffffff);
    if (r() < 0.6) F.span('brick', (r() < 0.5 ? -hw : hw - 0.25), (r() < 0.5 ? -hw + 0.25 : hw), roofY, roofY + bh * 0.7, -d + 0.4, -0.4, 0xffffff);
    // A beam at the top of the front columns on some.
    if (r() < 0.5) F.span('concrete', -hw + 0.04, hw - 0.04, roofY + ch, roofY + ch + 0.3, -0.46, -0.14, grey);
  } else {
    batch.small(110, () => {
      if (r() < 0.75) {
        const tx = (r() - 0.5) * (w - 1.6);
        F.cylinder('paint', tx, roofY, -d * 0.6, 0.45, 0.95, pick([0x2a2a2a, 0xe8e4da, 0x3a6a9a], r), 10);
      }
      if (r() < 0.65) dish(F, (r() - 0.5) * (w - 1.2), roofY, -d * 0.3, r);
      if (r() < 0.4 && w > 4.5) solar(F, (r() - 0.5) * (w - 2.4), roofY, -d * 0.5, Math.PI + (r() - 0.5) * 0.4);
      if (r() < 0.35) washing(F, -hw + 0.5, hw - 0.5, roofY + 1.7, -d * 0.4, r);
    });
    // A stairwell hut on the roof of taller houses.
    if (n >= 3 && r() < 0.6) {
      const sx = (r() < 0.5 ? -1 : 1) * (hw - 1.3);
      F.span('plaster', sx - 1.1, sx + 1.1, roofY, roofY + 2.4, -d + 0.2, -d + 2.8, wall);
      F.span('concrete', sx - 1.2, sx + 1.2, roofY + 2.4, roofY + 2.55, -d + 0.1, -d + 2.9, 0xc8c2b4, 1);
    }
  }
}

/** Cut a row of plots into houses, skipping its gaps. Returns the houses made, for collision and lights. */
export function houseRow(batch: Batch, b: OpenBuild, row: HouseRow, o: { storeys: [number, number]; shops: number; seed: number; out?: number; unfinished?: number }): HouseSpec[] {
  const r = rng(o.seed);
  const along = Math.abs(Math.sin(row.face)) < 0.5;
  const [a0, a1] = along ? [row.x0, row.x1] : [row.z0, row.z1];
  const depth = along ? row.z1 - row.z0 : row.x1 - row.x0;
  const made: HouseSpec[] = [];
  let a = a0;
  while (a < a1 - 3.5) {
    const gap = row.skip?.find(([g0, g1]) => a + 0.01 >= g0 && a < g1);
    if (gap) { a = gap[1]; continue; }
    const nextGap = row.skip?.filter(([g0]) => g0 > a).sort((p, q) => p[0] - q[0])[0];
    const limit = Math.min(a1, nextGap ? nextGap[0] : Infinity);
    let w = 5 + r() * 4.2;
    if (limit - (a + w) < 3.5) w = limit - a;
    if (w < 3.5) { a = limit; continue; }
    const mid = a + w / 2;
    // The front's middle and the way it faces.
    const fx = along ? mid : row.face > 0 ? row.x1 : row.x0;
    const fz = along ? (Math.cos(row.face) > 0 ? row.z1 : row.z0) : mid;
    const d = Math.min(depth, 8 + r() * 7);
    const storeys = o.storeys[0] + Math.floor(r() * (o.storeys[1] - o.storeys[0] + 1));
    // The first and last house before a gap show their ends (which is left and right depends on the way the row faces).
    const first = a === a0 || !!row.skip?.some(([, g1]) => Math.abs(g1 - a) < 0.01);
    const last = a + w >= limit - 0.01;
    const flip = along ? Math.cos(row.face) > 0 : Math.sin(row.face) < 0;
    const spec: HouseSpec = {
      x: fx, z: fz, y: ground(fx, fz), yaw: row.face, w: w - 0.02, d, storeys,
      seed: Math.floor(r() * 1e9), ground: r() < o.shops ? 'shop' : r() < 0.85 ? 'door' : 'blank',
      unfinished: r() < (o.unfinished ?? 0.4), out: o.out,
      faces: { back: depth - d > 1 || row.id === 'north-back' || row.id.startsWith('gabal') || row.id.startsWith('madrasa-w'), left: flip ? first : last, right: flip ? last : first },
    };
    house(batch, spec);
    // Solid for people and the camera.
    const cx = fx - Math.sin(row.face) * d / 2;
    const cz = fz - Math.cos(row.face) * d / 2;
    b.world.box(`house-${row.id}-${made.length}`, cx, cz, along ? w : d, along ? d : w, { y1: spec.y + groundFloor(spec) + (storeys - 1) * STOREY, camera: true });
    made.push(spec);
    a += w;
  }
  return made;
}

/** Per row: how tall, how many shops, how far goods may stand out. */
export const ROW_STYLE: Record<string, { storeys: [number, number]; shops: number; out?: number; unfinished?: number }> = {
  'souk-s': { storeys: [2, 4], shops: 0.7, out: 0.8 },
  'souk-n': { storeys: [2, 4], shops: 0.65, out: 0.8 },
  'north-back': { storeys: [2, 5], shops: 0.1, unfinished: 0.55 },
  'lane-n': { storeys: [2, 3], shops: 1, out: 0.5 },
  'lane-s': { storeys: [2, 3], shops: 1, out: 0.5 },
  'balad-1': { storeys: [1, 3], shops: 0.25 },
  'balad-2': { storeys: [1, 3], shops: 0.25 },
  'balad-3': { storeys: [1, 3], shops: 0.2 },
  'corniche-w0': { storeys: [3, 5], shops: 0.8, out: 1.2, unfinished: 0.3 },
  'corniche-w1': { storeys: [3, 5], shops: 0.75, out: 1.2, unfinished: 0.3 },
  'madrasa-e': { storeys: [2, 4], shops: 0.4, out: 0.8 },
  'madrasa-w': { storeys: [2, 4], shops: 0.35, out: 0.8 },
  'madrasa-w2': { storeys: [2, 4], shops: 0.3, out: 0.8 },
  'mid-1': { storeys: [2, 4], shops: 0.15 },
  'mid-2': { storeys: [2, 4], shops: 0.15 },
  'mid-3': { storeys: [2, 4], shops: 0.15 },
  'mid-4': { storeys: [2, 4], shops: 0.2 },
  'gabal-s': { storeys: [1, 3], shops: 0.3, out: 0.8, unfinished: 0.6 },
};

/** Every row of the plan. */
export function allHouses(batch: Batch, b: OpenBuild): HouseSpec[] {
  return HOUSE_ROWS.flatMap((row, i) => houseRow(batch, b, row, { ...(ROW_STYLE[row.id] ?? { storeys: [2, 3], shops: 0.2 }), seed: 1000 + i * 77 }));
}
