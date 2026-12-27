import { describe, expect, it } from 'vitest';
import type { Road } from '../src/open/types';
import { ROADS } from '../src/places/town-plan';
import { listed, roadAt, roadNotes, StreetWatch, tellBack, times } from '../src/ui/tell';

describe('telling the evening back', () => {
  it('counts in words', () => {
    expect([times(1), times(2), times(3), times(12)]).toEqual(['once', 'twice', 'three times', '12 times']);
    expect(listed(['a'])).toBe('a');
    expect(listed(['a', 'b', 'c'])).toBe('a, b and c');
  });

  it('keeps only kind facts about the road', () => {
    expect(roadNotes({ 'stopped-for-people': 3, 'ran-red': 4, bump: 2, horn: 9 })).toEqual(['You stopped for people crossing, three times.']);
    expect(roadNotes({ 'stopped-at-red': 1 })).toEqual(['You waited at a red light, once.']);
    expect(roadNotes({})).toEqual([]);
    expect(roadNotes(undefined)).toEqual([]);
  });

  it('groups rows under their part without changing their order', () => {
    const told = tellBack([
      { chapter: 'A', title: '1', text: '' }, { chapter: 'A', title: '2', text: '' }, { chapter: 'B', title: '3', text: '' }, { chapter: 'A', title: '4', text: '' },
    ]);
    expect(told.map((t) => [t.chapter, t.rows.map((r) => r.title).join('')])).toEqual([['A', '12'], ['B', '3'], ['A', '4']]);
  });
});

describe('street names', () => {
  it('knows the road under a car and nothing off the road', () => {
    expect(roadAt(0, 4, null, ROADS)?.name).toBe('High Street');
    expect(roadAt(-60, 20, null, ROADS)?.name).toBe('West Street');
    expect(roadAt(-30, 25, null, ROADS)).toBe(null);
  });

  it('keeps the current road through a junction', () => {
    expect(roadAt(-60, 4, 'high', ROADS)?.id).toBe('high');
    expect(roadAt(-60, 4, 'west', ROADS)?.id).toBe('west');
  });

  it('says a name once after a moment on the road, again only after another road', () => {
    const w = new StreetWatch(ROADS);
    const said: string[] = [];
    const drive = (x0: number, z0: number, x1: number, z1: number): void => {
      for (let i = 0; i <= 60; i++) { const n = w.update(x0 + ((x1 - x0) * i) / 60, z0 + ((z1 - z0) * i) / 60, 1 / 30); if (n) said.push(n); }
    };
    drive(-40, 4, -60, 4);
    drive(-60, 4, -60, 30);
    drive(-60, 30, -60, 47);
    expect(said).toEqual(['High Street', 'West Street']);
  });

  it('reads the roads of whichever place is played, never Harbor\'s by default', () => {
    // Another place's road with a name Harbor also uses: its own line is what counts.
    const own: Road[] = [{ id: 'high', name: 'Köpmangatan', kind: 'street', width: 6, pavement: 2, points: [{ x: 500, z: 500 }, { x: 560, z: 500 }] }];
    expect(roadAt(0, 4, null, own)).toBe(null);
    expect(roadAt(530, 501, null, own)?.name).toBe('Köpmangatan');
    expect(new StreetWatch().update(0, 4, 1)).toBe(null);
    const w = new StreetWatch(ROADS);
    w.roads = own;
    let said: string | null = null;
    for (let i = 0; i < 30 && !said; i++) said = w.update(520 + i, 500, 1 / 30);
    expect(said).toBe('Köpmangatan');
  });
});

