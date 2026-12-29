import { Box3, Frustum, Matrix4, PointLight, Sphere, Vector3 } from 'three';
import type { Sound } from '../audio/sound';
import { angleTo, clamp, damp } from '../character/clips';
import { road } from '../drive/road-state';
import { disposeLoaded, Owned, textureBytes, texturesIn } from '../open/dispose';
import { BUILDERS } from '../places';
import { OPEN_PLACES, type Actor, type Drop, type Hotspot, type Motion, type Place, type PlaceId, type Stagecraft } from '../places/place';
import { freeAllSeats } from '../places/town-seats';
import type { Stage } from '../render/stage';
import { log } from '../review/events';
import { STORIES } from '../stories';
import { useAlbum } from '../stories/do-camera';
import { keep as keepPicture } from '../stories/shared/camera';
import { SIDES, STORY, type Chapter, type Decision } from '../story/text';
import type { Action, Hud, Mark } from '../ui/hud';
import { cardPicture } from '../ui/title-cards';
import type { Kit } from '../world/kit';
import { JOURNEYS, type Beat, type Journey, type JourneyId } from './beats';
import { CameraRig, type Framing } from './camera';
import type { Company } from './cast';
import { Director, ownThings, readFor, type Own } from './director';
import type { Action as InputAction, InputReader } from './input';
import type { Item } from './item';
import type { Loan, Moment } from './moment';
import type { At, Save, SaveStore, Settings } from './settings';
import { Cancelled, Timeline } from './timeline';
import type { RoadEvent, Vehicle } from './vehicle';
import { hearingOf } from './hearing';

/** The three chapters that end in a decision, in the order their answers are saved. */
export const CHOICES = ['bedroom', 'street', 'cafe'] as const;

type Mode = 'title' | 'loading' | 'opening' | 'free' | 'busy' | 'drive' | 'ending';

export type { At } from './settings';

/**
 * How the game moves from one open place to another. 'dispose' frees the old place in this page;
 * 'reload' goes through a page reload (main.ts, echo.resume), which frees everything by definition.
 */
export const SWITCH: 'dispose' | 'reload' = 'dispose';

/**
 * Open places that may be built only once per page: coming back to one after it was freed
 * reloads the page instead. Empty: `tools/memory-check.mjs` shows Harbor is the same town,
 * to the millimetre, when it is built a second time in one page. A place whose second build
 * cannot be made identical is named here rather than compared more loosely.
 */
export const ONCE_PER_PAGE: ReadonlySet<PlaceId> = new Set<PlaceId>();

/** How many pictures a journey's album keeps: the newest. */
const ALBUM_SIZE = 12;

/** Where things stand after `Game.settle`, rounded to the millimetre: two of these from the same place and seed must be equal. */
export interface Snapshot {
  player: { x: number; z: number; yaw: number };
  /** The place's own people and every story's, in the order they were made. */
  people: { name: string; x: number; z: number }[];
  census: { body: string; state: string; x: number; z: number }[];
  traffic: { x: number; z: number; yaw: number }[];
  seats: string[];
}

/** Further than this from where a walk was to end, metres, is not having got there. */
const ARRIVED = 1.2;
/** A load that a newer start() or title() overtook before it began building. */
export class Superseded extends Error {
  constructor(id: PlaceId) { super(`Loading ${id} was overtaken by a newer request`); }
}

/** One of the two answers, or 2: no answer, which is one as well. */
type Pick = 0 | 1 | 2;

interface Loaded { place: Place; time: Timeline; moments: { moment: Moment; time: Timeline; own: Own }[]; /** What an open place registered to be freed with it. */ own?: Owned }

/** What the player could do right now. */
interface Offer { id: string; prompt: string; at: Vector3; run: () => void; /** Given a negative bias: always at hand (the phone's camera). */ ambient?: boolean }

/** A question that stays open while the player walks about. */
interface Question {
  /** Whom or what the question is about; from far off it waits. */
  about: Vector3;
  /** Not before this moment on the game clock. */
  from: number;
  options: { label: string; at?: Vector3; reach?: number }[];
  /** 0 or 1 for the answers, 2 for leaving it open. */
  pick: (i: Pick) => void;
}

const v = new Vector3();
const head = new Vector3();
const view = new Frustum();
const viewProjection = new Matrix4();
const bounds = new Sphere(new Vector3(), 1.2);

/**
 * The places that are held to 420 MB of textures (tools/memory-check.mjs). Harbor is not one of
 * them and its pictures are untouched. A body's pictures are 1024 x 1024 as shipped: colour and
 * normal for body and head, and its hair. Everyone but the player is seen from four metres and
 * more (the camera stands three metres behind her), where a body covers some 500 pixels of a
 * 1080-line picture and half the size is what the card samples anyway. The player's own body
 * keeps the shipped size (`cast.person(name, { full: true })`, open/build.ts).
 */
const LEAN_PLACES: ReadonlySet<PlaceId> = new Set<PlaceId>(['redsea', 'siwa', 'stockholm']);
// Surfaces keep their colour (the ground under the camera is seen from a metre and a half); their normal maps
// and the picture that carries occlusion and roughness are halved, and so is every picture of a prop.
const LEAN = { bodies: { colour: 2, normal: 4 }, surfaces: { colour: 1, normal: 2, other: 2, props: 2 } } as const;

export class Game {
  mode: Mode = 'title';
  paused = false;
  place!: Place;
  time = new Timeline();
  readonly rig: CameraRig;
  index = 0;
  seen = new Set<string>();
  chosen: 0 | 1 | null = null;
  carrying: Item | null = null;
  private readonly loaded = new Map<PlaceId, Loaded>();
  private player!: Actor;
  private clock = 0;
  /** Time not yet played out by bodies nobody is looking at. */
  private saved = new WeakMap<Actor, { time: number; frames: number }>();
  private offer: Offer | null = null;
  private answers: Action[] | null = null;
  private question: Question | null = null;
  car: Vehicle | null = null;
  readonly director: Director;
  /** Set while visiting a place on the side: where to come back to. */
  private side: { place: Loaded; x: number; z: number; yaw: number } | null = null;
  /** How hard the player is pushing to move, and whether that began after the current action did. */
  private push = 0;
  private armed = false;
  private urge = false;
  /** An authored view that lasts until the player moves or looks elsewhere. */
  private glance: { until: number } | null = null;
  private objectiveOverride: string | null = null;
  /** The objective line a moment asked for (`stage.objective`), until it gives it back or the stretch changes. */
  private momentObjective: string | null = null;
  private readonly gaze = new Vector3();
  private readonly shotFrame: Framing = { position: new Vector3(), target: new Vector3(), fov: 40 };
  private readonly focusPoint = new Vector3();
  private focusAmount = 0;
  /** A held item that is out of sight together with the player. */
  private hidden: Item | null = null;
  private focusWanted = 0;
  /** Soft light near the lens so small things stay readable in a dark room. */
  private readonly reading = new PointLight(0xfff0dc, 0, 1.6, 1.6);
  private titleTime = 0;
  /** Bumped on every restart or chapter change so stale sequences stop. */
  private run = 0;
  /** Bumped by every start() and title(); an older call that wakes up after a newer one began gives way. */
  private entry = 0;
  /** A place being built, so two calls never build the same one twice. */
  private readonly building = new Map<PlaceId, Promise<Loaded>>();
  /** Called when a chapter cannot be loaded; the game is left waiting on the loading screen. */
  onFail: (error: unknown, at: At | null) => void = (e) => { throw e; };
  /** Called instead of building when the move must go through a page reload (see SWITCH); null goes back to the title. */
  onReload: (at: At | null) => void = () => { throw new Error('Game.onReload is not set'); };
  /** The journey being played, or shown behind the title. */
  journey: Journey = JOURNEYS.harbor;
  /** Whether the title has been shown on this page: the first time it shows the journey played last. */
  private titled = false;
  /** Loads of open places, one after the other, so two are never built or kept at once. */
  private openTurn: Promise<unknown> = Promise.resolve();
  /** The open place the newest request wants; older queued requests give way to it. */
  private wantedOpen: PlaceId | null = null;
  /** Open places freed in this page that cannot be built again in it (see ONCE_PER_PAGE). */
  private readonly spent = new Set<PlaceId>();
  /** Swimming, floating or skating in place of walking, while the place says so. */
  private motion: Motion | null = null;
  /** Pictures per journey, oldest first, for the ending and the title card. Whichever camera takes one, it lands in the current journey's. */
  readonly albums: Record<JourneyId, string[]> = { harbor: [], redsea: [], siwa: [], stockholm: [] };

  constructor(
    readonly stage: Stage, readonly hud: Hud, readonly input: InputReader, readonly sound: Sound,
    private readonly kit: Kit, private readonly cast: Company, readonly settings: Settings, readonly saves: SaveStore,
  ) {
    this.rig = new CameraRig(stage.camera, null as never);
    this.director = new Director({
      player: () => this.player,
      car: () => this.car,
      speak: (at, name, text) => hud.speak(at, name, text),
      think: (text) => { hud.think(text); return () => hud.think(''); },
      carry: (item) => this.setCarrying(item),
      sound: (name, at) => sound.play(name, at),
      borrow: (run) => this.lend(run),
      changed: () => this.saves.write(this.journey.id),
      objective: (text) => { this.momentObjective = text; },
    }, () => this.save.evening);
    input.onAction = (a, pad) => this.action(a, pad);
    input.canLook = () => (this.mode === 'free' || this.mode === 'drive') && !this.paused && !this.hud.menu();
    input.onLockLost = () => { if (this.playable && !this.paused) this.setPaused(true); };
  }

  get beat(): Beat { return this.journey.beats[this.index]; }
  /** The current journey's save. Always the store's own object, so nothing holds a stale copy. */
  get save(): Save { return this.saves.get(this.journey.id); }
  /** The pictures taken in the current journey, oldest first. */
  pictures(journey: JourneyId = this.journey.id): string[] { return this.albums[journey].slice(); }
  /** A journey begun afresh starts with an empty album. */
  forget(journey: JourneyId): void { this.albums[journey].length = 0; }
  /** Play this journey from now on: its save and its album. */
  private setJourney(journey: Journey): void {
    this.journey = journey;
    // Harbor's camera keeps its pictures through its own module; point it at the journey's list.
    useAlbum(this.albums[journey.id]);
  }
  private get chapter(): Chapter { return this.side ? SIDES[this.place.id as keyof typeof SIDES] : STORY[this.beat.id]; }
  /** Whether the way on is open. */
  private get done(): boolean { return this.chosen !== null || this.unsaid || !this.chapter.choice; }
  /** The question of this part was left open on purpose. */
  private unsaid = false;
  /** The answer is given and what follows is being shown. */
  private outcome = false;
  /** What follows is played out fast, unseen. */
  private racing = false;
  /** Habits as they were when this part began, for when it is played again. */
  private before: { evening: object; beat: string; habits: Record<string, number> } | null = null;

  // ---------------------------------------------------------------- chapters

  private load(id: PlaceId, c: Chapter): Promise<Loaded> {
    if (!OPEN_PLACES.includes(id)) return this.fetch(id, c);
    this.wantedOpen = id;
    const job = this.openTurn.catch(() => {}).then(() => this.openJob(id, c));
    this.openTurn = job;
    return job;
  }

  /** One turn of the open-place queue: free any other open place, then fetch this one. */
  private async openJob(id: PlaceId, c: Chapter): Promise<Loaded> {
    // A request that a newer one overtook never builds; the newer one is queued behind it.
    if (id !== this.wantedOpen) throw new Superseded(id);
    for (const other of [...this.loaded.keys()]) if (other !== id && OPEN_PLACES.includes(other)) this.unload(other);
    return this.fetch(id, c);
  }

  private async fetch(id: PlaceId, c: Chapter): Promise<Loaded> {
    let l = this.loaded.get(id);
    if (!l) {
      this.hud.show('loading');
      this.hud.loading(c.title, c.setting, 0.04);
      let building = this.building.get(id);
      if (!building) {
        building = this.build(id, c);
        this.building.set(id, building);
        building.catch(() => this.building.delete(id));
      }
      l = await building;
    }
    return l;
  }

  private async build(id: PlaceId, c: Chapter): Promise<Loaded> {
    await new Promise((r) => setTimeout(r, 60));
    const time = new Timeline();
    // Each place asks the caches through its own view, so it is known who still needs what (see unload).
    // The new open places are given smaller pictures of bodies and of surfaces' normal maps (see LEAN).
    // `?lean=0` (dev builds) gives them the shipped sizes again, to compare pictures side by side.
    const lean = LEAN_PLACES.has(id) && !(import.meta.env?.DEV && typeof location !== 'undefined' && new URLSearchParams(location.search).get('lean') === '0');
    const kit = this.kit.for(id, lean ? { lean: LEAN.surfaces } : {});
    const cast = this.cast.for(id, lean ? { lean: LEAN.bodies } : {});
    const own = OPEN_PLACES.includes(id) ? new Owned() : undefined;
    const place = await BUILDERS[id]({ kit, cast, time, stage: this.stage, ...(own ? { own } : {}) });
    this.hud.loading(c.title, c.setting, 0.35);
    // One after the other, so it is known which story brought what (see ownThings).
    const moments: Loaded['moments'] = [];
    for (const make of await STORIES[id]?.() ?? []) {
      const clock = new Timeline();
      moments.push({ ...await ownThings(place.scene, place.world, () => make({ kit, cast, stage: this.stage, time: clock, place, keep: (url) => keepPicture(this.albums[this.journey.id], url, ALBUM_SIZE), ...(own ? { own } : {}) })), time: clock });
    }
    place.moments = moments.map((m) => m.moment);
    place.update(0, 0, this.stage.camera.position);
    if (place.bounce) {
      place.baking?.(true);
      await this.stage.light(place.scene, place.bounce, (p) => this.hud.loading(c.title, c.setting, 0.35 + p * 0.55));
      place.baking?.(false);
    }
    const l = { place, time, moments, own };
    this.loaded.set(id, l);
    return l;
  }

  /** Make a loaded place the one being played and drawn. */
  private async enter(l: Loaded, c: Chapter): Promise<void> {
    // Whatever the last place was doing stops, or it would wake up the next time it is visited.
    if (this.place && this.place !== l.place) { this.run++; this.question = null; this.time.cancel(); hearingOf(this.place)?.connect(null); }
    this.place = l.place;
    l.place.scene.add(this.reading);
    this.time = l.time;
    this.player = l.place.actors.find((a) => a.name === l.place.playerName)!;
    this.rig.world = l.place.world;
    // The lens keeps over the place's own ground in the new open places; Harbor keeps its 18 cm floor.
    const open = l.place.open;
    this.rig.ground = open && l.place.id !== 'town' ? (x, z) => open.ground(x, z) : null;
    this.rig.tight = open?.tight === true;
    this.director.load(l.moments);
    this.stage.show(l.place.scene, l.place.look, l.place.far);
    this.hookSounds();
    for (const car of l.place.vehicles ?? []) car.onEvent = (e) => this.onRoad(e);
    await this.stage.renderer.compileAsync(l.place.scene, this.stage.camera);
    this.hud.loading(c.title, c.setting, 1);
  }

  /**
   * Free a loaded place for good, in the order of architecture 3.6. Called only from the open
   * queue, right before the next place is entered, so nothing draws the freed scene again.
   * What Kit and Company cache is left by the sweep and then dropped by them, unless a place
   * still loaded has asked for it. What a place keeps outside its scene is its own
   * `open.dispose()`'s to free.
   */
  unload(id: PlaceId): void {
    const l = this.loaded.get(id);
    if (!l) return;
    // 1. Nothing of the place may run on: moments, timelines, motion, ride, sound.
    if (this.place === l.place) { this.run++; this.question = null; this.director.load([]); }
    l.time.cancel();
    for (const m of l.moments) m.time.cancel();
    this.releaseMotion();
    this.sound.ambience(null);
    this.sound.muffle(0);
    this.rig.ride(null);
    this.quietRide();
    this.car = null;
    this.side = null;
    this.centres.clear();
    l.place.scene.remove(this.reading);
    // 2. Show nothing, so the composer's passes let go of the old scene.
    this.stage.clear();
    // 3 and 4. The place's own things, its moments' overlays, its reflection, then the scene sweep.
    // Besides what the caches own, whatever a place still loaded draws is left: places share a
    // few materials outside the caches, and freeing one would only make three upload it again.
    const keep = this.keptBy(id);
    if (ONCE_PER_PAGE.has(id)) this.spent.add(id);
    try {
      disposeLoaded(l, this.stage, (x) => this.kit.owns(x) || this.cast.owns(x) || keep.has(x));
    } finally {
      // 6. Forget it, whatever failed to let go.
      this.loaded.delete(id);
      this.building.delete(id);
      // 5. The caches free what only this place asked for.
      const alive = new Set<string>(this.loaded.keys());
      this.kit.drop(id, alive);
      this.cast.drop(id, alive);
    }
    log('unload', { place: id });
  }

  /** What the other loaded places draw: the sweep leaves it. */
  private keptBy(id: PlaceId): WeakSet<object> {
    const keep = new WeakSet<object>();
    const note = (x: unknown): void => { if (x && typeof x === 'object') keep.add(x); };
    for (const [other, l] of this.loaded) {
      if (other === id) continue;
      l.place.scene.traverse((o) => {
        const m = o as typeof o & { geometry?: object; material?: object | object[]; skeleton?: object };
        note(m.geometry);
        note(m.skeleton);
        for (const mat of Array.isArray(m.material) ? m.material : [m.material]) {
          if (!mat) continue;
          note(mat);
          for (const v of Object.values(mat)) if ((v as { isTexture?: boolean } | null)?.isTexture) note(v);
          const uniforms = (mat as { uniforms?: Record<string, { value?: unknown } | undefined> }).uniforms;
          if (uniforms) for (const u of Object.values(uniforms)) if ((u?.value as { isTexture?: boolean } | null)?.isTexture) note(u!.value);
        }
      });
    }
    return keep;
  }

  /**
   * What is held right now, for tools/memory-check.mjs: the renderer's counts, and an estimate
   * of texture memory in bytes (the caches, every loaded scene, what open places registered,
   * and the picture's own buffers). The byte figure is added up from sizes, not measured.
   */
  memory(): { geometries: number; textures: number; programs: number; textureBytes: number; loaded: PlaceId[]; cached: ReturnType<Kit['census']> } {
    const info = this.stage.renderer.info;
    const all = texturesIn([...this.loaded.values()].map((l) => l.place.scene), [...this.loaded.values()].flatMap((l) => l.own?.items ?? []));
    for (const t of this.kit.loadedTextures()) all.add(t);
    for (const t of this.cast.loadedTextures()) all.add(t);
    let bytes = this.stage.pictureBytes();
    // Copies of a texture that differ only in how they repeat share one picture on the card.
    const pictures = new Set<object>();
    for (const t of all) {
      if (pictures.has(t.source)) continue;
      pictures.add(t.source);
      bytes += textureBytes(t);
    }
    return { geometries: info.memory.geometries, textures: info.memory.textures, programs: info.programs?.length ?? 0, textureBytes: Math.round(bytes), loaded: [...this.loaded.keys()], cached: this.kit.census() };
  }

  /**
   * For the proof that a place built again is the same place (tools/memory-check.mjs): put the
   * current stretch back to its first moment with the clock at zero, play `frames` steps of
   * `dt` with nobody at the controls and nothing drawn, and say where everything is.
   */
  async settle(frames: number, dt: number): Promise<Snapshot> {
    if (!this.playable) throw new Error(`Nothing to settle in mode "${this.mode}"`);
    this.clock = 0;
    this.input.release();
    // Whatever runs on between restarts starts from zero too: saved-up frames of far bodies, the place's own counters.
    this.saved = new WeakMap();
    this.place.open?.settle?.();
    await this.rewind();
    this.clock = 0;
    this.mode = 'free';
    for (let i = 0; i < frames; i++) {
      this.advance(dt, false);
      // Stories move on between frames, as they do under the tools' stepGame.
      for (let k = 0; k < 8; k++) await Promise.resolve();
    }
    const mm = (n: number): number => Math.round(n * 1000) / 1000;
    const p = this.player.person;
    return {
      player: { x: mm(p.position.x), z: mm(p.position.z), yaw: mm(p.yaw) },
      people: [...this.place.actors, ...this.director.actors].map((a) => ({ name: a.name, x: mm(a.person.position.x), z: mm(a.person.position.z) })),
      census: (this.place.open?.crowd?.census() ?? []).map((c) => ({ body: c.body, state: c.state, x: mm(c.person.position.x), z: mm(c.person.position.z) })),
      traffic: road.traffic.map((c) => ({ x: mm(c.x), z: mm(c.z), yaw: mm(c.yaw) })),
      seats: this.place.open?.seats?.() ?? [],
    };
  }

  /**
   * Make the newest picture of the current journey its title card's picture, 320 x 180, kept
   * in its save. Resolves once written; does nothing when there is no new picture.
   */
  async keepCard(): Promise<void> {
    const id = this.journey.id;
    const last = this.pictures(id).at(-1);
    if (!last || this.carded.get(id) === last) return;
    this.carded.set(id, last);
    const small = await cardPicture(last);
    if (!small) return;
    this.saves.get(id).card = small;
    this.saves.write(id);
  }

  /** The picture each journey's card was last made from, so it is not shrunk twice. */
  private readonly carded = new Map<JourneyId, string>();

  private releaseMotion(): void {
    if (!this.motion) return;
    this.motion.release();
    this.motion = null;
    hearingOf(this.place)?.motion(null, () => this.player.person.position);
    this.suit(null);
  }

  private suit(c: Motion['camera'] | null): void { this.rig.suit(c ?? null); }

  private hookSounds(): void {
    // Swimming, skating, hooves and carts of an open place: one connection for all of them.
    hearingOf(this.place)?.connect((name, at) => this.sound.play(name, at));
    for (const a of [...this.place.actors, ...(this.place.moments ?? []).flatMap((m) => m.actors)]) {
      // Small shuffles on the spot are quieter than strides.
      a.person.feet.onStep = (_side, strength) => this.sound.step(this.place.surface(a.person.position.x, a.person.position.z), strength < 1 ? 0.1 : a.person.speed, a.person.position);
      a.hands.onContact = (item) => this.sound.play(`take-${item.id}`, item.position(v));
      a.hands.onRelease = (item) => this.sound.play(`put-${item.id}`, item.position(v));
    }
  }

  /** Put the current chapter back to its first moment. */
  private async rewind(): Promise<void> {
    this.run++;
    this.question = null;
    this.locked = false;
    this.lent = false;
    this.director.stop();
    // Cancelling wakes whatever was waiting, and some of it tidies up with new steps.
    // Keep going until nothing is left, or it would play on after the restart.
    for (let i = 0; i < 12; i++) {
      this.time.cancel();
      // A walk that is called off counts as arrived, so the sequence behind it moves on too.
      for (const a of this.place.actors) a.walker.cancel();
      await new Promise((r) => setTimeout(r));
      if (this.time.idle && !this.place.actors.some((a) => a.walker.busy)) break;
    }
    this.car = null;
    this.rig.ride(null);
    this.quietRide();
    freeAllSeats();
    for (const car of this.place.vehicles ?? []) car.reset();
    this.place.reset();
    this.checkBeat();
    this.place.begin?.(this.beat);
    this.director.begin(this.beat);
    for (const a of this.place.actors) { a.walker.burden = 1; a.walker.drag = 1; }
    this.releaseMotion();
    this.seen = new Set();
    this.chosen = null;
    this.unsaid = false;
    this.outcome = false;
    this.carrying = null;
    this.answers = null;
    this.objectiveOverride = null;
    this.momentObjective = null;
    this.focusWanted = 0;
    this.focusAmount = 0;
    this.player.person.lookTarget = null;
    this.glance = null;
    this.hud.caption('');
    this.hud.think('');
    this.hud.objective('');
    this.hud.setReplies(null);
    this.hud.setActions([]);
    const s = this.place.spawn;
    this.rig.snap(v.set(s.x, 0, s.z), this.place.view.yaw, this.place.view.pitch);
  }

  /** A stretch is only ever begun in its own place (Harbor's town would quietly fall back to its first stretch). */
  private checkBeat(): void {
    if (!this.side && this.beat.place !== this.place.id) throw new Error(`Stretch ${this.beat.id} belongs to ${this.beat.place}, not ${this.place.id}`);
  }

  /**
   * Show the first stretch of a journey behind the title: on a fresh page the journey played
   * last, afterwards the one already current, so coming home costs no rebuild.
   */
  async title(): Promise<void> {
    const entry = ++this.entry;
    this.mode = 'loading';
    this.paused = false;
    this.input.release();
    let journey = this.titled ? this.journey : JOURNEYS[this.saves.last()];
    this.titled = true;
    // A place freed in this page cannot be built in it again: show the open place that is
    // loaded instead, or start the page afresh when there is none.
    if (this.spent.has(journey.beats[0].place)) {
      const alive = Object.values(JOURNEYS).find((j) => this.loaded.has(j.beats[0].place) && OPEN_PLACES.includes(j.beats[0].place));
      if (!alive) { this.onReload(null); return; }
      journey = alive;
    }
    const first = journey.beats[0];
    let l: Loaded;
    try {
      l = await this.load(first.place, STORY[first.id]);
    } catch (e) {
      if (entry === this.entry && !(e instanceof Superseded)) this.onFail(e, null);
      return;
    }
    if (entry !== this.entry) return;
    this.setJourney(journey);
    this.index = 0;
    this.side = null;
    await this.enter(l, STORY[first.id]);
    if (entry !== this.entry) return;
    await this.rewind();
    if (entry !== this.entry) return;
    this.mode = 'title';
    this.titleTime = 0;
    this.sound.ambience(this.place.id, this.beat.hour, this.beat.id);
    this.hud.show('title');
    this.hud.fade(false);
  }

  /** Play a stretch of a journey, the current one unless named. */
  async start(index: number, journeyId: JourneyId = this.journey.id): Promise<void> {
    const journey = JOURNEYS[journeyId];
    const beat = journey.beats[index];
    if (!beat) throw new Error(`Journey ${journeyId} has no stretch ${index}`);
    if (OPEN_PLACES.includes(beat.place) && !this.loaded.has(beat.place) && (this.spent.has(beat.place) || SWITCH === 'reload' && [...this.loaded.keys()].some((p) => OPEN_PLACES.includes(p)))) {
      this.entry++;
      this.mode = 'loading';
      this.hud.fade(true);
      this.saves.played(journeyId);
      this.onReload({ journey: journeyId, index });
      return;
    }
    const entry = ++this.entry;
    this.mode = 'loading';
    this.paused = false;
    this.run++;
    this.input.release();
    this.question = null;
    this.sound.pause(document.hidden);
    this.hud.fade(true);
    await wait(this.settings.reduceMotion ? 50 : 650);
    if (entry !== this.entry) return;
    let l: Loaded;
    try {
      l = await this.load(beat.place, STORY[beat.id]);
    } catch (e) {
      if (entry === this.entry && !(e instanceof Superseded)) this.onFail(e, { journey: journeyId, index });
      return;
    }
    if (entry !== this.entry) return;
    this.setJourney(journey);
    this.saves.played(journeyId);
    this.index = index;
    this.side = null;
    await this.enter(l, STORY[beat.id]);
    if (entry !== this.entry) return;
    // Playing a stretch again starts its part of the evening afresh.
    const { evening } = this.save;
    evening.echoes = evening.echoes.filter((e) => e.beat !== beat.id);
    for (const [k, m] of Object.entries(evening.moments)) if (m.beat === beat.id) delete evening.moments[k];
    const mine = (CHOICES as readonly string[]).indexOf(beat.id);
    if (mine >= 0) this.save.choices[mine] = null;
    if (this.before?.evening === evening && this.before.beat === beat.id) evening.habits = { ...this.before.habits };
    else this.before = { evening, beat: beat.id, habits: { ...evening.habits } };
    await this.rewind();
    if (entry !== this.entry) return;
    this.save.chapter = index;
    this.saves.write(journeyId);
    log('beat', { beat: beat.id, journey: journeyId });
    this.sound.ambience(this.place.id, this.beat.hour, this.beat.id);
    this.hud.show(null);
    this.hud.fade(false);
    this.guard(this.opening());
  }

  restart(): void { if (this.playable) void this.start(this.index); }

  /** Leave the rest of this part and go on with the evening. What was not answered stays unanswered. */
  skip(): void {
    if (!this.playable) return;
    log('skip', { beat: this.beat.id, chosen: this.chosen });
    if (this.index + 1 < this.journey.beats.length) void this.start(this.index + 1); else void this.end();
  }

  /** Step into a side place, or back out of it, keeping the evening where it is. */
  private async pass(l: Loaded, c: Chapter, side: Game['side']): Promise<void> {
    const entry = ++this.entry;
    const back = this.side;
    this.mode = 'loading';
    this.hud.fade(true);
    await wait(this.settings.reduceMotion ? 50 : 450);
    if (entry !== this.entry) return;
    this.side = side;
    this.run++;
    this.locked = false;
    this.lent = false;
    this.time.cancel();
    this.carrying = null;
    await this.enter(l, c);
    if (entry !== this.entry) return;
    if (side) {
      l.place.reset();
      l.place.begin?.(this.beat);
      this.seen = new Set();
      const s = l.place.spawn;
      this.rig.snap(v.set(s.x, 0, s.z), l.place.view.yaw, l.place.view.pitch);
    } else if (back) {
      this.player.hands.reset();
      this.player.walker.cancel();
      // Out of the door again, facing the street.
      this.player.person.place(back.x, back.z, back.yaw + Math.PI);
      this.rig.snap(this.player.person.position, back.yaw + Math.PI, 0.2);
    }
    this.director.begin(this.beat);
    log('pass', { to: l.place.id });
    this.free();
    this.sound.ambience(l.place.id, this.beat.hour, this.beat.id);
    this.hud.setActions([]);
    this.hud.show(null);
    this.hud.fade(false);
    if (side) this.say(c.setting, c.title);
  }

  /** In a chapter, as opposed to on a menu, a loading screen or the ending. */
  get playable(): boolean { return this.mode === 'opening' || this.mode === 'free' || this.mode === 'busy' || this.mode === 'drive'; }

  /** Run a sequence, ignoring the cancellation that a restart causes. */
  private guard(p: Promise<void>): void {
    p.catch((e: unknown) => { if (!(e instanceof Cancelled)) { this.mode = 'free'; this.answers = null; throw e; } });
  }

  private async opening(): Promise<void> {
    this.mode = 'opening';
    const o = this.place.opening;
    this.hud.caption(this.chapter.setting, this.chapter.title);
    let skip = false;
    // A button as well as the key, so a phone can skip it too.
    this.answers = [{ key: 'E', label: 'Skip', run: () => { skip = true; } }];
    const seconds = this.settings.reduceMotion ? 2.4 : 4.2;
    this.rig.setFraming(() => this.shotFrame, 0.001);
    this.skipOpening = () => { skip = true; };
    let t = 0;
    const place = (): void => {
      this.shotFrame.position.lerpVectors(o.from, o.to, this.settings.reduceMotion ? 1 : clamp(t / seconds, 0, 1));
      this.shotFrame.target.copy(o.target);
      this.shotFrame.fov = o.fov;
    };
    place();
    while (t < seconds && !skip) await this.time.run(1 / 60, (_s, dt) => { t += dt; place(); });
    this.hud.caption('');
    this.rig.setFraming(null, 1.5);
    this.answers = null;
    this.mode = 'free';
  }

  private skipOpening: () => void = () => {};

  // ---------------------------------------------------------------- input

  private action(a: InputAction, pad = false): void {
    if (a === 'journal') { if (this.playable && (!this.paused || this.hud.showing('journal'))) this.setPaused(!this.paused, 'journal'); return; }
    if (a === 'pause') { if (this.playable) this.setPaused(!this.paused); return; }
    const menu = this.hud.menu();
    if (menu) {
      // Menus and the choice: directions move, the pad's A presses, B goes back.
      if (a === 'up' || a === 'down' || a === 'left' || a === 'right') this.hud.move(a);
      // With nothing focused, after a click on the background, a press only finds the menu again.
      else if (a === 'confirm') { if (!this.hud.activate()) this.hud.focusFirst(menu); }
      else if (a === 'interact' && !menu.contains(document.activeElement)) this.hud.focusFirst(menu);
      else if (a === 'back' && this.paused) this.setPaused(false);
      return;
    }
    if (this.paused || !this.playable) return;
    if (pad && this.hud.answering) a = a === 'left' ? 'reply1' : a === 'up' ? 'reply2' : a === 'right' ? 'reply3' : a;
    if (a === 'reply1' || a === 'reply2' || a === 'reply3') { this.hud.reply(Number(a[5]) - 1); return; }
    if (a === 'confirm') a = 'interact';
    if (this.mode === 'opening' && a === 'interact') { this.skipOpening(); return; }
    if (a === 'interact') this.hud.run('E');
    if (a === 'keep') { if (!this.hud.run('F') && this.mode === 'drive') { const { car } = this; this.sound.play(car!.kind === 'bike' ? 'bike-bell' : 'horn', car!.position); this.place.onHorn?.(car!.position); this.onRoad('horn'); } }
  }

  setPaused(on: boolean, screen: 'pause' | 'journal' = 'pause'): void {
    // Nothing to pause on a menu, a loading screen or the ending.
    if (on && !this.playable) return;
    this.paused = on;
    this.input.release();
    this.sound.pause(on || document.hidden);
    if (on && screen === 'journal') this.hud.journal(this.journal());
    this.hud.show(on ? screen : null);
  }

  /** What the journal shows: where the evening stands, what has been noticed, what was done. */
  private journal(): Parameters<Hud['journal']>[0] {
    const { evening } = this.save;
    const p = this.player.person.position;
    return {
      place: this.place.id, title: this.chapter.title, objective: this.objective, player: { x: p.x, z: p.z, yaw: this.car?.yaw ?? this.player.person.yaw },
      goal: this.goalPoint, car: this.place.vehicles?.[0]?.position ?? null,
      journey: this.journey.id,
      sheet: this.place.open?.map ?? null,
      lists: this.place.open?.lists?.(),
      last: this.index + 1 >= this.journey.beats.length,
      next: this.index + 1 < this.journey.beats.length ? STORY[this.journey.beats[this.index + 1].id].title : undefined,
      around: [...this.director.around()].map((m) => ({ ...m, at: { x: m.at.x, z: m.at.z } })),
      echoes: evening.echoes,
      skip: () => { this.setPaused(false); this.skip(); },
      dismiss: (id) => { this.director.dismiss(id); this.hud.journal(this.journal()); },
      guide: (id) => { this.guide = this.guide === id ? null : id; },
      guided: this.guide,
      close: () => this.setPaused(false),
    };
  }

  /** A moment the player asked to be shown the way to. */
  private guide: string | null = null;

  // ---------------------------------------------------------------- story

  private get objective(): string {
    if (this.objectiveOverride !== null) return this.objectiveOverride;
    if (this.outcome) return '';
    if (this.momentObjective !== null) return this.momentObjective;
    if (this.chosen !== null || this.unsaid) return this.chapter.after;
    const c = this.chapter;
    if (this.question) return c.objectives[c.steps.length];
    const i = c.steps.findIndex((s) => !this.seen.has(s));
    return i < 0 ? c.objectives[c.steps.length] : c.objectives[i];
  }

  /** The hotspot the story is waiting for. */
  private get goal(): string {
    if (this.done) return this.place.exit.id;
    const c = this.chapter;
    if (c.steps.length === 0) return this.place.exit.id;
    return c.steps.find((s) => !this.seen.has(s)) ?? c.steps[c.steps.length - 1];
  }

  private get goalPoint(): Vector3 | null {
    const id = this.goal;
    return id === this.place.exit.id ? this.place.exit.at : this.place.hotspots.find((h) => h.id === id)?.at ?? null;
  }

  private readonly craft: Stagecraft = (() => {
    const game = this;
    return {
      get time() { return game.time; },
      get player() { return game.player; },
      shot: (position: Vector3 | null, target?: Vector3, fov = 42, seconds = 1.2): void => {
        if (!position) { game.rig.setFraming(null, seconds); return; }
        const f = { position, target: target!, fov };
        game.rig.setFraming(() => f, seconds);
      },
      sound: (name: string, at?: Vector3): void => game.sound.play(name, at),
      play: async (objective: string, until: () => boolean): Promise<void> => {
        const before = game.mode;
        game.objectiveOverride = objective;
        game.rig.setFraming(null, 0.9);
        game.mode = 'free';
        game.locked = true;
        try {
          while (!until()) await game.time.run(1 / 30);
        } finally {
          game.locked = false;
          game.objectiveOverride = null;
          game.mode = before === 'free' ? 'busy' : before;
        }
      },
      caption: async (text: string, seconds = 2 + text.length * 0.045): Promise<void> => {
        game.hud.caption(text);
        await game.time.wait(seconds);
        game.hud.caption('');
      },
      visit: async (id: PlaceId): Promise<void> => {
        const here = game.loaded.get(game.place.id)!;
        const p = game.player.person;
        const side = { place: here, x: p.position.x, z: p.position.z, yaw: p.yaw };
        const c = SIDES[id as keyof typeof SIDES];
        game.mode = 'loading';
        try {
          void game.pass(await game.load(id, c), c, side);
        } catch (e) {
          game.onFail(e, { journey: game.journey.id, index: game.index });
        }
      },
    };
  })();

  /** While set, the player can walk but not start another interaction. */
  private locked = false;

  /** Walk to a spot. False when the player pushed to go elsewhere on the way. */
  private async approach(stand: { x: number; z: number; yaw: number }, at: Vector3, firm = false): Promise<boolean> {
    const w = this.player.walker;
    this.player.person.lookTarget = this.gaze.copy(at);
    // Something for the hands: step in close and a little to the working hand's side, so
    // the arm does the reaching rather than the back.
    const h = this.place.hotspots.find((x) => x.at === at);
    const d = h ? undefined : this.place.drops.find((x) => x.at === at);
    const hand = h?.touch?.side ?? h?.item?.spec.hand ?? (h?.item ? 'R' : d ? this.carrying?.spec.hand ?? 'R' : null);
    if (hand) stand = w.workSpot(stand, at, hand, h?.shot?.position);
    let there = false;
    void w.goTo(stand.x, stand.z, stand.yaw).then(() => { there = true; });
    await this.time.until(() => there || (!firm && this.urge), 9);
    w.cancel();
    if (firm) return true;
    // With no way through, the walker gives up where it is: that is not having arrived, and
    // whatever comes next (a hand held out, a cup taken) must not happen from across the street.
    const p = this.player.person.position;
    return !this.urge && Math.hypot(p.x - stand.x, p.z - stand.z) < ARRIVED;
  }

  /** Stay with something until the player moves on, presses the key, or the time is up. */
  private async linger(actions: { key: string; label: string }[], limit = Infinity): Promise<string> {
    let key = '';
    this.answers = actions.map((x) => ({ ...x, run: () => { key = x.key; } }));
    for (let t = 0; key === '' && !this.urge && t < limit;) await this.time.run(1 / 60, (_s, dt) => { t += dt; });
    this.answers = [];
    return key;
  }

  /** A line that passes by itself while the player carries on. */
  private say(text: string, title = ''): void {
    const run = ++this.saying;
    this.hud.think(text, title);
    void this.time.wait(readFor(text) + (title ? 1.2 : 0)).then(() => { if (run === this.saying) this.hud.think(''); }).catch(() => {});
  }

  private saying = 0;

  /** Lean in over a shoulder, the right one unless told, toward a point. */
  private overShoulder(target: () => Vector3, close: boolean, fov = close ? 38 : 42, over: 'L' | 'R' = 'R'): () => Framing {
    const p = this.player.person;
    const f: Framing = { position: new Vector3(), target: new Vector3(), fov };
    const eye = new Vector3();
    return () => {
      p.headPosition(eye);
      const fx = Math.sin(p.yaw);
      const fz = Math.cos(p.yaw);
      const [out, up, back] = close ? [0.36, 0.12, 0.1] : [0.36, 0.14, 0.72];
      const side = over === 'R' ? out : -out;
      f.position.set(-fz * side - fx * back, up, fx * side - fz * back);
      const d = f.position.length();
      f.position.divideScalar(d);
      const room = this.place.world.castCamera(eye.x, eye.y, eye.z, f.position.x, f.position.y, f.position.z, d, 0.09);
      f.position.multiplyScalar(Math.max(room, 0.12)).add(eye);
      f.target.copy(target());
      // Leave room for the words underneath.
      if (close) f.target.y -= 0.0011 * fov;
      return f;
    };
  }

  /** Look at something without stopping: the view leans in, and moving on ends it. */
  private regard(h: Hotspot): void {
    this.seen.add(h.id);
    log('look', { id: h.id });
    this.player.person.lookTarget = this.gaze.copy(h.at);
    if (h.shot) {
      const shot = h.shot;
      this.rig.setFraming(() => shot, 1.1);
      this.glance = { until: this.clock + readFor(h.line) + 0.8 };
      this.armed = false;
      this.urge = false;
    }
    this.say(h.line);
  }

  private async interact(h: Hotspot): Promise<void> {
    // Deciding needs only the last step; what comes before it is there for whoever wants to know more.
    const { steps, choice } = this.chapter;
    const choiceDue = !!choice && this.chosen === null && !this.unsaid && h.id === steps[steps.length - 1];
    if (!h.item && !h.touch && !h.act && !choiceDue && h !== this.place.exit) { this.regard(h); return; }
    this.mode = 'busy';
    this.answers = [];
    this.armed = false;
    this.urge = false;
    log('interact', { id: h.id });
    const p = this.player;
    const run = this.run;
    try {
      if (this.carrying && (h.item || h.touch) && h.item !== this.carrying) {
        if (!this.home(this.carrying)) { this.say('Not with my hands full.'); return; }
        await this.returnCarried();
      }
      if (!(await this.approach(h.stand, h.at, h.passage))) { log('broke-off', { id: h.id }); return; }
      if (h.id === this.place.exit.id) { await this.leave(h); return; }
      if (h.passage) { await h.act!(this.craft); return; }
      if (h.item) {
        const item = h.item;
        const centre = this.centreOf(item);
        const at = (): Vector3 => item.object.localToWorld(v.copy(centre));
        this.gaze.copy(at());
        p.person.lookTarget = this.gaze;
        const close = this.overShoulder(() => at(), true, item.spec.zoom, item.spec.over);
        this.rig.setFraming(close, 1.35);
        this.follow = at;
        await p.hands.pickUp(item);
        // If the hand could not get there, the thing stays put and is only looked at.
        const got = p.hands.item === item;
        this.focusWanted = 1;
        if (got) await h.act?.(this.craft);
        this.say(h.line);
        this.seen.add(h.id);
        if (choiceDue) {
          await this.linger([{ key: 'E', label: 'Continue' }], readFor(h.line));
          await this.choose(h, close);
        } else {
          const keep = got && this.place.drops.some((d) => d.accepts.includes(item.id));
          const a = await this.linger([{ key: 'E', label: got ? 'Put it back' : 'Continue' }, ...(keep ? [{ key: 'F', label: 'Keep hold of it' }] : [])], got ? Infinity : readFor(h.line));
          if (a === 'F') {
            this.focusWanted = 0;
            this.rig.setFraming(null, 1);
            await p.hands.moveTo(item.spec.carry, { seconds: 0.7 });
            this.setCarrying(item);
            return;
          }
        }
        this.focusWanted = 0;
        if (p.hands.item === item) {
          this.rig.setFraming(null, 1.5);
          await p.hands.putDown();
        }
      } else {
        const shot = h.shot;
        this.rig.setFraming(shot ? () => shot : this.overShoulder(() => h.at, false), 1.2);
        if (h.touch) {
          const t = h.touch;
          await p.hands.reach(t.side, t.palm, t.approach, t.fingers);
          this.sound.play(t.sound ?? 'touch', h.at);
          this.say(h.line);
          let past = 0;
          const seconds = t.seconds ?? 1.6;
          while (past < seconds && !this.urge) await this.time.run(1 / 60, (_s, dt) => {
            past += dt;
            t.during?.(clamp(past / seconds, 0, 1));
            p.person.arms[t.side].palm.copy(t.palm());
          });
        }
        await h.act?.(this.craft);
        if (run !== this.run) return;
        if (!h.touch) this.say(h.line);
        this.seen.add(h.id);
        if (h.touch) await p.hands.letGo(h.touch.side, h.touch.approach);
        if (choiceDue) { await this.linger([{ key: 'E', label: 'Continue' }], readFor(h.line)); await this.choose(h); }
        this.rig.setFraming(null, 1);
      }
    } finally {
      if (this.mode === 'busy' && run === this.run) this.free();
    }
  }

  /** Lend the player's body to a story. Pushing to move is always the way out. */
  private async lend<T>(run: (loan: Loan) => Promise<T>): Promise<T | null> {
    if (this.mode !== 'free' || this.lent) return null;
    const id = this.run;
    this.mode = 'busy';
    this.lent = true;
    this.answers = [];
    this.armed = false;
    this.urge = false;
    try {
      return await run({
        left: () => this.urge || id !== this.run,
        walkTo: (stand, at) => (this.motion ? Promise.resolve(false) : this.approach(stand, at)),
        keys: (actions, seconds) => this.linger(actions, seconds),
        view: (shot, seconds = 1.2) => this.rig.setFraming(shot ? () => shot : null, seconds),
      });
    } finally {
      this.lent = false;
      if (id === this.run && this.mode === 'busy') { this.rig.setFraming(null, 0.9); this.free(); }
    }
  }

  private lent = false;

  private setCarrying(item: Item | null): void {
    this.carrying = item;
    this.player.walker.burden = item ? item.spec.burden ?? 1 : 1;
  }

  // ---------------------------------------------------------------- driving

  private async getIn(car: Vehicle): Promise<void> {
    this.mode = 'busy';
    this.answers = [];
    this.armed = false;
    this.urge = false;
    const stand = car.door('driver');
    if (!(await this.approach(stand, car.position))) { this.free(); return; }
    this.car = car;
    this.rig.ride(car);
    await car.enter(this.player, 'driver');
    if ((car.kind ?? 'car') === 'car') this.sound.play('engine-start', car.position);
    this.mode = 'drive';
    this.answers = null;
    this.player.person.lookTarget = null;
    log('drive', { on: true });
  }

  private async getOut(): Promise<void> {
    const car = this.car!;
    this.mode = 'busy';
    this.answers = [];
    if (!(await car.exit(this.player))) { this.mode = 'drive'; this.hud.notice(car.kind === 'bike' ? 'There is no room to get off here.' : 'There is no room to open the door here.'); return; }
    this.car = null;
    this.rig.ride(null);
    this.quietRide();
    log('drive', { on: false });
    this.free();
  }

  private onRoad(e: RoadEvent): void {
    const { habits } = this.save.evening;
    habits[e] = (habits[e] ?? 0) + 1;
    log('road', { event: e });
    this.director.onRoad(e);
  }

  private free(): void {
    this.glance = null;
    this.follow = null;
    this.focusWanted = 0;
    this.rig.setFraming(null, 1);
    this.player.person.lookTarget = null;
    this.answers = null;
    this.mode = 'free';
  }

  private follow: (() => Vector3) | null = null;

  private readonly centres = new Map<string, Vector3>();
  private centreOf(item: Item): Vector3 {
    let c = this.centres.get(item.id);
    if (!c) {
      item.object.updateWorldMatrix(true, true);
      c = item.object.worldToLocal(new Box3().setFromObject(item.object).getCenter(new Vector3()));
      this.centres.set(item.id, c);
    }
    return c;
  }

  /**
   * Put the chapter's question and hand the player back to the world. The answer is
   * given by saying it, or by going to the place that means it. Nothing waits on screen.
   */
  private async choose(h: Hotspot, close?: () => Framing): Promise<void> {
    const c = this.chapter.choice!;
    const run = this.run;
    const p = this.player;
    await this.place.beforeChoice?.(this.craft);
    const item = p.hands.item;
    const places = this.place.answers;
    this.rig.setFraming(null, 1);
    this.focusWanted = 0;
    this.follow = null;
    p.person.lookTarget = null;
    if (item && !places) await p.hands.moveTo(item.spec.carry, { seconds: 0.7 });
    log('question', { beat: this.beat.id });
    const pick = await this.wonder(item ? p.person.position : h.at, c.title, c.text, c.options.map((label, i) => ({ label, at: places?.[i].at, reach: places?.[i].reach })));
    if (run !== this.run) throw new Cancelled();
    log('choice', { beat: this.beat.id, pick: pick === 2 ? null : pick });
    if (pick === 2) { await this.leaveOpen(c); return; }
    this.sound.play('choose');
    // Kept at once: whatever interrupts what follows, the answer was given.
    const slot = CHOICES.indexOf(this.beat.id as (typeof CHOICES)[number]);
    // Only Harbor's three chapters ask; anywhere else this would write choices[-1].
    if (slot < 0) throw new Error(`Stretch ${this.beat.id} has a question but no place to keep its answer`);
    this.save.choices[slot] = pick;
    this.saves.write(this.journey.id);
    this.outcome = true;
    this.answers = [{ key: 'E', label: 'Skip ahead', run: () => void this.raceAhead() }];
    if (item && !places) {
      if (close) { this.rig.setFraming(close, 1.1); this.follow = () => item.object.localToWorld(v.copy(this.centreOf(item))); this.focusWanted = 1; }
      await p.hands.moveTo(item.spec.inspect, { seconds: 0.7, second: true });
    }
    if (!item && !places && h.at.distanceTo(p.person.position) > 1.9) await this.approach(h.stand, h.at, true);
    try { await this.place.outcomes![pick](this.craft); } finally { if (run === this.run) this.outcome = false; }
    this.answers = [];
    // An outcome may have handed the carried thing to somebody else.
    if (this.carrying && this.player.hands.item !== this.carrying) this.setCarrying(null);
    this.chosen = pick;
    this.say(c.results[pick].text, c.results[pick].title);
    this.focusWanted = 0;
    this.follow = null;
    this.rig.setFraming(null, 1.4);
    if (item && p.hands.item === item && !places) await this.approach(h.stand, h.at, true);
  }

  /** Not answering is an answer: the evening goes on, and remembers it. */
  private async leaveOpen(c: Decision): Promise<void> {
    const out = this.leaving;
    this.leaving = false;
    this.unsaid = true;
    this.save.evening.echoes.push({ id: `quiet-${this.beat.id}`, beat: this.beat.id, title: c.quiet.title, text: c.quiet.text });
    this.saves.write(this.journey.id);
    if (out) {
      log('leave', { beat: this.beat.id });
      if (this.index + 1 < this.journey.beats.length) void this.start(this.index + 1); else void this.end();
      throw new Cancelled();
    }
    await this.place.unanswered?.(this.craft);
    this.say(c.quiet.text, c.quiet.title);
  }

  private leaving = false;

  /** Play out what follows an answer behind a dark screen, as fast as the machine can. */
  private async raceAhead(): Promise<void> {
    if (this.racing || !this.outcome) return;
    const run = this.run;
    this.answers = [];
    this.racing = true;
    log('skip-outcome', { beat: this.beat.id });
    this.hud.fade(true);
    this.sound.pause(true);
    await wait(this.settings.reduceMotion ? 50 : 350);
    try {
      let t = performance.now();
      for (let i = 0; i < 9000 && this.outcome && run === this.run; i++) {
        if (!this.paused) this.advance(1 / 30, false);
        // What a step finished wakes its sequence before the next step.
        for (let k = 0; k < 8; k++) await Promise.resolve();
        if (this.paused || performance.now() - t > 14) { await wait(0); t = performance.now(); }
      }
    } finally {
      this.racing = false;
      this.sound.pause(this.paused || document.hidden);
      if (run === this.run && this.mode !== 'loading') this.hud.fade(false);
    }
  }

  /** Keep a question open while the player moves freely. */
  private async wonder(about: Vector3, title: string, text: string, options: Question['options']): Promise<Pick> {
    const run = this.run;
    let picked: Pick | null = null;
    this.leaving = false;
    this.question = { about, from: this.clock + 1.5, options, pick: (i) => { picked ??= i; } };
    this.asked = { title, text };
    this.saying++;
    this.hud.think('');
    this.answers = null;
    this.mode = 'free';
    this.locked = true;
    try {
      while (picked === null) {
        await this.time.run(1 / 30);
        if (run !== this.run) throw new Cancelled();
      }
    } finally {
      if (run === this.run) { this.locked = false; this.mode = 'busy'; this.answers = []; this.question = null; }
    }
    return picked;
  }

  private asked = { title: '', text: '' };
  /** Where somebody is playing in the street, near enough to hear. */
  private music: Vector3 | null = null;

  private async dropAt(d: Drop, item: Item): Promise<void> {
    this.mode = 'busy';
    this.answers = [];
    try {
      this.armed = false;
      this.urge = false;
      if (!(await this.approach(d.stand, d.at))) return;
      await this.player.hands.putDown(d.where(item));
      this.setCarrying(null);
      d.onPlaced?.(item);
      log('placed', { id: d.id, item: item.id });
      if (d.line) this.say(d.line);
    } finally {
      if (this.mode === 'busy') this.free();
    }
  }

  private home(item: Item): Hotspot | undefined { return this.place.hotspots.find((h) => h.item === item); }

  /** Take whatever is in hand back to where it was found. */
  private async returnCarried(): Promise<void> {
    const item = this.carrying!;
    const h = this.home(item)!;
    await this.approach(h.stand, h.at, true);
    await this.player.hands.putDown(item.home.clone());
    this.setCarrying(null);
  }

  private async leave(h: Hotspot): Promise<void> {
    const run = this.run;
    if (this.carrying && this.home(this.carrying)) { await this.returnCarried(); await this.approach(h.stand, h.at, true); }
    await h.act?.(this.craft);
    if (run !== this.run) return;
    if (this.side) { void this.pass(this.side.place, STORY[this.beat.id], null); return; }
    log('leave', { beat: this.beat.id });
    if (this.index + 1 < this.journey.beats.length) void this.start(this.index + 1);
    else void this.end();
  }

  private async end(): Promise<void> {
    const entry = ++this.entry;
    this.mode = 'ending';
    this.run++;
    this.paused = false;
    this.input.release();
    this.hud.fade(true);
    await wait(this.settings.reduceMotion ? 50 : 700);
    if (entry !== this.entry) return;
    // Told in the order it happened: the three decisions and everything done in between.
    const rows = this.journey.beats.flatMap((b) => {
      const i = CHOICES.indexOf(b.id as (typeof CHOICES)[number]);
      const pick = i < 0 ? null : this.save.choices[i];
      const c = STORY[b.id];
      const mine = this.save.evening.echoes.filter((e) => e.beat === b.id).map((e) => ({ chapter: c.title, title: e.title, text: e.text }));
      return pick === null || !c.choice ? mine : [...mine, { chapter: c.title, ...c.choice.results[pick] }];
    });
    const passed = Object.values(this.save.evening.moments).filter((m) => m.state === 'noticed' || m.state === 'dismissed').map((m) => m.title);
    this.hud.ending(rows, passed, this.save.evening.habits, this.pictures(), this.journey.id, this.journey.who);
    log('end', { echoes: rows.length, passed: passed.length });
    this.quietRide();
    this.car = null;
    this.rig.ride(null);
    this.sound.ambience(null);
    this.save.chapter = 0;
    this.saves.write(this.journey.id);
    void this.keepCard();
    this.hud.show('ending');
    this.hud.fade(false);
  }

  // ---------------------------------------------------------------- frame

  /** Whether "Get in" would be offered beside a car right now: the hint about its door follows this (`Watched.carOffered`). */
  get carOffered(): boolean { return !this.carrying && !this.locked && !this.motion && !this.question; }

  private offers(): Offer | null {
    const p = this.player.person.position;
    let best: Offer | null = null;
    let bestScore = Infinity;
    const consider = (id: string, prompt: string, at: Vector3, reach: number, run: () => void, bias = 0): void => {
      const d = Math.hypot(at.x - p.x, at.z - p.z);
      if (d > reach) return;
      const off = Math.abs(angleTo(this.rig.yaw, Math.atan2(at.x - this.stage.camera.position.x, at.z - this.stage.camera.position.z)));
      // What the body faces matters too, or a thing behind the player could win.
      const turned = Math.abs(angleTo(this.player.person.yaw, Math.atan2(at.x - p.x, at.z - p.z)));
      const score = d + off * 1.1 + turned * 0.45 - bias - (this.offer?.id === id ? 0.18 : 0);
      if (off < 1.3 && score < bestScore) { bestScore = score; best = bias < 0 ? { id, prompt, at, run, ambient: true } : { id, prompt, at, run }; }
    };
    if (this.question) {
      // The press that led here must not also be the answer.
      if (this.clock < this.question.from) return null;
      this.question.options.forEach((o, i) => { if (o.at) consider(`answer${i}`, o.label, o.at, o.reach ?? 1.5, () => this.question?.pick(i as Pick), 0.4); });
      // The way on is open without an answer, unless going there is itself one.
      const way = this.place.exit;
      if (!this.question.options.some((o) => o.at)) consider('exit', way.prompt, way.at, way.reach ?? 1.35, () => { this.leaving = true; this.question?.pick(2); });
      return best;
    }
    for (const m of this.director.prompts()) consider(m.id, m.prompt, m.at(), m.reach, m.run, m.bias ?? 0.5);
    // Swimming or skating, the hands and feet are busy: only the people about can be answered.
    if (this.locked || this.motion) return best;
    for (const car of this.place.vehicles ?? []) if (!this.carrying) consider(`car-${car.id}`, car.prompt, car.position, 2.4, () => { if (this.mode === 'free') this.guard(this.getIn(car)); }, 0.3);
    const carried = this.carrying;
    if (carried) {
      for (const d of this.place.drops) if (d.accepts.includes(carried.id)) consider(d.id, d.prompt, d.at, d.reach ?? 1.5, () => { if (this.mode === 'free') this.guard(this.dropAt(d, carried)); }, 0.7);
      const home = this.home(carried);
      if (home) consider('home', 'Put it back', home.at, home.reach ?? 1.35, () => { if (this.mode !== 'free') return; this.mode = 'busy'; this.answers = []; this.guard(this.returnCarried().then(() => this.free())); });
    }
    for (const h of this.all()) {
      if (!h.enabled || this.moved(h) || h.item === carried && carried || (carried && this.place.drops.some((d) => d.accepts.includes(carried.id) && d.at.distanceTo(h.at) < 0.3))) continue;
      // Somebody close by is waiting for an answer: E must not end this stretch of the evening.
      if (h === this.place.exit && this.director.talking(6)) continue;
      // Nor, in the open places, while what is carried can be put down right here: E puts it down, it
      // does not walk on with it. (Harbor's rooms keep the offer as it always was.)
      if (h === this.place.exit && carried && OPEN_PLACES.includes(this.place.id) && this.place.drops.some((d) => d.accepts.includes(carried.id) && Math.hypot(d.at.x - p.x, d.at.z - p.z) <= (d.reach ?? 1.5))) continue;
      // The way on wins over scenery next to it, and what the story waits for wins ties.
      const bias = h === this.place.exit ? 0.7 : h.id === this.goal ? 0.2 : 0;
      consider(h.id, h.prompt, h.at, h.reach ?? 1.35, () => { if (this.mode === 'free') this.guard(this.interact(h)); }, bias);
    }
    return best;
  }

  /** Something packed or left elsewhere is no longer to be found at its old spot. */
  private moved(h: Hotspot): boolean {
    return !!h.item && h.item !== this.carrying && h.item.position(v).distanceTo(h.at) > 0.35;
  }

  private *all(): Iterable<Hotspot> {
    yield* this.place.hotspots;
    if (this.done) yield this.place.exit;
  }

  frame(dt: number): void {
    // A frame can begin before the clock it is measured against was read (see `frameStep` in open/lab.ts).
    if (!(dt > 0)) dt = 0;
    if (this.mode === 'loading' || !this.place || this.racing) return;
    if (this.paused) { this.stage.render(0); return; }
    this.advance(dt, true);
  }

  private advance(dt: number, draw: boolean): void {
    if (this.mode === 'loading') return;
    this.clock += dt;
    const input = this.input.read(dt);
    // A story may have taken the thing out of the player's hands.
    if (this.carrying && this.mode === 'free' && this.player.hands.item !== this.carrying) this.setCarrying(null);
    const me = this.player;
    this.push = Math.hypot(input.moveX, input.moveY);
    if (this.push < 0.2) this.armed = true; else if (this.armed && this.push > 0.5) this.urge = true;
    if (this.glance && (this.urge || Math.abs(input.lookX) + Math.abs(input.lookY) > 0.02 || this.clock > this.glance.until || this.mode !== 'free')) {
      this.glance = null;
      if (this.mode === 'free') this.rig.setFraming(null, 0.8);
    }
    this.time.update(dt);

    if (this.mode === 'drive') {
      this.car!.drive(dt, { throttle: input.moveY, steer: input.moveX, handbrake: input.hurry });
      if (this.car!.kind === 'bike') this.sound.bicycle({ speed: this.car!.speed, pedalling: input.moveY > 0.1 });
      else if ((this.car!.kind ?? 'car') === 'car') this.sound.engine(this.engineState(this.car!, input.moveY));
      me.person.position.copy(this.car!.position);
    } else if (this.mode === 'free') {
      const sin = Math.sin(this.rig.yaw);
      const cos = Math.cos(this.rig.yaw);
      // The place may carry the body another way under the same keys: swimming, floating, skating.
      const m = this.place.motionFor?.(me) ?? null;
      if (m !== this.motion) {
        this.motion?.release();
        this.motion = m;
        hearingOf(this.place)?.motion(m, () => me.person.position);
        this.suit(m?.camera ?? null);
        log('motion', { id: m?.id ?? 'walk' });
      }
      (m ?? me.walker).steer(sin * input.moveY - cos * input.moveX, cos * input.moveY + sin * input.moveX, input.hurry && (this.carrying?.spec.burden ?? 1) > 0.9, dt);
    } else {
      me.walker.follow(dt);
    }
    this.director.update(dt, this.clock, this.mode === 'free' || this.mode === 'drive');
    const music = this.director.music();
    if (music !== this.music) { this.music = music; this.sound.busker(music); }
    const extras = this.director.actors;
    for (const a of [...this.place.actors, ...extras]) {
      if (a !== me && !a.manual) a.walker.follow(dt);
    }
    for (const car of this.place.vehicles ?? []) car.update(dt);
    this.look(dt);
    const cam = this.stage.camera;
    view.setFromProjectionMatrix(viewProjection.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
    for (const a of [...this.place.actors, ...extras]) {
      // The player keeps moving while hidden by a squeezed camera, so feet and anything held keep up.
      if (!a.person.object.visible && a !== me) continue;
      // Nobody can see a finger move from across the town.
      if (a !== me && a.person.position.distanceToSquared(this.stage.camera.position) > 75 * 75) continue;
      const step = a === me ? dt : this.stepOf(a, dt);
      if (step === 0) continue;
      a.hands.beforeBody(step);
      a.person.update(step);
      a.hands.afterBody(step);
    }
    this.place.update(dt, this.clock, this.stage.camera.position);
    if (this.mode === 'title') this.titleShot(dt);
    else {
      this.rig.reduceMotion = this.settings.reduceMotion;
      const can = this.mode === 'free' || this.mode === 'drive' ? 1 : 0;
      this.rig.update(dt, me.person.position, input.lookX * can, input.lookY * can, input.zoom * can, me.person.yaw, me.person.speed);
      // Never look at the inside of a head when the camera is squeezed against a wall.
      me.person.object.visible = this.rig.framing || this.rig.room > 0.42 || this.car !== null;
      // Whatever is held hides and shows with the body, so nothing floats in mid-air.
      const held = me.hands.item;
      if (this.hidden && (this.hidden !== held || me.person.object.visible)) { this.hidden.object.visible = true; this.hidden = null; }
      if (held && !me.person.object.visible) { held.object.visible = false; this.hidden = held; }
    }
    if (this.follow) this.focusPoint.copy(this.follow());
    this.focusAmount = damp(this.focusAmount, this.focusWanted, 5, dt);
    this.stage.setFocus(this.focusPoint, this.focusAmount);
    this.reading.position.copy(this.stage.camera.position);
    this.reading.position.y += 0.12;
    this.reading.intensity = this.focusAmount * 0.06;
    this.sound.listen(this.stage.camera.position, this.rig.yaw);
    // Under water everything is heard through it.
    if (this.place.open?.muffle) this.sound.muffle(this.place.open.muffle());
    this.overlay();
    if (draw) this.stage.render(dt);
  }

  /**
   * How much time to move a body on by this frame. In the open town those far off or behind
   * the camera save up a few frames and move on in one go; nobody can tell from there.
   */
  private stepOf(a: Actor, dt: number): number {
    const d = a.person.position.distanceTo(this.stage.camera.position);
    // Every open place, Harbor included (it has no `open` descriptor yet, so the list is asked).
    if (!OPEN_PLACES.includes(this.place.id) || d < 14 || a.hands.holding) { this.saved.delete(a); return dt; }
    bounds.center.copy(a.person.position).y += 0.9;
    const wait = view.intersectsSphere(bounds) ? (d > 32 ? 2 : 1) : 4;
    const s = this.saved.get(a) ?? { time: 0, frames: 0 };
    s.time += dt;
    s.frames++;
    this.saved.set(a, s);
    if (s.frames < wait) return 0;
    const step = Math.min(s.time, 0.1);
    s.time = 0;
    s.frames = 0;
    return step;
  }

  private titleShot(dt: number): void {
    this.titleTime += dt;
    const o = this.place.opening;
    const k = this.settings.reduceMotion ? 0.5 : 0.5 + 0.5 * Math.sin(this.titleTime * 0.09);
    const c = this.stage.camera;
    c.position.lerpVectors(o.from, o.to, k);
    c.lookAt(o.target);
    // The title is written on the left: turn until whoever is in the room stands clear of it.
    if (c.aspect > 1.2) c.rotateY(0.34);
    if (c.fov !== o.fov) { c.fov = o.fov; c.updateProjectionMatrix(); }
  }

  private quietRide(): void { this.sound.engine(null); this.sound.bicycle(null); }

  /** The engine's voice: speed and pedal, and where the car says how the ride feels, its diesel, slip and jolts. */
  private engineState(car: Vehicle, throttle: number): { speed: number; throttle: number; diesel?: boolean; slip?: number; rough?: number } {
    const r = car.ride?.();
    if (!r) return { speed: car.speed, throttle };
    return { speed: car.speed, throttle, diesel: r.diesel, slip: r.slip, rough: r.rough };
  }

  /** People look at what they are dealing with, and glance at things they pass. */
  private look(_dt: number): void {
    const me = this.player.person;
    if (this.glance) return;
    if (this.mode !== 'free') { if (this.follow) this.gaze.copy(this.follow()); return; }
    const at = this.director.gaze() ?? this.offer?.at;
    me.lookTarget = at ? this.gaze.copy(at) : null;
  }

  private overlay(): void {
    if (this.mode === 'free') {
      this.offer = this.offers();
      const o = this.offer;
      this.hud.setActions(o ? [{ key: 'E', label: o.prompt, run: o.run, ...(o.ambient ? { ambient: true } : {}) }] : this.outcome ? [{ key: 'E', label: 'Skip ahead', run: () => void this.raceAhead() }] : []);
    } else {
      this.offer = null;
      if (this.mode === 'busy' || this.mode === 'opening') this.hud.setActions(this.answers ?? []);
      if (this.mode === 'drive') {
        const still = Math.abs(this.car!.speed) < 0.7;
        const out = this.car!.kind === 'bike' ? 'Get off' : 'Get out';
        const near = [...this.director.prompts()].find((m) => m.fromCar && Math.hypot(m.at().x - this.car!.position.x, m.at().z - this.car!.position.z) < m.reach + 2.5);
        this.hud.setActions(!still ? [] : near ? [{ key: 'E', label: near.prompt, run: near.run }, { key: 'F', label: out, run: () => this.guard(this.getOut()) }] : [{ key: 'E', label: out, run: () => this.guard(this.getOut()) }]);
      }
    }
    const q = this.question;
    const me = this.player.person.position;
    const near = q && Math.hypot(q.about.x - me.x, q.about.z - me.z) < 9;
    const said = q && near && !q.options.some((o) => o.at) ? q.options.map((o) => o.label) : null;
    const talk = this.director.replies;
    // Answers given by going somewhere have no key; leaving it open always has one, the last.
    if (q) this.hud.setReplies(!near && !q.options.some((o) => o.at) ? null : { ...this.asked, options: [...(said ?? []), this.chapter.choice!.quiet.label] }, (i) => q.pick(i === (said?.length ?? 0) ? 2 : (i as Pick)));
    else if (talk && (this.mode === 'free' || this.mode === 'drive' || this.lent)) this.hud.setReplies({ who: talk.who, options: talk.replies.map((r) => r.label) }, (i) => talk.pick(talk.replies[i].id));
    else this.hud.setReplies(null);
    this.hud.objective(this.mode === 'free' || this.mode === 'busy' || this.mode === 'drive' ? this.objective : '');
    const marks: Mark[] = [];
    if (this.mode === 'free' || this.mode === 'drive') {
      for (const m of this.director.marks()) marks.push({ id: m.id, at: m.at, goal: false, strength: 0.9, far: true });
      for (const m of this.director.around()) if (m.id === this.guide) marks.push({ id: `guide-${m.id}`, at: m.at, goal: true, strength: 0.9, far: true });
    }
    if (q) q.options.forEach((o, i) => { if (o.at) marks.push({ id: `answer${i}`, at: o.at, goal: true, strength: 1, label: o.label, far: true }); });
    if (this.mode === 'drive' && this.done) marks.push({ id: this.place.exit.id, at: this.place.exit.at, goal: true, strength: 0.9, far: true });
    if (this.mode === 'free' && !this.locked) {
      this.player.person.headPosition(head);
      const goal = this.goal;
      const add = (id: string, at: Vector3, isGoal: boolean): void => {
        const d = Math.hypot(at.x - head.x, at.z - head.z);
        const near = clamp((4.2 - d) / 1.2, 0, 1) * 0.7;
        marks.push({ id, at, goal: isGoal, far: isGoal && !this.side, strength: this.offer?.id === id ? 1 : isGoal ? 0.95 : near * (this.seen.has(id) ? 0.4 : 1) });
      };
      for (const h of this.all()) if (h.enabled && h.item !== this.carrying && !this.moved(h)) add(h.id, h.at, h.id === goal);
      if (this.carrying) for (const d of this.place.drops) if (d.accepts.includes(this.carrying.id)) add(d.id, d.at, false);
    }
    this.hud.setMarks(marks, this.stage.camera);
    this.hud.follow(this.stage.camera);
  }
}

const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
