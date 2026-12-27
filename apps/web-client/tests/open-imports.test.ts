import { describe, expect, it } from 'vitest';
import { filesUnder, importsOf, NEW_FOLDERS } from './support/source';

/**
 * Architecture 3.7, rule 2: the new places and the systems they share never reach into
 * Harbor. What they need from it has been moved to `open/`, `render/` or `stories/shared/`
 * with every Harbor value as an argument. Checked on direct imports.
 */
const HARBOR = [
  /^places\/town$/, /^places\/town-plan$/, /^places\/town-life/, /^places\/town-seats$/, /^places\/town-lights$/, /^places\/town-land/,
  /^places\/town-buildings/, /^places\/harbor-open$/, /^drive\/harbor-graph$/,
];

/** The folder of stories a file may use besides the shared one: its own place's. */
const ownStories = (file: string): string | null => /^(?:places|stories)\/(redsea|siwa|stockholm)\//.exec(file)?.[1] ?? null;

export function forbidden(file: string, imports: string[]): string[] {
  const out: string[] = [];
  for (const i of imports) {
    if (HARBOR.some((r) => r.test(i))) out.push(`${file} imports ${i}`);
    else if (i.startsWith('stories/') && !i.startsWith('stories/shared/') && !(ownStories(file) && i.startsWith(`stories/${ownStories(file)}/`))) out.push(`${file} imports ${i}`);
  }
  return out;
}

describe('new places keep out of Harbor', () => {
  it('catches what it is meant to catch', () => {
    expect(forbidden('open/crowd.ts', ['three', 'open/types', 'places/place', 'places/town-build', 'places/town-sky', 'places/town-sky-lamps', 'play/beats', 'drive/lanes', 'stories/shared/kit'])).toEqual([]);
    expect(forbidden('places/siwa/index.ts', ['stories/siwa/tea', 'stories/shared/camera', 'places/siwa/plan'])).toEqual([]);
    for (const bad of ['places/town', 'places/town-plan', 'places/town-life', 'places/town-life-paths', 'places/town-seats', 'places/town-lights', 'places/town-land-trees',
      'places/town-buildings-kit', 'places/harbor-open', 'drive/harbor-graph', 'stories/do-sit', 'stories/common', 'stories/redsea/boat']) {
      expect(forbidden('places/siwa/index.ts', [bad]), bad).toHaveLength(1);
    }
    expect(forbidden('open/seats.ts', ['stories/siwa/tea'])).toHaveLength(1);
  });

  it('holds for every direct import in the new folders', () => {
    const files = NEW_FOLDERS.flatMap(filesUnder);
    expect(files.length).toBeGreaterThan(10);
    expect(files.flatMap((f) => forbidden(f, importsOf(f)))).toEqual([]);
  });

  it('checks the folders the rule names, and the driving code has its own check', () => {
    // The second half of the rule (no file in src/drive but harbor-graph.ts imports places/town-*) is tests/drive-imports.test.ts.
    expect(NEW_FOLDERS).toEqual(expect.arrayContaining(['open', 'motion', 'journeys', 'stories/shared', 'places/siwa', 'stories/siwa']));
    expect(filesUnder('drive')).toContain('drive/harbor-graph.ts');
  });
});
