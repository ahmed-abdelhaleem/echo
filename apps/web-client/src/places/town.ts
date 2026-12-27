import { FogExp2, Group, Scene, Vector3 } from 'three';
import { bicycle } from '../drive/bicycle';
import { playerCar } from '../drive/car';
import { honk, resetRoad } from '../drive/road-state';
import { traffic } from '../drive/traffic';
import type { Beat } from '../play/beats';
import { AFTERNOON, EVENING, LATE } from '../story/text';
import { tile } from '../render/tile';
import { actor } from '../world/build';
import { CollisionWorld } from '../world/collision';
import { BIKE_RACK, HARBOR_DRIVE, HARBOR_OPEN, HARBOR_SKY, HARBOR_TRAFFIC, harborBeat } from './harbor-open';
import type { Hotspot, Place, PlaceBuilder, Stand } from './place';
import type { TownBuild } from './town-build';
import { buildings } from './town-buildings';
import { land } from './town-land';
import { clearFronts } from './town-buildings-front';
import { clearGround } from './town-land-ground';
import { clearLife, life } from './town-life';
import { freeAllSeats, seatReserved, SEATS } from './town-seats';
import { groundAt, PARKED, PIER, PIER_HEAD, shoreDistance, SPOTS, surfaceAt, TOWN } from './town-plan';
import { sky } from './town-sky';
import { unloadLamps } from './town-sky-lamps';

/** Where each stretch of the evening starts and leads. */
const STAGE: Record<string, { spawn: Stand; view: { yaw: number; pitch: number }; exit: Pick<Hotspot, 'at' | 'stand' | 'prompt' | 'reach'>; opening: Place['opening'] }> = {
  afternoon: {
    spawn: { x: 24, z: 57.5, yaw: -2.5 }, view: { yaw: -2.5, pitch: 0.16 },
    exit: { prompt: AFTERNOON.next, at: new Vector3(SPOTS.home.x, 1.2, -2.4), stand: SPOTS.home, reach: 2 },
    opening: { from: new Vector3(58, 9, 78), to: new Vector3(46, 5, 69), target: new Vector3(18, 2.2, 40), fov: 44 },
  },
  evening: {
    spawn: { x: SPOTS.home.x, z: SPOTS.home.z + 0.3, yaw: 0 }, view: { yaw: 0.35, pitch: 0.16 },
    exit: { prompt: EVENING.next, at: new Vector3(SPOTS.harborStreet.x, 1.2, SPOTS.harborStreet.z - 0.8), stand: SPOTS.harborStreet, reach: 2.2 },
    opening: { from: new Vector3(-14, 7.5, 9), to: new Vector3(-18, 4, 8), target: new Vector3(-30, 1.6, -2), fov: 46 },
  },
  late: {
    spawn: { x: 88, z: 42.8, yaw: -Math.PI / 2 }, view: { yaw: -Math.PI / 2, pitch: 0.16 },
    exit: { prompt: LATE.next, at: new Vector3(SPOTS.lighthouse.x, groundAt(SPOTS.lighthouse.x, SPOTS.lighthouse.z) + 1.2, SPOTS.lighthouse.z + 1), stand: SPOTS.lighthouse, reach: 2.6 },
    opening: { from: new Vector3(150, 16, 98), to: new Vector3(140, 11, 90), target: new Vector3(183, 12, 66), fov: 48 },
  },
};

export const buildTown: PlaceBuilder = async ({ kit, cast, time, stage }) => {
  const scene = new Scene();
  scene.fog = new FogExp2(0xb9a892, 0.0022);
  const fixed = new Group();
  scene.add(fixed);
  const world = new CollisionWorld({ ...TOWN });
  // Nobody walks into the sea, except along the pier.
  world.limits.push((p, radius) => {
    for (const r of [PIER, PIER_HEAD]) if (p.x > r.x0 && p.x < r.x1 && p.z > r.z0 - 0.5 && p.z < r.z1) return keepOnPier(p, radius);
    let moved = false;
    for (let i = 0; i < 3; i++) {
      const d = shoreDistance(p.x, p.z) - 0.35;
      if (d >= radius) break;
      const e = 0.05;
      const gx = (shoreDistance(p.x + e, p.z) - shoreDistance(p.x - e, p.z)) / (2 * e);
      const gz = (shoreDistance(p.x, p.z + e) - shoreDistance(p.x, p.z - e)) / (2 * e);
      const l = Math.hypot(gx, gz) || 1;
      p.x += (gx / l) * (radius - d);
      p.z += (gz / l) * (radius - d);
      moved = true;
    }
    return moved;
  });
  const c: TownBuild = { kit, cast, time, stage, scene, fixed, world, lamps: [], glows: [], tints: [], ticks: [] };
  await Promise.all([land(c), buildings(c)]);
  const above = sky(c, HARBOR_SKY);
  const people = await life(c);
  const cars = await traffic(c, HARBOR_TRAFFIC);
  const bike = await bicycle(c, BIKE_RACK, HARBOR_DRIVE.bike);
  tile(fixed);
  const parked: Stand = { ...PARKED[0] };
  const car = await playerCar(c, parked, HARBOR_DRIVE.car);

  const noor = actor('noor', await cast.person('noor'), world, time);
  noor.person.ground = groundAt;
  scene.add(noor.person.object);

  const visits: Hotspot[] = (['bookshop', 'launderette'] as const).map((id) => ({
    id, prompt: id === 'bookshop' ? 'Go into Tidewater Books' : 'Go into the launderette', line: '', passage: true, enabled: true, reach: 2.3,
    at: new Vector3(SPOTS[id].x, 1.2, -2.4), stand: SPOTS[id], act: (s) => s.visit(id),
  }));
  let beat: Beat = { id: 'afternoon', place: 'town', hour: 'golden' };
  const first = STAGE.afternoon;
  let gone = false;
  const place: Place = {
    id: 'town', scene, world, playerName: 'noor', far: 700,
    look: { exposure: 1, bloom: 0.45, vignette: 0.34, saturation: 0.06, contrast: 0.11 },
    spawn: { ...first.spawn }, view: { ...first.view }, opening: first.opening,
    surface: surfaceAt,
    hotspots: visits, drops: [],
    exit: { id: 'exit', line: '', enabled: true, ...first.exit },
    actors: [noor], vehicles: [car, bike], onHorn: (at) => honk(at.x, at.z),
    open: {
      ...HARBOR_OPEN,
      settle: () => people.settle(),
      seats: () => SEATS.filter((s) => seatReserved(s.id)).map((s) => s.id),
      // What the scene sweep cannot reach: the sky's shadow map and reflection picture, the lamp
      // textures, and what the road shares between the car, the traffic and the crowd.
      dispose: () => {
        if (gone) return;
        gone = true;
        above.dispose();
        unloadLamps();
        resetRoad();
        // Harbor keeps some of its state in its modules; each has one function that puts it back.
        clearLife();
        freeAllSeats();
        clearGround();
        clearFronts();
      },
    },
    begin: (b) => {
      beat = b;
      const s = STAGE[b.id] ?? first;
      Object.assign(place.spawn, s.spawn);
      Object.assign(place.view, s.view);
      place.opening = s.opening;
      Object.assign(place.exit, s.exit);
      // After midnight the car waits by the water, on the way out to the lighthouse.
      Object.assign(parked, b.id === 'late' ? { x: 84, z: 50.45, yaw: Math.PI / 2 } : PARKED[0]);
      car.reset();
      noor.person.place(s.spawn.x, s.spawn.z, s.spawn.yaw);
      above.set(b.hour ?? 'golden');
      people.setHour(b.hour ?? 'golden');
      // The roads go by the hour, as the sky and the people do, whatever beat asks.
      cars.begin(harborBeat(b));
      for (const g of c.glows) g.material.emissiveIntensity = g[b.hour ?? 'golden'];
    },
    update: (dt, now, camera) => {
      above.update(dt, now, camera, noor.person.position);
      people.update(dt, now, camera);
      cars.update(dt, now, camera);
      for (const t of c.ticks) t(dt, now, camera);
    },
    reset: () => {
      noor.hands.reset();
      noor.walker.cancel();
      noor.person.place(place.spawn.x, place.spawn.z, place.spawn.yaw);
      people.reset();
      cars.reset();
    },
  };
  place.begin!(beat);
  return place;
};

function keepOnPier(p: { x: number; z: number }, radius: number): boolean {
  const x = p.x;
  const z = p.z;
  // The head is wider than the walkway; on land the pier's foot is open.
  const r = p.z > PIER_HEAD.z0 + radius || p.x < PIER.x0 || p.x > PIER.x1 ? PIER_HEAD : PIER;
  p.x = Math.min(Math.max(p.x, r.x0 + radius), r.x1 - radius);
  if (r === PIER_HEAD) p.z = Math.min(Math.max(p.z, r.z0 + (Math.abs(p.x + 20) < 2.5 - radius ? 0 : radius)), r.z1 - radius);
  return p.x !== x || p.z !== z;
}
