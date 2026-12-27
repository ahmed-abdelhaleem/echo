import {
  CylinderGeometry, Group, InstancedMesh, Matrix4, Mesh, MeshStandardMaterial, Quaternion, Vector3,
} from 'three';
import { at, slab } from '../world/kit';
import { seeded } from '../world/models';
import type { TownBuild } from './town-build';
import { boats } from './town-land-boats';
import { SEA } from './town-land-ground';
import { DECK, KERB, PIER, PIER_HEAD } from './town-plan';

export interface HarbourMaterials { wall: MeshStandardMaterial; coping: MeshStandardMaterial; deck: MeshStandardMaterial[]; timber: MeshStandardMaterial; iron: MeshStandardMaterial; concrete: MeshStandardMaterial }

/** Where the promenade's sea wall runs, and the gaps in its railing. */
export const WALL = { x0: -122, x1: 101, z: 62.4 };
const SLIP = { x0: -99.5, x1: -92.5, z1: 76 };
const GAPS: [number, number][] = [[PIER.x0, PIER.x1], [SLIP.x0, SLIP.x1]];

const q = new Quaternion();
const s3 = new Vector3();
const p3 = new Vector3();

/** Posts drawn once each for the whole harbour, so a long railing costs one draw. */
class Posts {
  readonly list: Matrix4[] = [];
  add(x: number, y0: number, y1: number, z: number, r: number): void {
    this.list.push(new Matrix4().compose(p3.set(x, (y0 + y1) / 2, z), q.identity(), s3.set(r, y1 - y0, r)));
  }
  mesh(material: MeshStandardMaterial, sides = 8): InstancedMesh {
    const m = new InstancedMesh(new CylinderGeometry(1, 1, 1, sides, 1), material, this.list.length);
    this.list.forEach((x, i) => m.setMatrixAt(i, x));
    m.castShadow = true;
    m.receiveShadow = true;
    m.computeBoundingSphere();
    return m;
  }
}

/** A round rail between two points, as a thin box turned to run along them. */
function rail(a: Vector3, b: Vector3, r: number, material: MeshStandardMaterial): Mesh {
  const len = a.distanceTo(b);
  const m = slab(r * 2, r * 2, len, material, r * 0.9);
  m.position.copy(a).add(b).multiplyScalar(0.5);
  m.lookAt(b);
  return m;
}

/** The sea wall, its railing, the slipway, the pier and the boats moored off the promenade. */
export function harbour(c: TownBuild, m: HarbourMaterials): void {
  const { fixed, world } = c;
  const posts = new Posts();
  const piles = new Posts();
  const top = KERB;
  // The wall: big dressed stones from below the water up to a rounded coping.
  for (let x = WALL.x0; x < WALL.x1; x += 9) {
    const x1 = Math.min(x + 9, WALL.x1);
    for (const [a, b] of splitByGaps(x, x1, [[SLIP.x0, SLIP.x1]])) {
      fixed.add(at(slab(b - a, top - SEA + 2.2, 0.7, m.wall, 0.02), (a + b) / 2, (top + SEA - 2.2) / 2 - 0.05, WALL.z + 0.33));
      fixed.add(at(slab(b - a, 0.14, 0.62, m.coping, 0.03), (a + b) / 2, top - 0.05, WALL.z + 0.18));
    }
  }
  // Railing on the coping, broken at the pier and the slipway.
  const RAIL_Z = WALL.z + 0.2;
  for (const [a, b] of splitByGaps(WALL.x0 + 0.3, WALL.x1 - 0.3, GAPS.map(([g0, g1]) => [g0 - 0.25, g1 + 0.25]))) {
    const n = Math.max(1, Math.round((b - a) / 2.2));
    for (let i = 0; i <= n; i++) posts.add(a + ((b - a) * i) / n, top + 0.02, top + 1.06, RAIL_Z, 0.035);
    for (let x = a; x < b - 0.01; x += 6) {
      const x1 = Math.min(x + 6, b);
      for (const y of [1.04, 0.56]) fixed.add(rail(new Vector3(x, top + y, RAIL_Z), new Vector3(x1, top + y, RAIL_Z), y > 1 ? 0.03 : 0.018, m.iron));
      world.box('sea rail', (x + x1) / 2, RAIL_Z, x1 - x, 0.12, { y1: 1.1 });
    }
  }
  // The slipway: a concrete ramp into the water between low walls, with a bollard each side.
  const slipLen = SLIP.z1 - WALL.z;
  const drop = top - (SEA - 1.4);
  const ramp = slab(SLIP.x1 - SLIP.x0 - 0.6, 0.3, Math.hypot(slipLen, drop), m.concrete, 0.02);
  ramp.rotation.x = Math.atan2(drop, slipLen);
  fixed.add(at(ramp, (SLIP.x0 + SLIP.x1) / 2, top - drop / 2 - 0.15, WALL.z + slipLen / 2));
  for (const x of [SLIP.x0, SLIP.x1]) {
    const side = slab(0.3, 0.5, Math.hypot(slipLen, drop), m.wall, 0.02);
    side.rotation.x = Math.atan2(drop, slipLen);
    fixed.add(at(side, x, top - drop / 2 + 0.1, WALL.z + slipLen / 2));
    posts.add(x, top, top + 0.62, WALL.z - 0.1, 0.13);
    world.post('slip bollard', x, WALL.z - 0.1, 0.16, 0.7);
  }
  // A wooden landing stage of sorts: stone steps down to the water by the slipway.
  for (let i = 0; i < 5; i++) fixed.add(at(slab(1.4, 0.24, 0.5, m.coping, 0.02), SLIP.x1 + 1.2, top - 0.24 * (i + 0.5), WALL.z + 0.85 + i * 0.5));

  pier(c, m, posts, piles);
  c.scene.add(posts.mesh(m.iron), piles.mesh(m.timber, 10));
  boats(c);
}

/** Pieces of [a, b] left once the gaps are taken out. */
export function splitByGaps(a: number, b: number, gaps: [number, number][]): [number, number][] {
  let out: [number, number][] = [[a, b]];
  for (const [g0, g1] of gaps) {
    out = out.flatMap(([x0, x1]): [number, number][] => {
      if (g1 <= x0 || g0 >= x1) return [[x0, x1]];
      const parts: [number, number][] = [];
      if (g0 > x0) parts.push([x0, g0]);
      if (g1 < x1) parts.push([g1, x1]);
      return parts;
    });
  }
  return out.filter(([x0, x1]) => x1 - x0 > 0.05);
}

/** Plank by plank, on beams and timber piles, with a railing and lamps. */
function pier(c: TownBuild, m: HarbourMaterials, posts: Posts, piles: Posts): void {
  const { fixed, world, lamps } = c;
  const r = seeded(21);
  const T = 0.055;
  const W = 0.2;
  // Planks run across; the walkway's and the head's.
  for (const [x0, x1, z0, z1] of [[PIER.x0, PIER.x1, PIER.z0, PIER_HEAD.z0], [PIER_HEAD.x0, PIER_HEAD.x1, PIER_HEAD.z0, PIER_HEAD.z1]]) {
    for (let z = z0 + W / 2; z < z1; z += W + 0.012) {
      const mat = m.deck[Math.floor(r() * m.deck.length)];
      const p = slab(x1 - x0 - 0.04, T, W, mat, 0.008);
      p.castShadow = false;
      fixed.add(at(p, (x0 + x1) / 2 + (r() - 0.5) * 0.04, DECK - T / 2 - r() * 0.004, z));
    }
    // Beams under the planks, edge boards along the sides.
    const n = Math.round((x1 - x0) / 1.6);
    for (let i = 0; i <= n; i++) {
      const x = x0 + 0.15 + ((x1 - x0 - 0.3) * i) / n;
      for (let z = z0; z < z1 - 0.01; z += 8) fixed.add(at(slab(0.18, 0.26, Math.min(8, z1 - z), m.timber, 0.01), x, DECK - T - 0.13, z + Math.min(8, z1 - z) / 2));
    }
    for (const x of [x0, x1]) for (let z = z0; z < z1 - 0.01; z += 8) fixed.add(at(slab(0.06, 0.24, Math.min(8, z1 - z), m.timber, 0.01), x, DECK - 0.1, z + Math.min(8, z1 - z) / 2));
    for (let z = z0 + 1; z <= z1 - 0.5; z += 3.5) for (const x of [x0 + 0.25, x1 - 0.25]) piles.add(x, SEA - 3.5, DECK - T - 0.2, z, 0.17);
  }
  for (let z = PIER_HEAD.z0 + 1; z <= PIER_HEAD.z1 - 0.5; z += 3.5) for (let x = PIER_HEAD.x0 + 3.5; x < PIER_HEAD.x1 - 3; x += 3.5) piles.add(x, SEA - 3.5, DECK - T - 0.2, z, 0.17);
  // Railings: along both sides of the walkway and round the head, open toward the walkway.
  const runs: [number, number, number, number][] = [
    [PIER.x0, WALL.z + 0.1, PIER.x0, PIER_HEAD.z0], [PIER.x1, WALL.z + 0.1, PIER.x1, PIER_HEAD.z0],
    [PIER_HEAD.x0, PIER_HEAD.z0, PIER.x0, PIER_HEAD.z0], [PIER.x1, PIER_HEAD.z0, PIER_HEAD.x1, PIER_HEAD.z0],
    [PIER_HEAD.x0, PIER_HEAD.z0, PIER_HEAD.x0, PIER_HEAD.z1], [PIER_HEAD.x1, PIER_HEAD.z0, PIER_HEAD.x1, PIER_HEAD.z1],
    [PIER_HEAD.x0, PIER_HEAD.z1, PIER_HEAD.x1, PIER_HEAD.z1],
  ];
  for (const [ax, az, bx, bz] of runs) {
    const len = Math.hypot(bx - ax, bz - az);
    const n = Math.max(1, Math.round(len / 2));
    for (let i = 0; i <= n; i++) posts.add(ax + ((bx - ax) * i) / n, DECK, DECK + 1.05, az + ((bz - az) * i) / n, 0.05);
    for (let k = 0; k < n; k += 4) {
      const t0 = k / n;
      const t1 = Math.min(k + 4, n) / n;
      const a = new Vector3(ax + (bx - ax) * t0, 0, az + (bz - az) * t0);
      const b = new Vector3(ax + (bx - ax) * t1, 0, az + (bz - az) * t1);
      fixed.add(rail(a.clone().setY(DECK + 1.03), b.clone().setY(DECK + 1.03), 0.045, m.timber));
      fixed.add(rail(a.clone().setY(DECK + 0.55), b.clone().setY(DECK + 0.55), 0.03, m.timber));
    }
  }
  // Lamps on the pier, on alternate sides and at the head's outer corners.
  const head = new MeshStandardMaterial({ name: 'pier lamp', color: 0x111111, emissive: 0xffc27a, emissiveIntensity: 0, roughness: 0.4 });
  c.glows.push({ material: head, golden: 0, night: 7, late: 6 });
  for (const [x, z] of [[PIER.x0 + 0.12, 70], [PIER.x1 - 0.12, 79], [PIER_HEAD.x0 + 0.3, PIER_HEAD.z1 - 0.3], [PIER_HEAD.x1 - 0.3, PIER_HEAD.z1 - 0.3]]) {
    posts.add(x, DECK, DECK + 3.2, z, 0.06);
    const lantern = new Group();
    lantern.add(at(slab(0.26, 0.34, 0.26, head, 0.02), 0, 0, 0));
    lantern.add(at(slab(0.36, 0.05, 0.36, m.iron, 0.01), 0, 0.2, 0));
    fixed.add(at(lantern, x, DECK + 3.38, z));
    lamps.push({ at: new Vector3(x, DECK + 3.3, z), color: 0xffbf7a, power: 14, reach: 14 });
    world.post('pier lamp', x, z, 0.1, 3.4);
  }
  // A life ring on the head's rail.
  const ring = new Mesh(new CylinderGeometry(0.36, 0.36, 0.1, 18, 1, true), new MeshStandardMaterial({ color: 0xd8512e, roughness: 0.6, side: 2 }));
  ring.rotation.x = Math.PI / 2;
  fixed.add(at(ring, -20, DECK + 0.75, PIER_HEAD.z1 - 0.08));
}

