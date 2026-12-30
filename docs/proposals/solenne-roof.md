# The Solenne's roof: one deck

**Status: as built (2026-12-28).** The roof of Solenne Residences is one open deck you walk end to end: the pad, the lift and three places to look at the city from, with no door, stair or loading screen between any of them.

## What was wrong

You landed and the hangar screen opened over the roof you'd just landed on. Close it and you were in a room called the pad, 4.8 m wide, which only residents could enter. The sky deck was on the far side of a glass pavilion, the Lantern, up a stair from the hall the lift really stopped at. The model, the rooms and the text each described a slightly different roof.

## The deck

15.3 m square, floor at 114.51 m, with a stone upstand, glass to 1.1 m and a bronze rail round the edge. `DECK`, `HOUSE`, `PAD` and `ROOF_PIECES` in [solenne-plates.js](../../client/shared/solenne-plates.js) are the one table. Metres, tile middle 0, east and north positive.

| | Where | What |
|---|---|---|
| The lift house | the middle, 2.8 m square | dark stone, a bronze coping, a lit porch over gold doors that open north onto the deck |
| The pad | north-east, `PAD` 3.65, 5.4 | a 6.2 m circle; whatever put down last stands on it |
| The lounge | north-west | a sofa and a fire trough, the star telescope, benches at the rail |
| The south terrace | the whole south side | the pool and loungers, the bar on the back of the lift house, an awning with benches, the street binoculars |

It's four zones, because the text game needs rooms: the pad half (`zone_solenne_helipad`, where the lift stops), the terrace (`zone_solenne_skydeck`), and the two walks past the lift house, which are wings of the terrace. Every wall between them is open for its whole length (`door_w: 'whole'`), so on foot there's no line to cross. The old halls on floors 40 and 45 are gone, and the lift's top stop is the roof itself.

The pad half is no longer `residents_only`. A gate across an open deck is a wall nobody can see, and the terrace was public already. The airfield is still the residents': the garage, the fuel, the display and launching from the pad are refused to anybody else (`fieldOpenTo`). A visitor who lands here can always get back into their own aircraft and go. `no_patrons` keeps the city's people from drinking on somebody's helipad.

The model's cyan fins stop under the deck now; they used to stand 1.2 m over what is the terrace.

## Landing on an open pad

Any field's room that is open to the sky and has a stand for an aircraft is an **open pad** (`isOpenPad`, plugins/flight/state.js): this one, the three dealers' roofs (Higher Purchase, Strike Price and The Carriage House) and, since 2026-12-29, the Echelon's deck and the two car park roofs (Marrow Street Parking and Airport Parking Plaza).

- **Down.** The deck catches you as it did. Then the server stands her on the pad, closes the seat with `view: 'room'` and opens the room's 3-D view with `beside: true`. The seat's last frame stays up until the deck is drawn, and you're on foot by her door, facing the lift (`owBesideSpot`, freelook-view.js). The hangar screen doesn't open. It's still there, at the display by the north rail.
- **By hand.** Set down on the deck yourself, shut down and press H, and it's the same. The seat closes once, with the view that follows it (`parkAt`'s `leaving`): closed twice, the first shut onto the text pane and the picture held over the change was of that.
- **Seen from round the corner.** She stands in the pad's room, and you still see her from the terrace, the walks and the open lift. Their `room_view` carries `stand_by` (`standInSight`, plugins/roomstage), to look at and nothing more. An aircraft belongs to its own room whichever one you're in (`owStandNow`, freelook-view.js): laid out in the room you'd just stepped into, her box filled the lift and pushed you back out of it.
- **Back in.** Walk up to her and climb in: the seat opens where she stands.
- **Out without flying.** The same as landing.
- **The garage under the pad** takes her down through the deck and brings her back up on it: the roof opens under her and closes over her, for you and for anybody looking ([pad-lifts.md](pad-lifts.md)).
- **Logging in or reloading on a car park's roof** stands you beside the aircraft too. The middle of the room, where you'd otherwise be, is where she stands.
- **Text display modes** get what they always had.
- One aircraft is drawn on a pad at a time, the last one down. After half an hour she's cleared off the deck, as on any depot's floor, and she's back when you next walk out to her.

Two sorts of pad differ:

- **A ship's deck** has nothing under it, so its stand is `from: 'deck'`: no lift, hole or klaxon, and an aircraft called up is there at once. A dealer's, the Solenne's or a car park's roof is `from: 'below'`.
- **Ground helipads** have no stand, so they aren't open pads and keep the old hand-off.

The car park roofs are fitted to their model by [scripts/content/carpark-roofs.mjs](../../scripts/content/carpark-roofs.mjs). The stand is on the circle the model paints in the middle of the roof. The passenger lift used to come up there, so it moved into the model's glass tower in the back corner, and the lobby and carousel moved with it. The display is in the front corner with its glass toward the lift.

The display is where every job is done on an open pad: Repair, Fuel, Tuning, Kits, Paint and Inside. The old hangar screen no longer opens over one (`hangar_bay_open`, dispatch.js). A room GLASS can't take still falls back to it.

## Where the pad is

A pad was always the middle of its tile, and here the middle is the lift house. `flags.pad_at` (`{ e, n }`, metres) on the field's tile says otherwise. Parking, boarding, the seat's opening position, the column that's drawn and the column that grabs all read it: `padOffset` on the server, the cell's `pa` and `padAt` (pad-catch.js) on the client. A field without it is unchanged. The Solenne commuter lane ends there too (`content/sky_lanes/solenne_regional.json`).

[scripts/shapes/roofpads.mjs](../../scripts/shapes/roofpads.mjs) fails if the pad the model draws, the pad you land on and the deck you walk come apart, on any open pad.

## Generic pieces this added

- `flags.room.rises`: `[{ wall, a, b, porch? }]` on an open room with a `parapet`: a stretch of wall that goes to the room's full height, a lift house or a stair head, with an optional lit canopy `porch` metres deep.
- One wall can hold two doors to two rooms: `exits.<dir>` a list, and `flags.room.doors.<dir>` as `{ <zone id>: metres }`. Without the offsets a list is still a lift's doors.

## Changing it

Change the table, then run `node scripts/content/solenne-roof.mjs` (`--dry` to check only). It writes the rooms, the walks, the exits and the furniture's places, and writes nothing if a piece doesn't fit. That includes a piece the layout would move off the wall it's meant for, and anything in front of the TV: the bar form is 3.2 m wide and the lift house 2.76, so at its own size the bar was put out in the middle of the terrace. Then `npm run content:import`, `node scripts/snapshot-flight-world.mjs`, `npm run shapes:bake`, `npm run floorplan:bake` and `npm run lite:bake`, in that order. Nothing in the model may stand more than 3.15 m over the deck: on foot the model is cut away over the room up to there, and what's higher hangs in the air. `roofpads.mjs` measures it. The lift house is a box without a roof and a flat lid laid on it, because the mesh pass gives any roofed box a parapet of its own, and that stood at 3.37 m.
