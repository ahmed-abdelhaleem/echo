import { Vector3 } from 'three';
import type { Motion } from '../places/place';
import { ramp, SIDES } from './carriage';
import { FLAT_HAND, SWIM, SwimMotion, type SwimOptions } from './swim';
import type { Mover, Water } from './types';

/** The depths of design 1.5, metres of water over the bed. */
export const DEPTH = {
  /** Up to here she walks, with splashing steps. */
  walk: 0.45,
  /** Deeper than this for `swimAfter` seconds she leans forward and swims. */
  swim: 1.05,
  swimAfter: 0.4,
  /** Over sand, shallower than this she stands up again. */
  stand: 0.95,
  /** From here the hands rest on the surface as she wades. */
  hands: 0.6,
} as const;

/** Slowest a wading walk gets, as a share of a walk, with the water at the chest. */
const WADE_DRAG = 0.55;

/**
 * Everything one body does in water, chosen by depth: walking, wading (slower, hands trailing
 * on the surface), swimming, floating. The place calls `update(dt)` every frame and returns
 * what it gives from `motionFor`. Over anything `alwaysSwim` (living reef) she never stands:
 * she goes on swimming whatever the depth.
 */
export class WaterBody {
  readonly swim: SwimMotion;
  /** The motion holding the body now, or null while she walks or wades. */
  motion: Motion | null = null;
  private deep = 0;
  private readonly palm = new Vector3();
  private readonly along = new Vector3();
  private readonly face = new Vector3(0, -1, 0);
  private readonly pole = new Vector3();
  private trailing = false;
  private leaning = false;
  private time = 0;
  /** The undo of the water line on her body and clothes while she is in or near the water; null on dry land. */
  private wetLook: (() => void) | null = null;
  private dry = 0;

  constructor(readonly who: Mover, readonly water: Water, readonly options: SwimOptions = {}) {
    this.swim = new SwimMotion(who, water, options);
  }

  /** Depth of water where the body is now. */
  depth(): number {
    const p = this.who.person.position;
    return this.water.depthAt(p.x, p.z);
  }

  /** May she stand at (x, z)? Not over reef, and not deeper than standing depth. */
  canStand(x: number, z: number): boolean {
    return !this.water.alwaysSwim?.(x, z) && this.water.depthAt(x, z) < DEPTH.stand;
  }

  update(dt: number): Motion | null {
    this.time += dt;
    const p = this.who.person.position;
    const d = this.depth();
    // In the water her legs and clothes show the water line; a few seconds after she is out (and
    // has perhaps changed what she wears) they are her own again.
    if (d > 0.02 || this.motion) {
      this.dry = 0;
      if (!this.wetLook && this.water.body) this.wetLook = this.water.body(this.who.person.object);
    } else if (this.wetLook && (this.dry += dt) > 3) { this.wetLook(); this.wetLook = null; }
    if (this.motion) {
      const at = this.swim.pelvis;
      const ground = this.canStand(at.x, at.z);
      // A buoyant body lies back for as long as it is in the water (the swim rolls it back at
      // dt / SWIM.roll a frame). Over standing depth she rolls up out of it instead, in about
      // SWIM.rise seconds, onto her feet: the floating share goes down by the swim's roll plus a
      // rise, whichever order the swim and this update run in. Swimming out again, the swim
      // lays her back down. (Alternative considered: a flag on SwimMotion; kept here so the
      // swim's own rules are untouched.)
      if (ground && this.options.buoyant && this.swim.floating > 0) {
        this.swim.floating = Math.max(0, this.swim.floating - dt * (1 / SWIM.roll + 1 / SWIM.rise));
      }
      // Floating on her back she rolls over before standing; never on reef.
      if (this.swim.floating === 0 && ground) {
        this.swim.release();
        this.motion = null;
        this.deep = 0;
      } else return this.motion;
    }
    const reef = this.water.alwaysSwim?.(p.x, p.z) ?? false;
    this.deep = d > DEPTH.swim || (reef && d > 0.3) ? this.deep + dt : 0;
    if (this.deep >= DEPTH.swimAfter || (reef && d > 0.3)) {
      this.dropHands();
      this.swim.begin();
      this.motion = this.swim;
      return this.motion;
    }
    this.wade(d);
    return null;
  }

  /** Give the body back on dry land or for good: stop swimming and drop the hands. */
  release(): void {
    this.swim.release();
    this.motion = null;
    this.dropHands();
    this.who.walker.drag = 1;
    this.wetLook?.();
    this.wetLook = null;
  }

  /** Slower with depth, and the hands rest on the water once it is high enough. */
  private wade(d: number): void {
    const { person, walker } = this.who;
    walker.drag = 1 - (1 - WADE_DRAG) * ramp(d, DEPTH.walk, DEPTH.swim);
    const k = ramp(d, DEPTH.hands, DEPTH.hands + 0.2) * 0.92;
    // Pushing through deep water she leans into it.
    const lean = 0.14 * ramp(d, DEPTH.hands, DEPTH.swim) * Math.min(1, person.speed / 0.5);
    if (lean > 0.001 || this.leaning) { person.lean = lean; this.leaning = lean > 0.001; }
    if (k < 0.01) { this.dropHands(); return; }
    this.trailing = true;
    const yaw = person.yaw;
    const fx = Math.sin(yaw);
    const fz = Math.cos(yaw);
    const p = person.position;
    const surface = this.water.surfaceY(p.x, p.z, this.options.clock?.() ?? 0);
    for (const side of SIDES) {
      // Out to the side and a little forward, on the water, fingers out and forward.
      const out = side === 'L' ? 1 : -1;
      const lx = Math.cos(yaw) * out;
      const lz = -Math.sin(yaw) * out;
      // Each hand rides the water beside her, giving a little with her steps, opposite the leg.
      const sway = Math.sin(this.time * 3.1 + (side === 'L' ? 0 : Math.PI)) * 0.05 * Math.min(1, person.speed);
      const wide = 0.36 + 0.06 * ramp(d, DEPTH.hands + 0.2, DEPTH.swim);
      this.palm.set(p.x + lx * wide + fx * (0.2 + sway), surface + 0.015, p.z + lz * wide + fz * (0.2 + sway));
      this.along.set(lx * 0.45 + fx, 0, lz * 0.45 + fz);
      this.pole.set(lx - fx * 0.7, -0.35, lz - fz * 0.7);
      this.swim.carriage.palmWorld(side, k, this.palm, this.along, this.face, this.pole, FLAT_HAND, 0.8);
    }
  }

  private dropHands(): void {
    if (this.leaning) { this.who.person.lean = 0; this.leaning = false; }
    if (!this.trailing) return;
    this.trailing = false;
    this.swim.carriage.freeArms();
  }
}
