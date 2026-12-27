import type { Chapter } from '../story/text';

/**
 * Yara's day in Marsa Sadaf, one chapter per stretch (design 1.1). No stretch has a `choice`:
 * in the open places, what you do is the answer. `objectives` and `after` say the one thread
 * of the stretch; `next` is the words on the way on. Plain, warm, short.
 */
export const REDSEA_STORY: Record<'sea-morning' | 'sea-afternoon' | 'sea-night', Chapter> = {
  'sea-morning': {
    title: 'Breakfast for Baba',
    setting: 'Marsa Sadaf, ten past seven. The sun is just up out of the sea.',
    objectives: ['Take the bread from the bakery window to Baba in the boatyard.'],
    steps: [], spots: {},
    // Once he has it, the bread thread says so on the objective line (MomentStage.objective).
    after: 'The bread is warm. Baba is in the boatyard, down past the harbour.',
    // Said as what it does: "Go in at the boatyard gate" read as opening the gate, and ended the morning for somebody
    // arriving along the Corniche with the bread still in her hand.
    next: 'On to the afternoon',
  },
  'sea-afternoon': {
    title: 'The Reef',
    setting: 'Marsa Sadaf, twenty past three. The hut is quiet and the water is warm.',
    objectives: ['The reef is there whenever you want it.'],
    steps: [], spots: {},
    after: 'The reef is there whenever you want it. The hut has masks.',
    next: 'Rinse off at the beach showers',
  },
  'sea-night': {
    title: 'The Corniche',
    setting: 'Marsa Sadaf, half past seven. The wind is up and the Corniche is full.',
    // The chapter's line until he is found; the home thread then says the next step (MomentStage.objective).
    objectives: ['Find Baba at the harbour ahwa, then walk home with him.'],
    steps: [], spots: {},
    after: 'Baba will be at the harbour ahwa, by the quay. Then home.',
    next: 'Go home',
  },
};
