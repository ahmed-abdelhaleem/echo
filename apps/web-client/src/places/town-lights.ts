import type { Axis, Signal } from '../open/types';
import { JUNCTIONS } from './town-plan';

/**
 * Traffic lights at the junctions with `lights: true`. One fixed cycle per junction:
 * the east-west street gets green 9 s, yellow 2 s, all red 1 s, then the north-south
 * street gets the same. Pure function of time, so cars, people and the lamp heads agree.
 */
export type { Axis, Signal } from '../open/types';

export const GREEN = 9;
export const YELLOW = 2;
export const ALL_RED = 1;
export const CYCLE = 2 * (GREEN + YELLOW + ALL_RED);

/** Junctions are offset so the two sets of lights are not in step. */
const offset = (j: { x: number; z: number }): number => (j.x > 0 ? CYCLE / 2 - 3 : 0);

/** The junction with lights nearest to (x, z) within `reach` metres, or undefined. */
export function lightsNear(x: number, z: number, reach = 12): { x: number; z: number } | undefined {
  let best: { x: number; z: number } | undefined;
  let d = reach;
  for (const j of JUNCTIONS) {
    if (!j.lights) continue;
    const e = Math.hypot(j.x - x, j.z - z);
    if (e < d) { d = e; best = j; }
  }
  return best;
}

/** What the light shows at junction `j` for traffic moving along `axis`, `now` seconds in. */
export function signalAt(j: { x: number; z: number }, axis: Axis, now: number): Signal {
  const t = ((((now + offset(j)) % CYCLE) + CYCLE) % CYCLE) - (axis === 'x' ? 0 : CYCLE / 2);
  const k = t < 0 ? t + CYCLE : t;
  return k < GREEN ? 'green' : k < GREEN + YELLOW ? 'yellow' : 'red';
}

/** Whether pedestrians may cross the street that runs along `axis` (its traffic is held). */
export function walkAt(j: { x: number; z: number }, axis: Axis, now: number): boolean {
  return signalAt(j, axis, now) === 'red';
}

/** Seconds until traffic along `axis` next turns green (0 while green). */
export function untilGreen(j: { x: number; z: number }, axis: Axis, now: number): number {
  if (signalAt(j, axis, now) === 'green') return 0;
  const t = ((((now + offset(j)) % CYCLE) + CYCLE) % CYCLE) - (axis === 'x' ? 0 : CYCLE / 2);
  const k = t < 0 ? t + CYCLE : t;
  return CYCLE - k;
}
