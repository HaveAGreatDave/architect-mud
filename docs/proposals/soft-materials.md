# Soft materials in rooms: carpet, rugs, cloth and velvet

**Status:** built 2026-12-29 for every room walked in GLASS with the material detail on (`INTERIOR_LIGHT.soft`), so desktops. Fringes, shag, folds that hang and footprints are design.

## What was wrong

A fitted carpet read as poured concrete, a rug as a sticker on the floor, and a wing chair the books call velvet as painted board. There were three reasons:

- [The detail library](material-detail.md) had nothing for cloth, so carpet, weave and velvet drew as flat colour.
- The comic look throws away every highlight under 0.2, which is right for skin and paint. Cloth only ever has a faint one, so nothing about cloth changed as you walked round it.
- A rug was a flat rectangle with square sides, and a cushion was shaded as flat facets.

## What cloth does now

Every part is a term in the room shader (`gl/interiors.js`), scaled by one number in `uSoft`:

| Part | What you see | `INTERIOR_LIGHT` |
|---|---|---|
| Pile and weave | Tufts on a carpet, yarns on upholstery and bedding. Two layers of the detail array, `pile` and `weave`. A rug's knots are finer and fainter than a fitted carpet's tufts. | `nap` |
| Depth | Within 4 m the near tufts hide the ones behind. A nine-step march through the layer's height. | `pile`, metres |
| Lay | A carpet is lighter or darker by which way it was brushed and where you stand: hoover lanes on a fitted one, scuffed where people walk, soft patches on a rug. | `lay` |
| Fuzz | Cloth goes pale at its edges, where you look across the fibres standing up from it. | `fuzz` |
| Velvet | Dark face on, bright at the edges, on the pile's layer at a third of the size. | `fuzz` |

The rest is mesh:

- A rug has a thickness and a rolled rim (`K.rug` in `gl/room-kit.js`, `RUG_Y` in `gl/room-mesh.js`).
- A rounded block in cloth or leather has a normal at each corner, so a cushion shades as a curve.

`INTERIOR_LIGHT.soft` at 0 turns off everything in the table. The mesh changes and the velvet picture stay. Tune in the worker: `__glassWorker.call('__interiorTune', { nap: 1 })`.

## What it costs

Measured 2026-12-29 on an RTX 2070 Super, in a headless Chrome of its own.

- The frame: nothing that shows over the noise. The Platinum Box at 1080p took 12 to 15 ms of GPU without it and 13 to 16 with.
- The first compile of the room shader: about 18 to 20 s from 16 to 18, once, until the browser's cache is cleared. The loading screen waits on that program, so don't add to it lightly.

Judge the strengths at 1080p. In a small window the pile is under a pixel, and tuning it there makes a rug look like gravel at full size.

## Adding a cloth

1. Give it a row in `ROOM_TEXTURES` and `ROOM_DETAIL`, as any room material has.
2. Give it a kind in `ROOM_SOFT` (`gl/room-mesh.js`): 1 woven, 2 fitted carpet, 3 velvet, 4 a rug with a pile, 5 a flat rug.
3. Run `node scripts/gl/detail-smoke.mjs`.

A plain colour drawn with `MAT.CLOTH` and no picture gets the fuzz and nothing else.

Kinds 2, 4 and 5 are laid by the room's metres. A rug's picture is mapped once across it, so its UVs say nothing about its size.

## Velvet and leather chairs

A wing chair (`form: 'wingback'`) is velvet in the colour `look.dress` names: `emerald`, `rose`, `gold`, `navy`, `claret`. If `dress` is one of the leathers (`oxblood`, `green`, `tan`, `black`, `white`) it's leather, in `look.fabric` if the row has one. Read the description before you pick: six of the sixteen are leather.

## Traps

- `pileLay` and `detailAt` each have one call site. Direct3D inlines a function wherever it's called, and a big one called several times has crashed the GPU process.
- The march and the detail use derivatives taken at the top of `main`. Taken inside the branch they're undefined.
- The pile's albedo has to average neutral, or a carpet comes out darker than the colour its room asked for.
- The lay is brushed along the room's own axes, so a carpet on a slope or a stair would need its own.

## Not built

- A fringe on a Persian rug, and long shag, which want strands in the outline. That's shells or fins (Lengyel et al.).
- Cloth that hangs in folds: throws, tablecloths, a bedspread over the edge of the bed.
- Footprints that stay in a carpet for a while after somebody crosses it.
- Phones, which draw rooms without the detail.

## Sources

- Estevez and Kulla, "Production Friendly Microfacet Sheen BRDF" (Sony Pictures Imageworks, 2017): cloth's highlight comes from fibres standing along the normal, so it's at the edges and laid over the diffuse. The fuzz is a cheap cube of that, not their distribution.
- Lengyel, Praun, Finkelstein and Hoppe, "Real-Time Fur over Arbitrary Surfaces" (2001): a direction field for the way fur lies, and why shells look thin at a glancing angle, which is why a carpet here is marched.
