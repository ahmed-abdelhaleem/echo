/**
 * Gamla stan, Stockholm: every coordinate of design section 3, as data and pure functions of
 * position. The world builders, the story builder and the tests all read this one file.
 *
 * Exported names (stable; the story builder reads these):
 *   AREA, WATER_LEVEL, ISLAND, SHORES                          the island and the water round it
 *   ROADS, RING, CROSSINGS, signal(), walkAt(), crowdSignal()  the ring road, its two crossings with lights
 *   LANES, SQUARE, STEPS_TROTZIG, STEPS_KAK, STEPS_SLUSSEN      walking ways (rects), stairs
 *   BLOCKS, PALACE, CATHEDRAL, BOURSE, GERMAN_CHURCH            building footprints
 *   HUTS, WELL, TREE                                            Stortorget's market
 *   RINK, ICE, RINK_MATS, BRIDGE_NORTH, BRIDGE_SOUTH, NORTH_LAND, SODER, CLIFF, CLIFF_PATH, SLOPE
 *   BOAT_ROUTE, boatAt(s), BOAT_LENGTH                          the winter boat between the ferry berth and the north quay
 *   SPOTS                                                       every named position of design 3 (doors, windows, moments, activities)
 *   SPOT_YAW                                                    which way someone at a spot faces
 *   ground(x, z), onRoad(x, z), onIce(x, z), inWater(x, z), depth(x, z), surface(x, z), onLane(x, z), inBlock(x, z), walkable(x, z)
 *   behindHouses(ax, az, bx, bz), belowRoofs(x, y, z)                  what a house hides from an eye in the lanes
 *   STRETCHES (function stretches()), TOUR, stockholmPlan(): OpenPlan, stockholmMap(): MapSheet
 *
 * Conventions as everywhere: metres, +X east, +Z south, yaw 0 faces +Z, forward = (sin yaw, cos yaw).
 * Bounds x -130..130, z -200..190. Water level y = 0.
 */
import { Vector3 } from 'three';
import type { OpenPlan, Stretch } from '../../open/build';
import type { Axis, Point, Rect, Road, Signal, Stand } from '../../open/types';
import type { StepSurface } from '../place';
import type { BeatId } from '../../play/beats';
import { STORY } from '../../story/text';
import { sheetFrom, type MapSheet } from '../../ui/map-sheet';

// ---------------------------------------------------------------- the frame

export const AREA: Rect = { x0: -130, x1: 130, z0: -200, z1: 190 };
export const WATER_LEVEL = 0;
/** The island inside its quay edges. */
export const ISLAND: Rect = { x0: -90, x1: 88, z0: -105, z1: 102 };
/** Where land stops and water begins: north land's shore, Södermalm's shore. */
export const SHORES = { north: -141, soder: 124 } as const;

const W = -Math.PI / 2;
const E = Math.PI / 2;
const N = Math.PI;
const S = 0;

// ---------------------------------------------------------------- roads (the ring round the island)

export const ROADS: readonly Road[] = [
  { id: 'skeppsbron', name: 'Skeppsbron', kind: 'street', points: [{ x: 80, z: -100 }, { x: 80, z: 96 }], width: 9, pavement: 1.5 },
  { id: 'slussen', name: 'Slussen', kind: 'street', points: [{ x: -84, z: 96 }, { x: 80, z: 96 }], width: 7, pavement: 1.5 },
  { id: 'munkbron', name: 'Munkbron', kind: 'street', points: [{ x: -84, z: -100 }, { x: -84, z: 96 }], width: 7, pavement: 1.5 },
  { id: 'slottskajen', name: 'Slottskajen', kind: 'street', points: [{ x: -84, z: -100 }, { x: 80, z: -100 }], width: 7, pavement: 1.5 },
];
/** Ring corners, clockwise from the north-west. Length 720 m. */
export const RING: readonly Point[] = [{ x: -84, z: -100 }, { x: 80, z: -100 }, { x: 80, z: 96 }, { x: -84, z: 96 }];

/** The two crossings with lights and zebras. `road` is the axis traffic runs along there. */
export const CROSSINGS: readonly { id: string; x: number; z: number; road: Axis }[] = [
  { id: 'ferry-crossing', x: 80, z: 20, road: 'z' },
  { id: 'slussen-crossing', x: 0, z: 96, road: 'x' },
];
const CYCLE = 40;
const GREEN = 24;
const YELLOW = 3;

/**
 * The light for traffic moving along `axis` at a crossing, `now` seconds in. Traffic along the
 * road gets green 24 s, yellow 3, red 13; the other axis (the walkers) gets green only inside
 * the cars' red, with a second clear at each end. Anywhere else: green. Pure, so the cars and
 * the crowd agree by construction.
 */
export function signal(node: { x: number; z: number }, axis: Axis, now: number): Signal {
  const c = CROSSINGS.find((q) => Math.abs(q.x - node.x) < 4 && Math.abs(q.z - node.z) < 4);
  if (!c) return 'green';
  const offset = c.id === 'ferry-crossing' ? 0 : 17;
  const t = (((now + offset) % CYCLE) + CYCLE) % CYCLE;
  const cars: Signal = t < GREEN ? 'green' : t < GREEN + YELLOW ? 'yellow' : 'red';
  if (axis === c.road) return cars;
  return t >= GREEN + YELLOW + 1 && t < CYCLE - 1 ? 'green' : 'red';
}
/** Whether walkers may cross the road at this crossing now. */
export const walkAt = (node: { x: number; z: number }, now: number): boolean => {
  const c = CROSSINGS.find((q) => Math.abs(q.x - node.x) < 4 && Math.abs(q.z - node.z) < 4);
  return !!c && signal(c, c.road === 'x' ? 'z' : 'x', now) === 'green';
};
/** The crowd's form: a node id and the traffic axis; walkers go on red for that traffic, which `walkAt` agrees with. */
export function crowdSignal(id: string, axis: Axis, now: number): Signal {
  const c = CROSSINGS.find((q) => q.id === id);
  if (!c) return 'green';
  // Walkers set off on 'red' for the traffic: give them red only while their own light is green.
  if (axis === c.road) return walkAt(c, now) ? 'red' : signal(c, axis, now) === 'red' ? 'yellow' : signal(c, axis, now);
  return signal(c, axis, now);
}

const inRect = (r: Rect, x: number, z: number): boolean => x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1;

export function onRoad(x: number, z: number): boolean {
  for (const r of ROADS) {
    const [a, b] = r.points;
    const h = r.width / 2;
    if (inRect({ x0: Math.min(a.x, b.x) - h, x1: Math.max(a.x, b.x) + h, z0: Math.min(a.z, b.z) - h, z1: Math.max(a.z, b.z) + h }, x, z)) return true;
  }
  return false;
}

// ---------------------------------------------------------------- lanes, squares and stairs

export interface Lane { id: string; name: string; rect: Rect }
/** Walking ways inside the ring. A lane's rect runs front to front (its walls are the rect's long edges). */
export const LANES: readonly Lane[] = [
  { id: 'vasterlanggatan', name: 'Västerlånggatan', rect: { x0: -42.5, x1: -37.5, z0: -96.5, z1: 92.5 } },
  { id: 'prastgatan', name: 'Prästgatan', rect: { x0: -29.5, x1: -26.5, z0: -62, z1: 92.5 } },
  { id: 'osterlanggatan', name: 'Österlånggatan', rect: { x0: 42, x1: 48, z0: -96.5, z1: 92.5 } },
  { id: 'kopmangatan', name: 'Köpmangatan', rect: { x0: 22, x1: 42, z0: -12, z1: -8 } },
  // "The next lane south" of sth-cordon: left unnamed until a Stockholm reader confirms it.
  { id: 'south-lane', name: '', rect: { x0: 22, x1: 42, z0: 4, z1: 8 } },
  { id: 'kakbrinken', name: 'Kåkbrinken', rect: { x0: -37.5, x1: -22, z0: -23.5, z1: -21 } },
  { id: 'trotzig', name: 'Mårten Trotzigs gränd', rect: { x0: -37.5, x1: -29.5, z0: 61.55, z1: 62.45 } },
  { id: 'slottsbacken', name: 'Slottsbacken', rect: { x0: -29.5, x1: 42, z0: -62, z1: -58 } },
  { id: 'trangsund', name: 'Trångsund', rect: { x0: -26.5, x1: 42, z0: -40, z1: -36 } },
  { id: 'skomakargatan', name: 'Skomakargatan', rect: { x0: 4, x1: 8, z0: 8, z1: 92.5 } },
  { id: 'kindstugatan', name: 'Kindstugatan', rect: { x0: -26.5, x1: 42, z0: 34, z1: 37 } },
  { id: 'tyska-brinken', name: 'Tyska brinken', rect: { x0: -26.5, x1: 42, z0: 74, z1: 77 } },
  // Gränder down to Munkbron on the west…
  ...[-76, -44, -14, 22, 48, 80].map((z, i) => ({ id: `west-grand-${i}`, name: '', rect: { x0: -79, x1: -42.5, z0: z, z1: z + 2.5 } })),
  // …and down to Skeppsbron on the east (the one at z 20 leads to the ferry crossing).
  ...[[-72, 2.5], [-40, 3], [18.5, 3], [76, 2.5]].map(([z, w], i) => ({ id: `east-grand-${i}`, name: '', rect: { x0: 48, x1: 74, z0: z, z1: z + w } })),
];
/** Stortorget, with the strips beside the Bourse. */
export const SQUARE: Rect = { x0: -22, x1: 22, z0: -36, z1: 8 };

export interface Stair { rect: Rect; along: Axis; from: number; to: number; steps: number }
/** Mårten Trotzigs gränd: 0.9 m wide, 36 steps up from Västerlånggatan (west) to Prästgatan (east). Heights filled from `ground`. */
export const STEPS_TROTZIG: Stair = { rect: { x0: -37.5, x1: -29.5, z0: 61.55, z1: 62.45 }, along: 'x', from: -37.5, to: -29.5, steps: 36 };
/** Kåkbrinken's steps from Västerlånggatan up toward the square. */
export const STEPS_KAK: Stair = { rect: { x0: -37.5, x1: -29.5, z0: -23.5, z1: -21 }, along: 'x', from: -37.5, to: -29.5, steps: 18 };
/** The Slussen steps up the cliff from the bridge's end: a flight south, a landing, a flight west, a landing, a third flight on west onto the path. */
export const STEPS_SLUSSEN = {
  // Down the cliff's face eastward in two long flights, each on its own band of the slope, then
  // north to the foot by the bridge: always toward the town, never doubling back. Long flights,
  // under 25 degrees (9 m of rise over 20 and 21.5 m): on anything steeper the camera that
  // follows her down ends up inside the treads behind her.
  first: { rect: { x0: -14, x1: -9, z0: 130, z1: 150 }, along: 'z' as Axis, from: 130, to: 150, steps: 70, y0: 3, y1: 12 },
  landing: { x0: -14, x1: -9, z0: 150, z1: 153.5 } as Rect,
  second: { rect: { x0: -35.5, x1: -14, z0: 150, z1: 153.5 }, along: 'x' as Axis, from: -14, to: -35.5, steps: 75, y0: 12, y1: 21 },
  turn: { x0: -39.5, x1: -35.5, z0: 150, z1: 157 } as Rect,
  third: { rect: { x0: -61, x1: -39.5, z0: 153.5, z1: 157 }, along: 'x' as Axis, from: -39.5, to: -61, steps: 75, y0: 21, y1: 30 },
  top: { x0: -65, x1: -61, z0: 153.5, z1: 158 } as Rect,
} as const;

// ---------------------------------------------------------------- buildings

export interface Block { id: string; rect: Rect; kind: 'houses' | 'palace' | 'cathedral' | 'bourse' | 'church' | 'gables' | 'grand' | 'soder' | 'north' }
export const PALACE: Rect = { x0: -37.5, x1: 42, z0: -94, z1: -62 };
export const CATHEDRAL: Rect = { x0: -22, x1: 10, z0: -58, z1: -40 };
export const BOURSE: Rect = { x0: -18, x1: 18, z0: -36, z1: -30 };
/** Tyska kyrkan's tower stands in this block's south-west corner. */
export const GERMAN_CHURCH: Rect = { x0: 14, x1: 34, z0: 44, z1: 66 };

const rows = (id: string, x0: number, x1: number, cuts: readonly number[], kind: Block['kind'] = 'houses'): Block[] =>
  cuts.slice(0, -1).map((z0, i) => ({ id: `${id}-${i}`, rect: { x0, x1, z0, z1: cuts[i + 1] }, kind }));

/**
 * Every built footprint on the island, north land and Södermalm. A block's edge that meets a
 * lane, the square, a road or the quay is a front. Between two cut lists a lane runs.
 */
export const BLOCKS: readonly Block[] = [
  { id: 'palace', rect: PALACE, kind: 'palace' },
  { id: 'cathedral', rect: CATHEDRAL, kind: 'cathedral' },
  { id: 'bourse', rect: BOURSE, kind: 'bourse' },
  // West: Munkbron to Västerlånggatan, cut by the gränder.
  ...[[-95, -76], [-73.5, -44], [-41.5, -14], [-11.5, 22], [24.5, 48], [50.5, 80], [82.5, 91]].map(([z0, z1], i) => ({ id: `west-${i}`, rect: { x0: -79, x1: -42.5, z0, z1 }, kind: 'houses' as const })),
  // Between Västerlånggatan and Prästgatan, cut by Kåkbrinken and Mårten Trotzigs gränd.
  ...rows('mid-west', -37.5, -29.5, [-62, -23.5]),
  ...rows('mid-west-b', -37.5, -29.5, [-21, 61.55]),
  ...rows('mid-west-c', -37.5, -29.5, [62.45, 91]),
  // Stortorget's west side: the stepped gables.
  { id: 'gables-0', rect: { x0: -26.5, x1: -22, z0: -36, z1: -23.5 }, kind: 'gables' },
  { id: 'gables-1', rect: { x0: -26.5, x1: -22, z0: -21, z1: 8 }, kind: 'gables' },
  // North-east of the square.
  { id: 'cathedral-east', rect: { x0: 10, x1: 42, z0: -58, z1: -40 }, kind: 'houses' },
  { id: 'square-east-0', rect: { x0: 22, x1: 42, z0: -36, z1: -12 }, kind: 'houses' },
  { id: 'square-east-1', rect: { x0: 22, x1: 42, z0: -8, z1: 4 }, kind: 'houses' },
  // South of the square: Skomakargatan, Kindstugatan and Tyska brinken cut it.
  { id: 'south-0', rect: { x0: -26.5, x1: 4, z0: 8, z1: 34 }, kind: 'houses' },
  { id: 'south-1', rect: { x0: 8, x1: 42, z0: 8, z1: 34 }, kind: 'houses' },
  { id: 'south-2', rect: { x0: -26.5, x1: 4, z0: 37, z1: 74 }, kind: 'houses' },
  { id: 'south-3', rect: { x0: 8, x1: 42, z0: 37, z1: 74 }, kind: 'houses' },
  { id: 'south-4', rect: { x0: -26.5, x1: 4, z0: 77, z1: 91 }, kind: 'houses' },
  { id: 'south-5', rect: { x0: 8, x1: 42, z0: 77, z1: 91 }, kind: 'houses' },
  // East: Österlånggatan to Skeppsbron (the grand quay fronts face east).
  ...[[-95, -72], [-69.5, -40], [-37, 18.5], [21.5, 76], [78.5, 91]].map(([z0, z1], i) => ({ id: `east-${i}`, rect: { x0: 48, x1: 74, z0, z1 }, kind: 'grand' as const })),
  // Backdrop rows on the north land, either side of the park, and on Södermalm's top.
  { id: 'north-w', rect: { x0: -126, x1: -44, z0: -198, z1: -176 }, kind: 'north' },
  { id: 'north-e', rect: { x0: 48, x1: 126, z0: -198, z1: -178 }, kind: 'north' },
  { id: 'soder-top', rect: { x0: -128, x1: 8, z0: 178, z1: 190 }, kind: 'soder' },
  { id: 'soder-low-w', rect: { x0: -128, x1: -70, z0: 128, z1: 146 }, kind: 'soder' },
  { id: 'soder-low-e', rect: { x0: 86, x1: 128, z0: 128, z1: 186 }, kind: 'soder' },
];

/** The sixteen red huts: two rows facing each other across the well and the tree. `face` is the yaw their counters look along. */
export const HUTS: readonly { id: string; x: number; z: number; face: number; sells: string }[] = [
  ...[-27, -24, -21, -18, -12, -9, -6, -3].map((z, i) => ({ id: `hut-w${i}`, x: -9.1, z, face: E, sells: ['glögg', 'ljus', 'tomtar', 'halm', 'glögg', 'ost', 'korv', 'ull'][i] })),
  ...[-27, -24, -21, -18, -12, -9, -6, -3].map((z, i) => ({ id: `hut-e${i}`, x: 11.1, z, face: W, sells: ['knäck', 'ljus', 'kort', 'trä', 'pepparkakor', 'ull', 'pepparkakor', 'polkagris'][i] })),
];
/** Saga's aunt's hut is `hut-w4` (shutter at (-8, -12)); Göran's gingerbread hut is `hut-e6` (counter at (10, -6)). */
export const AUNT_HUT = 'hut-w4';
export const GORAN_HUT = 'hut-e6';
export const HUT = { width: 2.9, depth: 2.2, counter: 0.95 } as const;
export const WELL: Point = { x: 1, z: -15 };
export const TREE: Point = { x: 1, z: -24 };

// ---------------------------------------------------------------- north land, rink, Södermalm

export const NORTH_LAND: Rect = { x0: AREA.x0, x1: AREA.x1, z0: AREA.z0, z1: SHORES.north };
export const RINK: Rect = { x0: -14, x1: 14, z0: -194, z1: -142 };
/** The ice itself, a little inside the boards. */
export const ICE: Rect = { x0: -13.4, x1: 13.4, z0: -193.4, z1: -142.6 };
/** Rubber mats from the hire hut to the gate in the boards. */
export const RINK_MATS: Rect = { x0: 14, x1: 22, z0: -170, z1: -166 };
export const RINK_GATE: Point = { x: 14, z: -168 };
export const BRIDGE_NORTH: Rect = { x0: -8, x1: 8, z0: -141, z1: -105 };
export const BRIDGE_SOUTH: Rect = { x0: -20, x1: 20, z0: 102, z1: 124 };
export const SODER: Rect = { x0: AREA.x0, x1: AREA.x1, z0: SHORES.soder, z1: AREA.z1 };
/** The cliff face below the path: not walkable. */
export const CLIFF: Rect = { x0: AREA.x0, x1: 10, z0: 146, z1: 157 };
export const CLIFF_PATH: Rect = { x0: -110, x1: 10, z0: 157, z1: 176 };
/** The sledging park: 3 m at its foot (z 140), 22 at the top (z 182). */
export const SLOPE: Rect = { x0: 26, x1: 84, z0: 126, z1: 190 };
/** The street that climbs from the park's top (22) to the plateau of the cliff path (30). */
export const RAMP: Rect = { x0: 10, x1: 26, z0: 176, z1: 190 };
export const SLED_TOP: Point = { x: 50, z: 182 };
export const SLED_FOOT: Point = { x: 50, z: 140 };
const LOW_SODER = 3;
/**
 * The plateau of the cliff path. Design 3.2 says 22; at 22 the eye is level with the roofs of
 * the island's south row 70 m off and sees nothing past them, so the plateau stands at 30 and
 * the whole lit city lies below it (the sled park keeps 22 at its top; a street climbs between).
 */
export const TOP = 30;
const PARK_TOP = 22;

// ---------------------------------------------------------------- the winter boat

/** Berth on Skeppsbron, north along x 96, west along z -128, to the north quay. Polyline the boat's middle follows. */
export const BOAT_ROUTE: readonly Point[] = [{ x: 94.5, z: 20 }, { x: 96, z: 6 }, { x: 96, z: -118 }, { x: 88, z: -128 }, { x: 52, z: -128 }, { x: 40, z: -134 }, { x: 40, z: -137.6 }];
export const BOAT_LENGTH = 16;
/** Position and heading along the route, `s` metres from the berth (clamped). Heading is the bow's yaw. */
export function boatAt(s: number): Stand {
  let left = Math.max(0, s);
  for (let i = 1; i < BOAT_ROUTE.length; i++) {
    const a = BOAT_ROUTE[i - 1];
    const b = BOAT_ROUTE[i];
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    const yaw = Math.atan2(b.x - a.x, b.z - a.z);
    if (left <= len || i === BOAT_ROUTE.length - 1) {
      const t = Math.min(left / len, 1);
      return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, yaw };
    }
    left -= len;
  }
  return { ...BOAT_ROUTE[0], yaw: N };
}
export const boatRouteLength = (): number => BOAT_ROUTE.slice(1).reduce((s, p, i) => s + Math.hypot(p.x - BOAT_ROUTE[i].x, p.z - BOAT_ROUTE[i].z), 0);

// ---------------------------------------------------------------- spots

/** Every position named in design 3 (moments, activities, doors), plus what the world builder adds for them. y is not given: use `ground`. */
export const SPOTS = {
  // Doors and windows (on fronts).
  homeDoor: { x: 48.3, z: 60 },              // east front of Österlånggatan, facing west
  cellarDoor: { x: -37.3, z: 8 },            // east front of Västerlånggatan, facing west
  lussekatterWindow: { x: -42.7, z: 10 },    // west front of Västerlånggatan, facing east
  ingridDoor: { x: -26.3, z: 40 },           // east front of Prästgatan, facing west
  henrikWindow: { x: -26.3, z: 40 },         // the dark stairwell window two floors above Ingrid's door (y = ground + 6.6)
  tEntrance: { x: -26, z: 128 },
  // Stortorget.
  auntShutter: { x: -8, z: -12 },            // Saga's aunt's hut (thread of sth-day, start of sth-blue, glögg, sth-fika)
  goranCounter: { x: 10, z: -6 },            // the gingerbread hut (sth-swish)
  well: WELL,
  tree: TREE,
  squareBarrel: { x: -15, z: 2 },            // fire barrel on Stortorget
  gablesView: { x: 14, z: 0 },               // picture of the stepped gables, looking west
  // Lanes.
  cordon: { x: 34, z: -10 },                 // tape across Köpmangatan (sth-cordon)
  cordonRoof: { x: 34, z: -12 },             // the roof crew's house, north front of Köpmangatan
  southLane: { x: 32, z: 6 },                // the way round (z = 6)
  trotzigBottom: { x: -38.5, z: 62 },
  trotzigTop: { x: -28.5, z: 62 },
  // Quays and water.
  ferryBerth: { x: 90, z: 20 },
  cargoBike: { x: 86.4, z: 40 },             // the man's second box, 20 m from the berth (sth-box)
  deckhand: { x: 89.2, z: 17.5 },
  northQuay: { x: 40, z: -144 },
  boatAtNorthQuay: { x: 40, z: -139 },
  // The rink.
  hireWindow: { x: 22, z: -168 },
  hireBench: { x: 19.5, z: -171.5 },
  rinkGate: RINK_GATE,
  rinkBarrel: { x: -22, z: -150 },
  rinkEdgeBarrel: { x: -24, z: -146 },       // sth-hat
  hatLampPost: { x: -27, z: -152 },          // "the lamp-post is five points"
  kiosk: { x: 26, z: -150 },
  practice: { x: 0, z: -168 },               // Alva on the ice (sth-practice)
  // Slussen and Södermalm.
  slussenSteps: { x: -11.5, z: 130 },        // foot of the steps, by the bridge's end: the way on from sth-blue (design -60, 134)
  slip: { x: -9.6, z: 138 },                 // sth-slip, on the first flight
  cliffPath: { x: -40, z: 162 },             // spawn of sth-night
  cliffView: { x: -30, z: 159 },             // picture spot on the railing
  sledTop: SLED_TOP,
  sledFoot: SLED_FOOT,
  tramLine: { x: 0, z: -197 },
} as const;
export type SpotName = keyof typeof SPOTS;

/** Which way someone at a spot faces (yaw), where it matters. */
export const SPOT_YAW: Partial<Record<SpotName, number>> = {
  homeDoor: W, cellarDoor: W, lussekatterWindow: E, ingridDoor: W, auntShutter: E, goranCounter: W,
  ferryBerth: E, hireWindow: E, cliffPath: N, cliffView: N, sledTop: N, northQuay: S, slussenSteps: S,
};

// ---------------------------------------------------------------- ground

const clamp = (v: number, a: number, b: number): number => Math.min(Math.max(v, a), b);
const smooth = (a: number, b: number, v: number): number => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

/** The island's crown across x: lanes are flat from wall to wall, height changes happen inside blocks. */
function crown(x: number): number {
  if (x <= -79) return 1.2;
  if (x < -42.5) return lerp(1.2, 2.6, smooth(-79, -42.5, x));
  if (x <= -37.5) return 2.6;
  if (x < -29.5) return lerp(2.6, 5.5, smooth(-37.5, -29.5, x));
  if (x <= -26.5) return 5.5;
  if (x < -22) return lerp(5.5, 6.0, smooth(-26.5, -22, x));
  if (x <= 22) return 6.0;
  if (x < 42) return lerp(6.0, 4.0, (x - 22) / 20);
  if (x <= 48) return 4.0;
  if (x < 74) return lerp(4.0, 1.2, (x - 48) / 26);
  return 1.2;
}
/** How much of the crown stands at this z: none on the ring roads, all of it between z -44 and 64. */
const rise = (z: number): number => (z < -44 ? smooth(-100, -44, z) : 1 - smooth(64, 92, z));

function stairY(s: { rect: Rect; along: Axis; from: number; to: number; steps: number }, y0: number, y1: number, x: number, z: number): number {
  const v = s.along === 'x' ? x : z;
  const t = clamp((v - s.from) / (s.to - s.from), 0, 0.99999);
  return y0 + (y1 - y0) * (Math.floor(t * s.steps) + 0.5) / s.steps;
}

function island(x: number, z: number): number {
  // Stairs first: a step is level, so feet find treads.
  if (inRect(STEPS_TROTZIG.rect, x, z)) return stairY(STEPS_TROTZIG, island(-37.6, 62), island(-29.4, 62), x, z);
  if (inRect(STEPS_KAK.rect, x, z)) return stairY(STEPS_KAK, island(-37.6, -22), island(-29.4, -22), x, z);
  return 1.2 + (crown(x) - 1.2) * rise(z);
}

function soder(x: number, z: number): number {
  const sl = STEPS_SLUSSEN;
  if (inRect(sl.first.rect, x, z)) return stairY(sl.first, sl.first.y0, sl.first.y1, x, z);
  if (inRect(sl.landing, x, z)) return sl.first.y1;
  if (inRect(sl.second.rect, x, z)) return stairY(sl.second, sl.second.y0, sl.second.y1, x, z);
  if (inRect(sl.turn, x, z)) return sl.second.y1;
  if (inRect(sl.third.rect, x, z)) return stairY(sl.third, sl.third.y0, sl.third.y1, x, z);
  if (inRect(sl.top, x, z)) return TOP;
  if (x >= SLOPE.x0 && x <= SLOPE.x1) {
    // The park: an even slope with rounded foot and brow, about 25 degrees at its steepest.
    const t = clamp((z - SLED_FOOT.z) / (SLED_TOP.z - SLED_FOOT.z), 0, 1);
    const eased = t < 0.12 ? (t * t) / 0.24 : t > 0.88 ? 1 - ((1 - t) * (1 - t)) / 0.24 : 0.06 + (t - 0.12) * (0.88 / 0.76);
    return LOW_SODER + (PARK_TOP - LOW_SODER) * clamp(eased, 0, 1);
  }
  if (x > SLOPE.x1) return LOW_SODER;
  if (x >= RAMP.x0) {
    // Between the plateau and the park: the climbing street at the top, a bank below it.
    const top = lerp(TOP, PARK_TOP, smooth(RAMP.x0, RAMP.x1, x));
    if (z >= RAMP.z0) return top;
    return lerp(LOW_SODER, top, smooth(CLIFF.z0, RAMP.z0, z));
  }
  if (z < CLIFF.z0) return LOW_SODER;
  if (z >= CLIFF.z1) return TOP;
  return lerp(LOW_SODER, TOP, smooth(CLIFF.z0, CLIFF.z1, z));
}

/** Height a foot rests at. Water reads as its own level (the quay walls stop walkers before it). */
export function ground(x: number, z: number): number {
  if (inRect(BRIDGE_NORTH, x, z)) {
    const t = (z - BRIDGE_NORTH.z0) / (BRIDGE_NORTH.z1 - BRIDGE_NORTH.z0);
    return lerp(2.0, 1.2, t) + Math.sin(t * Math.PI) * 0.7;
  }
  if (inRect(BRIDGE_SOUTH, x, z)) {
    const t = (z - BRIDGE_SOUTH.z0) / (BRIDGE_SOUTH.z1 - BRIDGE_SOUTH.z0);
    return lerp(1.2, LOW_SODER, t) + Math.sin(t * Math.PI) * 0.5;
  }
  if (z <= SHORES.north) return 2.0;
  if (z >= SHORES.soder) return soder(x, z);
  if (inRect(ISLAND, x, z)) return island(x, z);
  return WATER_LEVEL - 2.5;
}

export const inWater = (x: number, z: number): boolean =>
  !inRect(BRIDGE_NORTH, x, z) && !inRect(BRIDGE_SOUTH, x, z) && z > SHORES.north && z < SHORES.soder && !inRect(ISLAND, x, z);
/** Water depth for the black water: deep everywhere except a shelf at the quay walls. */
export const depth = (x: number, z: number): number => (inWater(x, z) ? 4 : 0);
export const onIce = (x: number, z: number): boolean => inRect(ICE, x, z);
export const onLane = (x: number, z: number): boolean => LANES.some((l) => inRect(l.rect, x, z)) || inRect(SQUARE, x, z);
export const inBlock = (x: number, z: number, pad = 0): boolean =>
  BLOCKS.some((b) => x > b.rect.x0 - pad && x < b.rect.x1 + pad && z > b.rect.z0 - pad && z < b.rect.z1 + pad);
/**
 * Whether a house stands between two points on the ground: the straight line from one to the
 * other passes through the inside of a block (1.5 m in from its walls, so somebody at a corner
 * or in a doorway is never called hidden). For not drawing people nobody can see from a lane.
 */
export function behindHouses(ax: number, az: number, bx: number, bz: number): boolean {
  const dx = bx - ax;
  const dz = bz - az;
  for (const b of BLOCKS) {
    const r = b.rect;
    const x0 = r.x0 + 1.5;
    const x1 = r.x1 - 1.5;
    const z0 = r.z0 + 1.5;
    const z1 = r.z1 - 1.5;
    if (x1 <= x0 || z1 <= z0) continue;
    let t0 = 0;
    let t1 = 1;
    if (Math.abs(dx) < 1e-9) { if (ax < x0 || ax > x1) continue; } else {
      const u = (x0 - ax) / dx;
      const v = (x1 - ax) / dx;
      t0 = Math.max(t0, Math.min(u, v));
      t1 = Math.min(t1, Math.max(u, v));
    }
    if (Math.abs(dz) < 1e-9) { if (az < z0 || az > z1) continue; } else {
      const u = (z0 - az) / dz;
      const v = (z1 - az) / dz;
      t0 = Math.max(t0, Math.min(u, v));
      t1 = Math.min(t1, Math.max(u, v));
    }
    if (t1 - t0 > 1e-6) return true;
  }
  return false;
}
/** An eye this low over its own ground cannot see over the roofs (the lowest eaves stand 13 m up). */
export const belowRoofs = (x: number, y: number, z: number): boolean => y < ground(x, z) + 9;

/** Free ground for a person: land, not in a building, not over the cliff face, not on the ice. */
const onSlussenSteps = (x: number, z: number): boolean => {
  const s = STEPS_SLUSSEN;
  return [s.first.rect, s.landing, s.second.rect, s.turn, s.third.rect, s.top].some((r) => inRect(r, x, z));
};
/** The bank between the plateau and the park, below the climbing street. */
export const BANK: Rect = { x0: RAMP.x0, x1: RAMP.x1, z0: CLIFF.z0, z1: RAMP.z0 };
export const walkable = (x: number, z: number): boolean =>
  inRect(AREA, x, z) && !inWater(x, z) && !inBlock(x, z) && !((inRect(CLIFF, x, z) || inRect(BANK, x, z)) && !onSlussenSteps(x, z));

export function surface(x: number, z: number): StepSurface {
  if (onIce(x, z)) return 'ice';
  if (inRect(RINK_MATS, x, z)) return 'wood';
  if (onRoad(x, z)) return 'wet';
  if (z <= SHORES.north) return Math.abs(x) < 40 && z > -198 ? 'snow' : 'stone';
  if (z >= SHORES.soder) {
    if (inRect(SLOPE, x, z)) return 'snow';
    if (z >= CLIFF.z1) return 'gravel';
    return 'stone';
  }
  return 'stone';
}

// ---------------------------------------------------------------- stretches and the tour

const v = (x: number, y: number, z: number): Vector3 => new Vector3(x, y, z);

/** One stretch per beat. Made fresh each call: the game keeps and moves what it is handed. */
export function stretches(): Partial<Record<BeatId, Stretch>> {
  const home = SPOTS.homeDoor;
  const hut = SPOTS.auntShutter;
  const st = SPOTS.slussenSteps;
  const cliff = SPOTS.cliffPath;
  return {
    'sth-day': {
      // Just out of the door and turned up the lane, so the camera behind her stands in the lane too.
      spawn: { x: home.x - 1.7, z: home.z, yaw: N },
      view: { yaw: N, pitch: 0.1 },
      opening: { from: v(45, 10.4, 84), to: v(45.4, 6.4, 67), target: v(46.4, 5.3, 58), fov: 46 },
      exit: { prompt: STORY['sth-day'].next, at: v(hut.x, ground(hut.x, hut.z) + 1.05, hut.z), stand: { x: hut.x + 1.4, z: hut.z, yaw: W }, reach: 1.6 },
    },
    'sth-blue': {
      // In front of the hut, turned up the row toward the tree: the camera behind her is in the open.
      spawn: { x: hut.x + 1.5, z: hut.z + 0.4, yaw: N - 0.3 },
      view: { yaw: N - 0.3, pitch: 0.1 },
      opening: { from: v(16, 12.5, 6), to: v(4, 8.4, -2), target: v(-2, 7.6, -18), fov: 48 },
      // A little out from the foot of the flight: whoever sat down on the ice four metres up it
      // (sth-slip) is then more than six metres off, and her question does not shut the way on.
      exit: { prompt: STORY['sth-blue'].next, at: v(st.x, ground(st.x, st.z - 0.8) + 1.2, st.z - 0.8), stand: { x: st.x, z: st.z - 2.8, yaw: S }, reach: 2.2 },
    },
    'sth-night': {
      // On the cliff path by the head of the steps (the one obvious way down), the city below.
      spawn: { x: -56, z: cliff.z, yaw: N },
      view: { yaw: N, pitch: 0.16 },
      opening: { from: v(-84, 42, 182), to: v(-59, 32.6, 168), target: v(-10, 8, 40), fov: 50 },
      exit: { prompt: STORY['sth-night'].next, at: v(home.x, ground(home.x - 1, home.z) + 1.2, home.z), stand: { x: home.x - 1.3, z: home.z, yaw: E }, reach: 1.8 },
    },
  };
}

/** Views for bot-tour and place-check: on free ground, at every important spot. */
export const TOUR: readonly (Stand & { id: string })[] = [
  { id: 'home-lane', x: 45, z: 54, yaw: N },
  { id: 'osterlanggatan-north', x: 45, z: -30, yaw: S },
  { id: 'vasterlanggatan', x: -40, z: -4, yaw: S },
  { id: 'lussekatter', x: -40, z: 14, yaw: N },
  { id: 'trotzig-foot', x: -39.6, z: 62, yaw: E },
  { id: 'prastgatan', x: -28, z: 48, yaw: N },
  { id: 'stortorget-sw', x: -18, z: 5, yaw: N + 0.55 },
  { id: 'stortorget-tree', x: 1, z: -8, yaw: N },
  { id: 'stortorget-gables', x: 16, z: -14, yaw: W },
  { id: 'aunt-hut', x: -5.5, z: -13, yaw: W + 0.2 },
  { id: 'kopmangatan', x: 38, z: -10, yaw: W },
  // Up Slottsbacken to the cathedral's west door at the foot of its tower, the spire over it.
  { id: 'cathedral', x: 5, z: -60.2, yaw: -1.45 },
  { id: 'skeppsbron', x: 86, z: 0, yaw: N },
  { id: 'ferry-berth', x: 86.5, z: 22, yaw: E },
  { id: 'bridge-north', x: 0, z: -124, yaw: N },
  { id: 'north-quay', x: 40, z: -146, yaw: S },
  { id: 'rink', x: -20, z: -145, yaw: N + 0.6 },
  // At the hatch of the hire hut, the duckboards and the gate in the boards behind her.
  { id: 'rink-hire', x: 18.6, z: -165, yaw: 2.2 },
  { id: 'slussen-bridge', x: 0, z: 112, yaw: N },
  { id: 'steps', x: -11.5, z: 127.4, yaw: S },
  { id: 'cliff-path', x: -40, z: 160, yaw: N },
  { id: 'cliff-east', x: 0, z: 160, yaw: N - 0.4 },
  { id: 'sled-top', x: 50, z: 184, yaw: N },
];

// ---------------------------------------------------------------- the map sheet

export function stockholmMap(): MapSheet {
  const water = '#16222f';
  const land = '#2b2824';
  const built = '#3a342e';
  return sheetFrom({
    name: 'Map of Gamla stan', area: { x0: AREA.x0 - 6, x1: AREA.x1 + 6, z0: AREA.z0 - 6, z1: AREA.z1 + 6 },
    title: { text: 'Gamla stan', x: -10, z: 30 },
    washes: [
      { shape: { x0: AREA.x0, x1: AREA.x1, z0: SHORES.north, z1: SHORES.soder }, fill: water, texture: 'waves' },
      { shape: ISLAND, fill: land, edge: '#e9dfcc55', texture: 'dots' },
      { shape: NORTH_LAND, fill: land, edge: '#e9dfcc55' },
      { shape: SODER, fill: land, edge: '#e9dfcc55' },
      { shape: { x0: -60, x1: 60, z0: -198, z1: -144 }, fill: '#33382f', edge: '#e9dfcc33', texture: 'dots' },
      { shape: SLOPE, fill: '#3a3f38', edge: '#e9dfcc33', texture: 'dots' },
      { shape: CLIFF, fill: '#22201d', edge: '#e9dfcc44', texture: 'hatch' },
      ...BLOCKS.map((b) => ({ shape: b.rect, fill: built, edge: '#e9dfcc40', texture: 'hatch' as const })),
      { shape: RINK, fill: '#7d93ab', edge: '#e9dfccaa' },
      { shape: BRIDGE_NORTH, fill: '#4a453e', edge: '#e9dfcc77' },
      { shape: BRIDGE_SOUTH, fill: '#4a453e', edge: '#e9dfcc77' },
      ...LANES.map((l) => ({ shape: l.rect, fill: '#57504699' })),
      { shape: SQUARE, fill: '#6a604f', edge: '#e9dfcc66', texture: 'dots' },
    ],
    roads: ROADS,
    labels: [
      { text: 'Stortorget', x: 1, z: -33 },
      { text: 'Strömmen', x: 60, z: -122, color: '#a9c4dcb3' },
      { text: 'Kungsträdgården', x: 0, z: -138 + -60, big: true },
      { text: 'Södermalm', x: -60, z: 184 },
      { text: 'Slottet', x: 2, z: -78, big: true },
      { text: 'Storkyrkan', x: -6, z: -49, big: true },
      { text: 'Västerlånggatan', x: -40, z: 30, big: true },
      { text: 'Österlånggatan', x: 45, z: 30, big: true },
      { text: 'Prästgatan', x: -28, z: 70, big: true },
      { text: 'Monteliusvägen', x: -50, z: 168 },
    ],
    pins: [
      { text: 'Home', x: SPOTS.homeDoor.x, z: SPOTS.homeDoor.z },
      { text: 'The hut', x: SPOTS.auntShutter.x, z: SPOTS.auntShutter.z, side: 'right' },
      { text: 'Rink', x: 0, z: -168 },
      { text: 'Skate hire', x: SPOTS.hireWindow.x, z: SPOTS.hireWindow.z },
      { text: 'Boat', x: SPOTS.ferryBerth.x, z: SPOTS.ferryBerth.z, side: 'right' },
      { text: 'North quay', x: SPOTS.northQuay.x, z: SPOTS.northQuay.z },
      { text: 'Steps', x: SPOTS.slussenSteps.x, z: SPOTS.slussenSteps.z },
      { text: 'Sledging', x: SLED_TOP.x, z: 160 },
      { text: 'T', x: SPOTS.tEntrance.x, z: SPOTS.tEntrance.z },
    ],
    where: {
      roads: ROADS,
      areas: [
        { shape: ICE, phrase: 'on the ice' },
        { shape: RINK, phrase: 'at the rink' },
        { shape: SQUARE, phrase: 'on Stortorget' },
        ...LANES.filter((l) => l.name).map((l) => ({ shape: l.rect, phrase: `in ${l.name}` })),
        { shape: CLIFF_PATH, phrase: 'on the cliff path above Slussen' },
        { shape: SLOPE, phrase: 'on the sledging slope' },
        { shape: BRIDGE_NORTH, phrase: 'on the bridge to Kungsträdgården' },
        { shape: BRIDGE_SOUTH, phrase: 'on the bridge at Slussen' },
        { shape: NORTH_LAND, phrase: 'in Kungsträdgården' },
        { shape: SODER, phrase: 'on Södermalm' },
      ],
      landmarks: [
        { x: SPOTS.homeDoor.x, z: SPOTS.homeDoor.z, name: 'home', reach: 10 },
        { x: SPOTS.ferryBerth.x, z: SPOTS.ferryBerth.z, name: 'the ferry berth', reach: 16 },
        { x: -6, z: -49, name: 'Storkyrkan' },
        { x: 2, z: -78, name: 'the palace', reach: 30 },
        { x: 24, z: 55, name: 'Tyska kyrkan' },
      ],
      water: inWater, afloat: 'out on Strömmen',
      nowhere: 'in the old town',
    },
  });
}

// ---------------------------------------------------------------- the plan

export function stockholmPlan(): OpenPlan {
  return {
    id: 'stockholm', area: AREA, ground, onRoad, surface, roads: ROADS, parked: [],
    tour: TOUR, map: stockholmMap(), playerName: 'saga', playerBody: 'volunteer', stretches: stretches(),
    look: { exposure: 1.0, bloom: 0.62, vignette: 0.34, saturation: 0.04, contrast: 0.06 }, far: 760, seed: 1223, tile: 40,
  };
}
