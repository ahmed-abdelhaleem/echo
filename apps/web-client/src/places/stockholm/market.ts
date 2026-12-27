import { Group, Vector3 } from 'three';
import type { OpenBuild } from '../../open/build';
import { Frame, rng, type Batch } from './batch';
import { INK, type Palette } from './materials';
import { DISPLAYS, item, PITCH, Shapes, type Kind } from './goods';
import { pillow, roll, sub } from './snowy';
import { AUNT_HUT, HUT, HUTS, SPOTS, SQUARE, ground } from './plan';
import { BARREL_LAMP } from './fires';

/**
 * Stortorget's Christmas market (design 3.3): sixteen red huts in two rows facing each other
 * across the square's middle, white trim, black roofs under snow, a string of bulbs along every
 * eave, a lit inside behind the counter, goods heaped on the counter and on shelves at the back;
 * a fire barrel at each end of the rows with a ring of people's breath round it, benches under
 * the Bourse, and strings of bulbs over the square from the lamp posts to the tree.
 *
 * Aunt Lena's hut (`AUNT_HUT`) has its own shutter, a separate object the story opens.
 */

export interface Market {
  /** Aunt Lena's shutter: rotate `.rotation.x` toward -1.3 to raise it (0 is closed). */
  auntShutter: Group;
  /** The fire barrels' positions, for the crowd and the breath. */
  barrels: { x: number; z: number }[];
  /** Benches: id, position and facing. */
  benches: { id: string; x: number; z: number; yaw: number }[];
}

/** One hut in its own frame: origin at its middle on the ground, the counter toward +z. */
function hut(F: Frame, S: Shapes, sells: string, seed: number, aunt: boolean): void {
  const r = rng(seed);
  const W = HUT.width;
  const D = HUT.depth;
  const C = HUT.counter;
  const top = 2.35;
  const red = INK.hut;
  const trim = INK.hutTrim;
  const fz = D / 2;
  // Floor on short legs, then walls of red boards.
  F.box('wood', 0, 0.08, 0, W, 0.16, D, 0x3a2a20);
  F.box('paint', 0, 0.16 + (top - 0.16) / 2, -fz + 0.05, W, top - 0.16, 0.1, red);
  for (const sx of [-1, 1]) F.box('paint', sx * (W / 2 - 0.05), 0.16 + (top - 0.16) / 2, 0, 0.1, top - 0.16, D, red);
  // Front: the panel under the counter, the counter itself, the header over the opening.
  F.box('paint', 0, 0.16 + (C - 0.16) / 2, fz - 0.05, W, C - 0.16, 0.1, red);
  F.box('wood', 0, C + 0.03, fz + 0.06, W + 0.04, 0.06, 0.42, 0x6b4a32);
  F.box('paint', 0, top - 0.17, fz - 0.05, W, 0.34, 0.1, red);
  // Board lines and white trim.
  F.batch.small(45, () => {
    for (let x = -W / 2 + 0.24; x < W / 2 - 0.1; x += 0.24) F.box('paint', x, 0.16 + (C - 0.16) / 2, fz + 0.005, 0.015, C - 0.2, 0.01, 0x6a1e18);
    for (const sx of [-1, 1]) {
      F.box('paint', sx * (W / 2 - 0.02), top / 2 + 0.08, fz + 0.01, 0.1, top - 0.1, 0.06, trim);
      for (let z = -D / 2 + 0.24; z < D / 2 - 0.1; z += 0.24) F.box('paint', sx * (W / 2 + 0.005), top / 2, z, 0.01, top - 0.3, 0.015, 0x6a1e18);
    }
    F.box('paint', 0, C - 0.02, fz + 0.01, W, 0.06, 0.06, trim);
    F.box('paint', 0, top - 0.35, fz + 0.01, W, 0.06, 0.06, trim);
  });
  // Roof: a ridge along x, overhanging the front a long way like an awning, black under snow.
  const over = 0.55;
  const ridge = top + 0.75;
  F.quad('roof', [-W / 2 - 0.15, top - 0.05, fz + over], [W / 2 + 0.15, top - 0.05, fz + over], [W / 2 + 0.15, ridge, 0], [-W / 2 - 0.15, ridge, 0], INK.roof);
  F.quad('roof', [W / 2 + 0.15, top - 0.05, -fz - 0.3], [-W / 2 - 0.15, top - 0.05, -fz - 0.3], [-W / 2 - 0.15, ridge, 0], [W / 2 + 0.15, ridge, 0], INK.roof);
  // Snow days deep on the roof: a thick layer, rolls hanging over both eaves and along the ridge.
  F.quad('snow', [-W / 2 - 0.1, top + 0.06, fz + over - 0.06], [W / 2 + 0.1, top + 0.06, fz + over - 0.06], [W / 2 + 0.1, ridge + 0.13, 0], [-W / 2 - 0.1, ridge + 0.13, 0], 0xffffff);
  F.quad('snow', [W / 2 + 0.1, top + 0.06, -fz - 0.24], [-W / 2 - 0.1, top + 0.06, -fz - 0.24], [-W / 2 - 0.1, ridge + 0.13, 0], [W / 2 + 0.1, ridge + 0.13, 0], 0xffffff);
  roll(F, [-W / 2 - 0.1, top + 0.05, fz + over - 0.12], [W / 2 + 0.1, top + 0.05, fz + over - 0.12], 0.13, seed, [0, 1], { step: 0.5 });
  roll(F, [-W / 2 - 0.1, top + 0.05, -fz - 0.2], [W / 2 + 0.1, top + 0.05, -fz - 0.2], 0.13, seed + 1, [0, -1], { step: 0.5 });
  roll(F, [-W / 2 - 0.1, ridge + 0.1, 0], [W / 2 + 0.1, ridge + 0.1, 0], 0.09, seed + 2, [0, 0], { step: 0.5 });
  for (const sx of [-1, 1]) {
    for (const [zA, zB] of [[fz + over - 0.06, 0], [-fz - 0.24, 0]] as const) {
      const yA = top + 0.06;
      roll(F, [sx * (W / 2 + 0.1), yA, zA], [sx * (W / 2 + 0.1), ridge + 0.12, zB], 0.07, seed + 3 + sx, [sx, 0], { step: 0.5 });
    }
  }
  for (const sx of [-1, 1]) {
    const x = sx * (W / 2);
    F.tri('paint', sx > 0 ? [x, top, fz] : [x, top, -fz], sx > 0 ? [x, top, -fz] : [x, top, fz], [x, ridge, 0], red);
    // White bargeboards.
    F.batch.small(45, () => {
      F.quad('paint', [x + sx * 0.16, top - 0.07, fz + over], [x + sx * 0.16, ridge - 0.02, 0], [x + sx * 0.16, ridge + 0.1, 0], [x + sx * 0.16, top + 0.05, fz + over], trim);
    });
  }
  // A sign board over the opening, a lantern under the awning, bulbs along the eave.
  F.box('paint', 0, top + 0.15, fz + over - 0.02, 1.5, 0.32, 0.04, 0xf0e8d8);
  F.box('paint', 0, top + 0.15, fz + over, 1.36, 0.2, 0.02, red);
  for (let i = 0; i < 12; i++) {
    const x = -W / 2 - 0.1 + ((i + 0.5) / 12) * (W + 0.2);
    const sag = 0.06 * Math.sin(((i + 0.5) / 12) * Math.PI);
    F.box('glow', x, top - 0.12 - sag, fz + over - 0.03, 0.06, 0.08, 0.06, i % 4 === 0 ? 0xfff0d0 : 0xffb35a);
  }
  // The lit inside: a warm ceiling, two shelves at the back with things hung on the wall over
  // them, heaps on the counter, and a rod of things hung under the header.
  F.box('glow', 0, top - 0.06, 0, W - 0.3, 0.04, D - 0.4, 0xffc07a);
  F.box('paint', 0, 1.3, -fz + 0.12, W - 0.2, 2.0, 0.02, 0xe8d6b8);
  const d = DISPLAYS[sells] ?? DISPLAYS.ull;
  const colour = (): number => d.cols[Math.floor(r() * d.cols.length)];
  const row = (kind: Kind, x0: number, x1: number, y: number, z: number, hung = false, jitter = 0.03): void => {
    const n = Math.max(1, Math.floor((x1 - x0) / PITCH[kind]));
    for (let i = 0; i < n; i++) item(F, S, kind, x0 + (i + 0.5) * ((x1 - x0) / n), y, z + (r() - 0.5) * jitter, colour(), r, hung);
  };
  /** Kinds side by side along x0..x1, each its share of the length. */
  const rows = (kinds: readonly Kind[], x0: number, x1: number, y: number, z: number, hung = false): void => {
    const pots = kinds.filter((k) => k === 'pot').length;
    let x = x0;
    // A pot takes what it needs at the left end; the rest share what is left.
    if (pots) { item(F, S, 'pot', x + 0.3, y, z, colour(), r); x += 0.6; }
    const rest = kinds.filter((k) => k !== 'pot');
    const step = (x1 - x) / rest.length;
    rest.forEach((k, i) => row(k, x + i * step, x + (i + 1) * step, y, z, hung));
  };
  F.batch.small(40, () => {
    for (const [i, y] of [1.02, 1.42].entries()) {
      F.box('wood', 0, y, -fz + 0.28, W - 0.3, 0.04, 0.3, 0x6b4a32);
      row(d.shelf[i % d.shelf.length], -W / 2 + 0.25, W / 2 - 0.25, y + 0.02, -fz + 0.27);
    }
    // On the wall over the shelves: wreaths hung by their middles, the rest from pegs.
    const wall = d.wall[0];
    if (wall === 'wreath') { for (const x of [-0.75, 0.75]) item(F, S, 'wreath', x, 1.86, -fz + 0.15, 0, r); item(F, S, d.hang[0], 0, 2.06, -fz + 0.15, colour(), r, true); }
    else row(wall, -W / 2 + 0.3, W / 2 - 0.3, 2.04, -fz + 0.15, true, 0);
    rows(d.counter, -W / 2 + 0.2, W / 2 - 0.2, C + 0.06, fz + 0.04);
    // Fir garland along the counter's front edge.
    for (let x = -W / 2 + 0.1; x < W / 2; x += 0.18) F.cylinder('goods', x, C - 0.12, fz + 0.28, 0.08, 0.14, 0x1e3a26, 5, 0.06);
  });
  dressBack(F, seed, top, ridge);
  if (!aunt) {
    // A rod under the header with things hung from it, over the customers' heads.
    F.batch.small(40, () => {
      F.box('iron', 0, top - 0.37, fz - 0.14, W - 0.3, 0.02, 0.02, INK.iron);
      row(d.hang[0], -W / 2 + 0.3, W / 2 - 0.3, top - 0.38, fz - 0.14, true, 0);
    });
  }
}

/** A big fir wreath on a wall facing +z in `F`, red bow under it, a few warm bulbs in its sprigs. */
function wreath(F: Frame, x: number, y: number, z: number, R: number, r: () => number): void {
  for (let k = 0; k < 18; k++) {
    const a = (k / 18) * Math.PI * 2;
    F.box('goods', x + Math.sin(a) * R, y + Math.cos(a) * R, z + 0.03, R * 0.42, R * 0.42, 0.08, k % 3 ? 0x1e3a26 : 0x2c4c32, a);
  }
  F.box('goods', x, y - R, z + 0.09, R * 0.5, R * 0.3, 0.03, 0xc8372d);
  for (const sx of [-1, 1]) F.box('goods', x + sx * R * 0.18, y - R - R * 0.35, z + 0.085, R * 0.12, R * 0.6, 0.02, 0xb02a22, sx * 0.3);
  for (let k = 0; k < 7; k++) {
    const a = (k / 7) * Math.PI * 2 + r() * 0.4;
    F.box('glow', x + Math.sin(a) * R, y + Math.cos(a) * R, z + 0.1, 0.035, 0.045, 0.035, k % 3 ? 0xffb35a : 0xfff0d0);
  }
}

/**
 * The back of a hut and its two gables, which the square sees as much as the fronts: boards
 * with their joints and a shade each, a white frame, a wreath on the back (or on a gable) with
 * its own lights, and a string of bulbs under the back eave. Its own random stream, so the
 * goods inside stay as they were.
 */
function dressBack(F: Frame, seed: number, top: number, ridge: number): void {
  const r = rng(seed * 3 + 11);
  const W = HUT.width;
  const fz = HUT.depth / 2;
  const red = INK.hut;
  const trim = INK.hutTrim;
  const B = sub(F, 0, 0, -fz, Math.PI);
  F.batch.small(45, () => {
    // Boards on the back, each its own shade of red, joints between.
    for (let x = -W / 2 + 0.12; x < W / 2 - 0.05; x += 0.24) {
      const k = 0.9 + r() * 0.18;
      const c = ((Math.round(((red >> 16) & 255) * k) & 255) << 16) | ((Math.round(((red >> 8) & 255) * k) & 255) << 8) | (Math.round((red & 255) * k) & 255);
      B.box('paint', x, 0.16 + (top - 0.16) / 2, 0.012, 0.215, top - 0.22, 0.012, c);
    }
    // The white frame round the back.
    for (const sx of [-1, 1]) B.box('paint', sx * (W / 2 - 0.04), top / 2 + 0.08, 0.03, 0.08, top - 0.1, 0.04, trim);
    B.box('paint', 0, top - 0.08, 0.03, W, 0.08, 0.04, trim);
    B.box('paint', 0, 0.22, 0.03, W, 0.08, 0.04, trim);
    // Boards up each gable to the ridge.
    for (const sx of [-1, 1]) {
      for (let z = -fz + 0.12; z < fz - 0.05; z += 0.24) {
        const h = (ridge - top) * (1 - Math.abs(z) / fz) - 0.04;
        if (h > 0.05) F.box('paint', sx * (W / 2 + 0.006), top + h / 2, z, 0.012, h, 0.012, 0x6a1e18);
      }
    }
    // A wreath with lights: on the back mostly, on a gable now and then.
    const onGable = r() < 0.3;
    if (onGable) {
      const sx = r() < 0.5 ? -1 : 1;
      wreath(sub(F, sx * (W / 2), 0, 0, sx * Math.PI / 2), 0, top + 0.22, 0.02, 0.2, r);
    } else wreath(B, (r() - 0.5) * W * 0.4, 1.45, 0.02, 0.3, r);
  });
  // Bulbs under the back eave, as on the front: what the square sees from behind the rows.
  for (let i = 0; i < 12; i++) {
    const x = -W / 2 + ((i + 0.5) / 12) * W;
    const sag = 0.05 * Math.sin(((i + 0.5) / 12) * Math.PI);
    B.box('glow', x, top - 0.12 - sag, 0.26, 0.06, 0.08, 0.06, i % 4 === 0 ? 0xfff0d0 : 0xffb35a);
  }
}

export function buildMarket(b: OpenBuild, batch: Batch, pal: Palette): Market {
  const shapes = new Shapes();
  for (const h of HUTS) {
    const y = ground(h.x, h.z);
    const F = new Frame(batch, h.x, y, h.z, h.face, h.z * 0.37);
    hut(F, shapes, h.sells, 4000 + Math.round(h.z * 13 + h.x * 7), h.id === AUNT_HUT);
    // Walls and the counter are solid; inside stands whoever keeps the hut.
    const across = Math.abs(Math.sin(h.face)) > 0.5;
    // The walls stop the camera too (a view from inside a hut is a screen of red boards); the counter does not.
    const wall = (id: string, lx: number, lz: number, w: number, d: number): void => {
      const x = h.x + lx * Math.cos(h.face) + lz * Math.sin(h.face);
      const z = h.z - lx * Math.sin(h.face) + lz * Math.cos(h.face);
      b.world.box(`${h.id}-${id}`, x, z, across ? d : w, across ? w : d, id === 'counter' ? { y1: 1.1 } : { y1: y + 2.6, camera: true });
    };
    wall('back', 0, -HUT.depth / 2 + 0.1, HUT.width, 0.2);
    wall('left', -HUT.width / 2 + 0.1, 0, 0.2, HUT.depth);
    wall('right', HUT.width / 2 - 0.1, 0, 0.2, HUT.depth);
    wall('counter', 0, HUT.depth / 2 + 0.05, HUT.width, 0.4);
    const fx = h.x + Math.sin(h.face) * (HUT.depth / 2 + 0.35);
    const fz = h.z + Math.cos(h.face) * (HUT.depth / 2 + 0.35);
    b.lamps.push({ at: new Vector3(fx, y + 2.0, fz), color: 0xffb46b, power: 3.2, reach: 6, glow: false });
  }
  shapes.dispose();
  // Aunt Lena's shutter, hinged at the top of the opening: closed now.
  const aunt = HUTS.find((h) => h.id === AUNT_HUT)!;
  const group = new Group();
  group.name = 'aunt shutter';
  const y = ground(aunt.x, aunt.z);
  const hinge = new Group();
  hinge.position.set(aunt.x + Math.sin(aunt.face) * (HUT.depth / 2 + 0.02), y + 2.0, aunt.z + Math.cos(aunt.face) * (HUT.depth / 2 + 0.02));
  hinge.rotation.order = 'YXZ';
  hinge.rotation.y = aunt.face;
  group.add(hinge);
  const own = pal.separate();
  const S = new Frame(own, 0, 0, 0, 0);
  S.box('paint', 0, -0.53, 0.04, HUT.width - 0.12, 1.06, 0.06, INK.hut);
  for (let x = -HUT.width / 2 + 0.3; x < HUT.width / 2 - 0.1; x += 0.24) S.box('paint', x, -0.53, 0.075, 0.015, 1.0, 0.01, 0x6a1e18);
  S.box('paint', 0, -0.53, 0.08, HUT.width - 0.2, 0.06, 0.01, INK.hutTrim);
  S.box('iron', 0.9, -0.6, 0.09, 0.12, 0.05, 0.04, INK.iron);
  own.finish(b, hinge);
  b.scene.add(group);

  // Fire barrels at the ends of the rows, and the square's benches under the Bourse.
  const barrels = [{ x: SPOTS.squareBarrel.x, z: SPOTS.squareBarrel.z }, { x: 1, z: -31 }, { x: 12.5, z: 3 }];
  const F = new Frame(batch, 0, 0, 0, 0);
  for (const p of barrels) {
    const gy = ground(p.x, p.z);
    F.cylinder('iron', p.x, gy, p.z, 0.32, 0.9, 0x2b2522, 10);
    F.cylinder('iron', p.x, gy + 0.88, p.z, 0.34, 0.04, 0x1e1a18, 10);
    F.cylinder('glow', p.x, gy + 0.6, p.z, 0.28, 0.3, 0xff7a2a, 10);
    for (let k = 0; k < 4; k++) F.box('wood', p.x + Math.sin(k * 1.7) * 0.12, gy + 0.95, p.z + Math.cos(k * 1.7) * 0.12, 0.45, 0.08, 0.08, 0x3a2a1a, k * 0.8);
    b.lamps.push({ at: new Vector3(p.x, gy + BARREL_LAMP.over, p.z), color: BARREL_LAMP.color, power: BARREL_LAMP.power, reach: BARREL_LAMP.reach });
    b.world.post(`barrel-${p.x}`, p.x, p.z, 0.4, 1);
  }
  const benches: Market['benches'] = [];
  for (const [i, x] of [-17.5, -1.5, 3.5, 17.5].entries()) {
    const z = SQUARE.z0 + 7.6;
    benches.push({ id: `square-bench-${i}`, x, z, yaw: 0 });
    const gy = ground(x, z);
    F.box('wood', x, gy + 0.45, z, 1.8, 0.06, 0.45, 0x5a3e2a);
    F.box('wood', x, gy + 0.75, z - 0.2, 1.8, 0.35, 0.05, 0x5a3e2a);
    pillow(sub(F, x, gy + 0.48, z + 0.02), 1.7, 0.4, 0.09, 300 + i);
    pillow(sub(F, x, gy + 0.925, z - 0.2), 1.7, 0.06, 0.05, 310 + i, { over: 0.02 });
    for (const sx of [-0.75, 0.75]) F.box('iron', x + sx, gy + 0.22, z, 0.06, 0.44, 0.42, INK.iron);
    b.world.box(`square-bench-${i}`, x, z, 1.8, 0.5, { y1: 0.9 });
  }
  // Strings of bulbs across the square: from the corner posts to the tree's top and over the rows.
  const strings: [number, number, number, number, number, number][] = [
    [SQUARE.x0 + 1.2, 6.5, 4.6, 1, -24, 10.5], [SQUARE.x1 - 1.2, 6.5, 4.6, 1, -24, 10.5],
    [SQUARE.x0 + 1.2, -28.5, 4.6, 1, -24, 10.5], [SQUARE.x1 - 1.2, -28.5, 4.6, 1, -24, 10.5],
    [-9.1, -30, 3.4, -9.1, 0, 3.4], [11.1, -30, 3.4, 11.1, 0, 3.4],
  ];
  const r = rng(99);
  for (const [x0, z0, h0, x1, z1, h1] of strings) {
    const y0 = ground(x0, z0) + h0;
    const y1 = ground(x1, z1) + h1;
    const len = Math.hypot(x1 - x0, z1 - z0);
    const n = Math.floor(len / 0.7);
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const sag = Math.sin(t * Math.PI) * Math.min(1.2, len * 0.04);
      F.box('glow', x0 + (x1 - x0) * t, y0 + (y1 - y0) * t - sag, z0 + (z1 - z0) * t, 0.07, 0.09, 0.07, r() < 0.2 ? 0xfff0d0 : 0xffb35a);
    }
  }
  return { auntShutter: group, barrels, benches };
}
