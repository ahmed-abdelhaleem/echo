import { Vector3 } from 'three';
import type { OpenBuild } from '../../open/build';
import { Frame, rng, type Batch } from './batch';
import type { FrontInfo } from './fronts';
import { INK } from './materials';
import { BRIDGE_NORTH, BRIDGE_SOUTH, CLIFF_PATH, ISLAND, LANES, ROADS, SHORES, SPOTS, SQUARE, STEPS_SLUSSEN, ground, inBlock, inWater, walkable } from './plan';

/**
 * The lamps of the old town, as light (entries in `b.lamps`, which the sky turns into lamp
 * pools on every surface) and as things (iron and glass, batched):
 *  - bracket lanterns on the house fronts of every lane, one every 11 to 15 m;
 *  - lamps hung on wires across the three long lanes, as Gamla stan has them;
 *  - tall iron lamp posts along the quays and the bridges, and on the cliff path;
 *  - strings of bulbs over Stortorget, between the huts and to the tree.
 */

const WARM = 0xffc88a;
const LANTERN = 0xffb46b;

export interface Lights { count: number; posts: { x: number; z: number }[] }

/** A bracket lantern on a wall at (x, z), the wall facing `yaw`, its glass at height y. */
function bracket(F: Frame, x: number, y: number, z: number, yaw: number): void {
  const nx = Math.sin(yaw);
  const nz = Math.cos(yaw);
  const ax = x + nx * 0.42;
  const az = z + nz * 0.42;
  // The glass, always drawn: it is what is seen of the lamp from afar.
  F.box('glow', x + nx * 0.78, y, z + nz * 0.78, 0.22, 0.34, 0.22, LANTERN, yaw);
  F.batch.small(80, () => {
    F.box('iron', ax, y + 0.32, az, 0.05, 0.05, 0.84, INK.iron, yaw);
    F.box('iron', ax, y + 0.06, az, 0.04, 0.5, 0.04, INK.iron, yaw + 0.0);
    F.box('iron', x + nx * 0.78, y + 0.2, z + nz * 0.78, 0.32, 0.05, 0.32, INK.iron, yaw);
    F.cylinder('iron', x + nx * 0.78, y + 0.22, z + nz * 0.78, 0.2, 0.16, INK.iron, 4, 0.02);
    F.box('iron', x + nx * 0.78, y - 0.2, z + nz * 0.78, 0.26, 0.04, 0.26, INK.iron, yaw);
    F.box('snow', x + nx * 0.78, y + 0.3, z + nz * 0.78, 0.2, 0.05, 0.2, 0xffffff, yaw);
    F.box('iron', x + nx * 0.06, y + 0.1, z + nz * 0.06, 0.16, 0.5, 0.12, INK.iron, yaw);
  });
}

/** A Stockholm iron lamp post: fluted shaft, an arm and a lantern head. */
function post(F: Frame, x: number, z: number, yaw: number, h = 4.6, double = false): void {
  const y = ground(x, z);
  F.cylinder('iron', x, y, z, 0.13, 0.5, INK.iron, 8, 0.1);
  F.cylinder('iron', x, y + 0.5, z, 0.075, h - 0.5, INK.iron, 6, 0.06);
  const arms = double ? [yaw, yaw + Math.PI] : [yaw];
  for (const a of arms) {
    const nx = Math.sin(a);
    const nz = Math.cos(a);
    F.box('iron', x + nx * 0.35, y + h + 0.05, z + nz * 0.35, 0.04, 0.04, 0.7, INK.iron, a);
    F.box('glow', x + nx * 0.7, y + h - 0.35, z + nz * 0.7, 0.24, 0.36, 0.24, WARM, a);
    F.cylinder('iron', x + nx * 0.7, y + h - 0.15, z + nz * 0.7, 0.22, 0.18, INK.iron, 4, 0.03);
    F.box('snow', x + nx * 0.7, y + h + 0.03, z + nz * 0.7, 0.16, 0.05, 0.16, 0xffffff, a);
  }
}

export function buildLights(b: OpenBuild, batch: Batch, fronts: readonly FrontInfo[]): Lights {
  const F = new Frame(batch, 0, 0, 0, 0);
  const r = rng(404);
  const placed: { x: number; z: number }[] = [];
  const posts: { x: number; z: number }[] = [];
  const near = (x: number, z: number, d: number): boolean => placed.some((p) => Math.hypot(p.x - x, p.z - z) < d);
  const lamp = (x: number, y: number, z: number, power = 7, reach = 13, colour = WARM): void => {
    b.lamps.push({ at: new Vector3(x, y, z), color: colour, power, reach });
    placed.push({ x, z });
  };

  // The posts the stories know by position (a snowball rings on them): placed first, exactly.
  const named: [number, number, number][] = [
    [SPOTS.hatLampPost.x, SPOTS.hatLampPost.z, Math.PI / 2], [-15, -141, 0], [15, -141, 0], [0, -103.5, Math.PI],
    [-50, 157.6, Math.PI], [-14, 157.6, Math.PI],
  ];
  for (const [x, z, yaw] of named) {
    post(F, x, z, yaw, 4.6);
    posts.push({ x, z });
    lamp(x + Math.sin(yaw) * 0.7, ground(x, z) + 4.3, z + Math.cos(yaw) * 0.7, 8, 15);
  }

  // Lanterns on the walls of the Slussen steps, one at each turn and two up each flight.
  const sl = STEPS_SLUSSEN;
  for (const z of [138, 145]) { const y = ground(sl.first.rect.x1 - 0.5, z) + 2.4; bracket(F, sl.first.rect.x1 + 0.4, y, z, -Math.PI / 2); lamp(sl.first.rect.x1 - 0.4, y, z, 6, 11, LANTERN); }
  // On the rock side of the two flights along the face, and at the landing between them.
  for (const [r, xs] of [[sl.second.rect, [-20, -29]], [sl.third.rect, [-46, -55]]] as const) {
    for (const x of xs) {
      const yl = ground(x, (r.z0 + r.z1) / 2) + 2.5;
      bracket(F, x, yl, r.z1 + 0.05, Math.PI);
      lamp(x, yl, r.z1 - 0.7, 6, 11, LANTERN);
    }
  }
  const y3 = ground((sl.turn.x0 + sl.turn.x1) / 2, 155) + 2.5;
  bracket(F, sl.turn.x1 + 0.05, y3, 155.2, -Math.PI / 2);
  lamp(sl.turn.x1 - 0.7, y3, 155.2, 6, 11, LANTERN);

  // Wires across the long lanes: a lamp in the middle of each, every 16 m.
  const wired = LANES.filter((l) => ['vasterlanggatan', 'osterlanggatan', 'prastgatan'].includes(l.id));
  for (const l of wired) {
    const cx = (l.rect.x0 + l.rect.x1) / 2;
    for (let z = l.rect.z0 + 10; z < l.rect.z1 - 6; z += 16) {
      if (!inBlock(l.rect.x0 - 0.8, z) || !inBlock(l.rect.x1 + 0.8, z)) continue;
      const y = ground(cx, z);
      const top = y + 7.6;
      F.box('iron', cx, top, z, l.rect.x1 - l.rect.x0, 0.025, 0.025, 0x111112);
      F.box('iron', cx, top - 0.5, z, 0.02, 1.0, 0.02, 0x111112);
      // A lantern with a shade: what hangs over Västerlånggatan.
      F.box('glow', cx, top - 1.25, z, 0.26, 0.38, 0.26, LANTERN);
      F.cylinder('iron', cx, top - 1.06, z, 0.3, 0.12, INK.iron, 6, 0.06);
      F.box('snow', cx, top - 0.98, z, 0.14, 0.04, 0.14, 0xffffff);
      lamp(cx, top - 1.3, z, 8, 14, LANTERN);
    }
  }

  // Bracket lanterns on the fronts of every lane and the square.
  const sorted = [...fronts].sort((a, c) => (a.lane ?? '').localeCompare(c.lane ?? '') || a.x - c.x || a.z - c.z);
  for (const f of sorted) {
    if (!f.lane || f.lane === 'road' || f.lane === 'open' || f.w < 3.5) continue;
    const s = f.door !== null && Math.abs(f.door - f.w / 2) < 1.4 ? (f.door < f.w / 2 ? f.w * 0.78 : f.w * 0.22) : f.w / 2;
    const tx = Math.cos(f.yaw);
    const tz = -Math.sin(f.yaw);
    const x = f.x + tx * s;
    const z = f.z + tz * s;
    const spacing = ['vasterlanggatan', 'osterlanggatan', 'prastgatan'].includes(f.lane) ? 13 : 11;
    if (near(x, z, spacing) || r() < 0.15) continue;
    const y = f.y + 3.9;
    bracket(F, x, y, z, f.yaw);
    lamp(x + Math.sin(f.yaw) * 0.8, y, z + Math.cos(f.yaw) * 0.8, 6.5, 12, LANTERN);
  }

  // Posts along the quays, on the bridges, round the square and on the cliff path.
  for (const road of ROADS) {
    const [a, c] = road.points;
    const len = Math.hypot(c.x - a.x, c.z - a.z);
    const tx = (c.x - a.x) / len;
    const tz = (c.z - a.z) / len;
    for (let s = 12; s < len - 6; s += 26) {
      // On the water side, where there is one.
      for (const sgn of [1, -1]) {
        // At the quay's edge by the railing, not in the middle of the promenade where a walker
        // (and the camera behind her) would have a post in the face every 26 m.
        const mid = { x: a.x + tx * s, z: a.z + tz * s };
        const edge = tx === 0 ? (sgn * -tz > 0 ? ISLAND.x1 : ISLAND.x0) - mid.x : (sgn * tx > 0 ? ISLAND.z1 : ISLAND.z0) - mid.z;
        const off = Math.abs(edge) < 12 ? Math.max(road.width / 2 + 1.1, Math.abs(edge) - 0.95) : road.width / 2 + 1.1;
        const x = a.x + tx * s - tz * off * sgn;
        const z = a.z + tz * s + tx * off * sgn;
        if (!inWater(x - tz * sgn * 2.5, z + tx * sgn * 2.5)) continue;
        if (!walkable(x, z) || near(x, z, 10)) continue;
        post(F, x, z, Math.atan2(tz * sgn, -tx * sgn) + Math.PI, 5.2);
        posts.push({ x, z });
        lamp(x - Math.sin(Math.atan2(-tz * sgn, tx * sgn)) * 0.7, ground(x, z) + 4.9, z, 9, 16);
      }
    }
  }
  // The water between the island and Södermalm, what the cliff path looks down on at night: a
  // post halfway between each pair along the island's south quay, and a row along Södermalm's
  // shore, so both edges of the channel are strung with lamps and their streaks on the water.
  for (let x = ISLAND.x0 + 4; x < ISLAND.x1 - 3; x += 13) {
    const z = ISLAND.z1 - 0.95;
    if (Math.abs(x) < 24 || !walkable(x, z) || near(x, z, 8)) continue;
    post(F, x, z, 0, 5.2);
    posts.push({ x, z });
    lamp(x, ground(x, z) + 4.9, z + 0.7, 9, 16);
  }
  for (let x = -122; x <= 122; x += 15) {
    const z = SHORES.soder + 1.2;
    if (Math.abs(x) < 24 || !walkable(x, z) || near(x, z, 8)) continue;
    post(F, x, z, Math.PI, 4.8);
    posts.push({ x, z });
    lamp(x, ground(x, z) + 4.5, z - 0.7, 8, 15);
  }
  for (const br of [BRIDGE_NORTH, BRIDGE_SOUTH]) {
    for (let z = br.z0 + 6; z < br.z1 - 3; z += 14) {
      for (const x of [br.x0 + 0.6, br.x1 - 0.6]) {
        if (near(x, z, 6)) continue;
        post(F, x, z, x < 0 ? Math.PI / 2 : -Math.PI / 2, 4.8);
        posts.push({ x, z });
        lamp(x + (x < 0 ? 0.7 : -0.7), ground(x, z) + 4.5, z, 8, 15);
      }
    }
  }
  for (const [x, z] of [[SQUARE.x0 + 1.2, 6.5], [SQUARE.x1 - 1.2, 6.5], [SQUARE.x0 + 1.2, -28.5], [SQUARE.x1 - 1.2, -28.5]] as const) {
    post(F, x, z, 0, 4.4, true);
    posts.push({ x, z });
    lamp(x, ground(x, z) + 4.2, z, 8, 15);
  }
  for (let x = CLIFF_PATH.x0 + 6; x < CLIFF_PATH.x1; x += 18) {
    const z = 157.6;
    if (near(x, z, 10)) continue;
    post(F, x, z, Math.PI, 4.2);
    posts.push({ x, z });
    lamp(x, ground(x, z) + 4.0, z - 0.7, 7, 14);
  }
  // North land: posts along the shore promenade and round the rink.
  for (let x = -110; x <= 110; x += 22) {
    const z = SHORES.north - 1.5;
    if (Math.abs(x) < 12 || near(x, z, 10)) continue;
    post(F, x, z, 0, 4.8);
    posts.push({ x, z });
    lamp(x, ground(x, z) + 4.6, z + 0.7, 8, 15);
  }
  return { count: placed.length, posts };
}
