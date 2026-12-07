# The glasshouses on Yarrow Lane *(as built)*

**Status: BUILT 2026-12-05, outside only.** Two glasshouses, the Tropical House and the Fern House, stand on
two blocks of 2 by 2 tiles on the River Road ridge in Halcyon Fields, west of the Coliseum. They replace
eight of the [Hughson towers](hughson-towers.md). The tiles are sealed: there's no door, no rooms and no
keeper yet.

## Where

⚠ **Not the Palm House.** That's the second dome by the Buried Road (906,917). This one is the Tropical
House; its internal key is still `palm_house`.


| House | Tiles | Map code | Was |
| --- | --- | --- | --- |
| The Tropical House | 887..888, 913..914 | `TP` on 888,914 | 5 and 7 River Road (38, 34), 5 and 7 Yarrow Lane (26, 22) |
| The Fern House | 887..888, 916..917 | `FR` on 888,917 | 9 and 11 River Road (46, 36), 9 and 11 Yarrow Lane (28, 20) |

[client/shared/glasshouse-plan.js](../../client/shared/glasshouse-plan.js) is the one plan: where each
block stands and which tile is which. Every tile carries its own building type, `<house>_<column>_<row>`,
and the model registry builds its rows from that file, as it does for [the Works](the-works.md). All four
tiles of a block face east, onto Yarrow Lane, where the door is drawn. The River Road tiles used to face
west.

The two blocks were picked so nothing touches the park: Yarrow Lane and the towers on x 890 are between
them and the bowl, and the first sites tried (891,911 and 891,920) were in Hughson Gardens' way.

## The model

One arm, `palm_house` in [glass/models/conservatory.js](../../client/game/js/panels/glass/models/conservatory.js),
draws both houses in block coordinates and keeps on each tile only the faces whose middle is on it. It's
sized in constants, never `fh` and `h`.

- **The shell.** A superellipse in plan (a square with soft corners) about 1.7 tiles across. Glass walls
  rise from a plinth to just under half a tile, then a quarter-ellipse roof springs from them vertically
  to a tile high, so wall and roof read as one surface. A chrome halo floats over the crown on four struts.
- **The glass.** Film on the live pass (`emitPane`), drawn after the world, so it carries the sky, a
  Fresnel edge and a ripple, and the jungle shows through it from every side. It's misted by how warm the
  air behind it is: thick low on the walls, patchy pane to pane, clear up the roof. Condensation runs
  down the lower walls. Over it are chrome mullions, transoms, a ring beam and a twisted diagrid.
- **Inside.** A planted rock with a waterfall into a pool, a winding stone path, a white walkway round
  the house at about a third of its height, and one bed over the whole floor: broadleaf trees on
  buttress roots with moss hanging off them and lianas slung between them, palms, tree ferns, bananas,
  clumps of leaf with flowers and coloured leaves, ground ferns, bromeliads, vines off the ring beam,
  and ground cover between everything so no soil shows. The Fern House has more ferns and fewer palms.
  A tree's height is held to the headroom where it stands, so no crown is pressed flat on the roof.
- **At night** the planting takes its lit colours, and cyan lines trace the halo, the walkway and a ring
  of water round the plinth.
- **The way in** is on Yarrow Lane: a bridge over the water ring to a lit doorway under a chrome visor.

⚠ **The planting belongs to the house, not the tile.** It's placed from the house (`variant` on the
registry row), never the tile seed, or each slice would grow a different jungle and the four wouldn't meet.

⚠ **The glass is never a flat in the mesh.** A see-through flat writes depth, so one tile's glass hid
the planting of every tile drawn after it: the roof read as a green lid and the house as four sectors.
As film it's there near to and gone from the mesh and Lite, so far off the house is a chrome frame over
a jungle, and the Modelshop (mesh only) shows it with no glass.

⚠ **The glass is no mass.** Collision and shadows see the house as the stepped boxes pushed under
`SHAPE_SINK`. Each slice keeps chrome mass up near its roof (a corner pier and a halo strut), or gl:mesh
finds the diagrid standing off the building. Each slice's boxes take the house's seed, not the tile's,
so the four match.

## The foliage kit

[glass/tropical.js](../../client/game/js/panels/glass/tropical.js) holds the plants: `palm`, `treeFern`
(a ground fern at height 0), `banana`, `broadleafTree`, `leafMass`, `tuft` (ground cover), `liana`,
`bromeliad`, `vine` and `rock`. It imports nothing from the renderer; each takes an emitter
`q(pts, day, lit)`, so any arm can plant a bed through its own clipping.

There are no textures, so the surface is in the colours: a leaf darkens toward its base and yellows
toward its tip, a frond's leaflets alternate, a leaf with the light behind it glows yellow-green, a
crown is sunlit on top and shaded under, and bark streaks. One slow drift of hue (`drift`) runs over the
whole bed by position, so neighbouring plants share their light whichever tile they're on. Night
colours come from `growLit`, which lifts saturation and warms the green under lamps.

## Cost

Each tile is 2,500 to 3,300 faces, under the per-model cap of 5,315. The eight types add about 20,000
faces to the global mesh budget in `scripts/shapes/glmesh.budget.json`, so that budget is re-blessed
with this build.

## What isn't done

- **The inside.** A door and rooms: the glasshouse floor, the walkway and the rock.
- **Lite.** Re-bake after the content is imported, or `scripts/lite/smoke.mjs` fails the push.
