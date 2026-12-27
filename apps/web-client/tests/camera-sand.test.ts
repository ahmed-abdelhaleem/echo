import { PerspectiveCamera, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { CameraRig } from '../src/play/camera';
import { CollisionWorld } from '../src/world/collision';

const DT = 1 / 60;
const open = (): CollisionWorld => new CollisionWorld({ x0: -400, x1: 400, z0: -400, z1: 400 });

/** Drive straight along +Z at `speed` for `frames`, the rig following; returns the rig. */
function chase(ride: { sand: boolean; pitch: number } | null, speed: number, frames: number, slope = 0): CameraRig {
  const rig = new CameraRig(new PerspectiveCamera(48, 16 / 9, 0.05, 400), open());
  const car = { position: new Vector3(), yaw: 0, speed, kind: 'car', ...(ride ? { ride: () => ride } : {}) };
  rig.snap(car.position, Math.PI, 0.2);
  rig.ride(car);
  for (let i = 0; i < frames; i++) {
    car.position.z += speed * DT;
    car.position.y += slope * speed * DT;
    rig.update(DT, car.position, 0, 0, 0, 0, speed);
  }
  return rig;
}

describe('the sand chase camera', () => {
  it('leaves a road car exactly as it was when the ride says road, or says nothing', () => {
    const a = chase(null, 8, 300);
    const b = chase({ sand: false, pitch: 0 }, 8, 300);
    expect(b.camera.position.toArray()).toEqual(a.camera.position.toArray());
    expect(b.camera.quaternion.toArray()).toEqual(a.camera.quaternion.toArray());
    expect(b.camera.fov).toBe(a.camera.fov);
  });

  it('follows lower, a little further back and wider with speed on sand, the horizon level', () => {
    const road = chase({ sand: false, pitch: 0 }, 10, 400);
    const sand = chase({ sand: true, pitch: 0 }, 10, 400);
    const height = (r: CameraRig): number => r.camera.position.y;
    expect(height(sand)).toBeLessThan(height(road) - 0.3);
    expect(sand.camera.fov).toBeGreaterThan(48 + 4);
    // Level: the camera's right is horizontal.
    const right = new Vector3(1, 0, 0).applyQuaternion(sand.camera.quaternion);
    expect(Math.abs(right.y)).toBeLessThan(1e-6);
  });

  it('up a steep face it pulls back and looks from higher, so the crest is in the picture above the car', () => {
    const CLIMB = 0.49; // 28 degrees
    const flat = chase({ sand: true, pitch: 0 }, 5, 500);
    const up = chase({ sand: true, pitch: CLIMB }, 5, 500, Math.tan(CLIMB));
    const car = (r: CameraRig): Vector3 => (r as unknown as { carriage: { position: Vector3 } }).carriage.position;
    const behind = (r: CameraRig): number => Math.hypot(r.camera.position.x - car(r).x, r.camera.position.z - car(r).z);
    expect(behind(up)).toBeGreaterThan(behind(flat) + 1.8);
    expect(up.camera.position.y - car(up).y).toBeGreaterThan(flat.camera.position.y - car(flat).y + 0.3);
    // Where things are in the picture, -1 at its bottom edge to 1 at its top.
    const seen = (r: CameraRig, p: Vector3): number => { r.camera.updateMatrixWorld(); r.camera.updateProjectionMatrix(); return p.clone().project(r.camera).y; };
    const roof = car(up).clone().add(new Vector3(0, 1.8, 0));
    // The crest of a long face: 25 m and 45 m on up the slope from the car.
    for (const far of [25, 45]) {
      const crest = car(up).clone().add(new Vector3(0, Math.sin(CLIMB) * far, Math.cos(CLIMB) * far));
      expect(seen(up, crest), `crest at ${far} m`).toBeLessThan(0.9);
      expect(seen(up, crest), `crest at ${far} m`).toBeGreaterThan(seen(up, roof) + 0.25);
    }
    // The car is still wholly in the picture, low in it rather than across its middle.
    expect(seen(up, roof)).toBeLessThan(0);
    expect(seen(up, car(up))).toBeGreaterThan(-0.85);
    // All of it: its tail, which hangs lowest on a slope, is not cut off by the bottom of the picture.
    const tail = car(up).clone().add(new Vector3(0, -Math.sin(CLIMB) * 2.4, -Math.cos(CLIMB) * 2.4));
    expect(seen(up, tail)).toBeGreaterThan(-0.9);
    // As it was, the roof stood above the middle of the picture.
    const old = chase({ sand: true, pitch: 0 }, 5, 500, Math.tan(CLIMB));
    expect(seen(old, car(old).clone().add(new Vector3(0, 1.8, 0)))).toBeGreaterThan(0);
    // The horizon stays level, and a gentle rise (under six degrees) changes nothing.
    expect(Math.abs(new Vector3(1, 0, 0).applyQuaternion(up.camera.quaternion).y)).toBeLessThan(1e-6);
    const gentle = chase({ sand: true, pitch: 0.09 }, 5, 500);
    const level = chase({ sand: true, pitch: 0 }, 5, 500);
    expect((gentle as unknown as { climb: number }).climb).toBe(0);
    // (The slope's own small tilt of the view is all that differs.)
    expect(Math.abs(behind(gentle) - behind(level))).toBeLessThan(0.05);
  });

  it('comes back down over the crest, eased, and is exactly the flat view again', () => {
    const rig = chase({ sand: true, pitch: 0.49 }, 5, 500);
    const high = rig.camera.position.y;
    const carriage = (rig as unknown as { carriage: { position: Vector3; ride(): { sand: boolean; pitch: number } } }).carriage;
    carriage.ride = () => ({ sand: true, pitch: 0 });
    carriage.position.z += 5 * DT;
    rig.update(DT, carriage.position, 0, 0, 0, 0, 5);
    // Not a drop in one frame.
    expect(high - rig.camera.position.y).toBeLessThan(0.06);
    for (let i = 0; i < 900; i++) { carriage.position.z += 5 * DT; rig.update(DT, carriage.position, 0, 0, 0, 0, 5); }
    const flat = chase({ sand: true, pitch: 0 }, 5, 1401);
    expect(rig.camera.position.y).toBeCloseTo(flat.camera.position.y, 3);
    expect((rig as unknown as { climb: number }).climb).toBe(0);
  });

  it('tips the view down a slip face, eased and within limits', () => {
    const flat = chase({ sand: true, pitch: 0 }, 6, 400);
    const down = { sand: true, pitch: -0.55 };
    const rig = chase(down, 6, 400, Math.tan(-0.55));
    expect(rig.pitch).toBeGreaterThan(flat.pitch + 0.15);
    expect(rig.pitch).toBeLessThan(flat.pitch + 0.33);
    // Not snapped: one frame after the face begins, the pitch has hardly moved.
    const step = chase({ sand: true, pitch: 0 }, 6, 300);
    const before = step.pitch;
    (step as unknown as { carriage: { ride(): { sand: boolean; pitch: number } } }).carriage.ride = () => down;
    step.update(DT, new Vector3(0, 0, 30), 0, 0, 0, 0, 6);
    expect(Math.abs(step.pitch - before)).toBeLessThan(0.01);
  });
});
