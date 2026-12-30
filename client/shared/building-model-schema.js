// THE AUTHORED BUILDING-MODEL SCHEMA — one table, and the validator over it.
//
// ⚠ IT LIVES IN client/shared BECAUSE THREE PROCESSES READ IT, and only this directory is
// reachable from all three: the bake (node), shapes:smoke (node), and the Modelshop's editor
// (a browser, which compiles an edit to runtime shape live so the preview updates as you type).
// Same precedent as tagCatalog.js, which server/engine/tags.js imports for exactly this reason.
// A second copy of a validator is how a tool starts authoring things the build rejects.
//
// A GLASS building model has always been code: ~145 `case` arms inside drawTypeModel
// (client/game/js/panels/windshield.js). This is the data format that lets one be
// authored instead, as a file under content/building_models/.
//
// Read docs/reference/building-shapes.md first. Two of its rules are load-bearing here
// and both are enforced below rather than described:
//
//   · EVERY GEOMETRIC SCALAR IS AFFINE IN (fh, h) — `a·fh + b·h + c`. An author types
//     a plain number in tile units at a fixed basis and tags which one it scales with;
//     the triple is derived. A MIXED triple (both a and b non-zero) is deliberately not
//     authorable: no shipping arm needs one that a per-field tag cannot express, and
//     offering a two-slider basis produces geometry nobody can reason about. If one is
//     ever genuinely needed, that model is a code arm.
//
//   · `hw`/`fd` ARE PRE-CLAMP. draw3DBoxAt clamps a half-width to 0.44, an absolute
//     world constant, and a post-clamp number would only be valid at the one footprint
//     it was authored at. The renderer re-applies the clamp; the file never does.
//
// FIELD NAMES ARE THE PRIMITIVE'S OWN ARGUMENT NAMES (`hw`, `fd`, `rb`, `rt`, `n`,
// `cap`), so this table reads directly against draw3DBoxAt and drawFacetDrum and there
// is no translation table to get wrong.
//
// ⚠ THIS FILE AND THE RENDERER MUST AGREE, AND THEY CANNOT SHARE CODE. windshield.js
// must not import anything out of scripts/, so the adornment dispatch is written out by
// hand there. The guard is by VALUE, not by convention: windshield exports
// AUTHORED_ADORN_KINDS and scripts/shapes/smoke.mjs fails if it differs from
// ADORN_SCHEMA's keys. An adornment added here and forgotten there would otherwise be a
// field that silently never draws.

// ── The four mass kinds ─────────────────────────────────────────────────────
// Every mass primitive the renderer has: a box, a faceted drum, a barrel roof and a
// sawtooth monitor. Field names are the PRIMITIVE's own argument names throughout, so
// each block reads directly against draw3DBoxAt, drawFacetDrum, drawBarrelRoof and
// sawtoothRoof, and there is no translation table to get wrong.
export const SEG_SCHEMA = {
  box: {
    geom: { cx: 'fh', cy: 'fh', hw: 'fh', fd: 'fh', z0: 'h', z1: 'h' },
    required: ['hw', 'z0', 'z1'],
    plain: { pal: 'string', roof: 'boolean', yaw: 'number', seed: 'number', front: 'boolean', mapAligned: 'boolean' },
  },
  drum: {
    geom: { cx: 'fh', cy: 'fh', rb: 'fh', rt: 'fh', z0: 'h', z1: 'h' },
    required: ['rb', 'z0', 'z1'],
    // `skin` names the shading an arm gave the drum, which a palette can't say: 'chrome' (a ramp
    // from `lo` to `hi`, sharpened by `spec`), 'glass' (curtain glass in `tint`), 'flat' (one
    // `fill`) or 'facets' (`fills`, one colour per facet, lit side first as the facets run).
    // Absent, the drum shades off its palette. `capc` is a lid colour of its own, and `capSkin`
    // with `capLo`/`capHi`/`capSpec`/`capTint` a lid with a skin, read as `skin` and its fields are.
    plain: { pal: 'string', cap: 'boolean', n: 'int', front: 'boolean',
      skin: 'string', lo: 'rgb', hi: 'rgb', spec: 'number', tint: 'rgb', fill: 'string', fills: 'strings', capc: 'string',
      capSkin: 'string', capLo: 'rgb', capHi: 'rgb', capSpec: 'number', capTint: 'rgb' },
  },
  // A half-cylinder over a shed. `cx`/`cy` place the ANCHOR and `cxL` offsets the barrel
  // inside its own local frame, exactly as the primitive takes them.
  //
  // ⚠ `archH` defaults to the FOOTPRINT basis, not the height one. A barrel roof's rise is
  // proportional to its span — it is one of the nine models the capture doc names as deriving
  // a vertical from `fh`, and tagging it `h` would make a wide shed grow a taller arch when
  // somebody adds a storey.
  //
  // ⚠ `base` is a real authored field rather than a colour derived from `pal`. It is the one
  // colour the LOD renderer cannot work out from a palette key — the capture records it for
  // exactly that reason — so deriving it here would quietly repaint every ported roof.
  barrel: {
    geom: { cx: 'fh', cy: 'fh', cxL: 'fh', hl: 'fh', hw: 'fh', z0: 'h', archH: 'fh' },
    required: ['hl', 'hw', 'z0', 'archH'],
    plain: { pal: 'string', nf: 'int', base: 'rgb', front: 'boolean' },
  },
  // A north-light monitor roof: `teeth` sloped panels, each with a vertical glazed face.
  // Its three colours are authored because the primitive takes them as colours, not as a
  // palette — `roofc` and `glassc` are fills and `edge` is the stroke between them.
  sawtooth: {
    geom: { cx: 'fh', cy: 'fh', hx: 'fh', hy: 'fh', z0: 'h', rh: 'h' },
    required: ['hx', 'hy', 'z0', 'rh'],
    plain: { pal: 'string', teeth: 'int', roofc: 'string', glassc: 'string', edge: 'string', front: 'boolean' },
  },
};
// Two passengers every kind may carry, both read by drawAuthoredModel and both written by a port:
//   · `front`: drawn only while the entrance face is turned to the camera, as an arm draws a roller
//     door or a truck bay behind `frontVis`. Capture finds it by drawing both ways round (frontOnly).
//   · `seed` (box only): the box's texture seed as an OFFSET from the tile's. An arm passes
//     `seed + 5`; without it a port is jittered `seed + index`, which is a different wall.
//   · `mapAligned` (box only): the box keeps its yaw when the entrance turns, as an arm's box with
//     no yaw does, instead of turning with the building. A rectangle then keeps its long side on
//     the same map axis at every facing. A port sets it from shapeTurns.

// Kinds whose top is DERIVED rather than authored, and from what. A barrel's roof is its
// wall top plus the arch rise; a sawtooth's is its deck plus the tooth rise. Emitting the
// derived `z1` keeps every downstream consumer — bounds, framing, the LOD ranking, the cage
// — uniform across all four kinds instead of each one special-casing two of them.
const DERIVED_Z1 = { barrel: 'archH', sawtooth: 'rh' };

// ── Adornments ──────────────────────────────────────────────────────────────
// Each entry is one existing helper in windshield.js, with that helper's own argument
// names. They no-op under SHAPE_SINK already (every one opens with the house guard), so
// an authored model's CAPTURE is unaffected by anything in this list — which is what
// keeps collision, shadows, occlusion, LOD and the cold open identical whether a model
// wears neon or not.
// ── THE DETAIL VOCABULARY ───────────────────────────────────────────────────
//
// The small stuff a building is actually made of: pipe runs, vents, air-conditioning boxes,
// balconies, parapets, sign boards. It is what stands between a box with a texture on it and the
// reference bar, and there was no way to author any of it — the format had four mass kinds and
// nine adornments, and nothing in between.
//
// ⚠ DETAIL IS ADORNMENT, NEVER MASS, and that is a correctness rule rather than a category. Every
// mass primitive is recorded by SHAPE_SINK and becomes CFIT collision, the truck ground probe,
// the ground shadows, the occlusion hulls and the cold-open skyline — which keeps the NINE
// bulkiest segments and ranks them. Forty pipes in the mass list would re-rank every silhouette
// in the city and let a player fly into a downpipe. So a detail part paints flat quads through
// emitFlat, is invisible to the sink, and `shapes:smoke` compares a capture with detail against
// one without by value.
//
// It reuses the adornment machinery exactly — the same affine geometry tags, the same compile,
// the same generated form in the Modelshop — because a second coordinate system is a second set
// of traps, and this one has already been walked through twice.
//
// `px` is the per-kind screen-size floor in pixels: below it the part is not queued at all. That
// is what makes ten times the parts affordable at range, and it is per KIND rather than global
// because a parapet reads from twenty tiles and a vent reads from three.
// ── `face`: WHICH WALL A BOLTED-ON PART IS ON ──────────────────────────────────────────────────
//
// Two values, and only two. Absent (or anything else) means the part mounts on a y wall — the front
// or the back — and `'x'` means it mounts on a flank. WHICH front and WHICH flank is the sign of the
// part's own `cy`, exactly as it always was: positive is the +y/+x side, negative the −y/−x side. So
// four walls out of one key and one sign, rather than four names to get wrong.
//
// ⚠ IT WAS DECLARED HERE AND READ BY NOTHING until the flank kit was written. Every painter took its
// plane from the sign of `cy` alone, so only two of the four walls were reachable and `derivedKit`
// put its entire kit on one of them. `detailLayer` now rotates the local frame for `'x'` — see the
// ⚠ there — which is why `face` needs no support in any of the 23 painters, and why it is declared
// only on the kinds where it MEANS something. A parapet, a roof tank, an antenna cluster, a stack, a
// tank frame, a lamp post and a bollard are positioned in the volume or on a deck, not against a
// wall, and giving them the key would put it back in the state this paragraph is about.
export const DETAIL_SCHEMA = {
  // A vertical pipe run with brackets, down a face. The commonest thing on any industrial wall.
  pipe: { geom: { cx: 'fh', cy: 'fh', z0: 'h', z1: 'h', r: 'fh' }, required: ['z0', 'z1', 'r'],
    plain: { pal: 'string', face: 'string' }, px: 6 },
  // ⚠ `facadeGlow` IS NOT IN HERE, ON PURPOSE. `derivedKit` emits one per lit window grid and
  // `facadeLights` in windshield.js reads it straight off the derived list — it is a LIGHT, it draws
  // no geometry, and it is not something to author into a model file. It was declared here for one
  // afternoon and `authoredDetailSmoke` refused it correctly: that gate runs a part with the mesh
  // sink open and no sprite sink, so a light-only part records nothing and every required field it
  // declares "changes nothing when removed". A kind with no drawer is skipped by `detailLayer`,
  // which is the behaviour wanted.
  // A rooftop or wall-mounted mechanical box: condensers, plant, the thing on every flat roof.
  // ⚠ `drip` IS FOR WALL UNITS ONLY. It stains the wall below the box, so on a ROOF unit it hangs a
  // smear in mid-air under its own deck. The derived kit sets it only where it mounted one on a
  // wall, and an author placing roof plant must leave it off.
  acUnit: { geom: { cx: 'fh', cy: 'fh', z: 'h', w: 'fh', d: 'fh', hh: 'h' }, required: ['z', 'w'],
    plain: { pal: 'string', face: 'string', drip: 'number' }, px: 8 },
  // A louvred vent panel, flat against a face. `drip` is the dirt it puts on the wall underneath.
  vent: { geom: { cx: 'fh', cy: 'fh', z: 'h', w: 'fh', hh: 'h' }, required: ['z', 'w'],
    plain: { pal: 'string', face: 'string', drip: 'number' }, px: 6 },
  // A run of neon tube across a face, with optional vertical returns down each end (`drop`). A
  // dark mounting channel by day and a lit line after dark — see the ⚠ on neonRun in
  // windshield.js for why it is two things rather than one. `color` defaults to the model's own
  // `neon`, so a building that already names an accent needs nothing authored to wear it.
  // ⚠ NOT A SIGN, AND THAT IS THE POINT. It spells nothing, so it goes on the 107 buildings with
  // no name worth setting in type — which is most of a city and all of the boring half of it.
  neonRun: { geom: { cx: 'fh', cy: 'fh', z: 'h', half: 'fh', drop: 'h' }, required: ['z', 'half'],
    plain: { color: 'string', pal: 'string', face: 'string' }, px: 5 },
  // A rank of vertical pilasters standing proud of a face, from the plinth to the crown: the
  // pier-and-spandrel front, which is art deco's whole silhouette and, with `glow` set, the
  // cyberpunk skyline's. ONE part draws `n` of them at `step` pitch — a rhythm is meaningless at a
  // count of one, and every fin would otherwise be a claim on the kit's budget. `cap` gives each
  // one a stepped capital; `glow` runs a lit line up its face. See the ⚠ on pilaster in windshield.js.
  pilaster: { geom: { cx: 'fh', cy: 'fh', z0: 'h', z1: 'h', w: 'fh', out: 'fh', step: 'fh' },
    required: ['z0', 'z1', 'w'],
    plain: { pal: 'string', face: 'string', n: 'number', cap: 'boolean', glow: 'string', glowFrom: 'number' }, px: 7 },
  // A balcony slab with an optional railing, projecting from a face.
  balcony: { geom: { cx: 'fh', cy: 'fh', z: 'h', half: 'fh', out: 'fh', rail: 'h' }, required: ['z', 'half', 'out'],
    plain: { pal: 'string', face: 'string' }, px: 10 },
  // A coping band round the top of a mass: the difference between a roof and a bare lid.
  parapet: { geom: { cx: 'fh', cy: 'fh', z: 'h', half: 'fh', hh: 'h' }, required: ['z', 'half'],
    plain: { pal: 'string' }, px: 8 },
  // ── THE TWO PARTS A CYLINDER CAN WEAR ──────────────────────────────────────────────────────
  // ⚠ `parapet` IS SQUARE — one `half` for all four sides — so it cannot band a drum at all, and a
  // building made of cylinders could carry nothing from this list. `collar` is that job on a curve
  // and `drumfin` is `pilaster`'s. Both take a RADIUS rather than a half-width, which is the whole
  // difference: authoring a band at the half-width of the box it is not wraps a shaft in a slab.
  collar: { geom: { cx: 'fh', cy: 'fh', z: 'h', r: 'fh', hh: 'h' }, required: ['z', 'r'],
    plain: { pal: 'string', n: 'number' }, px: 8 },
  drumfin: { geom: { cx: 'fh', cy: 'fh', z0: 'h', z1: 'h', r: 'fh', out: 'fh', hw: 'fh' }, required: ['z0', 'z1', 'r'],
    plain: { pal: 'string', n: 'number' }, px: 10 },
  // A flat sign board on a face. Not neonBlade: that is a lit blade standing proud on its own
  // mast, this is a painted panel bolted to a wall, and most signage in a city is the second one.
  // A zigzag steel fire escape down a face: landings, rails and the flights between them. The
  // most characterful thing on this list — a blank wall and a wall with one of these read as
  // two different neighbourhoods, and it is all flat quads.
  fireEscape: { geom: { cx: 'fh', cy: 'fh', z0: 'h', z1: 'h', half: 'fh', out: 'fh' }, required: ['z0', 'z1', 'half', 'out'],
    plain: { pal: 'string', face: 'string', flights: 'number' }, px: 10 },
  // A water tank up on legs. Aimed at the one view this game spends most of its time in: from
  // the air a flat roof is the biggest surface on the building and usually the emptiest.
  roofTank: { geom: { cx: 'fh', cy: 'fh', z: 'h', r: 'fh', hh: 'h' }, required: ['z', 'r', 'hh'],
    plain: { pal: 'string' }, px: 9 },
  // The stair head: the box that brings the stairs up through a flat deck, with a door in it and a
  // lid dressed over the edge. Every flat roof in the world has one and this vocabulary had no word
  // for it — a tank and a condenser say a roof is a shelf, and this is what says somebody comes up
  // here. It is also the part that breaks the roofline, which from the air is most of what a
  // building's silhouette is.
  roofBulkhead: { geom: { cx: 'fh', cy: 'fh', z: 'h', w: 'fh', d: 'fh', hh: 'h' }, required: ['z', 'w', 'hh'],
    plain: { pal: 'string' }, px: 9 },
  // A sagging cable strung across a face. The one silhouette that says this city more than any
  // other: a curve, in a place made entirely of straight lines.
  cableRun: { geom: { cx: 'fh', cy: 'fh', z: 'h', half: 'fh', sag: 'h', r: 'fh' }, required: ['z', 'half', 'sag', 'r'],
    plain: { pal: 'string', face: 'string' }, px: 7 },
  // A roller shutter: the ground floor of a street that is closed, which is most of them.
  // ⚠ `bay` TURNS A SHUT SHOP INTO A LOADING BAY: it adds the roller housing, the two guide
  // channels and the heavy bottom rail -- the fittings that say a vehicle drives through this one.
  // Off by default, so every shutter authored before it is untouched.
  shutter: { geom: { cx: 'fh', cy: 'fh', z: 'h', half: 'fh', hh: 'h' }, required: ['z', 'half', 'hh'],
    plain: { pal: 'string', face: 'string', bay: 'boolean' }, px: 9 },
  // A spray of aerials on a roof. Read from the air, which is where this game looks from.
  antennaCluster: { geom: { cx: 'fh', cy: 'fh', z: 'h', r: 'fh', hh: 'h' }, required: ['z', 'r', 'hh'],
    plain: { pal: 'string', n: 'number' }, px: 7 },
  // A pipe run ACROSS a face rather than down it. Same two crossed strips as `pipe`, turned:
  // a service riser is vertical and everything it feeds is horizontal.
  conduit: { geom: { cx: 'fh', cy: 'fh', z: 'h', half: 'fh', r: 'fh' }, required: ['z', 'half', 'r'],
    plain: { pal: 'string', face: 'string' }, px: 5 },
  // `color` is the BOARD and `ink` is the lettering. They were one field until the rooftop VOLTAGE
  // board shipped as a blank cyan rectangle — see the ⚠ on signBoard in windshield.js. `ink` is
  // optional and defaults to whichever of dark/bone can be read against the board.
  // ⚠ `px` 7, lower than a vent's 6-to-9 neighbours, and deliberately: this is high-contrast
  // lettering and stays legible at a size at which a louvre panel is mush. At 9 a name board only
  // cleared its own floor inside about 1.3 tiles, which is close enough to touch the wall.
  // ⚠ `font` AND `picto` ARE THE SAME TWO KEYS ON ALL THREE SIGN KINDS, deliberately. They are
  // properties of LETTERING rather than of a particular fitting, and a board that could take a
  // script hand while a gantry could not is a rule nobody would remember. `font` is one of
  // SIGN_FONT's keys (mono, script, block, slab, deco, condensed, stencil, techno, western, hanzi, estate, couture, tube, neonscript, showcard, marker, stencil2, techno2)
  // — `hanzi` being a CJK face, for a short trade word rather than a name; `picto` is one of
  // SIGN_PICTO's (martini, mug, fork, bed, bolt, pill, fuel, arrow, pan, hook, eye, money, balls, stamp) and defaults to none. Both
  // live in windshield.js, and an unknown value FALLS BACK rather than throwing — a typo in a
  // model file must never be able to stop a building drawing.
  // ⚠ `font` NO LONGER DEFAULTS TO MONO — it defaults to the building's own hand, which `signFontOf`
  // derives from its trade or, failing that, from what it is faced in. Stating it here overrides
  // that for this one part, which is what an author wants when a shop letters itself against type.
  // `deco` is the inscriptional face (gilt on stone, a chiselled lintel) and `condensed` the tall
  // narrow gothic of a post-war frontage.
  //
  // ⚠ AND `font` IS NOT `face`. signBoard already has a `face`, and it means which WALL the board is
  // bolted to. Two keys one letter apart on the same part, meaning the side of a building and the
  // shape of its letters, is the reason this paragraph names both.
  // ⚠ `label` TAKES TWO SENTINELS. `$name` is the TILE's own building name, which is why a board
  // carrying it is per-tile and in no per-model mesh; `$trade` is what the building SELLS, out of
  // `SIGN_HANZI` / `SIGN_WORD` in windshield.js, and the HAND picks the language — a `hanzi` font
  // gets the Chinese word and anything else the English one.
  // ⚠ REACH FOR `$trade` WHENEVER A BUILDING ALREADY HAS ITS NAME UP. The rule is `SIGN_WORD`'s
  // own: what makes a busy frontage read is not how many signs it carries but that they say
  // DIFFERENT THINGS, and two fittings on one building repeating one word is worse than one.
  // ⚠ `bare` DELETES THE BOARD AND LEAVES THE LETTERING -- the name painted straight onto the
  // wall, which is how a works, a depot and a cold store identify themselves. `color` is then
  // unread (there is no board to fill) and the ink is picked against the WALL instead of against
  // it. A bare name is also clamped to the wall it is on, which a board never had to be: a board
  // is small and centred, and painted lettering spans a frontage.
  signBoard: { geom: { cx: 'fh', cy: 'fh', z: 'h', half: 'fh', hh: 'h' }, required: ['z', 'half', 'hh'],
    // `badge` drops the flat board quad and paints a ROUNDED plate into the sign's own texture
    // instead — the only way this renderer can show a curve, since every surface it has is a quad.
    // A mark on a badge is a logo; a name on a board is a name.
    plain: { color: 'string', ink: 'string', nightInk: 'string', label: 'string', face: 'string', font: 'string', picto: 'string', bare: 'boolean', badge: 'boolean' }, px: 7 },

  // A picture bent in neon and mounted on the wall, by name from NEON_ART in windshield.js. `z` is
  // its centre, `half` and `hh` its half-extents; the artwork keeps its own aspect inside them.
  neonArt: { geom: { cx: 'fh', cy: 'fh', z: 'h', half: 'fh', hh: 'h' }, required: ['z', 'half', 'hh'],
    plain: { art: 'string', face: 'string' }, px: 8 },

  // A window papered from the inside with tattoo flash (client/shared/flash-sheets.js): a
  // windowBay's frame round a picture that is backlit after dark. `panes` are the glazing bars
  // stacked up it, `seed` which cards, `damp` how far up the foot has gone brown, `dots` the share
  // of cards with a red dot in the corner.
  flashWindow: { geom: { cx: 'fh', cy: 'fh', z: 'h', half: 'fh', hh: 'h', depth: 'fh' }, required: ['z', 'half', 'hh'],
    plain: { pal: 'string', face: 'string', panes: 'number', seed: 'number', damp: 'number', dots: 'number' }, px: 8 },

  // ── THE STREET ITSELF ───────────────────────────────────────────────────────
  // Building parts rather than ground scatter, so they know the footprint, the entrance and the
  // palette — see the note above `streetLamp` in windshield.js.
  streetLamp: { geom: { cx: 'fh', cy: 'fh', z0: 'h', z1: 'h', out: 'fh', r: 'fh' }, required: ['z1'],
    plain: { pal: 'string', rgb: 'string', s: 'number', flip: 'boolean' }, px: 7 },
  vendingMachine: { geom: { cx: 'fh', cy: 'fh', z: 'h', w: 'fh', d: 'fh', hh: 'h' }, required: ['z'],
    plain: { pal: 'string', glow: 'string', rgb: 'string', s: 'number' }, px: 7 },
  bollard: { geom: { cx: 'fh', cy: 'fh', z: 'h', r: 'fh', hh: 'h', step: 'fh' }, required: ['z'],
    plain: { pal: 'string', band: 'string', count: 'number' }, px: 6 },
  // Bins and stacked crates shoved against a wall — the thing every service door and every alley
  // mouth actually has, and the cheapest way to put something at knee height on a pavement that
  // otherwise meets the building at a clean line. `n` is how many, `w` the half-width of one.
  binStack: { geom: { cx: 'fh', cy: 'fh', z: 'h', w: 'fh', d: 'fh', hh: 'h' }, required: ['z', 'w'],
    plain: { pal: 'string', lid: 'string', n: 'number' }, px: 7 },
  // Spray paint on a wall, as a throw-up: a word in bubble letters with a cloud behind it. `word`
  // is what it says, and leaving it out picks one off the house list rather than drawing nothing —
  // a wall with a blank piece on it is worse than a bare wall. `color` is the letters and every
  // other colour is derived from it (see tagPalette); `n` is how many scrawled satellite tags share
  // the patch, 0 to 4. `v` is the variant the caller rolls per building, and it picks both the word
  // and the colour scheme — leave it out and every tag in the city is the same tag, which reads as
  // signage rather than as graffiti. `face` names the throw-up letterform (bubble, round, block or
  // sharp; TAG_FACES in tag-strokes.js) and makes the piece a throw-up; leave it out and `v` rolls.
  tag: { geom: { cx: 'fh', cy: 'fh', z: 'h', w: 'fh', hh: 'h' }, required: ['z', 'w'],
    plain: { color: 'string', word: 'string', n: 'number', v: 'number', face: 'string' }, px: 5 },

  // Dirt on a wall with nothing making it — a run of water and soot down a face, tapering and
  // fading as it goes. The SAME stain `vent` and `acUnit` put under themselves (`dripStain`),
  // with the fitting deleted.
  //
  // ⚠ IT EXISTS BECAUSE THE STAIN WAS OPT-IN PER FITTING AND SOME BUILDINGS HAVE NO FITTINGS.
  // `drip` is a field on a grille because a roof unit with a stain hangs a smear in mid-air below
  // its own deck, and that rule is right. It also means the one thing in Coldwater that is nothing
  // BUT weather — a ruin, with no vent, no louvre, no condenser and no roof to stand one on — was
  // the cleanest brick in the city. `z` is where the run starts and `w` is the half-width of the
  // face it runs down; `drip` scales its length exactly as it does on a grille.
  //
  // ⚠ AND IT IS DELIBERATELY NOT IN `PAINT_WALL`. A stain does not occupy a wall the way a window
  // or a canopy does — paint goes OVER grime, which is what every photograph of a tagged wall
  // shows — so it must not subtract from the bare runs the graffiti search reads, or a ruin would
  // gain a stain and lose the piece that is the other half of what makes it read as derelict.
  grime: { geom: { cx: 'fh', cy: 'fh', z: 'h', w: 'fh' }, required: ['z', 'w'],
    plain: { drip: 'number', face: 'string' }, px: 4 },

  // ── THE STRUCTURAL FOUR ─────────────────────────────────────────────────────
  // Everything above is bolted TO a wall. These four give a wall a front and a back, and they are
  // what stands between a box wearing greebles and the reference diorama. See the block comment on
  // them in windshield.js for why each one is not the neighbouring part it looks like.

  // A window with a surround, glazing, a shadowed head and a sill. ⚠ `depth` is how far the frame
  // STANDS PROUD of the wall, not how far the glass is set back — a recess is not drawable here at
  // any price, because neither renderer can cut a hole in a wall. See windowBay in windshield.js.
  // ⚠ `px` 9 rather than the 7 it started at: this is the most-instanced part in the derived kit,
  // so its screen-size floor is the single biggest lever on what a dense frame costs. At 7 a window
  // was still being queued at 2.6 tiles, where it is a few pixels of frame and reads as noise.
  windowBay: { geom: { cx: 'fh', cy: 'fh', z: 'h', half: 'fh', hh: 'h', depth: 'fh' }, required: ['z', 'half', 'hh'],
    // `door` (1 or 2 leaves) draws the bay as a doorway and claims the kit's ground floor; see the
    // windowBay drawer. `z - hh` is then the threshold, so it sits on the pavement or the plinth.
    // Leave `bars` out and the drawer divides the glass by the bay's shape; `bars: 0` is one sheet.
    // `leaves: 0` drops a door's baked leaves, for a door drawn moving instead (glass/street-doors.js barredLeaf).
    // `room` says what's behind the glass, 'home', 'shop', 'hall', 'eatery' or 'empty' (gl/core/glsl/pane.js); left out, the bay's own shape does.
    // `rails` puts that many glazing bars across the glass under the transom: 1 is a sash's meeting
    // rail, 2 or 3 a steel casement's.
    plain: { pal: 'string', glow: 'string', glass: 'string', bars: 'number', transom: 'number', face: 'string', door: 'number', rails: 'number', leaves: 'number', room: 'string' }, px: 9 },
  // A slab cantilevered over the storey below, with an authored soffit. Not `balcony`: that is a
  // tray with a rail whose underside comes off the wall palette.
  canopy: { geom: { cx: 'fh', cy: 'fh', z: 'h', half: 'fh', out: 'fh', hh: 'h' }, required: ['z', 'half', 'out'],
    plain: { pal: 'string', soffit: 'string', strip: 'string', face: 'string' }, px: 9 },
  // A billboard standing on a roof, on its own legs. `rise` is the leg height; the board sits on
  // top of it, so a gantry cannot be drawn anywhere its structure is not.
  signGantry: { geom: { cx: 'fh', cy: 'fh', z: 'h', half: 'fh', hh: 'h', rise: 'h' }, required: ['z', 'half', 'hh'],
    plain: { pal: 'string', color: 'string', ink: 'string', label: 'string', trim: 'string', neon: 'boolean', font: 'string', picto: 'string' }, px: 9 },
  // A sign panel hung proud of a wall, with a visible edge return. Not `neonBlade`, whose
  // half-width is in SCREEN pixels and which therefore never foreshortens — this is world geometry.
  // ⚠ `face` WORKS HERE AND NEEDED NO PAINTER CHANGE. The flank rotation turns the local frame
  // rather than the painters, so declaring the key is the whole of it — and a gable end is where a
  // real city puts its largest advertisement, which is the one surface a wall texture cannot make
  // interesting. 'x' is a flank; absent is front/back, and which of those is still the sign of `cy`.
  // ⚠ `horiz` IS THE OTHER HALF OF `face`, AND IT IS ABOUT THE LETTERING RATHER THAN THE PANEL. The
  // two panels this kind draws are not the same object: a corner blade is a tall slab read
  // top-to-bottom, and a gable-end ad is a wide letterbox. The bake was vertical for both, so a
  // name on a letterbox was fitted to its short axis and came out a narrow strip stranded in the
  // middle of a billboard. Set it on a panel that is wider than it is tall; leave it off a blade.
  bladePanel: { geom: { cx: 'fh', cy: 'fh', z0: 'h', z1: 'h', half: 'fh', out: 'fh' }, required: ['z0', 'z1', 'half'],
    plain: { pal: 'string', color: 'string', ink: 'string', label: 'string', face: 'string', font: 'string', picto: 'string', horiz: 'boolean' }, px: 8 },

  // ── THE INDUSTRIAL FOUR ─────────────────────────────────────────────────────
  // The machinery bolted to the outside of a working building. `pipe` and `vent` are the
  // domestic-scale versions of two of these; the other two had nothing at all.

  // Big external ducting: a ribbed trunk up a face, an elbow, and an arm running along the wall.
  // `run` is signed, so the arm can turn either way; omit it for a plain riser.
  ductRun: { geom: { cx: 'fh', cy: 'fh', z0: 'h', z1: 'h', r: 'fh', run: 'fh' }, required: ['z0', 'z1', 'r'],
    plain: { pal: 'string', face: 'string' }, px: 7 },
  // An extract stack with a cowl. The cowl is what makes the silhouette read as extract not mast.
  stack: { geom: { cx: 'fh', cy: 'fh', z: 'h', r: 'fh', hh: 'h' }, required: ['z', 'r', 'hh'],
    plain: { pal: 'string' }, px: 7 },
  // A bank of louvres — `vent` at plant-room scale. `n` is the slat count, which is what says
  // whether this is an industrial intake or an air-handling wall.
  louvreBank: { geom: { cx: 'fh', cy: 'fh', z: 'h', half: 'fh', hh: 'h' }, required: ['z', 'half', 'hh'],
    plain: { pal: 'string', n: 'number', drip: 'number' }, px: 8 },
  // A tank on an open braced frame. `roofTank` is a drum on four stubs; this stands a storey above
  // the roof and is visible from streets away. `rise` is the frame, `hh` the shell.
  tankFrame: { geom: { cx: 'fh', cy: 'fh', z: 'h', r: 'fh', hh: 'h', rise: 'h' }, required: ['z', 'r', 'hh', 'rise'],
    plain: { pal: 'string' }, px: 9 },
};

export const ADORN_SCHEMA = {
  mast: { geom: { cx: 'fh', cy: 'fh', z0: 'h', z1: 'h' }, required: ['z0', 'z1'], plain: {} },
  dish: { geom: { cx: 'fh', cy: 'fh', z: 'h' }, required: ['z'], plain: { s: 'number' } },
  blinkLight: { geom: { cx: 'fh', cy: 'fh', z: 'h' }, required: ['z'], plain: { rgb: 'string', r: 'number' } },
  // `day` is the share of the glow that shows in full daylight, 0 to 1. Omitted it's 1, which is how
  // every authored glow drew before the field existed. A lamp is 0; a door light "on at any hour"
  // is about a third, the way the hand-written arms dim theirs.
  glowPool: { geom: { cx: 'fh', cy: 'fh', z: 'h' }, required: ['z'], plain: { rgb: 'string', s: 'number', day: 'number' } },
  helideck: { geom: { cx: 'fh', cy: 'fh', z: 'h', r: 'fh' }, required: ['z', 'r'], plain: { glow: 'string', paint: 'string', yaw: 'number' } },
  // A rooftop pad that is also a lift (windshield.js liftPad): the helideck, with its lights set outside the opening. The roof
  // opening is glass/pad-lifts.js's, at the size the server sends; `half` and `depth` are still accepted and nothing reads them.
  liftPad: { geom: { cx: 'fh', cy: 'fh', z: 'h', r: 'fh', half: 'fh', depth: 'h' }, required: ['z', 'r'], plain: { glow: 'string', paint: 'string', yaw: 'number' } },
  latticeTower: { geom: { cx: 'fh', cy: 'fh', z0: 'h', z1: 'h', r0: 'fh', r1: 'fh' }, required: ['z0', 'z1', 'r0', 'r1'],
    // `rgb` is "r,g,b" and re-tints the whole lattice. Omitted, it is the broadcast mast's own pale
    // steel and lavender — right for a transmitter, wrong for a yard derrick or a crane.
    plain: { rgb: 'string' } },
  // A light-runner spiralling up a corner of a twisting shaft. `r0`/`r1` are the corner's distance
  // from the axis at each end — for a square plate of half-width w that is w·√2, not w — `turns` is
  // the rotation in RADIANS over the span and must match the segments' own total yaw, `at` is the
  // corner it starts on (π/4 for the +x+y corner) and `n` how many points the polyline is cut into.
  //
  // ⚠ IT IS THE ONE ADORNMENT WHOSE SHAPE IS NOT DIRECTLY AUTHORED, and that is forced rather than
  // chosen: every geometric scalar here is affine in (fh, h) and a helix is not, so the renderer
  // builds the polyline from these six numbers. The alternative inside the existing vocabulary is
  // one `neonBlade` per plate, which is forty adornments for one line of light and still reads as a
  // dashed stack rather than a spiral. Without it a twisted tower has no way to say what makes it
  // legible after dark — the `luxtower` and `asc_spire` arms both drew one and neither authored
  // model that replaced them could, which is why Halcyon went dark when it was ported.
  helixRunner: { geom: { cx: 'fh', cy: 'fh', z0: 'h', z1: 'h', r0: 'fh', r1: 'fh' },
    required: ['z0', 'z1', 'r0', 'r1'],
    // 'rgb2' is the SECOND colour of a travelling pulse — a wave of it running along the tube and
    // back, over 'period' ms, 'waves' of them on the run at once, 'depth' how far the blend goes
    // (1 reaches the second colour outright, 0 is no pulse at all). Night only, and a moving part:
    // RENDER_TUNE.motion 0 parks the wave rather than deleting the runner.
    plain: { rgb: 'string', turns: 'number', at: 'number', n: 'int', rgb2: 'string', period: 'number', waves: 'number', depth: 'number' } },
  neonBlade: { geom: { cx: 'fh', cy: 'fh', z0: 'h', z1: 'h' }, required: ['z0', 'z1'], plain: { color: 'string', label: 'string' } },
  marqueeBand: { geom: { cx: 'fh', cy: 'fh', half: 'fh', z: 'h' }, required: ['half', 'z'], plain: { color: 'string', label: 'string' } },
  awning: { geom: { cx: 'fh', cy: 'fh', half: 'fh', lip: 'fh', z0: 'h', z1: 'h' }, required: ['half', 'z0', 'z1'], plain: { pal: 'string', depth: 'number' } },
  roofCross: { geom: { cx: 'fh', cy: 'fh', z: 'h', span: 'fh', rise: 'h' }, required: ['z', 'span'], plain: { rgb: 'string', lit: 'number', frame: 'rgb' } },
  // A SEARCHLIGHT SWEEPING THE SKY. 'z' is the deck the lamp stands on, 'len' how far the shaft
  // carries, 'r' its half-width at the lamp and 'spread' the multiple of that at the far end.
  // 'at' is the centre bearing in the MODEL's own frame (0 is the entrance side, radians clockwise
  // from it), 'sweep' the half-angle it swings through, 'tilt' its elevation off the horizontal and
  // 'period' one full there-and-back in ms. 's' is the lamp glow at the foot.
  // 'a' is the shaft's alpha at the lamp and 'fall' how fast it gives up along its own length.
  // ⚠ 'r' AND 'spread' ARE WIDTHS IN TILES, NOT SCREEN SIZES. This draws through 'lightBeam',
  // whose whole argument is that how wide a beam is at a point along it is a fact about the beam
  // and not about the lens — see its header, and the lighthouse's numbers for the scale.
  // ⚠ IT IS NIGHT-ONLY AND IT IS A MOVING PART — see skyBeam in windshield.js for both. The first
  // means an authored beam draws nothing at noon and that is not a fault; the second means
  // RENDER_TUNE.motion 0 pins it at 'at', which is a beam standing still rather than a beam gone.
  skyBeam: { geom: { cx: 'fh', cy: 'fh', z: 'h', len: 'h', r: 'fh' }, required: ['z', 'len'],
    plain: { rgb: 'string', sweep: 'number', tilt: 'number', at: 'number', period: 'number', spread: 'number', s: 'number', a: 'number', fall: 'number' } },
  // A REVOLVING RESTAURANT'S TURN. 'z' is the middle of the glazed band, 'hz' its half-height and
  // 'r' the radius the mullions stand on — set that a hair outside the drum's own radius, because
  // a frame in the plane of the glass is a depth-buffer tie and loses about half the time.
  // 'n' is how many mullions, 'period' one full revolution in ms, 'rgb' the lit interior colour
  // and 'frame' the collar rings' steel. 's' is the warm glow at the band, at night only.
  //
  // ⚠ IT DRAWS NO GLAZING, and that is the point of it rather than a gap. The pod itself is
  // authored as ordinary `drum` segments: a drum is MASS, captured once at a frozen clock, so one
  // that read the wall clock would be animated by GLASS 1, frozen by GLASS 2 and collided with as
  // a third shape again. This is the moving half, and it is strokes, which are collected fresh.
  // ⚠ IT IS A MOVING PART — RENDER_TUNE.motion 0 pins the rank at its home bearing, which is a
  // restaurant standing still rather than a pod with its window frames deleted.
  revolveRing: { geom: { cx: 'fh', cy: 'fh', z: 'h', r: 'fh', hz: 'h' }, required: ['z', 'r', 'hz'],
    plain: { rgb: 'string', frame: 'string', n: 'int', period: 'number', s: 'number' } },
};

// The authoring basis. These are the values captureRawPass itself uses, so a number an
// author types is the number the capture solves at.
export const DEFAULT_BASIS = { fh: 0.4, h: 1 };

// A scale tag turns an authored number into the affine triple everything downstream
// reads. `abs` is the escape hatch for a genuine world constant (the Layover's cone apex
// passes a literal 0.001); the bake warns on it, matching SHAPE_CONST_WARN, because a
// constant is also what a modelling slip looks like.
export function toTriple(value, tag, basis) {
  const v = Number(value);
  if (tag === 'abs') return [0, 0, v];
  if (tag === 'h') return [0, v / basis.h, 0];
  return [v / basis.fh, 0, 0];
}

// ── THE COMPILE — authored doc → the record the renderer draws ──────────────
//
// Three callers, one function, and that is the point. `models:bake` runs it to write
// client/shared/building-models.js; shapes:smoke runs it to detect a stale bake; and the
// Modelshop's editor runs it in the browser on every keystroke, so the preview you are
// looking at is the building the bake would produce rather than an approximation of it.
// A second compile in the tool is how an editor starts drawing something the build won't.
export const CONST_WARN = 1e-3;   // matches SHAPE_CONST_WARN — see docs/reference/building-shapes.md
const round = (n) => Number(n.toFixed(6));

// Geometric fields are emitted under the PRIMITIVE's own name, so `hw` becomes `hwRaw` and
// `fd` becomes `fdRaw` — those are the names a SHAPE_SINK capture uses, and matching them
// is exactly what lets one renderer draw a captured arm and an authored model alike.
export function compilePart(part, schema, basis, warnings = [], where = '') {
  const def = schema[part.kind];
  if (!def) return null;
  const out = { kind: part.kind };
  const scale = part.scale || {};
  for (const [f, defTag] of Object.entries(def.geom)) {
    if (part[f] == null) continue;
    const tag = scale[f] ?? defTag;
    const t = toTriple(part[f], tag, basis).map(round);
    if (tag === 'abs' && Math.abs(t[2]) > CONST_WARN) {
      warnings.push(`${where}: '${f}' is an absolute constant (${t[2]}) — it will NOT scale with the tile, `
        + 'which is right for a real world constant and is also what a modelling slip looks like');
    }
    // ⚠ KNOWN BUG, LEFT AS IT IS FOR NOW: this renames a BARREL's `hw` too, and every renderer reads
    // a barrel's `V(s.hw)`, so authored barrel roofs draw at zero half-width (four models). Fixing it
    // turns those roofs on and buries three kit parts under them; see tools/modelshop/README.md.
    out[f === 'hw' ? 'hwRaw' : f === 'fd' ? 'fdRaw' : f] = t;
  }
  for (const f of Object.keys(def.plain)) if (part[f] != null) out[f] = part[f];
  const rise = DERIVED_Z1[part.kind];
  if (rise && out.z0 && out[rise]) out.z1 = out.z0.map((v, i) => round(v + out[rise][i]));
  return out;
}

// The key space is shapeModelRegistry's, so the bake emits keys the renderer's own registry
// merge can loop over without a second idea of how a building resolves to a model.
export const bindKey = (b) => (b.by === 'name'
  ? 'named:' + String(b.key).toLowerCase().replace(/[^a-z0-9]+/g, '')
  : 'type:' + b.key);

export function compileModel(doc, file = '<model>') {
  const warnings = [];
  const basis = { ...DEFAULT_BASIS, ...(doc.basis || {}) };
  const rec = {
    type: 'authored',
    pal: doc.pal || null,
    segs: (doc.segs || []).map((s, i) => compilePart(s, SEG_SCHEMA, basis, warnings, `${file} segs[${i}]`)).filter(Boolean),
    adorn: (doc.adorn || []).map((a, i) => compilePart(a, ADORN_SCHEMA, basis, warnings, `${file} adorn[${i}]`)).filter(Boolean),
    // The third list. `repeat` is expanded HERE rather than at draw time, so the renderer sees a
    // plain list and the count is checked once by the build instead of every frame — and a model
    // with a thousand balconies is a validation error rather than a slow city.
    detail: expandDetail(doc.detail || [], basis, warnings, file),
  };
  if (doc.neon) rec.neon = doc.neon;
  // Both reach the runtime record because both are read there: `portedFrom` decides whether
  // this model overrides an arm or defers to it, and modeldiff reads the pair back off the
  // live registry rather than re-reading these files.
  if (doc.portedFrom) { rec.portedFrom = doc.portedFrom; rec.pixdiff = doc.pixdiff ?? 0; }
  // `replaces` is the same override with a WEAKER claim, and the difference is the whole point:
  // `portedFrom` says 'this draws the same building as the arm' and is re-measured on every push,
  // while `replaces` says 'this is deliberately a different building, drawn instead of the arm'.
  // A fork made in the Modelshop is the second thing — capture drops adornments, texture seeds
  // and three of the four entrance facings, so a fork that claimed to be identical would be
  // claiming something false, and the port gate would rightly fail it.
  if (doc.replaces) rec.replaces = doc.replaces;
  const bindings = (doc.bind || []).map((b) => bindKey(b));
  // `armTrim` keeps the replaced arm drawing everything that isn't mass (see drawArmTrim in
  // windshield.js). The record carries the KEY the arm was found under, because that is what the
  // renderer looks the arm's own record up by; the first bind is the building it was forked from.
  if (doc.armTrim && bindings.length) rec.armTrim = bindings[0];
  // What the building sells, for the signage tables — see the ⚠ in validateModel. It carries no
  // override claim at all, which is the whole reason it exists beside the two above.
  if (doc.trade) rec.trade = doc.trade;
  if (doc.signWorks) rec.signWorks = true;
  // Read by `keepsReach()` in windshield.js, which is the ONE predicate `segFit`, both `MODEL_TILE`
  // sites and scripts/shapes/tilefit.mjs all ask — see the note beside it in validateModel.
  if (doc.keepsReach) rec.keepsReach = true;
  // Read by derivedTrim and derivedKit: the derived kit stays off this building.
  if (doc.noKit) rec.noKit = true;
  return { rec, warnings, bindings };
}

// ⚠ `repeat` IS AN OPERATOR, NOT A CONVENIENCE. Balconies every floor, a colonnade, a row of
// vents: one entry rather than twelve near-identical ones, which is the difference between a file
// an author can read and a file they can only generate. It also hands the renderer a natural
// batching unit — the members share a fill and cannot overlap each other.
const REPEAT_MAX = 64;
function expandDetail(list, basis, warnings, file) {
  const out = [];
  list.forEach((d, i) => {
    if (d && d.kind === 'repeat') {
      const n = Math.max(0, Math.min(REPEAT_MAX, d.count | 0));
      const step = d.step || {};
      for (let k = 0; k < n; k++) {
        const part = { ...(d.of || {}) };
        for (const f of Object.keys(step)) part[f] = (part[f] || 0) + step[f] * k;
        const c = compilePart(part, DETAIL_SCHEMA, basis, warnings, `${file} detail[${i}]#${k}`);
        if (c) out.push(c);
      }
      return;
    }
    const c = compilePart(d, DETAIL_SCHEMA, basis, warnings, `${file} detail[${i}]`);
    if (c) out.push(c);
  });
  return out;
}

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

function checkPart(where, part, schema, errors, basis) {
  const def = schema[part.kind];
  if (!def) { errors.push(`${where}: unknown kind '${part.kind}' (known: ${Object.keys(schema).join(', ')})`); return; }
  for (const f of def.required) {
    if (!isNum(part[f])) errors.push(`${where}: '${f}' is required and must be a number`);
  }
  const scale = part.scale || {};
  for (const [k, v] of Object.entries(part)) {
    if (k === 'kind' || k === 'scale') continue;
    if (k in def.geom) {
      if (!isNum(v)) errors.push(`${where}: '${k}' must be a number, got ${typeof v}`);
      const tag = scale[k] ?? def.geom[k];
      if (!['fh', 'h', 'abs'].includes(tag)) {
        errors.push(`${where}: scale.${k} must be 'fh', 'h' or 'abs', got '${tag}'`);
      } else if (tag !== 'abs' && !(basis[tag] > 0)) {
        // A basis of zero divides by zero and puts Infinity in the baked file, which renders
        // as nothing at all rather than as an error. Only asked once the tag is known good —
        // otherwise a typo'd tag reports twice and the second message is nonsense.
        errors.push(`${where}: basis.${tag} must be greater than zero to scale '${k}'`);
      }
    } else if (k in def.plain) {
      const want = def.plain[k];
      const ok = want === 'int' ? Number.isInteger(v)
        : want === 'number' ? isNum(v)
          : want === 'strings' ? (Array.isArray(v) && v.length > 0 && v.every((c) => typeof c === 'string'))
          : want === 'rgb' ? (Array.isArray(v) && v.length === 3 && v.every((c) => Number.isInteger(c) && c >= 0 && c <= 255))
            : typeof v === want;
      if (!ok) errors.push(`${where}: '${k}' must be ${want === 'rgb' ? 'three integers 0-255' : want}, got ${JSON.stringify(v)}`);
    } else {
      // Not a warning. An unread key is the failure mode this whole codebase keeps
      // hitting — `effects` on every mutation, read by nothing, for months.
      errors.push(`${where}: '${k}' is not a field of a ${part.kind} (nothing would read it)`);
    }
  }
  for (const k of Object.keys(scale)) {
    if (!(k in def.geom)) errors.push(`${where}: scale.${k} names '${k}', which is not a geometric field of a ${part.kind}`);
  }
}

// Validate one authored model. Returns { errors, warnings } — never throws, because both
// the bake and (later) the Studio-style save path want to report every problem at once
// rather than the first.
export function validateModel(doc, file = '<model>') {
  const errors = [], warnings = [];
  if (!doc || typeof doc !== 'object') return { errors: [`${file}: not an object`], warnings };

  if (!doc.id || typeof doc.id !== 'string') errors.push(`${file}: 'id' is required`);
  if (doc.pal != null && typeof doc.pal !== 'string') errors.push(`${file}: 'pal' must be a palette key`);

  // A PORT declares which hand-written arm it replaces. That claim is what makes it override the arm
  // instead of losing to it, and scripts/shapes/modeldiff.mjs re-checks it on every push for as long
  // as the arm still exists. `pixdiff` records how close "close enough" was, so a later regression is
  // a diff on a number rather than an argument about whether it always looked like that.
  if (doc.replaces != null && (typeof doc.replaces !== 'string' || !doc.replaces)) {
    errors.push(`${file}: 'replaces' must name the model type it stands in for (the arm's case label)`);
  }
  if (doc.replaces && doc.portedFrom) {
    errors.push(`${file}: use 'portedFrom' OR 'replaces', never both — one claims to match the arm, the other says it deliberately does not`);
  }
  if (doc.portedFrom != null && (typeof doc.portedFrom !== 'string' || !doc.portedFrom)) {
    errors.push(`${file}: 'portedFrom' must name the model type it replaces (the arm's case label)`);
  }
  if (doc.pixdiff != null) {
    if (typeof doc.pixdiff !== 'number' || !(doc.pixdiff >= 0) || doc.pixdiff > 1) {
      errors.push(`${file}: 'pixdiff' is a tolerance from 0 to 1 — the fraction of drawing operations allowed to differ`);
    }
    if (doc.portedFrom == null) errors.push(`${file}: 'pixdiff' is a port tolerance and means nothing without 'portedFrom'`);
  }

  // ── WHAT THE BUILDING SELLS, WHICH IS NOT THE SAME QUESTION AS WHICH ARM IT REPLACES ──────────
  //
  // Every signage table in windshield.js — the trade's lettering hand, its pictogram, its accent
  // colour, its Chinese trade word, and whether it signs itself at all — is keyed on the model's
  // `type`. An authored model's type is the literal string `authored`, so all sixteen of them
  // missed every one of those tables: The Cherry Pit, a strip club, lettered itself in the generic
  // sans its palette implied, with no martini.
  //
  // `replaces` answers it for a PORT, because an arm's case label is its trade — but `replaces` also
  // CLAIMS to stand in for that arm, which a name-bound landmark does not: it registers under its
  // own name, overrides nothing, and `RENDER_TUNE.legacyArms` has nothing to put back. Saying
  // `replaces` just to get the hand right is a true statement about the trade and a false one about
  // the revert path, and the smoke prints that false half.
  //
  // So a model may state its trade outright. `tradeOf` reads `trade` first, then `replaces`, then
  // `portedFrom` — so the sixteen existing files keep working untouched and a new landmark says what
  // it is without claiming to be a port.
  if (doc.trade != null && (typeof doc.trade !== 'string' || !doc.trade)) {
    errors.push(`${file}: 'trade' names what the building sells, as an arm's case label (bar, clinic, warehouse…)`);
  }
  // ⚠ EXCEPT A PORT THAT KEEPS ITS ARM'S TRIM, which is that arm's record and carries what the
  // record carried: six arm records say a trade that isn't their case label (a shop drawn by the
  // `store` arm), and a port that dropped it would sign itself as the arm instead of the shop.
  if (doc.trade && (doc.replaces || doc.portedFrom) && !doc.armTrim) {
    errors.push(`${file}: 'trade' is for a model that replaces nothing — 'replaces'/'portedFrom' already name the arm, and therefore the trade`);
  }
  if (doc.noKit != null && typeof doc.noKit !== 'boolean') {
    errors.push(`${file}: 'noKit' is a boolean — the derived kit stays off this building, which draws all its own trim`);
  }
  // ⚠ The stated exception to "industry does not sign itself" — see UNSIGNED_TRADE in windshield.js.
  if (doc.signWorks != null && typeof doc.signWorks !== 'boolean') {
    errors.push(`${file}: 'signWorks' is a boolean — an industrial building that does put its name up`);
  }

  // ── AND THE STATED EXCEPTION TO "A BUILDING STAYS ON ITS OWN TILE" ────────────────────────────
  //
  // `segFit` trims a mass box back to the plot line on the ENTRANCE side, because the entrance side
  // is where the street is. `NO_TILE_FIT` in windshield.js already lists the arms where that is not
  // true — the Reach's boardwalks, the Thornwarren, Terminus, a quay crane's boom — and it is keyed
  // on `tradeOf`, which an authored model cannot use to say anything about itself: a model that
  // declares `replaces: 'bank'` would exempt every bank in the city and the arm as well.
  //
  // So a model says it for itself. The bar is the same one the list applies: the tile it reaches
  // over must not be a carriageway. A forecourt, a yard, a boardwalk over dirt — somewhere that
  // belongs to this building and that nothing drives along.
  if (doc.keepsReach != null && typeof doc.keepsReach !== 'boolean') {
    errors.push(`${file}: 'keepsReach' is a boolean — this model's mass may cross its own plot line on the entrance side`);
  }
  // The arm's trim is only there to draw if there is an arm, and the renderer finds it by the bind.
  if (doc.armTrim != null) {
    if (typeof doc.armTrim !== 'boolean') errors.push(`${file}: 'armTrim' is a boolean: draw the replaced arm's trim over this model's mass`);
    else if (doc.armTrim && !(doc.replaces || doc.portedFrom)) errors.push(`${file}: 'armTrim' needs 'replaces' or 'portedFrom', which name the arm whose trim it draws`);
  }

  const basis = { ...DEFAULT_BASIS, ...(doc.basis || {}) };
  if (!(basis.fh > 0) || !(basis.h > 0)) errors.push(`${file}: basis.fh and basis.h must both be greater than zero`);

  if (!Array.isArray(doc.segs) || !doc.segs.length) {
    errors.push(`${file}: 'segs' must hold at least one segment — a model with no mass draws nothing, and collision, shadows and the cold open would all read it as empty ground`);
  } else {
    doc.segs.forEach((s, i) => checkPart(`${file} segs[${i}]`, s, SEG_SCHEMA, errors, basis));
  }
  if (doc.adorn != null) {
    if (!Array.isArray(doc.adorn)) errors.push(`${file}: 'adorn' must be an array`);
    else doc.adorn.forEach((a, i) => checkPart(`${file} adorn[${i}]`, a, ADORN_SCHEMA, errors, basis));
  }
  if (doc.detail != null) {
    if (!Array.isArray(doc.detail)) errors.push(`${file}: 'detail' must be an array`);
    else doc.detail.forEach((d, i) => {
      if (d && d.kind === 'repeat') {
        // A repeat is checked as its OWN shape and then as the part it produces, because the two
        // fail differently: a missing count is an operator error, a bad field is a part error.
        const n = d.count | 0;
        if (!(n > 0)) errors.push(`${file} detail[${i}]: a repeat needs a positive count`);
        if (n > REPEAT_MAX) errors.push(`${file} detail[${i}]: a repeat of ${n} exceeds the ${REPEAT_MAX} cap — that is a wall of geometry, not a detail`);
        if (!d.of || typeof d.of !== 'object') errors.push(`${file} detail[${i}]: a repeat needs an 'of' part to repeat`);
        else checkPart(`${file} detail[${i}].of`, d.of, DETAIL_SCHEMA, errors, basis);
        if (d.step != null && (typeof d.step !== 'object' || Array.isArray(d.step))) {
          errors.push(`${file} detail[${i}]: 'step' must be an object of field deltas`);
        }
        return;
      }
      checkPart(`${file} detail[${i}]`, d, DETAIL_SCHEMA, errors, basis);
    });
  }

  // The bind is what puts the model in front of a player. A model with none is authored,
  // baked, renderable and unreachable — so it is a warning you can see rather than a
  // silence you cannot.
  if (!Array.isArray(doc.bind) || !doc.bind.length) {
    warnings.push(`${file}: no 'bind' — nothing in the world resolves to this model, so it will only ever be visible in the Modelshop`);
  } else {
    doc.bind.forEach((b, i) => {
      if (!b || !['type', 'name'].includes(b.by)) errors.push(`${file} bind[${i}]: 'by' must be 'type' (a building_type) or 'name' (a building_name)`);
      if (!b || typeof b.key !== 'string' || !b.key) errors.push(`${file} bind[${i}]: 'key' is required`);
    });
  }

  for (const k of Object.keys(doc)) {
    // ⚠ EVERY KEY HERE HAS A READER, AND THAT IS THE ENTRY BAR.
    //   id         the filename and the default bind (the editor); validated here
    //   pal        the model's fallback palette          -> drawAuthoredModel
    //   neon       its sign colour when an adornment names none -> AUTHORED_ADORN
    //   basis      the authoring scale                   -> toTriple
    //   segs/adorn the model                             -> drawAuthoredModel
    //   bind       where it resolves                     -> the registry merge
    //   portedFrom / pixdiff  the port claim             -> modeldiff.mjs
    //   replaces              the same override, without the claim of being identical
    //   note       prose for whoever opens the file — the ONE key with no code reader, on purpose
    // 'kind: authored' used to sit here too. Nothing read it: compileModel sets the record's type
    // itself, and the directory is what says these are models. An authored key with no reader is
    // the failure this codebase keeps rediscovering (see `effects` in systems-mutations.md), so it
    // is gone rather than tolerated.
    //   trade      what the building SELLS, as an arm's case label — see below
    //   keepsReach this model's mass may cross its own plot line  -> keepsReach() in windshield.js
    //   armTrim    the replaced arm still draws everything but mass -> drawArmTrim in windshield.js
    //   noKit      the derived kit stays off this building           -> derivedTrim, derivedKit
    if (!['id', 'pal', 'neon', 'basis', 'segs', 'adorn', 'detail', 'bind', 'note', 'portedFrom', 'pixdiff', 'replaces', 'trade', 'signWorks', 'keepsReach', 'armTrim', 'noKit'].includes(k)) {
      errors.push(`${file}: unknown top-level key '${k}'`);
    }
  }
  return { errors, warnings };
}
