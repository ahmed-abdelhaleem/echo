import { describe, expect, it } from 'vitest';
import { CarPhysics, ROUGH_SPEED, TOP_SPEED, type Terrain } from '../src/drive/car-physics';
import { RoadWatch } from '../src/drive/road-watch';
import { HARBOR_WATCH } from '../src/places/harbor-open';
import { groundAt, onRoad, PIER, PIER_HEAD, shoreDistance, TOWN } from '../src/places/town-plan';
import { CYCLE, signalAt } from '../src/places/town-lights';
import { CollisionWorld } from '../src/world/collision';

const SIZE = { length: 3.62, width: 1.56, wheelBase: 2.36, track: 1.24 };
const flat: Terrain = { height: () => 0, rough: () => false };

/** The town's edges as the town builds them: the shore, and its pier. */
function town(): CollisionWorld {
  const w = new CollisionWorld({ ...TOWN });
  w.limits.push((p, radius) => {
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

const drive = { throttle: 0, steer: 0, handbrake: false };

describe('car feel', () => {
  it('reaches about 17 m/s on the road and 6 off it', () => {
    const c = new CarPhysics(SIZE, new CollisionWorld({ x0: -1e4, x1: 1e4, z0: -1e4, z1: 1e4 }), flat);
    c.place(0, 0, 0);
    for (let i = 0; i < 60 * 20; i++) c.step(1 / 60, { ...drive, throttle: 1 });
    expect(c.speed).toBeGreaterThan(TOP_SPEED - 1);
    expect(c.speed).toBeLessThan(TOP_SPEED + 0.5);
    const g = new CarPhysics(SIZE, new CollisionWorld({ x0: -1e4, x1: 1e4, z0: -1e4, z1: 1e4 }), { height: () => 0, rough: () => true });
    g.place(0, 0, 0);
    for (let i = 0; i < 60 * 20; i++) g.step(1 / 60, { ...drive, throttle: 1 });
    expect(g.speed).toBeLessThan(ROUGH_SPEED + 0.5);
  });

  it('brakes to a stop, then reverses, and rolls to rest by itself', () => {
    const c = new CarPhysics(SIZE, new CollisionWorld({ x0: -1e4, x1: 1e4, z0: -1e4, z1: 1e4 }), flat);
    c.place(0, 0, 0);
    for (let i = 0; i < 300; i++) c.step(1 / 60, { ...drive, throttle: 1 });
    let t = 0;
    while (c.speed > 0 && t < 10) { c.step(1 / 60, { ...drive, throttle: -1 }); t += 1 / 60; }
    expect(t).toBeLessThan(2);
    for (let i = 0; i < 120; i++) c.step(1 / 60, { ...drive, throttle: -1 });
    expect(c.speed).toBeLessThan(-1);
    for (let i = 0; i < 600; i++) c.step(1 / 60, drive);
    expect(c.speed).toBe(0);
  });

  it('turns gentler at speed', () => {
    const turnAt = (v: number): number => {
      const c = new CarPhysics(SIZE, new CollisionWorld({ x0: -1e4, x1: 1e4, z0: -1e4, z1: 1e4 }), flat);
      c.place(0, 0, 0);
      c.vz = v;
      for (let i = 0; i < 60; i++) { c.vz = Math.cos(c.yaw) * v; c.vx = Math.sin(c.yaw) * v; c.step(1 / 60, { ...drive, steer: 1, throttle: 0.0 }); }
      return Math.abs(c.yawRate) * v;
    };
    // Sideways pull stays near the grip limit instead of growing with the square of speed.
    expect(turnAt(16)).toBeLessThan(9);
    expect(turnAt(4)).toBeGreaterThan(0.5);
    // Steering right turns toward -X at yaw 0 (the car's right).
    const c = new CarPhysics(SIZE, new CollisionWorld({ x0: -1e4, x1: 1e4, z0: -1e4, z1: 1e4 }), flat);
    c.place(0, 0, 0);
    for (let i = 0; i < 120; i++) c.step(1 / 60, { ...drive, throttle: 1, steer: 1 });
    expect(c.x).toBeLessThan(-0.3);
  });

  it('slides along a wall and never ends up inside it', () => {
    const w = new CollisionWorld({ x0: -100, x1: 100, z0: -100, z1: 100 });
    w.box('wall', 0, 20, 60, 1);
    const c = new CarPhysics(SIZE, w, flat);
    c.place(0, 0, 0.5);
    let bumped = 0;
    for (let i = 0; i < 60 * 8; i++) { c.step(1 / 60, { ...drive, throttle: 1 }); if (c.contact) bumped = Math.max(bumped, c.contact.speed); }
    expect(bumped).toBeGreaterThan(1);
    expect(c.z).toBeLessThan(20 - 0.5 - SIZE.width / 2 + 0.05);
    // It kept going sideways along the wall rather than sticking.
    expect(c.x).toBeGreaterThan(5);
  });

  it('feels a kerb through its springs', () => {
    const kerb: Terrain = { height: (_x, z) => (z > 10 ? 0.12 : 0), rough: () => false };
    const c = new CarPhysics(SIZE, new CollisionWorld({ x0: -1e4, x1: 1e4, z0: -1e4, z1: 1e4 }), kerb);
    c.place(0, 0, 0);
    let most = 0;
    for (let i = 0; i < 240; i++) { c.step(1 / 60, { ...drive, throttle: 0.5 }); most = Math.max(most, Math.abs(c.bounce.v) + Math.abs(c.pitch.v)); }
    expect(most).toBeGreaterThan(0.02);
    expect(c.y).toBeCloseTo(0.12, 5);
  });

  it('eases itself free when pushed into a corner for long', () => {
    const w = new CollisionWorld({ x0: -100, x1: 100, z0: -100, z1: 100 });
    w.box('a', 0, 4, 10, 1);
    w.box('b', 3, 0, 1, 10);
    w.box('c', -3, 0, 1, 10);
    const c = new CarPhysics(SIZE, w, flat);
    c.place(0, 1.2, 0);
    let freed = false;
    for (let i = 0; i < 60 * 8; i++) { c.step(1 / 60, { ...drive, throttle: 1 }); if (c.freeing) freed = true; }
    expect(freed).toBe(true);
  });

  it('never ends in the sea, on the pier or outside the town under random driving', () => {
    const w = town();
    // A few buildings to hit.
    const boxes = [[-28, -10, 40, 14], [28, -12, 40, 16], [-80, 0, 20, 60], [82, 0, 24, 50]];
    for (const [x, z, bw, bd] of boxes) w.box('house', x, z, bw, bd);
    const terrain: Terrain = {
      height: groundAt, rough: (x, z) => !onRoad(x, z),
      keepOut(p, r) {
        let moved = false;
        for (const q of [PIER, PIER_HEAD]) if (p.x > q.x0 - r && p.x < q.x1 + r && p.z > q.z0 - r - 0.6) { p.z = q.z0 - r - 0.6; moved = true; }
        return moved;
      },
    };
    let seed = 99;
    const rnd = (): number => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    for (const [sx, sz] of [[-20, 50], [0, 55], [150, 40], [-150, -20], [0, 5]]) {
      const c = new CarPhysics(SIZE, w, terrain);
      c.place(sx, sz, rnd() * 6);
      let input = { ...drive };
      for (let i = 0; i < 60 * 60; i++) {
        if (i % 90 === 0) input = { throttle: rnd() * 2 - 0.6, steer: rnd() * 2 - 1, handbrake: rnd() < 0.1 };
        c.step(1 / 60, input);
        expect(shoreDistance(c.x, c.z)).toBeGreaterThan(0.5);
        expect(c.x > PIER.x0 && c.x < PIER.x1 && c.z > PIER.z0 + 1).toBe(false);
        for (const [x, z, bw, bd] of boxes) expect(Math.abs(c.x - x) < bw / 2 - 0.3 && Math.abs(c.z - z) < bd / 2 - 0.3).toBe(false);
        expect(Number.isFinite(c.x) && Number.isFinite(c.yaw)).toBe(true);
      }
    }
  });
});

describe('road events', () => {
  it('notices running a red, stopping at one, speeding in town and slowing for people, once each', () => {
    const said: string[] = [];
    const w = new RoadWatch((e) => said.push(e), HARBOR_WATCH);
    const j = { x: -60, z: 48 };
    // Find a moment the east-west light is red for a while.
    let now = 0;
    while (signalAt(j, 'x', now) !== 'red' || signalAt(j, 'x', now + 4) !== 'red') now += 0.5;
    expect(now).toBeLessThan(CYCLE);
    // Driving east along Quay Road through the junction on red.
    for (let x = -100; x < -40; x += 0.2) w.update(1 / 60, now, x, 49.75, Math.PI / 2, 12, 3.6, Infinity);
    expect(said.filter((e) => e === 'ran-red')).toHaveLength(1);
    const w2 = new RoadWatch((e) => said.push(e), HARBOR_WATCH);
    for (let t = 0; t < 3; t++) w2.update(1, now, -60 - 7.5 - 1.8 - 3, 49.75, Math.PI / 2, 0, 3.6, Infinity);
    expect(said.filter((e) => e === 'stopped-at-red')).toHaveLength(1);
    for (let t = 0; t < 4; t += 0.1) w2.update(0.1, now, 0, 5, Math.PI / 2, 15, 3.6, Infinity);
    expect(said.filter((e) => e === 'fast-in-town')).toHaveLength(1);
    let v = 8;
    for (let t = 0; t < 4; t += 0.1) { w2.update(0.1, now, 0, 5, Math.PI / 2, v, 3.6, 10); v = Math.max(0, v - 0.5); }
    expect(said.filter((e) => e === 'stopped-for-people')).toHaveLength(1);
  });
});
