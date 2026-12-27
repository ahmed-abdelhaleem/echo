import type { OpenBuild } from '../../open/build';
import type { Sky } from '../town-build';
import { sky } from '../town-sky';
import type { HourLook } from '../town-sky-dome';
import type { Hour } from '../../play/beats';
import { AREA } from './plan';

export type StretchId = 'sth-day' | 'sth-blue' | 'sth-night';

/**
 * The light of the shortest day (design 3.1; colours from stockholm.md 1).
 *
 * Low Sun: 11:40, the sun 7 degrees up due south, gold-pink on ridges and water, the lanes in
 * blue sky-light. Blue Hour: 14:55, the sun just under the south-west, zenith #1F3560, a salmon
 * horizon, lamps coming on, the first snow. Snow Light: 17:30, night under low cloud lit warm
 * by the city, steady snow. Pale snow washes out under a strong night fill, so the fill is low.
 */
export const LOOKS: Record<StretchId, HourLook> = {
  'sth-day': {
    zenith: 0x4f78b4, horizon: 0xf1c7a4, glow: 0xffb27a, glowStrength: 1.25,
    light: [0.03, 0.12, 0.99], lightColor: 0xffc18e, lightPower: 4.4, sun: [0.03, 0.12, 0.99],
    sky: 0x9cb6e2, ground: 0x7a7468, fill: 1.25, camFill: 0.45, camColor: 0xffe6d0,
    fog: 0xc2c9d6, fogDensity: 0.0021, clouds: 0.34, stars: 0, moon: 0, exposure: 1.3, town: 0, sunDisc: 1.3,
    // Shade all day in the lanes: give the lime colours back and keep gold on what the sun does reach.
    grade: { contrast: 0.24, saturation: 0.34, split: 0.28 },
  },
  'sth-blue': {
    // Blue all round, salmon only low in the south-west where the sun went: the whole town
    // stands in blue air, so every lit window reads warm against it.
    zenith: 0x1f3560, horizon: 0x7d86b4, glow: 0xf79a6c, glowStrength: 1.7,
    // The one shadowing light is the bright western sky, high and soft.
    light: [-0.45, 0.62, 0.64], lightColor: 0x7f9be0, lightPower: 1.0, sun: [-0.62, -0.035, 0.78],
    sky: 0x4265b4, ground: 0x30344a, fill: 1.3, camFill: 0.3, camColor: 0xc9d4ff,
    fog: 0x5670a8, fogDensity: 0.0046, clouds: 0.38, stars: 0.12, moon: 0, exposure: 1.42, town: 0.3,
    grade: { contrast: 0.18, saturation: 0.22, split: 0.3 },
  },
  'sth-night': {
    // Night under low snow cloud: deep blue, the cloud only faintly warmed by the town.
    zenith: 0x070c1e, horizon: 0x1c2748, glow: 0x6a6a90, glowStrength: 0.35,
    light: [0.3, 0.8, -0.5], lightColor: 0x7f95d0, lightPower: 0.7, sun: [0.2, -0.6, -0.7],
    sky: 0x2f4380, ground: 0x1e2030, fill: 0.95, camFill: 0.3, camColor: 0xc4cff5,
    fog: 0x1a2340, fogDensity: 0.0048, clouds: 0.85, stars: 0, moon: 0, exposure: 1.6, town: 0.4,
    grade: { contrast: 0.2, saturation: 0.25, split: 0.35 },
  },
};

export const SLOT: Record<StretchId, Hour> = { 'sth-day': 'golden', 'sth-blue': 'night', 'sth-night': 'late' };

export function stockholmSky(b: OpenBuild): Sky<StretchId> {
  return sky(b, {
    looks: LOOKS,
    lamplight: { 'sth-day': { on: 0.0, wet: 0.35 }, 'sth-blue': { on: 1.0, wet: 0.55 }, 'sth-night': { on: 1.25, wet: 0.6 } },
    glow: { 'sth-day': 0, 'sth-blue': 0.75, 'sth-night': 1 },
    slot: SLOT,
    area: AREA,
    eye: [0, 30, 0],
    shadowReach: 50,
  });
}
