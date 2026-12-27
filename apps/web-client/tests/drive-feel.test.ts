import { describe, expect, it } from 'vitest';
import { CarPhysics, type Terrain } from '../src/drive/car-physics';
import { CollisionWorld } from '../src/world/collision';

const SIZE = { length: 3.62, width: 1.56, wheelBase: 2.36, track: 1.24 };
const flat: Terrain = { height: () => 0, rough: () => false };
const open = (): CollisionWorld => new CollisionWorld({ x0: -1e4, x1: 1e4, z0: -1e4, z1: 1e4 });

/** Drive like a player on a keyboard: hold W, and tap A or D for a few frames to stay in lane. */
function keepLane(speed: number, seconds: number, tap = 5): { worst: number } {
  const c = new CarPhysics(SIZE, open(), flat);
  c.place(0, 0, 0);
  // Start half a lane off to the side, pointing straight.
  c.x = 0.9;
  let worst = 0;
  let last = 0;
  let cool = 0;
  for (let i = 0; i < seconds * 60; i++) {
    // A player looks, decides, taps: at most one tap every half second, toward the lane's middle.
    let steer = 0;
    if (cool > 0) { cool--; steer = last; if (cool < 30 - tap) steer = 0; } else if (Math.abs(c.x) > 0.25 || Math.abs(Math.sin(c.yaw)) > 0.04) {
      const want = -(c.x * 0.6 + Math.sin(c.yaw) * 6);
      // Left is +X here and A turns left; a tap toward where the car should go.
      steer = want > 0 ? -1 : 1;
      last = steer;
      cool = 30;
    }
    c.step(1 / 60, { throttle: c.speed < speed ? 1 : 0, steer, handbrake: false });
    if (i > 60 * 3) worst = Math.max(worst, Math.abs(c.x));
  }
  return { worst };
}

describe('driving feel on a keyboard', () => {
  it('a few taps keep the car within its lane at town speed', () => {
    expect(keepLane(10, 12).worst).toBeLessThan(0.9);
  });

  it('settles straight after a tap: no weaving afterwards', () => {
    const c = new CarPhysics(SIZE, open(), flat);
    c.place(0, 0, 0);
    for (let i = 0; i < 240; i++) c.step(1 / 60, { throttle: c.speed < 10 ? 1 : 0, steer: 0, handbrake: false });
    for (let i = 0; i < 6; i++) c.step(1 / 60, { throttle: 0.3, steer: 1, handbrake: false });
    let flips = 0;
    let sign = 0;
    for (let i = 0; i < 120; i++) {
      c.step(1 / 60, { throttle: 0.3, steer: 0, handbrake: false });
      const s = Math.abs(c.yawRate) > 1e-3 ? Math.sign(c.yawRate) : 0;
      if (s && sign && s !== sign) flips++;
      if (s) sign = s;
    }
    expect(flips).toBe(0);
    expect(Math.abs(c.yawRate)).toBeLessThan(0.01);
  });

  it('parks: creeping in reverse with full lock turns tight enough to tuck in by a kerb', () => {
    const c = new CarPhysics(SIZE, open(), flat);
    c.place(0, 0, 0);
    for (let i = 0; i < 120; i++) c.step(1 / 60, { throttle: -0.6, steer: 1, handbrake: false });
    // Two seconds of a slow reverse with the wheel over turns the car by a good part of a right angle.
    expect(Math.abs(c.yaw)).toBeGreaterThan(0.45);
    expect(Math.abs(c.speed)).toBeLessThan(3.5);
  });
});
