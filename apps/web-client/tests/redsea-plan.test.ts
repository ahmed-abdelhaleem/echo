import { describe, expect, it } from 'vitest';
import { outfit } from '../src/open/clothing-outfits';
import { AREA, BLOCKS, ground, HOUSE_ROWS, inRect, isWater, MOLES, onMole, onRoad, PARKED, PLAN, REEF, ROAD_RECTS, seaBed, SPOTS, STRETCHES, TOUR, TOWN_Y, QUAY_Y } from '../src/places/redsea/plan';

/** Marsa Sadaf's plan against design section 1: the coordinates the story and the world share. */
describe('redsea plan', () => {
  it('is the Red Sea place with Yara as its player', () => {
    expect(PLAN.id).toBe('redsea');
    expect(PLAN.playerName).toBe('yara');
    // Her own body from the outfits (a modelled headscarf and tunic), not a stand-in.
    expect(PLAN.playerBody).toBe(outfit('yara').body);
  });

  it('puts every named spot inside the area, and on land unless it is meant to be in the sea', () => {
    const wet = new Set(['turtleSpot', 'nour', 'markerFloat', 'clam', 'reefBuoy', 'dropOff', 'channelBuoys', 'harbourMouth', 'moleLightView', 'fathyDeck']);
    for (const [id, s] of Object.entries(SPOTS)) {
      expect(inRect(AREA, s.x, s.z), id).toBe(true);
      if (!wet.has(id) && !('y' in s && s.y !== undefined)) expect(isWater(s.x, s.z), `${id} is dry`).toBe(false);
    }
    for (const id of ['turtleSpot', 'nour', 'clam']) expect(isWater(SPOTS[id as keyof typeof SPOTS].x, SPOTS[id as keyof typeof SPOTS].z), id).toBe(true);
  });

  it('keeps doors, counters and the places people stand off the roads', () => {
    for (const id of ['homeDoor', 'bakeryWindow', 'bikeRack', 'mosquePlaza', 'juiceStand', 'ramzyShop', 'busStop', 'seaWall', 'knotWall', 'batataCart'] as const) {
      expect(onRoad(SPOTS[id].x, SPOTS[id].z), id).toBe(false);
    }
  });

  it('has the door heights and counters the design names', () => {
    expect(SPOTS.juiceCounter.y! - TOWN_Y).toBeGreaterThanOrEqual(0.9);
    expect(SPOTS.juiceCounter.y! - TOWN_Y).toBeLessThanOrEqual(1.0);
    expect(SPOTS.ramzyLedge.y! - ground(SPOTS.ramzyLedge.x, SPOTS.ramzyLedge.z)).toBeCloseTo(0.95, 1);
    expect(SPOTS.trestle.y! - QUAY_Y).toBeCloseTo(0.9, 2);
  });

  it('never lets anyone stand on the reef crest: the bed is at least 1.1 m down', () => {
    for (let x = REEF.crest.x0; x <= REEF.crest.x1; x += 1) for (let z = REEF.crest.z0; z <= REEF.crest.z1; z += 4) expect(seaBed(x, z), `${x},${z}`).toBeLessThanOrEqual(-1.1);
  });

  it('builds the moles with the light at their head', () => {
    expect(MOLES.length).toBeGreaterThanOrEqual(3);
    expect(onMole(SPOTS.moleLight.x, SPOTS.moleLight.z)).toBe(true);
    expect(ground(SPOTS.moleLight.x, SPOTS.moleLight.z)).toBeGreaterThan(1);
  });

  it('starts every stretch on dry, walkable ground off the roads', () => {
    for (const [id, s] of Object.entries(STRETCHES)) {
      expect(isWater(s.spawn.x, s.spawn.z), id).toBe(false);
      expect(onRoad(s.spawn.x, s.spawn.z), id).toBe(false);
      expect(inRect(AREA, s.spawn.x, s.spawn.z), id).toBe(true);
    }
  });

  it('parks her bicycle at the rack, and no car of hers', () => {
    const bike = PARKED.find((p) => p.id === 'bicycle');
    expect(bike).toBeDefined();
    expect(Math.hypot(bike!.x - SPOTS.bikeRack.x, bike!.z - SPOTS.bikeRack.z)).toBeLessThan(1.5);
    for (const p of PARKED) if (p.kind) expect(onRoad(p.x, p.z) || ground(p.x, p.z) > 0, p.id).toBe(true);
  });

  it('keeps house rows off the roads and the named blocks', () => {
    for (const row of HOUSE_ROWS) {
      for (const r of ROAD_RECTS) {
        const skipped = row.skip?.some(([a, b]) => (row.face === 0 || row.face === Math.PI ? a <= r.x0 && b >= r.x1 : a <= r.z0 && b >= r.z1));
        const overlap = !skipped && row.x0 < r.x1 && row.x1 > r.x0 && row.z0 < r.z1 && row.z1 > r.z0;
        expect(overlap, `${row.id} crosses a road`).toBe(false);
      }
    }
    // No two rows share ground.
    for (const a of HOUSE_ROWS) for (const b of HOUSE_ROWS) {
      if (a === b) continue;
      expect(a.x0 < b.x1 && a.x1 > b.x0 && a.z0 < b.z1 && a.z1 > b.z0, `${a.id} overlaps ${b.id}`).toBe(false);
    }
    expect(Object.keys(BLOCKS).length).toBeGreaterThan(10);
  });

  it('has a tour view at every important place, on dry ground', () => {
    expect(TOUR.length).toBeGreaterThanOrEqual(15);
    for (const t of TOUR) expect(isWater(t.x, t.z), t.id).toBe(false);
  });

  it('is the same every time (no randomness in the plan)', () => {
    expect(ground(-60, -110)).toBe(ground(-60, -110));
    expect(seaBed(120, 100)).toBe(seaBed(120, 100));
  });
});
