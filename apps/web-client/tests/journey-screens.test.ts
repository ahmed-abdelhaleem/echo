import { describe, expect, it } from 'vitest';
import { OPEN_PLACES } from '../src/places/place';
import { ROADS } from '../src/places/town-plan';
import { codeHint, OPEN, analyse, type Row } from '../src/review/analyse';
import { dayWords, roadsFor, sheetFor } from '../src/ui/hud';
import { HARBOR_SHEET } from '../src/ui/map';
import type { MapSheet } from '../src/ui/map-sheet';

const sheet: MapSheet = { name: 'Map of Siwa', area: { x0: -200, x1: 200, z0: -170, z1: 200 }, draw: () => {}, whereIs: () => 'by the spring' };

describe('the screen follows the journey', () => {
  it('says evening in Harbor and day elsewhere', () => {
    expect(dayWords('harbor').now).toBe('Tonight');
    expect(dayWords('harbor').back).toBe('Back to the evening');
    expect(dayWords('siwa').back).toBe('Back to the day');
    expect(dayWords().end).toBe('End the evening');
    expect(dayWords('siwa').now).toBe('Today');
    expect(dayWords('stockholm').end).toBe('End the day');
    expect(dayWords('redsea').quiet).toContain('that is a day too');
    expect(dayWords('harbor').quiet).toBe('Nothing was told back this time. The evening went by quietly, and that is an evening too.');
  });

  it('draws a place\'s own chart, Harbor\'s for the town until it carries one, none in a room', () => {
    expect(sheetFor('siwa', sheet)).toBe(sheet);
    expect(sheetFor('town', null)).toBe(HARBOR_SHEET);
    expect(sheetFor('town', undefined)).toBe(HARBOR_SHEET);
    expect(sheetFor('bedroom', null)).toBe(null);
    expect(sheetFor('stockholm', null)).toBe(null);
  });

  it('names the streets of whichever place is driven', () => {
    const own = [{ id: 'a', name: 'Shali Road', kind: 'street' as const, width: 6, pavement: 1, points: [{ x: 0, z: 0 }, { x: 10, z: 0 }] }];
    expect(roadsFor({ id: 'siwa', open: { roads: own } })).toBe(own);
    expect(roadsFor({ id: 'town' })).toBe(ROADS);
    expect(roadsFor({ id: 'siwa' })).toEqual([]);
    expect(roadsFor({ id: 'cafe' })).toEqual([]);
  });
});

describe('the play review knows every open place', () => {
  it('lists the same open places as the game', () => {
    expect([...OPEN]).toEqual([...OPEN_PLACES]);
  });

  it('points at a new place\'s own folders', () => {
    expect(codeHint('stuck', 'siwa')).toContain('src/places/siwa/**');
    expect(codeHint('unvisited', 'redsea')).toContain('src/stories/redsea/**');
    expect(codeHint('stuck', 'town')).toContain('src/places/town-build.ts');
    expect(codeHint('stuck', 'cafe')).toContain('src/places/cafe*.ts');
  });

  it('reports landmarks never come near in any open place, and Harbor\'s under their old name too', () => {
    const events: Row[] = [
      { t: 0, type: 'beat', beat: 'siwa-morning' },
      { t: 0, type: 'place', place: 'siwa', beat: 'siwa-morning', spawn: { x: 0, z: 0 }, hotspots: [] },
    ];
    const track: Row[] = [0, 1, 2].map((t) => ({ t, place: 'siwa', beat: 'siwa-morning', x: t, z: 0 }));
    const r = analyse(events, track, { landmarks: { siwa: [{ id: 'fortress', x: 10, z: 0 }, { id: 'lake', x: -150, z: 0 }] } });
    const f = r.findings.find((x) => x.kind === 'unvisited' && x.text.includes('landmarks'));
    expect(f?.text).toBe('Siwa landmarks never within 25 m: lake.');

    const harbor: Row[] = [{ t: 0, type: 'beat', beat: 'afternoon' }, { t: 0, type: 'place', place: 'town', beat: 'afternoon', spawn: { x: 0, z: 0 }, hotspots: [] }];
    const walk: Row[] = [0, 1].map((t) => ({ t, place: 'town', beat: 'afternoon', x: 0, z: 0 }));
    const old = analyse(harbor, walk, { townSpots: [{ id: 'pier', x: 200, z: 0 }] });
    expect(old.findings.some((x) => x.text === 'Town landmarks never within 25 m: pier.')).toBe(true);
  });
});
