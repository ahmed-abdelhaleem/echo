import { Group, Matrix4, Scene, Vector3, type Mesh, type Object3D } from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import type { CarKind, CarModel } from '../src/drive/car-model';
import type { TrafficPlan } from '../src/drive/traffic';
import type { TownBuild } from '../src/places/town-build';
import { CollisionWorld } from '../src/world/collision';

// The plate sheet is painted on a canvas; nothing here looks at it.
beforeAll(() => {
  const ctx: unknown = new Proxy({}, { get: () => () => ({ width: 10 }), set: () => true });
  (globalThis as { document?: unknown }).document ??= { createElement: () => ({ getContext: () => ctx, width: 0, height: 0, style: {} }) };
});

const load = async (): Promise<typeof import('../src/drive/car-model')> => import('../src/drive/car-model');

function measure(o: Object3D): { tris: number; min: Vector3; max: Vector3; finite: boolean } {
  o.updateMatrixWorld(true);
  const min = new Vector3(Infinity, Infinity, Infinity);
  const max = new Vector3(-Infinity, -Infinity, -Infinity);
  const v = new Vector3();
  let tris = 0;
  let finite = true;
  o.traverse((x) => {
    const m = x as Mesh;
    if (!m.isMesh || m.name === 'contact' || !m.visible) return;
    const p = m.geometry.attributes.position;
    tris += (m.geometry.index ? m.geometry.index.count : p.count) / 3;
    // The soft shadow under the car and the headlamp beam lie outside the body.
    if (m.geometry.type === 'PlaneGeometry' || p.count < 40) return;
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).applyMatrix4(m.matrixWorld);
      if (!Number.isFinite(v.x + v.y + v.z)) finite = false;
      min.min(v);
      max.max(v);
    }
  });
  return { tris, min, max, finite };
}

describe('the tuk-tuk', () => {
  it('is built whole at every level of detail: three wheels, the size of the real thing, cheap', async () => {
    const { carModel, TRAFFIC_KINDS } = await load();
    expect(TRAFFIC_KINDS).not.toContain('tuktuk');
    const counts: number[] = [];
    for (const o of [{ simple: false }, { simple: true }, { simple: true, far: true }]) {
      const m = carModel(0xc8321e, 4, { ...o, kind: 'tuktuk' });
      const s = measure(m.object);
      expect(m.kind).toBe('tuktuk');
      expect(s.finite).toBe(true);
      expect(m.length).toBeGreaterThan(2.5);
      expect(m.length).toBeLessThan(3.0);
      expect(m.width).toBeLessThan(1.45);
      expect(s.max.y).toBeGreaterThan(1.75);
      expect(s.max.y).toBeLessThan(2.0);
      expect(s.min.y).toBeGreaterThan(-0.02);
      expect(s.min.y).toBeLessThan(0.05);
      expect(s.max.x - s.min.x).toBeLessThan(m.width + 0.2);
      counts.push(s.tris);
      // One wheel in front on the middle line, two behind: three pivots when they turn.
      let pivots = 0;
      for (const c of m.object.children) if (c.type === 'Group' && c.children.length === 1 && (c.children[0] as Mesh).isMesh) pivots++;
      expect(pivots).toBe(o.far ? 0 : 3);
      m.roll(0.5, 0.3);
      m.lights(true);
      m.brake(true);
      m.indicate(false, true);
      m.lean(0.02, 0.01, 0.01);
      m.door('driver', 1);
      expect(Number.isFinite(m.wheelTurn)).toBe(true);
    }
    expect(counts[2]).toBeLessThan(1400);
    expect(counts[1]).toBeLessThan(20000);
  });

  it('seats the driver on the middle line with feet ahead and a grip on each side of the bar', async () => {
    const { carModel } = await load();
    const m = carModel(0x2a5aa8, 1, { simple: false, kind: 'tuktuk' });
    m.object.position.set(10, 0, -4);
    m.object.updateMatrixWorld(true);
    expect(m.seats.driver.x).toBe(0);
    for (const f of [m.feet.driver.L, m.feet.driver.R]) { expect(f.z).toBeGreaterThan(m.seats.driver.z + 0.4); expect(f.y).toBeLessThan(m.seats.driver.y - 0.2); }
    const hip = m.toWorld(m.seats.driver, new Vector3());
    const at = (x: Matrix4): Vector3 => new Vector3().setFromMatrixPosition(x);
    const left = at(m.rim(0.3, 0, new Matrix4()));
    const right = at(m.rim(Math.PI - 0.3, 0, new Matrix4()));
    // The left grip is on the driver's left (+X), both within an arm's reach of the shoulders.
    expect(left.x).toBeGreaterThan(right.x + 0.45);
    for (const g of [left, right]) expect(g.distanceTo(hip.clone().add(new Vector3(0, 0.5, 0)))).toBeLessThan(0.7);
    for (const side of ['driver', 'passenger'] as const) {
      const h = at(m.handle(side, false, new Matrix4()));
      expect(Number.isFinite(h.x + h.y + h.z)).toBe(true);
      expect(Math.abs(h.x - 10)).toBeLessThan(m.width / 2 + 0.05);
    }
  });
});

describe('the pick-up and the microbus', () => {
  it('are built whole at every level of detail, the size of the real things', async () => {
    const { carModel } = await load();
    const real: Record<'cruiser' | 'microbus', { length: [number, number]; roof: [number, number]; wheelBase: [number, number] }> = {
      cruiser: { length: [4.9, 5.3], roof: [1.85, 2.05], wheelBase: [2.9, 3.3] },
      microbus: { length: [4.5, 5.0], roof: [1.9, 2.15], wheelBase: [2.5, 3.0] },
    };
    for (const kind of ['cruiser', 'microbus'] as const) {
      const detailed = carModel(0xe9e6dc, 5, { simple: false, kind });
      const simple = carModel(0xe9e6dc, 5, { simple: true, kind });
      const far = carModel(0xe9e6dc, 5, { simple: true, kind, far: true });
      for (const m of [detailed, simple, far]) {
        const s = measure(m.object);
        expect(s.finite, kind).toBe(true);
        expect(m.kind).toBe(kind);
        expect(m.length).toBeGreaterThan(real[kind].length[0]);
        expect(m.length).toBeLessThan(real[kind].length[1]);
        expect(m.wheelBase).toBeGreaterThan(real[kind].wheelBase[0]);
        expect(m.wheelBase).toBeLessThan(real[kind].wheelBase[1]);
        expect(s.max.y).toBeGreaterThan(real[kind].roof[0]);
        expect(s.max.y).toBeLessThan(real[kind].roof[1]);
        // Wheels on the ground, nothing under it, nothing wider than its mirrors.
        expect(s.min.y).toBeGreaterThan(-0.02);
        expect(s.min.y).toBeLessThan(0.05);
        expect(s.max.x - s.min.x).toBeLessThan(m.width + 0.45);
        expect(Math.abs(s.max.z - s.min.z - m.length)).toBeLessThan(0.25);
      }
      // Cheap from afar, and no dearer close up than Noor's own car.
      expect(measure(far.object).tris).toBeLessThan(1400);
      expect(measure(simple.object).tris).toBeLessThan(20000);
      expect(measure(detailed.object).tris).toBeLessThan(measure(carModel(0x3b6a78, 3, { simple: false, kind: 'old' }).object).tris * 1.25);
    }
  });

  it('a city bus is the size of one, near and far, and cheap enough for traffic', async () => {
    const { carModel } = await load();
    for (const far of [false, true]) {
      const m = carModel(0xc8102e, 2, { simple: true, kind: 'bus', far });
      const s = measure(m.object);
      expect(s.finite).toBe(true);
      expect(m.kind).toBe('bus');
      expect(m.length).toBeGreaterThan(11.6);
      expect(m.length).toBeLessThan(12.4);
      expect(m.wheelBase).toBeGreaterThan(5.5);
      expect(m.wheelBase).toBeLessThan(6.5);
      expect(s.max.y).toBeGreaterThan(2.85);
      expect(s.max.y).toBeLessThan(3.25);
      expect(s.min.y).toBeGreaterThan(-0.02);
      expect(s.max.x - s.min.x).toBeLessThan(m.width + 0.45);
      expect(Math.abs(s.max.z - s.min.z - m.length)).toBeLessThan(0.3);
      expect(s.tris).toBeLessThan(far ? 1400 : 20000);
    }
  });

  it('seat the driver inside the cab, feet on the floor ahead, hands able to reach the wheel', async () => {
    const { carModel } = await load();
    for (const kind of ['cruiser', 'microbus'] as const) {
      const m = carModel(0xffffff, 1, { simple: false, kind });
      const s = measure(m.object);
      const { driver, passenger } = m.seats;
      expect(driver.x).toBeGreaterThan(0.2);
      expect(passenger.x).toBeCloseTo(-driver.x);
      expect(driver.x).toBeLessThan(m.width / 2 - 0.3);
      // Head room: a seated torso and head is about 0.95 m above the hips.
      expect(s.max.y - driver.y).toBeGreaterThan(1.0);
      for (const f of [m.feet.driver.L, m.feet.driver.R]) {
        expect(f.z).toBeGreaterThan(driver.z + 0.5);
        expect(f.z).toBeLessThan(driver.z + 0.9);
        expect(f.y).toBeLessThan(driver.y - 0.05);
      }
      m.door('driver', 1);
      m.roll(1, 0.3);
      m.lights(true);
      m.brake(true);
      m.indicate(true, false);
      m.lean(0.02, 0.01, 0.01);
      expect(Number.isFinite(m.wheelTurn)).toBe(true);
    }
  });

  it('give the pick-up an open bed: the top of the body behind the cab is lower than its sides', async () => {
    const { carModel } = await load();
    // The detailed one, whose floor has its ribbed liner to measure.
    const m = carModel(0xffffff, 1, { simple: false, kind: 'cruiser' });
    m.object.updateMatrixWorld(true);
    const v = new Vector3();
    let rim = 0;
    let floor = 0;
    m.object.traverse((x) => {
      const mesh = x as Mesh;
      if (!mesh.isMesh) return;
      const p = mesh.geometry.attributes.position;
      for (let i = 0; i < p.count; i++) {
        v.fromBufferAttribute(p, i).applyMatrix4(mesh.matrixWorld);
        // Behind the spare wheel, ahead of the tailgate.
        if (v.z > -1.5 || v.z < -2.33) continue;
        if (Math.abs(v.x) > m.width / 2 - 0.12) rim = Math.max(rim, v.y);
        else if (Math.abs(v.x) < 0.7) floor = Math.max(floor, v.y);
      }
    });
    expect(rim).toBeGreaterThan(1.3);
    expect(floor).toBeGreaterThan(0.9);
    expect(rim - floor).toBeGreaterThan(0.25);
  });

  it('can be built with no plate, for a place that hangs its own', async () => {
    const { carModel } = await load();
    const meshes = (m: CarModel): number => { let n = 0; m.object.traverse((x) => { if ((x as Mesh).isMesh) n++; }); return n; };
    expect(meshes(carModel(0xffffff, 1, { simple: true, kind: 'cruiser', plate: null }))).toBe(meshes(carModel(0xffffff, 1, { simple: true, kind: 'cruiser', plate: 3 })) - 1);
  });

  it('are not in the kinds Harbor’s traffic draws from', async () => {
    const { TRAFFIC_KINDS } = await load();
    expect(TRAFFIC_KINDS).toEqual(['hatch', 'estate', 'van', 'saloon', 'hatch', 'old']);
  });
});

describe('traffic for any place', () => {
  const build = (): TownBuild => ({ scene: new Scene(), fixed: new Group(), world: new CollisionWorld({ x0: -50, x1: 200, z0: -50, z1: 200 }), lamps: [], glows: [], tints: [], ticks: [] } as unknown as TownBuild);

  it('puts out the cars its plan names for the stretch, with the place’s own bodies and speeds, and none for a stretch it does not know', async () => {
    const { carModel } = await load();
    const { traffic } = await import('../src/drive/traffic');
    const { graphFrom } = await import('../src/drive/lanes');
    const { road, resetRoad } = await import('../src/drive/road-state');
    const made: string[] = [];
    const told: (() => readonly unknown[])[] = [];
    const plan: TrafficPlan = {
      graph: graphFrom({
        nodes: [{ id: 'a', x: 0, z: 0, lights: false }, { id: 'b', x: 150, z: 0, lights: false }, { id: 'c', x: 150, z: 150, lights: false }, { id: 'd', x: 0, z: 150, lights: false }],
        edges: [['n', 'a', 'b'], ['e', 'b', 'c'], ['s', 'c', 'd'], ['w', 'd', 'a']].map(([id, a, b], i) => ({ id, a, b, points: [[0, 0], [150, 0], [150, 150], [0, 150], [0, 0]].slice(i, i + 2).map(([x, z]) => ({ x, z })), top: 10 })),
        ring: ['n', 'e', 's', 'w'],
      }),
      parked: [{ id: 'p1', x: 40, z: 5.2, yaw: Math.PI / 2, kind: 'cruiser', colour: 0xffffff }],
      ground: () => 0.5,
      byBeat: { 'siwa-morning': { cars: 3, ring: 1, seed: 4, lights: false }, 'siwa-night': { cars: 1, ring: 0, seed: 9, lights: true } },
      kinds: ['microbus', 'cart', 'cruiser'],
      colours: [0xffffff, 0x224466],
      make: (kind, look) => { made.push(`${kind}:${look.far}`); return kind === 'cart' ? carModel(look.colour, look.seed, { simple: true, kind: 'van' as CarKind, plate: null, far: look.far }) : null; },
      top: { cart: 2.5 },
      crowd: { carsForPeople: (source) => { told.push(source); } },
      player: 'omar',
    };
    const c = build();
    const cars = await traffic(c, plan);
    // Every body was offered to the place first, near and far.
    expect(made.filter((m) => m.startsWith('cart')).length).toBeGreaterThanOrEqual(2);
    expect(c.world.blockers.some((b) => b.name === 'parked-car:p1')).toBe(true);
    expect(told).toHaveLength(1);

    cars.begin({ id: 'siwa-morning', place: 'siwa', hour: 'golden' });
    expect(road.traffic).toHaveLength(4);
    expect(road.lights).toBe(false);
    const camera = new Vector3(0, 2, 0);
    let cart = 0;
    for (let i = 0; i < 60 * 30; i++) {
      cars.update(1 / 60, i / 60, camera);
      cart = Math.max(cart, road.traffic[1].speed);
    }
    expect(road.now).toBeCloseTo(30 - 1 / 60);
    // The second of the fleet is the cart: it keeps to its own pace; the cars beside it do not.
    expect(cart).toBeLessThanOrEqual(2.5 + 1e-6);
    expect(Math.max(...road.traffic.map((t) => t.speed))).toBeGreaterThan(5);
    // On the place's ground, not at height 0.
    const moving = c.scene.children.filter((o) => o.type === 'Group' && o.visible);
    expect(moving.length).toBeGreaterThanOrEqual(4);
    expect(moving.every((o) => o.position.y === 0.5)).toBe(true);
    expect(told[0]()).toHaveLength(4);

    cars.begin({ id: 'siwa-night', place: 'siwa', hour: 'late' });
    expect(road.traffic).toHaveLength(1);
    expect(road.lights).toBe(true);
    expect(road.hour).toBe('late');

    // A stretch the plan does not list: an empty road, not Harbor's.
    cars.begin({ id: 'siwa-afternoon', place: 'siwa', hour: 'golden' });
    expect(road.traffic).toHaveLength(0);
    cars.update(1 / 60, 31, camera);
    cars.reset();
    resetRoad();
  });
});
