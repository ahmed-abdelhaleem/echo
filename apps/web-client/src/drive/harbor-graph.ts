import { signalAt } from '../places/town-lights';
import { centreLine, JUNCTIONS, ROADS } from '../places/town-plan';
import { graphFrom, OPEN_SPEED, TOWN_SPEED, type Graph, type GraphSpec } from './lanes';

/**
 * Harbor's streets as its traffic uses them. The only file in src/drive that knows Harbor.
 * West Mill Lane and Orchard Hill end nowhere, so cars stay off them.
 */
const node = (id: string, x: number, z: number): GraphSpec['nodes'][number] => ({ id, x, z, lights: JUNCTIONS.some((j) => j.lights && j.x === x && j.z === z) });
const J1 = node('quay-west', -60, 48);
const J2 = node('quay-east', 60, 48);
const HW = node('high-west', -60, 4);
const HE = node('high-east', 60, 4);
const at = (n: { x: number; z: number }): { x: number; z: number } => ({ x: n.x, z: n.z });

export const HARBOR_GRAPH: GraphSpec = {
  nodes: [J1, J2, HW, HE],
  edges: [
    { id: 'quay', a: J1.id, b: J2.id, points: [at(J1), at(J2)], top: TOWN_SPEED },
    {
      id: 'coast', a: J2.id, b: J1.id, points: [at(J2), ...centreLine(ROADS.find((r) => r.id === 'coast')!), at(J1)], top: OPEN_SPEED,
      // The coast road is slower again where it runs through the town.
      limit: (x, z) => (Math.abs(x) < 103 && z > 40 ? TOWN_SPEED : undefined),
    },
    { id: 'west', a: J1.id, b: HW.id, points: [at(J1), at(HW)], top: TOWN_SPEED },
    { id: 'east', a: J2.id, b: HE.id, points: [at(J2), at(HE)], top: TOWN_SPEED },
    { id: 'high', a: HW.id, b: HE.id, points: [at(HW), at(HE)], top: TOWN_SPEED, minor: true },
    { id: 'mill', a: HW.id, b: HE.id, points: [at(HW), { x: -60, z: -42 }, { x: 60, z: -42 }, at(HE)], top: TOWN_SPEED },
  ],
  // Round the coast and back along the quay.
  ring: ['coast', 'quay'],
  signal: signalAt,
};

export const buildGraph = (): Graph => graphFrom(HARBOR_GRAPH);
