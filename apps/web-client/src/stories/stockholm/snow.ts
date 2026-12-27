import { BoxGeometry, ConeGeometry, CylinderGeometry, Matrix4, Mesh, TorusGeometry, Vector3 } from 'three';
import type { Person } from '../../character/person';
import { ball, palmOn, type Ground } from './kit';
import type { Props } from '../shared/kit';

/**
 * A snowball thrown by hand, for the children in sth-hat and anyone else who throws: snow
 * scooped off a bank's top at hand height (never off the ground: nobody bends for it), packed
 * at the chest, drawn back over the shoulder and let go. The ball flies a true arc to where it
 * was aimed and lands there at the given time. Driven by `update`; no clock of its own.
 */

const G = -9.8;
type Phase = 'idle' | 'scoop' | 'pack' | 'back' | 'out' | 'fly';
const LENGTH: Record<Phase, number> = { idle: 0, scoop: 0.55, pack: 0.5, back: 0.35, out: 0.14, fly: 0 };

const v = new Vector3();
const f = new Vector3();
const u = new Vector3();
const m = new Matrix4();

export class Throw {
  readonly ball: Mesh;
  phase: Phase = 'idle';
  private t = 0;
  private w = 0;
  private flight = 0.8;
  private readonly scoop = new Vector3();
  private readonly target = new Vector3();
  private readonly from = new Vector3();
  private readonly vel = new Vector3();
  private readonly hand = new Vector3();
  private readonly last = new Vector3();
  private land: ((at: Vector3) => void) | null = null;

  constructor(readonly who: Person, p: Props, readonly ground: Ground) {
    this.ball = p.solid([p.part(ball(0.055, 8, 6), 0xf2f5f8, 0, 0)]) as unknown as Mesh;
    this.ball.visible = false;
  }

  get busy(): boolean { return this.phase !== 'idle'; }
  /** True from the scoop until the ball leaves the hand. */
  get winding(): boolean { return this.phase !== 'idle' && this.phase !== 'fly'; }

  /** Scoop at `from` (a bank's top) and throw at `at`, landing after `flight` seconds. */
  start(from: Vector3, at: Vector3, flight = 0.8, land: ((at: Vector3) => void) | null = null): void {
    this.scoop.copy(from);
    this.target.copy(at);
    this.flight = flight;
    this.land = land;
    this.phase = 'scoop';
    this.t = 0;
    // The hand sets off from wherever it hangs now.
    this.who.object.updateMatrixWorld(true);
    this.last.setFromMatrixPosition(this.who.right.palmWorld(m));
  }

  stop(): void {
    this.phase = 'idle';
    this.ball.visible = false;
    this.land = null;
    this.t = 0;
  }

  /** Where the hand wants to be in this phase, as a point in the world. */
  private at(phase: Phase, out: Vector3): Vector3 {
    const p = this.who;
    const head = p.headPosition(v).y - p.position.y;
    const fx = Math.sin(p.yaw);
    const fz = Math.cos(p.yaw);
    // The holder's right, +X of holdMatrix: forward x up.
    const rx = -fz;
    const rz = fx;
    const put = (r: number, up: number, fw: number): Vector3 => out.set(p.position.x + rx * r + fx * fw, p.position.y + up, p.position.z + rz * r + fz * fw);
    if (phase === 'scoop') return out.copy(this.scoop);
    if (phase === 'pack') return put(0.08, head - 0.5, 0.26);
    if (phase === 'back') return put(0.27, head - 0.06, -0.16);
    return put(0.12, head - 0.16, 0.5);
  }

  update(dt: number): void {
    const p = this.who;
    if (this.phase === 'idle') {
      this.w = Math.max(0, this.w - dt * 3);
      if (this.w > 0) palmOn(p, 'R', this.hand, f.set(Math.sin(p.yaw), -0.5, Math.cos(p.yaw)), u.set(0, -1, 0), 'relaxed', this.w);
      return;
    }
    this.t += dt;
    if (this.phase === 'fly') {
      const t = Math.min(this.t, this.flight);
      this.ball.position.copy(this.from).addScaledVector(this.vel, t);
      this.ball.position.y += 0.5 * G * t * t;
      this.w = Math.max(0, this.w - dt * 3);
      if (this.w > 0) palmOn(p, 'R', this.hand, f.set(Math.sin(p.yaw), -0.5, Math.cos(p.yaw)), u.set(0, -1, 0), 'open', this.w);
      if (this.t >= this.flight) {
        this.ball.visible = false;
        const land = this.land;
        this.phase = 'idle';
        this.land = null;
        land?.(this.target);
      }
      return;
    }
    this.w = Math.min(1, this.w + dt * 4);
    const len = LENGTH[this.phase];
    const k = Math.min(this.t / len, 1);
    const e = k * k * (3 - 2 * k);
    // From where the hand was at the start of the phase to where it wants to be.
    this.at(this.phase, this.hand).lerpVectors(this.last, this.hand, e);
    const fx = Math.sin(p.yaw);
    const fz = Math.cos(p.yaw);
    if (this.phase === 'scoop') palmOn(p, 'R', this.hand, f.set(fx, -0.2, fz), u.set(0, -1, 0), 'plate', this.w);
    else if (this.phase === 'pack') palmOn(p, 'R', this.hand, f.set(-fz * 0.6 + fx * 0.4, 0.3, fx * 0.6 + fz * 0.4), u.set(fx, 0, fz), 'wrap', this.w);
    else if (this.phase === 'back') palmOn(p, 'R', this.hand, f.set(-fx * 0.3, 1, -fz * 0.3), u.set(fx, 0, fz), 'wrap', this.w);
    else palmOn(p, 'R', this.hand, f.set(fx, 0.1, fz), u.set(0, -1, 0), 'open', this.w);
    // The ball in the hand from the end of the scoop on.
    if (this.phase !== 'scoop' || k > 0.8) {
      this.ball.visible = true;
      p.object.updateMatrixWorld(true);
      this.ball.position.setFromMatrixPosition(p.right.palmWorld(m));
    }
    if (k < 1) return;
    const next: Record<Phase, Phase> = { idle: 'idle', scoop: 'pack', pack: 'back', back: 'out', out: 'fly', fly: 'idle' };
    this.last.copy(this.hand);
    this.phase = next[this.phase];
    this.t = 0;
    if (this.phase === 'fly') {
      // A true arc from the hand to the target, there at `flight` seconds.
      this.from.copy(this.ball.position);
      const T = this.flight;
      this.vel.subVectors(this.target, this.from).divideScalar(T);
      this.vel.y -= 0.5 * G * T;
    }
  }
}

/** A plough bank of grey snow: a long low mound, `top` m high at its middle, its long side along z. */
export function bank(p: Props, length: number, width: number, top: number): Mesh {
  // A plough bank, smoothed by days of wind and new snow: one long soft body, its top a little
  // flattened where the children have scooped it, two old rounded heaps along its back.
  const parts = [];
  const body = ball(1, 28, 16);
  body.scale(width / 2, top * 0.95, length / 2);
  parts.push(p.part(body, 0xe2e7ee, 0, 0));
  for (const [t, r, side] of [[-0.24, 0.42, 1], [0.2, 0.36, -1]] as const) {
    const g = ball(1, 18, 10);
    g.scale(r * 1.3, r * 0.6, r * 2.2);
    parts.push(p.part(g, 0xdde3ea, side * width * 0.12, top * 0.5, t * length));
  }
  return p.solid(parts) as unknown as Mesh;
}

/**
 * A snowman the children built beside the bank, a proper one: three packed balls, coal eyes and
 * buttons, a carrot nose, birch-twig arms, a knitted scarf and an old pot for a hat. And beside
 * him a snow lantern, a cone of snowballs with a candle lit inside. The base at y 0, facing +z.
 */
export function snowman(p: Props): Mesh {
  const parts = [];
  const white = 0xeef1f5;
  const shade = 0xe2e7ee;
  const balls: [number, number][] = [[0.42, 0.36], [0.3, 0.98], [0.21, 1.42]];
  for (const [i, [r, y]] of balls.entries()) {
    const g = ball(r, 22, 14);
    g.scale(1, 0.92, 1);
    parts.push(p.part(g, i % 2 ? shade : white, 0, y));
  }
  const coal = 0x1a1a1c;
  for (const sx of [-0.07, 0.07]) parts.push(p.part(ball(0.022, 6, 4), coal, sx, 1.48, 0.19));
  for (const [y, z] of [[0.86, 0.29], [1.0, 0.3], [1.14, 0.26], [0.5, 0.41]] as const) parts.push(p.part(ball(0.026, 6, 4), coal, 0, y, z));
  // The carrot, pointing out.
  const carrot = cone(0.03, 0.17);
  parts.push(p.part(carrot, 0xd8701e, 0, 1.43, 0.27, Math.PI / 2, 0, 0));
  // The scarf: a ring round the neck and a tail down the front.
  parts.push(p.part(torus(0.2, 0.045), 0xa8262b, 0, 1.24, 0, Math.PI / 2, 0, 0));
  parts.push(p.part(cube(0.08, 0.3, 0.03), 0xa8262b, 0.08, 1.1, 0.24, 0.25, 0, 0.12));
  // The pot for a hat, tipped back.
  parts.push(p.part(cylinder(0.13, 0.15, 0.17), 0x3a3d42, 0, 1.66, -0.02, -0.18, 0, 0));
  // Twig arms.
  for (const sx of [-1, 1]) {
    parts.push(p.part(cylinder(0.012, 0.018, 0.55), 0x4b3a2c, sx * 0.48, 1.12, 0, 0, 0, -sx * 1.0));
    parts.push(p.part(cylinder(0.008, 0.01, 0.16), 0x4b3a2c, sx * 0.66, 1.3, 0.02, 0, 0, -sx * 0.3));
  }
  // The snow lantern to his right: rings of snowballs, smaller as they go up, a candle inside.
  const lx = 0.85;
  const lz = 0.25;
  for (const [ring, n, r, y] of [[0, 8, 0.2, 0.06], [1, 7, 0.15, 0.17], [2, 5, 0.1, 0.27], [3, 1, 0, 0.35]] as const) {
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2 + ring * 0.4;
      parts.push(p.part(ball(0.065 - ring * 0.006, 10, 7), k % 2 ? white : shade, lx + Math.sin(a) * r, y, lz + Math.cos(a) * r));
    }
  }
  return p.solid(parts) as unknown as Mesh;
}

const cone = (r: number, h: number): ConeGeometry => new ConeGeometry(r, h, 8);
const torus = (r: number, t: number): TorusGeometry => new TorusGeometry(r, t, 6, 16);
const cube = (w: number, h: number, d: number): BoxGeometry => new BoxGeometry(w, h, d);
const cylinder = (rt: number, rb: number, h: number): CylinderGeometry => new CylinderGeometry(rt, rb, h, 10);

/** The height of such a bank's top at a point, from its middle, or 0 off it. */
export function bankTop(at: { x: number; z: number }, length: number, width: number, top: number, x: number, z: number): number {
  const a = (x - at.x) / (width / 2);
  const b = (z - at.z) / (length / 2);
  const r = 1 - a * a - b * b;
  return r > 0 ? top * Math.sqrt(r) : 0;
}
