import { describe, expect, it } from 'vitest';
import { LANE } from '../src/drive/lanes';
import { buildGraph } from '../src/drive/harbor-graph';
import { TrafficSim, type Obstacle, type SimCar } from '../src/drive/traffic-sim';
import { PARKED } from '../src/places/town-plan';
import { signalAt } from '../src/places/town-lights';

const parked = (): Obstacle[] => PARKED.map((p) => ({ x: p.x, z: p.z, yaw: p.yaw, hl: 2.05, hw: 0.88, speed: 0, kind: 'parked' as const }));
const SIZES = [4.0, 4.4, 4.2, 4.5, 3.9, 4.1, 4.3].map((length) => ({ length, width: 1.76 }));

/** Separating-axis test for two cars as rectangles, with a small allowance. */
function overlap(a: { x: number; z: number; yaw: number; hl: number; hw: number }, b: typeof a, pad = 0.05): boolean {
  const axes = [a.yaw, a.yaw + Math.PI / 2, b.yaw, b.yaw + Math.PI / 2];
  for (const t of axes) {
    const ax = Math.sin(t);
    const az = Math.cos(t);
    const r = (o: typeof a): number => Math.abs(Math.sin(o.yaw) * ax + Math.cos(o.yaw) * az) * o.hl + Math.abs(Math.cos(o.yaw) * ax - Math.sin(o.yaw) * az) * o.hw;
    if (Math.abs((a.x - b.x) * ax + (a.z - b.z) * az) > r(a) + r(b) - pad) return false;
  }
  return true;
}
const rect = (c: SimCar) => ({ x: c.x, z: c.z, yaw: c.yaw, hl: c.length / 2, hw: c.width / 2 });

describe('lane graph', () => {
  it('connects every lane onward without u-turns', () => {
    const g = buildGraph();
    for (const lane of g.lanes) {
      const ways = lane.to.turns.filter((t) => t.from === lane);
      expect(ways.length).toBeGreaterThan(0);
      for (const t of ways) expect(t.to.id.slice(0, -1) === lane.id.slice(0, -1) && t.to.to === lane.from).toBe(false);
    }
  });
  it('keeps right', () => {
    const g = buildGraph();
    const quay = g.lanes.find((l) => l.id === 'quay+')!;
    // Eastbound on Quay Road keeps to the south side, +z.
    expect(quay.path.z[10]).toBeCloseTo(48, 3);
    expect(Math.cos(quay.path.yaw[10])).toBeCloseTo(0, 3);
    expect(LANE).toBeGreaterThan(0);
  });
});

describe('traffic', () => {
  for (const count of [7, 5, 3, 1]) {
    it(`${count} cars drive 5 minutes without touching, gridlock or running reds`, () => {
      const sim = new TrafficSim(parked(), 11 + count, buildGraph());
      sim.spawn(SIZES.slice(0, count));
      const standing = parked();
      const dt = 1 / 30;
      let ran = 0;
      let longest = 0;
      const startTravel = sim.cars.map(() => 0);
      for (let f = 0; f < 300 * 30; f++) {
        const now = f * dt;
        const before = sim.cars.map((c) => ({ piece: c.piece, s: c.s }));
        sim.step(dt, now, []);
        sim.cars.forEach((c, i) => {
          // Entered a junction on red.
          const was = before[i].piece as { to?: { lights: boolean; x: number; z: number }; axis?: 'x' | 'z' };
          if (was.to && c.piece !== before[i].piece && was.to.lights && signalAt(was.to, was.axis!, now) === 'red' && before[i].s < (before[i].piece.path.length - 1)) ran++;
          longest = Math.max(longest, c.waited);
          for (const p of standing) if (overlap(rect(c), p)) expect.fail(`car ${c.id} into parked at ${p.x},${p.z} t=${now.toFixed(1)}`);
        });
        for (let i = 0; i < sim.cars.length; i++) for (let k = i + 1; k < sim.cars.length; k++) {
          if (overlap(rect(sim.cars[i]), rect(sim.cars[k]))) expect.fail(`cars ${i} ${k} at t=${now.toFixed(1)} ${sim.cars[i].x.toFixed(1)},${sim.cars[i].z.toFixed(1)}`);
        }
      }
      sim.cars.forEach((c, i) => expect(c.travelled - startTravel[i]).toBeGreaterThan(600));
      expect(longest).toBeLessThan(40);
      expect(ran).toBe(0);
    }, 60_000);
  }

  it('stops for a person standing in the lane', () => {
    const sim = new TrafficSim([], 3, buildGraph());
    sim.spawn([SIZES[0]]);
    const car = sim.cars[0];
    // Someone ahead in the car's own lane.
    const fx = Math.sin(car.yaw);
    const fz = Math.cos(car.yaw);
    const person: Obstacle = { x: car.x + fx * 25, z: car.z + fz * 25, yaw: 0, hl: 0.3, hw: 0.3, speed: 0, kind: 'person' };
    for (let f = 0; f < 30 * 20; f++) sim.step(1 / 30, 100 + f / 30, [person]);
    expect(car.speed).toBeLessThan(0.1);
    expect(Math.hypot(car.x - person.x, car.z - person.z)).toBeGreaterThan(car.length / 2 + 1.5);
  });
});
