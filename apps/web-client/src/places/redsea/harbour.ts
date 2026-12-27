import { Color, DoubleSide, Mesh, MeshStandardMaterial, TorusGeometry, Vector3, type BufferGeometry } from 'three';
import { boat, buoy, LIVERIES, type Livery } from '../../open/boats';
import type { OpenBuild } from '../../open/build';
import type { Water } from '../../open/water';
import { crate, netHeap, slatCrate } from './goods';
import { Frame, pick, rng, type Batch } from './kit';
import { smallBoat } from './smallboat';
import { QUAY_Y, SLIP, SPOTS } from './plan';

/**
 * The fishing harbour: blue-and-white wooden boats moored stern-to along the quay and inside the
 * moles, dive boats at the south mole, the small boat on the slip, bollards and their ropes,
 * nets, fish boxes and fuel drums on the quay, and the buoys out on the lagoon. Boats ride the
 * swell; they are the only things here that move.
 */

/** Blue and white above all: the Red Sea's working boats. */
const SEA_LIVERIES: readonly Livery[] = [
  { topsides: 0xf2f2ee, band: 0x2f6fb3, bottom: 0x8a2f22, rail: 0x2f6fb3, inside: 0xc8bba0 },
  { topsides: 0x3a86c8, band: 0xf2efe6, bottom: 0x7d2a20, rail: 0xf2efe6, inside: 0xd8cfbc },
  { topsides: 0xf2f2ee, band: 0xc23b2e, bottom: 0x1f3242, rail: 0x9b6a3a, inside: 0xd2c6ac },
  { topsides: 0xf3f1ea, band: 0x1f8fa0, bottom: 0x8a3224, rail: 0x1f4f74, inside: 0xd6caa8 },
  LIVERIES[0], LIVERIES[5],
];

export interface Moored { mesh: Mesh; x: number; z: number; yaw: number; roll: number; phase: number; float: boolean }
export interface Harbour {
  boats: Moored[];
  /** Sayed's small boat on the slip: the sea-wind moment pushes it off. */
  slipBoat: Moored;
  /** Captain Fathy's boat, whose deck he speaks from. */
  fathy: Moored;
  update(now: number, camera: Vector3): void;
}

export function buildHarbour(batch: Batch, b: OpenBuild, sea: Water): Harbour {
  const r = rng(404);
  const material = b.own.add(new MeshStandardMaterial({ name: 'rs-boats', vertexColors: true, roughness: 0.6, metalness: 0.05, side: DoubleSide, envMapIntensity: 0.7 }));
  const boats: Moored[] = [];
  const add = (g: BufferGeometry, x: number, z: number, yaw: number, float = true): Moored => {
    const mesh = new Mesh(g, material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.position.set(x, 0, z);
    mesh.rotation.y = yaw;
    mesh.name = 'boat';
    b.scene.add(mesh);
    const m: Moored = { mesh, x, z, yaw, roll: 0.012 + r() * 0.02, phase: r() * 10, float };
    boats.push(m);
    return m;
  };
  const F = new Frame(batch, 0, 0, 0, 0);
  // Along the quay, stern to it, bows east; a gap at the slip and at Fathy's berth.
  let fathy: Moored | null = null;
  for (let z = -95; z < -12; z += 4.6) {
    if (z > SLIP.z0 - 2.5 && z < SLIP.z1 + 2) continue;
    const big = r() < 0.55;
    const L = big ? 10 + r() * 4 : 6 + r() * 2.5;
    const at = Math.abs(z - SPOTS.fathyDeck.z) < 2.4;
    const x = 60.4 + L / 2 + 0.3;
    const m = add(at || big ? boat(at ? 12.5 : L, at ? SEA_LIVERIES[0] : pick(SEA_LIVERIES, r), 'fishing', r) : smallBoat(L, pick(SEA_LIVERIES, r), r), at ? 66.9 : x, at ? SPOTS.fathyDeck.z : z, Math.PI / 2);
    if (at) fathy = m;
    // Two stern lines to the bollards.
    for (const dz of [-1.1, 1.1]) F.rod('metal', [59.5, QUAY_Y + 0.35, m.z + dz * 1.3], [m.x - (at ? 12.5 : L) / 2 + 0.2, 0.7, m.z + dz * 0.6], 0.02, 0xc8b88a, 3);
  }
  if (!fathy) fathy = boats[0];
  // Inside the north mole, side-on.
  for (let x = 74; x < 132; x += 13) add(boat(9 + r() * 3, pick(SEA_LIVERIES, r), 'fishing', r), x, -94.6, Math.PI / 2 + (r() - 0.5) * 0.1);
  // Dive boats at the south mole: long, white, a canopy over the deck.
  for (let x = 72; x < 118; x += 16) {
    const g = boat(15, { topsides: 0xf4f4f0, band: 0x1f6fa0, bottom: 0x1f3242, rail: 0xd8d8d0, inside: 0xd6caa8 }, 'fishing', r);
    add(g, x, -14.8, -Math.PI / 2);
    // Canopy frame and cloth on the deck, and yellow tanks: drawn fixed, close enough to the bobbing hull.
    const C = new Frame(batch, x, 0, -14.8, -Math.PI / 2);
    C.span('cloth', -1.8, 1.8, 2.7, 2.78, -4.5, 3.5, 0x2f8ab8);
    for (const lx of [-1.7, 1.7]) for (const lz of [-4.3, 3.3]) C.rod('metal', [lx, 1.1, lz], [lx, 2.7, lz], 0.03, 0xd8d8d8);
    for (let i = 0; i < 6; i++) C.cylinder('paint', -1.2 + i * 0.45, 0.85, -3.5, 0.09, 0.65, 0xe9c23b, 6);
  }
  // Two at anchor in the basin.
  add(smallBoat(8, pick(SEA_LIVERIES, r), r), 96, -60, 0.6);
  add(boat(11, pick(SEA_LIVERIES, r), 'fishing', r), 112, -44, 2.1);
  // Sayed's boat on the slip belongs to the story (stories/redsea/wind.ts pushes it off and brings it back):
  // the place keeps only the ring its painter is tied to, and a handle that is never drawn.
  const slipBoat = add(smallBoat(5.2, SEA_LIVERIES[1], r), (SLIP.x0 + SLIP.x1) / 2 + 1.5, (SLIP.z0 + SLIP.z1) / 2, Math.PI / 2, false);
  slipBoat.mesh.visible = false;
  F.geo('metal', new TorusGeometry(0.12, 0.025, 4, 10).translate(SPOTS.slipRing.x, QUAY_Y + 0.08, SPOTS.slipRing.z), 0x6a5a4a);

  // Bollards along the quay edge.
  for (let z = -98; z < -8; z += 6) {
    if (z > SLIP.z0 - 1 && z < SLIP.z1 + 1) continue;
    F.cylinder('metal', 59.5, QUAY_Y, z, 0.2, 0.45, 0x2a2a2a, 8, 0.16);
    F.cylinder('metal', 59.5, QUAY_Y + 0.45, z, 0.26, 0.08, 0x2a2a2a, 8);
    b.world.post('bollard', 59.5, z, 0.3, 0.55);
  }
  // The named bollard of the photo moment, a little in from the edge, with Gaber's crate and his net.
  const B = SPOTS.bollard;
  F.cylinder('metal', B.x, QUAY_Y, B.z, 0.22, 0.5, 0x2a2a2a, 8, 0.18);
  F.cylinder('metal', B.x, QUAY_Y + 0.5, B.z, 0.28, 0.08, 0x2a2a2a, 8);
  b.world.post('bollard-photo', B.x, B.z, 0.32, 0.6);
  // Nets: heaps of green, blue and orange mesh, floats strung through them.
  const net = (x: number, z: number, s: number, c: number): void => netHeap(F, x, QUAY_Y, z, s, c, r);
  batch.small(80, () => {
    net(55.5, -26.5, 1.1, 0x2f7a5a);
    net(54.2, -36.5, 0.9, 0x2f6fb3);
    net(50, -62, 1.3, 0xd86a2a);
    net(52, -18, 1.0, 0x2f7a5a);
    net(46, -14, 0.9, 0x5a8a3a);
    // A net laid out for mending in front of Gaber's crate.
    F.quad('cloth', [55.3, QUAY_Y + 0.02, -29.4], [57.2, QUAY_Y + 0.02, -29.4], [57.4, QUAY_Y + 0.02, -27.4], [55.1, QUAY_Y + 0.02, -27.6], 0x3a8a6a);
    // Fish boxes, crates and drums along the quay.
    for (let i = 0; i < 16; i++) {
      const z = -96 + r() * 86;
      if (Math.abs(z - SPOTS.bollard.z) < 3 || (z > SLIP.z0 - 3 && z < SLIP.z1 + 3)) continue;
      const x = 52 + r() * 5;
      const turn = (r() - 0.5) * 0.3;
      for (let k = 0; k < 1 + Math.floor(r() * 3); k++) slatCrate(F, x, QUAY_Y + k * 0.29, z, r, { plastic: true, colour: k % 2 ? 0x2f6fb3 : 0x3a7ac0, w: 0.8, h: 0.28, d: 0.5, turn: turn + (r() - 0.5) * 0.08 });
      b.world.post('fish-boxes', x, z, 0.5, 1);
    }
    for (const [x, z] of [[48, -40], [47, -41.2], [44, -20]]) { F.cylinder('paint', x, QUAY_Y, z, 0.3, 0.9, pick([0x2f6fb3, 0xc23b2e, 0x2a2a2a], r), 10); b.world.post('drum', x, z, 0.32, 0.9); }
  });
  // Gaber's crates: the morning one by the slip, the afternoon one by the bollard; and the next crate for Sayed.
  for (const s of [SPOTS.gaberCrateMorning, SPOTS.gaberCrate, SPOTS.sayedCrate]) crate(new Frame(batch, s.x, QUAY_Y, s.z, s.yaw ?? 0), 0, 0, 0, () => 0.3, null, true);

  // Out on the lagoon: the orange marker float, the reef buoy and the channel buoys past the drop-off.
  const buoys: [number, number, number, number][] = [[SPOTS.markerFloat.x, SPOTS.markerFloat.z, 0xf07a2a, 0.35], [SPOTS.reefBuoy.x, SPOTS.reefBuoy.z, 0xf2f2ee, 0.45]];
  for (let z = 60; z <= 180; z += 30) buoys.push([205, z, 0xe9c23b, 0.5]);
  for (const [x, z, c, rr] of buoys) add(buoy(c, rr), x, z, 0);

  // Lights on the boats at night: a white bulb at each wheelhouse.
  for (const m of boats) if (m.float) F.box('glow', m.x, 2.0, m.z, 0.12, 0.12, 0.12, new Color(1, 0.95, 0.8), 0, 0);

  const pos = new Vector3();
  return {
    boats, slipBoat, fathy,
    update: (now, camera) => {
      for (const m of boats) {
        if (!m.float) continue;
        pos.set(m.x, 0, m.z);
        if (pos.distanceToSquared(camera) > 260 * 260) continue;
        m.mesh.position.y = sea.surfaceY(m.x, m.z, now) - 0.02;
        m.mesh.rotation.z = Math.sin(now * 0.9 + m.phase) * m.roll;
        m.mesh.rotation.x = Math.sin(now * 0.6 + m.phase * 1.7) * m.roll * 0.5;
      }
    },
  };
}
