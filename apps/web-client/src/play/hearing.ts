import { Vector3, type Object3D } from 'three';
import { hearMotion } from '../audio/motion-sound';
import type { MotionListener } from '../motion/types';
import type { Place } from '../places/place';

/** Plays a one-shot at a point in the world: the game's `sound.play`. */
export type PlayAt = (name: string, at?: Vector3) => void;

/** Something with a motion's events: `SwimMotion`, `SkateMotion` (`listen` returns how to stop). */
export interface Listenable { listen(fn: MotionListener): () => void }
/** A donkey as heard: its feet tell when they land (`Donkey.onStep`). */
export interface Hooved { onStep: ((leg: never, at: Vector3, strength: number) => void) | null }
/** A cart as heard: its body is enough, the creak goes with the ground it covers. */
export interface Rolling { object: Object3D }

/** Metres a cart rolls between creaks: a little uneven, the same every run. */
const CREAK_EVERY = [1.3, 1.7, 1.1, 1.9, 1.5] as const;
/** Footfalls softer than this are not heard (a donkey shifting its weight). */
const HOOF_QUIET = 0.35;

/**
 * The one place where what moves in an open place is heard: the player's swimming and
 * skating, a donkey's hooves and a cart's creak. A place gets one from `openBuild` as
 * `b.hearing` and tells it about its animals (`b.hearing.donkey(d)`, `b.hearing.cart(c)`); the
 * game connects it to the sound when the place is shown and tells it which motion the player
 * is in. Nothing here plays until the game connects it, and nothing is heard twice.
 */
export class Hearing {
  private play: PlayAt | null = null;
  private readonly undo: (() => void)[] = [];
  private readonly carts: { c: Rolling; last: Vector3; rolled: number; n: number }[] = [];
  private motionOff: (() => void) | null = null;
  private motionOf: Listenable | null = null;
  /** Scratch for reading positions within one call. */
  private readonly at = new Vector3();

  /** The game hands over its sound (or null when the place is put away). */
  connect(play: PlayAt | null): void { this.play = play; }

  private readonly out: PlayAt = (name, at) => this.play?.(name, at);

  /** The player's way of moving now: its events play at the body. Null, or a motion with no events, stops. */
  motion(m: unknown, body: () => Vector3): void {
    const source = m && typeof (m as Listenable).listen === 'function' ? (m as Listenable) : null;
    if (source === this.motionOf) return;
    this.motionOff?.();
    this.motionOff = null;
    this.motionOf = source;
    if (source) this.motionOff = hearMotion(source, this.out, body);
  }

  /** Each hoof that lands is heard where it lands. Returns how to stop. */
  donkey(d: Hooved): () => void {
    const before = d.onStep;
    d.onStep = (leg, at, strength) => {
      before?.(leg, at, strength);
      if (strength >= HOOF_QUIET) this.out('hoof', at);
    };
    const stop = (): void => { d.onStep = before; };
    this.undo.push(stop);
    return stop;
  }

  /** A cart creaks every metre and a half or so of ground it covers. Returns how to stop. */
  cart(c: Rolling): () => void {
    const entry = { c, last: c.object.getWorldPosition(new Vector3()), rolled: 0, n: this.carts.length };
    this.carts.push(entry);
    const stop = (): void => { const i = this.carts.indexOf(entry); if (i >= 0) this.carts.splice(i, 1); };
    this.undo.push(stop);
    return stop;
  }

  /** A driver held up by somebody on foot sounds the horn, heard where the vehicle stands. */
  horn(x: number, y: number, z: number): void { this.out('horn', new Vector3(x, y, z)); }

  /** Every frame. */
  update(): void {
    for (const e of this.carts) {
      const p = e.c.object.getWorldPosition(this.at);
      const moved = Math.hypot(p.x - e.last.x, p.z - e.last.z);
      e.last.copy(p);
      // A jump (a cart put back at the start of its route) is not ground covered.
      if (moved > 3) continue;
      e.rolled += moved;
      const every = CREAK_EVERY[e.n % CREAK_EVERY.length];
      if (e.rolled >= every) { e.rolled -= every; e.n++; this.out('cart-creak', p.clone()); }
    }
  }

  /** Back to the start of a stretch: carts start their count again. */
  reset(): void {
    for (const e of this.carts) { e.c.object.getWorldPosition(e.last); e.rolled = 0; }
  }

  dispose(): void {
    this.motion(null, () => this.at);
    for (const u of this.undo.splice(0)) u();
    this.carts.length = 0;
    this.play = null;
  }
}

/** The place's hearing, if it was built with one (every open place is). */
export function hearingOf(place: Place | null | undefined): Hearing | null {
  const open = place?.open as { hearing?: Hearing } | undefined;
  return open?.hearing ?? null;
}
