// Flight — shared state substrate for the plugin's submodules.
//
// index.js owns the flight *verbs* and the tick loop; combat.js / contracts.js /
// hangars.js / hazards.js / acquisition.js are the *systems*. They all need the
// same live-aircraft registry, the computed-overlay coord lookup, the synthesized
// HUD payload, and the shared park/crash transitions — so those live here, in one
// place, and every module imports them. Nothing here is a command; it's the
// engine-facing seam the whole plugin shares.

import { query } from '../../server/models/db.js';
import { landformTile, landformTier } from '../../client/shared/wildlands.js';
import { lavaTopZ } from '../../client/shared/lava.js';
import { world, getZone, getAllZones, getLivePlayer, getMinimapData, buildingEntranceDir, getRegion, addPlayerToZone, removePlayerFromZone, airfieldOf, getZoneFurniture, isTransientZone } from '../../server/engine/world.js';
import { OPPOSITE } from '../../server/engine/directions.js';

// Whether a type's gear folds away. By class, except the Viper, which shares `heli` with the
// skidded Dragonfly and says so in its own row. Everything else, the Mule included, is fixed.
export const gearRetracts = (type) => ['gunship', 'heavy', 'drake'].includes(type?.class) || !!type?.data?.retract_gear;
import { describeZone } from '../../server/engine/commands/describe.js';
import { biomeOf, districtBiome } from './biomes.js';
import { thermalLiftMax, heatOfCell } from '../../client/shared/thermals.js';
import { skylineFar, CURTAIN_FAR, BLOCKS_FAR, SHIP_FAR } from '../../client/shared/skyline-tall.js';
import { lotSides } from '../../scripts/content/derive.mjs';
import { normalizeLivery, contactPaint } from './livery.js';
import { padRadius } from '../../client/shared/pad-lift.js';
import { doorStyleFor } from '../../client/shared/door-styles.js';
import { standAt } from '../../server/engine/vehicle-stand.js';
import { veiled, uncharted, unchartedRegion } from '../../server/engine/veil.js';
import { aircraftLiveryModel } from '../../client/shared/livery-sets.js';
import { sendToPlayer, sendToZone, sendToZoneExcept } from '../../server/engine/messaging.js';
import { setPosture, forceStand } from '../../server/engine/posture.js';
import { handlePlayerDeath } from '../../server/engine/gameLoop.js';
import { emit, on } from '../../server/engine/events.js';
import { streetActors } from '../../server/engine/street-actors.js';
import { applyCrashCollateral, isSeverelyImpaired } from './collateral.js';
import { setDownCompanions, killCompanions } from './companions.js';
import { isResidentOf } from '../../server/engine/apartments.js';
import { getEnvironmentState, getWeatherFieldSnapshot, getWeatherEvent, getZonePowerStatus, getZoneEmergencyLighting, getZoneOnGrid, groundAccum, getWindKphAtGrid, getPrecipAtGrid, getAshAtGrid, getDayWind } from '../../server/engine/environment.js';
import { ASH_WORD } from '../../client/shared/fallout.js';
import { gatherHookSync } from '../../server/engine/plugins.js';
import { isPrivateCraft, indexAircraft, unindexAircraft } from './access.js';
import { KT_MS, FT_M, TILE_M } from '../../client/shared/world-scale.js';
import { knotSpeed } from '../../client/shared/ship-motion.js';
import { isHoverCar } from '../../client/shared/hover-cars.js';
import { isHoverCraft } from '../../client/shared/hover-bikes.js';
import { parkedNear } from '../../server/engine/vehicle-access.js';
import { textMinigamesSync } from '../../server/engine/presentation.js';

export const TICK_MS = 3000;
// Overall traversal pace — a single knob that slows the flight down without
// touching burn, so a leg reads a little more leisurely across the map.
export const FLIGHT_PACE = 0.78;
export const BINGO_FRAC = 0.20;
export const REFUEL_PRICE_PER_UNIT = 2;
export const BANDS = ['ground', 'low', 'cruise', 'high'];
export const BAND_LABEL = { ground: 'GND', low: 'LOW', cruise: 'CRUISE', high: 'HIGH' };
export const BAND_BURN = { ground: 1, low: 1, cruise: 1.25, high: 1.6 };

// ── Air-to-air contacts (Phase A: see other airborne craft) ───────────────────
// A pilot sees other airborne craft within CONTACT_RANGE tiles. When one is inside
// FAST_SYNC_RANGE the client raises its own flightsync cadence (a client-side call)
// so the mutual position picture stays fresh enough to fly formation — and, in the
// later phases, to fight. Kept as one knob-pair so the netcode bubble is tunable.
export const CONTACT_RANGE = 12;
export const FAST_SYNC_RANGE = 5;

// ── Air-to-air guns (Phase B) ─────────────────────────────────────────────────
// The client owns aim (manual pipper tracking) and reports an aimQuality; the server
// owns consequences. GUN_RANGE/CONE are the client's tight solution; the *_GATE pair
// is the lenient server anti-spoof envelope (allows for ~sync lag). GUN_DMG is the hull
// fraction a perfectly-aimed burst deals, before the defender's opposed jink reduces it.
export const GUN_RANGE = 2.2;        // client effective gun range (tiles)
export const GUN_RANGE_GATE = 3.4;   // server range gate (lenient for lag)
export const GUN_CONE_GATE = 24;     // server bearing gate (deg off the shooter's nose)
export const GUN_DMG = 0.16;         // hull fraction per solid burst at perfect aim
export const GUN_COOLDOWN_MS = 550;  // min ms between bursts (server-enforced)

// ── Air-to-air missiles (Phase C) ─────────────────────────────────────────────
// Lockable seekers for beyond-guns kills, flares as the counter. The client owns the
// lock *cycle* feel (hold the bogey in the seeker cone LOCK_TIME_MS to acquire); the
// server validates the lock (`airlock`) and owns the entire missile outcome — launch,
// flight time, flare/jink defeat rolls, damage. Ammo = the airframe's hardpoints,
// spent per sortie and rearmed free on parking at a field (guns stay infinite).
export const MISSILE_RANGE = 8;           // client seeker range (tiles)
export const MISSILE_RANGE_GATE = 9.5;    // server range gate (lenient for lag)
export const MISSILE_FLIGHT_MS = 4000;    // launch → impact resolution window
export const MISSILE_PK = 0.7;            // base kill probability of a clean shot
export const MISSILE_DMG = 0.5;           // hull fraction on impact (two kill a healthy craft)
export const MISSILE_COOLDOWN_MS = 1500;  // min ms between launches (server-enforced)
export const FLARE_DEFEAT = 0.6;          // chance flares decoy an inbound seeker
export const FLARE_WINDOW_MS = 5000;      // how long a flare burst covers you
export const FLARE_COOLDOWN_MS = 8000;    // launcher recycle time
// Missiles remaining on the rails (in-memory per sortie; null = full rails).
export function mslAmmo(live) { return live.msl ?? (live.type?.hardpoints || 0); }

// ── Missile SWARM (the Viper's fire-and-forget barrage) ───────────────────────
// An armed heli with `data.salvo > 1` ripples that many seekers off the rails in ONE
// trigger squeeze at the bore-designated bogey — NO lock, NO seeker tone, NO RWR lock
// warning (the target only gets the inbound-missile shout as they arrive). The trade for
// skipping the lock cycle: each dumb seeker is less likely to connect (SWARM_PK_MULT) and
// carries a smaller warhead (SWARM_DMG_MULT) than a full locked Hellfire, and the launch
// envelope is a wide forward cone rather than a tight seeker gate. Flares/notch still defeat
// each one individually, so a swarm overwhelms by numbers, not certainty.
export const SWARM_PK_MULT = 0.5;        // per-seeker kill-prob vs a clean locked shot (no lock = dumber)
export const SWARM_DMG_MULT = 0.7;       // per-seeker warhead vs a full Hellfire
export const SWARM_CONE = 45;            // forward launch cone (deg off the nose) — no lock, so lenient
export const SWARM_COOLDOWN_MS = 2200;   // ripple reload between swarms
export function salvoOf(live) { return Math.max(1, live.type?.data?.salvo || 1); }

// ── Bombs (the Shrike's dive ordnance) ────────────────────────────────────────
// Bombs are counted separately from the missile rails because they are a separate
// stores question: `data.bombs` is the authored load and an airframe without it can
// never carry one, whatever its hardpoint count says. In-memory per sortie exactly
// like mslAmmo (null = a full load), floored at zero so a spent rack reads honestly.
export function bombLoad(live) { return Math.max(0, live.type?.data?.bombs || 0); }
export function bombAmmo(live) { return Math.max(0, live.bombs ?? bombLoad(live)); }

// ── Piloting IP margins ───────────────────────────────────────────────────────
// ⚠ THE THIRD ARGUMENT TO awardSkillUse IS A SKILL-CHECK MARGIN, NOT AN XP AMOUNT
// — a BIGGER number pays LESS. `awardIp` rolls `chance = base / (1 + |margin| *
// scale)` (server/engine/ip.js), so on the default tunables 0.5 is ~50%, 1 is
// ~33%, 2 is 20%, 4 is ~11%, and 0 is a GUARANTEED point. The parameter means
// "how far INSIDE your ability this was", because you learn at the edge.
//
// These constants exist because that reads backwards at a call site, and it had
// been read backwards at every one of them: `bombKillAA` passed 3 — the lowest
// rate in the plugin — directly under a comment promising it "pays out
// generously: this is the hardest way in the game to kill one", while takeoff,
// landing, `startup`, `climb` and `scan` all passed 0, a guaranteed point per
// press. Two of those are repeatable on the apron at will, so piloting was
// trained fastest by starting the engine over and over, and combat trained it
// slower than routine flying did.
//
// ⚠ Nothing here is 0, deliberately. A silenced AA site comes back as soon as a
// living engineer repairs it (plugins/aa-sites), so every award below is farmable
// given patience, and a guaranteed point is a faucet rather than a reward.
// ⚠ Where a real skillCheck already ran, pass ITS `.margin` instead of any of
// these — that is what the parameter is for, and it makes a barely-made climb
// teach more than a comfortable one. Only events with no check of their own
// belong in this table.
export const PILOT_IP = {
  BOMB_KILL:    0.5,   // ~50% — dive-bombing an AA site: the hardest kill in the game
  MISSILE:      1,     // ~33% — ammo-limited, one award per impact
  AA_SILENCED:  1,     // ~33% — a swarm or strafe pass that kills a battery
  LANDING:      1.5,   // ~25% — the half of flying that is actually hard, once a trip
  GUNS:         2,     // ~20% — free ammo, and a burst rolls repeatedly across one pass
  TAKEOFF:      2,     // ~20%
  ROUTINE:      4,     // ~11% — `startup`/`scan`: repeatable on the ground, at will
};

// ── Continuous-flight seam (Phase 1 slice) ────────────────────────────────────
// The overhaul's continuous energy model runs client-side; the server reconciles
// and owns the consequences. It's gated to ONE airframe (the Mayfly) for the slice
// — every other type keeps the discrete band/deck flow untouched until Phase 3.
// Craft flown on the continuous cockpit sim. The whole fleet is here now — the fixed-wing
// set plus the Dragonfly (VTOL), which flies the client's dedicated hover model (collective
// + cyclic + pedals) instead of the old modal VTOL-lift deck.
export const CONTINUOUS_TYPES = new Set(['ac_mayfly', 'ac_mule', 'ac_leviathan', 'ac_reaper', 'ac_carcass', 'ac_dragonfly', 'ac_grasshopper', 'ac_locust', 'ac_viper', 'ac_shrike', 'ac_drake', 'ac_merlin', 'ac_hornet', 'ac_swift', 'ac_courser', 'ac_wolverine', 'ac_regent', 'ac_hedgehog']);
export function isContinuous(live) { return !!live && CONTINUOUS_TYPES.has(live.type?.id); }

// Continuous altitude (ft) → the legacy band the consequence systems still read
// (noise / no-fly / combat branch on this). A derived shim so those systems don't
// need rewriting for the slice.
export const ALT_LOW = 500, ALT_CRUISE = 1200;
export function bandFromAltitude(alt, onGround) {
  if (onGround || alt < 15) return 'ground';
  if (alt < ALT_LOW) return 'low';
  if (alt < ALT_CRUISE) return 'cruise';
  return 'high';
}

// ── Cabin loadout (weight & balance) ──────────────────────────────────────────
// Configurable haulers (they have BOTH seats and cargo capacity) can be re-rigged in
// the hangar between more passengers and more cargo, within one fixed payload budget.
// The per-aircraft choice lives in custom_data.loadout = { seats, cargoCap }; unset =
// the type's authored split. `seats` is total occupancy (pilot included).
export const SEAT_KG = 90;
// Rental billing: a flat desk fee up front (charged at rent = price_rent_hourly), then a
// running meter while airborne — an operating fee every RENTAL_BILL_MS of FLIGHT time that
// bundles gas + upkeep, so a renter never pays at the pump or for repairs (the desk covers
// maintenance). Buying instead makes you responsible for your own fuel and repairs.
export const RENTAL_BILL_MS = 30 * 60 * 1000;   // bill per 30 min of flight
export function rentalOpFee(type) { return Math.max(30, Math.round((type?.price_rent_hourly || 200) * 0.5)); }
export function isConfigurable(type) { return (type?.seats || 0) >= 2 && (type?.cargo_capacity || 0) > 0; }
export function loadoutBudget(type) { return (type?.seats || 1) * SEAT_KG + (type?.cargo_capacity || 0); }
export function effLoadout(row, type) {
  const c = row?.custom_data?.loadout;
  if (c && Number.isFinite(c.seats)) return { seats: Math.max(1, c.seats), cargoCap: Math.max(0, c.cargoCap || 0) };
  return { seats: type?.seats || 1, cargoCap: type?.cargo_capacity || 0 };
}

export const DIRS = {
  n: [0, -1], s: [0, 1], e: [1, 0], w: [-1, 0],
  ne: [1, -1], nw: [-1, -1], se: [1, 1], sw: [-1, 1],
};
export const DIR_ALIASES = { north: 'n', south: 's', east: 'e', west: 'w',
  northeast: 'ne', northwest: 'nw', southeast: 'se', southwest: 'sw' };

// ── Heading model (degrees) ───────────────────────────────────────────────────
// Heading is stored on the row as a string but is really a compass degree
// (0=N, 90=E, 180=S, 270=W). Legacy cardinal strings map in. Movement uses a
// continuous heading vector + sub-tile float accumulation, so `heading 247` flies
// a true bearing across the tile grid, not just one of eight steps.
const CARD_DEG = { n: 0, ne: 45, e: 90, se: 135, s: 180, sw: 225, w: 270, nw: 315 };
export function toDeg(h) {
  if (h == null) return 0;
  if (typeof h === 'number') return ((h % 360) + 360) % 360;
  if (CARD_DEG[h] != null) return CARD_DEG[h];
  const n = parseInt(h, 10);
  return Number.isFinite(n) ? ((n % 360) + 360) % 360 : 0;
}
export function degToCardinal(deg) {
  const dirs = ['n', 'ne', 'e', 'se', 's', 'sw', 'w', 'nw'];
  return dirs[Math.round(((deg % 360) + 360) % 360 / 45) % 8];
}
// Screen/grid vector for a heading: N = -y, E = +x.
export function headingVec(deg) {
  const r = deg * Math.PI / 180;
  return [Math.sin(r), -Math.cos(r)];
}
// Bearing (deg) from one grid point to another (N-up).
export function bearingDeg(fromX, fromY, toX, toY) {
  const dx = toX - fromX, dy = toY - fromY;
  return ((Math.atan2(dx, -dy) * 180 / Math.PI) % 360 + 360) % 360;
}

// ── Surface coord index (the computed-overlay lookup) ─────────────────────────
// When two map_world zones share a grid tile (e.g. a bespoke landmark stamped ONTO an
// existing terrain tile — the Echelon sits on a Coldwater Basin water cell), the index can
// only hold one. Rank them so the content-bearing tile always wins its grid instead of
// last-iterated-wins silently clobbering it: a landmark/airfield/building outranks a road,
// which outranks bare terrain. Used by both surfaceAt (live) and the flightsim snapshot.
export function surfaceRank(flags = {}) {
  if (flags.yacht) return 3;                                             // bespoke landmark — always owns its tile
  if (flags.airfield_id || flags.building_type) return 2;               // airfield / building
  // Road, by every signal isRoadCell reads — including PAINTED `terrain:'road'`/`dirt_road`.
  // The terrain paint was missing here, so a painted street ranked as bare terrain and any
  // other zone sharing its grid won the tile on last-iterated-wins: the asphalt simply wasn't
  // in the payload and the street had a hole in it out the canopy. 144 of the world's 163 road
  // tiles are painted-only, so this was most of them.
  if (/^(road_|runway_|statue)/.test(flags.icon || '')
      || (Array.isArray(flags.artery) && flags.artery.length)
      || flags.terrain === 'road' || flags.terrain === 'dirt_road' || flags.terrain === 'weighbridge') return 1; // road / artery / statue
  return 0;                                                             // plain terrain (water, land)
}
let _coordIndex = null;
let _bounds = null;

// ── A SHIP UNDER WAY ─────────────────────────────────────────────────────────
// Whoever runs a ship (plugins/yacht, plugins/yacht/ship.js) registers her here by her exterior zone's id: `get` answers
// her live state and her last knot (client/shared/ship-motion.js). The map window's cell and the far list's row both
// carry the knot, and every page runs it on from there, so she's in one place for everybody. RAM only.
const _shipSims = new Map();   // zone id -> () => { state, knot }
export function registerShipSim(zoneId, get) { _shipSims.set(zoneId, get); _ships = null; }

// Her knot as it goes to a page: `sn` is our clock now, which the page turns to its own (glass/ships.js), and `gw` the
// side her gangway's down on, so a page hears about that with her position and not at its next window. `dk` is a ship with
// no power aboard: not a window lit in her.
export function shipKnot(zoneId) {
  const sim = _shipSims.get(zoneId)?.(), k = sim?.knot;
  // ⚠ AT REST SHE'S SENT THE SAME EVERY TIME, clock and all: a window with one number different is a new window, and every
  // seat in sight of her would build its view again at each push (client map-intern.js). Nothing moves, so no clock needed.
  return k ? { ...k, ...(k.still ? {} : { sn: Date.now() }), ...gangwayOf(getZone(zoneId)?.flags), ...(sim.dark ? { dk: 1 } : {}) } : null;
}
// her gangway, lowered to the pier on this side: plugins/yacht dockTo sets flags.entrance while it's down
const gangwayOf = (flags) => { const ent = String(flags?.entrance || ''); return /^(n|s|e|w|north|south|east|west)$/.test(ent) ? { gw: ent[0] } : {}; };

// How a ship stands right now: { heading, sub, wake, gw, kn }. `live` false is a bake, which has only what's authored.
// The map window's cell and the far list's row (skylineNear) both read it, so she can't point two ways.
function shipState(cell, live) {
  // ⚠ HER ZONE'S FLAGS, NOT THE INDEX'S COPY. Docking and undocking put a new object on the zone, and the index went on
  // holding the old one, so a gangway let down didn't show until something rebuilt the whole index.
  const z = getZone(cell.id), flags = z?.flags || cell.flags;
  const out = { heading: Number(flags?.heading) || 0, ...gangwayOf(flags) };
  const s = live && z ? _shipSims.get(cell.id)?.()?.state : null;
  if (!s) return out;
  out.heading = +s.hdg.toFixed(2);
  const sx = s.x - z.grid_x, sy = s.y - z.grid_y, spd = knotSpeed(s);
  if (Math.abs(sx) > 1e-4 || Math.abs(sy) > 1e-4) out.sub = { x: +sx.toFixed(4), y: +sy.toFixed(4) };
  if (spd > 0.02) out.wake = { spd: +spd.toFixed(3) };
  out.kn = shipKnot(cell.id);
  return out;
}

// SHE'S CROSSED INTO ANOTHER TILE (plugins/yacht, with her zone's grid already on the new one). Her entry in the index
// is moved and the water she was over put back, since rebuilding it for every tile of a passage is 18,000 zones a time.
// ⚠ AND WHAT REMEMBERS WHERE SHE WAS GOES WITH IT: the far list, the pilots' field list and the world map.
export function moveShipTile(zoneId, x0, y0, x1, y1) {
  _ships = null; _gpsDir = null; _worldMap = null;
  if (!_coordIndex) return;
  const from = `${x0},${y0}`, to = `${x1},${y1}`, cell = _coordIndex.get(from);
  if (from === to) return;
  if (cell?.id !== zoneId) { buildCoordIndex(); return; }
  if (cell.under) _coordIndex.set(from, cell.under); else _coordIndex.delete(from);
  cell.under = _coordIndex.get(to) || null;
  _coordIndex.set(to, cell);
}

export function buildCoordIndex() {
  const idx = new Map();
  let minx = Infinity, maxx = -Infinity, miny = Infinity, maxy = -Infinity;
  for (const z of getAllZones()) {
    if (z.map_id !== 'map_world' || z.grid_x == null || z.grid_y == null) continue;
    // SURFACE only. The Under (grid_z −1/−2) shares the world grid with the street above it —
    // 202 zones deep — and a sewer gallery is not what you see from an aircraft. It also has no
    // road/building flags, so it ranked 0 and could take the tile off a painted street on a tie.
    if (z.grid_z != null && z.grid_z !== 0) continue;
    const key = `${z.grid_x},${z.grid_y}`, prev = idx.get(key);
    // Keep the higher-priority tile when two zones collide on one grid (see surfaceRank).
    if (!prev || surfaceRank(z.flags || {}) > surfaceRank(prev.flags)) {
      // (a ship keeps the water she's over, for when she moves off it: moveShipTile)
      idx.set(key, { id: z.id, name: z.name, flags: z.flags || {}, danger: z.danger, ...(z.flags?.yacht ? { under: prev || null } : {}) });
    } else if (prev.flags.yacht && !prev.under) prev.under = { id: z.id, name: z.name, flags: z.flags || {}, danger: z.danger };
    minx = Math.min(minx, z.grid_x); maxx = Math.max(maxx, z.grid_x);
    miny = Math.min(miny, z.grid_y); maxy = Math.max(maxy, z.grid_y);
  }
  _coordIndex = idx; _ships = null;
  _bounds = Number.isFinite(minx) ? { minx, maxx, miny, maxy } : { minx: 0, maxx: 0, miny: 0, maxy: 0 };
}
export function surfaceAt(x, y) {
  if (!_coordIndex) buildCoordIndex();
  return _coordIndex.get(`${x},${y}`) || null;   // null = open air (no obstacle)
}
export function bounds() { if (!_bounds) buildCoordIndex(); return _bounds; }

// DROP THE SPATIAL INDEX, so the next read rebuilds it from the zones Map as it stands now.
//
// Lazy rather than eager on purpose: a region move is many single-zone writes in a row, and
// rebuilding an index over every mapped zone once per tile would turn one editor drag into
// thousands of full sweeps. Nulling is O(1) and the cost is paid once, on the next read that
// actually wants it.
//
// ⚠ `_bounds` GOES WITH IT. It is derived in the same pass and cached in its own variable, so
// leaving it behind would give the next caller a fresh index inside a stale rectangle — which is
// worse than either being stale on its own, because the two would disagree.
export function invalidateCoordIndex() { _coordIndex = null; _bounds = null; _skyline = null; _blocks = null; _ships = null; _curtainIn.clear(); }

// ── THE RENDER OVERLAY — GROUND THAT IS THERE WITHOUT BEING PLACED ───────────
//
// Another vehicle system may own ground the `zones` table does not: today that is the void
// corridor, a highway laid between two regions' road mouths and synthesised from a weekly seed
// rather than stored (plugins/trucking/roadnet.js). It is real ground — a truck drives on it, a
// walker stands on it, it has buildings and boards — and until this hook the flight sim could not
// see a yard of it, so a pilot crossed the same journey over `kind: 'air'`.
//
// Registered rather than imported, in the direction the dependency already runs: trucking imports
// this file, so this file cannot import trucking. Same shape as `registerCrossingDistance` and
// `registerZoneReloadHook`, and for the same reason.
//
// ⚠ THIS IS A RENDER PROVIDER. IT MUST NEVER BECOME `surfaceAt`.
//
// `surfaceAt` is the index of PLACED tiles, and the question "does a tile exist here" is load-
// bearing for things that have nothing to do with drawing: `regionGates` finds a region's road
// mouths by testing that the map STOPS beside them, and voidwalking's `isMapRim` decides where the
// world runs out and the muster opens. Fold synthesised ground into the index and every rim tile
// grows a neighbour — no gates, no rim, no way into the void, and the corridor this overlay draws
// stops being derivable at all. So the overlay is handed to `mapWindow` as its `at` parameter, the
// seam that already exists for exactly this, and nowhere else.
//
// ⚠ AND IT IS NOT IN THE BAKE. `buildFlightSnapshot` keeps `mapWindow`'s default, deliberately:
// the snapshot is a FILE and the corridor is reseeded every week, so a baked highway would be
// wrong by Monday with nothing to say so.
let _cellOverlay = null;
export function registerCellOverlay(fn) { _cellOverlay = typeof fn === 'function' ? fn : null; }

// ── THE SAME GROUND, AT A RANGE THE WINDOW CANNOT REACH ──────────────────────
//
// The overlay above puts the highway in the map window, which is 36 tiles. From a cockpit the
// ground runs to the horizon — hundreds of tiles — and the corridor is the one man-made thing out
// there: a four-lane road with boards counting down the miles, crossing open waste, and by far the
// most useful thing a pilot could navigate by. Past the window it simply stopped, in mid-desert.
//
// ⚠ IT ARRIVES AS A POLYLINE, NOT AS CELLS, AND THAT IS THE WHOLE DESIGN. Reaching 200 tiles by
// widening the window means 160,000 cells a push against 5,300 — a 30x per-tick payload on a free
// tier whose egress budget is measured daily (docs/ops-usage-watch.md) — to carry a road that is,
// at that range, a LINE. A route already IS a polyline (`route.legs`), so this hands over the few
// dozen points that survive simplification and the client rasterises them onto the floor.
//
// ⚠ AND IT IS A RENDER PROVIDER, exactly as the overlay is, for exactly the reason written above
// it: nothing here may reach `surfaceAt`. A pilot cannot land on it, walk on it, or resolve a zone
// id from it. It is something you can SEE.
let _farRoads = null;
export function registerFarRoads(fn) { _farRoads = typeof fn === 'function' ? fn : null; }
// Polylines within `radius` tiles of (x, y), in ABSOLUTE world tiles — or null when no system has
// registered any, which is the shape the client already treats as "draw nothing".
export function farRoadsNear(x, y, radius) { return _farRoads ? _farRoads(x, y, radius) : null; }
// The provider a live surface read should go through: the overlay when one is registered, the
// placed world otherwise. A caller that wants ONLY placed ground keeps calling `surfaceAt`.
export function renderCells() { return _cellOverlay || surfaceAt; }

// ── Coarse whole-world terrain (the DEADHEAD map) ─────────────────────────────
// The world grid downsampled to a fixed cell budget: one character per output cell, packed into
// row strings. A char, not an object — the whole point is that this ships on a 2s poll, and at
// ~80×N cells an object-per-cell payload would be tens of KB of JSON for a picture.
//
// Each output cell takes the DOMINANT feature of the tiles under it, by priority rather than by
// count: a runway or a river one tile wide is the thing you navigate by, and a majority vote would
// erase exactly those. Priority runs man-made → water → ground, so a road never disappears under
// the grass it crosses.
const WORLD_MAP_CELLS = 84;   // longest axis; the client scales to fit
const _TERRAIN_CH = { water: 'w', urban: 'u', industrial: 'i', residential: 'r', wasteland: 'x',
  forest: 'f', grass: 'g', sand: 's', rock: 'k', snow: 'n', airport: 'a' };
let _worldMap = null, _worldMapFor = null;
export function worldTerrainMap() {
  if (!_coordIndex) buildCoordIndex();
  if (_worldMap && _worldMapFor === _coordIndex) return _worldMap;
  const b = bounds();
  const w = b.maxx - b.minx + 1, h = b.maxy - b.miny + 1;
  const cell = Math.max(1, Math.ceil(Math.max(w, h) / WORLD_MAP_CELLS));
  const cw = Math.ceil(w / cell), ch = Math.ceil(h / cell);
  // rank: higher wins the cell. '.' (nothing mapped) is the floor.
  const rank = (c) => c === '.' ? 0 : c === 'A' ? 9 : c === 'R' ? 8 : c === 'B' ? 7 : c === 'w' ? 6 : 4;
  const grid = Array.from({ length: ch }, () => new Array(cw).fill('.'));
  for (const [key, z] of _coordIndex) {
    if (uncharted(z)) continue;   // a hidden place isn't on anybody's map (server/engine/veil.js)
    const ci = key.indexOf(','), gx = +key.slice(0, ci), gy = +key.slice(ci + 1);
    const cx = Math.min(cw - 1, Math.floor((gx - b.minx) / cell));
    const cy = Math.min(ch - 1, Math.floor((gy - b.miny) / cell));
    const f = z.flags || {};
    let chr;
    if (f.airfield_id) chr = 'A';                                   // fields are the whole point of this map
    else if (isRoadCell(z)) chr = 'R';                              // arteries: one tile wide and never to be averaged away
    else if (f.building_type || f.is_building) chr = 'B';
    else chr = _TERRAIN_CH[biomeOf(z)] || 'g';
    if (rank(chr) > rank(grid[cy][cx])) grid[cy][cx] = chr;
  }
  _worldMap = { x0: b.minx, y0: b.miny, cell, w: cw, h: ch, rows: grid.map(r => r.join('')) };
  _worldMapFor = _coordIndex;
  return _worldMap;
}

// ── Region rectangles (the DEADHEAD region overlay) ───────────────────────────
// A region has NO stored bounds — the `regions` row is just id/name/terrain, and membership lives
// the other way round, on each tile's `flags.region_id`. So the rectangle has to be derived by
// sweeping the tiles once. That sweep is O(mapped zones), which is far too much to redo on a 2s
// poll, so it's memoised against the coord index OBJECT ITSELF — when `_coordIndex` becomes a new
// Map the identity check below misses and this recomputes, with no second cache to bust.
//
// ⚠ THAT ONLY WORKS IF SOMETHING ACTUALLY REPLACES `_coordIndex`, AND UNTIL 2026-08-20 NOTHING DID.
// This comment used to assert that "/world/reload rebuilds `_coordIndex` into a new Map", and it
// was simply not true: `buildCoordIndex` ran once, lazily, on the first `surfaceAt` after boot, and
// every guard around it is `if (!_coordIndex)` — which never fires again because it is never nulled.
// So the index, this region cache and the world-map memo below it all described the world as it was
// at boot, for the life of the process, and a dev-panel tile move was invisible to the flight sim,
// the road network and the map rim. See invalidateCoordIndex, which is now wired to the reload.
let _regionCache = null, _regionCacheFor = null;
export function listRegions() {
  if (!_coordIndex) buildCoordIndex();
  if (_regionCache && _regionCacheFor === _coordIndex) return _regionCache;
  const acc = new Map();
  for (const [key, cell] of _coordIndex) {
    const rid = cell.flags?.region_id; if (!rid) continue;
    const c = key.indexOf(','), gx = +key.slice(0, c), gy = +key.slice(c + 1);
    const r = acc.get(rid);
    if (!r) acc.set(rid, { id: rid, minX: gx, maxX: gx, minY: gy, maxY: gy, tiles: 1 });
    else { r.minX = Math.min(r.minX, gx); r.maxX = Math.max(r.maxX, gx); r.minY = Math.min(r.minY, gy); r.maxY = Math.max(r.maxY, gy); r.tiles++; }
  }
  const out = [];
  for (const r of acc.values()) {
    const row = getRegion(r.id);
    out.push({ ...r, name: row?.name || r.id, terrain: row?.base_terrain || null,
      cx: (r.minX + r.maxX) / 2, cy: (r.minY + r.maxY) / 2 });
  }
  out.sort((a, b) => b.tiles - a.tiles);   // biggest first, so a small region drawn later sits ON TOP of the one containing it
  _regionCache = out; _regionCacheFor = _coordIndex;
  return out;
}
// The regions a map, a nav list or a waypoint may show: a hidden one is in listRegions, which is about the ground, and
// never in this (server/engine/veil.js).
export const chartedRegions = () => listRegions().filter((r) => !unchartedRegion(r.id));

// Nearest airfield tile to a grid point (Chebyshev distance) — used to tow a craft
// home after an off-strip landing. Returns { id, name, dist } or null if the world
// somehow has no airfields.
export function nearestAirfield(x, y, opts = {}) {
  if (!_coordIndex) buildCoordIndex();
  let best = null;
  for (const cell of _coordIndex.values()) {
    if (!cell.flags?.airfield_id || uncharted(cell)) continue;
    if (opts.needsRunway && vtolOnlyField(cell)) continue;   // a helipad is no diversion for something that needs tarmac to roll on
    const z = getZone(cell.id);
    if (z?.grid_x == null) continue;
    const dist = Math.max(Math.abs(z.grid_x - x), Math.abs(z.grid_y - y));
    if (!best || dist < best.dist) best = { id: cell.id, name: fieldName(cell), dist };
  }
  return best;
}

// Every landable airfield on the world grid — { id, name, gx, gy } — for the NAV console's
// destination list (the walkable-base crew flies charted airfield-to-airfield legs).
// `opts.needsRunway` drops the VTOL-only pads. A helipad has no runway, so it is not a legal
// destination for a fixed-wing and must never appear in a list the crew can be dispatched to.
export function listAirfields(opts = {}) {
  if (!_coordIndex) buildCoordIndex();
  const out = [];
  for (const cell of _coordIndex.values()) {
    if (!cell.flags?.airfield_id || uncharted(cell)) continue;
    if (opts.needsRunway && vtolOnlyField(cell)) continue;
    const z = getZone(cell.id);
    if (z?.grid_x == null) continue;
    out.push({ id: cell.id, name: fieldName(cell), gx: z.grid_x, gy: z.grid_y });
  }
  return out;
}

// The cockpit GPS's directory: every region, each with the airfields on its tiles, so the pilot
// can pick a destination anywhere on the charts rather than only in tag range. A field belongs to
// the region its tile is filed under (`flags.region_id`); one filed under none goes in a last
// group with no centre. One entry per airfield id, however many tiles the field covers.
// Memoised against the coord index the same way listRegions is, so a call after the first is
// free until the world reloads. ⚠ Shared, like listRegions: never mutate what it returns.
let _gpsDir = null, _gpsDirFor = null;
export function gpsDirectory() {
  const regions = chartedRegions();   // builds the index if it isn't yet
  if (_gpsDir && _gpsDirFor === _coordIndex) return _gpsDir;
  const groups = new Map(regions.map(r => [r.id, { id: r.id, name: r.name, gx: Math.round(r.cx), gy: Math.round(r.cy), fields: [] }]));
  const loose = { id: null, name: 'Unfiled', gx: null, gy: null, fields: [] };
  const seen = new Set();
  for (const cell of _coordIndex.values()) {
    const aid = cell.flags?.airfield_id;
    if (!aid || seen.has(aid) || uncharted(cell)) continue;
    const z = getZone(cell.id);
    if (z?.grid_x == null) continue;
    seen.add(aid);
    const f = { id: aid, name: fieldName(cell) || aid, gx: z.grid_x, gy: z.grid_y };
    if (vtolOnlyField(cell)) f.pad = true;
    (groups.get(cell.flags?.region_id) || loose).fields.push(f);
  }
  const out = [...groups.values()];
  if (loose.fields.length) out.push(loose);
  for (const g of out) g.fields.sort((a, b) => a.name.localeCompare(b.name));
  _gpsDir = out; _gpsDirFor = _coordIndex;
  return out;
}

// The Echelon's helipad field if she's within `range` tiles of (x,y). She's a small,
// moving target, so a VTOL setting down *alongside* her — not just dead-centre on her one
// tile — still lands on the pad. Keyed off flags.yacht so only the Echelon gets this
// proximity forgiveness; ordinary helipads keep their exact-tile touch-and-go. Reads the
// coord index (moveShipTile keeps her in it), so it tracks her around the Basin.
export const YACHT_LAND_RANGE = 1;
export function yachtFieldNear(x, y, range = YACHT_LAND_RANGE) {
  if (!_coordIndex) buildCoordIndex();
  for (const cell of _coordIndex.values()) {
    if (!cell.flags?.yacht || !cell.flags?.airfield_id) continue;
    const z = getZone(cell.id);
    if (z?.grid_x == null) continue;
    if (Math.max(Math.abs(z.grid_x - x), Math.abs(z.grid_y - y)) <= range) return z;
  }
  return null;
}

// The terrain "look" of a parked field, so the client can paint the right airport
// backdrop out the canopy (city skyline, dock cranes, wasteland rock, …). Derived
// from the zone — an explicit `theme` on the field wins, otherwise inferred from
// the zone id so every field themes itself without extra authoring.
export function groundTheme(zone) {
  const theme = airfieldOf(zone)?.theme;
  if (theme) return theme;
  const id = (zone?.id || '').toLowerCase();
  if (/slag|ashway|foundry|smelt/.test(id)) return 'slag';
  if (/waste|redline|red_|ashreach|cinder|scald|slop|ruin/.test(id)) return 'wastes';
  if (/dock|bay|slip|boat|wharf|pier|harbor|quay/.test(id)) return 'docks';
  if (/yard|freight|marshal|rail|depot|cargo/.test(id)) return 'yards';
  if (/civ|city|mq_|downtown|threshold|outskirt|residential|gov|commons|market|plaza|precinct|steps|vellum/.test(id)) return 'city';
  return 'default';
}

// What to CALL a field. Re-exported from world.js so flight code has one import for
// the whole airfield seam, and paired with fieldName because `airfield_name || name`
// was written out at fourteen sites — which is how a display string ended up doing
// predicate duty in mapPoi ("has a name" standing in for "is an airfield").
//
// The tile's own name is the fallback, not the row's: a runway tile is called
// "Runway" and the field it belongs to is "Coldwater Regional", so a tile with no
// airfield row still reads sensibly instead of rendering null.
export { airfieldOf };
export function fieldName(zone) { return airfieldOf(zone)?.name || zone?.name || null; }

// The exterior airfield ("ramp") zone for the player's location — whether they're
// standing on the ramp tile itself (flags.airfield_id) or inside its walk-in
// hangar interior (flags.hangar_ramp → the ramp). Every flight service resolves
// through this, so all of them work from inside the hangar too but always park /
// transact against the exterior ramp (where the aircraft physically sit and fly).
export function fieldFor(player) {
  const z = getZone(player.current_zone);
  if (!z) return null;
  const f = z.flags?.airfield_id ? z                                       // on the ramp
    : z.flags?.hangar_ramp ? getZone(z.flags.hangar_ramp)                  // inside the hangar → its ramp
    : null;
  if (!f) return null;
  return fieldOpenTo(f, player) ? f : null;
}

// ── THE FIELD'S HANGAR BUILDING ──────────────────────────────────────────────
// The map_world tile whose GLASS hangar opens onto this field: a facade with
// `flags.aircraft_hangar` whose `world_exit_zone` is the field's ramp tile. It is drawn as a
// `bay` with `bk: 'air'` (deriveSurfaceCell below; windshield.js bayDims), and `hangaract service|launch`
// stands an aircraft on it. One scan per field, cached; a zone reload clears it (index.js).
// A field can have two: the regular hangar (`aircraft_hangar: true`) and a heavy bay
// (`aircraft_hangar` plus `heavy_hangar`, `bk: 'heavy'`), the one shed the Leviathan fits. `heavy` asks for
// the heavy bay and falls back to the regular one; everything else gets the regular one first.
const _hangarTiles = new Map();
export function hangarTileFor(field, heavy = false) {
  if (!field) return null;
  let hit = _hangarTiles.get(field.id);
  if (!hit) {
    // `hangar_field` names the field outright, for a shed whose door opens onto another apron tile
    // (the heavy bay does); otherwise the field is the tile the facade lets out onto.
    const all = getAllZones().filter(z => z.flags?.aircraft_hangar && (z.flags.hangar_field || z.flags.world_exit_zone) === field.id && z.grid_x != null);
    hit = { reg: all.find(z => !z.flags.heavy_hangar) || null, heavy: all.find(z => z.flags.heavy_hangar) || null };
    _hangarTiles.set(field.id, hit);
  }
  return heavy ? (hit.heavy || hit.reg) : (hit.reg || hit.heavy);
}
// ── THE FIELD'S HELIPAD ──────────────────────────────────────────────────────
// A rotorcraft can't taxi out of a shed: she sits on skids. So where a field has a paved tile with
// `flags.helipad` (a `runway: 'pad'` tile joined to its paving, so airfieldForRunway gives it to the
// field and a shutdown there still parks her at the field), `hangaract service|launch` stands a VTOL
// airframe on it instead of on the hangar floor. Cached per field; a zone reload clears it.
const _helipadTiles = new Map();
export function helipadTileFor(field) {
  if (!field) return null;
  if (!_helipadTiles.has(field.id)) {
    const hit = getAllZones().find(z => z.flags?.helipad && z.grid_x != null && airfieldForRunway(z)?.id === field.id);
    _helipadTiles.set(field.id, hit || null);
  }
  return _helipadTiles.get(field.id);
}
// Where `hangaract service|launch` stands an airframe at this field: a VTOL on the helipad if there
// is one, a heavy in the heavy bay, everything else on the regular hangar floor. Null means where
// she's parked.
export function standTileFor(field, { vtol = false, heavy = false } = {}) {
  return (vtol && helipadTileFor(field)) || hangarTileFor(field, heavy);
}
// ── A ROOF PAD YOU WALK OFF ──────────────────────────────────────────────────
// WHERE ON ITS TILE A FIELD'S PAD IS. `flags.pad_at` is { e, n }, metres east and north of the tile's middle, for a roof
// whose middle is something else (the Solenne's lift house). Everything that puts a craft on the pad or looks for one
// there asks this: parking, boarding, and the canopy, which reads the cell's `pa` (deriveSurfaceCell). A field without
// the flag has its pad in the middle, as every pad had.
export function padOffset(zone) {
  const p = zone?.flags?.pad_at;
  if (!p || !(Math.abs(p.e) < TILE_M / 2) || !(Math.abs(p.n) < TILE_M / 2)) return null;
  return [+(p.e / TILE_M).toFixed(4), +(-p.n / TILE_M).toFixed(4)];
}
export function padSpot(zone) {
  if (!zone || zone.grid_x == null) return null;
  const o = padOffset(zone) || [0, 0];
  return { x: zone.grid_x + o[0], y: zone.grid_y + o[1] };
}
// AN OPEN PAD: a field's room under the open sky with a place on its deck for whatever put down (`flags.room.stand`),
// the Solenne's roof, the dealers' sky pads and the Echelon's deck. You land on it and you're on foot beside her (index.js ontoOpenPad): no
// hangar screen, since there's no hangar to taxi into.
export const isOpenPad = (zone) => !!(zone?.flags?.hangar_ramp && zone.flags.room?.open && zone.flags.room.stand?.kind === 'aircraft');
// Every open pad: its room, its field, where the middle of it is on the map and how wide its lift opens (pad-lift.js).
// Worked out once, since the rows don't change while we run. ⚠ NOT A SHIP'S: the Echelon's deck is an open pad, but she
// sails, and it has no lift for anybody to watch (`stand.from: 'deck'`), so the street and the roof lifts never ask about it.
let _openPads = null;
export function openPads() {
  return _openPads ||= getAllZones(isOpenPad).map((room) => ({ room, field: getZone(room.flags.hangar_ramp), r: padRadius(room.flags.room.stand) }))
    .filter((p) => p.field?.grid_x != null && !p.field.flags.yacht).map((p) => ({ ...p, at: padSpot(p.field) }));
}
export function clearHangarTiles() { _hangarTiles.clear(); _helipadTiles.clear(); _openPads = null; }
// Which way an aircraft on the hangar floor faces: out through the door, which is the facade's
// entrance side. Headings are compass degrees stored as strings (toDeg).
const ENT_DEG = { north: 0, east: 90, south: 180, west: 270 };
export function hangarHeading(tile) { return String(ENT_DEG[tile?.flags?.entrance] ?? 0); }
// And on a roof pad, the way its room's front wall faces, since her place on it points at that (`stand.face`), degrees
export const padHeading = (field, room = null) => { const f = Number(room?.flags?.room?.face); return Number.isFinite(f) ? f : +hangarHeading(field); };

// Does this field serve this player at all? A PRIVATE field — a building's own pad
// (`residents_only: "<building>"`) — serves only that building's residents.
//
// ⚠ IT IS ALSO THE RULE THE ROOM DESCRIPTION ANSWERS TO, and that is why it is a function rather
// than four lines inside fieldFor. `zone.describeRoom` advertised the bay, the pumps and the
// desks off the raw `airfield_id` flag while this decided whether any of them would open, so the
// Solenne Sky Pad printed "Services: hangar · refuel" and then answered `hangar` with "Hangars are
// at the airfields." — two gates on one surface, disagreeing.
//
// Admin and dev pass, exactly as they do at the residency move gate that let them onto the pad in
// the first place (plugins/residency). Without that a builder standing on the deck was told there
// was no field under their feet.
export function fieldOpenTo(fieldZone, player) {
  const priv = airfieldOf(fieldZone)?.residents_only;
  if (!priv) return true;
  if (['admin', 'dev'].includes(player?.role)) return true;
  return isResidentOf(player, priv);
}

// The real runway a field's aircraft take off along, derived from the map's yellow
// runway-centreline tiles (flags.runway = 'ns'|'ew') rather than the aircraft's own
// stored heading — so the runway the cockpit draws sits exactly on the tiles you see
// on the map. Returns { ox, oy, hdg, len } (origin = the threshold nearest the ramp,
// heading points down the strip toward the far end, len = tile count) or null if the
// field has no runway near it (e.g. a VTOL helipad).
export function runwayFor(fieldZone) {
  if (!fieldZone || fieldZone.grid_x == null) return null;
  const rx = fieldZone.grid_x, ry = fieldZone.grid_y, map = fieldZone.map_id;
  const cl = getAllZones(z => z.map_id === map && z.grid_x != null &&
    (z.flags?.runway === 'ns' || z.flags?.runway === 'ew'));
  if (!cl.length) return null;
  let near = null, nd = Infinity;
  for (const z of cl) { const d = Math.max(Math.abs(z.grid_x - rx), Math.abs(z.grid_y - ry)); if (d < nd) { nd = d; near = z; } }
  if (nd > 3) return null; // no runway adjacent to this field
  const ns = near.flags.runway === 'ns';
  // The contiguous centreline through `near` (tiles sharing its axis line).
  const along = cl.filter(z => ns ? z.grid_x === near.grid_x : z.grid_y === near.grid_y)
    .map(z => ns ? z.grid_y : z.grid_x).sort((a, b) => a - b);
  const lo = along[0], hi = along[along.length - 1], len = hi - lo + 1;
  const fieldC = ns ? ry : rx;
  const nearEnd = Math.abs(fieldC - lo) <= Math.abs(fieldC - hi) ? lo : hi;
  const farEnd = nearEnd === lo ? hi : lo;
  if (ns) return { ox: near.grid_x, oy: nearEnd, hdg: farEnd < nearEnd ? 0 : 180, len };
  return { ox: nearEnd, oy: near.grid_y, hdg: farEnd > nearEnd ? 90 : 270, len };
}

// The airfield a runway tile serves: given a tile that carries flags.runway but not
// flags.airfield_id, the field whose paving it's part of. A field claims every runway tile
// within three of its own tile (runwayFor's field↔runway contract, inverted) and then every
// `flags.runway` tile joined to those edge to edge, so a strip, its taxiways and its aprons
// belong to the field as one piece. Coldwater Regional's field tile is on the strip at
// 926,903 and it owns the north end at 926,898 and the east taxiway; Buzzard Field's is
// beside its strip and it owns the strip. Where two fields claim one piece of paving, each
// tile goes to the nearer field, which is the old three-tile answer wherever that had one.
//
// ⚠ IT TAKES A ZONE OR A SURFACE CELL. The `land` handler passes what `surfaceAt` returns,
// which has no grid_x and no map_id, and the first version bailed on `grid_x == null`, so it
// never resolved a landing. Coldwater was rescued by `rolloutField` when the roll crossed
// 925,903. At Buzzard Field nothing rescued it: a STOL craft parked on the strip tile, off the
// field, and a `strip` craft was towed and billed. The lookup is by tile id.
//
// Built from the coord index on first use and rebuilt with it after a zone reload. `land` is
// the only caller, so the map_world surface is the only grid it covers.
let _runwayFields = null, _runwayFieldsFor = null;
function runwayFieldMap() {
  if (!_coordIndex) buildCoordIndex();
  if (_runwayFields && _runwayFieldsFor === _coordIndex) return _runwayFields;
  const runways = new Map(), fields = [];
  for (const [key, cell] of _coordIndex) {
    const [x, y] = key.split(',').map(Number);
    if (cell.flags.runway) runways.set(key, { id: cell.id, x, y, piece: -1 });
    if (cell.flags.airfield_id) fields.push({ id: cell.id, x, y, onRunway: !!cell.flags.runway });
  }
  // Number the pieces of paving: a flood fill over orthogonal neighbours.
  let pieces = 0;
  for (const start of runways.values()) {
    if (start.piece >= 0) continue;
    start.piece = pieces;
    const stack = [start];
    while (stack.length) {
      const t = stack.pop();
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const n = runways.get(`${t.x + dx},${t.y + dy}`);
        if (n && n.piece < 0) { n.piece = pieces; stack.push(n); }
      }
    }
    pieces++;
  }
  // Which fields claim each piece: any runway tile within three of the field tile.
  const claims = new Map();
  for (const f of fields) {
    for (let dx = -3; dx <= 3; dx++) for (let dy = -3; dy <= 3; dy++) {
      const t = runways.get(`${f.x + dx},${f.y + dy}`);
      if (!t) continue;
      if (!claims.has(t.piece)) claims.set(t.piece, new Set());
      claims.get(t.piece).add(f);
    }
  }
  const out = new Map();
  for (const t of runways.values()) {
    // Nearest field tile wins. Ties are common (a field has several tiles, and a neighbour's
    // field can sit as close), and the coord index is in DB row order, which differs between
    // databases, so break them in a fixed order: the nearer by steps, then the field tile on the
    // runway itself, then the id.
    let best = null, key = null;
    for (const f of claims.get(t.piece) || []) {
      const dx = Math.abs(f.x - t.x), dy = Math.abs(f.y - t.y);
      const k = [Math.max(dx, dy), dx + dy, f.onRunway ? 0 : 1, f.id];
      const c = !key ? -1 : (k[0] - key[0]) || (k[1] - key[1]) || (k[2] - key[2]) || (k[3] < key[3] ? -1 : 1);
      if (c < 0) { key = k; best = f; }
    }
    if (best) out.set(t.id, best.id);
  }
  _runwayFields = out; _runwayFieldsFor = _coordIndex;
  return out;
}
export function airfieldForRunway(tile) {
  if (!tile?.flags?.runway) return null;
  const id = runwayFieldMap().get(tile.id);
  return id ? getZone(id) : null;
}

// The hangar a landing rolls up to. A field's walk-in hangar sits on ONE ramp tile, but a
// strip is many tiles long — set down on a runway end (or a second ramp tile) and the craft
// used to file itself on a tile the hangar office can't see, so `embark` from inside found
// nothing ("boarded from inside the hangar office" became a dead end). Resolve any airfield
// tile to the CLOSEST tile that actually carries a hangar interior, so every landing parks
// her at a hangar. Returns null when no hangar is in reach (a bare strip parks where it is).
export const HANGAR_REACH = 4;
export function hangarRampFor(zone) {
  if (!zone || zone.grid_x == null || !zone.flags?.airfield_id) return null;
  if (zone.flags.hangar_interior_zone) return zone;
  let best = null, nd = Infinity;
  for (const z of getAllZones((q) => q.map_id === zone.map_id && q.grid_x != null && !!q.flags?.airfield_id && !!q.flags?.hangar_interior_zone)) {
    const d = Math.max(Math.abs(z.grid_x - zone.grid_x), Math.abs(z.grid_y - zone.grid_y));
    if (d <= HANGAR_REACH && d < nd) { nd = d; best = z; }
  }
  return best;
}

// True when the player is standing INSIDE a walk-in hangar interior (at the desk),
// as opposed to out on the exterior ramp. Aircraft *requests* (buy/rent/charter) are
// gated to inside the hangar — you deal with the desk indoors, then the machine is
// out on the ramp to fly. Maintenance verbs stay usable from either.
export function inHangarInterior(player) {
  return !!getZone(player.current_zone)?.flags?.hangar_interior;
}

// A VTOL-only field (a helipad): no runway, so only rotorcraft/VTOL can work out of it.
// Gates acquisition (buy/rent) AND charter to `takeoff_mode === 'vtol'` craft. The
// canonical column is `vtol_only`; `charter_vtol_only` is the older Echelon-pad rule
// (only her CHARTER is VTOL-restricted), kept working here so both read as the same
// thing at this seam.
// Can this airframe work out of a pad with no runway? Rotorcraft and anything else marked
// takeoff_mode 'vtol'. Everything else needs tarmac.
export function craftIsVtol(live) { return (live?.type?.takeoff_mode || '') === 'vtol'; }

export function vtolOnlyField(field) {
  const a = airfieldOf(field);
  return !!(a?.vtol_only || a?.charter_vtol_only);
}

// The airframes a field may sell or rent. SSOT for both the text desk
// (acquisition.js `buy`/`rent`) and the hangar-bay lot (hangars.js) — they used to
// run separate copies of this query and drifted, so a helipad's lot offered
// fixed-wings whose Buy/Rent buttons the text path then refused.
// A FIELD ONLY SELLS WHAT IT CAN FUEL. The roster used to be the whole catalogue
// everywhere, so the moment any lawless dust strip turned its dealer on it was
// offering a ₵120,000 jet gunship next to the ₵1,200 ultralight — the same list
// the international-standard field sells, which makes the fields interchangeable
// and the geography meaningless.
//
// Deriving it from `fuels` rather than adding a per-field roster is what keeps
// this honest: a dealer that sells you an airframe it cannot then put fuel in is
// a bug in any case, so the constraint was already implied and simply wasn't
// enforced. Coldwater Regional stocks all three fuels and is therefore unchanged;
// Buzzard Field stocks avgas and biofuel, so it sells props and helicopters and
// no jets — fly something thirsty out to The Reach and getting home is your
// problem. A field with no `fuels` list at all keeps the old behaviour rather
// than silently emptying its own showroom.
//
// A DEALERSHIP SELLS ONE SEGMENT. A field tile with `flags.dealer_stock` (the hover car
// dealership's is 'hover_car') offers only the types whose `data.segment` is that word, on top of
// the fuel rule. Both ends are content: a new car joins every dealership when its row is marked,
// and a dealership in another town is a tile with the flag. A field without it sells what it did.
//
// AND ONE MAKER'S, where the tile says so: `flags.dealer_maker` ('Brakk Motor Works' at Higher Purchase)
// keeps only the types whose `data.maker` is that name. A type with no maker is nobody's, so it's left out.
export async function acquirableTypes(field) {
  const fuels = airfieldOf(field)?.fuels;
  const segment = dealerStockOf(field);
  const { rows } = await query(
    `SELECT id, name, class, seats, cargo_capacity, fuel_type, price_buy, price_rent_hourly, takeoff_mode, hardpoints,
            cruise_speed, handling, hull_hp, fuel_capacity, fuel_burn_base, data
       FROM aircraft_types WHERE class <> 'wreck'${vtolOnlyField(field) ? " AND takeoff_mode = 'vtol'" : ''} ORDER BY price_buy, name`);
  const maker = dealerMakerOf(field);
  const stock = rows.filter(r => (!segment || segment.includes(segmentOf(r))) && (!maker || makerKey(r.data?.maker) === maker));
  if (!Array.isArray(fuels) || !fuels.length) return stock;
  return stock.filter(r => fuels.includes(r.fuel_type));
}
// The segment an airframe is sold in: its row's own `data.segment`, or `hover_car` for a class on the
// hover cars' one list (client/shared/hover-cars.js), so a new car is stocked the day its row lands.
export function segmentOf(type) {
  return type?.data?.segment || (isHoverCar(type?.class) ? 'hover_car' : null);
}
// The segments a field's dealer sells, or null for a field that sells whatever it can fuel. The flag is
// one word or several split by commas: Higher Purchase's is 'hover_car, hover_bike'.
export function dealerStockOf(field) {
  const s = field?.flags?.dealer_stock;
  const list = typeof s === 'string' ? s.split(',').map((w) => w.trim()).filter(Boolean) : [];
  return list.length ? list : null;
}
// The one maker a field's dealer sells, as `makerKey` has it, or null for a dealer that sells everybody's.
const makerKey = (s) => (typeof s === 'string' ? s.trim().toLowerCase() : '');
export const dealerMakerOf = (field) => makerKey(field?.flags?.dealer_maker) || null;

// ── Live aircraft registry (in-memory; the aircraft owns its occupant set) ────
export const liveAircraft = new Map();   // id -> { row, type, occupants:Set<pid>, pending, starving, hazard, persistCtr }

export async function loadAircraft(id) {
  if (liveAircraft.has(id)) return liveAircraft.get(id);
  const { rows } = await query('SELECT * FROM aircraft WHERE id=$1', [id]);
  if (!rows.length) return null;
  const { rows: tRows } = await query('SELECT * FROM aircraft_types WHERE id=$1', [rows[0].type_id]);
  if (!tRows.length) return null;
  const live = { row: rows[0], type: tRows[0], occupants: new Set(), pilotId: null, pending: null, starving: false, hazard: null, persistCtr: 0 };
  liveAircraft.set(id, live);
  return live;
}

// `pilotId` is the durable source of truth (survives a pilot's hard refresh, which
// tears down and rebuilds their in-memory player object — see the flight `player.login`
// reconnect-resume hook in index.js). Fall back to scanning occupants' `.seat` for any
// craft that predates the field (shouldn't happen once everything sets it on boarding).
export function pilotOf(live) {
  if (live.pilotId) {
    const p = getLivePlayer(live.pilotId);
    if (p) return p;
  }
  for (const pid of live.occupants) {
    const p = getLivePlayer(pid);
    if (p && p.seat === 'pilot') return p;
  }
  return null;
}

// ── Tuning model (continuous knobs) ───────────────────────────────────────────
// Four knobs, each a signed float. How far a knob turns (its "reasonable range") is
// gated by Fabrication skill + installed kits and capped at TUNE_DIAL_MAX — you
// can't push a curve past what your hands and your gear allow. Every knob trades
// one thing for another; the bench graphs read straight off computeStats below, so
// the picture the player sees is exactly how she'll fly.
export const TUNE_DIAL_MAX = 2.0;      // absolute knob travel (±), even fully kitted
const TUNE_SAFE_BASE = 0.8;            // reachable ± at zero Fabrication, no kits
export const TUNE_KEYS = ['mixture', 'pitch', 'boost', 'cg'];

// Bolt-on kits — bought and installed at a hangar, stored on the craft as
// custom_data.kits. A kit either widens the tuning range (rangeBonus) or bends the
// physics (read in computeStats). Deliberately a small authored catalogue (like the
// contracts' JOB_TYPES), not DB content: a kit is a mechanic, not world content.
export const KITS = {
  kit_precision: { name: 'Precision Tuning Kit', price: 850, rangeBonus: 0.6,
    blurb: 'Machined linkages and a wideband sensor: every knob turns further before she bites.' },
  kit_intercooler: { name: 'Intercooler & Oil Cooler', price: 1200, coolMult: 0.6,
    blurb: 'Sheds heat, so lean mixtures and boost cost far less temperature and reliability.' },
  kit_smuggler_hold: { name: "Smuggler's False-Bottom Hold", price: 2200, smugglerHold: true,
    blurb: 'A machined false floor and a lead-lined liner: customs scanners skate right over what rides underneath. Most of the time.' },
};
export function installedKits(cd) { return Array.isArray(cd?.kits) ? cd.kits.filter(k => KITS[k]) : []; }

// ── Parts & slots — the discrete half of customisation ────────────────────────
// A kit is a bolt-on you buy at the bench; a PART is a component that lives in a
// SLOT, and the slot is the point: an airframe has exactly one powerplant, one
// avionics tray, one tank, one structural set and (maybe) one pylon set, so fitting
// a better one means PULLING the old one. Parts set the outer envelope — power,
// tank size, instrument grade, structure, weapon mounts — and the tuning knobs dial
// WITHIN it. That split is the whole reason both layers exist: a knob can't buy you
// a bigger tank and a tank can't fly the aeroplane for you.
//
// Unlike a kit, a part is also an ORDINARY INVENTORY ITEM while it is out of the
// aircraft (`item`, one row per part in content/items/). That is deliberate and it
// is what buys three things for free: a part can be traded, a part can be looted off
// a stripped wreck, and a part you pulled is a thing in your hands rather than a
// number in a menu. Nothing here re-implements inventory — install takes the row,
// pull puts one back.
export const PART_SLOTS = [
  { id: 'engine',   label: 'POWERPLANT' },
  { id: 'avionics', label: 'AVIONICS' },
  { id: 'fuel',     label: 'TANKAGE' },
  { id: 'frame',    label: 'STRUCTURE' },
  { id: 'pylon',    label: 'HARDPOINTS' },
];

// Envelope fields, all optional and all NEUTRAL when absent (×1 / +0), so a new part
// only has to state what it changes. `kg` is the part's own installed mass — it eats
// payload, which is why an armour plate and a ferry tank both cost you cargo.
export const PARTS = {
  // POWERPLANT — power ceiling, paid for in heat and thirst.
  part_engine_reman: { slot: 'engine', tier: 1, price: 1400, item: 'part_engine_reman',
    name: 'Remanufactured Powerplant', kg: 8,
    cruiseMult: 1.06, burnMult: 1.04, heatMult: 1.0, boostRange: 0.25,
    blurb: 'Somebody else\'s worn-out engine, bored out and put back together properly. A little more urge than the one that came bolted on.' },
  part_engine_hotsection: { slot: 'engine', tier: 2, price: 4200, item: 'part_engine_hotsection',
    name: 'Hot-Section Turbine', kg: 12,
    cruiseMult: 1.15, burnMult: 1.14, heatMult: 1.22, boostRange: 0.5,
    blurb: "Race-shop internals and a turbine section that runs at temperatures the manual calls a fire. It's very fast and it's always angry." },

  // AVIONICS — instrument grade. Buys you precision (dial travel) and a machine
  // that is harder to lose the picture in.
  part_avionics_glass: { slot: 'avionics', tier: 1, price: 1100, item: 'part_avionics_glass',
    name: 'Glass Panel Retrofit', kg: 4, rangeBonus: 0.25, avionics: 1,
    blurb: 'One flat panel where six shaking dials used to be. You can actually see what she is doing.' },
  part_avionics_inertial: { slot: 'avionics', tier: 2, price: 3600, item: 'part_avionics_inertial',
    name: 'Inertial Reference Suite', kg: 6, rangeBonus: 0.5, avionics: 2,
    blurb: "A sealed platform that knows where it's without asking anyone. Hardened, shielded, and utterly unbothered by weather." },

  // TANKAGE — range, paid for in payload.
  part_tank_aux: { slot: 'fuel', tier: 1, price: 900, item: 'part_tank_aux',
    name: 'Auxiliary Bladder Tank', kg: 6, fuelCapMult: 1.3,
    blurb: 'A rubber bladder strapped into the space behind the seats. Inelegant, sloshes on the turns, gets you home.' },
  part_tank_ferry: { slot: 'fuel', tier: 2, price: 2600, item: 'part_tank_ferry',
    name: 'Ferry Tank & Crossfeed', kg: 11, fuelCapMult: 1.7,
    blurb: 'A proper long-range installation with its own crossfeed plumbing. Built for pilots whose destination is off the map.' },

  // STRUCTURE — one of two answers. Spar set buys payload; plate buys survival.
  part_frame_spar: { slot: 'frame', tier: 1, price: 1600, item: 'part_frame_spar',
    name: 'Reinforced Spar Set', kg: 9, towMult: 1.25, cgRange: 0.3,
    blurb: "Doubled spar caps and new wing-root fittings. She will carry more, and she won't complain about where you put it." },
  part_frame_plate: { slot: 'frame', tier: 2, price: 3400, item: 'part_frame_plate',
    name: 'Bolt-On Armour Plate', kg: 16, soak: 0.35, cruiseMult: 0.94, handling: 1.2,
    blurb: "Composite plate over the tub, the tanks and the pilot. Every gram of it is in the wrong place aerodynamically and every gram of it has been earned." },

  // HARDPOINTS — the mounts themselves. Legality is contextual (the airspace
  // decides), so owning and fitting these is not in itself a crime.
  part_pylon_light: { slot: 'pylon', tier: 1, price: 2800, item: 'part_pylon_light',
    name: 'Light Pylon Set', kg: 10, hardpoints: 1, cruiseMult: 0.97,
    blurb: 'Two stub pylons and a wiring loom that terminates in a switch nobody labelled. Fits almost anything with a wing worth the name.' },
  part_pylon_hard: { slot: 'pylon', tier: 2, price: 6500, item: 'part_pylon_hard',
    name: 'Military-Surplus Hardpoints', kg: 18, hardpoints: 2, cruiseMult: 0.94, handling: 0.6,
    blurb: 'Stressed mounts off something the army wrote off. Rated for ordnance the airframe underneath was never rated for.' },
};

// Which slots THIS airframe has — derived from the type row, never authored twice.
// Four are universal (everything that flies has an engine, a panel, a tank and a
// structure). A pylon set needs an airframe to hang off: a type that already carries
// hardpoints obviously qualifies, and so does anything big enough to take the loads —
// which is what keeps a two-stroke ultralight from becoming a gunship.
export const PYLON_MIN_TOW = 600;
export function slotsFor(type) {
  return PART_SLOTS.filter(s => s.id !== 'pylon'
    || (type?.hardpoints || 0) >= 1 || (type?.max_takeoff_weight || 0) >= PYLON_MIN_TOW);
}
// { slot: partId } → only slots this catalogue still knows about.
export function installedParts(cd) {
  const p = cd?.parts;
  if (!p || typeof p !== 'object') return {};
  const out = {};
  for (const [slot, id] of Object.entries(p)) if (PARTS[id]?.slot === slot) out[slot] = id;
  return out;
}
export function partDefs(cd) { return Object.values(installedParts(cd)).map(id => PARTS[id]); }

// Sum a set of part defs into one envelope. Multipliers multiply, bonuses add, and
// soak is applied as diminishing (1 − Π(1 − soak)) so stacking can never reach 100%.
export function partEnvelope(parts = []) {
  const env = { cruiseMult: 1, burnMult: 1, fuelCapMult: 1, towMult: 1, heatMult: 1,
    kg: 0, handling: 0, hardpoints: 0, rangeBonus: 0, boostRange: 0, cgRange: 0, avionics: 0, soak: 0 };
  let keep = 1;
  for (const p of parts) {
    if (!p) continue;
    env.cruiseMult *= p.cruiseMult ?? 1;
    env.burnMult *= p.burnMult ?? 1;
    env.fuelCapMult *= p.fuelCapMult ?? 1;
    env.towMult *= p.towMult ?? 1;
    env.heatMult *= p.heatMult ?? 1;
    env.kg += p.kg || 0;
    env.handling += p.handling || 0;
    env.hardpoints += p.hardpoints || 0;
    env.rangeBonus += p.rangeBonus || 0;
    env.boostRange += p.boostRange || 0;
    env.cgRange += p.cgRange || 0;
    env.avionics += p.avionics || 0;
    keep *= 1 - (p.soak || 0);
  }
  env.soak = Math.round((1 - keep) * 100) / 100;
  return env;
}

// The reachable ± for every knob: a base band, widened smoothly by Fabrication and
// by any range-widening kits or parts, hard-capped at TUNE_DIAL_MAX. Some parts widen
// only the knob they are about — a bigger engine buys you boost travel, not a licence
// to hang the CG off the tail — so this takes an optional knob id.
export function tuneRange(fabSkill, kits, parts = [], knob = null) {
  const kitBonus = (kits || []).reduce((s, k) => s + (KITS[k]?.rangeBonus || 0), 0);
  const env = partEnvelope(parts);
  const knobBonus = knob === 'boost' ? env.boostRange : knob === 'cg' ? env.cgRange : 0;
  const r = TUNE_SAFE_BASE + Math.min(0.6, (fabSkill || 0) * 0.045) + kitBonus + env.rangeBonus + knobBonus;
  return Math.round(Math.min(TUNE_DIAL_MAX, r) * 100) / 100;
}

// The SINGLE source of truth for how tune + load + kits bend a template's base
// numbers. effStats (the tick loop / hazards / HUD) and perfAxes (the bench graphs)
// both go through here, so a change can never look one way on the dyno and fly
// another. Signs are internally coherent: lean (+mixture) saves fuel but runs hot
// and sheds a little power; coarse pitch and boost buy speed; boost also drinks and
// heats; tail-heavy CG trades stability for agility.
export function computeStats(type, tune = {}, cargo = 0, kits = [], parts = []) {
  const mix = tune.mixture || 0, pitch = tune.pitch || 0, boost = tune.boost || 0, cg = tune.cg || 0;
  const env = partEnvelope(parts);
  const maxTOW = (type.max_takeoff_weight || 300) * env.towMult;
  // Installed hardware is payload you are already carrying: a ferry tank and an
  // armour plate cost you cargo the same way a crate does, which is what stops
  // "fit everything" being the answer to every airframe.
  const loadFrac = (cargo + env.kg) / maxTOW;                      // 0..1+ (weight & balance)
  const coolMult = kits.includes('kit_intercooler') ? KITS.kit_intercooler.coolMult : 1;
  return {
    burn: type.fuel_burn_base * env.burnMult * (1 - mix * 0.12 + boost * 0.06) * (1 + loadFrac * 0.5),   // lean saves fuel; boost drinks; cargo drinks
    cruise: type.cruise_speed * FLIGHT_PACE * env.cruiseMult * (1 + pitch * 0.12 + boost * 0.10 - mix * 0.03),  // coarse pitch + boost = faster; lean sheds a little power
    handling: (type.handling || 0) + env.handling + cg * 0.5 + Math.abs(boost) * 0.2 + loadFrac * 3,    // tail-heavy + boost = twitchier; heavy = harder
    heatBias: (mix * 13 + Math.abs(boost) * 11) * coolMult * env.heatMult,   // lean & boost run hot (intercooler tames it, a hot section stokes it)
    ceiling: Math.min(3, type.altitude_ceiling || 2),
    fuelCap: (type.fuel_capacity || 1) * env.fuelCapMult,
    partKg: env.kg, soak: env.soak, avionics: env.avionics,
    hardpoints: Math.max(type.hardpoints || 0, env.hardpoints),
    cargo, maxTOW, overweight: cargo + env.kg > maxTOW,
  };
}
export function effStats(live) {
  const cd = live.row.custom_data || {};
  return computeStats(live.type, cd.tune || {}, cd.cargoWeight || 0, installedKits(cd), partDefs(cd));
}
// Weapon mounts as flown: the airframe's own, or the pylon set somebody bolted on.
// Every armed path reads this rather than `type.hardpoints`, so a retrofitted craft
// arms through exactly the code a factory-armed one does.
export function effHardpoints(live) {
  return effStats(live).hardpoints;
}

export function perfAxes(type, tune = {}, cargo = 0, kits = [], parts = []) {
  const cur = computeStats(type, tune, cargo, kits, parts), stk = computeStats(type, {}, cargo, kits, parts);
  const cl = v => Math.max(2, Math.min(100, Math.round(v)));
  const rangeOf = s => s.cruise / s.burn;
  const cg = tune.cg || 0, pitch = tune.pitch || 0, loadFrac = (cargo + cur.partKg) / cur.maxTOW;
  return {
    speed: cl(50 + (cur.cruise / stk.cruise - 1) * 300),
    economy: cl(50 + (stk.burn / cur.burn - 1) * 300),
    range: cl(50 + (rangeOf(cur) / rangeOf(stk) - 1) * 260),
    cool: cl(50 - cur.heatBias * 1.6),
    agility: cl(50 + cg * 16 - pitch * 8 - loadFrac * 22),
  };
}

// WHAT A KIT WOULD DO, for the bench's bars (docs/proposals/maintenance-bay.md §6.2): for each kit
// she hasn't got, the figures with it fitted against the figures as she stands, both 0..100. A kit
// mostly changes what the dials can reach and what they cost in heat, so beside the four axes at
// her current tune it reads REACH (how far the dials turn) and FLAT OUT (the heat with the mixture
// and the boost both at the end of the dials). Off computeStats and tuneRange, the same numbers the
// tick flies on, so the client only draws them. A kit that changes none of them reads level.
export const KIT_AXES = [
  { id: 'speed', label: 'SPEED' }, { id: 'economy', label: 'ECON' }, { id: 'range', label: 'RANGE' },
  { id: 'cool', label: 'COOL' }, { id: 'reach', label: 'REACH' }, { id: 'flatout', label: 'FLAT OUT' },
];
export function kitAxes(type, tune = {}, cargo = 0, kits = [], parts = [], fabSkill = 0) {
  const bare = computeStats(type, {}, cargo, [], parts);
  const cl = (v) => Math.max(2, Math.min(100, Math.round(v)));
  const rangeOf = (s) => s.cruise / s.burn;
  const axes = (ks) => {
    const cur = computeStats(type, tune, cargo, ks, parts);
    const r = tuneRange(fabSkill, ks, parts);
    const edge = computeStats(type, { ...tune, mixture: r, boost: r }, cargo, ks, parts);
    return {
      speed: cl(50 + (cur.cruise / bare.cruise - 1) * 300),
      economy: cl(50 + (bare.burn / cur.burn - 1) * 300),
      range: cl(50 + (rangeOf(cur) / rangeOf(bare) - 1) * 260),
      cool: cl(50 - cur.heatBias * 1.6),
      reach: cl((r / TUNE_DIAL_MAX) * 100),
      flatout: cl(100 - edge.heatBias * 1.6),
    };
  };
  const now = axes(kits);
  const out = {};
  for (const id of Object.keys(KITS)) if (!kits.includes(id)) out[id] = { now, with: axes([...kits, id]) };
  return out;
}

// The values persist() writes, rounded the way the columns store them (REAL is float4, the
// INTEGER columns round), as one string. Two equal keys mean the UPDATE would change nothing.
function persistKey(a, cd) {
  const f = (v) => (v == null ? null : Math.fround(Number(v)));
  const i = (v) => (v == null ? null : Math.round(Number(v)));
  return JSON.stringify([i(a.grid_x), i(a.grid_y), a.altitude_band, a.heading, a.parked_zone_id ?? null,
    f(a.fuel), i(a.throttle), f(a.engine_temp), f(a.damage), i(a.airborne), i(a.engine_on), i(a.is_wreck),
    i(a.weapons_hot || 0), cd, a.hangar_id || null]);
}

// Always writes. Every explicit save (landing, shutdown, parking, logout, a hazard) calls this,
// so those never skip. It records what it wrote on `live.persistedKey` for persistIfChanged.
export async function persist(live) {
  const a = live.row;
  const cd = JSON.stringify(a.custom_data || {});
  await query(
    `UPDATE aircraft SET grid_x=$1, grid_y=$2, altitude_band=$3, heading=$4, parked_zone_id=$5,
       fuel=$6, throttle=$7, engine_temp=$8, damage=$9, airborne=$10, engine_on=$11, is_wreck=$12,
       weapons_hot=$13, custom_data=$14, hangar_id=$15 WHERE id=$16`,
    [a.grid_x, a.grid_y, a.altitude_band, a.heading, a.parked_zone_id, a.fuel, a.throttle,
     a.engine_temp, a.damage, a.airborne, a.engine_on, a.is_wreck, a.weapons_hot || 0,
     cd, a.hangar_id || null, a.id]
  );
  live.persistedKey = persistKey(a, cd);
}

// The periodic save for the flight tick. It skips the UPDATE when nothing it writes has changed
// since the last successful persist, so a craft idling on the apron with the engine running stops
// writing every 12 s. The first call on a fresh live object always writes (no key yet).
export async function persistIfChanged(live) {
  const a = live.row;
  if (live.persistedKey && live.persistedKey === persistKey(a, JSON.stringify(a.custom_data || {}))) return false;
  await persist(live);
  return true;
}

export function reap(live) {
  if (!live.occupants.size && !live.row.airborne) liveAircraft.delete(live.row.id);
}

// ── Per-engine model (run-up + gauges) ────────────────────────────────────────
// Each powerplant carries its own temperature; startup runs them up toward a
// stable idle band. Taking off before every engine has stabilised risks failure.
export const ENGINE_IDLE = 78;         // °C target at idle
export const ENGINE_STABLE_BAND = 8;   // ± window that counts as "stable"
export function engineCount(live) { return Math.max(1, live.type.engines || 1); }
export function initEngines(live, temp) {
  const n = engineCount(live);
  live.engines = Array.from({ length: n }, (_, i) => ({
    temp: temp ?? 20 + Math.random() * 6, stable: false, stableFor: 0, seed: i,
  }));
}
export function enginesAllStable(live) {
  return !!live.engines && live.engines.every(e => e.stable);
}
// Average per-engine temp back onto the row for persistence/legacy reads.
function syncEngineTemp(live) {
  if (live.engines?.length) live.row.engine_temp = Math.round(live.engines.reduce((s, e) => s + e.temp, 0) / live.engines.length);
}

// ── Continuous-heading sub-tile advance ───────────────────────────────────────
export function initFloat(live) {
  if (live.fx == null) { live.fx = live.row.grid_x ?? 0; live.fy = live.row.grid_y ?? 0; }
}
export function advance(live, tiles) {
  initFloat(live);
  const [ux, uy] = headingVec(toDeg(live.row.heading));
  const b = bounds();
  live.fx = Math.max(b.minx, Math.min(b.maxx, live.fx + ux * tiles));
  live.fy = Math.max(b.miny, Math.min(b.maxy, live.fy + uy * tiles));
  live.row.grid_x = Math.round(live.fx);
  live.row.grid_y = Math.round(live.fy);
}

// ── HUD payload (synthesized cockpit state, pushed to occupants) ──────────────
// The surface window streamed to the cockpit. Radius 24 (a 49×49 tile block) feeds the
// windshield's long skyline (VISIBLE_FAR_F = 20 tiles) with a ~4-tile drift margin — the
// window only refreshes every TICK_MS (3s) while the client slides it locally, so the far
// edge must sit well beyond the draw distance or new tiles would starve/pop. Keep
// radius ≥ VISIBLE_FAR_F + drift so the farthest tile the renderer wants always exists in
// the payload. It's a ~2400-cell JSON pushed only every 3s while airborne — cheap.
// A surface cell reads as road if it carries a road/runway map icon or is painted `road` /
// `dirt_road` terrain — the SURFACE signals, and only those.
//
// ⚠ A STREET NAME IS NOT A ROAD SURFACE, AND `artery` WAS BEING READ AS ONE. It sat in this test
// for years, and measured across content/ its only effect anywhere in the world was Ropewalk:
// exactly 8 of the 543 map_world road cells are road ONLY because of it, and all eight are the
// Old Coldwater cart track. Every other street in the city carries `terrain: 'road'`/`dirt_road`
// or a `road_*` icon, so nothing else moves. `artery` is the street's NAME — read by GPS, the
// corp map's adjacency, the minimap readout and the news generator — while `flags.terrain` is
// the ground-surface SSOT (docs/systems-terrain.md). Reading the name as the surface paved the
// track: Ropewalk drew asphalt out the canopy, and because `rd` auto-tiles off this same test it
// also made every tile of Glacier and Kessler Street above it a junction, standing twelve
// traffic signals over the slum. The 2-D auto-tiler was already given this correction — the
// lanes are `dirt` with `auto_tile: false` so no slum tile draws a road connector, see
// docs/proposals/old-coldwater.md — and the flight renderer never got it. This is that fix, one
// layer down.
//
// ⚠ AND IT CANNOT MOVE A ROAD MOUTH. `regionGates` (plugins/trucking/state.js) publishes a
// region's exits from road cells that are ALSO rim tiles, so a road test getting narrower is
// exactly how the void highway loses its way out of town. None of the eight is a rim tile —
// Ropewalk dead-ends at the Curtain with placed ground beyond it — so the gate set is unchanged.
export function isRoadCell(c) {
  const f = c && c.flags;
  if (!f) return false;
  return /^(road_|runway_)/.test(f.icon || '')
    || f.terrain === 'road' || f.terrain === 'dirt_road' || f.terrain === 'weighbridge';
}

// HIGH GROUND. The three terrains that stand a tile-height above the plain, and the only
// place that list is written down. `plateau` is the top you walk on, `cliff` the rim you
// cannot, `ramp` the break in the rim that lets you. An elevation question, deliberately
// NOT a passability one: cliff and ramp differ on exactly that and still have to merge
// into one mass, or the only way up is rendered as a hole in the landform.
const HIGH_TERRAIN = new Set(['cliff', 'plateau', 'ramp']);
function isHighCell(c) { return !!c && HIGH_TERRAIN.has(c.flags?.terrain); }
// Which band of high ground a cell stands on: 0 for none, otherwise `flags.tier` (the carved relief
// ships it on the void corridor) or 1, which is every painted massif.
const highTierOf = (c) => (isHighCell(c) ? (c.flags.tier || 1) : 0);

// The Curtain — the Architect's energy wall on the city's land edges (flags.curtain). The
// windshield raises a shimmer plane on each such tile; it needs to know WHICH neighbours are
// also Curtain so the wall arms only reach toward real neighbours and fuse into one barrier.
// Returns the directions (subset of 'n','e','s','w') that carry on the wall — so a straight run
// gets 'ns'/'ew' (a full span), a corner gets an L like 'nw' (no stray stub poking into empty
// air), and an endpoint gets a single arm. Same directional scheme the road auto-tiler uses.
// A perimeter GATE tile counts as a wall-continuation here (though it carries no curtain flag of
// its own — it's the gap): so the flanking Curtain reaches all the way to the shared edge with the
// gate and butts into its blast-pylons, instead of stopping a tile short with a visible break.
const isCurtain = c => !!(c && c.flags && (c.flags.curtain || c.flags.perimeter_gate));
export function curtainRun(cx, cy, at = surfaceAt) {
  let s = '';
  if (isCurtain(at(cx, cy - 1))) s += 'n';
  if (isCurtain(at(cx + 1, cy))) s += 'e';
  if (isCurtain(at(cx, cy + 1))) s += 's';
  if (isCurtain(at(cx - 1, cy))) s += 'w';
  return s || 'ns';   // isolated tile: stand a lone N–S wall so it never vanishes
}

// Which side of a Curtain tile is in: the inward unit vector for each axis the wall crosses (`cur`
// is its run, from curtainRun), or undefined where nothing says. deriveSurfaceCell ships it as `ci`.
// It scans every connection, so it's kept per tile and dropped with the coord index on a zone reload.
//
// ⚠ THE BLOCKED CONNECTION IS THE WALL, SO IT'S ASKED FIRST. "No exit is out" alone failed on
// 928,917: its west neighbour is a building whose door faces north, so neither side had an exit,
// `ci` came out empty and the camp stood across the wall. Nor is it the old off-map-air test: the
// Scarletwastes put land east of x927, so both sides read as land.
// ⚠ THE EXITS ARE A FALLBACK FOR A CAMP ONLY. 928,908 is water at the wall's north end with one exit,
// east onto the sea, so "the side with an exit is in" would point it out of the city.
// ⚠ A TILE ITS CONNECTIONS CAN'T SETTLE TAKES ITS NEIGHBOUR'S SIDE. 917,919 is blocked to the north as
// well as the south, and the wall's two ends (891,901 and 928,908) stand in the sea with nothing
// blocked at all. The wall doesn't change sides from one tile to the next, so an axis left open is
// read off the Curtain tile beside it along the run. One step only: that answer is the neighbour's own.
const _curtainIn = new Map();   // `${id}|${cur}` -> [[x, y], …] or undefined
const CURTAIN_AXES = [
  // the wall's run letters, the pair asked across it, and the run neighbours to borrow from
  { run: /[ns]/, q: ['west', 'east', [-1, 0], [1, 0]], along: [[0, -1, 'n'], [0, 1, 's']] },
  { run: /[ew]/, q: ['north', 'south', [0, -1], [0, 1]], along: [[1, 0, 'e'], [-1, 0, 'w']] },
];
function curtainSides(cell, cur) {
  const camp = !!cell.flags?.camp;
  const ex = getZone(cell.id)?.exits || {};
  const walled = new Set();
  for (const c of world.connections.values()) {
    if (!c.blocked) continue;
    if (c.a === cell.id) walled.add(c.dir);
    else if (c.b === cell.id) walled.add(OPPOSITE[c.dir]);
  }
  // One entry per axis the wall crosses, null where this tile can't tell.
  return CURTAIN_AXES.filter((A) => A.run.test(cur)).map(({ q: [a, b, va, vb] }) => {
    if (walled.has(a) !== walled.has(b)) return walled.has(a) ? vb : va;
    if (camp && !!ex[a] !== !!ex[b]) return ex[a] ? va : vb;
    return null;
  });
}
function curtainInward(cell, cur, x, y, at) {
  const key = `${cell.id}|${cur}`;
  if (_curtainIn.has(key)) return _curtainIn.get(key);
  const own = curtainSides(cell, cur);
  const v = CURTAIN_AXES.filter((A) => A.run.test(cur)).map((A, i) => {
    if (own[i]) return own[i];
    // Walk the run up to eight tiles each way: a sealed building behind the wall (the Press on row
    // 922) walls both sides of several tiles in a row, and only a tile past it can tell.
    for (const [dx, dy, d] of A.along) {
      if (!cur.includes(d)) continue;
      let px = x, py = y, pc = cur;
      for (let k = 0; k < 8 && pc.includes(d); k++) {
        px += dx; py += dy;
        const n = at(px, py);
        if (!n?.flags?.curtain) break;
        const nc = curtainRun(px, py, at), j = CURTAIN_AXES.filter((B) => B.run.test(nc)).indexOf(A);
        if (j < 0) break;
        const got = curtainSides(n, nc)[j];
        if (got) return got;
        pc = nc;
      }
    }
    return null;
  });
  const ci = v.some(Boolean) ? v.filter(Boolean) : undefined;
  _curtainIn.set(key, ci);
  return ci;
}

// `at` is the CELL PROVIDER: (x, y) → a surface-cell-shaped { id, name, flags, danger } or null.
// It defaults to `surfaceAt` (the real world), and every lookup in here — the centre probe, the
// road auto-tiler's four neighbours, curtainRun — goes through it, so a caller can hand in a
// SYNTHETIC world and get the identical derivation back. That's the seam the trucking plugin's
// void-corridor uses: it has no placed tiles of its own, so it supplies cells rather than a second
// copy of the rules below. Synthesise the ZONE, never the finished render cell — the moment a
// caller starts building `{ kind, biome, road, rd… }` itself, this function's logic has been
// forked and the two will drift (see snapshot.js, which did exactly that and fell behind twice).
// Derive ONE render cell from one surface cell. This is the single derivation — mapWindow (live
// flight, the yacht helm, the truck corridor) and buildFlightSnapshot (the baked open rig) both
// call it, so the baked world and a live flight can never disagree about what a tile looks like.
// They did, twice, while snapshot.js kept its own copy: the bake lost painted-only street tiles
// and then lost park features. `live` is false for the bake, which skips the wall-clock yacht
// wake/transit pose (a snapshot must not freeze a moving hull into the file).
// Whether the city is locked down (the ESP; plugins/emergency announces it). The South Lock's outer
// door comes down for it; see the lock below. Live only, so a bake never freezes a shut door.
let _lockdown = false;
on('esp.changed', ({ active } = {}) => { _lockdown = !!active; });
export function _setLockdown(v) { _lockdown = !!v; }
// A formal park's focus (`flags.park_focus`, a world point such as the door a plaza fronts), sent
// from the tile's centre in tiles so the client never needs the tile's address (glass/park-formal.js).
function parkFocus(cell, x, y) {
  const f = cell.flags?.park_focus;
  if (!cell.flags?.park_feature || !f || !Number.isFinite(+f.x) || !Number.isFinite(+f.y)) return undefined;
  return [Math.round((+f.x - x) * 100) / 100, Math.round((+f.y - y) * 100) / 100];
}
// An alley between this building and the next (`flags.alley_gap`): the strip's rectangle in tiles from the tile's
// centre, and how cluttered it is. GLASS lays the alley props in it (windshield.js alleyGapGL).
function alleyGap(cell) {
  const g = cell.flags?.alley_gap;
  if (!g || !cell.flags?.building_type) return undefined;
  const n = ['x0', 'x1', 'y0', 'y1'].map((k) => +g[k]);
  if (!n.every(Number.isFinite) || n[1] <= n[0] || n[3] <= n[2]) return undefined;
  return [...n.map((v) => Math.round(v * 1000) / 1000), Number.isFinite(+g.amt) ? +g.amt : 0.85];
}
export function deriveSurfaceCell(cell, x, y, at = surfaceAt, live = true) {
  // Each surface cell carries its derived biome, whether a road runs through it, and its
  // danger tier — the windshield renders the real world. A tile counts as road if it's a
  // named artery OR carries a road/runway map icon (the authoritative per-tile road marker,
  // the same one the minimap paints grey asphalt), so EVERY street on the map gets its
  // asphalt + lane markings out the canopy — not just the major avenues.
  const biome = biomeOf(cell);
  const road = isRoadCell(cell) ? 1 : 0;
  // A pad that doesn't look like one (`flags.covert`, Blackdamp's) is ordinary ground to every view, with `cv` for the
  // cockpit's catch and the lift under it (glass/ground-lift.js).
  const cv = cell.flags?.airfield_id && cell.flags.covert ? 1 : undefined;
  const kind = cell.flags?.airfield_id && !cv ? 'field' : cell.flags?.airspace_restricted ? 'nofly' : 'land';
  // Surface look ('dust' = graded dirt — wheel ruts, no paint/PAPI/edge lights). On a field
  // tile the airfield's own `surface` wins, else a lawless frontier strip defaults to dust
  // (paved regional airports leave it undefined). A `dirt_road` terrain tile — including
  // a frontier runway centreline painted as dirt_road — carries the same dust look so the
  // road pass renders it as a packed-dirt track rather than asphalt.
  const af = kind === 'field' ? airfieldOf(cell) : null;
  // `road_dirt` is a made road that is SURFACED in dirt rather than paved — the void highway. It
  // keeps `terrain: 'road'` so the physics and the carriageway test are unchanged (see the ⚠ where
  // it is authored, in plugins/trucking/corridor.js) and borrows the packed-dirt LOOK, which is
  // what the field has always been for.
  const ft = (af ? (af.surface || (af.lawless ? 'dust' : undefined)) : undefined)
    || (cell.flags?.terrain === 'dirt_road' || cell.flags?.road_dirt ? 'dust' : undefined);
  // Building tiles carry their building_type AND their name so the windshield can
  // render either a dedicated per-building model (keyed off the name) or, failing
  // that, the type's 3-D archetype (office tower, warehouse, diner…), with a fallback.
  // ⚠ A FIELD IS NOT A PAD UNLESS IT SAYS SO, and until now nothing on the cell said it. The
  // canopy could tell a rooftop pad from a runway only by "is this field ALSO a building" — which
  // is true of exactly one field in the world (the Solenne) and false of the three ground helipads
  // (Threshold, the Gantry, the Ascension), so those three had no landing capture at all while
  // reading as helipads everywhere else in the game. `vtol_only` is already the whole mechanical
  // statement of "no runway, rotorcraft only" — it gates acquisition, charter and the roster — so
  // the cell carries it rather than the canopy guessing from geometry.
  const pad = (af && (af.vtol_only || af.charter_vtol_only)) ? 1 : undefined;
  // `pa`: where on the tile the pad is, in tiles east and south of its middle; absent, the middle (padOffset)
  const pa = (af && padOffset(cell)) || undefined;
  const bt = cell.flags?.building_type || undefined;
  const bn = cell.flags?.building_name || undefined;
  // `trd`: the trade word a pun name carries under it on its sign (`flags.sign_trade`, "FLORIST").
  // A name like Florist Gump or Stuff It doesn't say what the shop is for, and `building_type`
  // is too coarse to (the florist is filed as a boutique). Absent on most tiles.
  const trd = (bn && typeof cell.flags?.sign_trade === 'string' && cell.flags.sign_trade.trim().toUpperCase()) || undefined;
  // Door face + storey count so the windshield can angle the building's entrance
  // toward the street and scale its height by real floors (a 3-floor shop is not
  // a tower). `ent` is 'north'|'south'|'east'|'west' (cached in world.js); `flr`
  // is an explicit authored floor override (flags.floors), else the windshield
  // falls back to a sensible per-type default.
  let ent, flr;
  if (bt) {
    // A synthetic cell (see the `at` provider note on mapWindow) has no row in the world Maps,
    // so getZone misses and we fall back to the entrance the provider put on the cell itself.
    const z = getZone(cell.id);
    ent = (z && buildingEntranceDir(z)) || cell.flags?.entrance || undefined;
    flr = cell.flags?.floors || undefined;
  }
  // `po`: the tile a quarter of a multi-tile building belongs to, [x, y] of its facade (flags.part_of names the
  // facade's zone; docs/proposals/multi-tile-buildings.md). ROOM takes every tile with its own facade's `po` off the
  // view out of the building's windows, not only the facade's (room-view.js withoutOwnTower).
  const pz = typeof cell.flags?.part_of === 'string' ? getZone(cell.flags.part_of) : null;
  const po = pz && pz.map_id === 'map_world' && Number.isFinite(pz.grid_x) ? [pz.grid_x, pz.grid_y] : undefined;
  // Bespoke landmarks the windshield raises instead of bare ground, carried on the
  // `mark` channel: a `statue-*` map icon → the town-square statue+fountain; the
  // Echelon's exterior tile (flags.yacht) → a sleek black yacht with a lit helipad.
  // A TILE YOU CAN DRIVE INTO. A depot bay is a shed with a roller door, and it is the one
  // building on the map whose ground floor is not solid — so it is drawn by its own mark rather
  // than by a building archetype (an archetype is a closed box, and a closed box is exactly what
  // this must not be), and `groundObstructionAt` opens a hole at its door. Everything else about
  // the tile is unchanged: it still carries its name, its lights and its zone.
  // A HIGHWAY SIGN is a mark and deliberately not a `building_type`. It is a panel on two legs —
  // no mass worth extruding, nothing to occlude behind, nothing a shape capture would learn from —
  // and making it a building would put it into the collision sweep, where a board on the verge
  // would become a thing that stops a truck. Only the void corridor authors it
  // (plugins/trucking/corridor.js); every baked world tile leaves `road_sign` undefined.
  // A DUST STRIP HAS TO SAY IT IS A STRIP, and paint is the one way it cannot.
  //
  // A lawless field is `surface: 'dust'` — graded dirt with no paint, no PAPI and no edge lights,
  // which is right for the fiction and, at Buzzard Field, indistinguishable from the dirt roads it
  // sits among. You cannot find the runway from the ground because it looks exactly like the track
  // beside it.
  //
  // So it gets what a frontier strip has instead of paint: drums down the edges and a threshold
  // bar across each end. DERIVED, not authored — the tiles already carry `flags.runway`, and
  // whether one is an END is a question about its neighbours this pass can already ask through
  // `at`. Nothing is added to content, and a second dust strip anywhere gets the same treatment
  // without anybody remembering to mark it up.
  //
  // ⚠ DUST ONLY. A paved field already has paint, lights and a PAPI, and drums down the side of
  // Coldwater Regional would read as roadworks.
  let strip;
  if (cell.flags?.runway && ft === 'dust') {
    const ew = String(cell.flags.runway) === 'ew';
    const isStrip = (ddx, ddy) => !!at(x + ddx, y + ddy)?.flags?.runway;
    const back = ew ? isStrip(-1, 0) : isStrip(0, -1);
    const fwd = ew ? isStrip(1, 0) : isStrip(0, 1);
    strip = { ax: ew ? 'ew' : 'ns', end: back && fwd ? 0 : back ? 1 : -1 };
  }
  // A PAVED RUNWAY, TAXIWAY OR APRON SAYS WHICH, AND WHERE ITS YELLOW LINE GOES. Until this, nothing
  // on the cell said a tile was any of the three: the runway's centreline tiles carried a
  // `runway_ns` icon, so `isRoadCell` made them STREETS and the canopy painted Coldwater Regional's
  // runway with a double yellow line, lane dashes and kerbs, while every taxiway and apron tile was
  // bare floor colour. `rwy` is the runway's axis ('ns'|'ew') or 'pad' for any other paved airfield
  // tile; `twy` is the taxiway centreline as the letters of the sides it leaves by, authored as
  // `flags.taxiway`, because a two-wide taxiway auto-tiled off its neighbours draws a grid of lines.
  // A pad with no `twy` is apron. ⚠ DUST IS EXCLUDED: a dirt strip gets `strip` above and no paint.
  let rwy, twy;
  if (cell.flags?.runway && ft !== 'dust') {
    const r = String(cell.flags.runway);
    rwy = r === 'ns' || r === 'ew' ? r : 'pad';
    if (rwy === 'pad' && cell.flags.taxiway) twy = String(cell.flags.taxiway).replace(/[^nesw]/g, '') || undefined;
  }
  // A helipad stood on the paving (`flags.helipad`): the canopy paints a circle-H there instead of a
  // stand. See helipadTileFor.
  const hp = rwy === 'pad' && cell.flags?.helipad ? 1 : undefined;
  // AN INSPECTION PLAZA'S FURNITURE — the signal gantry over the highway, the lead-in lights down
  // the ramp, the weighbridge plates and the scanner arch over them. A mark rather than a building
  // type, for the reason a road sign is one: there is no mass worth extruding and a building would
  // join the collision sweep, where an arch you cannot drive through is not an arch. Only the void
  // corridor authors it (plugins/trucking/plaza.js); every baked world tile leaves it undefined.
  //
  // ⚠ ONLY THE KINDS THAT DRAW SOMETHING GET A MARK. A plaza owns its whole footprint — the gore
  // island and the outer verge included — so most of its cells are ground with nothing on them, and
  // marking those would put every one of them through the mark dispatch to draw nothing.
  const plz = cell.flags?.scale_plaza || undefined;
  const plzDrawn = plz && plz.k !== 'apron' ? 1 : 0;
  // THE SOUTH LOCK — the covered road either side of the South Gate (plugins/trucking/lock.js). A
  // mark and not a building for the plaza's reason: it is a roof you drive UNDER, and a building
  // would join the collision sweep. The walls and the hall's shape are derived here (below), so
  // content only has to say which tiles are covered. `st` is the signal: green by default, and the
  // cab push repaints it per driver (see cabContext).
  let lk;
  const lkf = cell.flags?.gate_lock;
  if (lkf && typeof lkf === 'object') {
    // THE HALL. A lock is drawn as ONE building, not as a row of tiles each with its own roof: the
    // lanes side by side used to be three vaults with a gutter between each pair, and the booth and
    // the Gate Post stood outside them in gaps in the plate. So this works out the whole hall and
    // tells each tile which slice of it to draw.
    //   1) its LANES: every covered tile reachable from this one under the same name and gate;
    //   2) its ROOMS: a building beside a lane that opens onto it (the booth and the Gate Post beside
    //      a deck, a vehicle bay beside any lane) is swallowed, and the hall's wall goes outside it;
    //   3) the BOX: the lanes' rows, widened across to take the rooms. Lanes run north-south (the
    //      gate is always at one end), so the hall only ever widens in x.
    // ⚠ A ROOM OR AN EMPTY CORNER HAS NO LOCK TILE TO DRAW ITS ROOF, so each lane claims the tiles
    // beside it: the gap up to the next lane east, and the run out to the hall's west wall when no
    // lane stands west of it. Every tile in the box has exactly one owner that way.
    const isLock = (c) => !!(c?.flags?.gate_lock && typeof c.flags.gate_lock === 'object');
    const sameHall = (c) => isLock(c) && (c.flags.gate_lock.name || '') === (lkf.name || '')
      && (c.flags.gate_lock.gate || '') === (lkf.gate || '');
    const lanes = new Set([x + ',' + y]), seen = new Set([x + ',' + y]), q = [[x, y, lkf.k]];
    let x0 = x, x1 = x, y0 = y, y1 = y, scale = cell.flags?.weigh_station ? x : null;
    for (let i = 0; i < q.length && q.length < 64; i++) {
      const [qx, qy] = q[i];
      for (const [ox, oy] of [[0, -1], [1, 0], [0, 1], [-1, 0]]) {
        const nx = qx + ox, ny = qy + oy, key = nx + ',' + ny;
        if (seen.has(key)) continue;
        seen.add(key);
        const c = at(nx, ny);
        if (!sameHall(c)) continue;
        lanes.add(key); q.push([nx, ny, c.flags.gate_lock.k]);
        if (nx < x0) x0 = nx; if (nx > x1) x1 = nx; if (ny < y0) y0 = ny; if (ny > y1) y1 = ny;
        if (c.flags.weigh_station && scale == null) scale = nx;
      }
    }
    const room = (c, k) => !!(c?.flags?.building_type && (c.flags.vehicle_bay
      || ((c.flags.building_type === 'weigh_station' || c.flags.building_type === 'police') && k === 'deck')));
    for (const [qx, qy, k] of q) {
      if (room(at(qx - 1, qy), k) && qx - 1 < x0) x0 = qx - 1;
      if (room(at(qx + 1, qy), k) && qx + 1 > x1) x1 = qx + 1;
    }
    let cw = 0, ce = 0;
    { let k = 1; while (x - k >= x0 && !lanes.has((x - k) + ',' + y)) k++; if (x - k < x0) cw = k - 1; }
    while (x + ce + 1 <= x1 && !lanes.has((x + ce + 1) + ',' + y)) ce++;
    // ⚠ A DOOR IS WHERE THE MOVEMENT GRAPH HAS AN EXIT, NOT WHERE THE NEXT TILE IS ROAD. The Post
    // Ramp ends on the same dirt road as the Glacis road beside it, so reading the neighbour drew
    // two mouths on the waste end of the Outer Lock. Its exit is walled in content
    // (conn_district_912_922_south_lk01), so it draws as wall and a rig stops at it. With no exits
    // to read (a synthesised tile), every side is taken as linked, which is how it read before.
    // ⚠ FROM THE ZONE, BY ID. `surfaceAt`'s index keeps id, name, flags and danger and nothing else,
    // so neither the cell nor `at()` carries exits; the first cut of this read them there and the
    // bake came out with the wall still open.
    const ex = cell.exits || (cell.id && getZone(cell.id)?.exits) || null;
    const linked = (d) => !ex || !!ex[d];
    // `wl` is the sides of THIS TILE'S SLICE that are walled. Across, that is the hall's own wall and
    // nothing else, so a lock never stands open at the side: Windrow Lane meets the inner hall at a
    // wall, as the Curtain does. At an end, a row on the hall's edge is walled unless it opens onto
    // road, the gate or a bay through an exit.
    const openEnd = (c, d) => linked(d) && !!(c && (isLock(c) || c.flags?.perimeter_gate || isRoadCell(c) || c.flags?.vehicle_bay));
    let wl = '';
    if (y === y0 && !openEnd(at(x, y - 1), 'north')) wl += 'n';
    if (x + ce === x1) wl += 'e';
    if (y === y1 && !openEnd(at(x, y + 1), 'south')) wl += 's';
    if (x - cw === x0) wl += 'w';
    // `he`: which ends of the hall this row is on, so a claimed tile walls its own end of the hall.
    const he = (y === y0 ? 'n' : '') + (y === y1 ? 's' : '');
    // `ha`: the hall's west and east tiles, relative to this one. Only a hall wider than a lane
    // needs it, and the renderer draws the narrow vault without it.
    const ha = x1 > x0 ? [x0 - x, x1 - x] : undefined;
    // A MOUTH is a side opening onto road that is not itself covered: where the gantry hangs.
    let mo = '';
    const mouth = (c, d) => linked(d) && !!(c && !c.flags?.gate_lock && !c.flags?.perimeter_gate && isRoadCell(c));
    if (mouth(at(x, y - 1), 'north')) mo += 'n';
    if (mouth(at(x, y + 1), 'south')) mo += 's';
    // `dn`: the doors that are DOWN. While the city is locked down the Outer Lock's mouth onto the
    // waste is shut: it leaves `mo`, joins `wl` (so the 2-D painter closes it too) and is named here,
    // so GLASS draws a door in it and not plain wall. The inner lock stays open onto the town, so
    // whoever is in the airlock when the siren starts can still get back in.
    // `ld` goes on every tile of the outer hall, so the whole of it can show the lockdown in its lamps.
    let dn = '';
    const ld = live && _lockdown && lkf.k !== 'hall';
    if (ld && mo) {
      for (const s of mo) { dn += s; if (!wl.includes(s)) wl += s; }
      mo = '';
    }
    // `gx`: the side shared with the perimeter gate. The renderer carries the roof half a tile over
    // the gate from each side, so the inner hall and the outer shed meet with no sky between them.
    let gx = '';
    const isGate = (c) => !!c?.flags?.perimeter_gate;
    if (isGate(at(x, y - 1))) gx += 'n';
    if (isGate(at(x + 1, y))) gx += 'e';
    if (isGate(at(x, y + 1))) gx += 's';
    if (isGate(at(x - 1, y))) gx += 'w';
    // `sg`: the board over the hall's mouth, authored on the one tile that carries it (`sign` in
    // the flag), and `sc`, how many tiles across the weigh lane is from it, so its arrow points at
    // the scale. Both ride on that tile alone.
    const sg = lkf.sign && typeof lkf.sign === 'object' ? lkf.sign : undefined;
    lk = { k: lkf.k, s: lkf.search ? 1 : undefined, seg: Number(lkf.seg) || 0, term: lkf.term || undefined, wl, mo: mo || undefined, gx: gx || undefined, st: 'green',
      dn: dn || undefined, ld: ld ? 1 : undefined, cw: cw || undefined, ce: ce || undefined, he: he || undefined, ha,
      sg, sc: sg && scale != null && scale !== x ? scale - x : undefined };
  }
  // THE MEDIA LOT'S GROUND (docs/proposals/media-lot.md): KSAB's gate court and its car park,
  // drawn by glass/media-lot.js. A mark for the camp's reason: the tiles are ground people walk and
  // drive on, and a building tile would leave the walk graph. `p` is the part ('c' the court, 'p'
  // the car park), `w` the sides the lot's wall stands on and `g` the side the gate is in.
  // ⚠ THE WALL AND THE GATE FOLLOW THE MOVEMENT GRAPH, for the South Lock's reason: content names
  // the sides, and a wall is kept only where the tile has no exit and a gate only where it has one,
  // so nothing can draw a wall across a door or a gate onto a blocked side.
  let ml;
  const mlf = cell.flags?.media_lot;
  if (mlf && typeof mlf === 'object') {
    const ex = cell.exits || (cell.id && getZone(cell.id)?.exits) || null;
    const { wall: w = '', gate: g } = lotSides(mlf, ex, (id) => getZone(id)?.map_id) || {};
    // `x`: one of the lot's buildings, which carries the wall along its street faces and nothing
    // else; it stays a building and takes no mark (drawLotMark in windshield.js draws it alongside).
    const P = { parking: 'p', backlot: 'b', building: 'x' };
    // `t`: the side the Sentinel's ticker runs along. It isn't a wall or a gate, so the movement graph
    // has no say in it.
    ml = { p: P[mlf.part] || 'c', w: w || undefined, g, t: 'nesw'.includes(mlf.ticker || '-') ? mlf.ticker : undefined };
  }
  // An airfield's hangar is the same shed at aircraft scale (windshield.js bayDims): a `bay` mark,
  // told apart by `bk`, so every reader of the shed (door, CFIT roof, occlusion) takes it for free.
  const mark = (cell.flags?.vehicle_bay || cell.flags?.aircraft_hangar) ? 'bay'
    : cell.flags?.yacht ? 'yacht'
    : cell.flags?.perimeter_gate ? 'gate'
    : cell.flags?.road_sign ? 'sign'
    : cell.flags?.junction_pylons ? 'pylons'
    : plzDrawn ? 'plaza'
    : lk ? 'lock'
    : ml && ml.p !== 'x' ? 'lot'
    : strip ? 'strip'
    // Old Coldwater's tent camp (docs/proposals/old-coldwater.md). ⚠ A MARK AND DELIBERATELY NOT A
    // `building_type`: a building tile leaves the walk graph and joins the CFIT collision sweep, so
    // a tent city made of buildings is one you cannot walk into and can fly into. The tile stays
    // ordinary walkable dirt and the canvas is drawn on top of it, which is the same split the
    // statue, the South Gate and the road signs already use.
    : cell.flags?.camp ? 'camp'
    // A SHIP'S BERTH — open water a freighter works from, alongside a quay. ⚠ A MARK FOR THE TENT
    // CAMP'S OWN REASON, one paragraph up and pointing the other way: a building tile joins the
    // CFIT collision sweep and leaves the walk graph, so a berth authored as a building would be
    // a permanent hole in the basin you can fly into and cannot swim through, whether or not
    // there is a ship in it. The tile stays ordinary water; the ship is drawn on top of it.
    : cell.flags?.berth ? 'berth'
    // AN AA BATTERY'S GUN DECK (plugins/aa-sites). ⚠ A MARK FOR THE CAMP'S REASON: the deck is a
    // tile people stand on and the bunker hatch is in its floor, so as a building it would leave
    // the walk graph. Every view draws the emplacement; `aa` below says which kind and what state.
    : cell.flags?.aa_site ? 'aa'
    : (/^statue/.test(cell.flags?.icon || '') ? 'statue' : undefined);
  // `aa`: the battery's KIND (`flags.aa_kind`, the four emplacements are four different builds)
  // and its STATE, 1 manned, 2 strafed and under repair, 0 a cold ruin. The state is the battery's
  // own (plugins/aa-sites answers `aa.state` from RAM); a view that is open when it changes is told
  // by an `aa_state` push. ⚠ SYNC, and gated on the mark, so it is asked of four tiles in the world.
  // `o` is the side the pit opens to, its way in: the exit onto the best ground (a road, then open
  // land, never water). A Curtain battery opens to the city, which the renderer reads off `ci`.
  let aa;
  if (mark === 'aa') {
    const st = gatherHookSync('aa.state', cell.id).find((r) => r && Number.isFinite(r.s));
    const ex = cell.exits || (cell.id && getZone(cell.id)?.exits) || {};
    let o, best = -1;
    for (const [d, ox, oy, k] of [['south', 0, 1, 's'], ['east', 1, 0, 'e'], ['west', -1, 0, 'w'], ['north', 0, -1, 'n']]) {
      if (!ex[d]) continue;
      const nb = at(x + ox, y + oy);
      const score = !nb || nb.flags?.terrain === 'water' ? 0 : isRoadCell(nb) ? 3 : nb.flags?.building_type ? 1 : 2;
      if (score > best) { best = score; o = k; }
    }
    aa = { k: cell.flags.aa_kind || 'guardian', s: st ? st.s : 1, o };
  }
  // `vl`: a venue's game night. 1 while the show that plays there is on air, so the park's light
  // towers come on; the broadcast plugin answers `venue.lit` from RAM, and a view open when it
  // changes is told by a `venue_lit` push. ⚠ SYNC, and gated on the tile's own flag, so it is asked
  // of the nine tiles of the Hughson Coliseum and nothing else. A static bake (`live` false) says 0.
  let vl;
  if (cell.flags?.venue_lights) vl = live && gatherHookSync('venue.lit', { x, y, id: cell.id }).some((r) => r && r.on) ? 1 : 0;
  // `vr`: a venue's roof, 1 shut and 0 open, from the broadcast plugin's `venue.roof` (the weather at
  // the park). ⚠ SYNC, and gated on `flags.venue_roof` the same way. A static bake shows it shut, so a
  // picture of the Coliseum with no weather behind it is the dome.
  let vr;
  if (cell.flags?.venue_roof) vr = !live || gatherHookSync('venue.roof', { x, y, id: cell.id }).some((r) => r && r.shut) ? 1 : 0;
  // A ship: which way she lies, how far off the middle of the tile, her wake, her gangway and her knot (shipState)
  let wake, sub, heading, gw, kn;
  if (mark === 'yacht') ({ wake, sub, heading, gw, kn } = shipState(cell, live));
  // Road piece connections, straight off the map icon suffix (road_ns, road_ne turn,
  // road_nes T, road_nesw / road_x crossroads, road_n stub, …). The windshield paints
  // lane markings toward each connected edge, so junctions, turns and Ts all read as what
  // they are — not just straights. `rd` = the connected-direction letters (subset of nesw).
  let rd;
  const im = /^road_([nesw]+|x)$/.exec(cell.flags?.icon || '');
  if (im) rd = im[1] === 'x' ? 'nesw' : im[1];
  else if (cell.flags?.terrain === 'road' || cell.flags?.terrain === 'dirt_road' || cell.flags?.terrain === 'weighbridge') {
    // Painted road/dirt_road with no authored icon: auto-tile the connector from adjacent road cells.
    // ⚠ NEVER ACROSS A LOCK'S SIDE. A lock is walled down both sides (the hall, above) and its
    // lanes run north-south, so an arm from one lane to the lane beside it, or from a street to the
    // lock's wall, paints a junction into plate. The Outer Lock's floor came out as nine crossroads
    // of zebra crossings, and Windrow Lane ran its centreline into the inner lock's wall.
    const lockAt = (c) => !!(c?.flags?.gate_lock && typeof c.flags.gate_lock === 'object');
    const across = (c) => isRoadCell(c) && !lk && !lockAt(c);
    let s = '';
    if (isRoadCell(at(x, y - 1))) s += 'n';
    if (across(at(x + 1, y))) s += 'e';
    if (isRoadCell(at(x, y + 1))) s += 's';
    if (across(at(x - 1, y))) s += 'w';
    rd = s || 'nesw';
  }
  // A road that does not run along an axis carries its own heading in degrees, and the windshield
  // paints its lane markings along THAT rather than toward the connected tile edges. `rd` above is
  // a set of compass letters and can only ever say straight/elbow/T/crossroads, which is exactly
  // right for a city block and cannot express a curve at all. Only the void corridor authors this
  // today (plugins/trucking/corridor.js); every baked world tile leaves it undefined and keeps the
  // icon-driven path untouched.
  // `rt` is this tile's own lateral offset from that centreline and `rw` the paved half-width, so
  // every tile of a multi-tile band paints the SAME markings on the real centreline instead of a
  // fresh set through its own middle. All three travel together or none of them mean anything.
  const rdeg = Number.isFinite(cell.flags?.road_deg) ? cell.flags.road_deg : undefined;
  const rt = rdeg === undefined ? undefined : (Number(cell.flags?.road_t) || 0);
  const rw = rdeg === undefined ? undefined : (Number(cell.flags?.road_w) || 0.5);
  // How many lanes the road has HERE. Shipped rather than inferred from `rw`, because turning a
  // half-width back into a lane count needs the authoring side's own constants and that is a second
  // copy of them — the same argument that put `road_w` on the wire in the first place.
  const rl = rdeg === undefined ? undefined : (Number(cell.flags?.road_lanes) || undefined);
  // The Curtain energy wall on a land-edge tile — carry its run axis so the windshield
  // stands a shimmer barrier along it (see curtainRun).
  // A Curtain tile carries its own run axis; the perimeter GATE tile carries no curtain flag
  // (it's the gap) but still needs the wall's run — read it off its Curtain neighbours so the
  // gate's flanking pylons line up with the wall it breaches.
  const cur = (cell.flags?.curtain || cell.flags?.perimeter_gate) ? curtainRun(x, y, at) : undefined;
  // `cld`: the Curtain is in lockdown. The field closes across the gate, the gate's blast doors come
  // down, and every emitter, anchor and bastion runs its lamps red. Live only, like the lock's `ld`.
  const cld = cur && live && _lockdown ? 1 : undefined;
  // Every Curtain tile says which side is in, so the windshield keeps what stands on it off the wall:
  // the tents of a camp pitched on it (Old Coldwater's east wall), and the people. The wall runs down
  // the tile's middle, and the street-actor pass spreads anybody on the tile up to 0.3 of a tile either
  // side of it, so without this a third of the camp stood out in the wastes. `ci` is those inward unit
  // vectors, one per axis the wall crosses: a wall running n–s is crossed west–east, and only that pair
  // is asked. Derived once per tile (curtainInward) because this runs for every tile of every push.
  // Not on the gate, which is the gap in the wall: people stand on both sides of it.
  const ci = cell.flags?.curtain ? curtainInward(cell, cur, x, y, at) : undefined;
  // HIGH GROUND — a raised landform, and the sides it CONTINUES on.
  //
  // `hi` says this tile stands a tile-height above the plain; `cf` is the run, exactly
  // as `rd` is for road and `cur` is for the Curtain. The windshield caps every `hi`
  // tile and walls only the sides missing from `cf`, which is what makes a painted
  // blob of them one merged massif with a continuous rim rather than a field of
  // separate blocks with visible seams between them.
  //
  // Two terrains, one landform: `plateau` is the walkable top, `cliff` the rim you
  // cannot climb. The renderer must not care which — a rim tile beside a top tile has
  // no wall BETWEEN them, or the massif is walled through its own middle. So `isHigh`
  // asks about elevation and nothing else, and the passable/impassable split stays
  // where it belongs, in props.
  //
  // ⚠ `hi` IS THE TIER, and a side only continues toward a neighbour standing as high or higher.
  // A tier-2 tile beside a tier-1 one walls that side, from its own top down, and the tier-1 tile
  // does not: so the windshield stacks a second band on the first. At tier 1 the test is exactly
  // `isHighCell`, so every massif painted before tiers existed derives as it always did.
  let hi, cf;
  if (isHighCell(cell)) {
    hi = highTierOf(cell);
    let s = '';
    if (highTierOf(at(x, y - 1)) >= hi) s += 'n';
    if (highTierOf(at(x + 1, y)) >= hi) s += 'e';
    if (highTierOf(at(x, y + 1)) >= hi) s += 's';
    if (highTierOf(at(x - 1, y)) >= hi) s += 'w';
    cf = s;
  }
  // GRID POWER, and the streetlight standing on this tile.
  //
  // `pw` is the tile's power status straight off the live power sim — an O(1) Map read, no query.
  // The windshield's traffic signals go dark on it, and so does every light on the building
  // standing here, so a plant failure blacks out the junctions and the skyline along with the room
  // lights and the ATMs instead of them cycling away over a dead city.
  //
  // ⚠ THREE STATES, BECAUSE THE SIM HAS THREE AND COLLAPSING TWO OF THEM MADE THE CANOPY LIE.
  // `offline` cuts every fixture in the zone; `overloaded` is a BROWNOUT — applyPowerLightEffects
  // keeps the cheap lights on, sheds the expensive ones and flickers whatever is marginal, and
  // streetlights are explicitly held up as infrastructure that never competes for the pool. This
  // read was `=== 'powered' ? 1 : 0` for as long as it has existed, so a browning-out block was
  // reported to the renderer as a full blackout: the junction went dark out of the windscreen
  // while the room description said the lights were flickering. 1 powered, 2 browning out, 0 dark.
  //
  // ⚠ `pw === 0` STILL MEANS EXACTLY WHAT IT MEANT — dark — which is why the signal test that
  // already reads it needed no change. What moved is that a brownout is no longer one.
  //
  // `em` is the EMERGENCY CIRCUIT, and it is only ever set on a dark tile: a zone with
  // `has_emergency_lighting` keeps a few cold lamps when the grid drops, which the sim has costed
  // indoors (EMERGENCY_LIGHT_LEVEL) since it shipped and nothing has ever drawn. Asked only when
  // the answer can matter, because this function runs for every cell of a ~73x73 window.
  //
  // ⚠ AND `og` IS THE ONE THAT STOPS THIS BREAKING TWO WHOLE REGIONS. Deadwater is dark BY
  // CONSTRUCTION — 4,836 orphan `power_zones` rows, one per tile, offline from the first cycle —
  // and so is the Under. Their arms are lit by flame, oil and carbide, and a renderer that put
  // those out because the grid said 'offline' would have blacked out the Null's powerhouse for a
  // fault it has never been capable of having. `getZoneOnGrid` tells a feed that FAILED from a
  // connection that never existed; the two are identical to the sim and opposites out of a cockpit.
  // A tile with no `power_zones` row at all answers no too, which is the safe direction: it is
  // drawn exactly as it was before any of this existed.
  //
  // `sl` is the STREETLIGHT: 1 when this tile has one and it is lit, 0 when it has one that is
  // dark, absent when there is no lamp here. Three states rather than a boolean on purpose — an
  // unlit lamp post is still a thing you can see, so collapsing "off" into "no lamp" would make
  // the street furniture pop in and out of the world as the sun went down. `light_on` is already
  // reconciled by environment.js against BOTH ambient darkness and power, so nothing here
  // re-derives either: this reads the answer that system publishes rather than asking the same
  // question a second way and drifting from it.
  // `brd` is the PRICE BOARD, and it exists because a forecourt whose pylon is blank is a forecourt
  // that has not told you the one thing a forecourt is for. The renderer paints the rows onto the
  // pylon's face (see the fuel_yard arm in windshield.js); the numbers are gathered from whoever is
  // actually charging, exactly as the in-world `examine` board is — see the rule in
  // plugins/fuelstation. Nothing here knows what fuel costs, and that is deliberate: a second copy
  // of the price is a sign that lies the first time anybody retunes diesel.
  //
  // ⚠ SYNC, and gated on the furniture rather than on the building type. This function runs for
  // every cell of a ~73×73 window, so it uses `gatherHookSync` (never `gatherHook` — see the
  // contract on it) and only reaches for it on the handful of tiles that actually stand a sign.
  // The gate rides the streetlight sweep below, which was already walking this tile's furniture.
  let sl, board;
  if (!cell.flags?.airfield_id) {
    for (const fu of getZoneFurniture(cell.id)) {
      if (fu.flags?.fuel_price_sign) board = true;
      if (fu.light_type !== 'streetlight') continue;
      sl = fu.light_on === 1 ? 1 : 0;
      if (sl === 1) break;   // one lit lamp is enough; keep looking only while all we have is a dark one
    }
  }
  // Cheapest first, same order the examined board prints in — a driver reading a pylon from the
  // road is looking for the bottom of it. Three rows: that is what fits on a board, and a fourth
  // grade would render as unreadable slivers rather than as more information.
  const brd = board
    ? gatherHookSync('fuel.prices', { id: cell.id })
      .filter(r => r && r.grade)
      .sort((a, b) => a.price - b.price)
      .slice(0, 3)
      // `each` where a contributor quotes by something bigger than a pump-unit (trucking sells a
      // TANK), else the price itself. Derived by the charging system, never here — see the note on
      // `each` in plugins/trucking, and the rule in plugins/fuelstation.
      .map(r => ({ g: String(r.grade).toUpperCase().slice(0, 8), p: r.each ?? r.price, u: r.unit }))
    : undefined;
  // `gft` is WHAT SOMEBODY SPRAYED ON THIS BUILDING, and it is here for the reason `brd` is:
  // the words on a wall are a fact about the world at this moment, so a renderer can only know
  // them by being told. `plugins/graffiti` has written them to `zone_graffiti` since it shipped
  // and nothing has ever drawn one — the tag landed in the room description, and the same wall
  // out of the windscreen was blank.
  //
  // ⚠ SYNC, and gated on the tile being a BUILDING. This function runs for every cell of a
  // ~73×73 window, so it uses `gatherHookSync` (never `gatherHook` — see the contract on it) and
  // only asks on the tiles that can carry paint at all. The contributor answers from RAM.
  //
  // ⚠ EACH ENTRY CARRIES THE WALL S OWN OUTWARD NORMAL, worked out where both grid positions
  // exist — the facade tile and the pavement tile the row is keyed on. The renderer hands that
  // vector to `facePt` in place of the entrance s and gets the tag s whole local frame from it,
  // which is what puts the paint on the wall the player stood in front of rather than on the
  // door. Nothing in the client works out which side of a building it is looking at.
  const gft = cell.flags?.is_building
    // ⚠ THE COORDS ARE PASSED, NEVER READ OFF THE CELL. `buildCoordIndex` stores a PROJECTION of
    // each zone — `{ id, name, flags, danger }` — so a cell here has no `grid_x` at all, and a
    // contributor reaching for one gets undefined, bails, and draws nothing. No error, no
    // warning, just walls that stay clean: the same silent shape as every other bug in this
    // feature. These two are the real grid position, because they are what indexed the lookup.
    ? gatherHookSync('wall.tags', cell, x, y).filter((t) => t && t.t && Array.isArray(t.n))
    : undefined;
  const pwStatus = getZonePowerStatus(cell.id);
  const pw = pwStatus === 'powered' ? 1 : pwStatus === 'overloaded' ? 2 : 0;
  // ⚠ BOTH ARE GATED ON `bt`, AND THAT IS AN EGRESS DECISION RATHER THAN A TIDY-UP. The only
  // reader of either is `winModeForCell`, which the renderer consults for a BUILDING and nothing
  // else — the world pass has already `continue`d on a tile with no `bt` before it asks. Sent on
  // every cell, `og` alone would ride 4,836 Deadwater tiles at about eight bytes each: roughly
  // 40 KB on a window that already carries `pw`, for an answer about fifteen buildings.
  const og = pw === 0 && cell.flags?.building_type && !getZoneOnGrid(cell.id) ? 1 : undefined;
  const em = pw === 0 && !og && cell.flags?.building_type && getZoneEmergencyLighting(cell.id) ? 1 : undefined;
  // `sgn` carries the board's ROWS and its facing, the same way `brd` carries a forecourt's prices:
  // the words are worked out where the road is (which limb, how far, which way the arrow points)
  // and the renderer only paints them. Nothing in the client computes a distance.
  const sgn = cell.flags?.road_sign || undefined;
  // `plz` is the station, carried the way `sgn` carries a board's rows: which piece of it this tile
  // is, what the place is called, whether it is OPEN, and how far through the footprint the tile
  // sits (which is all a chase of lights needs to run along the ramp). Nothing in the client works
  // out where a plaza is or whether it is lit.
  // `wr` — this tarmac is unmaintained. One bit, set only by the void corridor
  // (plugins/trucking/corridor.js): sun-bleached and sand-drifted, its paint half gone, patched and
  // cracked. Every baked world tile leaves it undefined and paints exactly as it always did.
  const wr = cell.flags?.road_wear ? 1 : undefined;
  // How far gone a worn road is (0..1, plugins/trucking/corridor.js conditionAt). Absent on every
  // road that never set it, which keeps the one worn look it always had.
  const rc = Number.isFinite(cell.flags?.road_cond) ? cell.flags.road_cond : undefined;
  // `sc`: the street kit's condition on a road (docs/proposals/coldwater-streets.md): 0 core to 3
  // unmaintained, falling across the region from west to east in bands a fifth of its columns wide
  // (`regions.street_gradient`), the last two bands alike. 4, the dirt, goes by district and not by
  // column: only a road in one of the gradient's `dirt_districts`, or one flagged `street_dirt` for
  // running along that ground, is dirt. A region with no gradient
  // has no street kit, and a road past the gradient's `south` edge has left the city.
  const grad = road ? getRegion(cell.flags?.region_id)?.street_gradient : null;
  // A tile's own `street_level` (0..3) beats the band, for a street kept up better or worse than its
  // column, as Marrow Street is.
  const ownLevel = Number.isInteger(cell.flags?.street_level) ? Math.max(0, Math.min(3, cell.flags.street_level)) : null;
  const sc = grad && !(y > grad.south)
    ? (grad.dirt_districts?.includes(cell.flags?.district) || cell.flags?.street_dirt ? 4
      : ownLevel != null ? ownLevel
      : Math.max(0, Math.min(3, Math.floor((x - grad.west) / (grad.east - grad.west + 1) * 5))))
    : undefined;
  // `nfb`: this tile refuses the block's footbridge (`kitPlace`), to keep a frontage in view.
  const nfb = sc != null && cell.flags?.no_footbridge ? 1 : undefined;
  // `fb`: this tile takes its block's footbridge in place of the block's last tile.
  const fb = sc != null && cell.flags?.footbridge ? 1 : undefined;
  // A BERTH'S TWO BEARINGS, and they are the whole of what an author writes: which way the open
  // water lies (a hull's bow points up it, and it is the way she comes and goes) and which side
  // the quay is on (she lies against it). Everything else about her — beam, deck height, how far
  // off the face she sits — is shared with the gantry and lives in the renderer, because a number
  // an author can get wrong here is a ship sitting inside a quay wall.
  const bf = mark === 'berth' ? (cell.flags?.berth?.fair || 'north') : undefined;
  const bq = mark === 'berth' ? (cell.flags?.berth?.quay || 'west') : undefined;
  // `prp` — WHAT A YARD HAS LYING ABOUT ON IT, derived from flags the tile already carries: a fuel
  // float gets its pump, bollards and a life ring; a cradle yard its crates and drums; a depot apron
  // its pump island. The renderer dresses the tile with small sprites (windshield.js drawYardProps)
  // and nothing is authored. Undefined on every other tile in the world, so it costs no egress there.
  const prp = (cell.flags?.boat_fuel && cell.flags?.building_type !== 'fuel_dock') ? 'fuel' : cell.flags?.boat_hardstanding ? 'hard'
    : (cell.flags?.truck_yard && cell.flags?.truck_fuel) ? 'apron' : undefined;
  // `lock`: a truck bay standing beside a lock lane is a room of that hall (see `room` above), so it
  // wears the hall's livery rather than a yard shed's. Same dimensions as any truck bay.
  const besideLock = mark === 'bay' && !cell.flags?.aircraft_hangar
    && [[-1, 0], [1, 0]].some(([ox, oy]) => { const c = at(x + ox, y + oy); return !!(c?.flags?.gate_lock && typeof c.flags.gate_lock === 'object'); });
  const bk = cell.flags?.aircraft_hangar && cell.flags?.heavy_hangar ? 'heavy' : cell.flags?.aircraft_hangar ? 'air' : besideLock ? 'lock' : undefined;
  // `ha` / `hr`: this building carries a hologram advert. `ha` is the wall its screen hangs off
  // ('n', 'e', 's', 'w', always one with a road in front of it) and `hr` is 1 for a slab on the roof.
  // The region says how many per district (`regions.holo_ads`, see `holoAdsFor`); a region
  // with no plan sends neither, and has no holograms.
  const holo = bt ? holoAdsFor(cell, x, y, at, ent) : null;
  // A runway is not a street (see `rwy` above): no kerbs, no steam vents, no pedestrians on it.
  // `wv`: a void corridor cell out in the country (corridor.js wild_verge). The windshield colours its floor
  // exactly as the off-map floor beside it, so the corridor's band never shows as a stripe.
  const wv = cell.flags?.wild_verge ? 1 : undefined;
  // `ds`: what this building's doors are made of, where it isn't steel, for the door somebody on the street goes in by
  // (client/shared/door-styles.js, glass/npc-doors.js)
  const style = bt ? doorStyleFor(cell, getZone, getRegion) : 'steel', ds = style === 'steel' ? undefined : style;
  return { wv, ds, prp, kind, biome, road: rwy ? 0 : road, danger: cell.danger, pad, pa, cv, bt, bn, trd, ent, flr, po, mark, bk, strip, rwy, twy, hp, rd, rdeg, rt, rw, rl, wr, rc, sc, nfb, fb, wake, sub, heading, gw, kn, cur, cld, ci, ft, hi, cf, pf: cell.flags?.park_feature, pfo: parkFocus(cell, x, y), fxt: cell.flags?.festive_tree ? 1 : undefined, ag: alleyGap(cell), pw, em, og, sl, sgn, plz, lk, ml, bf, bq, aa, vl, vr, brd: brd && brd.length ? brd : undefined, gft: gft && gft.length ? gft : undefined, ha: holo?.ha, hr: holo?.hr };
}

// Which buildings carry a hologram advert, from the region's plan:
//
//   regions.holo_ads = {
//     districts: { commercial: 0.6, … },   share of a district's buildings with a facade screen
//     roof: 0.5,                            a roof slab, as a multiple of the district's share
//     no_types: ['police', 'ballpark*'],    building types that never carry one ('*' = prefix)
//     east: 902,                            the last column that carries any (optional)
//   }
//
// A district the plan doesn't name gets none, and `flags.no_holo_ad` on a tile opts it out. The roll
// is a hash of the tile, so a screen stays on its building. Sync and query-free: this runs for
// every building of a ~73×73 window.
const HOLO_SIDES = [['n', 0, -1, 'north'], ['e', 1, 0, 'east'], ['s', 0, 1, 'south'], ['w', -1, 0, 'west']];
function holoRoll(x, y, salt) {
  let h = (Math.imul(x | 0, 0x9E3779B1) ^ Math.imul(y | 0, 0x85EBCA6B) ^ Math.imul(salt, 0xC2B2AE35)) >>> 0;
  h ^= h >>> 15; h = Math.imul(h, 0x2C1B3C6D) >>> 0; h ^= h >>> 12;
  return (h >>> 0) / 4294967296;
}
export function holoAdsFor(cell, x, y, at, door) {
  const f = cell.flags;
  if (!f || f.no_holo_ad) return null;
  const plan = getRegion(f.region_id)?.holo_ads;
  const share = plan?.districts?.[f.district];
  if (!(share > 0) || (Number.isFinite(plan.east) && x > plan.east)) return null;
  const bt = f.building_type;
  if (Array.isArray(plan.no_types) && plan.no_types.some((t) => (t.endsWith('*') ? bt.startsWith(t.slice(0, -1)) : t === bt))) return null;
  let ha, hr;
  if (holoRoll(x, y, 1) < share) {
    // The door's own street first, so the screen is over the pavement people use; else any street.
    const sides = HOLO_SIDES.filter(([, ox, oy]) => { const nb = at(x + ox, y + oy); return nb && isRoadCell(nb); });
    const pick = sides.find((s) => s[3] === door) || sides[Math.floor(holoRoll(x, y, 2) * sides.length)];
    if (pick) ha = pick[0];
  }
  if (holoRoll(x, y, 3) < share * (plan.roof ?? 0.5)) hr = 1;
  return ha || hr ? { ha, hr } : null;
}

// The flight window's half-width, named so the things that have to AGREE with it can say so
// rather than each writing 36 down again: the yacht helm window, and the street-actor window
// in contextPayload (an actor outside the map the client holds has no cell to stand on).
export const FLIGHT_RADIUS = 36;
// How far out the far-road polyline reaches. Well past anything the floor still resolves as road
// rather than as haze, and cheap to be generous with: the cost of this number is a few more
// points surviving simplification, not a wider grid.
export const FAR_ROAD_R = 320;

// ── THE SKYLINE PAST THE WINDOW ──────────────────────────────────────────────
// The window stops at FLIGHT_RADIUS, so on its own a client can't draw the Spire from 40 tiles out
// and it dropped out of the sky at the window's edge. This is every tower tall enough to be seen
// from further away (client/shared/skyline-tall.js decides which), listed once per index build.
// `skylineNear` sends the ones OUTSIDE the window and inside their own reach, as
// [x, y, bt, bn, flr, ent]; the ones inside the window are already in the map.
let _skyline = null;
function skylineList() {
  if (_skyline) return _skyline;
  if (!_coordIndex) buildCoordIndex();
  const out = [];
  for (const [key, cell] of _coordIndex) {
    const f = cell.flags, bt = f.building_type;
    // A Curtain tile rides the same list as [x, y, 0, null, null, null, cur]: the run axis in the
    // seventh slot, and no building, so a client that doesn't know the shape drops it.
    if (f.curtain) {
      const [x, y] = key.split(',').map(Number);
      out.push({ x, y, reach: CURTAIN_FAR, row: [x, y, 0, null, null, null, curtainRun(x, y)] });
      continue;
    }
    if (!bt || uncharted(cell)) continue;
    const reach = skylineFar(bt, f.building_name, f.floors);
    if (!reach) continue;
    const [x, y] = key.split(',').map(Number);
    const z = getZone(cell.id);
    out.push({ x, y, reach, row: [x, y, bt, f.building_name || null, f.floors || null, (z && buildingEntranceDir(z)) || f.entrance || null] });
  }
  return (_skyline = out);
}
// The ships, on the same list with their state in the ninth slot. ⚠ SENT INSIDE THE WINDOW TOO, unlike
// a tower: a ship moves, so nothing can be remembered about her, and a client that has cut its window
// down for speed has to be told where she is. It draws the window's own copy when it has one.
let _ships = null;
function shipList() {
  if (_ships) return _ships;
  if (!_coordIndex) buildCoordIndex();
  const out = [];
  for (const [key, cell] of _coordIndex) if (cell.flags.yacht) { const [x, y] = key.split(',').map(Number); out.push({ x, y, cell }); }
  return (_ships = out);
}
function shipRows(x, y) {
  const out = [];
  for (const s of shipList()) {
    const st = shipState(s.cell, true), dx = s.x + (st.sub?.x || 0) - x, dy = s.y + (st.sub?.y || 0) - y;
    if (dx * dx + dy * dy <= SHIP_FAR * SHIP_FAR) out.push([s.x, s.y, 0, null, null, null, null, 0, st]);
  }
  return out;
}
// Which tile each ship is over, as one string: a seat that only resends its far list when it has moved itself (the
// truck's cab) also resends when this changes. How she lies isn't in it: that comes with her knots.
export const shipsKey = () => shipList().map((s) => s.x + ',' + s.y).join(';');
export function skylineNear(x, y, radius = FLIGHT_RADIUS) {
  const out = shipRows(x, y);
  for (const t of skylineList()) {
    const dx = t.x - x, dy = t.y - y;
    if (Math.abs(dx) <= radius && Math.abs(dy) <= radius) continue;
    if (dx * dx + dy * dy > t.reach * t.reach) continue;
    out.push(t.row);
  }
  return out;
}

// ── THE CITY PAST THE WINDOW, FROM HIGH UP ───────────────────────────────────────
// From a high floor you see past the window's edge, and every ordinary building there dissolved in
// at 34 tiles. A view looking out from high up adds these: every building tile outside the window
// and within `far` that isn't already a skyline tower, as a skyline row with 1 in the eighth slot.
// The client draws them as mass only, no signs or lights (windshield.js noteSkyline).
let _blocks = null;
function blockList() {
  if (_blocks) return _blocks;
  if (!_coordIndex) buildCoordIndex();
  const out = [];
  for (const [key, cell] of _coordIndex) {
    const f = cell.flags, bt = f.building_type;
    if (!bt || f.curtain || uncharted(cell) || skylineFar(bt, f.building_name, f.floors)) continue;
    const [x, y] = key.split(',').map(Number);
    const z = getZone(cell.id);
    out.push([x, y, bt, f.building_name || null, f.floors || null, (z && buildingEntranceDir(z)) || f.entrance || null, null, 1]);
  }
  return (_blocks = out);
}
export function farBlocksNear(x, y, radius = FLIGHT_RADIUS, far = BLOCKS_FAR) {
  const out = [];
  for (const r of blockList()) {
    const dx = r[0] - x, dy = r[1] - y;
    if (Math.abs(dx) <= radius && Math.abs(dy) <= radius) continue;
    if (dx * dx + dy * dy > far * far) continue;
    out.push(r);
  }
  return out;
}

// A SOLID LANDFORM where nothing is placed: Mount Cinder's cone, as the same stacked bands of high
// ground a mesa is drawn in (`hi` the band, `cf` the sides it continues on). The height comes
// from client/shared/wildlands.js `landformTile`, which the cockpit also floors the aircraft on, so
// the rock you see is the rock you hit. A placed neighbour counts as flat.
function coneCell(x, y, at, self) {
  const t = landformTile(x, y);
  if (!t) return null;
  const tierOf = (nx, ny) => (at(nx, ny) ? 0 : landformTier(nx, ny));
  let cf = '';
  if (tierOf(x, y - 1) >= t.tier) cf += 'n';
  if (tierOf(x + 1, y) >= t.tier) cf += 'e';
  if (tierOf(x, y + 1) >= t.tier) cf += 's';
  if (tierOf(x - 1, y) >= t.tier) cf += 'w';
  const biome = t.part === 'crater' || t.part === 'lava' ? 'lava' : t.tier > 6 ? 'basalt' : 'ash';
  return { kind: 'land', biome, flr: 0, hi: t.tier, cf, lf: t.part, self };
}

// What's under a cloak (server/engine/veil.js) is left out of a window whose middle is outside it: `foot` keeps the ground,
// so somebody walking there has something to walk on, and anybody else gets the bare country that was there before.
const CLOAKED_GROUND = (cell) => ({ kind: 'land', biome: biomeOf(cell), road: 0, danger: 'safe' });
export function mapWindow(a, radius = FLIGHT_RADIUS, at = surfaceAt, { foot = false } = {}) {
  const rows = [];
  for (let dy = -radius; dy <= radius; dy++) {
    const row = [];
    for (let dx = -radius; dx <= radius; dx++) {
      // The tile directly under the craft (0,0): keep its REAL surface so the runway/road
      // still paints under us — just flag it `self` so nothing extrudes on our own tile (the
      // building/tree/rock pass and the radar own-blip skip on `self`). Nuking it to a bare
      // { kind:'craft' } used to leave a hole in the pavement right where we sit.
      const self = dx === 0 && dy === 0 ? 1 : undefined;
      const x = a.grid_x + dx, y = a.grid_y + dy;
      const cell = at(x, y);
      if (!cell) { row.push(coneCell(x, y, at, self) || { kind: 'air', self }); continue; }
      // (asked by region first: nearly every tile in the world is on a chart, and this runs 5,300 times a window)
      if (uncharted(cell) && veiled(x, y, a.grid_x, a.grid_y)) { row.push(foot ? { ...CLOAKED_GROUND(cell), self } : { kind: 'air', self }); continue; }
      row.push({ ...deriveSurfaceCell(cell, x, y, at), self });
    }
    rows.push(row);
  }
  return rows;
}

// The same REAL world window (piers, buildings, roads, water, the city skyline) centred on an
// arbitrary tile — for the Echelon's Helm chase view, so she's framed against the actual basin
// and shoreline she sits in, not a blank ocean. The centre is her own tile: clear its `self`
// flag (which suppresses the extrusion pass) so the windshield draws her 3D model, and keep it a
// `mark:'yacht'` water cell. The client overlays live wake/heading on that centre cell each frame.
// Radius matches the flight-sim window (36) — ≥ the renderer's VISIBLE_FAR_F (34) — so the WHOLE
// skyline the chase view can draw is always in the payload. A smaller window (was 24) left the far
// city short of the draw distance, so buildings "popped in" at the window edge as she made way; at
// 36 the full basin is present from the moment the helm opens and never reveals in as she moves.
export function yachtHelmWindow(x, y, radius = FLIGHT_RADIUS) {
  const rows = mapWindow({ grid_x: x, grid_y: y }, radius);
  const c = rows[radius] && rows[radius][radius];
  if (c) { c.self = undefined; if (!c.mark) c.mark = 'yacht'; }
  return rows;
}

// The tiles an airfield is known by. Asked before getAllZones copies a tile: these lookups ride the
// cockpit's 2 s poll, and three whole-world copies a poll was most of what a pilot cost.
const isFieldTile = (z) => z.map_id === 'map_world' && z.grid_x != null && !!z.flags?.airfield_id;

// Nearest airfield to a coord + the bearing to it (for the <30%-fuel guide icon).
function nearestField(x, y) {
  let best = null, bestD = Infinity;
  for (const z of getAllZones(isFieldTile)) {
    if (veiled(z.grid_x, z.grid_y, x, y)) continue;
    const d = Math.hypot(z.grid_x - x, z.grid_y - y);
    if (d < bestD) { bestD = d; best = z; }
  }
  return best ? { name: fieldName(best), bearing: Math.round(bearingDeg(x, y, best.grid_x, best.grid_y)), dist: Math.round(bestD) } : null;
}

// All airfields within FIELD_TAG_RANGE tiles of a coord, each as a bearing tag the
// cockpit paints on the heading tape — purely distance-gated (shown at any altitude),
// nearest first. Bearing is world-absolute; the client slides each tag as it turns.
const FIELD_TAG_RANGE = 24;
function nearbyFields(x, y) {
  const all = [];
  for (const z of getAllZones(isFieldTile)) {
    if (veiled(z.grid_x, z.grid_y, x, y)) continue;   // a pad under a cloak tags nobody's tape till they're inside it
    const d = Math.hypot(z.grid_x - x, z.grid_y - y);
    // gx/gy let the client project a live target ring at the field's spot; id keeps the
    // player's chosen target stable across the list re-sorting each tick.
    all.push({ id: z.flags.airfield_id, name: fieldName(z), gx: z.grid_x, gy: z.grid_y,
      bearing: Math.round(bearingDeg(x, y, z.grid_x, z.grid_y)), dist: Math.round(d), _d: d });
  }
  all.sort((a, b) => a._d - b._d);
  // Every field within range tags the heading tape, but ALWAYS keep at least the nearest so the
  // target guide can always lock onto a field — even out over open country beyond tag range.
  let out = all.filter((f) => f._d <= FIELD_TAG_RANGE);
  if (!out.length && all.length) out = [all[0]];
  return out.map(({ _d, ...f }) => f);
}

// Every airfield within `range` tiles, for what flies between them past a window
// (client/shared/window-sky.js airTraffic). `pad` is a field only a helicopter can use.
export function fieldsNear(x, y, range) {
  const out = [];
  for (const z of getAllZones(isFieldTile)) {
    if (uncharted(z)) continue;
    if (Math.hypot(z.grid_x - x, z.grid_y - y) <= range) out.push({ id: z.flags.airfield_id, gx: z.grid_x, gy: z.grid_y, pad: vtolOnlyField(z) });
  }
  return out;
}

// Named buildings near a coord, as targetable waypoints for the cockpit's target guide —
// the same {id,name,gx,gy,bearing,dist} shape as nearbyFields, so the client can cycle a
// real landmark (Precinct 9, the Embassy…) with the same [ / ] control that picks fields.
// Deduped by name (a building placed on more than one tile targets its nearest instance),
// nearest first, capped so the cycle list stays short. Range spans the whole city cluster
// so you can lock a landmark from across town and fly toward it.
const LANDMARK_RANGE = 60, LANDMARK_MAX = 8;
function nearbyLandmarks(x, y) {
  const all = [];
  for (const z of getAllZones((q) => q.map_id === 'map_world' && q.grid_x != null && !!q.flags?.building_name)) {
    const name = z.flags.building_name;
    const d = Math.hypot(z.grid_x - x, z.grid_y - y);
    if (d > LANDMARK_RANGE || veiled(z.grid_x, z.grid_y, x, y)) continue;
    all.push({ id: z.id, name, gx: z.grid_x, gy: z.grid_y, bearing: Math.round(bearingDeg(x, y, z.grid_x, z.grid_y)), dist: Math.round(d), _d: d });
  }
  all.sort((a, b) => a._d - b._d);
  const seen = new Set(), out = [];
  for (const f of all) { if (seen.has(f.name)) continue; seen.add(f.name); out.push(f); if (out.length >= LANDMARK_MAX) break; }
  return out.map(({ _d, ...f }) => f);
}

// The spatial regions (Coldwater Basin, The Reach…) as coarse waypoints for the same
// target guide — one entry per region, its centre in the same {id,name,gx,gy,bearing,dist}
// shape so the client cycles them alongside fields and landmarks. A region spans many tiles,
// so this is a "fly toward that place" marker rather than a precise spot; capped to the
// nearest few so the cycle stays sane.
//
// THE CENTRE IS `listRegions`'s CENTRE, AND THERE IS ONLY THE ONE. This used to sweep
// `getAllZones()` itself on every payload (a 2s poll) and average the member tiles, which is
// a SECOND definition of where a region is: a tile-mean, not the middle of the rectangle the
// DEADHEAD overlay draws. The two agreed only because all five regions happen to be filled
// rectangles — the first L-shaped or holed one would have put the waypoint somewhere the drawn
// overlay has no middle, and nothing would have flagged it. So this reads the memoised sweep
// instead: one cached answer, one definition of a region's centre, and the payload loses a full
// pass over every zone in the world. `listRegions()` also works off the deduped SURFACE index,
// so a stacked zone can no longer vote twice and The Under cannot drag a centre sideways.
//
// ⚠ The memo is shared — never sort or mutate the array `listRegions()` hands back.
const REGION_MAX = 6;
export function nearbyRegions(x, y) {
  const all = chartedRegions().map(r => {
    const gx = Math.round(r.cx), gy = Math.round(r.cy);
    const dist = Math.hypot(gx - x, gy - y);
    return { id: r.id, name: r.name, gx, gy, bearing: Math.round(bearingDeg(x, y, gx, gy)), dist: Math.round(dist), _d: dist };
  });
  all.sort((a, b) => a._d - b._d);
  return all.slice(0, REGION_MAX).map(({ _d, ...f }) => f);
}

// The pilot's own designated tile — set from the tablet map ("✜ Target here"), held in
// RAM on the PLAYER rather than on the aircraft, because it is a pilot's intent and not a
// machine's state: you can set one standing on the ground with no aircraft at all, and it
// travels with you when you swap airframes. Shipped in the SAME {id,name,gx,gy,bearing,dist}
// shape the three place lists use, so the cockpit cycles it with the same [ / ] control and
// the windshield draws it through the same code — `kind: 'tile'` is the only discriminator,
// and it is what swaps the gold airfield ring for the crosshair.
export function waypointFor(live) {
  const p = pilotOf(live);
  const wp = p?.flightWaypoint;
  if (!wp) return null;
  const a = live.row;
  const dist = Math.hypot(wp.x - a.grid_x, wp.y - a.grid_y);
  return {
    id: 'wp', name: `TILE ${wp.x},${wp.y}`, gx: wp.x, gy: wp.y,
    bearing: Math.round(bearingDeg(a.grid_x, a.grid_y, wp.x, wp.y)),
    dist: Math.round(dist), kind: 'tile',
  };
}

export function gaugePayload(live) {
  const a = live.row, t = live.type, eff = effStats(live);
  const cap = eff.fuelCap;
  const below = a.airborne ? surfaceAt(a.grid_x, a.grid_y) : null;
  const parkedZone = a.airborne ? null : getZone(a.parked_zone_id);
  const fuelPct = Math.max(0, Math.round((a.fuel / cap) * 100));
  const deg = toDeg(a.heading);
  let warn = null;
  if (a.fuel <= 0) warn = 'STARVATION';
  else if (live.flameout) warn = 'FLAMEOUT';
  else if (live.hazard) warn = live.hazard.type;
  else if (a.engine_temp >= 145) warn = 'OVERHEAT';
  else if (a.fuel <= cap * BINGO_FRAC) warn = 'BINGO';
  else if (a.engine_temp >= 130) warn = 'HOT';

  // Per-engine gauges (fall back to a single synthetic engine when cold/never run).
  const engines = (live.engines?.length ? live.engines : Array.from({ length: engineCount(live) }, () => ({ temp: a.engine_temp, stable: false })))
    .map(e => ({ temp: Math.round(e.temp), stable: !!e.stable, pct: Math.max(0, Math.min(100, Math.round((e.temp / 160) * 100))) }));

  return {
    craft: t.name, tail: a.name || t.name, class: t.class,
    livery: { ...normalizeLivery(a.custom_data, aircraftLiveryModel(t.class, t.hardpoints)), underglow: underglowOf(a) },   // interior (cabin/upholstery) shows in the cockpit chrome
    band: a.altitude_band, bandLabel: BAND_LABEL[a.altitude_band] || a.altitude_band,
    bandIndex: BANDS.indexOf(a.altitude_band), ceiling: eff.ceiling,
    heading: degToCardinal(deg), headingDeg: deg,
    throttle: a.throttle, spd: a.airborne ? Math.round(eff.cruise * (a.throttle / 100) * 84) : 0,
    fuel: Math.round(a.fuel), fuelPct, fuelCap: Math.round(cap),
    temp: Math.round(a.engine_temp), tempMax: 160, coolant: live.coolant ?? 2,
    engines, enginesStable: enginesAllStable(live), engineOn: !!a.engine_on, runup: !!live.runup,
    hullPct: Math.max(0, Math.round((1 - a.damage) * 100)),
    x: a.grid_x, y: a.grid_y, fx: live.fx, fy: live.fy,
    surface: a.airborne ? (below ? (below.flags?.building_name || below.name) : 'open air') : null,
    airborne: !!a.airborne, warn, fuelType: t.fuel_type, noise: t.noise || 2,
    armed: !!a.weapons_hot, hardpoints: t.hardpoints || 0,
    cargo: eff.cargo, maxTOW: eff.maxTOW, cargoCap: t.cargo_capacity || 0,
    seats: t.seats || 1, vtol: t.takeoff_mode === 'vtol', hover: !!live.hover,
    // Sent parked too (grid coords are valid on the deck) so the charter cabin can
    // paint the city skyline BEFORE takeoff instead of having it pop in during the
    // climb — the client fades it up under the airport scenery.
    map: mapWindow(a),
    skyline: skylineNear(a.grid_x, a.grid_y),
    // Sent on the ground too when the ground is WATER: a Drake afloat needs it for BOAT and SUB
    // (cockpit.js drakeModeBlock), and nulling it on touchdown left her "not on the water".
    biomeBelow: below ? districtBiome(below) : (() => { const b = districtBiome(surfaceAt(a.grid_x, a.grid_y)); return b === 'water' ? b : null; })(),
    minimap: a.airborne && below ? getMinimapData(below.id, 3) : null,
    guide: (a.airborne && fuelPct < 30) ? nearestField(a.grid_x, a.grid_y) : null,
    // Parked: the terrain look of the field, for the out-the-canopy airport scene.
    // `helipad` swaps the out-the-canopy departure STRIP for a circle-H pad. Keyed
    // off the same vtolOnlyField() the rosters use, so any field marked
    // vtol_only renders correctly without extra art data.
    ground: a.airborne ? null : { theme: groundTheme(parkedZone), field: fieldName(parkedZone), helipad: vtolOnlyField(parkedZone) },
    sky: skyState(a.grid_x, a.grid_y),
    // Avionics dead (an EMP pulse caught her). The client blanks the gauges off
    // this rather than deriving it — the server owns whether your instruments
    // work. It used to read `live.hazard?.type === 'EMP'`; see the note on
    // knockOutAvionics for why that slot was the wrong place to keep it.
    avionicsOut: avionicsDead(live),
  };
}

// Time-of-day + weather for the client windshield's out-the-window scene (also
// reused by the hangar-bay floor, which shows the same sky through its open bay
// door).
// `cx`/`cy` are the viewer's tile — the cells are cropped around it (see CLIENT_CELL_RANGE).
// Omit them and the whole field ships, which is right for a one-off push and wrong for a tick.
export function skyState(cx = null, cy = null) {
  try {
    const env = getEnvironmentState();
    return {
      // Fractional, not the floored hour: the sky palette blends between keyframes, so an integer
      // made sunset arrive in 24 steps a day. Same field, same range, smoother dusk.
      hour: env.minutes != null ? env.minutes / 60 : env.hour,
      // ⚠ THE WIND AT THE VIEWER'S TILE when there is one — the sea, the windsocks, the flags and
      // the spray are all driven by this, and the day's flat figure never blew harder under a storm
      // cell. See getZoneWindKph in environment.js.
      // Ash off an eruption is one place's weather and not the day's, so it's asked of the tile.
      weather: cx != null && cy != null && getAshAtGrid(cx, cy) >= ASH_WORD ? 'ash' : skyWeatherToken(env), wind: (cx != null && cy != null ? getWindKphAtGrid(cx, cy) : env.windKph) || 0,
      // ⚠ WHAT IS FALLING ON THE VIEWER'S TILE, when there is one. `weather` is the day's word and
      // drives the sky's whole look; rain only falls under a cell, so anything that asks "is it
      // raining on me" without the cells (the hangar doorway, the airframe's rain bed) reads this.
      here: cx != null && cy != null ? getPrecipAtGrid(Math.round(cx), Math.round(cy)) : null,
      // Tonight's moon (0 new … 0.5 full), derived from the world calendar. The canopy draws the
      // phase; nobody stores it.
      moon: env.moonPhase,
      // The live hero event, so the canopy can render an ion storm or an acid
      // downpour as itself rather than as whatever ordinary weather is underneath
      // it. Sent as { type, phase } — the client scales its effect by phase.
      event: getWeatherEvent(),
      // Spatial weather: the day's moving cloud/precip/storm cells over map_world, so the flight
      // sim can render the REAL clouds/rain out the canopy at their true bearings and advect them
      // itself between packets. `tick` is the field's advect interval (s) — `vx/vy` are per that
      // tick — so the client can extrapolate positions forward and needn't be re-sent every frame.
      field: weatherFieldForClient(env, cx, cy),
      // How wet the ground already is, how much is standing in it and how deep the snow lies, so a
      // client that has only just opened its eyes starts where everybody else already is rather
      // than at dry-and-bare. The renderer adopts it ONCE and integrates from there — see the ⚠ on
      // `groundAccum` in server/engine/environment.js and the seed in windshield.js.
      //
      // ⚠ ON THE SKY, NOT ON `field`. The field packet is nullable — it is omitted outright on a
      // day with no cells at all, which is exactly the quiet morning after a blizzard when there
      // is the most lying snow to report — and it is cropped to the viewer, which this is not.
      ground: groundAccum(),
    };
  } catch { return { hour: 12, weather: 'clear', wind: 0 }; }
}

// What is the sky OVER THIS AIRCRAFT called?
//
// ⚠ `currentWeatherType` IS THE HUD'S ANSWER, NOT THE CANOPY'S, and using it here quietly
// deleted a whole tier of weather from the flight sim. It collapses every precipitating
// forecast type to the bare precip word — a thunderstorm that is actually raining reads
// 'rain', and one that is between showers reads 'cloudy' — which is right for a one-line HUD
// and wrong for a renderer that has a separate, heavier treatment for 'storm'. The upshot was
// that `wx === 'storm'` was unreachable: its haze ceiling (0.42), its overcast ceiling (0.85),
// its cab murk (0.55) and its heavy on-glass rain never ran, in any weather, ever.
//
// So: while something is actually falling, the DAY'S type wins if it is more specific than the
// precip word. Dry, we keep the HUD's answer, which already reports fog/haze/ash/overcast
// faithfully. The windshield folds whatever this returns onto its own vocabulary (normalizeWx).
const SKY_SPECIFIC = new Set(['thunderstorm', 'storm', 'blizzard', 'sleet']);
function skyWeatherToken(env) {
  const day = env.weatherType;
  if (env.currentPrecip && env.currentPrecip !== 'none' && SKY_SPECIFIC.has(day)) return day;
  return env.currentWeatherType || day || 'clear';
}

// Compact the engine's weather-field snapshot for the wire: just the cells the renderer needs
// (position, radius, velocity, kind, strength) plus the map bounds it wraps within.
//
// ⚠ AND THE CLOUD FLOOR THE CELLS SIT ON, AND WHETHER ANYTHING IS FALLING. The ground reads its
// sky through sampleWeatherAt, which opens at `baseCloud`, so the canopy needs it too or a grey
// day looks clear from the air. Rain has no floor: it falls only under a precip or storm cell,
// and only while the 30-minute roll says something is falling (environment.js getZonePrecip).
// `falling` carries that roll, so the canopy doesn't rain under a cell the ground calls dry.
// (Until 2026-10-03 this also sent a `precipFloor`, the day's headline rate on every tile.)
//
// ⚠ AND IT IS CROPPED TO THE VIEWER, because the cells stopped being single-digit on 2026-09-10.
// Sizing a cell in tiles rather than as a fraction of the map (plugins/weather CELL_R_MIN) put ~60
// small cells over the world where there had been ~4 huge ones, and this payload rides a 3s flight
// tick and a 1s cab tick: measured, the uncropped list is 11.8 KB a push, or ~13 MB an hour per
// pilot, on a budget docs/ops-usage-watch.md exists to defend. The renderer's own furthest read is
// the 70-tile dome-sprite cull in windshield.js, so a cell whose EDGE cannot reach that is bytes
// nobody can see — 14 of 68 survive the crop over a typical seat. The margin is drift between
// pushes: at a gale the fastest cell moves 0.035 tiles in 3s, so 8 tiles is enormous headroom.
// ⚠ Crop on the cell's EDGE (`dist < r + RANGE`), never its centre, or a big cell standing just
// outside the range takes its overhead half of the sky with it.
const CLIENT_CELL_RANGE = 78;   // 70 (dome-sprite cull) + 8 tiles of drift margin
function weatherFieldForClient(env, cx = null, cy = null) {
  const snap = getWeatherFieldSnapshot(cx, cy);
  // ⚠ NO CELLS IS STILL A FIELD. A clear day can seed none, and null there told the canopy nothing about
  // the sky, so it fell back to the weather word and kept yesterday's cells.
  if (!snap || !snap.bounds || !snap.systems) return null;
  const falling = env.currentPrecip && env.currentPrecip !== 'none';
  // Prevailing wind as the compass bearing the cells drift TOWARD (renderer convention: 0 = -y
  // north, 90 = +x east), so the HUD wind arrow + flight turbulence share the drift's own wind.
  const wind = getDayWind();
  return {
    tick: 30,   // advectField() steps once per 30s environment tick; vx/vy are grid units per tick
    bounds: snap.bounds, wind,
    // The viewer's own floor (the region's dryness applied), which the canopy draws as cloud.
    baseCloud: +(snap.floorAt ?? snap.baseCloud ?? 0).toFixed(3),
    falling: !!falling,
    precipScale: snap.precipScale ?? 1,
    // Rounded on the way out: a full float is 17 digits of a tile position the renderer reads at
    // sprite resolution and re-seats from every push. 2dp on a tile, 4dp on a per-30s-tick
    // velocity, and the list is ~45% smaller for a difference nothing downstream can resolve.
    cells: snap.systems
      .filter(s => cx == null || cy == null || Math.hypot(cx - s.x, cy - s.y) < s.radius + CLIENT_CELL_RANGE)
      .map(s => ({
        x: +s.x.toFixed(2), y: +s.y.toFixed(2), r: +s.radius.toFixed(2),
        vx: +s.vx.toFixed(4), vy: +s.vy.toFixed(4),
        type: s.type, intensity: +s.intensity.toFixed(3), precip: s.precipType,
      })),
  };
}

export function pushHud(live) {
  const payload = gaugePayload(live);
  const walkable = isWalkableCabin(live);
  // Cabin-audio extras, computed ONCE per push rather than per occupant. `spool` is an edge, so it
  // has to be latched here — read it inside the occupant loop and the second passenger would miss it.
  const engOn = !!live.row.engine_on;
  const spool = (live._audEngPrev === undefined || live._audEngPrev === engOn) ? null : (engOn ? 'up' : 'down');
  live._audEngPrev = engOn;
  const rpmNow = engOn ? Math.max(0.16, (live.row.throttle || 0) / 100) : 0;   // idle floor: a running engine is never at zero
  // Airborne edges → the one-shots a passenger actually notices: wheels leaving, and wheels ARRIVING.
  // Both also open a ROLL WINDOW, because the crew autopilot flips airborne in a single tick with no
  // rollout of its own — without a window there is no ground-roll phase at all for it to voice, and
  // the take-off/landing would be silent apart from the thump.
  const air = !!live.row.airborne;
  let thump = null;
  if (live._audAirPrev !== undefined && live._audAirPrev !== air) {
    thump = air ? 'liftoff' : 'touchdown';
    live._audRollUntil = Date.now() + (air ? 3200 : 5200);   // she rolls a little longer on arrival than departure
  }
  live._audAirPrev = air;
  // Ground-roll intensity: real while the window is open (decaying, so she slows down instead of
  // stopping dead), otherwise just a taxi proxy off the throttle.
  const rollLeft = Math.max(0, (live._audRollUntil || 0) - Date.now());
  const rollSpd = rollLeft > 0 ? Math.round(12 + 48 * (rollLeft / 5200)) : Math.round((live.row.throttle || 0) * 0.4);
  for (const pid of live.occupants) {
    const p = getLivePlayer(pid);
    if (!p) continue;
    // Text-only travel (textmode.js): this rider asked not to be shown the graphical
    // cabin at all, so send them NOTHING here — not the HUD, not even the audio feed.
    // Latched at board time, so this stays a sync property read on the tick path. An
    // explicitly opened `window` outranks it: asking to look out is asking for the view.
    if (p.textTravel && !p.cabinWindowOpen) continue;
    // ⚠ Never the pilot of a continuous craft: they fly the client sim (or the text cockpit),
    // fed by pushContext. This payload is the banded pilot HUD, and every airframe is
    // continuous now; sent to a pilot whose sim had closed, it mounted the ancient cockpit
    // over the flight. `seat`, not `live.pilotId`, since a charter's NPC pilot leaves that null.
    if (p.seat === 'pilot' && isContinuous(live)) continue;
    // Walkable cabin: an occupant walking the interior rooms is in a real MUD room, not
    // on the cockpit-window HUD — don't clobber it. But once they open the WINDOW overlay
    // (cabinWindowOpen) it IS fed the live view here. Non-cabin occupants (a seated pilot)
    // always get the HUD.
    if (walkable && isCabinZone(getZone(p.current_zone), live) && !p.cabinWindowOpen) {
      // No HUD — but they should still HEAR the engines around them (throttle-reactive):
      // a slim audio-only feed the client drives through the same engine-audio loops the
      // window overlay uses, without mounting a panel. Stopped by the cockpit_close that
      // landing/disembark already sends.
      sendToPlayer(pid, { type: 'cabin_audio', audio: {
        airborne: payload.airborne, engineOn: payload.engineOn, class: payload.class,
        throttle: payload.throttle, spd: payload.spd, engines: payload.engines, bandIndex: payload.bandIndex,
        // `continuous` is load-bearing, not decoration: without it the client falls through to the
        // static crossfaded LOOP path (the deck-craft one) instead of the parametric FlightEngine —
        // so the cabin got a generic drone with none of the per-class voicing, none of the
        // rpm/load response, and none of the cabin muffling, which lives in the synth path only.
        // onGround stays honest (it drives the wind model), but the roll window keeps the tyre
        // rumble alive across the moment of rotation/touchdown so the gear noise doesn't cut dead
        // on the exact tick the wheels leave or meet the tarmac.
        continuous: isContinuous(live), rpm: rpmNow,
        onGround: !live.row.airborne || rollLeft > 0, groundSpeed: rollSpd, thump,
        // Engine start/stop is a one-shot the cabin never used to get, so a crew spinning her up
        // simply faded in. `spool` fires the same start-up/shut-down arc the pilot hears.
        spool,
      } });
      continue;
    }
    sendToPlayer(pid, { type: 'cockpit_update', state: { ...payload, seat: p.cabinWindowOpen ? 'passenger' : p.seat } });
  }
}
// Feed ONE occupant the through-hull window view (the passenger cockpit_update the client
// mounts as the cabin-window overlay). The `window` verb calls this on open; pushHud then
// keeps it live each tick while cabinWindowOpen is set.
export function pushWindowTo(live, player) {
  sendToPlayer(player.id, { type: 'cockpit_update', state: { ...gaugePayload(live), seat: 'passenger' } });
}
// The authoritative stall read for reconcile: the client's own stall flag OR the unambiguous
// slow-nose-up-sinking signature. Pure + exported so the regress suite can pin the envelope.
// LENIENT by design — the thresholds sit well below any airframe's flapped stall speed and
// require a real nose-up AND a real sink, so an honest slow approach, or a pilot already
// recovering (nose down), is never flagged; it only catches a client reporting "not stalled"
// while plainly parked in the stall regime, so the flightTick consequences can't be dodged.
// cruise_speed is the only speed anchor the server carries per type; 0.35× it is sub-stall for all.
export function stalledState(type, d) {
  if (d.stalled) return true;
  if (!d.airborne || d.onGround) return false;
  const ias = Math.max(0, d.ias || 0), pitch = Number.isFinite(d.pitch) ? d.pitch : 0;
  return ias < (type?.cruise_speed || 80) * 0.35 && pitch > 3 && (d.vs || 0) < -400;
}

// ── Engine-off climb bound (thermals) ─────────────────────────────────────────
// With the throttle closed or the tanks dry, an aircraft has exactly two ways up: trading
// airspeed for height (a zoom) and rising air (client/shared/thermals.js). This caps a
// reported climb at the sum of the two, so a modified client cannot claim thermals that are
// not there. LENIENT by design: lift is the strongest the field could give within two column
// radii (×1.3), plus 150 ft/min and 15 ft of slack per report, so an honest pilot working a
// real thermal is never snapped. Powered climb is not checked here.
// ⚠ COST: only runs for an unpowered airborne craft, and is nine in-memory surfaceAt lookups
// plus arithmetic per reconcile. No query, no stored state beyond one object on `live`.
function thermalHeat(x, y) {
  const z = surfaceAt(x, y);
  return z ? heatOfCell({ biome: biomeOf(z), road: isRoadCell(z), bt: z.flags?.building_type }) : 0;
}
export function thermalSky() {
  try {
    const env = getEnvironmentState();
    return { hour: env.minutes != null ? env.minutes / 60 : env.hour, weather: skyWeatherToken(env), wind: env.windKph || 0 };
  } catch { return null; }
}
const FT_S_PER_KT = KT_MS / FT_M, G_FT = 32.17;
export function boundUnpoweredClimb(live, alt, vs, ias, onGround, now = Date.now(), sky = null) {
  const a = live.row;
  const unpowered = (a.throttle ?? 0) <= 5 || (a.fuel ?? 1) <= 0;
  if (!a.airborne || onGround || !unpowered) { delete live._glideChk; return { alt, vs }; }
  // A reported airspeed is capped at what the type can plausibly carry, so a client cannot
  // bank zoom credit by claiming a speed it never had.
  const vMax = (live.type?.cruise_speed || 120) * 1.6;
  const iasC = Math.min(ias, vMax);
  const prev = live._glideChk;
  if (prev && now > prev.t && now - prev.t < 3000) {
    const dt = (now - prev.t) / 1000;
    const v1 = prev.ias * FT_S_PER_KT, v2 = iasC * FT_S_PER_KT;
    const zoom = Math.max(0, (v1 * v1 - v2 * v2) / (2 * G_FT));
    const lift = thermalLiftMax(live.fx ?? a.grid_x, live.fy ?? a.grid_y, prev.alt, now, sky || thermalSky(), thermalHeat);
    const rate = lift * 1.3 + 150;   // ft/min
    const allow = prev.alt + zoom + rate * dt / 60 + 15;
    if (alt > allow) alt = allow;
    if (vs > rate && zoom <= 0) vs = rate;
  }
  live._glideChk = { t: now, alt, ias: iasC };
  return { alt, vs };
}

// ── Continuous-flight reconcile (client sim → authoritative server state) ─────
// The client runs the physics at 60fps and reports state; the server clamps it to
// a sane envelope (anti-cheat) and writes it into the live row so every consequence
// system reads current position / heading / throttle / band. The client owns
// attitude + airspeed (feel); the server owns fuel and the world below.
export function reconcile(live, d) {
  const a = live.row, b = bounds();
  const cl = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
  live.fx = cl(d.gx, b.minx, b.maxx); live.fy = cl(d.gy, b.miny, b.maxy);
  a.grid_x = Math.round(live.fx); a.grid_y = Math.round(live.fy);
  // TAXIING MOVES THE PLANE. On the wheels (not airborne) the tile under her IS where she's
  // parked — so rolling from the strip up to the hangar apron re-files her there, and a
  // shutdown/disembark puts her (and you) at the tile you actually taxied to. Confined to
  // airfield tiles: a taxi never re-parks her onto the grass or a neighbouring street cell.
  if (!a.airborne && a.parked_zone_id) {
    const under = surfaceAt(a.grid_x, a.grid_y);
    if (under?.flags?.airfield_id && under.id !== a.parked_zone_id) a.parked_zone_id = under.id;
  }
  a.heading = String(((Math.round(d.hdg) % 360) + 360) % 360);
  a.throttle = cl(Math.round(d.thr), 0, 100);
  let alt = Math.max(0, d.alt || 0), vs = d.vs || 0;
  // Damage-aware envelope: a craft that's shed a wing can't be flown straight-and-level by
  // a modified client — it can hold height or lose it, never climb. Deliberately LOOSE
  // (reject "flying like nothing happened", not a physics re-sim), so a legit pilot fighting
  // the controls on the way down is never false-snapped. Tightening these is a pure tuning pass.
  if (a.airborne && anyWingLost(a)) {
    const prevAlt = live.cont?.altitude ?? alt;
    if (alt > prevAlt) alt = prevAlt;   // no net climb on one wing
    if (vs > 0) vs = 0;
  }
  const ias = Math.max(0, d.ias || 0), pitch = Number.isFinite(d.pitch) ? d.pitch : 0;
  ({ alt, vs } = boundUnpoweredClimb(live, alt, vs, ias, !!d.onGround));
  a.altitude_band = bandFromAltitude(alt, d.onGround);
  live.cont = { altitude: alt, airspeed: ias, vs,
    bank: Number.isFinite(d.bank) ? d.bank : 0, pitch,
    onGround: !!d.onGround,
    // Trust the client's stall flag for feel, but the unambiguous slow/nose-up/sinking signature
    // reads as stalled whatever a modified client claims (lenient anti-spoof; see stalledState).
    stalled: stalledState(live.type, { airborne: a.airborne, ias, pitch, vs, onGround: d.onGround, stalled: d.stalled }) };
}

// The world context pushed back to the client sim each server tick: authoritative
// fuel, the surface/obstacle window, sky/weather, and any warning.
export function contextPayload(live) {
  const a = live.row, eff = effStats(live), cap = eff.fuelCap || 1;
  // Grounded at a field, the "surface" readout should read as the airfield you're
  // sitting at, not whatever zone the grid rounds to — a landing/taxi roll-out can
  // drift the float position (live.fx/fy → rounded grid_x/grid_y) a tile or two off
  // the ramp's exact cell before it settles, coincidentally landing on a neighboring
  // zone's tile (e.g. reporting "Aid Station" while still physically on the strip).
  // parked_zone_id is the actual field you're at while grounded (null mid-flight —
  // takeoff clears it, parkAt sets it on landing), so it's the authoritative answer.
  const groundedField = !a.airborne && a.parked_zone_id ? getZone(a.parked_zone_id) : null;
  // ⚠ THE OVERLAY FOR ANYTHING THE PILOT LOOKS AT; `surfaceAt` FOR ANYTHING THAT DECIDES SOMETHING.
  // The window, the overflight readout and the biome below are what the canopy shows, and a pilot
  // crossing a highway must see the highway. `onField`, the minimap zone graph and every landing
  // path stay on placed ground — a synthesised road tile is not somewhere you may put an aircraft
  // down, and it carries no zone id anything else could resolve. See registerCellOverlay.
  const cellAt = renderCells();
  const surfaceZone = groundedField?.flags?.airfield_id ? groundedField : cellAt(a.grid_x, a.grid_y);
  return {
    type: 'flight_ctx',
    fuel: Math.round(a.fuel), fuelCap: Math.round(cap), fuelPct: Math.max(0, Math.round(a.fuel / cap * 100)),
    map: mapWindow(a, FLIGHT_RADIUS, cellAt), mapX: a.grid_x, mapY: a.grid_y, skyline: skylineNear(a.grid_x, a.grid_y), sky: skyState(a.grid_x, a.grid_y),   // window centre → client keeps map+centre paired (no recenter pop)
    // The highway past the edge of that window, as geometry rather than as cells — see
    // registerFarRoads. Airborne only: on the deck the window already covers everything the
    // canopy can see past the nose, and the airport scene does not draw a floor to put it on.
    roads: a.airborne ? farRoadsNear(a.grid_x, a.grid_y, FAR_ROAD_R) : null,
    // Everyone standing on the surface grid inside the same window, so a low pass shows the
    // street population rather than an empty city. Absolute tile coords, paired with mapX/mapY
    // exactly as `map` is. No exclusion list is needed here: this payload goes to every occupant
    // of the aircraft, and an occupant is `posture: 'flying'`, which streetActors already drops.
    actors: streetActors(a.grid_x, a.grid_y, FLIGHT_RADIUS),
    // Overflight readout: the real place under the craft — a named building wins over the
    // raw tile name, so you read "Embassy Hotel & Bar", not the street cell it sits on.
    surface: airfieldOf(surfaceZone)?.name || surfaceZone?.flags?.building_name || surfaceZone?.name || 'open air',
    biomeBelow: districtBiome(cellAt(a.grid_x, a.grid_y)),
    minimap: (() => { const b = surfaceAt(a.grid_x, a.grid_y); return b ? getMinimapData(b.id, 3) : null; })(),
    fields: nearbyFields(a.grid_x, a.grid_y),   // airport bearing tags for the heading tape
    landmarks: nearbyLandmarks(a.grid_x, a.grid_y),   // named buildings you can lock the target guide onto
    regions: nearbyRegions(a.grid_x, a.grid_y),   // spatial world-map places (Coldwater Basin…) you can lock the guide onto
    waypoint: waypointFor(live),   // the pilot's own tile designation from the tablet map (null = none set)
    onField: !!surfaceAt(a.grid_x, a.grid_y)?.flags?.airfield_id,   // rolled onto a real airfield tile → auto-park + hangar on stop
    onYacht: !!yachtFieldNear(a.grid_x, a.grid_y),   // a VTOL set down alongside the Echelon → auto-land on her helipad
    cargo: a.custom_data?.cargoWeight || 0,     // current hold weight (drives the cockpit jettison bind)
    engines: live.type.engines || 1, seats: live.type.seats || 1, occupants: seatList(live),   // gauge count + cabin readout
    // The server's own engine state, so the panel's temp gauge and overheat lamp read what the
    // fire hazard reads (hazards.js), not a figure the client made up from rpm.
    flameout: !!live.flameout,   // choked on volcanic ash (volcano.js)
    warn: a.fuel <= 0 ? 'STARVATION' : live.flameout ? 'FLAMEOUT' : live.hazard ? live.hazard.type : a.engine_temp >= 145 ? 'OVERHEAT'
      : a.fuel <= cap * BINGO_FRAC ? 'BINGO' : a.engine_temp >= 130 ? 'HOT' : null,
    temp: Math.round(a.engine_temp), coolant: live.coolant ?? 2,
    aa: live.aaThreat || null,                  // AA engagement-envelope telegraph (set by combat.tickCombat)
    hull: Math.max(0, Math.round((1 - (a.damage || 0)) * 100)),   // for the cockpit hull readout / battle damage
    feetGone: !!a.custom_data?.feetGone,        // the Drake's feet snapped off on the water (drake-water.js); cleared by repair
    surfaces: surfacesWire(a),                  // sheared structural surfaces (null when intact) → live breakup model + asymmetric physics
    msl: mslAmmo(live),                         // missiles left on the rails (ammo pips)
    bombs: bombLoad(live) ? bombAmmo(live) : 0, // bombs left on the rack (0 = not a bomber)
    bombCap: bombLoad(live),                    // authored rack size, for the pip row
    checkride: live.checkride?.clientView || null,   // guided-checkride instruction toast + ring gates (null = not on a checkride)
  };
}
// Who's in each seat, padded to the airframe's seat count: index 0 = the pilot, the rest
// passengers in boarding order (null = empty). Feeds the cockpit's cabin-occupancy readout.
export function seatList(live) {
  const seats = Math.max(1, live.type.seats || 1);
  const out = new Array(seats).fill(null);
  let next = 1;
  for (const pid of live.occupants) {
    const p = getLivePlayer(pid); if (!p) continue;
    const name = String(p.handle || p.name || p.username || '???').slice(0, 16);
    if (p.seat === 'pilot') out[0] = { role: 'pilot', name };
    else if (next < seats) out[next++] = { role: 'pax', name };
  }
  return out;
}
// The 73×73 map window, the far road lines and the skyline are most of a flight_ctx, and the
// flight tick sends one every 3 s whether the craft is cruising or parked with the engine
// running. Each occupant gets them again only when their copy could be wrong: the craft has
// moved CTX_MAP_STEP tiles from where that occupant was last sent them (36 each way, so 28
// still lie ahead), it took off or landed, or CTX_MAP_REFRESH_MS has passed. Tracked per
// occupant, so somebody who boards mid-flight gets the full window on their first push. The
// cockpit keeps what it has when a key is absent (cockpit.js flightSimContext). Fields,
// landmarks and regions carry live bearings and still ride every push.
const CTX_MAP_STEP = 8;
const CTX_MAP_REFRESH_MS = 15_000;
export function pushContext(live) {
  const payload = contextPayload(live);
  const a = live.row, now = Date.now(), air = !!a.airborne;
  const sent = live._ctxMapSent || (live._ctxMapSent = new Map());   // pid → { x, y, at, air }
  let lean = null;
  // A text-mode occupant (rider or pilot) has no panel mounted for this to feed, so
  // sending it is pure waste at best and would re-open the 3D layer at worst. Both
  // latches are set at board time — see textmode.js / textpilot.js.
  for (const pid of live.occupants) {
    const p = getLivePlayer(pid);
    if (!p || ((p.textTravel || p.textPilot) && !p.cabinWindowOpen)) continue;
    const was = sent.get(pid);
    const fresh = !was || was.air !== air || now - was.at >= CTX_MAP_REFRESH_MS
      || Math.abs(a.grid_x - was.x) >= CTX_MAP_STEP || Math.abs(a.grid_y - was.y) >= CTX_MAP_STEP;
    if (fresh) {
      sent.set(pid, { x: a.grid_x, y: a.grid_y, at: now, air });
      sendToPlayer(pid, payload);
    } else {
      if (!lean) { lean = { ...payload }; delete lean.map; delete lean.mapX; delete lean.mapY; delete lean.roads; delete lean.skyline; }
      sendToPlayer(pid, lean);
    }
  }
  for (const pid of sent.keys()) if (!live.occupants.has(pid)) sent.delete(pid);
}

// One airborne craft as another pilot's radar/windshield sees it: world position
// (sub-tile float for smooth tracking), altitude/heading/speed for client-side
// dead-reckoning between relays, hull, and a short tail readout. Built fresh each relay.
// The Merlin's underglow, '#rrggbb' or null (the 'underglow' verb sets it; merlin-menu.js LIGHTS page).
export const underglowOf = (a) => { const h = a?.custom_data?.underglow; return typeof h === 'string' && /^#[0-9a-f]{6}$/i.test(h) ? h.toLowerCase() : null; };
export function airContact(live) {
  const a = live.row;
  const lv = normalizeLivery(a.custom_data, aircraftLiveryModel(live.type?.class, live.type?.hardpoints));   // paint the viewer renders the bogey in
  return {
    id: a.id,
    livery: { ...contactPaint(lv), underglow: underglowOf(a) },
    x: live.fx ?? a.grid_x ?? 0,
    y: live.fy ?? a.grid_y ?? 0,
    alt: Math.max(0, Math.round(live.cont?.altitude ?? 0)),
    hdg: toDeg(a.heading),
    ias: Math.max(0, Math.round(live.cont?.airspeed ?? 0)),
    bank: Math.round(live.cont?.bank ?? 0),      // attitude → viewers render true orientation
    pitch: Math.round(live.cont?.pitch ?? 0),
    vs: Math.round(live.cont?.vs ?? 0),
    band: a.altitude_band,
    onGround: !a.airborne,   // rolling/taxiing on the deck → viewers pin its gear to the ground (z=0), not eye-level
    hullPct: Math.max(0, Math.round((1 - (a.damage || 0)) * 100)),
    surfaces: surfacesWire(a),   // sheared surfaces → spectators render the cripple too, not a pristine bogey
    reg: String(a.name || live.type?.name || '???').toUpperCase().slice(0, 8),
    cls: live.type?.class || 'prop',
    armed: (live.type?.hardpoints || 0) > 0,   // an armed heli renders the attack-heli mesh (stub wings, pods, chin gun)
    firing: (live.firingUntil || 0) > Date.now(),   // guns hot right now → viewers draw its tracers
    // A Drake's shape (flightsync tail): viewers draw it with its wings, rotor and ramp where they are.
    // Paddling is a stroke, not a pose, so viewers get its phase off the wall clock at relay time.
    ...(live.shape ? { anim: { wings: live.shape.wings, rotorFold: live.shape.rotorFold, ramp: live.shape.ramp, ski: live.shape.ski || 0, skid: live.shape.skid || 0,
      feetGone: live.row.custom_data?.feetGone ? 1 : 0,
      }, gear: live.shape.gear } : null),
    // A hover bike's rider, as they're dressed (index.js sendFlightSim), so viewers seat them, not a stand-in.
    ...(live._rider ? { rider: live._rider } : null),
  };
}

// A craft rolling under power on the ground — taxiing, on its takeoff roll, or on a landing
// rollout — is a moving contact other pilots should SEE, even though it isn't airborne yet.
// Gated on engine-on + actually moving so a parked, idling craft doesn't clutter the traffic
// picture. Position is the reconciled-authoritative one (same as every airborne contact), so
// this stays inside the client-sim + server-reconcile law — no server-side physics.
export const GROUND_CONTACT_MIN_KT = 5;
export function isGroundRolling(live) {
  return !!live && !live.row.airborne && !live.row.is_wreck
    && !!live.row.engine_on && (live.cont?.airspeed ?? 0) >= GROUND_CONTACT_MIN_KT;
}

// Airborne (or ground-rolling) craft near an arbitrary tile (the Echelon), as airContacts — so the
// Helm chase view can paint planes passing over the Basin with the SAME 3D models the flight sim
// draws out its canopy.
export function aircraftNearCoord(x, y, range = 26) {
  const cheb = (ax, ay, bx, by) => Math.max(Math.abs(ax - bx), Math.abs(ay - by));
  const out = [];
  for (const other of liveAircraft.values()) {
    if (other.row?.is_wreck) continue;
    const flying = other.row?.airborne && !other.cont?.onGround;
    if (!flying && !isGroundRolling(other)) continue;
    if (cheb(x, y, other.row.grid_x ?? 0, other.row.grid_y ?? 0) > range) continue;
    out.push(airContact(other));
  }
  return out;
}

// ── EVERYTHING MOVING NEAR A TILE, FOR ANY VIEW ──────────────────────────────
// The aircraft above, plus whatever else answers `vehicle.contacts` (boats, trucks), in the one
// contact shape every GLASS view draws. The cockpit asked the hook and nobody else did, so a truck
// driver saw aircraft and nothing on the road, a boat saw nothing on the water, and somebody on
// foot saw nothing moving at all. `selfId` is the asker's own contact id (`truck_<pid>`,
// `boat_<pid>`, an aircraft id), dropped so a vehicle is not drawn on top of itself.
// ⚠ SYNC: every contributor answers out of its own RAM map (see the hook's row in docs/server.md),
// so the cab and the boat can ask on their own push paths, which have no await.
// On the ground or just over it, inside a cloak you're outside (server/engine/veil.js). Higher up she's over the top of it.
const VEIL_TOP_FT = 140;
const lowAndVeiled = (c, x, y) => (c.onGround || !(c.alt > VEIL_TOP_FT)) && Number.isFinite(c.x) && Number.isFinite(c.y) && veiled(c.x, c.y, x, y);
export function worldContactsNear(x, y, range = 26, selfId = null) {
  const out = aircraftNearCoord(x, y, range);
  // `gatherHookSync` has already flattened each contributor's list into one list of contacts.
  for (const c of gatherHookSync('vehicle.contacts', x, y, range)) if (c && c.id != null) out.push(c);
  return out.filter((c) => c && (selfId == null || c.id !== selfId) && !lowAndVeiled(c, x, y));
}

// ── A VEHICLE LEFT ON THE STREET, FOR THE VIEW ON FOOT ──────────────────────
// The open-tile index (vehicle-access.js) knows what's parked where, and each hover craft's entry says where she stands
// (access.js indexAircraft `at`), so this is RAM only. Each is a contact standing still with nobody on her (`empty`,
// which windshield.js openHullCrews leaves riderless), with `board`, the typed verb that climbs in, when this viewer
// may: her owner, or anybody when she's unlocked (the server still decides, cmdBoard). Planes on a ramp aren't drawn,
// only what you'd park in a street, or one somebody's climbed out of there. A truck, a racer or a boat is drawn once its
// driver has got out, till the server restarts: where it stands to the metre is RAM only. Not part of worldContactsNear, so no cockpit counts a parked bike as traffic.
export function parkedCraftNear(x, y, range, pid = null) {
  const out = [];
  // (one on a roof pad is the pad's, below: her own record has no height, and would stand her in the street under it too)
  const onPad = (v) => openPads().some((p) => String(standAt(p.room.id)?.id) === String(v.id) || Math.hypot(v.at.x - p.at.x, v.at.y - p.at.y) * TILE_M < p.r + 2);
  for (const v of parkedNear(x, y, range)) {
    if (v.at && veiled(v.at.x, v.at.y, x, y)) continue;
    const at = v.at, board = v.ownerId === pid || !v.locked ? v.cmd : null;
    // A truck, a racer or a boat, as it looked when its driver got out (vehicle-access.js `seen`), standing still
    if (v.seen) {
      out.push({ ...v.seen, id: v.kind + '_' + v.id, x: at.x, y: at.y, hdg: toDeg(at.hdg), ias: 0, power: 0, rich: 0, bang: 0, nitroOn: false, wake: 0, heads: false, braking: false,
        ...(v.seen.podracer ? { podracer: { ...v.seen.podracer, thr: 0 } } : null), firing: false, empty: true, parked: true, ...(board ? { board } : null) });
      continue;
    }
    // Any other aircraft only where somebody's climbed out of her on a street (`left`): the ones on a field are the field's
    if (v.kind !== 'aircraft' || !(isHoverCraft(at.cls) || at.left) || onPad(v)) continue;
    const live = liveAircraft.get(v.id);
    if (live && (live.row.airborne || live.occupants?.size)) continue;   // somebody's on her: she's a contact of her own
    const lv = live ? null : normalizeLivery(at.cd || {}, aircraftLiveryModel(at.cls, 0));
    const c = live ? airContact(live) : { id: v.id, reg: String(v.name || '').toUpperCase().slice(0, 8), cls: at.cls,
      livery: contactPaint(lv), hullPct: 100 };
    out.push({ ...c, x: at.x, y: at.y, hdg: toDeg(at.hdg), alt: 0, ias: 0, bank: 0, pitch: 0, vs: 0, band: 'ground', onGround: true,
      firing: false, rider: undefined, empty: true, parked: true,
      ...(v.ownerId === pid || !v.locked ? { board: `embark ${v.id}` } : null) });
  }
  // and whoever's stands on a roof pad, as its room has her (vehicle-stand.js): `pad`, how wide its lift opens, is how the
  // client knows to stand her up on the roof (glass/pad-lifts.js)
  for (const p of openPads()) {
    if (Math.max(Math.abs(p.at.x - x), Math.abs(p.at.y - y)) > range) continue;
    const S = standAt(p.room.id);
    if (!S || S.down || S.kind !== 'aircraft') continue;
    out.push({ ...standContact(S), x: p.at.x, y: p.at.y, hdg: padHeading(p.field, p.room), alt: 0, ias: 0, bank: 0, pitch: 0, vs: 0, band: 'ground', onGround: true, firing: false, empty: true, parked: true, pad: p.r });
  }
  return out;
}
// what a contact says of an aircraft out on a stand
export const standContact = (S) => ({ id: S.id, reg: String(S.name || '').toUpperCase().slice(0, 8), cls: S.look?.cls, armed: !!S.look?.armed, livery: contactPaint(S.look?.livery), hullPct: 100 });

export function closeHud(pid) { sendToPlayer(pid, { type: 'cockpit_close' }); }
export function out(pid, message) { sendToPlayer(pid, { type: 'output', message }); }
export function toOccupants(live, message) { for (const pid of live.occupants) out(pid, message); }

// ── THE AVIONICS, AND WHAT AN EMP PULSE DOES TO THEM ─────────────────────────
//
// One timestamp on the live aircraft. Three things follow from it being here
// rather than in `live.hazard`, where it lived until an ion storm turned out to
// grant several minutes of fire immunity (see the note in hazards.js):
//
//  • THE SLOT STAYS FREE, so dark panels and an engine fire can happen at once.
//  • IT IS SELF-CLEARING WITHOUT A TICK. A parked aircraft does not run the
//    flight tick, so a countdown in ticks would leave a craft that was caught on
//    the ramp dark until somebody took off in it. A timestamp is true whether
//    anything is looking, and the "panels come back" line rides a timeout — the
//    same arrangement the chrome blackout uses, for the same reason.
//  • THE ENGINE IS UNTOUCHED, deliberately and permanently. A magneto needs no
//    bus. What dies is the instruments, the radio and the nav — everything that
//    was listening to something. `F.powered` on the client already reads
//    `avionicsOut`, so the lamps and the backlight go with them.
export function avionicsDead(live) { return Date.now() < (live?.empUntil || 0); }

// Called by the weather plugin's pulse loop, through `vehicle.crewed` below.
export function knockOutAvionics(live, until) {
  if (!live || until <= Date.now()) return;
  const already = avionicsDead(live);
  live.empUntil = Math.max(live.empUntil || 0, until);
  if (!already) {
    toOccupants(live, '<span class="text-red">⚡ Every panel in the cockpit dies at once. Gauges, radio, nav: black. The engine runs on, which is the only reason this is survivable. You\'re flying this thing by eye and by feel.</span>');
  }
  clearTimeout(live._empTimer);
  live._empTimer = setTimeout(() => {
    if (avionicsDead(live)) return;            // a later pulse owns it now
    live.empUntil = 0;
    toOccupants(live, '<span class="text-cyan">The panels flicker, stutter, and come back one by one. You have instruments again.</span>');
  }, live.empUntil - Date.now() + 250);
  live._empTimer.unref?.();
}

// Where every CREWED aircraft is, so a pulse can land near one and knock it out.
//
// ⚠ OCCUPANTS, NOT AIRBORNE. A pulse that rolls over a field should take the
// panels of the machine sitting on it with somebody in the seat, exactly as it
// takes the lights of the hangar behind it — and an aircraft with nobody aboard
// has no HUD to blank and nobody to tell, so it is left alone rather than
// silently carrying a dead clock somebody inherits when they climb in.
export function crewedAircraft() {
  const out = [];
  for (const live of liveAircraft.values()) {
    if (!live.occupants.size) continue;
    const a = live.row;
    if (a?.grid_x == null || a?.grid_y == null) continue;
    out.push({
      mapId: 'map_world', x: a.grid_x, y: a.grid_y,
      knockOut: (until) => knockOutAvionics(live, until),
    });
  }
  return out;
}

// ── Walkable aircraft cabins ──────────────────────────────────────────────────
// A craft type whose interior is authored as coordinate-free MUD rooms
// (content/zones/zone_<type>_*, map_aircraft_<type>) that occupants WALK on foot
// instead of riding the synthesized cabin-window HUD. Per-aircraft privacy comes
// free from the in-memory occupant Set (who you see is scoped to your aircraft), so
// two owners share the one authored shell with no runtime zone rows. Design +
// roadmap: docs/proposals/leviathan-flying-base.md.
export const WALKABLE_CABINS = new Set(['leviathan']);
export function cabinTypeOf(live) {
  const t = live?.type?.id?.replace(/^ac_/, '');
  return t && WALKABLE_CABINS.has(t) ? t : null;
}
export function isWalkableCabin(live) { return !!cabinTypeOf(live); }
// The room a boarder arrives in (mirrors the cabin map's entry_zone_id).
export function cabinEntryZone(live) {
  const t = cabinTypeOf(live);
  return t ? getZone(`zone_${t}_cabin`) : null;
}
// Is this zone an interior room of THIS live aircraft's cabin? All instances of a
// type share the one authored shell, so the aircraft_cabin flag (= the type) matches.
export function isCabinZone(zone, live) {
  const t = cabinTypeOf(live);
  return !!(t && zone?.flags?.aircraft_cabin === t);
}
// Render the player's current room to their client — the same `look` payload the
// move/look commands ship — so a boarding passenger drops straight into the cabin.
export async function lookPayload(player) {
  const zone = getZone(player.current_zone);
  if (!zone) return null;
  return { type: 'look', message: await describeZone(zone, player), zone: zone.id, minimap: getMinimapData(zone.id, 8, player) };
}
// Seat a boarder inside the walkable cabin: move them into the entry room on foot
// (no posture-freeze — they walk it) and hand back the room render. The move gate
// keeps world exits sealed while airborne; egress is via `disembark` (detach below).
export async function boardCabin(player, live) {
  const entry = cabinEntryZone(live);
  if (!entry) return null;
  const from = player.current_zone;
  if (from) removePlayerFromZone(player.id, from);
  player.current_zone = entry.id;
  addPlayerToZone(player.id, entry.id);
  setPosture(player, 'standing');
  emit('zone.entered', { actor: player, zone: entry.id, from });
  return await lookPayload(player);
}

// ── Attach / detach ───────────────────────────────────────────────────────────
// textpilot.js registers its teardown here at load (see the cycle note in `detach`).
let _clearTextPilot = null;
export function registerTextPilotTeardown(fn) { _clearTextPilot = fn; }

export function detach(player, { restore = true } = {}) {
  const live = player.aircraftId ? liveAircraft.get(player.aircraftId) : null;
  // Walkable cabin: step the occupant out of the interior room onto the aircraft's
  // current ground (its parked ramp). Airborne egress is impossible — the move gate
  // seals it — so a detach from a cabin zone means we're parked. Non-walkable
  // occupants are never in a cabin zone, so this is a no-op for every other craft.
  if (live && isCabinZone(getZone(player.current_zone), live)) {
    removePlayerFromZone(player.id, player.current_zone);
    const ground = getZone(live.row.parked_zone_id);
    if (ground) { player.current_zone = ground.id; addPlayerToZone(player.id, ground.id); }
  }
  if (live) {
    live.occupants.delete(player.id);
    if (live.pilotId === player.id) live.pilotId = null;
    // Your companions climb down with you — but only yours, and only onto ground
    // you're actually standing on (a parked craft; airborne egress can't reach here).
    if (!live.row.airborne) setDownCompanions(live, player.current_zone, { playerId: player.id });
  }
  if (player.posture === 'flying') forceStand(player, 'flight.detach');
  delete player.aircraftId;
  delete player.seat;
  delete player.cabinWindowOpen;
  delete player.textTravel;
  // Text piloting is per-AIRCRAFT state (the physics sim lives on `live`), so it has
  // to be torn down with the seat, not just the player. Cleared through a callback the
  // plugin injects rather than an import — state.js must not depend on textpilot.js,
  // which already imports it.
  if (player.textPilot) { delete player.textPilot; if (live) _clearTextPilot?.(live); }
  if (restore) closeHud(player.id);
  if (live) reap(live);
}

// ── Structural surfaces (battle damage) ───────────────────────────────────────
// A craft's structural surfaces that combat fire can shear clean off. Binary
// intact(1)/sheared(0) per surface for now — the map shape leaves room for graduated
// 0..1 health later without a data migration. Lives on custom_data.surfaces so it
// rides the existing persist (no schema change). Absent/empty ⇒ everything intact
// (back-compat for every existing row). These four map onto the render roles
// (wing+aileron+flap per side, stab/elevator = tail, fin/rudder = rudder) and onto
// distinct flight-physics effects (asymmetric roll/yaw/lift, pitch/yaw authority).
export const SURFACE_KEYS = ['leftWing', 'rightWing', 'tail', 'rudder'];
// A surface can only shear once the hull is deep in the red — early hits stay ordinary
// attrition; catastrophic loss is a late-fight drama beat, not a lucky one-shot.
export const SHEAR_HULL_THRESHOLD = 0.7;   // hull < 30%
const SHEAR_WEIGHTS = [['leftWing', 3], ['rightWing', 3], ['tail', 2], ['rudder', 1]];

// The surfaces map for the wire/render — but ONLY when something's actually gone, so
// an intact craft sends nothing and the client's "any surfaces present ⇒ cripple" test
// stays trivial. Returns null when nothing is sheared.
export function surfacesWire(a) {
  const s = a.custom_data?.surfaces;
  if (!s || typeof s !== 'object') return null;
  if (!SURFACE_KEYS.some(k => s[k] === 0)) return null;
  const out = {}; for (const k of SURFACE_KEYS) out[k] = s[k] === 0 ? 0 : 1;
  return out;
}
export function anyWingLost(a) {
  const s = a.custom_data?.surfaces;
  return !!s && (s.leftWing === 0 || s.rightWing === 0);
}
// Clear all battle damage to surfaces — called from the repair/rebuild paths alongside
// damage=0 (a field DIY patch can't reattach a wing, but a full hangar job can).
export function resetSurfaces(a) {
  if (a.custom_data?.surfaces) delete a.custom_data.surfaces;
  if (a.custom_data?.feetGone) delete a.custom_data.feetGone;   // a hangar job fits the Drake new feet
}
// Roll whether this hit shears a structural surface. Gated on the hull threshold, then a
// crit whose odds scale with the bite of the hit (a graze rarely tears metal off; a solid
// cannon burst or a missile often does). Mutates a.custom_data.surfaces and returns the
// sheared surface key (for feedback) or null. Wings are likelier to go than the tail feathers.
export function shearRoll(a, amount) {
  if ((a.damage || 0) < SHEAR_HULL_THRESHOLD) return null;
  if (Math.random() >= Math.min(0.8, 0.2 + amount * 1.8)) return null;
  const cd = a.custom_data || (a.custom_data = {});
  const surf = cd.surfaces || (cd.surfaces = {});
  const intact = SHEAR_WEIGHTS.filter(([k]) => surf[k] !== 0);
  if (!intact.length) return null;   // nothing left to lose
  const total = intact.reduce((s, [, w]) => s + w, 0);
  let r = Math.random() * total, pick = intact[0][0];
  for (const [k, w] of intact) { if ((r -= w) <= 0) { pick = k; break; } }
  surf[pick] = 0;
  return pick;
}

// ── Difficulty helpers (piloting checks + minigame board tuning) ──────────────
// A lost structural surface piles onto the piloting-check difficulty on top of the raw
// hull penalty — a one-winged bird is a nightmare to set down.
function surfacePenalty(a) {
  const s = a.custom_data?.surfaces; if (!s) return 0;
  return SURFACE_KEYS.reduce((n, k) => n + (s[k] === 0 ? 3 : 0), 0);
}
export function takeoffDifficulty(live) {
  return Math.round(4 + effStats(live).handling + (live.row.damage || 0) * 6 + surfacePenalty(live.row));
}
export function landDifficulty(live, emergency) {
  return Math.round(5 + effStats(live).handling + (live.row.damage || 0) * 6 + surfacePenalty(live.row) + (emergency ? 4 : 0));
}

// ── Bring a craft to rest at an airfield; restore occupants to the ground ──────
// `hold`: on an open pad, somebody in the 3-D view keeps their cockpit up; the caller hands them to the deck itself.
// `leaving`: the player climbing out, whose seat the caller closes with the view that comes after it. Closed here as well,
// it shut onto the text pane first, and the last frame held up over the change was a picture of that.
export async function parkAt(live, zoneId, { hold = false, leaving = null } = {}) {
  // Landing files her at a HANGAR, not wherever the rollout stopped: any airfield tile
  // resolves to the closest tile that has a walk-in hangar (hangarRampFor). That keeps the
  // craft and the office you climb out into on the same tile, so the "board from inside the
  // hangar office" contract below actually finds her. The Echelon's pad is exempt — she's a
  // moving field and must never snap to a shore hangar she happens to be moored near.
  const landed = getZone(zoneId);
  if (!landed?.flags?.yacht) zoneId = hangarRampFor(landed)?.id || zoneId;
  const z = getZone(zoneId);
  if (z) {
    const at = padSpot(z);
    live.row.grid_x = z.grid_x; live.row.grid_y = z.grid_y; live.fx = at.x; live.fy = at.y;
    // Face the craft down the runway it landed on, so it sits aligned with the strip
    // (and its next departure lines up with the real centreline tiles).
    const rw = runwayFor(z);
    if (rw) live.row.heading = String(rw.hdg);
  }
  live.row.airborne = 0;
  live.row.altitude_band = 'ground';
  live.row.throttle = 0;
  live.row.parked_zone_id = zoneId;
  live.row.weapons_hot = 0;
  live.row.engine_on = 0;
  live.starving = false; live.flameout = false; live.ashIn = 0; live._ashTicks = 0;
  live.hazard = null;
  live.aaThreat = null;
  live.aaWarned = false;
  live.msl = null;             // rearm the rails at the ramp
  live.lockTargetId = null;    // a parked craft holds no seeker lock
  live.inboundMsl = null;      // anything chasing it lost the plot on touchdown
  live.flaredUntil = 0;
  live.runup = false;
  live.engines = null;
  live.coldStart = 0;
  if (live.row.custom_data?.aloft) delete live.row.custom_data.aloft;   // down: nobody is flying her now (see `flightresume`)
  // The aircraft comes to rest on the ramp (parked_zone_id above, boardable from the
  // hangar), but you taxi it into the walk-in hangar to shut down and climb out — so
  // occupants disembark INSIDE the hangar office when the field has one (mirrors the
  // hangar-only embark), otherwise onto the ramp itself.
  const hangar = z?.flags?.hangar_interior_zone;
  const occZone = getZone(hangar) ? hangar : zoneId;
  const openPad = isOpenPad(getZone(occZone));
  for (const pid of live.occupants) {
    const p = getLivePlayer(pid);
    if (!p) continue;
    if (p.posture === 'flying') forceStand(p, 'flight.land');
    const from = p.current_zone;
    p.current_zone = occZone;
    getZone(occZone)?.players.add(pid);
    if (pid !== leaving && !(hold && openPad && !textMinigamesSync(p))) closeHud(pid);
    out(pid, openPad ? `<span class="text-dim">You're down on the ${getZone(occZone).name}. You cut the engine and climb out.</span>` : occZone === zoneId
      ? `<span class="text-dim">You're down at ${z?.name || 'the field'}.</span>`
      : `<span class="text-dim">You taxi into the hangar at ${z?.name || 'the field'}, cut the engine, and climb out.</span>`);
    // Setting foot on the ground is an arrival — fire the event so zone.entered
    // consumers (first-visit lore, and the Echelon's board check that smites an
    // uninvited pilot who set down on the yacht) run for a fly-in exactly as they
    // do for someone who walked in.
    emit('zone.entered', { actor: p, zone: occZone, from });
  }
  // WRITE THE LANDING THROUGH. The loop above moves everyone in RAM only, and nothing marks them
  // for the periodic position flush, so the row still named the room they boarded from. Any
  // restart (the dev server's --watch is a hard kill on Windows) then put a pilot who landed at
  // The Strip back in the Coldwater Regional tower. A landing is an arrival, like stepping into a
  // building, and cmdMove writes those through too. One write per landing, never per tick.
  const aboard = [...live.occupants].filter(pid => getLivePlayer(pid));
  if (aboard.length && !isTransientZone(occZone)) {
    await query('UPDATE players SET current_zone=$1 WHERE id = ANY($2)', [occZone, aboard])
      .catch(err => console.error(`[flight] landing position write failed: ${err.message}`));
  }
  // Anyone riding in the back (an escortee) gets out where the occupants do. This
  // is the arrival for them — see companions.js.
  setDownCompanions(live, occZone);
  // Parked: an owned craft's latch goes on (vehicle-access.js), and the open-tile index learns where
  // she stands. Rental stock and charters are left alone (access.js).
  if (isPrivateCraft(live.row)) live.row.custom_data = { ...(live.row.custom_data || {}), locked: true };
  await persist(live);
  indexAircraft(live.row, live.type?.name);
}

// Relocate every craft PARKED on a moving field (the Echelon) to the field's new tile, so a
// helicopter left on her helipad sails with her — its next takeoff lifts off from where she is
// now, not the open water she left. parkAt froze the craft's grid at landing time; this re-anchors
// it whenever the field commits to a new position. Updates loaded rows AND the DB (a reaped craft
// exists only as a row until someone re-boards it). Airborne craft carry a null parked_zone_id, so
// the `parked_zone_id` filter already excludes anything in flight. Called by the yacht plugin as she
// crosses each tile and when she stops; flight owns the aircraft table, so the write lives here.
// `save` false leaves the DB alone: a ship crosses a tile every few seconds, and only where she stops is worth a write.
export async function moveParkedAircraftTo(zoneId, x, y, { save = true } = {}) {
  for (const live of liveAircraft.values()) {
    if (live.row.parked_zone_id === zoneId) { live.row.grid_x = x; live.row.grid_y = y; live.fx = x; live.fy = y; }
  }
  if (save) await query('UPDATE aircraft SET grid_x=$1, grid_y=$2 WHERE parked_zone_id=$3 AND airborne=0', [x, y, zoneId]);
}

// The top of the lava under this craft, in world z, or null (client/shared/lava.js). `fx`/`fy` are the
// smooth position and can be older than the grid, so they count only while they agree with it.
export function lavaUnder(live) {
  const near = (f, g) => (Number.isFinite(f) && Math.abs(f - g) <= 1 ? f : g);
  const x = near(live.fx, live.row.grid_x), y = near(live.fy, live.row.grid_y);
  return Number.isFinite(x) && Number.isFinite(y) ? lavaTopZ(x, y, Date.now()) : null;
}

// ── Turn the craft into a salvageable wreck + kill everyone aboard ────────────
// ⚠ `lava` LEAVES NOTHING. There's no wreck to salvage or rebuild: the `destroyed` flag on the event
// has index.js delete the row, once the insurer has been told.
// `byPlayer` (optional) is the pilot who shot it down — used for the kill feed + the
// death label so an air-to-air kill reads as a kill, not a solo crash.
export async function crash(live, reason = 'crash', byPlayer = null) {
  const surface = surfaceAt(live.row.grid_x, live.row.grid_y);
  const wreckZone = surface?.id || live.row.parked_zone_id || 'zone_start';
  live.row.airborne = 0;
  live.row.is_wreck = 1;
  live.row.damage = 1;
  live.row.engine_on = 0;
  live.row.throttle = 0;
  live.row.weapons_hot = 0;
  live.row.altitude_band = 'ground';
  live.row.parked_zone_id = wreckZone;
  // Stamp when it went down so the flight plugin's wreck-maintenance sweep can age it
  // out (players get a salvage window first; see wreckSweep in index.js).
  const { aloft, ...cd } = live.row.custom_data || {};   // a wreck has no pilot to resume
  live.row.custom_data = { ...cd, crashed_at: Date.now() };
  live.hazard = null;
  live.aaThreat = null;
  live.aaWarned = false;
  await persist(live);
  unindexAircraft(live.row.id);   // a wreck isn't a parked plane anybody climbs into
  const downedBy = byPlayer ? `, ${byPlayer.handle} splashes it` : '';
  const lava = reason === 'lava';
  if (!lava) sendToZone(wreckZone, { type: 'zone_event', message: `<span class="text-red">A ${live.type.name} screams down out of the sky and craters into the ground in a fireball${downedBy}.</span>`, refresh: true });
  // Collateral: what the wreck does to the tile it hits (bystanders, damage bill, crimes).
  // Charge the responsible pilot BEFORE the death loop detaches them; the wanted persists.
  const pilot = [...live.occupants].map(getLivePlayer).find(p => p && p.seat === 'pilot') || null;
  // Capture "was the pilot fit to fly?" now, while their impairment state is intact.
  const impaired = isSeverelyImpaired(pilot);
  if (pilot) pilot.current_zone = wreckZone;
  // Never let collateral (NPC kills / crime charges) break the core crash path.
  let liabilityBill = 0, casualties = 0;
  try { ({ bill: liabilityBill, casualties } = await applyCrashCollateral(live, surface, pilot)); }
  catch (e) { console.error(`[flight] crash collateral error: ${e.message}`); }
  const label = byPlayer ? `Shot down by ${byPlayer.handle}` : lava ? 'Flew into the lava' : reason === 'bomb' ? 'Hit by a lava bomb in the air' : reason === 'ash' ? 'Flew through a volcano\'s ash' : 'Died in an aircraft crash';
  // Everyone in the back dies with the airframe — before the occupant loop, so no
  // detach can set a companion down on the wreck tile instead.
  killCompanions(live);
  const doomed = [...live.occupants];
  for (const pid of doomed) {
    const p = getLivePlayer(pid);
    if (!p) continue;
    detach(p, { restore: true });
    p.current_zone = wreckZone;
    out(pid, byPlayer
      ? '<span class="text-red">Rounds find something vital: the controls go dead and the world tips up. There\'s a noise, and then nothing.</span>'
      : lava ? `<span class="text-red">The ${live.type.name} goes into the lava and starts to burn. So do you. It's over in a couple of seconds.</span>`
      : '<span class="text-red">The ground comes up to meet you. There\'s a noise, and then there\'s nothing.</span>');
    await handlePlayerDeath(p, byPlayer || null, { type: reason, label });
  }
  if (byPlayer) {
    out(byPlayer.id, `<span class="text-green">★ SPLASH ONE: you shot down the ${live.type.name}.</span>`);
    sendToPlayer(byPlayer.id, { type: 'flight_kill', name: live.type.name });   // big top-of-glass kill banner
  }
  // Notify listeners (Halcyon Assurance files a claim if the craft was insured). Past-tense,
  // fire-and-forget — insurance reads the wreck row it just persisted above.
  emit('flight.crashed', {
    aircraftId: live.row.id, ownerId: live.row.owner_id, typeId: live.type.id,
    typeName: live.type.name, reason, wreckZone, rental: !!live.row.rental,
    // Fault context for insurers: combat = shot down (not your fault); restricted =
    // the loss happened in illegal/no-fly airspace (voids cover).
    combat: !!byPlayer, restricted: !!surface?.flags?.airspace_restricted, impaired,
    // Third-party damage the pilot is liable for (covered by liability insurance, else owed).
    pilotId: pilot?.id || null, liabilityBill, casualties,
    destroyed: lava,   // no wreck left (index.js deletes the row)
  });
  liveAircraft.delete(live.row.id);
}

// Accepts a cardinal ('nw'), a compass degree (247 or '247'), or a legacy string;
// always stores a normalised degree string on the row.
export function setHeading(live, dirOrDeg) { live.row.heading = String(toDeg(dirOrDeg)); }
export { syncEngineTemp };

// Convenience re-exports so submodules import world/zone helpers from one place.
export { getZone, getLivePlayer, sendToZone, sendToZoneExcept, sendToPlayer, setPosture, forceStand };
