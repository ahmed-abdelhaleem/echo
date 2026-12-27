import { AdditiveBlending, BufferGeometry, Color, Float32BufferAttribute, Mesh, ShaderMaterial, Vector3 } from 'three';
import type { OpenBuild } from '../../open/build';
import { Frame, rng, type Batch } from './batch';
import { house } from './house';
import { spruce } from './spruce';
import { PALACE_EAVES, palaceFront, palacePortal } from './palace';
import { roll } from './snowy';
import { INK, paneColour } from './materials';
import { BOURSE, CATHEDRAL, PALACE, TREE, WELL, ground } from './plan';

/**
 * What is seen from everywhere: the palace's long warm front, Storkyrkan's tower with its
 * copper lantern, Tyska kyrkan's green spire over the roofs, the Bourse on Stortorget with its
 * cupola, the well and the tall lit tree on the square, and round the edge the far city:
 * Riddarholmen's iron spire, the City Hall's tower with its three crowns, the old ship at
 * Skeppsholmen with lights in its rigging, and lit fronts across every stretch of water.
 */

export function buildLandmarks(b: OpenBuild, batch: Batch): void {
  palace(b, batch);
  cathedral(b, batch);
  bourse(b, batch);
  germanChurch(b, batch);
  well(b, batch);
  tree(b, batch);
  farCity(b, batch);
}

/** A block of four fronts round a courtyard, each a grand house of its own numbers. */
function palace(b: OpenBuild, batch: Batch): void {
  const p = PALACE;
  const colour = new Color(0xd9a98a);
  const trim = new Color(0xeadbc8);
  const sides = [
    { ox: p.x0, oz: p.z0, yaw: Math.PI, w: p.x1 - p.x0, from: [p.x1, p.z0] },
    { ox: p.x1, oz: p.z1, yaw: 0, w: p.x1 - p.x0, from: [p.x0, p.z1] },
    { ox: p.x1, oz: p.z0, yaw: Math.PI / 2, w: p.z1 - p.z0, from: [p.x1, p.z1] },
    { ox: p.x0, oz: p.z1, yaw: -Math.PI / 2, w: p.z1 - p.z0, from: [p.x0, p.z0] },
  ];
  sides.forEach((s, i) => {
    const [fx, fz] = s.from;
    const lo = Math.min(ground(fx, fz), ground(fx + Math.cos(s.yaw) * s.w, fz - Math.sin(s.yaw) * s.w));
    const hi = Math.max(ground(fx, fz), ground(fx + Math.cos(s.yaw) * s.w, fz - Math.sin(s.yaw) * s.w), ground((p.x0 + p.x1) / 2, (p.z0 + p.z1) / 2));
    const F = new Frame(batch, fx, hi + 0.1, fz, s.yaw, i * 3.1);
    const portalGround = ground(F.wx(s.w / 2, 1.2), F.wz(s.w / 2, 1.2)) - (hi + 0.1);
    const sentry = i === 1 || i === 3;
    palaceFront(F, { w: s.w, base: lo - hi - 1, portalGround, seed: 9000 + i * 101, lit: i < 2 ? 0.4 : 0.25, sentry });
    // The portal's columns and the sentry box stand out into the lane: nobody walks through them.
    const at = palacePortal(s.w);
    const across = Math.abs(Math.sin(s.yaw)) > 0.5;
    const blk = (id: string, lx: number, lz: number, w: number, d: number): void => { b.world.box(`palace-${i}-${id}`, F.wx(lx, lz), F.wz(lx, lz), across ? d : w, across ? w : d, { y1: 3 }); };
    blk('portal', at.portal, 0.45, 4.4 + 3.6, 0.95);
    if (sentry) blk('sentry', at.sentry, at.out, at.size + 0.2, at.size + 0.2);
    // The balustrade over the cornice.
    const E = PALACE_EAVES;
    F.box('lime', s.w / 2, E + 1.75, 0.3, s.w, 0.7, 0.3, trim);
    F.batch.small(140, () => { for (let x = 1; x < s.w - 0.5; x += 0.9) F.box('stone', x, E + 2.4, 0.3, 0.22, 0.6, 0.22, 0xeadfcd); });
    F.box('stone', s.w / 2, E + 2.75, 0.3, s.w, 0.14, 0.4, 0xeadfcd);
    roll(F, [0, E + 2.84, 0.3], [s.w, E + 2.84, 0.3], 0.08, 9100 + i, [0, 0], { step: 0.8, gaps: 0.06 });
    void colour;
  });
  // The flat copper roof and the courtyard's dark.
  const F = new Frame(batch, 0, 0, 0, 0);
  const top = Math.max(ground(p.x0, p.z1), ground(p.x1, p.z1)) + 0.1 + PALACE_EAVES + 1.3;
  F.box('roof', (p.x0 + p.x1) / 2, top, (p.z0 + p.z1) / 2, p.x1 - p.x0 - 0.4, 0.6, p.z1 - p.z0 - 0.4, 0x3d4a46);
  b.world.box('palace', (p.x0 + p.x1) / 2, (p.z0 + p.z1) / 2, p.x1 - p.x0, p.z1 - p.z0, { y1: 60, camera: true });
}

/** Storkyrkan: a long nave in warm render with tall windows, and the tower over Slottsbacken. */
function cathedral(b: OpenBuild, batch: Batch): void {
  const c = CATHEDRAL;
  const y = ground((c.x0 + c.x1) / 2, (c.z0 + c.z1) / 2) + 0.1;
  const F = new Frame(batch, 0, y, 0, 0);
  const wallC = new Color(0xcf9a76);
  const w = c.x1 - c.x0;
  const d = c.z1 - c.z0;
  const cx = (c.x0 + c.x1) / 2;
  const cz = (c.z0 + c.z1) / 2;
  const H = 15;
  F.box('lime', cx, H / 2 - 1, cz, w, H + 2, d, wallC);
  // Tall round-headed windows, lit faintly from inside, along both long sides.
  for (let x = c.x0 + 3; x < c.x1 - 2; x += 4) {
    for (const [z, back] of [[c.z1 + 0.01, false], [c.z0 - 0.01, true]] as const) {
      F.face('glass', x - 0.8, 3, x + 0.8, 10.5, z, paneColour(0.31, 1.6, 7.5), back, [[0, 0], [1.6, 0], [1.6, 7.5], [0, 7.5]]);
      F.batch.small(160, () => F.box('stone', x, 10.8, z + (back ? -0.06 : 0.06), 2.0, 0.5, 0.12, INK.sandstone));
    }
  }
  // A steep copper roof.
  F.quad('copper', [c.x0, H, c.z1 + 0.3], [c.x1, H, c.z1 + 0.3], [c.x1, H + 7, cz], [c.x0, H + 7, cz], 0x587a6c);
  F.quad('copper', [c.x1, H, c.z0 - 0.3], [c.x0, H, c.z0 - 0.3], [c.x0, H + 7, cz], [c.x1, H + 7, cz], 0x587a6c);
  F.tri('lime', [c.x1, H, c.z1], [c.x1, H, c.z0], [c.x1, H + 7, cz], wallC);
  F.tri('lime', [c.x0, H, c.z0], [c.x0, H, c.z1], [c.x0, H + 7, cz], wallC);
  // The tower: square, buttressed, then the copper lantern, bulb and spire.
  const tx = -6;
  const tz = -53.4;
  F.box('lime', tx, 15, tz, 9, 32, 9, wallC.clone().multiplyScalar(0.97));
  F.box('stone', tx, 31.3, tz, 10, 0.8, 10, INK.sandstone);
  for (const [ox, oz] of [[-4.5, -4.5], [4.5, -4.5], [4.5, 4.5], [-4.5, 4.5]]) F.box('lime', tx + ox, 12, tz + oz, 1.4, 26, 1.4, wallC.clone().multiplyScalar(0.92));
  for (let k = 0; k < 4; k++) {
    const yaw = (k * Math.PI) / 2;
    const T = new Frame(batch, tx, y, tz, yaw);
    T.face('glass', -1, 23, 1, 28.5, 4.52, paneColour(0.62, 2, 5.5), false, [[0, 0], [2, 0], [2, 5.5], [0, 5.5]]);
    // A clock face on each side.
    T.cylinder('paint', 0, 18.5, 4.55, 1.25, 0.06, 0xece6d6, 16);
  }
  // The west door at the tower's foot, toward Slottsbacken: a sandstone portal, an oak door with
  // its iron straps and a lit fanlight over it, two lanterns, a step swept clear of snow.
  const D = new Frame(batch, tx, y, tz, Math.PI);
  D.box('stone', 0, 2.35, 4.62, 3.2, 4.7, 0.3, INK.sandstone);
  D.box('stone', 0, 4.95, 4.66, 3.6, 0.5, 0.36, INK.sandstone);
  D.face('glass', -0.9, 3.35, 0.9, 4.45, 4.82, paneColour(0.9, 1.8, 1.1), false, [[0, 0], [1.8, 0], [1.8, 1.1], [0, 1.1]]);
  D.box('wood', 0, 1.65, 4.8, 1.8, 3.3, 0.08, 0x4a3122);
  for (const h of [0.7, 1.65, 2.6]) D.box('iron', 0, h, 4.85, 1.7, 0.07, 0.02, 0x1e1e20);
  D.box('wood', 0, 1.65, 4.86, 0.04, 3.3, 0.02, 0x2e1f15);
  D.box('stone', 0, 0.06, 5.3, 3.4, 0.14, 1.1, 0x8a847c);
  for (const sx of [-1.95, 1.95]) {
    D.box('iron', sx, 2.9, 4.95, 0.08, 0.08, 0.4, 0x1e1e20);
    D.box('glow', sx, 2.6, 5.12, 0.26, 0.42, 0.26, 0xffd8a0);
    D.box('iron', sx, 2.86, 5.12, 0.34, 0.06, 0.34, 0x1e1e20);
    b.lamps.push({ at: new Vector3(D.wx(sx, 5.4), y + 2.6, D.wz(sx, 5.4)), color: 0xffcf8f, power: 2.2, reach: 5 });
  }
  F.cylinder('copper', tx, 31.7, tz, 4.2, 3.5, 0x4f7a6a, 8, 3.2);
  F.cylinder('copper', tx, 35.2, tz, 3.2, 2.6, 0x4f7a6a, 8, 1.4);
  F.cylinder('paint', tx, 37.8, tz, 1.4, 4.2, 0xd9c9a8, 8, 1.3);
  F.cylinder('copper', tx, 42, tz, 1.5, 3, 0x4f7a6a, 8, 0.6);
  F.cylinder('copper', tx, 45, tz, 0.6, 12, 0x4f7a6a, 6, 0.04);
  F.cylinder('glow', tx, 39, tz, 1.15, 2.4, 0xffd8a0, 8);
  b.lamps.push({ at: new Vector3(tx, y + 39.6, tz), color: 0xffd09a, power: 6, reach: 14 });
  floodlight(b, tx, y, tz, [8, 20, 32, 44], 8);
  b.world.box('cathedral', cx, cz, w, d, { y1: 60, camera: true });
  b.world.box('cathedral-tower', tx, tz, 10, 10, { y1: 60, camera: true });
}

/** The Bourse on the north side of Stortorget: pale, columned, with a cupola. */
function bourse(b: OpenBuild, batch: Batch): void {
  const r = BOURSE;
  const y = ground(0, r.z1 + 1) + 0.05;
  const F = new Frame(batch, r.x0, y, r.z1, 0, 1.3);
  const w = r.x1 - r.x0;
  house(F, {
    w, d: r.z1 - r.z0, floors: 3, gh: 5.2, fh: 4.4, base: -1, colour: new Color(0xeadcbf), trim: new Color(0xf6efe0), seed: 7171,
    front: 'front', left: 'side', right: 'side', back: 'blank', shop: false, door: 0.5, doorGround: 0, gable: 'none', grand: true, darkShare: 0.1, icicles: true,
  });
  // Four pilasters and a pediment over the middle, the cupola and its lantern.
  for (const k of [-1.5, -0.5, 0.5, 1.5]) F.box('stone', w / 2 + k * 3.2, 5.2 + 4.4, 0.25, 0.8, 8.8, 0.4, 0xf0e6d2);
  F.tri('stone', [w / 2 - 7, 14.2, 0.35], [w / 2 + 7, 14.2, 0.35], [w / 2, 16.8, 0.35], new Color(0xf0e6d2));
  const top = 14.2 + 0.4;
  F.cylinder('lime', w / 2, top, -3, 2.2, 3.2, 0xeadcbf, 12);
  F.cylinder('copper', w / 2, top + 3.2, -3, 2.4, 2.6, 0x527a6b, 12, 0.6);
  F.cylinder('copper', w / 2, top + 5.8, -3, 0.12, 2.2, 0x3a3a3a, 6);
  b.world.box('bourse', (r.x0 + r.x1) / 2, (r.z0 + r.z1) / 2, w, r.z1 - r.z0, { y1: 60, camera: true });
}

/** Tyska kyrkan's tower: red-brown render, a gallery, and the tall green spire over everything south of the square. */
function germanChurch(b: OpenBuild, batch: Batch): void {
  const x = 25;
  const z = 55.5;
  const y = ground(x, z);
  const F = new Frame(batch, x, y, z, 0.2);
  const BRICK = 0xa65b3e;
  const SAND = INK.sandstone;
  const COPPER = 0x5e9a84;
  const DARK = 0x16120f;
  // The tower: render with sandstone quoins and string courses, a belfry stage set back over it.
  F.box('lime', 0, 10.5, 0, 7, 21, 7, BRICK);
  F.box('lime', 0, 24.6, 0, 6.6, 7.2, 6.6, BRICK);
  for (const h of [0.4, 9.2, 21.1]) F.box('stone', 0, h, 0, 7.3, 0.36, 7.3, SAND);
  F.box('stone', 0, 28.3, 0, 7.8, 0.6, 7.8, SAND);
  F.batch.small(0, () => {
    for (const [cx, cz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      for (let k = 0; k < 22; k++) {
        const wide = k % 2 === 0;
        F.box('stone', cx * (3.5 - (wide ? 0.32 : 0.22)), 0.9 + k * 0.92, cz * (3.5 - (wide ? 0.22 : 0.32)), wide ? 0.68 : 0.48, 0.84, wide ? 0.48 : 0.68, SAND);
      }
    }
  });
  for (let k = 0; k < 4; k++) {
    const T = new Frame(batch, x, y, z, 0.2 + (k * Math.PI) / 2);
    // Two tall arched belfry openings a face, louvred, dark behind the slats; sandstone round them.
    for (const ox of [-1.35, 1.35]) {
      const y0 = 22.1;
      const y1 = 25.7;
      const hw = 0.55;
      T.face('iron', ox - hw, y0, ox + hw, y1, 3.31, DARK);
      for (let i = 0; i < 6; i++) T.tri('iron', [ox, y1, 3.31], [ox + Math.cos((i / 6) * Math.PI) * hw, y1 + Math.sin((i / 6) * Math.PI) * hw, 3.31], [ox + Math.cos(((i + 1) / 6) * Math.PI) * hw, y1 + Math.sin(((i + 1) / 6) * Math.PI) * hw, 3.31], DARK);
      T.batch.small(0, () => {
        for (let yy = y0 + 0.25; yy < y1 + 0.2; yy += 0.32) T.box('wood', ox, yy, 3.34, hw * 2 - 0.1, 0.05, 0.1, 0x2e3a33);
        T.box('stone', ox - hw - 0.1, (y0 + y1) / 2, 3.34, 0.2, y1 - y0, 0.12, SAND);
        T.box('stone', ox + hw + 0.1, (y0 + y1) / 2, 3.34, 0.2, y1 - y0, 0.12, SAND);
        for (let i = 0; i <= 6; i++) {
          const a = (i / 6) * Math.PI;
          T.box('stone', ox + Math.cos(a) * (hw + 0.1), y1 + Math.sin(a) * (hw + 0.1), 3.34, 0.22, 0.22, 0.12, SAND);
        }
        T.box('stone', ox, y0 - 0.08, 3.38, hw * 2 + 0.4, 0.16, 0.2, SAND);
      });
      T.box('snow', ox, y0 + 0.02, 3.42, hw * 2 + 0.3, 0.06, 0.14, 0xffffff);
    }
    // The clock: a pale dial lit from within after dark, a dark ring of hours, gilt hands at ten past ten.
    const cy = 16.6;
    const R = 1.05;
    for (let i = 0; i < 16; i++) {
      const a0 = (i / 16) * Math.PI * 2;
      const a1 = ((i + 1) / 16) * Math.PI * 2;
      T.tri('glow', [0, cy, 3.56], [Math.sin(a1) * R, cy + Math.cos(a1) * R, 3.56], [Math.sin(a0) * R, cy + Math.cos(a0) * R, 3.56], 0xd8cdb0);
      T.quad('stone', [Math.sin(a1) * R, cy + Math.cos(a1) * R, 3.55], [Math.sin(a1) * (R + 0.22), cy + Math.cos(a1) * (R + 0.22), 3.55],
        [Math.sin(a0) * (R + 0.22), cy + Math.cos(a0) * (R + 0.22), 3.55], [Math.sin(a0) * R, cy + Math.cos(a0) * R, 3.55], SAND);
    }
    T.batch.small(0, () => {
      for (let h = 0; h < 12; h++) { const a = (h / 12) * Math.PI * 2; T.box('iron', Math.sin(a) * (R - 0.13), cy + Math.cos(a) * (R - 0.13), 3.57, 0.07, 0.07, 0.02, 0x1b1712, -0); }
      // Hands: hour toward ten, minute toward two (drawn as thin boxes stepped along their line).
      for (const [ang, len, wd] of [[-Math.PI / 3, 0.55, 0.08], [Math.PI / 3, 0.85, 0.05]] as const) {
        for (let t = 0.05; t < len; t += 0.07) T.box('copper', Math.sin(ang) * t, cy + Math.cos(ang) * t, 3.59, wd, wd, 0.02, 0xc9a24a);
      }
    });
    // The gallery's balustrade round the top of the tower.
    T.batch.small(0, () => { for (let xx = -3.4; xx <= 3.41; xx += 0.48) T.box('stone', xx, 28.95, 3.6, 0.16, 0.7, 0.16, SAND); });
    T.box('stone', 0, 29.36, 3.6, 7.6, 0.12, 0.24, SAND);
    T.box('snow', 0, 29.45, 3.6, 7.5, 0.06, 0.2, 0xffffff);
    // A lucarne on each side of the drum: a little copper gable with a dark opening.
    T.box('copper', 0, 30.4, 2.55, 1.1, 1.4, 0.9, COPPER);
    T.tri('copper', [-0.65, 31.1, 3.0], [0.65, 31.1, 3.0], [0, 31.9, 3.0], COPPER);
    T.face('iron', -0.32, 29.9, 0.32, 30.85, 3.01, DARK);
  }
  // The copper spire: a broad drum, a bell that draws in, an open lantern, and the long needle.
  F.cylinder('copper', 0, 28.6, 0, 3.4, 2.6, COPPER, 8, 2.9);
  F.cylinder('snow', 0, 28.62, 0, 3.6, 0.08, 0xffffff, 8, 3.4);
  F.cylinder('copper', 0, 31.2, 0, 2.9, 2.0, COPPER, 8, 1.5);
  F.cylinder('copper', 0, 33.2, 0, 1.5, 0.5, COPPER, 8, 1.75);
  F.cylinder('iron', 0, 33.7, 0, 1.25, 2.3, DARK, 8, 1.25);
  F.batch.small(0, () => { for (let k = 0; k < 8; k++) { const a = (k / 8) * Math.PI * 2 + Math.PI / 8; F.box('copper', Math.sin(a) * 1.4, 34.85, Math.cos(a) * 1.4, 0.22, 2.3, 0.22, COPPER); } });
  F.cylinder('copper', 0, 36.0, 0, 1.75, 0.45, COPPER, 8, 1.2);
  F.cylinder('copper', 0, 36.45, 0, 1.2, 33.5, COPPER, 8, 0.03);
  for (const [h, r0] of [[44, 0.95], [53, 0.68]] as const) F.cylinder('copper', 0, h, 0, r0 + 0.12, 0.35, 0x6aa892, 8, r0 + 0.08);
  F.cylinder('paint', 0, 69.6, 0, 0.3, 0.6, 0xd6b24a, 8, 0.3);
  F.cylinder('paint', 0, 70.2, 0, 0.08, 2.2, 0xd6b24a, 6);
  F.box('paint', 0, 71.5, 0, 0.9, 0.08, 0.08, 0xd6b24a);
  // Floodlit after dark from the roofs round it: lamps for its faces, and a wash on the stone and copper.
  floodlight(b, x, y, z, [10, 22, 34, 46, 58], 7);
  floodwash(b, x, y, z, 0.2);
}

/**
 * The floodlights' light on Tyska kyrkan: the lamp grid is flat and gives high lamps away to the
 * lanterns below them, so the light thrown up the tower and the spire from the roofs is a sheet
 * of its own over the faces, brightest low on each and fading up. One draw, only after dark, and
 * culled by its bounds like anything else (from the north bridge or the rink it is behind).
 */
function floodwash(b: OpenBuild, x: number, y: number, z: number, yaw: number): void {
  const pos: number[] = [];
  const lift: number[] = [];
  const tint: number[] = [];
  const index: number[] = [];
  let n = 0;
  // The light takes the colour of what it falls on: warm on the render, pale green on the copper.
  const BRICK_LIT = [0.95, 0.5, 0.3];
  const COPPER_LIT = [0.45, 0.85, 0.7];
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  const put = (lx: number, ly: number, lz: number, from: number): void => {
    pos.push(x + lx * c + lz * s, y + ly, z - lx * s + lz * c);
    lift.push(ly - from);
    tint.push(...(from < 28 ? BRICK_LIT : COPPER_LIT));
    n++;
  };
  const quad = (q: [number, number, number][], from: number): void => {
    const i = n;
    for (const p of q) put(p[0], p[1], p[2], from);
    index.push(i, i + 1, i + 2, i, i + 2, i + 3);
  };
  for (let k = 0; k < 4; k++) {
    const a = (k * Math.PI) / 2;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const at = (u: number, h: number, d: number): [number, number, number] => [u * ca + d * sa, h, -u * sa + d * ca];
    quad([at(-3.5, 0.6, 3.56), at(3.5, 0.6, 3.56), at(3.5, 21, 3.56), at(-3.5, 21, 3.56)], 0.6);
    quad([at(-3.3, 21.2, 3.36), at(3.3, 21.2, 3.36), at(3.3, 28, 3.36), at(-3.3, 28, 3.36)], 21.2);
  }
  // The needle and its drum, eight faces each, a little proud of the copper.
  for (const [y0, y1, r0, r1] of [[28.6, 31.2, 3.48, 2.98], [31.2, 33.2, 2.98, 1.58], [36.45, 69.9, 1.28, 0.1]] as const) {
    for (let i = 0; i < 8; i++) {
      const a0 = (i / 8) * Math.PI * 2;
      const a1 = ((i + 1) / 8) * Math.PI * 2;
      quad([[Math.sin(a0) * r0, y0, Math.cos(a0) * r0], [Math.sin(a1) * r0, y0, Math.cos(a1) * r0], [Math.sin(a1) * r1, y1, Math.cos(a1) * r1], [Math.sin(a0) * r1, y1, Math.cos(a0) * r1]], y0 > 30 ? 31.2 : 28.6);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('lift', new Float32BufferAttribute(lift, 1));
  g.setAttribute('tint', new Float32BufferAttribute(tint, 3));
  g.setIndex(index);
  const strength = { value: 0 };
  b.tints.push({ apply: (hour) => { strength.value = hour === 'golden' ? 0 : hour === 'night' ? 0.8 : 1; } });
  const mat = new ShaderMaterial({
    uniforms: { uStrength: strength },
    vertexShader: 'attribute float lift; attribute vec3 tint; varying float vL; varying vec3 vT; void main() { vL = lift; vT = tint; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }',
    fragmentShader: `
      varying float vL; varying vec3 vT; uniform float uStrength;
      void main() {
        float a = 0.006 + 0.034 * exp( -vL / 8.0 );
        gl_FragColor = vec4( vT * a * uStrength, 1.0 );
      }`,
    transparent: true, depthWrite: false, blending: AdditiveBlending,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  });
  mat.name = 'sth-floodwash';
  const mesh = new Mesh(g, mat);
  mesh.name = 'sth tyska floodlight';
  mesh.renderOrder = 1;
  mesh.visible = false;
  b.ticks.push(() => { mesh.visible = strength.value > 0; });
  b.scene.add(mesh);
}

/** Lamps standing off a tower at several heights, so its faces and spire are lit from below and the side at night. */
function floodlight(b: OpenBuild, x: number, y: number, z: number, heights: readonly number[], off: number): void {
  heights.forEach((h, i) => {
    const a = 0.7 + i * 2.1;
    b.lamps.push({ at: new Vector3(x + Math.sin(a) * off, y + h, z + Math.cos(a) * off), color: 0xffe2b8, power: 9, reach: 13, glow: false });
  });
}

/** Stortorget's well: an octagonal basin, a column with an urn, snow in the bowl. */
function well(b: OpenBuild, batch: Batch): void {
  const y = ground(WELL.x, WELL.z);
  const F = new Frame(batch, WELL.x, y, WELL.z, 0);
  F.cylinder('stone', 0, -0.2, 0, 2.6, 0.35, 0x9b958b, 8, 2.6);
  F.cylinder('stone', 0, 0.15, 0, 2.25, 0.75, 0xa9a397, 8, 2.25);
  F.cylinder('snow', 0, 0.88, 0, 2.0, 0.06, 0xffffff, 8, 1.9);
  // The pump house: a pale sandstone pedestal with a moulded foot and cap, an urn on top (dressed
  // smooth, not the basin's coursed blocks, so it reads as one carved piece).
  F.cylinder('lime', 0, 0.9, 0, 0.82, 0.28, 0xcdc4ae, 16, 0.7);
  F.cylinder('lime', 0, 1.18, 0, 0.6, 1.75, 0xd6cdb8, 16, 0.5);
  F.cylinder('lime', 0, 2.93, 0, 0.56, 0.14, 0xcdc4ae, 16, 0.78);
  F.cylinder('lime', 0, 3.07, 0, 0.78, 0.16, 0xd6cdb8, 16, 0.7);
  F.cylinder('lime', 0, 3.23, 0, 0.2, 0.18, 0xcdc4ae, 12, 0.3);
  F.cylinder('lime', 0, 3.41, 0, 0.3, 0.34, 0xd6cdb8, 12, 0.36);
  F.cylinder('lime', 0, 3.75, 0, 0.36, 0.2, 0xd6cdb8, 12, 0.12);
  F.cylinder('snow', 0, 3.2, 0, 0.74, 0.07, 0xffffff, 16, 0.5);
  F.cylinder('snow', 0, 3.93, 0, 0.15, 0.07, 0xffffff, 10, 0.06);
  for (let k = 0; k < 4; k++) {
    const a = (k * Math.PI) / 2 + Math.PI / 4;
    F.box('iron', Math.sin(a) * 0.62, 1.6, Math.cos(a) * 0.62, 0.08, 0.08, 0.3, 0x3a3c3e, a);
  }
  b.world.post('well', WELL.x, WELL.z, 2.7, ground(WELL.x, WELL.z) + 1.1);
}

/** The square's tree: twelve metres of spruce under snow, strung with warm bulbs, a star on top. */
function tree(b: OpenBuild, batch: Batch): void {
  const y = ground(TREE.x, TREE.z);
  const F = new Frame(batch, TREE.x, y, TREE.z, 0);
  const r = rng(1224);
  F.cylinder('wood', 0, 0, 0, 0.3, 2.2, 0x3a2a1e, 6, 0.24);
  // A fence round its foot.
  for (let k = 0; k < 10; k++) {
    const a = (k / 10) * Math.PI * 2;
    F.box('paint', Math.sin(a) * 2.6, 0.45, Math.cos(a) * 2.6, 1.55, 0.08, 0.08, 0x2c3a2e, a + Math.PI / 2);
    F.box('paint', Math.sin(a) * 2.6, 0.35, Math.cos(a) * 2.6, 0.08, 0.7, 0.08, 0x2c3a2e, a);
  }
  // A twelve-metre spruce under snow, five hundred warm bulbs on its branches, a star on the leader.
  spruce(F, 0, 0.1, 0, { h: 12.6, seed: 1224, bulbs: 620, star: true, snow: 1, spread: 0.37 });
  void r;
  b.lamps.push({ at: new Vector3(TREE.x, y + 5, TREE.z), color: 0xffb86a, power: 10, reach: 16, glow: false });
  b.world.post('tree', TREE.x, TREE.z, 2.8, ground(TREE.x, TREE.z) + 7);
}

/** The city past the water: fronts with lit windows, spires, the City Hall's tower, a ship. */
function farCity(b: OpenBuild, batch: Batch): void {
  const r = rng(5150);
  const F = new Frame(batch, 0, 0, 0, 0);
  const tones = [0xcab89c, 0xd9c3a0, 0xb89a7c, 0xe0d4be, 0xa8826a, 0xc9a98a, 0xd8cdb8];
  /** A row of blocks along a line, their fronts toward `yaw`, windows lit. */
  const row = (x0: number, z0: number, x1: number, z1: number, yaw: number, h0: number, h1: number, base = 1.5): void => {
    const len = Math.hypot(x1 - x0, z1 - z0);
    const tx = (x1 - x0) / len;
    const tz = (z1 - z0) / len;
    // The land the row stands on: a granite quay with a snowy pavement in front.
    const L = new Frame(batch, (x0 + x1) / 2, 0, (z0 + z1) / 2, yaw);
    L.box('stone', 0, base / 2 - 1.5, -12, len + 30, base + 3, 30, 0x77736c, 0, 1);
    L.box('snow', 0, base + 0.02, 2, len + 30, 0.04, 6, 0xdfe4ec, 0, 1);
    let s = 0;
    while (s < len) {
      const w = 12 + r() * 14;
      const h = h0 + r() * (h1 - h0);
      const cx = x0 + tx * (s + w / 2);
      const cz = z0 + tz * (s + w / 2);
      const T = new Frame(batch, cx, base, cz, yaw);
      const col = new Color(tones[Math.floor(r() * tones.length)]).multiplyScalar(0.85);
      T.box('lime', 0, h / 2, -7, w - 0.4, h, 14, col, 0, 1);
      T.quad('roof', [-w / 2, h, 0.2], [w / 2, h, 0.2], [w / 2, h + 3, -7], [-w / 2, h + 3, -7], INK.roof);
      const floors = Math.floor((h - 3) / 3.3);
      const cols = Math.floor(w / 2.6);
      for (let f = 0; f < floors; f++) {
        for (let c = 0; c < cols; c++) {
          if (r() < 0.12) continue;
          const wx = -w / 2 + (c + 0.5) * (w / cols);
          const wy = 3.6 + f * 3.3;
          T.face('glass', wx - 0.5, wy, wx + 0.5, wy + 1.6, 0.03, paneColour(r() < 0.25 ? 0 : 0.01 + r() * 0.98, 1, 1.6), false, [[0, 0], [1, 0], [1, 1.6], [0, 1.6]]);
        }
      }
      s += w;
    }
  };
  // West: Riddarholmen and Kungsholmen beyond the water.
  row(-150, -150, -150, 60, Math.PI / 2, 14, 22);
  row(-210, -170, -210, 120, Math.PI / 2, 20, 30);
  // East: Skeppsholmen, low and long; north-east: the Grand Hôtel side across Strömmen.
  row(160, -110, 160, 80, -Math.PI / 2, 10, 16);
  row(130, -230, 230, -230, 0, 20, 28, 2);
  // North: the far side of the park.
  row(-130, -232, 120, -232, 0, 20, 30, 2);
  // South: Södermalm rising behind the top of the cliff.
  row(-150, 215, 140, 215, Math.PI, 16, 26, 30);
  row(-150, 250, 160, 250, Math.PI, 20, 34, 30);
  // Riddarholmskyrkan's openwork iron spire, and the City Hall's tower with three gold crowns.
  const rk = new Frame(batch, -170, 1.5, -20, 0);
  rk.box('lime', 0, 9, 0, 14, 18, 30, 0x9c5a44);
  rk.box('lime', 0, 16, -16, 8, 32, 8, 0x9c5a44);
  rk.cylinder('iron', 0, 32, -16, 4, 44, 0x2a2c30, 8, 0.05);
  const sh = new Frame(batch, -330, 1, -90, 0.6);
  sh.box('lime', 0, 25, 0, 14, 50, 14, 0x9a4e3a);
  sh.box('lime', 0, 52, 0, 10, 6, 10, 0x9a4e3a);
  sh.cylinder('copper', 0, 55, 0, 6, 12, 0x5a8a78, 8, 2.2);
  sh.cylinder('glow', 0, 68, 0, 1.3, 1.2, 0xffd36a, 8, 1.6);
  sh.box('glow', 0, 70.2, 0, 0.6, 0.6, 0.6, 0xffd36a);
  // Katarina's dome to the south-east, its lantern lit.
  const ka = new Frame(batch, 150, 30, 235, 0);
  ka.box('lime', 0, 8, 0, 22, 16, 22, 0xd8c8a8);
  ka.cylinder('lime', 0, 16, 0, 7, 6, 0xd8c8a8, 12);
  ka.cylinder('roof', 0, 22, 0, 7.5, 7, 0x2e3033, 12, 1.4);
  ka.cylinder('glow', 0, 29, 0, 1.2, 2, 0xffcf8f, 8);
  // The old full-rigged ship at Skeppsholmen, white, with lights strung in her rigging.
  const ship = new Frame(batch, 140, 0, -60, 0);
  ship.box('paint', 0, 1.6, 0, 7, 4, 56, 0xf2f0ea);
  ship.box('paint', 0, 0.2, 0, 7.1, 1.2, 56.2, 0x1e2326);
  for (const z of [-16, 0, 15]) {
    ship.cylinder('wood', 0, 3.6, z, 0.25, 28, 0x6b5440, 6, 0.12);
    for (const y of [10, 16, 22]) ship.box('wood', 0, 3.6 + y, z, 14 - y * 0.3, 0.2, 0.2, 0x6b5440);
  }
  for (let i = 0; i < 60; i++) {
    const t = i / 59;
    const z = -28 + t * 56;
    const y = 4 + 27 * Math.sin(Math.PI * Math.min(1, Math.max(0, (t * 3) % 1))) * 0.95;
    ship.box('glow', 0, y, z, 0.12, 0.12, 0.12, 0xffe2b0);
  }
  b.lamps.push({ at: new Vector3(140, 10, -60), color: 0xffe0b0, power: 4, reach: 10, glow: false });
  void F;
}
