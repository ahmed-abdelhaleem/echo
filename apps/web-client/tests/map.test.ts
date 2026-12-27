import { describe, expect, it } from 'vitest';
import { ROADS, SPOTS, centreLine } from '../src/places/town-plan';
import { MAP_AREA, heading, mapFrame, roadLabels, whereIs } from '../src/ui/map';

describe('the map of Harbor', () => {
  it('fits the whole area, north up, east right, keeping its shape', () => {
    for (const [w, h] of [[690, 440], [300, 190], [330, 600]]) {
      const f = mapFrame(w, h);
      for (const [x, z] of [[MAP_AREA.x0, MAP_AREA.z0], [MAP_AREA.x1, MAP_AREA.z1]]) {
        expect(f.x(x)).toBeGreaterThanOrEqual(9.99);
        expect(f.x(x)).toBeLessThanOrEqual(w - 9.99);
        expect(f.y(z)).toBeGreaterThanOrEqual(9.99);
        expect(f.y(z)).toBeLessThanOrEqual(h - 9.99);
      }
      expect(f.y(SPOTS.viewpoint.z)).toBeLessThan(f.y(SPOTS.pierHead.z));
      expect(f.x(SPOTS.lighthouse.x)).toBeGreaterThan(f.x(SPOTS.orchard.x));
      expect((f.x(100) - f.x(0)) / (f.y(100) - f.y(0))).toBeCloseTo(1);
    }
  });

  it('holds every road and landmark', () => {
    const a = MAP_AREA;
    for (const r of ROADS) for (const p of centreLine(r)) expect(p.x >= a.x0 && p.x <= a.x1 && p.z >= a.z0 && p.z <= a.z1).toBe(true);
    for (const s of Object.values(SPOTS)) expect(s.x >= a.x0 && s.x <= a.x1 && s.z >= a.z0 && s.z <= a.z1).toBe(true);
  });

  it('names every road once, upright, on its own line', () => {
    const labels = roadLabels();
    expect(labels.map((l) => l.name).sort()).toEqual(ROADS.map((r) => r.name).sort());
    for (const l of labels) expect(Math.abs(l.angle)).toBeLessThanOrEqual(Math.PI / 2 + 1e-9);
  });

  it('says where a point is in words', () => {
    expect(whereIs(0, 4)).toBe('on High Street');
    expect(whereIs(-30, 25)).toBe('in the park');
    expect(whereIs(-20, 80)).toBe('on the pier');
    expect(whereIs(SPOTS.lighthouse.x, SPOTS.lighthouse.z)).toBe('near the lighthouse');
    expect(whereIs(0, 200)).toBe('out on the water');
  });

  it('gives compass words with south toward the sea', () => {
    expect(heading(0, -1)).toBe('north');
    expect(heading(1, 0)).toBe('east');
    expect(heading(0, 1)).toBe('south');
    expect(heading(-1, -1)).toBe('north-west');
  });
});
