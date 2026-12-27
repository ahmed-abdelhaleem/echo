import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Vector3 } from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { Cart, cadence, Donkey, dutyOf, footfalls, gaitFor, LEGS, parseDonkey, reach2, trotness, type DonkeyModel, type Leg } from '../src/open/animals';

const FILE = fileURLToPath(new URL('../public/assets/people/donkey.glb', import.meta.url));

describe('donkey gait, pure', () => {
  it('walks in the lateral sequence and trots in diagonal pairs', () => {
    expect(footfalls(0)).toEqual(['LH', 'LF', 'RH', 'RF']);
    // Trot: the diagonals land together (LH with RF, then RH with LF).
    const trot = footfalls(1);
    expect(new Set(trot.slice(0, 2))).toEqual(new Set(['LH', 'RF']));
    expect(new Set(trot.slice(2))).toEqual(new Set(['RH', 'LF']));
  });

  it('chooses the gait by speed and keeps a hoof down longer at a walk', () => {
    expect(gaitFor(0)).toBe('idle');
    expect(gaitFor(1.2)).toBe('walk');
    expect(gaitFor(3)).toBe('trot');
    expect(trotness(1.2)).toBe(0);
    expect(trotness(3)).toBe(1);
    expect(dutyOf(0)).toBeGreaterThan(0.6);
    expect(dutyOf(1)).toBeLessThan(0.5);
    // Quicker steps when faster, and a stride a donkey can take: under 1.7 m at a trot.
    expect(cadence(3, 1)).toBeGreaterThan(cadence(1.2, 0));
    expect(3 / cadence(3, 1)).toBeLessThan(1.7);
    expect(1.2 / cadence(1.2, 0)).toBeLessThan(1);
  });

  it('reaches a target in range exactly and reports one out of range', () => {
    const root = { y: 1, z: 0 };
    const t = { y: 0.4, z: 0.2 };
    const r = reach2(root, 0.35, 0.4, t, 1);
    const end = { y: root.y + Math.cos(r.a0) * 0.35 + Math.cos(r.a1) * 0.4, z: root.z + Math.sin(r.a0) * 0.35 + Math.sin(r.a1) * 0.4 };
    expect(Math.hypot(end.y - t.y, end.z - t.z)).toBeLessThan(1e-6);
    expect(r.short).toBe(0);
    // The other bend puts the middle joint on the other side.
    const o = reach2(root, 0.35, 0.4, t, -1);
    expect(Math.sign(Math.sin(r.a0 - Math.atan2(t.z - root.z, t.y - root.y)))).not.toBe(Math.sign(Math.sin(o.a0 - Math.atan2(t.z - root.z, t.y - root.y))));
    expect(reach2(root, 0.35, 0.4, { y: -1, z: 0 }, 1).short).toBeCloseTo(2 - 0.75, 3);
  });
});

describe('donkey body', () => {
  let model: DonkeyModel;
  beforeAll(async () => {
    const b = readFileSync(FILE);
    model = await parseDonkey(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer);
  });

  /** Drives a donkey forward at `speed` for `seconds` of fixed frames, watching its hooves. */
  const drive = (speed: number, seconds: number, turn = 0) => {
    const d = new Donkey(model, { seed: 3 });
    d.place(0, 0, 0);
    const order: Leg[] = [];
    d.onStep = (leg) => order.push(leg);
    let slip = 0;
    let below = 0;
    let nan = false;
    let worstShort = 0;
    const was: Record<Leg, Vector3 | null> = { LH: null, LF: null, RH: null, RF: null };
    const dt = 1 / 60;
    for (let i = 0; i < seconds * 60; i++) {
      d.yaw += turn * dt;
      d.position.x += Math.sin(d.yaw) * speed * dt;
      d.position.z += Math.cos(d.yaw) * speed * dt;
      d.update(dt);
      const h = d.hooves();
      const down = d.planted();
      for (const l of LEGS) {
        if (![h[l].x, h[l].y, h[l].z].every(Number.isFinite)) nan = true;
        below = Math.min(below, h[l].y);
        // A hoof carrying weight stays where it is, frame to frame (after the first second).
        if (down[l] && was[l] && i > 60) slip = Math.max(slip, Math.hypot(h[l].x - was[l]!.x, h[l].z - was[l]!.z));
        was[l] = down[l] ? h[l].clone() : null;
      }
      if (i > 60) worstShort = Math.max(worstShort, d.shortfall());
    }
    return { d, order, slip, below, nan, worstShort };
  };

  it('stands still without stepping, both forefeet down and at most one hind hoof rested on its toe', () => {
    const { d, slip, nan, order } = drive(0, 10);
    expect(nan).toBe(false);
    expect(order).toEqual([]);
    const down = d.planted();
    expect(down.LF && down.RF).toBe(true);
    expect(down.LH || down.RH).toBe(true);
    expect(slip).toBeLessThan(0.002);
    expect(d.gait).toBe('idle');
  });

  it('walks with the hooves landing in the lateral sequence and staying put while they carry weight', () => {
    const { d, order, slip, below, nan, worstShort } = drive(1.25, 8);
    expect(nan).toBe(false);
    expect(d.gait).toBe('walk');
    // Steady walking: after the start, every four steps are one of each, in order.
    const steady = order.slice(8, 24).join(' ');
    expect(steady).toMatch(/^(?:(?:LH LF RH RF ?)|(?:LF RH RF LH ?)|(?:RH RF LH LF ?)|(?:RF LH LF RH ?))+$/);
    expect(slip).toBeLessThan(0.01);
    expect(below).toBeGreaterThan(-0.02);
    expect(worstShort).toBeLessThan(0.01);
    // About 1.6 strides a second: 8 s holds roughly 50 hoof falls.
    expect(order.length).toBeGreaterThan(40);
    expect(order.length).toBeLessThan(60);
  });

  it('trots with diagonal pairs and turns without a hoof sliding', () => {
    const t = drive(3, 6);
    expect(t.nan).toBe(false);
    expect(t.d.gait).toBe('trot');
    expect(t.slip).toBeLessThan(0.015);
    expect(t.worstShort).toBeLessThan(0.02);
    const w = drive(1.1, 8, 0.5);
    expect(w.nan).toBe(false);
    expect(w.slip).toBeLessThan(0.01);
  });

  it('is the same every run from the same seed', () => {
    const a = drive(1.4, 5).d.hooves();
    const b = drive(1.4, 5).d.hooves();
    for (const l of LEGS) expect(a[l].toArray()).toEqual(b[l].toArray());
  });

  it('pulls a cart that trails on its axle with the shafts in the tugs', () => {
    const d = new Donkey(model, { seed: 1 });
    d.place(0, 0, 0);
    const cart = new Cart();
    cart.hitchTo(d);
    const hitch = new Vector3();
    for (let i = 0; i < 600; i++) {
      d.yaw += (i > 200 ? 0.4 : 0) / 60;
      d.position.x += Math.sin(d.yaw) * 1.2 / 60;
      d.position.z += Math.cos(d.yaw) * 1.2 / 60;
      d.update(1 / 60);
      cart.update(1 / 60);
    }
    d.hitch(hitch);
    const axle = cart.object.position;
    expect(Math.hypot(hitch.x - axle.x, hitch.z - axle.z)).toBeCloseTo(Cart.LENGTH, 3);
    // The cart faces its hitch.
    expect(Math.abs(Math.atan2(hitch.x - axle.x, hitch.z - axle.z) - cart.yaw)).toBeLessThan(1e-6);
    const seat = cart.seat('passenger');
    expect(seat.hip.y).toBeGreaterThan(0.9);
    expect(seat.hip.y).toBeLessThan(1.2);
    cart.dispose();
  });
});
