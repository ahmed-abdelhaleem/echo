import { describe, expect, it } from 'vitest';
import { centreLine, nearestOnRoad, nearestRoad, onAnyRoad, within } from '../src/open/roads';
import type { Road } from '../src/open/types';
import * as plan from '../src/places/town-plan';

const curve = (id: string, dz: number): Road => ({ id, name: `Road ${id}`, kind: 'coast', width: 6, pavement: 0, points: [{ x: 0, z: dz }, { x: 30, z: dz + 10 }, { x: 60, z: dz }, { x: 90, z: dz + 20 }] });

describe('road geometry shared by open places', () => {
  it('keeps what it works out against the road itself, so two roads with one id never share a line', () => {
    const here = curve('coast', 0);
    const there = curve('coast', 500);
    const a = centreLine(here);
    const b = centreLine(there);
    expect(a).not.toBe(b);
    expect(a[0].z).toBe(0);
    expect(b[0].z).toBe(500);
    // The same road gives the same array back: worked out once.
    expect(centreLine(here)).toBe(a);
    expect(within(here, 30, 10, 3)).toBe(true);
    expect(within(there, 30, 10, 3)).toBe(false);
    expect(within(there, 30, 510, 3)).toBe(true);
    // Harbor has a road called `coast` too; it is none of these.
    const harbor = plan.ROADS.find((r) => r.id === 'coast')!;
    expect(centreLine(harbor)).not.toBe(a);
    expect(centreLine(harbor)[0]).toEqual({ x: 100, z: 48 });
  });

  it('passes through every given point of a curved road, a point every 3 m or less', () => {
    const r = curve('a', 0);
    const line = centreLine(r);
    for (const p of r.points) expect(line.some((q) => Math.hypot(q.x - p.x, q.z - p.z) < 1e-9)).toBe(true);
    for (let i = 1; i < line.length; i++) expect(Math.hypot(line[i].x - line[i - 1].x, line[i].z - line[i - 1].z)).toBeLessThan(3.6);
  });

  it('uses a street as it is given: two points, one straight run', () => {
    const s: Road = { id: 's', name: 'S', kind: 'street', width: 7, pavement: 2, points: [{ x: 0, z: 0 }, { x: 0, z: 40 }] };
    expect(centreLine(s)).toBe(s.points);
    const n = nearestOnRoad(s, 3, 10);
    expect(n).toMatchObject({ x: 0, z: 10, d: 3 });
    expect(n.yaw).toBeCloseTo(0);
    // Past the end it is the end.
    expect(nearestOnRoad(s, 0, 50)).toMatchObject({ x: 0, z: 40, d: 10 });
  });

  it('finds the road underfoot among several, and says how far off its edge a point is', () => {
    const s: Road = { id: 's', name: 'S', kind: 'street', width: 7, pavement: 2, points: [{ x: 0, z: 0 }, { x: 0, z: 40 }] };
    const t: Road = { id: 't', name: 'T', kind: 'street', width: 5, pavement: 0, points: [{ x: 50, z: 0 }, { x: 50, z: 40 }] };
    expect(nearestRoad([s, t], 1, 20)!.road).toBe(s);
    expect(nearestRoad([s, t], 1, 20)!.off).toBeCloseTo(1 - 3.5 - 2);
    expect(nearestRoad([s, t], 44, 20)!.road).toBe(t);
    expect(nearestRoad([s, t], 44, 20)!.off).toBeCloseTo(6 - 2.5);
    expect(nearestRoad([], 0, 0)).toBeNull();
    expect(onAnyRoad([s, t], 3.4, 20)).toBe(true);
    expect(onAnyRoad([s, t], 3.6, 20)).toBe(false);
    expect(onAnyRoad([s, t], 52, 20)).toBe(true);
  });

  it('is what Harbor uses under its old names, with the same answers', () => {
    for (const r of plan.ROADS) expect(plan.centreLine(r)).toBe(centreLine(r));
    const coast = plan.ROADS[5];
    expect(plan.nearestOnRoad(coast, 150, -100)).toEqual(nearestOnRoad(coast, 150, -100));
    // Spot values taken from the plan before the helpers moved.
    expect(plan.nearestOnRoad(coast, 150, -100).d).toBeCloseTo(0.1379364942129925, 12);
    expect(plan.onRoad(150, -100)).toBe(true);
    expect(plan.onRoad(150, -90)).toBe(false);
    expect(plan.groundAt(0, 0)).toBeCloseTo(0.12, 12);
  });
});
