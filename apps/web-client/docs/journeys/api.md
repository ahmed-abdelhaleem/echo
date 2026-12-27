# Journeys: what a place builder calls

One reference for everything shared between the open places. `architecture.md` says why; this says what to call. Every signature here is the code's own on 24 December 2026. A complete small place that uses every system below, and compiles and runs, is `src/open/example.ts` (`/?lab=example&kind=warm` or `&kind=cold`); the snippets in section 3 are taken from it.

Paths are under `apps/web-client/`.

## 1. Who owns what from here on

| Folder | Owner |
|---|---|
| `src/places/<id>/**`, `src/stories/<id>/**`, `src/journeys/<id>.ts`, `src/audio/beds/<id>.ts`, `tests/<id>-*.test.ts` for `redsea`, `siwa`, `stockholm` | that place's builder. Today each is a stub (`stubPlace`, an empty `stories` list, placeholder chapters). |
| `src/audio/**` except the three beds, `tools/sound-check.mjs` | Sound |
| `tools/**` except `sound-check.mjs`, `convert-*`, `check-assets.mjs` | Tools |
| `public/assets/**`, `CREDITS.md` | Assets (the files of architecture 6.1 are all in; `public/` is 86,280 kB of the 100 MB cap) |
| everything else | Engine. Ask; do not edit. |

## 2. Rules (checked by tests, not by review)

1. **No state in a module** in `src/open`, `src/motion`, `src/journeys`, `src/stories/shared`, `src/{places,stories}/{redsea,siwa,stockholm}`: no top-level `let`, no top-level `Map`, `Set`, array or object that is written to. State hangs on the build context or a class. `tests/open-no-module-state.test.ts`.
2. **No import of Harbor** from those folders: not `places/town*` (except `town-build` for types and `town-sky`, `town-sky-dome`, `town-sky-lamps`), not `harbor-open`, not `drive/harbor-graph`, not `stories/*` outside `stories/shared` and your own folder. `tests/open-imports.test.ts`; `tests/drive-imports.test.ts` keeps `src/drive` free of every place.
3. **Never change a material you were handed.** `kit.surface()` gives every caller the same object. Change shaders only through `patch(m, name, key, fn)`, where `key` names every value baked into the GLSL. `Kit.fingerprint()` and `tools/memory-check.mjs` catch a shared material changed in place.
4. **Everything you make is freed with the place.** What is in the scene is found by the sweep (geometries, materials, textures, batches, instanced meshes, skeletons, lights' shadow maps). Anything else goes into `own`: render targets, textures held only by a uniform, listeners, DOM nodes, anything you take **out** of the scene before the place goes. The module-wide things (`road`, `LAMPS`, `AIR`) have resets you call from your `dispose`.
5. **Build order must not depend on which file arrives first.** Harbor's does (a change in the order two bodies finished loading moved its crowd, see section 7). In a new place, draw every random number from `b.rand()` or a seed of your own, in code order, never in the order promises resolve.

## 3. A place, start to finish

```ts
export const buildSiwa: PlaceBuilder = async (c) => {
  const b = openBuild(c, PLAN);              // scene, fixed, world, lamps, glows, tints, ticks, own, rand()
  // … add things: scene.add(big sheets), b.fixed.add(small fixed pieces), b.world.box/post(blockers), b.lamps.push(lights)
  const above = sky(b, SKY);                 // after the lamps are listed
  const crowd = await Crowd.load({ cast: c.cast, scene: b.scene, camera: c.stage.camera }, CROWD);
  b.own.add(crowd);
  return openPlace(b, { crowd, begin, update, reset, motionFor, dispose: () => { above.dispose(); unloadLamps(); resetRoad(); } });
};
```

### 3.1 The plan and the build: `src/open/build.ts`

```ts
interface Stretch { spawn: Stand; view: { yaw: number; pitch: number }; opening: Place['opening']; exit: Pick<Hotspot, 'at' | 'stand' | 'prompt' | 'reach'> }
interface OpenPlan {
  id: PlaceId; area: Rect;
  ground(x, z): number; onRoad(x, z): boolean; surface(x, z): StepSurface;
  roads: readonly Road[]; parked: readonly (Stand & { id: string })[];
  tour: readonly (Stand & { id?: string; at?: boolean })[];   // views for bot-tour and place-check: where to stand
  map: MapSheet; playerName: CastName; playerBody?: CastName;
  stretches: Partial<Record<BeatId, Stretch>>;              // one per beat of the place
  look: Partial<Look>; far: number; seed: number; tile?: number;
}
type OpenBuild = TownBuild & { plan: OpenPlan; own: Disposables; rand(): number };
openBuild(c: PlaceContext, plan: OpenPlan): OpenBuild
interface OpenParts {
  crowd?: CrowdApi | null; hotspots?: Hotspot[]; actors?: Actor[]; vehicles?: Vehicle[]; onHorn?: Place['onHorn'];
  motionFor?(who: Actor): Motion | null;                      // asked every frame the player walks freely
  lists?(): { title: string; rows: string[] }[];              // extra journal lists ("Seen on the reef")
  muffle?(): number;                                          // 0..1, read every frame; the game muffles all sound by it
  seats?(): string[];                                         // ids of held seats, for the rebuild proof
  begin?(beat: Beat, stretch: Stretch): void;                 // also called once inside openPlace, before it returns
  update?(dt, now, camera: Vector3, focus: Vector3): void;    // before b.ticks; focus is the player
  reset?(): void;                                             // back to the start of the stretch
  dispose?(): void;                                           // runs first on unload; `own` is emptied after it
}
openPlace(c: OpenBuild, parts?: OpenParts): Promise<Place>    // tiles b.fixed, makes the player, returns a Place with `open`
```

`StepSurface` is `'wood' | 'wet' | 'tile' | 'stone' | 'grass' | 'gravel' | 'sand' | 'snow' | 'ice' | 'shallows' | 'salt'`. The stand-in table is gone: ask the kit for the real sets (`kit.surface('sand_03' | 'aerial_beach_01' | 'clay_block_wall' | 'mud_cracked_dry_03' | 'snow_01' | 'snow_02' | 'coral_ground_02' | 'palm_bark', options)`, `kit.model('plastic_monobloc_chair_01' | 'stone_fire_pit' | 'barrel_stove')`, `cast.person('galabeya')`). `knitted_fleece` has no colour map: use `kit.texture('knitted_fleece_normal', false)`.

`Place.open` (`src/places/place.ts`) is what the engine and the tools read: `ground`, `onRoad`, `roads`, `parked`, `map`, `crowd`, `tour`, `lists?`, `muffle?`, `seats?`, `settle?` and `dispose`. `settle?()` puts back to zero any counter that play lets run on between restarts, so two runs can be compared exactly; a place whose state all restarts in `reset`/`begin` needs none.

### 3.2 Freeing: `src/open/dispose.ts`, `src/open/patch.ts`

```ts
interface Disposables { add<T extends { dispose(): void }>(x: T): T; dispose(): void }
class Owned implements Disposables { size; items }           // a thing added after dispose is freed at once
undo(fn: () => void): { dispose(): void }                     // own.add(undo(() => removeEventListener(…)))
patch<M extends Material>(m: M, name: string, key: string | number, fn: (shader, renderer) => void): M   // a clone; `m` is untouched
```

The game calls `place.open.dispose()` (your `parts.dispose`, then `own.dispose()`), then sweeps the scene, then `kit.drop` and `cast.drop`. You never call `kit.for`, `owns` or `drop`: the `kit` and `cast` in your context are already your place's views.

### 3.3 Sky and lamps: `src/places/town-sky.ts`

```ts
interface SkyOptions<K extends string> {
  looks: Record<K, HourLook>; lamplight: Record<K, { on: number; wet: number }>; glow: Record<K, number>;
  slot: Record<K, Hour>;            // which closed hour each key stands for (glows, tints, sound)
  area: Rect; eye: [number, number, number]; shadowReach?: number
}
sky<K extends string>(c: TownBuild, o: SkyOptions<K>): Sky<K>   // { set(key), update(dt, now, camera, focus), dispose() }
```

In a new open place (a build that carries a `plan`) the sun's shadow is **fitted to the view**: one 2048 picture (1024 on "Fast") over a disc of ground in front of the camera, 0.8 x `shadowReach` in radius with the camera on its near edge, and across the light only as tall as that ground and what stands up to 32 m over it. It moves in whole texels both ways, changes height in 4 m steps, is sampled softer (`radius` 1.8) and its bias follows the texel. That is 32 MB against Harbor's 128 and no coarser; along a low sun it is finer. Harbor's square is as it was. `?shadows=old` (dev) gives a new place Harbor's square again, to compare.

Key it by beat id. `HourLook` (`town-sky-dome.ts`) has `milky?: number` (0..1, the Milky Way) and `sunDisc?: number` (degrees). Lamps are entries in `b.lamps` (`{ at: Vector3, color, power, reach, glow? }`); on its first `update` the sky gathers them and makes every material in the scene lamp-lit. Materials added to the scene later need `lampLitAll(object)` themselves. On unload: `above.dispose(); unloadLamps()`. Pale ground (snow, salt, sand) washes out lamp pools under Harbor's night fill: give your night look a lower `fill` (the snow lab used 0.4 of Harbor's).

### 3.4 Ground that keeps marks: `src/open/trail.ts`, `sand.ts`, `snow.ts`

```ts
new Trail(renderer: WebGLRenderer, own: Disposables, o?: { size?: number /*64 m*/; res?: number /*2048*/ })
trail.stamp(x, z, kind: 'foot' | 'wheel' | 'blade' | 'runner', yaw, strength = 1, length?)
trail.drag(key: string, x, z, kind, strength = 1)   // a line from where `key` was last; trail.lift(key) ends it
trail.watch(people: readonly Marker[], focus: Vector3, kind?)   // every frame: the first is the player, plus the nearest seven
trail.update(focus: Vector3)                                      // every frame

beach(o: BeachOptions): (x, z) => number;  MARSA_SADAF_BEACH
dunes(o: DuneOptions): DuneField;          SIWA_DUNES            // height, slope (degrees), frame, nearest, crests(area, step, above), wind
duneGeometry(field, area: Rect, step = 1): BufferGeometry;  groundGeometry(height, area, step = 1): BufferGeometry
new Sand(trail: Trail | null = null, wind: Point = { x: 1, z: 0 }, o?: { kit?: SandPhotos })   // kit: photographs over the shader (sand_03, aerial_beach_01); sand.ready settles when they are in
sand.material(o: { kind: 'beach' | 'dune'; tone?: number; prints?: number; wetLine?: number }, base?): MeshStandardMaterial
sand.uniforms.{uSandWind, uSandWet, uSandGlint}
new Streamers(c: { stage; own }, crests, o: { wind: Point; tone?; every?; seed? })   // .object, .update(now, strength = 1)
new Plumes(c: { stage; own }, o?: { tone? })   // .object, .wind, .emit(x, y, z, vx, vz, amount, dt), .update(dt)

new Snow(c: { stage; own; kit? }, trail: Trail | null = null)    // kit: lay the snow with photographs (snow_02, snow_01); snow.ready
snow.material(o?: { dirt?; prints? }): MeshStandardMaterial        // lying snow as a ground of its own
snow.lying(m, o?: { cover?; drift?; dirt?; prints?; joints? }): M   // a clone of `m` that snow lies on; snow.cover(m, v) changes it
snow.mask(scene, roots: readonly Object3D[], area: Rect, o?)        // once, after the scenery: nothing lies under eaves
snow.setQuality(stage.quality)                                      // every frame
capGeometry(o: CapOptions), capsGeometry(list: CapPlace[]), bankGeometry(points, o?), icicleGeometry(from, to, o?), icicleMaterial()
new SnowFall(c, snow: Snow | null, o?: FallOptions)   // .object, .wind, .amount (0..1), .update(now, camera)
new Breath(c)                                         // .object, .wind, .update(dt, now, camera, people: readonly Breather[])
iceMaterial(o?: { mirror?: WetGround | null; trail?: Trail | null; worn?; clear?; milky? }): MeshStandardMaterial
```

Siwa wants `new Trail(r, own, { size: 192 })` so tyre tracks last the drive. A motion's marks (section 3.8) have their own kinds; map them onto the trail's:

```ts
const kinds: Record<Parameters<Marks>[2], MarkKind> = { blade: 'blade', scrape: 'blade', fall: 'foot', sit: 'foot' };
const marks: Marks = (x, z, k, dir) => trail.stamp(x, z, kinds[k], dir);
```

### 3.5 Water and reef: `src/open/water.ts`, `reef.ts`

```ts
water(o: {
  mode: 'sea' | 'still' | 'flow'; level: number; depth(x, z): number; area: Rect; palette: WaterPalette;   // PALETTES.reef | salt | spring | winter | channel
  swell?: { height; length; toward: readonly [number, number] }; alwaysSwim?(x, z): boolean;
  own: Disposables; quality?: () => Quality; bed?: { material: MeshStandardMaterial; cell?: number };
  reach?; crust?; floes?: Floes; channels?: Channel[]
}): Water
interface Water {
  mode; level; group: Group; depthAt(x, z): number; surfaceY(x, z, t): number;
  medium(x, z, now?: Medium): 'ground' | 'wade' | 'swim';
  under<M extends Material>(m: M): M;         // everything seen through the water is drawn through this
  view: { under: boolean; below: number };    // the camera; feed `muffle`
  update(dt, now, camera: Vector3): void
}
reef(o: { water; bed(x, z); cover(x, z); area: Rect; heads; rock; clams; anemone: Point; ray: Point;
          turtle: (Point & { y })[] | null; seed; own; quality?; clear?; near? }): Reef
interface Reef { group; update(dt, now, camera: Object3D, swimmer: Vector3 | null, looking: boolean); wave(at: Vector3): number; seen(): ReefKind[]; census }
```

`Water` satisfies the motion's `Water` interface as it is. `reef.update` takes the camera object, not its position.

### 3.6 People: `src/open/crowd.ts`, `seats.ts`, `clothing.ts`, `animals.ts`

```ts
Crowd.load(c: { cast; scene; camera }, spec: CrowdSpec): Promise<Crowd>
interface CrowdSpec {
  network: { nodes: readonly Point[]; links: readonly { a: number; b: number; cross?: { axis: Axis; node?: string } }[] };
  pastimes: { kind: 'sit' | 'talk' | 'look' | 'phone' | 'window' | 'stall' | 'view'; x; z; yaw; seat?: string }[];
  bodies: (string | { body: string; child?: boolean; old?: boolean })[];
  count: Partial<Record<BeatId, number>>; seed: number;
  ground(x, z): number; onRoad(x, z): boolean; free?(x, z, r): boolean; resolve?(p, r): void; seats?: SeatBook;
  signal?(node, axis: Axis, now): Signal; dress?(person: Person, seed: number): void; honk?(): { x; z; at } | null;
  likes?; talks?;
  scatter?: { spots: readonly { x; z; r; weight? }[]; share? /*0.5*/ }   // first people of each stretch at named spots too
}
crowd.begin(beat: BeatId, player?: Vector3 | null); crowd.reset(player?); crowd.update(dt, now, camera: Vector3, player: Vector3 | null); crowd.dispose()
// and CrowdApi: peopleNear, keepClear, reserve, avoid, carsForPeople, census

benchSeats(b: { id; x; z; yaw }, ground, o?): SeatSpot[];  seatAt(id, x, z, yaw, kind, ground, height?): SeatSpot
new SeatBook(seats)   // all, get(id), reserve(id | group, on), take(id, who), leave(id, who), who(id), isFree(id), near(x, z, r, kind?), pose(id, ground, clip?)

new Wardrobe(kit: FabricSource | null, own: Disposables).dress(person: Person, outfit: Outfit): Promise<Dressed>
wardrobe.dressNow(person, outfit): Dressed          // the same at once (nothing is loaded): what a crowd's `dress` calls
interface Outfit { wear: readonly Garment[]; cut?: 'short' | 'long'; paint?: readonly Paint[]; colour?: Partial<Record<Garment, ColorRepresentation>>; trim?: … }
interface Paint { part?: 'body' | 'head'; on?: readonly Zone[]; to: ColorRepresentation; skin?: boolean; only?: 'white' | 'not-white'; contrast? /*0.9*/ }
// src/open/clothing-outfits.ts: ready-made people
outfit(name): Look                                   // { body, wear, colour, paint, child?, old? } for every named person; throws listing OUTFITS
crowd(place: 'redsea' | 'siwa' | 'stockholm', seed, count = 8): Look[]
crowdBodies(place, seed, count): CrowdSpec['bodies'];  dresser(wardrobe, looks): (person) => void   // for CrowdSpec.dress
type Garment = 'galabeya' | 'turban' | 'cap' | 'headscarf' | 'swim-tunic' | 'leggings' | 'swim-cap' | 'coat' | 'puffer' | 'scarf' | 'beanie' | 'bobble-beanie' | 'mittens' | 'helmet' | 'skates' | 'mask' | 'apron'
interface Dressed { pieces; lift: number; covered; remove(): void }    // pass `lift` to IceBody as `blade` when wearing skates
repaint(person, part: 'body' | 'head', pick, to, own): MeshStandardMaterial | null;  whiteCloth(r, g, b): number

loadDonkey(base = 'assets/people/'): Promise<DonkeyModel>
new Donkey(model, o?: { seed? })   // .object, .ground, .position, .yaw, .lookTarget, .onStep, .place(x, z, yaw), .update(dt), .hear(x, z)
new Cart(look = KARETTA)           // .object, .ground, .hitchTo(donkey), .update(dt), .seat('driver' | 'passenger', clip?): Seat
```

`cut` makes a coat short (mid thigh) or a puffer long (a parka); `paint` repaints what the body already wears, which costs nothing to draw. A sleeve's dye never runs onto a hand: the skin of anything that moves with the hand's bones is left as it is unless `on` names `'hand'`. `apron` is a bib and a skirt across the front, on a neck loop and waist ties; over a robe or a coat it moves exactly as that does. Named people include `abubakr` (Hagg Idris's neighbour: brown galabeya, white cap), `saleh` (the salt works' foreman), `floater` (bathing clothes: a teal swim tunic over dark leggings, for anyone floating in a pool; never jeans) and `friend` (pale top, light trousers), `seif` (a boy, `child_b`), `sobhy` (the baker: pale robe, white cap, white apron) and `hamdi` or `juice-seller` (shirt sleeves, a red apron); `town_a`, modelled in rubber gloves and sea boots, has them painted as hands and dark shoes in every crowd and as `fathy`. Use `bodies: crowdBodies(place, seed, n)` with `dress: dresser(wardrobe, crowd(place, seed, n))` from the same place, seed and count.

`scatter`: without it every stretch starts its crowd round the player, so a square 80 m off fills only as she walks there. With it, `share` of the stretch's count starts on paths inside the spots (by `weight`), wherever the player is; someone begun at a spot finds pastimes and walks there and is not swapped away while within `r + 15` m of it. Leave it out and nothing changes (Harbor does).

A walking network that falls apart is said out loud: when the largest connected part keeps under 80 percent of the nodes asked for (`NETWORK_KEPT`), the crowd warns on the console while it is built (dev builds), with how many nodes are blocked and where the dropped parts are. `Crowd.network(spec, told)` fills a `NetworkLoss` for a test of your own.

The crowd sets `road.finder` for the cars and clears it on `dispose`; it hears the road's horn unless you give `honk`. Register it: `own.add(crowd)`. A body can be dressed at any time, standing or walking. The caller moves the donkey (`position.x/z`, `yaw`) and it finds its own feet; register `own.add(model)`, `own.add(donkey)`, `own.add(cart)`.

### 3.7 Plants and signs: `src/open/plants.ts`, `signs.ts`

```ts
grove(spots: readonly { kind: PlantKind; x; y; z; scale?; yaw?; seed? }[], own, o?: { near? /*55*/; band? /*6*/; shadows?; variants? /*3*/ }): Grove
// PlantKind: 'date-palm' | 'doum-palm' | 'washingtonia' | 'olive' | 'birch' | 'lime' | 'snow-pine'.  grove.object; grove.update(eye: Vector3) every frame
plantTrunk(kind, scale = 1): number    // blocker radius for b.world.post

signAtlas(place: 'redsea' | 'siwa' | 'stockholm' | readonly SignSpec[], own): SignAtlas
// atlas.board(id, { posts? }): Group (face toward -z), atlas.layout.signs[i].spec, atlas.missingGlyphs(): string[]
```

### 3.8 Other ways of getting about: `src/motion/`

```ts
new WaterBody(who: { person; walker }, water: Water, o?: { clock?: () => number; buoyant?: boolean })
  // .update(dt): Motion | null every frame; .release(); .swim (SwimMotion: lookUnder(on), listen(fn), easy); .motion; .canStand(x, z)
  // swim.easy = true: head out of the water while swimming, to talk with someone alongside
  // swim.drift(dx, dz): a current, metres a second in world space; it carries her whatever she does, until drift(0, 0)
  // buoyant: over standing depth (canStand at the pelvis) she rolls up off her back in about SWIM.rise (1.1 s) and stands; no bank-of workaround needed
new IceBody(who, ice: { onIce(x, z); height?; boards: { resolve(p, r) }; someoneAt?; onMat? }, o?: { blade?: number; marks?: Marks })
  // .update(dt): SkateMotion | null every frame; .release(); skate.spot: where she is on the ice (between the feet; the hips sway about it)
new GroundSit(person, ground, marks?)   // .sit('cross' | 'legs-out' | 'lie-back', yaw?), .stand(), .update(dt), .release(), .busy, .state
```

Call `update(dt)` in the place's own `update`, keep what it returns, and hand that back from `motionFor`. Release all of them in `reset`. `b.world` (a `CollisionWorld`) fits `boards`. While a motion is on, the game offers only the answers to people (no hotspots, no vehicles) and suits the camera to `motion.camera`. Sound: `swim.listen((event, strength) => …)` gives `'stroke' | 'kick' | 'breath' | 'roll'`, the skate `'push' | 'scrape' | 'fall' | 'up'`. **The game hears them itself**: any motion handed back from `motionFor` that has `listen` is connected to `sound.play` at the body while it is on (`src/play/hearing.ts`, `hearMotion` underneath). Do not also call `hearMotion` for it, or every stroke plays twice.

Donkeys and carts are heard through the build: `b.hearing.donkey(donkey)` plays `'hoof'` on each firm step (`onStep` strength 0.35 and up; it chains any `onStep` already set), `b.hearing.cart(cart)` creaks every metre and a half of ground the cart covers. Both return an undo; the build resets and frees them with the place.

The camera can circle a floating body: `motion.camera` may carry `yaw?: () => number | null` and `yawRate?` (both in `Motion['camera']`, `src/places/place.ts`; `Suit` in `src/play/camera.ts` is the same type). When it gives a heading and the player has left the camera alone for 0.6 s, the camera eases round to it at `yawRate` (default 1.2 per second); `null` leaves the camera where the player put it.

### 3.8a Fire, the water line on bodies, the camera in tight places

```ts
new Fire(own: Disposables, o?: { height? /*0.95*/; width? /*0.8*/; sparks? /*26*/; wind?: { x; z }; seed? })   // src/open/fire.ts
// .object (put it at the foot of the flames), .update(now, lit: number | boolean = 1): number   (0..1, flickering: the lamp's power)
fireGlow(now, seed = 1): number          // the same flicker without a fire, 0.72..1
water.body(root: Object3D): () => void   // the water line on a body and its clothes; gives back the undo
```

- **Fire**: soft layered flames (red edge, orange body, yellow heart) on sheets turned to the camera, and sparks as short streaks along their own flight; three draws, nothing kept between frames, so the same clock gives the same fire. Wood, stones and the lamp stay the place's own: `lamp.power = base * fire.update(now, lit)`. Look at it: `/?lab=fire&hour=night|day`. It is meant to replace the camp fire's cone of tapered spheres in `places/siwa/props.ts` (`camp`) and to put flames on Stockholm's fire barrels (`rink.ts`, `market.ts`), which today have only a glowing lid (a barrel: `{ height: 0.5, width: 0.42, sparks: 12 }` at the rim).
- **Water line**: `WaterBody` calls `water.body` for whoever it moves, from the first step into the water until three seconds after the last. From the surface down the legs and the cloth take the water's colour (the same look through the water as the bed has) and waver by a centimetre or so; a hand's width above it they are wet and a shade darker. For anybody else who stands or floats in water (bathers, somebody in a spring) call `own.add(undo(water.body(person.object)))` once: above the surface nothing changes, so it can stay on. Opaque standard materials only; the body's own materials are never touched (copies through `patch`, one per material, freed with the water).
- **Camera** (`place.open.tight`, set by `openPlace`; Harbor has none and keeps its rig): squeezed by a wall, or with the ground or a rim between the lens and her head, the camera comes up and looks over her shoulder instead of being pushed in to her head (it tries her own pitch and then steeper ones, up to 1.38 rad, and takes the first that keeps 82% of the boom free); it takes the left shoulder where a wall takes the right; it eases back down at 1.3 a second after 0.45 s of room; and after an authored view (`setFraming(null)`, a hand-work view, a glance) it comes round behind her unless she moves the view herself. Only blockers made with `camera: true` stop it, as before: a lane wall or a counter without it is seen through. The sight line also keeps up to 0.7 m over `open.ground`, which is what lifts it over a kerb, a pool's rim or a parapet that the ground does not know.

### 3.9 Roads: `src/drive/`

```ts
graphFrom(spec: GraphSpec): Graph     // nodes { id, x, z, lights }, edges { id, a, b, points, top, minor?, limit? }, ring?, signal?
traffic(c: TownBuild, plan: TrafficPlan): Promise<Traffic>   // { begin(beat: Beat), update(dt, now, camera), reset() }
interface TrafficPlan { graph; parked: readonly (Stand & { id; kind?; colour? })[]; ground; byBeat: Partial<Record<BeatId, { cars; ring; seed; lights }>>;
  kinds: readonly string[]; colours: readonly number[]; make?(kind, look: CarLook): CarModel | null; top?; crowd: Pick<CrowdApi, 'carsForPeople'> | null; player: string }
playerCar(c, start: Stand, o: DriveGround & { id; name; colour; kind: CarKind; watch: WatchPlan | null; terrain?: Terrain;
  diesel?: boolean /*cruiser, microbus*/; sandCamera?: 'soft' | 'always' | 'never'; jolts?: boolean /*on soft terrain*/; plates?: 'harbor' | 'egypt' }): Promise<Vehicle>
carModel(colour, seed, o?: { simple?; kind?: CarKind; plate?: number | null; plates?: 'harbor' | 'egypt'; far? }): CarModel
vehicle.ride?(): RideState   // { diesel; slip 0..1; rough 0..1; soft 0..1; pitch (radians, nose up +); sand: boolean }
bicycle(c, start: Stand, o: DriveGround & { id; name }): Promise<Vehicle>
interface DriveGround { ground; onRoad; surface; shore?(x, z): number; pier?: readonly Rect[] }
terrainOf(o: DriveGround): Terrain    // add soft?(x, z): 0..1 and aired?: () => boolean for sand
```

`player` is the cast name of the player's body (`plan.playerBody ?? plan.playerName`). `CarKind` has `'cruiser'` (pick-up), `'microbus'` and `'tuktuk'` (an auto-rickshaw: an apron and a lamp boss over a mudguarded front wheel, a raked screen, a canvas hood closed at the rear quarters, a tub with a bench; seat and handlebar on the middle line; 2.7 x 1.3 m); and `'bus'` (a 12 m city bus, flat upright front, seven panes a side, in the colour given: red, or blue for trunk lines; traffic only, no inside). Plates: `plates: 'egypt'` (on `carModel` and `playerCar`) gives an Egyptian private plate (white, a pale blue band with EGYPT and مصر, Arabic numerals left of a line and letters right of it), drawn for that car from `plate` or the seed; left out, Harbor's sheet, whose plate 0 is Noor's HR58 NOR, so give the Siwa Toyota `plates: 'egypt'`. Or pass `plate: null` to `carModel` and hang your own plate. A place with no `traffic()` sets `road.lights` and `road.now` itself. On unload: `resetRoad()`.

**Vehicles never push or carry anybody.** The traffic finds the player's body by `plan.player` and, where a crowd or a story wears the same body, by `userData.player`, which `openPlace` sets (before 24 December it took the first body of that name: in Siwa and Stockholm that was somebody in the crowd, the cars never saw the player on foot, and a tuk-tuk's blocker carried her along at its own speed). Besides braking for whoever is in its way, no step of a car may bring its body nearer than `BODY_ROOM` (0.46 m) to the middle of somebody on foot: it stops dead and waits, and after `HOOT.after` (2.5 s) held up it sounds its horn (`SimCar.hoots`; heard through `b.hearing`, so Harbor's cars sound none), again every `HOOT.again` (7 s). The parked bicycle's blocker is 0.34 m wide (`BIKE_BLOCKER`), so whoever gets off stands clear of it.

What the engine sounds like follows `vehicle.ride()`: the game passes `diesel`, `slip` (wheels spinning or sliding in sand) and `rough` (jolts over dunes and rough ground) to `sound.engine` every frame. On a road all three are zero and the engine is Harbor's. `sandCamera` (by default wherever the ground is soft) lowers and widens the chase camera, keeps the horizon level, and lets it tip down a slip face a little behind the car; Harbor's roads never switch it on. Up a face steeper than six degrees it also pulls back (4 m more at 26 degrees) and looks from higher, so the whole car sits low in the picture and the crest stays in it. In dev builds a car has `moveTo(x, z, yaw)`, as the bicycle has. Measured on full softness: about 11 m/s on the flat; a 32 degree face 2.5 m high is cleared from 7 m/s and not from 3 m/s (she rolls back and rests upright); 12 degrees is climbed from standstill.

### 3.10 Map, stories, pictures

```ts
sheetFrom(d: SheetData): MapSheet     // src/ui/map-sheet.ts: name, area, title, washes, roads, labels, where { roads, areas, nowhere }
// src/stories/shared/: kit.ts (someone, crowdGivesWay, solid, hideFar, quiet, walk, aside, Gaze, Props …), camera.ts, ball.ts, body.ts, keys.ts
cameraActivity(c: StoryContext, o: { spots: PictureSpot[]; ground; keys: Keys; keep(url: string): void; moment }): Moment
ballActivity(c: StoryContext, o: { area: Rect; goal: Goal | null; ponds; home; ground; moment }): Moment
```

A story's context has `keep(url)`: it puts a picture in the album of the journey being played, which the ending and the title card show. Pass `keep: c.keep` to `cameraActivity`. A moment with anything outside the scene (DOM, listeners) frees it in `Moment.dispose`. New chapters have no `choice` (the game throws if one is answered).

- `Moment.forCheck?()`: for `tools/story-check.mjs` only, never called in play. Make ready what a player would have done first (put the skates on before a practice on the ice). A place may instead give `open.forCheck(id)`. It may give back a spot `{ x, z, yaw? }`: the check then stands the player there (on the ice, not on the mats beside it). The check does not call skating or swimming "left seated".
- `Moment.carriedOff?: string[]`: item ids that leave with somebody on purpose when the moment ends (a box of dates sold, the friend's coffee); `story-check` does not flag them as not given back, whoever holds them.
- A story's context has `own?: Disposables` in the open places (the place's own list, freed with it); Harbor's stories get none.
- `s.objective(text | null)`: a moment changes the objective line at the top and in the journal ("Close the sluice before the ditch runs over."); it stays after the moment has ended, until another call, `null` (the chapter's own line again) or the next stretch. It is not saved: after a reload the chapter's own line shows until the moment says it again.
- `s.prompt({ …, bias? })`: how many metres nearer than it is the prompt counts when several are in reach (default 0.5; doors, seats and counters count 0, the way on 0.7). Something always at hand should pass a negative bias: then doors and counters win E, and the hint "E to do what is shown at the bottom" is not shown for it. `cameraActivity` does so itself in the open places ("Take a picture", `PHONE_BIAS` -0.3; `CameraOptions.bias` says otherwise; Harbor keeps its own).
- In the open places the way on is not offered while the player carries something that a drop within its reach accepts: E puts it down.
- `findPath` searches 14 m round the two ends as before, then (only when no way was found) 48 m, then the whole area: long detours round a dune or a quay are found, and every walk found before is unchanged.
- The camera lens keeps 0.4 m over the place's own ground (`open.ground`; 0.2 m over steps, told by a jump in the ground's profile), set by the game as a place is entered (`CameraRig.ground`); Harbor keeps its 18 cm floor.
- In the open places bodies and their garments are frustum culled with bounds that follow the pelvis (`src/character/bounds.ts`, `BODY_REACH` 1.45 m), so people behind the camera cost nothing; Harbor's are never culled, as before.
- One-shots `chew` (a donkey at its fodder, about 3 s) and `murmur` (somebody telling a story without words, low, about 3 s) are in `audio/effects.ts`.
- The Milky Way (`milky` in an `HourLook`) is a soft band slanting up from the south-east: a faint glow under star clouds of fine grain, a warm core, soft dust lanes along its middle, and with it the whole sky fills with stars of every brightness. The band's place is the dome's own (not per place).
- An activity (`repeat`) the player joined and walked away from is put back, ready to be begun again; a story moment walked away from is over, as before.
- `Handling` (hands): `reset` or `detach` during a reach, a pick-up, a putting down or a handing over stops it at once; the running step rejects with `Cancelled`, which the director swallows. Nothing moves the item after that, so a story's reset may place it freely. `letGo` is not cancelled (drawing an empty hand back is harmless).
- `hands.item` is set when a reach **begins** (a pick-up, or `receive` from someone's hand), so the hand can be aimed; the object is in the hand only from contact. Anything that runs beside a hand-over (an `update`, a `time.until`) asks `hands.held` (the object, or null until the fingers have closed) or waits for `hands.contact()` (settles at the next contact, rejects with `Cancelled` if the reach is dropped). With `item` a sip or a bite starts a second early, and a `moveTo` begun then drags the object out of the giver's hand as the fingers close.
- The journal's hint names the place's own chart ("the map of Siwa", from `map.name`), and the car hint is not shown while "Get in" is withheld (something carried, on the ice or in the water, somebody waiting for an answer: `Game.carOffered`).
- The hint about getting into a car is shown only beside a car (`kind` left out or `'car'`): never beside a bicycle, a sled or a boat (`hintCar`, `src/ui/hints.ts`).
- `person.place(x, z, yaw)` more than `RISE_REACH` (1.8 m) from where a seated body is drops the seat at once: a body sent home in a reset no longer glides there from its chair with the hips pinned to it. Within reach (out of a car) she still rises smoothly. A body never steps back in time: `person.update(dt)` with a negative or missing `dt` is a step of none (a lab's first frame once came 0.5 s before the clock it was measured against, and one backward step threw every hip in a line-up metres from its feet; `frameStep` in `open/lab.ts` now takes nothing on the first frame).

## 4. Every frame, in `update(dt, now, camera, focus)`

`motion = swims?.update(dt) ?? skates?.update(dt) ?? null` · `above.update(dt, now, camera, focus)` · `crowd.update(dt, now, camera, focus)` · `cars.update(dt, now, camera)` · `trail.watch([...]); trail.update(focus)` · `trees.update(camera)` · `sea.update(dt, now, camera)` · `reef.update(dt, now, stage.camera, swimmer, sea.view.under)` · `snow.setQuality(stage.quality)` · `fall.update(now, camera)` · `breath.update(dt, now, camera, people)` · `donkey.update(dt); cart.update(dt)` · `streamers.update(now)`, `plumes.update(dt)`.

In `begin(beat, stretch)`: `above.set(beat.id)`, `crowd.begin(beat.id, spawn)`, `cars.begin(beat)`. In `reset`: release motions, `crowd.reset(player)`, `cars.reset()`. In `dispose`: `above.dispose(); unloadLamps(); resetRoad()`.

## 5. Tools (each through the dev server on :5180; all exit 1 on failure except bot-tour)

| Tool | Use |
|---|---|
| `node tools/place-check.mjs <journey> [--no-build]` | Load time, frame, draw calls and triangles at the spawn and every tour view of every stretch; reachability; nobody in a blocker or on a road; map coverage; signs; and, on a production build made in memory, every chunk of the place's own code within 250 kB gzip with no Harbor builder module in it. |
| `node tools/place-chunks.mjs [place...]` | Only the code check, with each chunk's size (about 10 s). |
| `node tools/playtest.mjs --journey=<id>` | Walks each stretch from spawn to the way on by the keys, restarts, skips, reaches the ending, with the per-frame body checks; blade and water rules while she skates or swims. |
| `node tools/memory-check.mjs [--only=siwa] [--route=each\|round] [--settle=180]` | Harbor built twice in one page is the same town to the millimetre; three trips Harbor, each place, Harbor (or one ring) leave Harbor's counts within 2% after every return, each place within 2% of its own first visit, shared materials unchanged, heap within 15 MB; textures under 420 MB a place. Every count is taken after the same settle (the opening skipped, then 180 frames drawn), the count at 20 frames printed beside it, and a place may hold no more than on the visit before it. `--only=<one>` keeps a run near a minute. |
| `node tools/story-check.mjs --journey=<id> [--pictures]` | Meets every optional moment five ways. `--pictures` films each one at its start, first reply and end (`<id>-start/-reply/-end.jpg`). Story people holding their own things, and staff standing still behind a counter, are not failed. |
| `node tools/review-play.mjs [session]` | Reads a recorded play; landmarks are Harbor's spots and each open place's tour views. |
| `node tools/bot-tour.mjs --journey=<id> [--against <dir>]` | Pictures and timings at the place's tour views, to compare two builds. |
| `node tools/fps.mjs <beat>` or `--lab=<name>` | Frame time at the three qualities. |
| `/?lab=<name>` | `example`, `place` (walk about in any place: `&id=siwa&beat=siwa-night`), `unload`, and one per system. |

Dev address switches: `?lean=0` gives a new place its pictures at the shipped sizes, `?shadows=old` Harbor's shadow square (to compare pictures; never for a measurement).

Dev page hooks: `Echo.settle(frames, dt)`, `Echo.memory()`, `Echo.fingerprint()`, `game`, `JOURNEYS`, `stepGame(frames, dt, draw)`.

## 6. Measured costs (M-series Mac, 1920 x 1080, "Best", median frame with the GPU finished)

| What | Measured | Budget (architecture 6) |
|---|---|---|
| Sea | 0.2 to 0.3 ms | 0.7 |
| Reef (about 580 k triangles with shadows) | 0.0 to 0.2 ms | 0.4 |
| Dunes | 0.4 ms | 0.4 |
| Beach sand and trail together | 0.4 ms | 0.45 |
| Lying snow, lane at `late` (camera sees part of it) | about 0.1 ms | 0.8 + 0.25 |
| Ice rink with its mirror pass | 0.5 ms | none set; Stockholm's spare is 0.35 |
| Trail map, CPU | at most 0.1 ms | inside 0.25 |
| Crowd update, 20 people | 0.5 to 0.6 ms | inside 1.0 for all logic |
| Donkey and cart | 58 draw calls, 34.8 k triangles | people budget |
| Oasis of 458 trees (125 whole) | 4.3 ms, 67 draw calls, 3.0 M triangles with shadows | over the 2.5 M limit: use `near` about 40 |
| Stub place, any stretch | 2.8 to 3.2 ms, 32 draw calls; loads in 0.7 to 1.4 s | 12.0 ms, 900 calls, 8 s |
| Harbor built again in the same page | 4.7 to 4.9 s | 8 s |
| Harbor, counts | 718 geometries, 451 textures first load; 718 and 443 after each of three round trips | within 2% |
| JS heap over three round trips | +0.3 MB | 15 MB |
| Textures, estimated from sizes | stubs 100 to 117 MB; **Harbor about 950 MB**; Red Sea 389 MB, Siwa 292 MB, Stockholm 310 MB (first stretch, 24 Dec, after the lean views and the fitted shadow; before them 1121, 803 and 941) | 420 MB (see 7) |
| Each place, Harbor and back, three trips | Siwa 796 geometries / 292 textures every visit; Red Sea 748 then 753; Stockholm 1422 / 409; Harbor back to 718 every time; heap +0.1 to +11.7 MB | within 2%, 15 MB |
| Place code, gzip (24 Dec) | Red Sea 78 kB in 3 chunks (largest 50); Siwa 66 kB (largest 29); Stockholm 78 kB (largest 40); no Harbor module | 250 kB a chunk |

## 7. Known problems a place builder will meet

- **Harbor is over the 420 MB texture figure** by the estimate (about 950 MB: some 270 uncompressed pictures, most 1024 x 1024 with mipmaps, and two 4096 shadow pictures). It was so before the journeys and is untouched. **The three new places are under it**: 389, 292 and 310 MB. They are built through *lean views* of the caches (`Game.build`, `LEAN`): every body but the player's has its colour pictures at 512 and its normal maps at 256 (`cast.person(name)`; the player's, `cast.person(name, { full: true })`, keeps its colour at 1024 and has its normal maps at 512); a surface keeps its colour and has its normal map and its occlusion-and-roughness picture at 512; a prop's pictures are halved; and the shadow is one fitted 2048 picture (3.3). A lean picture is its own cache entry, so Harbor never meets one. Repainted bodies come out at the size of the picture they were painted from. What is left of the Red Sea's 389 MB: about 70 MB of repainted crowd bodies (49 pictures, one per colourway: a tint in the shader over one mask per body would remove them), 150 MB of the place's own thirteen surfaces, 42 MB of the picture itself. Its other stretches add the player's second outfit (two pictures at 1024, 11 MB). `memory-check` fails a new place above 420 MB and only requires Harbor not to grow; `--strict-harbor` applies the figure to Harbor too. Seen side by side at the tour views (`?lean=0&shadows=old` against none): no difference at the size the game is played at; at twice life size a jacket's seams three metres from the camera are a little softer.
- **Harbor's build is sensitive to the order files arrive in.** Adding one promise step to how a body is cached moved 55 of the tour's 61 pictures (people in other places, the same town). Do not change `Company.person` or `Kit` timing without running `bot-tour --against`.
- **Stockholm, blue hour, bridge-north** (24 Dec, a busy machine: 12.5 to 13.5 ms): with nothing drawn but the sky and the picture's passes 6.4 ms; the people (321 skinned meshes with their clothes, 169 draws) 2.0 ms; everything named `sth …` (the merged town, 352 meshes, 0.44 M triangles) 0.4 ms; ambient occlusion 0.7 ms; drawing the shadow picture every other frame saved nothing measurable. The time is in the people, not in the town's tiles or the shadow pass.
- **Skating's first seconds**: the arms are out only for about 5 s (`SKATE.greenArms`), low and bent with the hands near hip height, catching at the air; the stepping and the eyes on her feet go in 9 s (`SKATE.green`); the lower top speed stays for the minute of design 3.5.
- **Skating reads as a crouched walk from the side**, tops out at 3.0 m/s against the designed 3.8, and its turning, unsure and falling modes were filmed little or not at all.
- **Far cards**: the snow pine's is blocky and wider than the tree; the bare lime's is denser than the tree up close. The Washingtonia's crown is small.
- **Clothing**: coats and puffers poke through in places (coat on `volunteer` up to 58 to 78 mm, puffer on `child_a` 30 to 40 mm); the galabeya shows grey at the neckline.
- **Sound**: swimming and skating are heard (the game connects them); donkeys and carts are heard once a place registers them with `b.hearing`.
- **Dune crests** are not knife-sharp from every angle; streamers were not clearly seen; the beach's wet line is faint.
- **Reef at night**: caustics stay visible by moonlight. From 13 m along the drop-off the wall looks bare.
