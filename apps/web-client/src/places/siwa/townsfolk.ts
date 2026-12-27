import { Vector3 } from 'three';
import type { OpenBuild } from '../../open/build';
import type { Wardrobe } from '../../open/clothing';
import type { Pastime } from '../../open/crowd';
import { Extras, type ExtraGroup, type ExtraSeat } from '../../open/extras';
import type { Point } from '../../open/types';
import type { Mason } from './mason';
import type { Palette } from './materials';
import { PARKED, PEOPLE, PITCH, SPOTS, STRETCHES, TOUR, ground, onRoad } from './plan';

/**
 * The town's many: people who stand, sit, talk, look at the stalls and walk a short way, drawn
 * cheaply beside the crowd (`open/extras`), by the hour. Morning: the market is full, men at the
 * stalls and in knots on the square, the old on the benches of the back lanes, a few boys
 * already kicking a ball. Afternoon, the best hour: the boys' pitch is busy, tea on the
 * pavements, people out in the lanes and at the spring. Night: tea under the strings of bulbs,
 * a few talking late at doorsteps, the lanes otherwise quiet.
 *
 * Every group is checked against what is already built (walls, furniture, the stories' people,
 * where a tour view stands, the road): a group that does not fit is left out, not squeezed in.
 */

type Beat = 'siwa-morning' | 'siwa-afternoon' | 'siwa-night';
const M: Beat[] = ['siwa-morning'];
const A: Beat[] = ['siwa-afternoon'];
const N: Beat[] = ['siwa-night'];
const MA: Beat[] = ['siwa-morning', 'siwa-afternoon'];
const AN: Beat[] = ['siwa-afternoon', 'siwa-night'];

/** A low bench of a split palm log on two stone feet, against a house wall in a lane: people sit on it. */
function logBench(b: OpenBuild, p: Palette, m: Mason, x: number, z: number, yaw: number, len: number, id: string): ExtraSeat[] {
  const ax = Math.cos(yaw);
  const az = -Math.sin(yaw);
  const y = ground(x, z);
  m.log(p.palmWood, 0x7a644a, new Vector3(x - ax * len / 2, y + 0.33, z - az * len / 2), new Vector3(x + ax * len / 2, y + 0.33, z + az * len / 2), 0.11, 7);
  for (const s of [-0.4, 0.4]) m.box(p.stone, 0xb5a88e, x + ax * s * len, y + 0.11, z + az * s * len, 0.24, 0.22, 0.3, yaw, { cast: false });
  b.world.box(`log-bench-${id}`, x, z, len, 0.34, { yaw, y1: 0.42 });
  const seats: ExtraSeat[] = [];
  const n = Math.max(1, Math.floor(len / 0.62));
  for (let i = 0; i < n; i++) {
    const u = ((i + 0.5) / n - 0.5) * len;
    seats.push({ x: x + ax * u, z: z + az * u, yaw, height: 0.44, kind: 'bench', id: `${id}-${i}` });
  }
  return seats;
}

export async function townsfolk(b: OpenBuild, p: Palette, m: Mason, wardrobe: Wardrobe, stalls: readonly Pastime[]): Promise<Extras> {
  // Where nobody may stand: the stories' people, the named spots, parked cars, the tour's views, the spawns.
  const keep: (Point & { r: number })[] = [
    ...Object.values(PEOPLE).map((q) => ({ x: q.x, z: q.z, r: 3.2 })),
    ...Object.values(SPOTS).flatMap((q) => (typeof q === 'object' ? [{ x: q.x, z: q.z, r: 2.6 }] : [])),
    ...PARKED.map((q) => ({ x: q.x, z: q.z, r: 3.4 })),
    ...TOUR.map((q) => ({ x: q.x, z: q.z, r: 3 })),
    ...Object.values(STRETCHES).map((q) => ({ x: q.spawn.x, z: q.spawn.z, r: 4 })),
    // The ball's half of the pitch and its goal mouth: the player kicks there.
    { x: PITCH.goal.x, z: PITCH.goal.z - 4, r: 7 }, { x: PITCH.home.x, z: PITCH.home.z, r: 3 },
  ];
  const clearOf = (x: number, z: number, r: number): boolean =>
    !onRoad(x, z) && b.world.isFree(x, z, r) && keep.every((k) => Math.hypot(k.x - x, k.z - z) > k.r + r * 0.5);

  const groups: ExtraGroup[] = [];
  /** The group where it was meant, or moved up to three metres to the nearest place it fits; left out if none. */
  const add = (g: ExtraGroup, r = g.r ?? 1.6): void => {
    if (g.path) {
      if (g.path.every((q) => clearOf(q.x, q.z, 0.5))) groups.push(g);
      return;
    }
    if (!g.at) { groups.push(g); return; }
    for (const d of [0, 1, 2, 3]) {
      const n = d === 0 ? 1 : 8;
      for (let i = 0; i < n; i++) {
        const x = g.at.x + Math.sin((i / n) * Math.PI * 2) * d;
        const z = g.at.z + Math.cos((i / n) * Math.PI * 2) * d;
        if (clearOf(x, z, r)) { groups.push({ ...g, at: { x, z } }); return; }
      }
    }
  };

  // ---- the market square
  // At the stalls: two or three at each, looking over the goods (morning most, a few in the afternoon).
  stalls.forEach((s, i) => {
    if (s.z > -6 || s.z < -46 || s.x < -24 || s.x > 30) return;
    add({ kind: 'browse', at: { x: s.x, z: s.z }, yaw: s.yaw, n: i % 3 === 0 ? 3 : 2, r: 0.9, beats: i % 2 === 0 ? MA : M }, 0.45);
  });
  // Knots of men talking on the open square.
  for (const [x, z, n, beats] of [[-10, -28, 4, MA], [12, -36, 3, MA], [-16, -40, 3, M], [6, -16, 3, A], [-4, -38, 4, AN], [14, -26, 3, N], [-8, -22, 3, N], [18, -36, 3, N], [-14, -32, 2, N]] as const) add({ kind: 'talk', at: { x, z }, n, r: 1.6, beats: [...beats] });
  // A walk across it and back, slow.
  add({ kind: 'stroll', path: [{ x: -20, z: -14 }, { x: -12, z: -24 }, { x: -4, z: -36 }], n: 2, beats: MA });
  add({ kind: 'stroll', path: [{ x: 24, z: -40 }, { x: 18, z: -32 }, { x: 10, z: -44 }], n: 2, beats: [...MA, ...N] });

  // ---- tea on the pavements: palm-log benches beside the tea houses, the glass going up now and then
  const benchFits = (x: number, z: number, yaw: number, len: number): boolean => clearOf(x, z, len / 2 + 0.2) && clearOf(x + Math.sin(yaw) * 0.8, z + Math.cos(yaw) * 0.8, 0.4);
  const teaSeats: ExtraSeat[] = [];
  for (const [x, z, yaw, id] of [[28.9, -31.6, -Math.PI / 2, 'tea-east'], [16.6, 9.9, Math.PI, 'tea-south']] as const) if (benchFits(x, z, yaw, 2.4)) teaSeats.push(...logBench(b, p, m, x, z, yaw, 2.4, id));
  if (teaSeats.length) add({ kind: 'sit', seats: teaSeats, n: Math.min(teaSeats.length, 5), sip: 1.2, beats: AN, block: false });

  // ---- the back lanes: old men on log benches at their doors, neighbours talking, a few walking through
  const laneBenches: [number, number, number, number, string][] = [
    [-30.4, 12, Math.PI / 2, 1.8, 'lane-a'], [-15.6, 14, -Math.PI / 2, 1.8, 'lane-b'], [37.6, 11, Math.PI / 2, 1.8, 'lane-c'],
    [67.6, 12, -Math.PI / 2, 1.8, 'lane-d'], [-40, -57.6, 0, 2.2, 'lane-e'], [44, -57.6, 0, 2.2, 'lane-f'], [114, -12, Math.PI / 2, 1.8, 'lane-g'],
  ];
  laneBenches.forEach(([x, z, yaw, len, id], i) => {
    // The bench only if there is room for it and for knees in front of it.
    if (!benchFits(x, z, yaw, len)) return;
    const seats = logBench(b, p, m, x, z, yaw, len, id);
    add({ kind: 'sit', seats, n: Math.min(seats.length, i % 2 ? 2 : 3), sip: i % 3 === 0 ? 1 : 0, beats: i % 2 ? MA : AN, block: false });
  });
  for (const [x, z, n, beats] of [[-34, 18, 3, A], [-12, 20, 2, M], [40, 16, 3, AN], [64, 18, 2, MA], [-30, -57, 3, A], [50, -57, 2, M], [138.5, -12, 3, A]] as const) add({ kind: 'talk', at: { x, z }, n, r: 1.4, beats: [...beats] });
  add({ kind: 'stroll', path: [{ x: -34, z: 8 }, { x: -34, z: 22 }, { x: -34, z: 40 }], n: 2, beats: MA });
  add({ kind: 'stroll', path: [{ x: 40, z: 9 }, { x: 40, z: 24 }, { x: 40, z: 44 }], n: 2, beats: A });
  add({ kind: 'stroll', path: [{ x: -34, z: 8 }, { x: -34, z: 30 }, { x: -12, z: 30 }, { x: -12, z: 8 }], n: 2, beats: AN });

  // ---- the boys' pitch: a game in the far half all afternoon, two or three early in the morning, friends watching
  add({ kind: 'play', at: { x: 74.5, z: -38.5 }, n: 9, r: 4.2, beats: A }, 3);
  add({ kind: 'play', at: { x: 70, z: -40 }, n: 3, r: 2.4, beats: M }, 2);
  add({ kind: 'talk', at: { x: 85.6, z: -36 }, n: 3, r: 1.2, beats: A });

  // ---- the spring: people sitting on the warm ground by the water in the afternoon, talking there in the morning
  add({ kind: 'beach', at: { x: 140.5, z: 101 }, yaw: -2.3, n: 4, r: 2.6, beats: A }, 2.4);
  add({ kind: 'talk', at: { x: 115, z: 96 }, n: 3, r: 1.4, beats: M });

  // ---- Market Road: a few at the kerb outside the shops, all day
  for (const [x, z, beats] of [[46, -5.6, MA], [-46, -5.6, A], [128, -5.6, M], [84, 5.8, AN]] as const) add({ kind: 'talk', at: { x, z }, n: 2, r: 1, beats: [...beats] });

  const extras = await Extras.load({ cast: b.cast, kit: b.kit, stage: b.stage, own: b.own, world: b.world, ground, wardrobe }, 'siwa', groups, { seed: 2203, variety: 7 });
  b.scene.add(extras.object);
  b.own.add(extras);
  return extras;
}
