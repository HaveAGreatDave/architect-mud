# Material detail

**Status: phases 1 to 4 built, and phase 5 on facades (2026-11-28: `INTERIOR_LIGHT.tex`, and `RENDER_TUNE.glDetail` on facades; 2026-12-06: grime, `glGrime`; 2026-12-22: the detail in rooms walked in GLASS, `INTERIOR_LIGHT.detail`, and the relief of their joints, `INTERIOR_LIGHT.relief`; 2026-12-25: Coldwater's lane and walkways, `RENDER_TUNE.kitTex`, [notes](../reference/glass-notes.md#the-street-kit-up-close); 2026-12-29: the sharper base, `RENDER_TUNE.wallSharp`); phase 6, and grime in rooms, are design.**

How GLASS gets surfaces that hold up close, on a facade from the pavement and on a wall inside a room walked in GLASS, from one library of materials both read. It expands [gl-core.md](gl-core.md) phase 4, follows [glass-materials.md](glass-materials.md) (whose stage 4 built the surface page this reads), and is written for the [one-world conversion](one-world-interiors.md#the-conversion): no step here touches the Room Stage's renderer (`gl/room-renderer.js`), since it's retired on a desktop.

Everything is painted in code, so none of it costs egress.

## Where it stands

**Facades.** Each palette is baked once as a small canvas (`bakedSurfaces` in windshield.js) and that one tile is stretched over the whole face (`faceUVs` in gl/atlas.js). At the shipping `texRes: 1` a wall was **16×32 texels** and a roof 16×16, whatever the size of the building (since 2026-12-29 a wall is 64×128 on a desktop, [phase 3](#3-atlas-mipmaps-and-a-sharper-base-built)). A ten-storey face gets about three texels a storey.

- Relief exists. The material block in gl/context.js tilts the normal from three taps of the atlas: brightness by default, and the painter's own height where the surface page (`glSurfPage`) speaks. Each `MAT_BRDF` family has its own bump strength. But it's a 16×32 height field, so it can't draw a joint narrower than a storey's fraction.
- The atlas has **no mipmaps**, and every tap is `textureLod(..., 0.0)`. Its tiles share one page, so a lower level would mix neighbours. That's why raising `texRes` isn't the whole answer: a sharper page with no mips shimmers in the distance, and `texRes` 3 already fills 2048×2048 (`atlasfit`).
- The material page (`glMatPage`) says per texel which of the 21 `MAT_BRDF` families it is (`b` is 1 + the family). That's the hook this plan hangs on: a detail layer can be chosen per texel with no new vertex data.

**Interiors walked in GLASS.** room-interiors.js builds each room with ROOM's `buildRoom` (gl/room-mesh.js), then draws every textured material as **its mean colour** (`tintOf`, `meanColour` in gl/interiors.js). The 512 px pictures `paintRoomTexture` paints are reduced to one colour, so a tiled floor, a plank wall and a brick chimney breast in GLASS are flat paint. The Room Stage drew them textured; one-world drew them plainly to land the conversion first. `roomLight` (gl/room-light.js) lights them and has no relief term.

**Phones** keep the material and surface pages off (`PHONE_TIER`) and walked interiors on the Stage until 2026-12-08, when every room moved to GLASS.

## The answer

Two layers on every surface, the way games have done since the mid-2000s:

1. **The base**, which says what this wall is and where things are: a facade's palette tile (courses, windows, its colour) or a room's painted material. It stays coarse on a facade and is mipmapped.
2. **The detail**, which says what it's like up close: a small tiling texture per *detail family*, repeated in world metres, carrying a colour modulation, a height and a roughness. It never draws layout (no joints, no windows, no planks). It's faded out with distance.

The base decides the picture at 50 m; the detail decides it at 2 m. Their costs don't multiply: the detail set is the same 16 or so layers however big the city gets.

One library serves both sides. A brick facade and the brick chimney breast in the flat behind it sample the same brick detail at the same scale, so the wall looks the same from the street and from the room.

## The detail library (`gl/core/detail/`)

- **Families.** Fewer than either side's list, since the job is surface grain, not appearance. A first cut: `brick`, `stone`, `concrete`, `render` (stucco, plaster, painted block), `tile` (glazed: ceramic, subway, terrazzo), `marble`, `wood` (boards, oak, laminate, butcher block), `timber` (weathered outdoor board), `metal` (brushed, powder coat, steel), `plate` (riveted, corrugated), `fabric` (weave, wool, canvas, ticking), `gravel`, `glass`, `none`. Each side keeps a table from its own keys to a family: `MAT_BRDF` rows on the facade, `ROOM_TEXTURES` keys in rooms (both lists live beside their painters, as they do now). A key with no row is `none`, which is today's picture.
- **What a layer holds.** One RGBA8 `TEXTURE_2D_ARRAY`, a layer a family (phase 2 has the detail): r a luminance multiplier centred on 0.5, g and b the tangent-space normal off the height's wrapping slope, a the height. There's no roughness channel yet.
  - The colour term is a multiplier around grey on purpose: the detail must not shift a palette's mean colour, or every facade changes tone when the setting goes on. The gate checks the mean.
- **Size.** 256² a layer, full mip chain, 8× anisotropic, REPEAT: nine layers are about 3 MB with mips.
- **Painted in a worker.** The painters are pure functions of family and seed (OffscreenCanvas, as `paintRoomTexture` already runs in room-mesh-worker.js). Painted once a session, after the first frame; until they arrive the uniform strength is 0.
- **Scale.** Metres per repeat per family (brick about 1.2 m, wood about 1.0 m, fabric 0.4 m), taken from the base's own units where it has them, so a brick's grain is sized to a brick. GLASS's vertex frame is tiles: convert with `TILE_M` from client/shared/world-scale.js, never a literal.

### The GLSL chunk (`gl/core/glsl/detail.js`)

One function both programs call:

```glsl
// p: the point in tiles; T, B: the face's frame; gx, gy: p's screen derivatives, taken before any discard;
// layer: 0-based; rep: repeats a tile; k: the strength, already faded (0 takes no tap).
// Returns (albedo multiplier, normal along T, normal along B).
vec3 detailAt(vec3 p, vec3 T, vec3 B, vec3 gx, vec3 gy, float layer, float rep, float k);
```

- **UVs in world metres**, projected onto the face's tangent frame. The facade already builds T and B (context.js, "the tangent frame is hoisted") and `faceEdges` in world.js measures in the same frame: the detail uses that frame, not a third copy of the convention.
- **`textureGrad`, with derivatives taken outside any branch.** The material block runs inside uniform branches, and a plain `texture()` there picks its mip from undefined derivatives, the trap the relief taps already document. Compute `dFdx`/`dFdy` of the detail UV at the top of `main`.
- **Faded on two terms**: distance (gone by about 40 m; the base's own relief takes over) and texel density (the mip level the hardware would pick; past the last useful level the detail is flat grey anyway, so stop sampling). A fragment with fade 0 takes no taps.
- **Blended normal**, reoriented normal mapping (RNM) onto the normal the base's relief and the chamfer already bent, so the three agree instead of the last one winning.
- **Off cleanly.** `uDetailStr` 0 skips the whole call on a uniform, and the frame is bit for bit the one that shipped. Snow, the cel look (`uToon`) and glass texels zero it per fragment, for the reasons the relief block gives.

## Phases

Each phase is behind its own `RENDER_TUNE` switch whose 0 is the picture before it, and lands only with a route bench (`__benchRoute`, `glassLite 1`, `lite: 'ready'`) showing it fits the weakest desktop in `scripts/perf/baselines/`. Phones stay off until phase 6.

### 0. Measure

- Fixed shots to judge every phase against, taken offscreen and POSTed (`/api/shot`), never by resizing the pane: a brick tenement and a stone bank on foot at 3 m and 20 m, the same from a cab at street level, a plaster flat and a tiled kitchen walked in GLASS.
- A texel-density readout in the dev panel (texels per metre at the centre of the screen), so "too low def" becomes a number per surface. This also says which palettes are worst, which is the list for phase 3.

### 1. Interiors get their pictures (`INTERIOR_LIGHT.tex`, built)

The biggest single gain for the least work, and the one the conversion needs anyway: a room walked in GLASS should look at least as good as the Stage did.

- room-interiors.js keeps each material's painted picture (`picAhead`, painted in the mesh worker where the tint used to be worked out and the picture thrown away), held least-recently-used up to 48 (`PIC_MAX`), and hands the layer `pic: { key, src }` on every textured part (`picOf`).
- gl/interiors.js makes one texture per picture key the first frame a part wants it, at most `INTERIOR_LIGHT.texUp` (2) a frame, sRGB, mipmapped, REPEAT and 8× anisotropic (`pictureTexture` in gl/core/texture.js), and drops it once nothing's drawn with it for `KEEP_FRAMES`. `usePart` sets each part's material before it's drawn, in the room pass and the probe's.
- The shader reads the picture with `textureGrad` off derivatives taken at the top of `main`, before any discard, and draws `vCol` times the picture in place of `vCol` times the tint. The UVs were already in the mesh: `buildRoom` writes them in repeats over `ROOM_TEXTURES`.
- The picture shares `SCREEN_UNIT` (30) with a set's picture and the decals, since units 28 to 31 were all taken. That's safe because every screen and decal draw binds its own texture first, and `uMatTexOn` is put back to 0 after the parts.
- With no picture yet, or `INTERIOR_LIGHT.tex` 0 (`__interiorLight.tex = 0` in the console), a part takes its mean colour as before, and `meanColour` is still the lit box's tone at the mid level.
- A texture per key, not the array this plan first had: a room's parts are already split by material, so it's one bind a part, and the rug and posters at 1024² needed no special case.
- Checked in the Modelshop (`__interiors` on the hostel dorm): about a quarter of the room's pixels change, the plaster shows its grain and the porch soffit its boards. `interiors:smoke` holds the shape of it.

### 2. The detail library, on facades (`RENDER_TUNE.glDetail`, built)

- **The families** are nine (brick, stone, concrete, render, metal, plate, timber, tile, gravel), painted by `gl/core/detail/families.js` as pure typed arrays, with no canvas, so a worker, the page and the gate get the same texels. `GLASS_DETAIL` maps each of the 21 `MAT_BRDF` rows to one, or to null (glass, frost, chrome, marble, lattice, bale). Each tiles every `DETAIL_METRES`, rounded to whole repeats a tile, because the window moves in whole tiles.
- **One RGBA8 `TEXTURE_2D_ARRAY`**, 256² a layer, mipmapped, REPEAT, 8× anisotropic (`gl/core/detail/detail.js`), painted in `gl/core/detail/worker.js` in about 0.4 s, or a layer a slice on the page with no worker. r is the albedo multiplier halved, g and b the normal, a the height. One array, not two, because the facade shader is at WebGL2's guaranteed 16 samplers with it: a second array didn't link (`MAX_TEXTURE_IMAGE_UNITS(16)`). It's on unit 15; 14 is the cloud shadow.
- **The shader** (`gl/core/glsl/detail.js` `detailAt`, one call site in gl/context.js) reads it in world tiles off the relief's own T and B, with `textureGrad` off `dFdx`/`dFdy` of `vWorld` taken at the top of `main`. The window's centre modulo 256 tiles (`uDetO`) puts the grain in the world. The normal leans onto `n` after the relief; the multiplier goes on `surf` beside the wet darkening. It fades out over `glDetailFade` (0.8 to 2.4 tiles, about 14 to 43 m) and is off on glass, snow, the cel look and flat adornments.
- **The family's layer and repeats** ride in `uMatX` (sheen, spec, layer + 1, repeats), which replaced the `uSheen` and `uSpec` float arrays: a float array takes a vector slot an element, so the merge freed 24 of the 224 guaranteed, where two more arrays would have spent 48.
- **On** at 1 by default, 0 on `PHONE_TIER`. It needs `glMat`, since it rides on the material table. GLASS Lite draws through the same pass, so it reaches players.
- **Tuned** on foot at 1600 px: at the first amplitudes the grain only showed under a 3× crop, so the painters' colour and lean are pushed by `AMP` 1.8. The frame's mean brightness moves by 0.05 of 255 with it on, so no palette changes tone.
- **Not done:** a route bench with it on (it's one tap a fragment inside the fade, none past it), and phase 0's texel-density readout. The brick tile's own joints are still the 16×32 bake's (phase 3), though since 2026-12-22 the relief bevels them on the albedo's texel edges instead of ramping across a texel (`glSurfBevel`, [glass-materials.md](glass-materials.md) stage 4).
- `scripts/gl/detail-smoke.mjs` (in the gates) paints every family at 64² and fails a layer that doesn't wrap, a mean more than 1% off, a normal that leans against its height, a `MAT_BRDF` row with no entry, or a chunk that reads with `texture(`.

### 3. Atlas mipmaps and a sharper base (built)

- **The arrays and their mips** are `RENDER_TUNE.glAtlasArray` (2026-12-06, [glass-modern.md](glass-modern.md) item 5).
- **The sharper base** is `RENDER_TUNE.wallSharp` (2026-12-29, desktop only). Every layer of an array is 64×128, because a few palettes need it, and a 16×32 wall was blown up to fill one. So those walls are painted at 64×128 instead, and the arrays hold the same 123 MB. It covers 297 palettes at 16×32 and the plain backs of the 73 default facades. A default facade that still paints its own window grid keeps its size, and so do the roofs (0.2% of the picture on foot).
- **A painter lays out in tile sizes, never in texels.** Seams, ribs, courses, bolts and planks are fractions of the tile (`tileU` and the helpers above `wallTex` in windshield.js), and only a line's width is in texels. That's what gets sharper: the metre-wide dark joint on a plain wall is now a thin line. The four pages (day, night, material, surface) share each helper, so they can't disagree.
- **What it's worth.** These walls are 1 to 5% of the picture on most Coldwater streets, since the authored fronts were already 64×128. They show most on a warehouse's flank, a boundary wall and the scrap forts of the Scarletwastes.
- **It doesn't shimmer more.** Stepping sideways 0.004 of a tile a frame, the change from frame to frame is within 2% of what it was, with TAA on or off.
- **Baking costs more**: 1.9 s for every palette in the city against 0.5 s, spread over frames by `glBakeBudget` where a caller asks for it.
- How the layers are filled as you walk changed with it: [glass-notes.md](../reference/glass-notes.md#the-layers-as-you-walk).

### 4. Interiors take the detail and their joints (`INTERIOR_LIGHT.detail` and `.relief`, built)

- **The families** are the facades' nine, and two for cloth, `pile` and `weave`, which come with a look of their own ([soft-materials.md](soft-materials.md)). `ROOM_DETAIL` in gl/room-mesh.js maps every `ROOM_TEXTURES` key to one, or to null (marble, black terrazzo, epoxy and laminate, which are polished or plastic; the facade picture; the lacquered coffer). `detail-smoke` fails a key with no entry. `roomDetailOf(key)` hands each textured part `{ layer, rep, turn, soft }` (room-interiors.js `parts`), and the worker that paints the street on foot builds its rooms through the same function.
- **Laid in the picture's UVs**, not in world metres off a fixed axis. The first cut did that, and the timber grain ran across the oak boards. In the UVs the layer lies as the picture does: `rep` is the layer's repeats over one of the picture's (`ROOM_TEXTURES[key] / DETAIL_METRES[fam]`), and `turn` gives a quarter turn to a picture whose grain runs along u (`roomWood`; every other board picture runs it down v, as the timber layer does). The normal comes back along the layer's axes and is leaned onto the surface along the directions u and v grow, worked out from `dFdx`/`dFdy` of the room's metres and the UVs (as gl/ballpark.js leans its lettering).
- **`roomLight` doesn't change.** It's shared with gl/figure-hd.js and gl/beast-light.js, so ROOM's normal (`rn`) is bent before the call, in gl/interiors.js. A room without ROOM's light (the all-round tint) takes the multiplier only.
- **One tap.** The rooms read `DETAIL_GLSL_ONE_TAP`, the chunk with its hex tiling cut out (gl/core/glsl/detail.js), since a room's walls are a few repeats across and its shader is at its size budget. It still grew by 1,443 characters (`shader-size-baseline.json`).
- **The array** is the facades' own on unit 15, bound with its sampler set at every pass (`begin`). Its strength is `RENDER_TUNE.glDetail` times `INTERIOR_LIGHT.detail` (0.45), so it's off on a phone as on the facades, and it fades out over `INTERIOR_LIGHT.detailFade` (6 to 14 m from the eye). At 1 the grain swamped a floor at arm's length: a room's picture is 512 px a repeat and already sharp there, unlike a facade's 16 by 32 texel tile.
- **What it looks like.** Under the comic light (`uComic`, on whenever `worldLightOn()`) a surface lit by a lamp moves only 15% with its normal, so the relief shows most where the light falls away, and plaster and wood take no highlight. Checked in the Room Lab on Solenne Residence 24: the oak boards gain a figure along their length, the fine plaster a sponge-float finish; the floor's tone is unchanged.
- **The joints** (`gl/room-relief.js`). The detail is grain and never layout, so a joint's relief comes from the painter that drew the joint. `paintRoomTexture` takes a `relief` pad and lays heights on it in millimetres at the coordinates it paints with, so the two can't disagree. Eleven materials have it: boards, oak, teak, tile, subway tile, brick, panels, the plant's walls and ceiling, tufting and the coffered ceiling. The rest have no joint to cut (plaster, concrete, cloth, stone, wood, the polished and plastic ones); `JOINTED` in `detail-smoke` is the list.
  - The room mesh worker bakes the heights to how far each texel leans along u and v, two bytes a texel, and it goes up beside the picture with its own mipmaps. A joint therefore flattens out with distance instead of shimmering. `gl/interiors.js` reads it with one tap and bends `rn` before `roomLight`, after the curve is measured, or every seam would take the comic glint of a sharp edge.
  - It shares unit 7 with the still, so a room showing a still draws its materials without relief.
  - **A painter must not take a random number for its relief.** `r()` is a sequence, and one more call moves every mark after it. `detail-smoke` paints each material with and without a pad and fails if the picture changes.
  - `INTERIOR_LIGHT.relief` is 2.5, deeper than true. At 1 a 2.5 mm grout line, two texels wide in a room lit from all over, didn't show from standing height. It goes off with `glDetail`, so it's off on a phone.
  - A glossy tile's joint takes no highlight. Left in, one that caught a lamp was a pixel past white, and the bloom made it a glowing dot that came and went as you turned.
  - Two pictures were wrong and are fixed with it: the tufting's bottom quarter had no buttons, and brick overlapped itself so its upright joints were painted over.
- **Seen in the Room Lab:** tile at the Coliseum's concessions, brick and boards at O'Toole's, and the tufted walls and coffers at zone_mq_cherry_floor gain the most. Boards show it at your feet and little past 3 m.
- **Not done:** a route bench with the detail and the relief on.

### 5. Grime in world space (`glGrime`, gl-core phase 4 step 4, built on facades)

`gl/core/glsl/grime.js`: soot and staining worked out from world position with a hash, so it takes no texture and no sampler. It collects in corners (the baked occlusion), at the foot of a wall, in streaks under a top edge and on anything facing up. On at 1 since 2026-12-06, off on phones. Only the facades read it; the same chunk in rooms and the venues is still to do.

### 6. Phones

Decided on the weakest phone in the baselines once the desktop numbers are in. Likely: phase 1 at 256² materials, the detail at 128² with fade at 15 m, no grime. Nothing is turned on for phones by default without that bench.

## The gate (`scripts/gl/detail-smoke.mjs`, in the `shapes:smoke` group)

Paints every family under the DOM stub at a small size and fails if:

- a layer doesn't tile (the left column against the right, the top row against the bottom, by more than a set amount);
- a layer's colour multiplier has a mean more than 1% off neutral (it would shift a palette's tone);
- a normal isn't unit length after decoding, or the height and normal disagree in sign;
- a key in either family table names a family that doesn't exist, or a `MAT_BRDF` row or `ROOM_TEXTURES` key has no row (it must say `none` on purpose);
- the chunk's source calls `texture(` rather than `textureGrad(` or `textureLod(`.

It writes nothing and needs no database or port, so it can run beside other gates.

## Traps

- **The detail never draws layout.** A brick detail with its own courses would fight the courses in the palette tile, which are at a different scale on every building because the tile is stretched to the face. Grain, pitting and roughness only.
- **Glass gets none.** A pane takes no detail and no relief from its neighbours, as `glassK` already enforces for the relief taps.
- **Lite.** GLASS Lite draws buildings from a bake. Check whether the bake carries the material page's family; if it doesn't, Lite buildings get no detail until it does, and `scripts/lite/smoke.mjs` should say so rather than silently draw them flat. Re-bake after any change to what the bake stores.
- **Texture units.** Interiors hold 28 to 31 (probe, occlusion, a set's picture and now the material's, the mirror), and GLASS binds 0 to 27. The rooms read the detail on 15 and a material's joints on 7, which the still owns; anything new needs a unit nothing rebinds between draws, and a line in one-world-interiors.md.
- **Shader size.** The chunk is called once per program. A large function called at several sites killed the GPU process through D3D before; keep one call site per program.

## Out of scope

- Parallax occlusion mapping. Worth a look later for the few surfaces seen at a grazing angle from close (cobbles, a brick wall you're leaning on), only after phase 4 and only with a bench.
- Downloaded or photographed textures. Everything here is painted in code.
- `gl/room-renderer.js`, the Room Stage's renderer. It keeps its own textures until it's retired.
