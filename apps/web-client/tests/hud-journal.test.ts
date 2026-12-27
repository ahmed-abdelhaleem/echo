import { describe, expect, it } from 'vitest';
import { aroundList, teaser, UNMET_SHOWN } from '../src/ui/hud';

const m = (id: string, x: number, state: 'noticed' | 'joined' | 'done' | 'left' | 'dismissed' | null = null) => ({ id, at: { x, z: 0 }, state });

describe('the journal', () => {
  it('only tells what can be seen until a moment is met, never its title', () => {
    expect(teaser({ title: 'A dropped wallet', notice: 'A woman in a green top crosses the square.', state: null })).toBe('A woman in a green top crosses the square.');
    for (const state of ['noticed', 'joined', 'done', 'left'] as const) expect(teaser({ title: 'Berk and his shopping', notice: 'Berk from upstairs.', state })).toBe('Berk and his shopping');
  });

  it('lists everything met and only the nearest few not met yet, nearest first', () => {
    const around = [m('far', 90), m('a', 5), m('b', 10), m('met', 200, 'noticed'), m('c', 20), m('d', 30), m('e', 40), m('gone', 1, 'dismissed')];
    const { shown, more } = aroundList(around, { x: 0, z: 0 }, null);
    expect(shown.map((s) => s.m.id)).toEqual(['a', 'b', 'c', 'd', 'met']);
    expect(shown.filter((s) => !s.m.state)).toHaveLength(UNMET_SHOWN);
    expect(more).toBe(2);
    expect(shown[0].d).toBeCloseTo(5);
  });

  it('keeps the thing being guided to, however far', () => {
    const around = [m('a', 5), m('b', 6), m('c', 7), m('d', 8), m('guided', 300)];
    const { shown, more } = aroundList(around, { x: 0, z: 0 }, 'guided');
    expect(shown.map((s) => s.m.id)).toContain('guided');
    expect(more).toBe(0);
  });
});
