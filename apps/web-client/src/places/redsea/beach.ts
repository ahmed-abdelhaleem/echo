import { Color, ConeGeometry, CylinderGeometry, Group, Mesh, MeshStandardMaterial, SphereGeometry, DoubleSide, BufferGeometry, Float32BufferAttribute, Vector3 } from 'three';
import { smallBoat } from './smallboat';
import type { OpenBuild } from '../../open/build';
import { beachBall, coolBox, crate, mask, monobloc, surfboard, towelRoll } from './goods';
import { Frame, pick, rng, vary, type Batch } from './kit';
import { BEACH_STEPS as BEACH_STEPS_AT, BLOCKS, ground, SPOTS, TOWN_Y } from './plan';

/**
 * The public beach and the Mamsha above it: straw parasols with plastic chairs under them,
 * the lifeguard's chair, the shade posts, the showers, the dive hut with its fins, tanks and
 * the mask box, the football pitch, boats pulled up on the sand, kites in the wind; on the
 * Mamsha the juice stand, the sweet-potato cart and the microbus stop.
 */

export interface Beach {
  /** Chairs people may sit on: id, place and the way they face. */
  chairs: { id: string; x: number; z: number; yaw: number; kind: 'chair' | 'bench' | 'wall' }[];
  /** The parasols' feet, and the batch-drawn chairs under them (for the extras: families in the shade). */
  parasols: { x: number; z: number }[];
  loose: { x: number; z: number; yaw: number }[];
  update(dt: number, now: number, wind: number): void;
}

const free = (x: number, z: number): boolean => {
  const near = (s: { x: number; z: number }, r: number): boolean => Math.hypot(x - s.x, z - s.z) < r;
  const B = BLOCKS;
  if (x > B.diveHut.x0 - 4 && x < B.diveHut.x1 + 3 && z > B.diveHut.z0 - 4 && z < B.diveHut.z1 + 5) return false;
  if (x > B.pitch.x0 - 2 && x < B.pitch.x1 + 2 && z > B.pitch.z0 - 2 && z < B.pitch.z1 + 2) return false;
  if (x > B.kiteSand.x0 && x < B.kiteSand.x1 && z > B.kiteSand.z0 && z < B.kiteSand.z1) return false;
  if (near(SPOTS.lifeguardChair, 5) || near(SPOTS.shadePost, 4) || near(SPOTS.beachShowers, 4)) return false;
  return ground(x, z) > 0.35;
};

export function buildBeach(batch: Batch, b: OpenBuild): Beach {
  const r = rng(515);
  const F = new Frame(batch, 0, 0, 0, 0);
  const chairs: Beach['chairs'] = [];
  const parasols: Beach['parasols'] = [];
  const loose: Beach['loose'] = [];

  // ---- straw parasols in loose rows, plastic chairs and a low table under each
  const straw = 0xc8a868;
  for (let z = 60; z < 186; z += 7.5) {
    for (let x = 40; x < 88; x += 8) {
      const px = x + (r() - 0.5) * 2.5;
      const pz = z + (r() - 0.5) * 2;
      if (!free(px, pz) || r() < 0.2) continue;
      const y = ground(px, pz);
      F.cylinder('wood', px, y - 0.3, pz, 0.06, 2.75, 0x8a6a48, 6);
      // A thatched cone in two layers, ragged at the rim.
      F.geo('cloth', new ConeGeometry(1.55, 0.75, 12, 1, true).translate(px, y + 2.65, pz), vary(straw, r, 0.08));
      F.geo('cloth', new ConeGeometry(1.15, 0.5, 10, 1, true).translate(px, y + 2.9, pz), vary(straw, r, 0.08));
      b.world.post('parasol', px, pz, 0.12, 2.6);
      parasols.push({ x: px, z: pz });
      batch.small(70, () => {
        const n = 1 + Math.floor(r() * 3);
        for (let k = 0; k < n; k++) {
          const a = r() * Math.PI * 2;
          const cx = px + Math.sin(a) * 0.9;
          const cz = pz + Math.cos(a) * 0.9;
          const yaw = Math.PI / 2 + (r() - 0.5) * 1.2;
          // The kit's photographed plastic chair, placed by the life part; the first fourteen are seats.
          if (chairs.length < 14) chairs.push({ id: `beach-${chairs.length}`, x: cx, z: cz, yaw, kind: 'chair' });
          // The rest are drawn in the batch: the scanned chair is 3.4 k triangles, too many to scatter.
          else { loose.push({ x: cx, z: cz, yaw }); monobloc(F, cx, cz, yaw, pick([0xf2f2ee, 0xf2f2ee, 0xf2f2ee, 0x2f6fb3, 0xe9c23b], r), ground(cx, cz)); }
        }
        if (r() < 0.6) {
          // A round plastic table on its pedestal.
          F.cylinder('paint', px + 0.3, y + 0.5, pz - 0.3, 0.34, 0.03, 0xf2f2ee, 12);
          F.cylinder('paint', px + 0.3, y, pz - 0.3, 0.22, 0.5, 0xe8e8e2, 10, 0.05, false);
        }
        // A towel on the sand, a bag, a cool box.
        if (r() < 0.5) { const tx = px - 1.2; const tz = pz + 0.6; F.quad('cloth', [tx, ground(tx, tz) + 0.02, tz], [tx + 0.8, ground(tx, tz) + 0.02, tz], [tx + 0.8, ground(tx, tz) + 0.02, tz + 1.7], [tx, ground(tx, tz) + 0.02, tz + 1.7], pick([0xd8402f, 0x2f7fc1, 0xe9a23b, 0x24a8a8, 0xb13f7a], r)); }
        if (r() < 0.35) coolBox(F, px + 0.9, y, pz + 0.5, r, r() * 3);
        if (r() < 0.25) towelRoll(F, px - 0.6, ground(px - 0.6, pz - 0.8), pz - 0.8, r, r() * 3);
        if (r() < 0.12) beachBall(F, px + 1.4, ground(px + 1.4, pz - 1), pz - 1, r);
        if (r() < 0.12) surfboard(F, px - 1.5, ground(px - 1.5, pz - 1.2), pz - 1.2, r, r() * 3, 0, 1.1);
      });
    }
  }

  // ---- the lifeguard's chair, tall, facing the water, with its umbrella and a red flag
  {
    const L = SPOTS.lifeguardChair;
    const y = ground(L.x, L.z);
    const C = new Frame(batch, L.x, y, L.z, Math.PI / 2);
    for (const [lx, lz] of [[-0.6, -0.6], [0.6, -0.6], [-0.5, 0.5], [0.5, 0.5]]) C.rod('wood', [lx, 0, lz], [lx * 0.75, 2.0, lz * 0.75], 0.06, 0xf2f2ee, 4);
    C.span('wood', -0.55, 0.55, 2.0, 2.08, -0.5, 0.5, 0xf2f2ee);
    C.span('wood', -0.55, 0.55, 2.08, 2.8, -0.5, -0.42, 0xd8402f);
    for (let k = 0; k < 5; k++) C.span('wood', -0.4, 0.4, 0.4 + k * 0.38, 0.44 + k * 0.38, 0.55, 0.6, 0xf2f2ee);
    C.rod('metal', [0, 2.0, -0.45], [0, 4.0, -0.45], 0.03, 0xd8d8d8);
    C.geo('cloth', new ConeGeometry(1.3, 0.5, 10, 1, true).translate(0, 4.0, -0.45), 0xd8402f);
    C.rod('metal', [0.7, 0, 0.9], [0.7, 5.0, 0.9], 0.03, 0xd8d8d8);
    C.quad('cloth', [0.7, 5.0, 0.9], [0.7, 5.0, 1.8], [0.7, 4.4, 1.8], [0.7, 4.4, 0.9], 0xd8202a);
    b.world.box('lifeguard', L.x, L.z, 1.4, 1.4, { y1: 2.1 });
    // A rescue board leaning on it.
    C.box('paint', 0.9, 1.0, -0.2, 0.5, 2.2, 0.08, 0xe9a23b, 0, 0);
  }

  // ---- the shade post where the sandal was lost: a post with a nail, and two more posts with a cloth between
  {
    const S = SPOTS.shadePost;
    const y = ground(S.x, S.z);
    F.cylinder('wood', S.x, y - 0.3, S.z, 0.09, 3.0, 0x8a6a48, 6);
    F.rod('metal', [S.x - 0.09, y + 1.3, S.z], [S.x - 0.2, y + 1.32, S.z], 0.01, 0x5a5a5a, 3);
    for (const [dx, dz] of [[3.2, 0], [3.2, 3.2], [0, 3.2]]) F.cylinder('wood', S.x + dx, ground(S.x + dx, S.z + dz) - 0.3, S.z + dz, 0.08, 3.0, 0x8a6a48, 6);
    F.quad('cloth', [S.x, y + 2.6, S.z], [S.x + 3.2, y + 2.55, S.z], [S.x + 3.2, y + 2.5, S.z + 3.2], [S.x, y + 2.55, S.z + 3.2], 0xe9c88a);
    for (const [dx, dz] of [[0, 0], [3.2, 0], [3.2, 3.2], [0, 3.2]]) b.world.post('shade-post', S.x + dx, S.z + dz, 0.12, 3);
  }

  // ---- beach showers at the top of the sand
  {
    const S = SPOTS.beachShowers;
    for (const dz of [-1.6, 1.6]) {
      const x = S.x + 0.8;
      const z = S.z + dz;
      const y = ground(x, z);
      F.span('stone', x - 0.6, x + 0.6, y - 0.1, y + 0.08, z - 0.6, z + 0.6, 0xd8d8d0);
      F.rod('metal', [x, y, z], [x, y + 2.4, z], 0.04, 0xc0c4c8);
      F.rod('metal', [x, y + 2.4, z], [x - 0.4, y + 2.4, z], 0.03, 0xc0c4c8);
      F.cylinder('metal', x - 0.45, y + 2.3, z, 0.1, 0.06, 0xc0c4c8, 8);
      b.world.post('shower', x, z, 0.08, 2.4);
    }
  }

  // ---- the dive hut: a timber hut on a deck, its painted board, racks of fins, yellow tanks, the mask box and the bench
  {
    const H = BLOCKS.diveHut;
    const y = ground(H.x0, (H.z0 + H.z1) / 2) + 0.35;
    const D = new Frame(batch, H.x0, y, (H.z0 + H.z1) / 2, -Math.PI / 2);
    const w = H.z1 - H.z0;
    const d = H.x1 - H.x0;
    // Deck on piles, the hut on it, open counter to the west.
    D.span('wood', -w / 2 - 1.2, w / 2 + 1.2, -0.12, 0, -d - 0.6, 2.2, 0xa88a62);
    for (const x of [-w / 2 - 1, w / 2 + 1]) for (const z of [-d, 2]) D.cylinder('wood', x, -1.0, z, 0.1, 0.9, 0x6a5038, 6);
    // A board skirt down into the sand all round, so the deck sits on the beach, and two steps up at the front.
    D.span('wood', -w / 2 - 1.2, w / 2 + 1.2, -1.4, -0.12, 2.1, 2.2, 0x8a6a48);
    D.span('wood', -w / 2 - 1.2, w / 2 + 1.2, -1.4, -0.12, -d - 0.6, -d - 0.5, 0x8a6a48);
    for (const x of [-w / 2 - 1.2, w / 2 + 1.1]) D.span('wood', x, x + 0.1, -1.4, -0.12, -d - 0.6, 2.2, 0x8a6a48);
    D.span('wood', -1, 1, -0.24, -0.18, 2.2, 2.55, 0xa88a62);
    D.span('wood', -1, 1, -0.4, -0.3, 2.55, 2.9, 0xa88a62);
    // Walls of reed matting between light timber posts, whitewashed inside; the front is open above the counter.
    const REED = 0xdcc490;
    const POST = 0xc8a070;
    const INSIDE = 0xf0ebe0;
    D.span('cloth', -w / 2, w / 2, 0, 2.8, -d, -d + 0.08, REED);
    D.span('cloth', -w / 2, -w / 2 + 0.08, 0, 2.8, -d, 0, REED);
    D.span('cloth', w / 2 - 0.08, w / 2, 0, 2.8, -d, 0, REED);
    D.span('plaster', -w / 2 + 0.09, w / 2 - 0.09, 0, 2.8, -d + 0.08, -d + 0.1, INSIDE);
    for (const x of [-w / 2 + 0.09, w / 2 - 0.11]) D.span('plaster', x, x + 0.02, 0, 2.8, -d + 0.1, -0.05, INSIDE);
    for (let x = -w / 2; x <= w / 2 + 0.01; x += w / 4) for (const z of [0, -d]) D.span('wood', Math.min(x, w / 2 - 0.12) - 0.0, Math.min(x, w / 2 - 0.12) + 0.12, 0, 2.95, z - 0.06, z + 0.06, POST);
    // Reed bands tied round the matting.
    for (const yy of [0.9, 1.9]) {
      D.span('wood', -w / 2 - 0.02, w / 2 + 0.02, yy, yy + 0.05, -d - 0.02, -d + 0.1, 0xa88a5a);
      for (const x of [-w / 2 - 0.02, w / 2 - 0.06]) D.span('wood', x, x + 0.08, yy, yy + 0.05, -d, 0, 0xa88a5a);
    }
    // The counter front, painted, and the lintel board with the sign above (the signs part).
    D.span('paint', -w / 2, w / 2, 0, 1.0, -0.1, 0, 0x2f8ab8);
    D.span('paint', -w / 2, w / 2, 0.08, 0.16, -0.0, 0.01, 0xf2efe6);
    D.span('wood', -w / 2, w / 2, 2.3, 2.8, -0.1, 0, POST);
    D.span('wood', -w / 2 - 0.2, w / 2 + 0.2, 0.98, 1.04, -0.4, 0.15, 0xe0c090);
    D.span('plaster', -w / 2 + 0.1, w / 2 - 0.1, 0.01, 0.03, -d + 0.1, -0.1, 0xd8d0c0);
    D.quad('cloth', [-w / 2 - 0.6, 3.3, -d - 0.4], [w / 2 + 0.6, 3.3, -d - 0.4], [w / 2 + 0.6, 2.7, 1.4], [-w / 2 - 0.6, 2.7, 1.4], 0xd8bc80);
    D.quad('cloth', [w / 2 + 0.6, 2.69, 1.4], [-w / 2 - 0.6, 2.69, 1.4], [-w / 2 - 0.6, 3.29, -d - 0.4], [w / 2 + 0.6, 3.29, -d - 0.4], 0xe6d6b0);
    // A ragged fringe of thatch along the front eave.
    for (let x = -w / 2 - 0.6; x < w / 2 + 0.6; x += 0.25) D.tri('cloth', [x, 2.7, 1.4], [x + 0.25, 2.7, 1.4], [x + 0.12, 2.48 + ((x * 7) % 1) * 0.08, 1.46], 0xc8a868);
    for (const x of [-w / 2 - 0.5, w / 2 + 0.5]) D.rod('wood', [x, 0, 1.3], [x, 2.7, 1.3], 0.06, POST, 5);
    // Inside: a lamp under the roof, shelves of masks and snorkels, fins, a wetsuit or two.
    D.span('glow', -1, 1, 2.6, 2.64, -d * 0.5 - 0.2, -d * 0.5 + 0.2, new Color(1, 0.92, 0.75));
    D.box('glow', 0, 2.55, -0.5, 0.18, 0.22, 0.18, new Color(1, 0.86, 0.6), 0, 0);
    batch.small(60, () => {
      // Shelves on the back wall with masks laid on them, snorkels standing in a tin.
      for (const yy of [1.2, 1.7]) {
        D.span('wood', -w / 2 + 0.3, w / 2 - 0.3, yy - 0.03, yy, -d + 0.1, -d + 0.42, 0xe0c090);
        for (let i = 0; i < 7; i++) mask(D, -w / 2 + 0.6 + i * 0.45, yy, -d + 0.26, r, Math.PI);
      }
      for (let i = 0; i < 6; i++) D.rod('paint', [w / 2 - 0.5 + (i % 3) * 0.05, 0.95, -d + 0.4 + Math.floor(i / 3) * 0.05], [w / 2 - 0.48 + (i % 3) * 0.06, 1.4, -d + 0.42], 0.012, pick([0x24a8a8, 0xe9c23b, 0x2a2a2a], r), 4);
      // Fins standing in pairs along the back, toes up.
      for (let i = 0; i < 10; i++) {
        const fx = -w / 2 + 0.5 + i * 0.35;
        const c = pick([0x2a2a2a, 0x2f6fb3, 0xe9c23b, 0x24a8a8], r);
        D.quad('paint', [fx - 0.09, 0.02, -d + 0.5], [fx + 0.09, 0.02, -d + 0.5], [fx + 0.12, 0.75, -d + 0.42], [fx - 0.12, 0.75, -d + 0.42], c);
      }
      // Masks and a logbook on the counter.
      for (let i = 0; i < 3; i++) mask(D, -w / 2 + 0.6 + i * 0.5, 1.04, -0.15, r, 0.3 * i);
      D.box('paint', w / 2 - 0.7, 1.06, -0.18, 0.3, 0.03, 0.22, 0x2a4a6a, 0.2, 0);
      // Yellow tanks in a rack by the door.
      for (let i = 0; i < 7; i++) { D.cylinder('paint', w / 2 + 0.3, 0, -1.5 + i * 0.3, 0.09, 0.62, 0xe9c23b, 8); D.dome('metal', w / 2 + 0.3, 0.62, -1.5 + i * 0.3, 0.09, 0xd8d8d0, 1, true, 8, 2); }
      D.span('wood', w / 2 + 0.15, w / 2 + 0.45, 0.4, 0.46, -1.7, 0.4, 0xc8a070);
      // Wetsuits on a rail along the open side: body, arms and legs, hanging from shoulders on hangers.
      D.rod('metal', [-w / 2 - 0.4, 2.15, 0.45], [-w / 2 - 0.4, 2.15, 1.25], 0.02, 0x9a9a9a, 4);
      D.rod('metal', [w / 2 + 0.4, 2.15, 0.45], [w / 2 + 0.4, 2.15, 1.25], 0.02, 0x9a9a9a, 4);
      D.rod('metal', [-w / 2 - 0.4, 2.15, 0.85], [w / 2 + 0.4, 2.15, 0.85], 0.02, 0x9a9a9a, 4);
      for (let i = 0; i < 6; i++) {
        const sx = -w / 2 + 0.2 + i * 0.62;
        const c = pick([0x1c1c22, 0x1c1c22, 0x1f3a5a, 0x2a2a30], r);
        const trim = pick([0x24a8a8, 0xe9c23b, 0x2f6fb3, 0xd8402f], r);
        const z = 0.85 + (i % 2 ? 0.03 : -0.03);
        D.rod('metal', [sx, 2.15, z], [sx, 2.02, z], 0.008, 0x888888, 3);
        D.quad('cloth', [sx - 0.2, 1.4, z], [sx + 0.2, 1.4, z], [sx + 0.2, 2.0, z], [sx - 0.2, 2.0, z], c);
        D.quad('cloth', [sx - 0.2, 1.85, z + 0.004], [sx + 0.2, 1.85, z + 0.004], [sx + 0.2, 1.95, z + 0.004], [sx - 0.2, 1.95, z + 0.004], trim);
        for (const s2 of [-1, 1]) {
          D.quad('cloth', [sx + s2 * 0.2, 1.45, z], [sx + s2 * 0.3, 1.45, z], [sx + s2 * 0.27, 1.98, z], [sx + s2 * 0.2, 1.98, z], c);
          D.quad('cloth', [sx + s2 * 0.02, 0.62, z], [sx + s2 * 0.19, 0.62, z], [sx + s2 * 0.2, 1.4, z], [sx + s2 * 0.01, 1.4, z], c);
        }
      }
      // Kayaks and boards on the sand beside the deck.
      for (let i = 0; i < 2; i++) D.geo('paint', new SphereGeometry(0.4, 10, 5).scale(1, 0.4, 4.2).translate(w / 2 + 2.2 + i * 1.0, -0.2, -1.5), i ? 0xe9a23b : 0xd8402f);
      for (let i = 0; i < 3; i++) surfboard(D, -w / 2 - 1.6 - i * 0.6, -0.35, -1.0, r, 0.05 * i, 0);
    });
    b.world.box('dive-hut', (H.x0 + H.x1) / 2, (H.z0 + H.z1) / 2, d, w, { y1: 3.3, camera: true });
    b.world.box('dive-hut-counter', H.x0 - 0.15, (H.z0 + H.z1) / 2, 0.5, w, { y1: 1.05 });
    // The mask box on the deck by the counter, and the bench in front.
    const M = SPOTS.hutMaskBox;
    F.box('wood', M.x + 0.4, ground(M.x, M.z) + 0.7, M.z, 0.7, 0.6, 0.5, 0x3a8ab0, 0, 0);
    F.box('wood', M.x + 0.4, ground(M.x, M.z) + 1.02, M.z, 0.74, 0.04, 0.54, 0xf2f2ee, 0, 0);
    b.world.box('mask-box', M.x + 0.4, M.z, 0.7, 0.5, { y1: 1.05 });
    const Bn = SPOTS.hutBench;
    F.span('wood', Bn.x - 0.25, Bn.x + 0.25, ground(Bn.x, Bn.z), ground(Bn.x, Bn.z) + 0.45, Bn.z - 1.0, Bn.z + 1.0, 0x8a6a48);
    b.world.box('hut-bench', Bn.x, Bn.z, 0.5, 2, { y1: 0.47 });
    chairs.push({ id: 'hut-bench', x: Bn.x, z: Bn.z, yaw: -Math.PI / 2, kind: 'bench' });
    b.lamps.push({ at: new Vector3(H.x0 - 1, y + 2.6, (H.z0 + H.z1) / 2), color: 0xffe0b0, power: 6, reach: 11 });
    b.lamps.push({ at: new Vector3(H.x0 + 2, y + 2.2, (H.z0 + H.z1) / 2), color: 0xffe0b0, power: 3, reach: 5, glow: false });
  }

  // ---- the football pitch: goals of white posts, lines drawn in the sand
  {
    const P = BLOCKS.pitch;
    const cx = (P.x0 + P.x1) / 2;
    for (const z of [P.z0, P.z1]) {
      const y = ground(cx, z);
      for (const dx of [-1.6, 1.6]) { F.rod('metal', [cx + dx, y - 0.2, z], [cx + dx, y + 1.8, z], 0.05, 0xf2f2ee); b.world.post('goal', cx + dx, z, 0.08, 1.8); }
      F.rod('metal', [cx - 1.6, y + 1.8, z], [cx + 1.6, y + 1.8, z], 0.05, 0xf2f2ee);
      // The net: cords from the bar down to pegs behind, and three across. A sheet of cloth here reads as a board.
      const back = z + (z === P.z0 ? -0.8 : 0.8);
      batch.small(70, () => {
        for (let i = 0; i <= 8; i++) { const x = cx - 1.6 + i * 0.4; F.rod('cloth', [x, y + 1.8, z], [x, y + 0.02, back], 0.008, 0xe8e6de, 3); }
        for (const t of [0.25, 0.5, 0.75, 1]) F.rod('cloth', [cx - 1.6, y + 1.8 * (1 - t), z + (back - z) * t], [cx + 1.6, y + 1.8 * (1 - t), z + (back - z) * t], 0.008, 0xe8e6de, 3);
      });
    }
    for (const [a, c] of [[[P.x0, P.z0], [P.x1, P.z0]], [[P.x1, P.z0], [P.x1, P.z1]], [[P.x1, P.z1], [P.x0, P.z1]], [[P.x0, P.z1], [P.x0, P.z0]], [[P.x0, (P.z0 + P.z1) / 2], [P.x1, (P.z0 + P.z1) / 2]]]) {
      const n = 20;
      for (let i = 0; i < n; i++) {
        const x0 = a[0] + ((c[0] - a[0]) * i) / n; const z0 = a[1] + ((c[1] - a[1]) * i) / n;
        const x1 = a[0] + ((c[0] - a[0]) * (i + 0.8)) / n; const z1 = a[1] + ((c[1] - a[1]) * (i + 0.8)) / n;
        const nx = -(z1 - z0); const nz = x1 - x0; const l = Math.hypot(nx, nz) * 12;
        F.quad('paint', [x0 + nx / l, ground(x0, z0) + 0.015, z0 + nz / l], [x1 + nx / l, ground(x1, z1) + 0.015, z1 + nz / l], [x1 - nx / l, ground(x1, z1) + 0.015, z1 - nz / l], [x0 - nx / l, ground(x0, z0) + 0.015, z0 - nz / l], 0xe8e0cc);
      }
    }
  }

  // ---- boats pulled up on the sand, a few crates and a coil of rope
  {
    const mat = b.own.add(new MeshStandardMaterial({ name: 'rs-beach-boats', vertexColors: true, roughness: 0.6, side: DoubleSide }));
    for (const [x, z, yaw, L] of [[82, 64, 1.3, 5.5], [86, 92, 1.7, 6], [84, 172, 1.4, 5]] as const) {
      const m = new Mesh(smallBoat(L, pick([{ topsides: 0xf2f2ee, band: 0x2f6fb3, bottom: 0x2f6fb3, rail: 0x9b6a3a, inside: 0xc8bba0 }, { topsides: 0x3a86c8, band: 0xf2efe6, bottom: 0x7d2a20, rail: 0xf2efe6, inside: 0xd8cfbc }], r), r), mat);
      m.position.set(x, ground(x, z) + 0.3, z);
      m.rotation.set(0, yaw, 0.12);
      m.castShadow = true;
      m.receiveShadow = true;
      b.fixed.add(m);
      b.world.box(`beach-boat-${z}`, x, z, L * 0.4, L, { yaw, y1: 1 });
    }
    batch.small(60, () => { for (let i = 0; i < 4; i++) crate(F, 80 + r() * 4, ground(81, 70 + i * 6), 68 + i * 6, r, null, true, r() * 3); });
  }

  // ---- the Mamsha: juice stand, sweet-potato cart, chairs along the wall, the microbus stop
  {
    const J = BLOCKS.juiceStand;
    const y = TOWN_Y;
    // Its counter faces north up the Mamsha (local +z is world -z); the seller stands inside.
    const S = new Frame(batch, (J.x0 + J.x1) / 2, y, J.z0, Math.PI);
    const w = J.x1 - J.x0;
    const d = J.z1 - J.z0;
    S.span('wood', -w / 2, w / 2, 0, 1.0, -0.1, 0.3, 0x2f8a5a);
    S.span('stone', -w / 2 - 0.05, w / 2 + 0.05, 1.0, 1.05, -0.15, 0.35, 0xf2efe6);
    // Painted boards, not bare wood: the back is what the whole south Mamsha sees of the stand.
    S.span('paint', -w / 2, w / 2, 0, 2.6, -d, -d + 0.15, 0xe9c23b);
    for (const x of [-w / 2, w / 2 - 0.12]) S.span('paint', x, x + 0.12, 0, 2.6, -d, 0.3, 0xe9c23b);
    S.span('paint', -w / 2 - 0.3, w / 2 + 0.3, 2.6, 2.75, -d - 0.2, 0.8, 0xd8402f, 0);
    S.span('paint', -w / 2, w / 2, 0, 0.9, -d - 0.012, -d, 0x2f8a5a);
    S.span('paint', -1.0, 1.0, 1.25, 2.25, -d - 0.014, -d, 0xf2efe6);
    for (const [i, c] of [0xf08a24, 0xd23a2a, 0x8cbf3a, 0xf2c94a].entries()) S.geo('paint', new CylinderGeometry(0.17, 0.17, 0.012, 14).rotateX(Math.PI / 2).translate(-0.66 + i * 0.44, 1.75, -d - 0.02), c);
    batch.small(60, () => {
      for (const [x, k] of [[-1.1, 0], [-1.1, 1], [-0.4, 0], [0.9, 0], [0.9, 1], [0.9, 2]]) S.box('paint', x, 0.15 + k * 0.3, -d - 0.32, 0.6, 0.28, 0.4, pick([0xd8402f, 0x2f6fb3, 0x3a9a5a], r), 0.1 * k);
    });
    // Fruit in nets hanging at the front, glasses, the blender, the big sahlab pot steaming.
    batch.small(70, () => {
      for (let i = 0; i < 7; i++) {
        const x = -w / 2 + 0.3 + i * 0.42;
        S.rod('metal', [x, 2.6, 0.6], [x, 2.25, 0.6], 0.005, 0x333333, 3);
        S.geo('paint', new SphereGeometry(0.13, 6, 4).scale(1, 1.3, 1).translate(x, 2.1, 0.6), pick([0xf08a24, 0x8cbf3a, 0xf2c94a, 0xd23a2a], r));
      }
      for (let i = 0; i < 6; i++) S.cylinder('glass', -w / 2 + 0.3 + i * 0.25, 1.05, 0.1, 0.035, 0.12, i % 2 ? new Color(0.7, 0.1, 0.15).multiplyScalar(0.6) : new Color(0.9, 0.8, 0.6).multiplyScalar(0.5), 6);
      S.cylinder('metal', 0.9, 1.05, -0.4, 0.22, 0.32, 0xc0c4c8, 10);
      S.cylinder('metal', -0.8, 1.05, -0.4, 0.09, 0.3, 0x3a3a3a, 8);
      // A chalk board of what there is: sahlab, karkadeh, juice (the sign is placed by the signs part).
    });
    S.span('glow', -w / 2 + 0.2, w / 2 - 0.2, 2.5, 2.55, -d * 0.5, -d * 0.5 + 0.3, new Color(1, 0.92, 0.75));
    // The counter, the back and the two sides block; the inside is the seller's.
    const cx = (J.x0 + J.x1) / 2;
    // To the roof for the camera (nobody walks through a counter anyway): a camera that follows her past the open front
    // otherwise ends up inside the stand, looking at the back of its yellow boards.
    b.world.box('juice-counter', cx, J.z0 - 0.1, w, 0.36, { y1: y + 2.8, camera: true });
    b.world.box('juice-back', cx, J.z1 - 0.08, w + 0.1, 0.2, { y1: y + 2.8, camera: true });
    b.world.box('juice-crates', cx - 0.1, J.z1 + 0.32, 2.8, 0.45, { y1: 0.9 });
    b.world.box('juice-side-w', J.x0 + 0.06, (J.z0 + J.z1) / 2 + 0.1, 0.14, d - 0.2, { y1: y + 2.8, camera: true });
    b.world.box('juice-side-e', J.x1 - 0.06, (J.z0 + J.z1) / 2 + 0.1, 0.14, d - 0.2, { y1: y + 2.8, camera: true });
    b.lamps.push({ at: new Vector3(cx, y + 2.3, J.z0 - 0.5), color: 0xffd8a0, power: 4, reach: 8 });
    // The sweet-potato cart: a metal oven drum on wheels with a chimney and glowing coals.
    const B = SPOTS.batataCart;
    const C = new Frame(batch, B.x, y, B.z, 0);
    C.span('wood', -0.6, 0.6, 0.7, 0.8, -0.9, 0.9, 0x6a5038);
    for (const dz of [-0.6, 0.6]) C.geo('paint', new CylinderGeometry(0.35, 0.35, 0.08, 12).rotateZ(Math.PI / 2).translate(0.62, 0.35, dz), 0x2a2a2a);
    C.geo('metal', new CylinderGeometry(0.35, 0.35, 1.3, 12).rotateX(Math.PI / 2).translate(0, 1.15, 0), 0x4a4a4a);
    C.span('glow', -0.2, 0.2, 0.95, 1.05, -0.5, 0.5, new Color(1, 0.4, 0.1));
    C.cylinder('metal', 0, 1.45, -0.5, 0.06, 1.2, 0x3a3a3a, 6);
    b.world.box('batata-cart', B.x, B.z, 1.2, 2, { y1: 1.5 });
    b.lamps.push({ at: new Vector3(B.x, y + 1.2, B.z), color: 0xff8a40, power: 2.5, reach: 5, glow: false });
    // Plastic chairs along the sea wall where families sit, a few tables.
    for (let z = 124; z < 142; z += 1.3) {
      if (Math.abs(z - SPOTS.knotWall.z) < 1.2 || (z > J.z0 - 1 && z < J.z1 + 1)) continue;
      chairs.push({ id: `mamsha-${chairs.length}`, x: 29.1, z, yaw: -Math.PI / 2 + (r() - 0.5) * 0.3, kind: 'chair' });
    }
    // The sea wall itself seats people further south (sea-shift: the wall at (29, 148)).
    for (let z = 144; z < 160; z += 1.2) chairs.push({ id: `wall-${z.toFixed(1)}`, x: 29.6, z, yaw: -Math.PI / 2, kind: 'wall' });
    // And along the rest of its length, between the steps: people sit on it facing the sea or the street.
    for (let z = 62; z < 178; z += 2.6) {
      if ((z > 122 && z < 161) || BEACH_STEPS_AT.some((st) => Math.abs(z - st) < 2.6)) continue;
      chairs.push({ id: `wall-${z.toFixed(1)}`, x: 29.6, z, yaw: -Math.PI / 2, kind: 'wall' });
    }
    // The microbus stop: a shelter with a bench.
    const T = SPOTS.busStop;
    const Q = new Frame(batch, T.x, y, T.z, -Math.PI / 2);
    for (const x of [-1.6, 1.6]) Q.rod('metal', [x, 0, 0], [x, 2.6, 0], 0.05, 0x3a5a7a);
    Q.span('metal', -1.9, 1.9, 2.6, 2.7, -0.4, 1.2, 0x3a5a7a, 0);
    Q.span('wood', -1.4, 1.4, 0.42, 0.47, -0.1, 0.3, 0x8a6a48);
    b.world.box('bus-stop', T.x - 0.1, T.z, 0.6, 3.4, { y1: 0.5 });
  }

  // ---- kites over the open sand when the wind is up: on strings to children's hands, swaying
  const kites = new Group();
  kites.name = 'kites';
  const kiteMat = b.own.add(new MeshStandardMaterial({ name: 'rs-kites', vertexColors: true, roughness: 0.7, side: DoubleSide }));
  const kiteGeo = (c: number): BufferGeometry => {
    const col = new Color(c);
    const tail = new Color(0xf2f2ee);
    const g = new BufferGeometry();
    const p = [0, 0.7, 0, -0.45, 0, 0, 0, -0.55, 0, 0, 0.7, 0, 0, -0.55, 0, 0.45, 0, 0, 0, -0.55, 0, 0.06, -1.6, 0, -0.06, -1.6, 0];
    g.setAttribute('position', new Float32BufferAttribute(p, 3));
    g.setAttribute('color', new Float32BufferAttribute([...[0, 1, 2, 3, 4, 5].flatMap((i) => (i < 3 ? [col.r, col.g, col.b] : [col.r * 0.8, col.g * 0.8, col.b * 0.8])), ...[0, 1, 2].flatMap(() => [tail.r, tail.g, tail.b])], 3));
    g.computeVertexNormals();
    return g;
  };
  const flying: { mesh: Mesh; x: number; z: number; h: number; phase: number }[] = [];
  for (const [i, [x, z]] of [[58, 176], [66, 170], [52, 168], [70, 180]].entries()) {
    const m = new Mesh(kiteGeo(pick([0xd8402f, 0xe9c23b, 0x2f7fc1, 0xb13f7a, 0x24a8a8], r)), kiteMat);
    m.position.set(x - 14, 14 + i * 2, z + 6);
    kites.add(m);
    flying.push({ mesh: m, x, z, h: 14 + i * 2.5, phase: r() * 6 });
  }
  b.scene.add(kites);
  return {
    chairs, parasols, loose,
    update: (_dt, now, wind) => {
      kites.visible = wind > 0.3;
      if (!kites.visible) return;
      for (const k of flying) {
        // Downwind (the north wind blows toward +z) and up; swaying and dipping.
        k.mesh.position.set(k.x - 4 + Math.sin(now * 0.7 + k.phase) * 2.2, k.h + Math.sin(now * 1.1 + k.phase) * 1.2, k.z + 14 + Math.sin(now * 0.4 + k.phase) * 1.5);
        k.mesh.rotation.set(-0.5, Math.PI + Math.sin(now * 0.9 + k.phase) * 0.4, Math.sin(now * 1.3 + k.phase) * 0.35);
      }
    },
  };
}
