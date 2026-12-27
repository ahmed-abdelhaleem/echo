import { describe, expect, it } from 'vitest';
import { buildGraph } from '../src/drive/harbor-graph';
import { BODY_ROOM, HOOT, TrafficSim, type Obstacle, type SimCar } from '../src/drive/traffic-sim';

const DT = 1 / 60;
/** Clearance from somebody's middle to a car's body. */
function gap(car: SimCar, o: { x: number; z: number }): number {
  const dx = o.x - car.x;
  const dz = o.z - car.z;
  const c = Math.cos(car.yaw);
  const s = Math.sin(car.yaw);
  const lx = Math.abs(c * dx - s * dz) - car.width / 2;
  const lz = Math.abs(s * dx + c * dz) - car.length / 2;
  return Math.hypot(Math.max(lx, 0), Math.max(lz, 0)) + Math.min(Math.max(lx, lz), 0);
}
const person = (x: number, z: number): Obstacle => ({ x, z, yaw: 0, hl: 0.3, hw: 0.3, speed: 0, kind: 'person' });
/** A tuk-tuk's size, as Siwa's lanes have them. */
const TUK = { length: 2.7, width: 1.3, top: 8 };

describe('vehicles and people on foot', () => {
  it('brake for somebody standing in the lane and wait, then sound the horn', () => {
    const sim = new TrafficSim([], 7, buildGraph());
    sim.spawn([TUK]);
    const car = sim.cars[0];
    for (let i = 0; i < 240; i++) sim.step(DT, i * DT, []);
    expect(car.speed).toBeGreaterThan(3);
    const who = person(car.x + Math.sin(car.yaw) * 14, car.z + Math.cos(car.yaw) * 14);
    let least = Infinity;
    for (let i = 0; i < 60 * 12; i++) { sim.step(DT, 4 + i * DT, [who]); least = Math.min(least, gap(car, who)); }
    expect(car.speed).toBe(0);
    expect(least).toBeGreaterThan(1);
    expect(car.held ?? 0).not.toBe(0);
    // Held up: a horn after HOOT.after, and again every HOOT.again, never a barrage.
    expect(car.hoots).toBeGreaterThanOrEqual(1);
    expect(car.hoots).toBeLessThanOrEqual(1 + Math.ceil((12 - HOOT.after) / HOOT.again));
  });

  it('never close on somebody who steps out right at the bumper, beside the body or into a turn', () => {
    let tried = 0;
    for (const seed of [3, 7, 11, 19]) {
      for (const [ahead, side] of [[1.6, 0], [1.2, 0.5], [0.4, 0.95], [-0.6, 0.95], [1.5, -0.8], [2.4, 0.3]] as const) {
        for (const after of [200, 420, 700, 1100]) {
          const sim = new TrafficSim([], seed, buildGraph());
          sim.spawn([TUK, { length: 4.2, width: 1.76 }]);
          for (let i = 0; i < after; i++) sim.step(DT, i * DT, []);
          for (const car of sim.cars) {
            const fx = Math.sin(car.yaw);
            const fz = Math.cos(car.yaw);
            const d = ahead + (ahead > 0 ? car.length / 2 : 0);
            const who = person(car.x + fx * d + fz * side, car.z + fz * d - fx * side);
            let before = gap(car, who);
            tried++;
            for (let i = 0; i < 180; i++) {
              sim.step(DT, (after + i) * DT, [who]);
              const now = gap(car, who);
              // It may pass her by, but no step brings its body up against her.
              if (now < BODY_ROOM - 1e-6) expect(now, `seed ${seed} ahead ${ahead} side ${side} after ${after} frame ${i}`).toBeGreaterThanOrEqual(before - 1e-5);
              before = now;
            }
          }
        }
      }
    }
    expect(tried).toBeGreaterThan(150);
  });

  it('drive on as before when nobody is near', () => {
    const [a, b] = [new TrafficSim([], 7, buildGraph()), new TrafficSim([], 7, buildGraph())];
    a.spawn([TUK, TUK]);
    b.spawn([TUK, TUK]);
    for (let i = 0; i < 1200; i++) { a.step(DT, i * DT, []); b.step(DT, i * DT, [person(4000, 4000)]); }
    expect(b.cars.map((c) => [c.x, c.z, c.speed])).toEqual(a.cars.map((c) => [c.x, c.z, c.speed]));
    expect(a.cars.every((c) => !c.hoots)).toBe(true);
  });
});
