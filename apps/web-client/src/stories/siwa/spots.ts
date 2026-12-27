import { BASINS, PEOPLE, POOLS, SLUICES, SPOTS } from '../../places/siwa/plan';

/**
 * Every position the people's stories and things to do of Siwa use. The named places and
 * people come from the place's plan (`src/places/siwa/plan.ts`); what is only the stories'
 * own (which way a hand reaches, where a box waits, the stand in front of somebody) is
 * worked out from them here, so moving a spot in the plan moves the story with it.
 * Metres, +X east, +Z south, yaw 0 faces +Z.
 */

export interface Spot { readonly x: number; readonly z: number }
export interface Facing extends Spot { readonly yaw: number }

const N = Math.PI;
const E = Math.PI / 2;
const W = -Math.PI / 2;

/** Heights of the things hands work at, metres over the ground they stand on. */
export const HEIGHT = { counter: SPOTS.dateCounterTop, trestle: 0.96, wall: 1.1, bench: 0.45, shelf: 1.05, bed: 1.0 } as const;

/** `siwa-dates`: the date shop opens west onto the square; its counter runs north-south along x 20. */
export const DATES = {
  counter: { ...SPOTS.dateCounter, length: 2.4, depth: 0.55 },
  /** Where the box is put down: on the customer's half of the counter. */
  box: { x: SPOTS.dateCounter.x - 0.06, z: SPOTS.dateCounter.z + 0.05 },
  /** The shelf behind Mansour, inside the shop, where the last box waits. */
  shelf: { x: SPOTS.dateCounter.x + 1.95, z: SPOTS.dateCounter.z - 0.6, yaw: W },
  mansour: PEOPLE.mansour,
  dina: PEOPLE.dina,
  abdelrahman: PEOPLE.abdelrahman,
  omar: SPOTS.dateCustomer,
  /** Where each would stand to take the box over the counter. */
  dinaTakes: { x: SPOTS.dateCustomer.x + 0.05, z: SPOTS.dateCounter.z - 0.6 },
  abdelTakes: { x: SPOTS.dateCustomer.x + 0.05, z: SPOTS.dateCounter.z + 0.62 },
  /** Out of the square afterwards: west and east along Market Road's north walk. */
  dinaAway: { x: -22, z: -3.9 },
  abdelAway: { x: 44, z: -3.9 },
} as const;

/** `siwa-tea`: the bench outside the barber's, facing south; the tray on the bench at his left. */
export const TEA = {
  bench: SPOTS.barberBench,
  /** Seated at the bench's east end, so the tray beside him is at his left hand. */
  suleiman: { x: SPOTS.teaTray.x - 0.62, z: PEOPLE.suleiman.z, yaw: PEOPLE.suleiman.yaw },
  tray: SPOTS.teaTray,
  /** Where somebody stands to take a glass from his hand. */
  take: { x: SPOTS.teaTray.x - 0.62, z: PEOPLE.suleiman.z + 1.05, yaw: N },
} as const;

/** `siwa-words`: the garden trestle. Geddi and Yahya work on its south side, facing north. */
export const WORDS = {
  trestle: { ...SPOTS.trestle, length: 2.4, depth: 0.7 },
  /** Close up to the trestle's south edge (the plan stands them a step back), so their hands work on its top. */
  geddi: { ...PEOPLE.geddi, z: SPOTS.trestle.z + 0.7 },
  yahya: { ...PEOPLE.yahya, z: SPOTS.trestle.z + 0.7 },
  /** Where the rope is made fast: a post at the trestle's west end. */
  post: { x: SPOTS.trestle.x - 1.5, z: SPOTS.trestle.z + 0.2 },
  omar: { x: SPOTS.trestle.x + 0.4, z: SPOTS.trestle.z - 0.95, yaw: 0 },
} as const;

/** `siwa-apology`: Hagg Idris behind his garden wall on the channel bank; Abu Bakr at his gate. */
export const APOLOGY = {
  /** The wall runs east-west at this z; Idris's garden is south of it, the bank north. */
  wall: { x: SPOTS.idrisWall.x, z: SPOTS.idrisWall.z, height: 1.1, length: 9, thick: 0.4 },
  idris: PEOPLE.idris,
  /** Where the basket waits on the wall's top while he sorts it. */
  basket: { x: SPOTS.idrisWall.x + 0.55, z: SPOTS.idrisWall.z },
  /** Up against the wall to hold the basket over it. */
  offer: { x: SPOTS.idrisWall.x + 0.4, z: SPOTS.idrisWall.z + 0.5, yaw: N },
  /** His way out of his garden: through the gap in its east fence (x 97.6, z 47.6-51.6) onto the garden track. */
  round: [{ x: 93, z: 49.6 }, { x: 99.4, z: 49.6 }] as readonly Spot[],
  /** Where he waits while the way is talked over: on the bank, out of everyone's path. */
  between: { x: (SPOTS.idrisWall.x + SPOTS.abuBakrGate.x) / 2, z: (SPOTS.idrisWall.z + SPOTS.abuBakrGate.z) / 2 },
  omar: { x: SPOTS.channelBank.x, z: SPOTS.idrisWall.z - 0.85, yaw: 0 },
  gate: SPOTS.abuBakrGate,
  abuBakr: PEOPLE.abuBakr,
  /** Standing before him across the gateway. */
  before: { x: PEOPLE.abuBakr.x - 0.95, z: PEOPLE.abuBakr.z, yaw: E },
  /** His gate's palm-trunk posts, in his garden's west wall (the place draws them). */
  posts: [{ x: 103.6, z: SPOTS.abuBakrGate.z - 0.85 }, { x: 103.6, z: SPOTS.abuBakrGate.z + 0.85 }] as readonly Spot[],
  /** Inside his garden, where he takes the basket. */
  inside: { x: PEOPLE.abuBakr.x + 4.5, z: PEOPLE.abuBakr.z - 1.5, yaw: E },
} as const;

/** `siwa-sign` and floating: the salt works. The third pool is being cut today. */
export const SALT = {
  second: POOLS.second,
  third: POOLS.third,
  level: POOLS.level,
  board: SPOTS.thirdPoolBoard,
  friend: PEOPLE.friend,
  floater: PEOPLE.floater,
  /** Where they go instead: the second pool, her friend on its south edge. */
  floater2: { x: -101, z: 117, yaw: 0.5 },
  friend2: { x: -98, z: POOLS.second.z1 + 1.4, yaw: N },
  /** At the cut itself: up to the third pool's south rim, so the saw's blade bites the crust at the water's edge. */
  saleh: { ...PEOPLE.saleh, z: POOLS.third.z1 + 0.75 },
  /** The far end of the cut, where he starts instead. */
  salehFar: { x: POOLS.third.x0 + 3, z: POOLS.third.z1 + 0.75, yaw: N },
  omar: { x: PEOPLE.friend.x + 1.6, z: PEOPLE.friend.z + 0.4, yaw: W },
} as const;

/** `siwa-cart`: Hamza waits at the Market Road kerb, facing west toward his own corner. */
export const CART = {
  /** Beside his cart's wheel on the kerb side, clear of the cart (the plan's spot is on its axle). */
  hamza: { ...PEOPLE.hamza, z: SPOTS.hamzaCart.z + 1.15 },
  /** The donkey stands ahead of the cart, both facing west along the kerb. */
  donkey: { x: SPOTS.hamzaCart.x - 1.9, z: SPOTS.hamzaCart.z, yaw: W },
  corner: SPOTS.hamzaCorner,
  /** After the fare: up his own street, north off the corner. */
  home: { x: SPOTS.hamzaCorner.x + 2, z: -30 },
} as const;

/** `siwa-stay`, pouring tea, lying back: the camp in the dunes. */
export const CAMP = {
  fire: SPOTS.campFire,
  car: SPOTS.toyotaNight,
  /** The pick-up's tailgate, where the blanket is folded, at hand height. */
  bed: { x: SPOTS.toyotaNight.x - 2.45, z: SPOTS.toyotaNight.z },
  jonas: PEOPLE.jonas,
  leila: PEOPLE.leila,
  /** North of the fire, back to the car: out of the wind and the smoke. */
  lee: SPOTS.campLee,
  /**
   * The pot on a stone at the fire's edge, my tray of glasses beside it on the sand, and where one sits to pour:
   * north-east of the fire, on the side Omar comes back to it from the car, so the tea is the first thing to hand.
   */
  pot: { x: SPOTS.campFire.x + 0.7, z: SPOTS.campFire.z - 0.6 },
  tray: { x: SPOTS.campFire.x + 1.02, z: SPOTS.campFire.z - 0.42 },
  pourer: { x: SPOTS.campFire.x + 1.2, z: SPOTS.campFire.z - 1.05, yaw: -0.55 },
  /** The palm log north of the fire, as the place lays it: a bench, its top 0.42 m. */
  log: { x: SPOTS.campLee.x, z: SPOTS.campFire.z - 2.0, yaw: 0, top: 0.42 },
  /** Lying back to look up: by the camp, and on the big dune's pad. */
  lie: [{ x: SPOTS.campFire.x + 6.6, z: SPOTS.campFire.z + 4.6, yaw: 0.6 }, { x: SPOTS.dunePad.x, z: SPOTS.dunePad.z, yaw: SPOTS.dunePad.yaw }] as readonly Facing[],
} as const;

/** Things to do round town and the gardens. */
export const DO = {
  /** The sluice and three more boards along the garden ditch; each lets water into the basin south of it. */
  boards: SLUICES,
  basins: BASINS,
  donkey: SPOTS.donkeyGarden,
  fortress: { foot: SPOTS.shaliFoot, top: SPOTS.shaliTop },
  /** Picture spots: fortress top, Fatnas islet, the spring, the big dune's pad. */
  pictures: [
    // Small enough that a bench, the spring's rim or the Toyota's door beside them is still offered first.
    { id: 'fortress', x: SPOTS.shaliTop.x + 1, z: SPOTS.shaliTop.z + 3, r: 4.5, yaw: SPOTS.shaliTop.yaw },
    { id: 'fatnas', x: SPOTS.fatnasView.x, z: SPOTS.fatnasView.z, r: 5, yaw: SPOTS.fatnasView.yaw },
    { id: 'spring', x: SPOTS.springEdge.x, z: SPOTS.springEdge.z, r: 4, yaw: SPOTS.springEdge.yaw },
    // The pad's north brink, over the oasis: the Toyota stands on the rest of the pad.
    { id: 'dune', x: SPOTS.dunePad.x, z: SPOTS.dunePad.z - 4, r: 4, yaw: SPOTS.dunePad.yaw },
  ],
  duneGate: SPOTS.duneGate,
  home: SPOTS.homeDoor,
  gardenGate: SPOTS.gardenGate,
  pools: POOLS,
} as const;

export { N, E, W };
