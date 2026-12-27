import { PerspectiveCamera, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { CameraRig } from '../src/play/camera';
import { CollisionWorld } from '../src/world/collision';

const DT = 1 / 60;
const AREA = { x0: -40, x1: 40, z0: -40, z1: 40 };
const rig = (world: CollisionWorld, tight: boolean): CameraRig => {
  const r = new CameraRig(new PerspectiveCamera(48, 16 / 9, 0.05, 50), world);
  r.tight = tight;
  return r;
};
/** She stands still at `at`, facing +z; the camera settles behind her. */
const settle = (r: CameraRig, at: Vector3, frames = 240): void => { r.snap(at, 0, 0.2); for (let f = 0; f < frames; f++) r.update(DT, at, 0, 0, 0, 0, 0); };

describe('the camera in tight places', () => {
  it('changes nothing on open ground, and nothing at all where a place has not opted in', () => {
    const world = new CollisionWorld(AREA);
    world.box('wall', 0, -0.8, 12, 0.4, { y1: 6, camera: true });
    const at = new Vector3(0, 0, 6);
    const [a, b] = [rig(world, false), rig(world, true)];
    settle(a, at);
    settle(b, at);
    // Six metres from the wall both follow exactly alike.
    expect(b.camera.position.distanceTo(a.camera.position)).toBeLessThan(1e-9);
    // Against it, the rig that has not opted in is pushed in to her head as it always was.
    const close = new Vector3(0, 0, 0.3);
    settle(a, close);
    expect(a.room).toBeLessThan(0.9);
  });

  it('comes up and over her shoulder with a wall at her back, and never loses her', () => {
    const world = new CollisionWorld(AREA);
    world.box('wall', 0, -0.8, 12, 0.4, { y1: 6, camera: true });
    const r = rig(world, true);
    const at = new Vector3(0, 0, 0.3);
    settle(r, at);
    const c = r.camera.position;
    // Far enough from her head to see her (the game hides her under 0.42 m), above her, in front of the wall.
    expect(r.room).toBeGreaterThan(1.6);
    expect(c.y).toBeGreaterThan(2.4);
    expect(c.z).toBeGreaterThan(-0.6 + 0.1);
    // And back down behind her once there is room again, softly: not in one frame.
    const free = new Vector3(0, 0, 6);
    r.update(DT, free, 0, 0, 0, 0, 0);
    for (let f = 0; f < 30; f++) r.update(DT, free, 0, 0, 0, 0, 0);
    const half = r.camera.position.y;
    for (let f = 0; f < 400; f++) r.update(DT, free, 0, 0, 0, 0, 0);
    expect(half).toBeGreaterThan(r.camera.position.y + 0.05);
    expect(r.camera.position.y).toBeCloseTo(1.42 + Math.sin(0.2) * 2.7, 1);
  });

  it('takes the free shoulder in a lane with a wall on her right', () => {
    const world = new CollisionWorld(AREA);
    // She faces +z; her right is -x. A wall 0.2 m to her right.
    world.box('wall', -0.4, 0, 0.4, 20, { y1: 6, camera: true });
    const r = rig(world, true);
    settle(r, new Vector3(0, 0, 0));
    expect(r.camera.position.x).toBeGreaterThan(0.1);
    const plain = rig(world, false);
    settle(plain, new Vector3(0, 0, 0));
    expect(plain.camera.position.x).toBeLessThanOrEqual(0.01);
  });

  it('looks over a rim the ground does not know: down in a pool, the sight line clears the bank', () => {
    const world = new CollisionWorld(AREA);
    const r = rig(world, true);
    // A basin 1.5 m deep whose bank begins 1.2 m behind her.
    const ground = (_x: number, z: number): number => (z < -1.2 ? 0 : -1.5);
    r.ground = ground;
    const at = new Vector3(0, -1.5, 0);
    settle(r, at);
    const c = r.camera.position;
    const head = new Vector3(0, -1.5 + 1.42, 0);
    // Along the line from the lens to her head, over the bank, there is half a metre of air and more.
    let least = Infinity;
    for (let i = 1; i < 20; i++) {
      const p = c.clone().lerp(head, i / 20);
      if (p.z < -1.25) least = Math.min(least, p.y - ground(p.x, p.z));
    }
    expect(least).toBeGreaterThan(0.5);
  });

  it('comes round behind her after an authored view, unless she looks about herself', () => {
    const world = new CollisionWorld(AREA);
    const at = new Vector3(0, 0, 0);
    const shot = { position: new Vector3(1, 1.5, 1), target: new Vector3(0, 1.2, 0), fov: 40 };
    for (const tight of [true, false]) {
      const r = rig(world, tight);
      r.snap(at, 2.0, 0.5);
      r.setFraming(() => shot, 0.2);
      for (let f = 0; f < 60; f++) r.update(DT, at, 0, 0, 0, 0, 0);
      r.setFraming(null, 0.5);
      for (let f = 0; f < 240; f++) r.update(DT, at, 0, 0, 0, 0, 0);
      // Her heading is 0: behind her is yaw 0.
      if (tight) { expect(Math.abs(r.yaw)).toBeLessThan(0.03); expect(r.pitch).toBeCloseTo(0.2, 1); }
      else { expect(r.yaw).toBe(2.0); expect(r.pitch).toBe(0.5); }
    }
    const r = rig(world, true);
    r.snap(at, 2.0, 0.5);
    r.setFraming(() => shot, 0.2);
    for (let f = 0; f < 60; f++) r.update(DT, at, 0, 0, 0, 0, 0);
    r.setFraming(null, 0.5);
    r.update(DT, at, 0.01, 0, 0, 0, 0);
    for (let f = 0; f < 240; f++) r.update(DT, at, 0, 0, 0, 0, 0);
    expect(r.yaw).toBeGreaterThan(1.5);
  });
});
