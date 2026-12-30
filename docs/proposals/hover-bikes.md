# Hover bikes: a class beside the hover cars

**Status: phases 1 to 3 built and phase 4 started (2026-12-04): the Brakk Hedgehog's model, the class, its type row, its flight and road rows, its seat (the bike under you, your arms on the grips, a HUD pod), lean, the rider seen from outside, and its listing at Higher Purchase; the dash lettering is design. All three have recorded engines in the seat (2026-12-29, [Engine sound](#engine-sound)). The second bike, the Corvane Swift, is wired in the same way (2026-12-12, [The Swift](#the-swift)): its model, rows, seat and HUD are built, and its triangle count and its rider from outside are still to check. The third, the Castellan Courser, is built whole, voice included (2026-12-22, [The Courser](#the-courser)). Getting on and off in 3D, leaning on the keys and your own figure from the saddle are built (2026-12-18, [On and off it](#on-and-off-it)). The reference it was traced from is `tools/mesh-gen/out/hedgehog` (a rugged cruiser in olive armour plate); it's a tool input only and never ships.**

A hover bike is a one-rider machine, smaller and cheaper than a hover car and more exposed. It
borrows most of what the hover cars already have ([hover-cars.md](hover-cars.md)) and adds what an
open saddle needs.

## What it shares with the hover cars

- The flight model, the WASD keys and HOVER, LOCK, BOOST and PIT on K, L, Space and U, and landing
  itself when you let the lever down ([the settle](road-vtol.md#how-the-four-work-as-built)).
- An aircraft row, so hangars, liveries, fuel and repair work with no new tables.
- The fan and boost sound in `engine-audio.js`, the HUD colours and underglow.
- A maker from the same list as the cars, with its own light line and badge.
- The depot standard ([depot-shell.md](../reference/depot-shell.md)) and a dealer listing.

## What it does differently

- **Repulsor discs** in place of four fans: the Hedgehog has one under the nose and a pair under the
  tail. No feet: it settles on a skid frame when it's powered down.
- **One rider, open saddle, no doors.** You get on and off; there's no cabin to enter. Getting on is a move you
  watch ([skydiving.md](skydiving.md#getting-on-and-off)): both hands to the bars, the leg out long behind and
  over the tail. How high it goes is the row's `tail`, the top of the bodywork behind the saddle, and
  `scripts/shapes/ride-seats.mjs` fails if the shoe touches the bike, goes more than 14 cm over it, or the knee
  rises more than 12 cm above the hip.
- **Its true size on the street.** A bike stood near you is drawn at its `lengthM` (`hoverStreetMul`), so the
  figure's hands and feet meet the bars and pegs.
- **It leans.** Roll follows turn rate, so the body banks into a corner. The bank is for the look and
  for the rider's view; the flight model doesn't change because of it.
- **The cockpit is bars and a dash**: handlebars with grips, a small instrument pod and the nose
  ahead. The rider's own arms and legs are in view.
- **The rider shows from outside.** Other players see a figure on the saddle, not an empty bike.
- **Weather and hits reach the rider.** Rain, cold and incoming fire aren't stopped by a canopy.

## Where it lives

- The class list is `client/shared/hover-bikes.js`, beside `hover-cars.js`. Code asks
  `isHoverBike(cls)`, and anything both classes do asks `isHoverCraft(cls)` and reads the row with
  `hoverCraft(cls)`. Code about the cars' doors, yaw jets, pusher or cabin keeps asking `isHoverCar`,
  so a bike never gets them. The boost flame asks `isHoverCraft` and draws one jet per mouth in the row's
  `nozzles`; a bike without them (the Hedgehog) shows none.
- The model is `scripts/shapes/concepts/<id>.mjs`, built on `hoverbike-lib.mjs` (discs, skids, bars,
  bevelled plate) over the cars' `hovercar-lib.mjs`. It writes `content/vehicle_models/mesh_<id>.json`;
  never edit the mesh JSON, and run `npm run vehicles:bake` after the script.
- The seat has no cabin. cockpit.js asks for `seatModel: 'body'`, and windshield.js draws the whole
  mesh from the seat instead of only its posed pieces, slid by the row's `seatSlide` so the eye is over
  the saddle (or the tank, for a tucked rider), and carried the row's `seatEye` (0.11 tiles unless the
  row says) under the eye at any height so the bike doesn't stay on the road when
  you climb. The seat's near plane comes in to 0.01 tiles (`nearMax`), or the bars, which are
  about half a metre off, are clipped.
- The bike and its controls are drawn two ways, the bike as a mesh in the world and the dials and keys as the
  seat's room, and they're held together by one sum. From the saddle the bike and its rider are laid out level
  and put through `bodySeatMap` (windshield.js), which is the room's own `seatAttitude`. Turning the mesh by the
  real pitch and bank instead left the dials in the sky in a dive. `scripts/shapes/ownship.mjs` checks it.
- The rider's arms are in the mesh, not the seat's shell: `riderArms` in `hoverbike-lib.mjs` builds
  them off the same numbers as `bars()`, and they carry `when: 'rider'`, a channel that's on only
  from the bike's own seat. Only the mesh knows where its grips are, so the gloves can't drift off
  them, and outside the bike stands empty.
- What the shell adds is the HUD pod on the bar clamp (`client/shared/interior-hedgehog.js`): speed,
  height, heading, the mode word, and charge and hull bars. Beside it is a console of three keys you click
  from the seat, START, HOVER and BOOST, running the cars' own `ck:master`, `ck:hover` and `ck:boost`
  (cockpit.js). They're told apart by shape (a round button, a pill, an arrow pointing ahead), colour (red,
  cyan, orange) and symbol, with the name under each in the maker's face. The bike's `interior-<id>.js`
  places and dresses the console (`keys`: `skin` 'brakk' or 'corvane'). Each
  bike has its own `interior-<id>.js` built on `bikeSeatProfile` there, with its own pod, eye height and
  the maker's ink. A pod on the bike's own mesh is drawn as its screen alone (`box: false`), fitted to
  the mesh's face from the Modelshop's seat shot, and its lettering scaled (`text`) until
  `cockpit-controls.mjs` passes it at 20 arcmin.

### What phase 2 wired

- The id on the mesh list in `vehicle-model-schema.js`, and `ac_hedgehog.json` (one seat, segment
  `hover_bike`, 9,500 to buy, 130 an hour).
- `hedgehog` and `hedgehog_road` in `flight-model.js`: lighter than any car, the quickest roll and yaw,
  a good climb, and a lower top speed on the road. In the air the bikes are now the faster ([Speed in the air](#speed-in-the-air)).
- The class lists: `AIR_CLS` and `VEHICLE_CLASSES` in `windshield.js`, `TRUE_LEN` in `room-hoist.js`,
  the outside voice in `seat-audio.js`, and `CONTINUOUS_TYPES` in the flight plugin.
- `isHoverCraft` where a bike acts as a car: HOVER, LOCK, BOOST and PIT (`merlin-modes.js`), the
  cockpit's theme, yoke label, engine gauges and flap switch, the mini yoke, the chase view's ride
  height and the wash over water, and in the flight plugin underglow, stepping off on foot and a
  scrape on a wall.
- Until phase 4 it borrows the Wolverine's voice (`VOICE_BORROW` in `engine-audio.js`).
- Your own bike's rider is you (2026-12-12): on boarding, `sendFlightSim` sends your worn Pack rows as a
  `flight_ctx` with `rider` (the boat helm's `self`), and the chase view seats your close-up figure
  (angler.js `anglerFigure`) on the saddle. Somebody else's bike still shows a crew stand-in, since a
  contact carries no look.
- The lean no longer leaves bare corners: the city is pasted under the seat's bank rotation, so under
  a bank the GL frame is rendered larger by `overscan` (windshield.js `_frameOverscan`, gl/world.js
  `glWorldPass`) and pasted back offset. Every aircraft's bank gets the same fix.
- Near detail (the `wear` parts in `hedgehog.mjs`): a fuel cap, mirrors, a hazard band and plate on the
  tail, weld beads, and chips to bare steel. The plates bring their own bolts.
- The Hedgehog was remodelled on 2026-12-22, 1,686 faces near to 3,395. Its smooth pods and blank slabs
  went for armour plates with worn edges over a dark hull (`panel`), a louvred scoop in each cheek, finned
  cylinders with headers and a drilled silencer, a tube frame, a repulsor pod at each end on trailing arms,
  a ploughed fender, a low screen and two strapped panniers. The bars, pegs and saddle didn't move, so the
  rider, the grips and the seat's eye are as they were. Every face carries its own `cen`: without one the
  renderer guesses which way is out from the model's middle, which is wrong for a part bolted on away from it.
- From outside the rider is the boats' driver: `drawBoatCrews` (`glass/rod-rig.js`) seats the same
  figure on the saddle, placed by the row's `rider` in `hover-bikes.js` (`bikeRiderGeom`), for your
  own bike in the chase view and anybody else's near you. He leans with the bike.
- The lean is cockpit.js's: tan lean = speed x turn rate / g, capped at 40 degrees, added to the
  drawn bank only. The sim never sees it, and other players see your bike level, since the lean
  isn't sent.
- Higher Purchase sells it: its tile's `dealer_stock` is `hover_car, hover_bike`.
- Not yet: liveries (it flies in its factory olive) and the dash lettering (phase 4).

## Speed in the air

Raised on 2026-12-24: the bikes are the fastest hover craft in the air, and BOOST is most of it.

| | Top speed (kt) | With BOOST, nose down (kt) | Before |
| --- | --- | --- | --- |
| Hedgehog | 299 | 478 | 202, 242 |
| Swift | 361 | 631 | 231, 369 |
| Courser | 330 | 527 | 218, 266 |

- Every bike has a `boostPush` now, so BOOST moves it flying level. Only the Swift had one.
- `cruise` in the flight rows didn't move. The model reads it for turning only, so slow flying between
  buildings handles as it did, and a gentle lean is still a gentle speed.
- Letting go of BOOST bleeds the extra speed off over two or three seconds (`HELI_BLEED`,
  `flight-model.js`). It used to stop dead at the limit in one frame. The hover cars get this too.
- The Courser's speed dial runs to 600 kt (`interior-courser.js`), with the red from its `vne`.
- The road rows are as they were.

## Coming down

Since 2026-12-28 a bike drops about twice as fast as a hover car with the lever down (`BIKE_LIFT` in
`flight-model.js`, spread into each bike's air row).

- With the lever on the floor it sinks at about 4,200 ft/min, where a car does 2,100. The extra comes in with
  how low the lever is (`drop`), so just under the hover it's as fine as it was.
- The settle still lands it. It starts to slow at about 65 ft, as a car does, but from twice the speed
  (`settlePerFt`), and it meets the cushion at under 250 ft/min. From 200 ft with F held it takes about six seconds, where it took ten.
- With the engine off it falls as it did.
- It has no rotor, so it has no rotor warnings and no vortex ring, as the cars haven't
  ([road-vtol.md](road-vtol.md#how-the-four-work-as-built)).

## On and off it

Built 2026-12-18, after David rode the Swift.

- **The keys lean it, never the mouse.** The cockpit's mouse stick (`mousestick.js`, armed by K) took K
  before the cockpit did, so on a hover craft or the Drake K armed the stick and the mouse tilted the bike.
  cockpit.js `stickless` keeps the stick off every hover craft and the Drake, and lets one armed in the
  last seat go. A and D lean a bike as you press, before the turn builds: the key's lean is up to 32
  degrees, growing with speed to full at 15 kt, and the deeper of it and the turn's lean is drawn.
- **GET OFF.** With the engine off and the bike stopped (`merlinParkable`), the button where a car has
  GET OUT says GET OFF and presses the disembark button, which sets her down off the cushion first.
- **Off it, you're on foot in GLASS.** cmdDisembark sends `roomstage.onfoot` with `open` (plugins/freelook:
  `open` never shuts a street view kept from before you got on) on a street tile, and `roomstage.open` in a
  room (the showroom, a hangar), 1.2 s after the cockpit's doors. On a street tile, with nobody else aboard,
  it goes at once and the street plays you getting off, as F beside a parked one plays you getting on
  ([skydiving.md](skydiving.md#getting-on-and-off)).
- **Back on from the street.** The open-tile index (`vehicle-access.js`) holds where each parked hover craft
  stands (`at`, from indexAircraft: the live craft's position when you get off, the row's tile after a
  restart). The flight plugin's `parkedCraftNear` turns them into still, empty contacts, and the street on
  foot gets them with the traffic (plugins/freelook `pushContacts`, sent only when which are there
  changes). Within reach of one you may take, yours or unlocked, F says Get on (a car: Get in) and sends
  `embark <id>` (freelook-view.js `craftNear`). Planes parked in the open aren't drawn on foot, and no
  cockpit counts a parked bike as traffic.
- **One kept at a building isn't in the street.** A dealership or a tower can be a field on its own tile, and a
  craft filed there was drawn at the tile's middle, on the showroom floor. It has no place in the street unless
  somebody got off it more than 6 m from the pad and the middle of the tile (`streetSpot`, access.js).
- **You on it, from the saddle.** The seat draws your own figure cut at the neck (rod-rig.js, `own-fp`):
  your fists on the grips ahead, your arms over the tank when you look down. It hadn't drawn since it was
  written: a fist on a grip needs a direction through it, and with no bat rig.js `boneFrames` threw every
  frame inside the crews' catch. `J.gdirL`/`J.gdirR` give each fist its grip's line (inboard), read by
  `boneFrames` and figure-rig.js before `J.batDir`. The figure rides `ownHullFrame`'s `ox`/`oy` now, so it
  slides with the bike under the eye. Each bike's `seatEye` and `seatSlide` put the eye about 9 cm above
  and 8 cm ahead of the figure's head joint, measured in the game; move the grips or pegs, measure again.
- Not yet: your own bike from the chase view where it stands under the street kit's raised walkway (the
  own-ship mask reports it clipped), and the floating stand-in arms on the showroom's display Hedgehog.

## The test bike

A cruiser after the reference: long and low, a hinged armour fender over the front disc, intake
thrusters either side of the nose, a stepped saddle and an armoured box behind it. Olive plate,
dark steel, the discs lit from below. About 3 m long.

It's the **Brakk Hedgehog** (id `hedgehog`). Brakk makes freight lift fans and sells the Wolverine
with its weld seams showing; the Hedgehog is the same idea on two discs, and a hog is a bike. Its
light line is Brakk's arc white and its badge Brakk's bolted octagon.

## The Swift

The second bike is the **Corvane Swift** (id `swift`), a sport bike from the firm that makes the
Merlin: a full fairing and smoked screen, a tank and a stepped seat in race red with a blue and white
slash, the fork dropping into the hub of one repulsor ring, a thruster pack on the swingarm and a lift
pad under the belly. 2.7 m long. Its light line is Corvane's violet, the Merlin's.

- The model is `scripts/shapes/concepts/swift.mjs`, traced off a reference on the Reference page. The
  picture has one ring with the fork in its hub and Hunyuan's mesh has two; it follows the picture.
- `ac_swift.json`: one seat, segment `hover_bike`, 13,500 to buy, 180 an hour, the lightest hull of
  the class and room for gloves. Strike Price sells it.
- `swift` and `swift_road` in `flight-model.js`: the quickest roll and the highest top speed of the
  bikes, less climb than the Hedgehog and a lower ceiling.
- Its row in `hover-bikes.js` puts the rider tucked over the tank: `seatSlide` -0.02 and `seatEye` 0.08,
  which put the eye in the rider figure's head (see [On and off it](#on-and-off-it)). `interior-swift.js` draws the readings on the mesh's dash
  pod, and its keys on a carbon pod on the tank ahead of the filler cap (Corvane's skin: a smoked face, the
  violet light line, flush glass keys, Michroma). The figure seen from outside reads the row's `rider`,
  `grips` and `pegs`; that pose isn't checked yet.
- Two paints (2026-12-22, `content/liveries/aircraft_swift_*.json`): Race Red, as delivered, and Nero,
  Corvane's black and violet, which matches the Merlin's. Nero is painted by part, so the mesh has no
  schemes. Eddie Mount's own Swift stays red: a ridden sky lane keeps the default paint.
- Its BOOST hits far harder than the cars' (2026-12-18): `boostK` 2.6 in the air and 2.2 on the road, and
  `boostPush`, a straight-ahead shove in kt/s that moves it even flying level (170 in the air, 30 on the
  road). Flying level from a hover it makes about 480 kt in six seconds; on the road it reaches about
  215 kt in two. It throws a plasma flame from each of the tail pack's four nozzles (`nozzles` in its
  row), 2.6 times the cars' length, and from the seat the field widens and the seat rumbles while it
  burns (`boostLook`).
- It's on the class lists the Hedgehog is on (`AIR_CLS`, `VEHICLE_CLASSES`, `TRUE_LEN`, `CONTINUOUS_TYPES`,
  the outside voice) and borrows the Merlin's voice (`VOICE_BORROW`) and the Hedgehog's pass going over.
- One sky lane flies it (2026-12-12): Eddie Mount's own, `eddie_run`, off the landward end of Basin Quay (910,904;
  until 2026-12-24 a pad on Marrow Street), with him on it in an open-face helmet (figure.js `moto`). It's the first ridden lane
  ([plugins/skyriders](../../plugins/skyriders/README.md)) and the first time the Swift's rider pose is seen
  from outside on somebody else.
- Not yet: cutting it down from 4,608 faces near (the Hedgehog has fewer), the street traffic lanes and the
  general sky lanes, a showroom bay, its own voice from outside.

## The Courser

The third bike is the **Castellan Courser** (id `courser`), from the coachbuilder that makes the Regent
(built 2026-12-22). A courser was a knight's fast horse. It's the touring bike of the three.

- **The shape.** Two deep, flowing wings with the repulsors inside them, so all that shows of the lift is a
  teal line under each hem. Between the wings, in the open: a girder fork, a chrome-sided tank, a sprung
  tan saddle and a polished V-twin. 2.88 m long.
- **What it draws on.** The Brough Superior SS100 for the plated tank and the big lamp, the Vincent
  Black Shadow for the engine as the centrepiece, and the 1940 Indian Chief for the skirted wings.
- **The model** is `scripts/shapes/concepts/courser.mjs`, 4,487 faces near. It's written in metres, and the
  numbers that set its shape are the tables at the top (`FRONT`, `REAR`, `TANK`, `SEAT`). The light under
  the hems is a row of lamps of kind `glow` (windshield.js): soft light with no lens, for any mesh.
- **`ac_courser.json`**: one seat, segment `hover_bike`, 16,000 to buy, 215 an hour, the biggest charge of
  the bikes. [The Carriage House](carriage-house.md) sells it.
- **`courser` and `courser_road`** in `flight-model.js`: the steadiest of the three with the highest ceiling
  and the longest range, and the slowest to roll, yaw and pull away. Its BOOST is the Hedgehog's, with a
  short flame from each fishtail.
- **The seat** (`interior-courser.js`) puts live hands on the mesh's own two chrome dials: speed with the
  charge as a teal arc round the rim, and height with the hull round it. The mode and heading are in a small
  window between them. The keys are cream caps on a walnut plate over the bar clamp, lettered in Castellan's
  deco roman. It uses `bikeSeatProfile` with two options any bike can use: `gauges`, a bike's own
  instruments in place of the pod's readings, and a `skin` given as a table.
- **Four paints**, Castellan's own: Racing (as delivered), Claret, Ivory and Midnight. Since 2026-12-29 Racing is
  green chrome (`hull`, `mat` 0.5) and the other three are lacquer. The slot is `plated`, so a repaint in the
  booth goes over the chrome and wears whatever finish the owner picks.
- **The wings, the tank and the saddle are `smooth` lofts** (`skinOf`): lit and painted a corner at a time, so
  their facets don't show. The pipes and the turned parts are `smooth` too, so the chrome reflects as round
  bars. See [glass-notes.md](../reference/glass-notes.md), "Vehicle exteriors".
- **In a room** (a showroom's floor, a depot's stand), `vehicle-floor.js` gives metal the room's polish (49) or its
  chrome (45), and a showroom says where its reflections are taken from (`probeAt`, `room-display.js`). A room only
  makes them for chrome in its own mesh, so until 2026-12-29 a showroom had none and the chrome looked like enamel.
- **Its voice is its own** (`FE_VOICE.courser` and its pass going over in `engine-audio.js`): a slow, uneven
  V-twin with some crackle from the fishtails, and the repulsors a quiet hum behind it. It has its
  own start and shutdown too. Rendered offline it sits between the Hedgehog and the Regent in level; nobody
  has listened to it yet.
- Not yet: a sky or street lane that flies it (`SKY_SPEED` and the lane bake already know it), and a
  showroom bay.

## Engine sound

**Built 2026-12-29.** Each bike's engine in the seat is a recorded motorcycle, all CC0 from Freesound: the Swift a Suzuki Hayabusa,
the Hedgehog a BMW F800GS, the Courser a Harley Sportster. The lifters under it are still the fan synth, turned down.

- **The recordings.** `scripts/audio/engine-loops.mjs` takes a stretch of a recording, follows its revs, plays it back at a
  speed that undoes them and loops it on whole engine cycles, so a pull through the gears becomes five steady notes. The
  `engine` sources in `build-field-recordings.mjs` say which stretches.
- **The throttle.** `client/game/js/panels/bike-engine.js` plays every loop at once, all pitched to the same note, and fades
  between the two nearest the revs. Opening the grip makes it louder and brighter as well as higher. It's driven every
  frame, on the road by the pedal and in the air by the lever and how far forward you push.
- **The gears.** Moving, the revs climb with the speed and drop at each change; standing, the grip revs the engine freely.
  Shutting it at high revs pops the exhaust. The gears are only heard: the flight model has none.
- **BOOST.** The nitrous hits, hisses while it flows and vents when you let go; the afterburner lights and roars as hard as
  the drawn flame (`M.flame`), so it dies down as the heat climbs. The Hedgehog has no drawn flame and gets a quieter one.
- **Tuning.** `BIKE_ENGINE` holds each bike's rev range, how fast it revs, its level, pops, nitrous and flame.
  `node scripts/audio/bike-engine-smoke.mjs --wav <dir>` checks it all and writes a ride of each to listen to.
- A bike heard from the street or another seat still has its old synth pass.

## Phases

1. The model: concept script and lib. Built. Start from the Reference page's loft of the reference (Make loft, then Copy loft), and check the script against it there.
2. The class file, a type row, flight and road rows, and flying it with the cars' keys. Built.
3. Lean, the bars-and-dash cockpit and the rider figure. Built.
4. Its voice, the maker's lettering on the dash, and the dealer listing. The listing is built.
