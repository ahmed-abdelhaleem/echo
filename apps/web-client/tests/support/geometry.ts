import type { Blocker, CollisionWorld } from '../../src/world/collision';

/** Exact distance from a point to a blocker's footprint; negative inside. */
export function distanceTo(b: Blocker, x: number, z: number): number {
  const dx = x - b.x;
  const dz = z - b.z;
  if (b.hd === 0) return Math.hypot(dx, dz) - b.hw;
  const c = Math.cos(b.yaw);
  const s = Math.sin(b.yaw);
  const lx = Math.abs(c * dx - s * dz) - b.hw;
  const lz = Math.abs(s * dx + c * dz) - b.hd;
  const outside = Math.hypot(Math.max(lx, 0), Math.max(lz, 0));
  return outside > 0 ? outside : Math.max(lx, lz);
}

/** Smallest clearance from a point to any enabled blocker or the area edge. */
export function clearance(world: CollisionWorld, x: number, z: number): { gap: number; name: string } {
  let gap = Math.min(x - world.area.x0, world.area.x1 - x, z - world.area.z0, world.area.z1 - z);
  let name = 'area';
  for (const b of world.blockers) {
    if (!b.enabled) continue;
    const d = distanceTo(b, x, z);
    if (d < gap) { gap = d; name = b.name; }
  }
  return { gap, name };
}
