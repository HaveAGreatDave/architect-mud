# The Modelshop

**STATUS: BUILT — an inspector, an authored model format, a differ, and an editor with a
3-D viewport (orbit/pan/zoom, move/scale/rotate, keyboard). Buildings are edited as geometry;
the nine generated vehicles are edited as parameters, and both save to content. Phase 5, the
port of the hand-written building arms, was attempted, measured and abandoned on the evidence —
the tooling for it ships, the ports do not.**

```bash
npm run modelshop          # http://localhost:5181
npm run modelshop -- 5200  # another port
npm run dev                # server :3000, Studio :5180, Modelshop :5181
```

Local-only. Do not expose it. There is a link to it in the dev panel sidebar (🏛 Modelshop),
which starts it for you the way the Map Studio link does. Both links share one launcher
(`LOCAL_TOOLS`) rather than a copy each.

## Getting around

| | |
|---|---|
| middle-drag | **locked orbit** — the model stays pinned at the centre |
| drag empty space | the same orbit |
| shift+middle, or right-drag | pan |
| wheel | zoom |
| click a piece | select it, and its card in the rail |
| drag a piece | apply the active transform to it |
| <kbd>G</kbd> <kbd>S</kbd> <kbd>R</kbd> | move / scale / rotate |
| <kbd>Shift</kbd>+drag | the vertical of whatever transform is active |
| <kbd>D</kbd> / <kbd>Del</kbd> / <kbd>Esc</kbd> | duplicate / remove / deselect |
| <kbd>Ctrl</kbd>+<kbd>Z</kbd> / <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>Z</kbd> | undo / redo |
| <kbd>O</kbd> / <kbd>T</kbd> | the model browser · show or hide the tool palette |
| <kbd>F</kbd> | re-frame |
| <kbd>Ctrl</kbd>+<kbd>K</kbd> | Go to: any page, or any of this page's actions |
| <kbd>?</kbd> | every shortcut on the page you're on |

**The rail** down the left edge of every page is `nav.js` and `nav.css`, and it's the only way
between pages: no page carries its own links to the others. One labelled icon per page, the pages of
a workspace together between hairlines; hover one for its full name and what it's for:

| Workspace | Pages |
|---|---|
| Models | Editor (`/`), Trees (`/tree-lab.html`), Birds (`/bird-lab.html`), Cab (`/cabtrinkets.html`) |
| People | Figures (`/figure-lab.html`), Clips (`/clip-lab.html`), Poses (`/pose-lab.html`), 1st Gen (`/first-gen-lab.html`) |
| Creatures | Bestiary (`/bestiary.html`), Cattery (`/cattery.html`) |
| Rooms | Room Lab (`/room-lab.html`) |

Go to and Keys sit at the foot of the rail. It costs width rather than height, which is what a 3-D
view is short of. Pages open in the same tab; Ctrl-click opens one in another. `nav.css` pads the body
clear of the rail and gives every page's own `<header>` the same toolbar look. A new page adds a row
to `PAGES` in `nav.js` (with an icon in `I`) and two lines to its `<head>`; a page that pins things to
the window's left edge offsets them by `var(--ms-nav-w)`. A page offers its own shortcuts and Go to
actions with `msNav.shortcuts([...])` and `msNav.actions([...])`; the editor's are in `ui.js`, which also
folds the rail's sections, hides the ones with nothing to say about the subject (a vehicle has no cage
or checks), sizes the rail by its left edge, and asks before you leave with an edit unsaved.

**Its other pages.** **Figures** (`/figure-lab.html`)
is everybody drawn as a person, in either of the game's renderers, picked at the top of the page:

- **Room · close-up** is the close-up figure (`figure.js`) in the Room Stage's old renderer
  (`gl/room-renderer.js`, `gl/figure-hd.js`), which the rooms, the TV and Broadcast Studio sequences draw.
  The second row picks the figure (`sculpted`, the default; `current`, what rooms walked in GLASS draw
  today; `before / after`, one person both ways) and who: lab people off a seed, any NPC with a
  settled look (`flags.figure`, listed by `/api/npc-figures` and read by `/api/npc-figure`), or any
  NPC id typed in. The panel on the left holds the rest: body, head, clothes, what they're doing,
  and the view (level, crowd body beside, comic look, lamp, turntable). `window.__fig.draw(now)`
  renders one frame on demand.
- **Street · crowd** is the street's baked crowd body with the street heads L0 to L2, dressed by
  district, the shipping shader beside a proposed one (`crowd-lab.js`, loaded the first time it's
  picked). The second row picks the shot (street, portraits, faces, head, gala, gait) and `as
  built`. `window.__actorLab` holds its crowds and the matrices the heads ride.

The URL carries the top rows (`?renderer=street&shot=gala`, `?fig=both&npc=npc_john_akerson`), and
the old `/actor-lab.html` redirects to the Street renderer. **Cab** is on the rail, and on a
truck's page the toolbar has a button that opens `/cabtrinkets.html?truck=<id>`, that truck's cab with the driver's things hung in it: a
truck is the one vehicle with a cab anything hangs in (`client/shared/cab-trinkets.js`). The cab
is GLASS 2 geometry, so the page installs the GL pass the way the game does; without it the glass
shows the road and no cab. The dash trinket stands on the passenger side, so turn the `look`
slider to see it. The
seabed map moved to the Studio, whose coast it shades.

**Every model arrives framed.** The framing is SOLVED, not guessed: the model own bounds go to
`previewFit()`, which returns the distance that fills the picture on whichever axis is tight. It
used to be a formula off the roof height, which suited a mid-rise and left a shed tiny and a spire
cropped — so Frame was a repair rather than a convenience. It is a convenience now.

⚠ **A vehicle is scaled UP, not approached.** These meshes are authored to read as a contact seen
from an aeroplane — a rig stands about 0.05 tiles tall — so no camera distance makes one fill a
screen; the projection own near clamp stops you first. The preview picks a `sizeMul` instead and
frames that. And the fit is padded, because the PAINTED craft is bigger than its face list: prop
discs, lamp glows and the ground shadow all draw outside the vertices `vehicleBounds` can see. That
pad is measured — unpadded, six of ten classes spilled past the frame while the three smallest sat
correctly at about 0.7.

There is no pitch in this projection, so **arcing the eye IS looking down** — the same camera
the cockpit and the cab have. Which is exactly why the middle-button orbit has to be *locked*:
`sy = horizonY + depth·(EH − wz)/f`, so raising the eye slides the picture DOWN the screen and
an unlocked orbit walks the model off the bottom. Locking it is one line of algebra rather than
a second camera — solve the horizon shift that keeps the model's own mid-height at the centre:

    panY = H·0.08 − H·0.55·(EH − zMid)/dist

Measured on the same drag: locked holds the subject at 0.61 of the frame, unlocked drifts to 0.86.

⚠ **Everything that paints the viewport goes through one function**, and that is not tidiness.
Spin used to call the building renderer directly, so hitting it while looking at an aircraft drew
a *building*: `modelOf()` returns a stub record for a vehicle key, `drawTypeModel` finds no arm
for its type, and the switch falls through to the default shop arm. A second call site is a
second chance to forget the branch. Scale and rotate are horizontal drags with Shift for height;
height can never be a free drag because there is no depth cue to judge it against.

## The tool palette

A floating panel, not a dialog — it was a modal picker first, and a modal is a thing you open,
take one action from and dismiss, which is exactly wrong for the surface you choose a tool from
*while* you work. It stays open over the viewport, drags by its head to anywhere on the stage,
closes with its x and comes back with the **Tools** button or <kbd>T</kbd>. Where you put it and
whether it is open are remembered per browser.

Every tool is an icon with a tooltip carrying the name and the sentence the labelled tile used to
show. That is what lets the panel be small enough to leave open: sixteen labelled tiles is a panel
the size of the rail.

Its two lists are read from the schema, never from a list of names in the panel — a kind added to
`SEG_SCHEMA` or `ADORN_SCHEMA` gets a button with nothing else edited. Add-mass and add-adornment
tools grey out on a hand-written arm, and the tooltip says why. A piece added here and a piece
added from the rail share one `defaultPart()`, so both arrive the same size.

## GLASS in the viewport

The subject is always drawn by the game's own frame: `paintWindshield` with GLASS installed, the path
the sim draws the world and your own craft by, with the material table, shadows, SSAO, reflections,
clear coat, bloom and the lights at night. There is no 2-D view to switch to (GLASS 1 was retired on
2026-11-23); a browser with no WebGL2 gets a blank viewport and a note in the HUD.

- **It is an overlay.** A 2-D pass still runs underneath, covered, because the cage, the selection, the pick
  test and the HUD read its camera. The GLASS 2 canvas lies exactly over the viewport canvas, takes no
  pointer events and sits before the toolbar in the page, so every click and drag works as before.
- **A building** is put on the centre tile of a small flat map under a name bound in `NAMED_MODELS` to
  the record the editor holds, so an unsaved edit is what GLASS 2 draws. Each edit is a new name, and
  kept arms are off for the frame, so no cache can hand back the last version.
- **A vehicle** is the own ship, with its livery, its animation channels and its gear. It is drawn at
  the size the game draws your own craft, and the camera comes in by the ratio to the 2-D preview's
  `sizeMul`, so the framing matches.
- **Grey** (or <kbd>B</kbd>) swaps the sky for a flat grey backdrop, remembered per browser. It's the
  frame's `backdrop` view option: the sky, sun, clouds, birds and flare go, and the ground map turns to
  bare concrete with `farTerrain` off, so the subject stands on a grey floor that still takes its
  shadow. The light is still the hour's. The 2-D previews take the same option and fill the canvas;
  an animal's preview doesn't.
- **The camera** is the renderer's free camera at the orbit's eye. Its lens is solved to the 2-D
  preview's (`H·0.55` against `viewFocal·fov`, in the same canvas pixels), and the preview's horizon
  at 0.42 of the height is folded into the pitch, because the free camera turns about mid-frame.
- **Not covered yet:** fauna keeps the 2-D picture, the contact sheet (`__mesh.sheet`) and the A/B view
  are still 2-D, and the 2-D selection outline is under the overlay rather than over it.

Code: [glass2.js](glass2.js).

## The GL spike

Press <kbd>G</kbd> (or the **GL** button) and the same model is drawn again through WebGL2, over the
2-D picture, at the same camera. It exists to answer one question with evidence rather than
argument: **should GLASS stop being a 2-D painter and become a real 3-D renderer?**

Four criteria were set before any of it was written. All four are now answered.

**1. Is it the same camera?** GLASS projects by hand — `sx = cx + FL·(l/f)`,
`sy = horizonY − depth·(u/f)` — which is not an approximation of a perspective camera, it *is* one:
a pinhole with two focal lengths and a principal point well above centre, because the horizon is.
[client/game/js/panels/gl/camera.js](../../client/game/js/panels/gl/camera.js) writes it as a 4×4 and
`npm run gl:parity` checks it: **2,811 projections across nine headings, four eye heights, five
pitches and three chase offsets, worst disagreement 4.9×10⁻¹⁰ px.** A deliberate 0.1% focal error
fails the gate. This mattered more than it looks — a second renderer drawing the same city through a
slightly different camera would look like an improvement and *be* a regression, since collision, the
shadows, the occlusion field and the cold open all read the same geometry.

**2. Is it the same building?** `MESH_SINK` is `SHAPE_SINK` one level lower: with it set, a mass
primitive records its faces in world space and returns without painting, so the vertices come out of
the code that already draws the city rather than from a second opinion about what a box is.
`npm run gl:mesh` holds it against the captured shape the sim collides with: **7,977 faces / 16,856
triangles over all 173 models, every one agreeing, no kinds missing.**

**3. Does it cost less?** Measured in the browser with `__glBench()`, on a 73-building city:

| | |
|---|---|
| the 2-D building pass | **3.6 ms** (measured as the same map with the buildings minus without) |
| the same geometry in GL | **0.02–0.04 ms** |
| GL at 100× the triangles (286,600, all on screen) | **0.67–1.06 ms** |

So a hundred times the detail still costs a third of what today's renderer costs at one times. The
criterion was 3× headroom; the answer is about two orders of magnitude.

**4. Does it look like the same city?** Silhouette agreement between the two renderers at one camera,
sampled over the frame: office 100%, warehouse 100%, halcyontowers 98.3%, the KSAB sound stage 95.9%.
The warehouse read 83.7% until barrel roofs were added to the mesh sink — the coverage gap and the
fidelity gap turning out to be one fact seen twice, which is the sort of agreement that makes a
measurement worth trusting.

**And it wears the right surfaces.** GLASS already bakes every texture it uses — one 16×32 canvas
per palette per day/night, nine procedural painters, the window grid on top — so the GL path asks
for those exact canvases (`wallTexMixed` for a wall, `roofTex` for a roof, because the roof is a
second generator) and packs them into one atlas. A draw call binds one texture, so per-face binds
would make a skyline several hundred draw calls and throw away the only thing being proved.
[gl/atlas.js](../../client/game/js/panels/gl/atlas.js) also carries GLASS's own vertex-light ramp
into the shader — `wallLit`'s two overlays, per fragment instead of as a canvas gradient.

With textures and that light, the two renderers agree to a **mean colour difference of 6.8–12.7%**
over the shared silhouette. The ramp is what closed the worst case: Halcyon was 21% with a flat tint.
What is left is the fog term, the exact alpha compositing and texture filtering — porting detail,
not spike questions.

⚠ **What the spike deliberately is not.** No adornments, no ground, no weather, no near tier, and not
wired into `paintWindshield` at all. It answers whether the same city can be drawn with a depth
buffer from the same seat, and stops.

⚠ **Three ways it drew nothing before it drew anything**, each with no error to go on, and each now
written into the file it happened in: `renderModelPreview` returns a *wrapper* (`{cam, dx, dy}`), so
reading `FL` off it gives `undefined` and a matrix of NaN; the mesh is model-local and centred where
the camera stands; and an axis swap added as hospitality to a GL convention the matrix does not use.

⚠ **And three ways the benchmark lied before it told the truth.** `gl.finish()` on a canvas nobody
composites returns instantly, so every scale reported an identical 0.005 ms — 2,866 triangles and
286,600 cannot cost the same, which is how the measurement announced it was not one; a `readPixels`
stalls properly. Tiling the city outward put the extra geometry outside the frustum, so 100× measured
*faster* than 10× — the copies now land on the same buildings. And the readback is not free, so it is
measured against an empty scene and subtracted. The first run of a session is still noisy; take the
second.

## GLASS in the game

GLASS is the only renderer. With no GL pass installed, or `__wsTune.gl = 0`, the world pass draws no
city at all: there is no 2-D painter behind it.

⚠ **`__glass2()` in the GAME console says why a frame drew nothing.** A failing pass is logged and the
next frame tries again. One call reports what the machine can do, whether
the pass is installed, what the flag is now, what the last frame drew, and what it last died of.

⚠ **And a throw can no longer take the sim with it.** `paintWindshield` is called from the flight
loop, so an exception in the world pass does not merely spoil a frame — it kills the loop, and the
pane stops painting, stops resizing and stops responding, which is what "the 3-D window will not
load" looks like from outside. A throw is logged and that frame has sky and HUD and no city.

In the Modelshop (`npm run modelshop`, :5181) the console carries the measurements: `__glCaps()`
for what the machine can do, `__glPhases()` for where the frame goes with the flag off and on,
`__glStage1()` for the end-to-end saving, `__glFidelity()` for how close the two pictures are,
`__glFloor()` and `__glFloorCost()` for the same two questions about the ground, `__glSign()` for
whether the buildings still have their names on them, `__glLights()` for whether a sign lights the
wall it is bolted to, `__glMaterials()` for whether the city looks like it is made
of anything, `__glClouds()` for whether the deck is still the same sky,
`__glGooseSky()` for whether that deck is in front of the birds,
`__glBoardSky()` for whether it is in front of the billboards,
`__glLeak()` for whether anything still shows through a building,
`__glFrame()` for where the whole frame goes
now, and `__glBench()` for the original ceiling question. Across a code change and a reload,
`__glRefShots()` diffs real districts against a saved set and `__glAtlasHash()` says whether any
baked wall or roof texture moved.


The spike answered its four questions, so the pass is wired into `paintWindshield` behind
`RENDER_TUNE.gl` — the **GLASS 2 (WebGL)** slider in the flight-sim render knobs, or `__wsTune.gl = 1`
from a console. Off is the absence of a code path: no canvas is made, no context is asked for, and
`shapes:framecost` is unchanged to the call.

On, the city's **mass** is drawn in WebGL2 and every light, sign, adornment, marquee, ground pass
and HUD is still painted by GLASS over the top. The seam is `MASS_OFF`, which is not new — it is how
the distance LOD has always drawn a far building's neon without its walls.

Measured end to end, `__glPhases()` and `__glStage1()` in the console. A truck asks for a 33-tile map
window and an aeroplane for 73, and the GL buffer holds the whole window, so both are worth reading:

| | 2-D | GLASS 2 |
|---|---|---|
| the whole frame, 33-tile window | **5.7 ms** | **2.4 ms** (−58%) |
| `world:build` (queueing) | 4.34 ms | 1.78 ms |
| `world:flush` (the sort + paint) | 2.21 ms | 0.56 ms |
| `world:gl` (draw + composite) | — | 0.13 ms |
| the whole frame, 73-tile window | 21.8 ms | 13.6 ms |
| a buffer rebuild, 1,964 faces | — | **0 ms** (11.1 ms before the fill was fixed) |
| buffer rebuilds over 48 steady frames | — | **1** |

⚠ **THE BUFFER IS THE WHOLE THING, AND THREE SEPARATE MISTAKES REBUILT IT EVERY FRAME.** A city is
static geometry; the entire argument for a vertex buffer is that it is uploaded before the first
frame rather than during it. Each of these drew a perfect picture and threw the argument away, and
none of them could be seen — only `glLastFrame().builds`, which the pass now reports, tells them
apart from a buffer uploaded once.

- **The key was order-sensitive.** Cells arrive far-to-near, so the same city seen nine degrees
  round is the same set in a different order. Sorted now.
- **The mesh was built at the camera-relative position.** `dx` is `(rx − R) − cam.ox` and moves a
  fraction of a tile every frame you drive, so the mesh was stale before it was uploaded. It is
  built at the MAP WINDOW tile instead, which holds still until the server recentres, and the
  sub-tile offset goes onto the camera through the `fx`/`fy` terms the chase camera already had —
  no new matrix, and no new code in the file the parity gate holds still. `gl:parity` checks that
  shift too: 420 of its 3,231 projections are drawn from the window's frame.
- **The set was whatever survived the 2-D culls.** The lateral frustum test and the occluder
  pre-pass both change their minds as the heading turns. The GL set is now the whole window,
  collected at the top of the sweep before any camera question is asked — a GPU discards what is
  off screen or behind something for nothing, and a rebuild costs milliseconds.

⚠ **AND A REBUILD IS NOT RARE ENOUGH TO BE ALLOWED TO BE EXPENSIVE.** The map window recentres as you
drive, and the dynamic-resolution dial resizes the canvas under it — each one a full rebuild. At an
aircraft's window that was **11.1 ms**, a dropped frame invisible in any steady measurement. Two
things, both in how the vertex data is written rather than in what it holds: the buffer is filled
into a `Float32Array` directly instead of `push`ing a hundred and forty thousand numbers into a
plain array and converting, and a tile is handed over as its SHARED face list plus an offset rather
than as a copy of every face moved into place. A rebuild now measures at zero.

⚠ **AND TWO WAYS IT DREW A CITY NOBODY COULD SEE.** Both passed every counter in the harness.

- **A canvas under the 2-D one is invisible**, because the 2-D pass paints an opaque sky and an
  opaque ground over the whole frame. Putting it on top is not the fix either: the mass would then
  cover every light and sign, which are painted before it and belong in front of it. Neither
  stacking order is the painter's order, so the GL canvas never joins the document at all — the
  pass draws into it and `drawWorldObjects` blits it at exactly the point the mass used to be
  queued, after the ground and before the flush. The blit rides the current transform, so the bank
  rotation and the turbulence shudder come free and the GL camera never learns about either.
- **`MASS_OFF` was global over the loop**, and GL only takes tiles that resolve to a MODEL. A
  building type with no model of its own — `luxtower` is one — falls through to the shared biome
  archetype, has no mesh on the GPU, and was deleted from the city. It is per building now.

**And the far edge dissolves.** The 2-D pass fades a building out over the last five tiles of its
draw distance so distant blocks ghost up out of the horizon, and that distance is a property of the
WINDOW — 15 tiles from a cab, 34 from a cockpit — not a constant. The GL buffer is composited onto
that same frame, so mass that stayed opaque to its last tile painted a hard edge over the haze the
rest of the picture dissolves into; the shader takes the draw distance, the fade band, and GLASS's
own fog colour, amount and 6..34 curve, and writes premultiplied alpha. One thing is deliberately
not carried over: the 2-D fade staggers each tile by up to three tiles so a row does not dissolve in
unison, and the GL edge is the unstaggered one.

### Stage two: the detail is free

Adornments are not one thing. Half of them are SURFACES — the panels, bands, louvres, sills, coping,
jambs and soffits every piece of trim is actually built out of — and half are LIGHT: neon, glow,
bloom, painted signage, holo. The surfaces belong in a mesh; the light does not. Stage two moves the
first half and leaves the second exactly where it is.

One function does it. Every one of those surfaces is drawn by `emitFlat`, so `emitFlat` records into
`MESH_SINK` when a capture is running and returns without painting when GLASS 2 took the building —
`FLAT_OFF`, which is `MASS_OFF` for things that are not mass. ⚠ **The suppression test is the capture
test**: a quad whose fill is not a plain colour (a gradient, or a stroke-only outline) is not in the
mesh, and a blunt flag would have deleted it from the world instead of moving it.

⚠ **AND THE MESH CAPTURES AT THE NEAR TIER.** `ADORN_NEAR` is the detail that only reads from arm's
length — a recessed doorway with a frame, glazing behind it, sills, a head soffit, mullion bars, a
threshold step. The tier exists because running it on every building at every distance is what the
2-D renderer cannot afford; a mesh built once and drawn through a depth buffer has no such problem,
so **the truck driver's detail is simply always there now**. The city went from 1,191 to 2,133 faces
on the GPU at the same cost — `world:gl` stayed at 0.13 ms — and the frame from 5.1 to **2.0 ms**.

⚠ **The capture offset has to follow the entrance, and for a long time it did not.** The arm is run
displaced from the origin so its front faces the stub camera, because sixty arms gate part of what
they draw on `frontVis` — and that displacement was a fixed step along y, which is correct for a
building facing north and wrong for the other three. A shop lost its doorway, its glazing and its
mullions on three facings out of four, silently, because the shape capture only ever runs at [0,1]
and had no reason to notice. `gl:mesh` now captures every model at **all four facings** and demands
the same face count and the same counts by kind; the extents get a tolerance instead, because
`draw3DBoxAt` applies its yaw in WORLD space, so a yawed box genuinely reaches a hair further on two
facings and failing on that would mean deleting the check that matters to silence one that does not.

The gate also stopped comparing adornment faces against the captured shape. Adornments are
deliberately absent from that shape — it is what the city COLLIDES with, and a downpipe is not
something you can fly into — so holding one against the other would fail every model with a canopy,
and the fix would have been to stop capturing detail.

Two things the port drops on purpose: `emitFlat`'s hairline **stroke** (a 1px outline is not
geometry), and the fade **stagger** noted above. Still on the 2-D side and unchanged: neon, glow,
bloom, painted signage, ground, weather, actors, the HUD — and the arms still RUN, for those lights.

## The quality pass

`npm run models:quality` scores every model out of four, because a pass over 173 buildings cannot be
run on taste: taste works one building at a time and cannot answer *which twenty are worst* or *did
that batch help*. Each property is read off something the renderer already produces, never off a
field an author sets — a metric you satisfy by writing `quality: 5` measures nothing.

| | what it reads | at the start | now |
|---|---|---|---|
| a roof face | the mesh | 172 of 173 | **173** |
| a light at night | a light SPRITE, a gradient or a blur, from `shapeAdornCost` | 159 of 173 | 159 |
| more than one wall palette | the mesh | 146 of 173 | 146 |
| any trim | `flat` faces in the mesh, or a `detail` list | **8 of 173** | **144** |
| all four | | 5 of 173 | **108** |

⚠ **The one model with no roof was `type:bank`, and it had no top at all** — every box in that arm
was drawn `roof: false`, which is right for a face nobody can see and wrong for five of them. A
flight sim looks DOWN at a building, and the Citadel came back as a stone box you could see
straight into from the air. Five are capped now: the two step rings, the entablature, the attic and
the crown. The main mass and the columns keep theirs, because the entablature is wider than both.

⚠ **THE FIRST VERSION OF THE LIGHT METRIC WAS WRONG, AND WRONG IN THE DIRECTION THAT INVENTS WORK.**
It counted gradients and blurs on the stub ctx, which sees a neon blade (it sets `shadowBlur`) and
cannot see a glow at all: `glowPool` blits a bitmap `glowSprite` built ONCE, on its own canvas,
cached per colour for the life of the process. So a building lit only by glows and beacons measured
as completely dark, and the scoreboard reported **109 of 173 emitting nothing after dark** when the
real figure is 14. `shapeAdornCost` now runs with the sprite sink installed and counts what lands
in it. The 14 that are left are mostly things that should be dark — a thorn wall, a dam, a
standpipe, a container yard.

It is a REPORT, not a gate, and deliberately so: a gate here would fail the day somebody adds a
model and go on failing until they finished it, which is the pressure that produces a building
nobody wanted to make. `--fail-under N` is there for the day the pass is done.

### The trim nobody has to author

156 of the 173 models had no trim, and they are spread across **139 distinct arms** — four models
under the biggest one. There is no leverage in hand-authoring that: 139 lists, each written against
one arm's own heights and setbacks, and a number read wrong is a coping band floating in the air
over the building it belongs to.

So it is DERIVED. The captured shape already knows exactly where every roof in the city is —
`shapeForModel` is what the collision, the shadows, the occluder hulls and the cold open all read —
so a coping band taken off it cannot float, whatever arm drew the building. That took trim from 17
models to 143 and "all four" from 8 to 107, for +0.36% of frame cost.

⚠ **It resolves to absolute numbers rather than passing the triples through**, because
`draw3DBoxAt` CLAMPS a half-width to 0.44 — a coping taken from the unclamped `hwRaw` would stand a
foot out from a wide building — and a clamp can only be applied to a resolved number.

⚠ **And the guards have to come before the list is built.** The derived list asks `shapeForModel`,
which CAPTURES: it runs the very same arm again with `SHAPE_SINK` set. Building the list before the
`SHAPE_SINK` test made a capture re-enter itself for as long as the cache was cold — it terminates,
and it draws the right picture, which is why it showed up as a face count and not as a hang. 8,435
mesh faces became 101,400.

Three refusals, each the timid direction: a segment with a YAW is skipped (the band is
axis-aligned and the box is not), a non-square footprint is skipped (a parapet is one half-width
and a rectangle has two), and only the two HIGHEST get one, because coping on every crate in a
yard is not detail, it is noise.

⚠ **Highest — and the first cut took `lodOrder().byIndex.slice(0, 2)` believing it was ranked.** It
is not: `byIndex` is re-sorted into SOURCE order before it is returned, and the bulk ranking
survives only as each entry's `at`. So the slice took the first two segments an arm happens to
draw, which for most arms is the plinth and the ground-floor box — and every building in the city
got a coping band round its ANKLES. It reads exactly as it was reported: the buildings look like
they are coming up out of the ground. A roofline is a height, so the sort is on height.

**Trim is keyed on the ARM, not the record.** A `detail` list is geometry hung on a building, so it
has to know where that building's surfaces are — and what decides that is the arm. `type:office`,
`type:corporate_office` and every named tower drawn by the office arm are the same three setbacks at
the same heights, so one list serves all of them. A record's own `m.detail` still wins. This is what
makes the pass affordable, and it needed the detail layer to stop living inside `drawAuthoredModel`:
a `detail` list is not a property of authored models, it is a property of a model RECORD, and the
172 hand-written arms have records too.

⚠ **Author a wall-mounted part at `[1,0,0]` — the footprint — not at the box's own half-width.**
`draw3DBoxAt` CLAMPS a half-width to 0.44, so a box authored at `fh*1.14` has its wall at 0.44
whenever fh ≥ 0.386 and a part placed at 1.14 floats off the side of the building. At the footprint
it is at worst a few centimetres inside the wall, which nothing can see.

⚠ **And a part stands physically off its face, not merely earlier in the queue.** `lift` moves a
quad in the painter's ORDER, which is all a renderer with no depth buffer can do and is nothing at
all to one that has one: a panel lying in the plane of its wall z-fights into a stipple. `FACE_EPS`
is the real gap.

### What it costs, and the one thing that decides it

Trim is the cheapest canvas work there is — flat fills, no gradient, no blur — and there is a lot of
it. Four arms' worth measured **+3.3%** canvas calls in `framecost`, with `grad` and `blur`
unchanged to the call; all 173 would be several times that. The framerate contract for this whole
expansion was *no regression, measured*, so:

**In 2-D the trim draws at `ADORN_NEAR` only** — inside `detailNear` tiles, where it can actually be
read. That bounds the cost by how many buildings are near you rather than by how many models have
been authored, so the pass can run to all 173 without the frame moving. **In the mesh it is not
gated at all**, because `captureModelMesh` forces that tier: GLASS 2 carries every part at every
distance and a depth buffer draws them for nothing. Trim is a GLASS 2 feature that the 2-D renderer
also shows you when you are standing beside it. The residual +2.3% is one batch of four arms at the
harness's worst case, and the measured frame time does not move (4.9 ms against 5.1 ms on the same
scene, inside the noise).

### Two bugs the pass turned up

⚠ **The GL pass was lighting the city from a fixed north-west fill.** `glLightState` is the
standalone answer the spike needs and it has no sun to ask; used in the game it put every facade
under a key pointing somewhere the 2-D renderer's sun was not, which by day reads as the whole city
being in shadow. The pass now takes `LIGHT_STATE` — the light the arms are shading against this very
frame — and `glLightState` is the fallback.

⚠ **And GL was magnifying the wall textures with LINEAR.** A wall texture is 16×32 stretched over a
whole facade, and GLASS draws it with smoothing on only when the wall is being MINIFIED, so close up
the window rows are crisp blocks of texel. LINEAR magnification turned every near facade into a soft
grey wash — which looked like the lighting being wrong and was the sampler.

### Stage three: the lights

Every light in GLASS is one shape — a **world point**, a radius in **screen pixels**, a colour and
an alpha. A window bloom, a ground glow, an aviation beacon: a disc of light at a place, sized by
how far away that place is. That is a sprite, and a sprite is exactly what a depth buffer settles.

⚠ **Which is the bug the whole plan opened with.** With no depth buffer, hiding a light behind a
wall is done by a PROBE — `decoHidden` against a rasterised occluder field, with a bias, a shrink
and a grow, each a number somebody had to choose. Too generous and the lights come through the
walls; too timid and signage disappears for reasons nobody will trace back to an occlusion change
months later. `gl/sprites.js` makes the question stop being asked: the mass is already in a depth
buffer, so `glowPool`, `drawCityBloom` and `blinkLight` become depth-TESTED quads and a wall in
front of a glow settles it per pixel.

Three things make them the same lights rather than similar ones. **The radius is handed over, never
re-derived** — it is the identical `clamp(k / f, lo, hi)` the painter computes, so the two renderers
cannot drift apart by one of them being retuned; the quad is expanded from a point and that pixel
radius in the vertex shader, so the CPU never has to know which way the camera is facing. **A light
writes no depth**, because it is the appearance of a thing and not a thing — two glows on the same
wall would otherwise cut holes in each other. And **the additive ones are sorted to the end of the
buffer**: a bloom ADDS light to what is behind it and a ground glow lays colour over it, and
painting one as the other is the difference between a lit window and a grey smear.

⚠ **A light sits ON the surface it belongs to**, so at exactly that depth it z-fights into a
stipple. The 2-D renderer has the same problem and solves it by sorting (`DECO_LIFT`); the shader
does it in the only units a depth buffer has, a small nudge in clip z.

Measured on a night cab frame: **9.6 ms → 7.2 ms**, with 2,458 faces and 44 lights on the GPU. A
smaller saving than the daylight case, because what is left on the 2-D canvas at night — neon
blades, marquees, painted signage, the lit-window overlays — is the heavy half. It is also what
makes the rest of the quality pass affordable: **109 of 173 models emit no light after dark**, and
gradients and blurs are the two most expensive things canvas2d does. On the GPU they are quads.

### Two culling holes, closed

⚠ **AN ARCHETYPE IS A BUILDING TOO, and the occluder field had never heard of one.** A tile whose
`building_type` has no model of its own is drawn by the shared biome set — `drawBuilding`, not
`drawTypeModel` — and everything downstream of capture asks `shapeForModel`, which answered null.
The pre-pass duly `continue`d, so an archetype contributed nothing at all: `luxtower` is a
thirty-storey tower, and contacts, lights and the own ship went straight through it. The capture
path now dispatches on the arm, so an archetype is captured through the same primitives, the same
sink and the same affine solve as the 172 models. `shapes:smoke` holds all eleven of them to the
same two gates — it captures at all, and it is affine at a scale the decomposition never saw — and
the archetype list is DERIVED from `BLDG_TYPE_3D` rather than written out beside it, so a new one
cannot be the one that is never checked.

The evidence is in the budget: `framecost` **fell**, 278,336 to 277,545, with eight fewer
`shadowBlur` passes. Those are signs behind archetype buildings that had been drawing through them.

⚠ **AND THE NIGHT CITY GOT ITS LIGHTS BACK PAST NINE TILES.** `lodAdorn` sheds the lights past
`lodNear` because on canvas they are the expensive half — and a cab's `lodNear` is **nine tiles**,
so from a truck at night everything further than that lost its glow and the far end of a lit street
went dark. That trade was about gradients and blits. As a depth-tested quad a glow is six vertices,
so with the sprite sink installed `glowPool` sheds at the tier a blinking beacon does, and the
window bloom's eight-tile cull opens to twenty-two. Both are GL-only: with the flag off the ladder
is exactly what it was, and `framecost` says so to the call.

### The fidelity pass — 1.0%

`__glFidelity()` in the console is the spike's "does it look like the same city" question as a
function, because the first answer to it did not survive as anything re-runnable: **6.8–12.7% mean
colour difference** became a number in a README that nothing could check. It is **1.0%** now, over
eight models × day and night.

⚠ **IT COMPARES ONE BUILDING, ALONE, FROM A FIXED SEAT.** A whole-frame diff of a city measures
COVERAGE, not fidelity: with the flag on GL draws the entire map window while the 2-D pass drops
everything off the side of the canvas or behind a nearer block, and the lights reach twenty-two
tiles instead of eight. Every one of those is an improvement and all of them would land in the
number as error. The mask comes from a third render with no building at all.

⚠ **AND THE CLOCK IS FROZEN, or none of it means anything.** Two renders of the same EMPTY scene
differ by ninety-eight thousand pixels, because the clouds drift, the birds fly and the water moves.
A pixel comparison across a moving sky measures the sky. `framecost` froze the clock for the same
reason and this borrows the trick.

What the pass closed, in order of how much it was worth:

- **The far edge staggers now.** The 2-D fade gives each tile its own moment to dissolve, up to
  three tiles inside the draw limit, so a row does not give up its opacity in unison — a wall of
  haze moving toward you rather than distance. The mesh faded on the unstaggered edge, which put
  the row back in step in the renderer that was meant to be the better one. The jitter is one
  expression (`hazeJitter`) with two readers and rides the vertex as its own attribute.
- **A barrel roof carries the painter's own shade.** It is the one mass primitive that does its own
  lighting — each panel filled with `base` scaled by where it sits on the arc, no texture, no vertex
  ramp — and handing the mesh one flat `base` for the GL light to shade is a different lighting
  model on the same roof. It came out paler and stepped, and it was the worst case in the sweep at
  **3.0%** against 1.2% everywhere else. ⚠ `flat` is a LIGHTING answer, not a kind: a barrel roof is
  MASS that happens to shade itself, and it has to stay mass so `gl:mesh` goes on comparing it
  against the captured shape.

What is left, and it is one thing: **`emitFlat`'s hairline stroke**. A vent and a sign board carry a
1px outline that a triangle cannot cheaply reproduce. It is inside the noise of the number above.

### The floor — 2.3%, and 26x

`__glFloor()` is the fidelity question pointed at the ground, and it is deliberately NOT shaped
like `__glFidelity()`. That one masks a single building out of the frame, because a whole-frame diff
of a city measures coverage rather than shading. The floor IS the whole frame below the horizon, so
here the whole frame is the subject and the two sides are the same renderer with the ground drawn
two ways: GLASS 2 over the 2-D Mode-7 raster, and GLASS 2 over the shader.

Sixteen scenes — city, park, scrub, redrock, open sea, off-map wildlands, a road and a town, each
by day and by night. **Worst 2.30% of pixels differing by more than 24 levels; mean colour
difference 0.10–0.72%.**

`__glFloorCost()` is the other half, and it is why the port was worth doing at all. On a 640×360 cab
frame, ms per frame:

| scene | GLASS 1 | GLASS 2, 2-D floor | GLASS 2, GPU floor |
|---|---|---|---|
| city | 32.9 | 34.4 | **1.3** |
| town | 68.0 | 43.9 | **15.6** |
| open sea | 65.4 | 69.1 | **0.6** |
| road at night | 31.0 | 30.7 | **2.2** |

⚠ **Read the middle column.** Moving the city’s mass, trim, lights and signage to the GPU bought
almost nothing on three of those four scenes, and that is not a disappointment — it is the shape of
the frame. The Mode-7 raster is a fixed per-pixel software loop that costs the same over an empty
desert as over a city, so until it moved it WAS the frame and every other saving was hiding behind
it. Absolute numbers move with the machine; the ratio is the finding.

⚠ **AND FREEZING THE CLOCK IS WHAT MAKES THE FIDELITY RUN MEAN ANYTHING** — for two reasons, not
the one `__glFidelity()` names. The first is the sky: clouds drift, birds fly, water moves. The
second is that `performance.now()` also drives the **dynamic resolution dial** and `PERF_DS`, both of
which are per-CANVAS state that `sceneFor` caches by element id and keeps across a page reload.
Measured on a live clock, two canvases shed resolution at different rates, the comparison silently
starts holding a 576-wide frame against a 640-wide one, and every scene reports a fidelity
regression that is really a scale mismatch. That produced a confident "road scenes are 35% wrong"
finding that was never true. A frozen clock pins `frameMs` at 0, which pins the dial at 1 and
`PERF_DS` at 0.

⚠ **The canvas also needs an explicit CSS size.** Without one its layout size follows its width
ATTRIBUTE, which `paintWindshield` rewrites every frame — so the harness resizes the canvas from
whatever the last frame made it and spirals down instead of measuring.

### The signage — 0.007%, and 481 draws to one

World text is a name across a parapet, a stencilled bay number, a price board on a wall. It was the
last thing GLASS 1 still drew in the world, and it drew each sign as **eight affine strips**, because
a 2-D canvas cannot map a texture through a perspective divide and has to fake it by subdivision. On
the GPU it is one quad through the same `gl/decals.js` the marquees already use, so the artwork is
still painted by the same 2-D code and there is only ever one idea of what a sign looks like. On a
35%-built cab frame the 2-D side goes **481 `drawImage` → 1** (the GL blit), 480 `transform` → 0, 488
`save` → 8, and 50,691 canvas calls → 48,771.

⚠ **No call site grew a world-space twin of the quad it already had.** Every one of them builds a
sign in model coordinates, projects four corners and hands the SCREEN points over — so `makeCam` now
returns `unproj`, the full inverse of `proj`, which is available because every projected point already
carries its own `f`. It answers **null under pitch** (where `sy` carries a height term it does not undo)
and the helper falls back to the 2-D blit rather than putting a sign on the wrong wall.

⚠ **AND THE FAILURE MODE IS SILENCE, WHICH IS WHY `__glSign()` EXISTS.** A sign is paint on a wall,
exactly coplanar with it: a tie in the depth test loses, and the lettering is simply not there. No
error, no warning, no gap in the picture — a building with no name, which looks exactly like a
building that never had one. The 2-D queue could not fail that way, because `DECO_LIFT` sorts an
adornment 0.6 tiles in front of its own host and it drew whatever it was standing behind — and that
lift had been **covering for a real geometry bug** nobody could have seen: The Dry Goods letters its
false front on a plane a tenth of a footprint INSIDE the board. `unproj` takes a `pull` for the
coplanar case (it slides a corner along its own view ray, so the projection does not move and only the
depth does — `FACE_EPS`’s job, done in the one place that knows which ray the point is on); the inset
was fixed at the model, where it was wrong.

Nine lettered models, each alone on empty ground — the two sides being the same renderer with
`RENDER_TUNE.glSign` 0 and 1, so nothing else moves and every pixel of difference IS the lettering.

⚠ **Square on is not enough, and that is where the first draft of this stopped.** Head-on, a sign clears
its own facade or it does not. At a grazing angle the building’s own parapet, cornice and porch cross the
lettering plane, so the inset that matters is the one along the view RAY rather than along the wall
normal — a different number at every heading. The sweep carries head-on at two distances by day and by
night, plus all four entrance facings seen from three tiles off the axis, the same reason `gl:mesh`
captures four facings rather than the canonical one.

**72 cases, 55 of them exactly 0, worst 0.020%** — a few letters trimmed off the end of a board by the
parapet that is genuinely in front of them — against **0.062% with the geometry bug put back**, which is
the only reason to trust the number.
### The frame, and the trap in measuring it — `__glFrame()`

Every other bench here asks whether one thing is faithful, or what one thing costs. This one asks
the question you ask before deciding what to port NEXT — and it exists because that question was
got wrong three times running, each time on an ad-hoc scene, and each time the answer looked
convincing.

⚠ **The scene comes from the whole registry, never from hand-picked names.** A city built from
eight chosen models put the 2-D adornment queue at 1,597 faces a frame, and that number was used to
call the queue the last big thing left to port. Swept properly it is **43** — because one of those
eight was The Meridian Lobby, whose gargoyles alone are **44% of every face all 173 models emit**.
Across the registry the whole queue is 861 faces, mean 5 a model, and **63 models emit none at all**.
Picking the names by hand picks the answer.

⚠ **Pin the resolution dial, or a slow frame measures fast.** The dial sheds resolution exactly
where the frame is expensive, so on a loose dial a storm measured CHEAPER than clear sky and night
cheaper than day — the dial being read as the renderer. The fidelity runs freeze the clock for the
same reason; a timing run cannot, so this pins `resFloor: 1` and `perfDS: 0` by hand.

⚠ **And a call count is not a millisecond.** `drawSkyline` is 492 of the `1,800 canvas calls left
in a frame and looks like the obvious next port; it is two filled 241-point polylines, and timed on
its own over 200 reps its median is **0 ms**. Storm weather is 1,477 calls and does not move the
frame either. The remaining 2-D calls are cheap path construction, which is why the report carries
both numbers and why `calls2d` is the one to compare across days — it is deterministic, and the
clock is not.

⚠ **It reports a SPREAD, and that is the point.** Medians move by two to three times between runs
on one machine. A single number invites a decision it cannot support: the same seat gave the
occluder pre-pass an **8.4 ms cost** and a **6.7 ms saving** in two consecutive runs, which is how
a plan to delete it nearly got made. If the spread straddles what you are trying to measure, the
answer is measure again, not port it.

With the dial pinned, five seats, 640×360:

| seat | window | buildings | ms | bare | the city | calls2d |
|---|---|---|---|---|---|---|
| cab, sparse | 29 | 36 | 2.8 | 1.7 | 1.1 | 1,840 |
| cab, dense | 29 | 118 | 3.6 | 1.7 | 1.9 | 2,017 |
| cab, dense day | 29 | 118 | 3.2 | 1.4 | 1.8 | 1,804 |
| air, sparse | 73 | 105 | 6.5 | 6.7 | `0 | 2,295 |
| air, dense | 73 | 240 | 8.3 | 4.6 | 3.7 | 2,032 |

**The city is now the small half of its own frame**, and what is left on the 2-D canvas is an
overlay: the distant ridge, the sky and cloud layers, weather, the dash, the glass and the badges.
Those should stay there. They have no ordering problem to solve, they do not measure, and the HUD
needs text — moving it means building a glyph atlas to replace something that already works.
### Does the city look like it is made of anything? — `__glMaterials()`

Every surface in GLASS answered the light identically until the material table landed: one
half-lambert key and two overlay tints, for brick, sheet copper, curtain glass and weathered board
alike. `RENDER_TUNE.glMat` is the master strength and `glBump` the relief half; this is the A/B on
both, and it asks three questions because there are three ways for it to be wrong.

⚠ **First, does it reach any pixels at all.** This is the fourth feature here to be wired at both
ends and dropped in the middle — `installGL()`'s options object is an allowlist, not a spread — and
the symptom every time is 0.0% moved at every strength, which is indistinguishable from restraint.

⚠ **Second, does it stay on the buildings.** The material block multiplies by `solid`, so the flat
adornment layer must be untouched, and the ground, sky and road are not in this pass at all. The
off-building column is the control and wants to be ~0.

⚠ **Third, is the night seat different from the day one.** The environment is the sky and the
highlight is the sun, so both collapse after dark. A night row moving as far as noon would mean the
terms are being driven by something that is not the light. It comes back at 0.3%, which is
arithmetic: there is nothing left up there to reflect.

⚠ **A term has to be measured against the frame it is actually added to, and the first cut had one
baseline for everything.** Against the no-material frame the relief row came back LOWER than the row
without relief — 25.2% against 23.7% — which reads as the term doing nothing, or worse than nothing.
It is not: relief both brightens and darkens, so some of the pixels it touches land back *near* the
baseline it is being compared to and the count falls while the picture changes. The relief now
carries its own second baseline, and reads 0.3% of wall pixels at a cab and 2.0% from the air, with
a mean of 11.5 and a worst of 79 out of 255 **on the pixels it touches**. Few pixels, big move, on
joints and laps and rivet lines, is the profile of the term working. The same row at 25% would mean
it had embossed the whole wall.

⚠ **And this bench is what said the relief was in the wrong place.** It was written inside the
material block, perturbing a normal the key term had already been computed from — so it reached the
reflection and the specular and not the diffuse, which is the only place a mortar joint shows.

⚠ **A specular lobe on a flat box is not a highlight.** Every face here is planar, so a lobe across
one has a single normal and therefore a single value: it does not travel over the surface, it paints
that whole wall lighter. Tuned by eye it took a noon cab to 23.7% moved and made The Forge uniformly
brighter, which is precisely what that looks like; at a third of the amplitude the same frame is
8.4% and the material read is carried by the relief, which varies per texel. **When a number here
goes up, check it is not going up because a wall got repainted.**

It has five seats: a cab at noon, dusk and night, and the air in the afternoon and in a storm. The
storm seat reseeds `Math.random` before every pair of paints, so the rain falls in the same streaks
in A and B and stays out of the count.

### Before and after a code change: `__glRefShots()`, `__glAtlasHash()`

Built for the material plan ([glass-materials.md](../../docs/proposals/glass-materials.md)), where
every stage claims its switch at 0 draws the picture that shipped.

- **`__glRefShots({ save: 'name' })`, then reload and `__glRefShots({ against: 'name' })`.** Halcyon
  and Marrow Street, from a cab and from the air, at noon, dusk, night and in a storm: sixteen frames
  at 640x360, kept in IndexedDB. The clock, the date and `Math.random` are pinned and the fades are
  settled. The whole sequence runs once unrecorded first, because one canvas is one view state carried
  from shot to shot: without that pass the same noon frame came back 41% different after a storm shot.
  With it, the floor across a server restart and a reload is 0.01% of pixels or less on every shot. A
  save takes about 80 seconds on a busy machine, so start it and poll.
- **`__glAtlasHash({ save: 'name' })` / `({ against: 'name' })`.** Hashes every surface the GL atlas
  takes (day wall, roof and night wall for each of 436 palette keys, 1,308 canvases) at a pinned
  `texRes`, through `bakedSurfaces` in windshield.js, which pins the resolution because outside a
  frame it answers whichever seat painted last. Stable to the bit between runs; moving the neon dial
  changes 858 surfaces. `allWins: true` adds the blackout, brownout and emergency bakes.
- **`__glWhere()` reports GPU time** (`gpu`, `gpuP90`) beside the JavaScript phases: each measured
  paint is wrapped in a timer query on the world pass's context. First reading, Halcyon on a busy
  machine: 6.8 ms from the cab, 10.6 ms from the air.
- **`__benchRoute(name)` and `__benchRoutes()`** (route.js) drive the routes in routes.js along
  real roads at a fixed speed, so they pay for the map window moving as a player does, and report
  CPU and GPU percentiles, GPU ms per pass, the phases and the GPU's name. `__benchRoutes()`'s result
  is a device baseline for `scripts/perf/baselines/<device>.json` (docs/proposals/gl-core.md).

⚠ **One timer query at a time.** WebGL2 allows one open `TIME_ELAPSED` query, and the murmuration
times its own steps. Under a frame timer its begin failed and its end closed the bench's query
mid-frame, and its own query, never begun, left it unable to time again. It now stands aside while
another query is open (`gl.getQuery(…, CURRENT_QUERY)`), which also fixes `__glMurmurGpuFrame()`.

### Does a sign light the wall it is bolted to? — `__glLights()`

The mass shader takes the frame's own light list, so a neon sign washes the facade behind it. Two
questions, and they need two different runs.

⚠ **First, did it reach any pixels at all** — because the failure mode here is silence, exactly as
it is for the signage. A uniform location that came back `null` is a legal no-op, a light list that
arrived in the wrong frame falls off the building, and a reach that resolves too small lights
nothing. Every one of those draws the city correctly and looks like the feature being subtle. So the
first half is a pixel diff of one frame with the flag off and on, over a mask of what the buildings
cover, with the clock frozen — a diff across a drifting sky measures the sky.

⚠ **That half found the real bug.** The first cut recovered a world radius from the sprite's SCREEN
radius, through the same projection the sprite quad is expanded by — which is arithmetically right
and answers the wrong question. `r` is `clamp(k / f, lo, hi)`: a clamped screen size, chosen so a
halo looks right on a canvas, carrying almost nothing about how much light the source puts out. It
resolved every sign in the city to about half a tile of reach, and on The Cherry Pit — a building
with two neon signs on its parapet — the feature moved **0 pixels**. Reach comes off BRIGHTNESS now,
which needs no camera at all and cannot go wrong at a device pixel ratio.

⚠ **Second, what it costs**, which is a fill question rather than a geometry one: twelve lights is
twelve distance tests on every wall pixel. ⚠ **And the harness got that wrong first, in the way that
matters.** It ran off, on, off, on and took the median of each side, which for two samples is the
LARGER — so any drift across the sequence landed entirely on whichever side ran last. It reported
the lights costing **2.4–2.6 ms on the DAY seat**, where the night scale means there are no lights at
all and both sides run identical work. A number that big out of a case that is provably free is the
reason to distrust the other two. Alternated three times, taking the minimum of each side, the day
control reads ±0.4 ms and both lit seats read inside it.

⚠ **And a frozen clock cannot settle a scene.** `sceneFor(id)` keeps smoothed per-view state and
advances it by dt, which under a stubbed `performance.now` is zero for ever — so the aeroplane seat
inherited the truck seat that ran before it, and its with-buildings and without-buildings frames came
back IDENTICAL. That reads as `wallPx 0`, which looks exactly like the lights doing nothing rather
than like the harness measuring the wrong camera; it was right on the first call of a fresh page and
wrong on every one after. Each seat takes an id of its own.

At 640×360, with `LIGHT_TUNE` at its shipping row:

| seat | buildings | lights | reach (tiles) | wall px | moved | mean on moved | worst |
|---|---|---|---|---|---|---|---|
| cab, dense night | 118 | 12 of 89 | 2.5–3.3 | 7,947 | 43.0% | 10/255 | 70 |
| cab, dense day | 118 | 0 of 36 | — | 8,993 | 0% | — | 0 |
| air, dense night | 240 | 12 of 127 | 2.2–3.3 | 5,786 | 23.5% | 5.4/255 | 85 |

The run also sweeps `LIGHT_TUNE` — lambert against the shipping wrap, a wider span, a bigger floor,
more gain — so the row that ships is always in the table beside the alternatives rather than being a
number somebody wrote in a comment once and never went back to.

⚠ **Selection and reach are scored on different things, and conflating them cost most of the
effect.** There are twelve uniform slots against a hundred and twenty-odd lights in a dense frame,
so what has to be ranked is how much of the PICTURE each wash covers — reach over distance, weighted
by brightness. Ranking on the sprite's own screen radius instead (which is what the first cut did,
back when reach was derived from it) picks whatever is drawn biggest rather than whatever lights the
most wall: the same frame went from 25.6% of its wall pixels moved to **43%** on the fix, at the same
twelve lights and the same cost.

### Does a street lamp light the road? — `__glPool()`

Reported from the game as street lights being *"a bit harsh, almost a ball of bright light instead
of spreading out a more gradual cone around their area"*. Both halves of that turned out to be
arithmetic, and neither was visible from a screenshot.

⚠ **A LAMP LIT NOTHING AT ALL, WHICH IS EASY TO MISS BECAUSE THE PICTURE LOOKS DELIBERATE.**
Everything else a light does to the ground here is SPECULAR — the wet streak, the glint, the mirror
— and all three are gated on water, so a dry night had no term putting a lamp's light on the tarmac
under it. What you were looking at was the lamp's own disc over a road that had never heard of it.
`uPool` in `gl/ground.js` is the diffuse half, off the SAME six lights the wet road already ranks
and uploads: nothing new is collected and nothing is authored.

⚠ **AND THE SECOND HALF IS THE FLOOR UNDER A GLOW'S RADIUS.** `glowPool` draws
`clamp(s0 / f, 3, 60)` pixels, so past four tiles a lamp stops shrinking while its alpha stays what
it is at arm's length — at sixteen tiles the disc covers sixteen times the area it should, at full
strength. Survivable for a building glow, which is one light on one facade; a street lamp is the
only light in the city that appears in a RECEDING ROW, so a dozen of them land on each other at the
end of a street and composite into one saturated blob over a dark road. That blob is the report.

⚠ **AND `__street` CANNOT MEASURE THIS, WHICH IS ITS OWN RULE AND WORTH RESTATING.** A first
attempt to A/B the gain there came back with the control — the same setting rendered twice — moving
**5.47% of the frame against an effect of 3.93%**. That file freezes no clock and pins no dial on
purpose, so it is the instrument for the PICTURE and never for the number. `__glPool()` settles the
fade and then pins `performance.now`, `Date.now` and `Math.random`, and its own control reads 0.00%.

Four columns, and the fourth is the one the wall wash was reverted five times for:

| glPool | moved | mean Δ | peak | road flat |
|---|---|---|---|---|
| 0 (control) | 0.00% | 0.000 | 1 | 62.4% |
| 0.40 | 0.09% | 0.150 | 71 | 59.3% |
| 0.85 | 0.76% | 0.327 | 71 | 60.2% |
| **1.20 (ships)** | **1.46%** | **0.471** | **71** | **61.0%** |
| 1.80 | 2.58% | 0.701 | 70 | 58.9% |
| 2.40 | 4.17% | 0.938 | 88 | 58.2% |

`road flat` is what share of the road's own pixels sit inside eight levels of each other. It wants
to hold: past about 2 the pools stop being pools and the carriageway comes up as one sheet, which is
the failure mode one surface over. `peak` is the other half of the same reading and is FLAT at 71
from 0.4 to 1.8, because the term adds into the headroom left on the surface rather than onto it —
**a gain that raises the peak without raising `moved` is growing the ball back**.

⚠ **THE 13:00 ROWS ARE THE CONTROL AND READ 0.00% AT EVERY GAIN.** The light list carries no night
term by design (`rgbRaw` is unweighted so a wet road goes on reflecting neon at four in the
afternoon), so `uNight` is the only thing between this and a pink cast on sunlit tarmac — which is
the bug the wall wash had, and the reason that row is in the table rather than assumed.

⚠ **AND THE FRAME COST IS BELOW THIS MACHINE'S NOISE FLOOR, WHICH IS A STATEMENT AND NOT AN
OMISSION.** Six iterations of a dot product, a divide and a square root, on ground fragments only,
in a shader that already runs a six-light streak loop and a six-light scatter loop. Timed with
`gl.finish()` over three alternating rounds of six frames on a 960×540 street, the minimum with the
pool ON came back **faster than with it off in two rounds of the three** — 54.1 / 21.6 / 18.6 ms
against 39.3 / 25.5 / 28.3. A negative reading is the tell. Same rule the sea's own cost table
carries: a difference inside the run-to-run spread is not a finding.

The picture beside it is `__street({ x: 905, y: 909, heading: 90, hour: 23 })`. ⚠ **Every lamp in
the baked snapshot is OFF** — `sl` comes from `furniture.light_on`, which the content import
deliberately leaves at 0 — so a street rendered from it has 84 lamp posts and no lamps. Patch them
on for the render: `cells` merges onto the snapshot for that one frame and cannot reach the file.

### Does anything show through a building? — `__glLeak()`

The question the depth-buffer port exists to answer, as a number rather than a screenshot somebody
looked at. It stands a building behind a row of warehouses, renders the frame with the subject and
without it, and counts the pixels **inside the wall's own silhouette** that change. Every one of
them is the subject reaching the screen through a building in front of it.

⚠ **THE WALL HAS TO BE LOWER THAN THE SUBJECT, AND THE FIRST DRAFT GOT THAT EXACTLY BACKWARDS.**
Stood behind a row of thirty-storey towers every model in the city reports zero — a true answer to
the wrong question. `decoHidden` is ALL-OR-NOTHING: it hides an adornment when the WHOLE of it is
covered, which is exactly what a wall of towers does, and it gets that case right. What it cannot
do is the partial one — a blade standing proud of a roofline, a mast with its tip in clear air, a
helideck ring whose far edge clears a shed. The anchor clears, the probe answers "draw", and the
half that is genuinely behind the building draws with it. Every leak ever reported here is that
case, so the wall is a **nine-storey warehouse** and the subject is taller than it.

⚠ **AND IT HAS A NOISE FLOOR, WHICH IT MEASURES AND PRINTS.** The same map rendered twice, under
the same settled clock and the same pinned generator, still differs by a few pixels along the
wall's own roofline — about 8 at night and 44 by day. Nobody has run that down. Until somebody
does, a leak inside it is not a finding, and the floor is reported beside every row rather than
subtracted, so a reader can see which it is.

Two traps cost a working measurement each before the numbers held still:

⚠ **SETTLE THE CLOCK, DO NOT MERELY FREEZE IT.** `fadeLights` ramps a light in and out over ELAPSED
time, so under a clock that never advances no light ever reaches its slot. The same model measured
24, then 14, then 37 leaked pixels on three consecutive runs of an identical test. See `settleFade`
— and settle for EVERY frame, not once at the top, because the map changes between every pair here
and the ramp is what responds to that.

⚠ **PIN `Math.random`, WHICH IS NOT THE SAME THING AS FREEZING THE CLOCK.** GLASS throws a METEOR
across a clear night sky on a random timer, and settling the fade means walking the clock forward,
which is exactly what advances it. Two renders of the same map then differ by a streak of sky.

**The result.** Twelve models, night and day, with the adornments on the canvas (`glDeco 0`, which
is what shipped) against the same frames with them on the depth buffer:

| | leaked px, all 24 cases |
| --- | --- |
| `glDeco 0` — on the canvas | **2,700** |
| `glDeco 1` — on the depth buffer | **588** |
| the harness's own noise floor over those cases | **648** |

Per building, the worst of them: Halcyon Towers at night **400 → 16**, the Solenne **367 → 56**, The
Green Room **194 → 8**, The Dynamo by day **175 → 4**, Buzzard Field by day **164 → 6**. What is left
is inside the floor. A gate that cannot be made to fail is not a gate, which is what `glDeco 0` is for.

Three regressions it found, each of which drew a plausible picture:

- **A wire inside its own building is gone, not dimmed.** The Dynamo's external fire stair is bolted to a wall it is physically inside, and its wind wheel stands on the roof among the crown boxes. The painter's queue lifted both 0.6 tiles in front of their host; a depth buffer compares, the host wins every pixel, and neither was drawn at all. Every one of these paths applies the caller's own lift through `cam.unproj` now.
- **A bake must not repeat what the quad already does.** The wind wheel is raked, and its quad is already `R` by `R · sq`; a texture drawn squashed as well came out at 0.38 of its height with the rim band clipped off its own canvas.
- **Paint on a horizontal surface is not visible from underneath** — and that is the bug rather than the regression. The Solenne's pad markings were painted onto the side of the tower from a street-level seat a long way below the deck. Above the pad the two renderers agree pixel for pixel.

### Is the cloud deck still the same sky? — `__glClouds()`

The fly-through deck is a swarm of small puffs, each a stack of cards, and every card is a radial
gradient and an ellipse fill. On the GPU each card is a quad, depth-tested against the city the
world pass has just written.

⚠ **The deck had never been run by a test at all, and that is why it was the largest unmeasured
thing in the frame.** `drawVolumetricClouds` returns on its first line without `wxField`, `acX`
and `acY`, and not one harness in this repo passed them — `viewRenderSmoke`, `framecost` and every
bench on this page hand over a map, an hour and a heading and no weather field. `npm run
shapes:clouds` measures it headlessly for the first time at **2,757–9,460 canvas calls a frame**,
median 5,386, against a whole city block's 17,400.

⚠ **The whole frame is compared here, unlike `__glFidelity`**, and that is deliberate rather than
sloppy: the deck covers the sky and the sky is most of the frame, so masking it to "the clouds"
would mean deciding where the clouds are, which is the thing under test. The scene is a bare plain
for the same reason — a city in the frame puts the mass, the trim and the lights into a number
that is supposed to be about vapour.

⚠ **And a third render with NO deck is what makes the first number mean anything.** "The two
renderers agree to 0.15%" is also exactly what comes back when the new one draws nothing and the
old one drew very little — which is not hypothetical, it is what the light pass did one section up
before its reach was fixed. `vsNone` is how much the deck is worth at all, and `meanPct` is only
readable beside it.

At 640×360, on a bare plain:

| seat | cards | calls saved | vs the 2-D deck | vs no deck | worst | ms off | ms on |
|---|---|---|---|---|---|---|---|
| cumulus, from below | 382 | 1,389 | 0.21% | 3.47% | 36 | 1.3 | 0.8 |
| cumulus, in the deck | 244 | 1,200 | 0.10% | 7.74% | 18 | 1.6 | 0.8 |
| overcast, in the deck | 296 | 1,438 | 0.20% | 4.77% | 9 | 2.0 | 1.0 |
| storm, alongside | 543 | 1,595 | 0.09% | 2.86% | 18 | 1.7 | 1.2 |
| overcast at night | 296 | 1,438 | 0.23% | 10.39% | 10 | 2.2 | 1.4 |

`cards` is what the GPU actually drew — a zero there with the flag on is the silent failure, and it
is the reason `glLastFrame()` carries the count. `saved` is deterministic and is the number to
compare across days; the milliseconds are not.

### Is the deck in front of the birds? — `__glGooseSky()`

Reported as *"the clouds seem to be appearing in front of the geese"*, and the mechanism is two
lines of GL state in two files. A billboard is deliberately kept out of the depth buffer — see the
⚠ at the top of `gl/billboards.js`, a bush must not punch its own alpha-shaped hole in it — so it
leaves nothing behind for a later pass to sort against, and the deck is exactly that later pass: it
clears **colour only** and tests against the depth the world left, which at a bird's own pixels is
the ground a few hundred tiles behind it. Every card passed. `RENDER_TUNE.glAirDepth` lays the
silhouette of what flies into the buffer in a depth-only prepass ahead of the unchanged colour draw.

⚠ **Reading that is not the same as measuring it**, because the deck also paints a screen-space
haze band and a whiteout flood over the whole frame — both correct, neither depth-testable — and a
screenshot cannot tell one from the other. So the subject is **the birds' own pixels and nothing
else**: the mask comes from a render with the deck switched off, which is the only way to know where
a goose is without asking the thing under test, and `survives` is how many of those pixels still
differ from the same frame with no geese in it once the deck is drawn over them.

⚠ **THE SCENE PICKED THE ANSWER TWICE BEFORE IT STOPPED.** A flock becomes `airborne` at the
instant it leaves the grass, where z is about a hundredth of a tile — so taking the FIRST airborne
moment measured birds standing in a field with no cloud within reach and reported a large fix for a
case it was not testing. Taking the PEAK measured the opposite extreme, a flock well above the
camera with the deck behind it rather than in front, and reported no fix at all. Both are true, both
are one frame of a cycle the player watches all of. Nine moments across the climb, the circuit and
the descent are sampled and the pixels pooled, and the **worst** frame is reported beside the
average, because an average over a whole flight hides the moment somebody takes a screenshot.

| weather | deck base | survives, today | survives, fixed | worst frame | px outside the flock |
|---|---|---|---|---|---|
| clear | 7.47 tiles | 90.4% | 92.9% | 80% → 90% | 0 |
| cloudy | 5.35 | 74.6% | 84.4% | 41% → 72% | 0 |
| rain | 4.67 | 73.7% | 84.1% | 40% → 74% | 0 |
| storm | 5.66 | 76.5% | 83.5% | 44% → 65% | 0 |
| snow | 5.19 | 75.7% | 84.0% | 44% → 69% | 0 |
| ash | 4.07 | 73.8% | 86.8% | 39% → 82% | 0 |
| dust | 3.62 | 71.3% | 84.1% | 37% → 82% | 0 |
| fog | 1.81 | 55.9% | 69.6% | 5% → 51% | 0 |

⚠ **`clear` is the control, not a weak row.** Its deck sits at 7.5 tiles with nothing near a goose,
so a fix that merely deleted cloud wherever a bird was would move it as far as the rest; it moves
2.5 points, which is what says the other rows are cards rather than a wash. ⚠ **`offBirds` must be
0**, and it is the check that makes the headline worth reading — it counts pixels outside the flock
that moved with the flag, and a non-zero there means the change is not confined to what flies.
⚠ **It needs TWO masks and that is not pedantry**: a bird is dark grey against a grey overcast, so
its own body can cover the sky and differ from it by almost nothing — an opaque texel that writes
depth and still scores under the bar. Counting those as "outside the flock" reports a leak into the
sky when what happened was a cloud being removed from behind a bird you can barely see.
⚠ **What is left over is the wash and is correct.** A bird in haze is hazy.

### Is the deck in front of the billboards? — `__glBoardSky()`

Reported as *"clouds appear thru billboards"*, with a shot of a hoarding standing against an
overcast and cloud puffs drawn across the middle of it. It is the goose bug one layer along and the
mechanism is the same two lines of GL state, but the quad is a **building** rather than something
that flies.

`emitFlat`'s `paint` path sends a per-tile sign board to the decal layer rather than into the mesh,
because a board carrying `$name` takes its words off the TILE and a mesh is captured once per MODEL
— there is no single appearance to record. That layer deliberately writes no depth ("a sign is on a
wall, not a wall"), which is right for lettering on a facade and wrong for the one decal that is not
on anything: a roof hoarding stands on its own legs against the sky. `RENDER_TUNE.glBoardDepth` lays
the board's own slab into the buffer in a depth-only prepass ahead of the unchanged colour draw —
the same shape of fix, and for the same reason it is a prepass rather than one raised cutoff.

⚠ **The mask is the fix's own footprint, not "where the building is".** A flock is the whole subject
of its frame; a hoarding is a few hundred pixels of a building that is otherwise mass already on the
depth buffer, so a building-wide mask dilutes the measurement into noise. The footprint is the
pixels that MOVE when the flag flips, and what is asked of each is which way it moved.

⚠ **And "does it match the deck-off frame" is the wrong question, which the first cut asked and
scored the fix at 2.6% for.** The deck is not only cards: it lays a screen-space haze band and a
whiteout flood over the whole frame, and neither of those is depth-testable or should be. A board
the cards no longer cover still does not match a frame drawn with no deck at all — it matches that
board seen through haze. The haze is the same offset in both frames, so it cancels in a comparison
of the two, and the direction is what is left to ask.

| seat | cards | footprint | closer to the board | mean distance from it | px off the city |
|---|---|---|---|---|---|
| cab, overcast | 296 | 1,509 px | 95.7% | 150 → 28 | 0 |
| cab, rain | 296 | 1,928 px | 96.6% | 158 → 37 | 0 |
| low pass, overcast | 296 | 670 px | 96.6% | 164 → 23 | 0 |

⚠ **`offCity` must be 0** — a pixel of open sky in the footprint means the change is not confined to
buildings and the headline is measuring vapour. ⚠ **What is left over is the haze and is correct.**
A board in haze is hazy, which is what the residual ~30 of 765 is.

⚠ **THE SCENE HAS TO STAND TWO TILES AWAY**, and that is not a taste in framing. `detailLayer` drops
a part whose own height projects below its `DETAIL_PX` floor, so the whole derived kit — every
board, canopy, pipe, lamp and neon run — is gone by four tiles out; `glresidue` measured 0 decals at
8, 4, 3 and 2.5 tiles and 8 at 2. A row of frontages at five tiles is a scene with no boards in it,
which reports VACUOUS and reads exactly like the flag doing nothing.

⚠ **AND IT FOUND A SECOND BUG THAT ONLY A DEPTH BUFFER COULD SEE.** The lit frame round a hoarding
was mounted `FACE_EPS` off `y` — the slab's MIDDLE — which was right until `gantry3d` gave the slab
a thickness and moved its painted face forward to `yF`. The frame was then inside the board it is
bolted to. A painter's queue drew it anyway (a later entry at the same lift simply paints over), so
nothing was visibly wrong for as long as nothing wrote depth; the moment the board did, the gold rim
vanished off every hoarding in the city. Measured at 371 quad pairs where the later quad is the
farther one, and visible in the A/B before anything else was.

### Two things a bench in this file cannot see

Both cost most of a day in September 2026, chasing three symptoms a player reported — buildings
changing size, roads blinking between light levels, and frame hitches — none of which any gate in
this repo could reproduce.

⚠ **A STATIC CAMERA HIDES EVERY STALE-CACHE BUG.** The GL vertex buffer is uploaded once and
reused, so a bench that paints the same frame forty times is measuring the one condition where a
cache can never be wrong. `windowKey` — the test for whether that buffer still matches the world —
was built from `gx, gy, bt, bn, flr` while the mesh is built from `fh, h, seed, E`, so a tile whose
SEED changed kept its old geometry with no rebuild, then popped at whatever unrelated moment next
changed the key. Twenty-three of the 173 models are seed-variant, which is why it was specific
buildings and not most of them. Every number in this file was measured standing still, and the bug
only exists while you move.

⚠ **AND A HARNESS THAT PINS THE DIAL CANNOT SEE THE DIAL.** Every timing run here sets
`resFloor: 1` and `perfDS: 0`, for the good reason at the top of this section — a loose dial sheds
resolution exactly where the frame is expensive and gets read as the renderer. But it also switches
OFF the thing that turned out to be the second bug: the 0.1 resolution step had no hysteresis, so a
frame time parked near a boundary resized the canvas back and forth about twice a second, and each
re-render at a different sample density read as the road blinking between light levels. Four
separate headless reproductions came back perfectly flat because the harness had the bug disabled.

**The instrument that did find them reads real frames**: `__glChurnStart()` / `__glChurn()` in the
game console (see `client/game/js/panels/gl/world.js`) reports every building that got built more
than one way while you flew. A clean run is `{ changed: 0 }`, and that is what confirmed the first
fix. When a gate renders a scene somebody wrote down, the scene somebody wrote down is never the
one that breaks.

### The two adaptive dials, and the dither neither was allowed to have — `npm run dials`

`paintWindshield` quantises two moving averages every frame: the canvas resolution to 0.1 steps,
and the Mode-7 ground raster's downscale to whole ones. Rounding a moving average is bistable at
every boundary, so a frame time parked near a step changes the quantised answer about twice a
second and re-renders the scene at a different sample density each time. On lane markings and
kerbs that is the road blinking between light levels, which is how it was reported.

The resolution dial had a deadband. **`PERF_DS` never did**, and it has been inert only because
`drawMode7Floor` returns before the raster whenever `glFloor` is on — which means it is armed on
exactly the machines that fall back to the software floor, and nowhere any bench would look. Both
dials now go through one `deadbandStep`, and the quantiser is passed in as a FUNCTION rather than
as a step size: `Math.round(x * 10) / 10` and `Math.round(x / 0.1) * 0.1` disagree at 0.95, which
is a whole level of resolution at the boundary just under native.

⚠ **Every timing harness on this page pins both dials** (`resFloor: 1`, `perfDS: 0`) for the good
reason given under `__glFrame()` — a loose dial sheds resolution where the frame is expensive and
gets read as the renderer. The cost is that a bug driven BY a dial is invisible to all of them at
once; four headless reproductions of the blinking road came back flat because the harness had the
dial disabled. `scripts/shapes/dials.mjs` is the one thing in the repo that runs them LOOSE.

⚠ **And a deadband test passes for the wrong reason if the trace does not dither.** "The step
changed once" is also what a trace that never went near a boundary produces, so every case computes
the NAIVE answer over the same recorded dial values and reports both. At 26.6 ms the resolution
dial changes 9 times over 230 settled frames and 0 with the band; at 28 ms the downscale changes
17 and 0. A 14 → 48 → 14 ms ramp still walks both dials over their whole range and brings them back.

### MSAA, which had never been a decision — `RENDER_TUNE.glMsaa`

`antialias: true` was written into the context attributes once and never swept. The 2-D canvas
GLASS 2 composites onto has no multisampling at all, so this buys smoother building edges nobody
asked for, at a cost paid over the whole backing store and scaling with resolution rather than with
how much city is in frame. Free on the one discrete card everything here was measured on; an
integrated GPU is precisely where a full-frame fill cost stops being free.

⚠ **It is a context CREATION attribute**, so moving it drops the GL view and rebuilds it — the same
path a resize already takes, one visible hitch and then the new setting. That is also why it must
never become an adaptive dial: a knob that flipped this under load would rebuild the context, the
atlas and the vertex buffer twice a second.

### The sun on the depth buffer — parked at 0, and what it cost to find out

`RENDER_TUNE.glShadow` renders the city a second time from where the sun is, into a depth texture,
and compares per fragment in the shader that was going to shade that fragment anyway. It is the
half a painter's queue could never do: `drawBuildingShadow` lays a footprint hull on z = 0 and
that is the ONLY building shadow GLASS has ever had — nothing shades a neighbour's wall, nothing
shades itself, a setback casts nothing onto the storey below it.

**It defaults to 0 because it does not work yet.** What measures correctly:

| | |
|---|---|
| the light matrix | `npm run gl:shadow` — a point and the place its shadow lands on the ground map to the same texel to **2.2e-16**, over 27 daylight hours and 4 window shapes |
| the depth pass | 2048 square, allocated and rendered; `glLastFrame().shadowSize` says so |
| the night gate | **exactly 0** moved pixels with the sun down, and no texture allocated at all |
| the ground | **0.01%** of non-building pixels move, against 2.6% before the sampler changed |

What is wrong is the one thing that makes it a shading value rather than a mask: **the term ignores
its own strength.** Frames at 0.35 and at 1.0 are bit-identical — 0 pixels differ — while
`getUniform` reads 0.35 and 1.0 back out of the live program, and 93% of building pixels are
shadowed at both. A shadow that cannot be turned down is a mask, and a mask over most of the city
is a black city.

⚠ **What has been ruled out, so a next attempt does not re-run it.** Not the depth pass (skipping
the `drawArrays` changes nothing). Not framebuffer state (skipping the whole render changes
nothing). Not the uniforms (matrix and scalars all read back finite and correct). Not degenerate
normals (`captureModelMesh` over every model at all four facings: 105,216 faces, zero non-finite or
zero-length). And not the non-uniform-control-flow bug — that one was **real**: four `texture()`
calls sat behind a per-fragment early return, which is an implicit-LOD sample in divergent flow and
undefined by the spec. It is fixed with `textureLod` and the symptom outlived it.

The hardware compare sampler WAS part of it. Dropping `COMPARE_REF_TO_TEXTURE` for a plain depth
read and an explicit `step` is what took the ground spill from 2.6% to 0.01% — worth knowing before
reaching for `sampler2DShadow` through ANGLE again.

Kept rather than reverted on the same grounds as `glAO`: the knob is provably inert at 0
(`framecost` is unchanged to the call, 292,585), and the rig is the point — `npm run gl:shadow`
headless, `__glShadow()` in the Modelshop for pixels, cost and the night control.

⚠ **Two cheap checks worth taking from the whole episode.** A result that ignores its own strength
is arithmetic, not tuning — stop reaching for the tuning knobs. And a symptom that survives
skipping the pass which produces its input is not about that pass.

### The shading bevel — `__glBevel()`

Every model here is boxes and drums, so every edge is a hard 90° and there is no surface anywhere on
a building turned part-way toward the light. That is most of what the material note means by "a
highlight on a flat box is not a highlight". Real corners carry a chamfer, and the bright line down
that chamfer is in every photograph of a building ever taken.

It is **normals only** — not one vertex moves, so `gl:mesh` still agrees face-for-face with the shape
each building collides as, the occluder hull is untouched, and the face budget does not change at
all (38,464 before and after). A real inset chamfer is about five times the faces and breaks the
first of those. The distance from a fragment to its own face's edges cannot be derived in the
fragment — a face arrives as loose triangles — so it is computed once per model in `faceEdges` and
carried as a vec4, which interpolates exactly because the field is linear.

Measured, wall pixels moved: **cab noon 12.3 / 16.1 / 24.0%** at widths 0.01 / 0.02 / 0.04, **air
afternoon 24.0 / 26.3 / 31.6%**, off-building ~0, cost inside the run-to-run spread (one run reads
it *faster* with the term on). Ships at `glBevel: 0.02`.

⚠ **It was correct, monotonic, free and very nearly invisible first.** Everything a normal does here
reaches a wall through `lit`, whose only consumers are two overlay alphas — so a full 45° chamfer
moved 1.1% of a frame by a mean of 3 of 255. That is word for word what the sun's shadow did, one
term along, and the fix is the same one: apply the key-term delta to `base` directly. Signed, unlike
the shadow, because an edge turned toward the light has to brighten.

⚠ **And `faceEdges` accepts only true rectangles**, which it did not at first. A quad whose vertices
each sit on *some* edge of the bounding box passes a trapezoid and a diagonal sliver, and a sliver
inscribes a box many times its own area — so the chamfer lands nowhere near the geometry. The gate's
independent area invariant put the worst face at 94% wrong. 32,555 of 37,880 quads qualify; the rest
are raked, tapered and diagonal faces, and they simply get no bevel.

### Screen-space occlusion — `__glSsao()`

The half the other two occlusion terms cannot see. `glAO` is a height above the ground and
`glBakedAo` is sampled against a model's **own** solid at capture time, so both stop at the edge of
the building they belong to — and a city is largely gaps between *different* buildings. The baked
pass could not have answered it either: which neighbours are near a face depends on where the camera
is, so it could not live in the per-model memo that makes it affordable.

It costs a depth **prepass** — one more draw of a buffer that is already resident, the same thing the
sun's shadow does — plus two full-screen passes. No matrix inverse: `clip.w` *is* the camera-forward
distance in this projection, so a depth sample inverts with one divide and five scalars off
`projMatrix`. `npm run gl:ssao` round-trips that against the real matrix at nine cameras including
pitch (worst 3.2e-12 tiles).

Measured, wall pixels moved at strength 0.5: **dense street 44.5%, one building on open ground
11.5%**, air 29.9%, darker 100% at every seat, off-building ~0 in daylight, cost inside the spread.
That pair is the measurement — a term that moved both equally would be a vignette, not occlusion.
Ships at `glSsao: 0.5`.

⚠ **Its first run reported 55% of moved pixels going darker and 16% of the OFF-BUILDING frame
moving.** Occlusion can only ever be 100% darker and may only touch mass, so both were impossible —
and neither points anywhere near the cause, which was `depthMask(false)` left set by the full-screen
passes. Everything drawn afterwards — the city, the ground, every sprite — wrote no depth at all.
Those two columns are in the bench because nothing else would have caught it.

### A float target, and the thing it found out — `__glHdr()`

Every pass in GLASS 2 rendered into the default framebuffer at eight bits a channel, so a neon sign,
a lit window, the sun's highlight and the wall wash all resolved into 0..1 and clipped. `glHdr`
renders the whole GL frame into an RGBA16F buffer instead — MSAA resolved with a blit, not dropped —
and grades it once at the end.

**The finding is worth more than the feature.** `peak()` on the resolved buffer says the city's
brightest pixel was **1.000 at noon and 1.016 at night, with 0.01% of the frame over 1.0**. Every
shader here was written against an 8-bit target and saturates by construction, so the headroom was
real, correct and *empty* — and a bright-pass at 1.0 found nothing, at every strength, in every
scene. That is the third time this session a feature has been wired, gated and inert, and the first
where the cause was the renderer rather than the wiring.

⚠ **Lowering the threshold is not the fix, and only the picture said so.** At 0.72 the bloom came
back — on the **road markings**, which in a dark street are the palest thing in frame and are not
lights. A bloom that cannot tell a neon sign from painted tarmac is worse than no bloom. The
emitters are pushed past white instead (`EMISSIVE_GAIN`, on the additive sprite batch only, where
the composite clamp means a glow already at 1.0 still resolves to 1.0), and the threshold means
what it says again: **peak 3.005 at night, 4.86% of the frame over 1.0**, and the glow lands on lit
frontages.

⚠ **It is not free, and the `bloom 0` row is where the cost shows.** A glow that was *below* 1.0 is
genuinely brighter now — 3.3% of a night frame at the shipping defaults. That is a deliberate look
change riding inside a plumbing one, and it is the row to watch if it ever needs backing out.

⚠ **The tone curve ships at 0.** At 0.25 it moves **36% of a night frame and 55% of a noon one** —
by a wide margin the largest visual change anything here makes, and all of it re-grading surfaces
that were already the colour somebody chose. `glHdr` buys the headroom and the bloom; `glTonemap`
decides how much of the filmic curve lands, and at 0 the composite is exactly the clamp the 8-bit
buffer already did. Turn it up by eye against the real city, the way the wall-wash cuts were made.

Cost is inside the run-to-run spread at every seat. One earlier reading showed +6 ms at an aerial
seat and three further runs did not reproduce it — the standing warning about this harness.

### Hardware coverage

`glCapabilities()` in the console answers "will this machine run it", from a throwaway context it
releases immediately. GLASS 2 fails safe at every point it can fail — no WebGL2, a lost context, a
shader that will not compile, a texture page the device cannot hold — but "it turned itself off" is
not a bug report, and this is the difference.

What the pass actually asks for: **8 vertex attributes** (position, normal, colour, uv, wall ramp,
alpha, flat, haze jitter) against a WebGL2 guarantee of 16, and **13 varying components** against a
guarantee of 60. Neither is close.

⚠ **The texture page is the one that can bite.** WebGL2 guarantees only `MAX_TEXTURE_SIZE ≥ 2048`,
and every surface in the city at once — 283 palettes, wall and roof each — wants **2048×4096** at
`texRes: 2`. On a device at the floor that upload is an `INVALID_VALUE` and nothing else: no throw,
no warning, a city wearing a black texture. `buildAtlas` takes the device limit now and refuses a
page that will not fit, which drops the frame to flat palette colours with one warning naming the
limit. A typical frame is nowhere near it — twenty surfaces is a 256×512 page — so the refusal only
ever fires in a pathological view on a floor-spec machine.

The packing got squarer on the way past: a square grid of TALL cells makes a page twice as high as
it is wide, which is the shape most likely to cross a limit on one axis while wasting half the
other. Solving for `cols·cw ≈ rows·ch` costs one square root and brings the `texRes: 1` worst case
to 2048×2048, which fits everywhere.

⚠ **What is still untested is other hardware.** Every measurement in this file was taken on one
machine with a discrete NVIDIA card. The failure paths are correct by construction and the limits
are checked against the standard rather than against this GPU, but "falls back correctly" and
"is fast on an integrated GPU" are different claims and only the first one has been shown. If GLASS
2 ever measures SLOWER somewhere, the first knob to try is `antialias` in `createGLView`: the 2-D
canvas has no MSAA, so the GL path is buying smoother edges nobody asked for at full-frame cost.

### Does it touch the ground? No — 0.02%

`__glTerrain()` answers the question that arrives naturally the first time somebody flies with the
flag on: the picture changed, so everything in the picture falls under suspicion, and "the terrain
looks wrong" is the report. The Mode-7 floor is painted before the blit and never suppressed, so it
should be untouched — and it is, to **0.02% mean over 307,729 ground pixels**, with 0.04% of them
differing by more than 16/255. The buildings in the same frame differ by 3.78%.

The split is the whole value. The building mask comes from a 2-D pair with and without buildings,
and everything outside it is ground; then the same frame is compared flag-off against flag-on and
the two halves are reported separately. *Ground differing* and *buildings differing* are completely
different findings, and a whole-frame number tells them apart not at all.

### What stands on the ground

⚠ **A painter's queue hides things by painting over them**, so the moment GLASS 2 takes the walls
the 2-D queue has nothing to sort a bush, a tree, a lamp post or a pedestrian against. Those are all
screen-space billboards at a tile's ground point, so `groundHidden` probes that point against the
occluder field the frame already built, and a tall building hides what stands behind it.

⚠ **AND THE HOLE THIS SECTION USED TO DESCRIBE DOES NOT EXIST.** It said a wood behind a row of
one-storey warehouses still drew through them, and blamed `OCC_SHRINK` for covering too thin a band
of screen. Both halves were wrong, and both were written from a screenshot rather than a
measurement. Setting the shrink to zero changes nothing — 442 probes, 0 hits either way — because
the field is not what was missing: at that range the trees stand on ground that projects ABOVE the
sheds' rooflines, so they were never occluded to begin with. Held against a building's own
silhouette with the clock frozen, a wood behind it accounts for **nothing**: 1,030 badly-differing
pixels with the trees present, 1,187 with them removed. The difference inside a silhouette is the
ordinary 1% renderer gap, not scatter coming through.

The lesson is the cheap one: a rendering difference you can see in a screenshot is a hypothesis, and
this codebase has a harness for turning those into numbers. Two of them were built this week.

## Forking an arm into something editable

The answer to "can I edit this building?" for the 407 models that are code. The arm itself can't
be edited, but its captured **mass** can be turned back into an authored document, and then you
can add shapes to it, move them, retexture them and save. **Make editable**, on any code arm.

**A fork keeps the arm's trim (`armTrim`).** Capture only sees mass: the neon, the shutters, the
lamps, the cranes and the lettering are 14,800 lines of code with loops and branches on the camera
and the clock, and there's no data form to read them back into. So the fork doesn't try. It draws
its own mass and then runs the arm with `MASS_OFF`, which is the split every GLASS 2 frame already
makes. It looks like the arm until you change it. What you move is the mass; the arm's trim stays
where the arm put it, so turn **armTrim** off (the checkbox under the palette) once you've authored
the trim worth keeping, and the model owes the arm nothing.

What the mass carries, so a fork matches the arm box for box:

- **`seed`** on a box: its texture seed as an offset from the tile's, as the arm passed it.
- **`mapAligned`** on a box: the arm draws it at yaw 0 whichever way the building faces, rather
  than turning it with the entrance. This was the "one entrance facing" finding that ended the
  first port: the arms weren't drawing a different building per facing, they were leaving most
  boxes square to the map while the port turned them all. `shapeTurns` draws the arm facing east
  and says which box did which.
- **`front`** on any segment: mass the arm draws only while the entrance faces the camera.
- **`skin`** on a drum (`chrome`, `glass`, `flat`, `facets`), and `capSkin` on its lid: the shading
  the arm gave it. The house factories label themselves (`litStyle`'s `recipe`), and a closure that
  answers from the light dot alone is recorded facet by facet.
- the arm's hand-placed **`ARM_DETAIL`** list, as the model's own `detail`, and its record's `noKit`,
  `trade` and `signWorks`.

⚠ **Still lost:** per-face palettes (capture records one per box), barrel roofs (below), and any
scalar that depends on both footprint and height. The editor has no card for `detail` yet, so a
fork's detail list is edited in its file.

⚠ **Authored barrel roofs draw at zero width.** `compilePart` renames every `hw` to `hwRaw`, a
barrel's too, and every renderer reads a barrel's `V(s.hw)`. Four models are affected (Compost
Mentis, Paws for Thought, Shelf Life, The Penny Drops; the last has `roof: false` under its barrel,
so it has no lid at all). Fixing the rename turns those roofs on and buries three kit parts on the
two warehouses inside the new arches (`anchored` goes 14 to 17), so it waits for a decision. It also
blocks every barrel-roofed arm from porting.

**It keeps the arm's key and stands in for it.** The first cut gave the fork its own id and bound
it to a name nothing carried, which was safe and useless — you edited a model no tile resolved to,
while the building in the game went on drawing the arm. So the fork claims the key and the arm is
kept in `LEGACY_MODELS`, exactly as a port's is: **`RENDER_TUNE.legacyArms` puts the whole city
back on the hand-written arms with one flag.**

It writes `replaces`, not `portedFrom`, and the difference is the whole point. `portedFrom` claims
*this draws the same building as the arm*, and `scripts/shapes/modeldiff.mjs` re-measures that on
every push. A fork does not draw the same building — capture drops the adornments and a facing — so
claiming it would be claiming something false and the port gate would rightly fail the push.
`replaces` says *this is deliberately a different building, drawn instead of the arm*; it is not
diffed, and `shapes:smoke` names every stand-in on every push so an override is never a surprise.

Of the 407 arms, 385 can be expressed; the other 22 have a scalar on a mixed basis and the fork
refuses them by name rather than producing a wrong building. The inversion is
[client/shared/model-port.js](../../client/shared/model-port.js), shared with
`scripts/shapes/autoport.mjs` so the tool and the build cannot disagree about what a port is.

## The four mass kinds

`box`, `drum`, `barrel` and `sawtooth` — every mass primitive the renderer has.

⚠ A barrel's `archH` defaults to the **footprint** basis, not the height one. Its rise is
proportional to its span; tagging it `h` would make a wide shed grow a taller arch when
somebody adds a storey.

⚠ A barrel's `base` is a real authored colour, not one derived from `pal`. It is the one
colour the LOD renderer cannot work out from a palette key — the capture records it for
exactly that reason — so deriving it would quietly repaint every roof.

A barrel's and a sawtooth's **top is derived** (`z0` plus the rise) rather than authored,
which keeps bounds, framing, LOD ranking and the cage uniform across all four kinds instead
of two of them being special cases everywhere.

Adding them moved the port survey: **138 of 172 arms are now expressible**, up from 129, and
the only remaining reason an arm cannot be expressed is entrance-face-only mass.

## The four detail kinds that make a wall a wall

The detail vocabulary started as twelve kinds that are all **bolted to** a wall — a pipe, a vent,
an AC box, a cable, a board. Hang forty of them on a flat box and you still have a flat box: none
of them changes the silhouette, and none of them gives the facade any depth. Four kinds do, and
they are the ones to reach for when a model looks like a boxy excuse for a building:

| kind | what it is | the part it is not |
|---|---|---|
| `windowBay` | surround, glazing, shadowed head, lit sill, optional bars and transom | not a painted rectangle |
| `canopy` | a slab cantilevered over the storey below, authored soffit colour, optional strip light | not `balcony`, whose underside comes off the wall palette |
| `signGantry` | a billboard standing on its own legs | not `signBoard`, which is flat on a wall |
| `bladePanel` | a sign slab hung proud, with a visible edge return | not `neonBlade` — see below |
| `pilaster` | a rank of `n` vertical fins standing proud of a frontage, at `step` pitch, from the plinth to the crown | not `parapet`, which bands a building across |

⚠ **`pilaster` is the one that makes a facade a facade.** `cap` gathers each fin into a stepped
capital (art deco) and `glow` runs a lit line up it (the neon skyline); `glowFrom` shortens that run
to the fin's crown, which is what a 1930s tower does with its verticals. One part draws all of it,
because a rhythm means nothing at a count of one and every fin would otherwise be a claim on the
kit's budget. The light is a stroke and the fin is geometry: a glowing FACE would be a mesh quad per
fin per building, so the geometry is rationed and the part that reads at range is nearly free.

⚠ **`depth` on a `windowBay` is how far the frame STANDS PROUD, never how far the glass is set
back.** A recess is not drawable here at any price: nothing can cut a hole in a wall, so glazing
behind the wall plane is behind a solid quad. On the 2-D painter it sorts behind the *whole* wall
(mean depth, measured at the wall's centre) so it survives only on the camera-facing half of the
facade; on GLASS 2 the depth buffer occludes it correctly and it is gone from every angle. A
surround standing proud reads as the same thing — at an oblique view you see the inside of the far
jamb, which is the cue a reveal actually gives — and is true in both renderers. Measured while
getting this wrong: six of ten windows invisible, and which six changed as the camera swung.

⚠ **A part bolted to a wall needs a `lift`, and projecting outward is not protection.** Same
mean-depth sort: a slab attached near the far end of a long facade sorts behind the whole facade.
`lift` biases the painter only — the mesh is pushed before it — so it costs GLASS 2 nothing.

⚠ **Prefer `bladePanel` over `neonBlade` for anything hung on a building.** `neonBlade`'s
half-width is in SCREEN PIXELS (clamped 2–9), so it keeps a constant thickness however you move,
never foreshortens, and reads as a sticker floating in front of the wall. It is also cheaper to
replace than to keep: it sets `shadowBlur`, and swapping Voltage's two blades for two panels made
the whole 16-frame `framecost` baseline **1.5% cheaper**.

### The bug under all the blades

`neonBlade` painted its label **mirrored, unconditionally** — every blade, every heading, every
distance. The quad it hands `drawSurfaceText` is built from a screen-space perpendicular
`nx = -uy/len * wpx`; a blade is upright, so `uy` is always negative and `nx` therefore always
positive, and the corner passed as *top-left* was always the one on the right. `_bladeSign`
defaults a blade's label to the building's own name, so this was most of the lettering in
Coldwater, reversed. It survived because the no-label fallback rungs are symmetrical, and because
a mirrored word at a hundred metres still reads as a word — it is legible from a truck cab, which
is where it was finally reported.

`signBoard` had the sibling of it: `color` filled the board **and** was handed over as the ink, and
`solid` lettering is deliberately flat with no white core and no halo, so a labelled board painted
its own words in its own colour and read as a blank rectangle. `ink` is now its own field and
defaults to whichever of dark/bone can actually be read against the board.

## Neon pictures

`neonArt` mounts a picture bent in neon flat on a wall, named from `NEON_ART` in `windshield.js`.
`z` is its centre, `half` and `hh` its half-extents, and the artwork keeps its own aspect inside
them. The glass is a baked canvas mapped onto the wall the way sign lettering is, so it gets the
same fit, depth and bloom. The two stand-off rails behind it are metal and go in the mesh.

Jolene's strokes are in `client/shared/neon-art.js`, traced off the owner's own sign rather than
drawn by hand, so change it by retracing it, not by editing numbers.

The Cherry Pit's three (`cherrypit`, `livegirls`, `xxx`) are bent by hand in
`client/shared/neon-signs.js`, with tube capitals drawn along each stroke's centreline. They add
three fields to the artwork:

| field | on | what it does |
|---|---|---|
| `grp` | a run | the circuit it is on |
| `seq` | the artwork | the flasher: `{ on: [grp…], ms }` frames played in a loop off the wall clock, staggered by the building's seed |
| `dead` | a run | glass that never lights (the cherry's stem and lower curve, after its room description) |
| `glass` | the artwork | draws unlit tubes by day as pale glass rather than dark paint |

A run whose circuit is off is drawn as unlit glass, not left out. Each frame is baked once and
kept, so a flasher costs its frame count in textures and nothing per frame after that. Flashing
only happens at night: by day every tube is unlit and the sign is one texture.

⚠ **A bake with a script word in it is thrown away when the loaded font count changes.** The
sign caches are emptied when `loadNeonFaces` lands the faces and this one wasn't, so a sign baked
on the first frames kept the fallback hand. `document.fonts.check` can't stand in for it: it
answers true for a family that hasn't been added to the set yet.

## The searchlight, and the one adornment that leaves the building

`skyBeam` is the twelfth adornment kind and the first whose geometry is not on the building at all:
a shaft of light off a roof deck, sweeping. A destination nightclub has one instead of a bigger
sign — you can see it from the far side of the basin and you cannot read it, so the only way to
find out what it is is to go.

| field | what it is |
|---|---|
| `z` | the deck the lamp stands on |
| `len` | how far the shaft carries, in storeys |
| `r` / `spread` | half-width at the lamp, and the multiple of that at the far end |
| `at` / `sweep` | centre bearing in the MODEL's own frame, and the half-angle it swings through |
| `tilt` | elevation off the horizontal |
| `period` | one full there-and-back, in ms |
| `rgb` / `s` | the colour, and the lamp glow at the foot |

⚠ **It is `lightBeam`, and its first cut was a STROKE — which is the whole lesson.** A stroke has a
length in the world and a width in SCREEN PIXELS, so a beam drawn as one is the same thickness from
the next street and from ten tiles up, and the only way to make it fade is to cut it into pieces and
step each one down. That is the exact reasoning `lightBeam`'s own header sets out for the beacon,
and it applied here word for word: the defect was reported as *"the spotlights are just lines"*.

A cone of light is a line of GLOWS whose radius grows along it, the widths are in TILES, and the
sprite layer draws them additively and depth-tested — so the club's own drum cuts its beam per pixel
instead of an all-or-nothing probe. **Nothing new was written for it.** The primitive had existed
since the beacon was built; reaching for a stroke was reaching past it.

⚠ **It is the lighthouse's beam at a third of the width.** The beacon leaves its lantern 0.31 of a
tile across and opens to 1.36 over a 6.6-tile throw, because it is a sea light and its whole job is
to be seen from the water. A rooftop searchlight is a smaller instrument pointed up — see `r`,
`spread` and `len` in voltage.json.

⚠ **Its duty is 1, the only cycle in the motion layer that never parks.** Everything else there is
mostly idle, because what makes a crane read as machinery is that it stops; a searchlight that
stopped for twenty seconds reads as broken. `RENDER_TUNE.motion` 0 still pins it at `at` — a beam
standing still, never a beam deleted — and `scripts/shapes/moving.mjs` gates both halves.

⚠ **It is night-only, and `moving.mjs` had to be told.** A searchlight at noon is a lamp nobody can
see, so it draws nothing in daylight; that gate's sweep runs at `night: 0` because machinery works
in daylight, and `AT_NIGHT` is the per-entry exception rather than a change to all of them.

⚠ **And it starts outside its own lamp**, which is the beacon's note and a depth-buffer fact rather
than a nicety: a node rooted ON the deck is half inside real geometry, and the buffer takes that
half — a beam coming out of a dark notch the shape of its own housing.

⚠ **A sprite can declare itself a moving part now, and that is what the rewrite cost.**
`scripts/shapes/moving.mjs` hashed `canvasResidue`'s default return, which is COUNTS — and every
entry in it passed by luck, because a slewing crane's own backface culling changes how many quads
survive. A `lightBeam` cone's node count is a property of the CONE, so it is the same number at
every bearing: the beams swept perfectly and the gate reported ONE POSE. `pushLight` takes a `tag`
the way `emitWire` and `emitDecoFill` already did, the digest hashes POSITIONS, and it hashes only
the parts carrying `MOTION_TAG` — a building drifts smoke, strikes an arc, breathes a vat and pulses
a beacon on clocks that are not this flag.

## Chrome, and the family that was missing

`ty_hf_chrome` and its neighbours live in `PLAIN_WALL`, whose own comment is exact about what they
are — a seamless clad panel, flat fill, no coursing, "the difference between chrome and pale stone".
Pale stone's opposite is not a mirror: that row is `metal: 0.00` with no environment term, so a
building faced in it reads as pale render at any RGB, and nothing in the city had ever actually
looked like polished metal.

`CHROME_WALL` is the family that does. The texture carries the WORLD the panel is reflecting — sky
above, ground below, a hard dark line where they meet — because the specular lobe cannot say it: a
lobe needs an eye and a texture has none. ⚠ **It tiles, and that is the look rather than a
compromise**: a mirrored curtain wall is a grid of panels each holding its own copy of the skyline,
and the joints are what make the repeat read as panels instead of banding. ⚠ **Its `bump` is near
zero for `lattice`'s reason and not because chrome is smooth** — the relief term reads the albedo's
own gradient as geometry, and this albedo's biggest gradient by far is the horizon line.

⚠ **A new family rather than a retune of `PLAIN_WALL`.** That set carries 40 keys — every soffit,
painted kerb, kiosk flank, lighthouse shell and crane body in the game — so giving it a horizon ramp
and `metal: 0.88` would turn every painted kerb in Coldwater into polished steel to get two
buildings right.

`FROST_WALL` grew the same way and for the same reason. It held exactly one key for as long as it
existed, which made it a coolant tank rather than a material; etched glass is what a nightclub's
dance hall and a couture vitrine are lit through, and neither of those is a vat.

## Authoring versus the derived kit

`RENDER_TUNE.derivedKit` generates windows, a riser, roof plant and a ground floor for the **127
models nobody has hand-authored trim for**, off each building's own captured shape. Read the section
in [building-shapes.md](../../docs/reference/building-shapes.md) before changing it — particularly
why the style axis is the palette rather than the archetype, and why the three wall arms are out.

**It raises the floor; it does not reach the ceiling.** The kit is one rule applied to 127 buildings
sight-unseen, so it is deliberately conservative: it will never place the thing that makes a
particular building *that* building. Voltage is the counter-example and the reason this tool exists
— a deliberate five-mass composition with its signage on real structure, which no derivation would
have produced. The honest division of labour is that the kit stops anything reading as a bare box,
and authoring in the Modelshop is how a building becomes worth looking at.

⚠ **A model with an `ARM_DETAIL` entry or an authored `detail` list never sees the kit** — those 46
keep their own trim, which is the intended precedence and also the reason a spot-check of
`type:office`/`type:power`/`type:warehouse` shows no change at all. Pick a subject off the derived
list before concluding the kit does nothing.

## Textures

In GLASS the **palette key IS the surface**: `draw3DBoxAt` takes one surface argument and
`wallTexMixed` derives both the colour and the material generator from it. (The `seed` beside
it does not reach the texture at all.) So there is no separate texture layer to expose —
choosing a palette is choosing a surface.

Click a swatch, on the model or on any segment, and the picker opens: **283 keys grouped by
their material** — brick, glass, corrugated metal, art-deco limestone, and thirteen more. The
grouping and the swatches come from `wallPaletteInfo()`, so the tool holds no second copy of
those sets. A key that is not in the table turns amber rather than silently rendering grey.

## Where a model appears

`bind` decides whether a model is ever seen, and it was the last field you had to hand-edit.
It is also the easiest thing in the format to get wrong, so it is now a picker over the real
targets with their real tile counts — served from `content/zones` — and it says out loud when
a binding reaches nothing:

- *"3 tiles would draw this model"*
- *"reaches nothing — all 3 of its tiles are named, and a name beats a type"*
- *"reaches nothing — a hand-written luxtower arm already claims this name"*
- *"reaches nothing — no building in the world carries this name"*

That first warning is the worked example describing its own defect. **Bind by NAME**: 408 of
the 416 building tiles carry one, and a name beats a type.

⚠ `portedFrom` and `pixdiff` are deliberately NOT editable here. They are a claim that a
model was measured against the arm it replaced, and `autoport` writes them after measuring.
A text box would let somebody assert a port that never happened.

## Saving, exporting, importing

**Save** writes the file and rewrites the bake. **Export** downloads the model as JSON.
**Import** replaces the open model from a `.json` file — validated with the same
`validateModel()` the server and the bake run, before it lands, so a file from anywhere else
cannot put the editor into a state the build would reject. An import is one undo step.

## Undo

Whole-document snapshots rather than per-operation inverses: a model is a few kilobytes, the
operations are varied, and sixteen hand-written inverses are sixteen chances to be subtly wrong.

⚠ **The snapshot pushed is the state BEFORE the edit.** A form field mutates the document and
then calls back, so snapshotting at that moment captures the very change you are undoing — which
makes Ctrl+Z restore what you already have and look broken. A per-file baseline holds the state
as of the last entry; a push stores that and then advances it.

A drag is **one** step, not sixty: pushes coalesce by kind within a short window.

## Buildings and vehicles

The browser groups by family, and the first signal is the codebase's own: the arms are already
namespaced by the place that owns them (`asc_`, `trm_`, `sw_`, `dw_`), which sorts 52 models
for free. A prefix earns a group by having members, so a new region groups itself.

The browser lists only the building models the live map draws. A model only a stored building on
`map_set_aside` draws is tagged **stored**, and one no tile reaches is tagged **unused** (mostly type
defaults whose every tile has its own named model; a new building of that type still gets one).
Both are behind the **stored & unused** tick, which is remembered per browser. `/api/bindables`
sends the (type, name) pair of every outside tile on both maps, and the browser resolves each
the way `modelFor` does, named model first.

**A vehicle is edited as parameters, never as mass.** An aircraft or a truck is a face list from
`aircraftFaces` painted by `drawAircraftModel` — a second renderer, wired up here as
`renderVehiclePreview`. There is no capture for it and no geometry to author, but the mesh is
*generated* from a row of plain numbers, so the row is what the tool edits.

The four trucks had one until their builder was retired (2026-11-11). They are mesh files now (`mesh_truck_<type>.json`), and a truck subject opens its file in the mesh editor, or its edition's file for a `~e2076` subject. After saving a stock truck, run `node scripts/shapes/meshes.mjs --fingerprint`, or the gate goes red on the change. The five fixed-wing classes (`prop`, `gunship`, `heavy`, `locust`,
`divebomber`) still have their `fw_*` rows, but since 2026-09-24 they are DRAWN from mesh files
(`mesh_<id>.json`, which `aircraftFaces` answers before the fixed-wing builder), so editing a row
no longer changes the exterior. The rows stay because every fixed-wing interior
(`client/shared/interior-*.js`) is built from its row's hull and glass. The Mayfly, the Cub, both
helicopters and the wreck are meshes with no row at all, and the panel says so instead of showing
an empty form. **They must never be given a row**: a file that changes nothing is worse than no
file.

⚠ **The five fixed-wing mesh files are generated**, by `scripts/shapes/fw-meshes/build.mjs`, and
re-running it overwrites any Modelshop edit to them. The stretch of hull carrying the flight-deck
glass (Mule, Leviathan) and the canopy bubble with the rings under it (Reaper, Shrike, Locust) are
lifted from the old builder face for face, because `scripts/shapes/cockpit-*.mjs` holds each
interior against the exterior glass to 1e-6. Change an `fw_*` row and re-run the generator, or the
outside and the inside drift apart. The Leviathan's visor is a mesh part on the `noseVisor`
channel, which windshield.js now feeds to mesh animations.

Rows live in `content/vehicle_models/<kind>_<id>.json` and are baked by `npm run vehicles:bake`
into `client/shared/vehicle-models.js`, which is what aircraft3d.js imports. Same shape as the
building models and for the same reasons — the renderer runs in a browser, there is no build step,
and a mesh is built on the hot path.

Three things worth knowing before you touch it:

- ⚠ **A change busts the mesh cache, and has to.** `aircraftFaces` memoises on
  cls+detail+armed+variant and nothing in that key says which parameters built it, so without the
  flush the first build of a class wins for the session and every slider after it does nothing.
- ⚠ **A fixed-wing file is the RESOLVED row, not a patch over `FW_DEFAULT`.** The code table
  spread the defaults into each class; a file that did the same could not tell you a Warthog's
  span, only that it differs. `FW_DEFAULT` stays in aircraft3d.js as the starting point for a new
  class and the fallback for a class with no row.
- ⚠ **The schema can only say a value is JSON.** A string where a number belongs is legal JSON and
  reaches the mesh builder as `NaN`, which paints nothing and throws nothing — the same failure
  the adornments had. So `shapes:smoke` builds every authored vehicle and fails on one non-finite
  vertex.
- ⚠ **The sun argument is a shape, `{elev, dir, night}`, not a direction.** The lamp alpha comes
  off `sun.night`, so a plausible `{x,y,z}` makes that alpha NaN and throws
  `addColorStop … could not be parsed as a color` in a browser while passing every headless gate.
  That's how it shipped broken; `vehicleRenderSmoke()` now fails on any NaN reaching the canvas.

The move from code tables to content changed no geometry: all fourteen meshes are byte-identical
to the ones that shipped before it, which is the check to re-run if this is ever refactored again.

⚠ **`fh` and `h` are derived, never set.** They were two sliders, which meant the preview could
show a footprint and a storey stack the game never produces. `buildingScaleFor()` in windshield.js
is the sim's own formula — `BUILDING_FOOT` plus the per-tile jitter, and floors x `FLOOR_Z` — and
the tool asks it. **Floors** is the control, because floors is what the world actually authors.

⚠ **And selecting a model sets floors to what the game draws it at.** It sat at a fixed 6 for every
model, so a one-storey deck previewed six times too tall and a 21-storey tower at under a third of
its height. `/api/bindables` now carries, per name and per type, the commonest `floorsFor(type,
flags.floors)` over the tiles that model reaches — the same resolution the renderer uses — and the
slider jumps to it on select; moving it by hand still overrides. Only EXTERIOR tiles vote: interior
rooms carry the building's name and type with no `floors`, and left in they outvoted the marina's
one facade (2 against its authored 9). A type drawn only on named tiles counts those. A model with
no tile in the world falls back to `floorsFor(type)`.

## The Item Forge: a carried thing from a description

`/item-forge.html` (Items, in the Models group). Write an item's name and the description players will read, and a
local model drafts two things: a **model recipe**, the thing built from the same primitives the hand-written item
models use (a lathe profile, a box, a cylinder, an ellipsoid, a rod; `client/shared/item-recipe.js`), and **what it
is**: its class, size and condition. The description is the item's text word for word, so it is what the model
builds from: the tape, the rust and the stain in it should show up as colour or a small part.

- **The model never writes a number the game balances on.** Weight, value, damage and what food or drink restores
  come from the tables in `tools/modelshop/item-forge.mjs`, by class, size and condition. Change the dropdowns and
  the item file is worked out again.
- **The preview is the card studio** (`card-photo.js archiPhoto`), the renderer the gear bag shows items in, from
  four looks. It can't shoot from behind.
- **Refine** under the preview: type a change ("make the jaw open", "more rust on the handle") and the model gets
  the draft as it stands, hand edits included, and sends the whole thing back with that change. Each draft, refine
  and hand edit is a step in the list above the box, and Undo (or Ctrl+Z outside a text box) goes back one.
- **Everything is editable.** Fix a part in the recipe and press Redraw; edit the item file by hand. Redraw also
  sets the thing on the floor and centres it, so the model never has to.
- **Save** writes `content/item_models/<id>.json` and `content/items/item_<id>.json` and re-bakes
  `client/shared/item-recipes.js`. It refuses to replace either file unless Replace is ticked. Then run
  `npm run content:import` to put the item in your local database. An item file `item_<id>` draws
  `content/item_models/<id>.json`: `buildItemModel(b, '<id>')` finds the recipe after the hand-written shapes.
- **Setup:** install Ollama (ollama.com) and `ollama pull qwen2.5-coder:7b`, which fits an 8 GB card. Another model
  works: pick it in the page, or set `FORGE_MODEL`. `OLLAMA_URL` points it elsewhere.
- `npm run items:bake` re-bakes by hand after editing a recipe file; `scripts/shapes/itembake.mjs` (a
  `shapes:smoke` gate) fails a stale bake, an invalid recipe or one that draws nothing.

Only the card studio draws item models so far. ROOM's held items and the dropped-item props don't read them yet.

## The Rink Lab: Cluster Puck's players on the figure

`/rink-lab.html` draws the rink's players as the close-up figure on the rink's own rig
([docs/proposals/cluster-puck-players-v2.md](../../docs/proposals/cluster-puck-players-v2.md), phase 0).
It runs the rink's sim on the page and hangs the man you pick on his 21 joints with
[rink/figure-rig.js](../../client/game/js/panels/rink/figure-rig.js), the rig drawn over him in red with
the stick in orange, so you can see whether the figure lands where the rig puts him. Its code is in
[rink-lab.js](rink-lab.js).

- **Scene:** a game with its director, a man knocked flat, or one action forced on a man standing still
  in the middle of the ice (every shot, check, punch and goalie save the rig knows), replayed.
- **Man**, **level** (`hd` or `lite`), **everyone** (every man on the ice as the figure), and **rig** to
  hide the lines.
- **Arena** draws the same world with the game's own arena renderer and broadcast camera, the skaters as
  figures while **figure** is ticked (phase 1, `RINK_FIGURES.on`). From the console, `__rink.W.cam.mode =
  'closeup'` with `__rink.W.cam.focus` set to a man brings the camera in on him. Drag to orbit, wheel to zoom; `?scene=slap&man=3` opens on one.
- **The status line** says whether each hand is on the stick, which way round each grips it, and how far
  each wrist is turned on its forearm.
- **Reference** stands a 3-D reference from the Reference page (`tools/mesh-gen/out`) beside him at his
  height, turned his way: **turn** for a mesh that faces another way, **mirror** for one who shoots the other
  way, **over him** to lay it over him half see-through. `?ref=<name>&turn=90&mirror=1` opens with one.
- He wears his club's kit and the gear, and holds the figure's stick (drawn in tan), which keeps the rig's
  blade and swings the butt to where a player carries it. The gate,
  [rink-figure-rig.mjs](../../scripts/shapes/rink-figure-rig.mjs), checks the sums.

## The Clip Lab: a person's animation, by hand

`/clip-lab.html` edits any clip people play: attacks, idles, sitting, walks, captured ones
([docs/proposals/clip-lab.md](../../docs/proposals/clip-lab.md)). An edit is a layer over the clip
the game has, so the clip underneath is never lost. Its code and notes are in [clip-lab.js](clip-lab.js).

- **Open a clip** by typing its name in the box at the top. `?clip=atkSwing` opens one directly.
- **Pose it** by dragging a joint. A hand or the head pulls its limb after it. Dragging the hips moves
  the body over its planted feet, and dragging a planted foot moves where it stands. The joint sliders
  do the same by numbers. The first change on a one-shot clip puts a bare key at each end, so your
  change eases in and out.
- **Keys** are the diamonds. Drag one to move it. *Tension* 1 stops at the pose and below 0 goes
  through it fast. *Copy*, *paste*, *mirror* and *clear* work on this layer's pose at the playhead.
- **Marks** are the red pointers on an attack: `load`, `contact`, `recover`. Drag one and the motion
  either side stretches. The clock line says where contact is now and where it was in the code. The
  blow lands at the new time in the game too.
- **Layers** each have a strength. 0 is the clip as it was, 2 is twice as much.
- **A stretch smear** draws the arm or leg long on the one drawing before the blow (filled in on the
  strip of drawings). *See it* takes you there. It only shows with Comic on.
- **Comic** is how much of Comic's own wind-up and overshoot goes on top of yours. Turn it down when
  you've keyed a wind-up, or there'll be two.
- **As in game** plays the clip through what the game does to it, with somebody to hit at a distance
  you set. *Without the edit* shows the clip as the code has it.
- **A walk** can only be edited from the waist up. How far it travels is worked out from its legs.
- **Keys:** space plays, `,` and `.` go a drawing at a time, `[` and `]` go from key to key, K adds a
  key, Delete takes one out, Ctrl+Z and Ctrl+Y undo and redo, Ctrl+S saves.

**Save** checks the edit and bakes the whole library before it writes anything, then writes
`content/actor_clips/<clip>.json` and `actor-clip-edits.js`. Commit both. The game shows it after a
reload. Saving with every layer, mark and smear taken out deletes the file. If somebody has changed
the code under an edit since it was saved, the Lab and its gate
([clip-lab.mjs](../../scripts/shapes/clip-lab.mjs)) say so.

## The Pose Lab: Deadball's clips

`/pose-lab.html` keys the clips the 3-D ballpark's players move by
([docs/proposals/deadball-glass2.md](../../docs/proposals/deadball-glass2.md), Phase 2). It loads
the library from `content/animation_clips/` and plays the clip on screen on a skinned player in
the real park ([gl/ballpark.js](../../client/game/js/panels/gl/ballpark.js)), standing where his
role stands, with a cast round him as stills. Its code and notes are in
[pose-lab.js](pose-lab.js).

- **The clip:** its id, role, duration (changing it stretches every key, event, plant and root
  key with it), whether it loops, whether it goes through an end without stopping (*moving*, for a
  clip played out of or into another), and a note. Events, plants and the root are JSON lists,
  checked as you type; a plant may say how long its foot takes going on and off its spot (`ease`).
- **A clip that travels** has a root: where its frame has got to, `{ "t", "at": [x, z], "yaw" }`
  keys in the frame it started in, with the keys posed in that moving frame. It carries the
  player across the park as it plays, a loop lap after lap and back to the start after a base
  path, and the camera goes with him. Under it the Lab says how far the clip goes and how fast. A
  travelling clip with no place of its own starts a step out of the box, facing first.
- **The keys:** pick one in the list, on the timeline or with the arrow keys. *+ at playhead*
  adds a key in the pose the clip has there, *pose from playhead* gives the selected key that
  pose, and *copy* puts a copy halfway to the next key. A key's tension runs from -1 (through it
  fast, as at a release) to 1 (stopping at it).
- **The pose:** every field of the rig's pose language for the selected key, in feet in his own
  frame (x his left, y up, z his front) and degrees. A field left unticked takes the solver's own,
  which is what most keys want for knees, elbows, hands and toes; ticking one starts it where the
  solver had it, so nothing jumps. An ankle is on the ground (`[x, z]`) or in the air
  (`[x, y, z]`). Under it, the key's joints against what a body can do.
- **Looking:** drag to orbit, the wheel to zoom, or one of the broadcast's own shots.
  *Left-handed* plays it in a mirror, as the game plays a left-hander, and *his way* plays it at
  the low or the high end of every trait, which is where `anim-smoke` plays every clip too.
- **A reference frame:** load or drop a picture of the real motion over the view and set how much
  shows through, its size and its place. It stays in the browser.
- **A new clip** starts from its role's still, as a copy of the clip on screen, or for a pitcher
  from the look-dev's six-frame delivery, the blocking the plan says a session starts from. That
  one's follow-through bends the elbow past its limit, so it starts with one thing to fix.

⚠ **Save can't write a clip the build refuses.** `PUT /api/clips` hands the clip to `planSave` in
[bake-clips.mjs](../../scripts/shapes/bake-clips.mjs), which checks it with the schema the bake
uses and bakes the whole library with it in place before anything is written; only then do the
clip's file and `diamond/clips.js` go to disk, so there's nothing to roll back. The file comes out
of `formatClip`, the format every clip is in, so a save is a diff of what changed, and
`anim-smoke` holds the library to that. What the schema can't see is the motion between the keys:
run `node scripts/shapes/anim-smoke.mjs` before pushing a clip, and `diamond-smoke` too if the
director plays it.

## What it is

The editor for **GLASS** building models. GLASS — Geometry, Lights, Aircraft, Streets &
Structures — is the renderer in
[client/game/js/panels/windshield.js](../../client/game/js/panels/windshield.js): CPU only,
a plain 2D canvas, no WebGL, faces queued and flushed back-to-front because there is no
depth buffer. Every building in the flight sim and the truck cab is one of its ~172 model
arms, and until this tool the only way to look at one was to fly to it.

## The one rule

**It imports the real renderer.** Every picture on the page comes out of
`renderModelPreview()`, a named entry into the same `drawTypeModel` the sim calls — the
same seam as `shapeRenderSmoke` and `viewRenderSmoke`. There is no preview renderer here
to disagree with the game about wall texture, night lighting, face order or glow. That is
the property the tool is worth anything for, and it is why the server is little more than
a static file server: it owns no geometry, no palette and no camera.

It draws no terrain, no sky pass, no traffic and no weather. One model on a flat ground
plane, so the thing you are looking at is the thing you are editing.

## `__street()` — the model beside its neighbours

The viewport answers *is this building right*. It cannot answer *does this STREET look
good*, and that is a different question with a different answer: what you are judging
there is what a row of particular buildings does beside each other, at a height a player's
eye is actually at.

Every bench in this repo builds a **synthetic** city — `__glFrame`'s density sweep,
`__glLeak`'s wall of warehouses, `__glBench`'s terrace. That is right for a measurement
(`__glFrame`'s own ⚠ records a hand-picked scene costing three wrong conclusions in a row)
and useless for a design review, because a city of `bt: 'shop'` tiles has no Meridian
across the junction from your new shopfront. So [street.js](street.js) paints the **real
world**, at a grid coordinate, from a cab or a cockpit:

```js
__street({ at: 'In Hock We Trust' })                     // stand in the road outside a named building
__street({ x: 911, y: 909, heading: 112, eyeH: 0.34 })   // look east down Marrow Street
__street({ x: 916, y: 909, heading: 180, hour: 2 })      // the same frontage after dark
__street({ x: 916, y: 909, heading: 180, off: { y: -0.4 } })
__street({ at: 'Layers', seat: 'air' })                  // 73-tile window, cockpit height
__streetHide()
```

`at` finds the building by name, stands one tile off it **on the side its entrance faces**
and points back at it — the only place a frontage is the thing you see. `seat` is `cab`
(the truck: eye 0.12, 33-tile window), `street` or `air`. `eyeH` lifts the eye for a 3/4
view of a whole terrace; `off` is where you stand *inside* the centre tile, because a
fractional `y` would miss every cell and paint an empty world.

⚠ **The cells are the baked snapshot, not a second derivation.**
**Setting a room up in the Lab:** `?admin=1` opens the arrange mode's staff side (B, or Arrange): drag, turn, add from the Furniture menu (every furniture item in `content/items`), remove, and Save writes this room's `content/furniture` files directly ([room-files.mjs](room-files.mjs), `GET /api/room-lab/catalog` and `POST /api/room-lab/arrange`), refusing the whole Save if a file changed since the room was read. Review with `git diff`; `npm run content:import` puts it in your local database. See [home-stage.md](../../docs/proposals/home-stage.md).

**Rooms that aren't in the game yet** go in `tools/modelshop/drafts/<name>.json`: `zones`, `maps` and `furniture` as their content files would have them, and `cells` for the street outside. The server adds every draft to the Room Lab's rooms, and nothing else reads the folder. Restart the server after changing one. `scripts/content/blackdamp-rooms.mjs` writes the first.

The Room Lab (`/room-lab.html`) walks any room in `content/` in GLASS, as the game does, with no server (it ran the Room Stage until the Stage was deleted on 2026-12-08). It opens the street on foot at the building's tile off the baked world below, hands it the building's rooms off the files (`/api/building-rooms`), and gives it the room as the server's `room_view` would. The commands the view sends come to the page (`net.js` `setHarnessConnection`): a doorway is answered with the room past it, the arrange mode's Save writes `content/`, and anything else is logged. A room that isn't on a building's walk isn't drawn, as in the game. `?zone=` and `?hour=` set what it opens; `?turned=1` opens every Cachet so its chem lab stands in the room, and `?lab=standard|refined|pristine` draws every lab at that grade. `__labPieces()` lists where each piece stands, and `__snap(name, { at, yaw, pitch })` writes a frame through `/api/shot` from anywhere in the room (it waits two frames, so a hidden pane, which runs none, never answers). A room on a building's walk comes with its doorways and the rooms past them, from the same `buildingView` the roomstage plugin sends (docs/proposals/building-stage.md), and `__labVia(zone)` steps through a doorway as the server would. The zones are read once, on the first such room, so restart the Modelshop to see an edited building.

`client/game/flightsim-world.json` is written by `buildFlightSnapshot`, which calls the same
`deriveSurfaceCell` a live flight streams to the cockpit — and that sharing exists precisely
because the bake once kept its own copy and drifted twice, silently losing 144 street tiles
and then every park feature. A third copy here would be the same mistake a third time. The
cost is that the file is only as fresh as the last `npm run snapshot:flight`, so a building
renamed or re-typed in `content/` since then still answers to its old name. `cells` patches
that for one render — `{ cells: { '917,910': { bn: 'Cash & Carrion' } } }` — and cannot
reach the file.

⚠ **It is a picture, never a measurement.** No clock is frozen, no dial is pinned, no
resolution is forced, because all three change what you are looking at. Nothing here should
grow a number to compare across days; that is what the benches in `glbench.js` are for, and
they are deliberately a different file.

### ⚠ The one place it is now the OTHER renderer

The rule above was written when GLASS 1 was the renderer. The viewport is still GLASS 1 —
`renderModelPreview()` draws to a 2-D canvas — and since 2026-09-09 the game defaults to
GLASS 2. Everything about the model is still shared, which is what the rule is for; but
one thing is not, and it is visible.

**A 2-D canvas cannot map a texture through a perspective divide.** `drawTexQuadPersp`
fakes it by cutting a face into cells small enough that affine is right within one, and
the shipped budget stops at six pixels of residual warp — measured as the cost-neutral
point for a renderer drawing a whole skyline. Standing at the foot of a tower, six pixels
is a window grid that visibly bows and steps. On the GPU the divide is per pixel and free,
so **the game does not have this and the preview did**: an author looking at a facade from
the pavement was the only person in the project who could see it.

So `renderModelPreview` takes its own budget — `PREVIEW_TEXQ`, 1.5px capped at K96 — while
`RENDER_TUNE.texqPx` / `.texqMaxK` / `.texqCells` keep the shipped defaults for the
fallback path. Measured over five models at 790×870: free at the distances the tool
actually orbits at (1.78 ms/model against 2.42 shipped), 8.1 ms against 3.0 nose-on, and
the displaced-pixel count against a converged reference roughly halved — office 3.8% →
2.4%, civic 4.7% → 2.4%, bank 9.2% → 4.7%, and exactly 0 → 0 at orbit distance, where
there was nothing to fix.

⚠ **Do not "improve" it by raising K further.** Past about K96 the picture gets worse, and
it looks like it is getting better until you measure it — every cell is a clipped,
antialiased blit, and once a cell is a pixel wide its two seams are most of it. On the bank:
0.4px/K400 scores 5.5% and 0.2px/K800 scores 9.2%, as far from the truth as doing nothing
was, with mean luminance climbing 27.41 → 27.95 as background bleeds through the seams. A
reference render taken at an enormous K is therefore not a reference — the first cut of
this measurement used one, and it scored the fix as worse than the bug.

**The honest check is still the GL toggle.** Press it: the mass comes back
perspective-correct because a GPU is drawing it, which is what the player gets.

## `__tagSheet()` — the graffiti, at the size it is baked

The sibling of `__street` for the one adornment a street cannot show you. A throw-up is a
couple of dozen pixels on a shopfront, and everything being decided about it — is the word
legible, does the cloud read as overspray or as a badge, is the outline a keyline or a
casing — is decided at the size it is **baked**, not at the size it is drawn.

```js
__tagSheet()                                       // the house word list, three schemes, by day
__tagSheet({ night: 1, colour: '#5fd0ff' })
__tagSheet({ words: ['COLDWATER LIES'], scale: 1 })  // a player's own can, unshrunk
__tagSheet({ faces: true })                        // one row per throw-up letterform
__tagSheet({ face: 'sharp' })                      // every throw-up in one letterform
__tagSheetHide()
```

⚠ **It is the real bake, not a preview of one.** `tagArtwork` is `bakeTagText` with the
style runs left out, so what lands on the sheet is the canvas the decal layer uploads —
there is no second painter here to disagree with the wall.

⚠ **And the sheet is the colour of a wall, not of a page.** Paint is judged against what it
is sprayed on: on white every outline looks heavy and every cloud looks weak. The first cut
of the bake was tuned on a light background and shipped an outline at 0.185 of a cell —
twelve pixels, six of them eating inward on a stem about ten wide — so every piece came out
as black letters on a coloured pill. It looked like a sticker, and it looked fine on white.

## What it shows

- Every model from `shapeModelRegistry()`, named and by `building_type`.
- **Cockpit and Cab presets.** The cab one matters: `ADORN_NEAR` detail exists for a driver
  at eye height 0 and a cockpit almost never sees it, so authoring only from a cockpit is
  exactly how near-tier detail ships broken.
- Orbit, distance, eye height, floors, seed, night, entrance facing, and the shape cage.
- **Framing is derived from the model**, not set by hand — a shopfront and a 2.9× tower
  cannot share one camera, and an author should not spend the session dragging sliders.
- **At other scales** — the model at the three scales the affine decomposition is solved
  from plus the one it is verified against. This is what "affine in `fh` and `h`" looks
  like, and it catches a scaling mistake before the bake warns about it.
- **The cage the cold open gets** — `shapeWireList(m, 9)`, which today is only discoverable
  by running `shapes:bake` and reading a diff. If the gap-filling rule left your tower
  headless, you see it here.
- Constant-term warnings, seed variance, affine error, and adornment cost in gradients and
  blurs — the last is what stops a model that costs 40 gradients reaching a skyline.

## Orbit is heading, and pitch is eye height

**The heading is the azimuth and the pitch is real.** GLASS grew a pitch term (below), so the
orbit is a proper one: middle-drag left and right goes round, up and down goes over the roof and
under the belly, and the camera is *aimed* at the subject rather than the picture being slid back
into frame beneath it.

⚠ **A vertical drag moves on a SPHERE, never up a line.** Raising the eye while holding the
distance is a crane: the camera climbs and the subject stays as far away in plan, so it flattens
and slides instead of turning under you. The orbit holds the *radius* about the subject's own
mid-height, and `aimAtModel()` solves the pitch that points at it — `panY` stays 0.

What that replaced is worth knowing, because it explains the shape of the older code. With a fixed
horizontal optical axis the only way to look down was to raise the eye and then shift the horizon
by hand, so the viewport carried two workarounds: a ceiling on the arc (a high eye *sheared* the
model instead of turning it) and a floor under the camera distance (which read as the camera being
inside a long rig). Both are gone. The only limits left are that the arc stops a degree short of
the poles — at the pole every heading projects the same picture, so dragging through it flips the
model end for end — and a numerical floor under the depth distance.

⚠ **The eye may go below the ground**, which is right for a model viewer and is the one place this
camera is deliberately not the sim's: in the game the floor under the eye height is what stops the
terrain collapsing.

## Spin

The turntable, and two rules it learned the hard way. **The heading comes from the clock**, not
from a per-frame counter — otherwise the speed is whatever frame rate the model happens to render
at, and a shopfront spins several times faster than Halcyon. And **it does not ride
`requestAnimationFrame` alone**: rAF stops being delivered whenever the page is not being
composited (a background tab, an occluded window), and the spin then stops dead with the button
still lit, which is indistinguishable from it being broken. A timer runs beside it and whichever
arrives first advances the frame.



There is no pitch term in this projection at all: `proj` puts a point at
`horizonY + depth · (EH − wz) / f`. Tipping the view down **is** raising the eye, and that
is true of the cockpit and the cab as much as it is here. A preview with its own pitch
matrix would be showing you a camera the game does not have. So the model is parked `dist`
tiles straight ahead and orbiting walks the heading around it.

## Why its own server, beside the Studio rather than inside it

Same argument [scripts/dev.mjs](../../scripts/dev.mjs) makes about the Studio: no database
in the process, validation on the request path, nothing that could stall the game server's
tick loop. Separate from the Studio because the Studio's client is a top-down 2-D tile
editor with zero imports and this one must `import` windshield.js as a module — a different
serving story and a different module graph.

The one route the Studio does not have is a static passthrough for `client/**`, because the
browser resolves windshield's own relative imports itself. It is an **allowlist of
directories**, not a root, so `content/`, `server/`, `plugins/` and the git tree are
unreachable by construction rather than by a filter somebody has to remember to update.

## Phases

1. **The inspector** — built. Look at any model, at any scale, from either seat.
2. **Authored models, read path** — built. See below.
3. **The differ** — built. See below.
4. **The editor** — built. See below.
5. **The port** — 144 of 407 arms ported with `--trim` (2026-11-03). See below.

## The port: why it does not happen (phase 5)

```bash
npm run models:survey     # the measurement below, re-run from the live registry
```

[scripts/shapes/autoport.mjs](../../scripts/shapes/autoport.mjs) generates an authored model
from an arm's own capture — no human re-measures anything, the affine triples are just read
back out as plain numbers. It works. What it produces is then measured against the arm it came
from, and that is where the port stops:

```
172 hand-written arms
  129 can be EXPRESSED as authored boxes and drums
   43 cannot: 30 entrance-face-only mass, 12 barrel roofs, 1 sawtooth

  of the 129, at the CAPTURE conditions the port is:
     79  byte-identical to the arm
     50  already different (drum shading and per-box texture seeds are not captured)

  and of those 79 exact ones, how many stop matching when you change:
      0  the footprint or storey height   <- the affine basis holds perfectly
     10  the tile seed                    <- capture freezes ONE seed
     79  the entrance facing              <- capture freezes ONE facing
     69  adornments back on               <- capture drops every one

  0 arms port faithfully.
```

**The blocker is facing, and it is every single one.** Capture runs the arm once, at the
canonical entrance `E = [0,1]`, and an authored model reproduces that shape rotated. The control
experiment settles what that means: the **arms differ from the shipping `drawModelLOD` renderer
in all 258 cases tested** at non-canonical facings — so an arm is *not* a pure rotation of its own
capture. The LOD lives with that because it only takes over at distance and is explicitly an
approximation. A port replaces the arm at *every* distance, including from the truck cab at arm's
length, so the same approximation is not acceptable.

Three things would have to change before a port is worth attempting again, and each is real
design rather than effort:

1. **Capture would have to record all four facings** (or the schema would need facing-conditional
   geometry), because 79 of 79 otherwise-exact ports fail on this alone.
2. **Adornments would have to survive capture** — they no-op under `SHAPE_SINK` by design, and 69
   of 79 arms lose something visible. Recovering them means reading the arm's source, which is the
   hand-port of 145 arms this whole design existed to avoid.
3. **Per-box texture seeds and drum style functions would have to be recorded**, which is what the
   50 "already different at capture" arms are.

Two things this exercise did establish, both worth keeping:

- **The affine basis is exactly right.** Zero of the 79 exact ports break when the footprint or the
  storey height changes. The hardest-looking part of the format is the part that works.
- **The differ earned its keep.** Without it, 129 auto-generated models would have looked
  plausible in the tool and shipped as quietly downgraded buildings. It refused all of them, and
  named the axis.

The arms stay as code. That is the outcome, not a shortfall — and it is now a measurement anybody
can re-run in a second rather than an opinion.

### Porting the mass and keeping the trim (`--trim`, 2026-11-03)

```bash
node scripts/shapes/autoport.mjs --survey --trim        # the measurement below
node scripts/shapes/autoport.mjs --survey --trim -w     # write the faithful ones
```

**144 are written** (2026-11-03), each with `portedFrom`, `armTrim` and its measured `pixdiff`. Three
more passed and were held back: `blade_shop`, `gun_shop` and `casino` carry `ARM_DETAIL` parts that
float 0.06 off their wall. That's true in the game today, but `anchored` only checks an authored
model's detail, so porting them fails it; fix the parts and the port will differ from the arm, so
it's a decision. The GLASS 2 mesh over all 488 models was 130,689 faces before and after.

Two things a port moved, both noise: the shape snapshot (`building-shapes.js`) picks a different one
of two equal slabs on 17 models, because the arm's tie was broken by float noise and the port's by
order; and The Stores' iron drum, which the arm meshes without a palette on its first build (it reads
the leftover `SHAPE_PAL`), meshes with its own every time.

All three blockers above turned out smaller than they read. Adornments don't have to survive
capture: a `--trim` port keeps the arm drawing everything but mass (see *Forking an arm*). The
facing failure was boxes the arm leaves at yaw 0 while the port turned them (`mapAligned`). Seeds
and drum skins are now recorded. With the cameras unchanged and a second test added (the GLASS 2
mesh at all four facings, `meshDiff` in modeldiff.mjs, because the 48 cameras never draw the near
tier where the kit lives):

```
407 hand-written arms
  385 can be EXPRESSED (22 have a mixed-basis scalar)

  of the 385, at the CAPTURE conditions the port is:
    234  byte-identical to the arm
    151  already different: 110 are Coliseum tiles, the rest barrel roofs,
         per-face palettes and drum skins the arm builds itself

  and of those 234 exact ones, how many stop matching when you change:
      4  the footprint or storey height
     20  the tile seed
     13  the entrance facing
      0  adornments back on

  59 more pass every camera and mesh differently in GLASS 2

  147 arms within 1% at all 48 cameras, meshing the same: would be ported
```

What's next, in order of what it unlocks: the barrel `hw` bug (every barrel-roofed arm, and four
authored models drawn without their roofs today), per-face palettes on a captured box, then the
Coliseum, whose 110 tiles are a case of their own. A port written with `-w` carries `portedFrom`
and `armTrim`, so modeldiff's `--ported` gate holds it to the arm on every push, mesh included.

## Editing (phase 4)

Pick an authored model and the right-hand rail becomes a form: every segment and adornment as
a card, with add, duplicate, reorder and remove, and a **New** box that creates a model and its
file in one go. Click a piece in the 3-D view to select its card; drag it to move it on the
ground. Save writes the file and rewrites the bake.

**The form is generated from the schema, never written per field.** A field added to
`SEG_SCHEMA` is editable immediately, and one that is not in the schema cannot be typed in by
accident — the property the Studio gets from the tag catalog, for the same reason.

Three things worth knowing.

**The preview is live because the editor compiles in the browser** — with `compileModel()` from
[client/shared/building-model-schema.js](../../client/shared/building-model-schema.js), the same
function `models:bake` runs. That module sits in `client/shared` precisely because three
processes read it (the bake, `shapes:smoke`, and this editor), which is the same reason
`tagCatalog.js` lives there. A second compile in the tool is how an editor starts drawing
something the build will not.

⚠ **Every edit makes a NEW record rather than patching one.** `shapeForModel` caches captured
geometry in a WeakMap keyed on object identity, so mutating in place would leave the cage, the
bake preview, the roof readout and the scale strip all showing the shape from before your edit —
which looks exactly like the edit not working.

⚠ **A save that the build would reject is rolled back.** Validation runs before the write, but a
**bind collision is a property of the collection** and invisible to a single document — so the
file is written, the directory is re-baked, and if the bake fails the write is undone and the
answer says `rolledBack`. Leaving the file and refusing the bake reads as the honest state and
is not: it leaves the repo broken by a tool whose whole promise is that it cannot author
something the push gate rejects.

**Drag moves on the ground plane only.** Size, height and yaw stay in the numeric fields
deliberately — a perspective view with no depth cue makes those a guess, and the fields are
exact. The drag is for roughing out where a piece sits; the numbers are the truth, which is why
they update as you drag.

**Saving does not update the running game.** The renderer imports the baked module at load, so
the sim shows your change after a client reload. The Modelshop preview is live regardless.

## Authoring a model (phase 2)

One JSON file per model under `content/building_models/`, then:

```bash
npm run models:bake     # → client/shared/building-models.js, which the renderer imports
```

[content/building_models/foundry.json](../../content/building_models/foundry.json) is the
worked example. The schema, and the reasoning behind each rule, is
[client/shared/building-model-schema.js](../../client/shared/building-model-schema.js).

An author writes plain numbers in tile units at a fixed basis (`fh` 0.4, `h` 1 — the pair
the capture itself solves at) and tags each field with what it scales against; the affine
`[a·fh + b·h + c]` triple is derived by the bake. Field names are the drawing primitive's
own argument names, so the file reads against `draw3DBoxAt` and `drawFacetDrum` with no
translation. **Boxes and drums only** for now — barrel roofs and sawtooth monitors take a
local frame and three authored colour arrays respectively, and neither blocks authoring a
building.

**It plugs in at `modelFor`, which is why nothing else changed.** An authored model is an
ordinary model record whose `type` is `'authored'`, and `drawAuthoredModel` draws it
through the *real* primitives — so `SHAPE_SINK` captures it exactly as it captures a code
arm, and CFIT collision, the truck obstruction probe, ground shadows, occlusion hulls, the
distance LOD and the cold open's skyline all read it with no change of their own. The
foundry appeared in the cold open's bake the moment it existed, and nobody wired that up.

### ⚠ Bind by NAME. A type bind draws on almost nothing.

`modelFor` prefers a building's **name** over its **type**, and **408 of the 416 building tiles
in Coldwater carry a name**. So `{ by: 'type', … }` only reaches the eight nameless ones — and in
practice not even those, because their types already have arms.

The worked example demonstrates this by being caught by it: `foundry.json` binds to
`type:foundry`, whose three tiles are all named (*The Forge*, *The Foundry* ×2) and all have
hand-written arms of their own, so **it is not reached by any tile today**. Every other gate here
reported it as perfectly healthy. `shapes:smoke` now prints the unreached binding on every push:

```
0/1 authored binding(s) are reached by at least one tile
  — NOT reached: type:foundry (a name on the tile beats a type bind)
```

It is a warning rather than an error, because authoring a model before placing its tiles is a
reasonable order to work in. And there is a real conclusion behind it: **no building in Coldwater
today would be improved by an authored model** without overriding a hand-made arm, which is the
same thing the port measurement says from the other direction. The authored format is for
buildings that do not exist yet.

⚠ **A hand-written arm always wins.** The registry merge is `??=`: a file cannot silently
replace one of the 145 code arms. `shapes:smoke` reports a shadowed binding rather than
letting it be inert and mysterious.

## Does it draw the same picture? (phase 3)

Porting a hand-written arm to data is only safe if you can show the replacement draws what the
arm drew, and 145 arms cannot be reviewed by eye 145 times.

```bash
npm run models:diff -- type:foundry named:thefoundry   # compare any two
npm run models:diff -- --ported                        # every ported model vs its arm
npm run models:diff -- --determinism                   # every model, rendered twice
```

⚠ **It is not a pixel diff, and it is not named one.** A pixel comparison in node needs a native
canvas dependency and a build toolchain in CI, for a codebase whose premise is no build step. So
[scripts/shapes/modeldiff.mjs](../../scripts/shapes/modeldiff.mjs) compares **drawing operations**
instead: the model is rendered against a recording context (`captureModelTrace`) and the two
recordings are compared, across 48 cameras — day and night, four facings, three scales, two seeds.
Dependency-free, exact rather than thresholded, and sensitive to things a small pixel diff misses.

The cost, stated once: **it over-reports.** Two paths drawn in a different order make the same
picture and a different trace. That is the safe direction for a gate — a false alarm costs a look,
a false pass ships a worse building — but a non-zero distance is a *question*, not a verdict.

**The Difference panel answers the question, in real pixels.** A browser has a real canvas, so it
renders both models at the camera you are currently looking through, subtracts them, and shows the
difference amplified ×6 (an unamplified delta of four or five levels is invisible on a dark
building, and that is exactly the size of mistake a port makes). All 173 models compare against
themselves at 0.000%, which is what makes a non-zero reading mean something.

### Porting an arm

Add `portedFrom` to the authored file, naming the arm's `case` label. That claim changes the merge
rule — the authored model now **overrides** the arm rather than deferring to it — and

- the arm is kept, in `LEGACY_MODELS`, so `models:diff --ported` re-checks the claim on every push
  for as long as the arm exists, rather than once when somebody made it;
- `RENDER_TUNE.legacyArms = 1` puts every ported building back on its hand-written arm, so a bad
  port is one flag in prod rather than a revert of the file everything else is also editing. It
  reaches CFIT collision too, not just the picture;
- `pixdiff` records the tolerance that was accepted, so a later regression is a diff on a number.

**Delete the arm in a later commit, deliberately, once the port has flown.**

## Verification

`npm run client:smoke` parses this client (⚠ the backtick-in-a-template-literal rule bites
hardest in form-building code). `npm run shapes:smoke` covers the models themselves and owns
seven gates on the authored half: schema errors, a stale `models:bake`, a binding shadowed by a
code arm, the two adornment lists agreeing, every adornment reaching the camera at a **finite**
position, every model rendering **identically twice**, and every `portedFrom` claim still holding.

Determinism is the precondition for all of it — a model that draws differently on a second
identical render cannot be diffed, so a port could never be proved. It is worth having on its own
too: a `Math.random` or a real-clock read in an arm would make that building different every frame
and nothing else here would notice, because the capture harness holds `now` fixed and never runs
one model twice at the same camera.

That last one exists because of the bug it was written for. The dispatch table read the world
position off the wrong object, so every adornment projected at `NaN`. Nothing threw: the
guards in those helpers are all `if (p.f <= 0.1) return`, and `NaN <= 0.1` is false, so each
sailed past its own bailout and painted at NaN coordinates — which a canvas draws as nothing
at all, with no error. The model rendered perfectly with its neon, beacons and mast silently
missing, and it had already reached the committed skyline bake that way.

### Does a street with its feed down look like one? — `__glPower()` / `__powerShot()`

The power sim has produced scattered per-building blackouts since it shipped — a severe storm faults
individual junction boxes offline, and an EMP takes the lot — and until 2026-09-21 the buildings
never read it. `npm run gl:power` proves the mechanism headlessly (a blackout takes every light to
0, keeps the lettering, leaves the ironwork standing) and it cannot see the picture, because every
harness in the repo installs a GL hook that answers null and never reaches a draw call. This is the
picture.

`__glPower()` paints one night street five ways — the grid up, browning out, dark, dark on an
emergency circuit, and never wired at all — and reports how much of the BUILDINGS moved, masked
against a render with no buildings in it. Measured on a 640×360 cab seat at 23:00, 9,312 wall px:

| state | % of wall moved | mean | worst |
|---|---|---|---|
| control (lit twice) | 0 | — | 0 |
| brownout | 8.0 | 7.4 | 59 |
| dark | 21.6 | 7.0 | 62 |
| emergency | 25.3 | 5.9 | 62 |
| off-grid | **0** | — | 0 |
| emergency vs dark | 10.2 | 6.8 | 37 |

At 13:00 every one of them collapses to the control, which is the design rather than a weak result:
the day bake is shared by every grid state on purpose, because a building with its feed down looks
exactly like its neighbours at noon.

⚠ **THE SCENE MUST CARRY PLAIN TYPE BUILDINGS AS WELL AS NAMED ONES, AND A FIRST CUT CARRIED ONLY
NAMED ONES.** A named model binds its own arm and PAINTS ITS OWN FACADE, so the shared biome wall
texture — which is where the lit window grid lives, and the grid is most of what a blackout takes
away — is never reached at all. On a street of landmarks, `dark` and `emergency` came back byte
identical at 90.8% and worst 60, which reads exactly like the emergency bake not being wired up.
With plain `bt` buildings in the same scene the pair separates by 2,670 px. The named half still
earns its place: it is the only half carrying neon, blades and lettering, which is the other thing a
blackout has to take out.

⚠ **AND THE EMERGENCY PAIR IS COMPARED TO EACH OTHER, NEVER TO THE LIT STREET.** An emergency
circuit is a small thing beside a blackout, so against `lit` both land on the same figure to a tenth
of a per cent and the row says nothing about whether the stairwell is drawn. The feature is the
difference between two dark streets.

⚠ **AND THE CLOCK IS SETTLED, THEN FROZEN.** `fadeLights` ramps over ELAPSED time, so under a clock
that never advances no light ever reaches its slot and every state comes back identical — a
correctly wired feature looking exactly like one that is switched off. Same trap, in the same words,
as the one recorded on `settleFade`.

`__powerShot({state, hour})` paints one of them at 900×500 and leaves it on the canvas, bottom
right, because "does a blacked-out block read as a blacked-out block" is not a percentage. It is the
sibling of `__glSeaShot` and exists for the same reason. What it should show: the lit windows, the
signage and the glows gone, and the buildings still standing — a dark city, not a deleted one. The
emergency state adds one cold vertical line per facade, which is the stair lit at every landing and
the one thing a battery is there for.

The Bestiary (`/bestiary.html`; `npm run bestiary` starts the Modelshop and opens it, and so does the Modelshop's Creatures workspace) draws every enemy in `content/enemies` to ROOM's standard in gl/room-renderer.js (the Room Stage's renderer, kept for the labs): the people as the close-up figure with a settled look, gear built on its bones and limbs drawn out where the description asks (`stretchRows`), and everything else from the beast kit (`client/game/js/panels/gl/beast-kit.js`: lofts, tubes, superquadrics, membranes and fur tufts, comic-lit and inked). The recipes are `client/game/js/panels/gl/bestiary.js`, which the Archideck trading cards also shoot every enemy from (`card-photo.js`); `/api/enemies` serves the names and descriptions. `?id=` opens one, `?mode=lineup` stands them all at true size in rows by kind, and `__best.draw()` renders a frame on demand. It's a concept: only the gutter hound ships, through `gl/beast-looks.js`, which the Room Stage reads.

The Tree Lab (`/tree-lab.html`, in the Models workspace) draws the park trees (`client/game/js/panels/gl/tree-kit.js`) and the desert plants (`gl/cactus-kit.js`, `?kind=desert` for all of them) on a lawn or sand with the layer GLASS draws them with (`gl/park-trees.js`), in a wind you set: its strength, where it comes from, how many trees, the near or the far level, the night and the comic line. `?wind=0.4&dir=270&n=5&lod=0&comic=1` opens on a setting, `__trees.at(t)` holds the clock at t seconds, and `__trees.shot(name)` writes a frame through `/api/shot`. `node scripts/shapes/park-trees.mjs` is its gate. See [park-trees.md](../../docs/proposals/park-trees.md).

The Bird Lab (`/bird-lab.html`, in the Models workspace) plays the close-up birds with the layer GLASS draws them with. `?sp=goose&clip=graze` opens on one, and the clip `day` runs a whole flock through its habits. `__birds.sheet(name, sp, clip)` writes a contact sheet through `/api/shot`. For a bird in the real city, `__birdClose({ sp: 'goose', near: 0.08, name: 'x' })` on the main page finds a flock and photographs it. `__glStarlingLand({ ax, ay })` films a starling party landing and feeding there, and `__glStarlingFeed()` checks the feeding shader against its JavaScript. `walk` sends somebody in to frighten the party, `spat: true` films the next squabble, and `__glStarlingScare()` measures a scare on the GPU. See [systems-fauna.md](../../docs/systems-fauna.md).

The Cattery (`/cattery.html`, in the Modelshop's Creatures workspace) draws the cat kit's cats (`client/game/js/panels/gl/cat-kit.js`) in the same renderer: each pose carved from the field and baked, the idle motion skinned over it, with the build, coat and eye sliders that make a customised cat. The cats are `cattery-recipes.js`, Scrappy first. `?cat=scrappy&pose=sit` opens one, `&idle=0` holds it still, and `__cat.shot(name)` writes a frame through `/api/shot`. The clip list plays any clip (gl/cat-clips.js) on the GPU path a room draws a pet with (gl/cat-gpu.js); `?clip=groom` opens on one and `__cat.clipAt(name, t)` holds a clip at a moment. `node scripts/cats/cat-smoke.mjs` is its gate. See [pets.md](../../docs/proposals/pets.md).
