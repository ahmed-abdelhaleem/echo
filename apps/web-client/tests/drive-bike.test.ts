import { describe, expect, it } from 'vitest';
import { BIKE_TOP, BikePhysics, GEAR, type BikeGround } from '../src/drive/bike-physics';
import { bikeTop } from '../src/drive/bike-ground';
import { groundAt, PIER, shoreDistance, surfaceAt, TOWN } from '../src/places/town-plan';
import { CollisionWorld } from '../src/world/collision';

const flat: BikeGround = { height: () => 0, top: () => BIKE_TOP };
const open = (): CollisionWorld => new CollisionWorld({ x0: -1e4, x1: 1e4, z0: -1e4, z1: 1e4 });
const ride = { throttle: 0, steer: 0, handbrake: false };

/** The town's shore as the town builds it, the pier left open. */
function town(): CollisionWorld {
  const w = new CollisionWorld({ ...TOWN });
  w.limits.push((p, radius) => {
    if (p.x > PIER.x0 && p.x < PIER.x1 && p.z > PIER.z0 - 0.5) return false;
    let moved = false;
    for (let i = 0; i < 3; i++) {
      const d = shoreDistance(p.x, p.z) - 0.35;
      if (d >= radius) break;
      const e = 0.05;
      const gx = (shoreDistance(p.x + e, p.z) - shoreDistance(p.x - e, p.z)) / (2 * e);
      const gz = (shoreDistance(p.x, p.z + e) - shoreDistance(p.x, p.z - e)) / (2 * e);
      const l = Math.hypot(gx, gz) || 1;
      p.x += (gx / l) * (radius - d);
      p.z += (gz / l) * (radius - d);
      moved = true;
    }
    return moved;
  });
  return w;
}

describe('bicycle feel', () => {
  it('pedals up to about 7 m/s, and the cranks turn with the wheels', () => {
    const b = new BikePhysics(open(), flat);
    b.place(0, 0, 0);
    for (let i = 0; i < 60 * 15; i++) b.step(1 / 60, { ...ride, throttle: 1 });
    expect(b.speed).toBeGreaterThan(BIKE_TOP - 0.6);
    expect(b.speed).toBeLessThan(BIKE_TOP + 0.2);
    expect(b.crank / (Math.PI * 2)).toBeCloseTo(b.travelled / GEAR, 0);
  });

  it('coasts a long way with the feet still, then stops', () => {
    const b = new BikePhysics(open(), flat);
    b.place(0, 0, 0);
    for (let i = 0; i < 600; i++) b.step(1 / 60, { ...ride, throttle: 1 });
    const crank = b.crank;
    const z = b.z;
    for (let i = 0; i < 60 * 3; i++) b.step(1 / 60, ride);
    expect(b.crank).toBe(crank);
    expect(b.z - z).toBeGreaterThan(12);
    expect(b.speed).toBeGreaterThan(3);
    for (let i = 0; i < 60 * 60; i++) b.step(1 / 60, ride);
    expect(b.speed).toBe(0);
  });

  it('brakes within two seconds, then only creeps back slowly', () => {
    const b = new BikePhysics(open(), flat);
    b.place(0, 0, 0);
    for (let i = 0; i < 600; i++) b.step(1 / 60, { ...ride, throttle: 1 });
    let t = 0;
    while (b.speed > 0 && t < 5) { b.step(1 / 60, { ...ride, throttle: -1 }); t += 1 / 60; }
    expect(t).toBeLessThan(2);
    for (let i = 0; i < 180; i++) b.step(1 / 60, { ...ride, throttle: -1 });
    expect(b.speed).toBeLessThan(0);
    expect(b.speed).toBeGreaterThan(-0.8);
  });

  it('leans into a bend toward its inside, more when faster, and stands up again', () => {
    const lean = (v: number, steer: number): number => {
      const b = new BikePhysics(open(), flat);
      b.place(0, 0, 0);
      for (let i = 0; i < 600 && b.speed < v; i++) b.step(1 / 60, { ...ride, throttle: 1 });
      for (let i = 0; i < 90; i++) b.step(1 / 60, { ...ride, throttle: b.speed < v ? 1 : 0, steer });
      return b.lean;
    };
    expect(lean(6, 1)).toBeGreaterThan(0.15);
    expect(lean(6, -1)).toBeLessThan(-0.15);
    expect(lean(6, 1)).toBeGreaterThan(lean(1.5, 1) + 0.1);
    const b = new BikePhysics(open(), flat);
    b.place(0, 0, 0);
    for (let i = 0; i < 300; i++) b.step(1 / 60, { ...ride, throttle: 1, steer: i < 150 ? 1 : 0 });
    expect(Math.abs(b.lean)).toBeLessThan(0.05);
  });

  it('holds a straight line on a tapped key without weaving', () => {
    const b = new BikePhysics(open(), flat);
    b.place(0, 0, 0);
    let wobble = 0;
    let lastSign = 0;
    for (let i = 0; i < 60 * 8; i++) {
      // A player tapping right for a tenth of a second every two seconds.
      const steer = i % 120 < 6 ? 1 : 0;
      b.step(1 / 60, { ...ride, throttle: 1, steer });
      const s = Math.sign(b.yawRate);
      if (s !== 0 && lastSign !== 0 && s !== lastSign) wobble++;
      if (s !== 0) lastSign = s;
    }
    expect(wobble).toBe(0);
  });

  it('never rides into the sea from the promenade, but may roll along the pier', () => {
    const w = town();
    const ground: BikeGround = { height: groundAt, top: bikeTop(surfaceAt) };
    const b = new BikePhysics(w, ground);
    b.place(10, 58, 0);
    for (let i = 0; i < 60 * 8; i++) b.step(1 / 60, { ...ride, throttle: 1 });
    expect(shoreDistance(b.x, b.z)).toBeGreaterThan(0.3);
    const p = new BikePhysics(w, ground);
    p.place(-20, 58, 0);
    let fastest = 0;
    for (let i = 0; i < 60 * 10; i++) { p.step(1 / 60, { ...ride, throttle: 1 }); if (p.z > 66) fastest = Math.max(fastest, p.speed); }
    expect(p.z).toBeGreaterThan(70);
    expect(fastest).toBeLessThan(3.2);
  });

  it('feels a kerb: the saddle bounces and settles', () => {
    const kerb: BikeGround = { height: (_x, z) => (z > 5 ? 0.12 : 0), top: () => BIKE_TOP };
    const b = new BikePhysics(open(), kerb);
    b.place(0, 0, 0);
    let low = 0;
    for (let i = 0; i < 240; i++) { b.step(1 / 60, { ...ride, throttle: 1 }); low = Math.min(low, b.bounce); }
    expect(low).toBeLessThan(-0.01);
    expect(Math.abs(b.bounce)).toBeLessThan(0.005);
    expect(b.y).toBeCloseTo(0.12, 2);
  });

  it('stops at a wall instead of passing through', () => {
    const w = open();
    w.box('wall', 0, 10, 6, 0.4);
    const b = new BikePhysics(w, flat);
    b.place(0, 0, 0);
    for (let i = 0; i < 60 * 6; i++) b.step(1 / 60, { ...ride, throttle: 1 });
    expect(b.z).toBeLessThan(10);
  });
});

describe('bicycle at walls', () => {
  it('glances off a wall met at a slant and rides on along it', () => {
    const w = open();
    w.box('wall', 3, 0, 0.4, 60);
    const b = new BikePhysics(w, flat);
    // Heading north-east-ish toward a wall that runs north-south on its left.
    b.place(0, 0, 0.35);
    for (let i = 0; i < 60 * 6; i++) b.step(1 / 60, { ...ride, throttle: 1 });
    expect(b.x).toBeLessThan(3);
    expect(b.z).toBeGreaterThan(15);
  });

  it('turns on the spot when stopped, so it never gets wedged', () => {
    const b = new BikePhysics(open(), flat);
    b.place(0, 0, 0);
    for (let i = 0; i < 60; i++) b.step(1 / 60, { ...ride, steer: 1 });
    expect(b.yaw).toBeLessThan(-0.4);
    expect(Math.hypot(b.x, b.z)).toBeLessThan(0.01);
  });
});
