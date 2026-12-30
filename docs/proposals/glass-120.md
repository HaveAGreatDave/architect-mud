# GLASS at 120 Hz

**Status: phase 0 built (2026-12-12). Phases 1 and 2 mostly built (kept records, instanced lights and strokes, indexed decals). Phase 3 measured and parked. Phase 5 built (all 2026-12-13): every layer in GL (behind switches, off), redraw-only frames, the build on its own worker, the guard band and the first-build fix; the foot worker is on, the split is on in it by default (`footSplit`), and since 2026-12-15 it paints the rooms inside a building as well (`footWorkerInside`). Phase 7 started with the GPU's own fixes (the static mass buffer, the mirror's cull, the solids' kept groups in pages) and temporal upscaling, on. Phases 4 and 6 are design.**

The plan for the street on foot at 120 frames a second at 1920×1080 on the desktop (RTX 2070 SUPER), Lite on, Marrow Street. 120 Hz is 8.3 ms a frame, for the CPU and for the GPU. It takes over from [sixty-fps.md](sixty-fps.md) as the plan for GLASS's frame, and it's the structural half of [gl-core.md](gl-core.md) phase 2.

Decided by David on 2026-12-12:

- The target is high refresh on the desktop dGPU. Phones and laptops keep Lite and lower settings.
- The work is a staged restructure inside WebGL2. WebGPU is not in scope now (see the end).
- A picture may be a frame stale only where nobody can see it. The camera is always fresh.
- Cross-origin isolation (COOP and COEP) may be turned on.
- Temporal upscaling ships if it reads as sharp as native side by side. Native stays a setting.
- The dev PC has a 120 to 165 Hz screen, so phases 5 and 7 are checked by eye in play.
- Phase 0, then phase 1. Each later phase is proposed after the one before it lands with its numbers.

## Why the frame is slow

Two months of tuning one system at a time (sixty-fps.md, glass-headroom.md, foot-occlusion.md, glass-worker.md, glass-modern.md) left Marrow on foot at about 20 to 65 ms of CPU a frame in play, against 12 to 18 ms of GPU at 1600×900. The last few dozen entries in those docs each measured inside the noise, and the profile has no single owner over a sixth of the frame. What's left is how the renderer is built. A code audit on 2026-12-12 found five causes:

1. **Records are kept in the camera's frame.** Kept arm sets, Lite's records, sprites, strokes and decals hold points relative to the camera. So every frame `armReplay` (windshield.js) and Lite's `keepSp`, `keepDe` and `keepSt` (gl/lite.js) shift every kept point and push every kept record into fresh sinks, though the geometry is already on the GPU. The CPU's work grows with what's in view, not with what changed. ⚠ Measured in phase 1, this is under 0.3 ms a frame on foot: earlier work had already kept most of it off the frame.
2. **Shading that depends on the eye is done on the CPU.** `faceAway` is tested again on every replay, and a changed answer drops the kept set (`faceDrop`). The yacht's hull highlight and rim, the Curtain bastion's normals turned to the eye and `statueShade` keep those three streaming every frame.
3. **Sprites, strokes and decals aren't instanced.** Each is six vertices of 16 to 18 floats written on the CPU every frame, and their upload and draw are one step (sprites.js, decals.js, strokes.js), so none can be drawn again without being rebuilt.
4. **A record is a JS object per face.** About 14 MB of garbage a frame, and the collector is about 13% of the steady samples. Cutting bytes didn't help (sixty-fps.md, "The garbage"): the cost is objects that live past a scavenge.
5. **Build and draw are one step, once a frame.** Nothing draws the scene on the GPU again from a new camera without building the world again. And the frame still ends in a 2-D composite of three or four bitmaps and the weather in screen space, which can't be reprojected.

So at 120 Hz the renderer changes shape. A **render loop** draws a scene that lives on the GPU in world space, from the newest camera, every refresh, in about 3 ms of CPU. A **build loop** updates that scene on its own clock, at a cost that follows what changed.

## Budgets

| | Today (`marrow-foot-game`, Lite) | Target |
|---|---|---|
| Render loop, CPU | 20 to 45 ms (build and draw together) | 3.5 ms or less |
| Build loop, CPU | (the same) | 16 ms or less, off the render loop: 60 builds a second, 30 where it can't be seen |
| GPU at 1920×1080 | about 17 ms at 1600×900 | 7 ms or less |
| Garbage | about 14 MB a frame | 2 MB or less |

## Rules for every phase

- Every step lands behind a `RENDER_TUNE` switch whose 0 is today's path exactly.
- Every step is checked exact (`scripts/perf/exact.mjs <switch> 0 1`, `--unordered` where the order in a sink changes) and by its own gates, and lands with a number from the 1080p play bench.
- The estimates below are guesses until measured, and the table under "Results" is where the measurements go.

## Phase 0: the instruments (built 2026-12-12)

- **The 120 cap.** Settings → Graphics → Frame Rate has "At most 120" (`frame-pace.js` `'120'`).
- **Frames under the bar.** Every CPU spread the route bench reports now has `u8` and `u16`, the share of frames under 8.33 ms and under 16.67 ms.
- **What a frame asks of the driver.** `__benchRoute(name, { calls: true })` returns `calls`: draw calls, vertices drawn, programs and framebuffers bound, buffer bytes and calls, and texture bytes, a frame, in all and by pass (`gl/core/callcount.js`). It wraps WebGL2's methods on the prototypes and keys each call by the innermost pass timer.js names; `passNames` in timer.js is one null check a pass while it's off. The context proxies (`core/track.js`, `core/redirect.js`) cached bound methods, so a context made before the wrap kept calling the unwrapped ones: they drop their cache when `WRAP_EPOCH` changes. ⚠ A counted run's own `cpu` reads high, since every GL call is wrapped; take times from a run without it. ⚠ Bench only: the wrap stays on the thread until the page reloads, though it costs one check a call once stopped.
- **The baseline,** `scripts/perf/baselines/desktop-rtx2070s-1080p.json`, taken on a machine at 62% CPU from other sessions, so read it against runs taken beside it, not as a number to hit. Still owed: the same on a quiet machine, and the GPU per pass at 1080p (a live run takes no GPU times; run it again one-task with `passes`).
- Not built: counts of the records `armReplay` and Lite shift, and of objects allocated a frame. Phase 1 adds the first as it changes that code; `scripts/perf/alloc.mjs` already has the second headless.

### What the baseline says

`marrow-foot-game`, 1920×1080, Lite, live, warm page: CPU p50 19.6 ms, p95 31.3, p99 46.8. No frame was under 8.3 ms and 2.7% were under 16.7. The GL hook was 9.2 ms a frame and the world build 7.6, of which the arms 4.4, the sweep 1.6 and the street 1.5.

What a frame hands the driver: 483 draw calls, 3.1 M vertices, 47 program binds, 33 framebuffer binds, 2.6 MB of buffer data in 33 calls and 0.7 MB of texture data. Where the 2.6 MB goes:

| Pass | Buffer KB a frame | Draws |
|---|---|---|
| solids stream | 973 | (drawn under `solids`, 51) |
| ground | 393 (and 131 KB of texture) | 12 |
| strokes | 353 | 25 |
| sprites | 328 | 13 |
| mirror | 266 | 82 |
| the close-up figure's ink | 141 | 1 |
| decals | 110 | 121 |
| lamp shadows | 34 | 11 |

The streamed solids, strokes, sprites and decals are 1.76 MB of it, the records phases 1 to 3 take off the stream. Decals are a quarter of the draw calls for 4% of the bytes, which is phase 2's case. At 120 Hz 2.6 MB a frame is 317 MB a second through Chrome's command buffer. The ground's 393 KB a frame is a surprise, since the ground is meant to be kept (`groundGPU`, `groundKeep`); look at it in phase 1.

## Phase 1: what the profile says, and the first cuts (started 2026-12-12)

Phase 1 was to be records in the window's frame: a kept set and a Lite tile holding their points where the GPU holds them, so `armReplay` and Lite's `keepSp`, `keepDe` and `keepSt` would stop shifting and pushing them every frame, and `faceAway` going to the shaders. **Measured first, that isn't where the frame goes.** Profiled in the page on `marrow-foot-game` at 1080p (`__profileRoute`, below), the four functions don't reach the top 70, `faceDrop` is rare on a walk (the headless run kept 4 sets and replayed 1,790 over 570 frames), and what the GPU holds of a kept set is already in the window's frame (`ox`, `retShift`, `massShift`). So phase 5's redraw-only frames don't wait on it. The window's-frame change moves to phase 5, where a build in another thread will want records that don't move with the eye; it's no longer a phase of its own.

So phase 1 became the top of the measured profile. Share of the sampled timed paint, inclusive, three runs (903 frames), before the cuts below:

| What | Share | Note |
|---|---|---|
| GL hook (`glWorldPass`) | 56% | the GL calls themselves are about 3.2 ms a frame of it (`calls`: upload 0.85, draw 0.24, the rest 2.1) |
| the South Gate, card and canvas | 10%, and its texture upload | painted every frame while wholly off the screen; cut below |
| the crowd (`drawActors`, the close-up figures' pose) | 8% | |
| `uploadSolids` | 8% | of which the streamed metals' normals (`smooth`) 3.5% |
| the mirror, billboards, sprites, strokes, lamp shadows | about 3.5% each | phase 2 |
| ground upload | 3.5% | the 393 KB a frame from phase 0 |
| `bufferSubData`, `texImage2D` in the driver | 3.3%, 4.1% | |
| the 2-D composite (`drawImage`) | 2.5% | phase 5 |
| the cloud cover bake | 0.8% (2.8 ms a bake, every fourth frame) | cut below |

⚠ Read the shares, not the ms. The samples found under the timed paint come to about a third of its measured time, so either part of the frame has no JS stack the profiler can see (the collector, the GPU process's replies) or Chrome samples a long task thinly. The shares agree with the A/B: the South Gate's 10% is the 1.9 ms the cuts took off the p50.

The streamed metals headless were 98 faces a frame, 20 to 32 tiles off: the Curtain bastions (`drawCurtainBastion`), built afresh each frame because every face is turned toward the eye. In the page there's more streamed metal than that, the gate locks' memoised faces (`sg`) and a statue's copper (`alone`), and the cost was the smoothing memo: any fresh metal record in the set made it smooth all of it again. Both are cut below.

### Built

- **The cloud cover bake** (`RENDER_TUNE.cloudCoverFast`, gl/cloudvol.js `bakeCoverFast`). A cell's box is about four times the front inside it, and every texel of the box took a `Math.hypot`, which V8 makes slow. Now a texel is tested squared, with a margin far wider than either side's rounding, and only those inside take a root, by `Math.sqrt`. The same bytes as the old bake on 2,000 random bakes of 5 to 64 cells. 2.77 ms a bake to 1.0 to 1.2 in the page, a bake every fourth frame. `__coverWhy` now names the field when a kept bake is redone for a change in a cell.
- **A landmark not painted where none of it can show** (`RENDER_TUNE.markBakeHidden`). The South Gate at 911,923 is in the sweep from Marrow on foot, fourteen rows south and beside the eye. It was painted every frame: as a card (`markBillboard`, its right edge at x −371 to −3,268), and once its depth fell under 1.5 tiles on the 2-D canvas (`emitMarkedAt`). Three tests, each exact by construction:
  - `markBillboard` doesn't paint a card whose box, pad and all, is wholly off the screen;
  - nor one wholly behind buildings by the occluder field: the card is drawn at the anchor's one depth, and the field only under-claims;
  - and the gate is skipped whole when its footprint is wholly outside one side plane of the view, widened by half the frame each side for its glows (`markOffScreen`). The test is in the camera's own frame, so a corner level with or behind the eye answers correctly; checked against `proj` on 200,000 random cameras, it never called a box off whose points reached the padded screen.
  `PERF.n.markOff`, `markHid` and `markBake` count them; `globalThis.__markLog = []` lists each card baked with its depth and screen box.
- **`__profileRoute(name, opts, runs)`** (tools/modelshop/route.js): the route under the JS Self-Profiling API, by function, self and inclusive, counting only the timed frames' samples (under `paintWindshield` and not under the warm passes, `pinned` and `warmRooms`). ⚠ Chrome samples every 10 ms on Windows, so read three runs at least. ⚠ A first version counted every paint, the warm passes' two or three for each timed one, and read two or three times high; a second counted only samples under `timedPaint`, which TurboFan inlines out of sight, and found a third.
- **`calls` times each GL call** (`drawMs`, `upMs`, `otherMs` on each pass's row), the main thread's time inside the driver.
- **`pixels: [0.1, 0.5, 0.9]`** on the route bench: those frames read back raw on a frozen clock. ⚠ Not yet a gate: two runs with the same switches differed on up to a million channel values, more than on against off did, so something carries over between runs (the lights' fade, the clouds' history, the people). Making a frame repeatable is owed before a picture comparison means anything.

- **The bastions kept** (`RENDER_TUNE.bastionKeep`). The fixed plate (body, seams, ends, collar, the turret's drum) is one group per tile in the window's frame, smoothed once among itself (`smoothMetalSet`: none of its corners meets another metal), and stands while the night level, the haze fade and each face's side toward the eye are as built. A face's side changes only when the eye crosses its plane, so on `marrow-foot-game` the set stood 4,814 times and was rebuilt twice. The turning housing and barrels are smoothed among themselves and sent as `alone`. Headless, streamed metal on Marrow on foot went from 98 faces a frame to 14, and the solids layer's writes from 41,594 floats a frame to 33,370. In the page `drawCurtainBastion` went from 2.4% of the sampled paint to 0.45%.
- **The smoothing memo leaves out `alone` records** (`RENDER_TUNE.smoothSolo`, gl/solids.js `smooth`). A record that brings its own normals shares a corner with nothing, so nothing else's normals hang on it, but the statue's copper and the turret are made fresh each frame, and one fresh record in the set made the memo miss and smooth the gate locks' ~800 faces again every frame. On a hit each `alone` record gets what `smoothNormals` gives it, its own normals and its metal code as sent.

- **A park's ground paint kept** (`RENDER_TUNE.parkPaintKeep`, `parkGroundKept`). The ground was sending about 6,850 vertices a frame on `marrow-foot-game` that weren't kept road tiles (`globalThis.__groundTally` counts them by record shape): about 2,700 from park tiles' paint (`groundPoly`: mown stripes, beds, paths, discs), 1,700 from the statue's fountain basin, 1,850 from the void highway ribbons and the rest small. A park tile's paint depends only on its place in the window, its layout, the night and the fade, so the first frame's records are taken off the ground list and handed back as one ground block, kept on the GPU like a road tile (gl/ground.js `blockFloats`). Each record carries its alpha per corner (`as`), which the layer writes as given and never fades by tile, so the floats are the ones streaming wrote. On later frames the tile still runs with `groundPoly` muted, for its night glows. The pond and the fountain move with the clock and stream as before. The block carries its records as laid (`src`), which `expandGroundBlocks` hands back to `perf/exact.mjs`. Headless, each park tile builds once and stands after that (Halcyon on foot: 21 builds, then 42 hits).
- **Rooms coming into reach were the worst hitches.** When a room you walk near gets its whole mesh, gl/interiors.js `sync` uploads it in one frame. On `marrow-foot-game` the Solenne's lobby (212,000 vertices, about 10 MB) took 37 to 226 ms in one frame, apartment A (132,000) up to 101 ms, and apartment A went up three times on one route, because a room unseen for 240 frames was dropped and walking back past it sent it again. Of 441 ms of uploads over a route, 363 were `bufferData` and `bufferSubData` and 73 were sorting the triangles into runs (`chunked`). Three changes, each behind a switch:
  - `INTERIOR_LIGHT.staticUp`: a part is written once, so it goes up in one `bufferData` with its data, not sized (which WebGL zero-fills) then filled. The send over the route fell from 363 ms to 2 ms on the main thread.
  - `INTERIOR_LIGHT.keepMB` (128): rooms held on the GPU are dropped only while they come to more than the budget, longest unseen first. Apartment A went up once instead of three times.
  - `ROOM_CHUNK.worker`: the sort into runs moved to gl/room-chunk.js and runs in the room mesh worker, which sends the sorted copy beside the batch. It matched the old sort on 40 random batches. A batch built on the page, or sent again after the copy was let go, is sorted on the page as before.
  - `INTERIOR_LIGHT.measureKeep`: a room's probe and mirror measures (1.5 ms a room, 35 ms for the lobby) are worked out in the worker too, over the same parts in the same order, and kept on the batches for a room sent again. The measures over a route fell from 43 ms to 1.
  - Over a route after all four: sorting 0 ms and measuring 1 ms on the page, with every big part (7 of 7) sorted in the worker. **The send still stalls sometimes**: 2, 3, 57 and 393 ms on four runs, with the lobby alone up to 29 ms. A 10 MB `bufferData` waits on the GPU process when that's busy with a frame. The fix is to send a big room in slices of about 1 MB, starting when the worker hands its mesh over (at `INTERIOR_TUNE.warm`, 2.6 tiles) rather than the frame it's wanted (0.9 tiles), so it's on the GPU before you reach it.
  - `INTERIOR_LIGHT.upMB` (1): a part bigger than that is made at its size and filled a slice a frame (gl/interiors.js `pump`), and the room isn't drawn till every part is in. Meanwhile the layer draws the room's box, which glass/interiors-near.js hands it on the whole room's entry as `asBox`. Not inside your own building, where the box is a slab across the room, so there the room is left out meanwhile, as it already was while its mesh was being built. A boxed room inside `warm` whose mesh the worker has finished carries `ahead`, and the layer starts sending it after the rooms wanted now, at most `warmMax` of them. Over a route: 44 slices, 35 MB, 57 ms in all, the worst frame 19.5 ms, where one call took up to 393.
- **A kept sign that flickered steady** (found by `armkeep-check`, already in HEAD since 2026-12-02). The Lucky Bastard's pylon sign drops the C of LUCKY about one second in seven. A kept building is tested against the clock by two probes, which mostly land in the steady six seconds, so the kept copy never stuttered. The stutter now asks `dutyPhase` for the same window, and asking marks the building live, as it does for the Yards' cranes. The nightlife flight is identical again.
- **GL calls other than draws and uploads are small.** `glCallFns()` (gl/core/callcount.js) gives every wrapped call by name. On `marrow-foot-game` at 1080p a frame makes about 3,500 of them: 800 `uniform1f`, 385 `bindTexture`, 353 `uniform1i`, 325 `activeTexture`, 248 `vertexAttribPointer`, 150 `bindVertexArray`. Together they read 2.1 ms with a timer round each, which is a good part of that 2.1 ms; by pass the most is the actors at 0.39 ms, then the close-up figures at 0.31 and the mirror at 0.21. So phase 2's shared uniform buffer is worth well under a millisecond, and it goes after the build work.
- **Not kept, and why.** The statue's basin water is shaded on the CPU from the eye's direction each frame (`shadeWater`: Fresnel, a reflected ray against the pedestal, figure and sky), so it's phase 4's kind of work. The void highway ribbons fade each corner by its distance on the CPU, but that's a loop over about 460 quads and about 100 KB of upload, tens of microseconds; keeping them would also draw the quads the CPU drops (behind the eye, past the far limit, almost clear), so it isn't exact and isn't worth it.

Checked: the bastion with the switch off and on, 50 views at five spots on foot and in the air, day and night, compared record for record after each side's stream is smoothed as the layer smooths it: identical, normals and metal codes included. The memo through the real solids layer on a GL that does nothing, three frames of the same shared metals with fresh `alone` records: identical writes, and the smoothing ran once instead of three times.

Gates: `shapes/clouds`, `curtain`, `curtainend`, `curtainlockdown`, `worldresidue`, `shapes:smoke`, `retain-check`, `retain-world-check`, `imports:smoke`.

### Where phase 1 and 2 leave the frame (2026-12-12)

A profile of `marrow-foot-game` at 1080p with everything above on (`__profileRoute`, two runs, 602 frames): CPU p50 17.2, p95 30.7, p99 59.2. The sampled paint is 6.5 ms a frame and flat: nothing in it owns more than 0.8 ms. The most are `uploadSolids` (0.8 with what it calls, 0.27 of its own), the people (`drawActors` 0.66, the close-up street figures 0.43), the street kit (0.32), the mirror (0.27), the ground (0.27) and the strokes (0.27); the rest are under 0.25 each. Most of the frame's 17 ms is outside the paint (the collector, the composite, the browser's own work), which is what phases 3 and 5 are for. The piecemeal cuts are spent: the next large step is structural.

Left from this list, each small: the statue's basin water (phase 4's kind), the statue's live passes (its static pass sometimes runs live, 7,363 faces at once), the crowd's pose, `uploadSolids`' per-frame arrays, and the solids index buffer.

## Phase 2: instanced quads, upload apart from draw (estimate 1 to 3 ms)

### Built

- **This frame's lights instanced** (gl/sprites.js `SPRITE_TUNE.inst`). A light was six vertices of 18 floats written on the CPU each frame, and only the corner differs between them. Now it's one record of 16 floats, with the corner from a static buffer of six, so a sixth as much to write and send. The shader didn't change, and instances draw in order, so the blend comes out the same. WebGL2 has no base instance, so the over and the additive lights are two instance streams; the kept groups stay six vertices a light. `scripts/perf/sprite-inst.mjs` drives the real layer through a fake GL that expands instanced draws and compares what reaches the shader, attribute by attribute in draw order with the blend of each draw, for 2,800 random lights off and on: identical. The fakes in `armkeep-check`, `retain-check` and `lite-retain` don't expand instances, so they set the switch to 0.
- **This frame's strokes instanced** (gl/strokes.js `STROKE_TUNE.inst`), the same way: 14 floats a stroke where it was 6 × 16, side and end from the static corners. The cores (the lit ones first) and the haloes are two instance streams, and the depth prepass draws the lit cores from instance 0. The same check covers them: 17,900 stroke vertices over glowing, solid, additive, feathered, world-width and pulled strokes, with the colour and depth masks of each draw, identical.
- What the two save, timed in Node with a GL that does nothing (so the CPU writes alone): 3,000 lights went from 0.29 to 0.39 ms a frame to 0.11, and from 1,266 KB sent to 188; 2,000 strokes from 0.22 ms to 0.10 to 0.13, and from 909 KB to 133. A whole-frame bench on this machine moves 2 ms between runs, so it can't see this; what it does see is nothing worse (p50 17.6 and 18.3 instanced against 16.3 not, p99 57 and 65 against 78).
- **This frame's decals indexed** (gl/decals.js `DECAL_TUNE.idx`). Decals aren't instanced: each corner has its own position and UV, and they're drawn as many ranges, one run of batches a texture, with multi-draw, and WebGL2 has no base instance to start a batch's instances at. Instead a quad is four vertices, not six, drawn through a static index buffer of 0 1 2 0 2 3 a quad. A range's first and count stay in the same units, read as indices, so the batching and the multi-draw (`multiDrawElementsWEBGL`) don't change, and each triangle's last vertex is the one it was, so the flat values are too. 2,000 quads: 0.67 to 0.70 ms down to 0.57, and 750 KB down to 500. `sprite-inst.mjs` covers it, with each draw's texture and the attributes read as their own types (the tint's bytes and the cell's uint16s), and it fails when the index order is broken on purpose.
- On the real GPU, `halcyon-cab-night` at 640 by 360 (every lamp, sign and window lit), three views read back with each switch off and on: two runs with all three off already differ by up to 12 levels with 1,100 to 1,400 values past 2, and each switch alone stays inside that (at most 12, 800 to 1,380 past 2).
- **What's left to send is small.** A moving frame on foot on Marrow (`movecost marrow foot --gl --lite --tally`) now sends about 80,000 floats (320 KB): the solids' 421 loose records 39,600, prop shadows 12,200, strokes 9,800, decals 7,800, ground 4,900, lights 4,600. An index buffer for the solids would save about a third of their share, some 50 KB and well under 0.1 ms, against five draw paths that read their ranges in vertices (film, shadow, cabin, kept runs and the frame's own), so it waits. Phase 2's remaining items (that, vertex arrays that stay put, a shared uniform buffer) are each under a millisecond.

### Still to do

- Sprites, strokes and decals drawn instanced: one unit quad and an instance record of 8 to 12 floats, where today a quad is 6 × 16 to 18. The crowd, fauna and rain already draw this way.
- Their upload split from their draw, as the solids' and the mass's are. Phase 5 needs it.
- An index buffer for the solids stream (four vertices a quad, not six).
- Vertex arrays that stay put, and the uniforms the city's layers share in one uniform buffer.

## Phase 3: no object per face (estimate: the collector 13% to about 2%, 2 to 5 ms, a flatter p99)

- An emit call that writes straight into growable typed arrays (`E.quad`, `E.poly`, `E.sprite`); a record becomes a range, and a kept arm keeps ranges.
- The sinks convert old `{ p, rgb, a }` pushes, so arms move over one at a time, the biggest first by `--tally` and the heap profile: `markFaceGL`, the street kit's belts, the bastion, `emitWire`, `emitDecoFill`, `glowPool`, `pickLights`, the sprite upload's closures and `uploadSolids`' arrays.
- `cam.proj` answers into a scratch object.
- Gate: `scripts/perf/alloc.mjs`, `alloc.json` lowered at each step.

### Measured before starting (2026-12-12): smaller than planned

Phases 1 and 2 took most of what this phase was for. `movecost marrow foot --gl --lite --alloc` now allocates 5.3 MB a frame (14 MB when the plan was written), and it's spread thin: the most any one function allocates is `drawYacht` at 0.27 MB a frame, then `emitWire` 0.23, `drawWorldObjects` 0.16, `buildPropCasters` 0.14, the airfield tile and the freighter 0.13 each. Under `node --cpu-prof` the collector is 8.6% of the same walk, boot and the city's build included, so under about 1 ms of a 13.5 ms paint once it's walking. A new emit API across every arm would now buy about a millisecond, so this phase waits behind phase 5's frames that only draw, which go after the whole build on most frames. The single allocators above stay cheap cuts for any time.

## Stalls: one call that waits on the GPU process (found 2026-12-12)

A call that asks the GPU process for an answer waits behind everything already queued. The median doesn't show these; the max and p99 do, and in play they're the hitch as somebody first comes close or the city first builds. Found by timing every `getParameter`, `getUniformLocation`, `texImage2D`, `readPixels` and `getError` over 20 ms through a 1080p run on Marrow.

- **The anisotropy limit, fixed.** Every texture array (`layerArray`), the figure's tattoo and crest textures, the rink's ice and the ballpark asked `getParameter(MAX_TEXTURE_MAX_ANISOTROPY_EXT)` as they made a texture. Chrome keeps the core limits on the page but not an extension's, so each ask was a round trip: 234, 114 and 158 ms while the atlas pages were made. Now `anisoTop` in core/texture-array.js asks once per canvas, and `createGLView` asks as it makes the context, while nothing is queued: the next run had no stall from it.
- **The first uniform lookup on a new program: it's a backlog, not a compile.** Chrome fetches a program's uniform table on the first `getUniformLocation`, in one blocking call. Measured on 2026-12-12 at 1080p on Marrow, with a `getError` before and after each program's first draw and first lookup: across 39 programs the first draws cost 14.6 ms in all (2 ms at most), and the 42 first lookups 4.9 ms. So nothing compiles on first use. What a blocking call pays is the GPU process's backlog: 515 ms before the rooms' first draw (80 s in, as the interiors arrived), 449 ms before the figure ink's first `uVP`, 204 ms before the street animals' first draw, as they and the crowd arrived. At 960 by 540 the worst backlog was 46 ms. A draw doesn't wait on it, a lookup does, so the stall is the burst of GPU-process work when rooms, crowds and close-up figures arrive (uploads, mip chains, links), paid by whichever blocking call lands in it. Fetching the tables earlier moves the wait without removing it; the fix is spreading those bursts over frames, as `INTERIOR_LIGHT.upMB` does for the rooms' meshes. What the bursts are, from a probe that times one `getError` as each GL frame is handed over (`transferToImageBitmap`), beside what that frame sent (1080p, Marrow, fresh page, 4,500 frames): half the frames left under 1 ms queued and 1% over 44 ms. The worst was 349 ms, the frame that compiled 14 shaders at once, the close-up figure's seven programs as `createFigureLayer` starts them all in one frame. Then a pair of `bufferData` calls of 46 and 92 MB each (99 and 164 ms), the kept solids' arena regrowing with its scratch copy (solids.js, `R.room` and `R.tmp`). The rest, 40 to 65 ms, were frames sending 8 to 14 MB of `bufferSubData`.

None of this is what the street feels like mid-walk, for two reasons the bench hides. On foot your own body is always the close-up figure (street-hd.js `r.self`), so the game starts the figure's programs in the first frames on foot, during the load; the route has no body of yours, so a stranger 113 s in started them. And the bench's warm pass paints every view of the route at once, so the arena held the whole route; a walk holds what's near. So no change was made for these. What's worth doing is a probe in the game itself (Settings or the dev panel) that logs a frame's backlog over 30 ms with what it sent, so the bursts a player actually meets are found where they happen.
- **The crowd's textures** (`gl/actors.js` `tex`, `faceTex`): 20 to 45 ms each from a 1920 by 1528 canvas in warm-up, since an upload from a canvas reads it back first. An ImageBitmap made off the frame would move that out.

## Phase 4: the eye's shading in the shaders (estimate 1 to 3 ms)

- The yacht's highlight and rim, the bastion's normals and the statue's shade become a term in the solids shader, so all three are kept, the yacht moved by `uGroupM` as the AA guns are.
- Detail rings (the kit's 6 and 14 tiles, Lite's `close` and `lit`, `ADORN_TIER`) get hysteresis and a coarse eye cell, so sets change rarely.
- `pickLights` lists a window's lights once into the cluster grid and only scores them each frame.

## Phase 5: the render loop and the build loop (the 120 Hz step)

1. The foot worker back on. It was turned off on 2026-12-10: the first-person street came up black with a feedback-loop warning, and each swap between page and worker rebuilt the city. The render loop runs where the GL is, so the worker has to work first.
2. No 2-D canvas in the frame. The skyline, god rays, the near and far weather, the cloud and interior bitmaps become GL passes, drawn straight into the transferred canvas, with no hand-over bitmap a frame.
3. Frames that only draw. The last committed scene (the arenas, the last stream ranges, the light grid) drawn with the new camera's uniforms and the GPU-side culls (`viewRuns`, `cullRuns`) done again. First as alternate frames on one thread, behind `RENDER_TUNE.splitFrame`.
4. A guard band. The build culls against a frustum widened by the most the eye can turn and move before the next build. A counter records anything a fresh build would have drawn that the kept one didn't, and it must read 0 on the routes.
5. The build on its own worker, handing typed-array ranges to the render worker, double-buffered. Anything still moved on the CPU that visibly steps at the build's rate goes to `uGroupM` or a clock in a shader.

### Step 1 so far (2026-12-12)

- **A swap keeps the page's scene.** The page's GL scene is on a canvas of the GL pass's own, so replacing the street canvas never lost it: `toWorker` threw it away with `disposeWindshield`, and the page built the city cold every time it took the street back (a room, a camera shot). It's now kept for `FOOT_TUNE.keepPageMs` (30 s, in glass/foot-host.js) of the worker painting, then let go; 0 is the old way. The cost is a second copy of the scene on the GPU meanwhile, desktop only. Marrow, four swaps of 20 frames each way, hidden pane: the page's first frame back took 4.7, 40.1, 37.8 and 1.9 s at 0, and 7.6 s (the page had never built), 0.10, 0.08 and 0.21 s kept. foot-worker:smoke holds the rule.
- **A street that goes black says so.** The worker asks its GL contexts for an error four times, 1.5 s apart, after the first frame that draws the city, after a fresh canvas and after each change into or out of first person, then stops. They're counted, not timed: a six-second window had shut before the city had built. The reason it stops: a `getError` waits behind the frame just sent, and at 1080p a check took 77 ms on average and 198 at worst, so a check every second for the worker's whole life was a hitch a second. Three asks in a row that find GL_INVALID_OPERATION, which a feedback loop leaves, and it paints one frame under the feedback watch to name the pass and sampler, reports `failed` with that, and the page takes the street back. `RENDER_TUNE.footLoopTest` draws a deliberate loop: the worker handed the street back after three seconds and named the sampler. A healthy street ran 25 s without a trip.
- **The black picture isn't reproduced on this machine.** The worker bench on Marrow, with the comic look and at dpr 1.25 and 2000 by 1125, ran a second of frames under the feedback watch: no draw sampled its own target and no pixel was black. The live game couldn't be walked out to the street in the pane: after a typed move out of the Clone Facility the walk view stayed indoors. `footWorker` is back on (2026-12-12) so David can try first person in play. If the black picture comes back, it now costs about three seconds and leaves the pass's name in the console.
- **Tools.** `glFeedbackWatch` in gl/core/callcount.js (`__glFeedback` on every thread, so `__glassWorker.call('__glFeedback', true)` in the worker); the worker's `__footErrors`; and on the worker bench `feedback`, `grab` (the share of the picture that's black), `ask` (call worker tools before it goes) and `swap: n`.

### Step 2: what the 2-D canvas still draws (mapped 2026-12-12)

A frame on foot is one 2-D canvas that three full-screen GL bitmaps are pasted into, the sky (`glSkyPass`), the world (`glBlit`) and the cloud volume, and about forty kinds of 2-D drawing around them, in `paintWindshieldFrame` (windshield.js 4421 to 6978). The world clears transparent (install.js `clearAlpha: 0`) so the 2-D sky shows through it. In the worker the frame is the transferred canvas's 2-D context; on the page it's a 2-D OffscreenCanvas handed over as a bitmap.

Under the world, in order: the backstop gradient, the GL sky's bitmap, satellites, meteors, the aurora, the sun's disc (the GL sky has the glow, not the disc), the overcast ceiling wash, cirrus, the ground gradient and haze band, the far ridge and its glow (`drawSkyline`, which has no GL form; `setSkyline` is the env cube's city), god rays, the far snow curtain, far landforms. The wet road's sky strip is read back from this 2-D frame (`captureSkyStrip`).

Over the world: the near snow curtain, the cloud volume's bitmap, virga, searchlights, the detail parts of sky traffic (prop discs, canopies, nav lamps), fireworks, then the full-screen grades: night lift, the region grade (four to six blended fills), the storm grade, the fog wash, the lens flare, a canopy sheen (on foot, with no canopy), the corner vignette, a weather event's cast, strike floods and lightning pools, the weather badge.

Three things looked like waste rather than layers to port (the rain is since gone, below). GL rain (`glRain3d`) draws the drops in the air, and its own comment says the 2-D rain stays "for the glass and the far curtain", but nothing stops the near curtain and the chase camera's rain from drawing on foot as well, so rain is drawn three times, up to 440 sprites for the far curtain alone; snow is stepped twice. The canopy sheen has no canopy on foot. And the sky strip is read back from the 2-D canvas when it could be drawn from the GL sky.

The order is forced by the layering. Everything over the world has to be GL before the grades can be the last GL pass, and everything under it before the sky can be the world's clear. So:

1. Gate what's duplicated: the near curtain and the chase rain under `glRain3d`/`glSnow3d` on foot, and the sheen. A change to the picture, so it's David's call by eye.
2. The full-screen grades as one pass at the end of the world's composite (hdr.js), the canvas blend modes (soft-light, multiply, saturation, lighten) written out in the shader. Exact only once nothing 2-D is drawn after the world, so it lands with 1.
3. The layers under the world in GL, the ridge first, then the sky drawn into the world's own target as its clear. The sky strip then comes from the GL sky.
4. The cloud volume composited into the same target, not pasted as a third bitmap.
5. The last 2-D layers (fireworks, searchlights, the traffic's parts, the badge, which can be DOM) in GL, and the worker's canvas takes a `bitmaprenderer` or is the GL canvas itself (core/present.js does this for borrowed views). Then nothing in the frame is 2-D.

What the 2-D drawing costs the CPU, every 2-D context call timed by caller (1080p, Marrow on foot, Lite, 1,505 frames each): 0.83 ms a frame in the recorded weather, of which the far ridge is 0.43 (1,442 `lineTo` a frame), and 1.73 ms in rain, of which the rain curtains are 0.63 (398 sprites), the ridge 0.35, the sky strip's readback 0.16 and the chase camera's rain 0.13 (81 sprites). So the 2-D layers aren't where the CPU goes; what the step buys is the frame's shape, one GL target and no bitmaps pasted, which the render loop needs.

The duplicated rain went on 2026-12-15, in every seat and not only on foot: the far curtain, the near curtain and the chase camera's streaks are deleted, with the `rain2dFoot` switch that tried it first. That switch had stayed on because the GL drops were too faint to carry the rain alone (they were added as light, which is nothing against a pale sky), so gl/rain.js was rewritten: drops fixed in the world, laid over what's behind them. The near and far curtains still draw snow, ash and dust in 2-D.

### The layers under the world in GL (started 2026-12-12)

`RENDER_TUNE.skyUnderGL` (0 by default). A ported layer hands `underShape` (windshield.js) its own 2-D painting as a closure and its shapes as triangles, already through the canvas's transform. With the switch on, on foot, with the float path and no TAA split, the shapes go to the world pass (`under` on the hook, gl/under.js), which draws them into the canvas before its composite, and the composite goes over them (hdr.js `over`), so the world's bitmap carries them underneath. Anything still painted in 2-D above them first calls `underFlush`, which paints every kept closure in order, so the frame is painted in the order it was written whatever's ported: god rays, the far rain curtain, the under-deck clouds, the volcano's outline, a lamp's pool and the side window's hatching. A pass that doesn't take them (`under` 0 on `glLastFrame()`) gets them painted before its bitmap is pasted.

Ported so far: the ground's gradient, the horizon haze band, the far ridge's two bands and its glow. The wet road's sky strip is read from the 2-D canvas before the world, so with the switch on it no longer has the ridge in it, and the puddles reflect the sky alone; flushing for it instead would put every wet frame back in 2-D, and on Marrow the strip is read every frame. A gradient band is cut at its stops and each span into four, since the canvas mixes colour and alpha apart and a triangle mixes them together.

Checked on Marrow at 1080p with the clocks held still, the same view shot off, on, off, on (route.js `shots`): off against on differs on 67,000 pixels by more than 2 levels and by 39 at most, against 119,000 pixels and 32 for off against off, the frame's own dither; nothing stands out at the horizon. 8,760 vertices a frame go through it.

**The second batch (2026-12-12).** With the GPU sky, recording now starts just after the sky's bitmap, so the layers between the sky and the ground come too: the satellites, the meteors (streak and glow), the sun's disc and halo, the overcast wash and its four patches, and cirrus. Three helpers draw what the canvas does with a gradient: `underMesh` (an ellipse as rings of a polar mesh, coloured per vertex by a function, for a radial gradient), `underLine` (a stroke as a strip, coloured along its length) and `underStop` (a stop list read as the canvas reads it). What's still 2-D there calls `underFlush` first: the aurora, the old dome clouds (empty on foot), the 2-D rainbow and a backdrop fill. The wet road's sky strip gets the held layers painted onto it after the copy, so the puddles now reflect what the frame shows, the ridge included.

The GL layers are dithered half a step, as the canvas dithers its gradients (interleaved gradient noise, gl/under.js). Undithered, the overcast wash landed on flat steps, and the night lift and the region grade after the world (a soft-light fill, then a grade that swings the hue of near-black) blew one-level steps up into hard-edged purple blocks across the sky: off against on was 5,135 pixels over 24 levels, against 17 for off against off. Right after the world's paste the two frames match within a level or two, so the blocks were all made later. Dithered, the sky has the same soft mottle either way. The mottle's blobs still fall in other places, because that grade turns each dither pattern into its own blobs: 3,646 pixels over 24 levels, against 23 for off against off, none of them hard-edged. The grade is fragile on its own account: it turns a one-level change in a near-black pixel into a visible hue shift.

Night overcast on Marrow, 1080p, clocks held still: 33,942 vertices a frame go through it, about four times the first batch.

**God rays and the far rain curtain (2026-12-12).** The god rays are painted `lighter`, and come over as premultiplied colour with no coverage (`underShape`'s `add`): under the pass's ONE, ONE_MINUS_SRC_ALPHA blend that adds the colour and leaves the alpha, which is what `lighter` does over the opaque sky. The dither keeps such a layer's colour rather than clamping it to its alpha. Each wedge is two strips cut where its gradient bends, exact, since a point along its sides projects onto the axis at the same fraction. The far rain curtain steps its drops first and then records them, so painting them later draws the same drops and the pool doesn't step twice. Each drop is the sprite as three strips down its length (`rainDropGL`): its alpha ramp, and its white head lifting the colour. Snow, ash and dust in the far half, and the hairline fallback with no sprite, still flush. The lightning flash comes too.

Two more comparisons, the same view off, on, off, on:

| Weather, hour | Vertices | Off against off | Off against on |
|---|---|---|---|
| Clear, 17:30 (sun disc, cirrus, god rays) | 17,340 | 53,166 pixels over 2 levels, none over 24, max 17 | 29,815, none over 24, max 21 |
| Rain, 13:00 (the far curtain) | 45,150 | 1,066, none over 24, max 6 | 70,656, 55 over 24, max 48 |

In rain the difference is the thin drops' edges (the canvas samples a downscaled sprite, GL rasterises a strip) and the dither falling on other pixels; side by side the drops are the same drops in the same places. Nothing on foot falls back now except the aurora, snow, ash and dust, the 2-D rainbow, and the under-deck clouds where the volume isn't on.

**What it costs.** The first timing in rain at 1080p was a regression: 27 to 28 ms of CPU at the median with the switch on, against 17 to 20 off. Timers on the three new costs put it in building the shapes, 12 ms a frame: the overcast patches 7.0 ms (a 16 by 64 polar mesh each, every point worked out four times), the sun's halo 2.1, the ridge and ground 1.8, the rain 1.0. The emitter also read the `DOMMatrix`'s six fields for every vertex, and those are binding getters. Now the fields are read once a shape, a mesh works each point out once into a grid, the patches take 4 rings by 32 (along a ray from the centre the gradient is linear in the ring's fraction, so the rings only have to catch the stops), and the rain's band colours are made once a call. That's 1.6 ms a frame to build, 18,006 vertices instead of 45,150, plus 0.6 ms painting the held layers onto the puddles' sky strip and 0.1 ms drawing them. The night overcast picture is no further off for the coarser meshes (3,328 pixels over 24 levels, against 3,646).

| Rain, 13:00, 1080p, live, two pairs alternated | CPU p50 | p95 | p99 | Frames under 16.7 ms |
|---|---|---|---|---|
| Off | 21.5, 19.0 | 58.9, 46.9 | 86.5, 90.1 | 13%, 23% |
| On | 21.0, 18.4 | 43.7, 42.0 | 70.2, 66.6 | 7%, 22% |

So it's level on the CPU, within the run-to-run noise at the median and a little better in the tail. It was never going to be a CPU saving on its own: the 2-D layers were 1.7 ms in rain, and recording them costs about the same. What it buys is the frame's whole bottom half in GL, which redraw-only frames need. The switch stays at 0 until the layers over the world are in GL too.

**Over the world, still 2-D on foot:** the water split, the near rain curtain, the cloud volume's paste, searchlights and fireworks at night, the night lift (a soft-light fill), the region grade, heat shimmer (it reads the frame back), the fog washes, vapour trails, lens flare, the vignette, lightning, the glass or crossing layer, the foot rain over the frame and the hit flash. The blends (soft-light, the region grade's hue, the shimmer's read-back) have to be the composite's last term, so they go last, as the order above says.

**The layers over the world (2026-12-12), `RENDER_TUNE.overGL`, off by default; it needs `skyUnderGL`.** The world pass leaves its picture in the GL canvas (`hold`, `held` on its result) instead of handing it over, and what's recorded after it goes on top through the same `UNDER` list, now in a second phase. The near rain curtain records its drops there, the lit ones too (`underLine`). The cloud volume's pass then draws the held layers over the world without clearing it (`drawUnder`'s `keep`), marches the deck, and composites it over both (`over` on the composite; the volume's own `over`, which keeps the float target's colour, is a different thing). Then the one paste. Where there's no deck, or a 2-D draw has to land on top first (the virga shafts, a whiteout, 2-D faces, the water split), `underFlush` pastes the held canvas through `glOverPass` at that moment, so the order never changes. `__UNDER.rel` counts which way each frame went: on Marrow at night every frame (602) went with the deck, and in rain by day every frame through `glOverPass`, because the virga shafts are 2-D.

Two faults found on the way. `drawUnder` cleared the canvas before drawing, which under the world is right and over it wiped the city; it takes `keep` now. And the rain's light census (`rainCensus`) took a glow's colour as it came, which from the Curtain's bastions and anchors and an authored model's glow is an `"r,g,b"` string; the drops indexed it as an array, so they got single digits for colours, or NaN where the string's third character is a comma, and the canvas drew those in the curtain's plain colour. GL drew them olive (blue lost), which is how it showed. The census reads the string once now, so a drop by one of those lights takes its colour, as the census meant, in both paths.

**How it compares.** The same still view off, on, off, on, at 1080p: at night 41,335 pixels over 2 levels between off and on against 73,921 between two offs, nothing out of place; in rain by day 4,068 over 24 levels and at night 1,819, all at the near drops' edges (the canvas draws its sprite crisper, GL's three bands come out a little softer and wider, the same drops in the same places).

| Rain at night, 1080p, live, two pairs alternated | CPU p50 | p95 | p99 | Frames under 16.7 ms |
|---|---|---|---|---|
| Off | 18.3, 18.8 | 51.5, 49.9 | 117.1, 109.9 | 30%, 29% |
| On | 17.0, 19.7 | 40.3, 43.1 | 94.4, 91.1 | 46%, 15% |

The median is the same within the noise; the tail is better in both pairs, by about 9 ms at p95 and 20 at p99, which is one transferred bitmap and one paste fewer a frame. It stays off until the sky is held too and the grades are in GL.

**The sky held and the grades in GL (2026-12-13), `RENDER_TUNE.skyHold` and `gradeGL`, off by default; they need `overGL`.** With `skyHold` the GL sky pass leaves the sky in the canvas (`hold` on `glSkyPass`), the layers under the world draw over it (`keep`), and the world composites over all of it (`over`), so the frame is one canvas from the sky up. Where the world pass can't draw over it (the canvas a different size, a lost HDR target, TAA) it hands the sky back as a bitmap to paste first (`skyBack`). A 2-D draw that has to land on the sky first pastes it then, through `glOverPass`, as the held world does. With `gradeGL` the cloud pass keeps the canvas instead of handing it over (`keep`, `kept`), the marks block lets it wait unless a mark will really draw this frame, and at the grade point the release runs the grades in GL first (`gl/grade.js`). The night lift, the region grade and the storm grade are now lists of fills (`regionGradeOps`, `stormGradeOps`, one `{ m, a, c | g, r }` each), which the canvas paints with `paintGrade` and the shader runs with `drawGrade`; the canvas copy is bit-exact against the functions they replaced. The shader does the canvas's blend sums (W3C compositing: soft-light, saturation's SetLum and SetSat, multiply, lighten, source-over, lighter), unpremultiplied gradients and the eight-bit rounding after each fill, on a copy of the frame (`copyTexSubImage2D`, which resolves a multisampled canvas). Against the canvas on a test picture: within 4 levels on 99.98% of channels and 9 at most, a level or two on every fill alone.

Three things had to move with it. **The wet road's sky strip** was copied off the 2-D canvas, so the world pass now takes it from the held sky in GL (`gl/sky-strip.js`, `skyStripGL`), with the layers under the world drawn on it first as the 2-D strip has them; a sky pasted early copies it off the canvas after the paste. **The aurora** painted in 2-D between the sky and the ground and released the sky on every clear night; it's recorded now as an image in the under list (`underImage`: a canvas drawn as a textured quad, in its place in the order, `add` for 'lighter') with its horizon glow as a grid (`underGrid`). (Since 2026-12-29 the sky shader draws the aurora itself, by direction, and nothing calls `underImage`.) **The Curtain's free-end anchors** painted their field and lit mouth (`curtainPanel`, `litQuad`) in 2-D straight onto the frame during the sweep, under the world's paste, though the anchor's header said every part of it was depth-tested; under a held sky they vanished. Both go to the GL curtain layer now when its sink is filling: a segment carries its own bands, rain and strike rim, and a flat quad (`q`, `rgb`) is a colour added at its alpha. The South Gate, a mark with its sinks nulled, keeps painting in 2-D and pastes what's held first. `curtainend.mjs` counts the wall's segments apart from the ends' pieces and checks the pieces reach the layer.

A tripwire on the frame's 2-D canvas (any fill, stroke or image while a whole frame waits in GL) found the anchor; with it fixed it found nothing on the night walk, and every one of its frames went out through the grade release (`__UNDER.rel.grade`).

**How it compares.** The same still view on Marrow at 1080p, with the clocks frozen, shot five times: off, the sky held, the grades in GL, off, the grades in GL. Pixels that differ by more than 2 levels, then by more than 24, then the largest difference:

| | Off against off | Off against sky held | Off against grades in GL | Grades in GL against grades in GL |
|---|---|---|---|---|
| Clear night | 89,888 / 27 / 37 | 37,590 / 18 / 32 | 133,584 / 104 / 36 | 67,596 / 18 / 37 |
| Clear day | 773 / 0 / 6 | 345 / 0 / 6 | 12,270 / 0 / 7 | 834 / 0 / 7 |
| Rain by day | 1,635 / 0 / 6 | 2,931 / 0 / 6 | 45,644 / 0 / 6 | 2,170 / 0 / 8 |

The sky held is inside the noise. The grades in GL move more pixels by a level or two (the eight-bit sums don't round the same way as the canvas's), with no shift overall (0.05 of a level on average at night) and the same picture by eye; at night the 104 larger ones are the dither's mottle on two facades, which the region grade's hue swing blows up, as it did for the layers under the world.

| Clear night, 1080p, live | CPU p50 | p95 | p99 | Frames under 16.7 ms |
|---|---|---|---|---|
| Off (`overGL` and `skyUnderGL` on) | 17.9 | 32.5 | 57.9 | 27% |
| Sky held, grades in GL | 16.4, 18.4 | 29.2, 44.4 | 53.8, 76.8 | 54%, 16% |

Level on the CPU: the two runs with it on bracket the one without, and every frame of them went out through the grade release. It was never a CPU saving: the canvas's full-screen fills are composited on the GPU too. What it buys is the frame from the sky to the grades as one GL canvas and one paste, which redraw-only frames need. Both switches stay at 0 until those are built. (A fourth run was lost to a bench script that read the result wrong.)

**What still goes to 2-D before the grades:** a mark that really draws (searchlights over a no-fly cell, contacts, missiles, fireworks, the bombsight), the own ship in a chase view, a truck's landing light, the speed lines, the virga shafts, a whiteout, 2-D faces (`FACE_SINK`), the water split and the South Gate. Each pastes the held canvas where it lands, so the order holds; on foot on Marrow none of them drew.

**Gates after this step (2026-12-13).** `curtainlockdown` counted the lit quads the Curtain anchors now send to the GL curtain as wall segments; it counts the field alone, and also checks that every lit quad takes the alarm's colours in a lockdown. The GL grade, the sky strip, the under pass and the foot worker's loop test build their programs and textures with `gl/core` (`layerProgram`, `texture2D`, `filterBound`), as `core-lint` asks. `glopts` exempts the cloud pass's `held` and `keep`, which come whole from its own hook. The decal layer's indexed multi-draw falls back to single draws when a GL has only the arrays call, as the gates' stand-in does. `footwork`'s baseline was rewritten: the kept bastions (`bastionKeep`) build each tile's plate once, four arena misses on the Marrow walk (5 to 9) for 130 fewer loose records a frame at the median (489 to 359) and 6,400 fewer floats. The baseline was taken from the whole working tree, peers' changes included.

### Step 3: frames that only redraw (started 2026-12-13)

**What a frame costs, split** (1080p, on foot on Marrow, Lite, the sky to the grades in GL, live, 301 frames): the build (the sweep, the models and the street, `world:build`) is 7.6 ms a frame and the GL pass (`world:gl`) 10.2. So a frame that skips the build saves about 7 ms, and still pays the GL pass. One thread can't reach 120 Hz this way alone; the GL pass has to get cheaper too.

**Built** (`RENDER_TUNE.splitFrame`, 0 by default, windshield.js `splitRedraw` and `splitKeep`). After a frame that builds, the next `splitFrame` frames on foot skip the build and hand the world pass the last build's records (its cells and every sink) with this frame's camera. The records are in the build's frame: points relative to where the eye's tile offset (`mapOffset`) was. So the camera is made again with a new `shift` argument to `makeCam`: the craft's offset put back to the build's and the eye's offset moved by the difference, which leaves the eye where it is now and the window's records and the build's records both landing right. With no `shift`, makeCam is what it was (`freecam` and `glparity` pass). Everything the build doesn't make is the redraw frame's own: the floor and its sea, the clouds, the held sky and the layers under the world, the rooms near you, the street doors, the wind in the plants, the frame's size. To share it, the hook's option list became `glWorldOpts` and its result handling `glWorldOut`, called by both.

A frame builds instead:
- in a new window, at a new size or device-pixel ratio, or under a banked seat's overscan;
- past the guard: the eye moved more than 0.2 tiles, turned more than 0.14 rad (8°) or rose more than 0.05 tiles since the build (`SPLIT_GUARD`);
- in a vehicle of your own (its hull is drawn where the eye is), or with 2-D faces in the build (they're painted in the build's place);
- not on foot (`v.freeCam`), or after a frame between that didn't paint this chain.

`globalThis.__split` counts redraws, builds and why a frame built.

**Checked** by `scripts/perf/split-check.mjs` (in the gate list): the frame after a build redraws and hands the pass the build's own lists; 965 points of the build's frame land where a fresh build's camera puts the same world points after the offset moved, the worst 2.3e-10 px off; the redraw's eye is the fresh eye; the floor and the size are the frame's own; and it builds after a turn or a jump past the guard, in a new window, with the switch at 0, and only `splitFrame` redraws a build.

**Measured, 1080p, live, two pairs alternated:**

| | Median | p95 | p99 | Under 16.7 ms | Redraw frames, median |
|---|---|---|---|---|---|
| Off | 17.9 / 16.3 | 41.0 / 29.2 | 134 / 77 | 36% / 57% | |
| `splitFrame` 1 | 14.4 / 15.6 | 30.8 / 31.6 | 59 / 49 | 72% / 59% | 11.9 / 12.7 |

Half the frames redrew (150 of 301), and almost none built for the guard. The tail is better in both pairs and the median by 0.7 to 3.5 ms. A redraw frame is about 12 ms: the GL pass's 9.4 and the rest of the frame (the sky, the layers under and over the world, the grades). Headless (`movecost marrow foot --gl --lite --prof --rows --glpt`, a GL that does nothing) a redraw paints in 5.1 ms against 13.2 for a build, and its GL pass is 4 ms of CPU: the main draw 1.0 (the prop shadow map's 0.75, which runs every other frame and so always lands on the redraw), strokes 0.48, the solids' upload 0.45, decals 0.34, the ground 0.24, the skyline 0.19. No one thing.

**What a redraw draws stale.** Anything the build placed on the CPU is where the build put it: a light's flicker and a sign's blink, the crowd's pose and the cars, billboards turned to the build's eye, the CPU culls (a building coming in at the edge of a turn shows a frame late, which is step 4's guard band), the occlusion answer and the rain's lights (`RAIN_LIGHTS`, with their screen positions). At one redraw a build that's at most one frame at 120 Hz. Whether any of it shows has to be looked at in play.

**A redraw keeps what the build sent (2026-12-13).** On the real GPU at 1080p the GL pass was still 10.7 ms of CPU on a redraw frame: sending the solids again 2.35 ms, the puddle mirror 1.13 (drawn on the redraws only), the crowd's draw 1.81, signs, ground, wires and lights 0.3 to 0.7 each. Now:
- The world pass tells the view which kind of frame it is (`splitFrame` on the pass's options, allowlisted in install.js; `view.splitFrame`). On a redraw `uploadSolids` keeps the build's upload and only steps the starling clouds, which move on the GPU from the clock; the lights, signs and wires keep theirs while their last upload was the frame's own (`upKeep`: the mirror sends its own signs and lights through the same layers and clears it).
- What ran every other frame or every fourth was phase-locked onto one kind of frame: the prop and lamp shadow maps, the mirror and the cloud cover's bake all landed on the redraws. A build now draws the maps and the mirror and the redraws keep them (`mapReuse`, `mirrorStill`), and a cover bake that's come of age is done a frame early on a build (`opts.splitFrame` on the cloud pass). Late frames aren't excused on a build: a build is late by nature, and excused it kept the mirror 433 times out of 604 and left it to the redraw.
- `globalThis.__mirrorWhy = {}` counts, by frame kind, whether the mirror was kept or drawn and why.

Headless the redraw's GL pass went from 4.0 to 1.5 ms and its paint from 5.1 to 2.9. The still-view comparison of a redraw against a fresh build is what it was before the uploads were kept (50,308 pixels over 2 levels, 13 over 24, largest 36, against two fresh frames' 31,844, 4 and 45): the redraw draws one build old, and keeping the uploads changed nothing in it.

**1080p, live, alternated (Marrow on foot, Lite, the sky to the grades in GL):**

| | Median | p95 | p99 | Under 8.3 ms | Under 16.7 ms | Redraw frames, median / p95 | Build frames, median |
|---|---|---|---|---|---|---|---|
| Off | 15.2 / 15.7 | 26.4 / 39.5 | 54.1 / 83.4 | 0% / 0% | 70% / 66% | | 15.2 / 15.7 |
| `splitFrame` 1 | 13.8 / 12.8 | 33.1 / 28.0 | 52.8 / 58.8 | 24% / 42% | 60% / 74% | 8.4 / 11.1, 7.6 / 9.1 | 19.8 / 16.7 |

A redraw frame is now at the 120 Hz line (8.3 ms) at the median, and two frames in five are under it. The build frames got heavier by the mirror and the maps they took over, and they set the tail. Where the redraw's 8 ms goes: the frame outside the world pass (the sky, the layers under and over the world, the grades, the composite) about 3.5, and the GL pass about 4.2 to 4.8, of which the mirror is 1.0 to 1.1 on the 40% of redraws whose camera moved past the mirror's slack (`glMirrorSlack` 0.02) since the build, the ground 0.55, the crowd 0.52, signs 0.42.

**Next.** The build frames: the build on its own thread (step 5), or the build split across two frames, so no frame carries all of it. And the rest of the redraw: the per-frame setup outside the world pass, and the mirror's slack on a redraw.

### Step 5: the build on its own thread (started 2026-12-13)

**Why a thread, not a split.** With redraws a pair of frames is about 8 ms of redraw and 17 to 20 of build, so 25 to 28 ms for two frames, against 16.6 at 120 Hz. Spread evenly that's about 13 ms a frame: a smoother 60, never 120. A build on another thread leaves the render thread doing what a redraw does now, every frame.

**What a build hands over can't go as objects.** `scripts/perf/build-weight.mjs` weighs what the world pass is handed on Marrow on foot: about 100,000 objects in 2.9 MB (the street kit's and models' records 60,000 of them, the cells 26,000). As a structured clone, which is what a postMessage of objects is, that's 24 ms to write on the build's thread and 35 ms to read on the render thread, more than the build. The same data as floats is 0.9 MB, and an ArrayBuffer transfers without a copy. So the build thread does what each layer's upload does on the CPU (records to float arrays) and hands over the arrays; the render thread only sends them to the GPU and draws.

**Tapes** (`gl/stream-tape.js`). A tape has a vertex stream's writes (`write`, `writeRange`, `reserve`, `writeAt`, and `compact`, the retained arena's rebuild, moved out of solids.js into gl/stream.js) and keeps the stream's allocation rule on the CPU, so it refuses what the stream would refuse, but touches no GL: each write is recorded with a copy of its floats. `playTape` sends a tape's writes to a real stream in order. `globalThis.__solidsTape = true` sends the solids' writes through tapes played at once.

**A packing GL** (`makePackGL`, gl/stream-tape.js). A layer made on it is the build's half: it compiles nothing and sends nothing, and every vertex stream it makes is a pack stream (gl/stream.js `makeVertexStream` checks `gl.__packer === true`), a tape that lasts, so its capacity follows the drawing half's stream write for write. Its `drain()` hands the writes over and the drawing half's own stream plays them (`play`). A retained arena (gl/retain.js) has `hand()` and `take(h)` the same way. So a layer needs only two small functions: `hand()` gives its streams' drains in the upload's order with the numbers its draw reads, and `take(h)` plays them and sets those numbers. The solids hand their kit's fade, the film split, the metals' sky, the arena's runs, spans, boxes and anchor; sprites, strokes, ground and the Curtain their counts and splits; the mass (context.js, not a layer object) records its whole-buffer layouts and kept ranges on a packing view and hands them with its ranges, count, bounds and build number. A view has `hand()` and `take(h)` over all of these.

**Textures** (decals and billboards paint theirs while they upload). On a packing GL a layer's upload records its texture work (`__packRec`, from creating a texture to its last `texParameteri`): textures as the build's ids, images as places in a list beside the hand. That list never goes through the clone: a worker sends its images as `ImageBitmap`s in the transfer list. The hand carries the log (`tx`, drained by `__texDrain`), and the drawing half plays it first (`playTex`) and finds a texture by the build's id (`texOf`). A layer's hand names its textures by id: the decals' batches, kept parts and white texture, the billboards' batches. A view's texture work is one log on its GL, so the first layer's hand to drain it carries it all, and `take` goes in the hand's order. A packing GL answers `getParameter` from the drawing half's limits (`makePackGL(glLimits(gl))`), so the decals size their atlas pages as the drawing half will.

**Checked** by `scripts/perf/hand-check.mjs` (in the gate list). Every layer records its own uploads and draws during a walk (`globalThis.__handCapture`, `handCaptureId`/`handCapture` in gl/stream-tape.js): 90 frames of Marrow on foot, then 60 in the next window over so the kept mass is recentred and written range by range. Then each layer instance's calls are played again into a layer that uploads and draws straight, and into a packing layer whose every hand goes through a structured clone (what a postMessage is) into a drawing layer. Both are on fake WebGL2s that hash every call they take: the call, its numbers, the bits of what's sent (only the floats sent, not the array they're sent from) and objects by the order they were first seen. After every upload and every draw the two hashes match, for the solids (153 uploads, 306 draws), the fauna, cloth, park trees, ground, sprites, strokes, the Curtain, decals and billboards (153 each, with 2,503 texture calls and 401 images handed over), and the mass through whole views (156 calls: 2 layouts, 8 range writes, and the same ranges, count, bounds and build number after each). The solids through a tape on one thread (`__solidsTape`) match straight too. An upload's texture work hashes apart from its buffer writes (the drawing half plays the textures first; each order sends the same), and objects a create call made are numbered by kind. Breaking a hand on purpose fails it: every decal batch on one texture fails at the first draw, a replay that skips a `texParameteri` fails at the first upload, a sprite hand without its blink clock fails at the first draw, a mass hand without its build number at the first upload, a tape with one float moved at frame 1.

**On the GPU** (1080p, Marrow on foot, every frame building, measured when the solids were the only layer handed over): the solids' upload is 2.30 ms a frame straight and 2.62 taped; the 0.3 ms is the tapes' copies, which go with the build. Playing the tapes, which is all the render thread would pay for the solids, is 0.12 ms a frame on average (median 0.1, p95 0.3, p99 1.0), against 2.62 for the whole upload (median 1.5, p95 6.1): about a twentieth.

**Redraws keep the ground, the Curtain and the billboards.** A frame that only redraws (splitFrame) uploaded all three again from the build's lists; they now keep the build's upload, as sprites, strokes and decals already did.

**What a redraw read of the build, and where each went** (`scripts/perf/split-reads.mjs` puts a read trap on every list a redraw hands the world pass, `globalThis.__splitTrap`; the trap hands a cache its own object through `__raw`, so a cache keyed on a list doesn't miss under it). Before this pass a redraw read 2.75 million cells, 4,056 scatter records, 1,304 sprites, 1,192 ship faces, 1,168 lights' worth of light state and 984 decals in 60 frames; it now reads none of the trapped lists.
- **pickLights** (world.js) scored every sprite against the camera each frame for the 32 light slots. It now ranks packed candidates (`lightCands`: position, alpha, the colour it lights with and wash, as Float64 so a slot key never crosses a step), packed once on a build and ranked against the redraw's own camera, so a redraw reads no sprite for its lights and the pack is the hand. Ranking from the pack is the old ranking: 3,000 random sprite lists and cameras, the gate on and off, gave the same lights in the same order, the light grid's whole list included. It cost 0.09 ms a frame at night before and is no cheaper; what it buys is the hand.
- **The ship split** (rig, flat and room faces) and **the window's key** are kept from the build on a redraw, keyed on the build's list.
- **The ground-height pass** (fauna, sprites and decals raised onto the relief, and the scatter's lift) runs on builds only.
- **The skyline strip** (`setSkyline`) is drawn on builds only. It was most of the reads: the city in the glass is drawn from the cells and the arms, and the arms call windshield's light functions (`mix`, `motionRamp`, `slumFaceK`). So the city reflected in a window follows the eye at the build's rate, at most a frame behind.
- **The billboards** were uploaded again on every redraw: the redraw flag was cleared before they drew. It now covers them.
- **Out of the trap's sight**: the solids' upload sorts the build's records into the fauna's, the crowd's, the close-up figures', the cloth's, the trees', the beasts' and the starlings' lists, and a redraw draws from those. **Fauna, cloth and the park trees now hand over** like the other layers. A mesh or a pose group is built from its kind, variant or pose alone, so the drawing half builds the ones the build built, in its order (logged on the packing GL), and plays each one's instances; the cloth's tag atlas goes as texture work. hand-check covers them (153 uploads each, all with records), and an instance count one too many fails each at its first draw. The check's fake GPUs now report a real card's sizes: at the old 16 pixels every bird's pose bake was too big, so the fauna was skipped and its check drew nothing.
- **Still on the build's objects**: the crowd and the close-up figures (their bakes and looks are built on the page as they're asked for, and under the fake WebGL the figure bake never finishes, so no headless walk has people to check: these need a check in the browser), the beasts (drawn straight from their records, 0.7 KB a frame as a clone) and the starlings (each cloud carries `course`, a closure over the map that gives the flock's centre at any time, and the GPU steps the birds from it; a build can hand a short table of centres instead). Rooms are built for each frame from the redraw's own camera.

**The split on one thread first** (`RENDER_TUNE.splitHand`, with `splitFrame`; world.js `glWorldPass`). A frame that builds runs the world pass on a scene of its own on a packing GL (`sceneGL(..., pack)`, its limits read once off a context made for the purpose), and the drawn scene takes its hand and draws the frame as a redraw. So every frame the drawn scene draws is a redraw, and all it has of a build is the hand. It's the worker's split with no thread, so each gap shows up where it's easy to check.
- The view's hand now also carries the fauna, cloth and trees, their instance counts, the setters a build calls with whole pages (the atlas's day, night, material and surface pages and its array layers, and the skyline: logged on the packing view and called again by the take), and the records the drawn side uploads itself: the people (their bodies and looks are built where they're drawn, so the take runs the close-up pick and the crowd's upload), the beasts and the starlings. A take marks every layer's upload as kept, as a build's own is.
- The world pass's own state from a build goes with it (`G_HAND`: the window and atlas keys, the anchor, the light pack, the ship split, the window key's cache), so the drawn scene never rebuilds the mass or the atlas.
- The GPU passes kept between builds (the mirror, the prop and lamp shadow maps) are drawn on the frame that takes a hand (`handFrame`), as a build frame draws them.

**Checked in the browser** (1280x720, Marrow on foot, the clocks held still, the redraw after a build, four stills alternating the switch): with the switch on the frame differs from the switch off on 35,375 and 35,637 pixels by more than 2 levels and 37 and 42 by more than 24, against 57,525 and 79 between two stills with it off. Same mean and spread of brightness. Over the whole route with the GL call counter, the drawn scene sends about what it did (1,242 KB a frame against 1,210) and 755 takes ran with no error. On one thread it costs: a build frame now runs the build's pass on the packing scene, the take and a redraw. Live at 720p, two pairs alternated, the switch on had a median of 15.8 and 17.1 ms against 13.3 and 12.3 off, and 50% of frames under 16.7 ms against 61 and 65%; under 8.3 ms was 42 and 33% on, 33 and 43% off. 604 takes a run, no errors. That cost is the price of checking the split here; with the build on its own thread, the render thread pays only the take and the redraw.

**The hand as data a worker can post** (2026-12-13). `RENDER_TUNE.splitHand` 2 sends every hand through `handClone` (gl/stream-tape.js) before the take: images (canvases, bitmaps, image data) are set aside by place, as a worker sends them in the transfer list, and anything else a structured clone refuses is counted by its path in `handStats.why`. 3 also hands the drawn scene empty lists and no cells, as a render worker would have them, so whatever it still reads of a build shows in a still. What each test found, and where it went:
- **The skyline** was the page setter called again with the build's cells and a function over them. The strip's update now returns its 64 bins of bytes and the hand carries those (`skyBytes`); the drawing side writes them to its texture.
- **The starlings**: each cloud carried three functions over the map, its `course` and each bird's wingbeat offset and landing spot. The course goes as a table of the centre every 25 ms across the span a step asks it for (murmur.js `courseTable`, read back linearly by `flockFrame`), and the two per-bird functions as arrays made once per flock and size. The flocks' height map (about 320 KB) goes once, when it changes, by number.
- **The atlas pages** go as images beside the hand. The world pass's hand no longer carries the atlas, its layers or the window key's cache, which only a build reads.
- **The ship split** goes as the own ship's and the cabin's faces only: the rest went into the solids' hand. On foot both are empty.
- **The window's key** (tens of KB of text) goes as a number that changes when it does, and the window's centre goes with it: the drawn scene read it from the first cell.
- **The mirror** drawn on a take frame now draws what the sprite and decal layers kept from the hand, as the main pass does, instead of sending the build's lists through them again. And when the mirror has sent the frame's list the main pass doesn't send the same list again (`upNow` in context.js).
- **The ground, the Curtain and the billboards** drew nothing when their list was empty, even holding the build's upload: in mode 3 the street lost its kerb lines (found by a bisect, one list put back a still at a time). The hand carries how long the build's lists were (`lens`) and the three draw from it.

A hand on Marrow on foot by day is about 550 KB at the median as a clone (1.0 MB at p95; the first, with the whole mass, 103 MB), most of it typed arrays the worker can transfer: the mass's range writes, the solids' 755 KB, strokes, decals and ground. With 2 and 3 every hand clones (32 of 32 headless, by day and at night; 25 of 25 in the browser at night with people on the street). One build is still made on the drawn scene: the first frame on foot, before it has a view to take a hand into.

Checked in the browser (1280x720, Marrow on foot at 21:00, the clocks held still, the redraw after a take):

| | Pixels > 2 levels | > 24 | Largest |
|---|---|---|---|
| Two stills, splitHand 0 | 74,855 | 9,594 | 159 |
| 0 against 2 (cloned) | 57,126 | 9 | 41 |
| 0 against 3 (empty lists) | 34,811 | 6 | 41 |

The 9,594 between two stills with the switch off is the frame's own variance at night (the stills are a build and a redraw a frame apart); with the switch on every still is a redraw and two of them differ on 7.

Over the whole route live (1280x720, 21:00) mode 3 made 604 takes with no errors. On one thread it costs more, as expected, since every build frame also clones its hand: 16.1 ms at the median and 50% of frames under 16.7 ms, against 12.5 ms and 65% with the switch off. The clone is what a postMessage costs, and it moves to the build's thread with the worker.

### Two threads: the build worker and the render worker (built 2026-12-13, `splitHand` 5)

`RENDER_TUNE.splitHand` 5 (with `splitFrame` 1) runs the build in a worker of its own. The foot worker starts it (`glass/foot-build-worker.js`), sends it the whole view it holds and then every view diff the page posts, and asks for a build with its newest camera whenever it has a new frame and no build is out. The build worker paints windshield's whole frame with `splitHand` 4, where the GL world pass runs only on a packing scene and returns its hand as plain data (`handPlain`), and posts the hand, the build's camera frame (`splitPlain(SPLIT_LAST)`) and its images (as ImageBitmaps, transferred). The foot worker draws every frame from the hands it has (`remoteRedraw`), with its own newest camera and its own sky and 2-D layers.

What it took to draw the right picture:
- **The camera goes with each build request.** The page sends the eye in `cam` messages apart from the view, so a build made from the view alone culled to wherever the eye last was in a `frame`.
- **Every hand is taken, in order.** A hand holds what its build changed since the one before (the mass's range writes, the streams' writes), so hands that arrive between two frames queue and the next frame takes them all. A frame the render worker has to build itself (a hand from another window or size) puts its scene out of step, so it asks for a fresh start: `reset` drops the build worker's packing scenes, its next hand is a whole one, and hands stamped with the old epoch are dropped.
- **`remote` and `handIn` are on install.js's allowlist.** They were left off it, so the world pass never saw a hand: the render worker drew every frame as a scene of its own with no cells, an empty mass under the sky and the street furniture. The two-worker numbers measured before this (p50 9.5 and 6.9 ms) were of that empty city and are withdrawn.
- **A scene drawn from hands never builds its own mass on a redraw.** Its window key, epoch and Lite ring are the build's, a few hundred ms old; the redraw's own (the Lite ring's centre follows the camera) differ, and the test would build the mass again from the redraw's cells, which it has none of. It's skipped and counted in `handStats.redrawWould`.

With those, the render worker's frame at the end of the route matches the same view built locally on that thread, and its mass holds what the hands carry (473,112 vertices, 267 takes). `__footShotNow` and `__footLocalShot` grab the two for a harness; `__footPassRead` reads the thread's CPU by pass when the tune has `passCpuProbe`.

| marrow-foot-game, worker, 1280x720, 21:00 | Paint p50 | Frames a second | Hands |
|---|---|---|---|
| `splitHand` 0 (the worker builds every frame) | 43.4 ms | 21.9 | |
| `splitHand` 5 (two workers) | 20.7 ms (30.5 in a second run) | 39.1 (24.5) | 487 (266) |

The build worker made a hand every 58 ms or so once warm, and its first build took 45 s, against 28 to 38 s before the camera went with it: the cold first build of the whole window is the build worker's, and until it lands the render worker builds for itself. About 45% of redraws were past the guard (`handRemote.past`), so the guard band (item 4) is needed before this can be on.

Where the render worker's frame goes (`__passCpu`, mean per frame painted, 1,749 frames):

| Pass | ms a frame | Note |
|---|---|---|
| Puddle mirror | 4.0 | drawn on 73% of frames: the camera moves past its slack every frame on a walk, and there are no build frames to put it on |
| People | 3.7 | the crowd's draw, not its uploads (see the next section) |
| Taking hands | 3.3 | about 12 ms on a frame that takes one |
| Close-up figures | 2.8 | on 417 frames |
| Solids, ground, haze fade | 1.3 to 1.5 each | |

### The render worker's mirror and people (2026-12-13)

**The mirror, kept while the camera moves (`RENDER_TUNE.glMirrorReproj`, default 0).** Each reader of the reflection (the ground's puddles, the sea and the street kit's wet lane) samples it at the fragment's own screen position. That's right only in the frame the mirror was drawn in, so a frame could keep the mirror only while the view held still. But where a point of the mirror's plane lay in the frame the mirror was drawn from is a projective map of where it lies now: one 3 by 3 homography, built from the two view-projections at z = 0 (`planeHomography` in `gl/mirror.js`). The three readers take it as `uReflH` and read through `reflUV`. With the switch on, the mirror is kept for up to `glMirrorReprojEvery` frames (3) on any kind of frame. It's drawn again when the window's frame moves, when the canvas changes size, or when a point of this frame that sees the plane lands more than 3% outside the old frame. A turn comes out exact; a step is off only by the parallax of what stands off the plane, which the flat mirror already is.

- **The sums.** In Node, the homography maps 200 random points of the plane between two cameras to within 2e-5 in NDC.
- **The picture.** A test hold (`globalThis.__mirrorFreeze = {}`) draws the mirror at one view and keeps it for every paint of a still four views on, at night in rain. On the 90 or so pixels where an uncorrected stale mirror differs from a fresh one by more than 8 levels, the stale one is off by 5.4 levels on average, the reprojected one by 3.0, and two fresh stills by 2.1 to 2.9. `glMirrorReproj` 2 is that uncorrected control. On this route the reflection is faint, so over the whole frame all three are within the stills' own noise.
- **The cost on the render worker** (720p, two pairs, switch off then on): the mirror was drawn on 75% and 77% of frames, at 3.2 and 5.0 ms a frame; with the switch on, 41% and 42%, at 1.8 and 1.7 ms. Most of the draws left were on the frames that build for themselves past the guard, which still forced one. Build frames now keep it too, and a third run drew it on 34% of frames, the age limit alone. That run's timings aren't usable: the gates were running beside it.
- **A trap.** windshield.js builds the GL hook's options by name, as install.js does, and `glopts` checks only install.js's list. The first picture check measured nothing, because the switch never got past windshield.js.

**The people.** The 3.7 ms in the table above wasn't uploads: the crowd uploads its records only when a hand arrives (context.js `viewTake`). It was the draw. The crowd draws its outfit bodies and heads twice, ink then lit, setting four uniforms and two textures for every body mesh and re-pointing eleven instance attributes for every run of heads. `ACTOR_CALLS.lean` (default 1, `gl/actors.js`) sets a value only when it differs from the last one set in the pass, and re-points a run of heads only when its first instance or the stream's buffer changes. On the page, four runs alternated, the crowd's time in GL state calls fell from 0.40 and 0.39 ms a frame to 0.27 and 0.25. The whole crowd draw costs about 0.6 ms there.

**Why the worker said 3.7.** The same draw timed at about 5 ms on the render worker against 0.6 on the page. The render worker paints about 40 frames a second at a 12.7 ms CPU median, so its CPU isn't what holds it. Most likely its GL calls wait when the GPU process is behind, and the wait lands on whichever pass happens to block; the crowd's heads were where it landed. So per-pass CPU on the worker says where it waited, not what a pass costs, and the worker's next limit is probably the GPU, which is phase 7. GPU timer queries on the worker would settle it.

### What holds the render worker: the GPU (measured 2026-12-13)

The render worker now times its own GPU work (tune key `gpuProbe`, read with `__footGpuRead`). Each frame painted gets a collector from `gl/core/timer.js`. Every timed pass is a query, plus a whole-frame query named `rest` on the world's context, which catches what that context does outside any named pass. Results are read when the GPU answers, never waited on. The means below cover the 75 s warm-up as well as the timed walk; the walk is about 250 frames of the 2,400 to 3,000.

Two bugs in the shared pass timer turned up on the way, both fixed:
- **Nesting.** A pass decided whether to pause an open query by looking only at the top of the pass stack. With a pass on another context in between, it opened a second query on a context that already had one: `GL_INVALID_OPERATION`, three in a row, and the worker gave the street back. It now keeps the open query per context.
- **Wrapped contexts.** ROOM's passes hold a redirected view of the context (`core/redirect.js`), a different object on the same context. The open-query map is keyed by `gl.__raw`.

One `GL_INVALID_OPERATION` is still left, inside the water pass on the first frame, before the whole-frame query exists. It happens once, so it doesn't trip the worker's check of three in a row.

Marrow on foot, Lite, `splitHand` 5, `glMirrorReproj` 1, one run at each size:

| Canvas | GPU p50 | GPU p95 | Worker CPU p50 | Painted a second |
|---|---|---|---|---|
| 640x360 | 10.4 ms | 28.1 | 15.5 ms | 49 |
| 1280x720 | 15.6 ms | 34.6 | 9.7 ms | 48 |
| 1920x1080 | 18.3 ms | 35.1 | 12.9 ms | 43 |

The page's frames came every 16.7 ms in every run (the pane is at 60 Hz), so the worker can't paint more than 60 a second here whatever it costs; it paints 43 to 49 because the GPU takes longer than that.

GPU time a frame, by pass (mean over every frame timed):

| Pass | 360p | 720p | 1080p |
|---|---|---|---|
| Mass | 3.1 | 4.4 | 6.0 |
| Mirror | 3.5 | 3.7 | 2.9 |
| Solids | 2.4 | 2.9 | 2.1 |
| `rest` (outside any pass) | 1.0 | 2.0 | 4.2 |
| Floor | 0.2 | 0.8 | 1.4 |
| SSAO, fade, cloud volume, people | 0.3 to 0.8 each | 0.5 to 0.9 each | 0.5 to 0.8 each |

**What it means:**
- **The GPU is what holds the frame now**, even at 720p, and it's already past 8.3 ms at the smallest canvas.
- **About 9 to 10 ms of it doesn't depend on resolution.** Fitting the three medians gives about 9.4 ms fixed plus about 4.3 ms per million pixels. At 1080p that's roughly 9.5 fixed and 9 that scales.
- **Upscaling isn't enough on its own.** Phase 7's temporal upscaling at 0.67 a side would take the 1080p frame from about 18 ms to about 13, still over 8.3. The geometry has to cost less too.
- **The mirror is most of the fixed part.** It's drawn on about a third of frames and costs about 3.5 ms a frame whatever the resolution, so about 10 ms each time it's drawn. It draws the city's geometry a second time, at half resolution, from a reflected camera. The mass and the solids are most of the rest, and they're drawn more than once a frame: the main pass, the mirror, the depth prepass for SSAO and the occlusion depth.
- **`rest` scales with the canvas**, about 4 ms at 1080p. It's full-screen work outside a named pass, most likely the multisample resolve, clears and copies between targets. Naming those passes is the first step there.

**Next.** The fixed part first, since upscaling can't reach it. That's the next section.

### The mass buffer's hint (2026-12-13)

Setting out to cut the mirror's geometry, the first measurements didn't fit. A depth-only draw of the mass (294,000 vertices in about 20 runs, at the mirror's half size) cost about 2.3 ms of GPU. That's far too slow for this card's vertex rate, and drawing depth first made the mirror slower, not faster, so the cost wasn't overdraw either.

**The cause.** The kept mass is laid out once and patched by range, and it was made with `DYNAMIC_DRAW` for that. ANGLE on D3D11, which is what Chrome draws WebGL with on Windows, keeps a dynamic buffer where the GPU reads it slowly. Every pass that draws the mass paid for it: the main view, the reflection, SSAO's depth and the sun's shadow map. `glMassStatic` (on) makes the kept mass `STATIC_DRAW`. The range writes work the same on a static buffer, so nothing else changes (`context.js setMassHint`, called by the world pass on every view, a drawing view included).

**How it was measured.** One run per setting couldn't separate a change of a few ms: a GPU timer counts the GPU's time whoever used it, and the same pass read 2.1 ms in one run and 4.3 in another. The route bench has a new mode for this, `abGpu` (with `shot`): it holds one view and the clocks still, then alternates the settings round by round and times each frame's GPU work by pass, so drift falls on every setting alike. Marrow at 22:00 in rain, 1080p, the mirror drawn every frame, 100 to 120 frames a setting:

| Setting | GPU median | GPU mean |
|---|---|---|
| Dynamic mass (before) | 27.2 ms | 39.9 ms |
| Static mass | 20.2 ms | 21.4 ms |
| Static, and the mass drawn depth first | 21.0 ms | 22.6 ms |

The main mass went from 8.0 ms to 6.1, the mirror's from 4.0 to 1.8, SSAO from 1.7 to 0.16, and the time outside any named pass from 13 to 4.5. The mean fell further than the median because the slowest frames went.

The same hint on the retained arenas (`gl/retain.js`, the solids' own) and the rooms' meshes made no difference (median 18.4 ms against 18.6), so they keep `DYNAMIC_DRAW`. Depth first didn't help in the mirror or the main view either way, so neither is kept.

**The mirror's solids, culled to its view.** The reflection's solids draw was never handed the cull, so every kept group went to the GPU whatever the reflected camera could see. `glMirrorCull` (on) culls them as the main pass does. It's exact, and it saved about 1.4 ms a reflection. `glMirrorReach` (off) is a test dial that also culls the mirror's mass and solids past a distance ahead of the eye. At 12 tiles it saved about another 2 ms a reflection before the static hint, but it changes the picture: a puddle near the horizon shows the skyline.

**Picture.** Stills of the held view, each switch off, on and off again: off against on differs on fewer pixels than two stills with it off do (37,048 against 67,884 pixels more than 2 levels apart for the cull; 33,937 against 62,554 for the hint), and none by more than 24 levels.

Both on, against both off, on the held view: GPU median 31.2 ms to 22.2, mean 37.8 to 24.1.

**The render worker**, Marrow on foot, Lite, `splitHand` 5, `glMirrorReproj` 1, as in the table above:

| Canvas | GPU p50 | GPU p95 | Worker CPU p50 | Painted a second |
|---|---|---|---|---|
| 1280x720, before | 15.6 ms | 34.6 | 9.7 ms | 48 |
| 1280x720, now | 9.2 ms | 20.9 | 8.1 ms | 59.6 (the pane's 60 Hz) |
| 1920x1080, before | 18.3 ms | 35.1 | 12.9 ms | 43 |
| 1920x1080, now | 14.7 ms | 27.0 | 8.8 ms | 48 |

At 1080p the biggest passes are now the mass (4.4 ms a frame, the sun's shadow map included), the time outside any named pass (4.0), the solids (2.2) and the floor (1.3). A reflection costs about 4 ms when it's drawn, on a third of frames.

**Next.** Name the passes inside `rest` and split the sun's shadow map out of `mass`, so the next measurement says which full-screen pass and which shadow work cost what. Then the guard band (item 4), the take spread over frames, and the cold first build.

### The guard band (built 2026-12-13, `splitGuard`)

A redraw draws its build's records from where the eye is now. The GPU culls what's off the screen, but it can't draw what the build never made, and the build's culls ask where the eye was: a building off the side of the canvas runs no arm and sends no Lite signs or lights, a tile behind the eye isn't an item, bare ground past 9 tiles gets no dressing. Turn or step and those come into view one build late.

**Measured** by a new check, `scripts/perf/guard-check.mjs` (in the gate list, about 16 s). It builds at an eye, builds again fresh with the eye turned or stepped, and counts the tiles on the second screen whose arms or Lite records ran in the second build and not the first, by why the first dropped them (`globalThis.__runLog`, read in windshield's sweep). On Lite, four eyes on Marrow, without the band:

| Change | Off the side | Behind the eye | Dressing ring | Haze edge |
|---|---|---|---|---|
| Turn 5° | 8 | 2 | 12 | 4 |
| Turn 20° | 73 | 3 | 20 | 16 |
| Step 0.4 ahead | 0 | 0 | 14 | 2 |
| Step 0.4 back | 7 | 7 | 0 | 0 |
| Turn 15°, step 0.3 | 39 | 0 | 24 | 10 |

**Built** (`RENDER_TUNE.splitGuard`, 1 by default, which does nothing while `splitFrame` is 0; windshield.js `guardFor`, `GUARD`, `SPLIT_BAND`, `splitPast`). With `splitFrame` on, a build culls as if the eye had already turned and stepped as far as its redraws may go:
- off the side (`offCanvasLaterally`, so the arms, the Lite signs and lights and the side scatter): each side's half-angle widened by its turn, the tile by the step;
- a landmark's off-screen tests (`markOffScreen`, `markBillboard`) the same way;
- behind the eye: the furthest forward the tile can be inside the band;
- the dressing ring (`HIGH_DRESS`): the nearest.

The build records its band (`L.g`: left turn, right turn, step) and its redraws are held to it (`splitPast`), on the page and in the render worker. The far edge isn't widened: a record's haze fade is baked at its build's eye, so a tile let in past it would draw at the alpha it had there, which is 0, and the fade steps at the build's rate either way. That's what's left, and it's at the haze.

**The turn is what costs, so it follows the eye.** On the headless walk, widened 20° both ways a build ran about 55% longer and wrote 2.4 times the floats (the near arms beside the canvas run); widened by a 0.2-tile step alone, 4% longer. So the turn is sized from the last three builds' turns: 2.5 times the turn since the build before on the side the eye is turning to, 4° (`GUARD_MIN`) on the other, at most 34°. The step is fixed at `splitBandMove` (0.4 tiles). On the walk that costs about 15% more floats a build and no CPU the runs can tell apart.

**Checked.** With the band (`splitGuard` 2, 20° both ways), no change inside it misses a tile; past it (a 30° turn) the check finds the misses again. Following the eye (`splitGuard` 3) after a 6° turn right, the band is 19° right and 4° left: turns of 18° right and 3.5° left miss nothing, and a 12° turn left misses three tiles off the side, as it should.

On screen a guarded build should differ from an unguarded one only in the dressing ring, which reaches a little past 9 tiles where the band lets it: everything else it adds is off the screen or behind the eye. That's from the code, not a picture comparison, which hasn't been run.

**In the two workers** (`splitHand` 5, 1280x720, the pane at 60 Hz), redraws past their build's guard:

| | Redraws | Past the guard |
|---|---|---|
| No band (8° and 0.2 tiles) | 808 | 538 (67%) |
| The band following the eye | 4,141 | 600 (14%), all on the step |

With the band the render worker drew at the pane's 60 a second (paint p50 9.3 ms), a hand landed about every 25 ms, and hands were 2 frames old as they landed (`__footBuild().lag`). None of the redraws left past the guard was a turn. They come in stretches of up to 95 redraws with no new hand: the bench's warm-up loops its 6-tile walk, so the eye jumps about 6 tiles back each lap, and the build worker now and then takes long (its cold first build took 22 s on this run and never finished inside 75 s on another). `handRemote.why` counts the reasons, and `__footHandLog(true)` in the render worker logs each past redraw's step, turn and redraws since a hand (`handRemote.log`).

**Next.** The cold first build (fixed below, "The first build") and the slow builds of a new window, which are what's left of the redraws past the guard. Then `splitFrame` and `splitHand` on in the game, and a look at 120 Hz on the real monitor.


### The first build (2026-12-13, `liteWaitMass`)

The build worker's first build took 10 to 30 s, and the first hand landed 19 to 38 s after the street opened. Until then the render worker built for itself, and its own first paint took 6 to 8 s.

**Why.** The build worker starts with GLASS Lite's index and no chunks. The sweep already waits for a building's chunk (`liteWait`, 2 s), but the GL pass's mass is built from its own list of every building in the window (`GL_CELLS`), and it captures any building the bake can't answer for by running its arm twice, day and night. On a cold start that was the whole window: 8,058 arm runs in one first build, shacks 12 s, ruins 9 s, the kit 8 s, all inside `gl:hook`. The chunks then landed and the mass was built again from the bake, so the work was thrown away. The page and the render worker paid the same on their first paints.

**Fixed.** That list now leaves out a building whose chunk is still loading, on the same rule and the same 2 s as the sweep (`RENDER_TUNE.liteWaitMass`, on; windshield.js, before the GL cell loop). The list isn't kept while one is left out, so the next paint asks again, and the building's mass comes with its chunk. A building in no chunk, or one whose chunk is late past `liteWait`, is captured from its arm as before.

| Live, 1280x720, both workers | First build | First hand lands | Slowest build | Render worker's first paint |
|---|---|---|---|---|
| Before (three runs) | 10.4 / 13.2 / 30.5 s | 19.5 / 21.9 / 38.5 s | 13.3 to 30.6 s | 6.4 / 8.1 s |
| After (two runs) | 2.0 / 1.9 s | 5.7 / 6.4 s | 3.2 / 3.9 s | 1.7 s |

Once the chunks are in, the scene is the same either way: 76,288 faces on the render worker's last frame in both. The first builds' stages and profile are recorded (`__footBuild().first`, the build worker's first three builds; `own`, the render worker's first twelve paints).

**What's left.** The build that lands the chunks still takes about 1.8 s: the Coliseum's arm (its roof keeps it off the bake, about 0.7 s) and the occluder's first pass (about 0.6 s). And the bench's warm-up loops its walk, jumping 6 tiles back each lap, so each lap's first build is a new window; that's what the 14 to 20% of redraws past the guard come from.


### The split on by default, in the worker (2026-12-13, `footSplit`)

`RENDER_TUNE.footSplit` (1) turns the split on in the street's worker alone: while the page has set neither `splitFrame` nor `splitHand`, the worker runs as `splitFrame` 1 and `splitHand` 5, so its frames are redraws from a build worker's hands with the guard band (`splitGuard` 1) and the first-build fix (`liteWaitMass` 1). The page's own paint never splits, so everything the page paints stays as it was: a phone (which never runs the worker), a room you're inside, a scene, the photo camera, a room the worker can't make. A bench or the console that sets `splitFrame` or `splitHand` on the page still decides; 0 turns it off.

**Not yet seen in play.** The pane is narrow and touch, so the game calls it a phone and keeps the street on the page; on the test server's origin `localStorage.architect_gl_tier = 'full'` gets past that. Then the view stayed in the Clone Facility and O'Toole's after the server had walked the guest out (the one-world rooms bug already reported, and a room cutscene), so the page kept the street throughout. What's checked is the bench's recorded walk and the gates (foot-worker-smoke, split-check, hand-check, guard-check, parse and imports). On the bench with the page's `splitFrame` and `splitHand` left at 0, the worker split by itself: 367 hands, 1,885 redraws drawn from them and none built locally, 59.9 frames a second at 1280x720 (paint p50 9.3 ms). 38% of the redraws were past their build's guard against 14 to 20% before, on a 45 s warm-up with the game running in another tab of the same browser; the slowest build was 5.3 s.


### Naming the GPU passes (2026-12-13)

The render worker's GPU probe (`gpuProbe`, `__footGpuRead`) left 4 ms a frame at 1080p under `rest`, and put the sun's shadow map in `mass`. Every view method the world pass calls now has a name (context.js `TIMED_PASSES`: `target`, `taasplit`, `rain`, `snow`, `fog`, `pano`, `drift`, `bolts`, `seabed`, `fish`, `volcano`), and so do the sky, the layers over a held world and the grade (world.js `timedOn`: `sky`, `over`, `grade`). The sun's map was already its own (`shadow`, `shadownear`).

Marrow on foot, 1920x1080, the split on in the worker (`footSplit`), GPU ms a frame painted:

| Pass | Night, cloudy (the route's own) | 1 pm, clear |
|---|---|---|
| Whole frame p50 / p95 | 14.4 / 29.2 | 9.4 / 20.4 |
| mass | 3.81 | 2.24 |
| fog (volumetric) | 3.29 | 0.79 |
| mirror (its solids, mass, clouds) | 3.61, drawn on 86% of frames | none (dry) |
| solids | 0.82 | 2.37 |
| floor | 1.42 | 1.28 |
| cloud volume | 1.24 | 0.59 (2.4 ms on a quarter of frames) |
| people | 0.99 | 1.13 |
| rest | 0.63 | 1.68 |
| hdr, sky, ssao, the rest of the named | about 1.6 | about 1.2 |
| sun's shadow | none | 5.5 ms, drawn twice in the run |
| Painted a second | 51.8 | 60 (the pane's cap) |

**What it says.**
- **The volumetric fog** (`glVolFog`, which is on) was most of `rest`: a 20-step march with up to 16 lights a step for every pixel at full size, 3.3 ms at night. Drawn at half size each way and upsampled against the depth, as volumetric fog usually is, it would cost about a quarter of that.
- **The mirror was drawn on 86% of night frames,** because its reprojection (`glMirrorReproj`) was off by default. It's on now (below), and the mirror is drawn on about a third of frames.
- **The sun's shadow map isn't a cost.** The far map is kept while the sun moves under a texel, as phase 7 planned.
- **What's left in `rest`** (0.6 ms at night, 1.7 by day) is outside any draw: most likely uploads and the copies between targets.


### The mirror kept while you move, on by default (2026-12-13)

`glMirrorReproj` is now 1: the puddle mirror is drawn every third frame at most and read through the plane's homography between (gl/mirror.js `planeHomography`), and drawn again sooner when the window's frame moves, the canvas changes size or the street in view leaves the old one. What moves in a puddle (people, cars) is up to two frames behind; the street in it isn't. The picture check is the one under "Mirror and people" above: on the pixels a stale mirror gets wrong, the reprojected one is as close to a fresh one as two fresh ones are to each other.

Marrow on foot at night, 1920x1080, render worker, GPU ms:

| | Mirror drawn | Mirror a frame | Frame p50 / p95 / p99 |
|---|---|---|---|
| Off | 86% of frames | 3.61 | 14.4 / 29.2 / 41.0 |
| On | 34% of frames | 1.02 | 14.2 / 20.3 / 26.7 |

The median frame was already one without a mirror draw, so it doesn't move; the slow frames do. Gates: glmirror, glparity, split-check, hand-check, foot-worker-smoke and parse pass.


### The fog at half size (2026-12-13, `glVolFogHalf`)

The volumetric fog (gl/fog-vol.js, `glVolFog`, on) marched every pixel: 20 steps, each summing up to 16 lights, about 3.3 ms of the night frame at 1080p. With `glVolFogHalf` 1 (the default now) it marches into a target half the canvas each way (core/target.js, RGBA16F where it can), and a second pass over the canvas (`UPFRAG`) rebuilds each pixel from the four half-size texels round it. Each texel is weighted as bilinear and by how close the distance to its own surface is to this pixel's, so the fog in front of a building's edge doesn't bleed onto the sky behind it, or the other way. A pixel whose four all disagree takes the nearest in distance. The fog is soft already (the march is jittered per pixel and smoothed by TAA and the bloom), so half size loses nothing you can see.

One held view in night rain at 1080p (route view 40), the clocks frozen, six rounds of 24 frames a setting, alternated:

| | Fog pass (two runs) | Frame p50 (two runs) |
|---|---|---|
| Full size | 4.74 / 4.77 ms | 29.3 / 29.6 ms |
| Half size | 1.46 / 1.48 ms | 25.0 / 29.2 ms |

The fog pass is steady; the frame's total on this held view swings by several ms from run to run, so the 3.3 ms saved is the number to trust.

Picture, four stills alternating (pixels more than 2 levels apart / more than 24 / largest / mean): off against off 67,690 / 2 / 35 / 0.235; on against on 52,431 / 4 / 27 / 0.181; off against on 95,661 / 7 / 35 / 0.336. The brightness doesn't shift (mean signed change -0.01 of a level), and the blocks that differ most differ by about 1.3 times the noise. By eye the two crops are the same.

⚠ `core/target.js` leaves FRAMEBUFFER at null when it builds or resizes a target, so the fog reads the frame's own target and viewport before asking for its half-size one.


### What the mass costs, and why it isn't its shading (2026-12-14)

The mass is the biggest named pass left (3.8 ms a night frame on the render worker at 1080p, 2.2 by day). Two tests on one held view (route view 40, night, 1080p, the clocks frozen, sets alternated round by round):

| Set, switched off | mass (ms) | frame p50 (ms) |
|---|---|---|
| Nothing (baseline) | 5.95 | 29.4 |
| `glDetail` | 6.53 | 30.9 |
| `glMatPage`, `glSurfPage`, `glBump` | 5.81 | 28.2 |
| `glScatter` | 5.59 | 27.0 |
| `glEnvCube` | 6.63 | 29.0 |
| `glGrime`, `glBevel` | 6.00 | 27.5 |

No shading feature moves the mass by more than the run's own spread (about 0.6 ms). At a quarter of the pixels (960x540) the mass was still 3.9 ms against 6.0, and the whole frame got slower, not faster: with less to do the GPU clocks down, so lowering the resolution on a held view can't separate pixels from geometry. (Temporal upscaling below shows the mass does scale with its pixels: 4.2 ms to 2.3 at two-thirds a side on the render worker.)

**What it says.**
- **The mass isn't bound by its fragment shading.** Cutting features from the über-shader won't buy a millisecond.
- **The page's held-view timers aren't clean.** On the page the `sky` pass read 6 to 8 ms, against 0.3 on the render worker. A GPU timer counts whatever the GPU did while it was open, and on the page that includes the other canvases' work (the 2-D composite, the cloud and sky canvases). The first pass of a frame soaks up the most. Per-pass numbers are to be read from the render worker, where GL is the only context.
- **The lever left is the pixel count.** The render worker's own frames give about 4.8 ms of fixed cost and about 4.8 ms per million pixels (9.2 ms at 1280x720, 14.7 at 1920x1080). Drawing 1080p at two-thirds a side (0.93 million pixels) and rebuilding full size with temporal upscaling would put the frame near 9.2 ms plus the upscale, about 5 ms saved: phase 7, the biggest GPU cut left.


### Temporal upscaling (2026-12-14, `glTaau`, `glTaaSharpen`)

Phase 7's first step. **On by default since 2026-12-14** (`glTaau` 0.667, `glTaaSharpen` 1), after David judged the stills below.

- **`glTaau`** (0, or the scale a side, 0.667 tried): the jittered layers (the mass, the floor, the ground, the water, the people, the rooms) draw at that size, and the TAA resolve rebuilds the canvas's size from them. Under 1 brings the TAA with it. The signs, sprites, wires, lettering and the fog are drawn after the split at full size, as they were with plain TAA, so they stay as sharp as native.
- **`glTaaSharpen`** (0 to 1): the resolve's output goes through AMD's RCAS (FSR 1's sharpen) on its way back into the frame, in the resolve's compressed space so a lit window doesn't own it. It works on plain TAA too, which went soft for want of it in November.

**How.**
- `gl/hdr.js` binds its multisampled scene at the inner size and keeps `low`, that size's resolved colour and depth. The split resolves into `low`, runs the upscaling resolve into the full-size history, and scales the depth up (NEAREST) for the layers after it. A scene that never reaches a split is scaled up plainly in the composite, so a frame is always whole.
- `gl/taa.js` `TAAU_FRAG`: each output pixel gathers the 3x3 input samples round where it falls, weighted by a Gaussian of their distance from its centre where the jitter put them this frame. The nearest sample's weight scales the blend toward the current frame, so a pixel no sample landed near keeps its history. 16 jitter phases instead of 8.
- `gl/context.js`: while the scene draws smaller (from the target's bind to the split), every pass of the view sizes itself off `VW()`/`VH()`, and the context's own `drawingBufferWidth`/`Height` answer the inner size, shadowing the prototype's getters, because dozens of layers size their outlines and viewports off them. The floor's pixel mapping, the ground's, water's and kit's mirror lookups, and the floor's jitter take the inner size too.

**Traps found on the way.**
- The floor casts its own ray from `gl_FragCoord`, in CSS pixels through `uDpr` and `uViewH`; left at the canvas's size, the road and the bottom of every building came out as haze.
- The cloud passes bind the float target again after the world, to test against its depth, and asked for the canvas's size, so the target was rebuilt twice every frame (2.6 ms of GPU and 17 ms of CPU a frame). They now take the size the world drew at, and the clouds are drawn at it and scaled up plainly.

**Picture** (Marrow at night, route view 40, 1080p, the clocks held, 48 paints before each still). Edge strength is the mean luma gradient:

| | Edge strength | Against native: pixels over 24 / mean |
|---|---|---|
| Native (two stills) | 12.23 / 12.23 | 15 / 0.31 (the noise) |
| TAAU 0.667 | 10.91 | 31,722 / 1.87 |
| TAAU 0.667, sharpen 0.5 | 11.13 | 30,038 / 1.81 |
| TAAU 0.667, sharpen 1 | 11.89 | 27,922 / 1.76 |
| Plain TAA, full size | 11.71 | 8,947 / 0.96 |

With the sharpen at 1, upscaling from two-thirds a side keeps 97% of native's edge strength, more than plain full-size TAA. Without the sharpen it reads soft. The stills were taken with the camera held still; nothing here tests ghosting in motion.

**GPU, render worker, Marrow on foot at night, 1920x1080:**

| | GPU p50 / p95 / p99 | mass | floor | cloud volume | resolve (`taasplit`) |
|---|---|---|---|---|---|
| Native | 12.37 / 18.52 / 23.9 | 4.18 | 1.34 | 0.93 | none |
| TAAU 0.667, sharpen 1 | 9.47 / 20.74 / 25.5 | 2.25 | 0.67 | 0.59 | 0.40 |

2.9 ms off the median. The mass halves, which corrects the section above: the mass is bound by its pixels after all. The held-view test at a quarter of the pixels only seemed to say otherwise because the GPU clocked down. Both runs drew at the pane's 60 fps cap, so the tail here isn't a reliable comparison.

**Turned on (2026-12-14).** The defaults are `glTaau: 0.667` and `glTaaSharpen: 1`. It needs the float target (`glHdr`), so a phone, which has that off, draws at its own size as before. Settings → Graphics:
- **Anti-aliasing** has a new **Upscaled** choice (MSAA plus the upscaling). Any other choice draws at the screen's own size, so **MSAA** is native.
- **Resolution → Full** means every screen pixel, so it turns the upscaling off too.
- The GL sky layers (`skyUnderGL`) stay off under the upscaling, as they already did under plain TAA.

A live run with the defaults on the render worker at 1080p: GPU p50 10.1 ms, p95 22.1, with the resolve (`taasplit`) at 0.42 ms. It drew at 60 fps (the pane's cap), with no fallback to the page. Not checked yet: ghosting while moving, by eye at 120 Hz.


### The slow frames (2026-12-14, `glMirrorHandDefer`)

With upscaling on, the render worker's GPU median at 1080p is about 10 ms, but p95 is 17.6 and p99 25 to 32. 120 Hz needs the tail down too. The worker's GPU probe now records each frame's passes and its kind, and `__footGpuRead().tail` compares the frames at or over p90 with those under p50.

What a frame costs by kind (Marrow on foot at night, one run of 2,854 frames):

| Kind | Frames | GPU ms | Of the 285 slowest |
|---|---|---|---|
| A redraw | 1,176 | 8.83 | 21 |
| Takes a hand | 722 | 10.99 | 34 |
| Redraws the mirror | 587 | 12.94 | 69 |
| Both | 369 | 16.25 | 162 |

Taking a hand costs the GPU about 2 ms (uploads, showing in `rest` and `sky`), and drawing the mirror about 4 (`mirror:mass` and `mirror:solids` at half size). They landed on the same frame about as often as chance would have it.

**`glMirrorHandDefer` (1, on):** a frame that takes a hand keeps a mirror that's due only by age for one frame more, read through the homography as any kept mirror is, and the next frame draws it. A mirror due because the window moved or the street left it is still drawn at once.

Four runs alternated, 1080p on the worker:

| | Frames that did both | GPU p50 | p95 | p99 | Mean |
|---|---|---|---|---|---|
| On | 5 of 1,416 / 58 of 2,874 | 9.14 / 10.08 | 17.83 / 17.66 | 48.7 / 23.3 | 11.0 (second run) |
| Off | 361 of 2,858 / 375 of 2,862 | 10.03 / 9.62 | 17.78 / 21.45 | 26.3 / 26.0 | 11.25 / 11.46 |

It does what it's for, but p95 doesn't move. A hand frame alone (about 12 ms) and a mirror frame alone (about 12.3) each sit near the old p90 already, so the tail is now made of them separately. The mean drops by about 0.3 to 0.5 ms. To bring the tail down, each kind has to get cheaper: the hand's uploads spread over the frames between hands, and the mirror's draw. The pane's frame count varied between runs (1,416 to 2,874 frames, 52 to 60 fps) for reasons that weren't these switches.


### Spreading the uploads: what a hand costs the GPU (2026-12-14)

The worker's GPU probe gained two things, both off unless a harness sets them:
- `__footGpuRead().tail.kinds.handVsRedraw`: each pass's GPU ms in frames that take a hand against plain redraws.
- `callProbe`: each frame's GL calls by pass (gl/core/callcount.js). Each layer's take is under its own name (`take:solids`, `take:ground` and so on), so a hand's uploads can be split by layer.

**What a hand costs.** Over four clean runs at 1080p (about 2,800 frames each), a frame that takes a hand costs 10.6 to 11.5 GPU ms against 8.2 to 8.8 for a plain redraw. Almost all of the difference is in the solids pass: 1.4 to 4.6 ms more than on a redraw, though the draws are the same (53 draws and 429k vertices against 45 and 421k). Each hand uploads on average 845 KB into the solids, 352 KB into the ground, 74 KB into the decals and 72 KB into the mass, plus about 0.5 MB of textures (decals, the people's looks, the atlas calls). So the solids pass pays for the 845 KB rewrite of the solids' streamed part. It isn't the arena's range writes: those are about 176 KB a hand.

**Tried, measured, and taken out:**
- **Fresh storage for every full rewrite over 64 KB** (orphaning, `bufferData` before `bufferSubData`): hand frames 12.3 / 10.7 ms on, 10.4 / 12.8 off. No difference.
- **Arena writes staged in a small buffer and copied into place on the GPU** (`copyBufferSubData`): the solids' extra on hand frames 3.0 / 4.2 ms on, 3.7 / 4.9 off. Inside the noise.
- **The kept arenas as `STATIC_DRAW`**, as the kept mass is: the extra went to 5.5 ms on, against 2.8 / 2.2 off.
- **Every stream as `STATIC_DRAW`**: hand frames worse, 14.8 / 15.5 ms against 10.6 / 11.5, with the solids' extra at 5.8 / 6.6 ms against 1.4 / 1.9. But the solids draw on plain redraws got cheaper, 0.55 ms against 1.1. On ANGLE's D3D11 a static buffer is fast to draw and slow to rewrite, and a dynamic one is the reverse, so neither hint fits a buffer rewritten every third frame.

**What would work.** The hand's cost follows what it rewrites, so the cut is to rewrite less: solids that stay the same from build to build belong in the kept arena (gl/solids.js `retain`), where a hand patches only new groups. That's phase 1's approach applied to what the solids still stream. Slicing the 845 KB over the frames before the swap would need a second buffer per stream and adds a frame or two to every hand. It's also only worth it if the cost goes with the bytes and not with a sync of the whole buffer, which these runs can't separate.

**Bench noise.** Two traps cost runs here:
- Headless gates run beside a pane bench starve the build worker. Its hands fell from about 1,000 a run to 3 to 418.
- The bench has no `tune` option. Set `RENDER_TUNE` before each run, as the A/B loops above do.


### Keeping more solids: who streams them (2026-12-14, `aaEyeFree`)

**The new tool.** `movecost.mjs --who solids` notes where each solids record was first pushed and counts it when the solids upload streams it as a loose record, not a kept group. `--who-depth N` names N callers.

**Headless, Marrow on foot (120 frames):** about 580 loose records a frame. The pane's walk had about 1,900, against 58,000 kept in groups. By source:

| Source | Records a frame | Why it streams |
|---|---|---|
| The AA battery (aa-emplacement.js through markFaceGL) | 231 | run live near you: `markKept`'s near rule, since only the lot, lock and statue were `eyeFree` |
| The yacht's hull (drawYacht, collect) | 174 | shaded on the CPU from the eye (specular and rim, `hullRgb`), so it changes as you move: phase 4's view-dependent shading |
| The street kit's belts (kitFacePooled, street-kit.js:461) | about 160 | new points every frame by design (KIT_POOL) |
| The Curtain bastion's turrets | about 16 | turret faces |

**`aaEyeFree` (1, on):** an AA battery is kept near the eye too. On the GPU its static pass builds faces unshaded (aa-emplacement.js `o.gpu`) and every lamp is in the dynamic pass, so it reads no eye. Headless, its streamed records fell from 231 to 143 a frame, and arms run live for nearness from 136 to 46 in 90 frames. The 143 left are the battery in the haze band at the draw limit, where `armFadeKept` probes every few frames and runs it live between (its `gap` path), which goes for every arm and mark.

**On the render worker it made no difference.** The solids' upload per hand was 914 KB with it on and 886 KB off, so on the pane's walk the AA battery isn't what the solids stream.

**What the pane's walk streams** (marrow-foot-game at 1280x720 on the page, 256 frames of the timed walk; each loose record labelled by where it was first pushed, and the sinks' pushes by where they were made). All of it comes from the frame's own bay sink; no kept group was missed. About 1,870 records a frame:

| Source | Records a frame | Why it streams |
|---|---|---|
| The street kit's far beats (kitDraw, `set.dyn`) | about 750 | in the haze band the beat streamed whole at the tile's alpha, rewritten every frame |
| The kit's belts near to (kitFacePooled) | about 440 | new points every frame by design (KIT_POOL) |
| The South Lock (drawGateLockGL `faceS`, `glowS`) | about 400 | its lamps swell every frame and faces turn to the eye: phase 4 |
| The statues and the rest | under 150 | |

**`kitBeatFadeKeep` (1, on).** The tile's static faces were already kept in the band and faded in the shader by each vertex's distance (`BAY_SINK.kitFade`, `uKitFade`). The beat's kept part now goes the same way, its records at full strength; its glass and metal still stream at the tile's alpha, as they do at full strength. Loose solids on the same page and walk: **1,870 a frame off, 1,173 on** (37% fewer), with 1,000 more records a frame kept in groups. The beat's faces now fade per vertex as the tile's static faces always did, rather than by the tile's one alpha.

- **Picture:** view 150 of the walk at 1280x720, shot off, on, off, on. Off against on differs on 79,380 and 84,199 pixels by more than 2 levels (1,144 and 2,269 by more than 24); two shots with it off differ on 98,944 (1,992). So the change is inside the frame's own noise.
- **The render worker at 1080p**, four runs alternated: the solids sent per build fell from 842 and 891 KB to 641 and 615 KB (about 27% less). A frame that takes a build cost 14.1 and 14.7 ms of GPU with it on against 12.3 and 15.3 off, and the solids pass's extra on those frames 4.1 and 5.2 ms against 1.5 and 4.7: inside the runs' own spread, so no GPU gain shows. As with the earlier tries (orphaning, static buffers), the bytes a build sends don't set what its frame costs the GPU.

### Paging the arena (2026-12-14, `glArenaPage`)

**What a frame that takes a build pays for.** The worker's GPU probe now sorts those frames by what their tapes did (`__footGpuRead().tail.kinds.handByOp`). At 1080p on Marrow, two runs:

| Frames that take a build | Count | GPU ms | Solids pass ms |
|---|---|---|---|
| Only streamed | 70 / 67 | 9.5 / 10.2 | 1.2 / 1.6 |
| Wrote kept groups into the arena | 214 / 337 | 20.3 / 19.5 | 10.4 / 9.4 |
| Compacted the arena | 1 / 3 | 43 / 35 | |
| Plain redraws | 923 / 1,006 | 8.5 / 8.3 | 0.7 |

With the render worker told to skip the arena's writes (a diagnostic, since taken out), those frames' solids pass fell to 1.25 ms: the write itself cost about 9 ms, whatever its size.

**Why.** A page on its own, timing the GPU: 200 KB written into a dynamic buffer and then drawn whole cost 1.3 ms more at 8 MB and 7.6 ms more at 48 MB. Drawn only at its start, the same write cost nothing, at any size and however long the buffer had gone unwritten; into a static buffer it cost more with the buffer's size even then (0.6 ms at 4 MB, 5 at 16, 10 at 64). So ANGLE on D3D11 sends again all of a buffer a draw reads once the buffer has been written since its last draw. The solids' arena is one buffer of tens of MB drawn almost whole, so keeping one new group cost a full resend. Two other tries changed nothing, and are gone: a static arena (11.8 and 12.7 ms on those frames) and writes staged through a small buffer and copied on the GPU (9.3 and 11.2).

**The fix (`glArenaPage`, 2 MB, on).** The arena's storage is in pages (gl/stream.js `makePagedStream`), each its own buffer and VAO, a whole number of triangles each. The address space is as it was, so retain, the tapes and the hand don't change; a write goes to the pages it covers, a compaction copies into fresh pages on the GPU, and a draw run is cut at the pages' edges (`each`). The same page, alternated, 1080p on the street worker:

| | p95 | A frame that takes a build | One that writes the arena (solids pass) | A plain redraw |
|---|---|---|---|---|
| One buffer | 25.4 ms | 17.8 ms | 19.7 ms (8.4) | 11.2 ms |
| 2 MB pages | 17.6 ms | 14.2 ms | 14.2 ms (2.0) | 11.3 ms |

**Exact.** hand-check plays the walk's solids calls on a stand-in that keeps every buffer's contents and takes the floats each draw reads: with one buffer and with pages of 349 vertices (nearly every group crosses an edge), the floats drawn are the same at all 306 draws, compactions included. Dropping one triangle from each page's piece fails it at the first draw.

**The same may hold for other buffers written in place and drawn whole:** the mass (static, written by range on a recentre), the sprites', strokes' and decals' arenas (gl/retain.js).

### What a build frame still costs, paired (2026-12-14)

After paging, frames that take a build still cost about 1.5 ms more GPU than plain redraws, and the mass pass looked like a third of it (2.5 against 1.9 ms). But no build on this walk wrote the mass at all (the probe's `handByMass`: every hand frame `none`), and those frames drew 20% more of it (268,000 vertices against 222,000): build frames come round more often where the view is busy, since frames there take longer and builds don't wait for them. So the probe now also compares each hand frame with the plain redraw just before it, which saw nearly the same view (`handPair`). Over 314 pairs at 1080p:

| Pass | GPU ms more on the hand frame |
|---|---|
| Whole frame | 1.45 |
| Solids | 0.58 |
| People (actors) | 0.50 |
| Sky | 0.28 |
| Ground | 0.25 |
| Far dissolve (fade) | 0.12 |
| Mass | 0.03 |

So the mass costs nothing on a build frame, and paging it wouldn't help this walk. It's written only when the server recentres the window, which no bench route does (each walks inside one fixture). From the page test above a range write into the static mass (about 40 MB with its room) would cost a one-frame hitch of several ms on a recentre; that's unmeasured.

The people's half-millisecond is likely the crowd's instance data, uploaded again with every hand (`actorLayer().upload` in viewTake); not yet split further.

### A plain redraw's GPU, pass by pass (2026-12-14)

The probe now lists a plain redraw's passes in full (`redrawPasses`). Marrow on foot at 1080p, on the street worker, with every default on (upscaling, half-size fog, the mirror reused, the solids paged):

| Pass | Night, 21:48 (ms) | Day, 13:00 (ms) |
|---|---|---|
| Whole plain redraw | 8.61 | 7.68 |
| Mass | 1.80 | 0.94 |
| Outside any named pass (`rest`) | 1.10 | 1.31 |
| Solids | 0.94 | 0.57 |
| Fog | 0.86 | 0.27 |
| Floor | 0.69 | 0.74 |
| Cloud volume | 0.64 | 0.98 |
| HDR composite | 0.46 | 0.46 |
| Upscale resolve (`taasplit`) | 0.43 | 0.43 |
| Sky | 0.39 | 0.37 |
| SSAO | 0.26 | 0.21 |
| Everything else | under 0.3 each | under 0.45 each |

So a plain redraw is at the 120 Hz line (8.3 ms) by day and just over it at night, with no pass over 2 ms: there's no single big cut left on the median frame. The slowest 5% (14 ms at night, 21 by day) are frames that take a build or redraw the mirror. `rest` is GPU time outside every named GL pass; on the worker that may include the 2-D canvas's composite of the frame, which the one-canvas switches (`skyHold`, `overGL`, `gradeGL`) would remove, though they're idle under the upscaling.

**The live game is slower than this bench.** On David's machine the street worker's paint averaged 19.9 ms of CPU (the fps meter, 2026-12-14) against 7 ms here, on the same PC, with hitches of up to 67 ms, most on turns. That gap is unexplained: the game's graphics settings, its own body and the people near, rooms, the page's work, and Opera GX's GX Control limiters are all candidates. The worker's hitch log (`hitchLog` in the tune, `__footHitch()`) lists the slowest frames with their causes; it needs running in the game at desktop size, which the phone-sized pane can't do.

### Even frame pacing (2026-12-14, `footPace`)

**Why.** The street worker painted each camera as it arrived (`footPaintNow`), and its own animation frames painted too, so a frame went up on whichever refresh it happened to be ready for. On a 120 to 165 Hz screen at about 60 paints a second, frames stayed up for two refreshes, then three (14 and 21 ms at 144 Hz), and a steady turn juddered with the counter at 60. David saw the street hitch most on turns.

**What it does** (glass/foot-worker.js `PACE`, `footPace` 1, on). The worker measures the screen's refresh from its own animation frames (`R`, the 30th percentile of their gaps). The page sends each frame's camera with the time of the refresh it began on (foot-host.js `sendView`, `at`, from `document.timeline`), and the worker paints only a camera at least k refreshes after the last one it painted, counted from that one, so an error in `R` never builds up. k is the fewest refreshes five paints in six fit in, with 1.5 ms spare; it rises at once and falls only after about 90 frames that would all have fitted. Paced painting holds only where it gives at least `footPaceFloor` frames a second (55): a paint too slow for an even 60 on this screen paints as before. `footPaceK` fixes k and `footPaceMax` caps it (4). The fps meter shows `even ÷k of N Hz`, or `unpaced, N Hz`.

**Checked in the pane, which is 60 Hz.** With k forced to 2 (and the floor lowered for the test), the worker's paint gaps over the timed walk at 1080p were 32.7, 33.3 and 33.9 ms at the 5th, 50th and 95th percentiles: every frame two refreshes, as asked. At 60 Hz the automatic k is 1, and pacing is about level with painting on receipt, four runs alternated (p99 / spread of the gaps):

| Pair | Paced | Unpaced |
|---|---|---|
| First after a reload | 38.9 ms / 4.7 | 43.2 ms / 9.4 |
| Second | 18.9 ms / 0.75 | 20.0 ms / 0.96 |

The first pair after a reload is rough either way. What it does on a high-refresh screen can't be seen in the pane; there it should show as `even ÷2 of 120 Hz` and an even 60, where paints fit in about 15 ms.

**On a 144 or 165 Hz screen** an even rate at or over 60 needs paints under 13.9 or 12.1 ms (72 or 82 a second); slower than that, the next even rate is 48 or 55, under the floor, so pacing stands down and the judder stays. Setting the screen to 120 Hz gives an even 60 for paints up to about 15 ms. Variable refresh (G-Sync, FreeSync), where the browser uses it, makes uneven frames show as painted.

**In David's game (2026-12-14), in Opera GX:** the meter read `unpaced, 60 Hz`, 15 fps and a paint of 47 ms. The browser was refreshing at 60 Hz, so pacing had nothing to divide, and the street worker's paints were three times this machine's bench. The fps meter now has a line for the street worker (`workerLine`, tune key `workerTop`, set while the meter is up): its mean paint, its five costliest passes a frame, and the count and last of the errors on its thread, so a screenshot of the meter says where a slow street's time goes.

The fitted body's switch (`localStorage` 'figure.anatomy', figure.js `FIGURE_TUNE`) never reached the street worker, which fakes `localStorage` from a short list of the page's keys (foot-host.js `STORE_KEYS`), so the worker always built and drew the old body. The key is on the list now. Right after a cold Modelshop start, one run's first hand took 46 to 48 s in `take:solids` with the arena paged or not; it didn't happen again on the next run, and isn't explained.

### Third person on the worker (2026-12-14, `footWorkerExt`)

David's second screenshot was from inside a room ("rooms in GLASS (inside)") at 20 fps with a page paint of 28.6 ms, and he'd said the street was slowest in third person. Both were the page's paint, not the worker's: `footWorkerWanted` (glass/foot-host.js) kept the page for any camera but the walker's own, so third person (V, `st.extView`), the Pack's view, cutscenes and being inside a building never had the worker, its split frames or its pacing, and every frame there was a whole build on the main thread.

Third person needs nothing the worker lacks: its camera is the walker's stood back, and your body is the `self` record first person already sends, its look apart. With `footWorkerExt` 1 (on) the worker takes it; 0 keeps the page. foot-worker-smoke checks both ways and that first person takes the worker again after. Not yet seen in the game.

Still on the page: inside a building (`st.inside`, its live figures, cats, vats and cookers are held by page-side registries), the Pack's view, cutscenes, the photo camera, fight shots and the chart.

### The first way out on the worker (2026-12-21, `footWorkerFilm`)

David: leaving the Clone Facility took longer than it should, when it's meant to be seamless. Stepping out starts the first way out's film (first-out.js, `owFilmTick`), and `footWorkerWanted` kept the page for the film and its warm-up (`st.film`, `st.filmWant`). Inside the hall and on the street the worker had been painting, so the page had compiled none of GLASS's programs and built no city: the step out froze the page 8.2 s on a warm shader cache and 20.4 s on an empty one (a headless Chrome on the GPU, `scripts/perf/mem-probe.mjs`, a fresh guest by `skipintro`). The profile was all `paintFoot` → `paintWindshield` on the page: program links about 10 s, the floor layer 3.8 s, the cloud volume 1.9 s, wall textures 1.9 s.

The film's view is plain data like third person's: a camera, your body as the `self` record and a tune (`FILM_TUNE`, numbers). With `footWorkerFilm` 1 (on) the worker paints it; 0 keeps the page. The film's Lite fetch (`liteReady` on `filmPreload`) is the page's, so it's skipped while the worker paints, and the film waits instead till the worker has painted 0.6 s with its street in and no frame over 150 ms (foot-host.js `footCalmFor`), up to 6 s past its beat.

Measured on an empty cache: on the street 0.4 s after the step, no page freeze, the film at 3.7 s. Two costs are left. `FILM_TUNE` draws full models to 32 tiles and dresses the whole window, so the worker builds most of the city as the film opens and paints 0 to 20 frames a second for about 6 s, and its first shot, turned back to the door, can show the Clone Facility unbuilt for its first seconds; on a warm page the film opens with it there. At the rise, about 20 s in, one worker frame takes about 3 s (`gl/context.js` buffers and GC). And the Ambulatory accolade, logged as you step out, makes the page's first WebGL context of its own for its sparks (accolade-fx.js, nothing to borrow with the worker painting): `getContext` 0.84 s.

### Rooms on the worker: what it takes (2026-12-14, built; on by default since 2026-12-15, below)

**What a frame inside costs now.** `__benchRoomGlass` in the Solenne flat at 1080p, Lite, the camera turning: the page's paint is 15.7 ms of CPU at the median (build 7.9, of it the city's arms 4.8; GL 7.5), the GPU 9.2 ms, 80 rooms drawn. The page's room ticks are on top (David's meter inside read a paint of 28.6 ms and 20 fps). The page's own redraw-only frames (`splitFrame` 1) took the median to 12.3 ms and made the tail worse (p95 36.5 against 31), so the worker is the route.

**What the worker lacks inside.** It already makes the rooms from their sources (foot-host.js `interiorSrc`, the same `interiorRoomsOf`). A frame inside adds view keys that are plain data or bitmaps (`interiorInside`, `interiorFloorZ`, `roofed`, `pano`, `interiorHome`, `interiorHere`, `roomCut`, `groundHoles`), and the room's people as records (`roomPeople`), which the host sends as null today, so the worker also leaves out the people seen through a door outside. The rest is about 40 page ticks in freelook-view.js that set live state on the page's own room objects, read by gl/interiors.js each frame:

- plain data, sent per frame by room key: `shutLive`, `haloLive`, `glowLive`, the glow lists (`heldGlows`, `chemGlows`, `holoGlows`, `stadGlows`, `morphGlows`), lamp levels;
- built on the page's GL context, so made again in the worker from data: `figLive` (the room's close-up figures), `catLive` (the cats, `glRoomCats`), `vatLive`, `voidNow`, `bentNow`, `vatsNow`, `gantriesNow`.

**The order.**

1. `roomPeople` to the worker always (fixes the people through a door outside too).
2. The room's close-up figures by their bodies: owFigTick's `shown` list (plain data, after speech, undressing, scenes and escorts are applied on the page) goes across, and the worker poses it with `figurePeople` on its own copy of the room and draws it, its figures from its own builder pool. A room whose figures use the mirror's chrome pass stays on the page.
3. The plain live fields, by room key.
4. `footWorkerWanted` takes `st.inside` behind `footWorkerInside`, falling back to the page for a room with any live piece not yet carried (cats, vats, the void, lifts' gantries), listed by name in a `why` the meter shows.
5. Cats, then vats and the void, each made in the worker from the data their ticks read.

**Step 1 built (2026-12-14, `footRoomPeople`, on).** The host sends `roomPeople` as it is, and `sendView` sends it again only when the list is another one. foot-worker-smoke checks it goes, goes once, and goes as null with the switch at 0 (103 checks). On the worker bench with a test ring of 48 people laid over every view (route.js `viewAdd`, on both paths now), the worker's people list (`__footTop.people`, from gl/street-hd.js `streetHdStats`) held 42 to 55 with the switch on and 12 to 28 with it off. Nothing changes indoors yet: being inside still keeps the page.

**Step 2 built (2026-12-14, `footRoomFigs`, on).** The page's last step from bodies to records (`figurePeople`, then a body's own head cut and wireframe print put on its record) is one function, gl/room-people.js `roomFigRecs`, which owFigTick calls. owFigTick also keeps what it posed as data on the room (`figSend`: the bodies shown, the time, the lamps, the ambient, and `page: 'chrome' | 'vat'` where a mirror's chrome pass or the vat hall's sleepers are in it, which aren't carried), and the view sends it for the room you're in (`roomFigs`). The worker poses those bodies on its own copy of the room (foot-worker.js `roomFigs`) and hangs them on it as `figLive`; a body whose figure its own builders haven't made yet is left out and asked for. On the worker bench with three test bodies laid on the Solenne lobby, the worker posed all three, none waiting (`__footTop.people.roomPosed`). The gates: foot-worker-smoke, parse, imports, and interiors-smoke (271 of 272; the one failing check, the slot machine's reels, fails without this too).

Left for step 4: a body the worker hasn't built yet isn't drawn at all for a moment, where the page draws the crowd's body in its place (`figTok`); and a room whose `figSend.page` is set has to keep the page.

**Steps 3 and 4 built (2026-12-14), the switch off (`footWorkerInside` 0).**

- *The live parts* (`footRoomLive`, on): foot-host.js `ROOM_LIVE` lists the plain fields glass/interiors-near.js `entryOf` reads off a room (the extra batches, the shutters, the glows and haloes, the poles and gantries, the vats' parts). Each goes by its room's key when its object or its `ver` changed, and a cleared one as null (`roomLiveOf`); the worker keeps the latest by key and writes them onto its own rooms before each paint (foot-worker.js `liveMerge`, `liveOnRooms`), so a room made again has them at once.
- *The pieces only the page can draw* keep the page for the whole building (foot-host.js `roomPageWhy`): the cats (the worker's since 2026-12-25, "Memory, again"), the vat hall, the void, a screen, the podium, wall decals (drawn from page canvases), a mirror's chrome pass. (A rink's ice too until 2026-12-26: "The ice goes to the worker".) The fps meter says which (`page paints: the room has ...`).
- *The crowd's body stands in* for whoever the worker's builders haven't made yet: the page also sends the room's crowd before its own close-up figures take theirs out (`roomPeopleAll`), and the worker takes out only whoever it draws close up itself (`roomPeopleNow`), telling the build worker its list.
- *Indoors* (`footWorkerInside`): `footWorkerWanted` lets the worker paint inside a building when no room of it has a page-only piece.

Checked: foot-worker-smoke (112 checks: the live parts go, go once, go again on a new `ver`, clear as null; indoors goes to the worker with the switch, a cat keeps the page and says so, and the worker takes it back when the cat goes). In the Room Lab (the Solenne flat, the pane set to the full tier), the worker took the room and painted it, nothing keeping the page. It wasn't faster there yet: the build worker's first build took 40 s, so for most of the run the render worker built every frame itself (mass spikes of 1.6 to 2 s), and in that small pane the page alone held 60 fps. The same slow first build showed once on the street (46 to 48 s in `take:solids`, above). Before the switch goes on: a 1080p comparison inside a room once warm, and the slow first build found.

### The slow first build, inside (2026-12-14)

The 40 s first build in the Room Lab was the Room Lab, not the game: the lab never calls `setGlassMode`, so it runs GLASS Full (`glassLite` 0), where Lite's wait for its chunks is off and every building within `liteNear` is built from its model. The game runs Automatic, which is Lite. On Full, the build worker's first build at the Solenne was 25 to 28 s: 9,040 model runs, 19.5 s of them inside the GL pass's mass list, one dead sign gantry 5 s and a cinema 4.4 s (more likely the garbage collector landing on them than the models themselves: the same sign bake on the page takes 7 to 19 ms cold). The build worker's first-build record now carries the GL pass's own steps (`__footBuild().first[i].gl`), which is how the GL pass's named steps were seen to be only 0.5 s of it.

With Lite on, as in the game, two cold costs were left, both fixed:

| Build worker's first build at the Solenne, Lite | Before | After |
|---|---|---|
| Whole build | 6.1 s | 5.1 s |
| Birds (`world:fauna`) | 4.2 s | none |
| Model runs | 2,985 | 420 |

- *The birds while Lite's chunk loads* (`liteWaitLife`, on): with Lite on and the window's chunk still on its way, `LITE` is null and reads as Full, so a cold frame ran the flock search Lite leaves out. It now waits with the buildings.
- *The wait counted from the frame's start* (`liteWaitFrame`, on): `litePending` took the clock at each ask, so a long first frame could run its 2 s out before the mass list asked, and every building ran its model. It now takes the frame's start, so a chunk first asked about in a frame is waited for through that frame.

What's left is the window's atlas (about 3.3 s in the build worker, cold) and the render worker's own first frame (6.7 s). Neither costs a frame you see: the build worker is off the render thread, and the page keeps drawing the room until the render worker's first frame is up. `glBakeBudget` would spread the atlas over several builds, but on the build worker that only delays the first hand.

Checked: Lite smoke, lite-retain, fauna, faunabudget, foot-worker-smoke (112 checks), parse and imports.

### Inside a room, worker against page (2026-12-14, not settled)

Tried in the Room Lab at the Solenne flat, Lite on, the view's box set to 1920 by 1080, the camera turned 45 degrees a second, `footWorkerInside` alternated. The pane stopped being a fair place to measure partway: with the machine idle (CPU 14%, GPU 7%) and no long task on the page, its frames came in bursts at 17 ms with gaps of about a second between them, on the page path too and at the pane's own size. The worker paints only when the page sends a camera, so it painted 8 frames in 30 s. One 1080p run crashed the tab (three 1080p GL contexts: the page's, the render worker's, the build worker's).

What did come out:
- The worker took the room every time, nothing keeping the page.
- `self.__footBenchTurn({ frames, step })` (new, foot-worker.js): paints frames back to back with the camera turned `step` degrees each, timed to the paint (cpu) and to a 1-pixel read (sync). It doesn't need the page's frames. At 1920 by 1080 inside the flat it read CPU 36.6 ms and sync 44.9 ms at the median, but painted faster than the build worker answered, so most frames built for themselves; it measures the worker with no hands, not the split.
- In its own loop, turning, the worker's paints read 95 ms of CPU at the median, the top passes being `solids:solids` (24 to 54 ms), `propshadow` (18 to 60 ms) and the mass. Those are long enough to be waits on the GPU counted against the pass, as found on the street.

So `footWorkerInside` stayed 0 then (it's on since 2026-12-15, below). The comparison wanted either the pane delivering frames again or a run in the game itself (the switch can be set from the console: `__wsTune.footWorkerInside = 1`, with the fps meter's worker line showing the worker's paint and its top passes).

### Rooms on the worker, on by default (2026-12-15, `footWorkerInside` 1)

Inside a building the page had been painting everything on its main thread. Now the street's worker paints rooms as well. In the real game, in Chrome on the RTX 2070 SUPER, the camera turning, page and worker in turn, on a 60 Hz window (so 60 is the cap), with little memory free:

| Room | Page | Worker | New pictures a second on the worker |
|---|---|---|---|
| The Embassy's lobby, before its missing things were put back (below) | 33 to 35 fps | 53 to 60 fps | 57 |
| The same with all of it drawn, a busier machine | 11 to 14 fps, p95 167 to 183 ms | 54 to 57 fps, p95 17 to 33 ms | 50 to 55 |
| The clone facility's vat hall, quieter machine | 27 to 28 fps | 53 fps, and one run at 23 with something else busy | 29 |
| The same, busy machine | 12 to 17 fps | 48 to 49 fps | 18 to 20 |

Compare the two columns of a row, not the rows: how busy the machine was moved the page's number more than anything in the room did.

Walking out of the hall, down the street and into the lobby, the worker kept painting through both doors, and the worst frame at a door was 136 ms.

What it took:

- *Pictures cross by number* (`glass/room-carry.js`): paint on the walls, a set's picture, a vat's monitors and a computer in use are page canvases. Each goes once as a bitmap and again only when it's repainted.
- *The vats*: the worker poses the sleepers itself, and gives the fluid their shapes.
- *What's laid over the picture* (names, prompts, locks) is placed by the matrix the worker last drew the room with (`gl/remote-vp.js`).
- *The window's own switches* (`WINDOW_FLAGS`): the Comic look, the mature layer and the rooms' depth of field live on the page's window, which the worker doesn't have. Until this, whatever the worker drew had no ink, the street included.
- *No z-index on the worker's canvas*: it covered the view's dark edges and its label.
- *The pack's view of you* goes to the worker with third person. Coming back to the page it was a cold start every time.
- *Handing a room back* waits until the room is on the page's graphics card (`glInteriorUp`), up to 12 s, and not only built. It took 3.4 s from cold, behind the worker's whole picture.
- *Sleepers out of view aren't drawn* (gl/street-hd.js `ROOM_CULL`).

Two faults turned up that weren't the worker's. The rooms the server sends with the street left out plants, rugs and movable decor, so the lobby had no clocks, wall lights, standard lamps or palms until something in it moved (plugins/roomstage `loosePieces`). And a room's copy on the graphics card was filed under the room's name only, so since copies have been kept longer (`keepMB`, 2026-12-12) a moved chair or a switched light could go on showing the old room (room-interiors.js `meshTag`).

Still the page's: a room with a cat, your own vat as you come out of it, the void, a ballgame on a set, the podium, a mirror's chrome, a ship, and a room being arranged. (And a rink, until 2026-12-26.)

The vat hall is now held by the graphics card, at about 20 ms a picture, 8 to 9 of it the sleepers: eighteen full figures of about 44,000 triangles. Skipping their inside faces saved nothing. The way down is a lighter figure behind the fluid, which is David's call, since nobody in a room is drawn at low detail.

Not checked: 120 Hz, Opera GX, a room with a cat about (the gate holds that it keeps the page), and the regress suite.

### The ice goes to the worker (2026-12-26)

Golden Goose Gardens was slow in every room: a rink anywhere in the building kept all of it on the page, and the page drew the arena every frame whichever way you faced. `RENDER_TUNE.footRink` (on; 0 is the old way) changes three things:

- *The ice crosses as a picture with its camera.* The page still draws the arena (room-rink.js), and a copy goes to the worker with the camera it was drawn from (room-carry.js `underOut`, `createPicHost` `stream`). The next copy isn't made until the worker has taken the last, so they can't pile up.
- *It's looked up by the way you're looking* (gl/interiors.js `uScreenOn` 3), not by where it lands on the screen. The worker's picture of the room is a frame or two later than the ice's, and by screen position the ice would slide in its opening as you turn. The ice's lens is 15% wider than yours to cover the difference. This also took out a vertical stretch of about 7%: the arena's canvas and the view aren't the same shape.
- *The arena is drawn only with an opening onto it in the picture*, or just past its edge (freelook-view.js `rinkInView`). Your room's openings count, and those of the rooms joined to it. The game and its sounds go on either way.

Frame times in the Stands, in the game, median (headless Chrome at 1080p on an RTX 2070 Super, with a second copy of the game open): looking north-west, 49 ms before and 21 after; facing the ice, 22 and 18; back to the ice, 17 after, with the arena not drawn. Phones paint on the page as before, with the new lookup and the skip. Not checked: 120 Hz, and a real phone.

### The Gardens again: the city behind the wall (2026-12-27)

The Gardens was still slow, most of all facing the ice. Every frame drew the whole of Coldwater behind its solid walls, because a redraw never asked whether there was a way out in view, and the Stands' stairs had switched the question off anyway. [foot-occlusion.md](foot-occlusion.md#inside-a-building) has the fix (`RENDER_TUNE.splitBlind`); it applies to every building. Three more, all for the ice:

- *Two pictures on the way* (`RENDER_TUNE.footRinkAhead`, room-carry.js). Waiting for the worker to take each one, the ice moved on about every other frame. It's one picture a frame the worker paints now, never more than two on the way, so a slow worker isn't sent pictures it won't use.
- *Fans outside the picture aren't drawn* (gl/arena-crowd.js `edgesOf`, `inEdges`; `__rinkFanCull.on = 0` in the console draws them all). `arena-smoke` projects the fans themselves and fails if one in the picture is left out.
- *The close-up fans are posed in turns*, half of them a frame (gl/crowd-hd.js `CROWD_HD.hold`). The ballpark's use it too.

In the Stands, in the game (headless Chrome, a view of 1660 by 850 on an RTX 2070 Super), each with `splitBlind` off and then on: facing the ice, the card 97% busy and then 49 to 53%; the wall with the stairs up, 85% and then 56%. The ice went from about 35 pictures a second to 55, with the worker painting 56. Facing the concourse is no cheaper: the street door is in view through the doorway, and it counts whether it's open or shut.

Not checked: 120 Hz, Comic, a phone, and the regress suite.

### In David's game: the worker paints 100 ms (2026-12-14)

David's screenshots from the game (Opera GX, 1896 wide, res 0.8, the screen read as 60 Hz) disagree with the bench. On the street the worker's paint averages 106 to 121 ms, its named passes add up to about 20 ms, and frames run 20 to 35 fps with worsts of 950 ms; inside Residence 24 (with Scrappy, so the page draws it) the page's paint was 6.4 ms of a 49.9 ms frame. On the bench the worker's paint is 8 to 14 ms. So in the game the worker builds most frames itself, and the page loses its time outside GLASS's paint.

Two readouts on the fps meter to find out why, since the game can't be reached from here:
- *The worker line's split* (foot-worker.js `topReport` `split`, shown under the worker line): the share of frames redrawn from a hand, how many of those were past their guard, hands a second, the build worker's state (starting, ready, failed and why), and the commonest reasons a frame was built on the worker (windshield.js `splitWhy`). With the split off it says so and shows `splitFrame` and `splitHand`.
- *The page line* (fps-meter.js `pageLine`, while the page paints): the page's whole frame callback, the rooms' per-frame ticks with their three costliest (freelook-view.js `__footPerf`, each tick timed by `fpMark`), the paint, GPU time in GLASS's timed passes where the browser allows the timer, and the main thread's long tasks a second.

The pacing note on the paint line shows only while the worker paints (a page-painted frame read `undefined Hz`).

Checked on the bench: the split line reads 100% redrawn with the past-guard count and the hands; foot-worker-smoke (112 checks), parse and imports pass.

The first reading from the game came back inside the clone hall (vats, so the page draws it): the page's frame 26.5 ms, its room ticks 2.7 (figures 2.1, vats 0.3), GLASS's paint 23.8, the GPU 16.4 in the timed passes, long tasks 52 ms a second. Steady at every second refresh of a 60 Hz screen. The room ticks aren't the cost; GLASS's paint is.

The room parts sent to the worker also carried three of the room's own methods (`bentNow`, `gantriesNow`, `vatsNow`), which a message can't carry, so `sendView` would have dropped `roomLive` for good. They're left out (the worker's rooms have their own), any function-valued part is skipped, and foot-worker-smoke checks what goes can be posted (113 checks). The worker's split report and the meter's two lines fail safe: an error shows in the line's place instead of stopping the meter.

### Inside: the street door a storey away (2026-12-15)

Profiled in the clone hall at 1520 by 680 (`__benchRoomGlass`), the page's paint was 21 ms, 11 of it building the street: statues, roads, the yacht, the gate, in a hall underground with no window. The aperture test (`apertureFrame`, foot-occlusion.md "Inside a building") already draws none of the street when no way out is in view (`blind`), and the hall was blind at three headings in four. At the fourth it counted the building's street door, on the ground floor a storey up, because the test is flat.

`RENDER_TUNE.aperStorey` (on): a street door counts only if its height meets the room the eye is in. And the room the eye is in is found from the free camera's own height: `cam.EH` is held at the ground, so under it no room was ever the eye's own, and every door and pane counted.

| Clone hall, 1520 by 680, two pairs | CPU p50 | CPU p95 | GPU p95 |
|---|---|---|---|
| Off | 7.1 / 6.3 ms | 10.9 / 9.8 ms | 5.4 / 4.9 ms |
| On | 5.2 / 4.7 ms | 6.7 / 6.7 ms | 3.4 / 3.2 ms |

Blind at all twelve headings with it on, at six of twelve without. The bench's hall has no vats or sleepers, which is why it's far under the game's 23.8 ms. In the Solenne flat, five floors up, the ways out per heading fall from 8 to 17 to 3 to 7, but the flat's own windows look onto the street, so the paint doesn't change measurably. Checked: interiors-smoke (271 of 272, the slot machine as before), foot-worker-smoke, parse and imports.

### In David's game: the build worker never came back (2026-12-15)

The meter's worker line read "split: 0% redrawn · hands 0/s · build worker none" on the street, with the worker's paint at 45.5 ms (solids 6.2, prop shadows 1.6). The worker asked its own state (`await __glassWorker.call('__footTopState')`, new) said the same: splitFrame 1, splitHand 5, no build worker, 0 hands. So every frame on that street was built on the worker itself.

The cause: when the page takes the view back (walking into a building, a cutscene) it sends the worker `stop`, which ended the build worker; walking back out sends `canvas`, which painted again but never started it. The bench never walks into a building, so it never saw this. Now a stop keeps the build worker, idle (`RENDER_TUNE.keepBuild`; 0 ends it as before), and a new canvas tells it the size, a fresh epoch and drops the held hand, and starts it if it isn't running. foot-worker-smoke holds both (115 checks).

The meter also missed the worker's report before this: the report itself now can't throw silently, and the meter says "worker paints, no report from it" when that happens.

Two more on the same swap, after David asked about a black screen walking out of a building and the street still loading in under a lifted veil:
- **No black at a door** (`FOOT_TUNE.overlay`, on). A transferred canvas can't come back, so every change between the page and the worker put a fresh, empty canvas in the view, black until its new owner drew into it. Now the worker has a canvas of its own, made once and laid over the view's (a clone without the id, on the view canvas's box), and neither is ever replaced. Going to the worker, the page goes on painting under it until the worker's first GL frame, and only then is it shown; going back, the page paints, and only then is it hidden (`display: none`, which the door's snapshot skips). The page paints under it only if it was painting in the last second: on a bench, where the page's city is cold, painting under it slowed the worker's first frame to 8 s. A first try that kept the old canvas on top instead stripped the id off an element the route bench holds and puts back, and the next run painted nothing.
- **The veil waits for the worker's street** (`footReady`, with `worldReady` in freelook-view.js): each frame says whether it was drawn from a hand the build worker made with its Lite bake all in (`liteBusy`, gl/lite.js; `busy` on the hand), or, building on its own thread, with its own bake in. It lifted on the first fast frames before, which with Lite holding buildings back while their chunks load could be a street half there. The cap stays 25 s.

- **No room without its walls** (`FOOT_TUNE.handBackMs`, 4 s). In David's game the black was gone, but walking into the clone facility (its vats keep it on the page) showed the room with its walls missing while everything loaded: the page's scene had been released after 30 s on the worker (`keepPageMs`), and its first cold frames were shown at once. Now, walking into a room only the page can paint, the worker goes on painting the room (all but the page's own parts) over the page while the page builds under it, and the page is shown once it has painted three frames with the rooms round you built (`st.pageReady`, freelook-view.js `worldReady`), or after 4 s whatever it has. Only inside, on foot, with the worker's own canvas; a vessel's room or a body in a zone's skin still swap at once.
- **The meter asks the worker for its report by a message of its own** (`meter`, set from `window.__footMeter`). On David's worker the tune key `workerTop` read as off for all but 4 of 1,300 frames, by something not found, so the report never came; a message of its own can't be overwritten by a tune write.

- **One pixel ratio for both workers.** With the report through, David's meter read "split: 0% redrawn · hands 0/s (6 empty)", then with the reason shown "built: hand at another size": the street worker painted 91 ms, building every frame. Each thread ran its own governor (`st.resScale`, the resolution dial), and the build worker's frames are all builds, so it stepped its ratio lower and every hand it made had the wrong size. The bench's ratio never moved, so it never showed. Telling the build worker the street worker's ratio at every change was worse: each new ratio is a whole new build there, and with the governor moving the bench got one hand in 52 s. Now the street worker draws a hand at the ratio it was built at (`handDpr`, passed as `forceDpr`), and tells the build worker its own governor's choice (`lastWantDpr`) once that has held 1.5 s. On the bench: 100% redrawn, the worker's paint 9.4 ms. The meter's split line also names why builds came back empty.

- **A failed redraw asks for a fresh start.** With hands at last taken in David's game, the meter read "worker errors 4: the GL redraw of a posted hand threw playTex: no texture 499", the worker's paint 73 ms and the page's 215 ms at 4 fps. Two faults. A hand holds what changed since the one before, so when one failed half-played every later hand referred to textures it would have made, failed the same way, and the worker built every frame itself; the catch dropped the hand but never asked for a whole one (`HAND_RESET`). And the page's paint under the worker's canvas set `PAGE_AT`, which let the next one paint, so a worker that never got a frame up had the page painting the whole city under it for good; it's now only for `FOOT_TUNE.underMs` (3 s) after a swap the page was warm for. The drawing side also lets a texture go when a fresh start numbers a new one with its id. Checked on the bench with `__footDropHand()` (the street worker loses one hand): losing an early hand gave one "texOf: no texture 247", one reset, one stale hand, then 445 hands taken with no more errors. What lost a hand in David's game isn't known.

- **The meter's worker phases.** With the meter up, the worker also runs windshield's phase profiler (silent there, as nothing on that thread prints its table) and the meter shows a "worker phases" line: the paint by phase, inclusive. On the bench at 1280x720 a redraw is 7.5 to 10 ms: the GL draw 3, the 2-D work before the world (`m:preworld`) 3 to 5, of which the sky strip, skyline, surfaces and clouds are about 0.5 each, and after it (`m:postworld`, which holds the GL draw) about 4. New phase marks: `skyline`, `rays`, `skystrip`, `contacts`. In David's game the worker's paint was 31 ms with all of the split working (100% redrawn, 5 hands a second), and the GL steps named about 4 of it.

- **The reflection's sky strip kept while the view holds still** (`RENDER_TUNE.skyStripEvery`, 8). David's phases line read paint 19.1 ms: the GL draw 7.1 (3 on the bench, with the named GL passes about 3 of it), the 2-D sky 2.5, and the sky strip 2.1 (0.5 on the bench). The strip is the painted sky copied into a 256x128 canvas and uploaded for the wet road's and the sea's reflection, every frame, and twice (the floor and the mirror each uploaded it). Now it's copied again only when the view has turned 1.5 degrees, the horizon moved 2 pixels or the light changed, or after 8 frames, and `uploadSkyStrip` skips a strip it already sent (its `ver`). On the bench the strip went from 0.4 to 0.7 ms to under 0.3. glmirror and glparity pass. Still open in David's game: the rest of the GL draw's 7 ms, which no named pass holds.

- **The aurora drawn again every third frame while the view holds still** (`RENDER_TUNE.auroraEvery`, 3). David's next screenshot read 60 fps, even pacing at 60 Hz, the worker's paint 10.3 ms, 100% redrawn at 10 hands a second. On the bench at his hour (18:30, clear, 1600x700) the 2-D sky was 4 to 5.5 ms of a 10 ms paint, and new phase marks (`m:c1_skyprep`, `m:c2_stars`, `m:c3_aurora`, `glsky`, `glsky:paste`) put nearly all of it in `drawAurora`: six curtains walked in 0.7 degree steps, about 5,000 sprite draws a frame. Its curtains are now drawn again when the view turns a quarter degree, the horizon moves a pixel, the light changes or every third frame, and pasted every frame. Aurora 3.4 to 3.9 ms to 1.3; the worker's paint 9.2 to 10 ms to 6.1 to 6.3. Also new: `drawHeatShimmer` copies its band once and draws its 34 rows from the copy (`shimmerCopy`), where each row had drawn the canvas onto itself, a whole-canvas copy each; and phase marks `worldobjects`, `grade`, `shimmer`, `flare`.

- **A build that can't be drawn from is still handed over** (`L` null). David's next screenshot had lost a hand again ("texOf: no texture 542") and showed the cost of the fresh start: 0% redrawn and the worker building every frame at 78 ms while the build worker made a whole scene again from nothing. The cause: a build the build worker couldn't keep (`splitKeep`: 2-D faces, an own vehicle, overscan) still made its hand, textures and stream writes included, and `HAND_OUT` threw it away, so every later hand referred to what it had made. Now it goes across with no frame (`L` null), counted as empty with its reason, and the street worker takes it in with the next hand that has one (`HAND_CARRY`). Checked with `RENDER_TUNE.handTestNoL` 3 (every third hand sent without its frame): 1,026 hands, 342 of them frameless, all taken, no errors, no resets, every frame redrawn.
- **Hover cars' lamps on a redraw frame.** David saw lights through the buildings. A contact's hull and lamps go into GL from `collectSolidContacts`, which only a build runs; on a redraw `_lampsGL` was never set, so `drawContacts` painted the nav lamps on the finished frame, over the city. The redraw now marks them as the hand's. Between hands a car still moved at the build rate here; `splitCars`, below, fixed that.
- **A hover car passing close cost 8 to 25 ms of 2-D.** David's meter at 19:30 read a 55 ms paint with 49 ms after the world. Marks down the post-world stretch (`m:p1_world` to `m:p5_post`, `m:p2b_beforecontacts`, `m:p2c_drawcontacts`, and `ct:glbody`/`ct:2d` per contact) put it in `drawContacts`, in the face loop of `drawAircraftModel` for a contact whose body is already in GL: the mesh projected and shaded face by face for detail passes that, with no jazz, no canopy art, no decal and no gloss flick, throw the result away (`skipDepth`). A fast path (`RENDER_TUNE.contactThin`, on) skips the loop then and takes the box from the mesh's eight corners (`faceTraits`, once per mesh and detail); a designated craft, a rig, a podracer, break-up and anything near dot size keep the loop. Glossy liveries (about 15% of the traffic) asked `seen` of every body face for the thin white gloss flick, so another craft on the GPU no longer gets it (`contactGloss2d` 0; 1 puts it back with its cost); your own vehicle keeps it. Bench at 19:30 with the sky traffic in the view: `drawContacts` 1 to 25 ms a frame before, about 0.1 ms after, the worker's paint 5 to 10 ms. `__footPerf` on the worker returns every phase of the last report. groundcontact is red in the tree from another session's uncommitted `contactKeep` (kept vehicles leave `o.ship`), green at HEAD and with it off.
- **The page's line beside the worker's.** David's next meter had the worker at 13 ms and every frame redrawn, and the game at 10 fps with frames of 100 ms: the worker paints when the page sends a camera, so the page's main thread sets the rate. The meter hid its page line while the worker painted; it now shows it (frame, room ticks and the costliest of them, long tasks a second) with the page's own paints a second beside it.
- **The kept groups' store leaked on the build worker.** David's next meter had the page at 2.1 ms a frame with no long tasks, so the page wasn't it; the worker read `take:solids` 7.1 ms a frame over a second, with a worst gap of 650 ms. `__footTakes` (a log of what each landed build writes into the solids) showed most landings under 1 ms and the solids' arena growing: 137 pages to 253 in 50 s. A store keeps a group seen in its last 120 frames, and a frame there is a build: 2 s at 60 a second, about half a minute on the build worker. A full arena is compacted by copying what's kept, and its room only ever doubled. It's now by the clock as well (`RENDER_TUNE.retainMs`, 3000; 0 is the old rule), in gl/solids.js and in the shared gl/retain.js the sprites, strokes, decals, ground and kept casters use, and the solids' room comes back down with what's kept. The same 75 s turning walk, one run each on one page: the old rule reached 376 pages (752 MB) and one compaction of 245 MB froze the worker for 541 ms; with the clock it peaked at 165 pages and no compaction took over 5 ms. `retain-age-check` holds it (34 groups' room against 231 with the rule off). Two full writes as a run starts (18 to 50 MB) still cost 12 to 28 ms each.
- **The kept groups' store never moves what it keeps** (`RENDER_TUNE.retainReuse`, on; 0 packs it as before). The first tests played in the real game, in Chrome, on Ironside Street: with the leak gone the store stayed at 99 pages or under, and steady walking read 16.7 ms at the 99th percentile, but each 50 s walk had one stall, 700 ms and 983 ms. `__footTakes` put a compaction in each of those walks: 75 and 99 MB copied on the GPU into 49 pages made for it, 70 ms on the street worker, with no long task on the page. A paged arena is drawn by its runs, so a gap in it costs nothing: new groups now go into the gaps the let-go ones left, the biggest first, and the arena grows a page only when there's no gap (gl/solids.js `room1`). On the turning bench walk, one run each: packing copied 46 and 76 MB, reuse copied nothing, and p99 frame gaps read 104 and 35 ms (the second run had warmer caches, so the missing copies are the result, not the ratio). `retain-reuse-check.mjs` and `hand-check` hold it to the same triangles and no copies. The other kept stores (sprites, strokes, decals, ground) still pack; they're far smaller.
- **The page keeps the street until the worker can draw it** (`FOOT_TUNE.primeMs`). The first walk out of a building handed the street to a worker that hadn't started: the worker's first paint took 18 s, and the street came back with no buildings, which took about a minute to fill in. The page now paints on while the worker is sent a view ten times a second on its hidden canvas, and the worker takes over once its street is in and it has drawn four frames under 50 ms, or after 60 s. The meter says it's starting. Held by foot-worker-smoke; not yet seen in the game.
- **The hand-over made short** (2026-12-16). Out of a room the page paints (cats, a vat), David's street ran at 7 fps for many seconds under "the street worker is starting". Three threads were building the same city: the page, the build worker, and the street worker, which had dropped its hand and built its own (694 and 2,691 ms). Measured in the game with `footWorkerInside` 0, the first walk out after a load took 17 s at 4 to 27 fps and later ones 3 to 4 s. Now it's 3 to 4 s and 1 to 2 s, then 60. Four changes: while the host is priming, the worker waits for the build worker's hand and never builds (`handFirst`, for at most 20 s); the worker is started once the page has painted a room for 4 s, and kept going until its street is in (`warmInside`, `FOOT_TUNE.warmInsideMs`); the build worker's scene isn't reset when no hand was lost (`keepsChain`); and beside a page slower than 50 ms a paint, two frames quicker than the page's are enough. The page's own paint of a street is still 80 ms or so, so whatever keeps the street on the page is still slow. Held by foot-worker-smoke.
- **A failed street worker is tried again**, after 3, 15 and 60 s, and so is a failed build worker. One module fetch that failed as the worker started left the street on the page, at 30 to 60 fps, until a reload, and the meter said nothing. The meter now gives the reason.
- **Open from those tests.** A login's page froze for 27 s in one paint behind the loading screen, and the screen lifted on a room that wasn't built. A tab that had loaded the game three times held 5.5 GB, with 3.6 GB more in Chrome's GPU process and about 3 GB of video memory, on a 16 GB machine; how much one load takes isn't measured yet. The street's 44 programs compile in 0.4 s from Chrome's cache. ⚠ A minimised Chrome window still says it's visible and runs a frame a second, so check `screenX` isn't -32000 before believing a number from it.

foot-worker-smoke holds all of it (146 checks: the show and hide in play, the hand-back waiting for the page and its cap, the shared ratio). Two bench runs back to back now both paint (the second painted nothing while the kept canvas went back stripped). The bench's rate in these runs was 15 to 37 fps with the worker's paint at about 10 ms, likely the GPU shared with David's game running at the same time; not measured against a quiet machine.


### The browser stands still while a shader compiles (2026-12-15)

Every page and worker shares one GPU process in Chrome, and its main thread does one thing at a time. Asking about a program that's still compiling (its link status, an attribute, a uniform) waits there, and so does everybody else's drawing. On an empty shader cache that was 44 s of waiting in one street load, 34 s of it in one go.

- **Smaller programs.** Direct3D has no calls, so a function is pasted in at every place it's called. The solids' noise was at 26 places in a function called from nine. Read from one loop, the solids compile in 4.8 s (it was 14.4) and the cabin in 6.4 (19.1). The rooms' program carried the window shutters' scenes, which few rooms have up: they're a second program now, and the rooms' compiles in 3.4 s (32.1). The 35 materials came out the same to 1 part in 8 million, wood to 7 in a million. `scripts/gl/shader-inline.mjs` holds the call sites and `scripts/gl/compile-time.mjs` times a program on its own.
- **Compiled before the first picture, and polled.** The street worker (`warmFirst`) and a page behind its loading screen wait for `warmScenes`, which never asks about a program till it's done. The room renderer's programs compile once the loading screen is gone (`warmRoomPictures`), and the starlings' by poll.
- **⚠ Direct3D compiles some programs twice**, the second time at the first draw and on the GPU's main thread. It happens when whole-number attributes go to a float input un-normalised (the figures' and the ballplayers' bones: read as `uvec4` now, with `vertexAttribIPointer`), and when a shader writes several targets (the starlings, about 1.4 s, still there).
- **Only what the first picture needs is waited for (2026-12-27).** The loading screen waited for every program not declared `late`. On a return visit that was 7.5 s of compiling, one program at a time, and 6.5 s of it was the vehicles' (3.0) and Mount Cinder's two (3.5). Both are `late` now and polled, so a parked car or the far mountains can come in a moment after the street. The last loading screen lifts 5.3 to 5.9 s after sign-in where it took 8.7 to 10.1 (six runs before and four after, a guest in The Inbetween). It makes no difference once Chrome has saved those programs, which a 38 s session in the game didn't make it do. A new program is `late` unless the first picture is wrong without it.
- **The card's name is asked for before any shader is queued** (`gl/gpu-facts.js`, 2026-12-27). Opening a context waits for the GPU process, which works through its queue in order, so asking after sign-in froze the page 3.7 s.
- **A login inside a room started the street worker for nothing.** The server says the street is only a room's backdrop (`worldin`), and the worker waits for that now.

### The browser's 2-D canvases (2026-12-15)

The same GPU process draws every 2-D canvas. In the real game it stayed flat out for 35 s after a login to the Clone Facility, and WebGL calls on the page waited behind it, up to 9 s at a time. Counting canvas calls by caller found four things:

- **A craft's ground shadow blurred every face.** The canvas filter was on while each of a hull's 2,600 to 4,600 faces was filled, so one sprite was thousands of blurs: 360 ms to 1.3 s each, with a new sprite for each step of softness as a craft changed height. That's a stall on any street a hover car flies over. The outline is one path now, filled once and blurred once, 17 to 45 ms for a craft's first and less after (`shadowSharp`). Its edge is a little slimmer than before at low softness.
- **Wall textures painted by the GPU.** They're about a million one-pixel rectangles a login. Small pictures and the atlas pages are painted by the CPU (`texCanvas`, gl/atlas.js, `willReadFrequently`), which is only right for small ones: with every canvas on the CPU the game ran slower.
- **The vat hall's eighteen monitors** repainted together ten times a second, 9,000 canvas calls, and a decal stayed marked `fresh` between repaints, so each was uploaded every frame. They take turns now, none is painted while you're behind it, the scan lines are painted once, and gl/interiors.js clears `fresh` on upload.
- **The room cache threw out rooms in use.** The rooms round the Clone Facility are about 290 MB and the cache held 160, so the mesh worker built the vat hall (81 MB) about once a second for as long as you stood there, and the loading screen, which waits for every room, ran out its 25 s. A room asked for in the last 5 s stays now (room-interiors.js `spare`).

**Measured in the real game** (Chrome, a guest at the Clone Facility, 1920x945, the 45 s after a load):

| | Before | After the canvases |
|---|---|---|
| Time in gaps over 120 ms | 30.0 and 30.3 s | 11.0 and 10.8 s |
| Longest gap | 9.1 and 11.7 s | 5.6 and 5.5 s |
| Frames drawn | 655 and 700 | 1,591 and 1,568 |

After the cache fix as well, the loading screen lifted 10 and 16 s after it went up (30 before), and those two runs still had stalls of up to 1.8 s just after it lifted in one of them.

**Walking and turning on Ironside Street**, two walks of 50 s and one of 38 s, then a straight one of 60 s, on a 60 Hz window: 58.5, 59.1, 59.1 and 59.9 fps, 95th percentile 20 to 21 ms, longest gap 464, 238, 97 and 61 ms. The worker's paint was 7 to 8 ms at the median, with one slow paint in each of the first two walks (1.1 s and 0.85 s) and none over 136 ms later. No program compiled during the traced walk.

**A new player on an empty profile:** the body terminal opens with a 2.4 s freeze (8.7), and the pipe ride's longest is 4.5 s (10.3) with nothing over 0.3 s in the vat hall after it.

**The ride was black, not only frozen.** On a busy page the browser can hand the first frame a time from before the ride started, so the step was 0. The camera's lean divides by the step, 0/0 is NaN, and it stayed in the speed and the position, so every pixel was black to the end with nothing in the console. `pipe-slide.js` gives the step a floor now. Seen through the whole opening on an empty profile: the tube, the glass run over the city and the vat all draw.

**People after a reload (2026-12-15).** The close-up figure is four programs of about 152,000 characters each, and with an empty shader cache they took most of a minute. Each was compiled three times, because Chrome only shares a compiled program once the first copy has finished.

- The four are now compiled once, and every other context waits for that copy (`holdCompile` in `gl/core/program.js`).
- GLASS's own context still compiled them again. Chrome's cache key includes whether `WEBGL_multi_draw` is on, so every context now turns it on before its first program (`cacheKey`). A hit is about 150 ms, a miss about 1,600.
- Until they land, whoever the street crowd has no body for (a vat's sleeper, you, NIGEL) is drawn by the figure's small stand-in program.

In the Clone Facility with an empty cache, the room showed at 53 s and its people at about 108 s. Both now come at about 49 s or sooner. With a warm cache it's about 20 s, as before, with the people in the first frame. These were measured with little free memory on the machine, so the seconds vary by several either way.

**The upscaled depth was wrong (2026-12-15).** The upscaling stretched the scene's depth with a blit, and on Windows that doesn't stretch. Since the upscaling went on, the signs, glows and wires had been tested against a depth picture two-thirds the size in the bottom left corner: street lights showed through a room's walls, and the room's lens blurred everything. A small shader stretches it now (`stretchDepth` in `gl/hdr.js`), and `shapes/glhdr.mjs` fails a depth blit between two sizes.

**Still there.** The city's first paint on the page is one block of about 5 s: behind the loading screen at a login, and in view under the pipe ride. It's the world's own building work now, not a wait on the GPU. Not tried on a 120 Hz screen or in Opera GX.

### Moving between hands, and the tab's memory (2026-12-16)

David's report from the street round the Cherry Pit: a good frame rate that still looked choppy, his own headless body catching up with him, road and pavement vanishing, and then the tab out of memory. The foot worker draws at 60, but a hand comes 10 to 30 times a second, and anything left as the hand had it moved at that rate.

- **People** (`splitLive` 1). Each is carried on from their last two hands between builds, for 180 ms at most, and a small miss is eased when the next hand lands (`liveActors`, gl/context.js). Your own body is the frame's own record, so it's under the camera whatever the build is doing.
- **Vehicles** (`splitCars` 1, 2026-12-16). A hover car stepped along at the build's rate in a street drawn at 60. A kept car's hull is a group placed by a matrix, so the build now puts its pose on that matrix (`xf.car`) and every redraw writes the matrix again from this frame's contacts (`liveCarsOf`, gl/solids.js `moveGroups`). Its lamps, the light they throw and the shadow under it are the redraw's own, in small streams of their own (gl/context.js `liveCars`), and the build leaves them out; a bike's rider goes over on the bike's matrix. Still at the hand's rate: a hull on the sea, a craft whose parts move (`contactLoose`) and the dust under a car. Kept cars' lamps were also only collected on the frame their hull was built, so they blinked; they're collected every frame now. `scripts/shapes/cars-live.mjs` holds all of it.
- **Vehicles again** (2026-12-23). That had stopped working in the game, for two reasons. On 2026-12-18 `handPlain` (gl/stream-tape.js) began walking an array by index alone, and `xf.car` is a named property on one, so the redraw never knew whose matrix it held: measured over the city, a car stood still for 6 or 7 frames and then jumped 35 to 41 pixels. It now carries `car` over, and the same car moves about 5 pixels every frame. And `setArenaPage` ran after the first hand was taken, which dropped the arena that hand had filled and the room it had reserved; every later write was refused, so a car was its lamps and fan rings with no hull until the arena was next packed. The page size is set before the take now (gl/world.js). `cars-live.mjs` posts its hand through `handPlain` as the build worker does, and checks the order.
- **A car's fans** (2026-12-25). Once the hull moved, its fans didn't go with it. The blades and their blur are film and the ring round each is strokes, and neither can be a group, so they sat in the hand where the build had put them: the hull flew on and left four discs in the air a car length or more behind it until the next build. `contactLive` (windshield.js) now makes them with the lamps on every redraw, at the car's pose that frame, into small streams of their own (`live` in gl/solids.js and gl/strokes.js), and the build leaves them out. The hand also says whose hulls it holds (`cars`), so a car that's come into view since the build waits for its hull and isn't drawn as lamps and fans alone. The first version added 5.8 ms a redraw with 18 cars on screen, measured in Node, mostly from reading each piece's colour out of a CSS string; it's about 2 ms now (`fxRgb`), with the blades' ghosts left out under 10 pixels across. The dust under a car still goes at the hand's rate. `cars-live.mjs` checks the fans.
- **Birds, enemies and flocks** (2026-12-26, also `splitLive`). Everything that wasn't a person or a car still stood where the last build put it, and a still eye is built about 8 times a second: birds flew in steps, K9s and drones jumped along their beat, and a starling flock flew in slow motion, since its step is capped at 50 ms. `gl/live-movers.js` follows each by an id from hand to hand, `liveMovers` (gl/context.js) runs it before the solids go up, and a flock's record has its clocks moved on for the GPU step. A SPECTER officer close up slid with their legs at the build's rate, because the close-up figure strides by `walked`, which `liveActors` never moved: it does now, with an idle's `hdPh`. A new mover needs an id on its record (`id` on a bird, `who` on a beast), and `at`, when it was placed, if it's placed late in the build. A standing bird's shadow and the signals still go at the build's rate. `live-movers.mjs` holds it, and `await __glassWorker.call('__liveTrace', 120)` lists where everything was drawn.
- **A moving car's edges** (2026-12-23, `glTaaCars` 1). The resolve took a car's pixels back as if they were part of the city, so a car in flight never used its history: it was one frame at two-thirds size, and its outline and panels crawled. A car is rigid, so its pose this frame and last (`CAR_POSES`, windshield.js) say where each point of it was, and `carMotion` (gl/taa.js) hands the shader a pair of matrices for each of the eight largest on screen. The shader finds a pixel's car by its depth, inside that car's own box. A Merlin crossing at 14 pixels a frame changed by 5.2 levels from frame to frame, lined up, against 6.2 before and 5.1 at full size. It's still softer than full size (edge strength 21 against 28). Parked cars are left out. `gltaa.mjs` and `cars-live.mjs` check the arithmetic; neither compiles the shader, and one that doesn't compile turns the whole resolve off without a word (`TAA_TUNE.debug` 4 fills `TAA_TUNE.last`, whose `reset` is then true on every frame).
- **A spot where no build could be drawn from.** In view of the airport terminal every hand came back `2-D faces`, and the street worker built each frame itself at 15 to 25 a second: the glow inside the departure lounge is still painted on the canvas. A build for the street's worker leaves it out (`CANVAS_TRIM`), and that street draws at 60. Anything else on the canvas does the same to a street; `__footTopState` on the worker names the reason in `noneWhy`.
- **A flock on a ledge stopped every hand.** `perch.parts` on a starling flock's record is a function, `handPlain` refuses a hand with one in it, and the only sign was `no hand` in `noneWhy`: the street worker built every frame itself, or held a still picture, for as long as a flock sat near you. It came and went with the birds' clock. The places go over as an array now (`perchPlain`, gl/context.js), and `handStats.why` on the build worker names any field that does this again.
- **Higher Purchase stopped the worker.** `displayExtra` was in foot-host.js `ROOM_LIVE`, but it's a getter on the room, so writing it on the worker threw and the page painted from then on. It's off the list: the worker's rooms make their own.
- **The street round your feet** (`splitRound` 8). The road, the pavement, the street kit, lamps and signals were culled by the build's own heading, which the guard band never widened. Within 8 tiles of the eye a build for redraws now keeps them whichever way you face.
- **A window moving** (`splitCarry` 1). Walking 18 tiles moves the map window, and the waiting hand belongs to the old one. The picture used to stand still until the next hand; now the old window's is drawn from the same spot until the new one lands.
- **Memory**. The vending machine's tick hung a fresh wrapper on its room every frame, so its unchanged 1.6 MB mesh was posted every frame, about 95 MB a second, and again to the build worker. `roomLiveOf` compares the batch and its `ver` now. ⚠ The build worker isn't sent the rooms' live parts at all (`NOT_BUILT`, foot-worker.js): it draws none of them. Built figures are let go when idle past a cap (`FIGURE_KEEP`, 48 and 45 s), and a bake's arrays are dropped once they're on the GPU (`ACTOR_BAKE.release`).

Measured on the RTX 2070 SUPER at 902,907. The renderer held at 4.4 to 4.8 GB over eight minutes of walking, where it had passed 8 GB within minutes. The slowest 1% of frames went from 50 ms to 28. Frame times are the same with the three switches on or off.

To see any of these, hold the build worker for a few seconds (a busy loop in its console) and turn or walk with the switch at 0 and then on. `foot-worker-smoke.mjs` runs `liveActors` and the window carry; `figure.mjs` holds the cap.

### Memory, and the time to the first picture (2026-12-17)

`scripts/perf/mem-probe.mjs` opens its own Chrome headless on the real GPU and reports each thread's heap, its arrays and what it holds in GL and canvases; `/holders` reads a heap snapshot, and its last table is the whole tree, which is the only place a million small arrays show. Chrome's own dump by allocator is the other half: it was what showed most of the renderer is the worker threads' heaps and their arrays. ⚠ Attaching to every thread as it starts (`HOOK=pause`) stalled a load at the loading screen for minutes; the default attaches without pausing.

- **The build worker leaked the cloud deck.** On a packing GL every vertex stream records its writes for the drawing half, and a layer `viewHand` leaves out is never drained. The clouds, the prop and lamp shadows, the car shadows, the rooms and the own ship's layers grew by a copy of their upload every build: over 1 MB a second with you stood still, about 4 GB an hour. That's a tab out of memory after a while in any weather with cloud. Such a layer is made inside `unhanded()` now (gl/context.js), whose streams record nothing; `pack-quiet.mjs` fails a new one made without it. ⚠ A stream a layer makes later, after it's made (gl/interiors.js does), isn't covered; the build worker draws no rooms, so none does today.
- **The crowd's bake** was a texture of every frame of every clip for each body, about 60 MB each and 400 MB in all. Now it's the bind mesh and the bones, skinned on the GPU as the outfits already were (`ACTOR_BAKE.skin`, `uSkin` 1): 2.6 MB, within 0.000 mm of the baked frames (`actors-hd.mjs`).
- **Copies.** A room's sorted mesh replaces its batch's data rather than going with it, the park trees' grown vertices are dropped once built (and the build thread keeps only their counts), and `dispose()` lets the mass go.
- **Idle threads end.** The room-mesh pool, the figure builders, the outfit worker and the face worker are made when wanted and end after 20 s with nothing to do.
- **The login screen waited for the TV.** A room with a set held the screen until the ballpark's and the rink's programs had compiled, 4.6 to 14.1 s, with the street's own programs queued behind them. It waits for the people now, and the rest compile once no loading screen is up (tv-stage.js).
- **The street worker built a city of its own at login**, 1.8 and then 6.8 s in single frames, while the build worker's was ready and queued behind them. It waits for the first hand there too, as it already did at a door (`firstHand`, foot-worker.js).
- **The birds of prey** cost 1.3 s of the first city's 5 s build, picking a perch from the shape of every building round them. The build worker leaves birds out until its first whole city has gone over (`__coldBuild`).

Measured headless on the RTX 2070 SUPER, logging in to the Clone Facility, then walking out to Ironside Street and back, old against new on the same server:

| | before | after |
|---|---|---|
| loading screen lifted | 17.8 to 25.2 s (17 to 26 earlier) | 15 to 16 s |
| renderer, in the room | 4.15 to 4.56 GB | 3.57 GB |
| renderer, on the street | 3.6 to 4.0 GB | 3.0 to 3.7 GB |
| GPU process | 2.7 to 3.1 GB | 2.4 to 2.7 GB |
| build worker's arrays over 3 minutes stood still | 166 then 223 MB, rising | 118 to 125 MB, flat |
| frames, in and out | 60, none over 34 ms | 60, none over 34 ms |

The before column has the leak running, so the gap widens the longer you play. Still held, after a collection: the build worker's heap at 330 to 490 MB, about 250 MB of it five million small arrays (each tile's faces in `world.js`'s caches and Lite's, which phase 3's typed arrays would end); its 61 MB mass copy, which never reaches a GPU; about 160 MB of room meshes on the street worker that are on the GPU already and also kept on the page (`BUILT_BYTES`); and the build worker's 2,000 canvases, 120 MB. The first city's build is still about 4.5 s, most of it painting wall textures on one thread.

### The street worker's redraw: the mirror's clouds, its guard band and the tune (2026-12-22)

Measured headless on the RTX 2070 SUPER (`mem-probe.mjs`) as a guest on Ironside Street at dusk under overcast, turning on the spot for 10 s (`setLookPush(0.6, 0)`) with the worker's meter on (`__footMeter`), and a CPU profile of the street worker symbolized against the dev server's maps. Stood still the worker paints in 7.4 to 8.2 ms; turning, in 12 to 17. Three things came out of it, each behind its own switch.

- **The mirror's cloud cards were built every frame** (`cardsLazy` 1). With the cloud volume drawing the deck, the cards are only the puddle mirror's sky, and the kept mirror is drawn one frame in three at most; but `drawVolumetricClouds` built and sorted them every frame, about 1.4 ms of the worker's paint. They're a closure now (`CARDS_LATER`) that the world pass calls as it draws the mirror (gl/world.js `mirrorCards`), and the reach eases over the time since the last build. On against off, turning: the worker's paint 12.9 and 11.8 ms against 13.7 and 13.1; `m:preworld` 1.4 against 3.4. Every mirror drawn in the run had its cards (about 1,900).
- **Half the frames of a turn redrew the mirror** (`glMirrorGuard` 0.1). A kept mirror is given up when the frame's edge reads more than 3% outside it, and turning moved the edge about 5% a frame: 295 of 670 frames redrew it for that (`__mirrorWhy` `rp-out`) and 29 for age. It's drawn 10% wider than the screen on each side now, at 10% more resolution, and read through the homography on the frame it's drawn in too (gl/world.js `mirrorGuard`). Turning, the redraws fell to 17 for the edge and 204 for age in 647 frames: 34% of frames against 48%, near the floor of one in three. A mirror is about 4 ms of GPU and its CPU half (the cards with it) about 2 to 3, so that's about a sixth of the frames each paying both less; the worker's CPU paint moved inside its noise (12.1 and 12.7 ms against 12.1 and 12.7), and the GPU wasn't timed. ⚠ The mirror's sprites and cloud cards are sized in screen pixels by the main camera, so in the band they're 10% larger than the scene round them. And what the frame collected is culled to the screen, so a light just off it is missing from the band for the two kept frames before it enters. `glmirror` checks the guarded camera is the screen's own widened about its middle, mirrored or not, and that the read-back lands every point of the plane at the scaled place.
- **The frame's tune was a copy of RENDER_TUNE** (`tuneProto` 1). `resolveTune` spread all 526 keys for a view with its own overrides, and the governor spread them again: 83 µs a copy on the street worker, and up to 170 on the page, where Node's 8 µs had hidden it. The frame's tune is made on RENDER_TUNE as its prototype now, holding only what it changes, and `tuneSig` hashes such a tune as its own keys after its prototype's number. `exact.mjs tuneProto 0 1` is identical. ⚠ So nothing may read the frame's tune with a spread, `Object.keys`, JSON or a postMessage: they see only the overrides.

Not taken further: the people carried between hands (`splitLive`, about 1 ms in `hd:pose` while others walk past), which is animation the eye sees; and `drawGroundSurfaces` on a redraw (0.6 ms), whose mesh is thrown away there but which also fills the gully lids and the walkway generation the redraw reads. A profile's self time in `liveActors` (about 1 ms a frame) disagrees with its own `w:live` mark (0.2 to 0.3) and is the source map's attribution.

### Parks, fountains and a function V8 wouldn't optimise (2026-12-25)

Three costs in the build, found with `movecost.mjs --gl --lite` on a moving camera. Marrow has no fountain and hardly any park, so the first two never showed in the numbers above.

- **A fountain's water was written into the kept arena every frame** (`parkWaterLoose` 1). It moves, so each frame's 512 faces were a new group, kept for 120 frames and never drawn again. The two fountains in view in Halcyon Fields were nearly all of about 128,000 arena floats a frame. The water is now loose solids out of a pool (`fountainWaterGL`), with the points worked out once by `fountainWaterAt` (`glass/park-formal.js`). With motion off it stands still and is kept, as before.
- **A park's paint was rebuilt at each step of its fade** (`parkFadeKeep` 1). The haze alpha was in the key of the kept paint and the kept furniture, so a park coming out of the haze was built again nearly every frame: 1,281 times in 153 frames in the cab. Both are now kept at full strength and faded as a group, the furniture by `bayGroup`'s alpha and the paint by the block's `ka`, which `gl/ground.js` applies as it streams the block. Anything keyed off that tile's key has to add the alpha back if its records carry it (`PARK_WATER`).
- **`drawWorldObjects` had outgrown V8's optimiser.** V8 never optimises a function over 61,440 bytes of bytecode, and says nothing. It went from 41,873 on 2026-11-09 to 63,553 on 2026-12-24, and its sweep over every cell of the window went with it. The sweep and the item loop are functions of their own now (`sweepTiles`, `drawItems`), the bodies untouched. `scripts/perf/optimizable.mjs` holds the limit in the push gate. `drawVehicleBay` is the next one to watch, at 60,766. `paintWindshieldFrame` is over at 73,361 and left alone: it has no hot loop, and its own lines were 0.3 ms.

The build's paint in ms, all three changes against none. Each of 100 frames is compared with itself over five runs a side, on a busy machine:

| View | p50 | p90 | p99 | Frames faster |
|---|---|---|---|---|
| Marrow, on foot | 15.6 to 14.4 | 19.9 to 18.2 | 28.0 to 27.8 | 69 of 100 |
| Halcyon, cab | 24.2 to 20.0 | 28.8 to 24.0 | 36.5 to 31.8 | 94 of 100 |
| Halcyon, cockpit | 31.1 to 24.4 | 40.5 to 30.7 | 89.4 to 64.9 | 100 of 100 |

⚠ These are the headless bench, not a frame rate in play: the GPU was busy with other work, so nothing was timed on it. ⚠ Compare a frame with itself across runs, as here. The p99 of one run is its second-slowest frame, and four pairs of single runs had the cockpit's getting worse. The one frame over 120 ms in both vehicle views is the bench growing the park trees on the frame, which a worker does in the game.

`exact.mjs` finds both switches identical over 60 views, and the lifted loops were compared the same way against the file before them. On the GPU a park close to is the same to within one level. In the haze 5 to 66 pixels of 278,000 differ, along the horizon, where a rebuild of the old path moves up to 39 by itself.

`footwork.mjs` has a third case, a ride through Halcyon Fields, which fails with either switch off.

### The frame a window lands on (2026-12-25)

A cockpit gets a new map window every 3 s and a cab as it crosses tiles, and that one frame cost two to four times its neighbours. Both build on the page, so it was a hitch in play. Profile only those frames: a whole-run profile hides them.

- **The mass buffer packed every building whose detail changed, at once** (`massStep` 8000). The window holds the whole city, so on the bench a recentre brought no building in. What it packed was the 20 to 60 buildings that `liteLod`'s and `farLod`'s rings had moved over, 40,000 to 70,000 vertices. A building that only changes detail now keeps its old slot, still drawn, until a later frame packs the new one: 8,000 vertices a frame, nearest first. A new or changed building still goes in at once, so none is missing or out of date.
- **The holes that left were closed by packing the whole city again** (`massClose` 1), once they passed 35% of the buffer. The live runs are now copied into a new buffer on the GPU, in the order they stand, so the draw order holds.
- **The flock search asked every tile of the window again** (`flockShift`, which already kept the habitat answers). A row of tiles that didn't change, with the rows either side, now keeps its flocks, and only the new tiles at its ends are asked.
- **The wakes scanned every cell of the window for ships, every frame** (`wakeKeep` 1), 0.3 to 0.5 ms with the same answer. Which tiles hold a ship is kept with the map; how she's moving is still read each paint.

The build's paint in ms, all four against none, with a window every 20 frames. Each frame's best of four runs a side:

| View | Window lands, mean | Worst | The ten frames after | The rest |
|---|---|---|---|---|
| Halcyon, cockpit | 49.2 to 36.1 | 87 to 57 | 12.4 to 14.1 | 10.5 to 10.8 |
| Marrow, cab | 26.3 to 17.2 | 84 to 40 | 7.9 to 8.1 | 6.9 to 6.7 |
| Marrow, on foot | 39.0 to 35.9 | 56 to 49 | 11.7 to 11.2 | 9.3 to 9.3 |

It takes the spike down and leaves the average where it was. The cockpit's frames after a window carry the swaps, about 1.7 ms each. On foot few buildings change detail a step, and the game builds that view in a worker anyway. The wake scan's saving is too small to see here. ⚠ Headless again, with nothing timed on the GPU. On a machine this busy take the best of the runs, one pair at a time: with four benches at once, both sides had an 11 s frame in the same second.

`scripts/perf/mass-step-check.mjs` (in the push gate) reads the buffer back after every frame of a made-up flight: each building is there exactly once, with the floats a fresh pack writes, and the holes are zero. `recentre-exact.mjs` finds `flockShift` (with cells changing under it) and `wakeKeep` identical frame by frame.

Tried and dropped: `Math.hypot` for a square root. It's about 200,000 calls a frame at load, but most are texture baking, and the rest come to about 0.2 ms.

Still in that frame, in the cockpit: `tileMesh` working out a building's far faces the first time it's far off, the hunters' ledges (`perchPlan` over 169 tiles each), the floor table and the skyline strip, at 1 to 3 ms each.

### Memory, again (2026-12-25)

A session ran this 16 GB PC out of memory with the game's tabs open. Measured headless on the RTX 2070 SUPER (`mem-probe.mjs`), a guest, in a Chrome started fresh for each: the private memory of the tab's own process and of Chrome's GPU process.

| | tab | GPU process |
|---|---|---|
| the Clone Facility at 75 s, before | 3.4 GB | 2.6 GB |
| the same, after | 2.7 to 2.9 GB | 2.5 to 2.7 GB |
| Rusty O'Toole's, with Copper the cat and the page painting | 3.0 to 3.2 GB | 3.8 to 4.1 GB |
| the same shop, painted by the worker, two to three minutes in | 2.6 to 2.8 GB | 2.3 to 2.5 GB |

Readings move by a few hundred MB from run to run. The shop's first row already has the smaller fixes below in it. The worst seen there, after a cutscene and a long stay, was 3.6 GB and 5.5 GB.

- **A cat brought a second city.** A room with a cat in it kept the page painting (`roomPageWhy`). Walk into one from the street and the page built a whole city beside the two workers', and held it for as long as you stayed: about 1.7 GB on the GPU. (Sign in inside one and the workers never start, so it costs no more than any room.) The worker draws cats now (`RENDER_TUNE.footRoomCats`, glass/room-cats.js): the page still poses him, and posts each of his meshes once and his bones each frame. When the page does take a room and gives it back, its city goes about 30 s later (`keepPageMs`).
- **And the cat himself grew to 950 MB.** A pair of his eyes is 2.8 MB, one is made for every pupil and glance, and 48 were kept for each of eight poses. It's 24 in all now (gl/cat-gpu.js `EYES_KEEP`), which misses no more often. They also stayed on the GPU after he'd left the room, and don't now (freelook-view.js `owCatStop`).
- **What still paints on the page still costs the same**: a cutscene, the photo camera, a fight's or a drain's shot, the spray can, arranging a room, your own vat, the void, a ballpark on a set, the podium, a ship. Most are over in seconds. A ship isn't.
- **A painted canvas keeps the list of what was drawn on it.** A brick wall is thousands of rectangles, so the walls' small pictures were about 300 MB on the build worker. Each is copied onto a clean canvas when it's done (windshield.js `slimTex`), and the painted one is used again for the next.
- **A hand is given, not copied** (`handMove`): its big arrays, up to 87 MB, go in the transfer list, and what the drawing thread has taken it lets go of at once (gl/stream-tape.js `handSpent`).
- **A room on the GPU isn't kept beside it** (`INTERIOR_LIGHT.spend`).
- **A face's few floats come out of a shared block** (gl/world.js `fewFloats`), in place of 270,000 arrays of their own.
- **Sounds waited for the first click.** A page nobody had touched queued every cue it was asked for, 1,700 tones in a minute, and played them all at once on the first click. They're skipped until then (audio-engine.js `notYetHeard`).

⚠ **Measure in a Chrome started for it.** Going from one build to the other in the same tab kept the first game whole in the back/forward cache, and the old build read 2 GB worse than it is. ⚠ And don't only stand still: the figure that mattered was one street away.

Still held on the GPU's side, taken apart a kind at a time: about 670 MB of textures, 210 MB of programs and 850 MB that only goes with the street's context. A texture or a buffer costs its own size, no more, so less there means drawing less. On the build worker, about 250 MB is the faces of the tiles round you as small arrays (phase 3's typed arrays).

### The cabin, sent and inked only where it changed (2026-12-28, `cabRoom`)

⚠ **The benches never flew what players fly.** The comic look is on for everybody (settings.js), and in flight every dial, readout and control moves. `movecost` ran with the look off and the instruments still, so neither the cabin's ink nor its moving faces were in any number in this document. `movecost --fly` turns both on, and `--cls <class>` picks the cabin. Marrow, 1 px, fake GL in Node, ms a frame (p50):

| Seat | Whole frame before | After | Cabin's upload and ink before | After |
|---|---|---|---|---|
| Mule | 48.5 | 24.7 | 24.5 | 2.5 |
| Merlin | 59.0 | 31.3 | 27.2 | 4.8 |
| Dragonfly | 56.1 | 27.9 | 25.9 | 1.5 |
| Reaper | 54.5 | 24.5 | 22.9 | 1.0 |
| Truck cab | 35.7 | 23.7 | 10.3 | 0.7 |

These are one run a side and CPU only. It hasn't been timed in the game.

A cabin is 4,000 to 11,000 faces and a frame changes a few hundred. What was wrong, and what it does now:

- **The ink built its edge list again every frame** in most seats, because it knew a face by its record and many fit-outs build a part afresh each frame. It now knows a face by its shape, writes the lines of the faces that moved, and finds edges with integer hashing (a third of the time, the same list on 40 meshes).
- **A posed part's lines never moved.** A control wheel turned and its ink stayed where it was first drawn: 1,570 of the Mule's 6,740 lines. They follow it now.
- **Every layer went through every face to find what changed.** `cabRoomPush` (windshield.js) works it out once and hands the list on (`recs.room`: `changed` and `seq`). A layer that missed a frame, or a list whose faces changed length, goes through the lot as before.
- **A face built again with the same contents keeps its record** (`sameCabFace`). The Reaper made 3,700 new faces a frame with about 200 really different.
- **A readout's digits moved the whole room along.** A 1 has fewer strokes than an 8, so one frame in eight of a hover car sent everything, 10 to 16 ms. A run of faces that grows is given 12 blank ones, once, and takes them up from then on.
- **Past 48 changed spans the solids sent the whole buffer.** Neighbouring spans are joined instead: the Leviathan's 10,964 faces went out every frame to change 1,000, and now 20% do. This one has no switch.

`cabRoom` 0 goes back to looking at every face. The ink layer has no switch. With `cabRoom` 0 and 1, 60 views have the same records, bookkeeping fields aside. In the Modelshop on the real GPU, the Mule and the Merlin after 20 frames of a moving stick are the same picture inside the cabin. `scripts/shapes/cabin-room.mjs` is the gate: every seat with its instruments moving, and what the GPU holds and which lines are inked against sending all of it.

What's left in a cabin is building the faces (1.4 to 2.5 ms, the Drake 7) and the parts that turn. The Merlin's wheel is about 2,600 of its 9,000 faces, written point by point each frame it turns: a matrix a part would send 16 numbers instead.

## Phase 6: the build in parallel (SharedArrayBuffer)

- Cross-origin isolation in server/index.js: `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: credentialless`. Google sign-in, Turnstile and the Discord embed have to be checked. Safari has no `credentialless` and stays on transferred buffers; Chrome's Document-Isolation-Policy is the fallback.
- Split by job, not by copies of the renderer (a painting copy of windshield.js held about 915 MB): Lite's chunk decoding, the kit's and the marks' kept sets, the starling field, `sweepList`, the interiors' meshes.

## Phase 7: the GPU at 1080p in 7 ms

- Temporal upscaling: draw at about 0.6 to 0.67 a side and rebuild full size from the TAA history, with a sharpen after it (as FSR's RCAS does) and a reactive mask for sprites and glows. TAA was turned off on 2026-11-03 for looking soft, at 90% history with no sharpen. MSAA is off under it.
- Passes kept between frames: the far sun map while the sun moves under a texel, the cloud volume's slices accumulated over frames (four to two), SSAO at half size accumulated.
- The scene governor and the resolution dial driven by the GPU timers at 7 ms.

## Not now: WebGPU

A like-for-like port is slower on the CPU (three.js r183, 4,000 meshes: 9.7 ms against WebGL's 4.5). The gains need render bundles and compute culling, and multi-draw-indirect still isn't in core WebGPU. Phases 1 to 5 are what a WebGPU city would need anyway. Look again after phase 5 (glass-modern.md item 12).

## Small things, any time

- Occlusion by `ANY_SAMPLES_PASSED_CONSERVATIVE` queries on tile boxes instead of the depth readback. A query's answer never waits, which could put occlusion back on the street (`gpuOccStreet`).
- `uploadSolids`' arrays made each frame, `armFadePut`'s spread copy, and the destructuring in the decal and solids loops.

## Results

| Phase | Date | CPU p50 / p95 | GPU p50 | Frames under 8.3 ms | Garbage a frame |
|---|---|---|---|---|---|
| Baseline, 1080p live, busy machine | 2026-12-12 | 19.6 / 31.3 | not taken | 0% (16.7 ms: 2.7%) | not taken |
| Phase 1: cloud cover bake, landmarks off the screen (on against off, same page, `__profileRoute` runs) | 2026-12-12 | 17.9 / 28.0 against 19.8 / 33.0 | not taken | 0% (16.7 ms: 26% against 3.7%) | not taken |
| Phases 1 and 2 so far (park paint, rooms sent ahead in slices, lights and strokes instanced, decals indexed), `__profileRoute` | 2026-12-12 | 17.2 / 30.7, p99 59.2 | not taken | 0% (16.7 ms: 40%) | not taken |

## Reading

| Source | For |
|---|---|
| Chrome, "Rendering large scenes" (developer.chrome.com, modern web guidance) | phases 2, 5, WebGPU |
| Babylon.js, Snapshot Rendering | phase 5, WebGPU |
| three.js BatchedMesh and TAAUNode | phases 2, 7 |
| Haar and Aaltonen, "GPU-driven rendering pipelines", SIGGRAPH 2015 | phase 5, occlusion |
| AMD FidelityFX FSR 2 (gpuopen.com) | phase 7 |
| CHROMIUM_nonblocking_readback (Chromium source) | occlusion |
| CesiumJS 3D Tiles, HLOD | after phase 5 |
