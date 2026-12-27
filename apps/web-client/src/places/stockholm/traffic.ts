import { graphFrom } from '../../drive/lanes';
import { traffic, type Traffic } from '../../drive/traffic';
import type { OpenBuild } from '../../open/build';
import type { CrowdApi } from '../place';
import { CROSSINGS, ground, signal, stockholmPlan } from './plan';

/**
 * The ring road round the island (design 3.2): Skeppsbron, Slussen, Munkbron, Slottskajen,
 * 720 m, one way clockwise like the real one, with lights at the two crossings. Taxis, a few
 * estates, a van and the red city bus, and no car inside the ring: the lanes are for walking.
 */
export function buildTraffic(b: OpenBuild, crowd: Pick<CrowdApi, 'carsForPeople'> | null): Promise<Traffic> {
  const plan = stockholmPlan();
  const nw = { id: 'nw', x: -84, z: -100, lights: false };
  const ne = { id: 'ne', x: 80, z: -100, lights: false };
  const se = { id: 'se', x: 80, z: 96, lights: false };
  const sw = { id: 'sw', x: -84, z: 96, lights: false };
  const lights = CROSSINGS.map((c) => ({ id: c.id, x: c.x, z: c.z, lights: true }));
  const ferry = lights.find((n) => n.id === 'ferry-crossing')!;
  const slussen = lights.find((n) => n.id === 'slussen-crossing')!;
  const graph = graphFrom({
    nodes: [nw, ne, se, sw, ...lights],
    edges: [
      { id: 'slottskajen', a: 'nw', b: 'ne', points: [{ x: -84, z: -100 }, { x: 80, z: -100 }], top: 10 },
      { id: 'skeppsbron-n', a: 'ne', b: 'ferry-crossing', points: [{ x: 80, z: -100 }, { x: ferry.x, z: ferry.z }], top: 11 },
      { id: 'skeppsbron-s', a: 'ferry-crossing', b: 'se', points: [{ x: ferry.x, z: ferry.z }, { x: 80, z: 96 }], top: 11 },
      { id: 'slussen-e', a: 'se', b: 'slussen-crossing', points: [{ x: 80, z: 96 }, { x: slussen.x, z: slussen.z }], top: 10 },
      { id: 'slussen-w', a: 'slussen-crossing', b: 'sw', points: [{ x: slussen.x, z: slussen.z }, { x: -84, z: 96 }], top: 10 },
      { id: 'munkbron', a: 'sw', b: 'nw', points: [{ x: -84, z: 96 }, { x: -84, z: -100 }], top: 9 },
    ],
    ring: ['slottskajen', 'skeppsbron-n', 'skeppsbron-s', 'slussen-e', 'slussen-w', 'munkbron'],
    signal,
  });
  return traffic(b, {
    graph,
    parked: [],
    ground,
    byBeat: {
      'sth-day': { cars: 5, ring: 3, seed: 41, lights: true },
      'sth-blue': { cars: 6, ring: 3, seed: 42, lights: true },
      'sth-night': { cars: 4, ring: 2, seed: 43, lights: true },
    },
    kinds: ['estate', 'saloon', 'bus', 'estate', 'hatch', 'saloon', 'van'],
    // Black taxis, white and silver estates, the red city bus with its lit windows, a dark green Volvo.
    colours: [0x15171a, 0xe9e9e6, 0xb8262a, 0x9aa3ab, 0x15171a, 0x2f4a3b, 0x23395a],
    crowd, player: plan.playerBody ?? plan.playerName,
  });
}
