/**
 * The map of Harbor: where roads, blocks, doors and landmarks are. Everything that
 * builds, drives, walks or tells a story in the town reads positions from here.
 *
 * Metres. +X is east, +Z is south, toward the sea. The town itself is flat at y = 0,
 * hills rise to the north and a headland with a lighthouse stands in the east.
 */
import type { Point, Rect, Road, Stand } from '../open/types';
// With its extension: tools/bot-tour and tools/review-play load this file in plain Node, which resolves nothing else.
import { centreLine as centreLineOf, nearestOnRoad as nearestOnRoadOf, within } from '../open/roads.ts';

export type { Point, Rect, Road, RoadKind, Stand } from '../open/types';

export const KERB = 0.12;
export const TOWN: Rect = { x0: -235, x1: 215, z0: -185, z1: 100 };

export const ROADS: Road[] = [
  { id: 'quay', name: 'Quay Road', kind: 'street', width: 7, pavement: 3, points: [{ x: -120, z: 48 }, { x: 100, z: 48 }] },
  { id: 'high', name: 'High Street', kind: 'street', width: 7, pavement: 3, points: [{ x: -60, z: 4 }, { x: 60, z: 4 }] },
  { id: 'mill', name: 'Mill Lane', kind: 'street', width: 7, pavement: 2.4, points: [{ x: -100, z: -42 }, { x: 60, z: -42 }] },
  { id: 'west', name: 'West Street', kind: 'street', width: 7, pavement: 2.4, points: [{ x: -60, z: -42 }, { x: -60, z: 48 }] },
  { id: 'east', name: 'Ferry Street', kind: 'street', width: 7, pavement: 2.4, points: [{ x: 60, z: -42 }, { x: 60, z: 48 }] },
  {
    id: 'coast', name: 'Coast Road', kind: 'coast', width: 7, pavement: 0,
    points: [
      { x: 100, z: 48 }, { x: 122, z: 47 }, { x: 146, z: 56 }, { x: 170, z: 58 }, { x: 188, z: 42 }, { x: 192, z: 12 }, { x: 188, z: -24 },
      { x: 176, z: -62 }, { x: 152, z: -98 }, { x: 112, z: -122 }, { x: 60, z: -134 }, { x: 0, z: -138 }, { x: -60, z: -134 }, { x: -116, z: -118 },
      { x: -158, z: -86 }, { x: -178, z: -44 }, { x: -176, z: 0 }, { x: -160, z: 32 }, { x: -140, z: 45 }, { x: -120, z: 48 },
    ],
  },
  { id: 'hill', name: 'Orchard Hill', kind: 'coast', width: 6, pavement: 0, points: [{ x: -100, z: -42 }, { x: -120, z: -46 }, { x: -136, z: -62 }, { x: -146, z: -84 }, { x: -145.5, z: -97.3 }] },
];

/** Where two streets meet. Traffic lights stand at `lights`; other junctions give way. */
export const JUNCTIONS: { x: number; z: number; lights: boolean }[] = [
  { x: -60, z: 48, lights: true }, { x: 60, z: 48, lights: true }, { x: -60, z: 4, lights: false }, { x: 60, z: 4, lights: false },
  { x: -60, z: -42, lights: false }, { x: 60, z: -42, lights: false },
];

/** Marked places to cross on foot: centre, and whether the walk runs along x or z. */
export const CROSSINGS: { id: string; x: number; z: number; along: 'x' | 'z' }[] = [
  { id: 'high-mid', x: 0, z: 4, along: 'z' }, { id: 'quay-park', x: -30, z: 48, along: 'z' }, { id: 'quay-market', x: 30, z: 48, along: 'z' },
  { id: 'west-park', x: -60, z: 26, along: 'x' }, { id: 'ferry-market', x: 60, z: 26, along: 'x' },
];

/** What each piece of land between the roads is. Insides exclude the pavements. */
export const BLOCKS = {
  /** Tall apartment houses round a courtyard. Noor's front door opens onto High Street. */
  apartments: { x0: -54.1, x1: -3, z0: -36.1, z1: -2.5 },
  /** Shops at street level with flats above: bookshop, launderette, bakery, florist, pharmacy. */
  shops: { x0: 3, x1: 54.1, z0: -36.1, z1: -2.5 },
  /** Lawns, old trees, a pond, a football pitch corner, benches, a bandstand. */
  park: { x0: -54.1, x1: -3, z0: 10.5, z1: 41.5 },
  /** Paved square with market stalls, café terrace, fountain, piano, notice board. */
  market: { x0: 3, x1: 54.1, z0: 10.5, z1: 41.5 },
  /** The harbour front: wide paving, railing, moored boats, a pier. */
  promenade: { x0: -120, x1: 100, z0: 54.5, z1: 62 },
  /** Terraced houses with small front gardens. */
  terraceWest: { x0: -100, x1: -66, z0: -36, z1: 41.5 },
  terraceNorth: { x0: -100, x1: 60, z0: -66, z1: -48 },
  /** Boat sheds, a warehouse and the ferry office. */
  yard: { x0: 66, x1: 100, z0: -30, z1: 41.5 },
} satisfies Record<string, Rect>;

/** Doors and landmarks. `yaw` faces the thing. Stands on pavements are where a person would stop. */
export const SPOTS = {
  home: { x: -28, z: -0.9, yaw: Math.PI },
  bookshop: { x: 12, z: -0.9, yaw: Math.PI },
  launderette: { x: 26, z: -0.9, yaw: Math.PI },
  bakery: { x: 40, z: -0.9, yaw: Math.PI },
  /** Steps down to Harbor Street, the way to the night bus and the café. */
  harborStreet: { x: 92, z: 42.6, yaw: Math.PI },
  terrace: { x: 44, z: 17, yaw: Math.PI },
  fountain: { x: 28, z: 24, yaw: 0 },
  piano: { x: 14, z: 31, yaw: Math.PI },
  noticeBoard: { x: 6.5, z: 14, yaw: -Math.PI / 2 },
  stalls: { x: 30, z: 35, yaw: 0 },
  busker: { x: 7, z: 38, yaw: 0 },
  bandstand: { x: -28, z: 32, yaw: 0 },
  pond: { x: -40, z: 24, yaw: 0 },
  pitch: { x: -14, z: 18, yaw: 0 },
  parkBench: { x: -22, z: 22, yaw: 0 },
  pierFoot: { x: -20, z: 61, yaw: 0 },
  pierHead: { x: -20, z: 93, yaw: 0 },
  slipway: { x: -96, z: 61, yaw: 0 },
  lighthouse: { x: 183, z: 68, yaw: 0 },
  lighthouseCarPark: { x: 176, z: 48, yaw: 0 },
  viewpoint: { x: 4, z: -146, yaw: 0 },
  fuel: { x: -84, z: 34, yaw: 0 },
  orchard: { x: -160, z: -62, yaw: 0 },
  shelter: { x: 200, z: -6, yaw: -Math.PI / 2 },
  /** A pull-in for two cars on the west side of the coast road, flat, looking over the fields. `yaw` is the way a parked car points. */
  layBy: { x: -186.3, z: -22, yaw: 0 },
  /** A flat kerb stretch on the sea side of the coast road out toward the lighthouse; a car stops here off the lane. */
  breakdown: { x: 125.7, z: 52.9, yaw: 1.19 },
  /** The middle of a ring of stones for a small fire, on flat grass above the western beach, a walk from the promenade. Faces the sea. */
  firePit: { x: -148, z: 56, yaw: 0 },
  /** In front of a farm gate with a letter box, on the west side of the coast road. Faces the gate (west); the road is behind. */
  westGate: { x: -184.2, z: -50, yaw: -Math.PI / 2 },
} satisfies Record<string, Stand>;

/**
 * A farm track that leaves the coast road westward and ends at a closed gate in the wall at the
 * edge of the map: the one way out that is drawn, and shut.
 */
export const EXIT_TRACK: Point[] = [{ x: -177.4, z: 9.4 }, { x: -196, z: 11.2 }, { x: -216, z: 12.4 }, { x: -234.4, z: 13 }];

/** Wooden planters with a small tree in each round the café terrace, and long planters of shrubs along the courtyard walls. */
export const PLANTERS = {
  market: [{ x: 33.2, z: 11.6 }, { x: 52.6, z: 11.6 }, { x: 33.2, z: 16.6 }],
  courtyard: [{ x: -41.5, z: -14.2 }, { x: -36, z: -14.2 }, { x: -20, z: -14.2 }, { x: -15, z: -18 }],
} satisfies Record<string, Point[]>;
/** The square of lawn in the apartments' courtyard, inside its stone edging. */
export const COURTYARD_LAWN: Rect = { x0: -32.5, x1: -23.5, z0: -18.9, z1: -15.5 };

/** Where cars wait. `yaw` is the direction the bonnet points. The first is Noor's. */
export const PARKED: (Stand & { id: string })[] = [
  { id: 'noor', x: -20, z: 1.55, yaw: -Math.PI / 2 },
  { id: 'p1', x: -40, z: 1.55, yaw: -Math.PI / 2 }, { id: 'p2', x: 20, z: 1.55, yaw: -Math.PI / 2 }, { id: 'p3', x: 33, z: 1.55, yaw: -Math.PI / 2 },
  { id: 'p4', x: -38, z: 6.45, yaw: Math.PI / 2 }, { id: 'p5', x: 38, z: 6.45, yaw: Math.PI / 2 }, { id: 'p6', x: -88, z: -39.5, yaw: Math.PI / 2 },
  { id: 'p7', x: 172, z: 50.5, yaw: 0.6 }, { id: 'p8', x: 45, z: -44.4, yaw: -Math.PI / 2 }, { id: 'p9', x: -8, z: -39.5, yaw: Math.PI / 2 },
];

export const PIER: Rect = { x0: -22.5, x1: -17.5, z0: 62, z1: 96 };
export const PIER_HEAD: Rect = { x0: -27, x1: -13, z0: 88, z1: 96 };
export const DECK = 0.1;

/** The shore from west to east, then up the eastern cliffs. Land lies to its left when followed. */
export const SHORE: Point[] = [
  { x: -400, z: 84 }, { x: -230, z: 78 }, { x: -170, z: 72 }, { x: -136, z: 64 }, { x: -122, z: 62.4 }, { x: 101, z: 62.4 }, { x: 118, z: 64 }, { x: 140, z: 76 },
  { x: 166, z: 86 }, { x: 188, z: 86 }, { x: 204, z: 72 }, { x: 211, z: 46 }, { x: 212, z: 10 }, { x: 208, z: -30 }, { x: 200, z: -70 }, { x: 212, z: -120 }, { x: 240, z: -180 }, { x: 300, z: -400 },
];

const clamp01 = (v: number): number => Math.min(Math.max(v, 0), 1);
const ease = (v: number): number => { const k = clamp01(v); return k * k * (3 - 2 * k); };
const inside = (r: Rect, x: number, z: number): boolean => x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1;

/** Metres to the shore: positive on land, negative out at sea. */
export function shoreDistance(x: number, z: number): number {
  let best = Infinity;
  let side = 1;
  for (let i = 1; i < SHORE.length; i++) {
    const a = SHORE[i - 1];
    const b = SHORE[i];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const k = clamp01(((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz));
    const ex = x - a.x - dx * k;
    const ez = z - a.z - dz * k;
    const d = ex * ex + ez * ez;
    if (d < best - 1e-9) { best = d; side = Math.sign(dz * (x - a.x) - dx * (z - a.z)) || 1; }
  }
  return Math.sqrt(best) * side;
}

/** Height of the open land, without kerbs. Smooth enough to drive over. */
export function landHeight(x: number, z: number): number {
  const north = 15 * ease((-58 - z) / 86) * (0.82 + 0.18 * Math.cos(x / 58));
  const west = 5 * ease((-128 - x) / 60) * ease((60 - z) / 70);
  const cape = 7 * Math.exp(-((x - 182) ** 2 + (z - 60) ** 2) / 900);
  const cliffs = 6 * ease((x - 120) / 60) * ease((40 - z) / 50);
  return north + west + cape + cliffs;
}

/** Closest point on a road's centre line. The working is in open/roads, shared with every open place. */
export const nearestOnRoad = (road: Road, x: number, z: number): { x: number; z: number; d: number; yaw: number } => nearestOnRoadOf(road, x, z);

/** The centre line as closely spaced points. */
export const centreLine = (road: Road): Point[] => centreLineOf(road);

const streets = ROADS.filter((r) => r.kind === 'street');
const between = (r: Road, x: number, z: number, half: number): boolean => {
  const [a, b] = r.points;
  return x > Math.min(a.x, b.x) - half && x < Math.max(a.x, b.x) + half && z > Math.min(a.z, b.z) - half && z < Math.max(a.z, b.z) + half;
};

/** On tarmac, kerb to kerb. */
export function onRoad(x: number, z: number): boolean {
  for (const r of streets) {
    const along = r.points[0].z === r.points[1].z;
    const [a, b] = r.points;
    const half = r.width / 2;
    if (along ? Math.abs(z - a.z) < half && x > Math.min(a.x, b.x) - half && x < Math.max(a.x, b.x) + half : Math.abs(x - a.x) < half && z > Math.min(a.z, b.z) - half && z < Math.max(a.z, b.z) + half) return true;
  }
  for (const r of ROADS) if (r.kind === 'coast' && within(r, x, z, r.width / 2)) return true;
  return false;
}

/** Height a foot or a wheel rests at. Pavements, blocks and the pier included. */
export function groundAt(x: number, z: number): number {
  if (inside(PIER, x, z) || inside(PIER_HEAD, x, z)) return DECK;
  const land = landHeight(x, z);
  const built = x > -103 && x < 103 && z > -68 && z < 62.4;
  if (!built) return land;
  if (streets.some((r) => between(r, x, z, r.width / 2)) || within(ROADS[5], x, z, 3.5) || within(ROADS[6], x, z, 3)) return land;
  return land + KERB;
}

export const surfaceAt = (x: number, z: number): 'stone' | 'grass' | 'wood' | 'gravel' => {
  if (inside(PIER, x, z) || inside(PIER_HEAD, x, z)) return 'wood';
  if (inside(BLOCKS.park, x, z)) return 'grass';
  if (x > -103 && x < 103 && z > -48 && z < 63) return 'stone';
  return onRoad(x, z) ? 'stone' : 'grass';
};
