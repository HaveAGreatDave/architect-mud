# GLASS renderer and seat notes

Engineering notes for the GLASS renderer (`client/game/js/panels/windshield.js` and `client/game/js/panels/gl/`), the free camera and the seat layouts. Moved out of CLAUDE.md on 2026-09-27. Each section says what the rule is, why it exists and which gate checks it. Numbers are from one machine with a discrete NVIDIA card unless a section says otherwise. Where a section mentions the two-lists rule: a new gate goes in both the `pretest:regress` chain and `npm run shapes:smoke` (see CLAUDE.md).

## Contents

- [Rooms in GLASS](#rooms-in-glass)
- [Big screen and seat layout](#big-screen-and-seat-layout)
- [Free camera standing mode](#free-camera-standing-mode)
- [Jumping on foot (`foot-jump.js`)](#jumping-on-foot-foot-jumpjs)
- [Looking down: the ground behind the eye](#looking-down-the-ground-behind-the-eye-groundbehind)
- [The draw limit goes by the eye](#the-draw-limit-goes-by-the-eye-farline)
- [A walker's plants stay put (`scatterThin`, 2026-12-29)](#a-walkers-plants-stay-put-scatterthin-2026-12-29)
- [The trim's ring goes by the eye (`RENDER_TUNE.lodEye`, 2026-12-29)](#the-trims-ring-goes-by-the-eye-render_tunelodeye-2026-12-29)
- [Standing camera (`freecam.js` `stand` mode)](#standing-camera-freecamjs-stand-mode)
- [Vantages (`plugins/freelook`, `flags.telescope`)](#vantages-pluginsfreelook-flagstelescope)
- [Echelon superstructure (`YACHT_TIERS`)](#echelon-superstructure-yacht_tiers)
- [GLASS 2 as the default renderer (`RENDER_TUNE.gl`)](#glass-2-as-the-default-renderer-render_tunegl)
- [See-through fixes: putting 2-D surfaces on the depth buffer](#see-through-fixes-putting-2-d-surfaces-on-the-depth-buffer)
- [The far dissolve, over the ground (`RENDER_TUNE.glHazeSplit`)](#the-far-dissolve-over-the-ground-render_tuneglhazesplit)
- [The night sky](#the-night-sky)
- [Projection matrix units](#projection-matrix-units)
- [Which tiles belong to which renderer](#which-tiles-belong-to-which-renderer)
- [The skyline past the window (`noteSkyline`)](#the-skyline-past-the-window-noteskyline)
- [Model quality board (`npm run models:quality`)](#model-quality-board-npm-run-modelsquality)
- [Ground shader (`RENDER_TUNE.glFloor`)](#ground-shader-render_tuneglfloor)
- [Clip plane fitting (`RENDER_TUNE.nearFit`)](#clip-plane-fitting-render_tunenearfit)
- [Option allowlist (`npm run gl:opts`)](#option-allowlist-npm-run-glopts)
- [Vertex streaming (gl/stream.js(../../client/game/js/panels/gl/stream.js))](#vertex-streaming-glstreamjsclientgamejspanelsglstreamjs)
- [Ground buffer caching (`groundGPU`, `groundKeep`)](#ground-buffer-caching-groundgpu-groundkeep)
- [Fidelity readings](#fidelity-readings)
- [Facade glazing bands](#facade-glazing-bands)
- [World text on the depth buffer (`RENDER_TUNE.glSign`)](#world-text-on-the-depth-buffer-render_tuneglsign)
- [Sort bias versus depth offset (`DECO_PULL`, `BLADE_PROUD`)](#sort-bias-versus-depth-offset-deco_pull-blade_proud)
- [Sign culling (`cull` on a decal)](#sign-culling-cull-on-a-decal)
- [Sign lettering range (`RENDER_TUNE.signFar`)](#sign-lettering-range-render_tunesignfar)
- [Sign occlusion probe removed on GL](#sign-occlusion-probe-removed-on-gl)
- [`__glLeak` can't see the detail kit](#__glleak-cant-see-the-detail-kit)
- [Sign typefaces (`signFontOf`)](#sign-typefaces-signfontof)
- [Declining kit sections (`KIT_DECLINE`)](#declining-kit-sections-kit_decline)
- [What's left on the canvas](#whats-left-on-the-canvas)
- [GLASS 1 is the plain fallback (2026-10-17)](#glass-1-is-the-plain-fallback-2026-10-17)
- [GLASS Lite (`RENDER_TUNE.glassLite`, 2026-11-09)](#glass-lite-render_tuneglasslite-2026-11-09)
- [The far ring (`RENDER_TUNE.massFar`, 2026-12-18)](#the-far-ring-render_tunemassfar-2026-12-18)
- [What the street's build worker keeps (2026-12-18)](#what-the-streets-build-worker-keeps-2026-12-18)
- [A buffer drawn often is `STATIC_DRAW` (`RENDER_TUNE.glMassStatic`, 2026-12-13)](#a-buffer-drawn-often-is-static_draw-render_tuneglmassstatic-2026-12-13)
- [A cache counted in frames is counted in builds (`RENDER_TUNE.retainMs`, 2026-12-15)](#a-cache-counted-in-frames-is-counted-in-builds-render_tuneretainms-2026-12-15)
- [Rooms are painted by the street's worker (`RENDER_TUNE.footWorkerInside`, 2026-12-15)](#rooms-are-painted-by-the-streets-worker-render_tunefootworkerinside-2026-12-15)
- [Per-pass GPU time (`__glPassMs()`)](#per-pass-gpu-time-__glpassms)
- [The mass culled to the view (`RENDER_TUNE.glMassCull`)](#the-mass-culled-to-the-view-render_tuneglmasscull)
- [The dusk blended on the GPU (`RENDER_TUNE.glDuskGPU`)](#the-dusk-blended-on-the-gpu-render_tuneglduskgpu)
- [Measuring in the game and on a phone (`__glassBench()`)](#measuring-in-the-game-and-on-a-phone-__glassbench)
- [Prop shadows (`RENDER_TUNE.glPropShadow`)](#prop-shadows-render_tuneglpropshadow)
- [Lamp shadows (`RENDER_TUNE.glLampShadow`)](#lamp-shadows-render_tunegllampshadow)
- [Fish shadows (`gl/fish-shadows.js`)](#fish-shadows-glfish-shadowsjs)
- [TAA and the floor](#taa-and-the-floor)
- [Measuring the frame (`__glFrame()`)](#measuring-the-frame-__glframe)
- [Hardware coverage](#hardware-coverage)
- [A pass that didn't draw](#a-pass-that-didnt-draw)
- [Phones (2026-09-28)](#phones-2026-09-28)
- [Releasing GL scenes (2026-09-17)](#releasing-gl-scenes-2026-09-17)
- [Fidelity measurement (`__glFidelity()`)](#fidelity-measurement-__glfidelity)
- [Archetypes in the occluder field](#archetypes-in-the-occluder-field)
- [Night lights past `lodNear`](#night-lights-past-lodnear)
- [Adornments on the depth buffer (`RENDER_TUNE.glDeco`)](#adornments-on-the-depth-buffer-render_tunegldeco)
- [Lights as sprites](#lights-as-sprites)
- [Pixel sizes are device pixels (`npm run gl:dprsize`)](#pixel-sizes-are-device-pixels-npm-run-gldprsize)
- [Road fading](#road-fading)
- [Building power outages](#building-power-outages)
- [Point lights on walls](#point-lights-on-walls)
- [Materials](#materials)
- [The cel look (`RENDER_TUNE.glToon`, `glInk`)](#the-cel-look-render_tunegltoon-glink)
- [Sky beam](#sky-beam)
- [Trade words on signs](#trade-words-on-signs)
- [Voltage and Aurelia rebuild (2026-09-20)](#voltage-and-aurelia-rebuild-2026-09-20)
- [Snow on the ground](#snow-on-the-ground)
- [Trodden ground and ground grain (`RENDER_TUNE.glWear`, `glGrain`)](#trodden-ground-and-ground-grain-render_tuneglwear-glgrain)
- [Where two grounds meet (`RENDER_TUNE.glGroundBlend`)](#where-two-grounds-meet-render_tuneglgroundblend)
- [The grounds up close (`RENDER_TUNE.glGroundTex`)](#the-grounds-up-close-render_tuneglgroundtex)
- [Grass and pebbles, and the shadows on them (`RENDER_TUNE.glGroundKit`)](#grass-and-pebbles-and-the-shadows-on-them-render_tuneglgroundkit)
- [Building shadows on the ground (`RENDER_TUNE.glGroundSun`)](#building-shadows-on-the-ground-render_tuneglgroundsun)
- [Plinth and crown bands](#plinth-and-crown-bands)
- [Sign stand-off](#sign-stand-off)
- [Clear wall band for a name](#clear-wall-band-for-a-name)
- [Sign shape and camera](#sign-shape-and-camera)
- [Graffiti hands](#graffiti-hands)
- [Halcyon Fields tint (`RENDER_TUNE.hfTint`)](#halcyon-fields-tint-render_tunehftint)
- [Lit drums (2026-09-27)](#lit-drums-2026-09-27)
- [Pilaster ranks (removed)](#pilaster-ranks-removed)
- [Cloud deck on the depth buffer (`RENDER_TUNE.glClouds`)](#cloud-deck-on-the-depth-buffer-render_tuneglclouds)
- [How the cloud volume is lit (`cloudVolPhase`, `cloudVolMs`)](#how-the-cloud-volume-is-lit-cloudvolphase-cloudvolms)
- [Cloud shadows on the city (`RENDER_TUNE.glCloudShadow`)](#cloud-shadows-on-the-city-render_tuneglcloudshadow)
- [Sun shafts (`RENDER_TUNE.glSunShafts`)](#sun-shafts-render_tuneglsunshafts)
- [The deck from the street and up close (2026-11-28)](#the-deck-from-the-street-and-up-close-2026-11-28)
- [Cloud genera](#cloud-genera)
- [The deck's own sunset (`vol.sunCol`)](#the-decks-own-sunset-volsuncol)
- [Nothing in the cloud deck is cut (2026-10-02)](#nothing-in-the-cloud-deck-is-cut-2026-10-02)
- [Flying things write depth (`RENDER_TUNE.glAirDepth`)](#flying-things-write-depth-render_tuneglairdepth)
- [Baked billboards are for landmarks](#baked-billboards-are-for-landmarks)
- [Depot shed as geometry (`RENDER_TUNE.glBay`)](#depot-shed-as-geometry-render_tuneglbay)
- [Signal masts on the depth buffer](#signal-masts-on-the-depth-buffer)
- [Echelon fittings on the depth buffer](#echelon-fittings-on-the-depth-buffer)
- [Ground-pass dressing (`emitGroundLate`)](#ground-pass-dressing-emitgroundlate)
- [Windsocks](#windsocks)
- [Helipads](#helipads)
- [Corner light-runners on hand-written towers](#corner-light-runners-on-hand-written-towers)
- [Airfield gate](#airfield-gate)
- [Benches pin the adaptive dials](#benches-pin-the-adaptive-dials)
- [The original GL spike](#the-original-gl-spike)
- [Moving parts (`RENDER_TUNE.motion`)](#moving-parts-render_tunemotion)
- [Moving-part shading](#moving-part-shading)
- [Lattice palettes for crane masts](#lattice-palettes-for-crane-masts)
- [Cut lattice openings](#cut-lattice-openings)
- [Rear and flank piers (section 1e of `derivedKit`)](#rear-and-flank-piers-section-1e-of-derivedkit)
- [Camera pitch (`camPitch`)](#camera-pitch-campitch)
- [The sea surface](#the-sea-surface)
- [Swell versus chop](#swell-versus-chop)
- [Why the swell is a mesh](#why-the-swell-is-a-mesh)
- [Lighting](#lighting)
- [Sea state from the wind](#sea-state-from-the-wind)
- [The ship's ride](#the-ships-ride)
- [The sea clock](#the-sea-clock)
- [Shader traps](#shader-traps)
- [Measurement](#measurement)
- [Crest translucency](#crest-translucency)
- [Wake foam trail](#wake-foam-trail)
- [Spectral spread](#spectral-spread)
- [Sea benches](#sea-benches)
- [Harbour shelter](#harbour-shelter)
- [Hull inertia and roll response](#hull-inertia-and-roll-response)
- [Shoaling refraction](#shoaling-refraction)
- [Surf and breaking](#surf-and-breaking)
- [Foam that stays](#foam-that-stays)
- [Far swell](#far-swell)
- [Displaced chop near the eye](#displaced-chop-near-the-eye)
- [Foam keyed on steepness (not built)](#foam-keyed-on-steepness-not-built)
- [Hydro launches](#hydro-launches)
- [Neon glitter on the harbour](#neon-glitter-on-the-harbour)
- [Underwater camera](#underwater-camera)
- [Seabed view](#seabed-view)
- [Wet glass after surfacing](#wet-glass-after-surfacing)
- [Bench clock for temporal events](#bench-clock-for-temporal-events)
- [Street lamp pools](#street-lamp-pools)
- [Glow radius floor and lamp halos](#glow-radius-floor-and-lamp-halos)
- [Ground shader lights on dry nights](#ground-shader-lights-on-dry-nights)
- [The street kit's night](#the-street-kits-night)
- [Dust on the wind (`RENDER_TUNE.dust`, `dustHalf`)](#dust-on-the-wind-render_tunedust-dusthalf)
- [The highway's signs](#the-highways-signs)
- [The South Gate, the inspection plaza and the no-fly block](#the-south-gate-the-inspection-plaza-and-the-no-fly-block)
- [The street kit up close](#the-street-kit-up-close)
- [Where the slum's paving gives out (`RENDER_TUNE.slumGround`)](#where-the-slums-paving-gives-out-render_tuneslumground)
- [The slum's clutter (`RENDER_TUNE.slumStuff`)](#the-slums-clutter-render_tuneslumstuff)
- [Measuring the pools](#measuring-the-pools)
- [Lightning channel](#lightning-channel)
- [Lightning draw order](#lightning-draw-order)
- [Lightning scene light](#lightning-scene-light)
- [Storm sea floor](#storm-sea-floor)
- [Weather-aware wind](#weather-aware-wind)
- [Forward-leaning waves](#forward-leaning-waves)
- [Foam on the crest front](#foam-on-the-crest-front)
- [Modelshop serves a stale glbench.js](#modelshop-serves-a-stale-glbenchjs)
- [Crest spray](#crest-spray)
- [More wave components (reverted)](#more-wave-components-reverted)
- [Hydro seat](#hydro-seat)
- [Hydro HUD wheel](#hydro-hud-wheel)
- [Torn foam](#torn-foam)
- [Two foam populations](#two-foam-populations)
- [Foam quantiler accuracy](#foam-quantiler-accuracy)
- [Far-water whitecaps](#far-water-whitecaps)
- [Whitecap size](#whitecap-size)
- [Bigger storm seas (101 m swell)](#bigger-storm-seas-101-m-swell)
- [Sea headroom at the 101 m wavelength](#sea-headroom-at-the-101-m-wavelength)
- [Graded sea patch (state 8)](#graded-sea-patch-state-8)
- [Decal texture cache](#decal-texture-cache)
- [District cost bench](#district-cost-bench)
- [Truss web LOD](#truss-web-lod)
- [Cliff massifs](#cliff-massifs)
- [The ballpark (`gl/ballpark.js`)](#the-ballpark-glballparkjs)
- [The light grid and TAA (`glCluster`, `glTaa`)](#the-light-grid-and-taa-glcluster-gltaa)
- [Viper scale and ground stance](#viper-scale-and-ground-stance)
- [Truck part sort](#truck-part-sort)
- [Boat pilothouse](#boat-pilothouse)
- [Model depth pass](#model-depth-pass)
- [Truck cab eye height and prop scale](#truck-cab-eye-height-and-prop-scale)
- [Derived kit budget](#derived-kit-budget)
- [Uniforms are written every frame](#uniforms-are-written-every-frame)
- [The interior as a viewmodel pass](#the-interior-as-a-viewmodel-pass)
- [Ground layer polygon offset](#ground-layer-polygon-offset)
- [Wall wash switched off](#wall-wash-switched-off)
- [Light slot fades](#light-slot-fades)
- [No emission channel](#no-emission-channel)

## Rooms in GLASS

Since 2026-12-08 GLASS is the only renderer for rooms. Every room you walk into is drawn inside GLASS's own scene, in the city, with the street and the other buildings past its windows. The Room Stage, which drew a room on a canvas of its own, was deleted that day. The plan behind this is [one-world-interiors.md](../proposals/one-world-interiors.md); this section is how it works now.

**Who gets it.** Only the `visual` display rung has 3-D. On `textgames` and `log` a room is text, and the roomstage plugin refuses its 3-D verbs ([systems-display-mode.md](../systems-display-mode.md)). A room GLASS can't take (not on a building's walk, no WebGL2, outside the view's window) also stays as text: dispatch.js sends `room close` and the log carries the room.

**How a room gets there.**

1. On foot, `plugins/freelook` sends the rooms of the buildings near you with the street (`interiors` on `freelook_open`, `INTERIOR_R` tiles round you and `INTERIOR_AHEAD` the way you're walking), laid out by the roomstage plugin's `buildingRoomsNear`. A tall building comes a band of floors at a time.
2. freelook-view.js keeps them (`keepInteriors`) and places each room behind its building's street door: the doorway is measured off the GLASS model (`doorShift`), and `interiorRoomsOf` in room-interiors.js gives each room its matrix into the tile (`roomToGlass`). A ship's rooms are placed on her every frame instead (`placeOnVessel`).
3. glass/interiors-near.js picks which rooms are drawn whole, which as a lit box, and which not at all, by distance (`pickInteriors`). The meshes are built in a worker (room-mesh-pool.js) from the same `buildRoom` (gl/room-mesh.js) the room's plan feeds, and gl/interiors.js draws them in the world pass.
4. When the server puts you in a room it sends `room_view`, and dispatch.js hands it to `freelookTakeRoom`. GLASS stands you in the room, cuts your storey out of the building's model (`insideCut`) and starts the room's own pieces: its people, card, locks, lift, sound, plumbing and the rest. If GLASS can't take it straight away, dispatch asks again with `room world`; if it still can't, the room is text.

**Moving about.** Walking through a doorway inside a building is the ordinary `move <dir>`, and the server answers with the next `room_view`. The room messages (`room_people`, `room_locks`, `room_glass`, `room_plumbing`, `room_here`, `room_tickets`, `room_sheets`, `room_vehicles`, `elevator_ride` and so on) each go to a `freelook*` function. Every one is proxied in lazy-views.js, or `imports:smoke` fails.

**What's shared and what isn't.** The plan (client/shared/room-layout.js, building-graph.js), the mesh (gl/room-mesh.js) and the `room-*.js` and `gl/room-*.js` pieces are ROOM's, and GLASS draws with them. gl/room-renderer.js, the Stage's old renderer, stays for the kitchen, chem and sequence views and the Modelshop's labs. glass/outlook.js paints the city from high floors (below).

**The city from a high floor.** Above 12 m of eye height (`OW_PANO_MIN_M`) the city through the glass isn't drawn live: glass/outlook.js paints it six times on its own thread (glass/outlook-worker.js), the room's front, right, back, left, down and up, and gl/pano.js draws those faces behind the room, each corrected for the step you've taken since it was painted. `owPanoFrame` tells it where you're looking, so the faces you look through are repainted first. Lower down a pavement a few metres off can't be a picture, so GLASS draws the real city. It was the Room Stage's window view until 2026-12-08, and moved under glass/ then.

⚠ **Only when the page paints the room (2026-12-18).** The faces are ImageBitmaps on an object that holds the room, which can't be posted, so the street worker (`footWorkerInside`) drops `pano` from its view for good and draws the real city through the glass. The outlook kept painting about twenty faces a second that nothing showed. In Residence 24 that was a third copy of the city: 460 to 860 MB of heap, about 700 MB of textures and buffers and 2,800 canvases. Stopping it took the renderer process from 4.0-4.7 GB to 3.2-3.4 GB and the GPU process from about 4.5 GB to 2.5 GB, and the worker's paint went from 9.5 to 8.3 ms at 60 fps (`scripts/perf/mem-probe.mjs`). `owPanoWanted` is `!footWorkerWanted`: the outlook starts when the worker fails or doesn't take the room, and stops when it does.

**Trying a room.** The Room Lab on the Modelshop (`/room-lab.html?zone=…`) walks any room in `content/` in GLASS with no server, and `__interiors({ zone })` on the Modelshop's front page draws a building's rooms as a still. `npm run oneworld:coverage` counts the rooms GLASS takes, and `scripts/client/interiors-smoke.mjs` holds the sums and the wiring.

### A room bigger than its building

From the street a room near you is drawn as a flat box in its building, until a door or window shows the real one. Some rooms are bigger than the tile their building stands on (Buzzard Field's hangar is 26 by 24 m in an 18 m tile), so the box stood out in the yard as a plain block and came and went as you walked. `sticksOut` in glass/interiors-near.js marks a room that pokes more than a metre out of its building's footprint, and from outside it's drawn only through its doors and windows (`shut`). In a sample of 30 buildings, 19 of 81 rooms stuck out.

### Aboard a ship

A ship's lower deck cuts the sea out of the ground pass (`shipHoldWash`), and that replaces every other hole in the ground. It applies only when you're aboard. Once the Echelon's rooms had been sent, it also filled in the hole under every room ashore, so grey pavement showed through the clone lab's floor.

### The floor's pull, and the lines it drew on the walls

The room you're in is drawn nearer the eye than it is, so its floor beats the street's ground pass. Until 2026-12-30 that
was `polygonOffset(-2, -16)` on the whole room. The -2 pulls each face by its own slope, and a face seen edge on has a
huge one, so the end of a wall section came through whatever stood in front of it: hairlines up the wall beside doors
and windows, goods showing through a shelf's end panel, and skirtings and cornices thinned by the floor and ceiling.

- **Only the floor takes the slope half now.** It's constant in depth across a flat floor, so `floorPullOf`
  (gl/interiors.js) works it out from the camera, and the vertex shader gives it to faces that point up within 6 cm of
  the floor. Everything still takes the 16 units.
- **A mark on the floor has to say it faces up** (`n: [0, 1, 0]`), or the floor covers it. Stains and floor marks do.
- **The pull had been hiding comic lines.** Boards side by side each have a line round their far edge, which is drawn a
  pixel or two along and so over the next board. A bar's boarded front seen at a slant went solid ink. In a room a line
  now takes the depth of where it lands (`landed` in gl/ink.js, `uInkEye.w` 2), up to half a metre back. The bright
  outline on what F works on doesn't.
- `INTERIOR_LIGHT.floorPull` 0 puts back the old way for both, to compare. `interiors-smoke` holds the floor's pull to
  what `polygonOffset` gave it.

### A room under the street

A basement is drawn with no city round it (the view's `underStreet`, set when your eye's below 0 in a room with a
ceiling). Three things went wrong there until 2026-12-25, in every basement in the game:

- **`eyeFloor` in windshield.js held the eye 0.04 tiles over the ground**, so a basement was drawn from the room
  upstairs. In a room the eye is now wherever the walk put it.
- **The ground pass works out where each ray meets the ground from an eye over it.** From under it, it drew the ground
  behind you across the room at eye height. And the pavement lay over your ceiling.
- **The room upstairs has a slab 20 cm thick under its boards**, which hangs down through a basement's ceiling. A
  room over you with no stair through its floor is left out (`overYou`).

A ship's lower deck isn't `underStreet`: it has the sea outside.

## Big screen and seat layout

`body.bigscreen` is the rung above each seat's ⛶ button: the whole window, with no header, sidebar, log, command box or seat readouts.

`bigscreen:smoke` ([scripts/client/bigscreen-smoke.mjs](../../scripts/client/bigscreen-smoke.mjs)) guards it. Each failure it catches is silent:

- A seat with no stripping rule just looks like the mode isn't working.
- A seat that doesn't call `exitBigScreen()` on its close path strands the player: the mode owns the page, so leaving the cab in big screen leaves a room with no sidebar, log or command box, and the key that exits is only bound while the mode is on.
- The seat list is derived from callers of `windshieldHTML(`, so a new seat fails the gate until handled. `OWNER` records where each seat's chrome lives (helm-view paints, helm-mode owns the buttons and close); each entry is a reason.
- The seat scan reads raw source. The comment blanker wipes template literals including their interpolations, and three of four seats build `${windshieldHTML(id, label)}` inside a template.
- It can't check whether CSS rules win. To verify layout, serve `client/` as the web root (modules resolve `/shared/…` absolutely), open each seat into `#area-content` with no server or login, and list every visible element that is neither inside a `.ws-wrap` nor an ancestor of one. The list should be empty (the cab keeps one: the clipped screen-reader record).

### Two axes

- A 3-D view always folds the log (`seat-hidepanel`); there's no split and no ⊟ button, and the quick-say box on <kbd>`</kbd> shows a small copy of the log. ⛶ folds the command box too. `body.nosidebar` removes the 240px sidebar. They compose: a free-look pane goes 1007 → 1039 px wide at ⛶ and 1039 → 1280 px with the sidebar off.
- `nosidebar` is cleared when the seat closes, like big screen. The base UI has no sidebar switch, so a player left with it on would have no way back.
- Free look has ⛶ too. `#area-pane` is capped at `min(65%, --pane-cap)`, and a seat lifts that cap.

### Gate rule for close paths

A rung (`X-fullscreen`, `X-hidepanel`) that a file turns on must be turned off by some close path in that file. The page-level classes (big screen, sidebar) must be cleared by every close. Asking each exported `close*` to clear every rung its file toggles is wrong for files with two seats: cockpit.js holds both the flight sim and the charter cabin.

## Free camera standing mode

`freecam.js` has a `stand` mode: feet down, an eye height passed in, and a leash. The mouse, rim push, lens, speed ladder, idle fade and key routing are unchanged.

- Standing, forward drops the pitch term: you look up and still walk level.
- All motion goes through one `place` function that overwrites z, so R/F and the vertical mouse buttons do nothing when standing, and new controls inherit that.
- The orbit is refused at the button as well as in `orbit()`; otherwise a middle-button drag would feed deltas to a refused orbit and the mouse would stop looking.
- The leash anchor follows a rebase.
- `scripts/shapes/freecam.mjs` gates this, with a flying camera as the control.

### `freeCam.setStand`

A button can toggle standing without reopening. `open({stand: true})` resets yaw, pitch, lens and speed, which loses the frame the player wanted to keep; `setStand` keeps them (measured: yaw 181 and pitch 0.228 survive, z drops 1.4 → 0.12, `STAND_EYE`).

- Set constraints before position. `place` reads `eye` and `leash`, so the other order spends a frame at the wrong height.
- The anchor is where you're standing now, not where the camera started.
- The leash is 0 for a person on foot. A vantage uses `STAND_LEASH` because it's a fixed place.
- `freeCam.standing` (feet down now) is not `st.stand` (opened as a vantage, which decides the label, recentre, detail tune and per-frame eye height). Don't read one for the other.
- A vantage gets no FPS button; it's a mounted instrument.
- The hint text follows the current mode, so a standing camera doesn't advertise orbit, roll or vertical controls.

## Jumping on foot (`foot-jump.js`)

Space jumps, on the street and in a room walked in GLASS. `foot-jump.js` is the rise and fall in metres and knows nothing of the view; `footStand` in `freelook-view.js` gives it the floor and the head room and puts your feet where it says. `scripts/client/foot-jump.mjs` gates both, in the real view with no GL.

| | Height | Along the ground |
|---|---|---|
| Standing | 0.52 m, 0.58 s | wherever you were going |
| Off a run (Shift) | 0.62 m, 0.63 s | 1.14 times the run, about 2.7 m |
| Indoors | 0.4 m | your walk |

- **The key is answered on the next frame.** There's no wind-up; the bend of the knees is at the landing. A press up to 0.14 s before you land is kept for the next jump, and the first frame after a press always takes it, however slow that frame was.
- **You keep the speed you left with.** `freeCam.setAir` holds it, and the keys bend it only up to your own pace. It still goes through the walk block, so a wall, a rail and a shut door hold you in the air as they do on the ground.
- **Low things can be cleared and stood on.** `solidAt` lets you over building mass up to your feet plus `JUMP.tuck` (0.35 m), and `massFloorAt` makes the same mass a floor (`foot.perch`). `JUMP.perch` (1.35 m off the street) is the cap; without it every planter is a step up to a roof. Walk off something you've jumped onto and you fall.
- **The body's phase is how far through the jump you are, never the clock.** `leap` and `leapRun` (`actor-jump.js`) run 0 to `LEAP_LAND` in the air, whatever you jumped from, and the rest is the landing.
- **A clip in the air says `hang` on its face.** Everybody is stood on their lowest sole, so tucked knees would pull the hips down to the feet. `hang` 1 keeps the hips where they'd be standing (`gl/room-people.js`), and it's back to 0 by the landing.
- **The dip on landing is the eye's, not the feet's.** `feetZ` adds `foot.dip` back, or your shoes go through the pavement. Reduced motion has no dip.
- Anything that takes the camera ends a jump (`jumpHeld`): a seat, a conversation, a scene, a ladder, a fight's hold. A new held camera goes in `SEAT_HELD` or there.

**Other players see it.** The people near you hear where you are once a second on the street, and only when you stop in a room, so a jump is a message of its own.

- **It's told once, as you land** (`jumpTell`, `foot_jump`): where you left the ground, which leg led, and how high your feet were at each end. A jump cut short or taken through a doorway isn't told. The server route emits `foot.jump`; `plugins/freelook` passes one on the street to every walker within 10 tiles, by token, and `plugins/roomstage` passes one in a room to the others in it. Nothing is stored.
- **The watcher works the arc out again** (`hopAt`, `jump-seen.js`) with the sums your own view used, on the same clips. On the street `walkerFeet` (`windshield.js`) raises the figure; in a room `owHopBody` does.
- **It plays where you left the ground, not when it's heard.** Your figure in their view is about a second behind you, so a jump waits until the figure reaches the spot, passes close by it, or has kept it waiting too long. Played on arrival, a jump over a bench went up a tile short of the bench.
- **The figure's record carries the jump** (`hop`), since the street draws several frames from each build and carries people between them in a straight line (`liveActors`, `gl/context.js`): that took a jump past its top and then down through the road. `hopDraw` works it out for each frame, on the close-up figure's `leap` and on the crowd's `hop` (baked from it), since somebody under 100 pixels tall is drawn with the crowd's body. The street starts one about a build and a half ahead (`hopPace`), and a jump the drawing thread hears of too late is played whole from there (`hopCarry`), or a slow machine saw somebody appear at the top of one.
- **`foot_pos` carries `z`** while you're stood on something you jumped onto, or they'd see you inside it. It's also sent every 3 s while you stand still: the server treats a place older than 5 s as somebody who's gone, so anybody who stopped was put back in the middle of the road.

The street's side is gated by `scripts/shapes/actors.mjs` (3b), the rest by `foot-jump.mjs` and the three plugins' `regress.js`. There's no jump on a phone, though a phone sees everybody else's.

## Free camera on a touch screen

`bindFreeCamPointer` hands every `pointerType: 'touch'` pointer to `bindFreeCamTouch` before the mouse rules see it. A touch arrives as button 0, so before this a finger held on the glass lifted the camera, every tap asked for a pointer lock a phone can't grant, and a drag near the edge set off the rim turn.

- One finger looks (1.6× the mouse's degrees per pixel). Two fingers pinch the lens through `zoomBy`. A thumb that lands on the lower left of the glass is a thumbstick centred where it landed; pushed past its ring it runs. `setStick` is spent in `step` through the same `go` as WASD, so standing, the leash and the speed ladder apply.
- ▲ ▼ hold the height, hidden while standing (`onStand`). The ring and buttons live inside the glass, take `--accent`, `--bg` and `--text`, and show on a coarse pointer, on `data-density="compact"`, or once a finger has touched the glass.
- A seat passes `{ toggleKey: 'o', canToggle }` to get a ◎ CAM button that presses its own O key, so the rules about when the camera may come out stay in the seat. Free look passes none; its ✕ closes the view.
- `sync()` runs at bind time as well as on toggle, because free look opens the camera before it binds the pointer.
- Chase cameras that orbit on the middle button or zoom on the wheel use `bindTouchGestures` (`panels/touch-gestures.js`): one finger drags, two pinch. The cockpit's external view, the boat seat and the wheelhouse chase use it for both; the cab's chase view uses it for the pinch only, since one finger already orbits there.
- Gate: the touch block in `scripts/shapes/freecam.mjs`.

## Looking down: the ground behind the eye (`groundBehind`)

The road, the pavement, the street kit, the lamps, the signals and the buildings are dropped tile by tile once they pass behind the eye. That test uses `f`, the level distance ahead, which knows nothing about pitch. A camera tipped down sees ground behind its own feet, so from a tile behind the eye back the street was cut off in the middle of the picture and bare ground showed (the Cherry Pit, 2026-12-27). At 1.4 tiles up and 77° down it lost 3% of the ground tiles on screen, and up to 39% from higher.

`groundBehind(cam)` in `windshield.js` is how far behind the eye the bottom row of the picture still reaches the ground. A level camera gets 0. **Any new near test on something that lies on the ground has to allow it.** `scripts/shapes/freecam.mjs` checks every ground point on screen against it.

The tilt comes from three places: the chase view aimed at its craft (`chaseAim`, up to 83°), a head tilt in a seat (`lookPitch`) and the free camera. The people, the birds and the festoon lights still use the level test.

## The draw limit goes by the eye (`farLine`)

A pass over the map window measures `f`, how far ahead a tile is, from the window's middle. A free camera, and anybody on foot, gets up to 18 tiles from there before the window follows (`RECENTER_R`). The street on foot is drawn to 14 tiles, so from about nine tiles out, facing away from the middle, the street kit, the lamps, the signals, the people and the building signs all counted as too far. The road and the pavement went from under your feet and blank ground showed (the Cherry Pit, 2026-12-27).

`farLine(v, cam, far, winR)` is the limit moved so it can be compared with `f`. It stops at the window's edge, and a chase camera's doesn't move. **Compare `f` with `FAR_F`, never `FAR`**, or add `F_OFF` to `f` first.

A test that starts by teleporting to the spot can't see this fault, because a teleport puts the window's middle under you. Walk there, or ask for the window 17 tiles away. The birds and the dogs are still gathered round the window's middle.

Gate: "the draw limit goes by the eye" in `scripts/shapes/freecam.mjs`.

**The two halves of a road ask one function.** The window's own road and the floor shader's far road past it each worked out how far the near one reaches, and from a high seat they disagreed: the highway was missing from about 34 tiles ahead to 62. `groundReach(v, cam, winR)` answers for both now, and the shader takes it as `uRoadNear`.

## A walker's plants stay put (`scatterThin`, 2026-12-29)

Under load the frame governor leaves out up to 55% of the tiles that carry plants, rocks and trees (`govThin`). The same tiles go every frame only while it holds still. The street on foot opens at full, so at 25 fps 92 of the 165 plants round the Coyote's Rest went in the first two seconds, in four jumps, and came back a few at a time whenever you looked somewhere cheap. `FOOT_TUNE.scatterThin` is 0, so on foot none go. It costs about 0.5 ms of a build in the scrub and 2 in the thickest wood (headless).

A plant's card was also cut at 2 m of depth, which is right for a cab's bonnet. A walker (`cam.nearMax`) sees it whole to a metre off, and it fades to nothing by half a metre (`walkerFade`). It goes by range, so turning doesn't change it.

Gate: `scripts/shapes/foot-plants.mjs`.

## The trim's ring goes by the eye (`RENDER_TUNE.lodEye`, 2026-12-29)

On GLASS Lite a building further than `liteLod` (8 tiles) from the ring's centre drops its small faces: window frames, sills, railings, and on some buildings the arches and doors. The centre was the window's, so a walker 9 to 18 tiles from it saw the trim go from the building beside them (The Carriage House, 15 tiles off, lost its arches, doors and lamps).

With `lodEye` 3, a free camera's ring is centred on the eye's tile and moves once the eye is more than 3 tiles from it (gl/world.js `ringCentre`). A building within 4 tiles always has its trim. The new detail is packed a little each frame (`massStep`), the old one still drawn until then. 0 is the window's centre for everybody.

- **A cockpit keeps the window's centre.** A new window comes every 3 seconds there, and at speed the ring would move more often than that.
- **The far ring (`farLod`, 26 tiles) stays on the window's centre.** It never comes nearer the eye than 8 tiles.
- **`fine: 1` on a registry row** (glass/model-registry.js) keeps a building's small faces at any range. The Thornwarren has it because its small faces are skulls, chains and bones: without it they go from the gate towers at six tiles. It costs about 0.2 ms of GPU time in the town.
- ⚠ **A `__benchRoute` on foot can't show this fault**, because it moves the window every tile. Hold the window still with `viewAdd`.
- `footwork` counts each move: on a clean checkout the switch raises the Halcyon ride's `floatsMedian` from 160,531 to 187,951 and `floatsP95` from 503,233 to 558,787. That case crosses the city at 6 tiles a second, so the ring moves every 30 frames; the walk case is too short for a move and doesn't change. The ride's first move also writes 16 million floats in one frame, which a real card doesn't do: the gate's fake GL has 16 texture layers, so one new surface packs the whole city again. On an RTX 2070 Super the same ride's moves took 1 to 5 ms on their own frame and 1 to 3 ms on each of the next few.

## Standing camera (`freecam.js` `stand` mode)

`freecam.js` has a `stand` mode: the feet are on something, the eye height is passed in, and there's a leash. The mouse, rim push, lens, speed ladder, idle fade and key routing are unchanged; only three things about where the eye may be are different.

- Forward drops the pitch term. Flying, W follows the lens and looking up takes off; standing, you can look at the sky and still walk forward. That's all "FPS controls" means here.
- Up and down do nothing because every control moves through one `place` function, which overwrites z. R/F and the two mouse buttons cost a clamp, and any control added later gets the same rule.
- Trap: the orbit is refused at the button as well as in `orbit()`. The pointer binder reads `cam.orbiting` to decide whether a drag aims or swings, so a middle button that set it would send every delta to an orbit that refuses, and the mouse would stop looking while the button was held.
- Trap: the leash anchor moves with a rebase, or a re-centre drags the shot to the edge of a tether that's now somewhere else.

Gate: the standing block in `scripts/shapes/freecam.mjs`, with a flying camera doing the opposite as its control.

## Vantages (`plugins/freelook`, `flags.telescope`)

A vantage is the standing camera fixed in place. Furniture with `flags.telescope` is somewhere you stand: the `telescope` verb sends the same `freelook_open` the staff camera sends, plus a `stand` block. It lives in `plugins/freelook` because there's one camera-over-a-tile message on the wire: one viewer set, one 15 s sky push, one `freelook close`. A second plugin sending that message would be a second owner of a pane whose close reached only one of them.

- It isn't behind the staff gate. `freelook` is staff-only because it shows ground you haven't walked to; a telescope is a fitting in a room you're already in.
- A vantage names a mount instead of an eye height when it stands on something whose shape the server doesn't know. The Echelon's sun deck height comes from her model and its position from the swell, so `mount: 'yacht_scope'` is answered by `yachtScopeMount()`, the same function that places the drawn instrument. It's asked every frame so the shot rides the swell.
- Trap: use the same clock. `paintWindshield` and the rAF timestamp both run on `performance.now()`; a mount sampled from `Date.now()` puts the camera where the deck was at some other instant.
- `self` is cleared on the centre cell (`yachtHelmWindow`'s own line). That flag stops a cab being drawn inside its own building, which is wrong for a camera standing on something.
- `STAND_TUNE` raises `lodNear`, `decoFar`, `glowFar` and `shadowFar` for a vantage, because every LOD number is set for a moving camera and this seat can't move. It goes through the per-seat `tune` seam; `RENDER_TUNE` holds the player's own sliders and would follow them into the next cab.
- `texRes` is left out of `STAND_TUNE` even though it's tunable: at 2 every surface wants a 2048x4096 atlas page against WebGL2's guaranteed 2048 square, and `buildAtlas` answers a page it can't fit by dropping the whole city to flat palette colours.
- A telescope (`scope`) is a vantage with an eyepiece: `v.scopeLens` bends the finished frame (`gl/scope-lens.js`, last in `paintWindshieldFrame`) and `v.nearMin` moves the near plane out past the instrument and whoever is at it. `gl/world.js` raises the one `cam.near` every GL layer reads, so nothing has to be hidden piece by piece. `SCOPE_TUNE` keeps full detail out to the draw distance, since what's 25 tiles off is what you're looking at.
- Trap: the overlay (the star chart) goes through the same glass, or its lines miss the stars. Anything new drawn over the view at a telescope has to as well; the moon doesn't, because the sky draws it.
- Trap: with the street worker painting, the page's own canvas is an idle 300 by 150. Size an overlay from the glass, never from that canvas.
- Gate: "at the eyepiece" in `scripts/client/freelook-smoke.mjs`, and the eyepiece block in `scripts/shapes/freecam.mjs`. Neither has a GPU, so look through one at night as well: the lit moon only runs with a GL sky.
- `detailNear` isn't in `VIEW_TUNABLE`, so it can't be raised this way, which is correct: its gate records 3 → 6 taking a dense night block from 21.0 ms to 24.3.

## Echelon superstructure (`YACHT_TIERS`)

Her deckhouse ran 0.085 to 0.163: three tiers totalling 0.078 of local height on a 2.08-long hull, a 27:1 superstructure where a 60 m four-deck yacht is nearer 5:1, while her interior holds a bridge, foyer, suite, broadcast studio, stern deck, helipad, landing and sun deck. `YACHT_TIERS` is the table now (a deck is 0.046 of local z, derived) and she tops out at 0.222, about 5.5:1.

- `YACHT_DECKZ` doesn't move. It's the helipad floor, and `yachtPadZ` and cockpit.js's deck-landing capture read it, so she grows upward from the pad and helicopters land where they always did.
- Each deck plate overhangs the house it carries. The old shape stepped back in plan and stacked roof straight onto floor, so the flanks merged into one dark wedge; an overhang gives a bright top, a dark fascia and a shadow at every level from any angle.
- `n·h` is constant over a plane, so a specular lobe on a flat face lights the whole face. With the sun high and the eye above her, every horizontal surface went to (175,182,192) at once: invisible at a fly-past, and the whole picture from a camera standing on her. `matte` keeps a tenth of it; flanks, transom, glass and domes are unchanged.
- Nothing on a deck may overlap anything else horizontally. The renderer sorts far to near and fills, so a sunken pool is painted over by the plate it's sunk into (the first jacuzzi was invisible from every angle). The spa and companionway are raised instead, the spa's surround four quads round a hole.
- `drawYacht`'s canvas near plane was 0.12 tiles, nearly a fifth of her beam, which hid the terrace under a vantage. It's 0.065 now; the floor is `cam.proj`'s own `Math.max(0.06, …)`. This is a canvas number only: the collecting pass returns before it, so GLASS 2 draws the deck correctly whatever it is and `yacht.mjs`'s camera-independence check is unaffected.
- The sun deck is drawn at every distance, since that gate forbids geometry that depends on the camera. Only the stroke work (planking, grab rail, close-spaced stanchions) is near-only; it's a fitting and is re-collected every frame anyway.

## GLASS 2 as the default renderer (`RENDER_TUNE.gl`)

GLASS 2 has been the default since 2026-09-09. `RENDER_TUNE.gl = 0` (the **GLASS 2 (WebGL)** slider, or `__wsTune.gl = 0`) puts the city back on the CPU. The evidence for the switch: the camera agrees with `cam.proj` to 5.7e-14 px across five device-pixel ratios (`gl:parity`, 3,931 projections); the mesh agrees with the shape every building collides as at all four facings (`gl:mesh`, 10,853 faces); a real Coldwater frame measured 18.3 ms average, 31 ms worst; and the ground-to-air crossfade, the Curtain and the signage all use the depth buffer instead of a probe.

It fails safe: no WebGL2, a lost context, a shader that won't compile, a texture page the device can't hold, a pass that returns nothing, and a pass that throws all hand the world back to 2-D and set the flag to 0. Coming back to a backgrounded tab tries GL again, twice at most (see [Phones](#phones-2026-09-28)). Every number comes from one machine with a discrete NVIDIA card, so falling back correctly says nothing about speed on an integrated GPU.

### How the pass is wired

With `gl = 1` the city's mass is drawn in WebGL2 and the model arms run with `MASS_OFF`, so lights, signs, adornments, the ground pass and the HUD paint on top as before. `MASS_OFF` isn't new: distance LOD has always used it to draw a far building's neon without its walls.

- At 0 there's no code path: no canvas, no context request, and `framecost` is unchanged to the call.
- windshield.js imports none of the GL code, because the cold open loads that file and must never touch a GPU, and the smoke suite loads it against a DOM stub with no WebGL. The pass is installed from outside (`installGL()` in cockpit.js, imported by main.js at boot). A throw inside it sets the flag to 0 and finishes the frame in 2-D.
- The GL canvas never joins the document. A canvas under the 2-D one is covered by the opaque sky and ground, and on top it would cover every light, so `drawWorldObjects` blits it where the mass used to be queued, using the current transform so bank and shudder come free.
- `MASS_OFF` set globally deleted every building type with no model of its own (`luxtower`), which has no GPU mesh to replace it.
- It's also a per-seat key (`VIEW_TUNABLE`), so a view can opt in with `tune: { gl: 1 }`.

Measured end to end: 5.7 → 2.4 ms on a truck's 33-tile window and 21.8 → 13.6 ms on an aircraft's 73-tile one, with one buffer rebuild over 48 steady frames. The speed depends on the buffer being built once. Three mistakes each rebuilt it every frame while drawing a correct picture: an order-sensitive key, a mesh built at the camera-relative position instead of the map-window tile, and a tile set taken from whatever survived the 2-D culls. Only `glLastFrame().builds` distinguishes them. A rebuild also has to be cheap, since the window recentres as you drive and the resolution dial resizes the canvas: it took 11.1 ms at an aircraft's window until vertex data was written into a `Float32Array` directly and each tile was passed as its shared face list plus an offset instead of a copy. It's 0 ms now.

### Adornment surfaces in the mesh

Every panel, band, louvre, sill, coping, jamb and soffit goes through `emitFlat`, which records into `MESH_SINK` and obeys `FLAT_OFF`. Trap: `FLAT_OFF` suppresses exactly what the mesh took. Gradient and stroke-only quads aren't in the mesh, and a blunter flag would delete them instead of moving them. Light (neon, glow, bloom, painted signage) stays on the 2-D canvas, which is why the arms still run.

- The mesh captures at `ADORN_NEAR`. That tier only exists because the 2-D renderer can't afford it at range; a depth-buffered mesh can, so recessed doorways, sills and mullions are always there: 1,191 → 2,133 faces at the same 0.13 ms, frame 5.1 → 2.0 ms.
- The capture offset follows the entrance. The arm runs displaced so its front faces the stub camera (sixty arms test `frontVis`), and the displacement was a fixed step along y: right for north-facing buildings, wrong for the other three, so a shop lost its whole near tier on three facings of four. The shape capture only runs at [0,1], so nothing reported it. `gl:mesh` now captures all four facings and requires identical face counts.

## See-through fixes: putting 2-D surfaces on the depth buffer

A painter's queue hides things by painting over them. With the mass on the GPU, it's composited before the 2-D pass, so nothing can paint over a 2-D adornment any more and every surface that relied on that draws through the city. `decoHidden` can't substitute: it answers whether a whole surface is covered, and a sign half behind a tower is the common case and the one it deliberately draws. The fix each time is to put the surface on the depth buffer, depth-tested and writing no depth of its own:

1. Lights (`gl/sprites.js`).
2. The Curtain (`gl/curtain.js`). It's a wall taller than the city whose gradient, scan bands, rain and crown are functions of position along and down it, so the port is exact.
3. Marquees (`gl/decals.js`): textured quads batched by texture, with the artwork still painted by the same 2-D code into a baked canvas, so there's one definition of what a sign looks like.

- Trap: a wall-mounted sign must stand proud of its wall. `marqueeBand` mounted at `half * 0.94`, six per cent inside the facade; the 2-D renderer survived by sorting it forward, but the depth test lets the wall win every pixel. Same reason `FACE_EPS` exists.
- Trap: a surface queued through `emitFace` is collected at flush, after the GL composite has run. The Curtain filled its sink inside the queued closure, never reached the GPU, and drew and reported nothing.

## The far dissolve, over the ground (`RENDER_TUNE.glHazeSplit`)

Buildings fade out over the last `HAZE_BAND` tiles of the draw distance. The mass is drawn first and writes depth, and the floor, the sea and the roads are drawn after it and test against that depth. So a block at 20% opacity in the band still hid the ground behind it, and the other 80% showed the bare canvas under the GL buffer: a dark green cut-out of every building at the edge of the draw distance, most visible from the air.

- The band is split off now. `draw` discards it (`uFadePass` 1), and `drawFade` draws only the band after the ground: a depth-only pass, then a blended colour pass, so only the nearest face of a fading block lays over the ground and its back walls don't show through.
- `drawFade` reuses the frame's env cube, sun map and SSAO texture rather than running those passes again. All three bind framebuffers of their own, which would unbind the target the floor and roads were just drawn into.
- The mirror doesn't split (nothing is drawn after it), and nor does a frame with no haze band.
- `glHazeSplit: 0` is the old single pass. `glLastFrame().hazeFade` is 0 when the second pass didn't run.
- The fade pass draws only the tiles whose box can reach the band (`fadeRuns` in gl/context.js, 2026-10-17). `clip.w` is linear in position, so its range over a tile's box is exact from the corners, and a tile outside the band drew nothing but discarded fragments. It had been the most expensive GPU pass: 1.3–2.8 ms on an aircraft over Marrow at 640×360 (`__glPassMs`), about 0 after, with the picture unchanged inside run-to-run noise.

## The night sky

`RENDER_TUNE.nightSky` (gl/night-sky.js, 2026-12-22). After dark the sky, the cloud deck, the fog, the far ground and the far sea all take their colour from one model of the night over a lit city. Sources are in the [bibliography](bibliography.md#the-night-sky).

- **What it models.** The overcast is lit from below by the city under it. Over the middle of town it's a warm grey, brightest overhead (about 45 of 255). Over dark country or open sea it's near black (about 5). Clear air glows a little over the city and shows the natural sky above that. The far horizon is the air along the line of sight, so looking out to sea it's dark, and looking across town it's brighter.
- **Where the light comes from.** The lit tiles `cityGlowPts` already gathers are clumped into at most 24 sources (`glowSources`). A clump past the cap is folded into its nearest kept one, never dropped: dropping them lost two thirds of the light. How much light reaches a point on the deck is how much of the ground under it is lit, spread over the deck's own height (`litFrac`). `F0` sets how lit a town has to be to light the deck fully; it's fitted to Coldwater at 01:00.
- **One function in two languages.** `NIGHT_SKY_GLSL` is drawn by the GPU sky, the cloud volume's base and the reflection cube. `skyAtLin`/`horizonAt` is the same sum in JS, and it gives the fog, `SKY_BAND`, the floor's haze and the far sea their colour. So the ground meets the sky at the sky's own value, and that's what removed the grey-over-black line at the horizon. Change one and change the other: `scripts/gl/night-sky-smoke.mjs` fails if the sky just above the horizon is more than a couple of codes off `horizonAt`.
- **The sky pass reads a table.** Summed per pixel, the night took the sky pass from 0.07 ms to about 1 ms at 1280×720 (`__glPassMs`, cab seat on Marrow, overcast, 01:00). gl/sky.js now fills a 96×48 table each frame (`NIGHT_LUT_FRAG`: azimuth round, the root of the sine of elevation up) and the pass reads it (`nsSkyLut`), for 0.09–0.16 ms. The cloud base reads the sum once per ray at its own quarter resolution, and the reflection cube reads it per texel only when it redraws.
- ⚠ **A cloud is never a black shape** (2026-12-24). City light was all a night cloud had, so one over dark country, or in front of a dusk sky or the aurora, came out darker than everything behind it. `cloudSkyLight` adds the light of the sky over it: the dome, a floor for the stars and airglow, the moon and the aurora. The cloud volume (`uSkyLit`), the card deck's tints and the far bank (`uFill`) all take it. Under a solid overcast it fades out, so a deck over dark country is still near black from below. The bank's share goes in through the inverse of its tone curve, which otherwise takes about two thirds of anything that dark. `cloud-bank-smoke` fails if a cloud's shaded side is well under the sky behind it.
- **Fades in.** It comes in between `sky.night` 0.55 and 0.9, after the lamps. Above the cloud base the deck is the volume's alone (`ovc` 0). `nightSky: 0` is the night as it was before.
- **The far sea.** The floor's sheen takes the full Fresnel term at night (`uSheenK`). Water reflects 0.58 of the sky at 85° from straight down and 0.80 at 88°, so the far sea goes to the horizon's value and doesn't stop dark under it.
- **The aurora is read by direction** (2026-12-29). `drawAurora` paints the whole sky, once round and up to the zenith, on a 1200×300 canvas, and the sky shader samples it by where each pixel looks (`uAur`). It was a picture the size of a level frame, so a banked craft saw its square edge across the sky (32° on a hover bike).
- ⚠ **Whatever fills the sky has to reach the corners of a banked frame.** A banked frame is drawn bigger by `_frameOverscan` and turned. A layer drawn by direction is right already; one with a camera of its own takes the overscan and is pasted with `glBlitOver`, as the cloud volume now is (`glCloudVolPass`, `overscan`). Look at a new one at 32° and at 90°.
- **`__nightSky()`** in the console gives this frame's numbers: the fade, the overcast, the deck's height in tiles, the haze, the sources and the light they carry, the zenith, and the horizon at four headings.
- **Measured** on the Modelshop street at 917,909, eye 3 tiles up, heading 200, 01:00. Each pair is the sky just above the horizon over the far sea just below it.

  | Weather | Before | After |
  |---|---|---|
  | Overcast | 29 over 8 | 17 over 14 to 19 |
  | Clear | 33 over 5 | blue 12,14,25 over 10 to 21 |
  | Fog | | 18 over 18 |

  The thin bright line left above the waterfront is the promenade's own neon glow. It's there with `nightSky: 0` too.

## Projection matrix units

`makeCam` works in CSS pixels; the GL canvas is a backing store in device pixels. `projMatrix`'s x row (`2·FL / cam.W`) happened to use camera terms only, but the y row (`2·depth / H`, `1 − 2·horizonY / H`) took the canvas height, scaling the vertical axis by 1/dpr and displacing the horizon. On a 459×467 pane at dpr 1.2 every building rose 38 px, base and roof by different amounts, so the city was lifted and squashed. The matrix is built in the camera's units now.

Trap: the error is exactly zero at dpr 1, which is every headless test canvas and every Modelshop scene; nine reproduction attempts came back clean. `gl:parity` now sweeps five ratios through a device-pixel viewport.

## Which tiles belong to which renderer

GL takes a tile on `massTile(c) && modelFor(c)`. The 2-D pass suppressed its walls on `GL_CELLS && m`, a second expression that didn't agree on tiles `massTile` rejects but `modelFor` answers (a statue, gate, sign, pylons, strip, bay, the yacht, a no-fly tile, a curtain tile). Those had their mass suppressed in 2-D and never uploaded to GL, so walls vanished and lights and signs hung in the air. The 2-D pass now reads membership of the set the collection fills, which can't disagree. No synthetic scene caught it: every test city is plain `bt` tiles with no marks.

`worldBlend` was the same kind of miss. The 2-D pass fades every world object by it and culls below 0.02, which is how the Mode-7 city gives way to the flat airport scene on the deck. GL collected the whole window regardless and drew the city over the airport on every landing: 17.0% of the frame at `worldBlend: 0` and 12.2% mid-crossfade, now 0.00% and 2.78%.

## The skyline past the window (`noteSkyline`)

Everything used to fade out at `VISIBLE_FAR_F` (34 tiles), a corner shop and the Spire alike, because the map window the server sends ends at 36 and nothing past it was known. Now a tower whose drawn height is 14 storeys or more is skyline, and it stays drawn out to its own reach: 34 tiles plus 2.5 per storey, up to 110. The rule is [client/shared/skyline-tall.js](../../client/shared/skyline-tall.js), and both the server and the client import it.

- Height comes from the baked shapes (`BUILDING_SHAPES`), not the floor count. The Solenne is an 8-storey `apartment` whose model rises to about 27 storeys.
- Every seat's payload carries `skyline` (the flight, freelook, cab, boat and helm contexts): the tall towers outside the window and inside their reach, as `[x, y, bt, bn, flr, ent]` (`skylineNear` in plugins/flight/state.js). The cab gets it every eighth tile rather than every push. The windshield keeps every tower it has been sent, by world tile. Every Curtain tile rides the same list as `[x, y, 0, null, null, null, cur]` with `CURTAIN_FAR` (110 tiles) as its reach, and a Curtain tile inside the window is kept to that reach too, so the wall stands on the horizon from anywhere; `scripts/shapes/skyline.mjs` checks it.
- Past the window the tower is the same model: on GLASS 2 a GL cell, on the 2-D path an ordinary item. Its fade is pushed out by giving it a negative haze jitter (`SKYLINE_BASE_FAR - reach`), since the shader dissolves over `FAR - jit`. Inside the window a skyline tower gets the same jitter, so handing over at the window edge swaps one copy for an identical one.
- The governor's shortened `FAR` doesn't apply to a skyline tower on the 2-D path.
- `GL_TAKEN` marks a cell by identity, so each skyline record keeps one cell object for good.
- Gate: `scripts/shapes/skyline.mjs` paints a cockpit 54 tiles south of the Spire on both renderers.
- **A ship rides the same list, live.** The Echelon faded out at 34 tiles at any height, and from 10,000 ft that's open sea in the middle of the view with her 40 pixels long. Her row carries her state in the ninth slot (`shipRows`, `shipState` in plugins/flight/state.js), and her reach grows with the eye's height, from about 37 tiles on the ground to `SHIP_FAR` (260) by about 8,000 ft (`shipReach` in client/shared/skyline-tall.js). She moves, so unlike a tower she's sent inside the window too and never remembered; the list's copy is drawn only when the window holds none. Her distance is measured to where she is, not the tile she left, because a passage carries her many tiles from it. `scripts/shapes/skyline.mjs` checks all of it.

## Model quality board (`npm run models:quality`)

Every model is scored out of four on things the renderer already produces: a roof face, a light at night, more than one wall palette, and any trim. At the start 8 of 173 models had any trim and 5 scored four; later it was 143 and 107. It's a report and not a gate (`--fail-under N` exists for when the pass is done), because a gate would fail as soon as someone added a model and until they finished it.

- The light metric first counted gradients and blurs on the stub ctx, which can't see a glow: `glowPool` blits a `glowSprite` bitmap built once on its own canvas and cached per colour. So buildings lit only by glows and beacons scored dark, and the board reported 109 of 173 dark after nightfall when the real number was 14, mostly ones that should be dark. `shapeAdornCost` now runs with the sprite sink installed and counts what lands in it.
- Drum tiers (2026-09-27): the shaft rule (height over three radii) left every rotunda bare, so a drum that's a real storey takes one head collar, two per building at ten facets (+1.8% mesh). With that and six palette fixes the board reads 312/312 with more than one wall palette and 310/312 with trim. The two without are `NO_KIT` (the pontoon, the lighthouse). The six dark models are dark on purpose: the Terminus wall, a ruin, the thorn wall, Deadwater's standpipe and dam, and Fallow Provisions.

### Trim

Trim is keyed on the arm, not the model record: a `detail` list hangs geometry on surfaces, and the arm decides where those are, so one list serves every record the arm draws. `m.detail` still wins. This required moving the detail layer out of `drawAuthoredModel`, since the 172 hand-written arms have records too.

Most trim is derived. 156 models had none, spread over 139 distinct arms (at most four models per arm), so authoring meant 139 lists each written against one arm's heights, where one misread number floats a coping band over its building. `derivedTrim` reads `shapeForModel`, the same data collision, shadows, occluder hulls and the cold open use, so a band can't float regardless of which arm drew the building. Trim went from 17 to 143 models for +0.36% frame cost.

- It resolves to absolute numbers, because `draw3DBoxAt` clamps a half-width to 0.44 and a clamp needs a resolved value.
- It sorts candidates by height. The first version took `lodOrder().byIndex.slice(0, 2)` assuming it was ranked, but `byIndex` is re-sorted into source order before it's returned (the ranking survives only as each entry's `at`). That picked the first two segments drawn, usually the plinth and ground box, and put a coping band round every building's ankles, so buildings looked like they were rising out of the ground.
- Trap: the guards must run before the list is built. The derived list asks `shapeForModel`, which captures by running the same arm again; building it before the `SHAPE_SINK` test makes a capture re-enter itself. It terminates and draws correctly, so it showed only as 8,435 mesh faces becoming 101,400.
- Author a wall-mounted part at the footprint (`[1,0,0]`), not the box's own half-width: with the 0.44 clamp, a part placed at `1.14` floats off the side.
- A part stands physically off its face (`FACE_EPS`). `lift` only changes painter order, which means nothing to a depth buffer, where a panel in its wall's plane z-fights.
- Where trim draws follows the framerate contract. It's the cheapest canvas work there is but there's a lot of it (four arms measured +3.3% calls, all flat fills, `grad` and `blur` unchanged), so in 2-D it draws at `ADORN_NEAR` only, bounded by how many buildings are near you. In the mesh it isn't gated, because the depth buffer draws it for nothing.

Two GL bugs found along the way: the pass lit the city from a fixed north-west fill (`glLightState` had no sun; it now takes `LIGHT_STATE`, the light the arms shade against this frame), and it magnified wall textures with LINEAR where GLASS smooths only on minify, which turned near facades into a grey wash that looked like a lighting fault.

### Ground objects and occlusion

With the mass on the GPU, the 2-D queue has nothing to sort scatter, trees, lamps or people against, so `groundHidden` probes the occluder field the frame already built.

An earlier note claimed a wood behind one-storey warehouses drew through them and blamed `OCC_SHRINK`. Both parts were wrong, having come from a screenshot. Zeroing the shrink changes nothing (442 probes, 0 hits either way) because at that range the trees stand on ground projecting above the sheds' rooflines. Compared against the building's own silhouette with the clock frozen, the wood contributes nothing: 1,030 badly-differing pixels with the trees, 1,187 without. Treat a difference seen in a screenshot as a hypothesis and measure it with the harnesses.

## Ground shader (`RENDER_TUNE.glFloor`)

On by default; 0 puts the software raster back. `drawMode7Floor` was the last large GLASS 1 piece with no GL path, and without it switching the 2-D renderer off leaves no ground. It was also the biggest fixed cost in the frame: a per-pixel software raster that costs the same over empty desert as over a city, and the reason `PERF_DS` exists.

The texel loop was already a fragment shader in JS: it inverts the projection to a world point, samples a per-tile LUT and layers material on it. `client/game/js/panels/gl/floor.js` is that function on the GPU: one screen-filling triangle, the LUT as two RGBA planes cached on the LUT object's identity, and `gl_FragDepth` written from the recovered forward distance (one triangle has one depth; the ground has many). `__glFloor()` in the Modelshop over sixteen scenes: worst 2.30% of pixels differing, 0.10–0.72% mean colour. `__glFloorCost()` on a cab frame: 32.9 → 1.3 ms in a city, 65.4 → 0.6 over open sea. GLASS 2 with the 2-D floor still under it cost about what GLASS 1 does on three of four scenes, so moving the mass, trim, lights and signage bought almost nothing until the floor moved too.

- The pass ran before `g.view.draw()`, which starts with `gl.clear(COLOR | DEPTH)`, so the floor was drawn and wiped each frame and the visible "floor" was the 2-D backstop wash. All five shader debug modes returning identical pixels exposed it.
- `stripeA` records lane markings into `GROUND_MESH`, but the tile fill under them was a plain `ctx.fill`, and the GL canvas is blitted over the 2-D pass. Once the floor went opaque, roads vanished and markings hung in the grass. `GROUND_FULL` (the GPU owns the whole ground, only when it owns the floor) takes the tile fill at `SURF_EPS` and the kerbs as quads whose half-width is solved for the tile's distance, since a 1.5 px stroke is a screen width and a quad is a world one.
- Four surfaces share the ground plane and are ordered by z lift: floor 0 < `SURF_EPS` < `ROAD_EPS` < `SHADOW_EPS`. `f` is ground distance with no height term, so a higher quad covers a screen row whose floor is further away.
- A shader that fails to compile looks like one that draws badly: the pass catches the throw, sets the flag to 0 and finishes in 2-D. `npm run gl:glsl` ([scripts/shapes/glsl-smoke.mjs](../../scripts/shapes/glsl-smoke.mjs)) checks that every `uXxx` a shader uses is declared in it and every name the JS asks the linker for exists. A missing uniform location is `null`, `gl.uniform1f(null, x)` is a legal no-op, and the shader reads zero for ever.

### No software floor

The Mode-7 software raster is gone (2026-11-23). `drawMode7Floor` only builds `FLOOR_STATE` for gl/floor.js; a frame whose GL pass fails has sky and HUD and no ground, and the next frame tries GL again.

## Clip plane fitting (`RENDER_TUNE.nearFit`)

The **Fit near plane to seat** slider; 0 is the fixed 0.06 tiles GLASS 2 shipped with. Symptom: grass showing under the road with the camera flat on it; raising the eye isn't an option for that seat. The nearest ground a frame shows is `EH · depth / (H − horizonY)`: about four tiles for an aeroplane at eye 0.24, but 0.049 for a camera at the 0.05 floor `makeCam` enforces. That's inside 0.06, so the bottom tenth of the frame is ground no geometry reaches (no road quad, kerb or lane marking) and only the floor draws there, showing terrain. `nearFor` in gl/camera.js solves the plane from the camera.

- It only moves the plane closer. `NEAR` is the ceiling, so the cockpit (wants 0.228), the cab (0.139) and every chase seat get exactly 0.06 and keep their depth precision; this is asserted per seat with `Object.is`, because the claim is bit-identical matrices. Only the street seat (0.0455) and a free camera on the deck (0.0379) change, costing 1.3–1.6× coarser depth. The ground layer's z-fight defence is `polygonOffset` in depth-buffer units, so it's unaffected.
- GLASS 2 only. In the 2-D painter 0.06 is a clamp inside `proj`, written as a literal at twenty call sites that test `p.f <= 0.06` for "behind the eye", so changing it there is a much bigger job; `RENDER_TUNE.gl = 0` still shows the band.
- Mass, ground, floor, sprites and strokes share one depth buffer, and two passes built from different near planes disagree by a hair that looks like z-fighting. Three places had their own copy: `gl/floor.js` had a literal `const near = 0.06, far = 400.0` (the second copy the warning on `NEAR`/`FAR` in camera.js is about), and `sprites.js` and `strokes.js` computed their `uAB` z row as module constants, a half-tile depth error once a seat fits its own plane. All three use `zRow(cam.near)`; `cam.near` is set once per frame in world.js because every pass gets the same `cam`. The floor is the one place it can go missing, since it's driven entirely by FLOOR_STATE.
- It's solved under pitch, since a tilted camera is the one that looks down steeply enough to matter; the solve matches the shipping matrix to five decimals at 14°.
- A view can bring it in further with `nearMax` (stamped on the camera by `makeCam`, applied after `nearFor` in world.js). On foot, freelook-view.js passes `FOOT_NEAR`, a third of a metre (0.017 tiles): 0.06 is 1.07 m at a walker's scale, which cut away anybody you walked up to and the pavement under your feet. The sweep's own near tests are the billboard's: a mesh person is handed over until their centre is half a body-width behind the eye (`ACTOR_BODY_R` in `drawStreetActors`), and `drawActorFigure` tries the mesh before its 0.12-tile billboard floor. Gate: part 4b of `scripts/shapes/actors.mjs`.

Gate: `npm run gl:nearfit` ([scripts/shapes/nearfit.mjs](../../scripts/shapes/nearfit.mjs), in `shapes:smoke` and the `pretest:regress` chain). It searches the shipping matrix for the ground distance that lands on the last row and compares its clip `w` with the plane. Trap: it can't use `cam.proj`, which clamps `f` at 0.06, so the search would answer 0.06 for every seat. Its mutation control is three named seats that must be clipped with the fixed plane restored, because `NEAR_FIT`'s cushion moves the plane slightly on seats that were already reaching. Trap: a whole-frame hash can't show "nothing changed"; two renders of the same cab frame differ because clouds drift, birds fly and lights fade. The arithmetic is the proof.

## Option allowlist (`npm run gl:opts`)

`installGL()` passes the world pass an object literal that's an allowlist, not a spread. An option added at the windshield end but not there is dropped one step short of the shader, and it looks like a feature that does nothing: the tune key exists, the slider moves, the uniform is declared, and the bench reports 0.0% at every strength. Contact occlusion shipped that way for an afternoon, and the baked per-vertex AO term right after it, despite being wired, gated, measured and swept. [scripts/shapes/glopts.mjs](../../scripts/shapes/glopts.mjs) brace-matches that literal and requires every `opts.X` world.js reads to be a key it passes. An exception must give a reason, not just a name. It blanks comments first with the shared scanner ([scripts/lib/blank-scanner.mjs](../../scripts/lib/blank-scanner.mjs), also used by `imports:smoke`), because the file is mostly prose and a raw regex picked up 'afternoon' and 'produces' as option names.

## Vertex streaming ([gl/stream.js](../../client/game/js/panels/gl/stream.js))

Eight layers (mass solids, ground, strokes, sprites, decals, billboards, clouds, the Curtain) fill a growing `Float32Array` and upload it once a frame. All eight used `gl.bufferData(gl.ARRAY_BUFFER, data.subarray(0, n * STRIDE), gl.DYNAMIC_DRAW)` followed by their full `enableVertexAttribArray` + `vertexAttribPointer` block. None of the three problems with that shows in a picture:

- `subarray` creates a typed-array view per layer per frame, at the point where a GC pause is most visible. WebGL2's `bufferSubData` takes a source offset and length, so no view is needed.
- A `bufferData` with a size is a reallocation, and the vertex count changes every frame, so the driver was asked for new storage nearly every time. Capacity is now a high-water mark grown by doubling, so a layer settles within a few frames and stops asking.
- Attribute pointers are recorded in the VAO against the buffer bound at the time, and `bufferData` replaces a buffer's contents without changing its name, so re-binding after every upload is unnecessary.

Measured in the Modelshop with the calls counted on the prototype, over 10- and 60-frame runs of the same five seats: `bufferData` 15 and 15, `vertexAttribPointer` 165 and 165 (flat, so setup only), against `bufferSubData` 734 and 3,134, the 9.6 uploads a frame that should scale.

- There's deliberately no orphaning. The usual `bufferData(size)` before each `bufferSubData` avoids a write-after-read stall and is exactly the per-frame reallocation this removes; if a stall is ever measured on real hardware, it goes back in the helper once.
- No harness here reaches a GL draw call (each installs a hook that returns null), so a buffer-management regression is invisible to all of them. `npm run gl:stream` ([scripts/shapes/glstream.mjs](../../scripts/shapes/glstream.mjs), in the `pretest:regress` chain and `shapes:smoke`) drives the helper against a recording context, checking what the driver was asked for, and sweeps the directory, not a list of names, so a new layer written the old way fails. Mutation-tested 8 of 8. Its `bufferSubData` check uses object identity, since "a Float32Array arrived" is also true of a fresh view.
- Uniform matrices: `mat4f` in camera.js holds one scratch `Float32Array(16)` for the eight layers that each wrote `new Float32Array(viewProjMatrix(…))` per draw. Trap: never keep what it returns; it's the same object every time. Code that needs to keep a matrix takes the plain Array from `viewProjMatrix`.

## Ground buffer caching (`groundGPU`, `groundKeep`)

Built 2026-10-24, after this section had said it wasn't worth it. That reading came from `__glPhases()`'s `ground` phase, which is the 2-D raster, not the GL ground layer. In a moving cockpit at Halcyon the layer was 4.6% of the CPU profile, and `drawGroundSurfaces`'s per-record replay and `drawGround` another 4.8%.

- **`groundGPU`.** A replayed tile goes into `GROUND_MESH` as one block, which gl/ground.js turns into floats once (`blockFloats`). The far fade and the kerb half-width, the two camera terms this section named, are worked out in the ground vertex shader from the tile centre and `GROUND_MESH.gt`.
- **`groundKeep`.** The blocks stay on the GPU in one arena per draw range.

Measurements, the proof (`expandGroundBlocks`, which `perf:exact` and `recentre-exact` expand a ground list through) and the one ordering change are in [glass-headroom.md](../proposals/glass-headroom.md#built-2026-10-24-the-ground-stops-re-packing-groundgpu-groundkeep).

- **Trap.** A vertex is 14 floats now. Anything that writes ground floats goes through `putGround`, which sets the tile field to `NO_TILE`; a vertex written without it would be faded as if it stood on tile (0, 0).

Trap: a cold first run of that harness gives wrong numbers: `world:build` 12.2 ms (GL dearer than 2-D) and `world:fauna` 3.40 ms against 0.44, where the second and third runs give 6.0–6.9 ms against 9.5 and 0.03 ms. Take three runs. The settled CPU cost in a GL frame is `world:build` ~6.5 ms and `world:arms` ~3.8 ms (running the model arms and collecting adornments every frame for geometry that doesn't change), with `world:gl` (the submission) at 2.4 ms and `world:occlude` at 0.7 ms. Kept arms (glass-headroom Stage 3) have since cut the arms; see [docs/proposals/glass-headroom.md](../proposals/glass-headroom.md) for the current split, and [Per-pass GPU time](#per-pass-gpu-time-__glpassms) for the GPU side.

## Fidelity readings

`__glFidelity()`'s documented 1.0% is out of date: it now reads 4.7% and hasn't regressed. Against a detached worktree at `6468131a6` on its own Modelshop port (never swap live files), HEAD reads 4.7% and the working tree 4.8%, inside run-to-run spread (`office/13` 7.0 → 4.4, `clinic/13` 8.9 → 8.5 across two runs of one build). The rise is deliberate GL-only shading added since: material BRDF, recovered relief, SSAO, HDR, contact occlusion, baked AO. Only compare a fidelity reading with another taken the same week; a number in a doc header isn't a baseline.

## Facade glazing bands

0 puts back the punched grid and two-pane shopfront. The derived kit now builds one continuous glazed band divided by mullions, as Voltage's authoring note prescribed.

- It's cheaper: a ribbon with five mullions is 11 faces against 40 for five punched bays. Window-bay parts across the registry fell 1,827 → 982 and the registry mesh 39,754 → 36,833 faces (below where the signage pass started), while lit shopfront area rose several times over.
- The lit roll moves from the pane to the floor (a ribbon reads as inhabited because some floors are dark). `litN` still counts rooms, so the facade wash is unchanged.
- Rich list only: `bars` is mesh-only, so on the 2-D painter a ribbon would be one undivided slab.
- The door stands proud of the glass. A dark bay at the same plane is a depth coin toss, and the band's glazing sits at a higher lift than the door surround, so the doorway would end up behind its own shopfront.
- Trap: a flag the derived kit reads needs a page reload to A/B. The mesh memo and GL vertex buffer key on object identity and `meshParams` carries no tune flag, so an A/B is two page loads; two panels in one pass render the same mesh twice.

## World text on the depth buffer (`RENDER_TUNE.glSign`)

0 puts back the strips. Names on parapets, stencilled bay numbers and painted price boards were drawn in GLASS 1 as eight affine strips per sign, because a 2-D canvas can't map a texture through a perspective divide. On the GPU each is one quad through `gl/decals.js` (as the marquees are), with the artwork still baked by the same 2-D code. On a 35%-built cab frame: `drawImage` 481 → 1 (the GL blit), `transform` 480 → 0, `save` 488 → 8, canvas calls 50,691 → 48,771.

`cam.unproj` (the full inverse of `proj`; each projected point carries its `f`) recovers the world quad, so no caller keeps a world-space copy. It returns null under pitch. The one site whose probe points differ from its drawn quad stays 2-D.

Trap: a sign is paint coplanar with its wall, so a depth tie loses and the lettering silently disappears. The 2-D queue couldn't fail that way because `DECO_LIFT` sorted adornments 0.6 tiles ahead of their host, which had been hiding a geometry bug: The Dry Goods lettered its false front on a plane a tenth of a footprint inside its board (fixed at the model). `cam.unproj` takes a `pull` that slides a corner along its own view ray toward the eye (`sx`, `sy` are ratios in `f`, so only depth changes; this is `FACE_EPS`'s job, done where the ray is known).

`__glSign()` in the Modelshop A/Bs signage drawn two ways, so every differing pixel is lettering. It sweeps all four facings from three tiles off-axis (as `gl:mesh` captures four), because at grazing angles parapets and cornices cross the lettering plane and the inset that matters is along the view ray. Result: 72 cases, 55 exactly 0, worst 0.020% (letters genuinely behind a parapet), against 0.062% with the geometry bug restored.

## Sort bias versus depth offset (`DECO_PULL`, `BLADE_PROUD`)

`DECO_LIFT` (0.6 tile) is a queue position in the painter's order. `emitDecoQuad` and `emitDecoFill` were spending it as a `cam.unproj` pull, moving the part 0.6 tile through the world. A host's near wall is ~0.44 from tile centre and a neighbour's ~0.56, so a blade on the far face of its bar came out in front of the near face (reverse side showing), and a front blade cleared the building in front too. The pull is only a tie-breaker, so it's capped at 0.05; a caller asking for less keeps its number.

`neonBlade` is the exception. Its arms author the anchor inside the facade (`type:bar`: 0.16 tile forward against a front wall at 0.328), so at a tie-breaker pull only the part cresting the roofline draws. `BLADE_PROUD` = 0.25 clears the deepest facade and stays under the near face of a building one tile in front. It's a pull, so `sx`/`sy` and GLASS 1's picture are unchanged.

## Sign culling (`cull` on a decal)

A two-sided textured quad reads mirrored from behind (Voltage's roof sign read "ƎƆATJOV" from the back). The board or wall behind is already drawn opaque in the mesh, or as its own flat decal per tile, so `emitSurfaceText` and `marqueeBand` mark their decals `cull`.

- The front of a sign is `gl_FrontFacing == false`. Quads arrive TL,TR,BR,BL (reading order), which is clockwise in NDC when facing you, and clockwise is the back face under default CCW winding. Inverting it hides every sign you face, so the polarity is stated in the shader.
- `cull` is in the batch grouping key. It's a per-draw uniform, so two decals sharing a texture but disagreeing on it would otherwise share a batch.

## Sign lettering range (`RENDER_TUNE.signFar`)

0 restores the three-tile shed. Reported as "all signage, mandarin and english, are not showing their text at all". A derived-kit board, gantry or blade is in the per-model mesh (captured at `ADORN_NEAR`) and drawn at every distance, but its lettering is a per-frame decal from the tile's name, emitted only by `detailLayer`, which returned beyond `RENDER_TUNE.detailNear` (3 tiles). Measured on one shop at a fixed world tile (so its kit roll can't change): 17 decals at two tiles, zero at three through fourteen, board visible throughout.

Trap: a `$name` board's slab is a per-tile `paint` quad, so it's in no per-model mesh; beyond the ring it was absent, not blank. The fix lets that quad through and suppresses every other, since lettering over a missing board floats in mid-air.

Raising `detailNear` was already measured and rejected (`signfloor.mjs`: 3→6 took a dense night block 21.0 → 24.3 ms, 3→9 to 36.2). Instead, beyond the ring the pass runs with every part that letters nothing skipped and every quad except a `$name` board suppressed. `framecost` is unchanged (the 2-D painter never takes this path: it needs a live decal sink), and a real Coldwater block costs +60–70 decals a frame for 1.5–3× as many lettered signs. The distance follows legibility: 309 px of sign at three tiles, 80 at six, 38 at ten, 24 at twelve on a 1200-wide frame (about seven at the game's 640).

Frame time fell inside `__glFrame`'s spread on a hidden pane; the evidence is `calls2d` (unchanged) and the decal count. The gate is `node scripts/shapes/signrange.mjs` (no npm name), the sibling of `signfloor` one ring out; its mutation control: 119 of 196 models lose lettering with the flag at 0.

Trap: the range is measured from the eye, not the vehicle. A building's `dx`/`dy` in the sweep are offsets from the vehicle, and `cam.ex`/`cam.ey` are where the eye is in that frame (on the vehicle in a cab, `back` behind it in a chase view, anywhere on a detached free camera). The range, `detailNear` and the `lodNear` ring all go through `eyeRange(cam, dx, dy)`. Reported 2026-10-04 as "embassy no signage" from a free camera: the Embassy and Layers were a few tiles from the camera and more than 12 from the truck, so the boards drew from the mesh with no names and no window lights. `signrange` now also checks every model six tiles in front of a free camera 18 tiles from the truck; against the old code 164 of 319 models failed it.

## Sign occlusion probe removed on GL

The follow-up report, "most signs fixed, just not all mandarin character signs": the hanzi blade is just the only lettered blade the derived kit hangs. `emitSurfaceText` called `decoHidden` before every push. That's correct on the 2-D path, where the probe is a sign's only occlusion, but on GL it second-guesses what `gl/decals.js` already resolves per pixel. The probe is all-or-nothing against a rasterised field with a bias, shrink and grow, so its errors only ever delete visible signs, worst for blades, which hang off a corner partly behind their own facade. On the Solenne block at night 30 of 62 signs were dropped at one heading and 12 of 14 at another; now 0 at all four, sign counts 2→14, 32→66, 43→64, 12→15.

Nothing draws through buildings as a result: the same shop behind a nine-storey wall contributes 0 pixels without the probe (depth clips every quad) against 88,837 in clear air. `glowPool` stopped probing for the same reason. The canvas fallback keeps its probe (`emitDeco` does its own), so `SIGN_TALLY.hidden` counts 2-D fallback drops and should read 0 in a GLASS 2 frame.

Trap: no headless gate can see this. The probe reads a field a real frame rasterises, so under `canvasResidue` it answers false. Use `signTally()` on a painted frame.

## `__glLeak` can't see the detail kit

A green 173-model run proves nothing about signs. Its subject stands at eight tiles and `detailLayer` runs only within `RENDER_TUNE.detailNear` (three), so no board, blade, canopy, pipe, lamp or neon run is ever emitted into its frame (the same blindness `glresidue` had). Moving the subject doesn't help (the three-row wall either swallows it or stops covering it; 98 of 173 then draw almost nothing over it, and the restored bug reads zero either way). It needs one low occluder in front of a subject two tiles out. Until then, check by eye: reverse `ent` so the sign is on the far face.

Its noise floor is now measured with the subject present (the wall-only floor missed blink phase, stack smoke and cache evictions, reading 0 while fresh-page re-runs moved 0–300 px). It still moves (65 and 79 px), so a row just over it is a question; the unpinned source is unknown (clock and `Math.random` are pinned).

## Sign typefaces (`signFontOf`)

`SIGN_TRADE` named a hand for 40 of 173 models and the rest got bold monospace; an arm's own signage passed `bakeSignText` no options, so every frieze, false front and blade was mono regardless. The hand is now derived on the axis `accentOf` uses for colour: the trade's if the table names one, else the material family (what a building is faced in best indicates when it went up). Six faces (`deco` and `condensed` are new), published through `_signFace`, like `_bladeSign`.

- A works keeps the typewriter (stencil on steel), and `plain` (51 models, nearly all Terminus and the Thornwarren) falls through to it.
- Trap: the hand mustn't change the sign's size. Most callers map the baked canvas onto a quad sized against the reserved box (a cell per character), so the texture aspect is a contract. Measuring ink instead would make a serif "THE MERIDIAN" half the width and two-thirds too wide on an unchanged frieze. The ink is measured but the box is kept, growing only if a face overruns. `tight` (the road sign, which fits its quad to the texture) is the exception.

## Declining kit sections (`KIT_DECLINE`)

`have` keeps the kit out of a section somebody has drawn; `KIT_DECLINE` keeps it out of a section nobody should. One entry: `meridian`, a 1930s deco apartment landmark (stone lantern under a verdigris cupola, name cut in a limestone frieze), which was getting a backlit hoarding on legs over the roof. The rest of its kit stays. Add an entry only if the part would be wrong on that building whoever built it; an arm with preferences about its own facade should draw the facade.

One section exists only to be declined, because no arm draws it: `paint`, the kit's graffiti pass, since every piece it places is a word. The six Old Coldwater trades decline it through one list, `SLUM_DECLINE`. See [old-coldwater.md](../proposals/old-coldwater.md#the-shanty-pass-2026-09-28).

## What's left on the canvas

The world is on GLASS 2, but `windshield.js` stays: it runs the 173 arms producing mesh, lights and decals, owns the scene, occluder field, LOD and collision, and draws the overlay. GLASS 2 is its rasteriser. With the dial pinned, at 640×360 a cab frame is 2.8–3.6 ms and an aircraft frame 6.5–8.3 ms, the city is the smaller part (1.1–3.7 ms), and the 2-D adornment queue is 43 faces. The remaining canvas overlay (ridge, sky and clouds, weather, dash, glass, badges) should stay: no ordering problem, no measurable cost, and moving HUD text would need a glyph atlas.

## GLASS 1 is the plain fallback (2026-10-17)

GLASS 1 draws the world only when GLASS 2 can't: no WebGL2, a lost context past the two revivals, or the player switching GLASS 2 off. It's kept deliberately basic, and it must never throw.

- **Ground.** The Mode-7 raster is the LUT colour, bilinear and shaded, under the haze, fog and night, with the far field still blended to `farGround`. There's no texture noise, sea surface, coast warp or downwash, and its chunk is never finer than 4. GLASS 2's ground is `gl/floor.js`.
- **Flight panel.** Every aircraft class has a modelled deck on GLASS 2, so the painted panel is a gauge band: the board's colour and six `drawCabDial`s (KIAS, ALT, HDG, VS, RPM, fuel), plus gear and flaps as text. The truck's painted dash stays, because the 3-D cab is built by running the same painters into `SHELL_SINK`.
- **What stays full.** Textured walls and roofs and the segment LOD stay: the Modelshop draws through the same painter, and LOD is the cheap path at range. The scatter, figure and prop painters can't go either, because they're GLASS 2's billboard bakers (`scatterBillboard` paints them into a texture).
- Most of what looks like 2-D code is shared. Before cutting more, run the reachability check the 2026-10-17 pass used: list every top-level function reachable only from the code you want gone, never from an export or the rest of the frame.
- **Buildings as boxes in the game (`glass1Basic`, 2026-10-25).** The full painter still ran every arm and painted its faces: 124-175 ms a Halcyon cab frame and 360-407 ms an aircraft one on a desktop (Modelshop, 960×540), 69,000-177,000 canvas calls, nearly all `world:arms` and `world:flush`. A phone stuck there after two lost contexts couldn't play. With `glass1Basic` on, the canvas path layers `GLASS1_BASIC` over the frame's tune:
  - every building is drawn as its single biggest captured box at every distance (`lodNear` 0.001, `lodFar` 0.002, so `drawModelLOD`'s detail is 0);
  - no arm runs for adornments (`lodAdorn` 0): no signs, neon, glows or rooftop dressing;
  - the draw distance stops at 16 tiles (`farMax`, read by `governedFar`), with the skyline backdrop past it.

  It's 43 ms in that cab, 66-70 ms from the air and 36-38 ms in a Marrow cab, against 95-135 for the full painter.
- **Who gets the basic tier.** `glass1Basic` defaults to 0, so the Modelshop and every gate (shapes smoke, framecost, worldresidue) keep the full painter. framecost now measures a GL frame on the stub GL hook (the arm sweep that fills GL's sinks, plus sky, HUD and overlays), and its baseline is 734,699 canvas calls over 16 frames. The game turns it on at boot: main.js sets `window.__glass1BasicPending`, which windshield.js reads when it loads, as it does for cel shading. No seat passes `gl: 0` in its view tune, so in the game the tier applies only when GLASS 2 is off or has failed.
- ⚠ **`decoFar` is read `|| Infinity`,** so 0 means no limit; the tier uses 0.001. `glowFar` 0 does mean none.

## GLASS Lite (`RENDER_TUNE.glassLite`, 2026-11-09)

GLASS 1 Basic draws a building as its biggest box, which isn't a usable picture of the city, and GLASS 2 on a phone pays nearly the whole desktop CPU bill. GLASS Lite is GLASS 2 with the buildings drawn from a bake: the same GL pass, atlas, shader and lights, without running a building's arm.

- **Full uses the bake past a ring (`liteNear`, 2026-11-17).** On GLASS 2 Full, a building more than `liteNear` tiles (6) from the window's centre, by the larger of the x and y distance, is drawn from the bake; nearer, its arm runs. People, birds and the occluder stay Full's. The GL pass gets the same ring (`liteR`, `liteC`), and a tile's group key carries an `L` when it's baked, so a tile crossing the ring rebuilds. 0 runs arms everywhere. The window view out of a room is always Lite (room-view.js `TUNE.glassLite`).

- **The bake.** `npm run lite:bake` ([scripts/lite/bake.mjs](../../scripts/lite/bake.mjs)) writes `client/game/assets/lite/`: the surface map in 32×32-tile chunks ([gl/lite-format.js](../../client/game/js/panels/gl/lite-format.js)), about 9 MB raw and 1.2 MB with brotli for the whole map, in about 6 s, with no database. For each building tile it stores:
  - its faces from `captureTileMesh`, the GL pass's own `tileMesh`, with the tile's build key (`meshParamsOf`);
  - its signs, lights and masts from `canvasResidue`, run from all four sides at noon and at midnight;
  - each sign's artwork as a recipe: `signArgsTap` records the call that made each texture (`bakeSignText`, the marquee board's `marqueeArt`, `bakeTagText`), and a flat or ramped panel is its key.

  It reads the cells from `client/game/flightsim-world.json` and builds each tile with `liteCellOf`, the function the world pass builds its GL cells with.
- **On the device.** [gl/lite.js](../../client/game/js/panels/gl/lite.js) fetches the chunks round the window and decodes them (about 180 ms on the reference machine for Coldwater's two). The frame then changes in three places:
  - In the GL pass, `tileMesh` takes a tile's faces from the bake (`deps.bakedFaces`) when the building's type, name and build key all match. Anything else is captured as before.
  - In `drawWorldObjects`, a baked building tile isn't an item: no arm runs, and its signs, lights and masts are pushed into the sinks. Each record is built once and moved by the camera offset in place each frame. The signs are shed past `lodNear` and the window lights past `glBloomFar`, as an arm sheds them. Strokes are kept at every range: a lattice mast is thin strokes, and shed it took The Beacon's lattice away from the helm.
  - Since 2026-11-11 a tile at full strength goes into the sinks as retained groups (`emitTile`'s `G`, gl/retain.js), as a kept arm's records do, so the sprite, stroke and decal layers write it once per map window rather than every frame. A tile fading in the haze is still streamed. Two traps, both from the arena re-placing the groups it keeps from their live records with the offset it last saw for each. A record may move only with the one array it's grouped in, so the ranges are disjoint arrays (`groupsOf`: the lettering past `lodNear` and the lit signs kept at night; the window glows past `glBloomFar` and the beacons). And a fading tile streams copies (`fadeOf`), never the live records. Civic cab, noon: strokes 861 → 482 KB a frame, sprites 349 → 234, decals 319 → 262, and those three layers' CPU 3.9 → 2.7 ms (best of five). What's left is mostly fading tiles (22 of 64 there) and the street kit's ink. Frozen-clock frames match the streamed ones to 5/255. Gate: `node scripts/perf/lite-retain.mjs` (in `shapes:smoke`) paints Lite frames headless, recentring the window and swinging the camera through the haze band, and checks the layers draw the same triangles with Lite's groups as with its records sent plain, and that no record is in two group arrays or both grouped and streamed. The triangles alone caught a stale fade only once in 120 frames, because it shows only when an arena re-places at the wrong moment; the structural check catches it every time. Mutation-tested 3 of 3: a fading tile streaming its live records, overlapping decal arrays, and the window's `ox` at 0. The sprite split at `glBloomFar` is beyond a cab's window, so the gate doesn't reach it.
  - A sky beam, a stack's smoke or a works' plume is baked as its `LIVE_RECORD` and redrawn each frame with the live clock (`liteLiveDraw`), so it still sweeps and drifts. The plume (`drawPlume`) was missing until 2026-12-18, so a baked works never smoked on Lite; it's drawn under the tile's power, so a blacked-out works stops.
  - A building whose arm changes with the clock in any other way is marked animated (`an`) by the bake, which runs it at three moments as the kept-arm test does. Fifteen are, The Beacon, The Spire and the airport tower among them. Their arms run each frame for everything but the mesh.
  - The occluder, the street people, the geese and the hounds are skipped.
- **Every seat.** Lite lives in the world pass every seat shares, so the cab and its mirror, the cockpit, the boat, the helm and bridge, the podracer, the hangar bay and free look all take it. Checked in the Modelshop over the real map at 20:30: boat 214 of 214 buildings from the bake, helm 287 of 296, podracer 240 of 244, free look 287 of 296 (the misses were a stale cached chunk, drawn by their arms). The room outlook paints on a worker with no GL hook, so it never takes Lite.
- **Who gets it.** Every device, since 2026-11-10: Settings → Renderer's Automatic is Lite everywhere, and GLASS 2 (`full`) runs the arms live (`setGlassMode`). On a desktop the street people, npc doors, geese and hounds are still drawn under Lite (`liteLife: 1`); `PHONE_TIER` sets `liteLife: 0` and leaves them out. Measured in the Modelshop the same day (`__glWhere`, best of three, Marrow and Halcyon, cab and air, noon and midnight): the frame is 8-19% cheaper and `world:arms` halves (cab 7.5-8.2 → 3.3-4.6 ms, air 9.8-16.2 → 5.3-7.5 ms). Before that day `__glWhere` passed no `mapCenter`, so the frame sat at 0,0, no chunk loaded, and a Lite run measured plain GLASS 2. A stored `'2'` reads as Automatic and `'1'` as Lite. On Automatic, `glass:struggling` first switches GLASS 2 to Lite and says so in the log, and offers the text views only if Lite struggles too. GLASS 1 Basic is still the last resort after a lost context.
- **Measured** at Marrow Street (917,909, heading 90) in the Modelshop, warm, under the phone tier's settings on the reference machine, medians:

  | Seat | GLASS 2 frame | Lite frame |
  |---|---|---|
  | Cab, noon | 27-36 ms | 19 ms |
  | Cab, midnight | 24-33 ms | 20-26 ms |
  | Aircraft, noon | 28-37 ms | 18-36 ms |

  The world build (`world:build`) halves in every seat, from 11-20 ms to 7-9 ms, because the arms go from 7-11 ms to 3. The GL pass (`world:gl`) didn't change, and at night Lite's was slightly higher: it streamed its lights and masts every frame, where a kept arm's are retained groups (gl/retain.js). They've been retained groups too since 2026-11-11 (above). Picture: the cab frame at Marrow is the same as GLASS 2's but for one small sign. Nothing is measured on a phone yet; ⚑ reports now carry `lite` and `glErr` in `glass`.
- **What it leaves out:** street people, birds and hounds, and about 1,200 pieces of artwork with no recipe (slum slogans, flags, dishes).
- ⚠ **A picture an arm paints for itself has no recipe, so Lite drops it without a word.** Register it with `registerWallArt(id, paint)` (`glass/wall-art.js`) and ask for it with `bakeWallArt(id, arg)`: the bake keeps `{ art, arg }` and the device paints it. `arg` has to say everything the picture depends on. One that changes later (an emblem that finishes loading) goes through `repaintWallArt`, which paints the canvas already on the wall and raises its `_rev`; gl/decals.js uploads it again when that moves. Golden Goose Gardens' shields are the example.
- ⚠ **The build key is compared to six decimals.** The bake runs in Node and the frame in Chrome, whose Math functions differ around 1e-12, so 18 of 480 tiles missed an exact match. `liteStats()` counts `faceHits` and `faceMisses`.
- ⚠ **A sign's quad is fitted to its texture twice.** The bake's DOM stub measures text at 20 px a character, so the bake keeps the raw board (`rc`) and the device fits it to the texture it bakes (`liteFitQuad`).
- ⚠ **The bake follows the map snapshot, which can lag content.** A tile the snapshot is behind on is drawn by its own arm, so it costs speed, never a wrong building. Re-run `scripts/snapshot-flight-world.mjs` (it needs the local database), then `npm run lite:bake`.
- ⚠ **A light's `r` is its size from the bake's eye, not part of what the light is.** Until 2026-12-25 the bake told lights apart by it, so one lamp was kept once for each of the four sides it was seen from and drawn up to four times over: 5,976 records for 2,255 lights, and every soft glow a hard-cored ball. `lightId` leaves it out, and the smoke fails on a tile holding the same light at two sizes.
- **Gate:** `node scripts/lite/smoke.mjs` (in `shapes:smoke`) bakes again in memory and fails when the result isn't the committed files, so an arm edited since the last bake fails the push. It compares bytes first and then decoded values within a few least-significant bits, because V8 versions disagree in the last bits. Mutation-tested 2 of 2: a vertex moved in a chunk, and a chunk missing from the index.

## The far ring (`RENDER_TUNE.massFar`, 2026-12-18)

⚠ **The lock is part of the Curtain, so it's drawn as far as the Curtain is (2026-12-23).** The Curtain reaches `CURTAIN_FAR`, but a `lock` tile stopped with the ordinary ground, so from a high window the South Gate thinned out and left a flat green shed in a bright wall. A tile that belongs to a landmark needs the landmark's reach (`reachC` in the sweep), not the ground's.

On foot `farMax` is 14 tiles, and past it a building ran no arm and its mass dissolved, though the GL pass had uploaded the mass of the whole 73-tile window. The Slagworks' smoke and the blocks behind a street went at 14 tiles.

- **`massFar`** (a view key; `FOOT_TUNE` and room-view.js `TUNE` set 30, `RENDER_TUNE` 0, which is off). Past `FAR` and up to `massFar` a building keeps its mass, dissolving over the haze band at `massFar` instead of at `FAR` (gl/install.js `hazeFar`). No arm runs there, so no signs or lights.
- **`farLod`** (26 tiles from the window's centre) and **`farLodArea`** (3e-3). Past `farLod` a tile keeps only its faces of that area or more, and every lit face (gl/world.js `farFaces`). In the Lite bake that keeps 45% of the triangles and 98% of the surface. A tile's group key carries an `F` there, so it rebuilds as it crosses. The bake stores whole buildings (`captureTileMesh` calls `tileMeshAll`).
- **`farPlumes`** (1). A works' plume is drawn where its arm doesn't run: in the far ring, faded with its mass (`farRingAlpha`), and for a building hidden behind the fronts (`off` from `gpuArmHidden`, or a Lite tile `gpuHidden`), whose column stands over the roofs in front. Each tile's plumes are recorded once by running its arm in a capture with `drawPlume` only noting where (`farPlumesOf`, `PLUME_REC`), within 1.5 ms of a sweep. Only a block building's tile is captured (a registry row with `bc`, glass/block-kit.js), the one kind of arm with a `plume`. A capture inside a mesh capture is ignored: the arm runs probes 8 tiles off, and the first record had 31 plumes a stack.
- ⚠ The outlook's view from a balcony room (room-view.js `BALCONY_TUNE`) has `farMax` 16 and `massFar` 30. It had `farMax` 30, arms out to 30 tiles, on a worker with 2,800 canvases.
- **Gate:** `node scripts/shapes/far-plumes.mjs` (in `shapes:smoke`): the snapshot has stacks, `farPlumesOf` finds each, and it agrees with the bake tile by tile.

## What the street's build worker keeps (2026-12-18)

The street on foot is built on its own worker (glass/foot-build-worker.js), and every cache in windshield.js and gl/ lives there for the whole walk. Several were keyed on something that lives as long as the map (a cell, a tile's x) and never let go, so the worker's heap grew with every street walked: 684 MB after a collection on Windrow Lane on Full. After these, 430 to 460 MB on the same walk and in Residence 24, and 333 to 350 MB in Residence 24 after the second pass below. Standing there the worker now allocates about 150 MB a second, from 300, its heap peaks at 600 to 680 MB committed, from about 900, and the tab's private memory is 2.2 to 2.9 GB, from 2.8 to 3.3. Find the holders with `node scripts/perf/mem-probe.mjs serve` and its `/holders?t=<thread>`.

- **The mesh cache** (gl/world.js `meshCache`): one set of faces for every building tile built, since `meshParams` carries the tile's x. Each window build stamps what it uses (`MESH_GEN`), and past 200 sets one no build has used in 3 builds goes (`meshSweep`). `__glMeshCache()` in the worker counts them.
- **The skyline's faces** (`SKY_FACES`): a WeakMap on the cells array, and old windows' arrays stay alive, so it kept 11 windows' faces, 99 MB. Now the last 3 arrays.
- **The kept groups' map** (gl/solids.js `retain`): its key is the records array, so a stale entry kept its faces. With the paged arena it was only let go when a new group found no gap: 2,400 entries and 121 MB. Every 30 frames the stale ones go. ⚠ And the key is held weakly (`weakKeyMap`): a group is only found again by its array, so once its maker drops the array it can't come back. Held by a Map's key, those dead groups were 930 entries and 50 MB for the 3 seconds `RETAIN_TUNE.ms` keeps them.
- **The vehicles' kept faces** (`CONTACT_RECS`): about 0.5 MB a car, and pruned only past 64. Now past 8, any car not seen for 5 seconds goes.
- **The street kit's sets** (`KIT_SETS`): a WeakMap on the cell. Now a Map; a pass stamps the sets of the tiles in its window, and past 200 one unstamped for 240 passes goes.
- **The parks** (`PARK_RECS`, `PARK_GEOM`): keyed on the alpha in fiftieths and the night band, so a park fading through the haze left a set at each step, about 0.6 MB a set. A tile now keeps the two sets it drew last, and both maps drop the one longest unused (128 and 48). The two sets share their points (`parkRec`'s `_on` on the geometry's face), since on one tile they differ only in alpha.
- **The kept mass** (gl/context.js `uploadKept`): a packing view kept a Float32Array of every vertex in the window, 54 MB, to send a grown buffer whole. It keeps none now. A freed range is zeroed on the GPU (`'Z'`), a new group packed on its own (`'S'`), and a grown buffer copied over on the GPU (`'G'`, `massGrow`). A view that draws its own build keeps the copy.
- ⚠ **Garbage is most of it.** Standing still in Residence 24 the worker allocated about 300 MB a second, and V8 let its heap reach about 1 GB between full collections whatever was live. Fixed so far:
  - The sun in a vehicle's key was in ten-thousandths (`qSun`, hundredths now), which rebuilt every car in the sky every second or two.
  - A car's pose was stepped every 3 degrees and held to 2, so a car bobbing and banking down its lane was built again 2 or 3 times a second. Heading is now in 5 degrees held to 4, pitch and bank in 6 held to 5. A car is still placed at its exact pose by the matrix; `__contactKeepCheck` puts the light's error at 4 levels of 255.
  - A car built for the GPU alone skips the canvas half of each face (`lean` in drawAircraftModel).
  - A car in the sky casting into the prop and lamp shadow maps was walked face by face, 3,000 to 5,000 faces, six times a frame: 230 MB a second, the boxed numbers of a walk V8 wouldn't keep optimised. A placed group's castable faces are now kept as a flat list per records array (gl/propshadow.js `placedSoup`) and moved by one loop of typed arrays. A group placed only once is walked the same typed way without a list (`placeRecs`).
  - A starling flock's course table sampled 157 instants each build. It's now on a fixed grid, and the course keeps its samples (`courseMemo`): about one new sample a build.
  - The rainbow's march made an object at every step (`sampleWeatherInto`). The hand's copy made a path string at every value (`handPlain`). A rider seen from the street made two arrays a vertex (rod-rig.js `pushBody`). The decal lift made two closures a decal.

  - Standing still, the street was built back to back, about 16 times a second at 55 ms each, for a picture that hardly changed. With the eye where it was at the last build, the next waits till `RENDER_TUNE.footStillMs` (120) after the last began (glass/foot-worker.js `askBuild`): about 8 builds a second, and half the garbage. A moving or turning eye, a Lite bake still loading or a fresh start isn't held. People and vehicles move on between builds on the drawing thread; birds and the street's signals step at 8 a second while you're still. ⚠ The walkers are carried on `ahead` ms past their hand (gl/context.js `liveActors`), 180 by default, and a held hand is up to 300 ms old as the next lands, so the redraw sends 180 plus the hold, or the walkers stood still for a few frames in 1 in 25.

  What survives into the old generation is now about 17 MB a second, about one build's output a build. The rest is short-lived numbers boxed where a helper isn't inlined, and it dies young. Profile with the probe's `/cdp?t=<thread>` and `HeapProfiler.startSampling` (`includeObjectsCollectedByMinorGC: false` for the old generation alone). ⚠ V8 lets a heap commit about twice what's live before a full collection, so after the garbage it's the live set that sets the tab's memory.

## A cache counted in frames is counted in builds (`RENDER_TUNE.retainMs`, 2026-12-15)

On the street on foot the world is built on a worker, 3 to 10 times a second, and drawn on another at the screen's rate. Anything the build keeps "for the last N frames" is kept for N builds, which is many times longer than it was when every frame built. The kept groups' 120 frames became half a minute, the solids' store reached 750 MB, and one clean-up froze the drawing for half a second. Age a cache by the clock. `scripts/perf/retain-age-check.mjs` holds the kept groups' stores to it.

⚠ And a paged store doesn't get packed. Copying what's kept into fresh pages put up to 99 MB on the GPU in one frame and froze the picture for up to a second in the game. `gl/solids.js room1` puts new groups into the gaps old ones left (`RENDER_TUNE.retainReuse`); `scripts/perf/retain-reuse-check.mjs` fails on a single copy.

## Rooms are painted by the street's worker (`RENDER_TUNE.footWorkerInside`, 2026-12-15)

On foot, indoors and out, the worker paints and the page doesn't, unless `roomPageWhy` (glass/foot-host.js) names a part of the room only the page can draw; the fps meter says which. [glass-120.md](../proposals/glass-120.md) ("Rooms on the worker, on by default") has the numbers. Four things to know before adding to a room:

- ⚠ **A switch on `window` doesn't reach the worker.** Its window is its own. A renderer switch read as `window.__something` has to be in `WINDOW_FLAGS` (glass/foot-host.js), or the worker draws without it: the street lost its comic ink whenever the worker painted it.
- ⚠ **A new live field on a room has to be carried.** Plain data goes in `ROOM_LIVE`; something drawn from a canvas goes through glass/room-carry.js, by number. A mesh with bones goes as the cats do (glass/room-cats.js): the mesh once, the bones each frame. Anything else needs a line in `roomPageWhy`, or the part is missing with nothing to say so. That line is dear: the page then builds a second city, about 1.7 GB on the GPU, for as long as you're in the room.
- ⚠ **Place what's laid over the picture with `glInteriorProject` or `glInteriorVP`.** They answer with the worker's matrix while it paints (gl/remote-vp.js). The page's own is stale by then.
- ⚠ **A room's copy on the graphics card is filed under its mesh, not its name** (`meshTag`, room-interiors.js). Copies are kept after they stop being drawn, so a key that doesn't change with the mesh brings the old room back.

`scripts/client/foot-worker-smoke.mjs` holds all four but the second.

## A buffer drawn often is `STATIC_DRAW` (`RENDER_TUNE.glMassStatic`, 2026-12-13)

ANGLE on D3D11, which is how Chrome draws WebGL on Windows, keeps a `DYNAMIC_DRAW` buffer where the GPU reads it slowly. The kept mass was made dynamic because it's patched by range, and every pass that drew it (the main view, the reflection, SSAO's depth, the sun's map) paid: at 1080p on Marrow a held frame's GPU went from 27 ms to 20 at the median when it was made `STATIC_DRAW`. `bufferSubData` works the same on a static buffer.

- The hint matters for a big buffer drawn several times a frame. The retained arenas and the rooms' meshes showed no difference, so they keep `DYNAMIC_DRAW`; a per-frame stream stays dynamic.
- ⚠ A write into a buffer is paid for at its next draw, by everything that draw reads, static or dynamic (2026-12-14). 200 KB written into a 48 MB dynamic buffer then drawn whole cost 7.6 ms of GPU; into a static one the cost grows with the buffer even when the draw reads only a little of it. So a large buffer that's written in pieces and drawn whole is split into pages, each its own buffer (gl/stream.js `makePagedStream`, the solids' kept groups at `RENDER_TUNE.glArenaPage` 2 MB). See [glass-120.md](../proposals/glass-120.md#paging-the-arena-2026-12-14-glarenapage).
- One run per setting can't measure a change like this: a GPU timer counts the GPU's time whoever used it, and the same pass read 2.1 ms in one run and 4.3 in another. Use the route bench's `abGpu` mode (`tools/modelshop/route.js`), which holds one view and alternates the settings. See [glass-120.md](../proposals/glass-120.md#the-mass-buffers-hint-2026-12-13).

## Per-pass GPU time (`__glPassMs()`)

`glPassTimer` in gl/context.js times each GLASS 2 pass with `EXT_disjoint_timer_query_webgl2`. It covers the view's draw methods, plus the shadow and SSAO passes that run inside `draw`. Timer queries can't nest, so an inner pass pauses the outer one. The timer is off unless a bench turns it on, and an untimed frame allocates nothing. In the Modelshop, `__glPassMs({ place, seat })` returns GPU ms per frame for each pass. It can't run alongside `__glWhere`'s whole-frame clock.

Readings at 640×360 on the reference machine (2026-10-17). Take three runs: the first is cold.

- The haze fade pass was the most expensive pass, at 1.3–2.8 ms on an aircraft over Marrow. It now draws only the tiles whose box reaches the band (`fadeRuns`) and reads about 0.
- The sun's shadow map is kept until the mesh rebuilds or the light matrix moves by more than 2e-4 of its largest entry, so a still sun costs no shadow pass.
- What's left is the main mass pass (2.7–3.6 ms), SSAO (1.6–2.5 ms) and the decals (0.9–1.4 ms).

## The mass culled to the view (`RENDER_TUNE.glMassCull`)

Built 2026-11-03. Until then the depth prepass (SSAO and ink), the main pass and the puddle mirror each drew the whole mass buffer, which is the whole map window, behind the eye too. Each upload group already kept its vertex range and box for `fadeRuns`, so `viewRuns` in gl/context.js tests those boxes against the pass's six clip planes and draws what's left with one `WEBGL_multi_draw` call (a loop of `drawArrays` without it). The far dissolve takes the same test on top of its band.

- **It can't change a pixel.** A box goes only when all of it is past one plane, and every triangle in it would have been clipped whole.
- **The sun pass draws everything.** A caster off the screen still shadows what's on it.
- **Measured** in the Modelshop, Halcyon at noon, 640×360: the mass passes draw 14% of the buffer's vertices from a cockpit (41,802 of 304,773), 51% from a cab, and 37% from a Marrow cab at night. The test is about 3 µs over a cockpit's 246 ranges, and the depth prepass and the main pass share one result when their matrices match. GPU pass times on the reference machine were inside their noise, because that machine is CPU-bound. The gain is for GPUs that aren't, which are still unmeasured.
- **Gate:** `npm run gl:masscull` ([scripts/shapes/masscull.mjs](../../scripts/shapes/masscull.mjs)) paints a Halcyon cab and cockpit and an old Coldwater cockpit through the real world pass under a fake WebGL2 that mirrors the buffer. Every triangle a culled pass skipped must be wholly outside that pass's clip volume; the sun pass, and every pass of one view per seat with the cull off, must draw everything. A pass is one binding of the mass VAO, so a pass that culled everything is checked like any other rather than vanishing (from the old Coldwater cockpit looking south, three do). One case moves the window so the buffer draws through a mass shift (`massKeep`). Mutation-tested 4 of 4: every box culled, a margin of 0.05 clip units, the unshifted matrix, and culling with the switch off. The far dissolve isn't checked, since its band drops tiles by design. It's about 17 s of CPU alone; the cost is the cold paints, so add a seat only for a case these three don't cover.
- `glLastFrame().massDrawn` is `[vertices the main pass drew, vertices in the buffer]`.

## The dusk blended on the GPU (`RENDER_TUNE.glDuskGPU`)

Built 2026-11-03. The night blend `nb` climbs from 0 to 1 over one game hour, 17:31 to 18:30 at dusk and 05:31 to 06:30 at dawn, and the server sends the hour a game minute at a time. It used to be baked in: `texEpoch` carried `wallTexMixed`'s 64 steps and the kept buffer repacked when `nb` changed, so every minute of that hour re-baked the atlas and repacked the whole mass buffer. Headless that was +70 ms a cab frame (8 million floats) and +140 ms a cockpit frame (13.7 million), once a game minute, which is every 20 to 60 real seconds; in the Modelshop on the reference GPU, a dusk step cost 101 to 255 ms against 38 to 64 ms.

With the switch at 1 the blend moves into the mass shader and the hour costs a uniform:

- **The atlas holds the day bakes and a night page beside it**, at the same rects, as the material page sits beside it (`nightCanvas` in gl/atlas.js, unit 12). The shader mixes them by `uNBTex`, which is `wallTexMixed`'s own step, q / 64. A roof has no hour, so its night is itself.
- **The material page is the full-night page**, and the shader scales its lit coverage (g) by the same step. That's exact: over all 808 pages, every palette, grid state and bare flag, the glass (r) and family (b) channels are identical at day and at night, and no day page has a lit texel.
- **Each vertex carries its night colour and, in `aColorN.w`, its building's own blend**, or -1 for the city's (`uNB`). A building whose power has failed carries its own value, so it stays day-coloured as before. The vertex is 25 floats now.
- **`texEpoch` leaves the hour out** (it's asked for at 0 and the key gets `#d`), and the kept buffer is packed with `nb` null, so neither rebuilds through dusk.
- **It isn't byte-identical, by design.** The canvas blends in 8 bits and the shader in float: the old baked blend is the straight mix of its two ends to within 1.14/255 over 7.9 million texels. On screen, a dusk frame differs on about 4% of pixels by at most 2/255, and noon and night by at most 1/255.
- **Gate:** `npm run gl:duskbuild` ([scripts/shapes/duskbuild.mjs](../../scripts/shapes/duskbuild.mjs)) sweeps a Halcyon cab across 70 game minutes of dusk through the real world pass under a fake WebGL2. With the switch on there must be no mass rebuild and no atlas upload, and the packed vertices must carry night colours and the -1 marker; with it off there must be rebuilds, or the sweep never reached the band. Mutation-tested 2 of 2: the hour back in the epoch, and the buffer packed with the blend baked in. The second draws a frozen picture without rebuilding, which is why the gate reads the vertices too.

## Measuring in the game and on a phone (`__glassBench()`)

The Modelshop benches can't run on a phone, so the game client measures itself three ways (`client/game/js/fps-meter.js`, `glass-bench.js`):

- **The meter.** F3, or tablet Settings → Layout → Perf Meter, which is the only switch on a phone. It shows fps and frame ms, and while a seat paints, its paint CPU ms, `resStep`, the governor, the pacing step, the renderer and `GL_TIER`. Under that, in red, the GL pass's last error (`glLastError()`: where, message, age and the file and line it threw at) and how many WebGL contexts the page has lost (`__glLosses`), so a phone with no console can show why the city isn't drawing. Nothing shows while neither has happened.
- **The seat summary.** Every real paint feeds a 240-sample ring through the tap in `glass-veil.js`, with the meter off. Each ⚑ report carries it as `glass` ([systems-feedback.md](../systems-feedback.md#whats-recorded)).
- **`await __glassBench()`** over Chrome remote DevTools. It measures the seat's own next 60 paints (`frames`), then times each GPU pass with `glPassTimer` over 30 more (`passes: false` skips that). It returns median and p90 paint ms, frame ms, fps, `gpuPassMs`, the dials at start and end, and `still`. It doesn't pose the camera, because the view object lives in the seat's panel, so park first and check `still`. The last result rides along in the next ⚑ report.

Trap: a hidden Browser pane runs rAF at about 1 Hz, so the bench times out (it returns null) and the meter reads 1 fps. Test it in a visible tab.

## Prop shadows (`RENDER_TUNE.glPropShadow`)

Until 2026-10-20 only buildings cast in GLASS 2. The sun map ([gl/shadow.js](../../client/game/js/panels/gl/shadow.js)) holds the mass VAO and nothing else, and only walls read it; a building's shadow on the road was the footprint hull `drawBuildingShadow` lays into the ground mesh (since 2026-12-25 it's [read off the sun map](#building-shadows-on-the-ground-render_tuneglgroundsun)). So lamp posts, signal masts, wires, park and shed solids and people cast nothing.

They now cast from a second depth map, [gl/propshadow.js](../../client/game/js/panels/gl/propshadow.js), read by the walls (context.js), the ground mesh (ground.js) and the tarmac the floor paints (floor.js).

- **Why a second map.** The mass map is drawn again only when the mesh or the sun moves (`sunKept`); a walking person in it would redraw the city every frame. The road doesn't read the mass map either: the building shadows are laid over it afterwards, and it would darken the pavement twice. The prop map has no buildings in it.
- **Why near.** The mass map spans the window: 62 texels a tile from a cab, 28 from an aircraft. A lamp column is 0.016 of a tile across, under a texel. The prop map is fitted to the ground in front of the eye (`propBox`: half-size `near + eyeH·perEye`, centre `ahead` of the eye), so a 2048 map gives 102 texels a tile from a cab, 81 from a free camera at 0.3 and 66 from an aircraft. Fitting the light box to a square of ground spends texels on its diagonal: the first fit (half-size 9 + 14·eyeH) gave a cab only 68. Shadows fade over the box's last tenth rather than stopping on a line.
- **What casts.** Built on the CPU from records the frame already has: solid `p` fans from `bay` and `fauna`, strokes as slabs turned square to the light, people as a 1.75 m × 0.5 m slab. A stroke's world width is its pixel width times its depth over the focal length (emitWire's own sum, inverted), clamped to 0.002–0.016 tiles; a wire drawn at the 1-px floor would otherwise be a plank. The own ship is left out: it has its contact shadow (`OWN_SHADOWS`).
- **The street kit's casters stay on the GPU** (`PROP_SHADOW_TUNE.keep` 2, since 2026-11-11). A kit tile's faces are one array until the tile changes, and what they cast was already worked out once per array (`keptCasters`), but it was still copied into the frame's buffer and sent every frame: 1.4 MB a frame of the prop map's 1.5 MB on a civic street from a cab. `keptGroupsIn` hands the sets that reach the box to a position-only arena (gl/retain.js) instead, each whole, and only the people, wires and loose solids are built and sent. A set across the box's edge now casts whole rather than face by face; the extra faces are clipped or genuinely shade into the box. Civic cab: the prop map's upload 1,424 → 322 KB a frame, the lamp maps' 647 → 300 KB at night. Frames match to 8/255 at noon, morning and night, against a control where the prop shadow moves 822 pixels and the lamp shadow 64 (Halcyon, 23:00). Main-thread CPU barely changes (inside the noise at noon, about 1 ms at night): what goes is bus bandwidth, which an integrated GPU would feel and the reference machine doesn't. `keep` 1 is the old copy and 0 the face-by-face walk.
- **Skip anything below 0.02 of a tile** (`PROP_SHADOW_TUNE.flat`), solid or stroke. Crossing stripes are strokes a hair off the road and kerb tops are solids; both cast acne all over a crossing until this cut.
- **Strength.** On the road, a hull's darkness (`sun.alpha`, 0.34 at most): an umbra measured 30–35% darker at noon. On a wall, `glShadow`'s. Thin casters cover part of a texel and come out fainter. The moon casts when `moonShadow` does, as the hulls do, so a moonlit night moves 0.4% of a cab frame.

Measured 2026-10-20 on Marrow Street (917,909, heading 90, 15:30) with `__street`, the clock and `Math.random` pinned and three paints per sample:

| Seat | Control (0 vs 0) | 0 vs 1 | Caster triangles |
|---|---|---|---|
| cab | 0.00% | 0.77%, all darker | 3,619 |
| free camera, eye 0.3, pitch −30 | 0.02% | 2.01%, all darker | 5,119 |
| aircraft | 0.67% | 0.88% | 7,843 |

GPU, `glPassTimer`: 0.04 ms for the map in a cab; the mass, ground and floor passes didn't measurably change. CPU: 0.3–0.5 ms to build about 5,000 triangles. It's on by default and off in `PHONE_TIER`.

Two traps in measuring it. Leave TAA and the clock as they are and a 0-vs-0 control moves 70% of the frame: the frame shifts by a row between paints, and the diff is horizontal banding over the sky and the dashboard. Pin `performance.now` and seed `Math.random` per paint, and always run the control. And the Modelshop reloads the page whenever a client file changes, so with peers editing, run a measurement in short steps and keep results in `localStorage`.

## Lamp shadows (`RENDER_TUNE.glLampShadow`)

Since 2026-10-31 what stands under a street lamp is out of that lamp's pool on the road. Up to four lamps near the eye each get a 1024 depth map looking straight down ([gl/lampshadow.js](../../client/game/js/panels/gl/lampshadow.js)), and the ground pass (ground.js) takes the shadowed share of each one's pool back out. On by default, off in `PHONE_TIER`, night only.

- **Subtracted, not masked.** The pool loop sums every light in the cell (or the slot list) and can't tell which has a map, so the shader adds every pool as before and then takes away `(1 - lit) × weight` of each mapped lamp's own `poolLight`. That only balances if the lamps come from the list the pool read this frame, which is why `lampShadowFor` in world.js picks from `gridLights || lightList` and nothing else. The sum is clamped at 0 for the fringe the grid didn't bin.
- **Which lamps.** `pickShadowLamps` takes lights at least `minH` (0.12 tiles) up whose pool peak clears `minPeak`, scored by peak over distance in lamp heights. A saturated light pools nothing (`POOL_NEON` 0), so signs and sodium-orange lights never get a map; only white `streetlamp` lights do. The fourth lamp's weight thins as the fifth closes on it, and every lamp thins over the last 30% of `far` (14 tiles), so nothing pops.
- **One caster buffer.** The prop map's casters (posts, masts, wires, park and shed solids, people), built once with no light direction, so each slab is an X of two and casts from any side. Vehicles aren't in it, as they aren't in the prop map. The street kit's casters come from a resident arena of the layer's own, as the prop map's do (`keptGroupsIn`).
- **Plain depth samplers**, as the prop map uses. A `sampler2DShadow` in the road shader would make every road draw illegal without compare-mode textures bound, phones included.
- **Only the road reads it.** Walls, people and solids are lit by lamps through the light grid and still take no lamp shadow.

The Modelshop can't show this unaided: a cell's `sl` (a lit street light) comes live from furniture in `plugins/flight/state.js`, and the baked snapshot `__street` reads has none, so no street lamp is ever drawn there. Patch them in with `cells`: every road tile without a building or mark gets `{ sl: 1 }`. People come from `view.actors` (`{ t, x, y }` in world tiles), and they fade in, so paint a few frames with the clock moving before a pinned measurement.

Measured 2026-10-31 on Marrow Street (917,909, heading 90, 23:00) with lamps patched in and eight people on the pavements, TAA off, clock and RNG pinned, four paints a sample:

| Seat | Control | 0 vs 1 | Pools themselves (`glPool` 0 vs 1) |
|---|---|---|---|
| cab | 0.05% | 0.05% (nothing over the control) | 0.37% |
| free camera, eye 0.5, pitch −50 | 0% | 0.01%, all darker | 8.1% |

So on that street it barely shows, because the pools are dim and narrow and the posts cast away from their own lamp. With `glPool` at 6 the shadows read as long thin lines from the neighbouring posts across the road. GPU, `glPassTimer`: 0.027 ms for the four maps (636 caster triangles); the ground pass didn't measurably change. Judge it in the live game, where people walk under lit lamps.

## Fish shadows (`gl/fish-shadows.js`)

Built 2026-11-03 for boat fishing ([boat-fishing.md](../proposals/boat-fishing.md) §4). A boat seat at anchor or under 2 mph packs one instance a fish (`fish-shadow-scene.js`, 9 floats) onto `FLOOR_STATE.fishShadows`; gl/world.js draws it straight after the sea and the seabed points, with the shifted camera, above water only. No new world-pass option, so `gl:opts` has nothing to allow.

- **It darkens, and the blend says so.** `blendFuncSeparate(ZERO, ONE_MINUS_SRC_COLOR, ZERO, ONE)`: the colour is `dst * (1 - src)` and the target's alpha is left alone. A plain `blendFunc(ZERO, …)` zeroes the alpha under every shadow, and the canvas is composited with it.
- **Not through `linearOut`.** The output is a darkening factor, not a colour, so the shader decodes the factor itself (`glassLin(1 - s)`, from `LINEAR_GLSL`) when `uGlassLinOut` is set. Wrapped, it would decode the darkening amount as if it were a colour.
- **Depth-tested, writing none, pulled 3 cm toward the eye.** The quad sits on the sea's CPU height at its school, which isn't the displaced mesh's to the centimetre; the pull keeps a crest from cutting it and is far too small to show through the hull.
- **No GLASS 1 fallback.** With GLASS 2 off the seat sends nothing at all.
- **Gates:** `scripts/fish/smoke.mjs` holds the instance list against the server's fish; `scripts/client/boatseat-smoke.mjs` checks the seat packs them, and none after dark with the lamp off. Nothing checks the picture: take the boat shot.

## TAA and the floor

The floor ([gl/floor.js](../../client/game/js/panels/gl/floor.js)) is the one jittered-pass layer that doesn't go through `projMatrix`: it casts a ray from `gl_FragCoord` and writes its own `gl_FragDepth`. Until 2026-10-31 it ignored `JITTER`, so with `glTaa` on its depth and the road quads' disagreed by half a pixel of depth slope, more than the ground pass's polygon offset at a low angle, and the road and terrain flickered as the depth test went one way and then the other. It now takes `uJitPx` (the jitter in device pixels) off the fragment position. Measured on a still camera at Marrow Street, the share of the lower frame changing by more than 16/255 between consecutive frames went from 0.7–3% to 0–0.05%. Any new pass that reconstructs position from `gl_FragCoord` and writes depth before the TAA split needs the same offset.

## Measuring the frame (`__glFrame()`)

`__glFrame()` in the Modelshop exists because "what to port next" was answered wrongly three times:

- Hand-picked models pick the answer. Eight chosen names put the 2-D queue at 1,597 faces and called it the biggest item left; one was The Meridian Lobby, whose gargoyles are 44% of all faces the 173 models emit. Across the registry the queue is 861 faces, mean 5 a model, 63 models emitting none.
- A loose resolution dial sheds resolution where the frame is expensive, so a storm measured cheaper than clear sky and night cheaper than day.
- A call count isn't time. `drawSkyline` is 492 of the ~1,800 remaining calls and is two filled 241-point polylines with a median of 0 ms over 200 reps; storm weather is 1,477 calls and doesn't move the frame.

The harness reports a spread because the same seat gave the occluder pre-pass an 8.4 ms cost and a 6.7 ms saving in consecutive runs (which nearly got it deleted). A difference inside the spread isn't a finding.

## Hardware coverage

`glCapabilities()` answers "will this machine run it" from a throwaway context, checked against the WebGL2 standard. The pass needs 12 vertex attributes (guarantee 16) and 22 varying components (guarantee 60), and the mass program samples 13 texture units (guarantee 16).

Trap: the texture page. The guarantee is only `MAX_TEXTURE_SIZE ≥ 2048`, and at `texRes: 2` every surface wants 2048×4096, which on a floor-spec device is a silent `INVALID_VALUE` and a black-textured city. `buildAtlas` takes the device limit and refuses a page that won't fit, dropping to flat palette colours with one warning. Packing balances on the cell rather than the count, bringing the `texRes: 1` worst case to 2048×2048; a typical frame is 256×512.

Other hardware is untested: every number here is one machine with a discrete NVIDIA card, and falling back correctly doesn't mean fast on an integrated GPU. If it measures slower somewhere, try `antialias` in `createGLView` first: the 2-D canvas has no MSAA, so GL buys smoother edges at full-frame cost.

## A pass that didn't draw

The mass is suppressed because the GL pass exists, so a pass that returns nothing leaves floating lights over no buildings. No WebGL2 and a driver removing the context both get there without throwing, so the pass returns null and the flag goes back to 0, as with a throw. The context-lost listener calls `preventDefault` (otherwise the loss is permanent) and `lost()` is checked every frame.

A draw can also be dropped on its own, with only a console warning: "Feedback loop formed between Framebuffer and active Texture" means the program samples a texture that's attached to the framebuffer it's drawing into, and the driver skips the draw. The one found (2026-10-03) was the cabin's room shadow: `shadowPass` in gl/solids.js built its framebuffer before saving the caller's, so on the frame each scene built its map the room drew into its own shadow map and was missing. Save state before building anything. To find the next one, wrap `drawArrays` and friends on `WebGL2RenderingContext.prototype` to call `getError()` after each draw, and on `INVALID_OPERATION` compare each active sampler's bound texture with the draw framebuffer's attachments and keep the stack. Don't query `DEPTH_STENCIL_ATTACHMENT` in that probe: it raises its own error, which the next draw's check then blames on itself.

## Phones (2026-09-28)

Three things in windshield.js exist for phones. None of them runs in the smoke suite, because every DOM stub's `matchMedia` answers false.

- **Phone tier (`GL_TIER`, `PHONE_TIER`).** A coarse pointer on a screen whose short side is under 600 CSS px gets the tier. Both screens of a Galaxy Z Flip 5 qualify (about 412 CSS px). It is decided once at load, because `glMsaa` is a context creation attribute. localStorage `architect_gl_tier` = `full` opts a device back in. It turns off two groups:
  - GPU passes: `glSsao`, `glShadow`, `glPropShadow`, `glMsaa`, `glHdr`, `glCluster` and the six materials switches.
  - Since 2026-10-24, CPU costs, because phone JavaScript runs three to five times slower and the frame is CPU-bound:
    - the card deck for the cloud volume (`glCloudVol: 0`) and no moon shadow pass;
    - the GL window shrinking under load (`govWindowGL: 1`);
    - `lodNear` 14, `glGlowFar` 28 and `glBloomFar` 16;
    - fewer birds (`faunaMeshMax` 240, `birdFacesGL` 60,000);
    - a world backing store capped at 1.5 device pixels a CSS pixel (`dprMax`) and the painted dash at 2 (`dashDprMax`);
    - `glLampShadow` off and `pace30` on;
    - GLASS Lite (`glassLite`), since 2026-11-09: see [GLASS Lite](#glass-lite-render_tuneglasslite-2026-11-09).

  City ink is off on the tier too (`setCelTune`). None of this is measured on a phone yet.
- **A phone's first visit starts on Low** (Settings → Graphics → Quality, since 2026-12-21). With nothing saved yet, main.js applies the Low preset (`GFX_PRESETS` in client/shared/settings.js) and saves it: GLASS Lite, half resolution, no anti-aliasing, reflections, sun shadows, occlusion, bloom, clouds, weather overlay or room blur. The test is GL_TIER's (a coarse pointer, a screen's short side under 600 CSS px). A phone that already has saved settings keeps them, and anything picked afterwards wins.
- **Revival after a lost context.** When the pass turns GL off itself (`glAutoOff`), the next `visibilitychange` to visible sets `RENDER_TUNE.gl` back to 1, at most twice a session (`GL_REVIVE_MAX`). A backgrounded phone tab is the common way to lose a context. The player's own GLASS 2 switch is never overridden, and the world-pass throw inside `drawWorldObjects` (a code fault, not a lost context) still switches GL off for good.
- **`glass:struggling`.** On a coarse-pointer device, a view that keeps its smoothed frame interval above 85 ms for six seconds of painting fires this window event once a session. Gaps over a second (a hidden tab) don't count. main.js answers it once per device with a log line offering `displaymode textgames`. With the renderer on Automatic and GLASS 2 drawing, the watch first switches to GLASS Lite (`glass:lite`, one log line) and keeps watching.

The cockpit's two frame loops (`fsimFrame`, `hudFrame`) are wrappers around `…Body` functions now: a throw is logged once and the loop re-arms, so a bad frame no longer ends the flight.

## Releasing GL scenes (2026-09-17)

Failure paths were handled but nothing was released. A scene owns a context and everything on it (programs, vertex buffer, atlas page, HDR chain, shadow map, mirror target, up to 448 cached textures), and `disposeWindshield` only cleared the 2-D scene, so a closed seat held all of it for the life of the page. Bounded for the three fixed seats; unbounded for the helm, which mints a canvas id per wheelhouse (`helm-chase-<random>`).

The browser caps contexts at 16. Measured: 24 opens made 24 contexts, and from the seventeenth the browser force-lost one per open, oldest first, which is usually the seat being flown or driven. So closing a wheelhouse blacked out the cockpit. At 156 MB a scene (1920×1080, dpr 1: 63 MB MSAA×4 float colour, 24 MB depth, 12 MB shadow map), sixteen resident scenes are ~2.5 GB, enough to crash the browser.

- Dispose calls `loseContext()`, which frees everything in one call; there's no per-object dispose to write and garbage collection isn't a budget. The entry is `glDisposeScene` in world.js via `installGLDispose`, because windshield.js mustn't import gl/.
- `MAX_SCENES = 8` evicts the least-recently-painted scene (not Map insertion order, which would evict the live seat), so a caller that forgets to dispose costs a rebuild.
- Trap: no headless gate reaches a context (every harness installs a GL hook returning null). Measure in the Modelshop with `HTMLCanvasElement.prototype.getContext` patched to count `webgl2` creations and `texImage2D`/`renderbufferStorage` patched to tally bytes. Branch on arity: the 9-argument overload carries width and height, the 6-argument one format and type enums, and reading 6408×5121 as a size reports 2 GB for one frame.

## A lost context, held over (`glHold`, 2026-11-24)

A context lost mid-session is already recovered: `glWorldPass` sees `view.lost()`, disposes the scene and returns null, and the next frame's `sceneGL` makes a new canvas, context and city. What was missing was the gap. The frame that finds the loss draws nothing, and the new scene's first frames draw before its mass is built, so the city vanished for a few seconds and only what the canvas draws (masts, sign frames, rails, lights) stood in the sky.

- `glHoldKeep` copies the frame so far (sky, ground, the city, just after `glBlit`) into a canvas per `GL_ID`, every good frame. `glHoldShow` lays it down on a frame whose pass returned nothing or threw, and on a frame that drew no faces straight after frames that had some (the new scene still baking), without replacing the held copy. The canvas's own lights then paint over it as usual.
- `RENDER_TUNE.glHold` is how long it stands in, 3 seconds; 0 turns it off. A pass that never recovers goes back to showing the gap after that.
- A frame with no faces is only held over when its window has a building in it (`GL_HOLD_BUILT`, 2026-12-30). Step out from under a cloak in open country and there's rightly no mass; held, that was three seconds of a frozen picture of what you'd just left.
- Cost, measured in the game at 669×742: 0.005 ms of CPU and about 0.06 ms of GPU a copy.
- Trap: test it with `WEBGL_lose_context` on `glLastFrame().canvas` in the game, not the route bench. A loss on the bench's shared canvas takes every later route with it until the page reloads.

## Fidelity measurement (`__glFidelity()`)

`__glFidelity()` in the Modelshop measures whether GL looks like the same city (replacing a non-reproducible 6.8–12.7% README figure); 1.0% when written, 4.7% now (see first section).

- It compares one building alone from a fixed seat, because a whole-frame diff measures coverage (GL draws the whole window and lights reach 22 tiles) and would count improvements as error.
- The clock is frozen: two renders of the same empty scene differ by 98,000 pixels (drifting clouds, birds, water).
- Two fixes closed the gap. The far edge staggers: each tile dissolves at its own moment, up to three tiles inside the limit, instead of a whole row at once (one expression, `hazeJitter`, two readers). And a barrel roof carries the painter's own shade (the one self-lighting mass primitive, worst case 3.0%). `flat` is a lighting setting, not a kind, so a barrel stays mass and `gl:mesh` still checks it.
- What's left is `emitFlat`'s hairline stroke, inside the noise.

## Archetypes in the occluder field

A `building_type` without its own model is drawn by the shared biome set (`drawBuilding`, not `drawTypeModel`), and `shapeForModel` returned null for it, so the pre-pass skipped it: `luxtower`, a thirty-storey tower, let contacts, lights and the own ship through. Capture now dispatches on the arm, so archetypes capture through the same primitives, sink and affine solve as the 172 models. `shapes:smoke` holds all eleven to the same two checks (it captures; it's affine at an unseen scale), with the list derived from `BLDG_TYPE_3D`. framecost fell 278,336 → 277,545, with eight fewer `shadowBlur` passes from signs that had drawn through buildings.

## Night lights past `lodNear`

`lodAdorn` sheds lights past `lodNear` because on canvas they're expensive, and a cab's `lodNear` is nine tiles, so the far end of a lit street went dark from a truck. As a depth-tested quad a glow is six vertices, so with the sprite sink installed `glowPool` sheds at a beacon's tier and the window bloom cull opens from 8 to 22 tiles. GL only; with the flag off the ladder is unchanged.

## Adornments on the depth buffer (`RENDER_TUNE.glDeco`)

The **GL adornments** slider; 0 puts it all back. After the lights, Curtain, marquees and world text moved, what remained on canvas were strokes (masts, lattice legs, catwalk rails, guy wires, crane jibs, light-runners on tower corners), a few screen-space billboards (blades, dishes, crosses, a perched buzzard, windsocks) and flat world polygons (helideck markings, forecourt paint, price boards). All still painted on the canvas composited after the city, guarded only by `decoHidden`, which hides a surface only when it's entirely covered, so a blade proud of a roofline drew in full through the building. That caused every "showing through a building" report.

### Strokes

A stroke's screen width can be expressed in a vertex shader: `client/game/js/panels/gl/strokes.js` expands two world endpoints and a pixel width into a quad (as the sprite layer expands a light), six vertices per segment, no texture, one draw call for every wire.

- A baked billboard was tried and removed: `markBillboard` re-bakes per instance per frame (repaint plus `texImage2D`), fine for a few landmarks but below GLASS 1's framerate for parts on ordinary buildings.
- A 0.8 px brace is drawn one device pixel wide at 80% alpha; width is floored at one device pixel and the shortfall goes into alpha, or a lattice breaks into dropouts.
- A neon wire's night `shadowBlur` halo is one more quad, additive and sorted last.
- A core stroke can carry a soft edge: `feather` below 1 fades its sides over that share of the width. A wire leaves it unset and stays hard, and 1 is still the halo's glow profile.

### Rain columns (`RENDER_TUNE.rainColumns`)

Heavy rain seen from a distance: `drawRainColumns` in windshield.js hangs soft grey strokes (`tag: 'raincolumn'`) from the cloud base to the ground across the heavy core of each precip or storm cell, with the foot raked downwind. It's armed beside the world rainbow and spent in the world pass with the sinks open. Being on the depth buffer, a building in front hides a column and a far one is a thin stripe on the horizon.

- Only while something is falling (`field.falling`), never snow, and only for a cell whose strength times `precipScale` clears `RAIN_COL_MIN`.
- Nothing within `RAIN_COL_NEAR` (4 tiles) of the eye, because the drops in the air (gl/rain.js) are the rain there, and nothing past 70 tiles.
- The 2-D virga in `drawVolumetricClouds` is painted over the finished city, so it skips any cell drawn as a column (`RAIN_COL_CELLS`).
- It has to be darker than the sky. The first cut was a mid grey at 0.15 a band: every stroke drew and none showed against a storm overcast.
- Many overlapping bands, not a few spaced ones; spaced out they read as a row of pillars.
- Under water the GL pass empties the stroke list, so a free camera parked on the bay shows none. Judge it from land.
- Gate: `scripts/shapes/raincolumns.mjs` (heavy draws; light, snow, roll-off, out-of-range and switched-off draw none; every band in the core, ground to base, laid over the scene with a soft edge).

### Billboards, fills and recesses

Each part goes to the layer matching its shape, keyed on appearance, never the camera: a screen-space billboard becomes a decal via `cam.unproj` (`emitDecoQuad`), a flat plain-coloured world polygon becomes a decal directly (`emitDecoFill`), a smoke puff becomes a sprite.

- `emitFlat` into the mesh is deliberately not used for some of these: a mesh is captured once per model at a fixed hour and shared by every tile, so a surface whose colour depends on night (a doorway warmer after dark) has no single answer.
- A recessed opening (`slideToPlane`/`emitRecessBay`) was painted as a dark rectangle with the back wall over it. At true depth the back wall is behind the facade and gets hidden, and `draw3DBoxAt` can't leave a hole, so for months it was a per-frame `markBillboard` bake at one depth. A point slid along its own eye ray projects to the same pixel, so each interior corner is slid forward into the gable plane: the picture and live parallax are unchanged, and each layer becomes a flat quad in the facade for `emitDecoFill`, depth-tested per pixel with no bake or upload.
- The layers are staggered about `FACE_EPS` apart (well inside `DECO_PULL`), since collapsing them onto one plane loses their order.
- The 1.4 px frame became three quads (jambs and lintel lying in the wall). Only its outer half was ever visible, and as a stroke `emitWire` needs a real pull to clear the mass it's authored in (a rim on a gable under a barrel roof is inside the roof solid), so four segments drew in front of their own building: 42 leaked points in `glself`, now 0.
- The canvas composite stays as fallback where the solve is degenerate.
- Exception: the regional hangar's lit departure lounge stays on canvas. It sits behind the pavilion's own glass and the mass pass writes depth regardless of alpha, so as a quad it would be hidden by that glass. It uses `markHidden` (spanning the pavilion) rather than a single-point probe, and declares itself via `keptOnCanvas` so the gate can allow that one reason without allowing the eight-thousand-line function it's in.

### Gate: `gl:residue`

`npm run gl:residue` ([scripts/shapes/glresidue.mjs](../../scripts/shapes/glresidue.mjs), in `shapes:smoke` and so the push gate) runs every model arm as a GL frame does (all sinks open, `MASS_OFF` and `FLAT_OFF` set) and tallies what still reaches `FACE_SINK` by the function that queued it. The finished frame can't answer that (origins are gone at flush); earlier guesses blamed and patched the mast and dish while `latticeTower` queued thirty-nine faces. It went from 16 painters and 470 faces to one declared exception.

- The gate is an allow-list of reasons, not function names or a budget (a budget passes a new leak whenever an old one is deleted).
- It needs a real camera: these paths reach the decal layer via `cam.unproj`, which a stub camera lacks, so under a stub the census lists only what's already fixed.

### Clearing the host building

`DECO_LIFT` (0.6 tile) also cleared hosts: a mast at tile centre sits 0.44 behind the front wall, a fire stair is inside its wall, a dish sits among crown boxes. On a depth buffer the host wins and the part vanishes (The Dynamo lost its whole external fire stair). So these paths apply the caller's lift through `cam.unproj`, sliding along the view ray: the projection stays bit-for-bit and only depth moves. That's well under the ~1 tile to any building in front, so wires go behind real buildings per pixel.

### Horizontal paint

The Solenne's sky pad markings (aiming circle, touchdown ring, H), lifted 0.6 tiles, showed from the street four tiles away, far below the deck. On the depth buffer the markings sit just above their slab and it hides them; above the pad both renderers agree pixel for pixel. Consequence: no GLASS seat can see a very tall tower's pad markings, because the optical axis is horizontal and the roof leaves the frame before the eye rises above it. Pilot guidance is `drawRoofPadCatch`, separate and unaffected.

### Bakes

A bake mustn't repeat the quad's transform. The Dynamo's wind wheel is raked (`sq`) and its quad is already `R` by `R · sq`; a texture also drawn squashed came out at 0.38 height, nine vanes reduced to a few spokes and the rim clipped. The texture says what a thing looks like; the quad does all the placing.

### Pixel measurement (`__glLeak()`)

Behind thirty-storey towers every model reports zero leak, correctly, since `decoHidden` handles full coverage. The bug is partial coverage, so the wall is a nine-storey warehouse with a taller subject. Twelve models, night and day: 2,700 leaked pixels with adornments on canvas, 588 on the depth buffer, over a noise floor of 648 (Halcyon Towers 400 → 16, the Solenne 367 → 56, The Green Room 194 → 8).

- Settle the clock, don't just freeze it: `fadeLights` ramps over elapsed time, so under a frozen clock no light reaches its slot (one model read 24, 14, 37 on three runs).
- Pin `Math.random`: GLASS throws a meteor on a random timer, and settling the fade advances it.
- The harness prints its noise floor rather than subtracting it; the same map rendered twice differs by a few pixels along the wall's roofline (cause unknown), and a leak inside that isn't a finding.

Frame cost is inside the spread (one sweep read a cab frame 2.6 → 1.9 and 3.2 → 2.2 ms, the next the reverse), so it costs nothing measurable, as expected when two dozen light-runner queue entries each setting `shadowBlur` become two dozen quads in one draw call. A dense night cab frame carries 2,086 strokes, 42 decals and 396 lights on the GPU that were 2-D faces.

## Lights as sprites

Every GLASS light is a world point, screen-pixel radius, colour and alpha, so `client/game/js/panels/gl/sprites.js` draws `glowPool`, `drawCityBloom` and `blinkLight` as depth-tested quads and the occlusion probe isn't used (it was `decoHidden` against a rasterised field with hand-picked bias, shrink and grow, the bug this plan started from).

- The radius is passed in, never re-derived: the same `clamp(k / f, lo, hi)` the painter computes, so retuning one renderer can't desync them. The quad is expanded in the vertex shader.
- A light writes no depth (otherwise two glows on one wall cut holes in each other).
- Additive lights sort to the end of the buffer (a bloom adds, a ground glow lays over; swapping them turns a lit window into a grey smear).
- A light is nudged toward the camera in clip z, since it sits on its surface and would z-fight (the job `DECO_LIFT` does by sorting).

Night cab frame: 9.6 → 7.2 ms, 2,458 faces and 44 lights on the GPU. Lights are cheap to author, though only 14 models are dark. See tools/modelshop/README.md.

## Pixel sizes are device pixels (`npm run gl:dprsize`)

Lights, strokes and billboards size themselves in pixels and convert with `2.0 / uViewport` against the canvas viewport, so producers must scale by `_frameDpr`. `pushLight` and `pushStroke` did; all four billboard producers didn't, so every landmark, scatter species, rooftop marquee neon and air contact rendered at `1/dpr` size.

- It isn't only a hidpi bug: the ratio is `baseDpr × st.resStep` and `resStep` is the adaptive frame-time dial, so the South Gate grew and shrank between screenshots of a parked helicopter. The `dials` harness shows a 14→48→14 ms ramp visiting 0.6/0.7/0.8/0.9/1, a 1.67× swing.
- Trap: it's exactly zero at dpr 1, which every headless harness (`dom-stub` sets `devicePixelRatio: 1`) and every Modelshop scene uses (the same trap as the camera matrix built in canvas units). Sweep ratios.
- The bake canvas must also rasterise at `_frameDpr`, or the landmark is the right size but soft: `markBillboard` and `bakeContacts` do; their size guards stay on the CSS box (a fact about the view, not the display).
- One funnel, `pushBillboard`, instead of four producers.
- ⚠ **A card is also pixels at the lens its build was made at.** On foot and from a window the street is built about ten times a second and redrawn in between with the newest camera, so through a zoom everything grew but the cards, which held their size and jumped at each build. It was the South Gate, the biggest card in view (2026-12-28). A build keeps its focal length (`splitKeep`, `fl`), and a redraw's camera carries the change as `zoomK`, which `gl/billboards.js` sizes every card by. `park-trees.mjs` checks it.
- `drawMarquee`'s push is unreachable and is a stated exception in the gate: `bldgStyle` only returns arch `marquee` for bt bar/club/casino, a present bt always takes the table over the biome, and all three have `TYPE_MODEL` arms, so `modelFor` answers first and `drawBuilding`'s `case 'marquee'` never runs.

## Road fading

Same dial. Road geometry is world-space and dpr-independent, so what changes is how many device pixels a thin kerb or lane marking covers, and under MSAA a sub-pixel quad draws fainter. From an aerial seat across the dial's range, road quads under one device pixel go 23.3% → 33.7% and mean coverage 0.609 → 0.504. The note at `resStep` predicted it ("the road blinking between light levels"); `deadbandStep` stopped dithering but not the shift when load changes. The kerb solve is floored at half a device pixel of half-width, so a kerb is never thinner than a pixel (a no-op at dpr ≥ 2/3, so it only widens kerbs about to vanish). Lane markings are authored world widths and still shrink, correctly.

## Building power outages

Severe storms fault individual junction boxes (building feeds, not the hardened central plant), so the server has always produced per-building blackouts. `pw` reached the client and traffic signals read it (streetlights read `sl`), but buildings ignored it and kept windows, neon, blades, blooms and rooftop ads lit.

### The wire

`pw` is 1 powered, 2 browning out, 0 dark, with `em` and `og` qualifying 0. `overloaded` used to collapse into 0, which was wrong: `applyPowerLightEffects` keeps cheap fixtures on in a brownout, sheds expensive ones and holds streetlights up as infrastructure, so a browning-out junction went dark in the windscreen while the room said lights were flickering. `pw === 0` keeps its old meaning, so the signal test needed no change.

`og` exempts whole regions. Deadwater is dark by construction (4,836 orphan `power_zones` rows, one per tile, no generator) and so is the Under, and every light there is flame, oil or carbide; treated as an outage it would black out the Null's powerhouse. `getZoneOnGrid` distinguishes a failed feed from a connection that never existed (identical to the sim, opposite from a cockpit). A dead generator (out of fuel, smashed, storm-faulted) still counts as a real blackout.

### Two renderer states

`POWER_DUTY` scales what a building emits; `POWER_WIN` says what the rooms behind the glass are doing and is baked into the wall texture, since lit windows are texture. Set only the first and a dark building keeps its lit windows (most of the bug); only the second and the neon stays on. Both are per-tile frame state armed by the world pass (the `ADORN_TIER` idiom) rather than an argument threaded through `drawTypeModel` → `drawTypeModelArm` → 170-odd cases that new arms would forget.

- Only the night bake varies (unpowered buildings look normal at noon), so the day texture is shared and the GL atlas stays one entry per palette.
- Trap: `flatWallCol` takes the variant too. It paints walls too small to blit a texture onto; without it a blacked-out tower is dark up close and lights up as you fly away.
- Scale once, where the alpha is owned. Guards in `glowPool`, `blinkLight`, `groundLamp` and `lightBeam` left 526 leaks on the first census, because `pushLight` has a dozen direct callers (a stack's ember, a steam plume lit from below, a rooftop helideck's perimeter ring). Emitters only switch off; dimming is one line in `pushLight`, since otherwise `lightBeam` → `glowPool` → `pushLight` applies it three times.
- The gate mustn't go in `pushStroke`, which carries structure too: masts, lattice legs and catwalk rails would vanish with the neon (1,859 structural strokes stand in a blackout, and the gate asserts it).
- A dead sign is a painted board, never deleted (the streetlight's rule): `neonBlade`, `marqueeBand` and `bakeSignText` take `powerNight`, which is idempotent rather than a factor so a chain of calls can't halve it repeatedly.
- The 2-D painter needs `POWER_NB`. A dark building's arm runs at `night: 0` (the only way to reach the lit-trim decisions 170 arms make privately), and `draw3DBoxAt` derives its texture blend from that argument, so without `POWER_NB` the wall gets the day texture, paler than the lit buildings beside it.
- GLASS 2 gets the light half free and needs an atlas variant per dark palette, never for roofs (no windows, and doubling roof entries on a page with a hard device ceiling drops the city to flat colours). The mesh is memoised per model and shared by tiles, so the group may disagree with the frame about `nb`: the variant rides the group and `rectOf` takes it.
- `windowKey` includes grid state (its only term that isn't a property of the building); without it the blackout appears only at the next buffer rebuild.

### Gate and measurement

`npm run gl:power` ([scripts/shapes/power.mjs](../../scripts/shapes/power.mjs), in the `pretest:regress` chain and in `shapes:smoke`, per the two-lists warning): 61 claims over 267 models, mutation-tested 13 of 13. It reads the GLASS 2 hop chain from source with comments blanked first; two mutants survived a raw scan because the gate's own comments named the identifiers.

The picture is `__glPower()` / `__powerShot()` in the Modelshop (no harness reaches a GL draw call). Cab seat, 640×360, 23:00, 9,312 wall pixels: control 0%, brownout 8.0%, dark 21.6%, emergency 25.3%, off-grid 0% (the exemption), emergency vs dark 10.2% at worst 37. At 13:00 every state matches the control, by design.

- The emergency circuit first used an occupancy of 0.06, which came out one pane per facade, so `dark` and `emergency` both read 90.8% / worst 60. More scattered rooms would read as a brownout, so it's a column instead: the stair lit at every landing.
- Named models paint their own facades and never reach the shared biome wall texture holding the window grid, so a scene of only named models read the pair byte-identical. The scene now includes plain `bt` buildings; the named ones are still the only ones with neon, blades and lettering.
- Compare the emergency pair with each other, never with the lit street, or both land on the same figure to a tenth of a per cent.

Traps:

- `wallTex`'s bake closure binds `w` to the palette RGB three hundred lines up, so a mode read through that name compares an array to a small integer, every branch takes the ordinary arm, and a blackout bakes a fully lit facade while every counter reports success.
- `type:noodle_bar` emits 0 strokes on its first run and 4 thereafter (a cold shape/kit cache), so comparing a model's first two runs measures the cache.

## Point lights on walls

The same list the sprite layer draws is fed to the mass shader as point lights (`RENDER_TUNE.glLights`, 0 turns it off), so a neon sign washes the facade it's bolted to. Nothing new is authored or collected. The term is added after the key shading, so a frame with no lights is unchanged.

- **Reach comes from brightness, not bloom size.** A sprite's radius is `clamp(k / f, lo, hi)`, a clamped screen size chosen so a halo looks right. Converting it back through the projection gave every sign about half a tile of reach and moved 0 pixels on a building lit by two neon signs.
- **The diffuse term is wrapped.** The commonest light is mounted flush on its wall, so the wall-to-light direction is nearly perpendicular to the normal and a pure cosine is ~0: straight Lambert moved 0.4% of wall pixels in a dense night frame, wrap 0.5 moved 1.7%. `wrap` then came down 0.6 → 0.35 because a wrapped diffuse lights faces turned away from the light, so an external camera sees walls glowing from a source round the other side (reported as "influenced by the external camera view at certain angles"). At a fixed gain, wrap 0 costs the cab 4.2 points of coverage and the air seat 7.4.
- ⚠ **Only a sprite tagged `streetlamp`, or bright saturated neon, lights a wall** (`LIGHT_TUNE.srcGate` in gl/world.js). An untagged `glowPool` is a pale ball in the air in front of a black wall. Tag it, and put it at a fitting you can see.
- **It's scaled by the night**, because signage is drawn by day too: without that, a shopfront showed a pink cast over 19,000 pixels of its own wall at noon.
- `__glLights()` in the Modelshop measures it: 16.9% of wall pixels moved on a dense night cab frame, 12.8% from the air, 0.3% by day, cost inside this machine's noise.
- **Solids lift, they never add.** `gl/solids.js` (your aircraft, parked aircraft, the depot shed, the lock) takes the same list through `lamp` and `rl`, and uses the wall lift's rule: the lamps lift the night-dimmed colour back toward the undimmed one, tinted by the lamp and capped at 1. Until 2026-10-04 it added each lamp's colour, with no albedo and no ceiling. A lamp reaches about three tiles and an aircraft is a tenth of one, so every lamp in range lights the whole hull at once; the half-dozen runway and taxiway lights round a parked helicopter at Coldwater Regional took it past white and into the bloom (13,838 near-white pixels in one frame, 69 after). No gate covers it, because headless gates never draw. Check it with `__street` from an external seat at 23:00, with `LIGHT_TUNE.rise`/`fall` at 0 if the clock is frozen, or no light reaches its slot.

### Gain history

- Until 2026-09-11 that row read 43 / 23.5 / 0. The gain was cut 1.5 → 0.45 because the wash drowned the buildings. The harness had reported 0.0% at every sweep setting since `fadeLights` shipped. The gain went to 0.70 on the sweep's knee and back to 0.45 by eye in the game: `litPct` and `worst` measure distance from saturating a wall, and the complaint ("the wash effect is too dramatic") was that it read as a light show, which no column measures.
- A sweep row named as a multiple and written as an absolute goes out of date silently: `gain x1.5` held a literal 2.25. Gain rows are named by value now.
- 2026-09-12, 0.45 → 0.18: the wash is additive per light with no ceiling, and the city kept gaining emissive surfaces (neon tone pass, window ribbons, roof armatures, corner blades, lamp posts, 84 lettered signboards), so an unchanged gain grows brighter as frontage gets denser. Four of the twelve slots can land within half a tile on one facade. Flattening starts between 0.20 and 0.30.
- The same change split `wet` out of `gain`, because `rgbRaw` (what a wet road reflects) was scaled by the same knob and cutting the wall wash would have dimmed rainy-street reflections to 40%. `wet` keeps 0.45. Sweep rows now bracket the shipping value on both sides.

### Reach (2026-09-17)

Reported as "can we make signs have a bloom and that be the wash light instead of it affecting an entire building". In city units a storey is `FLOOR_Z × bldgH × bldgStretch` ≈ 0.196 tiles, a building 0.76 tiles wide, and an ordinary neon reached `minR + span·√I` ≈ 3.06 tiles: fifteen storeys up and four buildings across. The earlier cuts were the gain being turned down to compensate for a block-sized light. The wall now takes a share of the reach (`wallR` 0.32, about a tile) with a falloff exponent (`focus` 3; 2 is the term that shipped), and the gain is 2.5.

- Trap: `r` has three readers: this wash, and the wet road in both `ground.js` and `floor.js`, where it's the length of a neon streak and was swept at those numbers. `minR`/`span` keep their values, the road reads `r`, the wall reads a new `rw`.
- `washK` exists because a lit facade is an area source: `facadeGlow` tags its lights `wash`, and tightening them would have deleted `glWash`. They keep their own share, with `washK × gain` pinned to the 0.18 they were tuned at. Move one and you must move the other.
- 0.18 → 2.5 isn't a typo. A first try at 0.55 measured as 6% of the light the wash had been laying down, because a gain only means something against the area it's spread over. The shipping row was swept over wallR × focus × gain against the old wash: area 0.31×, peak 1.56×, energy 0.34×, zero pixels blown to white. The last column is the limit: every row above gain 2.5 at this reach starts whitening the middle of the pool, and a pink sign has to lay pink on its wall.
- `glHdr` stops a hot core clipping, but the tonemap still has to bring it back, and a core that arrives desaturated stays that way.
- Trap: `__glLights()`'s cab seat reads 0.0% for this. Measure `gain: 0` against the setting under test. Toggling `RENDER_TUNE.glLights` runs `g.litW.clear()` and restarts every light at weight 0 under a frozen clock, which looks like the feature being off (same class as the `settleFade` bug).

## Materials

`RENDER_TUNE.glMat` (0 puts the city on one BRDF); `glBump` is the relief half. Sixteen material families already decided what a wall looks like; none decided how it responds to light: brick, copper, glass and timber all used one half-Lambert key and two overlay tints, which is why metal never read as metal. Metal is view dependence (a reflection in its own hue), wood is its absence, frost is it blurred; none is expressible as albedo, and the fragment shader had no eye position. It has one now (`eyePos` in camera.js, solved for the point `viewMatrix` sends to the origin, asserted by `gl:parity` at 972 cameras including under pitch) and a five-column table per family, authored in windshield.js beside the painters.

The plan for linear colour, a GGX highlight, a prefiltered environment and per-texel material data is [glass-materials.md](../proposals/glass-materials.md).

### The material page (`RENDER_TUNE.glMatPage`)

On by default since 2026-10-18 (off on the phone tier). On, the atlas gets a twin page at the same rects (unit 4): r glass coverage, g lit coverage, b 1 + the family of the tile's non-glass texels, with b = 0 meaning the page says nothing. The six skins with windows have a page (102 palettes: the default facade, the shopfront, curtain glass, the Spire, the Meridian, the pump); everything else falls back to its face's family and the brightness guess in the night dim. Four traps:

- The page and the albedo share each skin's layout and lit test (`paneLit`, `curtainGrid`, `spireLayout` and the rest beside `wallTex`). Don't write a second loop: a page one texel off shades a stripe of wall as glass.
- b is constant across a tile. The page is minified with LINEAR filtering, and a blend of two family indices is a third, unrelated family. Glass is r, mixed by the shader; never a second family in b.
- b is an index, so the dusk page is painted with g scaled, never blended on a canvas, which could round b.
- Unit 4 is bound on every draw, to the page or to null. A sampler reads whatever its unit holds, branch or no branch, and a render target left there is a dropped draw (see "A pass that didn't draw").

### The layers as you walk

With `RENDER_TUNE.glAtlasArray` on (every desktop), each surface is a layer of a texture array and the packed page is only what the layers are copied from. Since 2026-12-29:

- **A new surface goes up on a small page of its own** (`buildAtlas(ft)` in gl/world.js), and only its layers are filled. The whole page used to be uploaded again for one new shop: 50 ms in the frame, and 77 ms with sharp walls on it. It's 0.2 to 2.5 ms now, and up to about 60 ms where a jump brings in fifty or more at once.
- **A new anchor keeps the layers.** Every nine tiles or so the mass is packed again whole, and the page was rebuilt with it. Layers don't move, so they stay.
- **Layers the window has left are dropped by a full rebuild**, which comes when they'd pass a quarter of what the window needs, plus 32.
- **An array that runs out of layers is copied into a bigger one on the GPU** (`copyLayers` in gl/core/texture-array.js).
- **The 2-D pages are freed once the last layer is filled**, on the GPU and as canvases. ⚠ So whatever adds a layer uploads a page first, and an append's page holds the new surfaces only: `setAtlasLayers` never reads it for a layer before `from`.
- ⚠ Nothing is appended while `g.layerJob` is still filling a build, or the layers it hadn't reached would stay empty.

To check a change here, compare the layers and not the picture, which moves: hash every layer of all four arrays after a walk, build the same place whole (toggle `wallSharp`), and every hash of the second has to be in the first.

### Materials on a flat face: three that surprise

Found on Golden Goose Gardens (2026-12-25), whose walls are laid by `glass/dress-kit.js`: brick panels, reveals and trim for a building modelled in constants.

- `lit: 'glass'` on a flat face is a tower's curtain wall, with an office behind every pane and one in five lit. A window with a light behind it is `lit: 'tile'`, with a night fill brighter than its day fill.
- `lit: 'brass'` is nearly all reflection, so on a wall in its own shade, under a blue sky, gold turns green. Gilt there is `lit: 'pump'`.
- A wall palette is painted for one tile on one wall. Laid many times over, anything painted once in it (soot, a window, a vein in the marble) becomes a pattern.

### Linear light (`RENDER_TUNE.glLinear`)

Level 1 by default since 2026-10-18 (0 on the phone tier); 1 makes the float target linear, 2 also lights the city's own shader, the floor and the ground in linear (gl/colour.js, and stage 2 of [glass-materials.md](../proposals/glass-materials.md)). Traps:

- A layer that shades in linear splices `LIN_IN_GLSL` from gl/colour.js for `uLinIn` and `lf`, never a copy, sends `applyLinOut(gl, prog, linIn ? 0 : LIN.out)`, and gates the flag on `LIN.out` as well as the level, or the mirror's 8-bit pass gets linear values. `gl:colour` checks all of that for each converted layer; add a new one to its `CONVERTED` list. The floor and the ground take the level from world.js (`linear` on their options), since neither gets the city's draw options.
- The floor and the ground keep their mixes on display values at level 2 and decode once where the chain of mixes ends: the floor after the aerial wash, the ground after the lamp pool. Only what comes after is linear (the floor's wet and neon reflections, prop shadow and fog; the ground's light shaft). Moving the decode earlier, or adding a display-tuned term after it, changes the level 2 picture.

- Only the float target is ever linear. Eight bits of linear light band in the darks, so the mirror buffer, the room drawn alone, the sky pass and every 8-bit intermediate keep display values. A new pass that binds its own target sets `LIN.out` for it.
- A new fragment shader that draws into the float target goes through `linearOut` and calls `applyLinOut` after `useProgram`, or at level 1 it is the one layer still blending in display values.
- A factor tuned on display values is not the same factor in linear light. A darkening multiplier k becomes about k^2.2 (`lf` in the city shader). A mix toward a colour has no linear twin, so at level 2 the overlays, the lamp lift and the fog encode, mix as before and decode. The bloom and the composite curve encode first at any linear level. A new term tuned by eye needs the same treatment, or level 2 drifts from level 0 again.
- Additive halos can't be matched one layer at a time: in linear light the same addition lifts a dark pixel more than a bright one, and a shader can't see what is behind it. Their lighter edges at linear levels are accepted (2026-10-04), so don't "fix" them with a per-layer decode.

### Sky reflections and the GGX highlight (`RENDER_TUNE.glEnvCube`, `glGGX`)

Both on by default since 2026-10-18 (off on the phone tier). `glEnvCube` reflects a cube of the sky (gl/envcube.js) instead of the two-colour gradient, blurred by roughness; `glGGX` swaps the Phong highlight for a GGX lobe with the same peak. Traps:

- The sky has one definition, `SKY_DIR_GLSL` in gl/sky.js, used by the sky pass and the cube. Change the sky there, or the glass reflects a different sky from the one above it.
- The one deliberate difference is the glow right round the sun. The sky pass passes `SUN_LOBE_SKY` (about 2° to half strength) and the cube `SUN_LOBE_CUBE` (about 6°), because at 32 texels a face the cube can't hold a 2° lobe without it flickering between texels. The old 6° lobe in the sky clipped to a white disc twenty times the sun's size.
- Unit 5 is a cube unit, bound on every draw to the cube or to null. Pointing a 2-D sampler at unit 5 in the city's program is a draw error.
- The cube rebuilds only when its rounded inputs change (`keyOf` in envcube.js). A new input to the sky needs adding to the key, or the reflection keeps the old sky.
- Its levels are a box filter, fine for a smooth sky. Anything sharp moved into the cube (the skyline) would want a per-level blur.

### The surface page (`RENDER_TUNE.glSurfPage`)

On by default since 2026-10-18 (off on the phone tier). A third atlas page (unit 6): r height, g a roughness scale, b = 255 where it speaks. Every wall and roof surface has one (`wallSurf`, `roofSurf`) except the four speckled facades with no `FACADE_MAT` entry; the relief reads height there instead of brightness. Traps:

- A painter and its height twin share their geometry through the generators above `matGrain` (materials) and above `wallTex` (skins and roofs). Change where a joint falls there, not in the painter, or the relief embosses the brick and leaves the mortar flat.
- A new painter or skin needs a twin in `surfOf` or `SURF_TWIN`. `wallTexSmoke` fails a surface without one; without that check it would quietly read brightness again.
- A stain (lichen, rust, verdigris, moss) goes down with `surfRougher`, which adds to g alone. Painted with `surfPut`, it would overwrite the height and fill the joints under it.
- A roof page is per kind of deck, not per palette. A deck that starts reading its palette for geometry needs its own key.
- Height is per palette and resolution, never per hour or grid state. Don't key `wallSurf` on the dusk step.
- Magnified LINEAR, unlike the atlas and the material page. Height is a field; NEAREST makes every joint a cliff.
- `glHeightGain` (0.33) converts height to the relief's units. A new twin with bigger height steps reads as deeper relief at the same gain.


- **The family is derived.** Palette keys already resolve to a family through `wallMaterialOf`, so 284 keys and 8,223 mass faces over 173 models got a response with no content change. The index is resolved once per model beside `texKey`, never per vertex.
- Trap: an index out of range is undefined behaviour in GLSL ES. On this driver it reads zeros, gloss 0 gives `pow(x, 0.0)` = 1.0, a full mirror, with nothing logged. `npm run gl:mat` is the only check for this (`gl:mesh` compares geometry, `gl:glsl` names; both pass with every building pointing at family 41).
- **The environment comes off the reflected ray, never the normal.** Every facade is vertical, so a blend off `n` is one flat tint. The reflection gives sky at a tower's foot and ground at its top, which is what stopped the Solenne being a pale wash.
- **A specular lobe on a flat box just lightens the wall**, since each face has one normal. At `(0.35 + 0.65·metal)` a cab frame moved 23.7% of wall pixels and The Forge came back uniformly brighter. At `(0.15 + 0.30·metal)` it's 8.4%; the relief, which varies per texel, carries the material read.
- **Relief must happen before the key term.** It recovers a normal map from the albedo's luminance gradient (no second atlas page, no painter changed). First written inside the material block, it perturbed a normal `lit` had already used, so it reached reflection and specular but not diffuse, where mortar joints and plate laps show (25.2% without, 24.1% with: inside the noise).
- **Measure a term against the frame it's added to.** Relief brightens and darkens, so against the no-material frame some touched pixels land back near baseline and the count drops while the picture changes. `__glMaterials()` carries a second baseline.
- Measured: 8.4% of wall pixels at a noon cab, 14.5% from the air, 0.3% at night; relief 0.3% / 2.0% (mean 11.5, worst 79 of 255 on joints, laps and rivet lines); off-building 0.00–0.01%; cost inside the run-to-run spread at every seat.
- It's a daylight feature by arithmetic: at night both ends of the environment gradient are night sky and the sun highlight is gone. Neon deliberately doesn't light it; the wall wash is diffuse-only by a decision recorded in the shader.
- **Frosted glass is a material row, not a grab pass.** Every glazed surface is an opaque skin over a solid box, so there's nothing behind it to refract, and the GL buffer holds no sky (still painted in 2-D). Frost from outside is a wide exponent beside a big sheen. Its one home was `ty_clone_vat`, moved out of `PLATE_WALL`: its own palette comment calls it "dark glowing vat glass" and it was painted as riveted steel.

### Chrome and frost families

`ty_hf_chrome` and its neighbours sat in `PLAIN_WALL` (seamless clad panel, flat fill), whose BRDF row is `metal: 0.00` with no environment term, so they read as pale render at any RGB. `CHROME_WALL` is new, and `FROST_WALL` went from one key to three.

- `matChrome` paints the reflected world into the albedo: sky above, ground below, a hard dark horizon line. A lobe can't say that (a texture has no eye), so `gl/context.js` puts the sun on top.
- It tiles, which is how a mirrored curtain wall looks: each panel holds its own copy of the skyline and the joints stop the repeat reading as banding.
- Its `bump` is near zero for `lattice`'s reason: relief reads the albedo gradient as geometry, and the biggest gradient here is the horizon, which would emboss a ridge across every panel.
- A new family rather than retuning `PLAIN_WALL`, which carries 40 keys (soffits, painted kerbs, kiosk flanks, lighthouse shells, crane bodies); `metal: 0.88` there would chrome every kerb in Coldwater.
- Trap: `MAT_ORDER` is appended only. The index rides in the vertex buffer, so an insertion renumbers the city (19 → 20, against a shader array of 24).
- Trap: a drum in a frost (or any `DRUM_MAT`) palette can't glow after dark. It takes the family's texture on the GPU, and a textured face ignores the night capture's colour, so it keeps its day look at midnight. The clone facility's vats (2026-10) use a plain key, `ty_clone_wall`, with a `litStyle(..., 'frost')` style: lit as frost by day, and a bright night albedo above the night-dim cutoff, so they glow.
- `FROST_WALL` had held one key, making it a coolant tank rather than a material; etched glass is what a nightclub's dance hall and a couture vitrine are lit through.

### Curtain glass (`RENDER_TUNE.glCurtain`, 2026-11-29)

On by default, off on the phone tier, and it needs `glMat`. Every solid upright face of the glass family (a box in a `GLASS_WALL` palette, and a glazed drum from `hfGlass`) is drawn per pixel by [gl/core/glsl/curtain.js](../../client/game/js/panels/gl/core/glsl/curtain.js) instead of from its atlas tile. The tile was 16 by 32 texels for five storeys with its reflection painted in, and a drum had no grid at all, so the towers read as grey-blue boxes and flat drums.

- The grid comes from the face's own edges (`faceEdges`, the bevel's distances) and the ruler's storey (`STOREY_TILES`): whole panes of about 1.55 m across a face, so a mullion lands on every corner, and a slab cover, a spandrel band and a transom in every storey. A tapered facet has no edges and takes the world position along the face. Floors line up across a building's faces because they're cut from world z.
- Each pane has its own tilt, bow, tint and reflectance off a hash of its column, storey and the face's corner, so one reflection breaks into a pane-by-pane mosaic and the sun catches some sheets and not others.
- The reflection is the existing cube and skyline strip, at a coated-glass F0 of about 0.4 rising to a mirror at grazing (not the glass row's own F0, which was tuned over an atlas with the sky painted in). The reflected skyline varies block to block by bearing and takes some sky light by day.
- Behind each vision pane is an office, found by intersecting the view ray with the room's floor, ceiling, side and back walls (interior mapping). Lights go on by zone, four panes by a storey, warm, neutral or cool by the zone, with blinds here and there; the lit share follows `night` (about half by day, seven in ten at dusk, under half at night), not the dusk blend, which is still near 0 at dusk. It's added after the night dim, weighted by what the glass doesn't reflect. A building whose power is off has its own blend at 0 and its offices dark (`vNbK`).
- Two distances: past about a pixel a pane, the frame, tilt and room detail go to their averages and the room isn't traced; the lit zones hold until a zone is under a pixel, which keeps a far tower's lit floors at night.
- Traps: it's the one call of `curtainAt`, for the D3D inlining crash, and it runs behind a per-fragment branch, so it takes no derivatives; `main()` hands it the world position's. The frame shades as `metal` (`uFrameMat`) and the glass as `glass`, through the rows that were there. `glCurtain` is on the install.js allowlist (`glopts` fails it otherwise).
- Measured 2026-11-29 on an RTX 2070 Super in headless Edge (D3D11), `__benchRoute`, median of three runs alternating off and on. It's shader work only, so CPU didn't move. The mass pass, ms a frame, off → on:

  | route | Lite | Full |
  |---|---|---|
  | halcyon-cab | 3.22 → 3.20 | 2.75 → 2.92 |
  | halcyon-cab-night | 3.39 → 3.34 | 3.21 → 3.46 |
  | halcyon-air | 5.21 → 5.31 | 4.60 → 4.80 |

  Whole-frame GPU medians moved by less than their run-to-run spread (about a millisecond). Before the room was skipped on sub-pixel panes, the air route cost +0.5 ms on the mass pass. No weak-GPU number exists yet; SwiftShader has no timer query, so it can't give one.

### Ordinary windows (`RENDER_TUNE.glPane`, 2026-12-24)

On by default, off on the phone tier, and it needs `glMat`. The glass of every `windowBay` (a flat's window, a shopfront, a street door) is drawn per pixel by [gl/core/glsl/pane.js](../../client/game/js/panels/gl/core/glsl/pane.js): it reflects the street, and a room is found behind it by interior mapping, as curtain glass finds its offices. It was one flat colour by day and another by night. The frame, sill, glazing bars and a door's leaves are still geometry, drawn over it.

- What's behind the glass is the face's `flat` value: 3 a home (curtains, a blind or neither, and furniture), 4 a shop (shelves, a counter, a window display), 5 a hall, 6 an eatery (a bar, tables, hanging lamps), 7 an empty unit. `windowBay` picks a door's hall, a wide sheet at pavement height as a shop, and a home for the rest. A part's `room` (`home`, `shop`, `hall`, `eatery`, `empty`) says otherwise, and `room: 0` keeps the flat fill, for a picture hung behind the glass (`flashWindow`). Off, a `flat` of 3 and up is the old fill, so the switch needs no rebuild.
- The bay's own `glow` is still the lamp: its colour after dark tints the room, and a dark one is a room with nobody in. `vGlow` carries it at every hour. A building whose power is off goes dark.
- The seed is one number a pane, from its middle and its building's tile (`paneSeed` in gl/context.js), and rides in the UV, which glass has no texture to spend it on. One shared model has different rooms on every tile.
- It adds no sampler and no vertex attribute. The mass shader is at WebGL2's 16 samplers.
- Past about half a metre a pixel, the room isn't traced and goes to its average, still lit or dark.
- Trap: a pane is shaded, so its corners go counter-clockwise seen from outside. Flat fills never needed that, and every flank and back window in the city was wound to face into the building; they came out black until `windowBay` turned them.
- Trap: the pane's kind is in the mesh, so a change to it, or to a `room`, needs a Lite re-bake.
- It isn't on a window an arm draws by hand with `detailQuad`; only `windowBay` calls it. Pass `pane` in the quad's options to give another drawer the same glass.
- Measured 2026-12-25 at 1920 by 1080 on the held `marrow-foot-game` view, Lite, `abGpu` alternating off and on, 96 frames each: the mass pass was 3.79 ms off and 3.77 on. The facade program's first cold compile went from about 2.5 s to 4.5 s (one run on a busy machine). The Lite files didn't change size.
- An authored `glowPool` that hangs in front of a `windowBay` (`overGlass`) draws nothing by day and an eighth of its strength at night (`GLASS_GLOW`), because against clear glass its disc is a ball floating in the street. It's the same with `glPane` off, since the lights are baked: run `npm run shapes:bake` and `scripts/lite/bake.mjs` after changing it.

### Lit trim (`RENDER_TUNE.glTrim`, 2026-12-25)

On by default, off on the phone tier, and it needs `glMat`. Window frames, glazing bars, sills, cornices, balconies, doors, pipes, ducts and fire escapes are flat fills (`emitFlat`): over half of all baked faces, each in a colour with a painter's light already in it. They darkened in shadow and did nothing else. Now each takes the sun, the sky and a material of its own.

- A trim face is still a flat fill in the mesh, with two things beside it: `matId`, its family, and `trim`, the gain that takes the painter's light back out. Off, it's the old fill, so the switch needs no rebuild (its baked occlusion is the new one either way, a little lighter on a fire escape or a sill). A family or a gain is in the mesh, so changing one needs a Lite re-bake, and then `npm run plan:bake`.
- [glass/trim.js](../../client/game/js/panels/glass/trim.js) works both out while a building is captured. The family is the caller's (`emitFlat`'s `trim` option: a family, or 0 for none), then the part's (`TRIM_KINDS`), then the palette's its `shadeOf` colour came from. A new part that isn't trim (a sign, a tube, a stain) goes in `TRIM_KINDS` as 0.
- A colour nobody can place is `plain` and takes half the light (`TRIM_SOFT`), since it may already have some painted in.
- A fill brighter after dark, or a strong bright colour, is a light and is left alone (`trimIsLight` in gl/trim-face.js). City-wide that's about 24,000 faces: 20,000 are the planting in the two glasshouses, and most of the rest are parts of The Carriage House, Higher Purchase and Ration Nine, which paint their own night light into their colours and so keep the old flat look.
- The light is the `TRIM_*` constants in gl/context.js: the sky from below to above, the sun by how square it falls, and a cut edge instead of the wall's eased bevel. Metal also hands some light back whatever it's painted (`TRIM_GLINT`), because everything else multiplies and a black fire escape stayed black.
- It adds no sampler and no vertex attribute. The gain rides in the UV, with a v of -1 to mark it.
- Trap: the marker is the v, never the gain alone. A drum's flat skin has a real UV, and reading a gain from one put black wedges on the clinic.
- Trap: flat fills were never wound for light, so a third of them face into their own wall. The shader turns trim to face the eye, and `bakeFaceAO` looks out of both sides and keeps the open one.
- Trap: trim is never a light at night. The guess that keeps a bright flat fill lit after dark had Marrow House's white pilasters glowing.
- In the Lite file it's byte 11 of a face, and 0 there is no trim, so an older file draws as it did.
- Its cost is too small to see. At 1920 by 1080 on foot, on Lite, the building pass took 7.7 ms off and 8.0 on at noon, 9.3 and 9.4 at night, and 6.0 and 5.9 further along Marrow Street, while two runs with it off differed by up to 0.4 (2026-12-25, `marrow-foot-game`, 60 frames each, turn about).
- `scripts/shapes/glmat.mjs` checks it: every family in range, nothing see-through or glass marked as trim, the gain back unchanged from the Lite byte, and the marker the same in the packer and the shader.

### Vehicle exteriors (`metalKOf`)

A vehicle's exterior has one material number per face: positive is a metal (a mirror tinted by its colour), negative a clear coat (untinted, strongest at grazing), 0 flat. A glossy coat (`coatGloss` in `gl/solids.js`: none at satin −0.1 and rubber, all of it from metallic −0.3) also takes its own sun highlight and a wider grazing sheen, outside only and never on a flat plate; without it a gloss paint caught 30% of a chrome highlight and read as poster paint. `metalKOf` in [client/shared/vehicle-materials.js](../../client/shared/vehicle-materials.js) decides it; `gl/solids.js` draws it per pixel and `reflectEnv` per face on the 2-D path. The Drake is the standard, and `npm run shapes:smoke` runs [vehicle-materials.mjs](../../scripts/shapes/vehicle-materials.mjs), which fails if her materials change.

- **The mesh file says what each part is made of.** A paint slot takes `mat` (a word from `VEHICLE_MATS`: chrome, polished, blued, bare, steel, exhaust, the coats, matte, rubber, glass; or a number). A mesh takes `finish`, the factory paintwork for every face with no `mat`. The Drake's slots carry her numbers and she has no `finish`, which keeps her exactly as she shipped.
- **The owner's paint decides its own finish.** A fixed slot keeps the mesh's material under any livery. A slot the owner can paint keeps the factory finish only while the factory paint is on it; repainted, it takes the booth's finish. A metal slot that's also paint (the Drake's candy shell) stays metal, unless it's `plated` (the Courser's hull): then a repaint covers the metal.
- **A loft can be `smooth`** (`smoothFaces` in vehicle-mesh.js), so it's lit as the curve it stands for. Each face carries a normal, a shade and an outward `cen` for its corners, and `drawAircraftModel` sends a lit colour a corner (`vc`, read by `writeQuad` in `gl/solids.js`). An edge over 60 degrees stays an edge. It's on the Courser only, and a face that has been hinged or folded is drawn flat. A depot's stand and a showroom's floor lay it through `vehicle-floor.js`, which writes the same normals and paint into the room's batch and gives metal under a colour the room's chrome (material 45). The hangar's display does it in `hangar-kiosk-craft.js`. The dealership arm's own cars stay flat, since they're only drawn from about 30 m off; nearer, the room's are seen through the glass. The 2-D turntable (`paintTurntable`) fills flat polygons, so it shows facets too. `room-stand.mjs` checks the stand, the floor and the display.
- Trap: three separate things draw a vehicle's facets, and fixing one leaves the others. The light is baked a face at a time, a face with no `cen` can be lit inside out, and the booth's finish is worked out a face at a time (`finishCoat` in aircraft3d.js, whose metallic grain is a random shade a facet). Ask `faceBaseRgb(face, pal, i)` for the paint at a corner. `vehicle-materials.mjs` fails if two smooth faces disagree at a corner they share.
- Trap: the engine used to match the Drake's slot names on every mesh. `belly` and `seam` are slots on the Mule, the Leviathan, the Reaper and the Shrike, so their bellies were 0.4 mirrors and the Reaper's guns took her chrome. A name means nothing now; say it in the file.
- Trap: a role is what a face does, not what it's made of. Tyres are role `gear`, a 0.45 metal, so `pushWheel` stamps them `mk: rubber` and the caps `polished`. A gelcoat `mk` on a boat is paint and a livery coat replaces it; a fixed fitting or a tyre keeps its own.
- A port held against its old builder (`portedFrom`) is compared without its `finish` (`compileMesh(..., { finish: false })`): the builder drew geometry and never declared one.
- **A slot can name a surface** with `tex` (plastic, fabric, leather, rubber, brushed, cast, paint, wood, carpet: the cockpits' surfaces; and carbon, a 2x2 twill, and flake, metal-flake under a candy coat, which only vehicle meshes have), drawn per pixel on the GPU in the model's own frame at `classFacts.metres` a unit (6 if unset). Carbon and flake are shader kinds 13 and 14, because 10 to 12 were taken (cabin glass, gelcoat, copper): `meshTexKind` in vehicle-mesh.js maps a name to its kind, never its place in `MESH_TEX`. It goes up as tex 21-29 and 33-34, the triplanar form (`surfaceTexTri` in `gl/solids.js`), blended across three axis projections by the model-frame normal (`vNL`).
- Trap: the cockpit's flat projection (`surfaceTex`, tex 1-9) takes its frame and its relief light from each face. On a turbine every facet got its own grain and relief, and the casing came out a patchwork. Use the triplanar form on anything curved.
- **A mesh can name other models for its variants** with `variants: { variant: meshId }`: the class draws that file when asked for that variant (`variantMeshFor` in aircraft3d.js), where any other variant is a paint job from the mesh's `schemes`. The racer's three types are one class this way. `npm run shapes:smoke` (meshes.mjs) checks each named file is drawn for its variant.
- Trap: a hinged part (`anim`) inside a moved group (`xf`) used to keep its pivot where the group used to be, so it swung about the wrong point (the racer's air brakes flew off their turbine). `applyXf` now moves the pivot, the axis and a slide with the faces.
- Trap: a face with no `cen` measures which way is out from the model's origin. A racer's turbine docked beside the pod turned its inner side inside out and showed through; a separately posed body now hands its faces its own centre (`podracerModelPose` `cen`).
- **A slot can carry a gradient** with `ramp`: `{ axis: 'f' | 'g' | 'h', stops: [[at, [r, g, b]], ...] }`, read along the part's own axis before any group moves it, one colour per face at its centre. Give the part stations along that axis or it reads as bands. The racer's hot section is the example: straw to bronze to purple to blue, soot at the lip.
- **The own ship's light follows the sun** (`shipLightOf` in windshield.js, `uLmL` in the shader): in hard sun the shade side drops to 0.55 and the lit side gets 0.95 of the sun, wrapped round a curve; as the sun goes low, behind cloud (`sunFx.cloud`) or down, it goes back to an even 0.82. A mesh can set its own as `classFacts.light: [floor, sun, wrap]`. Before 2026-10-08 nothing was lit below 0.82 in any sun, and a round part read as grey card.

## The cel look (`RENDER_TUNE.glToon`, `glInk`)

On by default since 2026-11-02, as Comic; a phone draws the light without the ink (`__setCelTune` in windshield.js). Two switches, both GL only. They started on the city's mass alone; since 2026-10-30 they also reach the vehicles, the people and the floor's hillshade (below). The cockpit, the roads and the birds keep their own shading. Players switch both at once with the tablet's Settings → Cel Shading pill (`celShade` in client/shared/settings.js, applied by `_applyCelShade` in main.js and picked up by windshield.js through `__celShadePending` when it loads later, or `__setCelTune` once it has); it takes effect on the next frame. `__wsTune.glToon` / `glInk` still set each half on its own from the console. A third value, Comic, turns both on at the house style's numbers (two bands, a 2.5 px outline to 30 tiles, one ink) and heavies the line round every figure in every view; see [comic-ink.md](../proposals/comic-ink.md).

- **`glToon`** is the light, in the mass shader (gl/context.js): the key term in `glToonBands` steps, the sun's shadow and the three occlusion terms with hard edges, the wall ramp flattened so each face is one tone, no relief, and a flat shade-side multiply (`TOON_SHADE`). Banding the key term on its own barely shows, because every face of a box has one normal and the overlays move a wall only a few percent between its lit and shaded sides. The shade-side multiply is what makes faces read as two tones.
- **`glInk`** is the outline: Saito and Takahashi's edge detection from the depth buffer's differences (1990), run in gl/ssao.js on the occlusion's own depth prepass. There's no new geometry pass and no normal buffer. With ink on, that prepass runs at full resolution whatever `glSsaoRes` says, and the occlusion reads it at its own size.
- Two kinds of line at two widths, in two channels of the ink texture. An outline is the near side of a step over 3% of the distance (a building against the sky, the street or a farther building): `glInkPx` CSS px wide, held to `glInkFar` tiles. Detail (creases, sills, rails) is half that width and gone by under half the distance.
- Measured at 1280×720 in a cab on Marrow with `__glPassMs`: the shared prepass went from 0.19 ms to 0.34–0.45 ms of GPU, and the mass pass moved inside the run-to-run spread.

### Past the buildings (2026-10-30)

The shared GLSL is in gl/toon.js: `TOON_GLSL` (`toonBands`, `toonStep`), `TOON_SHADE`, and `TOON_INK_GLSL` with its `bindToonInk`, which the vehicles and the people splice in to take the toon switch and the main pass's ink. world.js passes `toon`/`toonBands` to `drawSolids`, `drawActors` and the floor state by name, since each layer's options are built, not spread.

- **The vehicles** (gl/solids.js). The own ship's per-pixel sun term (`uLmL`) bands both its hard-sun and its wrapped curve. Every other vehicle's light is baked on the CPU (`rv`), so it can't be banded at the source: the shader divides the face by the walls' shade ramp at its own n·sun and multiplies it by the same ramp at the banded value. That swaps the smooth key for a banded one without a second lighting model. With Comic, both lights take the figures' two tones and painted shade instead, and the glint gets a hard edge ([vehicle-comic.md, V1](../proposals/vehicle-comic.md#v1-as-built)). The own ship also takes edge lines from gl/vehicle-ink.js, drawn after it and writing depth, because the floor and the sea come later ([V2](../proposals/vehicle-comic.md#v2-as-built)).
- **The people** (gl/actors.js, body and head). The wrap key goes into flat steps and the shade side takes `TOON_SHADE`, as a wall's does. The plain look (`ACTOR_LOOK.on` 0) bands its half-Lambert.
- **The floor** (gl/floor.js). The hillshade goes into flat steps either side of level ground, and level ground is the middle of its step, so a plain never sits on an edge and flickers. Three bands give lit, level and shaded slopes. The near ground over a city is mostly flat, so this mostly shows on the relief.
- **The ink.** A layer's lines are drawn by whatever owns the pixel on the near side of the step, so a truck had to be in the ink's depth and draw the lines itself. `ssaoPass` hands `extraDepth` a function that draws the tents, the solids, the own ship (its own model matrix, set as usual) and the people into the prepass with its matrix (each layer's `drawDepth`: its own draw with `vp` and `depthOnly`, colour writes off). Each layer then samples the ink texture in `inkMix`, faded by its own distance from the eye (it has no `vDepth`). Unit 27 is the ink on both layers, bound every draw, to the lines or to nothing.
- Off is off: with `glToon` and `glInk` at 0 every new branch is skipped behind its uniform, `inkMix` returns at once, and `extraDepth` isn't passed, so the occlusion's prepass is the mass alone as before.
- With ink on, the vehicles and people are in the prepass the occlusion also reads, so `glSsao` darkens contact round a truck too when both are on.
- The mirror pass draws its solids and people with `noInk` and without the toon switch, so a reflection stays smooth.
- Cost: A/B of the extra depth draws alone at 1280×720 in a cab on Marrow, four reps each, put the ssao pass at a median of about 1.2 ms either way; the difference is inside the spread (0.5 to 1.4 ms on one config).
- To look at it in the Modelshop: `__street({ x: 916, y: 909, heading: 180, seat: 'cab', view: { external: true, extYaw: 30, extPitch: 0.25, extZoom: 0.15, resFloor: 1 } })` puts the truck mid-frame. `extYaw` is radians; 0.6 put the orbit inside the building on the corner. `__glActors({ stand: true, shot: true, fov: 7 })` gives a pedestrian close up.

Traps:

- A step is a side steeper than `uSteep`, or one whose slope is all in the first tap and mostly gone over `THIN_REACH` taps. A test on a fixed fraction of the distance let both sides of every mullion draw (a mullion a few hundredths of a tile proud is 0.2% of the distance at ten tiles), and the curtain-wall towers came out cross-hatched black.
- A feature a few taps across gets no line. With one width for every line, a balcony rail four pixels tall took a line on each edge and came out solid black; a tower of them read as a black grille.
- Unit 7 of the mass program is the ink, bound on every draw to the lines or to nothing, for unit 4's reason (see [The material page](#the-material-page-render_tuneglmatpage)).
- A layer that draws its depth into the ink prepass has to apply the ink itself. A truck in the depth but not sampling the texture loses its outline altogether, because the line lands on the truck's pixels and the wall behind is hidden there.
- To see where lines land, set `INK_COL` in gl/context.js to `[1, 0, 0]` for one render and reload. That's how the rail problem was found. Change it back with a script that keeps CRLF: `sed -i` here rewrote the whole file to LF.

## Sky beam

`skyBeam` is the twelfth authored adornment: a sweeping shaft leaving a building, which a destination club has instead of a bigger sign, visible from across the basin.

- It uses `lightBeam`. The first version was a stroke, which has a world length and a screen-pixel width, so it's the same thickness from the next street and ten tiles up (reported as "make sure voltage spotlights aren't just lines"). A cone is a line of glows whose radius grows along it, widths in tiles, drawn additively and depth-tested by the sprite layer, so the club's own drum cuts the beam per pixel. No new primitive was needed.
- It's the lighthouse beam at a third of the width (the beacon starts 0.31 tiles across and opens to 1.36 over a 6.6-tile throw).
- Its duty is 1, the only motion cycle that never parks: a searchlight stopped for twenty seconds reads as broken. `RENDER_TUNE.motion` 0 pins it at its home bearing.
- It's night-only, so `moving.mjs` (which runs at `night: 0`) needs the per-entry `AT_NIGHT` exception or it measures one pose. Both halves are mutation-tested (a beam that doesn't sweep, a beam that ignores the flag).
- It starts outside its own lamp: a node rooted on the deck is half inside real geometry and the depth buffer hides that half.
- **A sprite can declare itself a moving part** (`pushLight`'s `tag`). `moving.mjs` hashed `canvasResidue`'s default return, which is counts; cranes passed only because backface culling changes their quad count as they slew, and a beam's node count is constant, so the gate saw one pose. The digest now hashes positions, and only of parts carrying `MOTION_TAG`, since smoke, arcs, vats and beacons run on other clocks and would read as never parking.

## Trade words on signs

`$trade` is `$name`'s sibling. `SIGN_HANZI` and `SIGN_WORD` held the trade vocabulary (夜總會 for a nightclub, 時裝 for couture) since the derived blade shipped, but authored models couldn't reach it, so both rebuilds below put the name on two fittings. `SIGN_WORD`'s header rule: streets read because signs say different things; three boards repeating CASH & CARRION look worse than one.

- The font picks the language: `hanzi` gets the Chinese word, anything else the English, so they can't disagree.
- `$name` varies per tile and can't be captured into a per-model mesh (`perTile` guards all three call sites); a trade word belongs to the model and captures like any authored string.
- `atelier` was in neither table (`boutique` was; same trade), so that blade resolved to an empty string and wasn't drawn, silently.

## Voltage and Aurelia rebuild (2026-09-20)

Reported as "weak overall, and the sign is hidden behind stuff". Aurelia's name band sat at z 0.093 with a canopy at 0.12 reaching 0.105 out over it and a glazed bay spanning 0.018–0.108, so the band was behind both. The painter sorted it forward; a depth buffer hides it. `sign:stand` and `signband.mjs` gate this. Four silent traps:

- A `bladePanel` on a drum is mounted on nothing. `anchored.mjs` reads box faces only, correctly, since a flat slab on a cylinder touches it at one line. Voltage's vertical name got a real sign pylon.
- A flank part's `cy` is the mass half-width. Both models used ±0.36 while the boxes are offset in `cx`, so one pilaster rank was buried 0.07 inside its wall and the other floated 0.03 off. The buried one hid the wall from the kit's `paintFree`, which put a gable-end advertisement through the fins.
- A second fitting takes the trade word, not the name again (both shipped saying it twice).
- A `marqueeBand` mounts at `cy + half·0.94`, pushing out along the entrance normal, so the authored `cy` is the remainder; including the wall plane double-counts it. That's the floating-sign bug `anchored.mjs` was written for.

## Snow on the ground

`RENDER_TUNE.glSnow` (0 is the renderer as shipped); `snowForce` is the bench seam. The server has long had `snow` and `blizzard` in `WEATHER_TYPES`, `currentPrecip` is three words wide, and rain below 1°C falls as snow; the client drew flakes but nothing landed.

- It costs nothing to collect: `WET_NOW` already refuses snow ("a snowy road that mirrored the neon would read as ice"), so the sample was taken and classified with an empty else branch. This fills it. No new packet or authored field; the wet road is untouched.
- Trap (fixed 2026-09-19): that split was written as two independent expressions, each ORing the headline word with a cell test, and both headline terms ignored the cell overhead, while `drawWeather` lets a local cell override the headline. A snow headline with a rain cell overhead drew rain, wet the road and deepened snow at once. (The report "puddles gather on grass" was lying snow: `pud` is gated `vRoad > 0.5` and the floor has no puddle term.)
- Rain didn't melt snow: `SNOW_THAW_S` was the only melt, so a downpour left it white for seven minutes. Classification, the four time constants and the melt now live in [client/shared/ground-accum.js](../../client/shared/ground-accum.js), which `drawWeather` also reads for its snow/rain split and the server integrates too.
- **A new client is handed the ground** (`sky.ground` → `wxGround`). All three quantities used to start at zero on page load, so a player logging in mid-blizzard stood on bare grass until the next thaw. `groundAccum()` in environment.js runs the same step off the day's precipitation and ships it with the sky.
  - Lazy, not a tick: a base plus a timestamp, advanced at `setCurrentPrecip`, so each integrated stretch is one constant rate.
  - Exact steps, not Euler (`P += dt·(a − P/τ)` drifts a few per cent), so one 30-minute step and 100,000 16 ms steps agree.
  - Seed, never re-seat: the renderer refines by the cell overhead, so adopting the server figure every push would drag a pilot in a rain cell back to the global answer four times a second. A reservoir forgets its initial condition, so once is enough.
  - RAM only; a restart takes the ground back to dry.
  - Eight hand-offs across four view files plus the server; a missed one is a seat that always starts bare. `gl:snow` pairs every `wxField:` in those files with a `wxGround:`; all seven mutants are caught.
- It's an accumulation, not a film, so it isn't another reading of `uWet`: the linear reservoir `POND_NOW` uses with a longer thaw (`SNOW_LIE_S` 120, `SNOW_THAW_S` 420; the ratio is the level a sustained fall settles at). Driven off live precip the world would go back to summer when a cell passed.
- **Three shaders.** The floor takes open terrain, the ground pass the streets, the mass every up-facing surface. `GROUND_FULL` paints road and pavement as opaque quads over the floor, so snow in the floor alone would be hidden on streets (the same constraint `uWet` records).
- **The floor buries the material and keeps the landform:** `tex` already has the hillshade folded in, so it mixes toward `shadeW`, not 1.0 (which gives a flat white sheet).
- **The street reads the drainage model the other way up.** Where water collects (gutter, ruts), snow is scoured: wheel tracks bare, kerb line banked, from `vLat`/`vKerb` with no new attribute.
  - Trap: `vKerb` 0 (junction, apron, forecourt, depot hardstand: no camber) splits on `vRoad` for snow, because a junction is the busiest carriageway and a yard isn't trafficked. Keyed on the kerb alone, every crossroads held full cover between ploughed streets (Marrow Street, tiles `nsw` and `nes`).
  - A flat scour term deleted the effect: `clamp(rut * 0.85 + 0.30)` left the whole travelled way at 0–0.30 cover because `rut` (two Gaussians) is ~0.04 at a lane edge and ~0.47 between tracks. The Gaussians alone give dark tracks with white between.
- **The mass uses `n0`, never `n`.** `n` includes recovered relief and the bevel, so snow would sit in mortar joints and every chamfer would grow a white line (the shadow bias's reason too).
- **The pitch a surface will hold rises with depth:** a dusting sits only on dead-flat surfaces, pitched roofs take a real fall. A fixed threshold whitens every roof at once.
- **Albedo is substituted before shading** (three lines): snow then gets the overlays, sun shadow, chamfer, both occlusion terms, the screen-space pass and the point lights. Mixed at the end it's a flat white decal.
- **Snow takes the night in all three passes** (fixed 2026-10-05, reported as "entire stretches of road wash out in bright colour" on a rainy night). The road pass mixed a constant 0.9 white in after `uNightDim`, so lying snow was about nine times the tarmac at midnight and the whole carriageway read as a lit sheet, with the verge (floor, dimmed correctly) a dark strip along the building bases. It now takes `uSnowCol`, which is `SNOW_COL` from windshield.js (the floor's own expression, dimmed by `moonNightDim`), hazed by `gfog`. The mass had the same fault one step removed: a 0.9 albedo is over the night dim's 0.55 lit-window guess, so every snowy roof and awning skipped the dim. `litK *= 1.0 - snowW` keeps snow out of it.
  - Trap: snow on the ground in rain is legitimate. The server seeds `wxGround` from the global precipitation word, which is 'snow' at or below 1 °C, so a page loaded after a cold spell starts under snow even under a rain cell, and it takes minutes to thaw. A washed-out road at night is worth a `__wsTune.glSnow = 0` before anything about lights.
- **The antialias band needs a cap as well as the puddle shader's floor.** The floor stops a world-space threshold crawling; the cap is because at the far end of a road one pixel spans several tiles, `fwidth` exceeds the field width, and the edge becomes a ramp that reads as fog.
- Measured in the Modelshop, pinned clock: 10.4% of the frame at a dusting, 55.6% at half, 85.7% at a full fall, control 0.1%.
- **No headless gate sees the picture** (every harness's GL hook returns a bare canvas). `npm run gl:snow` ([scripts/shapes/snow.mjs](../../scripts/shapes/snow.mjs), in the push chain and `shapes:smoke`) asserts: snow/rain classified the right way and thawing rather than switching off; both ground layers write `uSnow` every frame (a uniform keeps its last value, so setting it only when snowing leaves the world white after one blizzard); world.js hands depth to all three consumers. That last check locates each hand-off rather than counting (there are three; "at least two" survived deleting one). Mutation-tested 7 of 7.

### Wheel tracks

`RENDER_TUNE.glTracks` (0 is the snow as it lies). Cover is per fragment from world position, so tracks need memory; the store in windshield.js is the only stateful part of the feature.

- **Other players' tracks need no server state.** `airContact` already sends a stable id, a sub-tile float position and `onGround` to every pilot within `CONTACT_RANGE` at the mover's sync cadence ("for client-side dead-reckoning between relays"); trucks come through the `vehicle.contacts` gather hook. Tracks are derived from that; no packet grew.
- **Velocity comes from successive positions, never `ias`:** every producer sends `ias` in m/s (world-scale.md phase 2), but a vehicle's ground rate is its pace times that, which differs by mode and height. `world-feed.js` hands the renderer `ias` in knots. A point is dropped once the source has moved far enough.
- One array of points, not segments: n vec4s carry n−1 segments with a spare component per point for the burial, and the run-break flag rides in it too. A segment list would need a second array.
- One distance, two wheels: perpendicular distance to the centreline, marks at `abs(d - half)`.
- **The gauge is the rig's own lifter stations.** It was 0.16 and 0.032 tiles, from metric (a tile ~7 m, axle 2.5 m), which is five times too big because vehicles aren't drawn at metric size: a truck is `CONTACT_SIZE.truck × ownExtMul`, 0.063 tiles across the cab. Tracks ran a truck's width clear on each side ("far wide outside of the truck body entirely"). `podGlow` publishes each lifter's position and now width, and `SZ` is the expression `drawHeadlightBeam` scales a lamp station by, so a wider truck's tracks move outboard. Measured: half 0.0321 tiles against a cab half-width of 0.0315.
- One gauge in the uniform, the nearest run's (`near` is sorted); between two trucks the error is a quarter of a lifter's width.
- **Distance to the line, not to the segment.** `abs(d - half)` over a capsule distance is an annulus, so each segment wrapped arcs round its ends and consecutive segments closed a full circle at every point, 0.32 tiles across, one per `TRACK_STEP` ("circles in the middle from straight driving"). Now `t` is unclamped and the end cut square.
  - The square end is mitred only where the run continues; a butt cap leaves a wedge `half * tan(half the turn)` long on the outside of each bend. True run ends (head, tail, either side of a relay gap) have nothing to mitre into.
  - The longitudinal feather is for run ends only; `fp` is most of a segment at the far end of a street, so feathering every joint puts a grey dot at every point.
- **The last point is provisional** and follows the wheels every frame. Points were kept only after moving `TRACK_STEP`, so the path lagged half a tile and grew in jumps ("big chunks"). The head is committed when far enough from the point behind it, so stored cadence is unchanged.
- **A bend commits early:** also once the run has turned more than `TRACK_TURN` since the last point. Free on a straight; eleven points round a right angle (a 90° bend went from ~25° kinks to 8.0°; "tracks also have to smoothly turn"). `TRACK_CREEP` is a required minimum spacing, or a rig shuffling on the spot fills the buffer inside one lifter's width.
- **The cut is total.** It stopped at 0.88, leaving a grey smear; a tyre removes the snow, so the fragment falls back to the real road (palette, wetness, standing water, light).
- **Burial is by what falls after, plus wind with age.** Each point stamps how much had fallen and when. Trap: it's the fall, not the depth. `depth - laid` failed because `SNOW_NOW` is a reservoir that settles at `SNOW_LIE_S`/`SNOW_THAW_S` in a couple of minutes, so ruts never filled during heavy snow. `SNOW_FELL` is the inflow alone, never reduced: a clear night buries nothing, a heavy fall fills a rut in about a minute (`TRACK_BURY × SNOW_LIE_S`; the old 0.13 would be sixteen seconds). The age term stops a session collecting invisible scars. Buried points leave oldest first (`trackFill` only rises); the store is empty with no snow.
- **A jump breaks the run and keeps the point** (range exit/re-entry, respawn, relay gap). Joining draws a straight gouge; dropping the point loses the first point of every run.
- Gated in `gl:snow` (mutation-tested 3 of 3): the gauge moves with the rig (a continental and a scrapper differ, and each spacing-to-width ratio is its own model's); a bend costs more points than the same arc length straight, worst kink under 15°; 15 s of snow buries further than 15 s clear, with `snowForce` pinned both sides (otherwise a depth-keyed burial measures 0 in both).
- The mass pass gets no tracks (nothing drives on a roof); the gate asserts it. A rectangle reject before the loop bounds the cost, since 39 segments per fragment is far more than the wet reflections' six.
- It can't be a tracking mechanic: `CONTACT_RANGE` is 12 tiles, so you only record tracks of somebody already visible, and each client's set differs. Mostly you see your own: NPC traffic isn't in the contact feed and only `seat === 'pilot'` receives one.

## Trodden ground and ground grain (`RENDER_TUNE.glWear`, `glGrain`)

Both are on by default, and 0 gives the floor as it was. GLASS 2 only: they're uniforms on the floor shader, and the 2-D raster doesn't see them. Old Coldwater was the report: its lanes drew as flat desert tan and its yards as lawn, because `dirt` terrain is the `badlands` biome and a building tile is `citycore` turf.

**Where people walk (`glWear`).** `footfallFill` in windshield.js runs inside `groundLUT` and puts four numbers on each land tile's LUT entry, uploaded as the floor's fourth plane (`uLut3`): wear, path bits (N 1, E 2, S 4, W 8), litter, and how green the open country round the tile is. Nothing is authored; it reads the cells the window already has.

- A camp (`mark: 'camp'`) is fully worn. Bare ground (an `ARID_BIOMES` tile) is a lane when buildings and camps round it weigh in (`S >= 1` over a 5x5) and one stands, camps or runs as road right beside it. Otherwise the desert past a town's last house would turn to mud.
- Wear spreads one tile: a building whose yard meets a lane is 0.7, turf next to one gains 0.3, and turf in a dense block wears up to 0.3 on its own.
- Paths: a building's only path is out of its door (`ent`), and the tile its door faces gets the matching bit. Worn ground (0.3 and up) joins worn ground. A lane beside a street cuts through to it on a third of its edges (hashed off the world, so the choice stays put) and always once if it's a dead end.
- The Curtain (`cur`) is a wall: a Curtain tile carries no path and at most 0.35 wear, and ground beyond it gets no settlement credit through it. Bare ground touching water is a beach: no lane, at most 0.3 wear.
- In the shader, turf gives way to mud in patches as the wear rises (a level against a field, as the snow lies). Each path runs from a hub near the tile's middle to edge crossings hashed off the edge, so the two tiles either side agree. A straight run's hub sits on its line, or every tile kinks. Lanes worn past 0.75 carry two wheel ruts with banks; camps and yards don't. Then come puddles (more with `uMud`, the ground's pond level), boot-prints near to, fire pits on camp ground, and rubbish that drifts into heaps.
- Mud is wet in green country and dry in the desert, from the green vote, so a desert yard reads as dust. The tint toward the tile's own colour takes the smooth four-tap blend; the sharpened one put a tile-sized step in the mud.

**Less flat ground (`glGrain`).** The raster faded every land term on one distance ramp (`detail`, minimum at 1.4 tiles), because its chunky texels aliased early. `ldet(f, …)` fades a term of frequency `f` against the pixel's own ground footprint instead, so fine grain goes first and broad patches carry to the horizon. On top of that: a field-sized light/dark drift, straw and lush patches and a hue mottle in grass, damp and bleached patches in dry ground, shaded stones and clods, and land grit that's no longer held to the nearest rows.

- The new terms hash off the absolute world position (`gwx`), since `wx` hops a tile when the window recentres. The exception is the finest grit (over about 60 cycles a tile), which uses `wx`: at a world coordinate near 900 a float has no room for a lattice that fine, and grain hopping on a recentre can't be seen.
- No widths inside these branches use `fwidth`, because the branches aren't uniform. They use the footprint `fpx`, as `trackCut` does.

Gate: `npm run gl:footfall` ([scripts/shapes/footfall.mjs](../../scripts/shapes/footfall.mjs), in the push chain) runs the derivation on a synthetic window (camp, lane, doors, desert, beach, Curtain), checks the plane packs as the shader unpacks it, and checks that the floor writes `uWear`, `uGrain` and `uMud` every frame. It can't see the picture; look in the Modelshop with `__street`.

## Where two grounds meet (`RENDER_TUNE.glGroundBlend`)

Built 2026-12-22. On by default, 0 on the phone tier, and 0 gives the seams as they were. The floor faded one tile's colour into the next along a smooth curve about 3.6 m wide, so from the air turf, scrub and redrock read as a quilt of rounded squares. Now the ground that stands higher wins point by point, and an edge breaks into clumps and leaves islands.

- **The table** is `GROUND_BLEND` in [client/shared/ground-palette.js](../../client/shared/ground-palette.js): a row a biome, `[rise, soft]`. Turf rises over dirt, sand and salt lie in the low places; loose fines fade and broken rock stops. A new natural biome needs a row, and the gate fails without one. At most 21 rows, since the shader turns the row's number into the direction it breaks up in.
- **The plane.** `groundLUT` files a tile's row at `[12]` and `floorLutBytes` packs it as the floor's `uLut4` (unit 3): row, rise, softness, and whether it's natural ground at all.
- **The shares** are `groundShares` in gl/floor.js. A ground's weight is summed over all of its own tiles before it's raced, or a lone tile holds its corners and every patch is a square again. The noise is read off the world position, so an edge stays put when the window recentres, and it's read only where the four taps differ.
- **Trap: water and paving aren't natural ground.** Only the share the natural taps already hold is dealt again among them. The waterline is where the sea mesh meets the floor and a slab's edge is poured, so neither may move.
- **Trap: a tap with no weight must get no share**, whatever its height, or the ground jumps along a tile's centre line. The height is taken off as the weight goes to 0, and capped at 0.42 so a tile always owns its own middle.
- Unplaced wildland and the highway's verge carry no row and read as row 0: they're one continuous colour field and don't break up among themselves.
- **Cost**, on an RTX 2070 SUPER at 878×494: the floor pass went from 0.296 to 0.314 ms on foot over a three-way seam, and didn't change from the air. A cold compile of the floor went from about 10.0 s to 11.2 s on a loaded machine (three of each, and the runs without it spread from 9.6 to 12.2).
- The ground inside a tile is [the grounds up close](#the-grounds-up-close-render_tuneglgroundtex).

Gate: [scripts/shapes/groundblend.mjs](../../scripts/shapes/groundblend.mjs), in `shapes:smoke`. It checks the table, the plane, the shares and the switch, and it can't see the picture. Look at 876,912 (the west shore) and 753,963 (ash and sinter) with `__street`.

## The grounds up close (`RENDER_TUNE.glGroundTex`)

Built 2026-12-22. On by default, 0 on the phone tier, and 0 gives the floor as it was. The floor's finest term was smooth noise about 0.8 m across, so on foot every ground looked airbrushed and ash was scrub in another colour. Now each natural ground wears one of six painted layers, turf, soil, sand, cracked clay, broken rock or cinder, and the sun lights its bumps.

- **The painters** are `GROUND` in [gl/core/detail/families.js](../../client/game/js/panels/gl/core/detail/families.js), in the order of `GROUND_LAYERS` in [client/shared/ground-palette.js](../../client/shared/ground-palette.js). They're drawn in clear shapes with dark gaps, for the comic look. `groundTextures` in detail.js paints them once a page in a worker (about 5 s for the six on a busy machine; the floor is as it was until then) and uploads them as an array of their own, 512 a side. The walls' set isn't touched.
- **Which ground wears which** is the third entry of its `GROUND_BLEND` row, and travels in `uLut4`'s alpha as 128 plus the layer. Under 128 still means "not natural ground".
- **The read** is `groundTap` in gl/floor.js: one layer at two sizes, 2.8 m and 8 m to the repeat, turned against each other. The big one is only a trace up close and takes over as the small one blurs. At a seam the two heaviest textures are read and their heights go into `groundShares`, so turf closes over the hollows between real stones.
- **What it replaces.** Where a texture is drawn, the hand and palm noise, the near grit and most of the tuft noise step aside. The hair cracks go wherever the switch is on, because from the air they were contour lines metres wide.
- **Trap: nothing broad in a painter.** Ash drifts painted into the layer came round every 2.8 m, and from a low flight the ground was wallpaper. A layer holds nothing bigger than a big stone, and the floor thins it out in patches off the world's noise. The gate measures it.
- **Ash has forms of its own** (redrawn 2026-12-23). Its layer is powder in low ripples with pitted clinker half buried in it. The broad part is `ashDrift` in gl/floor.js: pale drifts, char and scorched edges, long the way the wind runs, off the world's noise. The layer is strong where the ground is scoured and faint where it has drifted, so the lumps sit in the dark ground and the powder lies nearly smooth. It's drawn from the air too, where the layer itself has faded out.
- **Trap: a lump darker than its own hollow reads as a hole.** The first clinker was dark all over with a dark ring round it. Its top is now paler than its foot, and its dome is broad enough to have a lit side and a dark side.
- **Trap: don't slide the small size about to hide its repeat.** Where two slides cross-fade, a cracked plate shows both sets of cracks at your feet.
- **Trap: both turns are whole numbers a tile**, or the ground jumps when the window recentres, and the lean has to come back through the same turn, or stones are lit from the wrong side. The gate reads both out of the shader.
- **Trap: reads multiply.** A version that looped over all four taps, twice each, unrolled to twenty reads, and a cold compile through Direct3D went from 16 s to 23 s. With two textures at most and no loop it was 10.4 s against 10.1 and 11.2 without.
- **Cost**, on an RTX 2070 SUPER at 1080p: the floor pass went from 0.99 to 1.04 ms on foot over a three-way seam, 0.87 to 0.91 on clay, and 1.45 to 1.46 from the air.
- **Cost of the ash**, same card, 2026-12-23: the floor pass on ash was no slower than on soil, on foot and from the air, within a noisy run. A cold compile averaged 15.3 s with it and 13.4 s without, two of each.
- **The line a few metres off was the haze**, not a texture. `floor.js` went from no haze to the weather's cap between 2.2 and 2.5 eye heights out, so in clear weather every ground turned pale and cool along a line about 4 m from a walker. Since 2026-12-23 the ramp eases over the whole near ground, with the same middle and the same cap at the horizon.
- **What it doesn't do.** Streets, pavements and yards are drawn over this floor by other passes. Unplaced wildland is all soil, whatever ground its colour says it is.

Gate: [scripts/shapes/groundblend.mjs](../../scripts/shapes/groundblend.mjs), as above. Look at 878,911 (turf over scrub), 753,963 (clay), 751,961 and 806,983 (cinder) and 809,973 (rock into ash) with `__street`, each at z 0.1 on foot and at 0.8 for a low flight, which is where a repeat shows.

## Grass and pebbles, and the shadows on them (`RENDER_TUNE.glGroundKit`)

Built 2026-12-25. On by default, 0 on the phone tier, and 0 gives the painted floor alone. Nothing stood up off the open ground, so on foot a lawn was a green sheet. Now blades of grass and loose stones stand on it near the eye: 7.5 cm on a mown park, 16 cm on parkland, 32 cm in a marsh, and dry wisps and pebbles on scrub.

- **What grows where** is `GROUND_GROWS` in [gl/ground-kit.js](../../client/game/js/panels/gl/ground-kit.js): blade height, how thick, how stony and how dry, one row for each row of `GROUND_BLEND`.
- **The GPU places every blade.** One mesh holds a quarter-tile patch, and the CPU sends only which patches are in view. The vertex shader works each blade out from its place in the world, so a recentre or a new map costs nothing and every client sees the same blade.
- **It asks the floor's own question.** `GROUND_SHARES_GLSL` is one string in gl/floor.js that both shaders take, with the same bend of the coast and the same four taps. A second copy would grow grass on bare soil along every seam.
- **Where nothing may grow** is `groundKitMask`: buildings, roads, marks, and a park's paving, fountain or walk with its tree pit. The shapes are the ones windshield.js draws, so move a walk or a pit there and the mask has to follow. The gate reads both.
- **It thins by blade and never switches.** Each blade has a rank, the mesh is in rank order, and a further patch draws only the front of it. The shader has already shrunk a blade away before the mesh stops drawing it. Grass reaches 1.9 tiles (34 m) and stones 1. Past 9 m a blade is one triangle.
- **Trap: thin by the blade, not the tuft.** By the tuft, a lawn broke up into clumps with bare gaps.
- **Trap: distance is measured from the ground under the eye.** Measured from zero height, a walker on a hill was "far away" and the grass thinned out round their feet.
- **Trap: far tips take the ground's colour.** Kept their own, single blades flickered as yellow sparks a few tiles out.
- **In snow** most blades are buried and the rest are frosted. Left green, they were black specks on white.
- **The painted turf quietens** under the blades (`uStand` in gl/floor.js), or the two patterns fight.
- **It's drawn after the ground pass**, which lays shadow and paint without writing depth, so each blade works out its own shade at its root from the three sun maps. drawFloor gets a copy of the frame, so context.js passes the maps in.
- **It bends where people walk.** `groundKitFeet` hands the shader up to eight pairs of feet (`FEET`), yours first and then the nearest people within 0.8 of a tile, each with the end of a trail that follows them (`TRAIL`: 1.5 s behind, 2 m at most). A blade near that line lies over, away from it, showing its paler back, and stands up again toward the trail's end. Somebody who jumps (a lift, a recentre onto a new map) starts a new trail, or a track is drawn across the whole lawn.
- **The comic line is on a few tufts, never on every blade.** `uLine` is `INK_PX` where the look asks for ink (`glInk`), 0 otherwise. On turf it's 3 to 11 tufts in a hundred, more in the thick patches, and more along the edge of a walk, a road, a bed or a tree's pit; on bare ground it's every wisp and stone, as the city's own props have. A tuft with the line is one fanned clump, broader and brighter. It fades out between 3 and 7.5 m.
- **Trap: the line is held to a share of the blade.** At a fixed width, a thin blade was all line, and a lawn was black scratches.
- **Trap: in the shade a tip falls to the ground's colour, never under it.** A darker blade was a black speck on a sunny lawn wherever the ground under it had no shadow. The ground and the blades now read the same sun maps, so a blade takes the ground's own darkness (`sunGround`); with `glGroundSun` 0 the ground has the old hulls and a blade takes just over half of a building's shade.
- **Trap: the shiver is slow on purpose.** The scene is drawn smaller and rebuilt over several frames (`glTaau`), and a tip that crosses more than a pixel or two a frame comes out dotted.
- **Trap: a Modelshop picture needs `RENDER_TUNE.lutSpread` 0.** `__street` hands over a new map array every call, so the spread ground table never finishes and its stand-in is drawn for good: bare soil where there's a meadow.

**The shadows.** A grown tree used to cast the flat disc its record carries, so its shadow was a plain oval joined to nothing, with stair-stepped edges. Now it casts a stand-in from [gl/tree-shade.js](../../client/game/js/panels/gl/tree-shade.js): a trunk that meets the ground, a few boughs, and the crown as bunches of leaf with gaps between them. The mesh itself can't cast, because it's bent in its own vertex shader and runs to 137,000 corners. Within `PROP_SHADOW_TUNE.shadeNear` tiles a tree casts 388 to 628 triangles, and past it 32 to 56. Each shape is put on the GPU once and drawn an instance a tree (`createTreeCasters` in `gl/propshadow.js`, for the sun's map and the street lamps'), so a frame sends six floats a tree. Until later the same day they were copied into the frame's buffer, which was 12% of all a walk on Marrow Street wrote and failed `footwork`. The map is also read with nine weighted taps, which took the steps out of every prop shadow's edge.

- **Trap: change a tree and its shade has to follow.** `TREE_SHADE` states each kind's height, reach and form, and the gate grows every kind and compares the area each one shades.

**Cost**, on an RTX 2070 SUPER at 1080p, 2026-12-25: the grass is 0.4 to 0.5 ms of GPU with a lawn filling the frame (253,000 triangles) and the floor pass didn't change. With the line and the feet in, the same day: 0.28 ms at the default upscaling, and drawn at every pixel 0.33 on a lawn and 0.37 in a marsh. The line and feet add 0.01 on the lawn; the marsh with them read 0.39 at best and 0.56 in the middle of a noisy run, so time that one again. The tree shade is 0.02 ms of CPU for a dozen trees and 0.4 ms for 260 firs. No change to the frame's CPU showed over the noise.

**What it doesn't do.** Only people bend it, not vehicles or animals. It draws nothing with the eye more than 1.5 tiles up.

**Flicker**, from the Modelshop at a steady 60 frames a second, walking at 1.5 m a second: pixels in a thousand that jump by more than 40 levels and back between frames. Lawn 19 with the grass and 105 with paint alone, scrub 52 and 40, marsh 99 and 66, and a Coldwater street 1.7 with `kitTex` and 3 without. Standing still, the marsh is 0.6 and the scrub 0.03, so the blades don't crawl; the rest is the ground going by. The live game got as far as Ironside Street and no frame rate was taken: the page needs about 5 GB, and the machine kept running out.

**The snow's sparkle** is in gl/floor.js, and was whole cells of a 19-a-tile grid, each 16% brighter: made for the raster's coarse rows, and on foot a pale square a metre wide on every field of snow. It's a dot of about 2 cm now, on a 96-a-tile grid that keeps to the world. The gate is in groundblend.mjs.

Gate: [scripts/shapes/groundkit.mjs](../../scripts/shapes/groundkit.mjs). Look at 893,926 (a tree's shadow on turf), 878,911 (marsh), 878,925 (forest) and 890,902 (a lawn meeting a road), each at z 0.1.

## Building shadows on the ground (`RENDER_TUNE.glGroundSun`)

Built 2026-12-25. 1.25 by default (the strength), 0 on the phone tier, and 0 gives the old hulls. A building's shadow on open ground used to be a hull: its footprint and roof slid along the sun, wrapped in one flat outline and cut off at 3.5 tiles. A baked building laid none, so on GLASS Lite, which most players are on, a tower stood on sunny grass casting nothing. Now one sheet over the ground ([gl/ground-sun.js](../../client/game/js/panels/gl/ground-sun.js)) reads the city's own sun maps, the same ones the walls and the street kit read, so a shadow has the building's true outline whether the building is baked or not.

- **It's the hulls or this, never both.** `drawGround` leaves the hulls out (`opts.noHulls`) when the sheet will draw. They still draw where there's no sun map: `glShadow` 0, a phone, or a driver that refused the map.
- **It's a sheet because the floor and the road have no room.** Those two programs are near WebGL2's 16 samplers. It draws after the ground pass and before the grass, and each blade of grass takes the same darkness (`sunGround`).
- **It softens with distance**, as the sun's own half degree does: sharp at the foot of a wall and about a metre wide at the end of a tower's shadow. In the comic look the edge is hard.
- **It only makes up the difference** where a lamp post or a person already shades the ground, so nothing is shaded twice.
- **It fades where the city does.** `world.js` passes the mass's own `hazeNear` and `hazeFar` out of `drawOpts`; `opts.far` isn't handed that far, and glopts fails if you ask for it.
- **`hardSun(cloud)`** (windshield.js) fades every ground shadow, buildings', trees' and posts', as the sky closes over. Without it, rain and snow had crisp shadows under a black sky.
- **Trap: the darkness is capped at 0.95.** Over 1, the shader raised a negative number to a power, and bloom spread the result across the picture as green blocks.
- **Trap: past the far map's depth is still an answer.** A tower at the map's edge lost its shadow when the sheet read that as "not covered", so `cityDark` takes `whole`.
- **Cost:** 0.07 to 0.08 ms of GPU at 1080p. `groundsun` checks the sheet's reach, the softness, the hulls-or-this wiring and the switch.

## Plinth and crown bands

`models:quality`'s worst score is "more than one wall palette", failed by 22 of 173 with 26 more at two mass segments or fewer. Voltage's authoring note names the fix ("the crown takes a different palette so the silhouette carries a light value"). `parapet` already draws a band and was only used at the roof edge, so a plinth at the pavement and a crown course a storey below the top needed no new kind, painter or schema change. Measured: 2.82% of pixels at night, 3.60% by day for +4.8% faces (the two rich-kit phases moved 0.5–2% each for +35%).

- The crown asks `wants('cope')`; the plinth doesn't. Same kind, but nobody hand-draws a base course and many hand-draw a cornice (gating on it is the `vent`-under-`wall` error).
- A band is square-only (`parapet` takes one half-width); 163 of 172 models have a square base, and the gate watches it because it could silently zero the feature.
- The first reach check couldn't fail: plinth, crown and coping are all `parapet`, so "has two" held for 118 models with the section deleted. The gate counts a band at z ≈ 0: 98 with, 0 without.
- The quality board can't score this (it counts mass palettes; banding is trim), so it still reads 151 of 173. Counting trim there would score "has any trim" twice.

### Bench clock trap

Benches pin `performance.now` so a drifting sky isn't read as a finding, but the light set fades over elapsed time, so under a stopped clock no light reaches its slot and `glLastFrame().lit` stays 0. `settleFade` in glbench.js fixes it and must run after the setting under test is applied. The day seat, which has no lights, is the control; an early cut reported lights costing 2.5 ms there because it measured off-then-on in fixed order and took the larger of each pair.

## Sign stand-off

`RENDER_TUNE.signStand` (0 puts every marquee back on its own half-width). `marqueeBand` pushed out along the entrance normal by `half * 0.94`, its own width, so a band narrower than its facade sat inside the building. The painter drew it anyway; the depth buffer shows only what crests the parapet ("legible signs not buried in the building").

- It had been fixed twice per arm by inflating `half` (`helpings` to `fh * 1.07`, `tine` to `WALL * 1.09`), both notes naming the coupling as the bug. There are 26 callers; `npm run sign:stand` ([scripts/shapes/signstand.mjs](../../scripts/shapes/signstand.mjs)) found 27 of 56 name bands behind their front wall, worst `type:comic_shop` by 0.282 tiles. Now 0, with 53 of 56 pushed to the wall.
- The mass is asked: `wallFaceAt` is the building's captured front plane over the band's z range. A constant (`fh * 1.0`) floats signs in front of set-back walls (podium, forecourt, recessed shopfront).
- It's a floor (`max`), so the two hand-fixed arms don't move.
- The stand-off is solved at the fitted band, not the caller's `wz`, since `marqueeSpan` may move the band to clear an awning or crown a parapet.
- The two numbers are recorded by the function that resolves them, because once the band is a quad they're one offset, and a gate re-deriving them would be a second opinion (`glresidue`'s lesson).

## Clear wall band for a name

`sign:stand` asks how far out a board stands and `sign:fit` whether a wire crosses one; this asks whether the facade band under it is free. Reported as "adequate logo floats ontop of windows and disappears": 68% of the board's height was inside the shopfront glazing band, 15% behind the canopy, 4% on clear wall.

- Behind the glass: `windowBay` glazing is at `faceY(cy) + FACE_EPS` and a `signBoard` at `faceY(cy)`, so an overlapping board is behind a near-opaque pane and coplanar with the window surround (a per-pixel depth tie). The painter drew the later quad, which is why this is new.
- A canopy reaches `out` beyond its mounting plane (0.105 tiles is typical), so a name inside the canopy's height is hidden from the street regardless of depth.
- Trap: z semantics differ by kind. `signBoard` and `windowBay` take `z` as a centre, `canopy` and `parapet` as a bottom; a window's surround is `hh + fr` tall; `neonRun`'s `drop` hangs a return at each end, not a curtain. Treating everything as `z ± hh` reported adequate's canopy at 31% (it's 15%), missed the glazing, and flagged a fixed board as under a tube it clears.
- The fix depends on reach: a part a few hundredths past the board means it's sunk, and raising `cy` stands it proud of the glass (nine boards over eight models); a canopy's ~0.1 tile means moving the name to the clear band above the deck.
- Gate: `node scripts/shapes/signband.mjs`, in `shapes:smoke` and the `pretest:regress` chain. Its `PINNED` map fails if a recorded share grows or stops matching, so fixing a pinned model means deleting its pin. Four low shops are pinned (glazed podium, full-width canopy, a parapet with a 0.013-tile gap); shrinking, standing off or moving the name is a Modelshop decision.

## Sign shape and camera

`RENDER_TUNE.signSquare` (0 restores the per-corner pull). Reported as "signage has a weird way of moving around when moving camera", and invisible to every gate because the sign is correct in every respect but shape. `cam.unproj(p, pull)` spends a stand-off as `f - pull`, scaling each corner toward the eye by `1 − pull/f`, and off-axis corners have different `f`, so a rectangle arrived as a parallelogram whose lean depends on the camera; `fitSignPts` then forced the texture aspect back, so the sign grew and shrank as you drove past. Measured: 84 of 354 signs out of square (worst 7.6°), 88 changing width by over 1% across a 40° swing (worst 8.2%), worst screen error 58 px.

- Lettering (`emitSurfaceText`) unprojects exactly (pull 0) and `standOffQuad` translates the finished quad along its own normal: rigid, camera-free, and clearing more at grazing angles where lettering z-fights worst. That's what `faceY` does and what `FACE_EPS` is named after.
- Boards, blades and panels (`emitDecoQuad`/`emitDecoFill`) can't: `BLADE_PROUD` is 0.25 tiles and exists to win a depth test without moving the artwork (blades are authored inside their facade). `unprojQuad` pulls every corner by the same fraction of its depth, a homothety about the eye: 0 of 2,148 quads move, worst 2e-13 px.
- `emitWire` still pulls per endpoint; a stroke's projection is preserved either way.
- Knock-on in a gate: `signfit`'s depth test had no tolerance, so a fitting flush to the fascia (0.005 tiles, under `FACE_EPS`) counted as a wire across the sign once lettering stopped leaning. `COPLANAR` is 0.02; the five real crossings are 0.2 tiles.
- Gate: `node scripts/shapes/signswim.mjs` (no npm name), in the push chain and `shapes:smoke`: lettering must be square, everything must keep its shape as the view turns. 264 findings at flag 0, 0 at 1.
- Lay a building's words with `emitSurfaceTextAt`, from corners in the world, and a board that can hang over the pavement with `emitDecoQuadAt`. The projected form can't place a corner behind the eye, so callers tested for one and dropped the whole sign: 295 of 440 models lost one to somebody standing beside it (2026-12-27). A kept building is recorded once, so a sign skipped for where the camera points stays off when it turns. Order the two faces of a blade with `signReads`, never by screen x. Gate: `node scripts/shapes/signclose.mjs`.

## Graffiti hands

`bakeTagText` drew only a throw-up, so all paint in Coldwater was one style. No fonts are needed (none in the repo, no build step to ship one); `TAG_FONT`'s note says spray reads from the heavy round-joined outline, not the face. A hand is a recipe of passes:

- **handstyle:** one ink, one lean for the word, a tail thrown off the last letter and back under. Trap: the tail goes on first or it's a line ruled across the word.
- **stencil:** flat opaque fill, soft overspray, speckle, and bridges punched with `destination-out` so they take the overspray too (a bake doesn't know the wall colour, so a painted bridge would be a coloured bar).
- **roller:** two flat offset tones, no outline or drips, nap streaks, one dry end.
- **buff:** the city painting over, a ragged patch of municipal colour at alpha 0.87 so the ghost of the piece shows (at 1 it was invisible).
- **gothic:** a placa in blackletter (UnifrakturMaguntia, self-hosted): a drop shadow, then every keyline, then every fill. Title-cased, because all-caps blackletter can't be read. It's the one hand that is a typeface, and the only place that face may appear: signs gave it up, so `SIGN_FONT` has no `gothic`. `loadNeonFaces` clears the tag cache as well as the sign cache when the faces land.

Rules:

- The aspect does half the placement for free: `fitSignPts` only takes less of a quad, so a roller baked 3:1 fills a wide band of its patch. `TAG_HAND_BAND` sets height: a blockbuster goes up the wall (a pole), a handstyle low (arm's reach). Kit tags now span z 0.010–1.076.
- The hand rides the variant already rolled, never a new roll, which would shift the stream and move every tag in the city.
- Per-letter colour runs force the throw-up (the silver scheme's consent rule): the player said what the letters are; other hands are one ink.
- Roller and buff are kit-only, being hard to read. A player's paint gains a hand and keeps its patch, since `tagPatch` solves for legible clear brick and a small handstyle would shrink their words.
- `__tagSheet()` lays out one row per hand. It used to lay out one per colour scheme, and since both come off `variant` that could silently show none of a hand.
- Known limit: the kit sizes a tag to the bare gap it finds, so most kit rollers are 0.04 tiles wide. Widening needs a change to what the kit calls a paintable gap.

## Throw-up spacing and letterforms

A throw-up advanced each letter 0.72 to 0.84 of its box so every letter bit into the one before it. On a four-letter handle that read as style; on a sentence a player sprayed it buried a third of each letter and COLDWATER LIES came out as a row of blobs.

- `tagLayout` spaces letters by their outlines. Each letter gives its body as line segments (a traced path, the offset edges of a stroke, or a box for a font letter), cut into 2px bands. Each band is grown by a disc of half `TAG_GAP` (`tagGrow`) and a letter moves left until its grown outline meets the grown outline of every earlier letter on the line. Spacing by bands alone left an A and a V with parallel diagonals under a pixel apart at right angles. Lines nest the same way by columns.
- The bake lays every keyline, then every fill. With the letters apart, the gap between two bodies is always keyline, so a piece has one outline round the outside and a single line between each pair. Drips start at the foot of the outline and go under the letters; they used to start inside the letter and draw a bar through it.
- Letterforms are `TAG_FACES` in `client/shared/tag-strokes.js`, shaped by `TAG_FACE_SPEC`. `bubble` is the traced sheet; `round`, `block` and `sharp` stroke one skeleton alphabet. A keyline is the same path stroked wider, so a mitred letter's keyline and block stay mitred.
- Stroke weight decides whether the counters survive. An E has three arms in one letter height, so above about 0.3 of the ink height the gaps close. The weights were set by rendering the whole alphabet per face and reading it back (`__tagSheet({ faces: true })`).
- The canvas offers a full mitre or a bevel and nothing between. At the sharp face's weight an N or W corner's full point is four half-strokes long, so corners are drawn bevelled and `tagJoinPoly` adds the point back, cut off at `clip` half-strokes. The cut moves out with the grow so the keyline runs round the end at its own width.
- A letter can carry an alternative under a face's name in `TAG_STROKES`. The upright faces use an arched A, since a pointed apex at their weight closes the counter and `sharp` keeps the point. `round` takes its G bar as a separate stroke, since smoothing curls a joined bar into a 6.
- `trace-sheet.cjs` gave the i's dot to the H beside it (the first letter it touched), so every H had a dot and every I was a stem. A small piece now joins the letter it overlaps most. Only H and I changed on re-tracing.
- The traced C is reshaped by hand in `tag-glyphs.js`: the B overlaps its back on the sheet, so the trace bit a hollow out of it, and its mouth traced as a deep cut with hairline slits that the keyline filled into black dots. A re-trace undoes it; keep that entry.
- `tagPreview` (the spray can) bakes with the cache off, since a draft per keystroke would evict the walls in the street.
- Gate: `node scripts/shapes/tagspace.mjs`, in the push chain and `shapes:smoke`. No two letters come closer than the gap, letters in a word touch, every A to Z and 0 to 9 has a drawn or stroked glyph in every face, and no point reaches past 0.8 of a cell. Distances are taken on the outlines by scanline and segment distance, never from the layout's own bands.

## Halcyon Fields tint (`RENDER_TUNE.hfTint`)

`hfTint` 0 puts the quarter back on one hue, byte for byte.

Halcyon Fields (the Glasshouse quarter) is 69 building tiles over thirteen silhouettes, reported from the air as having no glasshouse style. Two causes:

- **Palette.** Every building faces its mass in `PLAIN_WALL` keys (`ty_hf_chrome` [186,198,208], `ty_hf_ice` [218,230,238], `ty_hf_deck`, `ty_hf_slab`): flat fill, `metal: 0.00`, no environment term, no window grid. This is the trap `voltage.json` describes ("pale stone's opposite is not a mirror"). The `chrome`/`frost` families that fix it reached five authored models and no Halcyon tile.
- **Geometry.** 85.4% of the wall area is flat-shaded drum: 2,594 drum faces against 444 box faces over the 23 arms, with zero `windowBay` and zero `neonBlade` calls. `drawFacetDrum` never reaches `wallTex`, shades against a fixed key direction instead of the sun, and marks its faces `flat` so the GL material pass skips them. `derivedTrim` takes wall planes from unyawed boxes only, so a drum-mass building is invisible to the derived kit (five of the registry's ten untrimmed models are here).

The ramps were already varied: 133 calls over 69 distinct lo→hi pairs, all hand-picked. They read as one white material because all 69 are the same hue: 17–29% saturation at the dark end and 2–12% at the light end, and `hfChrome` raises the light dot to a power of 2 or more, so most of each drum sits at the light end where they converge. The variation was all in lightness.

So each tile takes one of eight casts off its own seed:

- A cast is a hue, authored as an angle in the YIQ chroma plane, so `dY` is zero at every amplitude however the table is retuned. That keeps the estate reading as one developer's cladding.
- The nudge scales with the facet's own luminance. A flat offset moves the dark end 19.0 and the lit end 13.7, the wrong way round.
- It's seeded, which is why GLASS 2 can have it: `meshParams` includes `it.seed`, so the mesh memo is per tile and the colour is captured correctly for every copy. A cast off the hour, camera or power state would be frozen at capture (the trap `POWER_NB` rides the group to avoid).
- Trap: hash the seed, never `seed % N`. The tile seed is linear in both coordinates, so a modulo walks the table in lockstep along a street and paints stripes, while passing every other check.
- `HF_AMP` was set against the picture. On a pinned-clock A/B (control 0.00%), 13 moves 7.5% of the frame at a mean of 3.4 levels and 20 moves 14.1% at 4.2. 13 is the bottom of what reads; at 20 two towers of the same type stop looking like the same building.
- Boxes aren't tinted: a palette key is an atlas entry, and a per-tile variant on `texKey` is what the power note forbids.

Trap: `__street` can't measure this. It freezes no clock by design, so the same setting rendered twice moves 49% of the frame. Pin `performance.now`, `Date.now`, `Math.random`, `resFloor` and `perfDS` and the control goes to 0.00%.

Gate: `npm run gl:hftint` ([scripts/shapes/hftint.mjs](../../scripts/shapes/hftint.mjs)), in the `pretest:regress` chain and in `shapes:smoke`. Mutation-tested 7 of 7.

- It finds the polished arms in the loaded tables under `glass/models/` and reads each arm function's own source. Before the arms moved out of windshield.js (2026-10-01) it swept the text instead, and had to bound itself to `drawTypeModelArm`: a sweep for `\n    case '…':` over the whole file collected other switches at the same indent, and the first run reported `skullbob` (a cab trinket) and failed it for not being tinted.
- Its leak check is a source check on purpose. All 152 `hfChrome`/`hfGlass` call sites are inside the building arms and `drawTypeModel` re-arms on entry, so deleting the `finally` restore is unobservable today. It guards a future nested arm.

## Lit drums (2026-09-27)

The mass shader's `aFlat` has a third value, 2: the face's own colour lit as a wall. It takes the key light, shadow, snow and the material block, but `texW` is 0 so the atlas never replaces the colour. `hfChrome`/`hfGlass` tag themselves (`litStyle`) with an albedo carrying the tile's cast and a family, and the drum mesh emits `flat: 2` with that family's `matId`.

Chrome drums take `tile`, because both reflective metal rows leave almost no diffuse and the spiral decks came out black with bright rims from the street. The derived kit already dresses a drum shaft (collars and a `drumfin` rank); it deliberately doesn't hang flat-wall parts on a cylinder.

## Pilaster ranks (removed)

The derived kit used to stand a rank of pale fins on about two thirds of the city: on the frontage between the glazing columns, and on the back wall and the service flank. `RENDER_TUNE.glPier` switched both. They were removed on 2026-10-02. The fins ran most of the height of the wall and stood proud of it, so they crossed whatever the building carried (Precinct 9's badge, painted works names, gable ads), and on most buildings they read as a row of columns bolted to a wall.

The `pilaster` part kind stays for models that author one: the Sentinel, Jolene's, Voltage, Aurelia, the Ascension Gate and a few more. What building the ranks taught still applies there:

- One part draws `n` fins (the `bollard` rule), so a rank costs one `KIT_MAX` slot.
- Give it a trim palette, not a shade of the wall. On this city's dark walls a shade is correct in the mesh and invisible on the building (see `feedback_detail_parts_need_own_palette`).
- Keep it off lettering. Stop the fins under the name, or put the name between them; a lit runner through a name is what `sign:fit` catches.

## The far cloud bank (`RENDER_TUNE.cloudBank`)

Cumulus at true size round the whole horizon: a base at 1.1 km, tops from 2 to 5 km (a thunderhead to 9, with an anvil), 5 to 75 km off. The near deck (below) is about 100 m deep and ends 1.4 km away, so it can't hold a cloud this big. The deck is what you fly through, what rains and what shades the street; the bank is what stands behind it, and the two never meet. Code: `gl/cloudbank.js`, read by `gl/sky.js`.

- **It's a panorama, drawn a slice a frame.** 4096 by 512 texels in 64 slices, so a new picture takes about a second at 60 fps. Three are kept (going out, coming in, being drawn) and they crossfade, so nothing pops. A new one starts only when the eye or the wind has gone 60 m or the light has changed.
- **A picture a second old stands still in a fast aircraft.** Each keeps where the eye was and how far off its cloud is, and the sky shifts the lookup by how far the eye has gone since. Checked by freezing the picture and moving 500 m: every cloud lands where a fresh one puts it.
- ⚠ **How far to shift is read off the mips, never off the texel** (`bkInv`, 2026-12-25). A cloud's distance stops dead at its outline, so a shift by the texel's own jumped there, and 400 m of flying tore every edge into scraps. `meta` holds distance times opacity and opacity; blurred, the one over the other is the cloud's own distance carried out past its edge.
- ⚠ **An eye put somewhere else drops the pictures** (`bankJumped`, over 250 m between two frames with the wind's share taken off). A respawn or a lift used to drag the old place's clouds across, smeared, for two seconds.
- **The first hit is looked for again in short steps**, or neighbouring rays, each starting a different part of a step in, met a cloud's face at as many depths and its shaded side came out as a mesh of dots. A redraw costs about 8% more on a clear day, spread over 64 frames.
- ⚠ **The eye is the free camera, not `acX`.** On foot `acX` is the middle tile of the window and the walker is `freeCam` off it, so reading `acX` would jump the bank half a degree at each recentre.
- ⚠ **Haze is alpha.** Distance takes a cloud's opacity off instead of mixing in a sky colour, so it fades into the sky that's really behind it.
- ⚠ **Every noise frequency times `WRAP_KM` is a whole number.** The clouds ride a constant wind off the wall clock (every player sees the same sky) and the place wraps at 9,216 km, about once a week. A frequency that doesn't divide it jumps the sky then. `cloud-bank-smoke` checks them.
- **The light** is `bankLook`: the sun until it's 11° down, which lights the bases from below after sunset, then the moon, the lit city and the aurora. Sun and moon each take their light off the other, so at dawn the red goes out before the blue comes up.
- ⚠ **The light looks at a softer cloud than the eye does** (`BANK_TUNE.soft`, 2026-12-23). Shade comes from six looks toward the light and two upward. When those saw the eye's cloud, which is solid a few metres in, each look was all or nothing and the shaded side came out in flat grey patches. They now see one that comes up gently, a mip or so blurrier and with less of the fine lumps cut out. The eye's own edge is wider too. Raising the first number much past 0.3 starts to lose the billows. `[0.11, 0.11, 0.5, 1]` is the look before. The cost didn't change measurably.
- **What the bank hides.** Stars, moon, sun disc and aurora are drawn behind it in the sky shader. Satellites and meteors are still 2-D, so they ask `bankHides`, which reads a 96 by 24 copy brought back through a fence, never waited on. The same copy says how much of the sun shows, which dims the lens flare and the sun shafts.
- **The shafts** between the clouds are a second small map: how open the arc from each direction to the sun is.
- **The cirrus** is one tiling map baked once, and it replaces the 2-D cirrus while the bank draws.
- **Weather** is `BANK_WX`, a row a weather. It eases over about ten seconds.

The sky shader is one source compiled twice, plain and with `BANK` defined. The plain one draws until the second has compiled, and whenever the bank is off. `cloudBank` is 0 on `PHONE_TIER`, because no phone has been measured yet. The reflection cube still shows the sky without the bank. In the console, `__cloudBank()` gives its state and `__bankTune` its light, solidity and erosion, live; `__bankTune.snap = 1` takes a weather change at once.

**Cost**, GPU ms at 1920 by 1080 on an RTX 2070 Super, moving, on and off by turns (2026-12-22). The card was shared and its clock moved between rows, so read each row against its own "sky, off".

| | sky, off | sky, on | the slice |
|---|---|---|---|
| Clear, noon | 0.06 | 0.26 | 0.33 |
| Clear, sunset | 0.12 | 1.15 | 0.52 |
| Storm, 15:00 | 0.28 | 1.86 | 2.15 |

A storm is the dearest, since most rays meet cloud. If the slice is ever too much, raise `cloudBankSlices`: the picture takes longer to come round and nothing else changes.

### The near deck's lumps (`RENDER_TUNE.cloudBillow`)

The deck's noise has a second channel, Worley the right way up, which gives heaped cloud round lumps in place of soft blobs, with a brighter rim toward the sun. Its values are put in rank order onto the first channel's, so both have one histogram and going from one to the other changes a cloud's shape, not how much cloud or shadow there is. 0 is the deck as it was. Sheets, nimbus and ice don't use it, and at the deck's resolution the difference is slight.

### The near deck's shapes (`RENDER_TUNE.cloudVolForm`)

Until 2026-12-25 a fair day's cumulus overhead was a smooth white cigar, for three reasons.

- ⚠ **The drift combed it out.** The pattern slid by wind times clock times `1 + 2.2 * height`, so a cloud's top left its own base behind for as long as the page was open: after ten minutes its insides were streaks, and after an hour there was nothing in it. It also went upwind. Now a deck moves as one piece with a fixed lean (`slide` in `gl/cloudvol.js`), and `draw` adds the drift up from the wind (`uDrift`), so a change of wind can't throw the sky across. This part has no switch. `cloud-bank-smoke` fails if height or the clock gets back into it.
- **A weather cell was one ellipse,** 15 tiles by 45, which the noise hardly cut into. A heaped, dry cell now breaks into separate heaps with lumps down to 1.5 m near the eye. Stratocumulus breaks up the same way. Stratus, rain and storm cells keep their lid.
- **It had nothing to shade with.** By day the shade tint was 0.9 beside a lit side at 1. `deckShade` in `windshield.js` brings a light tint down to the bank's own shade, by day only, and a point under thick cloud gets less of the sky, so an underside is grey with a light rim.

The deck is marched at a quarter of the frame's size, so an outline was about 25 px of ramp at 1080p. The composite steepens it (`uCrisp`), on the opacity only: with the colour sharpened too, every edge had a bright line inside it. `cloudVolForm` 0 puts back all of this but the drift. **Cost:** none that shows. 4.3 ms of GPU time at 1080p with the sky filling the frame, the same as before, on a shared RTX 2070 Super.

⚠ Under load the governor takes the near deck off, so a bench on a busy machine can show a sky with only the bank in it. Force it with `glCloudVol` 1 before judging a picture. `tools/sandbox/cloud-near.html` draws the deck by itself at the game's height, size and colours; `cols` sets what each column changes, and `t0` how long the page has been open.

## Cloud deck on the depth buffer (`RENDER_TUNE.glClouds`)

`glClouds` 0 puts the 2-D deck back.

No test had ever run the clouds: `drawVolumetricClouds` returns immediately without `wxField`/`acX`/`acY`, and `viewRenderSmoke`, `framecost` and every Modelshop bench pass none. Every frame cost previously recorded was for a cloudless sky. `npm run shapes:clouds` measured the deck at 2,757–9,460 canvas calls a frame (median 5,386), against 17,400 for a whole city block.

On the GPU each card is a quad: 1,200–1,595 canvas calls saved and 0.5–1.0 ms on a 640×360 frame, and the deck matches the 2-D one to 0.09–0.23% mean colour. That figure is only meaningful beside an ablation, so `__glClouds()` renders a third frame with no deck: the deck is worth 2.9–10.4% of the frame.

- The pass clears colour but not depth. Cards test against the city the world pass just wrote, so a thirty-storey block can stand in a 1,600 ft overcast and the mass is never uploaded twice. Clearing depth too puts every cloud in front of every tower, which looks like the port did nothing.
- It's a second hook at a second moment. The deck collects after the world blit, so a sink the world pass reads would fill and never draw, silently (the Curtain's trap).
- The sort is kept: cards are translucent, so composite order changes colour; depth only decides what the deck is behind.
- Every card gets the full treatment. In 2-D a card wider than 26 px gets a sun-raked gradient and value-noise mottle and smaller ones blit one of twelve top-lit sprites; the fragment shader solves the two-circle cone per pixel and reads the curdle tile, so there's no tier. Same argument as the mesh capturing at `ADORN_NEAR`.

## How the cloud volume is lit (`cloudVolPhase`, `cloudVolMs`)

Until 2026-11-16 the volume (`gl/cloudvol.js`) lit a sample by sliding between the shade and lit tints on four short sun steps, a powder term and a height ramp. Brightness didn't depend on where you looked, so a cloud in front of a low sun was the same grey as one beside it. Now:

- **Phase.** Two Henyey-Greenstein lobes, forward `g` = `cloudVolPhase` (0.6) and back -0.3, divided by their side-on value. A cloud seen across the sun is as bright as before; into the sun its thin edges go white over a grey body, the silver lining. 0 puts the view-blind light back.
- **Octaves.** `cloudVolMs` (3) sums Wrenninge's scattering octaves off the one light march, each with half the extinction and eccentricity of the last, so a thick body stays light inside. The cheap path uses 1.
- **Light march.** Six steps of 0.3 to 3.5 tiles (9.4 in all), the far three reading their own coverage, so a tall top shadows its base. Once the view ray is under 15% transmittance only the near three run.
- **Sun and sky apart.** The sky light is the shade tint at the base rising half way to the lit tint at the top; the sun then pulls toward the lit tint, so a sunset colours only the sunlit side. Over full strength it adds on top, clamped, because the march target is RGBA8.
- **A firm edge** (`cloudVolEdge`, 0.5, 2026-12-24). A heap's density used to climb in a straight line from nothing at its outline to full only at the noise's peak, so most of a cumulus was thin and the sky showed through it a long way in: 56% of its pixels were under half covered. A real one doesn't thin toward its edge. Dry air mixed in evaporates some droplets whole and leaves the rest alone (Beals 2015), and at 0.3 g/m³ in 10 µm droplets light goes 20 to 30 m between droplets, so the edge is opaque within a pixel. `firm` in the density brings a heap up to half of full just inside its outline and follows the old body from there; the middle, and how much light it stops, are as they were. That figure is now 39%. Liquid heaps and the cumulonimbus only: a sheet, rain and ice do fade at their edges. It's in the shared density, so the shadow on the city is the same cloud. 0 is the old rim.
- **Powder eased** (`cloudVolPowder`, 0.6). Schneider's term took all the sun off a thin sample, so a rim was grey as well as thin, which read as smoke. It now takes at most 0.6 and lets go by a fifth of full density, as takram's open source clouds do (theirs: 0.8, gone by a tenth). 1 is the old term.
- **Integration is unchanged.** A step's weight is `T·(1 - e^-σdt)` times a colour that's already per unit albedo, which is the analytic integral over the step, so brightness doesn't move with `cloudVolSteps`. Hillaire's energy-conserving fix is for a raw scattering coefficient and doesn't apply.
- **The cards don't follow.** `gl/clouds.js` solves the 2-D painter's gradient exactly, so a silver lining there means changing both painters. During the 0.8 s crossfade (`st.volMix`) a cloud near the sun brightens a little.

`tools/sandbox/cloud-edge.html` draws a cumulus field from the street, level and above with one edge setting a column, and `?show=a` gives the share of each cloud that's under half covered. `tools/sandbox/cloud-bank.html` does the same for the far bank and `BANK_TUNE`; its edges were measured at 6% under half covered before haze, so the bank was left alone.

`tools/sandbox/cloud-light.html` (serve the repo root) draws the volume with no game: the same deck into the sun, side-on and with the sun behind, at phase 0 / 1 octave and at the defaults, then a sunset with the sun held at the horizon against one under the deck, and the shafts off and on.

## Cloud shadows on the city (`RENDER_TUNE.glCloudShadow`)

Since 2026-11-16 a cloud between the sun and the city shades it. Before that the only link between the weather and the light on the ground was `sunFx.cloud`, which dims the whole sun by the weather word, so a fair-weather cumulus put no shadow anywhere.

- **The bake** (`bakeShadow` in `gl/cloudvol.js`): after the march, a 128×128 R8 map over the coverage map's span (±56 tiles, 0.9 tiles a texel). Each texel marches eight steps from the cloud base up the sun to the top through the same `density()` the clouds are drawn with (`DENSITY_GLSL`, shared by both programs) and keeps `1 - e^(-1.3·depth)`. So a shadow is the shape of the cloud above it, not of its weather cell. About 130k texture reads; built on first use, so the ballpark never compiles it.
- **The overcast sheet is left out** (`uSheet` 0 in the bake). An overcast day is already dimmed by `sunFx.cloud`; counting the sheet again made a grey day black.
- **The read** (`gl/cloudshadow.js`): a point goes up the sun to the cloud base (`uCloudSlope`, the sun's ground offset per unit of height) and looks the map up there, fading over the map's outer eighth. The walls take it into `shK` as `max`, like the prop map, so a wall in a building's shadow under a cloud is no darker than either. The road darkens by at most a hull's darkness (`min(0.4, sun.alpha)`), and the building-shadow hulls (ground range 3, `uOver`) fade under it, because there's no hard shadow without direct sun.
- **One frame late, kept in world tiles.** The deck is collected after the world pass, so the world reads last frame's bake. The bake stores its centre in absolute tiles (`vol.ox + coverOff`), and the read takes off `wc` (the window centre), which is the frame `vWorld + uWc` puddles already use. A map older than 0.5 s is ignored (`CLOUD_SHADOW_STALE_MS`), so nothing hangs over the city once the cards take the deck back.
- **Units:** the wall reads it on unit 14 and the road on 11, the first free on each.
- **Only while the volume draws.** With the card deck (auto under load, F9, phones) there's no bake and no shadow.

## Sun shafts (`RENDER_TUNE.glSunShafts`)

The haze in a view is sunlight the air scatters toward you, and air standing in a cloud's shadow has less to scatter. So the shafts are a darkening, never an added light: the lanes of shaded air are darker and the lit ones between them read as beams. The fog colour already is the lit air, so adding light would brighten every hazy day.

- **On the city** (`airShadow` in `gl/cloudshadow.js`): eight samples of the shadow map along the view ray, below the cloud base, and the fog colour darkens by the mean, up to 0.6 at full strength looking toward the sun and about a third of that looking away. Only where there's fog to darken (`fog > 0.01`), so a clear close-up pays nothing.
- **On the sky** (the march in `gl/cloudvol.js`): a ray going up crosses the air to the cloud base in 16 steps, and the shaded share becomes a black veil in front of the cloud, at most 0.6, faded in over the first few degrees above level so the beams don't end on a line at the horizon. The air's haze is `vol.air`: 0.015 per tile of clear air plus half the height fog.
- **The bake runs before the march now**, so the sky reads this frame's map; the walls and the road still read last frame's.
- The shafts follow the sun down until just after sunset, and need the volume, as the shadows do.

## The deck from the street and up close (2026-11-28)

- **The base is never under 80 storeys** (`SKYLINE_Z` in windshield.js), half again the Solenne's crown. Fog and every other weather included.
- **The grazing fade.** From under the base, a ray a few degrees over level meets the deck 50 to 76 tiles off, and that far edge lined up with the third storey of the block across the street, so it looked like a base at the third storey. The march (`graze` in gl/cloudvol.js) thins the deck between 9 and 23 degrees up, only from more than 2 tiles under the base. Raising the base alone doesn't fix this: the far edge always sits low on the screen.
- **Steps grow from the eye.** Where a ray starts in or near the cloud (`t0` under 4 tiles), the march spaces its steps as the square, so the cloud next to the eye isn't sampled in tile-and-a-half steps. Those were the checkered grain when flying through a base.
- **The near blur.** Within 8 tiles of the hit the composite widens from the 2×2 tent to a 3×3 of bilinear taps 1.5 texels apart, about 6×6 march texels. Depth still comes from the one texel, so the blur doesn't move the cloud in front of a tower.

`tools/sandbox/cloud-light.html`'s last row has all three: the street looking level, just under the base and inside it.

## Cloud genera

The volume draws ten kinds of cloud, after the WMO cloud atlas, and lights each one its own way. `tools/sandbox/cloud-light.html` has a row for each.

- **Where a genus comes from.** The coverage map is RGBA: coverage, then three genus channels per weather cell (`cellGenus` in windshield.js). `cb` is cumulonimbus, `heap` runs from stratus (0) through stratocumulus (about 0.5) to cumulus (1), and `rain` is nimbus. A storm cell is a cumulonimbus. A rain cell is a cumulus congestus on a heaped day and a nimbostratus on a flat one. A dry cell takes the day's `CLOUD_CUMULUS` with its own wobble, so one sky mixes cumulus and stratocumulus. A cell that names no genus (the ballpark's) falls back to its storm flag and `vol.cum`. Clear air carries the day's heap, so a cloud's filtered edge keeps its genus.
- **The upper decks are the day's, not the cell's.** `CLOUD_UPPER` gives each weather an amount of cirrus, cirrostratus, altocumulus and altostratus (`vol.upper`, the `uCirrus` to `uAltoSheet` uniforms), laid over the whole map. `cloudUpper` rolls each amount by up to 45% either way every two real hours, so two clear afternoons differ. They only show while the deck is drawn, which needs at least one weather cell.
- **Shapes.** Cumulonimbus is one tower through all three decks, ignoring the gaps between them. It glaciates near the top and spreads into an anvil that reads the coverage six tiles upwind, so it overhangs the lee side, with mammatus pouches under the overhang. Stratus is a flat lid on the bottom of the low deck. Stratocumulus is cut into cells by the detail octave. Nimbostratus fills the low deck deep, with a ragged base. Altocumulus is small heaps on a finer grid. Cirrus is noise stretched along the high wind and squeezed across it, with a sine in it for the hooks.
- **Light.** `density` returns the ice share of each sample: the high deck and the top of a cumulonimbus. Ice uses a single Henyey-Greenstein lobe at 1.35 times the water `g` (capped at 0.88). It has no powder and is whiter in the shade, so cirrus is faint side-on and bright round the sun. The cirrostratus veil carries the 22° halo, red on its inner edge, at 0.12 strength. The storm tint follows the cumulonimbus and nimbus channels only below the upper tower, so a cumulonimbus has a slate base under a sunlit top. A nimbostratus base loses up to 30% of its sky light.
- **Lightning lights the cloud.** `vol.flashes` holds the four brightest live strikes from `st.bolts`: position, then brightness from a sharp return stroke and a flickering tail. The march adds `uFlashCol` around each one, falling off over about 4.5 tiles and through the cloud in between, strongest low in the cell.
- **Cost.** One extra texture read for a cumulonimbus anvil, three per sample inside a cumulonimbus, and a four-strike loop per lit sample that skips strikes at 0. Not yet measured on the route bench.

## The deck's own sunset (`vol.sunCol`)

`sunFx.elev` is 0 from sunset on, so the deck went from being lit by a sun on the horizon to being lit by nothing. A cloud a mile up still sees the sun after the street has lost it, from below. The volume now takes the same arc carried below the horizon (`ce` in windshield.js, held at -0.15, about half an hour of game time each side of the day), with a sun colour of its own (`uSunCol`) that warms toward the horizon and reddens past it, and a strength that holds up while it does. The light march does the rest: from a base the march toward a sun under the deck leaves the cloud at once and is lit, while from the top it goes down through the cloud and is shaded, so the bases glow orange-red under dark tops. By day `uSunCol` is the lit tint and nothing changes. Dawn is the same in reverse. The 2-D card deck doesn't follow.

`tools/sandbox/cloud-shadow.html` shows the deck from straight above beside the shadow the bake lays on the ground, with the sun overhead (same shapes) and low in the east (slid west by base × cot elevation), and compiles the wall and road programs.

## The day's cloud floor is drawn as clouds (`RENDER_TUNE.skyFloor`)

The server's sky opens at a floor (`baseCloud`: 0.4 cloudy, 0.7 overcast, 0.72 rain, 0.8 storm) and the cells thicken it. Until 2026-11-09 the renderer drew only the cells, so an overcast day was a grey tint with two or three clouds in it. `skyFloor` 0 puts that back.

- **Floor clouds** (`stepFloorCells` in `client/shared/wx-cells.js`): small cloud cells on a 14-tile lattice round the viewer, more of them as the floor rises, drifting on the day's wind. They join the weather's cells in the dome sprites, the card swarm and the volume's coverage map. They're render only: nothing samples them, and `st.cells` doesn't hold them, so rain, lightning and `sampleWeatherCells` never see one.
- **The sheet** (`floorSheet`): from a floor of 0.45 up to 0.7 the gaps close. The volume gets a stratus layer across the bottom of its slab (`uSheet` in `gl/cloudvol.js`), and the 2-D sky's overcast veil thickens by the same amount.
- **It stays per region.** The packet's `baseCloud` is the viewer's own floor, cut by the region's `dryness` on the server (`floorAt` in the weather plugin's snapshot), as `sampleWeatherAt` cuts it.
- A floor cloud takes a ninth of a weather cell's puffs and two dome sprites. On the 2-D path the deck's median cost in `shapes:clouds` went from about 5,400 canvas calls to about 8,200.

## Nothing in the cloud deck is cut (2026-10-02)

Reported as clouds popping in and out, with fake shadows under them. Every pop was a hard threshold somewhere in the deck, and every shadow was a dark shape drawn on open sky. The rule now: anything that enters or leaves the sky fades, and nothing dark is drawn outside a cloud's own outline.

- **Dark shapes, removed.** Each dome sprite had a "grounding shadow", a flat dark ellipse wider than the cloud and hung below it. Each near card puff had an occlusion pool: a near-black disc sorted behind the lobes. The lobes are nearly opaque at the core, so what showed of the pool was the part outside the puff. Both are gone; the base slab and base lobes (`CLOUD_CARDS`, `litBias` about 0.1) shade the underside from inside.
- **Dome sprites** fade in from 70 to 60 tiles and, with the deck live, fade out from 52 to 40. They were cut at 70 and at 44.
- **The volume** thins over the last 30% of its march (`uFar`), the same band the dome sprites fade in over. The march used to end in a wall at 48 tiles, about 9° above the horizon from under an overcast. Cells are taken by their near edge (`d - r`), not their centre.
- **Thermal caps** grow in from zero between 250 and 600 ft/min and fade over the last 8 tiles inside the edge of the columns the view collects. They arrived at 35% strength (floored to half by the card pass), and every tile crossed brought a ring of them in or out at 30 tiles.
- **The puff budget is a reach.** It was spent nearest cell first with a hard stop, so two caps swapping order at the end of the queue blinked, and `cloudQ` follows the live frame time, so the stop moved whenever a frame breathed. Now puffs fade over 6 tiles past `st.cloudReach`, which eases toward wherever this frame's budget ran out.
- **A cell's seed is its identity.** The server crops the cell list to the viewer and the seed was the list index, so a cell coming into range re-scattered every cell after it. It is a hash of radius, drift and strength, which are fixed for a cell's day. A packet also no longer re-seats a cell that is within a step of it: the server advects in 30 s steps and the client glides, so each `flight_ctx` hopped every cloud back by up to half a tile.
- **Volume and cards crossfade** over 0.8 s (`st.volMix`). The governor, the frame-time verdict and F9 each swapped them in one frame.
- **The frame-time probe keeps the volume.** It ran the cards for 1.5 s to compare, which under 30 fps meant a different set of clouds for a second and a half about once a minute. It now runs the volume at an eighth of the resolution and 16 steps, which draws the same clouds, softer.

Measured in the Modelshop by flying a free camera north at 1.5 tiles/s over open ground with the clock pinned, counting sky pixels that change by more than 24 levels between frames. Clear day (caps, one cell): the worst frame went from 7,741 to 1,161 pixels and frames over six times the median from 65 to 5. Cloudy: 1,209 to 1,127, all of it rain. Trap: `freeCam.x/y` is added to the craft, which already sits at `mapCenter + mapOffset`, so a harness passing the sub-tile offset to both moves the camera twice and reads every tile crossing as a pop.

## Flying things write depth (`RENDER_TUNE.glAirDepth`)

The **What flies in the depth buffer** slider; 0 puts both back.

Reported as clouds drawing in front of geese. A billboard is kept out of the depth buffer by `gl/billboards.js` so a bush can't punch its alpha-shaped hole in it. That's right for ground objects, but it leaves nothing for the one later pass (the cloud deck) to test against: at the birds' pixels the buffer held ground hundreds of tiles away, so the deck painted over the flock however low it flew.

- Air contacts took the same opt-in. `bakeContacts` pushed a bogey through the same funnel with no depth. The flag reaches that quad (asserted in the browser, `depth: true` on and `false` off) and the frame is pixel-identical either way; swept over three ranges and four altitude bands, no scene put the deck in front of a bogey. That path now only runs with `glShip` at 0: every contact is real triangles (`contactIsSolid`), so the card, its per-frame `texImage2D` and the 700 px guard (above which a close bogey painted over the composited city) are gone by default. The opt-in stays for the solids-off case.
- Ground billboards (trees, bushes, rocks, street actors) must not opt in: a cloud is never in front of them, so they'd pay the cost and get a hard-edged silhouette for nothing. With no billboard asking, the prepass doesn't run, which is why flag 0 is the shipped renderer.
- It's a separate depth-only prepass (`colorMask` off), not a raised alpha cutoff on the one draw. Discarding below 0.5 would delete every texel between the old 0.004 cutoff and 0.5 from the picture: a goose's antialiased rim, and on a contact the canopy glass, nav-lamp glow and exhaust. The colour pass is byte-for-byte unchanged.
- The quad's own alpha counts in the prepass only. A flock fading into haze is drawn partly transparent, and a 40%-present shape taking 100% of the cloud behind it is a bird-shaped hole in the deck, right where flocks spend most of their time.
- Trap: `depthFunc` matters in that file now. The prepass lays the quad's depth first, so under GL's default `LESS` the colour pass fails at every pixel and the bird vanishes. Every pass already sets `LEQUAL`; this one depends on it.

Checks: no headless harness reaches a draw call (they install a GL hook returning a bare canvas). `npm run gl:fauna` asserts the data (what flies asks, what walks doesn't, no other producer does, 0 removes it), each mutation-tested. `__glGooseSky()` in the Modelshop measures pixels. Over a whole flight at 640×360, the share of the flock's pixels readable under the deck went 74.7% → 84.3% in rain (worst frame 39% → 74%), within a point of that for cloudy, storm, snow, ash and dust, with 0 pixels outside the flock moved. The control is `clear` (deck at 7.5 tiles): 90.4% → 92.9%. What's left is the screen-space haze band and whiteout flood, which can't be depth-tested and are correct. GLASS 2 only: in 2-D the deck paints over the finished world.

## Baked billboards are for landmarks

`markBillboard` paints a 2-D adornment into a canvas and hands it to `gl/billboards.js` as a quad, re-baked at the live camera every frame (`fresh: true`) so it lands where the 2-D pass would. That's a canvas repaint plus a `texImage2D` per instance per frame: fine for the six marks it was written for (a statue, a gate, a sign, pylons, a bay, a no-fly tile), ruinous for masts, lattice towers and neon blades on ordinary buildings. Routing those through it for an afternoon measured a cockpit framerate below GLASS 1. Three of the six have since left it on GL: the statue and the bay are solids in `BAY_SINK`, and the pylons are `emitWire` strokes drawn during the sweep. The gate, sign, plaza and no-fly tile still bake, because their boxes only reach the per-model mesh capture and their lettering is raw canvas.

- Trap: never put `dx`/`dy` in a cache key. They're camera-relative, so all three callers minted a new key per frame: an unbounded canvas leak on the windshield side and a 256-entry GL texture cache turning over in seconds. `markBillboard` now prefixes `MARK_TILE`, so callers name only what varies within a tile.
- Trap: eviction. It took the oldest-inserted entry inside `textureFor`, and the oldest are the stable keys (a bush, a cactus, the gate) already queued in `batches`. `gl.deleteTexture` on one leaves a batch sampling a dead texture: a region's scatter turned bright pink and a gate drew as a hovering bush, only from an external camera with many masts in view. Eviction now runs once at the top of `upload` against this frame's keys and refuses to delete a live one, which turns a cache miss into a slow picture instead of a wrong one.
- `glLastFrame().bbTex` reports the cache size.

## Depot shed as geometry (`RENDER_TUNE.glBay`)

The **Depot in the depth buffer** slider; 0 puts it back on the canvas.

`gl/ownship.js` is now `gl/solids.js`: flat-shaded triangles that write depth and aren't culled. The rig was the first user; the depot shed is the second. The shed is the one building drawn at a fixed size by its own function, so it's in `MASS_EXCEPT`, never reached the GL mass, and was painted on the canvas after the city. `markHidden` answers whether the whole mark is covered; a shed is a tile wide and a third of a storey tall, so behind shops it's mostly hidden and never all hidden, and it drew whole. From the cab, a shed four tiles out behind a warehouse two tiles out: canvas drew 57% of a fully covered building, depth buffer 0%. With the wall a tile further back: 25% hidden against 85% (the rest is the ridge genuinely above the wall).

- It can't join the mass. The mass buffer is cached per map window; the shed's roller door opens as a truck approaches and its palette flips between interior and exterior reads depending on which side of the walls the eye is. Both are per-frame answers, so it would rebuild the window every frame.
- It's collected inline, before the hook. Other marks are `emitFace` closures run at flush, after the GPU pass, when every sink is null (the Curtain's trap).
- The sinks take the polygon whole. `drawVehicleBay` clips faces against its own near plane for 2-D; handing a pre-cut polygon to a depth buffer makes the shape depend on viewpoint (127 faces from the road, 40 from a quarter turn round).
- Trap: don't hand-wind a world-space quad. The name board went to the decal layer as four world corners in reading order. A `cull` decal is one-sided by NDC winding, and reading order in the shed's local frame survives rotation only up to a mirror, so the lettering was culled on the two `ent` facings where it faces you. `emitSurfaceText` takes screen points and recovers the quad through `cam.unproj`, which can't mirror.
- Lost: the 1px `stroke` outline, so the GL shed is a shade flatter at the corners (2.7% of a close cab frame, all inside its silhouette).
- Trap: a `gl/solids.js` record with no normal is read as a light. It skips the night dim (`uWLDim`) and the city's lamps and keeps its own colour. The shed's outside faces (the ones painted in `ex`) carry a normal and `amb` (`out` on `bayFace`); the inside and the fittings don't, because a lit workplace keeps its own light. Before that, Coldwater Regional's two hangars stood pale and flat after dark beside a city the mass pass had dimmed a second time.

Gate: `npm run gl:bay` ([scripts/shapes/bay.mjs](../../scripts/shapes/bay.mjs), in `shapes:smoke` and the push chain) checks the geometry arrives and stands up, the outside carries unit normals that never point down and the inside carries none, orbiting the camera moves none of it, moving the camera inside its own tile moves none of it, `glBay 0` collects none, and a GLASS 1 control still paints one. The `cam.ox/oy` check compares two sub-tile camera positions; a bounding-box check couldn't fail.

### One world scale for aircraft

`CONTACT_SIZE` is solved against the storey (3.5 m, so a tile is about 17.9 m), and `OWN_EXT_MUL` is 1, so your own aircraft draws at the size everybody else sees. Up to 10 m an aircraft is true size; above that its drawn span is 10 × √(real ÷ 10), so a Twin Otter is 14 m and the An-124 27 m. `chaseBack`/`chaseUp` were scaled by the same 1.84 the prop grew by, so the resting chase frames her as before.

**Aircraft are true height too (2026-10-08).** `CONTACT_VS` (1.6) stretched every drawn model's height, a leftover from when a contact was a speck. Buildings are not stretched (a storey is 0.196 tiles up and across), so a Twin Otter stood 10 m tall. Every height that has to agree with the drawn model now asks `vsOf(cls)`: 1 for the aircraft classes in `AIR_CLS`, 1.6 for boat hulls, the rig and the racer, whose sea and road are tuned to it (`boatride.mjs` restates it). The same day the Mule's mesh gained span in units, 2.048 → 2.484, with the nacelles moved out rigidly and nothing inboard of the fuselage touched, because her body was 22% long and 45% tall for a Twin Otter's span. `CONTACT_SIZE.prop` fell to 0.317 to hold the 14.1 m span. Whatever reads a class as a SIZE (the chase standoff, the shadow, the preview distance, the on-screen box estimates) reads `FRAME_SIZE`, which keeps her at 0.385. The truck and the hydro boat keep their own scale (`OWN_EXT_MUL_BY_CLS`), because the road and the sea are drawn at theirs. People (`ACTOR_S`, 1.75 m) and trees (`TREE_S`, about 7 m) are true size through `_trueK`, which is `_propK` without the seat's `propMul`. Birds are too: `BIRD_M_PER_TILE` in birds.js is 3.5 / 0.196, the flock sim and murmur.js convert every metric figure through it, and each species' drawn wingspan is the real bird's (`FAUNA_TILE` off `GOOSE_SPAN`, then the row's `scale`). See [systems-fauna.md](../systems-fauna.md).

### The aircraft hangar is the same shed

An airfield's hangar tile (`flags.aircraft_hangar`) derives as `mark: 'bay'` with `bk: 'air'`, and everything that sizes the shed asks `bayDims(cell)`: the drawer, the door sensor, the CFIT roof probe, `groundObstructionAt` and the occluder slabs. `HANGAR_BAY` holds every airframe but the Leviathan. A tile that also carries `flags.heavy_hangar` derives `bk: 'heavy'` and gets `HEAVY_BAY`, a shed 1.8 tiles square that holds her (1.51 across, 1.72 long, 1.17 to her fin). It overhangs its tile by about 0.4 on every side, so site it where that lands on apron or water, never a runway; Coldwater Regional's is at 930,904, at the end of the east taxiway. `isAirBay` is true for both. Only the floor, its paint and the fittings differ between the two kinds; the shell, the roof, the lights and both sinks are one code path. The door's picture is shared too; what drives it isn't.

- The height isn't just for the fin. The maintenance view's 3/4 camera orbits inside the building, and a truck-height roof would put it on top of the roof.
- The angle-driven cutaway is off (`BAY_CUTAWAY_ON`), but a service cutaway isn't: while a depot's bay is open on the glass (`.ds-bay.open`, read once a frame by `bayServiceUp`), `bayCutaway` returns 1 for the shed the eye or the vehicle is in. The canvas fades near faces as it always did at `cut` 1. GL has no fade, so `bayFace` drops the roof (`cut` faces) and every non-`keep` wall on a side the eye is outside of (`gone`, a bit per side, in the shell cache key). The occluder already skips a shed at `cut` > 0.5. It's a mode the player opens, not a function of the angle, which is what the old cutaway got wrong.
- `setBayVehicles` takes any own ship and any contact on the ground, not trucks only. An aircraft rolling at a door used to find it shut. The cockpit marks a ground contact with `groundZ: 0`, not `onGround`, so both are read.

### A hangar door has a motor and a memory

The depot door is a pure function of where the trucks are (`bayDoorSense`). A hangar's isn't: `bayDoorOpen` hands an air bay to `airDoorOpen`.

- Outside, it's the depot's approach curve: up as you taxi at the door, down again as you roll away down the taxiway.
- Inside, it's up for an aircraft that came in through it, for the own ship with her engine running (`altOn`/`engineOn`) and for a contact rolling faster than 2 kt. Otherwise it's down, which is where Launch and Maintain put her.
- It travels at `AIR_DOOR_RATE` (half its height a second), so an engine start on the floor is a door you watch go up.
- Trap: a position curve can't do this. Launch stands her with her nose a hand's width off the door, so a curve either holds it up the whole time she's parked (the old whole-shed `IN_SENSE` did) or lifts it after she's through. And the field's ramp used to be next to the door, so every aircraft parked there held it open all day.
- Trap: the memory is keyed by world tile (`airDoorKey`, from `mapCenter + mapOffset`), because `dx, dy` move every frame. The first caller in a frame moves the door and the rest read it, so the occluder and the drawer agree. A door nobody asked about for a second snaps to its answer. `setBayVehicles(null)` forgets every door; the gates use it between cases.
- Nothing collides with a hangar door. `groundObstructionAt` is the truck's probe; an aircraft on the ground has no CFIT sweep.

Gate: [scripts/shapes/hangar.mjs](../../scripts/shapes/hangar.mjs) (in `gl:bay`, `shapes:smoke` and the push chain) checks the hangar arrives at its own ridge, orbiting doesn't change it, every airframe fits through the door (the Leviathan through the heavy bay's), under the head and inside the shed (`hangarFit`). On a clock it drives: the door opens for an aircraft taxiing at it and comes down behind her, stays shut for one put on the floor cold, rolls up (not appears) when she starts her engine, and stays up for one that taxied in and shut down.

Trap: every harness installs a GL hook that returns `null` (the no-WebGL2 path), so none reaches `drawSolids`. A stale identifier in that function passed all 26 shape gates, `client:smoke` and `imports:smoke`, and killed the GL pass on the first real frame. Use the Modelshop, A/B on `RENDER_TUNE.glBay` with everything else fixed.

Trap: don't cache-bust the import (`import('…/windshield.js?v=' + Date.now())`). It builds a second module graph; `install.js` imports `installGLWorld` from the unbusted specifier, so the hook lands on the old copy and both sides of the A/B come back pure 2-D and identical. Reload the page.

## Signal masts on the depth buffer

Reported as lamp posts showing through buildings. `drawStreetLamp` had already moved to the depth buffer (`npm run worldresidue` said so). The culprit was the signal mast: a pole, a cantilever boom, two hanging heads and a cobra-head street light on the same pole. It still painted on the 2-D canvas after the GL city, hidden only by `groundHidden` at its base (one point, all-or-nothing) and later `beginOcclusionClip` (a ~5 px cell grid eroded by one). A mast with a visible base drew in full, and the head is exactly the part behind the building.

It's drawn during the sweep now: steel through `emitWire`, plates through `emitDecoFill`, lenses as baked decals, lamps through `glowPool`. The world pass leaves 0 painters and 0 faces on the canvas, and `worldresidue`'s allow-list is empty.

- Moving off `emitFace` is the fix: a queued closure runs at flush, after the composite has nulled every sink, so it can't reach the stroke, decal or light layers.
- A lens is an octagon and a decal has four corners, so a lens is a baked texture on its bounding quad (not a six-quad fan; three lenses, two heads, two masts per junction), keyed with no camera term.
- Trap: `emitDecoQuad` takes projected points and `bp` returns a bare `[sx, sy]`. Passed that, `cam.unproj` returns null and the quad silently falls back to the canvas; the census caught twelve lenses still painting over the city.
- A lit lens's local `face` shadowed the `face` parameter: harmless with screen-space corners, wrong once a direction is needed.

Measuring it: only partial occlusion is a test, since the old probe also hid a fully covered mast. In the Modelshop with pinned clock and dice, an occluder over the mast's right sliver hides 2%, one covering its width hides 99%, and clear air is 125–200 px against a 9 px noise floor. Three things had to be pinned first:

- the clock (two renders differ by ~100k pixels from drifting clouds),
- `Math.random`,
- the CSS box: a canvas with no CSS size is resized by `paintWindshield` off its previous backing store, shrinking 760→418→255 over three renders.

Its own visors hide the lamps too (2026-12-26, `RENDER_TUNE.signalPull`). A lens, the status strip and the street light's glass took the mast's 0.02-tile pull, which is deeper than a visor (0.009) or the luminaire (0.010), so from above or from the side every lens drew through its own hood. `lampPull` gives them about a pixel's worth of depth instead, which grows with range and is back at 0.02 where a visor is under a pixel.

- The white hot core is painted in the lens (`signalHotKey`), not laid over it as a glow. The light layer pulls every glow 0.05 tiles (`LIGHT_PULL`), so a core drawn there shone through the visor that hid its lens. The coloured halo is still a glow, stood at the visor's mouth.
- The occlusion cull (`gpuHidden`) asks about a box of `GPU_SIG_HALF` round the junction, not the tile: a mast's street light hangs over the next tile, and the tile's box dropped the whole mast while that end was in view. `signalGeomSmoke` checks the box holds the mast and the pull stays under the visor.
- Measured in the Modelshop on Marrow with the clock pinned, lit against dead: a low building in front of the heads leaks 0 of 430 px, and a willow cuts them leaf by leaf.

Don't toggle `glDeco` between renders: that put the baseline at 183,666 px on a 125 px mast. Reload between configs, as with any flag the derived kit reads.

## Echelon fittings on the depth buffer

Reported as the Echelon's lights showing through buildings. Her hull was already in `gl/solids.js`, but everything bolted to it came from one `emitFace` closure run at flush. The pad ring, rails, mast and radar bar, deck lamps, helipad perimeter lights, amber beacon, sidelights, wake and auto-land guidance dome are now drawn during the sweep: strokes via `emitWire`, lamps as hard sprites, the wake's foam V and bow moustaches as flat world quads via `emitDecoFill`, blooms via `glowPool`. `worldresidue` reports 0 painters and 0 faces again. Behind a low warehouse in the Modelshop: 0 leaked pixels, against 14–33 with `RENDER_TUNE.glShip` at 0.

- The fittings follow the hull, not the flag. If the collect throws or `glShip` is 0, the hull stays on the canvas and so does the original closure, because depth-tested fittings on a hull that draws through the city look worse than either.
- `emitWire`'s default pull (0.6 tiles) exceeds her half-beam (0.083 at `YACHT_SCALE`) and would slide a far-flank rail in front of her near side. These take `FACE_EPS`.
- Trap: a continuous value must never reach a decal key. The wake's turbulence fill took alpha from `spd`, minting a texture whenever the throttle moved (the unbounded-cache bug). Throttle now rides instance alpha and the colour is one of two.
- The same pass fixed every rooftop helideck, since `padCatchVolume` is shared; no census scene had ever carried a pad.
- A ship with deleted fittings also leaks nothing, so `scripts/shapes/yacht.mjs` counts the stroke, sprite and decal sinks with her in the scene and with the sea empty; all three must grow.
- From dead astern she used to show both sidelights, the far one painted over her hull. Now it's red 0 / green 9 at one heading and red 9 / green 0 at its mirror, per the rule of the road.

## Ground-pass dressing (`emitGroundLate`)

Reported as windsocks disappearing and missing runway lights. `SPRITE_SINK`, `STROKE_SINK` and `DECAL_SINK` are armed inside `drawWorldObjects`, so they're null throughout `drawGroundSurfaces`: every airfield drawer took its canvas path and the opaque GL canvas was blitted over it. At Coldwater Regional, 72 of 72 edge-light ops and 4 of 4 windsock fabric ops ran before the blit.

The ground pass now pushes a closure that the world pass runs beside the shadow drain (the seam `OWN_SHADOWS` and `LATE_BILLBOARDS` use); the drawers don't know.

- A closure captures its alpha as a value, because the ground pass sets `ctx.globalAlpha` per tile for the far fade and restores it after.
- Flat paint stays inline: `stripeA`/`dashedA` already record into `GROUND_MESH`. Only things standing on the tarmac are deferred.

## Windsocks

A windsock was two projected points and a pixel width clamped 1.4–8: flat at every range and the same from every side. `sockCone` builds a real one through `emitDecoFill`: five bands of `n` facets on a curve that droops from the swivel as the wind drops, at near-real proportions (5 m mast, 3.5 m sock, 0.9 m mouth).

- It moves, so it can never be mass: `emitFlat` records into the per-model mesh captured once at a frozen clock, which would fix the sock at whatever the wind was at `now = 1000`.
- Culling and `solid` go together: the tube is convex, so culling the far half halves the quads for the same picture, and `solid` puts the near half in the depth buffer so the cloud deck can't draw through it.
- A screen-space quad has all four corners at one camera depth (`quadBox`); a quad on a cone has four. The gate asserts that spread.

## Helipads

`c.pad` has been on the wire since the landing capture needed it (`deriveSurfaceCell` sets it from the airfield's `vtol_only`), but the renderer never read it. Threshold, the Gantry and the Ascension each drew a dashed centreline, piano keys, two PAPI arrays and two windsocks on rotorcraft-only pads. They now draw `helideck`, the Solenne's roof pad, already fully depth-buffered. A `dust` field stays dirt: the lawless strips have no paint, PAPI or edge lights, so the Gantry keeps its ruts and sock.

## Corner light-runners on hand-written towers

A corner light-runner lies on the shaft it traces and only needs to win a tie. At `emitWire`'s default 0.6-tile pull it's dragged further than the tower allows (its near face is ~0.44 from the tile centre), so the far-corner runner lands in front of the near wall. `helixRunner` already used `DECO_PULL` for the authored kit; the Solenne, Halcyon and the Ascendant spire were missed. Measured with `glself`: `named:solenneresidences` 34 leaked stroke points → 8, `type:asc_spire` 23 → 0, registry 663 → 614, `gl:mesh` unchanged at 59,133 faces.

## Airfield gate

`glresidue` and `glself` run model arms, so they can't see the ground pass. `node scripts/shapes/airfield.mjs` (`npm run gl:airfield` for the report; in the `pretest:regress` chain and in `shapes:smoke`) asserts the four silent claims, with a GLASS 1 control that must still paint everything. Mutation-tested 4 of 4: removing the deferral reproduces the original bug (15 sock / 132 edge / 16 green ops wiped), removing the cull leaves 20 of 50 facets facing away, disabling the `pad` branch loses the TLOF ring, and taking `groundLamp` off the sprite sink puts every lamp back on the canvas.

## Benches pin the adaptive dials

`framecost`, `__glFrame`, `__glLights`, `__glClouds` and `__glFlicker` all set `resFloor: 1` and `perfDS: 0`, because a loose dial sheds resolution where the frame is expensive and gets read as the renderer (see the Modelshop README). So a bug caused by a dial is invisible to all of them, and "worse in the cockpit" is often a dial report.

Trap: `PERF_DS` is still `Math.round((frameMs − 24) / 8)` with no deadband, bistable like `resStep` was. It's inert only because `drawMode7Floor` returns before the raster when `glFloor` is on, and won't stay inert if the GPU floor is switched off.

## The original GL spike

`client/game/js/panels/gl/` holds a WebGL2 world pass: GLASS's camera as a 4x4 (`npm run gl:parity`: 2,811 projections, worst disagreement 4.9e-10 px) and the city as triangles from the same primitives via `MESH_SINK` (`npm run gl:mesh`: 7,977 faces over all 173 models, each matching its collision shape). In the Modelshop (`__glBench()`) on a 73-building city, the 2-D building pass cost 3.6 ms, the same geometry in GL 0.02–0.04 ms, and 100x the triangles (286,600, all on screen) 0.67–1.06 ms.

These are spike numbers: a mass-only pass with no textures or adornments, driven from the Modelshop GL toggle, measured before any of it shipped. See tools/modelshop/README.md for the four criteria and the three ways the benchmark was wrong first.

## Moving parts (`RENDER_TUNE.motion`)

The **Moving parts** slider; 0 is the renderer as shipped. Wharf cranes slew and lift, a gantry trolley runs its beam, a grabber bites a scrap pile, a chain block pulls an engine, an arc welder stammers, clone vats breathe.

Trap: a moving part can never be mass, and nothing reports it. `draw3DBoxAt` and `emitFlat` record into the shape capture and per-model mesh, both taken once at a frozen clock (`captureRawPass` at `now = 0`, `captureModelMesh` at `now = 1000`) and cached per model. A clock-driven box animates in GLASS 1, freezes at `sin(0)` in GLASS 2, and collides as a third pose. It also passes `shapeLinearityError`, since a constant is affine.

- Everything that moves goes to the three per-frame layers: `emitWire` (strokes), `emitDecoFill` (decals), `glowPool`/`blinkLight` (sprites), which fit a jib, a hook block and a lamp. You can't fly into a hook block; the tower stays mass.
- Parked isn't absent: `motionPhase` returns −1 when the clock may not run, and every cycle makes the −1 pose equal the `u = 0` pose. The off switch gives a still crane, and the capture sees the same structure as the live frame.
- Measured one setting per process, the flag is worth +2 sprites across all 213 models (the welder's strike). Trap: measuring both settings in one run measures the cache, since the first pass fills the shape/kit/texture memos (several hundred phantom entries on models with no moving parts).
- Trap: `movingBox`'s `yaw` is a world yaw and arms work in local frames. `F`/`facePt` converts points only, so anything with its own bearing adds `faceYaw(E)`; without it the crane is right facing north (the one facing every harness renders) and rotated on the other three.
- `work` is the fraction of the period a machine runs, and the phase is offset by a tile hash, so cranes on one quay are never in step and most are parked at any moment. That keeps the skyline from looking like a fairground.
- An arc is two incommensurate sines over a threshold; `blinkLight` keeps perfect time and would read as a navigation light. It modulates a lamp, never the frame (the drug FX no-strobe rule).
- An authored model can't move: `case 'authored'` draws JSON boxes and drums straight into the mesh, so a building ported to `content/building_models/` loses its arm's motion when bound by name.

## Moving-part shading

Reported on the yellow south-west cranes; it applied to every `movingBox` (wharf jibs, quay gantries, scrap grabbers). Mass walls get `wallLit`'s two-stop ramp: tinted toward `mix(sky, key)` at the head and toward the shadow at the foot (the ambient occlusion that makes a facade read as solid). Moving parts had a top at the raw palette colour and two sides on one grey multiplier bottoming at 0.44, so a machinery house was the brightest thing beside the darkest, like cut-out card. It now runs the walls' arithmetic, composited in JS because the base is a flat colour.

- A decal's key is its colour, so a gradient has to be a texture. `emitDecoFill` takes a two-stop `ramp` baked into a 4x32 page through `bakeQuadTex`. The GL path never runs the 2-D `paint` closure, so a `fillStyle` gradient would reach nothing; the fallback lays the stops down the polygon's screen extent, as `wallLit` does.
- Both stops are quantised (`roofHatch`'s reason): a shade sliding with the slew would mint a page a frame and churn the 384-entry cache.
- The corners are the UVs: the ramp head lands on corner 0, so a side wound from its foot comes out lit from underground.
- The top is now the brightest face. The old top and lit side both reached 1.0, so under a high sun the box lost its corner. Sides run `MOTION_LO..MOTION_HI` and the top sits above both.
- The directional term replaced the old 0.44 floor; keeping both with the ramp's key tint and shadow foot sent the dark flank to black.

`scripts/shapes/moving.mjs` went red on a correct picture. Its third check reads frame fills and asks whether the container on the crane's spreader is the colour the ship's stow is about to gain, and it built that colour from `berthBoxColour` by hand. It now asks the renderer (`motionTopCss`, exported beside the berth constants, because a gate holding its own copy of someone else's arithmetic keeps agreeing with itself). That export needed `LAST_WORLD_LIGHT`: outside a frame there's no `LIGHT_STATE`, and the first cut returned the raw palette colour.

Truss members:

- `latticeBoom` drew top chord, bottom chord, diagonals and verticals in one colour. It now uses three shades: the top chord is the only member facing the sky and the web is partly shadowed by the chords. Free, since a stroke's colour is a uniform.
- It now dims at night. `movingBox` always dimmed its faces by the hour, but stroke colours were literals, so after dark the jib stayed daylight yellow on a dimmed house.
- `cssShade` refuses anything but `rgb()`/`rgba()`: `#ffcf3e` would hand its scanner a `3` and return a different colour silently.

## Lattice palettes for crane masts

Reported as an unreadable olive smudge on a crane. `ty_junk_crane` was in `PLATE_WALL` though its `draw3DBoxAt` is commented `// the lattice mast`, so `matPlate` painted plate patches, perimeter rust blooms and pitting on a member a fifth of a tile wide. With a plate grid of `max(5, W/2)` by `max(6, H/4)` that's two plates across with dozens of overlapping rust ellipses: mottle that reads as camouflage or brick. `LATTICE_WALL` was written for this ("a gantry leg, a crane mast, a fenced compound"), painting openings near-black with chords, diagonals, ties and gusset plates lit.

`ty_wharf_steel` was both the dock crane's pedestal and its tower. The pedestal is a squat machine base and is plate; the tower is sixteen storeys tall and a sixth of a tile wide. The tower now takes a new key, `ty_wharf_lattice`, galvanised and a shade under the jib's `rgba(120,128,140)` so the boom reads as nearer.

The family describes the surface, not the material: the same steel is plate on a hull, lattice on a mast, and `PLAIN_WALL` on a modern painted harbour crane. `ty_crane_body`/`ty_crane_cw`/`ty_crane_cab` stay in `PLAIN_WALL`.

## Cut lattice openings

`LATTICE_WALL`'s header assumed no alpha. In fact every wall texture starts transparent, `buildAtlas` composites tiles onto a transparent page with `drawImage`, and the mass shader samples that page. Leaving openings unfilled and alpha-testing gives a truss you can see sky through in both renderers, with no extra texture or blend pass.

- It's an alpha test (three lines): a discarded fragment writes no depth, so the sun-shadow and SSAO prepasses, which run the same program (the only one in `gl/context.js`), get the holes free and sorting doesn't change.
- Cost: `draw3DBoxAt` backface-culls, so a hole shows the world behind the mast, not members on its far face. Fine at a fifth of a tile; a visible cheat on a wide frame.
- The box stays solid to the mesh, CFIT sweep, occluder field and shadow, which read geometry. You can still fly into a lattice mast.

Three things would silently fill the holes:

- **Atlas skirt:** each tile is drawn oversized behind itself, then on top. With transparency the stretched ghost shows through the openings, so the cell is cleared between the two (a no-op for opaque tiles).
- **Night dim:** a whole-tile `rgba(0,0,0,0.40)` fill lays 40% black into every opening, so a cut tile dims with `source-atop`.
- **2-D quad overlays:** the lit ramp, face shade and fog fill the wall polygon, which doesn't know about holes (`sh` alone is up to 30% black). Masking needs a scratch canvas and a `source-atop` per wall per frame, so a cut wall takes no overlay in 2-D. GLASS 2 discards per fragment and lights the steel normally.

The flat LOD branch is exempt: a wall too small to texture must stay an opaque tone-matched fill or a distant mast vanishes.

Cutting changed the right proportions. Painted dark, fat members were fine at the 16x32 floor. Cut, two chords, a full-width tie per bay and two 2 px diagonals leave barely a third of a 16-texel section open, which reads as a solid column with pinholes. So lattice is now the eighth `hires` family (four keys against METAL's twenty-eight; measured with `atlasfit` at texRes 1, 2 and 3, same page sizes and band count), member widths are fractions of the section, and the web is lighter than the chords.

`LATTICE_CUT` is a subset of the family, because one key can be two objects: `ty_gantry` is a gantry leg at `fh * 0.05` in one place and the Spire cooling plant's deck at `fh * 0.86` (nearly two tiles of solid slab) in another. The subset is the three keys whose every call site is open structure. `ty_trm_gantry` is held out because it hasn't been checked, not because it failed.

The flag applies at bake time and needs a reload to A/B (like any flag the derived kit reads): wall tiles are cached per palette, the atlas is packed from them, and neither key includes it.

## Rear and flank piers (section 1e of `derivedKit`)

Gate: `npm run models:elevation`.

Reported as "boring boxy buildings". `models:quality` couldn't see it: it's 94% satisfied and all four scores (a roof face, a light at night, more than one wall palette, any trim) are met by the front. Trim area against wall area per elevation: front 54%, left flank 21%, right flank 9.5%, back 0.5%, with 174 of 227 models under 2% on the back. Section 1d of `derivedKit` explains it: everything before it is placed on one plane, "so a building in Coldwater has a facade and three blank elevations".

Backs aren't only seen from the air. Of the 203 Coldwater building elevations facing a road tile, 58.1% are fronts, 18.7% flanks, 8.4% backs, and 14.8% tiles with no recorded entrance.

- A pier rank isn't a facade on a flank (1d's rule stands): no shopfront, awning, name board or glazing, since those derive from the one entrance. Piers are structure (warehouse flanks, party walls and sheds all have them), and the only part here that changes a wall's silhouette.
- Never lit: a light up a fin is advertising, and a building's back doesn't advertise.
- The pitch comes off the wall. 1b ties its fins to the glazing columns; here there's no glazing, so the wall's length is divided at the front grid's bay. Fins stand at interior bay boundaries, so a rank spans one bay less than its wall and can't overhang a corner.
- Result: back 0.5% → 25.9%, bare backs 174 → 30, +5,062 mesh faces (+9.4%), about 35 faces per building.
- The pier ranks were removed on 2026-10-02 (see [Pilaster ranks (removed)](#pilaster-ranks-removed)), which put the back median at 1.1% and the right flank's at 5.1%. The gate's back and right floors came down to 0.5% and 2.5% with them, so it still catches a wall the kit stops reaching without asking for the piers back.

It exposed a latent normal bug in `emitFlat`: it takes the mesh normal from the polygon's winding (Newell) and never flips it, so a quad wound for a +y wall points into the building on a back wall, and GLASS 2 shades it as facing away from the light. Unreachable while 1b (front ranks at `fy`, positive on a centred mass) was the only caller. Two of the four quads already disagreed with their `cullN`: the +x return has claimed a −x normal on every building since the part was written. Each quad is now given the direction it should face and one function fixes the winding.

The gate reads the same field as the renderer, which is how it caught this (the first run filed a back rank as front trim). It measures area, not face count (a glazing ribbon is twenty quads, a plinth one quad round a building), and sets a floor well below the medians, so retuning is free and only an elevation going back to bare fails it.

## Camera pitch (`camPitch`)

`makeCam` takes an optional `camPitch` (radians, positive tips the view down). Before it, the optical axis was always horizontal: raising the eye was the only way to look down and a plan view wasn't expressible.

- The unpitched path is a separate closure, not θ=0 through the pitched one, because `f·1 + u·0` isn't the same floating-point expression as `f` and every view uses this function with no pixel coverage. `scripts/shapes/freecam.mjs` asserts the identity with `Object.is`.
- Trap: it's `camPitch`, never `pitch`. A view object already has `pitch`, the aircraft's attitude in degrees (four readers divide it by 26 or multiply by π/180), passed by all four cockpit callers. `makeCam` read it as radians for an afternoon, so each degree of climb tipped the camera 57°. `renderModelPreview` had named its field `camPitch` and then passed it on as `pitch`. `freecam.mjs` asserts a view with `pitch: 12` projects identically to one with none; restoring the bug moves `sy` from 442 to 53,006.
- Only the Modelshop preview passes a camera pitch. Before the sim uses one, the horizon line, the sky/ground fill (two rectangles split at `horizonY`) and cloud/fog placement all have to handle a moving horizon that can leave the canvas.

## The sea surface

Flags: `RENDER_TUNE.glSeaLit`, `glSwell`, `glSeaState`. 0 on all three is the flat painted plane that shipped.

The water already had three phase-modulated sine trains, whitecaps, sun glitter, a moon path, a surf band and a rotor crater, but none of it was differentiated (`floor.js`'s own comment: *"water is flat and carries its own wave shading below"*). The swell was a brightness multiplier on a plane, with no normal, specular, silhouette or anything riding it.

- `client/shared/sea-swell.js` is the one JS copy of the height field and `gl/sea-glsl.js` the one GLSL copy. Both `floor.js` and `water.js` read it, so the shaded surface and the displaced surface can't disagree.
- `scripts/shapes/sea.mjs` holds all three together. It's in the `pretest:regress` chain and in `shapes:smoke` (two lists, per the warning above).

## One coast

The floor bends the point it reads its tiles at, so a coast meanders instead of turning square corners. Until 2026-12-22 only the floor did, and the sea read the same tiles straight, so the land and the water had two coasts up to a tile apart. The bend is now stated once, in `gl/coast-glsl.js`, and the floor, the sea mesh, its foam and its curling lip include it. `scripts/shapes/coastwarp.mjs` fails if it folds, or if a layer grows its own copy.

There are three reads, and they aren't interchangeable:

- `coastPoint` is the floor's exact rule, switch and all: no bend beside paving. It decides what is water and what is land, once per pixel.
- `coastField` is the same bend eased out over two tiles near paving (the depth plane's green, `coastPaveFill`). Depth, shelter and surf read it, because a switch there is a torn step in the sea's surface. Gradients taken at its point are multiplied by its Jacobian.
- `landPoint` is what the floor and the grass on it use. Where neither reading touches water it eases like `coastField`; anywhere else it's `coastPoint`. A lawn has no waterline to hide the switch and every tile of turf has its own tone, so the switch drew hard square lines on the grass along every street.

Each switch below is a `RENDER_TUNE` key, and 0 is the sea as it was:

| Key | What it does |
|---|---|
| `glSeaCoast` | The sea follows the floor's bent coast. |
| `glSeaDepth` | Colour by depth: the sand shows through the shallows, then green, then the body colour (Beer-Lambert). Beside paving the bed counts as 5 m deeper, since a quay is a wall. |
| `glSeaChopFade` | Past the near chop, the three-sine ripple hands over to the detail texture. It was a repeating lattice from a low seat. |
| `glSeaRough` | Reflection by the mean Fresnel of a rough surface, and the sky looked up along the reflected ray. |
| `glShoreWet` | Damp ground by the waterline, darkest at the edge, and the shore's own colour under the first thin water. |

Traps found building it:

- ⚠ **Test the waterline where the water is drawn (`vDrawn`), not where it was sampled (`vWorld`).** A breaker folds ahead of itself, so tested at `vWorld` the surf ran over the sand in tile-shaped steps, and only while a wave was coming in.
- ⚠ **The floor's depth under open water is lowered below the troughs.** The mesh dips under z = 0, and a floor at 0 hid it in flat patches. Nobody saw them while both were one blue.
- ⚠ **A provisional depth map's new edge is never shallower than 6 m** (`seabedDepthBytes`), or sea first seen past a beach is drawn as sand for a few frames.
- ⚠ **`uMh` is declared `highp int` in the fragment shader.** A fragment int is mediump by default, and the program won't link when the vertex shader's differs.

The hulls, the submersible's depth and `seabed.js` still read the straight tiles, so a boat can ground up to a tile from the drawn shore. The sea past the mesh is still the floor's flat body colour.

On an RTX 2070 SUPER at 1920x1080 the five together add 0.06 to 0.23 ms to the water pass; the floor pass didn't move by more than the noise.

## The shore

What happens at the waterline itself (2026-12-23). Each part is a `RENDER_TUNE` key, and 0 is the look before it:

| Key | What it does |
|---|---|
| `glShoreWash` | A wash that runs up the sand and drains back, the sand shining where it has just gone and drying after, a torn line of foam where it stopped, and weed at the high mark. In the water, the last couple of tiles of waves run square to the shore. |
| `glShoreKinds` | The edge by what it's made of: shingle and sand on earth, black mud on a marsh, wet weedy rock, and a square wall with slapping foam on a quay. |
| `glShoreKit` | Things standing on the line (`gl/shore-kit.js`): coping, fenders, bollards and ladders on plain paving, reeds in a marsh, boulders on rock, and spray where a wave reaches a boulder. Off on phones. |
| `glSeaFine` | A third, finer read of the ripples within about 1.6 tiles of the eye. Off on phones. |
| `glSeaFoamTex` | Foam drawn as a net that thickens and tears, and ripples and foam read where the water is drawn. |
| `glSeaCaustic` | Soft moving light on a shallow bed. Off on phones. |
| `glSeaClouds` | The sky strip read along the bent ray, so clouds break up in the reflection. |

How it fits together:

- **The depth plane carries the shore.** Its blue is the distance out from the waterline and its alpha the kind of shore, 0 mud, about 0.45 earth, 1 rock (`seabedDepthBytes`, packed by `SHORE_D0` and `SHORE_DQ`). Nothing new is uploaded. On land the floor needs no distance: `0.5 - waterW` is the tiles up from the waterline.
- **One clock.** `shorePhase` (`gl/shore-glsl.js`) times the foam on the water, the wash on the sand and the spray (`shorePhaseAt`, its JS twin). It's four times the swell's frequency, so 72 waves fit one lap of `seaClock` and nothing jumps when that wraps.
- **Nothing is stored.** The run-up curve is solved for the moment the water left a point, so how dry the sand is comes from the clock.
- **The kit is placed by a hash of the world tile**, off `coastPointJS`, the bend in JS. A tile's share is kept, and the buffers are rebuilt only for a new exact ground table. It draws before the sea, so the water covers its foot. Modelled docks and cranes have edges of their own, so only plain paved tiles get coping.

`scripts/shapes/shore.mjs` holds the JS twins to the shader, the lap to whole waves and the kit to its shores.

Traps:

- ⚠ **Read ripples and foam at `vDrawn`, without the shoal's bend.** The bend squeezes the plane to turn a long wave, and a ripple read through it is a fan of stripes off every headland.
- ⚠ **A foam mask that covers evenly looks printed.** `seaFoamNet` is ranked so a threshold covers the share asked for; a second, larger read makes it thick here and thin there.
- ⚠ **Pin the resolution before judging any of this** (`govern`, `resGpu`, `resCpu` 0, `glTaau` 1). In a hidden pane the governor drops it, and the ripples come out as a grid.

On an RTX 2070 SUPER at 1920x1080 the seven together cost from nothing measurable to about 0.35 ms of a 6 ms frame, and up to 0.5 ms in a marsh. The floor's shader takes about 14 s to compile cold through Direct3D against 11.5 s without them, once a machine; the sea's didn't change.

## Swell versus chop

The three original trains have wavelengths of 1.09, 1.20 and 0.60 tiles (4 to 8 m), which is wind chop. Lit chop gives a sparkling sea rather than a rolling one, and a screenshot won't tell you which you have. A fourth train at 8.6 tiles carries the roll. It's the only term a hull may ride, because the other three are shorter than the Echelon's beam and would add noise to a rigid-body fit.

## Why the swell is a mesh

Parallax on the Mode-7 floor isn't feasible. The floor is one screen-filling triangle that recovers the world point per fragment by inverting the projection assuming z = 0, so displacing it is a fixed-point iteration with contraction factor `(d/EH) · |grad H|`. `uEH` (eye height in tiles) is 0.12 for a truck cab and `d` runs past 40, so the factor is 20 to 35: one iteration overshoots, two diverge. Past the near rows the frame is grazing, and a 2 cm crest moves the intersection by metres.

So `gl/water.js` is a real mesh. It displaces the 8.6-tile roll and the fragment shader keeps the ~1-tile chop, because a 0.6-tile wave needs about 13 vertices per tile against 3 for the swell (sixty times the grid for what a normal map already does). The grid is static: it holds tile offsets from the camera's ground point, is built once, and takes position, clock and sea state as uniforms. One draw call, no per-frame upload.

## Lighting

- The specular exponent is derived from the slope the amplitude produces. A near-level eye can only mirror light arriving within about twice the steepest facet, so at the shipped amplitude (6.9°) a tight lobe reflected only the horizon. Deriving it means roughening the sea widens the glitter with no second number to maintain.
- The diffuse is measured against the flat sea. A flat surface gets `dot(up, L)` (the light's elevation sine), so `(lam − elev)` is the facet's own deviation and is zero-mean at every hour. Trap: against a constant it carries the sun's height as a brightness offset and the whole sea drops about 9% at a low sun.
- Night moves 0% of the frame, which is correct. With the eye 0.12 tiles up and the moon 60° high, the mirror point is about 0.07 tiles away, under the truck. The existing `moon` path term is the deliberate non-physical answer.

## Cockpit light from the world

`cabinEnvLight` (windshield.js) feeds `pushInteriorShell` the three things the room's light used to ignore, all off fields already on the view:

- The moon: `moonIllum(phase) × elev`, only after dark and cut by cloud. It lifts the cab's ambient and cools the window key toward silver, so a full-moon cab reads and a new-moon one doesn't.
- Cover: off the mark under the vehicle, `COVER_BY_MARK`: a `bay` shed and the South Gate's covered `lock` road 0.8, the `gate` yoke 0.45 (a band of shade you drive under). Only below 40 ft, so a plane over a shed isn't in it. A seat that knows better sets `v.covered`; the hangar bay's cockpit booth sends 0.9. Cover dims the daylight, kills the sun glint, and counts as dark for the panel floods and cabin glare. Bridges, overpasses, sky links and arches have no tile type; they're building mass, so `overheadAt` asks the captured segments (the ones CFIT reads) whether any segment starts above the eye at that point with nothing solid at eye height. Five probes around the eye give a fraction, so driving out from under one fades. A new roofed mark gets a row in the table.

Trap: "mass above the eye" alone is true over every stacked building, so the first cut called the inside of a warehouse wall a bridge. The clear-air condition is what makes it an underside.
- Attitude: the sky's direction in cab space from `bank` and `pitch`. The overhead share of each face's light and the roof-bright height falloff follow it, so inverted the footwells are lit and the roof is not, and the sun glint is turned with the airframe.

- Street light: `applyCabinStreetLight` adds street lamps, neon and lit signs to the cab after dark. The lights are the `SPRITE_SINK` list the wall wash reads, which fills while the city draws, after the cab is shaded, so the pass runs just before the GL hook and adds onto the faces already in `OWNSHIP_SINK` (the interior upload compares every value, so the change is sent). Each lamp is one direction and strength across the whole cab, since the cab is hundredths of a tile across; the strongest six within 1.4 tiles are kept. `RENDER_TUNE.cabStreet` 0 turns it off.

Trap: a lamp to the right lights the LEFT of the room. Light through the right-hand glass lands on the surfaces facing it; the first version of the check expected the right side to brighten and failed on correct lighting.

Trap: only lights that were drawn reach the sink, so a lamp behind the camera doesn't light the cab. Lighting from behind would need the world pass to push off-screen lights, which costs every frame.

Trap: the up vector is in the shade cache's frame key. It's rounded to hundredths so a steady bank still hits the cache. `scripts/shapes/cabin-light.mjs` checks all three by direction.

## Cockpit light on the GPU (`RENDER_TUNE.cabGPU`)

GLASS 2 comes first here, and GLASS 1 may be the plainer picture. The 3-D cabin only exists on GL anyway (`pushInteriorShell` returns without `OWNSHIP_SINK`); GLASS 1 draws the 2-D cab.

- With `cabGPU` 1 (the default), `pushInteriorShell` doesn't shade faces. Each face goes up with its albedo (trim, cabin retint and grain folded in) and a 24-float material record, `q.cab`, cached per face object in `CAB_GPU`. The frame's light goes up once as `OWNSHIP_SINK.interiorLight`. The layout of `q.cab` is at the top of `gl/solids.js`.
- The interior layer is `createSolidsLayer(gl, { cabin: true })`: the same layer with `CABIN` defined. `cabinShade` runs the per-face model per pixel in the cab's own frame (`vLocal`, metres about the eye): the window key, attitude, the height falloff, floods, sheen, the metal ramp and its reflection, clear coat and the glint. Floods are pools across the board now, not one value a face.
- New on the GPU: the direct sun, occluded by the room. A 1024² depth map from the sun, orthographic over the box of this frame's faces in cab metres (`lightMat`), drawn once a frame before the room. It gives sun patches through the glass and pillar, frame and yoke shadows that turn as you bank. Panes (`kind` −1) are clipped out of the pass, so glass lets the sun through. `cabSun` 0 drops it; `cabSunGain` (2.5) sets its strength. At 1 the patches drowned in the sky light.
- The city casts into the cab too (`cabWorldSun`). The context keeps each frame's city sun map (`worldSun`) and the cabin shader tests each pixel's world position against it, so the dash loses its sun in a building's shadow. On a 195-tile scan of Coldwater at 14:30, 77 cab positions come out shadowed. A roofed mark still uses cover, because the map holds building mass, not sheds or the lock.
- Trap: keep a copy of the city's light matrix, never `mat4f`'s return. That's a shared scratch array the next draw overwrites; kept as-is, the cab sat above every roof in the map and was never shadowed.
- Both maps are read as plain depth and compared by hand (NEAREST, `COMPARE_MODE` none), not through `sampler2DShadow`: on ANGLE/D3D11 the hardware compare came back saturated for the city's map (see gl/shadow.js). The layer builds its own map on the first draw even with no sun, so its sampler always has a texture.
- Cost, whole-frame medians in the Modelshop: truck 34.7 → 34.0 ms, Drake 67.5 → 64.1, Mule 59.7 → 56.3 (CPU shading → GPU with both shadow maps). The per-face CPU shading it replaced cost more than the depth pass.
- `cabLightLast()` (windshield.js) returns the last frame's light, for a console or a bench.
- `__street`'s first call after a reload draws no cockpit, with either setting. Call it twice.

## Sea state from the wind

- The sea reads wind in knots. `windFromView().fly` is `clamp(kt/18)`, the windsock's curve, which saturates at Force 5. Sea state instead uses JONSWAP fetch-limited growth, `Hs = 4·U·sqrt(1.6e-7·F/g)`: 0.29 m at Force 2 to 3.23 m at Force 10.
- It's driven by wind and not gloom, because fog is `WX_HAZE 0.75` and a foggy sea is glass.
- It goes through a reservoir (`SEA_RISE_S` 150, `SEA_FALL_S` 420, the exact-step form `ground-accum.js` uses). Otherwise per-cell severity snaps as you cross a squall boundary. A real sea also takes minutes to build and longer to fall.
- The trains are Stokes 2nd-order, `a·sin θ − (ka²/2)·cos 2θ`, giving surface skewness 0.154 at full sea state (observed seas +0.1 to +0.3; a sinusoid is 0).
- The whitecap threshold is inverted rather than fitted. The shipped thresholds were absolute (`wv > 0.78`), so scaling amplitude made a calm sea foam everywhere and a storm nowhere. The threshold is now a quantile of the chop's own distribution that hits Monahan and O'Muircheartaigh's coverage (`W = 3.84e-6·U^3.41`), tracking to 1.49 points across Force 0 to 10 and immune to swell retunes.

## The ship's ride

- Deck height is one function. `YACHT_DECK_Z` (windshield.js) and `DECK_PAD_Z` (cockpit.js, which restated `YACHT_H` as a literal 1.7) were two constants; with a heaving deck that means a helicopter landing on a deck that isn't there. `DECK_PAD_Z` is deleted, `yachtPadZ()` is the one answer, and the gate fails if the constant returns.
- The attitude is a fitted plane, never the slope at a point. A 60 m hull spans much of an 8.6-tile swell and bridges it. Three samples (bow and both quarters) give heave, pitch and roll, applied at `drawYacht`'s single `lift()` so hull, superstructure, pad, rails, mast and lights move together.
- A hull takes up a fraction of the geometric wave slope (the effective wave slope coefficient). At 1.0 she rolled 29.9°, a knockdown. At 0.55 with caps, `sea.mjs` measures 11.1° roll and 11.0° pitch at worst in a gale on every push.
- **Inside her, it's the sea that tilts** (`glass/ship-lean.js`, `owLean` in freelook-view.js). The camera takes her roll and pitch, and her rooms take whatever keeps them still on the picture. ⚠ That isn't the same turn: a camera's roll is the finished picture rotated, and the lens is wider across than up, so giving the rooms the true turn sheared them by 59 px at 4 degrees. The map is worked back through the lens and is exact. `gl/world.js` is told it (`glInteriorLean`), so `glInteriorProject` and `glInteriorVP` answer for the picture as drawn.
- ⚠ A rolled picture has a border round it and a level one hasn't, so a roll passing through level remade every GL target (a 230 ms frame). While she's rolling the camera is never quite level, and for four seconds after.
- Wake foam follows the surface. A flat `z = 0.003` left foam hanging over troughs and buried under crests.
- Trap: the physics must not depend on the floor having drawn. The first cut read amplitude and clock from state `drawMode7Floor` publishes, which never runs under the DOM stub, so the hull measured dead flat. Amplitude comes from the tune, the clock from `now`.
- Trap: the sea is drawn in the map window's frame. `gl/water.js` samples it at `uA + aOff`, the camera's ground point with no window centre added, so a hull samples at its tile less `mapCenter` (the cockpit's `mapOffset`). The Drake sampled at her world tile and rode a stretch of sea nobody draws. `drake-water.js` now uses `seaFramePos`, and `drakeSeaAmps` (cockpit.js) scales her swell by `hullSeaGains`, the mesh's own gate (shelter, waterness, surf).
- A recentre moves the drawn sea under a hull, and so does a clock hitch past the capped frame `dt`. The Drake's `rise` is the sea's rate at one instant, so neither reads as a wave strike; her stabiliser moves by its share of the jump instead of easing toward the new sea. `sea.mjs` section 32 gates the frame, both jumps, an ordinary frame and the cockpit wiring.

## The sea clock

A GLSL uniform is float32. At the roll's 0.31 rad/s, `Date.now()` is about 5.5e8 radians, where float32 resolution is 64 radians (ten waves between representable values), so the GPU sea would stop while the JS kept moving. `seaClock()` wraps at `2π/0.01 = 628.3185 s`. The wrap is exact because every temporal frequency in the sea and the floor's water block is a multiple of 0.01 rad/s: the surface at `t` and `t + 628.3 s` differs by 2.0e-14 tiles.

- The one exception is the rotor downwash, whose frequency is a live control input. Its phase steps once every ten and a half minutes under a hovering helicopter, over water already churned into a crater.
- Because the sea is a pure function of position and wall-clock time, a server can verify a boat's pose by calling the same module, with no table, tick or egress.
- `seaScroll` is gone. It offset sampling along the heading so water streamed past a ship pinned at screen centre, was disabled at its only call site (*"it read as fake"*), and stayed plumbed through four files to a zero uniform. It was the last per-client term; reviving it fails the build.

## Shader traps

- A backtick inside a GLSL template literal ends the string (the `cab-view.js` boot bug one layer down; four occurrences across three files).
- GLSL has no default arguments. `seaSlope` gained a sixth parameter while `floor.js` passed five, the floor shader silently failed to compile, the pass fell back to 0, and the software raster drew the flat sea under the GL water. `gl:glsl` checks names only, so `sea.mjs` checks arity.

## Measurement

- Frame cost here is unmeasured: the same config read 2.8 ms and 0.9 ms on consecutive runs, inside the spread.
- The picture: the lit term moves 22 to 38% of a daylight cab frame (strongest at low sun), and the displaced mesh 13.4%, with the horizon no longer a ruled line.
- Instrument: `__glSea()` in the Modelshop with pinned clock, pinned `Math.random` and an ablation frame at flag 0 (because "the two agree to 0.15%" is also what a path drawing nothing returns). Warm it once; the first case's control reads 68% while lazy caches build.

## Crest translucency

Flag: `RENDER_TUNE.glSeaSss` (0 is the sea as shipped). The green glow through a wave top is light passing through the water, which reflection and specular can't express.

- It isn't real subsurface scattering, which needs a thickness; this sea is an opaque skin over a height field (as `matFrost` records). It models the three conditions: sun in front (`-dot(V, uSunDir3)`; an `abs()` or dropped minus lights crests with the sun behind you and passes every other check), sun low (a steep sun goes into the water), and a crest to light (the lift is `vH`, the mesh displacement, so a glass day contributes zero).
- Green over blue over red, because water absorbs red first and blue second. Lifting green and blue together makes cyan, which read as a neon tube at gain 1.4.
- The default was set on screen at 1.2. The pixel bench reads this term at 0.15 to 0.37% because it only lights sun-side crests in the displaced patch; the sweep suggested 0.55 (invisible), and 4 stains the water.

## Wake foam trail

Flag: `RENDER_TUNE.glFoam` (0 is the sea as shipped). `seaWake` draws the bow crest and Kelvin arms from the hull's current position, so the wake swung with the boat. The trail leaves foam on water she has crossed, which stays straight when she turns.

- It's the snow track store with a different decay law. The commit rules moved to [client/shared/trail-store.js](../../client/shared/trail-store.js): provisional head, early bend, creep floor, second point opening on first movement, spent point leaving.
- A wake is one band. The snow shader measures `abs(d - half)` for two wheel tracks; copied here it draws a catamaran.
- Foam is the one part nothing reads back (no physics, server or gate), so it may be per-client, stateful and approximate.
- `npm run gl:trail` ([scripts/shapes/trail.mjs](../../scripts/shapes/trail.mjs), in the `pretest:regress` chain and `shapes:smoke`) drives the pure module, mutation-tested 7 of 7. It exists because `gl:snow` (gauge, bend, burial) caught the bend and missed the provisional head and eviction.
  - Its bend case uses a junction's radius. 90° over six tiles is 8.25° per step against a threshold of 8, which sits on the edge.
  - Its creep case drives in first. The turn term is 0 with fewer than three stored points, so a standing-start shuffle is held by that and deleting the creep floor stays green.
- Traps found in this feature:
  - `half` is a reserved word in GLSL ES. The water shader never compiled and the entire GL world pass fell back to 2-D, with every headless gate green (`gl:glsl` never compiles). The tell was 2 draw calls in a forty-frame sail. It's a build failure now.
  - Foam first went into the ground state beside `tracks`, a different object, so `water.js` read `s.foam` as undefined and drew nothing while the store filled. `gl:opts` can't see this (it guards the install.js allowlist).
  - Foam lives 40 s and the bench sail took 29 s for sixty frames at 900×500, so the shot showed the trail at a tenth of its brightness.
- Measured once fixed: 0.27% of the frame, peak 149 levels, against a 0.02% control.

## Spectral spread

Flag: `RENDER_TUNE.glSeaSpread` (0 is the single-train sea, bit for bit). A single train repeats exactly every wavelength, and at 60 m scales phase modulation can't hide it. Each peak gains two sidebands. `SEA_ROLL` and `SEA_WIND` are unchanged because the sea audio reads them for LFO rates and a gate pins them. Measured: 11.4% of a gale frame against a 0.02% control.

- No FFT. A Tessendorf ocean produces a texture, and four readers (floor shader, mesh vertex shader, ship physics, gate) include two on the CPU. That means a 256² JS FFT every frame, a GPU readback no server can do, or a disagreeing coarse copy. A sum of trains drawn from the spectrum stays closed-form, differentiable, CPU-samplable and deterministic.
- Frequencies are snapped to the 0.01 rad/s grid, or `seaClock`'s wrap puts a seam in the surface every ten and a half minutes on every client.
- Wavenumbers come from ω² = gk, or sidebands drift through their peak.
- The spread is an angle as well as a frequency; only a crossing angle stops crests staying parallel.
- The band is normalised in quadrature. A linear share returns a sea 31% calmer at the same sea state, and dropped skewness 0.154 to 0.087. A `SEA_SHARP` factor had been added to boost the Stokes term back; it's removed. With energy preserved the peak keeps 96% of its height (not 62%) and skewness is 0.146 unaided.
- Sidebands are generated from the JS table: `gl/sea-glsl.js` imports `client/shared/sea-swell.js` and interpolates. The peak trains are still a hand-written GLSL twin held by a gate.
- The emission check looks inside each function. The slope generator emits the same sidebands as the height generator, so a file-wide check passes when one drops a band, and so would the analytic-slope check.
- Two invariants are invisible to aggregates (peak keeping full amplitude moves RMS 3.6%; sidebands at the peak's wavenumber change no measured statistic), so both are checked in the algebra. Mutation-tested 6 of 6.

## Sea benches

- `__glSea` set `RENDER_TUNE.glSeaRoll`, a key replaced by `glSeaState`, so half its measurement did nothing.
- `settleFade` pins `performance.now` while `seaClock` runs on `Date.now()` (so two players see one ocean), so waves moved between paints: the control differed on 58.7% of pixels under a 17.6% signal. Pinning both clocks brings the noise floor to ~0.01%.
- `__glSeaShot` paints one frame and leaves the canvas up, for judging whether it reads as water. Its `sail` mode drives a boat over frames because foam needs history. The camera is the boat, so a forward shot shows no trail, and the map recentres on her each frame, so a half-and-half scene keeps her on the shoreline.
- `__glSeaCost`: a GPU-floor sea frame is 1.5 to 1.9 ms at 640×360; the three sea layers read 0.15, −0.29 and 0.15 ms against a 1.5 ms spread, and 2560×1440 barely moved it. The control shows the bench works: `__glFloorCost` resolves the same scene at 208 ms on GLASS 1 against 1.86 ms on the GPU floor (112×). The height field could carry several times more trains, but per-pixel trig is what integrated GPUs are worst at and every number is one discrete NVIDIA card.
- `foamReset`: foam is the only stateful part and ages on the wall clock, so a shot painted after a sail carried its decaying wake. The noise floor on a boatless scene went from 0.02% to 4.53%, including readings that first suggested refraction was invisible. `__glSeaShot` now clears it at the start of every shot.

## Harbour shelter

Flag: `RENDER_TUNE.glSeaShelter` (0 is open sea everywhere). Water with land close upwind stays flat however hard it blows: an offshore gale leaves the lee shore glassy and the windward side rough.

- `seaAmpsFor` already takes fetch (JONSWAP is a fetch model), so shelter asks it a local question. Each water tile searches 40 tiles upwind for land and stores the answer in `uLut1.a`, which was a constant 255, so it costs one write per tile and one swizzle.
- The wind bearing is in the cache key, quantised to sixteen sectors. The grid rebuilds only when the window recentres, and a raw bearing would rebuild it every frame.
- The fetch reference isn't `SEA_FETCH_M`. That's 50 km against a ~350 m map window, so every visible tile came out under 7% and jumped to 100% at the search limit, a hard line across the water. The shape is still √fetch; the reference is the search length, so shelter is 0 against a beach, about a fifth two tiles out and exactly 1 where nothing is found.
- Upwind, not nearest land. A distance transform is cheaper and wind-independent but would calm a bay whichever way the wind blows.
- Running off the grid counts as open water, or a calm band follows the frame edge.
- It scales the swell only. Short wind waves form over metres and exist even in a dock.
- Measured in a channel at full gale: 4.7% of the frame, peak 212, against a 0.02% control.

## Hull inertia and roll response

Flag: `RENDER_TUNE.glSeaInertia` (0 is the kinematic fit). A hull matching the fitted plane exactly has no mass.

- The lag is taken in time: the fit is evaluated at three instants and averaged. A weighted sum of past fits is a real low-pass with a phase lag and stays a pure function of (position, heading, time), so clients agree exactly, the sea stays server-verifiable and `yachtPadZ` stays pure. The taps sum to one, so a glass day is exactly flat.
- Trap: a stateful spring stepped by the wall clock is wrong. `yachtRide` is a positional query (the deck, the helipad and the telescope mount ask about different points and headings), and one integrated attitude collapsed them all, so the deck stopped heaving over time, across position and with heading. Three gate claims caught it.
- Measured: she trails the water by 0.70 s and takes up 91% of its movement.
- A symmetric filter can't resonate, so roll response is a per-train RAO (Response Amplitude Operator: a gain and phase per frequency), built 2026-09-27 as `rollRao`, flag `RENDER_TUNE.glSeaRao`. The roll fit splits exactly into swell and wind-sea rolls, each scaled by a damped-oscillator gain and sampled at its own phase delay. Natural roll 0.36 rad/s, ζ 0.2. A beam gale rolls her 4.5° → 9.8°, the head sea stays lower, worst over the sweep 12.8°. Encounter frequency is taken as the wave frequency (the function has no hull speed), which understates following seas. Gated in `sea.mjs` section 31.

## Shoaling refraction

Flag: `RENDER_TUNE.glSeaShoal` (0 is the sea as shipped). Waves slow in shallows, so crests swing round to parallel the shore.

- It's a domain warp on the sampling position. Rotating each train's `k` makes the true phase `∫k·dx`, so `k·x` stops being a wave, crests stop joining and the analytic slope stops being analytic. With `p' = p + t·g(d)` the effective wavevector is `k·u + k·(u·t)·∇g`: oblique trains gain the shoreward component and square-on trains are left alone. An oblique crest turns from 44.2° to 38.9° off the shore normal.
- The warp must be injective or it folds. `coastWarp` shipped a Jacobian determinant of −2.13 (cusps along every shoreline, a pond as a starburst). This one stays at 0.975; the fold threshold is between strength 3 and 4.
- The slope is taken in the warped frame, an approximation: lighting is off by order `|∇g|` (about a fifth, tangentially, inside the shoal band). Doing it properly needs second derivatives of the tile grid, which a texture gives noisily.
- It's visually below the noise floor at every injective strength and seat (0.02% against a 0.02% control), because it only touches a 2 to 4 tile band seen edge-on. It ships at 0.55 because it's correct and free.
- Two gate claims were fixed. The injectivity check used a straight shore, where the Jacobian is a pure shear with determinant exactly 1 for any strength; it now uses a round island. The sign check reimplemented the warp in JS, so flipping the tangent in GLSL stayed green; it now reads the sign from the shader. Trap: a gate that rebuilds its subject tests itself.

## Surf and breaking

Flag: `RENDER_TUNE.glSeaSurf` (0 is the sea as shipped, with the swell tapering as `deep²`).

- The swell shoals by Green's law (H ~ h^-1/4, capped at 1.6×) and breaks at 0.78 of depth (McCowan), so a storm breaks further out. Each crest brings foam in and leaves froth; the floor's surf band runs up the sand on crests and back in troughs, leaving wet sand.
- Depth is `seabedDepth` from `client/shared/seabed.js`, the submersible's model. `floorLutBytes` builds it as a third per-tile plane (metres × `SURF_DEPTH_Q` in one byte) on the shore distance transform; the floor owns the texture and the water layer samples it on unit 6.
- Trap: keying surf on `deep` (the ~1-tile waterness ramp) made a surf zone a quarter-tile wide.
- The beach is eased (`BEACH_W` in `seabed.js`). The shelf's exponential gave 6.5 m of water one tile out, so everything broke within a tile. The term is now `d²/(d + BEACH_W)`: 1.2 m at one tile, 3.9 m at two, 15.6 m at five, shelf floor and drop-off unchanged. A 4 m sea breaks about 3 tiles out, a 0.5 m sea at the sand. The submersible's 3 m `MIN_WATER` is now reached about 1.8 tiles out instead of half a tile.
- A height field can't overturn, so a breaker is a forward pitch (`seaSurfLean`, in slope and height) plus foam.
- Hulls ride it: `hullSurfGain` in windshield.js (from `surfHullGain` in sea-swell.js) scales the swell for `seaPoseAt` (the Echelon's ride) and the hydro in boat-view.js, from `floorZAt` under the hull. It's exactly 1 in open water and 0 on sand.
- Trap: `floorZAt` returns 0 on land and before any seabed window is noted, which flattened the Echelon on headless runs and early frames. `seabedWindowReady()` guards it; unknown depth reads as open water.
- Constants and a JS twin (`surfGain`/`surfBreaking`) live in `sea-swell.js`; the GLSL interpolates them. `sea.mjs` section 26 gates: flag 0 = `deep²`, zero at the waterline, one gain for mesh and lighting, depth from `seabedDepth`, the physics on the JS twin, `uSurf` set on both layers. Measured from a cab facing the beach: 6.8% of the frame against 0.01%.

## Foam that stays

Flags: `RENDER_TUNE.glSeaFoamSim` and `RENDER_TUNE.glSeaBore` (0 on both is the sea as it shipped).

- The water shader's foam is worked out fresh each frame from the wave phase, so nothing was left behind a crest. `gl/sea-foam.js` keeps a 256² field over 36 tiles round the camera. Each step reads the last field a little upwave (it drifts shoreward with the broken wave and downwind), fades it (5 s half-life at sea, 11 s in the surf zone) and maxes in the foam being made now: the lip, the bore and the whitecaps.
- The water shader shapes the field into lace off the chop's froth: dense where it's fresh, a torn net as it thins.
- The bore puts a wide band of white water on the broken wave's front (water.js and the field). The floor's swash runs 60% further up the sand, its sheet is wider, and a torn foam line stays where the runs reached.
- The field is RGBA16F where `EXT_color_buffer_float` exists. Otherwise it's RGBA8 stepped at 15 Hz, because a per-frame fade is smaller than one 8-bit step. It's on unit 9, and its origin snaps to whole texels so scrolling doesn't blur it.
- `__glSeaShot` needs `sail` to show the field, since a settled shot pins the clock and the field gets no history. Its `shore` scene is a 12-tile channel with no shelving beach, so it hardly shows the surf: 4.8% of a boat frame and 5.7% of an air frame move.
- The curling lip (`RENDER_TUNE.glSeaLip`, `gl/sea-lip.js`; off on phones): a grid of small curl pieces within 18/SEA_K tiles of the eye. Each piece finds the swell phase at its cell, and only the one the lip line crosses stays, sliding onto the line so neighbours join into a ribbon. The tune value is its size against life (2.4): a true 2 m lip is a few pixels from most seats.
- Trap: SEA_K is 2.55, so a reach written as 10/SEA_K is 4 tiles, all under an aircraft seat's nose. The bench needs `extra: { bare: true }` and a low eye near a beach to see it.
- Trap: a bench canvas read with drawImage straight after `__glSeaShot` comes back empty; await a `toBlob` first.
- The breaker's face (`RENDER_TUNE.glSeaFace`, `seaSurfFace` in `gl/sea-glsl.js`): in the surf zone the crest stands up taller and sharper, a little ahead of its base, with a scooped hollow about a third of a wave in front of it. It has its own derivative for the light, and the lip's root rides it. Hulls don't: `surfHullGain` scales the swell, not the lean or the face.
- The breaking sound (`field-audio.js`, `surfBreakFrame`): on the nearest open shore, a crash when the swell's phase there crosses the lip line (`seaSurfPhaseAt` in `sea-swell.js`, the JS twin of `seaSurfPhase`), then the wash hissing up the sand. Each crash is as big as its own wave: the height at the shore (the roll and the wind sea the mesh displaces, times the shelter) is sampled every frame, and crest to trough since the last crash sizes the next, so the swell's sets of bigger waves hit harder. The wind sea's crests passing the shore are smaller spills between. None at a quay or on a flat calm. The long swell's period is 35 s, so that is how often a big wave crashes; the recorded surf bed fills between.
- The surf bed (`field-audio.js`, `SURF_LADDER`): eight recordings from a glassy lap to a storm sea, each the whole sound at its own wave height. The input is the sea state's Hs times the shelter at the shore (`shoreSea` in windshield.js), never the view's wind, which tops out near 12 kt. Between two rungs both play, crossfaded at equal power on a log scale of height; a rung that isn't built is skipped. A quay has its own ladder, lapping to slapping the wall.
- Not built: spray off the lip.

## Far swell

Flag: `RENDER_TUNE.glSeaFar` (0 is the sea as shipped). Past the 28-tile patch the floor was lit but flat, so nothing stood above the horizon.

- A third tier on the graded grid (`PATCH_FAR_R` 120, `PATCH_FAR_STEP` 4) carries the long swell only, at 6.4 samples per wave. The wind sea hands off to the normal map at the old rim (as the chop does at `glSeaChopR`). The mesh went from ~19k to ~34k cells.
- Haze stops `uFarBody` (0.22) short of the horizon colour past the patch; hazed fully to `uHor`, crests were sky-coloured against the sky and changed 0 pixels.
- From low seats in a big sea it's hidden, correctly: boat and cab eyes are 0.06 to 0.12 tiles up and crests at sea state 0.7 are several times that. From the aircraft it's 4.9 to 5.9% of the frame at sea state 0.7 to 1. Storm haze also hides it.
- `sea.mjs` section 27 gates roll sampling in the far band, the wind sea inside the near rim, the haze cap, and the flag reaching the water.

## Displaced chop near the eye

Flag: `RENDER_TUNE.glSeaChopR` (0 is chop lit but flat at every range). A normal map lights a flat surface, so a nearby crest had no edge, occluded nothing and didn't break the horizon. Measured: 4.6% of a cab frame and 4.0% of a helm frame against 0.01%.

- It's displaced over six tiles from the eye and faded out; beyond that the normal carries it. The taper is required: the floor past the patch displaces nothing, so full-height chop at the rim is a step that follows the camera.
- The grid has to resolve it. A sine needs about five samples per wavelength, the shortest chop train is 0.60 tiles, and `PATCH_PER_TILE` went 5 → 9 (5.4 samples). Under-resolved displacement reads as torn geometry, silently, because the lighting still describes a smooth wave.
- Lighting didn't change; the fragment normal already comes from the same height field.
- 3.2× the vertices (64k against 20k) measured free: 0.14, 0.38 and −0.13 ms across three seats against a 1.5 ms spread.
- `sea.mjs` had forbidden `seaChop` in the vertex shader. That's still true of the whole patch; the claim now requires the taper, and an untapered call still fails.

## Foam keyed on steepness (not built)

Keying whitecaps on `|grad h|` was measured and rejected. Over 20,000 samples, chop height and steepness correlate at −0.06. Slope is zero at a crest, so slope-keyed foam lands on the flanks. Curvature (a second derivative, closed-form here) is what separates breaking crests, and is a real piece of work for a subtle gain.

## Hydro launches

The race boat gets air off a crest and lands on whatever is there (a bad landing scrubs speed; beam-on breaks the hull). At full throttle into a 45-knot gale (the top of the scale) it made zero launches in two minutes. `launchVs` and the `kick > 0.25` bar were fitted to a fixed roll 0.32 / wind 0.20 sea (about 28° of face); the JONSWAP sea is about half that, 16.1° at `SEA_FULL_KT`, and would need about 95 kt to reach roll 0.32. Trap: a number fitted to another system's output goes stale when that system is retuned, and here silently, because a grounded boat looks like careful driving.

- Lowering the bar isn't the fix. The launch speed is the kick (`s.vs = kick`), so a lower bar gives more launches at the same height: at 0.03 the hull left the water 357 times a minute and never cleared 0.011 tiles.
- `launchVs` 0.55 → 0.9 restores the feel: 13.5 launches a minute (old sea: 13.0), peak 0.033 tiles (0.036), airborne 7.9% (7.8%).
- `sea.mjs` section 21 reads `seaAmpsFor`, `glSeaGain` and `SEA_FULL_KT` from source and asserts height as well as occurrence, plus a flat-calm control. Mutation-tested 3 of 3; restoring 0.55 reproduces the bug.

## Neon glitter on the harbour

Flag: `RENDER_TUNE.glSeaNeon` (0 is the sea as shipped). A night harbour was black under a lit skyline: the planar mirror moved 0.70% of the frame at peak 15/255 (against 20.1% on a wet road), because broken water destroys the image. The floor.js per-light smear is gated `uWet > 0.001 && pavedW > 0.02` (rain, tarmac), both zero over a clear bay. With this term: 23.8% of a night cab frame.

- The model is the surface slope distribution, per Cox & Munk 1954 (JOSA 44:838): a streak is the probability a patch is tilted to bounce the light to your eye. It's near-Gaussian and anisotropic (σ²ᵤ = 3.16e-3·U along the wind, σ²_c = 3.0e-3 + 1.92e-3·U across), so the path is an ellipse stretched downwind. The tarmac smear, two hand-fitted Gaussians, suits a rough opaque surface.
- The wind is already integrated, so glass gives a tight bright path and a gale a long dim one: glass moves 2.7% of the frame at a higher mean than the gale's 26.6%.
- Using the full ocean variance is correct: it includes capillary ripples, which the renderer doesn't carry (nothing below half a tile), so the statistics stand in for the unresolved spectrum.
- Both axes use the clean-surface intercept, departing from the published fit. The along-wind regression's near-zero intercept makes a windless sea a perfect mirror along one axis (anisotropy 0.18 at 0 kt, a path stretched across the wind, peak 22× reference). Above about Force 3 the two forms agree to a per cent.
- Ways it read zero while wired:
  - Use `rgbRaw`, not `rgb` (as the wet road and wet specular do). `rgb` is the wall-wash colour, scaled by that term's gain and the night; on the bench all sixteen lights had `rgb` [0,0,0].
  - The wall wash's reach is a hard cut, which zeroed every light more than 2.2 reaches away. Falloff is `1/(1 + (d/r)²)`, so distant signs are dimmer but present.
  - `water.js` draws no mesh when swell is zero, so the glitter is in `floor.js` too; the floor also covers everything past the 14-tile patch.
  - `runSeaShot`'s coast was parkland, so `glMirror: 0` and `glSeaRefl: 32` were identical. It takes `city: true`, with the city on the quay: six tiles of beach pushed every streak to the last rows before the horizon.
- `water.js` binding the mirror buffer on unit 3 is not a feedback loop (unlike `ground.js` leaving `uRefl` on unit 1, which `mirror.js` clears). A loop needs the texture on a unit an active sampler of the current program uses, and the mirror pass samples nothing on 3. Five frames with every draw checked: 0 failed draws, mirror buffer stable at 12.84% lit.

## Underwater camera

`RENDER_TUNE.glSeaDunk` (0 is the renderer as it shipped) handles the camera going under the surface. `glSeaUnderExt` is the extinction strength.

Every seat is floored at 0.05 tiles above mean sea level (`Math.max(0.05, …)` in windshield.js). A crest reaches 0.099 tiles at 10 knots, 0.199 at 22 and 0.404 at `SEA_FULL_KT`, so from about Force 4 a low camera is ducked by up to eight times its height above the mean. Over a long sweep, a camera at that floor in a 45-knot sea is under the surface 36.3% of the time. Above 22 knots a crest tops even a fixed bridge eye at 0.115. The Echelon's eye rides the sea, so she clears; a chase seat or free camera near the water doesn't.

Before this, nothing tested for it, and the result was worse than a missing effect. The mesh is drawn two-sided and depth-writing (`disable(CULL_FACE)`, so a trough seen from a crest shows the far side of the wave), so the surface overhead was already drawn, wearing the sky reflection, sun glitter and whitecaps it wears from above, under an air sky with air fog. With the flag, 33.4% of a submerged frame moves (mean 119), against 0.03% above water on a 0.06% control, so it's inert when you're dry.

- **Snell's window.** Looking up from inside water, the whole sky is refracted into a cone of half-angle 48.6° (`asin(1/1.33)`). Outside it, total internal reflection turns the surface into a mirror. So there's a bright disc overhead, a dark mirrored ring round it, and a sharp edge between. It's one dot product against `cos(48.6°) = 0.661`; an `acos` would buy nothing.
- **Extinction is per channel.** Water absorbs red first, green next, blue last, so anything past a metre or two goes blue-green and then disappears. A grey fog reads as smoke. It's one `exp()` per channel.
- **The structural limit.** `drawMode7Floor` inverts the projection assuming z = 0 with the eye above, so it can't draw a surface overhead, and past the 14-tile mesh patch there's no surface geometry overhead. Real underwater visibility is 10–30 m (1.5–4 tiles), well inside the patch, so the extinction the physics calls for also hides the region with no geometry.

Trap: the first gate was `v.biomeBelow`, a string only some callers set (the helm view sets it, the cockpit doesn't, no bench does), so the feature moved 0.00% of the frame. It now reads the LUT's waterness at the camera tile (`LUT[y][x][3]`, the per-tile material grid the floor and both water shaders sample). `LUT` starts `null` and is built conditionally, so it's guarded.

Trap: the submersion was first computed beside the fog, sixty lines above `const t = seaClock(…)`, which is a temporal-dead-zone `ReferenceError` on every frame. The pass catches, logs once and falls back to 2-D, so the whole GL renderer would have turned off with one console line. Same shape as the `cam.ox` bug.

Trap: two separate questions. "Is the camera under" is one scalar and sets how much water you look through. "Is this fragment seen from below" is `gl_FrontFacing` and decides whether it's a ceiling. With the eye at the waterline and a crest between it and the horizon, half the surface is over you and half is in front of you, and a single camera-wide switch shades half of it wrong.

## Chase camera following the Drake under

The external chase follows her down at her own rate and keeps her framed, so she goes under first (seen through the waterline split) and the camera follows a moment later.

- **The arc already sinks with her.** The chase arc is centred on her model, and `ownShipBaseWz` carries `rideZ`, so the eye goes down exactly as far as she does. Don't add `rideZ` to the eye as well. A `chaseSubSink` term did, and the eye sank at twice the hull's rate.
- **The arc's floor goes down with her too.** `groundPitch` kept the camera 0.06 over the sea surface, so as she dived it swung the orbit up over the top, and `topFrac` pulled it out 2.4x. By 8 m the camera was looking down on a speck. Under water the floor is `0.06 + rideZ`, which matches the surface's at the start of a dive, and never lower than the seabed under her and under the camera (`floorZAt`, only once `seabedWindowReady()`; before that it answers 0, which is the surface).
- **The eye doesn't stop in the wave band** (`chaseWaterline`). A lens a few centimetres under the mean surface has the troughs hanging below it, and from under water a trough is a bright mirror: a crescent of light across her. She can hold any depth from `SUB_CEIL`, so cruising at about 3 m parked the camera there. The eye keeps a side. Below, it stays at least `b` under, where `b` is half the significant wave height plus 0.015 tile, and it eases back to its true depth over the next `b` down. It changes side only 5 mm past the surface, and the offset eases over 0.1 s, so the crossing is one quick pass.
- **The crossing is drawn.** The chase lens gets `drawCrossing` (the plunge, the breach and the lens under water) as the free camera does, at the free camera's mass (0.15), not the hull's, so a follow doesn't white out.
- **The waterline split is off once the eye is under.** Its gate only asked whether the camera was near the water, and being under it passes that, so a fake waterline and murk sat over the underwater pass all the way to the seabed. Birds are off under water too.

Picture: `__glSeaShot({ shore: true, extra: { cls: 'drake', external: true, drakeWater: true, drakeFloat: 1, subHull: m, rideZ: -m / 7, extPitch: Math.asin(0.405 / 2.95) } })` in the Modelshop, stepping `m` through the crossing. Each shot takes a new WebGL context and the page runs out after about nine, and the frames go black, so reload between sweeps.

## Seabed view

The Drake under water (plugins/submersible). `seabed-scene.js` builds the floor, rocks, weed, scatter and wrecks as geometry; `gl/seabed.js` draws it with the water behind it. It was reported as "the land cuts off in front".

- **The water's colour is a function of the view ray.** `waterAlong` (GLSL in `gl/seabed.js`, a JS twin in `seabed-scene.js`) is lighter looking up and darker looking down. The backdrop is that colour, and the floor, its props and the bubbles fog toward it along their own ray, so whatever dissolves lands on exactly the colour behind it. The backdrop used to be a screen-height gradient while the floor fogged to one flat colour, nearly twice as bright as the water behind it near the horizon, so the far edge of the floor showed as a line.
- **The patch is 30 tiles and banded.** A quarter tile to 6 tiles, a half to 14, a whole tile to 30 (`GRID_AXIS`), the idea `water.js` uses for the surface. Every band edge is a whole tile, so the coarse lines land on the same world positions after each rebuild. Rocks, weed and small scatter stop at `SEABED_NEAR_R` (12); wrecks and the kinds in `SCATTER_FAR` go to the edge.
- **Extinction is `SEABED_EXT`**, 0.33 of the surface's per-channel curve: a third of the floor's colour left at ten tiles, dissolved between `SEABED_FADE` (17 and 28.5 tiles). The other layers (hulls, pier legs) fog linearly in world.js's band to `SEABED_FOG_FAR`, where the floor's green is down to a tenth, toward the horizon colour.
- **Dry land in the patch isn't drawn.** It has depth 0, a flat sheet level with the surface, and from below it read as a sand ceiling over the city.
- **Cost.** A rebuild on a tile crossing is 22 to 32 ms over the Coldwater coast, the same as the 12-tile patch was. Most of the old cost was pushing vertices onto a plain array and copying it; `triS` writes straight into a `Float32Array`. `wreckInCell` rolls its dice before the 48-ring shore search: the chance never passes `WRECK_MAX_CHANCE`, so a roll over it is no wreck at any depth. Same answers, checked over 644 queries, at a fifth of the time.

## Wet glass after surfacing

A dunk lasts under a second, and without something left on the glass it reads as a glitch. No new code draws it: the file already has thirty beads with life, run, gravity, a slipstream flatten and a wiper, gated on rain or storm weather. A dunk opens the same branch.

This is state, which the rest of the sea avoids. The surface is a pure function of position and time because two clients and a server must agree on crests. Water on the lens isn't the sea; nothing reads it back, verifies it or derives from it, so it may remember things (the foam trail's argument).

The beads are seeded heavy and already running. A rain bead starts at full life and must grow heavy first (`life` falls about 0.01 a frame), so seeding it the rain way showed nothing for twenty frames and only ran at sixty. Measured: 1.16% of the frame at surfacing, 2.93% at 1.3 s, 0.95% with a peak of 22 at 7.3 s.

Trap: scene state is cached on the canvas id, so an A/B run twice on one canvas lets the flag-off run inherit the flag-on run's wet glass (the stale-foam-trail trap). It read 0.00% at every delay until each run got its own id.

## Bench clock for temporal events

`clockMs` on `__glSeaShot`. Every bench pins the clock, which suits anything measuring a pose. At the default instant the shot position is in a trough, and no offset inside a valid map box puts the eye under. The dunk is a temporal event, so the instant is a parameter (as `snowForce` is a depth). Sweeping the clock found the deepest instant for the helm seat: 0.296 tiles under at `Date.now = 1750000743600`.

## One night for the ground, and the lamps in it (`RENDER_TUNE.lampGround`)

Built 2026-12-26. Reported as "at night time the grass is too dark by comparison to the road and buildings which seem to have the same lighting regardless of any physical lights". On by default; 0 is the ground as it was, with the pools described in the next section.

Four shaders draw what you walk on, and each had its own night. At midnight with no moon a lawn kept 15% of its day colour, a road 25% and a walkway 40% with a blue veil over it. A tower's moon shadow took another third off the lawn and nothing off the walkway. Only the road and the walkway took light from a lamp, off its halo's alpha, which fades with distance, and a lamp behind you lit nothing.

Now they ask one texture over the map window ([gl/lamp-ground.js](../../client/game/js/panels/gl/lamp-ground.js)) what share of its day colour the ground keeps there. It has two channels: the light of every lit lamp, summed, and how built-up the place is.

- **The city's dark is the walls'** (`nightDark`), and open country keeps `moonNightDim`, so away from the city it's still nearly black. The two meet over a few tiles, by how many tiles nearby are built on.
- **A lamp gives back what the night took, never more**, which is the walls' own rule. A lawn under a lamp is green and tar is still black.
- **It's built from the cells, never from the camera.** `lampGroundFrame` lays it once a window (2 to 3 ms) and again when a lamp goes on or off, so turning round changes nothing and a power cut takes the light off the street. Signal masts carry a street light too, so they're in it.
- **A lamp's head throws its light wide** (`wide`), so half of it is left about 7 m from its foot. A bare bulb's was half gone in 4 m.
- **The moon's shadow is on the kit as well**, as dark as the sheet on the grass beside it, and a lamp fills it in on both (`lampMoon`).
- **Walls take a street lamp at its own strength** (`LIGHT_TUNE.street` in gl/world.js), not its halo's, which is a third as strong past a few tiles. This one isn't behind `lampGround`.
- Trap: the map rides `FLOOR_STATE`, which a redraw frame builds for itself. On `MARK_ENV` it would be cloned to the page with every hand.
- Trap: a map's `id` is what says it needs sending to the GPU, and the page and the street's worker each make maps, so ids start from a random number.
- Trap: each shader declares `uLampG`, `uLampK` and `uLampD` itself, because glsl-smoke can't see into an imported chunk. The facade shader is at its 16 samplers, so a wall can't read the map.
- The small fittings on the Ashway's front are tagged as street lamps but stand on a building, so they're not in the map and light the wall only.

- **Trap: the build worker's GL is paper** (`gl/stream-tape.js` `makePackGL`), and it answers any name it doesn't know, `__raw` included, with a function that does nothing. `ctx.__raw || ctx` is then that function, so a texture made on the real context needs `typeof gl.createTexture !== 'function'` first, as the blue noise and the value noise have. The lamp map went without it, and every night frame the worker built was thrown away (2026-12-27). `duskbuild` has a GL that answers the same way: if it fails on this, the game is wrong and the gate is right. The Room Lab at 21:00 shows it as `gl.pixelStorei is not a function`, in the worker's console lines only.

Gate: [scripts/shapes/lampground.mjs](../../scripts/shapes/lampground.mjs). To look at it, `__street({ x: 907, y: 913, heading: 60, off: { x: 0.5, y: 0.6 }, eyeH: 0.11, pitch: -6, hour: 23 })` in the Modelshop. Shoot on and off back to back: the aurora moves the whole picture by several levels in a few minutes.

## Street lamp pools

`RENDER_TUNE.glPool` (0 is the street as it shipped in clear air; see the dry-night note below). With `lampGround` on, the section above, this is only how strong the lamps in its map are, and the shader term described here doesn't run. Reported as lamps looking like a harsh ball rather than a gradual cone.

Lamps lit nothing on the ground. Everything else a light does to the ground in GLASS is specular (the wet streak in `ground.js`, the glint, the mirror) and gated on water, so on a dry night no term put lamp light on the tarmac. `uPool` is the diffuse half. It uses the same six lights the wet road already ranks and uploads: the specular terms ask what bounces at your eye, this asks what lands on the surface. So a lit doorway spills onto its pavement and a neon sign washes the road under it, with nothing new collected or authored.

It isn't the wall wash turned over. That one has been reverted five times (`LIGHT_TUNE.gain` is parked at 0) because a wall is the subject of the shot and a light across it drowns its lettering. Tarmac has nothing on it to drown.

- **Shape is irradiance.** A point source at height h over a plane gives `cos θ / r²`; normalised to 1 beneath, `h³/(d² + h²)^1.5`. It has no edge: 0.35 of peak one lamp-height out, 0.014 at four times that, so it needs no cut-off.
- **Height is the light's own.** `uWetP[i].z` is already uploaded and the wet streak reads it (*"a sign three storeys up throws further than a kerb lamp"*), so a street lamp lays a pool about its own height across and a floodlight a broad one.
- **Height has a floor.** A light on the ground has h ≈ 0 and `h³/r³` at d → 0 is a singularity: a white pinhole.
- **It adds into the headroom.** `c + k` would saturate a painted line long before the tarmac beside it, leaving a white bar across road markings.

## Glow radius floor and lamp halos

`glowPool` draws `clamp(s0 / f, 3, 60)` pixels, so past four tiles a lamp stays at three pixels while its peak alpha stays the same. At sixteen tiles the disc covers sixteen times the area it should, at full strength. A building glow survives that; street lamps come in receding rows, so a dozen land within a few pixels and composite into one saturated blob over a dark road. The alpha now carries what the radius can't. It's floored rather than taken to zero, because strict conservation puts a lamp at sixteen tiles on 6% strength and a far street light should be visible.

The peak came down too (`LAMP_HALO_A`): `0.42 + night·0.4` was 0.82 at midnight against 0.70 for the brightest building glow, on the one light drawn twenty to a street.

With the pool on, the lamp's second disc is gone. It sat at z 0.01 as a screen-space circle standing in for light on a plane seen nearly edge-on, which is exactly the reported shape. Keeping it would give two owners of one pool, and it enters the light list at ground height, where only the irradiance floor stops the pinhole. At `glPool` 0 it returns, so the 2-D fallback (no shader pool) is unchanged.

## Ground shader lights on dry nights

A separate fix in the same commit. The light list was handed over only when `opts.wet > 0`, so a clear night uploaded `uNWet` 0 and every loop in the shader broke on its first iteration. Reflections didn't care (they're gated on `refl`, `uWet` times a coverage, 0 when dry), but two non-water terms died too: the pool, and the volumetric light shaft, which is gated on haze. So fog without rain had no light cones, with a slider, uniform and loop all correct. Turning `glPool` off deliberately doesn't restore this, so that's the one place the flag's 0 isn't the shipped renderer.

## The fog wash at night

Reported on 2026-11-09 as "bad light washout at night" from the Reaper 2076 on the Coldwater Regional runway (926,905), in fog. The fog wash in `paintWindshield` laid its two noon greys over the finished world at every hour: `rgb(150,158,168)` at 0.34 over the whole frame and a gradient to `rgb(176,184,194)` at 0.5 at the bottom, against a night horizon of (14,16,30). It now scales both by `fogWashLight`, the frame's horizon dimmed by `moonNightDim` over the noon horizon, which is exactly 1 at noon. Measured at 926,907 at 22:00 with the fog density pinned, the world above the dash averages 64 of 255 against 68 for a clear night.

- Trap: any screen-space wash over the world needs a night term. A fixed colour is a noon colour, and the frame can't tell you, because it only looks wrong after dark. Snow on the road was the same fault (see the snow section).
- What's left after the fix is the lamp scatter (`glScatter`), which is meant to be there: it lifts the apron beside the runway from 54 to 87, and a quarter of it is over 110.

## The street kit's night

Reported on 2026-11-06 as "roads seem darker compared to buildings, buildings a bit too bright at night, except lit parts", at 919,905. Two separate things, one on each side.

- **Walls had no night.** `nightDark` sat at 0 from 2026-10-20, set for a look and left there. A pale pillar read 173 at noon and 163 at 23:00. At 0 the lamps can't lift a wall either, because `liftOn` in gl/world.js needs a dim to give back. It's 0.4 now; 0.5 put a comic wall darker than the walkway under it.
- **The kit has its own night.** It's a mark (`vTex` -2 to -4), so it never took `uWLDim`: an up-facing deck kept about 18% of its colour while the wall beside it kept all of it. `RENDER_TUNE.markNight` is the share of its ambient the night leaves (0.5 as shipped, 0.75 now). Since 2026-12-26 it and `markPool` only run with `lampGround` 0; the kit's night is the ground's. The South Lock, the AA batteries and the media lot share this path.
- **The kit covers the road's pools.** It's laid over the ground pass, so ground.js's pools land under it. `RENDER_TUNE.markPool` puts the same term on up-facing marks in solids.js (0 is off). A lift toward the day colour, the wall's rule, can't do this: the lane's asphalt reads 33 at noon and 36 at night, because the night adds blue to a mark.
- **The pool loop rejects on position first.** A cell lists up to 81 lights and most are neon. Reading each one's colour cost 45 ms of a 147 ms street-level frame in a hidden pane; rejecting past a tile before the second fetch took it to about 4 ms.

Once walls dim, the lit-window guess in context.js decides what stays lit, and brightness alone can't. Pale trim and a mint pane are both near 0.7. So the guess moved up to 0.68-0.88, and two better signals sit beside it:

- `vLitN`: the face's night colour is brighter than its day colour, so the arm lit it after dark. Only on faces that take their own colour; the atlas's are the material page's to answer.
- A flat face that's strongly coloured counts as lit, on the peak channel rather than luma, because a sign's fill has one colour day and night and a blue sign is far under any luma threshold. This also holds a painted saturated board up after dark, which is the cost of having no emissive flag on a face.

The numbers come from `__street` at 920,905, heading 180, with every `sl` patched to 1. Pin nothing and read the median of a rect, and pick rects on chrome panels: the lane and the belts are dark at noon too, so they can't show a night. The kit is the city street: only 3 tiles have a road with no `sc` near buildings, and they're out on the highway.

## Measuring the pools

`__street` can't measure it: it freezes no clock and pins no dial on purpose, so it's for the picture only. An A/B of the gain there had the control moving 5.47% against an effect of 3.93%.

`__glPool()` in the Modelshop is the number; its control reads 0.00%. The frame moves 0.09% at gain 0.4, 1.46% at the shipping 1.2, and 4.17% at 2.4. The road's flatness (share of pixels within eight levels of each other) holds at 58–62% throughout, so the pools stay pools. `peak` stays at 71 from 0.4 to 1.8 because the term adds into the headroom: a gain that raises the peak without raising `moved` is growing the ball back. The 13:00 rows read 0.00% at every gain, the control that matters: the list has no night term, so `uNight` is the only thing preventing the wall wash's pink-cast-at-midday bug.

Trap: `glbench`'s synthetic street has a white blob at its vanishing point even with the lamps deleted, and it was mistaken for the reported ball for most of an hour.

Trap: every lamp in the baked flight snapshot is off. `sl` comes from `furniture.light_on`, which the content import leaves at 0, so 84 lamp posts render unlit; `__street`'s `cells` patch lights them for a frame.

Gate: `npm run gl:pool` ([scripts/shapes/lamppool.mjs](../../scripts/shapes/lamppool.mjs)), in the `pretest:regress` chain and in `shapes:smoke`, mutation-tested 13 of 13.

## Lightning channel

`RENDER_TUNE.boltDetail` (0–1); `boltForce` is the bench seam. The server is still the single strike authority (`stormTick`); everything downstream changed.

There were three generators: windshield.js had one for the world channel and one for the on-glass channel, and hangar-ambience.js one for the doorway, each a nine-ish-node zigzag with its own jitter, width and colour. Now there's one channel in `client/shared/lightning.js`, one painter in `lightning-draw.js`, and three readers that differ only in projection.

The channel is recursive: four generations, ~20 branches, each thinner and fainter. Rules that stop it reading as a bush:
- A branch takes a bearing away from its parent and holds it. Re-jittering about the vertical gives every fork the trunk's shape.
- A child whose bearing points back at the channel is mirrored about the axis. A pure rotation turns half of them round so the tips hook home, which reads as legs.
- A branch stops in the air. Left to ground freely it's 4.7 arrivals a bolt.
- Hitting the floor ends the branch. `f <= 0` used to clamp it, so it carried on at constant height and projected to a hard white bar across the road.

Brightness is a restrike schedule: a return stroke and two or three more up the same channel. Later strokes barely touch the side branches (they belong to the stepped leader), so the channel stammers while the tree fades once. It's rolled at birth and deterministic; the old one multiplied by a per-frame coin flip, so a fast machine flickered and a slow one didn't.

The channel starts at the cloud deck. `topZ` was `max(3.5, cam.EH + 1.5)` against `cloudBaseZ('storm')` of 5.66, so channels began below the deck and were shorter than a thirty-storey tower (5.9 tiles), reading as a spark between roofs.

## Lightning draw order

Additive white can't exceed 255 before a wash, and the channel was drawn inside the world block with `applyStormGrade` (now `stormGradeOps`, painted by `paintGrade`), the fog wash, the G-grey and the truck's headlamps-off wash (`rgba(6,8,14,0.62)` over the whole world) all after it. In a real cab frame the hottest channel pixel reached luminance 102 against a night sky of 15. Drawn after them it's 255.

The headlamps wash exists so a driver without lights can't see far, but lightning is visible without headlamps. The flood was already drawn after the grade, so the strike's light escaped the murk while its channel didn't. Both are now one block after every grade and still under the glass (cab trim, windscreen post, dash and water on the pane are in front of you). The flood goes first and the channel over it, or the channel loses half its contrast to its own light.

It's banked through `bankInto`, a named closure with two callers, because a second hand-written copy of the transform could get the shudder or bank sign wrong unnoticed. `cam` is passed forward in a local (`boltCam`, the `CAB_CAM` idiom) because it's built inside the world block and the bolt is now drawn after it.

## Lightning scene light

Three additive lights under the channel, all on the same envelope:
- **Area:** a broad pool centred on the channel. Its radius is a world reach through the lens (`BOLT_LIGHT_TILES`), never pixels: a strike two streets away lights two streets, where a fixed disc lights the whole frame and reads as a filter. The flat flood dropped 0.5 → 0.3 when this arrived, because the two together blew a night street to white. The flood remains for strikes outside the frame, which is most of them.
- **Ground:** a pool on the ground plane, its ellipse solved from four projected points. Its flattening is capped, deliberately not physical: an eye 0.12 tiles up looking ten tiles out sees 1.1 px of height against 100 px of width, which draws as a bar. What's drawn is light scattering in the air above the contact.
- **Cloud:** lit from inside as a cluster scattered off the bolt's seed, because concentric circles read as a lamp in the overcast.

None of them uses `glowPool`. It gates on `ADORN_TIER` and `POWER_DUTY`, frame state left by the last building drawn, so a bolt after a blacked-out tower would be switched off by the power grid, and its canvas path goes through a queue flushed with the world pass two hundred lines earlier.

Gate: `npm run gl:bolt` ([scripts/shapes/bolt.mjs](../../scripts/shapes/bolt.mjs)), in the `pretest:regress` chain and in `shapes:smoke`: 22 claims, mutation-tested 14 of 14.

Trap: its ordering claim reads raw source (other scans blank comments first) because `blank` wipes a template literal whole and the wash it looks for is one. So every anchor is a call with its arguments, never a function name.

Trap: two claims first tested themselves. The outward rule was "did the branch end further out", which branches do anyway (1.6% against 6.0% with the rule off, needing a threshold too loose to flake). The one-envelope rule counted `boltBright` readers, which survives the flood growing its own sine because there are three.

The picture is `__glBolt()` in the Modelshop and the number is `__glBoltLum()`. `__glBolt` crops rather than rendering bigger (unlike `__glSeaShot`) because `paintWindshield` sizes its backing store from `clientWidth`, so 2× CSS width gives the same picture. `__glBoltLum` needs a control frame with the strike pushed past `BOLT_MAX_DIST`, because the brightest pixel in a storm frame is usually a lit raindrop or the weather badge.

## Storm sea floor

Reported as weak waves in storms. The sea's target is `Math.max(live wind in knots, stormSeverity × SEA_FULL_KT × K)`: wind drives the sea and the storm grade raises a floor. But the day's wind comes from a climate profile's `monthly_wind_kph` (all authored profiles are 10–22 kph), `windFromView` converts at 0.54, and nothing in environment.js added a storm term. Live wind topped out near 12 knots against a floor of 31, so the `max` took the floor every frame and K did all the work. At K = 0.7 the worst weather asked for 31.5 of a 45-knot scale: Hs 2.79 m, tallest crest 1.96 m. At the full scale it's 3.99 m and 2.82 m, which matches what section 21's hydro launch was already tuned against.

It's still a floor and a `max`, so a weather-aware wind restores the original design and a windy clear day can still exceed it. Section 23 of `sea.mjs` reads the fraction from the source and fails if one comes back, with a ladder control (crest 0.11 → 0.20 → 0.29 → 0.39 tiles across quarter-severity steps), because clamping every storm to the top would pass the first check and make every grade produce one sea. Mutation-tested.

## Weather-aware wind

This was first recorded as "the game's wind is weather-blind": `windKph` is read by wind chill, the audio wind bed, NPC banter, windsocks, flags, rain slant, spindrift and the sea, and it reaches `apparentTemperature`, making it a gameplay decision.

Half of that was wrong and the other half is fixed (2026-09-27). The day's wind was never weather-blind: the weather plugin's `WIND_BY_WEATHER` doubles it on a storm day. It was blind to the live field: one figure for 24 hours whatever cell was overhead. `getZoneWindKph(zoneId)` / `getWindKphAtGrid(x, y)` in environment.js scale the day's wind by the tile's `stormIntensity` (×1.85 at a cell core) and `precipRate` (×1.25), putting a storm day's ~46 kph at ~85 under a cell (about 46 kt). Wind chill, clothing wetness, the zone snapshot the client renders from, the ambience wind bed and the flight sim's sky push read it; the HUD and forecast keep the day's headline. It can't feed back, because severity derives from the forecast wind.

Gusts: `client/shared/wind-gust.js`, `RENDER_TUNE.windGust`. A zero-mean speed multiplier and direction veer off the wall clock, scaled by how stormy the sky token is (±12% and ±6° quiet, ±45% and ±22° in a squall), so two clients see one gust. `windFromView` applies it and the cockpit flight model uses the same function. That replaced a private sine on the client clock plus a `sev * 13` kt weather baseline, which double-counted a storm once the sky push carried live wind.

Trap: every windsock pointed 250° and flew 1.85× too hard off the cockpit. They read `v.windVec?.dir ?? 250` (set only when airborne) and treated `v.wind` (kph) as knots. They read `windFromView` now.

Gate: `npm run gl:wind`, in both lists.

## Forward-leaning waves

`SEA_SKEW` 1.4, `SEA_ASYM` 2.0 in sea-swell.js. Reported as waves not breaking over.

- **Skewness** is vertical: sharp crests over broad troughs. The sea has had it since the Stokes term shipped.
- **Asymmetry** is horizontal: the front face steeper than the back, crest pitched forward. It's what reads as about to break. Measured before this change, asymmetry was −0.003.

The two are the same harmonic in quadrature (skewness on `cos 2θ`, asymmetry on `sin 2θ`), so the lean costs one sine per train. Both scale with `kA` because the second-order Stokes correction is proportional to steepness: a glassy sea is symmetric by arithmetic and a gale leans because it's steep. A flat offset would pitch a dead calm forward. `SEA_SKEW` is a gain on the nonlinearity, never the height: a wave nearing breaking moves energy into its harmonics at the same total energy, so JONSWAP still owns Hs. Measured: crest 2.74 → 2.86 m, Hs 3.99 → 4.06 m, with the shape changed completely.

True breaking over can't be reached. A breaking wave is multi-valued (the lip is over the trough, so one (x,y) has three heights), and the sea is `seaHeight(u, v, t)`, single-valued. Four readers ask "what's the height at this world point": the floor shader (which recovers a world point from the screen), the mesh vertex shader, the hull's ride, and the gate. A true Gerstner wave is parametric and would need an inversion, and it folds past ka ≈ 0.5 (the cusped-shoreline bug `coastWarp` already shipped once). So the lean is vertical: it can pitch a wave forward and never overturn it.

Gains were swept against face angle. The Stokes limiting wave has a 120° crest (a 30° face), and the shipped sea already peaked at 30.8° because a superposition exceeds any single train. At skew 1.4 / asym 2.0: vertical skewness 0.178 (observed seas +0.1 to +0.3), horizontal asymmetry 0.483 (observed 0.5 to 1.5), steepest face 34.8°. Asymmetry saturates near 0.6 (2.0 → 3.0 buys 0.51 → 0.60 for three degrees of face), so there's nothing above worth taking.

The derivative was written out at seven call sites (four JS, three GLSL), each a chance for the lighting to describe a different surface from the geometry. It's one `stokesD`/`seaStokesD` now. The "analytic slope is the slope" claim catches a mismatch: dropping the lean from the derivative alone fails at 8.02e-4.

## Foam on the crest front

`SEA_FOAM_LEAD`. Whitecaps threshold on the chop (three plain sine trains with no Stokes term), so they sat symmetric about crests that now lean.

- The amount can't change, only where it lands. The threshold is quantile-inverted to Monahan & O'Muircheartaigh's observed coverage, so biasing the test would foam the wrong fraction for the wind. Shifting the sampling position moves the pattern and leaves the distribution alone.
- It's a second sample, not a shifted `wv`, because `wv` also drives surface shading and moving it slides the lighting off the geometry.
- It's read off the chop, never the whole surface, or the mask inherits the swell's 8.6-tile period: bands of whitecaps marching across the bay.

Section 24 of `sea.mjs` gates all three, mutation-tested 5 of 5.

Trap: a `const float` declared inside `SEA_GLSL` is invisible to any shader including it via `${…}`, because `gl:glsl` cuts interpolations before scanning (correctly, since names inside are JavaScript). The answer, as for the sidebands, is to interpolate the JS value, so there's one number.

Trap: two heredoc-mangled regexes went in with it. A regex with its escapes stripped is still valid and matches nothing, so section 23's `SEA_FULL_KT = (d+)` took its fallback of 45 and passed against a number it never read.

## Modelshop serves a stale glbench.js

The Modelshop server caches `glbench.js` in memory. It once served 206 KB against a 305 KB file on disk, with `window.__glSeaShot` absent and no error. Restart it (`npm run modelshop`) after editing a bench; if a bench on disk is `undefined` in the page, check the served byte count first.

## Crest spray

`RENDER_TUNE.glSeaSpray` (0 is the sea as it shipped). Spindrift already existed and is different: foam already torn off and dragged downwind along the surface, in the water fragment shader above about Force 7. This is water thrown into the air as a crest collapses. Measured: 0 droplets below sea state 0.5, then 14 / 28 / 70 / 154 up the scale, and 0 with the flag off.

- It's arithmetic, not a particle system (the flocks' rule): a puff is a pure function of its site and the wall clock, nothing stored or stepped, so two clients see the same spray. A droplet lives under a second, so an emitter would buy nothing.
- It breaks where whitecaps break, off `seaFoamThreshold` (the chop's quantile at Monahan's coverage). A second criterion would put droplets over unbroken water.
- It can't go through `pushLight` (the `shippingOn()` trap a third time). That funnel opens with `if (POWER_DUTY <= 0) return`, and `POWER_DUTY` belongs to the last building drawn, so spray would vanish over open water whenever the previous tile was a blacked-out tower. It writes to the sink itself.
- It's emitted beside the ground pass's dressing, with the sinks armed. Emitted earlier, it reaches a null sink and paints on the canvas over the composited city (`emitGroundLate`'s bug).
- Site count isn't the dial. At 22 sites in a full gale exactly 2 broke, which is 9%, Monahan's Force 9 figure. The sea was under-sampled, so the fix is more drops per crest and more sites.
- A droplet is a puff, not a point. At `2.2/f` a drop three tiles out is 0.73 px and clamps to the floor, so the burst rendered as single-pixel specks.

Section 25 of `sea.mjs` gates the four silent failures, mutation-tested 4 of 4. The picture is `sprayTally()` on a painted frame, since no headless harness reaches a sprite.

## More wave components (reverted)

32 components were built, measured and reverted. Built as a generated 13+14 sideband fan (the directional-spread claim refused a first golden-angle fan that put sidebands on the peak's heading). Per-fragment transcendentals went 26 → 95 and per-vertex 22 → 91, a 3.65× cost this machine can't resolve (`__glSeaCost` at 2560×1440: 0.63 / 0.10 / 2.67 ms against a 5.59 ms spread). The picture barely moved: the band carries only 7.4% of the swell's energy and 6.0% of the wind sea's, so the peak keeps 96–97% and each of thirteen components is worth 1–13 cm against a 1.05 m peak swell, mostly smaller than the chop (14 cm), which is itself only a normal map past six tiles.

The lever is the band's energy share, not the count. Raising it flattens the crests (Stokes correction goes as amplitude squared; measured 0.154 → 0.087 last time the peak's share dropped, and the compensation built then covered a different bug). A real spectral widening means rebalancing and retuning the nonlinearity, judged on screen.

## A seat's scene handed to the street (2026-12-27)

Getting out of a vehicle used to show the loading screen, because the street on foot is painted by a worker and the worker starts with nothing. The seat had the same city on the card already, so the street takes that.

1. The seat closes. `board-cover.js` `coverLeaving` copies its last frame over the picture, and `keepWindshield(id)` renames its GL scene (`glRenameScene`) so the teardown doesn't throw it away. An unclaimed scene goes after 8 s.
2. `openFreelook` calls `takeWindshield(id)`. If there was a scene, it draws no veil and sets `st.pageFirst`, and `footWorkerWanted` holds the worker back, so the page paints.
3. The held frame lifts on the first quick paint, and after the third whatever it took (`pageFirstTick`).
4. 1.5 s later (`FOOT_TUNE.pageFirstMs`), and not during the get-off shot, the worker starts behind the page and takes over when it's as good, as it does out of a room.

- ⚠ The street wants buildings the seat didn't have, and building them all in its first frame was 0.8 s. While `pageFirst` is set every paint runs under `glBakeBudget`, so they're built a few ms a frame with the seat's city still up.
- ⚠ The strip of city the glass reflects (`skylineFaces`) asks for every building's faces, so under that budget it reads only the ones captured already, and is built again next frame while any are missing.
- ⚠ Your own vehicle's outside is new to the page if you boarded from a street the worker painted. The seat makes its shadow and its lowest point ready while you're stopped (`warmContact`), the first time the prompt shows.
- ⚠ So are the cars in the sky, which no seat draws. `takeWindshield` starts `CAR_EASE`, so they come in one a frame, nearest first, with their shadows. All six in the first frame were 0.7 s.
- ⚠ And the rooms' and the people's shaders, which no seat draws with. `seat-exit.js` has them compiled off to the side (`warmScenes`) the first time the prompt shows.
- ⚠ The street view you boarded from closes after the seat has opened, so `closeFreelook` leaves the pane alone when a seat is in it. It used to empty it, and a truck climbed into off the street was a blank pane.
- ⚠ For a while there are two cities on the card, the seat's and the worker's, about 1.7 GB more. The seat's goes `FOOT_TUNE.keepSeatMs` (3 s) after the worker takes over, not the 30 s a room's is kept.
- A seat whose close carries no `view` is torn down as before.

## Hydro seat

`plugins/powerboat`, `client/game/js/panels/boat-view.js`. The race boat had a hull, a flight model and a sea, but no inside seat. It follows the cab's shape: windscreen, wheel, lever and a text rung.

- **One geometry inside and out** (`client/shared/boat-house.js`). The pilothouse from inside and outside were two hand-written station sets with windows in different places. One module owns the hull stations and house curves; `aircraft3d.js`'s `buildBoat` and `interior-shell.js`'s `boatProfile` both read it. The exterior mesh is byte-identical to the pre-move one (sha256 pinned); re-run that check after any refactor. The scale bridge is `mPerUnit = eyeM / eyeZ`, stated once: tiles-per-unit cancels, so an eye height in metres and a hull in tile units meet at one expression.
- Trap: `SHELL_PROFILES` evaluates profiles at module init, so a `const` one uses is in its temporal dead zone. The boat profile is a memoising getter.
- **Trim is `1 + k·trim`.** Neutral trim reproduces the shipping handling exactly (`Object.is`), so the tabs cost nothing on untouched boats (like `calibration: 100` for chrome).
- **The text rung is `conn`.** It's something you act through, so it's `prefersTextMinigames`, never `prefersLoggedPanels`: deleting the wheel would leave you stuck in a moving boat. Bells are words (`stop`/`slow`/`half`/`full`/`flank`). The bearing controller's gain is `err / max(6, turnLock · dt)`; a fixed gain hunted (19 overshoots on `slow`) because rudder authority depends on the bell. `steerFor` is exported so the gate measures the controller itself.

Six controls were wired to nothing, each correct-looking at the call site:
- `onHold`/`setAngle` aren't in the wheel's API (`setAccent setHeld setDragging wind setEnabled getAngle getLock destroy`), so keyboard steering did nothing.
- `dispatchAction('BOAT_BREAKUP', {…})` takes one object and returns `Unknown action: undefined` rather than throwing, so a wreck was a silent no-op.
- The weather hand-off sent `ground` where the renderer reads `wxGround` (the `gl:snow` hand-off trap).
- `rampV8` reads `{rpm, pedal}` and was given `{load, nitro, airborne}`, with the pedal passed as rpm.
- S was bound to an astern term `stepBoat` doesn't have.
- `boat_sim_close` had no sender, so ESC cleared `aboard` and left the seat open.

Trap: handlers are `(args, raw, player, broadcast)`, and one was written `(player, args)`. It passed a 10,051-check suite because the case only asserted a refusal, and a handler reading a player object as an argument string does refuse. A check must seat the helm and assert the bearing moved.

## Hydro HUD wheel

The 2-D HUD wheel was the Echelon's round rim, while `wheelFaces` in interior-shell.js has drawn a butterfly with shift lights in 3-D since the pilothouse shipped. `art: 'f1'` is now the HUD view of the same object.

- A ship's wheel is round because it's geared several turns lock to lock and your hands travel round it. A race boat is under a turn (`lock: 0.5`, ±90°) and your hands stay on the grips, so the top and bottom of the circle are dead weight.
- The waist makes the shape. A first cut with flat top, flat bottom and straight sides read as a games controller.
- Grips must be lighter than the face (`feedback_detail_parts_need_own_palette`): in the same near-black carbon, the silhouette had no handles.
- The shift strip reads `st.sim.rpm` (the crank), never `pedal`. A caller with no `getRevs` gets no strip, so the truck and yacht wheels are unchanged.
- No strobe at the limit (the drug-FX rule). A first full-width flash at 0.55 alpha buried the lamps; it breathes at 0.16 behind them.
- The centre readout counter-rotates (the chess set's trick), or it's upside down at full lock.

No headless gate can see these. `scripts/client/boatseat-smoke.mjs` mounts the seat, paints it, checks packet arity against the server's own unpack and builds all four marina tabs, and a plausible wrong wheel passes all of it. The instrument is a scratch page served from `client/` as web root with the widget mounted three ways (centred, at lock, truck art as control), the `reference_fsim_layout_harness` idiom. Both defects above were found only by looking.

## Torn foam

`RENDER_TUNE.glSeaTear` (0 is the smooth threshold as shipped). Reported from the air as whitecaps like soft glowing blobs in rows. Measured, foam patches had a perimeter 1.25× that of a round disc of the same area. `cap = chop > threshold` on a smooth field can only give smooth-edged islands, so no threshold tuning could fix it. After: raggedness 19.6 → 24.3 with coverage intact; control 19.60 against 19.61.

The tear goes into the field, not the finished mask. Eroding the mask with noise would foam a smaller fraction than the wind says while the gate stays green (it checks the threshold, not pixels). `seaFoamThreshold` is the quantile of the field the shader tests, inverted against Monahan & O'Muircheartaigh's whitecap fraction; perturbing the field and re-quantiling preserves coverage (tracks Monahan to ~1% at 10/22/34/45 kt). So the quantile is per tear gain (capped at four entries, quantised to 0.02; each is 65,536 doubles and the gain is a slider). At flag 0 the shader tests the smooth chop and must get its quantile, or the off switch changes how much sea is breaking.

The core stays solid: `cap` ramps from the threshold, so deep in a crest the mask is far past 1 and the perturbation does nothing, while at the rim it decides. Noise multiplied into the final alpha would punch holes and read as dither.

Amplitude is set against the field's gradient. A perturbation moves the boundary by `amplitude / |grad chop|`, and that gradient is 2.43 per tile. The first cut's 0.16 moved the edge 0.066 tiles against a 0.29 crinkle period, which measured as no change. Too fine is equally invisible: at 90 rad/tile the shift exceeded a whole period and folded into sub-pixel noise. It ships at amplitude 0.40 and 42 rad/tile: a 0.15-tile crinkle displaced 0.066 (ratio 0.44), the ragged regime. All three look smooth in a screenshot.

## Two foam populations

Monahan & Lu (1990): Stage A is the actively breaking crest (about a second, dense, bright, along the crest); Stage B is the patch it leaves, living five to ten times as long, spreading and dimming, and covering 1.5 to 40 times the area of active crests at any instant. The mask had one population and one brightness.

- The ramp was `×9`, crossing 0 to 1 in about a tenth of the chop's range, so nearly every foam pixel saturated into a flat slab. It's `×3.4` now, clamped, with the upper ramp as Stage A.
- The stages are nested (the active core inside its patch), so the thresholded region is still Monahan's fraction and only the shading across its depth changes.
- Stage B is a desaturated blue-grey, since decaying foam is a thinning raft of bubbles with water showing. White would just enlarge the slab.

Whitecaps are streaks. The chop is near-isotropic, so thresholding gives round islands; a wave breaks along its crest. The shader already biased foam onto the wind sea's long crest lines, but the bias wasn't zero-mean and added coverage above the quantile (despite a note claiming "the same number of white pixels either way"). Centred on 0.5 it redistributes, and elongation follows. The tear's frame is stretched along the crest by `SEA_FOAM_ALONG`. That stretch can live in the shader alone: rotating and scaling a stationary field changes correlation lengths but not its marginal distribution.

## Foam quantiler accuracy

The quantiler had badly estimated its distribution since it shipped. At N = 8192 there are eight samples above the 0.1% quantile, and the lattice used one multiplier per axis off the same index, walking a line through the domain so whole regions were unsampled. Against 400,000 fresh samples the sea foamed 0.050% where Monahan says 0.102%, and 0.92% where he says 1.51%. At N = 65,536 on an R2 low-discrepancy lattice it's 0.103% and 1.500%, and the suite's figure went from 1.49 points to 0.12. It hid because the check was in points: a factor-of-two error at 22 kt is 0.58 points, under a 2-point bar. The gate now has a relative bar too; mutation testing shows a 51% error is caught.

Traps in this feature, all silent:
- The amplitude was applied twice: `SEA_FOAM_TEAR × tune` in JS, then multiplied by `SEA_FOAM_TEAR` again in the shader (0.16 × 0.16 = 0.0256, a two-centimetre edge). The gate checks the return's shape (`return amt * seaFoamTear(q, t);`), because a mutation writing a bare `0.16` passed a check looking for `SEA_FOAM_TEAR`.
- The ramp and two stages went in unconditionally, so flag 0 left foam dimmer and differently coloured than shipped. An off switch that doesn't switch off corrupts every later A/B.
- A flat calm's threshold was a hardcoded 1.2 meaning "above the field's max", and the tear widens the field, so glass mornings grew whitecaps. It's derived from the samples now.
- The coverage gate sampled the smooth chop against the torn threshold (reporting 2.0 points at 55 kt from its own mismatch). It checks both settings against their own fields now.
- Two gate checks couldn't pass: the tear-spent-once check sliced `seaFoamTorn` backwards (bounded by `seaChop`, declared above it) and came back empty; and its regex lost its backslashes in a heredoc, becoming `/return amt * seaFoamTear(q, t);/`, valid and matching nothing. Both "caught" every mutant by always failing. Use the Write tool for anything carrying a regex.

## Far-water whitecaps

`floor.js` used absolute whitecap thresholds (`wv > 0.90`, `wv > 0.86`) without the Monahan inversion, so the sea beyond the 14-tile mesh patch foamed on a fitted constant. In the diagnosed frames `glSwell: 0` left 0% bright pixels, so visible whitecaps were the mesh's, but that wasn't guaranteed. Fixed 2026-09-27 (`RENDER_TUNE.glFoamFar`): the floor and its 2-D twin test `seaFoamThreshold(kt, 0)`, the tear-0 quantile of the smooth chop they draw, with the noise mask off the whitecap. `sea.mjs` section 30 holds it to Monahan within 3.7% at 12–45 kt.

## Whitecap size

`seaFoamFine`. Reported as foam still blobby after the tear. Patch size and edge raggedness are separate: a patch is a level set of the thresholded field, so its size comes from that field's wavelengths. The foam was tested on `seaChop` (trains of 1.09, 1.20 and 0.60 tiles), so every whitecap was a four-to-eight-metre island.

More tear doesn't fix it. A connected-component census at six times the shipping tear: patch count 43 → 122, largest only 2454 → 755 px, median collapsed to 6 px. Noise shatters small patches into speckle and leaves big ones. Perimeter/√area rises throughout that sweep, so the raggedness metric alone would endorse cranking the tear.

Whitecaps come from short breaking waves, so the foam test gets two real trains at about 0.25 and 0.17 tiles (1.8 and 1.2 m), added to the foam test only. On an air frame at 45 kt: 43 patches (mean 224 px) became 80 (mean 69), largest 2454 → 1149, median 38 → 10, with no speckle collapse and a bit-identical control. Frequencies come from the dispersion relation (ω² = gk, g read off the chop's trains at 0.141 in these units) and are snapped to the 0.01 rad/s grid, or `seaClock` loses phase-exactness and every client gets a foam seam every ten and a half minutes.

These trains must never reach the surface. The mesh carries 5.4 samples across the shortest chop train and can't resolve 0.17 tiles, and a fragment normal describing a wave the geometry doesn't draw is forbidden. `gl:sea` walks `seaRoll`, `seaWind`, `seaSlope`, `seaChop` and `seaHeight` and fails if any mentions it. It also rides the tear's switch at both ends (`step(uTear)` in the shader and the same gain in the inversion), since gating one only gives flag 0 a threshold for a field it doesn't test. Mutation-tested 3 of 3. Trap: one of the three claims couldn't pass on the clean tree at first (a 900-character window overrun by the comment block inside `quantiles`).

## Bigger storm seas (101 m swell)

At the top of the scale the sea was Hs 4.06 m, crest 2.97 m, trough-to-crest 5.57 m: WMO sea state 6 ("very rough"; 6 starts at 4). A real storm is state 8 at 9–14 m. This step made it Hs 6.52 m, crest 4.64 m, trough-to-crest 8.72 m: state 7 ("high").

- **The ceiling was the fetch.** JONSWAP puts Hs on `sqrt(FETCH)`: 50 km was worth 4 m at 45 kt, 130 km is worth 6.5. Raising `SEA_FULL_KT` instead would need 73 kt and would move a number eight other systems read (wind chill, audio bed, windsocks, flags, rain slant, spindrift, NPC banter, `apparentTemperature`). Fetch only means "how much open sea beyond the map".
- **A tall wave must be long.** Limiting steepness is H/L = 1/7, so the old 60 m train could carry 8.6 m and was already at 64%. Past `SEA_KA_LIMIT` (0.443) the second-order term overtakes the fundamental and the crest notches. The dominant train went 60 m → 101 m; steepness 0.092 → 0.086 (64% → 60% of the limit).
- **The wind sea lengthened too.** Amplitude splits 60/40 and rises with Hs while k doesn't, so on its old 22 m wavelength at Hs 6.5 m it would hit kA 0.610. At 38 m it's 0.357, gentler than its old 0.381.
- **Frequency first.** ω is snapped to the 0.01 rad/s grid and k derived from it, because `seaClock` wraps at 2π/0.01 and a free ω puts a seam across every client's sea every ten and a half minutes. ω 0.31 → 0.24, k 0.7272 → 0.4357 through ω² = gk, with g from the train's old pair.
- **Sized to the patch.** `PATCH_R` was 14 tiles and the new train 14.42, one whole wave across the displaced mesh. A real Hs 12 m sea has a 14 s period and a 306 m (43.7-tile) wavelength, three times the patch, which draws as a tilting slab beside the flat floor.

Knock-ons:
- The hull's worst gale attitude went 11.1° roll / 11.0° pitch → 9.0° / 7.7°, because the fitted plane follows slope (H/L), which fell. She heaves 0.425 tiles (3.0 m) over six seconds. No retune; effective-slope coefficient unchanged.
- The hydro launches 13.5 → 8.5 times a minute at the same 0.032-tile peak, because a long swell is a gentle rise and short chop is what throws a boat. `launchVs` isn't retuned: the launch speed is the kick, so a lower bar only buys more negligible launches (at 0.03 it left the water 357 times a minute and never cleared 0.011 tiles). More air needs more chop.
- `seaSlope` keeps its own copy of the peak terms, and moving `seaRoll`/`seaWind` left it describing the old 60 m wave. `gl:sea`'s "analytic slope is the slope" check caught it. Its `0.540 * cA` / `-0.405 * cA` constants are `SEA_PH`'s wavenumber times the wind train's `pm` and must not move with the train; only the ku/kv in front change.
- `sea-audio.js` derives its LFO rates from `SEA_ROLL.w`/`SEA_WIND.w`, so the bed now breathes at 26.2 s and 16.1 s (was 20.3 and 12.3) with no edit, and `scripts/audio/sea-smoke.mjs` stayed green. Only comments quoting the old periods needed updating.
- A low camera is under the surface 36.3% → 41.6% of the time at 45 kt, ducking up to 4.29 m. The dunk shader and wet glass handle it.

## Sea headroom at the 101 m wavelength

The limiting wave at 101 m is 14.4 m trough-to-crest; the sea sat at 8.72. Sweeping fetch with everything else fixed:

| fetch | Hs | trough-to-crest | % of the limiting wave | steepest face | sea state |
|---|---|---|---|---|---|
| **130 km (shipped)** | **6.52 m** | 8.72 | **60%** | 35.8° | 7 high |
| 200 km | 8.17 m | 10.99 | 76% | 42.9° | 7 high |
| 300 km | 10.14 m | 13.77 | **95%** | 50.1° | 8 very high |
| 450 km | 12.66 m | 17.34 | **120%, impossible** | 57.7° | none |

Hs 10 m is inside the limit but its 50° face (against Stokes' 30°) reads as a sawtooth. The practical ceiling at 101 m was about Hs 8 m (76%, 43°). Past 100% the crest notches, so the 450 km row is broken.

Holding steepness at 60% of the limit, the wavelength needed is `9.36 × Hs`:

| want | needs a wave of | in tiles | against `PATCH_R` 14 |
|---|---|---|---|
| Hs 6.5 m (high) | 101 m | 14.5 | fits, exactly one wave |
| Hs 9 m (very high) | 140 m | 20.0 | 1.4× |
| Hs 12 m (very high) | 187 m | 26.7 | 1.9× |
| Hs 16 m (phenomenal) | 249 m | 35.6 | 2.5× |

The grid can't be coarsened to pay for it: the 0.60-tile chop needs about five samples, so `PATCH_PER_TILE` can't drop below 9 inside `glSeaChopR`. A uniform 14 → 28-tile patch is 64k → 254k vertices (4×).

Cost was unresolved on this machine. Through `__glSeaShot` at 1280×720, PATCH_R 28 measured a 77.3 ms median against 129.2 for PATCH_R 14, with overlapping spreads (67–172 and 77–172): scene-build noise. `__glSeaCost` puts the whole sea at 0.16–0.23 ms against a 2.06 ms spread. The vertex count is the deterministic figure; a real answer needs a bench timing the patch build and draw alone with dials pinned.

A uniform grid is the wrong shape anyway: chop is displaced only within `glSeaChopR` (6 tiles), so at PATCH_R 28 about 95% of 254k vertices would carry only a 101 m wave needing about one sample per tile. A graded grid (dense at the eye, coarse at the rim) buys the radius near today's count.

## Graded sea patch (state 8)

Built: `PATCH_R` 14 → 28, `PATCH_FINE_R` 6, `PATCH_RIM_STEP` 1.4. Hs 12.0 m, crest 8.62 m, trough-to-crest 16.1 m: WMO state 8 ("very high"). The tables above are superseded in their numbers but the order held: the patch had to grow before the wave could lengthen, and the wave had to lengthen before it could get tall.

- Uniform at 28 tiles would be 504 divisions a side, 254,000 cells. Graded, it's 19,348 cells, against 63,504 for the old uniform 14-tile grid (measured through `window.__seaPatch`).
- Division counts are derived: the fine zone owes `PATCH_PER_TILE` for the chop, the rim owes `PATCH_RIM_STEP` for the wind sea. A hand-sized grid goes wrong when either moves.
- Grading is separable, so the fine zone is a square (reaching 8.5 tiles where it owes 6), which avoids T-junctions without stitching.
- `PATCH_FINE_R` must never be below `glSeaChopR`, or a 0.6-tile wave is displaced in cells too coarse for it: torn geometry, silently, since the lighting still describes a smooth wave.
- The knee is a 12× spacing jump (0.111 tiles inside, 1.38 at the rim) that doesn't show: the chop taper is zero at 6 tiles, so only the 179 m wave crosses it, at 18 samples per 1.38-tile cell.

Trains: roll 101 → 179 m (k 0.4357 → 0.2451, ω 0.24 → 0.18, period 26.2 → 34.9 s); wind sea 38 → 69 m (k 1.1462 → 0.6362, ω 0.39 → 0.29); fetch 130 → 440 km. `kA` is 0.113 roll / 0.239 wind against the 0.443 limit, and trough-to-crest is 63% of the limiting wave (60% before) while Hs nearly doubled. The superposition's worst face rose 35.8° → 41.6°, because more sea gives higher combined slopes; still under the 43° ceiling.

From a boat it reads as a long ocean swell, and that's correct. A low eye reads slope, and a 179 m wave with 8.6 m of crest subtends little; the drama in reference photos is shoaling water. For violence at eye level, steepness is the lever, and the chop is the term with room.

The hull's worst gale attitude went 11.1° → 9.0° → 6.3° across the three seas; she follows 96% of the water's movement (91% on the short sea). Nothing retuned.

Trap: the inertia gate went red on a working filter. It cross-correlated 240 samples at 50 ms, a 12 s window against a 34.9 s swell, over which deck height is nearly monotonic, and a ramp correlated with its shifted self peaks at zero. Its window and "not inertia" bar now derive from `SEA_ROLL.w` (three whole waves, searched to a quarter of one) and it reads 1.04 s. Same family as the `__glLights` bench answering the wrong question.

Hydro launches went 13.5 → 8.5 → 5.0 a minute at an unchanged 0.03-tile peak; `launchVs` still untouched. The cause: `SEA_AMP` was a module constant, so the sea grew only in its two long trains while the 4–8 m chop stayed calm-sized. Chop scaling was done 2026-09-27 (`seaChopGain`, `RENDER_TUNE.glChopState`) with no re-inversion, because foam is tested against the chop at unit amplitude, so the gain moves the drawn surface and never the whitecap fraction. The chop is fully developed by ~12 kt and already at ka ≈ 0.12, so a gale buys only ~30% (ka 0.136); a calm drops to 0.3×. Picture-side readers take `SEA_NOW.amp`; the hull launch chop (`seaAmpsNow`) is separate and unchanged.

The crest now reaches 1.23 tiles against a camera floored at 0.05, so a chase seat or free camera near the water spends much of a gale submerged. The dunk shader, Snell's window and wet glass handle it. The pilothouse (eye 1.35 m) is the seat that reads as a boat in a storm.

## Decal texture cache

`gl/decals.js` had `MAX_TEX = 192`, sized when decals were a few dozen sign boards. `emitDecoFill` now files every flat coloured quad there, keyed on its CSS string, and the derived kit put trim, plinths, crown courses, window bands, pilaster ranks and recessed bays on most of the registry. A Halcyon Fields cab frame wants 426 distinct decal textures. The tell: `batches` and `textures` came back equal at every district over the cap, meaning `evict` had deleted everything from the previous frame, re-creating ~230 textures a frame with `texImage2D`. It grows with every trim pass.

At 1024 the steady-state mint rate goes 91 → 26 a frame at Halcyon and 69/46/3 → 0 at civic, residential and nightlife, for well under a megabyte (`solidTex` 8×8 = 256 bytes, `rampTex` 4×32 = 512 bytes, against 156 MB per GL scene). Four interleaved A/Bs saved 1.0 / 3.0 / 2.3 / 9.3 ms off a ~29 ms frame; the new path measured 27.6 / 27.4 / 25.7 / 25.4 against 28.6 / 30.4 / 28.0 / 34.7, the lower variance reflecting no texture churn. `billboards.js` is fine: `bbTex` is a flat 241 under its 256 cap everywhere.

## District cost bench

`__glWhere` / `__glWheres` ([tools/modelshop/districtcost.js](../../tools/modelshop/districtcost.js)) profile the baked world at a district landmark from a cab or aeroplane; other benches build synthetic cities. Findings: the Glasshouse isn't special. At a cab seat, dense districts are Halcyon 48, residential 50, civic 44, Marrow 40 ms against Glasshouse 27, nightlife 27, industrial 20, docks 11. Face count runs the other way (nightlife draws the most, 45k, and is nearly cheapest; Halcyon draws 34k and is dearest), while decal count tracks the clock closely, which is what pointed at the cache.

Traps:
- Sweep order decided the answer. Six runs of one config went 55.3 → 46.3 → 40.0 → 41.6 → 36.5 → 37.7 ms as the renderer compiles and shape, kit and atlas caches fill, so the first district is charged for it (the first table showed Halcyon 96 ms against docks 11 because Halcyon is first in `PLACES`). A per-place `warm` doesn't help; the process is cold. The sweep pre-passes the whole list and keeps the minimum over reps.
- A fresh canvas per call is a fresh WebGL2 context; the page caps at 16 and force-loses the oldest, sending one config 40.2 → 38.4 → 45.1 → 56.1 → 59.7.
- A hidden Browser pane can't be timed: 43 ms visible, 124 hidden.
- The clock isn't frozen here, unlike pixel benches. `perfBegin` uses `performance.now()`, so a stubbed clock makes every phase read 0.000 ms with counts correct.

Per-model arm timing: `setWindshieldProfiler(true, { arms: true })`, off by default (two `performance.now()` calls per building per frame). Dense and cheap districts run the same seventy-odd arms; cost comes from which buildings. The worst is `shell_tower` at 0.52 ms a draw (Halcyon's half-built glass tower, 7.9 in view, 4.1 ms a frame) against `authored` at 0.07. It's only meaningful on the GL path, where the mass is suppressed and an arm's time is adornment collection. Only about a third of `world:arms` is inside `drawTypeModel` (the rest is marks, LOD and per-item loop work), so treat the table as a starting point.

## Vertex-animated layers (actors, birds, cloth)

Three layers play motion baked into RGBA16F textures, read by `gl_VertexID`: `gl/fauna.js` (bird
wingbeats), `gl/actors.js` (pedestrian clips) and `gl/cloth.js` (windsocks, the pier flag, the
Pitch's shelters). Each arrives as a record in `FAUNA_SINK` (`inst`, `actor`, `cloth`), which
`context.js` splits by kind. Texture units: 7 fauna, 20–21 actors, 22–23 the actors' head bones and
face atlas, 24–25 cloth.

- **Actors have two bodies.** `actor3d.js` bakes a close-up body (1,832 vertices, no head:
  `gl/actors.js` draws `actor-head.js`'s on its `bones`) and a far one (`bk.far`, 357, with its own). Between `RENDER_TUNE.actorFarPx` and `actorMeshPx` a figure is a `lod: 1` record;
  under `actorFarPx` it's still the canvas billboard. `scripts/shapes/actors.mjs` holds the split.
- **A standing figure's spot is street life's.** With `RENDER_TUNE.actorLife` on, where somebody
  stands, which clip they play and which way they face come from `glass/street-life.js`, not
  `vergeOffset`, and a gait reads the drawn position. A gate that expects everybody idle at the kerb
  spot facing along the street must turn it off first, as part 3 of `actors.mjs` does.
- **Nobody on the pavement creeps.** A walk clip's phase is distance covered, so a slow walker plays it in
  slow motion and a stopped one freezes mid-step. `glass/street-gait.js` has people walk at a pace or stand,
  and times a leg by the ground it covers on screen. `scripts/shapes/street-gait.mjs` holds it.
- **Birds have no CPU face path.** `pushFauna` always sends an instance record on GL frames. A gate
  that measures bird geometry expands records with `faunaRecordFaces` (fauna3d.js), the transform
  the shader mirrors.
- **Cloth needs the real pass.** `installGLCloth` is set only by `gl/install.js`, so every headless
  hook sees the old decals unless it opts in, as `scripts/shapes/cloth.mjs` does. Wind strength and
  direction are state and are always applied; only the phase stops when `motion` is 0.

The next frame-time work is CPU record building, not more animation: see [glass-headroom.md](../proposals/glass-headroom.md).

## Truss web LOD

`webBays`, `RENDER_TUNE.webLod` (0 is every lattice at its authored bay count). The bracing is what a truss costs: `latticeTower` is 3 legs and a top belt against 36 braced segments, and the count was a literal at every range.

- The measure is apparent size in pixels, since quay cranes, tower cranes and radio masts differ by an order of magnitude in height; the question is whether bracing covers more than a pixel.
- A jib is measured along itself; it's nearly horizontal, so its height would shed every bay.
- It sheds only the web; chords, legs and top belt are outside the bay loop, so the silhouette is unchanged. That's why it isn't an `ADORN_TIER` rung (a tier covers a whole building's budget).

Measured: strokes 1563 → 1316 at Halcyon, 953 → 837 at Marrow, 592 → 503 at nightlife (12–16%); the picture moves 0.20% against a 0.126% control; frame time doesn't move (eight A/Bs from −5.6 to +6.6 ms, mean −0.4). ~1,500 strokes is one draw call, so strokes aren't the bottleneck; don't spend more time on the stroke layer. It ships as a real reduction with an off switch and no visible cost.

## Cliff massifs

`RENDER_TUNE.cliffRough`, `cliffWarp`, and `plateau` in `BIOME_GROUND`. Reported as unnatural basin cliffs; measured over all 2,214 cliff and plateau tiles, three separate problems.

- **Level and roughness were one weighted mean.** `cliffHeightAt` answers which tableland this is (low frequency, big swing) and how broken its rim is (high frequency, real amplitude). As one mean over four octaves they trade off: reweighting toward fine detail doubled the tile-to-tile step and cut the massif swing from 49% of the median to 39%. Split (`cliffRelief` stretches the level, `cliffRough` adds on top), both rise: 52% and 2.83× the step.
- Trap: roughness is spent into the headroom, never clamped against the rail. Added and clipped, it pinned 2.4% of cliff tiles to one height, making a flat rim again (the trap the relief curve was already written around).
- **The plan-outline warp limit was a bound, not a measurement.** It was held under half a tile because corners a tile apart can close by W, but they're sampled from one noise a third of a cycle apart, so they mostly move together. The tightest lattice quad keeps 0.686 of its area at 0.50 and 0.502 at 0.85, so the outline is nearly twice as ragged with the fold still far off. `cliffLatticeSmoke` now reports the margin, not just pass/fail.
- **The caprock was darker than the plain.** Its palette comment claims *"the caprock top takes the sun"* and *"both sit deliberately in the redrock family"*, but `plateau` had luminance 55 against redrock's 99, so a cliff tile's cap came out at 73 and every massif read as a dark stain. A mesa top is the same rock as the plain; the face is what's dark. The cap is now 96 against the plain's 99, faces stay at 61 and 79.

`cliffrelief.mjs` was run by nothing (an npm name in neither list and no chain, the `gl:neighbour` case). It's now in `pretest:regress` and `shapes:smoke`, plus `npm run gl:cliff`. It makes four claims: each knob against its own control (relief 1 is a power of 1, rough 0 removes the term), and roughness staying out of the level, which is why they were split. Mutation-tested 5 of 5. Trap: "1 is exactly what shipped" went out of date in the commit that made the split; relief 1 is still the identity but no longer the shipped massif.

### The face in relief

`RENDER_TUNE.cliffProfile` and `cliffFlute`; what it draws is in [systems-terrain.md](../systems-terrain.md#the-face-in-relief-2026-10-08). The traps:

- **The quad count is the cost, not the noise.** Every ground quad is uploaded every frame, cached or not. At full detail everywhere it was 2.1× the flat face's quads. Columns go by distance (`cliffCols`: 3 inside 7 tiles, 2 inside 16, then 1), a side facing away gets one column, mid-bed rows exist only on beds that recess, the apron gets the cuts alone, and past 22 tiles the face drops its mid-beds. That's 1.47× on a 675-tile stress set.
- **`frac` was a third of it.** It's a `Math.sin` per lattice corner. The flute field (`vnoise2dx`) runs on an integer hash and returns its own x-derivative, so the along-wall slope costs no extra lookups. Nothing else samples that field, so it owes nothing to `vnoise2`. Raw generation on the stress set went from 340 ms to 66 ms, under the flat face's 76.
- **The cache reaches in to 2.5 tiles on this path**, against 10 on the flat one, because the relief draws no canvas strokes at any range. Driving past a Scarletwastes massif: 25 ms median against 44 before. A cold frame (nothing cached) is slower, 80 against 53.
- **A row list per column breaks the shell.** A shared corner column is computed by both tiles, so the rows are fixed global lists clamped into each column's span, never chosen per segment. `cliffLatticeSmoke` checks a real tile pair vertex by vertex. A mutant that dips the beds per segment fails it on 48 vertices.
- **The rim line's width is solved at each end.** Solved once from one end and applied to both, neighbours disagreed on the strip's lower edge by a fraction of a pixel, which was the join test's first red.

### Cliffs up close

`RENDER_TUNE.cliffRock`, `cliffShape` and `cliffShadow` (2026-12-23). A region's massifs and the wildlands' cliffs are drawn by different layers and take their rock from one shader, `gl/cliff-rock.js`: beds of uneven thickness, joints, grain, stains, and grit with loose blocks on the scree. A ground quad says it's rock with `rock: 1`, or `rock: 2` for scree, which travels as a negative `aRoad`.

- **The rock is 3-D noise off the absolute world point.** A coordinate measured along the wall jumps wherever the wall turns, a thousand tiles from the origin. Joints are cells cut in the ground plane and carried straight up, so they run down a wall facing any way; the zero line of a noise looped like a worm.
- **Every octave fades before it's finer than a pixel** (`ckFade`), or a far cliff shimmers.
- **Even beds with a joint to every block are a brick wall**, and a stone in every scree cell is a cobbled one. Partings open and close along a bed, soft beds don't break, and only some cells hold a stone.
- **A stride is as long as the nearest cliff is far.** At a fixed ratio a ray that only clipped a rim stepped over it and drew the sky behind, so ribbons of rock hung above the wall. `cliffDistance` has to be a lower bound: `cliffrelief.mjs` walks 27,000 strides over the real relief and fails if one passes through a face.
- **A rim can stand between two strides that both cleared it.** The march halves toward the edge when the ray was under the higher end's ground, or the skyline is cut in stairs.
- **The march is one loop with a mode and one height read.** With the halving loop nested inside it, D3D took over a minute to link the floor. As built, a cold link of the floor takes about 1.4 to 1.6 times as long as it did (12 s against 7.6 at best, on a busy machine) and the ground layer 5 s against 3.3. Nearly all of the floor's is `cliffRock`. Loops the compiler can't unroll, and moving the call out to the top level, were both tried and saved nothing.

### Cliffs in ash land

`gl/ash-cover.js` lays ash on a cliff that stands in ash country, over `cliff-rock.js`'s rock: thick on caps, ledges and scree, dusted down the walls, and the rock under it is the volcano's dark one. Both layers that draw cliffs call it. Look at 756,991 (a region's massif) and 797,1066 (the wildlands).

- **How much comes from the ground round it.** A massif asks the map within 7 tiles (`massifAsh`), kept by corner, so two tiles agree where they meet. The wildlands' share is the third channel of the relief texture, off the pass `wildTexture` already makes. Basalt and lava count for 0.7.
- **It travels to the ground layer inside `aRoad`**: a cliff's -1 or -2 drops by up to `ROCK_ASH` (0.6), and under -1.75 is scree.
- **A massif's light is read back off its colour**, since the vertex colour has the light in it already. Change `ASH_FACE` or `ASH_FOOT` and change the lumas in `gl/ground.js` with them.
- **The far ground takes the wildlands' own colour in ash country** (`ashLand`). Everywhere else past the window it's still dirt and red rock.
- **No cinders on it.** Dark flecks of noise read as camouflage paint.
- **The Modelshop fills unplaced tiles with badlands**, so the wildlands' ash looks brown there. Pass `cells` with `wv: 1` and the biome `wildlandsAt` gives.
- **A noise texture has to be dropped when the context is lost** (`gl/core/valuenoise.js`): after a restore the old one reads 0, and ash land went black.

### Stacked tiers and the relief floor

The carved relief ([systems-wildlands-ground.md](../systems-wildlands-ground.md#the-relief)) reaches the windshield twice. The traps:

- **A tier lifts the whole massif; the shell isn't rebuilt.** `drawCliffMass` takes a `lift` (`(hi - 1) × CLIFF_TIER`) added to every corner, midpoint and centre height, and to the cache key. The upper tile's face still drops to the plain; the lower tile's cap hides the part below it by depth. GLASS 1's painter has no depth test and can show some of that. A raised base per side would be the lattice rework the face-in-relief notes warn about.
- **The far field's relief is a texture, and the near field's is the same cells.** `gl/floor.js` reads `uRelief` (RG16F, unit 8: height, wildness), bilinear on the relief's own 2-tile cells, and `reliefShade` reads `reliefShadePlanes` the same way, unwarped. Sample either differently (the warped `surfaceH`, or a different grid) and the window edge gets a ring. `RELIEF_SHADE` is in both files.
- **Off the baked rect the planes clamp**, and the edge cells are deep wildlands, so a scene placed at (100, 100) loses its old terraces. `__glFloor`'s scenes stand there; its `wilds` scene stands on the relief. `RENDER_TUNE.relief = 0` is the old floor exactly, which is how the ownshadow seats' 7 to 8% was shown to predate this.

## The ballpark (`gl/ballpark.js`)

Deadball's 3-D park, on by default (the `deadball.grandstand` flag set to `'0'` keeps the 2-D Gameday; see [systems-broadcast.md](../systems-broadcast.md#the-park-in-3-d-the-grandstand)). It has its own WebGL2 context and lights in real HDR values, so unlike the city it takes `hdr.resolve()` rather than `composite()` and grades its own frame in [gl/broadcast.js](../../client/game/js/panels/gl/broadcast.js). `ballpark-smoke.mjs` checks the park, the shots' matrices, the shadow maps' fit, the depth read-back and the lens without a GPU, and `cityscape-smoke.mjs` the city round it; the sandbox page with `?park=3d` is for looking.

- **The shadow samplers are always bound.** The lit shader declares four `sampler2DShadow`s. WebGL2 refuses a draw whose shadow sampler reads a texture with no compare mode, or shares a unit with an ordinary sampler, and every sampler starts on unit 0. So [gl/spotshadow.js](../../client/game/js/panels/gl/spotshadow.js) always makes its maps (a 1×1 set if the full ones won't allocate), they're bound every frame, and `uSpotN` says how many hold anything.
- **A shadow map stops short of its lamp.** A wide shot's shadow sphere (300 ft round centre field) reaches past the near towers, and a perspective map can't hold what's behind its own lamp. `spotReach` fits the sphere to 0.8 of the lamp's distance.
- **The depth comes from the multisampled target by a blit**, not a prepass: `blitFramebuffer` with `DEPTH_BUFFER_BIT` and `NEAREST` from `hdr.drawFbo` into a `DEPTH_COMPONENT24` texture, before `resolve()` unbinds it. The lens and the occlusion both read it.
- **The field needs a slope-scaled occlusion bias.** At a grazing angle one pixel of the half-size occlusion target spans feet of grass, and a sample just above the ground reads the texel beside it as in front, which greyed half the batting view in rows. `ssao.js` has `uSlopeBias` (0 for the city, so the city's term is unchanged): the bias grows with how far the depth changes across a pixel. The ballpark uses 3; at 1.5 rows of grey were left in the near field.
- **The CCD smear is for lamps, not chalk.** The broadcast preset streaks whatever the bloom's first octave holds, and lit chalk near the plate is past white. It subtracts 0.5 from the octave first, which keeps the towers and drops the lines.
- **The wall's distances lie along the wall.** Off centre the fence runs at a slant to the circle round the plate (its distance changes by about 90 ft a radian in the gaps), so a plate square to the bearing sank an end into the padding and 375 read as 75. The look-dev had the same fault.
- **The graphics are their own canvas.** [diamond/hud.js](../../client/game/js/panels/diamond/hud.js) paints over the park and repaints without it, so a card coming in never costs a 3-D frame. Its layout is pure (`layoutHud`) and the gate checks it at the wall TV's, the tablet's and the sandbox's sizes; if you add a mark, give `boxOf` in `ballpark-smoke.mjs` its box or the gate can't see it.
- **The zone follows the picture, not the title-safe area.** Behind the tube glass the graphics move in by a tenth, but the zone is drawn where the plate is, through `throughTube`, which undoes the bulge in `gl/broadcast.js` (`0.5 + d(1 + |d|²·0.05)`). Change one and change the other; the gate holds them together.
- **No word under 6 px.** The tablet's TV is about 330×160, and graphics scaled down from the wall TV's left words of 4 px. `layoutHud` sets nothing below `TEXT_FLOOR` and fits a long word down to its `min`, then cuts it short; the gate fails a cut for the script's longest names.
- **A card comes in on the page's clock.** The punch-ins run on `requestAnimationFrame` and the cards' holds on timers, so in SwiftShader, where a 3-D frame takes seconds, a card can come and go unseen. For a still, set the card in the view's state (`__view.state.matchup = …`, then `setShot`); setting the HUD's state directly is overwritten by the view's next repaint.
- **The city on TV is a set, not the map.** [client/shared/city-set.js](../../client/shared/city-set.js) decides where every building stands round the full-size park; don't place one by its map tile, and expect the buildings on the park's own block to be left out. Only bearings from home plate are meant to agree with the map. `cityscape-smoke.mjs` holds them.
- **Light added over the frame doesn't go through `airOf`.** `airOf` mixes a colour toward the haze, which over an additive pass would add the haze too. The lamps' pools take `hazeOf`, which only dims.
- **The Curtain is `curtain.js`'s own shader on the park's vertices.** `CURTAIN_FRAG` reads `vUV`, `vAlpha`, `vRed` and `uTime`, and is wrapped by `linearOut`, so the park calls `applyLinOut(gl, prog, 1)`: it draws into a linear float target. `uTime` stays fixed because the park draws only when the game changes, and a moving clock would jump the scan bands between pitches. Its strength rides in `vAlpha` (`NIGHT.curtain`), well under the flight sim's.
- **The outer wall's piers stand at the ends of a bay.** The look-dev's mask had them in the middle, where the openings are, so the arcade drew as dark brick and the club level's windows never showed. If the arcade goes dark, look at `pier` in `EXTERIOR_GLSL` first.
- **A new city material needs its branch in the lit shader.** `FACADE`, `STREET` and `EXTERIOR` are shaded from their coordinates in `LIT_FS` and take the narrower beam (`far`); `POOL` returns early as added light. The gates take the known materials from `MAT`, so a material with no branch passes them and draws its vertex colour as albedo, which for these materials is data, not a colour.
- **A skinned player's jersey and face come from the draw, not the body.** A body is built once and stands in any kit slot, so its jersey's uv is its cell's own 0..1 moved two to the right (`KIT_REL`), and the lit shader puts it in the slot's cell from `uKitCell`; the face's index is `uHeadSlot`. Draw anything else with `uKitCell` zero, or a tiling texture past u = 2 lands in a jersey.
- **The palette goes up before the shadows.** The towers' maps skin the players too, so `palette.upload()` is the first thing in a frame. The shadow pass's callback switches to the skinned depth program and must hand back the spot program it was given, because `spotshadow.js` sets that program's `uVP` for the next map.
- **A folded bone has no normal.** The fists and the bat fold to a point while the hands are free, and the open hands while they grip. Their triangles draw nothing, but the vertex shader still runs, so it guards the normalize; a CPU skin of a folded vertex gets a zero normal too.
- **A clip's planted foot has to be within its leg's reach.** [diamond/anim.js](../../client/game/js/panels/diamond/anim.js) keeps a held foot on its spot by sinking the pelvis (`fitPlants`), so a key asking for a longer stride than the legs give drops the body. The look-dev's stride, 5.25 ft between the ankles, took the pelvis down to 1.2 ft; the rig's legs give about 4.4 ft with the pelvis at 2.5, and the back foot leaves the rubber as the front one lands. `anim-smoke` sees it as the pelvis changing speed too quickly.
- **The ball leaves where the hand is fastest.** A Catmull-Rom key's speed comes from its neighbours, so a release key with the follow-through 0.3 s away has the hand nearly stopped at it. Put a key 50 ms after the release and give the release key tension -1; the gate wants the release within a frame of the hand's top speed.
- **An angle in a clip is mixed as a number.** A twist keyed from -80 to 180 spins the player 260 degrees the long way round, where -180 turns him the 100 meant. The bake refuses a turn of more than 180 between two keys; key a turn between if one is wanted.
- **A pitcher's arm shouldn't slam straight.** Keep the release and the key after it inside 95% of the arm's reach. Past that the IK softens, and an arm crossing the soft zone at 100 ft/s stops in half a millisecond, which `anim-smoke` reads as a velocity jump at the elbow.
- **The hands go down to a pitch they can't reach along the ground.** The bat layer carries the knob toward the pitch along the ground by up to its `reach` (1.25 ft), and the sim lets a hitter foul off a pitch in the low corner away (x and y to 0.92): there the ball met the bat 3 ft up it, past the barrel. Once the reach along the ground is used up, `aimBat` takes the hands down to it too (or up), by up to half as far again, and the body follows them up to 1.5 ft; at 1 ft the hands came 0.3 ft off the bat. A pitch the ground reach gets to is staged as it was.
- **A clip has to work done any player's way.** `vary` widens or narrows the stance, sinks or lifts the hitter and tilts his waiting bat; the gate plays every clip at the ends of those ranges, so a low swing keyed at the edge of a tall hitter's reach fails there and not in the game.
- **A clip that travels carries its frame.** A clip with a `root` is keyed in a frame that moves with him, and its planted feet are held where they landed in the frame it started in ([diamond/anim.js](../../client/game/js/panels/diamond/anim.js) `rootAt`). The world carries the body's frame on by it (`carried` in [diamond/world.js](../../client/game/js/panels/diamond/world.js)): `W.play` starts the next clip where the last one had got to, and a crossfade mixes the two in one frame (`rebase`). Read where a body is with `W.frame`, not `b.at`, which is where his clip started. A loop's laps run straight.
- **A clip moving at an end goes on at its speed there.** `moving` (`start`, `end` or `both`) gives its curves the end segment's own slope at that end instead of zero, so a run hands into a slide without the legs stopping. Past its end a clip holds its last pose and its frame stops, so hand a clip that ends moving on before its end (a crossfade finished by then), and start the next run cycle on the stride its last `step` event gives.
- **The run out of the box is keyed for each hand.** First base is 43 degrees to a right-hander's left out of his box and 134 degrees round to a left-hander's right, so one clip can't be the other's mirror. `bat_run_out_lefty` is keyed as the mirror of a left-hander's run and played mirrored, as he plays every clip. Pick it by `bats`.
- **A hitter's stance eases out as he leaves the box.** `vary` scales a batter's stance across the box he stood in and fades it over his first three feet out of it (`LEAVE_BOX`), so a wide hitter's planted foot stays put while the clip turns him toward first.
- **A catch box runs across the ball's line from the frame's origin.** `reach.x` is along his left as he faces where the ball comes from, measured from the clip's origin, not from the glove, so a box written round zero for a glove three feet out fails the gate's "glove at the ball". The 3b clips set theirs round where the glove is at the catch.
- **A sampled pose is planted only where a plant holds it.** The keys' `plant` flags are for stills. `sampleClip` sets them from the clip's plants and lays a held foot's toe flat, so a foot keyed on the ground with no plant slides along the curve to the next key; the bake warns about it, and anim-smoke fails on any warning.
- **A clip is lined up on the ball, not the other way round.** The director ([diamond/director.js](../../client/game/js/panels/diamond/director.js)) fits each pitch's path first and starts every clip so its event lands on the ball: the release, the catch, the swing's contact, the flinch. Change an event's time in a clip and the staging moves with it on the next bake. The reach and bat layers would pull a mitt or a barrel onto the ball even with a clip 40 ms off, so `diamond-smoke` checks each clip's time at its event (to a microsecond), not only where the mitt ends up; a mutation test found the position checks alone let a mistimed catch through.
- **The plan and the staging share one timeline.** `timeline` in the director works out every time for a choice of views, and both `planViews` (against the budget) and `stage` (on the world's clock) call it, with the same lead-in (`PACE.in`). Time a piece in one place only, or the plan's pacing and the played pacing drift apart; the gate holds the landing inside 0.45 of the hold.
- **Every jump is under a cut.** Between pitches everyone snaps to where the next pitch has them, the catcher's frame moves across to set up, and a windup's start replaces the walk back's end. Each of those happens at a `shot` the director emits, so if you add a snap, add it at a cut. A quick pitch cuts back in on the same camera, which is a jump cut, and that's meant.
- **A line comes before its payload.** The broadcast sends the `broadcast` line (with `hasGameday`) and then the `tv_overlay`, so `setCaption(held)` reaches the view before `apply`. The view holds the line until `onLand`; a held line that arrives while the last play is still in the air lands that play first, and a timer lands a play whose frames have stopped (a hidden tab), so a line is never lost or early. A play landed that way lands before the world gets there, so `D.planBetween` starts the dead time at `D.landAt`, not `W.t`, and counts a man the plan places at the cut in as placed though the world hasn't got to him yet. Planned from `W.t`, the first baseman's walk back went in ahead of his ready set and `B.play` threw; `diamond-smoke` lands one early to hold it.
- **The world waits for the picture.** While a new cast's bodies are still building (`R.pending()`), a frame doesn't step the world, so a slow machine starts the first pitch late rather than missing it.
- **A slot changes hands at a changeover.** The pitcher's slot in one half is a runner's in the next (cast.js). The director drops every world body that isn't this at-bat's battery, and `D.changeover` drops them all before the new side runs out, or a stale clip would pose a runner as last half's catcher.
- **A stopped clock draws only when asked.** `view.speed = 0` holds the world for the sandbox and stops the frames; step `view.world` by hand and call `view.redraw()`. In SwiftShader a running clock renders back to back and starves everything else.
- **The gates don't look at the picture.** `diamond-smoke` proves the staging runs and agrees with the sim, so a runner standing up off his bag, a batter left in the box ten seconds after the third out and a fielder stepping off past the man he'd tagged all passed it. Look at what you staged: [tools/sandbox/deadball-shots.mjs](../../tools/sandbox/deadball-shots.mjs) opens the sandbox headless with the clock stopped and screenshots a slot's plays at the director's own moments (`--play bases --kinds third` for third outs on the bases, `--at` for seconds of your own).
- **The ball is drawn at 1.4 times its size**, so a pitch reads on a 400-pixel screen. The flight and every check use its real radius (`BALL_R` in diamond/flight.js).
- **The fielders stand where the server judged the play.** The server grades every ball in play (routine, ranging, diving) by how far the fielder had to go from his spot, and the spots, the carry, the roll and a fielder's reach live in one place, [diamond/play.js](../../client/game/js/panels/diamond/play.js), which `synthPlay` imports. Move a fielder there, never in cast.js, or the server calls a dive on a ball the picture shows hit straight at him. The spots shade toward the hitter's pull side, so a hitter from the other side moves the seven of them; a body is kept by `bodyKey`, which ignores where he stands, so that costs no rebuild.
- **A ball in play is planned twice and staged once.** [diamond/plays.js](../../client/game/js/panels/diamond/plays.js) works out the whole play from the payload's `play`: the director calls it in `prepare` with the last pitch released at 0, for how long the play runs against the budget, and again in `stage` on the world's clock. It's the same plan moved, so time a piece of a play in plays.js only.
- **A mix between a man at rest and a run surges.** Mixed out of a still pose, a run that starts where he stands drags his pelvis ahead at nearly twice its speed half way through the mix, and a run mixed into a clip that starts at rest runs on past it and comes back. `runTo` starts a run's frame half a mix's travel behind him and ends one going into a clip at rest half a mix's travel short of it; a turn of more than 80 degrees takes its first strides at half the angle, the two legs crossing half way through their mix. `diamond-smoke` fails a pelvis faster than 52 ft/s outside a cut (a sprint is 36; the pops this caught were hundreds).
- **A turning run's second leg sets off past the corner.** The two legs cross half way through their 0.15 s mix (`BEND_MIX` in bodies.js), so the second leg starts 0.075 s of running past the corner, and `runTo` counts that stretch in the run's length. Counted from the corner, a sprint round a turn ended up to 2.8 ft short, and the mix into the next clip carried him the rest: the centre fielder's mix into his leap at the wall reached 51.8 ft/s.
- **A placed body is a still until something plays him.** `W.place` drops the clip he was in. A clip with a `root` left running carries a body on from his new spot by however far it had already taken him: the last at-bat's batter, pulled up past first, came out of his next box ten feet up the line.
- **A mix between frames at different heights carries the height.** The pitcher's frame stands on the rubber, 0.83 ft up, and the one he fields from stands on the grass. `rebase` takes the height between them (`rel.y`, from `relOf` in world.js), or he drops the difference in one frame as the mix starts.
- **The ball in a hand asks the world where the hand is.** Between a catch and a throw the ball is a function that poses its holder (`W.pose(slot, t, { look: false })`), and every head on the field follows the ball. Without `look: false` the holder's head asks where the ball is, which asks where his hand is, and the stack runs out.
- **A ground ball comes up into the glove.** Every fielding clip's catch box is off the grass (`field_gb` from 0.35 ft, the dives from 1.7), so plays.js lifts a ball on the ground off its last hop to the clip's glove height at the catch (`hopped`). A ball rolling into a box above it had the reach pull the glove down and sink the fielder through his hip.
- **A catch is placed where the arm really holds the hand.** A stretch or a scoop is keyed at full length, past where the solver starts to soften a limb (rig.js `IK_SOFT`), so the hand lands a little short of its key. A ball put at the key was out of the arm's reach, and `reach` pulled the first baseman's pelvis after it and closed his ankle past its limit. `catchPoint` and plays.js take the hand from the solved wrist (anim.js `handAt`), and `reach` is left alone: changing its limit broke the clips' own catches in anim-smoke.
- **A fielding clip can be taken up part way through.** A hard one at him, or one he has to charge, doesn't leave time for the clip's first steps, so plays.js starts it in the past and issues it later (`from`); `W.play` mixes from `from`, not from the clip's start, or a clip taken up half way snaps in.
- **A dive he can't get to goes in short.** With under a quarter of a second to move, `runTo` makes no run, and the mix into the clip carries him the rest of the way. A dive put 1.5 ft short of a ball going by 14 ft to the third baseman's right started 6.5 ft from him, and its 0.2 s mix moved him at 57 ft/s. So where there's no time for a run, `diveMiss` moves the glove back toward him half a foot at a time until the dive starts within a step of him (plays.js `takeUp`), and the ball goes by beyond it. Leave a dive he can run to where it is: moved short too, five of them left the man out of place for the cutoff throw he took next, and the mix into that catch reached 84 ft/s.
- **The server's dribbler isn't always one the catcher can reach.** `synthPlay` draws a dribbler's distance without asking whether he can get out to it, so plays.js slows the same roll until he can. A play's other balls keep the server's speed and spot.
- **The call at first follows the picture.** The batter runs to first at his own legs' pace (`toFirst`) but never gets there before the ball on an out at first, and a throw the server says he beat waits for him; a throw that has to wait for the man covering waits too. `diamond-smoke` holds the base umpire's call to the ball and the batter.
- **A picture that disagrees with the next payload is fixed on a cutaway.** The booth doesn't call every at-bat, so the Grandstand keeps the bags its picture left (`pictureAfter` in director.js: the payload's `basesAfter` once a ball in play, a walk, a hit batsman or a play on the bases has run its men round) and an at-bat that starts from others opens on the wide shot over the city (`PACE.cutaway`) while everyone takes their places. The cutaway counts against the budget and gives way to the play: shortened where the at-bat can't fit round it, and left out where even a third of a second won't fit.
- **A run cycle is bent round a bag a stretch at a time.** [diamond/bases.js](../../client/game/js/panels/diamond/bases.js) lays a man's way round the bags as a turn of radius 22 ft through each bag he passes (`basePath`), and `runAlong` carries the cycle along it in stretches, each a new frame crossing the last half way through a 0.15 s mix. A stretch is never shorter than a fifth of a second, or two mixes overlap and he skates. The three cycles plant their feet at the same share of a stride, so a man coming up to speed changes from the run to the sprint at the same point in his stride; change at a different point and his legs cross in the mix.
- **The batter goes first in the plan.** A man holding first on one of the sim's groundouts (it doesn't always force him) walks back to his bag only once the batter has run through it and stopped, and the batter on a fly ball trots on a routine one and pulls up short of a man standing on first: stopped where his run ended, run_stop still carries him ten feet. `diamond-smoke` fails two men on the bases closer than 2.5 ft.
- **The first man in goes furthest.** A man who scores pulls up past the plate and jogs off toward his own dugout (the visitors' is on the third-base side); the spots go out in the order the men crossed, so nobody who scored later runs through somebody standing there.
- **The play waits on the men running.** A throw to a bag a man's safe at arrives after him (bases.js `safeAt`, from his legs' pace, and a quarter of a second to spare), a man forced out gets there after the ball, and the play lands when every man is on his bag and every run is in. A forced man beaten by a lot pulls up short instead of sliding.
- **A tag is an event.** The clip schema's `tag` is the moment the glove, with the ball, is down on the runner's side of the bag; anim-smoke holds the glove as low as it goes then. A straddle tag is keyed facing the throw with the bag between the feet: `tag_sweep` puts the glove down ahead and to the left, for a runner coming from ahead (second, on a steal), and `tag_side` beside him on the left (third). Pick by the way the runner comes, not by the bag.
- **Every pitcher's clip is checked on the mound in the frame it's carried to.** A pickoff turns him and steps, so anim-smoke takes the mound's ground in the clip's carried frame (world.js `carried`), as the world does; the mirror, head and events checks name a delivery by id, since a pickoff sorts first among the pitcher's clips with a release.
- **A get-up starts where its slide left him.** `slide_up_head` is keyed from `slide_head`'s last pose and `slide_up_feet` from `slide_feet`'s, and anim-smoke fails a pair that drifts apart, so rekey a slide's end and its get-up together.
- **A get-up stands him short of the bag.** Neither get-up travels, so a man is up where his hips were, 2 ft short of the bag after a feet-first slide and 3.5 ft after a head-first one or a dive back. On a play on the bases a man safe then steps onto it (`standOn` with `on`), once the man who tagged him has jogged back to his spot (runs.js `backTo`); stepped on with the fielder still astride it, the two stood inside each other.
- **A third out on the bases leaves the going off to `offField`.** It takes everyone off from 0.6 s past the landing, from where each man's plan leaves him, so the plan sends nobody anywhere after the call: a clip planned after that cue would pull a man back mid-jog. It does part the two at the bag: the man who made the tag steps seven feet on past it, away from the man on the ground (bases.js `stepOff`; stepped toward the mound, he went by him), and is held there until that man's up and away (`offAfter` on his body, which `offField` keeps to). A double play that ends the inning does the same for the pivot man at second (plays.js). Without it, his pivot left him at the bag and the forced man got up from his slide beside it, and the two set off 1.2 ft apart. A man whose plan ends in a get-up goes once he's up, not 0.3 s into it.
- **A steal's clocks are the card's.** The director plays the delivery at the tempo (runs.js `tempoFor`, 0.75 to 1.5) that gets the ball to the mitt `plate` seconds after the stretch's first move, and the catcher's transfer is what's left of `pop` once the ball's out of his mitt. Rekey the stretch's release or a throw clip's events and the clocks follow; `diamond-smoke` holds them to 0.01 s. What gives is the runner: his jump is solved so his slide's touch lands just before the tag or just after it, and his lead (7 to 16 ft) takes up what no jump between 0.1 s before the first move and 0.35 s after it does.
- **The first baseman on a throw over is placed by his tag.** He stands where `tag_first`'s tag point comes down 0.45 ft past the bag's middle toward second, and the runner's lead is where the dive back's hand comes down on the same point (runs.js `diveOf`). Rekey either clip and the men move, not the bag.
- **A head looks at the ball only once there is one.** A play's look layers start 0.02 s after the release (the pitch's or the throw over's); a look issued before any ball is set has nothing to aim at and throws. A replay's world starts part way through the play and can open after the ball's gone (a throw into the stands, on a walk-off error), so `W.pose` skips a look with nothing to look at that moment.
- **A mix can't bend a wrist or sink a toe.** While two clips mix (0 < w < 1), `mixPose` ends in `guardMix` (anim.js): a hand bent past 96 degrees from the forearm is turned back toward it, and a free toe the mix took below the floor is lifted. A reach mixed into the passed ball's receive bent the wrist 110 to 128 degrees. anim-smoke scans every clip's joints at 500 Hz, since the catcher's throw to second bent a wrist past its limit between two 120 Hz samples.
- **A stance turns no more than 60 degrees in its mix.** `standOn` turns a man's lead at most 60 degrees from the way he comes in, and `backTo` a fielder's set the same; mixed further, a wide stance's legs cross (a hip at 56 degrees in, against 50).
- **A jog goes round the mound.** `roundMound` (bases.js) sends a jog that would cross the mound wide of it, 10.5 ft clear through a point 12 ft out, in `jogOff`, `jogToDugout` and the side taking the field (not the pitcher). Jogging over the slope bent the first baseman's ankle to 41 degrees.
- **A pitch that gets by is picked up where it stops.** The ball rolls to rest by the backstop (runs.js `rollTo`) and the catcher's `pick_up` catch is placed on it, no sooner than 0.2 s after it stops; every man moving up is on his bag by the landing, and the backstop camera takes it when a man scores.
- **The spectacle is a function of time, worked out twice.** [gl/spectacle.js](../../client/game/js/panels/gl/spectacle.js) steps nothing: each effect is one instanced draw whose vertex shader works out every particle's way from its template and the time since the effect went off, and [diamond/spectacle.js](../../client/game/js/panels/diamond/spectacle.js) `wayAt` works the same sum in JS for the gate. Change one and change the other; the gate holds the JS (shells above the stands, inside the wide shot), the sandbox the GLSL. A shell's lower half is squashed (`DOWN`): round, its sparks fell into the stands still burning. The templates are dealt 37 at a time round the sphere, so the forty sparks off the bat aren't all from its top half.
- **The spectacle is added light.** It's drawn after the Curtain with `ONE, ONE`, tested against the park's depth and not written to it, into the float target, so it blooms with the lamps. A streak or the tail never gets thinner than 1.6 pixels (`MIN_PX`, turned into feet each frame from the lens and the canvas's height), or a shell 600 ft out from the wide shot is under a pixel. Keep that floor in pixels: as a share of the distance it drew the sparks at the plate two feet wide through centre field's 3.7-degree lens on a replay, a white blob over the batter. A GLSL error in it throws in the renderer's build, and the Grandstand falls back to 2-D: look at it in the sandbox after any change.
- **The walker swings a limb by its part code.** [gl/streetlife.js](../../client/game/js/panels/gl/streetlife.js) swings a vertex about the hip or the shoulder by the quarter value of its part (`CROWD_PART` in [ballpark-mesh.js](../../client/game/js/panels/gl/ballpark-mesh.js): 0.25 a hand, 1.25 a sleeve, 2.25 a leg, 3.25 a shoe), and both shaders colour it by the nearest whole number (the hips, 1.75, are trousers). A new piece of the figure takes a quarter value inside the range of its colour, or the walker swings it with the wrong limb, or not at all; it used to tell an arm from the torso by how far out it stood, which broad shoulders broke.
- **The fans play a baked texture, and the shader reads its rows by name.** Every fan at the Coliseum and the rink is [gl/fan-vat.js](../../client/game/js/panels/gl/fan-vat.js)'s figure: every clip skinned on the CPU once, into an RGBA32F texture, a column a vertex (the last the head's pivot, for the turn toward the play) and a row a frame, the normal packed into w. [gl/crowd.js](../../client/game/js/panels/gl/crowd.js) `FAN_GLSL` takes the clips' rows from `FAN_CLIPS` as constants and colours by `FAN_PART`, so a new clip or part goes in both, appended (`fan-vat.mjs` fails a clip the shader names that isn't baked, or a part it can't colour). A clip that loops is played on the clock at each fan's own pace; the rise is played by how far up he is, so blending sat and stood is the bake's, not a straight line through the seat. What a fan doesn't wear (hair, a cap, a beard, glasses, the towel) is folded to one point under the stand in the shader, so it costs vertex work but no pixels. The face's parts are lifted 1.5 to 3 mm off the skin and drawn a share of the distance toward the eye on top, or they fight the skin far off. The roar and every fan's threshold are functions of the time and the seat, so a stopped clock draws the same stand.
- **Nobody walks up the mound.** A walk's frame stands at one height, its swinging foot clears the ground by a quarter of a foot, and its planted foot tipped up a slope with the shin over it bends the ankle past what it can do. So [diamond/between.js](../../client/game/js/panels/diamond/between.js) walks near the mound in stretches of 1.4 ft, each frame standing half way between the highest and lowest ground under it (higher, and the legs can't reach, the pelvis comes down and the swinging leg folds), a man on the slope steps off it straight down and goes round on the grass, and the pitcher rubs up the ball off the back of the mound, not on it. `diamond-smoke` holds the dead time's own clips to their joints outside a mix.
- **The dead time starts each man from what's queued for him.** A strikeout's walk off and an umpire's call start after the play has landed, which is when the view asks for the dead time, so the director keeps the last clip it has queued for each body (`D.queued`) and seeds from that. Seeded from what the world had him doing, the batter walked off before his walk off started and it pulled him back.
- **A rest turns a man no more than 55 degrees across its mix.** A man's way ends with a few feet toward the way he's to face (between.js `goTo`); where it can't (he comes at his spot from the far side), he faces as near it as 55 degrees from the way he came in allows. Mixed further, a narrow stance crosses its legs, as a lead turned more than 60 degrees does.
- **A mark goes up as its own rect.** The infield canvas is shared by every park on the page, so the first mark copies it into the park's own (gl/ballpark.js `markDirt`), and each mark after paints there and uploads only the rect [diamond/dirt.js](../../client/game/js/panels/diamond/dirt.js) `markRect` gives it. `paintMark` clips to that rect before it paints, so a mark that reaches past it is cut off rather than left off the GPU: grow a mark's shape and grow `markRect` with it (`ballpark-smoke` holds a stride, a dig and a scar inside theirs). Marks paint `source-atop`, so grass takes none and a slide over the chalk smudges it; `onDirt` is paintInfield's shapes as a test, and a scar off the dirt isn't sent. From the low cameras a mark is mostly foreshortened away, so a scar is a dark smear, not a pale one: pale read as nothing under the lights.
- **The park's night doesn't move.** [diamond/sky.js](../../client/game/js/panels/diamond/sky.js) `skyLook` returns the night the park was tuned at (`NIGHT`) exactly from 20:00 to 04:24, and before that adds the sky's own light over full night's, in the sky's own hue (`lift`). Scaling each of the night's channels by the sky's ratio instead turned a sunset haze green, because the night's colours aren't the sky's hue. `ballpark-smoke` holds the night to the last digit and the dusk to its cap; tune the night in `NIGHT` and the dusk in `DUSK`.
- **The sky's keyframes are shared, and their first and last rows stay the same.** [client/shared/sky-keys.js](../../client/shared/sky-keys.js) holds the table both the windshield and the park blend; the hours past the last row blend it with the first, so change one end and change the other (`ballpark-smoke` checks). The park reads the hour off the payload (`clock`, the minute it aired at), not the client's clock, so every TV draws the same dusk for the same line.
- **What falls is drawn in the air the camera looks through.** [gl/weather.js](../../client/game/js/panels/gl/weather.js) places every drop or flake from its seed in the slab between a fifth of the way to what the camera's looking at and a third past it, across the frame and from above its top to below its foot, so the same count fills a wide shot and centre field's 3.7-degree lens alike. Nothing is stepped: a drop's height is a function of the world's clock, so a cut has rain in the new shot's air and a stopped clock a still frame. Keep the near edge off the lens: drops a few feet in front of it are big and, added as light, washed the batting view milky.
- **Lightning flashes once a bolt.** A bolt restrikes several times inside half a second (client/shared/lightning.js `boltBright`), and the bolt itself is drawn flickering with them, but its flash on the sky and the park's ambient is one smooth pulse (gl/weather.js `flashAt`), so the frame never flashes three times in a second; with reduced motion there's no flash at all. Bolts come from `boltsBetween` (diamond/weather.js), hashed from the world's clock in windows; the hash is mixed again after FNV, or windows whose keys differ in their last digit struck at one bearing.
- **A model's lights are baked the way its shape is.** `bakeLights` in [scripts/shapes/bake.mjs](../../scripts/shapes/bake.mjs) runs each arm through `canvasResidue` with every sink open, at night, from all four sides and at five storey-stack heights, and writes [client/shared/building-lights.js](../../client/shared/building-lights.js); `npm run shapes:smoke` fails it stale. A light is followed from height to height by its look and its place among the lights that look the same, and solved as a straight line in the height. Three traps. Lights seen from two sides are matched within a tolerance, not by a rounded key: the shrine's searchlights sit at x = 0.11275 tiles, which float noise rounded both ways, and it got three. Anything that moves between two moments of the clock is left out, with the machines parked (`RENDER_TUNE.motion` 0) while the bake runs: the lighthouse's turning beam, frozen, came out a white blob 75 ft across. And the bake runs at the base tune and a pixel ratio of 1 (`canvasResidue`'s `base`), because a frame leaves its own tune and ratio behind and every light's radius is multiplied by the ratio: inside `shapes:smoke`, after its night street, every lamp came out a tenth smaller and the bake read as stale.
- **A searchlight and a plume are records, not frames.** `canvasResidue`'s `live` option records the parts that move as calls, the way a kept building does (`armLiveCall`), cuts what they pushed out of the sinks and hands back a sky beam's and a plume's arguments (`LIVE_RECORD`), which [gl/citylights.js](../../client/game/js/panels/gl/citylights.js) sweeps and lifts on the world's clock. A shape capture that starts inside a recording takes `ARM_LIVE` off like every other sink (`captureRawPass`), or its passes add their smoke and beams to the building's own, at the stub's standoff and every solve scale.
- **Lit air isn't a lamp.** A still beam's glow (flag 4 in the bake) is drawn at its own low strength (`CITY_GAIN.air`); at a lamp's it blew to white. A plume is laid over, not added, and lit by a share of the city's light once it's on; lit by the night sky alone it came to 0.04 and vanished against the streets.
- **The set is composed twice, for the street camera.** gl/ballpark.js builds the city from [diamond/streets.js](../../client/game/js/panels/diamond/streets.js) `venueSet`: once to find the crossing outside the main gate, then again with the street cameras' eyes, so the set keeps tall things 48 ft clear of them. Composed once without the eyes, a lamp post stood in the lens and filled a third of the frame. `cityscape-smoke` composes it the same way, so the set it checks is the one that ships.
- **The street camera stands on the pavement.** On the crossing's middle it stood in the traffic and a car filled the frame every few seconds, so it's on the corner of the tile's pavement nearest the gate (`streetEyes`), nothing parks within 46 ft of it and no car or walker's way passes within 14 ft.
- **A walker's way stays outside the wall.** A straight line from the plaza to a side gate can cut the corner of the park's outline, and a way along the street can run on past its end into the park; `streetLife` drops the one and stops the other where the street does, and spreads the walkers along the wall round a gate by bearing, not along the map's axes, which at a gate on the diagonal sent them in through the wall. `cityscape-smoke` samples every way.
- **Nothing on the streets is stepped or blended.** A car or a walker is a function of the world's clock along its straight way, wrapped, and fades in and out at its ends with a screen-door dither, so nothing needs sorting and a stopped clock draws a still street.
- **The gulls keep inside 340 ft of home plate.** The towers' lamp banks hang at 125 to 155 ft, a gull's height, so the circuits keep within 22° of centre field and no further than 340 ft out; `ballpark-smoke` holds them 30 ft from every lamp, 40 ft from every camera and over the park.
- **A gull's wings are two-sided by the eye.** The left wing is the right one mirrored, which flips its winding, so the shader turns the normal toward the eye instead of reading `gl_FrontFacing`. White beneath means lit by the ground's ambient and the floods off the field; lit by the zenith from below, the underside went blue at dusk.
- **The starlings are an evening thing.** The sky's `night` passes the same values at dawn, so `starlingsUp` takes the evening too, or a murmuration rose at six in the morning. They keep to a thin sheet that folds; spread through a ball, the same birds read as noise.
- **The governor sees the time between frames, not the GPU's.** Like Rinkside's, it's fed the interval between frames that run back to back, which a display caps: on a 60 Hz screen no frame is quicker than 16.7 ms, so the step-up threshold is 18 ms, not the rink's 15 (which a 60 Hz screen never meets), and a browser that holds itself to 30 frames a second steps the picture all the way down. The sandbox at `speed=0` never feeds it. A rung's dpr reaches the canvas through `size()` in the same frame.
- **The HDR target's sample count is part of its size.** [gl/hdr.js](../../client/game/js/panels/gl/hdr.js) `bind(w, h, cap)` rebuilds the target when the cap changes as it does for a new size; the windshield's `bind(w, h)` keeps 4. The ballpark passes 0 for a tier without multisampling.
- **A share of the fans is the first of them, dealt.** The stands are built row by row, so the first 30% of a kind's fans would be the front rows. gl/ballpark.js deals each kind into a seeded order before it's uploaded (diamond/quality.js `dealFans`) and draws the first `crowd` share; the flash seats come from the same dealt arrays and only the drawn fans flash.
- **The camera flashes ride with the city's lights.** Up to four at once go in as an extra point layer in [gl/citylights.js](../../client/game/js/panels/gl/citylights.js) (`extra`), so they cost no draw of their own and come with or without a city. One in a 0.85 s window at most, between a tenth and nine tenths of the way through it, keeps any second to two; at 0.4 s, three could land inside one.
- **The grounds crew never turn back.** Two pairs that each drag half the skirt meet at second base and have to turn back through each other, and a pair turning on the spot spins in a fifth of a second. So [diamond/crew.js](../../client/game/js/panels/diamond/crew.js) runs a parade: both pairs in by third, round the whole skirt side by side on two arcs ([diamond/cast.js](../../client/game/js/panels/diamond/cast.js) `CREW_ARCS`), out by first, each onto its arc and off it round a 5 ft turn from a lane in foul ground. Keep the inner arc clear of second base (72 ft from the rubber; the bag is 66.8 out) and both inside the dirt to their ends: `diamond-smoke` checks each mat's corners while it's on, and nobody within 2 ft of the crew. The base umpires stand 10 ft off the lanes for the break.
- **A drag copies the dirt back; it doesn't draw it over.** [diamond/dirt.js](../../client/game/js/panels/diamond/dirt.js) `smoothPoly` puts the painted canvas back inside a polygon with the `copy` composite. Drawn over (`source-over`), a texel at the dirt's soft edge gained alpha every pass, and the grass line would harden into a hard edge behind the mats. The view hands the renderer a third of a second of the drag at a time, both mats' polygons in one upload (`smoothDirt`), stepping along the arc (crew.js `sweptAlong`) so a hidden tab's long gap follows the curve rather than cutting across the infield grass.
- **A drag mat's ropes go to the men as they're posed.** gl/ballpark.js `setPose` keeps each slot's solved joints, and `setMats` runs each rope from the mat's pipe up over the man's right shoulder to his hands. Called before the poses for the frame are in, a rope goes straight to where crew.js `matAt` thinks his hands are.
- **A replay is the play staged again, so staging has to stay a pure function of the payload.** [diamond/replay.js](../../client/game/js/panels/diamond/replay.js) records nothing: it stages the payload again in a world of its own and plays that. Anything in the director, the plays or the bases that read the live world's state, the wall clock or `Math.random` would make the replay a different play from the one just shown; take every choice from the payload's hash, as the rest do. `diamond-smoke` checks every replay against the live staging to a micron. The live world carries on behind a replay, and the view holds the live director's cuts until it ends.
- **Reduced motion holds the cameras still; it doesn't take them away.** With it on, [diamond/plays.js](../../client/game/js/panels/diamond/plays.js) `stillShots` swaps each camera that would follow the ball for the same shot with a track that stays put, framed on where that flight ends, so `shotAt` and the renderer need nothing new. A shot that moves some other way than through its track needs its own still version there, or `diamond-smoke` 1f fails it as moving. The shells' spacing is a rule too: `BEAT` in [diamond/spectacle.js](../../client/game/js/panels/diamond/spectacle.js) keeps them more than a third of a second apart, so no second has four bursts; don't tighten it for a busier show.
- **Fireworks get their own camera.** From the high camera behind home the top of the frame over the outfield is about 140 ft up, and the home-run camera ends about 100 ft from where the shells burst, so the director cuts to the wide shot over the outfield (`sky`) as the first shell goes up and back to the high camera after the last (`fireworks` in director.js). The shells lean half the way toward where the ball went: centred on it, a ball down the line bunched them at the edge of the wide shot.
- **The high camera looks down behind the plate.** It stands 104 ft back and 74 ft up and is framed for the field, turning only to a ball far out or high. A foul pop the catcher took 20 to 50 ft back fell out of the foot of its frame as it came down, so `shotAt` turns it all the way to a ball 15 ft or more behind the plate. The still for reduced motion is the same shot, so it looks down too.
- **The home-run camera looks a beat ahead.** It rides beside the play's smoothed track (plays.js `trackOf`), which runs about a sixth of a second behind the ball, so it looks at the track 0.12 s on, or the ball rode at the edge of the frame. Its lens blurs little (`dof` 160): at 700 its subject, a ball, was all that was sharp.
- **A cut fires only as the world steps.** The director schedules every cut with `W.at`, so a gate that reads the cuts must step the world first; one that looked straight after `stage` found none.
- **A long play stretches the budget.** A triple with the batter's own legs is twelve seconds from contact, which with its last pitch is over a 13-second budget. The budget only rations the extras (pitches, reactions, rituals, the cutaway): the first pitch goes too for a play that needs it, and what's left of the last pitch and the play runs over (`D.floor`). The gate holds the landing to the larger of the two.
- **Nobody stands in the batter's lane past first.** The batter runs through first and pulls up on the line, 10 to 14 ft past the bag. A first baseman who takes the ball on the line past the bag and flips it to the pitcher stood there, and the batter pulled up 1.9 ft from him. plays.js `offTheLane` steps any fielder done within 3.5 ft of the line, from the bag to 22 ft past it, 6.5 ft off it into fair ground or foul. The man who took a throw at first isn't moved; he has his own step off.
- **A first baseman never throws to first.** A ball booted and picked up again is thrown on to first, and `throwOn` takes its receiver by number: thrown by the first baseman, it went to himself, his catch was planned before his own throw and `makeBody` threw. He flips it to the pitcher covering (`throwOn`'s `bag`).
- **The first baseman steps off after the last out at first.** Left on the bag he'd stand where a man who held first walks back to; plays.js moves him seven feet toward the mound once the out's made, and the man holding waits until he's off (`firstOff`).
- **The changeover runs the world.** A half payload used to leave the picture still. The Grandstand now steps the world for it (`live`), and `D.changeover` stages the side running out (bases.js `planTakeField`) and the warm-ups. There's no play, so it's landed from the start and its line goes up on a timer. The warm-up's release is sampled with the pitcher stood on the rubber for a moment, since he's still in the dugout when it's planned and `W.sample` poses a clip in the frame the body has; do it before his first clip starts, because `W.place` drops the clip he's in.
- **The jog off is planned at the third out, from the world.** `offField` in the director runs on the world's clock 0.6 s after the landing, so it starts each man from where he really is: a man the play planned goes on from his plan's last clip, anyone else from the clip the world has him in. The director keeps the frames going past that cue (`until` at least 1.5 s past the landing), or the world stops before it fires and nobody leaves.
- **The deepest spot is planned first.** Each dugout is a row of spots (bases.js `dugoutSpot`), handed out by when the men get there, the first in to the end furthest from the field. Then the men are planned deepest first, each held back 0.4 s at a time (10 s at most) until he keeps 3.5 ft clear of everyone planned before him and gets there after everyone deeper in his row. Planned in the order they set off, a man going deep ran through one already stood short of him. A wider clearance (4.5 ft) was tried and did worse.
- **Two men who start close part from where they are.** The batter is still in the box beside the catcher when a play on the bases ends the inning, 2.6 ft away. A plain 3.5 ft clearance can never pass from there, and a man the one gone first walks by while he stands can't wait it out either; both used to stand the full ten seconds. So a pair that starts nearer than 3.5 ft has to keep to within half a foot of where it starts (never under 2.1 ft), and where no wait clears, the man takes the wait that leaves him the most room.
- **The men going off are planned twice.** The deepest man is planned before anyone else and knows nothing of the men still to go: the first baseman's way to his dugout ran through the batter, pulled up 2.7 ft from him and still standing there. So once everyone's planned, each is planned again, deepest first, against everyone else's plan, for up to three rounds while that leaves more room, and the round that left the most is kept. The room is taken every 0.2 s and between two takes as the nearest the two come moving straight: two men crossing the diamond the opposite ways close at 25 ft/s, and a pass 0.44 ft apart fell between two takes.
- **A man the sim leaves on his bag can still be forced off it.** On a double play that ends the inning with the bases loaded, sim v2 gives the man on third `off` (his run can't count) and the man from second `to: 3`. Held on third, the man forced from second ran onto him, 0.95 ft apart. With a man coming to his bag, bases.js has him go on contact and ease up half way to the next.
- **`setVenue` keys on the venue object.** [venue.js](../../client/game/js/panels/venue.js) replaces the object when a new revision arrives, and only then is the city rebuilt; mutating the held object in place does nothing.

## The light grid and TAA (`glCluster`, `glTaa`)

The light grid is on since 2026-10-19 (off on phones); TAA was on from 2026-10-31 to 2026-11-03 for judging in motion, and is off again because the city read soft and low-res with it (it also needs `glHdr`, so it's always off on phones). The plan, what was measured and the traps are in
[glass-lights-and-taa.md](../proposals/glass-lights-and-taa.md); the short version:

- **The light grid** (gl/lightgrid.js) bins every light in the frame by where it can land, on the
  ground plane, so the wet road, the wall, people, solids and cloth read every light instead of the
  slots. Each footprint is the extent of the shader term it stands for, at that term's gain, so a
  term changed in ground.js or context.js has to change its footprint too. `gl:cluster` fails if any
  point a light reaches is in a cell that doesn't list it.
- **The glint, not the streak,** is what sums into a sheet over many lights; the grid path draws it
  smaller and fainter (`LIGHTGRID_TUNE.glintW`, `glintK`).
- **TAA** (gl/taa.js) jitters the city, the ground, the water and the people and resolves them into a
  reprojected history; sprites, lettering, wires and the cabin are drawn after it, unjittered. Never
  subtract the jitter from the pixel position before reprojecting: the history stands for the
  unjittered picture, and that made a still camera's image wander. Read TAA numbers off mode 3 of
  `TAA_TUNE.debug`, not off the canvas, which the composite grades.

## Viper scale and ground stance

The Viper (the armed `heli`) is authored at unit scale and level, then every vertex goes through `viperXf()` in `aircraft3d.js`, which doubles it (`VIPER_SCALE`). The nose-high three-point sit isn't baked into the mesh: like the fixed-wing taildraggers she carries a ground pitch (`VIPER_GROUND_PITCH`, read through `groundPitchFor`) that the renderers apply as an attitude, so the tail can lift first on take-off and settle last on landing. The gear is cut so all three wheel bottoms land on one floor at that pitch.

The rotor mast (0.1, 0, 0.34) and tail rotor (-1.04, 0.07, 0.12) are pre-transform stations. `drawRotorFX` runs its heli anchors through the same `viperXf` when the craft is armed, so the rotor discs scale with the airframe; don't hardcode post-transform anchors. `windshield.js` measures ground contact per class and armed state (`modelLowestH`, `modelGroundDrop`, `modelMidH`), because this mesh hangs much lower than the unarmed Dragonfly that shares its class.

## Truck part sort

A truck is small convex boxes bolted onto bigger ones (grille bars, stack shields, mirror arms, steps, lifter bands), and a per-face painter's sort can't order nested geometry: it flickers as the camera orbits. `sortTruckFaces` in `aircraft3d.js` fixes it in four ways.

1. It sorts parts, not faces. Faces carry a `part` id stamped per part by the mesh compiler (`partIds` in a truck file), so a box's faces move through the order together. Within a part, faces sort by mean depth, which is exact for a convex box.
2. The key is the nearest vertex, not the mean. A bolt-on protrudes from its host, so its nearest point is nearer while its mean is almost the same.
3. The key is measured on the ground plane (`hf`, nearest-vertex depth with the camera's elevation removed). A chase camera looks down, so a camera depth lets a tall part (the cab's top corner) beat a low one further forward (a headlamp). Nothing on a truck is in front of anything by being taller. Where parts are truly stacked the key ties and falls back to mesh order, which a truck file lists inside-out. A caller without `hf` gets `nf`, the old behaviour.
4. Hysteresis instead of quantising. Rounding depths into buckets only moves the instability to bucket edges and turns a smooth swap into a pop. Instead, two adjacent-swap passes against last frame's order keep the old order for pairs within EPS. Adjacent swaps, because a comparator that consults the previous order isn't transitive and `Array#sort` with one is undefined. Hysteresis never holds a pair whose depth ranges don't overlap (`disjoint`): a chassis rail's near end sits beside everything bolted along it, and holding a stale order there painted the rail over a battery box. A part with no far extent falls back to its mean depth, or every pair would read as disjoint and the hysteresis would switch off.

The sort lives beside the mesh, not in the windscreen, because the truck mesh has four renderers (windscreen contacts and own ship, the depot lot, the walkaround). When only the windscreen sorted by part, the depot still showed see-through trucks.

## Boat pilothouse

`buildBoat` in `aircraft3d.js` draws an enclosed pilothouse because no crew is rendered: an open cockpit reads as an empty boat driving itself. Every dimension and curve comes from `client/shared/boat-house.js`, which the interior (`interior-shell.js`) also reads, so the room you sit in is the inside of the same house. Destructure from `G` at the top of the block: a `const` read above its declaration throws (shapes:smoke once caught "Cannot access fw before initialization").

What keeps it from reading as a box: tumblehome (sides lean in as they rise), a lofted wrapped screen, a crowned and swept hardtop that overhangs, and struts with daylight between roof and walls.

- **Side window.** The aperture is a teardrop parameterised from its aft point (`u` 0 at the point, 1 at the screen). `half` is elliptical in `u`, so the aft end is rounded rather than a cusp. The sill is defined first as a near-flat beltline with a slight kick aft, and the head is the sill plus the opening's height, so the shape lives in the top edge.
- **Pane behind an aperture.** The glass is one coarse straight-edged pane set inboard (`INSET`), few segments so its sheen isn't a row of streaks. The house shell at full width is finely sampled (`NT`) with the teardrop cut out. The pane is inset rather than the wall standing proud, which would push the house past its hardtop. `NT` drops at the coarse tier, where the aperture is a slot.
- **Painted band.** A livery-coloured band follows the aperture, thin over the glass and swelling into a broad pillar at the aft point (`bandAt`). Beyond it the house is near-black; a full-height livery panel showed through the far glass as a diagonal.
- **Flat shading.** The renderer is flat-shaded per face, so curved surfaces are a few large planes. Lofted panels are triangles, because a bilinear quad has no single normal and the backface culler drops half of it. Each surface is one `strip` (one part id), or the sort reorders its own segments into sawteeth. Zero-height bands are skipped: a face with no area has no normal and flickers.
- **Side runs to the wrap.** The side glass runs forward under the pillar to the wrap's foot (`sideF1`), so the pillar's raked aft edge trims it; stopping at `rF` left a square step.
- **Screen.** Lofted across the beam, `u` 0 at the centreline to 1 at the side wall, pulled aft as `u^BEND`, so the middle stays flat and the outer third turns. `u` is a lateral fraction with y = 0 at u = 0; interpolating from the screen's half-width left only slivers at the flanks and no front window. The top edge lands further aft than the bottom (`screenRakeSide`, authored as a distance), so the corner keeps a rake instead of going vertical.
- **Pillar.** A broad swept blade of constant width (`pillarW`) on the wrap's outboard edge, foot to head following the screen's rake, in the hull's own livery (no tint) so it reads as a painted column round the greenhouse. It has an inboard return so it keeps thickness edge-on.
- **Cowl.** A fairing forward off the screen's foot that narrows and settles into the foredeck, riding the sheer (`atF(f).sz`) because the deck rises toward the bow. Without it the house reads as a screen propped on a plank. Its culling centre sits inside the fairing.
- **Back wall and door.** The door is a recess using `G.door`, the same opening the interior cuts. It runs down to the sole when the well opens straight onto the house.
- **Hardtop.** One surface with a swept leading edge (`frontAt`), and the lining is the same quad dropped by its thickness. Top and lining are one part each.

## Model depth pass

`depthPassBuild` and `depthPassCommit` in `aircraft3d.js` are the one depth-buffer pass every vehicle renderer shares (trucks, airframes, boats; the panels and the windscreen). It used to be written per renderer, and each time a fix landed in one view it did nothing in the others, so there's exactly one copy and the differences are options. It was once `truckDepthPass`, but an airframe's nacelles, pods, sponsons, gear and stores are the same nested-box problem the sort can't express.

- **Two halves.** The windscreen paints the contact shadow, lifter wash and thrust cones between filling the buffer and landing the model, so build and commit are separate. `modelDepthPass` does both for the panels, which have nothing to paint in between. World occlusion and lighting are hooks (`occlude`, `light`) because `occluderWindow` and `vehicleLightRig` belong to the world pass.
- **Face records.** Read through `ptsKey`/`zKey`: the panels carry `fc.P` with `{sx, sy, z}`, the windscreen `fc.pts` with `{sx, sy, f}`. Renaming either would be a wide diff for nothing.
- **Budget.** The pass costs about 30 ns per buffer pixel. A full-pane rig supersampled to a retina ratio would be about 25 ms, so `RASTER_BUDGET_PX` (200k) caps the buffer: the supersampling gives way under load, never the pass. The scale comes from the canvas transform (`canvasScale`). Below `RASTER_MIN_PX` a model keeps the sort.
- **Opaque only.** The depth test replaces pixels rather than compositing, so a half-faded face would punch a hole showing the scene. Translucent faces stay out of the buffer and are painted afterwards, depth-tested at their centre. The bounding box is still measured off every face.
- **Light hook gets the same array.** `shadeRaster` reads normals by the face index stored per pixel, so the light hook must get the identical array in the identical order. `w`/`n` ride along only if the caller's records carry them; `rasterFaces` won't light unless every face has them.
- **Count on success.** `_depthPassCount` increments only when `rasterFaces` returned a buffer, so it moves in lockstep with `rasterCount`; the smoke asserts that, so a renderer that grows its own copy of the pass fails.
- **World occlusion, then light.** The `occlude` hook rasterises the world's solids over the same box and scale (null unless something overlaps), and `maskRaster` clears pixels a building owns. Lighting runs after the mask so masked pixels aren't shaded.
- **Commit.** Returns false when the blit can't land (headless harness), which tells the caller to fall back to its sort. `skipBlit` keeps the visibility verdict without drawing, for when the body is already on the GL depth buffer. Each face gets `seen`: a buffered face must still own its centre, an unbuffered one must have nothing opaque in front, and either must also beat the world occlusion window, or it would paint its splatter, sheen or lamp onto the wall in front of it.

## Truck cab eye height and prop scale

The truck cab sends two interior-only overrides to paintWindshield: `eyeH: 0.12` and `fovMul: 1.22`. They're interior-only because the chase camera anchors its model against the shared constants, so changing them there would move the rig rather than the eye. The scale comes from the depot bay, the one building near this camera with a known real size: BAY.RIDGE is 2.2 storeys, 26 ft, so 1.0 world-z is about 61 ft. An eye of 0.17 was a 10-ft eye, a cherry picker; 0.12 is about 7.5 ft, where a conventional cab's eyes sit. The aircraft's 0.24 is lifted so the near ground falls off a bare windscreen, which a truck's dash already does. The stock focal length pulled the world toward the vanishing point and made everything read small and far.

The cab also sends `propMul: 1.75` for both views. Ground scatter (trees, lamps, bollards, pedestrians) is sized in raw pixels, not world-z (see the note over `propS` in windshield.js). At about 61 ft per world-z unit the actor drawer's stock constant gave a 3.4-ft person; 1.75 puts an adult at about 5 ft 10 and scales the street furniture with them. It goes to both seats because it moves only the scatter. Aircraft stay at 1: the constants are just as wrong there, but nothing in that view is close enough to the ground to show it.

## Derived kit budget

The 2-D painter only runs details inside `RENDER_TUNE.detailNear`; the GLASS 2 mesh isn't gated and is built for every tile in the window. `KIT_MAX` is the per-building ceiling in `derived-kit.js`, spent on the biggest surfaces first. The lean column is the CPU fallback, tuned against `framecost` (canvas calls); the rich column feeds GLASS 2.

The rich unit is mesh faces (a `windowBay` is 6 to 7 quads, a `ductRun` up to 32), held to the budget `gl:mesh` prints. The cost is the first, cold capture, not the frame: `tileMesh` memoises, but `bakeFaceAO` runs 9 directions times 2 reaches per vertex. Whole registry, lean to rich: 28,717 to 35,478 faces (+23.5%), capture 282 to 360 ms, AO bake 231 to 321 ms; models over 8 ms on a cold capture went 7 to 14, over 16 ms stayed at 2. The Meridian Lobby (57 ms) and Halcyon Towers (40 ms) were over before the rich kit.

Swept values: `FLOOR_MAX_RICH` 8 is the peak (10 and 12 give fewer faces, since `cols = winMax / floors`). `KIT_MAX_RICH` 30 gives 33,982 faces, 44 gives 35,478, 60 gives 35,534. `WIN_MAX_RICH` 40 isn't binding (`FLOOR_MAX_RICH × COL_MAX_RICH` is). `COL_PITCH_RICH` 0.13 to 0.085 adds 3,600 faces: `main.hw` clamps to 0.44, so at 0.13 a `COL_MAX` above 3 is unreachable. `KIT_MAX_RICH` went 52 to 56 to pay for roof parts (stair head, condenser rank); at 52, `gl:mesh` failed nine models with "the rich kit LOST sign". `WIN_SHARE_RICH` is a fixed 23 (what `round(52 * 0.45)` came to) so raising the ceiling never hands the window grid more.

## Uniforms are written every frame

A uniform keeps its last value, and one GL view is shared by the game, the Modelshop preview and the bench. So every strength and weather uniform in `draw` (materials, snow, wet, fog, the sun shadow, SSAO, the cel look) is written on every frame, including frames where the feature is off. A pass that wrote one only when it had something to say left the city wet after one shower, the skyline white after a blizzard, or the shadows of an hour ago on the city after sunset. Anything written inside the `opts.mat !== matSrc` cache guard runs on one frame only, so per-frame uniforms and texture binds must sit outside it (the skyline reflection once moved 0.00% of the frame because it was inside). `gl:snow` catches the snow case.

Texture units 4 to 7 (material page, env cube, surface page, ink) are bound on every draw, to their texture or to nothing, for the feedback-loop reason in "A pass that didn't draw".

## The interior as a viewmodel pass

The cab you sit in is inside the world camera's near plane: NEAR is 0.06 tiles and a truck cab is about 0.10 of a tile end to end at the driver's eye, so drawn with the world it clips away to nothing. The near plane can't come in for everybody: `nearFor` only ever brings it in, at a cost in depth precision, and 0.004 across a 400-tile city z-fights the skyline. So `drawInterior` gives the room its own clip range (`INTERIOR_NEAR` 0.004 to `INTERIOR_FAR` 1 tile) and clears depth first. Nothing in the world can be between you and your own dashboard, so the room never sorts against the world, only against itself, and gets better precision than the world pass. It's a second instance of the solids layer (one shader, one upload path), never a copy.

In a banked aircraft the room is drawn after the world has been blitted under the bank's canvas rotate, onto a cleared default framebuffer, so it isn't rotated with the world and covers the whole frame (at 30 degrees of bank, drawing it into the world left two corners of the flight deck missing).

## Ground layer polygon offset

Everything on the ground layer (`gl/ground.js`) is held off the floor shader by a lift in world z: SURF_EPS 0.0008, ROAD_EPS 0.002, BEAM_EPS 0.003, SHADOW_EPS 0.004. A depth buffer stores 1/distance, so those lifts are worth less as 1/f². On a 24-bit buffer at near 0.06 / far 400, in depth-buffer units: road 0.002 is 126 at 4 tiles, 20 at 10, 5 at 20, 1.3 at 40 and 0.3 at 80. Under about one unit the road and the shadows z-fight with the floor (the road blinks, shadows come and go). A cab never shows it, since its road is 5 to 30 tiles out; a zoomed-back external view does.

The layer uses a polygon offset, which biases in depth-buffer units and is worth the same at any distance. The eps ladder stays: it orders the ground surfaces against each other. Polygon offset is ignored for a shader that writes `gl_FragDepth`, which the floor does, so the floor keeps its exact depth and the layer is biased toward the eye off it.

Trap: use units only, factor 0. The factor multiplies the polygon's slope, and a ground plane seen nearly edge-on (a cab at kerb height, an apron to the horizon) has a huge slope, so a factor of -1 can carry the paving in front of the building standing on it.

The units value is a knob (`groundBias`, default -4). Four steps beats the 0.3 the ladder is worth at 80 tiles, but a truck cab once lost the whole ground layer to the floor (terrain green everywhere) while an external camera of the same city was fine. A cab is the hard case: the floor recovers depth from f = EH / p with an eye height of 0.24 tiles, so the road compresses into a few rows near the horizon.

Trap: the floor's `gl_FragDepth` is one value for all MSAA samples, while a road quad's depth is interpolated per sample. On a ground plane a sample up the pixel is farther away, so once the slope across 0.375 px passed `SURF_EPS`, those samples lost to the floor: past one screen row the carriageway took a partial green tint, with the paint and pavement at `ROAD_EPS` untouched. It's a hard horizontal edge that moves with eye height, and it looks like a tile boundary. The floor now writes the depth of the pixel's farthest sample, half a pixel up, and its colours still use the true row. No polygon offset short of a huge one covers this, so don't raise `groundBias` for it.

## Wall wash switched off

`LIGHT_TUNE.gain` is 0 after a sixth report that the wash reads as a light show rather than a sign lighting its own wall. The last tuned row passed every bench column (area, peak, energy, no white core), but `__glLights()` can't score whether an effect draws attention to itself. At the reported shopfront, with the clock frozen, the wash moved 37.8% of the building half of the frame (mean 34/255, worst 101) and made the lettering on Nuts to That unreadable.

Turn it off with `gain`, never `RENDER_TUNE.glLights` 0. That flag skips `pickLights`, whose list also feeds the wet road and the mirror, so it would remove every neon reflection on a rainy street. `gain` is read by the wall term alone; at 0 `wallLights` is null and the mass shader's light loop costs nothing. On the frozen frame the picked list was identical and the road band moved 0.00%. To restore it, set `gain` back (0.18 last shipped) together with `washK`, whose product with `gain` is the facade glow's 0.18.

`signR` was 0.15 at first, too short to see on the Modelshop street at any strength; 0.35 shows at strength 2 to 4. On a sign-heavy street 0.35 reached 20 m and turned whole buildings pink, so since 2026-12-29 it's 0.045, about two metres, at strength 14 (see the next section).

## Lamps and signs as highlights

`RENDER_TUNE.glShine` (1; 0 on phones, night only, and it needs `glCluster` 1) is three things that let neon and street lamps light a night street without bringing the wall wash back.

- **A highlight by material.** Every light in the grid shows as its own reflection in what's polished: bare metal and glass on a wall (gl/context.js), a car's paint and chrome, and the street kit's walkway panels (gl/solids.js). The lobe is `lampSpec` in `gl/core/glsl/lampspec.js`, shared by both. It's as wide as the surface is rough and scaled down as it widens, and brick, stone, render and board (gloss 16 and under) take none. Strength is `LIGHT_TUNE.shine`. In the comic look it's a flat shape, except on glass: a whole pane stepped at once was a flat cyan card.
- **Neon tubes are lights.** A tube is a stroke, and only sprites were in the light list, so a shopfront edged in tube lit nobody under it. `gl/tube-light.js` gathers the glowing, coloured strokes within six tiles into a point of light per quarter tile and hue (about 10 to 40 on a shopping street, 96 at most). They're added to the wall's grid only and carry `lamp` alone, so the road, the rain and the fog read exactly what they were tuned on. The close-up people take them too, ranked by what each puts on the nearest person, since they've 13 lamps between them.
- **A sign on its own wall**, `LIGHT_TUNE.sign` and `signR`, about two metres round it.

Traps:

- A tube behind you isn't in the stroke list, because its building isn't drawn, so somebody you're facing went dark as you turned from the sign. `tubeCands` remembers the tubes within `TUBE_LIGHT.keep` by their place in the world until you look where one was and it's gone, or walk off.
- The sign term's cap is applied to the colour whole. A channel at a time, a strong green sign turned its wall grey.
- That cap sits a little over the wall's daylight colour (0.12), or a sign on black paint, which is most of them, lit nothing.
- A car's own lamps sit on its skin, so a light within half a metre of the paint adds no highlight.

It costs 0.4 to 0.7 ms of GPU time a frame at 1080p on an RTX 2070 Super, measured on two shopping streets on GLASS Lite with the switch flipped every frame (passes it doesn't touch read 0). Most of that is walls, and it was more until matte walls were left out. Time it with nothing else on the GPU: a training job alongside made it read 27 ms.

`scripts/shapes/lampspec.mjs` checks all of it but the look. Tune `LIGHT_TUNE` (gl/world.js), `LAMP_SPEC` and `TUBE_LIGHT` live on the Modelshop street.

## Light slot fades

A night city has far more lights near the camera than there are slots, so the chosen set churns as you move. Without a ramp a light's whole wall wash appears or vanishes between two frames: flying a lit street measured a 1,654-pixel step in one frame, read as a strobe. Each slot carries a weight that ramps, and an outgoing light keeps its slot while it fades; the final sort is on `score * weight`, so a fading light gives its slot up by itself. The ramp is in seconds (`LIGHT_TUNE.rise`/`fall`; both 0 restores the instant swap), and `dt` is clamped because a backgrounded tab returns a huge delta that would snap every light on return. Rank on distance from the eye, never view depth: with depth in the score a turn alone reordered the list and slots churned 35/s (`npm run gl:fade` holds it).

## No emission channel

GLASS 2 has no per-vertex emission channel, and that's a measured result. One was built, wired end to end and gated: it derived emission for free by comparing `tileMesh`'s noon and midnight captures (a face brighter after dark is emitting), found 596 faces on 136 of 173 models, and moved 0.0% of wall pixels at every seat and strength (worst difference 1/255). Every one of those faces was flat, and a flat face takes `solid = 0`, which already skips the texture, key shading, wall ramp and material block. GLASS says a surface is lit from within by drawing it as an unshaded adornment.

What's actually missing isn't reachable per vertex: the lit windows still shaded like brickwork are in a facade's atlas texture, where the window grid and the wall share one textured mass face. Fixing that needs a per-texel emissive mask (a second atlas page), a float target to go brighter than white, and a bloom kernel to spread it.

## Volumetric fog (`RENDER_TUNE.glVolFog`, on)

gl/fog-vol.js marches every pixel's ray to the first thing it hits, in 20 steps, adding the light the air scatters toward you: the horizon's colour this frame (brighter toward the sun by day), and the 16 strongest of the frame's lights by their night-weighted `lamp` colour. The fog lies in banks that thin with height, stay put in the world and drift on the breeze.

- **Thickness is `fogDensity`**: the street haze (`fogGround`) squared over a clear sky's, plus the rain falling now. Fog is about 0.21 a tile, ash 0.1, a storm 0.08, rain 0.05. A clear day is under `FOG_LEAST` and the pass doesn't run; a clear night keeps a little for the lamps' glow.
- **The colour is never fixed.** Until 2026-12-15 it was 0.05 grey with a density floor of 0.08, so every weather put the same dim mask over the city from seven tiles out.
- **It stops at the frame's own depth** (`hdr.depthCopy`), so people and cars near you stay clear of the fog behind them, and a room you're in stays clear. Without the float target it falls back to the SSAO prepass's depth, the buildings alone. It needs `glSsao` on either way, for the matrix.
- **A plant's card is in that depth while there's fog or dust.** A card writes none otherwise, so until 2026-12-30 the fog over the ground behind a cactus was drawn across the front of it. `gl/world.js` sets `depth` on the scatter when either pass runs.
- **It's laid over as premultiplied colour**, alpha included, so it covers the sky behind the GL buffer by as much as it's thick.

To judge it in the Modelshop: `__street({ x: 917, y: 909, heading: 90, seat: 'free', weather: 'fog' })`, painted a dozen times so the shaders finish compiling.

## Dust on the wind (`RENDER_TUNE.dust`, `dustHalf`)

Built 2026-12-29. On by default, off on the phone tier (it needs the frame's depth). [gl/dust.js](../../client/game/js/panels/gl/dust.js) draws what a wind does to bare dry ground: sand running along it in long thin streaks that bend and split, veils of finer dust lifting where a gust crosses, and a haze that thickens with the wind. It's one pass over the frame, half size, worked out along each pixel's ray to the first thing it hits, so a post or a person stands in front of the dust behind them.

It replaced the dust sheets in gl/drift.js, which were cards facing the camera, up to 84 m wide and 14 m tall, and crossed the Reach at about 500 m/s in a six-knot breeze.

- **The wind is `windFromView`**, the one the flags and windsocks read. Nothing moves under about 9 kt and the pass doesn't run. The haze and the veils' height grow with it, and all of it is up at 32 kt.
- ⚠ **Never the clock times the wind.** The clock runs to 86,400 seconds, so a gust that rises a twentieth in a second moves a thing placed that way by an hour's travel. `windRun` in `client/shared/wind-gust.js` is the gust summed over time: take the difference of two and times it by the mean speed. The tumbleweeds had the same fault and roll on an added-up distance now (`weedRun`), along the wind's mean direction (`way`), or every gust's veer swings them sideways.
- ⚠ **Two patterns take turns** (`dustPatterns`), each fading in as the other goes, and each keeps one direction and one pin on the ground for its nine seconds. Turned with the wind as it veers, a single pattern swings past sideways at the far end.
- **What gives dust** is `dustGround`: bare dry country half as much as the windiest halo (`driftAt`), dirt nearly that, tarmac out in the country what blows over it from beside. A building, water, grass and a city's slabs give none, so none blows through a room. Rain, snow or fog stops it, and so does wet ground.
- **Its colour is the ground's own**, made paler, lit by the hour's sky and sun and brighter toward the sun.
- ⚠ **`dustNoise` holds the amounts themselves.** Don't shape a channel after reading it: its mips average it, and a streak too far off to see still has to add its share.
- **Cards lay their shape in the depth while dust is up** (world.js, before `drawBillboards`). A cactus writes no depth otherwise, and the sand drew across the front of it.
- **It costs** about 0.35 ms on the GPU at 1920×1080 when it blows, against 0.05 ms for the sheets, and nothing in a calm.
- **Tune it** with `DUST_TUNE`. `sandH`, `hazeH`, `steps`, `reach` and `top` are compiled in, so they need a reload.

gl/drift.js keeps the tumbleweeds, the dust devils (one or two in all the country you can see on a hot afternoon, never within 180 m) and a thin plume off the lee edge of a roof (`dustEdges`, off the ledges the birds stand on). On foot, the devils that mark thermals keep 160 m off too; from the air they draw as before.

**The dust strip.** Buzzard Field's markings were orange drums and standing boards, painted on the 2-D canvas over the finished frame, so they showed in front of whoever stood in the way. They're limed boards lying in the ground pass now (`stripBoards`), and a strip tile that is also a street takes none: Buzzard Field's north tile is the Reach's Main Street.

Gate: [scripts/shapes/dust.mjs](../../scripts/shapes/dust.mjs). To look at it, take `__street({ x: 907, y: 1041, heading: 200, seat: 'free', eyeH: 0.1035, capture: true })`, set `view.wxField.wind` to `{ dir: 220, kph: 45 }` and paint it with the clock stepped. Judge it moving: a still doesn't show the fault it had.

## The highway's signs

Built 2026-12-30. A destination board and a kilometre post were painted on the 2-D canvas, over the finished picture, so they showed in front of people, trucks and clouds. A board past a tile and a half was a flat card with one depth. On GL both are solid pieces now: [glass/road-signs.js](../../client/game/js/panels/glass/road-signs.js) builds the legs, box, bezel, solar panel, lamps and plates, and `drawSignGL` in windshield.js keeps them on the GPU as a mark (`markKept`). They cast shadows, and the depth buffer decides what hides what.

- **The lettering is one picture laid on the board**, painted by `drawRoadSign` or `drawKmPost` through a flat camera square to it, so there's still one painter. It's kept until the words, the side or the night change.
- **The picture comes in six sizes**, 32 to 1,024 pixels wide, and the one drawn is the next up from the sign's width on screen. The decal pages have no mips, so one big picture shimmers from the road.
- **The bake sets the tier and the power itself.** Both are left over from the last building drawn, and a picture painted under a cheap tier would be kept with no lettering.
- **The painters' canvas path is only for a frame with no solid layer** (`marksGPU` 0, or no GL).

It costs nothing extra: 16.1 ms a frame against 17.2 with a board and a post 60 m off at 1080p, because the old card was painted and uploaded again every frame. The gate is `scripts/shapes/road-signs.mjs`, and `signhand.mjs` checks the lettering's face.

## The South Gate, the inspection plaza and the no-fly block

Built 2026-12-30, the same way as [the highway's signs](#the-highways-signs) and for the same reason. Within a tile or two of you each was painted on the 2-D canvas over the finished picture, so it stood in front of people and trucks, and the gate's rail and gallery showed through the roof of the lock's tube. All three are solid pieces on GL now.

- **The pieces are pure modules:** [glass/south-gate.js](../../client/game/js/panels/glass/south-gate.js) and [glass/weigh-station.js](../../client/game/js/panels/glass/weigh-station.js), built from the boxes and drums in [glass/mark-solids.js](../../client/game/js/panels/glass/mark-solids.js), which the signs use too. `drawSouthGateGL`, `drawPlazaGL` and `drawNoFlyGL` in windshield.js keep the solid part (`markKept`'s static pass) and draw the rest each frame.
- **Whatever moves is light, never a face.** The gate's fields and lit panels, the scanner's band and the plates' edge strips go to `CURTAIN_SINK`, where the depth buffer hides them. A segment there can start off the ground (`z0`), for the field in the gate's arch.
- **A light laid on a picture has to be a picture too.** The decals draw after the curtain's lights, so the gantry's arrows are decals pushed after its board. As lights they were painted over.
- **`markLights` sets the tier and the power** for a mark's lamps. Both are left over from the last building drawn, so a lamp could go out as you turned your head.
- **Its steel is paler than steel in the open**, because the gate stands in the shade of the tube's roof.
- **The gantry's board says it on both sides**, with the arrows toward the ramp on each. From behind the old one was mirrored.
- **The scanner's light clears as you reach the arch**, or it washes the whole screen as you drive through.
- `drawSouthGate`, `drawPlazaPart` and `drawSearchlights` are the canvas's own drawing, for a frame with no solid layer. A change of shape goes in the modules first.

Only the gate is in the game today: `HIGHWAY_PLAZAS` in plugins/trucking/plaza.js is off, and no zone sets `airspace_restricted`. It costs nothing extra at 1080p: 21.9 to 25.8 ms a frame 16 m from the gate against 24 to 30.8, and 19.2 against 20.5 beside the plaza. The gate is `scripts/shapes/mark-solids.mjs`.

## The street kit up close

`RENDER_TUNE.kitTex` (1 on, 0 the flat colours, off on phones) gives the kit's lane and walkways the walls' detail layers. The lane is broken stone in tar, with the bands the tyres have polished, oil between them and dust in the gutters. A panel is brushed steel on the good streets and pitted, rusted plate on the worn ones; a patch and the bare slab under a missing panel are cast concrete; and dirt sits in the joints.

- **The kit says what a face is** in its local point (`SURF` in glass/street-kit.js): the kind in z, and in x and y where the corner is on its own piece. The solids shader (`streetSurface` in gl/core/glsl/street.js) does the rest. A face without one keeps its flat colour, and the park's grain, which reads the same field, skips anything with z over 900.
- **The local points are shared tables**, never a list a face, since a near tile has a few hundred faces. The vertex always had room for them, so they cost no memory on the GPU.
- **The lane's colour is mixed, not multiplied.** At 5% grey a multiplier shows nothing. The mean rises a little and it's still near-black.
- **The array is the walls' own**, on `DETAIL_UNIT`, bound for each of the world's solids draws. The unit is set whether it's on or off, or two samplers of different types share unit 0 and the draw fails.
- **Cost:** 0.15 to 0.2 ms of GPU at 1080p with the street filling the frame (the solids pass, 24 interleaved runs, 2026-12-25). Switching it is one uniform, so nothing is rebuilt.
- `street-kit` checks that each surface says what it is and that its metres match where its corners are; `detail-smoke` checks the layers and that the shader has one call site.

## Where the slum's paving gives out (`RENDER_TUNE.slumGround`)

Built 2026-12-26. On by default, and 0 is the old look: a flat brown sheet on a dirt street and a ruled edge on every slab. Three layers meet in Old Coldwater, the floor's mud, the floor's paving and the street kit's solids, and each used to stop dead at a tile's edge.

- **A dirt street is the floor's own mud.** The kit's level 4 (`kitDirt`) lays no sheet of its own when the floor can do it (`soilOn`), so ruts, puddles and paths run through it from the ground either side, and loose stones lie on it (`groundKitMask`'s `earth`).
- **Paving beside the mud is broken up.** `slumBreak` in windshield.js gives a paved tile 0 to 1 from the earth round it, only where the streets are the bottom two levels, so a works yard uptown keeps the edge somebody poured. It travels in the alpha of the tile's blend texel (1 to 127, under the 128 that means natural ground).
- **The slabs** are drawn in gl/floor.js, under the heading "The slabs give out". The slab is cut into plates about 1.5 m across, and each is kept or gone as a whole, by its own middle, so an edge steps round slabs instead of fading. Where one has gone, its tap is turned into earth and blended as earth.
- **The kit's lanes and walkways fray** (`kitFray` in glass/street-kit.js) where they run out into mud: the last panels sink, tilt and break, and mud is carried back up the lane on the wheel tracks. That mud is the shader's (`SURF.MUD`, gl/core/glsl/street.js), never the kit's colours, which stay grey. Whoever walks there comes down with the paving (`settled` in glass/street-kit-walk.js), on the drawn height alone.
- **Cost:** the floor's program grew by 3,700 characters, and a cold compile didn't change over the noise (18.4 and 17.0 s with it, 16.0 and 17.6 s without, 2026-12-26).

Gates: `street-kit`, `groundblend`, `groundkit` and `footfall`. None sees the picture: look at 919,915 and 921,915 facing east with `__street`.

## The slum's clutter (`RENDER_TUNE.slumStuff`)

Built 2026-12-26. On by default, off on the phone tier, and 0 is the plain boxes and cones. Everything that lies about on Old Coldwater's dirt streets, in its camps and down its alleys is built from its parts at real size: slatted crates, pallets, dented drums, tyres, bedding, trolleys, blocks, bundles, jerrycans, scrap and weeds.

- **The pieces** are `slumStuff(put)` in [glass/slum-kit.js](../../client/game/js/panels/glass/slum-kit.js), one builder a piece, in metres. It imports no renderer and has no clock and no `Math.random`. `lite` is the version for further off, past 6 tiles (107 m), and it's each piece's outline in a few faces: a crate is 5 there and 115 near to, and is five pixels wide. Nothing in it carries words or a light.
- **Three callers**: the street kit's dirt tiles, `drawTentCamp` and `alleyGeom` (its `slum`, for streets at the bottom two levels). A camp keeps one copy of its faces and moves it when the map window does.
- **The shader does the surface.** A face says what it's made of in its local point (`STUFF`: 4000 and up, past the street kit's codes), with x and y in metres on its own piece and the grain along y. `stuffSurface` in gl/core/glsl/stuff.js lays the grain, rust, creases, tread, and the mud at the foot. An alley's bins and boxes carry the codes too.
- **Trap: a rusty street has hundreds of weeds**, a clump to every hole in its paving, so its clump is `tuft`: three faces, each a fan of four blades. As three of the slum's own weeds a hole was about 150 faces, and Marrow on foot sent 73% more of them (`perf/footwork`, 2026-12-27). Keep `weeds` for the dirt. A fan's corners go round from its root, since the solids layer cuts a face into triangles from its first corner.
- **Trap: a camp's old flat pieces were pulled nearly a metre toward the eye**, which was fine with nothing solid to be behind. With solids it drew a tent's doorway over its own awning, so the pull is small there (`LIFT`).
- **Trap: the fire is still drawn live** (`drawOilDrum`). Its coals and the light through the holes in the drum are placed from the kit's own numbers, so move the holes in one and move them in the other.
- **Trap: a piece that stands further out needs a point in `campReach`**, or a camp by the Curtain puts it in the field. `campwall` checks.
- **Cost:** in the middle of a camp the frame's CPU fell from about 100 ms to 40 on a busy machine, since the old pieces were painted again every frame; on a dirt street it didn't change (10 ms either way). The GPU wasn't timed.

Gates: `street-kit` (every piece on its own, and that the clutter says what it's made of), `campcache`, `campwall`.

## Building shadows on the street kit

The kit's lane and walkways are drawn by the solids layer, in the marks' branch, which read no shadow map, and the ground's own building shadows (hulls then, [a sheet now](#building-shadows-on-the-ground-render_tuneglgroundsun)) are drawn under the kit and hidden by it, so until 2026-11-30 a Coldwater street had no building shadow on it at all. Now the marks read the city's sun map (`kitSunVis` in gl/solids.js, `kitSun` and `kitSunN` from context.js drawSolids: worldSun and the near cascade), eight taps over a texel and a half, and every sun term in the branch (light, highlight, puddle glint) goes through it. Open: in the Modelshop's street the edge still shows the far map's 0.9 m texels, so the near cascade isn't taking over there; check in the game before tuning the filter.

## Rain on the sea

While it rains (`glRain`, the rate falling now), drops pock the sea near the eye: the puddles' rings (gl/ground.js), added to the sea's slope before `N` is built in gl/water.js, so the reflection, the highlight and the glitter all show them. Gone past about 1.6 tiles, where a ring is under a pixel and the chop already reads as rough. The rate rides on the floor's state (`rain` in world.js drawWater). Checked with `__glSeaShot` and both clocks pinned: rain on against off changes the sea's band and nothing else.

## The GPU process is shared

Chrome has one GPU process for every page, worker and 2-D canvas, so a slow job in one stops them all (glass-120.md, "The browser stands still while a shader compiles" and "The browser's 2-D canvases"). The traps:

- Never ask a program's link status, attributes or uniforms until it's finished compiling: `layerProgramAsync` or `warmScenes` (gl/core/program.js).
- A costly GLSL function gets one call site, in a loop. `scripts/gl/shader-inline.mjs` holds the ones that were fixed.
- Whole-number attributes go in as `uvec4` with `vertexAttribIPointer`, or Direct3D compiles the program again at the first draw.
- A canvas `filter` applies to each fill. Draw the shape sharp, then blur it with one `drawImage`.
- A small canvas painted a few pixels at a time, and only ever uploaded, takes `willReadFrequently: true`. A large one doesn't.
- A program is only shared between contexts once its first compile has finished, so a big one is compiled in one place and waited for (`holdCompile`). The cache key includes whether `WEBGL_multi_draw` is on, so every context turns it on before its first program (`cacheKey`).
- Never blit a depth buffer to another size. On Windows it raises no error and copies it unscaled into the bottom left corner. Draw it with a shader that writes `gl_FragDepth` (`stretchDepth` in gl/hdr.js).
- A decal's `fresh` means one upload, and gl/interiors.js clears it.
- A cache with a limit must never drop what was asked for this second, or it rebuilds it for ever.
