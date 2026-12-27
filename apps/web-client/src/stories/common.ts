import type { Ending, Moment } from '../play/moment';

/**
 * What Harbor's stories share. The moves themselves live in stories/shared/kit, where the
 * other places use them too; this file keeps the old names and what is Harbor's alone.
 */
export { comes, point, QUIET_FOR, silence, someone, whenFree, type StoryContext } from './shared/kit';

/** An ending whose words and choice come from an approved vignette in content/seasons. */
export const fromSeason = (vignette: number, choice: number, title: string, text: string): Ending => ({
  title, text, season: { vignette: `vignette-${String(vignette).padStart(3, '0')}`, choice: `choice-${choice}` },
});

export type { Moment };
