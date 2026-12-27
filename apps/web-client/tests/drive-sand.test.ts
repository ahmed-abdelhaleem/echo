import { describe, expect, it } from 'vitest';
import { CarPhysics, ROLL_BACK, SOFT_TOP, type Terrain } from '../src/drive/car-physics';
import { CollisionWorld } from '../src/world/collision';

const SIZE = { length: 4.9, width: 1.8, wheelBase: 2.9, track: 1.5 };
const DT = 1 / 60;
const go = { throttle: 1, steer: 0, handbrake: false };
const coast = { throttle: 0, steer: 0, handbrake: false };
const world = (): CollisionWorld => new CollisionWorld({ x0: -500, x1: 500, z0: -500, z1: 500 });
const deg = (d: number): number => (d * Math.PI) / 180;

/** Flat sand, then a straight face of `slope` degrees rising toward +Z from z = 0 up to `height`, then flat again. */
const dune = (slope: number, height: number, aired = false): Terrain => ({
  height: (_x, z) => Math.min(Math.max(z, 0) * Math.tan(deg(slope)), height),
  rough: () => true,
  soft: () => 1,
  aired: () => aired,
});

/** Drive at the face from `speed` at its foot with the foot down for `seconds`; how high the car got and the fastest it came back. */
function attempt(t: Terrain, speed: number, seconds: number): { car: CarPhysics; top: number; back: number } {
  const car = new CarPhysics(SIZE, world(), t);
  // Its middle at the foot, so the speed given is the speed the climb begins with.
  car.place(0, 0, 0);
  car.vz = speed;
  let top = 0;
  let back = 0;
  for (let i = 0; i < seconds / DT; i++) {
    car.step(DT, go);
    top = Math.max(top, car.y);
    back = Math.min(back, car.speed);
  }
  return { car, top, back };
}

describe('soft sand', () => {
  it('is driven at up to 11 m/s on the flat and never bogs down from a standstill', () => {
    const car = new CarPhysics(SIZE, world(), { height: () => 0, rough: () => true, soft: () => 1 });
    car.place(0, 0, 0);
    for (let i = 0; i < 2 / DT; i++) car.step(DT, go);
    expect(car.speed).toBeGreaterThan(3);
    for (let i = 0; i < 20 / DT; i++) car.step(DT, go);
    expect(car.speed).toBeGreaterThan(SOFT_TOP - 2.5);
    expect(car.speed).toBeLessThan(SOFT_TOP + 0.4);
    expect(car.spin).toBeLessThan(0.05);
  });

  it('takes a steep face on momentum: 7 m/s at the foot gets over, 3 m/s does not', () => {
    const fast = attempt(dune(32, 2.5), 7, 6);
    expect(fast.top).toBeGreaterThan(2.45);
    expect(fast.car.z).toBeGreaterThan(2.5 / Math.tan(deg(32)) + 2);
    // The first go only: with the foot kept down it rolls back, gets a longer run on the flat and may well make it.
    const slow = attempt(dune(32, 2.5), 3, 2.5);
    expect(slow.top).toBeLessThan(1.8);
  });

  it('runs out of speed, spins its wheels, rolls back no faster than a walk and comes to rest upright', () => {
    const car = new CarPhysics(SIZE, world(), dune(32, 6));
    car.place(0, -3, 0);
    car.vz = 3;
    let spun = 0;
    let back = 0;
    for (let i = 0; i < 4 / DT; i++) { car.step(DT, go); spun = Math.max(spun, car.spin); back = Math.min(back, car.speed); }
    expect(spun).toBeGreaterThan(0.5);
    // Foot off: back down to the flat and still, well inside ten seconds from the start.
    for (let i = 0; i < 6 / DT; i++) { car.step(DT, coast); back = Math.min(back, car.speed); }
    expect(back).toBeLessThan(-0.3);
    expect(back).toBeGreaterThan(-ROLL_BACK - 0.6);
    expect(Math.abs(car.speed)).toBeLessThan(0.05);
    expect(Math.abs(car.groundPitch)).toBeLessThan(0.12);
    expect(Math.abs(car.groundRoll)).toBeLessThan(0.01);
    expect([car.x, car.y, car.z, car.yaw].every(Number.isFinite)).toBe(true);
  });

  it('climbs a gentle windward slope steadily from a standstill, quicker on soft tyres', () => {
    const climb = (aired: boolean): number => {
      const car = new CarPhysics(SIZE, world(), dune(12, 40, aired));
      car.place(0, 6, 0);
      for (let i = 0; i < 12 / DT; i++) car.step(DT, go);
      return car.speed;
    };
    const hard = climb(false);
    const soft = climb(true);
    expect(hard).toBeGreaterThan(2.2);
    expect(soft).toBeGreaterThan(hard + 0.6);
  });

  it('slides gently downhill across a side slope steeper than 25 degrees, and holds on a gentler one', () => {
    const across = (slope: number): { drift: number; slide: number } => {
      // The slope falls toward -X; the car drives along it, +Z.
      const t: Terrain = { height: (x) => x * Math.tan(deg(slope)), rough: () => true, soft: () => 1 };
      const car = new CarPhysics(SIZE, world(), t);
      car.place(0, 0, 0);
      let slide = 0;
      for (let i = 0; i < 5 / DT; i++) { car.step(DT, { throttle: 0.4, steer: 0, handbrake: false }); slide = Math.max(slide, Math.abs(car.slide)); }
      return { drift: car.x, slide };
    };
    const steep = across(30);
    expect(steep.drift).toBeLessThan(-0.5);
    expect(steep.slide).toBeLessThan(1.5);
    const gentle = across(18);
    expect(Math.abs(gentle.drift)).toBeLessThan(0.05);
  });

  it('lifts the nose over a crest taken fast, and not when taken slowly', () => {
    const over = (speed: number): number => {
      // Up a ramp and over a sharp crest onto a falling face.
      const t: Terrain = { height: (_x, z) => (z < 20 ? Math.max(z, 0) * 0.2 : 4 - (z - 20) * 0.25), rough: () => true, soft: () => 0.4 };
      const car = new CarPhysics(SIZE, world(), t);
      car.place(0, 14, 0);
      car.vz = speed;
      let air = 0;
      for (let i = 0; i < 3 / DT; i++) { car.step(DT, go); air = Math.max(air, car.air); }
      return air;
    };
    expect(over(11)).toBeGreaterThan(0.2);
    expect(over(5)).toBe(0);
  });

  it('leaves firm ground exactly as it was: no terrain without `soft` ever spins, slides or hops', () => {
    const car = new CarPhysics(SIZE, world(), { height: (_x, z) => Math.max(z, 0) * 0.5, rough: () => false });
    car.place(0, -3, 0);
    for (let i = 0; i < 8 / DT; i++) car.step(DT, go);
    expect(car.soft).toBe(0);
    expect(car.spin).toBe(0);
    expect(car.slide).toBe(0);
    expect(car.air).toBe(0);
  });
});
