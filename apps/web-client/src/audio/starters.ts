import type { BeatId } from '../play/beats';
import type { Layer } from './layer';
import { beds, bells, birds, bladeHiss, channel, children, crickets, desertQuiet, dogs, doves, fire, floes, lapping, outboard, palms, people, reefCrackle, snorkel, snowCity, surf, traffic, waltz, wind, type BedControl } from './voices';

/**
 * A stock bed for each stretch of the three open places, from the design's "Sound" notes, with
 * nothing placed: what the place sounds like heard from its middle. A place's own bed can start
 * from it (`return starterBed(l, beat)`) and then place its fire, its channel and its rink where
 * they really are. The checks measure these too, so the scores are balanced against a real bed
 * before the places' own exist.
 */
export function starterBed(l: Layer, beat: BeatId | null): BedControl {
  switch (beat) {
    // 07:10, the harbour side waking: a light north wind, small water at the quay, doves, a boat going out.
    case 'sea-morning':
      return beds(surf(l, { size: 0.5, level: 0.45 }), lapping(l, { level: 0.7 }), wind(l, { strength: 0.55 }), doves(l), birds(l, { busy: 0.7 }),
        people(l, { busy: 0.5, level: 0.5 }), outboard(l, { level: 0.8 }), dogs(l, { level: 0.5 }));
    // 15:20 on the beach: the swell on coral sand, the wind up, a few people on the sand; the reef under.
    case 'sea-afternoon':
      return beds(surf(l, { size: 1 }), wind(l, { strength: 0.9, whistle: true }), people(l, { busy: 0.4, level: 0.4, children: 0.4 }),
        outboard(l, { level: 0.5 }), reefCrackle(l), snorkel(l));
    // 19:30 on the corniche: the wind at its strongest, people out walking, cars, water at the wall.
    case 'sea-night':
      return beds(surf(l, { size: 0.7, level: 0.6 }), wind(l, { strength: 1.1, whistle: true }), people(l, { busy: 1.4, level: 0.8 }),
        traffic(l, { busy: 0.6, level: 0.6 }), lapping(l, { level: 0.6 }), crickets(l, { level: 0.5 }), dogs(l, { level: 0.4 }));
    // 08:00, the water turn: channels running, palms barely moving, doves and sparrows, the town quiet.
    case 'siwa-morning':
      return beds(channel(l, { level: 0.6 }), palms(l, { wind: 0.5 }), doves(l), birds(l, { busy: 1.2 }), dogs(l, { level: 0.5 }),
        people(l, { busy: 0.4, muffle: 1200, level: 0.5 }), wind(l, { strength: 0.3 }));
    // 16:10 to sunset, out to the dunes: wind over the sand, the palm sea behind, then the desert's quiet.
    case 'siwa-afternoon':
      return beds(wind(l, { strength: 0.7, bright: 1.2 }), palms(l, { wind: 0.8, level: 0.5 }), desertQuiet(l), birds(l, { busy: 0.3 }), doves(l, { level: 0.5 }));
    // 20:00 at the camp: the fire, and around it almost nothing.
    case 'siwa-night':
      return beds(fire(l), desertQuiet(l), crickets(l, { count: 2, level: 0.5 }), wind(l, { strength: 0.25 }), dogs(l, { level: 0.35, every: [30, 80] }));
    // 11:40, low sun: the city damped by the snow on its roofs, people about, ice in the water, a bell.
    case 'sth-day':
      return beds(snowCity(l, { snowing: false }), people(l, { busy: 1.1, muffle: 1400, level: 0.7 }), floes(l, { level: 0.6 }), bells(l, { every: [60, 120], level: 0.8 }));
    // 14:55, blue hour at the rink: blades, children, the waltz, snow beginning.
    case 'sth-blue':
      return beds(snowCity(l, { busy: 0.9 }), bladeHiss(l, { skaters: 12 }), waltz(l, { level: 0.55 }), children(l), people(l, { busy: 0.8, level: 0.6 }), floes(l, { level: 0.4 }));
    // 17:30, snow light: steady snow, the city far below and soft, a bell, a few voices.
    case 'sth-night':
      return beds(snowCity(l, { busy: 0.6 }), bells(l, { level: 0.7 }), people(l, { busy: 0.35, muffle: 1000, level: 0.6 }), wind(l, { strength: 0.3, bright: 0.7 }));
    default:
      return beds(wind(l, { strength: 0.4 }));
  }
}
