# Coupling inventory: Harbor is the only open place

Scope: src/ and tools/ (tests/ noted only where they pin Harbor data). Read-only audit. Class: (a) shared engine that must work for any open place, (b) Harbor content that can stay.

## 1. Imports of town-plan, drive/road-state, drive/lanes, ui/map, ui/tell, audio/outdoor

| File | Line | Imported / used | Class | Note |
|---|---|---|---|---|
| src/drive/car.ts | 7 | groundAt, onRoad, PIER, PIER_HEAD, shoreDistance, surfaceAt | a | Car physics hard-wired to Harbor geometry |
| src/drive/car.ts | 12 | peopleAround, road (road-state) | a | |
| src/drive/bicycle.ts | 8, 13 | groundAt; peopleAround, road | a | |
| src/drive/bike-ground.ts | 1 | surfaceAt | a | |
| src/drive/traffic.ts | 5, 8 | groundAt, PARKED; peopleAround, restOnGround, road | a | PARKED is Harbor data |
| src/drive/traffic-sim.ts | 2 | at, buildGraph, LANE, limitAt, project (lanes) | a | Graph built from ROADS |
| src/drive/lanes.ts | 1 | centreLine, JUNCTIONS, ROADS | a | Lane graph built from Harbor ROADS/JUNCTIONS |
| src/drive/road-watch.ts | 2 | JUNCTIONS | a | |
| src/drive/road-state.ts | 4 | groundAt | a | Shared `road` object, see section 3 |
| src/ui/map.ts | 1 | BLOCKS, PIER, PIER_HEAD, ROADS, SHORE, SPOTS, centreLine, landHeight, nearestOnRoad, shoreDistance | b | Whole map is Harbor; line 11 MAP_AREA, 34 PLACE_NAMES, 38 LANDMARKS are Harbor labels |
| src/ui/tell.ts | 1 | ROADS, nearestOnRoad | a | Street-name callouts; function is generic, data is Harbor |
| src/ui/hud.ts | 8 | TownMap, heading, whereIs (map) | a | Imports Harbor map |
| src/ui/hud.ts | 9 | StreetWatch, listed, roadNotes, tellBack (tell) | a | |
| src/ui/hud.ts | 537 | `s.place.id === 'town'` gates street names while driving | a | Hard-coded id |
| src/ui/hud.ts | 569 | `j.place === 'town' ? whereIs(...)` | a | Hard-coded id |
| src/ui/hud.ts | 602 | `const town = j.place === 'town'` | a | Journal map shown only for town |
| src/ui/hud.ts | 615-616 | BEATS.findIndex / title of next beat | a | Next-part title |
| src/ui/hud.ts | 649 | `this.view?.place === 'town'` redraws map | a | Hard-coded id |
| src/audio/outdoor.ts | 2 | SHORE, SPOTS | a | Sea/fountain/gull beds; `town(l, hour)` at line 82 is Harbor bed |
| src/audio/ambience.ts | 5 | murmur, passing, town (outdoor), Bed type | a | Imports Harbor bed |
| src/audio/mixer.ts | 8 | type Bed (outdoor) | a | |
| src/audio/music.ts | 41 | `place === 'town' ? BY_HOUR[hour] : 1` | a | Only town gets hour scaling |
| src/places/town-life.ts | 10 | road (road-state) | b | Town-only life module |
| src/places/town-land-harbour.ts | 9 | DECK, KERB, PIER, PIER_HEAD | b | |
| src/places/town-life.ts | 12 | groundAt, SPOTS | b | |
| src/places/town-buildings-apartments.ts | 6 | BLOCKS, groundAt, PLANTERS, SPOTS | b | |
| src/places/town.ts | 15 | groundAt, PARKED, PIER, PIER_HEAD, shoreDistance, SPOTS, surfaceAt, TOWN | b | Builder for Harbor |
| src/places/town-buildings-house.ts | 4 | groundAt, Rect | b | |
| src/places/town-land-coast.ts | 11 | centreLine, groundAt, landHeight, ROADS, SHORE, shoreDistance, SPOTS, TOWN | b | |
| src/places/town-land-roads.ts | 4 | BLOCKS, centreLine, CROSSINGS, groundAt, JUNCTIONS, KERB, landHeight, ROADS, Point, Rect, Road | b | |
| src/places/town-buildings-bulbs.ts | 5 | groundAt | b | |
| src/places/town-sky.ts | 9 | TOWN | b | |
| src/places/town-life-outskirts.ts | 7 | groundAt, PIER | b | |
| src/places/town-land-edges.ts | 10 | centreLine, EXIT_TRACK, nearestOnRoad, ROADS, shoreDistance, SPOTS, TOWN, Point | b | |
| src/places/town-buildings-terraces.ts | 5 | BLOCKS, Rect | b | |
| src/places/town-land-park.ts | 8 | BLOCKS, KERB, landHeight, Point | b | |
| src/places/town-life-birds.ts | 5 | BLOCKS, groundAt | b | |
| src/places/town-land.ts | 13 | BLOCKS, COURTYARD_LAWN, groundAt, KERB, landHeight, TOWN | b | |
| src/places/town-market.ts | 9 | BLOCKS, groundAt, PLANTERS, SPOTS | b | |
| src/places/town-buildings-street.ts | 9 | groundAt, JUNCTIONS, SPOTS | b | |
| src/places/town-buildings-props.ts | 6 | BLOCKS, groundAt | b | |
| src/places/town-life-paths.ts | 2 | BLOCKS, CROSSINGS, JUNCTIONS, ROADS, SPOTS, onRoad, Point | b | |
| src/places/town-land-wear.ts | 6 | centreLine, CROSSINGS, JUNCTIONS, landHeight, ROADS, TOWN, Point, Road | b | |
| src/places/town-land-ground.ts | 2 | BLOCKS, centreLine, EXIT_TRACK, landHeight, PIER, PIER_HEAD, ROADS, shoreDistance, SPOTS, TOWN, Rect | b | |
| src/places/town-land-sea.ts | 8 | shoreDistance | b | SHORE_MAP line 11 is Harbor sea |
| src/places/town-seats.ts | 1 | groundAt | b | |
| src/places/town-buildings-fountain.ts | 7 | SPOTS | b | |
| src/places/town-land-streets.ts | 10 | BLOCKS, CROSSINGS, EXIT_TRACK, groundAt, JUNCTIONS, KERB, landHeight, PIER, PLANTERS, ROADS, shoreDistance, SPOTS, TOWN | b | |
| src/places/town-lights.ts | 1 | JUNCTIONS | b | |
| src/places/town-shops.ts | 9 | BLOCKS, groundAt, SPOTS | b | |
| src/places/town-buildings-yard.ts | 6 | BLOCKS, groundAt, SPOTS | b | |
| src/places/town-plan.ts | (module) | defines TOWN, ROADS, JUNCTIONS, CROSSINGS, BLOCKS, SPOTS, EXIT_TRACK, PLANTERS, PARKED, PIER, PIER_HEAD, SHORE, plus caches (see section 3) | b | The Harbor data module itself |
| src/stories/props-ball.ts | 2 | groundAt, onRoad | b | Story content |
| src/stories/layby.ts | 2, 4 | road (road-state); SPOTS | b | |
| src/stories/deliveries.ts | 3 | groundAt, SPOTS | b | |
| src/stories/mara-thursday.ts | 1 | SPOTS | b | |
| src/stories/scrape.ts | 3 | groundAt, PARKED | b | |
| src/stories/do-fruit.ts | 3 | groundAt | b | |
| src/stories/do-birds.ts | 4 | groundAt | b | |
| src/stories/goodnight.ts | 1 | SPOTS | b | |
| src/stories/bench.ts | 3 | DECK | b | |
| src/stories/do-stones.ts | 4 | groundAt | b | |
| src/stories/do-sit.ts | 4 | groundAt | b | |
| src/stories/volunteers.ts | 3 | groundAt, SPOTS | b | |
| src/stories/do-piano.ts | 4 | groundAt | b | |
| src/stories/props-kit.ts | 8 | restOnGround (road-state) | a | Shared prop helper |
| src/stories/props-kit.ts | 10 | groundAt, onRoad | a | Shared prop helper imports Harbor |
| src/stories/busker.ts | 2 | SPOTS | b | |
| src/stories/fire.ts | 3 | groundAt, SPOTS | b | |
| src/stories/do-scope.ts | 2 | DECK | b | |
| src/stories/chain.ts | 2, 4 | road (road-state); groundAt, SPOTS | b | |
| src/stories/football.ts | 2, 4 | road (road-state); onRoad | b | |
| src/stories/do-camera.ts | 2 | groundAt, SPOTS | b | |
| src/stories/crossing-elder.ts | 2, 4 | road (road-state); groundAt | b | |
| src/stories/berk.ts | 2 | SPOTS | b | |
| src/stories/breakdown.ts | 2, 4 | road (road-state); groundAt, nearestOnRoad, ROADS, SPOTS | b | |
| src/stories/lift.ts | 2 | nearestOnRoad, ROADS, SPOTS | b | |
| src/stories/do-wander.ts | 2 | groundAt, SPOTS | b | |
| src/stories/do-ball.ts | 3 | BLOCKS, groundAt | b | |
| src/stories/late-baker.ts | 3 | groundAt, SPOTS | b | |
| src/stories/queue.ts | 3 | groundAt | b | |
| src/stories/season.ts / town-stories.ts / activities.ts | n/a | do not import town-plan directly; reach it through the modules above | b | STORIES.town in src/stories/index.ts:8 |
| tools/bot-tour.mjs | 21, 149 | CROSSINGS, SPOTS; dynamic import onRoad, PARKED | a | Tool assumes Harbor |
| tools/story-check.mjs | 39 | dynamic import onRoad, PARKED | a | |
| tools/review-play.mjs | 15 | whole town-plan module | a | |
| tests (for reference only) | various | town-plan, lanes, road-state, outdoor, tell, map | b | Harbor-pinned tests |

## 2. Hard-coded place id and town-only gates

| File | Line | Code | Class |
|---|---|---|---|
| src/play/game.ts | 1098 | `if (this.place.id !== 'town' \|\| d < 14 \|\| a.hands.holding)` (saved-time rule for townspeople) | a |
| src/review/analyse.ts | 61 | builder path: `place === 'town' ? 'src/places/town-*.ts'` | a |
| src/review/analyse.ts | 116 | `if (place === 'town' && o.townName)` | a |
| src/review/analyse.ts | 225, 228, 230 | reach 6 for town; `o.townSpots` check; "Town landmarks" message | a |
| src/audio/music.ts | 41 | town-only hour scaling | a |
| src/places/town.ts | 81 | `id: 'town'` | b |
| src/places/place.ts | 15 | `PlaceId = 'bedroom' \| 'street' \| 'cafe' \| 'town' \| 'bookshop' \| 'launderette'` (closed union) | a |
| src/places/index.ts | 4-10 | BUILDERS: Record<PlaceId, PlaceBuilder> (one builder per id) | a |
| tools/playtest.mjs | 411, 459, 697, 702, 763 | baseline and `place.id === 'town'`; default plan `[['evening'], ['answers','town']]` | a |
| tools/story-check.mjs | 111 | `g.place.id !== 'town'` | a |
| tools/review-play.mjs | 83, 135 | `isTown` branch | a |
| tools/bot-tour.mjs | 143, 179, 200, 208 | `place === 'town'`, INSIDE list (bookshop/launderette) | a |
| tools/sound-check.mjs | 98 | place list incl. ['town','golden'] etc. | a |
| tools/controls-check.mjs | 28, 206 | SAVE key; BEATS titles | a |

## 3. Module-level mutable state (leaks between two open places)

| File | Line | Variable | What it holds | Risk |
|---|---|---|---|---|
| src/drive/road-state.ts | ~5-16 | `export const road` (object: hour, player, traffic, bike, honk) | shared car/bike/traffic/hour | HIGH: one global for all places |
| src/drive/road-state.ts | ~27 | `pool` | reused point objects | low |
| src/drive/traffic.ts | 22 | `let clock` | traffic clock | medium |
| src/places/town-life.ts | 18 | `const crowd: Mover[]` | townspeople | HIGH |
| src/places/town-life.ts | 13 | `actorSources` array | actor callbacks | medium |
| src/places/town-life.ts | 26 | `let cars` | car source callback | medium |
| src/places/town-life.ts | 43 | `statics` Map | keep-clear zones | HIGH |
| src/places/town-life.ts | 49 | `reserved` Set | reserved names | medium |
| src/places/town-life.ts | 54 | `export const lifeStats` | counters | low |
| src/places/town-life.ts | 56 | `let census` | census callback | medium |
| src/places/town-seats.ts | 65 | `claims` Map | seat claims | HIGH; freeAllSeats() (line 84) is the only reset |
| src/places/town-seats.ts | ~50-60 | `SEATS` (exported array built at load) | seat objects | medium |
| src/places/town-plan.ts | 194 | `lines` Map cache | centreLine cache keyed by road.id | HIGH if a second plan uses same ids |
| src/places/town-plan.ts | 223 | `boxes` Map cache | road bounding boxes keyed by road.id | HIGH, same reason |
| src/places/town-land-ground.ts | 40 | `let buckets` | lazy grid of gravel points | HIGH |
| src/places/town-sky-lamps.ts | 55, 67 | `export const LAMPS` (uniform holders), `let loaded` | lamp data, dispose at 98-99 | HIGH |
| src/places/town-buildings-front.ts | 19, 32 | `surfaces` Map (Promise cache), `TRIMS` Map | materials | medium |
| src/places/street-traffic.ts | 144 | `wheels` Map | wheel geometry cache | low |
| src/places/street-facade.ts | 25 | `trims` WeakMap | materials | low |
| src/places/cafe-props.ts | 132 | `shared` Map | materials | low |
| src/places/launderette-props.ts | 97 | `cloth` Map | materials | low |
| src/places/bookshop-props.ts | 20 | `BASES` array | filled at load | low |
| src/drive/bike-model.ts | 115 | `let wheelParts` | geometry cache | low |
| src/drive/car-model.ts | 236, 283 | `let plateM`, `let round` | material and setting | low |
| src/character/clips.ts | 146 | `let scratch` | scratch pose | low |
| src/stories/do-keys.ts | 7-10 | `held`, `down`, `up` Sets; `let wheel` | input state | medium |
| src/stories/do-piano.ts | 200 | `HOMES` Map | actor home positions | medium |
| src/stories/season-kit.ts | 165, 190, 192 | `casters` WeakMap, `looks` WeakMap, `let paint` | caches | low |
| src/stories/phone.ts | 16 | `let owner` | phone claim | HIGH: one phone for whole session |
| src/stories/do-hour.ts | 4 | `let now: BeatId` | current beat | medium; set via wrapped begin |
| src/play/settings.ts | 61 | `let thisTime` | play-log switch | low |
| src/ui/hints.ts | 129 | `let help` | hint state | low |
| src/ui/hud.ts | 92-95 | `v`, `cam`, `lastSeen`, `lastCar` Vector3 scratch | scratch | low |
| src/lab.ts | 50 | `let active` | dev lab | none |

## 4. Six beats, Hour, BEATS, CHOICES, Save

BeatId = 'afternoon'|'bedroom'|'evening'|'street'|'cafe'|'late' (src/play/beats.ts:7). Hour = 'golden'|'night'|'late' (beats.ts:9). Beat {id, place, hour?} (beats.ts:11-15). BEATS (beats.ts:17-24) indices: 0 afternoon(town,golden), 1 bedroom(bedroom), 2 evening(town,night), 3 street(street), 4 cafe(cafe), 5 late(town,late). beatIndex at beats.ts:26.

| File | Line | Use | Class |
|---|---|---|---|
| src/play/beats.ts | 7-26 | definitions | b (content), Hour/Beat types a |
| src/play/game.ts | 14 | import BEATS, Beat | a |
| src/play/game.ts | 26 | `CHOICES = ['bedroom','street','cafe']` (choice indices 0,1,2) | b (content) |
| src/play/game.ts | 123-124 | `get beat()`, chapter via STORY[beat.id] | a |
| src/play/game.ts | 256, 264 | BEATS[0] for title | a |
| src/play/game.ts | 288-300 | load BEATS[index].place, start(index), STORY[BEATS[index].id] | a |
| src/play/game.ts | 303-305 | CHOICES.indexOf(beat) to reset this beat's answer on replay | a |
| src/play/game.ts | 324, 829, 925 | `index + 1 < BEATS.length` to advance or end | a |
| src/play/game.ts | 441-442 | BEATS length and next title | a |
| src/play/game.ts | 799 | save.choices[CHOICES index] = pick | a |
| src/play/game.ts | 939-940 | BEATS.flatMap rows for ending | a |
| src/play/game.ts | 312, 359 | sound.ambience(place.id, beat.hour) | a |
| src/play/game.ts | 357 | pass(l) logs `to: l.place.id` | a |
| src/play/game.ts | 65, 99, 138-175 | loaded/building Map<PlaceId, ...> keyed by place id, not beat | a |
| src/play/settings.ts | 17 | `interface Save { chapter; choices: (0\|1\|null)[]; evening: Evening }` | a |
| src/play/settings.ts | 20 | SAVE key 'echo.save.v2' | a |
| src/play/settings.ts | 81-87 | loadSave clamps chapter to BEATS.length; choices fixed length 3 | a |
| src/play/journal.ts | 10-17 | Evening {echoes, moments (beat: BeatId), habits} | a |
| src/play/director.ts | 5, 83, 95 | Beat type; `private beat`; begin(beat) | a |
| src/main.ts | 98 | `STORY[BEATS[save.chapter].id].title` (continue button) | a |
| src/main.ts | 153, 170 | game, BEATS exposed; `?beat=` findIndex | a |
| src/ui/hud.ts | 3, 615-616 | BEATS findIndex; next title | a |
| src/places/town.ts | 5, 78, 81 | `let beat: Beat = {id:'afternoon', ...}` (function-local, line 78); begin(b) at ~96 | b |
| src/places/bookshop.ts | 6, 697 | begin(beat: Beat) | a |
| src/places/launderette.ts | 5, 458 | begin(beat) uses beat.hour ?? 'golden' | a |
| src/places/town.ts | ~96-120 | STAGE keyed by beat id (afternoon, late, ...) | b |
| src/stories/do-hour.ts | 1-4 | BeatId for now | a |
| src/story/text.ts | (STORY) | keyed by BeatId; choice.results[0\|1] | b |
| src/places/town-*.ts (hour-keyed Records) | e.g. town-sky-dome.ts:33, town-land-wear.ts:84, town-buildings-kit.ts:26, town-sky.ts:12, town-buildings-bulbs.ts:55, town-life-outskirts.ts:21, town-shops.ts:26, town-life-paths.ts:245 | Record<Hour, ...> tuning | b (values); the Hour type itself a |
| src/audio/*.ts, src/drive/traffic.ts:12, road-state.ts:2,9 | many | Hour param | a |
| tools/bot-tour.mjs | 42, 128 | own BEATS list: afternoon, bedroom, evening, street, cafe, late | a |
| tools/story-check.mjs | 260, 318-319 | window.BEATS findIndex; ?beat= | a |
| tools/playtest.mjs | 486, 722-724 | ?beat=; save.choices expected [0,0,0] | a |
| tools/controls-check.mjs | 206 | BEATS titles | a |

## 5. Caching and disposal in play/game.ts

- `loaded: Map<PlaceId, Loaded>` (game.ts:65). Set once in build() (game.ts:173). Never deleted, so each place stays in memory for the session. Keyed by place id, so two open towns would collide.
- `building: Map<PlaceId, Promise<Loaded>>` (game.ts:99). Deduplicates builds; entry removed on failure (game.ts:147).
- load() (138-150) checks loaded, then building, then build().
- build() (157-175): `await BUILDERS[id]` (places/index.ts lazy import), then each STORIES[id] moment via ownThings() (game.ts:161-166; defined director.ts:62), then `place.update(0,0,camera)`, then `stage.light(... bounce)` for baked light, then store.
- enter() (178-195): when switching place, `run++`, `question=null`, `time.cancel()`; then `scene.add(this.reading)`, `director.load(moments)`, `stage.show(scene, look, far)`, `compileAsync`.
- Harbor-only resets: freeAllSeats() at game.ts:222 (inside the rewind/reset path), `car.reset()` and `place.reset()` at game.ts:223-224.
- `saved: WeakMap<Actor, ...>` (game.ts:69), and `side` (game.ts, near line 79) holds the back-reference for side visits.
- No code calls `dispose()` on a Place or its scene. Only partial disposals exist: town-sky.ts:90 (scene.environment) and :110 (sun shadow map), town-sky-lamps.ts:98-99 (LAMPS uniforms), street.ts:513 (shadow map), cafe-sketch.ts:55 (target).
- game.ts:512 `game.loaded.get(game.place.id)!` (the test/dev hook in the side-visit path).

## Summary (15 lines)

1. 68 import lines in 69 files under src/ and tools/ pull town-plan in; 55 of them are in src/places/town-*.ts and src/stories/ and are Harbor content (b).
2. Shared engine (a) that hard-wires Harbor: drive/car.ts, drive/bicycle.ts, drive/traffic.ts, drive/lanes.ts, drive/road-state.ts, drive/road-watch.ts, drive/bike-ground.ts, drive/traffic-sim.ts.
3. UI: ui/map.ts is entirely Harbor (b). ui/hud.ts gates on place.id === 'town' at lines 537, 569, 602, 649 and imports the Harbor map and tell modules. ui/tell.ts uses ROADS (a).
4. Audio: audio/outdoor.ts (SHORE, SPOTS, town bed), audio/ambience.ts and audio/music.ts:41 (town-only hour scaling) are (a).
5. Hard-coded 'town' ids: game.ts:1098, review/analyse.ts:61,116,225-230, places/place.ts:15 (closed PlaceId union), places/index.ts:4-10 (BUILDERS), plus tools (playtest, story-check, review-play, bot-tour, sound-check).
6. Biggest module state leaks: drive/road-state.ts `road` object (shared player, traffic, bike, honk, hour); town-life.ts crowd/statics/reserved/census; town-seats.ts claims; town-plan.ts lines/boxes caches keyed by road.id; town-land-ground.ts buckets; town-sky-lamps.ts LAMPS and loaded; stories/phone.ts `owner`.
7. Smaller module state: stories/do-keys.ts (held/down/up/wheel), stories/do-piano.ts HOMES, stories/do-hour.ts `now`, drive/traffic.ts `clock`, town-buildings-front.ts surfaces/TRIMS, plus material caches (cafe-props, launderette-props, street-traffic, street-facade) that are keyed by name and safe to share.
8. Six beats: BeatId, BEATS (beats.ts:17-24), beatIndex, CHOICES (game.ts:26, 3 entries: bedroom, street, cafe) and the STORY text are all Harbor evening content (b). Engine uses are game.ts:123-124, 256-300, 303-305, 324, 441, 799, 829, 925, 939-940, main.ts:98,153,170, hud.ts:615-616, director.ts:83-95, do-hour.ts:4.
9. The Hour type (beats.ts:9) is engine (a). Hour-keyed Records in town-*.ts (sky-dome, land-wear, buildings-kit, sky, bulbs, life-outskirts, shops, life-paths) are Harbor tuning (b) and need per-place values. audio/outdoor.ts MOOD (line 42) and drive/traffic.ts ON_THE_ROAD (line 12) are (a) keyed by Hour.
10. Save {chapter, choices[3], evening} (settings.ts:17) with key echo.save.v2 (settings.ts:20). loadSave (81-87) clamps chapter to BEATS.length and choices to 3 slots. Save.chapter and choices are Harbor-evening-shaped (a for the type, b for the 3-slot content). Evening.moments/echoes are keyed by BeatId (journal.ts:10-17).
11. Caching: game.ts:65 `loaded` Map<PlaceId, Loaded> and game.ts:99 `building`. Places are built once and never disposed. Keyed by PlaceId, so a second open place with id 'town' would collide.
12. enter() (game.ts:178-195) and start() (game.ts:275-330) switch places by replacing game.place and calling run++, time.cancel(); there is no unload step.
13. Resets: freeAllSeats() (game.ts:222) plus car.reset() and place.reset() (game.ts:223-224) are the only per-visit clearing of shared Harbor state. road-state `road` and town-life crowd are not reset.
14. Dispose gaps: no Place/scene disposal anywhere in play/game.ts; only partial shadow/env/uniform disposal in town-sky.ts:90,110, town-sky-lamps.ts:98-99, street.ts:513.
15. Tests in tests/ (not in scope here) also import town-plan, lanes, road-state, outdoor, tell, map (e.g. tests/town-plan.test.ts:2, tests/map.test.ts:2-3) and will need Harbor-scoped fixtures.
