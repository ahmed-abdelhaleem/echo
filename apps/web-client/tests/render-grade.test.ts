import { describe, expect, it } from 'vitest';
import { graded, gradeValues, type Grade } from '../src/render/grade';

const luma = (c: readonly number[]): number => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
const spread = (c: readonly number[]): number => Math.max(...c) - Math.min(...c);
const SAMPLES: [number, number, number][] = [[0, 0, 0], [1, 1, 1], [0.18, 0.18, 0.18], [0.5, 0.3, 0.1], [0.05, 0.2, 0.6], [0.9, 0.85, 0.7], [0.02, 0.01, 0.03]];

describe('a place\'s grade of the finished picture', () => {
  it('no grade, an empty grade and a grade of zeros all leave every colour exactly as it was', () => {
    for (const g of [null, undefined, {}, { exposure: 1, contrast: 0, saturation: 0, warmth: 0, split: 0 }] as (Grade | null | undefined)[]) {
      const v = gradeValues(g);
      expect(v.balance).toEqual([1, 1, 1]);
      expect(v.lit).toEqual([1, 1, 1]);
      expect(v.shade).toEqual([1, 1, 1]);
      expect(v.contrast).toBe(0);
      expect(v.saturation).toBe(0);
      for (const c of SAMPLES) graded(c, g).forEach((x, i) => expect(x).toBeCloseTo(c[i], 12));
    }
  });

  it('contrast keeps black, middle and white where they are, darkens below the middle and brightens above it', () => {
    const g = { contrast: 0.5 };
    expect(graded([0, 0, 0], g)).toEqual([0, 0, 0]);
    graded([1, 1, 1], g).forEach((x) => expect(x).toBeCloseTo(1, 12));
    // The middle of the eye's scale (a square root): 0.25 in light.
    graded([0.25, 0.25, 0.25], g).forEach((x) => expect(x).toBeCloseTo(0.25, 12));
    expect(graded([0.1, 0.1, 0.1], g)[0]).toBeLessThan(0.1);
    expect(graded([0.6, 0.6, 0.6], g)[0]).toBeGreaterThan(0.6);
    // And it never turns the order of two greys round.
    let last = -1;
    for (let i = 0; i <= 50; i++) { const y = graded([i / 50, i / 50, i / 50], { contrast: 1 })[0]; expect(y).toBeGreaterThanOrEqual(last); last = y; }
  });

  it('saturation gives colour back, more to pale colours than to strong ones, and leaves greys grey and the brightness alone', () => {
    const pale: [number, number, number] = [0.45, 0.5, 0.6];
    const strong: [number, number, number] = [0.1, 0.3, 0.9];
    const g = { saturation: 0.5 };
    expect(spread(graded(pale, g)) / spread(pale)).toBeGreaterThan(spread(graded(strong, g)) / spread(strong));
    expect(spread(graded(pale, g))).toBeGreaterThan(spread(pale));
    expect(luma(graded(pale, g))).toBeCloseTo(luma(pale), 6);
    const grey = graded([0.3, 0.3, 0.3], g);
    expect(spread(grey)).toBeCloseTo(0, 12);
    expect(spread(graded(pale, { saturation: -1 }))).toBeCloseTo(0, 12);
  });

  it('warmth moves the whole picture toward gold or toward blue without making it brighter', () => {
    const c: [number, number, number] = [0.4, 0.4, 0.4];
    const warm = graded(c, { warmth: 0.5 });
    const cool = graded(c, { warmth: -0.5 });
    expect(warm[0]).toBeGreaterThan(warm[2]);
    expect(cool[2]).toBeGreaterThan(cool[0]);
    expect(luma(warm)).toBeCloseTo(0.4, 6);
    expect(luma(cool)).toBeCloseTo(0.4, 6);
  });

  it('split puts gold into the lights and blue into the shade', () => {
    const light = graded([0.7, 0.7, 0.7], { split: 0.6 });
    const dark = graded([0.03, 0.03, 0.03], { split: 0.6 });
    expect(light[0]).toBeGreaterThan(light[2]);
    expect(dark[2]).toBeGreaterThan(dark[0]);
  });

  it('never leaves the range a screen can show, whatever is asked', () => {
    for (const c of SAMPLES) for (const g of [{ contrast: 9, saturation: 9, warmth: 9, split: 9 }, { contrast: -9, saturation: -9, warmth: -9, split: -9 }]) {
      for (const x of graded(c, g)) { expect(x).toBeGreaterThanOrEqual(0); expect(x).toBeLessThanOrEqual(1); expect(Number.isFinite(x)).toBe(true); }
    }
  });
});
