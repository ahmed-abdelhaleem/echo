import { Vector3 } from 'three';
import type { Seat } from '../character/person';
import { seatPose } from './seat-pose';

/**
 * Every place in an open place where somebody can sit, and who is on it or keeping it.
 *
 * One `SeatBook` per place, made from that place's plan and kept on its build: stories keep
 * seats free with `reserve`, the crowd sits only on free ones with `take`, and the player's
 * own sitting down reserves too. Harbor's `town-seats.ts` is the model; this one keeps its
 * state in the instance, so building a place twice starts with every seat free.
 */

export type SeatKind = 'bench' | 'chair' | 'step' | 'wall' | 'crate' | 'cushion' | 'ground';

/** A seat: where the hips go (`y` is the seat top in world metres) and the way a sitter faces. */
export interface SeatSpot {
  id: string;
  x: number;
  y: number;
  z: number;
  /** Way a sitter faces; 0 faces +Z. */
  yaw: number;
  kind: SeatKind;
  /** Seats that are one thing (the two places on a bench): reserving the group keeps them all. */
  group?: string;
}

/** Seat-top heights, metres above the ground under the seat. */
export const SEAT_HEIGHT: Readonly<Record<SeatKind, number>> = { bench: 0.45, chair: 0.46, step: 0.2, wall: 0.5, crate: 0.38, cushion: 0.12, ground: 0.02 };

/**
 * The two places on a bench, a sitter's width either side of its middle, ids `<id>a` and
 * `<id>b`, grouped under `id`. `yaw` is the way sitters face.
 */
export function benchSeats(b: { id: string; x: number; z: number; yaw: number }, ground: (x: number, z: number) => number, o: { kind?: SeatKind; height?: number; spread?: number } = {}): SeatSpot[] {
  const kind = o.kind ?? 'bench';
  const spread = o.spread ?? 0.42;
  // Right of the way they face: (-cos yaw, sin yaw).
  const rx = -Math.cos(b.yaw);
  const rz = Math.sin(b.yaw);
  return (['a', 'b'] as const).map((k, i) => {
    const s = i === 0 ? -spread : spread;
    const x = +(b.x + rx * s).toFixed(3);
    const z = +(b.z + rz * s).toFixed(3);
    return { id: `${b.id}${k}`, x, y: +(ground(x, z) + (o.height ?? SEAT_HEIGHT[kind])).toFixed(3), z, yaw: b.yaw, kind, group: b.id };
  });
}

/** One seat of a kind at a point on the ground. */
export function seatAt(id: string, x: number, z: number, yaw: number, kind: SeatKind, ground: (x: number, z: number) => number, height = SEAT_HEIGHT[kind]): SeatSpot {
  return { id, x, y: +(ground(x, z) + height).toFixed(3), z, yaw, kind };
}

export class SeatBook {
  readonly all: readonly SeatSpot[];
  private readonly byId = new Map<string, SeatSpot>();
  private readonly groups = new Map<string, SeatSpot[]>();
  /** Claims by seat id; a count, so two claims on one seat both hold. */
  private readonly claims = new Map<string, number>();
  /** Who sits where, by seat id. */
  private readonly sitters = new Map<string, string>();

  constructor(seats: readonly SeatSpot[]) {
    this.all = seats;
    for (const s of seats) {
      if (this.byId.has(s.id)) throw new Error(`Two seats are called ${s.id}`);
      this.byId.set(s.id, s);
      if (s.group) {
        if (this.byId.has(s.group)) throw new Error(`Seat group ${s.group} has the name of a seat`);
        const g = this.groups.get(s.group) ?? [];
        g.push(s);
        this.groups.set(s.group, g);
      }
    }
  }

  get(id: string): SeatSpot | undefined { return this.byId.get(id); }

  /** The seats an id names: itself, or every seat of the group (a bench). Unknown ids name none. */
  private named(id: string): SeatSpot[] {
    const s = this.byId.get(id);
    return s ? [s] : this.groups.get(id) ?? [];
  }

  /**
   * Keep a seat (or a whole bench) free for somebody, or let it go again. The crowd never
   * chooses a kept seat, and whoever is on it gets up and goes (`mustLeave`).
   */
  reserve(id: string, on: boolean): void {
    const seats = this.named(id);
    if (!seats.length) throw new Error(`No seat or bench ${id}`);
    for (const s of seats) {
      const n = (this.claims.get(s.id) ?? 0) + (on ? 1 : -1);
      if (n > 0) this.claims.set(s.id, n); else this.claims.delete(s.id);
    }
  }

  reserved(id: string): boolean { return this.named(id).some((s) => this.claims.has(s.id)); }

  /** Who sits there now, or null. */
  who(id: string): string | null { return this.sitters.get(id) ?? null; }

  /** Neither kept for somebody nor sat on. */
  isFree(id: string): boolean { return this.byId.has(id) && !this.claims.has(id) && !this.sitters.has(id); }

  /** Somebody sits down. False, and nothing changes, when the seat is kept or taken by someone else. */
  take(id: string, who: string): boolean {
    if (!this.byId.has(id) || this.claims.has(id)) return false;
    const now = this.sitters.get(id);
    if (now && now !== who) return false;
    this.sitters.set(id, who);
    return true;
  }

  /** Gets up. Only the sitter can leave a seat. */
  leave(id: string, who: string): void { if (this.sitters.get(id) === who) this.sitters.delete(id); }

  /** The sitter should get up: the seat has been kept for somebody since they sat. */
  mustLeave(id: string, who: string): boolean { return this.sitters.get(id) === who && this.claims.has(id); }

  /** Free seats within `r` metres of (x, z), nearest first; only of one kind if given. */
  near(x: number, z: number, r: number, kind?: SeatKind): SeatSpot[] {
    return this.all
      .filter((s) => (!kind || s.kind === kind) && this.isFree(s.id) && (s.x - x) ** 2 + (s.z - z) ** 2 <= r * r)
      .sort((a, b) => (a.x - x) ** 2 + (a.z - z) ** 2 - ((b.x - x) ** 2 + (b.z - z) ** 2) || (a.id < b.id ? -1 : 1));
  }

  /** Every claim and sitter let go, for a fresh start of the stretch. */
  clear(): void { this.claims.clear(); this.sitters.clear(); }

  /**
   * A seated pose on this seat for `Person.seat`: hips a little back from the front edge,
   * feet flat on the ground in front, a hip's width apart. On the ground and on cushions the
   * feet come forward, knees up. Benches, chairs and steps with a clip use `open/seat-pose.ts`.
   */
  pose(id: string, ground: (x: number, z: number) => number, clip?: string): Seat {
    const s = this.byId.get(id);
    if (!s) throw new Error(`No seat ${id}`);
    // Furniture with a seated clip gets the fitted pose every place shares (back against the backrest, shins upright).
    if (clip && (s.kind === 'bench' || s.kind === 'chair' || s.kind === 'step')) return seatPose({ ...s, kind: s.kind }, clip, 1.1, ground);
    const fx = Math.sin(s.yaw);
    const fz = Math.cos(s.yaw);
    const low = s.kind === 'ground' || s.kind === 'cushion';
    const reach = low ? 0.62 : s.kind === 'step' ? 0.5 : 0.42;
    const foot = (side: number): Vector3 => {
      const x = s.x + fx * reach + Math.cos(s.yaw) * side * 0.11;
      const z = s.z + fz * reach - Math.sin(s.yaw) * side * 0.11;
      return new Vector3(x, ground(x, z) + 0.085, z);
    };
    return { hip: new Vector3(s.x - fx * 0.04, s.y + 0.1, s.z - fz * 0.04), yaw: s.yaw, clip, fade: 1.1, feet: { L: foot(1), R: foot(-1) } };
  }
}
