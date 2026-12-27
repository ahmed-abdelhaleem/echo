import type { Person } from '../character/person';
import type { Walker } from '../play/walker';

/** Whom a motion moves: the body and the walker that has it when the motion lets go. */
export interface Mover { person: Person; walker: Walker }

/** Water as a swimmer needs it. Heights in metres, world space. */
export interface Water {
  /** Height of the surface, with its swell at time `t` seconds. */
  surfaceY(x: number, z: number, t: number): number;
  /** Depth of water over the bed, metres; 0 or less on dry ground. */
  depthAt(x: number, z: number): number;
  /** Living reef or anything else nobody may stand on: once swimming there she stays swimming. */
  alwaysSwim?(x: number, z: number): boolean;
  /** Shows the water line on a body and its clothes (`Water.body` in open/water.ts); gives back the undo. Water without it leaves bodies as they are. */
  body?(root: import('three').Object3D): () => void;
}

/** Ice as a skater needs it. */
export interface Ice {
  onIce(x: number, z: number): boolean;
  /** Height of the ice; 0 when left out. */
  height?(x: number, z: number): number;
  /** The rink's boards and anything else solid: pushes a round body of radius `r` at `p` back out. CollisionWorld fits. */
  boards: { resolve(p: { x: number; z: number }, r: number): void };
  /** Somebody else within `r` of (x, z): running into them faster than a fall's speed sits her down. */
  someoneAt?(x: number, z: number, r: number): boolean;
  /** Rubber mats by the rink where she walks in skates: slow, careful steps. */
  onMat?(x: number, z: number): boolean;
}

/** What a motion leaves behind in snow, sand or ice: the trail map's `stamp`. */
export type MarkKind = 'blade' | 'scrape' | 'fall' | 'sit';
export type Marks = (x: number, z: number, kind: MarkKind, dir: number) => void;

/** What a motion tells the sound: a stroke, a kick, a breath; a push, a stop, a fall. */
export type MotionEvent = 'stroke' | 'kick' | 'breath' | 'roll' | 'push' | 'scrape' | 'fall' | 'up';
export type MotionListener = (event: MotionEvent, strength: number) => void;

/** One fixed step for tests and labs; the game passes its own `dt`. */
export const STEP = 1 / 60;
