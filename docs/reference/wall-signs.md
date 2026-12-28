# Wall signs in ROOM

**Status: built (2026-11-23).** A room's `flags.room.decor.signs` are painted in the house font
library and laid on the wall as decals. The legend-face letters built as boxes are retired.

## Why it changed

The old signs were the cockpit legend face (`client/shared/legend-font.js`) built as thin boxes a few
millimetres off a plate. They looked blocky up close, and from across a room the letters' faces fought
the plate's for depth and shimmered as the camera moved. They also came in one look: words on a dark
plate.

Now each sign is a canvas painted by [room-signs.js](../../client/game/js/panels/room-signs.js) in a
face from [fonts.md](fonts.md), uploaded mipmapped with anisotropic filtering (gl/room-renderer.js
`setDecals`), and laid 3.6 cm off the wall (10 cm on ribbed `sheet` cladding, whose girts stand 9 cm
proud). One flat face per sign means nothing fights for depth, and the mips keep small lettering
steady at any distance. A lit sign is two decals: the panel, painted and lit by the room, and its
light, added over it, so a dark plate doesn't swallow its letters.

`room-stadium.js` adds them to the room's decals beside the stadium signs and `decor.marks`, so the
Room Lab and the one-world rooms both draw them. A sign an owner moved in arrange mode
arrives as a `walldecor` piece (plugins/roomstage/decor-pieces.js) and is painted the same way.

## A sign's row

Only `wall`, `along`, `y` and `text` are needed. Everything else has a default.

| Field | Meaning |
|---|---|
| `wall`, `along`, `y` | the wall, metres along it, the sign's middle up from the floor |
| `text`, `sub` | the words, and a smaller second line under them |
| `h` | a capital's height in metres (0.12) |
| `style` | how it's made: see below |
| `font`, `subFont` | a face by name (room-marks.js `MARK_FONTS`); each style has its own default |
| `hex` | the letters' colour, and a lit sign's light |
| `plateHex`, `rimHex` | the plate and its edge |
| `shape` | the plate's outline: `rect`, `round`, `pill`, `oval`, `chamfer`, `hex`, `shield`, `banner`, `arch` |
| `icon` | a device beside the words: `star`, `bolt`, `chevron`, `arrow-left`/`right`/`up`/`down`, `wing`, `crown`, `gear`, `claw`, `flame`, `wrench`, `cross`, `diamond`, `ring` |
| `emblem` | a maker's emblem from `client/shared/hover-car-emblems.js` (`brakk`, `vex`, `castellan`, `corvane`) instead of an icon |
| `frame` | `none`, `line`, `double`, or `tube` (a neon tube round it) |
| `track` | letter spacing in capitals (0.08 is wide) |
| `case` | `'none'` keeps the row's case; otherwise it's set in capitals |
| `lit` | false turns a lit style's light off; true lights a plate or badge's letters |

### Styles

| Style | What it is | Default face |
|---|---|---|
| `plate` | a painted metal plate, screwed on at the corners | Overpass |
| `enamel` | vitreous enamel with a raised rim and a sheen | Bowlby One SC |
| `lightbox` | a dark plate with letters lit from behind | Michroma |
| `paint` | lettering painted straight on the wall, a little worn | Staatliches |
| `cut` | brushed metal letters standing off the wall on pins | Michroma |
| `channel` | box letters with lit faces and dark returns | Righteous |
| `halo` | dark metal letters with their light thrown on the wall behind | Syncopate |
| `neon` | bent glass tube, pale when off | Tilt Neon |
| `badge` | a maker's badge: a chrome-rimmed shaped plate with its emblem | Black Ops One |

### A picture on the wall

A sign is lettering. A finished picture, such as a shop's own logo, is a `mural` row in `decor.marks`
(room-marks.js) instead:

```json
{ "kind": "mural", "wall": "back", "at": 0, "y": 2.22, "w": 2.46, "h": 2.1, "img": "logos/batter-days.webp" }
```

`img` is a file under `client/game/assets/`. The whole picture is fitted inside `w` by `h` and painted
straight on the wall with a little wear, with no board behind it, so give it a transparent ground. The
first one is in Batter Days' dining room.

### The old rows

A row with no `style` gets one from the old fields, so the 62 rooms that had signs keep their meaning:
`plate` and unlit is `plate`, `plate` and lit is `lightbox`, `plate: false` and lit is `neon`,
`plate: false` and unlit is `paint`. Their `hex`, `plateHex` and `h` still apply.

## The first room

Higher Purchase's showroom (`zone_dealer_marrow_showroom`) uses four styles: the name over the desk
as halo-lit Syncopate under a chevron, Brakk's badge with its octagon emblem, Vex in pink neon round
its ringed V inside a tube, and STAFF ONLY on a red plate.

## Rules

- Nothing in room-signs.js names a place. The words, colours and emblems are the room's content.
- A new face goes in `MARK_FONTS` (room-marks.js) by its family name, with its file in
  `client/shared/fonts/` and a row in [fonts.md](fonts.md).
- A new emblem set goes in the `EMBLEMS` table at the top of room-signs.js, from a shared data file
  that GLASS and the cars read too, so one drawing serves all of them.

## A holosign's panels

A `holosign` piece (gl/room-decor.js draws its emitter and wireframe globe) can carry `look.holo`: up to six
rows of `{ text, sub, font, subFont, hex }`. [room-holosign.js](../../client/game/js/panels/room-holosign.js)
paints each in the library's faces and hangs it in the air: the first as a title over the globe, the rest in an
arc at its waist, one dead ahead dropped under it. Each panel is a dark glass field with its lettering added as
light, painted on both faces and set `oneSided` (gl/room-renderer.js), so it reads the right way round from either side.
The words are content, on the furniture's file.

### Words in volume: `look.holo3d`

Any holosign can also carry `look.holo3d: { depth, slices, layers, glitch, spin }`, and its words hang as volumes of
light instead of flat cards: the panel's two faces `depth` metres apart, and between them `slices` faint copies
of the letters alone (not the frame or the raster), each laid twice, the front's way and mirrored, so the words
read from both sides and the far face is culled. `layers` is how many whole copies of the panel stand in that depth, the front one bright and each one behind it dimmer, so the words read stacked; a sign in volume has no dark plates, only light on the dark room. `glitch` (0 to 1) is how often a word jumps sideways for a frame,
and `spin` (radians a second) is how fast the ring turns. `holoVolume` in room-holosign.js clamps them. The
Uplifter in the Lattice is the first: `{ "depth": 0.05, "slices": 48, "layers": 4, "glitch": 0.42, "spin": 0.13 }`.

Tune a new sign in [tools/sandbox/holo-words-3d.html](../../tools/sandbox/holo-words-3d.html), whose sliders are
the same four numbers, then copy them onto the file. A city advert takes it the same way; it needs no code. The
slices all share one texture per word (a decal's `tex`, gl/room-renderer.js) and neighbouring slices draw as one call, so
48 slices cost two draws a word, not 96.

The city's holograms in GLASS take the same look: the facade screens and rooftop slabs (`drawHoloScreen`, `drawHoloAd` in windshield.js) lay their advert card in volume through `emitHoloVolume`, `HOLO_VOL` layers and slices back through the pane with the same sideways-only glitch. Fewer slices than the Uplifter's, since a street has a dozen in view. `RENDER_TUNE.holoVolume` 0 puts back the one flat card.
