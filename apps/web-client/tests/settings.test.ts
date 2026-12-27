import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { newEvening } from '../src/play/journal';
import { cheaper, FrameGuard, loadSave, loadSettings, playLog, saveSettings, setPlayLog, writeSave } from '../src/play/settings';

const g = globalThis as Record<string, unknown>;
let store: Map<string, string>;

function install(storage: unknown, coarse = false, reduced = false): void {
  g.localStorage = storage;
  g.matchMedia = (q: string) => ({ matches: q.includes('coarse') ? coarse : q.includes('reduce') ? reduced : false });
}

const memory = (): Storage => ({
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => { store.set(k, v); },
  removeItem: (k: string) => { store.delete(k); },
  clear: () => store.clear(),
  key: () => null,
  get length() { return store.size; },
});

beforeEach(() => { store = new Map(); install(memory()); });
afterEach(() => { delete g.localStorage; delete g.matchMedia; });

describe('settings', () => {
  it('uses device-aware defaults when nothing is stored', () => {
    expect(loadSettings()).toEqual({ volume: 0.8, sensitivity: 1, invertY: false, reduceMotion: false, largeText: false, quality: 'high', qualityChosen: false });
    install(memory(), true, true);
    const s = loadSettings();
    expect(s.quality).toBe('low');
    expect(s.reduceMotion).toBe(true);
  });

  it('round-trips through storage', () => {
    const s = loadSettings();
    s.volume = 0.3;
    s.quality = 'medium';
    s.qualityChosen = true;
    saveSettings(s);
    expect(loadSettings()).toEqual(s);
  });

  it('falls back on corrupt or non-object JSON', () => {
    for (const raw of ['{', 'undefined', '"high"', '42', 'null', 'true', '\u0000\uffff']) {
      store.set('echo.settings.v1', raw);
      expect(loadSettings().volume, raw).toBe(0.8);
    }
  });

  it('keeps working when storage throws or is missing', () => {
    const throwing = { getItem: () => { throw new Error('SecurityError'); }, setItem: () => { throw new Error('QuotaExceeded'); } };
    install(throwing);
    expect(loadSettings().volume).toBe(0.8);
    expect(() => saveSettings(loadSettings())).not.toThrow();
    expect(() => writeSave({ chapter: 1, choices: [0, null, null], evening: newEvening() })).not.toThrow();
    install(undefined);
    delete g.localStorage;
    expect(loadSettings().quality).toBe('high');
    expect(loadSave()).toEqual({ chapter: 0, choices: [null, null, null], evening: newEvening() });
  });

  it('does not let stored JSON pollute prototypes', () => {
    store.set('echo.settings.v1', '{"__proto__": {"polluted": true}, "constructor": {"prototype": {"polluted": true}}}');
    loadSettings();
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it('rejects hostile field values field by field', () => {
    store.set('echo.settings.v1', JSON.stringify({ volume: 'loud', sensitivity: 1e9, invertY: 'yes', reduceMotion: 0, largeText: null, quality: 'ultra', extra: 1 }));
    const s = loadSettings();
    expect(typeof s.volume).toBe('number');
    expect(s.volume).toBeGreaterThanOrEqual(0);
    expect(s.volume).toBeLessThanOrEqual(1);
    expect(s.sensitivity).toBeLessThan(10);
    expect(typeof s.invertY).toBe('boolean');
    expect(typeof s.reduceMotion).toBe('boolean');
    expect(typeof s.largeText).toBe('boolean');
    expect(['low', 'medium', 'high']).toContain(s.quality);
    expect('extra' in s).toBe(false);
  });
});

describe('save', () => {
  it('defaults to the first chapter with no choices', () => {
    expect(loadSave()).toEqual({ chapter: 0, choices: [null, null, null], evening: newEvening() });
  });

  it('round-trips', () => {
    const save = { chapter: 2, choices: [1, 0, null] as (0 | 1 | null)[], evening: newEvening() };
    save.evening.echoes.push({ id: 'busker', beat: 'afternoon', title: 'You stopped', text: 'One more song.' });
    save.evening.habits['stopped-at-red'] = 2;
    writeSave(save);
    expect(loadSave()).toEqual(save);
  });

  it('sanitises hostile saves', () => {
    const cases: [unknown, { chapter: number; choices: (0 | 1 | null)[] }][] = [
      [{ chapter: 70, choices: [1, 1, 1] }, { chapter: 0, choices: [1, 1, 1] }],
      [{ chapter: -1 }, { chapter: 0, choices: [null, null, null] }],
      [{ chapter: 1.5, choices: 'abc' }, { chapter: 0, choices: [null, null, null] }],
      [{ chapter: '2', choices: ['0', 2, true, 1] }, { chapter: 0, choices: [null, null, null] }],
      [{ chapter: 1, choices: null }, { chapter: 1, choices: [null, null, null] }],
      [{ chapter: 1, choices: { 0: 1, 1: 0, length: 2 } }, { chapter: 1, choices: [1, 0, null] }],
      [[], { chapter: 0, choices: [null, null, null] }],
      [{ chapter: Number.MAX_SAFE_INTEGER }, { chapter: 0, choices: [null, null, null] }],
    ];
    for (const [raw, want] of cases) {
      store.set('echo.save.v2', JSON.stringify(raw));
      const got = loadSave();
      expect(got, JSON.stringify(raw)).toEqual({ ...want, evening: newEvening() });
      expect(got.choices).toHaveLength(3);
    }
    store.set('echo.save.v2', '{"chapter": 1, "choices": [0, 1');
    expect(loadSave()).toEqual({ chapter: 0, choices: [null, null, null], evening: newEvening() });
  });
});

describe('frame guard', () => {
  const feed = (g: FrameGuard, fps: number, seconds: number): number => {
    let reports = 0;
    for (let t = 0; t < seconds; t += 1 / fps) if (g.tick(1 / fps)) reports++;
    return reports;
  };

  it('stays quiet at a good frame rate', () => {
    expect(feed(new FrameGuard(), 60, 30)).toBe(0);
    expect(feed(new FrameGuard(), 50, 30)).toBe(0);
  });

  it('reports a low frame rate only after the warm-up and a whole window', () => {
    const g = new FrameGuard(45, 3, 2);
    expect(feed(g, 30, 4.9)).toBe(0);
    expect(feed(g, 30, 0.2)).toBe(1);
  });

  it('waits a fresh warm-up and window before reporting again', () => {
    const g = new FrameGuard(45, 3, 2);
    expect(feed(g, 30, 5.1)).toBe(1);
    expect(feed(g, 30, 4.6)).toBe(0);
    expect(feed(g, 30, 0.6)).toBe(1);
  });

  it('ignores short dips and forgets after a stall or a reset', () => {
    const g = new FrameGuard(45, 3, 2);
    feed(g, 60, 2.5);
    feed(g, 20, 0.5);
    expect(feed(g, 60, 3)).toBe(0);
    feed(g, 30, 4);
    g.tick(2);
    expect(feed(g, 30, 4.9)).toBe(0);
    g.reset();
    expect(feed(g, 30, 4.9)).toBe(0);
  });

  it('steps down one level at a time and stops at the bottom', () => {
    expect(cheaper('high')).toBe('medium');
    expect(cheaper('medium')).toBe('low');
    expect(cheaper('low')).toBeNull();
  });

  it('remembers whether the player chose the quality, and rejects junk', () => {
    store.set('echo.settings.v1', JSON.stringify({ quality: 'medium', qualityChosen: 'yes' }));
    expect(loadSettings().qualityChosen).toBe(false);
    store.set('echo.settings.v1', JSON.stringify({ quality: 'medium', qualityChosen: true }));
    expect(loadSettings().qualityChosen).toBe(true);
  });

  it('keeps the play log switch where the recorder reads it, defaulting to the build', () => {
    expect(playLog(true)).toBe(true);
    expect(playLog(false)).toBe(false);
    setPlayLog(false);
    expect(store.get('echo.review')).toBe('off');
    expect(playLog(true)).toBe(false);
    setPlayLog(true);
    expect(store.get('echo.review')).toBe('on');
    expect(playLog(false)).toBe(true);
    store.set('echo.review', 'maybe');
    expect(playLog(false)).toBe(false);
    install({ getItem: () => { throw new Error('private'); }, setItem: () => { throw new Error('private'); } });
    expect(() => setPlayLog(true)).not.toThrow();
    expect(playLog(true)).toBe(true);
  });
});
