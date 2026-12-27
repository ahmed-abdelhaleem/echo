import { describe, expect, it } from 'vitest';
import { SHOT_NAMES } from '../src/audio/effects';
import { DIESEL, gearFor, GEARS, rpmFor } from '../src/audio/engine';
import { hearMotion, MOTION_SHOTS } from '../src/audio/motion-sound';
import { leadLevel, musicLevel, phraseNotes, scoreOf } from '../src/audio/music';
import { beds, nearestOn, nearLevel, VOICES } from '../src/audio/voices';
import type { MotionEvent, MotionListener } from '../src/motion/types';
import { seeded } from '../src/world/models';

const pcs = (notes: readonly number[]): Set<number> => new Set(notes.map((n) => ((n % 12) + 12) % 12));

describe('the three scores', () => {
  it('keeps Marsa Sadaf in D Dorian, with no augmented second anywhere in its scale', () => {
    const s = scoreOf('redsea');
    const dorian = new Set([2, 4, 5, 7, 9, 11, 0]);
    for (const n of [...s.scale, ...s.chords.flat()]) expect(dorian.has(n % 12), `note ${n}`).toBe(true);
    for (let i = 1; i < s.scale.length; i++) expect(s.scale[i] - s.scale[i - 1]).toBeLessThanOrEqual(2);
    // The raised sixth (B natural) is there, so it is Dorian and not plain D minor.
    expect(pcs(s.scale).has(11)).toBe(true);
  });

  it('keeps Siwa to the A minor pentatonic, pads included, and only the pad at night', () => {
    const s = scoreOf('siwa');
    const penta = new Set([9, 0, 2, 4, 7]);
    for (const n of [...s.scale, ...s.chords.flat()]) expect(penta.has(n % 12), `note ${n}`).toBe(true);
    expect(leadLevel('siwa', 'late')).toBe(0);
    expect(leadLevel('siwa', 'golden')).toBeGreaterThan(0);
    expect(musicLevel('siwa', 'late')).toBeGreaterThan(0);
  });

  it('keeps Stockholm in E flat major with its bell voice high up', () => {
    const s = scoreOf('stockholm');
    const eb = new Set([3, 5, 7, 8, 10, 0, 2]);
    for (const n of [...s.scale, ...s.chords.flat()]) expect(eb.has(n % 12), `note ${n}`).toBe(true);
    expect(s.phrases?.lead).toBe('celesta');
    expect(Math.min(...s.scale)).toBeGreaterThanOrEqual(72);
  });

  it('writes phrases that start and end on a chord note, move by step or a third, and repeat from a seed', () => {
    for (const place of ['redsea', 'siwa', 'stockholm'] as const) {
      const s = scoreOf(place);
      for (const chord of s.chords) {
        const tones = pcs(chord);
        for (let seed = 1; seed < 40; seed++) {
          const a = phraseNotes(chord, s.scale, 0.8, seeded(seed));
          expect(a).toEqual(phraseNotes(chord, s.scale, 0.8, seeded(seed)));
          expect(a.length).toBeGreaterThanOrEqual(2);
          expect(a.length).toBeLessThanOrEqual(5);
          expect(tones.has(a[0].note % 12)).toBe(true);
          expect(tones.has(a[a.length - 1].note % 12)).toBe(true);
          for (const n of a) expect(s.scale).toContain(n.note);
          for (let i = 1; i < a.length; i++) {
            expect(a[i].at).toBeGreaterThan(a[i - 1].at);
            // The last note may settle to the nearest chord note; elsewhere a step or a third.
            if (i < a.length - 1) expect(Math.abs(s.scale.indexOf(a[i].note) - s.scale.indexOf(a[i - 1].note))).toBeLessThanOrEqual(2);
          }
          expect(a[a.length - 1].len).toBeGreaterThan(a[0].len);
        }
      }
    }
  });

  it('keeps every new score under Harbor town music in the light', () => {
    for (const place of ['redsea', 'siwa', 'stockholm'] as const) expect(musicLevel(place, 'golden')).toBeLessThan(musicLevel('town', 'golden'));
  });
});

describe('the diesel', () => {
  it('idles lower, changes up sooner and runs out of revs earlier than the petrol car', () => {
    expect(rpmFor(0, 0, 0, true)).toBe(DIESEL.idle);
    expect(rpmFor(0, 0, 0, true)).toBeLessThan(rpmFor(0, 0, 0));
    for (let v = 0; v < 40; v += 1) for (let g = 0; g < GEARS.length; g++) expect(rpmFor(v, 1, g, true)).toBeLessThanOrEqual(DIESEL.red);
    let petrol = 0;
    let diesel = 0;
    for (let v = 0; v <= 14; v += 0.5) { petrol = gearFor(v, 1, petrol); diesel = gearFor(v, 1, diesel, true); }
    expect(diesel).toBeGreaterThan(petrol);
  });
});

describe('motion sounds', () => {
  it('has a one-shot for every swimming and skating event', () => {
    const events: MotionEvent[] = ['stroke', 'kick', 'breath', 'roll', 'push', 'scrape', 'fall', 'up'];
    for (const e of events) expect(SHOT_NAMES).toContain(MOTION_SHOTS[e]);
    for (const name of ['splash-in', 'blade-push', 'blade-stop', 'ice-knock', 'tyre-hiss', 'tea-pour', 'sand-plume', 'plane-stroke', 'lamp-post-ring', 'stroke']) expect(SHOT_NAMES).toContain(name);
  });

  it('plays each event at the body, skips weak ones when asked, and stops listening', () => {
    const listeners = new Set<MotionListener>();
    const source = { listen(fn: MotionListener) { listeners.add(fn); return () => { listeners.delete(fn); }; } };
    const played: [string, number][] = [];
    let x = 0;
    const stop = hearMotion(source, (name: string, at?: number) => played.push([name, at ?? -1]), () => x, 0.5);
    x = 3;
    for (const fn of listeners) { fn('push', 0.7); fn('kick', 0.2); fn('fall', 1); }
    expect(played).toEqual([['blade-push', 3], ['ice-knock', 3]]);
    stop();
    expect(listeners.size).toBe(0);
  });
});

describe('voices placed in a place', () => {
  it('is full close by, silent past its reach, and never louder further away', () => {
    expect(nearLevel(0, 30)).toBe(1);
    expect(nearLevel(30, 30)).toBe(0);
    let last = 1;
    for (let d = 0; d < 40; d += 0.5) { const g = nearLevel(d, 30, 4); expect(g).toBeLessThanOrEqual(last); last = g; }
  });

  it('finds the nearest point of a shore line, and of a single point', () => {
    const out = { x: 0, z: 0, d: 0 };
    nearestOn([{ x: 0, z: 0 }, { x: 10, z: 0 }, { x: 10, z: 10 }], 12, 5, out);
    expect(out.x).toBeCloseTo(10);
    expect(out.z).toBeCloseTo(5);
    expect(out.d).toBeCloseTo(2);
    nearestOn([{ x: 3, z: 4 }], 0, 0, out);
    expect(out.d).toBeCloseTo(5);
  });

  it('passes every listener move to each placed part and skips the rest', () => {
    const heard: number[] = [];
    const part = (n: number) => ({ level: {} as GainNode, listen: (p: { x: number }) => heard.push(n * 10 + p.x) });
    const bed = beds(part(1), null, { level: {} as GainNode }, false, part(2));
    bed.listen!({ x: 1, y: 0, z: 0 });
    expect(heard).toEqual([11, 21]);
  });

  it('offers every voice the design asks for', () => {
    for (const name of ['surf', 'wind', 'reefCrackle', 'snorkel', 'palms', 'channel', 'fire', 'desertQuiet', 'snowCity', 'bladeHiss', 'waltz', 'floes']) expect(typeof (VOICES as Record<string, unknown>)[name]).toBe('function');
  });
});
