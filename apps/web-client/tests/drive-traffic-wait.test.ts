import { describe, expect, it } from 'vitest';
import { project, type Lane } from '../src/drive/lanes';
import { buildGraph } from '../src/drive/harbor-graph';
import { PATIENCE, TrafficSim, type Obstacle } from '../src/drive/traffic-sim';
import { PARKED } from '../src/places/town-plan';

const kerb = (): Obstacle[] => PARKED.slice(1).map((p) => ({ x: p.x, z: p.z, yaw: p.yaw, hl: 1.8, hw: 0.78, speed: 0, kind: 'parked' as const }));
const noor = PARKED[0];
const noorCar: Obstacle = { x: noor.x, z: noor.z, yaw: noor.yaw, hl: 1.81, hw: 0.78, speed: 0, kind: 'parked' };

/** One car put on High Street heading west, some way behind Noor's parked car. */
function behindNoor(sim: TrafficSim): { lane: Lane } {
  sim.spawn([{ length: 4.2, width: 1.76 }]);
  // High Street westbound: the road's centre line, driven on its north side.
  const lane = sim.graph.lanes.find((l) => l.id === 'high-')!;
  const s = project(lane.path, noor.x + 22, 2.25).s;
  (sim as unknown as { enterLane(c: unknown, l: Lane, s: number): void }).enterLane(sim.cars[0], lane, s);
  return { lane };
}

describe('traffic patience', () => {
  it('drives round Noor\'s parked car instead of waiting behind it', () => {
    const sim = new TrafficSim(kerb(), 7, buildGraph());
    behindNoor(sim);
    let longest = 0;
    for (let i = 0; i < 60 * 25 && sim.cars[0].x > noor.x - 12; i++) {
      sim.step(1 / 60, i / 60, [noorCar]);
      longest = Math.max(longest, sim.cars[0].waited);
    }
    expect(sim.cars[0].x).toBeLessThan(noor.x - 12);
    expect(longest).toBeLessThan(PATIENCE + 2);
  });

  it('a horn ends a wait, and the car taps its brakes', () => {
    const sim = new TrafficSim(kerb(), 7, buildGraph());
    behindNoor(sim);
    const car = sim.cars[0];
    car.speed = 0;
    sim.honk(car.x + 3, car.z);
    expect(car.waited).toBeGreaterThanOrEqual(PATIENCE);
    sim.step(1 / 60, 0, [noorCar]);
    expect(car.braking).toBe(true);
  });

  it('keeps back from a bicycle ahead in its lane', () => {
    const sim = new TrafficSim(kerb(), 7, buildGraph());
    sim.spawn([{ length: 4.2, width: 1.76 }]);
    const car = sim.cars[0];
    const fx = Math.sin(car.yaw);
    const fz = Math.cos(car.yaw);
    const bike: Obstacle = { x: car.x + fx * 12, z: car.z + fz * 12, yaw: car.yaw, hl: 1.1, hw: 0.95, speed: 0, kind: 'player' };
    let closest = Infinity;
    for (let i = 0; i < 60 * 8; i++) {
      sim.step(1 / 60, i / 60, [bike]);
      closest = Math.min(closest, Math.hypot(car.x - bike.x, car.z - bike.z) - car.length / 2 - bike.hl);
    }
    expect(closest).toBeGreaterThan(1.2);
  });
});
