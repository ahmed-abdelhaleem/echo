import { Color, Vector3 } from 'three';
import type { TownBuild } from './town-build';
import { kitBuilding } from './town-buildings-front';
import { house, onFace, paneOnFace, type Opening } from './town-buildings-house';
import { Frame, rng, type Batch } from './town-buildings-kit';
import { BLOCKS, groundAt, PLANTERS, SPOTS } from './town-plan';

/**
 * The apartment block between West Street and the lane: tall houses on all four sides of
 * a courtyard. Noor's front door opens onto High Street at SPOTS.home, under a stairwell
 * that is lit all night; a carriage arch leads from High Street into the courtyard.
 */

const B = BLOCKS.apartments;
const LINE = B.z1;
const BACK = LINE - 10;

/** Ground-floor windows evenly along a span, for kit fronts. */
function groundWindows(s0: number, s1: number, n: number, skip: (s: number) => boolean = () => false): Opening[] {
  const out: Opening[] = [];
  const step = (s1 - s0) / n;
  for (let i = 0; i < n; i++) {
    const c = s0 + step * (i + 0.5);
    if (skip(c)) continue;
    out.push({ s0: c - 0.65, s1: c + 0.65, y0: 0.95, y1: 2.55, kind: 'window', floor: 0, glass: i % 2 ? 'glassA' : 'glassB' });
  }
  return out;
}

export async function apartments(c: TownBuild, batch: Batch): Promise<void> {
  const r = rng(5);
  // High Street range, west to east.
  await kitBuilding(c, batch, {
    rect: { x0: -53.5, x1: -41.5, z0: BACK, z1: LINE }, facing: 's', bays: ['large', 'offset', 'offset', 'large'], floors: 5,
    wall: 'brick', tint: 0xa8806e, roof: 'slate', ridge: 'x', seed: 101, left: 'auto', back: 'auto', chimneys: 2, name: 'apartments corner',
    ground: [...groundWindows(0, 12, 4, (s) => s > 7 && s < 9), { s0: 7.45, s1: 8.55, y0: 0, y1: 2.75, kind: 'door', glass: 'glassC' }], door: 0x22324a,
  });
  await kitBuilding(c, batch, {
    rect: { x0: -41.5, x1: -32.5, z0: BACK, z1: LINE }, facing: 's', bays: ['small', 'double', 'small'], floors: 4,
    wall: 'render', tint: 0xe6d6b8, roof: 'flat', seed: 102, back: 'auto', name: 'apartments 2',
    ground: [...groundWindows(0, 9, 3, (s) => s > 3 && s < 6), { s0: 3.95, s1: 5.05, y0: 0, y1: 2.75, kind: 'door', glass: 'glassA' }], door: 0x6a2a2a,
  });
  // Noor's house: the middle bay is the stairwell, lit on every landing.
  const noor = await kitBuilding(c, batch, {
    rect: { x0: -32.5, x1: -23.5, z0: BACK, z1: LINE }, facing: 's', bays: ['small', 'plain', 'small'], floors: 4,
    wall: 'render', tint: 0xd9b88f, roof: 'slate', ridge: 'x', seed: 103, back: 'auto', name: 'noor house', chimneys: 2,
    ground: [...groundWindows(0, 9, 3, (s) => s > 3 && s < 6), { s0: SPOTS.home.x + 32.5 - 0.62, s1: SPOTS.home.x + 32.5 + 0.62, y0: 0, y1: 2.85, kind: 'door', glass: 'glassC' }],
    door: 0x1f3f3a, trim: 0xf0ebe0,
  });
  const F = noor.frame;
  // The first landing would sit right on the door's head and read as a white frame floating
  // over the fanlight, so the stairwell shows from the second landing up. Frames lie flat on
  // the render with a dark edge, like the other windows' reveals, rather than standing proud.
  for (let f = 2; f < 4; f++) {
    // Landing windows sit half a floor up from the flats' windows; the plain kit bay is just in front.
    const y0 = f * 3 + 0.05 - 1.5 + 0.9;
    onFace(F, noor.front, 'dark', 3.86, 5.14, y0 - 0.09, y0 + 1.64, -0.012, 0, 0x2a2622, 0);
    // Glass onto a lit landing (the late set of windows), not a bare glowing panel.
    paneOnFace(F, noor.front, 'glassC', 3.95, 5.05, y0, y0 + 1.55, -0.02, [[0.37, 0.12, 0.3][f - 1], 0.25, 0.11], [[0.7, 0.9], [1.8, 0.9], [1.8, 2.45], [0.7, 2.45]]);
    for (const s of [3.9, 5.05]) onFace(F, noor.front, 'paint', s, s + 0.05, y0 - 0.04, y0 + 1.59, -0.035, -0.012, 0xe8e2d4, 0);
    for (const y of [y0 - 0.05, y0 + 1.55]) onFace(F, noor.front, 'paint', 3.9, 5.1, y, y + 0.05, -0.035, -0.012, 0xe8e2d4, 0);
    onFace(F, noor.front, 'stone', 3.82, 5.18, y0 - 0.17, y0 - 0.09, -0.1, 0, 0xd8d0c0, 0);
    onFace(F, noor.front, 'paint', 3.95, 5.05, y0 + 0.76, y0 + 0.8, -0.03, -0.015, 0xe8e2d4, 0);
  }
  // A lamp by her door, a bell panel and the house number.
  const dx = SPOTS.home.x + 32.5;
  onFace(F, noor.front, 'neon', dx + 0.9, dx + 1.1, 2.3, 2.6, -0.12, -0.02, new Color(1.0, 0.75, 0.45));
  onFace(F, noor.front, 'metal', dx + 0.88, dx + 1.12, 2.6, 2.66, -0.14, 0, 0x1a1a1a, 0);
  onFace(F, noor.front, 'chrome', dx - 0.95, dx - 0.75, 1.15, 1.55, -0.03, 0, 0xb8b4aa, 0);
  for (let k = 0; k < 5; k++) onFace(F, noor.front, 'dark', dx - 0.92, dx - 0.78, 1.2 + k * 0.07, 1.24 + k * 0.07, -0.04, -0.02, 0x202020, 0);
  c.lamps.push({ at: new Vector3(SPOTS.home.x + 1, groundAt(SPOTS.home.x, LINE) + 2.5, LINE + 0.35), color: 0xffc483, power: 6, reach: 7 });

  // The archway building: its second bay is a passage into the courtyard.
  const arch: Opening = { s0: 3.3, s1: 5.7, y0: -0.6, y1: 2.9, kind: 'arch' };
  const archB = await kitBuilding(c, batch, {
    rect: { x0: -23.5, x1: -14.5, z0: BACK, z1: LINE }, facing: 's', bays: ['offset', 'large', 'offset'], floors: 4,
    wall: 'render', tint: 0xa9bfb4, roof: 'flat', seed: 104, back: [{ ...arch, s0: 9 - arch.s1, s1: 9 - arch.s0 }], name: 'apartments arch', noBlock: true,
    ground: [...groundWindows(0, 9, 3, (s) => s > 3 && s < 6), arch],
  });
  // Passage lining: two walls and a vaulted-looking ceiling, darker than the street.
  const A = archB.frame;
  const x0 = arch.s0;
  const x1 = arch.s1;
  A.box('render', x0 - 0.1, 1.15, -5, 0.2, 3.5, 10, 0x8a8478, 0, 0);
  A.box('render', x1 + 0.1, 1.15, -5, 0.2, 3.5, 10, 0x8a8478, 0, 0);
  A.box('render', (x0 + x1) / 2, 3.0, -5, x1 - x0 + 0.4, 0.2, 10, 0x77726a, 0, 0);
  A.box('paving', (x0 + x1) / 2, 0.01, -5, x1 - x0, 0.02, 10, 0x9a948a, 0, 1);
  A.box('neon', (x0 + x1) / 2, 2.86, -5, 0.5, 0.06, 0.18, new Color(0.9, 0.85, 0.7), 0, 0);
  c.lamps.push({ at: new Vector3(A.wx((x0 + x1) / 2, -5), A.y + 2.7, A.wz((x0 + x1) / 2, -5)), color: 0xffe2b0, power: 3, reach: 6 });
  // Blockers either side of the passage.
  c.world.box('arch west', -23.5 + x0 / 2, (BACK + LINE) / 2, x0, 10, { y1: 14, camera: true });
  c.world.box('arch east', -14.5 - (9 - x1) / 2, (BACK + LINE) / 2, 9 - x1, 10, { y1: 14, camera: true });
  c.world.box('arch top', -23.5 + (x0 + x1) / 2, (BACK + LINE) / 2, x1 - x0, 10, { y0: 3, y1: 14, camera: true });

  house(c, batch, {
    rect: { x0: -14.5, x1: B.x1, z0: BACK, z1: LINE }, facing: 's', floors: 5, groundH: 3.2, floorH: 2.95, wall: 'render', tint: 0xb9c6cf, roof: 'slate', ridge: 'x',
    seed: 105, right: 'auto', back: 'auto', doorAt: 2.2, name: 'apartments lane corner',
  });

  // West Street range.
  house(c, batch, {
    rect: { x0: -53.5, x1: -43.5, z0: B.z0, z1: BACK }, facing: 'w', floors: 4, groundH: 3.1, floorH: 2.95, wall: 'brick', tint: 0xc09080, roof: 'slate', ridge: 'x',
    seed: 106, left: 'auto', right: 'none', back: 'auto', doorAt: 12, name: 'apartments west',
  });
  // Mill Lane range, three houses of different heights.
  const north: [number, number, number, number, 'brick' | 'render', 'slate' | 'flat' | 'clay'][] = [
    [-43.5, -31.5, 4, 0xd8c8a8, 'render', 'slate'], [-31.5, -19, 3, 0xb48270, 'brick', 'clay'], [-19, B.x1, 4, 0xe0d4c4, 'render', 'flat'],
  ];
  north.forEach(([a, b, floors, tint, wall, roof], i) => house(c, batch, {
    rect: { x0: a, x1: b, z0: B.z0, z1: B.z0 + 9.6 }, facing: 'n', floors, groundH: 3.1, floorH: 2.95, wall, tint, roof, ridge: 'x', seed: 110 + i,
    left: i === 2 ? 'auto' : 'blank', right: 'blank', back: 'auto', name: `apartments north ${i}`,
  }));
  // Lane range closing the courtyard on the east.
  house(c, batch, {
    rect: { x0: -13, x1: B.x1, z0: B.z0 + 9.6, z1: BACK }, facing: 'e', floors: 4, groundH: 3.1, floorH: 2.95, wall: 'brick', tint: 0xb08a74, roof: 'slate', ridge: 'x',
    seed: 115, left: 'none', right: 'none', back: 'auto', doorAt: 7, name: 'apartments east',
  });

  courtyard(c, batch, r);
}

/** Paving, a bin store, bikes and planters in the courtyard. */
function courtyard(c: TownBuild, batch: Batch, r: () => number): void {
  const x0 = -43.5;
  const x1 = -13;
  const z0 = B.z0 + 9.6;
  const z1 = BACK;
  const y = groundAt((x0 + x1) / 2, (z0 + z1) / 2);
  const F = new Frame(batch, 0, y, 0, 0);
  F.quad('paving', [x0, 0.012, z1], [x1, 0.012, z1], [x1, 0.012, z0], [x0, 0.012, z0], 0xb0a89c);
  // A square of lawn in the middle, edged in stone. The lawn is the park's own grass (town-land, COURTYARD_LAWN).
  F.box('stone', -28, 0.08, -15.4, 9.3, 0.14, 0.18, 0xcfc6b6, 0, 1);
  F.box('stone', -28, 0.08, -19, 9.3, 0.14, 0.18, 0xcfc6b6, 0, 1);
  for (const x of [-32.6, -23.4]) F.box('stone', x, 0.08, -17.2, 0.18, 0.14, 3.4, 0xcfc6b6, 0, 1);
  // Bin store: a timber screen with a slate lid.
  F.box('timber', -40.5, 0.7, -24.8, 4.2, 1.4, 1.6, 0x6b5440, 0, 1);
  F.box('slate', -40.5, 1.45, -24.8, 4.4, 0.08, 1.8, 0x7a7f84, 0.0);
  c.world.box('bin store', -40.5, -24.8, 4.4, 1.8, { y1: y + 1.5 });
  // Bikes against a rack.
  for (let i = 0; i < 4; i++) bike(F, -17 + i * 0.75, -25.2, Math.PI / 2, [0x2a4a6a, 0x8a2a2a, 0x2a2a2a, 0x5a7a4a][i]);
  c.world.box('bikes', -15.9, -25.2, 3.2, 1.8, { y1: y + 1 });
  // Planters with shrubs along the walls.
  // The shrubs are leafy mounds from the town's tree kit (town-land-streets, PLANTERS).
  for (const { x, z } of PLANTERS.courtyard) {
    const along = x === -15 ? Math.PI / 2 : 0;
    F.box('timber', x, 0.3, z, 1.2, 0.6, 0.6, 0x5a4636, along, 1);
    F.box('dark', x, 0.58, z, 1.08, 0.04, 0.48, 0x2a2018, along, 1);
    r();
    r();
    c.world.box('planter', x, z, 1.2, 0.6, { yaw: along, y1: y + 0.6 });
  }
  // The courtyard bench, from the seat list.
  benchAt(c, F, -28, -21.2, Math.PI);
  // A washing line between two posts.
  for (const x of [-39, -33]) F.box('metal', x, 1.0, -15.6, 0.06, 2.0, 0.06, 0x555a5c, 0, 1);
  F.box('metal', -36, 1.85, -15.6, 6, 0.012, 0.012, 0xdddddd, 0);
  const cloth = [0xe8e0d0, 0x5a7aa0, 0xc05050, 0xf0f0f0, 0x6a9a6a];
  for (let i = 0; i < 6; i++) F.box('canvas', -38.4 + i * 0.95, 1.55, -15.6, 0.55 + r() * 0.2, 0.5 + r() * 0.25, 0.01, cloth[i % cloth.length], 0);
}

/** A simple bike: two wheels as thin rings of boxes, a frame, a saddle and bars. */
export function bike(F: Frame, x: number, z: number, yaw: number, colour: number): void {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  const at = (u: number): [number, number] => [x + u * c, z - u * s];
  // Tyres as closed rings in the wheel's own plane, seen from both sides and along the tread:
  // boxes laid round a circle stay level and read from afar as a ladder of floating dashes.
  const ox = s * 0.018;
  const oz = c * 0.018;
  const SEG = 14;
  for (const u of [-0.52, 0.52]) {
    const [wx, wz] = at(u);
    const ring = (a: number, r: number): [number, number, number] => [wx + Math.cos(a) * r * c, 0.34 + Math.sin(a) * r, wz - Math.cos(a) * r * s];
    for (let k = 0; k < SEG; k++) {
      const a0 = (k / SEG) * Math.PI * 2;
      const a1 = ((k + 1) / SEG) * Math.PI * 2;
      const [o0, o1, i0, i1] = [ring(a0, 0.34), ring(a1, 0.34), ring(a0, 0.3), ring(a1, 0.3)];
      const side = (d: number, p: [number, number, number]): [number, number, number] => [p[0] + ox * d, p[1], p[2] + oz * d];
      F.quad('metal', side(1, i0), side(1, o0), side(1, o1), side(1, i1), 0x151515);
      F.quad('metal', side(-1, i1), side(-1, o1), side(-1, o0), side(-1, i0), 0x151515);
      F.quad('metal', side(-1, o0), side(-1, o1), side(1, o1), side(1, o0), 0x151515);
    }
    // Hub and two crossed spokes, thin enough to read as a wheel's middle.
    F.box('chrome', wx, 0.34, wz, 0.05, 0.05, 0.05, 0x9a9a9a, yaw);
    F.box('chrome', wx, 0.34, wz, 0.6 * Math.abs(c) + 0.012, 0.012, 0.6 * Math.abs(s) + 0.012, 0x8a8a8a, 0);
    F.box('chrome', wx, 0.34, wz, 0.012, 0.6, 0.012, 0x8a8a8a, 0);
  }
  const [mx, mz] = at(0);
  F.box('metal', mx, 0.55, mz, 0.9, 0.04, 0.04, colour, yaw);
  const [sx, sz] = at(-0.25);
  F.box('metal', sx, 0.62, sz, 0.04, 0.55, 0.04, colour, yaw);
  F.box('dark', sx, 0.92, sz, 0.24, 0.05, 0.1, 0x1a1a1a, yaw);
  const [hx, hz] = at(0.45);
  F.box('metal', hx, 0.85, hz, 0.04, 0.5, 0.04, colour, yaw);
  F.box('metal', hx, 1.08, hz, 0.06, 0.03, 0.5, 0x222222, yaw);
}

/** A slatted park bench whose sitter faces `yaw`; (x, z) is the middle of the seat. */
export function benchAt(c: TownBuild, F: Frame, x: number, z: number, yaw: number, paint = 0x2f4a3c): void {
  const fx = Math.sin(yaw);
  const fz = Math.cos(yaw);
  // Seat slats run along the bench; the back leans behind the sitter.
  for (let k = 0; k < 4; k++) {
    const d = -0.2 + k * 0.12;
    F.box('timber', x + fx * d, 0.44, z + fz * d, 1.7, 0.035, 0.09, 0x8a6440, yaw);
  }
  for (let k = 0; k < 3; k++) {
    const d = -0.3 - k * 0.02;
    F.box('timber', x + fx * d, 0.62 + k * 0.13, z + fz * d, 1.7, 0.09, 0.03, 0x8a6440, yaw);
  }
  for (const side of [-0.75, 0.75]) {
    const sx = x - fz * side;
    const sz = z + fx * side;
    F.box('metal', sx + fx * 0.05, 0.22, sz + fz * 0.05, 0.05, 0.44, 0.06, paint, yaw);
    F.box('metal', sx - fx * 0.2, 0.22, sz - fz * 0.2, 0.05, 0.44, 0.06, paint, yaw);
    F.box('metal', sx - fx * 0.08, 0.42, sz - fz * 0.08, 0.05, 0.05, 0.6, paint, yaw);
    F.box('metal', sx - fx * 0.31, 0.68, sz - fz * 0.31, 0.05, 0.5, 0.05, paint, yaw);
    F.box('metal', sx + fx * 0.05, 0.62, sz + fz * 0.05, 0.05, 0.05, 0.45, paint, yaw);
  }
  c.world.box('bench', F.wx(x - fx * 0.08, z - fz * 0.08), F.wz(x - fx * 0.08, z - fz * 0.08), 1.75, 0.6, { yaw: yaw + F.yaw, y1: F.y + 0.9 });
}
