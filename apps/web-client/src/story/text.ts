import { REDSEA_STORY } from '../journeys/redsea';
import { SIWA_STORY } from '../journeys/siwa';
import { STOCKHOLM_STORY } from '../journeys/stockholm';
import type { BeatId } from '../play/beats';

/**
 * Story text. The three chapters are kept word for word from the first version of the game,
 * except `quiet`: what it looks like not to answer, which the first version did not allow.
 */
export interface Decision { title: string; text: string; options: [string, string]; results: [{ title: string; text: string }, { title: string; text: string }]; quiet: { label: string; title: string; text: string } }

export interface Chapter {
  title: string;
  setting: string;
  objectives: string[];
  /** Hotspots that must be seen, in order, one per objective. */
  steps: string[];
  spots: Record<string, { prompt: string; line: string }>;
  /** The decision at the heart of a chapter. The town has none: there, what you do is the choice. */
  choice?: Decision;
  after: string;
  next: string;
}

const chapter = <T extends Chapter>(c: T): T => c;

export const BEDROOM = {
  message: 'Are you really okay?',
  ...chapter({
    title: 'What Remains',
    setting: "Noor's bedroom",
    objectives: ['Find the photograph beside the bed.', 'Read the message waiting on the desk.', 'Decide what Noor sends.'],
    steps: ['photograph', 'phone'],
    spots: {
      photograph: { prompt: 'Examine the photograph', line: 'The photograph catches Noor mid-laugh, before the apartment became a place full of careful silences.' },
      phone: { prompt: 'Read the waiting message', line: 'The message has been waiting for twenty-three minutes: “Are you really okay?”' },
      bed: { prompt: 'Notice the unmade bed', line: 'One side is untouched. The other still holds the shape of a sleepless night.' },
      window: { prompt: 'Listen to the rain', line: 'Rain traces the same routes down the glass, patient enough to repeat itself.' },
      mug: { prompt: 'Inspect the repaired mug', line: 'The rim is chipped. Someone repaired it carefully enough to keep using.' },
      suitcase: { prompt: 'Look at the half-packed suitcase', line: 'The suitcase contains the practical things. The impossible things stay scattered around the room.' },
    },
    choice: {
      title: 'The message',
      text: "“You don't have to explain everything. I just need to know: are you really okay?”",
      options: ['Answer honestly', "Say you're fine"],
      results: [
        { title: 'The truth is sent', text: 'Noor deletes the apology at the beginning. The honest sentence is smaller—and finally possible to send.' },
        { title: 'The room stays quiet', text: "The familiar answer leaves Noor's thumb. The room goes quiet around it." },
      ],
      quiet: { label: 'Leave it unanswered', title: 'Nothing is sent', text: 'Noor turns the phone face down. The question will still be there in the morning, and so will the person who asked it.' },
    },
    after: 'It is said, or it is not. The evening goes on.',
    next: 'Go out into the evening',
  }),
};

export const STREET = chapter({
  title: 'The Crossing',
  setting: 'Harbor Street',
  objectives: ['Check the changed route at the bus stop.', 'Ask the waiting visitor where they need to go.', 'Decide whether to step into their evening.'],
  steps: ['route_map', 'visitor'],
  spots: {
    route_map: { prompt: 'Read the route map', line: "The last line was replaced this morning. The visitor is still tracing yesterday's route with one finger." },
    visitor: { prompt: 'Ask where they are going', line: 'They show you an address across the harbor and try to hide how worried they are about missing the final bus.' },
    bus_bench: { prompt: 'Notice the worn bench', line: 'Years of waiting have polished one corner of the painted wood smooth.' },
    bookshop: { prompt: 'Look through the bookshop window', line: 'A handwritten card recommends a novel about two strangers who keep almost meeting.' },
    crossing: { prompt: 'Watch the crossing', line: 'Shoes, bicycle wheels, and shopping bags negotiate the same few seconds of green light.' },
    harbor: { prompt: 'Listen beyond the traffic', line: 'Under the engines and voices, water keeps folding against the harbor wall.' },
  },
  choice: {
    title: 'The last bus',
    text: 'The correct stop is across the street. Helping means walking them there now; your own bus is already approaching.',
    options: ['Walk over with them', 'Point, then keep moving'],
    results: [
      { title: 'You cross together', text: 'You match their pace across the road. When the right bus turns the corner, their shoulders finally loosen.' },
      { title: 'They nod and hurry', text: 'You point out the shelter and repeat the route number. They thank you, then hurry toward the crossing alone.' },
    ],
    quiet: { label: 'Say nothing', title: 'You let it be', text: 'You leave them to the map. When you look back, they are asking somebody else.' },
  },
  after: 'They have their evening. You have yours.',
  next: 'Enter Saffron Café',
});

export const CAFE = chapter({
  title: 'The Last Table',
  setting: 'Saffron Café',
  objectives: ['Inspect the sketchbook left on the last table.', 'See whether its owner is still outside.', 'Decide what Amira does before the door closes.'],
  steps: ['sketchbook', 'door'],
  spots: {
    sketchbook: { prompt: 'Open the forgotten sketchbook', line: 'A name is written inside. The final page is a patient drawing of this café, including Amira behind the counter.' },
    door: { prompt: 'Look through the closing door', line: 'The owner is still visible beyond the glass, walking quickly into the rain without looking back.' },
    tip_jar: { prompt: 'Inspect the tip jar', line: 'Two coins sit beside a folded paper star with a tiny thank-you written inside.' },
    pastries: { prompt: 'Look at the remaining pastries', line: 'Only three remain. One has been turned so its imperfect side faces the wall.' },
    last_table: { prompt: 'Notice the last table', line: "A ring of warmth remains where the owner's cup stood." },
    rain_window: { prompt: 'Watch the rain outside', line: 'Streetlight turns every drop on the glass briefly gold.' },
  },
  choice: {
    title: 'The forgotten sketchbook',
    text: 'The name inside belongs to the guest disappearing into the rain. The café is meant to be locked now.',
    options: ['Call after them', 'Keep it safe until tomorrow'],
    results: [
      { title: 'The door catches', text: "Amira catches the door. Relief arrives on the owner's face before the thank-you does." },
      { title: 'Safe behind the counter', text: 'Amira wraps the sketchbook in clean paper and places it behind the counter. Tomorrow is still a promise.' },
    ],
    quiet: { label: 'Let the door close', title: 'The door closes', text: 'Amira lets the door fall shut and leaves the sketchbook where it was left. Whoever comes back for it will find the table unchanged.' },
  },
  after: 'The café is quiet again.',
  next: 'Close up and step outside',
});

export const AFTERNOON = chapter({
  title: 'The Long Way Home',
  setting: 'Harbor, an hour before dark',
  objectives: ['Go home when you are ready. The town is yours until then.'],
  steps: [],
  spots: {},
  after: 'Go home when you are ready. The town is yours until then.',
  next: 'Go home',
});

export const EVENING = chapter({
  title: 'Streetlights',
  setting: 'Harbor, after the message',
  objectives: ['Harbor Street is past the boat sheds, by the water.'],
  steps: [],
  spots: {},
  after: 'Harbor Street is past the boat sheds, by the water.',
  next: 'Down to Harbor Street',
});

export const LATE = chapter({
  title: 'What the Light Does',
  setting: 'Harbor, past midnight',
  objectives: ['The coast road is empty. The lighthouse is still turning.'],
  steps: [],
  spots: {},
  after: 'The coast road is empty. The lighthouse is still turning.',
  next: 'Watch the light go round',
});

/** Places visited on the side, off the evening's main line. */
export const SIDES = {
  bookshop: chapter({ title: 'Tidewater Books', setting: 'Open late on Fridays', objectives: ['Look around as long as you like.'], steps: [], spots: {}, after: 'Look around as long as you like.', next: 'Back to High Street' }),
  launderette: chapter({ title: 'The Launderette', setting: 'Warm, and never quite empty', objectives: ['Look around as long as you like.'], steps: [], spots: {}, after: 'Look around as long as you like.', next: 'Back to High Street' }),
};

export const CHAPTERS = { bedroom: BEDROOM, street: STREET, cafe: CAFE };
/** Every stretch of every journey; beat ids are unique across journeys. */
export const STORY: Record<BeatId, Chapter> = {
  afternoon: AFTERNOON, bedroom: BEDROOM, evening: EVENING, street: STREET, cafe: CAFE, late: LATE,
  ...REDSEA_STORY, ...SIWA_STORY, ...STOCKHOLM_STORY,
};
