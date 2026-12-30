# Street doors: from the street into ROOM

> **Status: built (2026-11-16).** Every building with a Stage has one street door, drawn by one module whatever the
> building, fitted to the doorway its own model drew, with nothing of the model's still door showing round or through
> it. Six kinds of door. Gate: `scripts/shapes/street-doors.mjs`.

When you walk up to a building with a Stage in the street view on foot, F opens its door, the
lobby shows through it, and you walk through: the step is the ordinary `move <dir>` into ROOM. This doc is how that door is
placed, drawn and dressed, and what a new building needs to get one.

## The parts

| Part | File | What it does |
|---|---|---|
| The kinds and the look | `client/shared/street-door.js` | `DOOR_KINDS`, and how a room's `flags.room.street_door` names a kind (`streetDoorKind`), cuts the plan's doorway (`glassDoorOf`) and dresses the door (`streetDoorLook`). Server, plan and renderer all read this one file |
| The doors near you | `plugins/roomstage` `streetDoorsNear` | Each Stage building's door: its tile, edge, width, kind and look, sent with the map window |
| The doorway a model drew | `windshield.js` `markDoorway`, `markDoorwayAt`, `captureDoorways`, `doorBayAt` | Whatever draws a doorway records it; `doorBayAt` runs a tile's arm once to collect it |
| Fitting the door to it | `glass/doorway-measure.js` `measureDoorway` | Where the door stands, how wide and high, and the planes its leaves and backing stand in |
| Walking and opening | `freelook-view.js` (`doorway`, `footBlock`, `doorLeaves`, `doorShift`) | The doorway holds you until the door's open; the rooms behind it are moved to stand behind it |
| Drawing it | `glass/street-doors.js` | The backing, the leaves by kind, the runner, the frame for a door with no doorway of its own |
| The room through it | `gl/interiors.js` portals, `windshield.js` `streetPortals` | On the GPU, the building's rooms drawn through the doorway |

## One door, not two

A building's model draws its own still door, which is what you see from a cab or the air. On foot the moving door is
drawn over it as decals. Three things keep the model's door from showing round or through the moving one:

1. **The doorway is the model's own.** `windowBay` doors (authored or the kit's) and `drawEntrance` record
   themselves; an arm that draws its doorway by hand calls `markDoorway`. So the leaves fill exactly the opening the
   model drew: its centre along the front, its width, its threshold and its head. Without that, the door was fitted
   to the mass, and where an arm has no jamb mass it came out twice the room's width at the tile's middle: Screw It's
   1.2 m door was drawn 3.6 m wide, half a tile from its real door.
2. **The opening behind the leaves is always filled**, on the doorway's `back` plane, which stands in front of the
   model's glazing and leaves and is pulled toward the eye: by the room itself where the GPU draws it through the
   doorway (`portals`), otherwise by a backing card (the lobby's dim, the last still of the lobby, or black for a
   `dark` door).
3. **Leaves that swing in are projected onto the leaves' plane** along the line from the eye: the same place on the
   screen, but in front of the backing in depth. A swung leaf behind the plane was hidden by whatever filled the
   opening.

**Which doors show their rooms is one function**, `doorRooms` in `glass/street-doors.js` (2026-12-16): the portals, the
backing and the street's build worker all ask it. The build worker holds no rooms, so it used to paint the backing over
doorways that had a room behind them, and Hostel Takeover's open door was a slab of colour. It now goes by the `rooms`
flag `doorLeaves` puts on each door. While a lobby's mesh isn't up yet, the doorway is filled with a soft dim.

A door the model drew no doorway for (`fit: 'room'`) gets a frame of its own, jambs and a head in the trim colour, so
it's set in the wall rather than floating on it.

## How the doorway is resolved

`measureDoorway` tries, in order:

1. **`model`**: the model's recorded doorway on the front face (`doorBayAt`), the one nearest `street_door.cx` if it
   records several (Golden Goose Gardens has six glass doors). It must be tall enough to walk through (1.7 m); a
   building drawn to its own scale can have a doorway under a metre, and that one isn't the street door.
2. **`mass`**: jambs and a lintel measured in the captured mass, believed only when the gap is 0.6 to 1.6 times the
   room's door width and the lintel 1.9 to 7 m up.
3. **`room`**: the room's own width (`street_door.w`, or the opening the plan cut) on the measured wall, with a head
   of `street_door.h` or 2.4 m.

`node scripts/shapes/street-doors.mjs --list` prints each Stage door's fit, width, height and place along the front.

The rooms behind the door move with it: `doorShift` hands `interiorRoomsOf` the step from where the plan puts the
street door (the middle of the tile's street edge) to the doorway's middle and its `back` plane, so the lobby is
seen through the door and not beside it.

**A door meets the ground (2026-12-25).** A model can record a doorway that starts in the air, or over a step too tall to
climb. `measureDoorway` brings the leaves down to whatever you'd be standing on (`SILL_M`, `STEP_OUT_M`, `sillOver`), and
on the door's own tile a mass no higher than its sill is something you walk up onto, not a wall (`porchTopAt` in
freelook-view.js).

**Getting to it.** A walker is a round body 0.27 m in radius against the buildings (`BODY_ROUND`), so you slide round a
porch post instead of catching a corner on it. A door wider than a tile is worked from any tile it fronts, at the part
nearest you (`frontOf`). If a shopfront or a canopy is drawn across a door, the kit has usually taken a low plinth for a
shop: decline its `ground` section for that type in glass/derived-kit.js, as the police station and the boathouse do.

## Giving a building a street door

**Content.** The entry room's `flags.room.street_door` (see [flags-keys.md](../flags-keys.md)):

| Key | What it does |
|---|---|
| `kind` | `sliding`, `swing`, `single`, `glasslock`, `revolving`, `grille` or `hololock` (below). No kind is `hololock`, or `grille` with `bars` |
| `w` | The door's width in metres, 1.2 to 3: the opening the plan cuts in the room's wall, and the street door's width when the model has no doorway |
| `h` | The head in metres, when the model has no doorway to read it from |
| `cx` | Tiles along the front: which of the model's doorways it is, or where it stands when the model has none |
| `hand` | A hinged glass door that stays shut from inside until F opens it |
| `glass`, `trim` | The glass's tint and the metal round each leaf, `#rrggbb` |
| `monogram`, `handle` | One or two letters on the pull plates; `handle: 's'` a cast S pull on a sliding pair |
| `leaf`, `bars` | The colour of a steel leaf (`mech`, `vault`, the stiles of a `glasslock`); `bars` makes it a grille |
| `fanlight` | A glazed fan with bars over a hinged pair |
| `crest` | `solenne`: a glass hololock with the Solenne's sunrise and lettered plate |
| `runner` | A carpet's colour, out across the pavement with a gilt edge |
| `dark` | Black behind the doors instead of the lobby, so the step in is a step into the dark the loading veil comes up out of |

**The model.** Nothing, if its door is a `windowBay` with `door` (authored detail or the kit's) or `drawEntrance`.
An arm that draws its doorway by hand adds one line where it draws it:

```js
markDoorway(F, x, wall, half, sill, head, front)   // F the arm's frame; wall the plane the door is in, front the reveal's face
markDoorwayAt(a, b, f, sill, head)                  // the same from world points, for an arm with its own frame (the Coliseum)
```

The Solenne, the Meridian, the Coliseum's Gates C and D and Golden Goose Gardens do this. `markDoorway` records nothing
outside a door capture, so it costs a frame one test.

**Check it** in the Modelshop: `__interiors({ zone: '<entry room>', outside: true, open: 0.5 })` stands you a tile out
from the door with the rooms drawn through it; `door: { kind: 'revolving' }` tries another kind, `mass: true` ignores
the model's doorway. Then run `node scripts/shapes/street-doors.mjs`.

## The kinds

| Kind | Leaves | Opens | Example |
|---|---|---|---|
| `sliding` | a glass pair sliding into the jambs | on F | the airport, the marina, the Solenne |
| `swing` | a glass pair in metal frames, hinged at the jambs, turning in | on F | the Embassy, the Meridian, Screw It |
| `single` | one glass leaf across the opening | on F | |
| `revolving` | four glass wings on a post in a drum of curved glass under a round canopy, turning while you're at it | always passable while near | |
| `grille` | a steel folding gate that is the door | on F | the works |
| `glasslock` | the glass hololock: a sliding pair in bulletproof glass, below | on F, unless locked | every glazed shop and lobby door: O'Toole's, Ration Nine, the Solenne |
| `hololock` | the plain steel hololock pair, the one a flat's door is indoors, below | on F, unless locked | Tunstall Buildings |

## The glass hololock (2026-12-06)

Every glazed door that opened (`sliding`, `swing` and `single`) is now a `glasslock`: `streetDoorKind` turns those three
kinds into it, so content still naming them gets it, and `doorForType` gives it to the people's doors by trade. The
revolving doors stay as they are. It's the hololock's steel pair made mostly of glass: a steel stile at each jamb, a head
rail and a kick plate, and five bands of laminated glass in steel rails. Each band ends in a steel tongue with the lock's
light let into it (red locked, teal not, as `LOCK_HUE` indoors), and the bands step past the middle in turn, the left
leaf's on the even bands and the right's on the odd, so shut the leaves interleave like fingers. An amber band at hand
height stands for the steel pair's hazard band. A fixed steel rail fills the doorway from the leaves' tops to its head, unless there's a
fanlight; the strip was open to the room until 2026-12-29. From the street it's `glassLockPair` in `glass/street-doors.js`; inside,
`slideLeaves` in `gl/room-mesh.js` draws the same pair, and its panes go on the renderer's see-through `doorGlass`
layer (`setDoorGlass`) so they're glass and slide with the leaves.

`crest: 'solenne'` on the street door (the Solenne's lobby) is the fancy one: black lacquer and gold, the Solenne's
sunrise etched across the pair (a gilt half sun on a stepped horizon, gilt and frosted rays, a ring) split down the
seam so each leaf takes its half as it opens, and a gilt plate lettered SOLENNE in place of the amber band.

## Styles by place (2026-12-30)

What a sliding door is made of goes by where its building stands, on the street and on every door inside it. The table is
`client/shared/door-styles.js`, read by the street's leaves (`styledLeaves` in `glass/street-doors.js`), the pair in each
doorway indoors (`gl/room-lock.js`) and the frame round a street door from inside (`gl/room-mesh.js`).

| Style | What it is | How it opens | Where |
|---|---|---|---|
| `steel` | the hololock and the glass hololock below | parts | anywhere that says nothing |
| `timber` | planks and strap iron; glazed, six lights over a planked foot | parts | the Reach, Jolene's |
| `scrap` | welded plate with teeth that mesh | parts | the Scarletwastes |
| `bulkhead` | a pressure door in two halves | up and down | Terminus |
| `plate` | one leaf of bolted plate on brass | to one side | Deadwater |
| `deco` | black lacquer and brass | parts | Halcyon Fields, the glasshouse district |
| `shutter` | a roller shutter with a hazard foot | up, into its box | Ashway and the slums |

- **Which one.** `flags.door_style` on the room or anything it stands in, nearest first; then its region's `regions.doors`,
  `{ style, districts: { <district id>: style } }`; then `steel`. `specOf` in `plugins/roomstage` puts it on the room's
  spec as `door_style`, and a cell carries it as `ds` for the people's doors. A `crest`, a `vault`, a `grille` and a
  revolving door keep their own look.
- ⚠ **Nothing swings.** A leaf goes along its own plane (`way`, `dist`), and `slid` holds it at the edge of its doorway as
  it goes, so it never shows past the opening. A part stands under 4 cm proud, or it comes out through the plaster.
- **A new style** is a row in `DOOR_STYLES` and a function in `BUILD`. `street-doors.mjs` draws every one glazed and not,
  shut, half and open, day and night, and `interiors-smoke.mjs` fails a leaf that leaves its doorway, a hinge, and a
  region or zone that names a style there isn't.
- **See one** in the Modelshop: `__interiors({ zone, locks: 0 })` draws a room's inner doors, 0 open to 1 shut.

**A new kind** is a row in `DOOR_KINDS` (`leaves`, `glass`, `auto`, `move`) and, if its `move` is new, a function in
`street-doors.js` beside `slidingPair`, `hingedGlass`, `foldingGate` and `revolving`. Draw every quad through `Q`,
which projects it onto the leaves' plane, with a `layer` for what stands in front of what. The gate draws every kind
shut, half and fully open, day and night, with and without the room behind it.

## The steel hololock (2026-12-08)

`hololock` is the steel pair every door is indoors (`gl/room-lock.js`), on the street: grey steel slabs with a
raised plate, a kick plate, the amber hazard band at hand height and the lock's light in the seam, red locked and teal not.
It has no glass, so the plan cuts it as an ordinary doorway and the room draws its own steel pair inside. It's
`hololockPair` in `glass/street-doors.js`. Since 2026-12-28 it's also what a door gets when nothing says otherwise, and what
the people's doors get on flats, bars, clubs, gyms, churches and the police (`doorForType`). Those had `plain`, one
painted leaf that swung in, which is gone. No street door swings now, and the gate fails one that does. Give the street link a hololock door row too, or there's no lock behind the
light: Tunstall Buildings' is `door_basic_zone_district_900_905_in`, left unlocked so people can come in to ask about a flat.

## Seen from any side (2026-12-05)

A door is still decals, but every part of it is now solid:

- **Clipped at the eye, never dropped.** `emitDecoFill` sends a quad only when every corner is in front of the walker's near distance, so a leaf you walked up to or past went whole the moment one corner came by your shoulder. `Q` cuts each quad where it crosses `NEAR_CUT` (`clipNear`) and sends the part in front.
- **A thickness on everything.** `boxer(pt, sees, Q)` draws a bar in a leaf's own frame as a box: the edges that face the eye, shaded by which way they face, then the face toward the eye. The sliding pair's frames, the mechanical pair, the painted leaf (each piece of wood round its light, so the light has a reveal), its beading, hinge knuckles and lever, the grille's bars and a `fit: 'room'` door's jambs and head are all boxes, so no door goes to a line edge-on.
- **Glass that reads as glass.** `glassPane` lays two faint sky-lit streaks over a pane, brighter by day, so a clear door shows it's there and stays see-through. A painted leaf's light, the grille's gaps and every glass leaf show the room (or, from inside, the street).
- **A threshold** under every door: a metal sill plate a couple of centimetres proud, from just inside the leaves to the face of the reveal.

- **From inside, the lobby's doorway frames it (2026-12-08).** The cull for a far or behind-the-eye door measures from the doorway, not the tile's middle, which is behind you in the lobby: every street door had gone from inside. Seen from the room side, the leaves aren't pulled toward the eye, stand 7 cm out into the wall's depth (`IN_BACK`) and run down to the street, so the lobby's own wall and floor frame them where the model's doorway differs from the room's (the Clone Facility's is 1.87 m wide on a 0.57 m plinth, its lobby's 1.4 m at street level). What's past the room's own opening is cut away on the line of sight (`sightSides`), since the decal pass's slope-scaled bias brought thin tops and sills out through the wall as lines.
- **From inside, the leaves are the room's own size (2026-12-30).** They used to be the model's, so a pair wider than the room's opening ran on behind the plaster and met the frame half way across a stile. Now `streetDoorOf` hands over the room's opening (`w`, `headZ`) and where its own leaves would stand (`leafZ`, `frontLeafOf` in `gl/room-mesh.js`), and the pair is drawn to that with 6 cm under each jamb (`IN_LAP`). The frame round it is the mesh's: a jamb 7.5 cm wide each side and a slim head over the opening and no wider. It was a box that ran half the door's width out along the wall each side, over the windows. `interiors-smoke.mjs` measures the head.
- **And cuts it, at the jambs and the head (2026-12-26).** The leaves filled the doorway the model drew, which can be far bigger than the room's: 7 m high at the Coliseum's gates C and D against 2.05 m inside. The plaster hid all of a leaf but its thin bars, which the decal pass let through as lines on the wall. So from inside each quad is cut on the line of sight past the room's own opening, `w` wide and `headZ` high (`frontHeadOf` in `gl/room-mesh.js`: the door's head, its fanlight, or the glass over it). `street-doors.mjs` check 4 holds it.
- **A gate off its tile's middle has to record itself.** The Coliseum's main gate and its Bleachers gate recorded nothing, so their doors stood at the tile's middle: the Bleachers' on a blank corner 5 m along from its gate, the main one half across its portal. A door fitted by `mass` passes the gate even so, so look at a new one from the street.

- **Whole in the last stride (2026-12-27).** The leaves and the room behind them are drawn pulled toward the eye, and with your own body not drawn, as on a phone, the near plane stood 30 cm out and cut both away: the doorway was the model's bare wall until the server had let you in. Within 1.5 m of a street door it comes in to 5 cm (`DOOR_EYE` in freelook-view.js), as it always has with your body drawn. `door-sight.mjs` holds the distances.

Arriving by the room button now stands you 1.6 m in from the door (`owClearOfDoor` in freelook-view.js), clear of a leaf that swings in.

## Opening it

No street door opens by itself, from either side (a revolving door has nothing to open). F opens the one you're stood at
and does nothing else: you walk through it, at your own pace, in or out. F from outside used to send the step in as well,
which carried you up to 2.6 m at about twice walking pace. From inside, the door is open to walk out of
(`owStreetDoorUp` in freelook-view.js) if F opened it, its row stands open (`held`, below), or it's a depot's roller
that's up.

A shut door stops you 0.8 m from its leaves, from either side (`SHUT_STAND` and `nearShutDoor` outside, `OW_SHUT_M` in
`insideBlock`). At a body's width, 0.3 m, the leaves filled the view, and from outside you were already past the mark
that takes you in, so F alone carried you through. The funnel that turns you toward a doorway's middle works only at an
open one: at a shut one it slid you along the front to the leaves.

The door you've just come out of doesn't take you back in until you're clear of it or have turned round: a third of a
metre back toward it from the furthest you'd got is turning round (`outOf`, `OUT_BACK` in `watchFoot`). Until 2026-12-24
only being clear counted, so out and straight back in walked you into the building's empty shell.

A depot (`mark: 'bay'`) works the same way: F raises the roller, and you walk under it into the yard's room with no cover.
Its room is moved to stand behind its own door by `doorShift`, and the shed is drawn until you're past the room's front
wall. 
**A door waits for its room (2026-12-25).** The rooms of a building come from three tiles out, and the entry room's mesh
is built from 1.8 tiles (32 m), so it's nearly always ready before you are. When it isn't (you've just logged in beside
the door, got out of a car at it, or the phone is slow), F's press is kept and the leaves part when the room is built
(`roomOwed`); at a door already standing open you're held at the glass. After 4 s (`DOOR_ROOM_WAIT_MS`) it gives up
waiting and the "ENTERING" cover goes up as it used to.

**The gate is a walk.** `scripts/client/door-walk.mjs` holds W and presses F at every street door, straight on with the
room 1.5 s late and from each side, in and out again, and fails on the cover, a jump of the eye, a standstill or anything
in the way. `--only <zone>` walks one door.

## Locked doors

Every street door opens to F unless the building's front door is locked. `plugins/freelook`
`doorsWithLocks` marks each door it sends `locked` when `frontDoorOf(facade).lock_state` is `locked`, and `mine` when
the lock is on a home the player controls (`playerControlsDoor`), and `hack` and `noun` as roomstage `locksOf` gives
a door indoors. A locked door stays shut and holds you. The move gate is still what decides who gets through, for
players and NPCs alike (`ai-behaviour.js`: an NPC passes the front door of the building it lives or works in).

A door somebody opened by hand (`open <dir> door`) is sent `held` and stands open until it's closed. A shop that's
trading also has its row open, but with `_openForTrade` set (`plugins/commerce` `workDoor`), so it isn't `held` and its
leaves are drawn shut.

**The same controls as a door inside (2026-12-05).** Stood at a locked street door (`footDoorNear`, F's own test),
`freelook-view.js streetLock` puts up the card a locked doorway has indoors, its lines from `shared/room-locks.js
lockActs`: Unlock, and Hack (2) where the lock can be hacked and isn't yours. The prompt reads "F to unlock" as it
does inside. Each line is the typed verb toward the building (`unlock door south`), which `doorCandidates` resolves
to the facade's front door. Before this F at somebody else's locked door sent a step for the gate to refuse, and
there was no Hack outside at all. An unlocked door has no card unless the lock is yours: F opens it.

**Locking up (2026-12-25).** At an unlocked door whose lock you hold (`mine`, or staff) the card is Open and Lock, from the
street and from inside; inside a door that's locked and lets you out it's Open and Unlock. Open is F's: it parts the leaves
and leaves the row as it is. Until then a street door had no card from inside at all, so the only way to lock a shop was to
type it.

A lock worked by hand (`door.sfx` with `lock` or `unlock`, and `hololock.breached`) sends whoever's on foot within
the window `freelook_doors`, the street doors that changed with how each lock stands (`plugins/freelook
streetLockChanged`), so F opens the door you unlocked at once rather than after your next step. A shop
locking up or opening sends the same (`shop.doorWorked`, `plugins/commerce`). Doors that change together, as when many
shops open on the hour, go out in one message. A rent lapsing waits for the next window, as the Room Stage's sweep
used to.

## People on the street

Somebody going into or coming out of a building on the street feed uses the same door. `glass/npc-doors.js`:

- **The front, and only the front.** The server only forwards a mover into a facade from the tile its
  `flags.entrance` faces, so `windshield.js doorwayDir` takes only a neighbour whose `ent` faces the tile they left.
  No front facing them, and they fade where they stood. Nobody walks into a flank or a back wall.
- **The model's doorway.** The door is `doorBayAt`'s, the one the street door on foot is fitted to, and they walk
  to its middle. A model that records no doorway is measured off its mass at the front's middle and drawn with a
  frame of its own (`fit: 'room'`).
- **A door for the building's type.** `client/shared/street-door.js doorForType` picks the kind and look by trade: a
  tower's lobby revolves, a clinic or a terminal has an automatic pair, a shop one glazed door, a hotel or a bank a
  brass pair with a fanlight, a flat or a bar a painted leaf (a flat's colour by its tile), a works a grille. It's
  drawn by `drawStreetDoors`, so it's the same quality of door as a Stage one.
- **One door.** Where somebody on foot already has the building's Stage door, the person going through opens that
  door (`npcDoorsOnto`) and nothing is drawn twice.

Gate: `scripts/shapes/npc-doors.mjs` (`--list` counts the doors by kind and fit). About half the fronts in the
snapshot are fitted to a recorded doorway; the rest are measured, and recording their doorways is the way to
improve them.

## The stairs door (2026-12-26)

A room with a way up or down and no flight of stairs drawn for it (`flags.room.stair`) has a stairs door: one leaf on a
wall, with a STAIRS sign that shows which ways it goes. Before it, 86 ways in 64 rooms could only be typed.

```json
"stairwell": { "wall": "right", "at": 1.5, "w": 1, "finish": "steel" }
```

- `wall` is `front`, `back`, `left` or `right`, and `at` is its middle along that wall, in the room's metres.
- `w` is 0.95 m if it's left out. `finish` is `steel` (the default), `bronze`, `walnut` or `paint` (the room's trim).
- `sign: "side"` puts the sign beside the handle where a beam or a shelf is over the door. `label` changes its word.

**One door a room.** It serves the way up and the way down, so there are never two doors side by side for one stairwell.
The card lists each way by the name of where it goes ("Up: Floor 4 Landing"), F takes the first and 2 the second.

**It can lead into another building.** Blackdamp's Listening Hall has a ladder door up into the Mast House, which is a building
of its own. The door carries where it goes and that room's name, and the 3-D view follows you there.

**It isn't a doorway.** Its opening has `kind: 'stairwell'`, which `doorwaysOf` leaves out: the wall isn't cut, nobody
walks through it, and the next room isn't seen through it. The leaf swings away from you into a dark panel.

**Going through it** (freelook-view.js `owStairsGo`). You step up to it, it opens, the picture goes dark, and the typed
`up` or `down` is sent. The rooms behind it are built from 3.2 m away (`owStairsNear`), so the dark is about a second,
a little more for a long climb. You come out at the stairs door of the next room, facing in. A typed `up`, or an answer
slower than two seconds, comes up out of the dark in the same way (`owStairsCome`). A move the server refuses brings the
picture back where you stood.

**Locks.** A way with a real lock on its door row (`lock:*`) goes out in the room's `locks` with `stairs: true`. The door
gets a reader and a hologram on the wall beside it, with Unlock and Hack, and the leaf stays shut until the lock gives.
A door row with no lock tag needs nothing: the stairs door is already a door.

**A room with no 3-D behind it**, such as a utility basement or a roof, ends in the dark: the view closes and the text has
you. Coming back up it opens again at the door you left by (`roomstage.textroom`, plugins/freelook).

**Fitting one.** `node scripts/content/fit-stair-doors.mjs` lists every walked room with a way that nothing draws, and
`--write` puts a door where it stands clear of furniture, doorways, signs and lights, without moving a piece. `--check`
runs in the content gates, so a new room with an undrawn `up` or `down` fails there.

## Not built

- ROOM's side of the door is still the plan's: a `single` or `revolving` street door is drawn inside as the plan's
  hinged pair or sliding pair.
- The doors a model can't record yet are fitted to the room (`fit: 'room'`) and listed with their reasons in
  `ROOM_FIT_OK` in `street-doors.mjs`; any other fails the gate on it.
- The open fronts (the truck yards, the Threshold and Outskirts hangars, the Reach hangar and the impound lot) have
  no street door: there's no wall to hang one in. Their rollers are `bayWalk`'s
  (above). The Echelon has none either; you board her up her ladder from the pier, by swimming to the stern or by
  helicopter.
- From a vehicle the model's own still door is what you see; the moving door is drawn only on foot.
