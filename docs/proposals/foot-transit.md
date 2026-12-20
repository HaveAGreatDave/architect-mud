# Foot transit: one step clock for text and GLASS

**Status: phase 1 built** (uncommitted, regress not run): the step clock, the GLASS street pace, and text walkers drawn walking in GLASS. Edge hysteresis, the GLASS crossing check against the clock, footstep sound during the walk, sprint in GLASS and a text walker's rest spot are design.

## The problem

A player on foot crosses a tile at very different speeds depending on which view they play in.

| Gear | GLASS | Text (off road) | Text (road) |
|---|---|---|---|
| Walk | ~10.7 s | 0.9 s | 0.45 s |
| Run / Shift | ~5.6 s | 0.7 s | 0.35 s |
| Sprint | none | 0.35 s | 0.175 s |

GLASS walks at the Room Stage's pace, 5.5 ft a second, and Shift runs at 1.9 times that (`FOOT_PACE` in `freelook-view.js`). A tile is 17.857 m (`TILE_M` in `client/shared/world-scale.js`). Text is paced by the step cooldowns in `plugins/pacing/index.js`. Roads halve them, and GLASS has no road bonus.

So a text player crosses the map up to 32 times faster than a GLASS player. That decides every chase, every escape and every trip across town. It also leaves a GLASS client with nothing sensible to draw: a text player who moves a tile in 175 ms can't be shown walking.

## The model

Every move on foot, typed or walked, is a **transit** that the server owns:

```
{ id, from, to, t0, dur, gear }
```

`dur` comes from one function, `stepCadenceMs(player)` in pacing, which already exists and which the `home` walker already uses. Both views draw from that clock and neither keeps its own.

**Text.** `move <dir>` starts a transit. The player stays in `from` until `t0 + dur` and then arrives, and the arrival sends the room text. Until then they can be hit, seen and spoken to in the origin room. Today the step happens at once and the cooldown comes after. Moving the wait in front of the step is what makes a text player's flight take as long as a GLASS player's.

The queue stays as it is. `n n n e` or a speedwalk banks steps, and each one starts when the last one lands. A typed step during a transit is queued, not refused.

**GLASS.** The walker's position is continuous, and the zone changes when they cross the edge, as it does now. The server checks the crossing against the clock: a GLASS player can't commit a step sooner than `dur` after their last one, with a small allowance for latency. The client's pace is set so an honest walker never meets that limit.

## The numbers

The two speeds meet in the middle. Text slows to something that still reads as a MUD, and GLASS on foot gets a pace multiplier like `PACE.road` on the truck: the world on foot is time-compressed, as the world by road already is.

| Gear | Per tile | GLASS ground speed | Stamina |
|---|---|---|---|
| Walk | 3.0 s | ~6 m/s | free |
| Run | 2.0 s | ~9 m/s | 4 a step (as now) |
| Sprint | 1.2 s | ~15 m/s | 8 a step (as now) |

David agreed these numbers on 2026-12-10. In real terms they're fast: a walk is about 13 mph, a run 20 mph, and a sprint 33 mph, faster than any human (Bolt peaked near 27.5 mph) and about half a cheetah. That's the time compression showing, as it shows on the road, and the GLASS view has to show it too (scenery sliding past faster than the legs move), or everyone looks as if they were running. The constraints behind them are:

- Text walk has to be short enough that speedwalking across a district isn't a chore. Three seconds a room with the queue doing the work is roughly where older real-time MUDs sat.
- GLASS walk has to be fast enough that the street isn't a slog, and slow enough that the walk cycle doesn't look like a sprint. The gait plays faster than true walking speed. Stride warping (`animation-blending.md`) takes shorter steps faster, never longer ones, so the feet don't slide.
- Sprint is a burst. The stamina cost is what limits it, in both views alike.

The pace goes in `world-scale.js` as `PACE.foot`, beside the others, and `FOOT_PACE` in `freelook-view.js` reads it. The room walk (`room-walk.js`, `OW_WALK_MS`) stays at true speed: a room is drawn at true size and is crossed in a few steps either way.

### Roads

The text road bonus (`ROAD_SPEEDUP`, `speed_mult`) comes off for foot travel. A road speeds up a vehicle, not a pedestrian, and GLASS can't honour it anyway. `speed_mult` below 1 stays, so rough ground still slows both views alike.

### Diagonals

A GLASS walker can cut a corner, about 1.41 tiles instead of two. Either accept that as what free movement buys, or give text the diagonal directions at 1.41 times `dur`. Accepting it is simpler, and the gap is small.

## Drawing a text player in GLASS

- The server sends the transit when it starts, one message per step as now, with `t0`, `dur` and `gear` added.
- The GLASS client walks the figure from its spot in `from` to its spot in `to` over `dur`, with the gait for its gear. The path is a pure function of the message and the clock, the way `cat-life.js` and `npc-day.js` work, so nothing is streamed during the walk and a late joiner computes where the figure is now.
- A text player at rest stands at a spot inside the tile picked by a hash of their id, pushed toward the edge they came in by. Several arrivals don't stack on one point, and someone who walked in from the south is standing on the south side.
- If a queued transit follows straight on, the figure walks through without stopping at its rest spot.

## Showing a GLASS player in text

- Text only needs the crossings: "Dave arrives from the south." "Dave leaves north."
- A crossing commits about 1 m past the edge, and crossing back has to clear the same margin. Without that, someone standing on a border spams arrive and leave lines.
- Optional: a short line on where someone is in the room ("Dave is by the east wall"), taken from their position in the tile, for players who want it in `look`.

## Why this is fair

Fleeing, chasing, reaching a fight and getting home all come down to one number: how long until I'm in the next zone. With one function setting it for everyone, neither view has an edge in that. What GLASS keeps is movement inside a tile, which matters for cover and line of sight. What text keeps is the queue, so you can walk somewhere without steering.

## What changes

| File | Change |
|---|---|
| `client/shared/world-scale.js` | `PACE.foot`, and the walk, run and sprint durations if they move out of pacing |
| `plugins/pacing/index.js` | wait before the step instead of after; drop the road bonus on foot; transit start goes out on the wire |
| `server/engine/commands/movement.js` | a step commits on arrival, not on the command; GLASS crossings checked against the clock |
| `client/game/js/panels/freelook-view.js` | `FOOT_PACE` reads `PACE.foot`; edge hysteresis on the crossing |
| the street figure renderer | walks a text player's transit from the message and the clock |
| `plugins/pacing/regress.js` | a step lands after `dur`, not before; a step during a transit queues |

`docs/systems-world.md` (movement) and `plugins/pacing/README.md` change with it.

## Open questions

- Are the three durations right? They should be tried in both views before anything else is built.
- Does a step's `dur` lock in when it starts, or does it change mid-step if stamina runs out? Locking it in is simpler and harder to exploit.
- What about other movement: swimming, climbing, the Under? Each probably wants its own multiplier on the same clock, the way `climbPace` does in rooms.
- Can a transit be cancelled partway, turning back on the spot? Text has no verb for it, and GLASS does it naturally.
