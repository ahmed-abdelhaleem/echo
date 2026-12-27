import type { Motion } from '../../places/place';

/**
 * What Gamla stan's stories and the place itself share while the place is alive: whether Saga
 * has skates on, and a ride the stories are giving her. Kept against the place object in a
 * WeakMap, so it goes with the place and a second build starts clean (architecture 3.7 rule 1).
 *
 * The place reads it (needs, for the world builder): skate only while `skates.on` (pass
 * `skates.lift` as the IceBody's `blade`), and return `ride` from `motionFor` before anything
 * else while it is set.
 */
export interface StoryState {
  /** Laced at the hire window; off again on the bench, at a reset, or when the stretch ends. */
  skates: { on: boolean; lift: number };
  /** Another way of being carried that a story has put her on (the pulka), or null. */
  ride: Motion | null;
  /** Saga is seated on something that moves (the boat, the pulka): the place keeps its own motion off. */
  seated: boolean;
  /**
   * Stories she is in the middle of something with (buying at a counter, say), by id. Somebody
   * who wants to call out to her waits while any other story is listed here, so two people
   * never ask her two things at once.
   */
  engaged: Set<string>;
  /** How many stories have her on loan this instant (her hands or feet are theirs). */
  lent: number;
}

const states = new WeakMap<object, StoryState>();

/** The shared state of one built place. */
export function storyState(place: object): StoryState {
  let s = states.get(place);
  if (!s) states.set(place, s = { skates: { on: false, lift: 0 }, ride: null, seated: false, engaged: new Set(), lent: 0 });
  return s;
}

/** Whether any story but `id` has Saga in the middle of something, or anybody has her on loan. */
export const engagedElsewhere = (place: object, id: string): boolean => {
  const st = storyState(place);
  if (st.lent > 0) return true;
  for (const k of st.engaged) if (k !== id) return true;
  return false;
};
