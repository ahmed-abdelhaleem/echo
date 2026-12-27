import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import type { Person } from '../src/character/person';
import { Walker } from '../src/play/walker';
import { CollisionWorld } from '../src/world/collision';

const DT = 1 / 60;

function body(): Person {
  return { position: new Vector3(0, 0, 0), yaw: 0, speed: 0, ground: () => 0 } as unknown as Person;
}

/** How far she gets in four seconds of holding the stick forward. */
function distance(drag: number, hurry: boolean): number {
  const w = new Walker(body(), new CollisionWorld({ x0: -50, x1: 50, z0: -50, z1: 50 }));
  w.drag = drag;
  for (let i = 0; i < 240; i++) w.steer(0, 1, hurry, DT);
  return w.person.position.z;
}

describe('Walker.drag', () => {
  it('defaults to 1 and leaves walking as it was', () => {
    const w = new Walker(body(), new CollisionWorld({ x0: -50, x1: 50, z0: -50, z1: 50 }));
    expect(w.drag).toBe(1);
  });

  it('scales walking and hurrying speed (wading, mats)', () => {
    for (const hurry of [false, true]) {
      const free = distance(1, hurry);
      const half = distance(0.5, hurry);
      expect(free).toBeGreaterThan(2);
      // Same acceleration, half the top speed: a little over half as far.
      expect(half / free).toBeGreaterThan(0.45);
      expect(half / free).toBeLessThan(0.6);
    }
  });
});
