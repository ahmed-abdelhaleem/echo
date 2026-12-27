import { describe, expect, it } from 'vitest';
import { festoons, hang, POLES } from '../src/places/town-buildings-bulbs';
import { FOUNTAIN } from '../src/places/town-buildings-fountain';
import { STALLS, STALL_Z } from '../src/places/town-market';
import { SPOTS } from '../src/places/town-plan';
import { BENCHES, PIANO, SEATS, TERRACE_TABLES } from '../src/places/town-seats';

describe('market lights', () => {
  it('hangs each string from its ends and sags in the middle', () => {
    const pts = hang({ a: [0, 4, 0], b: [10, 4, 0], sag: 0.5, gap: 1 });
    expect(pts[0]).toEqual([0, 4, 0]);
    expect(pts[pts.length - 1]).toEqual([10, 4, 0]);
    const mid = pts[Math.floor(pts.length / 2)];
    expect(mid[1]).toBeCloseTo(3.5, 5);
    for (const p of pts) expect(p[1]).toBeLessThanOrEqual(4 + 1e-9);
  });

  it('keeps every bulb above head height', () => {
    for (const f of festoons(STALLS, STALL_Z)) for (const p of hang(f)) expect(p[1]).toBeGreaterThan(1.95);
  });

  it('stands its poles clear of seats, stands and the fountain', () => {
    const stands = Object.values(SPOTS);
    for (const [x, z] of POLES) {
      for (const s of SEATS) expect(Math.hypot(s.x - x, s.z - z)).toBeGreaterThan(1.2);
      for (const s of stands) expect(Math.hypot(s.x - x, s.z - z)).toBeGreaterThan(1.5);
      for (const t of TERRACE_TABLES) expect(Math.hypot(t.x - x, t.z - z)).toBeGreaterThan(1.2);
      expect(Math.hypot(FOUNTAIN.x - x, FOUNTAIN.z - z)).toBeGreaterThan(FOUNTAIN.rim + 1.5);
      expect(Math.hypot(PIANO.x - x, PIANO.z - z)).toBeGreaterThan(2);
    }
  });
});

describe('fountain', () => {
  it('leaves room to walk between the basin and the benches either side', () => {
    for (const b of BENCHES.filter((q) => q.id.startsWith('fountain'))) expect(Math.hypot(b.x - FOUNTAIN.x, b.z - FOUNTAIN.z) - FOUNTAIN.rim).toBeGreaterThan(2.5);
  });

  it('is not on the fountain stand', () => {
    expect(Math.hypot(SPOTS.fountain.x - FOUNTAIN.x, SPOTS.fountain.z - FOUNTAIN.z)).toBeGreaterThan(FOUNTAIN.rim + 0.5);
  });
});

describe('seats', () => {
  it('seats two on every bench, a hip width either side of its middle', () => {
    for (const b of BENCHES) {
      const two = SEATS.filter((s) => s.id === `${b.id}a` || s.id === `${b.id}b`);
      expect(two).toHaveLength(2);
      expect(Math.hypot(two[0].x - two[1].x, two[0].z - two[1].z)).toBeCloseTo(0.84, 2);
      for (const s of two) expect(s.yaw).toBe(b.yaw);
    }
  });

  it('gives each terrace table a chair either side facing it', () => {
    TERRACE_TABLES.forEach((t, i) => {
      const w = SEATS.find((s) => s.id === `terrace-${i}w`)!;
      const e = SEATS.find((s) => s.id === `terrace-${i}e`)!;
      expect(Math.sin(w.yaw)).toBeCloseTo(Math.sign(t.x - w.x), 5);
      expect(Math.sin(e.yaw)).toBeCloseTo(Math.sign(t.x - e.x), 5);
    });
  });
});
