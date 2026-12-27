import type { BeatId } from './beats';
import type { Ending } from './moment';

/** One thing the player did, kept to be told back. */
export interface Echo { id: string; beat: BeatId; title: string; text: string; season?: Ending['season'] }

export type MomentState = 'noticed' | 'joined' | 'done' | 'left' | 'dismissed';

/** What has been met, done and passed by this evening. Plain data, saved with the game. */
export interface Evening {
  echoes: Echo[];
  moments: Record<string, { title: string; notice: string; beat: BeatId; state: MomentState }>;
  /** Small habits, counted: stopping for people, running a red light. */
  habits: Record<string, number>;
}

export const newEvening = (): Evening => ({ echoes: [], moments: {}, habits: {} });

/** Accept only what is well formed, since saves can be stale or edited by hand. */
export function readEvening(raw: unknown): Evening {
  const out = newEvening();
  if (!raw || typeof raw !== 'object') return out;
  const r = raw as Partial<Evening>;
  if (Array.isArray(r.echoes)) for (const e of r.echoes) if (e && typeof e.id === 'string' && typeof e.title === 'string' && typeof e.text === 'string') out.echoes.push(e);
  if (r.moments && typeof r.moments === 'object') for (const [k, m] of Object.entries(r.moments)) if (m && typeof m.title === 'string' && typeof m.state === 'string') out.moments[k] = m;
  if (r.habits && typeof r.habits === 'object') for (const [k, n] of Object.entries(r.habits)) if (Number.isFinite(n)) out.habits[k] = n;
  return out;
}
