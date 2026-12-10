# Street people: one look, four levels

**Status: steps 1 to 3 built (one look on the wire, the crowd dressed from it, the close-up level in GLASS), the same close-up level in the stands at the park and the rink, smokers, the crowd's own body of each outfit, each person's sculpted head and own face on the crowd; steps 4 to 6 are design.** It answers the "street's own close-ups" question in [hd-figure.md](hd-figure.md#open-questions) and replaces the token rule in [street-figure-heads.md](street-figure-heads.md#what-doesnt-change).

## Why

David asked (2026-11-12) for ROOM's people and GLASS's to be one thing: the close-up figure near you, a lower level of the same person further off, a bake past that, and a person you'd recognise going down the street because you saw them on TV.

Before this, the two were strangers. The Room Stage and the TV dressed a person off their id (`lookOf` in [gl/room-people.js](../../client/game/js/panels/gl/room-people.js)) with their settled look (`flags.figure`), and drew them with the close-up figure. The street dressed every figure off an anonymous token salted per boot, with `actorOutfit`'s own rolls, so the same NPC wore one coat on the news and a different one on the pavement, and was never more than the crowd's baked body however close you stood.

## The decision: recognition over the tracker rule

The salted token existed so a street figure could never be followed back to a name: a recognisable figure is a live position for every named NPC in the city, readable from the air with no camera, contact or skill check ([world-rendering.md](../reference/world-rendering.md)). Recognising someone on the street is the same fact seen from the other side, so the two can't both hold.

David chose recognition everywhere (2026-11-12), over two narrower options: real looks only within a tile or so of the viewer, and real looks at any distance only for public faces. The id still never goes on the wire, but anyone who hashes a name can find that person.

## The ladder

Every level is drawn from one look, so a person crossing from one level to the next keeps their coat, hair, skin and silhouette.

| Level | Drawn by | When | Cost a person |
|---|---|---|---|
| close-up `hd` | the rooms' close-up figure ([gl/figure-hd.js](../../client/game/js/panels/gl/figure-hd.js)) through [gl/street-hd.js](../../client/game/js/panels/gl/street-hd.js) | over `STREET_HD.px` (100 device px tall), at most `STREET_HD.max` (16) | about 28,000 triangles, posed on the CPU, one draw and its ink |
| crowd | the person's own outfit body, or their silhouette's baked body till it's built, with the street's heads ([gl/actors.js](../../client/game/js/panels/gl/actors.js)) | over `actorMeshPx` (8 px) | about 2,000 vertices, instanced, no CPU |
| far | the far body | 1.5 to 8 px | 387 vertices, instanced |
| billboard | the canvas card in the coat's tone | under 1.5 px | a quad |

At the street's 1.776 m a 260 px figure has a head about 34 px tall, where the crowd's head reaches its finest level (L0). The close-up level started there until 2026-11-15, and the change from the crowd's body to the figure showed as somebody walked up. It now starts at 100 px (a head about 13 px tall), where the two are too small to tell apart, with up to 16 people at once. Since 2026-11-23 everybody drawn close up is the full figure (`STREET_HD.hdPx` 0), and so is everybody in a room at any distance (`FIGURE_LOD.on` 0): David asked that nobody near you be drawn at low detail. The lite level is still built for the stands and the TV sets.

## One look (built)

- **The wire.** `t` in the street feed ([server/engine/street-actors.js](../../server/engine/street-actors.js)) is the FNV-1a hash of the id in base 36, exactly the seed `rand(id)` mixes in gl/room-people.js. `s: 1` marks a woman (the close-up head and build roll off it). `g` is a settled look, an NPC's `flags.figure` or a player's MORPHEX figure (`playerFigure`), sent only for the few who have one: 13 NPCs today, most of them the TV's people. The feed is a few bytes a figure larger than before.
- **The seed.** `rand('#' + t)` in gl/room-people.js reads the hash straight, so a street figure rolls what the same person rolls in a room or on the TV.
- **The crowd's dressing.** `streetLook(t, female, figure)` runs `lookOf` as a room does (sculpted, the person's sex and settled look) and hands back `actorOutfit`'s shape in sRGB: coat, trousers, skin, hair and shoes from the close-up slots, the cut, the face's layout, makeup, hair style, lips and iris, and `hd`, what the close-up level draws them with. windshield.js `streetActorPose` dresses everyone with it, and a changed `s` or `g` dresses them again.
- **Height.** A settled `flags.figure.height` sets the crowd's own scale (over the crowd's 1.776 m) as well as the close-up figure's; anybody else keeps the crowd's five per cent either way, which the close-up level copies.

- **Bare legs.** A silhouette's body is always in trousers. Where the close-up look has shorts or a skirt, its trousers lean toward the skin by the share of leg between the hem and the boot (`bare`, up to 0.75), so a figure in shorts doesn't turn into one in dark trousers as it walks off. About three in eight people roll short bottoms. An outfit body has the bare leg itself, so it takes the colours with no lean (`coatOwn`, `legsOwn`).

## Outfit bodies (built)

Asked for on 2026-11-23: the crowd's body as a level of detail of each person's own figure, so the switch to the close-up figure isn't jarring. Before, the crowd had four silhouettes (coat, jacket, tee, long coat), each baked a vertex a frame at about 8 MB, so a skirt, shorts or a hat had no crowd body and showed up only when the close-up figure took over.

- **The shape.** `streetLook` hands over `shape`, the look's `{ cut, bottoms, hat }`. Colours stay per person on the instance, so a few dozen shapes cover the street.
- **The body.** actor3d.js `actorOutfitBody(shape)` is the close-up figure in that shape, cut down to the crowd's 3,600 triangles as `hdBody` cuts a silhouette, with the same four body-type offsets. Head, hair and face are left out as before; actor-head.js's head rides on it.
- **Posed on the GPU.** The bake now keeps every bone's matrix for every frame (`bk.skel`, 19 bones, about 390 KB), and gl/actors.js skins an outfit body from them in the crowd's own program (`uSkin`), two bones a vertex, so it plays every clip and blend the silhouettes do. The coat's outfit body lands within half a millimetre of the coat silhouette's baked vertices.
- **Built off the page.** One is about 2 s of work (five close-up figures and a simplify), so [actor-outfit-worker.js](../../client/game/js/panels/actor-outfit-worker.js) builds them one at a time (`actorOutfitReady`), and whoever wears one still waiting is drawn in their silhouette. `OUTFIT_BODY.keep` (64) caps how many are kept. The far body stays the silhouette's.
- **Sixteen attributes.** ANGLE counts `gl_VertexID` among WebGL's sixteen vertex inputs, so the outfit's bones and weight share `aMat` with the material, the bind position is `aRest`, and the garments' materials share `iLit`.

`OUTFIT_BODY.on = 0` from the console goes back to the silhouettes, and `OUTFIT_BODY.hats = 0` leaves hats off. `actorOutfitStats()` says how many are built and waiting.

Not carried: the occasion and weather changes a room adds (`figure_work`, `figure_cold` and `wear`). On the street a person wears their own look.

## Sculpted crowd heads (built)

Asked for on 2026-12-09: the crowd's head closer to the close-up figure's, the face most of all, at no more triangles. The crowd drew everybody's head from one mesh, the plain `real` head ([actor-head.js](../../client/game/js/panels/actor-head.js) `headMesh(lv)`), and the close-up figure draws the person's own (`SCULPT_HEADS` at their weight, `weightedFace`), so the jaw, chin and brow changed as somebody walked up.

- **Morphs, not meshes.** Every sculpt has the plain head's vertices and triangles at each level, so [head-morph.js](../../client/game/js/panels/head-morph.js) stores how far each vertex and its normal move for each of the 15 heads at weights 0, 0.5 and 1 and with none, one texel a vertex (`headMorphTable`). gl/actors.js's head shader adds them by `gl_VertexID` off `iHead` (the head and the weight), blending the two weights either side as `weightedFace` blends its numbers. Between the held weights it lands within about a millimetre of the sculpted head.
- **What stays the plain head's.** The neck (the sculpted neck is thicker, and the crowd's collars are cut for the plain one) and the crown, which no sculpt moves, so the hair shells still fit. A MORPHEX face tune isn't carried. The painted face is still the atlas's layout.
- **Built between frames.** The finest level's table is about 250 ms whole, so each level's is built a head a step on `setTimeout` the first time it's drawn, and until then that level draws the plain head (`__headMorph.built`). The tables are 1.8 MB, 0.7 MB and 0.24 MB of texture.
- `streetLook` hands over `head` (-1 for the plain head) and `weight`. `__headMorph.on = false` from the console draws the plain head again.
- [scripts/shapes/actor-head.mjs](../../scripts/shapes/actor-head.mjs) fails a sculpt whose vertices don't match the plain head's, a morph that misses its head at a held weight, and a neck or crown point that moves.

## Own faces (built)

Asked for on 2026-12-09 with the sculpted heads: the crowd's face closer to the close-up figure's. The close-up figure draws the atlas's layout too, and paints the person's own brows, mouth, facial hair and smile over it in its shader; the crowd had only the layout.

- **Painted for each person.** [face-masks.js](../../client/game/js/panels/face-masks.js) (moved from tools/modelshop, which re-exports it) takes `own` on a layout: brow weight, mouth width, stubble, the facial hair's shapes (`beardA`/`beardB`, the close-up's own distances), a smile and the soft face's taller, tilted eye. Without `own` it paints the atlas byte for byte. `streetLook` hands over `face.own` and `face.ownKey` for a sculpted look, rounded so near-identical faces share a cell.
- **Drawn faces.** Seven faces drawn by hand (tools/modelshop/face-art/drawn-faces.png: a full beard, a moustache, a goatee, a trimmed full beard, heavy stubble and two women's faces) are fitted to the head's eyes and mouth and split into the atlas's four masks by [scripts/shapes/face-art.mjs](../../scripts/shapes/face-art.mjs) `--write`, into `client/game/assets/face-art.png`. The drawing sat about 10 px low and 3 to 5% long from eyes to mouth. `faceArtFor` in [face-art.js](../../client/game/js/panels/face-art.js) gives a person the drawing that matches their own facial hair or soft face; anyone else is painted. The shared atlas takes them too (`faceArtForLayout`): 19 of the 32 layouts, every full beard, stubble and face with makeup, are drawings in both the plain and the inked atlas, since a drawing carries its own ink; the 13 clean-shaven faces are still painted. `npm run actors:faces` re-bakes the atlases from face-art.png, so run face-art.mjs `--write` first. Re-run the bake after editing the drawing; without `--write` it's a gate.
- **Off the page.** [face-worker.js](../../client/game/js/panels/face-worker.js) paints a face (50 to 190 ms) or cuts a drawn one, two at a time, and hands back a half-size cell. The cells are kept for every layer (160), and gl/actors.js keeps the ones it's drawing in a 1024 x 1280 texture of 64 slots by last use, up to four uploaded a frame. Only heads at L0 and L1 take one; anybody still waiting has the layout. Off on phones (`HALF_ATLAS`). `__ownFaces` on the console: `on`, `painted`, `failed`.
- [scripts/shapes/actor-faces.mjs](../../scripts/shapes/actor-faces.mjs) checks that a moustache puts hair on the lip and not the chin, a soft eye still holds the iris, and a face paints the same twice.

## The close-up level in GLASS (built)

[gl/street-hd.js](../../client/game/js/panels/gl/street-hd.js), made by gl/context.js beside the actor layer.

- **Who.** `pick` runs on the frame's actor records before the crowd uploads: anybody close-up (`lod` 0) over `STREET_HD.px`, tallest first, up to `max`, dropping back under `off` (0.8) of the line so nobody flickers on it. Each chosen record is marked `hd`.
- **Two frames.** A room is metres with Y up; the street is map-window tiles with Z up, and the crowd's body is placed in it mirrored (forward F, its left hand on (F.y, -F.x)). The figures are posed in a room frame laid on the street about the eye's foot: room X along tile x, Y up, Z along tile y, the same mirror, so the close-up figure's left hand is where the crowd's is. A crowd heading `hd` is room yaw π/2 − hd. `M` takes the room frame into tiles and the street's view-projection does the rest.
- **The pose** is ROOM's own `figurePeople`: the record's clip and phase, the person's look and height, their blink and gaze, and their head turning to whoever comes close (`NOTICE`). `eye` lets it drop to `lite` past 3.7 m.
- **The light** is the room's chunk ([gl/room-light.js](../../client/game/js/panels/gl/room-light.js)) told about the street: the sun or the moon as a lamp 200 m along the key light, the nearest street lights as tinted lamps, each brought to about the strength the crowd gives it at half its reach, no panes and no indoors. `uStreet` leaves out the room's vignette (1) and also hands linear light to GLASS's float target (2); a room leaves it at 0 and is unchanged.
- **The crowd hides them** in the main pass only: a record drawn close up goes up with its brightness negative, and `uHideHD` puts it off the screen. The mirror and the ink's depth prepass still draw the crowd's body for them, so a puddle reflects them and the city's ink lines don't draw through them.
- **Nobody blinks out.** figure-hd.js is imported the first time somebody is close enough, not with GLASS, because it declares its ~114k-character lit shader for the prewarm of every new room and rink context (last, behind their own programs; `gl/programs.js` scenes). Until the program has linked (about a minute cold on Direct3D, a couple of seconds from the driver's cache), the crowd draws everybody.
- **Built off the page.** A person's figure is 50 to 180 ms to build and 20 to 40 ms more for its occlusion, at each level. Built on the frame somebody first came close (and again when they dropped to `lite`), that was a hitch a passer-by. `pick` now draws close up only somebody whose two figures are built (`figureLooks` in gl/room-people.js names them); anybody else is asked for ([figure-ahead.js](../../client/game/js/panels/figure-ahead.js)), built and occluded in [figure-worker.js](../../client/game/js/panels/figure-worker.js), and stays in the crowd meanwhile. With no worker (Node, the gates, a GLASS inside a worker) the figure is built on the spot as before.
- **Phones** draw it too since 2026-11-23, at half resolution (`createFigureLayer`'s `half`).

**Measured (2026-11-12).** Posing costs about 0.4 ms of CPU a person a frame (`figurePeople`, six people 2.4 ms in Node on a loaded machine), which is why `max` is 6 and why step 4 comes next: GLASS is CPU-bound. In headless Chrome on SwiftShader the program linked 12 to 55 s after first use; until then the crowd drew everybody, and once it had, the close-up figure stood exactly where the crowd's had, facing the same way at the same height.

**Measured again (2026-11-13).** Two-thirds of that was `fk` in actor3d.js making eleven `Float64Array`s a bone, with a walk running it twice. It now works in scratch matrices with the same sums in the same order (the bake and every clip come out bit for bit as before), and six people pose in about 0.6 ms in Node, 0.1 ms a person. On foot on Marrow Street with six close up, the close-up level is about 6% of the frame's CPU. In headless Chrome the figures came from the worker a second or two after somebody came close, and the close-up count filled in as they did.

`__streetHD.tune` and `__streetHD.stats` (`cand`, `drawn`, `poseMs`, `ready`, `tallest`) are on the console.

## The stands' close-up level (built)

[gl/crowd-hd.js](../../client/game/js/panels/gl/crowd-hd.js). David asked (2026-11-15) for the fans round you at Deadball and Clusterpuck, and the TV's close shots of the stands, to be ROOM's figure too. The park ([gl/ballpark.js](../../client/game/js/panels/gl/ballpark.js)) and the rink ([gl/arena.js](../../client/game/js/panels/gl/arena.js)) draw every fan instanced off one bake ([gl/fan-vat.js](../../client/game/js/panels/gl/fan-vat.js)), posed in the shader from hashes of his seat ([gl/crowd.js](../../client/game/js/panels/gl/crowd.js) `FAN_GLSL`). That stays for the stands at large.

- **Who.** Each host's split, which already measures every fan's height on the screen, hands `pick` those over `crowdHdLine`, biggest first, up to `max` (32), with the same margin as the street. The line is a share of the picture's height (`CROWD_HD.share`, 0.12 of it for a fan stood, and never under 60 px), so the TV on a wall makes the same choice as the whole screen: the park's crowd cutaway (diamond/camera.js `crowd`) has its nearest fans at about 0.16. A seat in the stands (stands.js) and a long lens on a stand both bring fans up that big; a wide shot of the bowl doesn't. Only fans with some of themselves in the picture count: the split measures depth alone, and a seat sees hundreds over the line behind and beside it. The seat a viewer sits in is never one. The chosen are left out of the bake's draw. The rink keeps them at the end of its near buffer for the comic look's line depth, so no seat's edge is inked through them.
- **The same man.** Everything `FAN_GLSL` reads off a seat is read again on the CPU, the same hashes in float32 (`ghash`): his side, a woman or not, his build (a weight in fifths), cropped, long or bald, a cap and its colour, a beard, glasses, his trousers, eyes and hair, and his shirt and skin off the instance. That's a settled look for gl/room-people.js `lookOf`. What he's doing is `FAN_GLSL`'s weights again, each clip at the same phase, mixed on the pose by actor3d.js `actorSkinBlend` (figurePeople's `blend`), with the same bounce, head turn and open mouth.
- **Club colours.** A fan in his club's colour wears its jersey: the baseball cut at the park (most of them; the rest a tee in it), and at the rink a hockey sweater (figure.js `hockey`, the club's trim in two stripes round the hem and forearms). At the rink a fan in the trim colour sometimes wears the sweater the other way round.
- **Built off the page.** As on the street: a fan is drawn close up only once his two figures are built (figure-ahead.js) and the figure's shader has linked; until then the bake keeps him. `poll` moves `version` when one comes ready, and each split takes it into its key. The figure's modules aren't loaded until a fan is first big enough.
- **The draw.** The park draws them on the players' figure layer in the players' light (gl/ballpark-figures.js `drawRecs`); the rink on Ken Raven's layer, lit as `RINK_CROWD_FS` lights the bake round them (gl/arena-ken.js `drawFans`, `__rinkFanLight` to tune). Phones keep the bake.
- **Cost.** 0.15 to 0.3 ms of CPU a fan a frame to pose in the Browser pane (2026-11-15): 12 beside a seat in 1.7 to 3.4 ms, 40 in the park's crowd cutaway in 6 to 14 ms, which is why `max` is 32. Step 4 (posing on the GPU) would let it grow.

`__crowdHD.tune` and `__crowdHD.stats` (`cand`, `chosen`, `waiting`, `poseMs`) are on the console.

## Smokers (built)

David asked (2026-11-16) for more smoking on the street: people leaning on walls with a cigarette, smoking as they walk, a stream of smoke off the lit end, a red glow on the drag, and filters mostly cyan.

- **Who and when.** [glass/street-life.js](../../client/game/js/panels/glass/street-life.js) `LIFE.smokers` (0.55) is the share who smoke, and a smoker has one going for `LIFE.lit` (0.6) of their time, decided afresh every `LIFE.sitting` seconds off the wall clock and their seed (`litNow`), so every client agrees. With one going they smoke what they're doing: a ring's listeners, the kerb, standing about, leaning on the wall, and walking. The `smoke` plan is only for somebody with one going.
- **The clips** ([actor3d.js](../../client/game/js/panels/actor3d.js), on the end of `CLIPS` so the park's indices hold): `leanSmoke`, back on the wall with the left foot up flat on it (the wall `LEAN.wall` metres behind, where street life stands them, and each person's own spot along it); `leanWall`, the same lean with the arms folded and both feet down; and `walkSmoke`, the walk four strides to a cycle with a drag on the move. A walk's phase is distance over `actorStrideM(clip)` for any clip in `ACTOR_WALKS`.
- **The cigarette** ([gl/actor-smoke.js](../../client/game/js/panels/gl/actor-smoke.js)) rides the right hand's bone, which the bake now writes beside the head's (`ACTOR_HEAD_BONES.handR`), so it draws for the crowd and the close-up level alike, on any clip in `ACTOR_SMOKES`. Its filter is cyan for most people, cork or white for the rest, off their look's colours. Where it sits on the hand is solved from `smokePose`'s drag so the filter is on the lips (`smokeCigarette`); scripts/shapes/actors.mjs fails a smoking clip whose filter never comes within 3.5 cm of them.
- **The ember and the smoke.** The ember glows brighter the nearer the filter is to the mouth, and never under `SMOKE_TUNE.minPx` on the screen. The stream is a ribbon traced back through where the ember was over the last `SMOKE_TUNE.stream` seconds (the clip run back, and the person's measured velocity taken off), risen and spread by age; the breath after each drag is another ribbon from the mouth. Nothing is stored between frames. `__actorSmoke` on the console is the tune, with `stats`.
- **Indoors** a room's held cigarette and a settled look's own have cyan filters too; the stream and the ember's pulse are the street's only.

## Checks

- [scripts/shapes/actors.mjs](../../scripts/shapes/actors.mjs) section 2b: for a man and two women with settled looks and a player with none, `streetLook` off the token and `figurePeople` off the id agree on coat, trousers, skin, hair, shoes, cut and face, and the close-up level would draw the token's look. The record keys allowed grew by `px` and `s0`.
- plugins/flight/regress.js: the feed is still 1:1 and the token still isn't an entity id.

## Still to do

4. **Pose on the GPU.** `figurePeople` poses each close-up person on the CPU every frame (`streetHdStats.poseMs`), which is what limits `max`. Measured on 2026-12-01 in Node, the clip itself (`actorSkinAt`) is under a third of that: the rest is the head turn, the collarbones, the hands (`finishArms`) and the feet, which read the clip's bones on the CPU, so moving only the clip to the GPU saves little. The same day the CPU path was trimmed from about 186 to 140 µs a person with every bone unchanged to the bit: `fk` leaves out the multiplies by the affine row's zeros and builds plain arrays, the feet's solvers pose only the legs (`fkLegs`), and `clearBust` skips an arm segment behind the bust. The crowd's bake already writes the head and neck bones a frame (`bk.bones`); writing all 19 would let the close-up level skin from the same texture with only the reach and the head turn left on the CPU, and let `max` grow.
5. **Instanced close-ups.** figure-hd.js draws one person a call with ~60 uniforms each. A per-instance buffer for the look (colours, surfaces, face) would draw a cut and hair style in one call.
6. **Bakes past the far body.** A real impostor of each look (a few angles of the close-up figure rendered to an atlas) could replace the canvas card and the far body at a few pixels, so a coat's colour and cut read further off than 8 px.

Also open: the close-up figure has no fog of its own (it's within a few metres, so it hasn't mattered), the walk's phase is the crowd's stride while `figurePeople` may pick a gait with its own, and a player's look reaches the street only through MORPHEX's figure keys.
