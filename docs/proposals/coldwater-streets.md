# Coldwater Streets

**Status: phases 1 to 3 built and on (`RENDER_TUNE.streetKit`);
phase 5 and part of phase 4 built behind `STREET_SYSTEMS` (off); cameras and the drone are still to build.** The brief is a Claude Doc, [Coldwater Streets: Build Brief](https://claude.ai/artifact/SFfx5RrSMryJPwM25HmDBB),
with the [3D preview](https://claude.ai/artifact/Ec21rXU2QigfBvrkXZKUd1) as the visual reference. This
file records what's built and the decisions taken on 2026-11-03.

## What it is

One street design for Coldwater, built from a kit: a 4 m licensed lane between two 5.6 m
walkways raised 0.18 m, with a metered strip down each walkway, bollards, a crossing, a public
footbridge, planters and vents. Five condition levels step down from the core to the
dirt of Old Coldwater, and four bridges stack over the street by class.

| Phase | Contains | State |
|---|---|---|
| 1 | The kit at the core level, and the people walking round it | Built |
| 2 | Footbridge 7 m | Built |
| 2 | Service bridge 9 and 16 m, skybridge 12.5 m, executive bridge 24 m | Built |
| 3 | The comic-ink pass and the other four condition levels | Built |
| 3 | Surfaces up close: tar, steel, plate and concrete ([notes](../reference/glass-notes.md#the-street-kit-up-close)) | Built |
| 4 | Metered strips, passing vehicles | Built, switch off |
| 4 | Paid crossings and the licensed lane | Dropped: scenery only |
| 4 | Cameras and the drone feeding the wanted system | Design |
| 5 | Room text in each zone's voice | Built, switch off |
| - | The street two tiles wide | Built; Sorrel Way from 900 to 909 |

## Decisions (David, 2026-11-03)

- **Condition falls from west to east across the city** (David, 2026-11-04, replacing the brief's
  per-district table). `regions.street_gradient` gives the region's west and east columns and its south
  edge, and the columns between split into bands a fifth wide: 886-894 core, 895-902 middle ring, 903-910
  worn, 911-926 unmaintained. A road past `south` has left the city and takes no kit, which keeps it off
  the highway beyond the South Gate.
- **The dirt is the south-east corner only** (David, 2026-11-04). It goes by district, not by column: a
  road in one of the gradient's `dirt_districts` is dirt, and Coldwater's list is `slum`. The east side
  north of Old Coldwater stays unmaintained, however far east it runs.
- **The streets along the slum are dirt too** (David, 2026-11-05). `flags.street_dirt` puts a road on the
  dirt level whatever its column or district says. Glacier and Kessler Street carry it from 919 to 923 on
  row 915, then 924,914 and 924 to 926 on row 913, where they run beside the run-down buildings. The Gate
  Road and the junctions at 919,915 and 924,913 stay paved, so the way to the South Gate isn't broken up.
- **Every paved street is grey** (David, 2026-11-05). Unmaintained keeps its damage but is dull grey steel,
  not rust, so the east side reads as the same chrome street gone to seed. Brown is the dirt's, and the
  street-kit gate fails a brown walkway, kerb or lane on any paved level.
- **The Clone Facility's frontage stays in view** (David, 2026-11-05). `flags.no_footbridge` on a road tile
  refuses the block's footbridge, and the block goes without one. Ironside Street's 920,902 and 920,903
  carry it, in front of Second Helpings and the facility; the crossing on 920,902 stays.
  920,908 carries it too, in front of the Meridian's door, and so does Sorrel Way's 893,921, beside the
  foot of Grandstand Walk, so the Coliseum's main gate stays in view from the street (David, 2026-11-09).
  Glacier Street's 918,915 carries it, in front of Jolene's (David, 2026-11-16).
- **No ride signs** (David, 2026-11-05). The ₵1 A RIDE lettering over the belts is gone at every level.
  The gate posts and comb plates stay, and `belt` still charges ₵1 if `STREET_SYSTEMS` goes on.
- **Prices are whole credits.** ₵1 a strip ride. Never "CR".
- **The dirt corner is free.** Old Coldwater carries no words, so there's nowhere to post a price.
- **No kiosk.** You come back at the clone vats, as now. David took the respawn kiosk out on 2026-11-04.
- **The lane is licensed, not closed.** Trucks already drive the city. A rig bought at the depot
  comes with its licence; somebody on foot standing in the lane is billed.
- **A block is the tiles between two junctions**, not a fixed 100 m.
- **Chrome only in the core and the middle ring.** The Long Watch rule keeps it off their streets;
  from Worn down the same kit is steel plate and concrete.
- **Built on the road data that exists**, beside what ships, behind a flag until David approves the look.
- **The street is infrastructure, not clutter** (David, same day). Everything along it stands below a
  cab's eye or out at the frontage, the small parts are drawn near to only, and over the lane there is
  the crossing's arm and the footbridge and nothing else. The brief's other three bridges are read as
  part of that exception, being phase 2 of the same brief. Its overhead cables aren't, so they stay out.

## As built

**The parts** are in [glass/street-kit.js](../../client/game/js/panels/glass/street-kit.js), with no
renderer imports, as the Media Lot's are. `drawStreetKitPass` in windshield.js finds the tiles and
hands each one a face, light and lettering sink. On GL the faces go over unshaded with a normal and a
material, so it needs `marksGPU`. GLASS 1 draws no kit.

**A tile is built once.** The static pass takes no camera and reads no clock, so it runs once per tile
and tier, in the map window's frame, into a set (`KIT_SETS` in windshield.js). Its faces are retained on
the GPU through `BAY_SINK.sets`, whole arrays that never go through the list, and the prop and lamp
shadows read them there. Its ink is kept as strokes, and its lettering as decals once a sign has been in
front of the eye. The dynamic pass runs only where `kitMoves` says something moves: every frame near to,
from a pool, and past that on a 100 ms beat. A tile in the haze band streams pooled copies at its alpha
(`BAY_SINK.fades`). Three tiles out of view are built each frame, so turning round doesn't build a hundred
at once.

⚠ **It doesn't go through `markKept`.** The probes never ran within reach of the eye, so the near tier
drew live every frame: 30 tiles and 45 MB of garbage a frame. `armKeep` 0 still draws the old way, which
is what `perf/armkeep-check.mjs` compares a set against. ⚠ A set may carry no film and no metal.
A stroke that crosses the eye plane goes back through `emitWire` for the frame, because on a street
there's always one.

**Which tiles.** A road tile in a region with a gradient: the server ships its level as `sc` on the
surface cell (`deriveSurfaceCell` in plugins/flight/state.js), and a region without one has no kit.
Curved, marked and building tiles take no kit, and neither does a road three or more tiles wide. A dust
road takes it only at the dirt level. That's 285 tiles: 70 core, 67 middle, 61 worn and 87 unmaintained.

⚠ **Nothing in Old Coldwater is a road.** Its lanes are `dirt` terrain and `sc` is only set on a road, so
the dirt level's nine tiles are the `street_dirt` streets along its edge. The lanes inside already look
the way the ladder asks.

**Where a block's parts stand** is `kitPlace`, worked out once per cell and read by both the paint and
the people: a toll gate at each end, the crossing on the middle tile, the footbridge on the last
tile of a block of two or more (6.5 m short of the junction), unless that tile is `nfb`
(`flags.no_footbridge`). A tile flagged `footbridge` takes the bridge in place of the last tile. A block is paved or dirt, never both, so a run stops at the
line between them, and the dirt has no crossing or footbridge. **What repeats** (bollards every 2.5 m, planters every 15 m,
vents every 17 m, guide dashes every 4.7 m, service pips every 5 m) is spaced from the tile's world
coordinate along the street, so a run carries on across tiles and doesn't move when the window
recentres.

**The ground underneath.** Where the kit draws, `drawGroundSurfaces` lays no pavement, kerb, lane
paint or crossing of its own (`streetKitShown`). The old pavement stands at `kerbHeight` (0.5 m),
above the kit's 0.18 m walkway, and covered half of it; the old centreline showed through the kit's
lane. A straight tile is still marked in `RAISED_WALK`.

⚠ **The kit draws at every height.** `streetKitShown` doesn't look at altitude, so the kit can't sit under
`STREET_FIGURE_MAX_H` with the people: gated, a flight above about 67 m saw bare black roads and no
bridges. `__glStreetKit({ height, cz })` paints the view from the air.

### The parts

| Part | What it is |
|---|---|
| Walkway | A dark slab with chrome panels on it, a cool band and a bright glint across each, in metal, and a lit cyan seam every third row; one panel in sixteen is a duller inspection hatch with four bolts and a cyan pip |
| Kerb | A steel cap along the lane edge with a cyan light set into the face the lane sees, and a drain slot with grate bars in the lane at its foot |
| Lane | Matte near-black, a cyan guide dash down the middle and an edge line inside each drain. ⚠ It stands 0.07 m up, above `ROAD_EPS`: at 0.03 m it sat under the road it covers |
| Metered strip | A belt in a steel housing with amber lights along it, chevrons the way it runs. The belt on your right carries you forward. Near to the chevrons move, at 1.4 m/s in the core and 0.45 in the middle ring |
| Toll gate | Two posts with amber caps either side of each strip, a hazard comb plate across the belt |
| Bollard | Solid to anybody on foot and to a rig that mounts the walkway (`kitFoot` `bollard`); one knocked flat is stepped over. Octagonal, 0.95 m, on a base plate, a cyan ring near the top and a red sensor eye on the lane side; a gap of at least 5 m at the crossing |
| Planter | A steel box on a plinth with a lit rim, a trunk and a low-poly crown, and a bench along its strip side |
| Vent, service channel | A grate in the walkway, one in two of them steaming; dark lids along the frontage edge with a cyan status pip every 5 m |
| Crossing | An amber zebra, studded tactile pads where it meets each kerb, a pole each side with an arm over the lane, a blinking amber head, and no fee sign |
| Footbridge | An open steel lift tower at the frontage edge of each walkway, glazed only at the back, walled to rail height on its sides, a door with a lintel, threshold and canopy on the lane side (both sides on a seam), an open-fronted car with a handrail, and a call button by each door at the foot and on the deck; a deck 7.0 m clear of the lane, glass rails, an arched truss over each edge, a cyan line underneath, a camera hung off each side clear of the lane |
| Corner | A 1.0 m guard rail along each kerb for 4 m out of a junction, with a cyan line along the top |

⚠ **The lift towers are open frames on purpose.** The faces are opaque, so a tower glazed all round
drew as a grey box that hid its own car and anybody riding it.

**Three tiers by distance** (`near` under 6 tiles, the middle under 14, `far` beyond), in the kept key.
A straight tile is about 1,250 faces near, 440 in the middle and 180 far; a footbridge tile 1,700, 760
and 510; an upper bridge tile 1,500 to 1,600, 470 to 660 and 200 to 270. The damage takes faces away
rather than adding them: an Unmaintained tile is 1,075, 390 and 130. Far off only the walkways, kerbs,
lane paint, strips, trees, crossings and bridges are drawn.

### The upper bridges

[glass/street-kit-spans.js](../../client/game/js/panels/glass/street-kit-spans.js). The footbridge belongs
to the street; these belong to the buildings either side of it, so `kitPlace` reads the flanks.

| Bridge | Underside | Lands in | What it is |
|---|---|---|---|
| Service | 9 and 16 m | 6 storeys | Two dark steel decks, a lattice down each side, amber lights along every edge, a rail on the upper deck |
| Skybridge | 12.5 m | 6 storeys | A glass tube on a thin deck, a lit ring every 1.4 m, a gold line under it, four riders pacing inside, a camera |
| Executive | 24 m | 9 storeys | A dark box glazed in gold, angled steel fins under it, two cameras |

**Where.** Each block has one of each at most. Dearest first, each class wants a place along the block
(service near the start, then the skybridge, then the executive) and takes the nearest free tile
with both flanks tall enough. They cross a tile north or west of its centre, clear of the footbridge.
On today's map that's eight, all in the core: all three classes up Cinder Lane, and one each on Halcyon
Boulevard, Vetch Mews, Cowslip Rise, Kettle Lane and Windrow Lane. The middle ring has nothing tall
enough, so the class stack is a core thing, which suits it.

⚠ **Tall isn't enough.** `KIT_LANDS` lists the building types with floors to walk into. Height alone put
four bridges into the Hughson Coliseum, which is an open bowl, and one into a gasholder. A new tower
type gets no bridge until it's added to the list.

⚠ **A bridge runs nearly to the middle of the next tile.** A facade stands about 0.6 from the street's
centreline at the ground, but a tower sets back from its podium, and a deck that stopped at the first
of those ended in the air 16 m up. The middle of a building has mass at every height it reaches.

⚠ **The tube's glass is film** (`film` in gl/solids.js): tested against depth and not written to it. It's
drawn in the dynamic pass, over the riders. The lift towers' opaque glazing is the other way of
solving this.

**Nobody walks on these.** They don't change where a player or a street figure can go, and the walk
doesn't know they exist. The riders are scenery, a pure function of the clock like the lift cars.

### The condition ladder

`LEVEL` in street-kit.js, one row a level. Every part reads it, so a level is a material and damage
variant of the same parts and no part has a second model.

| Part | Core | Middle ring | Worn | Unmaintained | Dirt |
|---|---|---|---|---|---|
| Walkway | Mirror chrome, metal sheen bands | Dulled chrome, 20% of panels mismatched patches | Steel plate, scratched, slightly lifted, 8% missing, the odd door laid in the gap | Dull grey steel, lifted, 30% missing, weeds in the holes | None: a track with ruts, puddles and worn patches |
| Lane | Lit guide | Lit guide | Dim guide | Unlit, cracked | Ruts |
| Strip | Runs 2.6 m/s | Runs 1.5 m/s | Runs 0.9 m/s, dim (David, 2026-12-06: the middle of the city's belts all carry you) | Stopped, gate posts leaning or gone | None |
| Bollards | Lit | Lit | 12% gone, dim | 30% gone, 25% knocked flat, the rest leaning, unlit | None |
| Crossing | Blinking amber | Blinking amber | Steady dim amber | Dead, poles leaning, fee faded | None |
| Trees | Lit rim, teal crown | Lit rim | Wilted brown, smaller | Stump | None |
| Junk | None | None | None | Crates and drums | More, and a burnt-out pod on one tile in eight |
| Steam | Light | Light | More | Most | None |

**What doesn't change.** The bridges, their lights and the cameras on them, at every level. The only
exception is the footbridge deck's top, which goes from chrome to steel plate with the street, because
chrome stops at the middle ring whatever it's on. That differs from the preview, which dims the
footbridge and sticks its lifts from Unmaintained down: the brief's table and acceptance check say
bridges stay lit, and a stuck lift would strand the people the walk sends up it.

**The dirt** is off the kit for walking: there's no lane, so nobody goes round. It carries no words and
nothing lit, because Old Coldwater carries none.

### Ink, belts and steam

**Ink.** The city's outline comes off the depth buffer (`glInk`), and it already finds what stands up:
the bridges, towers, bollards. It can't find a step of 0.18 m. So the parts that sit on the
ground are ruled by hand: the kerbs, the walkway's outer edge, the strip housing, the channel lids,
the planters, benches, vents and plinths, as strokes through `emitWire` in the street steel's ink
(`steelInkK`), on the near and middle tiers, about 50 and 40 lines a tile. They go with `glInk`, so a
phone draws none. ⚠ None on the far tier: the fade starts past it, and a line whose alpha moves
with the eye would stop the tile's static pass being kept.

**Chevrons and steam** both pass "infrastructure, not clutter". The belts are in the floor. A plume is
`steamPlume` thinned to a third of the road's width and started at the walkway, near to only, and it's
gone by the height of a rig, so it never reaches a cab's eye. At the road's width a walkway of them
read as a grey veil across the street. Neither is ever in the lane, and the road's own vent (a plume and a
lid at the tile's centre) is switched off on a kit tile because there that's the middle of the lane.
`RENDER_TUNE.motion` 0 stops the belts.

### The street two tiles wide

Two kit streets side by side, not one wider street. Each lane stays on its own tile's centreline, so it
meets a junction as a one-tile street does and no junction piece had to change. The walkways between
the lanes run to the tile edge and join into one raised mall 13.9 m across, with a row of trees down the
seam.

- A tile finds its partner by `seam`: a side with a paved kit tile beyond it and no road joining them.
  `inner` says which side of a straight tile that is.
- ⚠ **The tiles must carry an authored icon** (`road_ns`, `road_ew`). Two adjacent painted road tiles
  auto-tile into a run of junctions, because `rd` joins any road neighbours, and `blockSpan` won't count
  a junction as width.
- The footbridge has a tower at each frontage and one shared on the seam, which the west or north half
  draws. An upper bridge goes over both halves from the same half, and needs tall buildings past each
  frontage.
- The service channel stays on the frontage. Crossings and belts stand on each half.
- People cross the mall freely. Each lane still takes the bridge or the zebra.
- **Sorrel Way is the one on the map**, rows 921 and 922 from 900 to 909, with a corner tile at 899,922 and
  910,922 joining the south lane back into Kettle Lane and the road by the South Lock. Row 922 was plots
  of grass, and the zones kept their ids. All twenty straight tiles carry `road_ew`. The block is 900 to
  902 middle ring and 903 to 909 worn, so it isn't chrome for most of its length.
- The room text doesn't mention the mall, because it has to stay true with the flag off, when the
  same tiles draw as one wide road.

### The people

[glass/street-kit-walk.js](../../client/game/js/panels/glass/street-kit-walk.js), from
`drawStreetActors`. The pass still decides where everybody is; `kitWalk` follows that spot, and when
the straight way there would cross a kit lane the figure waits at the kerb, then goes round. The way is
found over the walkways as regions (a side of a straight tile, a quadrant of a junction), joined where
they touch with no lane between, and across by the footbridge or the crossing. A footbridge route
walks to the tower, rides the lift up, crosses the deck and rides down; somebody in a car stands still.
A fixed share of people (`KIT_WALK.frugal`, by token) won't pay and go over the bridge; the rest pay
and take the zebra when it's nearer. It moves at a walk with a brisk catch-up and invents nothing:
the people and their tiles are the server's.

**On foot you can use it too** (freelook-view.js `footLift`, street-kit.js `kitDeck`). Both cars of a bridge rest at the bottom.
Step into either and both go up together after a beat (`kitLiftCall` in street-kit.js), wait
8 s at the top and come back down; stepping in up top sends them down sooner. F at a call button presses it: the deck's
fetches the cars up, the foot's sends them down. A tower is walled but for its door, and the door is shut while its
car is at the other floor. The lifts answer to each viewer alone, and the street figures don't call them. Up top you walk the deck, and the rails hold you on it. It's all
client side and on one tile, so the server never hears of it, as David's answer below asks.

Without a footbridge or a crossing within reach of the search, the figure is put where the pass has it,
as before. With the kit off the follower is dropped and nothing about the people changes.

### Checking it

`scripts/shapes/street-kit.mjs` (a gate, `--report` prints what it measured) runs the kit on a fake
sink for every tile kind at every tier and level and checks the brief's numbers: the lane, walkway and
kerb, the 1.4 ratio, bollards every 2.5 m across tiles with one gap of at least 5 m, one crossing on
the middle tile and one footbridge on the last, every bridge's height and its clearance, no words over
the belts, nothing outside its tile but an upper bridge, and nothing over the lane above a cab's eye
except a bridge and the crossing. ⚠ It carries two plain tiles for that last check: every other
straight kind has a crossing or a bridge on it, and the check ran on none of them until a mutant showed it.

Then the bridges: they land in pairs of tall enough buildings of a type with floors and nowhere else,
one of each to a block, in order. Then the ladder: chrome stops at the middle ring, the belts run and
stop where they should, the share of missing panels is the brief's, the dirt has no
paving, nothing lit and no words, the bridges are the same at every level, the static pass doesn't
move with the clock, steam stays out of the lane, and every tile has its ink. Then it walks people on
a fake window: a frugal one goes up onto the deck, a payer takes the zebra, nobody is in the lane,
somebody walking along one side stays on it, and on the dirt they walk straight over.

In the Modelshop, `__glStreetKit()` paints a five-tile block between two crossroads with the kit on and
off and hands back a shot; `stand: false` is the cab, `level: 3` the condition, `tall: 12` the storeys
along it (12 gives all three upper bridges), `people: 10` stands some figures along it, and `lapse: 34`
runs a dozen people round the south corner for 34 seconds, which puts some of them in the west lift
tower. ⚠ `__street` shows the real city, but only with `sc` in the baked snapshot, which needs a
re-bake after the import (`node scripts/snapshot-flight-world.mjs`).

### The systems

[plugins/streets](../../plugins/streets/README.md), off unless `STREET_SYSTEMS=1` is in the server's
environment. It must stay off until `RENDER_TUNE.streetKit` is on: nobody should be charged for a street
they can't see. `belt <dir>` is ₵1 to the end of the block, and on a stopped belt it's ₵1 and one tile on
foot. Each kit room gets a line in its level's voice and a passing vehicle now and
then. The verb reads `kitPlace`, so it matches what's drawn. Walking is unchanged and costs nothing.

### Answers from David

- **The bridges and crossings explain nothing.** The city is small and walkable with limited road work, so a bridge is just a way over. No signs on them.
- **Crossings and the lane have no mechanics.** A room is a whole tile, with no sides and no lane, so the
  crossing, the footbridge and the lane stay drawn scenery. Nobody pays to cross and nobody is billed for
  the lane. This replaces the ₵2 and the billing in the Decisions above.
- **Cameras and the drone feed the wanted system.** A crime in their view counts as witnessed. Not built yet.

## Not done yet

- ⚠ **What it costs on a GPU.** Measured and cut on 2026-11-05: see [glass-headroom.md](glass-headroom.md). The older figures: on Cinder Lane from a cab with a 45-tile window the kit is about 72,800
  faces, and a frame went from 52 ms to 290 ms when they all streamed. That was the Modelshop in a hidden
  pane, so it's a ratio and not a frame time. A resident set is about 450 bytes a face, so about 40 MB of heap with
  all 285 tiles in the window, and as much again in the retained buffer.
- The brief's per-room override of a street's condition, beyond `street_dirt`.
- A blackout: the kit's lit parts stay lit on a tile with no power. The brief wants that street dark.
- Shopfronts, towers, hologram ads, graffiti and the drone from the brief's kit table. Buildings keep
  their own models. The cables stay out under the "infrastructure, not clutter" decision.
- Nothing about movement has changed for players: trucks still drive the full road width, and walking
  costs nothing (phase 4).

## In the rain

Wet, the kit's lane holds puddles in a world-fixed field (`kitWet`, gl/solids.js, the marks' wet branch). Since 2026-11-30 they mirror the street's reflection buffer, the one the ground's puddles read, so the signs and windows over the lane show in them at night; before that they held only the sky's gradient, which at night is next to black. The buffer goes to the solids layer on the main pass only (`kitRefl` in gl/world.js), because the mirror pass draws the solids into it. While it rains, drops land in the puddles and rings bend what they show, on the kit and on the ground alike (`glRain`, following the rain falling now rather than the wetness; `rainForce` pins it for a bench).

The rain itself falls in the world too (gl/rain.js, `glRain3d`), and since 2026-12-15 that's all the falling rain there is: the 2-D curtains and the chase camera's streaks are gone. One instanced draw of drops fixed in the world, in three boxes of air round the eye out to about 30 m, so the rain stays put when you turn and you move through it. It's depth-tested, so a building in front hides the rain behind it, and none falls under a roof, over the cloud base or off the rain cell (`rainAirNow`). It leans with the wind, streaks by the eye's own speed, and takes the colour of the nearest lamps after dark. The beads on a windscreen are glass-rain.js, as before.
