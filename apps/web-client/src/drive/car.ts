import { Vector3 } from 'three';
import { FINGERS } from '../character/hands';
import { clamp, damp, smooth } from '../character/clips';
import type { Seat } from '../character/person';
import type { Rect } from '../open/types';
import type { Actor, Stand, StepSurface } from '../places/place';
import type { TownBuild } from '../places/town-build';
import type { Drive, RideState, RoadEvent, Vehicle } from '../play/vehicle';
import type { Blocker } from '../world/collision';
import { carModel, type CarKind } from './car-model';
import { CarPhysics, type Terrain } from './car-physics';
import { peopleAround, road } from './road-state';
import { RoadWatch, type WatchPlan } from './road-watch';
import { FAR } from './traffic';

/**
 * The ground of a place as wheels need it. Required wherever something is driven or ridden:
 * a place that forgets it does not compile, and nothing falls back to another place's land.
 */
export interface DriveGround {
  /** Height a wheel rests at. */
  ground(x: number, z: number): number;
  /** On tarmac, kerb to kerb. */
  onRoad(x: number, z: number): boolean;
  surface(x: number, z: number): StepSurface;
  /** Metres to the water's edge, positive on land: nobody gets out of a car into the sea. */
  shore?(x: number, z: number): number;
  /** Decks only people may go on. Each runs out toward +Z from its `z0` edge, as a pier does from a quay that faces south. */
  pier?: readonly Rect[];
}

/** A place's land as a car feels it: rough off the tarmac and the paving, and never on a pier, whatever people may do. */
export function terrainOf(o: DriveGround): Terrain {
  const piers = o.pier ?? [];
  return {
    height: o.ground,
    rough: (x, z) => !o.onRoad(x, z) && o.surface(x, z) !== 'stone',
    keepOut: !piers.length ? undefined : (p, r) => {
      let moved = false;
      for (const q of piers) {
        const x0 = q.x0 - r;
        const x1 = q.x1 + r;
        if (p.x > x0 && p.x < x1 && p.z > q.z0 - r - 0.6) {
          // Back onto the promenade, or out sideways if already beside it.
          const out = Math.min(p.z - (q.z0 - r - 0.6), p.x - x0, x1 - p.x);
          if (out === p.z - (q.z0 - r - 0.6)) p.z -= out; else if (out === p.x - x0) p.x -= out; else p.x += out;
          moved = true;
        }
      }
      return moved;
    },
  };
}

/** What makes one place's car: whose it is, how it looks, and the land it drives on. */
export type PlayerCarOptions = DriveGround & {
  /** The vehicle's id, e.g. 'noor-car'; its blocker in the collision world is `car:<name>`. */
  id: string;
  name: string;
  colour: number;
  kind: CarKind;
  /** What is noticed about the driving (lights, speed in town), or null where there is nothing to notice. */
  watch: WatchPlan | null;
  /** The land as the car feels it where `terrainOf` is not enough: soft sand, slopes that slide. */
  terrain?: Terrain;
  /** A diesel's voice; left out, the pick-up and the microbus have one. */
  diesel?: boolean;
  /**
   * When the chase camera follows it the sand way (lower, wider, the horizon kept level over
   * slip faces): 'soft' (left out) wherever the terrain is soft under it, 'always', or 'never'.
   */
  sandCamera?: 'soft' | 'always' | 'never';
  /** Jolts through the body for the creak; left out, on where the terrain has soft ground (never in Harbor). */
  jolts?: boolean;
  /** Its number plates: Harbor's (left out, Noor's own) or an Egyptian one (see `CarOptions.plates`). */
  plates?: 'harbor' | 'egypt';
};

interface Rider {
  who: Actor;
  seat: 'driver' | 'passenger';
  /** 0 on the sill facing out, 1 sitting properly. */
  phase: number;
  pose: Seat & { feet: { L: Vector3; R: Vector3 } };
  look: Vector3;
  /** Hands on the wheel, 0..1. */
  hold: number;
  glance: number;
  /** Each hand's place round the rim, and its move to a new hold while turning far. */
  hands: { L: HandOnRim; R: HandOnRim };
  turn: number;
  /** The hand busy with the door, left alone by the wheel. */
  door: 'L' | 'R' | null;
}

/** Where a hand holds the rim (radians in the wheel's plane), or how far it is in moving to a new hold. */
interface HandOnRim { a: number; move: number; from: number; to: number }

/** Quarter to three: where the hands rest on the rim. */
export const REST = { L: 0.42, R: Math.PI - 0.42 };
/** How far round a hand goes with the rim before it lets go and takes a new hold. */
export const REACH = 1.0;

/**
 * Hand over hand: hands go round with the rim, and the one that has gone too far lets go
 * and takes a new hold back toward its side while the other keeps the wheel. Pure, so it
 * can be tested; `turn` is how far the rim moved this step.
 */
export function shuffle(hands: { L: HandOnRim; R: HandOnRim }, turn: number, wheel: number, dt: number): void {
  for (const side of ['L', 'R'] as const) {
    const h = hands[side];
    const other = hands[side === 'L' ? 'R' : 'L'];
    if (h.move > 0) {
      // The new hold travels with the rim while the hand flies to it.
      h.to += turn;
      h.move = Math.min(1, h.move + dt / 0.26);
      if (h.move >= 1) { h.a = h.to; h.move = 0; }
      continue;
    }
    h.a += turn;
    const off = h.a - REST[side];
    // Too far round, or the wheel is back near the middle with the hand still away: a new hold.
    const far = Math.abs(off) > REACH || (Math.abs(wheel) < 0.15 && Math.abs(off) > 0.5 && Math.abs(turn) < 1e-3);
    if (far && other.move === 0) {
      h.from = h.a;
      h.to = REST[side] - Math.sign(off) * (Math.abs(wheel) < 0.15 ? 0 : 0.35);
      h.move = 1e-3;
    }
  }
}

const v1 = new Vector3();
const v2 = new Vector3();
const v3 = new Vector3();

/** The player's own car, parked at `start`, theirs to drive any time. */
export async function playerCar(c: TownBuild, start: Stand, o: PlayerCarOptions): Promise<Vehicle> {
  const groundAt = o.ground;
  const model = carModel(o.colour, 3, { simple: false, kind: o.kind, plate: 0, ...(o.plates ? { plates: o.plates } : {}) });
  const object = model.object;
  c.scene.add(object);
  // Seen from across the town, a plain body in the same paint stands in for it.
  const plain = carModel(o.colour, 3, { simple: true, kind: o.kind, plate: 0, far: true });
  plain.object.visible = false;
  c.scene.add(plain.object);
  let far = false;
  c.ticks.push((_dt, _now, camera) => {
    const d = Math.hypot(object.position.x - camera.x, object.position.z - camera.z);
    const want = car.driver === null && passengers.length === 0 && d > (far ? FAR - 4 : FAR);
    if (want === far) return;
    far = want;
    object.visible = !far;
    plain.object.visible = far;
    plain.object.position.copy(object.position);
    plain.object.quaternion.copy(object.quaternion);
  });
  const self: Blocker = c.world.box(`car:${o.name}`, start.x, start.z, model.width, model.length, { yaw: start.yaw, moving: true, y1: 1.5 });
  const terrain = o.terrain ?? terrainOf(o);
  const physics = new CarPhysics({ length: model.length, width: model.width, wheelBase: model.wheelBase, track: model.track }, c.world, terrain, self);
  const feel: RideState = { diesel: o.diesel ?? (o.kind === 'cruiser' || o.kind === 'microbus'), slip: 0, rough: 0, soft: 0, pitch: 0, sand: o.sandCamera === 'always' };
  const jolts = o.jolts ?? !!terrain.soft;
  const riders: Rider[] = [];
  const passengers: Actor[] = [];
  const doors = { driver: 0, passenger: 0 };
  const watch = o.watch ? new RoadWatch((e) => car.onEvent?.(e), o.watch) : null;
  const people: { x: number; z: number }[] = [];
  const said = new Map<string, number>();
  let clock = 0;
  let lastThrottle = 0;
  let handbrake = false;
  let personAhead = Infinity;
  let rolled = 0;
  let touching = -Infinity;
  let grinding = false;

  /** What the ride feels like this frame, for `ride()`: slip, jolts (quick to rise, slow to settle), softness, slope. */
  const sense = (dt: number): void => {
    const soft = physics.soft;
    const speed = Math.abs(physics.speed);
    feel.soft = soft;
    feel.pitch = physics.groundPitch;
    feel.slip = soft > 0 ? clamp(Math.max(physics.spin, Math.abs(physics.slide) / 2, 0.22 * soft * Math.min(speed / 8, 1)), 0, 1) : 0;
    const off = soft > 0 || terrain.rough(physics.x, physics.z);
    const raw = jolts && off ? clamp(Math.abs(physics.bounce.vel) * 1.1 + Math.abs(physics.pitch.vel) * 0.7 + (physics.air > 0 ? 0.6 : 0) + 0.25 * Math.min(speed / 10, 1), 0, 1) : 0;
    feel.rough = raw > feel.rough || dt <= 0 ? raw : damp(feel.rough, raw, 3, dt);
    feel.sand = o.sandCamera === 'always' || (o.sandCamera !== 'never' && soft > 0);
  };

  /** Say something at most once per `gap` seconds of the same kind. */
  const tell = (e: RoadEvent, key: string = e, gap = 3): void => {
    if (clock - (said.get(key) ?? -Infinity) < gap) return;
    said.set(key, clock);
    car.onEvent?.(e);
  };

  /** Hip, yaw and ankles for a rider part way between the sill and the seat, world space. */
  const pose = (r: Rider): void => {
    const side = r.seat === 'driver' ? 1 : -1;
    const seat = model.seats[r.seat];
    const k = smooth(r.phase);
    // Sitting on the edge of the cushion, then sliding across into it.
    v1.set(seat.x + side * 0.3 * (1 - k), seat.y + 0.03 * (1 - k), seat.z - 0.04 * (1 - k));
    model.toWorld(v1, r.pose.hip);
    r.pose.yaw = physics.yaw + side * (Math.PI / 2) * 0.9 * (1 - smooth(clamp(r.phase * 1.25 - 0.1, 0, 1)));
    for (const f of ['L', 'R'] as const) {
      const inside = model.feet[r.seat][f];
      // Outside the feet stand on the ground beside the door, then lift over the sill.
      v2.set(side * (model.width / 2 + 0.28), 0, seat.z + (f === 'L' ? 0.13 : -0.13) * side);
      model.toWorld(v2, v3);
      v3.y = groundAt(v3.x, v3.z);
      model.toWorld(inside, v2);
      r.pose.feet[f].lerpVectors(v3, v2, k).y += Math.sin(k * Math.PI) * 0.28;
    }
  };

  /** Standing spot beside a door, world space, facing the car. */
  const doorStand = (side: 'driver' | 'passenger', away = 0): Stand => {
    const s = side === 'driver' ? 1 : -1;
    const seat = model.seats[side];
    const out = model.width / 2 + 0.48 + away;
    const fx = Math.sin(physics.yaw);
    const fz = Math.cos(physics.yaw);
    // Left of the car (+X at yaw 0) is (fz, -fx).
    const x = physics.x + fz * out * s + fx * (seat.z - 0.28);
    const z = physics.z - fx * out * s + fz * (seat.z - 0.28);
    return { x, z, yaw: physics.yaw - (Math.PI / 2) * s };
  };

  /** Room to open the door and stand there. */
  const roomAt = (side: 'driver' | 'passenger'): boolean => {
    const st = doorStand(side);
    if (!c.world.isFree(st.x, st.z, 0.3) || (o.shore?.(st.x, st.z) ?? Infinity) < 0.8) return false;
    // The open door's far corner must be clear too.
    const d = doorStand(side, 0.35);
    const fx = Math.sin(physics.yaw);
    const fz = Math.cos(physics.yaw);
    self.enabled = false;
    const ok = c.world.isFree(d.x + fx * 0.5, d.z + fz * 0.5, 0.18);
    self.enabled = true;
    return ok;
  };

  const swingDoor = (side: 'driver' | 'passenger', to: number, seconds: number, also?: (s: number) => void): Promise<void> => {
    const from = doors[side];
    return c.time.run(seconds, (s) => { doors[side] = from + (to - from) * smooth(s); model.door(side, doors[side]); also?.(s); });
  };

  /**
   * A hand on the door's handle (outside) or its pull (inside), by `weight`. A hand that
   * cannot reach lets go gently rather than stretching the arm out of its socket.
   */
  const hand = (who: Actor, side: 'L' | 'R', door: 'driver' | 'passenger', inside: boolean, weight: number, loose = false): void => {
    const arm = who.person.arms[side];
    model.handle(door, inside, arm.palm);
    let w = weight;
    if (loose) {
      who.person.bone(side === 'L' ? 'Bip01_L_UpperArm' : 'Bip01_R_UpperArm').getWorldPosition(v1);
      v2.setFromMatrixPosition(arm.palm);
      w *= 1 - smooth(clamp((v1.distanceTo(v2) - who.person.armLength * 0.95) / 0.15, 0, 1));
    }
    arm.weight = w;
    arm.fingers = FINGERS.wrap;
    arm.fingerWeight = w;
  };
  const reachDoor = (who: Actor, side: 'L' | 'R', door: 'driver' | 'passenger', inside: boolean, seconds: number, k: (s: number) => number, loose = false): Promise<void> =>
    c.time.run(seconds, (s) => hand(who, side, door, inside, smooth(k(s)), loose));

  const car: Vehicle = {
    id: o.id, kind: 'car', prompt: 'Get in', object, position: object.position, driver: null, passengers, onEvent: null,
    get yaw() { return physics.yaw; },
    get speed() { return physics.speed; },
    door: (side) => doorStand(side),
    async enter(who, seat) {
      const rider: Rider = {
        who, seat, phase: 0, hold: 0, glance: 0, look: new Vector3(), turn: model.wheelTurn, door: null,
        hands: { L: { a: REST.L, move: 0, from: 0, to: 0 }, R: { a: REST.R, move: 0, from: 0, to: 0 } },
        pose: { hip: new Vector3(), yaw: 0, feet: { L: new Vector3(), R: new Vector3() }, fade: 0.8 },
      };
      riders.push(rider);
      if (seat === 'driver') (car as { driver: Actor | null }).driver = who; else passengers.push(who);
      who.walker.cancel();
      who.person.lookTarget = null;
      // The hand nearer the front goes to the handle, then pulls the door open and lets it swing on.
      const near = seat === 'driver' ? 'L' : 'R';
      rider.door = near;
      await reachDoor(who, near, seat, false, 0.4, (k) => k);
      await swingDoor(seat, 1, 0.75, (s) => { hand(who, near, seat, false, 1 - smooth(clamp((s - 0.45) / 0.4, 0, 1))); });
      // Taken out by drop() while getting in: stop here.
      const gone = (): boolean => !riders.includes(rider);
      if (gone()) return;
      pose(rider);
      who.person.seat = rider.pose;
      await c.time.wait(0.75);
      await c.time.run(0.85, (s) => { rider.phase = s; });
      if (gone()) return;
      rider.phase = 1;
      who.person.lookTarget = rider.look;
      // Then reaches out for the pull inside and draws the door shut once both feet are in.
      await reachDoor(who, near, seat, true, 0.35, (k) => k);
      await swingDoor(seat, 0, 0.5, () => { hand(who, near, seat, true, 1); });
      await reachDoor(who, near, seat, true, 0.3, (k) => 1 - k);
      rider.door = null;
    },
    async exit(who) {
      const rider = riders.find((r) => r.who === who);
      if (!rider) return false;
      let side = rider.seat;
      const other: 'driver' | 'passenger' = side === 'driver' ? 'passenger' : 'driver';
      if (!roomAt(side)) {
        // Out through the other door when this side is blocked and that seat is free.
        if (!roomAt(other) || riders.some((r) => r.seat === other)) return false;
        side = other;
      }
      physics.vx = physics.vz = 0;
      rider.hold = 0;
      if (side !== rider.seat) {
        // Shuffle across to the other seat first.
        const from = model.seats[rider.seat].clone();
        await c.time.run(0.9, (s) => { model.toWorld(v1.lerpVectors(from, model.seats[side], smooth(s)), rider.pose.hip); });
        rider.seat = side;
      }
      // Pull inside, push the door open, then out.
      const near = side === 'driver' ? 'L' : 'R';
      rider.door = near;
      await reachDoor(who, near, side, true, 0.35, (k) => k);
      await swingDoor(side, 1, 0.6, (s) => { hand(who, near, side, true, 1 - smooth(clamp((s - 0.5) / 0.4, 0, 1))); });
      who.person.lookTarget = null;
      await c.time.run(0.8, (s) => { rider.phase = 1 - s; });
      rider.phase = 0;
      const st = doorStand(side);
      // Up and out, facing away from the car.
      who.person.place(st.x, st.z, st.yaw + Math.PI);
      who.person.seat = null;
      riders.splice(riders.indexOf(rider), 1);
      if (car.driver === who) (car as { driver: Actor | null }).driver = null;
      else passengers.splice(passengers.indexOf(who), 1);
      // Turned away from the car, the hand nearer the door swings it shut behind her.
      const back = side === 'driver' ? 'R' : 'L';
      await c.time.wait(0.5);
      await reachDoor(who, back, side, false, 0.35, (k) => k * 0.85, true);
      await swingDoor(side, 0, 0.45, () => { hand(who, back, side, false, 0.85, true); });
      await reachDoor(who, back, side, false, 0.3, (k) => 0.85 * (1 - k), true);
      return true;
    },
    drop(who) {
      const rider = riders.find((r) => r.who === who);
      if (!rider) return;
      riders.splice(riders.indexOf(rider), 1);
      if (car.driver === who) (car as { driver: Actor | null }).driver = null;
      else if (passengers.includes(who)) passengers.splice(passengers.indexOf(who), 1);
      who.person.seat = null;
      who.person.lookTarget = null;
      for (const s of ['L', 'R'] as const) { who.person.arms[s].weight = 0; who.person.arms[s].fingerWeight = 0; }
      // A door left open by a getting in or out cut short swings shut.
      doors[rider.seat] = 0;
      model.door(rider.seat, 0);
      const st = doorStand(rider.seat);
      who.person.place(st.x, st.z, st.yaw + Math.PI);
    },
    drive(dt, input: Drive) {
      // Anyone on foot in the car's way: brake to them firmly, whatever the foot says.
      const fx = Math.sin(physics.yaw);
      const fz = Math.cos(physics.yaw);
      let cap = Infinity;
      let capBack = Infinity;
      personAhead = Infinity;
      for (const p of peopleAround(c.world, physics.x, physics.z, 22, people)) {
        const dx = p.x - physics.x;
        const dz = p.z - physics.z;
        const along = dx * fx + dz * fz;
        const across = Math.abs(dx * fz - dz * fx);
        // Wider in front when turning, since the car sweeps toward that side.
        if (across > model.width / 2 + 0.8 + Math.abs(physics.steer) * Math.abs(along) * 0.5) continue;
        const gap = Math.abs(along) - model.length / 2 - 1.1;
        const v = Math.sqrt(2 * 7 * Math.max(gap, 0));
        if (along > 0) { cap = Math.min(cap, v); personAhead = Math.min(personAhead, gap); } else capBack = Math.min(capBack, v);
      }
      lastThrottle = input.throttle;
      handbrake = input.handbrake;
      physics.step(dt, input, cap, capBack);
      // Grinding along a wall is one bump, not many: a new one needs a second clear of everything.
      if (physics.contact) touching = clock; else if (clock - touching > 1) grinding = false;
      if (physics.contact && physics.contact.speed > 1.1 && !grinding) {
        grinding = true;
        const p = physics.contact;
        const parked = c.world.blockers.find((b) => b.name.startsWith('parked-car') && Math.abs(b.x - p.x) < 3 && Math.abs(b.z - p.z) < 3);
        if (parked) tell('scrape-parked', parked.name, 6); else tell('bump', 'bump', 1);
      }
      watch?.update(dt, clock, physics.x, physics.z, physics.yaw, physics.speed, model.length, personAhead);
    },
    update(dt) {
      clock += dt;
      const p = object.position;
      p.set(physics.x, physics.y, physics.z);
      object.rotation.set(0, 0, 0);
      object.rotateY(physics.yaw);
      object.rotateX(-physics.groundPitch);
      object.rotateZ(physics.groundRoll);
      model.lean(physics.roll.v, physics.pitch.v, physics.bounce.v);
      sense(dt);
      model.roll(physics.travelled - rolled, physics.steer);
      rolled = physics.travelled;
      model.brake(car.driver !== null && (physics.accel < -1.2 || handbrake || (lastThrottle < -0.1 && physics.speed > 0.3)));
      model.lights(car.driver !== null && road.lights);
      const me = road.player ?? (road.player = { x: 0, z: 0, yaw: 0, speed: 0, length: model.length, width: model.width, parked: true });
      me.x = physics.x;
      me.z = physics.z;
      me.yaw = physics.yaw;
      me.speed = physics.speed;
      me.parked = car.driver === null;
      object.updateMatrixWorld(true);
      // Everyone inside goes where the seat goes; the driver steers and looks where the car goes.
      for (const r of riders) {
        pose(r);
        const person = r.who.person;
        const ahead = physics.speed >= -0.3;
        const fx = Math.sin(physics.yaw);
        const fz = Math.cos(physics.yaw);
        if (r.seat === 'driver' && r.phase >= 1) {
          r.hold = Math.min(1, r.hold + dt / 0.5);
          // Into the turn a little, and back over the shoulder when reversing.
          const dir = ahead ? 1 : -1;
          const turn = physics.steer * 9;
          r.look.set(physics.x + fx * dir * 12 - fz * turn, physics.y + 1.2, physics.z + fz * dir * 12 + fx * turn);
          person.lookStrength = ahead ? 0.55 : 0.9;
        } else if (r.seat === 'passenger' && r.phase >= 1) {
          // Out of the window mostly, now and then across at the driver.
          r.glance -= dt;
          if (r.glance < -9) r.glance = 3;
          const toDriver = r.glance > 0 && car.driver !== null;
          if (toDriver) car.driver!.person.headPosition(r.look);
          else r.look.set(physics.x + fz * -6 + fx * 6, physics.y + 1.2, physics.z - fx * -6 + fz * 6);
          person.lookStrength = 0.7;
        } else r.hold = Math.max(0, r.hold - dt / 0.3);
        if (r.seat === 'driver') { shuffle(r.hands, model.wheelTurn - r.turn, model.wheelTurn, dt); r.turn = model.wheelTurn; }
        for (const side of ['L', 'R'] as const) {
          if (side === r.door) continue;
          const arm = person.arms[side];
          if (r.seat === 'driver' && r.hold > 0) {
            const h = r.hands[side];
            const k = smooth(h.move);
            model.rim(h.move > 0 ? h.from + (h.to - h.from) * k : h.a, Math.sin(k * Math.PI) * 0.07, arm.palm);
            arm.weight = smooth(r.hold);
            arm.fingers = FINGERS.wrap;
            arm.fingerWeight = smooth(r.hold);
          } else if (r.hold === 0 && arm.weight > 0 && r.seat === 'driver') {
            arm.weight = damp(arm.weight, 0, 8, dt);
            arm.fingerWeight = arm.weight;
          }
        }
      }
    },
    ride: () => feel,
    reset() {
      for (const r of riders) { r.who.person.seat = null; for (const s of ['L', 'R'] as const) { r.who.person.arms[s].weight = 0; r.who.person.arms[s].fingerWeight = 0; } }
      riders.length = 0;
      passengers.length = 0;
      (car as { driver: Actor | null }).driver = null;
      doors.driver = doors.passenger = 0;
      model.door('driver', 0);
      model.door('passenger', 0);
      physics.place(start.x, start.z, start.yaw);
      rolled = physics.travelled;
      watch?.reset();
      said.clear();
      grinding = false;
      car.update(0);
    },
  };
  car.reset();
  // Tools move the car, driver and all, to try a stretch (a dune's face) without driving there first.
  if (import.meta.env?.DEV) Object.assign(car, { moveTo: (x: number, z: number, yaw: number) => { physics.place(x, z, yaw); car.update(0); } });
  return car;
}
