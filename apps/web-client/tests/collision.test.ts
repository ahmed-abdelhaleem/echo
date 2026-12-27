import { describe, expect, it } from 'vitest';
import { BODY_RADIUS } from '../src/play/walker';
import { CollisionWorld } from '../src/world/collision';
import { clearance, distanceTo } from './support/geometry';

const R = BODY_RADIUS;
const EPS = 1e-6;
const room = (): CollisionWorld => new CollisionWorld({ x0: -5, x1: 5, z0: -5, z1: 5 });

describe('circle against blockers', () => {
  it('leaves free points alone', () => {
    const w = room();
    w.box('table', 0, 0, 1, 1);
    const p = { x: 2, z: 2 };
    expect(w.resolve(p, R)).toBe(false);
    expect(p).toEqual({ x: 2, z: 2 });
    expect(w.isFree(2, 2, R)).toBe(true);
  });

  it('pushes a circle out of a box face by the shortest way', () => {
    const w = room();
    const b = w.box('table', 0, 0, 1, 1);
    const p = { x: 0.6, z: 0.1 };
    expect(w.resolve(p, R)).toBe(true);
    expect(p.x).toBeCloseTo(0.5 + R, 6);
    expect(p.z).toBeCloseTo(0.1, 6);
    expect(distanceTo(b, p.x, p.z)).toBeGreaterThanOrEqual(R - EPS);
  });

  it('pushes a centre that is inside a box out through the nearest face', () => {
    const w = room();
    const b = w.box('table', 0, 0, 2, 1);
    const p = { x: 0.3, z: 0.4 };
    w.resolve(p, R);
    expect(p.z).toBeCloseTo(0.5 + R, 6);
    expect(p.x).toBeCloseTo(0.3, 6);
    expect(distanceTo(b, p.x, p.z)).toBeGreaterThanOrEqual(R - EPS);
    const centre = { x: 0, z: 0 };
    w.resolve(centre, R);
    expect(distanceTo(b, centre.x, centre.z)).toBeGreaterThanOrEqual(R - EPS);
  });

  it('pushes diagonally away from a corner', () => {
    const w = room();
    const b = w.box('table', 0, 0, 1, 1);
    const p = { x: 0.6, z: 0.6 };
    w.resolve(p, R);
    expect(distanceTo(b, p.x, p.z)).toBeCloseTo(R, 6);
    expect(p.x).toBeCloseTo(p.z, 6);
  });

  it('handles rotated boxes', () => {
    for (const yaw of [0.3, Math.PI / 4, 1.2, -2.1, Math.PI]) {
      const w = room();
      const b = w.box('chair', 0.5, -0.2, 0.46, 0.5, { yaw });
      for (let i = 0; i < 64; i++) {
        const a = (i / 64) * Math.PI * 2;
        const p = { x: 0.5 + Math.cos(a) * 0.3, z: -0.2 + Math.sin(a) * 0.3 };
        w.resolve(p, R);
        expect(distanceTo(b, p.x, p.z)).toBeGreaterThanOrEqual(R - 1e-5);
      }
    }
  });

  it('handles posts, including a centre exactly on the post', () => {
    const w = room();
    const b = w.post('plant', 1, 1, 0.22);
    const p = { x: 1.1, z: 1.05 };
    w.resolve(p, R);
    expect(Math.hypot(p.x - 1, p.z - 1)).toBeCloseTo(0.22 + R, 6);
    const q = { x: 1, z: 1 };
    w.resolve(q, R);
    expect(distanceTo(b, q.x, q.z)).toBeGreaterThanOrEqual(R - EPS);
    expect(Number.isFinite(q.x) && Number.isFinite(q.z)).toBe(true);
  });

  it('ignores disabled blockers', () => {
    const w = room();
    w.box('door', 0, 0, 1, 1).enabled = false;
    expect(w.isFree(0, 0, R)).toBe(true);
  });

  it('clamps to the walkable area', () => {
    const w = new CollisionWorld({ x0: -1, x1: 1, z0: -2, z1: 2 });
    const p = { x: 3, z: -9 };
    w.resolve(p, R);
    expect(p).toEqual({ x: 1 - R, z: -2 + R });
  });

  it('settles in an inside corner between two boxes', () => {
    const w = room();
    w.box('a', 0, 0, 2, 0.2);
    w.box('b', 1, 1, 0.2, 2);
    const p = { x: 0.95, z: 0.15 };
    w.resolve(p, R);
    const c = clearance(w, p.x, p.z);
    expect(c.gap).toBeGreaterThanOrEqual(R - 1e-3);
  });

  it('slides along a wall instead of stopping', () => {
    const w = room();
    w.box('wall', 0, 0, 6, 0.2);
    const p = { x: -2, z: 0.1 + R };
    for (let i = 0; i < 30; i++) {
      // Push diagonally into the wall.
      p.x += 0.05;
      p.z -= 0.05;
      w.resolve(p, R);
      expect(p.z).toBeCloseTo(0.1 + R, 6);
    }
    expect(p.x).toBeCloseTo(-0.5, 6);
  });
});

describe('no tunnelling', () => {
  // Fastest a body moves (hurrying) at the slowest frame the game allows.
  const STEP = 2.35 / 15;

  for (const [name, w, d] of [['wall', 4, 0.2], ['thin board', 4, 0.02], ['post', 0.05, 0]] as const) {
    it(`never crosses a ${name} at 2.35 m/s with 1/15 s frames`, () => {
      for (let k = 0; k < 40; k++) {
        const world = room();
        const b = d === 0 ? world.post(name, 0, 0, w) : world.box(name, 0, 0, w, d, { yaw: (k / 40) * 0.6 - 0.3 });
        // Approach from many lateral offsets and phases.
        const p = { x: ((k % 8) - 4) * 0.05, z: -1.5 - (k / 40) * STEP };
        for (let i = 0; i < 40; i++) {
          p.z += STEP;
          world.resolve(p, R);
          expect(distanceTo(b, p.x, p.z)).toBeGreaterThanOrEqual(R - 1e-5);
          // Still on the near side, in the wall's own frame.
          if (d !== 0) expect(Math.sin(b.yaw) * p.x + Math.cos(b.yaw) * p.z).toBeLessThan(0);
        }
      }
    });
  }
});

describe('camera cast', () => {
  const world = (): CollisionWorld => {
    const w = room();
    w.box('wall', 0, 2, 4, 0.2, { y1: 2.7, camera: true });
    w.box('desk', 0, 1, 1, 0.5, { y1: 0.8 });
    return w;
  };

  it('stops at a camera-blocking wall, minus padding', () => {
    expect(world().castCamera(0, 1.4, 0, 0, 0, 1, 5, 0)).toBeCloseTo(1.9, 6);
    expect(world().castCamera(0, 1.4, 0, 0, 0, 1, 5, 0.14)).toBeCloseTo(1.76, 6);
  });

  it('returns the full distance when nothing is hit or the wall is out of reach', () => {
    expect(world().castCamera(0, 1.4, 0, 0, 0, -1, 3, 0.1)).toBe(3);
    expect(world().castCamera(0, 1.4, 0, 0, 0, 1, 1.5, 0.1)).toBe(1.5);
  });

  it('ignores low furniture, thin posts and disabled walls', () => {
    const w = world();
    w.post('sign', 0, 0.5, 0.06, 2);
    expect(w.castCamera(0, 0.5, 0, 0, 0, 1, 1.5, 0.1)).toBe(1.5);
    w.blockers[0].enabled = false;
    expect(w.castCamera(0, 1.4, 0, 0, 0, 1, 5, 0)).toBe(5);
  });

  it('stops at trunks and wide posts, round, unless a ride asks for big ones only', () => {
    const w = new CollisionWorld({ x0: -60, x1: 60, z0: -60, z1: 60 });
    w.post('trunk', 0, 2, 0.3, 6);
    expect(w.castCamera(0, 1.4, 0, 0, 0, 1, 5, 0.1)).toBeCloseTo(1.6, 6);
    // Off centre the round face is met later than a box's would be.
    expect(w.castCamera(0.3, 1.4, 0, 0, 0, 1, 5, 0.1)).toBeCloseTo(2 - Math.sqrt(0.4 * 0.4 - 0.3 * 0.3), 6);
    expect(w.castCamera(0.5, 1.4, 0, 0, 0, 1, 5, 0.1)).toBe(5);
    // Over the top, and from a car that only minds big things.
    expect(w.castCamera(0, 6.5, 0, 0, 0, 1, 5, 0.1)).toBe(5);
    expect(w.castCamera(0, 1.4, 0, 0, 0, 1, 5, 0.1, 0.6)).toBe(5);
    // A ray that starts inside the padding never stops at zero.
    expect(w.castCamera(0, 1.4, 1.65, 0, 0, -1, 3, 0.1)).toBe(3);
    w.post('pole', 0, 4, 0.05, 4, { camera: true });
    expect(w.castCamera(0, 1.4, 3, 0, 0, 1, 5, 0)).toBeCloseTo(0.95, 6);
  });

  it('slides the camera round a trunk on the side it already leans to', () => {
    const w = new CollisionWorld({ x0: -60, x1: 60, z0: -60, z1: 60 });
    w.post('trunk', 0.1, 2, 0.3, 6);
    // Ray along +z from the head, 3 m; sideways is +x. The trunk is a little to the right.
    const s = w.dodgePosts(0, 1.4, 0, 0, 0, 1, 3, 1, 0, 0.4, 0, 0, 2);
    expect(s).toBeLessThan(0);
    // Moved by s at 3 m, the line passes the trunk at 2 m with the room asked for.
    expect(Math.abs(0.1 - (s * 2) / 3)).toBeCloseTo(0.7, 6);
    expect(w.castCamera(0, 1.4, 0, s / Math.hypot(s, 3), 0, 3 / Math.hypot(s, 3), Math.hypot(s, 3), 0.14)).toBeCloseTo(Math.hypot(s, 3), 6);
    // Already sliding right: keep going right rather than swing across.
    expect(w.dodgePosts(0, 1.4, 0, 0, 0, 1, 3, 1, 0, 0.4, 0, 0.5, 2)).toBeGreaterThan(0);
    // Behind the camera, beside the line, or thinner than asked for: nothing to do.
    expect(w.dodgePosts(0, 1.4, 0, 0, 0, -1, 3, 1, 0, 0.4, 0, 0, 2)).toBe(0);
    expect(w.dodgePosts(2, 1.4, 0, 0, 0, 1, 3, 1, 0, 0.4, 0, 0, 2)).toBe(0);
    expect(w.dodgePosts(0, 1.4, 0, 0, 0, 1, 3, 1, 0, 0.4, 0.6, 0, 2)).toBe(0);
    // Right behind the head the slide would be huge: it stops at the cap.
    const close = new CollisionWorld({ x0: -60, x1: 60, z0: -60, z1: 60 });
    close.post('trunk', 0, 0.6, 0.3, 6);
    expect(Math.abs(close.dodgePosts(0, 1.4, 0, 0, 0, 1, 3, 1, 0, 0.4, 0, 0, 1.3))).toBe(1.3);
  });

  it('indoors, tall solid furniture hides the camera without being marked; outdoors it does not', () => {
    const inside = new CollisionWorld({ x0: -4, x1: 4, z0: -4, z1: 4 });
    const outside = new CollisionWorld({ x0: -60, x1: 60, z0: -60, z1: 60 });
    for (const w of [inside, outside]) {
      w.box('counter', 0, 2, 3, 0.7, { y1: 1.02 });
      w.box('chair', 1, -2, 0.46, 0.5, { y1: 0.95 });
      w.box('bed', -2, 0, 2, 1.4, { y1: 0.6 });
    }
    expect(inside.indoor).toBe(true);
    expect(outside.indoor).toBe(false);
    expect(inside.castCamera(0, 0.8, 0, 0, 0, 1, 3, 0.1)).toBeCloseTo(1.55, 6);
    expect(outside.castCamera(0, 0.8, 0, 0, 0, 1, 3, 0.1)).toBe(3);
    // Chairs are small enough to look past, beds low enough to look over.
    expect(inside.castCamera(1, 0.8, 0, 0, 0, -1, 3, 0.1)).toBe(3);
    expect(inside.castCamera(0, 0.5, 0, -1, 0, 0, 3, 0)).toBe(3);
  });

  it('passes over the top of a wall', () => {
    expect(world().castCamera(0, 3.2, 0, 0, 0, 1, 5, 0.1)).toBe(5);
  });

  it('handles rotated walls and oblique rays', () => {
    const w = room();
    w.box('wall', 0, 2, 4, 0.2, { y1: 2.7, camera: true, yaw: Math.PI / 2 });
    // Rotated 90 degrees the wall runs along z, so a ray along +z from x = 0.5 misses it.
    expect(w.castCamera(0.5, 1.4, 0, 0, 0, 1, 6, 0)).toBe(6);
    const d = w.castCamera(-1, 1.4, 2, Math.SQRT1_2, 0, Math.SQRT1_2, 5, 0);
    expect(d).toBeCloseTo(0.9 * Math.SQRT2, 5);
  });

  it('reports zero when the origin starts inside a wall', () => {
    expect(world().castCamera(0, 1.4, 2, 0, 0, 1, 5, 0)).toBe(0);
  });
});
