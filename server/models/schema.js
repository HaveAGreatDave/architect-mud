import { fileURLToPath } from 'url';
import { query } from './db.js';

// Single source of schema truth for Architect MUD.
//
// SCHEMA_SQL holds every table/column/index definition. It is:
//   - applied deliberately via `npm run db:schema` (NOT on server boot), and
//   - prepended to every dev-panel database export, so a backup always carries
//     the exact schema needed to restore it.
//
// Everything here is idempotent (CREATE TABLE IF NOT EXISTS / ADD COLUMN IF NOT
// EXISTS), so re-running it against a populated database is always safe.
//
// IMPORTANT: this file is DDL ONLY. No content seeding, no data backfills, no
// renames. World content lives in Postgres (source of truth = production) and
// is restored from a dump produced by the dev panel's export button. If a
// schema change is needed, run a deliberate one-shot script against production
// AND edit SCHEMA_SQL here to match — the export will then stay in sync
// automatically.

// WARNING: this is a TEMPLATE LITERAL. NEVER use backticks anywhere inside it,
// not even in a SQL comment — a stray one terminates the string and the whole
// server stops parsing. Quote identifiers with single quotes instead.
export const SCHEMA_SQL = `
  CREATE TABLE IF NOT EXISTS players (
    id TEXT PRIMARY KEY,
    username TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'player',
    handle TEXT UNIQUE NOT NULL,
    origin_fragment TEXT,
    archetype TEXT,
    hp INTEGER DEFAULT 100,
    hp_max INTEGER DEFAULT 100,
    sanity INTEGER DEFAULT 100,
    sanity_max INTEGER DEFAULT 100,
    hunger INTEGER DEFAULT 100,
    thirst INTEGER DEFAULT 100,
    radiation INTEGER DEFAULT 0,
    current_zone TEXT DEFAULT 'zone_start',
    anchor_zone TEXT DEFAULT 'zone_start',
    credits INTEGER DEFAULT 20,
    bank_credits INTEGER DEFAULT 0,
    visibly_mutated INTEGER DEFAULT 0,
    created_at BIGINT DEFAULT EXTRACT(EPOCH FROM NOW()),
    last_seen BIGINT DEFAULT EXTRACT(EPOCH FROM NOW())
  );

  CREATE TABLE IF NOT EXISTS player_skills (
    player_id TEXT NOT NULL,
    skill_id TEXT NOT NULL,
    rank INTEGER DEFAULT 0,
    ip INTEGER DEFAULT 0,
    PRIMARY KEY (player_id, skill_id),
    FOREIGN KEY (player_id) REFERENCES players(id)
  );

  -- Zone properties live in the flags tag bag (scope 'zone' in the tag
  -- catalog, validated on save): radiation (int), sanctuary (flag), danger
  -- (enum override — normally inferred from spawns + radiation). The legacy
  -- columns danger_rating / pvp_enabled / radiation_level / is_safe_zone were
  -- migrated into flags and dropped 2026-07 (migrate-zone-columns-to-tags.mjs).
  CREATE TABLE IF NOT EXISTS zones (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT NOT NULL,
    ambient_events JSONB DEFAULT '[]',
    exits JSONB DEFAULT '{}',
    flags JSONB DEFAULT '{}'
  );
  ALTER TABLE zones DROP COLUMN IF EXISTS danger_rating;
  ALTER TABLE zones DROP COLUMN IF EXISTS pvp_enabled;
  ALTER TABLE zones DROP COLUMN IF EXISTS radiation_level;
  ALTER TABLE zones DROP COLUMN IF EXISTS is_safe_zone;
  -- created_by left zones/maps/regions/districts 2026-08-01. It was write-only
  -- provenance -- the NAME OF THE TOOL that typed the row (wildlands-expand,
  -- zone-planner, sewer-grid, a raw player uuid on seven of them) -- and nothing
  -- ever read it back: not the engine, not the dev panel, not the Studio. Git is
  -- the authorship record for content now, and it's a better one. Dropped with
  -- the zone planner, whose flags.planner was the same idea in the flags bag.
  -- (Each sibling table drops its own copy right after its CREATE, below.)
  ALTER TABLE zones DROP COLUMN IF EXISTS created_by;
  -- updated_at went the same way, 2026-08-01, and for the same reason: every
  -- reference to it on these four tables was a WRITE. Nothing selected it -- not
  -- a staleness check, not the deploy, not a panel showing when a room last
  -- changed. Git has the timestamp, per row, with the diff attached. (The
  -- updated_at on player/rep/broadcast tables is load-bearing and stays: rep
  -- decay reads it. This drop is scoped to the four content tables.)
  ALTER TABLE zones DROP COLUMN IF EXISTS updated_at;

  -- Maps are grid containers. The world is one map (map_world); each
  -- building interior is its own map, so a building takes a single cell on
  -- its parent map but can hold many interior cells. parent_zone_id is the
  -- zone on the parent map this interior belongs to (NULL for the world
  -- map); entry_zone_id is where a player lands when diving into the map.
  CREATE TABLE IF NOT EXISTS maps (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    parent_zone_id TEXT,
    entry_zone_id TEXT
  );
  ALTER TABLE maps DROP COLUMN IF EXISTS created_by;
  ALTER TABLE maps DROP COLUMN IF EXISTS updated_at;

  -- Regions are a SPATIAL grouping of map_world zones — a named rectangle of
  -- the global grid, authored via the dev-panel World Editor. Member zones carry
  -- flags.region_id = regions.id; bounds are derived from those members'
  -- bbox at read time (never stored), so moving a region — which rewrites its
  -- zones' grid_x/grid_y — can never desync stored bounds.
  -- NOTE: distinct from the districts table below, which is the land-use
  -- *district* registry (sense of place). A region is the larger world-map place
  -- (Coldwater Basin, The Reach); a district is the land-use character within it.
  -- Different concept — see docs/reference/land-taxonomy.md.
  CREATE TABLE IF NOT EXISTS regions (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    base_terrain TEXT,
    grid_z INTEGER DEFAULT 0
  );
  ALTER TABLE regions DROP COLUMN IF EXISTS created_by;
  ALTER TABLE regions DROP COLUMN IF EXISTS updated_at;
  -- Static per-region climate lean read by the weather field sampler:
  -- { temp: <°C offset>, dryness: <0..1 precip/cloud multiplier> }. NULL = baseline.
  ALTER TABLE regions ADD COLUMN IF NOT EXISTS climate_bias JSONB;

  -- Districts are the LAND-USE identity of a tile — the neighbourhood it reads as
  -- (North City, the Redline, the Wilds). Authored content, not code: this table
  -- replaced a hardcoded registry in server/engine/districts.js, which had already
  -- drifted from its hand-kept client copy (four districts, including the 3,471-tile
  -- Wilds, existed only on the server and so drew no colour on the regional map).
  --
  -- A tile's membership is flags.district. prefixes is the LEGACY fallback: zone
  -- ids of the form zone_<prefix>_… used to classify themselves, and 154 zones still
  -- rely on it. Every tile on the modern grid is zone_district_<x>_<y>, which matches
  -- nothing, so for those flags.district is the only thing that assigns identity.
  --
  -- signature is the outdoor sensory pool (smell/sound/air lines); blurb is the
  -- one-off mood shown on a player's first-ever entry; landmark/skyline are the
  -- orienting feature seen from afar. Read at boot into the districts registry;
  -- districtFor() is sync and query-free by contract (it runs per move).
  -- THE NAME WAS USED BEFORE. Until 2026-07-19 "district" meant the spatial place
  -- that's now regions, and the rename moved the rows and files across but left
  -- the old TABLE sitting in every database it had ever been created in — absent
  -- from this file, absent from the content registry, read by nothing. A plain
  -- create-if-not-exists therefore no-ops against that corpse and hands the new
  -- registry a table with none of its columns. (Spelled out in full, that DDL would
  -- also invent a table: regress reads this file's table names by pattern, comments
  -- included, and duly reported an unclassified table called "would".)
  --
  -- Renamed rather than dropped: the rows are superseded by regions (dev held one,
  -- district_coldwater, against region_coldwater) but a schema pass that runs on
  -- every deploy has no business deleting data unattended. Guarded on base_terrain,
  -- a column only the legacy shape has, so this fires once and is inert forever
  -- after. Drop districts_legacy by hand once you've looked at it.
  DO $$
  BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.columns
               WHERE table_schema = 'public' AND table_name = 'districts'
                 AND column_name = 'base_terrain')
       AND NOT EXISTS (SELECT 1 FROM information_schema.tables
                       WHERE table_schema = 'public' AND table_name = 'districts_legacy')
    THEN
      ALTER TABLE districts RENAME TO districts_legacy;
    END IF;
  END $$;

  CREATE TABLE IF NOT EXISTS districts (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    color TEXT,
    blurb TEXT,
    landmark TEXT,
    skyline TEXT,
    signature JSONB,
    prefixes JSONB,
    sort INTEGER DEFAULT 0
  );
  ALTER TABLE districts DROP COLUMN IF EXISTS created_by;
  ALTER TABLE districts DROP COLUMN IF EXISTS updated_at;
  ALTER TABLE districts DROP COLUMN IF EXISTS street_condition;
  -- The neighbourhood's class: 'rich', 'middle' or 'poor'. A shop here sells furniture of its
  -- own class (flags.wealth on the item); see wealthOfZone in server/engine/furniture-shop.js.
  ALTER TABLE districts ADD COLUMN IF NOT EXISTS wealth TEXT;
  -- Region ids this district is the default for: what a tile out there reads as when nothing
  -- else places it. NULL on every Coldwater district (districtFor, server/engine/districts.js).
  ALTER TABLE districts ADD COLUMN IF NOT EXISTS regions JSONB;
  -- The street kit's condition across a region: { west, east, south }. 0 core at the west column to
  -- 4 dirt at the east one, in five equal bands of columns; a road past south has left the city.
  -- NULL draws no kit (docs/proposals/coldwater-streets.md).
  ALTER TABLE regions ADD COLUMN IF NOT EXISTS street_gradient JSONB;
  -- Which buildings carry a hologram advert: { districts: { <district id>: share 0..1 },
  -- roof: <multiple of the share for a roof slab>, no_types: [building types, 'x*' = prefix],
  -- east: <last column that carries any> }.
  -- NULL is a region with no holograms (holoAdsFor in plugins/flight/state.js).
  ALTER TABLE regions ADD COLUMN IF NOT EXISTS holo_ads JSONB;
  -- The words on photo mode's greeting card (client/game/js/photo-mode.js): { greeting, from }.
  -- A player is sent their region's card at login, or the first region that has one. NULL: no card.
  ALTER TABLE regions ADD COLUMN IF NOT EXISTS photo_card JSONB;
  -- What the sliding doors of its buildings are made of: { style, districts: { <district id>: style } }, the
  -- styles being DOOR_STYLES in client/shared/door-styles.js. A zone's flags.door_style wins. NULL is steel.
  ALTER TABLE regions ADD COLUMN IF NOT EXISTS doors JSONB;

  -- EVERYTHING THE BUILD RESOLVED, one row per zone. TRUNCATEd and rebuilt by the
  -- derive pass of content:import (docs/proposals/map-pipeline-spec.md §2.1) —
  -- never authored, never exported, classed runtime so it structurally cannot
  -- enter content/. Renderers read ONLY these values; a renderer that falls back
  -- to zones.marker is drawing a marker nobody authored.
  --
  -- Two payloads, and the split matters (docs/proposals/terrain-property-presets.md):
  --   spec   the RENDER resolution — fill, text, feature, minimap_class, speed_mult
  --   props  the GAMEPLAY resolution — liquid/swimmable/routable/buildable, each
  --          resolved terrain-preset then tile-flag override
  -- It was called zone_render while spec was all it held. Gameplay properties riding
  -- a table named "render" would mislead the next reader, so it was renamed when
  -- props landed.
  DO $$ BEGIN
    IF to_regclass('zone_render') IS NOT NULL AND to_regclass('zone_derived') IS NULL THEN
      ALTER TABLE zone_render RENAME TO zone_derived;
    END IF;
  END $$;
  CREATE TABLE IF NOT EXISTS zone_derived (
    zone_id        TEXT PRIMARY KEY REFERENCES zones(id) ON DELETE CASCADE,
    marker         TEXT,
    icon           TEXT,
    ambient_theme  TEXT,
    audio_theme_id TEXT,
    spec           JSONB NOT NULL DEFAULT '{}',
    props          JSONB NOT NULL DEFAULT '{}'
  );
  ALTER TABLE zone_derived ADD COLUMN IF NOT EXISTS props JSONB NOT NULL DEFAULT '{}';
  -- Four columns left this table because nothing read them and each duplicated a
  -- value the same row already carried: glyph was marker under a second name,
  -- color/bg_color are spec.text/spec.fill, and minimap_class is spec.minimap_class
  -- (both consumers -- minimap.js and tablet-os.js -- read it through the spec).
  -- Two channels for one value is precisely the drift this table was introduced to
  -- end, so carrying the unread half was working against itself.
  ALTER TABLE zone_derived DROP COLUMN IF EXISTS color;
  ALTER TABLE zone_derived DROP COLUMN IF EXISTS bg_color;
  ALTER TABLE zone_derived DROP COLUMN IF EXISTS minimap_class;
  ALTER TABLE zone_derived DROP COLUMN IF EXISTS glyph;

  -- The region-level slot of the defaults-and-overrides mechanism
  -- (docs/proposals/map-pipeline-spec.md §1.3): { "<column>": <value> } read by
  -- resolveDefault() when a member tile leaves that column null. One key today,
  -- audio_theme_id — two authored values standing in for 5,785 nulls.
  ALTER TABLE regions ADD COLUMN IF NOT EXISTS defaults JSONB DEFAULT '{}';

  -- AUTHORED connections (spec §1.4). A row exists only where geometry can't say
  -- what's true: a link the grid doesn't imply (a stairwell, a facade's front
  -- door, a warp), a link that runs one way, or a WALL — two tiles that touch and
  -- are deliberately not connected. Contiguous walkable ground authors nothing.
  --
  -- dir is authoritative, not adjacency: a connection may join non-adjacent tiles
  -- or tiles on different maps, which is what makes warping legible.
  --
  -- id is MINTED once and never re-derived. The connection_locks row of §6 is
  -- keyed by it, so re-deriving an id from its endpoints would make a lock's grant
  -- evaporate the moment a tile is renamed.
  CREATE TABLE IF NOT EXISTS connections (
    id         TEXT PRIMARY KEY,
    a          TEXT NOT NULL REFERENCES zones(id) ON DELETE CASCADE,
    b          TEXT NOT NULL REFERENCES zones(id) ON DELETE CASCADE,
    dir        TEXT NOT NULL,            -- direction FROM a TO b
    one_way    BOOLEAN NOT NULL DEFAULT FALSE,
    blocked    BOOLEAN NOT NULL DEFAULT FALSE,  -- adjacent, deliberately impassable
    name       TEXT,                     -- optional, for prose and audit output
    lockable   BOOLEAN NOT NULL DEFAULT FALSE,  -- a lock MAY be installed here (§6)
    door       JSONB                     -- optional fixture spec
    -- Deliberately no updated_at/created_by: nothing reads them, and a minted
    -- file has no honest timestamp to carry. A column that exists only to churn
    -- the export diff is the cost this pipeline was built to stop paying.
  );
  CREATE INDEX IF NOT EXISTS idx_connections_a ON connections(a);
  CREATE INDEX IF NOT EXISTS idx_connections_b ON connections(b);

  -- GENERATED connectivity (spec §2.2): the whole traversal graph, both
  -- directions, projected from grid geometry plus the connections above.
  -- TRUNCATEd and rebuilt by the same derive pass as zone_derived, classed runtime
  -- so it structurally can't enter content/.
  --
  -- The PK is (from_zone, direction, to_zone), NOT the spec's (from_zone,
  -- direction): zones.exits already lets one direction hold an ARRAY of targets,
  -- and two tiles use it — the Halcyon and Solenne elevators, whose "up" serves
  -- five and four floors respectively, disambiguated at runtime by destination
  -- name. A two-part key would silently drop four of those nine floors, and this
  -- table has to be a drop-in for exits or it isn't a replacement at all.
  --
  -- to_zone deliberately carries NO foreign key: TRUNCATE + rebuild in one
  -- transaction must not depend on insert order, and from_zone's cascade already
  -- keeps the table free of rows about deleted tiles.
  CREATE TABLE IF NOT EXISTS zone_edges (
    from_zone     TEXT NOT NULL REFERENCES zones(id) ON DELETE CASCADE,
    direction     TEXT NOT NULL,
    to_zone       TEXT NOT NULL,
    connection_id TEXT,           -- the authored file, when one exists; NULL for pure geometry
    kind          TEXT NOT NULL,  -- 'grid' | 'portal' | 'authored'
    PRIMARY KEY (from_zone, direction, to_zone)
  );
  CREATE INDEX IF NOT EXISTS idx_zone_edges_to ON zone_edges(to_zone);

  -- Grid coordinates + map membership for every zone. Additive: exits stay
  -- the source of truth for traversability (adjacency never implies a
  -- connection); these only position zones on a map for display/editing.
  -- marker is a <=2-char map glyph, color a CSS color for character.
  ALTER TABLE zones ADD COLUMN IF NOT EXISTS map_id TEXT;
  ALTER TABLE zones ADD COLUMN IF NOT EXISTS parent_zone TEXT REFERENCES zones(id);
  ALTER TABLE zones ADD COLUMN IF NOT EXISTS grid_x INTEGER;
  ALTER TABLE zones ADD COLUMN IF NOT EXISTS grid_y INTEGER;
  ALTER TABLE zones ADD COLUMN IF NOT EXISTS grid_z INTEGER DEFAULT 0;
  ALTER TABLE zones ADD COLUMN IF NOT EXISTS marker TEXT;
  ALTER TABLE zones ADD COLUMN IF NOT EXISTS color TEXT;
  ALTER TABLE zones ADD COLUMN IF NOT EXISTS bg_color TEXT;
  -- Behavior lives in tags (see docs/tags.md); the legacy behavior columns
  -- (subtype, is_stackable/is_unique/is_quest_item, effects/stat_modifiers/
  -- requirements) were dropped 2026-07. type/description/flags remain: vendor
  -- and commerce read type, vendor lists read description, and a few dual-read
  -- fallbacks still consult flags.
  CREATE TABLE IF NOT EXISTS items (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT NOT NULL,
    type TEXT NOT NULL,
    weight REAL DEFAULT 1000,
    value INTEGER DEFAULT 0,
    flags JSONB DEFAULT '{}'
  );

  CREATE TABLE IF NOT EXISTS player_inventory (
    id TEXT PRIMARY KEY,
    player_id TEXT NOT NULL,
    item_id TEXT NOT NULL,
    quantity INTEGER DEFAULT 1,
    condition REAL DEFAULT 1.0,
    is_equipped INTEGER DEFAULT 0,
    slot TEXT,
    custom_data JSONB DEFAULT '{}',
    container_id TEXT
  );
  ALTER TABLE player_inventory ADD COLUMN IF NOT EXISTS container_id TEXT;
  ALTER TABLE player_inventory ADD COLUMN IF NOT EXISTS layer INTEGER DEFAULT 1;
  ALTER TABLE player_inventory ADD COLUMN IF NOT EXISTS equipped_at TIMESTAMPTZ;
  -- When this ROW came into being. Perishable food decays from its mint time, not
  -- from the first time somebody looked at it (plugins/preservation/decay.js) --
  -- without this a steak nobody has examined is immortal, because the freshness
  -- seed had nothing older than the present moment to start its clock from.
  --
  -- Added nullable and THEN given a default, deliberately, in two statements: a
  -- volatile default on ADD COLUMN rewrites the whole table, and it would also
  -- stamp every existing row with the deploy time and start it rotting. Existing
  -- rows stay NULL and keep the old behaviour; every INSERT after this gets the
  -- real thing with no mint site having to opt in -- there are about forty.
  ALTER TABLE player_inventory ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ;
  ALTER TABLE player_inventory ALTER COLUMN created_at SET DEFAULT now();

  CREATE TABLE IF NOT EXISTS enemies (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT NOT NULL,
    hp_max INTEGER DEFAULT 50,
    loot_table JSONB DEFAULT '[]',
    behavior TEXT DEFAULT 'aggressive',
    faction TEXT,
    death_message TEXT,
    flags JSONB DEFAULT '{}'
  );
  ALTER TABLE enemies ADD COLUMN IF NOT EXISTS behaviour_graph JSONB DEFAULT '{}';

  CREATE TABLE IF NOT EXISTS zone_spawns (
    id TEXT PRIMARY KEY,
    zone_id TEXT NOT NULL,
    enemy_id TEXT NOT NULL,
    max_count INTEGER DEFAULT 1,
    spawn_weight INTEGER DEFAULT 100,
    respawn_seconds INTEGER DEFAULT 300
  );

  CREATE TABLE IF NOT EXISTS npcs (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT NOT NULL,
    zone_id TEXT,
    faction TEXT,
    dialogue_tree JSONB DEFAULT '{}',
    vendor_inventory JSONB DEFAULT '[]',
    wanders INTEGER DEFAULT 0,
    flags JSONB DEFAULT '{}'
  );
  ALTER TABLE npcs ADD COLUMN IF NOT EXISTS behaviour_graph JSONB DEFAULT '{}';
  ALTER TABLE npcs ADD COLUMN IF NOT EXISTS home_zone TEXT DEFAULT 'zone_residential_lobby';
  ALTER TABLE npcs ALTER COLUMN home_zone SET DEFAULT 'zone_residential_lobby';
  ALTER TABLE npcs ADD COLUMN IF NOT EXISTS studio_zone_id TEXT;
  ALTER TABLE npcs ADD COLUMN IF NOT EXISTS work_zone_id TEXT;
  ALTER TABLE npcs ADD COLUMN IF NOT EXISTS chitchat JSONB DEFAULT '[]';
  ALTER TABLE npcs ADD COLUMN IF NOT EXISTS hp INTEGER DEFAULT 20;
  ALTER TABLE npcs ADD COLUMN IF NOT EXISTS hp_max INTEGER DEFAULT 20;
  UPDATE npcs SET hp=20, hp_max=20 WHERE hp IS NULL OR hp_max IS NULL;
  ALTER TABLE npcs ADD COLUMN IF NOT EXISTS sex TEXT DEFAULT 'male';
  UPDATE npcs SET sex='male' WHERE sex IS NULL;
  -- Vendor stock system:
  --   vendor_inventory  = catalogue (all items this vendor can sell; managed in dev panel)
  --   vendor_stock      = active shelf (auto-managed subset; what players actually buy from)
  --   vendor_stock_size = max items on shelf at once
  --   vendor_restock_rate = items added to shelf per 24 h tick
  --   vendor_credits    = credits earned from sales; physically stored in the zone's hackable vendor safe
  ALTER TABLE npcs ADD COLUMN IF NOT EXISTS vendor_stock JSONB DEFAULT '[]';
  ALTER TABLE npcs ADD COLUMN IF NOT EXISTS vendor_stock_size INTEGER DEFAULT 10;
  ALTER TABLE npcs ADD COLUMN IF NOT EXISTS vendor_restock_rate INTEGER DEFAULT 1;
  ALTER TABLE npcs ADD COLUMN IF NOT EXISTS vendor_credits INTEGER DEFAULT 0;
  ALTER TABLE npcs ADD COLUMN IF NOT EXISTS npc_type TEXT DEFAULT 'npc';
  ALTER TABLE npcs ADD COLUMN IF NOT EXISTS vendor_schedule JSONB DEFAULT '{}';
  ALTER TABLE npcs ADD COLUMN IF NOT EXISTS vendor_bank_credits INTEGER DEFAULT 0;
  ALTER TABLE npcs ADD COLUMN IF NOT EXISTS vendor_shop_name TEXT;
  ALTER TABLE npcs ADD COLUMN IF NOT EXISTS home_activities JSONB DEFAULT '[]';
  -- Per-NPC ambient-banter scripts (array of threads; each thread is an array of
  -- turn strings). Added to the shared library pool when this NPC starts a scene.
  ALTER TABLE npcs ADD COLUMN IF NOT EXISTS banter JSONB DEFAULT '[]';

  -- Shared ambient-banter library: little back-and-forth scenes idle NPCs play
  -- out when they share a witnessed zone. personality NULL/'' = generic (fits any
  -- NPC); a slug limits the thread to that archetype's initiator. lines = ordered
  -- turns, spoken by alternating participants.
  CREATE TABLE IF NOT EXISTS npc_banter_threads (
    id TEXT PRIMARY KEY,
    personality TEXT,
    lines JSONB NOT NULL DEFAULT '[]',
    enabled BOOLEAN DEFAULT TRUE,
    sort_order INTEGER DEFAULT 0
  );
  -- topic = the parley small-talk id the thread is about (rent, sleep, ghosts), so
  -- a player who speaks up mid-scene gets an answer on it. NULL = no opinion asked.
  ALTER TABLE npc_banter_threads ADD COLUMN IF NOT EXISTS topic TEXT;

  -- Ambient "routine" library (ambient-life plugin): scenery vignettes that make
  -- opted-in street zones (flags.street_life) feel lived-in — kids playing,
  -- delivery drones, buskers, traffic, dogs, etc. Each row is gated by day-phase,
  -- ambient_theme, weather, and/or an explicit zone allowlist, and holds an ordered
  -- \'lines\' array (one entry = a one-shot; several = a paced vignette). loudness>0
  -- makes an audible routine bleed to neighbouring rooms via sound propagation;
  -- \'interactive\' ('tip'|'order') arms a short-lived clickable opportunity.
  CREATE TABLE IF NOT EXISTS ambient_routines (
    id TEXT PRIMARY KEY,
    category TEXT NOT NULL,
    themes JSONB NOT NULL DEFAULT '[]',
    zones JSONB NOT NULL DEFAULT '[]',
    phases JSONB NOT NULL DEFAULT '[]',
    weather JSONB NOT NULL DEFAULT '[]',
    lines JSONB NOT NULL DEFAULT '[]',
    loudness REAL NOT NULL DEFAULT 0,
    interactive TEXT,
    weight INTEGER NOT NULL DEFAULT 100,
    enabled BOOLEAN NOT NULL DEFAULT TRUE,
    sort_order INTEGER NOT NULL DEFAULT 0
  );

  -- Non-takeable scenery (bar counters, stools, beds, tables...). Distinct
  -- from items: items live in player_inventory (including the
  -- "_ground_<zoneId>" ground-item hack) and are takeable; furniture is
  -- permanent room dressing, examine-only, never enters an inventory.
  CREATE TABLE IF NOT EXISTS furniture (
    id TEXT PRIMARY KEY,
    zone_id TEXT NOT NULL,
    name TEXT NOT NULL,
    description TEXT NOT NULL,
    flags JSONB DEFAULT '{}'
  );
  ALTER TABLE furniture ALTER COLUMN flags SET DEFAULT '{}';
  -- object_type classifies the furniture piece. 'light' replaces the old is_light flag.
  -- Valid values: 'furniture', 'light', 'fixture', 'appliance', 'decoration', 'terminal', 'container'
  ALTER TABLE furniture ADD COLUMN IF NOT EXISTS object_type TEXT DEFAULT 'furniture';
  ALTER TABLE furniture ADD COLUMN IF NOT EXISTS light_on INTEGER DEFAULT 0;
  -- 'overhead' (room's main light, switch-operated), 'lamp' (individually
  -- switched, same as overhead mechanically — distinct mainly for flavor),
  -- or 'streetlight' (outdoor, NOT player-switchable — toggled
  -- automatically at dusk/dawn by the environment system instead).
  ALTER TABLE furniture ADD COLUMN IF NOT EXISTS light_type TEXT DEFAULT 'lamp';
  -- Power draw when active. NULL = use type default (lamp=5W, overhead=20W, streetlight=200W).
  ALTER TABLE furniture ADD COLUMN IF NOT EXISTS power_draw_kw REAL DEFAULT NULL;
  -- Player-intended light state, preserved across power outages so lights
  -- restore correctly when power returns. NULL = not currently overridden.
  ALTER TABLE furniture ADD COLUMN IF NOT EXISTS light_on_intended INTEGER DEFAULT NULL;
  ALTER TABLE furniture ADD COLUMN IF NOT EXISTS lumen_output INTEGER;
  -- Nominal worth in credits (room dressing is examine-only, so this is flavour/
  -- appraisal value, not a shop price). 0 = worthless/unpriced.
  ALTER TABLE furniture ADD COLUMN IF NOT EXISTS price INTEGER DEFAULT 0;
  -- Destructible furniture HP (NULL = indestructible room dressing).
  ALTER TABLE furniture ADD COLUMN IF NOT EXISTS hp INTEGER;
  ALTER TABLE furniture ADD COLUMN IF NOT EXISTS hp_max INTEGER;
  -- Provenance: 'authored' rows belong to the content pipeline (exported to
  -- git, upserted/deleted by deploys); 'player' rows are runtime property
  -- (purchases, planted devices, posters, portable generators, corp gear) the
  -- pipeline must never touch. The content registry scopes furniture to
  -- origin='authored'. owner_id: the placing player (or org) where known.
  ALTER TABLE furniture ADD COLUMN IF NOT EXISTS origin TEXT NOT NULL DEFAULT 'authored';
  ALTER TABLE furniture ADD COLUMN IF NOT EXISTS owner_id TEXT;
  ALTER TABLE furniture DROP CONSTRAINT IF EXISTS furniture_origin_check;
  ALTER TABLE furniture ADD CONSTRAINT furniture_origin_check CHECK (origin IN ('authored','player'));

  -- Triggered sound definitions (gunshot, explosion, bark, etc.).
  -- Associated with objects/events via tags; loudness determines tile range.
  CREATE TABLE IF NOT EXISTS sounds (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT 'misc',
    descriptions JSONB NOT NULL DEFAULT '[]',
    loudness REAL NOT NULL DEFAULT 3.0,
    enabled INTEGER NOT NULL DEFAULT 1
  );
  ALTER TABLE sounds ADD COLUMN IF NOT EXISTS propagation TEXT NOT NULL DEFAULT 'both';

  -- Interface / game SFX overrides. The built-in procedural cues for the poker
  -- table and the hacking/lock minigames live in client/shared/sfx-catalog.js;
  -- rows here override a cue by its catalog id (edited via the dev panel's Sounds
  -- tab → Interface / Game SFX). Only overridden cues have a row — the game boot
  -- fetches these and layers them over the built-ins. grp is a display bucket.
  CREATE TABLE IF NOT EXISTS interface_sfx (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL DEFAULT '',
    grp TEXT NOT NULL DEFAULT 'misc',
    config JSONB NOT NULL DEFAULT '{}',
    priority INTEGER NOT NULL DEFAULT 5,
    enabled INTEGER NOT NULL DEFAULT 1
  );

  -- Global ambient event pool, organized by theme. Zones reference a theme
  -- via the ambient_theme column; the ambient tick pulls from this pool when
  -- zone-specific events would repeat too soon.
  CREATE TABLE IF NOT EXISTS global_ambient_events (
    id TEXT PRIMARY KEY,
    theme TEXT NOT NULL DEFAULT 'indoors',
    message TEXT NOT NULL,
    enabled INTEGER NOT NULL DEFAULT 1
  );
  ALTER TABLE global_ambient_events ADD COLUMN IF NOT EXISTS loudness REAL NOT NULL DEFAULT 1.0;
  ALTER TABLE global_ambient_events ADD COLUMN IF NOT EXISTS weight INTEGER NOT NULL DEFAULT 100;
  ALTER TABLE zones ADD COLUMN IF NOT EXISTS ambient_theme TEXT DEFAULT 'indoors';

  -- A window is zones.flags.window now, not a row. The table bought exactly
  -- three windows in a world of five thousand rooms, because authoring one meant
  -- creating a whole entity; as a flag, a residence has a window by being a
  -- residence. Curtain and glass are runtime state in RAM (engine/environment.js),
  -- the same split doors use for lock_state, so a drawn curtain is never a
  -- content diff. Dropped rather than left dead: an unread table with authored
  -- rows in it is a thing somebody re-implements against later.
  DROP TABLE IF EXISTS windows;

  CREATE TABLE IF NOT EXISTS doors (
    id TEXT PRIMARY KEY,
    zone_id TEXT NOT NULL,
    exit_dir TEXT NOT NULL,
    door_type TEXT DEFAULT 'basic',
    is_open INTEGER DEFAULT 0,
    hp INTEGER DEFAULT 1000,
    hp_max INTEGER DEFAULT 1000,
    hololock_difficulty INTEGER DEFAULT 5,
    flags JSONB DEFAULT '{}'
  );

  -- doors columns/constraints. These live AFTER CREATE TABLE doors — they were
  -- historically placed above it, which broke a fresh empty-DB bootstrap.
  ALTER TABLE doors ADD COLUMN IF NOT EXISTS tags JSONB DEFAULT '{}';
  ALTER TABLE doors ADD COLUMN IF NOT EXISTS lock_state TEXT DEFAULT NULL;
  ALTER TABLE doors ADD COLUMN IF NOT EXISTS is_locked INTEGER DEFAULT 0;
  UPDATE doors SET is_open=0 WHERE is_open IS NULL;
  ALTER TABLE doors ALTER COLUMN is_open SET NOT NULL;
  ALTER TABLE doors ALTER COLUMN is_open SET DEFAULT 0;

  ALTER TABLE doors ADD COLUMN IF NOT EXISTS name TEXT DEFAULT NULL;
  -- Pins a door to one specific exit when its direction has multiple exits
  -- (see server/engine/exits.js). NULL = legacy single-exit door, resolves by
  -- (zone_id, exit_dir) alone.
  ALTER TABLE doors ADD COLUMN IF NOT EXISTS target_zone TEXT DEFAULT NULL;

  -- The connection this door is a fixture ON (map-pipeline-spec §6, §11 step 7).
  -- ONE FIXTURE PER CONNECTION: a door used to be identified by (zone_id,
  -- exit_dir), which is a coordinate, so 56 seams carried two rows describing one
  -- door — two lock_states, two hp pools, two tag sets, free to drift into "open
  -- in look, locked on move". Anchoring to an authored id that nothing regenerates
  -- is the same P1 fix the connection ids exist for, and it's what lets
  -- getDoorForEdge() answer "which door, and which side am I on" in one lookup.
  ALTER TABLE doors ADD COLUMN IF NOT EXISTS connection_id TEXT REFERENCES connections(id) ON DELETE CASCADE;
  -- One door per connection, as a DEFERRABLE constraint rather than a unique
  -- index: the content import runs SET CONSTRAINTS ALL DEFERRED, so a commit that
  -- hands a connection from one door to another (door_shop_batter_shop to
  -- door_sf_ironside5) checks at COMMIT, after both rows are written. As a plain
  -- index it failed on whichever file sorted first.
  DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'doors_connection_unique') THEN
      DROP INDEX IF EXISTS idx_doors_connection;
      ALTER TABLE doors ADD CONSTRAINT doors_connection_unique UNIQUE (connection_id) DEFERRABLE INITIALLY IMMEDIATE;
    END IF;
  END $$;

  ALTER TABLE npcs ADD COLUMN IF NOT EXISTS wander_zones JSONB DEFAULT '[]';

  -- NPC ideologies folded into the unified orgs table (is_npc=1) — see the orgs
  -- block below. Player reputation keys off orgs.id via player_ideology_rep.ideology_id.
  -- Renamed from player_faction_rep/faction_id when the base factions became
  -- ideologies; guarded so the rename runs once against an existing DB then no-ops.
  DO $$ BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'player_faction_rep')
       AND NOT EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'player_ideology_rep') THEN
      ALTER TABLE player_faction_rep RENAME TO player_ideology_rep;
      ALTER TABLE player_ideology_rep RENAME COLUMN faction_id TO ideology_id;
    END IF;
  END $$;
  CREATE TABLE IF NOT EXISTS player_ideology_rep (
    player_id TEXT NOT NULL,
    ideology_id TEXT NOT NULL,
    reputation INTEGER DEFAULT 0,
    tier TEXT DEFAULT 'unknown',
    PRIMARY KEY (player_id, ideology_id)
  );
  -- Standing is maintained, not banked: reputation slides back toward its
  -- resting point over time (server/engine/ideologies.js). This stamp is what
  -- makes that decay LAZY — computed from elapsed time on read, no sweep tick.
  ALTER TABLE player_ideology_rep ADD COLUMN IF NOT EXISTS updated_at BIGINT DEFAULT EXTRACT(EPOCH FROM NOW());

  CREATE TABLE IF NOT EXISTS loot_tables (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    entries JSONB DEFAULT '[]'
  );

  CREATE TABLE IF NOT EXISTS world_events (
    id TEXT PRIMARY KEY,
    event_type TEXT NOT NULL,
    description TEXT NOT NULL,
    zone_id TEXT,
    player_id TEXT,
    data JSONB DEFAULT '{}',
    created_at BIGINT DEFAULT EXTRACT(EPOCH FROM NOW())
  );

  CREATE TABLE IF NOT EXISTS player_corpses (
    id TEXT PRIMARY KEY,
    player_id TEXT NOT NULL,
    zone_id TEXT NOT NULL,
    inventory_snapshot JSONB DEFAULT '[]',
    death_message TEXT,
    expires_at BIGINT NOT NULL,
    looted_by JSONB DEFAULT '[]',
    capacity INTEGER,
    created_at BIGINT DEFAULT EXTRACT(EPOCH FROM NOW())
  );

  -- Void ghost-traces (voidwalking plugin): scrawled 4-letter notes + corpses
  -- left by prior crossers, keyed by (void_key, window, room_salt) so they're
  -- shared across every private instance that window. Runtime play data — never
  -- authored, never shipped; purged as windows rotate.
  CREATE TABLE IF NOT EXISTS void_traces (
    id BIGSERIAL PRIMARY KEY,
    void_key TEXT NOT NULL,
    window_id INTEGER NOT NULL,
    room_salt TEXT NOT NULL,
    kind TEXT NOT NULL,
    handle TEXT,
    note TEXT,
    pack JSONB,            -- corpse-pack: item ids the dead were carrying (looted first-come)
    claimed BOOLEAN DEFAULT FALSE,  -- a corpse-pack / big-score already stripped (async scarcity)
    created_at DOUBLE PRECISION NOT NULL
  );
  ALTER TABLE void_traces ADD COLUMN IF NOT EXISTS pack JSONB;
  ALTER TABLE void_traces ADD COLUMN IF NOT EXISTS claimed BOOLEAN DEFAULT FALSE;
  CREATE INDEX IF NOT EXISTS void_traces_lookup ON void_traces (void_key, window_id);

  -- Append-only log of player deaths, catalogued by the deaths plugin from the
  -- player.death broadcast. real_ts sorts; game_date/game_time are the in-world
  -- stamp; cause_label is the human string shown by the deaths command.
  CREATE TABLE IF NOT EXISTS player_deaths (
    id BIGSERIAL PRIMARY KEY,
    player_id TEXT NOT NULL,
    real_ts BIGINT NOT NULL,
    game_date TEXT,
    game_time TEXT,
    zone_id TEXT,
    cause_type TEXT,
    cause_label TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_player_deaths_player ON player_deaths(player_id, real_ts DESC);

  CREATE TABLE IF NOT EXISTS apartments (
    zone_id TEXT PRIMARY KEY,
    owner_id TEXT,
    owner_handle TEXT,
    is_locked INTEGER DEFAULT 0,
    lock_difficulty INTEGER DEFAULT 1,
    rent_cost INTEGER DEFAULT 100,
    purchased_at BIGINT,
    FOREIGN KEY (zone_id) REFERENCES zones(id)
  );
  ALTER TABLE apartments ADD COLUMN IF NOT EXISTS date_rented BIGINT;
  -- Rent billing runs on the GAME calendar (advances with the game-speed knob), not
  -- real time: the game-date the next rent payment is due. Lazily initialised for
  -- pre-existing rentals on the first game-day rollover after this column lands.
  ALTER TABLE apartments ADD COLUMN IF NOT EXISTS rent_due_date DATE;
  ALTER TABLE apartments ADD COLUMN IF NOT EXISTS building_name TEXT;
  ALTER TABLE apartments ADD COLUMN IF NOT EXISTS forcefield_active INTEGER DEFAULT 0;
  ALTER TABLE doors ADD COLUMN IF NOT EXISTS forcefield_locked INTEGER DEFAULT 0;
  ALTER TABLE players ADD COLUMN IF NOT EXISTS home_zone TEXT DEFAULT NULL;

  -- Player-owned shops (plugins/storefront). PLAYER data, never content — same law
  -- as 'apartments': the authored side (asking price, term, upkeep, the vacancy
  -- itself) lives on the zone as flags.is_storefront/shop_price/shop_term/
  -- shop_upkeep, and this table is a pure deed-and-mortgage ledger that must not
  -- round-trip through git. Listed stock is NOT here: it stays as real
  -- player_inventory rows owned by the synthetic handle '_shopstock_<zoneId>', so
  -- an item's condition/custom_data survives being put on the shelf.
  CREATE TABLE IF NOT EXISTS storefronts (
    zone_id TEXT PRIMARY KEY REFERENCES zones(id),
    owner_id TEXT,
    owner_handle TEXT,
    shop_name TEXT,
    purchased_at BIGINT,
    price INTEGER NOT NULL DEFAULT 0,          -- total agreed purchase price
    weekly_payment INTEGER NOT NULL DEFAULT 0, -- instalment per billing cycle
    payments_made INTEGER NOT NULL DEFAULT 0,
    payments_total INTEGER NOT NULL DEFAULT 0, -- term length in cycles
    upkeep INTEGER NOT NULL DEFAULT 0,         -- charged per cycle AFTER payoff
    paid_off INTEGER NOT NULL DEFAULT 0,
    missed INTEGER NOT NULL DEFAULT 0,         -- consecutive missed payments
    due_date DATE,                             -- GAME calendar, like apartments.rent_due_date
    till_credits INTEGER NOT NULL DEFAULT 0    -- takings sitting in the shop vault
  );
  CREATE INDEX IF NOT EXISTS idx_storefronts_owner ON storefronts(owner_id);
  -- Durable shutter state. Door lock_state is runtime-only (world.doors resets to
  -- authored state on reboot), so — exactly like apartments.is_locked — the deed
  -- holds the truth and the plugin re-applies it to the physical door at boot.
  ALTER TABLE storefronts ADD COLUMN IF NOT EXISTS shutters_closed INTEGER NOT NULL DEFAULT 0;

  -- Hired shop staff (plugins/storefront). One row per role per shop; PLAYER data
  -- for the same reason the deed is. 'npc_id' points at a real NPC standing in the
  -- shop, spawned on hire and despawned on fire.
  CREATE TABLE IF NOT EXISTS storefront_staff (
    zone_id TEXT NOT NULL REFERENCES zones(id),
    role TEXT NOT NULL,                        -- 'clerk' | 'guard'
    npc_id TEXT,
    name TEXT,
    wage INTEGER NOT NULL DEFAULT 0,           -- charged per billing cycle, from the till
    hired_at BIGINT,
    PRIMARY KEY (zone_id, role)
  );

  -- Standing buy orders: what a shop pays for, so people can sell INTO it while
  -- the owner is offline. Funded from the till.
  CREATE TABLE IF NOT EXISTS storefront_orders (
    id TEXT PRIMARY KEY,
    zone_id TEXT NOT NULL REFERENCES zones(id),
    item_id TEXT NOT NULL,
    price INTEGER NOT NULL,                    -- paid per unit, out of the till
    wanted INTEGER NOT NULL DEFAULT 1,         -- units still sought
    created_at BIGINT
  );
  CREATE INDEX IF NOT EXISTS idx_storefront_orders_zone ON storefront_orders(zone_id);

  -- Kept companions on retainer (plugins/consort — the B.L.I.S.S. app). PLAYER data
  -- for exactly the same reason the shop deed is: the arrangement belongs to one
  -- player and must never round-trip through git. The consort herself is NOT an
  -- npcs row — she's spawned into world.npcs from this ledger at boot and on
  -- order, and despawned on release, so she can never export as world content.
  -- Everything authored about her lives in the plugin's archetype registry; this
  -- table holds only which one, in whose name, at what rate, for how long.
  CREATE TABLE IF NOT EXISTS player_consorts (
    id TEXT PRIMARY KEY,
    owner_id TEXT NOT NULL,
    owner_handle TEXT NOT NULL,                -- the devoted_to handle on the live NPC
    name TEXT NOT NULL,
    archetype TEXT NOT NULL,                   -- sub-personality key (archetypes.js)
    body TEXT NOT NULL,                        -- build key (appearance.js BUILDS)
    sex TEXT NOT NULL DEFAULT 'female',        -- 'female' | 'male' — consorts come in both
    seed TEXT,                                 -- appearance seed (regenerates the whole look)
    pairing_id TEXT,                           -- non-null = one half of an inseparable pair
    home_zone TEXT,                            -- the private space she was placed in
    daily_rate INTEGER NOT NULL DEFAULT 0,     -- base rate before the loyalty discount
    days_kept INTEGER NOT NULL DEFAULT 0,      -- tenure, drives the loyalty discount
    missed INTEGER NOT NULL DEFAULT 0,         -- consecutive unpaid days
    hired_at BIGINT,
    last_seen_at BIGINT,                       -- ms the keeper was last in the room with her
    next_due DATE                              -- GAME calendar, like apartments.rent_due_date
  );
  -- sex arrived after the table did; the table's create-if-missing never adds it,
  -- and without it every B.L.I.S.S. order's INSERT failed.
  ALTER TABLE player_consorts ADD COLUMN IF NOT EXISTS sex TEXT NOT NULL DEFAULT 'female';
  -- when they last ate (plugins/consort/life.js, the takeout verb); null = fed at boot
  ALTER TABLE player_consorts ADD COLUMN IF NOT EXISTS last_fed_at BIGINT;
  CREATE INDEX IF NOT EXISTS idx_player_consorts_owner ON player_consorts(owner_id);
  CREATE INDEX IF NOT EXISTS idx_player_consorts_pairing ON player_consorts(pairing_id);

  -- NPC home occupancy — a SEPARATE tracker from the player apartments ledger.
  -- One row per apartment unit an NPC calls home; the housing rent flow treats a
  -- unit listed here as occupied (un-rentable) without ever writing to apartments.
  -- zone_id is unique (one registered resident per unit); npc_id is the occupant.
  -- Both FKs cascade so deleting a zone or NPC frees the unit automatically.
  CREATE TABLE IF NOT EXISTS npc_residences (
    zone_id TEXT PRIMARY KEY REFERENCES zones(id) ON DELETE CASCADE,
    npc_id  TEXT NOT NULL REFERENCES npcs(id) ON DELETE CASCADE,
    note    TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_npc_residences_npc ON npc_residences(npc_id);

  -- A pet (plugins/pets, docs/proposals/pets.md): the animal's body and nature. It is in the text world as its NPC
  -- (npc_id: name, description, home_zone, the engine's own look and pet), and the Room Stage draws that NPC from
  -- these numbers instead of a person. look is the cat kit's set (client/game/js/panels/gl/cat-kit.js catLook).
  CREATE TABLE IF NOT EXISTS pets (
    id          TEXT PRIMARY KEY,
    npc_id      TEXT NOT NULL UNIQUE REFERENCES npcs(id) ON DELETE CASCADE,
    species     TEXT NOT NULL DEFAULT 'cat',
    look        JSONB NOT NULL DEFAULT '{}'::jsonb,
    personality JSONB NOT NULL DEFAULT '{}'::jsonb
  );
  -- A pet's feeding station (furniture with flags.pet_bowls naming the pet): when its food dish and its water bowl were
  -- last filled, and the meal he makes up for when he'd been left at an empty one (*_due). How full each is now is
  -- worked out from these and the cat's meal times (client/shared/cat-life.js), so nothing is written while he eats;
  -- only a refill writes. Runtime state, not content: no row means both were filled at the start of the day.
  CREATE TABLE IF NOT EXISTS pet_bowls (
    furniture_id TEXT PRIMARY KEY,
    food_at      TIMESTAMPTZ,
    food_due     TIMESTAMPTZ,
    water_at     TIMESTAMPTZ,
    water_due    TIMESTAMPTZ
  );
  -- A pet's litter tray (furniture with flags.pet_tray naming the pet): when it was last scooped. Every go he's had since
  -- is worked out from that and his times (client/shared/cat-life.js trayTimes), how dirty it is and whether he's started
  -- going beside it included, so nothing is written while he goes; only a scoop writes. Runtime state, not content: no
  -- row means it was scooped at the start of the day it was first seen.
  -- A room's potted plants as its owner moved them (plugins/roomstage/plants.js): [[u, v, s], ...] in the room's frame,
  -- laid over the authored flags.room.decor.plants. Runtime state, not content: no row means where the room file has them.
  CREATE TABLE IF NOT EXISTS room_plants (
    zone_id    TEXT PRIMARY KEY,
    plants     JSONB NOT NULL DEFAULT '[]'::jsonb,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  -- the room's rug as its owner moved it, [u, v, turn], over flags.room.decor.rug's at (plants.js rugOf)
  ALTER TABLE room_plants ADD COLUMN IF NOT EXISTS rug JSONB;
  -- the room's other decor objects as its owner moved them, { "<key>:<i>": spot } over flags.room.decor (decor-pieces.js)
  ALTER TABLE room_plants ADD COLUMN IF NOT EXISTS decor JSONB;
  CREATE TABLE IF NOT EXISTS pet_trays (
    furniture_id TEXT PRIMARY KEY,
    scooped_at   TIMESTAMPTZ
  );
  -- A street cat (plugins/pets/strays.js): rolled at runtime, a batch at a time, onto Coldwater's streets, and taken
  -- home with adopt. Its NPC lives in RAM only (no npcs row), built from this row at boot. zone_id is where it was
  -- left on the street; home_zone, once adopted, is the adopter's flat. Runtime state, not content.
  CREATE TABLE IF NOT EXISTS stray_cats (
    id          TEXT PRIMARY KEY,
    name        TEXT NOT NULL,
    sex         TEXT NOT NULL DEFAULT 'male',
    description TEXT,
    look        JSONB NOT NULL DEFAULT '{}'::jsonb,
    personality JSONB NOT NULL DEFAULT '{}'::jsonb,
    zone_id     TEXT,
    batch       INTEGER NOT NULL DEFAULT 1,
    spawned_at  BIGINT DEFAULT EXTRACT(EPOCH FROM NOW()),
    adopted_by  TEXT,
    adopted_at  BIGINT,
    home_zone   TEXT
  );

  CREATE TABLE IF NOT EXISTS recipes (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT,
    category TEXT DEFAULT 'misc',
    requires_station TEXT,
    skill_req JSONB DEFAULT '{}',
    ingredients JSONB DEFAULT '[]',
    base_output JSONB NOT NULL,
    skill_id TEXT NOT NULL,
    base_difficulty INTEGER DEFAULT 3
    -- No craft_time column. A craft's duration is DERIVED from difficulty,
    -- skill gate and ingredient bulk (craftSeconds() in engine/crafting.js).
    -- The column was here for years, unread, with 35 of 36 rows still on its
    -- default of 3 — the standing proof that a per-recipe number with no
    -- mechanical effect never gets authored. Existing databases keep the dead
    -- column until server/models/temp/drop-craft-time.js is run against them.
  );

  CREATE TABLE IF NOT EXISTS drugs (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT,
    item_id TEXT,
    duration_seconds INTEGER DEFAULT 300,
    effects JSONB DEFAULT '{}',
    -- Misnomer: not a probability but an additive step (0-1) added to the player's
    -- addiction scalar per dose, which latches is_addicted at 0.5. Superseded by
    -- effects.withdrawal.addiction_per_dose, which useDrug prefers when present.
    addiction_chance REAL DEFAULT 0,
    overdose_threshold INTEGER DEFAULT 3,
    withdrawal_effects JSONB DEFAULT '{}',
    flags JSONB DEFAULT '{}'
  );

  CREATE TABLE IF NOT EXISTS player_drug_state (
    player_id TEXT NOT NULL,
    drug_id TEXT NOT NULL,
    active_until BIGINT,
    doses_in_system INTEGER DEFAULT 0,
    times_used INTEGER DEFAULT 0,
    is_addicted INTEGER DEFAULT 0,
    last_used_at BIGINT,
    tolerance REAL DEFAULT 0,
    tolerance_lethal REAL DEFAULT 0,
    addiction REAL DEFAULT 0,
    -- Inline-drug payload. Spliced compounds have no drugs row, so the withdrawal
    -- tick has nothing to look up; their composed effects blob is stored here at use
    -- time. NULL for every normal drug (which resolves from the drugs cache).
    effects JSONB,
    PRIMARY KEY (player_id, drug_id)
  );

  -- Black-market raw-drug orders (smuggle plugin, Phase 2): a placed order that a
  -- MULE drop delivers to a far hangar after deliver_at, then the player smuggles in.
  CREATE TABLE IF NOT EXISTS smuggle_orders (
    id TEXT PRIMARY KEY,
    player_id TEXT NOT NULL,
    item_id TEXT NOT NULL,
    item_name TEXT,
    qty INTEGER DEFAULT 1,
    drop_zone TEXT NOT NULL,
    deliver_at BIGINT NOT NULL,
    status TEXT DEFAULT 'pending',
    vendor_id TEXT
  );
  ALTER TABLE smuggle_orders ADD COLUMN IF NOT EXISTS vendor_id TEXT;

  -- Crime → wanted-star weights. Dev-panel editable; the engine ships defaults
  -- (server/engine/crimes.js) so a fresh DB works before any rows are authored.
  CREATE TABLE IF NOT EXISTS crimes (
    id TEXT PRIMARY KEY,
    label TEXT NOT NULL,
    stars REAL NOT NULL DEFAULT 1,
    description TEXT DEFAULT '',
    enabled BOOLEAN NOT NULL DEFAULT TRUE
  );
  ALTER TABLE crimes ADD COLUMN IF NOT EXISTS enabled BOOLEAN NOT NULL DEFAULT TRUE;

  CREATE TABLE IF NOT EXISTS mutations (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT,
    polarity TEXT DEFAULT 'mixed',
    visible INTEGER DEFAULT 1,
    stat_modifiers JSONB DEFAULT '{}',
    effects JSONB DEFAULT '{}',
    drawbacks JSONB DEFAULT '[]',
    radiation_threshold INTEGER DEFAULT 40
  );

  -- The 2026-08 rework. 'visible' (the boolean) is superseded by
  -- 'visibility_class', which is a CEILING rather than a state: what a mutation
  -- looks like at full expression. What an onlooker actually sees is derived
  -- down from that by expression, so one mutation covers "barely marked" and
  -- "unmistakable" without being authored twice.
  ALTER TABLE mutations ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'radiation';
  ALTER TABLE mutations ADD COLUMN IF NOT EXISTS visibility_class TEXT NOT NULL DEFAULT 'concealable';
  ALTER TABLE mutations ADD COLUMN IF NOT EXISTS expression_band TEXT NOT NULL DEFAULT 'radiation';
  ALTER TABLE mutations ADD COLUMN IF NOT EXISTS body_parts JSONB DEFAULT '[]';
  ALTER TABLE mutations ADD COLUMN IF NOT EXISTS grants_part TEXT;
  -- conceal_slots: filling these slots hides it. blocks_slots: it makes these
  -- unwearable. This pair is the whole reason concealment needs no per-garment
  -- authoring: a coat conceals a torso mutation because it covers the torso,
  -- not because anyone wrote the coat into the mutation.
  ALTER TABLE mutations ADD COLUMN IF NOT EXISTS conceal_slots JSONB DEFAULT '[]';
  ALTER TABLE mutations ADD COLUMN IF NOT EXISTS blocks_slots JSONB DEFAULT '[]';
  -- { subtle, obvious, extreme } — the prose an onlooker gets at each band. The
  -- engine ships no fiction; if this is empty the mutation is simply not
  -- described, which is a valid authoring state.
  ALTER TABLE mutations ADD COLUMN IF NOT EXISTS appearance JSONB DEFAULT '{}';
  ALTER TABLE mutations ADD COLUMN IF NOT EXISTS treatable BOOLEAN NOT NULL DEFAULT TRUE;
  ALTER TABLE mutations ADD COLUMN IF NOT EXISTS treat_cost INTEGER NOT NULL DEFAULT 0;

  CREATE TABLE IF NOT EXISTS player_mutations (
    player_id TEXT NOT NULL,
    mutation_id TEXT NOT NULL,
    acquired_at BIGINT DEFAULT EXTRACT(EPOCH FROM NOW()),
    PRIMARY KEY (player_id, mutation_id)
  );
  -- Expression 1-100: how strongly THIS body carries it. Rolled once at grant
  -- and thereafter only ever reduced, by treatment — a mutation doesn't creep.
  -- 'acquired_expression' keeps the original roll so the tablet can show how far
  -- a course of treatment has walked it back.
  --
  -- The DEFAULT of 30 is for hand-inserted rows only. Legacy rows are set to 100
  -- by scripts/unbake-mutation-stats.mjs, which is what makes the move off baked
  -- stat columns net-zero on every existing character — see that file.
  ALTER TABLE player_mutations ADD COLUMN IF NOT EXISTS expression SMALLINT NOT NULL DEFAULT 30;
  ALTER TABLE player_mutations ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'radiation';
  ALTER TABLE player_mutations ADD COLUMN IF NOT EXISTS acquired_expression SMALLINT;
  -- Do you know what this IS? A mutation you can SEE is self-evident and lands
  -- diagnosed; one that changed something inside you does not, and until a
  -- physician names it you carry a wrongness rather than a condition.
  ALTER TABLE player_mutations ADD COLUMN IF NOT EXISTS diagnosed BOOLEAN NOT NULL DEFAULT TRUE;
  -- Suppression: the cheap tier between doing nothing and paying to erase it.
  -- An epoch-ms stamp rather than a status effect, because statuses are memory
  -- only and a course of drugs you paid for must not evaporate at logout.
  ALTER TABLE player_mutations ADD COLUMN IF NOT EXISTS suppressed_until BIGINT;
  CREATE INDEX IF NOT EXISTS idx_player_mutations_player ON player_mutations(player_id);

  -- Whether a mutation survives the vats. Defaults to 'all', which is EXACTLY the
  -- behaviour that already shipped: mutations persist through death, radiation
  -- does not. The column exists so a specific mutation can opt out of that
  -- without anybody inventing a second biology to contradict the first.
  -- Values: all | none | radiation_only | mutagen_only.
  ALTER TABLE mutations ADD COLUMN IF NOT EXISTS clone_inheritance TEXT NOT NULL DEFAULT 'all';

  -- Augments: installable cybernetics, the machine-path mirror of mutations
  -- (chosen/paid/removable, slot-limited, rep-gated). Owned by plugins/augments.
  -- soak/special are authored now but INERT until the step-2 engine seams
  -- (recomputeArmor augment pass, backup respawn hook) land.
  CREATE TABLE IF NOT EXISTS augments (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT,
    slot TEXT NOT NULL,
    tier INTEGER DEFAULT 1,
    cost INTEGER DEFAULT 0,
    rep_gate TEXT DEFAULT 'unknown',
    stat_modifiers JSONB DEFAULT '{}',
    soak JSONB DEFAULT '{}',
    visible INTEGER DEFAULT 1,
    special TEXT
  );

  -- The authored half of the maintenance model. All content, all exported.
  --   item_id / salvage_item_id — chrome is an ITEM while it's in your hands and
  --     a body part once it's in you. item_id is the row install consumes and
  --     remove hands back; salvage_item_id is the ruined lump death leaves in the
  --     corpse (scrap and repair stock, never installable).
  --   overclock_max — 0 means not overclockable. Licensed Ascendant chrome
  --     authors 0-1; unlicensed back-alley chrome authors 3. That single field is
  --     the entire mechanical statement of the faction split.
  --   failure_messages — keys strain/fault/burnout/dead. An overclockable augment
  --     with none of these FAILS the regress suite: a machine that can break must
  --     be able to say how, and "Bionic malfunction." isn't an answer.
  --   power_draw is authored now and INERT until the power phase. It costs one key
  --     per content file today and saves rewriting all of them later.
  ALTER TABLE augments ADD COLUMN IF NOT EXISTS item_id TEXT;
  ALTER TABLE augments ADD COLUMN IF NOT EXISTS salvage_item_id TEXT;
  ALTER TABLE augments ADD COLUMN IF NOT EXISTS install_difficulty SMALLINT DEFAULT 5;
  ALTER TABLE augments ADD COLUMN IF NOT EXISTS licensed SMALLINT DEFAULT 1;
  ALTER TABLE augments ADD COLUMN IF NOT EXISTS overclock_max SMALLINT DEFAULT 0;
  ALTER TABLE augments ADD COLUMN IF NOT EXISTS heat_rate REAL DEFAULT 0;
  ALTER TABLE augments ADD COLUMN IF NOT EXISTS power_draw REAL DEFAULT 0;
  ALTER TABLE augments ADD COLUMN IF NOT EXISTS failure_messages JSONB DEFAULT '{}';

  CREATE TABLE IF NOT EXISTS player_augments (
    player_id TEXT NOT NULL,
    augment_id TEXT NOT NULL,
    slot TEXT,
    installed_at BIGINT DEFAULT EXTRACT(EPOCH FROM NOW()),
    PRIMARY KEY (player_id, augment_id)
  );

  -- The maintenance half of an augment. THE SPLIT HERE IS THE WHOLE DESIGN:
  -- every column runtime mutates lives on player_augments, every column an
  -- author writes lives on 'augments'. That's why the content pipeline needs
  -- no excludeColumns for either table and content:lint has nothing to trip on.
  --
  -- calibration DEFAULT 100 is the MIGRATION INVARIANT. Contribution scales by
  -- 0.5 + 0.5*(calibration/100), so 100 reproduces the authored value exactly
  -- and every augment already installed on a live character is arithmetically
  -- net-zero across the move from baked players.stat_* to derived stats. Fresh
  -- installs seed BELOW 100 (see plugins/augments/install.js) — new chrome
  -- under-performs on purpose, and tuning is how you get the number on the tin.
  --
  -- Temperature and stress are deliberately absent: they're memory-only, decayed
  -- lazily from a timestamp, and their durable residue is 'condition'. See
  -- plugins/augments/overclock.js.
  ALTER TABLE player_augments ADD COLUMN IF NOT EXISTS condition REAL DEFAULT 1.0;
  ALTER TABLE player_augments ADD COLUMN IF NOT EXISTS calibration SMALLINT NOT NULL DEFAULT 100;
  ALTER TABLE player_augments ADD COLUMN IF NOT EXISTS install_quality TEXT DEFAULT 'sound';
  ALTER TABLE player_augments ADD COLUMN IF NOT EXISTS overclock_level SMALLINT NOT NULL DEFAULT 0;
  ALTER TABLE player_augments ADD COLUMN IF NOT EXISTS custom_data JSONB DEFAULT '{}';
  CREATE INDEX IF NOT EXISTS idx_player_augments_player ON player_augments(player_id);

  -- Cortical backups: the Ascendant "death is a billing problem" loop. A player
  -- who owns the Cortical Backup augment buys prepaid restores at Halcyon and
  -- re-scans their PATTERN at the Vats; a non-jailed death with a paid restore
  -- prints them a new body. Runtime state, never authored.
  --
  -- THE PATTERN IS WHO YOU ARE, NEVER WHAT YOU HAD. 'snapshot' used to hold a
  -- full inventory roll-back and that was a mint: it remembered items, so it
  -- could re-create one you had since handed to somebody else. It now holds
  -- pattern metadata for flavour only, and the roster a restore re-prints is
  -- captured from the LIVE rows at the moment of death instead.
  --
  -- 'pattern_at' is the real gate (a row can exist with restores bought and no
  -- scan taken); 'copy_fidelity' is how good a copy you still are, falling with
  -- each restore and bought back by re-scanning. It caps calibration at READ
  -- time and is never baked into player_augments.calibration.
  CREATE TABLE IF NOT EXISTS player_backups (
    player_id TEXT PRIMARY KEY,
    snapshot JSONB,
    restores_remaining INTEGER DEFAULT 0,
    saved_at BIGINT DEFAULT EXTRACT(EPOCH FROM NOW())
  );
  ALTER TABLE player_backups ADD COLUMN IF NOT EXISTS copy_fidelity SMALLINT NOT NULL DEFAULT 100;
  ALTER TABLE player_backups ADD COLUMN IF NOT EXISTS pattern_at BIGINT;

  CREATE INDEX IF NOT EXISTS idx_players_username ON players(username);
  -- Players are found by name as LOWER(handle) = x or LIKE 'x%' (combat, sleepers,
  -- give, shove...); the UNIQUE index on raw handle serves neither.
  -- text_pattern_ops serves both the equality and the prefix match.
  CREATE INDEX IF NOT EXISTS idx_players_handle_lower ON players (LOWER(handle) text_pattern_ops);
  CREATE INDEX IF NOT EXISTS idx_players_current_zone ON players(current_zone);
  CREATE INDEX IF NOT EXISTS idx_player_inventory_player ON player_inventory(player_id);
  CREATE INDEX IF NOT EXISTS idx_zone_spawns_zone ON zone_spawns(zone_id);
  CREATE INDEX IF NOT EXISTS idx_world_events_zone ON world_events(zone_id);
  CREATE INDEX IF NOT EXISTS idx_world_events_time ON world_events(created_at);
  CREATE INDEX IF NOT EXISTS idx_apartments_owner ON apartments(owner_id);

  -- Stamina + body temperature
  ALTER TABLE players ADD COLUMN IF NOT EXISTS stamina INTEGER DEFAULT 100;
  ALTER TABLE players ADD COLUMN IF NOT EXISTS stamina_max INTEGER DEFAULT 100;
  ALTER TABLE players ADD COLUMN IF NOT EXISTS body_temp_c REAL DEFAULT 37.0;

  -- Combat rework stats
  ALTER TABLE players ADD COLUMN IF NOT EXISTS stat_brawn INTEGER DEFAULT 0;
  ALTER TABLE players ADD COLUMN IF NOT EXISTS stat_reflexes INTEGER DEFAULT 0;
  ALTER TABLE players ADD COLUMN IF NOT EXISTS stat_endurance INTEGER DEFAULT 0;
  ALTER TABLE players ADD COLUMN IF NOT EXISTS stat_brains INTEGER DEFAULT 0;
  ALTER TABLE players ADD COLUMN IF NOT EXISTS stat_cool INTEGER DEFAULT 0;
  ALTER TABLE players ADD COLUMN IF NOT EXISTS stat_senses INTEGER DEFAULT 0;
  -- Free stat points gifted outside the XP economy (e.g. the prologue's +1-to-all).
  -- statSpent() refunds their cost so they touch neither Net nor Total XP.
  ALTER TABLE players ADD COLUMN IF NOT EXISTS gifted_stat_points INTEGER DEFAULT 0;
  ALTER TABLE players ADD COLUMN IF NOT EXISTS bonus_xp INTEGER DEFAULT 0;
  ALTER TABLE player_skills ADD COLUMN IF NOT EXISTS trained REAL DEFAULT 0;
  ALTER TABLE player_corpses ADD COLUMN IF NOT EXISTS capacity INTEGER;
  ALTER TABLE enemies ADD COLUMN IF NOT EXISTS hit INTEGER DEFAULT 1;
  ALTER TABLE enemies ADD COLUMN IF NOT EXISTS dodge INTEGER DEFAULT 1;
  ALTER TABLE enemies ADD COLUMN IF NOT EXISTS weapon JSONB DEFAULT '[]';
  ALTER TABLE enemies ADD COLUMN IF NOT EXISTS body_parts JSONB DEFAULT '[]';
  ALTER TABLE enemies ADD COLUMN IF NOT EXISTS butcher_table JSONB DEFAULT '[]';
  ALTER TABLE enemies ADD COLUMN IF NOT EXISTS butcher_difficulty INTEGER DEFAULT 5;

  ALTER TABLE players ADD COLUMN IF NOT EXISTS offline_sleeping BOOLEAN DEFAULT FALSE;
  ALTER TABLE players ADD COLUMN IF NOT EXISTS died_offline BOOLEAN DEFAULT FALSE;
  ALTER TABLE players ADD COLUMN IF NOT EXISTS bank_credits INTEGER DEFAULT 0;
  ALTER TABLE players ADD COLUMN IF NOT EXISTS origin_fragment TEXT;
  ALTER TABLE players ADD COLUMN IF NOT EXISTS archetype TEXT;
  ALTER TABLE players ADD COLUMN IF NOT EXISTS visibly_mutated INTEGER DEFAULT 0;
  ALTER TABLE players ADD COLUMN IF NOT EXISTS covered_in_blood INTEGER DEFAULT 0;

  -- Drug tolerance + addiction accumulation (phased-effect drug system)
  ALTER TABLE player_drug_state ADD COLUMN IF NOT EXISTS tolerance REAL DEFAULT 0;
  ALTER TABLE player_drug_state ADD COLUMN IF NOT EXISTS addiction REAL DEFAULT 0;
  -- Differential tolerance. 'tolerance' is the FELT one (dulls the high); this is
  -- the LETHAL one (raises the overdose ceiling), and it builds slower and fades
  -- slower. The gap between them is what kills long-term users. Existing rows
  -- start at 0, which is the safe direction: a veteran's ceiling drops to novice
  -- level until they use again, rather than silently inheriting free headroom.
  ALTER TABLE player_drug_state ADD COLUMN IF NOT EXISTS tolerance_lethal REAL DEFAULT 0;
  -- What this player has LEARNED about this compound, as a bitmask (see
  -- DRUG_FACTS in server/engine/drugs.js). Knowledge is earned by CONSEQUENCE,
  -- not by a use counter: you learn the overdose ceiling by overdosing, the
  -- addiction risk by getting hooked, and what withdrawal feels like by going
  -- through it. Lives here rather than on the players table because it is
  -- inherently per-player-per-drug, which is exactly what this table already is.
  ALTER TABLE player_drug_state ADD COLUMN IF NOT EXISTS known_facts INTEGER DEFAULT 0;
  -- Composed effects for inline (spliced-compound) drugs, which have no drugs row.
  ALTER TABLE player_drug_state ADD COLUMN IF NOT EXISTS effects JSONB;

  CREATE TABLE IF NOT EXISTS combat_config (
    key TEXT PRIMARY KEY,
    value JSONB,
    label TEXT,
    category TEXT
  );

  -- Verb aliases: shortcut → canonical verb, rewritten before command dispatch.
  -- Engine ships defaults (server/engine/commands/aliases.js); rows add/override.
  CREATE TABLE IF NOT EXISTS command_aliases (
    alias TEXT PRIMARY KEY,
    verb TEXT NOT NULL
  );

  -- Item behavior consolidated into the single tags JSONB column.
  ALTER TABLE items ADD COLUMN IF NOT EXISTS tags JSONB DEFAULT '{}';
  ALTER TABLE items ALTER COLUMN description DROP NOT NULL;
  ALTER TABLE items ALTER COLUMN type DROP NOT NULL;

  -- Staging / deployment workflow (dev panel)
  CREATE TABLE IF NOT EXISTS staged_changes (
    id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
    entity_type TEXT NOT NULL,
    entity_id TEXT NOT NULL,
    entity_name TEXT,
    change_type TEXT NOT NULL DEFAULT 'update',
    method TEXT NOT NULL DEFAULT 'PUT',
    api_path TEXT NOT NULL,
    staged_data JSONB,
    description TEXT,
    author TEXT NOT NULL DEFAULT 'unknown',
    staged_at TIMESTAMPTZ DEFAULT NOW(),
    UNIQUE(entity_type, entity_id)
  );

  CREATE TABLE IF NOT EXISTS deployments (
    id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
    deployed_at TIMESTAMPTZ DEFAULT NOW(),
    deployed_by TEXT NOT NULL,
    change_count INTEGER NOT NULL DEFAULT 0,
    changes_summary JSONB DEFAULT '[]'
  );

  -- Biological accuracy systems
  ALTER TABLE players ADD COLUMN IF NOT EXISTS biological_sex TEXT DEFAULT 'male';
  ALTER TABLE players ADD COLUMN IF NOT EXISTS hair_style TEXT DEFAULT 'short';
  ALTER TABLE players ADD COLUMN IF NOT EXISTS hair_length TEXT DEFAULT 'short';
  ALTER TABLE players ADD COLUMN IF NOT EXISTS hair_color TEXT DEFAULT 'brown';
  ALTER TABLE players ADD COLUMN IF NOT EXISTS eye_color TEXT DEFAULT 'brown';
  ALTER TABLE players ADD COLUMN IF NOT EXISTS height_cm INTEGER DEFAULT 170;
  ALTER TABLE players ADD COLUMN IF NOT EXISTS weight_kg REAL DEFAULT 70.0;
  ALTER TABLE players ADD COLUMN IF NOT EXISTS appearance_free_used INTEGER DEFAULT 0;
  ALTER TABLE players ADD COLUMN IF NOT EXISTS mis_enabled INTEGER DEFAULT 0;
  ALTER TABLE players ADD COLUMN IF NOT EXISTS horniness INTEGER DEFAULT 0;
  ALTER TABLE players ADD COLUMN IF NOT EXISTS erect INTEGER DEFAULT 0;
  ALTER TABLE players ADD COLUMN IF NOT EXISTS digestive_load REAL DEFAULT 0;
  ALTER TABLE players ADD COLUMN IF NOT EXISTS hydration_load REAL DEFAULT 0;
  -- Fatigue is DERIVED from this, not stored: how long since you last properly
  -- slept. One column, written only when you sleep, rather than a meter the
  -- resource tick has to persist every minute for every player. It also survives
  -- logout for free — time spent logged off still counts as time awake, unless
  -- you had the sense to log off in a bed.
  ALTER TABLE players ADD COLUMN IF NOT EXISTS last_slept_at BIGINT;
  ALTER TABLE players ADD COLUMN IF NOT EXISTS appearance_data JSONB DEFAULT '{}';
  ALTER TABLE players ADD COLUMN IF NOT EXISTS clothing_contamination JSONB DEFAULT '{}';
  ALTER TABLE players ADD COLUMN IF NOT EXISTS sexuality TEXT DEFAULT 'Male';

  ALTER TABLE zones ADD COLUMN IF NOT EXISTS stains JSONB DEFAULT '{}';

  CREATE TABLE IF NOT EXISTS server_settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  -- Password reset infrastructure
  ALTER TABLE players ADD COLUMN IF NOT EXISTS email TEXT;
  CREATE TABLE IF NOT EXISTS password_reset_tokens (
    id         TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
    player_id  TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    token      TEXT NOT NULL UNIQUE,
    expires_at BIGINT NOT NULL,
    used       BOOLEAN NOT NULL DEFAULT FALSE
  );
  CREATE INDEX IF NOT EXISTS idx_prt_token ON password_reset_tokens(token);

  -- ── Environmental systems (time / weather / power / lighting) ──────────────

  CREATE TABLE IF NOT EXISTS generators (
    id TEXT PRIMARY KEY,
    zone_id TEXT,
    owner_id TEXT,
    generator_type TEXT NOT NULL DEFAULT 'building',
    capacity_kw REAL NOT NULL DEFAULT 0,
    fuel_type TEXT,
    fuel_remaining REAL NOT NULL DEFAULT 0,
    fuel_burn_rate REAL NOT NULL DEFAULT 0,
    connection_range INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'online',
    flags JSONB NOT NULL DEFAULT '{}'::jsonb
  );
  ALTER TABLE generators ADD COLUMN IF NOT EXISTS name TEXT;
  ALTER TABLE generators ADD COLUMN IF NOT EXISTS remaining_kw REAL NOT NULL DEFAULT 0;
  ALTER TABLE generators ADD COLUMN IF NOT EXISTS city_generator_id TEXT REFERENCES generators(id) ON DELETE SET NULL;

  CREATE TABLE IF NOT EXISTS power_zones (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    source_type TEXT NOT NULL DEFAULT 'city_grid',
    generator_id TEXT REFERENCES generators(id) ON DELETE SET NULL,
    capacity_kw REAL NOT NULL DEFAULT 0,
    current_load_kw REAL NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'powered',
    flags JSONB NOT NULL DEFAULT '{}'::jsonb
  );
  ALTER TABLE power_zones ADD COLUMN IF NOT EXISTS available_kw REAL NOT NULL DEFAULT 0;
  ALTER TABLE power_zones ADD COLUMN IF NOT EXISTS max_capacity_kw REAL NOT NULL DEFAULT 1000;

  CREATE TABLE IF NOT EXISTS world_clock (
    id INTEGER PRIMARY KEY DEFAULT 1,
    game_date DATE NOT NULL DEFAULT CURRENT_DATE,
    game_time_minutes INTEGER NOT NULL DEFAULT 480,
    day_of_week INTEGER NOT NULL DEFAULT 1,
    season TEXT NOT NULL DEFAULT 'spring',
    last_tick_30m TIMESTAMPTZ NOT NULL DEFAULT now(),
    last_tick_24h TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT world_clock_singleton CHECK (id = 1)
  );
  ALTER TABLE world_clock ADD COLUMN IF NOT EXISTS last_tick_1m TIMESTAMPTZ NOT NULL DEFAULT now();
  ALTER TABLE world_clock ADD COLUMN IF NOT EXISTS active_climate_profile_id TEXT;
  ALTER TABLE world_clock ADD COLUMN IF NOT EXISTS weather_override_active BOOLEAN NOT NULL DEFAULT FALSE;
  ALTER TABLE world_clock ADD COLUMN IF NOT EXISTS weather_override_backup JSONB;
  ALTER TABLE world_clock ADD COLUMN IF NOT EXISTS lightning_kills JSONB NOT NULL DEFAULT '[]';
  ALTER TABLE world_clock ADD COLUMN IF NOT EXISTS time_scale REAL NOT NULL DEFAULT 1;
  ALTER TABLE world_clock ADD COLUMN IF NOT EXISTS ground JSONB;

  CREATE TABLE IF NOT EXISTS climate_profiles (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    monthly_temp_c JSONB NOT NULL DEFAULT '[]',
    monthly_precip_chance JSONB NOT NULL DEFAULT '[]',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  ALTER TABLE climate_profiles ADD COLUMN IF NOT EXISTS monthly_wind_kph JSONB NOT NULL DEFAULT '[]';
  ALTER TABLE climate_profiles ADD COLUMN IF NOT EXISTS monthly_humidity JSONB NOT NULL DEFAULT '[]';

  CREATE TABLE IF NOT EXISTS weather_forecast (
    forecast_day INTEGER PRIMARY KEY,
    game_date DATE NOT NULL,
    weather_type TEXT NOT NULL,
    temp_c INTEGER NOT NULL,
    locked INTEGER NOT NULL DEFAULT 0
  );
  ALTER TABLE weather_forecast ADD COLUMN IF NOT EXISTS wind_kph INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE weather_forecast ADD COLUMN IF NOT EXISTS humidity_pct INTEGER NOT NULL DEFAULT 60;

  CREATE TABLE IF NOT EXISTS lighting_states (
    zone_id TEXT PRIMARY KEY,
    has_emergency_lighting INTEGER NOT NULL DEFAULT 0,
    artificial_light_level REAL NOT NULL DEFAULT 0,
    fixture_count INTEGER NOT NULL DEFAULT 0
  );
  ALTER TABLE lighting_states ADD COLUMN IF NOT EXISTS total_lumens INTEGER NOT NULL DEFAULT 0;

  -- ── Flag store + Script graphs (Phase 4: graph engine) ─────────────────────
  -- Flags are persisted conditional state read by Conditions in Dialogue,
  -- Scripts, and Quests. NOT the legacy 'flags' JSONB tag bag (see ADR-0003 /
  -- CONTEXT.md). Player-scoped flags key off the player; world flags are global.
  -- Values are stored as TEXT; numeric comparisons coerce at eval time.
  CREATE TABLE IF NOT EXISTS player_flags (
    player_id TEXT NOT NULL,
    flag_key TEXT NOT NULL,
    flag_value TEXT NOT NULL DEFAULT 'true',
    updated_at BIGINT DEFAULT EXTRACT(EPOCH FROM NOW()),
    PRIMARY KEY (player_id, flag_key)
  );
  -- The primary key leads with player_id, so a lookup by key alone (the wanted
  -- list, calendar reminders, auth tokens at boot) scanned the whole table.
  CREATE INDEX IF NOT EXISTS idx_player_flags_key ON player_flags(flag_key);
  CREATE TABLE IF NOT EXISTS world_flags (
    flag_key TEXT PRIMARY KEY,
    flag_value TEXT NOT NULL DEFAULT 'true',
    updated_at BIGINT DEFAULT EXTRACT(EPOCH FROM NOW())
  );

  -- ── Smartbar macros, following the account (docs/systems-macros.md) ────────
  -- Macros were localStorage-only and per-browser, so logging in on a phone or a
  -- second machine lost the whole bar. One row per player holding the WHOLE list,
  -- not one row per macro: the client has always treated it as a list (it is
  -- reorderable, and a macro can call another by label), and per-macro rows would
  -- buy per-macro conflict resolution nobody asked for at the price of syncing
  -- deletes and order.
  --
  -- NOT player_flags, deliberately. Flags are hydrated into an in-memory map at
  -- login that condition evaluation and hot paths read; a few KB of macro script
  -- per player is noise in there, and flag_value is TEXT with no shape.
  --
  -- updated_at is load-bearing rather than bookkeeping: it's the whole conflict
  -- story (last writer wins, compared against the client's own stamp), so a device
  -- that has been offline with newer macros pushes rather than being overwritten.
  --
  -- The FK is load-bearing too, same as player_achievements: it makes a write for
  -- a non-existent player a hard failure instead of an orphan row, which keeps the
  -- regress harness's fake player from accumulating junk on every run.
  CREATE TABLE IF NOT EXISTS player_macros (
    player_id TEXT PRIMARY KEY REFERENCES players(id) ON DELETE CASCADE,
    macros JSONB NOT NULL DEFAULT '[]'::jsonb,
    updated_at BIGINT NOT NULL DEFAULT EXTRACT(EPOCH FROM NOW())
  );

  -- ── The rest of the client's setup, following the account ─────────────────
  -- player_macros above shipped first and covers exactly one thing. Everything
  -- else a player configures in the client — triggers, aliases, timers, state
  -- rules, highlights, variables — had the same problem and wants the same
  -- answer, so this is the general version of that table: one row per player per
  -- CONFIG KEY, each holding a whole JSONB document.
  --
  -- Keyed rather than one-row-per-player-with-columns, because the set of things
  -- a client stores is going to keep growing and a column per feature means a
  -- schema change every time. Whole-document per key rather than a row per
  -- trigger, for the reason macros are one row: the client edits these as lists,
  -- and per-item rows would buy conflict resolution nobody asked for at the price
  -- of syncing deletes and order.
  --
  -- macros are DELIBERATELY NOT moved here. That table is deployed and working;
  -- migrating it would be churn against live rows for no behaviour a player can
  -- see. The client's sync layer treats both through one interface, so the split
  -- stops at this file.
  CREATE TABLE IF NOT EXISTS player_client_config (
    player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    config_key TEXT NOT NULL,
    payload JSONB NOT NULL DEFAULT '[]'::jsonb,
    updated_at BIGINT NOT NULL DEFAULT EXTRACT(EPOCH FROM NOW()),
    PRIMARY KEY (player_id, config_key)
  );

  -- ── Player↔NPC relationships (server/engine/relations.js) ─────────────────
  -- One row per (player, NPC) the player has actually MET — rows are created on
  -- first contact, never pre-seeded, so the row count is bounded by who you've
  -- talked to (tens), not by the NPC roster. That bound is what makes the whole
  -- set safe to hydrate into memory at login and answer every later read from
  -- the live player object with zero queries (docs/architecture.md read tiers).
  --
  -- "familiarity" is how well they know you (0..100, only ever grows through
  -- contact); "warmth" is how they feel about you (-100..100, signed). Both are
  -- REAL because decay is fractional and rounding it to int would let a slow
  -- decay never actually land. Decay is computed LAZILY from "last_seen_at" at
  -- hydrate time — there's deliberately no sweep tick, so an offline player
  -- costs nothing and comes back to a cast that has correctly cooled.
  --
  -- FK to players CASCADE, same as player_achievements: a write for a
  -- non-existent player is a hard failure rather than an orphan row, which is
  -- what keeps the regress harness's fake player from accumulating junk.
  -- npc_id is deliberately NOT an FK — content is re-imported and NPC rows come
  -- and go; a stale relation to a deleted NPC is harmless and simply never read.
  CREATE TABLE IF NOT EXISTS player_npc_relations (
    player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    npc_id TEXT NOT NULL,
    familiarity REAL NOT NULL DEFAULT 0,
    warmth REAL NOT NULL DEFAULT 0,
    met_at BIGINT DEFAULT EXTRACT(EPOCH FROM NOW()),
    last_seen_at BIGINT DEFAULT EXTRACT(EPOCH FROM NOW()),
    PRIMARY KEY (player_id, npc_id)
  );
  CREATE INDEX IF NOT EXISTS idx_pnr_player ON player_npc_relations(player_id);

  -- ── Mastery: the Long Watch's third path (plugins/mastery) ────────────────
  -- Per-player RUNTIME state. Deliberately NOT in the content registry, and it
  -- must never export — the same rule player_npc_relations and player_augments
  -- follow.
  --
  -- "player_reads" is what a fighter has learned about a KIND of opponent. Keyed
  -- by ARCHETYPE (an enemy template id, an npc id, or the single literal 'pvp'),
  -- never by spawn instance, because the entire point of Read is that it
  -- survives the kill: fight four hundred dogs and you have one row, not four
  -- hundred. That bound is what makes the set safe to hydrate at login and
  -- answer every later read from memory with zero queries.
  --
  -- familiarity is REAL because decay is fractional — rounding it to int would
  -- let a slow decay never actually land. Decay is computed LAZILY from
  -- "last_seen_at" at hydrate time; there's no sweep tick, so an offline player
  -- costs nothing and comes back correctly rusty.
  CREATE TABLE IF NOT EXISTS player_reads (
    player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    archetype TEXT NOT NULL,
    familiarity REAL NOT NULL DEFAULT 0,
    exploits JSONB NOT NULL DEFAULT '[]'::jsonb,
    last_seen_at BIGINT DEFAULT EXTRACT(EPOCH FROM NOW()),
    PRIMARY KEY (player_id, archetype)
  );
  CREATE INDEX IF NOT EXISTS idx_preads_player ON player_reads(player_id);

  -- "player_disciplines" is the eight trainable disciplines, 0..100 each.
  --
  -- "rank" is stored RAW and the purity cap is applied on READ (plugins/mastery
  -- purity.js). That split is a correctness invariant, not a convenience:
  -- installing chrome lowers what your discipline can REACH, and baking the
  -- reduction into the stored number would make it unrecoverable the moment the
  -- chrome came out. Same reasoning as mutation expression never being folded
  -- into players.stat_* — see docs/systems-mutations.md.
  -- "player_purity" is the STAIN. Pulling chrome out or having a mutation
  -- treated doesn't hand your ceiling straight back — the body remembers what
  -- was done to it, and it takes time to stop remembering. Without this, chrome
  -- is rentable: install it for the fight, have it cut out before training, and
  -- the whole flesh-vs-machine-vs-discipline choice costs nothing.
  --
  -- One decaying scalar and the moment it was last set. Decay is LAZY — computed
  -- on read against "updated_at", renormalised in memory, and only written back
  -- when it has moved materially. There's no tick, so an offline player costs
  -- nothing and comes back correspondingly cleaner.
  CREATE TABLE IF NOT EXISTS player_purity (
    player_id TEXT PRIMARY KEY REFERENCES players(id) ON DELETE CASCADE,
    load REAL NOT NULL DEFAULT 0,   -- effective modification load, stain included
    updated_at BIGINT DEFAULT EXTRACT(EPOCH FROM NOW())
  );

  CREATE TABLE IF NOT EXISTS player_disciplines (
    player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    discipline TEXT NOT NULL,   -- body|movement|senses|mind|combat|pain|breath|will
    rank REAL NOT NULL DEFAULT 0,
    taught_by TEXT,             -- npc id of the instructor who opened it; not an FK (content comes and goes)
    updated_at BIGINT DEFAULT EXTRACT(EPOCH FROM NOW()),
    PRIMARY KEY (player_id, discipline)
  );

  -- ── Tape rentals (plugins/videostore) ─────────────────────────────────────
  -- One row per tape taken off a rental wall. Per-player runtime state, so it is
  -- deliberately NOT in the content registry and never exports.
  --
  -- The dates are GAME-DAY INDICES (server/engine/zone-filth.js gameDayIndex), not
  -- timestamps, and by design the late fee is DERIVED on read from
  -- (today - due_day), so nothing ticks, nothing accrues in the background, and a
  -- server that was off for a week doesn't owe anybody a catch-up pass. The same
  -- reasoning as the corps rackets' fearNow().
  --
  -- \`debt\` is the one piece of state that must persist: a fee the borrower could
  -- not pay when they brought the tape back. An open row (returned_day IS NULL) or
  -- any unpaid debt is what closes the wall to them.
  --
  -- FK to players CASCADE for the same reason player_achievements has one — a write
  -- for a non-existent player must fail loudly rather than orphan. item_id and
  -- furniture_id are deliberately NOT FKs: content is re-imported and those rows come
  -- and go, and a rental against a tape that no longer exists is still a debt.
  CREATE TABLE IF NOT EXISTS tape_rentals (
    id TEXT PRIMARY KEY,
    player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    item_id TEXT NOT NULL,
    furniture_id TEXT NOT NULL,
    taken_day INTEGER NOT NULL,
    due_day INTEGER NOT NULL,
    returned_day INTEGER,
    debt INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX IF NOT EXISTS idx_tape_rentals_open
    ON tape_rentals (player_id) WHERE returned_day IS NULL;
  CREATE INDEX IF NOT EXISTS idx_tape_rentals_debt
    ON tape_rentals (player_id) WHERE debt > 0;
  CREATE INDEX IF NOT EXISTS idx_tape_rentals_out
    ON tape_rentals (furniture_id, item_id) WHERE returned_day IS NULL;

  -- ── Accolades (plugins/accolades) ─────────────────────────────────────────
  -- One row per (player, entry) the moment an entry is first observed. The
  -- composite PK is the whole unlock guard: a re-trigger is an ON CONFLICT DO
  -- NOTHING no-op, which is what caps the system's lifetime XP grant at one per
  -- entry. entry_key references the in-plugin catalog (plugins/accolades/catalog.js),
  -- deliberately NOT a table — each entry is welded to a code trigger, so there
  -- is nothing here for anyone to author. Progress counters live in player_flags
  -- under 'rec_*'; this table holds only the durable "it happened" facts.
  -- The FK is load-bearing beyond tidiness: it makes a write against a
  -- non-existent player a hard failure rather than an orphan row, which is what
  -- keeps the regress harness's fake player (no players row) from accumulating
  -- junk entries on every run — the same guard player_skills relies on. CASCADE
  -- so deleting a character takes their file with them.
  CREATE TABLE IF NOT EXISTS player_achievements (
    player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    entry_key TEXT NOT NULL,
    unlocked_at BIGINT DEFAULT EXTRACT(EPOCH FROM NOW()),
    PRIMARY KEY (player_id, entry_key)
  );
  CREATE INDEX IF NOT EXISTS idx_player_achievements_player
    ON player_achievements (player_id, unlocked_at DESC);

  -- ── Wardrobe outfits (plugins/wardrobe) ───────────────────────────────────
  -- A saved look: an ordered list of ITEM TEMPLATE ids (not inventory row ids),
  -- so an outfit survives the piece being stowed, re-bought, or replaced by an
  -- identical one. Scoped to the wardrobe furniture it was composed in — your
  -- apartment's wardrobe and a hotel's are separate closets, which is also why
  -- there's no FK on furniture_id: a demolished wardrobe simply orphans rows
  -- nothing reads. The composite PK is the rename/overwrite guard.
  CREATE TABLE IF NOT EXISTS player_outfits (
    player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    furniture_id TEXT NOT NULL,
    name TEXT NOT NULL,
    item_ids JSONB NOT NULL DEFAULT '[]',
    created_at BIGINT DEFAULT EXTRACT(EPOCH FROM NOW()),
    PRIMARY KEY (player_id, furniture_id, name)
  );

  -- Reusable Script graph assets. The 'graph' JSONB is the exact node format the
  -- shared graph runtime (server/engine/graph.js) executes — hand-authorable, and
  -- edited by the devpanel node editor. Dialogue stays on npcs.dialogue_tree; both
  -- run through the same engine.
  CREATE TABLE IF NOT EXISTS scripts (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT,
    graph JSONB NOT NULL DEFAULT '{}',
    updated_at BIGINT DEFAULT EXTRACT(EPOCH FROM NOW())
  );

  -- Event → Script bindings (server/engine/script-triggers.js). One row means
  -- "when this bus event fires and these filters pass, run that script graph".
  -- Authored content: the engine ships the channel, never a binding.
  --   event             — an events.js name (zone.entered, item.equipped, …)
  --   zone_id           — optional zone filter; NULL = anywhere
  --   conditions        — flag-condition array, ANDed (see engine/flags.js)
  --   cooldown_seconds  — per-player (per-world if no actor) re-fire floor
  --   chance            — 0..1 roll, checked before conditions
  --   once              — 1 = fire at most once per player (player-flag guard)
  --   params            — bag interpolated into the graph's \${tokens}; this is
  --                       what lets one authored graph serve many instances
  --                       (one "venue regular" script, one row per bar)
  CREATE TABLE IF NOT EXISTS script_triggers (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT DEFAULT '',
    event TEXT NOT NULL,
    script_id TEXT NOT NULL,
    zone_id TEXT,
    conditions JSONB NOT NULL DEFAULT '[]',
    params JSONB NOT NULL DEFAULT '{}',
    cooldown_seconds INTEGER NOT NULL DEFAULT 0,
    chance REAL NOT NULL DEFAULT 1,
    once INTEGER NOT NULL DEFAULT 0,
    enabled INTEGER NOT NULL DEFAULT 1,
    updated_at BIGINT DEFAULT EXTRACT(EPOCH FROM NOW())
  );
  ALTER TABLE script_triggers ADD COLUMN IF NOT EXISTS params JSONB NOT NULL DEFAULT '{}';

  -- Unrest incidents (plugins/unrest). One row is a THING THAT CAN HAPPEN in a
  -- city block, not a thing that's happening: the live staging is RAM only and
  -- deliberately never persisted, because a "checkpoint here" row that outlives
  -- its teardown is a permanent checkpoint nobody authored.
  --   writes       — the role that stages it, 'grip' (the authority) or 'heat'
  --                  (the resident insurgency). Never an org id: role is the
  --                  authored knob and a third order needs no code.
  --   min_band     — the lowest cell band this may stage at (watchful/tense/flashpoint)
  --   stage        — ordered list of {do, ...} steps; see plugins/unrest/incidents.js
  --                  for the vocabulary. An unregistered \`do\` FAILS regress.
  --   duration_min — how long the staging stands before teardown
  --   cooldown_min — per cell, how long before this same incident may return
  CREATE TABLE IF NOT EXISTS incidents (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT DEFAULT '',
    writes TEXT NOT NULL DEFAULT 'heat',
    min_band TEXT NOT NULL DEFAULT 'watchful',
    weight INTEGER NOT NULL DEFAULT 10,
    duration_min INTEGER NOT NULL DEFAULT 60,
    cooldown_min INTEGER NOT NULL DEFAULT 240,
    stage JSONB NOT NULL DEFAULT '[]',
    flags JSONB NOT NULL DEFAULT '{}',
    enabled INTEGER NOT NULL DEFAULT 1,
    updated_at BIGINT DEFAULT EXTRACT(EPOCH FROM NOW())
  );

  -- Pending long wait-node continuations (server/engine/graph.js). A short wait is
  -- a bare setTimeout; anything at or past GRAPH_DURABLE_WAIT_S is parked here so
  -- a restart doesn't eat it, which is what makes a multi-day consequence
  -- authorable. RUNTIME state — accumulated at play time, never authored, never
  -- shipped. Rows are deleted the moment they run.
  --   player_id NULL = an actorless wait (world-scope work); runs when due.
  --   Otherwise the row waits for that player to be online, so a consequence
  --   lands where they can see it instead of firing into an empty socket.
  CREATE TABLE IF NOT EXISTS script_waits (
    id TEXT PRIMARY KEY,
    script_id TEXT,
    graph JSONB NOT NULL,
    node_id TEXT NOT NULL,
    player_id TEXT,
    params JSONB NOT NULL DEFAULT '{}',
    due_at BIGINT NOT NULL,
    created_at BIGINT DEFAULT EXTRACT(EPOCH FROM NOW())
  );
  CREATE INDEX IF NOT EXISTS idx_script_waits_due ON script_waits (due_at);

  -- ── Quests (Phase 5: quest plugin) ─────────────────────────────────────────
  -- A Quest is a goal whose objectives advance by the quest plugin subscribing to
  -- Events (enemy.killed, item.given, zone.entered) — the give/kill/move code never
  -- references quests (CONTEXT.md). 'objectives' is a JSONB array of
  --   { type: 'kill'|'give'|'visit', target?, item_id?, zone?, count?, desc }
  -- and 'rewards' is { credits?, items?:[{item_id,quantity}], flags?:[{scope,flag,value}] }.
  -- Story Map lanes (dev panel, panels/story-map.js). A lane frames quests and
  -- NPCs in the order a player meets them; it carries no game logic, and
  -- nothing in the game reads it. nodes is [{ ref, x }]: ref a quest or NPC id,
  -- x its column. An NPC may appear in several lanes.
  CREATE TABLE IF NOT EXISTS storylines (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    color TEXT NOT NULL DEFAULT '#c9a227',
    sort_order INTEGER NOT NULL DEFAULT 0,
    collapsed BOOLEAN NOT NULL DEFAULT false,
    nodes JSONB NOT NULL DEFAULT '[]',
    notes TEXT NOT NULL DEFAULT ''
  );

  CREATE TABLE IF NOT EXISTS quests (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT DEFAULT '',
    objectives JSONB NOT NULL DEFAULT '[]',
    rewards JSONB NOT NULL DEFAULT '{}',
    repeatable INTEGER NOT NULL DEFAULT 0,
    updated_at BIGINT DEFAULT EXTRACT(EPOCH FROM NOW())
  );
  -- quest_type: 'standard' (hand-authored quests, incl. jobboard postings — a
  -- jobboard just pools ordinary quest ids) | 'flight_template' (an authored
  -- pilot-contract archetype) | 'flight' (a generated, non-repeatable contract
  -- instance). 'meta' carries type-specific config/state that doesn't fit
  -- objectives/rewards (route rules for templates; origin/dest/weight/risk/
  -- deadline/bound-aircraft for instances).
  ALTER TABLE quests ADD COLUMN IF NOT EXISTS quest_type TEXT NOT NULL DEFAULT 'standard';
  ALTER TABLE quests ADD COLUMN IF NOT EXISTS meta JSONB NOT NULL DEFAULT '{}';
  -- 'fail_on' is the mirror of 'objectives': a list of the SAME condition shapes,
  -- but each one BLOWS THE QUEST rather than advancing it. Evaluated by the same
  -- predicates against the same events, so every objective type is usable as a
  -- failure trigger for free. Two shapes are failure-only and have no objective
  -- counterpart: { type:'timeout', count:<seconds> } (measured from started_at,
  -- checked lazily — see the quests plugin) and { type:'escort_lost', target }.
  -- Empty by default, which is every quest that existed before failure did.
  ALTER TABLE quests ADD COLUMN IF NOT EXISTS fail_on JSONB NOT NULL DEFAULT '[]';
  -- 'penalties' is to failure what 'rewards' is to turn-in, and the same shape
  -- minus items: { credits?, rep?:[{ideology,delta}], flags?:[{scope,flag,value}] }.
  -- Credits are stated POSITIVE and taken (never pushing the player below zero).
  -- Deliberately no item confiscation: the package being gone is usually WHY the
  -- quest failed, so taking it's a no-op that reads like a bug.
  ALTER TABLE quests ADD COLUMN IF NOT EXISTS penalties JSONB NOT NULL DEFAULT '{}';
  -- What happens NEXT. Both are { start_quest: <quest_id> } or NULL, dispatched
  -- through the ordinary START_QUEST action: 'on_fail' when the quest blows,
  -- 'on_turn_in' when it's handed in. The interesting answer to a failure is
  -- usually the cleanup job rather than a fine, and stating that here retires the
  -- hand-written flag chains that used to link a quest to its sequel. A follow-up
  -- already live on that player is refused, so a pair naming each other can't spin.
  -- Endings. 'resolutions' is a list of [{ id, when, rewards }]: TURN_IN pays the
  -- first whose 'when' condition passes (the ordinary 'rewards' is the fallback),
  -- so a quest can be finished more than one way — the crossover in the faction
  -- arc ladder, where the order you were sent against makes you a counter-offer,
  -- is exactly this and used to need two quests joined by hand-written flags.
  -- 'when' is an ordinary condition object, evaluated by server/engine/flags.js
  -- evalCondition, so every shape dialogue gating already understands works here.
  ALTER TABLE quests ADD COLUMN IF NOT EXISTS resolutions JSONB NOT NULL DEFAULT '[]';
  ALTER TABLE quests ADD COLUMN IF NOT EXISTS on_fail JSONB;
  ALTER TABLE quests ADD COLUMN IF NOT EXISTS on_turn_in JSONB;
  -- Quests this one permanently closes when it's TAKEN: taking the Null contract
  -- shuts the Watch's. Applied as a player flag per blocked id (quest_blocked_<id>),
  -- so dialogue can gate on it through the ordinary Flag mechanism and no new
  -- player_quests status was needed. Empty for almost every quest, deliberately —
  -- blocking is permanent by construction and must be asked for.
  ALTER TABLE quests ADD COLUMN IF NOT EXISTS blocks JSONB NOT NULL DEFAULT '[]';
  -- When this quest is on offer at all: { when: <condition>, hours: [from, to] }.
  -- 'hours' is an in-world window and may wrap midnight. NULL means always, which
  -- is every quest that shipped before this and most that will after — a board
  -- whose whole list is conditional is a board nobody can plan around.
  ALTER TABLE quests ADD COLUMN IF NOT EXISTS available JSONB;

  -- Per-player quest state. 'progress' is an integer array index-aligned to the
  -- quest's objectives. status: active → completed (all objectives met) → turned_in
  -- → (or) abandoned (player bailed — e.g. jettisoned a flight contract's cargo)
  -- → (or) failed (a quests.fail_on condition fired, or its timeout elapsed).
  CREATE TABLE IF NOT EXISTS player_quests (
    player_id TEXT NOT NULL,
    quest_id TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'active',
    progress JSONB NOT NULL DEFAULT '[]',
    started_at BIGINT DEFAULT EXTRACT(EPOCH FROM NOW()),
    updated_at BIGINT DEFAULT EXTRACT(EPOCH FROM NOW()),
    PRIMARY KEY (player_id, quest_id)
  );
  -- 'progress' is index-aligned to the quest's objectives, which silently breaks
  -- when a live quest is EDITED: reorder or delete an objective in the devpanel and
  -- every holder's counters now point at the wrong ones, with no error anywhere.
  -- 'progress_keys' records the objective ids that the array was built against, so
  -- progress can be re-keyed by id on read instead of trusting position. NULL means
  -- a row from before this existed — treated as index-aligned and adopted as-is.
  ALTER TABLE player_quests ADD COLUMN IF NOT EXISTS progress_keys JSONB;
  -- Row ids of the ground items a 'retrieve' objective auto-spawned for THIS player,
  -- so abandoning or failing the quest can take them back out of the world. Without
  -- it, taking and dropping a retrieve quest repeatedly litters the zone forever.
  ALTER TABLE player_quests ADD COLUMN IF NOT EXISTS spawned JSONB NOT NULL DEFAULT '[]';
  -- Rolled targets, index-aligned to the quest's objectives: [{}, {target}, {zone}].
  -- An objective may author a SELECTOR ('@any_of:[a,b]') instead of a fixed target;
  -- it's resolved once when the quest is taken and frozen here, so the same gig is
  -- not byte-identical for every player and every rotation. Empty for the ordinary
  -- case, which is what keeps the read cost at zero for quests that roll nothing.
  ALTER TABLE player_quests ADD COLUMN IF NOT EXISTS targets JSONB NOT NULL DEFAULT '[]';
  -- Which of the quest's resolutions was paid, recorded rather than re-derived:
  -- later content needs to ask which way this player went, and re-evaluating the
  -- condition afterwards answers a different question, since the flag it read may
  -- have changed since. NULL means the quest had one ending, like most of them.
  ALTER TABLE player_quests ADD COLUMN IF NOT EXISTS resolution TEXT;

  -- Job board: a devpanel-authored pool of repeatable "gig" quests surfaced in a
  -- zone as legal early-money work. The board row holds only config (which quests
  -- are eligible, how many rotate, how often). The live rotation snapshot lives in
  -- a world_flag (jobboard_rot_<id>) so it re-rolls on a cadence without a boot tick.
  -- The city net (plugins/citynet): a bulletin board you dial, or a computer's own drive.
  -- kind is 'board' or 'drive'; number is the board's phone number; data holds its
  -- welcome, boards, posts and files (a drive's password and hint too). Read off
  -- content/net_nodes at boot, never queried in play.
  CREATE TABLE IF NOT EXISTS net_nodes (
    id TEXT PRIMARY KEY,
    kind TEXT NOT NULL DEFAULT 'board',
    number TEXT,
    name TEXT NOT NULL DEFAULT '',
    data JSONB NOT NULL DEFAULT '{}'
  );

  -- The city net's players (plugins/citynet, phase 2). A handle is a player's one name
  -- on the net, lower-cased in the key so two can't differ only by case. Posts and mail
  -- are per node. Posts are cached per node at its first dial and written through; a
  -- player's mail on a node is read once when they connect.
  CREATE TABLE IF NOT EXISTS net_handles (
    handle TEXT PRIMARY KEY,
    shown TEXT NOT NULL,
    player_id TEXT NOT NULL UNIQUE REFERENCES players(id) ON DELETE CASCADE,
    pass_hash TEXT,
    created_at BIGINT NOT NULL DEFAULT EXTRACT(EPOCH FROM NOW())
  );
  -- the password the board asks for at logon (scrypt, salted; plugins/citynet)
  ALTER TABLE net_handles ADD COLUMN IF NOT EXISTS pass_hash TEXT;
  CREATE TABLE IF NOT EXISTS net_posts (
    id BIGSERIAL PRIMARY KEY,
    node_id TEXT NOT NULL,
    board TEXT NOT NULL,
    player_id TEXT REFERENCES players(id) ON DELETE SET NULL,
    handle TEXT NOT NULL,
    subject TEXT NOT NULL,
    body TEXT NOT NULL,
    created_at BIGINT NOT NULL DEFAULT EXTRACT(EPOCH FROM NOW())
  );
  CREATE INDEX IF NOT EXISTS idx_net_posts_node ON net_posts(node_id, created_at);
  CREATE TABLE IF NOT EXISTS net_mail (
    id BIGSERIAL PRIMARY KEY,
    node_id TEXT NOT NULL,
    to_player TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    to_handle TEXT NOT NULL,
    from_handle TEXT NOT NULL,
    subject TEXT NOT NULL,
    body TEXT NOT NULL,
    is_read BOOLEAN NOT NULL DEFAULT FALSE,
    created_at BIGINT NOT NULL DEFAULT EXTRACT(EPOCH FROM NOW())
  );
  CREATE INDEX IF NOT EXISTS idx_net_mail_to ON net_mail(to_player, node_id, created_at);

  CREATE TABLE IF NOT EXISTS job_boards (
    id TEXT PRIMARY KEY,
    zone_id TEXT NOT NULL,
    name TEXT NOT NULL DEFAULT 'Job Board',
    description TEXT DEFAULT '',
    quest_pool JSONB NOT NULL DEFAULT '[]',
    rotation_size INTEGER NOT NULL DEFAULT 3,
    rotation_period BIGINT NOT NULL DEFAULT 21600,
    updated_at BIGINT DEFAULT EXTRACT(EPOCH FROM NOW())
  );

  -- Tablet OS (Phase 1): 'category' groups quests for the Quests app's list view
  -- (Job Board / Pilot Contracts / Main Story / ...) — distinct from quest_type,
  -- which is mechanical (standard vs. flight_template vs. flight instance). Falls
  -- back to a sensible default per quest_type at read time when unset on older rows.
  ALTER TABLE quests ADD COLUMN IF NOT EXISTS category TEXT;
  -- Single tracked quest, surfaced by the Tablet Quests app's "Track" button —
  -- driving the existing gps_route push (plugins/quests routeToObjective).
  ALTER TABLE players ADD COLUMN IF NOT EXISTS tracked_quest_id TEXT;

  -- Tablet OS Bank app: the banking ledger. It began as a display-only history
  -- for the app's Transaction History screen, but it's now LOAD-BEARING: the
  -- ATM's 24-hour rolling allowance is computed by summing this table, so a
  -- machine transaction that fails to log here is a transaction that never
  -- counted against the limit. Written from the ATM plugin and the Tablet Bank
  -- app, both through logBankTx().
  --
  -- network_id scopes the allowance. It's the atm_networks id for a linked
  -- terminal, "atm:<furniture id>" for an unlinked one, and NULL for anything
  -- that deliberately doesn't consume an allowance (teller counters, remote
  -- tablet transfers) — the window SUM filters on an equality, so NULLs are
  -- excluded for free. Deliberately NOT a foreign key: the unlinked-terminal
  -- key has no row to point at.
  CREATE TABLE IF NOT EXISTS bank_transactions (
    id BIGSERIAL PRIMARY KEY,
    player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    type TEXT NOT NULL,
    amount INTEGER NOT NULL,
    balance_after INTEGER NOT NULL,
    created_at BIGINT NOT NULL DEFAULT EXTRACT(EPOCH FROM NOW())
  );
  ALTER TABLE bank_transactions ADD COLUMN IF NOT EXISTS network_id TEXT;
  CREATE INDEX IF NOT EXISTS idx_bank_transactions_player ON bank_transactions(player_id, created_at DESC);
  -- The allowance query: one player, one network, one type, last 24h.
  CREATE INDEX IF NOT EXISTS idx_bank_transactions_window ON bank_transactions(player_id, network_id, type, created_at DESC);

  -- Channel chat history (arcnet etc). Runtime data: schema is exported, rows are not.
  -- Only the most recent messages per channel are retained; older rows are pruned.
  CREATE TABLE IF NOT EXISTS channel_messages (
    id         BIGSERIAL PRIMARY KEY,
    channel_id TEXT NOT NULL,
    from_handle TEXT NOT NULL,
    message    TEXT NOT NULL,
    created_at BIGINT NOT NULL DEFAULT EXTRACT(EPOCH FROM NOW())
  );
  CREATE INDEX IF NOT EXISTS idx_channel_messages_channel ON channel_messages(channel_id, id);

  -- Server activity log (connects, disconnects, deaths, kicks). Capped at 500 rows.
  CREATE TABLE IF NOT EXISTS server_activity_log (
    id         BIGSERIAL PRIMARY KEY,
    event_type TEXT NOT NULL,
    handle     TEXT NOT NULL,
    admin_handle TEXT,
    detail     TEXT,
    occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );
  ALTER TABLE server_activity_log ADD COLUMN IF NOT EXISTS detail TEXT;
  CREATE INDEX IF NOT EXISTS idx_server_activity_log_time ON server_activity_log(occurred_at DESC);

  -- Player count history (sampled every minute, kept for 7 days)
  CREATE TABLE IF NOT EXISTS player_count_log (
    id          BIGSERIAL PRIMARY KEY,
    recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    count       INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_player_count_log_time ON player_count_log(recorded_at DESC);

  -- What links one person's characters (engine/same-person.js): a mark per
  -- character, kind and key, counted up on each login. kind is device, email or
  -- addr; key is a keyed hash, never the value. device and email link
  -- characters; addr is kept for staff to read and links nothing.
  CREATE TABLE IF NOT EXISTS player_links (
    player_id  TEXT NOT NULL,
    kind       TEXT NOT NULL,
    key        TEXT NOT NULL,
    first_seen BIGINT NOT NULL,
    last_seen  BIGINT NOT NULL,
    logins     INTEGER NOT NULL DEFAULT 1,
    PRIMARY KEY (player_id, kind, key)
  );
  CREATE INDEX IF NOT EXISTS idx_player_links_key ON player_links(kind, key);

  -- Neon free-tier usage history. Snapshotted ~daily (only while players are
  -- online, so logging never wakes a suspended compute) to give a trend line
  -- the Neon console won't retain on the free plan: total DB size over time,
  -- plus the biggest tables so you can see what's growing.
  CREATE TABLE IF NOT EXISTS neon_usage_log (
    id          BIGSERIAL PRIMARY KEY,
    captured_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    db_bytes    BIGINT NOT NULL,
    top_tables  JSONB NOT NULL DEFAULT '[]'::jsonb
  );
  CREATE INDEX IF NOT EXISTS idx_neon_usage_log_time ON neon_usage_log(captured_at DESC);

  -- Boot pack: a big boot read kept compressed, so a cold start doesn't pull the rows
  -- over the wire again while they still match. See server/models/boot-pack.js.
  -- payload is base64 text because pg sends BYTEA as hex, at double the size.
  CREATE TABLE IF NOT EXISTS boot_pack (
    key         TEXT PRIMARY KEY,
    fingerprint TEXT NOT NULL,
    format      TEXT NOT NULL,
    payload     TEXT NOT NULL,
    raw_bytes   BIGINT NOT NULL,
    packed_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );

  -- Dev Log: team heads-ups / important changes shown at check-in.
  -- kind: change | heads-up | action-required (the last needs an action, e.g. restart/migration).
  CREATE TABLE IF NOT EXISTS dev_notes (
    id         BIGSERIAL PRIMARY KEY,
    author     TEXT NOT NULL,
    title      TEXT NOT NULL,
    body       TEXT DEFAULT '',
    kind       TEXT NOT NULL DEFAULT 'change',
    resolved   BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );
  CREATE INDEX IF NOT EXISTS idx_dev_notes_time ON dev_notes(created_at DESC);

  -- Maps a git author identity (lowercased author email, or 'name:<name>' when
  -- no email) to an admin account, so the Dev Log shows handles (Cyd) instead of
  -- raw git names (HaveAGreatDave).
  CREATE TABLE IF NOT EXISTS dev_identities (
    git_key    TEXT PRIMARY KEY,
    git_name   TEXT,
    player_id  TEXT REFERENCES players(id) ON DELETE CASCADE,
    handle     TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );

  -- Synced git commit history, so the Dev Log works on hosts whose checkout is
  -- shallow or absent (populated by scripts/sync-commits.js from a full repo).
  CREATE TABLE IF NOT EXISTS dev_commits (
    hash          TEXT PRIMARY KEY,
    author_name   TEXT NOT NULL,
    author_email  TEXT DEFAULT '',
    author_key    TEXT NOT NULL,
    authored_at   TIMESTAMPTZ NOT NULL,
    subject       TEXT DEFAULT '',
    files_changed INTEGER DEFAULT 0,
    lines_added   INTEGER DEFAULT 0,
    lines_deleted INTEGER DEFAULT 0,
    core_lines    INTEGER DEFAULT 0,
    core_files    JSONB DEFAULT '[]'
  );
  CREATE INDEX IF NOT EXISTS idx_dev_commits_time ON dev_commits(authored_at DESC);
  CREATE INDEX IF NOT EXISTS idx_dev_commits_author ON dev_commits(author_key);

  -- Kill / death counters
  ALTER TABLE players ADD COLUMN IF NOT EXISTS mob_kills INTEGER DEFAULT 0;
  ALTER TABLE players ADD COLUMN IF NOT EXISTS player_kills INTEGER DEFAULT 0;
  ALTER TABLE players ADD COLUMN IF NOT EXISTS deaths INTEGER DEFAULT 0;

  -- ── Broadcast system ────────────────────────────────────────────────────────
  -- Reusable media content assets (scripted shows, recorded footage, news templates).
  -- playback_mode: scripted | dynamic_news | live_camera | recorded
  -- messages: [{ text: '...' }, ...] — delivered sequentially at message_interval.
  -- override_duration: if set, supersedes (message_count × message_interval).
  CREATE TABLE IF NOT EXISTS media_broadcasts (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT DEFAULT '',
    category TEXT DEFAULT 'general',
    tags JSONB DEFAULT '[]',
    playback_mode TEXT DEFAULT 'scripted',
    messages JSONB DEFAULT '[]',
    message_interval REAL DEFAULT 5,
    override_duration REAL,
    loop INTEGER DEFAULT 0,
    enabled INTEGER DEFAULT 1,
    created_by TEXT,
    updated_at BIGINT DEFAULT EXTRACT(EPOCH FROM NOW()),
    broadcast_graph JSONB
  );
  ALTER TABLE media_broadcasts ADD COLUMN IF NOT EXISTS broadcast_graph JSONB;

  -- Broadcast channels (TV/radio stations). Devices tune to a channel number.
  -- channel_type: playlist | news | mixed | live | emergency
  -- idle_broadcast_id: played when no playlist item covers the current time.
  -- news_categories: JSONB array of category strings the channel covers.
  CREATE TABLE IF NOT EXISTS media_channels (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    number INTEGER UNIQUE,
    description TEXT DEFAULT '',
    enabled INTEGER DEFAULT 1,
    loop_playlist INTEGER DEFAULT 1,
    priority INTEGER DEFAULT 0,
    channel_type TEXT DEFAULT 'playlist',
    idle_broadcast_id TEXT REFERENCES media_broadcasts(id),
    news_categories JSONB DEFAULT '[]',
    updated_at BIGINT DEFAULT EXTRACT(EPOCH FROM NOW())
  );

  -- Physical deck/player units bound to a channel (cassette-driven TVs, etc.).
  CREATE TABLE IF NOT EXISTS media_deck_units (
    id TEXT PRIMARY KEY,
    channel_id TEXT NOT NULL REFERENCES media_channels(id),
    active_cassette_item_id TEXT,
    light_state TEXT NOT NULL DEFAULT 'red'
  );
  CREATE INDEX IF NOT EXISTS idx_media_deck_units_channel ON media_deck_units(channel_id);

  -- Playlist timeline items. start_time is seconds from the start of the loop.
  -- duration_override replaces the broadcast's calculated duration for this slot.
  CREATE TABLE IF NOT EXISTS media_channel_playlist (
    id TEXT PRIMARY KEY,
    channel_id TEXT NOT NULL REFERENCES media_channels(id) ON DELETE CASCADE,
    broadcast_id TEXT REFERENCES media_broadcasts(id) ON DELETE CASCADE,
    start_time INTEGER NOT NULL DEFAULT 0,
    duration_override REAL,
    priority INTEGER DEFAULT 0,
    conditions JSONB DEFAULT '[]'
  );

  -- Camera placement and state. Cameras are independent of channels; channels
  -- reference cameras for live/recorded feeds.
  -- recording_buffer: [{ ts, text }, ...] capped at storage_limit entries.
  CREATE TABLE IF NOT EXISTS media_cameras (
    id TEXT PRIMARY KEY,
    zone_id TEXT REFERENCES zones(id),
    direction TEXT DEFAULT 'north',
    is_powered INTEGER DEFAULT 1,
    is_recording INTEGER DEFAULT 0,
    is_streaming INTEGER DEFAULT 0,
    streaming_channel_id TEXT REFERENCES media_channels(id),
    recording_buffer JSONB DEFAULT '[]',
    storage_limit INTEGER DEFAULT 200,
    permissions TEXT DEFAULT 'public',
    flags JSONB DEFAULT '{}'
  );
  ALTER TABLE media_cameras ADD COLUMN IF NOT EXISTS is_damaged INTEGER DEFAULT 0;

  CREATE INDEX IF NOT EXISTS idx_media_playlist_channel ON media_channel_playlist(channel_id, start_time);
  CREATE INDEX IF NOT EXISTS idx_media_cameras_zone ON media_cameras(zone_id);

  -- TV presentation themes. CSS variable overrides applied to the in-game TV panel.
  -- preset: named style preset for special CSS effects (corporate|crt|emergency|security|pirate).
  -- Individual color fields override the matching CSS variable; blank = use CSS default.
  -- scanlines: 0 = off, 1 = subtle (default), 2 = heavy.
  CREATE TABLE IF NOT EXISTS media_themes (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT DEFAULT '',
    preset TEXT DEFAULT 'corporate',
    bg_color TEXT DEFAULT '',
    border_color TEXT DEFAULT '',
    text_color TEXT DEFAULT '',
    header_color TEXT DEFAULT '',
    accent_color TEXT DEFAULT '',
    live_color TEXT DEFAULT '',
    ticker_color TEXT DEFAULT '',
    scanlines INTEGER DEFAULT 1,
    flags JSONB DEFAULT '{}',
    created_at BIGINT DEFAULT EXTRACT(EPOCH FROM NOW()),
    updated_at BIGINT DEFAULT EXTRACT(EPOCH FROM NOW())
  );
  ALTER TABLE media_channels ADD COLUMN IF NOT EXISTS theme_id TEXT REFERENCES media_themes(id);
  ALTER TABLE media_channels ADD COLUMN IF NOT EXISTS station_name TEXT DEFAULT '';
  ALTER TABLE media_channels ADD COLUMN IF NOT EXISTS schedule_mode TEXT DEFAULT 'loop';
  ALTER TABLE media_broadcasts ADD COLUMN IF NOT EXISTS channel_id TEXT REFERENCES media_channels(id) ON DELETE SET NULL;
  ALTER TABLE media_channels  ADD COLUMN IF NOT EXISTS studio_zone_id TEXT;
  ALTER TABLE media_channels  ADD COLUMN IF NOT EXISTS offline_graphic_id TEXT;
  ALTER TABLE media_broadcasts ADD COLUMN IF NOT EXISTS fallback_messages JSONB DEFAULT '[]';
  -- Weather broadcasts (playback_mode='weather') store line pools here: { pools:{key:[…]}, host }
  ALTER TABLE media_broadcasts ADD COLUMN IF NOT EXISTS weather_pools JSONB;
  -- Sports broadcasts (playback_mode='sports') store a line library + team/player pools here: { sport, announcer, teams:[…], players:[…], pools:{key:[…]} }
  ALTER TABLE media_broadcasts ADD COLUMN IF NOT EXISTS sports_pools JSONB;
  -- News broadcasts (playback_mode='news') store a line library + anchor/reporter names here: { anchors:[…], reporters:[…], announcer, pools:{key:[…]} }; facts come from the live news generator each airing
  ALTER TABLE media_broadcasts ADD COLUMN IF NOT EXISTS news_pools JSONB;
  -- Talk-show broadcasts (playback_mode='talkshow') store a line library + real cast + guest personas here: { host, announcer, guestNpc, guests:[{name,title,theme}], pools:{key:[…]}, title, theme, airSlots }. A fresh episode is assembled live and ACTED by real studio NPCs (host+announcer) plus a reusable guest NPC renamed each night.
  ALTER TABLE media_broadcasts ADD COLUMN IF NOT EXISTS talkshow_pools JSONB;
  -- Morning shows (playback_mode='morning') store a line library + the two resident hosts here: { host, cohost, pools:{key:[…]}, title, theme }. A fresh episode is assembled each in-game day from the LIVE world — forecast, news feed, world alerts, the clock — and ACTED on the studio couch by the two host NPCs.
  ALTER TABLE media_broadcasts ADD COLUMN IF NOT EXISTS morning_pools JSONB;
  -- Game shows (playback_mode='gameshow') store a line library + real cast + contestant names here: { host, sidekick, contestants:[…], pools:{key:[…]}, title, theme, airSlots, rounds }. A fresh episode is assembled each in-game day from the LIVE item catalog — contestants guess what things are worth — and ACTED on the studio floor by the host (+ optional sidekick). Any player standing in the studio can play; with none, the contestants are name-only strangers.
  ALTER TABLE media_broadcasts ADD COLUMN IF NOT EXISTS gameshow_pools JSONB;
  -- Films (playback_mode='film') are the one non-library addition: the picture itself is an ordinary linear broadcast_graph, and this column holds only what a chain can't carry — { presents, rating, director, cast:[{label,name,role}], title, theme, airSlots, runtime }. The cast are DISPLAY NAMES, never npc_ ids: a film is a recording, so it spawns no studio NPCs and never presence-gates. airSlots pins the screening to a fixed in-game block, which is also what makes a late viewer join the reel already running.
  ALTER TABLE media_broadcasts ADD COLUMN IF NOT EXISTS film_meta JSONB;
  -- Sermons (playback_mode='sermon') store a line library + the celebrant roster here: { celebrants:[{name,title,tag}], verger, pools:{key:[…]}, title, theme, airSlots, airDays }. A fresh service is assembled each in-game day from the LIVE news feed and preached through the celebrants — dynamic, but NOT acted: the celebrants are display NAMES, so no studio NPC is ever spawned and it never presence-gates.
  ALTER TABLE media_broadcasts ADD COLUMN IF NOT EXISTS sermon_pools JSONB;

  -- ON LOCATION. A broadcast that names a location_zone_id is STAGED THERE rather
  -- than in its channel studio: the cast walk to it, the cameras that matter are the
  -- ones standing in it, and every line the acting layer puts in a room goes into that
  -- room. Null (the overwhelming default) means the channel studio, exactly as before.
  ALTER TABLE media_broadcasts ADD COLUMN IF NOT EXISTS location_zone_id TEXT;

  -- PERFORMED, NOT PRINTED. channel_type='live' has always meant "the cast are
  -- really in a room", but it's a property of the CHANNEL, so a show made by
  -- NPCs could only be performed by moving it to a live channel — which would
  -- drag every film and ball game on that channel onto the same gate. This is
  -- the per-programme opt-in: it staffs the cast (they commute to the stage) and
  -- presence-gates the airing (_requireHost), exactly as a live channel does.
  -- Deliberately AUTHORED rather than derived from "has npc_anchor nodes": a
  -- recorded drama names its actors that way too, and presence-gating a
  -- recording would take Chrome & Circumstance off the air whenever its cast
  -- were asleep. False (the default) is the old behaviour for everything.
  ALTER TABLE media_broadcasts ADD COLUMN IF NOT EXISTS acted BOOLEAN DEFAULT FALSE;
  ALTER TABLE media_channels ADD COLUMN IF NOT EXISTS commercial_pool JSONB DEFAULT '[]';
  ALTER TABLE media_channel_playlist ADD COLUMN IF NOT EXISTS slot_type TEXT DEFAULT 'broadcast';

  -- Which days of the week this slot airs on: a 7-bit mask, bit 0 = Monday …
  -- bit 6 = Sunday (matching world_clock.day_of_week, 1=Mon..7=Sun). 127 = every
  -- day, which is the default and the shape every pre-existing slot keeps — so a
  -- channel authored once still plays the same grid seven days a week.
  -- A slot restricted to fewer days OVERRIDES an everyday slot it overlaps: the
  -- runner picks the most specific slot covering the current time (fewest days
  -- set), so "Thursday at 20:00 it's the fight instead" is one extra row, not a
  -- second schedule. See _pickDailySlot() in plugins/broadcast/index.js.
  ALTER TABLE media_channel_playlist ADD COLUMN IF NOT EXISTS days SMALLINT NOT NULL DEFAULT 127;
  -- A relay row (slot_type 'relay') airs whatever this channel is showing at the time
  -- (docs/proposals/daily-slate.md). Null on every other row.
  ALTER TABLE media_channel_playlist ADD COLUMN IF NOT EXISTS source_channel_id TEXT;

  -- media_broadcasts.channel_id ↔ media_channels.idle_broadcast_id form a FK cycle.
  -- Immediate checking makes them un-restorable (no insert order satisfies both), so
  -- they're DEFERRABLE INITIALLY DEFERRED — the backup dump wraps inserts in one
  -- transaction with SET CONSTRAINTS ALL DEFERRED. Drop-then-add keeps this idempotent
  -- (the inline/ALTER-added FKs above are auto-named <table>_<column>_fkey).
  ALTER TABLE media_channels DROP CONSTRAINT IF EXISTS media_channels_idle_broadcast_id_fkey;
  ALTER TABLE media_channels ADD CONSTRAINT media_channels_idle_broadcast_id_fkey
    FOREIGN KEY (idle_broadcast_id) REFERENCES media_broadcasts(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED;
  ALTER TABLE media_broadcasts DROP CONSTRAINT IF EXISTS media_broadcasts_channel_id_fkey;
  ALTER TABLE media_broadcasts ADD CONSTRAINT media_broadcasts_channel_id_fkey
    FOREIGN KEY (channel_id) REFERENCES media_channels(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED;

  -- Self-referential content FKs (a zone's parent zone; a zone's city generator).
  -- A table can never be insert-ordered to satisfy its own self-reference, so on a
  -- fresh restore of the world dump (schema + content in one BEGIN…COMMIT) an
  -- immediate check aborts the WHOLE transaction — leaving an empty DB that fails to
  -- boot ("relation server_settings doesn't exist"). Same fix as the media_* cycle:
  -- make them DEFERRABLE INITIALLY DEFERRED so the dump's SET CONSTRAINTS ALL DEFERRED
  -- holds the check to COMMIT, by which point every parent row exists. (The old git
  -- seed masked this with SET session_replication_role=replica; buildDump doesn't —
  -- and can't rely on it, since Supabase restricts that role. Drop-then-add is
  -- idempotent; the inline/ALTER-added FKs are auto-named <table>_<column>_fkey.)
  ALTER TABLE zones DROP CONSTRAINT IF EXISTS zones_parent_zone_fkey;
  ALTER TABLE zones ADD CONSTRAINT zones_parent_zone_fkey
    FOREIGN KEY (parent_zone) REFERENCES zones(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED;
  ALTER TABLE generators DROP CONSTRAINT IF EXISTS generators_city_generator_id_fkey;
  ALTER TABLE generators ADD CONSTRAINT generators_city_generator_id_fkey
    FOREIGN KEY (city_generator_id) REFERENCES generators(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED;
  -- power_zones.generator_id → generators.id. The deletion pass removes runtime
  -- power-sim rows (junction generators) whose power_zones still reference them;
  -- an immediate RESTRICT check aborts the delete. A pre-existing prod table drifted
  -- from the inline ON DELETE SET NULL above (an idempotent create clause won't alter
  -- an existing table), so re-assert both the cascade and deferral idempotently here.
  ALTER TABLE power_zones DROP CONSTRAINT IF EXISTS power_zones_generator_id_fkey;
  ALTER TABLE power_zones ADD CONSTRAINT power_zones_generator_id_fkey
    FOREIGN KEY (generator_id) REFERENCES generators(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED;

  -- Broadcast graphics library. ASCII art referenced by VINE title_card nodes.
  -- type: 'ascii' | 'svg'; tags: JSONB array of labels for dev-panel filtering.
  CREATE TABLE IF NOT EXISTS media_graphics (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT DEFAULT '',
    type TEXT DEFAULT 'ascii',
    content TEXT NOT NULL DEFAULT '',
    tags JSONB DEFAULT '[]',
    created_at BIGINT DEFAULT EXTRACT(EPOCH FROM NOW()),
    updated_at BIGINT DEFAULT EXTRACT(EPOCH FROM NOW())
  );

  -- ── ATM system ──────────────────────────────────────────────────────────────
  -- ATM networks define the banking faction: fee rates, withdrawal limits,
  -- faction rep gates, and UI accent color.
  -- withdrawal_limit is a ROLLING 24-HOUR ALLOWANCE, not a per-transaction cap,
  -- and each direction gets its own full allowance. Spent totals are summed off
  -- bank_transactions; see the allowance section in plugins/atm/index.js.
  CREATE TABLE IF NOT EXISTS atm_networks (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    color TEXT DEFAULT '#00ff88',
    fee_rate NUMERIC DEFAULT 0.0,
    withdrawal_limit INTEGER DEFAULT 500,
    min_faction_rep INTEGER DEFAULT -200,
    faction_id TEXT DEFAULT NULL
  );

  -- ATM units link to furniture rows (id matches furniture.id).
  -- cash_stock is the physical cash cassette; drained by withdrawals, replenished
  -- by the scheduled tick up to cash_max.
  CREATE TABLE IF NOT EXISTS atm_units (
    id TEXT PRIMARY KEY,
    network_id TEXT REFERENCES atm_networks(id),
    cash_stock INTEGER DEFAULT 5000,
    cash_max INTEGER DEFAULT 5000,
    replenish_interval_hours INTEGER DEFAULT 6,
    last_replenish BIGINT DEFAULT 0,
    hack_difficulty INTEGER DEFAULT 5,
    is_broken INTEGER DEFAULT 0
  );

  -- SPECTER surveillance: player/NPC-deployable spy networks. See docs/systems-surveillance.md.
  -- Distinct from media_cameras (studio broadcast cams): these carry ownership, batteries,
  -- device families, concealment, and network membership. A planted device also owns a
  -- furniture row with the same id (mirrors atm_units <-> furniture).
  CREATE TABLE IF NOT EXISTS security_networks (
    id TEXT PRIMARY KEY,
    owner_id TEXT,                    -- player id or npc/faction id that controls the net
    name TEXT NOT NULL DEFAULT 'Unnamed Network',
    color TEXT DEFAULT '#00ff88',    -- hub accent
    is_police INTEGER DEFAULT 0,      -- 1 = an NPC-police network
    encryption INTEGER DEFAULT 5     -- hack difficulty to join/hijack the whole net
  );

  CREATE TABLE IF NOT EXISTS security_devices (
    id TEXT PRIMARY KEY,             -- matches furniture.id when planted
    network_id TEXT REFERENCES security_networks(id),
    owner_id TEXT,
    device_kind TEXT DEFAULT 'sticky_cam', -- sticky_cam|relay|motion_sensor|audio_sensor|drone|jammer|spoofer
    zone_id TEXT REFERENCES zones(id),
    direction TEXT DEFAULT 'north',
    tier INTEGER DEFAULT 1,
    concealment INTEGER DEFAULT 5,   -- vs a finder's Security/Perception check
    battery INTEGER DEFAULT 864,
    battery_max INTEGER DEFAULT 864,
    wired INTEGER DEFAULT 0,         -- 1 = taps zone power instead of battery
    is_powered INTEGER DEFAULT 1,
    is_damaged INTEGER DEFAULT 0,
    is_recording INTEGER DEFAULT 0,
    recording_buffer JSONB DEFAULT '[]',
    storage_limit INTEGER DEFAULT 200,
    status_flags JSONB DEFAULT '{}', -- { jammed, spoofed, hijacked_by, looping, blinded }
    hack_difficulty INTEGER DEFAULT 5,
    placed_at BIGINT DEFAULT 0
  );

  -- Exported evidence clips (the datachip payload). See Phase 3.
  CREATE TABLE IF NOT EXISTS security_clips (
    id TEXT PRIMARY KEY,             -- item_datachip_<id>; matches a spawned item
    device_id TEXT,
    zone_id TEXT,
    owner_id TEXT,
    frames JSONB DEFAULT '[]',
    captured_at BIGINT DEFAULT 0,
    crime_tags JSONB DEFAULT '[]'
  );

  CREATE INDEX IF NOT EXISTS idx_security_devices_zone ON security_devices(zone_id);
  CREATE INDEX IF NOT EXISTS idx_security_devices_network ON security_devices(network_id);
  CREATE INDEX IF NOT EXISTS idx_security_devices_owner ON security_devices(owner_id);

  -- Procedural Audio system (browser-generated playback via Web Audio API).
  -- Wholly separate from the text-based "sounds" table above — that system
  -- produces ambient prose ("You hear footsteps nearby"), this system produces
  -- actual synthesized audio (music, SFX, ambience). Never merge the two.
  CREATE TABLE IF NOT EXISTS audio_instruments (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    category TEXT DEFAULT 'misc',
    waveform TEXT DEFAULT 'square',
    config JSONB DEFAULT '{}',
    enabled INTEGER DEFAULT 1
  );

  -- channels: tracker-style pattern data — array of channels, each an array of
  -- step objects ({note, instrument, vol} or null). instrument_ids references
  -- audio_instruments.id values used by the pattern. priority feeds the voice
  -- manager's stealing decisions (higher wins).
  CREATE TABLE IF NOT EXISTS audio_songs (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    category TEXT DEFAULT 'misc',
    tempo INTEGER DEFAULT 120,
    channels JSONB DEFAULT '[]',
    loop_start INTEGER DEFAULT 0,
    loop_end INTEGER DEFAULT 0,
    instrument_ids JSONB DEFAULT '[]',
    priority INTEGER DEFAULT 5,
    enabled INTEGER DEFAULT 1
  );

  -- Per-channel stereo pan (-1..1), parallel to channels[]. Empty = mono playback.
  -- Set by the .MOD importer (Amiga L-R-R-L); hand-authored songs leave it empty.
  ALTER TABLE audio_songs ADD COLUMN IF NOT EXISTS channel_pan JSONB DEFAULT '[]';

  -- Swing (0.5 straight .. 0.75): the share of each eighth the first sixteenth takes, so the
  -- off-beat sixteenths land late (docs/amp-format.md#groove). NULL is straight, and a file
  -- without the key reads NULL (registry omitWhenNull). A step's own nudge lives in channels.
  ALTER TABLE audio_songs ADD COLUMN IF NOT EXISTS swing REAL;

  -- config is a self-contained synth recipe (oscillator/noise layers + envelope
  -- + pitch curve) — a one-shot sound effect, independent of audio_instruments.
  CREATE TABLE IF NOT EXISTS audio_sfx (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    category TEXT DEFAULT 'misc',
    priority INTEGER DEFAULT 5,
    config JSONB DEFAULT '{}',
    enabled INTEGER DEFAULT 1
  );

  CREATE TABLE IF NOT EXISTS audio_ambient (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    category TEXT DEFAULT 'misc',
    priority INTEGER DEFAULT 1,
    config JSONB DEFAULT '{}',
    loop INTEGER DEFAULT 1,
    enabled INTEGER DEFAULT 1
  );

  -- Zone-level adaptive music assignment: which audio_songs row plays while a
  -- player is in this zone. NULL = no music change on entering this zone.
  ALTER TABLE zones ADD COLUMN IF NOT EXISTS audio_theme_id TEXT REFERENCES audio_songs(id);

  -- Event-driven audio routing: maps a game event name to optional SFX,
  -- ambient loop, or song change. scope='zone' broadcasts to the event's zone;
  -- scope='player' sends only to the triggering player. When a route is set for
  -- an event, it takes precedence over any hardcoded fallback in the plugin.
  CREATE TABLE IF NOT EXISTS audio_event_routes (
    id TEXT PRIMARY KEY,
    event_name TEXT NOT NULL,
    sfx_id TEXT,
    ambient_id TEXT,
    song_id TEXT,
    scope TEXT NOT NULL DEFAULT 'zone',
    enabled INTEGER NOT NULL DEFAULT 1
  );
  CREATE INDEX IF NOT EXISTS idx_audio_event_routes_event_name ON audio_event_routes(event_name);

  -- SNES-style sample playback. base64 audio data stored in the DB; the data
  -- column is intentionally excluded from the standard list GET — fetch it via
  -- GET /audio/samples/:id/data. snes_rate and snes_bits control the BRR-like
  -- downsampling + bit-crush applied in the browser at load time.
  CREATE TABLE IF NOT EXISTS audio_samples (
    id         TEXT PRIMARY KEY,
    name       TEXT NOT NULL,
    category   TEXT DEFAULT 'misc',
    priority   INTEGER DEFAULT 5,
    data       TEXT,
    mime_type  TEXT DEFAULT 'audio/mpeg',
    base_note  INTEGER DEFAULT 60,
    loop_start REAL DEFAULT 0,
    loop_end   REAL DEFAULT 0,
    snes_rate  INTEGER DEFAULT 16000,
    snes_bits  INTEGER DEFAULT 4,
    echo_mix   REAL DEFAULT 0,
    config     JSONB DEFAULT '{}',
    enabled    INTEGER DEFAULT 1
  );

  ALTER TABLE audio_instruments ADD COLUMN IF NOT EXISTS sample_id TEXT REFERENCES audio_samples(id);
  ALTER TABLE audio_event_routes ADD COLUMN IF NOT EXISTS sample_id TEXT REFERENCES audio_samples(id);

  -- ── Email verification ───────────────────────────────────────────────────────
  ALTER TABLE players ADD COLUMN IF NOT EXISTS email_verified BOOLEAN DEFAULT false;
  -- Sign in with Google: one row per Google account (its stable "sub"), pointing
  -- at the character it signs in as. Engine: server/engine/google-auth.js.
  CREATE TABLE IF NOT EXISTS player_google_logins (
    google_sub TEXT PRIMARY KEY,
    player_id  TEXT NOT NULL UNIQUE REFERENCES players(id) ON DELETE CASCADE,
    email      TEXT,
    created_at BIGINT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS email_verification_tokens (
    id         TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
    player_id  TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    token      TEXT NOT NULL UNIQUE,
    expires_at BIGINT NOT NULL,
    used       BOOLEAN NOT NULL DEFAULT FALSE
  );
  CREATE INDEX IF NOT EXISTS idx_evt_token ON email_verification_tokens(token);

  -- ── Scavenging system ────────────────────────────────────────────────────────
  -- A scavenging_tables row is a reusable *template*: a named loot pool with a
  -- replenish cadence and optional per-table message overrides. A zone opts in via
  -- zones.flags.scavenging_table_id. Depletion/replenish is tracked PER-ZONE (see
  -- scavenging_zone_stock / scavenging_zone_state), so the same template can be
  -- shared across many zones without them sharing a stock pool.
  -- messages: nullable JSONB { "player": [...], "broadcast": [...] } — empty/absent
  -- keys fall back to the plugin's built-in default pools.
  -- MIS fit lines — authored prose for each (hole, band) pair of the fit model
  -- (plugins/mis/mis-body.js fitOf). Content, not code: the engine computes the
  -- band, this decides what the room reads. An absent row falls back to the
  -- ordinary act text, so the model works with this table empty.
  CREATE TABLE IF NOT EXISTS mis_fit_lines (
    id TEXT PRIMARY KEY,
    hole TEXT NOT NULL,
    band TEXT NOT NULL,
    actor_lines JSONB DEFAULT '[]',
    target_lines JSONB DEFAULT '[]',
    zone_lines JSONB DEFAULT '[]',
    updated_at BIGINT
  );

  -- MIS per-player consent (plugins/mis/consent.js). A row is one DIRECTED grant:
  -- granter_id permits grantee_id to aim MIS verbs at them. The server setting and
  -- players.mis_enabled are opt-ins to the SURFACE — both belong to the actor and
  -- neither is consent from the person on the other end; this table is that third
  -- gate. Directed, never symmetric: two people acting on each other need two rows.
  -- Hydrated once at login into a RAM Map and read from memory thereafter (every
  -- MIS act path is effectively a hot path), so this table is written on the
  -- explicit consent/revoke verbs only and otherwise never touched at runtime.
  CREATE TABLE IF NOT EXISTS mis_consents (
    granter_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    grantee_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    granted_at BIGINT DEFAULT EXTRACT(EPOCH FROM NOW()),
    PRIMARY KEY (granter_id, grantee_id)
  );
  CREATE INDEX IF NOT EXISTS idx_mis_consents_grantee ON mis_consents(grantee_id);

  -- Full public-domain texts, readable from the tablet's Library app.
  -- DELIBERATELY NOT BOOT-LOADED: a deploy already cold-reloads the world from
  -- Neon (~36MB), and these rows are hundreds of KB each. Classified readTier
  -- 'cold' in content-registry.js and read one chapter at a time on an explicit
  -- page turn, so the text never rides the boot path or a single WS frame.
  CREATE TABLE IF NOT EXISTS books (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    author TEXT,
    year INTEGER,
    blurb TEXT,                                -- shelf copy, in the game's voice
    source TEXT,                               -- provenance: which PD edition this is
    chapters JSONB NOT NULL DEFAULT '[]',      -- [{ title, text }] in reading order
    -- Per-book pronunciation overrides for the narrator: { word: "AA R P AH" }.
    -- CMUDICT is General American and knows none of Zamyatin's Russian, Voltaire's
    -- French, or De Quincey's Latin, so those words come out mangled without this.
    pronunciation JSONB NOT NULL DEFAULT '{}'
  );

  -- The books table shipped before pronunciation existed, so CREATE TABLE IF NOT
  -- EXISTS above is a no-op on any database that already has it. Additive DDL for
  -- an existing table always needs its own idempotent ALTER (docs/architecture.md).
  -- NB: no backticks in this string — SCHEMA_SQL is a JS template literal.
  ALTER TABLE books ADD COLUMN IF NOT EXISTS pronunciation JSONB NOT NULL DEFAULT '{}';

  -- Which shelf a title sits on: 'book' (real literature) or 'comic' (the
  -- in-universe originals). A COLUMN rather than an id-prefix convention because
  -- the two are read by different screens and the fifth comic must not have to be
  -- named book_comic_* to be found. Defaulting to 'book' is what keeps this
  -- additive: every existing row is already correct.
  ALTER TABLE books ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'book';

  -- Archaic vocabulary glossed inline in the Library reader. Small enough to sit
  -- in memory (a few hundred short rows), unlike the book text it annotates.
  CREATE TABLE IF NOT EXISTS glossary (
    id TEXT PRIMARY KEY,
    term TEXT NOT NULL,
    gloss TEXT NOT NULL,                       -- one short line, plain modern English
    aliases JSONB NOT NULL DEFAULT '[]'        -- inflections/spellings that map to this term
  );

  -- Rooms for the experiences you can be put inside: a sleep dreamscape or a drug
  -- hallucination. A template is NOT a zone — it has no coordinates, no exits and
  -- no place on any map. buildDreamscape draws from here and wires a fresh, private,
  -- RAM-only instance per sleep or per trip. See docs/systems-dreams.md.
  CREATE TABLE IF NOT EXISTS dream_templates (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,                        -- the room's title, e.g. "A Corridor"
    description TEXT NOT NULL,
    -- 'dream' (sleep) or 'drug'. Mutually exclusive on purpose: a room written for
    -- the K-hole must never surface in an ordinary night's sleep.
    cause TEXT NOT NULL DEFAULT 'dream',
    -- Which drug, when cause='drug'. NULL is the DEFAULT DRUG SET — the fallback
    -- used by any hallucinogen with no templates of its own. Always NULL for dreams.
    drug_id TEXT,
    -- [{ name, looks: [..] }] — a look is picked per instance, so the same object
    -- reads differently between trips. An object that reads identically twice is
    -- furniture.
    objects JSONB NOT NULL DEFAULT '[]',
    -- Atmospheric lines emitted on a timer while the player is in this room.
    ambient JSONB NOT NULL DEFAULT '[]'
  );
  CREATE INDEX IF NOT EXISTS idx_dream_templates_cause ON dream_templates (cause, drug_id);

  -- The things that move through an experience. Kept separate from the rooms
  -- because a presence wanders the whole instance rather than belonging to one
  -- room, and because the pools are authored independently.
  -- What a dream borrows from your actual life.
  --
  -- The room prose is fixed; this is the sentence appended to it that makes the
  -- dream YOURS. Kinds are the fact it needs: 'none' is a purely surreal line with
  -- no personal hook at all, and exists so a dream isn't relentlessly about you --
  -- a dream that's always personal becomes as predictable as one that never is.
  -- Everything else substitutes {value} from live player state.
  --
  --   none   no hook; pure surreality
  --   zone   the room your body is actually lying in
  --   npc    somebody you know (read from the in-memory relations map)
  --   item   something you're carrying
  --   death  how you last died
  CREATE TABLE IF NOT EXISTS dream_tethers (
    id TEXT PRIMARY KEY,
    kind TEXT NOT NULL DEFAULT 'none',
    line TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_dream_tethers_kind ON dream_tethers (kind);

  CREATE TABLE IF NOT EXISTS dream_presences (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,                        -- what the look/examine pass calls it
    cause TEXT NOT NULL DEFAULT 'dream',
    drug_id TEXT,
    -- Lines shown when it enters the room you're in, and when it leaves.
    arrivals JSONB NOT NULL DEFAULT '[]',
    departures JSONB NOT NULL DEFAULT '[]',
    -- Answers to examining it. Several, picked per look — it never resolves.
    looks JSONB NOT NULL DEFAULT '[]'
  );
  CREATE INDEX IF NOT EXISTS idx_dream_presences_cause ON dream_presences (cause, drug_id);

  -- What a psychedelic turns the furniture around you INTO. The other half of the
  -- phantom law: a phantom adds something that isn't there, a transform makes
  -- something that IS there read as something else, for one viewer only. Lives in
  -- the live world rather than a dreamscape on purpose -- the uncanny needs a
  -- baseline to violate, and your own kitchen is a baseline.
  CREATE TABLE IF NOT EXISTS drug_transforms (
    id TEXT PRIMARY KEY,
    drug_id TEXT,                              -- NULL = the default transform set
    -- Optional narrowing: only applies to furniture whose name matches this
    -- (case-insensitive substring). NULL applies to any piece in the room.
    matches TEXT,
    name TEXT NOT NULL,                        -- what the piece is called while you're high
    description TEXT NOT NULL,                 -- its line in the room description
    looks JSONB NOT NULL DEFAULT '[]',         -- answers to examining it; picked per look
    says JSONB NOT NULL DEFAULT '[]'           -- what it says to you, unprompted
  );
  CREATE INDEX IF NOT EXISTS idx_drug_transforms_drug ON drug_transforms (drug_id);

  -- Added after drug_transforms shipped, so it needs its own idempotent ALTER --
  -- the create statement is a no-op on a database that already has the table.
  -- (Don't write the create-if-not-exists phrase in a comment: the registry
  -- sweep in regress scrapes table names out of this string and would classify
  -- the next word as a table.)
  --   'object' — re-reads a piece of furniture (the original behaviour)
  --   'room'   — re-reads the ROOM ITSELF. Always applied, furniture or not, so a
  --              psychedelic on a bare street corner is still a psychedelic.
  --   'spawn'  — a thing that isn't there at all, conjured as a phantom object
  --              when the room has too little furniture to work with.
  --   'person' — re-reads one of the PEOPLE in the room. The room changing while
  --              its occupants stay ordinary reads as a bug in the furniture;
  --              talking to them and hitting them still reaches the real NPC.
  ALTER TABLE dream_templates ADD COLUMN IF NOT EXISTS weather TEXT;
  -- Particle field for the client FX canvas while you're in this room:
  -- rain | snow | ash | fog | wind | none, plus a 0-1 intensity. Ignores the real
  -- weather AND the indoor gate, because a dream room running weather it cannot
  -- possibly have is the cheapest way to SHOW the rules are off rather than say it.
  ALTER TABLE dream_templates ADD COLUMN IF NOT EXISTS fx TEXT;
  ALTER TABLE dream_templates ADD COLUMN IF NOT EXISTS fx_intensity REAL DEFAULT 0.5;
  -- The 3-D place this room is, for a drug that takes you somewhere: { kind, tint?, seed? }, client/shared/trip-space.js.
  -- NULL is a room told in words only.
  ALTER TABLE dream_templates ADD COLUMN IF NOT EXISTS space JSONB;
  ALTER TABLE drug_transforms ADD COLUMN IF NOT EXISTS fx TEXT;
  ALTER TABLE drug_transforms ADD COLUMN IF NOT EXISTS fx_intensity REAL DEFAULT 0.5;
  ALTER TABLE drug_transforms ADD COLUMN IF NOT EXISTS scope TEXT NOT NULL DEFAULT 'object';
  -- What it DOES while you watch, and what it wants to know about you. A thing
  -- that only ever talks is a talking chair; a thing that moves and asks you
  -- questions about its own shape is a presence. Both render exactly as an NPC's
  -- ambience and speech do (see plugins/trip) — {it} is the subject form of the
  -- new name, so one line fits whatever the room turned into.
  ALTER TABLE drug_transforms ADD COLUMN IF NOT EXISTS emotes JSONB NOT NULL DEFAULT '[]';
  ALTER TABLE drug_transforms ADD COLUMN IF NOT EXISTS asks JSONB NOT NULL DEFAULT '[]';

  -- The shared line pool for anything that speaks to you during a hallucination.
  -- Authored rather than hardcoded because the whole effect lives in the WRITING,
  -- and because a per-transform says[] list means every chair on blotter says the
  -- same three things forever.
  --
  --   source 'object' — a transformed or conjured thing talking to you
  --   source 'npc'    — a person in the room reacting to how you look
  --
  --   tone 'surreal'  — it half-participates in what you're experiencing
  --   tone 'normal'   — and then, sometimes, something completely mundane. This
  --                     is the load-bearing half: a chair asking whether you ever
  --                     sorted the bins is far worse than a chair being cosmic,
  --                     because you can't tell whether that one was real.
  --
  -- Tokens {npc} and {player} are substituted at runtime. room_line may be blank
  -- for objects — nobody else hears the furniture.
  CREATE TABLE IF NOT EXISTS drug_reactions (
    id TEXT PRIMARY KEY,
    drug_id TEXT,                              -- NULL = fits any hallucinogen
    source TEXT NOT NULL DEFAULT 'object',
    tone TEXT NOT NULL DEFAULT 'surreal',
    self_line TEXT NOT NULL,                   -- what the tripper is told
    room_line TEXT NOT NULL DEFAULT ''         -- what everyone else is told
  );
  CREATE INDEX IF NOT EXISTS idx_drug_reactions_pool ON drug_reactions (source, drug_id, tone);

  -- Who says it, and to whom. Both NULL = fits anybody, which is what most lines
  -- are; a scoped line is a specialisation layered on top rather than a
  -- replacement, so a rare combination never leaves an NPC with nothing to say.
  --   relation   a player_npc_relations tier -- stranger | known | familiar |
  --              close | wary | hostile. A friend seeing you gone should not
  --              sound like a stranger seeing you gone.
  --   npc_type   the NPC's npc_type ('cop', 'medic', 'dealer', 'bartender'...).
  ALTER TABLE drug_reactions ADD COLUMN IF NOT EXISTS relation TEXT;
  ALTER TABLE drug_reactions ADD COLUMN IF NOT EXISTS npc_type TEXT;

  CREATE TABLE IF NOT EXISTS scavenging_tables (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    replenish_interval_seconds INTEGER NOT NULL DEFAULT 300,
    messages JSONB DEFAULT '{}',
    flags JSONB DEFAULT '{}'
  );
  -- Fishing reuses this table (a zone opts in via flags.fishing_table_id). Its two
  -- fishing-only pools live in dedicated columns — they were previously smuggled
  -- into messages.fishing, which the scavenging dev panel's save silently wiped.
  -- Empty [] for pure-scavenging rows. See docs/systems-fishing.md.
  ALTER TABLE scavenging_tables ADD COLUMN IF NOT EXISTS fishing_monsters JSONB DEFAULT '[]';
  ALTER TABLE scavenging_tables ADD COLUMN IF NOT EXISTS fishing_bait_catches JSONB DEFAULT '[]';

  -- Template loot entries. difficulty plays the role of an opposing skill in the
  -- 2d8-2d8 scavenging check; weight biases both the per-attempt pick and the
  -- replenish pick; max_qty caps how much of this item a zone can hold.
  CREATE TABLE IF NOT EXISTS scavenging_table_items (
    id TEXT PRIMARY KEY,
    table_id TEXT NOT NULL REFERENCES scavenging_tables(id) ON DELETE CASCADE,
    item_id TEXT NOT NULL,
    difficulty INTEGER NOT NULL DEFAULT 5,
    weight INTEGER NOT NULL DEFAULT 10,
    max_qty INTEGER NOT NULL DEFAULT 3
  );
  CREATE INDEX IF NOT EXISTS idx_scav_items_table ON scavenging_table_items(table_id);

  -- Per-zone live stock. One row per (zone, item); current_qty is the remaining
  -- count a scavenger can still pull. Initialised to the template's max_qty the
  -- first time a zone is scavenged.
  CREATE TABLE IF NOT EXISTS scavenging_zone_stock (
    zone_id TEXT NOT NULL,
    item_id TEXT NOT NULL,
    current_qty INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (zone_id, item_id)
  );

  -- Per-zone replenish clock. last_replenish is the epoch-seconds anchor the lazy
  -- catch-up computation advances from (one table per zone via zones.flags).
  CREATE TABLE IF NOT EXISTS scavenging_zone_state (
    zone_id TEXT PRIMARY KEY,
    table_id TEXT NOT NULL,
    last_replenish BIGINT NOT NULL DEFAULT 0
  );

  -- ── GameTable (poker / card games) ──────────────────────────────────────────
  -- One row per physical table. config stores table rules; state stores the full
  -- serialized in-progress hand (seats, hands, community cards, pot, phase, etc.).
  -- All mutable game state lives in the JSONB blob — no per-action DB writes;
  -- persisted at hand end, on player leave, and on the 10-second recovery tick.
  CREATE TABLE IF NOT EXISTS game_tables (
    id          TEXT PRIMARY KEY,
    zone_id     TEXT NOT NULL,
    name        TEXT NOT NULL,
    game_type   TEXT NOT NULL DEFAULT 'holdem',
    config      JSONB NOT NULL DEFAULT '{}',
    state       JSONB NOT NULL DEFAULT '{}',
    phase       TEXT NOT NULL DEFAULT 'WaitingForPlayers',
    updated_at  TIMESTAMPTZ DEFAULT NOW()
  );

  -- Organizations (corps). One unified table: NPC ideologies are owner-less rows
  -- (is_npc=1); player crews have an owner. Player reputation keys off orgs.id
  -- via player_ideology_rep.ideology_id.
  CREATE TABLE IF NOT EXISTS orgs (
    id          TEXT PRIMARY KEY,
    name        TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    color       TEXT DEFAULT '#888888',
    is_npc      INTEGER NOT NULL DEFAULT 0,   -- 1 = owner-less NPC faction
    owner_id    TEXT,                          -- player id; NULL for NPC factions
    treasury    INTEGER NOT NULL DEFAULT 0,    -- carried credits held by the org
    founded_at  BIGINT DEFAULT EXTRACT(EPOCH FROM NOW()),
    flags       JSONB NOT NULL DEFAULT '{}'
  );
  CREATE INDEX IF NOT EXISTS idx_orgs_owner ON orgs(owner_id);

  -- Custom ranks per corp. permissions is an integer bitmask (see org-perms.js).
  CREATE TABLE IF NOT EXISTS org_ranks (
    id          TEXT PRIMARY KEY,
    org_id      TEXT NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
    name        TEXT NOT NULL,
    rank_order  INTEGER NOT NULL DEFAULT 0,    -- higher = more senior
    permissions INTEGER NOT NULL DEFAULT 0,    -- bitmask
    is_default  INTEGER NOT NULL DEFAULT 0     -- auto-assigned to new joiners
  );
  CREATE INDEX IF NOT EXISTS idx_org_ranks_org ON org_ranks(org_id);

  CREATE TABLE IF NOT EXISTS org_members (
    org_id    TEXT NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
    player_id TEXT NOT NULL,
    rank_id   TEXT NOT NULL REFERENCES org_ranks(id),
    joined_at BIGINT DEFAULT EXTRACT(EPOCH FROM NOW()),
    PRIMARY KEY (org_id, player_id)
  );
  CREATE INDEX IF NOT EXISTS idx_org_members_player ON org_members(player_id);

  -- Inter-org stances (receives folded hostile_to/friendly_to). No Phase 0 runtime reader.
  CREATE TABLE IF NOT EXISTS org_relations (
    org_id       TEXT NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
    other_org_id TEXT NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
    stance       TEXT NOT NULL,   -- 'hostile' | 'friendly'
    PRIMARY KEY (org_id, other_org_id)
  );

  -- HQ reuses the apartment ownership substrate. owner_type defaults 'player' so
  -- every existing apartment row is unchanged; an org HQ sets owner_type='org'.
  ALTER TABLE apartments ADD COLUMN IF NOT EXISTS owner_type TEXT NOT NULL DEFAULT 'player';
  ALTER TABLE apartments ADD COLUMN IF NOT EXISTS owner_org_id TEXT REFERENCES orgs(id) ON DELETE SET NULL;

  -- Territory control (Phase 1). One controller per zone with a 0..100 grip
  -- (influence); a challenger erodes it and takes the zone when it hits 0. Income
  -- and upkeep flow to/from the controller's treasury on the 24h tick.
  CREATE TABLE IF NOT EXISTS zone_control (
    zone_id           TEXT PRIMARY KEY REFERENCES zones(id) ON DELETE CASCADE,
    org_id            TEXT REFERENCES orgs(id) ON DELETE SET NULL,   -- controller; NULL = uncontrolled
    influence         INTEGER NOT NULL DEFAULT 50,                   -- controller's grip 0..100
    challenger_org_id TEXT REFERENCES orgs(id) ON DELETE SET NULL,   -- top contester
    base_income       INTEGER NOT NULL DEFAULT 100,                  -- credits/day to the controller
    base_upkeep       INTEGER NOT NULL DEFAULT 40,                   -- credits/day cost to hold
    captured_at       BIGINT DEFAULT EXTRACT(EPOCH FROM NOW())
  );
  CREATE INDEX IF NOT EXISTS idx_zone_control_org ON zone_control(org_id);

  -- Corp investment tier (Phase 2): raised via 'corp invest'; gates member cap,
  -- territory slots, and asset level.
  ALTER TABLE orgs ADD COLUMN IF NOT EXISTS tier INTEGER NOT NULL DEFAULT 1;

  -- Corp assets: buildable improvements on a controlled zone (extractor = +income,
  -- turret = +defense). One of each type per zone, upgradeable up to the org's tier.
  CREATE TABLE IF NOT EXISTS org_assets (
    id           TEXT PRIMARY KEY,
    org_id       TEXT NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
    zone_id      TEXT NOT NULL REFERENCES zones(id) ON DELETE CASCADE,
    type         TEXT NOT NULL,                 -- 'extractor' | 'turret'
    level        INTEGER NOT NULL DEFAULT 1,
    installed_at BIGINT DEFAULT EXTRACT(EPOCH FROM NOW()),
    UNIQUE (zone_id, type)
  );
  CREATE INDEX IF NOT EXISTS idx_org_assets_org ON org_assets(org_id);
  CREATE INDEX IF NOT EXISTS idx_org_assets_zone ON org_assets(zone_id);

  -- Corporate Assets (corps plugin): org-owned, enterable operating businesses
  -- (restaurant etc.). One venture per interior zone. Distinct from org_assets
  -- (the invisible turret/extractor zone modifiers). Ownership + economics live
  -- here; a self-running Phase-A business needs no staff (staff_count = 0).
  CREATE TABLE IF NOT EXISTS org_ventures (
    id           TEXT PRIMARY KEY,
    org_id       TEXT NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
    zone_id      TEXT NOT NULL REFERENCES zones(id) ON DELETE CASCADE,
    asset_type   TEXT NOT NULL,                 -- key into CORP_ASSET_TYPES (ventures.js)
    level        INTEGER NOT NULL DEFAULT 1,
    dormant      INTEGER NOT NULL DEFAULT 0,
    staff_count  INTEGER NOT NULL DEFAULT 0,    -- 0 until Phase B (staffing)
    blueprint_id TEXT,                          -- NULL if claimed (vs built)
    vendor_id    TEXT,                          -- storefront vendor NPC id, NULL until wired
    acquired_at  BIGINT DEFAULT EXTRACT(EPOCH FROM NOW()),
    UNIQUE (zone_id)
  );
  CREATE INDEX IF NOT EXISTS idx_org_ventures_org ON org_ventures(org_id);

  -- Protection rackets (corps plugin): a corp leaning on the shopkeepers in a
  -- zone it controls. One racket per shop (UNIQUE npc_id) — a rival can't move in
  -- while the shop is still afraid of somebody else.
  --
  -- fear is stored AS OF last_leaned_at and NEVER decayed by a write: the
  -- current value is a pure function of elapsed time, computed on read by
  -- fearNow() in plugins/corps/rackets.js (the player_npc_relations pattern --
  -- see server/engine/relations.js). No decay tick, restart-proof, and correct
  -- for a corp that logged off for a month.
  CREATE TABLE IF NOT EXISTS org_rackets (
    id             TEXT PRIMARY KEY,
    org_id         TEXT NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
    npc_id         TEXT NOT NULL REFERENCES npcs(id) ON DELETE CASCADE,
    zone_id        TEXT NOT NULL REFERENCES zones(id) ON DELETE CASCADE,
    fear           REAL NOT NULL DEFAULT 0,     -- as of last_leaned_at; decayed on read
    last_leaned_at BIGINT NOT NULL DEFAULT EXTRACT(EPOCH FROM NOW()),
    established_at BIGINT DEFAULT EXTRACT(EPOCH FROM NOW()),
    UNIQUE (npc_id)
  );
  CREATE INDEX IF NOT EXISTS idx_org_rackets_org ON org_rackets(org_id);

  -- ── Jail system (jail plugin) ──────────────────────────────────────────────
  -- Runtime tables: schema is exported, rows are not. Written by plugins/jail.
  -- A jailed player's legal gear is snapshotted into held_items (JSONB array of
  -- player_inventory rows) and returned when the guard releases them; contraband
  -- goes to police_evidence instead. On-hand cash is emptied at booking into
  -- held_credits and returned (minus the fine) at release. release_at is the
  -- timed-release deadline.
  CREATE TABLE IF NOT EXISTS jail_prisoners (
    player_id   TEXT PRIMARY KEY,
    cell_zone   TEXT NOT NULL,
    release_zone TEXT NOT NULL,
    release_at  TIMESTAMPTZ NOT NULL,
    stars       INTEGER NOT NULL DEFAULT 1,
    held_items  JSONB NOT NULL DEFAULT '[]',
    held_credits INTEGER NOT NULL DEFAULT 0,
    fine        INTEGER NOT NULL DEFAULT 0,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );
  ALTER TABLE jail_prisoners ADD COLUMN IF NOT EXISTS held_credits INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE jail_prisoners ADD COLUMN IF NOT EXISTS fine INTEGER NOT NULL DEFAULT 0;
  -- The rap sheet read off surveillance at booking, kept so the sentence readout
  -- can state what you're in for (surveillance has cleared it by then).
  ALTER TABLE jail_prisoners ADD COLUMN IF NOT EXISTS charge TEXT;
  -- Time worked off by cleaning, already taken out of release_at. Kept so it can be held to its limit.
  ALTER TABLE jail_prisoners ADD COLUMN IF NOT EXISTS time_off_ms BIGINT NOT NULL DEFAULT 0;
  -- What prisoners have scratched into the cell walls (plugins/jail/scratches.js). One row a place on a wall, so
  -- going over an old line is an upsert. The text is kept as typed and escaped on the way out.
  CREATE TABLE IF NOT EXISTS jail_scratches (
    wall_id     TEXT NOT NULL,
    place       INTEGER NOT NULL,
    text        TEXT NOT NULL,
    player_id   TEXT,
    handle      TEXT,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (wall_id, place)
  );

  -- Global police evidence locker: confiscated contraband (weapons/drugs/hacking
  -- gear). Capped at 50 rows (oldest evicted on insert); the whole locker purges
  -- rows older than 3 days on a timer. No reclaim path — this is a graveyard.
  CREATE TABLE IF NOT EXISTS police_evidence (
    id          TEXT PRIMARY KEY,
    item_id     TEXT NOT NULL,
    quantity    INTEGER NOT NULL DEFAULT 1,
    condition   REAL NOT NULL DEFAULT 1.0,
    custom_data JSONB NOT NULL DEFAULT '{}',
    source_handle TEXT,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );
  CREATE INDEX IF NOT EXISTS idx_police_evidence_time ON police_evidence(created_at ASC);

  -- ── The Echelon invite list (yacht plugin) ─────────────────────────────────
  -- One row per player approved to board the admin superyacht. The Admin Console
  -- aboard adds/removes rows; the yachtlock lock type, the yacht:board move gate,
  -- and the smite-on-entry backstop all read it. A dedicated table (not a player
  -- Flag) because the console must ENUMERATE invitees. Runtime, not world content
  -- — excluded from the content export like accounts/inventory.
  CREATE TABLE IF NOT EXISTS yacht_invites (
    player_id  TEXT PRIMARY KEY REFERENCES players(id) ON DELETE CASCADE,
    added_by   TEXT,
    added_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );

  -- ── Player-vs-player sports betting (sportsbet plugin) ─────────────────────
  -- One row per LOCKED wager on a baseball airing. The game is decided the moment
  -- it airs, so the outcome (winner/score) is captured here at lock time and the
  -- payout is scheduled for resolve_at (the broadcast's final). Persisted so a
  -- restart can reschedule/settle in-flight bets. Open (un-taken) proposals live
  -- only in memory; only mutually-agreed, escrowed bets reach this table.
  CREATE TABLE IF NOT EXISTS sports_bets (
    id              TEXT PRIMARY KEY,
    game_id         TEXT NOT NULL,
    channel_id      TEXT,
    amount          INTEGER NOT NULL,
    proposer_id     TEXT NOT NULL,
    proposer_handle TEXT NOT NULL,
    proposer_team   TEXT NOT NULL,
    proposer_score  JSONB,
    acceptor_id     TEXT NOT NULL,
    acceptor_handle TEXT NOT NULL,
    acceptor_team   TEXT NOT NULL,
    acceptor_score  JSONB,
    away_team       TEXT NOT NULL,
    home_team       TEXT NOT NULL,
    away_score      INTEGER NOT NULL,
    home_score      INTEGER NOT NULL,
    winner_team     TEXT,
    resolve_at      TIMESTAMPTZ NOT NULL,
    status          TEXT NOT NULL DEFAULT 'locked',
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );
  CREATE INDEX IF NOT EXISTS idx_sports_bets_open ON sports_bets(resolve_at) WHERE status = 'locked';

  -- RUNTIME state: one slip per house bet with the bookie plugin. The game's
  -- result is copied on when the slip is written; the sweep pays at resolve_at.
  CREATE TABLE IF NOT EXISTS bookie_bets (
    id            TEXT PRIMARY KEY,
    game_id       TEXT NOT NULL,
    player_id     TEXT NOT NULL,
    player_handle TEXT NOT NULL,
    team          TEXT NOT NULL,
    stake         INTEGER NOT NULL,
    odds          NUMERIC(6,2) NOT NULL,
    away_team     TEXT NOT NULL,
    home_team     TEXT NOT NULL,
    away_score    INTEGER NOT NULL,
    home_score    INTEGER NOT NULL,
    winner_team   TEXT,
    resolve_at    TIMESTAMPTZ NOT NULL,
    status        TEXT NOT NULL DEFAULT 'open',
    created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );
  CREATE INDEX IF NOT EXISTS idx_bookie_bets_open ON bookie_bets(resolve_at) WHERE status = 'open';
  CREATE INDEX IF NOT EXISTS idx_bookie_bets_player ON bookie_bets(player_id) WHERE status = 'open';

  -- ── Player-funded bounties (bounty plugin, docs/systems-bounties.md) ────────
  -- RUNTIME state: one row per contract taken out on a player's head. Escrow is
  -- debited from the backer at posting and lives ON THIS ROW until it's paid,
  -- refunded or forfeited, so a restart can neither lose nor double-pay it —
  -- the same durability rule sports_bets follows.
  --
  -- backer_id is deliberately NOT surfaced by default: a poster names nobody
  -- (see the anonymity section in docs/systems-bounties.md). unmasked_by is the
  -- list of player ids who have PAID to learn it, so the reveal survives a
  -- relog rather than being an in-memory courtesy.
  CREATE TABLE IF NOT EXISTS bounties (
    id             TEXT PRIMARY KEY,
    target_id      TEXT NOT NULL,
    target_handle  TEXT NOT NULL,
    backer_id      TEXT NOT NULL,
    backer_handle  TEXT NOT NULL,
    amount         INTEGER NOT NULL,          -- escrowed payout (fee already removed)
    fee            INTEGER NOT NULL DEFAULT 0,-- house cut, taken at posting, never refunded
    note           TEXT,                      -- the backer's line, printed on the sheet
    status         TEXT NOT NULL DEFAULT 'open',  -- open | claimed | expired | withdrawn
    posted_at      BIGINT NOT NULL,
    expires_at     BIGINT NOT NULL,
    claimed_by     TEXT,
    claimed_handle TEXT,
    claimed_at     BIGINT,
    unmasked_by    JSONB NOT NULL DEFAULT '[]'::jsonb
  );
  CREATE INDEX IF NOT EXISTS idx_bounties_open   ON bounties(target_id) WHERE status = 'open';
  CREATE INDEX IF NOT EXISTS idx_bounties_expiry ON bounties(expires_at) WHERE status = 'open';
  CREATE INDEX IF NOT EXISTS idx_bounties_backer ON bounties(backer_id)  WHERE status = 'open';

  -- A concealment cabinet's own code, once somebody has set one (plugins/concealment).
  -- The authored flags.conceal_code is only the factory code: a deploy rewrites a
  -- furniture row's flags, so a code kept there went back to the factory's on every
  -- push. No row means the cabinet is still on its factory code, and the first right
  -- entry asks for a new one. Runtime state; the content pipeline never writes it.
  CREATE TABLE IF NOT EXISTS conceal_codes (
    furniture_id TEXT PRIMARY KEY,
    code         TEXT NOT NULL,
    set_by       TEXT,
    set_at       TIMESTAMPTZ NOT NULL DEFAULT now()
  );

  -- ── Baseball league standings (sports-league plugin, docs/plugins.md) ───────
  -- RUNTIME state, not authored content: one row per team, accumulated from the
  -- broadcast's simulated games via the sports.game event. Regenerated by play,
  -- so it's deliberately NOT in CONTENT_TABLES (never exported/seeded). runs_for /
  -- runs_against are kept for tiebreakers and future World Series seeding.
  CREATE TABLE IF NOT EXISTS sports_standings (
    team          TEXT PRIMARY KEY,
    wins          INTEGER NOT NULL DEFAULT 0,
    losses        INTEGER NOT NULL DEFAULT 0,
    runs_for      INTEGER NOT NULL DEFAULT 0,
    runs_against  INTEGER NOT NULL DEFAULT 0,
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );

  -- One row per baseball SEASON. A season runs a full in-game calendar month; when
  -- the month rolls, the top two teams meet in a single-game World Series, a champion
  -- is crowned, standings reset, and the next season's row opens. Completed rows are
  -- the champions history. Also runtime state (not exported).
  CREATE TABLE IF NOT EXISTS sports_season (
    season_no    INTEGER PRIMARY KEY,
    start_month  TEXT NOT NULL,                     -- in-game 'YYYY-MM' the season began (display)
    start_date   TEXT,                              -- in-game 'YYYY-MM-DD' the season began (season clock)
    phase        TEXT NOT NULL DEFAULT 'regular',   -- regular | worldseries | complete
    finalist_a   TEXT,
    finalist_b   TEXT,
    champion     TEXT,
    runner_up    TEXT,
    champ_score  INTEGER,
    runner_score INTEGER,
    decided_at   TIMESTAMPTZ,
    start_slot   BIGINT,                            -- global game-slot the season's standings window opens at
    ws_slot      BIGINT,                            -- global slot the World Series airs / standings freeze at
    created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );
  ALTER TABLE sports_season ADD COLUMN IF NOT EXISTS start_date TEXT;
  ALTER TABLE sports_season ADD COLUMN IF NOT EXISTS start_slot BIGINT;
  ALTER TABLE sports_season ADD COLUMN IF NOT EXISTS ws_slot BIGINT;
  -- A season belongs to ONE sport. Deadball's seasons predate the column, so the
  -- default backfills them correctly and the key widens to (sport, season_no) —
  -- Cluster Puck then numbers its own seasons from 1 without colliding.
  ALTER TABLE sports_season ADD COLUMN IF NOT EXISTS sport TEXT NOT NULL DEFAULT 'baseball';
  ALTER TABLE sports_season DROP CONSTRAINT IF EXISTS sports_season_pkey;
  ALTER TABLE sports_season ADD CONSTRAINT sports_season_pkey PRIMARY KEY (sport, season_no);
  -- The roster era a season was opened in (LEAGUES[sport].era in plugins/sportsleague).
  -- When a league's era moves on, its open season closes with no champion and a fresh one
  -- opens, so a new roster starts at 0-0. NULL on every season opened before eras existed.
  ALTER TABLE sports_season ADD COLUMN IF NOT EXISTS era TEXT;
  -- Every man's toll for the season, { name: { hurt, died } }, written once when the
  -- season closes. A man's career is the sum over his league's closed seasons. NULL on
  -- seasons closed before it was kept, and on Deadball's, which hurts nobody.
  ALTER TABLE sports_season ADD COLUMN IF NOT EXISTS toll JSONB;
  -- Where every club finished the month, top first, as a list of club names, written once as
  -- the season closes from the table that seeded its final. The booth's club history reads it
  -- (plugins/broadcast/sports/club-lore.js). An empty list is a season whose table couldn't be
  -- worked out again (another roster, another sim), so it isn't tried twice.
  ALTER TABLE sports_season ADD COLUMN IF NOT EXISTS final_table JSONB;

  -- Staging for aired games so they book into the standings at END of their airing
  -- window (resolve_at), not at air-start. The game_id primary key makes booking
  -- idempotent + restart-safe: a mid-window restart re-sims the same slot but the
  -- INSERT no-ops, so no double-count and no churn. Runtime (not exported).
  CREATE TABLE IF NOT EXISTS sports_results (
    game_id     TEXT PRIMARY KEY,
    away_team   TEXT NOT NULL,
    home_team   TEXT NOT NULL,
    away_score  INTEGER NOT NULL,
    home_score  INTEGER NOT NULL,
    winner      TEXT NOT NULL,
    resolve_at  TIMESTAMPTZ NOT NULL,
    status      TEXT NOT NULL DEFAULT 'pending',   -- pending | booked
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );
  CREATE INDEX IF NOT EXISTS idx_sports_results_pending ON sports_results(resolve_at) WHERE status = 'pending';

  -- ── Flight system (flight plugin, docs/systems-flight.md) ──────────────────
  -- aircraft_types is CONTENT: one row per craft template (ultralight, scout
  -- heli, bush plane…), read by the flight plugin, editable via seed/dev panel.
  -- Never hardcode these into engine files.
  CREATE TABLE IF NOT EXISTS aircraft_types (
    id                 TEXT PRIMARY KEY,
    name               TEXT NOT NULL,
    class              TEXT NOT NULL DEFAULT 'heli',   -- ultralight|heli|prop|heavy|gunship|wreck
    takeoff_mode       TEXT NOT NULL DEFAULT 'vtol',   -- vtol|stol|strip
    seats              INTEGER NOT NULL DEFAULT 1,
    cargo_capacity     INTEGER NOT NULL DEFAULT 0,
    max_takeoff_weight INTEGER NOT NULL DEFAULT 300,
    fuel_capacity      REAL    NOT NULL DEFAULT 40,
    fuel_burn_base     REAL    NOT NULL DEFAULT 1.0,   -- base drain per tile at full throttle
    fuel_type          TEXT    NOT NULL DEFAULT 'avgas',
    altitude_ceiling   INTEGER NOT NULL DEFAULT 2,     -- 1 low | 2 cruise | 3 high
    cruise_speed       REAL    NOT NULL DEFAULT 1,     -- tiles/tick at full throttle
    handling           REAL    NOT NULL DEFAULT 0,     -- piloting-difficulty modifier
    hull_hp            INTEGER NOT NULL DEFAULT 20,
    hardpoints         INTEGER NOT NULL DEFAULT 0,
    noise              INTEGER NOT NULL DEFAULT 2,
    price_buy          INTEGER NOT NULL DEFAULT 0,
    price_rent_hourly  INTEGER NOT NULL DEFAULT 0,
    engines            INTEGER NOT NULL DEFAULT 1,     -- powerplant count (per-engine gauges + run-up)
    data               JSONB   NOT NULL DEFAULT '{}'
  );
  ALTER TABLE aircraft_types ADD COLUMN IF NOT EXISTS engines INTEGER NOT NULL DEFAULT 1;

  -- aircraft is RUNTIME state: one row per physical craft in the world. Schema is
  -- exported, rows are not (production-owned, like generators/atm_units). The
  -- aircraft owns its occupant set at runtime (in-memory, mirroring live-zone
  -- membership) -- there's deliberately NO cabin zones row; being aboard is
  -- player state and the cabin is synthesized. parked_zone_id is null when airborne.
  CREATE TABLE IF NOT EXISTS aircraft (
    id            TEXT PRIMARY KEY,
    type_id       TEXT NOT NULL REFERENCES aircraft_types(id),
    name          TEXT,                                 -- tail number / owner name
    owner_id      TEXT,                                 -- player id; null = rental/unowned stock
    corp_id       TEXT,
    map_id        TEXT NOT NULL DEFAULT 'map_world',
    grid_x        INTEGER,
    grid_y        INTEGER,
    altitude_band TEXT    NOT NULL DEFAULT 'ground',    -- ground|low|cruise|high
    heading       TEXT    NOT NULL DEFAULT 'n',
    parked_zone_id TEXT,
    fuel          REAL    NOT NULL DEFAULT 0,
    throttle      INTEGER NOT NULL DEFAULT 0,
    engine_temp   REAL    NOT NULL DEFAULT 20,
    damage        REAL    NOT NULL DEFAULT 0,           -- 0 pristine .. 1 destroyed
    airborne      INTEGER NOT NULL DEFAULT 0,
    engine_on     INTEGER NOT NULL DEFAULT 0,
    is_wreck      INTEGER NOT NULL DEFAULT 0,
    rental        INTEGER NOT NULL DEFAULT 0,           -- rental stock returns to its home field
    created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );
  CREATE INDEX IF NOT EXISTS idx_aircraft_parked ON aircraft(parked_zone_id);
  CREATE INDEX IF NOT EXISTS idx_aircraft_owner ON aircraft(owner_id);
  -- Phase B–D additions: weapons state, per-instance customization (tune/parts/
  -- livery in custom_data), and which hangar (if any) the craft is secured in.
  ALTER TABLE aircraft ADD COLUMN IF NOT EXISTS weapons_hot INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE aircraft ADD COLUMN IF NOT EXISTS custom_data JSONB NOT NULL DEFAULT '{}';
  ALTER TABLE aircraft ADD COLUMN IF NOT EXISTS hangar_id TEXT;
  ALTER TABLE aircraft ADD COLUMN IF NOT EXISTS insured INTEGER NOT NULL DEFAULT 0;

  -- Cargo/passenger contracts (flight contracts.js). A row is a live job: open
  -- on a board, then accepted (bound to a player + craft) and flown origin→dest.
  CREATE TABLE IF NOT EXISTS flight_contracts (
    id          TEXT PRIMARY KEY,
    kind        TEXT NOT NULL DEFAULT 'cargo',   -- cargo | passenger
    origin_zone TEXT NOT NULL,                   -- airfield zone id
    dest_zone   TEXT NOT NULL,                   -- airfield zone id
    cargo_name  TEXT NOT NULL,                   -- what's being hauled / who
    item_id     TEXT,                            -- optional real item delivered
    weight      INTEGER NOT NULL DEFAULT 40,
    payout      INTEGER NOT NULL DEFAULT 100,
    risk        INTEGER NOT NULL DEFAULT 1,      -- 1..5
    contraband  INTEGER NOT NULL DEFAULT 0,      -- must fly dark (transponder off)
    status      TEXT NOT NULL DEFAULT 'open',    -- open | active | delivered | failed
    player_id   TEXT,
    aircraft_id TEXT,
    accepted_at BIGINT,
    deadline_s  INTEGER NOT NULL DEFAULT 1800,   -- seconds after accept to deliver
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );
  ALTER TABLE flight_contracts ADD COLUMN IF NOT EXISTS job_type TEXT;   -- authored job flavour (freight/medevac/smuggle/exfil/…)
  CREATE INDEX IF NOT EXISTS idx_flight_contracts_origin ON flight_contracts(origin_zone, status);
  CREATE INDEX IF NOT EXISTS idx_flight_contracts_player ON flight_contracts(player_id, status);

  -- Home cargo drops (flight contracts.js) — a standing crate at an airport,
  -- offered as a "load cargo" option on embark rather than browsed off a board.
  -- dest_zone is computed per-player at load time (nearest airfield to THEIR
  -- home_zone via the zone-graph, not a fixed authored destination) and landing
  -- there completes it — the last mile home is implied, not flown.
  CREATE TABLE IF NOT EXISTS cargo_drops (
    id          TEXT PRIMARY KEY,
    label       TEXT NOT NULL,
    weight_kg   INTEGER NOT NULL DEFAULT 60,
    reward      INTEGER NOT NULL DEFAULT 200,
    origin_zone TEXT NOT NULL,
    status      TEXT NOT NULL DEFAULT 'waiting',   -- waiting | loaded | delivered | lost
    owner_id    TEXT,
    aircraft_id TEXT,
    dest_zone   TEXT,
    created_at  BIGINT NOT NULL
  );
  -- kind='fence': the fence's unlock-gated raw-drug pallets (flight/contracts.js
  -- UNLOCK_AIR_CARGO) — personal to owner_id from creation, paid in raws (contents)
  -- on delivery rather than credits.
  ALTER TABLE cargo_drops ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'standard';
  ALTER TABLE cargo_drops ADD COLUMN IF NOT EXISTS contents JSONB;
  CREATE INDEX IF NOT EXISTS idx_cargo_drops_origin ON cargo_drops(origin_zone, status);
  CREATE INDEX IF NOT EXISTS idx_cargo_drops_owner ON cargo_drops(owner_id, kind, status);

  -- AIRFIELDS — the field as a THING, not as a tile that happens to describe one.
  --
  -- Until 2026-08-02 an airfield had no row anywhere: it was twelve airfield_*
  -- flags smeared across whichever tiles happened to carry them, and the code
  -- rebuilt the entity by scanning world.zones for the tile holding the config.
  -- Two costs, both paid: fuel was authorable on the ramp OR on the hangar
  -- interior (so fieldStocks needed a fallback and the Echelon ended up with a
  -- fuels list on one tile and no fuel flag on the other), and airfield_name --
  -- a DISPLAY STRING -- was doing predicate duty in mapPoi, so a hangar interior
  -- carrying a courtesy copy of the name drew an airport marker.
  --
  -- Membership is zones.flags.airfield_id, exactly the shape regions/districts
  -- already use. Geometry stays on the tiles (which one is the ramp, where the
  -- runway centreline runs, which interior is the hangar); everything that is
  -- true of the FIELD lives here, once.
  CREATE TABLE IF NOT EXISTS airfields (
    id                TEXT PRIMARY KEY,
    name              TEXT NOT NULL,
    charter           BOOLEAN NOT NULL DEFAULT FALSE,   -- an NPC pilot flies you out
    rental            BOOLEAN NOT NULL DEFAULT FALSE,   -- self-fly hire counter
    dealer            BOOLEAN NOT NULL DEFAULT FALSE,   -- aircraft sales
    -- Fuel types stocked. NULL/absent = sells no fuel at all; this one column is the
    -- old airfield_fuel (bool) and airfield_fuels (list) collapsed — a boolean that
    -- meant "all three" plus a list that overrode it was two ways to say one thing.
    fuels             JSONB,
    vtol_only         BOOLEAN NOT NULL DEFAULT FALSE,   -- helipad: no fixed-wing, at all
    charter_vtol_only BOOLEAN NOT NULL DEFAULT FALSE,   -- only the CHARTER is VTOL-only
    residents_only    TEXT,                             -- private pad: the building whose residents it serves
    lawless           BOOLEAN NOT NULL DEFAULT FALSE,   -- outside city law
    theme             TEXT,                             -- canopy backdrop override (city|docks|yards|slag|wastes)
    surface           TEXT                              -- runway surface flavour for a rough strip
  );

  -- Ground anti-aircraft emplacements (flight combat.js). Fire on low/slow craft
  -- overflying within range. CONTENT: seeded, editable.
  CREATE TABLE IF NOT EXISTS aa_sites (
    id        TEXT PRIMARY KEY,
    zone_id   TEXT NOT NULL,                     -- surface cell it sits on (map_world)
    name      TEXT NOT NULL,
    range     INTEGER NOT NULL DEFAULT 1,        -- tiles
    damage    REAL NOT NULL DEFAULT 0.2,         -- hull fraction per hit
    accuracy  INTEGER NOT NULL DEFAULT 6,        -- opposing value in the piloting evade check
    faction   TEXT,
    active    INTEGER NOT NULL DEFAULT 1
  );
  CREATE INDEX IF NOT EXISTS idx_aa_sites_zone ON aa_sites(zone_id);

  -- Hangars (flight hangars.js) — ownable/rentable secure storage at a field.
  -- Reuses the rent cadence idea from apartments; a stored aircraft is safe.
  -- THE LONG HAUL (plugins/trucking). A truck you own, parked at a depot.
  -- Modelled on the aircraft table deliberately: an owned vehicle is a row with an owner and a
  -- place, and everything ABOUT the model (speed, trailer capacity, tank, price) lives in the TYPES
  -- table in client/game/js/panels/flight-model.js, not here — the same split airfields keep, where
  -- the tile holds a membership pointer and the row holds the facts.
  -- Deliberately NOT on the players table: per-player scalar state never gets another sparse column.
  -- (No backticks anywhere in this file: SCHEMA_SQL is a template literal and one would end it.)
  CREATE TABLE IF NOT EXISTS trucks (
    id            TEXT PRIMARY KEY,
    type_id       TEXT NOT NULL,                  -- key into flight-model.js TYPES (ground: true)
    name          TEXT,                           -- the plate/nickname on the door
    owner_id      TEXT,                           -- player id; null = dealer stock
    depot_zone    TEXT,                           -- where it's parked; null = out on a run
    fuel          REAL    NOT NULL DEFAULT 1,     -- 0..1 of the type's tank
    odometer      REAL    NOT NULL DEFAULT 0,     -- lifetime tiles, for resale and for bragging
    created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );
  CREATE INDEX IF NOT EXISTS idx_trucks_owner ON trucks(owner_id);
  CREATE INDEX IF NOT EXISTS idx_trucks_depot ON trucks(depot_zone);
  -- IMPOUND. A police lot is a depot the truck is parked at that you have to BUY it out of, which
  -- is a two-column variation on ordinary storage rather than a new concept. Null fee = not
  -- impounded; the truck is simply somewhere.
  ALTER TABLE trucks ADD COLUMN IF NOT EXISTS impound_fee INTEGER;

  -- CONDITION. The rig's own HP bar, 1 = out of the factory and 0 = it doesn't start. It's the
  -- one number the maintenance bench exists to move, and it's deliberately a truck column rather
  -- than a durability row: player_inventory.condition is about a thing you CARRY, and a truck is
  -- never in an inventory. Wear accrues on distance and on contact, flushed with the same
  -- coalesced write that already carries fuel and the odometer home (fleet.js persistTruck).
  ALTER TABLE trucks ADD COLUMN IF NOT EXISTS condition REAL NOT NULL DEFAULT 1;
  -- Everything else the bench writes: paint, the four tuning curves, fitted kits. One JSONB rather
  -- than five columns, exactly as aircraft.custom_data carries a livery and a tune — a truck is a
  -- thing you make yours, and the shape of "yours" is going to keep growing.
  ALTER TABLE trucks ADD COLUMN IF NOT EXISTS custom_data JSONB NOT NULL DEFAULT '{}'::jsonb;

  -- TRAILERS. A trailer is a thing in the world, not a boolean on a rig: you drop it and it stays
  -- dropped, somebody else can find it, and what's on it stays on it. parked_zone is where it
  -- physically is; towed_by is the truck currently under it (exactly one of the two is set, and
  -- the partial index below is what enforces one-trailer-per-truck rather than a code path
  -- remembering to check). NO BACKTICKS IN HERE — SCHEMA_SQL is a template literal, and a stray
  -- one inside a SQL comment breaks the whole module. It has happened twice.
  CREATE TABLE IF NOT EXISTS trailers (
    id            TEXT PRIMARY KEY,
    name          TEXT NOT NULL,
    owner_id      TEXT,                           -- who bought it; null = yard stock
    kg            INTEGER NOT NULL DEFAULT 1400,  -- the empty box
    rated_kg      INTEGER NOT NULL DEFAULT 3500,  -- what the deck is allowed to carry
    parked_zone   TEXT,                           -- where it's standing; null = hitched
    towed_by      TEXT,                           -- trucks.id; null = standing somewhere
    cargo         JSONB,                          -- the declared load, or null
    stash         JSONB,                          -- what's NOT on the manifest (see the weigh station)
    created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );
  -- The box's own damage bar. It's the fourth component of the damage model (plugins/trucking/
  -- damage.js) and it lives HERE rather than in the truck's bag for the reason the trailer is a row
  -- at all: a trailer outlives the tractor that towed it, gets dropped in yards, and is routinely
  -- somebody else's problem. Damage that followed the truck would heal every time you swapped boxes.
  ALTER TABLE trailers ADD COLUMN IF NOT EXISTS condition REAL NOT NULL DEFAULT 1.0;
  -- WHERE IT IS STANDING, to the tile and the degree. A trailer used to be parked in a ZONE, which
  -- is the right resolution for a room you walk into and the wrong one for a yard: every box in the
  -- lot was at the same place, so hitching was a menu rather than a manoeuvre, and there was nothing
  -- for the renderer to draw. With a pose, a dropped trailer stands exactly where the driver left it,
  -- is drawn there, and has to be BACKED UNDER. parked_zone stays and stays authoritative for which
  -- room owns it; these three say where in it. Null on an old row means "wherever the yard puts it",
  -- so nothing that already exists is stranded.
  ALTER TABLE trailers ADD COLUMN IF NOT EXISTS park_x REAL;
  ALTER TABLE trailers ADD COLUMN IF NOT EXISTS park_y REAL;
  ALTER TABLE trailers ADD COLUMN IF NOT EXISTS park_heading REAL;
  -- WHAT COLOUR IT IS, and the reason it's on the BOX rather than derived from whoever is towing
  -- it. A trailer is a thing you own, drop, come back for, and one day sell to somebody else; a
  -- colour that came off the tractor would mean the same box was two colours in one yard depending
  -- on which cab happened to be hooked to it, and would change under you the moment you unhitched.
  -- Stamped from the buyer's own cab colour at purchase (see yardBuyTrailer), repaintable after
  -- (yard paint), and null on every row written before this — which renders as plain unbranded
  -- haulage grey rather than as a hole, so nothing already standing in a yard is stranded.
  ALTER TABLE trailers ADD COLUMN IF NOT EXISTS paint JSONB;
  -- WHAT BODY IT WEARS: a trailer body id (plugins/trucking/trailer-bodies.js), fitted at the yard
  -- (yard body). On the box for the same reason the paint is: a box looks the same whoever pulls it.
  -- Null is the stock box.
  ALTER TABLE trailers ADD COLUMN IF NOT EXISTS body TEXT;
  CREATE INDEX IF NOT EXISTS idx_trailers_owner ON trailers(owner_id);
  CREATE INDEX IF NOT EXISTS idx_trailers_parked ON trailers(parked_zone);
  CREATE UNIQUE INDEX IF NOT EXISTS idx_trailers_towed ON trailers(towed_by) WHERE towed_by IS NOT NULL;

  -- BOATS. The trucks table's sibling, and deliberately its shape rather than a new one: the row is
  -- the OWNERSHIP and the TYPE is the boat, so nothing about speed, thrust, tank or price is
  -- duplicated here (it lives in flight-model.js TYPES, keyed by type_id, with water: true).
  -- NO BACKTICKS IN HERE — SCHEMA_SQL is a template literal and a stray one inside a SQL comment
  -- breaks the whole module. It has happened twice.
  CREATE TABLE IF NOT EXISTS boats (
    id            TEXT PRIMARY KEY,
    type_id       TEXT NOT NULL,                  -- key into flight-model.js TYPES (water: true)
    name          TEXT,                           -- what is painted on the transom
    owner_id      TEXT,                           -- player id; null = dealer stock
    berth_zone    TEXT,                           -- where she is tied up; null = out on the water
    fuel          REAL    NOT NULL DEFAULT 1,     -- 0..1 of the type's tank
    odometer      REAL    NOT NULL DEFAULT 0,     -- lifetime tiles
    -- THE HULL. 1 is out of the shop and 0 is matchwood. Same sense as trucks.condition and the
    -- OPPOSITE of aircraft.damage, which is why boatReadout converts once and nothing else does.
    condition     REAL    NOT NULL DEFAULT 1,
    custom_data   JSONB   NOT NULL DEFAULT '{}'::jsonb,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );
  CREATE INDEX IF NOT EXISTS idx_boats_owner ON boats(owner_id);
  CREATE INDEX IF NOT EXISTS idx_boats_berth ON boats(berth_zone);

  -- THE FISH BOX (plugins/fishing/boat.js writes it, plugins/powerboat/hold.js reads and empties
  -- it). Its own table, because a container row keeps its player_id and would count against what
  -- the owner carries. Capped by the hull's hold_kg against a running total on the live rig, so a
  -- landing costs one INSERT and no read. Read on boarding and when unloading, at no other time.
  CREATE TABLE IF NOT EXISTS boat_hold (
    id         TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
    boat_id    TEXT NOT NULL,
    item_id    TEXT NOT NULL,
    kg         REAL NOT NULL,
    species    TEXT NOT NULL,
    caught_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    x          REAL,
    y          REAL,
    depth_m    REAL
  );
  CREATE INDEX IF NOT EXISTS idx_boat_hold_boat ON boat_hold(boat_id);

  -- PODRACERS (plugins/podracer). One row per racer a player owns. Where it is between runs is
  -- park_zone, a tile in the Scarletwastes; a live run is RAM only. custom_data holds the turbines'
  -- condition (eng, [left, right]), which cables are whole (cables) and the parked heading.
  CREATE TABLE IF NOT EXISTS podracers (
    id            TEXT PRIMARY KEY,
    type_id       TEXT NOT NULL,                  -- key into podracer-model.js PODRACER_TYPES
    name          TEXT,
    owner_id      TEXT NOT NULL,
    park_zone     TEXT,
    fuel          REAL    NOT NULL DEFAULT 1,     -- 0..1 of the tank
    condition     REAL    NOT NULL DEFAULT 1,     -- the pod; 1 is new, 0 is wrecked
    custom_data   JSONB   NOT NULL DEFAULT '{}'::jsonb,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );
  CREATE INDEX IF NOT EXISTS idx_podracers_owner ON podracers(owner_id);

  CREATE TABLE IF NOT EXISTS hangars (
    id            TEXT PRIMARY KEY,
    field_zone    TEXT NOT NULL,                 -- airfield zone id
    name          TEXT NOT NULL,
    owner_id      TEXT,
    owner_org_id  TEXT,
    rent_paid_until BIGINT,
    rent_per_period INTEGER NOT NULL DEFAULT 200,
    tier          INTEGER NOT NULL DEFAULT 1,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );
  CREATE INDEX IF NOT EXISTS idx_hangars_field ON hangars(field_zone);
  CREATE INDEX IF NOT EXISTS idx_hangars_owner ON hangars(owner_id);

  -- Halcyon Assurance: per-aircraft hull insurance. A policy is a fixed-term product bought
  -- at the tower; on a covered crash it files a claim the owner collects (partial payout,
  -- minus deductible) — softening the loss without erasing it. See plugins/insurance.
  CREATE TABLE IF NOT EXISTS insurance_policies (
    id            TEXT PRIMARY KEY,
    owner_id      TEXT NOT NULL,
    aircraft_id   TEXT NOT NULL,                 -- the insured craft (aircraft.id)
    insured_value INTEGER NOT NULL,              -- agreed value, locked at purchase (type price_buy)
    premium_paid  INTEGER NOT NULL DEFAULT 0,    -- last premium charged
    expires_at    BIGINT NOT NULL,               -- epoch seconds; a lapsed policy pays nothing
    created_at    BIGINT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_ins_pol_owner ON insurance_policies(owner_id);
  CREATE INDEX IF NOT EXISTS idx_ins_pol_craft ON insurance_policies(aircraft_id);

  CREATE TABLE IF NOT EXISTS insurance_claims (
    id            TEXT PRIMARY KEY,
    owner_id      TEXT NOT NULL,
    aircraft_id   TEXT,                          -- the wrecked craft (written off on payout)
    type_id       TEXT,
    type_name     TEXT,
    reason        TEXT,
    payout        INTEGER NOT NULL,              -- net credits to collect (payout − deductible)
    deductible    INTEGER NOT NULL DEFAULT 0,
    status        TEXT NOT NULL DEFAULT 'pending', -- pending | paid | denied
    filed_at      BIGINT NOT NULL,
    paid_at       BIGINT
  );
  CREATE INDEX IF NOT EXISTS idx_ins_claim_owner ON insurance_claims(owner_id, status);

  -- ── Content-parent FK deferral + ON DELETE, applied last (every table exists) ──
  -- The content deletion pass removes rows in content tables (zones, furniture,
  -- audio/media catalog, aircraft/atm/security definitions, …). Any child FK left
  -- at the inline-created default (ON DELETE NO ACTION, non-deferrable) aborts that
  -- delete the instant a child still references the parent. Re-assert each such FK
  -- idempotently: DEFERRABLE INITIALLY DEFERRED so the check holds to COMMIT, and an
  -- ON DELETE that matches ownership — CASCADE for rows that belong to the parent
  -- (a camera lives in its zone; a deck unit IS a furniture row; an audio route/
  -- instrument is meaningless without its sample), SET NULL for loose references
  -- (a player's aircraft/apartment/spy-device outlives the retired type/zone it
  -- pointed at; a channel just loses its theme). Drop-then-add keeps it idempotent.
  ALTER TABLE aircraft DROP CONSTRAINT IF EXISTS aircraft_type_id_fkey;
  ALTER TABLE aircraft ADD CONSTRAINT aircraft_type_id_fkey
    FOREIGN KEY (type_id) REFERENCES aircraft_types(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED;
  ALTER TABLE atm_units DROP CONSTRAINT IF EXISTS atm_units_network_id_fkey;
  ALTER TABLE atm_units ADD CONSTRAINT atm_units_network_id_fkey
    FOREIGN KEY (network_id) REFERENCES atm_networks(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED;
  ALTER TABLE audio_event_routes DROP CONSTRAINT IF EXISTS audio_event_routes_sample_id_fkey;
  ALTER TABLE audio_event_routes ADD CONSTRAINT audio_event_routes_sample_id_fkey
    FOREIGN KEY (sample_id) REFERENCES audio_samples(id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED;
  ALTER TABLE audio_instruments DROP CONSTRAINT IF EXISTS audio_instruments_sample_id_fkey;
  ALTER TABLE audio_instruments ADD CONSTRAINT audio_instruments_sample_id_fkey
    FOREIGN KEY (sample_id) REFERENCES audio_samples(id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED;
  ALTER TABLE zones DROP CONSTRAINT IF EXISTS zones_audio_theme_id_fkey;
  ALTER TABLE zones ADD CONSTRAINT zones_audio_theme_id_fkey
    FOREIGN KEY (audio_theme_id) REFERENCES audio_songs(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED;
  ALTER TABLE media_deck_units DROP CONSTRAINT IF EXISTS media_deck_units_id_fkey;
  ALTER TABLE media_deck_units ADD CONSTRAINT media_deck_units_id_fkey
    FOREIGN KEY (id) REFERENCES furniture(id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED;
  ALTER TABLE media_deck_units DROP CONSTRAINT IF EXISTS media_deck_units_channel_id_fkey;
  ALTER TABLE media_deck_units ADD CONSTRAINT media_deck_units_channel_id_fkey
    FOREIGN KEY (channel_id) REFERENCES media_channels(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED;
  ALTER TABLE media_channels DROP CONSTRAINT IF EXISTS media_channels_theme_id_fkey;
  ALTER TABLE media_channels ADD CONSTRAINT media_channels_theme_id_fkey
    FOREIGN KEY (theme_id) REFERENCES media_themes(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED;
  ALTER TABLE media_cameras DROP CONSTRAINT IF EXISTS media_cameras_streaming_channel_id_fkey;
  ALTER TABLE media_cameras ADD CONSTRAINT media_cameras_streaming_channel_id_fkey
    FOREIGN KEY (streaming_channel_id) REFERENCES media_channels(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED;
  ALTER TABLE media_cameras DROP CONSTRAINT IF EXISTS media_cameras_zone_id_fkey;
  ALTER TABLE media_cameras ADD CONSTRAINT media_cameras_zone_id_fkey
    FOREIGN KEY (zone_id) REFERENCES zones(id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED;
  ALTER TABLE security_devices DROP CONSTRAINT IF EXISTS security_devices_network_id_fkey;
  ALTER TABLE security_devices ADD CONSTRAINT security_devices_network_id_fkey
    FOREIGN KEY (network_id) REFERENCES security_networks(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED;
  ALTER TABLE security_devices DROP CONSTRAINT IF EXISTS security_devices_zone_id_fkey;
  ALTER TABLE security_devices ADD CONSTRAINT security_devices_zone_id_fkey
    FOREIGN KEY (zone_id) REFERENCES zones(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED;
  ALTER TABLE apartments DROP CONSTRAINT IF EXISTS apartments_zone_id_fkey;
  ALTER TABLE apartments ADD CONSTRAINT apartments_zone_id_fkey
    FOREIGN KEY (zone_id) REFERENCES zones(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED;

  -- Runtime exit wiring layered over authored zones.exits (merged at world
  -- load). zones.exits is a content column — a zone re-deploy resets it, so
  -- play-time systems that wire exits (generator install creating a utility
  -- room) record the wiring here instead, where the deploy can't touch it.
  CREATE TABLE IF NOT EXISTS zone_exit_overrides (
    zone_id TEXT NOT NULL,
    direction TEXT NOT NULL,
    target_zone TEXT NOT NULL,
    source TEXT,
    created_at BIGINT DEFAULT EXTRACT(EPOCH FROM NOW()),
    PRIMARY KEY (zone_id, direction, target_zone)
  );

  -- Runtime home relocation layered over the authored npcs.home_zone (merged at
  -- world load). Exactly the zone_exit_overrides problem in a different column:
  -- home_zone is CONTENT and is NOT in the npcs excludeColumns, so a content
  -- deploy upserts the authored value back over anything runtime wrote — a
  -- defector walked to safety would reappear at her old desk on the next deploy.
  -- Recording the move here puts it somewhere the deploy can't reach.
  -- One row per NPC: an NPC has one home, so relocating twice is an UPSERT
  -- rather than a second row to reconcile.
  CREATE TABLE IF NOT EXISTS npc_home_overrides (
    npc_id TEXT PRIMARY KEY,
    home_zone TEXT NOT NULL,
    source TEXT,
    reason TEXT,
    created_at BIGINT DEFAULT EXTRACT(EPOCH FROM NOW())
  );

  -- Graffiti (graffiti plugin): one tag per WALL, sprayed onto any face of a
  -- building on a tile next to you. A wall is the pair (zone_id, target_zone_id):
  -- the zone you STAND in, because that's the room it gets read from, and the
  -- building you paint, because an alley has a building on each side and each side
  -- takes its own tag. For an interior both are the room. Painting over is an
  -- UPSERT, so this table can never exceed one row per wall in the world.
  -- day_index is the game-day it went up (zone-filth.js gameDayIndex); expiry is
  -- derived from it lazily on read, so there's no tick and a restart can't wipe
  -- the city's walls. Runtime data, never content.
  CREATE TABLE IF NOT EXISTS zone_graffiti (
    zone_id TEXT NOT NULL,
    target_zone_id TEXT NOT NULL,
    target_name TEXT,
    author_id TEXT,
    author_handle TEXT,
    text TEXT NOT NULL,
    day_index INTEGER,
    created_at BIGINT DEFAULT EXTRACT(EPOCH FROM NOW()),
    PRIMARY KEY (zone_id, target_zone_id)
  );
  -- The key was the street tile alone until 2026-09-30, when tags stopped being
  -- fronts only. Every row written before then has a target, but the backfill
  -- makes sure, since a key column can't hold a null.
  UPDATE zone_graffiti SET target_zone_id = zone_id WHERE target_zone_id IS NULL;
  ALTER TABLE zone_graffiti DROP CONSTRAINT IF EXISTS zone_graffiti_pkey;
  ALTER TABLE zone_graffiti ADD CONSTRAINT zone_graffiti_pkey PRIMARY KEY (zone_id, target_zone_id);
  -- Per-letter colour and weight, as RUNS ([{n,c,f}]) rather than markup. The text
  -- column keeps its contract untouched — escaped on the way in, stored escaped —
  -- and style rides alongside it as data that can only ever hold a validated
  -- #rrggbb and a four-bit flag, so there's no markup in a room description to
  -- parse and none to get wrong. NULL is an ordinary unstyled tag.
  ALTER TABLE zone_graffiti ADD COLUMN IF NOT EXISTS style JSONB;
  -- The throw-up letterform the player picked in the spray can (bubble, round, block or
  -- sharp; the list is TAG_FACES in client/shared/tag-strokes.js). NULL means none was
  -- picked and the renderer rolls one off the wall, as it does for the city's own paint.
  ALTER TABLE zone_graffiti ADD COLUMN IF NOT EXISTS face TEXT;
  -- The special finish a piece was sprayed in (chrome, gold, holo, glow or neon; the list is
  -- TAG_FINISHES in client/shared/tag-strokes.js). NULL is ordinary paint.
  ALTER TABLE zone_graffiti ADD COLUMN IF NOT EXISTS finish TEXT;
  -- Where on a room's own wall a tag sprayed in ROOM went: { u, v, y, n } in metres in the
  -- Room Stage's frame, n the wall's inward normal ('u+', 'u-', 'v+', 'v-'). Validated by
  -- safeSpot in plugins/graffiti/paint.js. NULL for a street wall (GLASS solves where on a
  -- facade the paint goes) and for a room tag sprayed from the log, which ROOM places itself.
  ALTER TABLE zone_graffiti ADD COLUMN IF NOT EXISTS spot JSONB;
  -- What the piece is painted on: { k, c }, k a backing off TAG_BACKS (client/shared/tag-strokes.js:
  -- cloud, bubbles, burst, splat, panel, stripes, halftone, stars, extrude, none) and c an optional
  -- #rrggbb. Validated by safeBack in plugins/graffiti/paint.js. NULL lets the wall roll both.
  ALTER TABLE zone_graffiti ADD COLUMN IF NOT EXISTS back JSONB;

  -- Saved sprays (graffiti plugin): a player's own designs, kept off the wall. The
  -- spray-can dialog is a design tool, and a design you can't put away is one you
  -- only ever make once — this is where "load" comes from. Same {text, style} pair
  -- as the wall, so a saved spray and a sprayed tag are the same object in two
  -- places. Per-player and capped in code (SAVE_CAP). Runtime data, never content.
  CREATE TABLE IF NOT EXISTS player_sprays (
    id SERIAL PRIMARY KEY,
    player_id TEXT NOT NULL,
    name TEXT NOT NULL,
    text TEXT NOT NULL,
    style JSONB,
    created_at BIGINT DEFAULT EXTRACT(EPOCH FROM NOW())
  );
  -- A saved design keeps its letterform too, same as the wall.
  ALTER TABLE player_sprays ADD COLUMN IF NOT EXISTS face TEXT;
  ALTER TABLE player_sprays ADD COLUMN IF NOT EXISTS finish TEXT;
  ALTER TABLE player_sprays ADD COLUMN IF NOT EXISTS back JSONB;
  CREATE INDEX IF NOT EXISTS idx_player_sprays_player ON player_sprays(player_id);

  -- Economy ledger (economy-ledger plugin): append-only record of every credit
  -- mutation that flows through economy.js adjustCredits, keyed by a short
  -- reason label. Raw-SQL credit writes that bypass economy.js are NOT here —
  -- they surface as "unattributed drift" between daily snapshots and the
  -- ledger sum in the economy report. Runtime data, never exported as content.
  CREATE TABLE IF NOT EXISTS economy_ledger (
    id BIGSERIAL PRIMARY KEY,
    player_id TEXT NOT NULL,
    delta INTEGER NOT NULL,
    reason TEXT,
    credits_after INTEGER,
    created_at BIGINT DEFAULT EXTRACT(EPOCH FROM NOW())
  );
  CREATE INDEX IF NOT EXISTS idx_economy_ledger_created ON economy_ledger(created_at);
  CREATE INDEX IF NOT EXISTS idx_economy_ledger_reason ON economy_ledger(reason);

  -- Daily circulation snapshots (taken on environment.dayRollover): totals of
  -- every credit pool. Snapshot deltas minus ledger sums = unattributed flows.
  CREATE TABLE IF NOT EXISTS economy_snapshots (
    id BIGSERIAL PRIMARY KEY,
    game_date TEXT,
    player_credits BIGINT NOT NULL,
    player_bank BIGINT NOT NULL,
    org_treasury BIGINT NOT NULL,
    vendor_credits BIGINT NOT NULL,
    atm_cash BIGINT NOT NULL,
    created_at BIGINT DEFAULT EXTRACT(EPOCH FROM NOW())
  );

  -- TRADING CARDS (plugins/cards). A card is a frozen snapshot of somebody —
  -- a player who minted themselves, or an NPC/enemy struck from world content
  -- when a series opened. text_blocks holds the RENDERED strings, never a
  -- recipe: an item renamed in content later must not rewrite an old card.
  -- pool_weight 0 = never appears in a pack (the admin-only 'architect' rank).
  CREATE TABLE IF NOT EXISTS cards (
    id           SERIAL PRIMARY KEY,
    series       INTEGER NOT NULL DEFAULT 1,
    serial       INTEGER NOT NULL,
    subject_type TEXT NOT NULL,
    subject_ref  TEXT NOT NULL,
    subject_name TEXT NOT NULL,
    body         TEXT,
    spec         JSONB NOT NULL DEFAULT '{}',
    text_blocks  JSONB NOT NULL DEFAULT '{}',
    rarity       TEXT NOT NULL DEFAULT 'common',
    power        INTEGER NOT NULL DEFAULT 0,
    zone_id      TEXT,
    pool_weight  REAL NOT NULL DEFAULT 0,
    minted_at    BIGINT DEFAULT EXTRACT(EPOCH FROM NOW()),
    UNIQUE (series, serial)
  );
  CREATE TABLE IF NOT EXISTS card_holdings (
    player_id  TEXT NOT NULL,          -- players.id is TEXT
    card_id    INTEGER NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
    qty        INTEGER NOT NULL DEFAULT 1,
    first_got  BIGINT DEFAULT EXTRACT(EPOCH FROM NOW()),
    PRIMARY KEY (player_id, card_id)
  );
  -- Sports cards (plugins/cards/sports.js): one row per card pulled from a Deadball or
  -- Cluster Puck sleeve. card is the whole card as printed, his season frozen at the
  -- moment the pack was bought, so two copies of one man can differ.
  CREATE TABLE IF NOT EXISTS sports_cards (
    id         SERIAL PRIMARY KEY,
    player_id  TEXT NOT NULL,
    league     TEXT NOT NULL,
    subject    TEXT NOT NULL,
    edition    TEXT NOT NULL DEFAULT 'base',
    card       JSONB NOT NULL,
    pulled_at  BIGINT DEFAULT EXTRACT(EPOCH FROM NOW())
  );
  CREATE INDEX IF NOT EXISTS idx_sports_cards_owner ON sports_cards(player_id, league);
  CREATE INDEX IF NOT EXISTS idx_cards_pool ON cards(series, pool_weight);
  CREATE INDEX IF NOT EXISTS idx_cards_subject ON cards(subject_type, subject_ref);

  -- Player feedback (plugins/feedback): one row per report sent from the header
  -- button or the feedback verb. Classed 'player' in the content registry, so
  -- its rows are never exported.
  -- SET NULL keeps a report after its sender's row goes. The inbox list never
  -- selects the two JSONB columns; the detail view reads them one row at a time.
  CREATE TABLE IF NOT EXISTS player_feedback (
    id         BIGSERIAL PRIMARY KEY,
    player_id  TEXT REFERENCES players(id) ON DELETE SET NULL,
    handle     TEXT,
    category   TEXT NOT NULL,
    body       TEXT NOT NULL,
    zone_id    TEXT,
    server_ctx JSONB,
    client_ctx JSONB,
    status     TEXT NOT NULL DEFAULT 'open',
    staff_note TEXT,
    created_at BIGINT NOT NULL DEFAULT EXTRACT(EPOCH FROM NOW())
  );
  CREATE INDEX IF NOT EXISTS idx_player_feedback_status ON player_feedback(status, created_at DESC);

  -- Hot-path indexes: per-zone entity fetches (room render), container lookups,
  -- and jsonb tag gates. Kept at the end of the script — some indexed columns
  -- (items.tags, doors.tags) are added by ALTERs above, so a fresh DB must
  -- create the tables/columns first.
  CREATE INDEX IF NOT EXISTS idx_furniture_zone ON furniture(zone_id);
  CREATE INDEX IF NOT EXISTS idx_doors_zone ON doors(zone_id);
  CREATE INDEX IF NOT EXISTS idx_npcs_zone ON npcs(zone_id);
  CREATE INDEX IF NOT EXISTS idx_npcs_home_zone ON npcs(home_zone);
  CREATE INDEX IF NOT EXISTS idx_player_inventory_container ON player_inventory(container_id);
  CREATE INDEX IF NOT EXISTS idx_items_tags_gin ON items USING GIN (tags);
`;

export async function applySchema() {
  await query(SCHEMA_SQL);
  console.log('✓ Schema applied (Postgres)');
}

// Only auto-run when invoked directly (npm run db:schema), not when imported.
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  applySchema()
    .then(() => process.exit(0))
    .catch(e => { console.error(e); process.exit(1); });
}
