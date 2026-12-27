import type { Object3D } from 'three';
import type { OpenBuild } from '../../open/build';
import { grove, plantTrunk, type Grove, type PlantSpot } from '../../open/plants';
import { signAtlas, SIGNS, type SignSpec } from '../../open/signs';
import { BoxGeometry, Color, ConeGeometry, CylinderGeometry, SphereGeometry, Vector3 } from 'three';
import { Frame, pick, rng, vary, type Batch } from './kit';
import { beachBall, coolBox, surfboard, towelRoll } from './goods';
import { BLOCKS, BEACH_STEPS, ground, SPOTS, TOWN_Y } from './plan';

/**
 * Palms (on the corniche only, and in the hotel's garden and the mosque plaza's planters) and
 * the signs, in Arabic script and English, drawn by the browser's own text shaping.
 */

export function palms(batch: Batch, b: OpenBuild, more: readonly PlantSpot[] = []): Grove {
  const r = rng(303);
  const spots: PlantSpot[] = [];
  const F = new Frame(batch, 0, 0, 0, 0);
  const busy = (z: number): boolean => Math.abs(z - SPOTS.juiceStand.z - 2) < 4 || Math.abs(z - SPOTS.batataCart.z - 1) < 2.5 || Math.abs(z - SPOTS.busStop.z) < 3 || BEACH_STEPS.some((s) => Math.abs(z - s) < 2.5) || (z > -128 && z < -100);
  // Along the Mamsha's town side, alternating Washingtonia and date palms, in round kerbed beds.
  for (let z = -164, i = 0; z < 178; z += 13, i++) {
    if (busy(z)) continue;
    const x = 25.2;
    const kind = i % 3 === 1 ? 'date-palm' : 'washingtonia';
    spots.push({ kind, x, y: ground(x, z), z, scale: kind === 'washingtonia' ? 1.05 + r() * 0.3 : 0.75 + r() * 0.2, seed: i });
    F.cylinder('stone', x, TOWN_Y, z, 0.75, 0.18, 0xd8d0c0, 10);
    b.world.post('palm', x, z, Math.max(plantTrunk(kind), 0.6), 4);
  }
  // The mosque plaza: date palms in planters.
  for (const [i, [x, z]] of [[36, -118], [44, -118], [52, -118], [36, -106], [52, -106]].entries()) {
    spots.push({ kind: 'date-palm', x, y: TOWN_Y + 0.5, z, scale: 0.7 + r() * 0.15, seed: 40 + i });
    F.span('stone', x - 1.1, x + 1.1, TOWN_Y, TOWN_Y + 0.5, z - 1.1, z + 1.1, 0xe8e2d6);
    b.world.box(`planter-${i}`, x, z, 2.2, 2.2, { y1: 0.5 });
  }
  // The hotel's garden behind its wall.
  for (let i = 0; i < 8; i++) {
    const x = -2 + r() * 13;
    const z = BLOCKS.hotel.z0 + 2 + r() * (BLOCKS.hotel.z1 - BLOCKS.hotel.z0 - 4);
    if (Math.abs(z - 148) < 3) continue;
    spots.push({ kind: i % 2 ? 'washingtonia' : 'date-palm', x, y: TOWN_Y, z, scale: 0.9 + r() * 0.3, seed: 60 + i });
  }
  // A doum palm by the school gate and two old date palms in the boatyard's corner.
  spots.push({ kind: 'doum-palm', x: -107, y: ground(-107, -36), z: -36, scale: 0.8, seed: 81 });
  spots.push({ kind: 'date-palm', x: 33, y: ground(33, 6), z: 6, scale: 0.8, seed: 82 }, { kind: 'date-palm', x: 35.5, y: ground(35.5, 8), z: 8, scale: 0.65, seed: 83 });
  for (const s of spots.slice(-3)) b.world.post('palm', s.x, s.z, 0.45, 4);
  for (const s of more) { spots.push(s); b.world.post('palm', s.x, s.z, 0.4, 4); }
  const trees = grove(spots, b.own, { near: 60 });
  b.scene.add(trees.object);
  return trees;
}

/** The place's signs: the shared Marsa Sadaf set and a few English boards of the dive hut and the juice stand. */
const EXTRA: readonly SignSpec[] = [
  { id: 'dive-hut', style: 'painted', width: 2.4, height: 0.5, lines: [{ text: 'DIVE  ·  SNORKEL', size: 0.6 }, { text: 'masks · fins · trips', size: 0.3 }] },
  { id: 'juice-menu', style: 'chalk', width: 0.7, height: 0.9, lines: [{ text: 'Sahlab' }, { text: 'Karkadeh' }, { text: 'Mango' }, { text: 'Guava' }] },
];

export function signs(b: OpenBuild): void {
  const atlas = signAtlas([...SIGNS.redsea, ...EXTRA], b.own);
  /** A board facing `yaw` (the way a reader looks is the opposite), at a height above the ground. */
  const put = (id: string, x: number, z: number, yaw: number, lift: number, posts?: number): Object3D => {
    const g = atlas.board(id, posts ? { posts } : undefined);
    g.position.set(x, ground(x, z) + lift, z);
    g.rotation.y = yaw + Math.PI;
    b.fixed.add(g);
    if (posts) b.world.post(`sign-${id}`, x, z, 0.12, posts);
    return g;
  };
  // Street plates on posts at the corners.
  put('corniche', 15.85, -116.85, -Math.PI / 2, 0, 2.3);
  put('corniche', 15.2, 104.2, -Math.PI / 2, 0, 2.3);
  put('souk-street', 12.5, -117.12, Math.PI, 0, 2.3);
  put('souk-street', -96.2, -117.12, Math.PI, 0, 2.3);
  // Over the lane's arch: Souk El Dahar.
  put('dahar-market', BLOCKS.soukLane.x1 + 0.55, -95, Math.PI / 2, 4.05);
  // The mosque's name over its portal, facing the plaza.
  put('mosque', (BLOCKS.mosque.x0 + BLOCKS.mosque.x1) / 2, BLOCKS.mosque.z1 - 0.15, 0, 8.6);
  // The fish market's board on its corniche side, the harbour's at the quay's entrance.
  put('fish-market', BLOCKS.fishMarket.x0 - 0.1, -84, -Math.PI / 2, 4.2);
  put('fishing-harbour', 31.2, -99, Math.PI, 0, 2.2);
  put('boat-workshop', 30.2, 20, -Math.PI / 2, 3.35);
  put('public-beach', 31, 60.8, -Math.PI / 2, 0, 2.0);
  put('promenade', 27, -96, Math.PI, 0, 2.4);
  put('cafe', BLOCKS.ahwa.x0 + 5, BLOCKS.ahwa.z1 + 0.06, 0, 3.2);
  put('no-stopping', 15.4, -60, -Math.PI / 2, 0, 2.1);
  put('no-stopping', 15.4, 40, -Math.PI / 2, 0, 2.1);
  put('red-sea', SPOTS.lookout.x + 3, SPOTS.lookout.z - 4, Math.PI / 2, 0, 1.0);
  put('dive-hut', BLOCKS.diveHut.x0 - 0.1, (BLOCKS.diveHut.z0 + BLOCKS.diveHut.z1) / 2, -Math.PI / 2, 3.05);
  put('juice-menu', BLOCKS.juiceStand.x0 - 0.4, BLOCKS.juiceStand.z0 - 0.6, Math.PI, 0, 0.55);
  // Bakery and pharmacy boards on the souk street fronts; a fish restaurant on the corniche.
  put('bakery', -22, BLOCKS.bakery.z0 - 0.12, Math.PI, 3.0);
  put('pharmacy', -84.5, -116.12, Math.PI, 3.0);
  put('fish-restaurant', 14.62, 30, Math.PI / 2, 3.0);
}

/** A seat the crowd may use (the life part books them). */
export interface PlazaSeat { id: string; x: number; z: number; yaw: number; kind: 'chair' | 'bench' | 'wall' }

/**
 * The plaza and the town's corners: benches round the planters, a candyfloss-and-balloon seller,
 * a sweet-corn cart, bins; on the beach, the clutter of a winter Friday: bags, sandals, buckets,
 * a football, a family's mats. Returns the benches for the crowd to sit on.
 */
export function corners(batch: Batch, b: OpenBuild): PlazaSeat[] {
  const r = rng(707);
  const F = new Frame(batch, 0, 0, 0, 0);
  const seats: PlazaSeat[] = [];
  const y = TOWN_Y;
  // Benches facing out from the planters (seat 0.45 m).
  const bench = (id: string, x: number, z: number, yaw: number): void => {
    const B = new Frame(batch, x, y, z, yaw);
    for (const dx of [-0.75, 0.75]) B.span('stone', dx - 0.08, dx + 0.08, 0, 0.42, -0.2, 0.2, 0xd8d2c4);
    for (let k = 0; k < 4; k++) B.span('wood', -1, 1, 0.42, 0.46, -0.22 + k * 0.11, -0.14 + k * 0.11, 0x8a5a38);
    B.span('wood', -1, 1, 0.55, 0.85, -0.26, -0.22, 0x8a5a38);
    b.world.box(`bench-${id}`, x, z, 2, 0.5, { yaw, y1: 0.5 });
    seats.push({ id: `bench-${id}`, x: x + Math.sin(yaw) * 0.05, z: z + Math.cos(yaw) * 0.05, yaw, kind: 'bench' });
  };
  for (const [i, [x, z]] of [[36, -118], [44, -118], [52, -118], [36, -106], [52, -106]].entries()) {
    bench(`p${i}a`, x, z + 1.7, 0);
    if (i < 3) bench(`p${i}b`, x, z - 1.7, Math.PI);
  }
  // The mosque's bottom step, where men sit after prayers and children wait for them.
  for (let x = 36.5; x < 52; x += 1.5) if (Math.abs(x - 44) > 1.6) seats.push({ id: `mosque-step-${x}`, x, z: -123.82, yaw: 0, kind: 'wall' });
  // The balloon seller: a pole of balloons and a candyfloss box.
  {
    const x = 46, z = -111;
    F.rod('wood', [x, y, z], [x, y + 2.2, z], 0.03, 0x8a6a48, 4);
    for (let i = 0; i < 14; i++) {
      const a = r() * Math.PI * 2;
      const h = 2.4 + r() * 1.0;
      const bx = x + Math.sin(a) * (0.2 + r() * 0.4);
      const bz = z + Math.cos(a) * (0.2 + r() * 0.4);
      F.rod('metal', [x, y + 2.2, z], [bx, y + h, bz], 0.004, 0xdddddd, 3);
      // A round balloon with its knot.
      F.geo('paint', new SphereGeometry(0.17, 10, 7).scale(1, 1.18, 1).translate(bx, y + h + 0.2, bz), pick([0xd8402f, 0xe9c23b, 0x2f6fb3, 0xb13f7a, 0x24a8a8, 0xf2f2ee], r));
      F.geo('paint', new ConeGeometry(0.025, 0.04, 4).translate(bx, y + h + 0.0, bz), 0x444444);
    }
    // The candyfloss cart: a painted wooden box on two bicycle wheels, a pale case of bagged candyfloss on it,
    // a striped sunshade. Nothing on it is a light: at night the plaza's lamps light it.
    const floss = vary(0xf2b8d0, r, 0.05);
    F.span('wood', x + 0.45, x + 1.15, y + 0.3, y + 0.85, z - 0.32, z + 0.32, 0x8a4a3a);
    F.span('paint', x + 0.44, x + 1.16, y + 0.55, y + 0.62, z - 0.33, z + 0.33, 0xe9c23b);
    for (const dz of [-0.36, 0.36]) F.geo('metal', new CylinderGeometry(0.28, 0.28, 0.04, 14).rotateX(Math.PI / 2).translate(x + 0.8, y + 0.28, z + dz), 0x2a2a2a);
    for (const [dx, dz] of [[0.5, -0.28], [1.1, -0.28], [0.5, 0.28], [1.1, 0.28]]) F.rod('metal', [x + dx, y + 0.85, z + dz], [x + dx, y + 1.3, z + dz], 0.008, 0xc8c8c8, 4);
    F.span('paint', x + 0.48, x + 1.12, y + 1.3, y + 1.32, z - 0.3, z + 0.3, 0xe8e4da);
    for (let i = 0; i < 6; i++) F.dome('cloth', x + 0.6 + (i % 3) * 0.2, y + 0.86, z + (i < 3 ? -0.13 : 0.13), 0.1, i % 4 === 3 ? 0xa8d0e8 : floss, 1.3, true, 8, 3);
    F.rod('wood', [x + 1.12, y + 0.85, z], [x + 1.12, y + 1.9, z], 0.015, 0x8a6a48, 4);
    for (let i = 0; i < 8; i++) { const a0 = (i / 8) * Math.PI * 2; const a1 = ((i + 1) / 8) * Math.PI * 2; F.tri('cloth', [x + 1.12, y + 2.0, z], [x + 1.12 + Math.sin(a0) * 0.6, y + 1.8, z + Math.cos(a0) * 0.6], [x + 1.12 + Math.sin(a1) * 0.6, y + 1.8, z + Math.cos(a1) * 0.6], i % 2 ? 0xe6dfcf : 0xa8564a); }
    b.world.box('balloons', x + 0.4, z, 1.4, 0.8, { y1: 1.2 });
  }
  // Sweet corn roasting on a cart at the plaza's corner by the corniche.
  {
    const x = 33, z = -101.5;
    const C = new Frame(batch, x, y, z, 0.3);
    C.span('metal', -0.8, 0.8, 0.75, 0.82, -0.45, 0.45, 0x3a3a3a);
    for (const dx of [-0.7, 0.7]) C.geo('paint', new BoxGeometry(0.08, 0.6, 0.08).translate(dx, 0.4, 0), 0x2a2a2a);
    C.span('glow', -0.6, 0.6, 0.82, 0.86, -0.3, 0.3, new Color(1, 0.4, 0.1));
    b.world.box('corn-cart', x, z, 1.7, 1.0, { yaw: 0.3, y1: 1.0 });
    b.lamps.push({ at: new Vector3(x, y + 1.1, z), color: 0xff8a40, power: 2, reach: 4, glow: false });
  }
  // Bins along the corniche.
  for (const z of [-140, -84, -30, 24, 78, 128, 170]) { F.cylinder('paint', 25.4, y, z, 0.28, 0.85, 0x2f6b4a, 8); b.world.post('bin', 25.4, z, 0.3, 0.85); }
  // The beach's clutter near the top of the sand.
  batch.small(60, () => {
    for (let i = 0; i < 60; i++) {
      const x = 35 + r() * 50;
      const z = 60 + r() * 120;
      const g = ground(x, z);
      if (g < 0.4 || (x > 34 && x < 58 && z > 136 && z < 164)) continue;
      const k = r();
      if (k < 0.3) {
        // A mat or a towel spread out, its corner turned over.
        const c = pick([0x7a3a2a, 0x2a5a7a, 0xc8a868, 0x8a2a5a, 0xd8402f, 0x24a8a8], r);
        F.quad('cloth', [x, g + 0.02, z], [x + 1.6, g + 0.02, z], [x + 1.6, g + 0.02, z + 1.1], [x, g + 0.02, z + 1.1], c);
        F.quad('cloth', [x, g + 0.022, z + 0.25], [x + 0.3, g + 0.022, z], [x + 0.32, g + 0.07, z + 0.3], [x, g + 0.022, z + 0.25], new Color(c).multiplyScalar(0.8));
        F.span('cloth', x + 0.1, x + 1.5, g + 0.02, g + 0.028, z + 0.12, z + 0.2, 0xf2efe6);
      } else if (k < 0.45) coolBox(F, x, g, z, r, r() * 3);
      else if (k < 0.6) for (const dx of [0, 0.14]) {
        // Flip-flops: a sole and a thong.
        F.geo('paint', new SphereGeometry(0.5, 8, 3).scale(0.1, 0.025, 0.27).translate(x + dx, g + 0.012, z), pick([0x2a2a2a, 0x2f6fb3, 0xd8402f], r));
        F.rod('paint', [x + dx - 0.04, g + 0.025, z + 0.04], [x + dx, g + 0.04, z - 0.06], 0.006, 0xf2efe6, 3);
      }
      else if (k < 0.72) { F.cylinder('paint', x, g, z, 0.1, 0.18, pick([0xe9c23b, 0xd8402f, 0x24a8a8], r), 8, 0.12, false); F.rod('paint', [x - 0.1, g + 0.18, z], [x + 0.1, g + 0.18, z], 0.006, 0x2a2a2a, 3); }
      else if (k < 0.8) beachBall(F, x, g, z, r, 0.14);
      else if (k < 0.9) towelRoll(F, x, g, z, r, r() * 3);
      else surfboard(F, x, g, z, r, r() * 3, 0, 1.0);
    }
  });
  return seats;
}
