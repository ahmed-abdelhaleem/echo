import { describe, expect, it } from 'vitest';
import { BODY_RADIUS } from '../src/play/walker';
import { CollisionWorld, findPath } from '../src/world/collision';
import { clearance } from './support/geometry';
import { BEDROOM_SPOTS, bedroomLike } from './support/rooms';

const R = BODY_RADIUS;
type P = { x: number; z: number };

/** Smallest clearance along the whole polyline from `from` through the way-points. */
function worstAlong(world: CollisionWorld, from: P, path: P[]): { gap: number; name: string; at: P } {
  let worst = { gap: Infinity, name: '', at: from };
  let a = from;
  for (const b of path) {
    const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.01));
    for (let i = 0; i <= n; i++) {
      const p = { x: a.x + ((b.x - a.x) * i) / n, z: a.z + ((b.z - a.z) * i) / n };
      const c = clearance(world, p.x, p.z);
      if (c.gap < worst.gap) worst = { ...c, at: p };
    }
    a = b;
  }
  return worst;
}

const length = (from: P, path: P[]): number => path.reduce((s, p, i) => s + Math.hypot(p.x - (i ? path[i - 1] : from).x, p.z - (i ? path[i - 1] : from).z), 0);

describe('findPath', () => {
  it('goes straight when nothing is in the way', () => {
    const w = new CollisionWorld({ x0: -3, x1: 3, z0: -3, z1: 3 });
    const path = findPath(w, { x: -2, z: -2 }, { x: 2, z: 2 }, R);
    expect(path).toHaveLength(1);
    expect(path[0]).toEqual({ x: 2, z: 2 });
  });

  it('goes round a table and ends exactly at the goal', () => {
    const w = new CollisionWorld({ x0: -3, x1: 3, z0: -3, z1: 3 });
    w.box('table', 0, 0, 1.2, 1.2);
    const from = { x: 0, z: -1.6 };
    const to = { x: 0.05, z: 1.6 };
    const path = findPath(w, from, to, R);
    expect(path.length).toBeGreaterThan(1);
    expect(path[path.length - 1]).toEqual(to);
    expect(worstAlong(w, from, path).gap).toBeGreaterThanOrEqual(R - 0.012);
    // String pulling should leave something close to the shortest route.
    expect(length(from, path)).toBeLessThan(4.2);
  });

  it('reaches every bedroom stand spot from every other and keeps well clear (guard)', () => {
    const w = bedroomLike();
    const spots = Object.entries(BEDROOM_SPOTS);
    for (const [a, from] of spots) for (const [b, to] of spots) {
      if (a === b) continue;
      const path = findPath(w, from, to, R);
      const end = path[path.length - 1];
      expect(Math.hypot(end.x - to.x, end.z - to.z), `${a} -> ${b}`).toBeLessThan(0.01);
      expect(worstAlong(w, from, path).gap, `${a} -> ${b}`).toBeGreaterThan(R - 0.035);
    }
  });

  it('reaches every bedroom stand spot from every other without cutting corners', () => {
    const w = bedroomLike();
    const spots = Object.entries(BEDROOM_SPOTS);
    for (const [, s] of spots) expect(clearance(w, s.x, s.z).gap).toBeGreaterThanOrEqual(R - 0.012);
    const report: string[] = [];
    for (const [a, from] of spots) for (const [b, to] of spots) {
      if (a === b) continue;
      const path = findPath(w, from, to, R);
      const end = path[path.length - 1];
      expect(Math.hypot(end.x - to.x, end.z - to.z), `${a} -> ${b} ends at the goal`).toBeLessThan(0.01);
      const worst = worstAlong(w, from, path);
      if (worst.gap < R - 0.012) report.push(`${a}->${b} ${worst.gap.toFixed(3)} at ${worst.name}`);
    }
    expect(report).toEqual([]);
  });

  it('finds a way through a door-sized gap and refuses a gap narrower than the body', () => {
    const wide = new CollisionWorld({ x0: -3, x1: 3, z0: -3, z1: 3 });
    wide.box('left', -1.75, 0, 2.5, 0.2);
    wide.box('right', 1.75, 0, 2.5, 0.2);
    // A 1 m opening.
    const from = { x: -2, z: -2 };
    const path = findPath(wide, from, { x: 2, z: 2 }, R);
    expect(worstAlong(wide, from, path).gap).toBeGreaterThanOrEqual(R - 0.012);
    expect(path[path.length - 1]).toEqual({ x: 2, z: 2 });

    const narrow = new CollisionWorld({ x0: -3, x1: 3, z0: -3, z1: 3 });
    narrow.box('left', -1.6, 0, 2.8, 0.2);
    narrow.box('right', 1.6, 0, 2.8, 0.2);
    // 0.4 m opening; the body needs 0.48 m.
    const blocked = findPath(narrow, from, { x: 2, z: 2 }, R);
    // Unreachable goals come back as a single straight leg to the goal; the walker's stuck
    // timer is what ends that walk.
    expect(blocked).toEqual([{ x: 2, z: 2 }]);
  });

  it('returns a finite fallback for a goal inside furniture', () => {
    const w = new CollisionWorld({ x0: -3, x1: 3, z0: -3, z1: 3 });
    w.box('wardrobe', 0, 0, 1, 1);
    const from = { x: -2, z: 0 };
    const path = findPath(w, from, { x: 0, z: 0 }, R);
    expect(path.length).toBeGreaterThan(0);
    for (const p of path) expect(Number.isFinite(p.x) && Number.isFinite(p.z)).toBe(true);
    // It walks up to the nearest free cell, never into the wardrobe.
    expect(worstAlong(w, from, path).gap).toBeGreaterThanOrEqual(R - 0.012);
  });

  it('starts from a position slightly inside a blocker without failing', () => {
    const w = bedroomLike();
    const path = findPath(w, { x: 0.2, z: -1.02 }, BEDROOM_SPOTS.spawn, R);
    expect(path[path.length - 1]).toEqual(BEDROOM_SPOTS.spawn);
  });
  it('goes the long way round a wall wider than the usual search, and keeps short walks as they were', () => {
    const w = new CollisionWorld({ x0: -100, x1: 100, z0: -100, z1: 100 });
    w.box('wall', 0, 0, 80, 0.4);
    const from = { x: 0, z: -3 };
    const to = { x: 0, z: 3 };
    const path = findPath(w, from, to, R);
    expect(path[path.length - 1]).toEqual(to);
    expect(path.length).toBeGreaterThan(1);
    // Round an end of the wall: at least 2 x 40 m along it.
    expect(length(from, path)).toBeGreaterThan(80);
    expect(worstAlong(w, from, path).gap).toBeGreaterThanOrEqual(R - 0.012);
    // Nothing behind a wall all the way across: still the single straight leg.
    const shut = new CollisionWorld({ x0: -100, x1: 100, z0: -100, z1: 100 });
    shut.box('wall', 0, 0, 200, 0.4);
    expect(findPath(shut, from, to, R)).toEqual([to]);
  });
});
