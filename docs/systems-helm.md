# The Echelon's helm, and how she moves (as built)

The Echelon is one ship under way on a clock. An order from her bridge changes what her engines and rudders are doing,
and she goes on doing it until she's told otherwise. She's the same ship to everybody: the server, a pilot, a walker on
the quay and somebody standing in her saloon all run the same sums. The plan for the rest of her is
[echelon-superyacht.md](proposals/echelon-superyacht.md).

There are two places to steer her from. **The helm in the room** is the console on her bridge, which you walk up to and take
hold of. **The chase console** is a camera astern of her with a dash under it, for seeing where she's going from outside; it
hands `paintWindshield` a map window round her with the external orbit camera on, and she's the subject.

## How she moves

- **`client/shared/ship-motion.js` is the ship.** 740 tonnes, two shafts, rudders, a bow thruster and the wind, in tenths of
  a second, fitted to the Amels 180 and held to the IMO manoeuvring standard. She cruises at 13 knots and does 15.5 flat out.
  Full astern stops her from there in about five lengths. Change a number there and run `scripts/shapes/ship-motion.mjs`.
- **`plugins/yacht/ship.js` runs her on the real Basin.** It plans a passage for a hull three tiles long, rehearses the
  whole of it before she casts off, and refuses one that would put her aground. She turns on the spot with her thruster
  before she goes and after she arrives, since most of the Basin is too narrow to come about in.
  `scripts/shapes/ship-passage.mjs` takes her to every berth and back.
- **The server sends a knot, never a stream of positions.** `ship_knot` says where she was, how she was moving and what she'd
  been told, at one moment. It goes out when her orders change and every five seconds under way (about 260 bytes), and it
  rides on her cell of any map window (`kn`). At rest it carries no clock, so a window sent again is the same window.
- **`client/game/js/panels/glass/ships.js` runs on from the knot** and writes where she is now on her map cell: `sub`,
  `heading`, `wake` and `gw`. Her hull, her rooms, the pad, the wake and the far skyline all read that. A page is behind by
  what its connection takes and no more; `scripts/client/ship-sync.mjs` holds it to a hand's width.
- ⚠ **Her cell stays where the window put it, and `sub` can be any size.** To ask what's on a tile, use `shipAt`, `shipOf` or
  `shipsNear`, never `cell.mark === 'yacht'`: she's sailed off that cell, or in from another.
- **Her zone changes tile as she goes**, in RAM (`crossTile`), and `vessel.moved` says so. The free camera sends everybody
  aboard or near her a new window when they need one. Her place is written to the database once, when she stops, so a server
  restart in the middle of a passage puts her back where she cast off.
- **You go with her.** In a room you're put where you stood in it (`owVesselTick`), on deck you're carried (`deckCarry`), and
  an aircraft on her pad stays on it (`carryOnDeck` in cockpit.js).

- **Two orders can carry the same time.** She's stepped every 200 ms and hands on her levers are quicker, so the second of a
  pair has a number (`n`). Ask `knotAfter` which of two knots is newer, never `t` alone: a page that did kept the first
  order until the next knot.

## The helm in the room

F at the console, or `helm`, puts your hands on it. You can still look round, and walking off, F or Esc lets go. She holds
the heading and speed she's doing when you do, or stops if she has no way on to speak of.

| Keys | On the console | What it does |
|---|---|---|
| A D | the wheel | Puts the rudder over while it's held, and it stays where you leave it. A click is five degrees |
| Space | the middle of the wheel | Wheel amidships |
| W S | the two brass telegraphs | Rings both engines up or down a bell. A click on a lever's scale moves that engine alone |
| Q E | the black lever | Bow thruster, while it's held |
| T, X, B | AUTO, ALL STOP, BERTH | Autopilot, take the way off her, go alongside the nearest pier |
| G, H, C | GANGWAY, HORN, CHASE | The gangway, the horn, the chase console |

- **`client/shared/helm-console.js` is the console.** It has every control, display and key: where it is, what it says and
  what it does. `gl/room-helm.js` draws it, `panels/room-helm.js` works it, and `room-layout.js` keeps the walk out of it.
  Move something there and it moves everywhere. It's a furniture form, `shiphelm`, with a chair to go with it, `helmchair`,
  so another ship's bridge can have one.
- **The page sends orders, never where she is.** Hands on the wheel go as `helm_hands` about six times a second while they're
  moving. `plugins/yacht/wheel.js` gives them to the ship and says who has the wheel, one person at a time. The watch still
  looks out for her: head for the shallows and it rings the engines astern, and nothing you ask for is answered till she's
  stopped.
- **Each bridge wing has a console of its own**, a furniture form called `helmwing`: both engines, the bow thruster, a display, and nothing else. F or
  `helm` takes it, as on the bridge, and there's still one wheel aboard, so going from one console to another lets go of the first.
  The wings are flagged `echelon_bridge` and `echelon_wing`.
- **The displays are painted only when they change** (`helm-screens.js`): echo sounder, radar, conning, chart, engines. They
  work whether or not anybody's at the wheel, and an EMP blacks out all five. Her levers and wheel still answer.
- **`scripts/client/helm-room.mjs`** presses every control where it's drawn and follows the order through the server's wheel
  to the ship and back.

**The sea in her windows.** When she rolls and pitches, the room stays still and the sea tilts, by the same ride her hull is
drawn at, up to 7 degrees (`owLean` in freelook-view.js, `glass/ship-lean.js`). Settings, Motion turns it off. The rooms are
only tilted while a frame's painted, so walking, clicking and labels always work with her level.

## The engine room

Two rooms, one over the other with an open well between them (the gallery and the plates), and the control room next door
with a window into it. All three are flagged `echelon_engines`. The black cylinder is her power plant and it never stops.
It drives four machines: a port and a starboard engine, each on its own shaft, and two generators.

| State | What it means |
|---|---|
| cold | Stopped |
| warming | Being run up: 20 seconds for an engine, 6 for a generator |
| ready | It'll take a load. An engine is `running` once she's under way |
| tripped | It has shut itself off, or somebody hit the trip. Reset it before you start it |

- **`client/shared/ship-plant.js` is the four machines**: what they are, how long they take, and what she has to do without
  when one's down. An engine that's out turns no shaft. One generator carries every light aboard and half the bow thruster.
  With neither she's dark, and an engine won't start.
- **`plugins/yacht/engines.js` runs them on the server and keeps the watch.** ⚠ A helmsman is never stuck for a mechanic. An order
  from the bridge that needs engines is checked, rung down and given when they're up. With nobody below, the engineer starts them,
  or the watch when nobody's on shift, in 22 seconds or a little over. With somebody there who could, it waits 30 seconds first. It has a dark ship lit again in under a minute, or
  after five if somebody's below, and shuts the engines down after six minutes of nothing to do.
- **What's out travels in her orders** (`o.out` in the knot), since every page works out where she is from those. Lose one
  engine under way and she goes on with the other, slower. A charted passage is called off. If what's left couldn't stop her
  in time she drops her anchor.
- **The generators are two rows in `content/generators/`** (`gen_echelon_one` and `_two`), so a dark ship is the ordinary power
  system. Her rooms have `needs_power` beside `always_lit`, and her knot says `dk` so the hull goes dark from outside.
- **The board** in the control room is a furniture form, `engineboard`, laid out in `helm-console.js` like the helm and worked by
  `panels/room-engines.js`. F at it, or `engine board`, puts you there: A D pick a machine, W S T R start, stop, trip and reset it, and
  every key can be clicked. It has batteries of its own, so it works in the dark.
- **The machines** are `gl/room-engine.js`. Each has a lamp in the colour of its state, and the shafts turn as her real ones do.
  A piece says which machine it is with `flags.ship_engine`.
- **`scripts/client/engine-room.mjs`** works every key on the board through the server's engines to the ship, and trips them
  under her.

## Blur under way

The renderer smooths edges by blending each frame with the last, and it takes anything that isn't listed as moving to be
fixed to the map. Her rooms weren't listed, so everything aboard went soft as soon as she moved. `glass/ship-poses.js` now
lists each ship you can see into, with a box round the whole hull (`HULL_BOX` in `yacht-hull.js`).

## Who may steer her, and her crew

Cyd and admins, and whoever Cyd gives the con: `con <name>`, then `con back`. One person has it at a time, it's in RAM, and it lets
them on her bridge and into her engine rooms too. Taking it back takes their hands off the wheel. Everybody else's orders are refused
with who to ask. It stays with somebody who logs out, until it's taken back or the server restarts.

She has five crew (`plugins/yacht/crew.js`, [the table](../plugins/yacht/README.md#her-crew)). An order from the bridge is answered
by whoever has the watch there, the captain by day and the deckhand by night. When the bridge rings for engines the engineer goes
to the board, so it takes as long as their walk, 12 seconds at most, and then the engines' own 20. When you let go of the wheel, the watch says
they have her.

She can be opened to visitors too: [open house](../plugins/yacht/README.md#open-house).

## Verbs (`plugins/yacht/index.js`: from her bridge, with the con)

- **`helm`** takes the wheel in the room, and a second call lets go. Sends `helm_wheel`. A page with no room to stand in asks
  for `helm chase` instead.
- **`helm chase`** opens the chase console (`helm_open`), and `helm wheel` goes back from it to the wheel. `helm close` always
  shuts it.
- **Everything on the console can be typed:** `helm half ahead`, `helm port slow astern` (one engine), `helm starboard 15`
  (degrees of wheel), `helm midships`, `helm thruster port`, `helm auto`, `helm berth`, `helm horn`, `helm stop`,
  `helm leave`.
- **`sail <direction or bearing> [bell]`** comes round to that heading by the compass and holds it. The bell is 1 to 100, from
  4 knots to 13. She stops by herself before the water runs out. If there isn't room to turn at the speed asked she's given
  less and says so, and a heading with no run of water on it is refused.
- **`sailto <x> <y> [bell]`** lays in a passage and goes alongside if there's a pier there. An EMP takes this one and leaves
  `sail`.
- **`stop`** is the ordinary stop verb (`player.stop`): she goes astern until the way's off her.
- **`dock`** lowers or brings in the gangway. Lying crooked beside a pier she comes round to it first. Arriving at a berth
  does it by itself, and getting under way brings it in.
- **`engine`**, in any of the three engine rooms, says how the machines are. `engine start port`, `engine stop generators`,
  `engine trip one` and `engine reset all` work them, and `engine board` stands you at the board. Anybody aboard may look. From the
  bridge it's the telegraph: `engine start` rings down for engines and `engine stop` rings finished with them.
- The bridge's `zone.describeRoom` hook adds a **"take the helm"** link, and the chart popup's GET UNDERWAY sends `sailto`.

## Files

- **Plugin:** `plugins/yacht/index.js` has the orders, the gangway and what the consoles are sent: `helm_underway`,
  `helm_arrived`, `helm_world` (a new window every 12 tiles), `helm_hold` (that order was refused), `helm_sky`,
  `helm_contacts` and `helm_close`.
- **Console:** `client/game/js/panels/helm-mode.js` (`openHelm()`, the dash, telegraph and chart; `isHelmActive()` gates room
  renders as `isFlightSimActive()` does). It has the shared seat ladder (`seat-ladder.js`): the scrollback is always folded,
  **⛶** hides the command bar too, **⤢** is big screen. Console, chips and placard stay hidden under the loading screen
  (`helm-loading`). **⌖** goes back to the wheel in the room (`helm wheel`). The console sends orders and shows what comes
  back; it never moves her itself. The separate wheelhouse it used to have was removed on 2026-12-29.
- **Chase view:** `client/game/js/panels/helm-view.js` (`openHelmChase()`): the orbit camera, the boat audio and the readouts,
  all off `shipPose`. The pitch follows the dolly zoom (`pitchForZoom`), side-on near the water and tilting down as the
  camera pulls back. `CHASE_K` sets how close it sits. It loads GLASS itself (`windshield-lazy.js`).
- **Wheel:** `client/game/js/panels/helm-wheel.js`.
- **Hull:** `client/game/js/panels/glass/echelon.js` builds her from `client/shared/yacht-hull.js`, the one table for her hull, her
  windows and her rooms, and `drawYacht` in `windshield.js` calls it. She's built once and moved by one matrix. The room you're
  standing in leaves its own glass and deck out of her; a room below the waterline also leaves the sea out of itself (`shipHoldWash`).
- **Rooms:** `scripts/content/echelon-fit.mjs` writes all 28 from the same table, with their doors, stairs, lights and power.
  Change the table or the script and run it, never the room files. `--check` says what's out.
- **What's in them:** `scripts/content/echelon-dress.mjs` writes each room's light, colours, description and furniture, and its
  `--check` fails a piece in a way through or a seat nobody can reach. The ship's own furniture is `gl/room-yacht.js`. The dining
  room's service lift goes down to the galley (`send`, `plugins/dumbwaiter`).
- **Wake:** `windshield.js` (`collectWakes`, `drawYachtWake`). Its foam is painted by `glass/ship-wake.js`.
- **Dispatch:** `client/game/js/dispatch.js` wires `ship_knot` and the `helm_*` messages.

## Landing on her deck

In `client/game/js/panels/cockpit.js`. A craft that can hover comes in over her pad under 300 ft
(`yachtProximity`, `YACHT_CATCH_RADIUS`, `YACHT_CATCH_CEIL_FT`) and the pad takes her down, by the
same lock a roof uses (`startRoofLanding`, `stepRoofLanding`). You keep the view you were flying.
Her helipad room is an open pad (`from: 'deck'` on its stand), so you end up on foot on the deck beside
your aircraft ([solenne-roof.md](proposals/solenne-roof.md#landing-on-an-open-pad)).

- **The pad moves.** She sails and she heaves, so `yachtPadNow` works the pad out every frame from where
  she's drawn. Never keep a copy of it. An aircraft parked on her rises and falls with the deck, and goes along with
  it when she's under way.
- **The pad is off her own tile.** It's over half a tile aft of her middle, so a position on it rounds to the
  tile behind, which is water. `cmdDisembark` asks `yachtFieldNear` before it calls that a ditching.
- **There was a landing film** (`stepDeckLanding`, three shots from a deck camera), removed on 2026-12-29. It
  was framed for the smaller ship she was before [echelon-decks.md](proposals/echelon-decks.md), and at her
  true size its camera sat at the waterline facing her hull.

## Zones / owner / tablet status

- **`zone_echelon_bridge`** and its two wings (`map_echelon`): flags `yacht`, `echelon`,
  **`echelon_bridge`** (the flag every helm verb gates on), `world_exit_zone`. The wings have
  `echelon_wing` too.
- **`zone_echelon_exterior`** (tile 897,898 on `map_world`): `yacht`, `echelon`,
  `naval_ambience`, `district:"water"`, `airfield_id:"echelon_helipad"`,
  `charter_vtol_only`, `hangar_interior_zone`. `open_sky` appears only on
  `zone_echelon_helipad` / `zone_echelon_sundeck`. No `venue` flag on any Echelon
  zone.
- **Owner "Cyd"** — code-level owner constant (`OWNER_HANDLE = 'Cyd'`, `isOwner`),
  a real player handle, **not a spawned NPC** (Cyd exists as poster/item content).
  Her charter pilot is **Ines Thorbeck**, there are two dancers, and her crew are the five above. See
  [[reference_cyd_owner]].
- **Standalone tablet Helm mount:** **pending / does not exist.** The helm takes
  over the **area pane** (like the flight sim), not a Tablet OS app. The only
  standalone surface is the dev harness `client/game/helm-chase-test.html`
  (`window.__helmCtrl` dev pose handle).
