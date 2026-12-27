import type { BeatId, Hour } from '../../play/beats';
import type { Layer } from '../layer';
import type { Bed } from '../outdoor';
import { beds, bells, bladeHiss, fire, floes, lapping, people, snowCity, traffic, waltz, wind } from '../voices';

/**
 * Gamla stan on the shortest day (design 3.6): the hush of a snowy city, footsteps and voices
 * in the lanes and round the market, the ring road's tyres on wet setts, ice floes knocking
 * along the quays, the fire barrels, church bells on the hour from Storkyrkan and Tyska
 * kyrkan, and over the rink blades and a waltz from a speaker. The snow thickens the hush from
 * the second stretch on.
 *
 * Points are copied from src/places/stockholm/plan.ts (kept here so the sound does not load the world).
 */
const LANES = { line: [{ x: -40, z: -96 }, { x: -40, z: 92 }, { x: 45, z: 92 }, { x: 45, z: -96 }, { x: -40, z: -96 }], reach: 30, full: 6 };
const SQUARE = { x: 0, z: -14, reach: 45, full: 14 };
const RING = { line: [{ x: -84, z: -100 }, { x: 80, z: -100 }, { x: 80, z: 96 }, { x: -84, z: 96 }, { x: -84, z: -100 }], reach: 55, full: 6 };
const QUAYS = { line: [{ x: -90, z: -105 }, { x: 88, z: -105 }, { x: 88, z: 102 }, { x: -90, z: 102 }, { x: -90, z: -105 }], reach: 40, full: 4 };
const NORTH = { line: [{ x: -130, z: -141 }, { x: 130, z: -141 }], reach: 40, full: 4 };
const RINK = { x: 0, z: -168, reach: 70, full: 18 };
const BARRELS = { line: [{ x: -15, z: 2 }, { x: 1, z: -31 }, { x: 12.5, z: 3 }], reach: 9, full: 1.5 };
const TOWER = { x: -6, z: -55, reach: 600, full: 60 };
const GERMAN = { x: 25, z: 55.5, reach: 600, full: 60 };

export function bed(l: Layer, hour: Hour, beat: BeatId | null): Bed | void {
  const day = beat === 'sth-day' || (beat === null && hour === 'golden');
  const night = beat === 'sth-night' || (beat === null && hour === 'late');
  const snowing = !day;
  return beds(
    snowCity(l, { busy: night ? 0.45 : 0.75, snowing }),
    wind(l, { strength: night ? 0.25 : 0.35, gust: 0.3, bright: 0.25 }),
    people(l, { at: LANES, busy: night ? 0.45 : 0.8, muffle: snowing ? 0.4 : 0.2, children: 0.15 }),
    people(l, { at: SQUARE, busy: night ? 0.7 : 1, muffle: snowing ? 0.3 : 0.1, children: 0.35 }),
    traffic(l, { at: RING, busy: night ? 0.3 : 0.55, wet: true, muffle: snowing ? 0.35 : 0.15 }),
    floes(l, { at: QUAYS, busy: 0.6 }),
    floes(l, { at: NORTH, busy: 0.5 }),
    lapping(l, { at: QUAYS, busy: 0.25, level: 0.4 }),
    fire(l, { at: BARRELS, size: 0.5 }),
    bells(l, { at: TOWER, every: [70, 140], note: 196 }),
    bells(l, { at: GERMAN, every: [90, 170], note: 262, level: 0.7 }),
    bladeHiss(l, { at: RINK, skaters: day ? 2 : night ? 6 : 5 }),
    !day && waltz(l, { at: { ...RINK, reach: 60, full: 10 }, tempo: 0.9, level: 0.45 }),
  );
}
