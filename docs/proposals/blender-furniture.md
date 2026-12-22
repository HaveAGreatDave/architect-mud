# Furniture from Blender

**Status: phase 1 built (import, bake, drawing in ROOM, the gate); phases 2 and 3 are design.**

A piece of furniture can be modelled in Blender and drawn in the game. The model replaces how the piece looks and nothing else: a furniture row still gets its arche, verbs, seats and place in the room from its own flags, as every piece does (client/shared/room-layout.js). Only the forms in `drawPiece` (gl/room-mesh.js) are code; this gives a row a mesh in place of its form.

## Phase 1: a static piece (built)

### In Blender

- Model in metres, Z up, with the piece's **front facing -Y** (so Blender's Front view looks at its front). Where the origin is doesn't matter: the import centres the piece on its footprint and stands it on the floor.
- **Name each material for what it's made of**, and the piece's own seed colours it, so one model comes in every colour and wears like everything else in a room:

  | Material name | Drawn as |
  |---|---|
  | `fabric` | the seed's upholstery, with the woven texture |
  | `wood` | the seed's wood, with the grain (oak in a fine flat) |
  | `leather` | a leather off the seed |
  | `enamel` | the seed's enamel, gloss |
  | `plastic` | the seed's plastic |
  | `steel` | brushed steel |

  `Fabric.001`, `fabric_seat` and `Wood back` all count. Any other material keeps the base colour you gave it, drawn as metal (Metallic 0.5 or more), gloss (Roughness 0.3 or less), satin (to 0.55) or matte. A material with Emission, or named `lamp`, is a light on the room's dimmer.
- Textures and UVs aren't read. A slot's texture is laid along each face's own direction, so nothing needs unwrapping.
- Keep it under **12,000 triangles** (Decimate, or a lower Subdivision level). A room holds a dozen pieces and builds them all whenever it's built.
- Smooth shading carries through; so do sharp edges.
- **File > Export > glTF 2.0**, Format **glTF Binary (.glb)**. Under Data > Mesh tick **Apply Modifiers**, or a mirror or a subdivision is left behind. Leave compression off. Tick Include > Selected Objects if the file has more than the piece.

### In the repo

```bash
npm run furniture:import -- tools/furniture/sources/lounge_chair.glb --name "Lounge chair"
```

That writes `content/furniture_models/<id>.json` (the id is the file's name unless `--id` says otherwise) and bakes it. It prints the size it read and what each material became. To change the model, export again and import again: the name and note are kept and the geometry replaced. Keep the `.glb` under `tools/furniture/sources/` so it can be imported again.

Then give a furniture row (or the item a player places) the model:

```json
"look": { "arche": "seat", "model": "lounge_chair" }
```

The piece is the model's own size; `look.dims` stretches it. An id that isn't baked is passed over and the form draws as ever, and the gate fails on it.

The Room Lab (`/room-lab.html?zone=<room>` on the Modelshop) shows it in its room with no server.

### How it's put together

- `client/shared/glb.js` `parseGLBScene` reads each primitive with its node's name, its material, and its points and normals placed by the node tree.
- `client/shared/furniture-model.js` turns that into a model document: x turned over into the piece's frame (Blender's +X is the piece's own left), the winding with it, the footprint centred, points to half a millimetre and normals to 1/127, a slot per material. It also validates and decodes one.
- `scripts/furniture/import.mjs` writes the file; `scripts/furniture/bake.mjs` (`npm run furniture:bake`) writes `client/shared/furniture-models.js` (each model's size, which the layout reads on the server and the client) and `client/shared/furniture-meshes.js` (the geometry, which only ROOM reads). `furniture_models` is in `NON_TABLE_DIRS`, so the content pipeline leaves it alone.
- `room-layout.js` `rowLook` carries `look.model` onto the piece and `dimsOf` gives it the model's size.
- `gl/room-furniture.js` `drawModelPiece` draws it through the room kit's `tri` (gl/room-kit.js), which lights each corner as `quad` does without cutting the face into cells. So the room's light, the ink, the prompt's outline and the room worker all take it with no change of their own.
- `scripts/shapes/furniture.mjs`, in the push gate, checks the bake is fresh, every `look.model` in `content/` is baked, an import comes in the right way round (a part on Blender's +X lands on -x, every triangle wound out along its normal, the feet on the floor), and each model builds in a room at its own size and stretched.

`scripts/furniture/sample.mjs` writes `tools/furniture/sources/lounge_chair.glb` in the layout Blender's exporter uses, for testing with no Blender installed. It's the sample, not a model anybody made, and nothing in `content/` draws it.

## Phase 2: seats and moving parts (design)

- **Empties for where a body goes.** An empty named `seat`, `seat.001` and so on puts a seat at its place and facing; `lie` a place to lie; `climb` the top you can step up onto. Without them the arche's own rules work it out from the size, as now. room-layout.js already turns a piece into seats and climbs by arche; a model's empties would go in ahead of that.
- **Doors and drawers.** An object named `door.L` or `drawer.1`, with its origin on the hinge or the runner, opens with the piece's `open` verb on ROOM's door swings (`swingBatch`).
- **An import page in the Modelshop**: drop a GLB, see it in a room with a seed slider, save the file.

## Phase 3: when there are many (design)

- Every model is in one module today, loaded with ROOM. Past a few dozen, each goes in a module of its own, loaded before the room that names it is built (in the room worker and on the page).
- Glass (a see-through material draws solid now and the import warns), and a texture of the model's own off its UVs.
- A level of detail: a model further than a room away drawn from a decimated copy.

## Rules

- The model is the look only. Gameplay is the row's flags, so a model can't make a chair into a bed.
- The look still comes from data, never from a name (gl/room-mesh.js): a slot takes the piece's seed, and nothing may special-case a model's id.
- Edit the `.glb` and import again; never edit the geometry in the JSON by hand.
