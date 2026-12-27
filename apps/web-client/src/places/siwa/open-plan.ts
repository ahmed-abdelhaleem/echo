import type { OpenPlan } from '../../open/build';
import type { Point, Road } from '../../open/types';
import { sheetFrom, type MapFrame } from '../../ui/map-sheet';
import {
  AREA, BLOCKS, LAKE, MAP_AREA, PARKED, POOL_LIST, ROADS, SHALI, SPOTS, SPRING, STRETCHES, TOUR, TRACKS, ground, inLake, onRoad, shoreX, surface,
} from './plan';

/** Dirt tracks drawn on the chart, under their own names. */
const TRACK_ROADS: readonly Road[] = [
  { id: 'garden-track', name: 'Garden Track', kind: 'coast', points: [...TRACKS.garden.points], width: TRACKS.garden.width, pavement: 0 },
  { id: 'causeway', name: 'the causeway', kind: 'coast', points: [...TRACKS.causeway.points], width: TRACKS.causeway.width, pavement: 0 },
  { id: 'pools-track', name: '', kind: 'coast', points: [...TRACKS.pools.points], width: TRACKS.pools.width, pavement: 0 },
  { id: 'desert-road', name: '', kind: 'coast', points: [...TRACKS.north.points], width: TRACKS.north.width, pavement: 0 },
  { id: 'dune-track', name: '', kind: 'coast', points: [...TRACKS.dunes.points], width: TRACKS.dunes.width, pavement: 0 },
];

const lakeOutline = (): Point[] => {
  const pts: Point[] = [{ x: MAP_AREA.x0, z: MAP_AREA.z0 }];
  for (let z = MAP_AREA.z0; z <= 104; z += 8) pts.push({ x: shoreX(z), z });
  pts.push({ x: -118, z: 112 }, { x: -122, z: 150 }, { x: MAP_AREA.x0, z: 160 });
  return pts;
};
const circle = (x: number, z: number, r: number, n = 18): Point[] => Array.from({ length: n }, (_, i) => ({ x: x + Math.cos((i / n) * Math.PI * 2) * r, z: z + Math.sin((i / n) * Math.PI * 2) * r }));

export const SHEET = sheetFrom({
  name: 'Map of Siwa',
  area: MAP_AREA,
  title: { text: 'SIWA', x: 150, z: -150 },
  washes: [
    { shape: { x0: MAP_AREA.x0, x1: MAP_AREA.x1, z0: 126, z1: MAP_AREA.z1 }, fill: '#5a4630', edge: '#e9dfcc33', texture: 'dots' },
    { shape: lakeOutline(), fill: '#2c4250', edge: '#e9dfcc66', texture: 'waves' },
    { shape: circle(LAKE.fatnas.x, LAKE.fatnas.z, LAKE.fatnas.r), fill: '#3c4a2c', edge: '#e9dfcc55' },
    { shape: BLOCKS.saltWorks, fill: '#d8d4c8', edge: '#e9dfcc88' },
    ...POOL_LIST.map((r) => ({ shape: r, fill: '#2a8f98', edge: '#e9dfcc88' })),
    { shape: BLOCKS.groveWest, fill: '#33402a', edge: '#e9dfcc22' },
    { shape: BLOCKS.groveSouthWest, fill: '#33402a', edge: '#e9dfcc22' },
    { shape: BLOCKS.groveEast, fill: '#33402a', edge: '#e9dfcc22' },
    { shape: BLOCKS.idrisGarden, fill: '#3b4a2c', edge: '#e9dfcc44' },
    { shape: BLOCKS.garden, fill: '#3b4a2c', edge: '#e9dfcc55' },
    { shape: circle(SPRING.x, SPRING.z, SPRING.r), fill: '#2f7f86', edge: '#e9dfcc88' },
    { shape: circle(SHALI.centre.x, SHALI.centre.z, SHALI.radius, 24), fill: '#6b5a45', edge: '#e9dfcc77', texture: 'hatch' },
    { shape: BLOCKS.square, fill: '#7a6a55', edge: '#e9dfcc66', texture: 'dots' },
    { shape: BLOCKS.townNorth, fill: '#4b4036', texture: 'hatch' },
    { shape: BLOCKS.townWest, fill: '#4b4036', texture: 'hatch' },
    { shape: BLOCKS.townEast, fill: '#4b4036', texture: 'hatch' },
    { shape: BLOCKS.townSouth, fill: '#4b4036', texture: 'hatch' },
    { shape: BLOCKS.house, fill: '#9a7f5c', edge: '#e9dfcc' },
  ],
  roads: [...ROADS, ...TRACK_ROADS],
  labels: [
    { text: 'Shali', x: SHALI.centre.x, z: SHALI.centre.z, big: true },
    { text: 'Salt lake', x: -160, z: -40, color: '#a9c4dc', big: true },
    { text: 'Fatnas', x: LAKE.fatnas.x, z: LAKE.fatnas.z + 22 },
    { text: 'Great Sand Sea', x: 0, z: 186, big: true },
    { text: 'gardens', x: 127, z: 60 },
    { text: 'salt pools', x: -98, z: 144 },
  ],
  pins: [
    { text: 'home', x: SPOTS.homeDoor.x, z: SPOTS.homeDoor.z },
    { text: 'market', x: 4, z: -26 },
    { text: 'date shop', x: SPOTS.dateCounter.x, z: SPOTS.dateCounter.z, side: 'right' },
    { text: 'spring', x: SPRING.x, z: SPRING.z },
    { text: 'garden gate', x: SPOTS.gardenGate.x, z: SPOTS.gardenGate.z, side: 'right' },
    { text: 'camp', x: SPOTS.campFire.x, z: SPOTS.campFire.z },
    { text: 'big dune', x: SPOTS.dunePad.x, z: SPOTS.dunePad.z },
    { text: 'top of Shali', x: SHALI.terrace.x, z: SHALI.terrace.z, side: 'right' },
  ],
  where: {
    roads: ROADS,
    areas: [
      { shape: { x0: SHALI.terrace.x - 7, x1: SHALI.terrace.x + 7, z0: SHALI.terrace.z - 7, z1: SHALI.terrace.z + 7 }, phrase: 'on top of Shali' },
      { shape: BLOCKS.square, phrase: 'in the market square' },
      { shape: BLOCKS.yard, phrase: 'in the yard at home' },
      { shape: BLOCKS.house, phrase: 'at home' },
      { shape: BLOCKS.saltWorks, phrase: 'at the salt pools' },
      { shape: { x0: LAKE.fatnas.x - LAKE.fatnas.r, x1: LAKE.fatnas.x + LAKE.fatnas.r, z0: LAKE.fatnas.z - LAKE.fatnas.r, z1: LAKE.fatnas.z + LAKE.fatnas.r }, phrase: 'on Fatnas' },
      { shape: { x0: -140, x1: -63, z0: 27, z1: 33 }, phrase: 'on the causeway' },
      { shape: BLOCKS.geddiGarden, phrase: "in Grandfather's garden" },
      { shape: BLOCKS.abuBakrGarden, phrase: "in Abu Bakr's garden" },
      { shape: BLOCKS.idrisGarden, phrase: "by Hagg Idris's garden" },
      { shape: { x0: SPRING.x - 14, x1: SPRING.x + 14, z0: SPRING.z - 14, z1: SPRING.z + 14 }, phrase: 'at the spring' },
      { shape: { x0: SPOTS.campFire.x - 14, x1: SPOTS.campFire.x + 14, z0: SPOTS.campFire.z - 14, z1: SPOTS.campFire.z + 14 }, phrase: 'at the camp' },
      { shape: { x0: SPOTS.dunePad.x - 10, x1: SPOTS.dunePad.x + 10, z0: SPOTS.dunePad.z - 10, z1: SPOTS.dunePad.z + 10 }, phrase: 'on top of the big dune' },
      { shape: { x0: 97, x1: 103, z0: 3, z1: 128 }, phrase: 'on Garden Track' },
      { shape: BLOCKS.dunes, phrase: 'in the dunes' },
      { shape: { x0: SHALI.centre.x - SHALI.radius, x1: SHALI.centre.x + SHALI.radius, z0: SHALI.centre.z - SHALI.radius, z1: SHALI.centre.z + SHALI.radius }, phrase: 'on the path up Shali' },
      { shape: BLOCKS.groveWest, phrase: 'among the palms' },
      { shape: BLOCKS.groveSouthWest, phrase: 'among the palms' },
      { shape: BLOCKS.groveEast, phrase: 'among the palms' },
    ],
    landmarks: [
      { x: SPOTS.matruhSign.x, z: SPOTS.matruhSign.z, name: 'the Matruh road sign' },
      { x: SPOTS.dateCounter.x, z: SPOTS.dateCounter.z, name: 'the date shop', reach: 12 },
      { x: SPOTS.barberBench.x, z: SPOTS.barberBench.z, name: "the barber's", reach: 10 },
    ],
    water: (x, z) => inLake(x, z),
    afloat: 'in the salt lake',
    nowhere: 'on the edge of the oasis',
  },
  extra: (ctx: CanvasRenderingContext2D, f: MapFrame) => {
    // The path up Shali as a dotted line.
    ctx.save();
    ctx.setLineDash([3, 3]);
    ctx.strokeStyle = '#e9dfccaa';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(f.x(SHALI.pathFoot.x), f.y(SHALI.pathFoot.z));
    ctx.lineTo(f.x(SHALI.terrace.x), f.y(SHALI.terrace.z));
    ctx.stroke();
    ctx.restore();
  },
});

export const SIWA_PLAN: OpenPlan = {
  id: 'siwa', area: AREA, ground, onRoad, surface, roads: ROADS, parked: PARKED, tour: TOUR, map: SHEET,
  playerName: 'omar', playerBody: 'teen', stretches: STRETCHES,
  look: { exposure: 1.25, bloom: 0.45, vignette: 0.32 }, far: 900, seed: 2203, tile: 48,
};
