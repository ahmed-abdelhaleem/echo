import { PerspectiveCamera, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { CameraRig } from '../src/play/camera';
import { CollisionWorld } from '../src/world/collision';
import { BEDROOM_SPOTS, bedroomLike } from './support/rooms';
import { distanceTo } from './support/geometry';

const DT = 1 / 60;

function insideWall(world: ReturnType<typeof bedroomLike>, p: Vector3): string | null {
  for (const b of world.blockers) {
    if (!b.blocksCamera || !b.enabled) continue;
    if (p.y >= b.y0 && p.y <= b.y1 && distanceTo(b, p.x, p.z) < 0) return b.name;
  }
  return null;
}

describe('CameraRig', () => {
  it('never ends up inside a wall or below the floor, from any stand spot and any angle', () => {
    const world = bedroomLike();
    const rig = new CameraRig(new PerspectiveCamera(48, 16 / 9, 0.05, 50), world);
    const bad: string[] = [];
    for (const [name, s] of Object.entries(BEDROOM_SPOTS)) {
      const at = new Vector3(s.x, 0, s.z);
      for (let k = 0; k < 16; k++) {
        rig.snap(at, (k / 16) * Math.PI * 2, 0.2);
        for (let f = 0; f < 40; f++) {
          // Swing the view down and up as a player would with the mouse.
          rig.update(DT, at, 0.01, f < 20 ? 0.03 : -0.06, 0, 0, 0);
          const c = rig.camera.position;
          if (![c.x, c.y, c.z].every(Number.isFinite)) bad.push(`${name} NaN`);
          if (c.y < 0.18 - 1e-9) bad.push(`${name} below floor ${c.y.toFixed(3)}`);
          const wall = insideWall(world, c);
          if (wall) bad.push(`${name} yaw ${k} frame ${f} inside ${wall}`);
        }
      }
    }
    expect(bad.slice(0, 5)).toEqual([]);
  });

  it('keeps the lens over a place\'s own ground going down a slope, and over steps a little lower', () => {
    const world = new CollisionWorld({ x0: -40, x1: 40, z0: -40, z1: 40 });
    const rig = new CameraRig(new PerspectiveCamera(48, 16 / 9, 0.05, 50), world);
    // A slip face: the ground climbs steeply behind her (she faces +z, the camera is at -z).
    const slope = (_x: number, z: number): number => Math.max(0, -z) * 0.9;
    rig.ground = slope;
    const at = new Vector3(0, 0, 0);
    let worst = Infinity;
    for (let k = 0; k < 3; k++) {
      rig.snap(at, 0, -0.3);
      for (let f = 0; f < 60; f++) {
        rig.update(DT, at, 0, -0.05, 0, 0, 0);
        const c = rig.camera.position;
        worst = Math.min(worst, c.y - slope(c.x, c.z));
      }
    }
    expect(worst).toBeGreaterThan(0.4 - 1e-6);
    // Steps: 0.17 m risers every 0.3 m.
    const steps = (_x: number, z: number): number => Math.floor(Math.max(0, -z) / 0.3) * 0.17;
    rig.ground = steps;
    rig.snap(at, 0, -0.3);
    let low = Infinity;
    for (let f = 0; f < 60; f++) { rig.update(DT, at, 0, -0.05, 0, 0, 0); const c = rig.camera.position; low = Math.min(low, c.y - steps(c.x, c.z)); }
    expect(low).toBeGreaterThan(0.2 - 1e-6);
    // Without a ground (Harbor) nothing changes: the 18 cm floor over height 0.
    rig.ground = null;
    rig.snap(at, 0, -0.3);
    for (let f = 0; f < 60; f++) rig.update(DT, at, 0, -0.05, 0, 0, 0);
    expect(rig.camera.position.y).toBeLessThan(slope(rig.camera.position.x, rig.camera.position.z));
  });

  it('keeps the requested distance in open space and respects zoom limits', () => {
    const world = new CollisionWorld({ x0: -9, x1: 9, z0: -9, z1: 9 });
    const rig = new CameraRig(new PerspectiveCamera(), world);
    const at = new Vector3(0.3, 0, 0.3);
    rig.snap(at, 0, 0);
    for (let i = 0; i < 120; i++) rig.update(DT, at, 0, 0, 0, 0, 0);
    expect(rig.room).toBeCloseTo(rig.distance, 2);
    for (let i = 0; i < 40; i++) rig.update(DT, at, 0, 0, 1, 0, 0);
    expect(rig.distance).toBe(rig.maxDistance);
    for (let i = 0; i < 40; i++) rig.update(DT, at, 0, 0, -1, 0, 0);
    expect(rig.distance).toBe(rig.minDistance);
    for (let i = 0; i < 40; i++) rig.update(DT, at, 0, 10, 0, 0, 0);
    expect(rig.pitch).toBeLessThanOrEqual(0.95);
  });

  it('blends into an authored framing and back out', () => {
    const world = bedroomLike();
    const rig = new CameraRig(new PerspectiveCamera(48), world);
    const at = new Vector3(0.3, 0, 0.3);
    rig.snap(at, 0, 0.2);
    const shot = { position: new Vector3(1, 1.5, 0), target: new Vector3(0, 1, -1), fov: 35 };
    rig.setFraming(() => shot, 0.5);
    expect(rig.framing).toBe(true);
    for (let i = 0; i < 90; i++) rig.update(DT, at, 0, 0, 0, 0, 0);
    expect(rig.camera.position.distanceTo(shot.position)).toBeLessThan(1e-3);
    expect(rig.camera.fov).toBeCloseTo(35, 1);
    // Look input is ignored once fully framed.
    for (let i = 0; i < 10; i++) rig.update(DT, at, 0.2, 0.2, 0, 0, 0);
    expect(rig.yaw).toBe(0);
    expect(rig.camera.position.distanceTo(shot.position)).toBeLessThan(1e-3);
    rig.setFraming(null, 0.5);
    for (let i = 0; i < 90; i++) rig.update(DT, at, 0, 0, 0, 0, 0);
    expect(rig.framing).toBe(false);
    expect(rig.camera.fov).toBeCloseTo(48, 1);
  });

  it('follows a bicycle much closer than a car, and widens a little with speed', () => {
    const world = new CollisionWorld({ x0: -400, x1: 400, z0: -400, z1: 400 });
    /** Ride north at `speed` for 4 s; distance from the vehicle, camera height and field of view. */
    const follow = (kind: string | undefined, speed: number): { back: number; up: number; fov: number } => {
      const rig = new CameraRig(new PerspectiveCamera(48, 16 / 9), world);
      const ride = { position: new Vector3(0, 0, 0), yaw: 0, speed, kind };
      rig.snap(ride.position, 0, 0.2);
      rig.ride(ride);
      for (let i = 0; i < 240; i++) {
        ride.position.z += speed * DT;
        rig.update(DT, ride.position, 0, 0, 0, 0, 0);
      }
      const c = rig.camera.position;
      return { back: Math.hypot(c.x - ride.position.x, c.z - ride.position.z), up: c.y - ride.position.y, fov: rig.camera.fov };
    };
    const car = follow(undefined, 10);
    const bike = follow('bike', 6);
    const still = follow('bike', 0);
    expect(bike.back).toBeLessThan(car.back - 2);
    expect(bike.back).toBeGreaterThan(2.7);
    expect(bike.up).toBeGreaterThan(1.6);
    expect(bike.fov).toBeGreaterThan(still.fov + 2);
    expect(bike.fov).toBeLessThan(still.fov + 6);
    expect(car.fov - 48).toBeGreaterThan(bike.fov - 48);
  });

  it('slides round a trunk passing behind a walker instead of jumping in, and never ends up inside it', () => {
    const world = new CollisionWorld({ x0: -60, x1: 60, z0: -60, z1: 60 });
    // A row of trunks beside a pavement, the camera held looking across it from behind.
    for (let x = -20; x <= 20; x += 6) world.post('lime tree', x, -2.2, 0.28, 6);
    const rig = new CameraRig(new PerspectiveCamera(48, 16 / 9), world);
    const at = new Vector3(-24, 0, 0);
    rig.snap(at, 0.75, 0.15);
    let prev = -1;
    let step = 0;
    let least = Infinity;
    for (let f = 0; f < 60 * 30; f++) {
      at.x += 1.4 * DT;
      rig.update(DT, at, 0, 0, 0, Math.PI / 2, 0);
      const c = rig.camera.position;
      const d = c.distanceTo(rig.focus);
      if (prev >= 0) step = Math.max(step, Math.abs(d - prev));
      prev = d;
      for (const b of world.blockers) least = Math.min(least, Math.hypot(c.x - b.x, c.z - b.z) - (b.hw - 0.08));
    }
    // No frame moves the lens more than 4 cm closer or further: no jumps.
    expect(step).toBeLessThan(0.04);
    // The lens keeps clear of the drawn bark (blockers are 8 cm wider than the trunk).
    expect(least).toBeGreaterThan(0.05);
  });

  it('keeps a trunk out of the line from the lens to the head once it has slid', () => {
    const world = new CollisionWorld({ x0: -60, x1: 60, z0: -60, z1: 60 });
    world.post('oak tree', 0.15, 1.6, 0.4, 6);
    const rig = new CameraRig(new PerspectiveCamera(48, 16 / 9), world);
    const at = new Vector3(0, 0, 0);
    rig.snap(at, 0, 0.1);
    for (let f = 0; f < 120; f++) rig.update(DT, at, 0, 0, 0, 0, 0);
    const c = rig.camera.position;
    const h = rig.focus;
    // Closest approach of the segment lens..head to the trunk's axis, on the ground plane.
    const dx = h.x - c.x;
    const dz = h.z - c.z;
    const k = Math.min(Math.max(((0.15 - c.x) * dx + (1.6 - c.z) * dz) / (dx * dx + dz * dz), 0), 1);
    expect(Math.hypot(c.x + dx * k - 0.15, c.z + dz * k - 1.6)).toBeGreaterThan(0.4);
    // It slid rather than coming right in to the head.
    expect(c.distanceTo(h)).toBeGreaterThan(rig.distance - 0.3);
  });

  it('in a car, lamp posts and trunks along the road never pull the camera in', () => {
    const world = new CollisionWorld({ x0: -400, x1: 400, z0: -400, z1: 400 });
    for (let z = -200; z < 200; z += 9) world.post('street lamp', 1.2, z, 0.13, 3.8);
    const rig = new CameraRig(new PerspectiveCamera(48, 16 / 9), world);
    const ride = { position: new Vector3(0, 0, 0), yaw: 0.3, speed: 12 };
    rig.snap(ride.position, 0.3, 0.2);
    rig.ride(ride);
    let least = Infinity;
    for (let i = 0; i < 400; i++) {
      ride.position.z += 12 * DT;
      rig.update(DT, ride.position, 0, 0, 0, 0, 0);
      if (i > 200) least = Math.min(least, rig.room);
    }
    expect(least).toBeGreaterThan(rig.distance + 2);
  });

  it('indoors, looking up never sinks the lens below 0.9 m or into a counter', () => {
    const world = new CollisionWorld({ x0: -4, x1: 4, z0: -4, z1: 4 });
    world.box('counter', 0, -2.2, 6, 0.7, { y1: 1.02 });
    world.box('wall-n', 0, -4.1, 9, 0.2, { y1: 3, camera: true });
    const rig = new CameraRig(new PerspectiveCamera(48, 16 / 9), world);
    for (const yaw of [0, 0.5, -0.5, Math.PI]) {
      const at = new Vector3(0, 0, 0);
      rig.snap(at, yaw, 0.2);
      for (let f = 0; f < 120; f++) {
        rig.update(DT, at, 0, f < 90 ? -0.02 : 0, 0, 0, 0);
        const c = rig.camera.position;
        expect(c.y).toBeGreaterThanOrEqual(0.9 - 1e-9);
        const inCounter = Math.abs(c.x) < 3 && Math.abs(c.z + 2.2) < 0.35 && c.y < 1.02;
        expect(inCounter, `yaw ${yaw} frame ${f}`).toBe(false);
      }
    }
  });
});
