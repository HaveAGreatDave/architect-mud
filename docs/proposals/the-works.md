# The Works *(as built)*

**Status: content built 2026-12-05 (tiles, streets, rooms walkable in ROOM, staff, shifts, scavenging, Salvage
Rites moved) and GLASS built the same day (the three models, the statue, the smoke stacks, the dirt ground and
its scatter); the GLASS Lite bake waits on a fresh flight snapshot.** Three heavy works on the old South Gate ground behind Golden Goose Gardens:
the Slagworks, the Frosthouse and the Press. Three of the city's biggest employers, still running, long past
their best.

Script: `node scripts/content/the-works.mjs [--dry-run]`, then `node scripts/content/mint-connections.mjs
--write`. The plan, which the script, the GLASS arms and the map all read, is
[client/shared/works-plan.js](../../client/shared/works-plan.js).

## 1. What it is

The open block south of the arena's yard, between Meltwater Row and Old Coldwater's shacks, down to the south
wall. It was rough grass with no street through it.

- **The Slagworks**, officially the Hephaestus Forge & Foundry Company, is a monumental deco foundry retrofitted for the present: a stepped concrete block between
  riveted steel wings, bronze sunbursts gone to verdigris, three fluted stacks with scrubber rings venting grey
  haze, and arched furnace windows glowing orange. It melts scrap (much of it from Salvage Rites down the lane)
  and pours ingots, which robot arms stack and a crane bridge carries over to the Press.
- **The Frosthouse** compresses liquid nitrogen, freon and heavy coolants: a windowless block of stained
  concrete in frosted pipes and rusted spherical tanks, with a wall of condenser fans. Piston compressors thud
  day and night. Its mains run over the arena's yard into the rink's ice plant, and its cylinders go to
  anything in the city that runs hot.
- **The Press** is the old munitions and heavy stamping plant: a sawtooth shed of dark brick and corrugated
  steel, half its skylights tarped over, its walls patched with scrap plate. Drop hammers land every ten
  seconds. It stamps the Slagworks' ingots into plate, girders and shell cases, and its offcut hoppers on the
  slum fence are raided every night.

Every street tile round them carries the hammer, the fog off the Frosthouse dock, the black ice and the sodium
light in its prose and ambient lines.

## 2. The site

Grid coordinates, not zone ids: east of column 914 an id is one less than its grid x, and column 914 is
`zone_seam_914_*`. Row 923 is under the Curtain (`flags.curtain`), so nothing is built on it.

| tiles | what | notes |
|---|---|---|
| 912-914, 918 | **Clinker Street** | new road off Meltwater Row (`road`, `industrial`) |
| 915-917, 918 | **The Yard** | the arena's yard, gravel; prose rewritten. the-works.mjs owns it now, not slush-fund.mjs |
| 918, 918 | **Where the Weigh Was** | the Slagworks gate is south of it |
| 913-915 × 919-920 | **The Frosthouse** | door 914,919, north onto Clinker Street; marker `FH` |
| 917-919 × 919-920 | **The Slagworks** | door 918,919, north onto Where the Weigh Was; marker `SX` |
| 917-919 × 921-922 | **The Press** | door 917,921, **west** onto Ladle Lane; marker `PX` |
| 916, 919-923 | **Ladle Lane** | road down the middle to the wall |
| 912, 919 | **Higher Purchase** | the Brakk dealership since 2026-12-22 ([vtol-dealership.md](vtol-dealership.md)), door west onto Meltwater Row |
| 912, 920 | **The Cylinder Dock** | concrete, the Frosthouse's loading dock; it was two tiles until the dealership came |
| 912-915, 921; 912-914, 922-923 | **The Sidings** | gravel, rusted rails and slag heaps |
| 915, 922 | **Salvage Rites** | moved here from Ironside Street, door east onto Ladle Lane |
| 915, 923 | **The Scrap Heap** | dirt, behind Salvage Rites |
| 917-919, 923 | **The Slag Ground** | gravel behind the Press, under the wall |
| 919, 906 | **Vacant Plot** | Salvage Rites' old tile on Ironside Street, to let |

The narrow alley between the Slagworks and the Press is a service gap inside the two blocks, not a tile: the
Slagworks' back wall and the Press's north wall are set in from the tile line, and the crane bridge spans it
(`GANTRY` in the plan).

⚠ **Each works is one door and five sealed tiles**, the way Golden Goose Gardens is: the sealed tiles carry the
building's name, their type from `worksTiles()` (`<key>_<c>_<r>`), `floors`, `entrance` and empty exits, and no
`is_building`, so the map shows one code per block. Every neighbour's exit into them is stripped, and
`mint-connections --write` lands the walls as blocked connection files.

⚠ **Outside the block, the script restores links from HEAD.** A tile on the block's edge keeps the exits it had
at HEAD toward the outside, and so does its neighbour, so a re-run never strands Under the Wall or Meltwater Row.

## 3. Inside

Every room has a room spec (`flags.room`), so each works is walkable in ROOM; the Building Stage gate
(`scripts/content/building-stage.mjs`) reads all three as ready with a clean plan. Room names are kept short,
because `authorBuilding` joins them to the building's name with a dash.

| building | room | from | what's in it |
|---|---|---|---|
| Slagworks | Time Office | the door | the clocking-in machine, the rota board, Wynne Saltmarsh |
| | Casting Floor | south | the ladle, the moulds, Odhran Kettley; the slag raker's shift |
| | Furnace Bays | west of the floor | the three induction hearths |
| | Ingot Line | east of the floor | the robot arms, Yusra Penhallow |
| | Plant Room | down | the junction box |
| Frosthouse | Gate Office | the door | the desk and logbook |
| | Compressor Hall | south | the compressors, the gauge board, Thaddeus Clough |
| | Filling Dock | west of the hall | the manifold, the cylinders, Rosalind Fenn; the cylinder loader's shift |
| | Switch Room | down | the junction box |
| Press | Time Office | the door (faces west) | the lockers, the safety poster |
| | Hammer Floor | east | the drop hammers, Sefton Huxtable |
| | Shell Line | south of the floor | the shell crates |
| | Hopper Yard | east of the floor, open air | the hoppers, Nkechi Brannigan, Lucan Mewes; the hopper sorter's shift |
| | Pump Room | down | the junction box |

Every room is lit and on its building's junction box. Lights import off (`light_on` is a runtime column), so on
prod run `node --env-file=.env.prod scripts/content/seed-runtime.mjs` once after the deploy.

## 4. Staff

Eight workers on the vendor routine (`VENDOR_GRAPH`, `npc_type: npc`, no stock): they come in for their shift
and go home after. Each lives in a room of their works.

| id | name | where | does |
|---|---|---|---|
| `npc_slag_saltmarsh` | Wynne Saltmarsh | Slagworks Time Office | the rota and the clock |
| `npc_slag_kettley` | Odhran Kettley | Casting Floor | melter; boss of the raking shift |
| `npc_slag_penhallow` | Yusra Penhallow | Ingot Line | keeps the robot arms going |
| `npc_frost_fenn` | Rosalind Fenn | Filling Dock | dock foreman; boss of the loading shift |
| `npc_frost_clough` | Thaddeus Clough | Compressor Hall | engineer, listens to the compressors |
| `npc_press_brannigan` | Nkechi Brannigan | Hopper Yard | runs the yard; boss of the sorting shift |
| `npc_press_huxtable` | Sefton Huxtable | Hammer Floor | hammer man |
| `npc_press_mewes` | Lucan Mewes | Hopper Yard | night fence watch |

## 5. Shifts

Each works posts steady work through the `work` plugin (`flags.work_venue` on a room, with its own five events
on the shared verbs `serve`, `bill`, `douse`, `soothe` and `bounce`). Type `work` in the room to clock in; with
no venue underfoot, `work` lists them with the rest, which is also how Marta at the Franchise Strip points
people here.

| room | role | wage | boss |
|---|---|---|---|
| Slagworks Casting Floor | slag raker | 75 | Kettley |
| Frosthouse Filling Dock | cylinder loader | 70 | Fenn |
| Press Hopper Yard | hopper sorter | 70 | Brannigan |

## 6. Scavenging

- **`scav_press_hoppers`**, on Under the Wall (920,923), the slum side of the fence: punched blanks
  (`item_punched_blank`, new), scrap metal, steel plate, cut rebar, and now and then a scrap vest.
- **`scav_frost_racks`**, on the Sidings at 912,921, the Frosthouse's unwatched rear racks: coolant canisters
  (`item_coolant_canister`, new), plate gaskets, hydraulic hose, gauges and valves. The messages are about the
  cold getting through your gloves.
- The slag heap at 913,922 takes the existing `scav_industrial_salvage`.

## 7. Salvage Rites' move

Salvage Rites kept every id: its rooms (`zone_junkyard_shack`, `zone_junkyard_yard`, `zone_util_junkyard`),
`map_int_junkyard`, Dray, its furniture and power. Its door is now the tile at 915,922 (`zone_district_914_922`),
facing east onto Ladle Lane, and the rooms are re-parented onto it. The old link file
(`conn_district_918_906_west_ph14`) is deleted and `conn_salvage_rites_west` replaces it. Its model is bound by
name (`salvagerites` in model-registry.js), so it follows the name.

The scrap it buys goes up the lane to the Slagworks, which is why it's here.

## 8. The vacant plot on Ironside Street

919,906 (`zone_district_918_906`) is a fenced concrete slab, `building_type: vacant_plot`, walkable from
Ironside Street and Lever Lane, with a to-let board. It's held for the Art Deco buildings David wants on
Ironside. The Corbett Mansions flat that looked at Salvage Rites now looks at a vacant plot
(`marrow-midrises.mjs` says so too).

## 9. GLASS

The arms are in [glass/models/the-works.js](../../client/game/js/panels/glass/models/the-works.js), one per works,
each drawing its 3x2 block from whichever tile is asking (`blockKit` in
[glass/block-kit.js](../../client/game/js/panels/glass/block-kit.js), the same kit Golden Goose Gardens uses). The
registry binds the door tile by type and the five sealed tiles by `<key>_<c>_<r>`. The map shows one glyph spanned
over each block: an anvil throwing sparks (`bldg_slagworks`), a snowflake over a coolant tank (`bldg_frosthouse`)
and a stamping press (`bldg_press`).

### The names on the buildings

"The Slagworks", "the Frosthouse" and "the Press" are what the city calls them, and they're the zone names, but
none of them is written on a wall. The signs carry the companies:

- **The Hephaestus Forge & Foundry Company** is the Slagworks' official name. It's cut in the stone frieze over
  the door in two lines, and HEPHAESTUS alone on the tower's attic, in the deco face (`bakeSignText` font
  `deco`), each line cut twice: a dark shadow, then gilt.
- **Coldwater Refrigeration & Gas Co.** on the Frosthouse front and **Coldwater Munitions & Heavy Stamping Co.**
  on the Press's west band, each on an enamel plaque (`plaque()`): a dark field, stepped gilt ends, a pinstripe
  and studs. The Press's safety board and bay numbers stay plain stencil, as a works' would.

### The Slagworks

- A stepped concrete tower over the door (four set-backs to a mast and beacon), between riveted steel wings, with
  fluted pylons, sunbursts and a carved roundel of an anvil and crossed hammers either side.
- **Furnace windows** (`furnace()`): tall arched bays of small panes, each pane its own heat, some dark, some
  sooted, with a ladle, a crane hook or men in silhouette against the glow, and a flicker of light spilling out.
  ⚠ A lit face has to be at least 0.12 brighter by night than by day (luma), or GLASS's shader takes it for a
  wall and dims it grey; the rule is a comment above `FURNACE_DAY`. ⚠ The panes roll off the bay's place, never
  `night`, so the day and night captures match face for face.
- **The statue of Hephaestus** in the forecourt (bc 1, br 0): a bearded smith in a draped tunic, hammer up, holding
  the work to his anvil in tongs, on a rock and a stepped plinth engraved with his name and "Smith of the Gods", lit
  by two floods. He's weathered bronze except where people rub him for luck: the anvil's face and horn and his
  front toes are bright brass. Since 2026-12-15 the figure is a baked mesh of about 7,300 triangles
  (`client/shared/hephaestus-statue.js`), reduced from the Modelshop reference by
  `tools/mesh-gen/statues/hephaestus.py` and laid down by `glass/sculpture.js`. Edit the script, never the bake, then
  run `npm run shapes:bake` and `npm run lite:bake`. ⚠ `SMITH_HULL` in the arm has to hold the whole figure, or
  `gl:mesh` fails.
- **Three stacks** with soot bands, plinths and ladders, each venting a column of smoke (below), and two ladle
  cranes over the yards either side.

### The Frosthouse and the Press

- The Frosthouse: icicles off every ledge, frost runs down the stained concrete, black ice and hoarfrost at the
  foot of the walls, fog off the front, catwalks round the tanks, and white vapour off the compressor riser.
- The Press: roof cowls, tarped skylights, red louvres, and the drop hammer's flash every ten seconds through the
  shed's windows. Its stack smokes too, lighter than the Slagworks'.

### Smoke stacks (`drawPlume`)

Smoke columns are a new particle emitter in windshield.js, beside `drawSmoke`, called through the kit's
`plume()`. Each particle climbs a short jet off the lip and then a steady rise, widens late in life so the column
stays narrow low down, bends downwind with the live wind (`windOf()`) as t^1.6, and greys and fades as it goes.

- ⚠ **It sheds at glowPool's tier, not drawSmoke's.** A stack is seen from across the city, and at the near tier
  it was shed in every live frame.
- ⚠ **A works with no power doesn't smoke.** The hearths and compressors are electric, so a blackout stops the
  stacks with the lights (`scripts/shapes/power.mjs` counts every sprite). It doesn't go through `pushLight`,
  though: a brownout thins the lights, not the smoke.
- ⚠ **Two nights.** How dark the smoke is follows the sky (`_frameNight`, set per frame in `paintWindshield`),
  never the arm's own `night`, which a capture recorded. The furnace glow on the underside does follow the arm's
  `night`, as its other lights do.
- On canvas it draws three flat discs per particle. The deco layer drops a gradient fill without a word.
- **Billowed since 2026-12-27** (`RENDER_TUNE.glSmoke`, `gl/smoke.js`). `drawPlume` and `drawSmoke` push one source, a
  light of alpha 0 that carries `smoke`, and the smoke layer works every puff out in its vertex shader from the
  clock, lit by the sun and lumped by noise as Mount Cinder's column is. So smoke moves on every frame, however seldom
  the street is rebuilt. 0 draws the soft discs described above.
- ⚠ **The clouds are drawn after the city and test its depth, and smoke writes none**, so on a cloudy day the stacks
  smoked behind the sky. `drawCloudVolume` cuts the smoke's shape back out of the deck when the eye is under it.
- Gate: `scripts/client/smoke-puffs.mjs`.

### Testing it in the Modelshop

`__street` merges a `cells` patch onto the snapshot's cell, and the snapshot can be older than the tiles' power
wiring. A cell that comes through with `pw: 0` is a blacked-out tile: its arms run at noon, its windows go
dull brown at night and its stacks don't smoke. Patch `pw: 1` onto the works' cells when shooting them at night.

## 10. What isn't built

- **The hammer as sound.** The THOOM is ambient text on the tiles; no SIREN cue yet.
- **Freezing fog and black ice as hazards.** They're prose; nothing makes you slip or chills you.
- **The spotlights catching anyone.** Scavenging the hoppers carries no risk beyond the prose.
- **Supply between the works.** Nothing moves stock from Salvage Rites to the Slagworks or from the Slagworks
  to the Press; it's all in the words.
- **Job board gigs.** The shifts are steady work; no board posts errands here yet.
