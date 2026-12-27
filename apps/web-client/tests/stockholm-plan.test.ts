import { describe, expect, it } from 'vitest';
import {
  AREA, BLOCKS, CROSSINGS, HUT, HUTS, ICE, LANES, SPOTS, STEPS_SLUSSEN, TOUR, crowdSignal, ground, inBlock, inWater, onRoad, signal, stockholmPlan, walkAt, walkable,
} from '../src/places/stockholm/plan';

/** Gamla stan's plan against design section 3: the coordinates the stories and the world share. */
describe('stockholm plan', () => {
  const plan = stockholmPlan();

  it('is Gamla stan with Saga as its player and three stretches', () => {
    expect(plan.id).toBe('stockholm');
    expect(plan.playerName).toBe('saga');
    expect(Object.keys(plan.stretches ?? {}).sort()).toEqual(['sth-blue', 'sth-day', 'sth-night']);
  });

  it('starts and ends every stretch on free ground', () => {
    for (const [id, s] of Object.entries(plan.stretches ?? {})) {
      expect(walkable(s!.spawn.x, s!.spawn.z), `${id} spawn`).toBe(true);
      expect(onRoad(s!.spawn.x, s!.spawn.z), `${id} spawn off the road`).toBe(false);
    }
  });

  it('puts every named spot in the area, on land, and off the road', () => {
    // The boat's berths are the boat's place in the water.
    const wet = new Set(['boatAtNorthQuay', 'ferryBerth', 'deckhand']);
    for (const [id, s] of Object.entries(SPOTS)) {
      expect(s.x >= AREA.x0 && s.x <= AREA.x1 && s.z >= AREA.z0 && s.z <= AREA.z1, id).toBe(true);
      if (!wet.has(id)) expect(inWater(s.x, s.z), `${id} dry`).toBe(false);
      expect(onRoad(s.x, s.z), `${id} off the road`).toBe(false);
    }
  });

  it('stands every tour view on free ground', () => {
    for (const v of TOUR) expect(walkable(v.x, v.z), v.id).toBe(true);
  });

  it('keeps lanes clear of blocks and the huts on the square', () => {
    for (const l of LANES) {
      const cx = (l.rect.x0 + l.rect.x1) / 2;
      const cz = (l.rect.z0 + l.rect.z1) / 2;
      expect(inBlock(cx, cz), l.id).toBe(false);
    }
    expect(HUTS).toHaveLength(16);
    expect(HUT.counter).toBeGreaterThanOrEqual(0.9);
    expect(HUT.counter).toBeLessThanOrEqual(1.0);
    for (const b of BLOCKS) expect(b.rect.x1 > b.rect.x0 && b.rect.z1 > b.rect.z0, b.id).toBe(true);
  });

  it('never lets walkers and cars go at once at a crossing', () => {
    for (const c of CROSSINGS) {
      for (let t = 0; t < 120; t += 0.25) {
        if (walkAt(c, t)) {
          expect(signal(c, c.road, t), `${c.id} at ${t}`).toBe('red');
          // The crowd starts across on red for the traffic, so its red must mean walk.
          expect(crowdSignal(c.id, c.road, t)).toBe('red');
        }
        if (crowdSignal(c.id, c.road, t) === 'red') expect(walkAt(c, t), `${c.id} walkers at ${t}`).toBe(true);
      }
    }
  });

  it('has a ground without cliffs on the lanes: at most two stair risers a half metre', () => {
    for (const l of LANES) {
      const alongX = l.rect.x1 - l.rect.x0 > l.rect.z1 - l.rect.z0;
      const c = alongX ? (l.rect.z0 + l.rect.z1) / 2 : (l.rect.x0 + l.rect.x1) / 2;
      const lo = alongX ? l.rect.x0 : l.rect.z0;
      const hi = alongX ? l.rect.x1 : l.rect.z1;
      for (let t = lo; t < hi - 0.5; t += 0.5) {
        const a = alongX ? ground(t, c) : ground(c, t);
        const b = alongX ? ground(t + 0.5, c) : ground(c, t + 0.5);
        expect(Math.abs(a - b), `${l.id} at ${t}`).toBeLessThanOrEqual(0.36);
      }
    }
  });

  it('climbs the Slussen steps to the cliff path in three flights', () => {
    const s = STEPS_SLUSSEN;
    const foot = ground((s.first.rect.x0 + s.first.rect.x1) / 2, s.first.rect.z0 + 0.1);
    const top = ground((s.top.x0 + s.top.x1) / 2, (s.top.z0 + s.top.z1) / 2);
    expect(top - foot).toBeGreaterThan(20);
    expect(ground(SPOTS.cliffView.x, SPOTS.cliffView.z)).toBeCloseTo(top, 0);
  });

  it('has its ice level inside the boards', () => {
    expect(ICE.x1 - ICE.x0).toBeGreaterThan(25);
    expect(ICE.z1 - ICE.z0).toBeGreaterThan(50);
    expect(walkable((ICE.x0 + ICE.x1) / 2, (ICE.z0 + ICE.z1) / 2)).toBe(true);
  });
});
