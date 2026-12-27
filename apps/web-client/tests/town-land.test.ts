import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { BUILT, farRise, roadDistance, SEA, terrainHeight } from '../src/places/town-land-ground';
import { splitByGaps } from '../src/places/town-land-harbour';
import { PARK, parkGrass } from '../src/places/town-land-park';
import { keepClear, pavementSlots, treeSpots } from '../src/places/town-land-streets';
import { edgeRuns } from '../src/places/town-land-edges';
import { CELL, lampGrid } from '../src/places/town-sky-lamps';
import { hullPoint } from '../src/places/town-land-boats';
import { signalCrossings, zoneAt } from '../src/places/town-land-roads';
import { HOURS } from '../src/places/town-sky-dome';
import { roadFittings, wearAt, wearMap } from '../src/places/town-land-wear';
import { BLOCKS, CROSSINGS, EXIT_TRACK, groundAt, JUNCTIONS, KERB, landHeight, PLANTERS, ROADS, shoreDistance, SPOTS, TOWN } from '../src/places/town-plan';

describe('town land', () => {
  it('draws the open ground exactly where feet and wheels rest', () => {
    for (let x = TOWN.x0; x <= TOWN.x1; x += 7.3) for (let z = TOWN.z0; z <= TOWN.z1; z += 6.1) {
      const inside = x > BUILT.x0 - 0.5 && x < BUILT.x1 + 0.5 && z > BUILT.z0 - 0.5 && z < BUILT.z1 + 0.5;
      if (inside || shoreDistance(x, z) < 0.8 || roadDistance(x, z) < 2.8) continue;
      expect(Math.abs(terrainHeight(x, z) - groundAt(x, z)), `${x},${z}`).toBeLessThan(1e-6);
    }
  });

  it('keeps the drawn ground under the tarmac and the pavements', () => {
    for (let x = BUILT.x0 + 0.5; x < BUILT.x1; x += 3.7) for (let z = BUILT.z0 + 0.5; z < BUILT.z1 - 0.5; z += 2.9) {
      expect(terrainHeight(x, z), `${x},${z}`).toBeLessThan(groundAt(x, z) - 0.05);
    }
  });

  it('adds hills only outside the town', () => {
    expect(farRise(0, 0)).toBe(0);
    expect(farRise(TOWN.x0 + 1, TOWN.z0 + 1)).toBe(0);
    expect(farRise(0, TOWN.z0 - 200)).toBeGreaterThan(10);
  });

  it('sinks the shore under the sea, steeply below the promenade wall', () => {
    expect(terrainHeight(0, 63)).toBeLessThan(SEA - 1);
    expect(terrainHeight(-150, 90)).toBeLessThan(SEA);
    expect(terrainHeight(250, 0)).toBeLessThan(SEA);
  });

  it('knows which ground is road, pavement, square and lawn', () => {
    expect(zoneAt(0, 4)).toBe('road');
    expect(zoneAt(0, 9)).toBe('paving');
    expect(zoneAt(30, 30)).toBe('setts');
    expect(zoneAt(-30, 30)).toBe('lawn');
    expect(zoneAt(0, 58)).toBe('promenade');
    expect(zoneAt(-60, 48)).toBe('road');
  });

  it('keeps the park grass off the paths, the pond and the pitch boundary', () => {
    expect(parkGrass(PARK.pond.x, PARK.pond.z)).toBe(0);
    expect(parkGrass(PARK.paths[1][2].x, PARK.paths[1][2].z)).toBe(0);
    expect(parkGrass(-14, 20)).toBeLessThan(0.6);
    expect(parkGrass(-50, 33)).toBeGreaterThan(0.6);
    expect(parkGrass(BLOCKS.park.x0 - 1, 20)).toBe(0);
    // The pond's stand is on dry lawn, a step from the rim.
    const d = Math.hypot(SPOTS.pond.x - PARK.pond.x, SPOTS.pond.z - PARK.pond.z);
    expect(d).toBeGreaterThan(PARK.pond.r + 0.4);
    expect(d).toBeLessThan(PARK.pond.r + 2.5);
  });

  it('stands lamps and trees on pavements, clear of junctions, crossings and stands', () => {
    const { lamps, trees } = pavementSlots();
    expect(lamps.length).toBeGreaterThan(25);
    expect(trees.length).toBeGreaterThan(8);
    for (const s of [...lamps, ...trees]) {
      expect(groundAt(s.x, s.z) - landHeight(s.x, s.z), `${s.x},${s.z}`).toBeCloseTo(KERB, 5);
      for (const j of JUNCTIONS) expect(Math.abs(j.x - s.x) < 6.5 && Math.abs(j.z - s.z) < 6.5).toBe(false);
      for (const c of CROSSINGS) expect(Math.hypot(c.x - s.x, c.z - s.z)).toBeGreaterThan(5);
      for (const p of Object.values(SPOTS)) expect(Math.hypot(p.x - s.x, p.z - s.z)).toBeGreaterThan(2);
    }
    expect(keepClear(SPOTS.home.x, SPOTS.home.z)).toBe(true);
  });

  it('cuts gaps out of a run', () => {
    expect(splitByGaps(0, 10, [[2, 3], [5, 6]])).toEqual([[0, 2], [3, 5], [6, 10]]);
    expect(splitByGaps(0, 10, [[-1, 1], [9, 12]])).toEqual([[1, 9]]);
    expect(splitByGaps(0, 10, [[-1, 11]])).toEqual([]);
  });

  it('lists for every square of town the lamps that reach it, strongest first', () => {
    const lamp = (x: number, z: number, power: number, reach: number) => ({ at: new Vector3(x, 4, z), color: 0xffffff, power, reach });
    const lamps = [lamp(10, 10, 20, 12), lamp(14, 10, 5, 12), lamp(60, 60, 20, 10), lamp(11, 11, 60, 1)];
    const g = lampGrid(lamps, { x0: 0, x1: 80, z0: 0, z1: 80 });
    expect(g.w).toBe(80 / CELL);
    // The far-off point of light lights nothing.
    expect(g.used).toHaveLength(3);
    const cell = (x: number, z: number): number[] => Array.from(g.cells.slice((Math.floor(z / CELL) * g.w + Math.floor(x / CELL)) * 4, (Math.floor(z / CELL) * g.w + Math.floor(x / CELL)) * 4 + 4));
    expect(cell(10, 10)).toEqual([0, 1, -1, -1]);
    expect(cell(60, 60)).toEqual([2, -1, -1, -1]);
    expect(cell(40, 40)).toEqual([-1, -1, -1, -1]);
    // Never more than four, and every one listed really reaches the square.
    const many = Array.from({ length: 9 }, (_, i) => lamp(20 + i, 20, 10 + i, 8));
    const h = lampGrid(many, { x0: 0, x1: 40, z0: 0, z1: 40 });
    expect(Array.from(h.cells.slice((5 * h.w + 6) * 4, (5 * h.w + 6) * 4 + 4)).every((i) => i >= 0)).toBe(true);
  });

  it('shapes a boat: symmetric, fine at the bow, keel under the water, sheer rising forward', () => {
    const L = 6;
    const beam = (s: number): number => hullPoint(L, s, 0)[0];
    expect(beam(0.4)).toBeGreaterThan(beam(0.95));
    expect(beam(0.4)).toBeGreaterThan(beam(0));
    expect(hullPoint(L, 0.5, 1)[1]).toBeLessThan(-0.2);
    expect(hullPoint(L, 1, 0)[1]).toBeGreaterThan(hullPoint(L, 0.3, 0)[1]);
    expect(Math.abs(hullPoint(L, 0.5, 1)[0])).toBeLessThan(1e-6);
  });

  it('paints a zebra on every arm of the junctions with lights, where people cross', () => {
    const z = signalCrossings();
    expect(z).toHaveLength(JUNCTIONS.filter((j) => j.lights).length * 3);
    for (const c of z) {
      expect(zoneAt(c.x, c.z), `${c.x},${c.z}`).toBe('road');
      const j = JUNCTIONS.find((k) => k.lights && Math.abs(k.x - c.x) < 8 && Math.abs(k.z - c.z) < 8)!;
      expect(j).toBeTruthy();
      // Out of the junction's box, on the arm.
      expect(Math.max(Math.abs(c.x - j.x), Math.abs(c.z - j.z))).toBeGreaterThan(4);
    }
  });

  it('leaves room to pass between a street tree and the houses on a narrow pavement', () => {
    const { trees } = pavementSlots();
    for (const r of ROADS.filter((x) => x.kind === 'street' && x.pavement < 3)) {
      const [a, b] = r.points;
      const alongX = a.z === b.z;
      for (const t of trees) {
        const off = alongX ? Math.abs(t.z - a.z) : Math.abs(t.x - a.x);
        const along = alongX ? t.x : t.z;
        if (off > r.width / 2 + r.pavement || along < Math.min(alongX ? a.x : a.z, alongX ? b.x : b.z) || along > Math.max(alongX ? a.x : a.z, alongX ? b.x : b.z)) continue;
        // Pavement's outer edge less the trunk.
        expect(r.width / 2 + r.pavement - off - 0.3, `${t.x},${t.z}`).toBeGreaterThan(1.5);
      }
    }
  });

  it('lights the evening from a low sun, then lamps and a moon', () => {
    expect(HOURS.golden.light[1]).toBeGreaterThan(0.05);
    expect(HOURS.golden.light[1]).toBeLessThan(0.35);
    // The sun sets over the sea in the south-west.
    expect(HOURS.golden.sun[0]).toBeLessThan(0);
    expect(HOURS.golden.sun[2]).toBeGreaterThan(0);
    expect(HOURS.night.sun[1]).toBeLessThan(0);
    expect(HOURS.late.moon).toBe(1);
    expect(HOURS.late.fogDensity).toBeGreaterThan(HOURS.golden.fogDensity);
  });

  it('wears the tarmac where tyres run and grimes it at the kerb', () => {
    const map = wearMap();
    // High Street runs along x at z = 4, 7 m wide: lanes centred 1.75 m either side.
    const at = (u: number) => wearAt(map, 20.25, 4 + u);
    expect(at(1.75 - 0.8).tracks).toBeGreaterThan(0.7);
    expect(at(-(1.75 + 0.8)).tracks).toBeGreaterThan(0.7);
    expect(at(0).tracks).toBeLessThan(0.2);
    expect(at(1.75).oil).toBeGreaterThan(0.7);
    expect(at(3.3).gutter).toBeGreaterThan(0.6);
    expect(at(0.5).gutter).toBe(0);
    // Pavement and squares carry nothing.
    expect(wearAt(map, 20.25, 9).road).toBe(0);
    expect(wearAt(map, 28, 25).road).toBe(0);
    expect(wearAt(map, 1e4, 0).road).toBe(0);
  });

  it('sets manholes in a lane and drains in the gutter, never on a junction or crossing', () => {
    const { manholes, drains } = roadFittings();
    expect(manholes.length).toBeGreaterThan(8);
    expect(drains.length).toBeGreaterThan(20);
    const streets = ROADS.filter((r) => r.kind === 'street');
    for (const p of [...manholes, ...drains]) {
      expect(JUNCTIONS.every((j) => Math.abs(j.x - p.x) > 3.5 || Math.abs(j.z - p.z) > 3.5)).toBe(true);
      expect(CROSSINGS.every((c) => Math.hypot(c.x - p.x, c.z - p.z) > 3)).toBe(true);
      expect(Math.abs(groundAt(p.x, p.z) - landHeight(p.x, p.z))).toBeLessThan(1e-6);
      expect(streets.some((r) => { const [a, b] = r.points; return a.z === b.z ? Math.abs(p.z - a.z) < r.width / 2 : Math.abs(p.x - a.x) < r.width / 2; })).toBe(true);
    }
  });

  it('lights golden hour with a strong sun against a cooler, weaker sky', () => {
    const g = HOURS.golden;
    expect(g.lightPower / g.fill).toBeGreaterThan(4.5);
    expect(g.camFill).toBeLessThan(0.5);
    // The sky fill is bluer than the sun.
    const blue = (c: number): number => (c & 0xff) / Math.max(1, (c >> 16) & 0xff);
    expect(blue(g.sky)).toBeGreaterThan(blue(g.lightColor) * 2);
  });

  it('walls the land at the edge of the map, with one gap where the gate of the farm track stands', () => {
    const runs = edgeRuns();
    const points = runs.flat();
    const gate = EXIT_TRACK[EXIT_TRACK.length - 1];
    // Every stone of it is just outside the edge, on land.
    for (const p of points) {
      const off = Math.min(Math.abs(p.x - TOWN.x0), Math.abs(p.z - TOWN.z0), Math.abs(p.x - TOWN.x1));
      expect(off).toBeLessThan(0.1);
      expect(shoreDistance(p.x, p.z)).toBeGreaterThan(0.5);
    }
    // Wherever a body can reach the west, north or east edge on land, a wall stands in front of it, except at the gate.
    const covered = (x: number, z: number): boolean => points.some((p) => Math.hypot(p.x - x, p.z - z) < 1.6);
    const missing: string[] = [];
    for (let z = TOWN.z0 + 1; z < 60; z += 3) if (shoreDistance(TOWN.x0, z) > 3 && Math.abs(z - gate.z) > 2.5 && !covered(TOWN.x0, z)) missing.push(`west ${z}`);
    for (let x = TOWN.x0 + 1; x < TOWN.x1; x += 3) if (shoreDistance(x, TOWN.z0) > 3 && !covered(x, TOWN.z0)) missing.push(`north ${x}`);
    for (let z = TOWN.z0 + 1; z < -100; z += 3) if (shoreDistance(TOWN.x1, z) > 3 && !covered(TOWN.x1, z)) missing.push(`east ${z}`);
    expect(missing).toEqual([]);
    expect(covered(TOWN.x0, gate.z)).toBe(false);
  });

  it('keeps trees off the lay-by, the gates, the fire pit, the farm track and the wall, and puts real ones in the planters', () => {
    const trees = treeSpots(pavementSlots().trees);
    for (const t of trees) {
      if (t.planted) continue;
      for (const k of ['layBy', 'westGate', 'firePit', 'breakdown'] as const) expect(Math.hypot(t.x - SPOTS[k].x, t.z - SPOTS[k].z), `${t.kind} at ${k}`).toBeGreaterThan(8);
      if (t.z > TOWN.z0 - 1 && t.z < TOWN.z1) expect(Math.abs(t.x - TOWN.x0) > 2.5 || t.z > 70).toBe(true);
      if (t.x > TOWN.x0 && t.x < TOWN.x1) expect(Math.abs(t.z - TOWN.z0)).toBeGreaterThan(2.5);
    }
    const planted = trees.filter((t) => t.planted);
    expect(planted.filter((t) => t.kind === 'lime')).toHaveLength(PLANTERS.market.length);
    expect(planted.filter((t) => t.kind === 'shrub')).toHaveLength(PLANTERS.courtyard.length * 2);
  });
});
