# The eye catching up

**Status:** built 2026-12-29 for the street view on foot, desktop only (`RENDER_TUNE.glEyeAdapt`).

## What was wrong

The exposure was fixed. Walking out of a dark room into the noon sun, or having the lamps go out, changed the picture and nothing else, so the outdoors never looked bright and the dark never looked dark.

## What it does now

A change of light is pushed a little further for a moment, then settles. Step out and the street is too bright for about a second. Lose the lamps and the room is darker than it will be, then comes up over two.

**A settled picture never changes.** The game's light, palettes and rooms were graded by eye with a fixed exposure, so this doesn't work an exposure out from the picture. It measures how far the picture is from what the eye was last used to, and that goes to nothing. Once it's inside `slack` the exposure is exactly 1.

## How it works

1. `METER_FRAG` in `gl/hdr.js` reads 256 points of the finished frame, the middle counting most, and keeps two numbers in one texel: the light now and the light the eye is used to, both as logs. The second follows the first.
2. The grade multiplies its exposure by `exp(k × the gap between them)`, less the slack, and never past `lo` or `hi`.

Nothing is read back to the CPU. It costs under 0.1 ms of GPU time at 1080p on an RTX 2070 Super.

| `EYE_TUNE` | Value | What it is |
|---|---|---|
| `k` | 0.42 | how much of the change is seen, 0 for off |
| `slack` | 0.15 | a change nobody notices, in natural logs |
| `up`, `down` | 1.5, 0.9 | how fast the eye gets used to brighter and to darker, a second |
| `quick` | 6 | how fast the meter follows, slow enough that a flash goes by under it |
| `lo`, `hi` | 0.62, 1.55 | the exposure's ends |
| `gap` | 4 | seconds without a frame after which it starts afresh |

Measured in Residence 24 at 21:30 as the picture's mean, out of 255: lamps off, 38 rising to 43.6 in 1.7 s; lamps on, 104 falling to 94.3 in 1.2 s. With it off the same two settle at 43.6 and 94.3.

## Traps

- **Keep `gap` well over a second.** Switching the lamps or going through a door can hold a frame up for 1.3 to 1.5 s in the Room Lab. The first version started afresh after one second, so it never showed at the only moments it's for.
- **Only the live street view asks for it** (`eyeLive` in `freelook-view.js`). The Modelshop's `__street` paints one frame a picture, so with it on, a night shot taken straight after a noon one came out dark, and a before-and-after pair wouldn't have matched.
- **Tune it in the worker:** `await __glassWorker.call('__eyeTune', { k: 0 })`. It answers with every setting and what the meter has done (`stats`).
- **The sky may not be in the buffer.** Where it's drawn under the canvas the meter counts it as `sky`, about how bright it is at that hour (`gl/world.js`).

## Checks

`scripts/shapes/eye-adapt.mjs`: the exposure is exactly 1 when nothing has changed, never leaves its ends, goes the right way, and the switch reaches the grade.

## Next

- The seats. A cockpit is mostly its own dark cabin, so its meter would need to look through the glass.
- Phones, once somebody has timed one.
