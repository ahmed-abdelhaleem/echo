import type { PlaceId } from '../places/place';
import type { MomentBuilder } from '../play/moment';
import { activities } from './activities';
import { season } from './season';
import { townStories } from './town-stories';

/**
 * Every optional story, by the place it happens in. One file per story. Asked for when the
 * place is built, so a place's stories are fetched with it and not before.
 */
export const STORIES: Partial<Record<PlaceId, () => Promise<readonly MomentBuilder[]>>> = {
  town: async () => [...season, ...townStories, ...activities],
  redsea: async () => (await import('./redsea')).stories,
  siwa: async () => (await import('./siwa')).stories,
  stockholm: async () => (await import('./stockholm')).stories,
};
