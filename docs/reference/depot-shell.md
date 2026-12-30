# The depot shell (as built)

Four places sell, store and service vehicles: the truck depot ([truck-depot.js](../../client/game/js/panels/truck-depot.js)), the marina ([marina-panel.js](../../client/game/js/panels/marina-panel.js)), the hangar ([hangar-bay.js](../../client/game/js/panels/hangar-bay.js)) and the racer bay ([podracer-depot.js](../../client/game/js/panels/podracer-depot.js)). They share one shell, [depot-shell.js](../../client/game/js/panels/depot-shell.js), so they look and work the same. What is inside a tab (a truck's dials, a boat's swatches, an aircraft's colour wheel) stays in the depot's own file.

## The two screens

- **The counter**, in the room pane (`.ds-counter`). The head is the place, the screens, the balance, ⊟ (hide the log), ⛶ (fullscreen) and ✕. Under it, your vehicles as a hand of cards ([vehicle-card.js](../../client/game/js/panels/vehicle-card.js)), then a card to buy and a card to hire. **A click picks a card**, and three keys come up under it (`choiceHtml`, `pickAttr`, `pickClass`): **Deploy** (Drive out, Cast off, Fly) seats you with the bay already folded, **Maintenance** seats you with the bay open and the shed cut away, and **Sell** (or the hire's hand-back) is held. Both seat keys send the card's verb: `drive <id>`, `boat take <id>`, `podracer take <id>`; the hangar's Deploy is `hangaract launch` and its Maintenance `hangaract service` (the bench in the pane for a pilot without a licence). Deploy only arms `takeDeploy()`, which the bay asks once when its first push lands. Boats sell with `boat sell <id>`, and `tow <id>` at a marina brings a hull tied up at another yard round to this one, no seat needed.
- **The bay**, a garage over the seat's whole glass while the vehicle stands in the real shed (`.ds-bay`, laid out by `bayHtml` as `.ds-gx`): the place, the balance and the way out (**Drive out**, **Cast off**, **Taxi out**) across the top; the job tiles as a menu down the left, with `side` under them (the racer's figures); the vehicle in a clear stage in the middle with its `name` cut into the floor; the tile's page in a column on the right, with its `till` (the bill and the key that pays it) pinned under it; the camera's keys along the bottom. Folded, it is one chip in the corner. The server decides when it is up: `pushBayService` (trucking), `svcTick` (powerboat and podracer) and `servicedCraft` (flight) send the depot's payload with `service` set.
  - **Only the page scrolls.** The wheel over the glass is the chase camera's dolly. The stage takes no pointer, so a drag or a wheel over the vehicle reaches the glass. A wheel over the page column scrolls it when it has somewhere to go; anywhere else on the bay it is passed on to whatever is under it (`bayWheel`). A depot's own scroll region inside a bay page is clipped open (`overflow: clip`), so there is one scroller. The page keeps its scroll across a redraw while the same tile is lit. The bay used to float over the vehicle and scale itself down to fit, which put the racer's sixteen fitting rows at half size; nothing scales now.
  - **The vehicle is always in the middle of the glass.** The renderer centres its subject and has no lens shift, so the menu and the page are the same width either side of it, and a narrower glass narrows both. A wide page column covered the vehicle. Under 680px of glass the stage goes and the garage is one sheet up from the bottom, half the glass, with the vehicle above it. The breakpoints are container queries on the bay, not the window.
  - **The seat's chrome steps out.** The bars cover the seat's own chips and gauges; the racer hides its levers and chips outright while the bay is open (`.pod-root:has(> .ds-bay.open)` in podracer-view.js).
  - **While it's open, the shed opens up completely.** The shed the vehicle stands in loses its roof, and every wall, frame, jamb and the roller door are cut down to a sill (`BAY_SILL`, 0.12 of the eaves) with a dark cap along the cut, the same from every side (`bayServiceUp` in windshield.js reads `.ds-bay.open`). The floor, its paint and the fittings stay, and two work lamps on stands replace the high-bays that hung under the roof. A boat is serviced under a building rather than in a shed, so the two marinas take the roof off their berth instead: the Fairweather plate with its mast and stays, and the Eastern Marina's lean-to, whose piles are cut to stumps. A type does this by carrying `berthRoof` in glass/model-registry.js and asking `berthServiceOpen()` before drawing that roof; world-feed.js `noteServiceAt` says where the open bay's vehicle is, and GLASS 2 keys the building's mesh on it. Folded or gone, everything is whole again. `scripts/shapes/bay.mjs` holds all of it.

## Call it up (as built, 2026-11-14)

In a depot room walked in GLASS, you can have your vehicle brought out onto the floor, walk up to it and climb in, instead of being seated from the till. A truck comes up on the shed's lift, an aircraft is pulled out of the hangar's far bay by a tug, a boat is walked into the covered slip through the water gate, and a racer is rolled out of the racer bay's back door on a dolly.

- **One verb, `callup`** ([plugins/callup](../../plugins/callup/README.md)): `callup [vehicle]` brings one out, `callup back` sends it away. In a truck shed it's `hoist`. It works typed, at every rung.
- **The counter's card offers it.** In a room with a stand the payload carries `stand`, and the picked card's first key is **Call it up** (`choiceHtml`'s `call`), which sends `callup <id>`; Deploy and Maintenance still seat you straight away. The server then opens the depot room in GLASS round you (`room world`, `vehicle.calledUp`, plugins/roomstage), and its `room_view` closes the counter, so you're stood in the room as the vehicle comes out. In a room with a stand the stand's panel is the counter, as the lift's always was.
- **The stand is RAM** ([server/engine/vehicle-stand.js](../../server/engine/vehicle-stand.js)). A vehicle on the floor is a picture of where its row already is; nothing is written. One vehicle a room, half an hour at most, and only its owner can send it back or climb in. Each vehicle plugin registers its kind (`registerStandKind`) and answers `room.vehicles` for its own bays.
- **Where it stands is the room's** `flags.room.stand` (`{ kind, at, face, len, wid, from, water }`, room-layout.js `standSpecOf`): its middle on the floor, the wall its nose points at, the box it's scaled into (no bigger than the vehicle's own length), the wall it comes in through (where a roller door is drawn, open while it moves) or `below` for a lift, and `water` for a slip the walker can't step into. The rules keep furniture out of the box and a step round it (`keepClear`).
- **A boat comes from anywhere afloat in the yard.** A bought boat goes to the first free berth, usually a pontoon, so the slip's list is every hull of yours lying afloat at that yard (`berthsNear`), never one on a cradle. Stepping aboard the one stood in the slip boards her there: her `berth_zone` becomes the slip, and her `home_berth` doesn't move (powerboat `boatTake`).
- **The room draws it** with GLASS's own mesh (`standFaces`, the card turntable's faces at rest) in [room-hoist.js](../../client/game/js/panels/room-hoist.js). The key beside it is the seat's own verb from the server (`lift.board`): **Climb into**, **Climb aboard**, **Step aboard**. Seated, the room gives way to the seat, and the floor is empty at once.
- **A hangar has a display and a carousel** ([room-hangar-kiosk.js](../../client/game/js/panels/room-hangar-kiosk.js)). A stand's `kiosk` (`{ at, face }`) puts a pedestal with a glass screen on the floor: its picture is painted on a canvas ([hangar-kiosk-screen.js](../../client/game/js/panels/hangar-kiosk-screen.js)) and drawn on the glass as part of the room, and F leans you in to use it, with Esc, F or its STEP BACK key to leave. A sale ends on a page that says where she is and how to get to her (`how` and `go` on the kind's row). As you come near it sends `callup list`, which fills the stand's `mine` and the kind's `shop` (the dealer's and rental desk's roster), and it shows each turning in 3D with Bring her up (`callup <id>`), Buy (`buy <type>`), Hire (`rent <type>`; both ask first) and Service. With `from: 'below'` an aircraft comes up on the carousel (room-hoist.js `drawCarousel`): klaxon, the deck's leaves draw back, the turntable rises turning, three locks go home and the rim lamps go green. On an open pad the same lift is the roof itself, seen from the street and the air as well ([pad-lifts.md](../proposals/pad-lifts.md)). With `from: 'deck'`, a ship's pad, there's nothing under it, so she's put there at once. It decides nothing; every key is a typed verb.
- **Service is done on the display, all of it** ([hangar-kiosk-service.js](../../client/game/js/panels/hangar-kiosk-service.js), painted by [hangar-kiosk-bench.js](../../client/game/js/panels/hangar-kiosk-bench.js)): Repair, Fuel, Tuning, Kits, Paint (looks, colours, parts, saved), Inside, Load, and Bay / Sell (renting a bay, putting her in it, selling her) or Return. The numbers and prices are the ones `pushHangarBay` sends, each key is the verb you could type, and the page says a job is done only when the server's line comes back; one that's turned down says why there too. A pad's own screen (the Solenne's, the Echelon's, the two car park roofs') has `fly: true` on its `kiosk`, which puts Fly (`hangaract launch`) beside Service, since nothing is brought out there. What you try on stays on the machine on the glass till you press Apply. A sale, a return and a deleted look ask first, and rest on NO.
  - ⚠ **The old bench never opens where the field has a display.** The push says `display` (`hasDisplay`, `displayNameOf` in flight/hangars.js). In its room, `hangar`, `showroom`, `fleet` and `view <tail>` lean you in on the service page; from the ramp, or a room with no display of its own, you're told which room it's in; and getting out of an aircraft leaves you stood in the hangar. The pane is still what a text or log player gets, and a browser with no 3D. On a pad with a garage under it (a `sky_garage` terminal in the room: the two car park roofs, the Solenne's sky pad) the display is the terminal too, since a terminal isn't drawn in a walked room: its Park below and Bring her up keys are the `garage` verbs, and the row says which slot she's in (`garageRow` in flight/hangars.js). The bench docked on a cockpit (Maintain) isn't this one and is unchanged; the two share their rules in [hangar-bench.js](../../client/game/js/panels/hangar-bench.js).
  - ⚠ **Nothing on the display is painted per frame.** The page is a still picture, painted when what it says changes. The machine is a mesh, thinned to 5,600 triangles at the most ([hangar-kiosk-craft.js](../../client/game/js/panels/hangar-kiosk-craft.js)), sent once and turned by a matrix off the clock ([kiosk-craft.js](../../client/game/js/panels/gl/kiosk-craft.js)). Painted by the CPU 24 times a second, as it was till 2026-12-27, it held the showroom to 15 frames a second. `room-stand.mjs` checks all of this.
- **The terminal has the same display** (`flags.room.kiosk`, in Coldwater Regional's Check-in and Arrivals halls, and in the hover car showroom, where `label` and `kept` reword its page). Its room is a bay of the `aircraft_desk` kind (plugins/flight), which lists and sells what the hangar does and raises nothing: `callup list` runs before a kind's own `call`, and the desk's `call` sends you to the hangar. The payload says `desk`, so room-hoist.js draws only the display there, and Yours offers Service.

| | room | comes out | the panel | climbing in |
|---|---|---|---|---|
| truck | a `truck_depot` shed | `below`, the lift | LIFT | `drive <id>` |
| aircraft | a `hangar_interior` room | `below`, the carousel (both hangars), or `back`, the tug | TUG | `hangaract launch <id>` |
| boat | a `boat_covered` slip | `front`, the water gate | SLIP | `boat take <id>` |
| racer | the `podracer_lot` bay | `back`, the dolly | DOLLY | `podracer take <id>` |

## The rules every depot keeps

- **Every button is a verb a player could type.** A key carries `data-cmd` with the exact command. The log rung is the same verbs without the panel.
- **What can't be undone is held.** Selling, handing a hire back and a tow bill carry `data-hold`, and `armHolds` turns them into `holdToConfirm` keys ([confirm.js](../../client/game/js/panels/confirm.js)). A screen reader's click arms the key and a second click fires it.
- **One money format**: `money()`, the glyph first, `₵1,234`.
- **The view toggles are body classes** `ds-fullscreen` and `ds-hidepanel`, styled in [styles.css](../../client/game/styles.css). `clearViewModes()` drops both when a counter closes, or the room look that follows has no log.
- **The client computes nothing a verb charges.** The one thing the shell derives is that a push carries fewer credits than the last, which is a purchase.
- **A purchase ends with a way in.** A buy or a hire notes the new vehicle with `noteFreshVehicle` ([fresh-vehicle.js](../../server/engine/fresh-vehicle.js)), and the next counter push carries its id as `fresh`. The counter lands on the hand, picks out her card, and `readyHtml` puts one key over it that sends the card's own verb: **Drive it**, **Take the helm**, **Fly her**, **Climb in**. A hull that went onto a cradle gets the crane's hold instead. The push after that has no `fresh`, so the key goes. The note is RAM only and lapses after a minute, so a purchase made in text never surfaces on a later counter.

## The job tiles

Every bay shows the same eight jobs, as far as the vehicle has them, in this order and with these numbers ([maintenance-bay.js](../../client/game/js/panels/maintenance-bay.js) `JOBS`, through `bay.canon`): **1 Repair** (what's broken), **2 Service** (what's worn, fluids, fuel), **3 Performance**, **4 Parts**, **5 Paint**, **6 Inside**, **7 Load**, **8 Business**. A job the vehicle hasn't got isn't drawn. The old tabs are groups inside a job (`bay.groups`, drawn by `groupsHtml`): Performance holds Tuning and Kits.

| | truck | boat | aircraft | racer |
|---|---|---|---|---|
| Repair | bodywork, wash | hull | hull | pod, cables, binder |
| Service | docket, pump | docket | fuel | turbines, tank |
| Performance | Tuning, Kits | | Tuning, Kits | the engine rows |
| Parts | Fittings, Horn & plate | the decal | | the rest of the fitting shop |
| Paint | Schemes, Paint, Graphics | Colours, Name | Schemes, Paint | the booth |
| Inside | Fittings, Trim | | the cabin | |
| Load | the freight board | | Hopper, Cabin fit | |
| Business | the exchange | | | |

`jobsHtml` draws each as a tile with its number, an icon, a name and one line saying what is waiting behind it: `2 due`, `unsaved`, `3 of 8`. The tone is `ok`, `warn`, `bad`, or `hot` for something unsaved on the bench. Each depot's `jobState` (truck, marina), `repairState` / `serviceState` (racer) or `benchParts` (hangar) works the line out from the facts the job itself draws. In the bay the tiles are the menu down the left, at least 56px tall; on a phone they are a strip across the top of the sheet. The racer's Repair and Service pay the one bill, because the yard has one verb. The hangar's bench in the pane (for a pilot with no cockpit open) shows the same jobs and groups.

**The till is always there**, under the page: what's picked, its price as the server quoted it, and the one key that pays (`tillHtml`), or a line saying there is nothing to pay for here. Repair and Service put their whole job in it (**Do all of it**).

**The keyboard drives the bay while focus is in it**: `1`–`8` pick a job, the arrows move through the rail or the page (Right goes from the rail into the page, Left from the page's first control back), `Enter` picks, `Space` pays at the till (and holds a held key), `Esc` goes back to the job and then folds the bay. The seats read their controls off the window, so each asks `panelTakesKey` (seat-keys.js) and stands aside for those keys only; W still drives off. A click on the glass gives the keys back to the seat, and the keys chip says `KEYS: BAY` meanwhile. A redraw gives focus back to the same control.

## The parts menu

`partsHtml` lays out a set of parts the way a tuning garage does: a row of groups, the open group's slots as a list saying what each has now (a slot the working kit has moved is marked), and the open slot's options as cards under it, each with its price and, if it is what's fitted, a tick. Only one slot is open at a time, so the list stays short however many parts there are. The depot keeps which group and slot are open; `shellClick` passes a click on either to `on.group` / `on.slot`, or the depot handles `data-ds-group` / `data-ds-slot` itself. What a pick does is the depot's: each option carries the depot's own `attrs` (`data-kit="engine:2"`), and in a bay a pick goes into the till rather than being bought. Every shop page in a bay is built on it: the racer's fitting shop (and the counter's), the truck's kits, fittings, horns and cab shelf, the aircraft's kits and the boat's decal. In a bay the options are two across, one on a phone.

## The garage feel

- **One controller runs the bay.** [maintenance-bay.js](../../client/game/js/panels/maintenance-bay.js) (`openBay`) holds which job is open, whether the bay is folded, the camera, the seat's view and the preview, for all four depots. A depot keeps its bay across pushes and, on every draw, hands it the jobs (`bay.jobs`), takes the tiles from it (`bay.railHtml`), passes clicks to it first (`bay.click`) and ends with `bay.sync({ look })`; `bay.close(rest)` hands the seat back. The seat is an adapter the seat file exports (`cabBaySeat`, `boatBaySeat`, `cockpitBaySeat`, `podracerBaySeat`): `host`, `frame`, `view`, `preview`, `rev` and an optional `frameRadius`.
- **The camera follows the tab.** [camera-tween.js](../../client/game/js/panels/camera-tween.js) holds the named shots (`quarter`, `side`, `rear`, `front`, `low`, `high`) and eases the chase camera between them. A job names the part of the vehicle it works on (`front`, `flank`, `rear`, `top`, `inside`), and the controller's `AREA_SHOT` turns that into a shot; `inside` sits you in the seat. Every shot is the same 3/4 elevation (`BAY_PITCH`); a tab turns the vehicle to face its part and may step in or out a little, and never drops to the floor or goes overhead. The hangar takes the same shot as the other three, now that its walls come down. Each seat exposes the move as `cabFrame`, `boatFrame`, `cockpitFrame` and `podracerFrame`. The racer's takes the near chase while the bay is open and hands back the driver's camera when it folds. The camera only moves on a change of shot, so a re-push after a purchase leaves it where the player put it, and a drag or a wheel mid-move takes the camera back.
- **Pointing at a card puts it on the vehicle.** In a bay, a card under the pointer (or the keyboard's focus) is previewed on the vehicle, and leaving puts back the working pick (`bay.peekWith`, a function per depot from the card to a look): the truck's fittings (the `fits` variant suffix the server's `fitSuffix` would write, through `cabPreview`), its schemes and coats, the boat's decal and schemes, the racer's parts and schemes, the aircraft's livery sets and editions.
- **The bars show a change before it is bought.** `statsHtml(rows, now, prev)` draws what a change adds in green and what it costs as a red ghost. The truck's kits preview the kit under the pointer (`kitStats`); its tuning moves the bars with the sliders (`tuneEnds`, interpolated, corrected by the push after a commit). The aircraft's kits do the same from the server's `kitStats` (flight/state.js `kitAxes`). The marina's dealer bars come from the hull's own physics in flight-model.js `TYPES`. The hangar keeps its radar and dial bars for tuning.
- **A purchase is a moment of work.** When `notePush` says a push was a purchase, the bay plays the work beat on the job it was for (`bay.beat`): the camera steps in and back, sparks (or a drift of spray, for paint) go up over the stage, and the work is heard (`garageWork`: a wrench, an air line and a gun, a spanner; a performance part is the engine's blip). With reduced motion it is the sound alone.
- **Wear shows, and the work takes it off.** The truck's grime is hosed off under Service (`rig wash`); its body damage is scorched, dulled paint (`truckLivery`'s `wear`, the cab's own truck only), gone after the repair.
- **The purchase moment.** `notePush(root, before, after)` compares each push's credits with the last. A drop plays the `ui-purchase` cue ([sfx-catalog.js](../../client/shared/sfx-catalog.js)), sweeps a sheen across the panel, stamps the price over it with the label of the key that was pressed (`noteAct`), and counts the balance down. The moment itself is [purchase-moment.js](../../client/game/js/panels/purchase-moment.js), with its styles in `styles.css`, so the shop counter (dialogue.js) stamps a purchase the same way and the header balance counts too. The header only counts: a drop there can be a deposit or a fine, so only a counter that knows it sold you something calls `celebrate`.
- **The engine revs.** `cabRev` and `boatRev` blip the engine's voice for the ear only; the sim's rpm is untouched. The truck revs when you open its tuning tab and when a kit or a tune goes on; the boat revs as she pulls into the slot. Neither does anything with the engine off.
- **The room has a sound.** [garage-ambience.js](../../client/game/js/panels/garage-ambience.js) plays one bed while a bay is up, on the ambient bus: the truck shed (compressor hum, an impact wrench, spanners), the covered slip (water on the hull, a line taking up) and the hangar. The fuel float and a field without a hangar get none.

## The depot standard

Every vehicle you can own gets a depot that meets this. It was written down when the racer bay was
brought up to the other three; a fifth vehicle is held to it the same way. Each line names where the
four depots do it.

### The place

1. **The shop is a room you walk into, never a street tile.** The depot's flag goes on an interior
   zone behind a facade: `truck_depot` with its `yard`, `boat_covered` and the marina's rooms,
   `hangar_interior` with its `hangar_ramp`, `podracer_lot` on the racer bay. A shop on an open
   tile blooms its screen over the road as you cross it (systems-trucking.md, "A depot is a building
   you walk into").
2. **The vehicle comes out of the building.** A truck mounts on the shed's `vehicle_bay` facade and
   is driven out; a boat floats in the covered slot; an aircraft is in the hangar; a racer starts on
   the Deadleg's bay door. Bringing it back to that spot and stopping is how it goes back in.
3. **A ground depot keeps any ground vehicle, even one it doesn't sell.** A racer parked in a truck
   shed's door stays in that shed and comes out of it again; only the racer bay sells, services and
   paints one. The truck counter deals what other plugins keep in its shed as cards after its own
   (the `depot.parked` hook in [server.md](../server.md)), each card naming its own verb, so a depot
   needn't know what the vehicle is. A new ground vehicle answers that hook and treats every depot's
   bay room as somewhere it can park ([podracer README](../../plugins/podracer/README.md), "Any truck shed keeps one").
4. **The building is a real one.** A `building_type` with its GLASS model and its map icon made in the
   same pass, a `marker`, and lit rooms (a `power_zones` row and a light fixture for each). A depot
   that moves into an existing building, as the racer bay did into the Deadleg, inherits all of it.

### The counter

5. **Built on the shell**, in a `.ds-root.ds-counter`, with `headHtml`, `shellClick`, `armHolds`,
   `noteAct` and `notePush` (see "Adding a depot" below).
6. **Your vehicles as a hand of cards, then Buy, then Hire** ([vehicle-card.js](../../client/game/js/panels/vehicle-card.js)).
   A vehicle somewhere else is shown faded, not hidden. **A card seats you.** One you have just bought
   or hired also gets the ready key over the hand, so the till leads straight to the seat.
7. **The dealer shows the vehicle as a schematic** (`drawWireframe3D`) with its price on the buy key and
   bars from its own physics row, never a second table of figures.
8. **Opens on arrival, closes on leaving**, on `zone.entered`, and a login standing in the room deals
   it a moment later. The close is only sent to somebody who was in the depot, never on every step.
   Somebody walking in GLASS keeps the room: the client drops the arrival push (`isFreelookActive`), or the
   counter takes the pane the view is in and shuts it. The hangar's is marked `arrived`, so `hangar` typed still opens it.
9. **Dealt again after every change.** Every verb that changes the world re-pushes the counter (or the
   bay overlay, if the player is sitting in the vehicle): `repush`, `repushMarina`,
   `pushHangarBay`, the racer's `repush`. Nothing that changes the world ends in a bare line.
10. **Never drawn over a seat.** A seat opening closes the counter, and a payload with `service` set
   only ever goes onto a seat (client/game/js/dispatch.js).

### The bay

11. **Service in the seat while the vehicle stands in the shed**, with the shell's `mountBay`,
    `bayHtml` and `setBayOpen`, a way out (**Drive out**, **Cast off**, **Taxi out**) and a way back
    in (**Put it away**, **Dock her**). Pushed on a change of state, never on every sync.
12. **A repair made while you sit in it reaches the live vehicle too**, not only the row, or the
    seat's next one-way report writes the old wear back.

### The business

13. **Buy, hire, sell, service, fuel.** A hire is one at a time on a clock, and goes back on its own
    when the clock runs out and nobody is sitting in it. Selling is held (`data-hold`).
14. **Every button is a verb a player could type**, and the counter computes no price.

### The rungs, the docs, the tests

15. **The log rung gets no screen and loses nothing.** `prefersLoggedPanels` true means print the
    same facts as text; every verb works typed.
16. **The seat has a text rung** (`textdrive.js`, `texthelm.js`, `textpilot.js`). The racer has none
    yet and refuses a text-mode player with a line saying so; that is the one open item.
17. **Docs and tests.** The plugin's README or system doc has a depot section; a new flag gets a
    [flags-keys.md](../flags-keys.md) row and a tagCatalog entry; this doc lists the depot; and the
    plugin's `regress.js` asserts the room is a room, its way out exists, the vehicle starts there,
    and the counter is dealt there and nowhere else.

| | truck depot | marina | hangar | racer bay |
|---|---|---|---|---|
| room | `truck_depot` shed | Dock Hall | `hangar_interior` | `podracer_lot` bay off the Deadleg |
| comes out | `vehicle_bay` facade | covered slot | hangar floor | Deadleg `vehicle_bay` |
| counter | truck-depot.js | marina-panel.js | hangar-bay.js | podracer-depot.js |
| bay overlay | `pushBayService` | `svcTick` | `servicedCraft` | `svcTick` (seat.js) |
| dealer | verbs | desk clerk (dialogue actions) | verbs | verbs |
| text rung | textdrive.js | texthelm.js | textpilot.js | not yet |

The hover car dealership ([vtol-dealership.md](../proposals/vtol-dealership.md)) isn't a fifth depot. It's a field whose room is a showroom, so it meets the standard through the hangar's column: `hangar-bay.js` is its counter, and a desk flagged `dealer_desk` offers it.

## Adding a depot

Build its counter with `headHtml` inside a `.ds-root.ds-counter`, and its bay with `mountBay`, `setBayOpen` and `bayHtml` in the seat's service host. Route clicks through `shellClick` first, call `armHolds` after each render, `noteAct` before sending a verb, and `notePush` with the old and new credits when a push lands. If the seat has a chase camera, give it a `…Frame(shot)` that calls `tweenOrbit`, and export a bay adapter beside it for `openBay`; the bay's jobs, fold, camera and preview then go through the controller, never through the depot's own code.
