import { Object3D, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { restOnGround } from '../src/drive/road-state';
import { ON_THE_COAST, ON_THE_ROAD } from '../src/places/harbor-open';
import { buildGraph } from '../src/drive/harbor-graph';
import { TrafficSim, type Obstacle, type SimCar } from '../src/drive/traffic-sim';
import { groundAt, PARKED } from '../src/places/town-plan';

const parked = (): Obstacle[] => PARKED.map((p) => ({ x: p.x, z: p.z, yaw: p.yaw, hl: 2.05, hw: 0.88, speed: 0, kind: 'parked' as const }));
const SIZE = { length: 4.2, width: 1.76 };

/** Seconds between cars passing each of a few points out on the Coast Road, either way. */
function gaps(town: number, seconds: number): { cars: SimCar[]; gaps: number[][] } {
  const sim = new TrafficSim(parked(), 23, buildGraph());
  sim.spawn([...Array.from({ length: town }, () => SIZE), ...Array.from({ length: ON_THE_COAST }, () => ({ ...SIZE, ring: true }))]);
  // The lay-by side, the north road below the viewpoint, the breakdown kerb and the lighthouse bend.
  const points = [{ x: -177, z: -22 }, { x: 0, z: -138 }, { x: 125.7, z: 50 }, { x: 190, z: 20 }];
  const last = points.map(() => 0);
  const out = points.map(() => [] as number[]);
  const near = points.map(() => sim.cars.map(() => false));
  const dt = 1 / 20;
  for (let f = 0; f < seconds / dt; f++) {
    const now = f * dt;
    sim.step(dt, now, []);
    points.forEach((p, k) => sim.cars.forEach((c, i) => {
      const close = Math.hypot(c.x - p.x, c.z - p.z) < 8;
      if (close && !near[k][i]) { out[k].push(now - last[k]); last[k] = now; }
      near[k][i] = close;
    }));
  }
  // The first gap counts from the start, not from a car.
  return { cars: sim.cars, gaps: out.map((g) => g.slice(1)) };
}

describe('cars on the coast road', () => {
  for (const hour of ['golden', 'late'] as const) {
    it(`at ${hour} a car passes out of town about every 30-60 s, never two minutes of nothing`, () => {
      const { cars, gaps: all } = gaps(ON_THE_ROAD[hour], 600);
      for (const g of all) {
        const mean = g.reduce((a, b) => a + b, 0) / g.length;
        expect(g.length).toBeGreaterThan(8);
        // Late at night it is a car now and then, not a stream.
        if (hour === 'late') expect(mean).toBeGreaterThan(20);
        expect(mean).toBeLessThan(60);
        expect(Math.max(...g)).toBeLessThan(80);
      }
      // The ring cars stay on the ring and keep moving.
      for (const c of cars.filter((x) => x.ring)) {
        expect(['coast', 'quay'].some((r) => c.piece.id.startsWith(r) || c.piece.id.includes(`>${r}`))).toBe(true);
        expect(c.travelled).toBeGreaterThan(3000);
      }
    }, 60_000);
  }

  it('the ring cars keep their distance, with the town traffic', () => {
    const sim = new TrafficSim(parked(), 7, buildGraph());
    sim.spawn([...Array.from({ length: 6 }, () => SIZE), ...Array.from({ length: ON_THE_COAST }, () => ({ ...SIZE, ring: true }))]);
    let closest = Infinity;
    for (let f = 0; f < 300 * 20; f++) {
      sim.step(1 / 20, f / 20, []);
      for (let i = 0; i < sim.cars.length; i++) for (let k = i + 1; k < sim.cars.length; k++) {
        const a = sim.cars[i];
        const b = sim.cars[k];
        // Same way, same lane: bumper to bumper distance.
        if (a.piece === b.piece) closest = Math.min(closest, Math.abs(a.s - b.s) - (a.length + b.length) / 2);
      }
    }
    expect(closest).toBeGreaterThan(0.5);
  }, 60_000);
});

describe('parked cars', () => {
  it('rest on all four wheels on a slope, as the van at the lighthouse car park', () => {
    const p = PARKED.find((q) => q.id === 'p7')!;
    const o = new Object3D();
    const wheelBase = 2.9;
    const track = 1.6;
    restOnGround(o, p.x, p.z, p.yaw, wheelBase, track, groundAt);
    o.updateMatrixWorld(true);
    let worst = 0;
    for (const u of [-1, 1]) for (const side of [-1, 1]) {
      const w = new Vector3(side * track / 2, 0, u * wheelBase / 2).applyMatrix4(o.matrixWorld);
      worst = Math.max(worst, Math.abs(w.y - groundAt(w.x, w.z)));
    }
    // Level at the centre's height, the old way, a wheel was up to 0.4 m off.
    expect(worst).toBeLessThan(0.08);
  });
  it('on flat ground they stay level', () => {
    const o = new Object3D();
    restOnGround(o, 0, 0, 1, 2.6, 1.5, () => 0);
    expect(o.position.y).toBe(0);
    expect(Math.abs(o.rotation.x) + Math.abs(o.rotation.z)).toBeLessThan(1e-9);
    expect(o.rotation.y).toBeCloseTo(1, 9);
  });
});
