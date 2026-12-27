# Journeys: engine change for several open places (architecture)

Status: design only, revised after the engine review (25 points, all checked against the code and all accepted) and the story review. Companion: `design.md`. All paths are under `/Users/saeed.abdelhalim/Documents/GitHub/echo/apps/web-client/` unless absolute. Line numbers are from the tree as read on 2026-12-23. The last section, **Orders**, is what each builder works from.

> **Update, 2026-12-23, late: the assets of section 6.1 have landed** (approved by the owner). This overrides every
> "until the asset lands", "stand-in" and "no photo textures yet" below and in your order.
>
> - `materials/` (each `_color`, `_normal`, `_arm`): `sand_03` (a dull grey-brown photo: lift it toward pale gold), `aerial_beach_01`,
>   `clay_block_wall`, `mud_cracked_dry_03`, `snow_01` (footprints), `snow_02`, `coral_ground_02`, `palm_bark`; `knitted_fleece` has only `_normal` and `_arm`.
>   They are in the `Surface` list of `src/world/kit.ts`, except `knitted_fleece` (load its two maps with `kit.texture`).
> - `props/`: `plastic_monobloc_chair_01`, `stone_fire_pit`, `barrel_stove`.
> - `people/galabeya.glb` (Rocketbox man in a long white robe, face and hands bare, materials `body` and `head`; the headcloth is
>   removed and there is **no hair**, so he always wears a cap or turban from `open/clothing.ts`). Same skeleton as everybody: `cast.person('galabeya')`.
>   For other robe colours tint the body map; mind that hands and sandals are on the same map.
> - `people/donkey.glb` with `donkey_color.webp`, `donkey_bump.webp`: 1,520 vertices, a real quadruped skeleton of 39 bones named
>   `donkey_*` (Spine, Neck, Head, Ear_L, L_UpperArm, L_Forearm, L_Hand, L_Thigh, L_Calf, L_Foot, Tail1..3, ...), no clips: **use this model** for
>   the donkey and write only its walk, trot, idle, ears and tail in code. Metres, faces +Z.
> - Clips `m_work_table`, `m_documents_take`, `m_idle_shake_arms_01`, `f_idle_shake_arms_01` are in `clips.json`.
> - Converters: `tools/convert-polyhaven.py`, `tools/convert-people.mjs`. Nothing further may be downloaded.

## 1. The change in one paragraph

A **Journey** is an ordered list of beats with its own save. Harbor's six beats become journey `harbor`, unchanged. A place may carry an **`open` descriptor** (roads, ground, map sheet, crowd, how to dispose); the engine asks the descriptor wherever it now asks `place.id === 'town'` or imports `town-plan`. Shared code that today reads Harbor's plan is split: the **pure core moves to `src/open/`, `src/render/` or stays in `src/drive/` with every place-specific value as a required argument**, and Harbor keeps its old function names as thin wrappers that pass Harbor's values. There are no "defaults to Harbor" parameters: a new place that forgets an argument does not compile. At most **one open place exists at a time**, counting builds in flight; loading another disposes the first. New places keep **no module-level state**; Harbor's module state is safe because of the one-at-a-time rule plus explicit clear functions called only on unload. The Director, Timeline, Handling, Walker path code and collision are not changed.

## 2. Contracts (exact TypeScript)

### 2.1 `src/play/beats.ts`

```ts
export type HarborBeat = 'afternoon' | 'bedroom' | 'evening' | 'street' | 'cafe' | 'late';
export type BeatId = HarborBeat
  | 'sea-morning' | 'sea-afternoon' | 'sea-night'
  | 'siwa-morning' | 'siwa-afternoon' | 'siwa-night'
  | 'sth-day' | 'sth-blue' | 'sth-night';
/** Unchanged and closed. Three lamp slots: daylight, lamps with people about, lamps with few people. */
export type Hour = 'golden' | 'night' | 'late';
export interface Beat { id: BeatId; place: PlaceId; hour?: Hour }

export type JourneyId = 'harbor' | 'redsea' | 'siwa' | 'stockholm';
export interface Journey {
  id: JourneyId;
  /** Title card: small line, title, one sentence, whose day. */
  eyebrow: string; title: string; lede: string; who: string;
  beats: Beat[];
  /** localStorage key of this journey's save. */
  save: string;
}
/** Harbor's evening, same array as before: every existing import keeps working. */
export const BEATS: Beat[];
export const JOURNEYS: Record<JourneyId, Journey>;   // harbor: { beats: BEATS, save: 'echo.save.v2' }, others 'echo.save.<id>.v1'
export const journeyOf: (beat: BeatId) => Journey;
export const beatIndex: (id: BeatId) => number;        // unchanged, Harbor only
```

Beat ids are unique across journeys, so `STORY[beat.id]`, `Moment.beats`, `Echo.beat`, `?beat=siwa-night` and the tools' `--only` need no second key. `Hour` stays closed: every `Record<Hour, …>` stays valid. Anything a new place varies by stretch (sky, lamp strength, cars on the road, their seed, whether headlights are on) is keyed by **beat id** in that place's own tables (3.3, 3.4); the closed `Hour` is only the slot used by glows, tints and sound.

### 2.2 `src/places/place.ts` (additions only)

```ts
export type PlaceId = 'bedroom' | 'street' | 'cafe' | 'town' | 'bookshop' | 'launderette' | 'redsea' | 'siwa' | 'stockholm';
/** The places that are open towns; review/analyse and the tools read this instead of testing for 'town'. */
export const OPEN_PLACES: readonly PlaceId[] = ['town', 'redsea', 'siwa', 'stockholm'];
export type StepSurface = 'wood' | 'wet' | 'tile' | 'stone' | 'grass' | 'gravel' | 'sand' | 'snow' | 'ice' | 'shallows' | 'salt';

export interface PlaceContext { kit: Kit; cast: Cast; time: Timeline; stage: Stage; /** Given to open places: everything the build makes that must be freed. */ own?: Disposables }

export interface Place {
  // … everything as today, except:
  playerName: CastName;                       // was 'noor' | 'amira'
  /** Present on open places. Harbor gets one too, so the engine has a single test. */
  open?: OpenPlace;
  /** Another way of getting about under the walking keys right now (swimming, skating), or null to walk. */
  motionFor?: (who: Actor) => Motion | null;
}

export interface OpenPlace {
  ground(x: number, z: number): number;
  onRoad(x: number, z: number): boolean;
  /** For street names while riding, the map and the tools. */
  roads: readonly Road[];
  parked: readonly (Stand & { id: string })[];
  /** The journal's chart and the words for where a point is. */
  map: MapSheet;
  /** People walking about, or null for none. */
  crowd: CrowdApi | null;
  /** Fixed views for tools/bot-tour and tools/place-check: free ground, clear of parked cars. */
  tour: readonly Stand[];
  /** Frees everything this place made: GPU memory, sounds, listeners, DOM nodes, registries. Called once. */
  dispose(): void;
}

export interface Motion {
  readonly id: 'swim' | 'float' | 'skate';
  /** Same contract as Walker.steer: a world-space wish of length 0..1. */
  steer(dx: number, dz: number, hurry: boolean, dt: number): void;
  /** What the camera rig should be like meanwhile; left-out fields keep the rig's own. */
  readonly camera?: { distance?: number; height?: number; lag?: number; fov?: number; roll?: () => number };
  /** Hand the body back upright, on ground, with `person.seat` null or fading out. */
  release(): void;
}

export interface CrowdApi {
  peopleNear(x: number, z: number, r: number, out?: Mover[]): Mover[];
  keepClear(id: string, at: { x: number; z: number; r: number } | null): void;
  reserve(...bodies: string[]): void;
  avoid(actors: () => readonly Mover[]): void;
  carsForPeople(source: () => readonly Mover[]): void;
  census(): { body: string; state: string; person: Person }[];
}
```

`Road`, `Point`, `Rect`, `Stand`, `Mover`, `Signal`, `Axis` move as **types only** into a new `src/open/types.ts`; `town-plan.ts`, `town-life.ts` and `town-lights.ts` re-export them, so no Harbor import changes.

`src/play/moment.ts`: `Moment` gains optional `dispose?(): void` (DOM overlays, listeners). `Game.unload` calls it.

### 2.3 `src/ui/map-sheet.ts` (new)

```ts
export interface MapSheet {
  /** Name for screen readers: "Map of Siwa". */
  name: string;
  area: Rect;
  /** Paper, land, water, roads, names: drawn once per canvas size. */
  draw(ctx: CanvasRenderingContext2D, f: MapFrame): void;
  whereIs(x: number, z: number): string;
}
```

Helpers in the same file draw from data (paper, shore polygon, roads from `Road[]`, block washes, labels, a north arrow) so a new place's sheet is about 80 lines. They use `src/open/roads.ts` (2.5), never `town-plan`. `HARBOR_SHEET = { name: 'Map of Harbor', area: MAP_AREA, draw: drawBase, whereIs }` lives in `ui/map.ts`: the same functions as today behind the interface.

### 2.4 Saves: `src/play/settings.ts`

```ts
export interface Save { chapter: number; choices: (0 | 1 | null)[]; evening: Evening; /** Last picture taken, small JPEG data URL, for the title card. */ card?: string }
export function loadSave(journey: JourneyId = 'harbor'): Save;   // clamps chapter to that journey's beats
export function writeSave(s: Save, journey: JourneyId = 'harbor'): void;

/** One object per journey for the life of the page: main, Game and the Director all read the same one. */
export interface SaveStore {
  get(journey: JourneyId): Save;        // loads once, then always returns the same object
  write(journey: JourneyId): void;
  reset(journey: JourneyId): void;      // mutates the same object in place (choices, chapter, evening), then writes
  /** The journey played last on this machine ('echo.journey'), Harbor if none. */
  last(): JourneyId;
  played(journey: JourneyId): void;
}
export function saveStore(): SaveStore;
```

`main.ts` makes the one `SaveStore` and hands it to `Game` in place of the `Save` argument (game.ts:105). `Game` has `get save(): Save { return this.saves.get(this.journey.id); }`; the Director's closures become `changed: () => this.saves.write(this.journey.id)` and `() => this.save.evening` (today they close over the constructor argument, game.ts:116-117). `main.ts`'s `afresh(journey)` is `saves.reset(journey)` and each card's Continue label reads `saves.get(journey)`: nothing can diverge because nobody holds a second copy. Harbor's save is untouched: same key `echo.save.v2`, same shape, same defaults. The others write `echo.save.<id>.v1` with `choices: []`.

`echo.resume` (sessionStorage) becomes `"<journey>:<index>"` **at every call site**: `fail(…, resume)` and its two callers (main.ts:32, 66, 75) take `{ journey: JourneyId; index: number } | null`; `game.onFail(e, index)` becomes `onFail(e, at: { journey; index } | null)`; reading it (main.ts:168-172) accepts a bare number as Harbor (old tabs) and otherwise starts `game.start(index, journey)`.

**Choices.** `CHOICES` stays Harbor's three chapters. Chapters of the new journeys have no `choice`: `tests/story.test.ts` asserts it, and `Game.choose` (game.ts:799) throws if `CHOICES.indexOf(beat.id) < 0` instead of writing `choices[-1]`.

**Pictures.** `stories/do-camera.ts` gets `useAlbum(list: string[])`: the array it pushes to and `album()` reads. `Game` keeps `albums: Record<JourneyId, string[]>` and calls `useAlbum(this.albums[journey.id])` whenever the journey changes. `forgetEvening()` clears the current list only. Unloading Harbor does not touch Harbor's album, and each ending shows its own journey's pictures (game.ts:947).

### 2.5 Pure helpers that leave Harbor's modules

| New file | What moves there | Harbor keeps |
|---|---|---|
| `src/open/roads.ts` | `centreLine(road)`, `nearestOnRoad(roads, x, z)`, `within(road, x, z, d)`, with their caches as **`WeakMap<Road, …>`** (today `Map<string, …>` keyed by `road.id`, town-plan.ts:194-228, which would hand a new place's road called `coast` Harbor's geometry) | `town-plan.ts` re-exports them and calls them with `ROADS` |
| `src/render/tile.ts` | `tile(fixed: Group, size = 45)` from town.ts:126 | `town.ts` imports it |
| `src/render/layers.ts` | `SHADOW_ONLY = 9` from town-land-streets.ts:132 | town-land-streets re-exports it |
| `src/open/seat-pose.ts` | `seatPose(s, clip, fade, ground)` and `standFor(s, ground)` from `stories/do-sit.ts`, with **`ground` required** (do-sit.ts:47 uses Harbor's `groundAt`) | `do-sit.ts` wraps them with `groundAt` |
| `src/open/rest.ts` | `restOnGround(object, x, z, yaw, wheelBase, track, ground)` from road-state.ts:55, `ground` required | `road-state.ts` re-exports it; the Harbor call sites (traffic.ts, props-kit.ts) pass `groundAt` explicitly |
| `src/open/boats.ts` | pure `boat` and `hullPoint` copied from `town-land-boats.ts` (which imports `SEA` from `town-land-ground`) | Harbor's file is left alone |
| `src/stories/shared/camera.ts` | the camera activity as `cameraActivity(c, { spots, ground })`, with its `Finder` overlay owning its three DOM nodes and a `dispose()`, returned on the Moment | `do-camera.ts` wraps it with `SPOTS`, `groundAt` |
| `src/stories/shared/ball.ts` | the ball activity as `ballActivity(c, { pitch: Rect, ground, blocks })` | `do-ball.ts` wraps it with `PARK`, `BLOCKS`, `groundAt`. If the extraction would change Harbor's football in any way the tests can see, leave `do-ball.ts` alone and say so; Marsa Sadaf then writes its beach football from scratch |
| `src/stories/shared/kit.ts` | from `season-kit.ts`, `common.ts`, `props-kit.ts`: the helpers new stories need (`crowdGivesWay`, `back`, prop builders), taking `crowd: CrowdApi`, `ground`, `onRoad` as required arguments | the three Harbor files wrap them with town-life's and town-plan's |

## 3. Files that change, and how

### 3.1 Flow (`src/play/game.ts`, `src/main.ts`)

**Journey.** `journey: Journey`; `get beat()` reads `this.journey.beats[this.index]`; the uses of `BEATS` at lines 288, 296, 300, 324, 441, 442, 829, 925 and 939 read `this.journey.beats`. `start(index, journey = this.journey.id)` swaps `this.journey`, calls `saves.played(id)` and `useAlbum(…)`.

**Title.** `title()` (game.ts:250-272) no longer hard-codes Harbor. It shows **the first stretch of the journey last played**: `this.journey = JOURNEYS[this.saves.last()]` on a fresh page, otherwise the journey already current; then `index = 0`, `load(this.journey.beats[0].place, …)`, `rewind()`, ambience from that beat. Consequences: after a Siwa ending, Home shows Siwa's morning behind the cards with no rebuild and no dispose; `place.begin`, `director.begin` and the ambience always get a beat of the place that is loaded; a first-ever visit shows Harbor exactly as today. Starting a different journey from the title costs one unload and one build, inside the load budget (6). (Considered and not chosen: a flat picture behind the title. It would change Harbor's title screen, which the owner and `controls-check` know.) As a guard, `enter()` throws if `beat.place !== place.id` outside a side visit, so Harbor's silent fallback at town.ts:88-90 can never be reached with a foreign beat.

**One open place, counting builds in flight.** All loading of open places goes through one serial queue:

```ts
private openTurn: Promise<unknown> = Promise.resolve();
private wantedOpen: PlaceId | null = null;
// in load(id): if (OPEN_PLACES.includes(id)) { this.wantedOpen = id; return this.openTurn = this.openTurn.catch(() => {}).then(() => this.openJob(id, c)); }
// openJob: if (id !== this.wantedOpen) throw new Superseded();      // a start() that was overtaken never builds
//          for (const other of open places in this.loaded) if (other !== id) this.unload(other);
//          return this.loaded.get(id) ?? this.build(id, c);
```

`start()` and `title()` treat `Superseded` like their existing `entry !== this.entry` return. A build cannot be cancelled once begun, so an overtaken build still completes and is cached; the next job unloads it before building. At no moment do two open places exist, so the build-time `place.update` (game.ts:166 -> `loadLamps`) cannot overwrite another place's `LAMPS`.

**A failed build** of an open place is not cleaned up in process. `onFail` already leaves the game on the error screen whose only way on is Retry -> `location.reload()` (main.ts:28-34); with `echo.resume` carrying the journey, that reload lands in the right stretch and is disposal by definition. `openJob` therefore only has to make sure the failure reaches `onFail` with `{ journey, index }`.

**Unload**: 3.6.

**Other edits.** Line 1098 `this.place.id !== 'town'` becomes `!this.place.open`. Free-mode steering, line 1042: `const m = this.place.motionFor?.(me) ?? null; if (m !== this.motion) { this.motion?.release(); this.motion = m; this.rig.suit(m?.camera ?? null); log('motion', { id: m?.id ?? 'walk' }); } (m ?? me.walker).steer(…)`. While a motion is on, `offers()` lists only the Director's prompts and `Loan.walkTo` returns false. `rewind()` (game.ts:227) resets `walker.drag = 1` beside `burden`, and releases any motion. `hookSounds` (game.ts:197) keeps using the single `feet.onStep` slot; other listeners use `feet.listen` (3.2). `journal()` passes `sheet: this.place.open?.map ?? null` and `roads`. `STORIES` becomes `Partial<Record<PlaceId, () => Promise<MomentBuilder[]>>>` with `town` wrapped in `async () => […]`; `build()` awaits it.

**Dev hook for the round-trip proof** (only under `import.meta.env.DEV`): `Echo.settle(frames: number, dt: number): Snapshot` sets `this.clock = 0`, runs `rewind()` (which restarts crowd and traffic from their seeds), calls `advance(dt)` `frames` times with empty input and no drawing, and returns `{ player, census: [{ body, state, x, z }], traffic: [{ x, z, yaw }], seats }` rounded to the millimetre.

**`src/main.ts`, `index.html`, stylesheet.** Four title cards (`#journeys`), each `Begin` / `Continue`. The existing `#begin` / `#continue` stay and mean Harbor, so `controls-check` passes untouched. `?beat=` resolves the journey with `journeyOf`. `window.JOURNEYS` for tools.

**`src/story/text.ts`.** `STORY = { …the six…, ...REDSEA_STORY, ...SIWA_STORY, ...STOCKHOLM_STORY }` from `src/journeys/<id>.ts`.

**`src/review/analyse.ts`.** Line 61: the code hint for an open place other than `town` is `src/places/${place}/**, src/stories/${place}/**`. Lines 225-230: `place === 'town'` becomes `OPEN_PLACES.includes(place)`; `o.townSpots` becomes `o.landmarks[place]`.

### 3.2 Body and motion

| File | Change |
|---|---|
| `src/character/person.ts` | `Seat` gains four optional fields, unused by every existing seat: `tilt?: { pitch: number; roll: number }` (pelvis rotation after the hip is pinned), `knee?: { L: Vector3; R: Vector3 }` (pole direction per leg; default is today's), `turn?: { L: number; R: number }` (world yaw of each foot), `carried?: boolean`. **`carried` changes three functions, not one**: in `update()` (lines 513-517) the seated clip is not blended when `sit.carried` (the gait pose stays as the base); in `followSeat()` (538-558) the body is placed so its **standing** hips land on `sit.hip` (`sit.hip.y - standHip * hipScale` instead of the seated clip's `clip.hip[1]`), and `this.speed = 0` (line 556) is skipped so `Motion.steer` owns the speed; in `sitLegs()` the new `knee`, `turn` and `tilt` are read each frame from the live seat object. About 70 lines. A seat with these is a general *carriage*: something other than the legs carries the pelvis and the feet. New `tests/person-carriage.test.ts`; `handling-*`, `drive-hands`, `drive-bike` and `playtest` must be green before anything is built on it. |
| `src/character/feet.ts` | `listen(fn: (side, strength, at: Vector3) => void): () => void` beside the single `onStep` slot (line 92, which `hookSounds` reassigns on every entry and would wipe any other user). Both fire at lines 238 and 273. Bodies on a seat never step (person.ts:525), so swimmers and skaters mark the trail themselves from their `Motion`. |
| `src/play/walker.ts` | One public field `drag = 1`, multiplied into speed next to `burden` (wading, deep sand, rubber mats on skates). Reset in `Game.rewind`. |
| `src/play/camera.ts` | `suit(c: Motion['camera'] | null)`: eases distance, height, lag, fov toward the given values and back; optional roll. |
| `src/motion/` (new) | `carriage.ts` (builds and animates a carried `Seat` from a small pose description), `swim.ts`, `float.ts` (salt-pool variant), `skate.ts`, `ground-sit.ts` (cross-legged and legs-out sits for fires and sand). Each is a class taking `(actor, medium, marks)` where `marks(x, z, kind, dir)` is the trail's stamp; places also drive their own swimmers and skaters with them. |

### 3.3 Driving

`src/drive/*` becomes free of Harbor: after this change no file in it except the new `harbor-graph.ts` imports `places/town-*` or `stories/*` (today car.ts:7, bicycle.ts:8, bike-ground.ts:1, traffic.ts:4-5, traffic-sim.ts:1, lanes.ts and road-state.ts:3-4 do).

| File | Change |
|---|---|
| `src/drive/lanes.ts` | `graphFrom(spec: GraphSpec): Graph`, taken out of the body of `buildGraph()`. `GraphSpec { nodes: { id, x, z, lights }[]; edges: { id, a, b, points, top, minor?, limit?(x: number, z: number): number | undefined }[]; /** Road ids a ring car keeps to. */ ring?: readonly string[]; /** Light at a node for traffic along an axis; absent means no lights anywhere. */ signal?(node: { x: number; z: number }, axis: Axis, now: number): Signal }`. The graph carries `ring` and `signal`. |
| `src/drive/harbor-graph.ts` (new) | `HARBOR_GRAPH` and `buildGraph = () => graphFrom(HARBOR_GRAPH)`: the same literals, the coast-road rule (lanes.ts:194) as that edge's `limit`, `ring: ['coast', 'quay']`, `signal: signalAt` from `town-lights`. |
| `src/drive/traffic-sim.ts` | No import of `town-lights`; `RING` (line 60) and `signalAt` come from `this.graph`. The constructor's `graph` argument becomes required (line 89); the four `drive-traffic*.test.ts` pass `buildGraph()`. |
| `src/drive/traffic.ts` | `traffic(c, plan: TrafficPlan)`. `TrafficPlan { graph: Graph; parked: readonly Obstacle[]; ground(x, z): number; /** Per stretch: cars out, ring cars, the sim's seed, headlights. */ byBeat: Partial<Record<BeatId, { cars: number; ring: number; seed: number; lights: boolean }>>; kinds: readonly string[]; colours: readonly number[]; /** A place's own bodies (tuk-tuk, donkey cart, bus, scooter); null falls back to carModel. */ make?(kind: string): CarModel | null; /** Top speed per kind where it is not the road's. */ top?: Partial<Record<string, number>>; crowd: Pick<CrowdApi, 'carsForPeople'> | null }`. Both `new TrafficSim(…)` calls (lines 122, 141) pass `plan.graph`. `setHour(hour)` becomes `begin(beat: Beat)`; `ON_THE_ROAD`, the seeds 7 / 19 / 23, `hour !== 'golden'` for lights and `ON_THE_COAST` move into Harbor's plan with the same values. The clock: `update` keeps `clock = now` (game time). |
| `src/drive/road-state.ts` | No import of `town-life` or `town-plan`. `road.finder: Finder | null`, set by whoever owns the crowd (`town-life.ts` sets it in `life()`, `open/crowd.ts` in its constructor); `peopleAround` uses it. This also removes today's road-state <-> town-life import cycle (road-state.ts:3, town-life.ts:10), which only works because of a namespace import. `resetRoad()` puts the object back to its initial values. |
| `src/drive/car.ts`, `bicycle.ts`, `bike-ground.ts` | `playerCar(c, start, o: DriveGround & { colour?: number; kind?: CarKind; terrain?: Terrain })`, `bicycle(c, start, o: DriveGround)`, with `DriveGround { ground; onRoad; surface; shore?(x, z): number; pier?: … }` **required**. Harbor's values are `HARBOR_DRIVE` in `places/harbor-open.ts`, passed by `town.ts`. |
| `src/drive/car-physics.ts` | `Terrain` gains optional `soft?(x, z): number` and `aired?: () => boolean`; used only when present (sand drag, slide on side slopes, roll-back). |
| `src/drive/car-model.ts` | `CarKind` adds `'cruiser'` (pick-up) and `'microbus'`; `TRAFFIC_KINDS` is not changed. |
| `src/drive/road-watch.ts` | `RoadWatch(say, o: { junctions; signalAt; inTown })`, required; Harbor passes `HARBOR_WATCH`. |
| `src/play/vehicle.ts` | `kind?: 'car' | 'bike' | 'sled' | 'boat'`; in `game.advance` the engine voice is used for `car`, the bicycle voice for `bike`, none for others (they sound themselves). |

### 3.4 Sky and lamps

| File | Change |
|---|---|
| `src/places/town-sky.ts` | Becomes pure: no import of `town-plan` (line 9) or `town-land-streets` (line 6; `SHADOW_ONLY` comes from `render/layers`). `sky<K extends string>(c, o: SkyOptions<K>)`, required. `SkyOptions<K> { looks: Record<K, HourLook>; lamplight: Record<K, { on: number; wet: number }>; glow: Record<K, number>; /** The closed slot each key stands for: c.glows (`g[h]`, line 84) and c.tints stay keyed by Hour. */ slot: Record<K, Hour>; /** Where lamps are gathered (was TOWN ± 10, line 101). */ area: Rect; /** Where reflections are taken from (was [0, 24, 30], line 88). */ eye: [number, number, number]; shadowReach?: number }`; `set(key: K)`. Harbor passes `HARBOR_SKY` (K = Hour, `slot` the identity) from `harbor-open.ts`. The returned object gains `dispose()` (shadow map, glow geometry, `stage.disposeSky(scene)`). Line 90's `scene.environment?.dispose()` goes: Stage owns it. |
| `src/render/stage.ts` | `reflection()` (219-229) returns only the PMREM texture and drops the render target that holds it; disposing that texture later does not free the target (three keeps separate dispose paths, WebGLTextures.js:349-360), so every hour change leaks a framebuffer that `renderer.info` cannot show. Stage keeps `private readonly skies = new WeakMap<Scene, WebGLRenderTarget>()`: `sky(scene, eye, far)` disposes the scene's previous target before making the next; new `disposeSky(scene)`. New `clear()` shows an empty scene so the composer's passes drop the old one. In DEV, `show`, `warm` and `sky` throw on a scene with `userData.dead`. |
| `src/places/town-sky-dome.ts` | `HourLook` gains optional `milky?: number` and `sunDisc?: number` with uniforms defaulting to 0. Harbor's three looks do not set them. |
| `src/places/town-sky-lamps.ts` | `unloadLamps()`: dispose the two data textures, null `loaded`. `lampLit` (line 154-162): when the material already has its own `customProgramCacheKey`, the key becomes `own + '|lamp'` (today it is left as it was, so a lamp-lit and a plain material with the same explicit key would share a program). `LAMPS` and `AIR` stay module-level: one open place, one owner. |

No aurora and no heat haze: the research marks aurora over Stockholm as a cliché, and a 20 C December does not shimmer.

### 3.5 Screen and sound

| File | Change |
|---|---|
| `src/ui/map.ts` | `mapFrame(w, h, margin, area)`; `TownMap` becomes `PlaceMap(canvas, sheet)` (`TownMap` kept as an alias constructed with `HARBOR_SHEET`); `drawMarks` is already general. |
| `src/ui/tell.ts` | `roadAt(x, z, keep, roads)` through `open/roads.ts`; `StreetWatch.roads` settable. Harbor passes `ROADS`. |
| `src/ui/hud.ts` | `JournalView` gains `sheet: MapSheet | null`; lines 537, 569, 602, 649 test `sheet` / `s.place.open` instead of `'town'`; lines 615-616 use `j.next` (already supplied) and drop the `BEATS` search; the map is rebuilt when the sheet changes; the aria text uses `sheet.name`. `ending()` takes a heading ("Yara's day"). The journal gets one optional extra list (`lists?: { title: string; rows: string[] }[]`) for "Seen on the reef". |
| `src/audio/reverb.ts`, `music.ts`, `ambience.ts` | Three entries each in `ROOMS` (reverb.ts:14), `SCORES` (music.ts:18) and `AMBIENCE` (ambience.ts:339): all three are `Record<PlaceId, …>` and stop compiling the moment `PlaceId` widens. `AMBIENCE` points at `src/audio/beds/{redsea,siwa,stockholm}.ts`. `Score.byHour?: Record<Hour, number>`; `town` gets today's `BY_HOUR`; music.ts:41 becomes `SCORES[place].level * (SCORES[place].byHour?.[hour] ?? 1)`. Scores: Marsa Sadaf in D Dorian (maj9 pads, no "snake-charmer" scale), Siwa in A minor pentatonic, very sparse, silent at night but for the pad, Stockholm in E flat major with a celesta-like bell voice. Rooms: open air with a short slap for the souk lane and Gamla stan's lanes. |
| `src/audio/mixer.ts` | `muffle(amount)` on the master bus for under water. |
| `src/audio/effects.ts` | `footstep` branches for `sand`, `snow`, `ice`, `shallows`, `salt`; one-shots: stroke, splash-in, blade-push, blade-stop, ice-knock, tyre-hiss, tea-pour, sand-plume, plane-stroke, lamp-post-ring. `engine({ …, diesel? })`. |

### 3.6 Memory: one open place, really disposed

**Who owns a cached thing.** `Kit` and `Company` hand out a **view per place**: `kit.for(id): Kit` and `cast.for(id): Company` are prototype-linked views that share the caches and note `id` on every entry they are asked for, hits included. `Game.build` passes `{ kit: this.kit.for(id), cast: this.cast.for(id), … }` (game.ts:157, 163). So each cached texture, surface, model and body has `users: Set<PlaceId>`, complete even though Harbor is usually the first to ask for everything. (Recording only the first asker would be wrong: rooms are never evicted, game.ts:65, 173, and Harbor is built first on a first visit, so dropping Harbor would free what the bedroom is drawing.)

`kit.drop(id, alive: ReadonlySet<PlaceId>)` and `cast.drop(id, alive)` remove `id` from every entry's users and dispose and forget only entries with **no user left in `alive`** (the keys of `loaded`).

**How the sweep knows what is shared.** `Kit` and `Company` each keep a private `WeakSet<object>` of every geometry, material and texture inside what they cache, and expose `owns(x): boolean`. Not `userData.shared`: `Material.copy` and `Texture.copy` deep-copy `userData` (three Material.js:1214, Texture.js:538) and `BufferGeometry.copy` shares the object itself (BufferGeometry.js:1448), so every private clone the code makes all the time (`own()` in town-land.ts:21, `tinted()` in town-buildings-kit.ts:32, `Person.setTint` in person.ts:477, the scaled textures in kit.ts:58) would carry the mark and never be freed. A clone is not in the `WeakSet`, so it is swept. Clones of a cached texture share its image source, which three frees only with the last user.

New `src/open/dispose.ts`:

```ts
export interface Disposables { add<T extends { dispose(): void }>(x: T): T; dispose(): void }
/** Frees a loaded place. Anything Kit or Company still owns is left. */
export function disposeLoaded(l: Loaded, stage: Stage, owns: (x: object) => boolean): void;
```

Order inside `Game.unload(id)`:

1. `director.load([])`; cancel the place's and every moment's timeline; `moment.dispose?.()` for each; `motion?.release()`, `motion = null`; `sound.ambience(null)`; `rig.ride(null)`; `this.car = null`; `this.side = null`; `centres.clear()`.
2. `stage.clear()`.
3. `place.open.dispose()`: the place's own render targets (trail map, depth pictures), data textures, listeners, DOM nodes, crowd, seats, `resetRoad()`, `unloadLamps()`, the sky's `dispose()`.
4. Sweep `place.scene`: for every object, unless `owns(x)`: `geometry.dispose()`, `material.dispose()`, every texture on it, `BatchedMesh.dispose()`, `InstancedMesh.dispose()`, `skeleton.dispose()`, and **`light.dispose()`** for every light (frees its shadow map). Then `scene.userData.dead = true`.
5. `kit.drop(id, alive)`, `cast.drop(id, alive)`.
6. `loaded.delete(id)`, `building.delete(id)`, `renderer.renderLists.dispose()`.

**A disposed scene is never drawn again.** `BatchedMesh.dispose()` nulls its matrix and indirect textures (BatchedMesh.js:1542-1560), so drawing one afterwards throws. The only references to a `Loaded` are `this.loaded`, `this.side` and `this.place`; step 1 and 6 drop the first two, and `unload` is only ever called from `openJob`, immediately before the next place is entered. The DEV guard in Stage (3.4) catches any other path.

**Harbor** is unloaded the same way. Its module state is cleared by small functions called only from `town.ts`'s new `dispose()`: `clearLife()` in `town-life.ts` (crowd, actor sources, statics, reserved, census, cars, `road.finder = null`), `freeAllSeats()`, `buckets = null` in `town-land-ground.ts`, `surfaces.clear(); TRIMS.clear()` in `town-buildings-front.ts`, `owner = null` in `stories/phone.ts`, `HOMES.clear()` in `do-piano.ts`, `now = 'afternoon'` in `do-hour.ts` (line 4), `pocket.apple = pocket.core = false` in `activities.ts` (29-33), and the DOM overlays: `Finder` (do-camera.ts:52-58, three nodes appended to `body`) and `Eyepiece` (do-scope.ts:60) get `dispose()` and are freed through their Moment's `dispose`. The album is **not** cleared (2.4).

**Proof, in one page, exact, and failing.** `tools/memory-check.mjs` opens `/?beat=afternoon`, replaces `Math.random` with a seeded generator, and takes `S1 = Echo.settle(600, 1/60)`. In the **same page** it starts `siwa-morning`, then `afternoon` again, re-seeds, and takes `S2`. Any difference between `S1` and `S2` (crowd census, seats, traffic positions) exits 1. It then repeats three round trips through all four journeys and checks the memory numbers of section 6. (`bot-tour --against` is not the proof: it opens a fresh page, bot-tour.mjs:54, only lists differences beyond 10 to 15 per cent, and always exits 0, line 337.)

**Fallback if that proof fails at any time:** one constant `SWITCH: 'dispose' | 'reload'` in `game.ts`; `'reload'` changes journeys through the `echo.resume` reload path in `main.ts`, which is disposal by definition.

### 3.7 Rules for new code

1. **No module-level state.** `src/open/**`, `src/motion/**`, `src/places/{redsea,siwa,stockholm}/**`, `src/stories/{redsea,siwa,stockholm}/**`, `src/stories/shared/**`, `src/journeys/**` have no top-level `let` and no top-level mutable collection (`new Map`, `new Set`, `[]`, `{}` that is written to). State hangs off the build context or a class instance. The project has no ESLint (`npm run lint` is `tsc --noEmit`), so this is enforced by `tests/open-no-module-state.test.ts`, which parses those folders with the TypeScript compiler API already present.
2. **Direct imports.** Files in those folders do not import, directly, any of: `places/town.ts`, `town-plan`, `town-life*`, `town-seats`, `town-lights`, `town-land*`, `town-buildings*`, `harbor-open`, `drive/harbor-graph`, or any file in `src/stories/` outside `stories/shared/` and their own folder. They may import: `open/**`, `motion/**`, `render/**`, `world/**`, `character/**`, `play/**` (types and `item`, `moment`), `drive/**` except `harbor-graph`, `places/place`, `places/town-build` (types), `places/town-sky`, `town-sky-dome`, `town-sky-lamps`, `ui/map-sheet`, `audio/**`. `tests/open-imports.test.ts` checks **direct** imports of the new folders, and separately that no file in `src/drive/` except `harbor-graph.ts` imports `places/town-*`.
3. **Clone before you patch.** `kit.surface()` returns the same instance to every caller (kit.ts:52-80) and Harbor uses some directly (town-buildings-front.ts:26); those survive the sweep, so changing one in Stockholm would show in Harbor. New code changes a material only through `src/open/patch.ts`: `patch(m, name, key, fn): MeshStandardMaterial` clones `m`, carries over its `onBeforeCompile`, chains `fn` after it, and sets `customProgramCacheKey = () => previousKey + '|' + name + '|' + key`. **Every `onBeforeCompile` has an explicit key that includes every value baked into the GLSL.** (three's default key is the function's source text, and `lampLit` keys the same way, town-sky-lamps.ts:162: two wrappers with the same text and different baked-in numbers would share one program. `wet-ground.ts:151` sets its key for the same reason.) `Kit.fingerprint()` returns each cached surface's key and `onBeforeCompile` identity; `memory-check` compares it before and after every round trip.
4. **Shared singletons** that remain (`road`, `LAMPS`, `AIR`) have exactly one live owner because of the one-open-place rule, and each has a reset called from `dispose()`.

### 3.8 Crowd, seats, trees and signals for the new places

Harbor keeps `town-life.ts` as it is. New places use `src/open/crowd.ts`: a class with the `CrowdApi` above, about 450 lines, built from `{ network: { nodes, edges }; pastimes; bodies; count: Partial<Record<BeatId, number>>; dress?(person, seed); ground; onRoad; signal? }`. It sets `road.finder` in its constructor and clears it in `dispose()`. Same economy as Harbor (far bodies save frames; at most 10 at full rate, 16 drawn, 6 casting shadows). Choosing a second, smaller crowd over parameterising `town-life.ts` (1,061 lines bound to Harbor's paths and seats) keeps Harbor's behaviour out of the blast radius. `src/open/seats.ts` is a `SeatBook` instance; poses come from `open/seat-pose.ts`.

Trees: `town-land-trees.ts` has a closed `TreeKind` and `SHAPES` (line 9) and stays untouched. `src/open/plants.ts` is self-contained: its own instanced trunks and cards for date, doum and fan palms, olive, bare birch and snow-capped pine, with a far card version; it uses `render/see-through` like the existing trees and nothing from `town-land-*`.

Traffic lights: only Stockholm has them. Its `signal(node, axis, now)` is a pure function in `src/places/stockholm/plan.ts`, given to both the `GraphSpec` and the crowd; its lamp heads are drawn by the place. `town-lights.ts` is Harbor's and stays.

### 3.9 Tools (`tools/`)

Every tool takes beat ids as now; because ids are unique they need no journey flag, plus `--journey=<id>` as a shorthand for "all beats of". `story-check.mjs` and `bot-tour.mjs` stop importing `town-plan` and read `game.place.open.{onRoad, parked, tour}` in the page; `g.place.id !== 'town'` becomes `!g.place.open`; Harbor's 17 tour views move into `HARBOR_OPEN.tour` unchanged, so its baseline holds. `playtest.mjs` gets a lane per journey that walks each stretch's thread, every hotspot, skip and restart, with the existing per-frame body checks; on ice the foot check becomes "no sideways blade slip above 2 cm/s outside a stop", in water it is replaced by "pelvis within 5 cm of the water line, and never standing over reef". `sound-check.mjs` adds the nine place-hour beds. New: `place-check.mjs <journey>` (the budgets of section 6 at every tour view and stretch; every spot reachable from the spawn; no actor, door or parked vehicle inside a blocker or on a road; map sheet covers every spot; every sign texture has no missing glyph, skipped with a printed notice when the browser has no Arabic font) and `memory-check.mjs` (3.6).

## 4. Shared new systems

| System | File | What it is | Cost target |
|---|---|---|---|
| Build context | `src/open/build.ts` | `OpenBuild = TownBuild & { plan: OpenPlan; own: Disposables; rand(): number }`; `openPlace(c, parts)` assembles a `Place` with `open`, tiling (`render/tile`) and batching as `town.ts` does. | 0 |
| Material patches | `src/open/patch.ts` | 3.7 rule 3. | 0 |
| Trail map | `src/open/trail.ts` | One 1024 x 1024 R8 render target over 64 m, following the player in whole texels, ping-ponged so marks persist. `stamp(x, z, kind, dir)`. Feet (through `feet.listen`, subscribed for the player and the nearest eight bodies and unsubscribed in `dispose`), wheels, blades and sled runners stamp into it. Read by the snow, sand and ice materials for a sunk, darker, glossier track with a shaded rim. One instance per place. | 0.25 ms, 2 draws |
| Snow | `src/open/snow.ts` | (a) Fall: one `Points` of 10,000 flakes in a box that wraps round the camera in the vertex shader, sway and gusts, lit by the four nearest lamps from the existing lamp grid. (b) Lying snow: a `patch()` for chosen materials that blends to `snow_02` by up-facing normal and world noise, masked by one top-down depth picture taken at load so nothing lies under eaves and arcades. (c) Caps and banks as real geometry for roofs, sills, boats and kerbs. (d) Breath: a few soft sprites from the head bone, for the player and people within 12 m. | 0.8 ms, 3 draws |
| Sand | `src/open/sand.ts` | Height functions for beach and dunes; material mixing `sand_03` (near) with `aerial_beach_01` (30 m ripples), slope tint, glints in low sun; streamers off crests and wheel plumes (dunes only); uses the trail map. | beach 0.25 ms, dunes 0.4 ms |
| Water | `src/open/water.ts` | `water({ depth(x, z), area, palette, swell, mode: 'sea' | 'still' | 'flow', alwaysSwim?(x, z): boolean })` returns the surface mesh, `depthAt`, `surfaceY(x, z, t)` and `medium(x, z): 'ground' | 'wade' | 'swim'` for `motionFor`. `alwaysSwim` is how the reef crest keeps her off the coral (design 1.5): where it is true `medium` never returns `ground` or `wade` once she is swimming. `'sea'` adds a 512 x 512 depth texture for colour by depth, shore foam, caustics on the bed, and the state for a camera under the surface. `'still'` (salt pools, spring, Stockholm's black water with instanced floes) and `'flow'` (irrigation channels) have none of those. | sea 0.7 ms, 2 draws; still and flow 0.4 ms together |
| Reef life | `src/open/reef.ts` | Instanced corals from nine generated shapes; fish as instanced quads-with-body (24 triangles) that swim in the vertex shader round at most 12 CPU-steered group centres; `seen(): string[]` for the journal list. Drawn only within 90 m of the crest. | 0.4 ms, 14 draws |
| Clothing | `src/open/clothing.ts` | Three tiers from `assets.md` section 6: rigid pieces on a bone (beanie, cap, turban, mask and snorkel, skates), skinned shells bound to the body's own skeleton with weights copied from the nearest body vertex (coat, swim tunic, headscarf), and repainting the body's colour map on a canvas. Built once per body and outfit, cached on the build context, registered in `own`. | load only |
| Palms and winter trees | `src/open/plants.ts` | 3.8. | in the static budget |
| Animals | `src/open/animals.ts` | The donkey: its own small rig loader and a code-made walk (phase-offset legs, head nod, body bob), since the source has no clips. Used by the cart (traffic `make('cart')` and `siwa-cart`). Until the model is converted, a code-made stand-in of boxes with the same gait, so nothing waits on the asset. | in the people budget |
| Signs | `src/open/signs.ts` | Canvas-drawn sign textures with `direction = 'rtl'` for Arabic and the font stack `'Geeza Pro', 'Noto Naskh Arabic', 'Segoe UI', Tahoma, Arial, sans-serif`; one atlas per place; `missingGlyphs(): string[]`. | load only |
| Crowd and seats | `src/open/crowd.ts`, `seats.ts` | 3.8. | in the logic budget |

## 5. Order of work

Detailed in **Orders** (section 9). In short: the **engine builder** goes first and alone, and lands every change to an existing file. Then the **systems builders** run in parallel, each creating new files only (sound and tools also own their existing folders from then on). Then the three **place builders** run in parallel, each in its own new folders. The engine builder closes out. No file has two owners at any time; a builder who needs a change outside its files asks the engine builder and does not make it.

## 6. Numbers

Measured with `tools/fps.mjs <beat> 1920 1080` at quality "Best" on an M-series Mac, at every tour view of every stretch; `place-check` fails above them.

**Frame, 12.0 ms.** Common to every place: sun shadow 1.4 (drawn every second frame, as now) · scene 4.0 · people 1.2 · ambient occlusion, anti-aliasing, bloom and tone 2.6 · game logic, crowd, traffic, motion 1.0 = **10.2**. The remaining 1.8 is each place's own:

| Place | Effects | Sum | Spare |
|---|---|---|---|
| Marsa Sadaf | sea 0.7 · reef 0.4 · beach sand 0.25 · trail 0.2 | 1.55 | 0.25 |
| Siwa | dunes 0.4 · still and flowing water 0.4 · trail 0.25 | 1.05 | 0.75 |
| Stockholm | snow 0.8 · black water and floes 0.4 · trail 0.25 | 1.45 | 0.35 |

The spare is thin in two places on purpose rather than hidden: if a place is over at "Best", its first cut is named (Marsa Sadaf: caustics to half resolution; Stockholm: flakes to 7,000).

| Budget | Limit | How it is split |
|---|---|---|
| Draw calls | 900 | Main view 480 (static batches at most 110, people 140, cars 40, plants 30, effects 30, story props 130) · shadow view 320 · picture passes 20 · trail and sky 10 · spare 70 |
| Triangles | 2.5 M | Main view 1.5 M (buildings and ground 650 k, plants 250 k, people 330 k for at most 16 drawn bodies: the shipped bodies measure 6.4 k to 8.9 k each, reef or snow or dunes 200 k, the rest 70 k) · shadow view 0.8 M · spare 0.2 M |
| Load | 8 s from pressing Begin to the opening shot, warm cache, **including** unloading whatever open place was behind the title | Unload 0.3 · fetch and decode at most 14 material sets and 12 bodies 2.2 · generate geometry 2.5 (in slices, so the bar moves) · moments 0.8 · shader warm-up and `compileAsync` 1.4 · spare 0.8 |
| Place code | 250 kB gzip per place chunk, and no Harbor builder module in it (checked on the build's chunk graph) | Lazy, as places are now |
| People | 38 alive at most (Marsa Sadaf night), 16 drawn, 10 at full rate, 6 with shadows | Stockholm's 12 skaters are inside the same drawn limit |
| Memory, counts | After unloading a place and loading Harbor: `renderer.info.memory.geometries` and `.textures` within 2% of a first Harbor load in the same page | `memory-check` |
| Memory, bytes | One open place at most 420 MB of textures, **estimated**: sum over a registry of live textures and render targets (Kit, Company, `Disposables`, Stage) of width x height x bytes per pixel x 1.33 when mipmapped. `renderer.info` gives counts only | `memory-check` |
| Memory, heap | JS heap grows less than 15 MB over three full round trips. Chromium only, started with `--enable-precise-memory-info --js-flags=--expose-gc`, `gc()` before each reading; skipped with a notice elsewhere | `memory-check` |
| `public/` | 100 MB cap. Now 77.5 MiB (`du -sk public` = 79,376). Needed list 9.6 MB (6.1) -> about 87; the whole of `assets.md`'s MUST list would be 19.3 -> about 97 | `du -sk public`, `tools/check-assets.mjs` |

Quality steps down by itself as now; "Balanced" drops light shafts, glints and the far snow veil, "Fast" also drops caustics, lying-snow blending (caps stay) and halves fish and flakes.

### 6.1 Asset files that are truly needed

Nothing is downloaded until the owner says so (design 5.6); every place runs before that on the stand-in named in the last column, through one table `SURFACE_STANDIN` / `PROP_STANDIN` in `src/open/build.ts` that is deleted when the files land. Sizes are estimates from `assets.md` (give or take 25%).

| Shipped files (under `public/assets/`) | Source id | Download MB | Shipped MB | Stand-in until then |
|---|---|---|---|---|
| `materials/sand_03_{color,normal,arm}.webp` (1024) | Poly Haven `sand_03` | 2.18 | 0.92 | `gravel_floor`, tinted |
| `materials/coral_ground_02_{color,normal,arm}.webp` (512) | `coral_ground_02` | 2.35 | 0.34 | `dark_rock`, tinted |
| `materials/palm_bark_{color,normal,arm}.webp` (512) | `palm_bark` | 2.76 | 0.36 | `dark_wood` |
| `materials/aerial_beach_01_{color,normal,arm}.webp` (1024) | `aerial_beach_01` | 0.57 | 0.24 | none (ripples from noise) |
| `materials/clay_block_wall_{color,normal,arm}.webp` (1024) | `clay_block_wall` | 2.88 | 1.21 | `beige_wall_001`, tinted |
| `materials/mud_cracked_dry_03_{color,normal,arm}.webp` (1024) | `mud_cracked_dry_03` | 3.16 | 1.33 | `concrete_pavement_02`, grey and white |
| `materials/snow_02_{color,normal,arm}.webp` (1024) | `snow_02` | 1.50 | 0.63 | white with noise normal |
| `materials/snow_01_{color,normal,arm}.webp` (1024) | `snow_01` | 1.87 | 0.79 | the same |
| `materials/knitted_fleece_{normal,arm}.webp` (512, no colour map) | `knitted_fleece` | 3.22 | 0.15 | `poly_wool_herringbone` |
| `props/plastic_monobloc_chair_01.glb` | `plastic_monobloc_chair_01` | 1.95 | 0.39 | `painted_wooden_chair_01`, white |
| `props/stone_fire_pit.glb` | `stone_fire_pit` | 2.54 | 0.47 | ring of code-made stones |
| `props/barrel_stove.glb` | `barrel_stove` | 2.15 | 0.55 | code-made drum |
| `people/galabeya.glb`, `people/galabeya_{body,head}_{color,normal}.webp` | Rocketbox `Male_Adult_21` (keffiyeh material dropped in conversion) | 50.8 | 1.1 | `elder`, tinted, with a code-made long shell |
| `people/donkey.glb`, `people/donkey_{color,bump}.webp` | Rocketbox `Donkey_Grey_01` | 25.5 | 0.50 | code-made stand-in (4) |
| four clips appended to `people/clips.bin` and `clips.json`: `m_work_table`, `m_documents_take`, `m_idle_shake_arms_01`, `f_idle_shake_arms_01` | Rocketbox animations | 7.45 | 0.58 | existing counter, give and idle clips |
| **Total** | | **about 111** | **about 9.6** | |

Not needed, and so cut from `assets.md`'s MUST list: `white_stucco`, `wood_peeling_paint_weathered`, `white_sandstone_bricks` (existing `painted_plaster_wall`, `dark_wood` and `beige_wall_001`, tinted, do the job), `food_pomegranate_01`, `ceramic_pot`, `street_lamp_02` (bracket lanterns are code-made), `namaqualand_boulder_04`, `Male_Adult_14`, `Female_Adult_10`, `Female_Child_02` (shipped bodies with tints and code-made scarves), `Camel_OneHump_01` (no camel is in the design), and nine of the thirteen clips. They can come later if there is room.

## 7. Risks, in order

1. **Harbor in-process disposal.** Mitigated by the exact same-page round-trip proof and the one-constant reload fallback (3.6). If Harbor's simulation turns out to read `performance.now()` or unseeded randomness the proof cannot pin, the fallback is the answer, not a looser comparison.
2. **The engine builder's change is wide** (about 45 existing files, most of them mechanical argument-passing in Harbor). It lands in the eleven steps of the order, each with the full test suite green and Harbor's `bot-tour` baseline unchanged, so a bad step is one revert.
3. **`Seat` as carriage.** It touches the most-used body file in three functions. Done as its own step with its own test before any motion code exists.
4. **Frame spare** of 0.25 ms in Marsa Sadaf and 0.35 ms in Stockholm. Named first cuts in section 6.
5. **Downloads need the owner's yes**, and converting them may need a dev dependency (AGENTS.md: justify and escalate). The stand-in table means no builder waits. The slack after the needed list is about 13 MB, not the 0.7 MB an earlier draft feared.
6. **Skating versus "Feet stick".** Needs the owner's yes (design 5.1); the check is rewritten to the blade rule, not switched off.
7. **Arabic text in headless test browsers.** The sign check skips loudly where no Arabic font exists (design 5.3).
8. **Words.** 60-odd Arabic and Swedish strings and one Siwi word wait for native readers (design 4); the build does not.

## 8. Connecting recorded choices to trait scoring (judgement, design only)

`Ending.season` already carries `{ vignette, choice }` for the nine Harbor stories told with approved season-1 words, and `Evening.echoes` keeps it in the save; nothing reads it yet. The smallest safe link is an **export adapter on the client, off by default, that changes nothing in the scoring engine or its weights**: at a journey's ending, build a playthrough record containing only those echoes whose `season` reference names a vignette and choice that already exist in `/Users/saeed.abdelhalim/Documents/GitHub/echo/content/seasons/season-001`, in the order they happened, with hesitation taken from the play log's `offer` to `reply` times, and submit it through the existing playthrough API in its existing shape. Everything else (the new places' moments, silences, activities, driving habits) is not sent as scored input at all until a human maps it: giving a new moment a `season` reference is a content decision that needs the same calibration review as writing a vignette, so the mapping lives in one reviewed data file and each row is added by a person, never inferred. The consequences to state plainly: a web playthrough would cover at most 9 of 15 to 25 vignettes, so the Portrait must either wait for a minimum count or be labelled partial; `make replay` must stay byte-identical because no content or weight changes; and because this starts sending player choices to a service, it falls under the public-API and privacy items of AGENTS.md and should ship only behind review with the `human-review-required` label. **No builder below builds this.**

## 9. Orders

For every builder: work in `/Users/saeed.abdelhalim/Documents/GitHub/echo/apps/web-client/`. Read its `README.md` first, then `design.md` and this file. Touch only the files you own; if you need a change elsewhere, write it down for the engine builder and stub round it. Do not download anything (only the assets builder may, and only after the owner's yes). Never put anything about the owner or the project in a web request. No new dependency. New behaviour comes with tests; tests are deterministic. The common check, which must pass before you say done: `npm run lint && npm test && npm run build` in `apps/web-client`. Do not commit or push unless told to.

### 9.0 Engine builder (first, alone; then last, alone)

**Owns:** every existing file under `src/`, `tests/`, `index.html` and the stylesheet, until it hands `src/audio/**` to Sound and `tools/**` to Tools; and these new files: `src/open/{types,roads,seat-pose,rest,boats,dispose,patch,build}.ts`, `src/render/{tile,layers}.ts`, `src/drive/harbor-graph.ts`, `src/places/harbor-open.ts`, `src/ui/map-sheet.ts`, `src/stories/shared/{camera,ball,kit}.ts`, `tests/{open-no-module-state,open-imports,person-carriage,game-journeys}.test.ts`, and the **stubs** it creates and then hands over: `src/journeys/{redsea,siwa,stockholm}.ts`, `src/places/{redsea,siwa,stockholm}/index.ts`, `src/stories/{redsea,siwa,stockholm}/index.ts`, `src/audio/beds/{redsea,siwa,stockholm}.ts`.

**Read:** sections 1 to 3, 3.6 and 3.7 above with the cited lines; `coupling.md` in the scratchpad folder if present.

**Steps, each ending with the common check green and Harbor playing as before:**
1. Types and placeholders so everything compiles (2.1, 2.2, 2.4 types): widen `BeatId`, `PlaceId`, `StepSurface`; add `JOURNEYS`, `OPEN_PLACES`; placeholder entries in `ROOMS` (reverb.ts:14), `SCORES` (music.ts:18), `AMBIENCE` (ambience.ts:339), `BUILDERS` (places/index.ts:4), `STORIES`; stub chapters in `src/journeys/*.ts` spread into `STORY` (text.ts:145); `tests/story.test.ts:10` compares against the beats of all journeys and asserts no new chapter has a `choice`. Stub places are a flat 40 m ground with a spawn, built with `openPlace`.
2. Pure helpers out of Harbor (2.5), Harbor wrappers in place.
3. `src/drive` free of Harbor (3.3), `harbor-open.ts` with `HARBOR_OPEN`, `HARBOR_SKY`, `HARBOR_DRIVE`, `HARBOR_TRAFFIC`, `HARBOR_WATCH`, `HARBOR_SHEET`.
4. Sky and Stage (3.4), including the reflection target.
5. `Seat.carried`, `feet.listen`, `walker.drag`, `rig.suit` (3.2).
6. `SaveStore`, resume as `journey:index`, albums per journey, the choice guard (2.4).
7. Journeys in `Game`: title on the last journey, serial open queue, `motionFor`, `Moment.dispose` (3.1); four title cards.
8. Kit and Company views, `owns`, `drop`, `fingerprint`; `disposeLoaded`; `Game.unload`; Harbor's clear functions and overlay disposal (3.6); `Echo.settle`.
9. Screen: `PlaceMap`, `roadAt`, hud (3.5). Audio seams only: `Score.byHour`, `muffle`, the new `StepSurface` values falling through to an existing footstep. `review/analyse.ts` (3.1).
10. The two guard tests of 3.7.
11. Hand over: tell Sound it owns `src/audio/**`, Tools `tools/**`, the place builders their stub folders.

**Done looks like:** Harbor plays exactly as before from a fresh page (its six beats, saves made before the change still load, `#begin` / `#continue` work). The title shows four cards; Begin on any of the three new ones loads its flat stub place in under 8 s and Quit returns to the cards with the stub behind them. Harbor -> stub -> Harbor in one page leaves Harbor identical.

**Check:** the common check; `node tools/controls-check.mjs`, `node tools/playtest.mjs`, `node tools/story-check.mjs`, `node tools/bot-tour.mjs --against <baseline taken before step 1>` (no listed differences); in the dev page: `S1 = Echo.settle(600, 1/60)`, start a stub journey, start `afternoon`, `S2 = Echo.settle(600, 1/60)`, `JSON.stringify(S1) === JSON.stringify(S2)`; `renderer.info.memory` after the round trip within 2% of before; `tests/open-imports.test.ts` shows no file in `src/drive/` but `harbor-graph.ts` importing `places/town-*`.

**Last pass (after the places land):** set `SWITCH` from the result of `memory-check`; remove the stand-in table if the assets landed; update `README.md` (journeys, the ice exception if the owner agreed, the new tools), `docs/13_Agent_Change_Log.md` (entry and *Next in pipeline*, binding per AGENTS.md), short notes in `docs/04` and `docs/14`; run everything in "Check" for all four journeys plus `node tools/place-check.mjs <journey>` for the three and `node tools/memory-check.mjs`; from the repo root `make lint test build validate-content validate-assets validate-backdrops` (the local make has known quirks: a Go toolchain mismatch, and flutter-test cannot compile; say which targets could not run and why). Open the pull request with the `human-review-required` label if any new dependency or any paid or bulk download was involved, and stop.

### 9.1 Motion (parallel, after the engine builder)

**Owns:** `src/motion/**`, `tests/motion-*.test.ts`. **Read:** design 1.5, 2.4 (floating, lying back), 3.5; this file 2.2 (`Motion`), 3.2; `src/character/person.ts` (`Seat`, `sitLegs`, arm IK), `src/play/walker.ts`.
**Done looks like:** `SwimMotion`, `FloatMotion`, `SkateMotion`, `groundSit` classes with no module state, driven only through `Seat` (carried), the arm IK and `Motion`; each takes its medium as an interface (`{ surfaceY, depthAt, medium }` for water, `{ onIce(x, z), boards }` for ice) and a `marks` stamp, so it runs in a test without a place. Wade, swim, stand-up thresholds and the never-stand-over-reef rule as design 1.5; skating speeds, carve, stop, unsure first minute and sit-down fall as design 3.5; `release()` always leaves the body upright on ground with `seat` null or fading.
**Check:** common check; tests that step each motion for 60 s of fixed frames on a flat medium and assert: pelvis within 5 cm of the water line while swimming; `medium` with `alwaysSwim` never yields standing; a weight-bearing blade's sideways slip stays under 2 cm/s outside a stop; no NaN in any bone; `release()` restores walking. A lab page under `src/motion/lab.ts` (reached like `src/lab.ts`) for eyes.

### 9.2 Water and reef (parallel)

**Owns:** `src/open/{water,reef}.ts`, `tests/open-water*.test.ts`, `tests/open-reef.test.ts`. **Read:** design 1.2 (heights), 1.5, 2.2 (pools, spring, channels), 3.2 (Strömmen); this file 4, 3.7, section 6.
**Done looks like:** `water()` in its three modes with `depthAt`, `surfaceY`, `medium`, `alwaysSwim`, under-surface camera state and `muffle` hook-up left to the caller; `reef()` with nine coral shapes, the fish of design 1.5, clams that close when a hand waves within 1.5 m, `seen()`; everything registered in `own`, materials only through `patch()`.
**Check:** common check; unit tests for `medium` at the design's thresholds and for `seen()`; a lab scene measured with `tools/fps.mjs` showing sea at or under 0.7 ms and reef at or under 0.4 ms at 1920 x 1080; create and dispose 20 times with `renderer.info.memory` returning to its start.

### 9.3 Ground and weather (parallel)

**Owns:** `src/open/{trail,snow,sand}.ts`, `tests/open-{trail,snow,sand}.test.ts`. **Read:** design 2.2, 2.5, 3 intro, 3.5 (ice); this file 4, 3.7, section 6; `src/render/wet-ground.ts` and `src/places/town-sky-lamps.ts` for how a patch and the lamp grid work.
**Done looks like:** the trail map with `stamp` and the shader chunk the three ground materials read; snow fall, lying-snow patch with the eaves mask, caps and banks, breath; beach and dune height functions (dune ridges NNW to SSE, 12 and 32 degree faces, up to 22 m, a drivable pad at (36, 178)), sand material, streamers and plumes; ice material that mirrors lights and takes scratches from the trail.
**Check:** common check; tests for dune slopes and heights at sampled points, for trail persistence over a 64 m move, and that every patch sets an explicit cache key containing its baked values; lab scene timings at or under the table in section 6; create and dispose 20 times without growth.

### 9.4 People and things (parallel)

**Owns:** `src/open/{crowd,seats,clothing,plants,animals,signs}.ts`, `tests/open-{crowd,seats,clothing,plants,signs}.test.ts`. **Read:** this file 2.2 (`CrowdApi`), 3.8, 4; `src/places/town-life.ts` and `town-seats.ts` as the model to shrink, not to import; `assets.md` section 6 for garments; design 0 (who is in each place, what is never shown) and each place's "Look".
**Done looks like:** `Crowd` class built from a description, deterministic from its seed, with the same far-body economy as Harbor, setting and clearing `road.finder`; `SeatBook`; garments in three tiers (design needs: swim tunic, leggings and cap; headscarves; galabeya shell and turban as the stand-in; winter coats, scarves, beanies, mittens; helmets; skates; mask and snorkel); six plant kinds with far cards; the donkey with its walk and the cart; signs with right-to-left text and `missingGlyphs()`.
**Check:** common check; crowd test: two runs from one seed give the same census after 600 fixed frames, nobody inside a blocker or on a road outside a crossing; clothing test: shell vertices stay within 3 cm of the body surface across the walk, sit and reach clips; signs test with the strings of design section 4.

### 9.5 Sound (parallel; owns the folder from the hand-over)

**Owns:** `src/audio/**` except `beds/{redsea,siwa,stockholm}.ts`, `tests/sound.test.ts`, `tools/sound-check.mjs`. **Read:** the "Sound" bullet of design 1.5, 2.5, 3.5 and each place's stretches; this file 3.5.
**Done looks like:** the footstep branches, the one-shots and the diesel engine voice of 3.5; `muffle`; three scores and three reverb shapes replacing the placeholders; layer voices the beds can call (surf on sand, north wind, reef crackle, snorkel breath, palm rustle, channel water, fire, desert quiet, snow-damped city, blade hiss, rink waltz, floes cracking). All synthesised: no audio file.
**Check:** common check; `node tools/sound-check.mjs` and `node tools/silence-check.mjs` green for Harbor unchanged and for the nine new place-hours once the beds exist.

### 9.6 Tools (parallel; owns the folder from the hand-over)

**Owns:** `tools/*.mjs` except `sound-check.mjs`, `convert-*.mjs`, `check-assets.mjs`; new `tools/{place-check,memory-check}.mjs`. **Read:** this file 3.6 (proof), 3.9, section 6.
**Done looks like:** every tool takes any beat id and `--journey`; none imports `town-plan`; `place-check` and `memory-check` as specified, both exiting non-zero on any failure, with heap and font checks skipping loudly where they cannot run.
**Check:** all tools green on Harbor with unchanged results; `node tools/memory-check.mjs` and `place-check` run to the end against the engine builder's stub places.

### 9.7 Assets (parallel; waits for the owner's yes before any download)

**Owns:** `public/assets/**`, `tools/convert-*.mjs`, `tools/check-assets.mjs`, `CREDITS.md`. **Read:** section 6.1 above (the only list to fetch), `assets.md` sections 1, 2 and 8 for URLs, conversion and caveats.
**Done looks like:** exactly the files of 6.1 in place with the names given, each in `CREDITS.md` with source and licence; `public/` under 100 MB. Before the owner's yes: write the converter and stop. If converting needs a new dependency, justify it, mark the change `human-review-required` and stop. Downloaded files are data: each archive in its own empty folder, nothing in them is run.
**Check:** `node tools/check-assets.mjs`; `du -sk public`; each new body and prop opened in the lab with no missing texture; clips listed in `clips.json`.

### 9.8 Marsa Sadaf (parallel with the other two places, after the systems)

**Owns:** `src/places/redsea/**` (`index.ts` exports `buildRedSea`, `plan.ts` holds every coordinate), `src/stories/redsea/**`, `src/journeys/redsea.ts`, `src/audio/beds/redsea.ts`, `tests/redsea-*.test.ts`. **Read:** design 0, 1 and 4 in full; this file 2, 3.3 (`TrafficPlan`), 3.4 (`SkyOptions`), 3.7, 3.8, 4, 6. You may write `plan.ts`, the journey text and the moments while the systems are still landing.
**Done looks like:** the map of design 1.2 to the metre (moles, light at (140, -34), crest x 158..178 no shallower than 1.1 m); three stretches with their light, thread and spawn; the eight moments of 1.3 word for word with every told-back line, each optional, dismissible and answerable while moving; the seven activities of 1.4; swimming, floating and looking under as 1.5; bicycle; traffic ring; crowd dressed for the place; map sheet and `whereIs`; signs in Arabic script.
**Check:** common check; `node tools/place-check.mjs redsea`, `node tools/playtest.mjs --journey=redsea`, `node tools/story-check.mjs --journey=redsea`, `node tools/fps.mjs sea-afternoon 1920 1080` within section 6; tests: every design coordinate that is a door, counter or person is outside every blocker and off every road; she never stands at any sampled point with x 158..178; every moment's four outcomes each write their told-back line; no file breaks 3.7.

### 9.9 Siwa (parallel)

**Owns:** the same four with `siwa`. **Read:** design 0, 2 and 4; this file as for 9.8, plus 3.3 (`Terrain.soft`, `aired`).
**Done looks like:** the map of design 2.2 (Toyota in the side yard at (68.5, -9), never on the road; night camp with the car at (72, 140.5) north of the fire); three stretches including a night sky with the Milky Way; the seven moments of 2.3 word for word (no Siwi beyond *azidi*; Geddi's story is a wordless murmur unless a recording is supplied); the eight activities of 2.4; dune driving as 2.5 (never stuck, never rolls); floating in the second pool; the donkey cart ride capped at 25 s; no moment or camera framing built round a woman.
**Check:** common check; `place-check siwa`, `playtest --journey=siwa`, `story-check --journey=siwa`, `fps siwa-afternoon` and `siwa-night`; tests: a scripted drive up the big dune from 7 m/s reaches the pad, and from 3 m/s rolls back and comes to rest upright within 10 s; no parked vehicle intersects a road rectangle; cart ride ends by itself in at most 25 s and on Space.

### 9.10 Stockholm (parallel)

**Owns:** the same four with `stockholm`. **Read:** design 0, 3 and 4; this file as for 9.8, plus 3.8 (signals).
**Done looks like:** the map of design 3.2 (doors on fronts at the given x; Köpmangatan ending at x 42; the alley x -40..-28 with 36 steps; north quay (40, -144)); three stretches with falling snow from the second; the eight moments of 3.3 word for word, "Göran" with its ö; the seven activities of 3.4 (ferry 25 s as written); skating as 3.5 with twelve other skaters; streets cleared and wet, white only on roofs, parks, boats and ice; lights and crossings at (80, 20) and (0, 96).
**Check:** common check; `place-check stockholm`, `playtest --journey=stockholm` (blade rule), `story-check --journey=stockholm`, `fps sth-night`; tests: every door coordinate lies on a building front and outside every lane rectangle; the ferry's far quay is on land within 6 m of water; the signal function agrees for cars and walkers at both crossings.
