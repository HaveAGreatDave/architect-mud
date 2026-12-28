import { query } from '../models/db.js';
import { packedRows } from '../models/boot-pack.js';
import { neighborZoneIds, primaryExits, allExits, addExit, removeExit } from './exits.js';
import { OPPOSITE, DIR_OFFSET } from './directions.js';
import { titleCaseName, composeRoomName } from './text.js';
import { districtFor, loadDistricts, registerZoneLookup } from './districts.js';
import { isSanctuary, getZoneRadiation } from './zone-tags.js';
import { shutStatus, lockedOnLink } from './movement-gates.js';
import { hasTag } from './tags.js';
import { registerProtectionProvider } from './protection.js';
import { zoneDanger, enemyThreat } from './danger.js';
import { resolveTerrain, resolveDefault, buildingIconSvg, BUILDING_TYPE_ICON, PROP_DEFAULTS, coerceProp, deriveWorld } from '../../scripts/content/derive.mjs';
// The terrain palette off the checkout. Server code already reads content/ this
// way (routes.js for the editor's swatches, plugins/audio for its sample blobs);
// loadZoneRender needs it to derive rather than re-read what the build resolved.
import { readPalette } from '../../scripts/content/lib.mjs';
// Authored columns sourced from the checkout rather than from Neon — see
// docs/architecture.md → "A seventh: read it off the checkout".
import { contentColumn } from '../models/content-column.js';

// In-memory world state — same as before, DB is source of truth
const world = {
  zones: new Map(),
  players: new Map(),
  enemies: new Map(),
  npcs: new Map(),
  corpses: new Map(),
  spawnTimers: new Map(),
  apartments: new Map(), // zoneId -> apartment row
  doors: new Map(),      // id -> door row
  orgs: new Map(),       // orgId -> org row + { ranks: [...] }
  orgMembers: new Map(), // playerId -> { org_id, rank_id, permissions }  (one corp per player)
  zoneControl: new Map(),// zoneId -> zone_control row (territory: controller + influence grip)
  orgAssets: new Map(),  // zoneId -> [org_assets rows] (corp investment: extractor/turret)
  orgVentures: new Map(),// zoneId -> org_ventures row (Corporate Assets: corp-owned operating businesses)
  orgRackets: new Map(), // npcId -> org_rackets row (protection rackets on NPC shops)
  maps: new Map(),       // mapId -> maps row (parent_zone_id links an interior to its overworld tile)
  furniture: new Map(),  // id -> furniture row (write funnel below keeps it in sync; DB stays SoT)
  regions: new Map(),    // regionId -> regions row (spatial world-map places; member zones carry flags.region_id)
  airfields: new Map(),  // airfieldId -> airfields row (member tiles carry flags.airfield_id; see airfieldOf)
  transientZones: new Set(), // ids of synthetic (non-DB) zones injected at runtime — see registerTransientZone
  render: new Map(),     // zoneId -> zone_derived row (GENERATED presentation; see below)
  connections: new Map(),// connectionId -> connections row (AUTHORED; see getDoorForEdge)
};

// Last-resort home for an NPC whose current AND home zones were both deleted
// (e.g. by a map conversion): the embassy lobby, the world's stable anchor.
const ORPHAN_NPC_FALLBACK_ZONE = 'zone_residential_lobby';

// Global ambient event pool, keyed by theme.
let globalAmbientPool = {}; // theme -> string[]
// Per-zone: last N ambient event strings shown (to avoid repeats).
const zoneRecentAmbients = new Map(); // zoneId -> string[]
const RECENT_AMBIENT_WINDOW = 5;

// Per-zone: loudness of last loud sound, expires after a few seconds.
// Quieter ambients are suppressed while a loud sound is "in the air".
const zoneInterruptLoudness = new Map(); // zoneId -> { loudness, expiresAt }

// Battlecry type cooldown: if one enemy of a type shouts, suppress others of the same type for 10 s.
const battleCryTypeCooldowns = new Map(); // templateId -> timestamp
// Battlecry zone cooldown: if any enemy in a zone shouts, suppress all zone battle cries for 30 s.
const battleCryZoneCooldowns = new Map(); // zoneId -> timestamp

// Sanctuary zones are combat-protected — published through the generic
// protection substrate so the attack/loot/steal/shove laws never know the
// source (same seam housing forcefields use). This is the enforced PvP law:
// PvP is on everywhere, sanctuary carves out civilization.
registerProtectionProvider((zoneId) => {
  const z = world.zones.get(zoneId);
  if (z && isSanctuary(z)) return { reason: 'sanctuary' };
}, 'engine:sanctuary');

export async function initWorld() {
  await loadZones();
  await applyExitOverrides();
  applyWings();
  await loadNpcs();
  await loadSpawnTemplates();
  computeAllZoneThreat();
  await loadApartments();
  await loadGlobalAmbients();
  await loadConnections();
  await loadDoors();
  await loadFurniture();
  await loadOrgs();
  await loadZoneControl();
  await loadOrgAssets();
  await loadOrgVentures();
  await loadOrgRackets();
  await loadMaps();
  await loadRegions();
  await loadAirfields();
  await loadDistrictRegistry();
  await loadZoneRender();
  await loadPlayerCorpses();
  console.log(`✓ World loaded: ${world.zones.size} zones, ${world.npcs.size} NPCs, ${world.apartments.size} apartments, ${world.doors.size} doors, ${world.orgs.size} orgs`);
}

async function loadMaps() {
  const { rows } = await query('SELECT * FROM maps').catch(() => ({ rows: [] }));
  world.maps.clear();
  for (const row of rows) world.maps.set(row.id, row);
}

export function getMap(mapId) { return world.maps.get(mapId) || null; }

// ── WHAT IS AROUND A TILE ─────────────────────────────────────────────────────
//
// How many of a tile's eight neighbours are buildings, and does it touch water. Two facts, and
// between them they say whether somewhere is a street, a quayside or open country — which is a
// different question from what the ground is PAINTED, and the one the fauna table actually wants.
// The rule that turns these two numbers into a place lives in client/shared/birds.js so the
// renderer reaches the identical answer from its own map window.
//
// ⚠ INDEXED ONCE, LAZILY, BECAUSE THIS IS READ ON THE EVERY-MOVE PATH. A scan of world.zones per
// room description is exactly the thing the read-tier rule forbids. The index is a property of the
// MAP rather than of play — buildings do not move — so it is built on first ask and dropped
// whenever zones are reloaded.
let _tileIdx = null;
export function clearTileIndex() { _tileIdx = null; _placed = null; }
function tileIndex() {
  if (_tileIdx) return _tileIdx;
  _tileIdx = new Map();
  for (const z of world.zones.values()) {
    if (z.grid_x == null || z.grid_y == null) continue;
    if (z.grid_x === 0 && z.grid_y === 0) continue;          // 0,0 is unset, never a tile
    _tileIdx.set(`${z.map_id}|${z.grid_x},${z.grid_y},${z.grid_z ?? 0}`, z);
  }
  return _tileIdx;
}

// Every authored zone standing on a grid tile, by map, floor and tile, for the reads a step makes: the minimap's window
// round you and whether the world stops here (voidwalking isMapRim). Unlike the index above it keeps every zone on a
// tile, and 0,0 too. An entry is [the zone's place in the Map, its id], so a caller can keep the Map's order.
// ⚠ TRANSIENT ROOMS ARE NEVER IN IT. Dropped with the index above, and built again if the count of zones changes.
let _placed = null, _placedCount = -1;
function placedIndex() {
  const count = world.zones.size - world.transientZones.size;
  if (_placed && _placedCount === count) return _placed;
  _placed = new Map(); _placedCount = count;
  let n = 0;
  for (const [id, z] of world.zones) {
    n++;
    if (!z.map_id || z.grid_x == null || z.grid_y == null || world.transientZones.has(id)) continue;
    const key = `${z.map_id}|${z.grid_z ?? 0}|${z.grid_x},${z.grid_y}`, had = _placed.get(key);
    if (had) had.push([n, id]); else _placed.set(key, [[n, id]]);
  }
  return _placed;
}
/** Is any authored zone placed on this tile of a map? */
export function isPlacedTile(mapId, x, y, z = 0) { return placedIndex().has(`${mapId}|${z}|${x},${y}`); }

// ── SET ASIDE ────────────────────────────────────────────────────────────────
// A building moved off the world onto the holding map, `map_set_aside`, to make room for something
// else, with its rooms kept whole (docs/proposals/hughson-coliseum.md). Nothing there connects to
// the world, so nothing should send a player there: a courier run, a GPS route. Its tiles carry
// real-looking grid numbers on their own map, so a test that only rejects 0,0 lets them in; the
// rooms inside are on their own interior maps and are known by their facade.
export function isSetAside(zone) {
  if (!zone) return false;
  if (zone.map_id === 'map_set_aside') return true;
  return !!zone.parent_zone && world.zones.get(zone.parent_zone)?.map_id === 'map_set_aside';
}

/** The zone on a grid tile of a map, from the same lazy index. Sync and query-free. */
export function zoneAtTile(mapId, x, y, z = 0) {
  return tileIndex().get(`${mapId}|${x},${y},${z}`) || null;
}

/** { bld, shore } for a tile — the two facts `placeOf` needs. */
export function tileSurroundings(zone) {
  if (!zone || zone.grid_x == null || zone.grid_y == null) return { bld: 0, shore: false };
  if (zone.grid_x === 0 && zone.grid_y === 0) return { bld: 0, shore: false };
  const idx = tileIndex();
  const z0 = zone.grid_z ?? 0;
  let bld = 0, shore = false;
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dy) continue;
      const n = idx.get(`${zone.map_id}|${zone.grid_x + dx},${zone.grid_y + dy},${z0}`);
      if (!n) continue;
      if (n.flags?.is_building || n.flags?.building_type) bld++;
      if (n.flags?.terrain === 'water') shore = true;
    }
  }
  return { bld, shore };
}

// Spatial regions (the World Editor's named world-map places: Coldwater Basin, The
// Reach…). A small, cold table — cached in RAM so runtime readers (e.g. the flight
// target guide) can resolve a member zone's region name without a DB round trip.
// Refreshed on reloadMaps() so a region create/move publish shows up without a reboot.
async function loadRegions() {
  const { rows } = await query('SELECT * FROM regions').catch(() => ({ rows: [] }));
  world.regions.clear();
  for (const row of rows) world.regions.set(row.id, row);
}

// Land-use districts (the neighbourhood a tile reads as). Held by the districts
// module rather than on `world`, because every consumer already imports districtFor
// from there — and that function is sync by contract, so the rows have to be in
// memory before the first move command. One query, at boot, like regions.
async function loadDistrictRegistry() {
  const { rows } = await query('SELECT * FROM districts ORDER BY sort, id').catch(() => ({ rows: [] }));
  const n = loadDistricts(rows);
  // districtFor needs to read a tile's parent to give an interior its building's
  // district, and cannot import this module without closing a cycle. Injected here,
  // once, beside the registry it belongs to.
  registerZoneLookup(getZone);
  // Silence here would be the bad kind: with an empty registry every tile answers
  // with the unloaded placeholder, which reads in-game as a district with no name.
  if (!n) console.warn('⚠ no districts loaded — run npm run content:import (or db:schema for the table)');
}
// ── Everything the build resolved (zone_derived) ────────────────────────────
// Built by content:import's derive pass, never authored.
//
// DERIVED AT BOOT, NOT READ BACK (2026-08-22). This used to be
// `SELECT * FROM zone_derived` — 17,266 rows and ~5.7MB pulled out of Neon on
// every cold start, which on a free instance that spins down when empty is
// several times a day on top of every deploy reboot. It was the largest single
// thing standing between a boot and the network-transfer cap.
//
// The read was never buying anything. `deriveWorld` is PURE by contract (see the
// header of scripts/content/derive.mjs — no DB, no fs, no clock, no RNG), its
// zone/region/connection inputs are already in RAM by the time this runs (it is
// the last step of initWorld), and the only remaining input is the terrain
// palette, which is a file on the checkout. So the row we were paying to fetch
// is a value we can already compute, from the same function CI calls.
//
// It also deletes a drift class. The stored table is a CACHE OF A PURE FUNCTION,
// and it goes stale whenever derive.mjs changes without a re-import: measured
// against a dev DB on 2026-08-22, every one of 5,867 rows was missing the
// `passable`/`climbable`/`thermal` props added after its import, and 64 were
// missing `spec.curtain` — with ZERO disagreements on any value both copies had.
// Deriving here means the rows can never lag the code that reads them.
//
// The TABLE stays, and CI still writes it: `apiGetMap` joins it for the editor,
// and populating it is an INSERT (ingress), which is not what the cap counts.
// This is only about who reads it at boot.
//
// Cached in RAM because every minimap frame and every map payload reads it — a
// per-tile query would be the worst kind of hot path. It only changes when a
// build runs, and content:import refreshes it.
async function loadZoneRender() {
  world.render.clear();
  POI_STATIC.clear(); // POI is flags + adjacency; a build changes both

  // The palette is the one input that isn't already in memory. A missing or
  // unreadable content/ tree is the ONLY reason to fall back to the table —
  // and never a silent one, because deriving with an empty palette would
  // resolve every tile to the bottom rung and quietly repaint the world.
  // readPalette returns null when the file is absent and THROWS when it is
  // present but malformed. Those are different problems, and collapsing them
  // would report a JSON syntax error as "no content tree" — the one message
  // that sends you looking in the wrong place.
  let palette = null;
  try {
    palette = readPalette();
  } catch (e) {
    console.error(`[world] terrain palette unreadable — ${e.message}`);
  }

  if (palette) {
    const t0 = Date.now();
    // Connections are passed even though only projectEdges reads them and
    // nothing reads zone_edges at runtime: this call stays identical to the one
    // content:import makes, so there is one derive with one set of inputs rather
    // than a boot variant that could drift from the build variant.
    const { render } = deriveWorld({
      zones: [...world.zones.values()],
      regions: getAllRegions(),
      connections: [...world.connections.values()],
      palette,
    });
    for (const [zoneId, row] of render) world.render.set(zoneId, row);
    console.log(`✓ zone_derived: ${render.size} tiles derived in RAM (${Date.now() - t0}ms, 0 rows read)`);
    return;
  }

  console.warn('[world] no terrain palette on disk — falling back to reading zone_derived from the DB.');
  const { rows } = await query('SELECT * FROM zone_derived').catch(() => ({ rows: [] }));
  for (const row of rows) world.render.set(row.zone_id, row);
  if (!rows.length) {
    console.warn('[world] zone_derived is empty — run `npm run map:derive`. Tiles will render with no fill.');
  }
}
export { loadZoneRender };

// The derived row for a tile. Renderers read THIS and nothing else: falling back
// to zones.marker here is how a map ends up drawing a marker nobody authored
// (commit 36f1b8f3). Returns null for a transient/synthetic zone, which has no
// row by construction.
export function renderOf(zoneId) { return world.render.get(zoneId) || null; }
export function specOf(zoneId) { return world.render.get(zoneId)?.spec || null; }

// The tile's resolved GAMEPLAY properties (terrain preset ∪ tile-flag override) —
// see docs/proposals/terrain-property-presets.md. Gameplay asks the capability it
// means (`propsOf(id).swimmable`), never what the tile is painted.
//
// Falls back to the DEFAULTS rather than `{}` so a tile with no derived row reads
// as ordinary solid ground instead of as every-property-undefined.
//
// A TRANSIENT zone has no derived row by construction (the void-travel waste rooms,
// a dreamscape, anything registerTransientZone builds), and the defaults alone would
// silently drop what it authored — a generated pool registered `underwater` read as
// dry land, because nothing had resolved it. So the override rung is applied here,
// with derive's own coercion, for that case only. The terrain PRESET rung is not
// reachable from the engine — it needs the palette, which is a build-time input —
// so a transient zone gets what it says about itself and nothing more.
export function propsOf(zoneId) {
  const props = world.render.get(zoneId)?.props;
  if (props) return props;
  const flags = world.zones.get(zoneId)?.flags;
  if (!flags) return PROP_DEFAULTS;
  let out = null;
  for (const key of Object.keys(PROP_DEFAULTS)) {
    if (!(key in flags)) continue;
    out ||= { ...PROP_DEFAULTS };
    out[key] = coerceProp(key, flags[key]);
  }
  return out || PROP_DEFAULTS;
}

export function getRegion(id) { return world.regions.get(id) || null; }
export function getAllRegions() { return [...world.regions.values()]; }

// Airfields — five rows, boot-loaded, for the same reason districts are: every
// flight service resolves a field before it does anything, and mapPoi runs on the
// move path. SYNC BY CONTRACT; never add a query behind airfieldOf().
async function loadAirfields() {
  const { rows } = await query('SELECT * FROM airfields').catch(() => ({ rows: [] }));
  world.airfields.clear();
  for (const row of rows) world.airfields.set(row.id, row);
}

// The airfield a tile belongs to, or null. Takes a zone OBJECT or a zone id, and
// resolves the membership pointer — `flags.airfield_id` — exactly the way
// regionForZone resolves flags.region_id.
//
// A tile carrying an airfield_id that no longer has a row answers null rather than
// a half-built object: a deleted field must read as "no field here", which is the
// one answer every caller already handles (fieldFor returns null for a private pad
// the player can't use, and every service gates on that).
export function airfieldOf(zoneOrId) {
  const zone = typeof zoneOrId === 'string' ? world.zones.get(zoneOrId) : zoneOrId;
  const id = zone?.flags?.airfield_id;
  return id ? world.airfields.get(id) || null : null;
}
export { loadAirfields };

// The region a tile belongs to, for resolveDefault's region rung. Membership is
// flags.region_id (docs/reference/land-taxonomy.md) — outdoor tiles carry it,
// interiors generally don't, and a tile without one simply falls through to the
// global default. Two Map lookups, no query: safe on any path a zone object
// already reached.
export function regionForZone(zone) {
  const id = zone?.flags?.region_id;
  return id ? world.regions.get(id) || null : null;
}

// Maps are loaded at boot; the dev-panel add-room route calls this so a new
// building becomes enterable without a reboot, and the region cache refreshes in
// lockstep.
export async function reloadMaps() { await loadMaps(); await loadRegions(); await loadAirfields(); await loadZoneRender(); }

// The interior map whose parent tile is this zone (i.e. this zone is a
// building facade). Linear scan — the maps table is tiny.
export function getMapByParentZone(zoneId) {
  for (const m of world.maps.values()) if (m.parent_zone_id === zoneId) return m;
  return null;
}

// A building tile players never stand on: moving onto it auto-forwards into
// its interior map's entry zone (zone redesign Phase 5). OPT-IN via the
// `facade` zone tag — deliberately not inferred from is_building + interior
// map, because every existing building tile in the world is a real street
// zone that HOSTS a building (Tin Lane, Muster Yard, Foundry Cut…); inferring
// would sever the street network. The zone planner stamps `facade` on the
// building tiles it generates; hand-built ones opt in through the Zone Tags
// editor. A facade tag without a linked interior map stays standable.
export function isEnterableFacade(zone) {
  if (!hasTag(zone, 'facade')) return false;
  const m = getMapByParentZone(zone.id);
  return !!(m?.entry_zone_id && world.zones.has(m.entry_zone_id));
}

// The rooftop-footprint table and `buildingIconSvg` now live in derive.mjs, next to
// the rest of the tile stack, and are re-exported here so existing importers are
// unaffected. Same move `resolveTerrain` made, for the same reason: a build that
// resolves presentation must resolve it the way the engine always did, and the only
// way to guarantee that is one copy.
export { buildingIconSvg, BUILDING_TYPE_ICON };
// The tile's own building type (facade-gated), for the map's labels/icons overlay —
// null for streets, water, interiors and anything that isn't a building facade.
export function buildingTypeOf(zone) {
  if (!zone || !hasTag(zone, 'facade')) return null;
  return (zone.flags?.building_type || '').toLowerCase() || null;
}

// -- Map landmark category (POI) ---------------------------------------------
// The single most salient landmark at a tile, as a category key. One derivation,
// two consumers: the full map (movement.js, which hangs a glyph off it) and the
// sidebar minimap (which tints a building footprint by it, so a player scanning
// the map can find the airfield, the depot or a shop without reading a label).
//
// Priority is "what matters most here" order, and it is deliberately SPARSE - most
// tiles return null.
//
// The chain is split in two because one clause in the middle of it is LIVE: a vendor
// NPC can walk. Everything above and below that clause is a function of flags and
// building types, which only a build changes, so it is memoized per zone and cleared
// when the world reloads. The vendor scan is one zone's NPC list, and it only runs when
// nothing static outranked it.
const POI_STATIC = new Map(); // zone id -> { high, low }
const POI_POWER_RE = /coolant|turbine|reactor|powerplant/i;
// building_type -> POI class. The classes are deliberately COARSE: a legend is read at a
// glance, and twenty rows of it is a document. Related things that a player is looking for
// the same way share a colour, and the two pairs that are near-neighbours in kind (freight
// depot and fuel stop, restaurant and grocery) are near-neighbours in hue.
const POI_BY_BUILDING = {
  // Somewhere people live. A hotel is in here because the Embassy is a place with rooms
  // that happens to have a bar, not a bar that happens to have rooms.
  apartment: 'residence', residential: 'residence', hotel: 'residence', hostel: 'residence',
  restaurant: 'restaurant', diner: 'restaurant', noodle_bar: 'restaurant', chip_shop: 'restaurant', coffee_shop: 'restaurant',
  // Food you carry out, one hue over from food you sit down to.
  grocery: 'grocery', bodega: 'grocery', butcher: 'grocery',
  // Everything else with a shelf and a till.
  shop: 'shops', store: 'shops', dept_store: 'shops', hardware: 'shops',
  outfitter: 'shops', mercantile: 'shops', gun_shop: 'shops', blade_shop: 'shops',
  comic_shop: 'shops', boutique: 'shops', kitchenware: 'shops', chem_supply: 'shops',
  fence: 'shops', bank: 'shops', assay: 'shops',
  bar: 'nightlife', honkytonk: 'nightlife', club: 'nightlife', nightclub: 'nightlife',
  casino: 'nightlife', bathhouse: 'nightlife',
  clinic: 'medical', asc_clinic: 'medical', clone: 'medical',
  civic: 'civic', church: 'civic', police: 'civic',
  foundry: 'industry', fabrication: 'industry', industrial: 'industry',
  junkyard: 'industry', greenhouse: 'industry', dynamo: 'industry',
  truck_depot: 'depot', freight_office: 'depot', freight_forwarder: 'depot',
  forwarder: 'depot', container_yard: 'depot', warehouse: 'depot',
  cold_storage: 'depot', wharf: 'depot',
  // Fuel is its own class rather than a depot: a driver looking for a tank is not
  // looking for a freight office, and on the map the two are one hue apart.
  fuel_yard: 'fuel', gas_station: 'fuel', fuel_station: 'fuel', charging_station: 'fuel',
  hangar: 'airfield', control_tower: 'airfield', arrivals: 'airfield', departures: 'airfield',
  vtol_dealer: 'shops', vtol_salon: 'shops', vtol_coachhouse: 'shops',
};
// Ranked highest-first, and this only decides what a tile inherits from its NEIGHBOURS.
// A tile's OWN type is not ranked at all — it wins outright (see poiStatic), which is the
// whole of the mixed-use rule: the Solenne is flats with a bar in it, and no bar next door
// can make it read as anything else.
const POI_RANK_HIGH = ['civic', 'medical', 'airfield', 'depot', 'fuel', 'industry', 'nightlife',
  'restaurant', 'grocery', 'shops'];
function poiStatic(zone) {
  const hit = POI_STATIC.get(zone.id);
  if (hit) return hit;
  // Flags first: an AA emplacement and an airfield are what the tile IS, whatever is
  // built on it, and they outrank the stairs marker so a battery reads as a battery.
  let high = zone.flags?.aa_site ? 'military' : (zone.flags?.airfield_id ? 'airfield' : null);
  // Then the tile's own building. Mixed use is the norm in this city — the Embassy has a
  // bar, the Solenne has one too — and the building's own type is the only statement of
  // what it is FOR. Reading it off the neighbours instead is how a residential tower came
  // to read as a nightclub.
  const own = buildingTypeOf(zone);
  if (!high && own && POI_BY_BUILDING[own]) high = POI_BY_BUILDING[own];
  if (!high) {
    // Nothing of its own, so inherit from what it opens onto — this is what makes a street
    // corner say there is a clinic here without the clinic having to be underfoot.
    const cats = new Set();
    for (const { target } of allExits(zone)) {
      const t = world.zones.get(target);
      if (!t?.flags?.is_building) continue;
      const bt = (t.flags.building_type || '').toLowerCase();
      if (POI_BY_BUILDING[bt]) cats.add(POI_BY_BUILDING[bt]);
      if (POI_POWER_RE.test(t.id || '') || POI_POWER_RE.test(t.name || '')) cats.add('industry');
    }
    if (POI_POWER_RE.test(zone.id || '') || POI_POWER_RE.test(zone.name || '')) cats.add('industry');
    high = POI_RANK_HIGH.find(k => cats.has(k)) || null;
  }
  const low = zone.exits?.up || zone.exits?.down ? 'stairs' : null;
  const out = { high, low };
  POI_STATIC.set(zone.id, out);
  return out;
}
function hasVendorNpc(zoneId) {
  for (const npc of getZoneNpcs(zoneId) || [])
    if (npc.npc_type === 'vendor' || npc.flags?.personality === 'vendor' || npc.vendor_inventory?.length) return true;
  return false;
}
/** The tile's landmark category key, or null. Sync, cache-only. */
export function poiOf(zone) {
  if (!zone) return null;
  const { high, low } = poiStatic(zone);
  if (high) return high;
  if (hasVendorNpc(zone.id)) return 'shops'; // a till with nobody's building around it
  return low;
}

// Which side a building's entrance is on, for the map's entrance arrow. This is an
// AUTHORED property (flags.entrance), baked once from the road graph by
// scripts/bake-building-entrances.mjs and hand-corrected where inference can't
// decide — NOT derived at runtime. A door is a property of the building, not a
// function of what's currently painted around it: inferring it from the road graph
// let unrelated terrain painting silently relocate doors (Dave painting a dirt
// track west of Pawn & Pity moved its door off Marrow Street). 'north'|'south'|
// 'east'|'west'|null.
//
// The one legitimately dynamic entrance is the Echelon: her exterior tile sails, so
// the yacht plugin writes flags.entrance as she docks (next to flags.heading).
export function buildingEntranceDir(zone) {
  if (!zone || !hasTag(zone, 'facade')) return null;
  return zone.flags?.entrance || null;
}

// The front door of an enterable facade: the doors row on the facade↔interior seam,
// whichever side it is anchored on. Null when the building has no door.
//
// This exists because a building's front door is NOT on the link a player standing
// outside is about to traverse. A facade is never stood on — stepping onto it forwards
// you through the seam in one move (resolveFacadeTransit) — so from the street the door
// is one hop further in than any near/far-side lookup reaches. Every consumer that
// wants "the front door of that building over there" has to reach through the facade,
// and each one that reimplemented that reached differently:
//
//   • movement.js got it right (cardinal entrances AND legacy in/out),
//   • ai-behaviour.js only ever looked for 'in'/'out', so it missed the 52 buildings
//     whose seam is labelled with a cardinal,
//   • the door verbs (open/close/lock/unlock/hack/knock/attack) never looked at all,
//     which is why `open door` from the street returns null for every building.
//
// One implementation, so the door a player can walk through is the door they can also
// operate. Direction is read from the actual exits rather than assumed: buildings
// reworked to cardinal entrances label the seam e.g. 'west'/'east', legacy ones 'in'.
export function frontDoorOf(facade) {
  if (!isEnterableFacade(facade)) return null;
  const interior = getMapByParentZone(facade.id);
  const entryId = interior?.entry_zone_id;
  const entry = entryId ? world.zones.get(entryId) : null;
  if (!entry) return null;
  // doorOnLink asks the connection first — a seam is ONE link and its two
  // endpoints cannot pick the wrong end (§6.3) — then falls back to the direction
  // scan for links no connection covers: transient zones have no rows by
  // construction, and synthetic fixtures in tests have none either.
  const toInteriorDir = allExits(facade).find((e) => e.target === entryId)?.dir;
  const toFacadeDir = allExits(entry).find((e) => e.target === facade.id)?.dir;
  return (toInteriorDir && doorOnLink(facade.id, toInteriorDir, entryId))
    || (toFacadeDir && doorOnLink(entryId, toFacadeDir, facade.id))
    || null;
}

// Cardinal directions from an interior room that lead OUT of the building — an exit to
// a zone on a different map (the facade / exterior). The interior-side mirror of
// buildingEntranceDir: drives the interior map's exit arrows the way that one drives
// the overworld map's entrance arrows. Returns null for exterior tiles, facades, and
// interiors whose only way out is non-cardinal (legacy in/out), which the arrow set
// can't point.
const INTERIOR_EXIT_DIRS = new Set(['north', 'south', 'east', 'west']);
export function interiorExitDirs(zone) {
  if (!zone || isEnterableFacade(zone)) return null;
  if (!(zone.flags?.is_interior || zone.flags?.is_apartment || zone.flags?.is_building)) return null;
  const dirs = [];
  for (const [dir, target] of Object.entries(primaryExits(zone))) {
    if (!INTERIOR_EXIT_DIRS.has(dir)) continue;
    const t = world.zones.get(target);
    if (t && (t.map_id || null) !== (zone.map_id || null)) dirs.push(dir);
  }
  return dirs.length ? dirs : null;
}

// Every cardinal direction a building tile can be left by — an interior room, an
// apartment, and the FACADE too, which is the tile the engine walks you through on the
// way in. Drives the "edge lines" door style: green where there is a way through, red
// on the walls. One rule for every building tile; street tiles get null and draw none.
export function interiorOpenDirs(zone) {
  if (!zone) return null;
  if (!(zone.flags?.is_interior || zone.flags?.is_apartment || zone.flags?.is_building)) return null;
  // An empty array is a real answer here (a room whose only way out is a legacy
  // in/out exit is walled on all four sides), so this returns [] rather than null —
  // null means "not an interior tile, don't draw edges at all".
  return Object.keys(primaryExits(zone)).filter(d => INTERIOR_EXIT_DIRS.has(d));
}

// The sides of that same room that a lock is currently holding shut. The edge lines
// drew every way through green, so a bolted apartment door and an empty doorway were
// the same line, and you learned which by walking into it — the failure the shut seam
// fixed for a facade held closed by a law, one surface further in.
//
// A subset of interiorOpenDirs by construction: a side has to have a way through
// before a door can be across it. The question itself belongs to the door law and is
// asked through the locked seam (movement-gates.js), so this file keeps no opinion
// about housing, keys or shopkeepers — it draws the answer the gate would give.
//
// ⚠ Sync and query-free, like the rest of this payload.
// Both lists in ONE pass. The locked seam is asked about every cardinal side of
// every interior tile in the window on every move, so asking it twice — once for
// "is it locked" and again for "can I undo it" — would double the hottest read in
// this payload for an answer the first pass already had in its hand.
export function interiorLockDirs(zone, viewer = null) {
  const open = interiorOpenDirs(zone);
  if (!open?.length) return { locked: null, unlockable: null };
  const exits = primaryExits(zone);
  const locked = [], unlockable = [];
  for (const d of open) {
    const r = lockedOnLink(viewer, zone, d, world.zones.get(exits[d]));
    if (!r?.locked) continue;
    locked.push(d);
    if (r.unlockable) unlockable.push(d);
  }
  return { locked: locked.length ? locked : null, unlockable: unlockable.length ? unlockable : null };
}

export function interiorLockedDirs(zone, viewer = null) {
  return interiorLockDirs(zone, viewer).locked;
}

// Terrain class for the map/minimap surfaces: 'road' | 'water' | 'grass' | null.
// Drives the client's tileable water/grass fill and the grey-asphalt / yellow-markings
// road recolour. Grass = parkland, detected by an authored green surface colour (the
// way parks are painted). Buildings and ordinary street tiles return null.
export function zoneTerrain(zone) {
  // Moved to scripts/content/derive.mjs so the BUILD resolves terrain exactly the
  // way the engine always has — there is one rule, and the generated zone_derived
  // rows and any runtime caller cannot disagree about what a tile is standing on.
  // The legacy inferences (flags.pier, road icons, a green authored surface =
  // parkland) moved with it, comments and all.
  return resolveTerrain(zone);
}

// A tile reads as road-for-connectivity if it's paved road OR a graded dirt road — the
// two auto-tile together (a dirt lane meets a paved street at a proper junction) and draw
// the same road_<nesw> piece, dirt_road just recoloured. Kept for callers that ask the
// question; the piece itself is no longer computed here.
// `weighbridge` is the raised deck of a scale (the Glacis Weigh): a road you drive onto and stop on.
export function isRoadTerrain(t) { return t === 'road' || t === 'dirt_road' || t === 'weighbridge'; }

// The named zone-icon SVG for a tile's map payload — READ, not computed.
//
// `roadConnector` used to live here and auto-tile a road from live adjacency, which
// meant every map payload first built a coordinate index over the whole map (both
// callers did it, on every send) and then re-derived a value the build already knew.
// `deriveFeature` in scripts/content/derive.mjs owns the precedence now — authored
// flags.icon, then building rooftop, then the auto-tiled connector — so this reads
// `zone_derived.spec.feature` and the Studio's preview is the shipped string rather
// than an approximation of it.
//
// A transient zone (a waste-crossing room) has no derived row by construction, so it
// falls back to the two rungs that need no whole-map context. It is never road terrain,
// so nothing is lost by not auto-tiling it.
export function tileIconSvg(zone) {
  if (!zone) return null;
  const spec = specOf(zone.id);
  if (spec) return spec.feature ?? null;
  return zone.flags?.icon || buildingIconSvg(zone) || null;
}

// The street tile a facade spills you onto when you leave. The facade is
// non-standable, so exiting has to resolve the real overworld tile behind it:
// the authored entrance side (buildingEntranceDir, from the exit graph) first,
// then any cardinal exit off the facade that leads back to a non-interior tile,
// and finally the planner's world_exit_zone hint. Null ⇒ no usable street tile.
// Shared by movement (the exit hop) and describe (labeling the interior's exit
// with the street it lands on rather than the building you're standing in).
export function facadeStreetTile(facade) {
  const interior = getMapByParentZone(facade.id);
  const dir = buildingEntranceDir(facade);
  if (dir && facade.exits?.[dir]) return facade.exits[dir];
  for (const [d, target] of Object.entries(facade.exits || {})) {
    if (!['north', 'south', 'east', 'west'].includes(d)) continue;
    const t = world.zones.get(target);
    if (t && (!interior || t.map_id !== interior.id)) return target;
  }
  return facade.flags?.world_exit_zone || null;
}

// Where a direct landing (teleport, respawn, .gohome, NPC placement) actually
// puts an actor: enterable facades forward to their interior entry zone;
// everything else lands as-is.
export function resolveLanding(zoneId) {
  const z = world.zones.get(zoneId);
  if (z && isEnterableFacade(z)) return getMapByParentZone(z.id).entry_zone_id;
  return zoneId;
}

// ── Where you land when something PUTS YOU OUT ────────────────────────────────
// Being thrown out of a business (closing time, a bouncer, a shutter coming down)
// has one correct destination: the street. Every ejector used to pick its own, and
// each picked wrong in its own way — the bouncer took the first exit it found
// (which can be a back office), closing time preferred a non-interior tile (which
// includes a FACADE), and a facade is the worst possible answer, because
// `resolveLanding` forwards a landing on a facade straight into that building's
// interior. Thrown out of a bar, you'd be standing in the shop next door.
//
// So: one helper, and one law — an ejection lands OUTDOORS, on a tile a player can
// legitimately stand on, and never on a facade. Breadth-first from the room you're
// being removed from, so a back room three doors deep still finds the pavement,
// with a bounded sweep because this runs on a scheduler tick.
//
// Returns null when there is genuinely no way out (a sealed test zone, a dreamscape).
// Callers must treat null as "don't move them" rather than inventing a fallback —
// leaving someone inside is recoverable; teleporting them into a wall is not.
// Is this a tile you can be PUT OUT onto? Outdoors, standable, not a facade, not
// water. Exported so a hand-authored eject destination (a club's own back alley,
// flags.bouncer_eject_zone) is validated by the same rule the search uses — an
// authored facade would otherwise walk the player straight back indoors.
export function isStreetLanding(zoneId) {
  const z = world.zones.get(zoneId);
  if (!z) return false;
  if (z.flags?.is_interior) return false;
  if (isEnterableFacade(z)) return false;
  if (z.flags?.terrain === 'water' || z.flags?.underwater) return false;
  return true;
}

const EJECT_MAX_HOPS = 4;
export function streetExitFrom(zoneId) {
  const start = world.zones.get(zoneId);
  if (!start) return null;
  const seen = new Set([zoneId]);
  let frontier = [start];
  for (let hop = 0; hop < EJECT_MAX_HOPS && frontier.length; hop++) {
    const next = [];
    for (const z of frontier) {
      for (const target of Object.values(z.exits || {})) {
        if (!target || seen.has(target)) continue;
        seen.add(target);
        const t = world.zones.get(target);
        if (!t) continue;
        // Standable pavement? Done. (isStreetLanding rejects facades and water: a
        // facade forwards you back indoors, and the harbour is a drowning.)
        if (isStreetLanding(target)) return target;
        // Otherwise keep walking out through interiors, but never THROUGH a facade
        // or into water.
        if (t.flags?.is_interior) next.push(t);
      }
    }
    frontier = next;
  }
  return null;
}

export async function loadPlayerCorpses() {
  const now = Date.now();
  const { rows } = await query(
    `SELECT id, player_id, zone_id, death_message, expires_at, capacity FROM player_corpses WHERE expires_at > $1`,
    [now]
  ).catch(() => ({ rows: [] }));
  for (const row of rows) {
    const c = { id: row.id, name: row.death_message, zoneId: row.zone_id, expiresAt: Number(row.expires_at), capacity: row.capacity != null ? Number(row.capacity) : null, ownerId: row.player_id };
    world.corpses.set(c.id, c);
    world.zones.get(c.zoneId)?.corpses.add(c.id);
  }
  if (rows.length) console.log(`✓ Restored ${rows.length} player corpse(s) from DB`);
}

async function loadGlobalAmbients() {
  const { rows } = await query('SELECT * FROM global_ambient_events').catch(() => ({ rows: [] }));
  globalAmbientPool = {};
  for (const row of rows) {
    if (!globalAmbientPool[row.theme]) globalAmbientPool[row.theme] = [];
    globalAmbientPool[row.theme].push(row); // store full row (message, loudness, weight, enabled)
  }
}

export async function reloadGlobalAmbients() {
  await loadGlobalAmbients();
}

// ── Exit overrides ───────────────────────────────────────────────────────────
// zones.exits is authored content — a content re-deploy overwrites it, which
// used to orphan exits wired at play time (generator installs creating utility
// rooms). Play-time wiring lives in zone_exit_overrides and is merged over the
// authored exits here (and in reloadZone), so a re-deploy can never unwire it.

async function applyExitOverrides(onlyZoneId = null) {
  const { rows } = onlyZoneId
    ? await query('SELECT * FROM zone_exit_overrides WHERE zone_id=$1', [onlyZoneId])
    : await query('SELECT * FROM zone_exit_overrides');
  for (const r of rows) {
    const z = world.zones.get(r.zone_id);
    if (!z || !world.zones.has(r.target_zone)) continue; // target gone — stale override, harmless
    z.exits = addExit(z.exits, r.direction, r.target_zone);
  }
}

// ── Wings ──────────────────────────────────────────────────────────────────────
// A WING IS PART OF ANOTHER ROOM (flags.room.wing_of): a flat's hall open whole onto its living room
// (docs/proposals/building-stage.md "Wings"). It's a zone in the content only so the building graph can place its
// rectangle and the doors in its walls; nobody stands in it. Here its exits become its room's, and every exit into
// it leads to that room instead, so walking in from the lift or the bedroom lands you in the living room. The doors
// on those links stay on their connections (doorOnLink finds them through wingsOf).
const WING_OF = new Map(), WINGS = new Map();
export const wingOf = (id) => WING_OF.get(id) || null;
export const wingsOf = (id) => WINGS.get(id) || [];
// ⚠ THE BUILDING PLAN IS LAID OUT FROM THE EXITS AS AUTHORED, NOT AS FOLDED HERE (planExitsOf, roomstage buildingOfRoom).
// Built from the folded ones, the Solenne's landings opened north straight into the living room, so the plan put the
// lobby door, and the lift behind it, in the kitchen's south glass, and the hall's L was gone. Every zone this rewrites
// keeps its own exits here.
const PLAN_EXITS = new Map();
export const planExitsOf = (id) => PLAN_EXITS.get(id) || null;
function applyWings() {
  WING_OF.clear(); WINGS.clear(); PLAN_EXITS.clear();
  for (const z of world.zones.values()) {
    const m = z.flags?.room?.wing_of;
    if (m && m !== z.id && world.zones.has(m)) { WING_OF.set(z.id, m); WINGS.set(m, [...(WINGS.get(m) || []), z.id]); }
  }
  if (!WING_OF.size) return;
  const to = (v) => (Array.isArray(v) ? [...new Set(v.map((t) => WING_OF.get(t) || t))] : WING_OF.get(v) || v);
  for (const [w, m] of WING_OF) {
    const W = world.zones.get(w), M = world.zones.get(m), ex = { ...(M.exits || {}) };
    if (!PLAN_EXITS.has(m)) PLAN_EXITS.set(m, M.exits);
    for (const [dir, v] of Object.entries(ex)) { const left = [].concat(v).filter((t) => t !== w); if (!left.length) delete ex[dir]; else ex[dir] = Array.isArray(v) ? left : left[0]; }
    for (const [dir, v] of Object.entries(W.exits || {})) { const t = [].concat(v).filter((x) => x !== m); if (t.length) ex[dir] = t.length === 1 ? t[0] : t; }
    M.exits = ex;
  }
  for (const z of world.zones.values()) {
    if (WING_OF.has(z.id) || !z.exits) continue;
    let hit = false;
    for (const v of Object.values(z.exits)) if ([].concat(v).some((t) => WING_OF.has(t))) { hit = true; break; }
    if (hit && !PLAN_EXITS.has(z.id)) PLAN_EXITS.set(z.id, z.exits);
    if (hit) z.exits = Object.fromEntries(Object.entries(z.exits).map(([d, v]) => [d, to(v)]));
  }
}

// Counts every change to the authored exit graph, so a reader that indexes it (the route
// search, pathfinding.js) knows to index again. ⚠ Anything new that edits an authored
// zone's exits in place has to bump it. Transient rooms don't: that search reads them live.
let _exitsVersion = 0;
export const exitsVersion = () => _exitsVersion;

// Wire an exit at play time: persists the override and updates the live zone.
export async function addExitOverride(zoneId, direction, targetZone, source = null) {
  await query(
    `INSERT INTO zone_exit_overrides (zone_id, direction, target_zone, source)
     VALUES ($1,$2,$3,$4) ON CONFLICT (zone_id, direction, target_zone) DO NOTHING`,
    [zoneId, direction, targetZone, source]
  );
  const z = world.zones.get(zoneId);
  if (z) { z.exits = addExit(z.exits, direction, targetZone); _exitsVersion++; }
}

// Unwire: deletes the override row and removes the exit from the live zone.
// Also strips a matching AUTHORED exit if one exists (legacy installs wrote
// zones.exits directly) so removal works for pre-override wiring too.
export async function removeExitOverride(zoneId, direction, targetZone) {
  await query(
    'DELETE FROM zone_exit_overrides WHERE zone_id=$1 AND direction=$2 AND target_zone=$3',
    [zoneId, direction, targetZone]
  );
  const z = world.zones.get(zoneId);
  if (z) { z.exits = removeExit(z.exits, direction, targetZone); _exitsVersion++; }
}

// ── Home overrides ───────────────────────────────────────────────────────────
// The same problem as exit overrides, one table over. npcs.home_zone is authored
// CONTENT and — unlike zone_id — is NOT in the npcs excludeColumns, so a content
// deploy upserts the authored value straight back over anything runtime wrote.
// A permanent relocation (a defector walked to safety, a tenant evicted) has to
// live somewhere the deploy can't reach, so it lives here and is merged over the
// authored value at load.
//
// Merging into home_zone rather than just placing the NPC is deliberate: every
// reader of "where does this NPC live" already reads entity.home_zone (GO_HOME,
// ambient-life home-life/intrusion, npc-drugs, mis, emergency), so one merge at
// load fixes all of them with no call-site changes.

async function loadNpcHomeOverrides() {
  const { rows } = await query('SELECT npc_id, home_zone FROM npc_home_overrides');
  return new Map(rows.map(r => [r.npc_id, r.home_zone]));
}

// Relocate an NPC's home for good. Deliberately does NOT write npcs.home_zone —
// that column belongs to the content deploy, and writing it is the bug this
// table exists to fix. Patches the live NPC so the change is felt immediately;
// does not TELEPORT them, because a relocation is a statement about where they
// live, not where they are standing this second (GO_HOME walks them there).
export async function setNpcHomeOverride(npcId, zoneId, { source = null, reason = null } = {}) {
  if (!npcId || !zoneId) return false;
  if (!world.zones.has(zoneId)) {
    console.warn(`[npc] home override for ${npcId} names a zone that doesn't exist (${zoneId}) — ignored`);
    return false;
  }
  await query(
    `INSERT INTO npc_home_overrides (npc_id, home_zone, source, reason)
     VALUES ($1,$2,$3,$4)
     ON CONFLICT (npc_id) DO UPDATE SET home_zone=$2, source=$3, reason=$4`,
    [npcId, zoneId, source, reason]
  );
  syncNpc(npcId, { home_zone: zoneId });
  return true;
}

// Drop a relocation and fall back to the authored home. Re-reads the authored
// value from the DB rather than trusting the live copy, which is by definition
// the overridden one.
export async function clearNpcHomeOverride(npcId) {
  await query('DELETE FROM npc_home_overrides WHERE npc_id=$1', [npcId]);
  const { rows } = await query('SELECT home_zone FROM npcs WHERE id=$1', [npcId]);
  if (rows.length) syncNpc(npcId, { home_zone: rows[0].home_zone });
}

// ── zones.description: authored text, read off the checkout ──────────────────
//
// 3.28MB of the 8.6MB `SELECT * FROM zones` used to pull, on a cold start that
// happens ~13 times a day — about a quarter of the whole boot payload. It is also
// the one big zone column that is purely AUTHORED: all 17,263 tiles carry a
// non-empty description in content/zones/, the derive pass never writes one, and
// in production this process is running from that very checkout
// (CONTENT_READONLY). So the rows we were paying Neon to send are already on the
// local disk. Same trade plugins/audio makes for its sample blobs, and the same
// one loadZoneRender makes by deriving zone_derived instead of reading it back.
//
// LAZILY, though. Reading 17k small files at boot costs seconds (~7s measured),
// and a cold start is a player waiting at a loading screen — so each zone gets a
// self-replacing getter and pays for its own file, once, the first time somebody
// looks at that room. ⚠ That rests entirely on nothing walking every zone and
// touching .description: getAllZones() did, which is why its projection dropped
// the field in the same commit. Check that before adding a bulk zone scan.
//
// ⚠ NOT every zone has a file. environment.js INSERTs power and junction rooms at
// runtime and the dev-gated studio builder makes zones too; neither has content
// until the next export. Those are spotted by NAME (one readdir, nothing parsed)
// and their descriptions come from the DB in one extra query — normally no rows.
//
// Dev keeps reading the column: the local DB is where WIP prose lives until
// content:export, so the whole scheme is inert outside production.
const contentBacked = !!process.env.CONTENT_READONLY;

export const ZONE_DESCRIPTION = contentColumn({
  table: 'zones', column: 'description',
  coerce: (v) => (typeof v === 'string' ? v : ''),
});
export const NPC_DIALOGUE = contentColumn({
  table: 'npcs', column: 'dialogue_tree',
  // A fresh object per row: the loader used to write `npc.dialogue_tree || {}`,
  // and one shared empty object handed to 250 NPCs is one mutation away from
  // every silent NPC sharing a tree.
  coerce: (v) => (v && typeof v === 'object' ? v : {}),
});

async function loadZones() {
  const files = contentBacked ? ZONE_DESCRIPTION.fileNames() : null;
  const cols = files?.size ? await ZONE_DESCRIPTION.columnsExcept(query) : null;
  // query-lint-ok: boot loader for world.zones — read once so nothing else has to.
  const rows = await packedRows('zones', cols ? `SELECT ${cols} FROM zones` : 'SELECT * FROM zones');
  const noFile = [];
  for (const zone of rows) {
    const live = {
      ...zone,
      exits: zone.exits || {},
      ambient_events: zone.ambient_events || [],
      flags: zone.flags || {},
      stains: zone.stains || {},
      players: new Set(),
      enemies: new Set(),
      npcs: new Set(),
      corpses: new Set(),
    };
    if (cols) {
      if (ZONE_DESCRIPTION.has(files, zone.id)) ZONE_DESCRIPTION.defineLazy(live, zone.id);
      else noFile.push(zone.id);
    }
    world.zones.set(zone.id, live);
  }
  clearTileIndex();                // the map just changed shape
  if (noFile.length) {
    const { rows: extra } = await query('SELECT id, description FROM zones WHERE id = ANY($1)', [noFile]);
    for (const r of extra) {
      const z = world.zones.get(r.id);
      if (z) z.description = r.description ?? '';
    }
    console.log(`✓ zones: ${noFile.length} tile(s) have no content file — descriptions read from the DB`);
  }
}

async function loadNpcs() {
  // dialogue_tree is 0.70MB of the 1.19MB this row set weighs and the registry
  // calls it "authoring-only" — nothing at runtime writes one. So in production it
  // comes off the checkout instead of the wire. EAGERLY, unlike zones: 250 NPC
  // files parse in ~120ms, which is cheap enough that the lazy-getter machinery
  // (and its standing rule that nothing may bulk-scan the column) buys nothing here.
  const npcFiles = contentBacked ? NPC_DIALOGUE.fileNames() : null;
  const npcCols = npcFiles?.size ? await NPC_DIALOGUE.columnsExcept(query) : null;
  const [rows, homeOverrides] = await Promise.all([
    // query-lint-ok: boot loader for world.npcs (write-funneled via updateNpc/syncNpc).
    packedRows('npcs', npcCols ? `SELECT ${npcCols} FROM npcs` : 'SELECT * FROM npcs'),
    loadNpcHomeOverrides(),
  ]);
  // An NPC with no content file — none ship today, but apiCreateNpc exists and a
  // dev DB is a different world — keeps its tree from the DB in one extra query.
  const npcNoFile = npcCols ? rows.filter(n => !NPC_DIALOGUE.has(npcFiles, n.id)).map(n => n.id) : [];
  const npcFromDb = new Map();
  if (npcNoFile.length) {
    const { rows: extra } = await query('SELECT id, dialogue_tree FROM npcs WHERE id = ANY($1)', [npcNoFile]);
    for (const r of extra) npcFromDb.set(r.id, r.dialogue_tree);
    console.log(`✓ npcs: ${npcNoFile.length} NPC(s) have no content file — dialogue read from the DB`);
  }
  for (const npc of rows) {
    const live = {
      ...npc,
      dialogue_tree: npcCols
        ? (npcFromDb.has(npc.id) ? (npcFromDb.get(npc.id) || {}) : NPC_DIALOGUE.read(npc.id))
        : npc.dialogue_tree || {},
      vendor_inventory: npc.vendor_inventory || [],
      wander_zones: npc.wander_zones || [],
      behaviour_graph: npc.behaviour_graph || {},
      flags: npc.flags || {},
      banter: npc.banter || [],
      _ai: { currentNode: null, waitUntil: null, patrolPath: [], patrolTarget: null, patrolMode: 'walk', patrolIndex: 0, alertCooldown: 0, lastSay: 0, flags: {} },
    };
    // A play-time relocation beats BOTH the authored home and any stale zone_id:
    // it is the most recent deliberate statement about where this NPC lives, and
    // the authored value underneath it is exactly what the deploy keeps restoring.
    // Setting zone_id too lets the placement logic below run unchanged.
    const homeOverride = homeOverrides.get(npc.id);
    if (homeOverride && world.zones.has(homeOverride)) {
      live.home_zone = homeOverride;
      live.zone_id = homeOverride;
    }
    world.npcs.set(npc.id, live);
    // Position is RAM-only at runtime (autonomous movement never persists
    // zone_id) — the DB value is either the last deliberate placement
    // (dev-panel move) or null on a freshly-imported NPC. Place there if the
    // zone still exists, else fall back to the authored home_zone so a stale
    // zone_id pointing at a deleted zone can't make the NPC invisible. If BOTH
    // are dead (e.g. a zone deleted by a map conversion), the NPC would land
    // nowhere and vanish — return it to the embassy as a last resort.
    let placeZone = (live.zone_id && world.zones.has(live.zone_id)) ? live.zone_id : live.home_zone;
    if (!placeZone || !world.zones.has(placeZone)) {
      if (world.zones.has(ORPHAN_NPC_FALLBACK_ZONE)) {
        console.warn(`[npc] ${npc.name} [${npc.id}] has no valid zone (zone_id=${npc.zone_id}, home_zone=${live.home_zone}); returning to the embassy.`);
        placeZone = ORPHAN_NPC_FALLBACK_ZONE;
      } else {
        placeZone = null;
      }
    }
    if (placeZone && world.zones.has(placeZone)) {
      live.zone_id = placeZone;
      world.zones.get(placeZone).npcs.add(npc.id);
    }
  }
}

// ── npcs write funnel ────────────────────────────────────────────────────────
// world.npcs is the authoritative live copy; the DB row is its persistence.
// EVERY `UPDATE npcs` in gameplay code goes through updateNpc (DB + Map in one
// call) or, for SQL-side increments inside a transaction, writes with
// `RETURNING` and passes the returned value to syncNpc. Dev-panel routes that
// already Object.assign the live entry are equivalent. Grep the write surface
// before adding a writer that skips this — a bypassed write is invisible to
// every reader on the Map (the furniture/npcs stale-cache bug class).

// Patch the live NPC only (values are plain JS objects, not JSON strings).
export function syncNpc(id, cols) {
  const live = world.npcs.get(id);
  if (live) Object.assign(live, cols);
  return live;
}

// Write the given columns to the DB and patch the live NPC together.
// Object/array values are stringified for JSONB columns but assigned raw.
export async function updateNpc(id, cols) {
  const keys = Object.keys(cols);
  if (!keys.length) return;
  const set = keys.map((k, i) => `${k}=$${i + 1}`).join(',');
  const vals = keys.map(k => {
    const v = cols[k];
    return v !== null && typeof v === 'object' ? JSON.stringify(v) : v;
  });
  await query(`UPDATE npcs SET ${set} WHERE id=$${keys.length + 1}`, [...vals, id]);
  syncNpc(id, cols);
}

async function loadSpawnTemplates() {
  const rows = await packedRows('spawn_templates', `
    SELECT e.*, zs.id as spawn_id, zs.zone_id, zs.max_count, zs.spawn_weight, zs.respawn_seconds
    FROM zone_spawns zs JOIN enemies e ON e.id = zs.enemy_id
  `);
  const now = Date.now();
  for (const t of rows) {
    const zone = world.zones.get(t.zone_id);
    if (zone?.flags?.no_spawn || isSanctuary(zone)) continue;
    if (zone) {
      const count = [...zone.enemies].filter(eid => world.enemies.get(eid)?.templateId === t.id).length;
      for (let i = count; i < t.max_count; i++) spawnEnemySync(t, t.zone_id);
    }
    world.spawnTimers.set(t.spawn_id, { ...t, nextSpawn: now + t.respawn_seconds * 1000 });
  }
}

// Refresh (or insert) one spawn template in the live cache straight from the
// DB, keyed exactly as loadSpawnTemplates does (zs.id → { ...enemy, spawn_id,
// zone_id, counts, nextSpawn }). The dev-panel spawn routes call this after a
// mutation so tickSpawns can iterate world.spawnTimers instead of re-querying
// the zone_spawns⋈enemies join every 10s. Preserves an existing timer's
// nextSpawn so an edit doesn't reset the respawn clock.
export async function reloadSpawn(spawnId) {
  const prev = world.spawnTimers.get(spawnId);
  const { rows } = await query(`
    SELECT e.*, zs.id as spawn_id, zs.zone_id, zs.max_count, zs.spawn_weight, zs.respawn_seconds
    FROM zone_spawns zs JOIN enemies e ON e.id = zs.enemy_id WHERE zs.id = $1
  `, [spawnId]);
  const t = rows[0];
  if (!t) {
    world.spawnTimers.delete(spawnId);
    if (prev?.zone_id) computeZoneThreat(prev.zone_id);
    return;
  }
  world.spawnTimers.set(spawnId, { ...t, nextSpawn: prev?.nextSpawn ?? Date.now() });
  computeZoneThreat(t.zone_id);
  // If the spawn moved zones, the old zone's inference changes too.
  if (prev?.zone_id && prev.zone_id !== t.zone_id) computeZoneThreat(prev.zone_id);
}

export function removeSpawn(spawnId) {
  const prev = world.spawnTimers.get(spawnId);
  world.spawnTimers.delete(spawnId);
  if (prev?.zone_id) computeZoneThreat(prev.zone_id);
}

// Inferred danger: max threat among the zone's spawn templates, cached RAW.
// The bucketing happens in zoneDanger() (danger.js) at read time, so the score
// survives for anything that wants a gradient. Recomputed at boot (initWorld)
// and by the reloadSpawn/removeSpawn hooks above — never per-tick.
export function computeZoneThreat(zoneId) {
  const zone = world.zones.get(zoneId);
  if (!zone) return;
  let maxThreat = 0;
  for (const t of world.spawnTimers.values()) {
    if (t.zone_id !== zoneId) continue;
    maxThreat = Math.max(maxThreat, enemyThreat(t));
  }
  zone._threatScore = maxThreat;
}

function computeAllZoneThreat() {
  for (const zoneId of world.zones.keys()) computeZoneThreat(zoneId);
}

async function loadApartments() {
  const { rows } = await query('SELECT * FROM apartments');
  for (const apt of rows) {
    world.apartments.set(apt.zone_id, apt);
  }
}

// ─── Connections ─────────────────────────────────────────────────────────────
// The authored links (docs/proposals/map-pipeline-spec.md §1.4). 327 rows, boot
// tier, and the only thing the runtime reads them for today is anchoring doors:
// `zones.exits` is still what movement traverses (§5 has not happened).
//
// connByPair is the reverse index getDoorForEdge needs. Unordered, because a
// connection is one link and "which side am I on" is the caller's question, not
// the row's.
const connByPair = new Map();   // "a~b" (sorted) -> connections row
const pairKey = (x, y) => (String(x) < String(y) ? `${x}~${y}` : `${y}~${x}`);

async function loadConnections() {
  const rows = await packedRows('connections', 'SELECT * FROM connections').catch(() => []);
  world.connections.clear();
  connByPair.clear();
  for (const c of rows) {
    world.connections.set(c.id, c);
    if (!c.blocked) connByPair.set(pairKey(c.a, c.b), c);
  }
}
export { loadConnections };

export function getConnection(id) { return world.connections.get(id) || null; }
export function getConnectionBetween(fromId, toId) { return connByPair.get(pairKey(fromId, toId)) || null; }

async function loadDoors() {
  const { rows } = await query('SELECT * FROM doors').catch(() => ({ rows: [] }));
  world.doors.clear();
  doorByConnection.clear();
  doorsByZone.clear();
  for (const door of rows) {
    const tags = (door.tags && !Array.isArray(door.tags)) ? door.tags : {};
    const lockCount = Object.keys(tags).filter(k => k.startsWith('lock:')).length;
    if (lockCount > 1) console.warn(`[doors] ${door.id} has ${lockCount} lock tags — using first`);
    setDoorCache(door.id, { ...door, flags: door.flags || {}, tags, is_open: door.is_open ?? 0 });
  }
  await restoreInstalledLocks();
  // an NPC's flat starts locked (apartments.js; imported late, as it imports this file)
  const { lockNpcHomeDoors } = await import('./apartments.js');
  lockNpcHomeDoors();
}

// ⚠ DOORS RESET ON REBOOT, BUT A PLAYER-INSTALLED LOCK MUST NOT. Door state is runtime
// by design (commands/doors.js updateDoor), and installing a lock deletes the kit
// row for good, so every deploy used to erase the lock AND keep the kit. Installed
// locks are recorded in world_flags as `door_lock:<doorId>` (doors.js writes them)
// and laid back onto the authored doors here, with the state they were left in.
// A record for a door that no longer exists is logged and left for a human.
export const DOOR_LOCK_FLAG_PREFIX = 'door_lock:';
async function restoreInstalledLocks() {
  let records = [];
  try {
    const { getWorldFlagsByPrefix } = await import('./flags.js');
    records = await getWorldFlagsByPrefix(DOOR_LOCK_FLAG_PREFIX);
  } catch (err) {
    console.error(`[doors] could not read installed locks: ${err.message}`);
    return;
  }
  for (const [key, value] of records) {
    const doorId = key.slice(DOOR_LOCK_FLAG_PREFIX.length);
    const door = world.doors.get(doorId);
    let rec;
    try { rec = JSON.parse(value); } catch { rec = null; }
    if (!door || !rec?.tag || !rec.data) {
      console.warn(`[doors] installed lock record ${key} has no door to go on (or is unreadable)`);
      continue;
    }
    door.tags = { ...(door.tags || {}), [rec.tag]: rec.data };
    door.lock_state = rec.lock_state === 'locked' ? 'locked' : 'unlocked';
  }
}

// connection_id -> door. ONE fixture per connection is a unique index in the
// schema, so this is a Map and not a list — and that is the point: there is no
// far side to forget, and no second row to drift out of step (spec §6.3).
const doorByConnection = new Map();
// zone_id -> Map(door id -> door): the doors recorded on a room, asked about for every way out of every tile a minimap shows
const doorsByZone = new Map();

export function getDoorById(id) { return world.doors.get(id) || null; }
export function getZoneDoors(zoneId) { return [...(doorsByZone.get(zoneId)?.values() || [])]; }
export function getDoorForExit(zoneId, exitDir, targetId = null) {
  const here = doorsByZone.get(zoneId);
  if (!here) return null;
  const matches = [...here.values()].filter(d => d.exit_dir === exitDir);
  if (!matches.length) return null;
  if (targetId) {
    // Prefer a door pinned to this specific exit; else an unpinned (legacy) door.
    return matches.find(d => d.target_zone === targetId) || matches.find(d => d.target_zone == null) || null;
  }
  return matches[0];
}

/**
 * The door on the link between two zones, and which end you are standing on.
 * Spec §6.3 — the replacement for the `getDoorForExit(a,dir,b) || getDoorForExit(
 * b,opp,a)` dance that was written out by hand at six call sites, differently at
 * three of them. Direction-free on purpose: a link is a link whichever way you
 * walk it, and the caller almost never has a direction it trusts more than the
 * two zone ids.
 *
 * @returns {{ door, connection, side: 'a'|'b', near: boolean } | null}
 *   `side` is which end of the connection `fromId` is; `near` is whether the door
 *   row is recorded on that end (which is all `zone_id` ever meant).
 */
export function getDoorForEdge(fromId, toId) {
  // a link into a room may be authored on its wing's wall (applyWings)
  if (!getConnectionBetween(fromId, toId)) {
    for (const f of [fromId, ...wingsOf(fromId)]) for (const t of [toId, ...wingsOf(toId)]) {
      if ((f !== fromId || t !== toId) && getConnectionBetween(f, t)) return getDoorForEdge(f, t);
    }
  }
  const connection = getConnectionBetween(fromId, toId);
  if (!connection) return null;
  const door = doorByConnection.get(connection.id);
  if (!door) return null;
  const side = connection.a === fromId ? 'a' : 'b';
  return { door, connection, side, near: door.zone_id === fromId };
}

/**
 * The door standing on the step from `fromId` towards `toId`. THE resolver — the
 * near-then-far fallback below was written out by hand at six call sites
 * (movement, describe, and four times in ai-behaviour), and three of them wrote
 * it differently, which is the whole argument of §6.3.
 *
 * The connection lookup answers first and correctly. The (zone, dir) pair behind
 * it is the compatibility path, for transient zones — which have no connection
 * rows by construction (systems-overland-void-travel) — and for a door whose
 * connection_id lint hasn't caught yet.
 */
export function doorOnLink(fromId, direction, toId = null) {
  return (toId ? getDoorForEdge(fromId, toId)?.door : null)
    || getDoorForExit(fromId, direction, toId)
    || (toId && OPPOSITE[direction] ? getDoorForExit(toId, OPPOSITE[direction], fromId) : null)
    || null;
}

export function setDoorCache(id, door) {
  const prev = world.doors.get(id);
  if (prev?.connection_id && doorByConnection.get(prev.connection_id)?.id === id) doorByConnection.delete(prev.connection_id);
  if (prev && prev.zone_id !== door?.zone_id) doorsByZone.get(prev.zone_id)?.delete(id);
  world.doors.set(id, door);
  if (door) { if (!doorsByZone.has(door.zone_id)) doorsByZone.set(door.zone_id, new Map()); doorsByZone.get(door.zone_id).set(id, door); }
  if (door?.connection_id) doorByConnection.set(door.connection_id, door);
}
export function deleteDoorCache(id) {
  const prev = world.doors.get(id);
  if (prev?.connection_id) doorByConnection.delete(prev.connection_id);
  doorsByZone.get(prev?.zone_id)?.delete(id);
  world.doors.delete(id);
}

// ─── Furniture ───────────────────────────────────────────────────────────────
// world.furniture mirrors the furniture table (id -> row) so describeZone's
// per-look/per-move read never hits the DB. DB stays source of truth: EVERY
// runtime writer goes through the funnel below, which writes the DB and then
// re-caches whatever Postgres says it actually touched (via RETURNING). Bulk
// writers that can't collapse to one row (the environment.js light sweeps) hand
// their SQL to updateFurnitureWhere / deleteFurnitureWhere rather than mirroring
// the predicate by hand. Direct `query('... furniture ...')` writes anywhere
// else are a bug — the cache would go visibly stale in room descriptions.

// zoneId -> Set<furnitureId>. describeZone asks for one zone's rows on every
// look and move, so that read must not scan the whole table.
const furnitureByZone = new Map();

function _cacheFurnitureRow(row) {
  const prev = world.furniture.get(row.id);
  if (prev && prev.zone_id && prev.zone_id !== row.zone_id) {
    furnitureByZone.get(prev.zone_id)?.delete(row.id);
  }
  if (row.zone_id) {
    let ids = furnitureByZone.get(row.zone_id);
    if (!ids) furnitureByZone.set(row.zone_id, (ids = new Set()));
    ids.add(row.id);
  }
  world.furniture.set(row.id, { ...row, flags: row.flags || {} });
}

function _uncacheFurniture(id) {
  const row = world.furniture.get(id);
  if (row?.zone_id) furnitureByZone.get(row.zone_id)?.delete(id);
  world.furniture.delete(id);
}

async function loadFurniture() {
  const rows = await packedRows('furniture', 'SELECT * FROM furniture').catch(() => []);
  world.furniture.clear();
  furnitureByZone.clear();
  for (const row of rows) _cacheFurnitureRow(row);
}

// RAM-ONLY FURNITURE: an instance's copies of its rooms' furniture (server/engine/instances.js). Never written to the
// furniture table; a write through the funnel to one of these ids touches no row.
export function cacheTransientFurniture(row) { _cacheFurnitureRow(row); }
export function dropTransientFurniture(id) {
  const f = world.furniture.get(id);
  if (!f) return;
  if (f.zone_id) furnitureByZone.get(f.zone_id)?.delete(id);
  world.furniture.delete(id);
}

export function getFurnitureById(id) { return world.furniture.get(id) || null; }
export function getZoneFurniture(zoneId) {
  const ids = furnitureByZone.get(zoneId);
  if (!ids) return [];
  const out = [];
  for (const id of ids) { const f = world.furniture.get(id); if (f) out.push(f); }
  return out;
}

// INSERT via a column map. Passes JSON columns (flags) as the site already
// stringifies them; the cache takes the RETURNING row so it holds parsed jsonb
// exactly as a SELECT would. `conflictSql` carries a site's ON CONFLICT clause;
// a DO NOTHING conflict returns no row and correctly leaves the cache alone.
export async function insertFurniture(cols, conflictSql = '') {
  const keys = Object.keys(cols);
  const { rows } = await query(
    `INSERT INTO furniture (${keys.join(',')}) VALUES (${keys.map((_, i) => `$${i + 1}`).join(',')}) ${conflictSql} RETURNING *`,
    keys.map(k => cols[k])
  );
  if (rows[0]) _cacheFurnitureRow(rows[0]);
  return rows[0] || null;
}

// Single-row UPDATE via a column map — the standard write path.
export async function updateFurniture(id, fields) {
  const keys = Object.keys(fields);
  if (!keys.length) return getFurnitureById(id);
  const { rows } = await query(
    `UPDATE furniture SET ${keys.map((k, i) => `${k}=$${i + 2}`).join(',')} WHERE id=$1 RETURNING *`,
    [id, ...keys.map(k => fields[k])]
  );
  if (rows[0]) _cacheFurnitureRow(rows[0]);
  return rows[0] || null;
}

export async function deleteFurniture(id) {
  await query('DELETE FROM furniture WHERE id=$1', [id]);
  _uncacheFurniture(id);
}

// Bulk writers keep their own SQL (ANY() arrays, COALESCE transforms) but route
// it through here: the helper appends RETURNING and re-caches exactly the rows
// Postgres reports it touched. The predicate — and any SET transform — therefore
// lives EXACTLY ONCE, in the SQL. (These replaced hand-written JS mirrors of the
// same WHERE clause; any drift between the two silently staled the cache, which
// is the bug class the funnel exists to prevent.) Pass SQL WITHOUT a RETURNING
// clause; params as usual.
export async function updateFurnitureWhere(sql, params = []) {
  const { rows } = await query(`${sql} RETURNING *`, params);
  for (const row of rows) _cacheFurnitureRow(row);
  return rows;
}
export async function deleteFurnitureWhere(sql, params = []) {
  const { rows } = await query(`${sql} RETURNING id`, params);
  for (const row of rows) _uncacheFurniture(row.id);
  return rows;
}

export function getApartment(zoneId) { return world.apartments.get(zoneId) || null; }
export function setApartmentCache(zoneId, apt) { world.apartments.set(zoneId, apt); }

// ─── Orgs (corps) ──────────────────────────────────────────────────────────
// world.orgs holds each org row plus its ranks[]; world.orgMembers maps a
// player to their single membership with the rank's permission bitmask resolved
// for O(1) gate checks. DB stays source of truth; every mutating corp command
// re-syncs via reloadOrg()/removeOrgFromCache().

async function loadOrgs() {
  world.orgs.clear();
  world.orgMembers.clear();
  const { rows: orgs } = await query('SELECT * FROM orgs');
  for (const o of orgs) world.orgs.set(o.id, { ...o, ranks: [] });
  const { rows: ranks } = await query('SELECT * FROM org_ranks');
  const rankById = new Map();
  for (const r of ranks) {
    rankById.set(r.id, r);
    world.orgs.get(r.org_id)?.ranks.push(r);
  }
  const { rows: members } = await query('SELECT * FROM org_members');
  for (const m of members) {
    world.orgMembers.set(m.player_id, {
      org_id: m.org_id, rank_id: m.rank_id, permissions: rankById.get(m.rank_id)?.permissions || 0,
    });
  }
}

// Re-read one org (row + ranks + members) into the cache after a mutation.
export async function reloadOrg(orgId) {
  const { rows: orgs } = await query('SELECT * FROM orgs WHERE id=$1', [orgId]);
  if (!orgs.length) { removeOrgFromCache(orgId); return null; }
  const { rows: ranks } = await query('SELECT * FROM org_ranks WHERE org_id=$1', [orgId]);
  const org = { ...orgs[0], ranks };
  world.orgs.set(orgId, org);
  const rankById = new Map(ranks.map(r => [r.id, r]));
  for (const [pid, m] of world.orgMembers) if (m.org_id === orgId) world.orgMembers.delete(pid);
  const { rows: members } = await query('SELECT * FROM org_members WHERE org_id=$1', [orgId]);
  for (const m of members) {
    world.orgMembers.set(m.player_id, {
      org_id: orgId, rank_id: m.rank_id, permissions: rankById.get(m.rank_id)?.permissions || 0,
    });
  }
  return org;
}

export function removeOrgFromCache(orgId) {
  world.orgs.delete(orgId);
  for (const [pid, m] of world.orgMembers) if (m.org_id === orgId) world.orgMembers.delete(pid);
}

export function getOrg(orgId) { return world.orgs.get(orgId) || null; }
export function getPlayerMembership(playerId) { return world.orgMembers.get(playerId) || null; }
export function getOrgByName(name) {
  const wanted = (name || '').trim().toLowerCase();
  if (!wanted) return null;
  for (const o of world.orgs.values()) if ((o.name || '').toLowerCase() === wanted) return o;
  return null;
}

// ─── Territory control ───────────────────────────────────────────────────────
// world.zoneControl mirrors the zone_control table (controller + influence grip).
// DB stays source of truth; corp commands write DB then setZoneControlCache().
async function loadZoneControl() {
  world.zoneControl.clear();
  const { rows } = await query('SELECT * FROM zone_control').catch(() => ({ rows: [] }));
  for (const r of rows) world.zoneControl.set(r.zone_id, r);
}
export function getZoneControl(zoneId) { return world.zoneControl.get(zoneId) || null; }
export function setZoneControlCache(zoneId, row) { if (row) world.zoneControl.set(zoneId, row); else world.zoneControl.delete(zoneId); }
export function getAllZoneControl() { return [...world.zoneControl.values()]; }
export function getOrgZones(orgId) { return [...world.zoneControl.values()].filter(z => z.org_id === orgId); }

// ─── Corp assets (Phase 2 investment) ────────────────────────────────────────
// world.orgAssets: zoneId -> [org_assets rows]. Corp commands write DB then
// reloadZoneAssets(zoneId) to re-sync a single zone's assets.
async function loadOrgAssets() {
  world.orgAssets.clear();
  const { rows } = await query('SELECT * FROM org_assets').catch(() => ({ rows: [] }));
  for (const r of rows) {
    if (!world.orgAssets.has(r.zone_id)) world.orgAssets.set(r.zone_id, []);
    world.orgAssets.get(r.zone_id).push(r);
  }
}
export async function reloadZoneAssets(zoneId) {
  const { rows } = await query('SELECT * FROM org_assets WHERE zone_id=$1', [zoneId]);
  if (rows.length) world.orgAssets.set(zoneId, rows); else world.orgAssets.delete(zoneId);
  return rows;
}
export function getZoneAssets(zoneId) { return world.orgAssets.get(zoneId) || []; }
export function getOrgAssets(orgId) { return [...world.orgAssets.values()].flat().filter(a => a.org_id === orgId); }

// ─── Corp ventures (Corporate Assets) ────────────────────────────────────────
// world.orgVentures: zoneId -> org_ventures row (one owned operating business per
// interior zone). Corp commands write DB then reloadVenture(zoneId). DB stays SoT.
async function loadOrgVentures() {
  world.orgVentures.clear();
  const { rows } = await query('SELECT * FROM org_ventures').catch(() => ({ rows: [] }));
  for (const r of rows) world.orgVentures.set(r.zone_id, r);
}
export async function reloadVenture(zoneId) {
  const { rows } = await query('SELECT * FROM org_ventures WHERE zone_id=$1', [zoneId]);
  if (rows.length) world.orgVentures.set(zoneId, rows[0]); else world.orgVentures.delete(zoneId);
  return rows[0] || null;
}
export function getVenture(zoneId) { return world.orgVentures.get(zoneId) || null; }
export function getAllVentures() { return [...world.orgVentures.values()]; }
export function getOrgVentures(orgId) { return [...world.orgVentures.values()].filter(v => v.org_id === orgId); }
export function getVentureByVendor(npcId) { return [...world.orgVentures.values()].find(v => v.vendor_id === npcId) || null; }

// ─── Corp rackets (protection) ───────────────────────────────────────────────
// world.orgRackets: npcId -> org_rackets row (one racket per shopkeeper). Keyed
// by npc_id rather than zone because the read that matters is on the vendor buy
// hot path — getRacket(npcId) must be O(1), not a scan (contrast
// getVentureByVendor, which is off the hot path and can afford one).
// Corp commands write DB then reloadRacket(npcId). DB stays SoT.
async function loadOrgRackets() {
  world.orgRackets.clear();
  const { rows } = await query('SELECT * FROM org_rackets').catch(() => ({ rows: [] }));
  for (const r of rows) world.orgRackets.set(r.npc_id, r);
}
export async function reloadRacket(npcId) {
  const { rows } = await query('SELECT * FROM org_rackets WHERE npc_id=$1', [npcId]);
  if (rows.length) world.orgRackets.set(npcId, rows[0]); else world.orgRackets.delete(npcId);
  return rows[0] || null;
}
export function getRacket(npcId) { return world.orgRackets.get(npcId) || null; }
export function getOrgRackets(orgId) { return [...world.orgRackets.values()].filter(r => r.org_id === orgId); }

export function getZone(id) { return world.zones.get(id) || null; }

// The building a room is inside, or null for a street tile, a facade or anything
// else on the open map. The room's own `flags.building_name` wins; a room without
// one borrows its facade's, through `world_exit_zone`, which on an interior names
// the facade (on a world tile the same key names the street, hence the map check).
export function buildingNameOf(zone) {
  const f = zone?.flags;
  if (!f || !(f.is_interior || f.is_apartment)) return null;
  if (f.building_name) return f.building_name;
  if (zone.map_id === 'map_world') return null;
  const facade = world.zones.get(f.world_exit_zone);
  return (facade?.map_id === 'map_world' && facade.flags?.building_name) || null;
}

// What a player is shown as a room's name: "Building - Room" inside a building,
// the stored name everywhere else. See composeRoomName for the prefix rules.
export function roomDisplayName(zone) {
  if (!zone) return '';
  const building = buildingNameOf(zone);
  return building ? composeRoomName(building, zone.name) : (zone.name || '');
}

// ── Transient zones (docs/systems-overland-void-travel.md) ───────────────────
// Synthetic zones that live in the world store WITHOUT a DB row. The void-
// crossing rooms are generated in memory and injected here so that movement,
// describe, and the per-player minimap treat them like any other zone (they all
// read world.zones). They are the ONE class of zone with no DB backing, so the
// never-persist guarantee is load-bearing:
//   • Nothing writes world.zones back to the DB — loadZones only reads, and the
//     content export queries the DB directly, never the live Map. So a transient
//     zone is inherently invisible to persistence/export.
//   • getAllZones() (the bulk scan corps/gps/work/etc. run) EXCLUDES them via the
//     transientZones marker set, so no wholesale reader treats a void room as a
//     real tile.
//   • Callers give void rooms a non-`map_world` map_id, so the flag/map-filtered
//     direct `world.zones.values()` iterators skip them naturally.
// Mirrors the setDoorCache / setZoneControlCache cache-setter idiom. Caller owns
// lifecycle: move players out before removing.
export function registerTransientZone(zone) {
  if (!zone?.id) throw new Error('registerTransientZone: zone.id required');
  const existing = world.zones.get(zone.id);
  world.zones.set(zone.id, {
    ...zone,
    // describeZone hard-requires a string description; a generated room that
    // forgets one would crash the arrival render. Default it like the rest.
    description: zone.description ?? '',
    exits: zone.exits || {},
    ambient_events: zone.ambient_events || [],
    flags: zone.flags || {},
    stains: zone.stains || {},
    // Preserve occupant sets across a re-register (relog re-derivation regenerates
    // the same room id) so a player already placed here isn't orphaned.
    players: existing?.players || new Set(),
    enemies: existing?.enemies || new Set(),
    npcs:    existing?.npcs    || new Set(),
    corpses: existing?.corpses || new Set(),
  });
  world.transientZones.add(zone.id);
  return world.zones.get(zone.id);
}

// Only ever removes a zone the transient registry owns — guards against a caller
// accidentally evicting a real DB-backed zone from the live world.
export function removeTransientZone(id) {
  if (!world.transientZones.has(id)) return false;
  world.zones.delete(id);
  world.transientZones.delete(id);
  return true;
}

export function isTransientZone(id) { return world.transientZones.has(id); }

// The authored room a zone is a copy of (an instance, server/engine/instances.js), or the zone itself. Ask this, never
// compare `current_zone` to an authored id, in any room that can be instanced.
export function templateOf(zoneId) { return (zoneId && world.zones.get(zoneId)?.instance_of) || zoneId; }

/**
 * The zone id it is SAFE to write to `players.current_zone`.
 *
 * A transient zone (a void crossing room, a dreamscape room) exists only in this
 * process's RAM and has no `zones` row. Persisting one strands the player in a
 * room that cannot exist after a restart — and the disconnect checkpoint in
 * server/index.js does exactly that today for anyone who drops mid-crossing or
 * mid-dream, because it writes `player.current_zone` unconditionally.
 *
 * Rather than ask ~90 assignment sites to remember the rule, every writer of the
 * COLUMN goes through here: a transient id falls back to the sleeper's real body
 * zone, then the anchor, then the start zone. RAM position is unaffected — the
 * player stays exactly where they are for the rest of the session; this only
 * decides what the durable row says if the session ends there.
 *
 * A system that genuinely needs to restore a transient location across a relog
 * must stash it itself (voidwalking's `crossing_room` player flag is the model).
 */
/**
 * The room the player's BODY is standing (or lying) in, right now.
 *
 * Not the same question as `persistableZone`, which is about what's safe to write to
 * `players.current_zone` and falls back to an anchor when it can't tell. This one is for
 * PHYSICS — weather, temperature, precipitation — and so it must never guess: a dreamer's
 * `current_zone` is a dreamscape with no sky, but the body it belongs to is lying in a room
 * that may well be in a blizzard. Returns null when there's genuinely no body zone, so a
 * caller can skip rather than silently apply the weather of somewhere else.
 */
export function bodyZoneOf(player) {
  return player?.sleeping?.bodyZone || player?._bodyZone || player?.current_zone || null;
}

export function persistableZone(player) {
  const zid = player?.current_zone;
  if (zid && !isTransientZone(zid)) return zid;
  // A player's own copy of an instanced room (server/engine/instances.js) saves as the authored room it copies, and
  // the next login builds them a fresh copy of it
  const of = zid && world.zones.get(zid)?.instance_of;
  if (of) return of;
  // Where the body really is while the mind is elsewhere. `sleeping.bodyZone` is
  // the sleep path; `_bodyZone` is the same idea for a drug trip, which has no
  // `sleeping` object. Both are set on entry and cleared on exit.
  const body = player?.sleeping?.bodyZone || player?._bodyZone;
  if (body && !isTransientZone(body)) return body;
  return player?.anchor_zone || 'zone_start';
}

// Build a small graph snapshot for the minimap: current zone + everything
// reachable within `depth` hops, with enough info to render an ASCII grid.
// Per-viewer minimap node filters. A plugin registers fn(zone, viewer) → boolean;
// a node is dropped if any filter returns false. Sync by design (getMinimapData is
// sync and hot) — a plugin backs its predicate with an in-memory cache, not a DB
// hit. This is how the yacht hides itself from players not on its invite list
// without the engine importing the plugin.
const minimapNodeFilters = [];
export function registerMinimapNodeFilter(fn) { if (typeof fn === 'function') minimapNodeFilters.push(fn); }

// Filter a list of zone objects for what `viewer` may see on any map surface, and
// resolve the yacht-over-water overlap (a visible yacht tile hides the water tile at
// the same cell; when the yacht is filtered out, the water underneath shows through).
// Shared by getMinimapData (sidebar) and the bigmap builder so both hide the Echelon
// from non-invitees identically.
export function applyMinimapVisibility(zones, viewer = null) {
  let vis = zones;
  if (minimapNodeFilters.length) {
    vis = zones.filter((z) => minimapNodeFilters.every((f) => { try { return f(z, viewer); } catch { return true; } }));
  }
  const yachtCells = new Set();
  for (const z of vis) if (z?.flags?.yacht) yachtCells.add(`${z.grid_x},${z.grid_y},${z.grid_z ?? 0}`);
  if (yachtCells.size) {
    vis = vis.filter((z) => z?.flags?.yacht || !yachtCells.has(`${z.grid_x},${z.grid_y},${z.grid_z ?? 0}`));
  }
  return vis;
}

// ── Minimap caches ───────────────────────────────────────────────────────────
// Every look and move built the minimap from scratch: an 8-hop search, a sweep of
// every zone in the world for the 9×9 window, and ~30 derived fields per tile.
// The layout and most fields only change when content does, so both are cached
// for MINIMAP_TTL_MS; a content edit shows up within that. Anything that depends
// on the viewer or on live state (shut, locks, danger, radiation, player_count,
// the visibility filter) is still worked out on every call. Transient zones
// (void crossings) are never cached: they're created and destroyed on the fly.
const MINIMAP_TTL_MS = 30_000;
const minimapLayoutCache = new Map();   // `${center}|${depth}` → { visited, ids, until }
const minimapTileCache = new Map();     // zoneId → { fields, until }
export function clearMinimapCache() { minimapLayoutCache.clear(); minimapTileCache.clear(); clearTileIndex(); }

export function getMinimapData(centerZoneId, depth = 8, viewer = null) {
  const centerZone = world.zones.get(centerZoneId);
  const layoutKey = `${centerZoneId}|${depth}`;
  const cachedLayout = minimapLayoutCache.get(layoutKey);
  let visited, ids;
  if (cachedLayout && Date.now() < cachedLayout.until) {
    ({ visited, ids } = cachedLayout);
  } else {
    ({ visited, ids } = minimapLayout(centerZoneId, centerZone, depth));
    // A layout that touches a transient zone can change any moment; don't keep it.
    let transient = false;
    for (const id of ids) if (world.transientZones.has(id)) { transient = true; break; }
    if (!transient) {
      if (minimapLayoutCache.size > 20_000) minimapLayoutCache.clear();
      minimapLayoutCache.set(layoutKey, { visited, ids, until: Date.now() + MINIMAP_TTL_MS });
    }
  }
  return minimapNodes(centerZoneId, visited, ids, viewer);
}

function minimapLayout(centerZoneId, centerZone, depth) {
  const centerMapId = centerZone?.map_id || null;

  const visited = new Map(); // zoneId -> distance
  const queue = [{ id: centerZoneId, distance: 0 }];
  visited.set(centerZoneId, 0);

  while (queue.length) {
    const { id, distance } = queue.shift();
    if (distance >= depth) continue;
    const zone = world.zones.get(id);
    if (!zone) continue;
    for (const neighborId of neighborZoneIds(zone)) {
      if (visited.has(neighborId)) continue;
      // Stay within the same map — prevents exterior zones bleeding into
      // an interior minimap and vice versa.
      if (centerMapId) {
        const neighbor = world.zones.get(neighborId);
        if (!neighbor || neighbor.map_id !== centerMapId) continue;
      }
      visited.set(neighborId, distance + 1);
      queue.push({ id: neighborId, distance: distance + 1 });
    }
  }

  // Beyond the reachable set, also surface the nearby-but-unreachable tiles that
  // fall inside the client's 9×9 render window (Chebyshev radius 4, same map/floor).
  // They render dimmed so it's clear there are tiles there you just can't reach in
  // `depth` hops. Only possible when the map is grid-placed. Keep WIN = the
  // client's R in minimap.js.
  const WIN = 4;
  const ids = new Set(visited.keys());
  // ⚠ THE GRID SWEEP IS FOR PLACED GROUND ONLY, AND TRANSIENT ZONES ARE EXCLUDED AT BOTH ENDS.
  //
  // Proximity is a fine way to find a neighbour on the world grid and a wrong one for anything
  // INSTANCED. Void-crossing rooms are per-instance and share one `map_id` (`map_void`), so the
  // `map_id` guard below protects a player on real ground from ever seeing somebody's crossing, and
  // does nothing at all to protect two crossers from each other: the moment a void room carries a
  // `grid_x`, this sweep would pull in whichever OTHER party is walking the same stretch of gap this
  // window and draw their rooms onto your minimap. Instancing is enforced by room IDs, never by
  // position, so position must not be allowed to reach across it.
  //
  // A crossing is charted by the exit BFS above instead, which is what the client's ashen-trail view
  // reads and what "the layout ahead stays fogged" depends on. Hence both guards: a transient CENTRE
  // takes no sweep at all, and a transient zone is never a candidate for anyone else's.
  const centerTransient = world.transientZones.has(centerZone.id);
  if (!centerTransient && centerMapId && centerZone.grid_x != null && centerZone.grid_y != null) {
    const cx = centerZone.grid_x, cy = centerZone.grid_y, cz = centerZone.grid_z ?? 0;
    const near = [], idx = placedIndex();
    for (let y = cy - WIN; y <= cy + WIN; y++) {
      for (let x = cx - WIN; x <= cx + WIN; x++) {
        for (const e of idx.get(`${centerMapId}|${cz}|${x},${y}`) || []) if (!ids.has(e[1])) near.push(e);
      }
    }
    near.sort((a, b) => a[0] - b[0]);   // the order the zones were loaded in, whichever tile they're on
    for (const [, id] of near) ids.add(id);
  }
  return { visited, ids };
}

// The fields of a minimap tile that don't depend on the viewer or on live state.
function minimapTileFields(zone) {
  const transient = world.transientZones.has(zone.id);
  const hit = !transient && minimapTileCache.get(zone.id);
  if (hit && Date.now() < hit.until) return hit.fields;
  // Building name(s) reachable from this tile — for the hover tooltip (same rule
  // as the full map's buildingsAt: an exit into an is_building zone).
  const buildings = [];
  for (const { target } of allExits(zone)) {
    const t = world.zones.get(target);
    if (t?.flags?.is_building) buildings.push(t.flags.building_name || t.name);
  }
  const fields = {
    name: roomDisplayName(zone),
    buildings,
    sanctuary: isSanctuary(zone),
    // Pass-through building tile: rendered as an enterable marker, not a room.
    enterable: isEnterableFacade(zone),
    building_name: zone.flags?.building_name || null,
    exits: primaryExits(zone),
    map_id: zone.map_id || null,
    grid_x: zone.grid_x, grid_y: zone.grid_y, grid_z: zone.grid_z,
    // spec is the GENERATED presentation (zone_derived.spec) and the only thing a
    // renderer should colour a tile from. marker/color/bg_color stay in the
    // payload for the tooltip and for a transient zone, which has no derived row.
    spec: specOf(zone.id),
    marker: zone.marker || null, color: zone.color || null, bg_color: zone.bg_color || null,
    poi: poiOf(zone), // landmark category — the map tints a building footprint by it
    building_type: buildingTypeOf(zone), // facade tile's type — drives the sidebar/full-map labels/icons overlay
    entrance: buildingEntranceDir(zone), // which edge the door faces — drives the map entrance arrow
    exit_dirs: interiorExitDirs(zone), // interior room's ways out — drives the interior map's exit arrows
    open_dirs: interiorOpenDirs(zone), // every cardinal side that's open — drives the "edge lines" door style
    terrain: zoneTerrain(zone), // 'road' | 'water' | 'grass' | null — tileable terrain styling
    district: (() => { const d = districtFor(zone); return { key: d.key, name: d.name, color: d.color }; })(),
    artery: Array.isArray(zone.flags?.artery) ? zone.flags.artery : (zone.flags?.artery ? [zone.flags.artery] : null),
    void_crossing: zone.flags?.void_crossing ? true : null, // a transient waste-crossing room → client renders the "crossing" trail view
    void_detour: zone.flags?.void_detour ? true : null,     // a risk-for-loot dead-end gamble off the trail
    void_hard: zone.flags?.void_hard ? true : null,         // a seeded hard node — rougher ambush lives here
    curtain: zone.flags?.curtain ? true : null, // the Architect's perimeter wall edge
    perimeter_gate: zone.flags?.perimeter_gate ? true : null, // the one break in the Curtain
    glacis: zone.flags?.glacis ? true : null, // turret killing-ground outside the gate
  };
  if (!transient) {
    if (minimapTileCache.size > 50_000) minimapTileCache.clear();
    minimapTileCache.set(zone.id, { fields, until: Date.now() + MINIMAP_TTL_MS });
  }
  return fields;
}

function minimapNodes(centerZoneId, visited, ids, viewer) {
  // Resolve per-viewer visibility (hides the yacht from non-invitees) before building
  // node payloads.
  const zoneObjs = applyMinimapVisibility([...ids].map((id) => world.zones.get(id)).filter(Boolean), viewer);

  // (No coord index here any more. This walked every zone in the world on every
  // minimap send — i.e. per move, per player — to auto-tile road connectors that the
  // build has already resolved into spec.feature.)
  const nodes = [];
  for (const zone of zoneObjs) {
    const node = {
      id: zone.id,
      ...minimapTileFields(zone),
      // Live: worked out on every call.
      danger: zoneDanger(zone),
      radiation: getZoneRadiation(zone),
      // A way in that a law is currently holding shut (shop hours, so far), asked
      // through the shut seam about the FINAL destination — a facade forwards into
      // its interior, which is the room whose hours are kept. Per viewer, because
      // the resident of a mixed-use building is exempt from its shop's hours.
      // The tile draws it red rather than accent, so a closed shop stops looking
      // like a door you can walk through until you have walked into it.
      shut: shutStatus(viewer, world.zones.get(resolveLanding(zone.id)))?.shut || null,
      ...(() => { const l = interiorLockDirs(zone, viewer); // ...which of those a lock holds shut (drawn red),
        return { locked_dirs: l.locked, unlockable_dirs: l.unlockable }; })(),   // ...and which of THOSE are yours to open (orange)
      is_current: zone.id === centerZoneId,
      reachable: visited.has(zone.id),
      player_count: zone.players.size,
    };
    // Drop the nulls before it goes on the wire. Most of the flags above are
    // `x ? true : null` — a road tile carries nine explicit `null`s and their key
    // names, re-serialized for every node, on every step. Absent and null read
    // identically to every consumer (all of them test truthiness; verified across
    // minimap.js, tablet-os.js and dispatch.js — none use `in`, `hasOwnProperty`
    // or `=== null`), so omitting them changes nothing but the byte count.
    // Booleans that are meaningfully `false` (is_current, reachable, sanctuary,
    // enterable) are kept — only null is dropped.
    for (const k of Object.keys(node)) if (node[k] === null) delete node[k];
    nodes.push(node);
  }
  return nodes;
}

// `keep`: a test on the live zone, asked before anything is copied. Copying all 18,000 takes
// 25 ms on a dev PC, so a caller after a handful should pass one.
export function getAllZones(keep = null) {
  // Transient (synthetic, non-DB) zones are excluded from the bulk scan — the
  // void-crossing rooms must never be seen as real tiles by corps/gps/work/etc.
  // The per-player minimap uses getMinimapData (exit-BFS from the center), not
  // this, so a player standing in a void room still sees it.
  // ⚠ NO `description`. This is a bulk scan over every tile in the world, and the
  // column is lazily read off the checkout in production (see loadZones) — copying
  // it here would fault in all 17k files on the first `map` command, which is the
  // one thing that scheme cannot survive. Nothing read it: every caller (corps,
  // gps, warmth, trucking, voidwalking, movement) wants coordinates, flags and
  // danger. A caller that genuinely needs the prose has a zone id and getZone().
  return [...world.zones.values()].filter(z => !world.transientZones.has(z.id) && (!keep || keep(z))).map(z => ({
    id: z.id, name: z.name,
    sanctuary: isSanctuary(z), radiation: getZoneRadiation(z), danger: zoneDanger(z),
    exits: z.exits, ambient_events: z.ambient_events, ambient_theme: z.ambient_theme, flags: z.flags,
    map_id: z.map_id, grid_x: z.grid_x, grid_y: z.grid_y, grid_z: z.grid_z,
    marker: z.marker, color: z.color, bg_color: z.bg_color, spec: specOf(z.id),
    player_count: z.players.size, enemy_count: z.enemies.size,
  }));
}

export function getZoneEnemies(zoneId) {
  const z = world.zones.get(zoneId);
  if (!z) return [];
  return [...z.enemies].map(id => world.enemies.get(id)).filter(Boolean);
}

// One live NPC by id — the npc twin of getZone(). Sync, cache-only.
export function getNpc(id) { return world.npcs.get(id) || null; }

export function getZoneNpcs(zoneId) {
  const z = world.zones.get(zoneId);
  if (!z) return [];
  return [...z.npcs].map(id => world.npcs.get(id)).filter(Boolean);
}

// Live NPCs carrying a given flag key — presence-independent (used e.g. by the
// charter system to find a field's assigned pilot even when they're off-site).
export function getNpcsByFlag(flagKey) {
  return [...world.npcs.values()].filter(n => n?.flags && n.flags[flagKey]);
}

// Relocate an NPC between zones in-memory (mirrors the ai-behaviour move seam).
export function moveNpcToZone(npcId, toZoneId) {
  const npc = world.npcs.get(npcId);
  if (!npc || npc.zone_id === toZoneId) return false;
  if (npc.zone_id) world.zones.get(npc.zone_id)?.npcs.delete(npcId);
  npc.zone_id = toZoneId;
  world.zones.get(toZoneId)?.npcs.add(npcId);
  return true;
}

export function getZoneCorpses(zoneId) {
  const z = world.zones.get(zoneId);
  if (!z) return [];
  return [...z.corpses].map(id => world.corpses.get(id)).filter(Boolean);
}

// A corpse in the player's zone, by id (a click, the loot router) or by a substring of its name
// (typed). With no target, the only corpse in the room, if there is exactly one.
export function resolveCorpse(targetStr, player) {
  const direct = getCorpse(targetStr);
  if (direct && direct.zoneId === player.current_zone) return direct;
  const corpses = getZoneCorpses(player.current_zone);
  if (!targetStr) return corpses.length === 1 ? corpses[0] : null;
  const t = targetStr.toLowerCase();
  return corpses.find((c) => c.name.toLowerCase().includes(t)) || null;
}

export function getZonePlayers(zoneId) {
  const z = world.zones.get(zoneId);
  if (!z) return [];
  return [...z.players].map(id => world.players.get(id)).filter(Boolean);
}

/**
 * Repair any drift between `player.current_zone` and the `zone.players` sets.
 *
 * Zone broadcasts are delivered by walking `zone.players` (see broadcast() in
 * server/index.js) rather than scanning every connected client, which is what
 * turns room chatter from O(players) per message into O(occupants). That trade
 * is only safe if the set is right — and a player who is missing from it stops
 * hearing their room with **no error and no obvious symptom**.
 *
 * Every path in the engine pairs `current_zone = X` with `addPlayerToZone`, and
 * the plugins that mutate the set directly (flight, charter) keep it consistent
 * too. But there are ~90 assignment sites across plugins, and "we checked them
 * all once" is not a guarantee that survives the next feature.
 *
 * So this sweep exists: it treats `current_zone` as the truth, fixes the sets,
 * and — importantly — LOGS what it fixed. Drift becomes a bounded blip with a
 * name attached, instead of a player quietly going deaf forever. Returns the
 * number of repairs so a caller (or a test) can assert on it.
 */
export function reconcileZoneMembership({ quiet = false } = {}) {
  let repaired = 0;
  for (const [pid, p] of world.players) {
    const zid = p?.current_zone;
    if (!zid) continue;
    const zone = world.zones.get(zid);
    if (!zone) continue;                 // transient/void zone — not a DB room
    if (zone.players.has(pid)) continue;
    // A player aboard an airborne aircraft is deliberately absent from the
    // ground zone's set (flight removes them on take-off) — not drift.
    if (p.posture === 'flying') continue;
    zone.players.add(pid);
    repaired++;
    if (!quiet) {
      console.warn(`[world] zone membership drift repaired: ${p.handle || pid} was in ${zid} but missing from its player set — some path set current_zone without addPlayerToZone()`);
    }
  }
  return repaired;
}

/**
 * The NPC twin of reconcileZoneMembership. Treats `npc.zone_id` as the truth and repairs the
 * `zone.npcs` sets to match it.
 *
 * This set had no reconciler at all for a long time, and the reason it got away with it is that
 * drift in it was INVISIBLE. `getZoneNpcs` hydrates ids through `world.npcs` and filters the
 * misses, so a stale id is silently dropped and a missing one is silently absent — an NPC in two
 * rooms, or in none, permanently, with no self-heal and nothing in the log. The stray-cat docs
 * call this out by name: "you get a cat in two rooms — or in none — permanently, silently".
 *
 * What changed is that it stopped being invisible. The street-actor feed
 * (server/engine/street-actors.js) draws a figure per zone occupant out the windscreen, so the
 * same drift now shows up as THE SAME PERSON STANDING ON TWO STREET CORNERS. That is a bug report
 * nobody could act on, because the symptom is nowhere near the cause: the culprit is whichever
 * path wrote `npc.zone_id` without going through moveNpcToZone/moveEntity, and it may have run
 * hours earlier.
 *
 * Both directions, unlike the player sweep — which only ever ADDS, because a player's own
 * `current_zone` write is paired with removePlayerFromZone by every path that exists. NPC
 * positions are mutated from more places (the AI move seam, the wander tick's respawn branch,
 * plugin relocations), so a stale membership is at least as likely as a missing one, and a stale
 * one is the half that duplicates a person on screen.
 *
 * Cost is trivial and deliberately so, since this runs on a timer: one pass over the zones whose
 * npc sets are non-empty (a few hundred entries across the whole world) plus one pass over
 * `world.npcs` (~215). No DB, no allocation per zone. Returns the repair count so a test can
 * assert on it, and LOGS what it fixed — a bounded blip with a name attached beats a person
 * quietly existing twice.
 */
export function reconcileNpcMembership({ quiet = false } = {}) {
  let repaired = 0;
  // 1. Drop memberships that are not where the NPC says it is — including ids for NPCs that no
  //    longer exist at all (killed and never cleaned up, or removed by a content deploy).
  for (const zone of world.zones.values()) {
    if (!zone.npcs.size) continue;
    for (const id of zone.npcs) {
      const npc = world.npcs.get(id);
      if (npc && npc.zone_id === zone.id && !npc._dead) continue;
      zone.npcs.delete(id);
      // a dead man keeps his zone_id till his respawn and is out of the room meanwhile (every
      // kill path takes him out), so one still listed is a leftover, not drift worth a line
      if (npc?._dead) continue;
      repaired++;
      if (!quiet) {
        console.warn(`[world] npc membership drift repaired: ${npc?.name || id} was listed in ${zone.id} but is ${npc ? `in ${npc.zone_id}` : 'gone from the world'} — some path moved it without moveNpcToZone()`);
      }
    }
  }
  // 2. Add the memberships that are missing. Transient/void zones are not DB rooms and hold no
  //    set, so an NPC in one is not drift — same exemption the player sweep makes.
  for (const [id, npc] of world.npcs) {
    const zid = npc?.zone_id;
    // a dead NPC (killed, or a CPhL man in the vat) is out of the room on purpose until he respawns
    if (!zid || npc._dead) continue;
    const zone = world.zones.get(zid);
    if (!zone || zone.npcs.has(id)) continue;
    zone.npcs.add(id);
    repaired++;
    if (!quiet) {
      console.warn(`[world] npc membership drift repaired: ${npc.name || id} thinks it's in ${zid} but was missing from its npc set — some path set zone_id without moveNpcToZone()`);
    }
  }
  return repaired;
}

export function addPlayerToZone(pid, zid) { world.zones.get(zid)?.players.add(pid); }
export function removePlayerFromZone(pid, zid) { world.zones.get(zid)?.players.delete(pid); }
export function setLivePlayer(pid, data) { world.players.set(pid, data); }
export function getLivePlayer(pid) { return world.players.get(pid) || null; }
export function getAllLivePlayers() { return [...world.players.values()]; }
export function removeLivePlayer(pid) { world.players.delete(pid); }

// Is this player object STILL the live session, by identity — not just by id?
// A reconnect builds a brand-new live player object and replaces the old one, so
// any deferred callback (a setTimeout captured mid-drink, a queued write) can be
// holding a discarded object whose stats are frozen at the moment the old socket
// died. Persisting from it silently rolls the new session back. Anything that
// mutates or writes a player from a timer must gate on this first.
export function isLivePlayer(player) {
  return !!player && world.players.get(player.id) === player;
}

// True while at least one session is connected. O(1) — world.players is filled
// at login (setLivePlayer) and cleared at logout (removeLivePlayer). The shared
// idle gate for schedule-driven ticks that only matter when players are online.
export function hasActivePlayers() { return world.players.size > 0; }

export function getEnemyInstance(id) { return world.enemies.get(id) || null; }
// What a body in a 3D view is doing this moment, an enemy's or a player's: 'atk' (it swung), 'hit' (it was hurt), 'die'. RAM only; a view
// plays the clip from `at` (plugins/streetfoes). Stamped where the swing or the damage happens, nowhere else.
// A listener (plugins/streetfoes) hears each beat so a view gets it at once, not on the next second.
const foeBeatListeners = [];
export function onFoeBeat(fn) { foeBeatListeners.push(fn); }
// `o` on a blow: { part, crit }, the body part it landed on and whether it was a critical; the fall carries the last one,
// so a view knows which bone broke and whether it took a limb off.
export function foeBeat(enemy, c, o = null) {
  if (!enemy) return;
  if (c === 'hit' && o) enemy._lastBlow = { part: o.part || null, crit: !!o.crit };
  const blow = c === 'die' ? enemy._lastBlow : c === 'hit' ? o : null;
  enemy._beat = { c, at: Date.now(), ...(blow?.part ? { part: blow.part } : {}), ...(blow?.crit ? { crit: 1 } : {}) };
  for (const fn of foeBeatListeners) { try { fn(enemy); } catch { /* a view never breaks a swing */ } }
}
// An enemy that walks onto the next tile (plugins/streetfoes) changes zone, so the tick's same-zone checks hold.
export function moveEnemyToZone(id, zoneId) {
  const e = world.enemies.get(id), to = world.zones.get(zoneId);
  if (!e || !to || e.zoneId === zoneId) return false;
  world.zones.get(e.zoneId)?.enemies.delete(id);
  e.zoneId = zoneId;
  to.enemies.add(id);
  return true;
}
// Enemies killed in the last few seconds, kept so a 3D view can play the fall before the body goes. RAM only.
export const fallenEnemies = new Map();
const FALLEN_MS = 8000;
export function removeEnemyInstance(id) {
  const e = world.enemies.get(id);
  if (e && (e.hp ?? 1) <= 0) {
    const now = Date.now();
    for (const [k, v] of fallenEnemies) if (now - v.at > FALLEN_MS) fallenEnemies.delete(k);
    fallenEnemies.set(id, { e, at: now });
  }
  if (e) world.zones.get(e.zoneId)?.enemies.delete(id);
  world.enemies.delete(id);
  if (e && fallenEnemies.get(id)?.e === e) foeBeat(e, 'die');
}

const SPAWN_MESSAGES = [
  n => `A ${n} drags itself out of the shadows.`,
  n => `A ${n} materializes from nowhere you can pinpoint.`,
  n => `Something wet hits the floor. A ${n} has arrived.`,
  n => `A ${n} shoulders through like it owns the place.`,
  n => `A ${n} drops from the ceiling with a hollow thud.`,
  n => `A ${n} rounds the corner, already looking for trouble.`,
  n => `You hear it before you see it. A ${n} emerges.`,
  n => `A ${n} crawls up through a floor grate and shakes itself off.`,
  n => `A ${n} squeezes through a gap that shouldn't be big enough.`,
  n => `A ${n} steps into the light, blinking slowly.`,
  n => `A ${n} pushes through, trailing something dark.`,
  n => `A ${n} appears at the edge of the room, sniffing.`,
  n => `There's a sound like tearing plastic. A ${n} is here.`,
  n => `A ${n} skitters in from somewhere you'd rather not think about.`,
  n => `A ${n} staggers in looking hungrier than you'd like.`,
  n => `The lights flicker. When they come back, a ${n} is standing there.`,
  n => `A ${n} unfolds itself from the corner.`,
  n => `A faint chemical smell precedes the ${n}.`,
  n => `You catch movement in your peripheral. A ${n}.`,
  n => `A ${n} peels away from the wall.`,
];

export function pickSpawnMessage(name) {
  return SPAWN_MESSAGES[Math.floor(Math.random() * SPAWN_MESSAGES.length)](name);
}

export function spawnEnemySync(template, zoneId) {
  const id = `ei_${Date.now()}_${Math.random().toString(36).slice(2,8)}`;
  const flags = template.flags || {};
  const instance = {
    instanceId: id, templateId: template.id,
    name: titleCaseName(template.name), description: template.description,
    hp: template.hp_max, hp_max: template.hp_max,
    hit: template.hit ?? 1, dodge: template.dodge ?? 1,
    weapon: Array.isArray(template.weapon) ? template.weapon : [],
    body_parts: Array.isArray(template.body_parts) ? template.body_parts : [],
    loot_table: template.loot_table || [],
    butcher_table: Array.isArray(template.butcher_table) ? template.butcher_table : [],
    butcher_difficulty: template.butcher_difficulty ?? 5,
    behavior: template.behavior, faction: template.faction,
    death_message: template.death_message, flags,
    behaviour_graph: template.behaviour_graph || {},
    zoneId, targetId: null, lastAttack: 0, statuses: [],
    // Where this instance came from, so a roaming or chasing mob can find its way
    // back. `zoneId` is mutated by every move, so the origin has to be recorded
    // separately or it's gone after the first step. Deliberately NOT `home_zone`:
    // every existing home_zone read is !isEnemy-guarded (an NPC's home is a place
    // it holds a key to and locks up behind it), and stamping that field on a mob
    // would quietly hand it NPC behaviours like GO_HOME.
    spawnZoneId: zoneId,
    // Lore-appropriate enemies (skittish scavengers, slow lumbering mutants)
    // hesitate before their FIRST attack after aggroing — set the moment they
    // acquire a target, checked separately from the normal attack-interval pace.
    aggroedAt: null,
    _ai: { currentNode: null, waitUntil: null, patrolPath: [], patrolTarget: null, patrolMode: 'walk', patrolIndex: 0, alertCooldown: 0, lastSay: 0, flags: {} },
  };
  world.enemies.set(id, instance);
  world.zones.get(zoneId)?.enemies.add(id);
  return instance;
}

export async function tickSpawns(broadcast) {
  // Skip entirely while idle (Phase 7b). nextSpawn timers are wall-clock based,
  // so due respawns simply fire on the next pass once a player reconnects — the
  // existing timer design catches up for free, no accumulation math needed.
  if (!hasActivePlayers()) return;
  const now = Date.now();
  // Iterate the in-memory cache — zone_spawns/enemies are static content the
  // dev-panel routes keep in sync via reloadSpawn/removeSpawn, so there's no
  // need to re-query the join every 10s. Each cached entry carries both the
  // enemy template and its nextSpawn clock.
  for (const t of world.spawnTimers.values()) {
    if (now < t.nextSpawn) continue;
    const zone = world.zones.get(t.zone_id);
    if (!zone) continue;
    // Sanctuary carve-out: no hostile spawns (checked per-tick, not just at
    // load, so tagging a zone takes effect without a reboot).
    if (zone.flags?.no_spawn || isSanctuary(zone)) { t.nextSpawn = now + t.respawn_seconds * 1000; continue; }
    const count = [...zone.enemies].filter(eid => world.enemies.get(eid)?.templateId === t.id).length;
    if (count < t.max_count && Math.random() * 100 < t.spawn_weight) {
      const instance = spawnEnemySync(t, t.zone_id);
      if (broadcast && zone.players.size > 0) {
        broadcast(t.zone_id, { type: 'zone_event', message: pickSpawnMessage(instance.name), refresh: true });
      }
    }
    t.nextSpawn = now + t.respawn_seconds * 1000;
  }
}

export function createCorpse(c) {
  world.corpses.set(c.id, c);
  world.zones.get(c.zoneId)?.corpses.add(c.id);
}

export function getCorpse(id) { return world.corpses.get(id) || null; }

// Relocate a corpse to another zone (used by shove/drag). Loot rows live in
// player_inventory keyed by the corpse id and carry no zone, so only the zone
// membership and the persisted zone_id move.
export async function moveCorpse(id, newZoneId) {
  const c = world.corpses.get(id);
  if (!c) return;
  world.zones.get(c.zoneId)?.corpses.delete(id);
  c.zoneId = newZoneId;
  world.zones.get(newZoneId)?.corpses.add(id);
  await query('UPDATE player_corpses SET zone_id=$1 WHERE id=$2', [newZoneId, id]).catch(() => {});
}

// Remove a corpse from the world and delete any loot rows owned by it so the
// DB doesn't accumulate orphaned _corpse loot. Called on loot/butcher and expiry.
export async function removeCorpse(id) {
  const c = world.corpses.get(id);
  if (!c) return;
  world.zones.get(c.zoneId)?.corpses.delete(id);
  world.corpses.delete(id);
  await query('DELETE FROM player_inventory WHERE player_id=$1', [id]);
  await query('DELETE FROM player_corpses WHERE id=$1', [id]).catch(() => {});
}

// The lines registered under one pool/theme key. Exported so the two-key rule is
// assertable: a resolution that silently ignored `flags.ambient_pool` would still
// return a plausible wasteland line for a wasteland tile and look perfectly fine,
// so a test has to be able to ask which SET a line came out of.
export function getAmbientPool(key) { return globalAmbientPool[key] || []; }

// Resolve a zone's weighted ambient pool: the sub-area voice it names, else the
// broad kind of place it is. Shared by getRandomAmbient so the two-key rule has
// exactly one implementation.
function poolFor(z, flagKey) {
  const named = z?.flags?.[flagKey];
  if (named && globalAmbientPool[named]?.length) return globalAmbientPool[named];
  return globalAmbientPool[z?.ambient_theme || 'indoors'] || [];
}

// Returns { message, loudness } or null.
export function getRandomAmbient(zoneId) {
  const z = world.zones.get(zoneId);
  const recent = zoneRecentAmbients.get(zoneId) || [];

  // Try zone-specific events first (no weight — they're hand-authored per zone).
  const zoneEvents = z?.ambient_events || [];
  const freshZone = zoneEvents.filter(e => !recent.includes(e));
  if (freshZone.length) {
    const pick = freshZone[Math.floor(Math.random() * freshZone.length)];
    _trackAmbient(zoneId, pick, recent);
    return { message: pick, loudness: 1.0 };
  }

  // Fall back to a global weighted pool.
  //
  // TWO KEYS, DELIBERATELY (2026-08-22). `ambient_theme` answers "what kind of
  // place is this" and has other readers — ambient-life gates its routines on it
  // and `knock` tests it for 'indoors' — so it must keep meaning the handful of
  // broad kinds it means today. `flags.ambient_pool` answers a different
  // question, "which voice do these tiles speak in", and names one authored set
  // of lines shared by a sub-area: The Wide Quiet, Hardpan, The Clinker.
  //
  // It exists because those lines used to be stamped onto every tile as a
  // per-zone `ambient_events` array. 11,633 generated fill tiles carried 29
  // distinct arrays between them — 9MB of the world load to say 243 things —
  // and the per-zone rung above is for prose written for ONE room, which those
  // were not. Naming the set once and pointing at it is what that rung's
  // fallback was always for; only the key was missing.
  //
  // Pool first, theme second: a tile that names a pool with nothing in it (a
  // typo, a half-finished region) drops to its theme rather than going silent.
  const pool = poolFor(z, 'ambient_pool').filter(e => e.enabled);
  if (!pool.length) return null;
  const fresh = pool.filter(e => !recent.includes(e.message));
  const source = fresh.length ? fresh : pool;

  // Weighted random selection.
  const totalWeight = source.reduce((s, e) => s + (e.weight || 100), 0);
  let rand = Math.random() * totalWeight;
  let pick = source[source.length - 1];
  for (const e of source) {
    rand -= (e.weight || 100);
    if (rand <= 0) { pick = e; break; }
  }
  _trackAmbient(zoneId, pick.message, recent);
  return { message: pick.message, loudness: pick.loudness ?? 1.0 };
}

// Returns a weather-themed ambient event for outdoor use, or null if none available.
export function getWeatherAmbient(zoneId, weatherTheme) {
  const pool = (globalAmbientPool[weatherTheme] || []).filter(e => e.enabled);
  if (!pool.length) return null;
  const recent = zoneRecentAmbients.get(zoneId) || [];
  const fresh = pool.filter(e => !recent.includes(e.message));
  const source = fresh.length ? fresh : pool;
  const totalWeight = source.reduce((s, e) => s + (e.weight || 100), 0);
  let rand = Math.random() * totalWeight;
  let pick = source[source.length - 1];
  for (const e of source) { rand -= (e.weight || 100); if (rand <= 0) { pick = e; break; } }
  _trackAmbient(zoneId, pick.message, recent);
  return { message: pick.message, loudness: pick.loudness ?? 1.0 };
}

function _trackAmbient(zoneId, message, recent) {
  const next = [...recent, message].slice(-RECENT_AMBIENT_WINDOW);
  zoneRecentAmbients.set(zoneId, next);
}

// Register a loud sound in a zone so quieter ambients are suppressed temporarily.
export function registerInterrupt(zoneId, loudness, durationMs = 8000) {
  const existing = zoneInterruptLoudness.get(zoneId);
  if (!existing || loudness > existing.loudness) {
    zoneInterruptLoudness.set(zoneId, { loudness, expiresAt: Date.now() + durationMs });
  }
}

// Returns the current interrupt loudness for a zone, or 0 if none active.
export function getInterruptLoudness(zoneId) {
  const entry = zoneInterruptLoudness.get(zoneId);
  if (!entry) return 0;
  if (Date.now() > entry.expiresAt) { zoneInterruptLoudness.delete(zoneId); return 0; }
  return entry.loudness;
}

// ── WHAT A ZONE EDIT INVALIDATES ─────────────────────────────────────────────
//
// `reloadZone` keeps `world.zones` honest after a dev-panel write, and for a long time that was
// taken to be the whole job. It is not: several systems build their own SPATIAL indexes over the
// zone rows — a coordinate index, a set of region rim gates — and none of them is the zones Map,
// so refreshing that Map leaves every one of them describing the world as it was at boot.
//
// ⚠ AND THE FAILURE IS SILENT AND PERMANENT. Nothing throws, nothing logs, and no amount of
// reloading helps, because reloading is what is not working. You move a tile in the editor, the
// room moves, and the flight sim, the road network and the map rim all go on believing the old
// coordinates until the process restarts.
//
// Sync by design, exactly like registerMinimapNodeFilter above: a reload is a dev-panel action, so
// this is nowhere near a hot path, and an invalidator that has to be awaited is one a caller can
// forget to await. A hook throws at most once, into the log, and the other hooks still run — one
// plugin failing to drop a cache must not leave the others holding theirs.
const zoneReloadHooks = [];
export function registerZoneReloadHook(fn) { if (typeof fn === "function") zoneReloadHooks.push(fn); }
function fireZoneReload(zoneId) {
  for (const fn of zoneReloadHooks) {
    try { fn(zoneId); } catch (e) { console.error(`[world] zone-reload hook: ${e.message}`); }
  }
}

export async function reloadZone(zoneId) {
  // query-lint-ok: this IS the re-loader for world.zones — the read that keeps
  // the Map honest after a dev-panel write. It cannot read the Map.
  const { rows } = await query('SELECT * FROM zones WHERE id = $1', [zoneId]);
  clearMinimapCache();   // a builder's edit shows on the next look, not 30 s later
  if (!rows.length) return;
  const zone = rows[0];
  const existing = world.zones.get(zoneId) || { players: new Set(), enemies: new Set(), npcs: new Set(), corpses: new Set() };
  world.zones.set(zoneId, {
    ...zone,
    exits: zone.exits || {},
    ambient_events: zone.ambient_events || [],
    flags: zone.flags || {},
    players: existing.players,
    enemies: existing.enemies,
    npcs: existing.npcs,
    corpses: existing.corpses,
    // Carry the threat-score cache forward — it's derived from spawnTimers,
    // not the zones row, and recomputed only at boot and on spawn edits. A
    // zone save must not zero it until the next reboot.
    _threatScore: existing._threatScore,
  });
  await applyExitOverrides(zoneId);
  _exitsVersion++;
  // Everything downstream that indexed this zone by POSITION rather than by id. Fired after the
  // row is in the Map, so a hook that rebuilds eagerly reads the new world rather than the old.
  fireZoneReload(zoneId);
}

// Returns true and records the cooldown if this enemy type can shout; false if suppressed.
// zoneId: if provided, also enforces a 30-second per-zone cooldown across all enemy types.
export function tryBattleCry(templateId, zoneId, cooldownMs = 10000) {
  const now = Date.now();
  const lastType = battleCryTypeCooldowns.get(templateId) || 0;
  if (now - lastType < cooldownMs) return false;
  if (zoneId) {
    const lastZone = battleCryZoneCooldowns.get(zoneId) || 0;
    if (now - lastZone < 30000) return false;
    battleCryZoneCooldowns.set(zoneId, now);
  }
  battleCryTypeCooldowns.set(templateId, now);
  return true;
}

export { world };
