# The hover car dealership

**Status: built (2026-11-22; redesigned 2026-12-09, the building and show floor redrawn as a Brakk flagship and the whole of it moved, 2026-12-22). Higher Purchase stands at 912,919, on the corner of Meltwater Row and Clinker Street, with its showroom, staff and stock; Adequate! moved to 912,913 on Foundry Way. Since 2026-12-09 the showroom puts Brakk on display (a Wolverine and a Hedgehog under a Brakk badge), the street door is glass you see through, you walk in as you walk into any room, and the lift goes up to the dealer's own Sky Pad. Section 8 lists what was checked and what is left.**

A showroom that sells mini VTOLs, the two-seat flying sports cars the Corvane Merlin started
([road-vtol.md](road-vtol.md)). The first one opened on Marrow Street at 912,908 and moved to
912,919, by the Frosthouse, on 2026-12-22. More will follow in other places, so the building type, its sign and its sales rule carry
nothing of Coldwater's: this branch's name, site and staff are content.

Higher Purchase is a Brakk dealer: it shows Brakk (`DEALER_FEATURE`) and, since 2026-12-22, sells and hires nothing
else (`flags.dealer_maker`). The other makes are sold at the airport. A dealership with no `dealer_maker` sells every maker. The cars and the three new makers are in [hover-cars.md](hover-cars.md).

## 1. The site

**It moved on 2026-12-22, from 912,908 to 912,919.** Brakk builds freight machines and David wanted it in a more
industrial part of town, with [Castellan's dealership](carriage-house.md) on the plot it left. The new plot is a corner
too, with its door west onto Meltwater Row, its glass side on Clinker Street and its plain wall to the Frosthouse. It
took the north half of the Frosthouse's cylinder dock ([the-works.md](the-works.md)). `vtol-dealership.mjs` turned the rooms round and kept
every id, so the zones, the field and the furniture still say `marrow`. Where sections 3 and 4 say Marrow Street, read
Meltwater Row, and where they say Meltwater Row, read Clinker Street.

The rest of this section is how the first plot was made.

| tile | was | is |
|---|---|---|
| 912,908 | Adequate! (`dept_store`) | the dealership (`vtol_dealer`), door south onto Marrow Street |
| 912,913 | waste ground on the corner of Foundry Way and Meltwater Row (`zone_lot_912_913`) | Adequate!, moved whole, door north onto Foundry Way |

912,908 is a corner plot. Marrow Street runs along its south side and Meltwater Row along its west.
Marrow Street Parking, five black decks with a cyan sign, is on its east side, and The Flute, twelve
storeys of Solenne's champagne glass, is one tile further. Grass is behind it.

Adequate! moves rather than closes. `sitecheck.mjs` passes three plots it could take:

1. **911,907**, grass on Meltwater Row one tile north-west. It keeps its south door.
2. **912,913**, waste ground on the corner of Foundry Way and Meltwater Row.
3. **906,908**, the Vacant Plot on Greenside Row.

David picked 912,913. The move takes the facade's content to the new tile's zone and leaves every room, door,
furniture row and NPC with its id, the way The Slip and Any Port moved
([marrow-midrises.md](marrow-midrises.md), [grounds-for-concern.md](grounds-for-concern.md)). A moved
tile rolls a new `fh` and `h`, so the rooms are checked against the model afterwards.

## 2. The name

A shop's name is a pun followed by its trade ([building-styles.md](../reference/building-styles.md)
section 4.6). This branch is **Higher Purchase**, with HOVER CARS under it from `flags.sign_trade`.
It sells and it hires, and hire purchase is how people have always bought a car they can't afford.
The other two offered were Above Asking and Lift Off the Lot.

The name is on the tile, not in the arm. The arm's trade word is HOVER CARS (`SIGN_WORD`).

## 3. The building

A type arm, `vtol_dealer`, in
[dealership.js](../../client/game/js/panels/glass/models/dealership.js), redrawn on 2026-12-22 as a
Brakk flagship. Brakk builds freight machines, so the building is one: a glass hall held in an orange
crane gantry, with the maker's octagon wherever there's a hole in it. It was a glass box under a thin
white roof with a car on a pole before that.

- **An orange gantry round a glass hall.** Double I-columns stand on the pavement line and carry a
  deep girder round the two street sides. The hall inside is glass from floor to ceiling on Marrow
  Street and Meltwater Row, 6.7 m high, and black plate on the other two sides.
- **The girder is the sign.** On Marrow Street it has the Brakk emblem and BRAKK in block stencil
  letters, then the building's name, once. On Meltwater Row it says HOVER CARS.
- **A car in a ring.** On the corner of the roof stands an octagon ring 7.5 m across, in orange with a
  light line inside it, and a Wolverine comes out of it nose down over the junction. It's the sign you
  read from the air and from three streets away.
- **The show floor is lit for the street.** Two octagon plinths with hazard edges, the freight fan on
  the back wall, a bridge crane with a third car on its hook, and octagon lights in the ceiling.
- **Four sides.** Meltwater Row has a freight fan over the workshop's roller door past the glass. The
  back has two more fans, lit weld seams, a service door and the shaft. The garage side has slit windows.
- **A landing pad on the roof** in the middle of the tile, with nothing over it. The dealership is its own
  small VTOL field, so a car you buy is standing on it, a Merlin's LOCK catches it, and you land there to
  sell or service. The lift head behind it has an orange band and its doors face the pad.
- **The door** is a frameless glass pair between the two right-hand columns, drawn by the arm and recorded
  with `markDoorway`, so the street door's leaves stand in it.
- **Nothing moves.** The fans, the crane and the plinths are still. Movement is the exception for a small
  building.

**After dark.** The mesh shader dims a flat and takes its colour out at night unless its night colour is
much brighter than its day colour, or strongly coloured and bright. The display cars kept their day paint,
which is why they came out grey behind the glass. The arm's `litPaint` gives a car a night colour
that passes, so the orange stays orange.

**Materials:** the garage's black (`ty_sdeck_black`) for the plate and Halcyon's mirror steel
(`ty_hf_mirror`) for trim. The orange is the maker's, from `DEALER_STYLE`.

**The maker is data.** The arm names no maker. `DEALER_FEATURE` in
[client/shared/dealer-display.js](../../client/shared/dealer-display.js) picks one, `DEALER_STYLE` has its
colours, `stencilWord` its letters and `dealerEmblem` its badge. The same file has `DEALER_BAYS` (which car is on
which bay), `DEALER_PYLON` (the ring's car), `DEALER_PLAN` (the plan) and `dealerSet()`, the list of every fixed
piece on the floor. The arm and the walked room both draw that list, so the street and the room show the same floor.

**What it costs.** The four cars are real meshes, drawn as adornment so the collision capture never sees them. The
model is 2,944 faces in `glmesh.mjs`, against 2,217 for the building it replaced. All the models together are
173,108, inside the budget's 3% margin, so the budget wasn't raised.

**Map icon:** `bldg_vtol_dealer.svg`, a wedge car over a pad ring, made in the same build.

## 4. The rooms

The rooms fit the model. One floor is walked, plus the roof.


| room | what it is |
|---|---|
| **The showroom** (`zone_dealer_marrow_showroom`) | The glass hall, 14.4 by 10.1 m and 6.7 m to its ceiling. An orange Wolverine and a Hedgehog on plinths by the glass, a Wolverine in grey primer on the crane, the freight fan over the sales desk, four paint panels on the east wall, and the BRAKK badge, SKY PAD and STAFF ONLY as wall signs (`decor.signs`). The lift is in an orange portal like the street door's. The sales desk is at the back, facing the door with room to stand behind it, flagged `serves`, with the showroom computer beside it. To the [shop-interiors](shop-interiors.md) standard: `face`, `doors`, `street_door`, `panes` on the front either side of the door and the Meltwater Row wall |
| **The lift** (`zone_dealer_marrow_lift`) | A glass lift in the back wall, `in` from the showroom, with two stops: G, the showroom, and the roof |
| **The Sky Pad** (`zone_dealer_marrow_pad`) | The roof, an open deck (`flags.room.open`) with a parapet, the yellow ring and the H (`decor.pad`) and lamps. `in` is the lift. It names the field with `hangar_ramp`, so `embark` works up there. It's 11.4 m wide, from the party wall to clear of the ring. It stands on the roof slab (`flags.room.slab: 0.79`, which puts its deck a centimetre over the model's roof), not in the plane of the ceiling below: building-graph.js lifts an open landing by its slab, or its floor fights the ceiling under it |
| **The plant room** | Under the showroom: the junction box and the chargers' switchgear |

Every room has a `power_zones` row and a light.

`node scripts/content/vtol-dealership.mjs --floor` writes the show floor, its fittings, the Sky Pad and the front's
words from `DEALER_PLAN`, and leaves the staff, the sales flags and everything else alone. Run it after changing the
plan. `flags.room.display` keeps people and furniture off the plinths; the floor is drawn, cars and all, by `panels/room-display.js`
as a part of the room (`displayExtra`), so a room walked in GLASS has them without a stand.

**Walking in.** The showroom has no `hangar_interior`: that flag opens the hangar's full screen as you
enter, which is what stopped you at the door until 2026-12-09. Now you walk through the glass door
into the room as into any other, and the desk and the computer are where you buy.

![The showroom in ROOM](img/vtol-dealership-showroom.png)

![From Marrow Street, before it moved](img/vtol-dealership-front.png)

**Staff.** Two people on the floor, both with plain names and plain speech
([house-voice.md](../reference/house-voice.md)): Lucian Varney, the sales manager, behind the desk, and Marlowe Dax,
the technician, who talks about charge and fans. They share The Flute 7B, which is still their home. Neither sells through a shop panel:
the desk opens the dealer's counter.

**The showroom computer** stands beside the sales desk (`flags.room.kiosk`, a pedestal with a glass screen). From across
the room it goes through every car the dealer sells or hires, turning, one at a time. Press F at it and you lean in until
you can read it, with the whole glass and some wall round it in view: A and D look through them, BUY and HIRE ask first and then send
`buy <type>` or `rent <type>`, and YOURS lists your own cars here with SERVICE. The desk's own key
goes to it too. The lean has a lens of its own, so the mouse wheel's zoom doesn't add to it, and it's back to normal when you leave.

**A sale ends on a page of its own**: SOLD (or HIRED), her name, tail and what you paid, where she is and how to get to her,
with DONE and TO THE LIFT. The kind's `list` says the way (`how` and `go`). The pad has the one you've just bought standing on
it, in place of any other of yours (`lastBought` in flight/acquisition.js). Cover is offered in the log only: it was a popup
until 2026-12-28, which came up over the glass and left the keys in the command box.

**Leaving always works**: Esc, F, or the STEP BACK key on every page, wherever the keys last were, and Esc leaves the screen
before it leaves big-screen mode.

Only the turntable is drawn for each picture, from a mesh thinned for the screen (vehicle-lite.js) and with no
surface detail on it; the rest of the page is kept until it changes. The full models took up to 135 ms a picture, which is
what slowed the showrooms until 2026-12-24. The page is painted on a canvas (hangar-kiosk-screen.js) and drawn on the glass as part of the room, so
whatever is in front of it covers it; until 2026-12-22 it was a web page bent over the picture, which showed through. It's the hangar's display (room-hangar-kiosk.js) on the flight
plugin's `aircraft_desk` stand kind, the same as the airport terminal's: a room with a display and no `stand` is a desk,
so nothing is brought down onto the showroom floor and `callup` sends you up the lift to the pad.

**The cars wait on the Sky Pad.** A car bought or hired here is parked at this field, and the Sky Pad names it, so
you take the lift up and `embark`. Until 2026-12-09 the facade carried `flags.delivers_to: zone_seam_914_908`, and
the lift went to Marrow Street Parking's roof next door; that flag still works for a dealer with no pad of its own
(acquisition.js `park` and `noteDelivery`), and the garage's roof no longer has a way west into the dealer.

## 5. Sales

No new plugin and no new verb. The flight plugin already sells, hires, stores, services and buys
back aircraft at any field with a dealer and a rental desk ([systems-flight.md](../systems-flight.md)),
and a hover car is an aircraft row. So the dealership is a field:

- **The facade is a VTOL-only airfield** (`af_dealer_marrow`: `dealer`, `rental`, `vtol_only`, `charge`
  only). Its roof pad is where a bought or hired car stands and where you land to come back.
- **The showroom names that field** with `flags.hangar_ramp`, as a terminal's
  rooms do. So `buy`, `rent`, `sell`, `hangaract`, `repair`, `refuel`, `tune` and `paintset` all
  work inside, the hangar counter is dealt when you walk in and closed when you leave, and the log
  rung prints the same list as text.
- **The stock is the hover cars and the hover bikes.** The field's tile carries
  `flags.dealer_stock: "hover_car, hover_bike"` (one segment or several, split by commas), and
  `acquirableTypes` (flight/state.js) then offers only the `aircraft_types` rows whose
  `data.segment` is one of them. That's content on both sides: a fifth
  car appears in every dealership when its row is marked, and a dealership in another town is a
  tile with the flag. A field without the flag sells what it sold before.
- **One maker's dealer** carries `flags.dealer_maker` as well (here `Brakk Motor Works`), matched on the type row's
  `data.maker` by `dealerMakerOf`. It holds for the counter, the screen and the typed verbs alike. A maker nothing is
  made by is an empty lot, never everybody's stock.
- **To the depot standard** ([depot-shell.md](../reference/depot-shell.md)) by inheritance: the
  counter is `hangar-bay.js` on the shared shell, a card seats you (`hangaract launch`), the bay
  overlay services the car on the pad, selling is held, and a purchase ends with the Fly her key.
- **Parking is up Meltwater Row.** The Sky Pad holds the car you just bought; Marrow Street Parking's
  carousel is where you keep it, free, with `garage park` and a ticket. The sales manager says so.

What this leaves out is in section 7.

## 6. Building it, in order

1. The arm, the display table, the registrations, the icon and the bakes.
2. `scripts/content/vtol-dealership.mjs`: the facade, rooms, power, lights, fittings, staff and the
   airfield row.
3. `dealer_stock` in the flight plugin, with its regress checks, flags-keys row and tagCatalog
   entry.
4. Adequate!'s move, once the plot is picked.
5. The finished cars onto their bays as the cars session lands them.

## 7. Not in this build

- The turntables turning in GLASS.
- A test flight as its own thing. Hiring a car for an hour is the test flight.
- One car per pad. Nothing yet stops two cars standing on the roof pad, as nothing stops two
  Merlins locking onto one car park pad.
- Finance. The name is a joke about it; you pay in full.

## 8. Where it stands (2026-11-22)

After the move (2026-12-22) the building was looked at in the Modelshop from its two streets, the corner and the air, by day
and night, and the floor and the Sky Pad in the Room Lab. A thin white line lies across the Sky Pad's deck there. It's
one of the model's own light lines showing through, and it isn't fixed.

- **Checked by eye:** the arm in the Modelshop by day and night, from the street, the corner and the air; the showroom in the Room Lab with all four cars; the street door, which fits the model's own doorway (`street-doors.mjs --list`: 1.6 m wide, 2.1 m high).
- **Not checked by eye:** the building in the game itself, beside the garage and The Flute, and Adequate! on its new plot.
- **Gates run and green:** `content/lint.mjs`, `shapes/smoke.mjs`, `lite/smoke.mjs` after `lite:bake`, `street-doors.mjs`, `content/building-stage.mjs`, `perch.mjs`, `anchored.mjs`, `armtables.mjs`, `imports/smoke.mjs`, `docs/links.mjs`.
- **Gates red for other buildings:** `room-stage.mjs` (six rooms, none here) and `glmesh.mjs` (`otoolessurplus`).
- **The mesh budget went up by 4,500 faces** (`glmesh.budget.json`), which is the five display cars: body and glass at full detail, the fan ducts coarse, no feet.
- **Not run:** `npm run test:regress` (it stops the dev server), so the new flight checks are unproven.
- **Adequate! has no `flags.room`**, so there was nothing to re-fit when its tile moved; its model is bound by name and went with it.
- **Lights import off.** After a deploy, `node --env-file=.env.prod scripts/content/seed-runtime.mjs` turns the showroom's on.
- **The Lite bake and the flight-world snapshot are in the working tree, not in this commit.** Both are single files that also carry other sessions' uncommitted buildings.
- After dark the cars behind the glass were dimmer than they should be (fixed 2026-12-22, section 3).
- A callup stand in the showroom, so your own car comes down the lift onto the floor, isn't built.
- In the Modelshop the name board shows the preview's placeholder name; in the world it's the tile's.

### The redesign (2026-12-09)

- **Checked by eye in the Modelshop:** the street door open and shut by day and night (no panel in the doorway); the
  showroom walked in GLASS (one-world, `__interiors({ keep: true })`) with both cars, the Brakk badge, the name, SKY PAD
  and STAFF ONLY; the lift doorway; the Sky Pad with its ring and H and the pylon's Wolverine beside it.
- **Wall signs in every room walked in GLASS.** Until this build only a stadium's room drew its `decor.signs` and
  `decor.marks` (room-stadium.js); freelook-view.js `owSignsTick` now lays them on for every other room. Checked here
  by handing the Modelshop's room the same decals; not seen in the game itself.
- **Not checked by eye:** the
  lift ride, buying a car and finding it on the pad, all of which need the game.

### The Brakk flagship (2026-12-22)

- **Checked by eye in the Modelshop and the Room Lab, day and night:** the building from the street, the pavement, the
  corner, the back and the air; the show floor from seven places; the Sky Pad.
- **Not checked by eye:** any of it in the game itself, the staff at the desk, and the showroom computer at its new
  place between the lift and the desk (it's drawn only when the server sends the room's vehicles).
- **The lift car shows through the wall.** From across the room the lift car's rail and lamp flicker through the back
  wall round the lift. It did before the redesign, and it's the room renderer's, not this building's.
- **On landing:** re-bake Lite (`npm run lite:bake`) and the shapes (`npm run shapes:bake`) from the merged tree, and
  import the content: there are three new furniture rows (the crane, the fan and the paint panels).
