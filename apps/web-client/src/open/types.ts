/**
 * Plain shapes every open place shares. Types only: Harbor's plan, crowd and lights
 * re-export them under their old names, and new places import them from here.
 *
 * Metres. +X is east, +Z is south.
 */
export interface Point { x: number; z: number }
export interface Rect { x0: number; x1: number; z0: number; z1: number }
/** Somewhere to stand, and the way to face there. */
export interface Stand { x: number; z: number; yaw: number }

/** A street is one straight run between two points; a coast road is a smooth curve through its points. */
export type RoadKind = 'street' | 'coast';
export interface Road {
  id: string;
  name: string;
  kind: RoadKind;
  /** Centre line. Streets are straight; the coast road is a smooth curve through these points. */
  points: Point[];
  /** Kerb to kerb. Traffic keeps right. */
  width: number;
  /** Width of the raised pavement on each side, 0 for none. */
  pavement: number;
}

/** Someone or something moving on the ground, for traffic to give way to and for people to step aside from. */
export interface Mover { x: number; z: number; vx: number; vz: number }

export type Signal = 'green' | 'yellow' | 'red';
/** Which way traffic is heading at a junction. */
export type Axis = 'x' | 'z';
