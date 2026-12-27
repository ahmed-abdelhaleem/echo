import { BatchedMesh, Group, type BufferGeometry, type Material, type Mesh, type MeshStandardMaterial, type Object3D, type Vector3 } from 'three';
import type { Mover, Stand } from '../open/types';
import type { CrowdApi } from '../places/place';
import type { TownBuild } from '../places/town-build';
import type { Beat, BeatId } from '../play/beats';
import type { Blocker } from '../world/collision';
import { carModel, type CarKind, type CarModel } from './car-model';
import type { Graph } from './lanes';
import { peopleAround, restOnGround, road } from './road-state';
import { TrafficSim, type Obstacle } from './traffic-sim';

export { honk } from './road-state';

/** Beyond this many metres from the camera a car is drawn plain; a little nearer it is detailed again. */
export const FAR = 40;
const NEAR = FAR - 4;

/** How a vehicle is to look, handed to a place's own `make`. */
export interface CarLook { colour: number; seed: number; plate: number; simple: boolean; far: boolean }

/** Everything about a place that its traffic needs. Nothing here has a default: a place states its own. */
export interface TrafficPlan {
  graph: Graph;
  /** Where cars stand at the kerb for good, solid for people and cars alike. Kind and colour go round the lists below unless given. */
  parked: readonly (Stand & { id: string; kind?: string; colour?: number })[];
  ground(x: number, z: number): number;
  /** Per stretch: cars out, ring cars besides, the sim's seed, headlights. A beat that is not here has an empty road. */
  byBeat: Partial<Record<BeatId, { cars: number; ring: number; seed: number; lights: boolean }>>;
  kinds: readonly string[];
  colours: readonly number[];
  /** A place's own bodies (tuk-tuk, donkey cart, bus, scooter); null falls back to carModel, which must then know the kind. */
  make?(kind: string, look: CarLook): CarModel | null;
  /** Top speed per kind where it is not the road's, m/s. */
  top?: Partial<Record<string, number>>;
  /** The crowd is told where the cars are, so people wait at kerbs. */
  crowd: Pick<CrowdApi, 'carsForPeople'> | null;
  /**
   * The `name` of the player's body object in the scene, which is the body's cast name
   * (`plan.playerBody ?? plan.playerName` in an open place): on foot they are let by like anybody.
   * Where other people wear the same body (a crowd, a story), the one marked
   * `userData.player` is the player: `openPlace` marks it.
   */
  player: string;
}

/** The cars of a place: begun anew with every stretch. */
export interface Traffic {
  begin(beat: Beat): void;
  update(dt: number, now: number, camera: Vector3): void;
  reset(): void;
}

/** Same look, same material: lamps cloned per car merge again once they can never change. */
function materialKey(m: Material): string {
  const s = m as MeshStandardMaterial;
  return [m.type, s.color?.getHex(), s.emissive?.getHex(), s.emissiveIntensity, s.vertexColors, s.map?.uuid, m.transparent, m.uuid.length && s.roughness].join('|');
}

/**
 * Parked cars in a few batches, one per material, near and far versions both: each car shows
 * one or the other by its distance, and the whole kerbside costs a handful of draws.
 */
function batchParked(near: CarModel[], far: CarModel[], parent: Object3D): (camera: Vector3) => void {
  type Batch = { material: Material; list: { car: number; far: boolean; g: BufferGeometry }[]; shadow: boolean };
  const groups = new Map<string, Batch>();
  const collect = (models: CarModel[], isFar: boolean): void => models.forEach((m, car) => {
    m.object.updateMatrixWorld(true);
    m.object.traverse((o) => {
      const mesh = o as Mesh;
      if (!mesh.isMesh) return;
      for (let p: Object3D | null = o; p; p = p.parent) if (!p.visible) return;
      const mat = mesh.material as Material;
      const key = materialKey(mat) + Object.keys(mesh.geometry.attributes).sort().join();
      let g = groups.get(key);
      if (!g) groups.set(key, g = { material: mat, list: [], shadow: mesh.castShadow });
      g.list.push({ car, far: isFar, g: (mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone()).applyMatrix4(mesh.matrixWorld) });
    });
  });
  collect(near, false);
  collect(far, true);
  const ids: { batch: BatchedMesh; id: number; car: number; far: boolean }[] = [];
  for (const { material, list, shadow } of groups.values()) {
    const vertices = list.reduce((n, e) => n + e.g.attributes.position.count, 0);
    const batch = new BatchedMesh(list.length, vertices, 0, material);
    batch.castShadow = shadow;
    batch.receiveShadow = true;
    batch.name = 'parked cars';
    for (const e of list) ids.push({ batch, id: batch.addInstance(batch.addGeometry(e.g)), car: e.car, far: e.far });
    parent.add(batch);
  }
  const at = near.map((m) => m.object.position);
  const close = near.map(() => false);
  return (camera) => {
    let changed = false;
    for (let i = 0; i < at.length; i++) {
      const d = Math.hypot(at[i].x - camera.x, at[i].z - camera.z);
      const was = close[i];
      close[i] = d < (was ? FAR : NEAR);
      if (close[i] !== was) changed = true;
    }
    if (changed) for (const e of ids) e.batch.setVisibleAt(e.id, e.far !== close[e.car]);
  };
}

/** Cars parked along the kerbs and a few driving round, keeping right and to the lights. */
export async function traffic(c: TownBuild, plan: TrafficPlan): Promise<Traffic> {
  const { kinds, colours } = plan;
  const groundAt = plan.ground;
  const build = (kind: string, look: CarLook): CarModel =>
    plan.make?.(kind, look) ?? carModel(look.colour, look.seed, { simple: look.simple, kind: kind as CarKind, plate: look.plate, far: look.far });
  // Parked: solid for people and cars alike.
  const parkedNear: CarModel[] = [];
  const parkedFar: CarModel[] = [];
  const parked: Obstacle[] = [];
  plan.parked.forEach((p, i) => {
    const colour = p.colour ?? colours[(i * 5 + 3) % colours.length];
    const kind = p.kind ?? kinds[(i + 2) % kinds.length];
    for (const far of [false, true]) {
      const m = build(kind, { colour, seed: 40 + i, simple: true, plate: 1 + i, far });
      // On its four wheels, pitched and rolled to the ground under them.
      restOnGround(m.object, p.x, p.z, p.yaw, m.wheelBase, m.track, groundAt);
      m.roll(0, ((i % 3) - 1) * 0.2);
      (far ? parkedFar : parkedNear).push(m);
    }
    const m = parkedNear[i];
    c.world.box(`parked-car:${p.id}`, p.x, p.z, m.width, m.length, { yaw: p.yaw, y1: 1.4 });
    parked.push({ x: p.x, z: p.z, yaw: p.yaw, hl: m.length / 2, hw: m.width / 2, speed: 0, kind: 'parked' });
  });
  // Ensure the first frame shows something before any camera is known.
  const lodParked = batchParked(parkedNear, parkedFar, c.scene);

  // Moving: one body per car that may ever be out, detailed and plain; fewer drive at night.
  const stretches = Object.values(plan.byBeat);
  const mostRing = Math.max(0, ...stretches.map((b) => b.ring));
  const most = Math.max(0, ...stretches.map((b) => b.cars)) + mostRing;
  const fleet = Array.from({ length: most }, (_, i) => {
    const kind = kinds[i % kinds.length];
    const colour = colours[(i * 7 + 1) % colours.length];
    const model = build(kind, { colour, seed: 10 + i, simple: true, plate: 12 + i, far: false });
    const plain = build(kind, { colour, seed: 10 + i, simple: true, plate: 12 + i, far: true });
    const holder = new Group();
    holder.add(model.object, plain.object);
    plain.object.visible = false;
    const blocker: Blocker = c.world.box(`traffic:${i}`, 0, 0, model.width, model.length, { moving: true, y1: 1.5 });
    c.scene.add(holder);
    return { model, plain, holder, near: true, blocker, rolled: 0, yaw: 0, top: plan.top?.[kind] };
  });
  const EMPTY = { cars: 0, ring: 0, seed: 1, lights: false };
  let now = stretches[0] ?? EMPTY;
  let sim = new TrafficSim(parked, now.seed, plan.graph);
  /** The fleet in the sim's order: town cars first, then the ring cars. */
  const order: typeof fleet = [];
  let walker: Object3D | null = null;
  let findTries = 0;
  // A horn at somebody in the way is heard where a place has ears (`b.hearing`); Harbor's cars never sound one.
  const ears = (c as { hearing?: { horn?(x: number, y: number, z: number): void } }).hearing ?? null;
  const hooted: number[] = [];
  const others: Obstacle[] = [];
  const people: { x: number; z: number }[] = [];
  const pool: Obstacle[] = Array.from({ length: 40 }, () => ({ x: 0, z: 0, yaw: 0, hl: 0.3, hw: 0.3, speed: 0, kind: 'person' as const }));
  const mine: Obstacle = { x: 0, z: 0, yaw: 0, hl: 0, hw: 0, speed: 0, kind: 'player' };
  const cycle: Obstacle = { x: 0, z: 0, yaw: 0, hl: 1.1, hw: 0.95, speed: 0, kind: 'bike' };
  // What the crowd sees of the road: every car and the bicycle, with velocities.
  const movers: Mover[] = Array.from({ length: most + 2 }, () => ({ x: 0, z: 0, vx: 0, vz: 0 }));
  const seen: Mover[] = [];
  plan.crowd?.carsForPeople(() => seen);
  let blink = 0;
  let heard = -Infinity;

  const start = (): void => {
    const town = now.cars;
    sim = new TrafficSim(parked, now.seed, plan.graph);
    // The ring cars are the last of the fleet, so the town's own keep their looks.
    const use = [...fleet.slice(0, town), ...fleet.slice(fleet.length - now.ring)];
    sim.spawn(use.map((f, i) => ({ length: f.model.length, width: f.model.width, ring: i >= town, top: f.top })));
    order.length = 0;
    order.push(...use);
    road.traffic = sim.cars;
    fleet.forEach((f) => {
      const on = use.includes(f);
      f.holder.visible = on;
      f.blocker.enabled = on;
      f.model.lights(now.lights);
      f.plain.lights(now.lights);
      f.rolled = 0;
    });
    place(0, null);
  };

  const place = (dt: number, camera: Vector3 | null): void => {
    blink = (blink + dt) % 0.8;
    sim.cars.forEach((s, i) => {
      const f = order[i];
      const o = f.holder;
      o.position.set(s.x, groundAt(s.x, s.z), s.z);
      o.rotation.y = s.yaw;
      if (camera) {
        const d = Math.hypot(s.x - camera.x, s.z - camera.z);
        const near = d < (f.near ? FAR : NEAR);
        if (near !== f.near) { f.near = near; f.model.object.visible = near; f.plain.object.visible = !near; }
      }
      const m = f.near ? f.model : f.plain;
      // Front wheels point along the bend; the body leans a touch on it.
      const turn = dt > 0 ? Math.atan2(Math.sin(s.yaw - f.yaw), Math.cos(s.yaw - f.yaw)) / dt : 0;
      f.yaw = s.yaw;
      const steer = s.speed > 0.5 ? -Math.atan((f.model.wheelBase * turn) / s.speed) : 0;
      m.roll(s.travelled - f.rolled, Math.max(-0.5, Math.min(0.5, steer)));
      f.rolled = s.travelled;
      // A gentle dip of the nose when braking, a squat pulling away, and a lean on bends.
      m.lean(Math.max(-0.04, Math.min(0.04, -s.speed * turn * 0.01)), s.braking ? -0.012 : 0, 0);
      m.brake(s.braking);
      const on = blink < 0.4;
      m.indicate(on && s.indicator < 0, on && s.indicator > 0);
      f.blocker.x = s.x;
      f.blocker.z = s.z;
      f.blocker.yaw = s.yaw;
      const hoots = s.hoots ?? 0;
      if (hoots > (hooted[i] ?? 0)) ears?.horn?.(s.x, o.position.y + 1, s.z);
      hooted[i] = hoots;
    });
  };

  /** Fill what people see of the road, reusing the same objects every frame. */
  const tellPeople = (): void => {
    seen.length = 0;
    let k = 0;
    for (const s of sim.cars) {
      const m = movers[k++];
      m.x = s.x;
      m.z = s.z;
      m.vx = Math.sin(s.yaw) * s.speed;
      m.vz = Math.cos(s.yaw) * s.speed;
      seen.push(m);
    }
    const put = (v: { x: number; z: number; yaw: number; speed: number } | null): void => {
      if (!v) return;
      const m = movers[k++];
      m.x = v.x;
      m.z = v.z;
      m.vx = Math.sin(v.yaw) * v.speed;
      m.vz = Math.cos(v.yaw) * v.speed;
      seen.push(m);
    };
    put(road.player);
    put(road.bike);
  };

  return {
    begin(beat) {
      now = plan.byBeat[beat.id] ?? EMPTY;
      road.hour = beat.hour ?? 'golden';
      road.lights = now.lights;
      start();
    },
    update(dt, clock, camera) {
      road.now = clock;
      lodParked(camera);
      // Everyone the cars must let by: the player on foot, at the wheel or on the bike, and people walking.
      others.length = 0;
      let k = 0;
      // The player's own body: the one marked so where several people wear the same one.
      walker ??= c.scene.children.find((o) => o.name === plan.player && o.userData.player === true) ?? null;
      if (!walker && !(findTries++ % 30)) walker = c.scene.children.find((o) => o.name === plan.player && !c.scene.children.some((q) => q !== o && q.name === o.name)) ?? null;
      const p = road.player;
      if (p) {
        mine.x = p.x;
        mine.z = p.z;
        mine.yaw = p.yaw;
        mine.hl = p.length / 2;
        mine.hw = p.width / 2;
        mine.speed = Math.abs(p.speed);
        // Left at the kerb, Noor's car is passed like any parked car.
        mine.kind = p.parked ? 'parked' : 'player';
        others.push(mine);
      }
      const b = road.bike;
      if (b) {
        // Wide, so cars keep a good metre from a bicycle.
        cycle.x = b.x;
        cycle.z = b.z;
        cycle.yaw = b.yaw;
        cycle.speed = Math.max(b.speed, 0);
        others.push(cycle);
      }
      const riding = (p && !p.parked) || b;
      if (walker && !riding) {
        const o = pool[k++];
        o.x = walker.position.x;
        o.z = walker.position.z;
        others.push(o);
      }
      // Only people near some car matter.
      for (const q of peopleAround(c.world, 0, 0, 400, people)) {
        if (k >= pool.length) break;
        let near = false;
        for (const s of sim.cars) if (Math.abs(s.x - q.x) < 30 && Math.abs(s.z - q.z) < 30) { near = true; break; }
        if (!near) continue;
        const o = pool[k++];
        o.x = q.x;
        o.z = q.z;
        others.push(o);
      }
      if (road.honk.at > heard) { heard = road.honk.at; sim.honk(road.honk.x, road.honk.z); }
      sim.step(dt, clock, others);
      place(dt, camera);
      tellPeople();
    },
    reset() { start(); },
  };
}
