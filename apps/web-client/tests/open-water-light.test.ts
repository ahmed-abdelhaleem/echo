import { describe, expect, it } from 'vitest';
import { causticTexture } from '../src/open/water';

describe('causticTexture: light gathered by a rippled surface', () => {
  const read = (t: ReturnType<typeof causticTexture>): Float32Array | Uint8Array => t.image.data as Float32Array | Uint8Array;

  it('only moves light about: its mean, stored as E/4, is a quarter of the light let in', () => {
    const t = causticTexture(64, 5, 7);
    const d = read(t);
    const scale = d instanceof Uint8Array ? 255 : 1;
    let sum = 0;
    let max = 0;
    const n = t.image.width * t.image.height;
    for (let i = 0; i < n; i++) { const e = (d[i * 4] / scale) * 4; sum += e; max = Math.max(max, e); }
    expect(sum / n).toBeGreaterThan(0.85);
    expect(sum / n).toBeLessThan(1.15);
    // Bright lines and dark gaps, not an even wash.
    expect(max).toBeGreaterThan(1.8);
    t.dispose();
  });

  it('gives the mean of the darker of two layers for the shader to divide by', () => {
    const t = causticTexture(64, 5, 7);
    const m = (t.userData as { minMean?: number }).minMean;
    expect(m).toBeGreaterThan(0.2);
    expect(m).toBeLessThan(1);
    t.dispose();
  });

  it('is the same every time from the same seed', () => {
    const a = causticTexture(32, 5, 3);
    const b = causticTexture(32, 5, 3);
    expect(Array.from(read(a))).toEqual(Array.from(read(b)));
    expect(a.userData.minMean).toBe(b.userData.minMean);
    a.dispose();
    b.dispose();
  });
});
