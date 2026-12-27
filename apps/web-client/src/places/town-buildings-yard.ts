import { Color, Vector3 } from 'three';
import { SIGN } from './street-props';
import type { TownBuild } from './town-build';
import { house, onFace, type Opening } from './town-buildings-house';
import { ball, Frame, rng, Signs, type Batch } from './town-buildings-kit';
import { BLOCKS, groundAt, SPOTS } from './town-plan';

/**
 * The working end of the harbour: boat sheds and a warehouse in the yard, the ferry
 * office on the quay, the old steps up through an arch to Harbor Street, and the fuel
 * station on the corner of Quay Road and West Street.
 */

const Y = BLOCKS.yard;

function plate(c: TownBuild, F: Frame, x: number, y: number, z: number, yaw: number, w: number, h: number, draw: (g: CanvasRenderingContext2D, W: number, H: number) => void): void {
  // The longer side gets 512 pixels.
  const W = w >= h ? 512 : Math.round((512 * w) / h / 8) * 8;
  const H = w >= h ? Math.max(32, Math.round((512 * h) / w / 8) * 8) : 512;
  const s = Signs.of(c);
  s.put(c.fixed, s.cell(W, H, draw), w, h, F.wx(x, z), F.y + y, F.wz(x, z), F.yaw + yaw);
}

export function yard(c: TownBuild, batch: Batch): void {
  const r = rng(404);
  // Boat sheds along Ferry Street, doors open to the yard.
  const sheds: [number, number, number][] = [[-27, -15, 0x5a6a72], [-13, -1, 0x7a5040], [1, 13, 0x4a5a4a]];
  for (const [i, [z0, z1, tint]] of sheds.entries()) {
    const doors: Opening[] = [{ s0: 2.5, s1: 9.5, y0: -0.6, y1: 4.2, kind: 'hole' }];
    const b = house(c, batch, {
      rect: { x0: Y.x0 + 0.5, x1: Y.x0 + 12.5, z0, z1 }, facing: 'e', floors: 1, groundH: 5.2, wall: 'render', tint, roof: 'iron', ridge: 'z', pitch: 0.42,
      seed: 400 + i, front: doors, back: 'blank', left: 'auto', right: 'auto', chimneys: 0, name: `boat shed ${i}`, noBlock: true,
    });
    // Timber cladding boards over the render, big doors folded back, a boat inside.
    const F = b.frame;
    for (let s = 0.1; s < b.width; s += 0.3) if (s < 2.4 || s > 9.6) onFace(F, b.front, 'timber', s, s + 0.26, 0, 5.2, -0.04, 0.02, new Color(tint).multiplyScalar(0.95 + r() * 0.1), 0);
    onFace(F, b.front, 'timber', 2.4, 9.6, 4.2, 5.4, -0.04, 0.02, new Color(tint).multiplyScalar(0.9), 0);
    for (const s of [2.5, 8.3]) onFace(F, b.front, 'timber', s, s + 1.2, 0.05, 4.1, -1.25, -0.05, new Color(tint).multiplyScalar(0.85), 0);
    F.box('dark', 6, 2.6, -6, 11.4, 5.2, 11.4, 0x2a2826, 0, 1);
    boat(F, 6, -5.5, r);
    const w = c.world;
    const cx = (z0 + z1) / 2;
    w.box('shed back', Y.x0 + 3, cx, 5, z1 - z0, { y1: 6, camera: true });
    w.box('shed side', Y.x0 + 8.5, z0 + 0.4, 8, 0.8, { y1: 6, camera: true });
    w.box('shed side', Y.x0 + 8.5, z1 - 0.4, 8, 0.8, { y1: 6, camera: true });
    w.box('boat', Y.x0 + 6.5, cx, 2.4, 6.5, { y1: 2 });
  }
  // The warehouse: tall brick, gable to the quay, loading doors on the yard side.
  const wh = house(c, batch, {
    rect: { x0: 84, x1: 99.5, z0: -28, z1: 14 }, facing: 'w', floors: 3, groundH: 4.2, floorH: 3.4, wall: 'brick', tint: 0xa07060, roof: 'iron', ridge: 'x', pitch: 0.35,
    seed: 410, chimneys: 0, back: 'blank', left: 'auto', right: 'auto', name: 'warehouse',
    front: [
      { s0: 6, s1: 10, y0: -0.6, y1: 3.8, kind: 'door', leaf: 0x3a4a5a, glass: 'glassB' }, { s0: 20, s1: 24, y0: -0.6, y1: 3.8, kind: 'door', glass: 'glassB' },
      ...[2, 13, 16, 28, 31, 36, 39].map((s): Opening => ({ s0: s, s1: s + 1.4, y0: 1.4, y1: 3.4, kind: 'window', floor: 0, glass: 'glassB' })),
      ...[2, 6, 10, 14, 18, 22, 26, 30, 34, 38].flatMap((s) => [5.2, 8.6].map((y, k): Opening => ({ s0: s, s1: s + 1.6, y0: y, y1: y + 2.0, kind: 'window', floor: y - 0.8, glass: k ? 'glassC' : 'glassA' }))),
    ],
  });
  plate(c, wh.frame, 21, 11.9, 0.03, 0, 9, 1.1, (g, W, H) => {
    g.fillStyle = '#2a2420';
    g.fillRect(0, 0, W, H);
    g.fillStyle = '#e8dcc0';
    g.font = `700 ${H * 0.62}px ${SIGN}`;
    g.textAlign = 'center';
    g.fillText('HARBOR STORES  ·  1887', W / 2, H * 0.74);
  });
  // Crane arm over the loading door.
  wh.frame.box('metal', 8, 9.8, 0.8, 0.18, 0.18, 1.8, 0x2a2c2e, 0);
  wh.frame.box('metal', 8, 9.2, 1.6, 0.04, 1.2, 0.04, 0x1a1a1a, 0);

  // Ferry office on the quay: two floors, gable to the water, a clock in the gable.
  const fo = house(c, batch, {
    rect: { x0: 67, x1: 78, z0: 30, z1: Y.z1 }, facing: 's', floors: 2, groundH: 3.4, floorH: 3.0, wall: 'render', tint: 0xe8e2d2, roof: 'slate', ridge: 'z', pitch: 0.75,
    seed: 420, doorAt: 5.5, left: 'auto', right: 'auto', back: 'auto', trim: 0x1f3a4a, door: 0x1f3a4a, chimneys: 1, name: 'ferry office',
  });
  const F = fo.frame;
  F.cylinder('paint', 5.5, 7.2, 0.06, 0.55, 0.06, 0xf4f0e6, 20);
  F.quad('dark', [5.5, 7.55, 0.13], [5.52, 7.55, 0.13], [5.52, 7.2 + 0.06, 0.13], [5.5, 7.2 + 0.06, 0.13], 0x111111);
  F.box('dark', 5.5, 7.42, 0.13, 0.03, 0.3, 0.01, 0x111111, 0);
  F.box('dark', 5.6, 7.26, 0.13, 0.22, 0.03, 0.01, 0x111111, 0.6);
  F.cylinder('metal', 5.5, 7.18, 0.0, 0.62, 0.05, 0x1f3a4a, 20);
  plate(c, F, 5.5, 3.05, 0.04, 0, 7.6, 0.5, (g, W, H) => {
    g.fillStyle = '#1f3a4a';
    g.fillRect(0, 0, W, H);
    g.fillStyle = '#f4ead0';
    g.font = `600 ${H * 0.6}px ${SIGN}`;
    g.textAlign = 'center';
    g.fillText('HARBOR FERRY  ·  tickets & times', W / 2, H * 0.72);
  });
  F.box('paint', 5.5, 3.05, 0.02, 7.8, 0.6, 0.04, 0x1f3a4a, 0);
  // A timetable case by the door.
  F.box('paint', 7.2, 1.4, 0.06, 0.8, 1.1, 0.1, 0x1f3a4a, 0);
  plate(c, F, 7.2, 1.4, 0.12, 0, 0.68, 0.95, (g, W, H) => {
    g.fillStyle = '#f4f0e6';
    g.fillRect(0, 0, W, H);
    g.fillStyle = '#1f3a4a';
    g.font = `700 44px ${SIGN}`;
    g.fillText('Sailings', 30, 60);
    g.font = '400 30px Georgia, serif';
    ['07:10  Islands', '09:40  Islands', '12:15  North Quay', '16:30  Islands', '19:05  North Quay', '22:40  last boat'].forEach((l, i) => g.fillText(l, 30, 120 + i * 48));
  });
  c.lamps.push({ at: new Vector3(F.wx(5.5, 0.8), F.y + 2.9, F.wz(5.5, 0.8)), color: 0xffd8a8, power: 4, reach: 7 });

  // Lobster pots, crates and a boat on a stand in the open yard.
  const G = new Frame(batch, 0, groundAt(75, 22), 0, 0);
  // Lobster pots stacked two high.
  for (let i = 0; i < 14; i++) G.cylinder('canvas', 68 + (i % 5) * 0.85, i < 10 ? 0 : 0.45, 17 + (Math.floor(i / 5) % 2) * 0.85, 0.38, 0.45, new Color(0x5a6a4a).multiplyScalar(0.8 + r() * 0.3), 8, 0.34);
  c.world.box('pots', 70, 18, 5.2, 3, { y1: G.y + 0.6 });
  for (let i = 0; i < 6; i++) G.box('timber', 76 + (i % 3) * 0.7, 0.25 + Math.floor(i / 3) * 0.5, 24 + (i % 2) * 0.1, 0.65, 0.48, 0.5, 0x8a6a48, r() * 0.2, 1);
  c.world.box('crates', 76.7, 24, 2.2, 0.8, { y1: G.y + 1 });
  const S = new Frame(batch, 88, groundAt(88, 20), 20, Math.PI / 2 + 0.2);
  boat(S, 0, 0, r, 1.1);
  for (const dz of [-1.8, 1.8]) for (const dx of [-0.55, 0.55]) S.box('timber', dx, 0.35, dz, 0.15, 0.7, 0.15, 0x5a4a38, 0, 1);
  c.world.box('boat stand', 88, 20, 2.0, 6.8, { yaw: S.yaw, y1: S.y + 2 });

  harborSteps(c, batch);
  fuel(c, batch, r);
}

/** A clinker dinghy: a hull of planks narrowing to bow and stern, thwarts across. */
function boat(F: Frame, x: number, z: number, r: () => number, lift = 0.7): void {
  const hull = new Color([0x2f5d7a, 0xe8e2d6, 0x7a2a2a, 0x3f6a4a][Math.floor(r() * 4)]);
  const L = 5.6;
  const n = 7;
  for (let k = 0; k < n; k++) {
    const t0 = k / n - 0.5;
    const t1 = (k + 1) / n - 0.5;
    const w0 = 0.95 * Math.cos(t0 * Math.PI * 0.95);
    const w1 = 0.95 * Math.cos(t1 * Math.PI * 0.95);
    for (const side of [-1, 1]) {
      for (let p = 0; p < 3; p++) {
        const y0 = lift + p * 0.22;
        const y1 = y0 + 0.24;
        const s0 = 0.5 + p * 0.25;
        const s1 = s0 + 0.25;
        const a: [number, number, number] = [x + side * w0 * s0, y0, z + t0 * L];
        const b: [number, number, number] = [x + side * w1 * s0, y0, z + t1 * L];
        const c: [number, number, number] = [x + side * w1 * s1, y1, z + t1 * L];
        const d: [number, number, number] = [x + side * w0 * s1, y1, z + t0 * L];
        const col = p === 2 ? hull.clone().multiplyScalar(0.8) : hull;
        if (side > 0) { F.quad('paint', a, b, c, d, col); F.quad('paint', b, a, d, c, 0x6a5038); } else { F.quad('paint', b, a, d, c, col); F.quad('paint', a, b, c, d, 0x6a5038); }
      }
    }
  }
  F.box('timber', x, lift - 0.02, z, 0.5, 0.06, L * 0.85, 0x5a4030, 0);
  for (const t of [-0.25, 0.05, 0.3]) F.box('timber', x, lift + 0.5, z + t * L, 1.4 * Math.cos(t * Math.PI * 0.95), 0.05, 0.22, 0x9a7a52, 0);
}

/** Old stone steps up from the quay into an arch under the Customs House: the way to Harbor Street. */
function harborSteps(c: TownBuild, batch: Batch): void {
  const sx = SPOTS.harborStreet.x;
  const z0 = Y.z1 - 0.2;
  const top = 1.6;
  const run = 7.6;
  const n = 10;
  // The Customs House spans the top of the steps; its arch is the way through.
  const front: Opening[] = [
    { s0: sx - 79 - 1.5, s1: sx - 79 + 1.5, y0: -0.6, y1: top + 2.7, kind: 'arch' },
    ...[2, 5, 8, 15.5, 18.5].map((s): Opening => ({ s0: s, s1: s + 1.3, y0: 1.2, y1: 2.8, kind: 'window', floor: 0.3, glass: 'glassB' })),
    ...[2, 5, 8, 11.5, 15.5, 18.5].flatMap((s) => [4.6, 7.6].map((y): Opening => ({ s0: s, s1: s + 1.3, y0: y, y1: y + 1.6, kind: 'window', floor: y - 0.85, glass: y > 6 ? 'glassC' : 'glassA' }))),
  ];
  const ch = house(c, batch, {
    rect: { x0: 79, x1: 100, z0: 23, z1: z0 - run }, facing: 's', floors: 3, groundH: 3.6, floorH: 3.0, wall: 'render', tint: 0xd8cfbf, roof: 'slate', ridge: 'x',
    seed: 430, front, left: 'auto', right: 'auto', back: 'auto', name: 'customs house', noBlock: true, chimneys: 2,
  });
  const F = ch.frame;
  // Dark passage behind the arch, a faint light at the far end where the street is.
  const ax = sx - 79;
  F.box('dark', ax, top + 1.2, -4.5, 3.0, 2.6, 9, 0x141414, 0, 0);
  F.quad('neon', [ax - 1.4, top, -8.9], [ax + 1.4, top, -8.9], [ax + 1.4, top + 2.6, -8.9], [ax - 1.4, top + 2.6, -8.9], new Color(0.25, 0.3, 0.38));
  c.world.box('customs west', (79 + sx - 1.5) / 2, (23 + z0 - run) / 2, sx - 1.5 - 79, z0 - run - 23, { y1: F.y + 12, camera: true });
  c.world.box('customs east', (sx + 1.5 + 100) / 2, (23 + z0 - run) / 2, 100 - sx - 1.5, z0 - run - 23, { y1: F.y + 12, camera: true });
  // The flight itself, with stone parapets either side.
  const S = new Frame(batch, sx, groundAt(sx, z0), z0, Math.PI);
  for (let k = 0; k < n; k++) {
    const h = ((k + 1) / n) * top;
    S.box('stone', 0, h / 2 - 0.1, k * (run / n) + run / n / 2, 3.0, h + 0.2, run / n, new Color(0xbdb5a6).multiplyScalar(0.92 + (k % 3) * 0.04), 0, 1);
  }
  S.box('stone', 0, top - 0.1, run + 0.5, 3.0, 0.2, 1.0, 0xbdb5a6, 0, 1);
  for (const side of [-1, 1]) {
    S.box('stone', side * 1.75, top / 2 + 0.25, run / 2, 0.5, top + 0.5 + 0.4, run + 0.2, 0xa89f90, 0, 1);
    S.box('stone', side * 1.75, top + 0.92, run / 2, 0.6, 0.1, run + 0.3, 0xc8c0b0, 0, 0);
    // An iron handrail on the wall.
    S.box('metal', side * 1.42, top / 2 + 0.95, run / 2, 0.04, 0.04, run * 1.02, 0x1a1a1a, 0, 0);
  }
  // Gate piers at the bottom with lamps, and the street sign.
  for (const side of [-1, 1]) {
    S.box('stone', side * 1.9, 1.2, -0.3, 0.7, 2.4, 0.7, 0xa89f90, 0, 1);
    S.box('stone', side * 1.9, 2.45, -0.3, 0.85, 0.12, 0.85, 0xc8c0b0, 0, 0);
    ball(S, 'neon', side * 1.9, 2.75, -0.3, 0.2, new Color(1.0, 0.78, 0.5), 1.2, 8, 4);
    c.lamps.push({ at: new Vector3(sx - side * 1.9, S.y + 2.8, z0 + 0.3), color: 0xffcf96, power: 5, reach: 8 });
  }
  plate(c, S, 0, 2.95, -0.32, Math.PI, 2.6, 0.42, (g, W, H) => {
    g.fillStyle = '#f4f0e6';
    g.fillRect(0, 0, W, H);
    g.strokeStyle = '#1a1a1a';
    g.lineWidth = 6;
    g.strokeRect(6, 6, W - 12, H - 12);
    g.fillStyle = '#1a1a1a';
    g.font = `700 ${H * 0.5}px ${SIGN}`;
    g.textAlign = 'center';
    g.fillText('HARBOR STREET  \u2191', W / 2, H * 0.62);
    g.font = `400 ${H * 0.2}px ${SIGN}`;
    g.fillText('steps to the night bus', W / 2, H * 0.88);
  });
  S.box('metal', 0, 2.95, -0.28, 2.75, 0.5, 0.04, 0x1a1a1a, 0);
  // Walk up to the bottom step and no further: the story takes over there.
  c.world.box('steps', sx, z0 - 1.2, 3.2, 2.0, { y1: S.y + 1 });
  c.world.box('stair walls', sx - 1.75, z0 - run / 2, 0.5, run, { y1: S.y + 2, camera: true });
  c.world.box('stair walls', sx + 1.75, z0 - run / 2, 0.5, run, { y1: S.y + 2, camera: true });
  for (const side of [-1, 1]) c.world.box('pier', sx + side * 1.9, z0 + 0.3, 0.7, 0.7, { y1: S.y + 2.5 });
  // Low walls and planters across the front of the Customs House either side.
  const L = new Frame(batch, 0, groundAt(85, 38), 0, 0);
  for (const [a, b] of [[79, sx - 2.3], [sx + 2.3, 100]] as const) {
    L.box('stone', (a + b) / 2, 0.4, 37.8, b - a, 0.8, 0.3, 0xa89f90, 0, 1);
    L.box('stone', (a + b) / 2, 0.84, 37.8, b - a + 0.05, 0.08, 0.38, 0xc8c0b0, 0, 0);
    c.world.box('wall', (a + b) / 2, 37.8, b - a, 0.3, { y1: L.y + 0.8 });
  }
}

/** A small fuel station: a canopy over two pumps, a kiosk shop, a price sign by the road. */
function fuel(c: TownBuild, batch: Batch, r: () => number): void {
  const { x, z } = SPOTS.fuel;
  const F = new Frame(batch, 0, groundAt(x, z + 2), 0, 0);
  // Forecourt slab.
  F.quad('paving', [-97, 0.015, 41.5], [-67, 0.015, 41.5], [-67, 0.015, 24], [-97, 0.015, 24], 0x8a8884);
  // Pump islands.
  for (const iz of [z + 1.6, z + 5.6]) {
    F.box('stone', x, 0.13, iz, 4.0, 0.26, 0.9, 0xd8d4cc, 0, 1);
    for (const px of [x - 1.0, x + 1.0]) pump(F, px, iz);
    c.world.box('pump island', x, iz, 4.0, 0.9, { y1: F.y + 1.9 });
  }
  // Canopy on four columns, with lit panels underneath.
  const cx = x;
  const cz = z + 3.6;
  for (const [dx, dz] of [[-4.5, -2.2], [4.5, -2.2], [-4.5, 2.2], [4.5, 2.2]]) {
    F.box('metal', cx + dx, 2.4, cz + dz, 0.3, 4.8, 0.3, 0xe8e8e4, 0, 1);
    c.world.post('canopy column', cx + dx, cz + dz, 0.2, F.y + 4.8);
  }
  F.box('metal', cx, 5.0, cz, 12, 0.5, 8, 0xf0f0ec, 0, 0);
  for (const side of [-1, 1]) F.box('paint', cx, 5.0, cz + side * 4.02, 12.04, 0.5, 0.04, 0x1f6a5a, 0);
  for (const side of [-1, 1]) F.box('paint', cx + side * 6.02, 5.0, cz, 0.04, 0.5, 8.04, 0x1f6a5a, 0);
  for (const dx of [-3, 0, 3]) for (const dz of [-2, 2]) F.box('neon', cx + dx, 4.74, cz + dz, 1.6, 0.02, 0.5, new Color(0.95, 0.97, 1.0), 0);
  c.lamps.push({ at: new Vector3(cx, F.y + 4.4, cz), color: 0xf2f6ff, power: 8, reach: 12 });
  plate(c, F, cx, 5.0, cz + 4.05, 0, 4.2, 0.4, (g, W, H) => {
    g.fillStyle = '#1f6a5a';
    g.fillRect(0, 0, W, H);
    g.fillStyle = '#ffffff';
    g.font = `700 ${H * 0.66}px ${SIGN}`;
    g.textAlign = 'center';
    g.fillText('HARBOR FUEL', W / 2, H * 0.76);
  });
  // The kiosk shop.
  const k = house(c, batch, {
    rect: { x0: -97, x1: -90, z0: 26, z1: 34 }, facing: 'e', floors: 1, groundH: 3.4, wall: 'render', tint: 0xeeeeea, roof: 'flat', seed: 440, chimneys: 0,
    front: [{ s0: 0.6, s1: 5.4, y0: 0.5, y1: 2.8, kind: 'window', floor: 0, glass: 'glassC', seed: 0.3 }, { s0: 6.0, s1: 7.4, y0: 0, y1: 2.6, kind: 'door', glass: 'glassC' }],
    back: 'blank', left: 'blank', right: 'blank', name: 'fuel kiosk', door: 0xd8d8d4,
  });
  plate(c, k.frame, 4, 3.25, 0.05, 0, 7.6, 0.45, (g, W, H) => {
    g.fillStyle = '#1f6a5a';
    g.fillRect(0, 0, W, H);
    g.fillStyle = '#ffffff';
    g.font = `600 ${H * 0.6}px ${SIGN}`;
    g.textAlign = 'center';
    g.fillText('SHOP  ·  open late  ·  coffee', W / 2, H * 0.72);
  });
  // Price totem by Quay Road.
  F.box('paint', -70.5, 1.6, 40.2, 1.3, 3.2, 0.35, 0x1f6a5a, 0, 1);
  c.world.box('price sign', -70.5, 40.2, 1.3, 0.4, { y1: F.y + 3.2 });
  for (const side of [1, -1]) plate(c, F, -70.5, 1.8, 40.2 + side * 0.18, side > 0 ? 0 : Math.PI, 1.1, 2.2, (g, W, H) => {
    g.fillStyle = '#1f6a5a';
    g.fillRect(0, 0, W, H);
    g.fillStyle = '#ffffff';
    g.font = `700 ${W * 0.16}px ${SIGN}`;
    g.textAlign = 'center';
    g.fillText('HARBOR', W / 2, H * 0.12);
    g.fillText('FUEL', W / 2, H * 0.21);
    g.fillStyle = '#111';
    g.fillRect(W * 0.08, H * 0.28, W * 0.84, H * 0.64);
    g.fillStyle = '#ffb030';
    g.font = `700 ${W * 0.15}px ${SIGN}`;
    [['Unleaded', '1.62'], ['Diesel', '1.71'], ['Super', '1.79']].forEach(([n, p], i) => {
      g.textAlign = 'left';
      g.font = `500 ${W * 0.09}px ${SIGN}`;
      g.fillText(n, W * 0.12, H * (0.38 + i * 0.2));
      g.textAlign = 'right';
      g.font = `700 ${W * 0.16}px ${SIGN}`;
      g.fillText(p, W * 0.88, H * (0.44 + i * 0.2));
    });
  });
  // An air and water post, and a bin.
  F.box('paint', -76, 0.6, 27.5, 0.4, 1.2, 0.3, 0xb83a2a, 0, 1);
  c.world.box('air', -76, 27.5, 0.45, 0.35, { y1: F.y + 1.2 });
  void r;
}

function pump(F: Frame, x: number, z: number): void {
  F.box('paint', x, 0.95, z, 0.7, 1.4, 0.45, 0xf0f0ec, 0, 1);
  F.box('paint', x, 1.75, z, 0.72, 0.22, 0.47, 0x1f6a5a, 0);
  for (const side of [-1, 1]) {
    F.box('neon', x, 1.2, z + side * 0.23, 0.36, 0.22, 0.01, new Color(0.3, 0.6, 0.5), 0);
    F.box('dark', x + 0.25, 0.9, z + side * 0.26, 0.08, 0.26, 0.06, 0x1a1a1a, 0);
  }
}
