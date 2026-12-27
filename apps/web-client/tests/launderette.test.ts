import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { dryCycle, washCycle } from '../src/places/launderette-props';

describe('launderette machines', () => {
  it('tumbles one way, rests, tumbles back, and spins now and then', () => {
    const speeds = Array.from({ length: 600 }, (_, i) => washCycle(i / 10));
    expect(speeds.some((s) => s > 0.5 && s < 1)).toBe(true);
    expect(speeds.some((s) => s < -0.5)).toBe(true);
    expect(speeds.some((s) => s === 0)).toBe(true);
    expect(Math.max(...speeds)).toBeCloseTo(6, 5);
  });

  it('never jumps: speed changes smoothly enough for a drum to follow', () => {
    for (let t = 0; t < 120; t += 0.05) {
      expect(Math.abs(washCycle(t + 0.05) - washCycle(t))).toBeLessThan(0.2);
      expect(Math.abs(dryCycle(t + 0.05) - dryCycle(t))).toBeLessThan(0.05);
    }
  });

  it('dryers only go one way, and machines with different offsets are out of step', () => {
    for (let t = 0; t < 80; t += 0.1) expect(dryCycle(t)).toBeGreaterThanOrEqual(0);
    expect(washCycle(20, 0)).not.toBe(washCycle(20, 7.3));
  });
});

describe('bins by the door', () => {
  it('places only the one can that has a blocker: the kit model holds a row of five', () => {
    // Without a parts filter kit.put places every can in the model, and only one gets a blocker,
    // so Noor walked into the others. Every place that puts the can must pick the one.
    const dir = new URL('../src/places/', import.meta.url);
    const puts: string[] = [];
    for (const f of readdirSync(dir)) {
      if (!f.endsWith('.ts')) continue;
      const text = readFileSync(new URL(f, dir), 'utf8');
      for (const m of text.matchAll(/kit\.put\([^;]*'metal_trash_can'[^;]*;/g)) puts.push(`${f}: ${m[0]}`);
    }
    expect(puts.some((p) => p.startsWith('launderette.ts'))).toBe(true);
    for (const p of puts) expect(p, p).toMatch(/parts: \/\^metal_trash_can/);
  });
});

