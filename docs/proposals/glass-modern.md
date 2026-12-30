# GLASS: modern techniques, a checklist

**Status: started 2026-12-06. Reading notes written; item 2 built behind a switch (`glSkySH`, off); item 3 was already built; item 4 built behind a switch (`glEnvPrefilter`, off: a small change at dusk); item 9 measured (meshoptimizer doesn't pay) and a coarse face set built behind a switch (`liteLod`, off); item 11 built (one compile in `gl/core/program.js`, a shader-size ratchet); item 8's packed vertex built behind a switch (`glPackVert`, off, a quiet-machine bench owed); item 1 built and baked; items 6 and 7 built (grime on at 1, off on phones; `glDetailHex` and `glBlueNoise` off); item 5 built behind a switch (`glAtlasArray`, off: 124 MB against 17).**

A survey of what current renderers do that GLASS doesn't yet, held against what GLASS already has. It's a checklist, not a design: each item that gets built points at its own doc (most already have one in [gl-core.md](gl-core.md), [sixty-fps.md](sixty-fps.md), [material-detail.md](material-detail.md) or [foot-occlusion.md](foot-occlusion.md)) and lands with a `__benchRoute` number.

## What GLASS already has

HDR with one ACES curve, TAA, SSAO (GLASS and ROOM) and bloom, a sun shadow with a near cascade, an environment cube for reflections, per-model baked AO (`glBakedAo`, stored per vertex in the Lite chunks), clustered lights (`glCluster`, gl/lightgrid.js), volumetric clouds and fog, the crowd instanced with its clips baked into textures, GPU timers per pass and the route bench. Players are on GLASS Lite.

Its two gaps: the frame is CPU-bound (JavaScript packing records into buffers; the mass vertex is 25 floats, 100 bytes), and the surfaces are flat (an atlas with no mipmaps, ambient from one sky colour).

## The list

| # | Item | Area | Where it's planned | State |
|---|---|---|---|---|
| 1 | AO between buildings, baked into the Lite chunks' existing AO byte (the per-model bake can't see a neighbour) | lighting | here | built (`scripts/lite/neighbour-ao.mjs`), re-baked; faint on screen |
| 2 | Ambient from the sky as spherical harmonics, off the env cube | lighting | gl-core 3.3 | built, on since 2026-12-06 (`glSkySH`) |
| 3 | Clustered lights | lighting | glass-lights-and-taa.md A1 | built (`glCluster`, on; off on phones) |
| 4 | Pre-filtered env cube (split-sum) for rough and wet surfaces | lighting | envcube.js ⚠ | built, on since 2026-12-06 (`glEnvPrefilter`; off on phones) |
| 5 | Atlas as texture arrays with mipmaps, anisotropic filtering | texture | gl-core 4.1, material-detail 3 | built, on since 2026-12-06 (`glAtlasArray`) |
| 6 | Triplanar grime, stochastic (hex) tiling of the detail | texture | gl-core 4.4 | built; grime on at 1 (`glGrime`, off on phones), hex tiling on since 2026-12-06 (`glDetailHex`); the detail itself was off from then to 2026-12-07 (`glDetail` 0) for 4 ms of CPU that turned out to be a `gl.isTexture()` round trip; fixed, it is on again |
| 7 | Blue-noise jitter for TAA, SSAO and fog | texture | here | built, on since 2026-12-06 (`glBlueNoise`); its 2.3 ms stall fixed the same day |
| 8 | Packed mass vertex (100 to 72 bytes), `WEBGL_multi_draw` | performance | gl-core 2.3 | both built. Packed vertex off (`glPackVert`): it still loses some colours with the atlas array on. Multi-draw on (`glMultiDraw`), every mass pass; no measurable saving on ANGLE |
| 9 | meshoptimizer in the Lite bake: cache order, quantise, chunk LODs | performance | gl-core 2.5 | measured: meshoptimizer doesn't pay; a coarse face set built instead, on at 8 tiles since 2026-12-06 (`liteLod`) |
| 10 | Hi-Z occlusion read back late | performance | foot-occlusion.md | built (foot-occlusion.md phases 0 to 4): on for the street and the cab (`gpuOcc` 2), off in the air; phase 5, retiring the CPU occluder, is design |
| 11 | Parallel shader compile everywhere, smaller shaders | performance | gl-core 1 (`core/program.js`), 3.6 | built: one compile in `gl/core/program.js`, `gl:shader-size` ratchet; comments stripped before sending (`compactGlsl`); the floor's grain noise from a texture and its relief at one call site (`glNoiseTex`), link 6.5-7.3 s to 3.6 s; the figure's lit body from 75-76 s to 54-62 s (its 3-D noise from a texture, `inkL` without a `fwidth` per call) |
| 12 | WebGPU (compute culling, indirect draws) | performance | after gl-core 6 | later |

## Reading

| Source | For | Read |
|---|---|---|
| Filament docs (Google): PBR, IBL, clustered froxels | 2, 3, 4 | |
| three.js `LightProbe`, `PMREMGenerator`, `BatchedMesh` | 2, 4, 8 | |
| Ramamoorthi & Hanrahan, "An efficient representation for irradiance environment maps" (2001) | 2 | |
| Sloan, "Stupid spherical harmonics tricks" (2008) | 2 | |
| Babylon.js occlusion queries | 10 | |
| meshoptimizer (zeux) | 8, 9 | |
| Bevy clustered forward and GPU culling | 3, 12 | |
| Heitz & Neyret, "High-performance by-example noise using a histogram-preserving blending operator" (2018) | 6 | |
| Moments in Graphics, blue noise | 7 | |
| Olsson et al., clustered shading (2012) | 3 | |
| Karis, "Real shading in Unreal Engine 4" (2013) | 4 | |
| Per-vertex AO / bent normals (GPU Gems 2 ch. 14, Kontkanen & Laine) | 1 | |

⚠ The first pass of notes (2026-12-06) was written from the standard sources without fetching them; the constants below agree with three.js's `SphericalHarmonics3`, but check a page before leaning on a number it alone gives. Mark a row read when someone has.

## Notes

### 4. Prefiltered env cube

Built 2026-12-06, off (`RENDER_TUNE.glEnvPrefilter`, threaded like `glSkySH`; 0 on phones). At 0 the cube is built as before, a 32px sky cube mipped by `generateMipmap`, and the shader's reflection amount is the old Schlick to the bit (the new term is a `mix` by a uniform at 0).

At 1, `gl/envcube.js` makes a second cube from the first: one fragment pass per level and face (36 tiny draws), each texel 48 GGX importance samples round its own direction with N = V = R (Karis 2013), weighted by N.L. Level L is filtered at GGX alpha L/5, because the shader already picks the level as alpha times 5; its lookup didn't change. Each sample reads the source at a level from its pdf (filtered importance sampling), so the sun's glow doesn't break into dots. It runs only when the cube's sky key changes, never per frame.

The facade shader gets the split sum's second term as Karis's analytic mobile fit (F0·A + F90·B from roughness and N.V): no LUT and no sampler, since the shader is at 16. It dims a rough wall's grazing rim, which Schlick leaves at full mirror. Curtain glass takes the same A and B.

The SH (item 2) still reads the source cube's 4×4 level, the box-filtered sky it was tuned on; the prefiltered 4×4 level is alpha 0.6, already a blur.

Cost, measured in the Browser pane on this machine: a rebuild with readPixels is about 7 ms box-only and 10 ms prefiltered (median of 18 each); the first one compiles the program. On screen at 894,909, 18:00, the difference is small: the dusk sky is a smooth gradient with one glow, which is the case the box filter already got nearly right. It should show more on chrome with the sun low in the cube, and it'll matter if sharp detail (the skyline) ever goes into the cube. Wet ground is drawn by the floor shader, which this doesn't touch.

### 2. Sky ambient (SH)

Built 2026-12-06. `gl/envcube.js` `projectSH` reads the cube's 4×4 level back (96 texels, one stall per sky change, never per frame), decodes each texel with a 2.2 power, weights it by its solid angle (1/len³ of its unnormalised direction) and projects onto the nine L2 basis functions, then scales band 0, 1, 2 by 1, 2/3, 1/4 (Â_l/π), so the shader's sum is the mean radiance a face sees. In `context.js` it changes two colours in the overlay model, both held to the one sky colour's luminance so the existing tuning keeps its meaning: the top overlay's sky colour becomes the SH along the normal, and the shadow colour is multiplied by how much more or less sky the face sees than the average (clamped 0.4 to 2).

⚠ The first measurements (0.65% of a cab frame, 6% of an air seat) read the page's largest canvas, which isn't always the street; read `document.getElementById('__street')`. Re-measured at 915,910 (free seat, 18:30, Lite): 12.3% of pixels against 7.0% for two renders at the same setting, and the difference map is mostly the sky, which moves between renders; the walls hardly change. It's subtle by construction: the overlay model reaches a wall through 6 to 52% alphas. Left off until it's judged on a facade by eye (the free seat, `fovMul`) at dusk, noon and overcast; if it's kept, the next step is feeding it the baked AO's bent normal rather than `n0`.

Reading: basis constants 0.282095, 0.488603, 1.092548, 0.315392, 0.546274; three.js's folded evaluation constants 0.886227, 1.023328, 0.858086, 0.743125/0.247708, 0.429043. Sloan's windowing if a hard sun is ever projected in (the cube's sun is a soft glow today, so it isn't).

### 11. Shader compile

Built 2026-12-06. `gl/programs.js` moved to `gl/core/program.js` and only re-exports it now. The rule it holds: no status is asked until both shaders are compiled and the program linked, and where it can, not until `COMPLETION_STATUS_KHR` says the driver's done, polled between tasks. `startProgram` compiles and links asking nothing; `buildProgram` takes the warm program or starts one, then reads `COMPILE_STATUS` (vertex first) and `LINK_STATUS`, throwing each renderer's own message as before; `warmThrowaway` is the throwaway-context warm-up.

Per renderer:
- **Ballpark**: its private compile moved onto `buildProgram`, and `warmBallpark` onto `warmThrowaway`. It was already async (`prepareBallpark` polls before `createBallparkRenderer`), so nothing new there.
- **Rink**: the same, `warmArena` on `warmThrowaway`; the view already waits on `arenaWarm()`.
- **Close-up figure**: already polled (`layerProgramAsync`, now on `startProgram`); unchanged.
- **Room**: its build is synchronous and stays so; it's warmed ahead in idle time (`warmRoomCanvas`), as before. Its `layerProgram` now submits both shaders before asking anything.

Measured in the Pose Lab on a fresh origin (port 5315), each program salted so it missed the cache, on a loaded machine. "Old" is link then `LINK_STATUS` at once (the page frozen); "new" is the same program through `startProgram` and a 50 ms poll:

| Program | Characters | Old: page frozen | New: submit / worst poll / wall |
|---|---|---|---|
| room lit (`room-renderer.js#1`) | 72,918 | 19.6 s | 1 ms / 1 ms / 33 s |
| park lit (largest `park`) | 68,384 | 12.6 s | 5 ms / 0 ms / 33 s |
| figure body (`figure-hd.js#2`) | 248,202 | 201 s | 4 ms / 31 ms / 212 s |

So the freeze goes; the wait doesn't, and only smaller shaders shorten that. `scripts/gl/shader-size.mjs` (in the push gate) holds every declared program of 20,000 characters or more, vertex plus fragment with includes spliced, to its budget in `scripts/gl/shader-size-baseline.json`: a budget can only go down, and a new big program needs `--update`. Programs are named by file and place among that file's declarations (`ballpark.js#1`). Not done: the GLASS layers' own private compiles (`actors.js`, `fauna.js`, `cloudvol.js` and the rest, still in `core-baseline.json`), and making any shader smaller.

**2026-12-06: comments off, and what that didn't do.** `compactGlsl` (core/program.js) strips comments and indentation from every shader before it's sent, keeping each line break so a driver's log still names the source line; `gl:shader-size` now measures what's sent, so every budget dropped (the figure body 254k to 166k characters, the floor 138k to 53k, the city's mass 108k to 33k). All 87 declared programs compile so. But a link takes as long as before, each program salted and linked both ways on the same page (D3D11): floor 12.2 s raw against 12.1 s compacted, water 4.8 against 4.8, ground 7.3 against 7.4. The cost is inlined work, not text: the floor calls `vnoise2` 68 times and the figure's fragment shader calls `inkL` 215 times, every call inlined, with each ground or garment kind picked by a runtime branch. Shortening a link means compiling a variant per kind (only the branches a draw can take) or reading the noise from a texture; both change the shader's structure, and the noise changes the picture, so each wants its own pass with a frame comparison.

**2026-12-06: the floor's link cut by half.** Measured by stubbing, each program salted with a real constant (a comment salt is stripped now, and hit the driver's cache), linked one at a time on the RTX 2070 SUPER through D3D11. Emptying each big block of the floor's main: wear 2.5 s of a 6.5 s link, water 1.5, each snow block 1.3, the relief 1, wet roads 0.5. A cheap stand-in for `vnoise2` took it from 6.8 to 2.1 s, so the hash, inlined at every call and inside fBm loops the compiler unrolls, was most of it. Two changes, behind `RENDER_TUNE.glNoiseTex` (1; 0 builds the old program, the `VNOISE_MATH` define):
- **The grain's 53 calls read a texture** (`gl/core/valuenoise.js`): the hash baked into a 512 by 512 R16F texture, linear and repeating, with the smoothstep folded into the coordinate so one bilinear fetch is `vnoise2`'s blend. Four `texelFetch` calls with the blend in the shader linked no faster than the maths. Past one period the grain repeats instead of carrying on; the floor's grain was already its own pattern, not the raster's. The relief, the far ground and the coast wobble keep `vnoise2`, since the CPU raster must agree with them at the window edge.
- **`farShade` calls `aridElev` from one site**, in a loop whose bound reads `uLoopZero` (a uniform never set, so 0), so the compiler can't unroll it. Same sums in the same order.

Two links each way, interleaved: maths 6.5 and 7.3 s, texture and loop 3.6 s. The frame is unchanged (marrow-cab, three pairs: CPU p50 14.4, 14.7, 13.8 on against 16.8, 14.2, 14.7 off; GPU 7.0 against 7.1). The picture, texture against maths, in pixels changed by more than 12 of 765: marrow-cab 1.9 and 2.0% against 2.2% between two maths frames; glasshouse-cab-rain 8.4% against 14.5%; halcyon-air 0.78% against 0.70%. All inside the noise.

**2026-12-06: the figure's link cut by a fifth.** The lit body program (`figure-hd.js`) links in 75 to 85 s on the same machine. Stubbing showed `vn3` (3-D value noise for the cloth and skin grain) and `inkL` (215 calls, each with its own `fwidth`) were the most of it. Two changes, behind the same `glNoiseTex` switch (the `FIG_FAST` define; windshield.js mirrors the switch to `globalThis.__glNoiseTex`, which `createFigureLayer` reads, and the Figure Lab takes `?noisetex=0`):
- **`vn3` reads a 128-cube R16F texture** (`valueNoise3Texture` in `gl/core/valuenoise.js`), linear and repeating, the smoothstep folded into the coordinate as on the floor.
- **`inkL` takes its pixel width from `gInkPx`**, worked out once in `main` from `fwidth(vRest)`. An ink line's distance is always in bind-space metres, so one width serves every call; the anatomy lines already did this (`gPx`).

Two links each way, interleaved, salted: old 76.2 and 74.9 s, new 62.2 and 53.7 s. The picture in the Figure Lab (two figures, sculpted): two frames of one build differ in 3.8 to 7.3% of pixels by more than 12 of 765, because the figures sway between draws; new against old, 9.3 to 12.8%. The extra is the jacket's grain, which is a different pattern of the same size and strength, and nothing else shows by eye: the line widths match. The head program wasn't timed separately; it takes the same two changes.

### 1. Baked AO

Built 2026-12-06: `scripts/lite/neighbour-ao.mjs`, called by `scripts/lite/bake.mjs` once every building is captured. Each vertex casts 25 fixed directions (the normal and three rings) at 0.22, 0.5 and 0.9 tiles against the `modelSolid` of every building within two tiles; a ray scores its nearest hit (weights 1, 0.7, 0.45), and the mean multiplies into the existing AO byte at strength 0.8 (`NEIGHBOUR_AO`). Faces are copied per tile first, because the mesh memo shares them between tiles of one model. The bake's `Date.now` is frozen, so its timing line reads 0 ms; the whole bake is about 40 s.

On the re-bake, 7% of the city's 549,000 baked vertices got darker by more than 0.02, 3,900 of them by 0.4 or more; the mean drop is 0.028. On screen it's faint: `glBakedAo` from 0 to 1 at 915,910 (free seat, noon) changes 4.9% of pixels against 2.0% from traffic alone, a light tint on the facades. That's the baked term as a whole, not only the neighbour part; the shader's `1 - uBakedAo * (1 - ao)` is a small share of a wall's light. `glBakedAo` raised from 0.55 to 0.85 the same day: at the Media Lot gate (913,912, free seat, noon) it changes 8.3% of the frame, the gate's piers, the wall's foot and the lower corners darker, nothing black. Still to do: a look down a real alley in the game.

Already there: `glBakedAo` 0.55, sampled per model at capture against the model's own solid, stored as a byte per vertex in the Lite format (`lite-format.js`, `f.ao`). It can't see a neighbour, and the windshield.js comment says why it was left to SSAO. The Lite bake knows every building in the chunk, so it can: cast 64 cosine-weighted rays from each vertex (offset 2 cm along the normal) against a BVH of the chunk and its eight neighbours, out to about 20 m, and multiply that into the existing byte. No format change and no runtime cost; phones, which have no SSAO, get the alleys darkened. Big faces have few vertices, so a facade may need splitting before the bake for the contact to show.

### 5. Texture arrays

`texStorage3D` with `SRGB8_ALPHA8` (filterable, mippable; the RGB-only `SRGB8` isn't), `generateMipmap` once at build, never per frame (it stalls on ANGLE with many layers). One array is one of the facade shader's 16 samplers, which it's already at. The layer index is rounded: pass whole numbers. Tiling with `fract` needs `textureGrad` with the derivatives taken before the fract, or a seam shows. Anisotropy capped at 8.

Built 2026-12-06 behind `RENDER_TUNE.glAtlasArray` (0 by default, and 0 in `PHONE_TIER`). On, the four pages (day, night, material, surface) are each a `TEXTURE_2D_ARRAY`, one layer per surface, on the units the 2-D pages had, so the mass shader still has 16 samplers (the four `sampler2D` become `sampler2DArray`; nothing is added). The atlas is still packed and uploaded as before (only the new surfaces since 2026-12-29, [notes](../reference/glass-notes.md#the-layers-as-you-walk)), and each surface is blitted out of the uploaded page into its layer (`gl/core/texture-array.js` `blitLayers`), then `generateMipmap` once per build. `gl/atlas-array.js` gives the layers out in key order and hands world.js a rect of `[0, 0, 1, 1, layer]`, so `packGroup` writes the bake's own 0..1 uv and folds the layer into the material float (`aMat = family + 32 * layer`, exact), which the vertex shader splits; the vertex layout doesn't change, so the packed layout needs nothing either (its material slot is float). The shader changes are text substitutions on the program's source (`core/glsl/atlas-array.js`), which throw at view creation if a line they need has moved. The switch is in the program's source, so changing it makes a new GL view (the context is lost and rebuilt, as for MSAA). Growth works: new surfaces append layers and only those are blitted; a full array is reallocated at 1.25 times plus 32 and every layer blitted again. The format is `RGBA8`, as the atlas is (it isn't sRGB). Day and night use trilinear with `NEAREST` magnification and 8x anisotropy; the material page has one level (its blue channel is a family index, which a mip would average) and is read at level 0; the surface page is mipmapped and magnifies `LINEAR`, as before. Lite works unchanged (its chunks name surfaces by `texKey`) and its signs keep their own textures.

⚠ The colour pages are read at the texel's centre (`arrSnap`). With real gradients a wall at a grazing angle counts as minified along its length, takes `LINEAR` at level 0 and its bricks smear; snapping makes the level-0 read exact, so up close it's `NEAREST` as before. Without it the street-level shot differed by 89% of pixels; with it, 0.2%.

Measured on the Modelshop (`__street` at 915,910, free seat, an RTX 2070 Super): far facades lose their speckle and moiré (3 to 6% of pixels change between 0 and 1 at a distance, day and night), near signs and facade texels are the same (0.2% at street level, 4.5% from the roof, most of that a perforated panel at an angle that now reads as its average instead of aliased dots). Night lines up with day. The cost is memory and build time. The street's 583 surfaces come in four sizes (263 at 16x16, 177 at 16x32, 43 at 32x64, 97 at 64x128), and every layer is the size of the largest size that at least 2% of surfaces have, here 64x128, so the four arrays hold 124 MB with mips and headroom against about 17 MB for the four pages. A cold build is about 260 ms of blits on top of the atlas's 5 ms (2,300 framebuffer attaches); uploading each layer from a canvas instead was 3.7 s, and stacking the layers into tall canvases 0.6 s. Growth is a few blits. Off on phones: WebGL2 only promises 256 layers, the street needs about 600, and the memory is several times the atlas's. Next, if it's kept: bring the memory down by packing several small bakes into one layer with the mip chain cut short (an array per size class would need samplers the shader doesn't have), and spread the build over frames.

### 6. Grime

Built 2026-12-06, off (`RENDER_TUNE.glGrime`, a strength, 0 by default; `glDetailHex`, 0 or 1). `gl/core/glsl/grime.js` is a procedural chunk: a hashed 3-D value noise read at the world position in metres (the window's origin folded in mod 256 tiles, the detail's `uDetO`), so it needs no texture, no sampler and no download, and it holds still as the window moves. It isn't triplanar because 3-D noise needs no projection. What it masks in: corners from the baked AO, the first metre or two off the street with a ragged top, streaks running down from a face's top edge (`vEdge.w`; columns of noise across the face, each a different length), and anything facing up. A low two-octave noise breaks it all up, and the fine noise fades to its mean as a pixel grows past 10 cm or so, so it doesn't shimmer far off. In `context.js` it darkens (up to 38%) and greys (up to 45%) the albedo right after the detail's multiplier, so every light after it still applies. None on glass, curtain glass or snow; half in the cel look. The uniform guard skips it at 0.

Condition isn't in it: nothing per tile carries the street kit's condition or `SLUM_DECLINE` to the facade shader, so a building's state would need a vertex attribute or a per-building table first.

The hex tiling is in `gl/core/glsl/detail.js`: Mikkelsen's triangle grid, three `textureGrad` taps at random per-corner offsets with the original derivatives, weights to the 6th power. Offsets only, never rotation, so the detail's normal stays in the face's frame. At 0 the shader takes the old single tap. It hasn't been judged by eye yet.

Measured on the Modelshop (`__street` at 919,909, free seat, heading 237; `__street`'s `tune` option is ignored, so set `RENDER_TUNE.glGrime` before the render): noon 0 to 1 changes 11% of pixels by a mean of 8/255, 0 to 2 16%; dusk 0 to 1 12.5%, mean 6.8. By eye it reads as weathering at 1 (a darker foot on the walls and faint streaks under the ledges); 2 is still believable, 3 starts to look like a filter. Shots: `%TEMP%/architect-shots/g6_close_0.png`, `g6_close_1`, `g6_close_2`, `g6_dusk_0`, `g6_dusk_1`, `g6_night_1`. Next: a frame-to-frame check with the camera moving, a bench, and turning it on at 1.

### 7. Blue noise

Built 2026-12-06 (`RENDER_TUNE.glBlueNoise`, 0 by default). One 64x64 void-and-cluster texture (Ulichney, Gaussian sigma 1.5, toroidal so it tiles), generated by `voidAndCluster` in `gl/core/bluenoise.js` and baked into `gl/core/bluenoise-data.js` (4 KB as base64) by `node scripts/gl/bluenoise.mjs`; `--check` fails a stale file. Nothing is downloaded and nothing is generated at startup. Shaders read it through `BLUE_NOISE_GLSL` in `gl/core/glsl/bluenoise.js`, on texture unit 19.

Where it's used: SSAO's kernel rotation (was a sine hash), the fog in the air's step offset (sine hash), the cloud march's step and shaft jitter (interleaved gradient noise), the cloud composite's slice dither (IGN), and a new half-step dither on the HDR composite's eight-bit write. TAA has no per-pixel noise (its jitter is a Halton sub-pixel offset), so it's unchanged. Temporal passes walk the pattern by fract(n + frame × 0.618034): SSAO only while TAA is on, the fog always (its hash already moved), the cloud march on its own frame counter. The slice and HDR dithers stay still. Post passes only: the facade shader is at its 16 samplers.

At 0 every shader takes the old branch of a uniform `uBlueOn` test and computes what it did before; the sampler is still pointed at unit 19, because an unset one sits on unit 0 where cloudvol.js has a sampler3D. Two renders at 0 already differ in 4% of pixels (traffic, smoke, the fog's moving hash), so bit identity rests on that construction rather than a diff.

Measured on the Modelshop (`__street` at 919,909, heading 250, 21:00, with `glSsao` 1 and `glVolFog` 1): 0 against 1 differ in 5.0% of pixels, mean 2.1/255, against 4.1% and 2.7/255 for two renders at 0. At 900x560 the two look the same; the change is in the grain, not the picture. `__benchRoute('marrow-cab')` interleaved 0, 1, 0, 1 on a loaded machine: GPU p50 15.3, 26.9, 27.8, 14.0 ms, so no cost shows above the noise. Before it's turned on: a look up close at SSAO in an alley and at thick fog by a lamp, at a larger canvas, and a bench on a quiet machine.

Notes for the rest:

Today: `STRIDE` 25 floats in `context.js` (pos 3, normal 3, colour 3, uv 2, ramp, alpha, flat, jit, bao, mat, edge 4, colorN 4). Packed: position stays float (world coordinates are large), normal octahedral in 2×int16, colours unorm8, uv uint16 normalised, the scalars unorm8, edge 4×int16: about 40 bytes. `vertexAttribPointer(..., gl.SHORT, true, ...)` for normalised; keep each offset aligned to its size and the stride a multiple of 4. `WEBGL_multi_draw` is Chrome and Edge only, so a loop stays as the fallback; on ANGLE it's still a loop inside, and what it saves is the per-draw validation on the JS side.

### 8. Packed vertex and multi_draw

Built 2026-12-06 (`RENDER_TUNE.glPackVert`, 0 by default; `STRIDE_PACKED` in `context.js`). 72 bytes a vertex instead of 100, read by the same shader: normals and the night colour as four normalised shorts, the day colour and alpha as four normalised bytes, ramp a normalised u16, baked AO a normalised byte. Position, uv, edge, jit, flat and material stay float: position because the kept buffer's coordinates are large, the edge because `curtain.js` reads it as the face's true width and tests `< 1e5`. Storage is still a `Float32Array` with byte views on it, so the kept buffer's slots, fills, copies and `bufferSubData` count floats as before. Changing the switch drops the kept buffer and rebuilds the window (`setVertPack`).

Measured on the Modelshop, the same page, four fresh windows each way, interleaved twice, with the first cut (64 bytes): `w:massUpload` 462 and 495 ms float against 167 and 140 ms packed, about 120 against 38 ms a full upload. That's the recentre spike.

⚠ **The route bench said otherwise for the cab, and that shaped the layout.** `__benchRoute` with `glassLite` 1, interleaved, RTX 2070 SUPER on D3D11, the first cut:

| Route | CPU p50 / p95, float | CPU p50 / p95, packed |
|---|---|---|
| halcyon-air (2 pairs) | 62 / 137, 54 / 114 | 48 / 82, 48 / 90 |
| marrow-cab (5 pairs) | 24 / 39, 25 / 44, 22 / 44, 22 / 42 | 26 / 57, 26 / 55, 23 / 61, 23 / 66, 27 / 70 |

The air seat, which rebuilds big windows, gained; the cab, which keeps its buffer and writes small ranges into it, lost half again at p95. The likely reason is ANGLE: D3D11 has no three-wide 8- or 16-bit vertex format and no unnormalised integer to float, so ANGLE converts such an attribute on the CPU, again after every `bufferSubData`. The layout was changed to 72 bytes with every narrow attribute one or four wide and normalised (flat and material back to float). Its bench ran with the machine at 91% CPU from other work (p99 up to 1.5 s on float runs too) and decides nothing: marrow-cab float 25/49, 36/80 against packed 31/69, 36/100, 27/53. Re-bench on a quiet machine before turning it on, both routes, three pairs or more. The picture, re-measured with the right canvas at 915,910 (free seat, noon, Lite, the 72-byte layout): float against packed 3.5% of pixels, mean 0.8/255, inside the 7% two identical renders differ by. Before it's turned on: a look by eye at dusk with `glDuskGPU` 0, and a route bench.

Notes for the rest:

Today: `STRIDE` 25 floats in `context.js` (pos 3, normal 3, colour 3, uv 2, ramp, alpha, flat, jit, bao, mat, edge 4, colorN 4). Packed: position stays float (world coordinates are large), normal octahedral in 2×int16, colours unorm8, uv uint16 normalised, the scalars unorm8, edge 4×int16: about 40 bytes. `vertexAttribPointer(..., gl.SHORT, true, ...)` for normalised; keep each offset aligned to its size and the stride a multiple of 4. `WEBGL_multi_draw` is Chrome and Edge only, so a loop stays as the fallback; on ANGLE it's still a loop inside, and what it saves is the per-draw validation on the JS side.

**2026-12-06: the benchmark, the colour bug and multi-draw.** Turned on for the benchmark, the packed vertex lost the building colours with `glAtlasArray` on: `packGroup`'s packed branch wrote the bare material where the float layout adds the array layer (`mat + LAYER_STEP * rc[4]`), so every packed wall read layer 0 and brick drew blue-grey. Fixed in `context.js`; the striped tower and the red signs on Marrow Street still go missing with it on, and on `marrow-cab` it saved nothing (CPU p50 18.0, 18.0, 17.9 packed against 18.2, 17.5, 17.4 float), so it stays off until that's found. `WEBGL_multi_draw`: `drawRuns` already took the main pass, the near shadow and the SSAO depth in one call; the fading tiles' two passes now go through it too, behind `RENDER_TUNE.glMultiDraw` (1; 0 is the loop every browser without the extension gets). Four interleaved pairs on `marrow-cab`, Lite, 1280×720: CPU p50 14.6, 14.6, 15.2 on against 15.7, 15.0, 14.2 off. No saving, as expected on ANGLE, where the call is a loop inside; it stays on because it costs nothing. Report: [glass-bench-2026-12-06.html](../reports/glass-bench-2026-12-06.html).

### 9. meshoptimizer

Measured 2026-12-06 over the whole bake (497 buildings, 137,367 faces, 549,392 vertices, 274,658 triangles once fanned; 10.5 MB raw, 1.67 MB brotli at quality 11), with `meshoptimizer` 1.3 from npm. None of its three uses pays, so it isn't a dependency:

- **Simplifying.** Faces grouped by kind, surface, material, colour, night colour, alpha, flat and normal, merged by position, fanned, and run through `MeshoptSimplifier.simplify` with `LockBorder`: 0.6% fewer triangles. A Lite building is flat quads that meet at creases, so every edge is a border; there's nothing inside a group to collapse. Without `LockBorder` it removes 54%, but by moving border vertices of one group away from the next, which opens cracks at every change of colour. A single flat-coloured hull (`simplifySloppy` over the lot) would lose the windows, which are most of what a facade is from the air.
- **The vertex codec.** `encodeVertexBuffer` on the 8-byte vertices takes them from 4.2 MB to 2.2 MB, but brotli on top gives 1.28 MB against 1.16 MB for brotli on the raw bytes. The int16 positions already compress well, and the files are served compressed, so the codec costs bytes.
- **Vertex-cache order.** The pass has no index buffer: `packGroup` fans each polygon into its own triangles every upload, so there's no cache for an order to serve.

What does pay is the faces' sizes: faces under 1e-3 square tiles are 41% of the triangles and 0.9% of the surface (under 3e-4: 18%; under 3e-3: 57% and 2.3%). They're window frames, sills, ledges and railings, lying on a wall or roof that's still drawn, so leaving them out takes relief, not surface. So `RENDER_TUNE.liteLod` (0, off) is a ring in tiles: a baked building further than that from the window's centre draws `faces.lod`, its faces less those under `LITE_LOD_AREA`. It's worked out in `gl/lite.js` at decode, a filter over the faces already there, so the chunk format and files didn't change and nothing more is downloaded. `gl/world.js` passes `lodTile(it)` to `bakedFaces` and puts a `D` in the tile's key, so a tile crossing the ring rebuilds its group like a tile crossing `liteNear`. `context.js` isn't touched.

⚠ **The bench decides nothing yet.** `__benchRoute('halcyon-air')`, `glassLite` 1, three pairs interleaved, `liteLod` 0 then 8, on a loaded machine (the first pair is warm-up and both its runs are slow):

| Pair | CPU p50 / p95, 0 | CPU p50 / p95, 8 | GPU p50, 0 / 8 | shadow pass ms, 0 / 8 |
|---|---|---|---|---|
| 1 | 71 / 148 | 87 / 235 | 27 / 29 | 0.9 / 3.6 |
| 2 | 51 / 90 | 42 / 83 | 18 / 22 | 0.7 / 2.2 |
| 3 | 49 / 142 | 48 / 84 | 25 / 23 | 0.5 / 2.6 |

The CPU leans the LOD's way after warm-up and the p95 more so, inside the noise. The shadow pass costs three to five times as much with it on in every pair, which is likely the ring: the centre moves a tile and every tile crossing it rebuilds its group, and the shadow map with it. If that holds, step the ring's centre in coarser jumps (four tiles) before turning it on. Shots at 915,906 from the air seat at noon, `liteLod` 0, 3 and 8 (`%TEMP%/architect-shots/litelod-air-*.png`): no difference by eye; at 3 the mid-distance tower loses some of its fine trim. Before it's on: a quiet-machine bench, both air and cab routes, and a look at dusk, when a lit sill is a light.

## Bevy

What Bevy (the Rust engine on wgpu) does, from its release notes and the people who wrote it; not fetched for this pass, so check bevyengine.org/news before quoting a version:

- **A render world.** Each frame the game's state is extracted into a separate render world, and rendering runs from that copy, in parallel with the next frame's game logic. GLASS's nearest thing is [glass-worker.md](glass-worker.md), the paint in a worker.
- **Retained, GPU-resident meshes.** Meshes are uploaded once into a few big shared buffers (the mesh allocator, slabs) and stay there; a frame sends only per-instance data. GLASS's kept mass (`massKeep`) and the kept masts, marks and ships in sixty-fps.md are the same idea.
- **GPU-driven rendering (0.16).** A compute pass culls instances against the frustum and against last frame's depth pyramid (two-phase occlusion: draw what was visible last frame, build the pyramid, test the rest, draw what passed), and writes indirect draw commands, so the CPU issues one multi-draw-indirect per batch.
- **Clustered forward lighting**, froxels on the CPU, as GLASS's `glCluster`.
- **Meshlets ("virtual geometry", Nanite-like).** Meshes split into clusters of about 128 triangles with a LOD hierarchy, culled and picked per cluster on the GPU, rasterised in software for small triangles.
- **Bindless textures and specialised pipelines**, so batches aren't split by material.

What carries over to WebGL2, which has no compute shaders and no indirect draws:

| Bevy | In WebGL2 | GLASS |
|---|---|---|
| Render world extraction | A worker paints from a copy | glass-worker.md, design |
| Mesh allocator, GPU-resident | Big shared buffers, slots | built (`massKeep`) |
| Batching across materials | Texture arrays, a material index per vertex, `WEBGL_multi_draw` | material index built; arrays item 5; multi_draw item 8 |
| Two-phase GPU occlusion | Depth pyramid read back a frame late, CPU skips the hidden | foot-occlusion.md, design (item 10) |
| GPU culling + indirect draws | No equivalent; needs WebGPU | item 12 |
| Meshlets | Per-chunk LOD from the bake (meshoptimizer) is the reachable half | item 9 |

So most of Bevy's design is reachable now except the part that moves culling onto the GPU. That needs WebGPU, which would mean a second backend for every renderer; gl-core phase 6's one host is the point to decide.

