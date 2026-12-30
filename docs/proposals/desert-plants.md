# Desert plants

**Status: built (2026-12-30).** 21 plants grown spine by spine, 12 new species round the Reach, and low growth between
them. The phone keeps the cards.

The Reach's cacti used to be flat pictures from any distance, and ten species covered the whole of its scrub. Near the eye
each is now a grown plant, drawn by the same layer as the trees ([park-trees.md](park-trees.md)), and 23 species grow there.

## The pieces

| File | Role |
|---|---|
| `client/game/js/panels/gl/cactus-kit.js` | The plants. Seeded, pure, no GL. A near, a far and a low level of each. |
| `client/game/js/panels/gl/park-trees.js` | Draws them: the record's `mesh` names the plant and `acc` its flower colour. |
| `client/game/js/panels/glass/flora-draw.js` | The far cards. `paintDesert` paints a cactus's card off its own low level, so the card has the arms the plant has. |
| `content/map/flora.json` | The species, and the low growth under `under`. |
| `client/shared/flora.js` | Where each stands. `floraUnder` is the low growth. |
| `windshield.js` `grownFloraGL`, `understoryGL` | Which of them are sent, and at which level. |

## The plants

`DESERT_KINDS` in the kit is the table: three saguaros (young, in its prime, old), two prickly pears, two chollas, a barrel
that leans south as real ones do, an agave with and without its flower stalk, a yucca, two Joshua trees, ocotillo, organ
pipe, hedgehog, sotol, the ribs of a dead saguaro, palo verde, a patch of flowers and a stand of bunchgrass.

- **The skin is ribs in the shader as well as in the mesh.** A saguaro's pleats are geometry near the eye. Its spine
  clusters, the dots they grow from and the line down each rib are painted in the fragment shader's skin branch.
- **Spines shrink into the skin with distance**, so nothing thinner than a pixel shimmers.
- **A flower needs a second colour.** A petal collapses to nothing on a species with no `accent`, on the grown plant and on
  its card. The bush has petals too, so creosote and brittlebush flower.
- **A species' three variants are three plants** (`PICK`): a big saguaro is an old one with more arms, not a young one scaled up.
- **A form's height is its card's.** `done()` scales a plant to `FLORA_FORM_H`. The agave's stalk is the exception: it stands
  over that height on the plant and on the card alike.
- **Four branches deep at most** (`TREE_DEPTH`), or the shader stops before the root and the outer twigs miss part of the sway.

## Where they grow

A species with `"halo": "scrub"` grows on scrub ground and in the country round it. That's the Reach, from about x 866 to 960
and y 984 to 1094, and a few smaller patches of scrub further east, which get the same plants. `thicker` puts more plants on
each tile there.

`under` is the low growth: bunchgrass, bursage, brittlebush, hedgehog, globemallow and two prickly pears, up to 24 a tile. A
tile is 18 m across, so three plants on one left the ground at your feet bare. It has no card. The first two on a tile
come up from 4.2 tiles away and the rest from 1.5 to 2.7, each fading in over three quarters of a tile. A walker's line
(`floraLine`) never names it, and it isn't sent from the air, behind you, or on a road or a built tile.

## What it costs

Measured in the Modelshop's street view at 907,1034, on foot at 1920 by 1080:

| | CPU a frame (median) | GPU, solids pass | Vertices |
|---|---|---|---|
| Cards only | 9.3 ms | 0.01 ms | 0.4M |
| Grown plants | 9.1 ms | 0.53 ms | 0.5 to 0.7M |
| Grown plants and low growth | 9.8 ms | 0.96 ms | 1.7M |

The low growth is in full detail only from very near (`grownFloraGL`), since each plant is small. At the distances a full-size
plant uses, it was 3.3M vertices.

`RENDER_TUNE.understory = 0` turns the low growth off. `RENDER_TUNE.woodTrees = 0` puts every plant back to its card.

## Checking it

`node scripts/shapes/desert-plants.mjs` grows every plant and checks its size against its card, its budget, its foot and its
branches, then the species round the Reach and what a frame sends. `--report` prints the sizes. The Tree Lab
(`npm run modelshop`, `/tree-lab.html?kind=desert`) draws them all, and `?kind=saguaro_old` draws one.

After editing `content/map/flora.json`, run `npm run wildlands:bake`.
