import { BoxGeometry, MeshStandardMaterial, Object3D, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { boat, buoy, hullPoint, LIVERIES } from '../src/open/boats';
import { restOnGround } from '../src/open/rest';
import { seatPose, standFor } from '../src/open/seat-pose';
import { BIKE_RACK, HARBOR_CROWD, HARBOR_DRIVE, HARBOR_OPEN, HARBOR_SKY, HARBOR_TOUR, HARBOR_TRAFFIC, HARBOR_WATCH, harborBeat, ON_THE_COAST, ON_THE_ROAD } from '../src/places/harbor-open';
import type { Actor } from '../src/places/place';
import { groundAt, onRoad, PARKED, ROADS, TOWN } from '../src/places/town-plan';
import { HOURS } from '../src/places/town-sky-dome';
import { lampLit, LAMPS, loadLamps, setLamp, unloadLamps } from '../src/places/town-sky-lamps';
import { BEATS } from '../src/play/beats';
import { kick, roll, type Ball, type Pitch } from '../src/stories/shared/ball';
import { keep, nearestSpot } from '../src/stories/shared/camera';
import { rawKeys } from '../src/stories/shared/keys';
import { aside, back, crowdGivesWay, goneWhenUnseen, hideFar, isGone, Props, solid, yawTo } from '../src/stories/shared/kit';
import { seatPose as harborSeat } from '../src/stories/do-sit';
import { seeded } from '../src/world/models';

describe('helpers that left Harbor', () => {
  it('sits a body with its feet on the ground it is given, and Harbor’s wrapper gives Harbor’s', () => {
    const seat = { x: 10, y: 3.45, z: -4, yaw: Math.PI / 2, kind: 'bench' as const };
    const pose = seatPose(seat, 'clip', 0.8, (x, z) => 3 + (x - 10) * 0.1 + z * 0);
    // Facing +X: feet ahead of the hips, a hip's width apart, each on the slope under it.
    expect(pose.feet!.L.x).toBeGreaterThan(pose.hip.x + 0.4);
    expect(Math.abs(pose.feet!.L.z - pose.feet!.R.z)).toBeCloseTo(0.24);
    expect(pose.feet!.L.y).toBeCloseTo(3 + (pose.feet!.L.x - 10) * 0.1 + 0.085);
    expect(pose.hip.x).toBeLessThan(seat.x);
    expect([pose.clip, pose.fade, pose.yaw]).toEqual(['clip', 0.8, Math.PI / 2]);
    expect(standFor(seat)).toEqual({ x: 10.5, z: expect.closeTo(-4, 9), yaw: Math.PI / 2 });
    const town = { x: -22, y: 0.57, z: 22, yaw: 0, kind: 'bench' as const };
    const a = harborSeat(town, 'c');
    const b = seatPose(town, 'c', 1.1, groundAt);
    expect([a.hip.toArray(), a.feet!.L.toArray(), a.feet!.R.toArray(), a.fade]).toEqual([b.hip.toArray(), b.feet!.L.toArray(), b.feet!.R.toArray(), 1.1]);
  });

  it('rests a car on the ground it is given, pitched and rolled to it', () => {
    const o = new Object3D();
    // Rising to the north-east: 10% along z, 5% along x.
    restOnGround(o, 4, 6, 0, 2.6, 1.5, (x, z) => z * 0.1 + x * 0.05);
    expect(o.position.y).toBeCloseTo(0.8);
    const nose = new Vector3(0, 0, 1.3).applyQuaternion(o.quaternion);
    const left = new Vector3(0.75, 0, 0).applyQuaternion(o.quaternion);
    expect(nose.y).toBeCloseTo(0.13, 2);
    expect(left.y).toBeCloseTo(0.0375, 2);
  });

  it('makes a boat anyone can moor: a closed, coloured hull, keel under the waterline, stem to +Z', () => {
    for (const s of [0, 0.3, 0.7, 1]) for (const u of [0, 0.5, 1]) {
      const [x, y, z] = hullPoint(6, s, u);
      expect(x).toBeGreaterThanOrEqual(0);
      expect(Number.isFinite(x + y + z)).toBe(true);
    }
    expect(hullPoint(6, 0.5, 1)[1]).toBeLessThan(-0.3);
    expect(hullPoint(6, 0.5, 0)[1]).toBeGreaterThan(0.6);
    expect(hullPoint(6, 1, 0)[2]).toBeGreaterThan(3);
    for (const kind of ['fishing', 'open'] as const) {
      const g = boat(6, LIVERIES[1], kind, seeded(3));
      const p = g.attributes.position;
      expect(p.count).toBeGreaterThan(900);
      expect(g.attributes.color.count).toBe(p.count);
      expect(g.attributes.normal.count).toBe(p.count);
      g.computeBoundingBox();
      expect(g.boundingBox!.max.z - g.boundingBox!.min.z).toBeGreaterThan(5.9);
      expect(g.boundingBox!.max.z - g.boundingBox!.min.z).toBeLessThan(7);
      expect(Math.abs(g.boundingBox!.max.x + g.boundingBox!.min.x)).toBeLessThan(0.4);
      for (let i = 0; i < p.count; i++) if (!Number.isFinite(p.getX(i) + p.getY(i) + p.getZ(i))) throw new Error('a boat vertex is not a number');
    }
    // Same seed, same boat.
    expect(Array.from(boat(5, LIVERIES[0], 'fishing', seeded(9)).attributes.color.array)).toEqual(Array.from(boat(5, LIVERIES[0], 'fishing', seeded(9)).attributes.color.array));
    expect(buoy(0xff0000).attributes.color.getX(0)).toBeCloseTo(1);
  });
});

describe('the lamps of one place at a time', () => {
  it('are loaded for a place, can be turned down one by one, and are gone when it is unloaded', () => {
    const lamps = [{ at: new Vector3(4, 5, 4), color: 0xffaa66, power: 30, reach: 14 }, { at: new Vector3(40, 5, 4), color: 0xffffff, power: 20, reach: 12 }];
    const g = loadLamps(lamps, { x0: 0, x1: 64, z0: 0, z1: 32 });
    expect([g.w, g.h]).toEqual([16, 8]);
    const data = LAMPS.uLampData.value!;
    const cells = LAMPS.uLampCells.value!;
    expect(LAMPS.uLampCount.value).toBe(2);
    const before = (data.image.data as Float32Array)[8];
    setLamp({ x: 4, z: 4 }, 0.25);
    expect((data.image.data as Float32Array)[8]).toBeCloseTo(before * 0.25);
    let freed = 0;
    data.addEventListener('dispose', () => freed++);
    cells.addEventListener('dispose', () => freed++);
    LAMPS.uLampOn.value = 1.3;
    unloadLamps();
    expect(freed).toBe(2);
    expect([LAMPS.uLampData.value, LAMPS.uLampCells.value, LAMPS.uLampOn.value, LAMPS.uLampWet.value, LAMPS.uLampCount.value]).toEqual([null, null, 0, 0, 1]);
    // Nothing to turn down any more, and nothing thrown.
    setLamp({ x: 4, z: 4 }, 1);
    unloadLamps();
  });

  it('tell a lamp-lit material from a plain one that carries the same key of its own', () => {
    const plain = new MeshStandardMaterial();
    const lit = new MeshStandardMaterial();
    for (const m of [plain, lit]) m.customProgramCacheKey = () => 'wet|3';
    lampLit(lit);
    expect(plain.customProgramCacheKey()).toBe('wet|3');
    expect(lit.customProgramCacheKey()).toBe('wet|3|lamp');
    // Marked once, however often it is asked.
    lampLit(lit);
    expect(lit.customProgramCacheKey()).toBe('wet|3|lamp');
    // A clone that was handed the hook but lost the define (as three's clone() does) is marked, not wrapped again.
    const base = new MeshStandardMaterial();
    lampLit(base);
    const clone = base.clone();
    clone.onBeforeCompile = base.onBeforeCompile;
    expect(clone.defines!.TOWN_LAMPS).toBeUndefined();
    lampLit(clone);
    expect(clone.onBeforeCompile).toBe(base.onBeforeCompile);
    expect(clone.defines!.TOWN_LAMPS).toBe('');
    expect(clone.customProgramCacheKey()).toBe(base.customProgramCacheKey());
    const shader = { uniforms: {}, fragmentShader: '#include <common>\nvoid main() {}' };
    clone.onBeforeCompile(shader as never, null as never);
    expect(shader.fragmentShader.match(/uniform sampler2D uLampCells/g)).toHaveLength(1);
    // One without a key of its own keeps getting one from its shader changes, as before.
    const other = new MeshStandardMaterial();
    lampLit(other);
    expect(typeof other.customProgramCacheKey()).toBe('string');
    expect(other.defines!.TOWN_LAMPS).toBe('');
  });
});

describe('Harbor as the engine is told about it', () => {
  it('keeps the numbers Harbor always had', () => {
    expect(HARBOR_TRAFFIC.byBeat).toEqual({
      afternoon: { cars: 6, ring: 2, seed: 7, lights: false }, evening: { cars: 3, ring: 2, seed: 19, lights: true }, late: { cars: 1, ring: 2, seed: 23, lights: true },
    });
    expect([ON_THE_ROAD, ON_THE_COAST]).toEqual([{ golden: 6, night: 3, late: 1 }, 2]);
    expect(HARBOR_TRAFFIC.parked).toEqual(PARKED.slice(1));
    expect(HARBOR_TRAFFIC.graph.ring).toEqual(['coast', 'quay']);
    expect(HARBOR_TRAFFIC.graph.nodes.filter((n) => n.lights).map((n) => n.id)).toEqual(['quay-west', 'quay-east']);
    expect(HARBOR_TRAFFIC.player).toBe('noor');
    expect(HARBOR_SKY.looks).toBe(HOURS);
    expect(HARBOR_SKY.lamplight).toEqual({ golden: { on: 0, wet: 0 }, night: { on: 1.35, wet: 0.45 }, late: { on: 1.3, wet: 0.7 } });
    expect(HARBOR_SKY.glow).toEqual({ golden: 0, night: 1, late: 0.85 });
    expect(HARBOR_SKY.area).toEqual({ x0: TOWN.x0 - 10, x1: TOWN.x1 + 10, z0: TOWN.z0 - 10, z1: TOWN.z1 + 40 });
    expect(HARBOR_SKY.eye).toEqual([0, 24, 30]);
    expect(HARBOR_SKY.shadowReach).toBeUndefined();
    expect(BIKE_RACK).toEqual({ x: -31.5, z: -1.3, yaw: -Math.PI / 2 });
    expect([HARBOR_DRIVE.car.id, HARBOR_DRIVE.car.kind, HARBOR_DRIVE.car.colour, HARBOR_DRIVE.bike.id]).toEqual(['noor-car', 'old', 0x3b6a78, 'noor-bike']);
    expect(HARBOR_DRIVE.car.ground).toBe(groundAt);
    expect(HARBOR_DRIVE.car.pier).toHaveLength(2);
    expect(HARBOR_WATCH.junctions.filter((j) => j.lights)).toHaveLength(2);
    expect([HARBOR_WATCH.inTown(0, 0), HARBOR_WATCH.inTown(150, 0), HARBOR_WATCH.inTown(0, 62.5)]).toEqual([true, false, false]);
  });

  it('goes by the hour for the tables keyed by stretch, whatever beat asks', () => {
    for (const b of BEATS.filter((x) => x.place === 'town')) expect(harborBeat(b).id).toBe(b.id);
    expect(harborBeat({ id: 'bedroom', place: 'bedroom' }).id).toBe('afternoon');
    expect(harborBeat({ id: 'street', place: 'street', hour: 'night' })).toEqual({ id: 'evening', place: 'street', hour: 'night' });
  });

  it('offers the open descriptor every open place has', () => {
    expect(HARBOR_OPEN.ground).toBe(groundAt);
    expect(HARBOR_OPEN.onRoad).toBe(onRoad);
    expect(HARBOR_OPEN.roads).toBe(ROADS);
    expect(HARBOR_OPEN.parked).toBe(PARKED);
    expect(HARBOR_OPEN.map.name).toBe('Map of Harbor');
    expect(HARBOR_OPEN.crowd).toBe(HARBOR_CROWD);
    expect(HARBOR_CROWD.census()).toEqual([]);
    expect(HARBOR_CROWD.peopleNear(0, 0, 50)).toEqual([]);
    // The tour the tools always took: thirteen landmarks, the zebra, West Street and the stalls.
    expect(HARBOR_TOUR.map((v) => v.id)).toEqual(['home', 'bookshop', 'bakery', 'fountain', 'piano', 'bandstand', 'pond', 'pierFoot', 'pierHead', 'harborStreet', 'lighthouse', 'fuel', 'orchard', 'zebra', 'westStreet', 'stalls']);
    expect(HARBOR_OPEN.tour).toBe(HARBOR_TOUR);
    expect(HARBOR_TOUR.every((v) => Number.isFinite(v.x + v.z + v.yaw))).toBe(true);
  });
});

describe('what every place’s stories share', () => {
  const body = (x: number, z: number, yaw = 0): Actor => {
    const object = new Object3D();
    object.position.set(x, 0, z);
    const a = { person: { object, position: object.position, yaw, speed: 1.2, seat: null }, walker: { others: [] as unknown[], world: { isFree: () => true } } };
    return a as unknown as Actor;
  };

  it('steps round whoever stands in the way, but never out into the place’s road', () => {
    const a = body(0, 0);
    const other = body(0.1, 3);
    (a.walker.others as unknown[]).push(other);
    const free = aside(a, { x: 0, z: 8 }, () => false)!;
    expect(Math.abs(free.x - 0.1)).toBeCloseTo(0.95);
    expect(free.z).toBeCloseTo(3);
    // Road on both sides of them: no way round, so the caller walks on and waits.
    expect(aside(a, { x: 0, z: 8 }, (x) => Math.abs(x) > 0.5)).toBeNull();
    // Already on the road: then the road is fine.
    expect(aside(a, { x: 0, z: 8 }, () => true)).not.toBeNull();
    expect(aside(a, { x: 0, z: 0.5 }, () => false)).toBeNull();
    expect(yawTo({ x: 0, z: 0 }, { x: 1, z: 0 })).toBeCloseTo(Math.PI / 2);
  });

  it('tells the given crowd where a story’s people are, and takes them out of the way when they are gone or seated', () => {
    const people = [body(3, 4, Math.PI / 2), body(8, 8)];
    let source: (() => readonly { x: number; z: number; vx: number; vz: number }[]) | null = null;
    crowdGivesWay(people, { avoid: (s) => { source = s; } });
    expect(source!().map((m) => [m.x, m.z])).toEqual([[3, 4], [8, 8]]);
    expect(source!()[0].vx).toBeCloseTo(1.2);
    people[1].person.object.visible = false;
    expect(source!()[1].x).toBe(1e6);
    const player = body(0, 0);
    const stop = solid(player, people);
    expect(player.walker.others).toHaveLength(2);
    stop();
    expect(player.walker.others).toHaveLength(0);
  });

  it('lets somebody go in at a door once nobody is looking, and brings them back for a reset', () => {
    const camera = new Object3D();
    camera.lookAt(0, 0, -1);
    const near = body(0, -5);
    const behind = body(0, 5);
    expect(goneWhenUnseen(camera, near)).toBe(false);
    expect(goneWhenUnseen(camera, behind)).toBe(true);
    expect([isGone(near), isGone(behind), behind.person.object.visible]).toEqual([false, true, false]);
    hideFar(camera.position, [near, behind], 70);
    expect([near.person.object.visible, behind.person.object.visible]).toEqual([true, false]);
    back(behind);
    hideFar(camera.position, [near, behind], 70);
    expect(behind.person.object.visible).toBe(true);
  });

  it('builds a small prop as one mesh in its own place’s two materials', () => {
    const a = new Props();
    const b = new Props();
    const mesh = a.solid([a.part(new BoxGeometry(1, 1, 1), 0xff0000, 0, 0.5, 0), a.part(new BoxGeometry(0.2, 0.2, 0.2), 0x0000ff, 0, 1.1, 0)]);
    expect(mesh.material).toBe(a.plain);
    expect(a.plain).not.toBe(b.plain);
    expect(mesh.geometry.attributes.color.count).toBe(mesh.geometry.attributes.position.count);
    expect(mesh.geometry.attributes.color.getX(0)).toBeCloseTo(1);
    mesh.geometry.computeBoundingBox();
    expect(mesh.geometry.boundingBox!.max.y).toBeCloseTo(1.2);
    expect(a.solid([a.part(new BoxGeometry(1, 1, 1), 0xffffff)], true).material).toBe(a.glow);
    let freed = 0;
    a.plain.addEventListener('dispose', () => freed++);
    a.glow.addEventListener('dispose', () => freed++);
    a.dispose();
    expect(freed).toBe(2);
  });

  it('rolls a ball on any pitch: inside its edges, round its water, with a goal or with none', () => {
    const beach: Pitch = { area: { x0: 0, x1: 30, z0: 0, z1: 20 }, goal: null, ponds: [{ x: 15, z: 10, r: 2 }] };
    const b: Ball = { x: 5, y: 0.11, z: 10, vx: 9, vy: 0, vz: 0, spinX: 0, spinZ: 0 };
    let nearest = Infinity;
    for (let i = 0; i < 600; i++) {
      roll(b, 1 / 120, 0, beach);
      nearest = Math.min(nearest, Math.hypot(b.x - 15, b.z - 10));
      expect(b.x >= 0 && b.x <= 30 && b.z >= 0 && b.z <= 20).toBe(true);
    }
    expect(nearest).toBeGreaterThanOrEqual(2.3 - 1e-9);
    expect(Math.hypot(b.vx, b.vz)).toBeLessThan(9);
    // No goal: the kick goes where the kicker faces. With one roughly ahead, it is pulled toward it.
    const free = kick({ x: 5, z: 5 }, 0.4, 3, null);
    expect(Math.atan2(free.vx, free.vz)).toBeCloseTo(0.4);
    const aimed = kick({ x: 5, z: 5 }, 0.4, 3, { x: 5, z: 15, half: 2.5, depth: 1.4, bar: 2 });
    expect(Math.atan2(aimed.vx, aimed.vz)).toBeCloseTo(0.1);
    const goal: Pitch = { area: beach.area, goal: { x: 15, z: 18, half: 2.5, depth: 1.4, bar: 2 }, ponds: [] };
    const shot: Ball = { x: 15, y: 0.5, z: 12, vx: 0, vy: 1, vz: 12, spinX: 0, spinZ: 0 };
    let hit: string | null = null;
    for (let i = 0; i < 240 && hit !== 'net'; i++) hit = roll(shot, 1 / 120, 0, goal) ?? hit;
    expect(hit).toBe('net');
  });

  it('finds the picture spot one stands in, and keeps only the newest pictures', () => {
    const spots = [{ id: 'reef', x: 0, z: 0, r: 5, yaw: 0 }, { id: 'pier', x: 6, z: 0, r: 5, yaw: 0 }];
    expect(nearestSpot(spots, 4, 0)!.id).toBe('pier');
    expect(nearestSpot(spots, 1, 0)!.id).toBe('reef');
    expect(nearestSpot(spots, 30, 0)).toBeNull();
    const list: string[] = [];
    for (let i = 0; i < 5; i++) keep(list, `p${i}`, 3);
    expect(list).toEqual(['p2', 'p3', 'p4']);
  });

  it('listens to the keyboard for one place and stops when the place goes', () => {
    const handlers = new Map<string, (e: unknown) => void>();
    const target = { addEventListener: (n: string, f: (e: unknown) => void) => { handlers.set(n, f); }, removeEventListener: (n: string, f: (e: unknown) => void) => { if (handlers.get(n) === f) handlers.delete(n); } };
    const keys = rawKeys(target as unknown as Window);
    expect([...handlers.keys()].sort()).toEqual(['blur', 'keydown', 'keyup', 'wheel']);
    handlers.get('keydown')!({ code: 'Space', repeat: false });
    expect([keys.held('KeyE'), keys.pressed('KeyE'), keys.pressed('KeyE')]).toEqual([true, true, false]);
    handlers.get('keyup')!({ code: 'Space' });
    expect([keys.held('KeyE'), keys.released('KeyE')]).toEqual([false, true]);
    handlers.get('wheel')!({ deltaY: 120 });
    expect([keys.wheel(), keys.wheel()]).toEqual([1, 0]);
    // Two places' keys never share anything.
    const second = rawKeys(null);
    expect(second.held('KeyE')).toBe(false);
    keys.dispose();
    expect(handlers.size).toBe(0);
  });
});
