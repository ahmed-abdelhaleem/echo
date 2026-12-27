import { describe, expect, it } from 'vitest';
import { analyse, parseLines, type Row } from '../src/review/analyse';

const place = { t: 0.5, type: 'place', place: 'bedroom', beat: 'bedroom', hotspots: [{ id: 'mug', x: 1, y: 0.85, z: 0 }, { id: 'bed', x: -3, y: 0.5, z: 2 }, { id: 'window', x: 5, y: 1.5, z: 5 }] };
const base: Row[] = [{ t: 0.4, type: 'beat', beat: 'bedroom' }, place];
const walk = (from: number, to: number, x0: number, x1: number, extra: Row | object = {}): Row[] =>
  Array.from({ length: Math.round((to - from) * 5) + 1 }, (_, i) => ({ t: from + i * 0.2, beat: 'bedroom', place: 'bedroom', mode: 'free', x: x0 + ((x1 - x0) * i) / Math.max(1, Math.round((to - from) * 5)), z: 0, lean: 5, ...extra }));

describe('review findings', () => {
  it('flags bowing to something at standing height, and not to something low', () => {
    const r = analyse([...base,
      { t: 5, type: 'action', id: 'mug', height: 0.85, lean: 58, seconds: 3, reports: [], x: 1, z: 0 },
      { t: 9, type: 'action', id: 'bed', height: 0.3, lean: 40, seconds: 3, reports: [], x: -3, z: 2 },
    ], walk(0, 10, 0, 1));
    const bows = r.findings.filter((f) => f.kind === 'bow');
    expect(bows).toHaveLength(1);
    expect(bows[0]).toMatchObject({ severity: 1, beat: 'bedroom', place: 'bedroom' });
    expect(bows[0].text).toContain('58°');
    expect(bows[0].look).toContain('src/play/handling.ts');
    expect(r.metrics.bows).toBe(1);
  });

  it('puts the player marks first and reports hand errors from handling', () => {
    const r = analyse([...base,
      { t: 3, type: 'shot', name: '0002-contact.jpg', kind: 'contact', at: 3 },
      { t: 4, type: 'action', id: 'mug', height: 0.85, lean: 5, seconds: 2, x: 1, z: 0, reports: [{ item: 'mug', contactError: 0.05, releaseError: 0.01, movedBeforeContact: 0, holdError: 0 }] },
      { t: 8, type: 'shot', name: '0003-mark.jpg', kind: 'mark', at: 8 },
      { t: 8.3, type: 'mark', at: 8, note: 'hand goes through the mug', x: 1, z: 0 },
    ], walk(0, 10, 0, 1));
    expect(r.findings[0]).toMatchObject({ severity: 0, kind: 'mark', shot: '0003-mark.jpg' });
    expect(r.findings[0].text).toContain('hand goes through the mug');
    const contact = r.findings.find((f) => f.kind === 'contact')!;
    expect(contact).toMatchObject({ severity: 1, shot: '0002-contact.jpg' });
    expect(r.findings.some((f) => f.kind === 'release')).toBe(true);
    expect(r.metrics.contactErrors).toBe(1);
  });

  it('tells a dead E press near a hotspot from one in the open', () => {
    const r = analyse([...base,
      { t: 2, type: 'dead-key', key: 'E', mode: 'free', x: 1.5, z: 0.5 },
      { t: 3, type: 'dead-key', key: 'E', mode: 'free', x: 20, z: 20 },
    ], walk(0, 4, 0, 1));
    const e = r.findings.filter((f) => f.kind === 'dead-e');
    expect(e.map((f) => f.severity)).toEqual([2, 3]);
    expect(e[0].text).toContain('"mug"');
  });

  it('finds flickering prompts, stuck spots, idling, slow frames and places never visited', () => {
    const prompts = Array.from({ length: 8 }, (_, i) => ({ t: 2 + i * 0.3, type: 'prompt', label: i % 2 ? null : 'Pick up the mug', x: 1, z: 0 }));
    const r = analyse([...base, ...prompts,
      { t: 5, type: 'stuck', x: 0, z: 0 },
      { t: 6, type: 'idle', x: 0.5, z: 0 }, { t: 16, type: 'idle-end', seconds: 18, x: 0.6, z: 0 },
      { t: 7, type: 'slow-frame', ms: 300, calls: 500, x: 0, z: 0 },
    ], walk(0, 20, 0, 1));
    const kinds = r.findings.map((f) => f.kind);
    expect(kinds).toEqual(expect.arrayContaining(['flicker', 'stuck', 'idle', 'slow', 'unvisited']));
    expect(r.findings.filter((f) => f.kind === 'flicker')).toHaveLength(1);
    expect(r.findings.find((f) => f.kind === 'unvisited')!.text).toContain('bed, window');
    expect(r.findings.find((f) => f.kind === 'idle')!.x).toBe(0.5);
  });

  it('builds a timeline that does not count teleports as walking and never judges silence', () => {
    const track = [...walk(0, 2, 0, 2), { t: 2.2, beat: 'bedroom', place: 'bedroom', mode: 'free', x: 40, z: 0, lean: 5 }, ...walk(2.4, 4, 40, 41)];
    const r = analyse([...base, { t: 1, type: 'moment-met', id: 'neighbour' }, { t: 2, type: 'reply', id: 'neighbour', reply: null }, { t: 3, type: 'moment-left', id: 'neighbour' }], track);
    const g = r.segments[0];
    expect(g.walked).toBe(3);
    expect(g).toMatchObject({ beat: 'bedroom', met: ['neighbour'], ignored: ['neighbour'], walkedAway: ['neighbour'] });
    expect(r.findings.some((f) => /neighbour/.test(f.text))).toBe(false);
  });

  it('reads JSON lines and skips a line cut off when the tab closed', () => {
    expect(parseLines('{"t":2,"type":"b"}\n{"t":1,"type":"a"}\n{"t":3,"ty').map((e) => e.type)).toEqual(['a', 'b']);
  });
});
