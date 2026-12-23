# Cockpits up close

**Status: stage 1 built (2026-12-22): the painted materials in every seat, the Merlin's cab finished, and the forward-view gate with its counts ratcheted. The rest of the fleet's layouts are design, and wait on a yes to the look.**

Two things are wanted of every cockpit: surfaces that hold up at half a metre, and every control in the view straight ahead, whole, uncovered and big enough to click. The lettering standard is [cockpit-lettering.md](../reference/cockpit-lettering.md).

## The materials

`RENDER_TUNE.cabDetail`: 2 is all of it, 1 is the phone's (one read a pixel off a 256 px set, no wear layer, no edges), 0 is the old grain.

- **The layers** are painted in code by `gl/core/detail/cabin-families.js`, with the painter the city's detail uses: leather, seat cloth, roof lining, suede, plastic, rubber, brushed and cast metal, paint, walnut, carpet, carbon, perforated and quilted leather, and one of wear that goes over the rest. Each is a colour, a normal and a gloss. `cabin-textures.js` paints them in two workers and uploads them as one array: 21 MB of video memory at 512 px, 5 MB at 256. The old grain draws until they're ready.
- **Size is the point.** The roof lining used to be drawn at 5 to 25 mm a thread and each face had its own origin, so a curved roof read as rubble. A knit is now 1.5 mm, a hide's grain 2.5 mm, and a face's grain is laid in the cab's own frame, so it runs on across a curve. `CABIN_MATS` holds each material's size, relief, gloss and wear.
- **The relief** (`gl/core/glsl/cabin-material.js`) bends the normal the cabin is already lit by. On a box it also rounds the edges, wears them on paint and metal, and stitches a seam 9 mm in on hide and cloth.
- **Curves** are lit as curves: once a part has stood a frame unchanged, `roundCabin` in windshield.js averages the normals where its faces meet. A part that's rebuilt every frame stays flat.
- **Sunlight** goes over a knee (`cabKnee`, `cabTop`), so a hide, a carpet or white paint keeps its colour in direct sun.
- `K.tube` in interior-kit.js is one unbroken tube along a line of points. Use it for a rim or a grip: a run of rods opens a gap at every joint.

A seat gets all this from the material its colours are already registered under. A roof or a wall registered as `fabric` is drawn as lining. `suede`, `carbon`, `perf` and `quilt` have to be asked for.

**What it costs.** On the Merlin at 1920 by 1080 over the Modelshop's city, twelve interleaved runs, whole frame with the GPU waited for: 41.1 ms off and 42.2 ms on with the stick still, 50.0 ms off and 49.1 ms on with it moving. The paired differences (+0.5 and -2.4 ms) are inside the noise. It wasn't measured in the live game or on a phone.

## The gate

`node scripts/shapes/cockpit-forward.mjs` measures every control in every seat from the head-level view on a 1280 by 720 frame, over the whole of its hit circle. A control fails if any of it is off the frame, if over a tenth is behind something nearer, if another control crosses it, or if it's under 24 px across. Lettering fails when over a quarter of it is covered. `--table` prints the fleet, `--seat <id>` one seat's faults, `--update` locks in a fall. `cockpit-forward.json` holds the counts still allowed, and it should end empty.

Exempt: the pedals (under your feet, worked by Q and E), and the door pull and OUT on the doors beside you.

Not covered yet: the hover bikes' own eye height and lean, and the podracer's fitted parts. The Reaper's labels "1" to "11" are one dial's figures and count as eleven.

## The survey

41 seats and 500 controls: 297 faults now, plus the 19 the Merlin had. Surfaces are what was wrong before the materials went in.

| Seat | Surfaces, before | Clutter | Controls and lettering at fault |
|---|---|---|---|
| Merlin (done) | wheel all one grey and in segments, hide flat | eight keys on a hub that hid the map, the lamps and the paddles | was 19, now 0 |
| Hornet | roof lining like rubble, whites burnt out | clear | none |
| Wolverine | dark and flat | keys bunched left of the wheel | throttle off the frame; CABIN and HUD covered; BOOST on LIGHTS, PIT on PANEL; 4 labels |
| Wraith (last, see below) | grain far too big, hide white in sun | LIFT stalks and rim over the drive keys | PIT, map, HUD and both LIFT covered; 6 overlaps; 1 label |
| Drake, Noir, Quackhawk | walnut burnt yellow in sun, hide flat | three boards deep | 10 controls and part of the yoke off the frame; 3 map keys covered; 1 overlap; 1 label |
| Drake 2076 | fair | two banks of keys set edge to edge | yoke part off; 10 overlaps |
| Trucks (stock, four 2076) | cloth coarse on the Barrow and Courier 2076 | clear | none in the switch banks; the radio and the gauges aren't clicked, so aren't counted |
| Mule | flat paint, whites burnt out | overhead crowds the view | yoke, flaps, trim, dome off; throttle covered; 2 labels |
| Mule 2076 | fair | clear | yoke and 3 throttles off |
| Leviathan | flat paint | two rows of dials hidden by the yoke | 12 off, gear and map covered, 18 labels |
| Leviathan 2076 | fair | clear | 5 throttles off |
| Reaper | flat paint | side consoles behind the eye | 8 off, gear covered, 18 labels |
| Reaper 2076 | fair | clear | yoke and 3 throttles off, PANEL on the map |
| Shrike | flat paint | clear | yoke, throttle, trim, flaps off; 4 switches too small |
| Shrike 2076 | fair | clear | throttle and trim off |
| Locust | flat paint | clear | throttle, flaps, trim off; 3 switches too small; MASTER covered |
| Locust 2076 | fair | clear | throttle off |
| Grasshopper | roof cloth coarse | a front seat between you and the board | dome, throttle, trim off; 3 too small; 2 covered; 3 labels |
| Grasshopper 2076 | seat burnt out | clear | throttle and trim off |
| Mayfly | fair | switches behind the yoke | yoke and trim off; 4 switches covered; 9 labels |
| Mayfly 2076 | fair | clear | yoke and throttle off |
| Carcass | fair | worn on purpose | yoke, throttle, trim, flaps, map off; 2 labels |
| Carcass 2076 | fair | clear | yoke, throttle, trim off |
| Dragonfly | roof cloth coarse | small board, far off | yoke and throttle off; 7 switches too small |
| Dragonfly 2076 | fair | clear | throttle off |
| Viper | flat | consoles behind the eye | 6 off, 4 labels |
| Viper 2076 | fair | clear | yoke and throttle off |
| Hydro, Gamecock, Spur | wheel in segments, dash near black | rim over the switch names | trim tabs covered, 3 to 6 labels each |
| Skiff | plain | motor controls behind you | 9 off, tackle box covered, 5 labels |
| Echelon bridge | plain | labels behind the wheel | 15 labels; it has no 3-D controls |
| Podracer | fair | clear | both levers part off |
| Hedgehog, Swift | little to see | clear | START, HOVER, BOOST off; 1 label |

## The order for the rest

1. **The hydro class** (Hydro, Gamecock, Spur) and the **Wolverine**: small jobs that share the Merlin's fixes.
2. **The Drake family**: the most faults of the seats people love, and the walnut shows the materials off best.
3. **The working aircraft**: Mayfly, Grasshopper, Locust, Shrike, Dragonfly, Mule.
4. **The big boards**: Leviathan, Reaper, Viper, where whole consoles come forward.
5. **The 2076 editions**: mostly a yoke and throttle to bring onto the frame.
6. **Carcass, Skiff, the bikes, the podracer, the bridge's labels, the trucks' trim.**
7. **The Castellan cab**, once its redraw is on `main`.

Move or regroup a control rather than drop it, and keep each maker's own look.

## What the Merlin changed

- The yoke is one tube in suede with a whipped red seam, carbon across the foot. The hub is only the screen.
- BOOST and PIT are under the thumbs, with HOVER, START and LOCK in a row below the screen. LIGHTS, PANEL and CABIN moved to the fascia by the HUD knob.
- The lift paddles stand in the open either side of the hub.
- The warning lamps are on the shelf with the shift lights. The map, fans and energy pages are left of the wheel, and the clock is over the map.
- The setup menu now covers the map while it's open, so the map's key stands down until it shuts.
- The passenger's two vents are gone, and the roof rail's light stops behind your eye, where it used to cross the windscreen.
