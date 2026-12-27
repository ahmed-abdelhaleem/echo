import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { JOURNEYS } from '../src/play/beats';
import { newEvening } from '../src/play/journal';
import { loadSave, newSave, readResume, resumeKey, saveStore, writeSave, type Save } from '../src/play/settings';

const g = globalThis as Record<string, unknown>;
let store: Map<string, string>;

const memory = (): Storage => ({
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => { store.set(k, v); },
  removeItem: (k: string) => { store.delete(k); },
  clear: () => store.clear(),
  key: () => null,
  get length() { return store.size; },
});

beforeEach(() => { store = new Map(); g.localStorage = memory(); });
afterEach(() => { delete g.localStorage; });

const CARD = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD';

describe('one save per journey', () => {
  it('leaves Harbor\'s save where it always was, in the same shape', () => {
    const old: Save = { chapter: 3, choices: [1, 0, null], evening: { echoes: [], moments: {}, habits: { horn: 2 } } };
    store.set('echo.save.v2', JSON.stringify(old));
    expect(loadSave()).toEqual(old);
    expect(loadSave('harbor')).toEqual(old);
    writeSave({ ...old, chapter: 4 }, 'harbor');
    expect(JSON.parse(store.get('echo.save.v2')!).chapter).toBe(4);
    expect([...store.keys()]).toEqual(['echo.save.v2']);
  });

  it('keeps the other journeys apart, with no chapter answers', () => {
    expect(newSave('siwa')).toEqual({ chapter: 0, choices: [], evening: newEvening() });
    writeSave({ chapter: 2, choices: [], evening: newEvening() }, 'siwa');
    expect(store.has('echo.save.siwa.v1')).toBe(true);
    expect(loadSave('siwa').chapter).toBe(2);
    expect(loadSave('stockholm').chapter).toBe(0);
    expect(loadSave('harbor').chapter).toBe(0);
  });

  it('clamps a chapter to the stretches of its own journey and drops answers a journey cannot have', () => {
    store.set('echo.save.redsea.v1', JSON.stringify({ chapter: 5, choices: [1, 1, 1] }));
    expect(loadSave('redsea')).toEqual({ chapter: 0, choices: [], evening: newEvening() });
    store.set('echo.save.redsea.v1', JSON.stringify({ chapter: 2 }));
    expect(loadSave('redsea').chapter).toBe(2);
    store.set('echo.save.v2', JSON.stringify({ chapter: 5 }));
    expect(loadSave('harbor').chapter).toBe(5);
  });

  it('keeps a card picture only when it is a small JPEG the game wrote', () => {
    store.set('echo.save.siwa.v1', JSON.stringify({ chapter: 1, card: CARD }));
    expect(loadSave('siwa').card).toBe(CARD);
    for (const bad of ['javascript:alert(1)', 'data:image/svg+xml;base64,AAAA', 42, `${CARD}${'A'.repeat(70_000)}`, 'data:image/jpeg;base64,"><img']) {
      store.set('echo.save.siwa.v1', JSON.stringify({ chapter: 1, card: bad }));
      expect(loadSave('siwa').card, String(bad).slice(0, 30)).toBeUndefined();
    }
  });
});

describe('the save store', () => {
  it('hands out one object per journey for the life of the page', () => {
    const s = saveStore();
    const a = s.get('siwa');
    a.chapter = 2;
    expect(s.get('siwa')).toBe(a);
    s.write('siwa');
    expect(JSON.parse(store.get('echo.save.siwa.v1')!).chapter).toBe(2);
    expect(s.get('harbor')).not.toBe(a);
  });

  it('starts a journey afresh in the same object, keeping its card, and touches no other journey', () => {
    store.set('echo.save.v2', JSON.stringify({ chapter: 4, choices: [1, 0, null] }));
    store.set('echo.save.stockholm.v1', JSON.stringify({ chapter: 2, card: CARD, evening: { echoes: [{ id: 'x', beat: 'sth-day', title: 't', text: 'x' }], moments: {}, habits: {} } }));
    const s = saveStore();
    const held = s.get('stockholm');
    const evening = held.evening;
    s.reset('stockholm');
    expect(s.get('stockholm')).toBe(held);
    expect(held.chapter).toBe(0);
    expect(held.evening).not.toBe(evening);
    expect(held.evening.echoes).toEqual([]);
    expect(held.card).toBe(CARD);
    expect(JSON.parse(store.get('echo.save.stockholm.v1')!).chapter).toBe(0);
    expect(s.get('harbor').chapter).toBe(4);
    s.reset('harbor');
    expect(s.get('harbor').choices).toEqual([null, null, null]);
  });

  it('remembers the journey played last, Harbor when none or when the note is not a journey', () => {
    const s = saveStore();
    expect(s.last()).toBe('harbor');
    s.played('redsea');
    expect(store.get('echo.journey')).toBe('redsea');
    expect(saveStore().last()).toBe('redsea');
    store.set('echo.journey', 'toString');
    expect(s.last()).toBe('harbor');
  });

  it('plays on without storage, as before', () => {
    g.localStorage = { getItem: () => { throw new Error('denied'); }, setItem: () => { throw new Error('denied'); } };
    const s = saveStore();
    expect(s.get('siwa').chapter).toBe(0);
    expect(() => { s.write('siwa'); s.played('siwa'); s.reset('harbor'); }).not.toThrow();
    expect(s.last()).toBe('harbor');
  });
});

describe('coming back after a reload', () => {
  it('writes journey and stretch, and reads them back', () => {
    expect(resumeKey({ journey: 'siwa', index: 2 })).toBe('siwa:2');
    expect(readResume('siwa:2')).toEqual({ journey: 'siwa', index: 2 });
    expect(readResume('harbor:5')).toEqual({ journey: 'harbor', index: 5 });
  });

  it('reads a bare number from a tab opened before journeys as Harbor\'s', () => {
    expect(readResume('3')).toEqual({ journey: 'harbor', index: 3 });
  });

  it('refuses anything that is not a stretch of a journey', () => {
    for (const bad of [null, '', 'NaN', '-1', '6', '1.5', 'siwa:3', 'siwa:', 'mars:0', 'constructor:0', 'siwa:1:2', 'siwa:x']) expect(readResume(bad), String(bad)).toBe(null);
    for (const j of Object.values(JOURNEYS)) expect(readResume(`${j.id}:${j.beats.length - 1}`)).not.toBe(null);
  });
});
