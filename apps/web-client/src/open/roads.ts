import type { Point, Road } from './types';

/**
 * Road geometry for any open place. What is worked out once per road is kept against the
 * road object itself, so two places that both call a road `coast` never see each other's
 * line, and a place's roads are forgotten with the place.
 */
const lines = new WeakMap<Road, Point[]>();
const boxes = new WeakMap<Road, { x0: number; x1: number; z0: number; z1: number }>();

const clamp01 = (v: number): number => Math.min(Math.max(v, 0), 1);

/** The centre line as closely spaced points; a curved road is a Catmull-Rom spline through its points, a point every 3 m or so. */
export function centreLine(road: Road): Point[] {
  let out = lines.get(road);
  if (out) return out;
  const p = road.points;
  if (road.kind === 'street') out = p;
  else {
    out = [p[0]];
    for (let i = 0; i < p.length - 1; i++) {
      const [a, b, c, d] = [p[Math.max(i - 1, 0)], p[i], p[i + 1], p[Math.min(i + 2, p.length - 1)]];
      const n = Math.ceil(Math.hypot(c.x - b.x, c.z - b.z) / 3);
      for (let k = 1; k <= n; k++) {
        const t = k / n;
        const f = (q: 'x' | 'z'): number => 0.5 * (2 * b[q] + (c[q] - a[q]) * t + (2 * a[q] - 5 * b[q] + 4 * c[q] - d[q]) * t * t + (3 * b[q] - a[q] - 3 * c[q] + d[q]) * t * t * t);
        out.push({ x: f('x'), z: f('z') });
      }
    }
  }
  lines.set(road, out);
  return out;
}

/** Closest point on one road's centre line, how far off it is, and the way the road runs there. */
export function nearestOnRoad(road: Road, x: number, z: number): { x: number; z: number; d: number; yaw: number } {
  const line = centreLine(road);
  let best = { x: 0, z: 0, d: Infinity, yaw: 0 };
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1];
    const b = line[i];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const k = clamp01(((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz));
    const px = a.x + dx * k;
    const pz = a.z + dz * k;
    const d = Math.hypot(x - px, z - pz);
    if (d < best.d) best = { x: px, z: pz, d, yaw: Math.atan2(dx, dz) };
  }
  return best;
}

/** Closer than `d` to a road's middle. Most points are nowhere near, which a box settles cheaply. */
export function within(road: Road, x: number, z: number, d: number): boolean {
  let b = boxes.get(road);
  if (!b) {
    const line = centreLine(road);
    b = { x0: Math.min(...line.map((p) => p.x)), x1: Math.max(...line.map((p) => p.x)), z0: Math.min(...line.map((p) => p.z)), z1: Math.max(...line.map((p) => p.z)) };
    boxes.set(road, b);
  }
  return x > b.x0 - d && x < b.x1 + d && z > b.z0 - d && z < b.z1 + d && nearestOnRoad(road, x, z).d < d;
}

/** The road whose tarmac or pavement is nearest, with the metres from its kerb line (negative on it); null for a place without roads. */
export function nearestRoad(roads: readonly Road[], x: number, z: number): { road: Road; x: number; z: number; d: number; yaw: number; off: number } | null {
  let best: { road: Road; x: number; z: number; d: number; yaw: number; off: number } | null = null;
  for (const road of roads) {
    const n = nearestOnRoad(road, x, z);
    const off = n.d - road.width / 2 - road.pavement;
    if (!best || off < best.off) best = { road, ...n, off };
  }
  return best;
}

/** On the tarmac of any of these roads, kerb to kerb. */
export function onAnyRoad(roads: readonly Road[], x: number, z: number): boolean {
  for (const r of roads) if (within(r, x, z, r.width / 2)) return true;
  return false;
}
