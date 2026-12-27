# Stockholm in winter — research for a level designer

Scope: a compact, connected, explorable slice of central Stockholm (Gamla stan, Slussen, Skeppsbron, Södermalm heights, Kungsträdgården) in late December and January, for a third-person, semi-realistic Three.js game with optional human moments and no judging.

Confidence tags: **[src]** stated by a cited source, **[calc]** computed here from known values, **[reasoned]** design or physical reasoning without a direct source, **[UNSURE]** check before relying on it.

---

## 1. Light, sun and time of day

| Fact | Value | Tag |
|---|---|---|
| Latitude of Stockholm | about 59.33 N | known |
| Shortest day (21–22 Dec 2026) | about 6 h 04 min of daylight | [src] sunrise-sunset.org, universaltimedate |
| Sunrise around the solstice | about 08:43 (latest, about 08:45, around 27 Dec) | [src] |
| Sunset around the solstice | about 14:48 (earliest, about 14:47, around 16 Dec) | [src] |
| Noon sun height at the solstice | 90 − 59.33 − 23.44 = **about 7.2°** | [calc] |
| Noon sun height in mid-January (declination about −21°) | **about 9.5–10°** | [calc] |
| Sunrise and sunset direction at the solstice | cos(Az) = sin(δ)/cos(φ) = −0.398/0.511 → sunrise at **about 141° (SE)**, sunset at **about 219° (SW)** | [calc], refraction ignored |
| Civil twilight (blue hour) at this latitude in winter | about 45–55 min either side of sunrise/sunset, longer than in Egypt because the sun crosses the horizon at a shallow angle | [calc, approximate] |
| Daylight change near the solstice | only a minute or two a day | [src] thelocal / timeanddate |

What this means in game:
- The sun never climbs high. Shadows at noon are about 8× the object's height (1/tan 7.2° ≈ 7.9) [calc]. A 20 m Gamla stan house throws a 160 m shadow, so **the narrow lanes get no direct sun at all** all day; only roof ridges, the water, and the north face of Södermalm's view (looking north means looking away from the sun) catch light. The Södermalm cliff faces north: Monteliusvägen is in its own shadow, while the view across Riddarfjärden toward City Hall lies side-lit from the south-west in the afternoon [reasoned].
- The "day" for gameplay is effectively: dark morning (07:00–08:00 blue), a low gold-pink window (09:30–13:30), early blue hour from about 14:45, and full night by about 15:45 [calc]. Shops, windows and street lights are on for most of the playable day. This is the place where the night is the default and the light is the event.
- Overcast is the most common winter sky [UNSURE, general climate knowledge; no source fetched]. Plan for three sky states: grey overcast with soft light (most common), clear and cold (crisp sun, blue shadows, sparkle), and snowfall (low contrast, flat, close).

### Colour palette for sky and light (all [reasoned], from blackbody approximations and common photographic reference; not measured)

| Use | Hex |
|---|---|
| Blue hour zenith | `#1F3560` |
| Blue hour mid sky | `#3E5F95` |
| Blue hour horizon away from the sun | `#7F9AC4` |
| Blue hour horizon toward the sun (SW) | `#E59A7A` fading to `#F2C49B` |
| Snow in blue hour (no direct light) | `#A9BCDD` |
| Snow in the shadow on a clear day (sky-lit) | `#B8CCEB` |
| Snow in low direct sun | `#FFF1E0` |
| Overcast sky | `#B9BEC6` |
| Overcast snow | `#D8DCE2` |
| Warm window light (about 2700 K) | `#FFB46B` |
| Candle and advent candlestick bulbs (about 2200 K) | `#FF9A3C` |
| Modern LED street light (about 3000 K) | `#FFC88A` |
| Old high-pressure sodium, if any remain | `#FFAA44` [UNSURE whether Stockholm still has many] |
| Night water | `#0E1824` |
| Ice floe in blue hour | `#8FA6C2`, with a light rim `#C9D8EA` |

Key art rule [reasoned]: cold sky fill everywhere (blue), small warm pools (windows, lamps, stalls). Contrast of colour temperature, not brightness, carries the mood.

---

## 2. Weather

| Fact | Value | Tag |
|---|---|---|
| January temperatures | day about −1 to +2 °C, night about −4 to −5 °C; sources disagree | [src] weatherspark, easeweather |
| Snowy days in January | about 8 to more than 20, depending on source | [src], spread is wide |
| Snow depth | no reliable January mean found; Bolin Centre has the observatory record since 1904/05 | [src] gap |
| Freeze-thaw | temperatures hovering around zero mean slush, refreezing at night, and ice | [reasoned from the figures above] |

So: the city is not a postcard of deep powder. Typical is **compacted snow on side streets, black wet tarmac on main roads, slush at crossings, grey-brown snow banks with grit in them, and clean white snow only on roofs, parks, boats and the ice**. Allow a "fresh snowfall overnight" state as a special, beautiful morning.

Snow squeak underfoot happens in quite cold snow (roughly below about −10 °C); near 0 °C it is a soft crunch or wet slap [reasoned / common knowledge, UNSURE on exact threshold].

---

## 3. Places, layout and distances

All distances are approximate from map reasoning unless tagged [src].

| Place | What it is | Size and distance | Tag |
|---|---|---|---|
| **Stortorget** | Oldest square, centre of Gamla stan; site of the 1520 Stockholm Bloodbath; Börshuset (Nobel Prize Museum, since 2001) on the north side; tall narrow merchant houses on the west, including Ribbinska huset (built about 1479, white stones on the facade 1628) and Schantzka huset (1650, portal with Roman soldiers) | Square about 50 × 40 m [UNSURE] | [src] wikipedia, atlasobscura, storyhunt |
| Stortorget Christmas market | About 40–41 small red timber huts with spruce and lights; late November to 23 December (2026 dates not officially confirmed); about 11:00–18/19:00 | Fills the square | [src] visitstockholm, stockholmtourism, radicalstorage |
| **Västerlånggatan** | Main pedestrian lane on the west of the island, shops and crowds | About 5–6 m wide [UNSURE, no source found], several hundred metres long | name fixed 1885 [src] |
| Österlånggatan | Parallel lane on the east, quieter, restaurants | Similar width [UNSURE] | known |
| **Mårten Trotzigs gränd** | Narrowest alley, stairs | **90 cm** at the narrowest, 29 m long, 36 steps | [src] wikipedia, nordstjernan |
| Gränder in general | Steep cross-alleys running down to the water on both sides | 1–3 m wide [reasoned] | |
| Storkyrkan, Royal Palace | Cathedral, the palace (being repainted a warm pinkish tone) on the north end | Palace about 200 m from Stortorget [reasoned] | [src] thelocal on palace colour |
| **Slussen** | The lock and traffic node between Gamla stan and Södermalm; a long reconstruction (Foster + Partners design, Ramboll bridge) is partly open with building works until about 2030 | About 300–400 m south of Stortorget [reasoned] | [src] ENR, Atrium Ljungberg, vaxer.stockholm |
| **Skeppsbron** | Granite quay along the east side of Gamla stan with a row of grand 18th–19th century facades facing the water | About 600–800 m long [UNSURE] | known |
| **Strömkajen** | Quay in front of the Grand Hôtel/Nationalmuseum side where Waxholmsbolaget archipelago boats and Strömma boats depart | Across Strömmen, about 600 m from Skeppsbron north end [reasoned] | [src] portsofstockholm |
| Winter archipelago boats | Reduced timetable in winter, especially in ice winters; only part of the fleet is ice-strengthened (one source: 9 ice-strengthened ferries) | | [src] fotosidan, wikipedia mirror [UNSURE count] |
| **Monteliusvägen** | Unpaved walking path on the northern cliff of Södermalm with terraces and benches, view north over Riddarfjärden to City Hall, Riddarholmen and Gamla stan; slippery in snow; busy at sundown | About 400–500 m long, about 20–30 m above the water [height UNSURE] | [src] visitstockholm, swedentips |
| **Kungsträdgården** | Park on Norrmalm with a free artificial-ice rink since 1962, skate hire, helmets compulsory for children, no sticks; weather permitting; about 09–21 | Rink roughly 30 × 60 m [UNSURE]; about 700 m north of Stortorget across Norrbro | [src] visitstockholm, stockholmtourism |
| Tram along Hamngatan | Line 7 (Spårväg City) runs T-Centralen – Kungsträdgården – Nybroplan – Djurgården; heritage line 7N shares the Norrmalmstorg–Djurgården part | Stops at Kungsträdgården | [src] wikipedia Spårväg City |
| Tunnelbana | Gamla stan and Slussen stations (green and red lines), Kungsträdgården (blue line) | | known |

### Suggested compressed game layout (design, [reasoned])

Compress the real 1.5 km triangle into about 600 × 500 m of playable space, keeping order and sightlines true:

```
            N
   Kungsträdgården rink ── tram on Hamngatan
            │  (bridge Norrbro, palace on the right)
   Riddarfjärden water ─ Gamla stan island ─ Strömmen water ── Strömkajen ferries
   (City Hall far, seen      Stortorget          Skeppsbron quay (east edge)
    from the south)          Västerlånggatan
                             gränder down to water
            │
          Slussen (lock, works, stairs, tunnelbana)
            │
   Södermalm cliff ── Monteliusvägen (view north back at everything)
```

The essential sightline: from Monteliusvägen you see the whole level, the island, the bridges, the rink's lights in the distance and the ferries. It is the "viewpoint and picture" place, like the existing Harbor viewpoint.

Ice floes [reasoned plus src on winter boat traffic]: in a cold spell there is broken ice in Riddarfjärden and along the quays, thin grey sheets that crack as ferries pass, open dark water in the boats' channel and around the Slussen outflow (moving water). Do not freeze the whole fjord solid: solid ice in the inner archipelago is a rare event, a few times a decade [src: stockholm-spirit, UNSURE reliability]. Gulls and swans/ducks stand on floe edges [reasoned].

---

## 4. Buildings, materials and colours

Facts:
- Gamla stan houses are rendered and finished in **lime paint (kalkfärg)**, the traditional finish since the Middle Ages; colours mixed on site [src: Stockholm City Museum report via stockholmskallan].
- Warm reds, yellows, oranges dominate around Stortorget [src: aviewoncities, visitsweden].
- Tessin wanted the dark alleys brightened with light lime colours [src: svenskakyrkan].

Facade proportions [reasoned from the well-known Stortorget row, UNSURE on exact numbers]:
- Plot widths **5–9 m**, so very narrow, tall fronts; 4–6 storeys; storey heights about 3.0–3.4 m, ground floor taller.
- Stortorget's west side: gabled fronts with stepped or curved (Dutch-style) gables facing the square.
- Window rhythm: **2–4 bays per narrow house**, windows about 0.9–1.1 m wide × 1.6–1.9 m high, white or off-white painted timber frames, two-leaf casements with 2–3 panes per leaf, deep reveals (thick walls), aligned vertically storey to storey. Shop fronts at ground level along Västerlånggatan.
- Carved stone or timber portals, iron wall anchors (decorative iron ties, often letters or year numbers), wall-mounted lanterns and shop signs on brackets.
- Skeppsbron: wider, grander 18th–19th century palazzo-style blocks, 5–6 storeys, more regular, paler colours.
- Södermalm above Monteliusvägen: small older wooden houses and later stone blocks; some red-painted wooden cottages on the cliffs (Mariaberget) [UNSURE which still stand right at the path].

Material palette (all hex values [reasoned] — pick-and-check against photographs before shipping):

| Material | Hex |
|---|---|
| Ochre yellow lime | `#D8A445` |
| Pale ochre / straw | `#E6C681` |
| Burnt orange | `#C8743C` |
| Rust red / "English red" type iron oxide | `#9A3E2B` |
| Warm pink (palace and cathedral direction) | `#D8A894` |
| Off-white lime | `#ECE4D2` |
| Grey-green lime (rarer) | `#A3AA8E` |
| Window frames | `#F2EEE4` |
| Doors, dark painted oak / green | `#3B2A20`, `#2F4A3B` |
| Granite setts (cobbles) and quay stones | `#7B7A76`, darker wet `#4E4E4C` |
| Painted sheet-metal roofs (common Stockholm roof) | black-grey `#2D2F33` or red-brown `#6B2E22` [UNSURE share of each] |
| Copper roofs and spires (verdigris) | `#6F9F8C` |
| Wrought iron (railings, anchors, lanterns) | `#1E1E1F` |
| Dirty snow bank with grit | `#8E8A84` |

Snow on roofs [reasoned]: thick white caps on low-pitch areas, thinner on steep pitches, gutters with icicles on the warm (heated) side, bare dark patches above poorly insulated rooms. In Swedish cities roof snow and icicles are a real hazard: buildings get cordoned pavements and signs about falling snow/ice ("takras"), and workers on ropes shovel roofs [reasoned/common knowledge; UNSURE exact sign wording: "Varning för takras" or "Risk för snöras"].

---

## 5. Streets in winter, and how people cope

- **Clearing priority**: since 2015 Stockholm clears **pavements, cycle paths and bus stops first**, then main roads, then smaller roads, suburbs last [src: Sveriges Radio, Streetsblog, CBC]. So the walker's world is cleared before the car's.
- **Cycle paths**: small tractors ("Multihog") plough and **sweep-salt** main cycle routes; sweep-salting leaves black wet tarmac and no gravel [src: Sveriges Radio, VTI]. Other paths are gravelled.
- **Grit**: crushed stone grit on pavements, which piles up grey through the winter and is swept up in spring [src for Helsinki practice, assumed similar in Stockholm: UNSURE].
- Look of a cleared street [reasoned]: black or dark grey wet tarmac in the middle; packed white-grey ruts at the sides; plough-made snow banks (snövallar) 0.5–1.2 m high along the kerb, broken at crossings and doorways; grit visible as dark speckle; slush lakes at crossings.
- **Pedestrians**: ice grips on boots (broddar), careful flat-footed steps, holding railings on stairs (Slussen and Södermalm steps), prams pushed through slush, daycare groups in hi-vis vests walking in a line [reasoned/common knowledge].
- **Cyclists**: many keep cycling; studded tyres (dubbdäck), lights on, slower, wide stances at stops [src: KTH student blog on winter cycling; details reasoned].
- **Cars and taxis**: studded or winter tyres (the hum of studded tyres on bare tarmac is a strong sound cue) [reasoned].
- **Buses**: regular SL inner-city buses are **red**; "blue bus" trunk lines are **blue** [src: wikipedia Transport in Stockholm]. Snow builds on roofs and in wheel arches, grey slush spray on the lower body.
- **Trams**: line 7 on Hamngatan, with snow cleared from the tracks; tram bell [src for route; look reasoned].
- **Tunnelbana entrances**: marked with a **blue "T"** sign (a pole or wall sign); the original 1933 order was a yellow T on black [src: Time Out, madegooddesigns quoting the brand history]. Entrances are steps down into warmth; mats and wet floors at the top; steam/condensation at the doorway on cold days [reasoned].
- **Snowploughs** with amber flashing lights, wheel loaders at night shifting snow into trucks to tip into snow depots [reasoned/common; UNSURE whether Stockholm still tips snow into the water — it was restricted; do not show it].

---

## 6. Advent, Lucia, glögg, fika

- **Advent candlestick (adventsljusstake)**: the electric seven-light arch candlestick, invented in 1934 by Oskar Andersson, stands in **windows**, very common; warm orange bulbs [src: Fagerhult, thelocal]. The four-candle advent holder is the indoor table version, one more candle lit each Advent Sunday [src: thelocal].
- **Advent star (adventsstjärna)**: paper, straw, wood or perforated metal star, electrically lit, **hanging in windows**; came from Herrnhut, popular in Sweden in the 1930s–40s [src: Nordiska museet]. A 1990s survey found **92 %** of households took part in the window lights tradition [src: thelocal, UNSURE about the exact question asked].
- Design note: almost every window should have either a candlestick or a star (or both) from the first Advent Sunday to about **13 January (tjugondag Knut)** when Christmas is "danced out" [UNSURE for exact take-down habits; tjugondag Knut is the traditional end].
- **Lucia (13 December)**: a candlelit procession; Lucia in white with a crown of candles and a red sash, attendants in white with candles, **star boys (stjärngossar)** in white with tall paper cones and star-tipped sticks; often a small Santa/tomte or gingerbread children; songs; served **lussekatter** (saffron buns), **pepparkakor** (gingerbread biscuits), and **glögg** in small cups with **almonds and raisins** [src: visitsweden, nordiskamuseet, sweden.se]. Lucia was made a media competition by Stockholms Dagblad in 1928 [src].
- **Glögg**: hot spiced wine (also alcohol-free versions, very common at stalls and for children) [reasoned/common].
- **Fika**: coffee with something sweet, a social pause; kanelbulle (cinnamon bun), kardemummabulle, lussekatt in December, semla from after New Year until Lent [reasoned/common; semla timing UNSURE in shops].
- **Christmas Eve (julafton, 24 Dec)** is the main day; Donald Duck on TV at 15:00 ("Kalle Anka") is a well-known custom [common knowledge]. Streets are very empty on the afternoon of the 24th.
- **Jultomte** brings presents; straw goat (julbock) decorations; red tomte figures in shop windows [common].

---

## 7. People, dress, sounds, phrases, signs

**Dress** [reasoned/common]: dark long down coats (black, navy, olive, camel), wool beanies, big scarves, gloves, winter boots or lined sneakers; **reflectors (reflexer)** hanging from bags and kids' jackets; children in one-piece snow overalls in bright colours; hi-vis vests on daycare groups; tourists in less appropriate shoes slipping.

**Sounds** (snow-damped: high frequencies absorbed by fresh snow, so a quieter, closer soundscape after snowfall [reasoned, snow is a known acoustic absorber]):
- Footsteps: crunch on fresh snow, squeak in hard cold, grit grind on cleared pavements, wet slap in slush.
- Snow shovels scraping, the plough blade scraping on stone, a wheel loader reversing beep.
- Studded tyres hum; bus doors hiss; tram bell.
- Ferries idling at the quay, ice grinding and cracking against a hull; gulls.
- Church bells (Storkyrkan, Tyska kyrkan).
- Skate blades hiss and scrape at the rink, kids laughing, music from the rink speakers.
- Snow sliding off a roof with a soft thump.
- Tunnelbana: train arriving, announcement "Nästa: Gamla stan" style; "Tänk på avståndet mellan vagn och plattform" (mind the gap) [UNSURE exact wording].

**Everyday Swedish (spelling checked against standard Swedish)**:

| Swedish | Meaning |
|---|---|
| Hej / Hej hej | Hi |
| Hej då | Bye |
| Tack / Tack så mycket | Thanks / Thank you very much |
| Varsågod | Here you go / You're welcome |
| Ursäkta | Excuse me |
| Förlåt | Sorry |
| Ingen fara | No worries |
| Det är halt | It's slippery |
| Akta dig! | Watch out! |
| Vad kallt det är | How cold it is |
| Ska vi ta en fika? | Shall we have a fika? |
| Vill du ha glögg? | Would you like some glögg? |
| God jul / Gott nytt år | Merry Christmas / Happy New Year |
| God fortsättning | "Good continuation" (said after Christmas) |
| Ha det bra | Take care |
| Mysigt | Cosy |
| Lagom | Just right, not too much |
| Jag fryser | I'm cold |
| Kan du hjälpa mig? | Can you help me? |

**Signs**: Tunnelbana, Uppgång / Utgång (way up / exit), Ingång (entrance), Gågata (pedestrian street), Halkrisk (risk of slipping), Varning för takras (UNSURE exact form), Öppet / Stängt, Kassa, Glögg, Julmarknad, Skridskouthyrning (skate hire), Skärgårdsbåtar (archipelago boats), Avgång (departure), Ej i trafik (not in service, bus destination), Rökning förbjuden.

**Street papers**: Stockholm's street paper sold outside stations is *Situation Stockholm* [UNSURE, common knowledge, not fetched]; do not use *Faktum*, which is Gothenburg's.

**Street lighting**: older streets use lamps hung on wires across the street (catenary); Kungsgatan has 34 suspended units; the classic "Stockholm" luminaire family exists in post, suspended and wall versions; in Gamla stan wall-mounted lanterns on brackets [src: Hess, Ateljé Lyktan, wikipedia Street lighting in Stockholm; Gamla stan wall lanterns: reasoned].

---

## 8. Clichés and errors to avoid

1. Vikings, horned helmets, moose crossing the street, IKEA, ABBA, Swedish Chef "bork".
2. Danish or Norwegian letters (ø, æ). Swedish uses **å, ä, ö**. "God jul", never "Glædelig jul" or "God Jul" with Norwegian spellings.
3. Polar night or midnight-sun clichés. Stockholm gets about six hours of daylight at the solstice, never full darkness at noon.
4. Northern lights over central Stockholm as a normal sight (rare and faint with city light) [reasoned].
5. A frozen-solid fjord with people walking to Södermalm; only rare cold winters give safe natural ice, and that is out in the archipelago.
6. Deep clean powder on every street. Streets are cleared, gritted, wet and grey; white is on roofs, parks, boats.
7. Falu red cottages everywhere. That is rural and Södermalm cliff, not Gamla stan's lime colours.
8. Lucia on any day other than 13 December, or Lucia as a "Christmas angel"; star boys are not elves.
9. Christmas Day as the main day; it is Christmas Eve.
10. Everyone blonde and tall; Stockholm is a diverse capital with many languages heard in the street.
11. Lots of public drinking: Sweden sells strong alcohol only at Systembolaget; glögg at stalls is often non-alcoholic [reasoned/common].
12. Igloos, dog sleds, reindeer in the city (they belong to Skansen or the north).
13. Snow falling straight down like confetti at constant speed; it drifts and swirls.
14. Bright blue sky every day; overcast is normal.
15. English signs; signs are Swedish, sometimes with English underneath for tourists.

---

## 9. Ten everyday situations where two kind people could choose differently

Each is optional, can be walked past, and has no right answer.

1. **The roof crew's cordon.** A pavement on a Gamla stan lane is taped off while men on ropes shovel snow from the roof. An older man with a bag of shopping wants to duck under the tape to save the long way round on the icy street; he asks you to lift it for him. (Help him through, walk him round, or tell him it's not safe and let him decide.)
2. **The slip on the Slussen steps.** A woman in her forties falls on ice, says "Det är ingen fara" and is plainly embarrassed. (Insist on helping, stay a few metres away until she's up, or believe her and walk on.)
3. **The learner at the rink.** At Kungsträdgården a teenager keeps falling while friends film and laugh, and she is laughing too. (Offer a hand, skate near her quietly, or leave it to the friends.)
4. **Too much change.** At a glögg hut on Stortorget, a tired stallholder at the end of the season gives you a 100-kronor note too much in change. (Give it back now, put it in their tip jar, or come back when the queue is gone.)
5. **The last boat.** At Strömkajen the afternoon winter ferry is about to leave; a man with a heavy box asks you to hold the gangway crew a moment while he fetches a second box from his car. (Ask the crew, help carry, or say you can't.)
6. **The dark window.** In a lane where every window has an advent star, one flat is dark. A neighbour tells you the man there lost his wife this autumn and asks whether you'd help hang a star in the stairwell for him. (Help, suggest asking him first, or leave him be.)
7. **Fika with a colleague.** Someone you barely know from work spots you and asks "Ska vi ta en fika?" just as the blue hour starts and you wanted to watch it from Monteliusvägen alone. (Go, invite them along to the view, or say another time.)
8. **The photo that keeps going.** On Monteliusvägen a couple asks you to take their picture, then another, then another as the light fades. (Keep going, suggest the best spot and hand the phone back, or say you're going to watch now.)
9. **The star boy who won't wear the cone.** At a Lucia rehearsal in a church hall, a small boy refuses the paper hat and cries; his mother is stressed and asks you, a stranger, to "say something". (Try to make it fun, tell her he can go without it, or gently stay out of it.)
10. **Snowballs at the tram stop.** Children throw snowballs and one hits an elderly woman's hat. She laughs, but her husband is angry and wants you to back him up. (Side with him, side with her laugh, or speak to the children yourself.)

Other ideas: a cyclist without studded tyres asking to leave their bike in your hallway; a street-paper seller outside the tunnelbana in the cold; somebody's dog off its lead on the ice floes' edge; a stranger asking to share a bench on the cold quay.

---

## 10. Snow and ice in real-time graphics at 60 fps (Three.js)

Budget rule [reasoned]: everything below fits a mid-range laptop if (a) particles are one instanced draw call, (b) the trail map is one small render target updated only around the player, (c) accumulation is a material function rather than separate geometry, and (d) sparkle is computed procedurally in the snow fragment shader.

### 10.1 Falling flakes
- One `InstancedMesh` (camera-facing quads) or `Points` with 8–20 k flakes in a **box around the camera that wraps** with `mod()` in the vertex shader, so flakes never respawn on the CPU [reasoned; standard GPU particle technique].
- Fall speed about **0.5–1.5 m/s** (snowflake terminal velocity is roughly 1 m/s; dry small flakes slower, wet clumps faster) [reasoned / commonly cited physics, UNSURE exact values].
- Horizontal motion = wind + per-flake sine sway (period 1–3 s, amplitude 0.1–0.3 m) with random phase; occasional gust term from a low-frequency noise of time and position [reasoned].
- Size 3–10 mm with a few larger clumps; alpha fades in at the far edge of the box and near the camera to avoid popping; **soft particles** (fade by scene-depth difference) where flakes meet geometry [reasoned, soft particles is a standard technique].
- Brightness: flakes are lit mostly by the sky and by nearby lights; add a cheap term so flakes near a street lamp glow (distance to the 4–8 strongest lights, passed as uniforms) — this is what makes snowfall at night beautiful [reasoned].
- Motion blur: stretch the quad along the velocity relative to the camera for fast flakes or when the car moves [reasoned].
- A second, far layer as a scrolling noise "snow veil" on a few large cylinders gives depth cheaply [reasoned].

### 10.2 Accumulation on up-facing surfaces
- In each world material (via `onBeforeCompile` on the existing `MeshStandardMaterial`s), blend to a snow material by `smoothstep(a, b, dot(N_world, up))`, modulated by a world-space noise (FBM) so edges are ragged and not uniform [src: 80.lv three.js snowfall system for world-space noise mask; normal test reasoned].
- Use the **geometric normal plus the normal map** for the test, so the tops of cobbles and mouldings get snow first [reasoned].
- **Snow occlusion map**: render scene depth once from straight above (orthographic, like a shadow map) and compare: surfaces under eaves, balconies, bridges and inside arcades receive no snow [reasoned; same mechanism as shadow mapping]. Re-render only when the weather or level changes.
- A global `snowAmount` uniform (0–1) drives thickness over time during snowfall; small vertex push along the up direction on roofs and ledges for visible thickness [reasoned].
- Hand-modelled snow caps for the hero objects (roof ridges, benches, car roofs, boat decks, lamp heads) look much better than shader-only; use the shader for everything else [reasoned].

### 10.3 Footprints and tyre tracks
- One **top-down render target** (for example 1024² covering 64 × 64 m) that follows the player in snapped texel steps; **ping-pong** between two targets so previous marks persist and can be scrolled when the window moves [src: Kodeco/raywenderlich UE4 snow trails tutorial; bachelor thesis on GPU snow deformation].
- Each footstep (from the existing foot-planting system) stamps a footprint-shaped sprite; car and bicycle wheels stamp continuous strips along their contact points; a slow fade back toward full snow if snowing (`snowAmount`) [reasoned].
- In the snow material, read that map at the world position: lower the surface (parallax or a small vertex displacement on a reasonably dense ground mesh), and build a normal from its gradient for shading the edges; darker, more compressed, slightly glossier inside tracks [src: Kodeco for mask blend and displacement; shading details reasoned]. Avoid tessellation (not in WebGL 2).
- On cleared or slushy streets show tyre tracks as wet dark lines, not deep ruts.
- Also stamp NPC footprints so the town feels lived in [reasoned].

### 10.4 Sparkle
- Procedural glints from a **jittered 3D grid** of seed points intersecting the surface, with depth-dependent scaling and a remapped view vector so glints move with the camera (Wang & Bowles, EGSR 2016, used in a shipped game) [src: Eurographics/diglib, HAL].
- Each glint lights only when the half-vector between light and view aligns with a random flake normal; fade glints with distance and screen-space derivative to avoid flicker [src: Zirr & Kaplanyan NVIDIA; 80.lv UE5 glitter].
- Strongest in clear low sun and under street lamps at night; off under overcast [reasoned].

### 10.5 Snow appearance basics
- Fresh snow albedo about 0.8–0.9, old dirty snow much lower [common knowledge, UNSURE exact numbers]. Keep it slightly below 1 in the renderer so tone mapping doesn't clip it.
- A cheap sub-surface look: wrap lighting `(dot(N,L) + w)/(1 + w)` with w ≈ 0.3–0.5 and a blue tint in the shadowed side [reasoned].
- Shadows on snow are blue because they are lit by the sky only; make sure the sky/ambient light is blue and the sun warm [reasoned].
- Rough wet tarmac reflects lamps in streaks; the existing wet-ground pass can be reused for slush [reasoned].

### 10.6 Breath
- A few soft sprites emitted from the mouth bone on each exhale (about every 3–4 s walking, faster when hurrying or after skating), rising, expanding and fading over about 1–1.5 s, drifting with the wind [reasoned].
- Visible mainly when backlit (lamps, low sun behind) and in cold; scale its opacity with how cold the weather state is [reasoned].
- Do the same for NPCs near the camera only, and for a cup of glögg and tunnelbana entrances (steam) [reasoned].

### 10.7 Ice skating movement
- Physics model: **very low friction along the blade, very high friction across it**; forward speed comes from pushing **sideways**, perpendicular to the glide direction [src: Berkeley EECS-2021-162; speed-skating paper in Journal of Glaciology (cambridge.org)].
- Measured kinetic friction about μ ≈ 0.004–0.01 depending on temperature [src: cambridge.org]. For a game, glide deceleration of about 0.1–0.3 m/s² feels right (μg ≈ 0.04–0.1 m/s² is too slippery for control; tune up) [calc + reasoned].
- Controller: W gives timed push-offs (left, right, alternating, each an impulse of about 0.5–1 m/s angled 30–45° out from the heading); releasing W glides; A/D lean and carve (turn rate rises with speed); S drags a blade (T-stop) for braking; no instant turns. Friction peaks at touch-down and push-off and dips in glide [src: same paper].
- Animation: leaning body, arms swinging opposite the pushing leg, knees bent; beginners (and the player at first) wobble and windmill their arms. Falls can be a fully gentle, comic, non-punishing event [reasoned; fits the no-punishment rule].
- Skate scratches can be stamped into the trail map at the rink so the ice gets scored over the evening [reasoned].

---

## Sources

- [Sunrise and sunset, Stockholm, December 2026 (sunrise-sunset.org)](https://sunrise-sunset.org/se/stockholm/2026/12)
- [Sunrise and sunset, Alvik, Stockholm (sunrise-sunset.org)](https://sunrise-sunset.org/se/alvik)
- [Solstice, Stockholm (universaltimedate)](https://www.universaltimedate.com/shortest-day/stockholm)
- [The Local: days getting longer](https://www.thelocal.se/20191223/the-days-are-already-getting-longer-in-sweden-winter-solstice)
- [WeatherSpark: Stockholm in January](https://weatherspark.com/m/84156/1/Average-Weather-in-January-in-Stockholm-Sweden)
- [EaseWeather: Stockholm January](https://www.easeweather.com/europe/sweden/stockholm/january)
- [Bolin Centre: Stockholm snow depth record](https://bolin.su.se/data/stockholm/snow_depth.php)
- [Wikipedia: Stortorget](https://en.wikipedia.org/wiki/Stortorget)
- [A View on Cities: Stortorget](https://aviewoncities.com/stockholm/stortorget)
- [Atlas Obscura: Ribbinska huset](https://assets.atlasobscura.com/places/ribbinska-huset)
- [Visit Sweden: Stockholm Old Town](https://visitsweden.com/where-to-go/middle-sweden/stockholm/stockholm-old-town)
- [Wikipedia: Västerlånggatan](https://wikipedia.com/wiki/V%C3%A4sterl%C3%A5nggatan)
- [Wikipedia: Mårten Trotzigs gränd](https://en.wikipedia.org/wiki/M%C3%A5rten_Trotzigs_Gr%C3%A4nd)
- [Nordstjernan: For pedestrians only](https://nordstjernan.com/news/travel/6534)
- [Stockholm City Museum report on Gamla stan facades (stockholmskallan)](https://stockholmskallan.stockholm.se/postfiles/SMF/SD/SSMB_0001464_01.pdf)
- [Svenska kyrkan: Röd eller gul eller rosa](https://www.svenskakyrkan.se/stockholmsdomkyrkoforsamling/rod-eller-gul-eller-rosa)
- [The Local: palace to get warm pink paint](https://www.thelocal.com/20141106/stockholms-royal-palace-to-get-pink-paint-job)
- [Visit Stockholm: ice skating in Kungsträdgården](https://www.visitstockholm.com/o/ice-skating-in-kungstradgarden)
- [Stockholm Tourism: ice skating](https://www.stockholmtourism.org/ice-skating-stockholm/)
- [Routes North: ice skating in Stockholm](https://www.routesnorth.com/sweden/stockholm/ice-skating-in-stockholm/)
- [Visit Stockholm: Monteliusvägen](https://www.visitstockholm.com/see--do/attractions/monteliusvagen/)
- [Sweden Tips: Monteliusvägen](https://www.swedentips.se/stockholm/monteliusvagen/)
- [City of Stockholm: Slussen](https://vaxer.stockholm/en/areas/city-development-areas/slussen/)
- [ENR: Slussen bridge](https://enr.com/articles/56977-stockholm-advances-slussen-bridge-project-to-secure-sustainable-future)
- [Atrium Ljungberg: Slussen](https://www.al.se/en/our-areas/stockholm/slussen/)
- [Ports of Stockholm: Strömkajen](https://www.portsofstockholm.com/stockholm/port-areas/stroemkajen/)
- [Fotosidan blog on winter commuter boats](https://www.fotosidan.se/blogs/stenisfotoblogg/235208.htm)
- [Stockholm Spirit: winter archipelago](https://www.stockholm-spirit.com/guides/winter-archipelago-stockholm/)
- [Wikipedia: Spårväg City](https://wikipedia.com/wiki/Sp%C3%A5rv%C3%A4g_City)
- [Time Out: public transport in Stockholm](https://www.timeout.com/stockholm/things-to-do/public-transportation-in-stockholm)
- [SL brand history (madegooddesigns)](https://madegooddesigns.com/sl-stockholm-brand-guidelines/)
- [Wikipedia: Transport in Stockholm (blue buses)](https://wikipedia.com/wiki/SL_Access)
- [Sveriges Radio: gender-equal snow clearing](https://www.sverigesradio.se/artikel/gender-equal-snow-clearing-to-benefit-cyclists-and-pedestrians)
- [Streetsblog: why Sweden clears walkways first](https://usa.streetsblog.org/2018/01/24/why-sweden-clears-walkways-before-roads)
- [VTI: sweep-salting handbook](https://vti.se/en/archives/news/archives/2023-05-17-new-handbook-best-practices-for-sweep-salting)
- [KTH blog: winter cycling in Stockholm](https://www.kth.se/blogs/studentblog/2022/02/winter-cycling-in-stockholm/)
- [Helsinki: winter street maintenance (grit)](https://www.hel.fi/en/urban-environment-and-traffic/general-maintenance/street-maintenance/winter-street-maintenance)
- [Fagerhult: the electric Advent candelabra](https://www.fagerhult.com/sv/innovator/the-electric-advent-candelabra)
- [The Local: Swedes turn to candles](https://www.thelocal.com/20101224/31050/)
- [Nordiska museet: Advent](https://www.nordiskamuseet.se/en/traditions-celebrations/advent/)
- [Visit Sweden: Lucia](https://visitsweden.com/what-to-do/culture-history-and-art/swedish-traditions/christmas/lucia/)
- [Nordiska museet: Lucia](https://www.nordiskamuseet.se/en/traditions-celebrations/lucia/)
- [Stockholm Tourism: Christmas markets](https://www.stockholmtourism.org/stockholm-christmas-markets/)
- [Visit Stockholm: Christmas market in Old Town](https://www.visitstockholm.com/events/christmas-market-in-old-town/2026-12-18/)
- [Radical Storage: Stockholm Christmas market 2026](https://radicalstorage.com/travel/luggage-storage/stockholm)
- [Hess: Kungsgatan lighting](https://hess.eu/en/projects/all-projects/project/kungsgatan-stockholm-se)
- [Ateljé Lyktan: Stockholm suspended](https://www.ateljelyktan.se/api/products/stockholm-suspended/brochure?locale=en)
- [Wikipedia: Street lighting in Stockholm](https://www.wikipedia.com/wiki/Street_lighting_in_Stockholm)
- [three.js forum: fast screen-space snow](https://discourse.threejs.org/t/how-to-make-a-fast-screen-space-snow/88319)
- [80.lv: real-time snowfall system with three.js](https://80.lv/articles/artist-shares-real-time-snowfall-system-built-with-three-js-webgl)
- [Codrops: dynamic terrain deformation with R3F](https://tympanus.net/codrops/2024/11/27/creating-dynamic-terrain-deformation-with-react-three-fiber/)
- [Kodeco: snow trails in UE4](https://www.kodeco.com/5760-creating-snow-trails-in-unreal-engine-4)
- [Bachelor thesis on GPU snow deformation](https://uko.opus.hbz-nrw.de/files/1928/Bachelor.pdf)
- [Three.js Journey: snow (TSL)](https://threejs-journey.com/lessons/webgpu-tsl/snow)
- [Wang & Bowles: A robust and flexible real-time sparkle effect (EGSR 2016)](https://diglib.eg.org/bitstream/handle/10.2312/sre20161209/049-054.pdf)
- [HAL: same paper](https://hal.archives-ouvertes.fr/hal-01327604)
- [Zirr & Kaplanyan: real-time rendering of procedural multiscale materials (NVIDIA)](https://research.nvidia.com/sites/default/files/pubs/2016-02_Real-time-Rendering-of/ProceduralMultiscaleMaterialsFinal.pdf)
- [Deliot & Belcour: glinty appearances, binomial laws (arXiv 2306.05051)](https://arxiv.org/pdf/2306.05051)
- [80.lv: detailed snow shader in UE5](https://80.lv/articles/setting-up-a-detailed-snow-shader-in-unreal-engine-5)
- [Berkeley EECS-2021-162: models of ice skating](https://digitalassets.lib.berkeley.edu/techreports/ucb/incoming/EECS-2021-162.pdf)
- [Journal of Glaciology: speed-skating friction (cambridge.org)](https://cambridge.org/core/services/aop-cambridge-core/content/view/S002214302200048X)
