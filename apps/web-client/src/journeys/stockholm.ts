import type { Chapter } from '../story/text';

/**
 * The text of each stretch of Saga's day (design 3.1). No stretch has a `choice`: in the open
 * places, what you do is the answer. `objectives[0]` is what the journal and the screen show
 * while the stretch goes on; `next` is the prompt at its way on. Every moment of the day is
 * told back by its own ending (src/stories/stockholm/words.ts); the stretches add nothing.
 */
export const STOCKHOLM_STORY: Record<'sth-day' | 'sth-blue' | 'sth-night', Chapter> = {
  'sth-day': {
    title: 'Low Sun',
    setting: 'Gamla stan, 23 December, twenty to twelve',
    objectives: ['Carry the two thermos crates from the cellar door on Västerlånggatan to your aunt’s hut on Stortorget.'],
    steps: [], spots: {},
    after: 'Carry the two thermos crates from the cellar door on Västerlånggatan to your aunt’s hut on Stortorget.',
    next: 'Open the hut',
  },
  'sth-blue': {
    title: 'Blue Hour',
    setting: 'Gamla stan, five to three, the lamps coming on',
    objectives: ['The afternoon is yours. The steps at Slussen go up to the heights.'],
    steps: [], spots: {},
    after: 'The afternoon is yours. The steps at Slussen go up to the heights.',
    next: 'Up the steps at Slussen',
  },
  'sth-night': {
    title: 'Snow Light',
    setting: 'The heights of Södermalm, half past five, in falling snow',
    objectives: ['Walk home through the snow.'],
    steps: [], spots: {},
    after: 'Walk home through the snow.',
    next: 'Go in',
  },
};
