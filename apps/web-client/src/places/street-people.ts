import { Matrix4, Mesh, MeshStandardMaterial, Object3D, PlaneGeometry, Vector3 } from 'three';
import { clone as cloneRig } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { angleTo, clamp } from '../character/clips';
import type { Timeline } from '../play/timeline';
import { palmAt } from '../world/build';
import { painted } from '../world/models';
import type { Actor } from './place';
import { HAND } from './street-props';
import { L } from './street-set';
import { BUS_DOOR, type Crossing, type Traffic } from './street-traffic';

export interface Pt { x: number; z: number }

const v = new Vector3();
const w = new Vector3();

/** A walking line with arc lengths, so progress along it can be measured. */
export class Line {
  readonly s: number[] = [0];
  constructor(readonly p: Pt[]) {
    for (let i = 1; i < p.length; i++) this.s.push(this.s[i - 1] + Math.hypot(p[i].x - p[i - 1].x, p[i].z - p[i - 1].z));
  }

  get length(): number { return this.s[this.s.length - 1]; }

  at(s: number, out: Pt = { x: 0, z: 0 }): Pt & { dx: number; dz: number } {
    const k = clamp(s, 0, this.length);
    let i = 1;
    while (i < this.p.length - 1 && this.s[i] < k) i++;
    const a = this.p[i - 1];
    const b = this.p[i];
    const len = Math.max(this.s[i] - this.s[i - 1], 1e-6);
    const t = (k - this.s[i - 1]) / len;
    out.x = a.x + (b.x - a.x) * t;
    out.z = a.z + (b.z - a.z) * t;
    return Object.assign(out, { dx: (b.x - a.x) / len, dz: (b.z - a.z) / len });
  }

  /** Progress of the nearest point, and the signed distance to the right of the line. */
  project(x: number, z: number, from = 0, to = Infinity): { s: number; side: number; d: number } {
    let best = { s: 0, side: 0, d: Infinity };
    for (let i = 1; i < this.p.length; i++) {
      if (this.s[i] < from || this.s[i - 1] > to) continue;
      const a = this.p[i - 1];
      const b = this.p[i];
      const len = this.s[i] - this.s[i - 1];
      const dx = (b.x - a.x) / len;
      const dz = (b.z - a.z) / len;
      const t = clamp((x - a.x) * dx + (z - a.z) * dz, 0, len);
      const px = a.x + dx * t;
      const pz = a.z + dz * t;
      const d = Math.hypot(x - px, z - pz);
      // Right of travel is (-dz, dx) rotated for this game's axes: (-cos, sin) of the heading.
      if (d < best.d) best = { s: this.s[i - 1] + t, side: (x - px) * -dz + (z - pz) * dx, d };
    }
    return best;
  }

  /** Arc length of a corner point. */
  sAt(i: number): number { return this.s[i]; }
}

/** Steer an actor toward a point at a chosen speed; returns the remaining distance. */
function steerTo(a: Actor, x: number, z: number, speed: number, dt: number, stopWithin = 0.12): number {
  const p = a.person.position;
  const dx = x - p.x;
  const dz = z - p.z;
  const d = Math.hypot(dx, dz);
  if (d < stopWithin) { a.walker.burden = 1; a.walker.steer(0, 0, false, dt); return d; }
  // Ease in so arrival is a stop, not a collision with the spot.
  const want = Math.min(speed, Math.sqrt(2 * 1.6 * Math.max(d - stopWithin * 0.5, 0)) + 0.15);
  a.walker.burden = want / 1.5;
  a.walker.steer(dx / d, dz / d, false, dt);
  return d;
}

function face(a: Actor, yaw: number, dt: number): boolean {
  const off = angleTo(a.person.yaw, yaw);
  if (Math.abs(off) < 0.04) { a.walker.steer(0, 0, false, dt); return true; }
  // Turning on the spot: a tiny step in the new direction, held to almost nothing.
  a.walker.burden = 0.05;
  a.walker.steer(Math.sin(yaw), Math.cos(yaw), false, dt);
  return false;
}

/** Along the bus from its middle to the front door, in its own frame. */

/** Where people wait to cross. */
export const KERB = { nearX: L.crossing.x - 0.3, near: L.near.z0 + 0.42, far: L.far.z1 - 0.42 };

export type VisitorMode = 'wait' | 'talk' | 'escort' | 'alone' | 'stop' | 'board' | 'gone';

/** The visitor and their evening: waiting at the wrong stop, then (one way or another) the right bus. */
export class Visitor {
  mode: VisitorMode = 'wait';
  readonly home: Pt & { yaw: number };
  readonly line: Line;
  private progress = 0;
  private lateral = 0;
  private idle = 0;
  private stuck = 0;
  private lastPlayer = 0;
  private hurry = 1.5;
  private boardStep = 0;
  private standIn: Object3D | null = null;
  private boardTime = 0;
  private busy = false;
  private readonly head = new Vector3();
  private readonly gaze = new Vector3();
  readonly paper: Mesh;
  /** True once the visitor reached the far kerb, so the bus can be sent for. */
  crossed = false;
  thanked = false;
  private committed = false;
  private readonly kerbS: number;
  private readonly farS: number;

  constructor(
    readonly actor: Actor, private readonly noor: Actor, private readonly crossing: Crossing, private readonly bus: Traffic['bus'],
    private readonly time: Timeline, private readonly route: Vector3[], readonly mapAt: Vector3,
  ) {
    this.home = { x: 0.12, z: 2.16, yaw: Math.atan2(mapAt.x - 0.12, mapAt.z - 2.16) };
    const points: Pt[] = [
      { x: this.home.x, z: this.home.z }, { x: 1.6, z: 2.25 }, { x: KERB.nearX, z: KERB.near },
      { x: KERB.nearX, z: KERB.far }, { x: 2.55, z: -4.45 }, { x: -1.0, z: -4.45 }, { x: L.farShelter.x0 + 0.45, z: -4.32 },
    ];
    this.line = new Line(points);
    this.kerbS = this.line.sAt(2);
    this.farS = this.line.sAt(3);
    // A folded slip with an address, held between thumb and fingers.
    const slip = painted(160, 224, (c) => {
      c.fillStyle = '#efe9da';
      c.fillRect(0, 0, 160, 224);
      c.strokeStyle = '#c9c0ad';
      c.beginPath();
      c.moveTo(0, 112);
      c.lineTo(160, 112);
      c.stroke();
      c.fillStyle = '#26303c';
      c.font = `28px ${HAND}`;
      c.fillText('14 Saltmarsh', 12, 60);
      c.fillText('Lane', 12, 92);
      c.font = `22px ${HAND}`;
      c.fillText('bus 7 →', 12, 160);
    });
    this.paper = new Mesh(new PlaneGeometry(0.075, 0.105), new MeshStandardMaterial({ map: slip, roughness: 0.85, side: 2 }));
    this.paper.castShadow = true;
    const hand = actor.person.left;
    this.paper.matrixAutoUpdate = false;
    this.paper.matrix.copy(hand.palm).multiply(new Matrix4().makeTranslation(0.0, 0.055, 0.03));
    hand.bone.add(this.paper);
  }

  get atStop(): boolean { return this.mode === 'stop' || this.mode === 'board' || this.mode === 'gone'; }

  /** Gone ahead because Noor did not keep up. */
  get onTheirOwn(): boolean { return this.mode === 'alone' && !this.crossed; }

  get gone(): boolean { return this.mode === 'gone'; }

  /** Out of time: put them at the stop, so the story can always finish. */
  finish(): void {
    const end = this.line.p[this.line.p.length - 1];
    this.actor.walker.cancel();
    this.actor.person.place(end.x, end.z, 0.15);
    this.mode = 'stop';
  }

  reset(): void {
    this.mode = 'wait';
    this.progress = 0;
    this.lateral = 0;
    this.idle = 0;
    this.stuck = 0;
    this.crossed = false;
    this.thanked = false;
    this.committed = false;
    this.boardStep = 0;
    this.boardTime = 0;
    this.busy = false;
    this.dropStandIn();
    this.bus.boarding = false;
    const a = this.actor;
    a.hands.reset();
    a.walker.cancel();
    a.walker.burden = 1;
    a.person.stopActs(0.01);
    a.person.object.visible = true;
    a.person.place(this.home.x, this.home.z, this.home.yaw);
    a.person.lookTarget = this.gaze.copy(this.mapAt);
  }

  /** Turn to Noor and explain, paper in hand. */
  async talk(): Promise<void> {
    this.mode = 'talk';
    const a = this.actor;
    a.person.play('m_gestic_talk_neutral_01', { loop: true, upperBody: true, fade: 0.6, from: 3 });
    const hold = (): Matrix4 => {
      const yaw = a.person.yaw;
      const p = new Vector3(a.person.position.x + Math.sin(yaw) * 0.3 - Math.cos(yaw) * -0.1, a.person.position.y + 1.18, a.person.position.z + Math.cos(yaw) * 0.3 + Math.sin(yaw) * -0.1);
      return palmAt(p, new Vector3(Math.sin(yaw) * 0.4, 1, Math.cos(yaw) * 0.4), new Vector3(Math.sin(yaw), 0.6, Math.cos(yaw)));
    };
    await a.hands.reach('L', hold, new Vector3(0, -1, 0), 'plate', { seconds: 0.9 }).catch(() => 0);
  }

  /** A small nod: the gaze dips and comes back. */
  async nod(): Promise<void> {
    const a = this.actor;
    const base = (a.person.lookTarget ?? this.head).clone();
    const eye = a.person.headPosition(new Vector3());
    const reach = base.distanceTo(eye);
    await this.time.run(0.9, (k) => {
      const dip = Math.sin(Math.PI * Math.min(k * 2, 1)) * 0.6 + Math.sin(Math.PI * Math.max(k * 2 - 1, 0)) * 0.35;
      a.person.lookTarget = this.gaze.copy(base).setY(base.y - dip * reach * 0.35);
    }).catch(() => {});
    a.person.lookTarget = this.gaze.copy(base);
  }

  /** Put the paper away and stop gesturing. */
  async endTalk(): Promise<void> {
    const a = this.actor;
    a.person.stopActs(0.6);
    if (a.person.arms.L.weight > 0.01) await a.hands.letGo('L', new Vector3(0, -1, 0), 0.6).catch(() => {});
  }

  /** Walk over beside Noor, at Noor's pace. */
  escort(): void { this.mode = 'escort'; this.progress = this.line.project(this.actor.person.position.x, this.actor.person.position.z).s; this.lastPlayer = 0; this.idle = 0; }

  /** Go on alone, a little quicker than a stroll. */
  alone(hurry = 1.75): void { this.mode = 'alone'; this.hurry = hurry; this.progress = this.line.project(this.actor.person.position.x, this.actor.person.position.z).s; }

  update(dt: number, now: number): void {
    const a = this.actor;
    const p = a.person.position;
    const me = this.noor.person;
    me.headPosition(this.head);
    const near = Math.hypot(me.position.x - p.x, me.position.z - p.z);

    if (this.mode === 'wait') {
      a.walker.steer(0, 0, false, dt);
      // Looks at the map, at Noor when she comes close, and now and then traces the old route.
      a.person.lookTarget = this.gaze.copy(near < 2.6 ? this.head : this.mapAt);
      if (!this.busy && near > 3.2 && now % 11 < dt * 1.5 && now > 2) void this.trace();
      if (!this.busy && near > 2.6 && now % 17 > 8 && now % 17 < 8 + dt * 1.5) a.person.play('m_idle_neutral_02', { fade: 0.8, from: 4 });
      return;
    }
    if (this.mode === 'talk') {
      a.walker.steer(0, 0, false, dt);
      face(a, Math.atan2(me.position.x - p.x, me.position.z - p.z), dt);
      a.person.lookTarget = this.gaze.copy(this.head);
      return;
    }
    if (this.mode === 'escort' || this.mode === 'alone') {
      const line = this.line;
      const mine = line.project(p.x, p.z, this.progress - 2, this.progress + 3);
      let goal: number;
      let speed: number;
      if (this.mode === 'escort') {
        const them = line.project(me.position.x, me.position.z, this.progress - 4, this.progress + 8);
        // Progress follows Noor; the visitor never walks backward and keeps beside her.
        if (them.s > this.lastPlayer + 0.05) { this.lastPlayer = them.s; this.idle = 0; } else this.idle += dt;
        goal = Math.max(this.progress, Math.min(them.s + 0.15, line.length));
        const side = them.d < 1.6 ? them.side : 0;
        const wanted = side > 0 ? side - 0.72 : side + 0.72;
        this.lateral += (clamp(wanted, -0.6, 0.6) - this.lateral) * Math.min(1, dt * 2.5);
        const gap = Math.hypot(me.position.x - p.x, me.position.z - p.z);
        speed = clamp(me.speed + (gap - 0.9) * 1.4, 0, 2.2);
        if (them.s < mine.s - 0.6) speed = 0;
        // Left behind for too long, or nearly there: carry on to the stop.
        if (this.idle > 22 || gap > 14 || (this.crossed && them.s > line.length - 3.2)) this.alone(1.4);
      } else {
        goal = line.length;
        speed = this.hurry;
        this.lateral *= 1 - Math.min(1, dt * 2);
      }
      // Red man: wait at the kerb unless already out on the road.
      if (mine.s > this.kerbS + 0.05) this.committed = true;
      if (!this.committed && !this.crossing.mayStart) {
        goal = Math.min(goal, this.kerbS);
        if (mine.s > this.kerbS - 1.2) this.crossing.requested = true;
      }
      if (mine.s > this.farS - 0.3) this.crossed = true;
      this.progress = Math.max(this.progress, Math.min(goal, mine.s + 1.2));
      const t = line.at(Math.min(goal, mine.s + 0.9));
      const lat = mine.s > this.kerbS - 0.5 && mine.s < this.farS + 0.5 ? this.lateral * 0.5 : this.lateral;
      const tx = t.x - t.dz * lat;
      const tz = t.z + t.dx * lat;
      const end = goal >= line.length - 0.01;
      const left = steerTo(a, tx, tz, speed, dt, end ? 0.1 : 0.05);
      const atKerb = goal === this.kerbS && mine.s > this.kerbS - 0.4;
      a.person.lookTarget = this.gaze.copy(atKerb ? v.set(KERB.nearX - 3, 1.2, 0.25) : this.mode === 'escort' && speed === 0 ? this.head : v.set(tx, 1.5, tz).addScaledVector(w.set(t.dx, 0, t.dz), 3));
      if (end && left < 0.15 && mine.s > line.length - 0.4) { this.mode = 'stop'; a.walker.burden = 1; }
      this.stuck = a.person.speed < 0.05 && speed > 0.2 && !atKerb ? this.stuck + dt : 0;
      return;
    }
    if (this.mode === 'stop') {
      // Face the road and watch for the bus.
      face(a, 0.15, dt);
      a.person.lookTarget = this.gaze.copy(this.bus.state === 'away' ? v.set(12, 1.5, -2) : this.bus.group.position.clone().setY(2));
      if (this.bus.state === 'stopped' && this.bus.open > 0.9 && !this.busy) void this.board();
      return;
    }
    if (this.mode === 'board') {
      if (this.boardStep === 1) {
        const d = steerTo(a, this.bus.door.x, this.bus.door.z, 1.2, dt, 0.08);
        a.person.lookTarget = this.gaze.copy(this.bus.door).setY(1.6);
        if (d < 0.12 || this.stuck > 1.5) { this.boardStep = 2; this.boardTime = 0; }
        this.stuck = a.person.speed < 0.05 ? this.stuck + dt : 0;
      } else if (this.boardStep === 2 || this.boardStep === 3) {
        // Up the step through the door, then a pace down the aisle.
        this.boardTime += dt;
        this.bus.boarding = true;
        const inside = this.boardStep === 2 ? this.bus.toWorld(-0.55, BUS_DOOR, v) : this.bus.toWorld(-0.2, BUS_DOOR - 0.75, v);
        const d = steerTo(a, inside.x, inside.z, 0.75, dt, 0.06);
        a.person.lookTarget = this.gaze.copy(this.bus.toWorld(0, BUS_DOOR - 4, w)).setY(1.7);
        if (d < 0.1 || this.boardTime > 2.6) {
          if (this.boardStep === 2) { this.boardStep = 3; this.boardTime = 0; return; }
          this.aboard();
        }
      } else a.walker.steer(0, 0, false, dt);
      return;
    }
    if (this.mode === 'gone' && this.standIn && this.bus.state === 'away') this.dropStandIn();
    a.walker.steer(0, 0, false, dt);
  }

  /**
   * Aboard: the visitor rides on as a still figure standing in the aisle, posed as they
   * were, and the live body is put away.
   */
  private aboard(): void {
    const a = this.actor;
    const bus = this.bus.group;
    bus.updateMatrixWorld(true);
    a.person.object.updateMatrixWorld(true);
    const copy = cloneRig(a.person.object);
    new Matrix4().copy(bus.matrixWorld).invert().multiply(a.person.object.matrixWorld).decompose(copy.position, copy.quaternion, copy.scale);
    bus.add(copy);
    this.standIn = copy;
    a.person.object.visible = false;
    a.person.place(-30, -30, 0);
    this.bus.boarding = false;
    this.mode = 'gone';
    this.boardStep = 4;
  }

  private dropStandIn(): void {
    this.standIn?.removeFromParent();
    this.standIn = null;
  }

  /** Run a finger down yesterday's route. */
  private async trace(): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    const a = this.actor;
    const along = (s: number): Vector3 => {
      const k = clamp(s, 0, 1) * (this.route.length - 1);
      const i = Math.min(Math.floor(k), this.route.length - 2);
      const onMap = this.route[i].clone().lerp(this.route[i + 1], k - i);
      // The map is a step away: the finger follows the line in the air, just short of the glass.
      const p = a.person.position;
      // Only as far as an arm goes standing upright.
      const far = Math.hypot(onMap.x - p.x, onMap.z - p.z);
      const reach = Math.min(far * 0.68, 0.46) / Math.max(far, 0.01);
      return onMap.set(p.x + (onMap.x - p.x) * reach, Math.max(onMap.y, p.y + 1.08), p.z + (onMap.z - p.z) * reach);
    };
    let s = 0.35;
    const target = (): Matrix4 => {
      const p = along(s);
      const toward = this.mapAt.clone().sub(a.person.position).setY(0.15).normalize();
      return palmAt(p, toward, new Vector3(0, -1, 0).addScaledVector(toward, -0.3));
    };
    try {
      await a.hands.reach('R', target, new Vector3(0, -1, 0), 'point', { seconds: 0.9 });
      await this.time.run(2.4, (k) => {
        if (this.mode !== 'wait') return;
        s = 0.35 + k * 0.65;
        a.person.arms.R.palm.copy(target());
      });
      await a.hands.letGo('R', new Vector3(0, -1, 0), 0.6);
    } catch { /* cancelled by a restart */ }
    this.busy = false;
  }

  /** A small thank-you toward Noor, then up the steps. */
  private async board(): Promise<void> {
    this.busy = true;
    this.mode = 'board';
    const a = this.actor;
    const me = this.noor.person;
    const p = a.person.position;
    try {
      if (Math.hypot(me.position.x - p.x, me.position.z - p.z) < 9) {
        const yaw = Math.atan2(me.position.x - p.x, me.position.z - p.z);
        await this.time.until(() => face(a, yaw, 1 / 30), 1.2);
        a.person.lookTarget = this.gaze.copy(this.head);
        const wave = (): Matrix4 => {
          const y = a.person.yaw;
          const at = new Vector3(p.x + Math.sin(y) * 0.28 - Math.cos(y) * 0.2, p.y + 1.42, p.z + Math.cos(y) * 0.28 + Math.sin(y) * 0.2);
          return palmAt(at, new Vector3(0, 1, 0), new Vector3(Math.sin(y), 0, Math.cos(y)));
        };
        await a.hands.reach('R', wave, new Vector3(0, -1, 0), 'open', { seconds: 0.7 });
        this.thanked = true;
        await this.time.wait(0.8);
        await a.hands.letGo('R', new Vector3(0, -1, 0), 0.5);
      }
      this.thanked = true;
    } catch { /* cancelled */ }
    this.boardStep = 1;
    this.busy = false;
  }
}

/** Somebody pacing the street while they wait for a friend, crossing on the green. */
export class Passerby {
  private leg = 0;
  private pause = 0;
  private started = false;
  private readonly gaze = new Vector3();
  private readonly legs: { to: Pt; yaw?: number; look?: Vector3; wait?: number; cross?: boolean }[];

  constructor(readonly actor: Actor, private readonly crossing: Crossing) {
    const x = L.crossing.x + 0.35;
    this.legs = [
      { to: { x: -12.6, z: 4.25 }, yaw: 0, look: new Vector3(-9.5, 1.3, 5.2), wait: 4.5 },
      { to: { x: -3.6, z: 4.5 } },
      { to: { x: 1.6, z: 4.4 } },
      { to: { x, z: KERB.near }, cross: true },
      { to: { x, z: KERB.far } },
      { to: { x: 1.0, z: -4.55 } },
      { to: { x: 0.4, z: -5.65 }, yaw: Math.PI, look: new Vector3(0.5, 1.2, -6.6), wait: 3.5 },
      { to: { x: 2.6, z: -4.55 } },
      { to: { x, z: KERB.far }, cross: true },
      { to: { x, z: KERB.near } },
      { to: { x: 1.6, z: 4.4 } },
      { to: { x: -3.6, z: 4.5 } },
    ];
  }

  reset(): void {
    const a = this.actor;
    a.walker.cancel();
    a.hands.reset();
    a.person.stopActs(0.01);
    this.leg = 1;
    this.pause = 0;
    this.started = false;
    a.person.place(-9.5, 4.45, Math.PI / 2);
    a.person.lookTarget = null;
  }

  update(dt: number): void {
    const a = this.actor;
    const leg = this.legs[this.leg];
    if (this.pause > 0) {
      this.pause -= dt;
      if (leg.yaw !== undefined) face(a, leg.yaw, dt); else a.walker.steer(0, 0, false, dt);
      a.person.lookTarget = leg.look ? this.gaze.copy(leg.look) : null;
      if (this.pause <= 0) this.leg = (this.leg + 1) % this.legs.length;
      return;
    }
    const prev = this.legs[(this.leg + this.legs.length - 1) % this.legs.length];
    // Leaving a kerb needs the green man.
    if (prev.cross && !this.started && this.crossing.mayStart) this.started = true;
    if (prev.cross && !this.started) {
      this.crossing.requested = true;
      a.walker.steer(0, 0, false, dt);
      a.person.lookTarget = this.gaze.set(L.crossing.x, 2.4, prev.to.z < 0 ? L.near.z0 + 0.4 : L.far.z1 - 0.4);
      return;
    }
    const onRoad = prev.cross || this.legs[(this.leg + this.legs.length - 2) % this.legs.length].cross;
    const d = steerTo(a, leg.to.x, leg.to.z, onRoad ? 1.55 : 1.3, dt, leg.wait ? 0.1 : 0.35);
    a.person.lookTarget = null;
    if (d < (leg.wait ? 0.12 : 0.4)) {
      if (leg.wait) this.pause = leg.wait; else this.leg = (this.leg + 1) % this.legs.length;
      this.started = false;
    }
  }
}
