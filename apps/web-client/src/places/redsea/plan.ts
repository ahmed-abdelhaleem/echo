/**
 * Marsa Sadaf (design 1.2): every coordinate of the place, before anything is built. The world
 * builder, the story builder and the tools all read this one file. Pure data and functions.
 *
 * Exported names:
 *   Heights and levels: TOWN_Y, QUAY_Y, MOLE_Y, SEA_Y, beachHeight, ground, seaBed, isWater, onLivingReef, onMole, onQuayLand
 *   Shapes:             AREA, MAP_AREA, ROADS, ROAD, JUNCTIONS, ROAD_RECTS, onRoad, MAMSHA, BASIN, MOLES, QUAY, SLIP,
 *                       BLOCKS (named footprints), HOUSE_ROWS, SEA_WALL, BEACH_STEPS, REEF, LAGOON
 *   Spots:              SPOTS (every named position of the moments, activities and stretches), LANDMARKS
 *   Light:              STRETCH_LIGHT (sun directions per stretch), CROWD_COUNT, TRAFFIC_COUNT
 *   For the engine:     surface, PARKED, TOUR, STRETCHES, MAP, PLAN
 *   Helpers:            inRect, Spot
 *
 * Conventions: metres, +X east (the sea), +Z south, yaw 0 faces +Z, forward = (sin yaw, cos yaw).
 * Sea level y = 0. A door, window or counter position lies on its building's front, never in a lane.
 */
import { Vector3 } from 'three';
import type { BeatId } from '../../play/beats';
import { STORY } from '../../story/text';
import { sheetFrom } from '../../ui/map-sheet';
import type { OpenPlan, Stretch } from '../../open/build';
import { beach, MARSA_SADAF_BEACH } from '../../open/sand';
import type { Point, Rect, Road, Stand } from '../../open/types';
import type { StepSurface } from '../place';

// ---------------------------------------------------------------- levels

export const TOWN_Y = 2.0;
export const QUAY_Y = 1.4;
export const MOLE_Y = 1.4;
export const SEA_Y = 0;

export const AREA: Rect = { x0: -160, x1: 215, z0: -195, z1: 195 };
/** The chart shows a little more than can be walked: the mountains' foot and the channel buoys. */
export const MAP_AREA: Rect = { x0: -170, x1: 222, z0: -200, z1: 200 };

export const inRect = (r: Rect, x: number, z: number, pad = 0): boolean => x >= r.x0 - pad && x <= r.x1 + pad && z >= r.z0 - pad && z <= r.z1 + pad;
const clamp = (v: number, a: number, b: number): number => Math.min(Math.max(v, a), b);
const smooth = (e0: number, e1: number, v: number): number => { const t = clamp((v - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t); };

// ---------------------------------------------------------------- roads

/** The four streets of the traffic ring (700 m, no lights) and their stubs. */
export const ROAD = {
  corniche: { id: 'corniche', name: 'El Corniche', kind: 'street', points: [{ x: 20, z: -170 }, { x: 20, z: 180 }], width: 8, pavement: 1.5 },
  souk: { id: 'souk', name: 'Sharia El Souk', kind: 'street', points: [{ x: -140, z: -120 }, { x: 20, z: -120 }], width: 6, pavement: 1 },
  madrasa: { id: 'madrasa', name: 'Sharia El Madrasa', kind: 'street', points: [{ x: -100, z: -120 }, { x: -100, z: 100 }], width: 6, pavement: 1 },
  gabal: { id: 'gabal', name: 'Tariq El Gabal', kind: 'street', points: [{ x: -150, z: 100 }, { x: 20, z: 100 }], width: 7, pavement: 1 },
} as const satisfies Record<string, Road>;
export const ROADS: readonly Road[] = [ROAD.corniche, ROAD.souk, ROAD.madrasa, ROAD.gabal];
export const JUNCTIONS: readonly (Point & { id: string })[] = [
  { id: 'corniche-souk', x: 20, z: -120 }, { id: 'madrasa-souk', x: -100, z: -120 },
  { id: 'madrasa-gabal', x: -100, z: 100 }, { id: 'corniche-gabal', x: 20, z: 100 },
];
/** Kerb to kerb, as rectangles. */
export const ROAD_RECTS: readonly Rect[] = [
  { x0: 16, x1: 24, z0: -170, z1: 180 },
  { x0: -140, x1: 20, z0: -123, z1: -117 },
  { x0: -103, x1: -97, z0: -120, z1: 100 },
  { x0: -150, x1: 20, z0: 96.5, z1: 103.5 },
];
export const onRoad = (x: number, z: number): boolean => ROAD_RECTS.some((r) => inRect(r, x, z));
/** The promenade on the sea side of the corniche. */
export const MAMSHA: Rect = { x0: 24, x1: 30, z0: -170, z1: 180 };

// ---------------------------------------------------------------- harbour

/** Water inside the moles. */
export const BASIN: Rect = { x0: 60, x1: 138, z0: -98, z1: -10 };
/** Both moles, 4 m wide, top y 1.4, walkable. The light stands on the north mole's head. */
export const MOLES: readonly (Rect & { id: string })[] = [
  { id: 'north', x0: 60, x1: 142, z0: -102, z1: -98 },
  { id: 'north-arm', x0: 138, x1: 142, z0: -102, z1: -30 },
  { id: 'south', x0: 60, x1: 124, z0: -10, z1: -6 },
];
/** The quay's edge runs along x = 60; quay land from x 30 to 60. */
export const QUAY: Rect = { x0: 30, x1: 60, z0: -100, z1: -8 };
/** The small boats' slip at the quay: from the quay edge down into the basin. */
export const SLIP: Rect = { x0: 55, x1: 66, z0: -43, z1: -37 };
export const onMole = (x: number, z: number): boolean => MOLES.some((m) => inRect(m, x, z)) || Math.hypot(x - 140, z + 34) < 3.2;
export const onQuayLand = (x: number, z: number): boolean => inRect(QUAY, x, z);

// ---------------------------------------------------------------- beach, lagoon, reef

export const beachHeight = beach(MARSA_SADAF_BEACH);
export const LAGOON: Rect = { x0: 96, x1: 156, z0: 50, z1: 190 };
/** The living reef crest: never stood on. Bed no shallower than 1.1 m. */
export const REEF = { crest: { x0: 158, x1: 178, z0: 40, z1: 192 } as Rect, drop: 182, buoys: 205, buoy: { x: 170, z: 110 } };
/** The sea wall at the top of the beach (people sit on it) and the gaps with steps down to the sand. */
export const SEA_WALL = { x: 30, top: 0.45, from: 46, to: 180 };
export const BEACH_STEPS: readonly number[] = [58, 92, 118, 140, 166];

/** Sea bed anywhere that is water (negative), from the beach profile in the south and a harbour sea in the north. */
export function seaBed(x: number, z: number): number {
  const shore = beachHeight(x, z);
  if (inRect(BASIN, x, z)) return -3.2 - smooth(60, 90, x) * 1.3;
  // Off the harbour and the boatyard: steeper, deeper water; the beach's profile takes over toward z 48.
  const harbourSea = -3.4 - smooth(80, 190, x) * 5.6;
  const k = smooth(26, 50, z);
  return harbourSea * (1 - k) + Math.min(shore, -0.2) * k;
}

// ---------------------------------------------------------------- buildings and grounds

export interface Block extends Rect { id: string; name: string; storeys?: number }

/** Named footprints the world builds and the story reads. Fronts are given where the design fixes them. */
export const BLOCKS = {
  mosque: { id: 'mosque', name: 'the mosque', x0: 30, x1: 58, z0: -160, z1: -128 },
  mosquePlaza: { id: 'mosque-plaza', name: 'the mosque plaza', x0: 24, x1: 60, z0: -128, z1: -100 },
  fishMarket: { id: 'fish-market', name: 'the fish market', x0: 28, x1: 54, z0: -96, z1: -72 },
  ahwa: { id: 'ahwa', name: 'the harbour ahwa', x0: 28, x1: 38, z0: -62, z1: -50 },
  ahwaTerrace: { id: 'ahwa-terrace', name: 'the ahwa terrace', x0: 28, x1: 47, z0: -62, z1: -44 },
  boatyard: { id: 'boatyard', name: 'the boatyard', x0: 30, x1: 82, z0: 2, z1: 44 },
  slipway: { id: 'boatyard-slip', name: 'the boatyard slip', x0: 76, x1: 92, z0: 12, z1: 22 },
  elBalad: { id: 'el-balad', name: 'El Balad', x0: -95, x1: 15, z0: -115, z1: -20 },
  soukLane: { id: 'souk-lane', name: 'the covered souk lane', x0: -80, x1: 10, z0: -96.8, z1: -93.2 },
  home: { id: 'home', name: 'home', x0: -66, x1: -52, z0: -115.8, z1: -100 },
  homeYard: { id: 'home-yard', name: 'the yard at home', x0: -66, x1: -52, z0: -115.8, z1: -110 },
  bakery: { id: 'bakery', name: 'the bakery', x0: -28, x1: -16, z0: -115.8, z1: -104 },
  school: { id: 'school', name: 'the school', x0: -130, x1: -104, z0: -60, z1: -24 },
  microbusYard: { id: 'microbus-yard', name: 'the microbus yard', x0: -160, x1: -134, z0: 104, z1: 122 },
  hotel: { id: 'hotel', name: 'the hotel', x0: -20, x1: 14, z0: 136, z1: 172 },
  diveHut: { id: 'dive-hut', name: 'the dive hut', x0: 63, x1: 70, z0: 64, z1: 72 },
  juiceStand: { id: 'juice-stand', name: 'the juice stand', x0: 25.4, x1: 28.6, z0: 131, z1: 134 },
  pitch: { id: 'pitch', name: 'the football pitch', x0: 36, x1: 56, z0: 138, z1: 162 },
  kiteSand: { id: 'kite-sand', name: 'the open sand', x0: 48, x1: 74, z0: 164, z1: 184 },
  lookout: { id: 'lookout', name: 'the lookout', x0: -146, x1: -130, z0: 144, z1: 160 },
} as const satisfies Record<string, Block>;

/** Rows of ordinary houses: each is cut into plots by the world builder (seeded widths 5..9 m). `face` is the yaw the fronts look along. */
export interface HouseRow { id: string; x0: number; x1: number; z0: number; z1: number; face: number; skip?: readonly [number, number][] }
export const HOUSE_ROWS: readonly HouseRow[] = [
  // Sharia El Souk, south side (home and bakery in it), fronts at z -116 facing north.
  { id: 'souk-s', x0: -138, x1: 12, z0: -116, z1: -104, face: Math.PI, skip: [[-104, -96], [-66, -52], [-28, -16]] },
  // Sharia El Souk, north side, fronts at z -124 facing south.
  { id: 'souk-n', x0: -138, x1: 12, z0: -138, z1: -124, face: 0, skip: [[-104, -96]] },
  // Backdrop rows behind the north side.
  { id: 'north-back', x0: -150, x1: 10, z0: -190, z1: -142, face: 0 },
  // The covered souk lane: north side fronts at z -96.8, south side fronts at z -93.2.
  { id: 'lane-n', x0: -80, x1: 10, z0: -103, z1: -96.8, face: 0 },
  { id: 'lane-s', x0: -80, x1: 10, z0: -93.2, z1: -86, face: Math.PI, skip: [[-43.5, -36.5]] },
  // El Balad between the lane and the corniche.
  { id: 'balad-1', x0: -95, x1: 1, z0: -80, z1: -66, face: 0 },
  { id: 'balad-2', x0: -95, x1: 1, z0: -60, z1: -46, face: Math.PI },
  { id: 'balad-3', x0: -95, x1: 1, z0: -40, z1: -24, face: 0 },
  // Corniche west front (faces the sea), north of El Balad's lanes and south of them.
  { id: 'corniche-w0', x0: 3, x1: 14.5, z0: -84, z1: -18, face: Math.PI / 2, skip: [[-67, -60], [-46, -40], [-24, -18]] },
  { id: 'corniche-w1', x0: 3, x1: 14.5, z0: -14, z1: 90, face: Math.PI / 2 },
  // Sharia El Madrasa, east side and west side.
  { id: 'madrasa-e', x0: -96, x1: -84, z0: -16, z1: 92, face: -Math.PI / 2 },
  { id: 'madrasa-w', x0: -118, x1: -104, z0: -102, z1: -64, face: Math.PI / 2 },
  { id: 'madrasa-w2', x0: -118, x1: -104, z0: -20, z1: 92, face: Math.PI / 2 },
  // Between madrasa and corniche south of El Balad.
  { id: 'mid-1', x0: -78, x1: -4, z0: 0, z1: 14, face: Math.PI },
  { id: 'mid-2', x0: -78, x1: -4, z0: 24, z1: 38, face: 0 },
  { id: 'mid-3', x0: -78, x1: -4, z0: 48, z1: 62, face: Math.PI },
  { id: 'mid-4', x0: -78, x1: -4, z0: 72, z1: 92, face: 0 },
  // South of Tariq El Gabal, toward the hotel.
  { id: 'gabal-s', x0: -96, x1: -26, z0: 105, z1: 120, face: Math.PI },
];

// ---------------------------------------------------------------- ground

/** Height a foot or a wheel rests at; under water, the sea bed. */
export function ground(x: number, z: number): number {
  // The moles first: they stand in the sea.
  if (onMole(x, z)) return MOLE_Y;
  if (x <= 30) {
    // The town, flat at 2.0, rising gently to the west toward the plain, with the lookout's knoll.
    const rise = Math.max(0, -110 - x) * 0.06;
    // A knoll high enough to look over the roofs to the sea.
    const knoll = 11.5 * Math.exp(-((x + 138) ** 2 + (z - 152) ** 2) / (2 * 15 ** 2));
    return TOWN_Y + rise + knoll;
  }
  // North of the harbour: the mosque's plaza at town height, a stone revetment into the sea from x 62.
  if (z < -100) {
    if (x <= 62) return TOWN_Y;
    return Math.max(seaBed(x, z), TOWN_Y - (x - 62) * 1.6);
  }
  // The quay: town height at the corniche, down to the quay by x 34.
  if (z <= -6) {
    if (inRect(SLIP, x, z)) return QUAY_Y - smooth(55, 66, x) * 2.4;
    if (x <= 60) return TOWN_Y - smooth(30, 34, x) * (TOWN_Y - QUAY_Y);
    return seaBed(x, z);
  }
  // Between the south mole and the beach: the boatyard and its slip.
  if (z < 48) {
    if (inRect(BLOCKS.slipway, x, z)) return QUAY_Y - smooth(76, 92, x) * 2.6;
    const edge = z < 2 ? 60 : 82;
    if (x <= edge) return TOWN_Y - smooth(30, 34, x) * (TOWN_Y - QUAY_Y);
    return seaBed(x, z);
  }
  // The beach: from the sea wall at x 30 (1.6) to the waterline and out over the lagoon and the reef.
  const b = beachHeight(x, z);
  // Steps down from the promenade.
  const step = BEACH_STEPS.some((s) => Math.abs(z - s) < 1.6) ? (TOWN_Y - 1.6) * (1 - smooth(30, 32.4, x)) : 0;
  const k = smooth(44, 54, z);
  const yard = TOWN_Y - smooth(30, 34, x) * (TOWN_Y - QUAY_Y);
  return (b + step) * k + (x <= 82 ? yard : seaBed(x, z)) * (1 - k);
}

/** True where there is sea over the ground. */
export const isWater = (x: number, z: number): boolean => ground(x, z) < SEA_Y;
/** Over living coral: she never stands here (design 1.5). The coral heads of the lagoon are the reef builder's own list. */
export const onLivingReef = (x: number, z: number): boolean => inRect(REEF.crest, x, z);

export function surface(x: number, z: number): StepSurface {
  const y = ground(x, z);
  if (y < 0.06) return 'shallows';
  if (onMole(x, z)) return 'stone';
  if (onRoad(x, z)) return 'stone';
  if (inRect(MAMSHA, x, z)) return 'tile';
  if (inRect(BLOCKS.diveHut, x, z, 1.5)) return 'wood';
  if (x > 30 && z >= 50) return y < 0.25 ? 'wet' : 'sand';
  if (inRect(BLOCKS.boatyard, x, z) || inRect(BLOCKS.pitch, x, z)) return 'sand';
  if (x < -110) return 'gravel';
  return 'stone';
}

// ---------------------------------------------------------------- spots

export type Spot = Point & { yaw?: number; y?: number };
const at = (x: number, z: number, yaw?: number): Spot => (yaw === undefined ? { x, z } : { x, z, yaw });

/**
 * Every named position of the stretches, the moments (design 1.3) and the activities (1.4).
 * `yaw` is the way someone standing there faces. `y` only where it is not ground().
 */
export const SPOTS = {
  // Stretches
  homeDoor: at(-60, -115.8, Math.PI),
  homeStreet: at(-60, -118.4, 0),
  bakeryWindow: at(-22, -115.8, Math.PI),
  bakeryCounterY: { x: -22, z: -115.6, y: TOWN_Y + 0.95 } as Spot,
  bikeRack: at(-56, -114, Math.PI),
  boatyardGate: at(30, 20, Math.PI / 2),
  diveHut: at(60, 74, -Math.PI / 2),
  beachShowers: at(34, 58, Math.PI / 2),
  mosquePlaza: at(26, -108, 0),
  ahwaTerraceEdge: at(44, -45, 0),
  // sea-wind
  slip: at(57, -40, Math.PI / 2),
  slipRing: at(59.2, -43.6),
  sayed: at(56, -41.2, Math.PI / 2),
  fathyDeck: at(63, -50, -Math.PI / 2),
  gaberCrateMorning: at(55, -35, Math.PI / 2),
  sayedCrate: at(55, -33.4, Math.PI / 2),
  // sea-boat
  hull: at(58, 22, Math.PI / 2),
  trestle: { x: 52.5, z: 26, yaw: Math.PI / 2, y: QUAY_Y + 0.9 } as Spot,
  planeNail: at(47.2, 30, Math.PI / 2),
  baba: at(51.6, 26, Math.PI / 2),
  karimArrives: at(31, 20, Math.PI / 2),
  // sea-photo
  bollard: at(57, -30, Math.PI / 2),
  gaberCrate: at(56.2, -28.6, Math.PI / 2),
  visitor: at(52.5, -27.5, Math.PI * 0.75),
  // sea-tea
  ramzyShop: at(-40, -93.2, Math.PI),
  ramzyLedge: { x: -41.2, z: -93.0, y: TOWN_Y + 0.95 } as Spot,
  laneWest: at(-80, -95, Math.PI / 2),
  laneEast: at(10, -95, -Math.PI / 2),
  // sea-turtle
  turtleSpot: at(112, 108, Math.PI / 2),
  nour: at(95, 108, Math.PI / 2),
  markerFloat: at(128, 108),
  clam: at(114.4, 110.2),
  lifeguardChair: at(84, 112, Math.PI / 2),
  // sea-sandal
  shadePost: at(70, 126),
  sandal: at(71.2, 127.4),
  // sea-shift
  seaWall: at(29, 148, -Math.PI / 2),
  hotelGate: at(14, 148, Math.PI / 2),
  bougainvillea: at(14, 150),
  // sea-bracelets, juice stand, sweet potatoes
  // The stand's counter faces north along the Mamsha (z 130.9); the seller stands inside behind it.
  juiceStand: at(27, 130, Math.PI),
  juiceCounter: { x: 27, z: 130.9, y: TOWN_Y + 1.0 } as Spot,
  batataCart: at(26, 118, -Math.PI / 2),
  knotWall: at(29.4, 136, Math.PI / 2),
  // Activities
  hutBench: at(62, 72, -Math.PI / 2),
  hutMaskBox: at(62.4, 69.2, Math.PI / 2),
  pitch: at(46, 150),
  kite: at(60, 170, Math.PI / 2),
  // Picture places
  moleLight: at(140, -34),
  moleLightView: at(139.6, -40, Math.PI * 0.85),
  hullView: at(50, 16, Math.PI * 0.3),
  lookout: at(-138, 152, Math.PI / 2),
  mosqueFromQuay: at(56, -94, Math.PI * 0.95),
  // Elsewhere
  busStop: at(25, 92, -Math.PI / 2),
  microbusYard: at(-148, 112),
  reefBuoy: at(170, 110),
  dropOff: at(182, 110),
  channelBuoys: at(205, 110),
  harbourMouth: at(132, -20),
} as const satisfies Record<string, Spot>;

/** For the journal's map and `whereIs`. */
export const LANDMARKS: readonly (Point & { name: string; reach?: number })[] = [
  { name: 'the mosque', x: 44, z: -144, reach: 30 },
  { name: 'the fish market', x: 41, z: -84, reach: 20 },
  { name: 'the harbour light', x: 140, z: -34, reach: 18 },
  { name: 'the boatyard', x: 56, z: 23, reach: 30 },
  { name: 'the dive hut', x: 66, z: 68, reach: 14 },
  { name: 'the reef buoy', x: 170, z: 110, reach: 20 },
  { name: 'the lookout', x: -138, z: 152, reach: 18 },
  { name: 'El Balad', x: -40, z: -70, reach: 40 },
];

// ---------------------------------------------------------------- light, people, traffic per stretch

/** Toward the sun, as the design gives it; night has the moon low in the east. */
export const STRETCH_LIGHT: Record<'sea-morning' | 'sea-afternoon' | 'sea-night', { sun: readonly [number, number, number]; clock: string }> = {
  'sea-morning': { sun: [0.9, 0.14, 0.42], clock: '07:10' },
  'sea-afternoon': { sun: [-0.67, 0.31, 0.67], clock: '15:20' },
  'sea-night': { sun: [0.55, 0.5, -0.4], clock: '19:30' },
};
export const CROWD_COUNT: Record<'sea-morning' | 'sea-afternoon' | 'sea-night', number> = { 'sea-morning': 28, 'sea-afternoon': 36, 'sea-night': 42 };
export const TRAFFIC_COUNT: Record<'sea-morning' | 'sea-afternoon' | 'sea-night', number> = { 'sea-morning': 6, 'sea-afternoon': 6, 'sea-night': 4 };

// ---------------------------------------------------------------- vehicles and views

/** Where vehicles wait, off every road. The bicycle is the player's, at the rack in the yard at home. */
export const PARKED: readonly (Stand & { id: string; kind?: string })[] = [
  { id: 'bicycle', x: -56, z: -113.2, yaw: Math.PI },
  { id: 'yard-1', x: -152, z: 112, yaw: 0, kind: 'microbus' },
  { id: 'yard-2', x: -145, z: 112, yaw: 0, kind: 'microbus' },
  { id: 'yard-3', x: -138, z: 113, yaw: 0.15, kind: 'microbus' },
  { id: 'boatyard-pickup', x: 38, z: 8, yaw: Math.PI / 2, kind: 'cruiser' },
  { id: 'market-pickup', x: 50, z: -67, yaw: -Math.PI / 2, kind: 'cruiser' },
];

/** Views for bot-tour and place-check: every important spot, from eye height. */
export const TOUR: readonly (Stand & { id: string })[] = [
  { id: 'home-street', x: -71, z: -116.55, yaw: Math.PI / 2 + 0.06 },
  { id: 'souk-east', x: -22, z: -116.55, yaw: Math.PI / 2 + 0.06 },
  { id: 'souk-lane', x: -70, z: -95, yaw: Math.PI / 2 },
  { id: 'mosque-plaza', x: 44, z: -100.6, yaw: Math.PI },
  // The whole mosque, minarets and dome, from far enough off that they fit: along the north mole.
  { id: 'mosque-mole', x: 139.6, z: -80, yaw: -2.2 },
  { id: 'fish-market', x: 33, z: -69.5, yaw: Math.PI * 0.8 },
  { id: 'quay-slip', x: 52, z: -36, yaw: Math.PI * 0.6 },
  { id: 'ahwa', x: 44, z: -42, yaw: Math.PI * 1.1 },
  { id: 'mole-light', x: 139.6, z: -42, yaw: Math.PI * 0.9 },
  { id: 'boatyard', x: 46, z: 12, yaw: Math.PI / 2 - 0.5 },
  { id: 'hull', x: 50, z: 16, yaw: 0.85 },
  { id: 'corniche', x: 27, z: 40, yaw: 0.05 },
  { id: 'dive-hut', x: 56, z: 78, yaw: Math.PI / 2 + 0.3 },
  { id: 'waterline', x: 90, z: 104, yaw: Math.PI / 2 },
  { id: 'juice-stand', x: 27, z: 122, yaw: 0.05 },
  { id: 'pitch', x: 40, z: 132, yaw: 0.4 },
  { id: 'kite', x: 56, z: 178, yaw: Math.PI * 0.75 },
  { id: 'madrasa', x: -95, z: -40, yaw: Math.PI },
  { id: 'gabal', x: -60, z: 95, yaw: -Math.PI / 2 },
  { id: 'lookout', x: -136, z: 152, yaw: Math.PI / 2 },
];

const STRETCH_IDS = ['sea-morning', 'sea-afternoon', 'sea-night'] as const;
export const STRETCHES: Record<(typeof STRETCH_IDS)[number], Stretch> = {
  'sea-morning': {
    // Just out of the gate at home, looking down Sharia El Souk toward the bakery and the sea: the way she is going.
    // Just out of the gate at home, looking down Sharia El Souk toward the bakery and the sea: the way she is going.
    spawn: { x: -60, z: -116.9, yaw: Math.PI / 2 }, view: { yaw: Math.PI / 2 - 0.1, pitch: 0.1 },
    // In over the sea along the line of Sharia El Souk: skipped at any moment, the straight way from here to her gate runs over the street, through no roof.
    opening: { from: new Vector3(150, 46, -121), to: new Vector3(96, 14, -118.5), target: new Vector3(44, 20, -144), fov: 42 },
    exit: { prompt: STORY['sea-morning'].next, at: new Vector3(30, TOWN_Y + 1.2, 20), stand: { x: 28.2, z: 20, yaw: Math.PI / 2 }, reach: 3 },
  },
  'sea-afternoon': {
    spawn: { x: 60, z: 74, yaw: -Math.PI / 2 }, view: { yaw: Math.PI / 2, pitch: 0.12 },
    opening: { from: new Vector3(190, 9, 140), to: new Vector3(150, 6, 120), target: new Vector3(66, 4, 72), fov: 44 },
    exit: { prompt: STORY['sea-afternoon'].next, at: new Vector3(34, 1.6 + 1.2, 58), stand: { x: 36, z: 58, yaw: -Math.PI / 2 }, reach: 2.2 },
  },
  'sea-night': {
    spawn: { x: 26, z: -108, yaw: 0 }, view: { yaw: 0, pitch: 0.08 },
    opening: { from: new Vector3(110, 12, -60), to: new Vector3(80, 8, -80), target: new Vector3(40, 10, -130), fov: 44 },
    exit: { prompt: STORY['sea-night'].next, at: new Vector3(-60, TOWN_Y + 1.2, -115.8), stand: { x: -60, z: -117.5, yaw: 0 }, reach: 3 },
  },
};

// ---------------------------------------------------------------- map sheet

const SEA_FILL = '#1d3f52';
const LAND_FILL = '#3a342c';
const SAND_FILL = '#5a4c36';
const BUILT_FILL = '#4a4038';
export const MAP = sheetFrom({
  name: 'Map of Marsa Sadaf', area: MAP_AREA, title: { text: 'Marsa Sadaf', x: -70, z: 182 },
  washes: [
    { shape: { x0: -170, x1: 62, z0: -200, z1: 200 }, fill: LAND_FILL, texture: 'dots' },
    { shape: { x0: 60, x1: 222, z0: -200, z1: 48 }, fill: SEA_FILL, texture: 'waves', edge: '#a9c4dc55' },
    { shape: { x0: 30, x1: 94, z0: 48, z1: 200 }, fill: SAND_FILL, texture: 'dots' },
    { shape: { x0: 94, x1: 158, z0: 48, z1: 200 }, fill: '#2f7a86', texture: 'waves' },
    { shape: REEF.crest, fill: '#6a7a5a', texture: 'hatch' },
    { shape: { x0: 178, x1: 222, z0: 48, z1: 200 }, fill: '#16324a', texture: 'waves' },
    { shape: BLOCKS.boatyard, fill: '#4c4234', edge: '#e9dfcc44' },
    ...MOLES.map((m) => ({ shape: m as Rect, fill: '#6b6256', edge: '#e9dfcc66' })),
    { shape: QUAY, fill: '#4e463d' },
    { shape: BLOCKS.elBalad, fill: BUILT_FILL, texture: 'hatch' as const },
    { shape: BLOCKS.mosque, fill: '#cfc6b4', edge: '#e9dfcc' },
    { shape: BLOCKS.fishMarket, fill: '#55606a', edge: '#e9dfcc66' },
    { shape: BLOCKS.pitch, fill: '#6b5a3c', edge: '#e9dfcc55' },
  ],
  roads: ROADS,
  labels: [
    { text: 'Red Sea', x: 190, z: -120, color: '#a9c4dccc' },
    { text: 'lagoon', x: 126, z: 150, color: '#a9e0dccc' },
    { text: 'reef', x: 168, z: 70, color: '#d9e0a9cc' },
    { text: 'basin', x: 100, z: -56, color: '#a9c4dcaa' },
    { text: 'El Balad', x: -40, z: -60 },
    { text: 'public beach', x: 62, z: 120 },
    { text: 'gravel plain', x: -150, z: 40, big: true },
  ],
  pins: [
    { text: 'Mosque', x: 44, z: -144 }, { text: 'Fish market', x: 41, z: -84 }, { text: 'Ahwa', x: 36, z: -54 },
    { text: 'Light', x: 140, z: -34 }, { text: 'Boatyard', x: 56, z: 22 }, { text: 'Dive hut', x: 66, z: 68 },
    { text: 'Juice stand', x: 27, z: 132, side: 'right' }, { text: 'Lookout', x: -138, z: 152 }, { text: 'Home', x: -60, z: -112, side: 'right' },
    { text: 'Bakery', x: -22, z: -110 }, { text: 'School', x: -117, z: -42, side: 'right' }, { text: 'Buoy', x: 170, z: 110 },
  ],
  where: {
    roads: ROADS,
    areas: [
      { shape: BLOCKS.soukLane, phrase: 'in the covered souk lane' },
      { shape: BLOCKS.homeYard, phrase: 'in the yard at home' },
      { shape: BLOCKS.ahwaTerrace, phrase: 'on the ahwa terrace' },
      { shape: BLOCKS.fishMarket, phrase: 'in the fish market' },
      { shape: BLOCKS.boatyard, phrase: 'in the boatyard' },
      { shape: BLOCKS.mosquePlaza, phrase: 'on the mosque plaza' },
      ...MOLES.map((m) => ({ shape: m as Rect, phrase: 'on the mole' })),
      { shape: QUAY, phrase: 'on the quay' },
      { shape: MAMSHA, phrase: 'on the Mamsha' },
      { shape: BLOCKS.pitch, phrase: 'on the beach football pitch' },
      { shape: BLOCKS.lookout, phrase: 'at the lookout' },
      { shape: REEF.crest, phrase: 'over the reef' },
      { shape: { x0: 30, x1: 95, z0: 50, z1: 190 }, phrase: 'on the public beach' },
      { shape: LAGOON, phrase: 'in the lagoon' },
      { shape: BLOCKS.elBalad, phrase: 'in El Balad' },
    ],
    landmarks: LANDMARKS,
    water: isWater, afloat: 'out on the water',
    nowhere: 'on the edge of town',
  },
});

export const PLAN: OpenPlan = {
  id: 'redsea', area: AREA, ground, onRoad, surface, roads: ROADS, parked: PARKED, tour: TOUR, map: MAP,
  playerName: 'yara', playerBody: 'town_b', stretches: STRETCHES as Partial<Record<BeatId, Stretch>>,
  look: { exposure: 1.02, bloom: 0.35, vignette: 0.2, saturation: 0.14, contrast: 0.06 }, far: 1400, seed: 2412, tile: 45,
};
