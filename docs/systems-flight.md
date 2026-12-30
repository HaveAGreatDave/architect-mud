# Flight System — As Built

> This is the running source for flight *as actually built*. Blueprints:
> [proposals/systems-flight.md](proposals/systems-flight.md) (the locked design),
> [proposals/flight-overhaul.md](proposals/flight-overhaul.md) (the continuous
> client-sim/server-reconcile model), [proposals/flight-unified-model.md](proposals/flight-unified-model.md)
> (collapsing onto that one model), [proposals/systems-flight-pvp.md](proposals/systems-flight-pvp.md).
>
> Author-direction reference docs (the vision the continuous overhaul reconciles):
> [Flight](reference/Flight_Implementation.md) · [Rendering](reference/Rendering_Implementation.md) ·
> [Sound](reference/Sound_Implementation.md) · [Weather](reference/Weather_Implementation.md).

## Plugin layout (multi-file)

`plugins/flight/` is composed of a wiring hub + shared state + one module per system:
- **state.js** — the shared substrate: the live-aircraft registry (the aircraft
  owns its occupant set), the computed-overlay coord index (`surfaceAt`), the
  synthesized HUD payload, `effStats` (tune + weight-&-balance → effective numbers),
  `reconcile` (client telemetry → authoritative state), `CONTINUOUS_TYPES`, and the
  `parkAt` / `crash` transitions. Every module imports this.
- **index.js** — the verbs + the `flightsync`/`flightevent` seam + the airborne tick
  loop + move gate + cardinal input matcher + no-fly.
- **hazards.js** — hazards + emergency/utility verbs.
- **combat.js** — AA fire, the armed gun pass, and the air-to-air PvP damage path.
- **contracts.js** — the freight economy.
- **hangars.js** — ownership: hangars, repair, salvage, rebuild, tuning.
- **acquisition.js** — buy / rent / refuel.
- **charter.js** — NPC-piloted charter flights (see §Charter below).
- **checkride.js** — the guided-checkride tutorial (`checkride`).
- **onboard.js** — the once-ever briefing on first walking onto any airfield or into a hangar
  (`air_field_brief`): what `hangar`, `contracts` and `embark` are, and — for an unrated player —
  that the seat is licence-gated and the licence is free. Prose in the log rather than a card, so
  every display rung gets it; a licensed pilot is told the shop and not the school.
- **companions.js** — NPCs that ride along with a *player* (see §NPC companions).
- **hvac.js** — registers a running cockpit as a heated cabin (see §The cockpit is
  climate-controlled). Side-effect import; declares no verbs and no hooks.
- **biomes.js** — overflight biomes.
- **collateral.js** — ground collateral (crash/strike effects).
- **livery.js** — aircraft liveries. Besides base, trim, pattern and finish, a livery carries
  `parts`: a colour per named paint slot of the model's mesh file (`{ ruffDark: '#e2ded6' }`). The
  server only checks the shape (`cleanParts`); `liveryPalette` in `aircraft3d.js` applies a part to
  any mesh with a slot of that name, so a new model is paintable part by part with no code. The
  hangar's Paint page lists the slots straight off the mesh file, and `paintset` carries them as a
  last `slot:#hex,…` token. A scheme's colour in a mesh file replaces that slot's `alt` sheen too.
- **snapshot.js** — flight-world snapshot/export helpers.

## Airfields (live)

Flagged onto fitting zones (the `zones.flags.airfield_id` pattern):

| Field | `airfield_id` | Ramp zone (x,y) | Services |
|---|---|---|---|
| Threshold Helipad | `af_helipad` | `zone_district_893_909` (890,904; moved off Halcyon Boulevard for the Coliseum on 2026-11-02 and kept its id) | charter + rental · charge/hydrogen/jet · **VTOL-only** |
| **Coldwater Regional** | `af_regional` | `zone_district_925_903` (926,903) | **dealer + charter + rental** · all fuels |
| The Echelon — Helipad | `echelon_helipad` | `zone_echelon_exterior` (897,898) | charter only · VTOL-only |
| Buzzard Field | `buzzard_field` | `zone_the_reach_870_1958` (910,986) | charter only · **lawless** · dust strip |
| **Solenne Sky Pad** | `af_solenne` | `zone_district_914_908` (915,908) | **private** — residents only · charge/hydrogen/jet · **VTOL-only** |
| **Stacked Deck** | `af_stackeddeck` | `zone_seam_914_908` (913,908) | public VTOL parking, free · a carousel under the roof pad, ticket per craft · charge · **VTOL-only** · the roof is walked, and its display flies, parks, brings up and services (`scripts/content/carpark-roofs.mjs`) |
| **Higher Purchase** | `af_dealer_marrow` | `zone_district_912_919` (912,919) | the Brakk dealership: buy · hire · charge · **VTOL-only**, and only Brakk's hover cars and bikes (`flags.dealer_maker`, [vtol-dealership.md](proposals/vtol-dealership.md)) |
| **The Carriage House** | `af_dealer_carriage` | `zone_district_912_908` (912,908) | the Castellan dealership: buy · hire · charge · **VTOL-only**, and only Castellan's ([carriage-house.md](proposals/carriage-house.md)) |
| **Strike Price** | `af_dealer_halcyon` | `zone_district_898_909` (898,909) | the Corvane dealership: buy · hire · charge · **VTOL-only**, and only Corvane's hover cars and bikes (`flags.dealer_maker`, [corvane-dealership.md](proposals/corvane-dealership.md)) |

**Fuels (2026-11-01).** The fleet is 2070s equipment (docs/story.md), so it runs on 2070s fuel. The
ids and the words the pumps use are in `client/shared/fuels.js`, read by the server and the hangar.

| Fuel | Runs | Pumped at |
|---|---|---|
| `charge` (battery) | Mayfly, Grasshopper, Dragonfly, Locust | every Coldwater field, Buzzard Field, Scarlet Strip |
| `hydrogen` | Mule, Drake, Leviathan | Threshold, Regional, Solenne, the Echelon |
| `jet` | Reaper, Viper, Shrike | Threshold, Regional, Solenne, the Echelon |
| `biofuel` | the Carcass | Regional, Buzzard Field, Scarlet Strip, both Terminus fields |

Avgas is retired: nothing burns it, no field pumps it, and the cache of it in the world is a relic.
A field still sells only what it can refuel (`acquirableTypes`), so Buzzard Field and Scarlet Strip
sell the battery craft and nothing that needs hydrogen or jet fuel.

**Private fields.** `airfields.residents_only = "<building name>"` makes a field the
building's own: `fieldFor()` returns null for anyone who doesn't hold a unit there, so an
outsider gets no bay, no `hangar rent`/`store`, no fuel and no services — the field simply
isn't there for them. The deck itself is open to anybody who rides the lift
([solenne-roof.md](proposals/solenne-roof.md)); a room can be walled separately by
`flags.residents_only` (the residency plugin), which also gates the lift. See
[reference/world-rendering.md](reference/world-rendering.md) for how a rooftop pad renders
as field *and* building on one tile.

⚠ **THE ROOM DESCRIPTION ANSWERS TO THE SAME RULE, AND FOR MONTHS IT DID NOT.** `zone.describeRoom`
built the whole services block — the bay, the pumps, the desks — off the raw `flags.airfield_id`
on the tile, while `fieldFor()` decided whether any of it would open. Two gates on one surface,
disagreeing: the Solenne Sky Pad printed `Services: hangar · refuel` and then answered `hangar`
with *"Hangars are at the airfields."*, and every passer-by on the public street outside the lobby
was offered a hangar bay they could not use. The rule is now one exported function
(`fieldOpenTo(fieldZone, player)` in state.js) that both `fieldFor` and `describeAirfield` call —
if the room says it, the verb opens it. **Admin and dev pass it**, exactly as they pass the
residency move gate that let them onto the pad in the first place; without that a builder standing
on the deck was told there was no field under their feet.

**Rooftop helidecks land by CATCH VOLUME, not by touchdown** *(built)*. A rooftop pad is the
one place in the city where ending up on top of a building is the goal, and everything else
in the sim (CFIT) exists to prevent exactly that — so the pad borrows the Echelon's contract
instead of fighting it. A tile that is BOTH `kind:'field'` and a building draws the same
holographic catch column the yacht's pad does, at the model's real roof height
(`modelTopZAt`, the world-z twin of the `buildingRoofFtAt` probe CFIT already reads — one
loop, so the pad you aim at and the pad you touch down on can never drift). Fly into it and
`startRoofLanding` takes the last few seconds: the flight model is overridden onto the pad
centre, **CFIT is suppressed with it** (the tower is the destination, not an obstacle), and
the arrival is reported at the pad tile. `ROOF_CATCH_R`/`ROOF_CATCH_CEIL_Z` are **imported by
the cockpit from the renderer**, so the ring you fly into is the ring that grabs you. There is
no cinematic — a rooftop set-down is a working arrival, and the pilot keeps the view they were
flying. A departure latch (as the Echelon has) stops a lift-off being re-grabbed by the column
it climbs through. The Solenne's crown carries the marked deck itself: TLOF circle, painted H,
perimeter lights — and **no antenna**, because a mast over a touchdown circle is the one thing
that must never be there (its obstruction light moved to a perimeter post).

⚠ **AND THE DECK IS THE GROUND, WHICH THE FLIGHT MODEL DID NOT BELIEVE.** Landing on a roof was
built; being PARKED on one was not. `s.altitude` is height over a flat world and both integrators
clamped it to zero, so a helicopter filed at the Solenne — a pad whose airfield tile is the tile
its **tower** stands on — opened the cockpit in the street, inside the building it is meant to be
sitting on top of, and lifting the collective flew it up through thirty floors of apartments.
The model now carries a floor (`state.groundFt`, 0 everywhere else, so every strip and ground pad
is the behaviour that always shipped) and the cockpit sets it per frame from `deckFloorFt`, off the
**same captured geometry CFIT reads** — the deck you sit on is the deck you would have hit.
Five things that are each a way to get it silently wrong:

- ⚠ **A DECK IS NOT AN EYE-LINE, AND THERE ARE NOW TWO INVERSES.** `altForRoofZ(z)` answers *at what
  altitude is my EYE level with this z* — the right question for CFIT, which is what it was written
  for. It is the wrong question for standing on something: the chase model is anchored at
  `EHbase − eh` (`ownShipBaseWz`), so an aircraft's gear rides at `climbLift · height` with **no `eh`
  term in it at all**. The eye is a fixed 0.24 of world-z above the skids, and on the Solenne's crown
  that is **159 real feet** — so the first cut of this parked the helicopter eight storeys down
  inside the tower with its canopy exactly level with the pad, which reads as "close, but low".
  `altRestingOnZ(z)` is the second inverse, and the pad's touchdown target, its catch ceiling and
  the parked floor all take it. `cfitheight` holds both against the curves as the renderer writes
  them, over every model.

- **The floor latches OFF and never back on.** Fly back over the tower a hundred feet below its
  parapet and a live floor would snap you UP onto the deck and set `onGround`, which suppresses the
  CFIT test later in the same frame — a fatal flight into a building becomes a free rooftop landing.
  Coming back is the CAPTURE's job, which arrives from above.
- **The departure latch has to survive the parked frames.** It read *"not armed ⇒ departed"*, a
  statement about nothing on frames with no pad in the window — and `padProximity` returns null on
  every parked frame AND the first airborne one, because it gates on `reportedAirborne`, latched
  further down the same frame. So the climb-out cleared the latch one frame before the capture could
  read it, flew into the pad's own column on the next, and was set straight back down. For ever.
  Departure has to mean what it says — a pad is in view and we are outside its window (and see
  the next bullet, which is the rest of that sentence).
- ⚠ **AND A LATCH ALONE COULD NEVER TELL A CLIMB-OUT FROM AN ARRIVAL**, which is the same bug again
  one layer up. The latch cleared the instant you were outside the column — and the column is
  `ROOF_CATCH_R` (0.45 tiles) wide and, on the Solenne, **318 ft tall**, so a helicopter climbing
  out at 800 fpm is inside it for **24 seconds** and at 400 fpm for 48. Nobody holds half a tile of
  station that long: you drift out, the latch says departed, you drift back, and the deck grabs the
  climb-out and puts you on the roof. The decision moved to
  [pad-catch.js](../client/game/js/panels/pad-catch.js) — pure, so it can be gated — and carries two
  buffers the latch could not. **A climb is not an arrival** (`ROOF_CATCH_VS`, 150 fpm): a descent
  or a level hover onto a deck is somebody landing and going up is somebody leaving, and that is a
  fact about the aircraft rather than a latch a stray frame can flip. And **departure needs margin**
  (`ROOF_DEPART_R`/`_FT` — 1.8× the radius, or 60 ft over the ceiling), because if the edge you arm
  on is also the edge you depart across then cyclic wander alone re-arms the column. The latch is
  read **positively** now as well: `roofDeparted` is *undefined* on any frame where the
  parked-on-a-deck seed never ran, and the old `!== false` read that as clearance to grab.
  `npm run shapes:smoke` flies the profiles — a wandering climb-out, an approach, a descent down the
  column, a hover, an overflight, a pass below the deck — at three real pad heights, against the
  renderer's own column numbers.
- **Ground effect and the climb-out threshold are heights above the DECK**, not altitudes. An
  absolute `peakAltSinceLift >= 25` is true before the skids are clear when the deck opens at 1,718 ft,
  which arms the hard-landing write-off on the very bounce it exists to forgive.
- **`stepRoofLanding` hands the floor to the deck when the lock releases**, or the beat between
  touchdown and the hangar hand-off drops her off the building she just landed on.
- **The pad needn't be the middle of its tile.** `flags.pad_at` on the field's tile moves it, for
  parking, boarding, the column and the catch alike (`padOffset`, and the cell's `pa`).
- **On an open pad you're put out on the deck beside her**, in the 3-D view, and no hangar screen
  opens (`isOpenPad`, `ontoOpenPad`): the Solenne, the dealers' roofs, the Echelon's deck and
  the two car park roofs.
  `scripts/shapes/roofpads.mjs` holds the drawn pad, the landed pad and the walked deck together.

Only a rotorcraft, and only a tile that is both a field and a building — which today is the Solenne
and nothing else, so the three ground helipads are untouched by construction.

### Landing feel (as built, 2026-11-01)

- **A fixed wing's ground effect reads the deck under her** (`s.altitude - s.groundFt`), as the
  helicopter's always did. It read sea level until 2026-11-01, so a roof deck had no cushion and
  touched down at about twice the sink of the same arrival on a field.
- **Inside the band (about a wingspan) the wing makes more lift for its α** (`GE_LIFT`, 12% on the
  deck) **and less induced drag** (the Wieselsberger factor on `kInd`). A flare from the right speed
  settles; one from 1.6·Vs0 floats about half as far again. The sink cushion and the shortened
  vertical lag are kept.
- **The shadow is the height gauge** (`client/shared/shadow-cue.js`). The sun's shadow closes in,
  darkens and sharpens on the way down, and a contact shadow under her fades in from about 70 ft,
  tight and dark by the wheels. Both read the view's 0..1 height, the same number the camera climbs
  on, so the shadow agrees with the height she's drawn at.
- `node scripts/shapes/landing-feel.mjs` (a gate) checks all three. `node scripts/flare-tune.mjs`
  flies a whole powered final for every type and prints the sink at the wheels and the float.

### Split throttles (as built, 2026-11-01)

A fixed wing with more than one engine has a lever per engine. Helicopters don't split: every
engine turns the one rotor.

- **The input.** `F.input.throttle` is the ganged lever and always the mean of the set.
  `F.input.throttles` (one per engine, left to right) exists only while the levers are split, and
  goes back to `null` the moment they meet again (`setLever` in cockpit.js). `step()` takes it as
  `input.throttles`: each engine spools on its own (`s.rpms`), `s.rpm` is their mean, and thrust is
  the mean, so a ganged set flies exactly as it always did.
- **What a split does.** An uneven set yaws her toward the slower side, at 0.6 of full rudder for
  one side full against the other idle, so full opposite rudder holds an engine out. On the ground
  it turns her too, down to a walk, which is how a twin turns tight on the apron. Engine arms are
  `engineArms(n)`: a twin's two at ±1, a four's inboards at ±0.5.
- **The controls.** In the seat, each engine's lever is its own hotspot (`thr0` to `thr3`, carrying
  `engine`); a hand between the grips (`throttle`) moves the set and closes any split. A and Z move
  every lever together and keep the split; Shift with them moves the left half alone, Alt the right
  half. The mobile strip is ganged.
- **What the cockpits read.** The view carries `throttles` and `rpms` (per engine) and `split`. The
  Mule, Mule 2076, Reaper and Leviathan draw each lever, and each engine's gauges, from its own
  values. The Mule 2076's two sim engines are its two banks of four motors. The Drake still has one
  lever.
- `node scripts/shapes/engine-split.mjs` (a gate) checks the model and the four cockpits.

Ten aircraft types (Mayfly · Dragonfly · Mule · Leviathan · Reaper · Carcass ·
Grasshopper · Locust · Viper · **Shrike**), four fuel types (charge/hydrogen/jet/biofuel; avgas retired, see Fuels above), four ground AA
sites (Redline SAM / wastes autocannon / Slagworks flak / Clone Vats guardian), a Core
no-fly cluster, and one downed Carcass to salvage/rebuild. All of it is CODEX content
(`content/aircraft_types/`, `content/aa_sites/`, `content/zones/`), not a seed script.

### The paved field *(as built, 2026-10-04)*

Coldwater Regional's runway, taxiways and aprons are drawn by `paintAirfieldTile` in
[windshield.js](../client/game/js/panels/windshield.js), from two fields `deriveSurfaceCell` puts
on the cell:

- `rwy` is the runway's axis (`ns`/`ew`) on a centreline tile and `pad` on any other paved field
  tile, from `flags.runway`. A dust strip never gets it; that gets `strip`. A tile with `rwy` is not a
  road (`road: 0`), whatever its icon says.
- `twy` is, on a pad, the sides its taxiway centreline leaves by, from `flags.taxiway`. It's
  authored rather than derived because a taxiway two tiles wide, auto-tiled off its neighbours,
  draws a grid of lines. One letter is a parking stand; none is apron.

⚠ Until these existed the runway was painted as a city street. Its centreline tiles carry a
`runway_ns` icon, `isRoadCell` read that as road, and the road branch gave it a double yellow line,
lane dashes and kerbs. Only the field tile got runway paint, with piano keys at both ends, and every
taxiway and apron tile was bare floor colour, so the hangars stood on dark ground with nothing
joining them to the strip. The cockpit's moving map drew the runway as a road bar for the same
reason; it now draws it field green and the taxiways a darker green.

What the painter lays down:

- **Runway:** ten tiles, 926,897 to 925,906. It can't reach row 896: that would cut the Basin's water in
  two. Composite panel seams, a blue light rail inside each edge line with a pulse running down it at
  night, and blue chevrons on the tiles clear of the touchdown markings. Then edge lines, a dashed centreline stopping short of the numbers, piano keys and the
  designator at each end (18 at the north, 36 at the south, each upright to a pilot landing over
  that end), the aiming point one tile in and touchdown-zone bars one tile further. White edge
  lights turning amber over the last stretch, green and red threshold bars, centreline lights red
  over the last tile, and the PAPI and windsock on whichever side has no building beside the end. The sock stands
  `SOCK_OFF` tiles from the centreline on a concrete footing, because that's usually water.
- **Approach lights** where the ground past an end isn't pavement: barrettes three tiles out over
  the water, a crossbar, and a sequenced flasher running in toward the threshold once a second.
- **Taxiways:** a yellow centreline that turns on a quarter circle, double yellow edge lines where
  the pavement stops or meets a runway it has no way onto, blue edge lights and green centreline
  lights.
- **Hold-short** on every line that runs onto a runway: two solid and two dashed bars, amber guard
  lights flashing either end, and a red sign carrying the runway's numbers.
- **Stands:** a lead-in, a stop bar just past the centre, a red safety line round it, concrete slab
  joints and a sodium wash at night. Apron gets the slab joints alone.

⚠ Paint stops at a shed. The heavy bay overhangs the taxiway it opens onto, so every line and lamp is
clipped against the plan of any air bay in the 3×3 round the tile, and the same clip is what ends a
lead-in at a hangar door.

The gate is [scripts/shapes/airfield.mjs](../scripts/shapes/airfield.mjs) §4: it builds a slice of
the field and fails if any yellow lands on the runway, or if the taxiway paint, the blue and green
lamps, the guard lights, the approach lights or the hold sign go missing. The terminal it all sits
beside is described in [world-rendering.md](reference/world-rendering.md#coldwater-regionals-terminal).

## Architecture (the load-bearing decisions)

### The canopy shows ground the `zones` table does not place — `registerCellOverlay`
*(2026-08-21)* Another vehicle system may own real ground the world does not store. Today that is
the **void corridor**: a highway laid between two regions' road mouths, synthesised from a weekly
seed rather than stored (`plugins/trucking/roadnet.js`). A truck drives it, a walker stands on it, it
has roadside buildings and mile boards — and until this hook the flight sim could not see a yard of
it. A pilot flying Coldwater→Terminus crossed 282 tiles of `kind: 'air'`, over tarmac, while a driver
on the same journey was on a four-lane road. Three people on one journey, no two of whom could
describe it to each other.

The fix is one seam, not a feature: `mapWindow(a, radius, at)` has always taken a **cell provider**,
which is how the cab renders the corridor at all. `registerCellOverlay(fn)` lets another plugin
supply one, and `contextPayload` uses it for the window, the overflight readout and the biome below.
**Because both sides go through `deriveSurfaceCell`, the pictures are identical by construction** —
road auto-tiling, lane markings, extrusion, fog and the packed-dirt surface all come from the one
derivation, and the client's `groundObstructionAt` gets CFIT against roadside buildings for free.

Registered rather than imported, in the direction the dependency already runs (trucking imports this
file, so this file cannot import trucking) — same shape as `registerCrossingDistance`.

⚠ **It is a RENDER provider and must never become `surfaceAt`.** `surfaceAt` indexes *placed* tiles,
and three things ask it a question meaning "the world stops here": `regionGates` finds a region's
road mouths by testing that the map stops beside them, voidwalking's `isMapRim` decides where the
muster opens, and `bounds`/`nearestAirfield`/the landing paths all read placed ground. Fold
synthesised ground into the index and every rim tile grows a neighbour — no gates, no rim, no way
into the void, and the corridor being drawn stops being derivable at all. `onField`, the minimap zone
graph and every landing path therefore stay on `surfaceAt` by name.

⚠ **And it is not in the bake.** `buildFlightSnapshot` keeps `mapWindow`'s default: the snapshot is a
file and the corridor reseeds weekly, so a baked highway is wrong by Monday with nothing to say so.

**Cost, measured:** a 73×73 window over open country on the road is ~19 ms; over Coldwater it is
~13 ms against ~4.5 ms with no overlay, on a 3-second tick per airborne craft. The gap is real work —
the Terminus highway runs along the city's own south edge — not lookup overhead: of 3,796 placed
tiles in that window, 2,336 are rejected by the network bounding box or the narrow tarmac index
before any geometry runs.

### The aircraft is a first-class object that owns its occupants
There is **no runtime-created cabin `zones` row** — runtime zone creation would break
the "content is deliberate" rule. Instead:
- `aircraft` table = per-craft runtime state (position, fuel, throttle, band,
  heading, damage, airborne/engine flags, wreck flag). Schema exported, rows
  production-owned (like `generators`/`atm_units`).
- `aircraft_types` table = per-template **content** (Dragonfly, …): tank, burn,
  speed, ceiling, seats, hull, handling, noise, prices. CODEX content
  (`content/aircraft_types/`), dev-panel editable.
  - **Hull prices cut 2026-08-21.** Grasshopper 2,400 → 2,200 · Locust 6,500 → 4,800 ·
    Dragonfly 8,000 → 6,000 · Mule 14,000 → 9,000 · Shrike 48,000 → 21,000 · Leviathan
    60,000 → 26,000 · Reaper 90,000 → 36,000 · Viper 120,000 → **45,000**. Mayfly (1,200)
    and Carcass are untouched — the trainer rungs were never the problem. **The reason is
    `estimateContractPayout`**: a contract pays `(fuel + rental) × margin + risk × 15`, so
    the board's margin is a percentage of **fuel burn** and barely moves as the airframe
    grows. A Mule contract nets ~1,500₵ whether you fly it in a Mule or a Leviathan, which
    made the 120,000₵ Viper ~80 contracts with no contract that pays more *because* you fly
    it. ⚠ **`price_rent_hourly` was deliberately left alone.** It is income (rental
    contracts price off it) and it is the can't-afford-to-own path — leaving it up while
    hulls came down is what makes ownership the goal rather than a rounding error.
  - ⚠ **`price_buy` is read by three things that are not the dealer** — `insurance`
    (premium, payout and excess are all fractions of it), `retrieveOffField` (the off-strip
    tow is 5% of it) and `sellAircraft` (50%). All three fell with the hulls for free; none
    of them needed touching. Halcyon's `PREMIUM_RATE` was *additionally* cut 0.15 → **0.10**
    because the term is a **week**, so 15% was 7.8× the hull per year against a board that
    pays on fuel — see the ⚠ in [plugins/insurance/index.js](../plugins/insurance/index.js).
  - **Two different "ceilings", and they are not the same number.** `altitude_ceiling` on
    the content row is the LEGACY BAND cap (0–3, `computeStats().ceiling`), read only by
    the banded `climb`/`dive` verbs and the HUD's band index. The real service ceiling for
    anything on the continuous sim is `ceiling` (feet) in `flight-model.js` `TYPES`. Every
    airframe was raised a long way in both — the fleet now tops out between 22,000 ft
    (Locust, the ag-plane that works in the weeds) and 41,000 ft (Mule).
  - **The helicopter branch used to ignore `ceiling` entirely.** It was an authored number
    no rotorcraft code read: `stepHeli` had no altitude term at all, so a helicopter climbed
    at a constant rate to any height you had the patience for, and editing the figure changed
    nothing. It now fades the **power margin over hover** toward zero as altitude approaches
    `ceiling` — at the ceiling any collective you pull buys exactly hover and she stops going
    up. Sink is deliberately outside the fade (same convention as the fixed-wing branch):
    thin air must never stop you coming DOWN.
  - **`vsMax` is a clamp, not a climb rate — do not reach for it.** On the heli branch the
    achievable `vs` comes out of the thrust-deficit formula and never approaches the bound in
    either direction, so raising it buys nothing. Best rate sits at the **droop knee** (~0.7
    collective, ~770 fpm); pulling full collective droops Nr to 0.46 and *halves* your climb,
    which is the intended trap. The ceiling fade governs how high she gets and `vsGain` governs
    how twitchy the hover is — those are the two real knobs.
- "Being aboard" is **player state**: `player.aircraftId` + `player.seat`
  (`pilot` | `passenger`). The plugin keeps an in-memory `liveAircraft` registry
  where each craft owns an `occupants` Set (mirrors live-zone membership).
- The cockpit the player sees is **synthesized** from the live aircraft object (the
  `flight_sim` open + `flight_ctx` per-tick push; passengers get `cockpit_update`) —
  not rendered from a zone.
- **Exception — walkable cabins** (`state.WALKABLE_CABINS`, today just the Leviathan,
  state.js:1077): the interior is *authored* content (`content/zones/zone_leviathan_*`,
  `map_aircraft_leviathan`, matched by `flags.aircraft_cabin`) that occupants walk on
  foot instead of riding the cabin-window HUD. Every instance of the type shares the
  one authored shell — privacy comes from the occupant Set, so still no runtime rows.
  See [proposals/leviathan-flying-base.md](proposals/leviathan-flying-base.md).
- **Text-only passenger travel** (`textmode.js`): a passenger on the **Log** rung of Display
  Mode (Tablet → Settings → General; the game-wide `display_mode` player flag —
  [server/engine/presentation.js](../server/engine/presentation.js), shared with the poker
  table; the old flight-only `flight_text_only` flag is still read as a fallback but never
  written) is sent
  **no client panel at all** — not the HUD, not the cabin audio feed — and rides on narrated
  flight instead, on its own 45s schedule (the 3s physics tick is far too fast for prose).
  The preference is read ONCE at board time and latched as `player.textTravel`, because
  `pushHud` is sync and on the tick path; it is cleared by `detach`. `window` still works
  mid-flight and outranks it (`cabinWindowOpen`), so the mode is a default, not a lockout.

  **⚠ The two seats read DIFFERENT axes of the ladder, and this is the easiest thing here
  to get wrong.** Riding is a *panel* — delete the cabin window and you are not stuck, just
  bored — so a passenger only loses it at the bottom (`log`) rung: `prefersLoggedPanels`.
  Flying is a *minigame* — delete the cockpit and the aircraft is unusable — so the text
  cockpit arrives one rung earlier, at `textgames`: `prefersTextMinigames`. A player on the
  middle rung therefore **flies by command but keeps the view when they are only a
  passenger**, which is exactly what that rung is for. The hangar bay is a panel and goes
  with the rider.
  **Passengers only** — a pilot has no server-side flight to narrate (the sim IS the model),
  so a text-mode pilot is a separate system, not this flag. A walkable cabin deliberately
  does not latch it: those rooms are already graphics-free and latching would only cost
  the occupant their engine audio.
- **Text-native PILOTING** (`textpilot.js`) — the same preference, applied to the pilot's
  seat. Instead of `sendFlightSim`, the server runs the physics itself and the player
  flies by command. What makes this affordable is that `flight-model.js` is a **pure,
  DOM-free module** already stepped headless by this suite and by `scripts/*-tune.mjs`:
  the identical physics the 3D client runs, run server-side. The tick is its own `1s`
  sweep over `liveAircraft` (NOT the `registerActivity` posture sweep — posture only
  becomes `flying` at wheels-up, and a text pilot must be simulated through startup,
  taxi and the takeoff roll), sub-stepped 10× so the model sees the small `dt` it was
  tuned at. World position is integrated from heading × speed at the **charter
  autopilot's** tile pace (`CRUISE_TILES`), the existing server-side answer for how
  fast an aircraft crosses the map.
  - **ASSISTED, not raw.** The player sets intent — `climb to 3000`, `turn to heading
    090`, `throttle 70`, `level`, `flaps`, `gear`, `takeoff`, `land`, `status` — and a
    proportional autopilot flies the surfaces toward it. Exposing `elevator 0.3` would
    punish a text pilot for a control scheme the model was never tuned for. **Stall
    recovery outranks every commanded target**, because a text pilot has no stick to
    catch a departure with.
  - **It writes the same `live.cont` contract `reconcile` does**, which is the whole
    reason hazards, air-to-air contacts, AA and missiles work unchanged — none of them
    can tell a text-flown craft from a client-flown one. None of reconcile's anti-spoof
    clamping applies here (the server generated the numbers), so `reconcile` itself is
    untouched and the 60fps path is unaffected.
  - **Takeoff and landing reuse `cmdFlightEvent`**, injected via `wireTextPilot` to
    avoid an import cycle — so parking, cargo delivery, checkride grading, landing IP
    and detaching everyone are shared, not reimplemented. The landing grade comes from
    `landingGrade(fpm)`, the cockpit report card's curve ported server-side.
  - **`land` is three verbs wearing one name**, keyed off `takeoff_mode`. It used to mean
    the same thing in every airframe — "descend to zero, right here, right now" — which
    made a Mule land like a Dragonfly and quietly deleted the one real difference between
    the aircraft you can buy:
    - `vtol` — sets down where she's hovering, but only once she's **slow** (under
      `0.55 × vs0`); a VTOL arriving at cruise speed is still an aeroplane flying into
      the ground.
    - `stol` — rough-field rated, still has to arrive slow (`1.35 × vs0`).
    - `strip` — needs tarmac. Refused outright unless a **runway** field is within
      `STRIP_FIELD_DIST` tiles (`nearestAirfield(..., { needsRunway: true })`, so a
      helipad never counts), and the refusal **names the nearest strip** rather than just
      saying no.

    The gate is on the ORDER, never on the physics: the model still lets you fly her into
    whatever you like at whatever speed you like. This only refuses to fly the approach
    FOR you, which is the assist's whole remit. The rule is printed on the panel
    (`landMode` → the HUD's `LAND_MODE_NOTE`) so it's an instrument reading rather than
    something you discover by being refused on short final.
  - **The checkride is flyable entirely in text**: `checkGateProximity` tests the ring
    course server-side (the `GATES` list already carried `r`/`altTol`; only the 3D
    client ever tested them), and `startup` fires the `engineon` stage advance the
    cockpit's switch used to.
  - **The live panel** is a `text_cockpit` payload pushed once a tick and drawn by
    `client/game/js/panels/textcockpit.js` in the same top pane as the room description
    — box-drawing rules, a sliding compass tape, `█░` bars, a **coloured artificial
    horizon** and a **coloured moving chart**. **No canvas anywhere in that path.** Most
    of its content is lifted from `contextPayload`, the same payload feeding the 3D
    cockpit: one source of truth, two renderers. `cockpit_close` hands the pane back.
    - **Colour is load-bearing, not decoration.** With no window, the horizon and the
      chart are the only answers to "which way is up" and "where am I", and neither
      should have to be decoded character by character. The horizon is a character-cell
      grid with real background colour — blue sky, brown ground, a white horizon that
      rolls with bank and slides with pitch, a pitch ladder ruled every 10°, a bank scale
      with a pointer, and a fixed amber aircraft reference. Its rungs are lines of
      *constant pitch*, so they roll with the horizon; a hard bank crossing several of
      them in one screen row is correct, not a glitch. Cells are **run-length encoded
      into spans** (`paintRow`) — a span per character would be thousands of DOM nodes a
      second. The chart colours ground/water/road/buildings/airfields and draws the
      aircraft as an 8-way heading arrow.
    - **The chart is WIDER than the 3D HUD's inset** (`TEXT_MAP_R = 6` vs the shared
      payload's radius 3), built in `panelPayload` rather than by widening
      `contextPayload` — the glass cockpit's minimap sits beside a window you can see
      out of, so the 3D HUD's per-tick BFS cost stays untouched.
    - **Airfields on the chart come from the payload's own `fields` list**, not sniffed
      off the tile: a minimap node carries no `airfield_id`, and guessing one from the
      tile NAME is how a bar called The Airstrip gets drawn as somewhere you can put down.
  - **Known gaps (v1):** air-to-air GUNS (`cmdAirFire` needs the client reticle's
    `aimQuality`) and lock-dwell timing remain 3D-only. AA and missiles are fully
    available, being server-authoritative dice already. RWR lock/launch warnings reach a
    text pilot as text rather than as an instrument strip.

### A server restart mid-flight *(as built, 2026-10-03)*
The seat lives in RAM: `live.occupants`, `live.pilotId` and `player.aircraftId`. The `player.login`
hook re-seats a reconnecting pilot from `liveAircraft`, which covers a dropped socket but not a
restart, since a restart empties it. A deploy restarts the server, and so does `node --watch` on any
file save in dev. The cockpit doesn't notice. It keeps flying, the pilot logs back in, and the server
treats them as standing in the room they boarded from. Every `flightsync`, the landing and
`disembark` are dropped as "not aboard". A Drake flown from Coldwater Regional and set down on the
Threshold Helipad climbed its pilot out into the Regional hangar, and the row stayed `airborne=1` a
few tiles off the Regional ramp, where it was last persisted.

The fix has two halves:

- **The row names the pilot.** Wheels-up writes `custom_data.aloft = { pilot, home }` in the persist
  it already does. `parkAt` and `crash` clear it.
- **The cockpit asks for the seat back.** `flight_sim` carries `aircraftId`, and on every
  `auth_success` an open sim sends `flightresume <id>` (cockpit.js `resumeFlightAfterLogin`). If the
  sim still thinks she's flying, it also sends `flightevent takeoff`. The server ignores that when it
  already has her airborne, and treats it as the missed takeoff when the restart came during the taxi.

`flightresume` re-seats only the pilot the row names while she's airborne, never merely the owner,
so an owner can't take back a stolen craft mid-air and a thief can't take an owner's. A craft still
on the ground goes back to its owner. A refused resume unloads anything it loaded, so a guessed id
can't drag somebody's stranded aircraft into the tick.

Not covered: a hard refresh after a restart. The page reload closes the sim, so nothing asks, and the
row stays airborne until the tablet's `flushairborne` tows her home.

### Who gets into a parked aircraft *(as built, 2026-10-24)*

The shared rule in `server/engine/vehicle-access.js`, the same one trucks, racers and boats use. The
owner always gets in. Anybody else gets in only on an open world tile (`isOpenTile`: `map_world`,
gridded, not an interior) and only if `aircraft.custom_data.locked === false`. A row with no key
reads as locked. A hangar office is an interior, so a stranger is never let in from one, and a craft
in a hangar bay (`hangar_id`) is refused as before. All of it is `boardGate` in `index.js`, called
from `boardFound`, so `embark`/`board` and the SIFT replay all go through it.

- **Only private craft.** `isPrivateCraft` (`access.js`): an owner, not a rental, not a charter.
  Rental stock, a renter's hire and charters keep the rules they had. Climbing in while the owner is
  already aboard is a lift, not a theft, and isn't checked.
- **Parking locks her.** `parkAt` (every landing) and climbing out of the pilot's seat on the ground
  (`disembark`) set `locked: true` on the live row and write it through `persist()`. A thief who
  lands leaves her locked too. The owner opens her again with `unlock` beside her; the `lock`/
  `unlock` verbs are trucking's router, which calls the latch flight registers with
  `registerVehicleLock('aircraft', ...)`. That latch is guarded on `owner_id` and sets the live row
  as well as the table, or the next `persist()` would write the old key back.
- **Left too long, she is towed.** An hour on an open tile that isn't a field, with her owner nowhere near, and
  [towing](../plugins/towing/README.md) takes her to the pound (`tow.js`). Her row says `custom_data.towed` there, and
  `boardGate` and `sellAircraft` both refuse it until `impound` has been paid.
- **Taking her.** A stranger seated as pilot fires `noteTaken` (`vehicle.taken`), which surveillance
  charges as `vehicle_theft` on its witness roll. It replaces the old flat +3 wanted. The row keeps its
  owner. Every flush of the live flight writes by `id` alone, so a stranger at the controls never
  needs to be the owner for the sim to save; the owner-only verbs (`sell`, `hangar store`, `modify`,
  `refuel <id>` parked, `loadhopper` parked) compare `owner_id` with the player and so refuse a stranger.
- **The open-tile index** (`access.js`). RAM only, for the room description's "Parked here" line and
  the lock verbs. Seeded once at boot with one query; `parkAt`, `disembark` and `hangar pull` add a
  craft, and takeoff, a crew dispatch, a crash, `hangar store`, a sale and a deletion take it out.
  Boarding always re-reads the row, so a stale entry costs a wrong line, never a wrong aircraft.

### Left out in the open *(as built, 2026-11-18)*

A craft you park anywhere but a hangar bay, at a helipad, a field's ramp or a street, stays exactly
there until you fly her somewhere else. Logging off doesn't move her and nor does a restart: the row
keeps `parked_zone_id`, and `access.js` seeds the open-tile index from it at boot (one query). Out
there she's visible in the room's "Parked here" line, and she can be taken and wrecked. The only
protection is a hangar: fly her to a field with storage and `hangar store` (or the Stacked Deck),
which sets `hangar_id` and takes her off the index.

- **`jimmy <aircraft>`** (`scuttle.js`) springs the latch on somebody else's locked craft parked on
  the tile: a Security check at `JIMMY_DIFF` (6). It writes `locked: false` to the row, the live row
  and the index. It isn't the theft; climbing in and going is, through the ordinary `boardGate` and
  `vehicle.taken`.
- **`scuttle <aircraft>`** wrecks one, yours or anybody's. Each go adds `scuttleDamage(brawn)` (0.25,
  plus 0.02 a Brawn point over 3) to `damage`; at 1 she's `is_wreck` with `crashed_at` stamped, off
  the index, and `flight.crashed` fires with `reason: 'scuttled'`. That starts the wreck sweep's
  clock (salvage window, then cleared) and pays the owner's hull policy when a stranger did it
  (`combat: true`, the insurer's "not your fault"); the crash accolade skips it. A stranger's go is
  charged as `vandalism` through `CHARGE_CRIME`.
- Both verbs read targets from the open-tile index (RAM) and write with guards on `hangar_id IS NULL`
  and the player's tile, so a hangared or departed craft is never touched. Nobody aboard, too.

### NPC companions — somebody in the back *(as built, 2026-08-04)*
The charter pilot proved an NPC can be an occupant: pulled out of the world (no zone),
frozen from the AI tick by `npc._aboard` (`gameLoop`), set back down when the craft comes
to rest. `companions.js` generalises that half so somebody **other than the pilot** can
ride — the case that forced it is flying an **escortee** out instead of walking them.

Flight never learns *why* an NPC is with a player. At boarding (self-flown `board` and
`embarkCharter` both) it fires the **`aircraft.companions` gather-hook**; a plugin that
has an NPC attached to that player answers `{ npc }`. Set-down happens wherever the
occupants land (`parkAt`, charter `touchdown`, a rider's `detach`) and emits
**`npc.transported`**, which is how the owning plugin hears about the arrival. A crash
kills them with the airframe (`killCompanions`, called *before* the occupant death loop
so no `detach` can set a body down on the wreck tile first).

Three rules, all inherited rather than invented: a companion boards only if they are
**standing in the room when the hatch closes** (nothing is summoned to the ramp and
nothing is reserved — no room means they stay behind and you're told), they occupy a
**real seat**, and they are a **real body aboard a real airframe**. The escort plugin
is the only consumer today; see [plugins/escort/README.md](../plugins/escort/README.md).

### The cockpit is climate-controlled *(as built, 2026-08-17)*
[hvac.js](../plugins/flight/hvac.js) registers every occupied live aircraft as a **vehicle
cabin**: `engine_on` ⇒ the cockpit holds **20°C**, reaching it within a minute or two; engines
off ⇒ it bleeds back to the weather. The engine owns the thermometer and both rates
([systems-survival.md](systems-survival.md#vehicle-cabins)); this file answers only which cabins
exist, who is aboard, and whether the engines are turning.

This mattered more here than anywhere else, and the reason is one line up in this doc: a pilot's
`current_zone` stays pointed at the **airfield they took off from**, because takeoff removes
occupants from the zone's player set and has nowhere to move them to. So every thermal question
about a pilot — body-temperature drift, frostbite, the HUD thermometer — was being answered by
the weather on a patch of ramp they were four thousand feet above, at full wind chill.

⚠ **The walkable cabin is excluded.** The Leviathan's interior rooms are real `is_interior`
zones wired into `power_zones`, already held at 20°C by the ordinary indoor HVAC off the
airframe's own power. Anybody standing in one is filtered out of the provider (`isCabinZone`), or
a parked Leviathan with cold engines would drag its own furnished lounge below the identical room
in a building. **The room wins wherever there is a room.**

### A landing writes where you are *(as built, 2026-10-08)*
`parkAt` moves everyone aboard onto the field in RAM, and it now writes that room to their
`players` row in the same call: one `UPDATE … WHERE id = ANY($2)` per landing. Before this the row
still named the room they boarded from, so any restart after a landing (the dev server's `--watch`
is a hard kill on Windows) put a pilot who had set down at The Strip back in the Coldwater Regional
tower. A landing is an arrival, the same as stepping into a building, and `cmdMove` writes those
through for the same reason.

### Cruise pace *(as built, 2026-10-08)*
The 3D cockpit moves the aircraft `airspeed × paceAt(altitude)` tiles a second (`paceAt` in
[cockpit.js](../client/game/js/panels/cockpit.js)). It is `RENDER_TUNE.worldPace` (0.001 tiles per
knot-second) times three terms: the runway rush (`groundBoost`, gone within a few dozen feet), the
airframe's own `worldPaceMult` (the Reaper's 1.7), and the cruise stretch `AIR_PACE` (2). The
stretch comes in with height on a squared curve over `AIR_PACE_RISE_FT` (500 ft), near zero below
150 ft, so the takeoff roll, the climb-out past the field's buildings and a low approach move as
they did before it. A Mule at cruise crosses from Coldwater to The
Strip in about six minutes instead of twelve. Fuel burns by time, so range doubles with it. The
text cockpit and the charter autopilot keep their own pace (`CRUISE_TILES`) and did not change.

**No climb-out shield (2026-10-08).** The CFIT sweep (`buildingCollisionAt` in cockpit.js) used to
skip buildings low and dead ahead within 4.5 tiles of liftoff (`climbOutClear` and the `F.depPos`
corridor), from when the collision shape and the drawn building disagreed. Collision now follows
the drawn shape, so both are gone: a building off the end of a runway is solid, and a pilot who
can't out-climb it has to turn. The one window left is the visibility one (`VISIBLE_NEAR_F` to
`VISIBLE_FAR_F`): nothing you can't see yet can hit you.

### The sky is a computed overlay
An airborne craft carries its own `(grid_x, grid_y, altitude, heading)`.
Flying advances `x/y`; the "view below" is read from the `map_world` zone at that
coord via a cached coord index (`surfaceAt(x,y)`); **empty cells = open air**
(fly-over, no obstacle). Zero content cost, stays correct as the map grows.

### One model: continuous client sim, server-reconciled
**There is no banded/server-side flight model any more.** Every seeded airframe is
in `state.CONTINUOUS_TYPES` (state.js:93), and `flightTick` treats a craft outside
that set as a content error (index.js:1363). The live model is the 60 fps client
energy integrator [`client/game/js/panels/flight-model.js`](../client/game/js/panels/flight-model.js);
the server owns the consequences:
- The client streams packed telemetry via **`flightsync`** (`gx gy alt ias hdg thr vs
  onGround stalled [bank pitch]`) and reports discrete transitions (wheels-up,
  touchdown, crash, `engineon`) via **`flightevent`**.
- `state.reconcile` (state.js:928) clamps that into `live.cont` + `live.row`, applies
  a **damage-aware envelope** (a craft that's shed a wing can hold height or lose it,
  never climb) and a lenient anti-spoof stall read (`stalledState`). `altitude_band`
  survives only as a derived compat field (`bandFromAltitude`).
- `flightTick` (`TICK_MS = 3000`) owns fuel burn, hazards, engine noise, contracts and
  persistence, and pushes the world context (`flight_ctx`) back each tick.
- `posture === 'flying'` on the pilot is the activity flag (inherits engine
  force-stand interruptions for free).

### The wing: angle of attack, stalls, sink rates (2026-07-28)
The aerodynamics in `flight-model.js` are an **arcade energy model**, not 6-DOF — but the
wing itself now runs on the one variable a wing actually runs on. `s.aoa = pitch − γ` (§6)
is a definition, not an estimate, and it is the single input to lift, drag, the stall, the
buffet and the g-meter. Before this pass the model carried *two* unreconciled angles of
attack — one for drag, a separately-solved `aoaTrim` for lift — and neither was the stall
trigger; the stall fired on `airspeed < stallSpeed`, which is why `aoaCrit` existed on every
airframe while doing nothing but anchoring `weightOf()`.

What that buys, and what it means when you're tuning:

- **The stall is an AoA event.** `s.aoa > p.aoaCrit`, full stop (§6b). `STALL_ARM` (0.12 s)
  only rejects single-frame spikes; recovery is `REATTACH` (3.5°) of genuine hysteresis,
  which is what the old 1.9 s `STALL_HOLD` grace was standing in for. **The stall speed is
  now an OUTPUT** — every airframe measures within 4% of its authored `vs0`, emergently.
- **Accelerated stalls exist.** A hard pull outruns the flight path (γ chases the nose over
  `vsTau`), α spikes, and she departs at a perfectly healthy speed. The old speed trigger made
  this literally impossible. Measured breaks match the textbook √n rule against the derived g.
- **Load factor is real** (§6a) — the bank's own demand plus the α the pilot is pulling above
  trim. A level 60° bank reads 2g on its own. Exceeding a type's `gLimit` fires an `overg`
  event: the airframe groans (`creak('stress')`) and the master lamp calls it.
- **The post-stall sink is a consequence, not a script.** A developed stall collapses CL by
  `CL_COLLAPSE`, and `MUSH_DEG` (§7) droops the flight path in proportion to the resulting lift
  deficit — so the sink scales with speed, weight, bank and flap instead of being clamped to a
  fixed multiple of `vsMax`. The same term un-caps the ordinary low-speed mush, which used to
  saturate (and stop deepening) the moment `aoaTrim` hit `aoaCrit`.
- **Rudder recovers a spin; aileron makes it worse.** The departure yaw scales with stall depth
  and the pedal is given authority against it. The old wing-over marched heading at a flat
  42°/s while the rudder was worth 4–18°/s, so the actual recovery input could not work.
  Aileron authority drops with stall depth (§4), and fighting the drop deepens it (§6c).
- **Every airframe has a real drag polar.** Induced drag is `kInd·CL²` for all of them,
  replacing both the old `aoa²·V` fudge (wrong exponent on V) and the Leviathan-only,
  rpm-gated `glideDrag` patch. `kInd` is **derived from the authored `ldMax`**, and
  `p.bestGlide` is now a *measured consequence* of the polar rather than a number typed
  beside it — which is why best glide sits at a realistic 1.4–1.6 × Vs across the fleet.
  Adding induced drag cost everyone 3–5% of top speed, so each type's `dragP` was re-solved
  to put its authored level top speed back exactly; the envelope is unchanged.
- **Buffet.** `s.buffet` ramps over `BUFFET_BAND` before the break and sustains a shake in the
  cockpit — the warning you feel before the horn. There was previously nothing at all between
  "flying fine" and "a wing dropped".

**Harnesses** (headless, no DB or browser): [`scripts/stall-tune.mjs`](../scripts/stall-tune.mjs)
measures the 1g and accelerated breaks, max g, the held-departure sink, the hands-off recovery
and the rudder's anti-spin authority per airframe, plus level-top/climb/takeoff as regression
guards. [`scripts/glide-polar.mjs`](../scripts/glide-polar.mjs) measures the polar;
[`scripts/dive-tune.mjs`](../scripts/dive-tune.mjs) the dive shed. The old `glide-tune.mjs`
was deleted — it solved for `glideDrag`, a knob the model no longer reads. The model's own
behaviour is now covered in `plugins/flight/regress.js` (it had none before).

Takeoff and landing are therefore **flown from the cockpit, not commanded**: `takeoff`
and `land` return a nudge ("throttle up … ease back on the yoke") for a continuous
craft (index.js:688). A botched landing does hull damage; enough damage → crash. A
crash kills everyone aboard (`handlePlayerDeath`) and turns the craft into a wreck at
the surface cell. Landing grade → piloting IP (`LANDING_IP`, ≥5 min airborne).
Lava is the exception: a crash with reason `lava` leaves no wreck, and the event carries
`destroyed` so index.js deletes the row. The insurer still pays it as pilot error. See
[systems-wildlands-ground.md](systems-wildlands-ground.md#mount-cinder-is-solid-2026-11-10).

The picture climbs with the altimeter all the way up (2026-12-22). `height` on the view is still
0 to 1 and full at 3,000 ft, for the haze, shadow and sound; `highZ` is what the climb above that
adds, and every eye goes through `climbZ(v)` in windshield.js (`flightHighZ`, world-scale.js `zAbove`).

### Thermals *(as built, 2026-09-25)*

Rising air over sun-heated ground. One pure function, [client/shared/thermals.js](../client/shared/thermals.js),
read by four things: the flight model (lift on the wing), the server's reconcile (how much climb an
engine-off aircraft may claim), the red-tail hawk in `birds.js` (where it spirals), and the canopy
(what a pilot sees). None of them store anything, and nothing new goes over the wire.

- **The field.** One column per 6×6-tile block, placed by a hash. Each lives 15–25 minutes, then
  is dead for a quarter of its cycle, so the lift moves around the sky. Strength is ground heat
  (`GROUND_HEAT`, keyed by flight biome: bare rock and tarmac hot, grass weaker, water none) × the
  sun (nothing before 08:30, peak about 14:00, gone by 19:30) × the weather (rain and storms kill it,
  fog nearly) × wind shear. Cores reach about 1,000 ft/min, with a sink ring round each and light
  sink between. The height profile is the mixed-layer shape from Allen (2006, NASA): strongest a
  quarter of the way up, dead just under the top.
- **Column centres do not depend on the ground.** The ground only sets strength. That lets the hawk
  use the field with no terrain lookup, and means a client missing a tile gets less lift than the
  server allows, never more.
- **Aircraft.** `input.lift` is added to the vertical-speed target after the ceiling fade, unscaled by
  mass: the whole air mass moves. A column edge adds turbulence.
- **Server bound (`boundUnpoweredClimb` in state.js).** Only with the throttle at 5% or below or the
  tanks dry. A climb is capped at the zoom the reported airspeed loss pays for plus the strongest
  lift within two column radii ×1.3, plus 150 ft/min and 15 ft of slack. Powered climb is not
  checked. Nine in-memory tile lookups per reconcile, no queries.
- **Hawks.** Each flight picks the nearest column within 8 tiles that is alive when the flight starts
  and spirals inside its core; with none, it circles its perch as before. Measured over all 31
  hawks: 69% of climbing time is in lift over 150 ft/min.
- **What the pilot sees** (windshield.js; `RENDER_TUNE.thermalDebug` draws every column):
  a cumulus cap at the top of any column past 250 ft/min, and a dust devil for about a minute at the
  foot of a strong column over bare dry ground. A cap grows in from nothing between 250 and 600 ft/min
  and thins out over the last 8 tiles before the edge of the columns the view collects
  (`THERMAL_VIEW_R`, or the map window if that is nearer), so none appears or vanishes in one frame
  (`thermalCapCells`). ⚠ **The caps are cards even when the raymarched cloud
  volume is on**: the volume models the weather's one deck and has no per-column base, so the card
  pass runs with only the cap cards. Without that a clear day had no cloud at all, since its only
  cloud is a cap. `thermalStats()` reports columns, caps and devils for the last frame; each is
  silent at zero. `__wsTune.thermalDebug = 1` draws every column as rings.
- **`.thermals` in the game's command box** (client-only, input.js, like `.murmur`): `.thermals on`
  / `off` shows or hides the rings in whatever view is open (typed before a view loads, it is
  applied when one does); bare `.thermals` reports the last frame's columns, caps and devils, the
  air under your aircraft, and why there are none when there are none.
- **The vario** (`varioTick` in engine-audio.js): beeps higher and faster in a climb, a low blip in
  strong sink. On when the engine is off or the throttle is at 25% or below. One-shots, not a loop,
  so nothing can be left sounding after the panel closes.
- **The dev panel's Thermals tab** draws the field over the live world with the hawks and every
  airborne aircraft (`GET /dev/api/thermals`, `plugins/flight/thermals-dev.js`, RAM only). ⚠ It
  stays dev-only: pilots find lift by caps, devils, hawks and the vario, and a map would make all
  four pointless.

## Player-facing surface

**Verbs** — the manifest [`plugins/flight/plugin.json`](../plugins/flight/plugin.json)
is the authoritative list (~80 verbs across boarding, autopilot/nav, hazards, combat,
contracts, hangar/ownership, charter). Bare compass verbs set heading **only while
airborne** (input matcher; falls through to the ground mover otherwise).

**Piloting skill** (`server/engine/skills.js`, tech, Reflexes+Brains): every
startup/takeoff/landing/climb runs `skillCheck`/`awardSkillUse`.

**Move gate** (`flight`): you can't walk while aboard an aircraft (airborne or
parked) — `disembark` first.

**Client** (`client/game/js/panels/cockpit.js`) — the cockpit is opened by the
`flight_sim` push on `board` and is the *whole* flight interface (engine switch,
throttle, yoke, pedals, flap detent lever, trim):
- **Windshield / out-the-front-window view** (`client/game/js/panels/windshield.js`,
  `paintWindshield(id, view)`): a **canvas** forward scene — a time-of-day sky
  (palette blended from the in-game `hour`; stars, sun/moon, parallax clouds), a
  perspective **ground plane** that scrolls with your speed, the **zones/obstacles
  ahead** projected off the server `map` window (buildings for land, green pads for
  fields, red hazard columns for no-fly airspace), a **runway/landing-pad whose size
  reflects height above ground**, plus rich **weather FX** — rain/storm/snow/ash
  particles, **water droplets clinging to the canopy glass**, **storm lightning
  (full-frame flash + a jagged bolt)**, a dense low **fog bank**, and a top-right
  **WX badge** (weather + wind) — speed streaks, and a static canopy frame + glass
  sheen. Under it all rides an **ambient weather audio bed** (`engine-audio.js`: a
  per-weather loop — rain/storm/snow/ash/fog — layered *beneath* the engine drone,
  gain scaled by wind, with the odd thunderclap in a storm). The same renderer feeds
  the pilot's canopy band, the passenger cabin window, and the Helm chase cam.
  Time-of-day + weather ride in a `sky:{hour,moon,weather,wind}` field on the gauge
  payload (`state.js`, from `getEnvironmentState()`). `hour` is **fractional** — the
  palette blends between keyframes, so an integer made dusk arrive in 24 steps a day.
- **The night sky** (windshield.js, the block after the sky gradient): everything up
  there is anchored to a real **bearing + elevation** and projected through the same
  `projSky` the sun and clouds use, so the whole dome **wheels overhead as you turn**
  rather than being wallpaper. In depth order — **airglow** at the horizon, the
  **galaxy** (points generated on a great circle perpendicular to a fixed galactic
  pole, then tipped off it, which is what gives the band thickness and a believable
  crossing angle on any heading), the **star field**, then **satellites** (steady, no
  trail — which is exactly what separates one from a meteor) and **meteors** (on a
  countdown, with a rare slower/brighter fireball). Three rules worth knowing before
  you tune it. ⚠ **Magnitude is the point, not the count** — `m` is cubed, so most of
  the 240 stars are barely there and a dozen carry the picture; a field of identical
  dots reads as noise however many you draw. **Extinction is what stops it being
  wallpaper** — a low star is seen through more air, so it dims *and warms* toward the
  horizon and the sky thins out at the bottom as the real one does; faint stars also
  scintillate harder than bright ones, which is the way round it works in air. And the
  **moon is a phase, not a disc** (`drawMoon`) — the lit shape is the limb intersected
  with a terminator **ellipse** of width `cos θ`, which is the only real geometry in
  there and the reason a crescent's horns point the right way; earthshine paints the
  unlit disc and is never skipped, because a moon that vanishes at new reads as a bug.
  **A new moon lights nothing**: the same `illum` scales the halo, the cloud
  silver-lining key and the water's specular path, so they can't disagree.
  The phase itself is server-derived (`getMoonPhase` in `server/engine/environment.js`
  — a synodic month over the world calendar, on the HUD payload beside `season`, so it
  is **derived and never stored**) and every canopy in the world shows the same moon on
  the same night. Omitting `moon` yields a plain full disc, i.e. the old behaviour.
  Coverage: `viewRenderSmoke` sweeps the phase across a full month, because three of
  the four terminator sweep-flag cases are unreachable at full.
  ⚠ **AND THE PHASE IS ALSO THE RISE TIME** (`moonArc`) — it was not, and the two were
  unrelated numbers for as long as there has been a phase to draw. The arc was pinned
  at 18:30-05:30 every night whatever the phase said, so a thin crescent rode high at
  midnight, which is a thing the sky cannot do. A phase IS the sun-moon angle, so the
  moon lags the sun by `phase` of a whole day and transits at `12 + phase*24`; a full
  moon then rises at sunset and is up all night, a first quarter is overhead at dusk
  and gone by midnight, a new moon is up with the sun and **never at night at all**,
  and an old crescent comes up in the east just before dawn. ⚠ **A full moon is exactly
  the arc that shipped**, and `moonPh` defaults to 0.5, so every harness and every
  caller that sends no moon draws the sky it drew before. ⚠ **"It is night" is not
  "there is a moon up"** — the disc gate is `mArc.up`, and without it the code fell
  through to the SUN branch, which at 2 a.m. is a sun disc in the middle of the night.
  The **horns are now solved** (`limbTilt`) rather than defaulted to straight-down,
  against the sun on its own unclamped arc; ⚠ the solve is **spherical, not planar**,
  because a (Δaz, Δel) reading lands ~48° out at full moon where the azimuth difference
  is a degenerate ±180. Gate: [scripts/shapes/moonarc.mjs](scripts/shapes/moonarc.mjs).
  ⚠ **AND TWO SEATS NEVER GOT A MOON AT ALL.** The paragraph above says the phase is
  "server-derived … on the HUD payload", and it reached the flight sim that way and
  nowhere else: `getEnvSnapshot()` in the client's `environment.js` **never carried
  `moonPhase`**, while helm-view.js and freelook-view.js have both built
  `{ moon: s.moonPhase }` off that snapshot since they shipped — under a comment in
  helm-view asserting the opposite ("moonPhase rides the same snapshot, so the yacht
  helm gets the same moon as the cockpit for free"). So `v.moon` was `undefined`, the
  documented 0.5 fallback took over, and the **yacht helm and free look drew a full moon
  on a fixed 18:00-06:00 arc on every clear night** — measured at 23:10 on 2087-03-14,
  azimuth 167.55 / elevation 53.71 against the real phase's 232.04 / 33.83, wrong disc
  and wrong key bearing for the whole night city with it. ⚠ **The 0.5 default is exactly
  what hid it**: it is deliberate and documented, so nothing could tell a caller that
  legitimately has no moon from a seat that should have one and never got it — every
  check in `moonarc.mjs` takes the phase as an argument and passes perfectly while none
  arrives. ⚠ **THE FIX IS TO DERIVE IT, NOT TO RETAIN THE WIRE FIELD**, and that is
  forced rather than tidier: `moonPhase` rides `environment.sync`, `environment.daily`
  and the REST route and **NOT `environment.clockTick`**, which is the per-minute
  broadcast and the one that carries the DATE — so a retained field is whatever the last
  daily tick said while the date moves on underneath it. The arithmetic moved to
  [client/shared/moon.js](../client/shared/moon.js) (`moonPhaseOf`, the
  `ground-accum.js` arrangement), the server's `getMoonPhase` delegates to it, and both
  sides derive from the date they both already have — so the cockpit and the helm agree
  **by construction** rather than by two field names matching, which is what helm-view's
  comment claimed all along. ⚠ **One copy only**: the note on the season table in that
  same file records a verbatim duplicate living in the weather plugin until 2026-08-20,
  and the moon had quietly become the same shape of problem. Bit-identical to the
  expression that shipped over 660 dates — ⚠ except that a **malformed date now falls
  back instead of propagating `NaN`** into `drawMoon`'s gradient stops, where it throws
  inside a frame. The hand-off claims are in the same gate, mutation-tested 8 of 8.
- **The night is lit from the moon** (`keyDir`). Three passes shade off a key bearing —
  the per-wall Gouraud light (`LIGHT_STATE`, which GLASS 2's mass shader reads too), the
  Mode-7 terrain hillshade, and the cliff mass's own copy — and each carried its own
  hard-coded north-west fill for the half of every day the sun is down, so a tower
  modelled identically at 19:00 and at 04:00 with a full moon crossing the sky between
  them. Measured on a nine-storey tower at midnight, full moon against new: **64.5% of
  its own pixels move, mean delta 7.6**, against a 66.8% control for the whole vertex
  light. ⚠ **The caller hands in its own fill and the moon arrives scaled to match**, so
  the night is as bright as it was and only the bearing moves; at no moon the fill comes
  back untouched, which is what keeps a moonless night looking like every night did.
  ⚠ **It is a ROTATION, and both obvious mixes fail** — summing the two as real lights
  comes out short in between, which is not a dimmer night but a flat one (`wallLit`
  reads `0.5 + (n · key) · 0.5`, so a short key puts every wall at 0.5 whichever way it
  faces: measured at 0.13 of the fill's length for a half moon halfway up); summing and
  renormalising is an nlerp, which degenerates when the two are opposite, and they do
  reach opposite, because the fill is north-west and the moon's arc runs through
  south-east — **33° of swing in one quarter-hour step** on a last quarter, heading for
  a 180° flip at the crossing. So the bearing is interpolated at the caller's own length
  and ⚠ **the branch is chosen rather than shortest**, which puts the one discontinuity
  at the fill's own north-west bearing, one the moon can never have.
- **The moon as a shadow caster is BUILT AND SWITCHED OFF** (`RENDER_TUNE.moonShadow`, 0).
  `sunShadowFor` gated the shadow pass on the sun being up, and the world half of that
  is wrong — a full moon high in a clear sky throws a real shadow. So `castDir`,
  `shadowDir`, `len` and `alpha` now answer for the moon, and the 2-D ground pre-pass,
  the aircraft shadow and the GL shadow map each inherit it **without a line of their
  own**: `len > 0` was already the "is anything casting" switch in both places that ask.
  `castDir` is the single addition, because `dir` still has to mean the sun (the glint,
  the wall key and the hillshade all read it and all have their own night answer), and
  ⚠ **`lightMatrix` reads `castDir` or nothing works** — aimed down the sun's
  below-horizon bearing it lays every GPU shadow the opposite way from the ground
  pre-pass, with nothing in the picture to say which is wrong.
  ⚠ **AND IT CHANGES NOTHING YOU CAN SEE, WHICH IS WHY IT IS OFF.** A shadow is the
  absence of light and nothing lights the ground at night. The ink is `rgba(8,10,14,a)`
  and a moonlit night's ground samples `[10,14,19]`, so the ink *is* the ground:
  A/B'd against a pinned clock and pinned dice (noise floor **0** moved pixels), at the
  shipping alpha and again at the **sun's own maximum of 0.34**, the whole frame moves
  by at most **3 of 255** on one channel. No alpha can make a near-black shadow show on
  near-black ground, which is also why `moonShadowA` is untuned — every value from 0.10
  to 0.60 measured identically. The precondition is **moonlight on LAND**, which does
  not exist: `drawMode7Floor`'s `mAdd` and floor.js's `uMoonElev` branch are both inside
  the WATER path, so the sea has a glitter track and the ground has nothing. ⚠ **0 is
  the cost argument, not an unfinished flag**: at 1 the pass — a full second render of
  the city — runs for **36% of dark hours over a synodic month** (0% new and at every
  crescent, 28% quarter, 69% gibbous, 100% full) for a frame nobody can tell apart.
  ⚠ And `moonShadowMin` is **0.25, not 0.02**: elevation is at most 1, so a phase can
  never exceed its own illum, which makes "a crescent throws no shadow" true *by
  arithmetic at every elevation*. At 0.02 it was not, and the gate's crescent cases
  passed vacuously because every phase they tested was below the horizon at every hour
  they tested.
- **How accurate the two discs actually are.** The moon is placed and sized as an
  angle (`moonRadiusPx` off `skyFL`) and holds **3.00° of radius at every canvas
  width**; ⚠ **the sun was never converted and is still a literal 15px core**, so its
  angular radius swings **7.49° at a 320px pane to 1.51° at 1600** — and the moon/sun
  size ratio runs **0.54 → 1.99** across that range, where the real two are within 2%
  of each other at ~0.26°. It is the same bug `moonRadiusPx`'s ⚠ was written about,
  still live on the other body. Both are deliberately ~12× oversize, which is a
  stylistic choice and stated as one. ⚠ **The sky dome is not the camera under it**:
  `projSky` is rectilinear across (`tan`) and a compressed dome down
  (`horizonY * (1 - sin(el) * 0.86)`), so a body at the sun's own noon elevation of 62°
  is drawn where a rectilinear camera puts **30.9°** — half as high as it claims, with
  the error growing from −1.6° at 5° to −31° at 62°. `skyColumnP` was explicitly fixed
  so the ridge pans in lockstep with the ground; the vertical axis never was.
  Elevation is also clamped to −6°, sun azimuth is linear in time (a constant 15°/h,
  where the real thing loiters at the horizons and sweeps through noon), and the two
  peak elevations (sun 62°, moon 55°) are authored rather than derived.
- **PFD** (`paintPFD`, cockpit.js): a canvas primary flight display — banking/
  pitching attitude ball with a ±30° pitch ladder and a roll scale carrying the bank hold's bug
  (see [the HUD's flight symbols](#the-huds-flight-symbols-as-built-2026-11-09)), **airspeed and altitude tapes**
  flanking it (airspeed marked with Vr/Vne/Vs0), a VSI bar, a digital heading box, a
  slip/skid ball, and a fuel percentage. **MFD** (`paintMFD`) is the moving map off
  the server's `map` window. **`paintGauges`** draws the engine cluster (one dial per
  `aircraft_types.engines`), the annunciator strip, gear/flap/stores state and the
  stall lamp. Passengers get the cabin-window layout (windshield above a
  dest/alt/spd/hdg strip — no controls) — unless they've opted into text-only travel,
  who get no panel at all (see the walkable-cabin/text-mode bullets above).
- **SFX:** a `flight` group in `client/shared/sfx-catalog.js` (engine start, roll,
  rotate, abort, warble, approach, flare, touchdown, crash) — dev-panel editable.

Routed in `dispatch.js`: `flight_sim` (open) · `flight_ctx` (per-tick world context) ·
`flight_contacts` · `flight_kill` · `flight_target` ·
`cockpit_update`/`cockpit_close` (passenger/cabin HUD). UTF-8 box glyphs preserved.

## Cockpit controls & damage cinematics

### On-screen rudder pedals
A pair of hold-to-yaw foot plates at the base of the cockpit view, flanking the
stick — press-and-hold (touch **or** mouse) the left plate for left rudder, right
for right, exactly equivalent to the `,`/`.` (X/C) keys and the **only** rudder
input on touch devices. Each plate animates from the **live** pedal deflection
every frame (keyboard use drives the same animation) and springs back on release.
In `cockpit.js`: `PEDALS_HTML` (`.fsim-pedals` / `#fsim-pedal-l|r`),
`wirePedal(el, dir)` (pointer wiring with `setPointerCapture` so a thumb sliding
off still releases; sets `F.pedalKey`), and the `fsimFrame` loop (drives the tilt
via CSS var `--d`, toggles `.act` past ±0.04). Physics: `flight-model.js` `step`
feeds `pedal * rudderYaw * auth` into the heading integrator; a sheared rudder
zeroes pedal authority.

### The flight keys *(as built, 2026-11-17)*
The same in every aircraft (cockpit.js `onKeyDown`):

| Keys | What they do |
| --- | --- |
| W / S | The stick forward and back. W pushes the nose down, so a helicopter or the Merlin tips forward and goes; S pulls. |
| A / D | The stick left and right. |
| R / F | The throttle up and down; a helicopter's collective, so up and down. Shift or Alt moves one side's levers on a twin. A hover car or bike let down with F lands itself ([the settle](proposals/road-vtol.md#how-the-four-work-as-built)). |
| H | Gets you out: one press on the ground, moving or not, and held for 0.7 s in the air ([one key](proposals/skydiving.md#one-key-h)). |
| Y, − | Flaps down and up (H and Y until 2026-12-28; = is down as well). |
| Q / E, X / C, comma / period | The pedals (yaw). |
| ← → ↓ | Hold to look left, right and behind; ↑ is ahead. |
| Z, the mouse wheel | Zoom from the seat: Z held is 2.8x, the wheel steps 1x to 4x. A focal multiplier, so the cabin and the world zoom together. In the chase view the wheel still moves the camera. |
| N | Flares (F until 2026-11-17). Shift+N is the Drake's night vision, Shift+R her ramp. |

Each stick key eases its axis out to the stop over about a third of a second while it's held, so a tap
is a nudge and a hold a smooth full pull, and the spring centres it when it's let go; a held key beats
the mouse stick. Boats and trucks keep their own keys (boat-view.js, cab-view.js).

### ← → : a bank she holds *(as built, 2026-11-09; its keys removed 2026-11-17)*
The arrows are look keys now and A/D roll the stick, so nothing in the cockpit presses the bank hold. bank-hold.js and its gate stay for a control that wants it. As it was built:
In the air the arrow keys set a bank and the aircraft holds it when you let go. A tap moves the
target 5°, holding a key rolls it on at 30° a second after a 0.3 s pause, and a released key leaves
it snapped to the nearest 5°. Rolling back through level stops at level (the detent), so holding ←
to flatten out of a right turn can't carry her into a left one; a fresh press goes on through. With
the target at level, no key down and the wings flat, the hold ends and the stick is yours again. On
the wheels or the water the same keys steer instead: the nosewheel, or the Drake's helm as a boat.

The controller is [bank-hold.js](../client/game/js/panels/bank-hold.js), pure and DOM-free like
the flight model it flies:

- **The aileron is a roll rate, not an angle** (§4 of the model), and `rollStable` levels the wings
  the moment the stick is centred, so a held bank needs a standing deflection. The feed-forward
  solves it from the model's own equation; a proportional term, damping scaled by the type's own
  `rollTau`, and a small integral that runs only within 4° of the target fly the rest. Run without
  that band, the integral wound up on every roll-in and overshot 5° to 10°.
- **The bank costs lift**, so fixed wings get back-pressure (`pull`) that keeps the vertical speed
  the hold found her at. It's learned as a gain on the turn's excess load, `1/cos φ − 1`, so it
  fades to nothing as the wings come level (learned as a plain deflection, the Leviathan
  ballooned 435 fpm on every roll-out), damped on the pitch rate, never a push, and backed off
  ahead of the stall and 85% of `gLimit`. A rotor's lift doesn't fall with bank in the model, so
  helicopters get no pull. The pull rides on top of the pilot's elevator in the `step` call; it's
  never written into `input.elevator`, where the yoke's spring would compound it.
- **The limit is per type** (`bankLimit`): 60° for a wing, less where 1/cos φ would come within
  reach of `gLimit` (the Leviathan stops at 55°); for a rotor, what full cyclic can hold against
  its self-levelling, `0.92 × rollRate / rollStable` (18° for the Drake, 24° for the Dragonfly).
- **A hand takes her back.** A yoke or pad drag ends the hold, and so does the mouse stick moving
  sideways: the hold writes the armed stick's x every frame, so any difference is the mouse and the
  stick carries on from where the hold left it. Moving the mouse stick up and down doesn't end it;
  the pull re-takes its reference from whatever the pilot leaves her doing. A stall ends it too,
  since aileron into a dropping wing drives the departure deeper (§6c). A key whose keyup never
  arrives (the window loses focus, the free camera takes the arrows) is released for it, or the
  target would roll on to the limit with nobody touching anything.

`node scripts/bank-hold-tune.mjs` flies every airframe through a held → to 30°, a step to its
limit and a held ← back to level, and prints rise, overshoot, height held, nose bob, peak g,
detent and hand-back time. With `--check` it's a gate in the `client` group, with thresholds a
little outside what it was tuned to.

### The HUD's flight symbols *(as built, 2026-11-09)*
The forward HUD (`drawHud` in windshield.js) draws these only while airborne:

- **A roll scale** over the boresight (`drawRollScale`): an arc whose ticks at 10, 20, 30, 45 and
  60 each side turn with the horizon, a hollow level mark, and a fixed cyan index at the top that
  reads the bank off them, the way the heading tape's caret reads the tape. Under the index, a slip
  brick that slides toward the low wing in a forward slip, and the bank as `R 30°`.
- **The bank hold's bug**, magenta on the scale at the held bank, so → moves the bug right and the
  aircraft rolls until it sits on the index: hollow while she's rolling to it, filled once she's
  there. Its plate reads `HOLD R 30°`, with `MAX` at the type's limit.
- **A turn trend** on the heading tape: a magenta bar from the caret to where the nose will point in
  six seconds at the current rate of turn, between two marks for a standard-rate (3°/s) turn.
- **Load factor** at the arc's right end, amber from 80% of `gLimit` and red past it. Not on
  rotors, whose g is always 1 in the model.

The cockpit feeds them as `airborne`, `hudBank` (the smoothed bank without the Drake's sea roll),
`turnRate` (off the raw heading), `gLoad`, `gLimit`, `hudSlip`, `rotor` and `bankHold`. Every
stroke is laid over a dark band, because thin cyan alone disappears against a sunlit cloud deck.
The glass PFD has the same roll scale on its ball and the hold's bug as a magenta tick; its fixed
roll index, which had always sat under the heading box, now sits inside the scale where it can be
seen. `scripts/shapes/shell.mjs` paints an airborne seat with a hold rolling, so a throw in any of
this fails a gate.

### Crash break-up death-cam
A severe write-off — **CFIT** (into a building or a mountain), **lava**, **ditch** (into water), or a
**>800 fpm hard landing** — snaps to the external chase cam and cartwheels the
wreck while a **wing + tailplane + fin shear off and tumble away** over 3.4 s
(`BREAKUP_MS`, cockpit.js:3269), *then* shows the CRASHED card and reports to the server. The
player always sees her come apart. In `cockpit.js`: `beginCrashBreakup(F, reason)`
(freezes physics, forces `F.setExternalView(true)`, snapshots attitude),
`stepCrashBreakup(F, now)` (cartwheel + three shed `parts`, then
`sendCmdSilent('flightevent crash <reason>')`), and an `if (F.crashCine)`
early-out in `fsimFrame`. Render side (`windshield.js`): `drawAircraftModel` takes
a `breakup` descriptor; `shedPartFor(breakup, face)` + `shedVert(v, part)` spin
and drift the shed faces.

### Live sheared-surface asymmetric flight (`917f1ec8`)
A structural hit in air combat now **shears an actual surface** (left/right wing,
tailplane, or rudder), not just hull %. You get a `💥 STRUCTURAL FAILURE` toast, a
hard panel shake, and the aircraft **flies wounded**: a missing wing loses ~half
its lift and rolls + yaws toward the dead side (fight opposite aileron to limp
home); both wings = a brick; a sheared tailplane makes the elevator mushy and
tucks the nose; a sheared rudder kills pedal yaw. The missing piece renders
**gone** (a settled break-up, distinct from the tumbling crash) on your own model
**and** on enemy bogeys. Server is authoritative (`custom_data.surfaces`); the
client reads new `msg.sheared` / `msg.surfaces` fields. In `flight-model.js` `step`:
`input.dmgSurf = {leftWing,rightWing,tail,rudder}`, tunables `WING_ROLL`/`WING_YAW`,
`wingLiftMult`. In `windshield.js`: `surfaceBreakup(surfaces)` converts a sheared
map to a `{t:1, parts}` spec (shared by own-ship, bogeys, **and the Helm chase
cam** — see [systems-helm.md](systems-helm.md)).

### Chase-camera tunables (windshield.js)
`szFac` clamps to `[0.46, 1.15]` (line 491) so heli-class craft aren't cropped tight
at rest; `extZoom` clamps to `[0.15, 2.4]`; near top-down the camera pulls proportionally farther out
(`orbRcam = orbR * (1 + topFrac*1.4)`, line 513) so buildings directly below stop
streaking.

## Hazards, airfield flags, contracts & combat

**Hazards** (`hazards.js`). The tick loop calls
`rollHazards()`: **STALL** (high + slow → buffet → stall → spin → crash, cleared by
`recover` after powering up) and **ENGINE FIRE** (overheat → fire, cleared by
`extinguish`/`cut fuel`; HOT from 130°, OVERHEAT from 145°, and it lights after three ticks in
the red; `coolant` dumps 45° and you get two per flight; the cockpit's temp gauge and the HUD heat
banner with its COOLANT button read the server's temp, not one derived from rpm) are persistent escalating ladders; **WEATHER buffeting**
(hooked to `getZoneSeverity`, amplified by altitude) and **BIRD STRIKE** (low/slow)
are one-shot per-tick events.

**A volcano going off** (`volcano.js`, called first in `rollHazards`) has two. In its **ash** the engine runs hot and the
hull wears, and the engine breathes it in, faster the more throttle you're using. At `CHOKED` it stops (`live.flameout`,
sent to the cockpit as a dead stick): about 15 seconds of thick ash at full power, and nearly twice that throttled back.
Clean air clears it and it relights by itself, with no verb. The warning names the nearest way out, across the wind.
Climbing doesn't help. A **lava bomb** within 1.4 tiles takes a third of the hull. Both come from
[fallout.js](../client/shared/fallout.js), which draws them.

Utility verbs: `preflight`, `hover` (VTOL), `spot`
(aerial spotting → wrecks/AA on the ground), `chart` (dead-reckoning + nearest
field + fuel range), `squawk` (transponder; running dark evades cameras but is a
crime), and `eject`/`bail`: in the air you're outside the craft with its height and speed,
falling, and a parachute is flown down from there ([skydiving.md](proposals/skydiving.md)).

**The field is a row, not a tile** (2026-08-02). Twelve `airfield_*` zone flags became
the `airfields` table, one row per field, authored under `content/airfields/`. A tile
says only which field it belongs to (`flags.airfield_id`) and what its own geometry is
(`runway`, `hangar_interior`, `hangar_interior_zone`, `hangar_ramp`). Read the row with
`airfieldOf(zone)` — sync by contract, boot-loaded, five rows — and `fieldName(zone)`
for display. Do not reach for `zone.flags` for anything about the field: that is what
let fuel be authored on two different tiles and let a display string decide whether a
tile drew an airport marker.

**Airfield desks are three independent columns.** `dealer` sells airframes,
`rental` opens the self-fly rental desk (`rent`), `charter` books
an NPC-piloted ride (needs a `charter_pilot` NPC assigned to the field). Any
combination is legal — Buzzard Field and the Echelon pad both charter without
renting. The older `charter_vtol_only` is folded into `vtol_only` by
`state.vtolOnlyField`.

**Ground stop** (`index.groundStop`, threshold `GROUND_STOP_SEVERITY = 0.7`). Weather
buffeting is the *in-air* half; this is the other half — past 0.7 severity the
departure field simply doesn't launch. It's checked on the `engineon` flight event
(the panel ENGINE switch) — deliberately *not* the wheels-up event, since refusing
mid-takeoff-roll would be worse than useless — and in the retired banded `cmdTakeoff`
preconditions. An airborne craft has no
`parked_zone_id`, so it can never be caught by it; only departures are blocked.

This is the only weather rule in the game that **blocks** a player action rather than
taxing it (contrast `WIND_MOVE_SEVERITY` in `movement.js`, which only drains stamina).
That's deliberate: above the threshold the alternative isn't a harder flight, it's a
scripted crash. **The Reach feels it hardest by design** — it leans on the sky (the
overland way in is a punishing scrub gauntlet), so a blown field means almost nobody
arrives, almost nobody leaves, and everyone already there is in the bar.

**No-fly enforcement** (`index.checkAirspace`). Over an `airspace_restricted` cell:
tower warning → `WANTED_RAISE` (+2) + interceptor scramble message. No-fly cells
render as a red hatch on the moving-map.

**Contracts** (`contracts.js`). Job archetypes are **DB content, not code**: `quests`
rows with `quest_type='flight_template'`, devpanel/VINE-editable (`contracts.js:42`).
`topUp()` lazily tops a field's board up to ~4 concrete `quest_type='flight'` instances
rolled from those templates — a spread of legal and illegal work, each with its own
flavour, load, deadline and pay:
- **Legal:** Freight · Priority Courier (tight deadline premium) · Cold-Chain Meds ·
  Passenger/VIP Charter · Medevac (urgent) · Relief Run (dangerous but honest) · Survey Drop.
- **Illegal** (contraband → **run dark**, +heavy pay, higher risk): Smuggling ·
  Gun-Running · Chop-Shop Parts · Disposal · Toxic Dump · Exfil (hot) · Data Mule.

Illegal jobs only appear at **lawless fields** (`airfields.lawless` — today only
Buzzard Field) and prefer a lawless drop; every other field carries legal work
only. `accept` loads the weight onto the craft (fed
through `effStats` → takeoff difficulty + fuel burn + overweight gate); `manifest`
tracks active jobs; delivery is detected on landing at the destination (on-time =
full, late = half; contraband pays in "unmarked cash"). Payout = distance × weight
(or passenger rate) × risk × the job's `payMult`. The board tags each job
LEGAL/ILLEGAL and shows the deadline.

### Raw-drug dead drops — the air smuggling run *(as built)*

The top of the raw-supply chain, above the smuggle plugin's ground MULE crates.
It never touches a checkpoint because it never touches the city ground at all.
All of it lives in `contracts.js`.

**Nothing spawns unbidden.** Every pallet out on the hardpan is one the player
**ordered and paid for** at Amos's counter. There is no rotating free pool (there
was, briefly) and no top-up on embark — `ensureFenceDrops` is gone; an ordered
pallet is inserted once, at order time.

- **Three caches, not an airfield.** `FENCE_CACHES` names three tiles out on the
  Reach hardpan — the **Bonepile** (NW), the **Sump** (SE), the **Sisters** (SW) —
  each themed content with its own fixture. Siting them out in the waste is what
  makes the aircraft matter, because `index.js`'s land handler parks a
  **rough-field-rated** craft (VTOL/STOL) where it flares but **tows a fixed-wing
  back to the nearest field**. So the Mule (STOL, 180kg hold) can service a cache
  and the 600kg Leviathan can't — it's `takeoff_mode: strip` with nowhere out
  there to put down. **No new capability check was written for any of that**; it
  falls out of the existing landing physics and the existing `loadcargo` weight
  math. Don't add one.
- **Both ends of the ground trade must vouch** (`hasCacheStanding`): the covert
  dealer's `dealer_inner_circle` **and** `bm_trust ≥ CACHE_TRUST_MIN` (10) earned
  running the fence's crates through a gate. Enforced in the `UNLOCK_AIR_CARGO`
  action *as well as* in Amos's dialogue conditions — the action must never be the
  only thing holding the door, or a hand-authored option hands out the caches.

#### The ladder — legal crop at the bottom

This is the load-bearing idea, and it is a **risk** ladder as much as a price one.
Every `item_raw_*` is tagged `contraband` + `raw_drug`, and carrying one in view of
a camera is **"Manufacturing a controlled substance" — four stars**. So the entry
rung cannot be a precursor. It's baled **tobacco** and **cannabis** leaf
(`item_raw_tobacco_crop` / `item_raw_cannabis_crop`), tagged `crop` and nothing
else, which trips neither the manufacturing scan nor customs. Each **cures** into
the existing `item_loose_*` via a **fabrication** recipe — deliberately not a
chemistry cook, so it lives under `craft`, never appears on the felony `cook`
surface, and survives a rewrite of the chemistry recipe set.

Graduating from tier 0 to tier 1 is therefore the moment the player accepts felony
risk for the first time. That alignment is the whole point.

- `TIER_TRUST` gates each rung **on top of** the unlock (tier 0 is +0 — nobody has
  to trust you with a bale of tobacco). `PALLET_UNITS` trades volume for grade, so
  a pallet costs roughly a pallet's worth of money at any tier: **what standing
  buys is access to grade, not a bigger load**, and the payoff is on the far side
  in what the raw cooks into. Don't "fix" the flat price curve.
- Both halves are **content**. A new crop is an item tagged `crop`; a new precursor
  is an item tagged `raw_drug` with a `cook_tier`. Neither needs a code change.

#### Ordering — the counter is a vendor shelf

**The ledger IS the shop panel.** Amos carries `flags.trust_flag: 'bm_trust'` and a
`min_trust` on every `vendor_inventory` entry, so `getVendorStock` (`vendor.js:140`)
switches off the random `vendor_stock` shelf and serves the whole catalogue filtered
per player — **a sealed rung simply isn't on the shelf.** That's the ladder rendered
by the ordinary GUI panel with no client work at all. Quantity on the panel is the
pallet count; entry `price` is priced **per pallet**
(`value × ORDER_MARKUP(1.4) × units`). Sully charges ×2 because he runs a MULE for
you; here you fly it yourself. His `raws_list` dialogue node fires `OPEN_SHOP`.

- **`trust_per_buy` is 0 on the counter, deliberately.** Standing is earned by
  FLYING pallets home (`deliverFenceDrop`), never by paying for them. Leave it at
  the engine default and a rich player buys their way up the ladder without ever
  running the customs risk, which guts the progression.
- **A pallet must never land in a pocket**, so the counter claims the engine's
  **purchase-delivery seam** (`registerPurchaseDelivery`, `vendor.js`) — keyed on the
  **`raws_counter` NPC flag**, not on the goods, because Sully's fence sells the same
  raws through the same seam and would otherwise collide. It runs inside the sale
  transaction *in place of* the inventory insert, writes the `cargo_drops` rows, and
  returns the receipt line naming the cache. `'!reason'` aborts and rolls the sale
  back, so the pallet cap refuses without taking the money; **`null` means "not
  mine"**, which is how Amos still sells a shotgun across the desk normally.
- **`raws`** (the verb) survives as the text surface, and it shows what the panel
  can't: lead time remaining and what's already out there. Amos's dialogue teaches
  it with `teachVerb` per the house convention.
- His existing back-room stock (guns, taser, hack deck) shares the shelf at
  `min_trust: 0` — as a trust vendor **every** entry needs one, or it vanishes.
- **The counter is content-addressed**: `raws` looks for a live NPC in the room
  with `flags.raws_counter`, so a second quartermaster anywhere else is content.
  Amos is deliberately off the night-commute schedule, so the counter never shuts.
- **`raws` is invisible outside the trade.** No counter present *and* no unlock →
  the command falls through as though unregistered, so a player who was never let
  in never learns the surface exists. Unlocked, it answers anywhere and points you
  at him — otherwise learning the verb at the Layover and typing it in Coldwater
  reads as a bug.
- **Lead time is derived, not ticked.** An order isn't out there for
  `ORDER_LEAD_S` (180s) — somebody has to drive it into the waste. `waitingDropsAt`
  filters on `created_at + lead`, so there is **no scheduler and no extra column**,
  and a restart can't lose it. `openOrders` reports the remaining seconds.
- **Amos is the tracker.** `FENCE_CACHE_REPORT` reads `openOrders()` and emits the
  line through `out()` — deliberately *not* node text, because node text is
  authored content and this is live state.

#### Getting it home

- **A pallet is `CACHE_KG` (150kg)**, one `cargo_drops` row per pallet, all pallets
  of one order in the **same** cache so there's one place to fly. It only ever
  exists as a row — there is no ground item, so it cannot be hand-carried.
- Landing at any field that isn't `airfields.lawless` runs the customs scan:
  Deception vs `3 + maxCookTier + (pallets−1) − (smuggler's hold ? 2 : 0)`. Buzzard
  Field is lawless, which is what makes the Reach a base rather than a target.
- **Legal crop is exempt and is scanned separately from the rest.** Clean pallets
  deliver before the scan runs; the difficulty is then computed over the
  **contraband pallets only**, on their own worst tier and their own count — so
  hiding one crate of Blacktar behind four bales of tobacco doesn't lower it.
- Delivery pays `bm_trust` (`deliverFenceDrop`), which is the same currency the
  ladder is measured in — **you climb it by flying it**. A contraband pallet is
  worth 3–5; legal crop hits the floor of 1, which is what lets a newly-vouched
  pilot climb off the legal rung at all.

**Content is authored in the content files** (the
DB *and* the content files, because `content:import` is additive and can't rewrite
the existing zone/NPC rows). It's a **clamp, not a converging script**, so it is
deliberately *not* in `oneshots.bat` — **run it by hand, once per environment.**
The crop items and cure recipes are ordinary additive content and ride the import.
The cache ids in that script and in `FENCE_CACHES` must stay in step: the flight
regress suite fails if a cache names a tile that doesn't exist or isn't landable.

**Ground combat** (`combat.js`). `tickCombat()` each airborne tick: AA sites in
range fire on low/slow overflights (altitude, speed, `evade`, and a piloting jink
cut the hit chance); a hit walks the hull-damage ladder → breakup → `crash`.
`arm`/`safe` toggle weapons (hardpoints only); `strafe`/`fire` arms the **targeting-
reticle deck** (`flight_target` → `strafresolve`) to silence a site.

**What an AA battery looks like** (as built). The deck tile is a map mark (`mark: 'aa'`, from
`flags.aa_site`), and the cell carries `aa: { k, s, o }`: the build (`flags.aa_kind`: `guardian`,
`sam`, `flak` or `truck`, each modelled on its room description), the state (1 manned, 2 under
repair, 0 a ruin, answered from RAM by plugins/aa-sites through the sync `aa.state` hook) and the
side the pit opens to. Every GLASS view draws it, cockpit, cab, boat, helm and free camera, as
geometry on the depth buffer ([glass/aa-emplacement.js](../client/game/js/panels/glass/aa-emplacement.js),
wrapped by `drawAAMark` in windshield.js). It is a mark and not a `building_type` because the deck is
walkable. A change after the window was sent arrives as `aa_state` (silenced, repaired, an engineer
killed) and `aa_fire` (it opened up, and at which aircraft id), both kept by tile in
[world-feed.js](../client/game/js/panels/world-feed.js). The guns lay on the aircraft being fired at
when the view can see it, otherwise on the nearest aircraft within 10 tiles, otherwise they sweep.
It replaced a turret painted for the pilot seat only, from a site list (`flight_aasites`) nobody else
was sent, on the canvas after the GL composite, so it also showed through buildings.

**The Shrike, and the dive** (`combat.js` → `cmdBomb`). The fleet's fourth armed airframe
(₵21,000, class `divebomber`) and the only weapon in the game with a *posture* gate rather
than a range gate. `bomb` is refused unless **every** rung holds, and the ladder is a
contract — a tuning pass may move the numbers but must not remove a rung:

```
airborne · weapons_hot · effHardpoints ≥ 1 · data.bombs > 0 · bombs on the rack
2.5 s since the last release · altitude_band ≠ high
pitch ≤ −35°          ← THE DIVE GATE
IAS ≥ 140 kt          ← and the speed to go with it
the target tile inside a 50° forward cone, within 3 tiles
```

⚠ **The dive is read from `live.cont`, never from a command argument.** That is the
reconciled, anti-spoofed telemetry; taking a pitch angle off the command line would let a
modified client pickle from straight and level by typing a number.

Target selection prefers the pilot's **designated tile** (below), falling back to the tile
the nose is pointed at. `diveQuality(pitch, ias)` scores the run 0..1 and both scales
accuracy and decides whether the bomb walks off the aim point. The blast **devastates the
tile it lands on** (0.92 hit chance, 70–120 explosive) and spills onto the four neighbours
at half damage and roughly a quarter of the chance — bigger than a swarm by *footprint*,
not by a bigger number on one tile. Damage runs entirely through the existing seams
(`applyStrikeToPlayer` / `killNpcInstance` / `killEnemyInstance`, `CHARGE_CRIME` in the
**target** tile); nothing here invents a damage path.

**The siren** is two separate things that must not be confused. The pilot's own is a client
loop (`diveSiren()` in `engine-audio.js`), three fixed-pitch layers cross-faded by gain
because the loop API has no pitch control, ridden off the dive angle. Everyone *underneath*
gets `checkDiveSiren()` in `index.js`: prose to the ground over a 7-tile sweep, a propagated
`flight.diveSiren` sound, a line to occupants of other **aircraft**, and a `vehicle.diveSiren`
event that trucking answers for its own drivers. ⚠ It is **rate-limited three ways** — a
per-dive latch, an 18 s per-aircraft floor, and a 15 s per-zone cooldown. The latch alone is
not enough: it re-arms on the pull-up, so a pilot porpoising the nose could carpet a
neighbourhood in sirens without ever dropping anything.

⚠ **A throw inside the frame body used to END THE SIM.** The loop re-arms with
`requestAnimationFrame` at the *end* of its body, so the aeroplane stopped in mid air with the last
frame still painted while every DOM button (⏪, ABORT) kept working — which looks like anything
except an exception. `fsimFrame` and `hudFrame` are now thin wrappers around `fsimFrameBody` and
`hudFrameBody`: a throw is logged once (`[cockpit] … frame threw`) and the wrapper re-arms, so a
fault costs a frame rather than the flight. That is a safety net, not a licence: a body that
throws every frame still runs only up to the throw. The bomb release's "nose down" nag called `fsimToast` bare, and that const
lives in the **panel-setup closure**, not at module scope: pressing FIRE with bombs selected out
of a dive killed the sim every time. `fsimToast` is now also a module-level function delegating to
the `F.toast` handle (the closure's const still shadows it inside the setup function, so no
existing call site changed). ⚠ **Anything the frame loop calls must be reachable from module
scope** — the missile path's `if (F.toast) F.toast(…)` was the convention that worked, and two
conventions for one thing is how this got in.

**Flying the attack** (`cockpit.js`). Three things the Shrike shipped without, each of which
made the aeroplane read as broken rather than hard:

- **The bomb is visible on the way down.** The server still resolves a release instantly and
  sends the impact tile; the client now **holds the fireball for the fall** (`F.drops`), draws
  the store tracking from the release point to the aim point with a vapour thread behind it
  (`drawDrops` in `windshield.js`), and spawns the burst when it arrives. ⚠ Nothing about the
  outcome depends on the animation — a dropped frame changes the picture and nothing else.
- **She carries them on the airframe.** `p.stores` on `FW_PARAMS.divebomber` is the rack —
  one on the centreline crutch, four underwing. ⚠ It is **always the full rack**, because the
  face list is memoised per (class, detail, armed, variant) and a live count would either blow
  the memo on every release or have to be smuggled into `variant`. What is left is on the pips.
- **The dive computer** (`B`, or the ⤵ DIVE button, which appears only on an airframe with a
  rack). One control, two phases: it pushes over to 68° and holds it, and the **release** flips
  it to the pull-out — fired off the server's confirmation, so a refused release keeps you
  diving. It commands the **elevator**, the same input a hand moves, so the g limit, the stall
  and the chase model's control surfaces are all unaware it exists. ⚠ **The pilot always wins:**
  touching the yoke disengages it, or the assist becomes a thing you cannot get out of.

**Targeting a tile from the map** (any aircraft, not just the Shrike). The tablet Map app's
**✜ Target here** sends `flightwaypoint <x> <y>`; it is held **in RAM on the player**, not on
the aircraft, so it works standing on the ground with no airframe and follows the pilot
across a swap. It rides `contextPayload` as a fourth target kind in the *same shape* as
fields/landmarks/regions — `kind: 'tile'` is the only discriminator — so the cockpit cycles
it with the same `[`/`]` and the windshield draws it through the same function, swapping the
gold airfield ring for a magenta crosshair. **One designation, three consumers**: the HUD
ring, the bombsight, and the server's bomb gate.

**The GPS picker** (cockpit.js, `gpsOpen`). Clicking a cockpit's GPS (a `ck:gps` hotspot; every
aircraft has one: the Drake's screen, the Mayfly's stack GPS, the Carcass's phone, and on the
other eight a small moving-map head, `panelGps` in interior-cockpit-kit.js, that points a magenta
line at the target off `live.gpsTo`), the radio's TGT readout, or
`P` opens every region on the charts, nearest first, each listing its airfields (helipads
only for a VTOL). The list comes from `gpsDirectory()` in state.js, sent once per
flight on request by the silent `flightgps`. A pick locks the guide onto that place **alone**:
the heading tape and the Drake's map draw it and nothing else. Any other target choice (`[`/`]`,
✕, a tablet designation) moves `apTargetId` off `'gps'`, and the frame drops the lock, so the
other marks come back. It needs power, like the screen it opens from.

**Air-to-air PvP — fully built and player-attributed** (also `combat.js`; blueprint +
phase log in [proposals/systems-flight-pvp.md](proposals/systems-flight-pvp.md)). Two
real players' aircraft fight each other end-to-end, server-authoritatively:
- **Contacts relay** — `contactsNear`/`relayContacts` push every nearby airborne (or
  ground-rolling) craft to each pilot's cockpit at sync cadence, so bogeys appear on the
  glass with no extra tick latency.
- **Guns** — the client owns aim and reports `airfire guns <targetId> <aimQuality>`;
  the server validates a range/cone/altitude anti-spoof envelope, then lands
  `GUN_DMG × aim` **cut by the defender's own opposed roll** — a jinking target rolls a
  live `piloting` check, an active `evade` break, and a gunship's armour all shave the
  bite. Guns are infinite; a server-enforced cooldown caps the burst rate.
  - **Shooting never moves the camera.** Neither arming nor holding the trigger touches
    the external chase orbit: it stays exactly where you left it and the reticle projects
    through whatever view you are actually flying, so you aim from any angle. The trigger
    used to snap the camera dead-astern for the duration of the burst (and re-solve the
    chase framing with it) — which yanked the target you were tracking out of frame at the
    exact moment you shot at it. `windshield.js` `extOrbit` and the chase-horizon solve are
    both **ungated on `v.firing`** now; `v.firing` still places the muzzle flash and tracers.
- **Missiles** — the MSL select builds a seeker lock by holding the bogey in the reticle;
  `airlock` records it server-side and **trips the target's RWR** (`⚠ RWR — MISSILE
  LOCK`); `airfire missile` launches. The shot rides as an inbound on the *target's* live
  object and resolves `MISSILE_FLIGHT_MS` later in `tickMissiles` — so the **defender's**
  state at impact decides it: flares popped mid-flight (`flares`, X key) roll
  `FLARE_DEFEAT` to drag the seeker onto the decoys, a hard `evade` break + a last-second
  piloting notch shave `MISSILE_PK`. Ammo = the airframe's hardpoints per sortie, rearmed
  free on parking (`mslAmmo`). All `MISSILE_*`/`FLARE_*` tunables live in `state.js`.
- **Swarm (the Viper)** — an airframe with `data.salvo > 1` replaces the locked single shot
  with a **no-lock ripple**: no seeker cycle, no RWR lock tone, just point the nose inside a
  wide forward cone (`SWARM_CONE`) and squeeze. `airfire swarm <targetId>` spends `salvo`
  rails at once, each riding the target as its own inbound at reduced `SWARM_PK_MULT` /
  `SWARM_DMG_MULT` — so it overwhelms flares by **numbers, not certainty** (each seeker is
  still individually defeatable). With nothing in the air the client sends
  **`airfire swarm ground`**: the standoff counterpart to the gun pass — where `strafe` must
  overfly at LOW and rakes what's under the belly, a ground swarm reaches `GROUND_SWARM_RANGE`
  tiles ahead, prefers a live AA emplacement in the cone (killing it outright if any warhead
  connects) and otherwise saturates the tile the nose points at, hitting bodies for
  `GROUND_SWARM_DMG` as **`explosive`** (a kinetic vest is far less help than vs cannon fire).
  Crimes are charged in the *target* tile, as with a strafing run.
- **What a shot LOOKS like** (client-side, `cockpit.js` + `windshield.js`). The server owns
  every outcome; the visuals are flown locally and are pure feel.
  - **Missiles in the air** — `launchShots`/`stepShots` fly each round as a real world object
    (`v.missiles` → `drawMissiles`), through the same Mode-7 camera as the buildings: motor
    flare, curving smoke trail, a dark dart on its own heading, and a terminal burst. A swarm
    ripples off one rail at a time on `MSL_STAGGER_MS` (cockpit.js:1110, 120 ms — matched to
    the server's per-seeker resolve stagger in `combat.js`),
    alternating sides. They fly **drunk** — each seeker leaves on its own heading and weaves
    through a decaying sine wander before settling late onto the target: `SWARM_PK_MULT` made
    visible. A *locked* single shot uses the same path with the wander turned nearly off.
    With no bogey the salvo goes to `groundAim` — where the boresight meets the ground.
  - **Chin gun (armed heli)** — `chinGun` puts the muzzle on the centreline **under the nose**
    (one barrel) instead of the fixed-wing pair under the wings, at `GUN_FIRE_MS_LIGHT`
    (~2× cadence), with a smaller tracer/flash. The damage half is the airframe's
    `data.gun_mult` server-side; this is the matching *read*.
  - **Audio** (`engine-audio.js`) — `missileRippleFx(n)` lights *n* staggered, detuned motors
    (a ripple, not one launch played once); `gunFx(external, light)` gains a light chin-turret
    voice: no chest-bass, an octave up, short and dry — a peashooter beside the Reaper's cannon.
  - Not built: other players don't see your missiles (contacts relay `firing` for guns only).
- **Structural shear-off in PvP** — guns *and* missiles both resolve through
  `applyAirDamage`, which rolls `shearRoll(target, amount)`: a heavy hit on an already-
  ravaged airframe can rip an **actual surface off another player's craft** — left/right
  wing, tailplane, or rudder (`💥 STRUCTURAL FAILURE — the left wing tears away`). The
  victim then flies the crippled asymmetric model (`custom_data.surfaces` →
  `flight-model.js`; see §Live sheared-surface asymmetric flight), rolling and yawing
  toward the dead side, and both cockpits render the missing piece gone.
- Ground **AA sites deliberately reuse this same PvP damage path** (`applyAirDamage`), so
  a turret hit gets the identical red-flash / hull-gauge / shear feedback a player gun hit
  does — one damage model, not two.

**Boarding under fire** (`cmdBoard`). Getting into the cockpit mid-fight is a
**Reflexes check** (`stat_reflexes` vs a difficulty that scales with the number of
things attacking you). Fail and you're beaten back into the fight; succeed and you
slam the hatch — `breakOffAttackers` drops every enemy `targetId` / NPC
`_combatTargetId` locked on you and clears your combat state (6 s disengage grace),
so **everything attacking you breaks off**. (Out of combat, boarding is free.)

**Walk-in hangars** — every airfield has an enterable **hangar interior** off its
exterior ramp tile: `look` at a field shows a clickable **`in`** ("step inside"),
`out` returns. The interior carries `flags.hangar_interior + is_interior` (engine
indoor contract; **never** `airfield_id`, so no airfield scan treats it as a flyable
field) and `flags.hangar_ramp` pointing back to the ramp; the ramp carries
`flags.hangar_interior_zone`. A single resolver **`fieldFor(player)`** (`state.js`)
returns the exterior ramp whether you stand on it or inside its hangar, so **every
service works from inside too** (hangar/repair/rebuild/tune/modify, buy/rent,
charter, contracts — all four `fieldOf` copies now import `fieldFor`) and everything
always parks/transacts against the ramp (aircraft never leave the `map_world` grid).
**Charter pilots sit at the ops desk inside** their hangar while on shift
(`syncPilots` seats them via `setPosture(...,'sitting')`, `forceStand` on any move
out); `inHangar` counts a pilot present at the ramp **or** the interior.
**Only one thing owns where a pilot stands at a time** (`charterOwnsPilot`): charter.js
places them, and freezes their behaviour graph (`_charterHeld`, honoured by the game
loop beside `_aboard`), **only while they're on shift or mid-booking**. Off the clock
and unbooked, ownership goes back to the graph, which walks them home on their own legs
rather than being teleported there. Before this, both placed them every 2.5s — and
because `moveNpcToZone` is silent while the graph's step broadcasts, the hangar heard
one side of that argument forever: *"Old Kessler leaves."* on a loop, with no arrival
between. That's also why `available()` checks the shift **explicitly** — an off-duty
pilot may now legitimately be standing in their own hangar, so presence stopped being
proof they're on the clock. Chartering
happens **entirely from inside the hangar**: you book a ride and a destination at the
desk, the pilot **taxis the machine up to the hangar door**, and `embark` (reachable
from inside, resolved to the ramp aircraft) is what rolls it. The interiors are CODEX
content (`content/zones/zone_hangar_*.json`).
Room text: `describeAirfield`/`describeHangarInterior` share a `serviceBits` builder.

**Coldwater Regional's terminal** *(as built, 2026-10-03)* is the passenger side of the same
desk. It's two facades, arrivals (925,902) and departures (925,903), over seven rooms: Arrivals
Hall, Baggage Reclaim and a utility room on `map_int_cw_arrivals`, and Check-in Hall, Security
Screening, Departure Lounge and Gate 1 on `map_int_cw_departures`, joined by an internal link
from the arrivals hall south to check-in.

**You choose your aircraft from any airport building** *(as built, 2026-10-04)*. Every room inside
one of the field's buildings carries `flags.hangar_ramp` naming the ramp: the hangars' interiors
(which also carry `hangar_interior`), and without `hangar_interior` the tower, all seven terminal
rooms and the utility rooms under them. So `fieldFor` resolves the field in all of them, and with it
the whole card floor: `hangar` opens it (in 3D, where the field has a display, on that), Launch and Maintain board you on the hangar floor, and buy
and rent serve you where you stand. Before this the floor opened only in the hangar, on the ramp and
in check-in, the lounge and the gate, and the tower and the arrivals hall answered `hangar` with
"Hangars are at the airfields." `charter` books in any of them (`charterGate` accepts any room
naming the ramp), and `embark` boards from any of them (`cmdBoard` follows `hangar_ramp` alone).
`describeTerminal` gives each room an Aircraft line with the `hangar` link, a Charter line, and,
when your booked flight is on the ramp, a link to board it. ⚠ The buy and rent desks used to walk
anyone not in the hangar interior across the apron to it (`walkIntoHangar`, "You cross the apron and
step in out of the wind"), which from the check-in hall was a walk from indoors to indoors; the gate
in `acquire` now asks for any room naming the ramp. The regress check holds every room whose
building is a hangar, tower or terminal, so a room added to one later is held too.

The ramp's `flags.arrivals_zone` sets a charter passenger down in the
Arrivals Hall (`dropZoneOf`, before `hangar_interior_zone`). The lounge's snack and drinks
machines charge through the vending plugin's `vend_price`; its coffee machine is a drinks rig.

**Ownership** (`hangars.js`). `hangar rent/store/pull` (stored = theft-
proof; an owned craft left unlocked on an open tile can be taken, see below);
`repair` (Fabrication + credits); `salvage` a wreck for scrap; `rebuild` a Carcass
(Fabrication + Chemistry + 1500c → a random flyable type).

**Customisation is owner-only** — the umbrella verb `modify` (alias `customize`)
adjusts everything on a craft you *own outright* (not a charter rental), at a field,
on the ground: the **tune curves** (mixture / pitch / boost / CG), the **tail
name**, the **livery**, and **saveable tune profiles** (`modify save/load <name>`).
`modify` with no argument prints the full customisation sheet. `tune` remains the
quick curve shortcut, now equally owner-gated (`ownedCraft`); rentals and
other people's aircraft can't be modified.

**The GLASS hangar and the card floor** (as built). The hangar panel is the depot shell's counter
([depot-shell.md](reference/depot-shell.md)): a hand of cards, one per aircraft at the field
(`vehicle-card.js`, the marina's and depot's cards). **The card seats you**: it sends
`hangaract service <id>`, which boards her with the bench docked on the cockpit. The strip under it
has **Fly** (`hangaract launch <id>`), Refuel, Store or Roll out, and Sell or Return, which are holds.
- **A field with a hangar building** (`flags.aircraft_hangar` on a facade that names the field in
  `hangar_field`, or whose `world_exit_zone` is the ramp; `hangarTileFor` in `state.js`) is drawn by
  GLASS as a taxi-in shed at aircraft scale (see [glass-notes.md](reference/glass-notes.md)).
  `hangaract service <id>` and `hangaract launch <id>` board your aircraft standing on that tile, nose
  to the door (`boardFound`'s `at`). Only her position moves; `parked_zone_id` stays the field, so every
  service still resolves. Shutting down on a hangar floor after a flight parks her at the hangar's
  field (the `land` event resolves the facade through `hangar_field`), not off-strip.
- **The heavy bay.** A Leviathan doesn't fit the regular hangar. A field can have a second one with
  `flags.heavy_hangar`, and `hangarTileFor(field, true)` sends heavy-class aircraft there.
- **The helipad on a field** *(as built, 2026-10-08)*. A rotorcraft sits on skids and can't taxi out
  of a shed, so a field can carry a paved tile with `flags.helipad` (it must also be a `runway: 'pad'`
  tile that `airfieldForRunway` gives to the field). `standTileFor` sends any `takeoff_mode: 'vtol'`
  airframe there for `hangaract service|launch` instead of the hangar floor, and the bench's `hangar`
  flag goes false so its copy and camera treat it as a pad. The cell carries `hp`, and
  `paintAirfieldTile` draws a white ring, an H upright from the lead-in, and green lamps. Coldwater
  Regional's is the stand at 927,905, at the end of the parallel taxiway.
- **Coldwater Regional's hangars have their own taxiway**, away from the tower (925,901) and the
  terminal (arrivals 925,902, departures 925,903) on the runway's west edge. It runs east off the
  parallel taxiway over 928–929 × 903–904. The Hangar is at 928,902 with its door south onto 928,903;
  the Heavy Hangar is at 930,904 at the end of the spur, door west onto 929,904, so the Leviathan
  rolls out along the taxiway. A shutdown on paving resolves through `airfieldForRunway`: a field owns
  every `flags.runway` tile within three of its field tile, plus every `flags.runway` tile joined to
  those edge to edge. So the north end of the strip (926,897), the apron at 925,899 and the lead-in to
  Kessler Street (926,907) all belong to Coldwater Regional. A new taxiway tile needs `flags.runway`
  (`pad`) and an edge shared with the paving; a tile without the flag, or one that touches only at a
  corner, reads as off-strip.
- **The taxiway network is painted** *(as built, 2026-10-04)*. Each paved tile's `flags.taxiway` is
  the sides its yellow centreline leaves by: a parallel taxiway down x=926 from the north threshold (927,897), a loop
  from the spur round the helipad to the south threshold (929,905 to 927,906), with exits onto the runway
  at 899, 901 and 903, the spur east to both hangar doors, a lead-in off the runway's south end
  (926,907) running down to Kessler Street, two stands (925,900, 928,904) and the helipad (927,905). See
  [The paved field](#the-paved-field-as-built-2026-10-04) for how it is drawn.
- **The doors are roller doors, shut by default.** One goes up as an aircraft taxis at it, stays up
  while one that came in through it is inside, goes up when an aircraft on the floor starts her engine,
  and comes down behind one rolling away down the taxiway. One put on the floor by Launch or Maintain
  stands in a shut shed until she starts up. It takes about two seconds to travel.
- **The bench on the cockpit.** (On foot, service is done on the hangar's display:
  [depot-shell.md](reference/depot-shell.md), "Service is done on the display".) With you aboard on the hangar floor, `pushHangarBay` sends
  `service: true` (`servicedCraft`) and `hangar-bay.js` docks the bench on the cockpit's glass as the
  shell's bay (`cockpitServiceHost`, element `#hb-svc`), run by the bay controller
  (maintenance-bay.js, through `cockpitBaySeat`). The jobs are the bay's eight as far as an aircraft
  has them (Repair, Service for the fuel, Performance with Tuning and Kits, Paint, Inside for the
  cabin, Load with the hopper and the cabin fit), each saying what is waiting. The cockpit's chase
  camera is the stage: each job swings it to its part (`cockpitFrame`), Inside sits you in the seat,
  and the working paint rides on her as a preview (`cockpitPreview`). Nothing is charged until Apply.
  **Taxi out ▸** folds the bench and hands the camera back. The bench goes when the cockpit closes
  (`fsim:closed`) or when she moves under power (`cockpitRolling`), since nothing on the server
  re-checks the hangar floor while you sit in her. The cockpit is loaded with `import()`, never a
  static import, so opening the hangar menu doesn't download GLASS.
- **A respray reaches the cockpit as the preview.** `flight_ctx` carries no own-ship livery, so when
  the bench closes it leaves the server's latest paint on as the preview instead of clearing it;
  `closeFlightSim` clears it when the flight ends.
- **Fly** from the card boards you straight into the seat on the hangar floor, door down.
- **A field without one** does the same where she is parked, so its pad is the 3D area: the helipads,
  the Echelon's deck and the Solenne's roof. Only Coldwater Regional has a hangar building so far. A pilot without a licence
  can't take the seat, so for them the card opens the bench in the pane, with its own 3D stage.
- Refuelling is on the card's strip. Stores reload free whenever she parks (`parkAt`), so there is
  nothing to buy.

**Liveries** (as built). A livery set is a whole look for one class: exterior paint, cabin
trim and nameplate together. Devs author them as `content/liveries/aircraft_<class>_<id>.json`
(schema in `client/shared/livery-schema.js`), and `npm run liveries:bake` bakes them into
`client/shared/liveries.js`; `node scripts/shapes/liveries.mjs` fails on a stale bake, a value the
paint shop doesn't know, or a class with no default. Read them through `client/shared/livery-sets.js`.
- **Every class has a `default` set**, and an unpainted aircraft wears it (`normalizeLivery(cd, model)`).
  A stored livery in the old stock grey reads as unpainted, matching `liveryPalette`'s rule.
- **The Viper keys on `viper`, not `heli`.** It shares the Dragonfly's class but not its paint, so
  sets key on `aircraftLiveryModel(class, hardpoints)` in `livery-sets.js`. It reads the TYPE's
  hardpoints, so a Dragonfly with a pylon kit keeps Dragonfly paint. Pass that model, not the class,
  to `normalizeLivery`, `classDefault` and `liveriesFor`.
- **Every aircraft mesh is painted** (2026-10-08). Each `mesh_*.json` but the wreck has at least four
  paint slots placed on chosen parts (belly, cheat line, tail, glare panel), and each default set is
  the `factory` pattern that shows them. `scripts/shapes/liveries.mjs` fails a mesh with fewer
  slots or a default that isn't `factory`. A slot marked base or trim takes a player's colours, so
  a respray keeps the layout: the Viper's hand-placed khaki blotches stay blotches in Racing Red.
- **A set can paint by part.** `exterior.parts` in a livery file is the same slot-to-colour map the Paint
  page saves, for the slots base and trim don't reach. That's how a set repaints a 2076 body: its
  `variant` is already spent on naming the body, so it can't also name a mesh scheme. The liveries gate
  fails a slot the body doesn't have. The colours ride on the contact too (`contactPaint`), only when
  there are some, so other pilots see them.
- **Nero is Corvane's house livery**: black (`#121214`), violet (`#a896ff`) and violet running lights, on
  the Merlin (a mesh scheme) and on the Swift, Viper 2076, Reaper 2076 and Shrike 2076 (by part). The id is
  `nero` on every one. The old stock bodies don't have it: they're retired, and a craft stored as stock
  draws the 2076.
- **Nothing chosen renders as the default, not grey.** `liveryPalette(lv, cls, armed)` fills an
  empty livery from the model's default set, so a shop lot or a card with no livery still shows the
  factory paint.
- **`model: "any"`** sets (the old one-click presets) are offered on every class. A set with an
  `unlock` flag is offered only to a player who has that `player_flags` key set.
- **Players save their own** with `scheme <tail> save <name>`, into `custom_data.livery.schemes`,
  private to that aircraft. A saved set holds the whole look, factory scheme and plate included.
- **Applying any set is a respray** and costs `paintCost(class)`: `scheme <tail> load <name>` takes a
  saved set by name or a livery by id or name. Putting on what she already wears is free. The
  hangar's Paint tab opens on **Schemes**; clicking a card previews it on the model, and Apply charges.
  A factory trim (`TRIMS`) that a set wears gets no card of its own, so each edition shows once.
- **The booth has an Exterior | Interior switch.** Interior paints her real cockpit through
  `paintWindshield` with the work copy's cabin trim, nameplate and cabin colour, so a set can be
  judged from the seat before it's paid for. It needs GLASS 2 with 3-D interiors on, and says so
  otherwise.
- **The cabin colour repaints the cockpit walls.** `cabinRetint` in `client/shared/interior-shell.js`
  lists each class's wall tones (`CABIN_WALLS`) and maps them onto `livery.cabin`, keeping each
  tone's brightness against the main one. The class default's own cabin colour means "as authored".
  The Drake has no entry: its cabin trim is its cabin.

**The tuning model (one source of truth).** `state.computeStats(type, tune, cargo,
kits)` is the single function that bends a template's base numbers by the four
continuous knobs, the cabin load, and any fitted kits — and **both** the flight
systems (`effStats` → tick loop, hazards, HUD) **and** the bench graphs
(`perfAxes`) read it, so the dyno can never disagree with how she flies. Signs are
internally coherent: **lean** (+mixture) saves fuel but runs hot and sheds a little
power; **coarse pitch** and **boost** buy cruise speed (boost also drinks fuel,
heats, and twitches the handling);
**tail-heavy CG** trades stability for agility. Each knob is a signed float; how far
it turns (its "reasonable range") is `tuneRange(fabSkill, kits)` — a base band
widened smoothly by Fabrication and by range-widening kits, hard-capped at
`TUNE_DIAL_MAX`. The dials clamp to that range server-side; `tuneset <id> <mixture>
<pitch> <boost> <cg>` commits all four floats from the panel at once.

**Upgrade kits** (`state.KITS`, an authored in-code catalogue — a mechanic, not DB
content) are bought and fitted per-craft via
`installkit <id> <kitId>`, stored on `custom_data.kits`. Two ship today: the
**Precision Tuning Kit** (`rangeBonus` — widens every dial) and the **Intercooler &
Oil Cooler** (`coolMult` — halves the heat cost of lean/boost). New kits are one
entry in the map (`rangeBonus` to widen the dials, or a coefficient read in
`computeStats` to bend the physics). The bench shows what a kit would do before it is bought:
`kitAxes` sends, per kit she hasn't got, the figures with it fitted against her as she stands
(speed, economy, range and cooling at her tune, how far the dials turn, and the heat with the
mixture and the boost at the end of the dials), as the card's `kitStats`.

### Parts & slots — the discrete layer *(as built)*

**Parts set the envelope; the knobs dial within it.** That sentence is the whole
reason both layers exist: a knob can't buy you a bigger tank, and a tank can't fly
the aeroplane for you. A part lives in a **slot** (`state.PART_SLOTS`) and the slot
is the point — an airframe has one powerplant, one avionics tray, one tank, one
structural set and (maybe) one pylon set, so fitting a better one means **pulling the
old one**. Stored on `custom_data.parts` as `{ slot: partId }`; `state.PARTS` is the
authored catalogue, same shape of decision as `KITS` (a mechanic, not DB content).

**A part is an ordinary inventory item while it is out of the aircraft.** Each entry
carries an `item` id with a real row under `content/items/`, and that is what buys
three things for nothing: a part can be **traded**, a part can be **stripped off a
wreck**, and a part you pulled is a thing in your hands rather than a number in a
menu. Nothing in `hangars.js` re-implements inventory — fitting deletes the row,
pulling inserts one. `salvage` on a wreck now rolls a **tier-1** part 45% of the time
on a successful strip, which is the only free source: the exotic hardware is bought.

**Slots are DERIVED from the type row, never authored twice.** Four are universal.
The fifth — `pylon` — exists only where `hardpoints >= 1` (already armed) or
`max_takeoff_weight >= PYLON_MIN_TOW` (big enough to take the loads), which is what
stops a two-stroke ultralight becoming a gunship by shopping. A fitted pylon set is
read through **`effHardpoints`/`effStats(live).hardpoints`**, which every armed path
now uses instead of `type.hardpoints`, so a retrofitted craft arms through exactly
the code a factory-armed one does. Legality stays contextual — the airspace decides,
owning the mounts is not itself a crime.

⚠ **Envelope effects go in `computeStats`, never in a caller.** Parts multiply the
same base numbers the knobs bend (`cruiseMult`/`burnMult`/`fuelCapMult`/`towMult`/
`heatMult`), so the tick loop, the HUD, the refuel price and the bench graph all
inherit them from the one function. Two derived numbers are new: `soak` (ballistic
armour) and `hardpoints`. **`soak` is applied in `applyAirDamage` only** — the one
funnel guns, missiles and ground AA already share — and deliberately *not* to
weather, acid or bird strikes: plate stops rounds, not chemistry. Stacked soak is
`1 − Π(1 − soak)`, so it can never reach 1.

**Installed hardware is payload.** Every part carries a `kg` that counts against
max takeoff weight exactly as cargo does, which is what stops "fit everything" being
the answer to every airframe. Some parts widen only the knob they are about (a hot
section buys `boost` travel, a spar set buys `cg` travel), which is why `tuneRange`
takes an optional knob id — the bench asks per-knob, and the hard `TUNE_DIAL_MAX`
cap still wins.

**No new verbs, on purpose.** `install`/`uninstall` belong to the doors and augments
plugins and `parts` belongs to trucking — and a plugin verb silently beats both the
engine builtin and the other plugin depending on load order. So the whole layer is
sub-verbs on the customisation sheet that already existed: **`modify parts`** (the
bench), **`modify buy <part>`** (into your hands, not into the aircraft),
**`modify fit <part>`**, **`modify pull <slot>`**. Buying and fitting are two acts,
the same split the card packs make. A failed **fit** costs you the afternoon and
never the part (the bench is where you learn); a failed **pull** *is* where a part
can die, because getting something out that is bolted in and safetied is the job a
slipped spanner ruins — which is what makes a swap a decision.

**The maintenance bench (client).** The hangar-bay's TUNING tab is a live tuning
rig, not a stack of cycle buttons: four **rotary drag knobs** (mixture / pitch /
boost / CG) feed a **performance graph** — the bench stage becomes a five-axis
**radar** (SPEED · ECON · RANGE · COOL · AGILITY) that morphs against a stock ghost
as you turn a knob, with a row of **delta bars** underneath reading the ± vs stock.
The axis math is mirrored client-side (`hangar-bay.js computeAxesClient`, kept in
sync with `state.perfAxes`) so the graph responds instantly to a drag; **Apply**
commits via `tuneset` and the server re-pushes the authoritative numbers (any drift
self-corrects). The **UPGRADE KITS** shop is folded into the same tab.

**Acquisition** (`acquisition.js`). `buy <type>` purchases at a dealer field (`buy`
routes back to commerce for ordinary shopping).

**NPC-pilot charters** (`charter.js`). `charter` is a *ride*, not a self-flown
rental: an on-duty **charter-pilot NPC** (`charter_pilot` personality + flags) flies
you as a passenger. Four are seeded — Ratchet Doyle (`shift_start` 0), Magpie Soto
(8) and Old Kessler (16) all at **Coldwater Regional**, plus Wren Halloran (0) at the
**Echelon** pad. Each works a fixed **8-hour shift** (`withinShift`, `SHIFT_HOURS`).
Pilots **physically clock in and out** (`syncPilots` moves the NPC): a
pilot is **at work** when they're **in their hangar** or **out on a flight** —
`available()` = in-hangar + free. On shift they stand at the desk; off shift they
go **home** (desk closed, "back at 08:00"); out on a run they're gone until they
**return**. A flight that **overruns the shift** keeps them at work (flying) until
they land — then the next sync sends them **home, off the clock**. A pilot already
out means you **wait for their return**.

**The booking flow is a visual dialog, not typed arguments.** `charter` (alias
`charterinfo`) pushes **`charter_open`** with the field's fare quotes and destination
tiles; the dialog sends **`charterbook <destZoneId> [any]`**. `any` (forced at a
VTOL-only field) is the **Dragonfly** land-anywhere run to any `map_world` tile at ~2×
fare; otherwise it's the **Mule** to another airfield (`resolveDest` rejects
non-airfield destinations). Fare = `charterFare` — `90 + 6 × Chebyshev-tiles`,
doubled for the anywhere run, rounded to 5c.

**The fare is charged at booking** (`cmdCharterBook`, charter.js:317), not at embark.
`charterbook` generates the aircraft at the ramp (narratively taxied up to the hangar
door), pilot aboard, bound for your destination, in the **`boarding`** phase.
`embark` then just goes: it seats you and moves the charter to **`departing`** — the
pilot taxis out on the ground for `TAXI_MS`, then the tick **rotates** her
(→ `enroute`) and flies the leg. A charter aircraft is
**locked without its pilot**: `embark` is refused unless the assigned pilot is aboard
(`charterParkedAt` / `embarkCharter`, gated in `index.cmdBoard`). If nobody embarks
within **`HELD_EXPIRY_MS` (30 min)** the pilot gives up, the craft despawns and the
fare is refunded; orphaned charter rows are swept on plugin load.
A booked charter is **reserved to the player who chartered it** (`ch.chartererId`):
a second player can't `embark` it (they fall through to normal boarding, the charter
invisible to them). Cancelling before you embark **refunds in full** — type
**`cancel`** or simply **leave the airfield** (the tick sees the charterer is no
longer at the field via `fieldFor` and scrubs it). Once you've embarked she's
committed — rolling. The pilot does everything (a server-driven autoflight tick —
the main physics tick skips `live.charter` craft); you have **no controls**. The pilot
**rides along as a real aircraft occupant** — `boardPilot` puts the NPC in
`live.occupants` and pulls them out of the world at departure (so bystanders see
them leave with the plane; the engine `npc._aboard` guard in `gameLoop` freezes
their AI), and `disembarkPilot` sets them back down at the home field on the return. On arrival
they set you down and tell you to `disembark`; if you don't within **20 s**
(`AUTO_DISEMBARK_MS`) they put you out automatically, then the craft despawns and the
pilot frees up. **Admin:** `.testfly <type>`
spawns any aircraft free at a field and boards you as pilot for normal flight.
**Dev-panel:** a **Flight** panel (`GET /flight/debug`) shows each pilot's
work-status (on duty / off shift / flying → where) and a live flight-request log.

**The glass cockpit** (`cockpit.js` + `engine-audio.js`). The area pane is a
brushed-metal/glass instrument panel animated every frame by a local rAF loop that
*eases* toward each server push (the compass spins to a bearing, the horizon banks
into turns, needles glide): the PFD/MFD/gauge cluster above, plus a heading-up
**RADAR** (sweep, range rings, land/field/no-fly blips, and the **fuel-guide arrow**
to the nearest field shown below 30% fuel) and the **real minimap**
(`getMinimapData`, danger-coloured). **Engine audio:** a live throttle-tracking drone
+ slipstream + airframe creaks/gear/gust.

**Per-aircraft adaptive layout.** The panel composes itself from each craft's
capabilities + size (`mountHud`): the engine cluster shows one gauge per engine; a
**weapons** panel appears only on hardpoint craft; a **cargo / W&B** load panel only
on craft with a hold; a **VTOL vertical tape + HOVER lamp** only on rotorcraft; the
radar scales up for gunships/heavies and down for ultralights. Each class carries a
**theme** (accent + chrome): gunship military-red, heavy industrial-amber, heli
rotor-green, ultralight minimal, prop analog-blue, and the **Carcass wreck runs a
degraded panel** (flicker, desaturation, "AVIONICS DEGRADED"). So a Mayfly is a
sparse two-gauge panel and a Leviathan is a dense four-engine freighter console.

## Engine noise → the ground (`overflyNoise`)

Each airborne tick, a craft radiates engine noise to the surface. Loudness =
`type.noise` + engine count + size, boosted by throttle and **cut by altitude**
(high band = inaudible, cruise = muffled, low = loud). That becomes a **reach
radius** over the tile grid: the cell directly below hears an **identified pass**
naming the type + heading (per-class flavour — an ultralight *buzzes*, a heli
*clatters*, a Leviathan *thunders*, a Reaper *screams past*), and nearby cells hear
a fainter **directional** rumble that thins with distance. On a loud low pass,
**ground threats react** — hostiles look up and aggressive enemies throw up
small-arms fire (light hull damage); AA sites engage via `combat.js`. Per-class
timbre also drives the pilot's own audio (idle/power/spool) in `engine-audio.js`.
Fly high, fast, and you're quiet; low and slow over a hostile tile and everyone
below knows exactly what you are and where you're headed.

## The flight panel *(2026-09-21)*

Before this the forward view had a **cowl** and nothing else — a dark shape along the bottom with two
ribs on it — and every number you fly by floated on the glass as a HUD glyph with nothing behind it.
The truck had a dash and the plane was a windscreen with subtitles.

### What it is, and what it deliberately is not

⚠ **The panel is flat and the coaming wraps, which is not a compromise between the two.** A cab's
dash genuinely wraps round the driver and a light aircraft's panel genuinely does not — it is a flat
board bolted across the cockpit, which is why every instrument in one is square to every other. What
curves is the glareshield, and that is the part next to the glass where a curve reads. The wrap kit
stays switched off for the face on purpose and the character comes from density instead.

⚠ **And it does not take the glass.** FS98 panels occupy 55–60% of the frame and copying that number
would cost the one thing the view is for. The panel grows into the space the cowl already had (0.17)
rather than into the windscreen. `PANEL_DEPTH` is the whole interior including the footwell, it sits
at **0.48**, and **every layout term is derived from it** — so it is the one knob to move if the view
ever feels tight.

⚠ **The depth is solved backwards from the gauges.** Two rows of instruments need about 4.3 radii
between the coaming and the switch row; at 0.34 that left 79 px — **a gauge radius of seventeen
pixels**, a six-pack the size of the words under it. The coaming and the switch strip were taking a
quarter of the board before an instrument was placed, and the strip is now taken off *before* the
gauges are sized, so a switch can never be the thing that runs out of room.

⚠ **And nothing on the HUD was removed.** The panel adds instruments, so nothing a pilot flies by can
be lost by a panel being wrong about it. Retiring a HUD element is a later decision, one at a time.

### The instruments

The standard six-pack in the standard T, because a pilot's eye goes to the middle of the top row for
attitude and reads outward — an arrangement that looks tidier is one somebody has to learn. Four of
the six are new drawers: a real gyro horizon with a pitch ladder and a bank scale fixed to the
**case**; a **three-pointer** altimeter, because a single needle on a 0–3000 scale is a fuel gauge
with the wrong label; a rotating compass card; a turn coordinator with an inclinometer.

⚠ **The card moves and the aeroplane does not**, on both the AI and the DG — draw either the other
way round and you have an instrument that reads backwards to every pilot who has seen one, while
looking perfectly plausible in a still.

⚠ **The VSI is centre-zero and a fraction is not.** `drawCabDial` runs 0..1 bottom-left round to
bottom-right, so a climb rate has to be mapped with its zero in the **middle** or level flight parks
the needle on the bottom stop.

⚠ **The six-pack is dead centre, because the HUD is.** It sat on the pilot's eye line at 0.355W,
which is where a left-hand seat's instruments really are — and it fought the HUD, whose tape and
boxes are centred on the canvas. Two centres a seventh of the frame apart do not read as a cockpit
offset from the middle, they read as a panel that has slipped. ⚠ **Centring emptied the left third**,
which is worse than off-centre — it reads as a panel nobody finished — so the engine cluster and a
V-speeds placard fill it.

### It reads the sim, and only what the sim has

⚠ **The panel shipped reading a dozen fields that were never on the payload**, so it fell back to the
authored value for every one: the engine cluster, the annunciators, the gear lever, the flap gate and
the pedals were parked at constants and looked exactly as if they were working. A gauge that cannot
be wrong is not an instrument.

⚠ **And only what the sim actually has is sent.** There is no manifold pressure, no oil pressure, no
ammeter, no prop governor, no mixture and no airframe ice in this flight model:

- **Engine cluster 6 → 4** (RPM / TEMP / FUEL / HULL). A cluster is where a pilot scans for something
  being *wrong*, so a needle that cannot move is worse than an empty hole.
- **Annunciators lost ICE and VOLT** — lamps dark for ever are indistinguishable from lamps dark
  because everything is fine, which is exactly the information a warning panel carries.
- **Switches 6 → 4** (BAT / ALT / LAND / PANEL). A switch is the one control where "it cannot move"
  becomes obvious the moment somebody reaches for it.
- **Only the throttle moves.** Prop and mixture stay drawn but set — the radio stack's own rule:
  equipment may be present without pretending to read anything. What it may not do is animate a value
  nothing computes.

Gear retracts on the Reaper, Leviathan, Drake and Viper (`gearRetracts` in `plugins/flight/state.js`; the Viper by `data.retract_gear`, since it shares `heli` with the skidded Dragonfly). The Mule's is fixed. A role `gear` face stows with the legs, so a pitot or grab handle is role `strut`.

Each retracting mesh carries its own motion on the `gear` channel (`anim` with `ch: 'gear'`; 1 is down, 0 is up): the Reaper's mains swing aft into their pods and the nose leg into the belly, the Leviathan's bogies ride up into the sponsons and her nose legs swing aft, the Viper's mains swing forward and up into the belly and the tailwheel folds along the boom, the Viper 2076's mains fold aft into its sponsons, and the Drake's feet fold into their bay. A leg with its own motion stays solid while it moves (`ridesGear` in `client/shared/vehicle-mesh.js`). A leg without one gets the renderer's fallback, which squashes it inward and fades it out, so a new retracting craft needs its legs authored. The Reaper 2076 has none yet and still takes the fallback. `modelLowestH` measures a moving leg where the draw puts it, so a craft that raises her gear on the ground settles onto her belly as the legs fold. ⚠ A positive angle about +g swings a leg aft.

⚠ **A fixed-gear aeroplane gets no gear lever**, and the flap gate takes the whole block. A handle for
a leg that cannot retract is a control with nothing behind it.

### The controls are the right kind of thing

⚠ **A toggle is right for the electrics and wrong for everything else.** Gear is a shaft in a slot
with a **wheel** on it and flaps is a paddle in a **gate** — the knob shapes are not decoration, they
are so a hand finds the right one without the eyes leaving the windscreen. Flaps are *selected to a
position*, so a continuous slider would say something false about the aeroplane. The engine controls
are push-pull knobs, black / blue / red, a colour code fixed by regulation rather than taste.

⚠ **Gear was the worst of it and not for the obvious reason:** it was an annunciator **lamp** — the
thing that tells you the gear is down, not the thing that puts it there. Both exist now, which is
also how you can be shown the two disagreeing.

⚠ **The pedals needed their own band.** Everything else is bolted to a board in front of you; pedals
are on the floor *under* it. The footwell comes out of the interior's depth rather than out of the
glass, and the pedals **move differentially** on one bar — a pair that merely both tilted would be
two plates on a floor.

### Solids, and the click

⚠ **The switch mesh leans; the context does not.** Tilting the context tilts the shading with it, so
a switch thrown one way would be lit from a different direction to its neighbour thrown the other.
⚠ **The regulated colour is the albedo**, not a stop in a ramp — a solid shades its own colour toward
black at the terminator, which is what a red knob does. ⚠ **Sphere poles are triangles**; a uniform
quad grid gives quads with two coincident corners, which stroke as a starburst.

And the panel takes a click: ⚠ **capture phase, swallowing only a hit**, because the windshield
element already carries the camera drag. ⚠ **The master routes to the start button's own click**
rather than reimplementing it — starting an engine is a spool, a nose visor, a throttle reset, a
server event and a lights resync, five things that button already owns. ⚠ **The flap gate is two
halves, not a toggle**: four positions against one bit of click, so the half you press is the
direction, which is how the real one is used.

**Not yet done:** no tap has been clicked in the real client (the shot harness renders the windshield
directly and never mounts the cockpit chrome), there is no trustworthy frame cost for the solids, and
`ultralight` and `heli` get a scaled-down prop board rather than their own.

## The free look from the seat *(2026-09-21)*

Middle mouse, held, leans the pilot's head; released, it springs back. The same mechanism the truck
cab uses and written up in full there — see **The cab has depth** in
[systems-trucking.md](systems-trucking.md). Behind the aircraft the middle drag still orbits it;
inside there is nothing to orbit, so the button was free.

Two things specific to this side:

⚠ **The panel inherits the parallax with nothing wired for it.** `makeCam` reads `lookLean` directly
and the interior shift is applied around the dash-layer call, which serves the cab and the flight
panel alike — so the cockpit only had to send the field. The HUD does not move, and should not: it
is screen furniture rather than something in the cockpit.

⚠ **A middle press is still a press, and the panel's hit test did not ask which button.** Beginning a
lean with the cursor over a switch threw it — starting near the ignition shut the engine down. It
tests `e.button === 0` now. A hit test that does not ask which button will be fired by every other
thing ever bound to the same element.

## Starting the engine from the seat *(2026-10-04)*

The seat opens with the 2-D instrument rows folded (`fsim-noglass`), and the ⏻ button is in them. So
the 3-D cockpit is the only control in front of you, and a cockpit with no working engine master in
it can't be started. The Mule was one: the Otter's start switches are overhead behind your head, and
its BAT switch sent `ck:battery`, an id `DK_ACT` in cockpit.js had no entry for.

- **`I` is the ignition on every aircraft.** It calls the same master as ⏻. The Drake's night vision
  is on `N` alone now; `N` was missing from the key allowlist, so the button's "(N)" never worked.
- **Every kit cockpit's engine master is `ck:master`.** That's the id `DK_ACT` maps to the start
  button. A control with an id `DK_ACT` doesn't list draws a hand cursor and a halo and does nothing.
- **A refused click says why.** Shutting down in the air and switching a lamp with no power used to
  return silently, which from a switch in the room reads as a broken switch. Both answer with a toast now.
- **The Mule has an ENGINE START panel** left of the clock: a key (OFF / ON / START), START and RUN
  lamps, and PANEL and LAND switches. Those are the only two light circuits the sim has, so the old
  seven-switch row, five of them dead, is gone. The key is held at START for `ENGINE_START_MS` after
  the master goes on (payload `starting`); ⚠ not off `rpm`, which is the spooled throttle and reads 0
  at idle.

`scripts/shapes/cockpit-mule.mjs` holds it: the key must be within 30° of straight ahead with nothing
between it and the eye at any stick position, and every Mule click control needs a `DK_ACT` action
and a `DK_TIP` tooltip.

## Verb-collision routers

Flight wins several verbs by manifest `after`
(`["gametable","generator","commerce","broadcast","interactions","quests"]`) and
delegates by context: `board`/`look`→gametable (poker), `refuel`→generator,
`buy`/`sell`→commerce, `eject`/`tune`→broadcast, `examine`→interactions, and `repair`
falls through to the engine gear-repair builtin off-context.

## Fixed-wing parameter rows

The parametric fixed-wing rows live in `content/vehicle_models/fw_*.json` and reach `aircraft3d.js` through `npm run vehicles:bake` as `FW_ROWS`. An authored row is the resolved set, not a patch over `FW_DEFAULT`; `FW_DEFAULT` is only the starting point for a new class and the fallback for a class with no row. The Mayfly (`ultralight`) and the Grasshopper have no rows: they're hand-authored (`buildCessna`, `buildCub`), and `wingtipStation`, `drawNoseArt`, `groundPitchFor` and `aircraftFaces` read their station tables and wing constants instead.

What each row is modelled on, and the choices that set its numbers:

- **Mule** (DHC-6 Twin Otter): a deep flat-sided box held near-constant (`bodyTube` 0.62), the wing flat on the cabin roof, long nacelles slung along the wing (`nacHalf`). The nose drops its roof hard (`noseVTaper`) while staying wide, and the centreline eases down (`noseZ` -0.05) to a low point, so it reads as a wedge. The flight deck is glazed hull facets (`glaze`): the windscreen bay glazes the whole upper half, split only by the centre post; the side bays glaze k0/k5 so the roof stays solid.
- **Reaper** (A-10): straight wing, twin fins at the tailplane tips, two fat turbofans high on stub pylons off the rear fuselage. The canopy is a single-seat bubble (`arc` 5, `segs` 8) with the 'reaper' canopy art.
- **Leviathan** (An-124): a deep near-circular tube (24 sides, so the flight deck can be a narrow strip; glazing works in whole facets), swept high wing with anhedral, four podded turbofans, centipede gear, no lift struts. The nose sheds height (`noseVTaper`) to a round radome (`noseVFloor` 0.60 over a `noseCowl` that compounds with it; too low and the radome is a letterbox). `noseBlunt` 2.2 rounds the snout continuously; a high exponent ends it in a flat disc. `noseDroopK` < 1 spends the droop on the visor so the flight deck stays level. Extra stations: 1.11/1.02 sample the radome (1.13 would evict the 1.15 tip, since an `extraF` within 0.03 evicts a default station), and -0.18/-0.55/-0.95 let the tailcone upsweep curve. The windscreen is k3..k8 of the 24-gon (crown at 6), one bay long (`wsF` 0.74), with side glass k3/k8 to 0.62. The hump peaks at f 0.70 and fades before the wing root at 0.34. The visor is cut aft of the glass, so the flight deck rides the nose, which is what `cockpitTilt` in the first-person view assumes. `maxAng` is 1.20 (about 69 degrees): at 90 the lower lip swings a third of the airframe ahead of the hinge. The nose leg sits mid-way along the nose section (`noseGearAt`) so it's carried by the nose.
- **Locust** (Air Tractor / Ag Cat): a broad constant-chord square wing, slab-sided fuselage, a fat round cowl (`noseCowl` 0.34) with a big spinner (0.9), cockpit set high and back behind the hopper hump (peak f 0.70, fading by 0.46, clear of the canopy base), spatted taildragger gear, and the spray rig. Extra rings through the cowl, hopper and windscreen step give the hump something to curve over.
- **Shrike** (Ju 87, futurised): the inverted gull wing (`gull`) so the legs stay short while a big prop clears the ground; trousers from the ag taildragger gear (`gearAg`) rather than a second copy; a long tandem glasshouse (f 0.58 to -0.14); a tapered snout with a deep chin intake; braced tailplane; dive brakes at the knee; square tips. The bomb rack is authored in the row because it's a shape; the load she carries is `data.bombs` on the type.

## Stall on angle of attack

The fixed-wing stall triggers on angle of attack, never on airspeed. `s.aoa` is the single state variable: it feeds lift, drag, the stall, the buffet and the g-meter. The stall speed falls out of the model, so a wing at 2g reaches `aoaCrit` at about 1.41 times Vs on its own, and an accelerated stall (a hard pull at a healthy speed) works. A stall must arm for `STALL_ARM` seconds above `aoaCrit` before it commits, and the flow reattaches only once AoA drops `REATTACH` degrees below it (hysteresis). A developed stall collapses lift by up to `CL_COLLAPSE` over `POST_STALL_BAND` degrees; that lift loss, not a scripted vertical-speed clamp, is what makes a stalled aircraft fall.

## Induced drag and best glide

Every fixed-wing type carries induced drag `CDi = kInd·CL²`, so a hard turn bleeds speed and the power curve has a back side. `kInd` is derived: `ldMax` (the best glide ratio) plus `dragP` fix the speed where parasitic equals induced drag, which is best glide. In sim units the glide ratio is `mass·G_KT / drag`, and at best glide drag is `2·dragP·V²`, giving `V_bg² = mass·G_KT / (2·dragP·ldMax)`. `bestGlide` (the cockpit's blue yoke light) is published from this. `aoaGlide` is the AoA that holds weight at best glide; the power-off nose drop restores toward it, so each type's hands-off glide settles at its own best-glide speed. Each type's `dragP` was re-solved to hold its level top speed with the induced term in.

## The Shrike's automatic dive

A dive-bomb attack is two manoeuvres either side of one button press: push over to near vertical and hold it while the ground fills the windscreen, then pull out hard enough to matter without shedding the wings. Flying both by hand on a keyboard made the Shrike no fun, so the dive computer (B, or the DIVE button) flies them, as the Ju 87's automatic pull-out did.

It's one control with two phases. It pushes over to 68 degrees and holds; the server's confirmation that a bomb left the rack (`flightBurst`) switches it to the pull-out, so a refused release keeps you diving. The pull-out eases off as the nose comes up, so it doesn't sit on the g limit, and lets go once she's climbing. It writes only the elevator input, after the yoke spring and before the flight model, so the model, the g limit, the stall and the chase-view control surfaces see one ordinary input.

The pilot always wins: dragging the yoke pad or deflecting the mouse stick disengages it. Arming the mouse stick alone doesn't, because arming is a mode switch and a deflection is the pilot taking control back.

## Cockpit makers and stick rules

Every aircraft's stick or yoke is dead ahead of the pilot, and a stick's grip goes forward as the mouse goes up: `stickY` positive is a pull, and shell `+y` is forward, so pulling moves the grip to `-y`. Pulling still climbs. The 2076 cockpits share four makers in [interior-brands.js](../client/shared/interior-brands.js): Corvane Aerospace (Viper, Reaper, Shrike), Harcourt Airframes (Mule, Leviathan), Lumen Light Aircraft (Mayfly, Dragonfly, Grasshopper) and Ostler Works (Locust, Carcass). The hover cars add three: Castellan Coachbuilders (Regent), Brakk Motor Works (Wolverine) and Vex Motors (Hornet), beside Corvane's Merlin ([hover-cars.md](proposals/hover-cars.md)). A maker sets cabin colours, the light-line colour and surface finish. Red, amber and green stay warning colours, so a maker's line colour must never be one of them.

### The Stacked Deck *(as built, 2026-11-17)*

Free public VTOL parking at 913,908 on Marrow Street (`af_stackeddeck`, building type `vtol_park`, model
`stackeddeck.json`, black and cyan). Land on the roof pad (`zone_sdeck_pad`) and you're on foot beside
her, as on every open pad ([solenne-roof.md](proposals/solenne-roof.md)). H climbs back in, and the display's Park below key is `garage park`. The server sends
`carousel_ride` and the client plays the ride (`panels/carousel-ride.js`: the roof opens, the pad goes down, the drum turns, the craft goes into its
slot) for exactly `ms`; when it ends the server moves you into the carousel room (`zone_sdeck_l2`, the terminals'
`bay_zone`) and raises the `sdeck` vehicle stand there, so in ROOM the cradle draws your aircraft in beside you. You get an
`item_skypark_ticket` naming craft, slot and level. The stand is the bay's Board key: `garage pull` at your slot plays the ride up
and leaves you on foot beside her on the pad. At the lobby pay station, or from the roof's display (Bring her up), `garage pull`
just sends the craft up. `callup` won't bring up one that's in a slot, because the slot has to be given back: it names `garage pull`. A lost ticket costs nothing while
parking is free.

It's the sky garage's code with `flags.public` on the terminals (`publicGarage` in hangars.js): a rent-0 `hangars` row per
player, the slot on `custom_data.garage_slot`, three a level from `flags.levels`. The slots are inside the drum, not rooms:
since 2026-11-23 each car park is four rooms, the lobby, the core lift, the carousel and the roof pad
(scripts/content/carpark-carousel.mjs), and the terminals' `flags.bay_zone` names the carousel. (`flags.slot_prefix` + slot,
a room per slot, still works for a garage that has them.) Terminals name their field in `flags.field_zone`, because
`fieldFor` only knows the ramp and the pad. The carousel is `flags.sdeck_bay` with its own `field_zone`: one cradle, which
runs your craft out when you come in unless somebody still in the room has theirs out (one query). `ultralight`, `heli` and every hover car and hover bike fit
(`fitsGarage` in hangars.js, which the Solenne's garage uses too). From
outside, the roof opens and the craft goes down through it while the ride plays, as on every pad that stores aircraft
([pad-lifts.md](proposals/pad-lifts.md)).
