# The wildlands: the ground between regions

**Status: built** (2026-09-27). The shared function, the bake, the flight/cab floor (2-D and GL), the highway verges, the walked void rooms and the World Map app all read it. The relief's high ground stands everywhere in the window and the flora is an ecology off the relief (both 2026-11-11).

## What it is

Every point on the surface that is not a placed tile is wildlands. Before this, four things each guessed what that ground was:

- the flight/cab floor, from the 73 tiles in its window (`fillOffMap`, with a hardcoded `BAY_SHORE_Y`), so the coast came out as a wedge;
- the highway verge, a dice roll every 18 tiles (`terrainAt` in `plugins/trucking/corridor.js`), which read as stripes from the air;
- the walked void, another dice roll per room (`mkRoom` in `plugins/voidwalking/index.js`);
- nothing at all for a map.

Now `wildlandsAt(x, y)` in `client/shared/wildlands.js` answers for all of them. It is a pure function of the world tile plus a baked field, so the server, every client and every seat agree about it.

## The pieces

| File | Role |
|---|---|
| `content/map/wildlands.json` | Authoring: each region's halo (`biome`, `reach`), the coast, how far each edge terrain carries on past a region's rim (`edge`), and the landforms (Mount Cinder and its range). |
| `content/map/routes.json` | Route numbers for the highways, keyed by the two regions a road joins. |
| `scripts/content/bake-wildlands.mjs` | Reads those plus the placed `map_world` tiles and writes `client/shared/wildlands-field.js`: distance to land, to the bay, to each region, and the terrain of the nearest region edge, on a 4-tile grid. `npm run wildlands:bake`; `--check` fails if stale. |
| `client/shared/wildlands.js` | The rules. `wildlandsAt`, `wildlandsColour`, `landformHeight`, `routeNumber`, and the relief's `reliefAt` and `groundZ`. A factory (`createWildlands(field)`), bound once to the shipped field. |
| `client/shared/relief-rules.js` | What one tile of the relief is (`reliefTileAt`): the rules the game and the preview page share. |
| `scripts/content/relief-core.mjs` | The relief bake: uplift, strata, erosion, terraces; road routing for the preview. Pure ESM, so the browser runs it too. |
| `tools/worldmap/relief.html` | The relief preview: bakes `relief` in the page with sliders, layers, cross-sections and routed roads. |
| `client/shared/ground-palette.js` | `BIOME_GROUND`, moved out of `windshield.js` so the map and the floor share one palette. Adds `scarlet` and `lava`. |
| `client/shared/worldmap-render.js` | The map canvas, for the tablet app and anything else that wants it. |
| `plugins/worldmap/` | The World Map tablet app and the `worldmap` verb. |

`content/map/` is a non-table folder (`NON_TABLE_DIRS` in `scripts/content/lib.mjs`): the DB import skips it and only tooling reads it.

## The rules, in order

1. **Sea.** North of the coast line (the coast region's north edge plus `coast.offset`, wobbled) or the bay running out north of itself. The coast runs the whole width of the map.
2. **Region edge carries on.** Within `edge[terrain]` tiles of a region, the terrain at the nearest edge tile continues, with a sharp, noise-warped boundary. A cliff line becomes plateau with a cliff rim, so a mesa that meets a region border finishes rather than being cut off.
3. **Base country.** Dirt at the edge of the built world, going over to rust mesa further out (`wildMix`, unchanged from the old floor).
4. **Halos.** Each region's `halo.biome` spreads out over `halo.reach` tiles, noise-warped, weights normalised so two halos that meet mix.
5. **Landforms.** Ash fall along a volcano's plume, then the cone: basalt high up, ash on its lower slopes, lava in the crater and in live flows.

The answer carries a `blend` (biome weights, for colour) and a `terrain` (a real terrain key, for tiles and prose).

## Rules worth knowing

⚠ **Render and prose only. Never `surfaceAt`, never collision.** "No placed tile here" is how `regionGates` and voidwalking find the edge of the world. The one exception is the solid mountains, Mount Cinder and its range (below), which you can fly into.

⚠ **A verge is flat.** `wildGroundAt` only ever answers a passable terrain: a region's cliff line carrying on past its rim, a ramp and a plateau top all read as `redrock`, scree as `gravel` and water as `sand` (`EDGE_FLAT` and `WILD_GROUND` in wildlands.js), so nothing raises a massif on the shoulder or strands a walker. `gl:wildlands` fails on an impassable answer.

⚠ **The legacy local-frame road keeps its roll.** An unanchored corridor has no real coordinates, so `terrainAt` reads the wildlands only when `route.anchored`; every pinned regress road is unchanged. (Until 2026-11-11 the anchored branch was described here and not in the code: every highway rolled its verge.)

⚠ **Void rooms still draw the roll** before overriding it, so the RNG stream under the name and description does not move. A room with a position then stands on `wildGroundAt`'s terrain, folded onto ground with prose (`WALK_TERRAIN` in plugins/voidwalking/flavour.js); `grass` and `basalt` are walked grounds the roll never makes. voidwalking's regress fails if any ground the wildlands can answer has no prose.

⚠ **The GL floor samples a texture, not the function.** `wildTexture()` in `windshield.js` builds a 2-tile-per-texel RGBA image once (rgb colour, a = sea) and `gl/floor.js` samples it on unit 7 past the map window. The waterness it gives overrides the clamped boundary tile's guess, which is what makes the far coast run the right way.

⚠ **Move a region, re-bake.** The field is derived from placed tiles. `gl:wildlands` (in `pretest:regress` and `shapes:smoke`) fails if it is stale.

## Mount Cinder is solid (2026-11-10)

The one exception to render-only. A volcano with `peakTiers` in `wildlands.json` stands up inside `solidRadius` as a steep cone (`coneAt`, `landformBands` and `landformTile` in `client/shared/wildlands.js`):

- **The server** fills the map window's empty cells over it with banded high ground (`coneCell` in plugins/flight/state.js: `hi`, `cf`, and `lf` for the part). GLASS 1 draws those as terraces.
- **GLASS 2** draws the whole cone as one smooth ground-mesh surface (`drawConeMesh` in windshield.js), with lava glowing and smoking in the crater. Past the map window, `drawFarLandforms` paints its outline on the horizon out to 380 tiles, at the same heights.
- **The cockpit** floors the aircraft on it (`landformFloorFt`) and crashes her on contact anywhere but the `ledge`, a flat bench on the north-east flank that lands like a field.
- **You can fly over it** (2026-12-22). The summit is 66 bands, about 28 tiles, which is about 10,500 ft on the altimeter. The flight eye used to stop climbing at 3,000 ft (seven tiles up); it now carries on, quickly at first and then easing off (`zAbove` in `client/shared/world-scale.js`): 16,000 ft is about 38 tiles up and 40,000 ft about 60. `zToFt` is the same curve backwards, and it's what puts the collision where the rock is drawn. Every aircraft's service ceiling clears the summit.
- ⚠ **Lava kills** (2026-12-22, `client/shared/lava.js`). `lavaTopZ(x, y, ms)` is the top of any lava there: a live flow, the lake, the lake risen in an eruption, and the fountain over it. Cold flows are rock. The cockpit crashes her on contact (`lavaTopFt`), and the server does it for a landing, a pilot who ejects over it, and a text pilot (who gets one warning about a minute out, with the height they need). `crash(live, 'lava')` kills everyone aboard and deletes the aircraft: no wreck, nothing to salvage. The shader floods the crater by the same sums (`lakeLift` in gl/volcano.js), so change the two together.
- **Trucks and walkers can't reach it.** The nearest highway is 68 tiles from any lava and a rig bogs down 24 off the road, so there's no rule for them; trucking's regress fails if a road ever comes within reach.
- ⚠ Within `fade` tiles of any placed tile the cone comes down to nothing. A placed tile on the mountain would hole it, so rooms on the rim need an exemption first.

## Real height and the new cliffs (2026-11-30, `RENDER_TUNE.groundZ`)

Phase 5 of [wildlands-relief.md](proposals/wildlands-relief.md), started. The wildlands have real height in GLASS, and the cliffs are part of that height rather than boxes stood on a flat floor.

- **One rule, written twice**, in [gl/ground-height.js](../client/game/js/panels/gl/ground-height.js): `GROUND_HEIGHT_GLSL` and its JS twin `groundHeightAt`. The planes are `groundHeightTex()` in windshield.js: the tier's rise (tier × `CLIFF_TIER`) and the gentle part. Height is the tier plane squeezed into a cliff (`gzCliffStep`: a talus, two walls with a bench between them, and buttresses and gullies along the line) × `groundCliff`, plus the gentle part × `groundZScale`, read at a warped position so cliff lines wander off the grid. Change one copy, change the other.
- **The floor marches** its ray through that height (`gl/floor.js`, at most 80 strides and a 7-step refine), so a hill can stand above the horizon. A stride is as long as the nearest cliff is far (`cliffDistance`, the planes' third channel). Steep ground is lit from the height's own normal and takes its beds, joints and scree from [gl/cliff-rock.js](../client/game/js/panels/gl/cliff-rock.js), and a cliff throws a shadow. The traps are in [glass-notes.md](reference/glass-notes.md#cliffs-up-close).
- **The ground layer** (road, paint) rides the same height in its vertex shader (`gl/ground.js`).
- **The eye** of a seat on the ground (truck, walker; not aloft, afloat or a free camera) is lifted by `groundLift(v)` in `makeCam`, the floor's own camera and the chase aim, and the own ship's model rides it in `ownShipBaseWz`.
- **The old massifs aren't drawn in the wildlands** while it's on (`wildCliffOff`). A region's authored cliffs keep theirs; the height is 0 in every region.
- **What stands on it:** the scatter cards are lifted at their anchor on the CPU in `gl/world.js` (they're made fresh each frame, and `_gz` marks one already lifted). The world's solids (other vehicles, hoodoo spires, the street kit) are lifted per vertex in `gl/solids.js`, so a rig on a slope pitches with it; the own ship and the cabin are left out, since `groundLift` already lifts the own ship by its centre.
- **Mount Cinder keeps its own ground.** Under a landform with `peakTiers` the height fades to 0 from its `radius` in to its `solidRadius` (`groundHeightTex`), so `drawConeMesh`'s cone stands where it did and the country rises round its foot.
- **Aircraft** floor on it: `reliefFloorFt` (windshield.js) is the relief's height as feet on the render curve, and the cockpit takes the higher of it, the deck and Mount Cinder for `groundFt`. A contact where the ground is steeper than 0.9 (world z per tile, `reliefSteepAt`), or ground that rose more than 25 ft in one frame (a face flown into), is a crash; a gentler hillside lands like a field.
- **Trucks** feel the grade: `reliefGradeAt` along the heading, clamped to 12%, goes in as `input.grade` and `stepTruck` (flight-model.js) takes g along the road off the speed. It's the same for every rig, so a loaded one is the one that can't hold a climb and heats its brakes coming down.
- **Walkers** are told: a void room with higher ground within seven tiles names the cliff and which way it lies, and one in drift names the dust and tumbleweeds (`landLine` in plugins/voidwalking/index.js, off the position, never the room's stream). The trail itself always has a passable line, so no exit is refused.
- **Phones** march in at most 28 strides instead of 80 and draw no cliff shadows (`groundZSteps` and `cliffShadow` in `PHONE_TIER`).
- **People, animals, lights and decals** stand on it too: `gl/world.js` lifts each fauna record (`actor` and `inst`), light sprite and decal point by the ground under it, once a frame (`_gz`), before anything draws them. A bird keeps its height over the ground. The own ship's lights (within 0.15 tiles of her) are skipped, since `groundLift` already raised her.
- ⚠ Buildings on the mass layer aren't lifted (there are none in the open wildlands). The cone wasn't checked in the browser: the harness has no server cone cells.
- Tunables: `groundZ` (0 is the flat floor exactly), `groundZScale` 3, `groundCliff` 4, `cliffShape`, `cliffRock` and `cliffShadow` (0 turns each off). The march cost about 1 to 2 ms a frame at 960×540 in the Browser pane.

## The Cinder Range (2026-12-22)

The mountains Cinder stands in front of: a landform of `kind: 'range'` in `content/map/wildlands.json`, solid like the cone and answered by the same functions (`coneAt`, `landformTile`, `landformBands`), so the server's cells, the cockpit, the World Map and GLASS agree.

- **`spine`** is the crest, a list of `[x, y, height, half-width]`. Height is a fraction of `peakTiers`, so high and low nodes are the summits and the passes. `rangeShape` in wildlands.js drops the ground away from it on both sides, and that's the outline: where the range may stand. A second range is another entry, no code.
- **What stands there is carved by water** (2026-12-30). [range-carve.mjs](../scripts/content/range-carve.mjs) raises the ground along the spine while streams cut it down, brings down faces too steep to stand, drops what was cut at the foot, then scales it to the spine's heights. `wildlands:bake` ships it as `carve` in the field, on a grid of 0.8 tiles, which is also the mesh's grid, so what you see is what you hit. `carve` on the landform in wildlands.json overrides any of its numbers: `cut` (how deep the streams go), `stand` (the steepest a face can be), `rough` (how far the streams wander) and `toe` (how wide the foot is, in tiles).
- ⚠ **The carving never leaves the outline, and it runs after the relief**, which goes by the uncarved range (`rangeHeight`). So recarving moves no ground and no road. The `wildlands` gate checks that, that the valleys drain, and that the mesh agrees with `coneAt`.
- **The ground under it** (`groundHeightTex`) goes to 0 as the range rises, so no sandstone mesa stands through it.
- **`landformTile` is kept by tile.** A pilot's window asks it for about 5,300 cells and their neighbours every push.
- ⚠ **Keep it off the highways.** The mesh is drawn over whatever the corridor lays. Trucking's regress checks twelve weeks of roads against every solid landform.
- ⚠ Moving or reshaping a landform changes the relief, so re-bake: `npm run wildlands:bake`.

## Mount Cinder up close (2026-11-30, `RENDER_TUNE.volcanoGL`)

Within 360 tiles (`VOLCANO_NEAR`) GLASS draws Mount Cinder with its own layer, [gl/volcano.js](../client/game/js/panels/gl/volcano.js), in place of `drawConeMesh` and the far outline. The floor state carries its frame (`volcanoFrame` in windshield.js); the meshes are built once per landform in world tiles.

- **The cone** is coneAt's shape on a finer polar mesh (104 rings by 320), the flows are strips laid on it (about 20,000 vertices), and the range is a square grid at 0.8 tiles. Past 90 tiles from its edge a mountain draws a coarser grid. ⚠ The meshes are generators, built about 3 ms a frame (`hillMesh`), because the mountains are in range of all of Coldwater and built whole they'd be a stall.
- **The breach** (`breach` on the landform: bearing and width) is one side of the rim blown out down to the lake's level (`craterFloor`), facing Deadwater. It's how you see the lava lake from below the summit. `gullies` is how deep the flanks are cut, `steep` how sharply they rise.
- **Lava flows** are content: `flows` on the landform (bearing in degrees from east toward +y, width, wander, reach, and `from` for a vent part way down the flank). `wildlands.js` works them into `l.runs`, each flow with a lobe broken out either side of its foot (`lobes: 0` for none), and `flowAt` is a run's middle and half-width at a radius. The solid cone and the picture both read it, so a flow's cells are `lava` for the map, the prose, the server's steam and lights. The cone's gullies are filled where a flow lies. Re-bake after editing.
- **Old flows** are `cold`, the same fields. They're look only: their cells are ordinary flank.
- **A flow is a strip of mesh, not a colour on the cone** (`buildFlows` in volcano.js): a bank either side, the lava in the channel between, and a steep front at the end. The cone's own mesh stands back 0.35 under it. The flows have a shader program apart from the rock's, because one with both was past `gl:shader-size`'s limit. ⚠ `aMat.y` is how long the lava takes to get there, not how far it is, so scrolling the pattern at one rate moves it fast at the vent and slowly at the foot, and slabs drawn out at the top bunch up lower down. Don't scroll it by distance.
- **The crust** (`crusted`) is torn skins on a bright river at the vent and wide black slabs at the foot. How far each seam gapes is noise, some are healed shut, and that is what stops the slabs all being one size. The middle of a flow runs as one and the margins hang back, with a torn, bright line between. A surge runs down every so often: the vertex shader lifts it and the fragment shader opens the crust, off the same wave. Far off it goes over to its own average, or it glitters.
- **The front** (`rubble`) is broken blocks with light in the seams that gape, creeping down its face. Sixteen blocks a front (`buildRocks`) let go, roll, and go black where they stop. The ash beside a flow is scorched.
- **The lake** in the crater lies flat and turns slowly.
- **The fountain** is 120 bombs thrown off the lake in bursts, with a glow over it after dark.
- **The falls** are `falls` on a flow, `[{ at, drop }]`: how far down the flank and how many bands. `fallStep` in `wildlands.js` lifts the ground toward the lip and lets it down into a hollow below, so the cone, the landing rules and the picture have the same cliff. `buildFlows` puts eleven rows over the half tile that drops, stands the sheet clear of the rock, and gives lava just off a fall a longer normal; the shader reads that length to part the sheet into strands and to light the pool. The splash is `buildSplash`.
- **An eruption** is `eruption: { every, last, cycle }` on the landform: one in each `every` seconds, at its own moment, about `last` seconds long. `client/shared/eruption.js` works it out from the wall clock and nothing else, so every player sees it together and the server sends nothing. The ground shakes for 18 seconds, then it bursts, holds and dies away. It drives `uErupt` (its fire, how long since the lava came over the lip, its size) and `uMood`. Three things in it harm people: the lava ([lava.js](../client/shared/lava.js)), and the ash and the bombs, below.
- **There are four kinds** (`KINDS` in eruption.js). A **fountain** throws lava. A **blast** sends an ash column to more than twice the ordinary height, where it spreads out flat. An **overflow** is quiet, lasts nearly twice as long and sends the most lava down. A **steam** burst is short and white and sends none. Each is a row of numbers: `power` is how violent it is and is what you hear, `fire` is the fountain and its light and is what burns, and `ash` and `steam` are the column's.
- **The moods** (`moodAt`) run on `cycle`, 24 eruptions or six hours, with one great blast late in each. Over about three hours before it the mountain gets restless: whiter steam, a brighter crater, vents steaming on the flanks, and up to about 18 small quakes an hour (`quakesIn`, heard only). Afterwards ash lies on the snow and the old flows glow in their seams, and both fade over the next three or four hours. The live flows dim between surges (`heat`). With no `cycle` there are only fountains and no moods.
- **What it throws about** is [gl/eruption-fx.js](../client/game/js/panels/gl/eruption-fx.js), a program of its own: the shock of the burst going out at the speed of sound, three avalanches of hot ash down the first three cold flows (`SLIDES`), bombs that trail smoke and land, forked lightning, and the vents. One buffer, placed in the vertex shader off the clock. Nothing in it is solid. The avalanches harm nobody.
- **The ash and the bombs** are [fallout.js](../client/shared/fallout.js), which the server and the page both use, so what hurts somebody is what they could see coming. A blast's ash goes down the **day's wind** (never the gust, or two readers would put the cloud in two places) at 1.8 times its speed on the ground. It spreads to the sides and thins as it goes: about 0.85 at 40 tiles, 0.6 at 100 and 0.35 at 170, falling for five minutes at the mountain and longer further off. An ordinary blast's gets 130 tiles or a little more, and the great one's 260, so Coldwater gets some when the wind is that way. The column leans down the same wind (`driftOf`), its shadow with it, and the curtain under it is drawn from the same numbers. 26 bombs each have a place they always land, and which of them fly in each 27 seconds is a roll both sides make; the shader is told by a bit each (`uBombs`).
- **What that does** is [plugins/volcano](../plugins/volcano/README.md) on the ground, with the words for text players, and [systems-flight.md](systems-flight.md) in the air.
- **Its surge** runs down every live flow (`surgeAt`). Each flow's clock starts at its own multiple of 128, and a lobe carries on from its flow's, so the head of the surge reaches each in turn. A flow whose clock passes 128 would show two.
- **The lake rises** through the 18 seconds before it bursts, up to 3 tiles in the biggest one (`lake` on the eruption, `LAKE_RISE`). It climbs the crater walls and lifts the head of the river, easing back to the river's own level before the first fall (`LAKE_SPREAD`). It's highest as it bursts, and drops as it pours out down the flows.
- **It's heard** late, as thunder is (`thunderDelay`), by `client/game/js/eruption-sound.js`, out to 340 tiles. The view that hears lightning hears this, and on foot the page does (`foot-sound.js`), since the paint is a worker's and has no audio: until 2026-12-30 an eruption was silent on foot. Between eruptions the mountain is `mountain-audio.js` ([field recordings](systems-procedural-audio.md#field-recordings)). A view opened halfway through starts from there and doesn't play what it missed.
- `RENDER_TUNE.eruptAt` holds one still, that many seconds in, `eruptKind` picks which, `eruptWind` (`{ dir, kph }`) sets its wind, and `eruptMood` holds a mood: `await __glMountain({ tune: { eruptAt: 66, eruptKind: 'blast', eruptMood: { unrest: 0, fall: 0.9 } } })` in the Modelshop. Set `eruptAt` to -1 for a mood with no eruption.
- **The small life** is two layers of their own, off on a phone. `RENDER_TUNE.summitAir` ([summit-air.js](../client/game/js/panels/gl/summit-air.js)) is the range's: hoods of cloud on its highest peaks and snow blown off its ridges. A hood stands still while the day's wind goes through it, comes and goes over an hour or two at each peak in its own time, and is commoner at dawn, at dusk and under cloud. It's marched through in the shader, and stops at the rock by the mountains' height map, so you can fly into one and the summit shows through it. The snow comes off the crests that lie across the wind, from about 10 kph, and rain keeps it down. `summitHold: { cap, blow }` holds both, 0 to 1. ⚠ It waits for `mountainLight`, whose height map it reads.
- **The hot air** is `RENDER_TUNE.heatAir` ([heat-air.js](../client/game/js/panels/gl/heat-air.js)), within 150 tiles: cards over the lake and the live flows that show the picture behind them a pixel or two out. The copy it reads is [core/scene-copy.js](../client/game/js/panels/gl/core/scene-copy.js), only as big as the lava is on the screen, which a balcony's bent glass uses too. It moves nothing where the page's own sky shows through.
- **The column** is 210 camera-facing puffs rising from the lake, leaning along the plume's bearing, lit by the sun and orange underneath, with lightning in it now and again.
- **The range's rock** is beds of old lava on the steep faces, and rubble on easier ground, down the gullies and round the foot. Old snow lies high up, lower on the north sides, and runs down the gullies in tongues. Where the gullies are is `aMat.y`: `runoff` hands each point's rain down the steepest way as the mesh is built.
- ⚠ **The mountains don't take the frame's fog band**, which is full by 34 tiles in any weather. `aired` in volcano.js is their own haze, and `murk` in `volcanoFrame` is how fast each weather hides them.
- **The light** (2026-12-30, `RENDER_TUNE.mountainLight`, 0 is off) is [gl/mountain-light.js](../client/game/js/panels/gl/mountain-light.js). Both mountains go on one height grid (1.25 tiles a cell, with 90 tiles of country round them), and that makes one texture that the mountains' layer and the ground both read: the height the sun's shade reaches, the same for the light of an eruption, the ash column's shadow, and how deep in a valley a place is. A shadow is a height, not a yes or no, so one read answers for a peak and for the plain under it.
- **The sun's shade is a sweep** across the grid, each row handing the next its shadow. It's about 3 ms, a slice a frame, and is done again only when the sun has moved enough to see. The whole texture changes at once. After dark a moon does the same, fainter. The lowest sun it's worked out for is `MIN_RISE`.
- **An eruption lights** the range, the plain (less behind a ridge) and the clouds over it (`uFire` in gl/cloudvol.js), by night far more than by day, and wavers a little with the fountain (`eruptionGlow`).
- ⚠ The column's shadow is laid along the bearing its puffs lean, by the same sums as the puffs in volcano.js `VERT`. Change one, change `stampPlume`.
- ⚠ Buildings, vehicles, people and trees don't take the mountains' shadow. `mountainlight` holds the sweep to a plain walk toward the sun.
- **The Null camp** is `camp` on the landform (owner, bearing, dist, r, cloak): three black huts, a mast and dish, and seven emitter pylons, standing on the ground's height, on the north-east foot between the mountain and Deadwater. The cloak shows a crawl of hex cells and a rim of sky; it drops for about half a second every 11, and fails within a few tiles of the eye. The pylons' cyan lamps always show. Render only: nothing on the server knows it's there.
- **To look at it:** `await __glMountain({ at: [790, 995], z: 0.6, look: [742, 1060], up: 9, hour: 10 })` on the Modelshop paints it from any tile, hour and weather and saves the picture. `frames: 40` times it. `field` is a weather field, for clouds over it.

## What the wind moves (2026-11-30, `RENDER_TUNE.drift`)

Tumbleweeds, dust devils and roof plumes from [gl/drift.js](../client/game/js/panels/gl/drift.js), and the dust that blows along the ground from [gl/dust.js](../client/game/js/panels/gl/dust.js). It all goes by the tile, the wall clock and the wind the flags read (`windFromView`). No server state.

- **How much** is content: `drift` on a halo in `content/map/wildlands.json`, read by `driftAt(x, y)`. The Reach is 1, the Scarletwastes 0.55, Terminus 0.4. Full inside the region, easing out over 80% of its reach. Re-bake after editing.
- **Tumbleweeds** live on lanes in 0.7-tile cells within 7 tiles of the eye. They roll downwind at 3 to 6 m/s in a 20 kt wind, bouncing and spinning, and sit still below about 5 kt.
- **Dust on the wind** starts at about 9 kt: sand in thin streaks along the ground, veils off it in the gusts, and haze. Bare dry country with no halo gets half of what `drift` 1 does. [Dust on the wind](reference/glass-notes.md#dust-on-the-wind-render_tunedust-dusthalf) says how it's drawn.
- **Dust devils** rise on a warm, dry afternoon (about 11:00 to 18:00, no rain) in a 2 to 15 kt wind, last three and a half minutes and wander downwind. There are one or two in sight at most times, never within 180 m.
- **Plumes** come off the lee edge of a roof as a gust gets to it, over about 9 kt.
- ⚠ **Sizes are true scale.** A tile is about 18 m (`client/shared/world-scale.js`), so a weed is about 0.05 tiles across and can only be seen within a few tiles of a low eye. That's why they're packed close; spreading them wider only puts them on the horizon line.
- `DRIFT_TUNE` in drift.js and `DUST_TUNE` in dust.js hold the numbers.

## The relief

**Built 2026-10-26 (phases 1, 2 and 4 of [wildlands-relief.md](proposals/wildlands-relief.md)).** One carved height field for the wildlands, baked into the field and read by `reliefAt(x, y)` and `groundZ(x, y)`. The World Map draws it, the anchored highways are routed along its valleys, and the void corridor raises its massifs from it; see [decision 1 in the void-travel doc](systems-overland-void-travel.md#the-four-decisions-settled-2026-08-21).

- `highGroundAt(x, y)` is the corridor's massif: `null` on the valley floor (tier 0), `'plateau'` where no neighbour stands lower and `'cliff'` where one does, so a step from tier 1 to tier 2 is a rim too. `groundTierAt(x, y)` is the band; the corridor ships it as `flags.tier` past tier 1, the flight cell's `hi` carries it, and the windshield lifts the massif a band per tier (`CLIFF_TIER`), so an escarpment reads as stacked cliffs. See [systems-terrain.md](systems-terrain.md#high-ground-cliff--plateau--ramp-2026-08-12).
- **The flight floor shades from it.** `reliefShadePlanes()` gives the relief's ground height and how far into the wildlands each cell is (0 under a region, 1 past a 6-tile rim band). `reliefShade` in `windshield.js` fades the old badland terraces (`wildsRelief`) out by it and adds the relief in, and `gl/floor.js` reads the same two planes as an RG16F texture on unit 8, so the near raster and the far shader agree at the window edge (`__glFloor`'s `wilds` scene measures it). A region keeps the terraces it was authored with. `RENDER_TUNE.relief = 0` restores the old floor exactly.
- `reliefGrid()` is the relief's cells as [relief-route.js](../client/shared/relief-route.js) reads them (height, tier, drainage, closed cells, distance to raised ground), built once on first use. The router, `routeOnGrid`, is shared with the preview page.
- **Every pair of regions a highway joins gets a pass** in the bake (`passes` in `wildlands.json`): a meandering band of lowered uplift between the two, so erosion carves the valley the road takes.

The bake (`relief` in `wildlands.json`, run by `relief-core.mjs` from `bake-wildlands.mjs`) works on 2-tile cells: uplift by province (each region's surroundings have their own uplift, rock and moisture), layered strata with hard caprocks, a few hundred passes of stream-power erosion and creep, then terraces pulled toward each caprock. Hard beds hold a face and soft ones slope back, so a canyon cut through two caps has two cliff bands and a bench between.

- `groundZ(x, y)` is the ground's height in world z (`zScale` per tier). 0 under every region, at the shore, and with no relief.
- `reliefAt(x, y)` is `{ z, h, tier, step, flow, wet, form, biome, terrain }`. `form` is one of `cliff`, `ramp`, `scree`, `wash`, `lakebed` or `ground`. `terrain` is always a real terrain (a wash is `gravel`, grassland is `grass`); `biome` is the preview's vocabulary, which reaches the ground palette in phase 6.

⚠ **Render and prose only, like everything else here.** Ask it only about unplaced ground.

⚠ **The ground is flat under every placed tile.** The ring of cells round a region is held at 0, and the bake reads every placed tile back through `groundZ` and fails if one is above 0.02.

⚠ **The volcano is locked.** Mount Cinder's cone joins the height but no erosion or pit fill touches it, so its crater and its plume are as they were. `gl:wildlands` checks it still rises from its foot to its rim.

⚠ **The bake carves off the field it is writing**, through `createWildlands(out)`, never the shipped module: the coast and the volcano are inputs, and the shipped module is the previous bake.

⚠ **`--check` compares the relief within a rounding step.** The erosion runs the volcano's `Math.pow` and `atan2`, which may differ in the last bit between V8 versions. Everything else in the field is compared exactly.

⚠ **The edge of the bake is open.** Water leaves the rect at its own height. A closed edge laid a dry lakebed along half the border.

**What it costs.** The field went from 17 KB to 67 KB over the wire (brotli; 617 KB raw). The planes are stored as residuals from the gradient predictor at the precision the rules need (height to 1/1000 of a tier, drainage only above 2^6), which is what brought them down from 101 KB. The bake adds about 2 s to the 7 s it spends reading the zone files.

## High ground past the corridor (2026-11-11)

The server raises the relief's tiers into massifs only on the void corridor's own cells, within 24 tiles of a road and past `HIGH_OFF`. Past that band a window cell is `air`, so from a cockpit the raised country stopped in a straight line either side of the highway. Now the windshield raises an `air` cell itself when `groundTierAt` says it stands on a tier (`reliefCellAt` in `windshield.js`): the same cell the corridor would have sent, `hi` the tier and `cf` the sides it continues on. About a third of the wildlands is on tier 1 or higher, so this is most of the visible change in elevation.

- ⚠ **A neighbour the server sent answers for itself.** Across the corridor's edge, a verge cell inside `HIGH_OFF` is flat whatever the relief says, and the raised cell walls toward it. Only another `air` cell, or the window's edge, is asked of the field.
- ⚠ **Render only, and never written back into the map.** The radar, the boat view and the street life read the window as the server sent it. No cell crosses the wire, so it costs no egress.
- **A far inside tile is one quad** (`drawFlatCap`): past `RENDER_TUNE.reliefCapNear` (9 tiles) a raised tile with no open side draws as one quad between its four warped corners, lit by the same key, tone and mottle as the full cap fan. Corners are cached by world corner. Phones and the GLASS 1 fallback use the quad at every distance (`PHONE_TIER`, `GLASS1_BASIC`). Rims always take the full massif.
- `RENDER_TUNE.reliefMassif = 0` leaves the far country flat, as before.

## Flora (2026-11-11)

What grows in the wildlands is one ecology, shared by the windshield and the walked void.

| File | Role |
|---|---|
| `content/map/flora.json` | The species: a name, a growth form, colours, a size range, the ground it grows on (`where`, relief biomes with weights), the moisture and slope it tolerates, how tightly it grows in stands (`patch`), an optional halo it needs (`halo`), and the line a walker reads. Plants per tile by ground (`density`), more of them inside a halo (`thicker`), and the low growth between them (`under`). Baked into the field by `npm run wildlands:bake`. |
| `client/shared/flora.js` | The ecology. `floraAt(x, y, top)` is the plants on a tile (or on a massif's cap), at most three, each with a tile-local offset and a seed; `floraPlaced` is the same for a region's own scrub or red rock, which has no relief under it; `floraUnder` is the low growth round the Reach; `floraLine` is the commonest species over a 5×5 patch, as its line; `floraGround` is the habitat's name for the ground. A pure function of the tile, cached by tile. |
| `client/game/js/panels/glass/flora-draw.js` | One painter per growth form (`shrub`, `columnar`, `paddle`, `cholla`, `barrel`, `rosette`, `yucca`, `joshua`, `ocotillo`, `organpipe`, `hedgehog`, `sotol`, `ribs`, `paloverde`, `juniper`, `broadtree`, `feathery`, `grass`, `flowers`, `snag`, `thorn`), sized in metres. It knows no species. |

The rules: a species' fitness on a tile is its weight times its liking for the ground, the moisture and the slope (best mid-range, thinning to the edges, nothing outside). A slow noise of its own makes it grow in stands. A coverage noise opens clearings, and moisture sets how many plants the ground carries. So a wash has mesquite, tamarisk and rabbitbrush, a wet flat bunchgrass and wildflowers, scree agave and barrel cactus, a dry flat creosote and bursage, a tableland top juniper and sagebrush, and the Scarletwastes halo the Wildblood's wildthorn. Scrub ground and the country round it, which is mostly the Reach, has twelve species of its own.

- **Drawing.** A species has three variants, each a card baked once per light, as big as its painter reaches (`plantReach`, `drawPlantBB`), mirrored per plant off its seed. The card is held on the species, so a plant on screen costs no key and no closure. On the GPU path a tile that carries only plants is drawn straight from the sweep and never becomes an item. Near the eye the trees and bushes are grown plants instead (`grownFloraGL`): cottonwood, mesquite, juniper, willow, tamarisk and every shrub ([park-trees.md](proposals/park-trees.md#the-wilds-trees-and-bushes)), and every cactus, yucca, agave, flower patch and tuft of grass ([desert-plants.md](proposals/desert-plants.md)).
- **The stone follows the ground too.** `wildGeo` picks a wild tile's rock, spires and bone by the relief's ground, so mesa stubs no longer stand on grass. With the flora on, the scrub's own rock share is thinned to one tile in six, and the saguaro and brush tuft it used to roll are the ecology's.
- **Plateau tops** out in the wildlands carry plants on the cap, at its height.
- **The walker.** A void room's description ends with `floraLine` for its position, except on ground the prose calls ash or salt. It reads the position, never the room's stream, so no name or description moved.
- `RENDER_TUNE.flora = 0` is the old scatter exactly.
- **The floor under the plants is the relief's ground too** (see below), so a grass flat reads gold rather than red rock.
- ⚠ **Render and prose only.** A plant is never collision, cover or a resource.

## The ground out there: one answer for floor, verge and walker (2026-11-11)

Three things used to say what the ground between regions was, and none agreed. The floor painted the halo blend, an anchored highway's verge rolled scrub, ash, red rock or marsh every 18 tiles, and a void room rolled again. From the air every highway ran through a 48-tile stripe of unrelated ground, and a walker on the Coldwater grass plain was told about drifting ash.

`wildGroundAt(x, y)` in `client/shared/wildlands.js` is now the one answer, read off the carved relief: `{ ground, terrain, tint, out }`.

- **`ground`** is a ground-palette key: `prairie` (dry grass), `wash` (pale sand and gravel), `scree`, `hardpan`, `alkali`, `scrub`, `badlands` or `redrock`. The first three are new in `client/shared/ground-palette.js`. Null for the volcano and a region's edge band, which keep the halo blend.
- **`terrain`** is a real, passable, flat terrain: `grass`, `gravel`, `scrub`, `redrock`, `hardpan`, `alkali`, `ash`, `basalt` or `sand`.
- **`tint`** is how far the floor's colour moves from the halo blend toward the ground's own. It fades to nothing across the 6-tile band at a region's rim, so a region's halo is untouched where it meets the region.
- **`out`** is true at least a tile clear of anything placed.
- Cached by whole tile, because the corridor asks it for every cell of a push and the truck's surface check every tick.

Its readers:

| Reader | What it takes |
|---|---|
| The floor (`groundColour`) | The near LUT (`fillOffMap`), the 2-D far field (`farGround`) and the GL far field (`wildTexture`) all colour through `wildCol` in windshield.js. `RENDER_TUNE.reliefGround = 0` is the blend alone. |
| The anchored corridor | `terrainAt` gives the verge `terrain`. Every cell `out` in the country carries `wild_verge`, and `wild_ground` when there is one; `districtBiome` makes `wild_ground` the cell's biome, and `deriveSurfaceCell` ships `wv`. `groundLUT` colours a `wv` cell exactly as the floor beside it, so the band has no edge. |
| The walked void | `walkTerrain` gives a positioned room `terrain`, after the roll is drawn. |
| Heat, birds, the journey readout | `GROUND_HEAT` (thermals.js), two hawk habitats (birds.js) and `JOURNEY_SUBSTRATE` (tablet-os.js) know the new grounds. |

- ⚠ **A grass verge is never parkland.** `grass` maps to the city's `parkland` biome through `TERRAIN_BIOME`, which plants trees and lays turf; `wild_ground` outranks it, so a grass verge is dry `prairie` from the air.
- ⚠ **A gravel verge grips as a shoulder** (`surfaceUnder`), so a truck off the road in a dry wash has the shoulder's grip rather than the open verge's. That is what a wash floor is.
- ⚠ **wildTexture is built once a page**, so a live `reliefGround` toggle reaches the far field only after a reload.

## The World Map

Tablet app `worldmap` and verb `worldmap`. The server sends the placed tiles (one character per tile, by biome) and this week's road polylines with route numbers; the client draws the wildlands itself from the shared field, so there is no egress for it and the map cannot disagree with the ground. The tablet imports the renderer lazily, so the 172 KB field is only fetched by someone who opens the app. Everything is visible (no fog of war). Between the regions it draws the relief: a hillshade off `groundZ`, a contour every quarter of a cliff band, cliff faces in the rim's dark rock, scree, and dry washes in pale sand; hovering a cliff or a wash names it. Building the map's ground costs about 0.4 s in Node for the whole rect, once, when the app opens. The verb prints a character map and the route list, so it reaches the log at every Display Mode rung.

The dev copy at `tools/worldmap/` (`node scripts/map/world-map-dump.mjs`, then open it served from the repo root) adds hover detail for every placed tile.

## Gate

`node scripts/shapes/wildlands.mjs` (`npm run gl:wildlands`): the field is fresh; every biome is in the palette and every terrain is real; the sea runs the whole way along the coast; each region's halo biome is what you find just outside it; each cone falls away from its crater; the function is pure. For the flora: every growth form has a drawer, every species grows on real ground and is found somewhere, every line is one sentence with no em dash, and the plants are pure, at most three to a tile and inside it.

## The road network

**The connections are content** (`content/map/voids.json`), baked into the field and read by `VOIDS` in `plugins/voidwalking/index.js`. They used to be a literal in that file, which put Architect's map inside an engine plugin. The shape and the keys are unchanged, because a destination `key` is the seed of its road: change one and that highway re-rolls.

**The network, as built (2026-09-27):** Coldwater is the hub, and no two highways run side by side into one place.

| Route | Road | Type |
|---|---|---|
| 1 | Coldwater → the Scarletwastes → Terminus | trunk (the spine) |
| 2 | Coldwater → the Reach | branch |
| 3 | Coldwater → Deadwater | branch |
| 4 | the Reach → the Scarletwastes | branch, merges into Route 1 |
| 5 | the Reach → Deadwater | branch, merges into Route 3 |

One road leaves the Curtain's one gate and runs 24 tiles south (`hub` in voids.json, signed 1/2/3), where it splits three ways as a Y. Routes 4 and 5 are the Reach's roads; each leaves the Reach's gate on its own and merges into a Coldwater road partway along, sharing it into the destination (signed 1/4 and 3/5). A number may cover legs that chain through regions, which is how Route 1 is one route across two crossings.

**Sharing is built, not authored.** A road into an entrance that a hub road already reaches is built by `mergeInto` (join the hub road at the far end) or `cutOff` (leave on one hub road, cross, join another), whichever lays the least road of its own; a join is built backwards from the far road so it is tangent there, and is kept only within `MERGE_MAX` (25°) and when the whole road is at most `MERGE_DETOUR` (1.5×) the gap between the entrances. Otherwise a road is built on its own.

⚠ **A link may only touch the roads it joins at its ends** (`linkClear` in state.js). Past its first and last ten tiles it has to open a gap to them, growing to `LINK_CLEAR` (8 tiles). Built backwards from a tangent join, a link can hug the road it joins and then cross it to reach its other end: at 45° with no clearance test, Route 5 crossed Route 3 in an X and ran six tiles beside it for forty more. An interchange here is a Y or a merge and nothing more.

**Route numbers and types are content** (`content/map/routes.json`): `routes` maps a region pair to `{ number, type }`, and `types` defines each highway type (`half`-width in tiles, `lanes` 1–6, `dirt`, `label`, `shield`). `client/shared/highways.js` is the one reader, shared by the server and the map.

- **trunk**: the spine. Wider (6 lanes), old tarmac.
- **branch**: an ordinary highway (4 lanes), old tarmac.
- **ramp**: a one-lane slip road, used only by a hub.
- **spur**: a short dead end. Unused so far.

**Every road carries typed segments.** `networkRoute` tags the pieces it joins, `joinRoutes` records them as `segments: [{ s0, L, type, seedKey, nums }]`, and `reverseRoute`/`sliceRoute` keep them. `pavedAt` and `lanesAt` read the type (eased across a change of type, still tapered where the road meets the map), and `corridorAt` ships `road_type`, `road_lanes` and `road_dirt` from it, so the truck and the plane see the type with no renderer change. ⚠ **A road with no typed segments is LEGACY** (0.95 half-width, four lanes, dirt), never the content `branch`: hand-made and unanchored roads must keep the look they shipped with.

**Boards.** A road's boards go up after its sibling branches are built, so a gate or fork board names every road leaving that fork. A MERGE board stands just past each point where another route comes in (the road's numbers change), and passing it prints a line saying so. A merged road's trunk is the shared stretch it starts on, never its whole first piece, or its fork board lands in the wrong place.

**Every piece carries its route numbers** (`tagNumbers`), which the boards (`passSign` prints "ROUTE 1 · OLD TRUNK ROAD"), the `route` command ("Route 1", with the real road length rather than the gate gap) and the map all read.

**Road condition** (`conditionAt` in corridor.js, shipped as `road_cond` 0–1): a slow drift keyed to the MAP POSITION of the tarmac, so a stretch is good or bad for tens of tiles at a time and a stretch two routes share is in one state whichever route you drive it on (keyed to the journey it was three states at once). The windscreen draws three states of worn tarmac. **Good** is plain tarmac with the paint still readable. **Worn** has patches, cracks, faded paint and sand at the edges. **Broken** has potholes in the wheel tracks, slabs gone to gravel, heavy drift and only scraps of paint. Measured on the network of 2026-10-08, about 60% of the road was good and 7% broken. ⚠ **It is a 3-D effect only**; the map does not draw it. A road that never ships `road_cond` gets the middle state, which is exactly the one worn look it always had, so the city's streets are unchanged.

## How the road is drawn

The cells carry the road for everything that is not a picture: physics, the odometer, the verge, the boards. The picture is a ribbon. `nearRibbons` in `plugins/trucking/roadnet.js` ships each road's centreline within 56 tiles of the viewer, with the paved half-width, the condition and the lane count at every vertex, inside the `roads` payload every seat already gets (as `roads.near`). `client/game/js/panels/glass/highway-ribbons.js` turns it into ground quads: shoulder, carriageway, wear and paint, laid along the curve and joined at every bend. `drawHighwayRibbons` in `windshield.js` pushes them, and the tile loop skips every corridor cell a ribbon covers. Without `roads.near` (an older server, a hand-made road) the cells draw as they always did; `RENDER_TUNE.roadRibbon = 0` forces that.

- **One copy of every stretch.** Roads are laid trunk first, longest first, and a vertex lying on a road already laid, running the same way, is dropped. A branch starts where it leaves the road it shares and a merge ends where it joins, each carried one vertex onto the other road.
- **A sharp join is filleted for the drawing only**, never more than 0.6 tiles off the built centreline, which stays inside the carriageway the cells answer for.
- **Where two roads overlap, the lesser one gives way** (rank by type, trunk over branch over ramp, then by id): it is drawn first, its surface is skipped where the greater one covers it entirely, it paints no centre or lane lines while the two overlap, and no edge line is painted on another road's tarmac. The result is a plain gore at every fork and merge.
- **An inspection plaza's apron is a ribbon too**, of the lowest rank, so it peels off the mainline and its paint sorts itself out.
- ⚠ **Everything is in the paint range** of the ground mesh (gl/ground.js), never the base. Two roads overlap at every junction, and two depth-writing surfaces on one plane fight.
- ⚠ **Every detail is keyed to distance along the road** (`a0` plus the vertex arc), never to the window, so a pothole stays where it is as the window moves.
- **The floor under the road is the verge's ground.** Carriageway and shoulder cells carry `road_ground` (the verge terrain) and `districtBiome` reads it, so no band of the wrong ground shows in steps along the edges.

## Regions with more than one entrance

**An entrance is found, not authored.** `regionGates` (plugins/trucking/state.js) takes every road tile on a region's rim and makes each separate clump an entrance, and `gatePair` gives each highway the closest pair of entrances. So a second entrance is only a road painted to the region's edge. The Scarletwastes has two, at 1000,957 and 1092,957, joined by one straight road along row 957 (it cuts through a mesa at x 1011–1017, which is deliberate).

**Each entrance offers only its own roads.** `destsFromGate` keeps the destinations whose road leaves from the entrance nearest a point. It is registered into voidwalking (`registerGateFilter`, because trucking imports voidwalking and not the reverse), so a walker stepping off the west edge of the Scarletwastes is offered the Reach, and off the east edge only Terminus. The same filter picks a truck's pre-departure preview road, and each interchange only groups the roads leaving from its own entrance.

⚠ **A fork turns a different way for each road.** The walker's fork gives each destination one compass exit (`dir`), so a region offers at most as many roads as it has directions. `gl:wildlands` fails on a repeated `dir`, a one-way connection, an unnumbered pair, or a route naming a type that does not exist.

⚠ **Edit a road tile, then `npm run content:import`.** The world loads from the database, so gates computed from the files and the running world can disagree until the import runs.

## Hubs and slip roads

A region's `voids.json` entry may carry `hub: { toward, distance, ramps }`. `toward` is a compass word or a bearing in degrees. Every road out of the gate shares one trunk that far that way. With `ramps: false` (Coldwater) it forks as a Y: every road carries on from the end of the trunk, starting on the trunk's heading (`corridorFor`'s `anchor.h0`) and turning in on an arc of 1.15 × the fold radius, then holding its line. Otherwise the road that carries straight on continues, and the rest leave 18 tiles earlier on one-lane slip roads. A destination may also pin the entrance its road uses (`gate`), which is how the Reach's three roads all leave by one entrance.

⚠ **The minimum turn radius is about 43 tiles** (1.8 × the 24-tile verge band), and no seam in a built road may turn more than 40°. `plugins/trucking/regress.js` measures the seam on every road, which is the real invariant. A hub only makes sense where the destinations lie roughly the way the trunk runs.

## Footpaths

The World Map draws the walkers' trail beside each road (`trailFor`, the same trail the walked crossing is laid on), with its camps, as a thin dotted line far narrower than any road.
