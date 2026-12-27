import type { OpenBuild } from '../../open/build';
import type { Wardrobe } from '../../open/clothing';
import { crowd as winterCrowd } from '../../open/clothing-outfits';
import { Extras, type ExtraGroup } from '../../open/extras';
import type { Point } from '../../open/types';
import type { BeatId } from '../../play/beats';
import { AUNT_HUT, GORAN_HUT, HUT, HUTS, SPOTS, TOUR, TREE, ground, onRoad } from './plan';

/**
 * The market on the 23rd, full: cheap people beside the crowd (`open/extras`), by the hour.
 *
 * - A seller in every open hut but the aunt's and Göran's (the stories' own), at the counter.
 * - Two or three at most huts looking over the goods, more in the blue hour than at noon.
 * - Families at the tree: grown-ups talking, their children round the tree's foot.
 * - Rings of four round each fire barrel on the square with their cups, more after dark.
 * - Knots talking on the open square, shoppers and couples strolling the lanes with their bags.
 * - Spectators along the rink's west boards and at its north end.
 *
 * Nobody stands within reach of a story's spot, a tour stand, a road, or anything solid; groups
 * that cannot fit within three metres of where they were meant are left out.
 */

const D: BeatId[] = ['sth-day'];
const N: BeatId[] = ['sth-night'];
const DB: BeatId[] = ['sth-day', 'sth-blue'];
const BN: BeatId[] = ['sth-blue', 'sth-night'];
const ALL: BeatId[] = ['sth-day', 'sth-blue', 'sth-night'];

/** Spots that are places to gather, not a story's stand: people may stand near these. */
const GATHER = new Set<string>(['tree', 'well', 'squareBarrel', 'rinkBarrel', 'kiosk', 'tramLine', 'henrikWindow']);

export async function stockholmFolk(b: OpenBuild, wardrobe: Wardrobe): Promise<Extras> {
  const keep: (Point & { r: number })[] = [
    ...Object.entries(SPOTS).filter(([k]) => !GATHER.has(k)).map(([, q]) => ({ x: q.x, z: q.z, r: 2.8 })),
    ...TOUR.map((q) => ({ x: q.x, z: q.z, r: 2.6 })),
    // The crates' way from the cellar door to the aunt's hut, and her counter.
    { x: -40, z: 0, r: 2.2 }, { x: -30, z: -22, r: 2.2 }, { x: -16, z: -13, r: 2.4 }, { x: -6, z: -12, r: 3 },
  ];
  const clearOf = (x: number, z: number, r: number): boolean =>
    !onRoad(x, z) && b.world.isFree(x, z, r) && keep.every((k) => Math.hypot(k.x - x, k.z - z) > k.r + r * 0.5);

  const groups: ExtraGroup[] = [];
  /** The group where it was meant, or moved up to three metres to the nearest place it fits; left out if none. */
  const add = (g: ExtraGroup, r = g.r ?? 1.4): void => {
    if (g.path) {
      if (g.path.every((q) => clearOf(q.x, q.z, 0.5))) groups.push(g);
      return;
    }
    if (!g.at) { groups.push(g); return; }
    for (const d of [0, 1, 2, 3]) {
      const n = d === 0 ? 1 : 8;
      for (let i = 0; i < n; i++) {
        const x = g.at.x + Math.sin((i / n) * Math.PI * 2) * d;
        const z = g.at.z + Math.cos((i / n) * Math.PI * 2) * d;
        if (clearOf(x, z, r)) { groups.push({ ...g, at: { x, z } }); return; }
      }
    }
  };

  // ---- the huts: a seller behind every counter but the stories' two; buyers at most of them.
  HUTS.forEach((h, i) => {
    if (h.id === AUNT_HUT || h.id === GORAN_HUT) return;
    const fx = Math.sin(h.face);
    const fz = Math.cos(h.face);
    // Behind the counter, inside the hut (its walls block: the seller has no blocker of her own).
    groups.push({ kind: 'browse', at: { x: h.x + fx * 0.25, z: h.z + fz * 0.25 }, yaw: h.face, n: 1, r: 0.1, block: false });
    // Buyers in front, facing the counter; at the huts beside the stories' two, fewer.
    const near = Math.abs(h.z - -12) < 4 && h.x < 0 || Math.abs(h.z - -6) < 4 && h.x > 0;
    const n = near ? 1 : i % 3 === 0 ? 3 : 2;
    add({ kind: 'browse', at: { x: h.x + fx * (HUT.depth / 2 + 0.75), z: h.z + fz * (HUT.depth / 2 + 0.75) }, yaw: h.face + Math.PI, n, r: 0.9, beats: i % 2 ? ALL : BN }, 0.5);
  });

  // ---- the tree: families round it, the children at its foot.
  for (const [a, beats] of [[0.4, ALL], [2.2, DB], [3.9, BN], [5.3, ALL]] as const) {
    const x = TREE.x + Math.sin(a) * 4.6;
    const z = TREE.z + Math.cos(a) * 4.6;
    add({ kind: 'talk', at: { x, z }, n: 3, r: 0.7, beats: [...beats] }, 0.8);
    add({ kind: 'play', at: { x: TREE.x + Math.sin(a + 0.5) * 3.4, z: TREE.z + Math.cos(a + 0.5) * 3.4 }, n: 2, r: 0.8, beats: [...beats] }, 0.6);
  }

  // ---- the fire barrels on the square: a ring of four round each, their cups going up.
  for (const [i, p] of [{ x: 1, z: -31 }, { x: 12.5, z: 3 }].entries()) {
    groups.push({ kind: 'talk', at: p, n: 4, r: 0.1, beats: i ? BN : ALL, block: false });
  }
  // The barrel by the aunt's corner is the story's (sth-fika): a pair a little way off it after dark.
  add({ kind: 'cold', at: { x: SPOTS.squareBarrel.x - 2.4, z: SPOTS.squareBarrel.z + 1.6 }, n: 2, r: 0.7, beats: N }, 0.8);

  // ---- the open square: knots talking, a few looking up at the gables.
  for (const [x, z, n, beats] of [[-16, -30, 3, ALL], [16, -32, 4, DB], [-15, -4, 3, BN], [16, 2, 3, ALL], [-3, 4, 2, D], [6, -34, 3, BN], [-18, -20, 2, N]] as const) {
    add({ kind: 'talk', at: { x, z }, n, r: 1.2, beats: [...beats] });
  }
  // Across the square and back between the rows, with bags.
  add({ kind: 'stroll', path: [{ x: 1, z: 6 }, { x: 2.5, z: -10 }, { x: 4, z: -19 }, { x: 4.5, z: -34 }], n: 4, beats: ALL });
  add({ kind: 'stroll', path: [{ x: -19, z: 6 }, { x: -18, z: -14 }, { x: -18.5, z: -33 }], n: 2, beats: DB });
  add({ kind: 'stroll', path: [{ x: 19, z: -34 }, { x: 18.5, z: -16 }, { x: 19, z: 5 }], n: 2, beats: BN });

  // ---- the lanes: shoppers and couples, there and back, a pause at the shop windows.
  add({ kind: 'stroll', path: [{ x: 45, z: -80 }, { x: 44, z: -45 }, { x: 45.5, z: -15 }, { x: 44.5, z: 20 }, { x: 45, z: 45 }], n: 4, beats: ALL });
  add({ kind: 'stroll', path: [{ x: -40.5, z: -80 }, { x: -39.5, z: -50 }, { x: -40.5, z: -30 }], n: 3, beats: ALL });
  add({ kind: 'stroll', path: [{ x: -39.5, z: 30 }, { x: -40.5, z: 50 }, { x: -39.5, z: 85 }], n: 2, beats: DB });
  add({ kind: 'stroll', path: [{ x: -28, z: 0 }, { x: -28, z: 25 }, { x: -28, z: 55 }], n: 2, beats: DB });
  add({ kind: 'stroll', path: [{ x: 6, z: 14 }, { x: 6, z: 40 }, { x: 6, z: 70 }], n: 2, beats: ALL });
  add({ kind: 'stroll', path: [{ x: -20, z: -38 }, { x: 10, z: -38 }, { x: 36, z: -38 }], n: 2, beats: BN });
  add({ kind: 'stroll', path: [{ x: -20, z: 35.5 }, { x: 0, z: 35.5 }, { x: 30, z: 35.5 }], n: 2, beats: D });
  // Window-shoppers stopped at the lit fronts of the wide lane.
  for (const [x, z, yaw, beats] of [[46.6, -52, Math.PI / 2, ALL], [43.4, -24, -Math.PI / 2, DB], [46.6, 30, Math.PI / 2, BN], [-41.6, -60, -Math.PI / 2, ALL], [-38.4, 40, Math.PI / 2, DB]] as const) {
    add({ kind: 'browse', at: { x, z }, yaw, n: 2, r: 0.7, beats: [...beats] }, 0.5);
  }

  // ---- the rink: spectators along the west boards and the north end, children among them.
  for (const [x, z, yaw, n, beats] of [[-15.4, -150, Math.PI / 2, 3, ALL], [-15.4, -160, Math.PI / 2, 2, DB], [-15.4, -178, Math.PI / 2, 3, ALL], [-6, -140.6, 0, 3, BN], [6, -140.6, 0, 2, ALL]] as const) {
    add({ kind: 'browse', at: { x, z }, yaw: yaw + Math.PI, n, r: 1.2, beats: [...beats] }, 0.6);
  }
  add({ kind: 'play', at: { x: -16.5, z: -170 }, n: 2, r: 0.8, beats: DB }, 0.6);
  add({ kind: 'talk', at: { x: -19, z: -165 }, n: 3, r: 0.8, beats: ALL }, 0.8);

  // ---- Skeppsbron and the cliff: a few out along the quay and at the railing for the view.
  add({ kind: 'stroll', path: [{ x: 85, z: -70 }, { x: 85.5, z: -30 }, { x: 85, z: 5 }], n: 2, beats: ALL });
  add({ kind: 'talk', at: { x: -52, z: 160 }, n: 2, r: 0.6, beats: N }, 0.6);
  add({ kind: 'browse', at: { x: -14, z: 159.2 }, yaw: Math.PI, n: 2, r: 0.7, beats: N }, 0.5);

  // The crowd's own looks (no picture added), with children among them.
  const pool = winterCrowd('stockholm', 2312, 18);
  const looks = pool.slice(0, 7);
  const child = pool.find((l) => l.child);
  if (child && !looks.some((l) => l.child)) looks.push(child); else looks.push(pool[7]);

  const extras = await Extras.load({ cast: b.cast, kit: b.kit, stage: b.stage, own: b.own, world: b.world, ground, wardrobe }, 'stockholm', groups, { seed: 2312, variety: 8, looks });
  b.scene.add(extras.object);
  b.own.add(extras);
  return extras;
}
