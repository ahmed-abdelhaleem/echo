import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { angleTo } from '../src/character/clips';
import type { Person } from '../src/character/person';
import { BODY_RADIUS, WORK_ROOM, Walker } from '../src/play/walker';
import { CollisionWorld } from '../src/world/collision';
import { clearance } from './support/geometry';
import { BEDROOM_SPOTS, bedroomLike } from './support/rooms';

const DT = 1 / 60;

/** Only what Walker touches: a position, a heading, a speed and the ground. */
function body(x: number, z: number, yaw = 0): Person {
  return { position: new Vector3(x, 0, z), yaw, speed: 0, ground: () => 0 } as unknown as Person;
}

const flush = async (): Promise<void> => { for (let i = 0; i < 4; i++) await Promise.resolve(); };

interface Trace { frames: number; maxSpeed: number; maxStep: number; minGap: number; arrived: boolean }

async function walk(w: Walker, x: number, z: number, yaw: number | null, pace?: number, dt = DT, others: Walker[] = []): Promise<Trace> {
  let arrived = false;
  void w.goTo(x, z, yaw, pace).then(() => { arrived = true; });
  const t: Trace = { frames: 0, maxSpeed: 0, maxStep: 0, minGap: Infinity, arrived: false };
  const p = w.person.position;
  for (; t.frames < 20 / dt && !arrived; t.frames++) {
    const bx = p.x;
    const bz = p.z;
    w.follow(dt);
    for (const o of others) o.follow(dt);
    t.maxSpeed = Math.max(t.maxSpeed, w.person.speed);
    t.maxStep = Math.max(t.maxStep, Math.hypot(p.x - bx, p.z - bz) / dt);
    t.minGap = Math.min(t.minGap, clearance(w.world, p.x, p.z).gap);
    await flush();
  }
  t.arrived = arrived;
  return t;
}

describe('Walker', () => {
  const FACING: Record<string, number> = { photograph: -Math.PI / 2, phone: Math.PI, mug: Math.PI, bed: Math.PI, window: Math.PI / 2, suitcase: -Math.PI / 2, exit: 0, spawn: -2.2 };

  /** Tour every bedroom stand spot there and back; returns the worst miss and turn error. */
  async function tour(): Promise<{ miss: number; turn: number; worst: string }> {
    const world = bedroomLike();
    const w = new Walker(body(BEDROOM_SPOTS.spawn.x, BEDROOM_SPOTS.spawn.z, -2.2), world);
    let miss = 0;
    let turn = 0;
    let worst = '';
    let from = 'spawn';
    for (const [name, s] of [...Object.entries(BEDROOM_SPOTS), ...Object.entries(BEDROOM_SPOTS).reverse()]) {
      const t = await walk(w, s.x, s.z, FACING[name]);
      const p = w.person.position;
      expect(t.arrived, name).toBe(true);
      // Arriving at a working stand the body may come as close as WORK_ROOM, never closer.
      expect(t.minGap, name).toBeGreaterThan(BODY_RADIUS * WORK_ROOM - 0.005);
      expect(t.maxSpeed, name).toBeLessThanOrEqual(1.5 + 1e-9);
      const d = Math.hypot(p.x - s.x, p.z - s.z);
      if (d > miss) { miss = d; worst = `${from} -> ${name}`; }
      turn = Math.max(turn, Math.abs(angleTo(w.person.yaw, FACING[name])));
      from = name;
    }
    return { miss, turn, worst };
  }

  it('arrives close to every bedroom stand spot, facing the right way (guard)', async () => {
    const { miss, turn } = await tour();
    expect(miss).toBeLessThan(0.06);
    expect(turn).toBeLessThan(0.03);
  });

  it('arrives within 4 cm and 0.03 rad at every bedroom stand spot (strict gate)', async () => {
    const { miss, turn, worst } = await tour();
    expect(miss, worst).toBeLessThan(0.04);
    expect(turn).toBeLessThan(0.03);
  });

  it('never exceeds its pace, and hurrying tops out at 2.35 m/s', async () => {
    const world = new CollisionWorld({ x0: -10, x1: 10, z0: -10, z1: 10 });
    const w = new Walker(body(-8, 0, Math.PI / 2), world);
    const t = await walk(w, 8, 0, null, 2.35);
    expect(t.maxSpeed).toBeLessThanOrEqual(2.35 + 1e-9);
    expect(t.maxSpeed).toBeGreaterThan(2.3);
    expect(t.maxStep).toBeLessThanOrEqual(2.35 * 1.02);

    const s = new Walker(body(0, 0), world);
    let peak = 0;
    for (let i = 0; i < 300; i++) { s.steer(1, 1, true, DT); peak = Math.max(peak, s.person.speed); }
    expect(peak).toBeLessThanOrEqual(2.35 + 1e-9);
    s.burden = 0.78;
    for (let i = 0; i < 300; i++) s.steer(0, 1, true, DT);
    expect(s.person.speed).toBeLessThanOrEqual(2.35 * 0.78 + 1e-6);
  });

  it('eases off speed while turning sharply instead of sliding sideways', () => {
    const world = new CollisionWorld({ x0: -10, x1: 10, z0: -10, z1: 10 });
    const w = new Walker(body(0, 0, 0), world);
    for (let i = 0; i < 120; i++) w.steer(0, 1, false, DT);
    expect(w.person.speed).toBeCloseTo(1.5, 2);
    // Reverse: the body must slow while it turns round, and still move only where it faces.
    let slowest = Infinity;
    for (let i = 0; i < 40; i++) {
      const p = w.person.position.clone();
      w.steer(0, -1, false, DT);
      const moved = w.person.position.clone().sub(p);
      if (moved.length() > 1e-6) expect(moved.normalize().dot(new Vector3(Math.sin(w.person.yaw), 0, Math.cos(w.person.yaw)))).toBeGreaterThan(0.999);
      slowest = Math.min(slowest, w.person.speed);
    }
    expect(slowest).toBeLessThan(0.6);
  });

  it('stops within 0.35 m of letting go, walking or hurrying, at 30, 60 and 144 fps', () => {
    const world = new CollisionWorld({ x0: -10, x1: 10, z0: -10, z1: 10 });
    for (const dt of [1 / 30, 1 / 60, 1 / 144]) {
      for (const hurry of [false, true]) {
        const w = new Walker(body(0, -8), world);
        for (let t = 0; t < 1.6; t += dt) w.steer(0, 1, hurry, dt);
        const from = w.person.position.z;
        for (let t = 0; t < 1; t += dt) w.steer(0, 0, false, dt);
        expect(w.person.speed).toBe(0);
        expect(w.person.position.z - from, `dt ${dt} hurry ${hurry}`).toBeLessThan(0.35);
      }
    }
  });

  it('brakes before a wall instead of stopping dead, and the stride stops with the body', () => {
    for (const dt of [1 / 30, 1 / 60, 1 / 144]) {
      const world = new CollisionWorld({ x0: -10, x1: 2.6, z0: -10, z1: 10 });
      const w = new Walker(body(-2, 0, Math.PI / 2), world);
      let last = w.person.position.x;
      let v = 0;
      let jolt = 0;
      let still = 0;
      for (let t = 0; t < 3; t += dt) {
        w.steer(1, 0, true, dt);
        const now = (w.person.position.x - last) / dt;
        jolt = Math.max(jolt, (v - now) / dt);
        if (now < 1e-3 && w.person.speed > 0.12) still += dt;
        v = now;
        last = w.person.position.x;
      }
      expect(w.person.position.x, `dt ${dt}`).toBeGreaterThan(2.6 - BODY_RADIUS - 0.08);
      // No harder than ordinary braking, and no marching on the spot.
      expect(jolt, `dt ${dt}`).toBeLessThan(9.5);
      expect(still, `dt ${dt}`).toBe(0);
    }
  });

  it('stays out of blockers with 1/15 s frames', async () => {
    const world = bedroomLike();
    const w = new Walker(body(BEDROOM_SPOTS.spawn.x, BEDROOM_SPOTS.spawn.z), world);
    for (const s of Object.values(BEDROOM_SPOTS)) {
      const t = await walk(w, s.x, s.z, null, 2.35, 1 / 15);
      expect(t.minGap).toBeGreaterThan(BODY_RADIUS - 0.02);
      expect(t.maxStep).toBeLessThanOrEqual(2.35 * 1.05);
    }
  });

  it('gives up on an unreachable goal instead of walking forever', async () => {
    const world = new CollisionWorld({ x0: -3, x1: 3, z0: -3, z1: 3 });
    world.box('left', -1.6, 0, 2.8, 0.2);
    world.box('right', 1.6, 0, 2.8, 0.2);
    const w = new Walker(body(0, -2), world);
    const t = await walk(w, 0, 2, null);
    expect(t.arrived).toBe(true);
    expect(w.person.position.z).toBeLessThan(0);
    expect(t.minGap).toBeGreaterThan(BODY_RADIUS - 0.012);
  });

  it('does not walk through another person', async () => {
    const world = new CollisionWorld({ x0: -5, x1: 5, z0: -5, z1: 5 });
    const a = new Walker(body(0, -2, 0), world);
    const b = new Walker(body(0.05, 0, Math.PI), world);
    a.others = [b];
    b.others = [a];
    let closest = Infinity;
    let done = false;
    void a.goTo(0, 2, null).then(() => { done = true; });
    for (let i = 0; i < 60 * 12 && !done; i++) {
      a.follow(DT);
      b.follow(DT);
      closest = Math.min(closest, a.person.position.distanceTo(b.person.position));
      await flush();
    }
    expect(closest).toBeGreaterThanOrEqual(BODY_RADIUS * 1.9 - 1e-6);

    // Two people walking straight at each other.
    const c = new Walker(body(-0.02, -2, 0), world);
    const d = new Walker(body(0.02, 2, Math.PI), world);
    c.others = [d];
    d.others = [c];
    closest = Infinity;
    void c.goTo(0, 2.5, null);
    void d.goTo(0, -2.5, null);
    for (let i = 0; i < 60 * 8; i++) {
      c.follow(DT);
      d.follow(DT);
      closest = Math.min(closest, c.person.position.distanceTo(d.person.position));
      await flush();
    }
    expect(closest).toBeGreaterThanOrEqual(BODY_RADIUS * 1.9 - 0.02);
  });

  it('cancel resolves the pending walk and stops path following', async () => {
    const world = new CollisionWorld({ x0: -5, x1: 5, z0: -5, z1: 5 });
    const w = new Walker(body(0, 0), world);
    let done = false;
    void w.goTo(3, 3, null).then(() => { done = true; });
    for (let i = 0; i < 20; i++) w.follow(DT);
    w.cancel();
    await flush();
    expect(done).toBe(true);
    expect(w.busy).toBe(false);
    for (let i = 0; i < 120; i++) w.follow(DT);
    expect(w.person.speed).toBe(0);
  });

  it('takes a half step in only where there is room, and a step back when asked', () => {
    const world = new CollisionWorld({ x0: -5, x1: 5, z0: -5, z1: 5 });
    // A table whose front is 0.3 m ahead of the body.
    world.box('table', 0, 0.8, 2, 1, { y1: 0.75 });
    const p = body(0, 0, 0);
    const w = new Walker(p, world);
    (p as { stepIn: number }).stepIn = 0.15;
    let fastest = 0;
    for (let i = 0; i < 120; i++) { const z = p.position.z; w.follow(DT); fastest = Math.max(fastest, (p.position.z - z) / DT); }
    // Stops at a working stand from the table, never into it, at a walking pace at most.
    expect(0.3 - p.position.z).toBeGreaterThan(BODY_RADIUS * WORK_ROOM - 0.002);
    expect(p.position.z).toBeGreaterThan(0.05);
    expect(fastest).toBeLessThan(0.5);
    // Asked for nothing more, it stays.
    (p as { stepIn: number }).stepIn = 0;
    const there = p.position.z;
    for (let i = 0; i < 60; i++) w.follow(DT);
    expect(p.position.z).toBeCloseTo(there, 6);
    // A step back is taken once, then counted down to nothing.
    (p as { stepOut: number }).stepOut = 0.12;
    for (let i = 0; i < 120; i++) w.follow(DT);
    expect(there - p.position.z).toBeCloseTo(0.12, 3);
    expect((p as { stepOut: number }).stepOut).toBeLessThan(0.003);
  });

  it('never creeps on when the hands keep asking', () => {
    const p = body(0, 0, 0);
    const w = new Walker(p, new CollisionWorld({ x0: -5, x1: 5, z0: -5, z1: 5 }));
    // A thing held out moves along with the body, so what is left to step never shrinks.
    for (let i = 0; i < 300; i++) { (p as { stepIn: number }).stepIn = 0.15; w.follow(DT); }
    expect(p.position.z).toBeGreaterThan(0.12);
    expect(p.position.z).toBeLessThan(0.17);
  });
});
