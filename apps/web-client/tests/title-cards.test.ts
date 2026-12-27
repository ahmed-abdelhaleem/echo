import { describe, expect, it } from 'vitest';
import { dayWord, JOURNEYS } from '../src/play/beats';
import { newSave } from '../src/play/settings';
import { STORY } from '../src/story/text';
import { cardIds, cardWords, JOURNEY_ORDER, paintCard } from '../src/ui/title-cards';

/** A 2D context that only writes down what it was asked to do, so a painting can be compared run to run. */
function recorder(): { ctx: CanvasRenderingContext2D; calls: string[] } {
  const calls: string[] = [];
  const gradient = { addColorStop: (at: number, c: string) => { calls.push(`stop ${at.toFixed(3)} ${c}`); } };
  const target: Record<string, unknown> = {};
  const ctx = new Proxy(target, {
    get(t, key: string) {
      if (key in t) return t[key];
      if (key.startsWith('create')) return (...a: number[]) => { calls.push(`${key} ${a.map((n) => n.toFixed(2)).join(' ')}`); return gradient; };
      return (...a: unknown[]) => { calls.push(`${key} ${a.map((n) => (typeof n === 'number' ? n.toFixed(2) : Array.isArray(n) ? n.join(',') : String(n))).join(' ')}`); };
    },
    set(t, key: string, value: unknown) {
      if (typeof value === 'number' && !Number.isFinite(value)) throw new Error(`${key} set to ${value}`);
      t[key] = value;
      calls.push(`${key}=${typeof value === 'object' ? 'gradient' : String(value)}`);
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
  return { ctx, calls };
}

describe('the title cards', () => {
  it('shows the four journeys, Harbor first', () => {
    expect(JOURNEY_ORDER).toEqual(['harbor', 'redsea', 'siwa', 'stockholm']);
    expect([...JOURNEY_ORDER].sort()).toEqual(Object.keys(JOURNEYS).sort());
  });

  it('keeps Harbor\'s buttons on the ids the title always had', () => {
    expect(cardIds('harbor')).toEqual({ begin: 'begin', resume: 'continue', where: 'continue-where' });
    const ids = JOURNEY_ORDER.flatMap((id) => Object.values(cardIds(id)));
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('offers Begin on a fresh journey, and Continue at the stretch saved with New game beside it', () => {
    for (const id of JOURNEY_ORDER) {
      const j = JOURNEYS[id];
      const fresh = cardWords(j, newSave(id));
      expect(fresh).toMatchObject({ id, title: j.title, eyebrow: j.eyebrow, lede: j.lede, resume: null, begin: 'Begin' });
      expect(fresh.who).toBe(`${j.who}’s ${dayWord(id)}`);
      const on = cardWords(j, { chapter: j.beats.length - 1 });
      expect(on.resume).toBe(STORY[j.beats[j.beats.length - 1].id].title);
      expect(on.begin).toBe('New game');
    }
    expect(cardWords(JOURNEYS.harbor, { chapter: 0 }).who).toBe('Noor’s evening');
    expect(cardWords(JOURNEYS.siwa, { chapter: 0 }).who).toBe('Omar’s day');
  });

  it('never offers to continue past the end of a journey', () => {
    expect(cardWords(JOURNEYS.siwa, { chapter: 3 }).resume).toBe(null);
  });

  it('paints each place the same way every time, with no broken numbers, at any size', () => {
    for (const id of JOURNEY_ORDER) {
      for (const [w, h] of [[352, 180], [131, 119], [720, 369]]) {
        const a = recorder();
        const b = recorder();
        paintCard(id, a.ctx, w, h);
        paintCard(id, b.ctx, w, h);
        expect(a.calls.length, `${id} ${w}x${h}`).toBeGreaterThan(200);
        expect(a.calls).toEqual(b.calls);
        expect(a.calls.join('\n')).not.toMatch(/NaN|Infinity/);
      }
    }
  });

  it('gives each place a picture of its own', () => {
    const lines = JOURNEY_ORDER.map((id) => { const r = recorder(); paintCard(id, r.ctx, 352, 180); return r.calls.join('\n'); });
    expect(new Set(lines).size).toBe(4);
  });
});
