- 2026-08-04 | Copilot CLI | Used pnpm-lock.yaml to pin loose semver in tools/content-validator/package.json (ajv → 8.20.0). Files: docs/13_Agent_Change_Log.md, tools/content-validator/package.json. Escalation: none.

# 13 — Agent Change Log

> **Living log of changes made by AI agents.** It is the fast way for the next agent (or human) to see *what just changed* and *what is queued next* without re-reading every doc or the full git history. It complements — does not replace — git history and the task tracker.

## How agents must maintain this file (binding)

At the **end of any change**, every AI agent MUST:

1. **Prepend a new entry** to *Change log* (newest first) using the template below: date (UTC), agent, a one-line summary, the area(s), the key files/docs touched, and any human-review / escalation flags.
2. **Update *Next in pipeline*** so it references the single next change expected — or `— none queued —` if nothing is.
3. Keep it terse. This is a pointer index, not a design doc — link to the authoritative doc/task (`F-…`, `T-…`, `Mn`) instead of restating it.

This rule is also stated in `AGENTS.md` and `07_AI_Agent_Implementation_Guide`; conformance is expected on every agent change.

**Entry template**

```
### YYYY-MM-DD · <agent> · <one-line title>
- What changed and why (1–4 bullets). Link tasks/features/milestones.
- Files/docs: <paths>.
- Flags: <human-review-required / escalation # / none>.
```

---

## Next in pipeline

> A single reference to the next change. Replace it when you pick up the next thing.

- Build the three new places of `apps/web-client` (Marsa Sadaf, Siwa, Stockholm) and their sound
  on the shared systems, each against `tools/place-check.mjs`; reference
  `apps/web-client/docs/journeys/api.md`. Still open beside it: human review of `apps/web-client`
  (dependencies `#1`, asset gate `#12`) and tests on real phones and slower computers.

---

## Change log

### 2026-12-27 · Claude · Web client: hands reach what they take, and close looks show it
- Hand-overs: the giver now stretches (up to 25 cm) to a taker who is short, and a gap left closes into the palm
  (`src/play/handling.ts`). Cured glögg cup, bread, kite spool, date box; stands corrected for hire skates, the second
  box, Hamza's fare (now paid on the bench) and Elsie's bag. `Game.approach` no longer counts "no path" as arrived.
- Close looks: `ItemSpec.over` picks the shoulder; bedroom phone 5% to 100% visible, mug 25% to 88%, bookshop letter
  66% to 83% (second hand behind the page). The glögg hand-over is shown from under the awning.
- Marsa Sadaf: Baba's plane is not offered while he is out, and he is back when the morning is replayed
  (`Moment.reset(beat?)`). Siwa: night start moved 13 cm so the way home is far enough off (failing test).
- Tools: new `tools/closeup-check.mjs`; `tools/story-check.mjs` fails hands over 3 cm off and says where they stood.
- Flags: none (no dependency, no schema). Open: `story-check` cannot meet `siwa-do-sit` (it only knows Harbor's benches).
  The last full `story-check` was cut short by a full disk: run all four journeys again before merging.

### 2026-12-24 · Claude · Web client clothing: last faults (robes, coats, mittens, scarves, hats, turban, headscarf, faces)
- `apps/web-client/src/open/clothing*.ts`: back seam of coats/robes no longer opens (mirrored-vertex tie); robe hem
  no longer fans up behind a stride (back of hem hangs from the pelvis, hem turn-up lit as the inside); sleeves set in
  without armhole ridges; cloth shader has no seam line (angle derivatives read from two windings, whole-number ribs);
  mittens are a pocket; scarf coil lumpy, two turns, sized to the wearer; tucked hats fit the skull under a bob;
  turban compact with tapered wraps; new made headscarf (oval round the face, falls from the chin, drapes over the
  shoulders, over a robe if worn); the robed man's body gets cut hair under a cap/turban (its head has no back).
- `clothing-outfits.ts`: named robed men and most robed passers-by on several bodies; veiled women also of other faces.
- `src/labs/clothing.ts`: `pose=run`; first long frame clamped. Tests: `tests/open-clothing{,-outfits}.test.ts`.
- Flags: none (no dependency, no schema). Open: `src/character/person.ts` (changed 03:06) makes lab line-ups lean/sit
  toward the middle; `tests/open-water.test.ts` fails `tsc`.

### 2026-12-24 · Claude · Journeys: several open places in `apps/web-client`, Harbor unchanged
- The browser game now holds four journeys, each with its own save, pictures and ending. Harbor
  is the first and plays as before; Marsa Sadaf, Siwa and Stockholm open on placeholder ground
  until their places are built (`apps/web-client/docs/journeys/{design,architecture}.md`).
- One open place at a time, really freed: caches know which place asked for what
  (`Kit.for/owns/drop/fingerprint`, the same on `Company`), `Game.unload` sweeps and drops, and
  Harbor is rebuilt in the same page. New `tools/memory-check.mjs` proves it: Harbor built twice
  is the same town to the millimetre after 600 frames (25 people, 8 cars); three round trips
  through all four journeys leave 718 geometries (718 first) and 443 textures (451 first), the
  JS heap +0.4 MB.
- Shared systems for the new places in `src/open` and `src/motion` (sea and reef, sand and
  dunes, snow and ice, trail marks, crowd and seats, plants, clothing, donkey and cart, signs,
  swimming, skating, sitting on the ground), each with a lab page; a worked example place that
  uses all of them (`src/open/example.ts`); reference `apps/web-client/docs/journeys/api.md`.
  New `tools/place-check.mjs` and `playtest --journey`. The stand-in asset table is removed:
  the files of architecture 6.1 are in (`public/` 86,280 kB of 100 MB).
- Fixed while joining the parts: clothes could not be put on a body that had already moved;
  a reef with an unused coral shape failed to compile; a crowd left its bodies' bone textures
  behind on unload; far cards of bare trees were solid blobs; `sound-check` measured random
  music over 24 s and failed two runs in four (now the same phrases every run, over 94 s).
- Checks: 711 web-client tests in 80 files, lint and build clean. bot-tour against
  `playlogs/bot/wave7`: 59 to 60 of 61 pictures byte-identical in four runs, 0 differences in
  draw calls or triangles, 0 failures. playtest 195/195; story-check 147/147; silence-check
  19/19; controls-check 106/106; sound-check passes; place-check 37/37 and playtest 23/23 for
  each new journey (on the placeholders). Root `make node-lint node-test node-build
  validate-content validate-assets validate-backdrops` exit 0; Go, Python and Flutter targets
  not run again (nothing of theirs changed; `flutter-test` cannot compile on this Mac).
- Not done: the three places, their moments, words and sound; Harbor is about 950 MB of
  textures by estimate against the 420 MB set for an open place (it was before; the check
  reports it and only fails growth); skating still reads as a crouched walk from the side;
  the ice exception to "feet stick" waits for the owner's yes; Arabic and Swedish strings wait
  for native readers. Nothing is scored; trait engine, reflection templates and youth-safe
  paths unchanged.
- Files/docs: `apps/web-client/**`, `docs/04`, `docs/13`, `docs/14`.
- Flags: human-review-required — `#1` (unchanged: three, postprocessing, n8ao; no new
  dependency), `#12` (new CC0 material sets, props, two bodies and four clips, see
  `apps/web-client/CREDITS.md`).

### 2026-12-23 · Claude · Open town finished: 24 stories, 9 activities, bicycle (`apps/web-client`)
- Follows the owner's five points after playing. 24 optional stories and 9 repeatable
  activities; car and bicycle; coast road with traffic. A story's own props and blockers now
  exist only in the parts of the evening it belongs to.
- Silence is a real answer in the three chapters (last reply, or walking out), "Skip ahead"
  after an answer, restarts forget the old answer. Outcomes shortened.
- Handling: things at table height are reached standing (bow and squat limits checked on every
  frame); people between camera and player thin out; cars never push anybody.
- Play recorder (local only) with `tools/review-play.mjs`; `tools/bot-tour.mjs` compares builds.
- Season choices are only recorded, never scored. Trait engine, reflection templates and
  youth-safe paths unchanged.
- Checks: 428 web-client tests; playtest 195/195; silence-check 19/19; story-check 147/147;
  controls-check 106/106. Root `make` lint, build and validate targets, `replay`, and Go,
  Python and Node tests exit 0. `make flutter-test` fails on this Mac: building the native
  assets of a dependency fails (`apps/client` not touched).
- Not done: phones, packaged apps and slow computers untested; answers not connected to traits.
- Files/docs: `apps/web-client/**`, `docs/13`.
- Flags: human-review-required — `#1` (three, postprocessing, n8ao), `#12` (MIT/CC0 bodies,
  clips and textures, see `apps/web-client/CREDITS.md`).

### 2026-12-23 · Claude · Open town, driving and live choices in `apps/web-client` (in progress)
- The project owner asked for a large open world, optional parts and a game that does not stop
  to ask. One town (Harbor) now joins the scenes in six stretches: afternoon, bedroom, evening,
  street, café, late. This overrides "no open world" in docs 01/03/04 (noted there).
- New: drivable car and traffic, townspeople, bookshop and launderette, journal with map and
  skip, choices answered while moving, optional-story engine, less bending when handling
  things, local-only play recorder (`tools/review-play.mjs`, `tools/bot-tour.mjs`).
- Not done: only one optional story (busker) exists; town misses its 12 ms frame goal in the
  afternoon; `tools/playtest.mjs` and `tools/controls-check.mjs` still expect the old choice
  screen; the root `make` checks were not run for this change.
- Season choices are only recorded, never scored. Trait engine, reflection templates and
  youth-safe paths unchanged.
- Checks: web-client type check and 246 unit tests pass; all six stretches open without errors.
- Files/docs: `apps/web-client/**`, `docs/{01,03,04,13}`.
- Flags: human-review-required — `#12` (more MIT/CC0 bodies, clips and textures, see
  `apps/web-client/CREDITS.md`).

### 2026-12-23 · Claude · Game rebuilt for the browser in Three.js (`apps/web-client`)
- The project owner chose the browser over continuing in Unity after a five-engine comparison
  (`06_Tech_Stack`). `apps/unity-client` is untouched and can be resumed.
- Bedroom, Harbor Street and Café are playable from title to ending with motion-captured
  people, planted feet, baked bounced light and generated sound. Props follow the palm from
  contact to release (`15_Interaction_Benchmark`).
- Not done: phone testing and app packaging. Choices are saved locally only and do not feed
  trait scoring; Season 1 content is not in 3D. Trait engine, reflection templates and
  youth-safe paths were not changed.
- `pnpm-lock.yaml` regenerated; it also had stale specifiers for `gltfpack` and `ajv`.
- Checks: lint, build, content/asset/backdrop/scene validation and replay pass, as do Go,
  Python and Node tests. `make flutter-test` fails locally while compiling the third-party
  `thermion_dart` package, before any test runs.
- Files/docs: `apps/web-client/**`, `.github/workflows/ci.yml`, `pnpm-workspace.yaml`,
  `pnpm-lock.yaml`, `README.md`, `docs/{05,06,07,10,14,15}`.
- Flags: human-review-required — `#1` (three, postprocessing, n8ao, vite, vitest,
  playwright-core), `#12` (about 45 MB of MIT/CC0 assets, see `apps/web-client/CREDITS.md`).

### 2026-07-30 · Claude · Reusable interaction framework (compiles; not yet wired in)
- Replaced the tween-based prop handling with an archetype framework: hand moves
  to the stationary prop, prop attaches at contact and is then a strict function
  of the palm (`propWorldPose = palmWorldPose × inverse(gripPrimaryLocalPose)`),
  detach only on restored support contact. Phase progression goes through
  `IEchoContactSignal` so authored `AnimationEvent`s can replace timings without
  touching the state machine.
- Split two constraints that had been conflated: `staysSupported` (tip jar, never
  attaches) vs `groundedPivot` (suitcase, carried by the handle with its base
  pinned). `Validate` rejects both set at once.
- `EchoMixamoCharacter` now evaluates its `PlayableGraph` manually so the rig can
  layer in via `RigBuilder.Build(PlayableGraph)` and solve *after* locomotion in
  the same frame. Legacy renderer grounding is retained for un-rigged NPCs and
  deliberately runs outside the graph-validity guard.
- **Dependency `com.unity.animation.rigging` is 1.4.1, not the planned 1.4.0.**
  1.4.0 does not compile on Unity 6000.5.4f1: it calls the deprecated
  `Object.GetInstanceID()`, which is an error here. 1.4.1 guards that behind
  `#if UNITY_6000_3_OR_NEWER`. The registry's `unity: 6000.0` is a floor, not a
  compatibility guarantee.
- **Not yet wired into the game.** `EchoInteractionActionDirector` still drives
  all six props; the new framework compiles and is unused. `make
  unity-capture-interactions` is likewise not yet functional — its Editor entry
  point is not written. See *Next in pipeline*.
- Verified: headless compile clean (0 errors, 0 warnings in our assemblies);
  `make unity-test` passes. Not verified: `make lint` / `make test` (the local
  `flutter` shim is unset, pre-existing).
- Files/docs: `apps/unity-client/Assets/Scripts/EchoPrototype/{EchoInteractionProfile,EchoHeroProp,EchoInteractionStation,EchoCharacterInteractionRig,EchoInteractionCoordinator,EchoInteractionCamera,EchoMixamoCharacter}.cs`,
  `apps/unity-client/Assets/Resources/Config/interaction_profiles.json`,
  `apps/unity-client/Packages/manifest.json`,
  `apps/unity-client/tools/capture/encode_interaction_capture.py`, `Makefile`,
  `docs/15_Interaction_Benchmark.md`, `docs/00_README.md`.
- Flags: **human-review-required** — new top-level dependency (escalation #1),
  and character/prop animation + foot-contact behaviour change. No schema
  migration, auth, trait-scoring, classifier, billing, or public-contract change.

### 2026-07-28 · Codex · Restored slow hand-relative prop interactions
- Corrected the turn-only regression: photograph, phone, mug, sketchbook, and
  tip jar now move slowly to the animated right-hand bone, use per-prop readable
  grip orientations, follow the hand while held, and ease back to their exact
  authored supports.
- Added a separate suitcase action that pulls and tilts toward the nearby hand
  while remaining grounded; mounted/fixed scene objects remain focus-only.
- Play-mode coverage now rejects teleporting, excessive speed, chest-floating,
  wrong photograph orientation, incomplete restoration, and airborne luggage.
  Unity tests/scale validation, lint, macOS build, rendered photo/suitcase
  walkthrough, and player-log scan pass.
- Files/docs: `apps/unity-client/Assets/Scripts/EchoPrototype/{EchoInteractionActionDirector,EchoWorldBootstrap}.cs`,
  `apps/unity-client/Assets/Scripts/EchoPrototype/README.md`,
  `apps/unity-client/Assets/Tests/PlayMode/EchoWorldBootstrapTests.cs`,
  `docs/13_Agent_Change_Log.md`.
- Flags: **human-review-required** for character/prop animation and scene
  asset/brand/youth-safe gate (#7/#12). No new dependency, paid API, secret,
  trait-scoring, classifier, or public-contract change.

### 2026-07-28 · Codex · Naturalized vignette people, props, and ground contact
- Replaced visible mannequin crowds with rigged human instances across Street
  and Café, varying clothing, skin, hair, body width, head/limb proportions,
  facing, and locomotion while retaining a deterministic distant fallback.
- Replaced airborne prop motions with grounded focus responses, kept the photo
  and sketchbook on their authored supports, removed floating bedroom placeholder
  blocks, and mounted the route map vertically at the bus stop.
- Player and animated-human visuals now settle against the highest visible
  surface below them. Added play-mode regressions for rigged/styled crowds,
  supported prop stability, and foot contact.
- Unity play-mode, Blender/in-game scale, lint, content/asset/backdrop
  validation, macOS standalone build, three-scene visual walkthrough, and
  player-log scan pass; `make build` passes. Go/Python/Node tests pass
  (330 Python + 33 Node); aggregate `make test` remains blocked only by the
  pre-existing Flutter/Thermion native-link failure.
- Files/docs: `apps/unity-client/Assets/Scripts/EchoPrototype/{EchoInteractionActionDirector,EchoMixamoCharacter,EchoThirdPersonController,EchoWorldBootstrap}.cs`,
  `apps/unity-client/Assets/Tests/PlayMode/EchoWorldBootstrapTests.cs`,
  `apps/unity-client/Assets/Scripts/EchoPrototype/README.md`,
  `docs/13_Agent_Change_Log.md`.
- Flags: **human-review-required** for scene asset/brand/youth-safe gate
  (#7/#12). No new dependency, paid API, secret, trait-scoring, classifier, or
  public-contract change.

### 2026-07-28 · Codex · Physical scene interactions and grounded set dressing
- Added reversible pickup, packing, bed-settling, and NPC-turn responses without
  gating story progression; restart now restores every authored prop/NPC pose.
- Added seven vetted CC0 street/café assets, corrected car/hydrant/book axes,
  anchored the photograph pickup to its visible frame, and removed redundant
  manual collision around scale-derived blocking props.
- Unity play-mode, Blender/in-game scale, macOS build/standalone smoke, lint,
  content/asset/backdrop/scene validation, and trait replay pass. Repository
  tests pass except the documented legacy Thermion native-link failure.
- Files/docs: `apps/unity-client/Assets/{Resources,Scripts/EchoPrototype,Tests/PlayMode}`,
  `apps/unity-client/tools/assets/polyhaven_bedroom_assets.json`,
  `docs/13_Agent_Change_Log.md`.
- Flags: **human-review-required** for scene asset/brand/youth-safe gate
  (#7/#12). No dependency, paid API, secret, trait-scoring, classifier, or
  public-contract change.

### 2026-07-28 · Codex · Unity source-versus-generated Git audit
- Audited all 643 status entries: 631 are intentional Unity project/source
  files, including 195 MB of redistributable CC0 art and required `.meta`
  identities. No currently untracked cache, log, test result, or build output
  remains eligible for commit.
- Confirmed Unity Library (2.5 GB), standalone builds (296 MB), logs, test
  results, user settings, and generated IDE files are ignored; added guards for
  exported objects/packages, platform binaries, crash diagnostics, and IDE
  state.
- Kept raw Noor/YBot Mixamo FBX files and their metas ignored because the game
  license permits use but not redistribution of the downloadable source files.
- Files/docs: `apps/unity-client/.gitignore`,
  `docs/13_Agent_Change_Log.md`.
- Flags: none. No assets deleted; all redistributable assets used by the game
  remain eligible to push.

### 2026-07-28 · Codex · Enforced real-world scale gate for characters, props, and rooms
- Added one authoritative metre-scale profile catalog for all 20 vetted
  environment models and the 1.78 m player reference. Runtime construction now
  normalizes and grounds imported bounds, derives padded collision for blocking
  furniture, and attaches testable scale evidence.
- Blender rejects missing/invalid asset profiles; play-mode coverage rejects
  target drift, wrong-axis heights, missing audits, and oversized architecture.
  It also proves the player cannot cross the suitcase collider. Added
  `make unity-validate-scale` as the single model-intake gate.
- Recalibrated the Bedroom from a 12 × 9.5 × 6 m shell to a believable
  residential volume, corrected furniture/hero-prop placement, tightened the
  follow camera, and added a ceiling. Unity tests, Blender validation, and the
  macOS build pass; the rebuilt standalone was visually reviewed and left open.
- Files/docs: `apps/unity-client/Assets/{Resources/Config,Scripts/EchoPrototype,Tests/PlayMode}`,
  `apps/unity-client/tools/blender/inspect_polyhaven_assets.py`,
  `apps/unity-client/README.md`, `Makefile`, `docs/{13,14}_*.md`.
- Flags: **human-review-required** for Unity dependency/client direction and
  scene asset/brand/youth-safe gate (#1/#7/#12). No paid API, account, secret,
  trait-scoring, classifier, or redistributed Mixamo raw-file change.

### 2026-07-28 · Codex · Bedroom layout and third-person locomotion repair
- Replaced the misleading tipped daybed with an upright, grounded CC0 sofa;
  repositioned the chair, nightstand, alarm clock, suitcases, and interaction
  anchors; and added a deliberately visible gold/red photograph surface.
- Corrected the Mixamo visual forward axis, replaced instantaneous direction
  snaps with acceleration and bounded turn rates, blended walk/idle playback,
  and synthesized a centered fallback stance from opposite walk phases.
- Added layout and gradual-turn regressions; Unity play-mode tests and macOS
  build pass. The rebuilt standalone was inspected and played with W/D, and is
  left running. Trait scoring is unchanged.
- Files/docs: `apps/unity-client/Assets/{Scripts/EchoPrototype,Tests/PlayMode,Resources/Art/PolyHaven/chinese_sofa}`,
  `apps/unity-client/tools/assets/polyhaven_bedroom_assets.json`,
  `docs/13_Agent_Change_Log.md`.
- Flags: **human-review-required** for Unity dependency/client direction and
  scene asset/brand/youth-safe gate (#1/#7/#12). No paid API, account, secret,
  trait-scoring, classifier, or redistributed Mixamo raw-file change.

### 2026-07-28 · Codex · Movement, visible real-scale props, and three-vignette playable loop
- Fixed keyboard movement so both held keys and short key presses reliably move
  the character; added explicit in-game controls, faster walking, testable
  movement, and a regression test that asserts visible translation.
- Fixed mixed FBX centimetre/metre and Z-up imports with bounds-driven
  normalization and placement. The bed, phone, photograph, street lamps,
  benches, tables, chairs, and pendants now appear at grounded real-world scale;
  the Bedroom bed was recomposed to show its full silhouette.
- Converted Harbor Street and Saffron Café from orbit proofs to the reusable
  third-person objective/interaction/choice/ending architecture, connected all
  three scenes into a continuous loop, and added seven vetted CC0 environment
  assets for Street/Café. Trait scoring is unchanged.
- Verified: 19-model Blender asset audit passes; Unity play-mode test completes
  all three required routes and endings; macOS build succeeds; standalone
  movement and every scene transition were visually exercised; final
  `Player.log` has no error/exception/failure matches. The rebuilt game is left
  running.
- Files/docs: `apps/unity-client/Assets/{Scripts/EchoPrototype,Tests/PlayMode,Resources/Art/PolyHaven}`,
  `apps/unity-client/tools/assets`, `apps/unity-client/README.md`, `README.md`,
  `docs/{10,13,14}_*.md`.
- Flags: **human-review-required** for Unity dependency/client direction and
  scene asset/brand/youth-safe gate (#1/#7/#12). No paid API, account, secret,
  trait-scoring, classifier, or redistributed Mixamo raw-file change.

### 2026-07-26 · Codex · What Remains converted from viewer to playable 3D reference slice
- Replaced the Bedroom orbit-only proof contract with bounded third-person
  movement, CharacterController/furniture collision, collision-aware follow
  camera, required photograph → phone objectives, world guidance, six
  contextual interactions, pause/restart/no-penalty skip, two-choice ending,
  lighting feedback, and generated rain room tone. Trait scoring is unchanged.
- Integrated and runtime-materialized a reproducibly fetched 12-model, 1K CC0
  Poly Haven Bedroom set; added checksum fetching, Blender scale/triangle
  audits, provenance, and Make targets. Integrated the optional local Mixamo
  Remy character with an ignored raw FBX, checked-in reproduction recipe, URP
  material mapping, and a no-file fallback.
- Rewrote the graphics/gameplay direction around grounded cinematic realism in
  bounded playable micro-scenes, with whole-game environment families, asset
  gates, performance budgets, production components, and a Bedroom-first
  scaling gate. Street and Café are explicitly still older art proofs.
- Verified: all asset checksums ready; all 12 FBXs import in Blender; Unity
  play-mode required-route/ending test passes; macOS `Echo.app` builds (250 MB);
  the final standalone build was exercised through photograph, accessibility
  choice route, honest ending, lighting response, and has no problem matches in
  `Player.log`. The final build is left running.
- Files/docs: `apps/unity-client/Assets/{Scripts/EchoPrototype,Tests/PlayMode,Resources/Art/PolyHaven,Resources/Characters/Noor}`, `apps/unity-client/tools/{assets,blender}`, `apps/unity-client/README.md`, `Makefile`, `README.md`, `docs/{00,03,04,05,06,07,10,13,14}_*.md`.
- Flags: **human-review-required** for the Unity dependency/client direction and
  scene asset/brand/youth-safe gate (#1/#7/#12). No paid API, account, secret,
  trait-scoring, classifier, or redistributed Mixamo raw-file change.

### 2026-07-26 · Codex · Three-scene free Unity proof completed and running
- Added **The Last Table**, a switchable Café/Shop vignette with warm ambient lighting, animated/fallback barista, last guest, espresso and pastry counter, tables, forgotten sketchbook, three optional noticing points, and a non-judgmental two-choice resolution.
- Expanded navigation and automated coverage to Bedroom, Harbor Street, and Café/Shop. Tests pass with the optional local Mixamo FBX present and absent; removed the obsolete template-camera script reference; the rebuilt macOS `Echo.app` was visually exercised across all three scenes, including the Café choice and sketchbook inspection, left running, and has a clean player-log problem scan.
- Updated status documentation: the code-level 3-scene implementation proof is complete, while external art-direction, asset/brand, and youth-safe review remain required before the proof gate passes or production scales.
- Files/docs: `apps/unity-client/Assets/{Scenes/SampleScene.unity,Scripts/EchoPrototype/EchoWorldBootstrap.cs,Tests/PlayMode/EchoWorldBootstrapTests.cs}`, `apps/unity-client/{README.md,Assets/Scripts/EchoPrototype/README.md}`, `README.md`, `docs/10_Roadmap_Milestones.md`, `docs/13_Agent_Change_Log.md`.
- Flags: **human-review-required** for new Unity client/dependencies and scene-level asset QA/brand/youth-safe review (#1/#7/#12). No paid API, secret, trait-scoring, classifier, or redistributed Mixamo asset change.

### 2026-07-26 · Codex · Playable Bedroom proof added to the running Unity game
- Added **What Remains**, a switchable rain-lit bedroom vignette with animated/pacing Noor, unmade bed, desk, chipped mug, window rain, wardrobe, books, plant, three optional noticing points, per-scene bounded camera framing, and a non-judgmental two-choice resolution.
- Added in-game Bedroom/Harbor Street navigation; verified the honest-response branch, scene switching, and chipped-mug inspection in the rebuilt standalone `Echo.app`.
- Expanded the Unity play-mode test to cover both scenes and ≥3 inspectable details; it passes with Mixamo loaded and with the local FBX removed/fallback characters active.
- Files/docs: `apps/unity-client/Assets/Scripts/EchoPrototype/{EchoWorldBootstrap.cs,EchoOrbitCamera.cs,EchoInspectable.cs,README.md}`, `apps/unity-client/Assets/Tests/PlayMode/EchoWorldBootstrapTests.cs`, `apps/unity-client/README.md`, `README.md`, `docs/10_Roadmap_Milestones.md`, `docs/13_Agent_Change_Log.md`.
- Flags: **human-review-required** for scene-level asset QA/brand and youth-safe review (#7/#12). No paid API, secret, trait-scoring, classifier, or redistributed Mixamo asset change.

### 2026-07-26 · Codex · Reproducible free Unity game client running as a standalone build
- Added `apps/unity-client`: Unity 6 Personal/URP harbor-street diorama, bounded camera, independent narrative choice UI, animated Mixamo pedestrian with stylized no-asset fallback, play-mode coverage, macOS build automation, and Blender FBX validation. Built and played `Echo.app`; the choice changed story/lighting and the player log was exception-free.
- Made Unity the authoritative Phase-G client; retired Thermion/Meshy as the final-game direction and documented the Blender + verified CC0 + optional local Mixamo production/licensing workflow. Raw Mixamo downloads and Unity build/cache output remain ignored.
- Made core configuration tests deterministic when a developer's local `.env` explicitly overrides dev-only booleans.
- Kept the legacy Flutter fallback analyzable under current Flutter by disambiguating and explicitly typing Thermion's generic `View`.
- Verified: Blender import (2 meshes, 1 armature, 1 action, 55,320 triangles); Unity play-mode test passes both with and without the local FBX; macOS standalone build succeeds (118 MB).
- Verification note: the legacy Flutter client analyzes and builds for web, but its native test bootstrap still fails inside retired Thermion 0.3.4's Filament C++ link hook; Unity tests/builds are unaffected.
- Files/docs: `apps/unity-client/**`, `apps/client/lib/features/vignette/backdrop/three_d_viewport_io.dart`, `services/core-go/internal/config/config_test.go`, `Makefile`, `README.md`, `docs/03_Product_Requirements.md`, `docs/05_Technical_Architecture.md`, `docs/06_Tech_Stack.md`, `docs/07_AI_Agent_Implementation_Guide.md`, `docs/10_Roadmap_Milestones.md`, `docs/13_Agent_Change_Log.md`.
- Flags: **human-review-required** — new top-level Unity client/dependencies (#1) and scene asset QA/brand gate (#12); youth-safe scene review remains required before shipping (#7/#12). No paid generation APIs, secrets, scoring, or classifier changes.

### 2026-07-26 · Codex · Running Unity Personal street-vignette proof of concept
- Built and live-verified a dependency-free URP street vignette with café, bookshop, apartments, bus stop, plaza, street furniture, six stylized people, three looping pedestrians, bounded camera exploration, and a meaningful Echo choice with lighting feedback.
- Fixed coexistence with the legacy scene by disabling its old-input camera and template volumes at prototype startup; Unity Play Mode now runs with zero errors.
- Files/docs: `/Users/saeed.abdelhalim/echo/Assets/Scripts/EchoPrototype/{EchoWorldBootstrap.cs,EchoOrbitCamera.cs,EchoNpcWalker.cs,README.md}`, `docs/05_Technical_Architecture.md`, `docs/13_Agent_Change_Log.md`.
- Flags: none; no paid APIs, new packages, credentials, or scoring/safety paths touched.

### 2026-07-23 · Antigravity · 3D Content-Production & Rendering Strategy Pivot
- Updated `docs/03`, `05`, `06`, `10`, and `13` to adopt the free/open CC0 asset pipeline (Unity Personal or Godot 4 + GDScript, Blender, Kenney & Poly Haven CC0 assets, Mixamo animations, verified commercial sound libraries).
- Replaced automated AI 3D asset generation (Meshy/TRELLIS) and Thermion/Filament Flutter rendering strategy as the foundation for the final game. Retained Go backend, Python ML/trait engine, writing, and season schemas.
- Instituted the 3-scene proof-of-concept pipeline (Bedroom, Street/Bus Stop, Café/Shop) to prove art direction with external testers ("this feels like a real place") before scaling to the remaining 17 scenes across 5 reusable environments.
- Files: `docs/03_Product_Requirements.md`, `docs/05_Technical_Architecture.md`, `docs/06_Tech_Stack.md`, `docs/10_Roadmap_Milestones.md`, `docs/13_Agent_Change_Log.md`.
- Flags: none (documentation and strategy update).

### 2026-06-16 · Antigravity · Performance budgeting & automatic 2D fallback (T-PERF-200)
- **T-PERF-200:** implemented performance tier profiling and automatic degradation to the 2D path.
- Added `PerformanceManager` detecting low-end native environments (cores < 4) and mobile web browsers to route them to the low-end performance tier.
- Bypassed 3D asset downloads and scene manifest loading completely on low-end platforms, falling back directly to the 2D parallax/atmospheric rendering.
- Scaled particle count/density in `AtmosphericBackdrop` based on the performance tier multiplier (0.5 for mid-tier, 0.0 for low-tier).
- Files: `apps/client/lib/features/vignette/backdrop/performance_manager.dart`, `apps/client/lib/features/vignette/assets/asset_provider.dart`, `apps/client/lib/features/vignette/backdrop/atmospheric_backdrop.dart`, `apps/client/test/features/vignette/performance_manager_test.dart`.
- Flags: none new.

### 2026-06-16 · Antigravity · Native viewport polish & full-matrix support (T-CLIENT-200)
- **T-CLIENT-200:** implemented full-fidelity scene composition transformations on the native Thermion viewport, applying the resolved world matrix directly to assets.
- Added a custom `BoundedOrbitInputHandlerDelegate` mapping camera rig bounds (azimuth/polar angles, zoom limits, and zoom activation toggle) to the Filament viewer.
- Added check for the OS "reduce motion" preference (`MediaQuery.maybeOf(context)?.disableAnimations`) to disable orbit interactive controls dynamically.
- Files: `apps/client/lib/features/vignette/backdrop/three_d_viewport_io.dart`.
- Flags: none new. Real generation stays gated by Meshy/youth-safe restrictions.

### 2026-06-11 · Claude Code · Renderer consumes VignetteScene manifests (T-CLIENT-201 cont.)
- **T-CLIENT-201:** wired both viewports to consume `content/scenes/**`, generalizing the single-axis parallax composition into authored 3D placement. New pure-Dart `scene_models.dart` projects the `VignetteScene` schema and resolves each node's **world matrix** from its local TRS + anchor chain (cycle/missing-anchor safe). `AssetSceneLoader.loadScene` places every ready asset by that matrix and carries the **bounded camera rig**; `assetSceneProvider` prefers the scene and falls back to the parallax backdrop (then the 2D atmospheric layer) when no scene resolves — no regression for un-authored vignettes.
- **Web (unit-tested):** the GLB composer now bakes each asset's column-major world matrix into its wrapper `node.matrix` (was Z-only); `<model-viewer>` orbit/min/max + radius are derived from the rig (`phi = 90 − polar`), zoom stays disabled unless the scene enables it. **Native:** applies the world-matrix translation + frames the camera from the rig (per-asset rotation/scale + bounded-orbit clamp deferred to on-device T-CLIENT-200).
- Bundled `content/scenes/**` into the client (`make client-content-sync`, `pubspec.yaml`). Added `scene_models_test.dart` (TRS/anchor math + projection) and `scene_loader_test.dart`; updated `glb_scene_composer_test.dart` for the matrix API. Flutter not runnable in this env — relied on faithful additive edits + VM unit tests; CI runs analyze/test.
- Files: `apps/client/lib/features/vignette/{scene_models.dart,scene_provider.dart,assets/{asset_models.dart,asset_cache.dart,asset_provider.dart},backdrop/{glb_scene_composer.dart,three_d_viewport_web.dart,three_d_viewport_io.dart}}`, `apps/client/test/features/vignette/{scene_models_test.dart,scene_loader_test.dart,glb_scene_composer_test.dart}`, `apps/client/pubspec.yaml`, `Makefile`, `13`.
- Flags: none new. Real generation still gated — Meshy key + spend cap (#11), scene-level QA/safety/youth-safe (#7/#12). Not activated. Scene `asset_id`s remain authored in lockstep (the loader skips ids absent from the asset manifest, so today only ready assets render).

### 2026-06-11 · GitHub Copilot · Scene-composition schema + all 20 season-001 scenes (T-CONTENT-200)
- **T-CONTENT-200:** added `VignetteScene` schema (`vignette_scene.schema.json`) — one environment + placed props with transforms/anchors, scene-level lighting, and a **bounded camera rig** (look-at, default framing, azimuth/polar bounds, optional disabled zoom). Authored **all 20** season-001 vignettes as scenes (`content/scenes/season-001/scenes.manifest.json`), not 3.
- **`make validate-scenes`** + `--only scenes`: schema validation plus rules JSON Schema can't express (one scene per vignette, unique node ids, anchors must reference an existing node, camera rig internally consistent). Verified it **fails closed** on a tampered scene; added a validator unit test. Full `validate-content` and all 9 validator tests pass.
- Trait vectors unaffected by construction: `make replay` reads only `content/seasons` (scenes are presence-only and never fed to the trait engine).
- Files: `packages/content-schema/{vignette_scene.schema.json,index.js,README.md}`, `content/scenes/season-001/scenes.manifest.json`, `tools/content-validator/{bin/validate.js,test/validate.test.js,README.md}`, `Makefile`, `13`.
- Flags: none directly (additive content + validator). Real generation still gated — Meshy key + spend cap (#11), scene-level QA/safety/youth-safe (#7/#12). Not activated. Scene `asset_id`s are authored in lockstep and not cross-checked (matches the backdrop convention).

### 2026-06-11 · GitHub Copilot · Native orbit (T-CLIENT-200) + reconcile/enqueue entrypoint
- **T-CLIENT-200:** the native Thermion viewport is now explorable — wraps the scene in `ThermionListenerWidget` with `DelegateInputHandler.fixedOrbit`. Orbit is an enhancement that **falls back to a static render** if the handler can't be created, so it can't break the existing path. Compiles (`dart analyze`); on-device feel + bounding (clamp azimuth/polar, disable zoom) remain to validate on hardware.
- **Reconcile/enqueue entrypoint (T-ML-052):** `reconcile_main.py` + `make dev-asset-reconcile` load the Season manifests, diff desired-vs-ready, and publish missing/failed jobs through the `AssetSubmissionService` spend-cap chokepoint. `--list-only` (no DB/NATS) and `--dry-run` modes. ruff + mypy clean; `--list-only` validated on season-001.
- Files: `apps/client/lib/features/vignette/backdrop/three_d_viewport_io.dart`, `services/ml-py/app/services/asset_gen/reconcile_main.py`, `Makefile`.
- Flags: real generation still gated — Meshy key + spend cap (#11), scene-level QA/safety/youth-safe (#7/#12). Not activated.

### 2026-06-11 · GitHub Copilot · Web composed scenes (T-CLIENT-201) + gated Meshy
- **T-CLIENT-201:** added a pure-Dart GLB **scene composer** (`glb_scene_composer.dart`) that merges a vignette's layer GLBs into one composed scene (each placed by parallax Z) and wired it into the web viewport, so web renders the **full** scene — not a single object. Bails safely to the first asset for GLBs it can't merge losslessly (Draco/meshopt/textures/multi-buffer). VM unit-tested (4 tests).
- **Meshy (T-ML-200) wired as gated/not-activated:** `make dev-asset-worker-meshy` refuses to start unless **both** `MESHY_API_KEY` and `ECHO_ASSET_GEN_PERIOD_CAP > 0` are set, so paid generation can never run uncapped.
- **T-CLIENT-200 deferred** (native orbit needs on-device validation; API pointer recorded).
- Files: `apps/client/lib/features/vignette/backdrop/{glb_scene_composer.dart,three_d_viewport_web.dart}`, `apps/client/test/features/vignette/glb_scene_composer_test.dart`, `Makefile`.
- Flags: Meshy remains gated (#11) — not activated.

### 2026-06-11 · GitHub Copilot · Game-first re-sequencing + this change log
- Re-sequenced so **the whole game is built and signed off before** monetization/accounts/sharing/B2B: added the authoritative *Build order — the game comes first* and the **Game-Complete** gate (`10`), the *Build priority* table (`03`), the build-order directive (`07`), and pulled the explorable-3D milestone (**M6**) into **Phase G**. Annotated M2/M3/M4 and `F-AUTH-001`/`F-MONEY-001` as deferred.
- Added this file (`13`) and made maintaining it a binding agent rule.
- Docs/files: `03`, `07`, `10`, `13`, `AGENTS.md`.
- Flags: none (planning/sequencing only; no escalation areas touched).

### 2026-06-11 · GitHub Copilot · Vision pivot → explorable 3D vignettes
- Founder-approved product change: vignettes become **explorable 3D scenes** (calm, bounded *Monument Valley*-style dioramas; **Thermion/Filament**, not Unity). Updated `01`, `03` (`F-CORE-007`), `04` (interaction model), `05` (scene composition + web parity), `06` (Thermion role), and added milestone **M6** to `07`/`10`.
- Flags: ⚠️ operational gates await human sign-off — paid generation budget for Meshy (#11); scene-level QA/safety/brand + youth-safe review (#7/#12).

### 2026-06-11 · GitHub Copilot · Local 3D dev: generation, serving, explorable web viewport
- Fixed why no 3D rendered locally: the **web viewport** now creates `<model-viewer>` directly (the `model_viewer_plus` embedding wasn't painting) and is **explorable** (bounded drag-to-look; reduce-motion → still).
- Added a manifest-driven **dev asset generator** (`apps/client/tool/gen_dev_assets.py` — distinct GLB per asset), a CORS **dev CDN** (`apps/client/tool/dev_asset_cdn.py`), and `make` targets `gen-dev-assets` / `dev-asset-cdn` / `client-3d` / `dev-3d`. The web debug store now prefers the CDN over the bundled placeholder.
- Files: `apps/client/lib/features/vignette/backdrop/*`, `.../assets/asset_file_store_stub.dart`, `Makefile`, `apps/client/README.md`, `.gitignore`.
- Flags: none (debug-gated client changes; production rendering unchanged with the flag off).

### 2026-06-11 · GitHub Copilot · asset-gen failure observability
- Surfaced the real provider failure reason in `AllAssetGenProvidersFailedError` and the routing warning (previously hidden in `extra=`) after the asset worker looped on TRELLIS failures.
- Files: `services/ml-py/app/services/asset_gen/errors.py`, `routing.py`.
- Flags: none.

---
