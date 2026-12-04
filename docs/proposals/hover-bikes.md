# Hover bikes: a class beside the hover cars

**Status: phases 1 to 3 built and phase 4 started (2026-12-04): the Brakk Hedgehog's model, the class, its type row, its flight and road rows, its seat (the bike under you, your arms on the grips, a HUD pod), lean, the rider seen from outside, and its listing at Higher Purchase; its own voice and the dash lettering are design. The reference it was traced from is `tools/mesh-gen/out/hedgehog` (a rugged cruiser in olive armour plate); it's a tool input only and never ships.**

A hover bike is a one-rider machine, smaller and cheaper than a hover car and more exposed. It
borrows most of what the hover cars already have ([hover-cars.md](hover-cars.md)) and adds what an
open saddle needs.

## What it shares with the hover cars

- The flight model, the WASD keys and HOVER, LOCK, BOOST and PIT on K, L, Space and U.
- An aircraft row, so hangars, liveries, fuel and repair work with no new tables.
- The fan and boost sound in `engine-audio.js`, the HUD colours and underglow.
- A maker from the same list as the cars, with its own light line and badge.
- The depot standard ([depot-shell.md](../reference/depot-shell.md)) and a dealer listing.

## What it does differently

- **Repulsor discs** in place of four fans: the Hedgehog has one under the nose and a pair under the
  tail. No feet: it settles on a skid frame when it's powered down.
- **One rider, open saddle, no doors.** You get on and off; there's no cabin to enter.
- **It leans.** Roll follows turn rate, so the body banks into a corner. The bank is for the look and
  for the rider's view; the flight model doesn't change because of it.
- **The cockpit is bars and a dash**: handlebars with grips, a small instrument pod and the nose
  ahead. The rider's own arms and legs are in view.
- **The rider shows from outside.** Other players see a figure on the saddle, not an empty bike.
- **Weather and hits reach the rider.** Rain, cold and incoming fire aren't stopped by a canopy.

## Where it lives

- The class list is `client/shared/hover-bikes.js`, beside `hover-cars.js`. Code asks
  `isHoverBike(cls)`, and anything both classes do asks `isHoverCraft(cls)` and reads the row with
  `hoverCraft(cls)`. Code about the cars' doors, yaw jets, pusher, boost flame or cabin keeps asking
  `isHoverCar`, so a bike never gets them.
- The model is `scripts/shapes/concepts/<id>.mjs`, built on `hoverbike-lib.mjs` (discs, skids, bars,
  bevelled plate) over the cars' `hovercar-lib.mjs`. It writes `content/vehicle_models/mesh_<id>.json`;
  never edit the mesh JSON, and run `npm run vehicles:bake` after the script.
- The seat has no cabin. cockpit.js asks for `seatModel: 'body'`, and windshield.js draws the whole
  mesh from the seat instead of only its posed pieces, slid by `seatSlide` so the saddle is under the
  eye, and carried `seatEye` under the eye at any height so the bike doesn't stay on the road when
  you climb. The seat's near plane comes in to 0.01 tiles (`nearMax`), or the bars, which are
  about half a metre off, are clipped.
- The rider's arms are in the mesh, not the seat's shell: `riderArms` in `hoverbike-lib.mjs` builds
  them off the same numbers as `bars()`, and they carry `when: 'rider'`, a channel that's on only
  from the bike's own seat. Only the mesh knows where its grips are, so the gloves can't drift off
  them, and outside the bike stands empty.
- What the shell adds is the HUD pod on the bar clamp (`client/shared/interior-hedgehog.js`): speed,
  height, heading, the mode word, and charge and hull bars. It has no controls; the keys fly it.

### What phase 2 wired

- The id on the mesh list in `vehicle-model-schema.js`, and `ac_hedgehog.json` (one seat, segment
  `hover_bike`, 9,500 to buy, 130 an hour).
- `hedgehog` and `hedgehog_road` in `flight-model.js`: lighter than any car, the quickest roll and yaw,
  a good climb, and a lower top speed in the air and on the road.
- The class lists: `AIR_CLS` and `VEHICLE_CLASSES` in `windshield.js`, `TRUE_LEN` in `room-hoist.js`,
  the outside voice in `seat-audio.js`, and `CONTINUOUS_TYPES` in the flight plugin.
- `isHoverCraft` where a bike acts as a car: HOVER, LOCK, BOOST and PIT (`merlin-modes.js`), the
  cockpit's theme, yoke label, engine gauges and flap switch, the mini yoke, the chase view's ride
  height and the wash over water, and in the flight plugin underglow, stepping off on foot and a
  scrape on a wall.
- Until phase 4 it borrows the Wolverine's voice (`VOICE_BORROW` in `engine-audio.js`).
- From outside the rider is the boats' driver: `drawBoatCrews` (`glass/rod-rig.js`) seats the same
  figure on the saddle, placed by the row's `rider` in `hover-bikes.js` (`bikeRiderGeom`), for your
  own bike in the chase view and anybody else's near you. He leans with the bike.
- The lean is cockpit.js's: tan lean = speed x turn rate / g, capped at 40 degrees, added to the
  drawn bank only. The sim never sees it, and other players see your bike level, since the lean
  isn't sent.
- Higher Purchase sells it: its tile's `dealer_stock` is `hover_car, hover_bike`.
- Not yet: liveries (it flies in its factory olive), its own voice and the dash lettering (phase 4).

## The test bike

A cruiser after the reference: long and low, a hinged armour fender over the front disc, intake
thrusters either side of the nose, a stepped saddle and an armoured box behind it. Olive plate,
dark steel, the discs lit from below. About 3 m long.

It's the **Brakk Hedgehog** (id `hedgehog`). Brakk makes freight lift fans and sells the Wolverine
with its weld seams showing; the Hedgehog is the same idea on two discs, and a hog is a bike. Its
light line is Brakk's arc white and its badge Brakk's bolted octagon.

## Phases

1. The model: concept script and lib. Built. Start from the Reference page's loft of the reference (Make loft, then Copy loft), and check the script against it there.
2. The class file, a type row, flight and road rows, and flying it with the cars' keys. Built.
3. Lean, the bars-and-dash cockpit and the rider figure. Built.
4. Its voice, the maker's lettering on the dash, and the dealer listing. The listing is built.
