import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

interface Vignette { id: string; choices: { id: string }[]; resolution_beats: Record<string, string> }
const season = JSON.parse(readFileSync(new URL('../../../content/seasons/season-001/season.json', import.meta.url), 'utf8')) as { acts: { vignettes: Vignette[] }[] };
const vignettes = new Map(season.acts.flatMap((a) => a.vignettes).map((v) => [v.id, v]));
const files = import.meta.glob<string>('../src/stories/*.ts', { query: '?raw', import: 'default', eager: true });

describe('stories told from the season', () => {
  const used = Object.entries(files).flatMap(([file, code]) => [...code.matchAll(/fromSeason\((\d+), (\d+), (['"`])(.+?)\3, (['"`])(.+?)\5\)/g)].map((m) => ({ file, vignette: `vignette-${m[1].padStart(3, '0')}`, choice: `choice-${m[2]}`, text: m[6].replace(/\\'/g, "'") })));

  it('finds them', () => { expect(used.length).toBeGreaterThan(2); });

  it('uses real choices and the approved words', () => {
    for (const u of used) {
      const v = vignettes.get(u.vignette);
      expect(v?.choices.some((x) => x.id === u.choice), `${u.file} ${u.vignette} ${u.choice}`).toBe(true);
      expect(v!.resolution_beats[u.choice], u.file).toBe(u.text);
    }
  });

  it('never sums the player up', () => {
    for (const [file, code] of Object.entries(files)) expect(code, file).not.toMatch(/you are (an? )?(kind|selfish|introvert|extrovert|good person|bad person|honest|coward)/i);
  });
});
