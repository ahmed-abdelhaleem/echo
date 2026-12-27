import type { Chapter } from '../story/text';

/**
 * The text of each stretch of Omar's day (design 2.1). No stretch has a `choice`: in the open
 * places, what you do is the answer. `objectives[0]` is what the journal and the screen show
 * while the stretch goes on; `after` says it again with where; `next` is the words at the way
 * on. Every moment of the day is told back by its own ending (src/stories/siwa); the
 * stretches add nothing to it. Plain, warm, short.
 */
export const SIWA_STORY: Record<'siwa-morning' | 'siwa-afternoon' | 'siwa-night', Chapter> = {
  'siwa-morning': {
    title: 'The Water Turn',
    setting: 'Siwa, eight in the morning. Mist on the spring and on the lake.',
    objectives: ['It is Geddi\'s water turn. Open the sluice in his garden wall, then the boards along the ditch.'],
    steps: [], spots: {},
    after: 'The sluice is in the garden wall on Garden Track, a few steps before Geddi\'s gate. Inside, three more boards along the ditch let the water into the palm basins. The way on is the gap in the fence at the garden\'s far end.',
    next: 'Out by the far gap: the water turn is done',
  },
  'siwa-afternoon': {
    title: 'The Sand Sea',
    setting: 'Siwa, ten past four. The fortress and the dunes are turning apricot.',
    objectives: ['Drive the Toyota up the big dune, then on to the camp.'],
    steps: [], spots: {},
    after: 'The Toyota is in the side yard. Past the dune gate, poles with a strip of cloth mark the way: west along the foot of the sand, in by the salt works, and up the big dune\'s back.',
    next: 'Stop at the camp',
  },
  'siwa-night': {
    title: 'The Fire',
    setting: 'The Great Sand Sea, eight at night. Five degrees, and every star there is.',
    objectives: ['Pour the tea.'],
    steps: [], spots: {},
    after: 'The pot is on the embers by the fire. Pour the tea. The day ends when you take everyone home, from the Toyota\'s side by the fire; its driver\'s door is for driving anywhere else first.',
    next: 'Take everyone home: the day ends',
  },
};
