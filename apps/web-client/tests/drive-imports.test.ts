import { describe, expect, it } from 'vitest';
import { filesUnder, importsOf } from './support/source';

/**
 * Architecture 3.3: the driving code knows no place. Every value a place has (its roads,
 * its ground, its lights, its crowd) reaches it as an argument, so a second open place can
 * have cars without touching Harbor. The one file that names Harbor is harbor-graph.ts.
 */
const PLACE = [/^places\/town/, /^places\/harbor-open$/, /^places\/(redsea|siwa|stockholm)\//, /^stories\//, /^ui\/map$/];
const offends = (file: string, imports: string[]): string[] => imports.filter((i) => PLACE.some((r) => r.test(i)) && !(i === 'places/town-build')).map((i) => `${file} imports ${i}`);

describe('src/drive is free of Harbor', () => {
  it('catches what it is meant to catch', () => {
    expect(offends('drive/car.ts', ['three', 'places/place', 'places/town-build', 'open/types', 'play/vehicle', 'drive/lanes'])).toEqual([]);
    for (const bad of ['places/town-plan', 'places/town-life', 'places/town-lights', 'places/harbor-open', 'stories/props-kit', 'places/siwa/plan']) expect(offends('drive/car.ts', [bad]), bad).toHaveLength(1);
  });

  it('holds for every file but harbor-graph.ts', () => {
    const files = filesUnder('drive');
    expect(files.length).toBeGreaterThan(10);
    expect(files.filter((f) => f !== 'drive/harbor-graph.ts').flatMap((f) => offends(f, importsOf(f)))).toEqual([]);
    // And that one does name Harbor, or this test checks nothing.
    expect(importsOf('drive/harbor-graph.ts')).toContain('places/town-plan');
  });

  it('keeps the sky, the reflection picture and the shared helpers free of Harbor too', () => {
    for (const f of ['places/town-sky.ts', 'places/town-sky-dome.ts', 'places/town-sky-lamps.ts', 'render/stage.ts', 'render/tile.ts', 'open/rest.ts', 'open/seat-pose.ts', 'open/boats.ts']) {
      expect(importsOf(f).filter((i) => /^places\/town-(plan|life|lights|land|buildings|seats)/.test(i) || /^stories\//.test(i) || i === 'places/harbor-open'), f).toEqual([]);
    }
  });
});
