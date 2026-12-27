import { describe, expect, it } from 'vitest';
import { BEATS, JOURNEYS } from '../src/play/beats';
import { CHOICES } from '../src/play/game';
import { CHAPTERS, SIDES, STORY, type Chapter, type Decision } from '../src/story/text';

const filled = (s: string): boolean => typeof s === 'string' && s.trim().length > 0 && s === s.trim();

describe('story text', () => {
  it('has text for every stretch of the evening, and a decision in each chapter', () => {
    const all = Object.values(JOURNEYS).flatMap((j) => j.beats);
    expect(Object.keys(STORY).sort()).toEqual(all.map((b) => b.id).sort());
    expect(JOURNEYS.harbor.beats).toBe(BEATS);
    expect(Object.keys(CHAPTERS)).toEqual([...CHOICES]);
    for (const c of [...Object.values(STORY), ...Object.values(SIDES)]) {
      expect(c.objectives).toHaveLength(c.steps.length + 1);
      for (const s of [c.title, c.setting, c.after, c.next, ...c.objectives]) expect(filled(s)).toBe(true);
    }
  });

  it('asks for a decision only in Harbor: in the other journeys what you do is the answer', () => {
    for (const j of Object.values(JOURNEYS)) {
      if (j.id === 'harbor') continue;
      for (const b of j.beats) expect(STORY[b.id].choice, b.id).toBeUndefined();
    }
  });

  for (const [id, c] of Object.entries(CHAPTERS) as [string, Chapter][]) {
    describe(id, () => {
      it('has a step for every objective but the last, each with a spot', () => {
        expect(c.steps.length).toBeGreaterThan(0);
        expect(c.objectives).toHaveLength(c.steps.length + 1);
        expect(new Set(c.steps).size).toBe(c.steps.length);
        for (const s of c.steps) expect(c.spots[s], s).toBeDefined();
      });

      it('has two options and two results', () => {
        const choice = c.choice as Decision;
        expect(choice.options).toHaveLength(2);
        expect(choice.results).toHaveLength(2);
        expect(choice.options[0]).not.toBe(choice.options[1]);
        for (const r of choice.results) { expect(filled(r.title)).toBe(true); expect(filled(r.text)).toBe(true); }
        for (const o of choice.options) expect(filled(o)).toBe(true);
        expect(filled(choice.title) && filled(choice.text)).toBe(true);
      });

      it('has a prompt and a line for every spot, and no blank text', () => {
        expect(Object.keys(c.spots).length).toBeGreaterThanOrEqual(c.steps.length);
        for (const [k, s] of Object.entries(c.spots)) {
          expect(filled(s.prompt), k).toBe(true);
          expect(filled(s.line), k).toBe(true);
          expect(k).toMatch(/^[a-z_]+$/);
        }
        const prompts = Object.values(c.spots).map((s) => s.prompt);
        expect(new Set(prompts).size).toBe(prompts.length);
        for (const s of [c.title, c.setting, c.after, c.next, ...c.objectives]) expect(filled(s)).toBe(true);
      });
    });
  }
});
