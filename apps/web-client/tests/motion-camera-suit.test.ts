import { PerspectiveCamera, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { CameraRig } from '../src/play/camera';
import { CollisionWorld } from '../src/world/collision';

const DT = 1 / 60;
const open = (): CollisionWorld => new CollisionWorld({ x0: -50, x1: 50, z0: -50, z1: 50 });

function run(rig: CameraRig, at: Vector3, frames: number): void {
  for (let i = 0; i < frames; i++) rig.update(DT, at, 0, 0, 0, 0, 0);
}

describe('CameraRig.suit', () => {
  it('eases to a motion\'s camera and back to exactly the walking one', async () => {
    const at = new Vector3(1, 0, 2);
    const plain = new CameraRig(new PerspectiveCamera(48, 16 / 9, 0.05, 80), open());
    plain.snap(at, 0, 0.2);
    run(plain, at, 240);
    const walkPos = plain.camera.position.clone();
    const walkFov = plain.camera.fov;

    const rig = new CameraRig(new PerspectiveCamera(48, 16 / 9, 0.05, 80), open());
    rig.snap(at, 0, 0.2);
    run(rig, at, 120);
    const suit = { distance: walkPos.distanceTo(at) * 0.5, height: 0.5, lag: 1.2, fov: walkFov + 10, roll: (): number => 0.2 };
    rig.suit(suit);
    rig.update(DT, at, 0, 0, 0, 0, 0);
    // One frame in, barely moved: it eases, it does not cut.
    expect(Math.abs(rig.camera.fov - walkFov)).toBeLessThan(0.1);
    run(rig, at, 120);
    expect(rig.camera.fov).toBeCloseTo(walkFov + 10, 1);
    expect(rig.camera.position.distanceTo(at)).toBeLessThan(walkPos.distanceTo(at) * 0.75);
    // The roll leans the horizon: the camera's up is no longer in the vertical plane of its view.
    const up = new Vector3(0, 1, 0).applyQuaternion(rig.camera.quaternion);
    const right = new Vector3(1, 0, 0).applyQuaternion(rig.camera.quaternion);
    expect(Math.abs(right.y)).toBeGreaterThan(0.1);
    expect(up.y).toBeGreaterThan(0.5);
    // A motion changing its numbers in place is followed live.
    suit.fov = walkFov + 4;
    run(rig, at, 90);
    expect(rig.camera.fov).toBeCloseTo(walkFov + 4, 1);

    // Back off: the suit eases out, then the rig's own easing settles on the walking framing.
    rig.suit(null);
    run(rig, at, 480);
    // The rig only touches the projection for changes over 0.01 degrees.
    expect(Math.abs(rig.camera.fov - walkFov)).toBeLessThanOrEqual(0.01);
    expect(rig.camera.position.distanceTo(walkPos)).toBeLessThan(0.01);
    const right2 = new Vector3(1, 0, 0).applyQuaternion(rig.camera.quaternion);
    expect(Math.abs(right2.y)).toBeLessThan(1e-6);
  });

  it('keeps the horizon level with reduced motion', async () => {
    const at = new Vector3();
    const rig = new CameraRig(new PerspectiveCamera(48, 16 / 9, 0.05, 80), open());
    rig.reduceMotion = true;
    rig.snap(at, 0, 0.2);
    rig.suit({ distance: 3, height: 1, lag: 1, fov: 50, roll: () => 0.3 });
    run(rig, at, 120);
    const right = new Vector3(1, 0, 0).applyQuaternion(rig.camera.quaternion);
    expect(Math.abs(right.y)).toBeLessThan(1e-6);
  });

  it('circles a floating body when the motion asks for a heading, and gives way to the player', () => {
    const at = new Vector3(0, 0, 0);
    const rig = new CameraRig(new PerspectiveCamera(48, 16 / 9, 0.05, 80), open());
    rig.snap(at, 0, 0.2);
    let heading = 0;
    let asked: number | null = 0;
    rig.suit({ distance: 3, height: 0.6, lag: 1.2, fov: 50, yaw: () => asked, yawRate: 2 });
    // Round at a tenth of a turn a second for twelve seconds.
    for (let i = 0; i < 720; i++) { heading += 0.1 * DT; asked = heading; rig.update(DT, at, 0, 0, 0, 0, 0); }
    const behind = (yaw: number): number => Math.atan2(-Math.sin(yaw), -Math.cos(yaw));
    const cam = rig.camera.position;
    // The camera stands where the heading says, at its distance, a little behind the turn.
    expect(Math.abs(Math.atan2(cam.x - at.x, cam.z - at.z) - behind(heading + 0.24))).toBeLessThan(0.25);
    expect(Math.abs(rig.yaw - heading)).toBeLessThan(0.12);
    // The player turns the view: the rig follows the player, not the motion.
    const before = rig.yaw;
    for (let i = 0; i < 30; i++) rig.update(DT, at, 0.02, 0, 0, 0, 0);
    expect(rig.yaw).toBeCloseTo(before - 0.6, 5);
    // Null leaves the heading where the player put it.
    asked = null;
    const left = rig.yaw;
    for (let i = 0; i < 240; i++) rig.update(DT, at, 0, 0, 0, 0, 0);
    expect(rig.yaw).toBe(left);
  });
});
