# Journeys: three new open places (design)

Status: design only, revised after the story review and the engine review; nothing in the repository was changed. Companion: `architecture.md` (same folder), which ends with the builders' orders.
Sources: `egypt.md`, `stockholm.md`, `assets.md`, `coupling.md` (same folder) and the engine as read on 2026-12-23.
Conventions as in Harbor: metres, +X east, +Z south, yaw 0 faces +Z, forward = (sin yaw, cos yaw). Sea and lake level is y = 0 unless said.
A position given for a door, window or counter is on the building's front, never in the lane: every such point below was checked against the lane widths given in each map section.

## 0. How the three places fit the story

Echo is "one fictional day, played as someone" (docs/04). Harbor is Noor's evening. Each new place is **another person's day in the same last week of December**, a *Journey*:

| Journey | Place | Whose day | Title on the card |
|---|---|---|---|
| harbor (exists) | Harbor | Noor | An evening in Harbor |
| redsea | Marsa Sadaf, a working town on Egypt's Red Sea | Yara, 20, a boat carpenter's daughter who minds her cousin's dive hut | A day by the Red Sea |
| siwa | Siwa oasis | Omar, 19, Siwan; works his grandfather's palm garden and drives visitors into the dunes | A day in the oasis |
| stockholm | Gamla stan, Stockholm | Saga, 18, last day at her aunt's hut on the Christmas market (23 December) | The shortest day |

Why locals and not a visitor: the moments are then seen from the host's side (Omar reads the Arabic sign the visitors cannot; Yara knows the fisherman being photographed). That removes the tourist gaze and most clichés at the root.

**Reaching them.** The title screen gets four cards in a row under the existing menu. Each card: eyebrow, title, one line, `Begin` or `Continue <stretch title>`. Nothing is locked; Harbor does not have to be finished or even started. Each journey has its own save, its own journal, its own pictures and its own ending screen ("Yara's day, told back"). The pause menu's "Quit to title" returns to the cards. The picture behind the cards is the place last played (Harbor the first time). The picture the player took last in a journey (camera activity) becomes that card's image, 320x180 JPEG, kept in the save. No cross-journey meta-plot, no unlocks.

**Rules that hold in all three** (owner's feedback, binding):
- Every moment is optional and can be dismissed from the journal. The one essential thread per stretch is a single walk or drive to a place, and `J` skips even that.
- Almost no stopping: lines float while the player walks, rides, swims or skates; replies are 1/2/3; people who want something walk along. **Anyone who walks, swims or skates with the player moves at the player's speed** and catches up with short trots; nobody sets a slower pace. A seated ride lasts at most 25 s and Space or E gets off at any time; getting off early is told back plainly ("You rode part of the way").
- Silence or leaving is an answer and is told back as plainly as the others.
- **No reply is the right one.** Each moment was checked for three things: no option makes the problem vanish at no cost, no option is unsafe or plainly unkind, and no reaction grades the player. People react with a neutral action or a plain line; nobody sighs, reddens, grumbles, draws away or praises.
- **No two moments share a shape.** Of the 23, three ask Yara, Omar or Saga to weigh in between two people (`sea-boat`, `sea-shift`, `sth-hat`); the others are an offer made to the player, a thing found, a small help asked, or a choice about the player's own time.
- Nobody bows, crouches or sits without a visible reason (tying skates, mending a net, letting air out of a tyre, picking a sandal out of sand). Counters, trestles and walls are at hand height on purpose.
- No timers, score, fail state, romance, weapons, alcohol pressure. The glögg is alcohol-free and says so. Endings state what was done, never what it means.
- Speech is English with a few everyday words of the place (Egyptian Arabic, Swedish) in Latin letters. Signs are in the real script, drawn with the browser's own text shaping (never letter by letter). **Siwi:** only the sourced words in `egypt.md` B9; no invented greetings; Siwans greet with *as-salamu alaykum*. Every Arabic, Siwi and Swedish string is reviewed by a native speaker before shipping.

Hour slots: the engine's `Hour` stays `golden | night | late` (daylight without lamps, lamps with people about, lamps with few people). Each stretch below names its slot; its actual sky, traffic count and car lights come from the place's own table per stretch.

---

## 1. Marsa Sadaf (journey `redsea`, place id `redsea`)

A compressed Red Sea town in the manner of Hurghada's old harbour side: fishing basin, fish market, mosque by the water, a boatyard, a public beach with a fringing reef you can swim to. Sea to the **east** (the sun rises out of it and sets behind the bare mountains in the west). Late December: 24 C by day, sea 23 C, a north wind that rises through the day.

### 1.1 Stretches

| Beat id | Clock, slot | Light | Essential thread | Spawn -> way on |
|---|---|---|---|---|
| `sea-morning` "Breakfast for Baba" | 07:10, golden | Sun 8 deg over the sea, toward [0.90, 0.14, 0.42], silver-blue water, mountains pink, long shadows west | Take the bread from the bakery window to her father in the boatyard | Home door (-60, -115.8) -> boatyard gate (30, 20) |
| `sea-afternoon` "The Reef" | 15:20, golden | Sun 18 deg in the south-west [-0.67, 0.31, 0.67], gold on sea-facing walls, sea turquoise | None; the reef is simply there | Dive hut (60, 74), in her swim tunic -> beach showers (34, 58) |
| `sea-night` "The Corniche" | 19:30, night | Sodium orange lanes (#FFB35C), white LED promenade (#EEF4FF), boat lights, north wind | Find Baba at the harbour ahwa. She stops at the edge of its terrace (44, -45) and calls "Baba!"; he gets up, and walks home beside her at her speed for as long as she goes that way | Mosque plaza (26, -108) -> home door |

### 1.2 Map (375 x 390 m). Bounds x -160..215, z -195..195

```
 z-195 ┌──────── houses (backdrop rows) ─────────────┬ mosque 30..58,-160..-128 ┐  N
 z-120 │ Sharia El Souk  ═══════ home(-60) bakery(-22) ╪ plaza          sea      │  ^
       │ EL BALAD old quarter -95..15, -115..-20      ║ fish market 28..54,-96..-72
       │  covered souk lane z=-95 (x -80..10)         ║ quay x=60 ┌─ north mole z=-100, x 60..140 ─┐
 x-100 ║ Sharia El Madrasa   school -130..-104        ║ ahwa 28..46,-62..-48  basin   │ x=140 down to z=-32
       ║                                   Corniche x=20 ║                              light (140,-34)
       ║                                              ║ └─ south mole z=-8, x 60..124     mouth ~29 m, faces SE
       ║                                              ║ BOATYARD 26..82, 2..44  hull (58,22)
 z 100 ╠═══ Tariq El Gabal ═══ microbus yard(-148)    ╬ stop (25,92)
       │ lookout (-138,152) y 11                      ║ BEACH x30..~92, z54..185   lagoon 96..150
       │ desert plain -> mountains (backdrop)         ║ hut(62,72) chair(84,112)   reef crest 158..178
 z 195 └──────────────────────────────── Mamsha 24..30 ┴ pitch(46,150)  buoy (170,110) | drop 182 | buoys 205
```

- Roads (name, sign): `corniche` El Corniche / كورنيش البحر, x = 20, z -170..180, 8 m (x 16..24), promenade (the Mamsha) 6 m on the sea side (x 24..30); `souk` Sharia El Souk / شارع السوق, z = -120, x -140..20, 6 m; `madrasa` Sharia El Madrasa, x = -100, z -120..100, 6 m; `gabal` Tariq El Gabal, z = 100, x -150..20, 7 m. Junctions (20,-120), (-100,-120), (-100,100), (20,100): one traffic ring of 700 m, no lights. Traffic: white microbuses, pick-ups, scooters; 6 / 6 / 4 by stretch.
- Harbour: the quay runs along x = 60 from z -100 to -8. The **north mole** runs along z = -100 from x 60 to 140, then turns south along x = 140 to z = -32. The **harbour light** stands on its head at (140, -34). The **south mole** runs along z = -8 from x 60 to 124. The mouth between (140, -32) and (124, -8) is about 29 m and faces south-east. Both moles are 4 m wide, top y 1.4, walkable.
- Heights: corniche and town y 2.0; quay 1.4; beach falls from 1.6 to 0 at the waterline (x about 92..96); lagoon bed -0.4 at x 96, -0.8 at x 112, -1.2 at x 128, -1.8 at x 150, over sand; **reef crest x 158..178, bed -1.1..-1.6**; drop-off to -9 beyond x 182.
- Landmarks for the journal map and `whereIs`: the mosque (twin minarets, 38 m, never entered, silhouette for the whole level), fish market, harbour light, boatyard, dive hut, reef buoy, lookout, El Balad.
- Look: off-white and sand plaster, faded pastel fronts, unfinished red-brick top floors with rebar, satellite dishes, solar heaters, football shirts on a line, plastic monobloc chairs, date and Washingtonia palms on the corniche only, bougainvillea on the hotel wall at (14, 150). Behind the town: gravel plain and rust-brown layered mountains, never dunes.
- Player transport: on foot and her brother's bicycle (rack at (-56, -114)). No car: the town is 400 m long and the point is the water.

### 1.3 Moments (8)

1. **`sea-wind` The north wind** (morning; the slip at the quay (57, -40)). Captain Fathy has said nothing goes out past the light today: the wind will be up by noon. Young Sayed has a hotel's order to fill and wants an hour inside the moles with the small boat. Amm Gaber mends a net on a crate nearby. Yara passes with the bread.
   - Sayed: "Sabah el-kheir, Yara. One hand on the stern, that's all. Inside the light, one hour."  Fathy, from his deck: "Sabah en-nur. The wind doesn't read your order, Sayed."
   - 1 "Help him push off." -> hands on the transom at hip height, three steps down the slip; he rows out and stays inside the moles. In the afternoon the boat is back on the slip with one crate in it. *Told: You helped Sayed launch the small boat.*
   - 2 "The captain knows this wind." -> Sayed ties the painter back on the ring. *You said the captain knew the wind, and the boat stayed in.*
   - 3 "Mend nets with Amm Gaber today. I'll ask Baba if there's paid work at the yard." -> Sayed sits on the next crate; if she then reaches Baba, he says "Send him after lunch." *You pointed Sayed to a day's work ashore.*
   - Silence: *You passed the slip while two men talked about the wind.*
2. **`sea-boat` The boat nobody ordered** (morning; hull at (58, 22), trestle at 0.9 m). Baba (Amm Hassan) is planing a plank for a boat he builds for no buyer. Her brother Karim arrives: the dive centre's refit starts today and pays.
   - Karim: "Tell him, Yara. Three weeks of paid work, and he's shaving a plank for a ghost."  Baba: "The ghost doesn't argue."
   - 1 "Finish this plank, Baba. Then go with him." -> Baba: "One plank. He can wait a plank." *You asked your father to finish his plank and then go to the paid work.*
   - 2 "Karim's right. The refit pays for the wood." -> Baba: "Then I'll finish it on Fridays." He hangs the plane on its nail. *You sided with the paid work.*
   - 3 "It's his boat, Karim." -> Karim: "Then I'll tell them one man short." He goes, lifting a hand. *You said the boat was your father's to build.*
   - Silence: she can hold the plank's end while he marks it (E, hand on the plank at trestle height). *You held the plank and let them settle it.*
3. **`sea-photo` Amm Gaber's picture** (afternoon; quay bollard (57, -30)). Amm Gaber mends a net, seated on a fish crate (the reason he sits). A visitor raises a camera; Gaber turns his face away. The visitor, in English: "Could you ask him for me?"
   - 1 (to Gaber) "Ya Amm Gaber, he's asking if he may." -> "Itfaddal. But he sends it to my daughter." *You asked Amm Gaber on the visitor's behalf, and he agreed on his own terms.*
   - 2 (to the visitor) "He'd rather not. The boats don't mind, though." -> the visitor turns to the hulls. *You told the visitor the fisherman would rather not be photographed.*
   - 3 "Ask him yourself: 'Mumkin asawwarak?'" (ممكن أصورك؟) -> the visitor tries; Gaber laughs at the accent and nods. *You gave the visitor the words and let him ask.*
   - Silence: *You walked along the quay past a man mending a net.*
4. **`sea-tea` Tea in the shop** (night; covered souk lane, shop front (-40, -93.2), she is on her way home). Amm Ramzy, who sells spices and towels, pours a glass as she comes down the lane: he hopes she will send the dive hut's visitors his way. He walks out with the glass; the talk happens walking.
   - Ramzy: "Yara! Tea, it's poured already. Your visitors never find this lane, you know."
   - 1 "Shukran, ya Amm." She takes the glass and drinks it walking; he walks along to the lane's end and takes the glass back. No promise is made. *You drank Amm Ramzy's tea and promised nothing.*
   - 2 "I'll send them, if they ask me where." -> "That's all a man can ask." *You said you would send visitors to the shop if they asked.*
   - 3 "Shukran, ya Amm, not tonight." -> "Then tomorrow it's two glasses." *You thanked him and did not take the tea.*
   - Silence: he sets the glass on the shop's ledge. *You walked through the souk lane while a shopkeeper poured tea.*
5. **`sea-turtle` Out to the turtle** (afternoon; in the lagoon (112, 108), bed -0.8: waist-deep for her, chest-deep for him). Adam, a visiting boy of about 9 with a pool noodle, wants to be taken out to where the turtle comes up. His older sister Nour, who cannot swim, calls him back from the waterline at (95, 108). The marker float at (128, 108) is 16 m further out, where the sand shelves and the dark line of the reef can be seen; the lifeguard's chair overlooks all of it. Replies work with 1/2/3 in the water.
   - Adam: "You're from here! Is the turtle out there? Take me, I've got my noodle."  Nour: "Adam! Not past your chest!"
   - 1 "Hold the noodle. To the float and back." -> he kicks alongside at her speed, an arm over the noodle; at the float he looks under through his goggles. He comes back beside her if she turns back, and by himself over the sand if she swims on. *You took a boy out to the marker float.*
   - 2 "Look here first. Wave at the clam and it shuts." -> a small giant clam on a coral head 3 m away closes when he waves. *You showed a boy a clam that closes when you wave.*
   - 3 "Go to your sister. The turtle comes most afternoons." -> he wades in; Nour lifts a hand. *You sent a boy back to his sister.*
   - Silence: *You swam past a boy with a pool noodle.*
6. **`sea-sandal` The small sandal** (afternoon, night; shade post (70, 126)). A child's pink plastic sandal (shibshib), half in the sand. E picks it up (a crouch with a reason, existing crouch clips). Then two places accept it: the shade post's nail ("Hang it where it was lost") or the lifeguard's chair (84, 112). Keeping it in the hand to the end of the stretch is the third. *Told: You hung a lost sandal on the post / You took a lost sandal to the lifeguard's chair / You carried a lost sandal with you / You saw a small sandal in the sand.*
7. **`sea-shift` Who goes home** (night; sea wall (29, 148), opposite a hotel gate with Christmas lights). Mina and Mahmoud sit on the wall on their break. Mina is from Qena and would miss his family's Christmas on 7 January; Mahmoud offers to cover him, and would then work through his sister's katb el-kitab (the wedding contract) on the eighth. They know Yara from the hut.
   - Mahmoud: "Yara, say something to him. He won't take my shift."  Mina: "Because it's his sister's katb el-kitab."
   - 1 "Go home, Mina. The seventh comes once a year." *You told Mina to take the swap and go home.*
   - 2 "Mahmoud, your sister signs once." *You told Mahmoud to be at his sister's katb el-kitab.*
   - 3 "Ask Madame Nadia. Maybe she gives the night to someone else, maybe to nobody." -> Mina goes in through the gate and comes back: "She said no. One of us." They go on talking. *You suggested asking the manager, and she said no.*
   - Silence: she may sit on the wall with them (free seat); they talk on. *You sat with / walked past two men working out a shift.*
8. **`sea-bracelets` The last three** (night; Mamsha by the juice stand (27, 130)). Seif, 10, has three bracelets left and wants to go home. He walks alongside (no stopping).
   - Seif: "Three left, Yara. Take them and I can sleep."
   - 1 "Give me the blue one." -> he ties it on her wrist while walking. *You bought one bracelet.*
   - 2 "Come, batata first. Then we see." -> they walk to the sweet-potato cart (26, 118); he eats, steam in the cold air. *You bought Seif a roasted sweet potato.*
   - 3 "Show me the knot. I never get it right." -> at the wall (standing), he teaches the sliding knot: two hand reaches. *You asked Seif to teach you his knot.*
   - Silence: *You walked the promenade while a boy was selling bracelets.*

### 1.4 Things to do (repeatable, not told back)

| What | Where | How, and what it is for |
|---|---|---|
| **Swim, float, look under** (signature, 1.5) | Beach and reef | Walk in |
| Count the fish | Anywhere over the reef, mask on | Look under; each kind seen for the first time is written into the journal's "Seen on the reef" list with a one-line note (anthias, sergeant major, parrotfish, clownfish, blue-spotted ray, giant clam, hawksbill). Twelve entries; no number, no percentage, nothing for finishing |
| Sahlab or karkadeh at the juice stand | Mamsha (27, 130), where families sit; plastic chairs along the wall | E takes a glass at the counter (hand height); drink it standing, walking, or on a free chair. Her cousin Salma does the same at the hut's bench (62, 72) in the afternoon. (She does not sit in the harbour ahwa: it is the men's café; see 1.1 night) |
| Beach football | Pitch (46, 150), afternoon and night | Existing ball activity, on sand |
| Plane the plank | Boatyard trestle, morning and afternoon | E takes the plane; hold E to push, shavings curl. Three planks; when the third is true Baba fits it to the hull with two clamps, and it stays on the boat for the rest of the journey |
| Fly the kite | Open sand (60, 170), when the wind is up (afternoon, night) | E takes the spool; hold E lets line out, A/D lean it, E lets a child take over |
| Take a picture | Mole light (140, -34), boatyard hull, lookout, mosque from the quay | Existing camera activity |

### 1.5 Signature: swimming, floating and looking under, over a living reef

- **Getting in.** No button. Ankle to knee (depth 0..0.45 m) she walks, with splash steps; to the chest (0.45..1.05) she wades, slower, hands trailing on the surface; deeper than 1.05 m for 0.4 s she leans forward and swims. Over sand, shallower than 0.95 m she stands up again. **Over living reef (the crest, x 158..178, and every coral head) she never stands: she stays swimming whatever the depth**, and the crest's bed is no shallower than 1.1 m so her body clears it. The first time she crosses the crest in a stretch, one thought: "Not on the coral. It's alive." In the afternoon she already wears a burkini-style swim tunic, leggings and cap (her beat costume), so nothing has to be changed on screen.
- **Controls.** Stick or W A S D, relative to the camera, as on land: breaststroke at 0.9 m/s, Shift a longer stroke at 1.4 m/s; she turns at 1.6 rad/s and glides between strokes. Leave the stick alone for 2.5 s and she rolls onto her back and floats; any push rolls her back. With the hut's mask on (E at the hut's box, "Borrow a mask"), E in the water is "Look under": face in the water, the camera goes below the surface; E or stopping comes up. There is no air meter and no diving: she is at the surface the whole time, which is how snorkelling works.
- **Body.** One new mechanism, the *carriage* (an extension of the existing `Seat`, see architecture 3.2): the pelvis is carried at the water line and tilted to 1.25 rad, the base pose is the standing idle. Arms run through the existing two-bone arm IK along a breaststroke path (glide out 0.55 m ahead, sweep to 1.6 shoulder widths and 0.25 m down, in under the chest, recover) with the flat finger pose. Legs run through the existing leg IK as a whip kick, knees turned out and down. Head lifts to breathe once per stroke (look target 6 m ahead), stays down when looking under. Pelvis rolls 4 degrees with the stroke and bobs 3 cm with the swell. Floating: pitch -1.35, arms wide on the surface, a slow scull. Hair is under the cap; the tunic is a skinned shell and does not need cloth simulation.
- **Camera.** Swimming: 3.2 m back, 0.75 m over the water. Floating: low and to the side, a slow quarter orbit (still with Reduce Motion). Looking under: 2.2 m behind and 0.55 m below the surface, 25 degrees down, free look kept.
- **What is under there.** Sand lagoon with ripple light, then the crest: about 700 coral heads from nine code-made kinds (brain, table, branching, pillar, soft fans) in their real tans, olives, lavenders and pale blue tips, not a rainbow; giant clams that close when waved at; one anemone with its two Red Sea clownfish; clouds of orange anthias over the heads; striped sergeant majors; a parrotfish pair you can hear crunching; a blue-spotted ray on the sand; some afternoons a hawksbill turtle along the drop-off. Fish keep 1.2 m away; nothing can be touched, taken, fed or stood on; nothing is dangerous. Past the buoys at x 205 a slow current turns her back with one thought ("The boats' channel is past the buoys"); there is no wall.
- **Sound.** Above: swell on coral sand, the north wind, her strokes and breath. Under: everything low-passed at 600 Hz, her own slow breathing in the snorkel, the crackle of a living reef (sparse high clicks), the parrotfish, a far outboard. Music thins to its pad.

---

## 2. Siwa (journey `siwa`, place id `siwa`)

An oasis below sea level in the Western Desert: a living concrete-and-kershef town at the foot of the old fortress, palm and olive gardens fed by springs, a salt lake to the west, the Great Sand Sea to the south. Late December: 20 C in the sun, 5 C at night. Siwans are Amazigh farmers in town houses, not Bedouin; the working animal is the donkey. Women are few in public; the game never speaks to them, photographs them, or builds a scene around them: there are covered women in the crowd going about their day, and no moment is about one.

### 2.1 Stretches

| Beat id | Clock, slot | Light | Essential thread | Spawn -> way on |
|---|---|---|---|---|
| `siwa-morning` "The Water Turn" | 08:00, golden | Crisp white sun 10 deg [0.81, 0.17, 0.57], mist on the spring and the lake, smoke from bread ovens | Open the channel to Grandfather's garden | Home door (76, -4.6) -> garden gate (100, 42) |
| `siwa-afternoon` "The Sand Sea" | 16:10 to sunset, golden | Sun 9 deg [-0.82, 0.16, 0.55]; the fortress and the dunes glow apricot, palm shadows across the tracks | Drive the Toyota up the big dune | By the Toyota in the side yard (68.5, -9), nose to the road -> the camp (72, 146) |
| `siwa-night` "The Fire" | 20:00, late | Full stars and the Milky Way, three orange street lamps, one fire | Pour the tea | Camp fire (72, 146) -> the Toyota (72, 140.5) |

### 2.2 Map (400 x 370 m). Bounds x -200..200, z -170..200

```
 z-170 ┌ sign مرسى مطروح 300 كم (-60,-150)                 temple rock (backdrop, NE) ┐
 z-140 │ ╔═ North Lane z=-140 ═╗                                                     │
       │ ║  SHALI rock (0,-95) r 42, top y 26  ║ East Lane x=60                      │
       │ ║  MARKET SQUARE -24..30, -46..-8     ║        yard 65..71.5 │ house 72..84 │
 z   0 │ ╠═ Market Road z=0 (x -60..160) ══ home door (76,-4.6) ═╤═ Garden Track x=100 (dirt)
  lake │ ║ Matruh Rd x=-60     Hamza's cart (-28,3.6)    │ sluice(104,34) GARDEN 104..150,30..90
 -200..│ ╟── causeway z=30 ── Fatnas islet (-156,30)    │ Idris (86,30)   salt-edge palms (156,44)
 -110  │ ║                                              │ Abu Bakr's gate (100,84)  spring (128,100) r 9
 z 100 │ ╚ salt works: pools (-112..-84, 100..136)      ┴ dune gate (100,128)
       │ ~~~~~~~~~~~ dunes z 132..200 ~~~~~ camp (72,146) ~~~ big dune pad (36,178) y 22 ~~~~~
 z 200 └──────────────────────────────────────────────────────────────────────────────┘
```

- Roads: `souq` Market Road, z = 0, x -60..160, 6 m paved (z -3..3); `matruh` Matruh Road, x = -60, z -140..100; `shimal` North Lane, z = -140; `sharq` East Lane, x = 60, z -140..0. The four make a 520 m ring round the fortress and the square for traffic: tuk-tuks, one pick-up, donkey carts at walking pace (4 / 4 / 1). Garden Track, the causeway and the dunes are dirt and off the ring. Road ids are this place's own; none repeats a Harbor road id.
- Home: the house stands north of Market Road, x 72..84, z -16..-4.6; its door at (76, -4.6) faces south onto a 1.6 m kerb. West of it is an open side yard, x 65..71.5, z -16..-4, where the Toyota stands at (68.5, -9), yaw 0 (nose to the road). Nothing is ever parked in the road.
- Ground: town y 0; fortress rock to 26 (a stepped path from (8, -52) to the top terrace (-4, -98)); lake -0.4 with a white crust rim; dunes as long ridges trending NNW to SSE, 12 degrees on the wind side, 32 on the slip face, up to 22 m.
- Salt works: three pools in a row. The first two are finished cuts, for floating. The **third pool (-98, 127)** is where the crew cuts and stacks salt today; its board reads ممنوع السباحة – منطقة عمل ("No swimming – work area"). Nothing is hidden under the water; a swimmer there is simply in the crew's way.
- Camp: fire at (72, 146); the Toyota at night stands 5.5 m north of it, at (72, 140.5), side on, so it breaks the north wind for anyone sitting between car and fire, and the smoke goes south.
- Look: kershef (salt and mud) in warm grey-beige with rounded, melted edges and palm-log beams; newer plastered concrete with satellite dishes and painted doors; date-shop boxes, olive tins, a phone shop; palm-frond fences; irrigation channels with running water; at the garden's east edge palms yellowing in a white salt crust (true, unclichéd, and scenery only).
- Signs (Arabic, from `egypt.md` B9): سيوة, قلعة شالي, السوق, تمور سيوة, زيت زيتون, عين كليوباترا, بحيرة الملح, and the road sign مرسى مطروح 300 كم.
- Player transport: the family's old white Land Cruiser pick-up, and a single-speed bicycle (rack at (-20, -10)).

### 2.3 Moments (7)

1. **`siwa-dates` The last box** (morning; date shop on the square's south-east corner, counter (20, -12) at hand height). Omar asked yesterday for a box of the soft dates from the old gardens, for Geddi's guests tonight. One box is left. Ustaz Abdelrahman, who keeps the shop in the next street, needs it to complete an order going to Alexandria; a visitor, Dina, wants it for her father, who is in hospital in Cairo. The shopkeeper, Amm Mansour, puts the box on the counter in front of Omar.
   - Mansour: "It's yours, Omar, you asked first. I'm only telling you who else asked."
   - 1 "Then it's Geddi's. Shukran, ya Amm." -> he carries the box (existing crate grip). *You took the box you had asked for.*
   - 2 "Give it to her. I'll ask in Geddi's garden for more." -> Dina: "Thank you. He'll ask where they're from." *You gave your box of dates to a visitor for her father.*
   - 3 "The order feeds his week. Give it to Ustaz Abdelrahman." -> Abdelrahman: "I'll send you the first box of the next picking." *You gave your box of dates to complete a shop's order.*
   - Silence: the box stays on the counter until the stretch ends. *You passed the date shop while a box was waiting.*
2. **`siwa-tea` The third glass** (afternoon, toward dusk; a bench outside the barber's on the square's north side (-8, -43)). Hagg Suleiman sits by a tea tray (the reason he sits) and has already given Omar two glasses today. He pours a third, very sweet, as Omar comes by, and holds it out; Omar does not have to stop.
   - Suleiman: "That makes three, Omar. A man leaves on three."
   - 1 "Then three it is." -> he takes it and drinks it walking; the glass goes back on the tray or on any ledge of the square. *You drank a third glass of Hagg Suleiman's tea.*
   - 2 "La, shukran, ya Hagg, I'm full." -> "Full is full. Go with God." *You thanked him and did not take the third glass.*
   - 3 "Half a glass, without sugar." -> "Without sugar it is only hot water." He pours it anyway. *You asked for half a glass without sugar.*
   - Silence: he sets the glass back on the tray. *You crossed the square while a man was pouring tea.*
3. **`siwa-words` Grandfather is listening** (morning, afternoon; garden trestle (112, 58), Geddi twisting palm-fibre rope standing at the trestle). Cousin Yahya, 14, plaiting beside him: "Siwi is for grandparents. School is Arabic, the phone is Arabic, the tourists want English."
   - 1 "Then learn all three. Geddi only had two." -> Yahya: "Three is a lot of homework." *You told Yahya to learn all three.*
   - 2 "He's not wrong, Geddi." -> Geddi: "He is not wrong." He goes on twisting. *You said Yahya was not wrong.*
   - 3 "Geddi, tell him the one about the jackal." -> Geddi begins a story, low, in Siwi. It is not subtitled; the single word shown is *azidi* (jackal). Yahya goes on plaiting and listens. *You asked your grandfather for the story about the jackal.*
   - Silence: *You worked beside them while they talked about words.*
   (No Siwi is written beyond *azidi*, which `egypt.md` B9 sources. Geddi's story is a recording of a Siwi speaker made with consent and credited, or, until there is one, a low murmur with no words. "Geddi" is an Egyptian Arabic word for grandfather: a Siwi speaker decides whether Omar would say it.)
4. **`siwa-apology` Dates walk faster than words** (afternoon; channel bank (86, 30)). Hagg Idris fell out with his neighbour Abu Bakr over the water channel. Custom would settle it at the reconciliation festival in October. He holds out a basket of dates over the garden wall (wall height 1.1 m): "Take these to Abu Bakr. Say they are from the channel."
   - 1 "I'll take them." -> carry the basket to Abu Bakr's gate (100, 84); he takes it, silent, then: "Tell him the water runs both ways." *You carried an apology from one neighbour to the other.*
   - 2 "Come with me. I'll knock, you say it." -> Idris comes round the wall and keeps up with Omar, at Omar's speed; at the gate he says it himself. *You walked a neighbour to the gate so he could say it himself.*
   - 3 "The festival is the day for it, Hagg. It keeps." -> "Ten months is long for a basket." He puts it on the wall. *You said it could wait for the festival.*
   - Silence: the basket stays on the wall. *You passed a man holding a basket of dates.*
5. **`siwa-sign` The sign at the pool** (afternoon; salt pools, third pool (-98, 127)). The board, in Arabic only: ممنوع السباحة – منطقة عمل. One visitor already floats in the third pool, where the crew is cutting; her friend asks Omar: "Does that say closed?"
   - 1 "It says no swimming in this one, it's where they work. The second pool is yours." *You read the sign for the visitors and showed them the open pool.*
   - 2 "Ask Amm Saleh. It's his cut." -> the foreman, from the edge: "The second, the second. Here she's in front of my saw." *You sent the visitors to the man whose work it was.*
   - 3 "Float here for a minute, then we move. I'll tell Amm Saleh." -> Saleh lifts a hand and starts on the far end. *You let her float a minute and told the foreman.*
   - Silence: *You passed the pools while visitors were floating.*
6. **`siwa-cart` Hamza's last fare** (night, at its start; Market Road kerb (-28, 3.6)). Hamza, 11, with his donkey cart, in a thin jacket: "Omar! Thirty pounds to your door. I'm cold anyway."
   - 1 "Go on then. To your street, not mine." -> Omar sits on the cart's bench (a seat): at most 25 s at the donkey's walk to Hamza's corner (-56, 3.6), stars overhead; Space or E gets off at any time. *You rode Hamza's cart to his own street.* / got off early: *You rode part of the way on Hamza's cart.*
   - 2 "Take this and go home. No ride." *You paid Hamza without riding.*
   - 3 "I'll walk with you as far as the corner." -> the cart goes at Omar's speed, the donkey trotting. *You walked Hamza to his corner.*
   - Silence: *You passed a boy and his cart on Market Road.*
7. **`siwa-stay` The cold side of the fire** (night; camp fire (72, 146)). Two visitors Omar drove out. Jonas is on his back looking at the stars. Leila is cold. Nobody wants to leave; the question is only how she gets warm.
   - Leila: "I can't feel my feet. Don't tell him, he's waited all year for this sky."
   - 1 "I'll get the blanket from the car." -> he fetches it (11 m there and back) and she wraps up where she is. *You fetched a blanket for a cold guest.*
   - 2 "Wait in the car with the heater on. The windscreen has the same sky." -> she gets in; the cab light goes out; her face is at the glass. *You offered a cold guest the car and its heater.*
   - 3 "Sit here, with your back to the car. It keeps the wind off, and the smoke goes the other way." -> she moves to the north side of the fire. *You moved a cold guest out of the wind.*
   - Silence: he pours the tea. *You poured tea and said nothing about the cold.*

### 2.4 Things to do

| What | Where | How, and what it is for |
|---|---|---|
| **Drive the dunes** (signature, 2.5) | South of the dune gate | E gets in |
| Float in the salt pool | Second pool (-98, 117) | Walk in; nobody can sink. Same water code as the reef with buoyancy turned up: she lies high on the water, the camera looks straight down at turquoise and white |
| Open and shut the channel | Sluice (104, 34) and three more boards | E lifts the board (at knee-high wall, hand on the board); water runs down the channel and fills the palm basins one by one; when the fourth basin is full the garden's birds come down to drink |
| Pour tea | Camp fire, night | E takes the pot; hold E pours from height into a glass (stream and sound follow the hand). One glass for each person at the fire; each says one line when served (Jonas: "It's sweeter than the sky." Leila: "Both hands. Thank you."); then the pot goes back on the embers |
| Climb the fortress | Path from (8, -52) | Walk; the top terrace is a picture spot at sunset |
| Lie back and look at the stars | Dune pad or camp, night | E; the view tips up to the Milky Way; move to get up (lying down has its reason) |
| Give the donkey a date | By Hamza's cart or the garden | E, existing give gesture |
| Take a picture | Fortress top, Fatnas islet, spring, dune pad | Existing camera activity |

### 2.5 Signature: the Toyota over the dunes

- **Controls.** As Noor's car: W and S, A and D, Shift handbrake, F horn, E in and out. One addition at the dune gate (100, 128): a prompt at each near-side wheel, "Let some air out" (E; he crouches at the valve, 6 s of hiss, leave any time). Soft tyres float better on sand. It is never required.
- **Feel.** The existing car physics on a new terrain: sand is soft (rolling drag rises with softness and with climbing), top speed 11 m/s. Momentum is the whole game: a slip face needs about 7 m/s at its foot. Run out of speed on a steep face and the wheels spin, a plume goes up, the car settles and rolls back down under control; one thought ("Back down, and take it with more run"). Nothing is ever stuck, nothing rolls over, nothing breaks. On a side slope steeper than 25 degrees the car slides gently downhill. Over a crest above 9 m/s the nose lifts for a third of a second and lands soft.
- **Body.** Omar drives with the existing seat, wheel shuffle and gaze; on rough sand his torso sways with the suspension (seat hip already follows the car).
- **Camera.** The existing chase camera, lower and wider on sand (field of view up to +6 with speed). Going down a slip face the camera keeps the horizon level so the drop can be read. Reduce Motion: fixed field of view, no sway.
- **What you see.** Ripples that sparkle in the low sun, sand streamers blowing off the crests, plumes from the wheels, and tracks that stay for the whole stretch (the shared trail map, architecture 4). From the pad on the big dune (36, 178): the whole oasis, fortress, palm sea and the lake turning lilac, with the sun going down over the desert in the west-south-west.
- **Sound.** A lower diesel voice for the engine, sand hiss with wheel slip, the body creaking over a crest. Engine off on the pad: ticking metal, wind over the ridge, and then nothing at all.

---

## 3. Gamla stan, Stockholm (journey `stockholm`, place id `stockholm`)

The old-town island, the bridge north to the Kungsträdgården rink, and the cliff path on Södermalm that looks back over all of it. 23 December: six hours of daylight, sun never above 7 degrees, the lanes in blue shade all day, an Advent star or candle arch in nearly every window. Streets are cleared, gritted, wet and grey; white is on roofs, parks, boats and ice. Broken ice floes in the water, never a frozen fjord. No northern lights, no Vikings, no Falu-red cottages on the island.

### 3.1 Stretches

| Beat id | Clock, slot | Light | Essential thread | Spawn -> way on |
|---|---|---|---|---|
| `sth-day` "Low Sun" | 11:40, golden | Sun 7 deg due south [0.03, 0.12, 0.99]: gold-pink on roof ridges and the water, lanes sky-lit blue, windows already lit | Carry two thermos crates from the cellar door to the hut | Home door (48.3, 60), facing west -> the hut's shutter (-8, -12) |
| `sth-blue` "Blue Hour" | 14:55, night | Sun just down in the south-west, zenith #1F3560, salmon horizon, lamps coming on, snow begins | None | The hut -> Slussen steps (-60, 134) |
| `sth-night` "Snow Light" | 17:30, late | Night, steady snowfall, warm windows, flakes lit round every lamp | Walk home | The cliff path (-40, 162), the whole lit city below -> home door |

### 3.2 Map (260 x 390 m). Bounds x -130..130, z -200..190

```
 z-200  tram line (passes, scenery)                                  N
        RINK x -14..14, z -194..-142   skate hut (22,-168)  fire barrel (-22,-150)  kiosk (26,-150)
 z-144  north shore ──────────────── north quay (40,-144), boat lies at (40,-139)
 z-140  ~~~~ Strömmen, ice floes, z -140..-100 ~~~~ BRIDGE x -8..8 ~~~~
 z-100  ╔═ Slottskajen z=-100 ══════════════════════════╗
        ║ palace -40..40,-98..-60 (massing)              ║ Skeppsbron x=80 (quay road)
        ║ cathedral -20..10,-58..-36                     ║
 x=-84  ║ STORTORGET -22..22,-30..8: 16 red huts, well   ║ Köpmangatan z=-10, x 22..42: cordon (34,-10)
 Munkbro║ Västerlånggatan x=-40 │ Prästgatan x=-28 │ Österlånggatan x=45
        ║ cellar door (-37.3,8) │ Ingrid's door (-26.3,40) │ home (48.3,60)   ferry berth (90,20)
        ║ Mårten Trotzigs gränd z=62, x -40..-28, 0.9 m wide, 36 steps (Västerlånggatan up to Prästgatan)
 z  96  ╚═ Slussen z=96 ═ bridge x -20..20 ═ T entrance (-26,128) ═╝
 z 132  steps (-60,134) ↑ cliff
 z 162  CLIFF PATH y 22, x -110..10, benches      sled slope (50,182)->(50,140)
```

- Roads: `skeppsbron` x = 80, z -100..96, 9 m; `slussen` z = 96; `munkbron` x = -84; `slottskajen` z = -100: a ring of 720 m round the island for one red bus, a taxi and a few cars (4 / 3 / 2). Lights and zebra crossings at (80, 20) and (0, 96). Everything inside the ring is on foot.
- Lanes and their fronts (so doors are on walls): Västerlånggatan x = -40, 5 m wide (fronts at x -42.5 and -37.5); Prästgatan x = -28, 3 m (fronts at -29.5 and -26.5); Österlånggatan x = 45, 6 m (fronts at 42 and 48); Köpmangatan z = -10, 4 m, from Stortorget's east side (x 22) to Österlånggatan (x 42), and no further. Doors: home (48.3, 60) on the east front, facing west; cellar door (-37.3, 8) on Västerlånggatan's east front, facing west; the lussekatter window (-42.7, 10) on its west front, facing east; Ingrid's street door (-26.3, 40) on Prästgatan's east front, the dark window two floors above it.
- Water: Strömmen lies between z -140 and -100 and wraps the island's east side beyond x 88. The winter boat runs from the ferry berth (90, 20) north along x 96, then west along z -128 to the **north quay (40, -144)** beside the rink; it lies at (40, -139).
- Ground: island crown y 6 at Stortorget, falling to 1.2 at the quays (so the cross lanes run downhill both ways, as they do); Mårten Trotzigs gränd climbs from Västerlånggatan up to Prästgatan; cliff path y 22; rink y 2.
- Look: lime-washed fronts 5 to 9 m wide and 4 to 6 storeys in ochre, straw, burnt orange, rust red and off-white, white casement windows in deep reveals, iron wall anchors, bracket lanterns, black sheet-metal roofs with snow caps and icicles; granite setts and quay stones; plough banks of grey snow at the kerbs; signs in Swedish (Gågata, Halkrisk, Skridskouthyrning, Skärgårdsbåtar, Julmarknad).
- Player transport: on foot. The island is 200 m wide; a vehicle would be untrue here. (A kick sled was considered and dropped: on gritted setts it does not glide, and it belongs to northern towns.)

### 3.3 Moments (8)

1. **`sth-cordon` The tape in Köpmangatan** (day; (34, -10)). Men on ropes shovel snow off a roof; the pavement is taped off. Bertil, about 75, with a shopping bag, wants to duck under rather than go round by the next lane, which is icy: "Lift it for me, will you? I've walked here sixty years."
   - 1 "I'll walk you round. It's only one lane more." -> he keeps up with her, at her speed, round by the square and the next lane south (z = 6); he talks about the roofs. *You walked an old man the long way round a cordon.*
   - 2 (up to the roof) "Hallå! Can he come through?" -> a pause above, then: "Vänta lite... Okej, gå nu!" *You asked the roof crew, and they stopped for him.*
   - 3 "Quick, then." -> she lifts the tape (hand at shoulder height) and he passes. A voice above: "Hallå där! ... Okej." Nothing falls. *You lifted the tape for him.*
   - Silence: Bertil looks at his watch, then at the roof. *You passed a taped-off pavement where an old man was waiting.*
2. **`sth-swish` The extra bag** (day; the gingerbread hut next to her aunt's (10, -6)). Saga buys one bag of pepparkakor. Göran, worn out on the last day, puts a second in her hands: "For your aunt. She minded my hut on Tuesday. Don't say it's from me, she won't take it." A child in the queue behind is watching the bag.
   - 1 "Tack, Göran. She'll get it." -> *You took the extra bag for your aunt.*
   - 2 (turning to the child) "This one's from Göran." -> the child looks up at the parent, then takes it; Göran: "That works too." *You gave the extra bag to the next child in the queue.*
   - 3 E "Pay for it anyway": she sends sixty kronor on her phone as she walks off; his phone pings behind her. *You paid for the bag he gave you.*
   - Silence: she walks on with both bags. *You went on with both bags.*
   - In all four: "God jul, Göran." is hers to say or not (a free line on E as she leaves; not told back).
3. **`sth-fika` Ska vi ta en fika?** (day, blue; by the hut (-8, -12)). Yusuf, from last summer's job, spots her just as the light is turning and she meant to see it from the heights: "Saga! Ska vi ta en fika?"
   - 1 "Ja. The window on Västerlånggatan does lussekatter to go." -> they walk there (-42.7, 10); buns in paper, eaten walking. *You had a fika with Yusuf.*
   - 2 "Come up to the view with me. Bring the coffee." -> he walks along, at her speed, as far as the player goes. *You took Yusuf along to the view.*
   - 3 "After New Year? I want the blue hour to myself today." -> "Deal. Hej då!" *You kept the blue hour for yourself and said another time.*
   - Silence: *You did not answer a question about fika.*
4. **`sth-box` The second box** (day; ferry berth (90, 20)). The winter boat is about to cast off through the floes. A man with a heavy box: "Could you ask them to hold a moment? I've one more on the bike." The deckhand has a hand on the rope. The boat waits for as long as the moment is live; there is no clock.
   - 1 (to the deckhand) "One more box. He's right there." -> "For you, one box." *You asked the crew to wait for a man's second box.*
   - 2 "Which bike? I'll bring it." -> carry the crate 20 m from the cargo bike (existing crate grip, waist height). *You carried a stranger's box to the boat.*
   - 3 "Sorry, I can't." *You said you could not help.*
   - Silence: the deckhand shrugs and waits a little anyway. *You passed the quay as the boat was loading.*
5. **`sth-slip` Ingen fara** (blue; Slussen steps (-58, 138)). A woman in her forties has just sat down hard on the ice. "Det är ingen fara," she says.
   - 1 "Take my arm to the bottom. I'm going down anyway." -> they go down together on the gritted side, at her (the player's) speed. *You gave a woman your arm down the steps.*
   - 2 (say nothing, stay within 5 m until she is up) -> she nods once. *You stayed near until she was on her feet.*
   - 3 "Okej. Det är halt. The left side is gritted." -> "Tack." *You took her at her word and told her where the grit was.*
   - Walking on at once: *You passed a woman who had slipped and said she was fine.*
6. **`sth-hat` Her hat** (blue; rink edge by the barrel (-24, -146)). A child's snowball knocks Märta's hat off. She laughs. Her husband Sune does not: "You saw that. Tell them."
   - 1 "He's right. That could have been an eye." *You backed the husband.*
   - 2 "She's laughing, Sune." -> Märta: "I am. Give me my hat." *You pointed out that she was laughing.*
   - 3 (to the children) "Hey. Hats are out. The lamp-post is five points." -> the game moves to the lamp-post. *You gave the children a different target.*
   - Silence: *You passed a snowball argument by the rink.*
7. **`sth-practice` One more lap** (blue, night; on the ice (0, -168)). Alva, 15, is learning to skate. Her friends are skating off to the hot-dog kiosk (26, -150) and call her; she is half turned to go and half wants another try. Saga is on skates.
   - Alva: "I nearly had it. They're going for korv. I don't know."
   - 1 "Go with them. The ice will be here." -> she steps off onto the mats and waves. *You told a beginner the ice would wait.*
   - 2 "One more lap. I'll skate it with you." -> Alva skates beside her at whatever speed the player skates, pushing harder to keep up; the lap ends wherever the player leaves the ice. *You skated a lap with a beginner.*
   - 3 "Hold the boards and try the push from there." -> she goes to the boards and practises the push, one hand on the rail. *You told a beginner to try the push at the boards.*
   - Leaving the ice: *You saw a girl deciding between her friends and one more try.*
8. **`sth-window` The dark window** (night, also blue; Prästgatan, by Ingrid's door (-26.3, 40)). Every window in the lane has a star, except one flat. Ingrid, a neighbour, holds a paper star and a small stepladder: Henrik up there lost his wife this autumn. Would Saga help hang one in the stairwell window for him?
   - 1 "I'll hold the ladder." -> hands on the ladder; the star lights the lane a little. *You helped hang a star for a neighbour who had none.*
   - 2 "Knock first. Ask him if he wants it." -> Ingrid rings; a voice on the entry phone: "...Yes. Where she had hers. Second landing." *You said he should be asked first, and he said yes.*
   - 3 "Maybe the dark is how he is doing it this year." -> Ingrid folds the star: "Maybe. I'll bring him buns instead." *You said the dark window might be his own choice.*
   - Silence: *You walked a lane of lit windows, and one dark one.*

### 3.4 Things to do

| What | Where | How, and what it is for |
|---|---|---|
| **Skate** (signature, 3.5) | The rink | Borrow skates at the hut, step on the ice |
| Sled down the slope | (50, 182), day and blue | E sits on the pulka (seat); it runs by itself, A/D lean, feet brake with S; it stops on the flat at the bottom (about 12 s) and she pulls it back up by its cord while walking |
| Warm your hands | Fire barrels at the rink and on Stortorget | E; both palms held over the rim, breath in the light. A stranger steps up on the other side, says "Vad kallt det är." and moves on; walking away ends it |
| A cup of glögg (alcohol-free, the sign says "alkoholfri") | Her aunt's hut | E takes the cup; drink it walking; almonds and raisins; the cup goes back on any hut's counter |
| Throw a snowball | Any snow-capped wall or railing at hand height | E scoops (no bending), hold E to draw back, let go; lamp-posts ring, each with its own note |
| Ride the boat | Ferry berth (90, 20) to the north quay (40, -144), and back | E boards and sits. For the first 6 s the boat is still at the quay (rope off, engine up) and Space or E steps her back ashore; then 19 s under way through cracking floes at a true 3 m/s, and a short fade carries her the rest of the 200 m to the far quay. It is the one ride that cannot be left half-way, because there is water; it is 25 s in all. The short cut to the rink |
| Take a picture | Cliff path, the gables on Stortorget, the boat in the ice, the rink | Existing camera activity |

### 3.5 Signature: skating

- **Getting on.** At the hire window (22, -168) E is "Borrow skates". She sits on the bench (existing sit) and ties them: three seconds, hands to the boots, the one bow in the place and it has its reason. Her boots stay under the bench. On the rubber mats she walks short and careful; the moment a blade is on the ice she skates. E on the bench takes them off.
- **Controls.** Stick or W A S D relative to the camera. Holding a direction is stroking: she pushes off left and right by herself, quicker as she speeds up (3.8 m/s; Shift for deeper strokes, 5.5). Letting go is gliding, losing 0.18 m/s each second. Pulling back against the glide is a snowplough stop with a scrape and a fan of ice. She cannot turn on the spot: the heading carves toward the stick, tighter when slow, and she leans into it. There is no backwards, no jumps, no tricks to score.
- **Finding her feet.** For the first minute on the ice each stretch her arms are out, the strokes are short and the top speed is 2.6 m/s; it eases by itself with time on the ice. It is not saved or shown. If she runs into the boards or a person faster than 3.5 m/s she sits down on the ice, breathes out a laugh and gets up; others glide round. Nothing is lost.
- **Body.** The same carriage as swimming, upright: hips 9 cm low on bent knees, torso 0.22 rad forward and more with speed, rolled into the turn (up to 22 degrees). The gliding foot slides under the hip **along its blade**; the pushing foot goes out and back 0.55 m and recovers 6 cm off the ice; the hips shift 7 cm over the gliding foot. Arms swing with the upper body of the existing fast-walk clip at the stroke's rhythm, held wide while she is unsure. This is the one deliberate change to README rule 1 ("Feet stick"): on ice a weight-bearing blade may glide along its length and never sideways, except in a stop. The checks measure exactly that.
- **Others.** Twelve skaters going round anticlockwise: children in helmets, a grandfather with a child on a push-frame, two friends arm in arm, one very good skater. They give way with the crowd's existing rules.
- **Camera.** 3.4 m back, 1.25 m up, a little more lag than on foot, up to 3 degrees of roll with her lean and field of view 50 to 54 with speed (both off with Reduce Motion).
- **Ice and sound.** Clear-coated ice that mirrors the string lights and takes every blade as a fine scratch through the evening (the trail map again). Blade hiss rising with speed, a short rasp at each push, the stop's scrape, the hollow knock of a fall, children, a waltz from the rink's speakers placed like the busker's music, and the city beyond damped by snow.

---

## 4. Strings to be confirmed by native speakers (complete list)

Egyptian Arabic, Latin letters: Sabah el-kheir · Sabah en-nur · Ya Amm · Itfaddal · Shukran · La, shukran, ya Hagg · Maalesh · Mumkin asawwarak? · batata · sahlab · karkadeh · shibshib · katb el-kitab · Ustaz · Hagg · Geddi · Baba.
Arabic script: كورنيش البحر · شارع السوق · ممكن أصورك؟ · ممنوع السباحة – منطقة عمل · مرسى مطروح 300 كم · سيوة · قلعة شالي · السوق · تمور سيوة · زيت زيتون · عين كليوباترا · بحيرة الملح, and the shop signs of `egypt.md` A9.
Siwi: *azidi* only. For the Siwi reviewer: whether Omar says "Geddi"; whether the jackal story exists in a form a speaker would record; how Siwan life is shown in general.
Swedish: Hallå · Hallå där! · Vänta lite... Okej, gå nu! · Ska vi ta en fika? · Ja · Hej då · Det är ingen fara · Okej. Det är halt. · Tack · Tack, Göran · God jul, Göran · Vad kallt det är · korv · alkoholfri · lussekatter · pepparkakor · pulka · Gågata · Halkrisk · Skridskouthyrning · Skärgårdsbåtar · Julmarknad · names Göran, Märta, Sune, Alva, Ingrid, Bertil, Henrik. For the Stockholm reader: the name of the lane south of Köpmangatan used in `sth-cordon` (left unnamed until confirmed).

## 5. Open questions for the owner (short)

1. README rule 1 gets the ice exception above. Yes or no.
2. Call to prayer in Marsa Sadaf: only as a properly licensed recording, far off, or not at all. Never synthesised. It would be the first audio file in a game whose sound is all synthesised. Default in this design: not at all. The same applies to Geddi's story in Siwi (`siwa-words`): a consented, credited recording or a wordless murmur; default the murmur.
3. Arabic signs use the fonts already on the player's machine (macOS, Windows, Android and iOS all carry one). A headless Linux test machine may not; shipping a subset font (about 80 KB, open licence) would fix that and is a new asset type. Default: no font shipped, the sign check runs where a font exists.
4. Native-speaker review of every string in section 4, and a Siwi speaker for how Siwan life is shown.
5. Names: "Marsa Sadaf" is invented so the compressed map does not pretend to be Hurghada; Siwa and Stockholm keep their names with compressed layouts. Agree, or use the real name for all three.
6. Downloading the source files for the new assets (about 111 MB of downloads for 9.6 MB shipped, `architecture.md` 6.1) needs the owner's go-ahead; the places are built to run on stand-ins until then.

## 6. Where the built places differ from this design

- **Siwa.** The morning's way on is the far gap of the garden (150, 44); the afternoon starts at (70, -8); the night starts at (77, 145). The big dune has a marked way up. Sitting down and football were added to the things to do. The night ends at the side of the Toyota ("Take everyone home: the day ends"), so only when the car was driven there.
- **Stockholm.** The foot of the Slussen steps is at (-12, 130), and the night starts at (-56, 162).
- **Marsa Sadaf.** The kite is held with F, and the child who takes it over is called Aya.
