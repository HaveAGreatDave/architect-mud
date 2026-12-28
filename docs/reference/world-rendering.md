# World Rendering (flight-sim 3D) — how the cockpit draws the world

This is the **implementation** map for the out-the-canopy 3D view: how a tile in the
DB becomes an extruded building on screen, where each kind of structure is drawn, and
how to add or edit one. It complements [Rendering_Implementation.md](Rendering_Implementation.md)
(the design *goals*) and [../systems-flight.md](../systems-flight.md) (flight mechanics).

**Read this before editing anything you see out the cockpit window** — especially before
"improving a model", because the same real-world object (e.g. an airport control tower)
can be drawn by more than one renderer depending on the view, and it's easy to edit the
wrong one.

> **A building model is now READ as well as drawn.** Its geometry is captured out of these same
> arms and drives the distance LOD, occlusion culling, ground shadows, CFIT collision and the cold
> open's skyline — see [building-shapes.md](building-shapes.md). Editing a model changes all of
> them, and `npm run shapes:smoke` (in `pretest:regress`) fails if the baked copy goes stale.

## The one rule that would have saved three rounds of confusion

There is **no billboard/sprite system for buildings**. Everything solid you fly around is
**real 3D geometry** — axis-aligned (optionally yawed) boxes extruded and projected through
the Mode-7 camera by `draw3DBoxAt`. The only genuinely flat/billboard art is:

- **Trees & rocks** — `drawTreeBB` / `drawRockBB` (the `BB` suffix = billboard).
- **On-deck airport backdrop** — `drawAirportScenery` / `drawAirportFeature`, a 2D screen-space
  pass that paints distant silhouettes flanking the runway **only while you're parked/rolling**
  (it fades out via `reveal`/`worldBlend` as the real 3D world fades in). It is **not** the
  airport you taxi around, and editing it changes almost nothing a player notices.

If someone says "the tower still looks old", they are looking at the **3D world building**
(below), not the deck backdrop.

## The pipeline: DB tile → screen

All of this is client-side in [`client/game/js/panels/windshield.js`](../../client/game/js/panels/windshield.js)
unless noted.

1. **Server builds the map window.** [`plugins/flight/state.js`](../../plugins/flight/state.js)
   (the surface-window builder, ~radius-36 tile block) turns each nearby zone into a lightweight
   cell. The fields the renderer reads:
   - `biome` — rendering biome (`airport`, `docks`, `citycore`, `water`, `park`, `scrub`, `redrock`,
     `ash`, `asphalt`, `concrete`, `pier`, …; from `plugins/flight/biomes.js`).
   - `kind` — `'field'` (airfield surface), `'nofly'`, or `'land'`.
   - `bt` — `building_type` flag (drives the **type** model).
   - `bn` — `building_name` flag (drives the **named** model).
   - `ent` — entrance door face (so the model can orient its frontage).
   - `mark` — bespoke standalone landmark channel: `'yacht'`, `'statue'`, or `'gate'` (the perimeter
     gate / South Gate) — drawn by their own renderers, independent of `bt`/`bn`. An AA battery's
     deck is `'aa'`, with `aa: { k, s, o }` beside it (build, state, opening; see `drawAAMark` and
     [systems-flight.md](../systems-flight.md)).
   - `road`, `sub`, `wake`, `heading`, `rd`, `cur`, `pf`, `ft`, `flr`, `danger` — extras:
     road/water/movement, plus `rd` (the road-piece connector `ns`/`ne`/`nesw`…, parsed off the
     tile's `flags.icon` suffix or auto-tiled from neighbours), `cur` (the Curtain wall run axis,
     from `curtainRun()`, on `flags.curtain`/`perimeter_gate` tiles), `pf` (the park-feature
     dressing selector, from `flags.park_feature`), `ft` (field/surface theme) and `flr`
     (`flags.floors` → extrusion height). The authoritative shape is the `row.push({…})` at
     [`state.js:687`](../../plugins/flight/state.js).
   - Tile precedence when two zones share a grid tile: yacht > airfield/building > road (see
     `state.js` — a landmark must outrank a road or it gets clobbered).

2. **Client draws the world.** `drawWorldObjects(ctx, cam, v, sky, now, sun)` iterates the
   cells (depth-sorted), and for each building tile (`it.c.bt` present) calls:
   - `modelFor(cell)` → picks a model spec: **`NAMED_MODELS[bn]`** first, else **`TYPE_MODEL[bt]`**,
     else `null`.
   - If a spec exists → `drawTypeModel(...)` renders that dedicated model.
   - If `null` → `drawBuilding(...)` falls back to a biome archetype (generic warehouse/office/etc).
   - Non-building marks are handled earlier in the loop: `mark === 'statue'` → `drawStatue`,
     `mark === 'yacht'` → `drawYacht`, `mark === 'gate'` → `drawSouthGate`, `kind === 'nofly'` → a
     translucent box, parkland/badlands → tree/rock billboards, `biome === 'park'` → `drawParkTile`
     (manicured grove/pond/benches/flowerbeds/path, chosen by `pf` or a position-hash), and a tile
     carrying `cur` → `drawCurtainWall` (the shimmering energy wall).
   - A park tile's furniture (trees, hedges, benches, lamps, bins, bollards, the pond and bed
     kerbs) is solid: `parkGeom` builds it once per tile in the tile's frame with baked shading,
     `parkSolidsGL` pushes it to `BAY_SINK` during the sweep as one retained group, and with GLASS 2
     off `parkSolids2D` paints the same facets far to near. The pond's layout (willow corner, pads,
     koi, apron) is worked out once per seed by `pondLayout`, which both halves read. Water, gravel,
     mulch, paving, lily pads and koi stay ground paint; jets and glows stay strokes. `scripts/shapes/park.mjs` gates it.

   ⚠ **The Curtain's arms are DATA, and the collision reads the same list.** `curtainSegs(cur)`
   returns the wall's segments as offsets from the tile centre; `drawCurtainWall` walks it to paint
   and `curtainTopZAt` walks it to answer "is the wall in my way here". That is the same
   draw/collide contract `floorHeight` holds for a building, and it exists for the same reason —
   until 2026-09-15 the wall was picture-only, both sims collided against building mass alone, and
   a truck or a low aircraft went straight through the perimeter. The `perimeter_gate` tile carries
   `cur` too (so the flanking wall butts into its pylons) and is skipped by BOTH on `mark === 'gate'`.

3. **`drawTypeModel`** draws a building through its **arm**: a function keyed by `m.type` that
   composes it out of `draw3DBoxAt` calls plus decoration helpers. This is where every landmark's
   look lives (`luxtower` = Halcyon Towers, `hangar` = airports, `power`, `clone`, `office`, …).
   The arms are in one file per region under `client/game/js/panels/glass/models/`
   (`downtown.js`, `halcyon-fields.js`, `the-reach.js`, …), which
   [index.js](../../client/game/js/panels/glass/models/index.js) gathers. `drawTypeModelArm` in
   windshield.js runs the shared prologue, picks the arm (`typeArm`), and runs the detail pass
   after it; a type with no arm, and `shop`, falls to the generic storefront still in its switch.
   They were `case` arms in that switch until 2026-10-01. Every arm takes the same positional
   arguments, `(ctx, cam, dx, dy, fh, h, m, seed, night, alpha, now, E, name, board, pal, sign, F,
   W3, frontVis)`, and ends early with `return`. An arm module imports what it needs from
   windshield.js; the list it can reach is the `export { … }; // glass-internal` block above
   `drawTypeModelArm`, which `bake-lazy-view.mjs` keeps off the panel facade. `npm run
   shapes:smoke` runs [armtables.mjs](../../scripts/shapes/armtables.mjs), which fails a region
   file `index.js` doesn't list, a type claimed twice, or an arm whose parameter list has drifted.
   Three more blocks left windshield.js the same day: the model registries (`NAMED_MODELS`,
   `TYPE_MODEL`) in `glass/model-registry.js`, the detail kinds (`AUTHORED_DETAIL`) in
   `glass/authored-detail.js`, and the derived kit (`derivedTrim`, `derivedKit`) in
   `glass/derived-kit.js`. None of them reads a windshield.js value while it loads, which is what
   keeps the import cycle safe whichever file is loaded first; keep it that way.

## The core primitive: `draw3DBoxAt`

```
draw3DBoxAt(ctx, cam, dx, dy, fh, wz0, wz1, biome, seed, night, alpha, roof, yaw)
```

- `dx,dy` tile-space centre; `fh` footprint half-width (clamped ≤ 0.48 so a box stays inside
  its own tile); `wz0..wz1` world-z bottom→top (extrusion height).
- `biome` is a **palette key** into `WALL_COL` (see below), *not* a real biome — that's how a
  box gets its wall/roof texture (`wallTex`/`roofTex`).
- `roof` draws the top quad; `yaw` (rad, optional) **spins the footprint** about its centre.
  Buildings normally omit it; pass it to make an angled/twisting tower (stack several boxes at
  increasing `yaw` — that's how Halcyon Towers spirals) or a heading-aware object (the Echelon).
- Handles near-plane clipping + backface culling internally, so you just describe boxes.

⚠ **A RECTANGULAR BOX NEEDS `faceYaw(E)` AND A SQUARE ONE DOES NOT**, which is why almost no arm in
the file passes a yaw and why the omission is so easy to make. `F()` turns a model-local POINT into
the entrance's frame; the box's own extents stay world-axis-aligned until `yaw` turns them too. So a
box placed with `F()` and given a real half-depth (`fd`) — a kerb down one side, a rail beam, a
crane's boom, an awning — is correct on a north-facing tile and lies across the plot on the other
three. `awning()` has always passed `Math.atan2(-E[0], E[1])` for exactly this reason; `faceYaw(E)`
is that expression with a name on it. **`gl:mesh` is the gate**: it captures all four facings and
compares their reach, and it caught `harbour_yard` reaching 0.920 east against 0.669 north.
Anything with a DIRECTION of its own (a slewing crane, and everything that turns with it) adds
`faceYaw(E)` to its own local bearing.

### `drawFacetDrum` — the rounded alternative to a box
`drawFacetDrum(ctx, cam, dx, dy, z0, z1, rb, rt, N, alpha, style, cap)` draws an **N-sided faceted
drum** (cylinder/cone) — use it instead of `draw3DBoxAt` when a tower/tank/terminal shouldn't read as
a blocky box (the airport control-tower shaft + glass cab, and the curved glass terminal). It takes a
`style(f, top, bot)` callback per facet: `f.nl` is the facet's key-light dot (0..1), `f.pts` its
projected corners, `top`/`bot` its screen-y span — so `style` can return a flat shaded colour **or a
procedural `createLinearGradient`** for glass (a vertical sky-reflection sheen with no window grid —
this is how a cab/terminal gets a real glass texture rather than the windowed `wallTex`). Back-facing
facets are culled; `cap` optionally fills the top disc. `drawRing(...)` draws a horizontal band/rail
ring around a drum. `drawBarrelRoof(ctx, cam, F, cxL, hl, hw, wallTop, archH, N, alpha, base)` draws a
**curved half-cylinder roof** (the shed roof a square box can't make) in the building's local frame —
roof panels painted far→near (convex ⇒ exact) plus backface-culled arched gable tympana; drop it on
top of a wall box. For a **non-window surface texture**, add the palette key to a material set in
`wallTex` (see `METAL_WALL` → corrugated ribbed steel for hangars) rather than the default lit-window
curtain wall.

### Near-tier detail (`ADORN_NEAR`)

Everything else in `RENDER_TUNE` *subtracts* detail with distance. The near tier is the only one
that adds it: an arm running within `detailNear` tiles (default 3) of the camera runs at
`ADORN_NEAR`, unlocking detail that only reads at arm’s length — a recessed door, sill depth,
frontage clutter. It is affordable because of the geometry: `lodNear` covers ~1250 tiles of ground
and this covers ~28, of which only the forward half is ever in frame. It exists for the **truck
cab**, which reads buildings at eye height 0 and sees their bottom fifteen feet constantly.
`detailNear: 0` disables it and restores the renderer exactly.

⚠ A near-tier helper paints through `emitFlat`, **never** `draw3DBoxAt` — see the invariant and its
`shapes:smoke` gate in [building-shapes.md](building-shapes.md). `doorReveal`, `mullions` and
`glazeParallax` are the worked examples, and `frontBays` is the one set of numbers the frame and the
glass behind it are both derived from — two copies would drift and the glass would sit off its frame.

### Decoration helpers (all project through `cam`)
`glowPool` (soft radial ground/roof glow), `blinkLight` (pulsing point light — beacons),
`mast` (antenna line + red tip light), `neonBlade` / `verticalMarquee` / `marqueeBand` (signage),
`drawSmoke`, `dish`, and the two EMBLEM helpers — `roofCross` (a medical cross standing on a
roofline) and `wallDisc` (a plate bolted to a facade). Both build a real slab through `emblemSlab`
rather than painting a billboard, so an emblem foreshortens, shows its edge and is occluded per
pixel; see the ⚠ there before adding a third. `F(lx, ly)` (defined per-call in `drawTypeModel`) rotates a
model-local offset into world space using the building's entrance vector `E` — use it to place
sub-parts (a canopy, a wing, a tower) relative to the frontage.

### Text on surfaces — the standard for ALL 3D-world text (never billboard it)

Every 3D-world view — the cockpit ([windshield.js](../../client/game/js/panels/windshield.js)),
the **Helm chase cam** ([helm-view.js](../../client/game/js/panels/helm-view.js)) and the
**standalone flightsim** ([flightsim.html](../../client/game/flightsim.html)) — renders through the
same `paintWindshield` pipeline, so this rule is shared across all three by construction.

**World text (signage, a name on a wall, anything that belongs to a surface in the scene) is
painted INTO the surface, not billboarded.** The wrong way — the one that reads as text swivelling
to face you as you fly past — is `ctx.fillText` at a projected point: the glyph stays screen-upright
while the wall tilts. The right way is two helpers:

- `bakeSignText(label, color, dn, vertical, solid, tight)` → renders the label once to a memoised neon
  texture (keyed on every argument; dark edge + white core + colour halo). `tight` crops the canvas
  to the inked width instead of reserving a CELL per glyph — see the ⚠ below before choosing.
  With Cel Shading on (`glInk`), unlit lettering (`dn` 0: daytime, paint, a sign with no power) gets a black keyline,
  `RENDER_TUNE.signInk` of the cell each side, so a name reads off its wall. Lit lettering and dark
  letters get none: a lit name pops by its own light, and the decal shader reads an opaque ring
  round a tube as more glass (`signInkW`).
- `drawSurfaceText(ctx, TL, TR, BR, BL, tex, vertical, alpha)` → maps that texture onto the face's
  **real projected quad** by 8-strip affine subdivision (canvas has no perspective transform; thin
  strips along the text axis approximate one). Composed with `ctx.transform` (not `setTransform`, so
  DPR scale survives). **Call it inside an `emitFace` closure** — it is pure screen-space drawing and
  must sort with the rest of the face queue.

The signage helpers already route through this: `marqueeBand` (horizontal band), `verticalMarquee`
(vertical blade, e.g. EMBASSY), and `neonBlade`. `neonBlade`'s `label` defaults to `_bladeSign` — an
ambient var `drawTypeModel` sets from the building's `building_name` (`it.c.bn`, upper-cased) — so a
blade paints the real venue name for free; pass `''` to force the old abstract "letter rungs". **When
you add any new world sign, use `drawSurfaceText`; do not `fillText` onto the scene.**

⚠ **`drawSurfaceText` STRETCHES the texture to fill the quad, and it has no idea what the text
looks like.** The mapping is `texture → quad corners`, so the drawn aspect is the QUAD's aspect and
the glyph proportions are whatever that division happens to produce. Two things make that worse than
it sounds, and they compound:

1. `bakeSignText` reserves a full **`CELL` (46px) per character** while a monospace advance is about
   0.6em — so nearly half the canvas is empty margin, and the texture reads as far wider than the
   text in it. Pass `tight` to measure and crop instead; the flag is opt-in because every other
   caller has already sized its quad to the padded aspect.
2. A caller that sizes its quad from **layout** (a row on a board, a band across a facade) rather
   than from the text will stretch whatever it is handed.

The road sign hit both: a name row is about 2:1 while a fifteen-character run is nearly 7:1, and on
top of that the untight canvas was 15:1. Glyphs came out **five to eight times taller than they
should be** — readable at fifty metres and a picket fence at three hundred, which is the distance a
road sign exists for. The fix is to invert it: **fit the quad to the text**, not the text to the
quad. `drawRoadSign` bakes tight, takes the texture's own aspect, and sizes its quad from that.

Two rules came out of doing it, and both are easy to get wrong:

- **One cap height for the whole board, taken from the LONGEST line.** Fitting each row
  independently is the obvious loop and it sizes every line differently, which reads as two
  unrelated signs bolted together. Real signage holds the lettering constant and lets the lines run
  to different widths.
- ⚠ **A bounded stretch is HEIGHT-ONLY, so width must be measured from the UNSTRETCHED height.**
  Deriving the width from the stretched height re-multiplies the anisotropy into it, the longest
  line overflows its box, and the clamp then squeezes that one row — the same distortion again with
  a smaller number on it. `MAX_STRETCH` (1.45) is the single tunable: slightly condensed type is
  what real signage does, and it is a cap rather than a target, so short names that already fill
  their row are left alone.

### Sign styles: faces and fascia kinds (as built)

- **Faces are self-hosted.** Every hand in `SIGN_FONT` leads with a font in `client/shared/fonts/`
  (OFL or Apache, licence beside each), loaded by `loadNeonFaces`. The old system-font chains stay
  as the fallback. Add a face by dropping the `.woff2` and its licence there and adding a row to the
  loader, `SIGN_FONT`, `SIGN_TRACK` and the key list in `building-model-schema.js`.
  [fonts.md](fonts.md) lists every face in that folder by setting, including the ones no hand uses yet.
- **A trade has more than one hand.** `SIGN_ALT` lists a face's alternates (`showcard`, `marker`,
  `stencil2`, `techno2`), rolled per label in `altHand`, so a name keeps its hand everywhere.
- **Seven fascia kinds** in `fasciaKind`: `tube`, `box` (lightbox), `applied`, `painted`, `gilt`
  (gold leaf on lacquer), `halo` (dark letters over a glow) and `bulbs` (a lamp-ringed marquee).
  `SIGN_FASCIA` pins a trade to one. `sign:size` forces each and fails if two paint the same.
- **Dead tubes.** `deadNeon` blanks one middle letter of about one lit name in seven, keyed on the
  label. `RENDER_TUNE.neonDead` is the share; 0 turns it off. Paint and daylight keep every letter.
- **Script is mixed case.** A label set in `script` or `neonscript` goes through `scriptCase`
  ("NIGHTCLUB" → "Nightclub"), because a word of script capitals is a row of flourishes. Only an
  all-caps label changes, a word with no vowel (DJ, BBQ) keeps its capitals, and the hand is rolled
  off the label as authored, so no sign changes face.
- **Lit tube.** The bake shades a lit tube saturated at the walls and near-white on the axis, with
  no dark edge, and lays a faint wide wash of its colour under it (`RENDER_TUNE.neonWash`, 0 off).
  The decal shader matches: no rim darkening, no stand-off shadow under a lit section (only a
  failing one casts it), full emission on the axis and a third at the walls, and the wash faded out
  before the quad's edge. In the HDR composite, `keepHue` replaces the per-channel clamp: anything
  past 1.0 keeps its hue instead of clipping to white. Nothing at or under 1.0 changes, which
  `glhdr` proves.

**The one carve-out — HUD / instrument text STAYS billboarded.** Airfield ID + distance tags
(drawn inline off `v.airports` on the heading tape, windshield.js:1642), bogey reg/range labels,
ring numbers, the ⚠ weather band, heading tape and hull
readout are cockpit-*glass* overlays, not world objects — they are deliberately screen-space and
upright so they stay legible at any attitude. Those keep their `fillText`. The test: does the text
belong to a **surface in the world** (→ `drawSurfaceText`) or to the **instrument panel over the
world** (→ screen-space `fillText`)?

### Hologram adverts (as built)

Holo panes on buildings run adverts, day and night: a 16:9 screen hung off a facade a storey or two
up (`drawHoloScreen`) and the slab on a roof (`drawHoloAd`). `RENDER_TUNE.holoAds` 0 puts back the
blank rooftop slabs, at night only.

- **Which buildings.** The region says: `regions.holo_ads` is `{ districts: { id: share }, roof,
  no_types, east }`, and `holoAdsFor` in `plugins/flight/state.js` rolls each building off a hash of its
  tile. The cell carries `ha` (the wall, always one with a street in front of it) and `hr` (a roof
  slab). A district the plan leaves out gets none, and so does any column past `east`. Coldwater's
  plan names Halcyon Fields, the Glasshouse and the Filaments and stops at column 902, so the
  screens are in the high-tech west and nowhere else. Also, `flags.no_holo_ad` opts one tile out. A region with no plan has no holograms. The renderer also declines a host in `NO_AD_TRADE`.
- **What they show.** `client/shared/holo-ads.js` picks a spot from the screen's seed and the clock,
  so every client sees the same advert and nothing is sent for it. A spot is three cards held 3.2 s
  each. Authored spots are `media_graphics` rows of type `holo_ad`; edit one, then run
  `npm run holoads:bake`, which writes `client/shared/holo-ad-spots.js` (the gate fails a stale
  bake). Shop spots are made from the named buildings within 12 tiles that put their name up: the
  name, the trade word, and the walk there ("3 NORTH 2 EAST").
- **How they're drawn.** A card is a 320×180 canvas baked once per spot and card, laid on the pane
  with `emitSurfaceText`, so it's one texture however many screens show it. Never repaint a card
  per frame: that's a texture upload per screen per frame. Past `holoCardFar` (9 tiles) the pane is
  the spot's colour only.
- **Power.** A hologram has no unlit state. With the building's power out it draws nothing.

### Palettes
`WALL_COL` maps palette keys → base RGB. Named-building keys are prefixed `ty_` (`ty_lux`,
`ty_atc`, `ty_halcyon`, `ty_office`, `ty_door`, …). `wallTex(key,night)` bakes a windowed wall
texture (lit windows at night), `roofTex` a lighter roof. To give a model a distinct look, add a
`ty_*` entry and point the model at it.

#### Material families — and why the default branch is a trap

`wallTex`'s **default branch paints a grid of lit apartment windows**, and a palette reaches it by
being in **no family Set at all**. That makes the Sets load-bearing and silent: a palette nobody
filed simply wears windows, and it looks merely wrong rather than broken. An audit in September 2026
found **105 of the 283 palettes** still landing there — a marble colonnade, a ship's hull, a gantry,
a bale of crushed scrap, and `ty_door`, the shared dark band that every awning, kerb, crate, plinth,
security grille and stencilled sign band in the city is drawn with, which is the most frequently
drawn palette in the game and was the most wrongly skinned one.

Nineteen families now sit above that branch, checked **in order**, first match wins:

| family | surface |
| --- | --- |
| `METAL_WALL` | corrugated ribbed steel siding + rivet rows |
| `GLASS_WALL` | curtain glass: floor-plate striping + sky sheen |
| `SHED_GLASS` | industrial steel glazing: small panes, bars and transoms — a clerestory ribbon |
| `DECO_WALL` | art-deco limestone with a painted window grid; no wall wears it since the Meridian's windows were built (2026-11-13) |
| `STRUCT_WALL` | painted structural steel — a column section, no apertures |
| `PUMP_WALL` | a fuel dispenser, painted rather than modelled |
| `PLAIN_WALL` | flat painted panel: soffits, kerbs, hide, canvas, `ty_door` |
| `STONE_WALL` | coursed ashlar, half-bond, chipped arrises, rain streaks |
| `BRICK_WALL` | running bond at twice the course count, soot + efflorescence |
| `PLATE_WALL` | riveted plate: proud laps, rivet lines, rust bleeding down |
| `LATTICE_WALL` | open truss — dark ground, lit members, gussets |
| `CONCRETE_WALL` | board-formed: shutter lines, tie-holes, water staining |
| `BALE_WALL` | compacted scrap in compression bands under wire |
| `BRASS_WALL` | patinated bronze panels with verdigris out of the joints |
| `TILE_WALL` | glazed tile: a highlight per unit, pale grout, a few tiles cracked out |
| `STUCCO_WALL` | rendered and painted, coming off in sheets |
| `SHOP_GLASS` | one glazed shopfront, lit interior |
| `TIMBER_WALL` | board-and-batten, weathered (The Reach) |
| `SHAKE_ROOF` | hand-split shingles |

#### …and the same materials behind the windows — `FACADE_MAT`

Families only solve half of it. The other half is that a **facade needs its windows**, and a family
branch returns before the window grid is ever reached — so the 65 palettes that legitimately want
windows shared **one** texture: a flat tinted panel with lit rooms scattered on it. A tenement, a
police station, a dockside chandlery and a chrome boutique differed by base RGB and by nothing else.

So a material is a **painter**, not a branch. `wallTex` either calls one and returns (a hull, a bale,
a gantry — surfaces with no apertures), or the default branch calls one and puts windows *through*
it. Same brick, one definition. `FACADE_MAT` names what each facade is faced in, assigned by what
the building **is** rather than by district — Coldwater grew in layers, and a dockside chandlery and
an uptown archive do not share a wall just because they share a skyline:

| material | who |
| --- | --- |
| brick | old trade and old housing — the docks, the ruins, the bars, cafes and pawnbrokers |
| stone | civic and money — police, embassy, archive, armoury, the uptown blocks |
| concrete | anything poured after the lights went out — housing slabs, offices, hangars, the Ascendants |
| tile | anything washed down at the end of a shift — clinic, chrome shop, boutique |
| stucco | a small shop re-fronted six times, and the render is coming off |

Two things carry it:

- ⚠ **`amp` is why a material is one function and not two.** Tuned to carry a whole wall alone, a
  material is far too loud behind glazing — the soot column starts competing with the thing the eye
  is meant to read, which is the pattern of lit rooms. Every detail alpha scales by it: 1 bare,
  0.5 behind windows.
- ⚠ **The night dim goes on before the windows, never after** — and so it lives in the *caller*,
  not in a painter. A facade at night is a dark wall with bright rooms in it; dimming the finished
  texture takes the lit windows down with it and the building reads as switched off.
- The **surround** — a stone sill, a brick soldier course, a deep concrete reveal, a painted render
  frame — is two or three pixels per window and does most of the work once the glazing covers the
  material.

A palette with no `FACADE_MAT` entry keeps the speckled tint that has always shipped, so the table
is additive.

#### On the mesh, no painted windows at all: `RENDER_TUNE.glazeAll` (as built, 2026-10-18)

The painted grid is two texels by three a pane at texRes 1 and four by six at `paneFloor`, tiled over
the wall with no idea where a pier, a riser or the next floor is. Beside the kit's real `windowBay`s
it reads as a smudge, and until this change it was all a building's flanks and back ever had.

So in GLASS 2 every wall whose palette paints the grid (`wallPanesPainted`, the `facade` kind) gets
real bays from the kit, and that face samples a **bare** bake of its palette: the material and its
night dim, no grid. The two never share a wall.

- **The kit** (derived-kit's section 7, `glazeWalls`) runs last, so it steps round every part already
  hung: risers, the fire escape, tags, condensers. It glazes the flanks and back of every candidate
  box, and the fronts of boxes above the shopfront band. A run across a flank (the conduit, the cable)
  goes in the gap between two rows. A flank carrying a gable ad stays blind. A wall too short for a
  storey, or past the building's ceiling, bakes bare with no bays rather than keep its grid.
- **The capture** (`markBareWalls` in `captureModelMesh`) flags each mass wall lying in a glazed
  plane, facing the same way, with a grid-painting palette. By geometry, because a mesh face doesn't
  know which box drew it.
- **The atlas** keys a bare face `w:<pal>~` (gl/world.js `TEX_BARE`), and `wallTex`, `wallTexMixed`,
  `wallMatMixed` and `wallSurf` each take `bare`. The material page of a bare wall has no glass in it,
  or the shader would put a reflection where every pane used to be.
- **GLASS 1 and the lean list are unchanged.** They keep the painted grid.
- An arm drawn with `noKit` gets none of this, and draws its own windows if it wants them:
  `drawArmPart` runs one kit part through the same painter, as the Palais foyers do.

Three rules before you add a family:

- **A palette belongs to exactly one family.** Two memberships means the answer depends on which
  generator happens to be written higher up the file.
- **Distance decides the vocabulary, not realism.** Stone reads as *blocks* and brick reads as
  *texture*, so the difference that survives is the course count, not the mortar. A bale is painted
  as banding rather than as objects because a single crushed thing in it is one pixel.
- **There is no alpha on a wall texture** — it skins an opaque box. `LATTICE_WALL` says "you can
  see through this" in value instead: near-black openings with the members as the only lit thing.

`wallTexSmoke()` (run by `npm run shapes:smoke`) bakes **every** palette day and night, and fails on
a palette in two families, a family no palette reaches, a member with no `WALL_COL` entry behind it,
and a `FACADE_MAT` entry naming a palette some family already owns — that last one is dead code with
no symptom, because the family branch returns first and the building just goes on looking like the
plain tinted panel it was. A wall texture is generated lazily the first time something wearing it comes into view, so
without it the only thing that ever runs most of these generators is a player driving past.

## Occlusion / draw order — the depth-sorted face queue

A 2D canvas has **no depth buffer**, so order is painter's algorithm (back→front). It runs as **one
shared face queue for the whole world pass** — a per-building queue only orders a building against
itself, which lets two *adjacent* tall buildings whose footprints overlap in depth paint through each
other (the "overlapping buildings / bad culling" look on dense clusters):

- `drawWorldObjects` opens **one** sink with `beginFaces()` before the tile loop and paints it with a
  single `flushFaces()` after. While a sink is active the drawing primitives don't paint immediately —
  each face is queued via `emitFace(depth, fn)`; `flushFaces()` sorts **every** queued face (across all
  buildings) by depth and paints back→front. So a sub-part (a tower, a marquee) can't over-paint nearer
  geometry of the *same* building **or of a neighbour**.
- **Buildings** emit their faces straight into the shared sink (`drawTypeModel`/`drawBuilding` →
  `draw3DBoxAt` → `emitFace`) — no per-building begin/flush.
- **Point-like / atomic objects** drawn in the same loop (statue, yacht, park tiles, tree/rock billboards,
  the Curtain wall, the `nofly` box) are wrapped as one closure at their tile-centre depth
  `od = it.f + cam.back` (the projected-`f` frame box faces use). At flush time the sink is already
  `null`, so the wrapped drawer's own internal `emitFace`s paint immediately — each object stays
  internally ordered as before, just positioned correctly among the buildings.
- The **shadow pre-pass** and ground decals draw *before* `beginFaces` / the flush, so they stay under
  everything.
- **Decorations carry real depth (`decoDepth`)**: glows, beacons, masts, signs, light-runners and holo
  ads emit at `decoDepth(...anchorF)` = `min(f) - DECO_LIFT` (0.6 tiles forward, windshield.js:3135) —
  still on top of their **own** host walls (which span ±~0.44 tile), but a building ≳1 tile closer
  correctly occludes them. **Never paint a decoration last-globally**: that's what makes a far tower's
  lights bleed through a nearer building in front of it. Add a new adornment with a shared helper
  (`glowPool`/`blinkLight`/`mast`/…) — they already call `decoDepth`. For a bespoke inline glow/line,
  pass `decoDepth(<anchor point>.f)` so it sorts against neighbours too.

⚠ **AND WITH GLASS 2 ON, THE QUEUE IS NO LONGER THE WHOLE ANSWER — `emitFace` ALONE MEANS "DRAWS
THROUGH THE CITY".** A painter hides things by painting over them. The mass is composited from the
GPU *before* the 2-D pass runs, so nothing in that queue can be painted over by a building any more:
a surface on raw `emitFace` and nothing else is drawn in front of every tower between it and the eye.
This is the bug that took the lights, the Curtain, the marquees and the signage onto the depth
buffer one at a time, and the Meridian's four stone gargoyles were the last of them — hung in front
of half the skyline from any angle that put a tower behind the cornice.

**The fix is the same every time: put the surface on the depth buffer.** For a flat-coloured polygon
that is one call — `emitFlat(ctx, cam, pts, fill, alpha)`, which records into `MESH_SINK` as
`kind: 'flat'` (the shader takes the fill verbatim: no atlas sample, no key-light pass), answers to
`FLAT_OFF` so the arm does not paint it as well, and still queues exactly as it used to when GL is
off. ⚠ **A surface that moves to the mesh must stop asking where the camera is.** The mesh is
captured ONCE, cached on the model and looked at from everywhere, so a normal flipped toward the eye
or a face culled at capture bakes one viewpoint in for ever — orient off the object's own centre and
cull only on the canvas path. `gl:mesh` holds every model to that by capturing all four entrance
facings and demanding identical face counts.

Rules for anyone adding to a building model:
- **Geometry** (`draw3DBoxAt`, `drawFacetDrum`, `drawBarrelRoof`, and the shared decoration helpers —
  `glowPool`, `blinkLight`, `mast`, `neonBlade`, `verticalMarquee`, `marqueeBand`, `drawSmoke`,
  `drawHoloAd`, `drawCityBloom`, …) already route through `emitFace`. Use them and you get correct
  ordering for free.
- **Any inline `ctx` draw inside a model `case`** (a bespoke gable, a dome disc, a door) MUST be wrapped
  in `emitFace(depth, () => { …ctx ops… })`, or it will paint *before* the flushed geometry (i.e. behind
  the building). Use the real camera depth (average projected `.f` of its points) for opaque parts so
  they sort correctly, and `decoDepth(...)` for glows/lights/thin overlays. Ground decals (apron paint
  at z≈0) can stay unwrapped — drawing them before the flush correctly puts them under the building.
- Outside the world pass (`FACE_SINK` null — the Helm chase yacht, deck backdrop, HUD) every `emitFace`
  paints immediately, so those paths are unaffected. Painter's order still can't resolve genuinely
  interpenetrating geometry, but buildings here don't interpenetrate.

## Models are the exception — they get a real depth buffer

The rules above are for the **world** pass, where painter's algorithm is the right trade: thousands
of buildings, full screen, and none of them interpenetrating. A **vehicle mesh is the opposite
shape** — a pile of small convex boxes bolted onto bigger ones, where a big panel is behind a small
one over here and in front of it over there. No single depth per part can say so, which is why four
successive sort keys each fixed the case in front of them and left the class alone (grille bars
through the panel they are screwed to, one headlamp eaten, flanks flashing as the model turned).

So the mesh rasterises through a **per-pixel depth buffer** —
[`client/game/js/panels/model-raster.js`](../../client/game/js/panels/model-raster.js), sized to the
model's own screen box, never the canvas.

⚠ **This used to be trucks only, and the reason was a name rather than an argument.** Airframes kept
the mean-depth sort on the grounds that one smooth hull is the shape a sort *is* right for — true of
a fuselage, and false of every nacelle, pod, sponson, gear leg, stub wing and store hung off it,
which are the same nested boxes no single depth per part can express. Every renderer now takes the
pass for every class.

The one thing that had to be answered before the wings could come in: **a translucent face stays out
of the buffer.** The depth test *replaces* a pixel rather than compositing it, so a half-faded face
written into it takes the pixel outright and carries its own alpha to the blit — what shows through
is then the scene behind the aeroplane, not the wing behind the part, and gear at half-retract opens
a translucent hole straight through the airframe. Those faces are filled on canvas after the blit
and depth-tested against it at their centre (`fc.offBuf`). Nothing on a truck is ever translucent,
which is why the buffer never had to answer this until the airframes arrived.

⚠ **There are four renderers of that mesh, and a fix has three times reached only one of them** —
the chase view you drive from (`paintWindshield`), the depot floor and hangar lot
(`drawHangarScene`), the walkaround/bench hero (`paintTurntable`), and the CRT schematic
(`drawWireframe3D`, deliberately x-ray and on no sort at all). The pass itself lives in **one
function**, `modelDepthPass` in
[`aircraft3d.js`](../../client/game/js/panels/aircraft3d.js) — add a renderer, call that, and don't
write the twenty lines again.

Three things worth knowing before touching it:

- **The part sort is not dead code.** `sortTruckFaces` is the live fallback for any frame the blit
  cannot land, so it is still gated (`truckOcclusionSmoke`, `truckSortStabilitySmoke`, and the
  headlamp smoke, which asks for it by name through `_setBlitEnabled`).
- **`RASTER_BUDGET_PX` is a frame time, not a taste.** In a panel the model fills the pane, so the
  supersample budget binds every frame — at ~30 ns per buffer pixel, a full-pane rig at a retina
  ratio is ~25 ms, which is not a slow frame but no frame at all. The sharpening gives way under
  load; the pass never does.
- **No outline over a depth-buffered model**, and detail passes (jazz splatter, hull texture, canopy
  art, glass sheen) run only for a face that still owns its own centre — otherwise a hidden face
  paints its decoration over the panel hiding it.

`scripts/shapes/smoke.mjs` asserts each renderer *reached* the buffer via `rasterCount()`, because
the failure mode here is silent: the work is real, verified in one view, and has no effect in the
others. It sweeps four airframe classes through the turntable for the same reason — a sorted
aeroplane still draws, it just quietly flickers again.

## Lights and shadows, on the same buffer

The buffer settles *which surface* a pixel is. Given that, lighting is two more questions of the
same shape, and both are answered per pixel rather than per face.

Faces arrive **already flat-shaded** — the caller computes `0.82 + 0.5·n·sun` once and keeps it both
ways, as the CSS string canvas wants and as the three numbers the rasteriser writes. That is
deliberate, and it constrains everything here: ⚠ **the light pass may only darken or add, never
compute a colour.** If it re-derived the shade there would be two lighting models, agreeing until
somebody edited one, and every path that falls back to canvas — a thumbnail, a failed blit, a
headless harness — would render a differently-lit model. So shadow scales the *sun's share* of a
colour that already contains it, lamps are added on top, and a rig with neither is byte-identical to
not calling the pass at all. `rasterSmoke` asserts that identity rather than assuming it, and
asserts a fully shadowed pixel lands on the value the same face would have had facing away from the
sun — which is what stops the shadow inventing its own darkness.

- **The G-buffer.** `rasterFaces(…, lit)` fills two extra channels: the world position of whatever
  won each pixel, and which face it was. Shading is **deferred** off those — a boxy model writes the
  same pixel several times over and only the last survives, so shading inside the triangle loop pays
  for every loser. 16 bytes a pixel, allocated only when a caller asks and never given back, with
  its own lower ceiling (`LIT_MAX_PX`) above which the lighting drops out gracefully.
- **The sun is a second depth buffer.** `rasterShadow` is `tri()` again from the sun's point of
  view, depth only. ⚠ **Orthographic, so it interpolates z directly** — the 1/z law holds because
  *screen* space is a perspective projection, and the sun's rays are parallel; interpolating 1/z
  there bows every caster toward the light and acnes a stripe through each big face.
- ⚠ **The light's frame is fitted to the model, and that is what bounds the cost.** 256² whatever
  the camera does — the only buffer here that does not grow when you dolly in. A caster outside the
  model's own bounding sphere cannot cast onto anything inside it, so this covers the whole question
  however big the shed behind it is. Point it at the city and the sim stops being 60fps, for the
  reasons at the top of `model-raster.js`.
- ⚠ **Casters are collected *before* the backface cull.** The cull is relative to the eye; a shadow
  is relative to the sun. With the sun behind the truck the faces that cast are exactly the ones the
  camera cannot see, and casting from the visible half shadows the rig inside out.
- ⚠ **A screen-space quad is not a caster.** `OCC_SOLIDS` quads are kept for the occlusion mask and
  are already through the camera — they say where a building is on the *monitor*. The near ones now
  carry world corners alongside (`boxQuads(…, keepWorld)`), and that is what lets the shed shadow the
  truck parked in it; anything without them is skipped rather than coerced.
- **Lamps are point/spot lights in world space**, off the same `vehicleLamps` stations the canvas
  halos use. The lifters are the point of it: their wash was painted on the *road* and stopped dead
  at the bodywork, so the one machine in the game lit from underneath had an unlit underside.
  Headlamps carry a cone — a point lamp at the bumper lights the back of the bumper and the front of
  the cab, which reads as a torch switched on inside the bodywork.

Both halves are live-tunable (`modelShadow`, `modelLights` in `RENDER_TUNE`, sliders in ⚙), and 0 on
each restores the renderer exactly as it was before either existed. `shadeCount()` is the sibling of
`rasterCount()` and exists for a sharper version of the same reason: falling off the *depth* path
makes parts flicker and somebody eventually reports it, while falling off the *light* path makes the
shadow quietly not exist — the model is still drawn, still lit, still correct, and the work simply
is not there.

## …and the other half of that question: what the vehicle is standing BEHIND

A model that sorts perfectly against itself still painted straight through the shed it was parked
in. The two are different questions and only one of them was answered: the depth buffer above
settles which of the truck's own panels owns a pixel and settles nothing at all about the world.
Buildings are canvas fills painted before the model, the model is painted after them, and paint
order says the truck wins — from every angle, at every distance.

The answer is the **occlusion field**, which already existed for a different job. The world pass
builds a set of guaranteed-solid slabs near→far to cull buildings hidden behind nearer ones; a
vehicle is just another thing that can be behind one, so publishing that set costs nothing and makes
the two answers consistent by construction.

**It is a grid now, not a row of columns.** It was 96 columns, each holding the topmost screen line
covered from there *downward*. That shape can only describe one class of occluder — a slab standing
on the ground — and every exception had to be written out of the pre-pass by hand:

- the depot's **door header** could not be contributed at all, because "covered from this line down"
  is a lie about a lintel: it would have hidden a truck standing in its own open doorway. So the
  strip of wall above the opening occluded nothing and the rig drew through it;
- a **forecourt canopy** — a roof on four legs — is still exempt, and now by choice rather than by
  the buffer's shape (see below);
- an **L-shaped building** could only ever offer its core box, because a second slab in the same
  columns could only overwrite the first rather than sit beside it.

A grid has none of those cases. A cell is a cell: a lintel writes the cells a lintel covers, and two
wings write two regions. Every one of those exceptions is *deleted* rather than worked around, which
is the reason to change the shape rather than raise the column count.

Occluders are rasterised as **real projected boxes** (`boxQuads` → `rasterDepth`), not as screen
bounding rectangles — which is what makes the grid safe to make finer, since an AABB over-claims
exactly where a per-cell test would be trusted.

| knob | what it does |
| --- | --- |
| `OCC_CELL_PX` | canvas px per cell — the silhouette's step, and what the fill costs |
| `OCC_SEG_DETAIL` / `OCC_SEG_MAX` | how much of a building becomes solid: the bulkiest third, capped. Mass, never trim — a balcony rail is not a thing you cannot see past |
| `OCC_KEEP_TILES` / `OCC_KEEP_MAX` | how many near solids are kept as quads for the per-pixel pass |
| `OCC_BIAS` / `OCC_PIXEL_BIAS` | the margins (see below) |

**And the own truck gets it per pixel.** A cell every few pixels is right for "does this whole
contact draw" and too coarse for the edge of a shed cutting across the rig you are driving. So the
near solids are *also* kept as projected quads, and the truck's own raster pass rasterises the ones
overlapping its screen box into a depth window at **its** resolution, then clears the model's alpha
where the world genuinely won (`occluderWindow` → `maskRaster`).

⚠ **It is cheap because it is scoped, not because it is approximate.** `occluderWindow` returns
`null` unless something actually overlaps the model — which out on the road is always — so the pass
costs nothing except in the frames it exists for.

⚠ **The coarse clip is DILATED by one cell.** `beginOcclusionClip` still wraps the things drawn on
canvas around the model (the lifter wash, the lamp pools) while the model itself is masked per
pixel. Two masks at two resolutions over one object is only safe if the coarse one is a strict
superset — dilate it and the fine mask decides every edge; don't, and the truck is cut at cell steps
by the very pass that exists to stop that happening. On a soft gradient one cell of leak past a wall
is invisible; a stepped silhouette is not.

⚠ **Two margins, and they answer two different questions.** `OCC_BIAS` (0.35 tiles) asks whether a
whole vehicle is behind a whole building; `OCC_PIXEL_BIAS` (0.02) asks whether one pixel of bodywork
is behind one pixel of wall. A rig parked with its mirror against a shed dissolves into it on any
margin wide enough to matter at the other scale.

⚠ **An occluder still has to reach the ground.** A segment that does not stand on the deck is not an
occluder, and that is now a *decision* rather than a limitation — the grid could express a floating
band correctly, and doing so would mean a forecourt canopy's fascia occluding the roof of the rig
underneath it, which is true of a real canopy and reads as exactly the bug this pass exists to fix.
This was once a missing `z0`, and every truck parked under a canopy vanished.

⚠ **`_frameW`/`_frameH`, never `ctx.canvas.width`.** Every screen coordinate in windshield.js is in
CSS pixels; the canvas backing store is `dpr` times bigger. The old pre-pass and its clip both read
the backing store as if it were the drawing surface, so on any retina display every occluder landed
in the left half of a buffer measured in the wrong unit — the mask was misaligned by exactly the
device-pixel ratio, on the machines most likely to be running the game.

Coverage is `bayOccluderSmoke` (a shed beside the rig covers cells, keeps a solid, and leaves sky
open above its own roofline; the shed you are parked *in* covers nothing, because it is being drawn
in cutaway for you) plus cases 6–8 of `raster-smoke.mjs`, which assert the two buffers meet
correctly: a wall in front bites a hole, a wall behind changes nothing, and the field accumulates a
building at a time.

## Building mass is shared with the cold open

`TYPE_FLOORS`, `FLOOR_Z`, `BUILDING_FOOT` and `floorsFor()` live in
[`client/shared/skyline-scale.js`](../../client/shared/skyline-scale.js), **not**
in windshield.js. They moved there because the cold open's closing flythrough
([systems-codex.md](../systems-codex.md)) renders the same Coldwater skyline as a
wireframe, and a first-login path must not import the ~8000-line flight renderer
to find out how many storeys a hotel has.

So there are now **two renderers of the same city**, and changing a floor count
in that file moves both — plus the CFIT collision ceiling, since `buildingHeightZ`
keys off the same `floorsOf`. windshield.js imports them and re-exports
`BUILDING_FOOT` (cockpit.js's collision sweep imports it from windshield.js, and
that stays true). The cold open's own `STRETCH` and its 90° rotation of the city
are local art choices in intro-cinematic.js and do not belong here.

⚠ **A type missing from `TYPE_FLOORS` is not "unstyled", it is FOUR STOREYS.** `floorsFor` falls
through to `default: 4`, and since every fraction inside a model arm is a multiple of `h`, the whole
model silently inflates. `fuel_yard` shipped that way: a forecourt is one storey of occupancy, so
its dispensers came out over a storey tall and its canopy cleared two, which reads from the cab as
"the gas pumps are massive". Nothing was wrong with the arm. **When you add a building type, add its
row here in the same commit**, and read the arm's fractions as storeys afterwards.

## The three "tower" renderers (do not confuse them)

| # | Renderer | File | When it draws | Is it the airport tower? |
|---|----------|------|---------------|--------------------------|
| 1 | the `atc` arm (`building_type: control_tower`) | [glass/models/downtown.js](../../client/game/js/panels/glass/models/downtown.js) | The real 3D world building at an airfield | **YES**: this is the one players fly around |
| 2 | `drawAirportFeature` (`drawAirportScenery`) | windshield.js | Flat backdrop flanking the runway, on-deck only, fades out on climb-out | No — deck dressing |
| 3 | `drawATCTower` | [`aircraft3d.js`](../../client/game/js/panels/aircraft3d.js) | Through the open bay door in the **hangar-inspect diorama** | No — a separate scene |

### The departure surface: strip vs. pad

Two mutually-exclusive drawers paint the ground you sit on at a field, both in
windshield.js and both using the same projection maths so they read as one world:

| Drawer | When | Look |
|---|---|---|
| `drawGroundRunway` | default | Long tapering strip, dashed centreline scrolling toward you, TDZ paint, edge lights. `dust=true` (wastes/slag theme) swaps tarmac + paint for a beaten-dirt strip with wheel ruts. |
| `drawGroundHelipad` | `v.helipad` | Square apron, perspective touchdown circle, a flat **H**, green perimeter lights. No centreline — a helipad is a spot, not a strip, so `roll` only nudges it rather than scrolling past. |

Both are screen-space deck strips, drawn only while `worldBlend < 1`, which today means the
legacy modal takeoff and landing decks: the cockpit pins `worldBlend` to 1. The runway a pilot
sees in flight is painted tile by tile in the ground pass (`paintAirfieldTile`); see
[systems-flight.md](../systems-flight.md#the-paved-field-as-built-2026-10-04).

The switch is **data-driven, not per-field art**: `state.vtolOnlyField(zone)` (i.e.
`flags.airfield_vtol_only`, or the legacy `charter_vtol_only`) → `ground.helipad` in
the context payload → `v.helipad`. **Any future helipad gets the pad automatically
by carrying the flag** — there is nothing to author.

### Rooftop pads: a tile that is BOTH a field and a building

A pad on a tower's roof (the Solenne Sky Pad) puts `airfield_id` on the same
`map_world` tile that carries the building. `kind:'field'` used to mean "bare
ground": the world pass skipped the tile, `buildingHeightZ` returned 0, the ground
pass painted runway concrete over the block and `biomeOf` tinted it apron-grey — i.e.
flagging the pad would have *deleted the tower* from the sky and from the CFIT sweep.

The rule now is **a field tile carrying `bt` keeps its building**: `drawWorldObjects`
draws the model, `buildingHeightZ` keeps its mass, `drawGroundSurfaces`/`nearField`
leave the street alone, and `biomeOf` keeps the district biome. The pad itself is the
departure surface you sit on (`vtolOnlyField` → `v.helipad`), which is exactly right —
the pad is on the roof, not painted on the block. Any future rooftop pad inherits all
of this by carrying `airfield_vtol_only` on a building tile.

Note the H is drawn as three foreshortened bars lying ON the pad, not as canvas
text — same rule as the surface-text renderer: painted markings are never
billboarded.

### Coldwater Regional's terminal

Coldwater Regional is five building tiles beside its runway. The tower (925,901, `control_tower`)
is the `atc` arm and the terminal's two halves (`arrivals` 925,902 and `departures` 925,903) are
arms of their own, all in [glass/models/downtown.js](../../client/game/js/panels/glass/models/downtown.js);
the two hangars are `bay` marks drawn by `drawVehicleBay`. The older `hangar` arm, an all-in-one
terminal, shed and tower, now only draws a `hangar` tile that isn't an `aircraft_hangar`.

The terminal *(rebuilt 2026-10-04, quality pass 2026-10-07)* is modelled on LAX, at four storeys:

- **`terminalHalf`** draws what both halves share: the hall, a wave roof of three shallow vaults to
  the half (the Tom Bradley profile, with arched eaves past the glass), glass on both faces, the
  livery fascia, a glazed joint to the tile edge set back under the fascia, the cyan neon line under
  the airside fascia, and on the landside a two-level kerb (a departures deck, the arrivals kerb in
  its shade, a canopy and a board lettered ARRIVALS or DEPARTURES) carried on glass columns.
- ⚠ **The whole terminal is in constants (`TERM`), not `fh` and `h`.** Both are rolled per tile, and
  a hall sized off them came out a different length, depth and height on each half: two buildings
  with a dark slot between, not one. The halves meet edge to edge, glass to glass and fascia to fascia.
- **The columns** are frosted drums a quarter tile apart along the whole terminal (`TERM_COLS`), each
  in two lengths that stop at the deck and the canopy. After dark each takes a colour from
  `PYLON_HUES` and the colour rolls slowly down the row and on into the crown's arches (`pylonRgb`,
  held still when motion is off). ⚠ The colour isn't mass: mass is captured once at a frozen clock,
  so a colour that moves lives in the layers collected every frame. No column stands at x = 0, where
  the kerb board hangs. They were freestanding pylons taller than the hall, and from the runway they
  showed over the vaults as white chimneys.
- ⚠ **The glass is an unlit face, not a palette slab**, so after dark it's a lit hall seen from
  outside and holds a warm fill rather than taking the dark. It's one face whatever the hour, because
  the night capture is paired to the day one face for face.
- **The fascia is the sign** (`fasciaLettering`): raised capitals on the livery band, the name on
  arrivals and DEPARTURES on departures. `ty_airport_band` is in `METAL_WALL`, so the band draws no
  window grid round the lettering.
- **`arrivals`** gives its north vault up to a roof terrace, and the crown stands on it: an
  observation deck on two crossed parabolic arches springing from the terrace's corners
  (`observationCrown`, the Theme Building in Coldwater's accent). ⚠ The saucer is sized to the
  arches (`CROWN`): a parabola closes in as it climbs, so change one and check the clearance at the
  rim. The arches used to land on the apron and the kerb, across the glass, the fascia sign and the
  canopy. Below the crown are the doors (a revolving glass drum under a round canopy), and it adds
  one jet bridge and a baggage train. **`departures`** adds two jet bridges (`jetBridge`, white with
  a cyan stripe, stowed along the airside glass away from the joint), a fuel bowser and a
  ground-power cart.
- The airside is +y and trimmed at 0.5 by `tileFitBox`, and the runway's edge line is 0.08 into the
  next tile, which is why the jet bridges run along the glass rather than out from it.
- `signfit` skips a culled sign seen from behind (negative screen area): without that it read the
  airside mullions as wires across the landside kerb board, a whole hall behind them.

## Recipe: add or edit a named building model

1. **Model code** (engine, git-only, no DB): add or extend an arm in the region's file under
   `client/game/js/panels/glass/models/`, composing `draw3DBoxAt` boxes + helpers (see step 3 of
   the pipeline above for the signature). A helper the file doesn't import yet goes in its
   `import { … } from '../../windshield.js'` list, and into the `glass-internal` export block in
   windshield.js if it isn't exported. A new region file is one more line in `index.js`. Add a
   `ty_*` palette to `WALL_COL` if it needs its own colour.
2. **Register it**: add a `NAMED_MODELS[<bldgSlug(name)>] = { type, pal, … }` entry (bespoke,
   keyed by building name) **or** a `TYPE_MODEL[<building_type>]` entry (type default). `modelFor`
   prefers named over type. Both tables are in
   [glass/model-registry.js](../../client/game/js/panels/glass/model-registry.js).
3. **Place it** (content): the tile must carry the flag the model keys off — `building_name`
   (→ `bn`) for a named model, or `building_type` (→ `bt`) for a type model — on a `map_world`
   zone. That's a content edit (one zone JSON + local DB; prod via the CODEX deploy). Airfield
   *surface* tiles (`airfield_id`, `kind:'field'`) are runway, not buildings; a tower or terminal is
   a separate building tile, as Coldwater Regional's are.

## Street actors — the people on the pavement (as built)

The world pass draws a figure for every person actually standing on that tile. **1:1, and
deliberately so** — there is no procedural crowd and there must never be one. A filler figure is a
person you cannot walk up to, and the worth of the layer is that everything you can see is a thing
you could go and talk to. An empty street is drawn as an empty street; the fix for a quiet city is
more NPCs, not more sprites.

**Path.** `streetActors()` ([server/engine/street-actors.js](../../server/engine/street-actors.js))
→ `actors: [{ t, x, y }]` on `flight_ctx` ([contextPayload](../../plugins/flight/state.js)) and
`truck_ctx` ([cabContext](../../plugins/trucking/state.js)) → `F.actors` / `st.actors` → `v.actors`
→ `drawStreetActors` in [windshield.js](../../client/game/js/panels/windshield.js), run after the
tile loop and **before `flushFaces`** so each figure queues at its own depth and a building between
you and somebody hides them.

Four things worth knowing before touching it.

**Indoors is ABSENCE, not a flag.** An interior is its own map (`maps.parent_zone_id`) with
interior-local coordinates, so somebody inside a shop has no overworld tile and falls out of the
filter with nothing written to handle it. Two consequences: "went inside" needed no special case
anywhere, and we never ship a count of who is in a building — which would be a free occupancy read
on any premises in the city, from a street away, and is SPECTER's job
([systems-surveillance.md](../systems-surveillance.md)).

**⚠ The token is the person's look, and that's a tracker on purpose.** NPCs move on a 15 s tick,
one whole tile per step, so the raw feed teleports; the client interpolates that into a walk, and to
do it it must know the figure at A is the figure at B. `t` is the FNV-1a hash of the id in base 36,
the seed the rooms and the TV dress a person from, so somebody you saw on the news walks down
the street in the same clothes ([street-people-ladder.md](../proposals/street-people-ladder.md)).
Until 2026-11-12 it was salted per boot so no figure could be followed back to a name; David chose
recognition over that. The id itself still never goes on the wire, and regress asserts no token is
an entity id, but anyone who hashes a name can find that person from the air.

**⚠ A pedestrian is drawn and is never geometry.** Nothing in this layer reaches
`groundObstructionAt`, the CFIT sweep or `SHAPE_SINK`, and it must stay that way: the trucking model
deliberately has *no* ground collision (the verge is slow, past the half-width you are bogged, never
blocked — see [systems-trucking.md](../systems-trucking.md)), so a collidable pedestrian would put a
wall into the one system whose whole design is that there isn't one. You drive through them. Kerb
placement comes from the cell's own `rd` connector letters, with the side held per-figure off the
token so nobody hops kerbs mid-block. On a road two to four tiles wide (`blockSpan`) the pavement is
only at the block's outer edges, so street life (below) stands an edge tile's people on its outer
side and a middle tile's on the nearer edge, never in a lane.

**On foot, the people on your tile have names.** The street view on foot is also sent `here`
(`hereFor` in [plugins/freelook](../../plugins/freelook/index.js)): `[{ t, n, npc }]` for the
people on the tile you're standing on, the ones `look` lists, with the same unnoticed sneakers left
out. It rides the open, every `freelook_step` and the 15 s sky push. Face one of them within
3.5 m, or click them, and the card at the foot of the picture puts up their name and Talk (F), the
lines a person has indoors (`personActs`); a player gets Look. The figure's place is where GLASS
drew them (`streetActorSpots` in windshield.js); the name only ever comes from `here`, so nobody
further off than your own tile can be named from the street, and `here` never carries an id.

**Far away the figure is an abstraction; close up it's a person.** The billboard is a head on a
body with no limbs, because at a few pixels legs read as jitter and the bob carries the motion. On
GLASS 2, somebody taller than `RENDER_TUNE.actorMeshPx` (8 device pixels) is drawn as a skinned
mesh instead (see below). The whole layer only draws while `v.height < 0.22`, so it lives in the
truck cab, the standing camera and on low passes.

**Going 1:1 made `zone.npcs` drift visible, and that is what finally got it swept.** The set had no
reconciler for years because drift in it showed as *nothing* — `getZoneNpcs` filters ids it cannot
hydrate. Drawing a figure per occupant turned the same drift into the same person on two street
corners, so `reconcileNpcMembership()` ([world.js](../../server/engine/world.js)) now rides the same
30 s tick as the player sweep and repairs **both** directions: stale memberships (the half that
duplicates somebody on screen) as well as missing ones. ⚠ It believes `npc.zone_id`, so it fixes a
drifted set and is blind to a wrongly-written field — `moveNpcToZone` is still the only funnel (see
[systems-strays.md](../systems-strays.md)).

Coverage: `shapes:smoke`'s view sweep cycles four actor frames (arrive → walk → vanish beside a
building → appear), and the flight regress suite asserts the 1:1 count, the opaque token, the square
window, the empty-is-a-real-answer case and the indoors exclusion.

### Close figures as meshes (as built)

[actor3d.js](../../client/game/js/panels/actor3d.js) builds one skinned body (coat, trousers,
shoes and hands) on a 19-bone skeleton, with eight looping clips: walk, idle and wave, and
the five that street life stands people in (talk, listen, wait with arms folded, phone, smoke). The
walk's joint curves follow clinical gait data, and its root motion is solved so the foot that's
down stays still. The last two bones are the balls of the feet: in late stance the toes bend by
exactly the foot's pitch, worked out from the pose, so the heel comes up while the toes stay flat,
and they let go once the other heel is down, because flat toes behind can't stay still against a
heel in front and scrub. The legs turn out 6° and land 2° inside the hip, so the feet fall about
12 cm apart; the arms lag the legs, the forearms lag the arms. The standing clips' arm angles were
solved numerically for a hand position (the smoker's fingertips at the mouth, folded forearms one
over the other) with the forearms kept clear of the coat. The coat's top slopes down from the neck
the way the trapezius does (the `yoke` shape), and each sleeve starts in a closed cap that rounds
over the shoulder, so there's no flat shelf and no open ring standing on it. The bake skins every
vertex for every frame and writes two RGBA16F textures, positions and normals, with a column per
vertex and two rows per frame: 916×480 texels, about 7 MB for the pair. The close-up body has no
head: the bake writes the head and neck bones' matrices for every frame (`bones`), and a second
program in gl/actors.js draws [actor-head.js](../../client/game/js/panels/actor-head.js)'s head on
them, at one of three levels by height on screen, with a face from the baked atlas
([street-figure-heads.md](../proposals/street-figure-heads.md)). The far body keeps its own head. [gl/actors.js](../../client/game/js/panels/gl/actors.js) draws everybody in one
instanced call, picking and blending texture rows by `gl_VertexID` the way `gl/fauna.js` does for
the birds.

- **Who gets one.** `drawActorFigure` pushes a record into `FAUNA_SINK` instead of a billboard when
  GLASS 2 is on, `installGLActorMesh(true)` has run (only `gl/install.js` and the gate call it),
  `RENDER_TUNE.actorMesh` is 1, the bake has finished, and the figure is at least `actorMeshPx`
  tall. Everybody else, and everybody on GLASS 1, is the billboard.
- **Size.** The mesh is scaled so its head tops out where the billboard's does
  (`ACTOR_TOP · ACTOR_S · _propK / cam.depth` tiles), so crossing the LOD line doesn't change
  anybody's height.
- **Motion.** A walker's gait phase is the distance covered over the stride, so the feet match the
  ground at any pace. Walkers turn toward the way they're going at 4 rad/s, and starting or
  stopping blends walk and idle over 350 ms. The hitcher plays the wave and faces the camera.
- **Outfits are the person's own.** `streetLook` (gl/room-people.js) dresses a figure from the
  close-up look the rooms and the TV draw the same person in: the token is their id's hash, `s`
  says she's a woman and `g` carries a settled look (an NPC's `flags.figure`, a player's MORPHEX
  figure). Coat, trousers, skin, hair, shoes, cut and face all come from it, in the crowd's sRGB.
  The billboard's tone bucket comes from the coat's lightness, so a figure keeps its brightness
  across the LOD switch. Before 2026-11-12 outfits came off an anonymous token by `actorOutfit`.
- **Seams, grime and the fuller light.** The fragment shader in `gl/actors.js` paints coat seams,
  pockets and buttons, the odd check or stripe, knee wear, hem grime and boot soles, all hung on
  the rest shape (`aRest`, the idle clip's first frame) so they ride the cloth. Its light is a
  wrapped key, sky over warm ground, fake occlusion, a rim off the camera and a little sheen on
  skin, tuned to average the old brightness so the LOD switch doesn't pop. The pattern's seed is the
  outfit colour, so it adds nothing a watcher could track. `ACTOR_LOOK.on = 0` brings back the flat
  shading; the Figure Lab's Street renderer (`tools/modelshop/crowd-lab.js`) compares the two.
- **Materials.** Coat, trousers and shoes each have a material as well as a colour: cloth, satin,
  leather, vinyl or metal (`ACTOR_MATERIAL`), picked by weight from `ACTOR_MATERIALS` off the
  token like the colours, with most of the street in cloth. `gl/actors.js` packs the three codes
  into one instance float and lights a shiny garment by what it reflects (`envAt`: ground, sky, a
  bright horizon, the key as a soft box, and at night a band of city light), with a bump for the
  weave that fades out before it's smaller than a pixel. Metal takes its colour from the
  reflection and has almost no diffuse, which is what makes a gold coat read as gold rather than
  yellow. `ACTOR_LOOK.mat = 0` lights everything as cloth. The Figure Lab's Street `gala` shot is the A/B.
- **The hips cover the thighs.** The coat's hip stations are wider than the tops of the thighs.
  At 0.175 m the thighs poked through the coat's front corners and read as trouser-coloured
  patches, like pockets.
- **Standing on the kerb.** The pavement band is raised a kerb's height (`kerbHeight`, 0.028
  tiles, about 40% of a person) on single-width straight streets. `drawGroundSurfaces` marks each
  tile it raises in `RAISED_WALK`, and the actor pass stands people on those tiles at the kerb top,
  mesh and billboard alike. Elsewhere they stand on the road. The marks are per frame, so the
  pavement drawer stays the only place that decides where a kerb is.
- **Draw order.** The main pass draws people after the ground, not with the solids, as the
  billboards are: the band is translucent paint, and a figure drawn before it gets the paint laid
  over any part of it below the band. The mirror prepass still draws them with the solids.
- **The bake is incremental.** Both bodies, 240 frames each, took about 200 ms in one go in the
  Modelshop, so the street pass runs it 2 ms at a time and draws billboards until it's done.

### What people do while they stand (as built)

NPCs stand on a tile for minutes between legs, so a figure that only walked spent most of its life
as a statue. [glass/street-life.js](../../client/game/js/panels/glass/street-life.js) decides what
they do in between. It's the same kind of fiction as the walk: invented business, never an invented
person or a wrong tile.

- **Groups.** Everybody standing on one stretch of pavement (one tile, one side of the street) forms
  a ring and talks: one speaker at a time, the turn passing every 4.2 s, listeners turned toward the
  speaker. Two stand about a metre apart, three or four in a ring 1.6 m across; more than four make
  a second ring along the kerb. About one in five keep to themselves.
- **On their own,** somebody picks from stand, stroll along the pavement, look in a shop window,
  lean on the wall (arms folded, or smoking), check a phone, or wait at the kerb facing the road.
  Window and wall need a building behind the pavement. Somebody who has just stopped walking stands
  for 1.5 to 5 s first; somebody first seen standing is already mid-activity.
- **Nobody leaves the pavement.** Every spot is inside the band the pavement is painted on (`VERGE`
  and `WALK_HW`, handed in as `LIFE_GEO`, never restated) and inside the figure's own tile, apart
  from a wide road's middle tile, whose pavement is the block's edge. Junctions and bends keep
  people at their corner; worn, dirt and curved roads and dead ends have no pavement, so people
  there stay at the verge and only change pose.
- **Nobody stands past the Curtain.** The wall runs down the middle of its tile, and the spots above
  come from a square round the tile centre, so before this about half the people on the east-wall
  camp (928,917 and 928,918) stood out in the wastes. The server sends `ci`, the inward side, on
  every Curtain tile (`curtainInward` in `plugins/flight/state.js`), and `curtainSide` mirrors any
  spot, ring or stroll target on the far side back inside, clear of the field. The gate tile has no
  `ci`: it's the gap, and people stand on both sides of it.
- **Setting off.** A new leg starts from wherever they were standing, and the offset from the kerb
  spot is let go over the leg, so the walk is a straight line to the next tile's kerb spot with no
  jump. Heading follows the actual direction of travel.
- **Deterministic.** Groups are keyed by tile and pavement side, members in token order, and every
  choice comes off the token and a plan counter, so the same pushes give the same street.
- `RENDER_TUNE.actorLife = 0` is everybody standing still at their kerb spot, as shipped. `LIFE` in
  the module holds the speeds, spacings and timings and can be changed from the console.

Gate: [scripts/shapes/actors.mjs](../../scripts/shapes/actors.mjs), in `shapes:smoke`, checks
the bake (texture size, clean loops, a foot always on the ground, outward winding, planted feet,
every clip present), the outfits (deterministic per token, varied, every colour reachable) and the
sweep: near figures become records and far ones stay billboards, no record carries a token or an
id, a walker faces its heading and its gait matches the distance moved, the hitcher faces the
camera, and nothing changes with the switch off. Street life gets a minute of simulated street:
everybody stays on the band and in their tile, nobody jumps, a pair faces each other and both talk,
everybody alone does more than one thing and somebody strolls with feet that keep pace, the one who
leaves the pair sets off from their spot in the ring, on a road three tiles wide everybody
stands on its outer pavement, and on a Curtain tile nobody stands, strolls or walks past the wall,
with street life on or off. The pixels are checked in the Modelshop with `__glActors()`, which
renders the street with the mesh on and off, from the cab or the standing camera; the Figure Lab's
Street renderer plays each clip.

## Street furniture — pavement, crossings, lamps, signals (as built)

All four are **derived from data the tile already carries**. Nothing was authored for any of it.

**Pavement and crossings** are painted in `drawGroundSurfaces` off the cell's `rd` connector letters
— the same field the lane markings read. ⚠ The band sits at **`VERGE`, the one constant the street
actors also stand on**; they must never become two numbers that agree by luck, or the figures walk
in the gutter and neither change looks like the cause. A junction is a *hole* in the pavement (arms
run corner-inward and stop short) so the box stays clear and the zebra ladders have somewhere to
sit. Curved (`rdeg`) and dust roads get neither, matching the existing kerb-stroke suppression.

**Street lamps** are the real thing: `sl` on the cell is a live `light_type:'streetlight'` furniture
row, lit or unlit by `environment.js` against ambient darkness **and** grid power. Nothing in the
renderer decides whether a lamp is on — it draws the answer the light system already published, so
a blackout darkens the street out the windscreen at the same instant it darkens the rooms, with no
second rule to keep in step. ⚠ `sl` is **three states** (1 lit / 0 dark / absent) because an unlit
post is still street furniture; collapsing "off" into "absent" would pop every lamp in the city out
of existence at dawn.

## Buildings in a blackout

*(as built, 2026-09-21)*

The power sim has produced scattered per-building blackouts since it shipped: a severe storm faults
individual junction boxes offline — the building-level distribution feed, not the hardened central
plant — and an EMP or ion storm takes the lot. `pw` reached the client the whole time, the traffic
signals read it and the streetlights read their own `sl`, and **the buildings read nothing**. A tower
with its feed down kept its lit window grid, its neon, its blades, its blooms and its rooftop ad over
a blacked-out street.

**The wire is four answers, not one bit.** `deriveSurfaceCell` sends `pw` as **1 powered / 2 browning
out / 0 dark**, with `em` on a dark tile that keeps an emergency circuit and `og` on one that was
never wired at all.

- ⚠ **`overloaded` used to collapse into 0 and that was a lie the canopy told.**
  `applyPowerLightEffects` keeps the cheap fixtures on in a brownout, sheds the expensive ones and
  flickers whatever is marginal, and it explicitly holds streetlights up as infrastructure that never
  competes for the pool. Reported as a blackout, a browning-out junction went dark out of the
  windscreen while the room description said the lights were flickering. **`pw === 0` still means
  exactly what it always meant**, which is why the signal test that already reads it needed no change.
- ⚠ **`og` is the exemption with a whole region behind it.** Deadwater is dark *by construction* —
  4,836 orphan `power_zones` rows, one per tile, no generator anywhere, offline from the first power
  cycle — and so is the Under (117 more). Every light in those arms is flame, oil or carbide. Read as
  a power cut, this feature would have blacked out the Null's powerhouse for a fault their region
  cannot have. `getZoneOnGrid` tells a feed that **failed** from a connection that never **existed**;
  the two are identical to the sim and opposites out of a cockpit, and a dead generator is still a
  generator (out of fuel, smashed, storm-faulted — the zone is on the grid and its blackout is real).
  A tile with no `power_zones` row at all answers no too, which is the safe direction.

**It is two states in the renderer that look like one.** `POWER_DUTY` scales what a building EMITS;
`POWER_WIN` says what the ROOMS BEHIND THE GLASS are doing, and that is **baked into the wall texture**
rather than drawn. Setting only the first leaves a dark building wearing a full grid of lit windows,
which is most of the bug; setting only the second leaves a dark building with its neon still on. Both
are frame state armed per tile by the world pass and restored in the same breath, exactly as
`ADORN_TIER` is — a power *argument* would have to be threaded through `drawTypeModel` →
`drawTypeModelArm` → every one of the 170-odd cases, and the first arm anybody added would be the one
that forgot it.

**A lit window is a TEXTURE, not a light**, so `wallTex` gains three night bakes beside the one it had:
dark (no pane passes, and every one falls into the dark-pane arm already written to go darker with the
wall), brownout (the grid thinned, because that is what the sim does to the fixtures), and emergency
(a handful of cold lamps carrying none of the building's accent — a clinic on its last circuit must
not look like it is still trading). ⚠ **Only the NIGHT bake varies**: a building with its feed down
looks like its neighbours at noon, so the day texture is shared and the atlas stays at one entry per
palette however dark the city gets. ⚠ And `flatWallCol` takes the variant too — it is what a wall is
painted with once it is too small to blit a texture onto, which is most of the city from the air, and
without it a blacked-out tower is dark up close and **lights up as you fly away**.

**Scale once, at the point that owns the alpha.** Every light that reaches the GPU arrives at
`pushLight`, including a dozen direct callers that reach no primitive at all — a stack's ember, a
steam plume lit from below, a rooftop helideck's perimeter ring — which is why guards in `glowPool`,
`blinkLight`, `groundLamp` and `lightBeam` could never have been the whole answer. The census that
found that named **526 leaks**. So the emitters only ever switch OFF and the dimming is one line in
`pushLight`; `lightBeam` → `glowPool` → `pushLight` and `helixRunner` → `emitLightRunner` would
otherwise apply the same factor two and three times down a chain. ⚠ The 2-D fallback keeps the
blackout and loses the dim — with no sprite sink that function is never called, so on GLASS 1 a
brownout is the thinned window grid alone.

**A dead sign is a painted board, never a deleted one** — the streetlight's own rule pointed at
signage. `neonBlade`, `marqueeBand` and `bakeSignText` (the universal lettering chokepoint, which is
why the read is there and at none of its 44 call sites) take `powerNight`, so a blacked-out building
letters itself in flat paint and keeps every word of its own name. ⚠ `powerNight` rather than a
factor, because it is **idempotent**: a caller whose own night is already zeroed passes 0 in and gets
0 out, and nothing is quietly halved once per hop through a chain nobody traced.

**GLASS 2 gets the light half free** — the arm runs for its lights either way — and needs two things
of its own. The atlas grows a **variant entry** per dark palette (`texVariant`; ⚠ a roof never varies,
it has no windows in it, and doubling every roof entry on a page with a hard device ceiling is how
the whole city falls back to flat colours), and a group may **disagree with the frame about `nb`**, so
a dark building's captured trim — 4,973 of 28,717 faces on 163 of the 173 models change colour after
dark — resolves to its unlit day pair. ⚠ The mesh is memoised per MODEL and shared between tiles, so
the variant rides the GROUP and is resolved at fill time; `texKey` itself must never carry it, and
`rectOf` takes the group. ⚠ And `windowKey` carries the grid state: it is the one term in that key
that is not a property of the building, so leaving it out means the buffer is not stale and the
blackout arrives at the next corner instead of now.

⚠ **The 2-D painter needs one thing GLASS 2 does not.** A dark building's arm is run at `night: 0` —
the only seam this file has for the lit-trim decisions the 170-odd arms each make privately — and
`draw3DBoxAt` derives its texture blend from that same argument, so the wall would come out as the
DAY texture: several shades **paler** than the lit buildings beside it, which is exactly backwards.
`POWER_NB` carries what the hour actually is.

**The picture is `__glPower()` and `__powerShot()` in the Modelshop**, because no harness here reaches a GL draw call. Measured on a 640×360 cab seat at 23:00 over 9,312 wall pixels: control 0%, brownout 8.0%, dark 21.6%, emergency 25.3%, **off-grid 0%** (the exemption, exactly), and emergency-vs-dark 10.2% at worst 37 — the stairwell. At 13:00 every one of them collapses to the control, which is the design and not a weak result. ⚠ **The emergency circuit was an OCCUPANCY of 0.06 first and that measured as ONE PANE per facade**, so `dark` and `emergency` returned the identical 90.8% / worst 60: a feature nobody can tell from a full blackout is not a feature. The fix is not a bigger number — scattering more rooms reads as a building half occupied, which is what a brownout already says — it is a COLUMN, the stair lit at every landing, which is the one thing a battery is there for. ⚠ And the bench's own trap is written up in the [Modelshop README](../../tools/modelshop/README.md): a scene of NAMED models measures half the feature, because a named model paints its own facade and never reaches the shared wall texture the window grid lives in.

**Coverage:** `npm run gl:power` ([scripts/shapes/power.mjs](../../scripts/shapes/power.mjs)), in the
`pretest:regress` chain **and** in `shapes:smoke`. 61 claims over 267 models, mutation-tested 13 of
13. It pins the mapping, that a blackout takes 1,290 lights to 0 and keeps the lettering on all 251
models that have any, that 1,859 structural strokes still stand (a stroke is a wire and most are
structure — a gate in `pushStroke` would take a dark building's steelwork with its neon), that a
brownout keeps 1,284 of 1,290 lights while halving the total alpha, and that a powered *or* off-grid
building is identical to one with no `pw` at all. The GLASS 2 hop chain is read out of the source,
because no harness here reaches a GL draw call — ⚠ with comments blanked first, which is this repo's
most-repeated scanner lesson and was proved again: two mutants survived a raw-source scan because the
gate's own prose mentioned the identifiers it was looking for.

⚠ Two traps that cost real time. **`wallTex`'s bake closure binds `w` to the palette RGB**, three
hundred lines from the top, so a mode read through that name compares an ARRAY to a small integer —
always false, every branch takes the ordinary arm, and a blackout bakes a fully lit facade while
every counter reports the feature working. And `type:noodle_bar` **emits 0 strokes on its first run
and 4 on every one after it** (a cold shape/kit cache, nothing to do with power), so a census that
compares the first two runs of a model is reporting the cache.

**Traffic signals** are one mast-arm per **axis** of a junction — not one head per arm — with the
boom cantilevered out over the carriageway and the street light on the same steel. Both directions
of a street already share a phase by construction, so the arms of an axis were never independent
decisions; a crossroads gets two masts instead of four kerbside posts. Three things to know:

- ⚠ **The phase lives in [client/shared/traffic.js](../../client/shared/traffic.js), not here**,
  because the text game prints a sentence about the same junction ([describe.js](../../server/engine/commands/describe.js)).
  A driver who reads "green north-south" and then sees red has been lied to by whichever copy
  drifted. It is derived from the wall clock plus a per-junction offset, so two players agree with
  no server state and no table.
- ⚠ **The text side derives junctions from EXITS, not from the `road_*` icon.** Exactly **one** tile
  in the whole world has an authored junction icon — every other junction is auto-tiled — so an
  icon-based test ships a feature that passes and is invisible forever. The engine's own exit graph
  is used instead (a road tile with ≥3 road neighbours), which also keeps the flight plugin's
  coordinate index out of the engine.
- ⚠ **A head is geometry, not a sprite.** The housing, its flank, its lens face and the three lenses
  are polygons laid out in a small world frame — `u` across the road, `v` up, `w` down the approach
  — whose screen basis is read out of the projection by `planeBasis` for three extra `cam.proj`
  calls. So a head foreshortens as you turn and goes edge-on when you cross it, and the junction on
  the cross street shows you the *side* of its heads, which is what says at a glance that those
  lights are not the ones talking to you. Which face carries the lenses falls out of the camera:
  `df/dw = w·(sinh, −cosh)`, negative meaning that face is the near one, and `|df/dw|` doubles as
  how square-on the head is — the halo is scaled by it so a signal you are passing does not blaze at
  you sideways. **Both** faces carry lenses, deliberately: one mast governs an axis, so the driver
  arriving the other way is looking at the far side of the same head. The bloom stays a screen-space
  gradient, which is not an oversight — a halo is what the atmosphere does with a bright source, not
  a surface the lamp has. It was the *fitting* that had to stop being a sprite.

⚠ **The steel is geometry too, and its width is a world measurement.** The pole, boom, brackets and
lamp standards are tapered polygons (`drawSteel`) sized by **radius in tiles**, projected through
`cam.FL`, with a narrow off-centre highlight strip that is the only thing separating a drawn pole
from a drawn rectangle at these sizes. They were strokes whose `lineWidth` came off `s`, the *head's*
on-screen size — `max(0.9, s * 0.13)`, which pins every mast in the city at about a pixel from seven
tiles out to the horizon: a hairline that reads as a scratch on the glass. Thicker is **not** fat:
the pole lands near 12:1 height-to-width against a real mast's ~25:1, because going to the real ratio
just puts the hairline back and going past this reads as a concrete plinth with a light on it.

**A signal is set dressing and the code says so in both files.** Nothing obeys it: no verb reads it,
the truck is not stopped by one, NPCs do not cross roads. It is deliberately never given a stop
line, a camera or a ticket, and it goes **dark** rather than flashing amber in a blackout — a
flashing signal is a real-world instruction to treat the junction as a stop, and this system
enforces nothing.

⚠ **THE NEAR CLIP IS AGAINST THE CAMERA AND NOT AGAINST THE VEHICLE, AND ALL FOUR GROUND PASSES HAD
IT WRONG UNTIL 2026-09-15.** `f = dx·sinh − dy·cosh` is the forward distance from the **craft**, and
in the external chase view the camera sits `cam.fwdOff` tiles further back — so a lamp, a signal, a
pedestrian or the corridor's hitcher that has passed the vehicle is still most of the way up the
frame while its craft-relative `f` has already gone negative. Near-clipping on the raw number
deleted it there, which reads exactly as reported: street furniture blinking out at the moment you
are looking straight at it. `drawWorldObjects` has carried the correction for the buildings for as
long as the chase camera has existed and says so in as many words ("clipping on the raw craft
distance popped it out the instant it passed the tail"); the passes that stand ON the ground never
got it. **Far still tests on `f`**, exactly as it does for the buildings. The same mistake was inside
`groundHidden`, which took an `f` from each of its five callers and had a craft-relative one from
every single one — it reads `cam.proj`'s own depth now, because a projection and the distance you
size its probe by belong to the same frame.

⚠ **And nothing in this directory could see it**, because `fwdOff` is 0 in a cockpit and in a cab —
`framecost` measures both of those seats and no others, so the two numbers were the same number in
every frame anything had ever counted. `scripts/shapes/chaseclip.mjs` renders the same dressed street
at three camera distances and holds the recovered band against the setback; the cab leg must measure
**zero**, which is what says the change is arithmetically a no-op at the seat players drive from.

⚠ **Two sizing traps, both of which shipped silently in a first pass.** `signalHead`/
`drawStreetLamp` still gate on `s = K / p.f`, and **`p.f` is projection space, not tile distance** — a
junction two tiles ahead measures `s ≈ 2.5`, not `4.5`. A halo gated at `s > 3` therefore never drew
at any distance, which looked like "the lights aren't very bright" rather than a dead branch. And
calibrate `K` against the billboards already in the world (`drawTreeBB` 34, `drawActorFigure` 11)
rather than picking a number: a first pass used 9 for a signal head and it came out the size of a
pedestrian's head — plausible at a glance, and half what it should have been.

Coverage: the `shapes:smoke` view sweep includes a **`cab:blackout`** case (and a
`cab:blackout-night` beside it, because the wall bake only varies after dark) so the power-cut branch
is executed, and its map carries a crossroads placed **off the centre tile** — the centre is the
camera's own position and near-clips, so a junction at `(R,R)` exercises none of the signal code while
appearing to. ⚠ That map is a **mixed** street rather than a uniform one: a storm faults individual
junction boxes, so a real outage is a block with its feed down beside one browning out beside one that
was never wired, and those three take three different branches and three different wall bakes. A map
that is uniformly `pw: 0` runs one of them and reports the suite green on the other two. The regress suite asserts the phase invariants (the two axes are
never both green, opposite arms agree, a full cycle shows all three) and that the **real world map
contains junctions by the exit rule**.

⚠ That sweep asks one question — *did the frame throw* — and **a sprite and a box answer it the
same way**, so a head that quietly went back to facing the camera would leave every gate green.
`signalGeomSmoke` measures the two properties that ARE the change: a head's lens face at full width
square-on and all but gone from the side (a billboard's never moves), and the pole's width halving
as the distance doubles (the old stroke sat on a `max(0.9, …)` floor). ⚠ It builds its own
**windscreen-sized** canvas rather than the 640px view stub — steel is sized off `cam.FL`, a
fraction of the canvas *width*, so a pixel threshold asserted at 640 is asserting something about a
panel nobody plays on.

## Ships that work the quay — the berth (as built)

`flags.berth` on a water tile beside a quay. `deriveSurfaceCell` turns it into `mark: 'berth'`,
and `drawFreighter` (windshield.js) brings a coaster in from 60 tiles out, lies her against the
wall while the gantries load her, and sends her off again. Three hulls take it in turn, so the
basin reads as a small fleet rather than one ship on a loop.

She comes in bow first down a lane off the quay, swings through a half circle toward the quay
(her heading is the tangent of her track, and she heels a little to the outside), stops, and
backs the last 6.5 tiles astern onto the fenders, so she lies bow up the fairway as the stow and
the cranes expect. She leaves ahead, straight up the fairway. A call is ten minutes, about four
of them with the berth empty; the loading window is still 80 seconds. The programme is
`SHIP_SECS`, and `SHIP_PLAN` turns it into cycle fractions for `berthPhase` and the gates
(`scripts/shapes/moving.mjs` checks the manoeuvre, `worldresidue.mjs` pins her mid-load). Her
track is sized to Basin Quay: open water five rows north and a dozen columns east of 911,902.
She fades at the end of her track and against the city's own far haze.

Her look is a modern feeder: an inverted bow, an accent sheer line and plate-to-plate tone on
the topsides, a glazed deckhouse with a raked bridge and a swept fin stack, and after dark lit
cabin windows, a dim bridge and a light strip along the deck edge in her accent colour. A face
can name the centre of the solid it belongs to (`o`), so the front of a deckhouse aft of her
middle and the ends of a container light the right way round.

Authored on one tile: Basin Quay, 911,902, `{ "fair": "north", "quay": "west" }`.

**⚠ A mark, never a `building_type`.** `camp`'s rule pointing the other way. A building tile
leaves the walk graph and joins the CFIT collision sweep, so a berth authored as a building is a
permanent ship-shaped hole in the basin that you can fly into and cannot swim through, occupied
or not. The tile stays ordinary water; the ship is drawn on top of it.

**⚠ Nothing about her is mass, and nothing about her may become mass.** She moves, and both the
shape capture and the per-model mesh are taken once at a frozen clock and cached on the model's
identity — so a hull extruded through `draw3DBoxAt` would be nailed to wherever she happened to
be at `now = 1000`, in the depth buffer, for the life of the session, while the canvas went on
sailing her. She is built the way the Echelon is: a list of world polygons handed to
`gl/solids.js` on the collecting pass and painted on the canvas when there is no depth buffer to
hand them to, with the same `collect` / `fittings` split and the same three reasons for it.

**⚠ One clock, and it has no seed in it.** A crane cannot see the berth beside it — an arm is
handed its own tile and nothing else — so the only thing the gantry and the hull can share is the
wall clock. `berthPhase` is therefore global: seeding it per tile would give the two different
answers to *is there a ship alongside*, and the visible result is a crane working over open water
while a ship sits a hundred feet away doing nothing. The cost is real and small: a second port
anywhere would run its ships in step with this one. Nothing in the Basin can see both; the day
something can, the fix is a phase carried on the berth's own flag and read by the crane off its
distance to it, not a second clock.

**⚠ The gate is `shippingOn()`, never `motionOn()`.** That one ends in
`ADORN_TIER >= ADORN_RICH`, and `ADORN_TIER` is a property of the BUILDING being drawn: the model
pass sets it per tile and leaves it wherever the last building put it. A mark is not a building
and never sets it, so a ship asking `motionOn()` is a ship whose animation depends on which tower
happened to be drawn before it — alive in a city, frozen over open water, with nothing anywhere
to say why. `scripts/shapes/moving.mjs` found this on its first run, because the sea it paints
has no buildings in it at all.

**⚠ Parked is a ship ALONGSIDE, not an empty berth.** Every other cycle in the motion layer comes
home to its own u = 0, which is what makes `RENDER_TUNE.motion = 0` free. Here u = 0 is open
water, so the obvious reading of "park it" deletes the ship — the worse half of the bug that flag
exists to prevent.

**⚠ One set of numbers, two readers.** A gantry's outreach and a hull's beam are the same
measurement from two ends, in two files. `BERTH_GAP`, `BERTH_BEAM`, `BERTH_DECK`, `BERTH_BOX`,
`BERTH_COAM`, the stow grid (`BERTH_BAYS`/`BERTH_ROWS`/`BERTH_TIERS`) and the functions over it
(`berthBoxZ`, `berthRow`, `berthBay`, `berthTier`, `berthRowOut`, `berthBoxColour`) are all read by
both, and two copies of any of them is a crane lowering boxes into the water beside a ship — a
picture that looks entirely deliberate. The crane resolves them into its own parameters at draw
time (`troAt`, `hkAt`), because `fh` is seeded per tile and a fraction of the boom is a different
world distance on every crane.

**⚠ One box, one gantry stroke** (`BERTH_LIFTS`). The stow used to be a RAMP — `load` ran 0..1 over
the working window and the hull drew `round(load × 72)` boxes off it, so a box arrived on her deck
about every second while the gantry beside her was on a forty-four second cycle of its own. The two
were reading one clock and still had nothing to do with each other: she filled like a progress bar
and the crane mimed over the top of it. The working window is divided into LIFTS instead, and a
lift is one box. The hull counts the lifts that have reached their set-down; the gantry runs one
stroke per lift, and its `u` IS the fraction through that lift rather than a timer of its own.

**⚠ The latch and the release are the berth's, not two literals in the arm** (`BERTH_LATCH`,
`BERTH_SETDOWN`). The crane stops drawing the box on its hook at `BERTH_SETDOWN` and the hull
starts drawing it on her deck at `BERTH_SETDOWN`. Written out twice, the container blinks out of
the air. Colour comes the same way: `berthBoxColour(k, ship)` is asked by both, so what swings out
over the water is what lands, and nothing passes between them. Consecutive boxes are deliberately
never the same colour — a plain hash gives a run of three about one lift in six, at which point you
are watching a box go out and a box of the same colour appear, which is what the whole thing looked
like before any of it was true.

**⚠ Two gantries take alternate lifts** (`BERTH_SLOTS`). A lift is one box, so two cranes both
working every lift is two machines setting down together and one box arriving. A crane's slot is
`(wx + wy) % 2` off its own TILE and never off its seed — adjacent tiles are always in opposite
slots, where a seed hash gets it right about half the time. Its duty cycle now comes from that: it
is idle because the other one is working, rather than because somebody wrote 0.42. Same scale limit
as the clock's: a third gantry on one quay would share a slot with the first.

**⚠ And the trolley stops over the box's own row.** It was one fixed spot on her beam while the hull
laid the boxes out across six rows, which disagreed by up to a third of a tile without either being
wrong about anything it could see. `berthRowOut(r)` is a distance from the quay FACE — the one
landmark both of them can name — so the hull lays her rows out along it and the crane stops on it.
Which way her local +x points has to be solved from her own heading before a row number means
anything.

**⚠ She arrives part-loaded** (`BERTH_PRELOAD`, one figure per hull). A feeder calls at several ports
and the gantry tops her up; eight lifts against a 72-cell deck could not fill her anyway. The
figures are picked so two of the three hulls cross a tier boundary while they are being worked,
which is the only time `berthBoxZ`'s rise is visible. Each must leave `BERTH_LIFTS` cells free.

**⚠ The quay face is the tile boundary**, and that is a decision rather than an approximation. The
crane's deck is `fh * 1.22` from its tile centre and `fh` varies 0.38..0.44, so the real face
wanders ±0.03 of a tile either side of 0.5 — less than the fender gap. The hull cannot ask the
crane for its `fh` (different tile, different pass), so the hull places itself off the boundary
and the crane reaches to the boundary.

**⚠ The stow fills tier-major**, because `berthBoxZ` says the crane lowers to the top of the
tier being filled. A stow that filled bay-by-bay to full height would be a gantry setting boxes
down in mid-air over an empty bay.

**⚠ A wake when she is going and never when she is coming.** There is nowhere south of this berth
to steam to — the basin shoals a tile past it — so she arrives from the fairway and leaves up it,
and one of those legs is therefore astern. A ship eased into a berth at dead slow makes no wash
worth drawing and a ship leaving does: draw both and she is visibly sailing backwards into the
quay, draw neither and she never looks under way at all. Her bow points up the fairway throughout.

**⚠ `OFF_TILE_MARKS`.** Three rules in the world sweep assume a cell draws inside its own tile: an
empty water cell is skipped outright, a cell whose four corners are all behind the lens is
dropped, and the far edge staggers tile by tile. All three are right for a building and wrong for
a hull. It was a hand-carved `c.mark === 'yacht'` at each site; the second ship in the game is how
you find out that is a rule. The `worldBlend` exemption is deliberately NOT on the list — the
Echelon escapes that fade because she is the framed subject of the helm chase, and everything
else has to give way to the flat airport scene on a landing or it draws over it.

The gate is `scripts/shapes/moving.mjs` (sections 4 and 4b), which pins BOTH clocks — the flock
runs on `Date.now()` by design — sweeps the cycle with `RENDER_TUNE.shipForce` so the sea stands
still, and records only FILLED paths, because the ambient birds are stroked and drift on a
per-frame integrator. Mutation-tested 5 of 5.

The lift-count stow (`BERTH_LIFTS`, `BERTH_SETDOWN`, `BERTH_SLOTS`, `berthRowOut`) has a fifth
check in the same file, mutation-tested 4 of 4. It finds the crane as the difference between two
scenes, never as a colour found somewhere in the frame, because her deck is stacked out of the
same six colours and would answer yes to any of them.

## Gotchas

- **No cache-busting on assets.** Scripts load as ES modules; asset URLs never change. `server/index.js`
  (line 254) serves `.html` as `Cache-Control: no-cache` but **every JS/CSS asset as
  `public, max-age=60`** — so an already-open page can be up to a minute stale after an edit. Beyond
  that minute, persistent "old build" symptoms usually mean: a leftover **service worker from another
  localhost app** (bypasses hard-refresh — check DevTools → Application → Service Workers), Opera
  Turbo/VPN proxying, or you're viewing the **deployed** URL not your local edits.
- **UTF-8 glyphs** — this file (like `index.html`) uses box-drawing/emoji; preserve UTF-8, no BOM.
- **What you see is what you can hit.** Building height comes from `floorHeight`/`bldgStyle`, the
  same value the CFIT collision sweep reads. Keep rooftop adornments visual-only; don't change the
  mass without meaning to change collisions.
- **Ground paint sorts by its FAR corner, and it is the one face that does.** `groundPaint` (aprons,
  bay boxes, hazard hatching, lane chevrons) does **not** go through `decoDepth`. It used to, and
  the two biases compounded: `decoDepth` takes the nearest corner and lifts it another 0.6 tiles,
  so a near-tile-wide apron sorted a full tile in front of itself and painted straight over the
  neighbouring building — "the floor can be seen through other buildings". A flat quad on the deck
  has an exact answer instead of a tuned one: **everything standing on it is nearer than its far
  edge, and anything beyond its far edge projects above it**. The corollary is that you can no
  longer paint a stripe *under* a raised object and expect it to appear *on* it — colour the object.
- **A ground vehicle rides over anything under `TRUCK_STEP_Z`.** `groundObstructionAt` gates on the
  segment's underside (`z0` vs the cab roof) *and* its top (`z1` vs the step height, opt-in and 0 by
  default). Without the second gate a kerb — underside on the ground, top at ankle height — collides
  as a full wall, which is what made the forecourt islands impassable. If you draw a kerb, keep it
  under that height; if you draw something that must stop a rig, give it real mass **from `z0 = 0`**
  (a plinth modelled as standing *on* a kerb has its underside above the clearance probe and becomes
  a thing you drive through).

## The non-Coldwater pass (as built, 2026-08-19)

Every building outside the Coldwater Basin now has its own `NAMED_MODELS` silhouette — 47 of 47
across Terminus, the Thornwarren, Deadwater and the Reach. Before this pass only the Reach (9) was
bespoke; the other 38 were on shared type models or on nothing at all. Four failure modes turned up,
and each is worth knowing because none of them looks like a bug in the source:

- **`civic` aliased to `police`.** Seven buildings in two settlements — a creche, an assembly hall,
  two checkpoints, a song house, a lookout and a birthing room — rendered as Precinct 9, blue beacon
  and antenna included. A `TYPE_MODEL` alias is a *fallback*, and a fallback that is wrong is louder
  than no model at all.
- **`ruins` was in neither `TYPE_MODEL` nor `BLDG_TYPE_3D`,** so it fell through to
  `BLDG_TYPE_3D.default` and 148 tiles of rampart, thorn hedge and dam concrete extruded as citycore
  mid-rises. `ruins` now has a `BLDG_TYPE_3D` row so an unnamed one is at least a ruin.
- **Four `drawTypeModel` arms existed but were never registered** (`clone`, `foundry`, `dynamo`,
  `industrial`), exactly as the note on the `greenhouse` row in `TYPE_MODEL` warns. Adding the case
  and adding the row are one job.
- **`bathhouse` was declared twice in `TYPE_MODEL` and had two `case` arms.** The later row won and
  the earlier arm drew, so Coldwater’s Lather & Lye was silently rendering as the Reach’s Long Soak
  and its own arm was dead code. It is now `citybathhouse`, reached by name.

### ⚠ A wall section is symmetric, and that is a correctness rule

`trm_wall`, `thornwall` and `damwall` each draw ONE tile of a long run (70, 62 and 16 tiles). Every
other arm leans on `F()`/`frontVis` to turn its features toward the entrance — but a wall tile’s
entrance is derived from a door that does not exist, so it differs tile to tile and any "front"
feature points a different way along the run. These three arms therefore use only centred masses and
symmetric (±) detail pairs. What varies along a run is **seeded decoration, never the section**.

### ⚠ `NAMED_MODELS` is keyed on the name slug, and the map cell carries no region

Terminus and the Thornwarren both had a building called **The Gate House**, which cannot resolve to
two silhouettes. The fix was a content rename (the Thornwarren’s is now **The Thorn Gate**) rather
than shipping `region_id` on every surface cell — `deriveSurfaceCell` runs ~5,300 times per snapshot,
and one collision does not pay for that. If collisions ever become routine, the cell payload is the
general answer; until then, **two buildings in different regions may not share a name.**

### Floor counts were the other half of it

`TYPE_FLOORS` had no row for `civic`, `ruins`, `infra`, `dynamo`, `clone`, `foundry` or `industrial`,
so every fraction inside those arms was being measured against `default: 4` — the same failure the
forecourt hit, described in the ⚠ in [skyline-scale.js](../../client/shared/skyline-scale.js). All
seven now have explicit rows. Each was checked first: **no Coldwater building carries any of these
types**, so none of the values moves anything that already shipped.

## The Reach — timber (as built, 2026-08-20)

The frontier town had wild-west SILHOUETTES (false fronts, a bottle-front saloon) and no wild-west
SURFACES: every one of its palettes fell through `wallTex`'s default branch, whose whole job is a
grid of lit apartment windows. The one settlement in the world built out of board-and-batten was
wearing a Coldwater tenement's facade, and the entire read was being carried by outline alone.

Two new texture families fix that, and both are **procedural canvas**, like everything else here:

- **`TIMBER_WALL`** — board-and-batten, weathered. Four or five wide boards per tile, each with its
  own tone (a frontier wall is re-boarded a plank at a time and never matches — a uniform plank
  texture reads as corrugated sheet, which is the family next door), grain streaks that run *down*
  the board, knots on about a third of them, a batten over every seam with the shadow it throws,
  nail heads that have bled rust down the board beneath, sun-silvering at the head and damp at the
  foot, and two open seams you can see daylight through.
- **`SHAKE_ROOF`** — hand-split shingles in overlapping courses, laid **from the eave up** so every
  shadow lands under the course above it, staggered so no joint runs through two courses, each
  shake its own length and tone so the butt line is ragged.

⚠ **`SHAKE_ROOF` had to be added to `roofTex` as well as `wallTex`.** They are two separate
functions, and a family added to one and not the other gets its treatment on the walls and the
generic tile on the roof — which in a flight sim is the surface you spend the whole flight looking
down at.

### The vocabulary, as helpers

Five things build a frontier street and the Reach had one of them. `westPorch`, `westHangSign`,
`westGable` and `westClutter` are helpers rather than lines inside an arm for the ordinary reason —
nine buildings have to look like **one town**, and nine hand-rolled porches look like nine towns.

The porch is where the read actually lives. A false front on a box is a shape; a false front over a
covered boardwalk with a rail and a sign hung **across** the walk is a street. That last detail is
what the reference photograph is doing with CUSTOM SADDLES and GENERAL MERCANTILE — the name is not
*on* the building, it is hung *off* it at right angles, so you read it walking down the street
rather than only from square in front.

⚠ These are mass and emitted faces, so they are captured by the shape bake and inherit distance
LOD, occlusion and ground shadow for free. **Keep them affine in `fh`/`h`** — the capture verifies
it, which is why every dimension is a multiple of one or the other and never a `sin()` of a seed.

One thing is deliberately absent: **The Quiet Trade gets the walk and an EMPTY BRACKET.** It was
already the one building on the street with nothing written on it. Now that every neighbour swings
a painted board, a bracket with nothing hanging from it says what it is far better than a sign
could, and nobody needs telling.

## ⚠ `building_name` is not the zone `name`, and this silently kills models

`modelFor(cell)` resolves a bespoke model from **`cell.bn`**, which `deriveSurfaceCell` sets from
**`flags.building_name`** — never from the zone’s `name`. A building whose tile carries only a zone
name gets **no** `NAMED_MODELS` match, falls through to the type model or to nothing, and there is no
warning anywhere: the entry just never fires.

This had bitten seven entries at once. `thewall` (70 tiles), `thethornwall` (62), `thedam` (16),
`thecisterns`, `glasshouse`, `theturbinehall` and `hallofrecords` were all dead — several of them
added in the same session that "fixed" them, because the audit script grouped by `building_name ||
name` and so reported them as resolved. **Audit with `flags.building_name` alone, exactly as the
renderer does.** The check that matters:

```
NAMED_MODELS keys that match no building_name anywhere  →  dead entries
buildings whose building_name is absent                 →  can never have a bespoke model
```

Authoring a `building_name` is cheap and claims **no map icon** — `buildingIconSvg` requires a
`facade` tag plus a `building_type`. It reaches the 3-D renderer and the text map’s landmark list
(deduped to one entry per building), and nothing else.

## Deadwater — the works (as built, 2026-08-20)

Ten tiles of the Null’s works platform carried no `building_type` at all, so the region’s entire
settlement drew as bare graded gravel. They are now buildings: the Schoolroom, the Sleepers, the
Reckoning, the Forge, the Winding Shop, the Tally, the Standpipe, the Stores, the Surgery and the
Gauge House.

⚠ **`building_type` gates SOLIDITY, not walking.** Walking is governed by exits. Every tile above
keeps its exits, so it is still a room you walk into and is now also mass you can fly into. The
proposal’s warning about the dam shoulders being unreachable was about tiles generated as wall
**without exits** — not about the flag itself.

⚠ **The Gallery is deliberately not a building.** It is the tunnel driven straight *through* the
dam — the hole, not the stone. Mass on that tile closes the short way north for anything not on foot.
Also left alone: The Long Table and The Bench (Terminus already owns both names, and `NAMED_MODELS`
keys on the name slug), and the open ground — The Grey Yard, The Spillway, The Head of the Water.

### The three rules every Deadwater arm obeys

1. **Nothing is electric.** The region is dark by construction — one orphan `power_zones` row per
   tile, offline from the first power cycle. Every light in these arms is flame, oil or carbide.
   There is no `blinkLight`, no neon band, no beacon and no floodlight anywhere in the block.
2. **It is maintained, not surviving.** The Null are not squatting in a ruin, they are running one.
   The Turbine Hall and The Dry Run were first written as derelict — a holed roof, a seized crane, a
   collapsed canopy — and both were rewritten: the generators came *out*, and the penstocks now turn
   a line shaft that leaves the building on pillow blocks and goes overhead to the shops on trestles.
   Drawing the region’s power distribution as a **belt** rather than a cable is the anti-tech
   statement; a dead powerhouse says the opposite of what the faction is.
3. **The covers are off** (the proposal’s own rule 4), and they stand **on edge against their
   housings** rather than lying about as debris. That is the difference between "stripped" and
   "being worked on", and it recurs across the arms on purpose — it is the region’s signature.

## Twin audit — buildings that share a model (closed 2026-08-20)

Two buildings of the same `building_type` with no `NAMED_MODELS` entry render as the
**same silhouette**, which reads as a bug from the air ("didn’t I just fly over this?").
Audit it with:

```sql
SELECT flags->>'building_type' bt, array_agg(DISTINCT flags->>'building_name')
  FROM zones
 WHERE flags->>'building_type' IS NOT NULL
   AND flags->>'building_name' IS NOT NULL
   AND COALESCE(flags->>'is_interior','false') <> 'true'
 GROUP BY 1 HAVING count(DISTINCT flags->>'building_name') > 1;
```

⚠ **That query answers the wrong question on its own.** It groups by `building_type`, but what
the eye sees is the resolved `drawTypeModel` **arm** — and two different types can land on one arm
(`fence` and `pawn` both did), while one type can split across several. Group by the resolved
`{type, pal}` pair from `modelFor()`, not by `building_type`, or the list is both incomplete and
full of false positives.

The fix is to promote the more characterful half of a pair to a `NAMED_MODELS` entry with its own
`drawTypeModel` case, **leaving the twin on the generic type model** so the type keeps a fallback.

### The pass that closed it

Eleven groups covering thirty Coldwater buildings were sharing an arm, eight of those groups
sharing a palette too — literal clones. Promoted: **Fired & Forgotten** (`ff_kiln`), **Tine &
Temper** (`tine`), **O'Toole's Surplus** (`otoole`), **Fallow Provisions** (`fallow`), **The Paper
Tomb** (`papertomb`), **Stitch ’n’ Bitch** (`stitch`), **Camp Giardia** (`campgiardia`), **Watts
The Damage** (`watts`), **Slag & Wares** (`slagwares`), **The Slip** (`slipback`), **Sentimental Value Pawn** (`sentimental`) and
**Grind House** (`grindhouse`). Their twins — Precinct 9, Grease Expectations, Nuts to That, The
Wet Handoff and the Second Amendment Superstore — each keep the generic type model on purpose.
Three have since left that list: Co-Pay & Pray, the Marrow Street fence (renamed **Cash &
Carrion**) and **Salvage Rites** are hand-authored models under `content/building_models/`, so the
twin each was sharing a mesh with no longer has one. Salvage Rites is the one worth reading as a
worked example of the rule this section states: `type:junkyard` draws four yards across three
districts, so redesigning the ARM would have redesigned Slag & Wares and The Houndyard as well. A
name bind takes the one tile and leaves the type alone.

**Thumb On The Scale** (`thumbscale`) was on the promoted list too. It was the salvage scales at the
top of Rag Row, from before the airlock, and on 2026-10-08 the tile became **Bare Necessities**, a
corner shop with its own authored model (`content/building_models/barenecessities.json`). The arm
went with the building.

**Hulls Angels** (`hulls`) was on the promoted list and is gone with its building. It was a boat shed
with no water, and in October 2026 it became **Ring Fenced**, a boxing gym (`gym` in
[yards.js](../../client/game/js/panels/glass/models/yards.js)), while Keel moved to **the Eastern Marina**
on the water (`boatshed` and `landing_stage` in
[waterfront.js](../../client/game/js/panels/glass/models/waterfront.js)). The `hulls` arm and its
authored model were deleted rather than left for a building that no longer exists. See
[moor-or-less.md](../proposals/moor-or-less.md).

The worst single mismatch was **Camp Giardia**, a tarpaulin over a bus shell with a cook fire in a
cut-down drum, rendering as the streamline `diner`: a chrome dining car with a barrel roof and
rooftop neon.

### Three groups still share a model, and all three are correct

- **The four numbered Units** (Kessler, Marrow ×2, Voss) share `vacantunit` **deliberately**. They
  are one landlord’s empty ex-tenant stock and looking alike is the truth about them; what varies
  is the *state* of the dereliction, off the seed (shutter down / boarded / glass gone), plus a TO
  LET board at a seeded angle. Four bespoke silhouettes would say they are four businesses.
- **`hangar`** (Coldwater Regional / Threshold Helipad) and **`divebar`** (Sump / The Dead Pigeon)
  share a `type` but branch on `m.big`, `m.helipad` and `m.perch`, so the captured geometry already
  differs. Not twins — the model record, not the type string, is what `shapeForModel` caches on.

A NEW building that resolves to an arm another building already uses is the thing to watch for.
Re-run the audit after adding one.


## One renderer, two cameras — the per-view tune (as built, 2026-08-20)

`RENDER_TUNE` is one calibration and it was written for an aeroplane. Every distance knob in it is
expressed in **tiles**, and the two cameras that read those tiles do not agree about what one is
worth.

From a cockpit a building is small and far away: most of its walls fall under `wallLodPx` and
flat-fill for free, and the LOD ring sits out in the haze where you could not see the handover if
you went looking for it. From the **truck cab** the camera is on the ground in a dense city — every
wall in frame is hundreds of pixels tall, so the expensive perspective-correct column-split textured
blit runs for essentially all of them.

⚠ **And the ring was outside the world.** The cab asks the server for a 30-tile window
(`CAB_RADIUS`, [plugins/trucking/state.js](../../plugins/trucking/state.js)), so the renderer draws
out to 29 tiles — while `lodFar` ships at **32**, calibrated against an aircraft asking for 36. Four
tiles past the edge of everything a driver can ever see. **No building in the cab reached the cheap
LOD tier at any distance**, and the full-detail arm ran for the entire visible city, every frame.
Nothing looked wrong; it was only slow, which is how it lasted.

### The seam

A caller may pass `tune` to `paintWindshield` and have its own numbers for the frame. It is resolved
once per frame into a module-level `TUNE` (rebuilt from `RENDER_TUNE` each time, so the ⚙ sliders
keep working) and read by the load-shedding sites in place of `RENDER_TUNE`.

**The allowlist is the whole design**, and it is a smaller idea than "let a caller override the
tune". Most of `RENDER_TUNE` is **geometry** — `bldgFoot`, `bldgH`, `eh`, `fov` — and those same
values are read again *outside* any frame by the collision helpers (`buildingRoofFtAt`,
`groundObstructionAt`) and by the shape capture. Let a view override one of those
and the picture and the solid world quietly stop being the same shape: you would drive through a
building that is drawn where you can see it. `VIEW_TUNABLE` restricts overrides to keys that only
ever decide **how much work to skip**, so that class of bug cannot be written — which is also why
`TUNE` is not restored on a throw and does not need to be. Nothing outside a frame reads any of them.

Adding a key to `VIEW_TUNABLE` is therefore a real decision: it must change only what is skipped,
never where anything is.

### Where the cab's numbers live

[client/shared/cab-render-tune.js](../../client/shared/cab-render-tune.js) — **not** in
`windshield.js`, for the same reason `cab-trim.js` and `skyline-scale.js` are shared: two sides read
it and neither should own it. The renderer needs the numbers; the trucking regress suite needs to
assert they still fit inside `CAB_RADIUS`, and it cannot import a client panel to find out. One
definition, so what ships and what is covered cannot drift.

The suite guards exactly the failure above — a LOD ring, deco cull and shadow cull that all finish
**inside** the cab's own draw limit. It comes back silently the moment somebody changes
`CAB_RADIUS` without re-deriving the ring, and **the only symptom it has is frame rate**.

### `resFloorPx` — a floor in pixels, not in multiples

`resFloor` is a scale applied *on top of* the device ratio, which makes "render at native, accept
the cost" (`resFloor: 1`) mean something different on every monitor. On a 1× display it is one
backing pixel per CSS pixel. On a 2× display it is **four** — and because the supersample ceiling
collapses to 1 there too, the dial is **pinned at exactly 1.0 and cannot move in either direction**.
The view paying the most pixels was the one view with no adaptive relief at all.

`resFloorPx` says the thing the caller means: never drop below this many **backing pixels per CSS
pixel**. The cab asks for `1` — native — which on a 1× display is the pin it already had, and on a
2× display permits half scale while still being sharper than a 1× monitor at full resolution.
Opt-in and additive; a caller that does not pass it is unchanged.

### Profiling the cab

The phases are opened by the **caller** (`frame` is whatever the caller declares it to be), and
[cab-view.js](../../client/game/js/panels/cab-view.js) opened none — so `__wsProfile(true)` printed
an empty table for the one view whose camera sits at ground level in a dense city. It now opens the
same three phases the cockpit does (`frame` / `sim:physics` / `sim:paint`), so a cab profile and a
sim profile read against each other.


## The cull that was never there — sideways (as built, 2026-08-21)

The tile loop in `drawWorldObjects` has always clipped **near** (behind the camera, per footprint
corner) and **far** (past the draw limit), and never **sideways**. That is the same aeroplane
assumption the per-view tune above is about, in its purest form: from altitude the whole city is a
small patch around the vanishing point and everything in the window is roughly in front of you, so a
lateral test would earn nothing.

From a truck cab it was the single biggest waste in the frame, because the buildings that fall
outside the view cone down there are **the ones lining the street you are driving down**. A few
metres away, filling no pixels at all — and passing every quality test at *full* detail, because
`wallLodPx` asks how tall a wall is **on screen** and a wall eighty degrees off the beam projects
enormous. Each one ran its whole model arm, queued ~45 faces into the shared sink, was depth-sorted
against everything real, and then took the perspective-correct column-split blit (up to 48 clipped
`drawImage`s per wall, **twice over at night**) entirely outside the canvas.

At the cab's focal length (`fov` 0.82 × the seat's `fovMul` 1.22 ⇒ ~98° horizontal) that is
**37.6% of the buildings that survived the existing near and far tests** — 31.9% from the cockpit,
which culls *less* precisely because its wider cone is a shorter focal length.

### It is exact, not a heuristic

Worth stating plainly, because a lateral cull is normally the one that punches holes in a skyline.
In this projection

```
sx = cx + (l / f) · FL
```

and **neither `l` nor `f` reads `wz`** (see `proj` in `makeCam`). A building wall is vertical, so its
entire screen-x extent is the extent of the two footprint corners it stands on — at the base, at the
parapet, and at every height between. Four corners therefore bound the whole extruded box exactly:
roof, cornice, setback tiers and all.

[scripts/shapes/frustum.mjs](../../scripts/shapes/frustum.mjs) asserts that height-independence
against the shipping `makeCam` with `Object.is` rather than a tolerance — if it ever drifts to "close
enough", the bound stops being exact and the argument stops being an argument.

### The two margins, in two different units on purpose

What the corners do *not* bound is what a building hangs off itself.

- The footprint is tested a **full tile** wide (`FRUSTUM_HW`) rather than the 0.62 the near test
  uses, which covers a model that oversteps its tile and anything bolted flat to its face.
- Plus a flat margin in **screen pixels** (`FRUSTUM_PAD_PX`, 96), which is the right unit for
  overhang that is itself measured in pixels: `glowPool` clamps its own radius to 60px however close
  you get. Being a pixel margin it is generous exactly where things are small (far away, where a
  stray sign is a few px) and negligible where they are large (near, where the footprint pad is
  already hundreds of px wide). That is the way round you want it.

⚠ **Ordinary buildings only.** Every `mark` — the Echelon, the depot shed, the South Gate, the pylon
stand, a road sign — is a hand-shaped model whose drawer places geometry on its own terms and
routinely well past its tile, and the yacht is the chase *subject* in the helm view. There are a
handful of them against a hundred-odd buildings a frame, so the entire win is in the ordinary case
and none of the risk needs to be.

⚠ **Flagged, not dropped, and the shadow is why.** A building off the side of the canvas draws
nothing — but it still **casts**. Sun low in the west, a block off your left shoulder, and the shadow
rakes right across the road in front of you; dropping the row would delete it and the road would
light up as you drove past nothing. The item stays in `items` (the shadow pre-pass is already bounded
by `shadowFar`, 12 tiles from a cab) and it is the two *expensive* readers — the occluder pass and
the face-building loop — that check the flag.

Conservative in the same direction as everything else here: a corner behind the near plane has its
`f` clamped to 0.06 by `proj`, which throws that corner's `sx` to a huge magnitude and **widens** the
box past any canvas. A building straddling the lens is therefore never culled, which is exactly
right, and the smoke asserts it by name.

### The one place it makes the picture *better*

Skipping an off-canvas building in the occluder pre-pass is a pure saving in the depth grid — its
quads land outside it and write no cell either way. But **not** in `OCC_SOLIDS`, which is capped at
`OCC_KEEP_MAX` and fills near→far. A yard with sheds off both shoulders was spending that budget on
solids that could never cover a centre-screen model, and crowding out ones that could. So this is the
rare cull that makes the own ship's per-pixel mask *more accurate* rather than merely cheaper.

Off-switch: `RENDER_TUNE.frustum = 0` (and it is in `VIEW_TUNABLE`, since it decides only how much
work to skip). The profiler's per-frame line reports it as `off-canvas`, beside `occluded`.


## One wall, one blit — the day↔night crossfade, baked (as built, 2026-08-21)

The two baked wall variants used to be crossfaded **on the wall**: paint the day texture, then paint
the night one over it at `alpha · NB`. That is the most expensive call in this renderer, run twice
for one surface.

`drawTexQuadP` splits a steeply-angled wall into up to twelve perspective-correct columns of two
triangles each, and every triangle is a `save / clip / transform / drawImage / restore` — so a single
near wall could cost **48 clipped `drawImage`s**, and a night city street from a cab is nothing but
near walls at steep angles. After the lateral cull above it was the largest remaining item in the
frame, and it was paying it twice.

A wall texture is 16×32 texels. `wallTexMixed(biome, NB)` composites the pair **once** into a third
canvas and hands back one image, so the textured-wall blit cost is **exactly halved for every frame
where `night > 0.30`** — dusk, night and dawn. It also brings the textured path into line with the
flat-fill path beside it, which has always used a single pre-mixed colour (`flatWall`).

### It is equal where it matters and *right* where it isn't

Worth the algebra rather than an assertion. Over a background `B`, with day `D` and night `N`:

```
two blits:  αNB·N + (1−αNB)·(αD + (1−α)B)
one blit:   α·(NB·N + (1−NB)·D) + (1−α)B
difference: α · NB · (1−α) · (D − B)
```

At `α = 1` that is **exactly zero** — every opaque building, which is every building except the ones
inside `HAZE_BAND` at the very draw limit, is byte-identical to what shipped.

In the fade band the two differ, and the composite is the **correct** one: the two-blit form
composited the night pass against a wall that was itself already partly transparent, so a ghosting
building was being *under-nighted* by exactly that term.

[scripts/shapes/walltex.mjs](../../scripts/shapes/walltex.mjs) asserts this against an independent
software compositor written from the Porter-Duff definition — it knows nothing about the formula in
the comment, which is the point. It also pins the *direction* of the fade-band delta, so "this is an
improvement" stays a checked claim rather than a remembered one.

### The cache redraws, it does not reallocate

The bake is only cheaper if *once* is true, and there are two ways to get that wrong that nothing
would notice from inside the renderer.

Every building in a frame shares one `night`, so there is only ever **one live NB**. The cache is
keyed on biome and holds a quantised NB step (`WALL_MIX_STEPS`, 64 — matching `WALL_LIT_BUCKETS`,
which quantises the same kind of thing for the same reason; the whole skyline crosses a step at the
same instant and a simultaneous global tone shift is the visible kind, so 1.6% per step puts it under
notice).

⚠ **Not a bucketed key in `_tex`.** That is the obvious way to write it and it is a slow leak:
`WALL_COL` has some 250 palettes, `_tex` never evicts, and 250 × 64 is thousands of canvases that
only show up as a long session going soft.

⚠ **And the canvas is kept and drawn over in place.** A step of NB costs two `drawImage`s into a
16×32 surface and allocates nothing; a whole dusk walks the ramp in 64 of those. The smoke sweeps
three full ramps across ten biomes and asserts the allocation count is **zero**.

Both ends short-circuit to the baked variants themselves, so full day and full night — most of the
clock — composite nothing at all. And the `SHAPE_SINK` / `MASS_OFF` guards both return before the
texture line, so shape capture and the LOD adornment pass never build a composite either.

⚠ `texRes` resizes the baked variants underneath the cache, and assigning `canvas.width` also
**clears** it — so the size check comes first and forces the redraw. Without that a wall goes blank
on the frame somebody drags that slider.


## The column split is not where the money is (measured, 2026-08-21)

Recorded here because it is the obvious next optimisation and it is **worth nothing**, and the next
person to look at this file will reach for it exactly as I did.

`drawTexQuadP` splits a wall into up to twelve perspective-correct columns, and capping that for the
ground camera looks like free money. It is not: a headless tally of the view suite found the depth
ratio between a wall's two vertical edges never exceeds **1.43** across an entire city view, so
`K = clamp(ceil(1.5·ratio), 2, 12)` never rises above **3**.

| K | walls | share |
|---|---|---|
| 1 (the `ratio < 1.15` fast path) | 104 | 33.0% |
| 2 | 150 | 47.6% |
| 3 | 61 | 19.4% |

A cap at 4, 6, 8 or 12 saves **exactly zero triangles**. The twelve-column case needs a wall spanning
0.2 → 1.6 tiles of depth, and a footprint is ~0.88 of a tile wide — so it requires standing inside
the building, which the near-clip trims first.

The same measurement found the error model, worth keeping because it is not obvious. Max screen
displacement of a texture feature for `K` columns at depth ratio `r` on a wall `Wpx` wide:

```
≈ Wpx · (r − 1) / (4K²)     (numerically within ~20% of the true value; it over-estimates)
```

⚠ Which says the split is **under**-resolved on big near walls, not over-resolved: the `ratio < 1.15`
fast path on an 800px wall accepts ~30px of texture warp. That is a quality question, not a
performance one, and nobody has complained — but it is the opposite of the direction anybody
tuning for frame rate would assume.


## One path, filled as many times as the face needs (as built, 2026-08-21)

The same tally answered where the calls actually go, and it is not the blits: **~75% of every
canvas2d call in a frame is path construction** — `beginPath`, `moveTo`, `lineTo`, `closePath` —
against 0.7% for `drawImage`.

A wall was describing the same four points up to **three** times: once for the flat-fill LOD branch,
once for the Gouraud ramp, once for the fog overlay. A canvas keeps its current path across `fill()`,
so those are three fills of one path. `quadPath()` lays it, and the ramp and the fog just fill again.
The roof block had the same shape and got the same treatment.

Byte-identical output — same path, same fills, same order.

⚠ **The order looks odd, and it has to be.** The current path is **not** part of the state
`save`/`restore` carry, and `texTri` opens a path of its own for every clipped column triangle. So on
the textured branch the path must be laid *after* the blit, while on the flat branch the one the base
fill just used is still current and must not be laid again. Get that backwards and `fill()` paints
the last clip triangle, or nothing — with no error, no warning, and evidence only on one branch at
one distance in one weather.

### The gate, and why its first draft was wrong

[scripts/shapes/pathreuse.mjs](../../scripts/shapes/pathreuse.mjs) drives the whole view suite
through a recording context that tracks the current path the way a canvas does, and fails on any
`fill`/`stroke` reaching an empty one. That is the invariant that makes path reuse safe *anywhere*,
not just here.

⚠ **The default scene reaches neither branch**, which is the part worth reading before touching it.
`viewRenderSmoke`'s world is an 8-tile window, so every building is nearer than `FOG_NEAR` and every
wall clears `wallLodPx` — the obvious one-pass version of this gate exercised the textured, unfogged
wall and nothing else, and that is the one branch the change did not touch. It now runs four passes
with the tune pushed to force flat-vs-textured × fogged-vs-not. (`fog` is a strength multiplier on a
squared distance ramp, so cranking it to 20 is how an 8-tile scene fogs at all.)

⚠ And the assertion is a **margin, not a zero** — the first draft asserted fog costs no paths and
failed on correct code. `wallLodPx` flattens *walls*; a roof is textured either way, and
`drawTexQuad` clobbers the path, so a fogged textured roof genuinely has to describe its polygon
again. What is provable is that fog costs *fewer paths than fills*, which under the old code was an
equality by construction.

### How big is it, honestly

Smaller than the 75% headline suggests, and it depends on the scene. The saving lands on walls that
are **far enough to flat-fill and far enough to fog** — which is most of a downtown skyline from a
cab, and *none* of the 8-tile test scene, where it is worth about 50 path constructions per 65
passes. The structural claim (three descriptions become one) is exact; the frame-time claim needs a
browser profile, which this file has always said and still does.

## The Echelon's decks, and standing on one

**She was flat, and that is arithmetic rather than an opinion.** Her deckhouse ran 0.085 to 0.163 in
local z — three tiers totalling 0.078 on a hull 2.08 long, a superstructure with a 27:1
length-to-height ratio. A 60-metre yacht carrying four decks is nearer 5:1, and what that looked
like out of a cockpit was a black blade with a ridge on it: her interior content has a bridge, a
foyer, a suite, a broadcast studio, a stern deck, a helipad, a landing and a sun deck, and the model
showed one and a half of them. `YACHT_TIERS` is the table now, a deck is 0.046 of local z (derived:
a metre is `LEN / 60` of oy, and z is exaggerated by `YACHT_H` against oy), and she tops out at
0.222 for an overall 5.5:1.

⚠ **`YACHT_DECKZ` does not move and must not.** It is the helipad floor, and `YACHT_DECK_Z`,
`yachtPadZ` and cockpit.js's deck-landing capture all key off it — so **the ship grows upward from
the pad**, and every helicopter that has ever landed on her lands in the same place.

⚠ **The overhang is what makes a level readable.** The old shape stepped back in plan and stacked
roof straight onto floor, so from any distance the flanks ran together into one dark wedge. What a
real ship has at every level is a lip: the deck plate stands proud of the house it carries, so there
is a bright horizontal top, a dark fascia under it and a shadow beneath that — a band, at every
deck, from any angle, in any light. Three per ship, nine faces each, plus a handrail per deck off
the same table.

⚠ **The table has three readers**, which is why it is a table: the model draws the houses and the
decks off it, the fittings pass hangs a rail on every deck edge off it, and `yachtScopeMount` puts a
camera on the top one.

### A specular lobe on a flat face is not a highlight

The same trap the GL material pass records one layer up. `drawYacht`'s shading is a polished hull —
a low dark diffuse plus a tight specular and a sky rim **added** on top, so a near-black facet can
flash bright — and `n·h` is constant over a plane, so a deck either flashes in its entirety or not
at all. With the sun high and an eye above her, **every horizontal surface on the ship went to
(175, 182, 192) at once**. At a fly-past that never showed, because the eye is near the deck plane
and the lobe is nowhere near it; from a camera standing on her sun deck it is the whole picture, and
what it looks like is a black yacht with white plastic decks. `matte` on a face keeps a tenth of the
lobe — a deck in the sun has a sheen, it is just not a mirror. The flanks, the transom, the glass
and the domes are untouched, which is the read the mirror-black palette was written for.

### The sun deck

`zone_echelon_sundeck` has said what is up here since it was written: pale teak underfoot, a long
curved run of cushioned loungers, a sunken jacuzzi lit turquoise from below. The model had a flat
dark plate with a mast on it. Now that `telescope` puts a camera **on** this deck, which of them is
true is a question somebody standing there asks immediately.

⚠ **It is always drawn, at every distance.** The obvious shape is a near-LOD and
[scripts/shapes/yacht.mjs](../../scripts/shapes/yacht.mjs) is right to forbid one — it compares the
hull collected from two seats and demands the coordinates be identical, because geometry that is a
function of the camera hands the depth buffer a different ship from every angle. The Echelon is ONE
object in a world of forty thousand faces, so the whole terrace costs about thirty. What **is**
near-only is the fine stroke work (planking, the grab rail round the pool, the stanchions at the
spacing a hand meets them), which is a fitting rather than a hull and is re-collected every frame.

⚠ **Nothing on a deck may overlap anything else in the horizontal.** This renderer sorts faces
far→near and fills them, so a *sunken* pool is painted over by the plate it is sunk into — the first
cut of this deck had a jacuzzi that could not be seen from any angle at all, and a companionway with
the same problem. Punching a real hole means splitting the teak into four panels round it. Both are
**raised** instead: a spa on a tiled surround and a hatch inside a low coaming, which is what a deck
actually has, and the surround itself is a **frame of four quads round a hole** rather than a plate
with the water laid on it — the same rule one step in.

### The near clip was hiding the deck you stand on

`drawYacht`'s canvas-path near plane was 0.12 tiles, nearly a fifth of her whole beam at
`YACHT_SCALE`. Fine for a helicopter looking at her from a pad, and wrong the moment somebody stands
on her: the deck under a vantage is entirely inside it, so what a telescope on her forward rail
showed was the Basin and the ship's own after end with a hole where the terrace should be. It is
0.065 now, and the wall is `cam.proj`'s own `Math.max(0.06, …)` — below that the projection
saturates and stops meaning anything. The *clipping* (rather than dropping) is unchanged; only the
margin moved, and it can only ever add geometry that was being cut.

⚠ **It is a canvas-path number only.** The collecting pass returns before it, so the hull GLASS 2
puts in the depth buffer has never been near-clipped at all — which is why the deck draws correctly
there whatever this is, and why the camera-independence check is unaffected by it.

### The telescope, and where a camera stands on her

`YACHT_SCOPE` is one position with two readers: `drawYacht` bolts the instrument there and
`yachtScopeMount` stands the camera at it, so the thing you look through and the place you look from
cannot drift apart. (What you see once your eye is at it, and why the tube isn't in the way, is
[glass-notes.md](glass-notes.md), "Vantages".) It is `yachtRide`'s own argument — a constant written down twice is a telescope
you use from six feet to the left of it.

⚠ **`bearing` is a world bearing off her bow, not a local vector.** The two readers want it in
opposite units: the model needs a direction in her own frame (where the beam axis is stretched by
`SB` and z by `YACHT_H`), and the camera needs a compass angle. It is authored as the angle a person
would describe — *34° off the port bow* — and converted once, each way, at the two ends. Authored as
a world yaw it would be right on the day it was written and wrong the first time she was sailed
anywhere.

⚠ **The eye height is in her own exaggerated frame** (`YACHT_SCOPE_EYE`, local z above the sun
deck), so a person standing up there is a deck-and-a-bit tall rather than towering over the ship
they are on. It comes to ~0.188 world tiles, between the truck cab's 0.139 and the cockpit's 0.228.

⚠ **And `yachtScopeMount` takes the clock**, so a caller that asks every frame gets a camera that
rides the swell with the deck under it. The alternative — publish what the last draw computed — is
one frame behind by construction, and which frame depends on draw order. The **same** clock:
`paintWindshield` runs on `performance.now()`, and so does the rAF timestamp the view passes in. A
mount sampled off `Date.now()` would leave the camera standing where the deck was at some unrelated
instant of the swell.

## An arm that signs itself

A landmark arm that letters its own name (the Solenne Residences is the example in `glass/models/downtown.js`) keeps the derived kit off its facade through one mechanism doing three things. `bakeSignText` registers the arm as signing itself (`armSignsItself`) during the capture, so `wants('sign')` goes false and no second board is hung. `marqueeStand` solves the stand-off against the building's own captured front plane, so the plate sits on the podium rather than inside it. `reserveSignBand`, called unconditionally (never inside `frontVis`), marks that band of the facade as taken, which stops the kit stringing a cable run across the lettering. The bake has to run even when the name is missing, because a skipped bake during capture leaves `armSignsItself` false.

A residential tower letters its own stone instead of taking a `marqueeBand`: the lightbox `fasciaKind` rolls is a good shop sign but after dark reads as a flat grey slab. The plate is a flat face, never a box (a box wears its palette's window skin over the letters), and its plane is an absolute constant just inside the plot line. A constant is still affine (`[0, 0, c]`), and a plane measured off the footprint can be moved by `segFit` out from under the words.

## Lift is a sort bias the mesh ignores

`emitFlat` records a polygon, its colour and its normal into the per-model mesh and nothing else. `opts.lift` only reorders the 2-D painter's queue and never reaches the GPU. So nested filled polygons all placed at one `FACE_EPS` (the church's two arch orders, the dark reveal, the door leaf and its ironwork) reach the depth buffer exactly coplanar and z-fight: the outer order broke through the door in fan-shaped slivers.

The church arm in `glass/models/downtown.js` derives each layer's stand-off from its lift (`standOff`: half a `FACE_EPS` per lift layer), so the painter's order and the depth order can't disagree. The deepest layer, a strap hinge at 3.5, still reads as ironwork on the door. The stacking is outermost at the back: `arched` fills its shape, so an outer order set proud of the leaf would cover it.

## A chamber behind an opening

No primitive leaves a face out of a solid, so an open belfry can't be built from boxes (a dark box with ribs reads as a chimney). The church's `recess` uses `slideToPlane` instead: a point slid along its own eye ray projects to the same pixel, so the chamber's back wall, jambs, sill and bell are solved each frame at the live eye and drawn as quads lying in the wall's plane, clipped to the aperture with `clipToAperture`. The parallax is real and the depth buffer only ever sees flat quads in a wall.

It has to be a decal, never mesh: the mesh is captured once at a stub camera and shared by every tile, so a captured chamber would be fixed to one eye. During capture `slideToPlane` returns null and nothing draws. The layers are staggered for `emitRecessBay`'s reason (the jambs cover the back wall, nothing covers the bell). The chamber is solved onto the backstop arch's plane, using the backstop's own lift; solved onto the raw tower face it would sit behind the backstop and vanish. Each layer is clipped and drawn on its own, because at a grazing angle the back wall is the first thing to clip away. The flat dark arch is still emitted as the backstop that distant tiles and the 2-D fallback see.

## A one-storey arm spends its height near 1.0 h

`h` in a building arm is the storey stack, so a fraction that looks modest on a two-floor building gives a different building at `flags.floors: 1`. The Codfather's shell was once `0.58 h` with eaves at `0.70 h`, which at one floor put the top of the fascia at 8.4 ft, under the 7.3 ft eye height of a truck cab plus a margin: from the road you looked over the whole shop and saw a name band and a hoarding standing on nothing. The cobbler's ridge at `0.42 h` was 5 ft, and the amusements' lintel at `0.50 h` was a 6 ft opening. Fractions on a one-storey tile belong near 1.0 of `h` (eaves around 9 ft, a ridge around 11). It's the same defect as a `TYPE_FLOORS` row that is too big for its fractions, arrived at from the other end. Counters and other parts set at real heights (the fish slab at 2.4 to 3.6 ft) are fine as they are.
