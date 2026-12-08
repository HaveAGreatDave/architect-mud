# Splitting windshield.js, step 5

**Status: design.** Steps 3 and 4 moved the building arms, the registries and the kit into `panels/glass/` on 2026-10-01, which took `windshield.js` from 74k lines to 58k. Since then it has grown back to 61.7k (2026-12-08). This doc is the plan for the rest.

## The aim

`windshield.js` ends up as the seat host: it opens a seat, owns the canvas and the frame loop, and calls modules for everything it draws. The target is under 10k lines. The other ~50k move into modules under `panels/glass/` (things drawn in the world) and `panels/glass/cab/` (things drawn in the seat). After that, nothing new goes into `windshield.js`.

## What's in it now

These are rough line ranges, taken from the file's section headers on 2026-12-08. Each move should check the exact edges again.

| Lines | What | Goes to |
|---|---|---|
| 1-2,550 | Imports, `RENDER_TUNE`, the sun's buffer, camera helpers | stays (tune → `glass/tune.js`) |
| 2,557-2,750 | The phone tier | `glass/tier.js` |
| 2,757-3,850 | Sky keyframes, stars, moon, rainbows, rain columns, lightning, weather words, haze, biome tint | `glass/sky.js`, `glass/weather.js` |
| 4,005-4,260 | Marks over the world, closing a seat, pace30, the cached outlook, wsHandover | stays (seat host) |
| ~4,260-6,950 | Seat open/frame loop | stays |
| 6,951-7,785 | The cab: truck cab, instruments, GPS, dash, wheel, console, badges, dice, the flight panel | `glass/cab/*.js` |
| 7,785-11,900 | Cinematic flourishes, headlights, the lens under water, the highway, moonlight | `glass/lighting.js`, `glass/highway.js` |
| 11,895-21,100 | Mount Cinder, masses, darkening after dark, timber, rooms behind the glass, ground passes, the room you sit in, airfield ground, snow | `glass/world-passes/*.js` |
| 21,114-21,410 | Frame profiler | `glass/profiler.js` |
| 21,413-22,740 | GLASS Lite | `glass/lite-host.js` |
| 22,740-27,890 | High ground, the deck, steam, Wildlands plants, airport guide, vehicle strikes | `glass/terrain.js`, `glass/props/*.js` |
| 27,892-41,450 | Geese, wires, hounds, signals, floating things, air traffic, boats, rotors, Media Lot ground, windsocks, camps | `glass/props/*.js` (one file per family) |
| 41,455-51,870 | Glazing, roof order, emblems, flatEarly, sign lettering, neon, graffiti, price boards, moving parts, occluders, GPU occlusion, the signs-only pass | `glass/signs/*.js`, `glass/occlusion.js` |
| 51,872-56,420 | The detail layer, vehicle smoke, envelopes, near poses, the fisherman, the cutaway, the truck shed | `glass/` beside its kin |
| 56,420-61,689 | The rest | to be mapped when we get there |

## The order

Do the easiest moves first: leaf code with few reads into the file's own state. One PR-sized commit per row, and the gates have to be green after each one.

1. **`RENDER_TUNE` to `glass/tune.js`.** Almost every later module reads it, so it has to move first, or each new module imports it back from `windshield.js` and adds to the cycle.
2. **Sky and weather** (≈1.1k lines). Pure functions of hour and weather, so this one is easy.
3. **Frame profiler and the phone tier.** Small, and they test the method.
4. **The cab** (≈850 lines here, plus whatever it pulls in). It's self-contained by seat, and it's the biggest win for clarity.
5. **Props, one family at a time:** geese, hounds, boats, air traffic, signals, camps and the rest, each to its own file. This is the bulk of the work, about 14k lines.
6. **Signs and lettering** (≈8k). These are shared with the arms, so moving them shortens the import cycle as well.
7. **Occlusion, glazing, roof order.** These are tied to the frame loop, so they move later, with care.
8. **World passes and ground.** These are the hardest: they read the most per-frame state, so they go last.

## How each move is made

- **Pass state in, don't import it back.** A moved module gets per-frame state (camera, time, tune) as arguments, or through a small `frame` object the loop fills in. It never imports a `let` from `windshield.js`. That rule is what stops the cycle getting worse.
- **No reads when a module loads.** The cycle between `windshield.js` and `glass/` is safe only while nothing reads across it at load time. `imports:smoke` catches a missing export, but not this. Add a gate that loads every `glass/` module under the DOM stub with `windshield.js` stubbed out, and fails on any read at load time.
- **Prove nothing changed.** For any move that touches model geometry, use the step 3/4 proof: hash `captureModelTrace` for every `shapeModelRegistry()` model across modeldiff's matrix, before and after, with CRLF normalised. For world passes, compare `__benchRoute` frames, and screenshot one seat at night and one by day.
- **After each move:** run `shapes:smoke`, `client:smoke`, `imports:smoke`, `bigscreen:smoke`, `npm run lite:bake` if an arm's inputs moved, then `scripts/lite/smoke.mjs`.
- **Peers.** `windshield.js` is edited by more than one session. Make each move in one sitting from a clean worktree off HEAD, land it fast, and announce it, so nobody rebases a 2k-line hunk onto a file that no longer has it.

## Stopping it growing back

- **A size ratchet gate:** `scripts/gates/windshield-size.mjs` fails if `windshield.js` has more lines than its baseline. The baseline only goes down, and is updated after each move. This is the one change that makes the rest stick.
- **A line in CLAUDE.md under GLASS:** new GLASS code goes in `glass/` or `gl/`, never `windshield.js`.

## Risks

- **Hidden shared state.** Thousands of lines read module-level `let`s. A move that misses one fails only at runtime, in one seat. The bench and the seat screenshots are the guard, so cover every seat class (truck, flight, hover car, boat, on foot).
- **Performance.** Turning closures over module state into arguments can cost on a hot path. Bench `glassLite 1` and full before and after the world-pass moves (sixty-fps.md).
- **Effort.** Steps 3 and 4 took a day for ~16k lines. This is ~50k, and more of it is tangled, so expect five to eight sittings.
