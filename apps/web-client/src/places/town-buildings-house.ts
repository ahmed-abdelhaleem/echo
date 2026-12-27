import { Color } from 'three';
import type { TownBuild } from './town-build';
import { FINE, Frame, GLASS, rng, vary, type Batch, type MatKey } from './town-buildings-kit';
import { groundAt, type Rect } from './town-plan';

/**
 * A house built from its numbers: walls with real openings (so windows sit in reveals),
 * sills, lintels, frames, doors with steps, a roof with gutters and chimneys. Used for the
 * terraces, the backs and sides of the big blocks, the yard and anything else that is not
 * the modular kit front.
 */

export type Facing = 'n' | 's' | 'e' | 'w';
export type OpeningKind = 'window' | 'door' | 'hole' | 'stair' | 'arch';

export interface Opening {
  s0: number; s1: number; y0: number; y1: number; kind: OpeningKind;
  /** Height of the floor of the room behind, for the window's interior. */
  floor?: number;
  glass?: MatKey;
  /** Door leaf colour. */
  leaf?: number;
  /** The room behind, when it must be a lit one (a shop open late). */
  seed?: number;
}

/** One wall plane of a building: s runs along it (left to right seen from outside). */
export interface Face {
  /** Local x, z of the point s = 0 on the outer plane. */
  ox: number; oz: number;
  /** Direction of increasing s and the outward normal, in local x, z. */
  dx: number; dz: number;
  /** Turn that lines a box's +x with s and its +z with the normal. */
  turn: number;
  length: number;
}

export interface HouseSpec {
  rect: Rect;
  facing: Facing;
  floors: number;
  groundH?: number;
  floorH?: number;
  wall: 'brick' | 'render';
  tint: number;
  /** Window frames and trims. */
  trim?: number;
  door?: number;
  roof: 'slate' | 'clay' | 'flat' | 'iron';
  /** Ridge along the front ('x') or running back from it, gable to the street ('z'). */
  ridge?: 'x' | 'z';
  pitch?: number;
  seed: number;
  /** Where along the front the door is, or null for none. */
  doorAt?: number | null;
  /** Faces left without openings (party walls) or not drawn at all. */
  left?: 'auto' | 'blank' | 'none' | Opening[];
  right?: 'auto' | 'blank' | 'none' | Opening[];
  back?: 'auto' | 'blank' | 'none' | Opening[];
  front?: 'auto' | 'none' | Opening[];
  /** Ground floor of the front left open for something else, e.g. a shopfront. */
  shopFront?: boolean;
  /** A projecting bay window on the ground floor, as s0..s1 along the front. */
  bay?: [number, number];
  chimneys?: number;
  name?: string;
  /** Leave the blocker to the caller. */
  noBlock?: boolean;
  /** The front stands this far in front of the rect (a bay, a step), for blockers only. */
  y?: number;
}

export interface Built {
  frame: Frame;
  width: number;
  depth: number;
  eaves: number;
  ridge: number;
  front: Face;
  faces: Record<'front' | 'back' | 'left' | 'right', Face>;
}

const WALL_T = 0.28;
const STONE = 0xd8d0c0;

export function frameFor(batch: Batch, rect: Rect, facing: Facing, y: number, seed = 0): { frame: Frame; width: number; depth: number } {
  const { x0, x1, z0, z1 } = rect;
  const shift = (seed * 0.731) % 1;
  if (facing === 's') return { frame: new Frame(batch, x0, y, z1, 0, shift), width: x1 - x0, depth: z1 - z0 };
  if (facing === 'n') return { frame: new Frame(batch, x1, y, z0, Math.PI, shift), width: x1 - x0, depth: z1 - z0 };
  if (facing === 'e') return { frame: new Frame(batch, x1, y, z1, Math.PI / 2, shift), width: z1 - z0, depth: x1 - x0 };
  return { frame: new Frame(batch, x0, y, z0, -Math.PI / 2, shift), width: z1 - z0, depth: x1 - x0 };
}

export function facesOf(width: number, depth: number): Record<'front' | 'back' | 'left' | 'right', Face> {
  return {
    front: { ox: 0, oz: 0, dx: 1, dz: 0, turn: 0, length: width },
    back: { ox: width, oz: -depth, dx: -1, dz: 0, turn: Math.PI, length: width },
    left: { ox: 0, oz: -depth, dx: 0, dz: 1, turn: -Math.PI / 2, length: depth },
    right: { ox: width, oz: 0, dx: 0, dz: -1, turn: Math.PI / 2, length: depth },
  };
}

/** Local x, z of a point s along a face, `inset` metres inside its outer plane. */
const along = (f: Face, s: number, inset: number): [number, number] => {
  // The outward normal is (-dz, dx), so going inward is (dz, -dx).
  return [f.ox + f.dx * s + f.dz * inset, f.oz + f.dz * s - f.dx * inset];
};

/** A face from local point a to b, seen from outside with a on the left. */
export function faceFrom(ax: number, az: number, bx: number, bz: number): Face {
  const length = Math.hypot(bx - ax, bz - az);
  const dx = (bx - ax) / length;
  const dz = (bz - az) / length;
  return { ox: ax, oz: az, dx, dz, turn: Math.atan2(-dz, dx), length };
}

/** A box laid against a face: s0..s1 along it, y0..y1 up, from inset i0 to i1 (negative stands proud). */
export function onFace(F: Frame, f: Face, key: MatKey, s0: number, s1: number, y0: number, y1: number, i0: number, i1: number, colour: number | Color, skip = 0): void {
  const [x, z] = along(f, (s0 + s1) / 2, (i0 + i1) / 2);
  // The back of anything laid against a wall is never seen.
  F.box(key, x, (y0 + y1) / 2, z, Math.abs(s1 - s0), y1 - y0, Math.abs(i1 - i0), colour, f.turn, skip | 4);
}

/** A flat piece in the plane of a face at `inset`, facing out. */
export function paneOnFace(F: Frame, f: Face, key: MatKey, s0: number, s1: number, y0: number, y1: number, inset: number, colour: number | Color | [number, number, number], uvs?: [number, number][]): void {
  const a = along(f, s0, inset);
  const b = along(f, s1, inset);
  F.quad(key, [a[0], y0, a[1]], [b[0], y0, b[1]], [b[0], y1, b[1]], [a[0], y1, a[1]], colour, uvs);
}

/** A wall with rectangular holes, cut into horizontal strips so every piece is a plain box. */
export function wallWithHoles(F: Frame, f: Face, key: MatKey, tint: Color, bottom: number, top: number, holes: Opening[], thick = WALL_T): void {
  const ys = new Set<number>([bottom, top]);
  for (const h of holes) { ys.add(Math.max(bottom, Math.min(top, h.y0))); ys.add(Math.max(bottom, Math.min(top, h.y1))); }
  const levels = [...ys].sort((a, b) => a - b);
  for (let i = 0; i < levels.length - 1; i++) {
    const ya = levels[i];
    const yb = levels[i + 1];
    if (yb - ya < 1e-3) continue;
    const gaps = holes.filter((h) => h.y0 <= ya + 1e-4 && h.y1 >= yb - 1e-4).map((h) => [h.s0, h.s1] as const).sort((a, b) => a[0] - b[0]);
    let s = 0;
    for (const [g0, g1] of [...gaps, [f.length, f.length] as const]) {
      if (g0 - s > 1e-3) onFace(F, f, key, s, g0, ya, yb, 0, thick, tint, 3);
      s = Math.max(s, g1);
    }
  }
}

export interface Dress { trim: number; door: number; wall: 'brick' | 'render'; tint: Color; r: () => number }

/** Frames, glass, sills and lintels for each opening of a face. */
export function dressOpenings(F: Frame, f: Face, holes: Opening[], d: Dress): void {
  // Frames, sills and heads vanish beyond 65 m; glass and door leaves stay, or the walls would gape.
  const was = F.batch.detail;
  F.batch.detail = was || FINE;
  try { dress(F, f, holes, d); } finally { F.batch.detail = was; }
}

const solid = (F: Frame, fn: () => void): void => {
  const was = F.batch.detail;
  F.batch.detail = 0;
  fn();
  F.batch.detail = was;
};

function dress(F: Frame, f: Face, holes: Opening[], d: Dress): void {
  const trim = new Color(d.trim);
  for (const h of holes) {
    const w = h.s1 - h.s0;
    if (h.kind === 'hole') continue;
    if (h.kind === 'arch') {
      // A carriage arch: dark passage lining, a keystone band over it.
      onFace(F, f, 'stone', h.s0 - 0.15, h.s1 + 0.15, h.y1, h.y1 + 0.35, -0.03, 0.2, vary(STONE, d.r, 0.04));
      continue;
    }
    const fw = 0.07;
    if (h.kind === 'door') {
      const step = 0.16;
      onFace(F, f, 'stone', h.s0 - 0.12, h.s1 + 0.12, -0.3, step, -0.34, 0.26, vary(0xbdb6aa, d.r, 0.04), 1);
      const doorTop = Math.min(h.y1, 2.35);
      const leaf = h.leaf ?? d.door;
      solid(F, () => onFace(F, f, 'paint', h.s0 + 0.02, h.s1 - 0.02, step, doorTop, 0.2, 0.25, leaf, 4));
      // Raised panels and a brass knob, a letter plate, a number.
      for (const [a, b] of [[0.32, 1.05], [1.2, doorTop - step - 0.16]] as const) {
        if (b - a < 0.2) continue;
        for (const k of [0, 1]) onFace(F, f, 'paint', h.s0 + 0.1 + k * (w / 2 - 0.05), h.s0 + w / 2 - 0.05 + k * (w / 2 - 0.05), step + a, step + b, 0.18, 0.2, new Color(leaf).multiplyScalar(0.85));
      }
      onFace(F, f, 'chrome', h.s1 - 0.2, h.s1 - 0.14, 1.05, 1.11, 0.14, 0.18, 0xc8a050);
      onFace(F, f, 'chrome', h.s0 + w / 2 - 0.15, h.s0 + w / 2 + 0.15, 1.15, 1.2, 0.17, 0.18, 0xc8a050);
      // Door frame.
      for (const s of [h.s0, h.s1 - fw]) onFace(F, f, 'paint', s, s + fw, 0, h.y1, 0.15, 0.22, trim);
      onFace(F, f, 'paint', h.s0, h.s1, doorTop, doorTop + fw, 0.15, 0.22, trim);
      // The fanlight looks into the hall: its floor is a step below, so the ray meets wall, not ceiling.
      const seed = d.r();
      if (h.y1 - doorTop > 0.25) solid(F, () => paneOnFace(F, f, h.glass ?? 'glassA', h.s0 + fw, h.s1 - fw, doorTop + fw, h.y1, 0.2, [seed, (w + 1.4) / 10, w / 10],
        [[0.7, 1.6], [0.7 + w, 1.6], [0.7 + w, 1.6 + h.y1 - doorTop - fw], [0.7, 1.6 + h.y1 - doorTop - fw]]));
      // Reveal lining behind the step, so the opening reads as deep.
      onFace(F, f, 'dark', h.s0, h.s1, h.y1 - 0.02, h.y1, 0, 0.25, 0x2a2622);
    } else {
      const glass: MatKey = h.kind === 'stair' ? 'stair' : h.glass ?? 'glassA';
      const room = w + 1.4;
      const floor = h.floor ?? h.y0 - 0.85;
      const col: [number, number, number] = h.kind === 'stair' ? [1.0, 0.78, 0.5] : [h.seed ?? d.r(), room / 10, w / 10];
      solid(F, () => paneOnFace(F, f, glass, h.s0, h.s1, h.y0, h.y1, 0.16, col,
        [[0.7, h.y0 - floor], [0.7 + w, h.y0 - floor], [0.7 + w, h.y1 - floor], [0.7, h.y1 - floor]]));
      // Frame, a meeting rail (sash) or a centre post (casement).
      for (const s of [h.s0, h.s1 - fw]) onFace(F, f, 'paint', s, s + fw, h.y0, h.y1, 0.11, 0.17, trim, 3);
      // Rails: the face under the bottom one and over the top one lie against the reveal.
      onFace(F, f, 'paint', h.s0, h.s1, h.y0, h.y0 + fw, 0.11, 0.17, trim, 1);
      onFace(F, f, 'paint', h.s0, h.s1, h.y1 - fw, h.y1, 0.11, 0.17, trim, 2);
      // Upper floors are seen from far below: no sash rail or mullion up there.
      const low = h.y0 < 4;
      if (low && h.y1 - h.y0 > 1.1) onFace(F, f, 'paint', h.s0, h.s1, (h.y0 + h.y1) / 2 - 0.03, (h.y0 + h.y1) / 2 + 0.03, 0.1, 0.15, trim, 0);
      else if (h.y1 - h.y0 > 1.1) paneOnFace(F, f, 'paint', h.s0, h.s1, (h.y0 + h.y1) / 2 - 0.03, (h.y0 + h.y1) / 2 + 0.03, 0.1, trim);
      if (w > 1.15) onFace(F, f, 'paint', h.s0 + w / 2 - 0.025, h.s0 + w / 2 + 0.025, h.y0, h.y1, 0.12, 0.16, trim, 3);
      // Sill, proud of the wall, and the head.
      onFace(F, f, 'stone', h.s0 - 0.07, h.s1 + 0.07, h.y0 - 0.08, h.y0, -0.07, 0.17, vary(STONE, d.r, 0.04));
      if (d.wall === 'brick') onFace(F, f, 'brick', h.s0 - 0.06, h.s1 + 0.06, h.y1, h.y1 + 0.22, -0.015, 0.05, d.tint.clone().multiplyScalar(0.82), 0);
      else {
        const band = d.tint.clone().lerp(new Color(STONE), 0.5);
        onFace(F, f, 'render', h.s0 - 0.13, h.s1 + 0.13, h.y1, h.y1 + 0.14, -0.03, 0.03, band, 0);
        for (const s of [h.s0 - 0.13, h.s1]) onFace(F, f, 'render', s, s + 0.13, h.y0, h.y1, -0.03, 0.03, band, 3);
      }
      if (h.kind === 'window' && h.y0 > 2.5) upstairs(F, f, h, holes, d);
    }
  }
}

const SHUTTERS = [0x2f5a4a, 0x3a5a7a, 0x7a3a2a, 0xd8d0bc, 0x5a6a3a, 0x2a2a2a, 0x8aa0a8];
const BLOOMS = [0xd84a6a, 0xf0d040, 0xf4f0f0, 0x9a5ad0, 0xe8743a, 0xc82a3a];

/**
 * What makes one flat unlike the next: shutters on some houses, window boxes on others,
 * a small balcony with a railing and pots on a few first floors. Chosen per house from its
 * tint, so a house keeps one style; per window from the dice.
 */
function upstairs(F: Frame, f: Face, h: Opening, holes: Opening[], d: Dress): void {
  const style = (d.tint.r * 7.13 + d.tint.g * 13.7 + d.tint.b * 3.1) % 1;
  const w = h.s1 - h.s0;
  const roll = d.r();
  if (style < 0.3) {
    // Louvred shutters folded back, if the wall either side is clear.
    const sw = Math.min(w * 0.5, 0.5);
    const a = h.s0 - 0.14 - sw;
    const b = h.s1 + 0.14 + sw;
    const clear = a > 0.15 && b < f.length - 0.15 && !holes.some((o) => o !== h && o.y1 > h.y0 && o.y0 < h.y1 && o.s1 > a - 0.1 && o.s0 < b + 0.1);
    if (!clear || roll < 0.15) return;
    const col = new Color(SHUTTERS[Math.floor(style * 23) % SHUTTERS.length]).multiplyScalar(0.9 + roll * 0.2);
    for (const s of [a, h.s1 + 0.14]) {
      onFace(F, f, 'paint', s, s + sw, h.y0 - 0.02, h.y1 + 0.02, -0.06, -0.01, col, 4);
      for (let k = 1; k < 4; k++) onFace(F, f, 'paint', s + 0.05, s + sw - 0.05, h.y0 + (h.y1 - h.y0) * k / 4 - 0.02, h.y0 + (h.y1 - h.y0) * k / 4 + 0.02, -0.08, -0.06, col.clone().multiplyScalar(0.8), 5);
    }
  } else if (style < 0.62) {
    if (roll < 0.3) return;
    // A window box of flowers on the sill.
    onFace(F, f, 'timber', h.s0 + 0.02, h.s1 - 0.02, h.y0 - 0.3, h.y0 - 0.1, -0.32, -0.07, new Color(SHUTTERS[Math.floor(roll * 7) % SHUTTERS.length]), 4);
    onFace(F, f, 'leaf', h.s0 + 0.05, h.s1 - 0.05, h.y0 - 0.1, h.y0 + 0.06, -0.3, -0.09, new Color(0x3f6a2f).multiplyScalar(0.8 + roll * 0.3), 5);
    const n = Math.max(2, Math.round(w / 0.3));
    for (let k = 0; k < n; k++) {
      const s = h.s0 + (k + 0.5) * (w / n);
      onFace(F, f, 'leaf', s - 0.06, s + 0.06, h.y0 + 0.04, h.y0 + 0.15 + ((k * 7) % 3) * 0.03, -0.26, -0.14, BLOOMS[(k + Math.floor(roll * 9)) % BLOOMS.length], 5);
    }
  } else if (style > 0.84 && h.y0 < 5.2 && roll > 0.35) {
    // A shallow balcony: a stone slab, iron railing, two pots.
    const s0 = h.s0 - 0.25;
    const s1 = h.s1 + 0.25;
    onFace(F, f, 'stone', s0, s1, h.y0 - 0.95, h.y0 - 0.8, -0.62, 0, 0xd0c8b8, 4);
    const iron = 0x1e2224;
    onFace(F, f, 'metal', s0, s1, h.y0 + 0.1, h.y0 + 0.14, -0.6, -0.56, iron, 4);
    onFace(F, f, 'metal', s0, s1, h.y0 - 0.74, h.y0 - 0.7, -0.6, -0.56, iron, 4);
    for (let s = s0 + 0.02; s < s1; s += 0.14) onFace(F, f, 'metal', s, s + 0.02, h.y0 - 0.7, h.y0 + 0.1, -0.59, -0.57, iron, 7);
    for (const s of [s0 + 0.05, s1 - 0.05]) onFace(F, f, 'metal', s - 0.02, s + 0.02, h.y0 - 0.7, h.y0 + 0.1, -0.6, 0, iron, 7);
    for (const s of [s0 + 0.3, s1 - 0.3]) {
      onFace(F, f, 'clay', s - 0.12, s + 0.12, h.y0 - 0.8, h.y0 - 0.55, -0.45, -0.21, 0xb8704a, 4);
      onFace(F, f, 'leaf', s - 0.16, s + 0.16, h.y0 - 0.55, h.y0 - 0.25, -0.48, -0.18, new Color(0x4a7a32).multiplyScalar(0.8 + roll * 0.3), 4);
    }
  }
}

/** Windows in an even rhythm across a face, one row per floor, with an optional door. */
export function rhythm(length: number, floors: number, groundH: number, floorH: number, r: () => number, door: number | null, shop = false): Opening[] {
  const bay = [2.3, 2.6, 2.9, 3.3][Math.floor(r() * 4)];
  const n = Math.max(1, Math.round((length - 0.6) / bay));
  const step = length / n;
  const ww = Math.min(Math.max(step * (0.4 + r() * 0.12), 0.75), 1.5);
  const out: Opening[] = [];
  const glassFor = (): MatKey => GLASS[Math.floor(r() * GLASS.length)];
  for (let f = 0; f < floors; f++) {
    const base = f === 0 ? 0 : groundH + (f - 1) * floorH;
    if (f === 0 && shop) continue;
    const top = f === floors - 1 && floors > 2;
    const sill = base + (f === 0 ? 0.95 : 0.85);
    const h = Math.min((f === 0 ? groundH : floorH) - (f === 0 ? 1.35 : 1.15) - (top ? 0.2 : 0), 1.75);
    const glass = glassFor();
    for (let i = 0; i < n; i++) {
      const c = step * (i + 0.5);
      if (f === 0 && door !== null && Math.abs(c - door) < step / 2 + 1e-6) {
        out.push({ s0: door - 0.55, s1: door + 0.55, y0: 0, y1: Math.min(groundH - 0.35, 2.75), kind: 'door', glass });
        continue;
      }
      out.push({ s0: c - ww / 2, s1: c + ww / 2, y0: sill, y1: sill + h, kind: 'window', floor: base, glass });
    }
  }
  return out;
}

/** Build a whole house from its spec. */
export function house(c: TownBuild, batch: Batch, spec: HouseSpec): Built {
  const r = rng(spec.seed);
  const { rect } = spec;
  const y = spec.y ?? Math.min(groundAt(rect.x0, rect.z0), groundAt(rect.x1, rect.z0), groundAt(rect.x0, rect.z1), groundAt(rect.x1, rect.z1));
  const { frame: F, width: W, depth: D } = frameFor(batch, rect, spec.facing, y, spec.seed);
  const groundH = spec.groundH ?? 3;
  const floorH = spec.floorH ?? 2.9;
  const eaves = groundH + (spec.floors - 1) * floorH + (spec.roof === 'flat' ? 0.6 : 0.35);
  const tint = vary(spec.tint, r, 0.05);
  const key: MatKey = spec.wall;
  const faces = facesOf(W, D);
  const dress: Dress = { trim: spec.trim ?? 0xece6da, door: spec.door ?? 0x2c3e50, wall: spec.wall, tint, r };
  const bottom = -0.6;

  const openings = (which: 'front' | 'back' | 'left' | 'right', mode: 'auto' | 'blank' | 'none' | Opening[] | undefined): Opening[] | null => {
    if (mode === 'none') return null;
    if (Array.isArray(mode)) return mode;
    if (mode === 'blank') return [];
    const f = faces[which];
    if (which === 'front') return rhythm(f.length, spec.floors, groundH, floorH, r, spec.doorAt === undefined ? f.length / 2 : spec.doorAt, spec.shopFront);
    if (which === 'back') return rhythm(f.length, spec.floors, groundH, floorH, r, f.length > 5 ? f.length * (0.25 + r() * 0.5) : null);
    return f.length > 4 ? rhythm(f.length, spec.floors, groundH, floorH, r, null) : [];
  };

  for (const which of ['front', 'back', 'left', 'right'] as const) {
    const mode = which === 'front' ? spec.front ?? 'auto' : spec[which] ?? (which === 'back' ? 'auto' : 'blank');
    const holes = openings(which, mode);
    if (!holes) continue;
    const f = faces[which];
    const cut = spec.shopFront && which === 'front' ? [{ s0: 0, s1: f.length, y0: bottom - 1, y1: groundH, kind: 'hole' as const }, ...holes] : holes;
    wallWithHoles(F, f, key, tint, bottom, eaves, cut);
    dressOpenings(F, f, holes, dress);
    // A plinth of darker render or engineering brick, and on fronts a band at first floor.
    if (!(spec.shopFront && which === 'front')) {
      const plinthHoles = holes.filter((h) => h.kind === 'door' || h.kind === 'arch' || h.kind === 'hole');
      let s = 0;
      for (const h of [...plinthHoles.sort((a, b) => a.s0 - b.s0), { s0: f.length, s1: f.length }]) {
        if (h.s0 - s > 0.05) onFace(F, f, spec.wall === 'brick' ? 'brick' : 'render', s, h.s0, bottom, 0.45, -0.04, 0.1, tint.clone().multiplyScalar(0.62), 1);
        s = h.s1;
      }
    }
    if (which === 'front' && spec.floors > 1 && r() < 0.6) onFace(F, f, 'stone', 0, f.length, groundH - 0.05, groundH + 0.12, -0.05, 0.1, vary(STONE, r, 0.05));
    if (mode === 'blank' && f.length > 3.5) blankWall(F, f, spec, tint, groundH, floorH, eaves, which);
    // Inside face of the wall, dark, for anything seen through a door or arch.
  }

  if (spec.bay) bayWindow(F, spec.bay[0], spec.bay[1], groundH, dress, spec.roof === 'clay' ? 'clay' : 'slate');

  let ridgeY = eaves;
  if (spec.roof === 'flat') {
    // Parapet coping and a dark felt roof.
    const cop = vary(STONE, r, 0.05);
    onFace(F, faces.front, 'stone', -0.05, W + 0.05, eaves, eaves + 0.12, -0.06, WALL_T + 0.02, cop);
    onFace(F, faces.back, 'stone', -0.05, W + 0.05, eaves, eaves + 0.12, -0.06, WALL_T + 0.02, cop);
    F.quad('dark', [0, eaves - 0.3, 0], [W, eaves - 0.3, 0], [W, eaves - 0.3, -D], [0, eaves - 0.3, -D], 0x3b3a38);
    // A roof light and a tank housing, so a flat roof seen from the hill is not blank.
    F.box('render', W * (0.3 + r() * 0.4), eaves + 0.3, -D * 0.5, Math.min(2.2, W * 0.3), 1.2, 1.6, tint.clone().multiplyScalar(0.9), 0, 1);
  } else {
    ridgeY = roof(F, W, D, eaves, spec, tint, r);
  }

  // Chimneys rise from the party walls or the ridge.
  const stacks = spec.chimneys ?? (spec.roof === 'flat' ? 0 : 1 + Math.floor(r() * 2));
  for (let i = 0; i < stacks; i++) {
    const x = stacks === 1 ? (r() < 0.5 ? 0.45 : W - 0.45) : i === 0 ? 0.45 : W - 0.45;
    const along = spec.ridge === 'z' ? -D * (0.3 + 0.4 * r()) : -D / 2;
    const top = ridgeY + 0.9 + r() * 0.4;
    const base = spec.ridge === 'z' ? eaves : ridgeY - 1.2;
    const cx = spec.ridge === 'z' ? W / 2 + (r() - 0.5) * W * 0.3 : x;
    F.box('brick', cx, (base + top) / 2, along, 0.7, top - base, 0.55, new Color(0x9a6a55).multiplyScalar(0.85 + r() * 0.3), 0, 1);
    F.box('stone', cx, top + 0.05, along, 0.82, 0.1, 0.67, vary(STONE, r), 0);
    F.batch.small(FINE, () => { for (const k of [-0.16, 0.16]) F.cylinder('clay', cx + k, top + 0.1, along, 0.09, 0.32 + r() * 0.15, 0xb86a4a, 6, 0.075); });
  }

  // Gutter along the front eaves and a downpipe at one end.
  if (spec.roof !== 'flat') {
    const gut = 0x2a2c2e;
    const eaveFaces = spec.ridge === 'z' ? [faces.left, faces.right] : [faces.front, faces.back];
    for (const f of eaveFaces) {
      onFace(F, f, 'metal', -0.25, f.length + 0.25, eaves - 0.12, eaves, -0.42, -0.28, gut, 0);
      const s = r() < 0.5 ? 0.2 : f.length - 0.2;
      F.batch.small(FINE, () => onFace(F, f, 'metal', s - 0.045, s + 0.045, 0, eaves - 0.1, -0.1, -0.01, gut, 1));
    }
  }

  if (!spec.noBlock) {
    c.world.box(spec.name ?? `house${spec.seed}`, (rect.x0 + rect.x1) / 2, (rect.z0 + rect.z1) / 2, rect.x1 - rect.x0, rect.z1 - rect.z0, { y1: y + ridgeY, camera: true });
  }
  return { frame: F, width: W, depth: D, eaves, ridge: ridgeY, front: faces.front, faces };
}

/**
 * A side wall without windows still tells of the floors behind it: string courses at each
 * floor, on some the blind windows of an older front, a downpipe, and a darker, weathered
 * band where rain runs off the top. Fine work, so it is hidden with the other details far
 * away; its own random source, so the rest of the house is built exactly as before.
 */
function blankWall(F: Frame, f: Face, spec: HouseSpec, tint: Color, groundH: number, floorH: number, eaves: number, which: string): void {
  const r = rng(spec.seed * 31 + which.length * 7 + 5);
  const was = F.batch.detail;
  F.batch.detail = was || FINE;
  try {
    const band = spec.wall === 'brick' ? tint.clone().multiplyScalar(0.78) : tint.clone().lerp(new Color(STONE), 0.45);
    const key: MatKey = spec.wall === 'brick' ? 'brick' : 'render';
    if (r() < 0.7) for (let k = 1; k < spec.floors; k++) {
      const y = groundH + (k - 1) * floorH - 0.02;
      onFace(F, f, 'stone', 0.05, f.length - 0.05, y, y + 0.1, -0.035, 0.02, band);
    }
    // Rain darkens the top of the wall below the coping and the eaves.
    onFace(F, f, key, 0.02, f.length - 0.02, eaves - 0.55, eaves - 0.02, -0.012, 0.02, tint.clone().multiplyScalar(0.84), 1);
    if (f.length > 5 && r() < 0.45) {
      // Blind windows, painted the wall's colour a shade darker, with sills, on the upper floors.
      const n = Math.max(1, Math.floor((f.length - 1.2) / 2.6));
      const step = f.length / n;
      for (let k = 1; k < spec.floors; k++) {
        const y0 = groundH + (k - 1) * floorH + 0.85;
        for (let i = 0; i < n; i++) {
          const c = step * (i + 0.5);
          onFace(F, f, key, c - 0.48, c + 0.48, y0, y0 + 1.45, -0.016, 0.03, tint.clone().multiplyScalar(0.8), 1);
          onFace(F, f, 'stone', c - 0.56, c + 0.56, y0 - 0.08, y0, -0.06, 0.06, band.clone().multiplyScalar(1.1));
        }
      }
    }
    if (r() < 0.6) {
      const at = f.length * (0.15 + r() * 0.7);
      onFace(F, f, 'metal', at - 0.045, at + 0.045, 0, eaves - 0.1, -0.1, -0.01, 0x2a2c2e, 1);
    }
  } finally { F.batch.detail = was; }
}

/** A pitched roof with overhangs, fascia boards and gable walls. Returns the ridge height. */
function roof(F: Frame, W: number, D: number, eaves: number, spec: HouseSpec, tint: Color, r: () => number): number {
  const key: MatKey = spec.roof === 'clay' ? 'clay' : spec.roof === 'iron' ? 'iron' : 'slate';
  const roofTint = key === 'slate' ? new Color(0x8c9196).multiplyScalar(0.8 + r() * 0.3) : key === 'clay' ? new Color(0xd09a80).multiplyScalar(0.8 + r() * 0.25) : new Color(0x9aa0a0).multiplyScalar(0.7 + r() * 0.3);
  const pitch = spec.pitch ?? 0.6 + r() * 0.25;
  const o = 0.32;
  const board = new Color(spec.trim ?? 0xe8e2d6).multiplyScalar(0.9);
  if (spec.ridge === 'z') {
    // Gable to the street: ridge runs front to back.
    const rise = (W / 2) * Math.tan(pitch);
    const top = eaves + rise;
    const zf = o;
    const zb = -D - o;
    const run = Math.hypot(W / 2 + o, rise + o * Math.tan(pitch));
    const e = eaves - o * Math.tan(pitch);
    F.quad(key, [-o, e, zf], [W / 2, top, zf], [W / 2, top, zb], [-o, e, zb], roofTint, [[0, 0], [0, run], [D + 2 * o, run], [D + 2 * o, 0]]);
    F.quad(key, [W / 2, top, zf], [W + o, e, zf], [W + o, e, zb], [W / 2, top, zb], roofTint, [[0, run], [0, 0], [D + 2 * o, 0], [D + 2 * o, run]]);
    F.quad(key, [-o, e - 0.01, zb], [W / 2, top - 0.01, zb], [W / 2, top - 0.01, zf], [-o, e - 0.01, zf], 0x4a4643);
    F.quad(key, [W / 2, top - 0.01, zb], [W + o, e - 0.01, zb], [W + o, e - 0.01, zf], [W / 2, top - 0.01, zf], 0x4a4643);
    // The gable triangles face out front and back.
    F.tri(spec.wall, [0, eaves - 0.02, 0], [W, eaves - 0.02, 0], [W / 2, top, 0], tint);
    F.tri(spec.wall, [W, eaves - 0.02, -D], [0, eaves - 0.02, -D], [W / 2, top, -D], tint);
    // Barge boards along the gable edges.
    for (const z of [zf - 0.02, zb + 0.02]) {
      const len = Math.hypot(W / 2 + o, top - e);
      const ang = Math.atan2(top - e, W / 2 + o);
      for (const side of [-1, 1]) {
        const cx = W / 2 + side * (W / 4 + o / 2);
        const cy = (top + e) / 2 - 0.08;
        frameTiltedBox(F, cx, cy, z, len, 0.2, 0.05, side * -ang, board);
      }
    }
    F.box('stone', W / 2, top + 0.04, -D / 2, 0.22, 0.12, D + 2 * o, vary(0x6d6a66, r), 0);
    return top;
  }
  const rise = (D / 2) * Math.tan(pitch);
  const top = eaves + rise;
  const xl = -0.12;
  const xr = W + 0.12;
  const e = eaves - o * Math.tan(pitch);
  const run = Math.hypot(D / 2 + o, rise + o * Math.tan(pitch));
  F.quad(key, [xl, e, o], [xr, e, o], [xr, top, -D / 2], [xl, top, -D / 2], roofTint, [[0, 0], [W, 0], [W, run], [0, run]]);
  F.quad(key, [xr, e, -D - o], [xl, e, -D - o], [xl, top, -D / 2], [xr, top, -D / 2], roofTint, [[0, 0], [W, 0], [W, run], [0, run]]);
  // Soffits, seen from the pavement.
  F.quad('paint', [xr, e - 0.02, o], [xl, e - 0.02, o], [xl, eaves - 0.02, 0], [xr, eaves - 0.02, 0], board);
  F.quad('paint', [xl, e - 0.02, -D - o], [xr, e - 0.02, -D - o], [xr, eaves - 0.02, -D], [xl, eaves - 0.02, -D], board);
  F.box('paint', W / 2, e - 0.08, o + 0.01, W + 0.24, 0.2, 0.04, board, 0);
  F.box('paint', W / 2, e - 0.08, -D - o - 0.01, W + 0.24, 0.2, 0.04, board, 0);
  // Gable ends, closing the roof at both sides.
  F.tri(spec.wall, [0, eaves - 0.02, -D], [0, eaves - 0.02, 0], [0, top, -D / 2], tint);
  F.tri(spec.wall, [W, eaves - 0.02, 0], [W, eaves - 0.02, -D], [W, top, -D / 2], tint);
  // Ridge tiles.
  F.box(key === 'clay' ? 'clay' : 'stone', W / 2, top + 0.03, -D / 2, W + 0.24, 0.12, 0.26, key === 'clay' ? roofTint.clone().multiplyScalar(0.9) : vary(0x5d5c5a, r), 0);
  // A dormer on some roofs.
  if (key === 'slate' && W > 4.5 && r() < 0.45) {
    const dz = -D / 2 + (D / 2) * 0.45;
    const dy = eaves + (D / 2 - D / 2 * 0.55) * Math.tan(pitch) * 0.2 + 0.4;
    const dw = 1.6;
    const dx = W / 2 + (r() - 0.5) * (W - 3);
    F.box('render', dx, dy + 0.65, dz, dw, 1.3, 1.6, new Color(0xe6e0d6), 0, 1);
    F.quad('glassA', [dx - 0.45, dy + 0.25, dz + 0.81], [dx + 0.45, dy + 0.25, dz + 0.81], [dx + 0.45, dy + 1.1, dz + 0.81], [dx - 0.45, dy + 1.1, dz + 0.81], [r(), 0.24, 0.09],
      [[0.7, 0.9], [1.6, 0.9], [1.6, 1.75], [0.7, 1.75]]);
    F.box('slate', dx, dy + 1.38, dz, dw + 0.25, 0.12, 1.85, roofTint, 0);
  }
  return top;
}

/** A thin board tilted in the plane of a gable. */
function frameTiltedBox(F: Frame, x: number, y: number, z: number, len: number, h: number, d: number, roll: number, colour: Color): void {
  // Built from a quad strip: the board's front face is enough at roof height.
  const c = Math.cos(roll);
  const s = Math.sin(roll);
  const p = (u: number, v: number): [number, number, number] => [x + u * c - v * s, y + u * s + v * c, z];
  F.quad('paint', p(-len / 2, -h / 2), p(len / 2, -h / 2), p(len / 2, h / 2), p(-len / 2, h / 2), colour);
  F.quad('paint', p(len / 2, -h / 2), p(-len / 2, -h / 2), p(-len / 2, h / 2), p(len / 2, h / 2), colour);
  void d;
}

/** A canted ground-floor bay, three windows wide, under a little lead roof. */
function bayWindow(F: Frame, s0: number, s1: number, groundH: number, d: Dress, key: MatKey): void {
  const deep = 0.65;
  const top = groundH - 0.35;
  const w = s1 - s0;
  void key;
  const front = faceFrom(s0 + 0.3, deep, s1 - 0.3, deep);
  const holes: Opening[] = [{ s0: 0.15, s1: front.length - 0.15, y0: 0.75, y1: top - 0.25, kind: 'window', floor: 0, glass: 'glassA' }];
  wallWithHoles(F, front, d.wall, d.tint, -0.6, top, holes, 0.2);
  dressOpenings(F, front, holes, d);
  // The canted sides.
  for (const side of [-1, 1]) {
    const x0 = side < 0 ? s0 : s1;
    const x1 = side < 0 ? s0 + 0.3 : s1 - 0.3;
    const len = Math.hypot(0.3, deep);
    const f = side < 0 ? faceFrom(x0, 0, x1, deep) : faceFrom(x1, deep, x0, 0);
    const sh: Opening[] = [{ s0: 0.12, s1: len - 0.12, y0: 0.75, y1: top - 0.25, kind: 'window', floor: 0, glass: 'glassA' }];
    wallWithHoles(F, f, d.wall, d.tint, -0.6, top, sh, 0.2);
    dressOpenings(F, f, sh, d);
  }
  F.quad(key, [s0 - 0.08, top, deep + 0.12], [s1 + 0.08, top, deep + 0.12], [s1 + 0.08, top + 0.4, 0], [s0 - 0.08, top + 0.4, 0], 0x6a6e70);
  F.box('metal', (s0 + s1) / 2, top - 0.08, deep / 2 + 0.03, w - 0.1, 0.16, deep + 0.1, 0x505456, 0, 2);
}
