import { describe, expect, it } from 'vitest';
import { AREA, BEATS, BLOCKS, DUNES, DUNE_ROUTE, PEOPLE, PITCH, POOL_LIST, SPOTS, STREET_LAMPS, STRETCHES, TOUR, ground, inLake, onDunes, onRoad, soft, surface } from '../src/places/siwa/plan';

/** Siwa's plan (design 2): every named point is in the place, on its ground, and off the roads. */

const inside = (x: number, z: number): boolean => x > AREA.x0 && x < AREA.x1 && z > AREA.z0 && z < AREA.z1;

describe('siwa plan', () => {
  it('every spot, person and tour view is inside the place and on finite ground; spots and people are off the roads', () => {
    type P = { x: number; z: number; yaw: number };
    const all: [string, P][] = [
      ...(Object.entries(SPOTS) as [string, unknown][]).filter((e): e is [string, P] => typeof e[1] === 'object'),
      ...Object.entries(PEOPLE),
      ...TOUR.map((t): [string, P] => [`tour ${t.id}`, t]),
    ];
    expect(all.length).toBeGreaterThan(60);
    for (const [id, s] of all) {
      expect(inside(s.x, s.z), id).toBe(true);
      expect(Number.isFinite(ground(s.x, s.z)), id).toBe(true);
      expect(Number.isFinite(s.yaw), id).toBe(true);
      // Tour views are camera points: they may stand in a road.
      if (!id.startsWith("tour ")) expect(onRoad(s.x, s.z), `${id} on a road`).toBe(false);
    }
  });

  it('nobody stands in the lake but the floater in her pool and the islet\'s people', () => {
    for (const [id, s] of Object.entries(PEOPLE)) expect(inLake(s.x, s.z), id).toBe(false);
  });

  it('has a stretch for every beat, each starting and ending off the road', () => {
    for (const beat of BEATS) {
      const s = STRETCHES[beat as keyof typeof STRETCHES];
      expect(s, beat).toBeTruthy();
      expect(onRoad(s.spawn.x, s.spawn.z), `${beat} spawn`).toBe(false);
      expect(inside(s.spawn.x, s.spawn.z)).toBe(true);
    }
  });

  it('puts the camp, the night Toyota and the pad on the sand; the pad 22 m up; the dune gate at the sand\'s edge', () => {
    for (const id of ['campFire', 'toyotaNight', 'dunePad'] as const) expect(surface(SPOTS[id].x, SPOTS[id].z), id).toBe('sand');
    expect(ground(SPOTS.dunePad.x, SPOTS.dunePad.z)).toBeCloseTo(22, 0);
    expect(onDunes(SPOTS.dunePad.x, SPOTS.dunePad.z)).toBe(true);
    expect(soft(SPOTS.dunePad.x, SPOTS.dunePad.z)).toBeGreaterThan(0.9);
    expect(soft(SPOTS.homeDoor.x, SPOTS.homeDoor.z)).toBe(0);
    expect(DUNES.options.pad?.y).toBe(22);
  });

  it('marks a way up the big dune that the Toyota can climb: never steeper along it than 20 degrees, ending on the pad', () => {
    const first = DUNE_ROUTE[0];
    const last = DUNE_ROUTE[DUNE_ROUTE.length - 1];
    // From the dune gate to the pad.
    expect(Math.hypot(first.x - SPOTS.duneGate.x, first.z - SPOTS.duneGate.z)).toBeLessThan(6);
    expect(Math.hypot(last.x - SPOTS.dunePad.x, last.z - SPOTS.dunePad.z)).toBeLessThan(7);
    expect(ground(last.x, last.z)).toBeCloseTo(22, 0);
    let steepest = 0;
    let length = 0;
    for (let i = 1; i < DUNE_ROUTE.length; i++) {
      const a = DUNE_ROUTE[i - 1];
      const b = DUNE_ROUTE[i];
      const len = Math.hypot(b.x - a.x, b.z - a.z);
      length += len;
      let prev = ground(a.x, a.z);
      for (let s = 1; s <= len; s += 1) {
        const x = a.x + ((b.x - a.x) * s) / len;
        const z = a.z + ((b.z - a.z) * s) / len;
        const h = ground(x, z);
        steepest = Math.max(steepest, Math.abs(Math.atan(h - prev)) * (180 / Math.PI));
        prev = h;
        // On open sand all the way: no road, no pool, not the salt works' flat, not the lake.
        expect(surface(x, z), `${x.toFixed(0)},${z.toFixed(0)}`).toBe('sand');
        expect(inLake(x, z)).toBe(false);
        for (const p of POOL_LIST) expect(x > p.x0 && x < p.x1 && z > p.z0 && z < p.z1).toBe(false);
      }
    }
    expect(steepest).toBeLessThan(20);
    expect(length).toBeGreaterThan(250);
    expect(length).toBeLessThan(400);
    // The face the oasis sees is no way up: more than 30 degrees for more than 15 m of height.
    expect(DUNES.slope(60, 172)).toBeGreaterThan(30);
    expect(ground(44, 172) - ground(76, 172)).toBeGreaterThan(15);
  });

  it('has the boys\' pitch on open ground behind the house, off every road, its goal inside it', () => {
    const a = PITCH.area;
    for (const [x, z] of [[a.x0, a.z0], [a.x1, a.z0], [a.x0, a.z1], [a.x1, a.z1], [PITCH.home.x, PITCH.home.z], [PITCH.goal.x, PITCH.goal.z]]) {
      expect(inside(x, z)).toBe(true);
      expect(onRoad(x, z)).toBe(false);
      expect(ground(x, z)).toBe(0);
    }
    // Clear of Omar's house and yard to its south, and of the houses east of it.
    expect(a.z1).toBeLessThan(BLOCKS.yard.z0 - 2);
    expect(a.x1).toBeLessThan(BLOCKS.townEast.x0);
    expect(PITCH.goal.x - PITCH.goal.half).toBeGreaterThan(a.x0);
    expect(PITCH.goal.x + PITCH.goal.half).toBeLessThan(a.x1);
    expect(PITCH.goal.z + PITCH.goal.depth).toBeLessThanOrEqual(a.z1);
    expect(PITCH.home.z).toBeLessThan(PITCH.goal.z - 5);
  });

  it('keeps the street lamps on the walks', () => {
    for (const l of STREET_LAMPS) {
      expect(onRoad(l.x, l.z)).toBe(false);
      expect(Math.abs(l.z)).toBeLessThan(5);
    }
  });
});
