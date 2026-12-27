import { Quaternion } from 'three';
import { describe, expect, it } from 'vitest';
import { angleTo, blend, clamp, damp, minJerk, mod, sample, sampleLoop, smooth, type Clip, type Pose } from '../src/character/clips';
import { loadClips } from './support/body';

describe('scalar helpers', () => {
  it('mod is always non-negative', () => {
    expect(mod(-1, 3)).toBe(2);
    expect(mod(7, 3)).toBe(1);
    expect(mod(-6, 3)).toBe(0);
  });

  it('clamp, smooth and minJerk hold their end points and stay in range', () => {
    expect(clamp(5, 0, 1)).toBe(1);
    expect(clamp(-5, 0, 1)).toBe(0);
    for (const f of [smooth, minJerk]) {
      expect(f(0)).toBe(0);
      expect(f(1)).toBe(1);
      expect(f(0.5)).toBeCloseTo(0.5, 10);
      expect(f(-3)).toBe(0);
      expect(f(4)).toBe(1);
      let last = 0;
      for (let i = 1; i <= 100; i++) { const v = f(i / 100); expect(v).toBeGreaterThanOrEqual(last); last = v; }
    }
    // Minimum jerk starts and ends with zero velocity and zero acceleration.
    const h = 1e-4;
    expect((minJerk(h) - minJerk(0)) / h).toBeLessThan(1e-6);
    expect((minJerk(1) - minJerk(1 - h)) / h).toBeLessThan(1e-6);
  });

  it('angleTo returns the shortest signed turn', () => {
    expect(angleTo(0, 0.5)).toBeCloseTo(0.5);
    expect(angleTo(0.5, 0)).toBeCloseTo(-0.5);
    expect(angleTo(3, -3)).toBeCloseTo(2 * Math.PI - 6);
    expect(angleTo(-3, 3)).toBeCloseTo(6 - 2 * Math.PI);
    expect(angleTo(0, 10 * Math.PI + 0.1)).toBeCloseTo(0.1);
    for (let i = 0; i < 50; i++) {
      const a = (i - 25) * 0.7;
      const b = (i * 1.3) % 9;
      const d = angleTo(a, b);
      expect(Math.abs(d)).toBeLessThanOrEqual(Math.PI + 1e-12);
      expect(Math.cos(a + d)).toBeCloseTo(Math.cos(b), 9);
      expect(Math.sin(a + d)).toBeCloseTo(Math.sin(b), 9);
    }
  });

  it('damp is frame-rate independent', () => {
    let a = 0;
    for (let i = 0; i < 60; i++) a = damp(a, 1, 5, 1 / 60);
    let b = 0;
    for (let i = 0; i < 15; i++) b = damp(b, 1, 5, 1 / 15);
    expect(a).toBeCloseTo(b, 10);
    expect(damp(3, 7, 5, 0)).toBe(3);
    expect(damp(3, 7, 1e9, 1)).toBeCloseTo(7, 10);
  });
});

describe('poses', () => {
  const pose = (q: number[][], hip = [0, 1, 0]): Pose => ({ q: Float32Array.from(q.flat()), hip: Float32Array.from(hip) });
  const turn = (angle: number): number[] => new Quaternion().setFromAxisAngle({ x: 0, y: 1, z: 0 } as never, angle).toArray();

  it('blend interpolates rotations and hips and keeps quaternions unit length', () => {
    const a = pose([turn(0), turn(0)], [0, 1, 0]);
    const b = pose([turn(1), turn(-1)], [0.2, 0.8, 0]);
    const out = pose([[0, 0, 0, 1], [0, 0, 0, 1]]);
    blend(a, b, 0.5, out);
    const q = new Quaternion().fromArray(out.q, 0);
    expect(q.length()).toBeCloseTo(1, 5);
    expect(q.angleTo(new Quaternion().fromArray(turn(0.5)))).toBeLessThan(1e-3);
    expect(out.hip[0]).toBeCloseTo(0.1, 6);
    expect(out.hip[1]).toBeCloseTo(0.9, 6);
  });

  it('blend takes the short way round for opposite-signed quaternions', () => {
    const q = turn(0.4);
    const a = pose([q]);
    const b = pose([q.map((x) => -x)]);
    const out = pose([[0, 0, 0, 1]]);
    blend(a, b, 0.5, out);
    expect(new Quaternion().fromArray(out.q).angleTo(new Quaternion().fromArray(q))).toBeLessThan(1e-3);
  });

  it('blend with a mask only moves masked bones', () => {
    const a = pose([turn(0), turn(0)]);
    const b = pose([turn(1), turn(1)]);
    const out = pose([[0, 0, 0, 1], [0, 0, 0, 1]]);
    blend(a, b, 1, out, Float32Array.from([0, 1]));
    expect(new Quaternion().fromArray(out.q, 0).angleTo(new Quaternion())).toBeLessThan(1e-3);
    expect(new Quaternion().fromArray(out.q, 4).angleTo(new Quaternion().fromArray(turn(1)))).toBeLessThan(1e-3);
    // Hips follow the root bone's mask.
    expect(out.hip[1]).toBe(1);
  });

  it('sample clamps time and interpolates frames', () => {
    const clip: Clip = { name: 't', duration: 1, frames: 3, speed: 0, q: Float32Array.from([...turn(0), ...turn(0.5), ...turn(1)]), hip: Float32Array.from([0, 1, 0, 0, 1, 1, 0, 1, 2]) };
    const out = pose([[0, 0, 0, 1]]);
    sample(clip, -5, out);
    expect(out.hip[2]).toBe(0);
    sample(clip, 99, out);
    expect(out.hip[2]).toBe(2);
    sample(clip, 0.75, out);
    expect(out.hip[2]).toBeCloseTo(1.5, 6);
    expect(new Quaternion().fromArray(out.q).angleTo(new Quaternion().fromArray(turn(0.75)))).toBeLessThan(2e-3);
  });

  it('sampleLoop is continuous across the loop seam', () => {
    const lib = loadClips();
    const clip = lib.get('f_idle_neutral_01');
    const a = lib.createPose();
    const b = lib.createPose();
    let worst = 0;
    // Step through several loops at 60 fps; neighbouring frames must never jump.
    for (let t = 0; t < clip.duration * 3; t += 1 / 60) {
      sampleLoop(clip, t, a);
      sampleLoop(clip, t + 1 / 60, b);
      for (let i = 0; i < a.q.length; i += 4) {
        const dot = Math.abs(a.q[i] * b.q[i] + a.q[i + 1] * b.q[i + 1] + a.q[i + 2] * b.q[i + 2] + a.q[i + 3] * b.q[i + 3]);
        worst = Math.max(worst, 2 * Math.acos(Math.min(1, dot)));
      }
    }
    expect(worst).toBeLessThan(0.15);
  });
});

describe('clip library', () => {
  const lib = loadClips();

  it('throws for unknown clips', () => {
    expect(() => lib.get('no_such_clip')).toThrow(/Unknown clip/);
  });

  it('has the gaits and idles people need, with unit quaternions and finite hips', () => {
    for (const name of ['f_idle_neutral_01', 'm_idle_neutral_01', 'f_walk_neutral_01', 'f_walk_fast_01', 'f_run_slow_01', 'm_walk_neutral_01', 'm_walk_fast_01']) {
      const c = lib.get(name);
      expect(c.frames).toBeGreaterThan(2);
      for (let i = 0; i < c.q.length; i += 4) {
        const n = Math.hypot(c.q[i], c.q[i + 1], c.q[i + 2], c.q[i + 3]);
        expect(Math.abs(n - 1)).toBeLessThan(2e-3);
      }
      for (const h of c.hip) expect(Number.isFinite(h)).toBe(true);
    }
    // Gaits are ordered by speed for the stride blender.
    const speeds = ['f_walk_neutral_01', 'f_walk_fast_01', 'f_run_slow_01'].map((n) => lib.get(n).speed);
    expect(speeds[0]).toBeGreaterThan(0.5);
    expect(speeds[1]).toBeGreaterThan(speeds[0]);
    expect(speeds[2]).toBeGreaterThan(speeds[1]);
  });

  it('strips travel from walking clips so the hips stay over the feet', () => {
    const c = lib.get('f_walk_neutral_01');
    for (let f = 0; f < c.frames; f++) {
      expect(Math.abs(c.hip[f * 3])).toBeLessThan(0.15);
      expect(Math.abs(c.hip[f * 3 + 2])).toBeLessThan(0.15);
    }
  });
});
