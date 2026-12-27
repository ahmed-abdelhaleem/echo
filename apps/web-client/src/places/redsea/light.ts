import { Color, Vector3 } from 'three';
import type { OpenBuild } from '../../open/build';
import type { HourLook } from '../town-sky-dome';
import type { BeatId, Hour } from '../../play/beats';
import { Frame, rng, type Batch } from './kit';
import { ground, MAMSHA, STRETCH_LIGHT } from './plan';

/**
 * The light of each stretch, and the lamps: sodium orange in the lanes (#FFB35C), white LED
 * over the Mamsha (#EEF4FF), strings of bulbs where families walk at night.
 */
type Key = 'sea-morning' | 'sea-afternoon' | 'sea-night';
const toward = (k: Key): [number, number, number] => {
  const v = new Vector3(...STRETCH_LIGHT[k].sun).normalize();
  return [v.x, v.y, v.z];
};

export const LOOKS: Record<Key, HourLook> = {
  // Just after sunrise out of the sea: clear air, silver-blue water, pink mountains, long shadows west.
  'sea-morning': {
    zenith: 0x2f6fcc, horizon: 0xf6d9b8, glow: 0xffb878, glowStrength: 0.95,
    light: toward('sea-morning'), lightColor: 0xffc48a, lightPower: 5.6, sun: toward('sea-morning'),
    // Shade is lit by the sky and by sunlit walls and sand bouncing warm light into it: a pale, warm-grey sky term
    // and a strong sandy ground term, not the deep blue of an open sky alone (the streets read navy with that).
    sky: 0xc4c6cc, ground: 0xe6c09a, fill: 1.7, camFill: 0.42, camColor: 0xffe2c4,
    fog: 0xe8d8c6, fogDensity: 0.00035, clouds: 0.12, stars: 0, moon: 0, exposure: 1.22, town: 0, sunDisc: 1.2,
    grade: { contrast: 0.28, saturation: 0.34, warmth: 0.06, split: 0.05, exposure: 1.04 },
  },
  // Mid-afternoon in winter: the sun in the south-west, gold on the walls, a hard blue sky, turquoise water.
  'sea-afternoon': {
    zenith: 0x1f62c8, horizon: 0xb4d6f2, glow: 0xffe2b0, glowStrength: 0.8,
    light: toward('sea-afternoon'), lightColor: 0xffd9a2, lightPower: 6.2, sun: toward('sea-afternoon'),
    // As the morning: shade gets the walls' and the sand's warm bounce, so it is lighter and only a little cool.
    sky: 0xbcc4d0, ground: 0xeccca0, fill: 1.75, camFill: 0.38, camColor: 0xfff0dc,
    fog: 0xc6dcee, fogDensity: 0.0003, clouds: 0.1, stars: 0, moon: 0, exposure: 1.16, town: 0,
    grade: { contrast: 0.32, saturation: 0.38, warmth: 0.05, split: 0.03, exposure: 1.06 },
  },
  // After dark: a clear sky, a little moon over the sea, the town's own light.
  'sea-night': {
    zenith: 0x081230, horizon: 0x243e6c, glow: 0x9a7a6a, glowStrength: 0.35,
    light: toward('sea-night'), lightColor: 0x8fa6d8, lightPower: 0.42, sun: [-0.86, -0.12, 0.3],
    sky: 0x3c5490, ground: 0x2a2622, fill: 0.5, camFill: 0.3, camColor: 0xc4d0ff,
    fog: 0x182644, fogDensity: 0.0016, clouds: 0.2, stars: 0.75, moon: 0.8, exposure: 1.3, town: 0.45, milky: 0.25,
    grade: { contrast: 0.2, saturation: 0.2, split: 0.15 },
  },
};
export const SLOTS: Record<Key, Hour> = { 'sea-morning': 'golden', 'sea-afternoon': 'golden', 'sea-night': 'night' };
export const LAMPLIGHT: Record<Key, { on: number; wet: number }> = { 'sea-morning': { on: 0, wet: 0 }, 'sea-afternoon': { on: 0, wet: 0 }, 'sea-night': { on: 1.5, wet: 0 } };
export const GLOW: Record<Key, number> = { 'sea-morning': 0, 'sea-afternoon': 0, 'sea-night': 1 };
export const keyOf = (id: BeatId): Key => (id === 'sea-morning' || id === 'sea-afternoon' || id === 'sea-night' ? id : 'sea-morning');

const SODIUM = 0xffb35c;
const LED = 0xeef4ff;

/** A lamp post with its head and its light. `arm` reaches out toward `face` (yaw). */
function post(batch: Batch, b: OpenBuild, x: number, z: number, face: number, kind: 'sodium' | 'led' | 'old', h = kind === 'led' ? 7.5 : 6.2): void {
  const y = ground(x, z);
  const F = new Frame(batch, x, y, z, face);
  const pole = kind === 'old' ? 0x2a3a2a : kind === 'led' ? 0x8f979a : 0x8a8c8a;
  F.cylinder('metal', 0, 0, 0, kind === 'led' ? 0.09 : 0.07, h, pole, 6, 0.05);
  F.cylinder('metal', 0, 0, 0, 0.14, 0.5, pole, 6, 0.1);
  const reach = kind === 'led' ? 1.4 : 1.1;
  F.rod('metal', [0, h - 0.1, 0], [0, h + 0.05, reach], 0.04, pole);
  F.box('metal', 0, h + 0.02, reach + 0.15, 0.28, 0.12, 0.6, pole);
  F.box('glow', 0, h - 0.06, reach + 0.15, 0.22, 0.03, 0.5, new Color(kind === 'led' ? LED : SODIUM));
  const at = new Vector3(F.wx(0, reach + 0.15), y + h - 0.3, F.wz(0, reach + 0.15));
  b.lamps.push({ at, color: kind === 'led' ? LED : SODIUM, power: kind === 'led' ? 11 : 8, reach: kind === 'led' ? 17 : 14 });
  b.world.post('lamp-post', x, z, 0.14, h);
}

/** A string of bulbs between two points, sagging, each a small light. */
export function bulbs(batch: Batch, b: OpenBuild, a: [number, number, number], c: [number, number, number], every = 0.7, colour = 0xffc27a, lights = 3): void {
  const F = new Frame(batch, 0, 0, 0, 0);
  const len = Math.hypot(c[0] - a[0], c[2] - a[2]);
  const n = Math.max(2, Math.round(len / every));
  const sag = Math.min(0.9, len * 0.05);
  const pts: [number, number, number][] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    pts.push([a[0] + (c[0] - a[0]) * t, a[1] + (c[1] - a[1]) * t - Math.sin(t * Math.PI) * sag, a[2] + (c[2] - a[2]) * t]);
  }
  for (let i = 1; i < pts.length; i++) F.rod('metal', pts[i - 1], pts[i], 0.006, 0x222222, 3);
  const r = rng(Math.floor(a[0] * 13 + a[2] * 7));
  const tint = new Color(colour);
  batch.small(90, () => {
    for (let i = 1; i < pts.length - 1; i++) {
      const p = pts[i];
      // Coloured bulbs on some strings, warm white on most.
      const col = colour === 0 ? new Color().setHSL(r(), 0.85, 0.6) : tint;
      F.box('glow', p[0], p[1] - 0.08, p[2], 0.07, 0.1, 0.07, col, 0, 0);
    }
  });
  for (let i = 1; i <= lights; i++) {
    const p = pts[Math.round((i * pts.length) / (lights + 1))];
    b.lamps.push({ at: new Vector3(p[0], p[1] - 0.2, p[2]), color: colour === 0 ? 0xffd0a0 : colour, power: 2.2, reach: 7, glow: false });
  }
}

/** Every street lamp, the Mamsha's lights and bulbs. */
export function streetLamps(batch: Batch, b: OpenBuild): void {
  // Every post stands on the kerb line, a hand's width into the road: the pavements are a metre wide and people walk them.
  // Sharia El Souk, both sides alternating; Sharia El Madrasa; Tariq El Gabal.
  for (let x = -136, i = 0; x < 14; x += 17, i++) post(batch, b, x, i % 2 ? -117.15 : -122.85, i % 2 ? Math.PI : 0, 'sodium');
  for (let z = -112, i = 0; z < 96; z += 18, i++) post(batch, b, i % 2 ? -102.85 : -97.15, z, i % 2 ? Math.PI / 2 : -Math.PI / 2, 'sodium');
  for (let x = -144, i = 0; x < 14; x += 18, i++) post(batch, b, x, i % 2 ? 96.65 : 103.35, i % 2 ? 0 : Math.PI, 'sodium');
  // El Balad's lanes: old wall lamps on brackets.
  for (const z of [-63, -43, -20]) for (let x = -88; x < 10; x += 16) post(batch, b, x, z + 3, Math.PI, 'old', 4.4);
  // The corniche: sodium on the town side, white LED over the Mamsha.
  for (let z = -166, i = 0; z < 178; z += 20, i++) post(batch, b, 16.15, z, Math.PI / 2, 'sodium', 7);
  for (let z = -160; z < 178; z += 16) post(batch, b, MAMSHA.x1 - 0.6, z, -Math.PI / 2, 'led');
  // Strings of bulbs over the Mamsha by the juice stand and the sea wall, where families walk.
  for (let z = 104; z < 168; z += 8) bulbs(batch, b, [MAMSHA.x1 - 0.6, ground(29, z) + 4.6, z], [MAMSHA.x1 - 0.6, ground(29, z + 8) + 4.6, z + 8], 0.6, 0);
  for (let z = 106; z < 166; z += 12) bulbs(batch, b, [MAMSHA.x1 - 0.6, ground(29, z) + 4.4, z], [16, ground(16, z) + 5.2, z + 6], 0.7, 0xffc27a, 2);
  // The quay: floodlights on tall poles.
  for (const z of [-92, -64, -36, -14]) post(batch, b, 58.6, z, Math.PI / 2, 'led', 8.5);
  // The beach: a few tall LED poles at the top of the sand.
  for (const z of [70, 110, 150, 180]) post(batch, b, 33, z, Math.PI / 2, 'led', 9);
  // Warm bulbs strung between the parasols near the dive hut and the juice stand, where families stay after dark.
  for (const [x0, z0, x1, z1] of [[38, 64, 54, 66], [54, 66, 58, 80], [38, 78, 54, 80], [40, 96, 60, 98], [40, 112, 58, 114], [36, 124, 50, 122]] as const) {
    bulbs(batch, b, [x0, ground(x0, z0) + 2.7, z0], [x1, ground(x1, z1) + 2.7, z1], 0.55, 0xffc27a, 2);
    for (const [x, z] of [[x0, z0], [x1, z1]]) { const F = new Frame(batch, x, ground(x, z), z, 0); F.cylinder('wood', 0, -0.3, 0, 0.05, 3.1, 0x8a6a48, 5); b.world.post('bulb-pole', x, z, 0.08, 2.8); }
  }
  // The boatyard: a floodlight on a pole over the slip, lamps on the wall.
  post(batch, b, 72, 4, Math.PI / 2 + 0.6, 'sodium', 7);
  for (const [x, z] of [[31, 10], [31, 34], [60, 43.4]] as const) {
    const F = new Frame(batch, 0, 0, 0, 0);
    const y = ground(x, z);
    F.box('glow', x + (x < 40 ? 0.15 : 0), y + 2.9, z - (x > 40 ? 0.15 : 0), 0.2, 0.24, 0.2, new Color(1, 0.78, 0.48), 0, 0);
    b.lamps.push({ at: new Vector3(x + (x < 40 ? 0.6 : 0), y + 2.8, z - (x > 40 ? 0.6 : 0)), color: 0xffb870, power: 5, reach: 10 });
  }
}
