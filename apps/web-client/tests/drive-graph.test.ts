import { describe, expect, it } from 'vitest';
import { bikeTop } from '../src/drive/bike-ground';
import { BIKE_TOP } from '../src/drive/bike-physics';
import { terrainOf } from '../src/drive/car';
import { graphFrom, type GraphSpec } from '../src/drive/lanes';
import { honk, peopleAround, resetRoad, road } from '../src/drive/road-state';
import { RoadWatch } from '../src/drive/road-watch';
import { TrafficSim } from '../src/drive/traffic-sim';
import type { Signal } from '../src/open/types';
import { CollisionWorld } from '../src/world/collision';

/** A place that is not Harbor: one square of streets with a slow lane across it, no lights. */
const SQUARE: GraphSpec = {
  nodes: [{ id: 'nw', x: 0, z: 0, lights: false }, { id: 'ne', x: 120, z: 0, lights: false }, { id: 'se', x: 120, z: 120, lights: false }, { id: 'sw', x: 0, z: 120, lights: false }],
  edges: [
    { id: 'north', a: 'nw', b: 'ne', points: [{ x: 0, z: 0 }, { x: 120, z: 0 }], top: 9 },
    { id: 'east', a: 'ne', b: 'se', points: [{ x: 120, z: 0 }, { x: 120, z: 120 }], top: 9, limit: (_x, z) => (z > 40 && z < 80 ? 4 : undefined) },
    { id: 'south', a: 'se', b: 'sw', points: [{ x: 120, z: 120 }, { x: 0, z: 120 }], top: 9 },
    { id: 'west', a: 'sw', b: 'nw', points: [{ x: 0, z: 120 }, { x: 0, z: 0 }], top: 9 },
  ],
  ring: ['north', 'east', 'south', 'west'],
};

describe('a road graph from any place', () => {
  it('makes a lane each way per road and a turn for every way through a junction', () => {
    const g = graphFrom(SQUARE);
    expect(g.lanes.map((l) => l.id).sort()).toEqual(['east+', 'east-', 'north+', 'north-', 'south+', 'south-', 'west+', 'west-']);
    // At each corner: on from either road, in both directions. No turning back on the same road.
    expect(g.turns).toHaveLength(8);
    expect(g.turns.every((t) => t.from.id.slice(0, -1) !== t.to.id.slice(0, -1))).toBe(true);
    expect(g.signal).toBeNull();
    expect(g.ring).toEqual(SQUARE.ring);
  });

  it('lowers the speed where the place says so and nowhere else', () => {
    const lane = graphFrom(SQUARE).lanes.find((l) => l.id === 'east+')!;
    const at = (z: number): number => lane.path.limit[lane.path.z.findIndex((v) => Math.abs(v - z) < 0.6)];
    expect(at(60)).toBe(4);
    expect(at(20)).toBe(9);
  });

  it('refuses an edge that names a junction the place does not have', () => {
    expect(() => graphFrom({ ...SQUARE, edges: [{ id: 'lost', a: 'nw', b: 'nowhere', points: [{ x: 0, z: 0 }, { x: 9, z: 9 }], top: 9 }] })).toThrow(/nowhere/);
  });

  it('drives cars round it by its own rules: ring cars stay on the ring, slow kinds stay slow, nobody leaves the road', () => {
    const g = graphFrom({ ...SQUARE, ring: ['north', 'east', 'south', 'west'] });
    const sim = new TrafficSim([], 5, g);
    sim.spawn([{ length: 4, width: 1.7 }, { length: 2.6, width: 1.3, top: 3 }, { length: 4, width: 1.7, ring: true }]);
    let fastest = 0;
    for (let i = 0; i < 60 * 120; i++) {
      sim.step(1 / 60, i / 60, []);
      fastest = Math.max(fastest, sim.cars[1].speed);
      for (const c of sim.cars) expect(Math.min(Math.abs(c.x), Math.abs(c.x - 120), Math.abs(c.z), Math.abs(c.z - 120))).toBeLessThan(4.5);
    }
    expect(fastest).toBeLessThanOrEqual(3 + 1e-6);
    expect(fastest).toBeGreaterThan(2);
    expect(sim.cars[0].travelled).toBeGreaterThan(200);
    expect(sim.cars.every((c) => [c.x, c.z, c.yaw, c.speed].every(Number.isFinite))).toBe(true);
  });

  it('obeys the lights the place gives it, at the nodes that have them', () => {
    let light: Signal = 'red';
    const g = graphFrom({ ...SQUARE, nodes: SQUARE.nodes.map((n) => ({ ...n, lights: n.id === 'ne' })), signal: () => light });
    const sim = new TrafficSim([], 3, g);
    sim.spawn([{ length: 4, width: 1.7 }]);
    const car = sim.cars[0];
    const lane = g.lanes.find((l) => l.id === 'north+')!;
    car.piece = lane;
    car.s = lane.path.length - 40;
    for (let i = 0; i < 60 * 20; i++) sim.step(1 / 60, i / 60, []);
    // Held at the line.
    expect(car.piece).toBe(lane);
    expect(car.speed).toBeLessThan(0.05);
    expect(car.s).toBeLessThanOrEqual(lane.stop + 0.01);
    light = 'green';
    for (let i = 0; i < 60 * 10; i++) sim.step(1 / 60, 20 + i / 60, []);
    expect(car.piece).not.toBe(lane);
  });
});

describe('the ground a place gives its wheels', () => {
  it('is rough off the road and the paving, and keeps cars off a pier', () => {
    const t = terrainOf({
      ground: (x) => x * 0.1, onRoad: (x) => Math.abs(x) < 3, surface: (x) => (x > 20 ? 'stone' : 'sand'),
      pier: [{ x0: -2, x1: 2, z0: 50, z1: 80 }],
    });
    expect(t.height(10, 0)).toBeCloseTo(1);
    expect(t.rough(0, 0)).toBe(false);
    expect(t.rough(10, 0)).toBe(true);
    expect(t.rough(30, 0)).toBe(false);
    const p = { x: 0, z: 60 };
    expect(t.keepOut!(p, 0.5)).toBe(true);
    expect(p.x < -2.4 || p.x > 2.4 || p.z < 49).toBe(true);
    expect(terrainOf({ ground: () => 0, onRoad: () => true, surface: () => 'stone' }).keepOut).toBeUndefined();
  });

  it('slows a bicycle by the place’s own surfaces', () => {
    const top = bikeTop((x) => (x < 0 ? 'sand' : x < 10 ? 'snow' : x < 20 ? 'wood' : 'stone'));
    expect(top(-5, 0)).toBeLessThan(3);
    expect(top(5, 0)).toBeLessThan(BIKE_TOP);
    expect(top(15, 0)).toBe(2.6);
    expect(top(25, 0)).toBe(BIKE_TOP);
  });
});

describe('what the road shares', () => {
  it('finds the crowd through whoever owns it, and is handed back clean', () => {
    const world = new CollisionWorld({ x0: -50, x1: 50, z0: -50, z1: 50 });
    const out: { x: number; z: number }[] = [];
    expect(peopleAround(world, 0, 0, 20, out)).toHaveLength(0);
    road.finder = () => [{ x: 1, z: 2 }, { position: { x: 3, z: 4 } }];
    expect(peopleAround(world, 0, 0, 20, out).map((p) => [p.x, p.z])).toEqual([[1, 2], [3, 4]]);
    road.now = 12;
    road.lights = true;
    road.player = { x: 0, z: 0, yaw: 0, speed: 0, length: 4, width: 2, parked: true };
    honk(5, 6);
    expect(road.honk).toEqual({ x: 5, z: 6, at: 12 });
    resetRoad();
    expect(road).toEqual({ hour: 'golden', lights: false, now: 0, player: null, traffic: [], bike: null, honk: { x: 0, z: 0, at: -Infinity }, finder: null });
    expect(peopleAround(world, 0, 0, 20, out)).toHaveLength(0);
  });

  it('notices nothing about lights in a place that has none, and speed only where the place says it is built up', () => {
    const said: string[] = [];
    const w = new RoadWatch((e) => said.push(e), { junctions: [], signalAt: () => 'red', inTown: (x) => x > 100 });
    for (let t = 0; t < 5; t += 0.1) w.update(0.1, t, 0, 0, 0, 15, 4, Infinity);
    expect(said).toEqual([]);
    for (let t = 0; t < 5; t += 0.1) w.update(0.1, t, 150, 0, 0, 15, 4, Infinity);
    expect(said).toEqual(['fast-in-town']);
  });
});
