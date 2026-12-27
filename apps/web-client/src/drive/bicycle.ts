import { CylinderGeometry, Mesh, MeshStandardMaterial, TorusGeometry, Vector3, type BufferGeometry } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { clamp, damp, smooth } from '../character/clips';
import { FINGERS } from '../character/hands';
import type { Seat } from '../character/person';
import type { Actor, Stand } from '../places/place';
import type { TownBuild } from '../places/town-build';
import type { Drive, Vehicle } from '../play/vehicle';
import { bikeTop } from './bike-ground';
import type { DriveGround } from './car';
import { bikeModel } from './bike-model';
import { BikePhysics } from './bike-physics';
import { peopleAround, road } from './road-state';

/**
 * The old town bike in the rack by Noor's door. She steps through the low frame, pedals
 * with her feet on the turning pedals, leans into bends, coasts, and puts a foot down
 * when she stops. Left alone it leans on its stand.
 */
const v1 = new Vector3();
const v2 = new Vector3();
const v3 = new Vector3();
const v4 = new Vector3();

/** Lean on the stand, toward the left (+X) where it folds down. */
const PARKED_LEAN = -0.09;
/** Lean toward the foot that is down. */
const FOOT_LEAN = -0.13;

interface Rider {
  who: Actor;
  /** 0 standing beside the bike, 1 riding. */
  mount: number;
  /** 0 both feet on the pedals, 1 the left foot on the ground. */
  foot: number;
  pose: Seat & { feet: { L: Vector3; R: Vector3 } };
  look: Vector3;
  /** Standing hip height and leg length, measured when she gets on. */
  hipHeight: number;
  leg: number;
  /** Where she stood, bike space. */
  from: Vector3;
}

/** A steel hoop on the bike's right, so it reads as a rack it was left at. */
function rack(c: TownBuild, at: Stand, groundAt: (x: number, z: number) => number): void {
  const fx = Math.sin(at.yaw);
  const fz = Math.cos(at.yaw);
  const parts: BufferGeometry[] = [];
  {
    const along = 0.05;
    const g = new TorusGeometry(0.34, 0.022, 6, 14, Math.PI).translate(0, 0.42, 0);
    const legs = [-0.34, 0.34].map((x) => new CylinderGeometry(0.022, 0.022, 0.42, 6).translate(x, 0.21, 0));
    // In the plane along the bike, a little to its right.
    for (const p of [g, ...legs]) parts.push(p.rotateY(Math.PI / 2).translate(-0.38, 0, along));
  }
  const mesh = new Mesh(mergeGeometries(parts.map((p) => p.toNonIndexed()))!, new MeshStandardMaterial({ color: 0x8a9096, roughness: 0.35, metalness: 0.8 }));
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.position.set(at.x, groundAt(at.x, at.z), at.z);
  mesh.rotation.y = at.yaw;
  c.fixed.add(mesh);
  for (const along of [-0.29, 0.39]) c.world.post('bike-rack', at.x - fz * 0.38 + fx * along, at.z + fx * 0.38 + fz * along, 0.05, 0.8);
}

/** How far from the frame's middle line the rider stands to get on and steps down to get off, metres. */
export const MOUNT_SIDE = 0.42;
/** Width of the parked bicycle's blocker: `MOUNT_SIDE` less a body's 0.24 m and a centimetre, both sides. */
export const BIKE_BLOCKER = (MOUNT_SIDE - 0.24 - 0.01) * 2;

/** Whose bicycle it is, and the land it is ridden on. */
export type BicycleOptions = DriveGround & {
  /** The vehicle's id, e.g. 'noor-bike'; its blocker in the collision world is `bike:<name>`. */
  id: string;
  name: string;
};

/** A bicycle left in a rack at `start`. */
export async function bicycle(c: TownBuild, start: Stand, o: BicycleOptions): Promise<Vehicle> {
  const groundAt = o.ground;
  const model = bikeModel();
  const object = model.object;
  c.scene.add(object);
  const physics = new BikePhysics(c.world, { height: groundAt, top: bikeTop(o.surface) });
  rack(c, start, groundAt);
  // Solid when parked, so nobody walks through it; the rider's own body carries it while riding.
  // Narrow enough that whoever gets off stands clear of it: she steps down `MOUNT_SIDE` from the
  // frame, and a body is 0.24 m round. (At 0.5 m wide she was left 7 cm inside it, and her first
  // step was a shove sideways.)
  const self = c.world.box(`bike:${o.name}`, start.x, start.z, BIKE_BLOCKER, 1.8, { yaw: start.yaw, moving: true, y1: 1.1 });
  const people: { x: number; z: number }[] = [];
  let rider: Rider | null = null;
  let standDown = 1;
  let lean = PARKED_LEAN;
  let rolled = 0;
  let throttle = 0;
  let clock = 0;
  let knocked = -Infinity;
  const state = { x: 0, z: 0, yaw: 0, speed: 0 };

  /** A point beside the bike, in bike space (x left, z forward), on the ground. */
  const beside = (x: number, z: number, out: Vector3): Vector3 => {
    const fx = Math.sin(physics.yaw);
    const fz = Math.cos(physics.yaw);
    out.set(physics.x + fz * x + fx * z, 0, physics.z - fx * x + fz * z);
    out.y = groundAt(out.x, out.z);
    return out;
  };

  /** Where to stand to get on: on the left, level with the saddle, facing where it goes. */
  const stand = (away = 0): Stand => {
    beside(MOUNT_SIDE + away, -0.18, v1);
    return { x: v1.x, z: v1.z, yaw: physics.yaw };
  };

  const pose = (r: Rider, dt: number): void => {
    const m = r.mount;
    const fx = Math.sin(physics.yaw);
    const fz = Math.cos(physics.yaw);
    // Hips: from standing beside the frame, over it and down onto the saddle.
    beside(r.from.x, r.from.z, v1);
    v1.y += r.hipHeight;
    model.toWorld(v2.copy(model.saddle).add(v3.set(0, 0.075, -0.015)), v2);
    // A tall saddle for a short leg: sit a little lower, so the knee never locks straight.
    model.toWorld(v3.set(0, 0.3 - 0.17 + 0.075, -0.17), v4);
    // From the hip joint, a few centimetres below and beside the pelvis.
    v2.y -= Math.max(0, v2.distanceTo(v4) - 0.05 - r.leg * 0.96);
    const k = smooth(clamp((m - 0.12) / 0.62, 0, 1));
    r.pose.hip.lerpVectors(v1, v2, k);
    r.pose.hip.y += Math.sin(k * Math.PI) * 0.05 + physics.bounce * k;
    // Stopped: slide forward off the saddle and put the left foot down.
    const f = smooth(r.foot) * k;
    r.pose.hip.x += (fx * 0.1 + fz * 0.05) * f;
    r.pose.hip.z += (fz * 0.1 - fx * 0.05) * f;
    r.pose.hip.y -= 0.07 * f;
    r.pose.yaw = physics.yaw;

    // The far foot lifts off the ground, over the low tube, onto its pedal; the near one
    // stays on the ground until she pushes off. Mirrored when she gets off on the right.
    const near = r.from.x > 0 ? 1 : -1;
    const over = near > 0 ? r.pose.feet.R : r.pose.feet.L;
    const stay = near > 0 ? r.pose.feet.L : r.pose.feet.R;
    const kr = smooth(clamp((m - 0.08) / 0.55, 0, 1));
    beside(r.from.x - 0.13 * near, r.from.z, v1).y += 0.08;
    model.pedalAt(near > 0 ? 'R' : 'L', v2);
    over.lerpVectors(v1, v2, kr);
    over.y += Math.sin(kr * Math.PI) * 0.42;
    const kl = smooth(clamp((m - 0.72) / 0.28, 0, 1));
    beside(r.from.x + 0.1 * near, r.from.z, v1).y += 0.08;
    model.pedalAt(near > 0 ? 'L' : 'R', v2);
    stay.lerpVectors(v1, v2, kl);
    stay.y += Math.sin(kl * Math.PI) * 0.12;
    if (f > 0) {
      beside(0.34, -0.02, v1).y += 0.08;
      r.pose.feet.L.lerp(v1, f);
    }

    // Hands to the grips first, before anything else moves.
    const kh = smooth(clamp(m / 0.2, 0, 1));
    for (const side of ['L', 'R'] as const) {
      const arm = r.who.person.arms[side];
      model.grip(side, arm.palm);
      arm.weight = kh;
      arm.fingers = FINGERS.wrap;
      arm.fingerWeight = kh;
    }
    // Eyes on the way ahead, into the bend; glancing round when stopped.
    const turn = physics.steer * 6;
    r.look.set(physics.x + fx * 9 - fz * turn, physics.y + 1.3, physics.z + fz * 9 + fx * turn);
    r.who.person.lookStrength = damp(r.who.person.lookStrength, 0.55, 3, dt);
    // The body leans with the bike, less than the frame does.
    r.who.person.object.rotation.z = lean * 0.75 * k;
  };

  const measure = (who: Actor): { hip: number; leg: number } => {
    const p = who.person;
    p.object.updateMatrixWorld(true);
    const hip = p.bone('Bip01_R_Thigh').getWorldPosition(v1);
    const knee = p.bone('Bip01_R_Calf').getWorldPosition(v2);
    const ankle = p.bone('Bip01_R_Foot').getWorldPosition(v3);
    const leg = hip.distanceTo(knee) + knee.distanceTo(ankle);
    return { hip: p.bone('Bip01').getWorldPosition(v4).y - p.object.position.y, leg };
  };

  const bike: Vehicle = {
    id: o.id, kind: 'bike', prompt: 'Ride the bike', object, position: object.position, driver: null, passengers: [], onEvent: null,
    get yaw() { return physics.yaw; },
    get speed() { return physics.speed; },
    door: () => stand(),
    async enter(who) {
      const size = measure(who);
      const r: Rider = {
        who, mount: 0, foot: 1, look: new Vector3(), hipHeight: size.hip, leg: size.leg, from: new Vector3(MOUNT_SIDE, 0, -0.18),
        pose: { hip: new Vector3(), yaw: physics.yaw, feet: { L: new Vector3(), R: new Vector3() }, fade: 0.9 },
      };
      rider = r;
      (bike as { driver: Actor | null }).driver = who;
      who.walker.cancel();
      who.person.lookTarget = r.look;
      self.enabled = false;
      pose(r, 0);
      who.person.seat = r.pose;
      // Hands on the grips, the bike up off its stand, a step through the frame and away.
      await c.time.run(0.35, (s) => { r.mount = s * 0.2; standDown = 1 - s * 0.3; });
      await c.time.run(1.1, (s) => { r.mount = 0.2 + s * 0.8; standDown = Math.max(0, 0.7 - s * 2); });
      r.mount = 1;
      standDown = 0;
    },
    async exit(who) {
      const r = rider;
      if (!r || r.who !== who) return false;
      // Off on the left where the stand is, or on the right when a wall is in the way.
      let st = stand();
      r.from.set(MOUNT_SIDE, 0, -0.18);
      if (!c.world.isFree(st.x, st.z, 0.25)) {
        beside(-MOUNT_SIDE, -0.18, v1);
        if (!c.world.isFree(v1.x, v1.z, 0.25)) return false;
        st = { x: v1.x, z: v1.z, yaw: physics.yaw };
        r.from.set(-MOUNT_SIDE, 0, -0.18);
      }
      physics.speed = 0;
      await c.time.run(0.3, () => { r.foot = Math.min(1, r.foot + 1 / 9); });
      r.foot = 1;
      await c.time.run(1.0, (s) => { r.mount = 1 - s; standDown = clamp((s - 0.55) / 0.35, 0, 1); });
      r.mount = 0;
      standDown = 1;
      who.person.place(st.x, st.z, physics.yaw);
      r.pose.fade = 0.45;
      who.person.seat = null;
      who.person.lookTarget = null;
      who.person.object.rotation.z = 0;
      for (const s of ['L', 'R'] as const) who.person.arms[s].weight = who.person.arms[s].fingerWeight = 0;
      rider = null;
      (bike as { driver: Actor | null }).driver = null;
      self.enabled = true;
      await c.time.wait(0.3);
      return true;
    },
    drive(dt, input: Drive) {
      // Somebody on foot ahead: ease off to them, as a cyclist on a pavement does.
      const fx = Math.sin(physics.yaw);
      const fz = Math.cos(physics.yaw);
      let cap = Infinity;
      for (const p of peopleAround(c.world, physics.x, physics.z, 10, people)) {
        const dx = p.x - physics.x;
        const dz = p.z - physics.z;
        const along = dx * fx + dz * fz;
        if (along < 0 || Math.abs(dx * fz - dz * fx) > 0.95) continue;
        cap = Math.min(cap, 0.6 + Math.sqrt(2 * 3 * Math.max(along - 1.6, 0)));
      }
      throttle = input.throttle;
      physics.step(dt, input, cap);
      if (physics.contact > 1.5 && clock - knocked > 1.5) { knocked = clock; bike.onEvent?.('bump'); }
    },
    update(dt) {
      clock += dt;
      const r = rider;
      const riding = r !== null && r.mount >= 1;
      if (r && riding) {
        const still = Math.abs(physics.speed) < 0.35 && throttle <= 0.05;
        r.foot = clamp(r.foot + (still ? dt / 0.4 : -dt / 0.22), 0, 1);
      }
      // Upright on the move, leaning on a foot or on the stand when still.
      const target = !r ? PARKED_LEAN : !riding ? PARKED_LEAN * standDown : physics.lean * (1 - r.foot) + FOOT_LEAN * r.foot;
      lean = damp(lean, target, 10, dt);
      object.position.set(physics.x, physics.y, physics.z);
      object.rotation.set(-physics.pitch, physics.yaw, 0, 'YXZ');
      model.lean(lean);
      model.stand(standDown);
      model.roll(physics.travelled - rolled, physics.steer);
      rolled = physics.travelled;
      // Coasting or stopped, the feet settle the pedals level; pedalling turns them.
      // Stopped, the right pedal comes up and forward, ready to push off.
      if (!physics.pedalling && r && r.foot > 0.5) {
        const ready = Math.PI + 0.75;
        physics.crank = damp(physics.crank, ready + Math.round((physics.crank - ready) / (Math.PI * 2)) * Math.PI * 2, 3, dt);
      }
      model.pedal(physics.crank);
      model.lights(road.lights);
      object.updateMatrixWorld(true);
      if (r) pose(r, dt);
      self.x = physics.x;
      self.z = physics.z;
      self.yaw = physics.yaw;
      state.x = physics.x;
      state.z = physics.z;
      state.yaw = physics.yaw;
      state.speed = physics.speed;
      road.bike = r ? state : null;
    },
    reset() {
      if (rider) {
        const p = rider.who.person;
        p.seat = null;
        p.object.rotation.z = 0;
        for (const s of ['L', 'R'] as const) p.arms[s].weight = p.arms[s].fingerWeight = 0;
      }
      rider = null;
      (bike as { driver: Actor | null }).driver = null;
      physics.place(start.x, start.z, start.yaw);
      rolled = physics.travelled;
      standDown = 1;
      lean = PARKED_LEAN;
      self.enabled = true;
      bike.update(0);
    },
  };
  bike.reset();
  // Tools move the bike, rider and all, to try a stretch of town without riding there first.
  if (import.meta.env?.DEV) Object.assign(bike, { moveTo: (x: number, z: number, yaw: number) => { physics.place(x, z, yaw); bike.update(0); } });
  return bike;
}
