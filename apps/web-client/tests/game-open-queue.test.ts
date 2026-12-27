import { PerspectiveCamera, Scene, Vector3 } from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PlaceId } from '../src/places/place';

/**
 * The open-place queue and unloading, with the places, the stage and the screen replaced by
 * small stand-ins: at no moment are two open places kept, an overtaken request never builds,
 * the freed place's moments and descriptor are let go, the caches are told, and a place marked
 * as buildable once per page goes through a reload.
 */

const built: PlaceId[] = [];
const freed: string[] = [];
/** What the caches were told when a place went: `kit:siwa<-bedroom,stockholm` is "siwa dropped while those were loaded". */
const dropped: string[] = [];
/** Builds wait for this, so a test can hold one in flight. */
let gate: Promise<void> = Promise.resolve();

function fakePlace(id: PlaceId): unknown {
  const person = { position: new Vector3(), yaw: 0, lookTarget: null, object: { visible: true }, speed: 0, place() {}, headPosition: (v: Vector3) => v, feet: {}, arms: {} };
  const player = { name: 'p', person, walker: { cancel() {}, busy: false, burden: 1, drag: 1 }, hands: { reset() {} } };
  const open = ['town', 'redsea', 'siwa', 'stockholm'].includes(id);
  return {
    id, scene: new Scene(), world: {}, playerName: 'p', actors: [player], hotspots: [], drops: [], far: 100,
    spawn: { x: 0, z: 0 }, view: { yaw: 0, pitch: 0 }, opening: { from: new Vector3(), to: new Vector3(), target: new Vector3(), fov: 40 },
    exit: { id: 'exit', at: new Vector3(), stand: { x: 0, z: 0, yaw: 0 }, prompt: 'On', enabled: true, line: '' },
    surface: () => 'stone', update() {}, reset() {}, look: {},
    open: open ? { dispose: () => freed.push(`open:${id}`), map: null, roads: [], parked: [], tour: [], crowd: null, ground: () => 0, onRoad: () => false } : undefined,
  };
}

vi.mock('../src/places', () => {
  const builder = (id: PlaceId) => async () => { await gate; built.push(id); return fakePlace(id); };
  return { BUILDERS: Object.fromEntries(['town', 'bedroom', 'street', 'cafe', 'bookshop', 'launderette', 'redsea', 'siwa', 'stockholm'].map((id) => [id, builder(id as PlaceId)])) };
});
vi.mock('../src/stories', () => ({
  STORIES: { siwa: async () => [async () => ({ moment: { id: 'm', beats: [], actors: [], dispose: () => freed.push('moment:siwa') } })] },
}));
vi.mock('../src/play/director', () => ({
  Director: class { load() {} stop() {} begin() {} },
  ownThings: async (_s: unknown, _w: unknown, make: () => Promise<unknown>) => ({ ...(await make() as object), own: {} }),
  readFor: () => 1,
}));

const { Game, Superseded } = await import('../src/play/game');
const { saveStore } = await import('../src/play/settings');

/** Answers every call with false and keeps whatever is set on it. */
const anything = (): object => new Proxy({} as Record<string | symbol, unknown>, { get: (t, k) => (k in t ? t[k] : () => false), set: (t, k, v) => { t[k] = v; return true; } });

/** Kit and Company as the game uses them when loading and freeing: a view per place, and the drop. */
function cache(name: string): object {
  const c = { for: () => c, owns: () => false, drop: (id: string, alive: ReadonlySet<string>) => { dropped.push(`${name}:${id}<-${[...alive].sort().join(',')}`); return 0; } };
  return c;
}

function makeGame() {
  const stage = {
    camera: new PerspectiveCamera(), scene: null as Scene | null,
    show(s: Scene) { stage.scene = s; }, clear() { stage.scene = null; }, disposeSky() {},
    renderer: { compileAsync: async () => {}, renderLists: { dispose() {} } },
    light: async () => {},
  };
  const store = new Map<string, string>();
  (globalThis as Record<string, unknown>).localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); } };
  const game = new Game(stage as never, anything() as never, anything() as never, anything() as never, cache('kit') as never, cache('cast') as never, { reduceMotion: true } as never, saveStore());
  const loaded = (): PlaceId[] => [...(game as unknown as { loaded: Map<PlaceId, unknown> }).loaded.keys()];
  return { game, stage, loaded };
}

beforeEach(() => {
  built.length = 0;
  freed.length = 0;
  dropped.length = 0;
  gate = Promise.resolve();
  (globalThis as Record<string, unknown>).document = { hidden: false };
});
afterEach(() => { delete (globalThis as Record<string, unknown>).document; delete (globalThis as Record<string, unknown>).localStorage; });

const openOnes = (ids: PlaceId[]): PlaceId[] => ids.filter((p) => ['town', 'redsea', 'siwa', 'stockholm'].includes(p));

describe('one open place at a time', () => {
  it('frees the open place behind the title before building the next, with its moments and descriptor', async () => {
    const { game, loaded, stage } = makeGame();
    await game.start(0, 'siwa');
    expect(game.journey.id).toBe('siwa');
    expect(loaded()).toEqual(['siwa']);
    const siwa = stage.scene!;
    await game.start(0, 'stockholm');
    expect(loaded()).toEqual(['stockholm']);
    expect(freed).toEqual(['moment:siwa', 'open:siwa']);
    // The caches are told last, and told who is still there: nobody.
    expect(dropped).toEqual(['kit:siwa<-', 'cast:siwa<-']);
    expect(siwa.userData.dead).toBe(true);
    expect(stage.scene).not.toBe(siwa);
  });

  it('never builds a request that a newer one overtook, and never holds two open places', async () => {
    const { game, loaded } = makeGame();
    let open!: () => void;
    gate = new Promise((r) => { open = r; });
    const a = game.start(0, 'redsea');
    const b = game.start(0, 'siwa');
    const c = game.start(0, 'stockholm');
    await new Promise((r) => setTimeout(r, 120));
    open();
    await Promise.all([a, b, c]);
    // The first was already building when the others came; the middle one never started.
    expect(built).not.toContain('siwa');
    expect(built[built.length - 1]).toBe('stockholm');
    expect(openOnes(loaded())).toEqual(['stockholm']);
    expect(game.journey.id).toBe('stockholm');
  });

  it('keeps rooms loaded beside an open place', async () => {
    const { game, loaded } = makeGame();
    await game.start(1, 'harbor');
    await game.start(0, 'siwa');
    expect(loaded().sort()).toEqual(['bedroom', 'siwa']);
  });

  it('builds Harbor again in the same page after it was freed, and tells the caches which rooms still stand', async () => {
    const { game, loaded } = makeGame();
    const reloads: unknown[] = [];
    game.onReload = (at) => reloads.push(at);
    await game.start(1, 'harbor');
    await game.start(0, 'harbor');
    await game.start(0, 'siwa');
    expect(loaded().sort()).toEqual(['bedroom', 'siwa']);
    expect(dropped).toEqual(['kit:town<-bedroom', 'cast:town<-bedroom']);
    await game.start(2, 'harbor');
    expect(reloads).toEqual([]);
    expect(built.filter((p) => p === 'town')).toHaveLength(2);
    expect(loaded().sort()).toEqual(['bedroom', 'town']);
  });

  it('goes through a reload for a place marked as buildable once per page', async () => {
    const { ONCE_PER_PAGE } = await import('../src/play/game');
    const once = ONCE_PER_PAGE as Set<PlaceId>;
    once.add('town');
    try {
      const { game, loaded } = makeGame();
      const reloads: unknown[] = [];
      game.onReload = (at) => reloads.push(at);
      await game.start(0, 'harbor');
      await game.start(0, 'siwa');
      expect(loaded()).toEqual(['siwa']);
      await game.start(2, 'harbor');
      expect(reloads).toEqual([{ journey: 'harbor', index: 2 }]);
      expect(built.filter((p) => p === 'town')).toHaveLength(1);
      expect(loaded()).toEqual(['siwa']);
    } finally {
      once.delete('town');
    }
  });

  it('shows the last journey behind the title on a fresh page', async () => {
    const { game } = makeGame();
    saveStoreNote('stockholm');
    await game.title();
    expect(game.journey.id).toBe('stockholm');
    expect(game.place.id).toBe('stockholm');
    expect(game.mode).toBe('title');
  });

  it('refuses to keep an answer for a stretch that has no chapter question', async () => {
    const { game } = makeGame();
    await game.start(0, 'siwa');
    const choose = (game as unknown as { choose: (h: unknown) => Promise<void> }).choose.bind(game);
    // A Siwa stretch with a question would write choices[-1]; the guard stops it before anything is kept.
    Object.defineProperty(game, 'chapter', { get: () => ({ choice: { title: '', text: '', options: ['a', 'b'], results: [], quiet: {} } }) });
    (game as unknown as { wonder: () => Promise<number> }).wonder = async () => 0;
    await expect(choose({ at: new Vector3() })).rejects.toThrow(/no place to keep its answer/);
    expect(game.save.choices).toEqual([]);
  });

  it('names the overtaken request for what it is', () => {
    expect(new Superseded('siwa').message).toContain('siwa');
  });
});

/** The journey played last, as the store keeps it. */
function saveStoreNote(id: string): void {
  (globalThis as { localStorage: Storage }).localStorage.setItem('echo.journey', id);
}
