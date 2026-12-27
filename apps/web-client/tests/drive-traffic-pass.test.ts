import { describe, expect, it } from 'vitest';
import { at, LANE, LIGHTS_LINE, type Lane } from '../src/drive/lanes';
import { buildGraph } from '../src/drive/harbor-graph';
import { TrafficSim, type Obstacle } from '../src/drive/traffic-sim';

const SIZE = { length: 4.2, width: 1.76 };
type Sim = TrafficSim;
const enter = (sim: TrafficSim, car: unknown, lane: Lane, s: number): void => (sim as unknown as { enterLane(c: unknown, l: Lane, s: number): void }).enterLane(car, lane, s);

/** Distance from a point to a car's outline. */
function gap(c: { x: number; z: number; yaw: number; length: number; width: number }, x: number, z: number): number {
  const dx = x - c.x;
  const dz = z - c.z;
  const along = Math.abs(dx * Math.sin(c.yaw) + dz * Math.cos(c.yaw)) - c.length / 2;
  const across = Math.abs(dx * Math.cos(c.yaw) - dz * Math.sin(c.yaw)) - c.width / 2;
  return Math.hypot(Math.max(along, 0), Math.max(across, 0)) + Math.min(Math.max(along, across), 0);
}

/** A car on Quay Road eastbound at s, and a bicycle riding the same lane `ahead` metres on at `speed`. */
function quay(sim: Sim, s: number): Lane {
  sim.spawn([SIZE]);
  const lane = sim.graph.lanes.find((l) => l.id === 'quay+')!;
  enter(sim, sim.cars[0], lane, s);
  sim.cars[0].speed = 8;
  return lane;
}

describe('traffic and a slow bicycle', () => {
  it('overtakes it with room to spare when the other lane is free', () => {
    const sim = new TrafficSim([], 5, buildGraph());
    const lane = quay(sim, 12);
    const car = sim.cars[0];
    const p = { x: 0, z: 0, yaw: 0 };
    let bs = 30;
    const bike: Obstacle = { x: 0, z: 0, yaw: 0, hl: 1.1, hw: 0.95, speed: 4, kind: 'bike' };
    let closest = Infinity;
    let swung = 0;
    for (let i = 0; i < 60 * 20; i++) {
      bs += 4 / 60;
      at(lane.path, bs, LANE + 0.3, p);
      bike.x = p.x; bike.z = p.z; bike.yaw = p.yaw;
      sim.step(1 / 60, 100 + i / 60, [bike]);
      // The bike itself is about 0.3 m either side of its middle.
      closest = Math.min(closest, gap(car, bike.x, bike.z) - 0.3);
      swung = Math.max(swung, car.swing);
      if (car.s > bs + 15 && car.swing === 0) break;
    }
    expect(swung).toBe(1);
    expect(car.s).toBeGreaterThan(bs + 10);
    expect(car.swing).toBe(0);
    expect(closest).toBeGreaterThan(1);
  });

  it('stays behind while a car comes the other way', () => {
    const sim = new TrafficSim([], 5, buildGraph());
    sim.spawn([SIZE, SIZE]);
    const lane = sim.graph.lanes.find((l) => l.id === 'quay+')!;
    const back = sim.graph.lanes.find((l) => l.id === 'quay-')!;
    enter(sim, sim.cars[0], lane, 12);
    enter(sim, sim.cars[1], back, back.path.length - 90);
    const [car, other] = sim.cars;
    const p = { x: 0, z: 0, yaw: 0 };
    let bs = 24;
    const bike: Obstacle = { x: 0, z: 0, yaw: 0, hl: 1.1, hw: 0.95, speed: 4, kind: 'bike' };
    let swingWhileComing = 0;
    for (let i = 0; i < 60 * 6; i++) {
      bs += 4 / 60;
      at(lane.path, bs, LANE + 0.3, p);
      bike.x = p.x; bike.z = p.z; bike.yaw = p.yaw;
      sim.step(1 / 60, 100 + i / 60, [bike]);
      const coming = (other.x - car.x) * Math.sin(car.yaw) > 0;
      if (coming) swingWhileComing = Math.max(swingWhileComing, car.swing);
      expect(gap(car, bike.x, bike.z)).toBeGreaterThan(0.5);
    }
    expect(swingWhileComing).toBeLessThan(0.05);
  });
});

describe('traffic lights', () => {
  it('cars wait at the painted stop line, never on the zebra', () => {
    const sim = new TrafficSim([], 9, buildGraph());
    sim.spawn([SIZE, SIZE, SIZE, SIZE, SIZE]);
    const stops: number[] = [];
    for (let f = 0; f < 30 * 240; f++) {
      sim.step(1 / 30, f / 30, []);
      for (const c of sim.cars) {
        const lane = c.piece as Lane;
        if (lane.minor === undefined || !lane.to.lights || c.speed > 0.05) continue;
        const left = lane.path.length - c.s;
        if (left > 12) continue;
        const fx = c.x + Math.sin(c.yaw) * c.length / 2;
        const fz = c.z + Math.cos(c.yaw) * c.length / 2;
        const toCentre = lane.axis === 'x' ? Math.abs(fx - lane.to.x) : Math.abs(fz - lane.to.z);
        // The zebra reaches 6.5 m from the middle; a car caught by the amber may stop a little short of the line.
        expect(toCentre).toBeGreaterThan(6.7);
        // The first in the queue comes right up to the line.
        if (!sim.cars.some((o) => o !== c && o.piece === lane && o.s > c.s)) expect(toCentre).toBeLessThan(LIGHTS_LINE + 1.5);
        stops.push(toCentre);
      }
    }
    expect(stops.length).toBeGreaterThan(30);
    stops.sort((a, b) => a - b);
    // Nearly always right at the painted line.
    expect(stops[Math.floor(stops.length * 0.1)]).toBeGreaterThan(LIGHTS_LINE - 0.1);
  });
});
