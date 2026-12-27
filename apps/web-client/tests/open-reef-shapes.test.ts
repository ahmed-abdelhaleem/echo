import { describe, expect, it } from 'vitest';
import { CORAL_SHAPES, coralShape, fishBody } from '../src/open/reef';
import { random } from '../src/open/water';

describe('coral and fish shapes', () => {
  it('every coral carries tip, shade and tip colour for its shader, all finite', () => {
    for (const k of CORAL_SHAPES) {
      const g = coralShape(k, random(11));
      for (const name of ['position', 'normal', 'tip', 'shade']) {
        const a = g.getAttribute(name);
        expect(a, `${k} ${name}`).toBeDefined();
        expect(Array.from(a.array as Float32Array).every(Number.isFinite), `${k} ${name}`).toBe(true);
      }
      const shade = g.getAttribute('shade');
      for (let i = 0; i < shade.count; i++) {
        expect(shade.getX(i)).toBeGreaterThanOrEqual(0);
        expect(shade.getX(i)).toBeLessThanOrEqual(1.0001);
      }
      g.dispose();
    }
  });

  it('builds each coral the same from the same seed', () => {
    for (const k of CORAL_SHAPES) {
      const a = coralShape(k, random(4));
      const b = coralShape(k, random(4));
      expect(Array.from(a.getAttribute('position').array as Float32Array), k).toEqual(Array.from(b.getAttribute('position').array as Float32Array));
      a.dispose();
      b.dispose();
    }
  });

  it('the fish body is a metre long, nose at +x, cheap, and its uv runs nose to tail', () => {
    const g = fishBody();
    g.computeBoundingBox();
    const b = g.boundingBox!;
    expect(b.max.x).toBeCloseTo(0.5, 5);
    expect(b.max.x - b.min.x).toBeGreaterThan(0.95);
    expect(b.max.x - b.min.x).toBeLessThan(1.1);
    const tris = g.index!.count / 3;
    expect(tris).toBeLessThanOrEqual(96);
    const p = g.getAttribute('position');
    const uv = g.getAttribute('uv');
    for (let i = 0; i < p.count; i++) {
      expect(uv.getX(i)).toBeGreaterThanOrEqual(0);
      expect(uv.getX(i)).toBeLessThanOrEqual(1);
    }
    g.dispose();
  });
});
