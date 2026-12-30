# Hover cars: three more starter mini VTOLs

**Status: built (2026-11-22). The class, the Castellan Regent, the Brakk Wolverine and the Vex Hornet
each have a mesh, a type row, four liveries, flight and road rows, a voice, a maker and a cockpit,
with HOVER, LOCK, BOOST and PIT working for any car in the class. Every hover car takes underglow
(Shift+G in the seat, or `underglow <colour>`); the setup menu is still the Merlin's alone. On 2026-11-30
all four got faceted cowls that stand the fans up off the body (`cowl` in hovercar-lib.mjs, `COWL` in merlin.mjs), and the
Wolverine a V8 lope and a backfire-then-roar on a sharp lift-off or BOOST release (`backfire` in engine-audio.js). On 2026-12-22 the Castellan was renamed
from the Wraith to the Regent and redrawn as a coupe with its fans inside its wings, so it no longer has cowls. The dealership on Marrow Street that sells them is a separate build.**

The Merlin is a class of one. This adds three more cars to the class, each from its own maker, so a
new player has four to pick from at the dealership on Marrow Street. They are starting cars: a
little different from each other, and none better than another.

## The class

Every hover car is the Merlin's kind of machine:

- two seats side by side, 4 to 5 m long;
- four ducted fans where the wheels would be, a pusher in the tail, three feet with mag-lock pucks;
- flight, transition and road, with HOVER, LOCK, BOOST and PIT on the same keys (K, L, Space, U), and
  landing itself when you let the lever down ([the settle](road-vtol.md#how-the-four-work-as-built));
- an aircraft row, so hangars, liveries, fuel and repair work with no new tables;
- the same price, 18,000, and the same hire, 240 an hour.

The class is listed once, in `client/shared/hover-cars.js`. Code that used to ask "is this the
Merlin" asks "is this a hover car" there, and reads the car's own flight row, road row, pusher and
length from its entry. A fifth car is a row in that file plus its own files.

## The makers

A maker sets the cabin's colours, its finish and the colour of its light line
([systems-flight.md](../systems-flight.md#cockpit-makers-and-stick-rules)). Red, amber and green are
warnings in every seat, so no maker's line is one of them. Corvane's is violet, Harcourt's warm
white, Lumen's blue and Ostler's yellow-green; the three below are teal, arc white and magenta.

### Castellan Coachbuilders

Castellan built bodies for other firms' running gear: limousines, hearses, two state cars. It bought
its fans from Corvane and its motors from whoever was cheapest that year. The works is on the east
side and still takes orders by post. Every order is countersigned "R. Castellan" in the same blue ink.
The foreman has worked there since he was sixteen and hasn't met him.

- **House look:** tan hide, dark green carpet, a wood dash, brass switchgear. Satin finish, nothing
  lacquered.
- **Light line:** sea teal, `[84, 226, 208]`.
- **Badge:** a tower on a shield, on the nose and the wheel boss.

### Brakk Motor Works

Brakk makes lift fans for freight: the units under a rig's trailer and on the dock cranes. The
Wolverine began as four freight fans a night shift welded into a frame to see if it would fly. It did.
Brakk sells it with the weld seams showing and charges nothing extra for them.

- **House look:** black vinyl, bare steel, body-colour metal on the dash. The steel is brushed and
  everything else is matte.
- **Light line:** arc white, `[214, 232, 255]`, the blue-white of a welding arc.
- **Badge:** a block-cut B in a bolted octagon, cut through by a stencil line, on the grille and the wheel boss.

### Vex Motors

Vex made delivery pods and mobility carts for Halcyon Assurance, which insures most of them. The
Hornet is the delivery pod with windows, a second seat and a licence to fly. Halcyon lists it in the
lowest premium band of anything with fans.

- **House look:** pale grey cloth with a check, cream plastic, one bright colour picked up from the
  paint. Soft sheen, wipe-clean.
- **Light line:** magenta, `[255, 110, 214]`.
- **Badge:** a V in a circle, on the nose and the wheel pad.

## The cars

| | Corvane Merlin | Castellan Regent | Brakk Wolverine | Vex Hornet |
| --- | --- | --- | --- | --- |
| id and class | `merlin` | `regent` | `wolverine` | `hornet` |
| Kind | wedge supercar | long-nosed grand tourer | blunt muscle car | upright city car |
| Length | 4.6 m | 4.9 m | 4.7 m | 4.0 m |
| Doors | gull wing, hinged on the roof rail | long doors hinged at the front | scissor doors that lift on the front edge | coach doors hinged at the back |
| Control | cut yoke with a hub screen | three-spoke wood-rim wheel | deep-dish steel wheel and a floor lever | squared wheel round one big dial |
| Liveries | Rosso, Nero, Giallo, Bianco | Racing, Claret, Ivory, Midnight | Orange, Black, Primer, Plum | Mint, Custard, Coral, Slate |

**Castellan Regent.** A coupe, 1.58 m to the roof on its feet. The cab sits two thirds of the way
back behind a long bonnet with a power bulge and two rows of louvres, and the roof falls in one curve
to a small tail. One line runs the length of the car: over the front wing, down through the door and
up over the haunch, with the cream coachline drawn along it. The fans are inside the wings, so what
you see of them is a row of gills on top and a teal light underneath after dark (`fanGlow` in
`hover-cars.js`, until the owner picks an underglow). A low oval mouth in a chrome ring, one round lamp
in the nose of each wing, one round tail lamp a side, slim chrome window frames. The side glass is one
teardrop: it follows the screen pillar down to a point, runs close under the roof, and ends in a tip
behind the door. No wing. Modelled on the Jaguar E-Type.

It was 17 cm lower until 2026-12-29, when David found it too low to get into. The roof, the glass and
the seat went up, and the bonnet and wings came up about half as far to keep it one shape.

**Brakk Wolverine.** Square and wide, with a high waist and a short strip of glass. A flat bonnet
with a scoop through it, a full-width grille with four lamps set into it, a flat tail with one
light bar from side to side, and a lip spoiler. The fans are the biggest in the class and their
housings stand proud of the body. Two stripes run nose to tail in the trim colour. Modelled on the
1970 Dodge Challenger.

**Vex Hornet.** One box, 4 m long and taller than the others, with the windscreen starting almost
at the nose and glass most of the way round. Two round lamps, a flat hatch at the back with upright
tail lamps, small fans tucked into the corners. Modelled on the 1959 Mini and the Honda e.

Each has a mesh written by `scripts/shapes/concepts/<id>.mjs` into
`content/vehicle_models/mesh_<id>.json`, with its body stated once in `client/shared/cabin-<id>.js`,
and its own cockpit in `client/shared/interior-<id>.js`.

## Balance

Eight numbers a player can feel. The Merlin's are the baseline and don't change.

| | Merlin | Regent | Wolverine | Hornet |
| --- | --- | --- | --- | --- |
| Cruise (kt) | 175 | **186** | 172 | 162 |
| Roll (deg/s) | **62** | 56 | 58 | 61 |
| Yaw (deg/s) | 80 | 76 | 74 | **88** |
| Climb (ft/min) | 3000 | 3000 | 3150 | **3200** |
| Road pull-away (kt/s) | 18 | 17 | **19.8** | 18.5 |
| Road top speed (kt) | 120 | **128** | 120 | 110 |
| Endurance (charge over burn) | 563 | **619** | 514 | 587 |
| Hull | 12 | 12 | **13** | 11 |

What each leads on, and what it gives up for it:

- **Merlin:** the quickest roll. It has the second shortest endurance and nothing else of its own.
- **Regent:** the fastest across country and the longest legs. It's the slowest to roll and the
  slowest off the line.
- **Wolverine:** the hardest launch, the toughest hull, and a BOOST that adds a little more (90%
  against the Merlin's 85%). It has the shortest endurance and the slowest yaw.
- **Hornet:** it turns in the least room, in the air and on the road (104 deg/s of steering against
  the Merlin's 95), and climbs best. It's the slowest in both modes and has the thinnest hull.

Everything else is the same on all four: price, hire, seats, charge type, ceiling, BOOST's heat
and cool times, PIT's 16 kt, ride height, and the pad rules. Cargo is 15, 16, 15 and 14.

### How it's checked

`scripts/hover-cars.mjs` is the class's gate. It reads the eight numbers out of the flight rows and
the type rows (it doesn't keep its own copy) and fails if:

- any number is more than 10% from the Merlin's;
- any car is at least as good as another on all eight (that car would dominate);
- any car leads the class on no number, or trails it on none;
- the eight percentages against the Merlin add up to more than 4 points either way for any car, so
  no car is a little better at everything.

It then flies each car through the Merlin's own mode checks: HOVER down and up, the road row, BOOST
to the cut-out, PIT, and LOCK onto a car park pad. `scripts/merlin-modes.mjs` stays as it was.

## What's built

| Piece | Where |
| --- | --- |
| The class: one list of hover cars, and what differs between them | `client/shared/hover-cars.js` |
| HOVER, LOCK, BOOST and PIT for any car on its own rows | `client/game/js/panels/merlin-modes.js` (`newMerlinState(cls)`), gated by `scripts/hover-cars.mjs`; the Merlin's own gate is unchanged |
| The class in the seat, the renderer and the server: doors, yaw jets, the pusher, the boost flame, the wash over water, the road scrape, stepping out on foot | `cockpit.js`, `windshield.js`, `plugins/flight/index.js`, each asking `isHoverCar` |
| A body as a surface, shared by a car's exterior and its cockpit | `client/shared/cabin-hovercar.js` |
| The exterior machinery every car has: fans, jets, feet, doors on four kinds of hinge, the glass frame | `scripts/shapes/concepts/hovercar-lib.mjs` |
| The room every cockpit is built in, off the car's own body | `client/shared/interior-hovercar-kit.js`, gated per car by `scripts/shapes/cockpit-hovercar-lib.mjs` |
| The Castellan Regent | `cabin-regent.js`, `scripts/shapes/concepts/regent.mjs`, `mesh_regent.json`, `ac_regent.json`, four liveries, `regent` and `regent_road` in `flight-model.js`, `regent` in `engine-audio.js`, `castellan` in `interior-brands.js`, `interior-regent.js`, `scripts/shapes/cockpit-regent.mjs` |
| The Brakk Wolverine | `cabin-wolverine.js`, `scripts/shapes/concepts/wolverine.mjs`, `mesh_wolverine.json`, `ac_wolverine.json`, four liveries, `wolverine` and `wolverine_road` in `flight-model.js`, `wolverine` in `engine-audio.js`, `brakk` in `interior-brands.js`, `interior-wolverine.js`, `scripts/shapes/cockpit-wolverine.mjs` |
| The Vex Hornet | `cabin-hornet.js`, `scripts/shapes/concepts/hornet.mjs`, `mesh_hornet.json`, `ac_hornet.json`, four liveries, `hornet` and `hornet_road` in `flight-model.js`, `hornet` in `engine-audio.js`, `vex` in `interior-brands.js`, `interior-hornet.js`, `scripts/shapes/cockpit-hornet.mjs` |
| The three emblems, drawn once for the car, the cockpit and any sign | `client/shared/hover-car-emblems.js` (`HOVER_EMBLEMS`) |
| What a dealer stocks by | `data.segment: "hover_car"` and `data.maker` on each of the four type rows, the Merlin's included; `scripts/hover-cars.mjs` fails a hover car without them |

The Merlin keeps its own older files (`cabin-merlin.js`, `merlin.mjs`, `interior-merlin.js`): the
shared ones were written from them and it wasn't ported back.

**The Regent's cockpit.** A walnut board under a hide roll, two big dials (KNOTS and FEET) either
side of three warning lamps, small dials for CHARGE, FANS and LIFT round the chart, four brass
toggles (START, LIGHTS, PANEL, CABIN), four ringed push buttons (HOVER, LOCK, BOOST with its heat
arc, PIT), a HUD knob, a wood-rimmed wheel on three drilled spokes and two brass stalks behind it
that step the lift. Fluted tan seats, green carpet, a glovebox with the car's name on it.

**The Wolverine's cockpit.** A flat steel dash with a painted top rail, a ribbon speedometer the
width of the wheel, a height counter, bars for CHG and LIFT, three warning lamps, a tachometer for
the fans on a pod on top of the dash, four rockers (START, LIGHTS, PANEL, CABIN), four square push
buttons in a block (HOVER, LOCK, BOOST with its heat bar, PIT), a HUD knob, and a deep-dish steel
wheel. The lift is a pistol-grip lever in a slotted plate on the tunnel, marked OFF and MAX: you
drag it. High-backed vinyl buckets with harnesses, a roll hoop and an extinguisher behind them.

**The Hornet's cockpit.** An open rubber-floored tray right across under the screen, with one big
dial on a pod in the middle of the car turned to the driver: speed on a needle, height as a number,
charge and lift as arcs up either side, the fans as a number, and what the car is doing. Under the
tray's lip, eight piano keys: START, LIGHTS, PANEL, CABIN in cream, then HOVER, LOCK, BOOST and PIT in
colours. A sat-nav on a stalk, three warning lamps in a hood behind the wheel, a HUD knob, and a
squared wheel with the lift on two thumb keys, UP and DN, that turn with it. Thin check-cloth seats,
door bins, cup holders.

### As measured

| | Length | Width across the fans | Height on its feet | Faces near, far |
| --- | --- | --- | --- | --- |
| Regent | 4.90 m | 2.06 m | 1.58 m | 7,059, 258 |
| Wolverine | 4.70 m | 2.88 m | 1.45 m | 4,803, 164 |
| Hornet | 4.00 m | 2.44 m | 1.73 m to the roof | 3,993, 149 |

### Checked, and not

Each car's gates pass: its cockpit gate, `scripts/hover-cars.mjs`, the controls and legibility gate,
and the mesh, livery, hangar, shell and ink gates. All three were looked at in the Modelshop,
outside and from the seat. None of the three has been flown in the running game, and
`npm run test:regress` wasn't run for this build.

## Doors, and the inside seen from the street (as built, 2026-12-26)

A parked car near you shows its own cockpit through the glass and the open door, and somebody getting in steps over
the sill, lets himself down into the seat and draws the other leg in after him. All four cars were changed for it.

- **The doorway is a hole.** `doorwayOf` in `cabin-hovercar.js` states it once, off the car's own `door`. The body
  (`hovercar-lib.mjs` `cutDoorways`), the door's skin and the cockpit's lining (`interior-hovercar-kit.js`,
  `interior-merlin.js`) are all cut to it, so a new car gets all three from its `door` row. Anything laid along the skin
  across the edge (the waist line, a coachline, the canopy hoop) goes through `onDoor`, which hands the part inside the
  doorway to the door.
- **A piece of roof goes with the door** on the Regent and the Wolverine (`door.roof`), as on a Ford GT40, and the
  Merlin's door reaches up to the edge of its canopy. With a roof under 1.6 m off the ground, nobody gets a head under a
  fixed rail without folding flat. The Hornet is tall enough not to need it.
- **They stand higher:** 11 to 29 cm more leg, so a sill is about half a metre up. The legs lean out where you can see
  them, and slide up into their sleeves in the air and on the road (`legs`, eased in `cockpit.js` `classAnim`).
- **Each door has its own channel,** `doorL` and `doorR`, which follow `door` while they aren't given (`or` on a
  part's `anim`). DOORS in the seat opens both; somebody getting in opens the one they use.
- **The Merlin's gull wing swings 112 degrees,** up from 68, which left its edge at chest height.
- **The cabin** is `glass/car-cabin.js`: the profile's own room, asked for once a car and put back in the mesh's frame.
  `windshield.js` `carCabinDraw` keeps it on the GPU as three groups, the room and each door's lining, and moves them
  with the car and its hinges. It's drawn within 0.75 tiles (13 m) of a car stood on the ground. Its light is the
  street's, and after dark a lamp comes up while a door's open. `RENDER_TUNE.carCabin` 0 leaves it out.
- **The glass** of such a car is laid as film each frame, so you see through it. Past that range it's the dark mirror it
  was, with stand-in seats behind it and a dark board in the doorway (the parts that carry `whenNot: 'cabin'`).
- **A side window can have its own shape.** `glass.side.outline` in a cabin is a convex run of `[f, angle]`, and the door,
  the cockpit's lining, its film and the chrome round it are all cut to it. Only the Regent has one; the others' are
  rectangles. It has to lie wholly on the door. The Regent's `quarter` window is dark glass laid on the skin, since
  what's behind it is the firewall.
- **What the move is fitted to** is each car's `inside` row in `hover-cars.js`: the floor, the eye, the doorway's edge,
  the lining and the corner a hand takes. `scripts/shapes/ride-seats.mjs` holds the row to the body and the clip to the
  row, and fails if his head goes through the roof at any point. After changing a cabin, run the car's concept script,
  then `npm run vehicles:bake`, then `ride-seats`.

## Names

The three were first built as the Hallard Lanner, the Garrow Bustard and the Minim Pipit. David
renamed them on 2026-11-22, makers and models, and the emblems were redrawn. No file, id or livery
keeps an old name.

The Castellan was the Wraith until 2026-12-22, when David renamed it the Regent: Wraith sounded like
something Corvane would build. Its type id changed with it, from `ac_wraith` to `ac_regent`.
⚠ `scripts/rename-wraith-to-regent.mjs` has to run against a database before the content import that drops
the old row, or every Wraith somebody owns is left with no type.

Its wings are stated in `cabin-regent.js` beside the body (`wings`). They must not cross the door, and the
inboard faces carry their own centre (`cen`), or the renderer takes them for the inside of the skin.

## Open questions

- Should a maker's dealership stock differ by district, or does Marrow Street sell all four?
- The underglow and the setup menu are the Merlin's. Do the other three get them, or is that
  Corvane's extra?

## Paint finishes and glass (as built, 2026-11-24)

The booth offers five show coats beside gloss, satin, matte and weathered, for every aircraft and not
only the hover cars: metallic, metal flake, pearlescent, candy and chameleon. Each one is shaded on the
GPU by `gl/solids.js`. `finishCodeOf` in `client/shared/vehicle-materials.js` gives a face its code,
and `writeQuad` packs the code into the coat's strength (8 down per code). Flake is a cell grid in the
car's own metres, so it rides with the body.

**The flake was redone on 2026-12-22.** It was a fixed grid of 14 mm cells, which drew as confetti. A flake
is now 1.1 mm (0.45 mm in metallic) and has its own tilt, and it flashes only when that tilt lines the sun up
with your eye, so the sparkle gathers round the highlight. Where a flake is smaller than a pixel, a cell
stands for many and its contrast falls with its size, so the coat turns into plain metallic paint as you back
away. What it throws back is the paint's colour, not white.

**Every vehicle has relief** (`RENDER_TUNE.vehicleRelief`, off on phones). Each face takes the surface its
paint slot names, or one from what it's made of (`skinTexOf` in `vehicle-materials.js`), and the shader bends
the normal by that surface's height (`skinRelief` and `skinNormal` in `gl/solids.js`). It's worked out per
pixel, so there are no normal map images to load. Glass has none. A show coat is rubbed flat first, so it
takes paint's relief whatever is under it. `vehicle-materials.mjs` checks that no face is left out.

**Vehicles have their own shader.** `gl/solids.js` makes three programs from one source: the world's (street
marks and copper), the vehicles' (surfaces, relief, hulls and paint finishes) and the cockpits'. As one program
it took 15 s to compile on a first visit; apart, they take 1.8, 4.3 and 5.5 s (2026-12-22). Your own ship and
every record marked `veh` use the vehicles'. A face sent to the wrong one draws as plain paint, which
`scripts/gl/solids-split.mjs` checks.

- **Pearl** works like real tri-coat pearl. A base colour sits under mica whose film reflects one
  colour, the **Pearl** swatch (white pearl if none is picked). That colour shows round the highlight
  and wherever the coat mirrors bright sky; away from it you see the base. A dark base shows the pearl
  strongly; a light base shows it faintly, with a hint of its complement.
- **Chameleon** is colour-shift pigment over a black ground. The base is the face-on colour and
  **Shift to** is the edge colour. The hue travels the short way round the wheel between them, and the
  coat is bright only where its flakes catch light.
- Both carry the second colour packed into the vertex colour (`rgb2`, peeled off as `flipC`). It's
  stored in the livery's `accent`.
- A hover car's panes get glass code 6: Schlick Fresnel, the world reflected sharp, a faint smear and
  a hard sun spot.

Most of the showroom sets now name a show coat (Rosso is candy, Bianco is pearl, Nero is flake, Plum is
chameleon, and so on).

### The street in the paint (as built, 2026-12-12)

Until this build a coat reflected a sky made up in the shader, so at night on a neon street a candy car
showed nothing of the street. Now every vehicle's coat and chrome read the sky cube, and your own
vehicle's coat, glass and chrome read the street as well.

- **The sky cube, every vehicle.** `skyAt` in `gl/solids.js` samples the city's prefiltered sky cube
  (`gl/envcube.js`, the one the mass shader reads) at a level picked by roughness: a mirror metal or a
  gloss coat near the top of the chain, satin lower down, a flat plate far down. With `glEnvCube` 0 it
  falls back to the old gradient. Anybody else's vehicle stops here.
- **The street probe, your own vehicle only** (`RENDER_TUNE.glCarProbe`, `gl/car-probe.js`). It's a
  64-texel cube round your vehicle, a metre up, holding the near city's masses, signs, lamps and
  sprites. One face is drawn each frame, round robin over five faces (never the one looking down: the
  road isn't in the mass draw), so it's whole every five frames. It draws through the main pass's own
  buffers after they're uploaded, so nothing is sent twice. The coat reads it the next frame. A face is
  a fixed view-projection on the camera (`cam.fixedVP`, read by `viewProjMatrix`) and decals flip
  winding as the mirror's do, because a cube face is mirror-handed to GLASS's camera.
- **How the coat takes it.** The street covers the sky it stands in front of (its alpha), so a front
  darkens the paint behind it. Then the clear coat adds it on top: Schlick from a floor of 8%, so it's
  sharp at a grazing angle and the base and flake show face on. The probe holds display values, and a
  tube stored at 1.0 is lost at a few percent, so the bright texels are expanded back (an inverse tone
  curve, up to x7 at full) and the dark fronts aren't. Metal mixes the street in with its sky; glass
  takes it in its Fresnel. Flake, metallic and (faintly) candy spark the colour of a bright texel a
  flake is tipped toward; dull fronts don't spark. Pearl and chameleon take their light from what the
  coat sees, street included.
- **Not in a cabin**, and not under Comic's glints (they go to zero as before). With Comic on the coat
  still reads; the street is a tone in it, not a glint.
- **Switches.** `glCarProbe` 1 on, 0 off; off on `PHONE_TIER`. `glCarProbeRes` texels a face (64);
  `glCarProbeMass` 0 leaves the buildings out and draws only what's lit; `glCarProbeGain` (4) is how
  bright the street reads in the coat. 1.6 was too faint to see at night on Marrow Street, and 8 blew
  the bonnet out white.
- **What it costs.** Measured 2026-12-12 in the Modelshop (RTX 2070 SUPER, 960×540, Full, a Regent
  parked on Marrow Street at 917,909 at 23:00, the chase camera, 30 frames a run). GPU, from the pass
  timer: the probe 0.91 and 0.98 ms a frame with the buildings in, 0.17 ms with `glCarProbeMass` 0; the
  solids pass that reads both cubes 0.9 to 1.1 ms with the probe on or off. CPU, from `__passCpu`: 0.17 ms
  a frame. The probe draws the map window's whole mass into a 64-texel face, which is why it's about a
  third of the main mass pass; a cull to a radius round the car is the first saving if it's ever needed.
  `__benchRoute('marrow-cab')`, Lite, probe on against off: CPU p50 33.1 against 32.8 ms, GPU 7.2
  against 6.7, the same within noise: the cab seat draws no outside of your vehicle, so the probe never
  runs there (`probeFace` -1). Watch the wall clock in a harness: a cube readback (`probePeak(true)`)
  waits for the GPU and makes a probe run look 10 ms dearer than it is.
- **Limits.** No road in it (the down face is never drawn), so a door that looks down at the street
  shows the sky cube there, not the lane lines. Display-range light, so a lamp is expanded, not
  measured. One face a frame, so at speed the far side of the cube is up to four frames old.
