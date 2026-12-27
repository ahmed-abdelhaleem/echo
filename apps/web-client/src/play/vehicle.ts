import type { Object3D, Vector3 } from 'three';
import type { Stand } from '../places/place';
import type { Actor } from '../places/place';

export interface Drive {
  /** -1 (brake, then reverse) .. 1. */
  throttle: number;
  /** -1 (left) .. 1 (right). */
  steer: number;
  handbrake: boolean;
}

/** Something that happened on the road, so stories and the journal can tell it back. */
export type RoadEvent = 'bump' | 'scrape-parked' | 'stopped-for-people' | 'ran-red' | 'stopped-at-red' | 'horn' | 'fast-in-town';

/** How a ride feels right now: for the engine's voice and the chase camera. Every field 0 on a road. */
export interface RideState {
  /** A diesel's voice (the Siwa pick-up, a microbus). */
  diesel: boolean;
  /** Wheels spinning or sliding on soft ground, 0..1: the sand hiss. */
  slip: number;
  /** Jolts through the body, 0..1: crossing 0.6 creaks it once. */
  rough: number;
  /** How soft the ground under it is, 0 (firm) .. 1 (loose sand). */
  soft: number;
  /** Tilt of the ground along the car, radians, nose up positive. */
  pitch: number;
  /** Follow it with the sand chase camera: lower, wider, horizon level, pitch eased over faces. */
  sand: boolean;
}

/**
 * A car the player can use. The game walks the player to the door, calls `enter`, then
 * calls `drive` every frame until `exit`. Everyone sitting inside is posed by the car.
 */
export interface Vehicle {
  readonly id: string;
  /**
   * A bicycle has a bell, no engine and no doors. A car when left out. A sled or a boat makes
   * its own sound: the game gives it neither the engine's voice nor the bicycle's.
   */
  readonly kind?: 'car' | 'bike' | 'sled' | 'boat';
  /** Shown next to the key, e.g. "Get in". */
  readonly prompt: string;
  readonly object: Object3D;
  readonly position: Vector3;
  /** Direction the bonnet points. */
  readonly yaw: number;
  /** Metres per second, negative in reverse. */
  readonly speed: number;
  readonly driver: Actor | null;
  readonly passengers: Actor[];
  /** Where to stand to open the driver's or the passenger's door right now. */
  door(side: 'driver' | 'passenger'): Stand;
  /** The door opens, the person sits and the door shuts. */
  enter(who: Actor, seat: 'driver' | 'passenger'): Promise<void>;
  /** The reverse. Resolves standing on free ground, or false when there is no room to get out. */
  exit(who: Actor): Promise<boolean>;
  /**
   * Takes somebody out at once, with no getting out: off the seat, standing by their door.
   * For stories that end or restart with a passenger aboard. Optional; check before calling.
   */
  drop?(who: Actor): void;
  drive(dt: number, input: Drive): void;
  /** Runs every frame, driven or not: wheels, lamps, wipers, seated bodies. */
  update(dt: number): void;
  onEvent: ((e: RoadEvent) => void) | null;
  reset(): void;
  /** How the ride feels this frame. Optional: a vehicle without it is heard and followed as Harbor's car. */
  ride?(): RideState;
}
