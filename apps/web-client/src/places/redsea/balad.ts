import { Color, SphereGeometry, TorusGeometry } from 'three';
import type { OpenBuild } from '../../open/build';
import { monobloc } from './goods';
import { washing } from './houses';
import { Frame, pick, rng, vary, type Batch } from './kit';
import { BLOCKS, ground } from './plan';

/**
 * El Balad lived in: what the old quarter's lanes have between their fronts. Washing strung
 * across from wall to wall, pots of basil and geraniums by the doors, a concrete bench where the
 * neighbours sit, a motorbike and a bicycle against a wall, an outside stair up to a roof room,
 * gas bottles, a water jar on its stand, a cat on a step; and on Sharia El Madrasa the ends of
 * the rows dressed as a street front is: doors, meter boxes, an air conditioner, posters.
 *
 * Everything keeps within a metre of a wall: the lanes' middles are the crowd's and the stories'.
 * Gives back where the neighbours sit and stand, for the extras.
 */

/** A lane: its two fronts (z of the wall each side) and how far it runs. */
interface Lane { x0: number; x1: number; north: number; south: number }
const LANES: readonly Lane[] = [
  { x0: -94, x1: 0, north: -66, south: -60 },
  { x0: -94, x1: 0, north: -46, south: -40 },
];
/** The open ground south of the last row: a court, the fronts on its north side only. */
const COURT = { x0: -92, x1: -6, north: -24, south: -1 };
const POT = [0xa8583a, 0xb86a44, 0x9a4a30, 0x2f6fb3, 0xe9c23b];
const BLOOM = [0xd8303a, 0xe86a9a, 0xf2efe6, 0xe9a23b];
const PAINT = [0x2f6fb3, 0x2f8a5a, 0x8a2a2a, 0x1f4f74, 0x6a3a7a];

export interface Neighbours {
  /** Seats on the benches and the chairs: for extras sitting. */
  seats: { x: number; z: number; yaw: number; height: number; kind: 'bench' | 'chair' }[];
  /** Where two or three stand talking, by a door. */
  talk: { x: number; z: number }[];
}

export function baladLife(batch: Batch, b: OpenBuild): Neighbours {
  const r = rng(1919);
  const out: Neighbours = { seats: [], talk: [] };
  const F = new Frame(batch, 0, 0, 0, 0);

  /** A pot by a wall, with what grows in it. */
  const pot = (x: number, z: number): void => {
    const y = ground(x, z);
    const h = 0.25 + r() * 0.2;
    const rad = 0.13 + r() * 0.08;
    F.cylinder('paint', x, y, z, rad, h, pick(POT, r), 8, rad * 1.25);
    const kind = r();
    if (kind < 0.45) {
      // Basil or mint: a round green head.
      F.geo('paint', new SphereGeometry(rad * 1.5, 6, 4).scale(1, 0.8, 1).translate(x, y + h + rad, z), vary(0x3f7a2e, r, 0.1));
    } else if (kind < 0.8) {
      // Geraniums: green with flowers on top.
      F.geo('paint', new SphereGeometry(rad * 1.4, 6, 4).translate(x, y + h + rad * 0.9, z), vary(0x35702a, r, 0.1));
      const c = pick(BLOOM, r);
      for (let k = 0; k < 4; k++) F.box('paint', x + (r() - 0.5) * rad * 2, y + h + rad * 1.9, z + (r() - 0.5) * rad * 2, 0.07, 0.05, 0.07, c);
    } else {
      // A tall thin one: a sapling of lemon or a cactus.
      F.cylinder('wood', x, y + h, z, 0.015, 0.6, 0x6a5038, 4);
      F.geo('paint', new SphereGeometry(0.22, 6, 4).translate(x, y + h + 0.75, z), vary(0x4a8a36, r, 0.1));
    }
    b.world.post('pot', x, z, rad + 0.05, h + 0.3);
  };

  /** A concrete bench along a wall (`side` is +1 if the wall is north of it), seats for two or three. */
  const mastaba = (x: number, wallZ: number, side: 1 | -1, len: number): void => {
    const z = wallZ + side * 0.22;
    const y = ground(x, z);
    F.span('concrete', x - len / 2, x + len / 2, y - 0.1, y + 0.42, Math.min(wallZ, z + side * 0.22), Math.max(wallZ, z + side * 0.22), vary(0xd8ccb4, r, 0.04));
    F.span('paint', x - len / 2 - 0.01, x + len / 2 + 0.01, y + 0.42, y + 0.44, Math.min(wallZ, z + side * 0.23), Math.max(wallZ, z + side * 0.23), 0x2f6fb3);
    b.world.box(`mastaba-${x.toFixed(0)}-${wallZ}`, x, z, len, 0.44, { y1: y + 0.44 });
    const yaw = side > 0 ? 0 : Math.PI;
    for (let k = 0; k < Math.floor(len / 0.62); k++) out.seats.push({ x: x - len / 2 + 0.35 + k * 0.62, z: z + side * 0.05, yaw, height: 0.44, kind: 'bench' });
  };

  /** A motorbike on its stand against a wall, `turn` its heading. */
  const motorbike = (x: number, z: number, turn: number): void => {
    const y = ground(x, z);
    const M = new Frame(batch, x, y, z, turn);
    const body = pick([0xc8202a, 0x1f3a8a, 0x2a2a2a, 0xe8e6df], r);
    for (const lz of [-0.62, 0.62]) M.geo('paint', new TorusGeometry(0.27, 0.06, 5, 10).rotateY(Math.PI / 2).translate(0, 0.33, lz), 0x1a1a1a);
    for (const lz of [-0.62, 0.62]) M.cylinder('metal', 0, 0.3, lz, 0.07, 0.06, 0x9a9a9a, 6);
    M.box('paint', 0, 0.52, 0, 0.26, 0.3, 0.9, body);
    M.box('paint', 0, 0.75, -0.2, 0.28, 0.1, 0.62, 0x1e1e1e);
    M.box('paint', 0, 0.78, 0.32, 0.3, 0.18, 0.3, body);
    M.rod('metal', [0, 0.45, 0.62], [0, 1.0, 0.48], 0.025, 0x777777);
    M.rod('metal', [-0.34, 1.02, 0.48], [0.34, 1.02, 0.48], 0.02, 0x2a2a2a);
    M.box('glow', 0, 0.9, 0.58, 0.14, 0.12, 0.06, new Color(1, 0.95, 0.8).multiplyScalar(0.3));
    b.world.box(`motorbike-${x.toFixed(0)}`, x, z, 0.5, 1.7, { yaw: turn, y1: y + 1.1 });
  };

  /** A bicycle leant on a wall. */
  const bicycle = (x: number, z: number, turn: number): void => {
    const y = ground(x, z);
    const B = new Frame(batch, x, y, z, turn);
    for (const lz of [-0.5, 0.5]) B.geo('metal', new TorusGeometry(0.33, 0.018, 3, 12).rotateY(Math.PI / 2).translate(0, 0.35, lz), 0x2a2a2a);
    B.rod('metal', [0, 0.35, -0.5], [0, 0.7, 0], 0.02, 0x2f6fb3);
    B.rod('metal', [0, 0.7, 0], [0, 0.35, 0.5], 0.02, 0x2f6fb3);
    B.rod('metal', [0, 0.35, -0.5], [0, 0.72, -0.25], 0.02, 0x2f6fb3);
    B.rod('metal', [0, 0.72, -0.25], [0, 0.72, 0.38], 0.02, 0x2f6fb3);
    B.box('paint', 0, 0.8, -0.27, 0.1, 0.05, 0.22, 0x1a1a1a);
    B.rod('metal', [-0.26, 0.95, 0.42], [0.26, 0.95, 0.42], 0.015, 0x777777);
    b.world.box(`bicycle-${x.toFixed(0)}`, x, z, 0.3, 1.5, { yaw: turn, y1: y + 1 });
  };

  /** A cat, sitting, facing `turn`. */
  const cat = (x: number, y: number, z: number, turn: number, coat: number): void => {
    const C = new Frame(batch, x, y, z, turn);
    C.geo('paint', new SphereGeometry(0.11, 8, 6).scale(0.85, 1.2, 1).translate(0, 0.13, -0.02), coat);
    C.geo('paint', new SphereGeometry(0.065, 8, 6).translate(0, 0.3, 0.04), coat);
    for (const sx of [-1, 1]) C.tri('paint', [sx * 0.025, 0.34, 0.04], [sx * 0.06, 0.34, 0.03], [sx * 0.045, 0.39, 0.035], coat);
    C.rod('paint', [0, 0.03, -0.1], [0.12, 0.02, 0.02], 0.016, coat, 4);
    for (const sx of [-1, 1]) C.box('paint', sx * 0.025, 0.31, 0.1, 0.012, 0.012, 0.005, 0x9ab84a);
  };

  /** A gas bottle, orange or blue. */
  const gas = (x: number, z: number): void => {
    const y = ground(x, z);
    const c = r() < 0.6 ? 0xe06a2a : 0x2a5aa0;
    F.cylinder('paint', x, y, z, 0.15, 0.55, c, 8);
    F.geo('paint', new SphereGeometry(0.15, 8, 3, 0, Math.PI * 2, 0, Math.PI / 2).translate(x, y + 0.55, z), c);
    F.cylinder('metal', x, y + 0.66, z, 0.04, 0.08, 0x9a9a9a, 6);
    b.world.post('gas', x, z, 0.18, 0.75);
  };

  /** A clay water jar (zir) on an iron stand, a cup on a chain. */
  const zir = (x: number, z: number): void => {
    const y = ground(x, z);
    for (const [dx, dz] of [[-0.18, -0.18], [0.18, -0.18], [-0.18, 0.18], [0.18, 0.18]]) F.rod('metal', [x + dx, y, z + dz], [x + dx * 0.8, y + 0.55, z + dz * 0.8], 0.012, 0x2a2a2a);
    F.geo('stone', new SphereGeometry(0.26, 8, 6).scale(1, 1.25, 1).translate(x, y + 0.85, z), 0xb87a54);
    F.cylinder('paint', x, y + 1.13, z, 0.1, 0.08, 0xa86a44, 10);
    F.cylinder('metal', x + 0.25, y + 0.7, z, 0.035, 0.08, 0xc8c8c0, 8);
    b.world.post('zir', x, z, 0.3, 1.2);
  };

  /** An outside stair up a front to a door on the first floor, against the wall at `wallZ`. */
  const stair = (x: number, wallZ: number, side: 1 | -1): void => {
    const y = ground(x, wallZ);
    const steps = 14;
    const rise = 3.1 / steps;
    const run = 0.26;
    const z0 = wallZ + side * 0.02;
    const z1 = wallZ + side * 0.92;
    for (let i = 0; i < steps; i++) F.span('concrete', x + i * run, x + (i + 1) * run, y, y + (i + 1) * rise, Math.min(z0, z1), Math.max(z0, z1), 0xd0c4ac);
    // The landing and a door, a railing of pipe on the open side.
    F.span('concrete', x + steps * run, x + steps * run + 1.1, y + 3.0, y + 3.12, Math.min(z0, z1), Math.max(z0, z1), 0xd0c4ac);
    const zr = wallZ + side * 0.9;
    for (let i = 0; i <= steps; i += 3) F.rod('metal', [x + i * run, y + i * rise, zr], [x + i * run, y + i * rise + 0.95, zr], 0.02, 0x3a4a5a);
    F.rod('metal', [x, y + 0.95, zr], [x + steps * run, y + 3.1 + 0.95, zr], 0.022, 0x3a4a5a);
    F.span('metal', x + steps * run + 0.1, x + steps * run + 1.0, y + 3.12, y + 5.1, wallZ + side * 0.01, wallZ + side * 0.06, pick(PAINT, r));
    b.world.box(`stair-${x.toFixed(0)}`, x + (steps * run + 1.1) / 2, (z0 + z1) / 2, steps * run + 1.1, 0.92, { y1: y + 3.2 });
  };

  /** Lines of washing across a lane, from wall to wall, at a first-floor window's height. */
  const across = (x: number, zA: number, zB: number): void => {
    const y = ground(x, (zA + zB) / 2) + 4.4 + r() * 0.9;
    const W = new Frame(batch, x, 0, (zA + zB) / 2, Math.PI / 2);
    const half = Math.abs(zB - zA) / 2;
    washing(W, -half, half, y, 0, r);
  };

  batch.small(80, () => {
    for (const L of LANES) {
      // Washing: four or five lines down each lane, never at the same height twice running.
      for (let x = L.x0 + 6 + r() * 6; x < L.x1 - 4; x += 12 + r() * 10) across(x, L.north, L.south);
      // Along both fronts: pots in twos and threes by doors, gas bottles, and every so often something bigger.
      for (const [wall, side] of [[L.north, 1], [L.south, -1]] as const) {
        let x = L.x0 + 2 + r() * 3;
        let n = 0;
        while (x < L.x1 - 3) {
          const k = n++ % 6;
          const z = wall + side * 0.35;
          if (k === 0 || k === 3) { pot(x, z); pot(x + 0.5, z + side * 0.05); if (r() < 0.5) pot(x + 1.0, z); x += 4 + r() * 3; } else if (k === 1) {
            mastaba(x + 1, wall, side, 1.9);
            out.talk.push({ x: x + 1, z: wall + side * 1.6 });
            x += 5 + r() * 3;
          } else if (k === 2) { gas(x, wall + side * 0.25); if (r() < 0.6) gas(x + 0.38, wall + side * 0.25); x += 4 + r() * 4; } else if (k === 4) {
            if (r() < 0.6) motorbike(x + 0.8, wall + side * 0.55, Math.PI / 2 + (r() - 0.5) * 0.2); else bicycle(x + 0.8, wall + side * 0.3, Math.PI / 2);
            x += 5 + r() * 3;
          } else {
            zir(x, wall + side * 0.4);
            // Two chairs out by a door, a tray of tea on a crate between them.
            monobloc(F, x + 1.0, wall + side * 0.55, side > 0 ? 0.2 : Math.PI - 0.2, 0xf2f2ee, ground(x + 1, wall));
            monobloc(F, x + 2.0, wall + side * 0.55, side > 0 ? -0.2 : Math.PI + 0.2, pick([0xf2f2ee, 0x2f6fb3, 0x2f8a5a], r), ground(x + 2, wall));
            for (const cx of [x + 1.0, x + 2.0]) { out.seats.push({ x: cx, z: wall + side * 0.55, yaw: side > 0 ? 0 : Math.PI, height: 0.44, kind: 'chair' }); b.world.post('lane-chair', cx, wall + side * 0.55, 0.24, 0.9); }
            x += 5 + r() * 3;
          }
        }
      }
      // An outside stair to a roof room, one a lane, and a cat on its third step.
      const sx = L.x0 + 30 + r() * 30;
      stair(sx, L.south, -1);
      cat(sx + 0.65, ground(sx, L.south) + 3 * (3.1 / 14), L.south - 0.45, Math.PI * 0.6, pick([0xd8a060, 0x3a3634, 0xe8e2d6], r));
    }
    // The court south of the last row: a long bench in the shade of the fronts, a pitch of children's chalk lines,
    // a motorbike and two cats, pots along its edge.
    mastaba(-70, COURT.north, 1, 3.1);
    mastaba(-38, COURT.north, 1, 2.5);
    mastaba(-14, COURT.north, 1, 2.5);
    out.talk.push({ x: -58, z: COURT.north + 3 }, { x: -26, z: COURT.north + 2.4 });
    for (let x = COURT.x0 + 4; x < COURT.x1 - 2; x += 5 + r() * 4) pot(x, COURT.north + 0.35);
    motorbike(-50, COURT.north + 0.6, Math.PI / 2);
    zir(-31, COURT.north + 0.4);
    cat(-69.2, ground(-69.2, -23.6) + 0.44, -23.65, 0.3, 0xd8a060);
    cat(-44, ground(-44, -22.5), -22.5, 2.2, 0x3a3634);
    across(-80, COURT.north, COURT.north + 0.01);

    // Sharia El Madrasa: the row ends facing the street dressed as fronts (the wall at x -95, facing west).
    for (const [z0, z1] of [[-80, -66], [-60, -46], [-40, -24]] as const) {
      const E = new Frame(batch, -95.1, ground(-95.3, (z0 + z1) / 2), 0, -Math.PI / 2);
      // In this frame local x is world z and local z points out to the street (west).
      const a = z0; const c = z1;
      const len = c - a;
      // A painted dado and a band, a door with its step and lamp, a barred window, a meter box and an air conditioner.
      E.span('paint', a + 0.05, c - 0.05, 0.02, 1.1, 0.0, 0.03, pick([0x2f6fb3, 0x2f8a5a, 0xa8583a], r));
      E.span('paint', a + 0.05, c - 0.05, 1.1, 1.18, 0.0, 0.035, 0xf2efe6);
      const dx = a + len * (0.25 + r() * 0.2);
      E.span('metal', dx - 0.55, dx + 0.55, 0, 2.2, 0.0, 0.06, vary(pick(PAINT, r), r, 0.05));
      for (const y of [0.55, 1.25, 1.9]) E.span('metal', dx - 0.47, dx + 0.47, y, y + 0.05, 0.06, 0.08, 0x1a1a1a);
      E.span('concrete', dx - 0.75, dx + 0.75, -0.2, 0.14, 0.0, 0.32, 0xb8b0a0);
      E.box('glow', dx, 2.45, 0.1, 0.16, 0.2, 0.16, new Color(1, 0.8, 0.5), 0, 0);
      const wx = a + len * (0.62 + r() * 0.12);
      E.quad('glass', [wx - 0.5, 1.3, 0.02], [wx + 0.5, 1.3, 0.02], [wx + 0.5, 2.1, 0.02], [wx - 0.5, 2.1, 0.02], 0x101418);
      for (let k = 0; k <= 5; k++) E.rod('metal', [wx - 0.5 + k * 0.2, 1.28, 0.08], [wx - 0.5 + k * 0.2, 2.12, 0.08], 0.012, 0x2a2a2a, 4);
      E.box('metal', dx + 1.1, 1.6, 0.08, 0.36, 0.44, 0.14, 0xb8bcbe);
      E.box('metal', wx, 3.4, 0.25, 0.8, 0.5, 0.5, 0xe8e8e2);
      E.rod('metal', [wx + 0.3, 3.15, 0.3], [wx + 0.3, 0.2, 0.06], 0.015, 0xd8d8d8);
      // Posters pasted in a cluster: an election face, a lesson-giver's number, a football match; torn at the edges.
      for (let k = 0; k < 5; k++) {
        const px = a + len * 0.78 + (k % 3) * 0.62 - 0.6;
        const py = 1.45 + Math.floor(k / 3) * 0.86;
        if (px + 0.3 > c - 0.1) continue;
        const ground0 = pick([0xf2efe6, 0xe9c23b, 0xd8402f, 0x2f6fb3, 0x2f8a5a], r);
        E.span('paint', px - 0.27, px + 0.27, py, py + 0.76, 0.03, 0.035, vary(ground0, r, 0.06));
        E.span('paint', px - 0.2, px + 0.2, py + 0.44, py + 0.68, 0.035, 0.04, pick([0x2a2a2a, 0xf2efe6, 0x8a6a50], r));
        for (let l = 0; l < 3; l++) E.span('paint', px - 0.2, px - 0.2 + 0.4 * (0.5 + r() * 0.5), py + 0.08 + l * 0.1, py + 0.13 + l * 0.1, 0.035, 0.04, pick([0x2a2a2a, 0xc8202a, 0x1f3a8a], r));
      }
      // A pot or two at the foot of the wall.
      for (let k = 0; k < 2; k++) pot(-95.35, a + len * (0.08 + k * 0.5));
    }
    schoolMural(F, r);
  });
  return out;
}

/**
 * The school's yard wall on Sharia El Madrasa, painted by its children: panels of sea and boats,
 * a sun, fish, a palm and the flag, between the blue band and the coping, and handprints under it.
 */
function schoolMural(F: Frame, r: () => number): void {
  const S = BLOCKS.school;
  const X = S.x1 + 0.02;
  const y0 = ground(X + 0.5, (S.z0 + S.z1) / 2);
  const q = (z0: number, z1: number, a: number, b: number, c: number, x = X): void => F.quad('paint', [x, y0 + a, z0], [x, y0 + a, z1], [x, y0 + b, z1], [x, y0 + b, z0], c);
  const tri = (p: [number, number], s: [number, number], t: [number, number], c: number, x = X + 0.004): void => F.tri('paint', [x, y0 + p[1], p[0]], [x, y0 + s[1], s[0]], [x, y0 + t[1], t[0]], c);
  for (const [za, zb] of [[S.z0 + 0.6, -44.6], [-39.4, S.z1 - 0.6]] as const) {
    for (let z = za; z < zb - 2.6; z += 3.2) {
      const z1 = z + 2.9;
      const motif = Math.floor(r() * 4);
      // The panel's sky, its sea below; the white band and the blue band of the wall stay under it.
      q(z, z1, 1.36, 2.3, motif === 3 ? 0xf2e6c8 : 0x8fc8ea);
      q(z, z1, 1.36, 1.7, 0x2f7fc1, X + 0.002);
      for (let k = 0; k < 5; k++) tri([z + k * 0.58, 1.7], [z + k * 0.58 + 0.58, 1.7], [z + k * 0.58 + 0.29, 1.78], 0x2f7fc1, X + 0.002);
      // A sun in the corner.
      const sz = z1 - 0.4;
      for (let k = 0; k < 8; k++) { const a = (k / 8) * Math.PI * 2; tri([sz, 2.02], [sz + Math.cos(a) * 0.2, 2.02 + Math.sin(a) * 0.2], [sz + Math.cos(a + 0.8) * 0.2, 2.02 + Math.sin(a + 0.8) * 0.2], 0xf2c040); }
      if (motif === 0 || motif === 3) {
        // A boat with a sail.
        const bz = z + 0.6 + r() * 0.6;
        F.quad('paint', [X + 0.006, y0 + 1.62, bz], [X + 0.006, y0 + 1.62, bz + 0.9], [X + 0.006, y0 + 1.78, bz + 1.05], [X + 0.006, y0 + 1.78, bz - 0.1], 0xc8302a);
        tri([bz + 0.45, 1.8], [bz + 0.45, 2.22], [bz + 0.85, 1.82], 0xf2efe6, X + 0.008);
      }
      if (motif === 1) {
        // Fish in the sea, a palm on a strip of beach.
        for (let k = 0; k < 3; k++) { const fz = z + 0.5 + k * 0.7; tri([fz, 1.5], [fz + 0.3, 1.58], [fz + 0.3, 1.42], pick([0xf08a24, 0xe9c23b, 0xe86a9a], r), X + 0.006); tri([fz + 0.3, 1.5], [fz + 0.42, 1.58], [fz + 0.42, 1.42], 0xf08a24, X + 0.006); }
        F.rod('paint', [X + 0.008, y0 + 1.72, z + 2.2], [X + 0.008, y0 + 2.15, z + 2.1], 0.025, 0x8a5a2a, 4);
        for (const d of [-0.25, -0.1, 0.1, 0.25]) tri([z + 2.1, 2.16], [z + 2.1 + d, 2.02], [z + 2.1 + d * 1.2, 2.1], 0x3a8a3a);
      }
      if (motif === 2) {
        // The flag on a pole and children holding hands.
        F.rod('paint', [X + 0.008, y0 + 1.72, z + 0.5], [X + 0.008, y0 + 2.26, z + 0.5], 0.015, 0x444444, 4);
        for (const [a, b, c] of [[2.14, 2.24, 0xc8202a], [2.04, 2.14, 0xf2f2f2], [1.94, 2.04, 0x1a1a1a]] as const) q(z + 0.52, z + 0.92, a, b, c, X + 0.008);
        for (let k = 0; k < 4; k++) {
          const cz = z + 1.2 + k * 0.32;
          const c = pick([0xd8402f, 0x2f9a5e, 0xe9a23b, 0x5a3e8c], r);
          tri([cz - 0.08, 1.74], [cz + 0.08, 1.74], [cz, 1.92], c, X + 0.008);
          F.box('paint', X + 0.008, y0 + 1.97, cz, 0.004, 0.09, 0.09, 0xb88a64);
        }
      }
      // Handprints under the white band, in every colour.
      for (let k = 0; k < 6; k++) q(z + 0.2 + k * 0.45 + r() * 0.1, z + 0.32 + k * 0.45 + r() * 0.1, 0.55 + r() * 0.3, 0.68 + r() * 0.3, pick([0xd8402f, 0xe9c23b, 0xf2efe6, 0x2f9a5e, 0xe86a9a], r), X + 0.002);
    }
  }
}
