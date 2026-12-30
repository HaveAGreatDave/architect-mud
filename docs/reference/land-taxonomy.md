# Land taxonomy — the spatial concepts, and how they differ

Several different systems describe "where a tile is" and "what it's like there," and they overlap in
casual speech. This is the canonical reference for which concept is which, what its single source of
truth is, and what it must **never** be confused with.

The golden rule: **each concept has exactly one SSOT.** If you're adding a reader, read the SSOT for
the thing you actually mean — don't infer a region from a zone-id prefix, or a district from a
`region_id`. (A district row can name a region it's the default for. That's authored, on the row, and
`districtFor` is the only thing that reads it.)

## The one-screen map

| Concept | What it answers | Scale | SSOT | Set / derived by | Read by |
|---|---|---|---|---|---|
| **Map & grid** | *Where* is this tile in space | the whole world | `maps` table + `zones.grid_x/y/z`, `map_id` | authored (the **Studio**) | movement, minimap, flight, everything |
| **Region** | Which named world-map **place** is this (Coldwater, The Reach) | a rectangle of the grid | `regions` table + `zones.flags.region_id` | dev-panel **World Editor** | World Editor, flight target guide |
| **District** | What **neighborhood** does this *feel* like (North City, the Docks) | a cluster of zones | `content/districts/`, resolved by `districtFor` in `server/engine/districts.js` | `flags.district`, else its building's, a legacy id prefix, or its region's default | room header, ambience, minimap tint, move narration |
| **Terrain** | What is the **ground surface** of this one tile (road/water/grass) | a single tile | `zones.flags.terrain` | dev-panel **Terrain Painter** | minimap, flight tint, pacing (NOT passability) |
| **Biome** | What does the ground **look like from the air** | a single tile | `plugins/flight/biomes.js` (`biomeOf`) — pure classifier | inferred from id-prefix + flags + danger | flight renderer only |
| **Danger** | How **lethal** is it here | a zone | `server/engine/danger.js` (`zoneDanger`) | inferred from zone data | combat, district `hazard` fallback |

## The concepts in detail

### Map & grid — the coordinate substrate
`map_world` is the single exterior overworld; interiors are their own maps linked to a facade tile via
`maps.parent_zone_id`. A tile's position is `grid_x` / `grid_y` / `grid_z` (z is floor; `z<0` = The
Under). This is just *coordinates* — it carries no identity or character. Everything below is a
labelling layer on top of the grid. See [systems-world.md](../systems-world.md).

### Region — the spatial "place" (renamed 2026-07-19 from *district*)
A **region** is a named rectangle of the `map_world` grid — the big world-map places a pilot would
navigate toward: **Coldwater**, **The Reach**, **Terminus**, **The Scarletwastes**, **Deadwater**. SSOT is the **`regions` table**
(`id/name/base_terrain/grid_z/climate_bias/defaults`); member tiles point back with **`flags.region_id`**. Bounds are
derived from member tiles at read time, never stored (so moving a region can't desync them). Authored
as files: `content/regions/*.json` for the row and `flags.region_id` on each tile, painted in the
Studio. (The dev panel's World Editor and its `region_create` / `region_move` staging were removed on
2026-10-17.) Loaded into RAM at boot (`world.regions`, `getRegion` /
`getAllRegions`, refreshed on `reloadMaps`) so runtime readers resolve a region name without a DB hit.
The flight target guide waypoints regions — see [systems-flight.md](../systems-flight.md).

**A region can say what its tiles are like by default — and today it says nothing.**
`regions.defaults` is a JSONB bag keyed by *zone column* — the region rung of `resolveDefault`
([scripts/content/derive.mjs](../../scripts/content/derive.mjs), spec §1.3), resolved
**tile override → region default → palette → global**. Most-specific wins, so a region default
deliberately outranks anything terrain-derived; a tile overrides by setting the column, and blank
means inherit. `content:lint` validates every key in the bag against the zone-column registry,
because a JSONB reference has no foreign key and one typo would silently retune thousands of tiles.

⚠ **`defaults` is `{}` on all five regions, and has been since 2026-08-01** (corrected
2026-08-21 — this paragraph previously said it held `audio_theme_id` on two regions covering
5,237 tiles, which was true for the five days between `036b99d67` on 2026-07-27 and
`2988f499a` on 2026-08-01). It was withdrawn on purpose: **a song starting because you crossed an invisible boundary
read as a bug**, and the music slot belongs to things a player can point at. So the *mechanism* is
live and pinned by regress (`resolveDefault`'s four rungs are asserted in
[tests/regress.js](../../tests/regress.js)) but has **no authored consumer** — it is a seam waiting
for a column where "everywhere in this region, unless the tile says otherwise" is the right
sentence, which for music it was not. Don't read an empty bag as a broken pipeline.

**`climate_bias` is a sibling COLUMN, not a `defaults` key** — `{ temp, dryness, acid }`, read
directly by the weather field sampler ([plugins/weather/index.js](../../plugins/weather/index.js))
and editable from the dev panel's Weather tab. It is the one region-level lean that is authored
today — on Deadwater, Terminus and the Scarletwastes; Coldwater and the Reach are baseline. It sits outside `defaults` because it is not a zone column
being defaulted through — nothing on a tile overrides it.

> **Region > district** in scale: a region contains districts. (Regions were called "spatial
> districts" before 2026-07-19; the rename exists purely to end that collision.)

### District — the "sense of place" (land-use identity)
A **district** is the coarse land-use *feel* of a zone — **North City**, **the Docks**, **the
Redline**, **the Slaglands**.

**SSOT is the `districts` content table** — one file per district under `content/districts/`,
shipped by the ordinary CODEX deploy and edited in the **Studio's district view**. It was a
hardcoded `DISTRICTS` literal in [`server/engine/districts.js`](../../server/engine/districts.js)
until 2026-07-28; that module is now the *registry* (it loads the rows at boot and exposes
`districtFor`), not the data. Each row carries name, colour, mood blurb, landmark + skyline
phrase, and the outdoor sensory pool.

`districtFor(zone)` resolves in this order and **always returns an entry**:

1. `flags.district` — painted in the Studio, and the only rung that means anything on the
   modern grid
2. the `flags.district` of the building an interior stands in, up its `parent_zone` chain
3. the district's `prefixes` list, matched against `zone_<prefix>_…` — **legacy**, and only
   154 zones still resolve this way. Every grid tile is `zone_district_<x>_<y>`, which matches
   nothing
4. `hazard` if the tile's danger is lethal
5. the district whose `regions` list names the tile's region. An interior with no `region_id` of
   its own uses its building's
6. `residential`, which is Nine Elms

So a tile with no `flags.district` is not undecided. In Coldwater it reads as Nine Elms: about 640
tiles and rooms do, counting the 130 that carry no region at all.

#### Outside Coldwater

Each outer region has one district that covers all of it, and its tiles aren't painted:

| Region | District | Shown as |
|---|---|---|
| `region_deadwater` | `deadband` | Deadband |
| `region_the_reach` | `reach` | the Reach |
| `region_scarletwastes` | `scarletwastes` | the Scarletwastes |
| `region_terminus` | `terminus` | Terminus |

Until 2026-12-29 there was no rung 5, so all 11,388 tiles and rooms out there read as Nine Elms. They
got its header, its ambience, its smell and its church tower on the skyline.

- **A new region needs a district row with `regions: ["region_<id>"]`**, or regress fails. Coldwater
  has none on purpose: its default is rung 6.
- **A quarter inside an outer region is painted**, like one in Coldwater. The Thornwarren reads as the
  Scarletwastes today. To give it a district of its own, paint its streets and its building tiles, and
  the rooms inherit it.
- **Prefixes can't do this job.** The Reach's tiles are `zone_the_*`, and so are the prologue's rooms;
  `util`, `bunk` and `yard` ids are in all four of these regions.
- **The road rooms between regions are painted `wilds`** as they're made (`VOID_DISTRICT` in
  `plugins/voidwalking`), since they belong to no region. Dream rooms, the prologue and the
  Leviathan's cabin have no region either and still fall through to rung 6.
- **Lethal ground stays `hazard`.** 392 tiles of the Scarletwastes do, most of them the irradiated
  ground around the Water Road.

#### Who reads it

Two different things get read, and only the first goes through the order above.

| Reads | Who |
|---|---|
| `districtFor` | the room header, the skyline line and `You cross into …`; the ambient and `smell` lines (`plugins/district-ambience`); the minimap's tooltip and tint, the text map and the tablet map; the bug report (`plugins/feedback`); and which class of furniture a shop sells (`wealthOfZone`, the one reader that isn't flavour) |
| `flags.district` itself | patrol beats, the checkpoint at the South Gate, the street kit and hologram adverts, stray cats, the beach, slum talk, sewer grime, how grand a generated room is, finding dry ground for `out`, and which residents the quiz show asks about |

Unrest reads neither: its cell is a grid square. The quiz show's "which part of town" question picks
from the district rows and leaves out any with `regions`.

Drives ambient sensory beats (`plugins/district-ambience`), the room's district tag,
boundary-crossing narration, skyline landmarks, and the **regional-map** tint/legend — *not*
the tile fill at normal zoom, which is terrain's. The client's `FUNC_LEGEND` is filled from
`/api/districts` at boot; it used to be a hand-kept copy and had gone four districts stale.
**Rendering/flavour only — never gates gameplay.** See
[systems-world.md § Districts (sense of place)](../systems-world.md#districts-sense-of-place).

> **The name was reused.** Before 2026-07-19 "district" meant what is now a **region**, and
> that old `districts` table still sits in databases created back then. `SCHEMA_SQL` renames
> it to `districts_legacy` on sight (guarded on a column only the old shape has) so the new
> table can be created; drop it by hand once you've looked at it.

### Terrain — the per-tile ground surface
**`flags.terrain`** is the physical surface of one tile: `road`, `water`, `grass`, `park`, `asphalt`,
`concrete`, `dock`, `sand`, `dirt`, `scrub`… Authored in the **Terrain Painter** (dev-panel Maps),
with server/client inference (`zoneTerrain`) filling unpainted tiles. Drives the minimap look, the
flight tint, and movement *pacing* — but **not passability** and not flight collision. Nothing about
terrain blocks a step: water tiles are entered as a *swim* (`plugins/swimming`), and a `boat`-tagged
item only makes the crossing dry and free. See [systems-terrain.md](../systems-terrain.md).

### Biome — the from-the-air look (flight only)
`plugins/flight/biomes.js` `biomeOf(zone)` is a **pure, rendering-only classifier** that turns a tile
into one of `BIOMES` (`uptown`, `citycore`, `industrial`, `redrock`, `ash`, `pier`…) so the flight
renderer knows what to draw out the canopy. It reads id-prefix + a few flags + danger, and honours
`flags.terrain` via `TERRAIN_BIOME`. It **must never affect gameplay** — it's cosmetic geography for
the 3D world. See [reference/world-rendering.md](world-rendering.md).

### Danger — lethality tier
`server/engine/danger.js` `zoneDanger(zone)` classifies a zone's lethality (feeds combat, and the
district registry's `hazard` fallback for lethal zones with no prefix match). Not "land" identity, but
frequently entangled with it — listed here so it isn't mistaken for one.

### Provenance — deleted, not moved
There used to be a sixth layer here: `flags.planner` (`bp_district`), a build-time marker stamped by
the offline `tools/zone-planner` "District Editor" that generated the bulk exterior grid. Nothing in
the game ever read it — it only told that tool which tiles it was allowed to regenerate. The Studio
replaced the planner, and both the tool and the flag were **deleted 2026-08-01** (the flag off all
5,309 tiles that carried it). The grid it produced *is* now the Coldwater **region**, which is the
region layer's business. Don't reintroduce a provenance flag: a tile is authored, and which tool
typed it is not a property of the world.

## Common confusions (the whole reason this file exists)

- **Region ≠ district.** Region = the spatial place from the `regions` table (`flags.region_id`,
  World Editor). District = the land-use feel (`districtFor`, `flags.district`). Outside Coldwater one
  district covers a whole region and shares its name, but they're still two rows in two tables.
  Different SSOT, different scale. A pilot waypoints **regions**; a pedestrian crosses into
  **districts**.
- **`flags.region_id` ≠ `flags.district`.** The first is spatial region membership; the second is a
  land-use override. Both exist on the same tile and mean unrelated things.
- **Water is marked ONE way: `flags.terrain = 'water'`,** and **tested one way:
  `zoneTerrain(zone) === 'water'`, never a raw flag.** The legacy `flags.water` marker and the
  `zoneTerrain()` rung that read it were both deleted 2026-07-30 — there is no second way to say it. See
  [systems-terrain.md § Water is terrain, not a flag](../systems-terrain.md#water-is-terrain-not-a-flag).
- **Terrain ≠ biome.** Terrain is the authored surface SSOT (`flags.terrain`, gameplay-adjacent).
  Biome is a flight-render-only derivation that *reads* terrain among other things.
- **District (land-use) ≠ region (spatial).** Two different meanings of a word that no longer share
  it — felt identity and named place respectively. (A third, the planner's `bp_district` blueprint,
  is gone; see above.)
- **Zone primary keys still read `zone_district_*`.** Those are opaque ids kept for exit stability;
  they do **not** imply the tile's region or district. Don't parse them for either.
