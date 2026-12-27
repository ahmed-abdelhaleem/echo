import { Color } from 'three';
import { Frame, rng } from './batch';
import { INK, paneColour } from './materials';
import { pillow, roll, sub } from './snowy';

/**
 * One front of the Royal Palace, in a frame whose plane z = 0 faces +z, x running 0..w along it
 * and y = 0 at the floor of the ground storey: a granite plinth, a rusticated ground storey of
 * dressed blocks with deep joints and voussoired arches over its windows, smooth upper storeys
 * in the palace's warm render with tall windows in stone surrounds (pediments on the main floor,
 * cornice caps above, small mezzanine windows under the roof), pilaster strips every few bays,
 * string courses, a heavy cornice on modillions, a balustrade, and in the middle a great portal
 * between paired columns. Snow lies on sills, string courses and the cornice. A sentry box stands
 * beside the portal.
 */

export interface PalaceSpec {
  w: number;
  /** Where the walls start below the ground storey's floor (negative): the lowest ground along the front, less a little. */
  base: number;
  /** Ground height under the portal's middle, relative to the floor (for its steps). */
  portalGround: number;
  seed: number;
  /** Lit share of the windows at this side (the rest dark or dim). */
  lit: number;
  sentry: boolean;
}

const RENDER = new Color(0xd6b48e);
const STONE = new Color(0xc9b59a);
const STONE_D = new Color(0xb19c80);
const JOINT = new Color(0x6f6252);
const GROUND_H = 5.4;
const FLOOR_H = [5.0, 4.4, 3.2];
export const PALACE_EAVES = GROUND_H + FLOOR_H[0] + FLOOR_H[1] + FLOOR_H[2];

/** Where along a front of width w the portal's middle and the sentry box stand, and how far out the sentry box is. */
export function palacePortal(w: number): { portal: number; sentry: number; out: number; size: number } {
  const bays = Math.max(3, Math.floor(w / 3.6));
  const pitch = w / bays;
  const portal = (Math.floor(bays / 2) + 0.5) * pitch;
  return { portal, sentry: portal + 4.4 / 2 + 2.4, out: 0.95, size: 1.0 };
}

/** A flat arch of `n` voussoirs over an opening `width` wide whose head is at y: joints radiate from a point below. */
function fan(F: Frame, cx: number, y: number, width: number, height: number, n: number, z: number, colour: Color, r: () => number): void {
  const focus = y - width * 1.1;
  const at = (x: number, yy: number): number => cx + (x - cx) * ((yy - focus) / (y - focus));
  for (let k = 0; k < n; k++) {
    const a = cx - width / 2 + (k / n) * width + 0.012;
    const c = cx - width / 2 + ((k + 1) / n) * width - 0.012;
    const top = y + height + (k === Math.floor(n / 2) ? 0.06 : 0);
    const col = colour.clone().multiplyScalar(0.94 + 0.12 * r());
    F.quad('stone', [a, y, z], [c, y, z], [at(c, top), top, z], [at(a, top), top, z], col);
    F.quad('stone', [at(a, top), top, z], [at(c, top), top, z], [at(c, top), top, -0.02], [at(a, top), top, -0.02], col);
    F.quad('stone', [a, y, -0.02], [c, y, -0.02], [c, y, z], [a, y, z], col.clone().multiplyScalar(0.8));
  }
}

export function palaceFront(F: Frame, o: PalaceSpec): void {
  const r = rng(o.seed);
  const w = o.w;
  const bay = 3.6;
  const bays = Math.max(3, Math.floor(w / bay));
  const pitch = w / bays;
  const mid = Math.floor(bays / 2);
  const portalW = 4.4;
  const portal = (b: number): boolean => b === mid;
  // The wall behind everything, from its foot to the eaves: joints show this colour on the ground storey.
  F.face('lime', 0, o.base, w, GROUND_H, -0.02, JOINT);
  // ---- plinth: dressed granite with a sloped top.
  const plinth = 1.0;
  for (let x = 0; x < w - 0.01; x += 2.4) {
    const x1 = Math.min(w, x + 2.4);
    if (portal(Math.floor((x + x1) / 2 / pitch)) && Math.abs((x + x1) / 2 - (mid + 0.5) * pitch) < portalW / 2 + 0.6) continue;
    F.box('stone', (x + x1) / 2, (o.base + plinth) / 2, 0.1, x1 - x - 0.03, plinth - o.base, 0.24, new Color(INK.granite).multiplyScalar(0.92 + 0.12 * r()), 0, 2);
    F.quad('stone', [x, plinth, 0.22], [x1, plinth, 0.22], [x1, plinth + 0.12, -0.02], [x, plinth + 0.12, -0.02], new Color(INK.granite).multiplyScalar(1.05));
  }
  // ---- the ground storey: courses of blocks between the windows, voussoirs over them.
  const course = 0.6;
  const winW = 1.35;
  const gwin = { y0: 1.5, y1: 3.9 };
  const holes: { x0: number; x1: number; y0: number; y1: number }[] = [];
  for (let b = 0; b < bays; b++) {
    const cx = (b + 0.5) * pitch;
    if (portal(b)) holes.push({ x0: cx - portalW / 2 - 0.9, x1: cx + portalW / 2 + 0.9, y0: -10, y1: GROUND_H });
    else holes.push({ x0: cx - winW / 2 - 0.05, x1: cx + winW / 2 + 0.05, y0: gwin.y0 - 0.25, y1: gwin.y1 + 0.75 });
  }
  let row = 0;
  for (let y = plinth + 0.12; y < GROUND_H - 0.3; y += course, row++) {
    const y1 = Math.min(y + course - 0.05, GROUND_H - 0.35);
    let x = row % 2 ? -0.6 : 0;
    while (x < w) {
      const len = 1.1 + 0.6 * r();
      let a = Math.max(0, x);
      let c = Math.min(w, x + len);
      x += len + 0.05;
      const cy = (y + y1) / 2;
      for (const h of holes) {
        if (cy > h.y0 && cy < h.y1 && c > h.x0 && a < h.x1) {
          if (a < h.x0) c = Math.min(c, h.x0); else if (c > h.x1) a = Math.max(a, h.x1); else { c = a; }
        }
      }
      if (c - a < 0.15) continue;
      F.box('stone', (a + c) / 2, cy, 0.05, c - a, y1 - y, 0.12, (r() < 0.5 ? STONE : STONE_D).clone().multiplyScalar(0.95 + 0.1 * r()), 0, 2);
    }
  }
  // The rusticated band's cap: a string course with snow on it.
  F.box('stone', w / 2, GROUND_H - 0.15, 0.12, w + 0.1, 0.32, 0.36, STONE);
  roll(F, [0, GROUND_H + 0.03, 0.18], [w, GROUND_H + 0.03, 0.18], 0.07, o.seed + 1, [0, 1], { step: 0.7, gaps: 0.08 });
  // ---- windows of the ground storey: deep reveals, a voussoired arch of blocks, a keystone.
  const reveal = (x0: number, x1: number, y0: number, y1: number, depth: number, seed: number, frame: Color): void => {
    F.face('glass', x0, y0, x1, y1, -depth, paneColour(seed, x1 - x0, y1 - y0), false, [[0, 0], [x1 - x0, 0], [x1 - x0, y1 - y0], [0, y1 - y0]]);
    F.quad('lime', [x0, y0, 0], [x0, y0, -depth], [x0, y1, -depth], [x0, y1, 0], frame);
    F.quad('lime', [x1, y0, -depth], [x1, y0, 0], [x1, y1, 0], [x1, y1, -depth], frame);
    F.quad('lime', [x0, y1, 0], [x0, y1, -depth], [x1, y1, -depth], [x1, y1, 0], frame);
    F.quad('stone', [x0, y0, -depth], [x0, y0, 0.0], [x1, y0, 0.0], [x1, y0, -depth], frame);
  };
  const seedOf = (): number => (r() < o.lit ? 0.004 + r() * 0.99 : r() < 0.5 ? 0 : 0.004 + r() * 0.99);
  for (let b = 0; b < bays; b++) {
    if (portal(b)) continue;
    const cx = (b + 0.5) * pitch;
    const x0 = cx - winW / 2;
    const x1 = cx + winW / 2;
    reveal(x0, x1, gwin.y0, gwin.y1, 0.45, seedOf(), STONE_D);
    // Sill on two little brackets, snow on it.
    F.box('stone', cx, gwin.y0 - 0.08, 0.12, winW + 0.4, 0.16, 0.3, STONE);
    for (const s of [-1, 1]) F.box('stone', cx + s * (winW / 2 + 0.05), gwin.y0 - 0.3, 0.08, 0.16, 0.3, 0.2, STONE_D);
    pillow(sub(F, cx, gwin.y0, 0.12), winW + 0.34, 0.3, 0.08, o.seed + b * 7);
    // A flat arch of voussoirs fanning from a point below, a keystone proud of them.
    F.batch.small(90, () => fan(F, cx, gwin.y1, winW + 0.3, 0.6, 5, 0.1, STONE, r));
    F.box('stone', cx, gwin.y1 + 0.4, 0.13, 0.32, 0.8, 0.12, STONE.clone().multiplyScalar(1.08));
  }
  // ---- the portal: a deep arched gateway between paired columns, an entablature, steps down.
  {
    const cx = (mid + 0.5) * pitch;
    const pw = portalW;
    const ph = 4.6;
    const g = Math.min(0, o.portalGround);
    F.face('glass', cx - pw / 2, g, cx + pw / 2, ph, -2.6, paneColour(0, pw, ph - g), false, [[0, 0], [pw, 0], [pw, ph - g], [0, ph - g]]);
    F.quad('lime', [cx - pw / 2, g, 0], [cx - pw / 2, g, -2.6], [cx - pw / 2, ph, -2.6], [cx - pw / 2, ph, 0], STONE_D.clone().multiplyScalar(0.7));
    F.quad('lime', [cx + pw / 2, g, -2.6], [cx + pw / 2, g, 0], [cx + pw / 2, ph, 0], [cx + pw / 2, ph, -2.6], STONE_D.clone().multiplyScalar(0.7));
    F.quad('lime', [cx - pw / 2, ph, 0], [cx - pw / 2, ph, -2.6], [cx + pw / 2, ph, -2.6], [cx + pw / 2, ph, 0], STONE_D.clone().multiplyScalar(0.55));
    // Great doors of dark oak, folded back inside.
    F.box('wood', cx - pw / 2 + 0.15, (g + ph) / 2, -1.4, 0.12, ph - g - 0.2, 2.0, 0x3a2618);
    F.box('wood', cx + pw / 2 - 0.15, (g + ph) / 2, -1.4, 0.12, ph - g - 0.2, 2.0, 0x3a2618);
    // A flat arch of big voussoirs over the opening and a carved keystone.
    fan(F, cx, ph, pw + 0.4, 0.95, 9, 0.12, STONE, r);
    F.box('stone', cx, ph + 0.55, 0.18, 0.55, 1.1, 0.16, STONE.clone().multiplyScalar(1.1));
    for (const s of [-1, 1]) {
      // Paired columns on pedestals.
      for (const off of [0.55, 1.35]) {
        const x = cx + s * (pw / 2 + off);
        F.box('stone', x, g + 0.7, 0.45, 0.8, 1.4 - g * 0, 0.8, INK.granite);
        F.cylinder('stone', x, 1.4, 0.45, 0.3, GROUND_H + FLOOR_H[0] - 1.9, STONE.clone().multiplyScalar(1.05), 12, 0.26);
        F.box('stone', x, GROUND_H + FLOOR_H[0] - 0.35, 0.45, 0.78, 0.3, 0.78, STONE);
      }
    }
    // Entablature over the columns, a balcony on it with snow.
    const ey = GROUND_H + FLOOR_H[0] - 0.2;
    F.box('stone', cx, ey + 0.4, 0.5, pw + 4.2, 0.8, 1.0, STONE);
    F.box('stone', cx, ey + 0.9, 0.6, pw + 4.6, 0.2, 1.25, STONE.clone().multiplyScalar(1.06));
    for (let x = cx - pw / 2 - 1.9; x <= cx + pw / 2 + 1.9; x += 0.42) F.box('stone', x, ey + 1.35, 1.05, 0.16, 0.7, 0.16, STONE);
    F.box('stone', cx, ey + 1.75, 1.05, pw + 4.2, 0.12, 0.3, STONE);
    roll(F, [cx - pw / 2 - 2.1, ey + 1.83, 1.05], [cx + pw / 2 + 2.1, ey + 1.83, 1.05], 0.07, o.seed + 3, [0, 1], { step: 0.6 });
    pillow(sub(F, cx, ey + 1.0, 0.75), pw + 3.6, 0.7, 0.1, o.seed + 4);
    // Steps down to the lane where it falls away.
    if (o.portalGround < -0.12) {
      const n = Math.ceil(-o.portalGround / 0.16);
      for (let k = 0; k < n; k++) {
        const y = o.portalGround + (k + 1) * (-o.portalGround / n);
        F.box('stone', cx, y - 0.08, 0.3 + (n - k) * 0.17, pw + 1.2, 0.16, 0.34, INK.granite);
      }
    }
  }
  // ---- the smooth upper storeys.
  let y = GROUND_H;
  F.face('lime', 0, GROUND_H, w, PALACE_EAVES, 0, RENDER);
  for (const [f, fh] of FLOOR_H.entries()) {
    const wh = f === 0 ? 2.9 : f === 1 ? 2.4 : 1.25;
    const ww = f === 2 ? 1.05 : 1.3;
    const wy = y + (f === 2 ? 0.95 : 0.9);
    for (let b = 0; b < bays; b++) {
      const cx = (b + 0.5) * pitch;
      if (f === 0 && portal(b)) continue;
      const x0 = cx - ww / 2;
      const x1 = cx + ww / 2;
      // The glass in a reveal (the render face has no hole: the reveal stands proud in a stone surround).
      F.face('glass', x0, wy, x1, wy + wh, 0.03, paneColour(seedOf(), ww, wh), false, [[0, 0], [ww, 0], [ww, wh], [0, wh]]);
      const band = 0.2;
      F.box('stone', x0 - band / 2, wy + wh / 2, 0.1, band, wh + band, 0.16, STONE);
      F.box('stone', x1 + band / 2, wy + wh / 2, 0.1, band, wh + band, 0.16, STONE);
      F.box('stone', cx, wy + wh + band / 2, 0.1, ww + band * 2, band, 0.16, STONE);
      F.box('stone', cx, wy - 0.08, 0.14, ww + 0.55, 0.16, 0.3, STONE);
      pillow(sub(F, cx, wy, 0.14), ww + 0.5, 0.3, 0.07, o.seed + b * 13 + f);
      if (f === 0) {
        // Pediments on the main floor: triangular and segmental by turns, on a cornice.
        const py = wy + wh + band;
        F.box('stone', cx, py + 0.08, 0.16, ww + 0.8, 0.16, 0.34, STONE);
        if (b % 2) F.tri('stone', [cx - ww / 2 - 0.4, py + 0.16, 0.3], [cx + ww / 2 + 0.4, py + 0.16, 0.3], [cx, py + 0.75, 0.3], STONE);
        else for (let k = 0; k < 6; k++) {
          const a0 = Math.PI * (k / 6);
          const a1 = Math.PI * ((k + 1) / 6);
          const R = ww / 2 + 0.4;
          F.quad('stone', [cx - Math.cos(a0) * R, py + 0.16 + Math.sin(a0) * 0.45, 0.3], [cx - Math.cos(a1) * R, py + 0.16 + Math.sin(a1) * 0.45, 0.3], [cx - Math.cos(a1) * R * 0.8, py + 0.16 + Math.sin(a1) * 0.3, 0.3], [cx - Math.cos(a0) * R * 0.8, py + 0.16 + Math.sin(a0) * 0.3, 0.3], STONE);
        }
        pillow(sub(F, cx, py + 0.16, 0.2), ww + 0.7, 0.3, 0.06, o.seed + b * 17);
      } else if (f === 1) {
        F.box('stone', cx, wy + wh + band + 0.06, 0.16, ww + 0.6, 0.12, 0.3, STONE);
      }
    }
    y += fh;
    if (f === 0) {
      F.box('stone', w / 2, y - 0.1, 0.1, w + 0.1, 0.2, 0.26, STONE);
      roll(F, [0, y + 0.02, 0.14], [w, y + 0.02, 0.14], 0.05, o.seed + 9, [0, 1], { step: 0.8, gaps: 0.1 });
    }
  }
  // Pilaster strips every few bays and at the corners.
  for (let b = 0; b <= bays; b += b === mid - 1 || b === mid + 1 ? 1 : 3) {
    const x = Math.min(w - 0.4, Math.max(0.4, b * pitch));
    F.box('stone', x, (GROUND_H + PALACE_EAVES) / 2, 0.08, 0.8, PALACE_EAVES - GROUND_H, 0.16, STONE.clone().multiplyScalar(0.98), 0, 2);
  }
  // The cornice: architrave, frieze, modillions, the crown moulding; snow along it.
  const E = PALACE_EAVES;
  F.box('stone', w / 2, E + 0.15, 0.12, w + 0.2, 0.3, 0.3, STONE);
  F.box('lime', w / 2, E + 0.6, 0.02, w + 0.2, 0.6, 0.1, RENDER.clone().multiplyScalar(0.96));
  F.batch.small(160, () => { for (let x = 0.3; x < w; x += 0.7) F.box('stone', x, E + 1.0, 0.35, 0.18, 0.22, 0.6, STONE); });
  F.box('stone', w / 2, E + 1.2, 0.45, w + 0.6, 0.2, 0.95, STONE.clone().multiplyScalar(1.04));
  roll(F, [-0.2, E + 1.32, 0.7], [w + 0.2, E + 1.32, 0.7], 0.12, o.seed + 11, [0, 1], { step: 0.8 });
  // Sentry box by the portal: a small house of dark boards on a step, a little window, a roof under snow.
  if (o.sentry) {
    const at = palacePortal(w);
    const S = sub(F, at.sentry, Math.min(0, o.portalGround) - 0.02, at.out);
    const q = at.size / 2;
    S.box('stone', 0, 0.06, 0, at.size + 0.2, 0.12, at.size + 0.2, INK.granite);
    S.box('paint', 0, 1.3, 0, at.size, 2.4, at.size, 0x2a3a52, 0, 1);
    for (let k = -2; k <= 2; k++) S.box('paint', k * 0.2, 1.3, q + 0.005, 0.02, 2.3, 0.02, 0x22304a);
    S.face('glass', -0.2, 1.5, 0.2, 2.0, q + 0.01, paneColour(0.37, 0.4, 0.5), false, [[0, 0], [0.4, 0], [0.4, 0.5], [0, 0.5]]);
    S.box('paint', 0, 1.25, q + 0.01, 0.5, 1.8, 0.01, 0x18202e);
    const e = q + 0.12;
    S.quad('roof', [-e, 2.5, e], [e, 2.5, e], [0, 3.0, 0], [0, 3.0, 0], INK.roof);
    S.quad('roof', [e, 2.5, -e], [-e, 2.5, -e], [0, 3.0, 0], [0, 3.0, 0], INK.roof);
    S.quad('roof', [e, 2.5, e], [e, 2.5, -e], [0, 3.0, 0], [0, 3.0, 0], INK.roof);
    S.quad('roof', [-e, 2.5, -e], [-e, 2.5, e], [0, 3.0, 0], [0, 3.0, 0], INK.roof);
    S.cylinder('snow', 0, 2.52, 0, e * 0.88, 0.4, 0xffffff, 4, 0.08);
    S.cylinder('iron', 0, 3.0, 0, 0.03, 0.35, 0xc9a34a, 5, 0.01);
  }
}
