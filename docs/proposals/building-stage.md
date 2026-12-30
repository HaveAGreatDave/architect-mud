# The Building Stage: walk a whole building, out to the street

> **Status: retired as a view on 2026-12-08.** The building's plan, graph and gate (building-graph.js, `scripts/content/building-stage.mjs`) are what GLASS walks every building's rooms by, but the game no longer opens the Stage over them ([one-world-interiors.md](one-world-interiors.md)). What follows is the Building Stage as it was built.
>
> Earlier status: steps 1 to 5 built (the graph, the floor plan, their gate, walking through a doorway, the next room drawn furnished, with its people, lift cars with a 3D button panel, sliding doors and a ride you feel, flats on corridors with their en-suites in the plan, room finishes, the street door out to GLASS on foot and back with the street warmed ahead, automatic glass street doors, the view out placed in the world, and stairs between floors, walked up and down); portal culling and authoring are design.** It extends the [Room Stage](room-stage.md) from one
> room to every room of a building, and joins the building's front door to the street in GLASS.
> Where it disagrees with [plugins/roomstage/README.md](../../plugins/roomstage/README.md), the
> README wins.

## Why

The Room Stage draws one zone as one room. A flat and its en-suite are already one Stage: the
zone `in` reaches is drawn behind the back wall with its door open, walking through sends the
ordinary `in` or `out`, and a refusal puts you back (`annex`, `mainOf`, `room_here`). That's the
whole idea at two rooms. A building is the same thing at twenty: a lobby, a stair, landings,
corridors, flats, a shop floor and its back room, all zones joined by exits. Today each one is a
separate Stage, or text.

What players should get:

- Walk from the lobby up the stairs to your flat without a load screen.
- See into the next room through an open door, and see people moving in it.
- Walk out of the front door onto the pavement in GLASS, and back in.

What stays the same: every move is still a typed verb, the server still decides, and the text and
log rungs don't change ([systems-display-mode.md](../systems-display-mode.md)).

## The layers

### 1. The building graph (shared, pure): built

`buildingGraph` in [client/shared/building-graph.js](../../client/shared/building-graph.js). A
building is one interior map: the `maps` row whose `parent_zone_id` is the facade and whose
`entry_zone_id` is the room the front door opens into. Its rooms are the zones on that map, so
nothing reads a coordinate (interiors all sit at 0,0). Every exit out of a room is a **door** (same
map), a **front** door (to `map_world`) or a **link** (to another interior map: Batter Days into
the Codfather, the terminal's two halves; drawn shut for now). A door is `straight` (the opposite
exit comes back), `bent` (it comes back by another direction, so the two rooms can't share a
doorway), `one_way` or `lift` (one exit with several targets).

A room has a Stage when `roomSpecOf` gives it a spec (`flags.room`, or a flat). A room without one is
a shut door: walking into it sends the move and closes the Stage, as leaving does now. The **walk**
is the specced rooms reached from a specced entry through specced rooms, so a building's utility
room doesn't hold it back. A building is `ready` when its entry has a spec, `partial` when another
room does, `none` otherwise, and `stored` when its facade is on `map_set_aside`.

The gate is [scripts/content/building-stage.mjs](../../scripts/content/building-stage.mjs), in the
content group. It fails a ready building with a bent door inside its walk, or a walk with no front
door, or a stair that can't be reached on foot from the room's other ways in (rooms that were already like that are
listed in `SHUT_BEFORE`; fix one and take it off), and checks its own rules on a made-up building first. `--report` prints readiness; `<map id>`
prints one building. On 2026-11-08: 259 buildings, 940 rooms, 157 with a spec; 7 ready (Voltage
walks 2 rooms, the rest 1), 12 partial, 12 stored. The two bent doors in the city are both in the
Ascendant Spire, which isn't ready.

The server doesn't build the graph yet. It will at load and after `/world/reload`, from the world
Maps, never on a move, when step 3 needs it.

### 2. The floor plan (shared, pure): built

`buildingLayout(building, { zones, specOf })`, in the same file as the graph, puts every room of a
building's walk into one frame: roomLayout's host frame, x east, z north, y up, in metres, with the
entry room's middle at the origin. Each room comes back with the `at`, `face` and `floor` its spec
needs, so `roomLayout({ ...spec, ...room })` draws it in place, and with its `box`.

- A room faces the way the Room Stage already turns it (`bearingOf` in the roomstage plugin):
  `flags.room.face`, else away from its first compass exit. A room with neither, such as an
  en-suite, takes the facing of the room it was reached from. Only right angles; anything else is
  a `skew`.
- Rooms join through a door with `ROOM_GAP` (0.28 m) between their floors: each room draws its own
  0.14 m wall outside its floor, so the two back to back are the wall between. Each room's side of a
  door is measured on its own wall, across the gap. A door is in the middle of the
  shared wall unless `flags.room.doors[dir]` moves it: metres along the wall, measured east on a
  north or south wall and north on an east or west wall, so both rooms use the same measure and the
  room behind moves until the two openings meet.
- `up` and `down` stand a room on the ceiling of the one below, middle over middle. `in` goes
  through the back wall and `out` through the front, as the en-suite's door does. A lift is placed as
  "Lifts" below says.
- Every opening comes back in `doors`, with its place on each room's own walls as `{ wall, a, b }`
  in roomLayout's u and v, which is what the walker needs to cut it. A door into a room outside the
  walk is `shut`, the street door is `front` and a door next door is `link`.
  A link can be walked through only where `decor.doors` draws a door over it (`linkDoorsOf` in
  room-layout.js), as between the Coliseum's stands and its bleachers. Anywhere else it's typed.

The gate lays out every ready building and fails a `skew`, a `diagonal` door, a door offset past the
end of its wall, a `mismatch` (a room reached two ways landing in two places, so a door pair doesn't
meet) and an `overlap`. It also lays every building out again from the content read backwards, and
fails a plan that changes. `node scripts/content/building-stage.mjs <map id>` draws the plan a
metre a character.

Voltage is the test building: its main floor faces south with the street door on its west wall, and
the VIP mezzanine is north of it through one doorway, from the content as it stands. As a forecast,
with every room given a flat's spec, 246 of the 247 buildings that would be ready plan clean. The
Yards Tenement doesn't: 20 of its rooms face a diagonal, because their first compass exit is a
northeast-style one. The Room Stage turns those rooms 45 degrees today as well.

Seats, stations and collision for the whole building, tagged by zone, are the walker's job in step 3:
it runs roomLayout per room from these numbers.

### Lifts: built

A lift car (`flags.elevator`, plugins/elevator) is a room you stand in. The plan builds a tower bottom to
top: the car is placed once, where the ground floor's doors reach it, and then each stop in
`flags.elevator_floors`, lowest first, whose landing comes back by a plain `in`, stands across the car's
wall at its own height. That height is `LIFT_STOREY` (3.6 m) a floor number, and never lower than the top
of everything already placed, so a double-height penthouse can't run into the floor above. A roof deck
(`flags.room.open`) stands on the roof slab over that top, `flags.room.slab` metres thick (0.2 if it doesn't say), or
its floor fights the ceiling below it (Higher Purchase's Sky Pad, 2026-12-09). Each floor's
own doors are then walked as the ground floor's were. The landing's back wall faces the car, so its
`face` decides which side of the car its doors open on. Solenne's car is a through car, the lobby on its
front and every upper floor on its back, because each landing's other three walls are flats.

`plan.lifts[car]` lists the stops with their heights. The car's openings depend on where it's parked
(`roomOpenings(..., parked)`): that floor's doorway is open and leaves by `out`, and the rest are shut. A
car and its floor are drawn level with each other, whichever one you're in (`placeFrom`).

The server sends the car's `room_view` with `lift: { floors, at }`, the floors it really stops at with
the lobby as 1. The Stage draws them as a hologram hung off a reader on the car's right-hand wall, the
same card a door's hololock is: the floor the car is at in big figures, and a button per floor
(L, 12, 18, 30, 34, 40, 41, PH, 45 in Solenne) with the one it's at lit (`liftButtons` and `liftPanelAt`
in room-layout.js, the reader in `drawLiftPanel` in gl/room-mesh.js, the hologram in room-lift.js, styled
by room-lock.css). Clicking a button sends `floor <n>`, the elevator plugin's timed ride; F and the number
keys press them in order from the lowest. When
the car settles, the plugin emits `elevator.parked`, and the rider gets the car's `room_view` again with
its doors open on the new floor. `out` steps onto it as any doorway does.

A car with `flags.room.car` is clad as one (`drawCar` in gl/room-mesh.js): walnut, mirror-bronze, a
brass rail, a lit ceiling and a marble floor, with bronze doors drawn shut over the floors it isn't
at. Its open doorway has two leaves (`liftLeaves`) that the Stage slides on the props layer, so the
room is never rebuilt for them. Pressing a button shuts them; the car's next `room_view` (`ride`)
opens with them shut, so the new floor is built behind them, and they part a beat later. Shut, the
walker can't go through, and if no ride answers in 8 s they open again where you are.

A landing has doors of its own. `roomOpenings` marks the doorway from a landing into a car `slide` and
`lift`, the ground floor's plain door included, and the Stage draws it as two bronze leaves that start shut,
part as you walk up (slower than the street's glass) and close behind you; shut, you can't walk through.
Each sliding doorway keeps its own state (`S.slideShut[to]`), so walking up to the lift doesn't open the
street doors. Off a ride, the landing's doors are open behind you.

Solenne Residences is the first tower built this way: 22 rooms on one walk, from the Grand Lobby to the
Sky Pad. Every stop opens on a hall: the two residential floors on a walnut corridor with a flat at each end and
one off its north wall, the amenity floors on a short stone hall with the room through a door to the north
(`zone_solenne_hall_12` and so on, each at grid 0,0 on its floor, south of its room, so the grid joins them),
and the penthouse on its landing. The roof is the exception: the car opens straight onto the deck
([solenne-roof.md](solenne-roof.md)). Its utility room is a shut door. The roomstage regress rides it from the lobby
to 30 and steps out.

### One car, shared: built

The car was a floor kept per rider until 2026-12-26: a landing's doors parted because you walked up to them, two people
in one car could be on different floors, and an NPC stepped into the car and out of it 15 seconds later without it
ever moving. It's one car now, for everybody (plugins/elevator, [README](../../plugins/elevator/README.md)). The server says where each of a
building's cars is and whether its doors are open (`lifts` on `room_view`, then `lift_state`), and GLASS draws from
that: a landing's doors open when the car is there (`owLiftDoorTick`), and until they've opened they're a wall. The
black glass over a landing's doors shows the floor the car is at, counted off as it comes, with an arrow for the way it's
going (`createLandingDials` in room-lift.js, laid on `landingIndicators` in gl/room-mesh.js).

Nothing calls the car but the button beside the doors (since 2026-12-27; walking up to them used to). `liftCallAt` in
room-layout.js is the one place for it: at hand height on your right as you face the doors, or on your left where another
doorway or something tall is in the way. The plate and its steel button are the room's mesh (`callPlate` in
gl/room-decor.js, so the street's own look into a lobby has them too), and the ring and arrows on it are a decal in the
room you're in, amber from the press till the doors open (`lit` in `lift_state`). F at the doors or the button presses
it (`facedLift` and `liftCard` in oneworld-card.js), so does a click on it (`owCallHit`), and the card says the car is on
its way once it's lit. An NPC walks up and presses it, then stands back.

Whoever is waiting stands off to the two sides of the doors, clear of the button and facing them, and riders take the car's corners, the back ones first (`byDoorway` in plugins/roomstage). A landing sees into the car that's
standing at it, and a car sees out only onto the landing it's at (`seesInto`). Whoever is the other side of the open
doors is drawn as a close-up figure under their own room's lamps (`owLiftFolk` in freelook-view.js), and stays till the
doors have shut on them; somebody walking through is on one side at a time. `scripts/client/lift-walk.mjs` walks all
eight lifts: the button offered and pressed, waited for, ridden, missed, and somebody else walking in.

### The ride: built

Pressing a button (or typing `floor 30`) asks the car for that floor. As its doors shut the elevator plugin sends everybody
aboard `elevator_ride` (`{ car, from, to, zone, ms }`), one for each leg, since it may stop for somebody else on the way. GLASS (freelook-view.js `freelookRide`, `s.owRideNow`) counts the hologram's figure
through every floor it passes, eased so it starts and stops slowly, with an arrow for the way it's going and the
floor it's bound for lit; that's text on a page, so nothing is rebuilt per floor. The same figure is lit over the car's doors (room-lift.js
`paintOver`, on the band `carIndicators` in gl/room-mesh.js places), since you ride facing the doors with the panel at
your side. The eye dips a centimetre as the car pulls away and lifts as it settles (`rideBob`, added to the eye's height
only; none with less motion asked for), and SIREN plays the shaft: a motor note bending up to speed, air
past the car and the rails' hiss. The car's `room_view` on arrival (`ride`) keeps you where you stood in it,
facing the way you faced; it used to put you in its doorway, facing in. All of this went with the Stage on 2026-12-08,
which left a ride as shut doors and a jump, and was put back in GLASS on 2026-12-24.

### Flats on a corridor: built

A flat's en-suite stands behind its back wall (`withAnnex`), and the plan didn't know: a landing put across that
wall had the bath, the basin and the pan standing in it, and the Solenne Penthouse's wrapped deck ran through its
lift. Now:

- A room with an en-suite is `deep` behind its back wall (`deepOf`: the wall and the en-suite's depth). A door
  through that wall puts the next room past the en-suite, and roomOpenings marks the flat's side of it `deep`.
- A door through a flat's back wall is at the flat's own front door (`offAt`: `spec.door` when the room has a
  studio plan or an en-suite), not the wall's middle, so a corridor meets the door and not the bathroom. Its
  offset on the corridor (`flags.room.doors.north` and so on) then says where the flat stands along it.
- The flat's doorway opens on a hall beside the en-suite (`hallOf` in room-layout.js, `HALL_W` wide): the room's
  floor carried through, a light, and the front door at the far end standing open. The walker has the hall as a
  rect, `openingCrossed` looks past its far wall, and `openingInside` stands you at its corridor end.
- Every room's `foot` (`footOf`) is its floor with its en-suite, hall and balcony, and `overlap` is tested on
  those, so a bath in a landing fails the gate.
- `flags.room.balcony.wrap: 'sides'` runs a deck round the front and both sides and stops at the back, where a
  penthouse's landing and lift are. The penthouse has it.

### The plan's mirror: fixed

The plan is a map: x east, z north, bearings clockwise. The Stage draws with roomLayout, whose right-hand wall
is -x when it faces +z, so the Stage's frame is the plan's in a mirror. `placeFrom` used to turn the plan into a
room's frame without the mirror, so every room next door was drawn on the wrong side (from the Solenne's
thirtieth-floor hall, 30-B, which the text puts east, was through the west wall), and the eye of the view out was
put on the wrong side of the building. Now the plan measures a room's u to its right on the map (`[cos f, -sin f]`)
and `placeFrom` turns, mirrors x and runs the facing back (`A.face - B.face`), and the text and the Stage agree.

### Finishes: built

`flags.room.decor` finishes a room past its plain walls (gl/room-decor.js; all data, nothing names a room):
`walls` (stone, limestone, walnut or bronze cladding on the solid runs, `on` to pick walls), `ceiling` (a lit
cove, coffers, or a light slot down a hall), `floor` (a stone border and a medallion let into it), `runner`,
`lights` (chandeliers, each one of the room's six lamps), `sconces`, `columns`, `plants`, `art`, `doors` (a
shut door with a plaque, for a stair the text says is locked), and `plaques` (a number beside the doorway to a
zone). `downlights: false` and `rug: false` drop the room's own. Any landing's lift doors get a bronze surround,
an indicator and a call plate. New furniture forms for a hotel: `reception`, `console` (with `look.dress`:
lilies, apples, thistle, an orchid), `plinth` and `slab`. A room on a building's walk no longer draws the plain
door every room had in its back wall; its doorways are its doors.

For a ship (2026-12-29): `ceiling.kind: 'panels'` (flat panels inside a cove, `cell` metres each, with dark joints),
`downlights: [[u, v, k], …]` (spots where you put them, in place of the room's own), `rug.hex` (a plain rug in one
colour), and a holo with `plinth: false` that hangs over a table from a height, `from`. `flags.room.cover.wall` takes
`cloth` or `steel` as well as `tufted`: the walls in padded cloth or brushed steel, in the room's own `tone.wall`. Her
furniture is `gl/room-yacht.js`. A `look.dress` there restyles a form everybody has: `counter` (`prep`, `coffee`, `pass`,
`pastry`, `steel`), `kitchen` (`galley`), `desk` (`ship`), `chair` (`dining`), `armchair` (`club`), and `platform` (`berth`,
a bed the full width its row says; the plain one takes 84 cm of that for its own bedside shelves).

For a gym, a club room and a roof: `decor.mirrors` (a run of mirror on a wall), `decor.pad` (a landing circle
painted on the deck, with its lamps), `ground: 'rubber'`, and `open: true`, a roof deck with no ceiling and a
glass screen right round to the back wall, so the sky GLASS paints is over it. A phone has no live view out, so
its sky there is dark. The forms: `piano`, `telescope`, `games` (a chess table), `treadmill`, `weights`,
`pressbench`, `pool`, `lounger` and `firetrough`, all in gl/room-decor.js.

For an old bar (gl/room-saloon.js, all data): `look.dress: 'saloon'` on a `bar` gives it a panelled mahogany
front under a padded rail, a foot rail and spittoons, the bartender's well and a working top with the taps in the
middle; on a `barwall` it's arched mirror bays of lit bottles with a till, a wireless and a clock, and `look.trade`
lettered on the frieze (the trade, never the building's name); on a `poker` table it's brass nailheads, drinks in
the cup holders and a cigar. Two forms: `stools`, a run of bar stools with a seat every 0.8 m, and `jukebox`. The
room's own: `decor.neon` (lettering in lit tube), `pendants` (a card-room lamp or schoolhouse globes, which can
light the room), `fans`, `salon` (a hang of old photographs), `trophy`, `chalk`, `darts`, `payphone`, `hatstand`
and `litter` (peanut shells and butts on the floor).

For an old hotel (gl/room-hotel.js, all data): `decor.letters` is a name in raised metal letters on standoffs, lit from
behind so each stands in a rim of light over a soft wash of the wall's own colour; `clocks` a row of wall clocks for other
cities on a walnut board, each stopped where its `t` says; `directory` a lacquered board of gilt lines with arrows;
`standards` brass standard lamps in pleated silk that light the room; `art[].lamp` a picture light; and `sconces.kind:
'twin'` two scrolled arms with candles in silk shades. Five forms: `pigeonholes` (a key wall, keys and letters in it),
`chesterfield`, `wingback`, `cocktail` (a low marble-topped table) and `trolley` (a brass luggage cart with its cases),
and `dress: 'hotel'` on a `reception` desk gives it raised mahogany panels, the register, a bell and a banker's lamp.
The Embassy's lobby is the first. A bartender with `flags.post` on the bar and `post_gap: 0.3`
stands behind it and still idles at the bar's work: pouring, shaking, pulling a pint, holding a bottle to the
light, sending a glass down the bar (actor3d.js, the props in gl/figure-reach.js). The Embassy's lounge is
dressed this way by `scripts/content/embassy-rooms.mjs`.

For an art deco building (gl/room-decor.js, all data): `floor.star: 'sunburst'` makes the medallion rays of two
stones between brass strips, in a square border, or fanned out from a wall with `half`; `frieze` is a black band
under the ceiling with a gilt zigzag; `pilasters` are fluted under stepped capitals; `sconces.kind: 'fan'` is a
frosted half shell on a stepped plate; `lights[].kind: 'tiers'` is a pendant of opal glass in tiers; and a shut door
can be `finish: 'bronze'` with `pair` (a lift's two leaves, a chevron on each) and `dial` (the floor dial over it,
its needle at that many degrees). `ground: 'terrazzo'` is marble chips in a cream binder, and a runner's `span` lays
it over part of a hall. The Meridian's lobby and six landings are finished this way by
`scripts/content/meridian-rooms.mjs`: kept on the first two floors, worse each floor up, and patched with concrete
under the roof. The stairs and the two lifts are shut doors, as the text says they are.

The Solenne's five amenity floors are finished this way by `scripts/content/solenne-amenities.mjs`, which writes
each room's `flags.room` and every row's `look` and `spot`: Bishop's Blend, Sweat Equity, The Aerie, the Sky
Deck and the Sky Pad. Edit the script and run it again, not the JSON.

### Whole walls and wings: built

Two rooms can open onto each other along all the wall they share, floor to ceiling, with no doorway: `flags.room.door_w: { <dir>: 'whole' }` on either room (building-graph.js `wholeOf`). The opening is the overlap of the two rooms' walls, with no margin at its ends; it's drawn with no head or threshold, the room's floor laid on through the wall, and it takes its corner where the wall round it is open the same way (room-mesh.js `wholeSpan`). The Solenne's one-flat floors (20, 22, 24, 26) open each flat's hall this way onto its living room.

A room opened whole can also be part of its neighbour: `flags.room.wing_of: <zone>` on it makes it a **wing**. It stays a zone in the content only so the graph can place its rectangle and the doors in its walls; nobody stands in it.

- **Server** (world.js `applyWings`, at boot): the main room takes the wing's exits, and every exit into the wing leads to the main room. A door on a link authored on the wing's wall is still found (`getDoorForEdge` tries the wings).
- **ROOM** (room-stage.js `withWings`): the wing's floor and the way through each of its doorways are walked as rectangles of the main room (`wingRects`, `wingStrips` in roomLayout). Crossing the whole wall sends nothing; crossing one of the wing's own doorways is checked in the wing's frame and sends the same `move <dir>`.
- Not yet: arranging furniture into the wing, people standing in it, and arriving through a wing's doorway lands you by the whole wall rather than in the doorway.

### 3. Crossing a door: built

**Server** ([plugins/roomstage/index.js](../../plugins/roomstage/index.js)). `buildingOfRoom` builds
every ready building's graph and plan from the world Maps the first time a room is opened, and again
when the count of zones or maps changes; never on a move. A building whose plan has problems isn't
joined up, and each of its rooms stays a Stage of its own. A room on a walk carries its doorways in
`room_view` as `spec.openings` (`roomOpenings`), plus `building: { id, name }`. When you go through
a doorway into another room of the same walk, `zone.entered` moves you to that room's viewers and
sends its `room_view` with `via` (the room you came from) and its outlook, instead of `room_close`.

**Shared** ([client/shared/room-layout.js](../../client/shared/room-layout.js)).
`withDoorways(spec, openings)` puts the openings on the spec, and a doorway wins over a window: the
middle room of a chain faces away from its first exit, so its other door is in the window wall, and
a pane it would cut into goes (`windowless` when none is left). `doorwaysOf` is the open doorways
that don't run into the en-suite's door, the balcony's or each other; the mesh, the walker and the
crossing test all read it, so a doorway is cut exactly where you can walk. Each one gives the walker
a strip through the wall and 0.6 m past it. `openingCrossed` says which doorway a spot has gone
through, and `openingInside` where you stand just inside one, facing into the room.

**Client** (`room-stage.js` (deleted 2026-12-08),
[gl/room-mesh.js](../../client/game/js/panels/gl/room-mesh.js)). The mesh cuts each doorway, lines
it, and puts a short dim passage past it so the hole doesn't open on the street the window shows. A
doorway over the flat's own drawn door takes its place. Stepping through sends `move <dir>` once. The
next room's `room_view` reopens the Stage there, standing you inside the doorway you came through,
without the GLASS loading screen. With no answer in 1.8 s, the door didn't let you through: you're
put back inside it with "The door won't let you through." Locks, move gates, pacing, Holding and
guest rules all still apply, because nothing new moves a player.

A crossing doesn't reopen the Stage. When the next room's `room_view` is in the same building, `ui.cross` in
room-stage.js swaps the room's own state (spec, pieces, people, the rooms next door, the walker, the car's and the
street's doors, the bar's name, the set) and keeps the pane, the canvas, the GL renderer and the view out, so the
last frame of one room stays up until the first of the next and nothing compiles again. A lift ride goes the same
way. A doorway in the same wall as an en-suite's door no longer reads as going into the en-suite: only the
en-suite's own width counts, and not while a doorway is being crossed. Shut doors are still plain wall. Stairs are
walked: see "Stairs" below.

Checked by the roomstage regress suite (a three-room building, its doorways, the walk through with
the real `north`, and a door a move gate refuses) and by check 10 in
[scripts/shapes/room-stage.mjs](../../scripts/shapes/room-stage.mjs) (every wall's doorway cut,
walked through and come back from, the window and the flat's door given way, a shut door left whole).

### Stairs: built

A building's floors join without a lift by a flight of stairs. It's authored once, on the room it goes up from, as
`flags.room.stair` `{ at: [u, v], climb, w }`: `at` is the middle of the bottom step in that room's own frame, `climb`
the wall you face going up (`left`, `right`, `front` or `back`) and `w` its width (0.8 to 3 m, 1.1 by default). The
room needs its `up` exit, and the room above its `down`, as any stair does in text. A stair with no flight authored
stays text, and the Stage leaves it out.

A spiral adds `spiral: 'left'` or `'right'` (which side of the frame's x its newel is on) and `r`, the radius of the
line walked up it (the Embassy lobby's is 1.3 m). Its `s` is metres round that line, so every number below holds for
it. It has to turn less than once, and about three-quarters is the most that leaves room to walk on at the bottom: past
that its top stands over its foot, and the walk can't tell which one you're on. Its well is a ring of short rectangles
(`wellBoxes`), railed on both edges above.

- **Numbers** (`flightOf` in room-layout.js). The flight rises the lower room's height, to the floor of the room above,
  which the plan stands on its ceiling. Each riser is at most 0.19 m and each going 0.27 m, so a 3 m room has 16 risers
  and a flight 4.05 m long. The floor above is its last step. `hole` is where the floor above is cut from, so nobody
  climbing has less than 2.05 m over their head; `cross` is where you go from one room to the other, about where your eye
  passes through the floor above.
- **Plan** (building-graph.js). The room above stands with its `flags.room.doors.down` `[u, v]` over the top of the
  flight; without one, its middle is. A room reached by a typed `up` or `down` and no flight, such as a lift the prose
  rides, can set `flags.room.floor_m`, its floor's height in metres over the entry's, so it stands at its model's storey
  instead of the next one: 17 Kerbstone Row's Crown Floor is at 42 m over a lobby 2.8 m high. A lift's landing can set it as well, where the
  model's storeys aren't the lift's 3.6 m: the car park roofs stand on their plate that way. The plan fails `stair_off_room` (the flight runs out through a wall of its room) and
  `stair_off_floor` (its well, or 0.6 m of floor past its top, isn't in the floor above). Both rooms get it as an opening,
  `kind: 'stair'`, in their own frame: the room below with `wall: 'ceiling'` and the flight on its floor, the room above
  with `wall: 'floor'` and the flight falling away from it (`y0` is -rise there). Each sees the other through the well,
  so each is the other's neighbour, drawn, furnished and with its people, and `nextDoor` on the server counts it.
- **Walking** (room-layout.js). The flight is a lane: a rail down each side and the end you can't step off (the top below,
  the foot of the well above), so you walk onto it from one end only. `groundAt` on it is the line up the noses, so the
  eye climbs smoothly; `baseAt` is each tread, for a figure's feet. Past `cross` it's `openingCrossed`, so the Stage
  sends the ordinary `up` or `down` once, as it sends a doorway's direction, and a refusal puts you back short of the
  line ("You can't get up the stairs."). A crossing carries where you stand and the keys you hold into the other room's
  frame, so you keep climbing. Typed, you arrive off the bottom step facing away from it, or off the top facing on.
  Residents plan their walks round the lane (`onFoot`), so nobody wanders up a flight and stands over the well.
- **Drawn** (gl/room-mesh.js). The room below draws the flight: treads with a nose over painted risers between two
  stringers, a plastered soffit, newels and two balusters a step down each open side under a handrail, and on a side along a
  wall a rail on brackets instead; its ceiling is cut round the well, which is cased in the trim. The room above cuts its
  floor round the well and stands a balustrade round it on the floor's edge, its long sides stopping where the flight's
  own rail has come up high enough to take over. The room above also draws the top of the flight, from `FLIGHT_CUT`
  (10.5 cm) under its floor up: GLASS cuts the room below off there when you're over it, so its rails can't come up
  through the floor. A ceiling's cove and beams stop at the well (gl/room-decor.js). The two are drawn together, so neither draws the slab every room has
  under its floor or over its ceiling, and the room below is drawn 1.5 cm short of the floor above, or its ceiling and
  the tops of its walls fight that floor.

Jolene's is the first: the bar's flight runs up its west wall from beside the street door to the Room Over the Kitchen,
which stands over the bar's west wall and the kitchen. The Embassy has three, lobby to fourth floor, all along the
building's back wall: each landing takes the flight from below at one end and sends the next up from the other, so its
middle, where the flats open, stays clear (`scripts/content/embassy-rooms.mjs`). The gate's rules check a made-up flight's plan, both openings, and
a flight off its room and a well off its floor; the roomstage regress walks a made-up building's stair with the real `up`.

A ship's ladder is a flight with `form: 'ladder'` or `'companion'` and a `pitch`: steep, climbed at a climb's pace,
through a hatch with a lid ([echelon-ladders.md](echelon-ladders.md)).

A way up or down with no flight goes by a stairs door on the wall (`flags.room.stairwell`,
[street-doors.md](../reference/street-doors.md#the-stairs-door-2026-12-26)), so every way in a walked room is drawn.

- **Stacked flights.** In a stairwell (the Yards' tenement, Tunstall Buildings) a landing's flight down lies right under
  its flight up. `groundAt` and `openingCrossed` take the one nearest your height, so pass them the height you're at, and
  each flight's end rail has a height range (`stackedAt`) so it doesn't stand across the other. Until 2026-12-28 neither
  was so: walking up one of those sent you down, and you couldn't step off the landing onto the flight down.

**People climb it** (built 2026-12-28, `actor-stairs.js`). Somebody who leaves by a flight is seen going up or down it,
a foot on every tread, instead of vanishing at its foot and turning up in the room at the other end.

- **The plan** (`stairPlan`): which foot goes on which tread and when, worked out once for a flight and a direction. The
  hips follow a smoothed line over the feet, the leg is solved to each tread, and the shoe clears the noses. Up is 1.8
  steps a second and down 2. Straight flights, spirals and ladders all go by it.
- **The pose** (`climber`): laid over the person's own walk inside `figurePeople` (gl/room-people.js), after the foot lock,
  with a gap from the walk sprung away as any change of clip is. Their stride shortens or lengthens over the last couple of
  metres so the right foot arrives at the first step.
- **The walk** (oneworld-people.js `flightWalk`): one walk joins the floor in one room, the flight, and the floor in the
  other. Both rooms work it out, and only one draws the body: `syncWalks` holds the second room's until the first's is
  done. If you change rooms while they're on it, `owStairCross` (freelook-view.js) carries them over, still on their step.
- **A ship's ladder** is climbed holding on: each hand on its own stile or rail, hand over hand, moving with the other
  side's foot (`climbHands`). Going down, somebody walks forwards to the top and then backs down, so the plan's two
  floor steps at each end swap feet and the last one at the top is short, or the elbows fold the wrong way.
- **Not done:** a hand on the banister of an ordinary stair, and somebody seen on a stair from another room, who is the
  crowd body on its plain walk at the right height, not stepping tread by tread.
- **Gates:** `scripts/shapes/actor-stairs.mjs` (the feet, shoes, hips and hands on every flight in `content/` and a spread
  more) and `scripts/client/stair-walk.mjs` (both rooms, both ways, one body throughout, you on every flight both ways,
  and you following, leading and meeting them on it; `--all` draws every flight). `__stairs.on = false` in the console is
  the old walk.

Still to come: a flight with a half landing or a turn (a straight flight is all there is, so a tall room's is long).

### 4. Drawing the next room: built

Every room one open doorway away is drawn, furnished and with whoever's in it: walls, floor, ceiling,
windows, its fitted parts and its furniture, with its own baked light, and its people as figures. It's
lit by its own lamps: the four nearest neighbours each give their two strongest, turned up to stand for
all of them, and each lights only inside its own room's box on the ground (`next` in gl/room-renderer.js), so a
room looks from the doorway as it does once you're in it. Its windows aren't lights until you are. Rooms further away aren't drawn; a doorway
out of a neighbour into one of them is the dim passage step 3 draws.

- **Payload.** `buildingView` in [client/shared/building-graph.js](../../client/shared/building-graph.js)
  is what a room's Stage gets from its building: its spec with its doorways, and `building.neighbours`,
  each neighbour's spec with its own doorways and the `at`, `face` and `floor` that `placeFrom` works
  out from the plan. The Stage draws the room you're in at the origin facing 0, so those numbers put the
  neighbour's walls in the same frame as yours. `walkPlans` is the plans for every ready building. The
  roomstage plugin and the Room Lab both call these two, so the lab can't draw a building the game
  wouldn't.
- **Mesh** ([gl/room-mesh.js](../../client/game/js/panels/gl/room-mesh.js)). The Stage builds each
  shell once when it opens, with `buildRoom` and the neighbour's own seed, so a room looks the same
  from inside and through a door. `withShells` adds their solid, glass and textured batches to the
  room's own every time the room's mesh is built (lights, a door, a turntable). It never adds a
  shell's view box, since the room's own is round them all. Its lamps go to the renderer apart, each
  frame (room-stage.js `nextLit`). A doorway into a drawn neighbour is a threshold across this room's wall (`joined`), and
  the neighbour lays the other half across its own.

- **Furniture and people.** `room_view` gives each neighbour its `pieces` and `people`, laid out as the
  plugin lays out that room when you're in it. While your Stage is open, the server sends you a room
  next door's `room_people` and `room_piece` as they change (`watchersOf`: everybody with the room
  open, and everybody next door to it). The client rebuilds a neighbour's shell when one of its
  pieces moves, and draws its people with this room's (`placeNext`). A seat's spot comes out of the
  neighbour's own layout, which is already in this room's frame. A standing spot goes through its
  `world()` and this room's `local()`, and a yaw the server sent in that room's own frame turns by the
  way it faces. They're tagged by name, but you can't talk to them or use their things from next door.
  A resident walking a route next door is shown where they're going, not walking there.
- **Furniture keeps out of doorways.** `keepClear` in `room-layout.js` keeps a doorway clear a metre
  into the room, so a piece laid out by the rules never stands in the way through. For that to hold,
  every layout of a room's pieces has to see its doorways: the plugin's `stageSpec` is the room's spec
  with them, and placing, stamping, `arrange`, the residents' routes and `room_view` all read it. Check
  10b in the room-stage gate furnishes a room with four doorways as full as `placeSpot` goes and fails
  any piece in a way through. With the doorways hidden from `placeSpot`, 4 of its 8 pieces landed in
  one.
- **What hangs on a wall keeps out of them too** (2026-12-29). Until then a television or a cupboard
  was tested against the doorways in the back wall only, so in a flat whose front door is in a side
  wall the set could hang across it. `overDoorway` and `overReader` in `room-layout.js` now test every
  wall, and a lock's reader. A piece staff placed by hand (`flags.spot_staff`) stays where it was put.
- **A home is laid out as a home** (2026-12-29). In a flat, a private room (`flags.private_to`) or
  anywhere else `roomSpecOf` marks `home`, `layHome` in
  [client/shared/room-home.js](../../client/shared/room-home.js) places the authored pieces that have no
  `flags.spot` together, not one at a time: the set on a wall with the sofa turned to it, the armchair
  and coffee table by the sofa, the kitchen in one run, the bed against a wall and away from the front
  door, chairs round their table. It tries several orders and keeps the cheapest one you can walk
  round. A flat with a studio `plan` keeps its plan. So give a home's piece no `flags.spot` unless its
  room's text says where it is, and don't run `room-settle.mjs` on a home: it moves pieces one by one,
  and it refuses.
- **The check** is [scripts/content/room-pieces.mjs](../../scripts/content/room-pieces.mjs). In every
  walked room it fails a piece across a doorway, in the way through one, over the glass, over a reader
  or in another piece. In a home it also fails a set nobody faces, a kitchen in bits, a table with
  no chair, and a bed or sofa left adrift. `--report` lists what staff placed by hand that breaks a
  rule, which it leaves alone, and a zone's name after it prints where everything in that room stands.

Doors aren't portals yet: a shell is drawn whether or not you can see it through a doorway. Six is
cheap enough that culling can wait. Check 11 in
[scripts/shapes/room-stage.mjs](../../scripts/shapes/room-stage.mjs) builds a landing with six
doorways through the real pipeline, so the cost is checked on every push. It fails if building the
landing and its six shells takes more than 2 s of CPU. On a desktop, six 4 m shells take 110 to 220 ms of CPU to build when the Stage opens, and adding them to the room's batches takes 16 ms each time the room is built again; nobody has measured a phone. It also checks that every
doorway meets its room's across one wall, that every room comes back through it, that no wall
of the rooms beyond stands inside the landing, and that the shells add to the batches whole. The
roomstage regress checks that a middle room's `room_view` carries the rooms either side, placed
across a wall from it.

Seen in the Room Lab (`tools/modelshop/room-lab.html`, which now reads `building` from
`/api/room-lab`, with `__labVia(zone)` to step through a doorway as the server would): from Voltage's
main floor you see the VIP mezzanine through the doorway in the back wall, floor, lamp and far window,
past a thick doorway; and from the VIP room, having come through, you're stood just inside that
doorway, looking back at the main floor. With each room's furniture from content and two made-up people in the VIP room (`__labNext` puts them there), you see through the doorway the VIP bar along its right-hand wall, one of them sat in a booth chair beside it and the other stood in the room.

### Baked ahead: the rooms past the next doorway (built)

A crossing used to freeze. `ui.cross` built the next room, every room round it and each person it hadn't drawn
yet in the one frame the crossing landed in. Measured in the Room Lab on a desktop: a furnished Solenne flat is 40
to 55 ms of `buildRoom`, a hall 14, a new material 5 to 35 ms to paint, and a close-up figure 180 ms the first
time its look is seen. Lift to a hall with three flats was 170 to 200 ms, and three new people another 600.

Now that work is done before you reach the door.

- **Kept meshes** (`room-stage.js` (deleted 2026-12-08) `bakedMesh`). A room's mesh is kept
  under everything it was built from: the spec, the pieces, the seed and the options. `reshell` and `roomMesh` ask
  for one and only build on a miss, so a piece that moved since costs one build and never draws a stale room. The
  kept mesh is never handed to `withShells`, which adds into the batches it's given; `roomMesh` copies it first.
  They're kept by size, 192 MB on a desktop and 48 on a phone, the oldest dropped first.
- **Built in a worker** ([room-mesh-worker.js](../../client/game/js/panels/room-mesh-worker.js), `bakeOffThread`).
  Baked on the main thread, each room ahead was 40 to 60 ms warm and 160 to 240 ms cold, run every 60 ms as you
  walked into a room, so every doorway was followed by a stutter. The worker builds the layout and the mesh from the
  spec and pieces and posts back only the fields in `MESH_FIELDS`, cut to length; the reply goes into the same kept
  meshes. A room asked for before its reply lands is built on the main thread as any miss is. A new field the Stage
  reads off a mesh goes in `MESH_FIELDS`, or a room baked ahead arrives without it.
(2026-12-08: the game no longer opens the Room Stage, and the server no longer sends `room_ahead` or `room_sky`; what follows is how the Stage did it, kept for the Room Lab.)
- **`room_ahead`** (plugins/roomstage `aheadPayload`). After every `room_view` in a building the server sends, for
  each room one doorway away, what that room's own `room_view` would carry: its spec and the rooms round it with
  their pieces and people. It calls `viewPayload` for it with `stamp: false`, so nothing is written, and what's
  baked is what the crossing asks for. The room's own pieces aren't sent twice, nor the room you're in. It's about
  10 KB for a hall with three flats, read off the furniture cache with no query.
- **The bake** (`S.ahead`, `runBake`). From `room_ahead` the Stage queues one job for each next room's mesh, each
  shell round it, each new material (`R.prepareTexture`) and each new person's figure, rooms first. On a first
  open the loading veil stays up until the queue is empty, so this is part of the loading sequence; `VEIL_MS`
  still caps it at 4 s. After a crossing there's no veil, so a job runs once you've stood still for a quarter of
  a second, and one every 300 ms while you walk. A crossing drops what's left and the next `room_ahead` starts
  again. A lift ride's `room_view` gets one too, so the landing's flats bake while the doors open.

With the bake done, the same crossings are 15 to 45 ms: copying the room's batches, adding the shells and the
upload. A crossing you reach before the bake finishes builds what's missing, as before. The roomstage regress checks
that a room sent ahead is the room the crossing then sends. The Room Lab feeds the Stage `room_ahead` the same way
(`__labAhead = false` leaves it out), and `__labVia` now crosses with the Stage open, as the game does.

### 5. Front door and street: built

The street door is a doorway like any other (`kind: 'front'`, its `to` the facade): cut in the wall
with a dark steel frame and walked through, which sends the ordinary move. When that move lands you
on the facade, roomstage answers `room_close` with `street: true` and emits `roomstage.street`;
the client holds the room still and up. plugins/freelook answers with `freelook_open` carrying a
`stand` of `foot: true`: the GLASS free camera on its feet, unleashed, at eye height, on the doorstep
facing out along `flags.entrance`. The room closes as the street takes the pane, and GLASS's own
loading veil covers the renderer coming up.

On foot you walk at the room's pace (`FOOT_PACE` in freelook-view.js, freecam's `pace`): 5.5 ft a second
and Shift 1.9 times that, so the front door doesn't change how you move. A vantage keeps freecam's own
ladder. On foot, every tile edge is a move (`watchFoot` in freelook-view.js): crossing one sends `move <dir>`,
one at a time, and `freelook_step` says where the server put you. With no answer in 1.8 s you're put
back inside the tile you're on. A facade's door is the edge between it and its doorstep, so walking
into the building sends its way in. If that room is a Stage, roomstage opens it stood in its street
door (`via` the facade) and the street view closes; if it isn't, the street view closes onto the room
text. A walk of more than 18 tiles re-centres the window under you. `O` or `✕` ends it, as
`freelook close`, which is how it's ended for staff too. Anybody can use it, not only staff: it shows the tile
you're on and goes where you walk.

The roomstage regress walks out of the Solenne's street door, checks the street opens on the doorstep
facing out, and walks back in.

A doorway between two rooms can be wider than a door: `flags.room.door_w` `{ <dir>: metres }` (up to 4 m) on either room
widens the opening that way, the wider of the two rooms' winning, so both sides cut the same one (the Gardens' 2.6 m portal
from its concourse to its stands).

A street door can be a pair of automatic glass doors: `flags.room.street_door` `{ kind: 'sliding', w }` on the
entry room widens the doorway to `w` metres in the plan and marks it `slide`. A glass wall a doorway runs into is
cut round it (`withDoorways`), so the lobby keeps its glass front either side, with a glass transom over an
aluminium operator box. The leaves are aluminium frames with a push bar and a frosted band, lifted out of the
room's batches (`slideLeaves`) and slid on the props layer as a car's doors are: they part when you come within
2.6 m and shut 1.4 s after you leave, and you can't walk through them shut. A room seen through a doorway keeps
them drawn shut. The Solenne lobby is the first; its door row's `flags.slides` makes the move text say so.

`{ kind: 'swing', w, trim, glass, monogram }` is an old hotel's pair instead: bronze-framed glass leaves with a
middle rail, brass push plates and kick plates, under a fanlight of glazing bars between fluted bronze jambs. They
open on the same distances and clocks as the sliders, but each leaf turns about its outer jamb into the room
(`hinge` and `turn` on the leaf; `liftDoorBatch` turns its positions and normals). From the street the leaves are
`swingPair` in glass/street-doors.js. The Embassy is the first (`scripts/content/embassy-rooms.mjs`).

The street outside is warmed while you're in the lobby. A GLASS view's first paints compile its shaders and build
its city, which is the loading screen. So a Stage in a room with a street door sends `room_street` a moment after
it's up; plugins/roomstage (`roomstage.warm`) finds the doorstep and plugins/freelook (`roomstage.streetwarm`) sends
the same `freelook_open` it would send on the way out, marked `prewarm`. The client builds that view hidden over
the pane (freelook-view.js `warmHolder`), paints it until its veil has gone and rests it; it takes no keyboard,
no seat ladder and no weather, and `isFreelookActive` doesn't count it. Walking out, the real `freelook_open` for
the same doorstep wakes it (`wakeWarm`) instead of building another, and the room's last frame is laid over the
pane and faded out (`closeRoomStage(..., { fade: true })`), the street showing through its glass first. The Stage
closing any other way drops the warm view. A phone doesn't ask for one.

### The street door from both sides: built, not yet seen in a browser

**Out without a load.** Three more ways into a lobby now leave a street ready behind its doors. Walk in off the
street and the view you came from is put to sleep, not closed (`parkFreelook`, on `freelook_close` with
`indoors`), and walking out wakes it on whichever doorstep the server names (`reseat`). Come down in the lift
and the Stage asks for the street as the doors shut on a ride to floor 1 (`S.warmOnRide`); the server answers
from the building's entry room whichever room asks. Open the Stage one doorway from the lobby and it's warmed
under that veil; anywhere else in the building the veil only fetches the renderer. If none of that happened,
the room stays up, held still, while the street is built behind it (dispatch.js `freelook_open`), for 8 s at
most. The page keeps its seat rung across the door both ways (`keepSeatRung`).

**In without a blank.** Walking in, the street's last frame stays over the pane (`.fl-cover`), fades to black, and the
Room Stage's loading veil comes up out of the black (glass-veil.js `preVeil`, from freelook-view.js `coverPane`) with
the building on it: its name, the room, its street and region, and the first sentence or two of the facade's own
description (`entryCard` in plugins/roomstage, sent as `place` on each street door and as `entry` on `room_view`). When
the room has drawn a frame the veil runs its bar to the end and all of it fades. Typing `room` or pressing the Room
button puts the same veil up as the command goes, before the server has answered or the Stage's module has loaded
(dispatch.js `roomOpening`), and the Stage takes it over where it stands; it's only put up where the button is lit.

**A dark door.** `flags.room.street_door.dark` shows black behind the doors from the street instead of the lobby: no
portal, a black fill in the opening, and the glass a shade of its tint. The Embassy's is dark, so its doors part onto
nothing and the step through is into the dark the veil comes out of.

**Opened by hand.** `hand: true` on a swing pair keeps it shut from inside: it doesn't part as you come up. Facing it
within reach, the card offers Open the doors (F), and they stand open while you're near and shut a beat after you've
gone; walking into them shut holds you and says how to open them. Come in off the street, they swing shut behind you
once you're clear of the leaves. The Embassy's are; Screw It's, the Meridian's and the Gardens' still open themselves.

**The same hands.** On foot the keys are room-walk.js's: WASD, Shift to run, C or Ctrl to crouch, Q and E to
turn at the room's rate, a drag to look at the room's rate, the wheel 6% a notch. The camera's speed ladder,
lift, roll and held pointer aren't bound on foot.

**Walls and doors.** On foot, mass is solid: `footBlock` asks `groundObstructionAt` at eye height, with a
body's width, and slides along what it meets. A building with a Stage is entered only from its doorstep,
inside its doorway, with its doors apart. `streetDoorsNear` (plugins/roomstage) sends each such building's
facade tile, edge and door width with the on-foot window. The client reads the doorway off the model's own
mass (`doorway`: the front wall, the gap between the jambs, the lintel) and hands the renderer two leaves a
frame (`v.streetDoors`, glass/street-doors.js), which part at the lobby's 2.6 m and shut 1.4 s after you go.

**Bringing a building into this.** Its arm leaves the doorway empty: jambs and a lintel as mass, a frame, and
one pane for the lobby seen through it, with no leaves of its own. The Solenne is the first. After editing
the arm, `npm run lite:bake`.

An authored model does it the same way; the Embassy's (content/building_models/embassyhotelbar.json) is the
example. The door comes down to the pavement between two cream jambs standing proud of the plinth, under a
lintel, with a marble step and the runner on it, and a `windowBay` door for a cab driving past. ⚠ The parts
are in absolute tiles (`scale: 'abs'`): the wall they stand on is clamped at 0.44 whatever the tile's
footprint, so parts scaled by `fh` stood in front of it with a gap behind, and a door scaled by `h` is a
fraction of the building's height, not a person's. A step lower than a kerb (0.011) is stood on, not
measured (glass/doorway-measure.js). On foot the lobby shows through the doorway (one-world-interiors.md,
the street door as a portal), painted from its baked picture until its mesh is in, so run
`npm run lobby:bake` after changing how the lobby looks. A swing pair can have `fanlight` (a glazed fan over
the leaves) and `runner` (a carpet's colour, laid from the threshold out across the pavement).

### The view out, placed in the world: built

A room on a walk looks out from where the building puts it. `room_outlook` (and `room_view`'s `place`) carries
`frame`: the entry room's front wall as seen from this room (`placeFrom`), the tile edge the street door is on
(the facade's `flags.entrance`), and this room's floor in metres (a lift car's is the floor it's open on). The
client (`inBuilding` in room-view.js) stands the entry room's front wall on the tile's street edge and every room
where the plan puts it from there, at its true height, capped at the GLASS model's top. The walk moves the eye by
true metres, so the city slides past the glass as you cross a room. The eye never leaves its own tile, since only
that tile's building is taken out of the view. That tile is paved (`concrete`) where the building was: a city biome's
bare ground is drawn as turf and grows trees, so a lobby looked out over a lawn, and now and then a tree, where its own
building stands.

One GLASS view serves a whole building. Starting it costs seconds (a worker loads the renderer and builds its
tables), so a Stage that closes onto the next room of the same building parks its view (`parkView`), the next
Stage adopts it and `place` moves its eye: a doorway, a lift ride or `room` again costs no reload. A parked view
nobody takes in 15 s is stopped. The loading veil waits for one paint of the city, not nine, and not at all in a
room with no glass; after 4 s the room shows anyway.

The room text under the Stage is rewritten on every look, and `setAreaPane` used to replace the pane wholesale,
taking the Stage with it: a lift's arrival text left the pane blank with the Stage still running on a detached
canvas. It now lifts the Stage out and puts it back. After a reconnect with a Stage up, the client sends `room`
again, since the server's viewers are RAM and a restart forgets them.

### 6. Authoring

A building needs, per room: a `flags.room` spec and its door offsets. The lint in step 1 lists every
building with its missing specs and broken doors, so the work is visible. The Studio gets a plan
view later.

## What it costs

- **Server:** one more `room_people` per neighbouring room while a Stage is open. No awaited query
  on a move; the graph and plan are built from RAM.
- **Server:** one `room_ahead` after each `room_view` in a building: a `viewPayload` for each room next door, from
  RAM, about 10 KB on the wire for a hall with three flats.
- **Client:** shells for the rooms one door away. A landing with six doors is the worst case, and
  is what the perf bench measures.
- **Client memory:** the kept meshes, up to 192 MB of vertex data on a desktop and 48 MB on a phone.

## Order of work

| Step | What changes | How it's checked |
|---|---|---|
| 1 | The building graph and its gate: readiness, bent doors, a walk with no way out (built) | `scripts/content/building-stage.mjs` in the content gates |
| 2 | `buildingLayout`, with Voltage as the test building (built) | The same gate: no overlap or mismatch, and the plan comes out the same read backwards |
| 3 | The walker crosses any door with `move <dir>`; the Stage stays open in the same building (built) | Regress: walk through, and a refused door sends nothing; room-stage gate check 10 |
| 4 | Neighbour rooms drawn through doorways, furnished and with their people (built; portal culling to come) | room-stage gate check 11: a six-doorway landing, lined up and under 2 s of CPU |
| 5 | Front door to GLASS on foot, and back (built) | Regress: out of the Solenne's street door onto the doorstep, and back in |

What comes after step 5 is one-world: the rooms drawn in GLASS itself and the Stage retired on a desktop. Its plan, phases and feature table are in [one-world-interiors.md](one-world-interiors.md#the-conversion), not here.

## Open questions

- Do neighbouring rooms' sounds come through the door (SIREN's buses), or only what you can see?
