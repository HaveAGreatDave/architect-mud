# The Wildblood column

> **Status: built.** Three rigs on a timetable and Bracken's hounds (2026-11-03), then rebuilt on
> 2026-12-29 as a war party of nine that travels the highway, chases, robs and can be wrecked. This
> doc is how the vehicles look and sound. Where they go and what they do is
> [scarletwastes-rebuild.md](scarletwastes-rebuild.md). What's left is under
> [Later phases](#later-phases).

The town's road traffic: the Howl, the hound-runner and the Slake cart, running a loop from the
Deadleg yard to the Slake and up to the North Gate. It came from the 2 November concept art (the
"Wildblood Cel Concepts" and "Wildblood Concept Art" artifacts). The canon is in
[lore-wildblood.md](../lore-wildblood.md#the-column).

## What's built

- **Eight meshes**, one class: `column` is the Howl, and its `variants` are `cart`, `drum`, `hunter`,
  `pole`, `runner`, `bike` and `polerider` (`content/vehicle_models/mesh_column*.json`). They're
  written by [scripts/shapes/concepts/wildblood-column.mjs](../../scripts/shapes/concepts/wildblood-column.mjs);
  edit that, never the JSON, then run `npm run vehicles:bake`.

  | variant | size (m) | length in tiles | mesh JSON |
  |---|---|---|---|
  | `howl` | 22.8 by 7.0 by 10.4 | 1.06 | 214 KB |
  | `cart` | 13.5 by 5.2 by 6.4 | 0.62 | 102 KB |
  | `drum` | 14.2 by 5.8 by 7.7 | 0.66 | 112 KB |
  | `pole` | 10.4 by 4.8 by 5.4 | 0.48 | 75 KB, and 16 KB for its rider |
  | `hunter` | 7.7 by 4.9 by 3.4 | 0.36 | 50 KB |
  | `runner` | 5.7 by 1.9 by 2.1 | 0.27 | 41 KB |
  | `bike` | 3.6 by 1.5 by 3.7 | 0.17 | 21 KB |

  - **The Howl:** a truck with a horned beast's skull for a bonnet and tusks as long as a car, under a
    crashed aircraft whose broken nose is a ring of teeth. A plough of spiked girders, ribs up both
    sides, two stacks, a hanging cage, the Halcyon stripe crossed out in ash and a drone staked on a
    pole.
  - **The Slake cart:** a horned tanker with a spiked spine, armour plate over its wheels and a cage at
    the back.
  - **The drum truck:** a skull-faced flatbed with a fan of horns, barrel drums down the back and two
    flamethrowers over the cab.
  - **The hunters:** a skull on four truck wheels, low and wide, bristling with spikes, with a harpoon
    on the roof.
  - **The pole trucks:** short trucks with masked riders on tall poles. A rider is a contact of its own
    (`polerider`, made on the page by `column-fx.js`) because a moving part in a mesh has the whole
    truck rebuilt every frame; this way only a small matrix changes.
  - **The hound-runner:** a V-twin with a skull over the lamp, towing an empty dog cage.
  - **The scout bike:** one masked rider, a skull, and three flags on long poles.
  - The crews wear masks: bone masks lined with quilt, Halcyon goggles, a tyre-tread
    pauldron. One rider on the Howl has a thornhide arm.
- **What's drawn round them** is
  [glass/column-fx.js](../../client/game/js/panels/glass/column-fx.js), off the contact's fields. Where
  the stacks, jets, eyes and fires are on each one is `COLUMN_RIGS` in
  [client/shared/column-rigs.js](../../client/shared/column-rigs.js), and the generator fails if a lamp
  and its row disagree.
  - Every one has dust behind it and smoke off its stacks, and the Howl trails a pall you see before
    you see it. `flame` lights the jets, which light the road at night.
  - `hullPct` under 50 adds black smoke, thicker as it falls, and under 25 there's fire on the bonnet.
  - `mode: 'wreck'` tips it over where it stopped (`WRECK_POSE`), burnt black, with its crew gone, its
    lamps out, a fire and a column of smoke.
  - `far: 1` is smoke and dust on the horizon and no vehicle. `dispatch.js` takes that record out of
    the message before any seat reads it, so no radar, gun sight or voice can pick it up.
- **The sound** is [column-audio.js](../../client/game/js/panels/column-audio.js), asked for by
  `seat-audio.js`: `howl`, two engines and a blower, heard from twice as far as any other truck;
  `rotgas` for the cart, the drum truck and the pole trucks; `chaser`, small, high and angry, for the
  hunters, the runner and the bike; `burning` for a wreck.
- **The war drums** play from the drum truck on the wall clock, so everybody hears one beat. They come
  up from 48 tiles off to full at 26, go faster in a chase and slower at a halt, and stop when the
  drum truck is wrecked. With only the smoke in sight they play from there.
- **Bracken's hounds** (phase 2): a pack of four to six (six, off `HOUND_SEED`) running 0.8 to 1.5
  tiles ahead of the Howl along the loop, a little either side of the rigs' lane. They're fauna, not
  vehicles: the first four-legged kind, `quadruped`, with the one row `hound`
  (`content/fauna_models/quadruped_hound.json`, baked by `npm run fauna:bake`). See
  [systems-fauna.md](../systems-fauna.md#the-hounds-four-legs).
  - **Where they are** is `houndsAt(nowMs, out, way)` in `client/shared/column-route.js`: the column's
    own clock and the stretch of road the Howl's contact carries. With no `way` there's no pack. The route's arithmetic moved there from `plugins/column/route.js`, and the plugin imports
    it. Each hound's spread, line, weave and stride are hashed off the seed.
  - **At a stop** the pack is held short of the stop as the Howl closes, waits, and lies down in
    front of the plough while the column stands. When the column pulls away it runs back out to its
    spread over nine seconds, so nothing jumps. The cage stays empty.
  - **Round a corner** a hound's lane is eased over the last 0.3 tiles in and out, so at the two
    turnarounds it swings round the end of the U-turn instead of stepping across the road.
  - **The model:** a deep-chested, thin-waisted dog with a heavy neck and jaw, a bone collar and
    amber eyes, coat over a tan underside. The gallop is a rotary gallop on the sixteen beat rows
    gl/fauna.js already draws, with the feet solved onto the road and a suspension at the end of the
    stride. 104 faces a dog.
  - **Drawn** by `drawHounds` in windshield.js: a record into the fauna sink on GLASS 2,
    `paintFauna` on GLASS 1, out to 9 tiles, from the ground only. Each column contact carries
    `clock`, and the seat takes its own clock's skew off it, so the pack runs in front of the Howl
    it's drawing.
  - **Day only**, like the birds: the fauna layer has no night tint, so a dog after dark would glow.
  - **No bark** yet.

## Rules

- **Authored in metres, scaled to 7.2 m a unit**, the podracer's ground-seat metre, with
  `contactSize` 0.3333, which is 21.6 m a tile. Every one keeps its tyre bottoms on h = 0, and the
  generator fails one that doesn't.
- **Bones, masks, cages and chains, never a body.** A rider's paints are named `rider_*`, and a wreck
  is drawn without them.
- **Each one has its own outline at ten tiles.** A new vehicle that reads as another one from there
  isn't finished.
- **A wreck isn't a vehicle any more.** It has no speed, chevron, lamps or engine, a gun sight won't
  lock on it, and it opens no shed door. Something new that reads contacts has to ask.
- **No words on the rigs.** Hood tallies and ash handprints only. A stroke is a Gift and a ring is a
  Lesson.
- **Salvaged headlamps** are the one exception to the region's fire-only light
  ([building-styles.md §3.3](../reference/building-styles.md#33-the-wildblood--the-scarletwastes-and-the-thornwarren--built)).
- **Bytes matter.** The meshes ship in `vehicle-meshes.js`, which every 3-D seat downloads, so
  cylinders are the `tube` primitive and rivets and paint marks are single faces. Written out as
  faces, the first cut of three rigs added 915 KB. All eight meshes now come to 403 KB baked, a little
  less than those three did.
- **The yard is the Deadleg**, not "the Roadhead", which is the Terminus depot. Trucks run on diesel,
  so nothing calls the city hydrogen-quiet.
- **A hound is fauna, never a contact.** Its place comes from a clock both sides agree on, like a
  flock, and an animal filed as a vehicle arrives at liveries, lamps and gear (see the note in
  `fauna-model-schema.js`).
- **The hounds are on the world's scale and the rigs aren't quite.** A dog is drawn at `FAUNA_TILE`,
  17.9 m a tile; a rig at 7.2 m a unit and `contactSize` 0.3333 is 21.6 m a tile. So beside the Howl
  a dog reads about a fifth bigger than it would beside a rider. Judge it in a seat.

## Later phases

1. **Bracken's hounds**: built (see above). Still to do: a bark off the same clock, a lie-down that
   moves instead of changing pose in one frame, and a night tint for the fauna layer so the pack can
   run after dark.
2. **Rider figures** that move, with order dress moved out of `tools/modelshop/crowd-lab.js` (the Figure Lab's Street renderer) into content.
3. **Shadowing:** the hound-runner keeps pace with a truck on the corridor for miles and never
   closes.
