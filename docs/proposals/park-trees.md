# Park trees in the wind

**Status: built (2026-11-28).** Grown trees, the wind, the near and far levels, the comic line and the
gate are in; the phone keeps the old trees. Shadows of the moving leaves and snow on the crowns are
not done (see What's left).

A park's tree used to be parkGeom's `tree` in [windshield.js](../../client/game/js/panels/windshield.js):
a trunk, a few boughs and five to seven lumpy clumps, still. Near the eye it's now a grown broadleaf,
trunk to leaf, that the wind bends on the GPU.

## The pieces

| File | What it holds |
|---|---|
| [gl/tree-kit.js](../../client/game/js/panels/gl/tree-kit.js) | Grows a tree from a seed: four variants, each at two levels. Holds the wind's numbers and `bendPoint`, the shader's bend in JS. Pure, so the gate runs it in Node. |
| [gl/park-trees.js](../../client/game/js/panels/gl/park-trees.js) | The GL layer: one static mesh and one pivot texture for each variant and level, one instanced draw each, the wind in the vertex shader, the comic ink pass. |
| `parkSolidsGL` and `heroTreeRec` in windshield.js | Near the eye, a park tile's faces leave its trees out (parkGeom's `hero`) and each tree goes to the bay list as a record. |
| `treeWind` in windshield.js | The frame's wind for the trees, on `BAY_SINK.treeWind`. |
| [gl/context.js](../../client/game/js/panels/gl/context.js) | `uploadSolids` splits out records with `tree` set; `drawSolids` draws them after the birds. |
| [Tree Lab](../../tools/modelshop/README.md) (`/tree-lab.html` on the Modelshop) | The trees on a lawn in a wind you set. |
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
| near | 46,000 to 48,000 | about 6,400 | 200 to 240 | 30 to 60 ms |
| far | about 11,000 | about 1,500 | about 35 | 5 to 7 ms |

A tree stands about 5.5 m with a crown about 5.5 m across, the size of the old tree at scale 1, so
the dressings it stands in still fit. Its leaf colour is the old tree's (parkGeom's `LEAF`), passed on
the record, so a copper beech is still a copper beech.

The layer grows all four far meshes the first time a tree is needed and then one near mesh a frame.
A near tree whose mesh isn't ready yet is drawn at the far level.

## The wind

The approach is Pivot Painter's: every branch is a column of a float texture holding where it leaves
its parent (its pivot), which way it points, its length, its parent, its depth and its own phase. A
vertex records the branch it's on. The vertex shader bends it about that branch's pivot, then about
the parent's pivot, out to the trunk, so a twig rides its branch and the branch its bough. A leaf
first twists on its stalk about its midrib.

A baked animation (a VAT) was the first idea, and it's the wrong tool for this: a baked loop blows
one way at one strength. Wind changes direction and gusts, and the trees follow it:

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

## Near the eye

`parkSolidsGL` asks parkGeom for a tile's faces with `hero` set when the tile is within
`heroTreeFar` (6) tiles of the eye. Then `tree()` lists each tree on `out.trees` instead of drawing
it, and `heroTreeRec` turns each one into a record. A tree within `heroTreeNear` (3) tiles draws the
near level, and one further out the far level. Past 6 tiles the tile draws the old trees as before.
The layer draws at most `NEAR_MAX` (24) near trees, the nearest, and the rest at the far level.

Each record also carries `p`, a ten-sided disc at the crown, so the street-furniture shadow map
([gl/propshadow.js](../../client/game/js/panels/gl/propshadow.js)) still puts the crown's shadow on
the lawn. The tree layer ignores it.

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
- **Snow and wet** on the leaves: the billboards and the ground take `snowBB`; the trees don't yet.
- **The old tree past 6 tiles** doesn't sway, so a tree crossing `heroTreeFar` swaps its look. A
  third level (a few dozen leaf cards on the far level's boughs) would close that.
- **Species.** All four variants are the same broadleaf. A plane tree, a birch and a weeping willow
  (the pond's willow is still the old `spike` fronds) would each be a growth recipe in the kit.
- **The clock wraps hourly.** The shader's time is the wall clock mod 3,600 s, so once an hour the
  swing jumps by a frame's worth.
