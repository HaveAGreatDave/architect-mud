# Strike Price, the Corvane dealership

**Status: built 2026-12-22. Strike Price stands on 898,909 and 898,908 at the corner of Halcyon Boulevard, with its showroom, roof pad, power, stock and two staff. Section 7 lists what was checked and what is left.**

Corvane Aerospace makes warplanes (the Viper, the Reaper and the Shrike) and two things a private buyer
can have: the Merlin, a two-seat hover car, and the Swift, a hover bike. This is where it sells them. It's
the second dealership after Higher Purchase ([vtol-dealership.md](vtol-dealership.md)), which is a Brakk
showroom, and the two are meant to have nothing in common to look at. Higher Purchase is an orange crane
that shows you how it stands up. Strike Price is one black shape with a line of light on it.

![From Halcyon Boulevard at night](img/corvane-dealership-night.png)

## 1. The design

**The big idea: the building is in a dive.** One black plate lies flat on the pavement at the north end.
It climbs in a single straight line for 35 metres and stops at a sharp point 11.5 metres up, hanging out
over the street corner with nothing under it. Everything else is what fits below that plate. At the low
end a Shrike dive bomber hangs nose down, held at the same slope as the roof. At the high end stand the
cars.

**Silhouette.** It's a long triangle from the front, an arrowhead from the air and a blade from the
corner. Coldwater is full of boxes with things put on them, so the shape is what identifies it. You can
tell what it is with the lights off and the sign removed.

**Materials.** Black metal, black stone and clear glass, and nothing is trimmed. The roof is folded
once, so the two halves take the light differently and the plate reads as a solid thing with a thickness.
The glass on the corner has no post in it. Black and violet are the only two colours, and
the cars and the plane wear them too. David asked for that: Corvane has a house livery, and this is where
you see it.

**Lettering.** The name is on one small plate over the door and HOVER CARS is on the side street in
small letters. There's no maker's name anywhere outside. The Corvane emblem is laid on the roof plate, eleven
metres across, for people who arrive by air.

**Light as the background.** Black cars on a black floor have no shape. So the stands are sheets of violet
light, and the underside of the plate and the back walls are washed with it, brightest where the plate comes
out of the ground. The cars and the plane are drawn by what's behind them.

**By day** it's a black cut-out against pale neighbours, with the violet hall showing through the glass.

**At night** one unbroken violet line follows the edge from the pavement to the point and back down the
side street, and the Shrike is a black shape in the light behind the glass. There are no glow pools, no floodlights and no screens.

**In rain** the hall goes dim behind the weather and the edge line doesn't, so what you see from down the
road is the two violet lines meeting at the point.

**What doesn't move.** Nothing does. A thing that's holding still in the middle of a dive is the point.

![In rain at dusk](img/corvane-dealership-rain.png)
![From the air](img/corvane-dealership-air.png)

## 2. The site

| tile | was | is |
|---|---|---|
| 898,909 | grass | Strike Price (`vtol_salon`), door west onto Halcyon Boulevard |
| 898,908 | grass | its sealed low end (`vtol_salon_wing`, `flags.part_of`) |

It's the corner where Halcyon Boulevard turns, with Kettle Lane behind. `sitecheck.mjs` passes both tiles and
nothing was moved. It's fourteen tiles from Marrow Street, where Higher Purchase was then. The neighbours are pale and upright, which is
what a low black shape needs, and the boulevard is wide enough to see the whole length of it.

It takes two tiles because the idea does. One tile is 18 metres. At that length the climb is a ramp on a
box, and there's no room for a plane beside two cars. At 35 metres the slope is shallow enough to look fast.
The wing has no door, no name and no rooms. It's drawn by the same arm from the same plan.

## 3. The name

**Strike Price**, with HOVER CARS as the trade ([building-styles.md](../reference/building-styles.md)
section 4.6). It's a term from the options market, and the firm's other line of work is air strikes. The name
is on the tile, not in the arm.

## 4. The plan

`client/shared/dealer-corvane.js` holds every number once: `CORVANE_PLAN` (the halls, the door, the lift,
the stands, the hung plane, the desk and the shell's corners), the cars, and the fixed pieces of the halls.
The GLASS arm, the room's display and the content script all read it. **Change the plan and run
`node scripts/content/corvane-dealership.mjs`; never move a room by hand.**

`client/shared/dealer-display.js` is now a register of dealerships (`DEALERSHIPS`). A building type names
its own with `dealer` on its row in the model registry, and a room's display row names one the same way. A
third dealership is a new file beside `dealer-corvane.js` and one line there, as [Castellan's](carriage-house.md) is. Higher Purchase's geometry
was compared face by face before and after that split, and it's identical.

Two traps:

- **Standing in a building takes that storey out of the model** (`insideCut`). So the dive hall and the
  Shrike, which have no room of their own, are drawn by the showroom's display, and the roof's two blades by
  the pad's (`corvane_roof`).
- **Glass on an upright face becomes a curtain wall with lit offices in it.** The arm's uprights are `metal`
  or `tile`. It doesn't draw a sheet for the front glass at all, because a see-through flat in the mesh still
  writes depth and hid the other tile's hall.

## 5. Inside

![The show floor](img/corvane-dealership-showroom.png)

- **The show floor** is a black hall 6.7 metres high with a black marble floor. The Merlin and the Swift each have a
  stand cut to the shape of a dart, lit from inside, with the same outline in white on the ceiling.
- **The dive hall** is through a glass wall on the right. The Shrike hangs there on two rods, and a plate
  says it's for display only and isn't for sale. You can't walk in.
- **The back wall** has the desk, clear floor for the showroom computer (`flags.room.kiosk`, SHOWROOM), and
  the lift.
- **The roof pad** is the dealership's own VTOL field, `af_dealer_halcyon`. The two blades of the roof
  stand up round it on the street sides and keep the wind off.

![The roof pad](img/corvane-dealership-pad.png)

The stock is data on the tile: `dealer_maker` is Corvane Aerospace and `dealer_stock` is `hover_car, hover_bike`.
Maren Lomax sells and Dunstan Ferrand does the servicing. They share a flat in the Filament.

## 6. Generic pieces it added

- `noBloom` on a model registry row: the city's bloom isn't drawn on the building. A dark hall lit by one
  line was getting an amber glow on its back wall.
- `flags.room.tone.metal`: what a room's lift surround, lift doors and open-deck handrail are made of. Unset
  they're bronze, as before.
- `look.tone: 'black'` on a `reception` desk: a black block leaning over a line of light in the room's
  accent colour.
- `indoor` on a dealership's car: how much light is on it in the room, for a dark car in a dark hall.
- A display row whose bay has no car draws the dealership's fixed pieces alone.

## 7. Checked, and left

**By eye, in the Modelshop:** from the boulevard on foot by day, at dusk in rain and at night; from the
corner; from the air by day and at night; from Kettle Lane by day and at night; in through the open door;
the show floor by day and at night; the lift; and the roof pad by day, at dusk and at night. The rooms were
looked at both alone and as the street view on foot draws them, with the model kept and the storey cut out.

**Not checked:** the game itself. Nobody has walked in, bought a car, ridden the lift or landed on the pad on
a running server, and the people haven't been seen standing in the room.

**When it lands:**

1. `dealer_maker` has to be in the tag catalog and read by the flight plugin. Until that arrives,
   `content:lint` fails on this tile by name.
2. Import the content, then `seed-runtime`, or the lights stay off.
3. `node scripts/snapshot-flight-world.mjs`. This branch wrote its two tiles and its field into
   `flightsim-world.json` by hand, since the snapshot reads the database.
4. `npm run shapes:bake`, then `npm run lite:bake`. Never merge a baked file by hand.

**Left:** the black and violet paint on the show floor is written in `dealer-corvane.js`. The Merlin's is
its own factory paint, Nero. Once the others have a factory livery to match, point the cars at it.
