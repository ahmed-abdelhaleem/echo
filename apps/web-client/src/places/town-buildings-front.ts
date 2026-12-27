import { BufferGeometry, Color, Mesh, MeshStandardMaterial, type Material } from 'three';
import { facade, type Bay } from './street-facade';
import type { TownBuild } from './town-build';
import { dressOpenings, house, onFace, wallWithHoles, type Built, type HouseSpec, type Opening } from './town-buildings-house';
import { FINE, GLASS, rng, type Batch, type MatKey } from './town-buildings-kit';

/**
 * A building whose street front is the modular facade kit the Harbor Street set uses,
 * from the first floor up, over a ground floor built to order (doors, windows, an arch,
 * room for shopfronts). Its back, sides and roof are built like any other house.
 */

export interface KitSpec extends Omit<HouseSpec, 'front' | 'groundH' | 'floorH' | 'shopFront' | 'bay'> {
  bays: Bay[];
  /** Ground-floor openings along the front; 'hole' leaves room for a shopfront. */
  ground: Opening[];
}

const surfaces = new Map<string, Promise<MeshStandardMaterial>>();

/** The kit's walls must match the batched walls: same photo, same scale, the tint as colour. */
function wallFor(c: TownBuild, wall: 'brick' | 'render', tint: number): Promise<MeshStandardMaterial> {
  const key = `${wall}${tint}`;
  let m = surfaces.get(key);
  if (!m) {
    m = wall === 'brick' ? c.kit.surface('red_brick_03', { size: 1.4, color: tint }) : c.kit.surface('painted_plaster_wall', { size: 2.6, grey: true, normal: 0.7, color: tint });
    surfaces.set(key, m);
  }
  return m;
}

const TRIMS = new Map<number, Color>();

/** Forget the walls and trims made for one build of the town: the next build makes its own. Called when the town is unloaded. */
export function clearFronts(): void {
  surfaces.clear();
  TRIMS.clear();
}

export async function kitBuilding(c: TownBuild, batch: Batch, spec: KitSpec): Promise<Built> {
  const r = rng(spec.seed * 7 + 3);
  const built = house(c, batch, { ...spec, front: 'none', groundH: 3, floorH: 3 });
  const F = built.frame;
  const f = built.faces.front;
  const tint = new Color(spec.tint);
  const key: MatKey = spec.wall;
  // Ground floor: the holes asked for, the plinth, the kit cornice sits on top at 3 m.
  const holes = [...spec.ground];
  wallWithHoles(F, f, key, tint, -0.6, 3.0, holes);
  dressOpenings(F, f, holes.filter((h) => h.kind !== 'hole'), { trim: spec.trim ?? 0xece6da, door: spec.door ?? 0x2c3e50, wall: spec.wall, tint, r });
  let s = 0;
  for (const h of [...holes.sort((a, b) => a.s0 - b.s0), { s0: f.length, s1: f.length } as Opening]) {
    if (h.s0 - s > 0.05) onFace(F, f, key, s, h.s0, -0.6, 0.45, -0.04, 0.1, tint.clone().multiplyScalar(0.62), 1);
    s = h.s1;
  }

  const token = new MeshStandardMaterial();
  token.name = 'glass-token';
  const trimHex = spec.wall === 'brick' ? 0xc9c2b4 : 0xe9e4da;
  let trim = TRIMS.get(trimHex);
  if (!trim) TRIMS.set(trimHex, trim = new Color(trimHex));
  const front = await facade(c.kit, {
    bays: spec.bays, floors: spec.floors, shops: spec.bays.map((_, i) => i), wall: await wallFor(c, spec.wall, spec.tint), trim,
    glass: token as Material, seed: spec.seed, depth: built.depth - 0.35,
  });
  const g = front.group;
  g.updateMatrixWorld(true);
  // Lift the kit's window glass into the batch, giving each pane the room behind it.
  const glass: Mesh[] = [];
  g.traverse((o) => { const m = o as Mesh; if (m.isMesh && m.material === token) glass.push(m); });
  const perFloor = new Map<number, MatKey>();
  for (const m of glass) {
    const geo = m.geometry.clone().applyMatrix4(m.matrixWorld);
    geo.computeBoundingBox();
    const b = geo.boundingBox!;
    const bay = Math.floor((b.min.x + b.max.x) / 6);
    const floor = Math.floor((b.min.y + b.max.y) / 6);
    let k = perFloor.get(floor);
    if (!k) perFloor.set(floor, k = GLASS[Math.floor(r() * GLASS.length)]);
    const seed = r();
    const pw = b.max.x - b.min.x;
    F.geometry(k, geo, (x, y) => [x - bay * 3, y - floor * 3, seed, 0.3, pw / 10]);
    // Frames hang off some glass nodes, so keep the node and drop only what it draws.
    m.geometry = new BufferGeometry();
  }
  // Everything else the kit made joins the batches too: walls tinted like ours, trims and frames
  // in the kit's own materials. The group itself is then empty and is not kept.
  const wall = await wallFor(c, spec.wall, spec.tint);
  g.traverse((o) => {
    const m = o as Mesh;
    if (!m.isMesh || !m.geometry.attributes.position) return;
    const mat = m.material as MeshStandardMaterial;
    const n = mat.name;
    const target: MatKey | null = mat === wall ? spec.wall : /trim_01/.test(n) ? 'kitTrim' : /trim_02/.test(n) ? 'kitCrown' : /objects/.test(n) ? 'kitObjects' : null;
    if (!target) return;
    const geo = m.geometry.clone().applyMatrix4(m.matrixWorld);
    // The kit's frames and railings are fine work, not worth drawing from across town.
    if (target === 'kitObjects') batch.small(FINE, () => F.mesh(target, geo, mat.color));
    else F.mesh(target, geo, mat === wall ? tint : mat.color);
    m.geometry = new BufferGeometry();
  });
  let left = 0;
  g.traverse((o) => { if ((o as Mesh).isMesh && (o as Mesh).geometry.attributes.position) left++; });
  if (left) {
    g.position.set(F.x, F.y, F.z);
    g.rotation.y = F.yaw;
    c.fixed.add(g);
  }
  return built;
}
