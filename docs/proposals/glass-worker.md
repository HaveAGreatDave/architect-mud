# GLASS on its own thread: the street on foot painted in a worker

**Status: phase 0 measured on Ironside and Marrow. Phase 1 built and on by default (`RENDER_TUNE.footWorker` 1): on from 2026-12-09, off from 2026-12-10 to 12 for a black first-person street on David's PC and a city rebuilt on every swap, back on once glass-120.md phase 5 step 1 fixed the swap and made a black street report itself; phones and browsers without WebGL2 in a worker always paint on the page; phase 2 started (input latency, the console's tools); phases 3 and 4 are design.**

## Phase 0, measured 2026-11-24: the page's other work is under 1%

In the game (a guest on `test.localhost:3000`, the Browser pane at 669×742, Lite, with this day's occlusion and kept-metal changes in), walking Ironside Street outside the clone facility for 30 s with W held and five turns: 1,788 frames, 59.6 fps; `paintWindshield` 10.1 ms a frame (`__footPerf`), 18.0 s of the 30. The long-animation-frame API saw 2 long frames in all, 0.13 s, both in the street view's own callback; nothing else on the page (the socket, the log, the HUD) made one. So the page's other work is far under the 10% bar, and a worker would buy this street next to no frame rate: it already holds 60. ⚠ That's Ironside, not Marrow, where the first in-game measurement (before the day's changes) read 10 to 16 fps. Measure Marrow the same way before deciding phase 1 on frame rate; the case left for a worker is a page that never freezes behind a slow paint, which matters only where the paint is slow.

**Marrow, measured 2026-11-25: the same answer.** A guest on Marrow Street at 916,909 (Marrow House to the north), the pane shown at 488×748, Lite, walking east along the street and back for 30 s with W held and four turns: 552 frames, 18.1 fps, frame gaps p50 49.8 ms, p95 100, p99 167, one 2.5 s hitch. `paintWindshield` read 32 to 59 ms a frame in 5 s windows, and the one-world ticks round it 0.1 to 0.2. The long-animation-frame API saw 189 long frames, 13.7 s, and every one was the street view's own frame callback: no long frame came from the socket, the log, the HUD or anything else. So on the slow street too, the page's other work is nothing, and a worker would buy no frame rate; Marrow is slow because its paint is slow, and the lever is the paint ([sixty-fps.md](sixty-fps.md)). ⚠ The machine was about 56% busy with other sessions' servers while this ran, so the paint times are high against the 19 to 26 ms read the same day on a quieter machine; the split between the view and the rest of the page doesn't depend on that. ⚠ A hidden pane throttles the view to one frame a second; drive it with a timer shim and the per-paint times still come out, but no rate or refresh count does. Phase 1 stays on hold: its only case now is a page that stays responsive while a slow paint runs.

This is [sixty-fps.md](sixty-fps.md) step 7, "move the build to a worker". It's the last and largest of that plan's steps, and this is how to do it.

## What the measurements say first

- **The frame is the CPU's.** On `marrow-foot` (Lite, RTX 2070 SUPER) the GPU takes about 11 ms a frame at the median against 27 ms of CPU; no effect pass is over 3.2 ms of GPU (sixty-fps.md, "The effect passes on foot are not a lever").
- **On foot, the frame is `paintWindshield`.** The street view's own work round it (the camera and every one-world tick) is 0.2 ms a frame (`__footPerf`). In the game the main thread was busy 89% of each 3 s sample, nearly all of it the street view's frame callback.
- **The world build can't be lifted out on its own.** In windshield.js the sweep that builds the world also paints the 2-D canvas as it goes (glows, steam, lettering, the street furniture's ink), fills the GL sinks from inside drawing functions, and reads caches the same pass fills. Splitting "the maths" from "the drawing" means rewriting most of a 60,000-line file.
- **The whole renderer already runs in a worker.** `glass/outlook-worker.js` paints GLASS on its own thread for the view out of a room: windshield.js loads there against a small fake `document` whose canvases are OffscreenCanvases, paints a frame per `frame` message and posts back a bitmap. It has shipped since the outlook moved off the main thread.

## What a worker buys, and what it doesn't

⚠ **A worker doesn't make the paint cheaper.** The same 25-45 ms of JavaScript runs either way. What it buys:

1. **The page stops freezing.** Text, the HUD, the tablet, sockets and audio scheduling run while the city paints, instead of waiting behind it. That's the stutter and the "Reconnected." a long paint causes (a long main-thread block drops the socket).
2. **Overlap.** The worker paints frame N+1 while the page handles frame N's input and the compositor shows it, so the view's rate is set by the paint alone, not the paint plus everything else on the main thread.
3. **A path to parallel work.** Once the paint is in a worker, the pieces that really are separable (the Lite bake's chunk decoding, the kit and mark set builds, the interiors' meshes, as `room-mesh-worker.js` already does) can go to more workers.

So expect the street on foot to stop stalling the page and to gain the 10 to 20% the main thread's other work costs it now. Not 2x. A 2x needs the paint itself to get cheaper or split, which is phase 4.

## The design

The street view's canvas goes to the worker with `transferControlToOffscreen()`, so the worker draws straight to the screen with no bitmap posted back, and paints from its own `requestAnimationFrame`. The page sends what changes, the worker paints the newest state it has.

**Sent when it changes:** the map window, skyline, roads and regions (on a recentre, transferred, not cloned); the actors and contacts (on each server push); weather, hour and moon; the interiors' room data; the tune (`RENDER_TUNE` keys that changed).

**Sent every frame, small:** the camera (`freeCam` view, eye, mapCenter and offset), and the per-frame flags the paint takes (doors' open state, the Pack camera, `roofed`, cuts).

**Sent back:** the frame's view-projection matrix and eye (for `owLate`'s pages laid on glass and `project`), frame stats for `__footPerf` and the profiler, and events the paint raises (sound cues such as `shoreAudioFrame`, GL failures for the `glHold` path).

**Queries stay on the page.** The street view asks height and collision questions synchronously every frame (`modelTopZAt`, `groundObstructionAt`, `streetKitFootAt`, `floorZAt`, `doorBayAt`). They're pure functions of the map and the models, so the page keeps its own windshield.js for them, as it does now, and only stops calling `paintWindshield`. ⚠ Their memo caches then fill on both threads: measure the memory.

## Phases

0. **Measure the page's other work.** The share of a frame the main thread spends outside `paintWindshield` on foot: the long-animation-frame API over a minute of walking, with the socket and the log busy. If it's under 10%, phases 1 to 3 buy smoothness, not frame rate; say so before building.
1. **The street on foot, outside only, behind `RENDER_TUNE.footWorker`.** The worker from the outlook's (its fake `document`, its warm start), with `transferControlToOffscreen` instead of posted bitmaps. Inside a building (one-world rooms, with their live figures, cats, vats and cookers, all functions that can't be cloned) the view goes back to the page as now, so phase 1 is the street only. Gate: the picture matches the page's paint frame for frame on a still camera (`__glFidelity`'s method), and `__footPerf` and the profiler read through.
2. **Its rough edges.** Input latency (one frame at most; the worker paints on receipt of a camera message), context loss in the worker (`glHold` and the rebuild, from there), the console's `window.__` tools proxied to the worker, and a phone (Lite, the narrower budget; OffscreenCanvas WebGL2 isn't everywhere, so it falls back to the page).
3. **The cab and the other seats.** The same worker for the cab, truck and helm views, each with its own per-frame state.
4. **The paint, split.** What can be built apart from the paint moves to more workers and arrives as typed arrays: the Lite chunks' decoding, the kit's and the marks' kept sets, the interiors' meshes. Each lands with a route-bench number, as everything in sixty-fps.md does.

## Phase 2 progress (2026-12-09)

- **Input latency, measured and cut where it can be.** The host times each camera from the page posting it to the worker saying that frame is painted (`footWorkerStats().lat`, `__benchRoute(name, { worker: true })` `painted.lat`); the compositor shows it at its next commit after, which this can't see. On `marrow-foot-game` (Modelshop at 488×745, Lite off, 30 s of warm-up), with the paint at a 20.4 ms median, the worker's own animation frame gave 37.7 ms at the median and 50.7 ms at the 95th percentile. The worker now paints a camera that arrives while it's idle in the next task instead of at its next animation frame (`paintSoon`, on unless `RENDER_TUNE.footPaintNow` is 0): two runs gave 31.5 and 32.8 ms at the median, 44.8 and 50.7 at the 95th percentile, and 37 to 43 frames a second. ⚠ The plan's "one frame at most" can't be met while the paint itself takes more than a frame: latency is the paint plus up to one more, and only a faster paint (phase 4) brings it down. The figure to take in the game is `painted.lat` on the play bench at 1600×900 with Lite.
- **The console's tools, forwarded.** windshield.js and the GL modules hang their tools on the window of the thread that loaded them, so with the worker painting, `__setGfx`, `__setGlassMode`, `__wsProfile` and the rest changed a renderer that wasn't drawing. The worker's `ready` now names the function-valued `window.__*` tools it has (23 in the harness), and the host wraps each on the page (`forwardTools`): while the worker paints, a call runs on the page's copy too, so the page is as it would have been, and hands back the worker's answer as a Promise; with the page painting, it's the page's own. A tool only the worker has gets a page stand-in. A call whose arguments can't be posted stays on the page's copy. An answer that can't be cloned comes back as its plain JSON. ⚠ Values aren't forwarded: `__wsTune` is RENDER_TUNE itself, whose writes already reach the worker (`syncTune`), and `__glLosses`, `__glPT` and the like read the page's; ask for the worker's with `__glassWorker.call('__glPT')`. The gate checks the wrap, the Promise, the page copy, the stand-in and the hand-back (82 checks).

## Phase 1 plan (2026-12-09)

### What it will and won't buy

On the play bench (`__benchRoute('marrow-foot-game', { W: 1600, H: 900, live: true })`, Lite) the frame is the CPU's: about 12 ms of GPU against a CPU p50 of 19.6 ms once the per-frame `gl.isTexture()` stall in figure-hd.js was fixed. Of that, the GL pass's own JavaScript is about 9.5 ms (the solids upload about 3) and the world build about 8 (the arms and their 2-D canvas work 4.5 to 5, the sweep and the street kit 3.5). A worker runs every one of those milliseconds unchanged. Phase 0 found the page's other work under 1% of the frame on Ironside and on Marrow, so the street's frame rate won't move outside the noise.

What it buys: the page keeps its socket, text, HUD, tablet and audio scheduling running while a slow paint runs, so no "Reconnected." behind a long frame and no frozen input; and the thread phase 4 needs before any of the paint can be split. That's the case for phase 1, and the only one. It isn't a step towards 60 fps.

### ⚠ The blocker: what the street paint is handed can't all be posted

freelook-view.js hands `paintWindshield` a view of about 40 keys. Most are plain data. Four aren't:

- `interiorRooms`: the rooms drawn through street doors (73 on Marrow). A room's layout carries methods, which is why the `marrow-foot-game` fixture can't replay them either.
- `roomPeople`, and `self` when it's a close-up figure (first person, the Pack, a scene, a fight shot).
- `pano`, the six faces from the outlook worker (only inside, so out of phase 1).

And after the paint the page reads the canvas: `st.chart.draw` and `streetComicGrab` (the death page's freeze frame; the fight's reel was taken out 2026-12-18), and `owLate`'s pages laid on glass. A canvas handed to a worker with `transferControlToOffscreen` can't be read or drawn on from the page.

So phase 1 has to rebuild the rooms in the worker from `spec` and `pieces`, as `room-mesh-worker.js` already does (`roomLayout` again on that side), send your body as a pose record the worker turns into a figure, and post a bitmap when the page asks for a grab. Without the first two the street shows empty doorways and no hands, which isn't shippable. They're the larger half of the work. If rooms from spec turn out to need state the spec doesn't carry, stop there: phase 1 isn't worth a street with empty doors.

### What the worker owns

- The street view's 2-D canvas, by `transferControlToOffscreen`, answered under its id by the fake `getElementById`. `paintWindshieldFrame` finds its canvas that way and reads `clientWidth`/`clientHeight`, which `asElement` already serves from a `resize` message.
- The GL canvas, its own OffscreenCanvas. The GL pass already draws on its own canvas and blits into the 2-D one (`GL_HOST`, `glTransfer`), so nothing changes there.
- windshield.js and the GL modules, loaded behind the outlook's fake page. `aPage` and `asElement` move out of `glass/outlook-worker.js` into `glass/fake-page.js`, shared by both workers.
- Its own `requestAnimationFrame` loop. It paints the newest state it has and never works through a backlog; a camera message arriving mid-paint replaces the one before it.

### The messages

Page to worker, once: `start { canvas (transferred), W, H, dpr, store (a snapshot of the localStorage keys the renderer reads), tune, fonts }`.

Page to worker, when it changes: `window { map, skyline, roads, regions }` on a recentre, transferred where it's typed arrays; `actors` on each server push; `foes` and `fighters`; `weather { hour, moon, weather, wxField, wxGround, event }`; `tune { the RENDER_TUNE keys that changed }`; `rooms { add: [{ key, spec, pieces, M }], drop: [keys] }`; `resize { W, H, dpr }`.

Page to worker, every frame, under 2 KB: `cam { seq, freeCam view, self (pose record), walker, roofed, nearMax, noWxBadge, bayDoors, streetDoors, drains, contacts, peopleUnculled, tune name }`. `contacts` is the sky traffic's frame array, already plain.

Worker to page: `frame { seq, viewProj, eye, stats }` after each paint (for `project`, `owLate` and `__footPerf`); `cue` for the sounds the paint raises (`shoreAudioFrame` and the like); `glFail`, `lost`, `restored`; `grab { bitmap }` in answer to a `grab` request; `rpc` replies for the console.

### Everything that reaches for the page

windshield.js has about 120 touches of `document`, `window` or `localStorage`, and the GL modules a handful. By kind:

- **Answers empty, and that's right:** `ensureWindshieldStyles` (`#cockpit-ws-styles`), `dashCanvas`, the `bigscreen` class, `handoverOnScreen` (no `getBoundingClientRect` on screen, so the plain path, which is what the worker wants), `ws-cloudvol-toast` (the page shows its own).
- **Sent from the page:** the `localStorage` keys (`architect_gl_tier`, nav marks, `architect.benchTune`, cloud volume) as the `store` snapshot the fake `localStorage` serves; `data-motion` and `data-intro` as flags; `.ds-bay.open` (`_bayService`) as a flag in `cam`.
- **Fonts:** `document.fonts` and `FontFace` loads go to `self.fonts`, which a worker has; the face is loaded there before the first paint.
- **`window.__*` tools** (`__wsTune`, `__wsProfile`, `__setGfx`, `__setGlassMode`, `__setBench`, `__freecam`, `__glPT`, `__glLosses`, `__glChurn` and the `*Pending` queues) land on the worker's `self` and are reached through the console proxy below.

A new page touch added later answers empty in the worker without a word, so the gate checks for it (below).

### What stays on the page

Its own windshield.js for the synchronous queries the walk asks every frame: `modelTopZAt`, `groundObstructionAt`, `streetKitFootAt`, `floorZAt` and `doorBayAt` (through `measureDoorway`). Input, the camera, the one-world ticks, the HUD and text, and audio stay too. The only change is that the street view stops calling `paintWindshield` and sends messages instead.

### The switch and the fallback

`RENDER_TUNE.footWorker`, 0 by default. With it on, the page still paints when:

- there's no `OffscreenCanvas` or `transferControlToOffscreen`, or `new OffscreenCanvas(1, 1).getContext('webgl2')` answers null;
- `GL_TIER` says a phone;
- you're inside a building (`st.inside`), with its live figures, cats, vats and cookers;
- the camera carries a figure the pose record can't describe.

⚠ A transferred canvas can't come back. Going inside swaps a fresh `<canvas>` into the view for the page to paint; coming out makes another and transfers that. The worker keeps its scene, so only the GL canvas is rebuilt.

### Context loss

The worker listens for `webglcontextlost` and `webglcontextrestored` on its GL OffscreenCanvas and runs the rebuild there, as gl/context.js does now. It posts `lost` so the page shows the `glHold` notice. If the worker dies (its `error` event), the page falls back to its own paint on a new canvas and says so in the console once.

### The tools

- `__footPerf` and the windshield profiler read the stats that ride on each `frame`.
- `__benchRoute` stays on the page path, since the benches read pixels back in the same task. A `worker: true` option drives the worker instead, for the A/B.
- The console gets `__glassWorker.call(name, ...args)`, which runs a `window.__*` tool in the worker and returns a promise, and `__glassWorker.eval(src)` for debugging. `RENDER_TUNE` writes on the page are sent on as `tune`, so the two copies agree.

### Memory, measured first

Two copies of the renderer, and two sets of memo caches (the page's queries fill theirs, the worker's paint fills its own). Before any other step: on Marrow, warm the outlook worker (the same code) and read `performance.measureUserAgentSpecificMemory()` with and without it, or the worker's row in Chrome's task manager if the page isn't cross-origin isolated. Over 150 MB more, stop.

### The gate

`scripts/client/foot-worker-smoke.mjs`, in the client group of the manifest. It loads `glass/fake-page.js` and windshield.js in a Node `worker_threads` worker under the DOM stub, sends `start`, `window` and a few `cam` messages from the `marrow-foot-game` fixture, and checks that nothing throws, each `frame` carries a `viewProj`, and every message passes `structuredClone` (a function slipped into the view fails here, not in a player's console). It also lists the view keys freelook-view.js passes and fails on one that's neither in the protocol nor marked page-only. It needs no browser, DB or port.

### Progress (2026-12-09)

- **Step 1, memory: go.** In the Browser pane on `repo-static` (not cross-origin isolated, so the main thread's `performance.memory` only, each mode in a fresh tab), the `marrow-foot-game` recording without its rooms at 800×450, Lite: one copy painting settles at about 915 MB of JS heap (1.7 GB at its peak), and a copy that only loads windshield.js and asks `modelTopZAt` 2,000 times holds about 75 MB. With the worker painting, the page's heap stayed at 75 MB. So the page's second copy costs about 75 MB, under the 150 MB bar, because the page stops filling the paint's caches. ⚠ The worker's own heap couldn't be read without isolation; it's taken to be the painting copy's.
- **Step 2, built:** `glass/fake-page.js` holds `aPage` and `asElement`, and `glass/outlook-worker.js` imports them. `asElement` now takes the page canvas's CSS size as a `box`: read off the backing store, a renderer that sizes its canvas from `clientWidth` times its resolution scale shrank it a frame at a time to 2×2.
- **Step 3, built in a harness, not wired into the street view:** `glass/foot-worker.js` takes the transferred canvas and paints from its own rAF. On the recording it painted 120 frames with no errors, paint p50 34.5 ms against the page's 40 to 42 on the same busy machine, and the picture matched the page's on a still camera within a mean of 4 levels in 255 (4.7% of pixels over 30), most of it the two running at different adaptive resolutions (640×360 against 560×315) with the dials unpinned. The strict check pins them as route.js's `pinned` does. Messages built so far: `start`, `frame`, `canvas`, `resize`, `tune`, `stop`, `stats`, `call`, `grab`, `debug`.
- **Wired in, on by default since 2026-12-09:** freelook-view.js calls `paintFoot` (`glass/foot-host.js`) where it called `paintWindshield`, and `disposeFoot` as the view closes. With `RENDER_TUNE.footWorker` set to 1 the worker paints the plain street (on foot, outside, the walker's own camera, no chart, no first-person body) and the page paints everything else; each change of thread puts a fresh clone of the canvas in the view. A frame sends only the keys whose value changed since the last. Driven from the harness on the recording (`paintFoot` with a stand-in `st`): worker, page and worker again, with no failure and no key dropped; then, warm, the page ran 180 frames in 3.1 s (about 58 fps, worst frame 90 ms) while the worker painted 53 at 52 ms each. ⚠ The first page frame after a switch builds the page's GL scene cold (seconds), and the worker's first after a swap rebuilt for about 5 s here, so a camera that keeps changing thread (the Pack) would stall; those keep the page for now. ⚠ Not tried in the game yet: a guest can't reach Marrow without the prologue. Every reader of the last frame is covered (step 6).
- **Step 4, the rooms through street doors, built:** `keepInteriors` (freelook-view.js) also keeps what each room was made from as plain data (`interiorSrc`: the room's row, its building's tile, the door shift, its lamp, dimmer and drapes), with a version. The host sends that list when the version changes, and each frame the keys drawn (`roomKeys`); the worker makes the rooms with the same `interiorRoomsOf`, each building's together, and builds their meshes on its own mesh worker. A room on a vessel keeps the page. Tried in the harness with the Solenne's 80 rooms from `content/` (the recording's 73 are all hers), the camera on Marrow facing her door: the page and the worker draw the same lobby through the glass, desk, lamps and lettering. Warm, the worker painted 281 frames in 8 s (21.9 ms each) while the page's own timer loop never waited more than 18 ms. A lamp, the mains or the drapes changing goes through `owRelight`, which makes the rooms again and bumps the version, so the worker gets them as the page does. (A lift's doors came in step 9.) ⚠ In the same run the page's `requestAnimationFrame` came 20 times a second, and one earlier run had an 11.8 s gap between two of them while `paintFoot` itself took 0.2 ms. The street view paints from rAF, so that's the first thing to measure in the game.
- **Step 5, your own body, built:** `fpSelf`'s record is plain data but for its look `o`, whose identity keys your figure's build in gl/street-hd.js, so the host sends `o` as its own key only when it's another object and the worker puts its kept copy back on the record. A body in a zone's own skin (`self.skin`, the In Between's outline) keeps the page. Faces needed one change: a worker has no `Image`, so gl/face-atlas.js fetches the atlas into an `ImageBitmap` made flipped, unpremultiplied and unconverted, since WebGL ignores those pixel stores for a bitmap. In the harness the page and the worker draw the same body, looking down in first person and from in front in third. ⚠ The worker's first frames with your body took about 450 ms each while it built your figure; warm it painted at 66 ms with the camera looking down at you.
- **Step 6, the page's readers of the last frame, built:** only one needs pixels: a fight's comic (street-comic.js), whose reel and freeze read the canvas by `drawImage`. While a fight wants frames, the host asks the worker for a copy every 100 ms and lays each on a hidden canvas of the page's own in the view's `.ws-wrap` (`footLastFrame`), which street-comic reads as it read the street's canvas, fight overlay included. The rest need no pixels: a click on a person reads only the canvas's box, the star chart keeps the page, and the pages laid on a room's glass (`owLate`), the kitchen and the chem lab only run indoors, where the page paints. In the harness a kill's page came out whole, all three panels from the worker's frames, 617 ms after the kill as the comic times it; the first copy reached the page 32 ms after the first ask. ⚠ A freeze is up to 100 ms plus a round trip behind the moment.
- **Step 7, a lost context, built:** nothing in GLASS had to change. gl/context.js watches its canvas for `webglcontextlost` and `webglcontextrestored` (core/lost.js), an OffscreenCanvas fires both in a worker, and so the pass's own recovery runs there: `glHold` keeps the last frame, and world.js builds a fresh scene once the context is back. The worker sends each new `__glLosses` entry to the page as `lost` (kept on `__glassWorker.losses()`), and `__glassWorker.lose(ms)` drops every WebGL2 context the worker made and restores them after `ms`. A worker that dies already hands the street back to the page (`onerror`). In the harness, a loss while warm took two frames of about 720 ms while it rebuilt, then 194 frames at 16 ms with the same picture as before, body included; a loss while still warming recovered the same way. One loss logs one entry per context the worker holds.
- **Swaps and a black street, 2026-12-12 (glass-120.md phase 5 step 1):** a hand-over no longer disposes the page's scene, so the page takes the street back without building the city (`FOOT_TUNE.keepPageMs`, 30 s, foot-host.js). And four times after its first frame of the city, or after a change of person, the worker asks its contexts for GL errors (a check is a round trip, 77 ms at 1080p, so no more than that): a run of GL_INVALID_OPERATION, which a feedback loop leaves, has it name the pass with the feedback watch (gl/core/callcount.js) and report `failed`, so the page paints again. The black picture itself wasn't reproduced on the dev PC.
- **Step 9, the tools and the last gaps, built:**
  - `__footPerf()` now has `worker`: the worker's frames and ms since the last read (`footWorkerStats`), whose stats also give the median and the worst frame, since a city still building has a few frames of seconds that drown the mean.
  - RENDER_TUNE written on the page reaches the worker by itself: every 250 ms the host compares the plain values with what it sent and posts the ones that changed (`syncTune`), so the settings screen, `__setGfx` and the console all reach it without `__glassWorker.tune()`.
  - `__benchRoute(name, { worker: true })` drives the same views through `paintFoot`, one an animation frame, after `warmMs` (8 s by default) of warm-up, and returns `page` (the page's share a frame), `gaps` (frame to frame on the page), `painted` (the worker's frames, mean, median, worst and rate) and the rooms made. It takes no GPU timings, passes or shot, and puts districtcost.js's own canvas back after. On `marrow-foot-game` with 30 s of warm-up (Modelshop at 488×745, Lite off, the pane in front): the page's share was 0.1 ms at the median and 1.3 ms at the 99th percentile, and the worker painted at a 34.7 ms median, 9.8 frames a second, worst 835 ms. ⚠ The page's frame gaps were 16.7 ms at the median but 883 ms at the 99th percentile and 1.2 s at worst, which the page's own share can't explain: the game test needs to find out whether that's the GPU shared with the worker, the pane, or something else.
  - A lift's doors: on the street they only move for a few seconds after you step out of a room by the lift (indoors the page paints), but the worker now has them exactly. `owLiftTick` keeps the doors' state as plain data while one is moving and once more as the last shuts (`owLiftArgs`), the street view passes it as `liftDoors`, and the worker sets it on its own rooms. In the harness, opening all 34 of the Solenne's lift rooms put leaves on the 11 whose meshes were built; a room with no mesh yet has nothing to move, on the page as in the worker.
  - The gate has 71 checks now: the tune write goes alone and once, the lift doors pass, and the stats' median and worst.
- **Step 11, the game on Marrow, partly measured (2026-12-09):** a test.localhost guest at 916,909, the Browser pane in front, GLASS Lite, 491×886, the machine at about 60% CPU from other work. Each run is 30 s with W held on the free camera and four turns; `RENDER_TUNE.footStall` (ms, 0 by default, test only) is a busy wait after each street paint on whichever thread paints, standing in for a slow paint.

  | Run | Page fps | Long-frame share | Input to next page frame, p50 / p95 | Paint | "Reconnected." |
  |---|---|---|---|---|---|
  | Page | 13.3 | 79% | 76 / 140 ms | 71 ms | 0 |
  | Page, 200 ms forced | 3.0 | 99% | 329 / 640 ms | 326 ms | 0 |
  | Worker | 55.3 | 7.6% | 11 / 26 ms | worker p50 65 ms | 0 |
  | Worker, 200 ms forced | not run | | | | |

  So the page did stall: painting on the page, four fifths of every second is one long animation frame, and an input waits a whole paint before anything answers it. With the worker the page keeps its frames and answers inputs in under a frame. The socket held in every run, so "Reconnected." isn't what a slow paint costs on this machine; the cost is the page's frames and its input.
  ⚠ What's missing: the worker run stood against a bollard, so it turned but didn't walk; the forced-paint worker run and the worker's memory in the game weren't taken (a reload put the guest back at the clone facility, and the street path doesn't run indoors). The worker's first frames on the street took up to 9 s while it built, then settled at 65 to 70 ms.
  **Verdict (2026-12-09): on for desktop.** It was first left off pending the two runs below; David turned it on on the step 11 numbers, and those runs are still owed as a check. The page stalls without the worker and doesn't with it, which is the case for turning it on, but a walking worker run with the forced paint, and the worker's heap from the browser's task manager, have to be taken first. If those agree, turn `footWorker` on for desktop.
  The harness `tools/modelshop/tmp-footworker/` is replaced by `__benchRoute(name, { worker: true })` and this in-game trial: delete it.
- **Step 8, the gate, built:** `scripts/client/foot-worker-smoke.mjs`, in the manifest's client group (about 3 s). It doesn't paint: under the DOM stub a stand-in Worker keeps what glass/foot-host.js posts, and 65 checks hold the host to its rules. Off by default, and nothing starts; on, the canvas goes in `start` with its CSS size; every message survives a structured clone, and the marrow-foot fixture's view drops no key; later frames send only what changed; your body's look goes apart and only when it's another object; the rooms go once per version and each frame names the keys; a function in the view is dropped, said once, and the frame still goes; a vessel's room, a body in a zone's skin, indoors, the star chart and a scene each give the page the street and the worker takes it back on a fresh canvas; a resize is sent; the grab lands on the hidden canvas; a loss is kept and a failure gives the page the street. It also checks that foot-worker.js handles every message type the host posts, and that fake-page.js sizes the canvas from the page's box. Sending your look inside the body record again failed it, as it should. The plan's worker run in Node under the stub isn't done: windshield.js needs a real WebGL2 in the worker, so the browser harness is still how the painting is checked.

### The build, in order

1. Measure the memory (above). Go or stop.
2. Move the fake page to `glass/fake-page.js`. Check: the outlook's `peek` picture is the same before and after.
3. The worker paints the street, no rooms and no figure, behind `footWorker`. Check: `__glFidelity`'s method on a still camera, rooms and figure off on both sides, matches frame for frame.
4. Rooms from spec in the worker. Check: the same with rooms on, on Marrow facing Marrow House's door.
5. Your body as a pose record. Check: the same in first person and with the Pack open.
6. Grabs for the fight's reel and freeze frame, the chart and `owLate`. Check: a street fight's comic page shows its frame.
7. The fallbacks and the inside and outside swap. Check: walk in and out of Marrow House 20 times; the worker's heap ends where it started.
8. Context loss. Check: `WEBGL_lose_context` in the worker, and the street comes back.
9. The tools. Check: `__footPerf` and `__glassWorker.call('__wsTune')` read from the worker.
10. The gate, in the manifest.
11. The game, on Marrow: a 30 s walk with a forced 200 ms paint, page against worker. Check: long-animation-frame share and socket drops fall to near none with the worker; the frame rate is the same within the noise. If the page didn't stall in the first place, say so and leave the switch off.

## Risks

- **Two copies of the renderer.** windshield.js and the GL modules load on both threads: about twice the code memory and two sets of memo caches. Measured in phase 1 before anything else.
- **What the paint touches on the page.** Anything in windshield.js that reaches for the real DOM or `window` (the outlook worker found these as it went) answers empty in the worker; each has to arrive by message or stay on the page.
- **Debugging.** Console tools, `RENDER_TUNE` edits and the profiler talk to the page's copy by default. Every one has to say which thread it means.
- **The gates.** The smoke tests and the regress suite run the renderer on one thread; the worker path needs its own gate, or it rots.

## Measuring

- `__benchRoute(name, { live: true })` measures the paint either way; the worker changes the page around it, so the number that matters is the game's: the frame rate and the long-animation-frame share on foot, page against worker, on the same street.
- `__footPerf` and the windshield profiler, read from the worker.
