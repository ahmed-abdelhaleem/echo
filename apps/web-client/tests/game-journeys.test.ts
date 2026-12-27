import { describe, expect, it } from 'vitest';
import { AMBIENCE } from '../src/audio/ambience';
import { musicLevel } from '../src/audio/music';
import { BUILDERS } from '../src/places';
import { OPEN_PLACES } from '../src/places/place';
import { BEATS, beatIndex, JOURNEYS, journeyOf, type BeatId } from '../src/play/beats';
import { STORIES } from '../src/stories';
import { STORY } from '../src/story/text';

describe('journeys', () => {
  it('keeps Harbor as it was: the same six beats under the key its saves were always written to', () => {
    expect(BEATS.map((b) => b.id)).toEqual(['afternoon', 'bedroom', 'evening', 'street', 'cafe', 'late']);
    expect(JOURNEYS.harbor.beats).toBe(BEATS);
    expect(JOURNEYS.harbor.save).toBe('echo.save.v2');
    expect(beatIndex('cafe')).toBe(4);
  });

  it('gives every other journey three stretches in one open place and a save of its own', () => {
    for (const id of ['redsea', 'siwa', 'stockholm'] as const) {
      const j = JOURNEYS[id];
      expect(j.id).toBe(id);
      expect(j.save).toBe(`echo.save.${id}.v1`);
      expect(j.beats).toHaveLength(3);
      for (const b of j.beats) { expect(b.place).toBe(id); expect(b.hour).toBeDefined(); }
      expect(OPEN_PLACES).toContain(id);
      for (const s of [j.eyebrow, j.title, j.lede, j.who]) expect(s.trim().length).toBeGreaterThan(0);
    }
    expect(new Set(Object.values(JOURNEYS).map((j) => j.save)).size).toBe(4);
  });

  it('never uses a beat id twice, so a beat alone says which journey it is', () => {
    const all = Object.values(JOURNEYS).flatMap((j) => j.beats.map((b) => b.id));
    expect(new Set(all).size).toBe(all.length);
    for (const j of Object.values(JOURNEYS)) for (const b of j.beats) expect(journeyOf(b.id)).toBe(j);
    // Harbor's index is only for Harbor.
    expect(beatIndex('siwa-night')).toBe(-1);
  });

  it('has a builder, a sound bed, a score and text for every place and stretch there is', () => {
    for (const j of Object.values(JOURNEYS)) {
      for (const b of j.beats) {
        expect(typeof BUILDERS[b.place], b.place).toBe('function');
        expect(typeof AMBIENCE[b.place], b.place).toBe('function');
        expect(musicLevel(b.place, b.hour)).toBeGreaterThan(0);
        expect(STORY[b.id as BeatId].title.length).toBeGreaterThan(0);
      }
    }
  });

  it('fetches the stories of a place when asked, and has a list for every open place', async () => {
    for (const id of OPEN_PLACES) expect(Array.isArray(await STORIES[id]!()), id).toBe(true);
    expect((await STORIES.town!()).length).toBeGreaterThan(20);
    // Each new place has its own moments now; every one is a builder the director can run.
    for (const id of ['redsea', 'siwa', 'stockholm'] as const) {
      const list = await STORIES[id]!();
      expect(list.length, id).toBeGreaterThan(0);
      for (const make of list) expect(typeof make, id).toBe('function');
    }
  });
});
