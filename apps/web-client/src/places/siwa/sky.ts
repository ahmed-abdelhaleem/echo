import type { OpenBuild } from '../../open/build';
import { sky, type SkyOptions } from '../town-sky';
import type { HourLook } from '../town-sky-dome';
import type { Sky } from '../town-build';
import { AREA, SUN } from './plan';

type Key = 'siwa-morning' | 'siwa-afternoon' | 'siwa-night';

/**
 * Siwa's three lights (design 2.1, egypt.md B3). Morning: a low warm sun ten degrees up in the
 * east-south-east floods the square, Shali honey and apricot under a clear deep blue sky, long
 * crisp shadows whose shade is blue but bright; the air is clean (mist only on the spring and the
 * lake, which are their own). Afternoon, the best hour: a gold sun nine degrees up in the
 * west-south-west, Shali and the dunes apricot, long palm shadows. Night: a quarter moon high in
 * the south-west, cool and dim but enough to read walls, palms and dunes by, the Milky Way above,
 * and the town's own warm lamps; a lower fill so pale sand never turns into a lamp-lit sheet.
 */
export const LOOKS: Record<Key, HourLook> = {
  'siwa-morning': {
    zenith: 0x1d5cc4, horizon: 0xc9dcec, glow: 0xffe2b0, glowStrength: 0.9,
    light: [...SUN['siwa-morning']] as [number, number, number], lightColor: 0xffcf96, lightPower: 6.6, sun: [...SUN['siwa-morning']] as [number, number, number],
    sky: 0x9ec0f0, ground: 0xe0bb86, fill: 0.92, camFill: 0.3, camColor: 0xffe6c4,
    fog: 0xd2dfea, fogDensity: 0.0007, clouds: 0.06, stars: 0, moon: 0, exposure: 1.32, town: 0, sunDisc: 0.9,
    grade: { contrast: 0.38, saturation: 0.4, warmth: 0.07, split: 0.14, exposure: 1.05 },
  },
  'siwa-afternoon': {
    zenith: 0x2358b0, horizon: 0xf0c897, glow: 0xffa457, glowStrength: 1.25,
    light: [...SUN['siwa-afternoon']] as [number, number, number], lightColor: 0xffb46a, lightPower: 6.4, sun: [...SUN['siwa-afternoon']] as [number, number, number],
    sky: 0x94b6e8, ground: 0xd9a46c, fill: 0.9, camFill: 0.38, camColor: 0xffd8b0,
    fog: 0xe8cba6, fogDensity: 0.0009, clouds: 0.1, stars: 0, moon: 0, exposure: 1.3, town: 0, sunDisc: 1.4,
    grade: { contrast: 0.38, saturation: 0.45, warmth: 0.15, split: 0.28, exposure: 1.05 },
  },
  'siwa-night': {
    zenith: 0x030a1e, horizon: 0x16243e, glow: 0x8ea4d0, glowStrength: 0.3,
    light: [...SUN['siwa-night']] as [number, number, number], lightColor: 0xa0b6e6, lightPower: 1.3, sun: [0.3, -0.55, 0.78],
    sky: 0x34497c, ground: 0x241f1a, fill: 0.46, camFill: 0.22, camColor: 0xb8c6ee,
    fog: 0x0c1424, fogDensity: 0.0018, clouds: 0, stars: 1, moon: 1, exposure: 1.45, town: 0.2, milky: 0.8,
    grade: { contrast: 0.12, saturation: 0.18, warmth: 0, split: 0.22, exposure: 1.08 },
  },
};

export function siwaSky(b: OpenBuild): Sky<Key> {
  const o: SkyOptions<Key> = {
    looks: LOOKS,
    lamplight: { 'siwa-morning': { on: 0, wet: 0 }, 'siwa-afternoon': { on: 0, wet: 0 }, 'siwa-night': { on: 1.1, wet: 0 } },
    glow: { 'siwa-morning': 0, 'siwa-afternoon': 0, 'siwa-night': 0.9 },
    slot: { 'siwa-morning': 'golden', 'siwa-afternoon': 'golden', 'siwa-night': 'late' },
    area: { x0: AREA.x0 - 20, x1: AREA.x1 + 20, z0: AREA.z0 - 20, z1: AREA.z1 + 20 },
    eye: [40, 30, 20],
    shadowReach: 60,
  };
  return sky(b, o);
}
