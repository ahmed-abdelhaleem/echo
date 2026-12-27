import { describe, expect, it } from 'vitest';
import { BLOCKS, centreLine, COURTYARD_LAWN, CROSSINGS, EXIT_TRACK, groundAt, JUNCTIONS, KERB, landHeight, nearestOnRoad, onRoad, PARKED, PLANTERS, ROADS, shoreDistance, SPOTS, TOWN } from '../src/places/town-plan';
import { CollisionWorld, findPath } from '../src/world/collision';

describe('town plan', () => {
  it('puts every road, door and landmark on dry land', () => {
    for (const r of ROADS) for (const p of centreLine(r)) expect(shoreDistance(p.x, p.z), `${r.id} ${p.x},${p.z}`).toBeGreaterThan(r.width / 2 + 1.5);
    for (const [k, s] of Object.entries(SPOTS)) if (k !== 'pierHead') expect(shoreDistance(s.x, s.z), k).toBeGreaterThan(0.5);
    expect(shoreDistance(0, 90)).toBeLessThan(-20);
    expect(shoreDistance(240, 20)).toBeLessThan(-20);
    expect(shoreDistance(0, 0)).toBeGreaterThan(50);
  });

  it('keeps every slope gentle enough to walk and drive', () => {
    for (const r of ROADS) {
      const line = centreLine(r);
      for (let i = 1; i < line.length; i++) {
        const run = Math.hypot(line[i].x - line[i - 1].x, line[i].z - line[i - 1].z);
        if (run > 0.5) expect(Math.abs(landHeight(line[i].x, line[i].z) - landHeight(line[i - 1].x, line[i - 1].z)) / run, r.id).toBeLessThan(0.3);
      }
    }
  });

  it('keeps blocks clear of tarmac, and crossings and parked cars on it', () => {
    for (const [k, b] of Object.entries(BLOCKS)) for (const [x, z] of [[b.x0, b.z0], [b.x1, b.z0], [b.x0, b.z1], [b.x1, b.z1], [(b.x0 + b.x1) / 2, (b.z0 + b.z1) / 2]]) expect(onRoad(x, z), `${k} ${x},${z}`).toBe(false);
    for (const c of CROSSINGS) expect(onRoad(c.x, c.z), c.id).toBe(true);
    for (const j of JUNCTIONS) expect(onRoad(j.x, j.z)).toBe(true);
    for (const p of PARKED) if (p.id !== 'p7') expect(onRoad(p.x, p.z), p.id).toBe(true);
    expect(groundAt(SPOTS.home.x, SPOTS.home.z)).toBeCloseTo(KERB);
    expect(groundAt(0, 4)).toBeCloseTo(0);
  });
});

describe('out along the coast road', () => {
  const OUT = ['layBy', 'breakdown', 'firePit', 'westGate'] as const;

  it('puts the lay-by, the breakdown, the fire pit and the farm gate on flat open ground a car can reach', () => {
    for (const k of OUT) {
      const s = SPOTS[k];
      let lo = Infinity;
      let hi = -Infinity;
      for (let a = 0; a < 16; a++) for (const r of [1.5, 3]) {
        const h = landHeight(s.x + Math.cos(a) * r, s.z + Math.sin(a) * r);
        lo = Math.min(lo, h);
        hi = Math.max(hi, h);
      }
      expect(hi - lo, `${k} flat`).toBeLessThan(0.4);
      expect(onRoad(s.x, s.z), `${k} off the lane`).toBe(false);
      expect(shoreDistance(s.x, s.z), `${k} dry`).toBeGreaterThan(5);
      const road = nearestOnRoad(ROADS[5], s.x, s.z).d;
      expect(road, `${k} by car`).toBeLessThan(15);
      expect(road, `${k} beside the road`).toBeGreaterThan(ROADS[5].width / 2 + 0.5);
      expect(Number.isFinite(s.yaw)).toBe(true);
    }
    // The lay-by and the farm gate are on the west road, the breakdown on the way to the lighthouse.
    expect(SPOTS.layBy.x).toBeLessThan(-170);
    expect(SPOTS.westGate.x).toBeLessThan(-170);
    expect(SPOTS.breakdown.x).toBeGreaterThan(100);
    // The fire pit is a walk from the promenade, not on it.
    expect(BLOCKS.promenade.x0 - SPOTS.firePit.x).toBeGreaterThan(15);
  });

  it('runs the farm track from the coast road to the edge of the map', () => {
    const first = EXIT_TRACK[0];
    const last = EXIT_TRACK[EXIT_TRACK.length - 1];
    expect(nearestOnRoad(ROADS[5], first.x, first.z).d).toBeLessThan(ROADS[5].width / 2 + 0.8);
    expect(Math.abs(last.x - TOWN.x0)).toBeLessThan(1);
    for (let i = 1; i < EXIT_TRACK.length; i++) {
      const a = EXIT_TRACK[i - 1];
      const b = EXIT_TRACK[i];
      expect(Math.abs(landHeight(b.x, b.z) - landHeight(a.x, a.z)) / Math.hypot(b.x - a.x, b.z - a.z)).toBeLessThan(0.12);
    }
  });

  it('keeps the planters and the courtyard lawn inside their blocks', () => {
    const inside = (r: { x0: number; x1: number; z0: number; z1: number }, x: number, z: number): boolean => x > r.x0 && x < r.x1 && z > r.z0 && z < r.z1;
    for (const p of PLANTERS.market) expect(inside(BLOCKS.market, p.x, p.z)).toBe(true);
    for (const p of PLANTERS.courtyard) expect(inside(BLOCKS.apartments, p.x, p.z)).toBe(true);
    expect(inside(BLOCKS.apartments, COURTYARD_LAWN.x0, COURTYARD_LAWN.z0) && inside(BLOCKS.apartments, COURTYARD_LAWN.x1, COURTYARD_LAWN.z1)).toBe(true);
  });
});

describe('a large world', () => {
  it('gives the same answers from the grid as from checking everything', () => {
    const small = new CollisionWorld({ x0: -200, x1: 200, z0: -200, z1: 200 });
    const large = new CollisionWorld({ x0: -200, x1: 200, z0: -200, z1: 200 });
    let seed = 7;
    const r = (): number => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    for (let i = 0; i < 110; i++) {
      const a = [r() * 160 - 80, r() * 160 - 80, 1 + r() * 12, 1 + r() * 12] as const;
      const o = { yaw: r() * 3, y1: 3, camera: true };
      small.box('b', ...a, o);
      large.box('b', ...a, o);
    }
    for (let i = 0; i < 300; i++) large.post('far', 150 + (i % 20), -150 + Math.floor(i / 20), 0.2);
    for (let i = 0; i < 400; i++) {
      const p = { x: r() * 160 - 80, z: r() * 160 - 80 };
      expect(large.isFree(p.x, p.z, 0.24)).toBe(small.isFree(p.x, p.z, 0.24));
      const yaw = r() * 6;
      const c = [p.x, 1.5, p.z, Math.sin(yaw), 0, Math.cos(yaw), 9, 0.1] as const;
      expect(large.castCamera(...c)).toBeCloseTo(small.castCamera(...c), 6);
    }
  });

  it('finds a long way round quickly', () => {
    const w = new CollisionWorld({ x0: -235, x1: 215, z0: -185, z1: 100 });
    for (let x = -50; x <= 50; x += 25) w.box('house', x, 0, 20, 30);
    const t = performance.now();
    const path = findPath(w, { x: -30, z: -40 }, { x: 60, z: 40 }, 0.24);
    expect(performance.now() - t).toBeLessThan(400);
    expect(path.at(-1)).toEqual({ x: 60, z: 40 });
  });
});
