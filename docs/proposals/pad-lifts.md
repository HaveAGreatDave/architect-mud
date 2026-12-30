# Pads that are also lifts

**Status: as built (2026-12-28).** On every helipad that stores aircraft underneath, the roof opens under the aircraft, a platform takes her down into the building and the roof closes over her. Bringing her back is the same move run backwards. You see it standing on the pad, from the street, from the air and in the Stacked Deck's ride.

Before this the pad's marking turned black for a while and the aircraft vanished or appeared.

## The move

It takes 14 seconds either way (`PAD_LIFT.MS`), and the server and every view read the same clock, [pad-lift.js](../../client/shared/pad-lift.js).

| Share of the move | Going down |
|---|---|
| 0 to 4% | glass panels rise round the opening |
| 4 to 14% | the deck parts down its middle and the two halves slide away under the roof; the platform's two posts hold her up between them |
| 16 to 82% | the platform goes down a lit shaft, turning |
| 83 to 95% | the halves close over her |
| 96 to 100% | the glass drops |

`liftPhase(t)` says where everything is, with 0 below and 1 on the deck, and `liftAt(dir, u)` runs it either way. The deck's halves only move while the platform is at one end of the shaft, so they never pass through an aircraft. The paint is on the halves and goes with them.

## Which pads

| Pad | Room | Opening's radius |
|---|---|---|
| The Solenne | `zone_solenne_helipad` | 3.1 m |
| The Carriage House, Strike Price, Higher Purchase | `zone_dealer_*_pad` | 2.8 m |
| Marrow Street Parking (the Stacked Deck) | `zone_sdeck_pad` | 3.1 m |
| Airport Parking Plaza | `zone_apark_pad` | 2.9 m |

A pad with a stand (`flags.room.stand`) opens as wide as the stand needs (`padRadius`). Every pad in the table has one; the two car parks have had theirs since 2026-12-29, and opened across the whole painted deck before that. A pad with no stand still does. Nothing lists the pads in the client: the server finds them (`openPads` in plugins/flight/state.js) and says where each one is. The floor lifts inside the Outskirts and Threshold hangars use the same shape and clock, without the paint or the glass.

## How it's drawn

- **The message.** `padLiftAll` in plugins/flight/hangars.js sends everybody `pad_lift`: the pad's tile, its middle (`px`, `py`), the radius, which way she faces, the aircraft and the lettering's colour. `garage`, `callup` and the car parks' ride all go through it.
- **On the pad** the room's own stand draws it ([room-hoist.js](../../client/game/js/panels/room-hoist.js)). If you're standing on the pad as it starts, you're walked back off it, and the opening is solid until the roof has shut.
- **From anywhere else** [glass/pad-lifts.js](../../client/game/js/panels/glass/pad-lifts.js) draws it, for every seat, from the message alone.
- **The hole** is a round piece left out by the shaders that draw the roof (`inWell` in [gl/pad-well.js](../../client/game/js/panels/gl/pad-well.js)): the building, its baked copy in GLASS Lite, its painted marking, and the rooms under the pad with everything hung in them. Nothing is rebuilt, so the building's mesh and its bake don't change.
- **A pad hidden in the ground** (`flags.covert`, Blackdamp's) goes by the same message and clock, drawn by [glass/ground-lift.js](../../client/game/js/panels/glass/ground-lift.js) with none of the furniture. Its hole is cut in the ground (`uHole` in gl/floor.js), and anybody a cloak hides it from isn't sent the message.
- **In the Stacked Deck's ride** ([carousel-ride.js](../../client/game/js/panels/carousel-ride.js)) the roof opens and closes at the top of the shaft. That ride takes 11 seconds, and the lift seen from outside keeps to it.

## What to watch for

- ⚠ **A hole is only cut over a pad whose lift is already in the picture.** On foot one thread builds the street and another draws it, so the frame drawn can be older than the hole. The build carries the list of lifts it holds (`pads` on its frame, `padLiftsIn`), and the drawing thread cuts nothing that isn't on it. Without that you see through the building for a moment.
- ⚠ **A lift in a room's extras is marked `lift: true`**, and it's the only extra the hole isn't cut from. Leave it off and the lift disappears down its own shaft.
- ⚠ **A room open to the sky is never drawn as its far-off box** (`noBox` in glass/interiors-near.js). The box has a ceiling, so from 20 m away in the air a pad was under a black lid, lift and all. The building's own roof is drawn until the room's mesh is in.
- ⚠ **One surface to a roof.** Two tops at one height flicker as you move. The Solenne's glass box had a brown one level with the white roof slab, so it's drawn without a top, and its podium stops 10 cm under the first slab.
- The painted circle on the leaves copies the one on the deck (`helideckTex` in windshield.js). `pad-lift.mjs` reads the numbers out of that function, so a change to one without the other fails.
- The hole is two uniforms in each shader. The building's shader has no sampler left for a mask.
- An aircraft on a pad has her engine stopped and her lamps out (`standing` in pad-lifts.js).
- While a lift is moving near you the street is rebuilt as fast as it can be, even if you're standing still (`askBuild` in glass/foot-worker.js). At rest it waits 120 ms between builds, and the platform went down in steps.
- From a cockpit you aren't sent the aircraft parked on roofs, so one being stored appears as the roof starts to open. One brought up stays drawn until the feed has her, or for ten minutes.

## Checks

`node scripts/shapes/pad-lift.mjs` holds the clock, the shape, the paint, the hole, the outside view, and that no pad's roof has two tops at one height. `scripts/shapes/room-stand.mjs` runs the lift on an open pad with you standing on it. The message is checked in `plugins/flight/regress.js`.
