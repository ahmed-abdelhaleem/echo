import { describe, expect, it } from 'vitest';
import { FISHING, HEADLAND } from '../src/places/town-life-outskirts';
import { onRoad, PIER, shoreDistance } from '../src/places/town-plan';

describe('people beyond the crowd', () => {
  it('the headland walk keeps off the coast road and back from the cliff edge', () => {
    for (let i = 1; i < HEADLAND.length; i++) {
      const a = HEADLAND[i - 1];
      const b = HEADLAND[i];
      for (let k = 0; k <= 20; k++) {
        const x = a.x + ((b.x - a.x) * k) / 20;
        const z = a.z + ((b.z - a.z) * k) / 20;
        expect(onRoad(x, z), `${x},${z}`).toBe(false);
        expect(shoreDistance(x, z), `${x},${z}`).toBeGreaterThan(2);
      }
    }
  });
  it('the angler sits on the pier, facing out over its rail', () => {
    expect(FISHING.x).toBeGreaterThan(PIER.x0);
    expect(FISHING.x).toBeLessThan(PIER.x1);
    expect(FISHING.z).toBeGreaterThan(PIER.z0);
    expect(FISHING.z).toBeLessThan(PIER.z1);
    expect(Math.sin(FISHING.yaw)).toBeCloseTo(-1, 6);
  });
});
