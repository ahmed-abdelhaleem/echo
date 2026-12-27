import { BLOCKS, REEF, SEA_WALL, SPOTS as P } from '../../places/redsea/plan';

/**
 * Where Marsa Sadaf's stories happen. Every point the world builder's plan names is taken from
 * `places/redsea/plan.ts` (`P`); what the plan does not name (where a second person stands, a
 * chair, a moored boat) is placed here beside a plan point, never in a lane or a blocker.
 * Heights are never written here: they come from the place's ground, except the counters and
 * sills the plan gives. Metres, +X east, +Z south, yaw 0 faces +Z.
 */
const E = Math.PI / 2;
const W = -Math.PI / 2;
const N = Math.PI;
const S = 0;
const y = (s: { y?: number }, fallback: number): number => s.y ?? fallback;

export const SPOTS = {
  // ---- the day's thread
  home: { x: P.homeDoor.x, z: P.homeDoor.z, yaw: N },
  bakery: { x: P.bakeryWindow.x, z: P.bakeryWindow.z, yaw: N },
  /** The baker just inside his window; the sill at the plan's counter height. */
  baker: { x: P.bakeryWindow.x, z: P.bakeryWindow.z + 0.55, yaw: N },
  sill: { x: P.bakeryCounterY.x, z: P.bakeryCounterY.z, y: y(P.bakeryCounterY, 2.95) },
  boatyardGate: { x: P.boatyardGate.x, z: P.boatyardGate.z, yaw: E },
  /** The trestles by the hull: the plank lies along z, Baba works it from the west side facing east. */
  trestle: { x: P.trestle.x, z: P.trestle.z, top: y(P.trestle, 2.3), length: 3.2, yaw: E },
  baba: { x: P.baba.x, z: P.baba.z, yaw: E },
  nail: { x: P.planeNail.x, z: P.planeNail.z, yaw: E },
  hull: { x: P.hull.x, z: P.hull.z, yaw: E },
  karim: { x: P.karimArrives.x, z: P.karimArrives.z, yaw: E },
  /** Where Karim stops to talk, the far side of the plank from Baba. */
  karimTalk: { x: P.trestle.x + 1.4, z: P.trestle.z - 1.6, yaw: W - 0.5 },
  terrace: { x: P.ahwaTerraceEdge.x, z: P.ahwaTerraceEdge.z, yaw: N },
  /**
   * Baba's chair on the terrace, in the clear lane between the place's two blocks of tables
   * (places/redsea/landmarks.ts ahwa(): rows at z -48.6/-46.2 and -55.2 and nearer the wall),
   * facing the terrace's edge so he sees her call.
   */
  babaTable: { x: 43.5, z: -52.6, yaw: 0 },

  // ---- 1. sea-wind: the slip at the quay
  slip: { x: P.slip.x, z: P.slip.z },
  /** The small boat on the slip, bow out to the basin (east); its stern at hip height to someone at the slip's head. */
  skiff: { x: 60.4, z: P.slip.z, yaw: E },
  /** Sayed at the stern, his right hand on the transom (the plan's spot is where he waits at the slip's head). */
  sayed: { x: 57.65, z: P.slip.z - 0.38, yaw: E },
  fathy: { x: P.fathyDeck.x, z: P.fathyDeck.z, yaw: W },
  /** Fathy's boat along the quay edge, bow north. */
  gaberMorning: { x: P.gaberCrateMorning.x, z: P.gaberCrateMorning.z, yaw: E },
  sayedCrate: { x: P.sayedCrate.x, z: P.sayedCrate.z, yaw: E },
  ring: { x: P.slipRing.x, z: P.slipRing.z },

  // ---- 3. sea-photo
  bollard: { x: P.bollard.x, z: P.bollard.z },
  gaber: { x: P.gaberCrate.x, z: P.gaberCrate.z, yaw: E },
  visitor: { x: P.visitor.x, z: P.visitor.z, yaw: P.visitor.yaw ?? N },
  /** The moored hulls the visitor turns to instead. */
  hulls: { x: 64, z: -20 },

  // ---- 4. sea-tea: the covered souk lane, Ramzy's front facing the lane
  shop: { x: P.ramzyShop.x, z: P.ramzyShop.z, yaw: N },
  ramzy: { x: P.ramzyShop.x, z: P.ramzyShop.z - 0.45, yaw: N },
  ledge: { x: P.ramzyLedge.x, z: P.ramzyLedge.z, y: y(P.ramzyLedge, 2.95) },
  laneWest: { x: P.laneWest.x + 2, z: P.laneWest.z },
  laneEast: { x: P.laneEast.x - 2, z: P.laneEast.z },
  lane: BLOCKS.soukLane,

  // ---- 5. sea-turtle
  adam: { x: P.turtleSpot.x, z: P.turtleSpot.z, yaw: W },
  nour: { x: P.nour.x, z: P.nour.z, yaw: E },
  float: { x: P.markerFloat.x, z: P.markerFloat.z },
  clam: { x: P.clam.x, z: P.clam.z },
  chair: { x: P.lifeguardChair.x, z: P.lifeguardChair.z, yaw: E },

  // ---- 6. sea-sandal
  sandal: { x: P.sandal.x, z: P.sandal.z, yaw: 0.6 },
  post: { x: P.shadePost.x, z: P.shadePost.z, nail: 1.35 },

  // ---- 7. sea-shift: on the sea wall facing the hotel gate across the corniche
  mina: { x: P.seaWall.x + 0.1, z: P.seaWall.z - 0.45, yaw: W },
  mahmoud: { x: P.seaWall.x + 0.1, z: P.seaWall.z + 0.45, yaw: W },
  free: { x: P.seaWall.x + 0.1, z: P.seaWall.z + 1.5, yaw: W },
  wallTop: SEA_WALL.top,
  gate: { x: P.hotelGate.x, z: P.hotelGate.z },

  // ---- 8. sea-bracelets, the juice stand and the sweet-potato cart
  juice: { x: P.juiceStand.x, z: P.juiceStand.z, yaw: W },
  /**
   * The counter runs along the stand's south front (places/redsea/beach.ts builds it facing the
   * Mamsha, its stone top 1.05 m up at z0 - 0.1): the customer stands south of it facing north,
   * the seller just inside it facing south. Glasses stand on it either side of the middle.
   */
  counter: { x: P.juiceCounter.x, z: BLOCKS.juiceStand.z0 - 0.1, y: y(P.juiceCounter, 3.0) + 0.05 },
  customer: { x: P.juiceCounter.x, z: BLOCKS.juiceStand.z0 - 0.75, yaw: 0 },
  juiceMan: { x: P.juiceCounter.x, z: BLOCKS.juiceStand.z0 + 0.5, yaw: Math.PI },
  seif: { x: 25.6, z: 128.4, yaw: S },
  cart: { x: P.batataCart.x, z: P.batataCart.z },
  cartMan: { x: P.batataCart.x + 0.95, z: P.batataCart.z + 0.5, yaw: W },
  knotWall: { x: P.knotWall.x, z: P.knotWall.z, yaw: E },

  // ---- things to do
  hut: { x: P.diveHut.x, z: P.diveHut.z },
  maskBox: { x: P.hutMaskBox.x, z: P.hutMaskBox.z, top: 0.95, yaw: E },
  hutBench: { x: P.hutBench.x, z: P.hutBench.z, yaw: W },
  salma: { x: P.hutBench.x + 0.2, z: P.hutBench.z + 0.9, yaw: W },
  pitch: { x: P.pitch.x, z: P.pitch.z },
  kite: { x: P.kite.x, z: P.kite.z },
  kiteChild: { x: P.kite.x + 2.6, z: P.kite.z + 2.2, yaw: N },
  crest: REEF.crest,
  buoys: REEF.buoys,
  views: [
    { id: 'light', x: P.moleLightView.x, z: P.moleLightView.z, r: 6, yaw: P.moleLightView.yaw ?? 0 },
    { id: 'hull', x: P.hullView.x, z: P.hullView.z, r: 5, yaw: P.hullView.yaw ?? 0 },
    { id: 'lookout', x: P.lookout.x, z: P.lookout.z, r: 6, yaw: P.lookout.yaw ?? 0 },
    { id: 'mosque', x: P.mosqueFromQuay.x, z: P.mosqueFromQuay.z, r: 6, yaw: P.mosqueFromQuay.yaw ?? 0 },
  ],
} as const;

export const YAW = { E, W, N, S };
