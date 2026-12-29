/**
 * Siwa (design 2.2): every coordinate of the place, and the functions of position the engine,
 * the tools, the world builder and the moments all read. Nothing here builds anything.
 *
 * Exported names (for the story builder of this place):
 *   AREA, MAP_AREA                     bounds (design 2.2: x -200..200, z -170..200)
 *   ROADS, ROAD, onRoad(x, z)          the four ring roads and Market Road; `ROAD.souq` etc.
 *   TRACKS                             dirt: Garden Track, the causeway, the pools track, the desert road north
 *   BLOCKS                             named rectangles: square, house, yard, gardens, pools, lake, dunes ...
 *   SHALI                              the fortress rock: centre, radius, top, path from foot to terrace
 *   LAKE                               level, shore line `shoreX(z)`, causeway, Fatnas islet
 *   POOLS                              the three salt pools, level and depth; `POOLS.second`, `POOLS.third`
 *   SPRING                             the round spring pool
 *   CHANNEL, DITCH, SLUICES, BASINS    the garden water: the main channel, the garden ditch, the four boards, the four basins;
 *                                      inChannel(x, z), basinBerm(x, z), BERM
 *   SPOTS                              every named position of design 2.3 and 2.4, with its yaw where it has one
 *   PEOPLE                             where each named person of the moments stands or sits at the start
 *   STREET_LAMPS                       the three orange street lamps
 *   PARKED, PLAYER_CAR, BIKE           vehicles: parked off the road; the Toyota by stretch; the bicycle in its rack
 *   DUNES                              the dune field (`SIWA_DUNES`), its `height`, `slope`
 *   ground(x, z), surface(x, z), onDunes(x, z), soft(x, z), inLake(x, z), inPool(x, z)
 *   STRETCHES                          spawn, view, opening and way on for siwa-morning, siwa-afternoon, siwa-night
 *   TOUR                               views for the tools (bot-tour, place-check)
 *   SUN                                sun directions per stretch (design 2.1)
 *
 * Metres, +X east, +Z south, yaw 0 faces +Z, forward = (sin yaw, cos yaw). Town ground is y 0.
 */
import { Vector3 } from 'three';
import type { BeatId } from '../../play/beats';
import { STORY } from '../../story/text';
import type { Stretch } from '../../open/build';
import { dunes, SIWA_DUNES } from '../../open/sand';
import type { Point, Rect, Road, Stand } from '../../open/types';
import type { StepSurface } from '../place';

export const AREA: Rect = { x0: -200, x1: 200, z0: -170, z1: 200 };
/** The chart shows a little more than can be walked. */
export const MAP_AREA: Rect = { x0: -205, x1: 205, z0: -175, z1: 205 };

// ---------------------------------------------------------------- roads

/** Market Road is paved kerb to kerb (z -3..3) with a 1.6 m kerb each side; the ring lanes are narrower. */
export const ROAD = {
  souq: { id: 'souq', name: 'Market Road', kind: 'street', points: [{ x: -60, z: 0 }, { x: 160, z: 0 }], width: 6, pavement: 1.6 },
  matruh: { id: 'matruh', name: 'Matruh Road', kind: 'street', points: [{ x: -60, z: -140 }, { x: -60, z: 100 }], width: 6, pavement: 0 },
  shimal: { id: 'shimal', name: 'North Lane', kind: 'street', points: [{ x: -60, z: -140 }, { x: 60, z: -140 }], width: 5, pavement: 0 },
  sharq: { id: 'sharq', name: 'East Lane', kind: 'street', points: [{ x: 60, z: -140 }, { x: 60, z: 0 }], width: 5, pavement: 0 },
} as const satisfies Record<string, Road>;
/** Height of the kerb and the raised walk along Market Road. */
export const KERB = 0.12;
export const ROADS: readonly Road[] = [ROAD.souq, ROAD.matruh, ROAD.shimal, ROAD.sharq];

/** Rectangles kerb to kerb, for `onRoad`. */
export const ROAD_RECTS: readonly Rect[] = [
  { x0: -63, x1: 160, z0: -3, z1: 3 },
  { x0: -63, x1: -57, z0: -142.5, z1: 100 },
  { x0: -63, x1: 62.5, z0: -142.5, z1: -137.5 },
  { x0: 57.5, x1: 62.5, z0: -142.5, z1: 3 },
];
export function onRoad(x: number, z: number): boolean {
  for (const r of ROAD_RECTS) if (x > r.x0 && x < r.x1 && z > r.z0 && z < r.z1) return true;
  return false;
}

/** Dirt, off the ring: nobody drives them but the player and a cart. Centre lines and widths. */
export const TRACKS = {
  /** Garden Track, Market Road south to the dune gate. */
  garden: { points: [{ x: 100, z: 3 }, { x: 100, z: 128 }], width: 4 },
  /** The causeway over the lake to Fatnas, from Matruh Road. */
  causeway: { points: [{ x: -63, z: 30 }, { x: -140, z: 30 }], width: 5 },
  /** From the end of Matruh Road to the salt works. */
  pools: { points: [{ x: -60, z: 100 }, { x: -70, z: 114 }, { x: -82, z: 117 }], width: 4 },
  /** The desert road north past the Matruh sign, beyond the ring. */
  north: { points: [{ x: -60, z: -142 }, { x: -60, z: -170 }], width: 6 },
  /** From the dune gate into the sand sea to the camp. */
  dunes: { points: [{ x: 100, z: 128 }, { x: 86, z: 138 }, { x: 72, z: 140.5 }], width: 5 },
} as const;

// ---------------------------------------------------------------- blocks

export const BLOCKS = {
  /** The market square at the foot of Shali, paved; its south side opens onto Market Road's kerb. */
  square: { x0: -24, x1: 30, z0: -46, z1: -8 },
  /** Omar's family house: two storeys, door on the south front at (76, -4.6). */
  house: { x0: 72, x1: 84, z0: -16, z1: -4.6 },
  /** The open side yard west of the house, where the Toyota stands. */
  yard: { x0: 65, x1: 71.5, z0: -16, z1: -4 },
  /** The date shop, open to the square on its west side, counter along x 20. */
  dateShop: { x0: 20.4, x1: 29, z0: -17, z1: -8.4 },
  /** The barber's on the north side of the square; its bench stands out in front under a reed awning. */
  barber: { x0: -14, x1: -2, z0: -53, z1: -45 },
  /** Grandfather's garden (north part of the garden block) and Abu Bakr's (south part). */
  garden: { x0: 104, x1: 150, z0: 30, z1: 90 },
  geddiGarden: { x0: 104, x1: 150, z0: 30, z1: 68 },
  abuBakrGarden: { x0: 104, x1: 150, z0: 70, z1: 90 },
  /** Hagg Idris's garden west of the track, wall along its north side at z 31.4 (1.1 m high). */
  idrisGarden: { x0: 66, x1: 97.4, z0: 31.4, z1: 66 },
  /** Palm groves that fill the rest of the oasis between the town and the sand. */
  groveWest: { x0: -56, x1: 56, z0: 6, z1: 92 },
  groveEast: { x0: 104, x1: 196, z0: 92, z1: 124 },
  groveSouthWest: { x0: 66, x1: 97.4, z0: 68, z1: 124 },
  /** Town blocks: north of Market Road between the square and East Lane; east of the house; south of Market Road. */
  townNorth: { x0: 33, x1: 57, z0: -60, z1: -5 },
  townEast: { x0: 86, x1: 160, z0: -40, z1: -5 },
  townSouth: { x0: -56, x1: 96, z0: 5, z1: 24 },
  townWest: { x0: -56, x1: -26, z0: -60, z1: -5 },
  /** The salt works: three pools in a row, cut into white. */
  saltWorks: { x0: -116, x1: -80, z0: 98, z1: 138 },
  /** The sand sea: from here south it is all dunes. */
  dunes: { x0: -200, x1: 200, z0: 126, z1: 200 },
} as const satisfies Record<string, Rect>;

/** The boys' pitch on the open ground behind Omar's house: one netted goal at its south end (its mouth faces north). */
export const PITCH = {
  area: { x0: 64.5, x1: 84, z0: -44, z1: -20.5 },
  goal: { x: 74.25, z: -21.5, half: 1.5, depth: 1.0, bar: 1.9 },
  home: { x: 74.25, z: -31 },
} as const;

// ---------------------------------------------------------------- Shali

/**
 * The fortress rock: a melted mound of kershef rising to 26 m round (0, -95), radius 42. The
 * stepped path climbs straight from its foot by the square (8, -52) to the top terrace
 * (-4, -98), 47.5 m for 26 m: a stair of 0.17 m risers. The top terrace is flat, radius 6.
 */
export const SHALI = {
  centre: { x: 0, z: -95 }, radius: 42, top: 26,
  pathFoot: { x: 8, z: -52 }, terrace: { x: -4, z: -98 }, terraceRadius: 6, pathWidth: 2.6,
} as const;

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (a: number, b: number, v: number): number => { const t = clamp01((v - a) / (b - a)); return t * t * (3 - 2 * t); };

/** Where along the fortress path a point lies: t 0..1 from foot to terrace, and its distance off the line. */
export function shaliPath(x: number, z: number): { t: number; off: number } {
  const a = SHALI.pathFoot;
  const b = SHALI.terrace;
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const len2 = dx * dx + dz * dz;
  const t = ((x - a.x) * dx + (z - a.z) * dz) / len2;
  const tc = clamp01(t);
  return { t, off: Math.hypot(x - (a.x + dx * tc), z - (a.z + dz * tc)) };
}

/** The rock and its fortress mass, without the path: the shape the walls are built on. */
export function shaliMass(x: number, z: number): number {
  const r = Math.hypot(x - SHALI.centre.x, z - SHALI.centre.z);
  if (r >= SHALI.radius) return 0;
  // Lumpy: the melted town has spurs and hollows, but the top stays at the terrace's height.
  const a = Math.atan2(z - SHALI.centre.z, x - SHALI.centre.x);
  const lump = 1 + 0.08 * Math.sin(a * 3 + 0.7) + 0.05 * Math.sin(a * 7 + 2.1);
  const k = 1 - smooth(4, SHALI.radius * lump, r);
  return Math.min(SHALI.top, SHALI.top * 1.06 * Math.pow(k, 0.85));
}

/** Height of the path's tread at progress t (a smooth ramp; the steps are drawn on it). */
export const shaliPathY = (t: number): number => SHALI.top * clamp01(t);

// ---------------------------------------------------------------- the lake, Fatnas, the salt works

/**
 * The salt lake west of the town, surface at y -0.4, a white crust rim. Its east shore wanders
 * round x -110 from the north edge down to z 96, where it turns west past the salt works.
 */
export const LAKE = {
  level: -0.4,
  causeway: { z: 30, width: 5, x0: -140, x1: -104, y: 0.25 },
  fatnas: { x: -156, z: 30, r: 18 },
  /** Out past this many metres from the shore it is too deep and soft to wade: posts of reed fence stop her. */
  wadeTo: 6,
} as const;
export function shoreX(z: number): number {
  const s = -110 + 5 * Math.sin(z / 37 + 0.4) + 3 * Math.sin(z / 13 + 1.1);
  // South of z 90 the shore swings west round the salt works.
  return s - 10 * smooth(88, 100, z);
}

/** The three pools: finished cuts one and two for floating, three where the crew works today. Surface y -0.15. */
export const POOLS = {
  level: -0.15,
  depth: 1.7,
  first: { x0: -110, x1: -86, z0: 103, z1: 111 },
  second: { x0: -110, x1: -86, z0: 113, z1: 121 },
  third: { x0: -110, x1: -86, z0: 123, z1: 131 },
} as const;
export const POOL_LIST: readonly Rect[] = [POOLS.first, POOLS.second, POOLS.third];
export function inPool(x: number, z: number): Rect | null {
  for (const p of POOL_LIST) if (x > p.x0 && x < p.x1 && z > p.z0 && z < p.z1) return p;
  return null;
}
/** Depth of brine at a point of a pool: cut with a steep edge, a step to sit on along the north side. */
export function poolDepth(x: number, z: number): number {
  const p = inPool(x, z);
  if (!p) return 0;
  const edge = Math.min(x - p.x0, p.x1 - x, z - p.z0, p.z1 - z);
  return Math.min(POOLS.depth, 0.35 + edge * 1.1);
}

// ---------------------------------------------------------------- the spring and the garden water

/** The round spring pool, stone-lined, 9 m across the water; the rim is a 0.45 m stone wall. */
export const SPRING = { x: 128, z: 100, r: 9, level: -0.3, depth: 3.2, rim: 0.45, rimWidth: 0.7 } as const;

/**
 * The main channel: from the spring's outflow it runs west to the track, north along the track's
 * east verge past Abu Bakr's and Grandfather's gates, then west under the track along Idris's
 * wall. Surface y and width per point. The four boards let it into Grandfather's basins.
 */
export const CHANNEL = {
  width: 0.7,
  points: [
    { x: 119, z: 100, y: -0.12 }, { x: 102.6, z: 100, y: -0.16 }, { x: 102.6, z: 84, y: -0.2 }, { x: 102.6, z: 42, y: -0.26 },
    { x: 102.6, z: 29, y: -0.28 }, { x: 98, z: 29, y: -0.29 }, { x: 66, z: 29, y: -0.32 },
  ],
} as const;
/** Grandfather's garden ditch, fed through the sluice: along z 34 inside the west wall, then east. */
export const DITCH = { z: 34, x0: 104, x1: 148, width: 0.5, y: -0.22 } as const;
/** The sluice (design 2.4) and three more boards along the ditch; each lets water into the basin south of it. */
export const SLUICES: readonly (Point & { yaw: number; id: string })[] = [
  { id: 'sluice', x: 104, z: 34, yaw: Math.PI / 2 },
  { id: 'board-2', x: 116, z: 34, yaw: Math.PI },
  { id: 'board-3', x: 128, z: 34, yaw: Math.PI },
  { id: 'board-4', x: 140, z: 34, yaw: Math.PI },
];
/** The palm basins, flat inside a low earth berm, each round a cluster of palms; filled one by one. */
export const BASINS: readonly Rect[] = [
  { x0: 106, x1: 115, z0: 36, z1: 46 },
  { x0: 118, x1: 127, z0: 36, z1: 46 },
  { x0: 130, x1: 139, z0: 36, z1: 46 },
  { x0: 141, x1: 148.5, z0: 36, z1: 46 },
];
/** Height of the earth berm round each basin: 0.2 m, 0.7 m across, on the basin's edge. */
export const BERM = { height: 0.2, width: 0.7 } as const;
export function basinBerm(x: number, z: number): number {
  const g = BLOCKS.geddiGarden;
  if (x < g.x0 || x > g.x1 || z < 35 || z > 47) return 0;
  let best = 0;
  for (const b of BASINS) {
    if (x < b.x0 - 1 || x > b.x1 + 1 || z < b.z0 - 1 || z > b.z1 + 1) continue;
    // Distance to the rectangle's outline.
    const dx = Math.max(b.x0 - x, 0, x - b.x1);
    const dz = Math.max(b.z0 - z, 0, z - b.z1);
    const inside = dx === 0 && dz === 0;
    const d = inside ? Math.min(x - b.x0, b.x1 - x, z - b.z0, b.z1 - z) : Math.hypot(dx, dz);
    const k = Math.max(0, 1 - d / (BERM.width / 2));
    best = Math.max(best, BERM.height * k * k * (3 - 2 * k));
  }
  return best;
}
/** Is this point in the water of the main channel or the garden ditch (to be stepped over)? */
export function inChannel(x: number, z: number): boolean {
  const pts = CHANNEL.points;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz)));
    if (Math.hypot(x - a.x - dx * t, z - a.z - dz * t) < CHANNEL.width / 2) return true;
  }
  return Math.abs(z - DITCH.z) < DITCH.width / 2 && x > DITCH.x0 && x < DITCH.x1;
}

// ---------------------------------------------------------------- the dunes

export const DUNES = dunes(SIWA_DUNES);
export const onDunes = (x: number, z: number): boolean => z > 126 && DUNES.height(x, z) > 0.05;

/**
 * The way up the big dune. Its faces toward the oasis are slip faces 22 m high that no run
 * clears; its back, on the west, climbs at 12 degrees. So the drivers' way goes west along the
 * foot of the sand, turns in past the salt works where the first rise is low, and comes up the
 * back to the pad. Poles with a strip of cloth mark it.
 */
export const DUNE_ROUTE: readonly Point[] = [
  { x: 100, z: 131 }, { x: 80, z: 137 }, { x: 50, z: 138 }, { x: 20, z: 137.5 }, { x: -10, z: 137.5 }, { x: -40, z: 138.5 }, { x: -66, z: 141 },
  { x: -80, z: 147 }, { x: -82, z: 156 }, { x: -74, z: 165 }, { x: -50, z: 170 }, { x: -20, z: 174 }, { x: 8, z: 177 }, { x: 30, z: 178 },
];

// ---------------------------------------------------------------- named places

const S = Math.PI;
const E = Math.PI / 2;
const W = -Math.PI / 2;

/** Every named position of design 2.2, 2.3 and 2.4. `yaw` where something faces a way. */
export const SPOTS = {
  // Home and the yard
  homeDoor: { x: 76, z: -4.6, yaw: 0 },
  toyotaDay: { x: 68.5, z: -9, yaw: 0 },
  toyotaNight: { x: 72, z: 140.5, yaw: E },
  bikeRack: { x: -20, z: -10, yaw: 0 },
  // Market square
  dateCounter: { x: 20, z: -12, yaw: W },
  dateCounterTop: 0.95,
  /** Where a customer stands at the counter, facing it. */
  dateCustomer: { x: 19.1, z: -12, yaw: E },
  barberBench: { x: -8, z: -43, yaw: 0 },
  teaTray: { x: -6.9, z: -43, yaw: 0 },
  oliveShop: { x: -24, z: -30, yaw: E },
  phoneShop: { x: -24, z: -18, yaw: E },
  // Market Road
  hamzaCart: { x: -28, z: 3.6, yaw: W },
  hamzaCorner: { x: -56, z: 3.6, yaw: W },
  // Shali
  shaliFoot: { x: 8, z: -52, yaw: S },
  shaliTop: { x: -4, z: -98, yaw: 0.3 },
  // Gardens
  gardenGate: { x: 100, z: 42, yaw: E },
  sluice: { x: 104, z: 34, yaw: E },
  trestle: { x: 112, z: 58, yaw: 0 },
  channelBank: { x: 86, z: 30, yaw: 0 },
  idrisWall: { x: 86, z: 31.4, yaw: S },
  abuBakrGate: { x: 100, z: 84, yaw: E },
  saltEdgePalms: { x: 156, z: 44, yaw: E },
  spring: { x: 128, z: 100, yaw: 0 },
  springEdge: { x: 128, z: 89.6, yaw: 0 },
  donkeyGarden: { x: 108.5, z: 64, yaw: E },
  // Lake and salt
  causewayStart: { x: -63, z: 30, yaw: W },
  fatnas: { x: -156, z: 30, yaw: W },
  fatnasView: { x: -166, z: 34, yaw: W - 0.25 },
  secondPool: { x: -98, z: 117, yaw: 0 },
  thirdPool: { x: -98, z: 127, yaw: 0 },
  thirdPoolBoard: { x: -84.4, z: 127, yaw: E },
  thirdPoolEdge: { x: -98, z: 132.6, yaw: S },
  /** The palm-frond screen by the first pool where bathers change; open to the east. */
  changingScreen: { x: -82.6, z: 108.6, yaw: E },
  matruhSign: { x: -64.5, z: -150, yaw: 0 },
  // Dunes
  duneGate: { x: 100, z: 128, yaw: 0 },
  campFire: { x: 72, z: 146, yaw: 0 },
  /** North side of the fire, between car and fire: out of the wind. */
  campLee: { x: 72, z: 143.4, yaw: 0 },
  dunePad: { x: 36, z: 178, yaw: S - 0.3 },
} as const satisfies Record<string, Stand | number>;

/** Where each named person of the moments is when their stretch starts. */
export const PEOPLE = {
  mansour: { x: 21.1, z: -12, yaw: W },
  dina: { x: 18.4, z: -14.2, yaw: E - 0.4 },
  abdelrahman: { x: 17.6, z: -9.8, yaw: E + 0.6 },
  suleiman: { x: -8.4, z: -43, yaw: 0 },
  geddi: { x: 112, z: 59, yaw: S },
  yahya: { x: 113.4, z: 59, yaw: S },
  idris: { x: 86, z: 32.4, yaw: S },
  abuBakr: { x: 101.2, z: 84.6, yaw: W },
  saleh: { x: -92, z: 132.8, yaw: S },
  floater: { x: -100, z: 127, yaw: 0 },
  friend: { x: -96, z: 132.8, yaw: S },
  hamza: { x: -27.2, z: 4.2, yaw: W },
  jonas: { x: 75.4, z: 148.2, yaw: 0 },
  leila: { x: 69.4, z: 147.4, yaw: S - 0.6 },
} as const satisfies Record<string, Stand>;

/** Three orange street lamps (design 2.1, night). Heads at 5.5 m. */
export const STREET_LAMPS: readonly Point[] = [{ x: -10, z: -4.4 }, { x: 40, z: 4.4 }, { x: 88, z: -4.4 }];

// ---------------------------------------------------------------- vehicles

/** Vehicles that wait: never in a road. A tuk-tuk and a pick-up on the square's kerb, a microbus by the café. */
export const PARKED: readonly (Stand & { id: string; kind: string })[] = [
  { id: 'tuktuk-square', x: 26.5, z: -22, yaw: S, kind: 'tuktuk' },
  { id: 'tuktuk-square-2', x: 12.5, z: -10.2, yaw: E, kind: 'tuktuk' },
  { id: 'tuktuk-square-3', x: -2.5, z: -10.2, yaw: E, kind: 'tuktuk' },
  { id: 'pickup-west', x: -32, z: -12, yaw: 0, kind: 'cruiser' },
  { id: 'microbus-south', x: 12, z: 8.4, yaw: E, kind: 'microbus' },
];
/** The family's white Land Cruiser pick-up: in the yard by day, by the camp at night. */
export const PLAYER_CAR = { id: 'toyota', name: 'the Toyota', colour: 0xe9e6dc, day: SPOTS.toyotaDay, night: SPOTS.toyotaNight } as const;
export const BIKE = { id: 'bike', name: 'the bicycle', at: { x: -20, z: -10.9, yaw: 0 } } as const;

// ---------------------------------------------------------------- ground

/** The lake: how far into it a point is from the shore, metres (negative on land). */
export const lakeInset = (x: number, z: number): number => shoreX(z) - x;
export function inLake(x: number, z: number): boolean {
  if (lakeInset(x, z) <= 0) return false;
  if (onCauseway(x, z) || onFatnas(x, z)) return false;
  return true;
}
export const onCauseway = (x: number, z: number): boolean =>
  Math.abs(z - LAKE.causeway.z) < LAKE.causeway.width / 2 && x > LAKE.causeway.x0 - 4 && x < LAKE.causeway.x1 + 8;
export const onFatnas = (x: number, z: number): boolean => Math.hypot(x - LAKE.fatnas.x, z - LAKE.fatnas.z) < LAKE.fatnas.r;

function lakeGround(x: number, z: number): number | null {
  const d = lakeInset(x, z);
  if (d < -8) return null;
  // Islet: a low palm hump.
  const fr = Math.hypot(x - LAKE.fatnas.x, z - LAKE.fatnas.z);
  const islet = fr < LAKE.fatnas.r + 6 ? 0.45 * (1 - smooth(LAKE.fatnas.r - 8, LAKE.fatnas.r + 4, fr)) : -Infinity;
  // Causeway: a raised bank, its edges falling to the water.
  const cz = Math.abs(z - LAKE.causeway.z);
  const onBank = x > LAKE.causeway.x0 - 6 && x < LAKE.causeway.x1 + 10;
  const bank = onBank ? LAKE.causeway.y - smooth(LAKE.causeway.width / 2, LAKE.causeway.width / 2 + 3, cz) * 1.2 : -Infinity;
  // Shore: land at 0 falls to -0.35 at the water's edge through the white crust, then the bed.
  const shore = d < 0 ? -0.35 * smooth(-8, 0, d) : -0.4 - Math.min(1.4, d * 0.06) - 0.05 * smooth(0, 2, d);
  return Math.max(shore, islet, bank);
}

/** Height a foot or wheel rests at. */
export function ground(x: number, z: number): number {
  // Dunes rise out of the plain south of z 126 (their own function is 0 north of it).
  let h = z > 120 ? DUNES.height(x, z) : 0;
  // Shali: the path's tread where she climbs, the mass elsewhere.
  if (Math.abs(x - SHALI.centre.x) < SHALI.radius && Math.abs(z - SHALI.centre.z) < SHALI.radius) {
    const p = shaliPath(x, z);
    const tr = Math.hypot(x - SHALI.terrace.x, z - SHALI.terrace.z);
    if (tr < SHALI.terraceRadius + 0.5) return SHALI.top;
    if (p.off < SHALI.pathWidth / 2 + 0.2 && p.t > -0.05 && p.t < 1.05) return shaliPathY(p.t);
    h = Math.max(h, shaliMass(x, z));
  }
  if (x < -96) {
    const l = lakeGround(x, z);
    if (l !== null) h = Math.min(h, 0) + l;
  }
  // The salt works: cut pools, white flats round them.
  const pool = inPool(x, z);
  if (pool) return POOLS.level - poolDepth(x, z);
  // The spring: a round basin inside a stone rim.
  const sr = Math.hypot(x - SPRING.x, z - SPRING.z);
  if (sr < SPRING.r) return SPRING.level - Math.min(SPRING.depth, 0.3 + (SPRING.r - sr) * 0.9);
  // Market Road's raised walks, both sides (the kerb is 0.12 high).
  if (x > -60 && x < 160 && Math.abs(z) > 3.05 && Math.abs(z) < 4.7 && !(z < 0 && x > 64.8 && x < 71.8) && !(x > 97.2 && x < 102.8)) return KERB;
  // Palm basins are ringed by a low earth berm, stepped over.
  return h + basinBerm(x, z);
}

/** Sand is soft for the car (0..1): the dunes and the dune track. */
export function soft(x: number, z: number): number {
  if (z < 122) return 0;
  return smooth(122, 134, z) * (DUNES.height(x, z) > 0.4 ? 1 : 0.7);
}

export function surface(x: number, z: number): StepSurface {
  if (onRoad(x, z)) return 'stone';
  if (inPool(x, z) || Math.hypot(x - SPRING.x, z - SPRING.z) < SPRING.r) return 'shallows';
  const sq = BLOCKS.square;
  if (x > sq.x0 && x < sq.x1 && z > sq.z0 && z < sq.z1) return 'stone';
  if (Math.abs(z) < 4.6 && x > -63 && x < 160) return 'stone';
  if (Math.hypot(x - SHALI.centre.x, z - SHALI.centre.z) < SHALI.radius) return 'stone';
  if (x < -96 && lakeInset(x, z) > -10 && !onFatnas(x, z)) return onCauseway(x, z) ? 'gravel' : 'salt';
  const sw = BLOCKS.saltWorks;
  if (x > sw.x0 && x < sw.x1 && z > sw.z0 && z < sw.z1) return 'salt';
  if (z > 126) return 'sand';
  const g = BLOCKS.garden;
  if ((x > g.x0 && x < g.x1 && z > g.z0 && z < g.z1) || onFatnas(x, z)) return 'grass';
  return 'gravel';
}

// ---------------------------------------------------------------- the day

/** Sun directions (design 2.1): unit vectors toward the sun. */
export const SUN = {
  'siwa-morning': [0.81, 0.17, 0.57],
  'siwa-afternoon': [-0.82, 0.16, 0.55],
  'siwa-night': [-0.3, 0.55, -0.78],
} as const;

const at = (x: number, y: number, z: number): Vector3 => new Vector3(x, y, z);

/** One per beat (design 2.1). */
export const STRETCHES: Record<'siwa-morning' | 'siwa-afternoon' | 'siwa-night', Stretch> = {
  'siwa-morning': {
    spawn: { x: 76, z: -3.8, yaw: -1.5 },
    view: { yaw: -1.5, pitch: 0.08 },
    // The fly-in comes down Market Road from the east, looking west past the house to the square's palms and
    // Shali over the roofs, and ends over the road: the hand-over to the walking view never cuts through a house.
    opening: { from: at(126, 25, 7), to: at(93, 5.5, -0.6), target: at(70, 2.4, -3.4), fov: 46 },
    // The way on is the gap at the garden's far end: the walk to it goes in at the gate, past the sluice
    // and the boards along the ditch, with Geddi's trestle in sight. (Design 2.1 put it at the gate
    // itself; there it ended the morning at the garden's door, before anything in the garden was met.)
    exit: { prompt: STORY['siwa-morning'].next, at: at(150.2, 1.2, 43.6), stand: { x: 149.1, z: 43.6, yaw: E }, reach: 2.2 },
  },
  'siwa-afternoon': {
    // On the driver's side (the east: the car's nose is to the road), a step from the door.
    spawn: { x: 70.45, z: -8.3, yaw: -1.1 },
    view: { yaw: 0.12, pitch: 0.1 },
    opening: { from: at(-8, 34, -150), to: at(30, 22, -64), target: at(68, 1.2, -9), fov: 48 },
    exit: { prompt: STORY['siwa-afternoon'].next, at: at(72, 1, 144.2), stand: { x: 72, z: 142.6, yaw: 0 }, reach: 3 },
  },
  'siwa-night': {
    // East of the fire, between Jonas's rug and the car's tail, at the pot's side (the tea is the first
    // thing to hand); the way home at the car's flank is four and a half metres off, so arriving at the
    // fire is not the same as being sent home. He faces Leila and the tent: the fire burns at his right, beside him, not behind him.
    spawn: { x: 74.25, z: 145.85, yaw: -1.05 },
    view: { yaw: -1.05, pitch: -0.08 },
    opening: { from: at(86, 9, 166), to: at(80, 4, 154), target: at(72, 1.2, 145), fov: 46 },
    // The way home is taken at the Toyota's flank on the fire's side, where one comes to it from the rugs. The
    // driver's door on the far side is left to "Get in": whoever wants to drive somewhere first (Hamza's cart is
    // waiting in town) must not end the day by reaching for the door.
    exit: { prompt: STORY['siwa-night'].next, at: at(72.2, 1.1, 141.55), stand: { x: 72.2, z: 142.4, yaw: S }, reach: 1.7 },
  },
};
export const BEATS: readonly BeatId[] = ['siwa-morning', 'siwa-afternoon', 'siwa-night'];

/** Views for the tools: on free ground, clear of parked vehicles. `at` marks the important ones. */
export const TOUR: readonly (Stand & { id: string; at?: boolean })[] = [
  { id: 'home', x: 77, z: 1.5, yaw: S + 0.3, at: true },
  { id: 'square', x: 4, z: -12, yaw: S + 0.15, at: true },
  { id: 'date-shop', x: 12, z: -14, yaw: E + 0.2 },
  { id: 'barber', x: -6, z: -36, yaw: S },
  { id: 'market-road', x: -36, z: 4.2, yaw: E - 0.1 },
  { id: 'shali-path', x: 4.4, z: -66, yaw: S + 0.25 },
  { id: 'shali-top', x: -4, z: -96, yaw: 0.2, at: true },
  { id: 'garden-gate', x: 99, z: 40, yaw: E - 0.25, at: true },
  { id: 'garden', x: 118, z: 52, yaw: 0.4 },
  { id: 'channel-bank', x: 82, z: 29.8, yaw: E + 0.4 },
  { id: 'spring', x: 128, z: 88.6, yaw: 0, at: true },
  { id: 'causeway', x: -96, z: 30, yaw: W, at: true },
  { id: 'fatnas', x: -164, z: 34, yaw: W - 0.3 },
  { id: 'salt-pools', x: -78, z: 118, yaw: W + 0.2, at: true },
  { id: 'dune-gate', x: 98, z: 124, yaw: 0.3 },
  { id: 'camp', x: 78, z: 150, yaw: -2.4, at: true },
  { id: 'dune-pad', x: 36, z: 175, yaw: S + 0.4, at: true },
];
