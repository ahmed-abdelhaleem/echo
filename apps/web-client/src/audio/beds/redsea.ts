import type { BeatId, Hour } from '../../play/beats';
import type { Layer } from '../layer';
import type { Bed } from '../outdoor';
import { burst, thump } from '../effects';
import { rand } from '../voice';
import { beds, birds, children, dogs, lapping, outboard, palms, people, placed, reefCrackle, snorkel, surf, traffic, wind, type Part, type Spot } from '../voices';

/**
 * Marsa Sadaf (design 1.6): swell on the reef and the beach, the north wind rising through the day
 * in the palms, gulls and sparrows by day, diesels in the harbour, the
 * corniche's microbuses, the souk's voices, children on the pitch; at night the walking families,
 * dogs at the edge of town and water lapping on the quay. Under water: the reef's crackle and her breath.
 *
 * Points are copied from src/places/redsea/plan.ts (kept here so the sound does not load the world).
 */
const BEACH = [{ x: 96, z: 44 }, { x: 96, z: 195 }];
const REEF = [{ x: 182, z: 40 }, { x: 182, z: 195 }];
const QUAY = [{ x: 60, z: -100 }, { x: 60, z: -8 }, { x: 124, z: -8 }];
const CORNICHE = [{ x: 20, z: -170 }, { x: 20, z: 100 }, { x: -100, z: 100 }];
const SOUK = { line: [{ x: -136, z: -120 }, { x: 14, z: -120 }, { x: 14, z: -95 }, { x: -80, z: -95 }], reach: 40, full: 8 };
const MAMSHA = { line: [{ x: 27, z: -150 }, { x: 27, z: 176 }], reach: 30, full: 6 };
const HARBOUR = { x: 92, z: -54, reach: 140, full: 30 };
const PITCH = { x: 46, z: 150, reach: 60, full: 14 };
/** Baba's boatyard, round the hull in ribs at (58, 22). */
const YARD: Spot = { x: 56, z: 22, reach: 75, full: 12 };

/**
 * The boatyard at work: hammering on the hull (a run of blows, each a bright knock on a dull thud),
 * a hand saw's strokes, and a plane's long hiss, one at a time with pauses between, never all at once.
 */
function yardWork(l: Layer, at: Spot, level: number): Part {
  const p = placed(l, at, 75);
  const part: Part = { level: l.gain(level, l.gain(1.6, p.bus)), listen: p.listen };
  l.every(rand(1, 4), (t) => {
    const v = l.voice(t, 1, 0.22, part.level);
    const out = v.pan(rand(-0.35, 0.35));
    const k = rand(0, 1);
    let dur = 0;
    if (k < 0.45) {
      const n = 3 + Math.floor(rand(0, 7));
      const gap = rand(0.42, 0.72);
      for (let i = 0; i < n; i++) {
        const tt = t + i * gap * rand(0.9, 1.1);
        burst(v, tt, 'bandpass', rand(1500, 2300), 3, 0.001, 0.06, 0.05, 'white', out);
        thump(v, tt, rand(150, 220), 0.09, 0.05, 0.6, out);
      }
      dur = n * gap;
    } else if (k < 0.75) {
      const n = 6 + Math.floor(rand(0, 8));
      const len = rand(0.42, 0.6);
      for (let i = 0; i < n; i++) burst(v, t + i * len, 'bandpass', i % 2 ? rand(2400, 2700) : rand(3000, 3400), 1.6, len * 0.3, len * 0.6, 0.02, 'white', out);
      dur = n * len;
    } else {
      const n = 3 + Math.floor(rand(0, 4));
      for (let i = 0; i < n; i++) burst(v, t + i * rand(0.9, 1.3), 'highpass', rand(2600, 3400), 0.7, 0.09, 0.5, 0.016, 'pink', out);
      dur = n * 1.1;
    }
    l.hold(v);
    return dur + rand(2, 7);
  });
  return part;
}

export function bed(l: Layer, hour: Hour, beat: BeatId | null): Bed | void {
  const night = hour === 'night' || hour === 'late' || beat === 'sea-night';
  const afternoon = beat === 'sea-afternoon';
  // The north wind is still in the morning, strong by afternoon, steady after dark.
  const blow = night ? 0.65 : afternoon ? 1 : 0.35;
  return beds(
    wind(l, { strength: blow, gust: afternoon ? 0.8 : 0.4, bright: 0.6 }),
    palms(l, { at: MAMSHA, wind: blow }),
    surf(l, { at: { line: BEACH, reach: 120, full: 4 }, size: afternoon ? 0.8 : 0.45, period: afternoon ? [5, 8] : [7, 11] }),
    surf(l, { at: { line: REEF, reach: 260, full: 10 }, level: 0.5, size: afternoon ? 0.9 : 0.6 }),
    lapping(l, { at: { line: QUAY, reach: 40, full: 3 }, busy: night ? 0.5 : 0.8 }),
    outboard(l, { at: HARBOUR, level: night ? 0.3 : 0.8, every: night ? [70, 140] : [18, 45] }),
    !night && birds(l, { busy: afternoon ? 0.4 : 0.8 }),
    traffic(l, { at: { line: CORNICHE, reach: 60, full: 6 }, busy: night ? 0.35 : 0.6 }),
    people(l, { at: SOUK, busy: night ? 1 : 0.7, children: 0.2 }),
    people(l, { at: MAMSHA, busy: night ? 1 : afternoon ? 0.5 : 0.3, children: night ? 0.4 : 0.2 }),
    afternoon && children(l, { at: PITCH, busy: 0.9 }),
    night && children(l, { at: PITCH, level: 0.7, busy: 0.7 }),
    !night && yardWork(l, YARD, afternoon ? 0.5 : 1),
    night && dogs(l, { at: { x: -150, z: 20, reach: 160, full: 20 }, level: 0.5, every: [40, 90] }),
    reefCrackle(l, { life: 1 }),
    snorkel(l, { pace: 0.9 }),
  );
}
