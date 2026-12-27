import { Mesh, type MeshStandardMaterial } from 'three';
import type { OpenBuild } from '../../open/build';
import { PALETTES, water, type Channel, type Water, type WaterPalette } from '../../open/water';
import { metreBox, type Mason } from './mason';
import type { Palette } from './materials';
import { BASINS, CHANNEL, DITCH, LAKE, POOLS, POOL_LIST, SPRING, ground, inLake, poolDepth } from './plan';

/** The salt lake: deep blue and still as a mirror under a clear sky, a white salt rim at its edge (egypt.md B2). */
export const LAKE_PALETTE: WaterPalette = { deep: 0x1f5f8c, absorb: [1.3, 0.34, 0.2], haze: 0.75, foam: 0xf6f5f0, ripple: 0.06, mirror: 0.8 };

export interface Waters {
  lake: Water;
  pools: Water;
  spring: Water;
  channel: Water;
  /** Basin water sheets, one per basin, raised from below as each fills (0..1). */
  basins: Mesh[];
  update(dt: number, now: number, camera: import('three').Vector3): void;
}

/**
 * Still water three times and running water once: the lake with its white crust, the salt
 * pools cut in the white works, the round spring, and the channel through the gardens.
 */
export function waters(b: OpenBuild, p: Palette, m: Mason, saltBed: MeshStandardMaterial, basinMat: MeshStandardMaterial, flat: MeshStandardMaterial = p.salt): Waters {
  const quality = (): typeof b.stage.quality => b.stage.quality;
  const lake = water({
    mode: 'still', level: LAKE.level, area: { x0: -420, x1: -96, z0: -420, z1: 150 }, palette: LAKE_PALETTE, own: b.own, quality, crust: 0.35,
    depth: (x, z) => (inLake(x, z) ? Math.max(0, LAKE.level - ground(x, z)) : 0),
  });
  b.scene.add(lake.group);

  const pools = water({
    mode: 'still', level: POOLS.level, area: { x0: -112, x1: -84, z0: 101, z1: 133 }, palette: PALETTES.salt, own: b.own, quality, crust: 0.3,
    depth: (x, z) => poolDepth(x, z),
    bed: { material: saltBed, cell: 0.5 },
  });
  b.scene.add(pools.group);
  saltWorks(m, p, flat);

  const spring = water({
    mode: 'still', level: SPRING.level, area: { x0: SPRING.x - SPRING.r - 1, x1: SPRING.x + SPRING.r + 1, z0: SPRING.z - SPRING.r - 1, z1: SPRING.z + SPRING.r + 1 },
    palette: PALETTES.spring, own: b.own, quality,
    depth: (x, z) => Math.max(0, SPRING.level - ground(x, z)),
    bed: { material: saltBed, cell: 0.6 },
  });
  b.scene.add(spring.group);

  const run: Channel[] = [{ points: CHANNEL.points.map((q) => ({ x: q.x, z: q.z, y: -0.14 + q.y * 0.2 })), width: CHANNEL.width, speed: 0.45 }];
  run.push({ points: [{ x: DITCH.x0, z: DITCH.z, y: -0.2 }, { x: DITCH.x1, z: DITCH.z, y: -0.22 }], width: DITCH.width, speed: 0.2 });
  const channel = water({
    mode: 'flow', level: -0.15, area: { x0: 60, x1: 152, z0: 26, z1: 104 }, palette: PALETTES.channel, own: b.own, quality,
    depth: () => 0.25, channels: run,
  });
  b.scene.add(channel.group);

  // Basin water: a flat sheet inside each berm, out of sight below the ground until its basin fills.
  const basins = BASINS.map((r) => {
    const g = metreBox(r.x1 - r.x0 - 0.1, 0.02, r.z1 - r.z0 - 0.1);
    const sheet = new Mesh(g, basinMat);
    sheet.receiveShadow = true;
    sheet.position.set((r.x0 + r.x1) / 2, -0.2, (r.z0 + r.z1) / 2);
    sheet.visible = false;
    sheet.name = 'basin water';
    b.scene.add(sheet);
    return sheet;
  });

  return {
    lake, pools, spring, channel, basins,
    update: (dt, now, camera) => {
      lake.update(dt, now, camera);
      pools.update(dt, now, camera);
      spring.update(dt, now, camera);
      channel.update(dt, now, camera);
    },
  };
}

/** The salt works around the pools: blinding white flats, cut edges, stacked blocks, a crew's things. */
function saltWorks(m: Mason, p: Palette, flat: MeshStandardMaterial): void {
  const white = 0xf3f1ea;
  const crust = 0xe2dfd4;
  // The flat of the works, a hand above the ground, with the pools cut out of it.
  const x0 = -116;
  const x1 = -80;
  const z0 = 98;
  const z1 = 138;
  const strips: [number, number, number, number][] = [];
  strips.push([x0, x1, z0, POOL_LIST[0].z0]);
  for (let i = 0; i < POOL_LIST.length; i++) {
    const r = POOL_LIST[i];
    strips.push([x0, r.x0, r.z0, r.z1], [r.x1, x1, r.z0, r.z1]);
    const next = POOL_LIST[i + 1];
    strips.push([x0, x1, r.z1, next ? next.z0 : z1]);
  }
  for (const [a, bx, c, d] of strips) {
    if (bx - a < 0.01 || d - c < 0.01) continue;
    m.box(flat, white, (a + bx) / 2, 0.0, (c + d) / 2, bx - a, 0.12, d - c, 0, { cast: false });
  }
  // The cut walls of each pool, crusted, going down into the turquoise.
  for (const r of POOL_LIST) {
    const w = r.x1 - r.x0;
    const d = r.z1 - r.z0;
    const y = POOLS.level - 1;
    m.box(p.salt, crust, (r.x0 + r.x1) / 2, y, r.z0 + 0.05, w, 2.1, 0.1, 0, { cast: false });
    m.box(p.salt, crust, (r.x0 + r.x1) / 2, y, r.z1 - 0.05, w, 2.1, 0.1, 0, { cast: false });
    m.box(p.salt, crust, r.x0 + 0.05, y, (r.z0 + r.z1) / 2, 0.1, 2.1, d, 0, { cast: false });
    m.box(p.salt, crust, r.x1 - 0.05, y, (r.z0 + r.z1) / 2, 0.1, 2.1, d, 0, { cast: false });
  }
}
