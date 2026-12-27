import { BoxGeometry, Mesh, MeshStandardMaterial, Vector3, type BatchedMesh } from 'three';
import { describe, expect, it } from 'vitest';
import { openBuild, openPlace, type OpenPlan } from '../src/open/build';
import { Owned } from '../src/open/dispose';
import { BUILDERS } from '../src/places';
import type { PlaceContext } from '../src/places/place';
import { JOURNEYS } from '../src/play/beats';
import { styleOf } from '../src/play/cast';
import { Timeline } from '../src/play/timeline';
import { sheetFrom } from '../src/ui/map-sheet';
import type { Kit } from '../src/world/kit';
import { loadPerson } from './support/body';

/** A Kit that needs no files: one material per surface and options, as the real one caches. */
function fakeKit(): { kit: Kit; asked: string[] } {
  const asked: string[] = [];
  const made = new Map<string, MeshStandardMaterial>();
  const kit = {
    surface: async (id: string, options: object = {}) => {
      const key = id + JSON.stringify(options);
      asked.push(key);
      if (!made.has(key)) made.set(key, new MeshStandardMaterial({ name: id }));
      return made.get(key)!;
    },
  } as unknown as Kit;
  return { kit, asked };
}

const context = (own?: Owned): PlaceContext & { asked: string[] } => {
  const { kit, asked } = fakeKit();
  return { kit, cast: { person: (n) => loadPerson(n, styleOf(n)) }, time: new Timeline(), stage: {} as never, own, asked };
};

const plan = (): OpenPlan => ({
  id: 'siwa', area: { x0: -100, x1: 100, z0: -100, z1: 100 },
  ground: (x) => (x > 50 ? 2 : 0), onRoad: (x) => Math.abs(x) < 3, surface: () => 'sand',
  roads: [{ id: 'main', name: 'Main Road', kind: 'street', width: 6, pavement: 0, points: [{ x: 0, z: -90 }, { x: 0, z: 90 }] }],
  parked: [{ id: 'toyota', x: 8, z: 0, yaw: 0 }], tour: [{ x: 10, z: 10, yaw: 0 }],
  map: sheetFrom({ name: 'Map of a test', area: { x0: -100, x1: 100, z0: -100, z1: 100 }, washes: [], roads: [], where: { roads: [], nowhere: 'nowhere' } }),
  playerName: 'omar', playerBody: 'teen',
  stretches: {
    'siwa-morning': { spawn: { x: 60, z: 5, yaw: 1 }, view: { yaw: 1, pitch: 0.1 }, opening: { from: new Vector3(0, 5, 0), to: new Vector3(1, 5, 0), target: new Vector3(), fov: 40 }, exit: { prompt: 'In', at: new Vector3(20, 1, 0), stand: { x: 19, z: 0, yaw: 0 } } },
    'siwa-night': { spawn: { x: -20, z: -30, yaw: 2 }, view: { yaw: 2, pitch: 0.2 }, opening: { from: new Vector3(0, 9, 0), to: new Vector3(1, 9, 0), target: new Vector3(), fov: 50 }, exit: { prompt: 'Out', at: new Vector3(-40, 1, 0), stand: { x: -39, z: 0, yaw: 0 }, reach: 3 } },
  },
  look: { exposure: 1.1 }, far: 500, seed: 42,
});

describe('openBuild and openPlace', () => {
  it('starts with an empty scene, a collision world of the plan\'s size and a seeded dice', () => {
    const a = openBuild(context(), plan());
    const b = openBuild(context(), plan());
    expect(a.world.area).toEqual({ x0: -100, x1: 100, z0: -100, z1: 100 });
    expect(a.fixed.parent).toBe(a.scene);
    expect([a.lamps, a.glows, a.tints, a.ticks]).toEqual([[], [], [], []]);
    const rolls = [a.rand(), a.rand(), a.rand()];
    expect(rolls).toEqual([b.rand(), b.rand(), b.rand()]);
    expect(new Set(rolls).size).toBe(3);
    for (const r of rolls) { expect(r).toBeGreaterThanOrEqual(0); expect(r).toBeLessThan(1); }
    // Two builds never share a list or a registry.
    expect(a.own).not.toBe(b.own);
    expect(a.ticks).not.toBe(b.ticks);
  });

  it('uses the registry it is given, so the game can free what the build made', () => {
    const own = new Owned();
    expect(openBuild(context(own), plan()).own).toBe(own);
  });

  it('assembles a place that answers for its plan and begins in its first stretch', async () => {
    const c = openBuild(context(), plan());
    const place = await openPlace(c);
    expect(place.id).toBe('siwa');
    expect(place.playerName).toBe('omar');
    expect(place.far).toBe(500);
    expect(place.actors.map((a) => a.name)).toEqual(['omar']);
    expect(place.spawn).toEqual({ x: 60, z: 5, yaw: 1 });
    expect(place.exit).toMatchObject({ id: 'exit', enabled: true, prompt: 'In' });
    const me = place.actors[0].person;
    expect([me.position.x, me.position.z]).toEqual([60, 5]);
    // The body stands on the plan's ground, not on y = 0.
    expect(me.ground(60, 5)).toBe(2);
    expect(place.surface(0, 0)).toBe('sand');
    const open = place.open!;
    expect(open.ground(60, 0)).toBe(2);
    expect(open.onRoad(1, 0)).toBe(true);
    expect(open.roads).toBe(c.plan.roads);
    expect(open.parked).toBe(c.plan.parked);
    expect(open.tour).toBe(c.plan.tour);
    expect(open.map).toBe(c.plan.map);
    expect(open.crowd).toBeNull();
  });

  it('moves spawn, view, opening and exit with the stretch, tells the place, and refuses a beat it has no stretch for', async () => {
    const c = openBuild(context(), plan());
    const glow = new MeshStandardMaterial();
    c.glows.push({ material: glow, golden: 0, night: 2, late: 3 });
    const begun: string[] = [];
    const place = await openPlace(c, { begin: (beat, s) => begun.push(`${beat.id}:${s.exit.prompt}`) });
    const spawn = place.spawn;
    const exit = place.exit;
    place.begin!({ id: 'siwa-night', place: 'siwa', hour: 'late' });
    // The same objects, changed in place: the game holds on to them.
    expect(place.spawn).toBe(spawn);
    expect(place.exit).toBe(exit);
    expect(spawn).toEqual({ x: -20, z: -30, yaw: 2 });
    expect(place.view).toEqual({ yaw: 2, pitch: 0.2 });
    expect(place.opening.fov).toBe(50);
    expect(exit).toMatchObject({ prompt: 'Out', reach: 3, id: 'exit' });
    expect(glow.emissiveIntensity).toBe(3);
    expect(begun).toEqual(['siwa-morning:In', 'siwa-night:Out']);
    expect([place.actors[0].person.position.x, place.actors[0].person.position.z]).toEqual([-20, -30]);
    expect(() => place.begin!({ id: 'siwa-afternoon', place: 'siwa' })).toThrow(/no stretch for beat "siwa-afternoon"/);
    expect(() => place.begin!({ id: 'afternoon', place: 'town' })).toThrow(/no stretch/);
  });

  it("runs the place's update before the build's ticks, with the player as focus", async () => {
    const c = openBuild(context(), plan());
    const log: string[] = [];
    c.ticks.push((dt, now) => log.push(`tick ${dt} ${now}`));
    const place = await openPlace(c, { update: (dt, now, _camera, focus) => log.push(`update ${dt} ${now} ${focus.x}`) });
    place.update(0.5, 3, new Vector3());
    expect(log).toEqual(['update 0.5 3 60', 'tick 0.5 3']);
  });

  it('merges what never moves into squares and one batch per material', async () => {
    const c = openBuild(context(), plan());
    const wall = new MeshStandardMaterial({ name: 'wall' });
    for (const x of [-80, -30, 30, 80]) for (const z of [-60, 60]) {
      const m = new Mesh(new BoxGeometry(2, 2, 2), wall);
      m.position.set(x, 1, z);
      c.fixed.add(m);
    }
    await openPlace(c);
    const batches = c.fixed.children.filter((o) => (o as BatchedMesh).isBatchedMesh) as BatchedMesh[];
    expect(batches).toHaveLength(1);
    expect(batches[0].material).toBe(wall);
    expect(batches[0].instanceCount).toBe(8);
    expect(c.fixed.children.filter((o) => o.name.startsWith('tile ')).length).toBe(8);
  });

  it('disposes once: the place\'s own undoing first, then everything registered', async () => {
    const own = new Owned();
    const c = openBuild(context(own), plan());
    const log: string[] = [];
    own.add({ dispose: () => log.push('registered') });
    const place = await openPlace(c, { dispose: () => log.push(`place sees ${own.size}`) });
    place.open!.dispose();
    place.open!.dispose();
    expect(log).toEqual(['place sees 1', 'registered']);
  });

  it('puts the player back at the start of the stretch on reset', async () => {
    const c = openBuild(context(), plan());
    let reset = 0;
    const place = await openPlace(c, { reset: () => { reset++; } });
    place.actors[0].person.place(0, 0, 0);
    place.reset();
    expect([place.actors[0].person.position.x, place.actors[0].person.position.z]).toEqual([60, 5]);
    expect(reset).toBe(1);
  });
});

/*
 * The three journeys' places are real now, too big to build without a browser (textures,
 * renderer passes, a hundred models). What the placeholder test protected is the contract
 * between a journey and its place: one stretch per beat, spawns apart, every spawn and way on
 * inside the place and on its ground, the way on some walk away, a player, a tour and a map
 * that knows where the spawns are. That is read from the plans themselves. The placeholder
 * builder is still what a new place starts from, so it is built here as before.
 */
const PLANS: Record<'redsea' | 'siwa' | 'stockholm', () => Promise<OpenPlan>> = {
  redsea: async () => (await import('../src/places/redsea/plan')).PLAN,
  siwa: async () => (await import('../src/places/siwa/open-plan')).SIWA_PLAN,
  stockholm: async () => (await import('../src/places/stockholm/plan')).stockholmPlan(),
};

describe('the three journeys\' places', () => {
  for (const id of ['redsea', 'siwa', 'stockholm'] as const) {
    it(`${id}: has a stretch for each beat of its journey, inside the place, with the way on a walk away`, async () => {
      const plan = await PLANS[id]();
      expect(plan.id).toBe(id);
      const inside = (x: number, z: number): boolean => x > plan.area.x0 && x < plan.area.x1 && z > plan.area.z0 && z < plan.area.z1;
      const spawns = new Set<string>();
      for (const beat of JOURNEYS[id].beats) {
        expect(beat.place).toBe(id);
        const s = plan.stretches[beat.id];
        expect(s, beat.id).toBeDefined();
        const { spawn, exit } = s!;
        spawns.add(`${spawn.x.toFixed(2)},${spawn.z.toFixed(2)}`);
        for (const p of [spawn, exit.stand]) {
          expect(inside(p.x, p.z), `${beat.id} ${p.x},${p.z}`).toBe(true);
          expect(Number.isFinite(plan.ground(p.x, p.z))).toBe(true);
        }
        expect(Number.isFinite(spawn.yaw)).toBe(true);
        expect(exit.prompt.trim().length).toBeGreaterThan(0);
        // The way on is some way off, so arriving is not the same as starting: at least a few
        // steps beyond its reach (Siwa's night camp has its tent 6.4 m from where she starts).
        expect(Math.hypot(exit.at.x - spawn.x, exit.at.z - spawn.z), beat.id).toBeGreaterThan((exit.reach ?? 1.35) + 3);
        // The map can say where each start is.
        expect(plan.map.whereIs(spawn.x, spawn.z).length).toBeGreaterThan(0);
      }
      expect(spawns.size).toBe(3);
      // A stretch for no beat of the journey would never be played.
      expect(Object.keys(plan.stretches).sort()).toEqual(JOURNEYS[id].beats.map((b) => b.id).sort());
      expect(plan.playerName.length).toBeGreaterThan(0);
      expect(plan.tour.length).toBeGreaterThan(0);
      for (const t of plan.tour) expect(inside(t.x, t.z), `tour ${t.x},${t.z}`).toBe(true);
      expect(typeof BUILDERS[id]).toBe('function');
    });
  }

  it('the placeholder builder still makes an open place with a stretch per beat on 40 m of flat ground', async () => {
    const { stubPlace } = await import('../src/open/stub');
    const own = new Owned();
    const place = await stubPlace(context(own), { journey: 'siwa', name: 'Siwa', playerName: 'omar', playerBody: 'teen', ground: 'sand_03', sky: 0x9ab8d8, sun: 0xfff0d8 });
    expect(place.id).toBe('siwa');
    expect(place.world.area).toEqual({ x0: -20, x1: 20, z0: -20, z1: 20 });
    const spawns = new Set<string>();
    for (const beat of JOURNEYS.siwa.beats) {
      place.begin!(beat);
      const { x, z } = place.spawn;
      spawns.add(`${x.toFixed(2)},${z.toFixed(2)}`);
      expect(place.open!.ground(x, z)).toBe(0);
      expect(Math.hypot(place.exit.stand.x - x, place.exit.stand.z - z)).toBeGreaterThan(8);
    }
    expect(spawns.size).toBe(3);
    expect(place.actors.find((a) => a.name === place.playerName)).toBeDefined();
    expect(place.open!.map.whereIs(0, 0)).toBe('on the open ground');
    expect(place.open!.map.whereIs(50, 0)).toBe('at the edge of the ground');
    place.update(1 / 60, 0, new Vector3(0, 3, -8));
    place.open!.dispose();
  });
});
