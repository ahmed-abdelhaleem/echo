import type { CrowdApi } from '../../places/place';
import { graphFrom } from '../../drive/lanes';
import { traffic, type Traffic } from '../../drive/traffic';
import type { OpenBuild } from '../../open/build';
import { ground, PARKED, PLAN, TRAFFIC_COUNT } from './plan';

/**
 * One traffic ring of about 700 m with no lights: El Corniche, Tariq El Gabal, Sharia El Madrasa,
 * Sharia El Souk; white microbuses, pick-ups and a few saloons; 6 / 6 / 4 by stretch.
 */
export function buildTraffic(b: OpenBuild, crowd: Pick<CrowdApi, 'carsForPeople'> | null): Promise<Traffic> {
  const n = (id: string, x: number, z: number): { id: string; x: number; z: number; lights: boolean } => ({ id, x, z, lights: false });
  const graph = graphFrom({
    nodes: [n('cn', 20, -120), n('cs', 20, 100), n('mn', -100, -120), n('ms', -100, 100), n('cn-end', 20, -168), n('cs-end', 20, 178), n('souk-w', -138, -120), n('gabal-w', -148, 100)],
    edges: [
      { id: 'corniche', a: 'cn', b: 'cs', points: [{ x: 20, z: -120 }, { x: 20, z: 100 }], top: 11 },
      { id: 'gabal', a: 'cs', b: 'ms', points: [{ x: 20, z: 100 }, { x: -100, z: 100 }], top: 10 },
      { id: 'madrasa', a: 'ms', b: 'mn', points: [{ x: -100, z: 100 }, { x: -100, z: -120 }], top: 9 },
      { id: 'souk', a: 'mn', b: 'cn', points: [{ x: -100, z: -120 }, { x: 20, z: -120 }], top: 8 },
      { id: 'corniche-n', a: 'cn', b: 'cn-end', points: [{ x: 20, z: -120 }, { x: 20, z: -168 }], top: 9, minor: true },
      { id: 'corniche-s', a: 'cs', b: 'cs-end', points: [{ x: 20, z: 100 }, { x: 20, z: 178 }], top: 9, minor: true },
      { id: 'souk-w', a: 'mn', b: 'souk-w', points: [{ x: -100, z: -120 }, { x: -138, z: -120 }], top: 7, minor: true },
      { id: 'gabal-w', a: 'ms', b: 'gabal-w', points: [{ x: -100, z: 100 }, { x: -148, z: 100 }], top: 8, minor: true },
    ],
    ring: ['corniche', 'gabal', 'madrasa', 'souk'],
  });
  const beats = ['sea-morning', 'sea-afternoon', 'sea-night'] as const;
  return traffic(b, {
    graph,
    parked: PARKED.filter((p) => p.kind).map((p) => ({ ...p, colour: p.kind === 'microbus' ? 0xf2f2ee : undefined })),
    ground,
    byBeat: Object.fromEntries(beats.map((id, i) => [id, { cars: TRAFFIC_COUNT[id], ring: 2, seed: 31 + i, lights: id === 'sea-night' }])),
    kinds: ['microbus', 'cruiser', 'microbus', 'saloon', 'cruiser', 'old', 'microbus', 'hatch'],
    colours: [0xf2f2ee, 0xf2f2ee, 0xe8e6df, 0x2c5f8f, 0x9aa3ab, 0xf2f2ee, 0x7a1f22, 0xc9c2b2, 0x1e4a5e],
    crowd, player: PLAN.playerBody ?? PLAN.playerName,
  });
}
