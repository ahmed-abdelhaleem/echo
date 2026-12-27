import type { BicycleOptions } from '../drive/bicycle';
import type { PlayerCarOptions } from '../drive/car';
import { CAR_COLOURS, TRAFFIC_KINDS } from '../drive/car-model';
import { buildGraph } from '../drive/harbor-graph';
import type { WatchPlan } from '../drive/road-watch';
import type { TrafficPlan } from '../drive/traffic';
import type { Stand } from '../open/types';
import type { Beat, BeatId, Hour } from '../play/beats';
import { HARBOR_SHEET } from '../ui/map';
import type { CrowdApi, OpenPlace } from './place';
import { avoid, carsForPeople, keepClear, keepOutOfCrowd, peopleNear, townspeople } from './town-life';
import { signalAt } from './town-lights';
import { CROSSINGS, groundAt, JUNCTIONS, onRoad, PARKED, PIER, PIER_HEAD, ROADS, shoreDistance, SPOTS, surfaceAt, TOWN } from './town-plan';
import { HOURS } from './town-sky-dome';
import type { SkyOptions } from './town-sky';

/**
 * Harbor as the shared engine is told about it: every value the sky, the driving code and
 * the tools used to read from Harbor's modules directly, in one place. The numbers are the
 * ones Harbor always had.
 */
export { HARBOR_SHEET };

/** Noor's colour: a faded teal. */
export const NOOR_COLOUR = 0x3b6a78;

/**
 * Where the bike waits: in a rack on the pavement a few steps west of Noor's door, facing
 * west, far enough off the wall to ride straight out past the bike leaning there (-34.6).
 */
export const BIKE_RACK: Stand = { x: -31.5, z: -1.3, yaw: -Math.PI / 2 };

/** The sky by hour. Harbor's lights are the three hours themselves. */
export const HARBOR_SKY: SkyOptions<Hour> = {
  looks: HOURS,
  lamplight: { golden: { on: 0, wet: 0 }, night: { on: 1.35, wet: 0.45 }, late: { on: 1.3, wet: 0.7 } },
  glow: { golden: 0, night: 1, late: 0.85 },
  slot: { golden: 'golden', night: 'night', late: 'late' },
  area: { x0: TOWN.x0 - 10, x1: TOWN.x1 + 10, z0: TOWN.z0 - 10, z1: TOWN.z1 + 40 },
  // From above the middle of town.
  eye: [0, 24, 30],
};

/** The town as wheels feel it. Cars stay off the pier, whatever people may do. */
const DRIVE = { ground: groundAt, onRoad, surface: surfaceAt, shore: shoreDistance, pier: [PIER, PIER_HEAD] };

/** What is noticed about Noor's driving: the two junctions with lights, and speed in the built-up town. */
export const HARBOR_WATCH: WatchPlan = {
  junctions: JUNCTIONS,
  signalAt,
  inTown: (x, z) => x > -103 && x < 103 && z > -68 && z < 62.4,
};

export const HARBOR_DRIVE: { car: PlayerCarOptions; bike: BicycleOptions } = {
  // A small old car parked on High Street.
  car: { ...DRIVE, id: 'noor-car', name: 'noor', colour: NOOR_COLOUR, kind: 'old', watch: HARBOR_WATCH },
  bike: { ...DRIVE, id: 'noor-bike', name: 'noor' },
};

/** How many cars are out at each hour. */
export const ON_THE_ROAD: Record<Hour, number> = { golden: 6, night: 3, late: 1 };
/**
 * Besides those, at every hour, cars that only go round the coast ring (Quay Road and the
 * Coast Road), so out of town one passes about every 30-60 s. Evenly spaced, one way round, so the gaps between them stay even.
 */
export const ON_THE_COAST = 2;

/** The town's three stretches by the hour they are lit for. */
const BEAT_OF: Record<Hour, BeatId> = { golden: 'afternoon', night: 'evening', late: 'late' };
/**
 * Harbor's roads, sky and people go by the hour alone, whatever beat asks: this is the
 * stretch of the town that stands for a beat's hour, for the tables keyed by beat id.
 */
export const harborBeat = (beat: Beat): Beat => ({ ...beat, id: BEAT_OF[beat.hour ?? 'golden'] });

export const HARBOR_TRAFFIC: TrafficPlan = {
  graph: buildGraph(),
  // Every place but the first, which is Noor's.
  parked: PARKED.slice(1),
  ground: groundAt,
  byBeat: {
    afternoon: { cars: ON_THE_ROAD.golden, ring: ON_THE_COAST, seed: 7, lights: false },
    evening: { cars: ON_THE_ROAD.night, ring: ON_THE_COAST, seed: 19, lights: true },
    late: { cars: ON_THE_ROAD.late, ring: ON_THE_COAST, seed: 23, lights: true },
  },
  kinds: TRAFFIC_KINDS,
  colours: CAR_COLOURS,
  crowd: { carsForPeople },
  player: 'noor',
};

/** The town's people behind the interface every open place offers. The working is town-life's. */
export const HARBOR_CROWD: CrowdApi = {
  peopleNear, keepClear, reserve: keepOutOfCrowd, avoid, carsForPeople, census: townspeople,
};

const LANDMARKS = ['home', 'bookshop', 'bakery', 'fountain', 'piano', 'bandstand', 'pond', 'pierFoot', 'pierHead', 'harborStreet', 'lighthouse', 'fuel', 'orchard'] as const;
const zebra = CROSSINGS.find((c) => c.id === 'high-mid')!;
/**
 * What each view of the tour looks at and from which way; the tools find the stand on free
 * ground about six metres back. The same views, in the same order, that tools/bot-tour always took.
 */
const TOUR_AT: readonly (Stand & { id: string })[] = [
  ...LANDMARKS.map((id) => ({ id, ...SPOTS[id] })),
  { id: 'zebra', x: zebra.x, z: zebra.z, yaw: Math.PI / 2 },
  { id: 'westStreet', x: -60, z: -8, yaw: 0 },
  // The stalls seen from the quay side: from the square the fountain stood in the way.
  { id: 'stalls', x: SPOTS.stalls.x, z: SPOTS.stalls.z + 2, yaw: Math.PI },
];
export const HARBOR_TOUR: readonly (Stand & { id: string; at: true })[] = TOUR_AT.map((s) => ({ ...s, at: true }));

/** Everything of the open descriptor that is known before the town is built; `town.ts` adds `dispose`. */
export const HARBOR_OPEN: Omit<OpenPlace, 'dispose'> = {
  ground: groundAt, onRoad, roads: ROADS, parked: PARKED, map: HARBOR_SHEET, crowd: HARBOR_CROWD, tour: HARBOR_TOUR,
};
