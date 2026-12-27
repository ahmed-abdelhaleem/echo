import { nearestOnRoad } from '../open/roads';
import type { Road } from '../open/types';

/** Small pieces of wording and watching for the screen, kept apart so they can be tested. */

const COUNT = ['', 'once', 'twice', 'three times', 'four times', 'five times', 'six times', 'seven times', 'eight times', 'nine times', 'ten times'];
export const times = (n: number): string => COUNT[n] ?? `${n} times`;

/** "a, b and c". */
export function listed(items: string[]): string {
  if (items.length < 2) return items.join('');
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

/**
 * What is said about the driving at the end: only kind, plain facts. Anything that could
 * read as a reproach (a red light run, a bump, the horn) is left out on purpose.
 */
export function roadNotes(habits: Record<string, number> = {}): string[] {
  const out: string[] = [];
  const n = (k: string): number => Math.max(0, Math.floor(habits[k] ?? 0));
  if (n('stopped-for-people')) out.push(`You stopped for people crossing, ${times(n('stopped-for-people'))}.`);
  if (n('stopped-at-red')) out.push(`You waited at a red light, ${times(n('stopped-at-red'))}.`);
  return out;
}

export interface Told { chapter: string; rows: { title: string; text: string }[] }

/** The evening's rows grouped under the part they happened in, keeping their order. */
export function tellBack(rows: { chapter: string; title: string; text: string }[]): Told[] {
  const out: Told[] = [];
  for (const r of rows) {
    const last = out[out.length - 1];
    if (last && last.chapter === r.chapter) last.rows.push({ title: r.title, text: r.text });
    else out.push({ chapter: r.chapter, rows: [{ title: r.title, text: r.text }] });
  }
  return out;
}

/** The road of `roads` a point is on, kerb to kerb with a little give, or null. */
export function roadAt(x: number, z: number, keep: string | null, roads: readonly Road[]): { id: string; name: string } | null {
  let best: { id: string; name: string } | null = null;
  let bestD = Infinity;
  for (const r of roads) {
    // The road already driven on keeps its name through a junction.
    const kept = r.id === keep;
    const d = nearestOnRoad(r, x, z).d - r.width / 2;
    if (d > (kept ? 2 : 0.5)) continue;
    const score = d - (kept ? 3.5 : 0);
    if (score < bestD) { bestD = score; best = { id: r.id, name: r.name }; }
  }
  return best;
}

/** Says a street's name once on turning into it, after a moment on it, never twice in a row. */
export class StreetWatch {
  private on: string | null = null;
  private since = 0;
  private said: string | null = null;

  /** The roads of the place being played; set when the place changes. */
  constructor(public roads: readonly Road[] = []) {}

  update(x: number, z: number, dt: number): string | null {
    const r = roadAt(x, z, this.on, this.roads);
    const id = r?.id ?? null;
    if (id !== this.on) { this.on = id; this.since = 0; }
    this.since += dt;
    if (r && this.since > 0.6 && r.id !== this.said) { this.said = r.id; return r.name; }
    return null;
  }

  reset(): void { this.on = null; this.said = null; this.since = 0; }
}
