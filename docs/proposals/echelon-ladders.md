# The Echelon on foot: ladders, hatches and the one grand stair

**Status:** steps 1 and 2 built (2026-11-28): ladders and companion ladders in ROOM, their hatches, the climb's pace on the Room Stage (retired 2026-12-08) and the plan's rules, and her five flights and the engine room's escape trunk, written by echelon-fit.mjs. Sills, the climbing clip, the model, the prose and the move gate are design. Builds on [echelon-decks.md](echelon-decks.md), whose deck plan it keeps room for room.

Her rooms are fitted to her hull, but the way between decks is still a building's. Every `up` and `down` aboard is a
typed move with no flight authored (`flags.room.doors.up/down` place the rooms, but no room carries `flags.room.stair`),
so the Room Stage left the stairs out and you change deck by text. This plan makes her move like a 55 m motor yacht: one
guest stair, and everywhere else a steep ladder through a hatch, a coaming you step over, and a door you dog shut.

Nothing here moves a room. The fit script still owns every number, and each new flight is written by it from
`yacht-hull.js`.

## How a yacht this size is climbed

- Guests get one proper stair, usually a spiral, from the main deck to the owner's deck. It's the show piece.
- Crew and service routes are **companion ladders**: steep stairs at 60 to 70 degrees with flat treads and a rail each
  side, climbed facing forward going up and facing the ladder going down.
- Machinery spaces and escape trunks use **vertical ladders**: rungs at 75 to 90 degrees, climbed facing the rungs, often
  inside a trunk with a hatch at the top.
- Weather decks are reached through a **hatch** with a raised coaming and a lid on a stay, so water doesn't come in.
- Doors below the main deck are **watertight**: a raised sill (a coaming, 0.15 to 0.3 m) and dogs round the edge.

## Her routes

| from | to | what | pitch | width | where |
|---|---|---|---|---|---|
| Engineering Corridor (lower) | Boarding Foyer (main) | companion ladder through a floor hatch | 65° | 0.7 m | the foyer's aft `down` spot, fz ≈ 1.87; its hatch sits behind a hinged deck panel so the foyer still reads as a lobby |
| Boarding Foyer (main) | Stair Landing (owner's) | the guest stair: a spiral, three-quarter turn | ordinary 0.19/0.27 | 1.1 m, r 1.0 | round the foyer's middle; its top lands on the landing's `down` spot. The one place aboard you walk up like ashore |
| Stair Landing (owner's) | Bridge (bridge deck) | companion ladder into the bridge's aft deck | 70° | 0.7 m | fz ≈ 1.77; comes up behind the chart table, aft of the helm |
| Bridge (bridge deck) | Sun Deck (roof) | vertical ladder in a trunk, to the companionway hatch the model already draws | 80° | 0.55 m | fz −1.39 (`HATCH`); a weather lid on a gas stay, opened from either side |
| Engine Room (lower) | Helipad (main, open) | escape trunk: vertical ladder, 90° | 90° | 0.5 m | forward end of the pad, port side, outside the 9.6 m circle; a flush hatch with a raised edge. New: the engine room gets an `up` |
| Engineering Corridor | Broadcast Complex, Engine Room | watertight doors with a 0.2 m coaming, dogged | level | 0.7 m | the existing north and south doorways; no deck change |

The two main-deck rooms aft of the foyer (Stern Lounge, Helipad) stay level doors. The suite and its head stay as they
are; the suite door is the lockable one it already is.

The engine room escape is the only new exit. It makes the lower deck a loop for the text world too (`up` from the
engines comes out on the pad), which is how a real engine room is required to be: two ways out.

### Real numbers for each kind

| kind | rung or tread | rise per step | run for her 3.0 m deck | handhold |
|---|---|---|---|---|
| stair (existing) | 0.27 m going | ≤ 0.19 m | 4.05 m | rail, balusters |
| companion ladder, 65 to 70° | 0.15 m tread | 0.23 to 0.25 m | 1.1 to 1.4 m | a tube rail each side, standing off the treads |
| vertical ladder, 75 to 90° | round rung, 0.03 m | 0.30 m | 0 to 0.8 m | the stiles; a grab bar over the hatch |

A hatch's clear opening is 0.7 by 0.8 m for a companion ladder and 0.6 by 0.6 m for a trunk; the coaming stands
0.1 m (inside) or 0.3 m (weather deck) proud of the floor.

## What ROOM needs (generic, not Echelon code)

All of this is `flags.room.stair` grown, so the next ship or a loft over a garage gets it free.

1. **`stair.kind`**: `'stair'` (today's, the default), `'companion'` or `'ladder'`, plus `pitch` in degrees. `flightOf`
   in room-layout.js works the steps from it: a companion ladder uses the rise and tread in the table, a ladder uses
   rungs. A pitch over 50 degrees takes the flight off `groundAt`: you don't walk a ladder, you climb it.
2. **Climbing** (room-stage walk). Walking into a ladder's foot, or pressing use at it, puts you on it: W and S climb and
   descend at about 0.6 m a second, A and D do nothing, the camera faces the rungs with a little look allowed. The top
   or bottom rung steps you off. `openingCrossed` sends the ordinary `up` or `down` where your eye passes the hatch, as a
   stair does now, so the server sees nothing new. Going down a ladder you turn round to face it first; a companion
   ladder you can walk down facing out, slowly.
3. **The hatch** (`stair.hatch: { lid: 'hinged' | 'flush' | 'panel', coaming }`). Drawn in gl/room-mesh.js where the
   well is now: a framed opening with its coaming, the lid standing open on its stay when anyone is on the flight and
   shut otherwise, so the deck above is walkable over a shut hatch. The `panel` lid is a piece of the room's own floor
   finish that lifts, for the foyer.
4. **Coamings on doorways** (`doors.<dir>.sill` in metres). A raised sill drawn in the doorway and a small step in the
   walk, so you feel it. With `dogs: true` the door is drawn with its lever dogs and its frame.
5. **The figure.** A climbing clip pair (hand over hand, a foot per rung) on the close-up figure, planted on the rungs as
   `plant` plants feet on a floor; residents and crew use the same clip, so you can watch someone come up through a
   hatch. Until the clip exists, nobody but you climbs, and NPCs' routines stay off the ladders.

## On a moving ship

She heaves under you (`placeOnVessel`) but a room doesn't tilt, so a ladder doesn't need its own physics. What it does
need: the rooms above and below are carried by one matrix, or the hatch would slide off the ladder in a swell. They are
(one vessel frame for every room), so a ladder is as safe as the stair. Her storey cut (`setVesselCut`) has to cut both
storeys while you're on a ladder between them, or the deck you're climbing through draws over your head.

## The text world

The prose follows the same split, so a player who never opens ROOM knows what they climbed. Each connection gets a
`flags.climb` line read by the move message: "You go down the ladder, facing the rungs." for the companion ladders,
"You climb the trunk ladder and shove the hatch open." for the escape, the spiral keeps the foyer's existing line. A
ladder refuses you while you carry anything two-handed or are over-encumbered (one rule, in the move gate, reading the
connection's `flags.climb.hands`). Swimming wet onto a ladder is fine; drunk, there's a Reflexes check and a fall back to
the deck you left.

## Step 1 as built

`flags.room.stair` takes `form: 'ladder'` or `'companion'`, `pitch` and `hatch: { lid, coaming }` (room-layout.js
`stairSpecOf`, `LADDER`). `flightOf` hands such a flight to `ladderOf`: rungs 0.30 m apart (treads 0.24 m on a
companion), the going worked from the pitch, `hole` 0 and `well0` behind the foot, where the hatch is cut from. A
ladder is still walked as a flight, on the line up its rungs: `climbPace` slows the walk on it so you climb at
`LADDER.climb` (0.6 m a second), and backing down with S faces you to the rungs. The room above has the hatch behind
the ladder as solid. gl/room-mesh.js `drawLadder` draws the stiles and rungs (or the treads, stringers and rails) and a
steel frame round the cut; `drawHatch` draws the coaming, the lid open on its stay and the grab bars. The
building-stage gate plans a ladder and a companion and catches a hatch through a wall or off the floor above; the
roomstage regress walks one. One-world (freelook-view.js `owClimb`) climbs at the same pace from 2026-12-08, with no running on the rungs, and the first ladder of a visit flashes how it's climbed (W up, S backs down).

## Step 2 as built

echelon-fit.mjs writes `flags.room.stair` on the room below each flight and the room above's `doors.down` at its head,
both from fz and `sx` (metres to starboard) through `at0`, `at180` and `atFoyer`, so no room moved. The plan
(`node scripts/content/building-stage.mjs map_echelon`) has no problems, and none of the wells overlaps another.

| flight | spec | in the room below | comes out |
|---|---|---|---|
| corridor up to the foyer | companion, 65°, 0.7 m, a `panel` lid with no coaming | 0.8 m to starboard, climbing aft | 0.9 m aft of the foyer's middle, starboard of the spiral |
| foyer up to the landing | spiral `right`, r 1.15, 0.9 m, going 0.24: a half turn | round a newel on the foyer's middle, out to port | 1.15 m aft of the middle, near the centreline |
| landing up to the bridge | companion, 70°, 0.7 m, `hinged`, coaming 0.05 | 1.2 m to starboard, clear of the spiral's well | aft of the helm |
| bridge up to the sun deck | ladder, 80°, 0.55 m, `hinged`, coaming 0.3 | on the centreline, climbing aft | the companionway hatch at fz −1.39 |
| engine room up to the helipad | ladder, 88°, 0.5 m, `flush` | 3.9 m to port at fz −5.4 | forward on the pad, 5.2 m from the circle's middle |

The escape trunk is new: `conn_echelon_engine_up_trk1`, the engine room's `up` and the pad's `down`. The foyer's
chandelier hangs round the spiral's newel; move the fixture or the newel when the foyer is dressed.

## Detail (built 2026-11-29)

A ladder on a finished deck (`fine`) is an owner's: polished stainless stiles and rails, teak treads with caulked seams,
a stainless nose on each tread with a lit line under it. Below decks it's the crew's: painted steel, grey treads with a
yellow nose. A vertical ladder's stiles stand on bolted foot plates, are braced back to the bulkhead half way up, and
bend over at the top as hand-holds; every rung has a rubber grip sleeve. A companion ladder's rails turn down into the
floor at both ends. The hatch frame in the ceiling has a light let into it over the foot. Above, the coaming carries a
black gasket, the lid has its hinges, a stay and, on a steel lid, two dogs with red levers, and the grab bars bend over
towards the hatch. On a crew deck the deck round a steel hatch is edged in yellow and black.

The foyer's chandelier moved to the gangway end of the room, clear of the spiral's newel, and hangs to 2 m.

## Steps

1. **ROOM ladders.** `kind`, `pitch`, climbing, hatch lids, sills, in room-layout.js, room-stage and gl/room-mesh.js;
   the building-stage gate gets `ladder_off_room` and `hatch_off_floor` beside its stair rules. Tried first in a made-up
   building in the roomstage regress, then the Room Lab.
2. **Her flights.** echelon-fit.mjs writes the five `stair` blocks, the corridor's two sills and the new
   `conn_echelon_engine_up_*` with the engine room's `up` and the pad's `down`. `--check` holds it.
3. **The model.** GLASS draws what you'll see from outside: the sun deck hatch already exists; add the pad's escape
   hatch, and the two aft ladders down the house faces that phase 3 of echelon-decks.md already lists.
4. **The climbing clip** on the close-up figure, then crew who use the ladders on their rounds.
5. **Prose and the move gate** (`flags.climb`), with a regress for the two-handed refusal.

## Open questions

- Should the spiral stay a spiral, or turn into a straight curved flight against the foyer's forward bulkhead to keep
  the gangway door's sight line clear? A spiral is truer to the type; check it against the foyer's furniture first.
- Is the engine room double height (a grating flat at the door and a ladder down to the bilge), as a real one would be?
  It'd need rooms with two floor levels, which ROOM doesn't have, so it's left out here.
