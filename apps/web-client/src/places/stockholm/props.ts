
import { Group } from 'three';
import type { OpenBuild } from '../../open/build';
import { grove, type Grove, type PlantSpot } from '../../open/plants';
import { signAtlas } from '../../open/signs';
import { Batch, Frame, rng } from './batch';
import { INK, paneColour } from './materials';
import { pillow, roll, sub } from './snowy';
import { BRIDGE_NORTH, CLIFF_PATH, CROSSINGS, ISLAND, LANES, ROADS, SLOPE, SPOTS, SQUARE, STEPS_SLUSSEN, ground, walkable } from './plan';

/**
 * The things in between: iron railings with snow along their tops where the stories reach for
 * snow (the north quay, Skeppsbron, the cliff path), moored white boats with ice round them,
 * the zebras and the lights at the two crossings, bicycles under snow, signs, and the trees
 * of the parks: birches and limes bare and frosted, spruces under snow.
 */

/** An iron railing from a to b, top rail at `top` metres, snow on it. */
function railing(F: Frame, b: OpenBuild, id: string, ax: number, az: number, bx: number, bz: number, top = 1.0): void {
  const len = Math.hypot(bx - ax, bz - az);
  const yaw = Math.atan2(bx - ax, bz - az);
  const n = Math.ceil(len / 2);
  for (let k = 0; k < n; k++) {
    const t0 = k / n;
    const t1 = (k + 1) / n;
    const x0 = ax + (bx - ax) * t0;
    const z0 = az + (bz - az) * t0;
    const x1 = ax + (bx - ax) * t1;
    const z1 = az + (bz - az) * t1;
    const y0 = ground(x0, z0);
    const y1 = ground(x1, z1);
    const mx = (x0 + x1) / 2;
    const mz = (z0 + z1) / 2;
    const my = (y0 + y1) / 2;
    const seg = len / n + 0.01;
    F.box('iron', mx, my + top - 0.03, mz, 0.06, 0.06, seg, INK.iron, yaw);
    roll(F, [x0, y0 + top + 0.02, z0], [x1, y1 + top + 0.02, z1], 0.06, Math.floor(x0 * 13 + z0 * 7), [0, 0], { step: 0.5, gaps: 0.05 });
    F.box('iron', mx, my + 0.12, mz, 0.03, 0.03, seg, INK.iron, yaw);
    F.box('iron', x0, y0 + top / 2, z0, 0.06, top, 0.06, INK.iron, yaw);
    F.batch.small(50, () => {
      for (let i = 1; i < 8; i++) {
        const t = i / 8;
        F.box('iron', x0 + (x1 - x0) * t, y0 + (y1 - y0) * t + top / 2, z0 + (z1 - z0) * t, 0.018, top - 0.1, 0.018, INK.iron, yaw);
      }
    });
  }
  b.world.box(`rail-${id}`, (ax + bx) / 2, (az + bz) / 2, Math.abs(Math.sin(yaw)) * len + 0.1, Math.abs(Math.cos(yaw)) * len + 0.1, { y1: top + 0.1, camera: false });
}

export interface Props { trees: Grove }

export function buildProps(b: OpenBuild, batch: Batch): Props {
  const F = new Frame(batch, 0, 0, 0, 0);
  const r = rng(2412);

  // ---- railings where the snow tops are.
  railing(F, b, 'slottskajen-w', ISLAND.x0 + 2, -104.6, BRIDGE_NORTH.x0 - 0.3, -104.6);
  railing(F, b, 'slottskajen-e', BRIDGE_NORTH.x1 + 0.3, -104.6, ISLAND.x1 - 2, -104.6);
  railing(F, b, 'skeppsbron-n', 87.7, -102, 87.7, 12);
  railing(F, b, 'skeppsbron-s', 87.7, 28, 87.7, 100);
  const s3 = STEPS_SLUSSEN.top;
  // Along the cliff's edge and on past the third flight, which runs just below the path here:
  // the only way onto the steps is their head, not a step off the edge onto the treads below.
  railing(F, b, 'cliff-w', CLIFF_PATH.x0 + 1, 157.3, s3.x0 - 0.3, 157.3, 1.05);
  // (East of the head the rail runs on above the upper flight, which lies just below the path there.)
  railing(F, b, 'cliff-e', s3.x1 + 0.25, 157.3, CLIFF_PATH.x1, 157.3, 1.05);

  // ---- moored boats: white archipelago boats along Skeppsbron's quay, frozen in, and two at the north shore.
  const moored: [number, number, number, number, number, number][] = [
    // x, z, yaw, length, and which way the quay lies (world x, z).
    [93, -80, 0, 14, -1, 0], [93, -50, 0, 12, -1, 0], [93.5, -20, Math.PI, 18, -1, 0], [93, 60, 0, 13, -1, 0], [93, 82, Math.PI, 11, -1, 0],
    [-40, -137.5, Math.PI / 2, 12, 0, -1], [-70, -137.5, -Math.PI / 2, 9, 0, -1], [60, 120.6, Math.PI / 2, 10, 0, 1],
  ];
  for (const [x, z, yaw, L, qx, qz] of moored) {
    const B = new Frame(batch, x, 0, z, yaw);
    // Which side of the boat (local x) faces the quay.
    const side = Math.sign(Math.cos(yaw) * qx - Math.sin(yaw) * qz) || 1;
    mooredBoat(B, L, r, side);
    b.world.box(`boat-${x}-${z}`, x, z, Math.abs(Math.sin(yaw)) * L + Math.abs(Math.cos(yaw)) * L * 0.4, Math.abs(Math.cos(yaw)) * L + Math.abs(Math.sin(yaw)) * L * 0.4, { y1: 3 });
  }

  // ---- the crossings: zebra stripes and a light pole on each kerb.
  for (const c of CROSSINGS) {
    const road = ROADS.find((rd) => (c.road === 'z' ? rd.points[0].x === rd.points[1].x && Math.abs(rd.points[0].x - c.x) < 1 : rd.points[0].z === rd.points[1].z && Math.abs(rd.points[0].z - c.z) < 1))!;
    const w = road.width;
    for (let k = -2; k <= 2; k++) {
      const along = k * 0.9;
      const x = c.road === 'z' ? c.x : c.x + along;
      const z = c.road === 'z' ? c.z + along : c.z;
      F.box('paint', x, ground(x, z) + 0.012, z, c.road === 'z' ? w - 0.4 : 0.5, 0.01, c.road === 'z' ? 0.5 : w - 0.4, 0xe8e8e4);
    }
    for (const side of [-1, 1]) {
      const x = c.road === 'z' ? c.x + side * (w / 2 + 0.25) : c.x - 2.4;
      const z = c.road === 'z' ? c.z - 2.4 : c.z + side * (w / 2 + 0.25);
      const y = ground(x, z);
      F.cylinder('iron', x, y, z, 0.06, 3.2, 0x2a2b2d, 6, 0.05);
      F.box('paint', x, y + 2.6, z, 0.3, 0.9, 0.24, 0x1a1a1c);
      F.box('glow', x, y + 2.85, z + 0.13, 0.16, 0.16, 0.02, 0xff4a3a);
      F.box('glow', x, y + 2.4, z + 0.13, 0.16, 0.16, 0.02, 0x7affb0);
      F.box('paint', x, y + 1.0, z, 0.14, 0.24, 0.1, 0xe2b13c);
      b.world.post(`signal-${c.id}-${side}`, x, z, 0.12, 3);
    }
  }

  // ---- bicycles under snow at the lane mouths, and planters.
  // Against a front, sticking out into the lane, wheels across it.
  const racks: [number, number, number][] = [[-41.9, -80, Math.PI / 2], [-41.9, 40, Math.PI / 2], [47.4, -30, Math.PI / 2], [47.4, 70, Math.PI / 2]];
  for (const [x, z, yaw] of racks) {
    if (!walkable(x, z)) continue;
    const R = new Frame(batch, x, ground(x, z), z, yaw);
    for (let i = 0; i < 3; i++) {
      const o = (i - 1) * 0.7;
      R.batch.small(60, () => {
        for (const w of [-0.55, 0.55]) R.cylinder('iron', o, 0.35, w, 0.34, 0.03, 0x1a1a1c, 10, 0.34, false);
        R.box('iron', o, 0.6, 0, 0.04, 0.04, 1.0, [0x23395a, 0x8a2a22, 0x2f4a3b][i]);
        R.box('iron', o, 0.85, -0.35, 0.04, 0.5, 0.04, 0x1a1a1c);
        // Days of snow: on the saddle, along the top tube and the rack, heaped round the wheels.
        pillow(sub(R, o, 0.93, -0.3, Math.PI / 2), 0.26, 0.16, 0.08, i * 7 + Math.floor(x * 3));
        roll(R, [o, 0.63, -0.45], [o, 0.63, 0.45], 0.05, i * 11 + Math.floor(z * 3));
        pillow(sub(R, o, 0, 0, Math.PI / 2), 1.5, 0.55, 0.22, i * 13 + Math.floor(z * 5), { over: 0.1 });
        R.box('iron', o, 0.9, 0.48, 0.5, 0.03, 0.03, 0x1a1a1c);
      });
    }
    b.world.box(`bikes-${x}-${z}`, x, z, Math.abs(Math.cos(yaw)) * 2.4 + 0.4, Math.abs(Math.sin(yaw)) * 2.4 + 0.4, { y1: 1 });
  }

  // ---- signs.
  const atlas = signAtlas('stockholm', b.own);
  const put = (id: string, x: number, z: number, yaw: number, y: number, posts = 0): void => {
    const g = atlas.board(id, posts ? { posts } : undefined);
    g.position.set(x, ground(x, z) + y, z);
    g.rotation.y = yaw;
    b.fixed.add(g);
  };
  // Gågata plates at the lane mouths off the ring road, on the corner walls.
  for (const l of LANES) {
    if (!['vasterlanggatan', 'osterlanggatan'].includes(l.id)) continue;
    // A board shows its face toward -z of its own turn: yaw -PI/2 faces +x, PI/2 faces -x.
    put('gagata', l.rect.x0 + 0.06, l.rect.z1 - 0.6, -Math.PI / 2, 2.6);
    put('gagata', l.rect.x1 - 0.06, l.rect.z0 + 0.6, Math.PI / 2, 2.6);
  }
  put('halkrisk', STEPS_SLUSSEN.first.rect.x0 - 0.6, STEPS_SLUSSEN.first.rect.z0 - 0.5, 0, 0, 1);
  put('halkrisk', -37.9, 60.4, Math.PI / 2, 0, 1);
  put('skates', SPOTS.hireWindow.x - 0.12, SPOTS.hireWindow.z, Math.PI / 2, 2.55);
  put('boats', SPOTS.ferryBerth.x - 2.6, SPOTS.ferryBerth.z + 3, Math.PI / 2, 0, 2);
  put('christmas-market', 1, SQUARE.z1 - 0.8, 0, 3.6, 2);
  put('glogg', -9.1 + 1.2, -27 + 1.6, -Math.PI / 2, 0.98);
  put('menu', SPOTS.kiosk.x - 0.05, SPOTS.kiosk.z + 1.8, Math.PI / 2, 0.6, 1);

  // ---- trees: the parks on the north shore and Söder, a few in the square's corners.
  const spots: PlantSpot[] = [];
  const add = (kind: PlantSpot['kind'], x: number, z: number, scale = 1): void => {
    if (!walkable(x, z)) return;
    spots.push({ kind, x, y: ground(x, z), z, scale, yaw: r() * 6.28, seed: Math.floor(r() * 1e6) });
  };
  // Two rows of limes along Kungsträdgården either side of the rink.
  for (let z = -196; z <= -150; z += 9) { add('lime', -26, z, 0.8 + r() * 0.15); add('lime', 32, z, 0.8 + r() * 0.15); }
  for (let x = -110; x <= 110; x += 13) { if (Math.abs(x) > 30) add('birch', x + r() * 4, -150 - r() * 30, 0.7 + r() * 0.3); }
  // Spruces and birches round the sled park and along the cliff path's inland side.
  for (let z = SLOPE.z0 + 6; z < SLOPE.z1; z += 8) { add('snow-pine', SLOPE.x0 + 2, z, 0.6 + r() * 0.4); add('snow-pine', SLOPE.x1 - 2, z + 3, 0.6 + r() * 0.4); }
  for (let x = CLIFF_PATH.x0 + 6; x < CLIFF_PATH.x1; x += 11) add(r() < 0.5 ? 'birch' : 'snow-pine', x + r() * 3, 171 + r() * 4, 0.6 + r() * 0.3);
  for (const x of [-45, -30, -15, 15, 30, 45]) add('birch', x, 136 + r() * 4, 0.6 + r() * 0.3);
  const trees = grove(spots, b.own, { near: 60 });
  b.scene.add(trees.object);
  for (const s of spots) b.world.post(`tree-${s.x.toFixed(1)}-${s.z.toFixed(1)}`, s.x, s.z, 0.3, s.y + 3);

  return { trees };
}

/**
 * A moored archipelago boat in its own frame (bow toward +z, the waterline at y 0): a white hull
 * lofted with sheer, rising to a raked bow and a rounded stern, a black boot stripe, a teak
 * rubbing strake; a long saloon with portholes (lit at night in some), a wheelhouse forward of
 * it, a canvas cover over the open afterdeck, a mast with its light and crosstree, a gangway to
 * the quay on `side`, snow on every top and ice packed round her.
 */
function mooredBoat(F: Frame, L: number, r: () => number, side: number, o: { lit?: number; ice?: boolean } = {}): void {
  const beam = Math.max(3, L * 0.27);
  const N = 14;
  const sheer = (t: number): number => 1.15 + 0.55 * Math.pow(Math.max(0, t - 0.45) / 0.55, 2) + 0.18 * Math.pow(Math.max(0, 0.25 - t) / 0.25, 2);
  const half = (t: number): number => {
    const bow = t > 0.62 ? Math.cos(((t - 0.62) / 0.38) * Math.PI * 0.5) : 1;
    const stern = t < 0.12 ? 0.82 + 0.18 * Math.sin((t / 0.12) * Math.PI * 0.5) : 1;
    return (beam / 2) * Math.max(0.03, Math.sqrt(Math.max(0, bow)) * stern);
  };
  // Cross-section, deck edge to keel (x as a share of the half-breadth, y in metres).
  const section = (t: number): [number, number][] => {
    const w = half(t);
    const top = sheer(t);
    return [[w, top], [w * 1.012, top - 0.2], [w * 1.012, top - 0.29], [w * 0.99, 0.2], [w * 0.97, 0.05], [w * 0.8, -0.35], [w * 0.2, -0.6], [0, -0.62]];
  };
  // White topsides with a teak rubbing band under the gunwale, a dark boot stripe at the water, red below.
  const band = [0xf3f1ea, 0x5a4030, 0xf3f1ea, 0x1c2a36, 0x7a2c22, 0x7a2c22, 0x7a2c22];
  for (let i = 0; i < N; i++) {
    const t0 = i / N;
    const t1 = (i + 1) / N;
    const z0 = -L / 2 + t0 * L;
    const z1 = -L / 2 + t1 * L;
    const a = section(t0);
    const c = section(t1);
    for (let k = 0; k < a.length - 1; k++) {
      for (const sx of [-1, 1]) {
        const p0: [number, number, number] = [sx * a[k][0], a[k][1], z0];
        const p1: [number, number, number] = [sx * c[k][0], c[k][1], z1];
        const p2: [number, number, number] = [sx * c[k + 1][0], c[k + 1][1], z1];
        const p3: [number, number, number] = [sx * a[k + 1][0], a[k + 1][1], z0];
        if (sx > 0) F.quad('paint', p0, p1, p2, p3, band[k]); else F.quad('paint', p0, p3, p2, p1, band[k]);
      }
    }
    // The deck, a little under the gunwale, and the teak strake along the sheer.
    const dy0 = sheer(t0) - 0.12;
    const dy1 = sheer(t1) - 0.12;
    F.quad('paint', [-half(t0) * 0.96, dy0, z0], [-half(t1) * 0.96, dy1, z1], [half(t1) * 0.96, dy1, z1], [half(t0) * 0.96, dy0, z0], 0x8a7a62);
    F.quad('snow', [-half(t0) * 0.7, dy0 + 0.04, z0], [-half(t1) * 0.7, dy1 + 0.04, z1], [half(t1) * 0.7, dy1 + 0.04, z1], [half(t0) * 0.7, dy0 + 0.04, z0], 0xffffff);
  }
  // The stern's transom.
  const st = section(0);
  F.quad('paint', [st[5][0], st[5][1], -L / 2], [-st[5][0], st[5][1], -L / 2], [-st[0][0], st[0][1], -L / 2], [st[0][0], st[0][1], -L / 2], 0xf3f1ea);
  // The saloon amidships: white sides, a band of portholes, a gently curved roof under snow.
  const sw = beam * 0.72;
  const s0 = -L * 0.22;
  const s1 = L * 0.18;
  const deck = sheer(0.45) - 0.12;
  const sh = 1.5;
  F.box('paint', 0, deck + sh / 2, (s0 + s1) / 2, sw, sh, s1 - s0, 0xf3f1ea);
  F.quad('roof', [-sw / 2 - 0.08, deck + sh, s1 + 0.1], [0, deck + sh + 0.22, s1 + 0.1], [0, deck + sh + 0.22, s0 - 0.1], [-sw / 2 - 0.08, deck + sh, s0 - 0.1], 0x2e3a44);
  F.quad('roof', [0, deck + sh + 0.22, s1 + 0.1], [sw / 2 + 0.08, deck + sh, s1 + 0.1], [sw / 2 + 0.08, deck + sh, s0 - 0.1], [0, deck + sh + 0.22, s0 - 0.1], 0x2e3a44);
  F.quad('snow', [-sw / 2, deck + sh + 0.06, s1], [0, deck + sh + 0.3, s1], [0, deck + sh + 0.3, s0], [-sw / 2, deck + sh + 0.06, s0], 0xffffff);
  F.quad('snow', [0, deck + sh + 0.3, s1], [sw / 2, deck + sh + 0.06, s1], [sw / 2, deck + sh + 0.06, s0], [0, deck + sh + 0.3, s0], 0xffffff);
  const lit = o.lit ?? (r() < 0.6 ? 0.2 + r() * 0.7 : 0);
  for (const sx of [-1, 1]) {
    for (let z = s0 + 0.6; z < s1 - 0.3; z += 0.9) {
      const W = new Frame(F.batch, F.wx(sx * (sw / 2 + 0.02), z), F.y, F.wz(sx * (sw / 2 + 0.02), z), F.yaw + sx * Math.PI / 2);
      W.face('glass', -0.17, deck + 0.78, 0.17, deck + 1.12, 0, paneColour(lit, 0.34, 0.34), false, [[0, 0], [0.34, 0], [0.34, 0.34], [0, 0.34]]);
      W.box('iron', 0, deck + 0.95, -0.006, 0.42, 0.42, 0.01, 0x9a8a5a, 0, 4);
    }
  }
  // The wheelhouse forward of it, higher, with its windows all round and a black roof.
  const wz = s1 + 0.9;
  F.box('paint', 0, deck + 1.05, wz, sw * 0.8, 2.1, 1.6, 0xf3f1ea);
  F.face('glass', -sw * 0.34, deck + 1.3, sw * 0.34, deck + 1.95, wz + 0.81, paneColour(lit * 0.7, sw * 0.68, 0.65), false, [[0, 0], [sw * 0.68, 0], [sw * 0.68, 0.65], [0, 0.65]]);
  F.box('roof', 0, deck + 2.15, wz, sw * 0.86, 0.1, 1.8, 0x2e3a44);
  F.box('snow', 0, deck + 2.24, wz, sw * 0.82, 0.08, 1.7, 0xffffff);
  // The open afterdeck under a canvas cover: a low ridge of dark green, snow along its top.
  const a0 = -L / 2 + 0.6;
  const a1 = s0 - 0.15;
  const cw = beam * 0.8;
  const ch = 1.0;
  F.quad('paint', [-cw / 2, deck + 0.3, a1], [0, deck + ch, a1], [0, deck + ch, a0], [-cw / 2, deck + 0.3, a0], 0x2f4a3b);
  F.quad('paint', [0, deck + ch, a1], [cw / 2, deck + 0.3, a1], [cw / 2, deck + 0.3, a0], [0, deck + ch, a0], 0x2f4a3b);
  F.tri('paint', [-cw / 2, deck + 0.3, a0], [0, deck + ch, a0], [cw / 2, deck + 0.3, a0], 0x2f4a3b);
  F.quad('snow', [-cw * 0.3, deck + 0.58, a1], [0, deck + ch + 0.07, a1], [0, deck + ch + 0.07, a0], [-cw * 0.3, deck + 0.58, a0], 0xffffff);
  F.quad('snow', [0, deck + ch + 0.07, a1], [cw * 0.3, deck + 0.58, a1], [cw * 0.3, deck + 0.58, a0], [0, deck + ch + 0.07, a0], 0xffffff);
  // The mast on the wheelhouse roof: its crosstree, its light; a flagstaff at the stern.
  F.cylinder('wood', 0, deck + 2.2, wz - 0.2, 0.07, 4.4, 0xe8e4dc, 6, 0.04);
  F.box('wood', 0, deck + 5.2, wz - 0.2, 1.2, 0.06, 0.06, 0xe8e4dc);
  F.box('glow', 0, deck + 6.5, wz - 0.2, 0.1, 0.12, 0.1, 0xfff0d0);
  F.cylinder('wood', 0, sheer(0) - 0.1, -L / 2 + 0.3, 0.03, 1.8, 0xe8e4dc, 5, 0.02);
  // Bollards fore and aft, and the gangway to the quay amidships on the quay side.
  for (const zz of [L * 0.36, -L * 0.4]) F.cylinder('iron', side * half(0.5 + zz / L) * 0.7, sheer(0.5 + zz / L) - 0.12, zz, 0.08, 0.25, 0x2a2b2d, 6);
  const gz = (s0 + a1) / 2;
  const gx = side * (half(0.4) + 0.95);
  F.box('wood', gx, sheer(0.4) + 0.1, gz, 1.9, 0.06, 0.65, 0x6b5440, 0);
  for (const dz of [-0.3, 0.3]) F.box('iron', gx, sheer(0.4) + 0.95, gz + dz, 1.9, 0.04, 0.04, 0xd8d8d8);
  F.box('snow', gx, sheer(0.4) + 0.14, gz, 1.8, 0.03, 0.5, 0xffffff);
  // Ice packed round the hull.
  if (o.ice ?? true) F.box('snow', 0, 0.01, 0, beam * 1.25, 0.04, L * 1.03, 0xdde6ee);
}

/**
 * The evening ferry across the water under the cliff: one of the white boats, every porthole and
 * the wheelhouse lit, her mast light on, going round a long loop east of the Slussen bridge in
 * the blue hour and at night (not at noon: the water is still and frozen in then).
 */
/** The two evening ferries' loops: Saltsjön east of the bridge, and the channel west of the island (seen from the cliff path). */
export const FERRY_LOOPS = {
  east: { x: 76, z: 112.5, rx: 44, rz: 3.4, speed: 0.022, phase: 0, length: 14, seed: 7070 },
  west: { x: -110, z: 8, rx: 5, rz: 72, speed: 0.011, phase: 2.2, length: 16, seed: 7171 },
} as const;
export type FerryLoop = (typeof FERRY_LOOPS)[keyof typeof FERRY_LOOPS];

export function eveningFerry(b: OpenBuild, batch: Batch, C: FerryLoop = FERRY_LOOPS.east): { object: Group; update(now: number, on: boolean): void } {
  const object = new Group();
  object.name = 'sth evening ferry';
  // Built in the middle of one square of the batch, and all of a piece: one mesh a material.
  batch.whole = true;
  const F = new Frame(batch, 24, 0, 24, 0);
  mooredBoat(F, C.length, rng(C.seed), 1, { lit: 0.55, ice: false });
  const hull = new Group();
  hull.position.set(-24, 0, -24);
  object.add(hull);
  batch.finish(b, hull);
  // Out on the water after dark she throws no shadow worth a draw of its own for each piece.
  object.traverse((m) => { m.castShadow = false; });
  object.visible = false;
  b.scene.add(object);
  return {
    object,
    update: (now, on) => {
      object.visible = on;
      if (!on) return;
      const a = now * C.speed + C.phase;
      object.position.set(C.x + Math.cos(a) * C.rx, 0, C.z + Math.sin(a) * C.rz);
      // Bow along the way it goes (the angle grows: d/da of the loop).
      object.rotation.y = Math.atan2(-Math.sin(a) * C.rx, Math.cos(a) * C.rz);
    },
  };
}
