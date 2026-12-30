# The close-up figure

**Status: built.** One generator ([figure.js](../../client/game/js/panels/figure.js)) makes everybody drawn as a person: the close-up figure rooms draw ([gl/figure-hd.js](../../client/game/js/panels/gl/figure-hd.js)), and the street's crowd body, which [actor3d.js](../../client/game/js/panels/actor3d.js) bakes from the same clothes sampled coarsely. The Figure Lab (`/figure-lab.html` in the Modelshop) shows it in the Room Stage's own renderer. Since 2026-12-22 each person has a leg and torso length of their own ([Proportions](#proportions)). The skin's corrective shapes at the armpit, the chest's edge, the seat, the knee and the elbow are built ([Corrective shapes](#corrective-shapes)). So is cloth pulled tight by a pose ([Cloth tension](#cloth-tension)). In a room, people take the room's own light, a key light each and a shadow on the floor ([Light and shadow in a room](#light-and-shadow-in-a-room)).

## Why

The street figure's body was a coat-shaped loft with lumps for hands, and the Room Stage (until 2026-12-08) drew it at arm's length with the old ellipsoid head. Up close it read as a mannequin in a sack. The close-up figure is a body with muscles under separate clothes, hair cards and the street's faces, drawn the way Borderlands draws people. The crowd wears the same clothes so a person seen from the cab has the silhouette they have across a room.

## The generator

Units are the bake's bind space: metres, Y up, facing +Z, the left hand on +X, the arms hanging straight down. The skeleton is the street figure's 19 bones (`FIGURE_BONES`), so the close-up figure plays every street clip.

- **The body** is five vertical lofts (torso, two arms, two legs) through measured stations (`FIGURE_STATIONS`), with the muscles laid on as relief along each section's normal: pectorals, collarbones, abdominals, the groin's line, the spine and erectors, shoulder blades, lats, glutes, the deltoid, biceps, triceps, elbow, forearm, the thigh's teardrop, kneecap, calves and ankle bones. The relief is broad on purpose: a cel shader turns a bump into a band edge, and a lump smaller than a band reads as noise. Hands have four curled fingers and a thumb; feet are shaped.
- **The clothes** are separate shells. A ring of cloth is the convex hull of the slice under it (so it spans the spine's groove and the gap between the legs), eased out, then draped top to bottom: it can't come in faster than `drape` metres a metre fallen, so a coat hangs from the chest past the waist and a trouser leg runs straight from the thigh. A layer hulls the layer under it, so a coat's skirt goes over the trousers. Skin a garment covers is dropped, which is also what stops a bent elbow poking through a sleeve. Edges fold back on themselves for a thickness, and cloth seen from inside draws as its lining.
- **The cuts** (`FIGURE_CUTS`) are a long coat, a jacket and a tee, all over trousers and shoes. A person's cut comes off the outfit's `rand` (slot 17, `figureCut`), as their colours do. The coat's and the jacket's front edge, the overlap's shadow and the buttons are drawn in the shader from bind-space position, not built.
- **The hair** is actor-head.js's shell, which the crowd's head wears too, with cards over it close up: strips rooted above the hairline, combed and hung by style, cut into strands and alpha-tested by the shader so nothing needs sorting. A card whose root corners fall under the hairline is dropped, and no corner may cross the face. Cards are lit with the head's volume, not their own flat face, and the ink leaves them out.
- **The head** is actor-head.js's L0 (L1 on a phone) in the `comic` face style (`FACE_STYLES`): a heavier brow, the nose's bridge and tip kept, a firmer chin and a slightly wider jaw, with the fine relief cut back because the inked atlas draws it as lines. The street's head keeps the `real` style.

| level | used by | vertices (coat, no cards) |
|---|---|---|
| `hd` | rooms walked in GLASS, the Figure Lab, Ken Raven on the rink's Zamboni ([gl/arena-ken.js](../../client/game/js/panels/gl/arena-ken.js)) | about 15,000 to 18,000 with cards, 32,000 budget |
| `lite` | the Room Stage on a phone (retired 2026-12-08) | about 5,000 |
| `crowd` | the street's near body (actor3d.js) | 1,732, against the old body's 1,832 |
| `far` | the street's far body | 228, plus its old head |

## Drawn in the comic manner

The close-up figure is always drawn in the house's comic look ([comic-ink.md](comic-ink.md)), whatever the Cel Shading setting. A cel figure with a painted, glossy face is what read as uncanny, so:

- the face is the inked atlas (`createFaceAtlasFeed({ ink: true })`);
- light is the comic light ([gl/comic-light.js](../../client/game/js/panels/gl/comic-light.js)): lit or in shadow by the side of the key light (the lamp while it's on, else the window) the surface's FORM faces. The form normals are each part's normals diffused until only the big forms are left (`formNormals` in figure.js, baked at the close-up levels and held within about 70° of the surface's own, so a finger doesn't light from behind). So a head or a limb takes one clean shadow shape, with a crisp antialiased terminator a little past side-on. The shadow is about half the light, moved toward `HOUSE.shade`'s painted violet, darkest in a core just past the terminator and lifted on the far side by bounce. Small forms only shade gently within each tone, and a thin rim lifts a silhouette in shadow. The lit tone still follows the room's lamp and the hour. The first version stepped the light against every surface's own normal with an ink line along the turn, and every nose, fold and muscle threw its own hard island;
- skin is matte, and only leather, gloss and metal keep a highlight, a hard one;
- every figure gets the house outline, weighted under the light.

The outline is set back 2 cm along the eye's ray in world space, not by a constant in clip space as the room's own ink is. A clip-space bias shrinks with the square of the distance: the room's 0.0004 is centimetres on a far wall and 3 mm on a face at arm's length, which let the outline come through the shadowed side of a face.

## In a room

In a room walked in GLASS, `figurePeople` (gl/room-people.js) turns each visitor into a record: their look off their id through `actorOutfit`, their clip's pose from `actorSkinAt`, dropped so the lowest sole point is on the floor, and placed standing, sitting or lying. Each bone's 3×4 transform goes straight from bind space into the room, so gl/figure-hd.js skins on the GPU with 19 bones as uniforms and needs no palette texture. The room's light is a shared chunk ([gl/room-light.js](../../client/game/js/panels/gl/room-light.js)), so a person stands in the light the chair beside them does. A mesh is built once per cut, hair style and level, the first a beat after the room opens.

`peopleBatch`, the crowd's body posed on the CPU, is kept for the Figure Lab's "crowd body beside".

The lit fragment shader is about 114k characters. It links in the background (programs.js `layerProgramAsync`), which took over a minute the first time after it changed (an empty driver cache) and about 2 s after that. Until it has linked, a stand-in draws everybody: the same mesh on the same bones, each slot its flat colour in the room's comic light, with no paint, face or hair cards. Cold, it was ready about 6 s after the page loaded. Before it, a show on the TV's 3-D stage could run several scenes on an empty set. `__figureStandIn = true` in the console shows it.

## Light and shadow in a room

Built 2026-12-24. Until then the people in a room walked in GLASS were lit from a plain copy of its lamps: where each hangs and how strong. They had no lamp's colour, no dimmer, no sweep, no daylight, and an all-round light that never changed. Their shadow side always came from the room's first lamp, and nothing put them on the floor.

- **They take the room's own light.** `peopleEnv` in [gl/interiors.js](../../client/game/js/panels/gl/interiors.js) hands the people (and the cats) what the room itself is lit with: `roomLamps`, so each lamp's tint, the dimmer, a fire's dial, and a club rig's strobes, sweeps and beats; the room's all-round light from `dayOf`; and the en-suite's lamp inside its own box. A vat hall keeps its own list, since its crowns are its light. A club keeps its own dark for its people.
- **Each person has their own key light.** `keyLight` in [gl/room-figlight.js](../../client/game/js/panels/gl/room-figlight.js) averages the places of the lamps and panes by how much each lights the person, the strongest counting for most (`FIG_LIGHT.sharp`). So the key moves smoothly as somebody crosses a room and never jumps from one lamp to the next. The figure's shaders take it as `uKeyP`, one uniform a person. A host that sets none (the street, the park, the Stage) gets the room's first lamp, as before.
- **They cast a shadow on the floor.** `createFigShadows` draws each person's own skinned body, depth only, flattened onto the floor along their key's direction, into a small map of the floor. One quad is then multiplied over the floor before the people are drawn. The shadow is parallel, never lower than 52 degrees over the floor (`elev`), so it's about the person's size and stays by their feet: taken from a ceiling lamp's point, a head threw three times its size. It's darker the more of the person's light the key is, and it leans to the house's painted shade. A record casts if it carries `floorY`, which `roomFigRecs` sets from the layout's `groundAt`: a stage's top and a stair's tread count, and a vat's sleeper has none.
- **Daylight.** The people take the day through the room's panes at the room's own strength (`INTERIOR_LIGHT.wins`), lamps on or off, so by a window at noon the window can be the key. With the room's panes switched off they still take a share (`FIG_LIGHT.day`).
- **Nothing was added to the lit fragment shaders** but the one uniform in place of `uLampP[0]`. The shadow uses the figure's existing depth program and a quad of its own.

`FIG_LIGHT` holds the switches (`globalThis.__figLight`): `on: 0` is the old light, `key: 0` the first lamp, `shadow: 0` no shadows. `__figLightStats` says who cast and why nobody did. The shadows follow `RENDER_TUNE.glFigShadow`, so they're off on a phone and with Settings' shadows.

Two traps found on the way:

- ⚠ **The room's floor is drawn pulled toward the eye** while you're inside (`INTERIOR_TUNE_PULL`, so it beats the street's ground). Anything laid on the floor has to take the same pull: as polygon offset in a layer of its own, or by facing up in the room's (`floorPullOf`). Without it the shadow lost to the floor it lay on, at any height under about 2 cm.
- ⚠ **A room's window light had never reached the game.** `winsNow` reads the built mesh's `windows`, and the mesh worker's field list (`MESH_FIELDS` in room-interiors.js) left them out, so only a room built on the page had any, which is the gates. They're sent now. At the Stage's strength they blew a glass-walled flat out to white at noon, because GLASS pushes a bright wall past white for its bloom where the Stage only tone-mapped it. So `INTERIOR_LIGHT.wins` is a strength now, 0.4, with the day's bounce at 0.1 (`winBounce`). A room's panes together count for no more than three (`winCap`, in a pane's own `k`: 1 a sash, 3 a glass wall), since a flat walled in glass has nine times a one-window room's and no one strength suited both. Tuned at noon on `zone_hf_sitting_back` and `zone_hf_chainfree_u1`; a room by night is unchanged. `wins: 0` is how rooms looked before.

[scripts/shapes/room-figlight.mjs](../../scripts/shapes/room-figlight.mjs) checks the sums: the key under one lamp, between two and beside a pane; that it never jumps; the shadow's angle; the floor's matrix; and which records cast.

Not done:

- people take no shadow from furniture or from each other, and cast none on furniture or walls, only on the floor;
- the mirror's and the probe's pictures have the people's new light but not their shadows;
- the street's close-ups still take their key from the first light in the list;
- the cost isn't measured: each caster's body is drawn once more, depth only, every frame.

## The Borderlands pass

After a style report (2026-11-03) asked for stronger shapes, gear and painted detail at much the same triangle count, the figure moved toward Borderlands' people. Most of it is paint and small pieces of gear; detail was given up where shape and line read better.

- **Proportions.** A narrower waist under a fuller chest (`TORSO`), squared shoulders on tops and sleeves (each cut's `shoulder` ease), hands at 1.18 (`HAND_K`), and the comic head harder in the cheekbone, chin and jaw (`FACE_STYLES.comic`). The face keeps its form normals from 10 passes of the diffusion rather than 40, so its planes hold.
- **Boots and a belt.** A boot's shaft over the trousers' foot to 0.235 m (`BOOT`), so trousers read tucked in, on a chunkier shoe whose sole line the walk still pivots on. A belt over the outermost layer at the waist (`BELT`), and a belted coat or jacket is cinched to it (`cinch` in `clothRings`, applied after the drape). The crowd wears both.
- **Collars.** Taller and flared, open lower at the front so a bowed head clears them (`collar.open`).
- **Gear, close up.** A bandolier from the left shoulder to the right hip laid on the outermost layer, a pouch on the belt, knee pads, and fingerless gloves (paint on the hands). Each is picked off the outfit's `rand` (`figureGear`, slots 18 to 22) and is part of the mesh's key (`figureKey`); the gear's leather, the pads and the gloves take their colours from short lists in gl/room-people.js.
- **The paint** (gl/figure-hd.js `paintCloth`), in bind space, so it costs no triangles: the yoke, chest pockets with flaps, side and sleeve seams, cuff and hem bands, elbow creases, a coat's waist pockets, trouser seams, cargo pockets and knee panels, boot soles, welts, laces and collars, the belt's buckle, the strap's stitching, wear at hems, cuffs, toes and on the gear, and a broad brushed value over all the cloth. A vertex's aux says which piece it's on (`FIG_PIECE`). A line is always darker than its cloth (the house ink, or a third of a dark cloth).
- **Hair cards** are two or three chunky clumps each, tapering to points, inked round the edge with a stroke of light down them.

## The face's planes

Two art-direction reports (2026-11-03) asked for Borderlands' faces: a strong jaw, a defined brow and cheekbones, sharp lines, and a silhouette that reads at every distance. Head on, the faces also showed a small dark moustache. Both came down to how a face is shaded and inked, so the fixes are shared by every close-up head: the rooms', Deadball's, the rink's and the street's.

- **The moustache** was the face painter (tools/modelshop/face-masks.mjs) and the light together. The painter laid a 2.4 cm shadow band under the nose, near-black nostrils, and ink folds from the nose to the mouth's corners that framed the mouth line; and lit off the real nose, a key from above put a dark band under the tip. The shadow is now under the tip only, the nostrils are small and light, and the folds are short creases off the nose's wings that stop clear of the mouth.
- **Designed planes** (form-normals.js `faceDesigned`). A comic face's shadows are shapes on planes, not its real curvature, so the face's normals are bent onto them: the brow's underside faces down (the sockets), the cheekbone's top up and the hollow under it out and down (the wedge down the cheek), the nose has two side planes (its shadow on one side), only a sliver under its tip faces down, the jaw's underside faces down, and the upper lip is held facing forward, so it's always lit. The field is smoothed three passes, so the terminator doesn't step along the mesh. The rooms' figure lights its face's form normals with it; the park's, the rink's and the street's heads draw one normal a vertex, so theirs lean 85% onto it (`faceLeaned`).
- **The head's shape** (`FACE_STYLES.comic` in actor-head.js): a sharper brow shelf (`browEdge`), higher, fuller cheekbones (`cheekHi`), a wider flat chin (`chinW`), and a corner at the jaw's angle (`jawSq`), so the head reads square from the front and in profile. The street's `real` head has none of them.
- **The inked atlas's lines**, after the reference: a heavier upper lid, the crease off the cheekbone, a short line under the eye, a furrow between the brows (deeper on a sterner face), and darker, more solid brows. `npm run actors:faces` re-bakes both atlases.

**Lines at every distance.** The silhouette carries through every level, because the crowd's body is the close-up clothes sampled coarsely: the shoulders (more on every cut), the belted waist, trousers that now follow the leg (`hug` 0.38) and a rolled cuff resting on the boot read the same from the cab. The close-up figure is always outlined, held to at least 1.8 px; the painted line work is heavier (a 1.4 mm half-width) and fades only where it would be smaller than a pixel. The street's people are always outlined too (2026-11-03), comic look or not: gl/actors.js draws every body and head first in ink, pushed out along its normals by 14 mm on the screen held between 1.2 and 3 px of a 900-tall picture and set 3 cm back along the eye's ray (`OUTLINE`), then lit over it; the depth prepass the city's own ink reads skips it. Only the billboard under 1.5 px goes without, where a line would be the whole figure.

**The park under the comic look** adds its lamp banks smoothly and steps once on their sum, and its bank and sun shadows are looked up further off the surface and stepped softly: stepped light by light, and hard-stepped on maps coarse at a close shot, a face under the banks broke into blocks.

## More cuts, and the Wildblood

**The city's cuts** (`FIGURE_CIVIL_CUTS`, picked off the outfit's rand) are the coat, the jacket and the tee, then:

- **a hoodie**: its hood down, bunched behind the neck (`hood`), drawstrings laid down the front, a pocket across the belly, and a knitted rib at the hem and cuffs that the cloth is cinched to (`rib`, a cinch in `clothRings`);
- **a bomber**: puffed (ease 0.024), cinched into a ribbed waistband, zipped, quilted in diamonds, with a patch on the left sleeve;
- **a duster**: to the calf (0.42), with a capelet over the shoulders (a `mantle` piece to 1.24) and a vent up the back;
- **a vest** over a shirt: the sleeves and collar in the shirt's own colour (`FIG_SLOT.shirt`), a V of shirt at the chest, welt pockets and buttons, all paint.

A cut's `front` says how the paint closes it (`FRONT_KIND` in gl/figure-hd.js). The cuts' order is their index in the shader, so new ones are appended.

**The wardrobe** (2026-11-08) is 25 more cuts on the same parts and fronts, all in the roll, weighted by `CUT_WEIGHT` in figure.js so tees, jackets, coats and hoodies stay the commonest and a robe or a maxi is rare:

| Kind | Cuts |
|---|---|
| Tops | `crop` (to the ribs), `longsleeve`, `tank` (no sleeves), `oversized` (loose, to the thigh), `oxford` (tucked), `rolled` (sleeves to the elbow, untucked) |
| Knits | `sweater`, `turtleneck`, `cardigan` (buttoned, to the hip) |
| Jackets | `cropjacket` (to the waist), `blazer` (the shirt's collar showing), `gilet` (quilted, the shirt's sleeves out), `uniform` (stand collar, buttoned) |
| Coats | `peacoat` (thigh), `parka` (quilted, hood down), `mac` (knee, closed), `labcoat` (knee), `robe` (shin, open over a tee), `poncho` (a cape to the hip) |
| Workwear | `coverall` (zipped; its trousers are its cloth) |
| Dresses | `shift` (sleeveless, above the knee), `dress` (short sleeves, knee), `knitdress` (long sleeves, calf), `maxi` (sleeveless, ankle) |

Fit is in each cut's numbers (`hug` close, `ease` off the body), and length is the hem: anything under 0.81 drapes between the legs and over a seat as the overcoat does. A layer is a cut's slots: a `slot: 'shirt'` sleeve or collar is a shirt under it, and front `open` shows a tee. **Underwear** () is six matched sets, never rolled, worn by name: `briefs` (sports bra and briefs), `boyshorts`, `bodysuit`, `baselayer` (long sleeves and leggings), `strapwrap` (pale bands with skin between and bright braces, after The Fifth Element) and `boxers`. A cut's `legs` cuts the trousers short (`hem` where the leg ends, `waist` where the seat starts), and the bottoms take the top's colour and cloth. The futuristic look is the paint: front `seam` lights a seam down each side, round the hem and under the bust in the shirt's colour (`flags.figure.shirt` sets it), inked either side so it stays flat.

**Underwear** (`FIGURE_UNDER_CUTS`) is six matched sets, never rolled, worn by name: `briefs` (a sports bra and briefs), `boyshorts`, `bodysuit`, `baselayer` (long sleeves and leggings), `strapwrap` (pale bands with skin between and bright braces, after The Fifth Element) and `boxers`. A cut's `legs` cuts the trousers short (`hem` where the leg ends, `waist` where the seat starts), and the bottoms take the top's colour and cloth. The futuristic part is the paint: front `seam` lights a seam down each side, round the hem and under the bust in the shirt's colour (`flags.figure.shirt` sets it), inked either side so it stays flat.

**Shape and necklines.** On the sculpted body, `bust` and `butt` (0 to 1, in the figure's key) size the chest's lobes and the seat's (`bustOf`, `buttOf` in figure.js); a woman rolls both off her id (slots 70 and 71) and `flags.figure` can set them for anyone. The clothes hull the body, so every cut follows. A low-cut top is a `neckline` [depth, half-width, V or scoop] painted as skin down the front with its edge inked (`uNeck`): the cuts `scoop` and `wrap` are in the roll, and `plunge`, `gown` and `corset` are by name. `flags.figure.neckline` cuts any top low.

More sets (also never rolled): `bikini` (a holographic film, front `holo`), `longline` (a longline bra and high-waisted briefs in a sheer hex mesh, front `hex`), `slip` (lace at the hem and neckline, front `lace`), `cutout` (a bodysuit with lit windows at the waist, front `cutout`) and `hexsuit` (a hex-mesh catsuit). All paint over the fabric in `paintOver`, after `fabricPaint`, or the fabric would repaint them.

**The body close up.** `bustOf` reaches 0.13 m of relief at 1, and the seat is a dome each side, tucked at the fold under it (`seatDome`). The bust bounces: a damped spring on the chest bone in gl/room-people.js (`JIGGLE`) gives each record a `jiggle`, and the vertex shader moves whatever lies over the bust by it, skin and cloth alike (`uBust`). The skin's torso carries a spine groove, shoulder-blade shadows, the dimples and folds of the seat, and moles and freckles (`bodyDetail`); the rib and abdominal lines are held back, more on a soft body. Gravity pulls both down: the bust's upper slope is long and flat and its fullness sits low, and the vertex shader adds a steady pull toward the floor whichever way the body lies. The seat has the same spring off the pelvis (`SEAT_JIGGLE`, `uSeat`) and a deep cleft. For a player in the mature layer ([systems-mis.md](../systems-mis.md)) the bare chest is drawn with nipples at the bust's apex (`uMature`, set from `render.js` as `__figureMature`); for everyone else it stays plain. The same gate draws the genitals at rest: a man's as relief built only into a mature-layer player's mesh (`groin` in the figure's key, `groinForm`), a woman's as paint, and the pubic hair as paint on both. They're static and have nothing to do with the mis plugin. The Figure Lab has `sex`, `bust` and `butt` controls, and a `mature` box, and `wear: body only` shows the shape bare.

**Hair that swings.** Long hair and beards move: a damped spring on a point behind the crown (`HAIR_SWING` in gl/room-people.js, on `bounceOf` as the bust is) gives each sculpted record a `hairJ`, and the vertex shader moves each lock by it (`hairSway`, `uHair`), more toward its tip and more the lower it hangs, so a ponytail or a long beard swings and a fringe barely stirs. The shell stays on the skull. How loose a cut is (`hairLoose` in figure.js) scales it, 0 for a crop, which gets no spring at all. The ink takes the same move, so the outline follows. Everybody but you has a looser spring that any movement throws, and a coat that a turn leaves behind ([animation-blending.md](animation-blending.md) step 12).

**The cuts and the facial hair.** Past the street's six there are 27 cuts (`HAIR_CUTS`, 6 to 32, the MORPHEX's list in client/shared/morphex-catalog.js), each drawn only by the sculpted figure and drawn elsewhere as its `base`. A rolled NPC on a close-up wears, half the time, one of the cuts whose base is their street style (`CUTS_OF_BASE`), so the street and the close-up still agree. `FIGURE_FACIAL` is the facial hair: painted areas (cheeks, chin, moustache, sideburns, soul patch, jaw strap, the bars) in any mix, plus locks of their own for `full`, `long`, `bushy`, `forked`, `braided`, `walrus`, `fumanchu` and `handlebar`. The Figure Lab's hair and facial hair menus list them all.

**Bottoms, hats and scarves** go with any cut and roll separately off the id (slots 72 to 74; women roll skirts, the Wildblood none of it). Bottoms (`FIGURE_BOTTOMS`) are `shorts`, `cutoffs`, `bermudas` and `capris`, which cut the trousers short as the underwear does, and `mini`, `pencil`, `aline`, `midi` and `longskirt`, a skirt piece from the waist over briefs that drapes between the legs and over a seat as a long coat's hem does (`FIG_PIECE.skirt` in `drape`). A cut with its own legs, or a top past the knee, ignores them. Hats (`FIGURE_HATS`: `beanie`, `cap`, `fedora`, `bucket`, `hardhat`, `flatcap`) are a crown and a brim rigid on the head bone in the shoes' colour, the crown's lower half inside the head; long hair can show through one. Scarves (`FIGURE_SCARVES`: `scarf`, `chunky`, `snood`, `bandana`) are a tube looped round the neck and a tail down the front, in the shirt's colour. The Figure Lab has a menu for each.

**The Wildblood** ([lore-wildblood.md](../lore-wildblood.md)) dress as the Thornwarren does at home, which is domestic, so there are no masks:

- a sleeveless **tunic** with a ragged hem (`jag`) and a woven band over it, and an ash handprint over the heart (a handprint in ash is the wearer's own);
- a ragged red **mantle** over the shoulders and both arms, cut to a point front and back (`point`), with the tally over the heart in ash: a stroke for each Gift, a ring for each Lesson, the rings bigger;
- linen **wraps** on a forearm and both shins, **marks** in their pigment on the face (one of four patterns) and the backs of the hands, the order's palettes for the cloth and hair, skin tinted and eyes gone amber;
- **changes**, one or two a person (`body` in `buildFigure`): a mighty arm (its sections and hand scaled, so the cloth hulls it too), a thornhide right forearm (thorns, and bark plates parted by cracks in the paint), horns from the brow, claws, a necklace of teeth laid on whatever is outermost, and salvaged goggles up on the brow in Halcyon blue, the only blue a Wildblood wears.

An NPC of the order is dressed so in a room: plugins/roomstage sends an NPC's `order`, and `dressOf` in gl/room-people.js maps it. The room already names everyone over their heads, so the dress tells a viewer nothing the tag doesn't; the street's figures still carry no order, for the reason in [street-figure-heads.md](street-figure-heads.md). Players aren't dressed by their order yet.

The Figure Lab's `dress`, `changes` and `cut: one of each` show them.

## The sports' people

Deadball's players and the CPhL's skaters have their own bodies, built for how they're seen. Measured on 2026-11-03:

| | Close-up figure | Deadball player | Rink skater |
|---|---|---|---|
| Triangles a body | about 28,000 | 14,400; 27,400 at the comic look's near level; 7,700 and 3,200 far | 5,700 to 8,100 close up (level 2); 2,200 to 3,300 near; 800 to 1,500 far |
| Built | once, GPU-skinned | once, GPU-skinned | on the CPU, every body, every frame |
| Closest use | arm's length in a flat | the broadcast's close-ups | a fight; the winner's head and shoulders at 9 ft |

Brought to the same level, within reason:

- **Every close-up face is the same.** The park's players ([gl/ballplayer-mesh.js](../../client/game/js/panels/gl/ballplayer-mesh.js)) and the rink's heads ([gl/arena-heads.js](../../client/game/js/panels/gl/arena-heads.js)) use the `comic` head and the inked atlas always, as rooms walked in GLASS do. Caps and helmets fit the comic skull (`skullPoint(..., 'comic')`), and the goalie's mask is moulded round it. The rest of each view keeps following the Cel Shading setting.
- **Deadball's bodies were already at this level** (shaped kit lofts, deltoids on the collarbone, cleats, gloves, a bat grip, the kit atlas), so their bodies are unchanged.
- **The rink has a third level** for bodies whose head is over 64 px on screen ([gl/arena-mesh.js](../../client/game/js/panels/gl/arena-mesh.js) `buildBody`, picked in gl/arena.js). It has everything level 1 has, plus profiles refined between their stations on a Catmull-Rom curve, 30 sides to the sweater with a squarer section (`loft`'s `pw`), 18 to a limb, 16 to a tube, and a finer shoulder pad and helmet. Only the few bodies filling a close shot get it; the 14 men are still rebuilt every frame, so the broadcast's wide shot costs what it did. [arena-smoke.mjs](../../scripts/shapes/arena-smoke.mjs) budgets level 2 at 12,000 triangles, 11,000 for a goalie.

Under the comic look the sports' people and the rooms take the same comic light as the close-up figure ([comic-ink.md](comic-ink.md#the-comic-light-as-built-2026-11-03)), the sports' heads with their normals leaned onto their form.

Not done: an official's stripes stop at his shoulders (only the torso carries the jersey texture), and the rink's shoulder pads are plain caps of the jersey's colour.

## Hands and arms

- **The fingers fold at their joints.** Each finger of the sculpted hand bends at its knuckle, its middle joint and its last joint in turn (`handXf` in gl/figure-hd.js), each joint blended over a few millimetres so the skin creases rather than snaps. `fingerJointsOf` in figure.js reads the joints off the hand as it's built. A curl of 1 is a closed fist and below 0 straightens the bend the hand was modelled with. The first version swung each finger about its knuckle as one arc, which couldn't close past a loose claw. The normals bend with the points, so a curled finger is lit as one.
- **Each finger has its own curl**, the thumb its curl and how far it's brought across the palm, and the fingers fan apart: twenty angles a hand (`uHandL`, `uHandR`, from `handPose`), and each forearm's turn (`uHandX`). Named shapes are in gl/figure-hands.js (`HAND_SHAPES`): relax, rest, tense, spread, claw, fist, open, flat, cup, pinch, cig, tool, syringe, pipe, rag, point. `bendPoint` there is the same bend in JS, so `pinchOf` finds where a pinch really closes.

### The hands study (2026-11-28)

Every human hand you see close up is this one: ROOM's people, players, mutants, the street's near people, the first-person looks at your own hands and the optional Deadball figure. What changed, and why:

- **The fingers fold at their own joints.** The joints were baked into the shader at one hand scale (1.15) while `handScaleOf` builds hands at 0.85 to 1.1, so the pivots missed every hand's real joints by up to 2.5 cm, the last one past the fingertip, and a fist stretched finger edges to x3.9. The shader now takes each figure's hand scale (`uHandK`: both hands' scales, and how much longer a spidery hand's bones are) and moves the joints onto that hand (`handJ`); `jointsAt` and `bendPoint(…, k)` do the same in JS. The grips and the bat gate made the same mistake as the shader, which is why nothing caught it.
- **Comic-big proportions.** The palm was 8.2 cm under 8.3 cm of middle finger, a child's or a mitt's. `HAND_PALM` is now 10.4 cm (a real palm is about a third longer than its middle finger), the thumb's bones are longer with it (`THUMB_BONES`), and an average hand is 19.6 cm, wrist to middle fingertip, a little over life as a comic draws hands. Anything fitted on the old hand goes through `handDown`, and the shader's hand paint through `handY`, so it keeps its place.
- **Fingers set to the palm's edges.** The four fingers spanned 6.8 cm of an 8.6 cm palm, so its corners stood out past the index and the little finger. `HAND_FINGER_Z` sets the index straight on from the thumb-side edge and the little finger from the outer one, and the palm narrows and rounds into the knuckle line to meet them.
- **Knuckles and joints.** Each knuckle is its own bump with a dip between (they were soft enough to run together into one roll across a fist), and its head stands a little toward the fingers. Each finger is full at its joints and narrower between them, the back of each joint swells over the bone, and in paint each knuckle is lit on top with a line under its rim, with a faint tendon back to the wrist.
- **The thumb opposes.** A full curl was 0.61 rad over all three joints; `THUMB_SPLIT` is now about 1.5 rad, and as the thumb swings across the palm it rolls on its own length (`THUMB_ROLL`), so its pad comes round to face the fingers'. The fist, the point and the pinch have thumbs fitted against the bent fingers (`tj` or a full `j`), and the pinch closes the index on the thumb with the other fingers falling behind, where before the middle finger met the thumb.
- **Nobody's hands are the same.** A clip that says nothing of its hands left everybody's at one curl on every finger. `shapeOfGrip` now gives a cascade (index least, little most), and a free hand is `idleHand(id, mood)`: the person's own rest shape, never quite still, closed by temper and resolve, busy with fear and puzzling, opened by ease, thrown wide by shock. Hand shapes ease over 0.3 s across a change of clip (`blendHands` in gl/room-people.js) instead of switching at the fade's middle.
- **Nothing in what's held.** After a grip is worked out, `clearOf` opens any finger still inside the thing; the pinch search keeps the fingertip out too. The note, card and wad went in by up to 11 mm, a mug's middle and ring fingers by 8.
- **Nails, creases, outlines, gloves.** handSculpt marks every finger and thumb point's way round (`uv.x`, 1 the back) so gl/figure-hd.js paints a nail on the last bone's back with a line round it, creases across each joint, and a contour line wherever a finger turns from you (the ink shell outlines only the figure's outer edge, so a finger over the palm had none). Gloves are fingerless or full (`gear.gloves: 'full'`, about a third of them), a full glove with a seam across each joint and no nails.
- **One surface from the forearm to the fingertips.** The palm's wrist rings are weighted as the forearm's end is (`armW`), so the two don't part and kink as the wrist bends. Each finger's root flares a little into its knuckle and lights as the palm it comes out of (its first centimetre and a half takes the palm's form normals), and the finger outline fades out there, so no ring is drawn round the join.
- **A wrist can't fold back.** `limitWrist` (gl/figure-reach.js) runs last in `finishArms`: a hand bent past a real wrist's reach (`WRIST`: about 80° to the palm, 70° back, 25° to the thumb, 40° to the little finger, inside the ellipse those make) is turned back to its edge about the wrist; the turn about the forearm stays the forearm's. A hand that was reaching for something then reaches again, so the shoulder and elbow make up what the wrist can't. Sixty of the clips went past somewhere, the worst `handsOut` (78° back), `panicPhone` (86° back) and `drink` (60° sideways to aim the bottle). The elbow needed nothing: the reach is a two-bone solve that bends to the side the clip gave it.
- **Gestures shape the hands.** 195 clips said nothing of the hands, so a shrug, a knock and a scream all left both as the person's own at rest. `GESTURE_HANDS` (gl/figure-reach.js) gives about 70 of them a shape for each side, mixed over the person's own by a weight so two people still differ: talking loose, a shrug and hands held out open, a startle and hands up spread, a scream flat to the face, a plea clasped, a knock and a fist pump closed, wringing and shivering tense, a handshake and a steering wheel clasped. Two shapes came with it, `loose` and `clasp`. A clip with its hands in `CLIP_HANDS` keeps them; the gate fails a clip in both.
- **Claws fold with their fingers.** A claw was a rigid part on the hand bone, so a clawed fist left five claws in the air where the straight fingertips had been. Each claw now carries its finger's tag (`clawMesh`; gl/figure-hd.js reads a horn-slot vertex with a finger's tag as a claw). A fist then drove the four finger claws up to 11 mm into the palm and out of the back of the hand, so a clawed hand with nothing in it closes like a beast's (`clawedHand`): its knuckles kept to `CLAW_KNUCKLE` (0.3 rad) and the curl given to the joints past them, so it hooks instead of balling up. A claw is its finger's nail grown out: a plate over the whole nail bed, two thirds of the finger's width and standing on its skin, running over the tip into a point hooked toward the palm, sized by each finger's own tip (`tips` carry `r`, `bk` and `nail`). It was a 5.8 mm spike stuck on the fingertip, wider than the finger, over a painted nail; a clawed hand paints no nail (uMut's `CLAWED` bit in gl/figure-hd.js).
- **The far hand matches.** The lite level's fingers were five-sided and its palm ten round, too coarse for four knuckles or a straight edge into the index and the little finger. They're six and fourteen, about 220 triangles a figure; the phone figure's budget had about 650 to spare. The gate bends it too, and a Wildblood's spidery hand (`SPINDLE`) about its own joints.
- **The gate.** `scripts/shapes/hands.mjs` holds the joints to the mesh at three scales, every shape and a spread of resting hands to x0.5 to x1.5 of edge length, the pinch, every grip to 2 mm of its object, the wrist limit and the hand's length. Measured references: [bibliography.md](../reference/bibliography.md).
- **The forearm turns, not the wrist.** A forearm's turn (`uHandX` z and w) goes on along it from nothing at the elbow to all of it at the wrist, and the hand's bone carries all of it (`twistHand` in gl/figure-reach.js), so a turned hand doesn't wring the wrist.
- **A hand arrives where the clip meant it to.** The clips pose an arm by its joints' angles measured on the average body, so on anybody else, or sat lower, a fork stopped short of the mouth or went through the cheek. `finishArms` (gl/figure-reach.js) runs after the pose: for the clips that take something to the face or the arm (`CLIP_HANDS`) it sets each hand's shape and what's in it, and as the clip brings the palm near the goal, a two-bone reach takes the tip of what's held onto the mouth, the nose or the crook of the other arm, keeping the elbow on the side the clip put it. A bottle, a fork or a needle is turned at the wrist to point where it's going, and a bottle comes in base up. Other clips keep their old grips (`GRIP` in gl/room-people.js).
- ⚠ **Never index a constant array with a variable in the figure's shaders.** ANGLE's D3D back end turned the joints' tables into code that took the driver minutes to compile; the lit program failed to link with an empty log and the GPU process hung, and Chrome then turned WebGL off until a restart. The joints are picked by a chain of selects (`FINGER_GLSL`).

## Feet

A standing clip says where the feet are, and the legs are solved to them (`plant`, [actor-plant.js](../../client/game/js/panels/actor-plant.js), built 2026-11-16). A clip that bends a knee or swings the hips by setting leg angles moves the feet with them, because a foot hangs off the pelvis: the Cherry Pit's dancers slid a planted foot at up to 4 m/s and floated the other 7 cm, and `idle` held its relaxed foot 2.4 cm off the floor for everybody.

- **Footholds.** Each foot has a place on the floor, a heading and a heel. With `ball` the place is the ball pad, so a foot turning on it swivels there. Nothing the hips do moves a foot; the knee is turned to point over it.
- **Weight.** `weight` is the share on the left foot. The hips go over the support, and a free foot that the hips leave goes up onto its ball instead of hovering. `sink` lowers the hips, which is how a knee bends.
- **Dancing** is `footwork` in actor3d.js: the weight from foot to foot on the beat and staying there, the free foot on its ball with the heel turned out and the knee in, the free side's hip dropped.
- **A foot that leaves the floor** goes straight up first (`lift`), and only then into the clip's own angles (`liftLeg`): a kick, a stamp, a stumble.
- **Heel up, the foot hinges on its ball pad**, the front of the flat of the sole (`footPivot`). The old hinge at the ball joint stood on the toes, 2.7 mm higher than the pad, so every heel-off hopped the foot and skidded it forward.
- **Walking close up is ROOM's gaits** (actor-gait.js): `gaitFor` gives anybody with no habit `walkEasy`, never the street's joint-curve `walk`, whose trailing toes slide about 4 cm sideways each push-off. A gait's planted foot points along the walk (`aimFoot`), not with the hips, which turn up to 9° each step; it rolls along its own toe-out; a drunk's wander is in the swing, not the stance.

[actor-feet.mjs](../../scripts/shapes/actor-feet.mjs) gates every standing clip: a foot on the floor may not slide faster than 0.12 m/s, and no foot may hang more than 6 mm up unless the clip is in `LIFTS` with its reason. A ROOM gait still overreaches late in its stance (up to 3 cm a frame for a third of the cycle, 7 for the limp), which drags the trailing foot a little. Raising that heel to reach traded it for a slip the gaits gate caught, so it's open.

## Holding things

Built 2026-11-16. What a hand holds is held as the thing is shaped, not in one shape for everything.

- **Each thing has a grip** (`GRIPS` in gl/figure-grips.js): its shape as a distance field (boxes, cylinders, capsules, a mug's ring), where it sits in the hand as a whole frame (x along it, y its face, z across), and the hand's pose round it. `gripOf(kind, side, k)` works one out per side and hand scale and keeps it; `gripReport` gives each finger bone's distance to the surface, which is how the grips were tuned.
- **A wrapped grip closes on the thing.** The fingers start open and each one's three hinges fold together; as a bone meets the surface the hinges behind it stop and the ones past it go on (`closeOn`, after GraspIt), so a finger wraps an edge instead of stopping straight at it. The thumb's start is searched once over its root and swing for the place that presses back hardest against where the fingers press, then closed the same way. Bottles, cans, glasses, the phone, a deck and a notepad are held like this; their fingertips sit within about a millimetre of the surface.
- **A precise grip puts the thing where the fingers are.** A pen or a fork eaten with (the pencil grip) sits on the side of the middle finger's tip under the index's pad and lies back over the web; the knife and a European fork (overhand) run under the straight index to the heel of the palm. A pill, a note, a card or a wad is pinched: the index and thumb each reach (`fingerOnto`, `thumbOnto`) for either side of one point. The pose is set by hand and the thing placed from the bent fingers, so it stays in them.
- **For a phone, a meal and a mug the thing's place comes first** and the hand is put round it (`placeHand` in gl/figure-reach.js): the hand's matrix is the thing's frame times the grip's undone, the arm reaches for that wrist, and what the hand's turned about the forearm goes to the shader's forearm turn.
- **The phone** (`phonePlan`): looked at, it's 31 cm along the line of the eyes, a little below where the face points, with the screen square to them. The right hand cradles it, its long side along the knuckles and the fingers over the far edge. Most people tap with the left index, which comes up from below at an angle; about a third use the right thumb instead, and every `phoneScroll` does. What the finger or thumb does comes off the id and the clock: a run of swipes up the glass, a few taps, a rest. On a call (`panicPhone`) the speaker's at the ear and the foot by the mouth, so the wrist sits under it and the elbow hangs down and forward.
- **A meal** (`mealPlan`): sat at a table the server sends the table top (`meal.at`, plugins/roomstage/npc-life.js) and the plate goes on it in front of them; anywhere else it's on the flat of the left hand. At a table each person eats one of three ways, fixed by their id (`eatStyleOf`): European (fork tines down in the left, the knife sawing in the right, the fork to the mouth), zig-zag (cut that way, then the knife down on the rim and the fork over to the right) or a fork alone. A bowl or a tin gets a spoon. A bite follows the clip: how close it brings the right hand to the mouth.
- **Small motions** come off the clock: the knife's saw, the thumb flicking a counted wad, the pen's point going along lines on the pad (`write`).
- **Finger contact**: a round grip passes its cylinder to the shader's `uHold`, so skin bent into it lies on its surface, as the batters' hands do on the bat.
- **The Figure Lab** keeps the last frame's records on `window.__fig.recs`, and a console can give its bodies more through `window.__fig.extra` (a meal: `{ meal: { d: 'eggs', s: 'eat', at: [0, 0, 0.75] } }`), which draws the plate as well.

## Contact with the furniture

Built 2026-12-22. Somebody idling in a room puts their hands or their back on what's round them. [gl/room-touch.js](../../client/game/js/panels/gl/room-touch.js) (`touchOf`, `TOUCH.on`) works out what from the room's layout and where the body stands and faces, nothing else, so it's the same every frame and for anyone stood there. No person is special-cased.

- **At a bar or a counter.** Stood with nothing to do, facing a top 0.85 to 1.25 m high whose edge is 8 to 45 cm in front of their feet: both palms flat on it a hand's width in from the edge, or one (by their id), the fingers forward and turned in a little, and a lean of 0.1 rad onto it. They idle from `atBar` (actor3d.js), mostly the clips that leave the hands free.
- **At a table or a bar, sat.** A table (not a coffee table) or a counter top 0.62 to 1.2 m high within 0.6 m in front of the seat: the forearms on it, the hands 24 cm in from the edge and close together, the fingers turned in, and a lean of 0.3 rad from the small of the back and the chest with the head brought back up.
- **At a chessboard, sat** (a table whose form is `games`). One of six ways to rest on its near edge with the hands off the men ([gl/figure-rest.js](../../client/game/js/panels/gl/figure-rest.js), told in [systems-chess.md](../systems-chess.md) "Waiting"). Any table in front of the seat comes before the chair's own arms, so somebody in an armchair pulled up to one sits at it.
- **Reaching from a seat** (a `reach`, a chessman). `leanToReach` (room-people.js) bends the back and brings that shoulder round until the arm gets there, at most 49°; the other hand keeps its place.
- **In an armchair or at a sofa's end.** Leaning on one armrest with the other hand in the lap (half the time), an arm on each where they're near enough, or both hands in the lap, changing every 24 to 46 seconds (`armRestAt`, gl/figure-rest.js). The elbow goes on the armrest and the forearm runs up it, with the trunk tipped a little toward it (`armTrunk`). An armrest further off than an arm goes comfortably is left alone, so in a wide seat it's one arm or neither. Until 2026-12-29 only the palm was placed, which left the elbow inside the shoulder and up to 26 cm behind it and the forearm out sideways, in every armchair there is. `scripts/shapes/arm-rest.mjs` plays it at every width. The arms' widths and heights are the drawn ones: the armchair 14 cm and 0.6 m (gl/room-fittings.js), the wing chair 14 cm and 0.67 m, the sofa 20 cm and 0.64 m (gl/room-mesh.js), the chesterfield 25 cm and its own height (gl/room-hotel.js).
- **Back to a wall.** Stood within 18 to 60 cm of a wall, their back square to it within 28° and not in a doorway: they lean on it (`wall`, actor3d.js `leanWall`), stood `LEAN.wall` off it as the street stands its leaners, the body moved back or forward to that.

**How a hand goes on.** room-people.js carries each point into the body's bind space as it places the body (`handsInBind`), and `finishArms` takes them as `touch`: the palm laid flat (`palmFrame`, a flat grip's frame turned so the fingers point where they're asked and the palm faces `d`, down unless it's said) and put there by `placeHand`, the shape eased to `flat`. Only a hand the clip leaves free takes it: nothing held, nothing the clip or a reach puts it to, and the idle being one of `touchFree`'s, weighed through the idle's own blend (`touchWeight`), so a hand eases off as a clip that wants it starts. A point out of the shoulder's reach (0.57 m to the palm) is brought in toward the edge, never past it, or left to the clip. The table tops and the walls still have the last word (`onSurfaces`, `offWalls`).

Shots: the Figure Lab, furnished from the console (`__fig.L.placed`, `__fig.L.spec`, a scene of boxes through `R.setRoom`), and the bar at Anchovies in the Room Lab, in GLASS.

Sitting down onto a seat and getting up off it, and how each person sits once they're there, are [animation-blending.md](animation-blending.md) steps 7 and 8.

Not built: a shoulder on a wall (only the back), an elbow placed on an ordinary table as a target of its own, as it is on a chessboard's rail (the forearm lies along the top when the table is near, and the hands rest at its edge when it's far), and a lean on a counter for staff (they have the `counter` clip).

## Taking a blow

Built 2026-12-22, as a layer: see [animation-blending.md](animation-blending.md) "5. A blow taken". The spine, neck and head give along the blow and recover on springs, the arms follow, and a heavy blow takes a step back (`hitStep`). It replaces the knock of the bones after the look (`impactBones`) wherever the layer stack runs.

## What else changed

- **The shoe sole is a rocker** (`shoeSole`): flat under the ball, the old crowd shoe's curve to the toe, rounded at the heel. The root solve pivots on that line (`figureSole`), not on six points along a flat one, and it pins whichever sole is lowest rather than the foot with the lower ankle. With the old rule, in double support it pinned the leading heel while the trailing toe was still the lowest thing on the body, and the toe slid.
- **The walk lifts the ankle 7° in late swing**, not 4°, so the flat sole clears the ground; at 4° the ball brushed it, and the solve then pinned a swinging foot.
- **The walk's stride is 1.623 m**, up from 1.517, because the solve now pivots where the shoe actually touches. A walker's phase follows distance (`actorStrideM`), so feet still plant.
- **The crowd stands half a millimetre taller**: `top` is 1.776 m against 1.7755 before.

## Checks

[scripts/shapes/figure.mjs](../../scripts/shapes/figure.mjs) builds every cut, hair style and level. It checks:

- vertex budgets, and that every mesh indexes as UNSIGNED_SHORT;
- finite points, weights summing to one, and bone indices on the skeleton;
- every built part wound outward;
- no torso skin left under a coat;
- card roots above the hairline and no card across the face;
- the sole never under the ground line;
- the crowd's coat within 20 mm of the close-up coat at every height from the knee to the shoulder (16 mm at worst, at the shoulder).

[actors.mjs](../../scripts/shapes/actors.mjs) and [actor-head.mjs](../../scripts/shapes/actor-head.mjs) gate the crowd's bake as before, unchanged.

## The sculpted revision

A revised figure on the same rig is in review behind a switch: [sculpted-figure.md](sculpted-figure.md).

## Mutations, seen

A mutation (`content/mutations`) shows on the close-up figure through `MUTATION_LOOK` in `figure.js`. Each id maps to mesh keys on `body` (part of the figure's key), paint bits (`MUT_PAINT`, uniform `uMut`, painted by `mutPaint` in `gl/figure-hd.js`), or both. A Wildblood rolls one or two (`wildMutations`); `flags.figure.mutations` names them instead.

- **Paint:** scales in patches or all over, mottling, chameleon ground colours, freckles, weeping sores, dark or charged veins (charged ones glow), scars, gills, the maw, and a coat torn across the back where something grew through it.
- **Rigid growths:** a third eye, compound eyes, long ears, bone blades, spurs, a carapace and the vestigial tail.
- **Grown bones:** a second head, four spider legs, three tentacles, the long tail and the wings ride `FIGURE_XBONES`, bones after the 19 that clips drive. `growBones` in `gl/room-people.js` poses them each frame off their parents. No clip knows them and the crowd's bake doesn't use them. A second head is modelled as the head and carried to the shoulder by its bone, so its face paint works unchanged; it keeps its mouth shut and blinks on its own clock.
- **The grounded set** (the X-Men look, an experiment): spider limbs are a second pair of human arms on `arm2*` bones that copy the real arms' motion bone for bone; echolocation and predator senses grow cupped bat ears; thickening and bio armour are pebbled, creased hide; chameleon is one colour over all the skin (`uMutC`); thermal vision and the membranes give solid yellow eyes. The Wildblood roll leans on these, and the fantasy growths are rare.
- Each person's changes share one accent colour (`mutCol`, `flags.figure.mut_accent`).
- Only the close-up levels draw them. The street crowd doesn't.

## The fine face (prototype)

A denser sculpted head, behind the Figure Lab's `face: hd` box and off everywhere else. `faceHd: true` on `buildFigure` (it's in `figureKey`) builds the head on `HEAD_HD` in actor-head.js instead of L0. That level has L0's rings and columns with two more between each pair through the face and one more over the crown, which comes to 62 rings and 27 columns a side. The head goes from about 1,200 vertices to about 6,300, and the whole figure from about 13,300 to 19,600. HEAD_HD isn't in `HEAD_LEVELS`, because the street never draws it.

- **Its face style** is the head's own with `+hd` (`hdFace`): fuller lips and nose wings, and softer elsewhere. The cheekbones are flatter and broader (`cheekS` widens them) over a shallower hollow, because in profile they stood out as a triangle. The brow is rounder, the jaw gentler, and the folds stay as they were, because deeper ones shade the philtrum into a moustache.
- **Its ears are modelled** (`addEarFine`): a rolled rim over the top and down the back, the groove and the ridge inside it, the bowl, the flap in front of it and a full lobe, with the rim curled over the edge. They stand further off the head than the plain ear, so the hair doesn't cut across them.
- **Its designed normals** diffuse for 40 passes, smooth for 10 and lay the planes on at 70% (`faceDesigned`'s arguments).
- **Its face and neck vertices carry aux 0.25, and its ears 2 plus the bowl's depth.** gl/figure-hd.js reads these to hold back the paint the geometry now carries:
  - the face's plane shapes go to 30%, the hair's shadow on the forehead to half, and the lines between the brows and from the nose to the mouth are lighter;
  - the neck's bands for its two ridges go to 20%, and its jaw shadow and notch to half;
  - the ear's painted folds are dropped;
  - on the mouth, the lips edge softly (the lower one most), there's less ink round them and under the lower lip, and the teeth are greyer. The nostrils are smaller and lighter;
  - the third tone is a third gentler, the hatching on the face and neck is down to a third, and the shut-in shadow is off on the face, where it filled the hollow under the nose.

`scripts/shapes/figure.mjs` checks that it builds finite at three heads, still indexes as UNSIGNED_SHORT, and leaves the phone figure alone.

## The eyes from below

Seen from below, every close-up figure's eyes went black, fine head or not. Three things caused it, and all three are fixed for every real eye:

- **The ball's lid shadow was painted on the ball's own top.** From below, the top of the ball is what shows through the opening. The shadow is now traced: the ball's aux holds the skin's depth over the eye (`eyeParts`), and the shader follows the line of sight from each point out to that depth and shades only where it passes just under the upper lid's edge. Head on, that's the same band as before.
- **The upper lid's whole underside was lash line.** From below, all of it shows. The ink now keeps to the lid's front-lower edge, and keeps closer to the bottom of the lid the lower the camera is. The part behind it, toward the ball, is skin in shadow. Front and back come from the lid's normal in the head's own space.
- **Lines of sight passed the ball and went into the head.** There they met the ink's outline shell, drawn black 2 cm behind the face. A lining (the `socket` part) now runs from round the ball to just behind the skin past the opening. It shades from the ball's greyed white to the pink inside of the lids.

The head's own space comes from the screen derivatives (`bindMat` in gl/figure-hd.js): over a pixel the head is rigid, so the map between the bind and world positions' slopes turns a world direction into the head's.

## The target sheet pass

Started 2026-11-21 against [the NPC model target sheet](../reference/concept-art.md#npc-model-target-sheet), A/B in the Figure Lab on one man and one woman dressed as the sheet's.

- **Cloth is quieter.** A rule that chipped any bright cloth back to dark ran over the whole garment and speckled it. It's kept to hems and cuffs. Grime is broader and fainter, knit stitches and leather's cracks are faint.
- **A man's build** (`SCULPT_BUILDS.average`) has a fuller chest over a narrower waist and hips, and `thigh` on a build moves the tops of the legs.
- **The shoulder.** The deltoid was a pad: the upper arm was slimmed 17% under a deltoid at full size with 14 mm of relief on it, so the shoulder stood 3 cm proud of the arm over 7 cm of its length. Hanging, that was a knob; on a raised arm it was a lump pointing up. Now the upper arm keeps nearly its size (`upper` on a build thickens it without the hands, which `arm` scales too), the deltoid has less relief, and the two run into each other over about 12 cm (`ARM_SHAPE` in `partsFor`). Its cap is a little further in, and the torso stays wider under it. A sleeve's top ring sits 3 mm under the cap, not 12, so a sleeve's shoulder is round instead of a box. A mesomorph's arms hang closer to the body (`abduct` 0.065).
- **The shoulder, second pass.** Three things still broke the join. The bare torso drew its own line down its side at the shoulder, which showed between the chest and a hanging arm; the ink leaves it out there (`trunkWidth`). The deltoid's outer side was shared with the chest, so on a raised arm it lagged and sank; it's all the arm's now (`armWS`). And the torso's own shoulder stopped at 15 cm, so a raised arm left a notch between the neck's slope and the deltoid; its top rings are wider, and the round is 18 mm taller.
- **The jaw** (`squareJaw` in actor-head.js, the fine head only). In profile the chin was a wedge and the jaw ran straight from it to the ear. A head with a `jawSq` now gets a corner level with the mouth, a broad chin with a flat front, a level underside, a shorter nose and flatter lips.
- **Faint lines** (`gFaint` in gl/figure-hd.js). The paint gathers hairlines (under the cheekbone, the front of the jaw muscle, the socket's rim, the temple, the brow ridge, round the chin, the lit side of the nose, the neck's tendons) and `main()` draws them after the light is known: a trace facing the key light, firm in shade. More lines belong on it before the bold ones get any heavier. It also carries crow's feet, two creases in the lower lip, one across the forehead and the fold off the mouth's corner.
- **Hatching.** A hard face's mid tone is hatched in clumps, the beard's shadow is hatched down the sides of the jaw, single hairs stand off the brow's edge, and the jaw throws a near-black shape on the throat. Even hatching across a cheek read as wood grain, so every hatch is broken by noise.
- **The arm's lines** (`paintBody`, the sleeve piece). The arm had lines on its outer side only, so from the front or behind it was flat tone. It now has the deltoid's edge, the biceps' contour, the elbow's crease and the forearm's two muscles in front, and the deltoid's edge, the triceps' two heads, the point of the elbow and the extensors behind. They're gathered on `gMid`, a second weight that holds most of its strength in the light.
- **Arms.** A build's `fore` thickens the forearm as `upper` does the upper arm; the average build has both. The dome has a ring at 1.4365 to round its top, in place of one at 1.35, so the triangle count holds.
- **Boots.** A fuller shoe with a longer toe, a higher instep, a shaft to 0.30 m, and a sole that lifts under the arch, so there's a heel. The paint has a thicker sole with a tread, a strap round the ankle with a buckle, and laces to the collar. The line the walk pivots on (`SOLE`) is where the clips were tuned.
- **Boots, second pass.** At 0.30 m on everybody the man's read as wellingtons. The sculpted man's stop at 0.235 m with the trousers' cuff on top; a woman's stay at 0.30 (`BOOT.top`, `BOOT.tall`, and `bootTop()` in the shader, which have to agree). The shaft follows the leg (`ease` 0.009, `hug` 0.55) instead of standing off it.
- **Dress sandals** (`boots: 'sandal'`, `sandalMesh`). The bare foot on a thin sole, a band over the toes' roots, one over the instep, a strap round the ankle and one down the heel, on a 45 mm heel. The heel is made in the mesh alone: everything behind the ball is turned up about it (`heelPose`) and the shin's skin drawn up about 2 cm from mid calf (`ankleLift`), so no clip changes and nobody stands taller. The turn follows a shoe's last (none under the ball, steepest through the arch, nearly level under the heel); turned as one board the foot was a ramp. The bare foot is a shoe's last too, so for the sandal its heel is shorter and narrower, its instep draws in to a ridge, and its ankle end leans in under the shin and closes to the shin's round. The shin's ankle bones, 8 mm proud a side, are held in below 0.17 m: a boot hides them and a strap showed them as a lump. A woman in a dress rolls them about half the time, never for bed, the house or the bath (`sandalFor` in gl/room-people.js); `flags.figure.boots` settles it either way. Only the levels with toes have them.
- **The bare foot's toes** (`bareSection`, `bareFootMesh`). The foot is a shoe's last cut off across the ball, and its toe box stood 4 cm high to the cut, a wall with the toes coming out from under it. From the ball forward its top now comes down to the toes' height, lower toward the little toe, and its front edge runs back as the toes' roots do, so the outer toes aren't inside it. The toes sit on the sole, side by side across the foot's whole width: the big toe's inner edge carries on the inside of the foot and the little toe's outer edge the outside. They were bunched in the middle three quarters of it.
- **Toes that grow out of the foot.** Each toe's root starts 2 cm back inside the forefoot, as tall as the foot there and wide enough to run into its neighbours, then narrows to its own size, waists at the joint and swells to the pad. The foot's own end ducks under the roots. They were five tubes pushed through a flat end.
- **A woman's build** (`SCULPT_BUILDS.woman`). An hourglass: the waist at 0.71, the hips at 1.22, the thighs' tops 8 mm out, a smaller deltoid (`delt`) on a slimmer upper arm, and a little less yoke than the man's (`yoke` 0.85; the deltoid's round closes sooner over less yoke, since its height can't change by build: every build keeps the same rings, which the street's body offsets pair vertex for vertex). A fitted dress goes with the thigh from just under the hip (`skirtFitted`): let go as gradually as a coat's skirt, a thigh that swung out came through it.
- **The whole body's anatomy on the faint layer** (`faintAnatomy`, the `ANAT_AB`/`ANAT_K` table in gl/figure-hd.js). 43 lines: the torso front and back, the leg front and back, and the arm's, each with a strength for a hard body and a soft one. To add one, add a row and move the ranges in `faintAnatomy`.
- **Nothing joins the arm above the armpit.** Three things drew a line up between the arm and the body to the top of the shoulder: the arm's outline on faces turned a little to the front or back, the torso's own outline beside the arm, and the baked crease shade where the arm lies against the body. All three stop at the armpit now (`joinWidth`, `trunkWidth`, and `ao` in the lit shader's main).
- **One loop, no derivative per line.** Written as a call each, with an `fwidth` in every call, fifty lines lost the WebGL context while the shader compiled: D3D inlines every call and the GPU process gave up. The lines are a table read in one loop from one call, and a pixel's width is worked out once (`gPx`). Keep it that way, and call the loop from ONE place: read from a second (the face's lines as rows of the same table) the GPU process went down compiling it, so the face's six hairlines are written out. The lit program is near what D3D will compile: it has failed to link with an empty log, and it takes over two minutes when it does. That was one program.
- **The lit program is two** (`FS_HEAD`, `FS_BODY` in gl/figure-hd.js). Stubbing out one function at a time barely moved the link time (noise 140 s, the stroke function 133 s), but leaving out the cloth's paint and the body's took it to 33 s: the cost is the size of the one `main()` everything inlines into, and it climbs far faster than the size. So the same source is built twice with a `#define` each: the head's slots (eyes, lids, face, ears, neck, hair, hair cards) in one, bare skin below the neck and everything worn in the other. `meshOf` orders a mesh's index buffer head first, and the lit pass runs once per program, the body's first so the hair cards still blend last. Together they link in about 70 s where the one took 150 to 240, with no failure and no lost context. The head's half is the small one, so there's room in it again; the rule about one call site for the line table still holds. To time a variant without waiting on the lab, compile it in a scratch context and poll `COMPLETION_STATUS_KHR` (an unchanged source comes back from Chrome's cache in a second, so change a comment).
- **The face's rig.** A mood moved the face's paint over a still surface. Ten more channels and `faceRig` move the surface itself (see [systems-expressions.md](../systems-expressions.md)), ten more moods use them, and a resting face has small movements of its own. The iris has fibres, a pale ring round the pupil and a dark rim, with a second light in it. A noise lookup for the fibres was one inlined copy too many and the lit program stopped linking with an empty log: they're two sines. Every mood also carries the head its own way and sends the eyes somewhere (`headP` to `gazeY`), and the upper lids follow the eyes down.
- **Walking.** Every part of a walk moved on the one sine. Now the trunk gives as each foot takes the weight (`settle`), the pelvis tips with the legs' reach (`tiltSwing`), the chest turns after the hips and the head after the chest (`lag`), the arm comes forward quicker than it goes back (`whip`) and the hand trails it (`wrist`). Twelve more gaits: Stroll, March, Strut, Hurry, Sashay, Stomp, Timid, Proud, Bouncy, Tipsy, Hobble, Waddle. `gaitFor` draws a habit from a list by sex and maps more moods to a walk.
- **Standing about.** Nine more idles: both hands on the hips, looking up, a cough into the fist, the brow wiped, a tug at the collar, hands clasped in front, a shrug, the arms swung, and the weight swayed from foot to foot (`idleHips` to `idleSway` in actor3d.js, in `ACTOR_IDLES.stand`).
- **A thigh never comes through a skirt** (`drape` in gl/figure-hd.js's vertex code). The skin's weights can't promise it: a skirt that follows the thighs closely splits down the middle as they part, and one that doesn't is walked through. The two thighs are one shape, a tapered rod each from hip to knee where the bones have them and everything between the two at the same height, and any point of a skirt inside it is put back on its surface, so the cloth spans from one thigh to the other.
- **The head's own program has room** (see the lit program being two, below), so the fine head got back the five hairlines taken out for space, and: a hard stroke of light and two inked strands down each lock of hair, a flat shadow in the hollow under the cheekbone with the bone a shade lighter, and stubble as stippled dots over the whole of where a beard grows instead of strokes along its top edge. The squared head's chin is 4 mm shorter. A man's lips are fuller (4.2 and 6.3 mm where they were 3.3 and 4.7), a little narrower, with less droop at the corners and their top and bottom edges drawn; under a hard nose's tip the shadow is a flat dark shape, the nostrils are a third bigger, and the wing on the side away from the light is inked heavier.
- **Trousers** are roomier (`ease` 0.011, `hug` 0.5), and the cargo pocket is bigger, with a flap, a button and a pleat.
- **The body's ink** (`form` in gl/figure-hd.js) is near opaque, for the same reason as the face's.
- **Dresses** follow the waist (`hug` and `drape` on `dress` and `knitdress`).
- **The face is inked.** The face's line colour was a multiple of the skin in linear light, which shows as a mid brown. It's darker, and the nose is drawn: a line down the side of the bridge and a stroke under the tip. Eyes are about a quarter taller (`EYE` in actor-head.js and the shader's opening agree), with a lash line on the skin over a real eye, a lower-lid line, whiter whites and a bigger iris. Brows are never paler than a dark line on the skin.
- **More of the face moves**: six more expression channels and four moods ([systems-expressions.md](../systems-expressions.md)), and a Face for each person on each beat in the Broadcast Studio (`beat.face`).
- **The seat is a round.** It was fullest at 0.88 m and stayed full to where the leg starts, so it hung as a teardrop over a shelf. `seatDome` is centred at 0.928 with the same curve under as over, and the glutes in `torsoRelief` are fullest at 0.925 and tucked in under. A heavy body's still sags (`sag`).
- **A woman's chin is a round** (`chinRound`, `chinTall` on the soft heads in actor-head.js): its front carries a little further down before it turns under, and the turn is eased. Her brows are drawn at a weight and dark whatever her hair's colour.
- **The nose has a side.** On the fine head a flat plane of shadow runs from beside the bridge down to the wing on the side away from the light, so a nose seen head on has a front and a side. The wings are a firmer line.
- **Hands.** The sculpted hand started 8 mm inboard of the forearm and 9 mm thinner, a step round the inside of every wrist; its first ring is now the forearm's last. The fine level has more columns and rings (about 2,100 triangles a figure for both hands), the back of the hand is a low arch and the palm a hollow. The hand's first rings take the forearm's form normals, or the comic light drew a hard edge of shadow round the wrist. Fingerless gloves have a strap, a knuckle pad and a seam.
- **A skirt's outline follows the thighs.** Where `drape` holds a skirt off the thighs, the outline's pass pushes it out along the thighs' surface (`gPush`, `gPushN`), not the cloth's own normal from before it moved, which brought the outline's shell through a long dress in black wedges.
- **A woman's shoulder runs into her arm** (`yokeW`, `shFill` on the `woman` build). Her torso sloped away from the neck and stopped 3 cm short of the arm, so the arm's round sat on the slope as a lobe with a dip beside it. The collarbones are a thin soft line: inked at full weight over a hatched shadow they read as two creases cut into the chest in a V.
- **The face's proportions, measured against the sheet.** Seen from in front the man's chin turned under 28 mm below his mouth, where a man has 45 to 50, and his jaw tapered from 140 mm at the cheekbones to 118 at the mouth: a long egg with a short chin, where the sheet's head is a block. Three changes. `uChinLong` (gl/figure-hd.js `faceLift`, `CHIN_LONG` in gl/room-people.js) draws everything on the front of the head under the mouth down in proportion, a man's by three quarters and a woman's by a third, after the paint's coordinates are taken so the chin's paint, stubble and a beard go with it. `FACE_UP` is 16 mm (a woman's 10), so the nose is shorter and the lips sit higher; the head rides up by what the chin gained, so the chin is where it was on the neck. And `square` widens the jaw from the cheekbone down to its corner (actor-head.js `skullPoint`), 130 mm at the mouth. A hard mouth is wider with thinner lips. The chin's front is a plane down to a low rounded turn (it stood forward for a centimetre under the lip and fell away, a point in profile), and the neck's top flares a little under the skull (`addNeck`; more than a little stands out under the jaw as a ring). The chin's length goes at the chin and eases off back along the jaw to nothing at its angle, so the jaw's edge climbs from the chin to under the ear; drawn down evenly the jaw was a box and read as fat. The head closes back toward the neck under the jaw, the mouth sits 3 mm lower under the nose, the jaw's shadow on the throat is a shade and not black, and the fine head's brow ridge, cheekbones and nose tip are broader and lower (`hdFace`, `tipR`), which came to points in profile. A sideburn that meets a beard keeps its width down into it. Under the chin the throat comes forward to the jaw's underside and slopes back to the Adam's apple (`addNeck`), where a straight column met the jaw at a right angle. Stubble on the fine head is uneven (thick on the chin and jaw, thinning up the cheek, patchy) and runs down onto the throat.
- **Eyes and flat hair.** A woman's eye is an almond (longer, lower, tilted up at the outer corner, `EYE.soft` and the three places gl/figure-hd.js writes the opening, which must agree) with a heavy lash line and a wing off the corner; a man's is narrower. Hair that lies flat (neat, long) is in thin blades close up (`lockBlade` `thick`), the sculpted figure's locks are nearly one tone, and fine combed lines run down each: at full thickness, each a shade apart, the locks were planks.
- **A smaller head.** Beside the sheet the head was too big for the body. The sculpted figure's head bone is scaled to 0.92 about the top of the neck (`HEAD_K` in gl/room-people.js, or `head` on a `SCULPT_BUILDS` build), so the face, hair, eyes, a hat and specs come with it and the neck's blend eases into it. The paint's coordinates don't move. The street's crowd body isn't scaled.
- **Aprons** (`apron: 'bib'` or `'waist'`, figure.js `apronParts`). 118 NPCs wore an apron in their outfit and none was drawn. The skirt is the front columns of a skirt's rings, from the waist to the knee, skinned and draped as a skirt is (the lit shader's `drape` takes the gear slot's `apron` piece), so a stride doesn't bring a thigh through it; the bib is the same over the chest, so it goes over the bust rather than across it; a strap runs from its corners round the neck and the ties round the back of the waist. It's in the gear's leather. figure-text.js puts it on anybody whose outfit names one (a half, bar or waist apron is the short one), about 64 NPCs with no settled look.
- **Work clips.** A guard on the door scans the room with his hands clasped (`guardScan`) and now and then puts a hand to his earpiece (`guardEar`); a shopkeeper with nobody to serve squares things on the counter (`tidy`). They're in `ACTOR_IDLES.guard` and `.shop`.
- **The deltoid is trimmed.** It was 155 mm front to back over an arm of 127 and stood out past the arm's line (`ARM_SHAPE` `delt`, `zf`, `zb`).
- **The censor is a box on the body, not paint on the skin** (`CENSOR_FS`, `layer.censor` in gl/figure-hd.js). A caller that asks for `panels` gets the body drawn whole and, over each place outside the mature layer, a small shallow box fixed to the bone: a square lid a few centimetres off the skin with short sides back into the body. Every face is a mosaic of the picture behind it, four tiles across, copied from the frame as it stands. It doesn't turn to the camera. ROOM draws them at the end of its scene and the street's close-up figures have the call; a caller without `panels` keeps the skin's own mosaic, which also stands in until the box's program has linked. A bare-legged man gets `groin: 'm'` whether or not the viewer is in the mature layer, since the box is what hides it.

- **Shadow shapes and hatching on clothes.** On bare body skin the shadow edge takes 40% of the sculpt's own normal (`nfC` in gl/figure-hd.js), so it breaks along the pecs, ribs and deltoids instead of running round a cylinder. The face keeps its own carving. Cloth and gear are hatched in deep shadow as skin is, with strokes 3 cm apart so they hold at room distance.

- **Folds that move.** Cloth bunches round an elbow, round the back of a knee and across the lap as the joint bends (`clothFolds` in gl/figure-hd.js, from the vertex shader's `uFlex`), and is smooth when the limb is straight. A top pulls from each armpit across the chest. They're tone, a soft dark stroke with a lit edge, not ink.

Not there yet: nothing from this list. The sheet's proportions, a smaller head on longer legs, are built ([Proportions](#proportions)), and the crease where a raised arm met the chest is fixed by the [corrective shapes](#corrective-shapes) (2026-12-22), which move no point further than its own bones turn it. Two earlier fixes for the crease were tried and dropped on 2026-12-01: sharing the arm's inner face with the chest, and a helper bone turned halfway about the shoulder joint. Both swung the arm's underside out as a fin.

## The fitted body

**Status: the man's and the woman's built, and the game's default since 2026-12-15 (`FIGURE_TUNE.anatomy`).**

The old body was wrong round the shoulders, and the cause was its structure. The torso was one loft narrowing to a cap at the neck, with no slope from the neck out to the point of the shoulder, and the arm was a separate tube capped at its top with the deltoid laid on it. So the shoulder read as a cylinder pushed into a barrel.

The fitted body takes the man's torso and thighs from a 3-D reference instead of from station tables. His arms, hands, knees, calves and feet are the old body's: the reference's arms were smooth tubes and its ankles wider than the old feet, so the fitted versions read worse than what they replaced. David drew the reference sheet, and Hunyuan3D made a mesh of it (`tools/mesh-gen/out/image_2026-12-13_205033819/mesh.glb`; references aren't in git). [body-fit.mjs](../../scripts/shapes/body-fit.mjs) slices that mesh and writes [figure-body-ref.js](../../client/game/js/panels/figure-body-ref.js), a generated table: never edit it by hand, re-run the script. How it fits:

- The mesh is put on our skeleton, not the other way round. Its crotch and shoulder joint go where `FIGURE_BONES` has them, its widths take the stature's scale, and its depth is lined up at the hips and at the shoulders, with the torso sheared between them.
- Each row is a closed outline sampled at 64 angles (`REF_K`), not a superellipse. The torso is sliced level. Each arm is sliced square to its own upper arm and forearm (the reference stands in an A-pose), and each leg level, tracked from the knee so a hand beside the thigh isn't taken for it.
- Over the shoulder the reference's arms are let down about their joints first, so the torso's rows there take in the arm's top. Under the armpit the slices carry slivers of the arm where it meets the lats; each angle there is held to the row just below, the hold let go by 1.30 m.
- Below the armpit the arm hangs free in the A-pose and nothing is cut, so the lats and flanks keep the torso's whole width.

In figure.js a measured row is a section with a unit shape `u`, scaled by `rx`, `zf` and `zb`. What figure.js does to it:

- **The shoulder.** The torso stops at the shoulder joint's plane (`SHOULDER_PLANE`, 0.165 m from the middle) with a rounded edge, falling away with the trapezius above 1.43 m, and the old arm's dome is the deltoid that caps it. The reference's own deltoid, as level slices of the torso, read as a plate over the arm. Below the armpit the same limit stands a little wider and scales with the build, so the lean man's torso doesn't step out to meet it.
- **The ribcage.** The reference's is a barrel: 30 cm front to back at our stature, and 32 with the pectorals on, where the average man is 25.4 (ANSUR II) and the old body was 25.5. So every man read as having a huge chest, even with the muscle and tone at 0. Since 2026-12-23 body-fit.mjs takes its depth in between the navel and the collarbone (`ribcage` in the man's `BODIES` row: the front to 0.79, the back to 0.87). The width stays, because the shoulders and arms are set to it. The middle-weight man's chest is now 26 cm deep and 104 cm round (the survey's mean is 106), and figure-fitted.mjs holds the depth to 24 to 28.
- **The chest.** The pectorals are built up as relief (`anatomyTorsoRelief`) for the arms' size, with the fold at 1.25 m rising to the armpit, and they scale with the muscle level, so the lean and the heavy man don't wear them. They're an even plate 7.5 mm thick. At 15 mm and fullest low, on the shallower ribcage, they read as breasts from the side.
- **The seat.** The reference's glutes stood 5 to 6 cm further back than a man's, and with the chest made him stand in a swayback, his weight behind his heels. The torso's back and the thigh's back under it are taken in together (`SEAT`, `SEAT_LEG`), and the glutes still overhang the thigh.
- **The hips.** The torso's last few centimetres go in under the thighs (`dive`), and each thigh's top goes in under the torso above 0.88 m, so neither edge shows as a hem. A weight's thigh offset counts from the middle weight's, since the fitted thigh is the reference's at the middle weight.
- **The limbs.** Each is the old part below a join and the fitted one above it, the sections mixed across the join (`lerpSection`): the leg at 0.56 to 0.70 m, its relief kept at half above. The arm is the old one throughout. So the builds, the weights and the mighty arm still scale it: `refSomaParts` multiplies each row by the old tables' ratio to the mesomorph at that height. It's lofted at the old body's density, about 23,500 triangles bare. Until 2026-12-15 the hd level was three times finer, which moved the surface by a median of 0.2 to 0.6 mm.

What hangs off the body:

- **Skinning.** The torso's round over the deltoid, out past the joint, goes 85% with the upper arm, or a lifted arm leaves it behind as a shell. Arms raised, out and cheering hold.
- **Clothes** hull the body as before.
- **The paint** (figure-hd.js) was laid out on the old body in metres. The fitted body's landmarks are within a centimetre or two of the old ones, because both are on one skeleton: the navel at 1.05, the shoulder blades 1.25 to 1.42. The pectoral's fold is 2 cm lower (1.25), so on the fitted body (`uAnat`, from `fittedBody(key)`) its line and the crease under a soft chest move down, and a man's nipple sits at (0.097, 1.283) on the fitted pectoral (`bustApex`).
- **The head and face** are untouched; the torso's top blends into the neck from 1.445.

### The woman

Her torso and thighs come from her own reference (`tools/mesh-gen/out/image_2026-12-13_213011382/mesh.glb`), through the same script: `node scripts/shapes/body-fit.mjs --body woman` writes [figure-body-ref-woman.js](../../client/game/js/panels/figure-body-ref-woman.js), and with no `--body` it writes both. Her `BODIES` row in the script holds her landmarks on the mesh, her arm's angle (30.5° against his 25.3°) and her own armpit hold. Her rows run over the man's heights, so every build keeps one ring count and the street's bake pairs a man's body with a woman's vertex for vertex. Her arms, hands, knees, calves and feet are the old woman's, as his are the old man's. What's different about her (`FIT_BODY` in figure.js):

- **Her bust is taken off the table and put back by the build.** The reference's breasts are one size, and a woman's bust is sized per person (`bustOf`). So the script holds her chest across the bust's band (1.20 to 1.44 m) to the line between the rows under and over it, bowed out a little, and `bustDome` adds the person's bust on top as before.
- **Her proportions are counted against the woman build's**, since her table is a woman already: a build's hips, chest, waist, leg and thigh go on as they stand against `SCULPT_BUILDS.woman`'s, and her seat as it stands against the woman's own (`buttOf(0.5)`). So `woman` is the reference, and `hourglass` narrows her waist and widens her hips from there.
- **Her upper arm is slimmed to her reference's.** The old woman's stood 20% wider and 35% deeper front to back, a bodybuilder's beside the reference. Between the elbow and the deltoid it's taken in (7% across, 15% front to back) and its muscle relief eased, by the muscle level, so a lean woman's thin arm isn't thinned again. Her forearm and deltoid already matched. The man's biceps stood 20% wider and 15% deeper than his reference's, so his upper arm is slimmed the same way (12% across, 13% front to back, relief 35%).
- **No pectorals and no seat taken in.** Her chest is the bust's, and her reference's glutes are a woman's, so `SEAT` and `SEAT_LEG` are the man's only.
- **The armpit.** Her side under the armpit is narrower than the shoulder's plane, so the plane starts from her own width there (`pit`, 0.152 against his 0.181) and widens to the joint, and the sides of the section ease from the one under the armpit to the one over it across 10 cm. Without that, her side stepped out 2 cm in one centimetre at the armpit. Only the sides ease: easing the whole section flattened the chest under a heavy woman's bust into a shelf.
- **The hips.** Each thigh's top is set under the hip, its outside half a centimetre outside the torso's side at 0.86 m, eased in from mid-thigh, so a wide hip doesn't stand over the thigh as a skirt's hem. This runs for the man too. Her thigh fronts and belly crossed at one height all the way across, which read as a jagged hem. So both go in under a line rising from the groin to the hip (`FEM_GROIN`): the thigh's front above it, the torso's front below it where the thighs hide it. They cross steeply on that line, the groin's V.

The shoulder's top, where the trapezius's slope meets the side's plane, is a round for both now, not a corner.

### The trapezius and the amount of muscle

Both references stood 2 to 3 cm higher between the neck and the shoulder than the old body: a bodybuilder's trapezius, which most people don't have. So over the top (from 1.40 m) the fitted torso's rows are drawn from a little higher up (`trapY`), which lowers the slope by 2 cm at the middle amount of muscle, close to the old body's line. The top ring, where the neck meets it, doesn't move.

How much muscle a person has is its own setting, `mass` (0 to 1 on the figure's key; leave it unset and the weight decides, the same as 0.5). It's separate from `def`, which is tone: how sharply the muscles are drawn. `mass` changes:

- the upper arm, the deltoid and the forearm, and the biceps' and triceps' relief: down by 26%, 16% and 12% at 0, but up by only 7%, 5% and 5% at 1, since the arm at the middle amount is already a strong one and more was a cartoon's (David 2026-12-14);
- the thighs and calves by 8%, eased out below the hip so the groin and the seat don't move;
- on the fitted body, the pectorals (none at 0, twice at 1) and the trapezius (the reference's at 1, 3 cm down at 0).

#### Each person's own muscle

Until 2026-12-23 every man was drawn at full tone and every woman at half, so a clerk had a bodybuilder's chest and stomach. Now each person has their own of both, from [physique.js](../../client/shared/physique.js):

- **The roll.** `physiqueRoll` gives most people low to middling tone (about 0.12 to 0.62 on a man, a little less on a woman) and muscle, off their id. About one in eight comes out athletic. The old have less, and past a middling weight the tone goes.
- **What moves it.** `npcFigure` sends a `physique`, `[tone, amount]` from -1 to 1, read off the NPC's own words first (wiry, slab-armed, soft-bellied) and then their work (a docker up, a clerk down). To move somebody, write it in their description, or set `physique`, `muscle` or `mass` in `flags.figure`. A look that names only `muscle` keeps the amount its weight gives.
- **The stomach.** The abdominals' lines fade out below a tone of about 0.75 and are gone at 0.35, so most people have a stomach and not a faint six-pack.
- **Who doesn't roll.** The two sports' players keep full tone, a stand's fans share one build so they share meshes, and the bestiary's figures keep the tone they were shaped at. A new host that draws a lot of people with a `figure` should set `muscle` and `mass` for the same reason.

`scripts/shapes/physique.mjs` checks the spread, what moves it, and that the room and the street agree.

A MORPHEX character's muscle slider drives both: `bodyShape` writes `muscle` (tone) and `mass` (amount) from it, and an untouched slider is 0.5 of each, said outright. Left out, it had been full tone on a man, so one step up made him softer; and `mass` never reached the key, so the slider changed only how the muscles were drawn. In the Figure Lab, **tone** is the old muscle slider and **muscle** is the new one.

The torso's top closes to just inside the neck by 1.49 m, under the neck's flare, as the old torso does. It used to reach the neck's size only at its top ring (1.51 m), so from 1.46 m up it stood 2 cm outside the neck: a collar with an inked shelf on top, which showed once the trapezius came down.

To look at it:

- **Figure Lab:** **fitted** draws it, and **old / fitted** draws one person twice, old on the left and fitted on the right. **reference beside** stands the mesh itself to the right, at our stature.
- **The game:** it's what everybody is drawn on. For the old body, set `localStorage['figure.anatomy'] = '0'` and reload. Workers are told which body in the key they're posted.

[figure-fitted.mjs](../../scripts/shapes/figure-fitted.mjs) gates it, for each body. Every build at both ends of weight, dressed and bare, builds sound, and its key says it's fitted while the old key is untouched. The built torso stays within 1.5 cm of its own table below the armpit, and the man's front too. The torso stops inside the arm's deltoid. The glutes overhang the thigh. The torso's side doesn't step out more than 1.25 cm in a centimetre from 1.15 to 1.38 m at any weight; the lean woman's armpit is the closest, at 1.2. Both ends of `mass` build sound and keep the shoulder capped, and the key carries it.

#### Each person's own frame

Until 2026-12-23 every woman rolled one build, a strong hourglass, whatever she weighed, and every man the same square one. Now each person has a frame from [frame.js](../../client/shared/frame.js):

- **The sorts.** A woman's are average, straight, broad (shouldered), flat, narrow (hipped), pear, hourglass and round. A man's are average, narrow (shouldered), sloping, lanky, potbelly, broad, block and barrel. Each is a few steps of the build's own numbers, with a middle for the bust and the seat.
- **The roll.** `frameRoll` picks one off their id by odds that go with their weight: a thin woman is mostly flat or straight, a heavy one mostly pear or round, and a well muscled man is seldom narrow. A step or so of their own goes on each number, so two pears aren't one woman.
- **What moves it.** `npcFigure` sends a `frame`: a sort their words name (broad-shouldered, an hourglass figure), or the trade whose odds they roll on.
- **On the key.** It's a short string, `s:2,h:-3` (shoulders, ribs, waist, hips, thighs, arms, belly), and `framedBuild` lays it on the build in figure.js `partsFor`.
- **In the pose.** The slope of the shoulders (`t`), the neck's length (`n`) and the head's size (`k`) move the posed bones, in room-people.js `stance`: the arms hang lower, and the head rides higher or is a little bigger. Everybody's head was one size, so the biggest men's read as a doll's; theirs now comes up with their muscle and weight.
- **Age.** From their late forties on, by degrees: the limbs thin, the shoulders come in and down, the throat hangs (`j`, a little in the mesh and in cords and creases on the skin) and the back bends (`o`). How far the back bends is each person's own, so some of the old stand straight. "Stooped" and "upright" in a description settle it (`stoopOfWords`, sent as `stoop`), at any age.
- **A build's `hunch` leans back.** `stance` turns the chest the wrong way for it, and nobody had noticed. A person with a frame bends forward by `o` instead. The six settled looks on a build with a `hunch` (Nguyen, Hughson, Malcolm, Jerome, Ferraro and McManistan) still lean back, as they did before.
- **Who doesn't roll.** A settled look, a player, and any host whose people have a settled `figure` (the stands, the two sports, the bestiary) keep the body they had. A settled look can name a sort, `flags.figure.frame`.

`scripts/shapes/variety.mjs` checks the spread, checks that age comes on by degrees and bends people forward, and builds every sort at its far ends, to see that the arm still caps the shoulder and nothing stands out under the armpit.

#### Clothes that go together

An NPC's words name some of what they wear and the rest rolls off their id. Until 2026-12-23 each piece rolled without the others, so an office worker had knee pads and plaid trousers with a plaid blazer. [outfit-rules.js](../../client/shared/outfit-rules.js) takes the whole rolled outfit (`outfitOf`, called by `lookOf`) and puts right what doesn't go:

- **Cloth.** One pattern to an outfit (plaid, camouflage or patches). A suit's trousers are its jacket's cloth and colour, and a tailored top is never patched, camouflage or rubber.
- **Legs.** No shorts, cut-offs or capris with a tailored top, a long coat or a trade that needs its knees covered. Nobody past middle age rolls a mini skirt.
- **Gear.** Knee pads, a pouch and a strap go to people who work with tools, guards or people living rough. A few others still carry something over ordinary clothes, never over a jacket, and nobody has pads on bare legs. A belt no longer goes round the outside of a suit.
- **Shoes, hats and colours.** Dress shoes with a suit, a hard hat only on site, and no two strong colours side by side.

What's named always wins: when a named piece and a rolled one clash, the rolled one gives. A settled look, a player and a Wildblood don't go through it. What the drawing can't know is the kind of work somebody dresses for, so `npcFigure` sends that as `wears` (`tools`, `guard`, `rough`, `service` or `desk`), off their trade first and then their name and words. The words also give more than they did: shoes, trainers or boots, gloves, a tool belt, a satchel, and boxer shorts are no longer read as shorts.

`scripts/shapes/variety.mjs` checks the rules and everybody in `content/npcs` (`outfitFaults` says what's wrong with an outfit).

### The seams, refined

On 2026-12-14 David found the fitted bodies' joins worse than the old body's. Looked at plain-shaded beside the references, each had a cause:

- **The armpit's ledge.** [body-fit.mjs](../../scripts/shapes/body-fit.mjs) slices the reference as posed below the shoulder and with its arms let down above it, and it switched at one row (1.30 m on the man). The ring jumped 3 cm in at the front and back of the side there, a groove under each armpit, front and back. The two slicings now cross over 5 cm.
- **The thigh's balloon.** The reference's thigh is a size up on ours and the old knee a size down, and the thigh went from one to the other in 14 cm, standing out past the hip at mid-thigh. It now blends over 0.46 to 0.84 m. Below 0.8 m its outside runs in one line to the knee, bowed out 6 mm for the vastus; only its outside comes in.
- **The seat's shelf.** The seat's bottom ring stood 2 cm behind the thigh, so the glutes ended in a flat underside. Over its last 5.5 cm the torso's back now rounds under to the thigh, in a quarter circle (`underSeat`: 16% of its depth on the man, 24% on the woman).
  - The man's thigh used to be taken in all round the back under the seat. That's now mostly a fold under each cheek (`SEAT_FOLD`), deepest on the inside of the thigh's back and gone on its outside. Taken in all round, it made a line straight across the back.
- **The groin.** The man's thighs now go in under his torso above the line rising from the groin to the hip, as the woman's do, so they meet in the groin's V rather than a hem.
- **The knee.** The old kneecap spans most of the knee's front, which read as a band round it from the front. On the fitted body it's swapped for one about 5 cm across (`KNEECAP`). The knee is 9% fuller, and the old ring pinch at 0.49 m is shallower and longer.
- **The shoulder line.** Under the lowered trapezius the torso's top ran 1 cm under the deltoid's round beside it, a coat hanger. The shoulder's plane now starts coming in toward the neck at 1.44 m (`FIT_BODY.slope`), and the line falls evenly from the neck to the deltoid. On the man the chest's front corner is also rounded 1.2 cm in against the plane above the armpit (`FIT_BODY.round`).
- **The neck.** The torso and the neck ran within a millimetre of each other at the neck's base and crossed at a shallow angle, so the ink showed through as a black wedge from three-quarters. The torso now closes to 0.84 of the neck's size by 1.48 m, inside it by 4 mm or more.

Still to do:

- the jagged line where the thighs cross the torso along the groin's V, on both bodies, seen close;
- checking `lite`, `crowd` and `far` by eye against the fitted surface;
- the growth bones' bases on the chest (extra arms, wings, stalks), not yet looked at on the fitted body;
- deleting the old station path.

### The shoulder, joined

**Built 2026-12-25.** The torso and each arm were separate lofts, with the arm going in through the torso's side. The arm's round stood 4 to 11 mm up over the slope from the neck, the chest stood 2 to 4 cm out over the arm in front, and a pose opened the crease between them. Clothes hull the body, so every sleeve did the same and read as a shoulder pad.

[figure-shoulder.js](../../client/game/js/panels/figure-shoulder.js) makes the two one surface, on the sculpted figure at both of its levels. `SHOULDER.on = 0` turns it off.

- **The surface.** Each point near the seam, on either part, moves onto the smooth union of the two surfaces, so the crease is filled by a fillet up to 1 cm deep. No point is added or taken away, since the street's bodies pair builds point for point. A top and its sleeves are joined the same way. Where the arm comes out of a sleeveless top the fillet is a third of that, so the armhole stays an edge.
- **The skin weights.** `shoulderShare` says how much of a point the upper arm has, from where the point is, for the torso, the arm and whatever is worn over them. With a rule for each, a point on the seam went to two places when the arm moved.
- **The chest's front corner** is eased back toward the arm before they're joined (`tuck`), and so is anything worn on the chest. The vertex shader used to do this for the torso alone (`seamTuck`).
- **A cross-body strap** lies in one slanting plane, over the top of the shoulder beside the neck. It went round the outside of the arm, and tore there when the arm moved.
- **A poncho** goes with the arms at its sides, a little less below the elbow. Left on the chest, the sleeves came through its front. A walking arm still comes out past its edge.

The join adds a few milliseconds to building a figure, once for each look. [figure-shoulder.mjs](../../scripts/shapes/figure-shoulder.mjs) checks it on seven builds in four outfits: the shoulder's line never climbs more than 3.5 mm on its way out, the chest is no further over the arm than the fillet takes it, and the two sides of the seam are skinned alike. The figure from before the join fails it 66 times.

### The arms

**Built 2026-12-28.** David asked for a check on people's arms, how they look and how they move. The arms were measured against ANSUR II (the 2012 US Army survey), and every clip's elbow was measured through its whole cycle. [figure-arm.mjs](../../scripts/shapes/figure-arm.mjs) is the check, kept as a gate.

How they look:

- **The wrist** is one surface ([figure-arm.js](../../client/game/js/panels/figure-arm.js) `joinWrist`). The hand and the forearm were two parts of different sizes, so a bare arm had a ring round it like a cuff. Both now ease onto one outline over the last few centimetres.
- **The forearm** is thicker below the elbow on a thin man, whose arm was a stick.
- **The deltoid** ends partway down the upper arm in front, where the biceps starts.
- **The elbow** comes to a point when it's bent (`psdBend` in figure-hd.js). There's a ring of the mesh at the point, and the skin gives way over a shorter stretch behind than in front, where the crease is.
- **The biceps** rises as the elbow bends and the triceps flattens (`flexPush`), by the person's own muscle.

How they move:

- **No elbow bends the wrong way.** Several clips bent one past 160 degrees, backwards or sideways: drinking from a can or a mug, a pill, the muck, shaking a tin, pointing and laughing, swaying to a song. `hingeArms` in figure-reach.js also takes any sideways bend left after a hand has been sent to something and turns the upper arm instead, so the hand stays where it was.
- **A hanging arm hangs** (the `hang` layer in [actor-layers.js](../../client/game/js/panels/actor-layers.js)): the elbow a little behind the shoulder, bent 10 to 26 degrees and not the same as the other one, the upper arm turned in so the palm faces the thigh, and a slow drift. It lets go of an arm that's doing something, and of a walker's.

`FLEX_TILT` tilts the light over the muscles in the lit pass only. The shaders came out smaller than they went in ([shader-size.mjs](../../scripts/gl/shader-size.mjs)).

After changing an arm clip, run `node scripts/shapes/figure-arm.mjs --report`. It fails an elbow bent past 155 degrees, more than 5 the wrong way or sideways, and an arm that jumps.

### Hair that breaks up

**Built 2026-12-25.** A cut was laid out in even rows, every lock as wide as the next and ending level with it, so the hair read as a helmet of planks with a comb's teeth for ends. Close up, a lock is now a `tress` in [figure.js](../../client/game/js/panels/figure.js): a large, middling or small lock, a smaller one beside it that leaves it on the way down, and now and then a loose strand. `HAIR_BREAK` says how far each cut breaks up and how thick its locks lie. Cuts that are tied, twisted or stood up on purpose aren't in it and keep their locks whole.

- A lock has four sides, a ridge and two sharp edges, where it had six and a flat top. The shader's strand lines run down each slope.
- **The afro** is one closed mass whose surface is a crowd of round curls (`curlMass`). It was nearly 400 flat blades on a sphere, which read as a pinecone, and it was the heaviest figure in the game at 46,900 triangles. It's 35,300 now.
- A lock that turns up at its end keeps its side direction from the point before (`lockFrame`). It flipped over there, and hockey hair's flicked ends folded.
- At the light level only the afro and the ends of hockey hair changed.

The Figure Lab gave the shader the cut's number where the game gives it the cut's paint, so every cut past the first six had a skullet's bald dome in the Lab only. That's fixed.

### The shine on worn cloth

**Built 2026-12-25.** Rubber and metal cloth took the same flat white glint as a buckle or a goggle's lens, so a dark coat had hard blots of white on it, as bright in a dark room as in a lit one. Leather had no shine at all. Under the comic look all three now take a lighter tone of their own colour where the light glances off the form, with a brushed edge, and only as bright as the light there. Rubber and metal have a small brighter core inside it. Glasses, buckles, helmets and other hard things keep the white glint (`SHINE_WORN` in [gl/figure-hd.js](../../client/game/js/panels/gl/figure-hd.js) lists the slots that count as worn).

### The clean-up of 2026-12-23

Faults seen with real NPCs in their own clothes, and what each was:

- **Black wedges where the neck meets the shoulders.** The ink is a copy of the body pushed outward and set back 2 cm from the eye. The top of the shoulders is seen edge on, so the copy of its front edge covered it. The copy is now set back further there (`ridgeInk` in [gl/figure-hd.js](../../client/game/js/panels/gl/figure-hd.js)).
- **Sleeves like pads.** A jacket's yoke seam was painted round every sleeve, so a tee's shoulder read as a separate cap. Only a jacket or a coat has it now. The top of a sleeve also sits 7 mm lower, under the shoulder.
- **Aprons in holes.** Shorts and skirts stood further off the thigh than the apron over them. The apron now keeps the distance it was cut at, within 1.2 to 3.5 cm of the thigh, and takes its depth from 3 cm nearer the eye.
- **Laps.** The middle of a skirt, an apron or a dress is on the pelvis, so seated it dropped between the knees. With both thighs up, the front now follows the two of them (`gLap`). A coat is left to open. Knee pads are left off with an apron or a skirt.
- **Hair through hats.** Only the cap cut the hair back under it. Every soft hat and the hard hat do now (`under` and `cut` in `FIGURE_HATS`), and the fedora's and the bucket hat's crowns sit lower, or the forehead showed over the brim. A cloth hat is drawn as cloth, where it used to take the shoes' leather.
- **Hands like claws.** A resting hand is less hooked (`rest` in [gl/figure-hands.js](../../client/game/js/panels/gl/figure-hands.js)) and the red in its shade is about half what it was. Fuller fingers were tried and dropped: every ball and bat grip is fitted to the finger's own thickness, and `figure-rig.mjs` fails.

## Portrait faces

**Built 2026-12-21.** A close-up face is painted from a few numbers, so it can look like a type but not like one real person. A portrait is a traced picture of someone laid over the head as a colour texture ([face-portrait.js](../../client/game/js/panels/face-portrait.js)). The first is Marwan El-Nashar (`npc_marwan_el_nashar`), from an SVG traced off a photograph.

- **The source** is an image tracer's SVG in `tools/modelshop/face-art/portraits/<name>.svg`, its layers named for the body (Head, Neck, Beard, Mouth, Eyes, Eyebrows; Torso only cuts the collar away), and an optional `<name>.json` of overrides (`chin`, `delight`, `delightMM`, `even`, `evenMM`, `marks`). Only straight-line paths are read ([scripts/shapes/svg-raster.mjs](../../scripts/shapes/svg-raster.mjs), M, L and Z, filled and stroked), which is what a tracer writes; a curve throws rather than draw wrong.
- **The bake** (`node scripts/shapes/portrait.mjs --write`, into `client/game/assets/portraits/<name>.png`) finds the pupils, brows, nostrils, the mouth's line and the crown in the layers, turns the picture so the pupils are level and scales it so they land on `FACE.irisX`, then moves each landmark's height onto the head's own, piecewise between them. A photograph taken from a little below has a short nose and a long upper lip; Marwan's needed his nose stretched 1.6 times and his forehead 1.5. Paths are moved point by point and drawn after, so lines stay sharp. The picture's light is divided out over a 16 mm blur of the skin layers alone (`delight`), and each side is evened toward its mirror over 30 mm (`even`), since a cheek in shadow is broader than the first blur. Alpha is the head's layers drawn in 1.3 mm from their edge (the tracer's outline stays out), less the collar, less each eye's opening (its whites and lash line grown 0.5 mm), where the real eye shows. `--report` prints what it found, `--preview <dir>` the bake over grey with the landmarks drawn, and without `--write` it's a gate.
- **The texture** is a front projection of `PORTRAIT`'s box in bind space (x -0.11 to 0.11, y 1.445 to 1.775), 1024 by 1536, about 0.21 mm a texel, uploaded as sRGB with mipmaps on unit 18, which nothing in GLASS binds.
- **In the shader** (gl/figure-hd.js, the face and feature programs only) the face, ears, neck and the scalp's shell take the picture where they face the front, fading out between about 55 and 75 degrees; under the mouth the jaw's underside counts as front, so a beard carries on under the chin. Past that the paint carries on in the look's own skin and hair, so a look with a portrait sets `skin` to the bake's (the report prints it). The paint's own brows and beard shapes are left off while a portrait is on (the stubble stays), or their ends showed round the sides.
- Until the texture has loaded, and on the street's crowd, the person has their painted face.

**What came with Marwan.** His look needed four generic pieces, each usable by anyone:

- `raglan` (FIGURE_CUTS, front `raglan`): a baseball tee with three-quarter sleeves pushed past the elbow, the sleeves and the collar's band in the shirt's colour and running up to the collar, so the shoulder is red above a painted seam from the neckline to the armpit;
- `trackpants` (FIGURE_BOTTOMS): full length and tapered to the ankle, a piped stripe in the trim's colour down the outer seam, a panel seam over the knee, no cargo pocket (`uTrack`);
- `boots: 'slide'`: a slide on the bare foot, a foam sole a little wider than the foot painted as a trainer's white sole, and a broad strap of three ridged bands over the instep;
- hair cut 34, `bald` (HAIR_CUTS): the skullet's scalp, bald on top with the horseshoe round the sides and back cropped to stubble, and none of its long locks.

## Proportions

**Status: built 2026-12-22, and on (`PROPORTION.on` in [figure-proportion.js](../../client/game/js/panels/figure-proportion.js); 0 is the old figure).**

The target sheet's people stand about half a head taller in proportion than the figure did: a smaller head on longer legs. Standing in a T-pose, the man (the Figure Lab's seed 11) was 8.15 heads from the crown to the soles, with his crotch at 0.45 of his height. The sheet's man is 8.6 heads with it at 0.53, and a real man has it at about 0.48.

Each person now has a leg length and a torso length: multiples of the base figure's, rolled off the id on rand slots 131 to 134 (two rolls averaged, so most people are near the middle), scaled by a build's `legLen` and `torsoLen` in `SCULPT_BUILDS` (the stocky build's legs are 0.95), and set outright by `flags.figure.leg_length` and `torso_length`. The middle is 1.1 for the legs and 0.97 for the torso, with 0.04 and 0.03 either way. Both are in the figure's key (`lookOf`); `figureKey` leaves them out, since the mesh doesn't change.

They aren't built into the mesh. The skeleton, its bind space and everything laid out in it stay as they were: the face's and the clothes' paint, the fitted body's tables, the hands, and the crowd's bake, which pairs every build vertex for vertex. So the head's paint didn't need moving. The lengths go on the posed bones in `stance`, as the head's size does (`HEAD_K`): each thigh and shin is stretched along its own length, the waist (the spine bone) along its own, and whatever hangs off them is carried along. Paint stretched with the skin under it can't slide off it.

- **The feet stay where the clip put them.** Standing, the hips go up by the extra length over the planted foot, and each knee is solved again on the longer bones between the hip and the ankle, so a stride, a planted foot (`plant`) and the gates on them hold. Sitting, the hips stay on the seat and the knees come up. Lying, the hips go up the bed and the body is moved back down it by as much, so the head stays on the pillow.
- **The crotch.** The parts round it (the torso's skin, a trouser's seat) are weighted to the pelvis down to 0.80 m, and a leg wholly to its thigh, so a thigh stretched about the hip pulls the top of the leg off the seat. The thigh takes 30% of the extra length and the shin 70%, and the thigh stretches about 0.85 m, the middle of that band.
- **The torso's change is all in the waist.** Stretching the chest as well moved a vest's shoulders off the arms under them: at 0.92 the deltoids stood through the straps.
- **The skinning.** gl/figure-hd.js skins with dual quaternions, and each bone carried one uniform scale, read off its first row. A stretch along one axis came out as a bent turn and a slide: the belt stood 20 cm tall and the trousers parted at the crotch. `boneDQ` now reads the scale off the first column and the stretch along bind Y off the second, blended alone as the scale is and applied before the turn. It's a few lines of the vertex shader. Timed cold in a Chrome of its own (scripts/gl/compile-time.mjs), the lit program took 21 to 46 s to link after it and 20 to 50 s before, on a machine busy with other sessions, so no difference showed through the noise.
- **The hangs.** A long skirt's sides fall from the hips, and an open front from the chest, a set length in bind space (`drape`), while the cloth held on the thigh follows the skin. So each hang reads the stretch of the bones under it (`stretchOf`) and falls as far as the skin does, or the skirt parted at the knee.
- Normals aren't corrected for the stretch. On a thigh a tenth longer they're out by a few degrees, which doesn't show.

What it measures, standing in a T-pose, the man at legs 1.1 and torso 0.97, the woman (seed 12) at her roll:

| | heads | crotch | crown |
|---|---|---|---|
| the man before | 8.15 | 0.45 | 1.71 m |
| the man now | 8.47 | 0.48 | 1.78 m |
| the woman before | 8.34 | | 1.60 m |
| the woman now | 8.67 | | 1.67 m |
| the sheet's man | 8.6 | 0.53 | |

The heads count from the crown, hair and all, and the figure carries more above the eyes than the sheet does. Counted from the eyes to the chin, the man stands 17.6 of them to the sheet's 17.4, where he stood 17.1. Longer legs would match the crown count (1.14 gives 8.63) and pass the sheet by the other. Also, people now stand at the height asked of them: the figure is scaled by its height over `FIGURE_CROWN` (1.776 m), but the posed crown stood 4% under it, at 1.71 m. It's at 1.774 m now.

[scripts/shapes/figure-proportion.mjs](../../scripts/shapes/figure-proportion.mjs) holds it: every bone row a turn, a scale and a stretch along Y; the knees and ankles met; the feet where they were at 1 and 1, standing and walking; the hips on the seat; the head on the pillow; and the roll, a build and the flags reaching the key. In the Figure Lab, "old / new proportions" stands the old figure beside the new, and the Body sliders set the legs and the torso.

Not done:

- Deadball's figures (diamond/figure-rig.js) and the street's crowd bake keep the old proportions. The street's close-ups (gl/street-hd.js) take the new ones through `figurePeople`.
- The talk camera was set for the old height (`TALK_EYE_M`, 1.62 m). Since 2026-12-24 it aims at each person's own eyes: see [Height](#height).
- The women's sheet figure is longer in the leg than ours, by the eyes-to-chin count, 19.8 to 19.1. A `legLen` on the woman's build would close it, and make her taller.

## Height

**Status: built 2026-12-24.** A height that's told is met: a player's own (MORPHEX's slider, 150 to 205 cm) and an NPC's `flags.figure.height`, in metres to the crown.

Until then a player's height never reached the figure. `playerFigure` read `height_cm` to work out the weight and wrote no `height`, so every man stood 1.78 m and every woman 1.64 m, and the slider made you thinner or fatter. It writes `height` now, the same key an NPC has, so everything that already read it works for players: the room, the street's close-up, the street's crowd body and your own body in the Pack and from behind.

Three things were wrong for anybody with a height, NPCs included, and showed once players had one:

- **The height wasn't exact.** The figure was scaled by its height over `FIGURE_CROWN`, but a person's own legs and torso (Proportions) move their crown by up to 4 cm, so somebody told 2.05 m stood anywhere from 2.01 to 2.09. `statureK` in [gl/room-people.js](../../client/game/js/panels/gl/room-people.js) now divides by the crown that person stands at straight (`restCrown`: the rest pose through their own stance, with no stoop). Somebody with no height told still goes by their build's stature over `FIGURE_CROWN`, so they differ by their legs as before.
- **Sitting.** The body was scaled about the pelvis matrix's translation, which is a point 0.95 m under the hips. At 2.05 m the seat of the body was 12 cm over the chair and the feet 7 cm over the floor; at 1.5 m the feet were 6 cm into it. It's scaled about where the hips rest on the seat (`seatPivot`), and each foot is put back where the clip had it with its knee solved again (`feetBy` in [figure-proportion.js](../../client/game/js/panels/figure-proportion.js)). A tall sitter's knees come up; a short one's legs reach down, and hang if they can't reach.
- **Lying.** The feet stayed put and the head moved, 28 cm short of the pillow at 1.5 m. It's scaled about the head (`headPivot`), so the feet reach as far as they reach.

What reads a height, and what was done about each:

- **The talk camera** aimed 1.62 m up for everybody. It now asks `statureOf` for the eyes of whoever you're talking to, so it finds a 1.55 m woman's face and a 2.13 m doorman's.
- **The Pack's camera** framed 2.05 m, which cut a 2.05 m body's hair off. It frames your own height.
- **The MORPHEX pod** draws the draft at its height as you move the slider, and its camera's heights go with it, so the Face tab still finds the face.
- **Card photos and the likeness close-ups** (`archiPhoto`) framed every figure as 1.8 m. They frame the height the figure is drawn at.
- **Sat down in first person** the eye rose 1.63 m for each 1 of your height over the base figure's, which was the old pivot. `SEAT_EYE.up` is 0.78, the eyes' height over the seat.

Left alone:

- **Your eye in first person.** It stands 1.6 m off the floor for everybody (`FPS_EYE`), so the body drawn under it is the eye's own size whatever height you are (`fpK` and `eyeSized` in freelook-view.js). At your own height a short body's cut neck would be seen from above and a tall one's aiming hand would be over the view. Making the eye follow your height is a change to how the whole game is seen, and it's David's to decide.
- **The view from behind you** looks at a point 1.45 m up from 3.4 m back, which holds a 2.05 m body.
- **The skiff** (angler.js) poses your body on its seat itself, at one size.
- **A seat's back.** How far a sitter is brought forward off it is worked out before the height scales them, so a 2.05 m body's back is about 2 cm into the cushion.
- **The head.** It's scaled with the body, so a 2.05 m person's head is 15% bigger than a 1.78 m person's, where a real one's is a few per cent. Scaling it less is in [Open questions](#open-questions).

[figure-proportion.mjs](../../scripts/shapes/figure-proportion.mjs) holds it: a told height met within 2 cm at 1.5 and 2.05 m whatever the legs, the seat of a sat body at one height and its feet on the floor at three heights, the head where it was along the bed, and a player's `height_cm` reaching the figure. In the Figure Lab, `window.__fig.each = (body, i) => ({ figure: { height: 2.05 } })` gives each body its own picks.

## One list of options

**Status: built 2026-12-24.** A player and an NPC are drawn by one pipeline from one set of keys, but each side could vary by things the other couldn't. Now the list is one: [morphex-catalog.js](../../client/shared/morphex-catalog.js) names every option, `playerFigure` writes each as the figure key an NPC's `flags.figure` has, and `lookOf` reads that key whoever it came from. An NPC given a player's keys is the same figure; [variety.mjs](../../scripts/shapes/variety.mjs) holds that.

| What varies | The key | A player | An NPC with nothing told |
|---|---|---|---|
| height | `height` | the Height slider | the build's own, moved by their legs |
| weight | `weight` | the Build slider | rolled |
| body sliders | `shape`, `bust`, `butt` | Shape sliders | the frame's |
| muscle tone and size | `muscle`, `mass` | two sliders | rolled ([physique.js](../../client/shared/physique.js)) |
| legs and torso | `leg_length`, `torso_length` | two sliders | rolled |
| frame | `frame` | a sort by name, or none | rolled ([frame.js](../../client/shared/frame.js)) |
| head | `head` | Face shape | one of seven for their sex |
| fine face, the two sides apart | `tune` | 16 sliders | rolled ([face-roll.js](../../client/shared/face-roll.js)) |
| freckles, moles, makeup | `freckles`, `moles`, `makeup` | three menus | rolled |
| mouth width | `mouth` | a slider | rolled |
| skin | `skin` | ten tones | seven tones |
| age | `age` | four steps | rolled, by degrees |
| skin's wear | `grit` | three steps | rolled |

What was added to each side:

- **NPCs roll the fine face sliders.** Every NPC had one of seven heads for their sex and nothing else in the shape of their face. `faceRoll` rolls each of the MORPHEX's sliders off their id, two rolls averaged and rounded to a whole step: about a third stay at 0, half go one step, one in six goes two, and three is one in a thousand. A player's reach five. The 465 rolled looks in `content/npcs` come out as 465 different faces.
  - It costs no shared meshes. The slider string is in `figureKey`, but every one of the 506 NPCs already had a key of their own from their frame.
  - Who doesn't roll: a settled look (41 NPCs, the portrait among them), a player, and a host's own figures (the stands, the two sports, the bestiary). `flags.figure.tune` beats the roll. `FACE_ROLL.on` 0 is the faces as they were.
  - The street's far crowd head doesn't take a tune (head-morph.js), from a player or a roll. The street's close-up does.
- **NPC age comes on by degrees.** A face was 0 or 0.6 to 1. Whoever rolled old is as old as they were; everybody else is 0 to 0.45, most of them under 0.15 (`ageRoll`), so some have the first lines. Any age at all used to turn rolled hair grey; it now keeps its colour to 0.35 and is grey by 0.6 (`greyAt`). The body still goes by the old value, so nobody's muscle or frame moved.
- **NPC skin is not re-rolled.** The players' three extra tones are one natural tone, chrome grey and synth blue. Rolling from their list would have changed the skin of 490 NPCs, named ones included. Instead `flags.figure.skin` takes a MORPHEX tone by name (`'olive'`) as well as a colour.
- **Players get Legs and Torso**, two Shape sliders: 1.10 with 0.012 a step and 0.97 with 0.008 a step, a little past an NPC's roll. Untouched is the middle, said outright, as the muscle slider is: a player's legs rolled off their id before, so a step up could have been shorter than what they had. The height stays what the Height slider says.
- **Players get a Frame**: the eight sorts for their sex, or none, kept in `appearance_data.shape.frame` (`morphex shape frame pear`). Untouched is none, the build as it was.
- **Players get Mouth width**, a Face slider kept with the others in `appearance_data.face`. It's paint and not the head's shape, so it's `FACE_PAINT` in the catalog and never goes into the `tune` string. Untouched is 0.99, the middle of an NPC's roll.
- **Players get Muscle size** beside Muscle tone. Untouched, it follows the tone as before.
- **Both get Nose width**, a new fine slider: the wings and the pinch above them. It stays inside what the heads themselves span, so the paint on the nose holds.

The pod, the In Between's podium and the typed verbs take the new sliders from the catalog. The Tablet Admin's NPC look editor has Legs, Torso, Frame and Mouth width as well.

Not built:

- **Ears.** `addEar` and `addEarFine` are fixed sizes with no face style passed in, and the paint knows where the ear's folds are. A size and an angle would have to go through both.

### Face marks

**Built 2026-12-24.** Freckles, moles and makeup are paint, and the face's fragment shader in gl/figure-hd.js is as big as D3D will compile. A portrait face already lays a picture over the head through that shader, mixed over the skin by its alpha. Face marks use those same lines and the same texture unit with a picture made from a few numbers, and add no shader code. [face-marks.js](../../client/game/js/panels/face-marks.js) makes the picture; `marksTexture` in gl/figure-hd.js uploads it the first time that look is drawn and keeps the 32 most lately used.

- **The picture** is 256 by 384 over the portrait's box, 0.86 mm a texel, written as bytes with no canvas, so the street's worker makes one as the page does. Where it's clear its colour is the person's skin, so its edges fade into the skin and not to black.
- **Freckles** go across the bridge of the nose and the cheeks, with a few on the forehead: more and darker the higher `freckles` is (0 to 1).
- **Moles** (`moles`, 0 to 3) each sit on one side: a cheek, by the mouth, the jaw, over a brow.
- **Makeup** (`makeup`, a name in `MAKEUP`): eyeshadow from the lash line to under the brow, clear of the eye's opening, and blush on the cheekbone. A makeup that's named sets the lips too, how much of them is lipstick and its colour. `none` is a bare face. A line as fine as eyeliner would need more texels than this; the shader's ink has the lash line.
- **Who has them.** A player chooses each in the pod (Face: Freckles, Moles, Makeup); with no makeup chosen their lips stay as their face came. An NPC with a rolled or worded look rolls them (`marksRoll`): freckles for one in five of the fairest and one in twenty of the darkest, a mole for one in eight, and eyeshadow and blush in one of the styles for a woman whose face already rolled lipstick. In `content/npcs` that's 40 freckled, 48 with a mole and 50 made up. A settled look has only what it names. `MARKS_ROLL.on` 0 is the faces as they were.
- **Not with a portrait.** They share its unit and its switch, so somebody with a portrait keeps the portrait.
- **Only where the head faces the front.** The picture fades out between about 55 and 75 degrees, as a portrait does, so blush stops short of the ear. It isn't on the eyelids' own mesh, so a shut eye has a bare lid.
- The street's far crowd head has none of this.

### A face that isn't the same both sides

**Built 2026-12-24.** Two more fine sliders, Jaw set and Nose line (`skew`, `bend` in the `tune` string), move the head's mesh off its middle in `skullPoint`: the front of the jaw slides sideways, up to 2.5 mm at the chin and nothing by the cheekbones, and the nose's line leans up to 2 mm at its tip. Only the front of the skull moves, so the ears, the hair and the neck fit as they did. The paint is laid out about the middle and stays there, which is how a real face is off: the mouth keeps its place and the chin sits to one side of it. `facePoint` searches the side it's asked for on such a head; on any other it's unchanged. NPCs roll both with the rest, so most are a step off one way or the other.

Not built: the eyes, brows and mouth themselves uneven. Those are the shader's paint, mirrored about the middle.

## Corrective shapes

Built 2026-12-22, and the raised shoulder 2026-12-25. At five places skinning alone left the skin the wrong shape, and there it now changes shape with the joints' angles. It's all in the vertex shader of [gl/figure-hd.js](../../client/game/js/panels/gl/figure-hd.js). The angles are worked out on the CPU in `pose()` from the bones (`uPsdA` for the arms' lift, `uPsdB` for the hips and knees, `uPsdC` for the elbows), so every caller gets them without passing anything: rooms, the street's close-ups and the Figure Lab. The ink shell runs the same functions, so the outline moves with the skin. Clothes follow because a garment hulls the skin under it and is skinned with the same weights. `FIGURE_PSD` holds each one's strength; `on: 0` turns them all off, for an A/B in the Lab.

- **The armpit** (`skinPos`).
  - The cause: the torso's shoulder is partly weighted to the upper arm (`torsoW` in figure.js, by `shoulderShare`). Dual-quaternion skinning turns a half-weighted point halfway round the shoulder joint, along an arc, so under a raised arm those points stood out past the joint as a lobe, and the arm rose off a shelf.
  - As the arm goes up (0.5 to 1.9 rad from hanging), the shoulder's points from 1.1 to 1.43 m blend 70% toward linear blend skinning (`skinLin`). It fades out from 1.37 m, because over the top it left a dip beside the neck. That pulls a half-weighted point in along the chord, where the armpit's hollow belongs.
  - Past a T-pose (1.6 to 2.6 rad), the side and the lats from 1.0 to 1.42 m are drawn up with the upper arm itself, up to 80%. The back takes more than the front: the lats go up with the arm, while drawing the pectoral's edge out toward the elbow made a fin. An arm raised forward takes less (`sideFwd`), or the chest's front went up to the elbow as a sheet.
  - Points with any forearm or hand weight are left alone. This isn't the helper bone tried on 2026-12-01: no new bone is weighted, and no point turns further than its own bones turn it.
- **The raised shoulder** (`capRound`, strength `FIGURE_PSD.cap`). Two faults, both on the skin round the joint:
  - Hanging, the skin between the deltoid and the top of the shoulder cuts straight across, close by the joint. Swung up level, that was a notch up to 38 mm deep with the deltoid a knob beside it. As the arm comes up (0.7 to 1.6 rad) the cut is let out to meet both sides and the deltoid drawn in. How far is the figure's own: the skin is 12 mm from the joint on one woman and 34 mm on one man, and one amount for everybody made a spike on her. `levelCap` in [figure-shoulder.js](../../client/game/js/panels/figure-shoulder.js) measures it once a build and keeps it on the figure as `cap`. It lets go from 1.9 to 2.5 rad, where the skin folds.
  - An upper arm turned about its own length (`handsUp` 55°, folded arms 80°) took the whole deltoid round with it, which left a pleat across the shoulder and a beak on top. The turn (`armTwist`) is now taken back out of the top of the arm and grows to the whole by the elbow. A robot's plates are rigid and keep it.
  - The ink had no line on the underside of a raised arm near the armpit, because the line there is left off for an arm hanging against the chest. It's back once the arm is up.
- **Sitting** (`psdBend`).
  - As the hip bends (0.7 to 1.45 rad), the lower glutes spread 1.2 cm out and 2.2 cm up, and the back of the thigh flattens by 1.2 cm and widens.
  - They're pushed in bind space before skinning, as `flexPush` is, so the skin turns them with the thigh. In a chair they flatten against the seat and spread sideways.
- **The knee in a deep bend** (1.2 to 2.3 rad): the front is pushed out 1.8 cm round the kneecap, so the knee's point is broad instead of a sharp corner. The back of the knee is drawn in 1.1 cm where the hamstrings and calf press together.
- **The elbow fully bent** (1.4 to 2.4 rad): the point is pushed out 1.2 cm and the inner fold drawn in 0.9 cm.

Checked in the Figure Lab, off against on:

- poses: the T-pose, arms up (`cheer`), arms out forward (`holdup`), `flex`, `squats`, `sitRest` and `crouch`;
- people: the man and the woman at weights 0, 0.5 and 1, and the man at `mass` 0 and 1;
- bare and dressed, on the fitted body.

Sleeves and trousers follow the skin with nothing breaking through.

[figure-shoulder.mjs](../../scripts/shapes/figure-shoulder.mjs) swings the arm out level on 56 shoulders and fails a notch deeper than 15.5 mm, or 20.5 mm at the light level. It has its own copy of `capRound`'s curve, and fails if the shader's numbers change without it.

Every figure program still links. Timed cold with `scripts/gl/compile-time.mjs` against the commit before: the lit program took 20.5 s against 20.0 s, and the others are within a second of before. The fragment shaders aren't touched.

Not there yet:

- from straight in front, a faint vertical line is still visible at the lower part of the chest-deltoid seam, 1.26 to 1.32 m;
- on a fully raised arm, the side drawn up leaves a slight lip on top of the shoulder;
- the knee's deep corner is faceted, because the leg's rings are 2.4 cm apart and a corrective can't add rings;
- the knee and elbow amounts are a first guess and read as subtle at room distance.

## Cloth tension

Built 2026-12-22. The folds that move are cloth bunching where a joint bends. Tension is the other half: cloth pulled tight by a pose. [gl/cloth-tension.js](../../client/game/js/panels/gl/cloth-tension.js) draws five pulls:

- **Across the back.** An arm reaching forward, more if it reaches across the body, or a forearm folded level across the chest with the hand in front of the shoulder. Three strokes from behind each armpit up toward the spine, fanning down the shoulder blade.
- **Over a raised shoulder.** An arm lifted past about 70 degrees, full by about 140. Three strokes on the sleeve from the armpit diagonally over the cap toward the deltoid, front and back alike. They're placed round the arm, as the elbow's folds are, so they stay on the sleeve and face out when the arm is up.
- **Across a thigh.** A long step, one thigh well forward of the other (a walk's stride pulls about half at its longest, a run's in full), or a kick, a thigh high with the knee near straight. Trousers pull down the front of the forward thigh from the fork toward the outside of the knee, and down the back of the trailing one. A skirt, or a long top's skirt, pulls across the front from the forward knee to the other hip.
- **The crotch and the seat.** Both thighs up, sitting or squatting. Whiskers from the fork out along each groin, lines out and down across each cheek, and on a skirt lines across the lap. When the seat pulls harder than either thigh, the seat's strokes are the ones drawn.
- **At the buttons.** Both arms taken back (or one well back), or the chest arched back over the pelvis. Short pulls out to each side of the nearest button, mirrored side to side but not up and down: mirrored both ways, every button wore a bow tie. The buttons over the chest pull most and the ones at the waist least. The heights are the paint's: the panel buttons, a shirt's placket (its top four only), the suit's one button and the cassock's row. A coat or jacket with no front painted is taken as buttoned down the middle, and a zip pulls half as hard. A cut with no closed front doesn't pull here.

**How it's worked out.** Each pull is one number a figure. `clothTensionOf` measures it on the CPU from the posed bones the record already carries (`rows`): the upper arm and forearm in the chest's frame, the thighs in the pelvis's, and the knees from `flex`. The numbers are the same at every point of a body, so they go as four uniforms (`uTens[4]`), not as a varying, which would cost interpolators and per-vertex work for the same values. Nothing in the vertex shader changed.

**How it's drawn.** `clothTension` in the fragment shader picks the one region a point is in, in bind space, so a stroke stays on the cloth however the body moves. It then lays three strokes through `fold()`, the soft dark stroke with a lit edge that the bending folds use, each a little fainter and finer than the last. There's no loop: the point works out which of the three it's nearest and makes one `fold()` call for that one. Trousers pull half again as hard as other cloth, since they're usually the darkest thing a person wears and a darkened navy hardly shows. Tone, not ink, laid on the base colour before the light, so a shadow stays one flat tone over it. It's called from the same line as `clothFolds`, for the top, the shirt and the trousers.

**Fit.** A fitted cloth shows every pull and a loose one takes up the slack first. `clothFit` runs from 0.45 (`hug` 0, `ease` 0.016 or more: a coat, a jacket, an oversized tee) to 1 (a tee, a crop top, a pencil skirt), from `hug` and `ease` in `FIGURE_CUTS` and the bottoms' legs and skirts. The top's pulls carry the top's fit and the legs' pulls the legs' fit (trousers 0.84). A hoodie at 0.48 pulls about half as hard as a tee. The button pull weighs the closure more than the fit.

**The switch.** `CLOTH_TENSION.on = false` (exported from cloth-tension.js) sends zeros and the shader returns at once, and `CLOTH_TENSION.k` scales every pull. The lab's console reaches it with `(await import('/client/game/js/panels/gl/cloth-tension.js')).CLOTH_TENSION`.

**What it cost.** Nothing measurable at link. The cloth program (`figure-hd.js#2`, FS_CLOTH) was linked cold on this machine (RTX 2070 SUPER, ANGLE on D3D11, sibling sessions running) in five paired rounds, HEAD and this change one after the other, with a literal changed in each so Chrome's shader cache missed: HEAD 20.2, 21.0, 20.3, 24.6 and 29.0 s; with tension 21.6, 21.0, 21.3, 23.3 and 25.0 s. A sixth round, where both spiked (46 and 153 s), is left out. The translated HLSL grew 3% (154,601 to 159,523 characters). The first shapes cost more. In one round, three `fold()` calls in a constant loop linked in 40 s against HEAD's 32, since FXC unrolls it into three copies, and a loop counted by a uniform took 125 s. The timings are `scripts/gl/compile-time.mjs`'s, which polls once a second in a background tab, so read them to the second. The other figure programs didn't change.

**Checked by** [cloth-tension.mjs](../../scripts/shapes/cloth-tension.mjs), which poses people through `figurePeople` as a room does. Standing with the hands down (four idles) pulls nowhere. Reaching and arms crossed pull the back, and arms up pull the sleeves. Hands behind pull a jacket's buttons and not its back, and a tee, which has none, not at all. Sitting and squatting pull the seat harder than the thighs. Over a whole cycle a walk pulls each thigh between a fifth and three quarters and never the seat, a run pulls each in full, and a kick pulls its thigh. A hoodie and a coat pull less than a tee. Every number is finite and in 0 to 1, and the switch off sends zeros.

Still to do:

- the chest filling out as it breathes. Nothing measures it yet; `actor-layers.js`'s breath turns the bones rather than scaling the chest;
- the strokes are still faint on dark cloth (denim, black), as the bending folds are, since `fold()` multiplies the base colour: the seat and a run's thigh read on navy chinos, but a kick and the crotch when sitting barely do;
- a long coat's skirt takes the trousers' stride pull at the coat's fit, but not the way a vent opens.

## Open questions

- **The street's own close-ups.** Answered by [street-people-ladder.md](street-people-ladder.md): the nearest few people on the street are drawn with this figure (gl/street-hd.js), posed on the CPU by `figurePeople` for now, and the crowd is dressed from the same look.
- **Tying the comic manner to the setting.** The close-up figure ignores the Cel Shading switch. If the plain look is meant to stay a real choice, the figure needs a plain rendering that doesn't read as uncanny.
- **More cuts.** Shorts, skirts, hoods and order dress, each a cut over the same body.
- **A head that grows less than the body.** A told height scales the whole figure, head and all. A real head hardly changes with height, so a 2.05 m person's is 15% too big and a 1.5 m person's 15% too small. The head bone could take back part of the scale in `stance`, as a frame's head size does; `restCrown` would then have to be solved with it, since the head's size moves the crown.
- **Your eye at your own height.** In first person the eye is 1.6 m up for everybody and your body under it is drawn at that size. See [Height](#height).
