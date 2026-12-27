import type { BeatId } from '../play/beats';
import type { StoryContext } from './common';

let now: BeatId = 'afternoon';

/** The stretch of the evening the town is in, for things that change with the hour. */
export const beat = (): BeatId => now;
/** Back to the first stretch: for when the town is unloaded. */
export function clearHour(): void { now = 'afternoon'; }

/** Follow the town's own changes of hour. Called once by the activities. */
export function followHour(c: StoryContext): void {
  const begin = c.place.begin;
  if (!begin || (begin as { followed?: boolean }).followed) return;
  c.place.begin = Object.assign((b: Parameters<typeof begin>[0]) => { now = b.id; begin(b); }, { followed: true });
}
