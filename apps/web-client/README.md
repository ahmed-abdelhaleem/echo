# Echo web client

One evening as Noor in Harbor, an open town by the sea, walked and driven through freely: afternoon in the town, her bedroom, the town at night, Harbor Street, Saffron Café, and the town past midnight. Along the way there are optional moments with people, which can be joined, answered, or walked past. Built with Three.js and TypeScript, played in a browser.

## Play it

```bash
pnpm install
pnpm --filter @echo/web-client dev
```

Then open http://localhost:5180. It needs WebGL 2.

### Journeys

The title offers four journeys, each a day of its own with its own save, pictures and ending.

| Journey | You are | The day | The one thread through it |
|---|---|---|---|
| Harbor | Noor | Afternoon, evening and late night in a town by the sea | The evening described above |
| Marsa Sadaf, a town on Egypt's Red Sea | Yara | Morning, afternoon, night | Bring your father his breakfast in the boatyard; at night, walk home with him |
| Siwa, an oasis in Egypt's western desert | Omar | Morning, afternoon, night | Your grandfather's turn of the water; drive the Toyota over the dunes to the camp; pour the tea |
| Stockholm in winter | Saga | Low sun, blue hour, snow at night | Carry two thermos crates to your aunt's hut at the Christmas market; walk home through the snow |

Marsa Sadaf is an invented town. Siwa and Gamla stan keep their names, on maps much smaller than the real places. One open place is loaded at a time: starting another journey frees the one behind the title and builds the next, in the same page. To build a place, read `docs/journeys/api.md`; `docs/journeys/architecture.md` says why it is shaped as it is, and `docs/journeys/design.md` holds the stories and maps. The shared parts each have a page of their own at `/?lab=<name>` (dev builds only).

| Action | Keyboard and mouse | Touch | Gamepad |
|---|---|---|---|
| Walk, drive, ride | W A S D | Left thumb | Left stick |
| Hurry, handbrake | Shift | | Right trigger |
| Look | Mouse (click once), or arrow keys | Right thumb | Right stick |
| Use, get in or out of the car, on or off the bike | E, Enter or Space | Tap the button | A |
| Keep hold of something, horn or bike bell | F | Tap the button | Y |
| Reply to someone | 1, 2, 3 | Tap the reply | D-pad left, up, right |
| Journal and map, skip a part | J | Book button | Back |
| Menus | Arrow keys and Enter | Tap | D-pad or left stick, A (B goes back) |
| Pause and settings | Esc or P | II button | Start |

Noor's car waits on the street and her bicycle stands in a rack: E gets on, W pedals, S brakes, A and D steer, F rings the bell, and E gets off once it has stopped.

### Things to do in Harbor

Small things to do as often as you like. None is told back at the end and nothing is counted, apart from the pictures, which the ending shows.

| What | Where | How |
|---|---|---|
| Sit down | Any free bench or chair | E; move to get up |
| Skip stones | Top of the slipway | E takes a stone; hold E to draw back, let go to throw, E again lets go |
| Kick a ball | The park pitch, evening and late | Walk into it to dribble; E lines up and kicks |
| Play the piano | The square | E sits; 1 2 3 E F and the arrows play notes |
| Take a picture | Viewpoint, pier head, lighthouse, fountain | E; arrows aim, 1 and 2 zoom, E takes it |
| Feed the birds | Pigeons on the square in the afternoon, gulls by the pier later | E scatters crumbs (or shares the roll, or the apple core) |
| Look through the telescope | End of the pier | E puts a coin in; arrows turn it; it closes after 40 seconds |
| Buy an apple | The apple stall, afternoon | E chooses one; then eat it walking on, or keep it |

### Things to do in the new places

| Where | What |
|---|---|
| Marsa Sadaf | Swim and float in the lagoon, borrow a mask at the hut and look under at the reef; plane a plank for your father's boat; fly the kite; football on the sand; sahlab or karkadeh at the juice stand; pictures |
| Siwa | Drive the dunes; open and shut the water channel; float in the salt pool; climb the old fortress; pour tea at the fire; lie back under the stars; a date for the donkey; football; sit down; pictures |
| Stockholm | Skate on the rink (borrow skates at the window); sled down the slope; throw snowballs; warm your hands at a fire barrel; a cup of alcohol-free glögg; ride the winter boat; pictures |

### People to meet

Marsa Sadaf has 8 optional moments, Siwa 7 and Stockholm 8, besides each day's thread. Harbor has 24 optional moments, each found by walking, cycling or driving near it, or by a message on the phone. Four of them give the car or bicycle a purpose: three boxes to take across town for a stallholder, a lift for Walter, somebody stopped at the side of the coast road, and somebody practising a speech in the lay-by. None has a timer, a score or a right answer, and all can be left halfway.

Saying nothing and walking on is always an answer too, also in the three chapters: the last reply leaves the question open, and so does walking out of the bedroom or off Harbor Street. E skips ahead through what follows an answer. Something being looked at goes back when you walk away. Open a part directly with `?beat=afternoon|bedroom|evening|street|cafe|late`, or `sea-morning|sea-afternoon|sea-night`, `siwa-morning|siwa-afternoon|siwa-night`, `sth-day|sth-blue|sth-night` (dev builds only). Progress is saved in `localStorage` under `echo.save.v2` for Harbor and `echo.save.<journey>.v1` for the others.

If something fails to load or the graphics card is lost, a message offers to try again. On slow machines the picture quality steps down by itself, unless you chose one in the pause menu.

## How it works

| Folder | What it does |
|---|---|
| `src/character` | Motion capture, gait, foot planting, arm reach, fingers, gaze |
| `src/play` | Game flow, walking, camera, picking up and putting down, input, saving |
| `src/world` | Loading props and textures, collision, building walls, cloth, hero props |
| `src/places` | One file per place, all following the contract in `place.ts`; a folder for each new open place |
| `src/open` | What open places share: the build context, freeing a place, water, reef, sand, snow, trail marks, crowd, seats, plants, clothing, animals, fire, distant people, signs |
| `src/motion` | Swimming, floating, wading, skating, sitting on the ground |
| `src/drive` | Car, bicycle and traffic, with every place's roads handed in |
| `src/journeys`, `src/stories` | Each journey's chapters; the optional moments, by place |
| `src/render` | Bounced light, final picture, rain on glass, wet ground |
| `src/audio` | All sound, synthesised while playing |
| `src/story/text.ts` | Every line of story text |

Three rules make movement and handling believable. Please keep them:

1. **Feet stick.** A foot that carries weight is locked to the floor until it lifts. Bodies walk where they face and never glide sideways.
2. **The hand goes to the object.** An object does not move until the fingers have closed on it. From then on it follows the real palm, and it is released only when it is back on a surface. `HandlingReport` measures this every time.
3. **Light is computed.** Each place bakes its own bounced light when it loads, so objects and people sit in the same light.

## Checks

```bash
pnpm --filter @echo/web-client lint
pnpm --filter @echo/web-client test
pnpm --filter @echo/web-client build
```

With the dev server running (port 5180), automatic players check the game in a real browser. They need a Chromium installed by Playwright.

| Tool | What it does |
|---|---|
| `node tools/playtest.mjs [--lane=evening\|answers\|town]` | Walks the whole evening by key presses, both answers of each room, every hotspot, side places, skipping and restarting in the middle of things; checks bodies (2 cm into furniture walking, 4.5 cm while busy with the hands), hands, camera, bowing and squatting every frame |
| `node tools/controls-check.mjs [desk\|saves\|touch\|pad\|screens\|fail]` | Keyboard, touch and gamepad in real time, three lanes in one browser: replies, journal, driving, saved and broken games, HUD overlaps at five sizes |
| `node tools/story-check.mjs [id...] [--journey=id] [--ways=...] [--pictures]` | Meets every optional moment and activity of the town in several ways (three browsers). A moment still waiting for the player is reported as "waits"; only items stuck in the hands, hands that closed more than 3 cm from what they took, moments with nothing to answer, people in walls, on the road or in the player, and talking over each other fail. The scrape is set off as the car would |
| `node tools/closeup-check.mjs [bedroom\|cafe\|bookshop\|launderette] [--out=dir]` | Picks up everything that has a close look and counts how much of it the camera sees past the holder's own arms and head; under half is a failure |
| `node tools/silence-check.mjs` | In each chapter: leaving the question open, walking out on it, skipping ahead after an answer, and that playing a part again forgets the last answer |
| `node tools/bot-tour.mjs [--out dir] [--against dir] [--only beat,...] [--journey id]` | The same tour every build: each beat, the views the place lists (16 in the town) from free ground clear of parked cars, inside the bookshop and launderette, a pick-up per place and a short drive; frame time, draw calls and picture statistics, compared against an earlier run |
| `node tools/sound-check.mjs` | Renders every ambience, music bed, footstep, one-shot, the engine and the busker offline and measures them (the same random phrases every run) |
| `node tools/memory-check.mjs [--trips=3]` | Proves a place can be left and come back to: Harbor built twice in one page must be the same town to the millimetre after 600 frames, and three round trips through all four journeys must leave geometry and texture counts within 2%, shared materials unchanged and the JS heap within 15 MB |
| `node tools/place-check.mjs <journey>` | A new place against its budgets: load time, frame time, draw calls and triangles at every tour view of every stretch; every spot reachable on foot; nobody in a wall or on a road; the map covers every spot; every sign can be drawn |
| `node tools/playtest.mjs --journey=redsea\|siwa\|stockholm` | One of the new journeys from the first spawn to the ending by key presses, with a restart and a skip, under the same per-frame checks (and the blade and water-line rules while she skates or swims) |
| `node tools/smoke.mjs <dir> [beat...]` | Opens each beat once and takes its picture |
| `node tools/fps.mjs <beat> [w] [h]` | Frame time, draw calls and triangles at each quality |
| `node tools/play.mjs <out.jpg> <beat> -- <commands>` | Drives the game by commands and keeps a contact sheet |

Run `controls-check` and `story-check` one after the other: together they start too many browsers, and pages then fail to load in time.

## Not done yet

- The three answers and the moments' endings are recorded but not yet connected to trait scoring or the Portrait.
- Phones were only tried as a screen size in a desktop browser, never on a real phone. Packaged desktop apps are untested.
- The Arabic and Swedish lines and signs, and how life in Siwa is shown, have not been read by native speakers.
- Nobody has listened to the new places' sound; it is only measured.
- Rule 1 has one exception waiting for the owner's yes: on ice a blade that carries weight may glide along its own length (and only along it). Skating in Stockholm uses it.

Licences for every asset are in [CREDITS.md](./CREDITS.md).
