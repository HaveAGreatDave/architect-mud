# The sun through a room's windows

**Status:** built 2026-12-29 for every room walked in GLASS, desktop only (`RENDER_TUNE.roomSun`): the patch, the people lit by it and the shafts in the haze. Glazed street doors and cats are design.

## What was wrong

Daylight came into a room as a soft glow off each pane and never as the sun itself, so no window ever laid a bright patch on a floor. A room with its lamps off was worse: it took a flat share of the sun on every upward face, whether or not there was a window.

## What a room does now

The sun comes in through the glass and lands where it should: long and warm across the floor at half past four, a short bright strip by a south window at noon, nothing from a north one. Glazing bars, drapes, furniture, banisters and people all cast into it. Cloud and dusk take it away, and so does a tower across the street.

Somebody standing in it is lit by it, on the side it comes from, with the banister's shadow across them. In a room with a `mood` (room-mood.md) the haze shows it as a shaft from each window.

No room asks for it and there's nothing to author. It goes by the windows the room already has.

## How it works

A point of the room is in the sun when three things hold (`gl/room-sun.js`, `sunIn`):

1. **The way to the sun goes out through one of the room's panes.** A rectangle test a pane, up to six, in the shader. It keeps the sun from coming in by an inside doorway, whose far side isn't in this room's mesh to stop it. Glass lets by less the more the sun grazes it (`glassLets`).
2. **Nothing of the room stands in the way.** Each sunlit room has a 1024 depth map of its own mesh drawn from the sun, fitted to its panes. It's kept, and drawn again only when the sun has turned 0.08 degrees, the mesh changes or a chair is drawn out. The people in the nearest room are drawn into a copy of it every frame.
3. **Nothing in the city does.** The city's own sun map, read just outside the glass: the near one if it holds every pane, or the whole city's.

An edge is as soft as it would be: the sun is half a degree across, so a bar's shadow is sharp at the sill and blurred across the room. Blinds are striped by their slats' own spacing and tilt.

**The people** (`gl/figure-hd.js`) take the sun as their key light: where it reaches them their light turns to it and gets brighter by `fig`. Which pane it came in by is worked out a vertex at a time (`sunPane`), and only the shadow a pixel at a time, with four reads. They read the map without people in it, or each would stand in their own shadow.

**The shafts** (`gl/room-air.js`) aren't marched. A pane's beam is a straight prism, so where a line of sight goes in and out of it is worked out exactly, and ten samples between the two find the bars and the buildings outside. The first version did march, and its steps landing either side of a beam's edge covered it in dots. What a line of sight gathers levels off at about a metre of lit air: added up plainly, a flat with glass down one side was a white sheet over its far end.

## Traps

- **Tune it in the worker:** `await __glassWorker.call('__roomSun', { k: 0 })`. It answers with every setting and what the last frame did (`stats`). On the page the same call changes nothing you can see.
- **Use the direction the map was drawn with, never the frame's,** or the patch slides off its window between redraws.
- **The sun's direction comes from `len` and `dir`, as the city's shadows do** (`sunThrough`), never from `elev`, which is another angle. Never `castDir` either: after dark that's the moon.
- **`sunIn` has one call site.** A big function inlined several times is what crashed Direct3D's compiler.
- **A face seen from behind takes no sun.** The hairline where a ceiling meets its wall shows the floor of the room above from underneath, and it lit up as a white line along every window head.
- **A balcony's glass door isn't one of the room's panes,** so the sun gets its own rectangle for it (`balconyPane`). The soft day still leaves it out, because it was tuned that way.
- **People and the air have texture units of their own** (`SUN_LIVE_UNITS`, 12 and 13). The rooms' pair is taken by portraits in the figure's program and by the light grid in the air's.
- **The city is asked at every sample of a shaft.** Asked once a ray, a building's shadow cut the beam off in a hard line.
- **People cast nothing until their depth shader has linked,** which can take minutes in a hidden browser pane. `stats.people` is -1 until then.

## What it costs

On an RTX 2070 Super, in Residence 24 at 16:30, which has glass on two sides and the sun across most of the floor. The rooms' own GPU pass (`rooms:shell`):

| Picture | Without | With |
|---|---|---|
| 1151 x 647 | 1.2 ms | 1.9 ms |
| 2241 x 1260 | 2.8 to 2.9 ms | 3.9 to 4.5 ms |

That's about 1 ms at 1080p, worked out from those two and not measured. The shafts are 0.3 ms more there at the median and 0.65 ms averaged over a full turn, measured at 1080p with the setting changed every frame, since the card's own speed drifted by half between runs. The light on people hasn't been timed. Drawing a map again is about 0.1 ms of CPU and 0.1 ms of GPU, and most frames draw none. Each map is 4 MB, up to six and the people's copy. Off on phones (`PHONE_TIER`), and with Settings' sun shadows off, since without the city's map the sun would come through towers.

## Checks

`scripts/shapes/room-sun.mjs`, in the same group as `room-bake`: the sun's direction against the city's light matrix, which panes let it in, the map holding every pane, which city map is read, the balcony door against the opening the mesh cuts, the slats, and the wiring. It can't say whether it looks right, so look in the Room Lab at 9:00 and 16:30.

## Next

- **Cats** neither cast into the sun nor take it.
- **Glazed street doors.** Only a room's windows and its balcony door let the sun in.
