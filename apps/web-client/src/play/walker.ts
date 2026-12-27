import { angleTo, clamp, damp } from '../character/clips';
import type { Person } from '../character/person';
import { findPath, type CollisionWorld } from '../world/collision';

export const BODY_RADIUS = 0.24;
/**
 * Share of the radius a body keeps from furniture while it works at it. Somebody working at a
 * table stands with their front a hand's width from its edge: the body centre about 0.2 m
 * out, 4 cm further in than it walks past, so the arm rather than the back does the reaching.
 */
export const WORK_ROOM = (BODY_RADIUS - 0.04) / BODY_RADIUS;
const WALK = 1.5;
const HURRY = 2.35;
/** Ordinary braking, m/s². */
const BRAKE = 8;
const ahead = { x: 0, z: 0 };
/** A half step in toward something just out of reach goes at this pace, m/s. */
const STEP_SPEED = 0.4;
/** The most a body steps in toward its hands before it has to walk again, metres. */
const MAX_STEP_IN = 0.16;

/**
 * Moves a person. Bodies travel where they face, so direction changes become short
 * arcs instead of sideways glides, and speed eases while turning sharply.
 */
export class Walker {
  private path: { x: number; z: number }[] = [];
  private arrive: { yaw: number | null; done: () => void } | null = null;
  private pace = WALK;
  private turnRate = 0;
  private stuck = 0;
  /** Closest the body has come to the next way-point, to notice when it stops getting nearer. */
  private nearest = Infinity;
  /** People this walker should not pass through. */
  others: Walker[] = [];
  /** 0..1 limits speed, e.g. while carrying something heavy. */
  burden = 1;
  /** 0..1 limits speed by what is underfoot: wading, deep sand. The place sets it; the game puts it back to 1. */
  drag = 1;

  constructor(readonly person: Person, public world: CollisionWorld) {}

  get busy(): boolean { return this.arrive !== null; }

  /** A stand for working with the hands at `at`, in this walker's world. See `workSpot`. */
  workSpot(stand: { x: number; z: number; yaw: number }, at: { x: number; y: number; z: number }, side: 'L' | 'R', avoid?: { x: number; z: number }): { x: number; z: number; yaw: number } {
    return workSpot(stand, at, side, this.world, this.person.ground(stand.x, stand.z), avoid);
  }

  /** Walk to a spot, then face `yaw`. Resolves when settled. */
  goTo(x: number, z: number, yaw: number | null, pace = WALK): Promise<void> {
    this.cancel();
    this.path = findPath(this.world, this.person.position, { x, z }, BODY_RADIUS);
    this.pace = pace;
    this.stuck = 0;
    this.nearest = Infinity;
    return new Promise((done) => { this.arrive = { yaw, done }; });
  }

  cancel(): void {
    const a = this.arrive;
    this.arrive = null;
    this.path = [];
    a?.done();
  }

  /** Steer by a world-space direction of length 0..1. */
  steer(dx: number, dz: number, hurry: boolean, dt: number): void {
    const wish = Math.min(Math.hypot(dx, dz), 1);
    this.move(wish > 0.08 ? Math.atan2(dx, dz) : null, wish * (hurry ? HURRY : WALK) * this.burden * this.drag, dt);
  }

  /** Follow the current path, if any. */
  follow(dt: number): void {
    const p = this.person.position;
    const next = this.path[0];
    if (!next) {
      const a = this.arrive;
      if (!a) { this.move(null, 0, dt); return; }
      const off = a.yaw === null ? 0 : angleTo(this.person.yaw, a.yaw);
      this.move(a.yaw, 0, dt);
      if (Math.abs(off) < 0.03 && this.person.speed < 0.06) {
        this.arrive = null;
        a.done();
      }
      return;
    }
    const dx = next.x - p.x;
    const dz = next.z - p.z;
    const d = Math.hypot(dx, dz);
    const last = this.path.length === 1;
    if (d < (last ? 0.01 : 0.16)) {
      this.path.shift();
      this.nearest = Infinity;
      this.stuck = 0;
      return;
    }
    // Ease in to the final spot instead of stopping dead.
    const speed = last ? Math.min(this.pace, Math.sqrt(2 * 1.9 * d) + 0.05) : this.pace;
    if (last && d < 0.3) {
      // Tiny final correction: shuffle straight there while keeping heading.
      const step = Math.min(d, Math.max(this.person.speed, 0.28) * dt);
      p.x += (dx / d) * step;
      p.z += (dz / d) * step;
      this.person.speed = damp(this.person.speed, Math.min(speed, 0.5), 8, dt);
      if (this.arrive && this.arrive.yaw !== null) this.turn(this.arrive.yaw, dt);
      this.world.resolve(p, BODY_RADIUS * WORK_ROOM);
    } else {
      this.move(Math.atan2(dx, dz), speed, dt);
    }
    if (d < this.nearest - 0.004) { this.nearest = d; this.stuck = 0; } else this.stuck += dt;
    if (this.stuck > (last && d < 0.3 ? 0.5 : 2.5)) { this.path = []; this.stuck = 0; }
  }

  private ySpeed = 0;
  private squeeze = 1;
  /** Metres stepped in since the last real walk. */
  private stepped = 0;

  /**
   * Carry the body up and down with the ground on a spring rather than an easing, so a kerb
   * changes how fast it rises, never jerks it; it starts up a step as the step comes.
   */
  private settle(dt: number): void {
    const person = this.person;
    const p = person.position;
    const fx = Math.sin(person.yaw) * 0.2;
    const fz = Math.cos(person.yaw) * 0.2;
    const goal = (person.ground(p.x, p.z) + person.ground(p.x + fx, p.z + fz)) / 2;
    if (Math.abs(goal - p.y) > 0.6) { p.y = goal; this.ySpeed = 0; return; }
    const w = 13;
    this.ySpeed += (w * w * (goal - p.y) - 2 * w * this.ySpeed) * dt;
    p.y += this.ySpeed * dt;
  }

  private turn(yaw: number, dt: number): number {
    const off = angleTo(this.person.yaw, yaw);
    // The eyes and head lead the body into the turn.
    this.person.turnLead = off;
    // Critically damped, with human limits on how fast a body can whip round.
    const wanted = clamp(off * 9, -7.5, 7.5);
    this.turnRate = damp(this.turnRate, wanted, 16, dt);
    const step = this.turnRate * dt;
    this.person.yaw += Math.abs(step) > Math.abs(off) && Math.sign(step) === Math.sign(off) ? off : step;
    return off;
  }

  /**
   * Take the half step the hands ask for, forward, never closer to furniture than a working
   * stand, or the step back they ask for (to read a book just drawn from a shelf). A step in
   * is not taken back by itself: a body that stepped in stays there until it walks off. One
   * half step and no more: hands that hold something out move along with the body, so what they
   * ask for would never end, and the body would creep into whoever it is handed to.
   */
  private stepIn(dt: number): void {
    const person = this.person;
    if (person.speed > 0.05) { this.stepped = 0; return; }
    const back = person.stepOut ?? 0;
    const want = back > 0.002 ? -Math.min(back, STEP_SPEED * dt) : Math.min(person.stepIn ?? 0, STEP_SPEED * dt, MAX_STEP_IN - this.stepped);
    if (Math.abs(want) < 1e-5 || (want > 0 && (person.stepIn ?? 0) < 0.002)) return;
    if (want < 0) person.stepOut = back + want;
    this.stepped = Math.max(0, this.stepped + want);
    const p = person.position;
    p.x += Math.sin(person.yaw) * want;
    p.z += Math.cos(person.yaw) * want;
    this.world.resolve(p, BODY_RADIUS * WORK_ROOM);
  }

  private move(yaw: number | null, wish: number, dt: number): void {
    const person = this.person;
    if (wish === 0) this.stepIn(dt); else this.stepped = 0;
    let speed = wish;
    if (yaw !== null) {
      const off = Math.abs(this.turn(yaw, dt));
      speed *= clamp(1.25 - off / 1.7, 0.12, 1);
    } else {
      this.turnRate = damp(this.turnRate, 0, 16, dt);
    }
    const p = person.position;
    // Brake for a wall ahead rather than hitting it: look as far as it takes to stop.
    if (speed > 0) {
      const look = (person.speed * person.speed) / (2 * BRAKE) + 0.25;
      ahead.x = p.x + Math.sin(person.yaw) * look;
      ahead.z = p.z + Math.cos(person.yaw) * look;
      this.world.resolve(ahead, BODY_RADIUS);
      const room = Math.hypot(ahead.x - p.x, ahead.z - p.z);
      // The speed from which steady braking, one frame at a time, stops just short of it.
      const left = Math.max(room - 0.015, 0);
      if (room < look - 0.005) speed = Math.min(speed, BRAKE * (Math.sqrt(dt * dt / 4 + (2 * left) / BRAKE) - dt / 2));
    }
    // Hurrying brakes a little harder, so it stops in about the same distance as walking.
    const rate = speed > person.speed ? 5.2 : person.speed > WALK ? 9 : BRAKE;
    person.speed += clamp(speed - person.speed, -rate * dt, rate * dt);
    if (person.speed < 0.002) { person.speed = 0; return; }
    const bx = p.x;
    const bz = p.z;
    p.x += Math.sin(person.yaw) * person.speed * dt;
    p.z += Math.cos(person.yaw) * person.speed * dt;
    for (const o of this.others) {
      const q = o.person.position;
      const dx = p.x - q.x;
      const dz = p.z - q.z;
      const d = Math.hypot(dx, dz);
      const min = BODY_RADIUS * 1.9;
      if (o !== this && d < min && d > 1e-5) {
        // Ease apart: having come to stand close, nobody is thrown clear in one frame.
        const apart = Math.min(min - d, (person.speed + 0.9) * dt);
        p.x += (dx / d) * apart;
        p.z += (dz / d) * apart;
        // Somebody straight ahead: slip past on the right instead of leaning on them.
        if (-(dx * Math.sin(person.yaw) + dz * Math.cos(person.yaw)) / d > 0.5) {
          const slip = Math.max(person.speed, 0.5) * 0.7 * dt;
          p.x -= Math.cos(person.yaw) * slip;
          p.z += Math.sin(person.yaw) * slip;
          // Going round takes no more speed than going on.
          const gone = Math.hypot(p.x - bx, p.z - bz);
          const most = Math.max(person.speed, 0.5) * dt;
          if (gone > most) { p.x = bx + ((p.x - bx) / gone) * most; p.z = bz + ((p.z - bz) / gone) * most; }
        }
      }
    }
    // Arriving at a working spot the body may stand closer to furniture than it walks past
    // it; leaving, it eases back out instead of being pushed out in one frame.
    const end = this.path[this.path.length - 1];
    const close = this.arrive !== null && (!end || (this.path.length === 1 && Math.hypot(end.x - p.x, end.z - p.z) < 0.35));
    this.squeeze = close ? WORK_ROOM : damp(this.squeeze, 1, 8, dt);
    this.world.resolve(p, BODY_RADIUS * this.squeeze);
    this.settle(dt);
    // Walking into a wall should look like stopping, not marching on the spot.
    const gone = Math.hypot(p.x - bx, p.z - bz) / Math.max(dt, 1e-5);
    // Stopped dead: the stride stops with the body. Slowed: it eases down to match.
    if (gone < person.speed * 0.25) person.speed = gone;
    else if (gone < person.speed * 0.75) person.speed = Math.max(gone, person.speed - 9 * dt);
  }
}

/**
 * Where to stand to work with the hands at `at`. Hands work best 0.25-0.45 m in front of
 * the chest and a little to the working hand's side, so a reach then needs the arm, not a
 * bow. Steps only closer than the given stand (at most 0.3 m), never into furniture. When
 * furniture is in the way, as round a table, nearby headings (up to about 35 degrees off)
 * are tried and the one that gets closest wins, turned so the target is beside the working
 * hand. Things out of arm's range, behind, or far to the side keep the given stand.
 * `avoid` is a fixed camera to keep out of the way of.
 */
export function workSpot(stand: { x: number; z: number; yaw: number }, at: { x: number; y: number; z: number }, side: 'L' | 'R', world: CollisionWorld, floor = 0, avoid?: { x: number; z: number }): { x: number; z: number; yaw: number } {
  const dx = at.x - stand.x;
  const dz = at.z - stand.z;
  const fore = dx * Math.sin(stand.yaw) + dz * Math.cos(stand.yaw);
  // Toward the person's right: right = (-cos yaw, 0, sin yaw).
  const across = -dx * Math.cos(stand.yaw) + dz * Math.sin(stand.yaw);
  if (fore < 0.15 || fore > 1.0 || Math.abs(across) > 0.45) return stand;
  const height = at.y - floor;
  // Lower targets want the body a touch closer, so the arm can hang down to them.
  const ahead = height > 1.0 ? 0.34 : height > 0.6 ? 0.31 : 0.29;
  const lateral = side === 'R' ? 0.09 : -0.09;
  const room = BODY_RADIUS * WORK_ROOM;
  const reach = Math.hypot(ahead, lateral);
  /** Where to stand along heading `yaw`, pushed clear of furniture. */
  const along = (yaw: number): { x: number; z: number; yaw: number } => {
    const fx = Math.sin(yaw);
    const fz = Math.cos(yaw);
    const p = { x: at.x - fx * ahead + fz * lateral, z: at.z - fz * ahead - fx * lateral };
    world.resolve(p, room);
    // Turned so the target sits beside the working hand from where the body really is.
    const d = Math.hypot(at.x - p.x, at.z - p.z);
    const face = Math.atan2(at.x - p.x, at.z - p.z) + Math.asin(clamp(lateral / Math.max(d, 0.1), -1, 1));
    return { x: p.x, z: p.z, yaw: face };
  };
  const now = Math.hypot(dx, dz);
  let best = stand;
  let score = now - reach;
  for (const turn of [0, -0.2, 0.2, -0.4, 0.4, -0.6, 0.6]) {
    const p = along(stand.yaw + turn);
    const d = Math.hypot(at.x - p.x, at.z - p.z);
    // Never more than 0.3 m from the given stand, never further from the target than it was.
    if (Math.hypot(p.x - stand.x, p.z - stand.z) > 0.42 || d > now) continue;
    // Keep out of a fixed camera's way: no closer to it than the given stand, nor than 0.7 m.
    if (avoid && Math.hypot(p.x - avoid.x, p.z - avoid.z) < Math.min(0.7, Math.hypot(stand.x - avoid.x, stand.z - avoid.z))) continue;
    const s = Math.abs(d - reach) + Math.abs(turn) * 0.05;
    if (s < score - 0.01 && world.isFree(p.x, p.z, room)) { best = p; score = s; }
    if (s < 0.02) break;
  }
  return best;
}
