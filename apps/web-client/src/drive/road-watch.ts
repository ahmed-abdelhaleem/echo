import type { Axis, Signal } from '../open/types';
import type { RoadEvent } from '../play/vehicle';

/**
 * Notices how the player drives, so the evening can be told back: lights, speed in town,
 * slowing for people. Never judges and never punishes; each thing is said once per occasion.
 */
export const STOP_LINE = 7.5;
export const FAST = 13;

/** What of a place the watch needs. All of it required: a place with no lights gives an empty list. */
export interface WatchPlan {
  junctions: readonly { x: number; z: number; lights: boolean }[];
  signalAt(j: { x: number; z: number }, axis: Axis, now: number): Signal;
  /** The built-up part, where fast driving is noticed. */
  inTown(x: number, z: number): boolean;
}

export class RoadWatch {
  /** Junction being approached, and what has been said about it. */
  private approach: { j: { x: number; z: number }; ran: boolean; stopped: boolean; along: number } | null = null;
  private fastFor = 0;
  private calmFor = 0;
  private fastSaid = false;
  private personSeen: { entry: number; low: number; said: boolean } | null = null;
  private clearFor = 0;

  constructor(private readonly say: (e: RoadEvent) => void, private readonly plan: WatchPlan) {}

  reset(): void {
    this.approach = null;
    this.fastFor = this.calmFor = 0;
    this.fastSaid = false;
    this.personSeen = null;
  }

  /**
   * `length` is the car's, `person` the distance along the road to someone in the car's
   * way (Infinity for nobody).
   */
  update(dt: number, now: number, x: number, z: number, yaw: number, speed: number, length: number, person: number): void {
    const fx = Math.sin(yaw);
    const fz = Math.cos(yaw);
    this.lights(now, x, z, fx, fz, speed, length);

    // Fast in town: two seconds over 13 m/s; said again only after a calm spell.
    if (this.plan.inTown(x, z) && Math.abs(speed) > FAST) this.fastFor += dt; else this.fastFor = 0;
    if (Math.abs(speed) < 9) this.calmFor += dt; else this.calmFor = 0;
    if (this.fastFor > 2 && !this.fastSaid) { this.fastSaid = true; this.say('fast-in-town'); }
    if (this.calmFor > 4) this.fastSaid = false;

    // Someone crossing ahead: stopping, or clearly slowing, for them.
    if (person < 15 && speed > -0.2) {
      this.clearFor = 0;
      if (!this.personSeen) this.personSeen = { entry: speed, low: speed, said: false };
      const p = this.personSeen;
      p.low = Math.min(p.low, speed);
      if (!p.said && p.entry > 2.5 && p.low < Math.max(0.6, p.entry * 0.45)) { p.said = true; this.say('stopped-for-people'); }
    } else if ((this.clearFor += dt) > 3) this.personSeen = null;
  }

  private lights(now: number, x: number, z: number, fx: number, fz: number, speed: number, length: number): void {
    // Only straight approaches along a street count.
    const axis = Math.abs(fx) > 0.8 ? 'x' : Math.abs(fz) > 0.8 ? 'z' : null;
    let near: { j: { x: number; z: number }; along: number } | null = null;
    if (axis && speed > -0.5) for (const j of this.plan.junctions) {
      if (!j.lights) continue;
      const dx = j.x - x;
      const dz = j.z - z;
      const along = dx * fx + dz * fz - length / 2;
      const across = Math.abs(dx * fz - dz * fx);
      if (along > -4 && along < 32 && across < 4.5) near = { j, along };
    }
    const a = this.approach;
    if (!near) { if (a && a.along > -10) this.approach = null; return; }
    if (!a || a.j !== near.j) { this.approach = { j: near.j, ran: false, stopped: false, along: near.along }; return; }
    const light = this.plan.signalAt(near.j, axis!, now);
    if (!a.ran && a.along > STOP_LINE && near.along <= STOP_LINE && light === 'red') { a.ran = true; this.say('ran-red'); }
    if (!a.stopped && !a.ran && Math.abs(speed) < 0.3 && near.along > STOP_LINE - 1 && near.along < STOP_LINE + 14 && light !== 'green') { a.stopped = true; this.say('stopped-at-red'); }
    a.along = near.along;
  }
}
