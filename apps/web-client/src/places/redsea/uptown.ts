import { Color, Vector3 } from 'three';
import type { OpenBuild } from '../../open/build';
import type { PlantSpot } from '../../open/plants';
import { boxCar, cheapHouse, yardWall } from './facade';
import { house } from './houses';
import { Frame, pick, rng, vary, type Batch } from './kit';
import { ground } from './plan';

/**
 * The town climbing from the corniche to the lookout, south of Tariq El Gabal: lanes running down
 * to the sea, low houses back to back, walled yards with a palm and a car, empty lots, a primary
 * school with its yard and flag, lamps on brackets. What the lookout looks over. The houses nearest
 * the lookout are the full kind; the rest are the cheap kind whose windows are in the picture.
 * Nobody's moment happens here: it is walked through, not into.
 */

/** Lanes across (along x) at these z, and alleys down (along z) at these x. */
const LANES = [122, 140, 158, 176, 194];
const ALLEYS = [-109, -87, -63, -41];
const X0 = -123;
const X1 = -24;
/** The school takes this block. */
const SCHOOL = { x0: -85.25, x1: -64.75, z0: 160.5, z1: 173.5 };
const CAR_COLOURS = [0xf2f2ee, 0xc9c2b2, 0x2c5f8f, 0x7a1f22, 0x9aa3ab, 0x1e4a5e, 0xf2f2ee];

const lowest = (x0: number, x1: number, z0: number, z1: number): number => Math.min(ground(x0, z0), ground(x1, z0), ground(x0, z1), ground(x1, z1));

export function upperTown(batch: Batch, b: OpenBuild): PlantSpot[] {
  const r = rng(9191);
  const palms: PlantSpot[] = [];
  const F = new Frame(batch, 0, 0, 0, 0);
  const lamps: [number, number, number][] = [];
  for (let k = 0; k + 1 < LANES.length; k++) {
    const za = LANES[k] + 2.5;
    const zb = LANES[k + 1] - 2.5;
    const mid = (za + zb) / 2;
    const cols = [X0, ...ALLEYS.flatMap((a) => [a - 1.75, a + 1.75]), X1];
    for (let c = 0; c < cols.length; c += 2) {
      const ca = cols[c]; const cb = cols[c + 1];
      for (const half of ['n', 's'] as const) {
        const z0 = half === 'n' ? za : mid;
        const z1 = half === 'n' ? mid : zb;
        let x = ca;
        while (x < cb - 3) {
          let w = 6 + r() * 4;
          if (cb - (x + w) < 4.5) w = cb - x;
          const x1 = x + w;
          const inSchool = x1 > SCHOOL.x0 && x < SCHOOL.x1 && z1 > SCHOOL.z0 && z0 < SCHOOL.z1;
          if (inSchool) { x = x1; continue; }
          const y = lowest(x, x1, z0, z1);
          const roll = r();
          // Uphill (toward the lookout) the houses are older and lower.
          // and near the lookout they stay low enough to be looked over.
          const up = Math.max(0, Math.min(1, (-x - 40) / 80));
          const fromLookout = Math.hypot((x + x1) / 2 + 138, (z0 + z1) / 2 - 152);
          const cap = fromLookout < 28 ? 1 : fromLookout < 42 ? 2 : 4;
          const storeys = Math.min(cap, 1 + Math.floor(r() * (4 - up * 2.2)));
          const seed = Math.floor(r() * 1e9);
          if (roll < 0.14) {
            // A walled yard: a palm or a tree, a car or a cart, a tank on a stand.
            yardWall(batch, x + 0.2, x1 - 0.2, z0 + 0.2, z1 - 0.2, ground, pick([0xe8dfcf, 0xd8c7a8, 0x9ec3d6, 0xe2cf9a], r), half, r);
            const px = x + w * (0.25 + r() * 0.5); const pz = (z0 + z1) / 2 + (r() - 0.5) * 2;
            palms.push({ kind: r() < 0.7 ? 'date-palm' : 'doum-palm', x: px, y: ground(px, pz), z: pz, scale: 0.6 + r() * 0.3, seed: seed % 997 });
            if (w > 7 && r() < 0.6) boxCar(batch, x1 - 2.2, ground(x1 - 2.2, (z0 + z1) / 2), (z0 + z1) / 2, 0, pick(CAR_COLOURS, r), r() < 0.5);
            b.world.box(`uptown-yard-${x.toFixed(1)},${z0.toFixed(1)}`, (x + x1) / 2, (z0 + z1) / 2, w - 0.2, z1 - z0 - 0.2, { y1: 2 });
          } else if (roll < 0.22) {
            // An empty lot: a heap of bricks, sand, a broken wall.
            F.span('brick', x + 1, x + 2.6, y, y + 0.8, z0 + 1, z0 + 2.2, 0xffffff);
            F.dome('stone', x + w * 0.6, ground(x + w * 0.6, (z0 + z1) / 2), (z0 + z1) / 2, 1.4, 0xd8c09a, 0.4, true, 8, 2);
            F.span('plaster', x + 0.2, x + 0.5, y - 1, y + 1.2 + r() * 0.8, z0 + 0.3, z1 - 0.3, vary(0xd8c7a8, r, 0.05));
          } else if (x < -107.5) {
            // Nearest the lookout: the full houses, with real windows, doors and balconies.
            const yaw = half === 'n' ? Math.PI : 0;
            const fz = half === 'n' ? z0 : z1;
            house(batch, { x: (x + x1) / 2, z: fz, y: ground((x + x1) / 2, fz), yaw, w: w - 0.04, d: z1 - z0, storeys: Math.min(storeys, 3), seed, ground: r() < 0.2 ? 'shop' : 'door', out: 0.6, unfinished: r() < 0.45, faces: { back: false, left: x === ca, right: x1 >= cb - 0.01 } });
            b.world.box(`uptown-house-${x.toFixed(1)},${z0.toFixed(1)}`, (x + x1) / 2, (z0 + z1) / 2, w, z1 - z0, { y1: 3 + storeys * 3, camera: true });
          } else {
            cheapHouse(batch, { x0: x + 0.02, x1: x1 - 0.02, z0, z1, y, storeys, seed, front: half, street: r() < 0.75 });
            b.world.box(`uptown-house-${x.toFixed(1)},${z0.toFixed(1)}`, (x + x1) / 2, (z0 + z1) / 2, w, z1 - z0, { y1: 3 + storeys * 3, camera: true });
          }
          // Now and then a car parked along the lane in front.
          if (r() < 0.12 && w > 5) {
            const lz = half === 'n' ? z0 - 1.3 : z1 + 1.3;
            boxCar(batch, (x + x1) / 2, ground((x + x1) / 2, lz), lz, Math.PI / 2 + (r() < 0.5 ? 0 : Math.PI), pick(CAR_COLOURS, r), r() < 0.4);
          }
          x = x1;
        }
      }
    }
    // Lamps on brackets along each lane.
    for (let lx = X0 + 8; lx < X1; lx += 22) lamps.push([lx + (k % 2) * 9, LANES[k] + 2.3, k]);
  }
  for (const [lx, lz] of lamps) {
    const y = ground(lx, lz);
    F.rod('metal', [lx, y + 4.2, lz + 0.15], [lx, y + 4.4, lz - 0.7], 0.03, 0x3a3a3a, 4);
    F.box('glow', lx, y + 4.3, lz - 0.75, 0.22, 0.12, 0.3, new Color(1, 0.75, 0.42), 0, 0);
    b.lamps.push({ at: new Vector3(lx, y + 4.1, lz - 0.8), color: 0xffb35c, power: 5, reach: 11 });
  }
  school(batch, b, r);
  return palms;
}

/** A primary school: a long block of three storeys behind its yard, the wall painted with a band and the flag over the gate. */
function school(batch: Batch, b: OpenBuild, r: () => number): void {
  const S = SCHOOL;
  const zb = S.z1 - 7;
  const y = lowest(S.x0, S.x1, zb, S.z1);
  cheapHouse(batch, { x0: S.x0 + 0.5, x1: S.x1 - 0.5, z0: zb, z1: S.z1, y, storeys: 3, seed: 7373, colour: 0xe2cf9a, front: 'n', street: false, unfinished: false });
  b.world.box('uptown-school', (S.x0 + S.x1) / 2, (zb + S.z1) / 2, S.x1 - S.x0 - 1, S.z1 - zb, { y1: 10, camera: true });
  // The yard toward the north lane: a wall with a blue band, the gate, the flagpole, a painted name panel.
  yardWall(batch, S.x0, S.x1, S.z0, zb, ground, 0xe2cf9a, 'n', r, 2.2);
  const F = new Frame(batch, 0, 0, 0, 0);
  const yy = ground((S.x0 + S.x1) / 2, S.z0);
  for (const [a, c] of [[S.x0 - 0.12, (S.x0 + S.x1) / 2 - 1.4], [(S.x0 + S.x1) / 2 + 1.4, S.x1 + 0.12]]) F.span('paint', a, c, yy + 0.9, yy + 1.2, S.z0 - 0.13, S.z0 - 0.1, 0x2f6fb3);
  F.span('paint', (S.x0 + S.x1) / 2 - 3, (S.x0 + S.x1) / 2 + 3, zb - 0.02 + 0, zb, zb - 0.03, zb, 0xffffff);
  F.span('paint', (S.x0 + S.x1) / 2 - 3, (S.x0 + S.x1) / 2 + 3, y + 7.2, y + 8.0, zb - 0.06, zb - 0.02, 0x2f6fb3);
  F.span('paint', (S.x0 + S.x1) / 2 - 2.8, (S.x0 + S.x1) / 2 + 2.8, y + 7.3, y + 7.9, zb - 0.08, zb - 0.06, 0xf2efe6);
  const fx = (S.x0 + S.x1) / 2 + 4; const fz = S.z0 + 2;
  const fy = ground(fx, fz);
  F.rod('metal', [fx, fy, fz], [fx, fy + 9, fz], 0.05, 0xd8d8d8);
  for (const [k, c] of [0xc8202a, 0xf2f2f2, 0x1a1a1a].entries()) F.quad('cloth', [fx, fy + 8.9 - k * 0.6, fz], [fx + 1.8, fy + 8.9 - k * 0.6, fz], [fx + 1.8, fy + 8.3 - k * 0.6, fz], [fx, fy + 8.3 - k * 0.6, fz], c);
  // Goalposts painted on the yard wall's inside and a basketball hoop.
  F.rod('metal', [S.x0 + 3, ground(S.x0 + 3, S.z0 + 4), S.z0 + 4], [S.x0 + 3, ground(S.x0 + 3, S.z0 + 4) + 3, S.z0 + 4], 0.05, 0x2a2a2a);
  F.span('paint', S.x0 + 3, S.x0 + 3.1, ground(S.x0 + 3, S.z0 + 4) + 2.6, ground(S.x0 + 3, S.z0 + 4) + 3.5, S.z0 + 3.4, S.z0 + 4.6, 0xf2f2ee);
}
