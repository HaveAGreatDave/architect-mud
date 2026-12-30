# Park trees in the wind

**Status: built (parks 2026-11-28; grass, forest, city ground and the willows 2026-12-22; bark and sunlit leaves 2026-12-25; the wild's trees and bushes 2026-12-29).**
Grown trees, the wind, the near and far levels, the comic line, the bark, the sun through the leaves and the gate are in; the
phone keeps the old trees. Shadows of the moving leaves
aren't done (see What's left). Snow settles on the crowns.

A park's tree used to be parkGeom's `tree` in [windshield.js](../../client/game/js/panels/windshield.js):
a trunk, a few boughs and five to seven lumpy clumps, still. Near the eye it's now a grown broadleaf,
trunk to leaf, that the wind bends on the GPU.

## The pieces

| File | What it holds |
|---|---|
| [gl/tree-kit.js](../../client/game/js/panels/gl/tree-kit.js) | Grows a tree from a seed: four variants, each at two levels. Holds the wind's numbers and `bendPoint`, the shader's bend in JS. Pure, so the gate runs it in Node. |
| [gl/park-trees.js](../../client/game/js/panels/gl/park-trees.js) | The GL layer: one static mesh and one pivot texture for each variant and level, one instanced draw each, the wind in the vertex shader, the comic ink pass. |
| `parkSolidsGL` and `heroTreeRec` in windshield.js | Near the eye, a park tile's faces leave its trees out (parkGeom's `hero`) and each tree goes to the bay list as a record. |
| `grownTreesGL`, `forestStand` and `woodRec` in windshield.js | The same for the trees outside a park: a lone tree on grass or open city ground, and a forest tile's stand. |
| `treeWind` in windshield.js | The frame's wind for the trees, on `BAY_SINK.treeWind`. |
| `treeSun` in windshield.js | Where the sun is and how much of it there is, on the same object as the wind. |
| [gl/core/detail/bark-families.js](../../client/game/js/panels/gl/core/detail/bark-families.js) | The four painted barks. `barkTextures` in detail.js holds them in an array of their own. |
| [gl/context.js](../../client/game/js/panels/gl/context.js) | `uploadSolids` splits out records with `tree` set; `drawSolids` draws them after the birds. |
| [Tree Lab](../../tools/modelshop/README.md) (`/tree-lab.html` on the Modelshop) | The trees on a lawn in a wind and a sun you set, one kind at a time if you like. |
| [scripts/shapes/park-trees.mjs](../../scripts/shapes/park-trees.mjs) | The gate. |

## The tree

A tree has a trunk with a root flare and a lean of its own, seven to nine boughs above the fork,
four to six branches on each bough and three to five twigs on each branch. The near level carries
about 6,400 leaves. Each leaf is a blade folded along its midrib (two triangles) on a short stalk,
turned up and out from the middle of the crown, darker inside the crown than on its shell. One leaf
in sixteen has turned copper or yellow. The far level drops the twigs and grows 1,500 leaves at
twice the size on the branches, so the crown covers about the same sky.

| Level | Vertices | Leaves | Branches | Grown in |
|---|---|---|---|---|
| near | 48,000 to 50,000 | about 6,400 | 200 to 240 | 30 to 60 ms |
| far | about 11,000 | about 1,500 | about 35 | 5 to 7 ms |

A tree stands about 5.5 m with a crown about 5.5 m across, the size of the old tree at scale 1, so
the dressings it stands in still fit. Its leaf colour is the old tree's (parkGeom's `LEAF`), passed on
the record, so a copper beech is still a copper beech.

The layer grows all four far meshes the first time a tree is needed and then one near mesh a frame.
A near tree whose mesh isn't ready yet is drawn at the far level.

## The weeping willow

The willow has its own recipe (`growWillow` in tree-kit.js, 2026-12-22), after *Salix babylonica*. It used to be the
broadleaf with whips on it: a thin pole, bare spokes over the top and leaves 9 cm wide.

- **The trunk** is short and stout with furrowed grey bark, and forks at about 1.5 m into five limbs that climb and spread.
- **The crown** is a dome 8 m tall and about 9 m across. The 42 branches are grown back from ends laid evenly over it, so it
  has no gaps, and each arches over at the top.
- **The curtain** is about 700 whips, falling straight in one tress a branch, most to within a metre of the ground. A tress is
  lighter on its face than in its core, and the comic line runs down its edges.
- **The leaves** are lances 20 to 38 cm long and a sixth as wide, strung round the whole of a whip, yellower at its end, with
  the odd pale underside. A real one is half that length; any smaller and the curtain needs more leaves than it can have.
- **In the wind** a whip hangs like a chain (`flex` in the pivot texture, `WHIP_ROOT`, `WHIP_LAG` and `WHIP_GIVE`): its tip goes
  further than its root and later. In a gale the longest stream about 4 m.

It's 138,000 vertices near and 24,000 far, so the layer draws at most `WILLOW_NEAR_MAX` (5) near ones, the nearest.

The wild willows (`form: 'weeping'` in [flora.json](../../content/map/flora.json), mostly on marsh) are the same tree through
`grownFloraGL`, and past `heroTreeFar`, on a phone and with `woodTrees` 0 they're the card in `glass/flora-draw.js`, painted to
match. They stand 11 to 17 m; they were 20 to 35, which no willow is.

## The wild's trees and bushes

Open country used to send flat cards at any distance, and most had their tops cut off square: the painter drew a crown up to
1.36 times the plant's height on a card that allowed 1.12. Since 2026-12-29 `grownFloraGL` sends a record for each tree and bush
near the eye, at the height and colour of the card it stands in for.

| Growth form | Grown as | Out to |
|---|---|---|
| `weeping` (willow) | the willow | `heroTreeFar` |
| `broadtree`: cottonwood | the lime | `heroTreeFar` |
| `broadtree` under full size: mesquite | the plane, wide and flat-topped | `heroTreeFar` |
| `juniper` | the juniper, `JUNIPER` in tree-kit.js: 4.6 m, leafy to the ground, several stems | `heroTreeFar` |
| `shrub`, `feathery` (tamarisk) | the bush, `BUSH` in tree-kit.js: 1.3 m, all stems and leaf | 6 tiles (`BUSH_FAR`) |

- **The scrub is cheap.** A juniper is 36,300 vertices near and 8,700 far, a bush 13,400 and 3,600. On a prairie with cottonwoods,
  junipers and sagebrush all round, the grown plants cost 0.4 ms of GPU and 0.1 ms of CPU a frame (1280×720, RTX 2070 SUPER).
- **The cards are the far version**, and all a phone draws. Their crowns are bunches of pointed leaves (`leafBunch` in
  `glass/flora-draw.js`, which the park and forest cards use too), and each card is as big as its own painter reaches
  (`plantReach`), so none can be cut off.
- **Cacti, yucca, agave, grass and flowers are grown too**, by `gl/cactus-kit.js` ([desert-plants.md](desert-plants.md)). Dead snags
  and thorn are still cards at any distance.

## The wind

The approach is Pivot Painter's: every branch is a column of a float texture holding where it leaves
its parent (its pivot), which way it points, its length, its parent, its depth and its own phase. A
vertex records the branch it's on. The vertex shader bends it about that branch's pivot, then about
the parent's pivot, out to the trunk, so a twig rides its branch and the branch its bough. A leaf
first twists on its stalk about its midrib.

A baked animation (a VAT) was the first idea, and it's the wrong tool for this: a baked loop blows
one way at one strength. Wind changes direction and gusts, and the trees follow it:

- **It blows toward its bearing**, as the windsocks fly. `treeWind` and the cards' `windBillboards` take `windFromView`'s
  `dx` and `dy` as they are; negated, the trees and grass leaned into the wind until 2026-12-30.
- **The wind is the server's**, through `windFromView` (gusted off the wall clock by
  [wind-gust.js](../../client/shared/wind-gust.js)), so every player sees the same gust. Strength is
  0 to 1, a gale at 60 kph.
- **Each depth has its own terms** (`WIND_LEAN`, `WIND_SWING`, `WIND_FREQ`): a steady push that grows
  with the square of the strength, and a swing on top of it. Twigs move most and fastest, the trunk
  least and slowest. The trunk bends like a cane, by the square of the height, so its foot never moves.
- **A gust runs through a stand along the wind.** Its phase is the tree's world position along the
  wind direction, not the window's, so it doesn't jump when the window recentres.
- **Still air isn't dead.** Below `WIND_FLOOR` the leaves still tremble a little.

In a gale the top of a tree moves about 1.3 m.

⚠ **`bendPoint` and the vertex shader are one function written twice.** The terms are written into the
GLSL from the kit's constants, and the gate checks the shader text carries them, but the code around
them has to be changed in both places.

## Bark and leaves up close

`RENDER_TUNE.treeTex` (1, 0 on `PHONE_TIER`; "Bark and leaves" in the bench list) is for a tree you're standing beside. Until
2026-12-25 its trunk was a brown tube of eight flat sides and its leaves were one green whichever way the sun was.

**The wood** is one tube for every kind of tree (`woodTube` in tree-kit.js):

- **The trunk is rounder and has roots.** It has 14 to 20 sides near and 8 to 10 far, and five to seven roots that stand out at
  the ground and are gone a trunk's width up (`trunkShape`). It starts 12 cm under the ground, so there's no gap on a slope.
- **The bark is painted**, one layer a kind: long broken ridges on the oak, lime and plane, pale skin with dark diamonds on the
  poplar, scales on the fir and the conifer, a loose net of ridges on the willow. `BARK_OF` holds each tree's layer, scale,
  colour, moss and how much light its leaves let through.
- **It's lit in flat tones**: three in the sun, two in shade, with a crisp edge under Cel Shading. It takes the shadow of the crown
  above it from the street-furniture shadow map and a building's from the city's. The comic look inks the furrows.
- **It fades with distance by its mips**, so it doesn't shimmer.

A wood vertex has no stalk and no midrib, so its bark went into those six floats and the vertex didn't grow.

⚠ **A whole number of repeats goes round a branch**, or the bark is cut down one side. ⚠ **Each ring's frame is the last one's
turned with the branch.** Flattened onto the new ring instead, it flipped where a willow's bough goes over its top. The gate checks both.

**A leaf** is in the sun or it isn't. The vertex shader takes the crown as an egg (`crownEgg`), works out how much of it is between
the leaf and the sun, and lets the leaf's own luck and the side of its bunch decide. So a crown has lit clumps and dark ones.

| The leaf | What it looks like |
|---|---|
| in the sun, lit side to you | bright, a little warm |
| in the sun, the sun behind it | warm yellow-green, brightest in line with the sun; much less on a needle |
| out of the sun | dark and a little blue |

How much of this there is comes from `treeSun`: all of it on a clear day, going as the sun sets, none at night, in rain or under
cloud. With none, the leaves are exactly as they were and the bark takes the old fixed light.

### What it costs

Measured in the Modelshop at 1920 by 1080, on foot, over five blocks of six frames each way, turn about, with other sessions
using the same GPU. The numbers are the medians of the pass that draws the trees:

| Where | Off | On | Lowest, off / on |
|---|---|---|---|
| Beside an oak at 893,926 | 2.03 ms | 2.11 ms | 1.84 / 1.66 ms |
| Under a conifer at 896,928 | 2.64 ms | 2.62 ms | 2.31 / 2.38 ms |
| In the woodland there | 2.26 ms | 2.25 ms | 1.77 / 1.83 ms |
| Under a willow at 906,936 | 2.46 ms | 1.62 ms | 1.42 / 1.41 ms |

The difference is inside the noise everywhere (the willow's "off" median is another session's load). The shader compiles cold in
about 0.17 s where it took 0.09, once. The bark is painted in a worker, about 0.6 s for all four; until it lands the wood is plain.

`treeTex` 0 brings back the plain wood and the one green. It doesn't bring back the eight-sided trunk: the mesh is the same either way.

## Near the eye

`parkSolidsGL` asks parkGeom for a tile's faces with `hero` set when the tile is within
`heroTreeFar` (14) tiles of the eye. Then `tree()` lists each tree on `out.trees` instead of drawing
it, and `heroTreeRec` turns each one into a record. A tree within `heroTreeNear` (3) tiles draws the
near level, and one further out the far level. Past `heroTreeFar` the tile draws the old trees as before.
The layer draws at most `NEAR_MAX` (24) near trees, the nearest, and the rest at the far level.

The street-furniture shadow map ([gl/propshadow.js](../../client/game/js/panels/gl/propshadow.js))
puts a tree's shadow on the lawn from a stand-in shape, a trunk, boughs and bunches of leaf
([gl/tree-shade.js](../../client/game/js/panels/gl/tree-shade.js)), since 2026-12-25. Each record also
carries `p`, a ten-sided disc at the crown, which was all it cast before that and is still what the
other readers of a solid's points see. See
[glass-notes.md](../reference/glass-notes.md#grass-and-pebbles-and-the-shadows-on-them-render_tuneglgroundkit).

`RENDER_TUNE.heroTrees` 0 turns the whole thing off and gives back the old trees exactly. It's 0 on
`PHONE_TIER`.

### What it costs

Measured in the Modelshop through the real paint (900 by 520, on foot, a 30-frame median after
warm-up):

| Where | Trees drawn | CPU on / off | GPU on / off |
|---|---|---|---|
| Beside the grove at 909,912 | 4 | 28.1 / 29.8 ms | 7.5 / 8.2 ms |
| In the middle of the 890 to 897 parks | 17 | 26.5 / 24.3 ms | 9.0 / 9.6 ms |

Both differences are inside the noise between runs. The CPU sends 12 floats a tree a frame, and the
vertex shader does the rest.

## Outside the parks

Grass tiles, forest tiles and the odd tree on open city ground used to send flat cards (`drawTreeBB`,
`drawConiferBB`). Within `heroTreeFar` of the eye they send records to the same layer instead.
`RENDER_TUNE.woodTrees` 0 puts the cards back there and leaves the parks alone.

- **A lone tree stands off the tile's middle**, 0.18 to 0.28 of a tile each way. A walker arrives on
  the middle and leaves along the middle lines, and a grown trunk would be in the way.
- **A forest tile has four to six trees**, about a third of them conifers. `forestStand` places them and both
  the cards and the grown trees read it, so one hands over to the other on the same spot.
- **The conifer** is `CONIFER` in tree-kit.js, grown by the same function as the holiday fir. It stands
  7 to 11 m and has 49,200 vertices near and 11,500 far.
- **The governor thins them on the tile's seed**, as it did the cards.

⚠ **The cards weren't visible in GLASS before this.** The billboard layer adds a card's offsets in clip space,
where y goes up, and the scatter measures its anchor down from the top, so from 2026-09-09 every scatter
card hung head down inside the ground. The trees, rocks, scrub, yard
pieces and wildlands plants now carry `up` (`cardEdges` in
[gl/billboards.js](../../client/game/js/panels/gl/billboards.js)), and the gate checks all of them but the yard
pieces. A street person's fallback card and the marquee's rooftop neon still don't, so they're still buried.

Standing them up showed four things that had never been seen, all fixed: a willow three to five times its
form's size ran off its 512 px card (an oversized plant is now painted smaller and stretched back), its strands
hung wider than its crown, every rock was one flat wedge that ignored the night, and the landing stage's fuel kit
stood under its deck.

Measured in the Modelshop at 1920 by 1080, on foot in the forest at 893,928, over six blocks of 21 frames each
way: 35 ms a frame grown (blocks from 32 to 39) and 42 ms with the cards (32 to 48). The viewer rebuilds its
map every frame, so the totals are far above the game's; what they show is no added cost.

## The comic look

With the comic setting on (`comicOn()`), the trees are drawn twice:

1. **The ink copy.** Every vertex is set back 35 cm from the eye. A leaf on the rim of its bunch is
   pushed out from the bunch's middle by a line 1.6 to 4.2 px wide (of a 900-wide picture). A bunch is
   one branch and its twigs, about a metre of leaves. Wood is pushed out along its own radius.
   Leaves inside the inner 40% of a bunch aren't pushed, so the copy stays hidden behind them and the
   gaps between leaves don't fill with ink. Each bunch gets an outline against the sky and the
   bunches behind it, and so do the trunk and the boughs. The push is `aBunch` in tree-kit.js,
   worked out after a bunch's leaves are grown, against the 90th percentile of their distance from
   its middle.
2. **The lit tree**, with a faint line (0.4 of the ink) round each leaf and down its midrib, about a
   pixel wide. It fades out once a leaf is a few pixels across, so a far crown doesn't go dark.

The mirror (`noInk`) and the plain look draw the lit pass alone.

## What's left

- **Shadows of the moving crown.** The crown's shadow is a still disc in the street-furniture map. A
  dappled, moving shadow would need the tree layer drawn into that map.
- **Wet bark.** Rain takes the sun off a tree but doesn't darken or shine its wood.
- **A lit window or a street lamp** doesn't light the bark at night.
- **The old tree past 14 tiles** doesn't sway, but the park draw range mostly ends before that.
- **Species.** The four variants are four crowns (`SPECIES` in tree-kit.js): an oak, a lime, a
  flat-topped plane and a poplar. They share one branching recipe. The conifer and the willow have
  their own; a birch would need one too.
- **Two scatter cards are still buried** (see Outside the parks): the street person's fallback card, which would
  put low-detail people on the street, and the marquee's neon.
- **The wild's snags, thorn and reeds are still cards** at any distance (`glass/flora-draw.js`). The rest of what grows there is grown.
- **The clock wraps hourly.** The shader's time is the wall clock mod 3,600 s, so once an hour the
  swing jumps by a frame's worth.
