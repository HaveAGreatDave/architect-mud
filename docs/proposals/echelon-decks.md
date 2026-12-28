# The Echelon's decks

**Status:** phases 1 and 2 built (2026-11-22): her true size, the hull table, hull-shaped rooms in ROOM, the deck plan fitted to the model, the suite's hidden boudoir door, and her rooms walked in one-world on the moving ship (not yet seen in a live game). Phase 3, the model detail pass, is design.

Cyd's yacht was a 15 m model with ten box rooms on a made-up grid. You couldn't stand under her decks, the helipad was smaller than a helicopter, and the rooms had no relation to the hull. This makes her rooms sections of the ship you see from outside.

## Her size

`client/shared/yacht-hull.js` is the one table. GLASS draws her from it (`drawYacht`), the helicopter lands on it (cockpit.js) and her rooms are fitted to it (`scripts/content/echelon-fit.mjs`).

| | was | now |
|---|---|---|
| `YACHT_SCALE` | 0.4 | 1.5 |
| `YACHT_H` | 1.7 | 2.43 |
| length | 15 m | 55 m |
| beam | 3 m | 11 m |
| deck to deck | 0.9 m | 3.0 m |
| helipad | an ellipse, 4 by 2.4 m | a 9.6 m circle at `YACHT_PAD_OY` 0.37, clear of the deckhouse |

`metres()` and `local()` convert between her local frame and metres. The main deck (`YACHT_DECKZ`) is still frozen: every landing keys off it.

## The deck plan

Bow is north. Every room's size, the taper and lean of its walls, its raked screen and its stair spots come from the table.

| deck | floor | fore to aft |
|---|---|---|
| sun deck (tier 2's roof) | +9 m | Sun Deck, open, with a rail |
| bridge deck (tier 2) | +6 m | Bridge, raked screen, with a lounge aft |
| owner's deck (tier 1) | +3 m | Stair Landing |
| main deck (tier 0) | 0 | Cyd's suite (raked screen, head behind it), Boarding Foyer (gangway door to starboard), Stern Lounge, Helipad (the open aft deck) |
| lower deck (in the hull) | −3 m | Broadcast Complex, Engineering Corridor, Engine Room |

Corridor to foyer, foyer to landing, landing to bridge and bridge to sun deck, the last by the companionway hatch the model draws on the sun deck, and an escape trunk from the engine room to the helipad. The foyer's is a guest spiral and the rest are ladders through hatches ([echelon-ladders.md](echelon-ladders.md)).

To change a room, change `yacht-hull.js` or `echelon-fit.mjs` and run it; never edit the zone files' `flags.room` by hand. `node scripts/content/echelon-fit.mjs --check` fails if a file doesn't match.

## Rooms that aren't boxes

`flags.room.hull` (room-layout.js `hullSpecOf`, drawn by `gl/room-hull.js`) is generic ROOM, not Echelon code:

- `sides`: `[[v, floor, head], ...]`, the half-width at `v` metres back from the front wall, at the floor and at the ceiling. The side walls follow it and lean in or flare out.
- `rake`: metres the front wall's head stands back from its foot.
- `deck`: an open deck with a rail along the sides and ends, and gaps where its doorways are.

The walk follows the taper (`hullRects`). Doors go only in the front and back walls.

## The boudoir

The suite's mirrored wardrobe (`furn_echelon_suite_wardrobe`) carries `opens_dark`. Its glass is two-way, and the boudoir's lamp behind it never goes right down. With any of the suite's lights on, `use wardrobe` gets your own reflection and a hint that one edge looks warmer. Turn them all off and a pink line shows round one panel, and the same `use` lets an approved guest through. The rest (the `teleporter` flag, the approval check) is unchanged in plugins/yacht.

### Built into her (2026-11-29)

- **Where it is.** Behind the suite's back wall to starboard, beside the head: 3.7 by 2.06 m, from the head's wall to
  the deckhouse's side and from the suite to the foyer, 3 m high like every room of the main deck. echelon-fit.mjs
  works it out from the suite and the head, and sets the wardrobe's `spot` on the suite's back wall in front of it.
- **How the plan has it.** `flags.room.behind: { room, at }` (building-graph.js) is generic: a room no door reaches,
  stood flush behind its host's back wall, `at` metres along it, with no doorway cut either side. It stays on no map,
  since her map's minimap would draw it; the graph takes it into the host's building by its host (`hiddenRooms`). The
  plan fails `behind_annex` if it meets the host's en-suite and `behind_off_wall` past the wall's end, and the
  building-stage gate plans a made-up one.
- **Kept secret.** One-world sends a hidden room only to whoever is in it (plugins/roomstage `buildingRoomsNear`), so
  nobody on the pier or in the suite has its name or its people. The wardrobe's id is the plain
  `furn_echelon_suite_wardrobe`, and the room-stage gate fails a drawn concealed piece whose piece names where it goes.
- **The mirror wall.** The wardrobe is `concealed` (the prose never lists it) but `look.drawn: true`, so ROOM draws it
  as `mirrorwall`: five tall smoked-glass panels in a walnut surround with bronze lines and a cove of light. Its F is
  the ordinary `use`. With the suite's lamps off the middle panel shows a thin pink line round its edge and a breath of
  it on the floor (`opens_dark` on the piece).
- **Inside.** A pink cove round a dark ceiling, walnut on its back wall, two low sconces, a deep rug, the daybed as a
  tufted chesterfield, the floor cushions and the vanity.

- **The two-way mirror.** The wardrobe's glass is one-way (uv from `ONE_WAY_UV`, 400, in room-fittings.js; gl/room-renderer.js
  and gl/interiors.js draw it): silvered from the side its normal faces, the suite's, and from behind no more than
  smoked glass. It's a surround, not a carcass, so nothing solid stands behind the panels. Behind it the suite's back
  wall is cut (`twoway` with `mirror`), and the boudoir's front wall has the same opening glazed in smoked glass
  (`twoway`), both written by echelon-fit.mjs from the wardrobe's `look.dims`. From inside the boudoir the suite is
  seen through both; from the suite, lit, it's a mirror. With the suite dark, the middle panel turns to plain smoked
  glass, so the boudoir's lit room shows through it inside the pink seam. `twoway` is generic ROOM: a pane in an
  inside wall that lets no daylight in (`drawPane` returns no window for it).

Not yet seen on screen. In one-world both rooms stand on her and the view goes through; on the Room Stage (until 2026-12-08) the
next room isn't drawn behind a pane, so from the boudoir the glass shows dark. The new shader branch has passed the
textual GLSL check only, and needs a look on a real GPU.

## Walking her in one-world (phase 2)

She has no street door and doesn't stay put, so her rooms aren't placed off a tile edge as a building's are.

- **The server** (plugins/roomstage `buildingRoomsNear`) sends every room of a vessel within reach (`flags.vessel` on the facade) with `frame.vessel`: `sx` metres to starboard and `fz` forward of her middle, its `face` off her bow, its `floor` over her main deck, and `deck`, the main deck over the water. Her plan's middle and her deck height are `flags.vessel_plan` on her exterior, written by the fit script. The tile is her tile now, so a sailed ship's rooms go where she went.
- **The view** (freelook-view.js `owVesselTick`, first thing each frame) reads her cell's `heading` and `sub` and her ride (`seaRideAt`, the call her hull is drawn with) and puts every room on her (room-interiors.js `placeOnVessel`). A room rises and falls with her heave but doesn't tilt: the walk reads a matrix flat, and every room of a deck has to stay at one height or a doorway is a change of storey. Standing in one, you're carried with the floor: the spot under you in the room's frame stays put however she turns.
- **Her storey is cut out of her** (gl/solids.js `setVesselCut`): the hull and deckhouse are discarded across her whole plan between your storey's floor and ceiling, tilted with her roll and pitch, so her rooms stand in the gap as a building's do in its mass. The building cut (`insideCut`) doesn't run on her tile. The cut is module state and `closeFreelook` clears it, so no other view draws her with a storey missing.
- **One-world takes any of her rooms** however you got there (interiors-near.js `oneWorldTakes`). The way in is the room button (`room world`), which for a vessel puts the view up over her own tile.

`interiors:smoke` holds the placement, the carrying, the cut and the server's frame.

## Alongside (built 2026-11-29)

Docked, she's drawn as a moored ship. plugins/yacht `dockTo` sets `flags.entrance` on her exterior while the gangway's
down, and the flight plugin sends it on her cell as `gw` (n, s, e or w). drawYacht's fittings then draw, on the pier's
side: a lit door in the deckhouse at the foyer's middle (`YACHT_GANGWAY_FZ` in yacht-hull.js, which echelon-fit.mjs
holds to the foyer), an accommodation ladder with teak treads, stringers and a chrome handrail on stanchions from her
rail down to a landing on the pier, five fenders over her side, and a bow line, a stern line and two springs from her
bollards to the pier, sagging. The ladder's foot and the lines' far ends stay put on the pier while she rides the
swell. A pier off her bow or stern gets the lines and no ladder. All of it is strokes and flat quads, never
`YACHT_FACES`, which is built once; `scripts/shapes/yacht.mjs` fails if docking adds nothing to the depth-tested
layers or paints over the city.

## Boarding her (design)

How you get aboard, by each way in, and what's still text:

| way in | now | to build |
|---|---|---|
| on foot from a pier | built: walk up her ladder in GLASS (below) | the climb's footsteps, and her tile walked as deck by the crew |
| by helicopter | land on the pad, `parkAt` puts you in the helipad room | stepping out of the seat onto her pad in GLASS on foot, the pad being her helipad room, which one-world already walks |
| by tender | none | a tender garage in her transom (a lower-deck room aft of the engine room) and a launch the helm drops; later |
| the closet | Cyd's teleporter | unchanged |

### Up the ladder on foot (built 2026-11-29)

- **She lies starboard-to.** `dockTo` turns her so her starboard side faces the pier (`STARBOARD_TO` in yacht-hull.js)
  and persists that heading, so her boarding door, which is the foyer's starboard front, is the side the ladder comes
  down. She swings round when the gangway lowers.
- **One sum for the ladder.** `yachtGangway(heading, gw)` in yacht-hull.js gives its two ends and width; drawYacht draws
  it and the foot view walks it, so they can't part. `scripts/shapes/yacht.mjs` checks it on all four sides: on her
  starboard rail, its foot on the pier's tile, at least 1 m wide, no steeper than 55 degrees (it's 37).
- **The walk** (freelook-view.js). `ladderAt` finds a docked yacht cell's ladder under the eye; `footLift` raises you
  tread by tread; `footBlock` fences her tile, water and hull, so only the ladder between its rails goes onto it. You
  stay reported on the pier's tile all the way up, and at the rail (`LADDER_TOP`) the view sends `footstep` to her tile.
- **On in** (plugins/freelook `cmdFootstep`). The step runs the gangway's exit and `yacht:board` gate like any move, so
  an uninvited walker is refused and put back on the pier; aboard, a footstep onto a vessel's tile goes on through her
  `in`, and the foyer's room_view stands you just inside its front opening (freelookTakeRoom), in the one-world room
  `placeOnVessel` has already put on her.

- **H to board.** At the ladder's foot the street view's prompt says "H to board" (`LADDER_ACT`, `ladderNear`), and H
  walks you up it (`footBoard`, `footClimbTick`); a walking key takes over from it. At the rail you go on into the foyer
  with no cover once its mesh is in. The key used to send the step aboard from the pier, behind a cover.
- **Walking ashore.** Out of the foyer's front door on foot while she's docked, you're stood a step down her ladder
  facing the pier, at the tread's height (`ladderHead`), and plugins/yacht carries the `out` on down the gangway, so you
  reach the pier as the view has you walking. Typed, `out` still leaves you on her weather deck.

Not yet seen in a running game: the ladder's look, the climb, H to board, and the walk ashore.

### Her finishes

Her open decks, the stern lounge and the landing are laid teak (`ground: 'teak'`, ROOM's `roomTeak`: narrow planks,
black caulking, staggered butt joints). The stern lounge, the landing, the suite and the bridge have a walnut bulkhead;
the foyer and the head are marble. Owner's ladders are polished stainless and teak, and crew ladders painted steel.

#### The new finish (2026-12-08)

Every room has a line of light let into its floor edge and most into the ceiling's too (`decor.edgelight`), following
the taper of a hull room. Each deck has its own colour: cyan on the bridge and below decks, cool white in the foyer and
on the landing, amber in the stern lounge, gold in the suite, pink in the boudoir and red in the broadcast complex. The
bridge has a chart table hologram and a dark slate floor, the landing a hologram of the ship herself, the stern lounge a
globe, and the broadcast complex a ring of readings. The foyer has a lit sea panel let into the floor between the spiral
and the plants. The bridge, the broadcast complex, the engineering corridor and the engine room have smoked panels with
light in the joints (`decor.fins`). The engine room has a reactor column (`decor.cores`) with a lit grid panel in front
of it, and it and the broadcast complex hang lit tube fittings (`strips`) instead of a pendant shade.

All of it is generic ROOM, drawn by `gl/room-future.js` and listed in its header, so GLASS's one-world interiors draw it
too. A plinth and a core are solid to the walk (room-layout.js `decorSolids`).

### The swim platform (2026-12-08)

Her aft deck (the helipad room) carries `flags.swim_off` and her vessel zone `flags.swim_ladder: 'zone_echelon_helipad'`
(plugins/swimming). `swim` or `disembark` on the aft deck goes in off the end into the water alongside her. `embark`
from the water climbs the swim ladder back onto the aft deck, if the move gates would let you walk in: a stranger is
refused by her guest list and goes up her side onto the open deck as before. On foot in GLASS, within 1.8 m of the end
of the deck, F says Swim.

Docking under helm: `dock` and arriving beside a pier lower the gangway in text. A helm view that puts her alongside
(the lines going out, the ladder swinging down over a few seconds rather than appearing) is the next look to add.

## Still to do

- **Seeing it live.** Nothing of phase 2 has run in a game yet: the cut's shader, the carry in a swell and boarding by the room button need a look on a running server.
- **Walking aboard from the pier** when she's docked, and stepping off a landed helicopter straight into GLASS. Both go through the room button for now.
- **Phase 3, model detail.** At 55 m she's seen close. Rails on every deck edge, the stairs between decks on the aft faces, lower-deck windows where the rooms are, and the pad's tie-down markings. The gangway door is drawn while she's docked (above).
- The boudoir's mirror seen on a real GPU, and the suite drawn behind it in GLASS.
- **Climbing between decks.** Her flights are built and GLASS climbs them at the ladder's pace; the sills, the climbing clip, the model's hatches and the prose are still to do ([echelon-ladders.md](echelon-ladders.md)).
- **Swimming in GLASS.** Going in off the aft deck is a text move: the walk doesn't show you in the water, and there's no swim ladder on her model yet.
