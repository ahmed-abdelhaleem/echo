import { CylinderGeometry, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial, Quaternion, Vector3 } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { SHADOW_ONLY } from '../render/layers';
import { slab } from '../world/kit';
import { seeded } from '../world/models';
import type { TownBuild } from './town-build';
import { BUILT, noise2, roadDistance, terrainHeight } from './town-land-ground';
import { PARK, parkGrass, pathDistance } from './town-land-park';
import { WALL } from './town-land-harbour';
import { trunkRadius, type TreeKind, type TreeSpot } from './town-land-trees';
import { BLOCKS, CROSSINGS, EXIT_TRACK, groundAt, JUNCTIONS, KERB, landHeight, PIER, PLANTERS, ROADS, shoreDistance, SPOTS, TOWN } from './town-plan';

/** Head of a street lamp above the pavement, metres. */
export const LAMP_HEAD = 3.62;

interface Slot { x: number; z: number; yaw: number; /** Side of a tree's grille. */ size?: number }

/** True where nothing should stand on a pavement: junction mouths, crossings, doors and stands. */
export function keepClear(x: number, z: number, room = 3): boolean {
  if (JUNCTIONS.some((j) => Math.abs(j.x - x) < 3.5 + 3.2 && Math.abs(j.z - z) < 3.5 + 3.2)) return true;
  if (CROSSINGS.some((c) => Math.hypot(c.x - x, c.z - z) < 5.5)) return true;
  return Object.values(SPOTS).some((s) => Math.hypot(s.x - x, s.z - z) < room);
}

/**
 * Lamp and tree slots along the town's pavements: every 20 m on alternate sides at the kerb's
 * edge, so a lamp on one side faces a tree across the road. Lamps face the road.
 */
export function pavementSlots(): { lamps: Slot[]; trees: Slot[] } {
  const lamps: Slot[] = [];
  const trees: Slot[] = [];
  /** Which sides of each street have room for trees: +1 is south or east. */
  const leafy: Record<string, number[]> = { quay: [-1, 1], high: [1], mill: [], west: [-1, 1], east: [-1] };
  for (const r of ROADS.filter((x) => x.kind === 'street')) {
    const [a, b] = r.points;
    const alongX = a.z === b.z;
    const from = alongX ? Math.min(a.x, b.x) : Math.min(a.z, b.z);
    const to = alongX ? Math.max(a.x, b.x) : Math.max(a.z, b.z);
    const off = r.width / 2 + 0.5;
    let k = 0;
    for (let t = from + 9; t < to - 4; t += 10, k++) {
      for (const side of [-1, 1]) {
        const x = alongX ? t : a.x + side * off;
        const z = alongX ? a.z + side * off : t;
        if (x < BUILT.x0 + 1 || x > BUILT.x1 - 1 || keepClear(x, z)) continue;
        const lampSide = k % 2 === 0 ? -1 : 1;
        // Lamps face the road; yaw 0 faces +z.
        const yaw = alongX ? (side < 0 ? 0 : Math.PI) : side < 0 ? Math.PI / 2 : -Math.PI / 2;
        if (side === lampSide) lamps.push({ x, z, yaw });
        else if (leafy[r.id]?.includes(side)) {
          // On narrow pavements the tree keeps to the kerb, in a smaller grille, so two people
          // can still pass between it and the houses (1.6 m rather than 1.3).
          const narrow = r.pavement < 3;
          const o = narrow ? off - 0.05 : off + 0.3;
          trees.push({ x: alongX ? x : a.x + side * o, z: alongX ? a.z + side * o : z, yaw: 0, size: narrow ? 0.95 : 1.3 });
        }
      }
    }
  }
  // Along the promenade, by the railing.
  for (let x = BUILT.x0 + 5; x < WALL.x1 - 4; x += 18) {
    if (Math.abs(x - (PIER.x0 + PIER.x1) / 2) < 6 || Math.abs(x - SPOTS.slipway.x) < 6 || keepClear(x, WALL.z - 0.7, 2.5)) continue;
    lamps.push({ x, z: WALL.z - 0.75, yaw: 0 });
  }
  return { lamps, trees };
}

/** Street lamps with glowing heads, each one a lamp the sky can light for real. */
export async function streetLamps(c: TownBuild, slots: Slot[]): Promise<void> {
  const head = new MeshStandardMaterial({ name: 'lamp head', color: 0x000000, emissive: 0xffa85a, emissiveIntensity: 0 });
  const glass = new MeshStandardMaterial({ name: 'lamp glass', color: 0x1a1208, emissive: 0xffa04a, emissiveIntensity: 0, roughness: 0.3, side: 2 });
  c.glows.push({ material: head, golden: 0, night: 9, late: 8 }, { material: glass, golden: 0, night: 2.6, late: 2.2 });
  const model = await c.kit.model('street_lamp_01');
  model.updateMatrixWorld(true);
  const places = slots.map((s) => {
    const y = groundY(s.x, s.z);
    c.world.post('street lamp', s.x, s.z, 0.13, 3.8);
    c.lamps.push({ at: new Vector3(s.x, y + LAMP_HEAD, s.z), color: 0xffb36b, power: 22, reach: 17 });
    return new Matrix4().compose(new Vector3(s.x, y, s.z), new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), s.yaw), new Vector3(1, 1, 1));
  });
  // Every lamp is the same model, so each of its parts is drawn once for all of them. Only the
  // lamps near the camera get the detailed model; the rest are a plain post and lantern.
  const detail: { mesh: InstancedMesh; local: Matrix4 }[] = [];
  model.traverse((o) => {
    const m = o as Mesh;
    if (!m.isMesh) return;
    const name = (m.material as MeshStandardMaterial).name;
    const material = /bulb/.test(name) ? head : /glass/.test(name) ? glass : m.material;
    const mesh = new InstancedMesh(m.geometry, material, places.length);
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    mesh.name = 'street lamps';
    c.scene.add(mesh);
    detail.push({ mesh, local: m.matrixWorld.clone() });
  });
  const iron = new MeshStandardMaterial({ name: 'lamp iron', color: 0x16181a, roughness: 0.5, metalness: 0.6 });
  const post = mergeGeometries([new CylinderGeometry(0.05, 0.08, 3.4, 6).translate(0, 1.7, 0), new CylinderGeometry(0.12, 0.12, 0.08, 6).translate(0, 3.42, 0)])!;
  const lantern = new CylinderGeometry(0.19, 0.11, 0.42, 6).translate(0, 3.66, 0);
  const plain = [new InstancedMesh(post, iron, places.length), new InstancedMesh(lantern, glass, places.length)];
  for (const m of plain) { m.receiveShadow = true; m.frustumCulled = false; m.name = 'street lamps far'; c.scene.add(m); }
  const order = places.map((_, i) => i);
  const at = places.map((p) => new Vector3().setFromMatrixPosition(p));
  const tmp = new Matrix4();
  const lay = (camera: Vector3): void => {
    order.sort((i, j) => at[i].distanceToSquared(camera) - at[j].distanceToSquared(camera));
    let near = 0;
    while (near < order.length && near < 24 && at[order[near]].distanceToSquared(camera) < 60 * 60) near++;
    for (const { mesh, local } of detail) {
      for (let k = 0; k < near; k++) mesh.setMatrixAt(k, tmp.multiplyMatrices(places[order[k]], local));
      mesh.count = near;
      mesh.instanceMatrix.needsUpdate = true;
    }
    for (const m of plain) {
      for (let k = near; k < order.length; k++) m.setMatrixAt(k - near, places[order[k]]);
      m.count = order.length - near;
      m.instanceMatrix.needsUpdate = true;
    }
  };
  lay(new Vector3());
  const last = new Vector3(1e9, 0, 0);
  c.ticks.push((_dt, _now, camera) => { if (last.distanceToSquared(camera) > 16) { last.copy(camera); lay(camera); } });
  // The detailed lamps are too dense to draw again for the sun's shadow; a post and a head stand in.
  const proxy = new InstancedMesh(mergeGeometries([new CylinderGeometry(0.06, 0.09, 3.4, 6).translate(0, 1.7, 0), new CylinderGeometry(0.22, 0.12, 0.55, 6).translate(0, 3.65, 0)])!, new MeshBasicMaterial(), places.length);
  places.forEach((p, i) => proxy.setMatrixAt(i, p));
  proxy.castShadow = true;
  proxy.layers.set(SHADOW_ONLY);
  proxy.computeBoundingSphere();
  proxy.name = 'street lamp shadows';
  c.scene.add(proxy);
}

export { SHADOW_ONLY };

const groundY = (x: number, z: number): number => landHeight(x, z) + KERB;

/** Iron grilles round the foot of each street tree. */
export function treePits(c: TownBuild, slots: Slot[]): void {
  const iron = new MeshStandardMaterial({ name: 'tree grille', color: 0x23231f, roughness: 0.6, metalness: 0.7 });
  const pits = new InstancedMesh(slab(1, 0.02, 1, iron, 0.004).geometry, iron, slots.length);
  slots.forEach((s, i) => pits.setMatrixAt(i, new Matrix4().makeTranslation(s.x, groundY(s.x, s.z) + 0.006, s.z).scale(new Vector3(s.size ?? 1.3, 1, s.size ?? 1.3))));
  pits.receiveShadow = true;
  pits.computeBoundingSphere();
  pits.name = 'tree pits';
  c.scene.add(pits);
}

/** Where every tree stands: street trees, park trees, the orchard, scattered field trees and woods. */
export function treeSpots(streetTrees: Slot[]): TreeSpot[] {
  const r = seeded(101);
  const out: TreeSpot[] = [];
  const put = (kind: TreeKind, x: number, z: number, scale: number, y = terrainHeight(x, z)): void => { out.push({ kind, x, y, z, scale, yaw: r() * Math.PI * 2 }); };
  for (const s of streetTrees) put('lime', s.x, s.z, 0.85 + r() * 0.25, groundY(s.x, s.z));

  // Park: big old trees round the edges, kept off the paths, the pond, the bandstand and the pitch.
  const p = BLOCKS.park;
  const parkTrees: { x: number; z: number }[] = [];
  for (let i = 0; i < 400 && parkTrees.length < 11; i++) {
    const x = p.x0 + 2.5 + r() * (p.x1 - p.x0 - 5);
    const z = p.z0 + 2.5 + r() * (p.z1 - p.z0 - 5);
    const t = PARK.pitch;
    if (x > t.x0 - 3.5 && x < t.x1 + 3 && z > t.z0 - 3 && z < t.z1 + 4) continue;
    if (pathDistance(x, z) < 3 || Math.hypot(x - PARK.pond.x, z - PARK.pond.z) < PARK.pond.r + 3.5 || Math.hypot(x - PARK.bandstand.x, z - PARK.bandstand.z) < PARK.bandstand.r + 3.5) continue;
    if (parkGrass(x, z) < 0.5 || parkTrees.some((o) => Math.hypot(o.x - x, o.z - z) < 8.5)) continue;
    if (Object.values(SPOTS).some((s) => Math.hypot(s.x - x, s.z - z) < 4)) continue;
    parkTrees.push({ x, z });
    put(r() < 0.6 ? 'oak' : r() < 0.5 ? 'lime' : 'birch', x, z, 0.85 + r() * 0.3, groundY(x, z));
  }

  // The orchard on Orchard Hill: rows of apple trees either side of where one stands to look.
  for (let x = -164.5; x <= -142; x += 4.5) {
    for (let z = -86; z <= -42; z += 5) {
      const px = x + (r() - 0.5) * 0.5;
      const pz = z + (r() - 0.5) * 0.8;
      if (roadDistance(px, pz) < 2.8 || Math.hypot(px - SPOTS.orchard.x, pz - SPOTS.orchard.z) < 2.2) continue;
      put('apple', px, pz, 0.85 + r() * 0.3);
    }
  }

  // Woods and field trees: noise decides where trees gather, with clearings and lone trees between.
  const spacing = 9.5;
  for (let x = -420; x <= 420; x += spacing) {
    for (let z = -420; z <= 110; z += spacing) {
      const px = x + (r() - 0.5) * spacing * 0.8;
      const pz = z + (r() - 0.5) * spacing * 0.8;
      const sd = shoreDistance(px, pz);
      if (sd < 7) continue;
      if (px > BUILT.x0 - 6 && px < BUILT.x1 + 6 && pz > BUILT.z0 - 6 && pz < BUILT.z1 + 6) continue;
      // The orchard, the lighthouse's headland and the view from the lay-by stay open.
      if (px > -168 && px < -138 && pz > -90 && pz < -38) continue;
      if (Math.hypot(px - 183, pz - 66) < 32 || Math.hypot(px - 176, pz - 48) < 14) continue;
      if (Math.abs(px - SPOTS.viewpoint.x) < 45 && pz > SPOTS.viewpoint.z - 8 && pz < -60) continue;
      const near = px > TOWN.x0 && px < TOWN.x1 && pz > TOWN.z0 && pz < TOWN.z1;
      if (near && roadDistance(px, pz) < 4.5) continue;
      const d = Math.hypot(px, pz + 20);
      // Inside the ring road the hills are open meadow with a few lone trees; woods begin beyond it.
      const ring = pz > -128 && pz < -68 && px > -150 && px < 170;
      const wood = noise2(px / 70, pz / 70) * 0.7 + noise2(px / 23, pz / 23) * 0.3;
      const want = ring ? (wood > 0.72 ? 0.25 : 0.015) : wood > 0.58 ? 0.75 : wood > 0.48 ? 0.2 : 0.03;
      if (r() > want || d > 380) continue;
      const y = terrainHeight(px, pz);
      const kind: TreeKind = y > 16 && r() < 0.6 ? 'pine' : r() < 0.55 ? 'oak' : r() < 0.6 ? 'birch' : 'lime';
      const scale = 0.75 + r() * 0.45;
      const yaw = r() * Math.PI * 2;
      // Off the lay-by, the gates, the fire pit, the farm track and the wall at the edge (checked
      // last, after every draw, so the trees everywhere else keep their places).
      if (clearOf(px, pz)) out.push({ kind, x: px, y, z: pz, scale, yaw });
    }
  }
  // Small trees in the café terrace's planters, shrubs in the courtyard's: the same leaves as
  // every other tree in town, not balls and boxes.
  const g = seeded(912);
  for (const p of PLANTERS.market) out.push({ kind: 'lime', x: p.x, y: groundAt(p.x, p.z) + 0.66, z: p.z, scale: 0.36 + g() * 0.05, yaw: g() * 6, planted: true });
  for (const p of PLANTERS.courtyard) for (const s of [-0.28, 0.28]) {
    const along = p.x === -15 ? { x: 0, z: s } : { x: s, z: 0 };
    out.push({ kind: 'shrub', x: p.x + along.x, y: groundAt(p.x, p.z) + 0.55, z: p.z + along.z, scale: 0.75 + g() * 0.25, yaw: g() * 6, planted: true });
  }
  return out;
}

/** Room kept round the places out along the coast road where something else stands. */
function clearOf(x: number, z: number): boolean {
  if ([SPOTS.layBy, SPOTS.westGate, SPOTS.firePit, SPOTS.breakdown].some((s) => Math.hypot(s.x - x, s.z - z) < 9)) return false;
  if (x < EXIT_TRACK[0].x + 3 && z > EXIT_TRACK[0].z - 6 && z < EXIT_TRACK[EXIT_TRACK.length - 1].z + 6) return false;
  if (Math.abs(x - TOWN.x0) < 3 || Math.abs(z - TOWN.z0) < 3 || (Math.abs(x - TOWN.x1) < 3 && z < -100)) return false;
  return true;
}

/** Blockers for every tree a person can reach. */
export function treeBlockers(c: TownBuild, spots: TreeSpot[]): void {
  for (const t of spots) {
    // A planter is its own blocker; a tall post in it would only catch the camera.
    if (t.planted) continue;
    if (t.x < TOWN.x0 || t.x > TOWN.x1 || t.z < TOWN.z0 || t.z > TOWN.z1) continue;
    c.world.post(`${t.kind} tree`, t.x, t.z, trunkRadius(t.kind, t.scale), 6);
  }
}
