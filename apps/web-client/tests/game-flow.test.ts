import { describe, expect, it } from 'vitest';
import { BEATS, beatIndex } from '../src/play/beats';
import { readFor } from '../src/play/director';
import { SIDES, STORY } from '../src/story/text';

// The automatic players (tools/playtest.mjs, controls-check.mjs, story-check.mjs) walk the evening
// in this order and rely on these facts; when one changes, they need to change with it.
const CHOICES = ['bedroom', 'street', 'cafe'];

describe('the flow of the evening', () => {
  it('has six beats in order, the town three times', () => {
    expect(BEATS.map((b) => b.id)).toEqual(['afternoon', 'bedroom', 'evening', 'street', 'cafe', 'late']);
    expect(BEATS.filter((b) => b.place === 'town').map((b) => b.hour)).toEqual(['golden', 'night', 'late']);
    for (const b of BEATS) expect(b.place === 'town').toBe(b.hour !== undefined);
    BEATS.forEach((b, i) => expect(beatIndex(b.id)).toBe(i));
  });

  it('asks one question with two answers in each of the three rooms, and none in the town', () => {
    for (const b of BEATS) {
      const c = STORY[b.id];
      expect(c, b.id).toBeDefined();
      if (CHOICES.includes(b.id)) {
        expect(c.choice?.options).toHaveLength(2);
        expect(c.choice?.results).toHaveLength(2);
        // The question comes with the last step, so there is at least one.
        expect(c.steps.length).toBeGreaterThan(0);
        expect(c.objectives.length).toBe(c.steps.length + 1);
      } else {
        expect(c.choice).toBeUndefined();
        expect(c.steps).toEqual([]);
      }
    }
  });

  it('gives every part a title, a setting and a way on', () => {
    for (const c of [...BEATS.map((b) => STORY[b.id]), ...Object.values(SIDES)]) {
      expect(c.title.trim()).not.toBe('');
      expect(c.next.trim()).not.toBe('');
      expect(c.after.trim()).not.toBe('');
    }
    expect(new Set(BEATS.map((b) => STORY[b.id].title)).size).toBe(BEATS.length);
  });

  it('leaves time to read a line, longer for longer lines', () => {
    expect(readFor('')).toBeGreaterThan(1);
    expect(readFor('A short line.')).toBeLessThan(readFor('A much longer line that takes a good while longer to read through.'));
    // The story check flags lines over 100 characters: those stay on screen over six seconds.
    expect(readFor('x'.repeat(100))).toBeGreaterThan(6);
  });
});
