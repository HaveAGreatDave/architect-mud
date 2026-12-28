# Old Coldwater — the slums in the south-east corner

**Status: BUILT.** The ground, the district, the five buildings and their interiors, the six
GLASS arms, the tent mark and the five map icons all ship, and so does the Overspill (the ground
south of the Pitch, at the end of this doc). What is deliberately absent is listed under *What
this deliberately does not do*.

Coldwater has 119 enterable facades and not one of them is poor. The cheapest bed in the city is
a room at Board Stiff, the cheapest meal is a plate at Loafing Around, and both of them take
credits at a counter from a person standing upright. The city has a casino, a bathhouse, two
banks and a vet. It has nowhere for somebody with nothing.

This builds that, in the one part of the map where it is already true: the angle in the
south-east where the south Curtain meets the east Curtain, which is the oldest ground in
Coldwater and currently 29 tiles of blank grass.

## The rule this follows

**Expansion, not infill.** [coldwater-infill.md](coldwater-infill.md) deliberately stopped at the
edge of the built grid, and named the reason: the strongest remaining candidates want a plot the
city does not have. This is that plot. Unlike the fourteen, it lays new streets, paints a new
district and grows the walkable map, and every one of those is a thing the infill batch refused
to do on purpose.

**The streets come first, because there are none.** `scripts/content/sitecheck.mjs` passes a tile
only when it has a standable road neighbour to hang a door on. Of the 29 tiles in this block,
Kessler Street reaches six and the rest have no frontage at all — so before anything can be
built here, the ground has to be given lanes. They are unpaved: the old town predates the grid
and was never surfaced.

**Old is not the same as ruined, and the district needs both.** Half of what is here is still
standing and still lived in. That is the half that carries the theme.

## The fiction

Coldwater started here. The power plant is the oldest thing in the city that still works, and
this is the oldest thing in the city that people still sleep in: a dozen timber-and-brick houses
put up before anybody drew a grid, on lanes that wander because they were cart tracks first.

Then the Architect dropped the Curtain, and it came down through the middle of it.

The south wall runs along y919 and the east wall runs up x928, and they meet at the corner of
what used to be Ropewalk. The other half of the street is still out there. You can see it from
the dead end: roofs, a chimney, a gable with the render off it, forty feet away and on the wrong
side of a sheet of hard light that has never once flickered. Nobody who lives here talks about
it, and the reason they don't is not grief. It is that it has been eleven years and the view is
just the view now.

That is [story.md](../story.md)'s theme 2 and theme 4 in one image. The oldest houses in
Coldwater are still standing, still occupied, and slowly killing the people who are proud of
living in them. The Curtain is theme 5 standing in somebody's back yard.

**The Pitch is the other half.** Everyone the Curtain cut off, everyone who came through the
South Gate and got no further, and everyone the rents pushed out of Nine Elms lives in canvas on
the flat ground behind the houses. It is not a refugee camp. It has been there long enough to
have lanes, a pecking order, and opinions about newcomers.

**Nobody calls it Old Coldwater except the map.** Locals call it the Shingles, and the joke is
old enough that nobody remembers it is one.

## The ground

29 tiles, x920–927 / y916–918, plus the Kessler tail at x925–927 / y914–915.

| Row | Tiles | What it is |
|---|---|---|
| y916 | 920–927 | **Ropewalk**, the spine. Unpaved. Enters from The Gate Road at 919,916 and off Glacier and Kessler from the north. Dead-ends at the Curtain at 926,916. |
| y917 | 920–927 | The north frontage: five enterable buildings, two ruins, and **Peg Lane** at 922,917 cutting south. |
| y918 | 921–927 | **The Pitch**, the tent ground, reached only through Peg Lane. 927,918 is the Curtain corner. |
| y914–915 | 925–927 | **Rag Row**, where Kessler Street gives out into unmade ground and the camp spills north along the inside of the east wall. |

**One way into the Pitch, on purpose.** Peg Lane is the only link between the frontage and the
tent ground, because a slum with four approaches is a park. It also makes the Pitch a place
where being followed matters.

⚠ **926,917 IS THE STORM DRAIN AND COULD NOT BE BUILT ON.** `zone_under_925_917` exits `up` into
that tile and the tile exits `down` into it, and it is the only seam into the Under anywhere in
the block. The first draft put a ruin there, which would have sealed the drain silently: nothing
in the content pipeline checks that a building is not being dropped on a z-layer seam, and the
only reason it was caught is that the ruin script printed nine sealed neighbour exits where two
ruins can only account for eight. It is **The Sink** now, a dead-end yard with a grating in it,
and the second ruin moved to 926,914 in Rag Row. It has no south exit, so Peg Lane is still the
only way into the Pitch.

⚠ **Mains Squeeze faces WEST, not north.** `place-building.mjs` prefers a neighbour whose terrain
is literally `road`, and 919,917 is The Gate Road while Ropewalk is `dirt_road`. That is the
better frontage anyway and it was left alone: the water seller now faces the traffic walking up
from the South Gate, which is who buys water.

### The buildings

| Tile | Name | `building_type` | Door | Keeper |
|---|---|---|---|---|
| 920,917 | **Mains Squeeze** | `water_seller` | **west** | Bartram Quell |
| 921,917 | *A Collapsed Terrace* | `ruin` | — | — |
| 923,917 | **Bed Rock** | `flophouse` | north | Wilmot Scarrow |
| 924,917 | **No Such Thing** | `soup_kitchen` | north | Hestia Dunmore |
| 925,917 | **A Stitch In Time** | `bonesetter` | north | Merrit Lachance |
| 926,917 | **The Sink** — *not a building* | — | — | — |
| 927,917 | **Still Standing** | `shebeen` | north | Thomasina Tillery |

**Mains Squeeze** sells water, because the Curtain cut the mains along with everything else and
the standpipe has been dry since. A riveted tank on a timber trestle over a one-room hut, with a
queue rail bolted to the front and a chained tin cup nobody has stolen. The silhouette is a tank
on legs, which the city has nowhere else. He is scrupulously fair about the price and will tell
you, unprompted, exactly what it costs him.

**Bed Rock** is the doss house: the oldest building in Coldwater, four storeys of timber frame
with an external stair bolted on and a ridge that has visibly given. Beds by the night. The
name is what the beds feel like and what the building is standing on, and he did not intend
either.

**No Such Thing** feeds people for nothing. A long low hall with a chimney at one end and a
canopy over the queue, and no name anywhere on it, because everybody already knows where it is.
(It had a painted board until the shanty pass; see below.) She has run it for nineteen years and
gets extremely short with anyone who calls it charity.

**A Stitch In Time** sets bones and closes wounds and does not ask where you got them. One room,
a lit window, a bench under a lean-to for the queue. The distinction from Co-Pay & Pray is not
skill, it is paperwork.

**Still Standing** is the shebeen: a plank counter open to the lane under a tarpaulin, with the
still in the back room and no licence anywhere. Both meanings of the name are true and one of
them is getting less true every year.

### What is not a building

**The tents are not buildings**, and that is a structural decision rather than a cosmetic one. A
building tile is removed from the walk graph and enters the CFIT collision sweep, so a tent city
built out of `building_type` would be a tent city you cannot walk into and can crash an aircraft
on. The camp is a `mark` on standable ground, the seam the statue, the South Gate, the road
signs and the depot shed already use ([state.js](../../plugins/flight/state.js), `deriveSurfaceCell`),
so the Pitch renders as canvas from the air and is ordinary walkable dirt on foot.

**The ruins are buildings**, for the mirror-image reason: a collapsed house is exactly the thing
you cannot walk through.

## What has to be built in the renderer

| Piece | Where | Why it is new |
|---|---|---|
| 5 `drawTypeModel` arms | windshield.js | Every one is a silhouette Coldwater has never drawn: a tank on a trestle, a timber frame with an external stair, a long hall with a queue canopy, a lean-to, an open counter under a tarp. |
| A real `ruin` arm | windshield.js | `drawRuin` exists and is two boxes with a Redline glow, reachable only as a biome archetype. It has never drawn a building. |
| A `camp` mark | state.js + windshield.js | Canvas peaks, guy lines, a smoking brazier. Nothing in GLASS is made of fabric. |
| 6 map icons | `client/game/assets/zone-icons/` | One per new `building_type`, registered in `derive.mjs`'s `BUILDING_TYPE_ICON` in the same build as the tile. Never backfilled. |

`shapes:smoke` refuses a building tile whose type has no arm, so the tiles and the arms are one
job and the suite already knows it.

## The district

`content/districts/slum.json` already exists, has **zero tiles**, and is claimed by nothing: the
Under uses neither the id nor the name. It is adopted here rather than adding a twenty-fourth
district. `id` stays `slum`, the display name becomes **Old Coldwater**, and the blurb,
signature, skyline and prefixes are rewritten for an open-air shanty instead of the covered
underside the original lines describe.

⚠ Its `prefixes` must be rewritten to the new street names (`ropewalk`, `peg`, `pitch`, `rag`),
or `districtFor` falls through to whatever the tile is called and the boundary line fires in the
wrong place.

## The second pass: the lanes, the camp and the paint

⚠ **THE LANES WERE `dirt_road` AND THAT DREW A PAVED JUNCTION AT EVERY TILE OF THE SLUM.**
`deriveAutoTile` joins two tiles when BOTH terrains carry `auto_tile`, and that set is exactly
`{road, dirt_road}` — deliberately, so a graded haul road like The Glacis meets a paved street at
a proper junction. Ropewalk is a cart track nobody surveyed. Measured against the real palette
before the fix: Ropewalk drew `road_new` on **five consecutive tiles** and a full `road_nesw`
crossroads at 922,916, with The Gate Road growing an arm east to meet it.

The lanes are `dirt` now and the camp ground is `ash`, both `auto_tile: false`, so no slum tile
draws a connector and the paved neighbours stopped reaching into it (The Gate Road went `road_nes`
→ `road_ns`). **The lane still reads as a lane, by contrast rather than by connector art** —
`#6b5138` worn brown against `#4f4b47` churned grey is a track through a camp. ⚠ Losing
`dirt_road`'s `speed_mult: 2` is correct rather than a cost: the Shingles is mud, and walking it
being slower than walking Kessler Street is the district working.

⚠ **The derive pass's own comment prescribes a different fix and it is out of date.** It says a
terrain that must not fuse with roads "would need a family key in the palette — inventing that
field before a second family exists is how the three drifted terrain tables happened". The field
exists (`auto_tile_family`, carried by the four cliff terrains) and a second family already
exists, so the stated precondition is met — but `deriveAutoTile` compares `auto_tile` and never
reads the family, so a third family is a real engine change plus sixteen new `path_*.svg` pieces.
Not auto-tiling at all is what a cart track wants anyway, and it needed no art and no engine.

### The camp

**It was six identical grey ridge tents and read as a campsite.** Several pitches, in three
shelter kinds — a ridge tent, a flat tarp on four posts with a sag in it, and a lean-to — drawn in
five weathered tarpaulin colours and patched with each other, because every sheet in a shanty has
been mended with whatever the last one was made of. Over them: poles taller than anything under
them, a cable strung between and on past both of them to the tile edge so a row of camp tiles
reads as one line rather than ten pairs of sticks, and a lamp hanging off the cable. A banner on
one tile in three, and drums and crates on the mud.

**Six shelter kinds now, not three.** The bought tents joined the scavenged ones: a pop-up dome, a
bell tent with a short wall and its pole through the crown, and a hoop tunnel. Each is a baked
cloth mesh (`cloth3d.js`) with a canvas-path approximation, and each has its door at +y, the way a
lean-to opens. Near to, every shelter gets its kit: guy lines and pegs, pole tips, door flaps and
half-open doors, tyres holding sheets down, the odd stove pipe, and washing lines strung between
neighbours. All of it turns with the shelter on the GPU path. The camp clips its own polygons at
the eye plane (`campClip`), because `emitDecoFill` drops any polygon with a corner near the eye,
and a tent you walked past used to vanish whole.

⚠ **A LIT TENT IS A WARM TARP, NEVER A GLOW BESIDE A TENT.** A lamp under canvas lights the
canvas, from the inside, so it is a term on the surface colour rather than a sprite. Two reasons
it cannot be a sprite: `emitDecoFill` quads are depth-TESTED, so a glow at the tent's own centre
is hidden by the tent's own sheet (measured — it came out as a few pixels leaking round the edge),
and a pool on the ground beside a dark wedge reads as a lamp somebody left outside. The night
factor is lifted rather than cancelled, so a lit tent is still a night-time tent. What remains as
a sprite is the spill at the gable mouth, which is the only part of a tent a lamp can get out of.

⚠ **The first cut of the night camp was measured as unreadable and the numbers are worth keeping:**
the hanging lamp at `k: 5, alpha 0.26` and the brazier at `k: 9, alpha 0.30` produced a black band
with two orange dots in it. The lamps are 9/0.42 and 11/0.48 now, and the pole height varies per
tile so a row of camp tiles is a sawtooth rather than a fence rail.

**The props, 2026-09-29.** The clutter was three flat dark cards. It's now crates (some stacked), spare drums with lids, and bundles, plus two to four beds a tile: a stained mattress on the mud or on a pallet, or cardboard and a blanket, each with a rolled coat for a pillow. Every drum is textured: a faded paint band on most, rust that varies stave to stave, two hoops and a damp foot. All of it is near tier only (`campBox`, `drawCampDrum`, `drawCampBed`).

**The camp on the east wall.** 928,917 and 928,918 are Curtain tiles with the camp on them (the wall's inside angle was at 928,919 until 2026-11-04, when it moved out to 928,923; The Corner and The Pitch kept their names and say so), and the tents are folded onto the inland side. That fold used to find "inland" by looking for off-map air, and once the Scarletwastes put land east of x928 it found none, so the tents stood through the wall. The server now sends `ci`, the inward side read from the wall's blocked connections (`curtainInward`), on every Curtain tile. The people who live on the camp (Bexley Ortolan, Ruel Gattis, Jubal Ferrant) read it too, so the street-actor pass keeps them on the inland side; before that, about half of them were drawn out in the wastes.

### The paint

Superseded by the shanty pass, below. The kit's paint was a density knob (`TAG_DENSE`) over the
six slum trades, and every piece it placed was a word, so it was replaced by a `paint` decline and
wordless scrawls drawn by the arms. The camp's hand-painted slogans went at the same time.

## Shipping it

Content and the renderer both reach prod through an ordinary push ([content-pipeline.md](../content-pipeline.md)).

⚠ **One manual step afterwards, exactly as the infill batch needed:** `light_on` is an
export-excluded runtime column, so an additive deploy lands every new fixture OFF. After the
deploy run

```bash
node --env-file=.env.prod scripts/content/seed-runtime.mjs
```

once, or all sixteen new interior rooms (eleven habitable plus five utility) are scored as **open air**: lit by the sun and pitch
black at night.

## What this deliberately does not do

**No new mechanics.** The flophouse rents beds through the housing system that already ships, the
soup kitchen serves through cooking, the water seller fills through `fillable`, the bonesetter is
a `repairman`-shaped NPC against the existing injury and durability systems, and the shebeen
pours through mixology. Nothing here adds a verb.

**No gang, no quest line, no faction.** Old Coldwater is a place before it is a plot. What it is
worth is decided by standing in it.

**Nothing on the far side of the Curtain.** The cut half of Ropewalk is a view and stays a view.
Making it reachable is a different and much larger change to what the Curtain means.

---

## The gaslight pass (2026-09-21)

The quarter shipped with eleven interior rooms, eleven working overhead lights and a junction
box per building, all of it functioning perfectly. That is the one thing this district should
not be. `scripts/content/old-coldwater-gaslight.mjs` is the fix: **the shops are a roof and a
counter better off than the tents forty feet away, and not more than that.**

**The supply is fine and the boxes are not.** All five junction boxes carry `flags.faulted`
(new — see [flags-keys.md](../flags-keys.md#generatorsflags)), so every room in Old Coldwater
is unpowered with its light fittings still screwed to the joists. ⚠ **The fault is on the
building's side of the meter and must stay there.** Cutting these buildings off their city
plant would express "the grid does not reach this district", which is a far larger claim than
"nobody has answered the call-out", and it is not what is happening: the plant is carrying a
fifth of its capacity and the feed reaches the wall.

**Eleven gas lanterns**, at `light_type: 'gas'` — the new off-grid class documented in
[architecture.md](../architecture.md). A lit off-grid fixture raises `has_emergency_lighting`,
so every room reads at `EMERGENCY_LIGHT_LEVEL`: dim, and not dark, which is the register of
the whole place. ⚠ **The dead overheads all stay.** Nothing here has been taken out; it has
just stopped, and a fitting with a bulb in it that nobody alive in the building has switched
on says that better than an empty ceiling.

⚠ **The lantern list is checked against the rooms, not counted.** The script derives the set of
interior rooms from the five buildings and refuses to run if any of them is missing a light.
The first draft missed The Front Desk, which would have shipped as one pitch-black room you
could only find by walking into it.

**Camping stoves and butane.** Four stoves where people actually live — the flophouse dorm
(one per bunk that can afford one; the house stove is for heat, these are for eating) and three
camp pitches — plus `item_butane_canister`, which turns up part-used in `scav_consumer_trash`
and `scav_roadside_junk`, because that is where everybody in the quarter gets theirs.

**How the quarter earns**, in three sentences across Peg Lane's mouth, the East Wall and
Ropewalk: begging at the Gate Road and in the soup-kitchen queue, and going out through the
Gate after something with a bounty on its parts. ⚠ **Written without a verdict.**
[lore-wildblood.md](../lore-wildblood.md) is explicit that the Watch calls it cannibalism, the
Wildblood call it inheritance, and the game takes no side. These are people who need the money
or the meat; no line here is admiring or disgusted, and `item_raw_meat` and `item_mutant_gland`
already existed, so the two halves of "for meat or a profit" needed no new content at all.

**Still deliberately absent:** no verb, no quest and no repair path for the boxes. Somebody
fixing Old Coldwater's wiring is a thing the district should have to be *given*, not something
a player can buy their way out of on the second visit.

---

## The dereliction pass (2026-09-22)

The quarter had the right parts and read too tidy from a cab: one ruin silhouette, a fixed five
pitches on every camp tile, and three slogans across the whole district. Four changes, no new
mechanics and no new content types.

**The ruin is a house with half of it gone.** The old arm was a front wall, a knee-high remnant, a
stack and a rubble wall — a low broken rectangle with one finger out of it, which reads as an
*unfinished shed* as readily as a collapse. What was missing is that a terrace does not come down
level. It is two halves now: one still standing under its own roof, one no higher than the first
floor with no lid at all, and ⚠ **that single roof-flag asymmetry is the whole read** — a ruin with
no lid anywhere is a compound and a ruin with a lid everywhere is a shed. On top of the open half,
three **teeth** at three heights turn a level top edge into a break line; across it, six **joists**
say this was a house rather than a yard. Openings on the standing half are **boarded** — a pale
timber panel with two planks nailed across it at an angle nobody measured — with one left as a
black void, because the tile wants both: the first is a house somebody still owns and the second is
a hole in a wall.

**The paint is applied in the arm and not left to the derived kit.** The kit needs a bare run at
its paint band, and this frontage is two short boxes with openings in them rather than the long
clear flank `bareRuns` searches for. The five pieces were throw-ups when this pass shipped; the
shanty pass took the words out of them.

**More tents, and a density that varies.** The pitch count was five on every tile, and one density
over ten tiles reads as a layout — a campsite with numbered pitches rather than ground people keep
arriving on. It is six to eleven rolled per tile, which puts a crowded tile beside a thin one and is
what makes the thin one read as thin. ⚠ **Near tier gets the whole roll and the cheap tier is capped
at seven**: past that the shelters are a few pixels each and overlap into one dark mass, so the extra
ones cost a draw and subtract from the read. The cap is on the DRAWN count and never on the roll, so
a tile holds the same pitches at both tiers and simply stops early. Clutter is rolled the same way.

**Three more camp tiles, two of which the prose had already put tents on.** 925,915 (Rag Row) opens
*"A row of pitches down one side"* and 928,917 (The East Wall) says *"Tents are pitched hard against
it the whole length of the corner"* — and neither carried `flags.camp`, so both described a camp the
cockpit could not see. 928,918 (The Corner) joins them. ⚠ **928,916 deliberately does not**: the Cut
is the one tile whose whole job is the view through the Curtain, and this doc's own rule is that the
far side stays a view.

**The camp wrote on itself, in three registers**: eighteen slogans addressed at the city, at the
lane, and at one person who may not be coming. They never drew in the game (the camp's near tier
never ran; see the shanty pass) and were taken out rather than switched on.

---

## The shanty pass (2026-09-28)

The brief: the Shingles should read as a shanty town from the lane and from the air. Nothing
carries a sign with words on it, every building is short of a piece, and tarps cover what came off.
The renderer is the only thing that changed. Content, rooms and mechanics are as they were.

### No words anywhere

The arms had one sign left (the canteen's painted board), and the derived kit was hanging more on
five of the six: a board over the door, a corner blade, a trade roundel, a rooftop hoarding (A
Stitch In Time wore its own name on a lit panel), a gable ad, and graffiti. Graffiti here is words
too: `bakeTagText` letters a throw-up and lights it after dark, and on a slum wall that reads as a
shop sign.

- The canteen board is gone.
- All six trades are in `UNSIGNED_TRADE` and `NO_AD_TRADE`, and decline the kit sections that
  assume money through one list, `SLUM_DECLINE` in derived-kit.js: `sign`, `signRoof`, `neon`,
  `ground`, `roof`, `stair`, `cope`, `wall` and `paint`.
- `paint` is a section only this list names: it gates the kit's graffiti pass. (It named
  `pier` too, the rear and flank pilaster ranks, until the kit stopped drawing them.)
  `TAG_DENSE` and `TAG_EASE` are deleted: nothing else read them.
- The arms draw their own paint with `slumScrawl`: zigzag passes and drips in the kit's spray
  colours, with no letters. The ruin's five throw-ups became five scrawls.
- The camp's slogans are gone (see the camp tier below).
- **Exception (2026-09-29): graffiti on the camp's tarps.** Graffiti isn't signage, and the Pitch
  should carry more of it than anywhere. On GLASS 2 about half the shelters wear an anti-Architect
  slogan or the struck-through eye (`CLOTH_SLOGANS`, `clothAtlas` in windshield.js). It's dye in
  the cloth: `gl/cloth.js` lights it with the tarp and never on its own, so after dark it can't read
  as a lit shop sign, which is what the rule was for. The canvas path stays bare.
- **And on the buildings.** `slumScrawl` writes the same slogans on about two walls in three where
  the decal path draws (`slumSlogan`), in a marker, stencil or throw-up hand, on a baked page that's
  darkened with the wall after dark. The zigzags are kept on the rest and on GLASS 1. Boards, blades
  and neon are still out (`SLUM_DECLINE`).

### A piece missing from each

| Building | What came off | What covers it |
|---|---|---|
| A Collapsed Terrace, The Burnt House | already half down | a tarp off the party wall over the open half, falling down the outer wall; a stovepipe through it; a sheet of tin leaned on the front; the back dressed too |
| Mains Squeeze | the hut's roof rotted under the sweating tank; a flank kicked in | a tarp on the roof tied to the legs; two tin sheets on the flank; a tarp over the queue on two sticks; rust weeping down the tank |
| Bed Rock | the top storey's corner, with its share of the roof; the third stair landing | a tarp from the standing wall to the teeth; the chimney breast stands alone in the gap; boarded, dead and lit windows; a tarp for a door |
| No Such Thing | the back third of the tin roof round the stack; half the queue canopy | a tarp over the kitchen with a hole left round the flue; a tarp on the canopy's east half; a boarded window, a breach and a tarp over a hole in one flank |
| A Stitch In Time | the roof's back corner | a tarp over the gap, the lean-to re-covered in a tarp, a taped pane |
| Still Standing | the back room's corner round the still | a tarp over the corner, the front canvas redone as a draped sheet with a torn hem, one side screened with a second sheet |

⚠ **Mass never depends on the camera or the tier.** The mesh is captured once and shared by every
tile, so a box drawn only when you can see it is a box missing for someone else. Everything painted
on (sheets, holes, openings, scrawls, ropes) is gated on the face being visible or on near tier.

⚠ **The ruins have no entrance**, so their dressed face is `faceVec`'s default (south, onto the
Pitch) and the lane sees their back. Giving them `flags.entrance` would make each one a door the map
audit then looks for, so the arm dresses the back as well.

### The helpers

Beside `drawTentCamp`, so the sheets on the buildings match the tents: `slumSheet`, `slumDrape` (two
quads meeting at a sagging fold), `slumCurtain` (a sheet hung in strips with a ragged hem),
`slumHole`, `slumOpening`, `slumScrawl`, `slumRope` and `slumFaceVis`. All of it is decals, depth
tested, authored a few `FACE_EPS` proud of what it lies on.

⚠ **The pull is a tie-breaker and a small one** (`SLUM_PULL`, a tenth of `DECO_PULL`). At 0.02 a
curtain's hem was dragged out past a jetty corner and a rope's end out of the trestle leg it was
tied to, and `glself` counted both.

### Weathered canvas

Near to, every tent and tarp wears a baked 32 px page instead of a flat fill (`clothTex`): grain and
a faint weave, a sun-bleached head, dirt rising from the foot to a ragged line, two stain rings with
runs under them, a crease, and mildew in the lower half. Tin gets ribs and rust instead.
`emitDecoFill` takes the page as an optional `skin`; the 2-D fallback paints the flat colour.

- **One page per colour.** The page is keyed on the colour the flat fill would have been, and the
  stain layout is picked off a hash of that colour, so near-tier cloth mints the pages the solid
  fills already did and no more. `slumTone` quantises the shade and the night for the same reason:
  a continuous night re-minted the whole camp every frame through dusk.
- **The foot is v = 1.** A decal's corners are its UVs, so `clothOrder` hands a sheet over high edge
  first, and a gable as its apex twice.
- **A grime overlay was the first idea and cannot work.** Decals write no depth to each other and
  draw in the order their keys were first seen, so an overlay batched before its sheet is simply
  covered by it.

### Camp sites, drums and cloth (as built, 2026-09-29)

- A camp tile picks one of four layouts off its seed (`CAMP_LAYOUTS`): `cluster` (the old scatter),
  `ring` (shelters turned to one fire), `lane` (two rows facing across a path, drums down it) and
  `wall` (lean-tos backed onto the north edge, a row of tents in front).
- Every tile has one or two oil drums (`drawOilDrum`): rusted by day, a grate on one in two for
  cooking, burning after dark with flames and a pool of light. It replaces the one-tile-in-three brazier.
- On GLASS 2 the shelters are instanced cloth with a baked flutter (`gl/cloth.js`, `cloth3d.js`), in
  twelve drab tarp colours jittered per pitch. They're lit like the walls (key, sky, shadow) and,
  after dark, by the drums and the cable lamp near them, falling off over most of a tile.
  `RENDER_TUNE.glCloth` 0 puts them back on the decal path.

### The camp's near tier had never run

The camp mark is drawn from the sweep with whatever `ADORN_TIER` the last building's `finally` left,
which is always RICH. So patches, guy lines, clutter, the lamp bodies and the slogans had never
drawn in the game. It now picks its tier off the same radial ladder the buildings use
(`TUNE.detailNear`). Switching the tier on would have put the slogans on the tarps for the first
time, as words, so they came out instead.


---

## The Overspill (2026-11-09)

When the south wall moved from y919 to y923 (`curtain-square.mjs`, 2026-11-04), the Shingles got
32 tiles of meadow behind the Pitch. The camp spread onto it within the week. The fiction: the
ground was outside the wall for years, the old houses on it stood empty and fell in, and the people
moving onto it are building shacks out of what came off them. Built by
`scripts/content/old-coldwater-overspill.mjs`, which is idempotent.

| Row | Tiles | What it is |
|---|---|---|
| y919 | 920–927 | **The Overspill**, camp on the old line of the wall. A strip of dead grass marks where it stood. |
| y920 | 920–927 | **Tenter Lane**, the old town's south lane, `dirt`, `street_life`, an artery. Dead-ends at the east wall. |
| y921 | 920–927 | The south frontage: five shacks, two ruins, **the Swap** (the market yard, 921) and **the Snicket** (the lane through to Wallside, 925). |
| y922 | 920–927 | **Wallside**, camp under the south wall, with **the Drum** (the fire, 922). 919 is the Tin Hut. |
| y923 | 920–927 | **Under the Wall**: Curtain tiles, camp on their inland side, except 919 at the meadow end. |
| x928 | y919–923 | **The East Wall** continues south with camp; 928,923 is **The Far Corner**, the new inside angle. |

The Pitch's south edge now opens onto the Overspill, so Peg Lane is no longer the only way into
the camp. That was true from the day the wall moved; this pass only gave the ground a name.

### The buildings

| Tile | Name | `building_type` | Variant |
|---|---|---|---|
| 920,921 | **The Bus** | `shack` | `bus`: a single-decker on bricks, a tarp over the roof, a stovepipe out of a window |
| 921,921 | **The Gable End** | `ruin` | the terrace |
| 923,921 | **The Stack** | `shack` | `stack`: three shacks high (`flags.floors: 3`), the top one overhanging the lane, a ladder, a rope to the school |
| 924,921 | **The Old School** | `ruin` | the terrace with a bell frame (`bell`) |
| 925,921 | **The Pallet House** | `shack` | `pallet`: pallet slats, a tarp roof under tyres, a car door for a window |
| 927,921 | **The Box** | `shack` | `box`: a container with a door cut in it and a tarp porch |
| 920,922 | **The Tin Hut** | `shack` | `tin`: corrugated tin, a pent roof under tyres and a slab, a stovepipe with a can on it |

⚠ **A shack is a ruin for every purpose but its shape.** `is_building`, no `facade`, no
`entrance`, no interior, no keeper and no map icon (`buildingIconSvg` is gated on `facade`). It's
somebody's house and nobody is asking you in. Its front is `faceVec`'s default (south), so Tenter
Lane sees its back, and the arm puts the door, the porch and the ladder there.

⚠ **The variant is the name's, never the seed's.** `shack` is one arm in old-coldwater.js and the
variant is authored on each named row in model-registry.js (`shack: 'bus'`), as the numbered units
author `unit`. Mass may not depend on the seed (`shapeIsSeedVariant`); each named row is its own
model key, so each captures its own shape. The `type:shack` row (a tin hut) is the fallback.
`noKit`, and `shack` is in `SLUM_DECLINE`, `UNSIGNED_TRADE` and `NO_AD_TRADE`. `TYPE_FLOORS.shack`
is 2, which makes a hut about one storey.

⚠ **Before building on the plot it was checked for the drain's trap**: nothing under it exits `up`,
no NPC, spawn or quest named any of its tiles, and with the shacks in, Wallside is still reached by
the Swap, the Snicket, the meadow at x919 and the wall row, so none of them is a cut vertex.
`mint-connections.mjs --write` sealed the 24 edges round them.

### The people

Eighteen, all `npc_overspill_*`, on the Pitch's graph: home in the small hours, the Drum after
dark, and the day spent at home, on a walk round the lanes, or at work. Each has clothing layers,
chitchat, home activities and fire emotes; most have a banter thread with their housemate, and
five have a short dialogue.

- **Households**: the Prentices in the Bus (she drove the 14), the Pocklingtons and their lodger
  in the Stack, Gideon Kesterton and Hettie Nwosu in the Pallet House (he builds shacks for food,
  she hands out what medicine she has), Jinny Rennard and Ned Sallow in the Box, and Petronella
  Swales in the Tin Hut, who lived out in the waste the whole time and had the wall move to her.
- **The Swap**: three stallholders from seven to seven: Bettany Coyle (second-hand clothes), Caradoc
  Umber (batteries, tape, gas, torches) and Ama Boateng (broth and bread). Every item is an
  existing row and the script refuses a missing one.
- **The Drum**: Lyle Hebden cuts hair there by day, Dorrie Quarrie plays the fiddle there by night.
- **About**: Merle Moberly runs messages, Tariq Darrow arrived this morning and wants a pitch, and
  Eamon Craddock strips the old houses on Tenter Lane and sells what he pulls out.

- **Out of work**: six more, `npc_type` `unemployed` on the default graph, hanging about the Snicket,
  the Sink, Under the Wall, Wallside, Rag Row and the Drum (`flags.haunt_zones`): Fergal and Noreen
  Coppard in a tent on Wallside, Clem Varley and Joss Pettigrew under the wall, and Sol Haddow and
  Bryony Thrower in the Far Corner. On the street they lean on walls smoking and lie about on the
  ground (`flags.loafs`, glass/street-life.js).

Every new tile carries three ambient lines from its kind (lane, camp, market, drum, wall).

**Still deliberately absent:** no verb, no interior and no quest. The Old School is the obvious
place for one (Dupree Onwuachi taught school in Coldwater), and it's left for whoever wants it.

## Life in the camps (built 2026-12-12)

**Fewer, bigger tents.** A camp tile has four to seven shelters, a third larger than before
(`CAMP_SCALE`), where it had nine to sixteen small ones. Near to, each gets a porch
(`campPorch` in windshield.js): an awning on two poles over the mouth on most, a pallet for a
doorstep, a crate to sit on, and a stove pipe through some ridges, lit at night when the tent is.
`campReach` counts the porch, so the Curtain fold still keeps it out of the field.

**Nobody walks through a tent.** Drawing a camp writes where its shelters, porches and drums
stand (`CAMP_FOOT`, by tile seed), and every street actor on a camp tile, NPC or enemy, is pushed
out of them each frame (`campClear`). Players aren't pushed: they're where the server has them.

**What the jobless do there.** Somebody who hangs about (street-actors.js `loafs`) on a camp
tile or the slum's own dirt has four more plans in glass/street-life.js: standing round a fire
drum warming their hands (`slumWarm`), down on one knee asking (`slumBeg`), their habit's tell,
and the shakes (`slumShiver`). The clips are in actor3d.js `CLIPS`.

**Habits.** About two in three of the slum's jobless have one, by id (client/shared/slum-life.js,
`flags.habit` on the NPC to set it or `'none'`): drink (`slumSwig`, a bottle), opiates (`slumNod`,
folding forward and jerking up), stimulants (`slumItch`, scratching and looking round) or sick
(`slumShiver`). The server sends it on the street feed's `l` (1 hangs about, 2 and up with a
habit), so what GLASS shows and what they say are one habit.

**What they say.** In a slum zone (`flags.district` `slum`, or a camp) a loafer's off-duty
chitchat comes from server/engine/slum-talk.js instead of their personality's pool: about seventy
general lines, day and night pools, twelve lines for each habit weighted to a third of the draw,
and two made-up lines in every draw (a want, what's in the way, a shrug), so the bag never runs dry.

## The ground and the clutter (built 2026-12-26)

**The paving gives out into the mud.** The dirt streets are the same mud as the ground beside
them, with ruts, puddles, stones and weeds. Paving that meets it is cracked into slabs, and the
nearer the mud the fewer are left; the lanes and walkways coming in from Coldwater sink, tilt and
break up at their ends, with mud carried back up the wheel tracks.

**What lies about is built from its parts**: slatted crates with something in them, pallets, dented
drums, tyres, beds, trolleys, blocks, bundles, scrap and weeds, on the dirt streets, in the camps and
down the alleys. A camp's hearth is a drum with holes knocked round its foot, and they glow at night.
A tent's awning sags, and its canvas has seams, creases and a dirty hem. None of it carries words.

How both work, and the traps, are in [glass-notes.md](../reference/glass-notes.md#where-the-slums-paving-gives-out-render_tuneslumground).
