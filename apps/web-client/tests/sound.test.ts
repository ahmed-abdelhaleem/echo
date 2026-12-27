import { describe, expect, it } from 'vitest';
import { bar, Piece, SECTIONS, tune, vary } from '../src/audio/busker';
import { gearFor, GEARS, rpmFor } from '../src/audio/engine';
import { nearestShore, nearLevel, seaLevel, FOUNTAIN_SOUND } from '../src/audio/outdoor';
import { tickLevel, tickRate } from '../src/audio/bicycle';
import { BY_HOUR, musicLevel } from '../src/audio/music';
import { SHORE } from '../src/places/town-plan';
import { seeded } from '../src/world/models';

describe('engine', () => {
  it('changes up as the car gathers speed and back down as it slows', () => {
    let g = 0;
    const up: number[] = [];
    for (let v = 0; v <= 35; v += 0.5) { g = gearFor(v, 1, g); up.push(g); }
    expect(up[0]).toBe(0);
    expect(up[up.length - 1]).toBe(GEARS.length - 1);
    for (let i = 1; i < up.length; i++) expect(up[i]).toBeGreaterThanOrEqual(up[i - 1]);
    for (let v = 35; v >= 0; v -= 0.5) g = gearFor(v, 0, g);
    expect(g).toBe(0);
  });

  it('does not hunt between gears at a steady speed', () => {
    let g = 0;
    for (let v = 0; v < 14; v += 0.5) g = gearFor(v, 0.6, g);
    let changes = 0;
    for (let i = 0; i < 50; i++) { const n = gearFor(14 + Math.sin(i) * 0.3, 0.6, g); if (n !== g) changes++; g = n; }
    expect(changes).toBeLessThanOrEqual(1);
  });

  it('keeps revs between idle and the red line, and the pedal revs it when standing', () => {
    for (let v = 0; v < 40; v += 1) for (let g = 0; g < GEARS.length; g++) {
      const r = rpmFor(v, 1, g);
      expect(r).toBeGreaterThanOrEqual(800);
      expect(r).toBeLessThanOrEqual(6200);
    }
    expect(rpmFor(0, 1, 0)).toBeGreaterThan(rpmFor(0, 0, 0) + 1000);
    expect(gearFor(-3, -1, 3)).toBe(0);
  });
});

describe('busker', () => {
  it('writes the same bars from the same seed', () => {
    const a = new Piece(seeded(5));
    const b = new Piece(seeded(5));
    for (let i = 0; i < 40; i++) expect(a.next()).toEqual(b.next());
  });

  it('plays at least a minute of music without repeating itself', () => {
    const p = new Piece(seeded(11));
    let seconds = 0;
    const bars: string[] = [];
    while (seconds < 120) {
      const b = p.next();
      seconds += b.seconds;
      bars.push(JSON.stringify(b.notes.map((n) => n.note)));
      expect(b.notes.length).toBeGreaterThan(3);
      for (const n of b.notes) {
        expect(n.at).toBeGreaterThanOrEqual(-0.02);
        expect(n.at).toBeLessThan(b.seconds);
        expect(n.level).toBeGreaterThan(0);
        expect(n.level).toBeLessThanOrEqual(1);
      }
    }
    // The first minute is not simply a loop of its first sixteen bars.
    const minute = bars.slice(0, Math.ceil(60 / (120 / bars.length)));
    expect(new Set(minute).size).toBeGreaterThan(12);
  });

  it('keeps the tune near the chord and in G major', () => {
    const r = seeded(3);
    const t = tune(SECTIONS.A, r);
    const scale = new Set([7, 9, 11, 0, 2, 4, 6]);
    for (const line of [...t, ...vary(t, r)]) for (const n of line) if (n) expect(scale.has(n % 12)).toBe(true);
    const end = bar('G', [], 0.7, r, true);
    expect(end[0].note).toBe(43);
  });
});

describe('sea', () => {
  it('finds the water south of the town and is louder and brighter near it', () => {
    const out = { x: 0, z: 0, d: 0 };
    nearestShore(0, 20, out);
    expect(out.z).toBeCloseTo(62.4, 1);
    expect(out.d).toBeCloseTo(42.4, 1);
    const near = seaLevel(1);
    const far = seaLevel(150);
    expect(near.gain).toBeGreaterThan(far.gain * 3);
    expect(near.bright).toBeGreaterThan(far.bright * 3);
    expect(far.gain).toBeGreaterThan(0);
    expect(SHORE.length).toBeGreaterThan(3);
  });
});

describe('town sounds placed in the square', () => {
  it('has the fountain at the basin, loud beside it and gone by 25 m', () => {
    expect([FOUNTAIN_SOUND.x, FOUNTAIN_SOUND.y, FOUNTAIN_SOUND.z]).toEqual([28, 0.8, 28]);
    expect(nearLevel(0, 25)).toBe(1);
    expect(nearLevel(10, 25)).toBeGreaterThan(nearLevel(18, 25));
    expect(nearLevel(25, 25)).toBe(0);
    expect(nearLevel(60, 25)).toBe(0);
    let last = 1;
    for (let d = 0; d <= 30; d += 0.5) { const g = nearLevel(d, 25); expect(g).toBeLessThanOrEqual(last); last = g; }
  });
});

describe('music levels', () => {
  it('steps the town music back after dark by at least 6 dB and 9 dB late', () => {
    const db = (x: number): number => 20 * Math.log10(x);
    expect(db(musicLevel('town', 'golden') / musicLevel('town', 'night'))).toBeGreaterThanOrEqual(5.9);
    expect(db(musicLevel('town', 'golden') / musicLevel('town', 'late'))).toBeGreaterThanOrEqual(9);
    expect(BY_HOUR.golden).toBe(1);
    // Rooms do not follow the hour.
    expect(musicLevel('cafe', 'late')).toBe(musicLevel('cafe', 'golden'));
  });

  it('keeps the bookshop at least 5 dB under the bedroom habit', () => {
    expect(20 * Math.log10(musicLevel('bedroom') / musicLevel('bookshop'))).toBeGreaterThanOrEqual(5);
  });
});

describe('bicycle', () => {
  it('ticks only while coasting, faster as the wheel turns faster', () => {
    expect(tickLevel({ speed: 5, pedalling: true })).toBe(0);
    expect(tickLevel({ speed: 0.1, pedalling: false })).toBe(0);
    expect(tickLevel({ speed: 5, pedalling: false })).toBeGreaterThan(0);
    expect(tickLevel({ speed: -5, pedalling: false })).toBeGreaterThan(0);
    expect(tickRate(8)).toBeGreaterThan(tickRate(2));
    expect(tickRate(0)).toBeGreaterThan(0);
    expect(tickRate(100)).toBeLessThanOrEqual(34);
  });
});
