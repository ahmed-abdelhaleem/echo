# Free assets for three new places: Red Sea city, Siwa oasis, Stockholm in winter

Survey date: 2026-12-23. Only metadata was read. Sources: the Poly Haven public API (`/assets`, `/info/{id}`, `/files/{id}`) and the Microsoft-Rocketbox GitHub tree (`git/trees/master?recursive=1`, 4027 entries, not truncated). Nothing was downloaded except Rocketbox's own overview sheet (`Docs/all.pdf`), which was used to check the clothes. All requests used a generic User-Agent.

## 1. Budget and how sizes were estimated

- `public/` is 78 MB now: people 42 MB (of which `clips.bin` is 21.9 MB), props 25 MB, materials 11 MB. Hard cap 100 MB, so about **20 MB** is left for new work.
- The repo has a converter only for people (`tools/convert-people.mjs`: FBX to GLB with no textures, clips appended with `--append`). Props and materials were converted by hand: GLB with `EXT_texture_webp`, materials as `<id>_{color,normal,arm}.webp` at 1024 px. A small converter for Poly Haven glTF/JPG would have to be written. If it needs `sharp`, `@gltf-transform/*` or `cwebp`, that is a new top-level dependency and has to be justified (AGENTS.md). The machine has no `cwebp` or `magick`. One way around it is to encode WebP in the Playwright Chromium the tools already use.
- The conversion ratios below are measured on the existing files:
  - **Material set** (1k diff + nor_gl + arm JPG, converted to three 1024 WebP): about **0.42 x download**. For example asphalt_02 went from 2.27 to 1.11 MB and cobblestone_square from 1.48 to 0.68 MB. At 512 px it is about 0.13 x.
  - **Prop** (Poly Haven 1k glTF): about **bin + 0.15 x textures**. For example painted_wooden_bench went from 1.99 to 0.32 MB and wicker_basket_01 from 2.73 to 0.86 MB. Scanned meshes over about 30k triangles need decimating first.
  - **Rocketbox person**: the GLB is about 0.4 to 0.6 MB, plus 4 or 5 WebP at 1024. That makes about **1.1 MB** per body (existing average 1.05 MB).
  - **Rocketbox animal**: the FBX is 0.3 MB, plus 2 maps, so about **0.5 MB**.
  - **Clip**: frames x 81 bones x 8 B + root/travel, which is about **672 B per frame at 30 fps**. Frames are estimated from the FBX size as `0.2 x (KB - 800)`. This was fitted on the 80 clips already in `clips.json`.
- Every converted figure is an estimate, give or take about 25%. Check the real numbers after converting, with `du -sh public` and `node tools/check-assets.mjs`.

## 2. MUST list (about 19.3 MB converted)

### 2a. Materials (Poly Haven, CC0)

The three source maps for each id are:
`https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/<id>/<id>_diff_1k.jpg`, `..._nor_gl_1k.jpg` and `..._arm_1k.jpg`.
All three exist for every id below; this was checked through `/files/<id>`.

| id | Place | For | Real tile size | Download MB | Converted MB |
|---|---|---|---|---|---|
| sand_03 | Red Sea, Siwa | Dry beach sand, and close-up dune sand. Wet sand is the same texture with the existing wet-ground shader (darker, glossier) | 2.0 m | 2.18 | 0.92 |
| coral_ground_02 | Red Sea | Reef flat and rocky shore. Porous coral-limestone with gravel; also seen through shallow water | 2.0 m | 2.35 | 0.99 |
| white_stucco | Red Sea (and Siwa, tinted) | Whitewashed city walls; with `grey: true` plus a colour it gives ochre, blue or pink houses | 2.0 m | 1.81 | 0.76 |
| wood_peeling_paint_weathered | Red Sea | Rough wood of fishing boats with flaking paint, under the code-made hulls in `town-land-boats.ts`; also kiosks and shutters | 0.76 m | 2.27 | 0.95 |
| palm_bark | Red Sea, Siwa | Trunk of the code-made palms. 512 px is enough | 1.86 m | 2.76 | 0.36 (512) |
| aerial_beach_01 | Siwa | Wind ripples over 30 m; the large-scale dune surface of the Great Sand Sea, blended with sand_03 up close | 30 m | 0.57 | 0.24 |
| clay_block_wall | Siwa | Kershef: rough, lumpy, cracked salt-and-mud walls of Shali and the old houses | 2.0 m | 2.88 | 1.21 |
| mud_cracked_dry_03 | Siwa | Edge of the dry salt lake; with `grey: true` and an off-white tint it is the **salt crust** (polygon cracks) | 1.5 m | 3.16 | 1.33 |
| white_sandstone_bricks | Siwa (and Red Sea) | Limestone blocks: Oracle temple, rim of Cleopatra's spring, the old coral-stone port houses | 2.0 m | 1.53 | 0.64 |
| snow_02 | Stockholm | Fresh powdery snow on roofs, parks and the ice | 2.0 m | 1.50 | 0.63 |
| snow_01 | Stockholm | Trampled snow with footprints and trail ruts; paths, the market and the edge of the rink | 2.0 m | 1.87 | 0.79 |
| knitted_fleece | Stockholm (garments) | Normal and arm maps only, for code-made knitted hats, scarves and mittens | 0.27 m | 3.22 | 0.15 (512, no colour map) |
| **Subtotal** | | | | **26.1** | **8.97** |

### 2b. Props (Poly Haven, CC0, 1k glTF; URL `https://dl.polyhaven.org/file/ph-assets/Models/gltf/1k/<id>/<id>_1k.gltf` plus the files it includes)

| id | Place | For | Triangles | Download MB | Converted MB |
|---|---|---|---|---|---|
| plastic_monobloc_chair_01 | Red Sea, Siwa | The white plastic café chair seen all over Egypt; the corniche ahwa and the beach. Sits with the existing sit clips | 3.4k | 1.95 | 0.39 |
| food_pomegranate_01 | Red Sea, Siwa | Market goods; can be picked up and given (pomegranates are a winter fruit in Egypt) | 8.1k | 0.61 | 0.26 |
| ceramic_pot | Siwa | Lidded clay jar for water and olives in the gardens; something to lift and carry | 3.6k | 1.64 | 0.32 |
| stone_fire_pit | Siwa | Night fire at the desert camp below the dunes, with tea; people sit on the ground around it | 3.9k | 2.54 | 0.47 |
| barrel_stove | Stockholm | Fire barrel by the rink and the Christmas market, where people warm their hands | 11.4k | 2.15 | 0.55 |
| street_lamp_02 | Stockholm | Wall-mounted iron lamp for the Gamla stan lanes | 20.3k | 1.87 | 0.73 |
| namaqualand_boulder_04 | Siwa | Desert boulder, instanced around Gebel Dakrour and the dune edge. Decimate from 111k to about 25k triangles | 111k | 3.72 | 0.66 (after decimation) |
| **Subtotal** | | | | **14.48** | **3.38** |

### 2c. People (Rocketbox, MIT; raw URL `https://raw.githubusercontent.com/microsoft/Microsoft-Rocketbox/master/<path>`)

Download only the `.fbx` and the color, normal and opacity TGAs. Skip `*_specular.tga`, `*_wrinkle*`, `*_facial.fbx` and the `.max` sources, as the existing pipeline does.

| Body | Place, role | Clothes as shipped | Files (under `Assets/Avatars/...`) | Download MB | Converted MB |
|---|---|---|---|---|---|
| Male_Adult_21 | Siwa elder, Red Sea fisherman or ahwa owner | White ankle-length thobe, Gulf keffiyeh. **The keffiyeh is its own material** (`m251_keffiyeh_*`). Drop it in conversion and add a code-made white skullcap or turban (imma); the result reads as a white galabeya | `Adults/Male_Adult_21/Export/Male_Adult_21.fbx`, `Adults/Male_Adult_21/Textures/m251_{body,head}_{color,normal}.tga` | 50.8 | 1.1 |
| Male_Adult_14 | Ordinary middle-aged city man (Red Sea) | Grey shirt, khaki trousers, balding | `Adults/Male_Adult_14/Export/Male_Adult_14.fbx`, `.../Textures/m012_{body,head}_{color,normal}.tga` | 50.8 | 1.1 |
| Female_Adult_10 | Woman in the Red Sea city or Siwa | Black long khimar or abaya, face uncovered; common in Egypt | `Adults/Female_Adult_10/Export/Female_Adult_10.fbx`, `.../Textures/f201_{body,head}_{color,normal}.tga`, `f201_opacity_color.tga` | 51.4 | 1.1 |
| Female_Child_02 | Girl (beach, market, oasis) | Long green dress, headscarf | `Children/Female_Child_02/Export/Female_Child_02.fbx`, `.../Textures/cf011_{body,head}_{color,normal}.tga` | 50.8 | 1.1 |
| **Subtotal** | | | | **203.8** | **4.4** |

Bodies already in the game cost nothing more and suit the new places:
- **Female_Adult_06** (`town_b`: long olive tunic over trousers, white headscarf). This is the everyday Egyptian woman, and it is already shipped.
- Male_Adult_05 (`fisher`: vest): a Red Sea fisherman.
- Male_Adult_17 (`teen`: hooded windbreaker) and Male_Adult_18 (`town_c`: hoodie): Stockholm, with code-made hats and scarves.
- Every existing body can be given a different look by tinting its textures and adding code-made garments (section 5).

### 2d. Animals (Rocketbox, MIT)

| Body | Place | For | Files | Download MB | Converted MB |
|---|---|---|---|---|---|
| Camel_OneHump_01 | Siwa, Red Sea | Dromedary at the dune camp and the beach | `Assets/Animals/Camel_OneHump_01/Export/Camel_OneHump_01.fbx`, `.../Textures/dromedar_{color,normal}.tga` | 25.6 | 0.55 |
| Donkey_Grey_01 | Siwa | The donkey that pulls the karetta cart (the Siwa taxi); the cart is made in code | `Assets/Animals/Donkey_Grey_01/Export/Donkey_Grey_01.fbx`, `.../Textures/donkey_gray_{color,bump}.tga` | 25.5 | 0.50 |
| **Subtotal** | | | | **51.1** | **1.05** |

Animal caveats:
- The animals have their own rigs. `convert-people.mjs` expects the human `Bip01` skeleton and drops bones, so animals need their own path in the converter.
- The tree lists no animal animations, and whether the FBX files hold any is **unknown** until one is downloaded and checked with `tools/inspect-fbx.mjs`. Plan for a procedural gait in code: phase-offset leg swing, head nod, body bob.
- The donkey ships a bump map, not a normal map. Use it as a `bumpMap` or convert it.

### 2e. Clips (Rocketbox `Assets/Animations/...`, appended with `convert-people.mjs --append`)

| Clip | Path | For | FBX MB | Est. frames | Converted MB |
|---|---|---|---|---|---|
| m_invite_sit | `all_animations_max_motextr_static/m_invite_sit.max.fbx` | Greeting and hosting: "come, sit" (ahwa, Siwa garden, fire) | 1.59 | 158 | 0.11 |
| f_invite_sit | `.../static/f_invite_sit.max.fbx` | Same, women's motion | 1.78 | 196 | 0.13 |
| m_crouch_gestic | `.../static/m_crouch_gestic.max.fbx` | Talking while crouched: by the fire, on the beach, mending a net | 2.33 | 306 | 0.21 |
| m_work_table | `.../static/m_work_table.max.fbx` | Stallholder working at a counter: fish market, date seller, glögg stand | 2.41 | 321 | 0.22 |
| f_idle_dust_01 | `.../static/f_idle_dust_01.max.fbx` | Brushing sand or snow off clothes | 1.69 | 179 | 0.12 |
| m_idle_dust_01 | `.../static/m_idle_dust_01.max.fbx` | Same | 1.83 | 207 | 0.14 |
| f_idle_breathe_01 | `.../static/f_idle_breathe_01.max.fbx` | Deep breath (sea air, cold), paired with a code-made breath plume | 1.38 | 116 | 0.08 |
| m_idle_breathe_01 | `.../static/m_idle_breathe_01.max.fbx` | Same | 1.40 | 119 | 0.08 |
| m_idle_shake_arms_01 | `.../static/m_idle_shake_arms_01.max.fbx` | Shaking off the cold; base layer for "warming hands" | 1.65 | 169 | 0.11 |
| f_idle_shake_arms_01 | `.../static/f_idle_shake_arms_01.max.fbx` | Same | 1.66 | 172 | 0.12 |
| m_run_neutral_01 | `all_animations_max_motextr_xy/m_run_neutral_01.max.fbx` | Children and adults running on the beach, toward a sled hill | 0.87 | ~22 | 0.02 |
| f_run_neutral_01 | `.../xy/f_run_neutral_01.max.fbx` | Same | 0.88 | ~22 | 0.02 |
| m_documents_take | `.../static/m_documents_take.max.fbx` | Hand-over gesture: giving goods or a glass of tea; base for pouring with hand IK (`f_documents_take` is already in the game) | 1.73 | 187 | 0.13 |
| **Subtotal** | | | **21.2** | | **1.49** |

### MUST total

| Group | Download MB | Converted MB |
|---|---|---|
| Materials (12) | 26.1 | 8.97 |
| Props (7) | 14.5 | 3.38 |
| People (4) | 203.8 | 4.40 |
| Animals (2) | 51.1 | 1.05 |
| Clips (13) | 21.2 | 1.49 |
| **Total** | **316.7** | **19.29** |

That gives `public/` about 97 MB, under 100 MB but with little slack. If the real numbers come out high, cut in this order:
1. white_sandstone_bricks: tint the existing beige_wall_001 or painted_plaster_wall instead (saves 0.64 MB).
2. coral_ground_02 at 512 px (saves about 0.65 MB).
3. One of the two dust clips (saves about 0.13 MB).
4. Female_Child_02: tint an existing child and add a code-made headscarf (saves 1.1 MB).

The real reserve is `clips.bin` (21.9 MB), but changing existing clips (fps, trimming) touches every place and needs its own review.

## 3. NICE list (only if room is made)

Materials use the 1k JPG URL pattern above; props use the 1k glTF URL pattern.

| Asset | Source id or path | Place, for | Download MB | Converted MB |
|---|---|---|---|---|
| damp_beach_sand_02 | PH texture | Red Sea tidal sand (until then, shader wetness on sand_03) | 2.24 | 0.94 |
| coral_stone_wall | PH texture | Old coral-block houses and port walls (El Quseir style) | 2.70 | 1.13 |
| hexagonal_concrete_paving | PH texture | Corniche pavement (Egyptian interlock) | 2.63 | 1.10 |
| old_mosaic_floor | PH texture | Terrazzo (balat) floors of cafés and stairwells | 2.21 | 0.93 |
| clay_plaster | PH texture | Smoother lived-in Siwa house walls | 1.52 | 0.64 |
| reed_roof_03 | PH texture | Palm-frond and reed shade roofs (Siwa gardens, beach shades) | 2.15 | 0.90 |
| granite_wall | PH texture | Stockholm granite quay walls (until then, existing dark_rock tinted) | 2.68 | 1.13 |
| cobblestone_floor_09 | PH texture | Gamla stan setts (existing cobblestone_square works meanwhile) | 2.42 | 1.02 |
| yellow_plaster | PH texture | Ochre facades (existing painted_plaster_wall with `grey: true` plus a colour does the same) | 1.01 | 0.42 |
| weathered_plank_siding | PH texture | Falu-red wooden houses and boathouses, tinted | 1.65 | 0.69 |
| snow_03 | PH texture | Slush with mud at roadsides | 2.26 | 0.95 |
| asphalt_snow | PH texture | Snow-dusted streets (or a shader blend of snow_02 over asphalt_02) | 3.37 | 1.42 |
| wood_planks_grey | PH texture | Salt-grey jetty planks (Red Sea), boat decks | 0.54 | 0.23 |
| cotton_jersey, polar_fleece | PH texture (normal and arm, 512) | Galabeya cotton and fleece linings | 2.24, 2.40 | 0.15 each |
| Lantern_01 | PH model | Hurricane lantern to carry at night (Siwa gardens, boats); decimate the 34k triangles | 1.42 | about 0.45 |
| plastic_thermos | PH model | Tea thermos on the beach; coffee on the ice | 1.51 | 0.37 |
| lifebuoy | PH model | Corniche and jetty | 2.62 | 0.61 |
| lambis_shell | PH model | A shell to pick up on the reef flat (look, do not take; put it back) | 2.25 | 0.60 |
| food_lime_01 | PH model | Market (Egyptian limes) | 0.58 | 0.25 |
| sweet_potato, yellow_onion | PH model | Street-cart roasted sweet potato (a winter sight in Egypt), market | 1.77, 1.81 | 0.31, 0.39 |
| bananas | PH model | Market; 47k triangles, decimate | 2.48 | about 0.8 |
| dry_branches_medium_01 | PH model | Firewood for the camp; dead palm fronds on the ground | 3.25 | 0.89 |
| wild_rooibos_bush | PH model | Dry desert shrub; 77k triangles, decimate | 2.46 | about 0.6 |
| folding_wooden_stool | PH model | Stool at the stall or ahwa | 2.27 | 0.50 |
| brass_pot_02 | PH model | Tea and cooking pot by the fire | 1.41 | 0.29 |
| wooden_lantern_01 | PH model | Window candle lantern (Swedish Advent) | 3.77 | 0.79 |
| wooden_picnic_table | PH model | Stockholm park and market | 4.31 | 0.88 |
| modified_thermos | PH model | Glögg or coffee thermos | 2.33 | 0.66 |
| rubber_boots | PH model | By a Stockholm doorstep | 2.01 | 0.85 |
| plastic_crate_01 | PH model | Fish crates | 3.19 | 1.15 |
| wicker_basket_02 | PH model | Date baskets (wicker_basket_01 already ships and can be reused) | 3.06 | 0.82 |
| ocean_buoy, modular_wooden_pier | PH model | Harbour details; the pier is 85k triangles and 7.8 MB, too heavy as is | 3.03, 7.84 | 0.82, 3.4 |
| Delivery_Male_01 | RB `Assets/Avatars/Professions/Delivery_Male_01/...` (m112) | Stockholm: flannel shirt, beanie, boots | 50.8 | 1.1 |
| Female_Adult_04 | RB `Assets/Avatars/Adults/Female_Adult_04/...` (f004) | Stockholm: leather jacket, boots | 67.7 | 1.2 |
| Business_Female_02 | RB `Assets/Avatars/Professions/Business_Female_02/...` (f015) | Stockholm: wool blazer, turtleneck (wear a code-made coat over it) | 68.6 | 1.2 |
| Male_Child_01 | RB `Assets/Avatars/Children/Male_Child_01/...` (cm001) | Sledding child, with a code-made snowsuit shell | 50.8 | 1.1 |
| Sports_Male_01 | RB `Assets/Avatars/Professions/Sports_Male_01/...` (m021) | Swimmer in trunks, Red Sea | 50.8 | 1.1 |
| Male_Adult_15 | RB `Assets/Avatars/Adults/Male_Adult_15/...` (m204) | White long shirt over trousers with a skullcap. South Asian cut, so only for distant Siwa crowds; Male_Adult_21 without keffiyeh is closer to a galabeya | 50.8 | 1.1 |
| Goat_Brown_01, Bird_Chicken_Brown_01, Bird_Sparrow_01 | RB `Assets/Animals/...` | Siwa gardens, sparrows in all three places | 25.5, 6.5, 7.5 | 0.5, 0.25, 0.25 |
| Bird_Duck_Male_01 / Female_01 | RB `Assets/Animals/...` | Ducks on open water by Stockholm's quays | 6.5 each | 0.25 each |
| Horse_Brown_Saddle_01 | RB `Assets/Animals/...` | Beach horse rides on the Red Sea | 27.2 | 0.6 |
| m_wave_02, f_wave_02 | RB `.../static/` | More waves (m_wave_01 and f_wave_01 already exist) | 1.97, 2.41 | 0.16, 0.22 |
| f_crouch_gestic, f_work_table | RB `.../static/` | Women's versions | 4.21, 4.88 | 0.46, 0.55 (trim to 10 s: 0.2 each) |
| m_cheer_03, f_cheer_03 | RB `.../static/` | A cheer at the rink or a goal on the beach | 1.79, 1.51 | 0.13, 0.10 |
| m_dancing_neutral, f_dancing_neutral | RB `.../static/` | Siwa celebration, beach music (trim to 8 s) | 3.93, 4.44 | 0.42, 0.49 |
| m_trolley_idle | RB `.../static/` | Standing behind a hand cart (sweet potato or koshary cart) | 5.32 | 0.61 (trim) |
| f_umbrella_idle_01 | RB `.../static/` | Holding an umbrella against sun or snow; the umbrella is made in code | 5.30 | 0.60 (trim) |
| m_gestic_thoughtful_01, m_gestic_listen_accept_02 | RB `.../static/` | Thinking, nodding | 2.72, 1.29 | 0.26, 0.07 |
| goegap, frozen_lake HDRI | PH `hdri/1k/*.hdr` | Only if a reflection probe ever needs a real sky. The sky is made in code (`town-sky*.ts`), so probably never | 1.36, 1.49 | same |

## 4. What does not exist in either source (frank list)

**Poly Haven**
- No palm model of any kind. `island_tree_0x` is a gnarled coastal tree of 3.7M polygons, not a palm.
- No olive tree, no date clusters.
- No conifer usable on the web: fir_tree_01 is 487 MB and pine_tree_01 is 958 MB at 1k; even fir_sapling is 25 MB.
- No small fishing boat or felucca: ship_pinnace is a 21 MB colonial ship with rigging, and the dutch_ship models are large sailing ships.
- No ice texture, no salt-crust texture, no real mud brick (clay_block_wall is the closest), no Egyptian tiles.
- No fanous (Ramadan lantern); brass_diya_lantern is Indian.
- No skates, sleds, Christmas-market stalls or market goods beyond the fruit and vegetables listed. No coral as a model, no seagrass, no fish.

**Rocketbox**
- No galabeya as such: Male_Adult_19 and 21 are Gulf thobes with keffiyeh, Male_Adult_15 is a shalwar kameez.
- No winter coat, parka, scarf, knitted hat or mittens. Delivery_Male_01 has a beanie and a flannel shirt, nothing warmer.
- Headscarves exist only on Female_Adult_06 (already shipped), Female_Adult_10 and Female_Child_02.
- **Female_Adult_16 is an Afghan blue chadri (full face cover). It is not Egyptian dress, so do not use it** as a stand-in for the Siwan tarfottet, which is a draped grey-blue shawl and should be made in code.
- Swimwear is limited to Sports_Male_01 (trunks) and Sports_Female_01 (bikini). The bikini is not right as a default for a public Egyptian beach in winter; use code-made modest swimwear, or no swimmers except the trunks.

**Animations missing from all 417 clips**
- Swimming, floating, wading
- Skating or any glide
- Sitting on the ground (cross-legged or legs out)
- Carrying on the head or carrying a heavy load while walking
- Warming hands
- Pouring
- Handshake, hug, cheek kiss
- Sledding, throwing a snowball, digging in sand
- Riding a camel, donkey or horse, or driving a cart

The only things close are the crouch clips, hold_bag, trolley_idle, invite_sit, wave and drink.

## 5. What has to be made in code, and how

The town already does this: trees in `town-land-trees.ts` (painted leaf cards, kinds such as pine and birch), boats in `town-land-boats.ts`, cloth settled at load time in `world/cloth.ts`, canvas textures through `painted()`, and grip and hand IK in `character/`. New things should reuse that machinery.

**Vegetation**
- **Date palm, doum palm, Washingtonia.** A new `TreeKind` 'palm'. The trunk is a tapered, slightly curved tube with palm_bark and a leaf-scar ring pattern in the normal map. The crown is 15 to 30 frond cards: a painted pinnate leaf on a bent strip of 6 to 8 segments, arched and drooping, with dead fronds hanging as a skirt. Dates are instanced amber spheres under the crown. Doum palms fork in two.
- **Olive trees** (Siwa): the 'lime' or 'apple' shape with narrow grey-green leaves and a gnarled, twisted trunk.
- **Snowy conifers and bare birches** (Stockholm): the existing 'pine' and 'birch' kinds. For pines, add white snow caps on the top faces of the cards (an upward-normal mask in the shader). For winter, birches get a bare branch skeleton and no leaf cards.

**Water, ground and buildings**
- **Ice**: MeshPhysicalMaterial with low roughness and clearcoat, snow_02 normal at 0.2, and a canvas-painted crack and scratch layer. Skate marks are painted into a CanvasTexture as people glide.
- **Salt**: mud_cracked_dry_03 with `grey: true` and an off-white tint, plus a shader sparkle. The salt-pool water of Siwa is turquoise and shallow, with a white rim.
- **Kershef buildings** (Shali): rounded, slumped massing (RoundedBox, noise-displaced edges) with clay_block_wall, palm-log beams sticking out, small windows. Siwan houses add whitewashed or ochre white_stucco, palm-frond roofs and doors.
- **Felucca and Red Sea fishing boats**: new liveries and hull shapes in `town-land-boats.ts` (high bow, blue and white with an eye motif, outboard motor), using wood_peeling_paint_weathered. A felucca needs a lateen sail, which is a cloth sheet pinned to a spar.

**Small things**
- **Market goods**: dates, olives, oranges, mandarins, bread (aish baladi discs), spices in cones, sacks (hessian is in the library if wanted). Stockholm: saffron buns, gingerbread, glögg cups.
- **Fanous and Swedish Advent star**: small extruded polyhedra with emissive coloured panels.
- **Karetta** donkey cart, **sled**, **kick-sled (sparkstötting)**, **skates**: boxes, tubes and runners built with `slab()`. They can be ridden like the existing bicycle.
- **Snowfall, sea spray, sand haze, breath plumes**: GPU points, like `street-rain.ts`.

**Motion**
- **Swimming and floating**: a new locomotion mode, as the car and bike are. The body is laid horizontal on the water plane. Hips and spine follow a procedural cycle, and the arms and legs run through the existing IK (`solveTwoBone`) toward targets that move along a breaststroke path. Floating is the same pose with sinusoidal bob and drift.
- **Skating**: the walk clip at a lower rate and a forward lean, with the feet sliding forward during push-off. This **breaks README rule 1 ("Feet stick")** on purpose, so it needs an explicit exemption for ice in the foot-planting code and in `playtest.mjs`.
- **Sitting on the ground**: start from `*_crouch_in`, then a sit pose that drops the pelvis to ground height and IK's the legs crossed or straight. Rocketbox has no clip for this.
- **Warming hands**: the shake-arms or breathe clip with both hands IK'd to points 25 cm above the barrel rim, palms down, and a small rub oscillation.
- **Pouring**: grip the teapot or thermos with the existing hand system, then tilt the held item about its spout axis while the other hand holds the glass. A particle stream gives the liquid. This keeps rule 2: the object follows the palm.

## 6. How to make a garment in code on the existing skeleton

Every body has the same `Bip01_*` skeleton (Person keeps `byName`). Use three tiers, cheapest first.

1. **Rigid accessories parented to a bone.** Used for knitted hats, skullcaps, turbans, earmuffs and sunglasses, attached to `Bip01_Head`, and for a scarf collar or neck ring on `Bip01_Neck`.
   - Build the shape from LatheGeometry or Tube: a beanie is a lathe with a folded brim; the imma is a tube wound around the head.
   - Material: knitted_fleece normal with a colour, or rough_linen for cotton.
   - Size it from the head bone's bounds in bind pose. For heads with hair, hide the hair or opacity mesh (or shrink it) so it does not poke through.

2. **Skinned shell garments.** Used for the galabeya, coat, parka, long skirt, headscarf over the shoulders and the Siwan tarfottet.
   - **Shape:** generate the shell in bind pose around the body, either as a lathe or loft through the chest, waist, hips and hem. Alternatively, inflate the body mesh's own torso vertices along their normals by 1.5 to 3 cm and cut out the region you need.
   - **Skin weights:** for each shell vertex, copy `skinIndex` and `skinWeight` from the nearest body vertex in bind pose. A brute-force pass at load, or a grid, is fine at about 3k vertices.
   - **Long robes and skirts:** below mid-thigh, blend the weights toward an even mix of left thigh, right thigh and pelvis, rising to that mix at the hem. That keeps the robe from splitting between the legs as the walk swings them.
   - **Binding:** create a `SkinnedMesh` and call `bind(sameSkeleton, bodyBindMatrix)` so it deforms with every clip and with the IK.
   - **Hiding the body underneath:** stop poke-through with a per-vertex "covered" flag on the body. Have the body shader discard or shrink covered vertices; put the body texture's alpha in a mask where the covered regions are known; or simply tint the covered body area to the garment colour.
   - **Sway:** optional. Add a hem-ring verlet pass on top, like `cloth.ts` but every frame, limited to the hem row of about 24 to 32 points, for walking sway on robes and coats.

3. **Retexturing what exists.**
   - Repaint the body colour map on a canvas at load, as `painted()` does. Examples: Male_Adult_21's white thobe turned into a grey, brown or striped winter galabeya; any jacket turned into a different coat colour; a striped scarf painted over the neck area.
   - This costs no geometry. Use it for crowds and the other tiers for main characters.

The headscarf (tarha, khimar) is a tier 2 shell made from a sphere cap over the hair plus a drape to the shoulders, weighted mostly to Head and Neck. A tier 3 tint is enough at a distance.

## 7. Cultural notes for the content team

- Red Sea city in mild winter: men in shirts and trousers, sweaters, light jackets, some in galabeyas. Women in long tunics or abayas, most with headscarves, some without, with no uniform look. Tourists on the beach in ordinary swimwear, kept to the beach and hotel side.
- Siwa: men in white galabeya and sirwal with a white skullcap or scarf. Women in public are few and usually wear the tarfottet shawl outdoors. Show them with care and never as scenery. The town speaks Siwi (a Berber language) as well as Arabic.
- Stockholm in winter: daylight is only about 6 hours. Lights in windows, Advent stars, people bundled up. Skating on natural ice (Kungsträdgården has an artificial rink). Fika, glögg and lussekatter.
- None of these needs a timer or score. The skating rink, the fire, the ahwa and the camp are all places to "just be" near others.

## 8. Things to escalate or confirm before converting

- A converter for Poly Haven assets plus decimation may need a new devDependency (`@gltf-transform/*`, `meshoptimizer`, `sharp`). Per AGENTS.md this needs a justification and human review.
- Changing foot-planting for skating changes a rule stated in the README. That is a design decision for the owner.
- Add every new asset to `CREDITS.md`: Poly Haven CC0 rows, Rocketbox MIT rows for the bodies, plus the animals with their role names.
- After converting, run `node tools/check-assets.mjs`, `du -sh public` (must stay under 100 MB), and the three package checks.
