import type { BeatId, Hour } from '../../play/beats';
import type { Layer } from '../layer';
import type { Bed } from '../outdoor';
import { beds, birds, channel, children, crickets, desertQuiet, dogs, doves, fire, palms, people, traffic, wind } from '../voices';

/**
 * Siwa (design 2): a quiet oasis. Morning: doves in the palms, sparrows, a tuk-tuk's two-stroke
 * now and then on Market Road, voices at the square and the shops. Afternoon: the wind up in the
 * fronds, the channel running through the gardens, children by the lanes. Night in the dunes:
 * nearly nothing, the fire, crickets back toward the palms, a dog far off in the town.
 *
 * Points are copied from src/places/siwa/plan.ts (kept here so the sound does not load the world).
 */
const MARKET_ROAD = [{ x: -60, z: 0 }, { x: 160, z: 0 }];
const RING = [{ x: -60, z: 0 }, { x: -60, z: -140 }, { x: 60, z: -140 }, { x: 60, z: 0 }];
const SQUARE = { x: 3, z: -27, reach: 60, full: 14 };
const SHOPS = { line: [{ x: -24, z: -8 }, { x: 30, z: -8 }, { x: 30, z: -46 }], reach: 40, full: 6 };
const CHANNEL = [{ x: 119, z: 100 }, { x: 102.6, z: 100 }, { x: 102.6, z: 29 }, { x: 66, z: 29 }];
const DITCH = [{ x: 104, z: 34 }, { x: 148, z: 34 }];
const GROVES = [{ x: -50, z: 50 }, { x: 60, z: 50 }, { x: 150, z: 60 }, { x: 150, z: 110 }];
const CAMP = { x: 72, z: 146 };
const TOWN = { x: 0, z: -40, reach: 220, full: 30 };

export function bed(l: Layer, hour: Hour, beat: BeatId | null): Bed | void {
  const night = beat === 'siwa-night' || hour === 'night' || hour === 'late';
  const afternoon = beat === 'siwa-afternoon';
  const blow = night ? 0.25 : afternoon ? 0.8 : 0.3;
  return beds(
    wind(l, { strength: blow, gust: afternoon ? 0.6 : 0.3, bright: 0.45 }),
    palms(l, { at: { line: GROVES, reach: 80, full: 20 }, wind: blow }),
    channel(l, { at: { line: CHANNEL, reach: 18, full: 1.5 }, flow: 0.7 }),
    channel(l, { at: { line: DITCH, reach: 10, full: 1 }, level: 0.5, flow: 0.4 }),
    !night && doves(l, { at: { line: GROVES, reach: 120, full: 30 }, every: afternoon ? [14, 30] : [6, 16] }),
    !night && birds(l, { busy: afternoon ? 0.35 : 0.7 }),
    !night && traffic(l, { at: { line: MARKET_ROAD, reach: 50, full: 6 }, busy: afternoon ? 0.3 : 0.25 }),
    !night && traffic(l, { at: { line: RING, reach: 40, full: 6 }, level: 0.5, busy: 0.2 }),
    !night && people(l, { at: SQUARE, busy: afternoon ? 0.6 : 0.5, children: 0.15 }),
    !night && people(l, { at: SHOPS, busy: 0.5, children: 0.1 }),
    afternoon && children(l, { at: { x: 40, z: 40, reach: 60, full: 12 }, busy: 0.5 }),
    night && desertQuiet(l, { far: true }),
    night && fire(l, { at: { ...CAMP, reach: 25, full: 2.5 }, size: 1 }),
    night && crickets(l, { at: { line: GROVES, reach: 90, full: 30 }, count: 4 }),
    night && dogs(l, { at: TOWN, level: 0.35, every: [50, 120] }),
  );
}
