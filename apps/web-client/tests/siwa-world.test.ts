import { describe, expect, it } from 'vitest';
import { CarPhysics, ROLL_BACK, type Terrain } from '../src/drive/car-physics';
import { terrainOf } from '../src/drive/car';
import { CollisionWorld } from '../src/world/collision';
import { BIKE, DUNES, PARKED, PLAYER_CAR, ROAD_RECTS, ground, onDunes, onRoad, soft, surface } from '../src/places/siwa/plan';

/**
 * Siwa's world on its own terms (architecture 9.9): the Toyota on the real dune field, and
 * nothing parked in a road.
 */

const SIZE = { length: 5.1, width: 1.9, wheelBase: 3.0, track: 1.6 };
const DT = 1 / 60;
const terrain = (aired = false): Terrain => ({ ...terrainOf({ ground, onRoad, surface }), soft, aired: () => aired });
const open = (): CollisionWorld => new CollisionWorld({ x0: -300, x1: 300, z0: -300, z1: 300 });
const pad = DUNES.options.pad!;

/** Foot down, steering for the pad, for `seconds`; how near it got, how high, and the car. */
function drive(from: { x: number; z: number }, speed: number, seconds: number, t = terrain()): { car: CarPhysics; near: number; top: number } {
  const car = new CarPhysics(SIZE, open(), t);
  const yaw = Math.atan2(pad.x - from.x, pad.z - from.z);
  car.place(from.x, from.z, yaw);
  car.vx = Math.sin(yaw) * speed;
  car.vz = Math.cos(yaw) * speed;
  let near = Infinity;
  let top = 0;
  for (let i = 0; i < seconds / DT; i++) {
    let d = Math.atan2(pad.x - car.x, pad.z - car.z) - car.yaw;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    car.step(DT, { throttle: 1, steer: Math.max(-1, Math.min(1, d * 2)), handbrake: false });
    near = Math.min(near, Math.hypot(car.x - pad.x, car.z - pad.z));
    top = Math.max(top, car.y);
    if (near < pad.r - 1) break;
  }
  return { car, near, top };
}

describe('the Toyota on the big dune', () => {
  it('drives up the wind side of the big dune from 7 m/s and reaches the pad', () => {
    // From the flat west of the big dune, straight up its 12 degree back.
    const r = drive({ x: -84, z: 178 }, 7, 30);
    expect(r.near).toBeLessThan(pad.r);
    expect(r.top).toBeGreaterThan(pad.y - 1);
    expect(onDunes(-60, 178)).toBe(true);
  });

  it('at 3 m/s into the slip face it does not get up, rolls back and rests upright within 10 s', () => {
    const from = { x: pad.x + 55, z: pad.z };
    expect(ground(from.x, from.z)).toBeLessThan(0.5);
    const car = new CarPhysics(SIZE, open(), terrain());
    const yaw = Math.atan2(pad.x - from.x, pad.z - from.z);
    // The foot of the slip face, east of the pad.
    let foot = 0;
    for (let d = 55; d > 0; d -= 0.5) if (ground(pad.x + d, pad.z) > 0.6) { foot = d + 3; break; }
    car.place(pad.x + foot, pad.z, yaw);
    car.vx = Math.sin(yaw) * 3;
    car.vz = Math.cos(yaw) * 3;
    let top = 0;
    let back = 0;
    for (let i = 0; i < 4 / DT; i++) { car.step(DT, { throttle: 1, steer: 0, handbrake: false }); top = Math.max(top, car.y); back = Math.min(back, car.speed); }
    for (let i = 0; i < 6 / DT; i++) { car.step(DT, { throttle: 0, steer: 0, handbrake: false }); back = Math.min(back, car.speed); }
    expect(top).toBeLessThan(pad.y - 10);
    expect(back).toBeLessThan(-0.2);
    expect(back).toBeGreaterThan(-ROLL_BACK - 0.6);
    expect(Math.abs(car.speed)).toBeLessThan(0.1);
    // Upright: on its wheels, leaning no more than the sand under it (the foot of the face is a little cross-sloped).
    expect(Math.abs(car.groundRoll)).toBeLessThan(0.2);
    expect(Math.abs(car.groundPitch)).toBeLessThan(0.3);
    expect([car.x, car.y, car.z, car.yaw].every(Number.isFinite)).toBe(true);
  });

  it('soft tyres climb the wind side faster than hard ones from a standstill', () => {
    const at = (aired: boolean): number => {
      const car = new CarPhysics(SIZE, open(), terrain(aired));
      car.place(-40, 178, Math.PI / 2);
      for (let i = 0; i < 6 / DT; i++) car.step(DT, { throttle: 1, steer: 0, handbrake: false });
      return car.x;
    };
    expect(at(true)).toBeGreaterThanOrEqual(at(false));
  });
});

describe('vehicles at rest', () => {
  const FOOT: Record<string, [number, number]> = { tuktuk: [2.7, 1.35], cruiser: [5.2, 1.95], microbus: [5.0, 1.95], bike: [1.8, 0.6] };
  const corners = (x: number, z: number, yaw: number, len: number, wid: number): [number, number][] => {
    const fx = Math.sin(yaw);
    const fz = Math.cos(yaw);
    return [[1, 1], [1, -1], [-1, 1], [-1, -1]].map(([a, b]) => [x + fx * a * len / 2 + fz * b * wid / 2, z + fz * a * len / 2 - fx * b * wid / 2]);
  };
  const inRoad = (x: number, z: number): boolean => ROAD_RECTS.some((r) => x > r.x0 && x < r.x1 && z > r.z0 && z < r.z1);

  it('no parked vehicle, nor the Toyota or the bicycle, touches a road rectangle', () => {
    const all = [
      ...PARKED.map((q) => ({ ...q, foot: FOOT[q.kind] })),
      { id: 'toyota-day', ...PLAYER_CAR.day, foot: FOOT.cruiser },
      { id: 'toyota-night', ...PLAYER_CAR.night, foot: FOOT.cruiser },
      { id: 'bike', ...BIKE.at, foot: FOOT.bike },
    ];
    for (const v of all) {
      expect(v.foot, v.id).toBeTruthy();
      for (const [x, z] of corners(v.x, v.z, v.yaw, v.foot[0], v.foot[1])) expect(inRoad(x, z), `${v.id} corner ${x.toFixed(1)},${z.toFixed(1)}`).toBe(false);
    }
  });
});
