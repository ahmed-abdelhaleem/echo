import { Color, DoubleSide, Mesh, MeshStandardMaterial, SphereGeometry, TorusGeometry, Vector3 } from 'three';
import { boat, hullPoint } from '../../open/boats';
import type { OpenBuild } from '../../open/build';
import { anchor, crate, netHeap, paintPot, ropeCoil, slatCrate, tarp, timberStack } from './goods';
import { Frame, pick, rng, vary, type Batch } from './kit';
import { BLOCKS, QUAY_Y, SPOTS } from './plan';

/**
 * Baba's boatyard: a block wall with the gate at (30, 20), a shed of corrugated iron with its
 * bench and racks of timber, the big hull in ribs on its keel blocks at (58, 22) with scaffold
 * planks round it, the trestle at hand height (0.9 m) where planks are planed, a finished boat
 * on stands, one hauled out for repair on the slip, shavings, nets and crates.
 */

export interface Yard {
  /** Where the trestle's top is, for the plane-the-plank activity. */
  trestleTop: number;
  /** Planks fitted to the hull: the activity adds up to three (the hull's frame for them). */
  hull: { x: number; z: number; yaw: number; length: number };
}

export function buildBoatyard(batch: Batch, b: OpenBuild): Yard {
  const Y = BLOCKS.boatyard;
  const y = QUAY_Y;
  const r = rng(808);
  const F = new Frame(batch, 0, y, 0, 0);
  const block = 0xd8d0c0;
  // The wall: along the corniche (with the gate) and along the south side toward the beach.
  for (const [z0, z1] of [[Y.z0, 18.2], [21.8, Y.z1]]) {
    F.span('plaster', 30.3, 30.6, -0.2, 3.2, z0, z1, block);
    b.world.box(`yard-wall-${z0}`, 30.45, (z0 + z1) / 2, 0.3, z1 - z0, { y1: 3 });
  }
  // Toward the Mamsha the wall is whitewashed over a blue dado, with piers, a coping, and boats painted on it by whoever had paint left.
  for (const [z0, z1] of [[Y.z0, 18.2], [21.8, Y.z1]]) {
    F.span('paint', 30.27, 30.3, 0.4, 1.5, z0, z1, 0x2f6fb3);
    F.span('paint', 30.27, 30.3, 1.5, 1.62, z0, z1, 0xf2efe6);
    F.span('stone', 30.2, 30.7, 3.2, 3.34, z0 - 0.05, z1 + 0.05, 0xe2ddd0);
    for (let z = z0 + 0.3; z < z1; z += 4.1) F.span('plaster', 30.14, 30.3, -0.2, 3.2, z - 0.25, z + 0.25, 0xe8e2d6);
    for (let z = z0 + 2.3, i = 0; z < z1 - 1.5; z += 4.1, i++) {
      // A hull in profile, a mast and a sail, or a fish: flat paint.
      const c = pick([0x2f6fb3, 0xc23b2e, 0x1f8fa0, 0xe9a23b], r);
      if (i % 3 === 2) {
        F.quad('paint', [30.265, 2.0, z - 0.7], [30.265, 2.3, z], [30.265, 2.0, z + 0.7], [30.265, 1.75, z], c);
        F.tri('paint', [30.265, 2.0, z + 0.7], [30.265, 2.25, z + 1.05], [30.265, 1.78, z + 1.05], c);
      } else {
        F.quad('paint', [30.265, 2.05, z - 0.9], [30.265, 2.05, z + 0.9], [30.265, 1.78, z + 0.6], [30.265, 1.78, z - 0.6], c);
        F.span('paint', 30.262, 30.268, 2.05, 2.85, z - 0.02, z + 0.02, 0x4a3a2a);
        F.tri('paint', [30.265, 2.8, z + 0.04], [30.265, 2.15, z + 0.04], [30.265, 2.15, z + 0.62], 0xf2efe6);
      }
    }
  }
  F.span('plaster', 30.3, 82, -0.2, 2.6, Y.z1 - 0.3, Y.z1, block);
  // Inside the yard the walls are what stands behind everything she does there: a tarred foot against the damp, a
  // band of old blue paint over it, and the coping, not bare block from the sand to the sky.
  for (const [z0, z1] of [[Y.z0, 18.2], [21.8, Y.z1]]) {
    F.span('paint', 30.6, 30.62, -0.2, 0.55, z0, z1, 0x4a4640);
    F.span('paint', 30.6, 30.615, 0.55, 1.35, z0, z1, 0x7fa0b8);
    F.span('paint', 30.6, 30.618, 1.35, 1.43, z0, z1, 0xf2efe6);
  }
  F.span('paint', 30.6, 82, -0.2, 0.55, Y.z1 - 0.32, Y.z1 - 0.3, 0x4a4640);
  F.span('paint', 30.6, 82, 0.55, 1.35, Y.z1 - 0.315, Y.z1 - 0.3, 0x7fa0b8);
  F.span('paint', 30.6, 82, 1.35, 1.43, Y.z1 - 0.318, Y.z1 - 0.3, 0xf2efe6);
  F.span('stone', 30.3, 82, 2.6, 2.72, Y.z1 - 0.36, Y.z1 + 0.06, 0xe2ddd0);
  b.world.box('yard-wall-s', 56, Y.z1 - 0.15, 52, 0.3, { y1: 2.8 });
  // Gate posts, a painted sign board above is placed by the signs part; the gate leaves stand open.
  for (const z of [18, 22]) F.span('plaster', 30.1, 30.8, -0.2, 3.2, z - 0.3, z + 0.3, 0xe8e2d6);
  F.span('metal', 30.8, 31.9, 0, 2.2, 17.75, 17.85, 0x2f4a6a);
  F.span('metal', 30.8, 31.9, 0, 2.2, 22.15, 22.25, 0x2f4a6a);

  // ---- the shed
  const S = { x0: 33, x1: 47, z0: 32, z1: 43.5 };
  for (const x of [S.x0, S.x1]) for (const z of [S.z0, (S.z0 + S.z1) / 2, S.z1]) { F.span('wood', x - 0.12, x + 0.12, 0, 3.4, z - 0.12, z + 0.12, 0x6a5038); b.world.post('shed-post', x, z, 0.18, 3.4); }
  F.span('plaster', S.x0, S.x1, -0.2, 3.0, S.z1 - 0.2, S.z1, block);
  F.quad('metal', [S.x0 - 0.4, 3.5, S.z0 - 0.6], [S.x1 + 0.4, 3.5, S.z0 - 0.6], [S.x1 + 0.4, 3.9, S.z1 + 0.3], [S.x0 - 0.4, 3.9, S.z1 + 0.3], 0x9a9ea0);
  F.quad('metal', [S.x0 - 0.4, 3.49, S.z1 + 0.3], [S.x1 + 0.4, 3.49, S.z1 + 0.3], [S.x1 + 0.4, 3.39, S.z0 - 0.6], [S.x0 - 0.4, 3.39, S.z0 - 0.6], 0x7a7e80);
  // Workbench with vices and tools hung on the back wall.
  F.span('wood', S.x0 + 1, S.x0 + 6, 0, 0.92, S.z1 - 1.0, S.z1 - 0.3, 0x8a6a48);
  b.world.box('bench', S.x0 + 3.5, S.z1 - 0.65, 5, 0.7, { y1: 0.95 });
  batch.small(60, () => {
    for (let i = 0; i < 9; i++) F.span('metal', S.x0 + 1.2 + i * 0.5, S.x0 + 1.3 + i * 0.5, 1.5, 1.9 + r() * 0.5, S.z1 - 0.25, S.z1 - 0.2, pick([0x5a5a5a, 0x8a6a48, 0xb02a2a], r));
    // Timber racks: planks on brackets along the side.
    for (let k = 0; k < 5; k++) F.span('wood', S.x0 + 7, S.x1 - 0.5, 0.4 + k * 0.45, 0.5 + k * 0.45, S.z1 - 1.2, S.z1 - 0.4, vary(0xb08a5a, r, 0.06));
    // Shavings and sawdust on the ground.
    for (let i = 0; i < 30; i++) F.geo('paint', new SphereGeometry(0.06 + r() * 0.06, 5, 3).scale(1, 0.3, 1).translate(S.x0 + 1 + r() * 6, 0.01, S.z1 - 2 - r() * 2.5), 0xe8c890);
  });
  b.world.box('timber-rack', (S.x0 + 7 + S.x1 - 0.5) / 2, S.z1 - 0.8, S.x1 - 7.5 - S.x0, 0.9, { y1: 2.6 });

  // ---- the hull in ribs: keel on blocks, stem and sternpost, frames every 0.6 m, the first planks at the bottom.
  // Points are in the yard's frame (y from the yard's ground): the keel rests on the blocks, the shores hold the sides.
  const H = SPOTS.hull;
  const L = 13;
  const yaw = 0; // bow toward +z (south), along the yard
  const lift = 1.08;
  const P = (s: number, u: number, side: number): [number, number, number] => {
    const p = hullPoint(L, s, u);
    return [H.x + side * p[0], lift + p[1] * 1.25, H.z + p[2]];
  };
  const wood = 0xd2a26a;
  const keelY = lift - 0.42 * 1.25;
  // Keel blocks: stacked baulks, crossed, the keel sitting on them.
  for (let s = 0.08; s < 0.95; s += 0.2) {
    const z = H.z + (s - 0.5) * L;
    const top = keelY - 0.24 + 0.375 * Math.pow(s, 3);
    for (let k = 0, yy = 0; yy < top - 0.02; k++, yy += 0.17) {
      const h = Math.min(0.17, top - yy);
      if (k % 2) F.span('wood', H.x - 0.16, H.x + 0.16, yy, yy + h, z - 0.55, z + 0.55, vary(0x5e4632, r, 0.06));
      else F.span('wood', H.x - 0.55, H.x + 0.55, yy, yy + h, z - 0.16, z + 0.16, vary(0x6a5038, r, 0.06));
    }
  }
  for (let s = 0; s < 1; s += 0.1) {
    const a = P(s, 1, 1); const c = P(s + 0.1, 1, 1);
    F.box('wood', H.x, (a[1] + c[1]) / 2 - 0.1, (a[2] + c[2]) / 2, 0.24, 0.3 + Math.abs(c[1] - a[1]), Math.abs(c[2] - a[2]) + 0.02, 0xc89460, 0, 0);
  }
  // Stem at the bow; a sternpost and the first transom boards at the stern, on the middle line.
  F.rod('wood', [H.x, P(1, 1, 1)[1], P(1, 1, 1)[2]], [H.x, P(1, 0, 1)[1], P(1, 0, 1)[2]], 0.11, 0xc89460, 5);
  F.rod('wood', [H.x, P(0, 1, 1)[1] - 0.1, P(0, 1, 1)[2]], [H.x, P(0, 0, 1)[1] + 0.15, P(0, 0, 1)[2] - 0.15], 0.11, 0xc89460, 5);
  for (const u of [0.95, 0.82, 0.7, 0.58]) F.rod('wood', P(0.012, u, -1), P(0.012, u, 1), 0.07, 0xc89c68, 4);
  for (let s = 0.025; s < 0.99; s += 0.0475) {
    for (const side of [-1, 1]) {
      let prev = P(s, 1, side);
      for (let u = 0.8; u >= -0.001; u -= 0.2) {
        const next = P(s, Math.max(u, 0), side);
        F.rod('wood', prev, next, 0.055, vary(wood, r, 0.04), 4);
        prev = next;
      }
    }
  }
  // Planks: the garboards and the lower strakes, each a board with a seam, seen from inside and out.
  const strakes = [[1.0, 0.88], [0.88, 0.77], [0.77, 0.67], [0.67, 0.58], [0.58, 0.5]] as const;
  for (const [k, [u0, u1]] of strakes.entries()) {
    // The top strake stops short of the ends: the work going on.
    const s0 = k === strakes.length - 1 ? 0.16 : 0.03;
    const s1 = k === strakes.length - 1 ? 0.78 : 0.97;
    const tone = vary(0xd2a878, r, 0.05);
    for (const side of [-1, 1]) {
      for (let s = s0; s < s1 - 0.001; s += 0.04) {
        const e = Math.min(s + 0.04, s1);
        const a = P(s, u0, side); const bb = P(e, u0, side); const c = P(e, u1 + 0.006, side); const d = P(s, u1 + 0.006, side);
        F.quad('wood', a, bb, c, d, tone);
        F.quad('wood', bb, a, d, c, tone.clone().multiplyScalar(0.8));
      }
    }
  }
  // The sheer clamp along the top of the frames.
  for (const side of [-1, 1]) for (let s = 0.0; s < 0.99; s += 0.05) F.rod('wood', P(s, 0, side), P(Math.min(1, s + 0.05), 0, side), 0.06, 0xd0a470, 4);
  b.world.box('hull', H.x, H.z, 5.2, L + 0.6, { y1: 3.2, camera: true });
  // Shores: props from the ground to the turn of the bilge, three a side, footed on a plank.
  for (const side of [-1, 1]) for (const s of [0.2, 0.5, 0.78]) {
    const top = P(s, 0.55, side);
    const foot: [number, number, number] = [H.x + side * 3.0, 0.04, top[2]];
    F.rod('wood', foot, top, 0.06, 0x7a5a3c, 4);
    F.span('wood', foot[0] - 0.2, foot[0] + 0.2, 0, 0.05, foot[2] - 0.35, foot[2] + 0.35, 0x8a6a48);
  }
  // Scaffold planks on trestles along both sides.
  for (const side of [-1, 1]) {
    const x = H.x + side * 3.4;
    F.span('wood', x - 0.3, x + 0.3, 1.2, 1.26, H.z - 5.5, H.z + 5.5, 0xb89a6a);
    for (const z of [H.z - 4.5, H.z, H.z + 4.5]) for (const dx of [-0.25, 0.25]) F.rod('wood', [x + dx, 0, z], [x + dx * 0.4, 1.2, z], 0.04, 0x7a5a3c, 4);
    b.world.box(`scaffold-${side}`, x, H.z, 0.6, 11, { y1: 1.26 });
  }
  // A ladder up to the west scaffold, and shavings and offcuts all round the hull.
  {
    const lx = H.x - 3.4 - 0.9;
    const lz = H.z + 2.2;
    for (const dz of [-0.22, 0.22]) F.rod('wood', [lx, 0, lz + dz], [lx + 0.75, 1.75, lz + dz], 0.03, 0x8a6a48, 4);
    for (let k = 1; k < 6; k++) { const t = k / 6; F.rod('wood', [lx + 0.75 * t, 1.75 * t, lz - 0.22], [lx + 0.75 * t, 1.75 * t, lz + 0.22], 0.018, 0x9a7a52, 4); }
    b.world.box('hull-ladder', lx + 0.35, lz, 0.8, 0.6, { y1: 1.7 });
  }
  batch.small(50, () => {
    for (let i = 0; i < 70; i++) {
      const a = r() * Math.PI * 2;
      const d = 2.2 + r() * 2.6;
      F.geo('paint', new SphereGeometry(0.05 + r() * 0.06, 5, 3).scale(1.4, 0.25, 1).translate(H.x + Math.sin(a) * d * 0.7, 0.01, H.z + Math.cos(a) * d * 1.5), r() < 0.7 ? 0xf0d8a8 : 0xd8b888);
    }
    for (let i = 0; i < 10; i++) F.box('wood', H.x + (r() < 0.5 ? -1 : 1) * (2.4 + r() * 1.5), 0.03, H.z + (r() - 0.5) * 10, 0.12, 0.05, 0.4 + r() * 0.9, vary(0xc8a070, r, 0.08), r() * 3);
  });
  // The work going on at the hull (a generator of its own, so nothing above moves): on the scaffold planks an adze, a
  // mallet, a tin of nails, a saw and a coil of caulking; below them curled shavings heaped where the planks are dressed,
  // a sawhorse with a plank half cut and its sawdust, a bucket of pitch. The men at work are the extras (people.ts).
  batch.small(45, () => {
    const t = rng(809);
    const deck = 1.26;
    for (const side of [-1, 1]) {
      const x = H.x + side * 3.4;
      for (const z of [H.z - 3.2, H.z + 0.6, H.z + 3.8]) {
        const k = Math.floor(t() * 4);
        const zz = z + (t() - 0.5) * 0.8;
        if (k === 0) { // adze: a curved blade on a short haft, lying
          F.box('wood', x, deck + 0.02, zz, 0.035, 0.03, 0.5, 0x8a6038, t());
          F.box('metal', x, deck + 0.025, zz + 0.26, 0.09, 0.02, 0.07, 0x4a4a4a, t());
        } else if (k === 1) { // mallet
          F.box('wood', x, deck + 0.02, zz, 0.03, 0.03, 0.32, 0x9a7048, 0.3);
          F.cylinder('wood', x - 0.04, deck, zz + 0.17, 0.05, 0.14, 0xb89058, 8);
        } else if (k === 2) { // a tin of nails, a few spilled
          F.cylinder('metal', x, deck, zz, 0.07, 0.11, 0x7a7a72, 10);
          for (let n = 0; n < 5; n++) F.box('metal', x + (t() - 0.5) * 0.3, deck + 0.005, zz + (t() - 0.5) * 0.3, 0.006, 0.006, 0.06, 0x5a5a5a, t() * 3);
        } else { // a hand saw
          F.box('metal', x, deck + 0.004, zz, 0.12, 0.004, 0.55, 0x9aa0a4, 0.1);
          F.box('wood', x, deck + 0.02, zz - 0.32, 0.06, 0.035, 0.12, 0x7a4a2a, 0.1);
        }
      }
    }
    // Curled shavings in heaps under the scaffold, where he dresses the planks, and loose ones blown about.
    for (const [hx, hz] of [[H.x - 4.3, H.z - 1.5], [H.x + 4.2, H.z + 2.4], [H.x - 4.1, H.z + 4.2]]) {
      for (let i = 0; i < 26; i++) {
        const a = t() * Math.PI * 2; const d = Math.sqrt(t()) * 0.55;
        const c = new Color(t() < 0.6 ? 0xf0d8a8 : 0xe0c490);
        F.geo('wood', new TorusGeometry(0.035 + t() * 0.03, 0.008, 3, 7, Math.PI * 1.6).rotateX(t() * 3).rotateY(t() * 3).translate(hx + Math.cos(a) * d, 0.03 + (0.55 - d) * 0.12 * t(), hz + Math.sin(a) * d), c);
      }
    }
    // A sawhorse west of the hull's stern, a plank on it half sawn through, sawdust under the cut.
    const sx = H.x - 5.4; const sz = H.z - 5.6;
    for (const dz of [-0.6, 0.6]) for (const dx of [-0.22, 0.22]) F.rod('wood', [sx + dx, 0, sz + dz], [sx + dx * 0.2, 0.62, sz + dz], 0.03, 0x7a5a3c, 4);
    for (const dz of [-0.6, 0.6]) F.span('wood', sx - 0.06, sx + 0.06, 0.6, 0.66, sz + dz - 0.04, sz + dz + 0.04, 0x8a6a48);
    F.span('wood', sx - 0.13, sx + 0.13, 0.66, 0.7, sz - 1.3, sz + 0.25, 0xd8b480);
    F.span('wood', sx - 0.13, sx + 0.13, 0.66, 0.7, sz + 0.3, sz + 1.4, 0xd8b480);
    F.geo('paint', new SphereGeometry(0.3, 8, 4).scale(1, 0.12, 1.3).translate(sx + 0.1, 0.0, sz + 0.28), 0xe8d0a0);
    b.world.box('sawhorse', sx, sz, 0.55, 2.8, { y1: 0.7 });
    // The pitch bucket and its brush.
    F.cylinder('metal', H.x + 3.9, 0, H.z - 4.6, 0.15, 0.28, 0x3a3a3a, 10, 0.17);
    F.cylinder('paint', H.x + 3.9, 0.24, H.z - 4.6, 0.15, 0.02, 0x101010, 10);
    F.rod('wood', [H.x + 3.9, 0.2, H.z - 4.6], [H.x + 4.05, 0.55, H.z - 4.45], 0.012, 0x8a6a48, 4);
  });
  // ---- the trestle at 0.9 m where planks are planed, a plank on it, the plane's nail on a post.
  const T = SPOTS.trestle;
  const top = 0.9;
  F.span('wood', T.x - 0.25, T.x + 0.25, top - 0.06, top, T.z - 1.9, T.z + 1.9, 0x8a6a48);
  for (const z of [T.z - 1.6, T.z + 1.6]) for (const dx of [-0.3, 0.3]) F.rod('wood', [T.x + dx, 0, z], [T.x + dx * 0.3, top - 0.06, z], 0.04, 0x6a5038, 4);
  F.span('wood', T.x - 0.14, T.x + 0.14, top, top + 0.04, T.z - 2.4, T.z + 2.4, 0xe0c090);
  b.world.box('trestle', T.x + 0.05, T.z, 0.45, 4.8, { y1: top + 0.05 });
  F.span('wood', SPOTS.planeNail.x - 0.08, SPOTS.planeNail.x + 0.08, 0, 2.2, SPOTS.planeNail.z - 0.08, SPOTS.planeNail.z + 0.08, 0x6a5038);
  b.world.post('nail-post', SPOTS.planeNail.x, SPOTS.planeNail.z, 0.12, 2.2);
  // Shavings under the trestle.
  batch.small(50, () => { for (let i = 0; i < 40; i++) F.geo('paint', new SphereGeometry(0.05 + r() * 0.05, 5, 3).scale(1, 0.35, 1).translate(T.x + (r() - 0.5) * 1.2, 0.01, T.z + (r() - 0.5) * 4), 0xf0d8a8); });

  // ---- boats: a finished one on stands, one being repaired at the slip.
  const mat = b.own.add(new MeshStandardMaterial({ name: 'rs-yard-boats', vertexColors: true, roughness: 0.6, side: DoubleSide }));
  const finished = new Mesh(boat(9, { topsides: 0xf2f2ee, band: 0x2f6fb3, bottom: 0x2f6fb3, rail: 0x9b6a3a, inside: 0xc8bba0 }, 'fishing', r), mat);
  finished.position.set(68, y + 0.85, 32);
  finished.rotation.y = Math.PI / 2;
  const repair = new Mesh(boat(8, { topsides: 0xb84a33, band: 0xf2efe6, bottom: 0x8a8a80, rail: 0xe6dfcf, inside: 0xcfc4ad }, 'open', r), mat);
  repair.position.set(77, y + 0.3, 17);
  repair.rotation.set(0, Math.PI / 2, -0.06);
  for (const m of [finished, repair]) { m.castShadow = true; m.receiveShadow = true; b.fixed.add(m); }
  for (const dz of [-2.5, 0, 2.5]) for (const s of [-1, 1]) F.rod('wood', [68 + dz, 0, 32 + s * 1.2], [68 + dz, 0.9, 32 + s * 0.7], 0.05, 0x6a5038, 4);
  b.world.box('finished-boat', 68, 32, 9.4, 3.2, { y1: 2.2, camera: true });
  b.world.box('repair-boat', 77, 17, 8.4, 3, { y1: 1.6 });
  // Crates, an oil drum, coils of rope, a stack of timber, a cement mixer's drum.
  batch.small(70, () => {
    for (let i = 0; i < 4; i++) crate(F, 52 + r() * 8, 0, 5 + r() * 4, r, null, r() < 0.5, r() * 3);
    F.cylinder('paint', 72, 0, 41, 0.3, 0.9, 0x2a4a8a, 10);
    F.cylinder('paint', 73, 0, 41.5, 0.3, 0.9, 0xb03a2a, 10);
    for (let k = 0; k < 6; k++) F.span('wood', 50, 62, 0.08 + k * 0.1, 0.16 + k * 0.1, 40 + k * 0.05, 40.5 + k * 0.05, vary(0xb89060, r, 0.06));
  });
  b.world.box('drums', 72.5, 41.2, 1.4, 1, { y1: 1 });
  b.world.box('timber-stack', 56, 40.3, 12.4, 1, { y1: 0.7 });
  // ---- a shade roof over the planing trestle: four posts, a corrugated sheet, a lamp hung from it.
  {
    const R = { x0: 48.6, x1: 53.8, z0: 21.4, z1: 30.8 };
    for (const x of [R.x0, R.x1]) for (const z of [R.z0, R.z1]) { F.span('wood', x - 0.07, x + 0.07, 0, 3.15, z - 0.07, z + 0.07, 0x7a5a3c); b.world.post('shade-roof', x, z, 0.12, 3.1); }
    for (const z of [R.z0, R.z1]) F.span('wood', R.x0 - 0.2, R.x1 + 0.2, 3.0, 3.15, z - 0.06, z + 0.06, 0x7a5a3c);
    for (let i = 0; i < 8; i++) {
      const x0 = R.x0 - 0.4 + i * ((R.x1 - R.x0 + 0.8) / 8);
      const x1 = x0 + (R.x1 - R.x0 + 0.8) / 8;
      const c = i % 3 === 1 ? 0x8a8e90 : 0xa8acae;
      F.quad('metal', [x0, 3.3, R.z0 - 0.5], [x1, 3.3, R.z0 - 0.5], [x1, 3.15, R.z1 + 0.5], [x0, 3.15, R.z1 + 0.5], c);
      F.quad('metal', [x1, 3.29, R.z0 - 0.5], [x0, 3.29, R.z0 - 0.5], [x0, 3.14, R.z1 + 0.5], [x1, 3.14, R.z1 + 0.5], 0x6a6e70);
    }
    F.rod('metal', [51.2, 3.1, 26], [51.2, 2.55, 26], 0.008, 0x333333, 3);
    F.cylinder('metal', 51.2, 2.42, 26, 0.22, 0.14, 0x2f5a3a, 10, 0.04);
    F.box('glow', 51.2, 2.4, 26, 0.12, 0.1, 0.12, new Color(1, 0.85, 0.55), 0, 0);
    b.lamps.push({ at: new Vector3(51.2, y + 2.3, 26), color: 0xffc888, power: 6, reach: 10 });
  }
  // ---- the yard's clutter: timber stacks, paint pots, ropes, an anchor, tarpaulins over the finished boat.
  batch.small(70, () => {
    timberStack(F, 63, 69, 8.5, 4, r);
    timberStack(F, 63.5, 68.5, 10.2, 2, r);
    for (const [px, pz] of [[61.6, 18], [61.9, 18.3], [54.6, 28.6], [47.8, 24.2], [66, 30.2], [74.5, 15.2]]) paintPot(F, px, 0, pz, r);
    for (const [px, pz] of [[70.5, 26.5], [40, 9], [75, 39.5], [64.8, 36.5]]) ropeCoil(F, px, 0, pz, r, 0.28 + r() * 0.12);
    anchor(F, 73.5, 0.02, 9.5, 0.6, 1.1);
    anchor(F, 36.5, 0.02, 12.5, 2.2, 0.8);
    tarp(F, [64.8, 2.55, 32], [70.6, 2.45, 32], 1.1, 0.9, 0x2f6fb3, r);
    tarp(F, [74.6, 1.9, 17.4], [78.2, 1.9, 17.2], 0.9, 0.7, 0x3a7a5a, r);
    netHeap(F, 44, 0, 10.5, 0.9, 0x2f7a5a, r);
    for (let i = 0; i < 6; i++) slatCrate(F, 46 + (i % 3) * 0.7, Math.floor(i / 3) * 0.3, 4.6, r, { turn: 0.1 });
    for (let i = 0; i < 3; i++) slatCrate(F, 70 + i * 0.8, 0, 5.2, r, { plastic: true, turn: (r() - 0.5) * 0.3 });
  });
  b.world.box('yard-timber', 66, 9.3, 6.6, 2.6, { y1: 0.6 });
  b.world.box('yard-crates-w', 46.7, 4.6, 2.2, 0.5, { y1: 0.6 });
  b.world.box('yard-net', 44, 10.5, 2, 2, { y1: 0.4 });
  // A light over the gate and one over the shed.
  b.lamps.push({ at: new Vector3(31.5, y + 3.4, 20), color: 0xffc890, power: 5, reach: 9 });
  b.lamps.push({ at: new Vector3(40, y + 3.2, 38), color: 0xffd8a8, power: 4, reach: 8 });
  return { trestleTop: y + top, hull: { x: H.x, z: H.z, yaw, length: L } };
}
