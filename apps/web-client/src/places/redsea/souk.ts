import { Color, SphereGeometry, Vector3 } from 'three';
import type { OpenBuild } from '../../open/build';
import { counter, display, hanging, sack, shelves } from './goods';
import { house } from './houses';
import { Frame, pick, rng, type Batch } from './kit';
import { bulbs } from './light';
import { BLOCKS, ground, SPOTS } from './plan';

/**
 * The covered souk lane (z = -95, x -80..10): beams across at 3.6 m carrying sheets of cloth
 * and corrugated iron with light between them, goods hanging from the beams, strings of
 * bulbs, and Amm Ramzy's shop of spices and towels at (-40, -93.2) with its ledge.
 */
export function buildSouk(batch: Batch, b: OpenBuild): void {
  const L = BLOCKS.soukLane;
  const y = ground(-35, -95);
  const r = rng(95);
  const F = new Frame(batch, 0, y, 0, 0);
  const top = 3.7;
  // Beams across the lane every 2.2 m, resting on brackets in the walls.
  for (let x = L.x0 + 1; x < L.x1; x += 2.2) {
    F.span('wood', x - 0.07, x + 0.07, top, top + 0.14, L.z0 - 0.3, L.z1 + 0.3, 0x5a4030);
    // Every other bay: something hangs from the beam.
    if (Math.round(x) % 2 === 0) batch.small(55, () => hanging(F, x - 0.9, x + 0.9, (L.z0 + L.z1) / 2 + (r() - 0.5) * 1.2, top - 0.05, r, pick(['lamps', 'towels', 'souvenir', 'clothes', 'household'] as const, r)));
  }
  // The cover: patched sheets with gaps where the sun gets through in stripes.
  for (let x = L.x0; x < L.x1; x += 2.6 + r() * 1.4) {
    const w = 1.6 + r() * 1.6;
    const tilt = (r() - 0.5) * 0.25;
    const kind = r() < 0.55 ? 'cloth' : 'metal';
    const c = kind === 'cloth' ? pick([0xc8a878, 0xb8483a, 0x2f6b8a, 0xd8c8a0, 0x6a8a4a], r) : 0x9a9ea0;
    F.quad(kind, [x, top + 0.16 + tilt, L.z0 - 0.4], [x + w, top + 0.16 - tilt, L.z0 - 0.4], [x + w, top + 0.2 - tilt, L.z1 + 0.4], [x, top + 0.2 + tilt, L.z1 + 0.4], c);
    F.quad(kind, [x + w, top + 0.15 - tilt, L.z0 - 0.4], [x, top + 0.15 + tilt, L.z0 - 0.4], [x, top + 0.19 + tilt, L.z1 + 0.4], [x + w, top + 0.19 - tilt, L.z1 + 0.4], new Color(c).multiplyScalar(0.7));
  }
  // Bulbs along the lane, and a lamp at each end.
  bulbs(batch, b, [L.x0, y + 3.4, (L.z0 + L.z1) / 2], [(L.x0 + L.x1) / 2, y + 3.4, (L.z0 + L.z1) / 2], 0.8, 0xffc27a, 6);
  bulbs(batch, b, [(L.x0 + L.x1) / 2, y + 3.4, (L.z0 + L.z1) / 2], [L.x1, y + 3.4, (L.z0 + L.z1) / 2], 0.8, 0xffc27a, 6);
  // An arch over the lane's east end, where it meets the corniche side, with its name board (placed by the signs part).
  for (const z of [L.z0 - 0.4, L.z1 + 0.4]) F.span('plaster', L.x1 - 0.2, L.x1 + 0.5, 0, 4.6, z - 0.35, z + 0.35, 0xd8c7a8);
  F.span('plaster', L.x1 - 0.2, L.x1 + 0.5, 4.0, 4.8, L.z0 - 0.75, L.z1 + 0.75, 0xd8c7a8);
  for (const z of [L.z0 - 0.4, L.z1 + 0.4]) b.world.post('lane-arch', L.x1 + 0.15, z, 0.4, 4.6);

  // Amm Ramzy's shop: spices in open sacks, towels hanging, a ledge at hand height by the door.
  const R = SPOTS.ramzyShop;
  house(batch, { x: R.x, z: R.z, y, yaw: Math.PI, w: 7, d: 7.2, storeys: 2, seed: 4040, ground: 'shop', shop: 'spice', colour: 0xe6a58c, out: 0.5, plain: true });
  b.world.box('ramzy', R.x, R.z + 3.6, 7, 7.2, { y1: 6.4, camera: true });
  const S = new Frame(batch, R.x, y, R.z, Math.PI);
  // Inside, a second wall of shelves and a counter; outside, sacks and the towel rail.
  shelves(S, -3.0, -0.4, -2.85, r, 'spice');
  counter(S, 0.6, 2.4, -1.1, r);
  batch.small(55, () => {
    for (let i = 0; i < 5; i++) sack(S, -2.8 + i * 0.6, 0.32, pick([0xb8321e, 0xe0a422, 0x8a5a2c, 0x6e7d2a, 0xc76a2a], r), 0.5);
    hanging(S, 0.2, 3.0, 0.3, 2.4, r, 'towels');
    // A brass tray of tea glasses on the counter.
    S.cylinder('metal', 1.4, 0.95, -1.1, 0.22, 0.02, 0xc9a43a, 12);
    for (let i = 0; i < 4; i++) S.cylinder('glass', 1.3 + (i % 2) * 0.18, 0.97, -1.2 + Math.floor(i / 2) * 0.18, 0.025, 0.08, new Color(0.6, 0.25, 0.1).multiplyScalar(0.4), 6);
  });
  // The ledge where he sets the glass down, at 0.95 m by the door.
  const Le = SPOTS.ramzyLedge;
  F.span('stone', Le.x - 0.35, Le.x + 0.35, 0, 0.95, Le.z - 0.05, Le.z + 0.25, 0xd8d0c0);
  b.lamps.push({ at: new Vector3(R.x, y + 2.8, R.z - 0.6), color: 0xffc27a, power: 4, reach: 7 });

  // Goods spilling into the lane from the other shops at the lane's mouths: baskets of dates, a spice pyramid.
  batch.small(55, () => {
    const E = new Frame(batch, L.x1 - 2, y, L.z1, Math.PI);
    display(E, -1.5, 1.5, 0.5, r, 'fruit');
    for (let i = 0; i < 3; i++) F.geo('paint', new SphereGeometry(0.22, 16, 10).scale(1, 0.8, 1).translate(L.x0 + 2 + i * 0.6, 0.6, L.z0 + 0.4), pick([0xb8321e, 0xe0a422, 0x6e7d2a], r));
  });
}
