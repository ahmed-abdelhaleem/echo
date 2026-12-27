import { Scene } from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Terrain } from '../src/drive/car-physics';
import type { TownBuild } from '../src/places/town-build';
import { Timeline } from '../src/play/timeline';
import type { Vehicle } from '../src/play/vehicle';
import { CollisionWorld } from '../src/world/collision';

// The plate sheet is painted on a canvas; nothing here looks at it.
beforeAll(() => {
  const ctx: unknown = new Proxy({}, { get: () => () => ({ width: 10 }), set: () => true });
  (globalThis as { document?: unknown }).document ??= { createElement: () => ({ getContext: () => ctx, width: 0, height: 0, style: {} }) };
});

const DT = 1 / 60;
const deg = (d: number): number => (d * Math.PI) / 180;

async function car(kind: 'old' | 'cruiser', terrain: Terrain | undefined, extra: object = {}): Promise<Vehicle> {
  const { playerCar } = await import('../src/drive/car');
  const c = { scene: new Scene(), world: new CollisionWorld({ x0: -400, x1: 400, z0: -400, z1: 400 }), ticks: [], time: new Timeline() } as unknown as TownBuild;
  return playerCar(c, { x: 0, z: -20, yaw: 0 }, {
    id: 'test-car', name: 'test', colour: 0xffffff, kind, watch: null,
    ground: () => 0, onRoad: () => true, surface: () => 'stone', terrain, ...extra,
  });
}

/** A seat at the wheel without anybody: the car only needs `driver` set to take the pedal. */
function drive(v: Vehicle, seconds: number, throttle = 1): { slip: number; rough: number; soft: number; pitch: number; sand: boolean }[] {
  const out = [];
  (v as { driver: unknown }).driver = {};
  for (let i = 0; i < seconds / DT; i++) {
    v.drive(DT, { throttle, steer: 0, handbrake: false });
    v.update(DT);
    out.push({ ...v.ride!() });
  }
  return out;
}

describe('how a ride feels', () => {
  it('is all quiet on a road, with no diesel and no sand camera: Harbor as it was', async () => {
    const v = await car('old', undefined);
    const felt = drive(v, 6);
    expect(v.ride!().diesel).toBe(false);
    for (const f of felt) expect(f).toEqual({ diesel: false, slip: 0, rough: 0, soft: 0, pitch: 0, sand: false });
  });

  it('on sand: a diesel, a hiss that grows when the wheels spin at a face, jolts over a crest, the sand camera', async () => {
    // Flat sand, a 32 degree face 2.5 m high from z = 0, flat again on top.
    const dune: Terrain = { height: (_x, z) => Math.min(Math.max(z, 0) * Math.tan(deg(32)), 2.5), rough: () => true, soft: () => 1 };
    const v = await car('cruiser', dune);
    expect(v.ride!().diesel).toBe(true);
    const felt = drive(v, 8);
    expect(felt.every((f) => f.sand && f.soft === 1)).toBe(true);
    const rolling = felt[60];
    expect(rolling.slip).toBeGreaterThan(0.05);
    expect(rolling.slip).toBeLessThan(0.4);
    // Up the face on whatever speed it brought: the wheels spin.
    expect(Math.max(...felt.map((f) => f.slip))).toBeGreaterThan(0.6);
    expect(Math.max(...felt.map((f) => f.pitch))).toBeGreaterThan(deg(20));
    // Something jolts hard enough, once at least, to creak the body.
    expect(Math.max(...felt.map((f) => f.rough))).toBeGreaterThan(0.6);
    for (const f of felt) for (const k of ['slip', 'rough'] as const) { expect(f[k]).toBeGreaterThanOrEqual(0); expect(f[k]).toBeLessThanOrEqual(1); }
  });

  it('follows the place or car on the sand camera: never, or always', async () => {
    const sand: Terrain = { height: () => 0, rough: () => true, soft: () => 1 };
    expect(drive(await car('cruiser', sand, { sandCamera: 'never' }), 1).some((f) => f.sand)).toBe(false);
    expect(drive(await car('old', undefined, { sandCamera: 'always' }), 1).every((f) => f.sand)).toBe(true);
  });
});
