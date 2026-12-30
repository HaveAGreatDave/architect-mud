# Room mood: light that belongs to the room

**Status:** phase 1 built 2026-12-28 (the baked light, the air, and the Embassy's eighteen rooms), and 57 of the Solenne's rooms on 2026-12-29. The rest of the game's rooms are design: each one is a content row.

## What was wrong

A room in GLASS was lit by six lamps at most, over a high flat fill. No lamp was stopped by anything in its way: the only dark was the soft contact shading in the mesh and the shadows people cast. The Embassy's lobby has 63 fittings: seven standard lamps, eight sconces and a cove right round the ceiling lit nothing, and the floor was one even grey from wall to wall. A flat had one overhead lamp and looked the same in every corner.

## What a room does now

A room asks for it with `flags.room.mood`. `true` takes the defaults, or an object sets any of these:

| Key | Default | What it does |
|---|---|---|
| `gain` | 1 (to 4) | how bright the lamplight is |
| `fill` | 1 (to 4) | the cold dark left where no lamp reaches |
| `bounce` | 1 (to 3) | what comes back off the walls, in their colour |
| `air` | 0.25 (to 1) | the haze, 0 for none |

A room without the key is lit as it was before. The Embassy, the Echelon and the Solenne have it.

The Solenne goes by the kind of room. Its flats have one fitting each and take `gain` 1.15. Its halls take 1.35 with a little more fill. The penthouses (1.5) and the lobby (1.6) are dark wood and black stone, and at 1 they lost their gold. Three of its rooms are left out: the salon and the lift, which were being worked on, and the Aerie, whose fittings are so far apart that its exposure lands on the bake's stop and the gate would fail it.

## How it works

1. **Every fitting is a light.** `gl/room-mesh.js` collects them as the room is built (`bakeLamps`): the room's own lamps, and each thing that calls `K.fit(u, v, y, { k, r, shape, tint, near })`. Sconces, coves, picture lights, neon, the jukebox and a marquee do.
2. **The worker bakes them** (`gl/room-bake.js`) into a grid of at most 90,000 cells, 18 cm or more to a side. Each fitting is followed out through the room and stopped by the furniture in the way, then the light comes back once off the walls. The lobby takes about 0.5 s and 690 KB, a flat about 0.1 s and 220 KB, all off the page's thread.
3. **The shader reads the grid** (`gl/interiors.js`, `bakedLight`): two 3-D textures, one the light and one the way most of it comes from, with how much of the windows each point sees. Forty fittings cost what one does. The six lamps still give the glints. Fires, which flicker, and an en-suite's own lamp stay live.
4. **The air** (`gl/room-air.js`) is one march of 12 steps through the same grid, for the room you're in.
5. **People** take the room's thirteen strongest fittings as plain lamps, and more of the bounce than the walls get, so a face reads from across the room.

### Shapes

A fitting's `shape` says how it throws its light: `globe` all round, `drum` a cone up and a cone down (a standard lamp, a sconce), `shade` down and out with a soft spill on the ceiling (a pendant), `down` a pool (a card-table trough, a picture light), `up` a cove or a half shell. `WEIGHT` in the bake says how strong each kind is against its own `k`. A plain lamp is turned to the colour of a filament. One that means its colour, as neon does, keeps it.

### Exposure

The bake finds the middle of the room's light up to head height and scales it to one (`expo`), and `INTERIOR_LIGHT.bakeK` is how bright that middle is with the lamps full up. So a new room comes out right without tuning, and `gain` is taste. The dimmer (`dim`) still works, more gently than on six lamps.

## Traps

- **Tune in the worker, not the page.** GLASS on foot draws in a worker: `await __glassWorker.call('__interiorTune', { bake: 0 })` is the old light, `'__airTune'` the haze.
- **The two 3-D textures have units of their own** (`VOL_UNIT`, 8 and 9). A 3-D and a 2-D sampler on one unit is an error at the draw and the room goes black. They're set whether or not a room has a bake.
- **The bake reads the whole mesh**, so it runs before the batches are cut or sorted into runs.
- **A room over your head is cut at its own floor** (`uUnder`). Its floor and the ceiling below are one plane, and the slab under the flats' boards hung through the lobby's ceiling as black panels. This applies to every building, mood or not.
- **A shadow is baked, so it doesn't move.** A chair pushed across the room is a new mesh and a new bake. People cast theirs live.

## What it costs

The lobby at 1080p, alternated on one warm page (`__benchRoomGlass`): 19.4 to 19.7 ms a frame before, 19.3 to 19.6 with the baked light, 20.3 to 20.6 with the air too. The GPU does about 0.5 ms less with the bake alone, and the air adds about 0.8 ms. Phones keep the baked light and leave the air out (`roomAir: 0` in `PHONE_TIER`); neither has been timed on a phone.

## Checks

`scripts/shapes/room-bake.mjs`, in the `shapes` group: the packing, falloff, a screen that stops the light, the shapes, and every room in `content/` with a `mood` baking to something in budget. It can't say whether a room looks good, so look at it in the Room Lab at 21:00 and at 13:00.

## Next

- The other rooms, a building at a time. The Cherry Pit has its own rig (`spec.club`) and shouldn't take this.
- Light through a doorway from the next room. Each room is baked alone, so an open door lets none through.
- A lamp somebody switches on by itself. The bake is all the room's lamps together, on one dimmer.
