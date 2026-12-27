import type { PlaceId } from '../places/place';

/**
 * A journey is one person's day, in order. A beat is a stretch of it in one place. Only its
 * essential thread has to be finished to move on, and even that can be left.
 */
export type HarborBeat = 'afternoon' | 'bedroom' | 'evening' | 'street' | 'cafe' | 'late';
/** Unique across journeys, so story text, moments, `?beat=` and the tools need no second key. */
export type BeatId = HarborBeat
  | 'sea-morning' | 'sea-afternoon' | 'sea-night'
  | 'siwa-morning' | 'siwa-afternoon' | 'siwa-night'
  | 'sth-day' | 'sth-blue' | 'sth-night';
/**
 * Light and mood of an open place, as three lamp slots: daylight, lamps with people about,
 * lamps with few people. Closed on purpose: what a new place varies by stretch is keyed by
 * beat id in its own tables.
 */
export type Hour = 'golden' | 'night' | 'late';

export interface Beat {
  id: BeatId;
  place: PlaceId;
  hour?: Hour;
}

export type JourneyId = 'harbor' | 'redsea' | 'siwa' | 'stockholm';
export interface Journey {
  id: JourneyId;
  /** Title card: small line, title, one sentence, whose day. */
  eyebrow: string;
  title: string;
  lede: string;
  who: string;
  beats: Beat[];
  /** localStorage key of this journey's save. */
  save: string;
}

/** Harbor's evening. */
export const BEATS: Beat[] = [
  { id: 'afternoon', place: 'town', hour: 'golden' },
  { id: 'bedroom', place: 'bedroom' },
  { id: 'evening', place: 'town', hour: 'night' },
  { id: 'street', place: 'street' },
  { id: 'cafe', place: 'cafe' },
  { id: 'late', place: 'town', hour: 'late' },
];

/** Every journey. Harbor keeps the key its saves were always written under. */
export const JOURNEYS: Record<JourneyId, Journey> = {
  harbor: {
    id: 'harbor', eyebrow: 'Harbor', title: 'An evening in Harbor', lede: 'One evening in a town by the sea, walked and driven through freely.', who: 'Noor',
    beats: BEATS, save: 'echo.save.v2',
  },
  redsea: {
    id: 'redsea', eyebrow: 'Marsa Sadaf', title: 'A day by the Red Sea', lede: "A working town on Egypt's Red Sea, and a reef you can swim to.", who: 'Yara',
    beats: [
      { id: 'sea-morning', place: 'redsea', hour: 'golden' },
      { id: 'sea-afternoon', place: 'redsea', hour: 'golden' },
      { id: 'sea-night', place: 'redsea', hour: 'night' },
    ],
    save: 'echo.save.redsea.v1',
  },
  siwa: {
    id: 'siwa', eyebrow: 'Siwa', title: 'A day in the oasis', lede: 'Palm gardens, springs and salt, and the Great Sand Sea to the south.', who: 'Omar',
    beats: [
      { id: 'siwa-morning', place: 'siwa', hour: 'golden' },
      { id: 'siwa-afternoon', place: 'siwa', hour: 'golden' },
      { id: 'siwa-night', place: 'siwa', hour: 'late' },
    ],
    save: 'echo.save.siwa.v1',
  },
  stockholm: {
    id: 'stockholm', eyebrow: 'Gamla stan, Stockholm', title: 'The shortest day', lede: 'The old town on the day before Christmas Eve: six hours of light, then snow.', who: 'Saga',
    beats: [
      { id: 'sth-day', place: 'stockholm', hour: 'golden' },
      { id: 'sth-blue', place: 'stockholm', hour: 'night' },
      { id: 'sth-night', place: 'stockholm', hour: 'late' },
    ],
    save: 'echo.save.stockholm.v1',
  },
};

/** The journey a beat belongs to. */
export const journeyOf = (beat: BeatId): Journey => Object.values(JOURNEYS).find((j) => j.beats.some((b) => b.id === beat))!;

/** Position in Harbor's evening; -1 for a beat of another journey. */
export const beatIndex = (id: BeatId): number => BEATS.findIndex((b) => b.id === id);

/** What a journey is called in plain words: Harbor is one evening, the others a whole day. */
export const dayWord = (id: JourneyId): 'evening' | 'day' => (id === 'harbor' ? 'evening' : 'day');
