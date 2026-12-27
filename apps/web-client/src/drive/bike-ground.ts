import type { StepSurface } from '../places/place';
import { BIKE_TOP } from './bike-physics';

/** A bicycle's top speed on each kind of ground, m/s; the full speed on anything not listed. */
const TOP: Partial<Record<StepSurface, number>> = { wood: 2.6, grass: 3.6, gravel: 5, sand: 2.4, snow: 3.2, ice: 3, shallows: 1.6, salt: 5 };

/** Top speed by what is under the wheels: slowly on a pier's boards, gently on grass. `surface` is the place's own. */
export const bikeTop = (surface: (x: number, z: number) => StepSurface) => (x: number, z: number): number => TOP[surface(x, z)] ?? BIKE_TOP;
