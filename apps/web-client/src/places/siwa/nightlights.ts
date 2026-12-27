import { SphereGeometry, Vector3 } from 'three';
import type { OpenBuild } from '../../open/build';
import type { ShopFront } from './houses';
import type { Mason } from './mason';
import type { Palette } from './materials';
import { BLOCKS, SHALI, SPOTS, ground, shaliMass, shaliPath } from './plan';

/**
 * Siwa after dark, away from the camp (design 2.1, night): the town is not black. Every open shop
 * has a bare bulb over its front, strings of bulbs hang across the market square, the date shop's
 * counter is lit, a lantern burns here and there up the path to Shali, and the old fortress is lit
 * softly from below by hidden lamps round its foot, as it is in reality. All of it is the lamp
 * system's (lit by day: never; the bulbs are `p.lit`, dark until the sky says night).
 */
export function nightLights(b: OpenBuild, p: Palette, m: Mason, shops: readonly ShopFront[]): void {
  // The mason takes each geometry it is given (and moves it), so every bulb is its own.
  const bulb = (): SphereGeometry => new SphereGeometry(0.06, 6, 4);
  const lamp = (x: number, y: number, z: number, color: number, power: number, reach: number, glow = true): void => {
    b.lamps.push({ at: new Vector3(x, y, z), color, power, reach, glow });
  };

  // ---- a bare bulb on a bracket over every shop front that is open
  for (const s of shops) {
    if (s.kind === 'closed') continue;
    const fx = Math.sin(s.yaw);
    const fz = Math.cos(s.yaw);
    const x = s.x + fx * 0.45;
    const z = s.z + fz * 0.45;
    const y = ground(s.x, s.z) + 2.75;
    m.log(p.metal, 0x2e2c29, new Vector3(s.x, y + 0.1, s.z), new Vector3(x, y + 0.1, z), 0.012, 3, { cast: false });
    m.put(p.lit, bulb(), 0xfff0d0, x, y, z, 0, { cast: false });
    lamp(x, y - 0.1, z, 0xffc080, 4.2, 8);
  }

  // ---- the date shop: a strip light under its awning while people are about
  const dc = SPOTS.dateCounter;
  m.box(p.lit, 0xfff4e0, dc.x + 0.6, 2.55, dc.z, 0.06, 0.04, 2.6, 0, { cast: false });
  lamp(dc.x + 0.2, 2.4, dc.z, 0xfff0d8, 5, 9);

  // ---- strings of bulbs across the market square, from the house fronts to the palm bed
  const sq = BLOCKS.square;
  const palm = { x: 1.8, z: -27.8 };
  const strings: [number, number, number, number][] = [
    [sq.x0 + 0.4, -20, palm.x, palm.z], [sq.x1 - 0.4, -20, palm.x, palm.z],
    [sq.x0 + 0.4, -36, palm.x, palm.z], [sq.x1 - 0.4, -36, palm.x, palm.z],
    [-6, sq.z0 + 0.4, palm.x, palm.z], [10, sq.z0 + 0.4, palm.x, palm.z],
  ];
  const COLOURS = [0xffd08a, 0xffb870, 0xfff0c8, 0xffc890];
  let k = 0;
  for (const [ax, az, bx, bz] of strings) {
    const len = Math.hypot(bx - ax, bz - az);
    const n = Math.max(2, Math.round(len / 1.3));
    const hA = 4.6;
    const hB = 5.4;
    let prev: Vector3 | null = null;
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const x = ax + (bx - ax) * t;
      const z = az + (bz - az) * t;
      // A sagging wire between the two ends.
      const y = hA + (hB - hA) * t - Math.sin(Math.PI * t) * 0.9;
      const at = new Vector3(x, y, z);
      if (prev) m.log(p.metal, 0x222018, prev, at, 0.008, 3, { cast: false });
      prev = at;
      if (i === 0 || i === n) continue;
      const c = COLOURS[k++ % COLOURS.length];
      m.put(p.lit, bulb(), c, x, y - 0.08, z, 0, { cast: false });
      // Each bulb glows; every fourth also lights the ground under it.
      lamp(x, y - 0.1, z, c, i % 4 === 2 ? 2.6 : 0.6, i % 4 === 2 ? 9 : 1.2);
    }
  }

  // ---- lanterns up the path to Shali, on the wall side
  for (let i = 1; i <= 4; i++) {
    const t = i / 6;
    const x = SHALI.pathFoot.x + (SHALI.terrace.x - SHALI.pathFoot.x) * t;
    const z = SHALI.pathFoot.z + (SHALI.terrace.z - SHALI.pathFoot.z) * t;
    // Off the path's line to whichever side climbs: the lantern hangs on the rock there.
    const side = shaliMass(x + 1.8, z) > shaliMass(x - 1.8, z) ? 1 : -1;
    const lx = x + side * (SHALI.pathWidth / 2 + 0.35);
    if (shaliPath(lx, z).off < SHALI.pathWidth / 2) continue;
    // Hung at head height over the path itself, on the face of the rock beside it.
    const y = ground(x, z) + 1.9;
    m.box(p.metal, 0x2a2622, lx, y + 0.16, z, 0.16, 0.04, 0.16, 0, { cast: false });
    m.box(p.lit, 0xffc27a, lx, y, z, 0.12, 0.22, 0.12, 0, { cast: false });
    lamp(lx, y, z, 0xffb468, 2.8, 8);
  }

  // ---- Shali lit from below: hidden lamps round its foot on the town's side, washing the walls
  const n = 11;
  for (let i = 0; i < n; i++) {
    const a = -2.1 + (4.2 * i) / (n - 1);
    const dx = Math.sin(a);
    const dz = Math.cos(a);
    // In from the edge to the first wall, then a few metres back out.
    let r = SHALI.radius + 2;
    while (r > 8 && shaliMass(SHALI.centre.x + dx * r, SHALI.centre.z + dz * r) < 1.5) r -= 1;
    r += 3;
    const x = SHALI.centre.x + dx * r;
    const z = SHALI.centre.z + dz * r;
    lamp(x, ground(x, z) + 0.8, z, 0xffb070, 13, 22, false);
  }
  // And high on the walls near the top, so the crown is not lost in the dark.
  for (const [x, z] of [[-4, -88], [8, -96], [-14, -100], [2, -108]] as const) lamp(x, ground(x, z) + 1.2, z, 0xffb878, 4, 12, false);
}
