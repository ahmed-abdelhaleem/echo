import type { Point } from '../../open/types';
import {
  BOAT_ROUTE, HUT, HUTS, ICE, RINK, RINK_GATE, RINK_MATS, SPOTS, SPOT_YAW, STEPS_SLUSSEN, ground as planGround,
} from '../../places/stockholm/plan';

/**
 * Where Gamla stan's moments and things to do happen. Every position comes from the place's
 * plan (`src/places/stockholm/plan.ts`, design 3.2 to the metre); this file only names them
 * for the stories and adds the few that are the stories' own (where a person stands beside a
 * door, a counter or a step). Conventions as the design's: metres, +X east, +Z south, yaw 0
 * faces +Z (south), forward (sin yaw, cos yaw).
 */

export type Spot = Point & { yaw: number };

const S = 0;
const E = Math.PI / 2;
const W = -Math.PI / 2;
const N = Math.PI;

const hut = (id: string): { x: number; z: number; face: number } => HUTS.find((h) => h.id === id)!;

/** The design's fixed points, with the way someone at each faces. */
export const DESIGN = {
  home: { ...SPOTS.homeDoor, yaw: SPOT_YAW.homeDoor ?? W },
  /** Västerlånggatan's east front is at x -37.5; the cellar door faces west, into the lane. */
  cellar: { ...SPOTS.cellarDoor, yaw: SPOT_YAW.cellarDoor ?? W },
  /** The aunt's hut: its shutter and counter, which look east across the market. */
  hut: { ...SPOTS.auntShutter, face: hut('hut-w4').face },
  /** Göran's gingerbread hut, across the market from her aunt's: its counter looks west. */
  goran: { ...SPOTS.goranCounter, face: hut('hut-e6').face },
  /** Köpmangatan z = -10, 4 m wide (fronts at z -12 and -8), from x 22 to 42. */
  cordon: SPOTS.cordon,
  cordonRoof: SPOTS.cordonRoof,
  southLane: SPOTS.southLane,
  /** The lussekatter window on Västerlånggatan's west front, facing east. */
  buns: { ...SPOTS.lussekatterWindow, yaw: SPOT_YAW.lussekatterWindow ?? E },
  ferry: SPOTS.ferryBerth,
  cargoBike: SPOTS.cargoBike,
  deckhand: SPOTS.deckhand,
  northQuay: SPOTS.northQuay,
  boatNorth: SPOTS.boatAtNorthQuay,
  steps: SPOTS.slussenSteps,
  slip: SPOTS.slip,
  hat: SPOTS.rinkEdgeBarrel,
  hatPost: SPOTS.hatLampPost,
  rinkBarrel: SPOTS.rinkBarrel,
  squareBarrel: SPOTS.squareBarrel,
  practice: SPOTS.practice,
  kiosk: SPOTS.kiosk,
  gate: RINK_GATE,
  hire: SPOTS.hireWindow,
  hireBench: SPOTS.hireBench,
  /** Prästgatan's east front is at x -26.5; Ingrid's door faces west. */
  ingrid: { ...SPOTS.ingridDoor, yaw: SPOT_YAW.ingridDoor ?? W },
  /** Henrik's dark stairwell window, two floors above her door. */
  henrik: { ...SPOTS.henrikWindow, up: 6.6 },
  sledTop: SPOTS.sledTop,
  sledFoot: SPOTS.sledFoot,
  cliff: SPOTS.cliffPath,
} as const;

/**
 * The way the winter boat really goes: the plan's route (`BOAT_ROUTE`), but out along x 101
 * instead of x 96 down Skeppsbron, where the plan's line ran its 4.4 m beam through the three
 * moored archipelago boats (at z -20, -50 and -80) and the camera on deck through their hulls.
 * Same berth, same turn into the north quay, same ends.
 */
const ROUTE: readonly Point[] = [
  BOAT_ROUTE[0], { x: 96, z: 8 }, { x: 101, z: -2 }, { x: 101, z: -114 }, { x: 90, z: -128 },
  ...BOAT_ROUTE.slice(BOAT_ROUTE.length - 3),
];
/** Position and heading along the boat's way, `s` metres from the berth (clamped). Heading is the bow's yaw. */
export function boatAt(s: number): Spot {
  let left = Math.max(0, s);
  for (let i = 1; i < ROUTE.length; i++) {
    const a = ROUTE[i - 1];
    const b = ROUTE[i];
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    const yaw = Math.atan2(b.x - a.x, b.z - a.z);
    if (left <= len || i === ROUTE.length - 1) {
      const t = Math.min(left / len, 1);
      return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, yaw };
    }
    left -= len;
  }
  return { x: ROUTE[0].x, z: ROUTE[0].z, yaw: Math.PI };
}
export const boatRouteLength = (): number => ROUTE.slice(1).reduce((s, p, i) => s + Math.hypot(p.x - ROUTE[i].x, p.z - ROUTE[i].z), 0);

export { HUT, HUTS, ICE, RINK, RINK_MATS, STEPS_SLUSSEN, planGround };

/** The counters of every hut: where a cup goes back (design 3.4), each with the way a customer faces it. */
export const COUNTERS: readonly Spot[] = HUTS.map((h) => ({ x: h.x + Math.sin(h.face) * (HUT.depth / 2), z: h.z + Math.cos(h.face) * (HUT.depth / 2), yaw: h.face + Math.PI }));

/** The fire barrels: the rink's and Stortorget's. */
export const BARRELS: readonly Point[] = [SPOTS.rinkBarrel, SPOTS.squareBarrel];

/**
 * Snow-capped walls and railings at hand height (design 3.4), each with the way to face it
 * and the height of the snow on its top: the quay railing on Slottskajen, the bridge's
 * parapets, the cliff path's railing, the railing along Skeppsbron.
 */
export const SNOW_TOPS: readonly (Spot & { top: number })[] = [
  { x: -7.2, z: -112, yaw: W, top: 1.05 }, { x: 7.2, z: -126, yaw: E, top: 1.05 },
  { x: -30, z: -104.6, yaw: N, top: 1.0 }, { x: 28, z: -104.6, yaw: N, top: 1.0 },
  { x: -70, z: 157.3, yaw: N, top: 1.05 }, { x: -24, z: 157.3, yaw: N, top: 1.05 },
  // Clear of the Skeppsbron lamp post at (87.05, -36), which she stood in when the cap was beside it.
  { x: 87.7, z: -39.5, yaw: E, top: 1.0 },
];

/** Lamp-posts that ring when a snowball hits them: the rink's corners, the quay, the cliff path, and the one in sth-hat. */
export const POSTS: readonly Point[] = [
  SPOTS.hatLampPost, { x: -15, z: -141 }, { x: 15, z: -141 }, { x: 0, z: -103.5 }, { x: -50, z: 157.6 }, { x: -14, z: 157.6 },
];

/** Where a picture asks to be taken (design 3.4): the cliff path, the gables, the boat in the ice, the rink. */
export const VIEWS = [
  // Small rings, each clear of every counter, bench, railing cap and berth: the picture's prompt
  // hangs straight ahead of her wherever she stands inside one, and would otherwise be offered
  // in place of the bag on Göran's counter or the step aboard.
  { id: 'cliff', x: SPOTS.cliffView.x, z: SPOTS.cliffView.z + 0.6, r: 4.5, yaw: N },
  { id: 'gables', x: 16, z: 3.5, r: 4, yaw: W },
  { id: 'boat', x: 31, z: SPOTS.northQuay.z - 0.6, r: 4, yaw: S - 0.5 },
  { id: 'rink', x: RINK.x1 + 3, z: -146, r: 4.5, yaw: -2.4 },
] as const;

/** Inside the ice, for skating companions. */
export const onIce = (x: number, z: number): boolean => x > ICE.x0 && x < ICE.x1 && z > ICE.z0 && z < ICE.z1;
