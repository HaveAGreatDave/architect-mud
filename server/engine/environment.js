// server/engine/environment.js
//
// Unified Environmental Simulation — Time, Weather, Power, Lighting, Visibility
//
// INTEGRATION (do once, in server bootstrap — e.g. server/index.js):
//
//   import { initEnvironment } from './engine/environment.js';
//   import { query } from './models/db.js';
//   import { emit as emitHook } from './engine/plugins.js'; // adjust to your actual plugin emitter export
//   import { broadcastAll } from './index.js';               // adjust to your actual WS broadcast helper
//
//   await initEnvironment({ query, emitHook, broadcast: broadcastAll });
//
// The environment tables (world_clock, generators, power_zones, weather_*,
// lighting_states) are part of SCHEMA_SQL in server/models/schema.js. Apply
// the schema once before first boot with `npm run db:schema`.
//
// Mount the dev-panel/API routes — see server/api/environment.routes.js for
// the matching dispatcher and its own integration comment.
//
// Nothing in this file touches Postgres on a per-player basis. Reads
// (visibility, HUD, power map) are served from the in-memory `state` object;
// Postgres is only written on the two scheduled ticks plus dev-tool calls,
// matching the GDD's two-interval design (30-minute environmental tick,
// 24-hour world tick).

import { schedule } from './scheduler.js';
import { fallRates, stepGround, freshGround, frozenness } from '../../client/shared/ground-accum.js';
import { moonPhaseOf } from '../../client/shared/moon.js';
import { ASH_WORD } from '../../client/shared/fallout.js';
import { setOutdoorTemp } from '../../client/shared/summer-wear.js';
import { setTimeScale, getTimeScale } from './gametime.js';
import { logActivity, query as dbQuery } from '../models/db.js';
import { packedRows } from '../models/boot-pack.js';
import { emit } from './events.js';
import { world, addExitOverride, removeExitOverride, insertFurniture, updateFurnitureWhere, getZoneFurniture, getFurnitureById, propsOf, reloadZone } from './world.js';
import { neighborZoneIds, allExits, addExit } from './exits.js';
// `deps.emitHook` is fireHook, handed in at init; this is the gather half, and it
// is imported directly because plugins.js pulls in nothing but specializedActions
// (no cycle) and because the one caller — pulseEpicentre — must stay sync.
import { gatherHookSync } from './plugins.js';

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

// Boot catch-up ceiling: replay at most this many missed days after a long
// outage so a very stale clock can't stall startup with day-by-day sims.
const MAX_CATCHUP_DAYS = 30;

export const WEATHER_TYPES = ['clear','cloudy','overcast','rain','sleet','thunderstorm','storm','snow','blizzard','fog','haze','ash'];
export const PRECIP_FORECAST_TYPES = new Set(['rain','thunderstorm','storm','sleet','snow','blizzard']);

// Intensity tables — mirrors plugins/clothing-wetness/index.js.
// Used both for label lookup (rate→label) and random picking during precip rolls.
const RAIN_INTENSITY_TABLE = [
  { label: 'mist',                   rate: 0.1 }, { label: 'light drizzle',          rate: 0.2 },
  { label: 'light rain',             rate: 0.3 }, { label: 'steady rain',             rate: 0.4 },
  { label: 'moderate rain',          rate: 0.5 }, { label: 'heavy rain',              rate: 0.6 },
  { label: 'very heavy rain',        rate: 0.7 }, { label: 'storm',                   rate: 0.8 },
  { label: 'severe storm',           rate: 0.9 }, { label: 'extreme deluge',          rate: 1.0 },
];
const SNOW_INTENSITY_TABLE = [
  { label: 'light flurries',         rate: 0.1 }, { label: 'scattered snow',          rate: 0.2 },
  { label: 'steady snowfall',        rate: 0.3 }, { label: 'moderate snow',           rate: 0.4 },
  { label: 'accumulating snow',      rate: 0.5 }, { label: 'thick snowfall',          rate: 0.6 },
  { label: 'wind-blown snow',        rate: 0.7 }, { label: 'blizzard conditions',     rate: 0.8 },
  { label: 'whiteout blizzard',      rate: 0.9 }, { label: 'severe whiteout blizzard',rate: 1.0 },
];
const RAIN_INTENSITY_LABELS = new Map(RAIN_INTENSITY_TABLE.map(e => [e.rate, e.label]));
const SNOW_INTENSITY_LABELS = new Map(SNOW_INTENSITY_TABLE.map(e => [e.rate, e.label]));

function currentIntensityLabel() {
  if (!state.precipRate || state.precipRate <= 0 || state.currentPrecip === 'none') return '';
  const rate = Math.round(state.precipRate * 10) / 10;
  const map = state.currentPrecip === 'snow' ? SNOW_INTENSITY_LABELS : RAIN_INTENSITY_LABELS;
  return map.get(rate) ?? '';
}

// Triangular distribution: mode at (0.1 + chance * 0.9), full range [0.1, 1.0].
// High-chance days cluster toward heavy intensity but can still produce a drizzle;
// low-chance days cluster light but can spike to a deluge.
export function precipRateFromChance(chance) {
  const min = 0.1, max = 1.0;
  const mode = min + chance * (max - min);
  const u = Math.random();
  const fc = (mode - min) / (max - min);
  return u < fc
    ? min + Math.sqrt(u * (max - min) * (mode - min))
    : max - Math.sqrt((1 - u) * (max - min) * (max - mode));
}

// The chance the 30-minute roll uses. A blizzard is a map-wide fall (the weather plugin's
// basePrecip), and the roll gates every tile, so on a blizzard day it never stops: at the
// day's 60% it switched the whole storm off about one tick in two.
function dayPrecipChance() {
  if (!PRECIP_FORECAST_TYPES.has(state.weatherType)) return 0;
  if (state.weatherType === 'blizzard') return 1;
  return state.forecast[0]?.precipChance ?? 0.05;
}

// Roll for precipitation and set current state immediately.
// precipChance is 0–1. Called on day advance, recalculate, and weather override.
// ⚠ A DRY DAY NEVER ROLLS. Rain falls only under a cell and a clear, cloudy or foggy day seeds none,
// so a win there rained on nobody and still made the headline say rain under a clear sky.
export function rollAndSetCurrentPrecip(weatherType, tempC, precipChance) {
  const chance = PRECIP_FORECAST_TYPES.has(weatherType) ? precipChance ?? 0.05 : 0;
  if (Math.random() < chance) {
    const precipType = (weatherType === 'snow' || weatherType === 'blizzard') ? 'snow'
      : tempC <= 1 ? 'snow' : 'rain';
    setCurrentPrecip(precipType, precipRateFromChance(chance));
  } else {
    setCurrentPrecip('none', 0);
  }
}

const WEATHER_ICON = {
  clear:        '☀️',
  cloudy:       '☁',
  overcast:     '🌥',
  rain:         '🌧',
  sleet:        '🌨',
  thunderstorm: '⛈',
  storm:        '⚡',
  snow:         '❄',
  blizzard:     '🌨',
  fog:          '🌫',
  haze:         '😶‍🌫️',
  ash:          '🌋',
};

const WEATHER_VISIBILITY_FACTOR = {
  clear:        1.0,
  cloudy:       0.9,
  overcast:     0.85,
  rain:         0.7,
  sleet:        0.65,
  thunderstorm: 0.5,
  storm:        0.45,
  snow:         0.75,
  blizzard:     0.35,
  fog:          0.55,
  haze:         0.65,
  ash:          0.4,
};

// Fog and haze apply an independent multiplicative fog factor on top of the
// weather visibility factor (GDD §7). Ash has a separate strong penalty.
const FOG_FACTOR = { fog: 0.4, haze: 0.7, ash: 0.5 };
const DEFAULT_FOG_FACTOR = 1.0;

const SEASON_BY_MONTH = [
  'winter', 'winter', 'spring', 'spring', 'spring', 'summer',
  'summer', 'summer', 'autumn', 'autumn', 'autumn', 'winter',
];


// Indoor zone temperature simulation.
// When powered, HVAC drives zone temp toward 20°C at 2°C/min in either
// direction (cools if above 20, heats if below — reaches target in ~10 min
// from an extreme). Without power, passive conduction drifts the zone toward
// outdoor temp at a rate PROPORTIONAL to the indoor↔outdoor gap (heat flux ∝ ΔT):
// a mild outage barely drifts, but a blackout during an extreme cold snap or
// heatwave bleeds fast enough to become lethal — no free safe haven (see
// docs/systems-weather-extreme.md).
const INDOOR_HVAC_TARGET_C         = 20;
const INDOOR_HVAC_RATE_PER_MIN     = 2.0;
// Fraction of the indoor↔outdoor gap bled per minute when unpowered. Tuned so
// ΔT=10°C ≈ 0.1°C/min (the old flat rate) while ΔT=50°C bleeds at ~0.5°C/min.
const INDOOR_PASSIVE_CONDUCTION    = 0.01;

const POWER_OVERLOAD_RATIO = 1.0;    // alloc < demand × this → 'overloaded'
// ⚠ Compare allocation against demand with a tolerance, never exactly.
// Distribution walks a pool with `pool -= alloc` across every zone on a junction
// box, so by the time a zone is served its allocation carries accumulated binary
// error: a room drawing exactly 0.02 kW gets handed 0.019999999999999993, and a
// bare `alloc < demand` calls that a brownout. The room then re-enters the
// brownout branch EVERY cycle, forever — which randomly toggles its fixtures
// (a DB write per fixture per cycle) and tells anyone standing there that the
// lights "flicker as the supply runs thin". Fourteen rooms were doing that.
// One milliwatt is far below the smallest real draw in the game (5 W) and far
// above the error, so it separates a rounding artefact from an actual shortfall.
const POWER_KW_EPSILON = 1e-6;
const EMERGENCY_LIGHT_LEVEL = 0.3;   // artificial-light contribution on emergency power only
// Portable-generator work light: a battery reserve (0..MAX) that lights the
// unit's room even while it's stopped, so you can see to deploy and hook it up
// in a blackout. Idle-but-lit drains the battery; a running generator recharges.
const GEN_BATTERY_MAX = 100;
const GEN_BATTERY_DRAIN = 4;         // per power-sim tick, lit off battery (stopped)
const GEN_BATTERY_RECHARGE = 12;     // per tick, while the generator runs
const SNOW_LOAD_MULTIPLIER = 1.15;   // snow increases effective load (GDD §11: heating demand)
const STORM_GENERATOR_FAULT_CHANCE = 0.10; // base per-tick fault chance, scaled by severity
// Extreme-weather power scar (docs/systems-weather-extreme.md, step 3): a severe
// storm can knock the city plant offline, and it STAYS down for a recovery window
// even after the weather eases — the grid doesn't snap back the instant it clears.
const STORM_FAULT_SEVERITY   = 0.45;  // min local severity before a storm can fault a generator
const STORM_RECOVER_BASE_MIN = 10;    // recovery window floor (minutes)
const STORM_RECOVER_SPAN_MIN = 30;    // + up to this much, scaled by severity (→ 10–40 min)

// Fixture draw values stored and compared in Watts (column still named *_kw
// for historical reasons — the unit is W throughout the engine).
const DRAW_OVERHEAD_W    = 20;    //  20 W overhead panel
const DRAW_STREETLIGHT_W = 200;   // 200 W HPS / LED streetlight
const DRAW_LAMP_W        = 5;     //   5 W bar lamp / small fixture
const DRAW_DEFAULT_W     = 5;     //   5 W generic fixture

const VISIBILITY_DIM = 0.35;   // streetlights switch on below this ambient level

// ---------------------------------------------------------------------------
// In-memory state — source of truth between ticks, persisted to Postgres so
// it survives restarts. Mirrors the world.js in-memory-cache-over-Postgres
// pattern already used elsewhere in this codebase.
// ---------------------------------------------------------------------------

const state = {
  ready: false,
  frozen: false,
  date: null,              // 'YYYY-MM-DD'
  minutes: 8 * 60,          // minutes since midnight, server-authoritative
  dayOfWeek: 1,             // 1=Mon..7=Sun
  season: 'spring',
  tempC: 12,
  weatherType: 'clear',
  forecast: [],             // 7 entries: { forecastDay, date, weatherType, tempC, locked }
  ambientLight: 1.0,        // 0..1, recalculated every 30-min tick
  phase: 'day',
  zones: new Map(),         // zoneId -> { powerStatus, capacityKw, loadKw, hasEmergencyLighting, artificialLight }
  zoneTemps: new Map(),     // zoneId -> current indoor tempC (indoor zones only; outdoor zones use global state.tempC)
  lastTick1m: 0,           // epoch ms anchor for the last whole game-minute advanced; drives elapsed-based clock
  lastTick30m: 0,
  lastTick24h: 0,
  timeScale: 1,            // game minutes per real minute (1 = 1:1 clock; 3 = 8-hour game day). See gametime.js.
  activeClimateProfileId: null,
  activeClimateProfile: null,  // { monthly_temp_c: [...12], monthly_precip_chance: [...12], monthly_wind_kph: [...12], monthly_humidity: [...12] }
  currentPrecip: 'none',       // 'none' | 'rain' | 'snow' — live state, updated each 30-min tick
  precipRate: 0,               // 0.1–1.0 intensity scale; 0 when dry. Label derived via currentIntensityLabel().
  weatherOverrideActive: false, // true while a dev has manually forced weather outside the forecast
  weatherOverrideBackup: null,  // { weatherType, tempC, precipChance } — pre-override forecast day 0 values
  lightningKills: [],           // [{ handle, date, time }] — players killed by storm lightning (not smite)
};

let deps = { query: null, emitHook: null, broadcast: null };
let ticksScheduled = false;
// True while at least one generator is inside a storm-fault recovery window. Keeps
// the 5-minute power tick running until the grid recovers, then lets it go quiet.
let stormFaultActive = false;
// Diagnostic (Commit 2): why did simulatePowerNetwork run? reason → count.
// Reset only on boot; purely observational, surfaced via getHUDPayload().
const powerSimCounts = new Map();
// Continuous-overload tracking (Commit 3, prep only): wall-clock ms when the
// grid first went into a continuously-overloaded state, or null when nothing is
// overloaded. Keyed globally to match `anyOverloaded`'s .some() semantics. NOT
// yet wired into any gate — this just makes sustained-overload duration
// observable so a later commit can decide whether a duration gate is warranted.
let overloadSince = null;

// Deterministic weather generation (seedFromString, mulberry32, generateWeatherForDate)
// has moved to plugins/weather/index.js.

function addDays(dateStr, days) {
  const d = new Date(`${dateStr}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

// node-postgres parses DATE columns into JS Date objects on read (it only
// accepts strings going IN). pg builds that Date from UTC components, so
// toISOString().slice(0,10) round-trips correctly regardless of server TZ.
function toDateString(value) {
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return String(value).slice(0, 10);
}

// ---------------------------------------------------------------------------
// The moon
// ---------------------------------------------------------------------------
// A synodic month over the world calendar, returned as 0 = new, 0.25 = first quarter,
// 0.5 = full, 0.75 = last. Purely DERIVED from the date already on `state` — no column, no tick,
// no row: a moon that had to be stored would be one more thing to keep in step with the clock, and
// there is exactly one right answer for a given date. Sent to the flight sim and the truck cab so
// every canopy in the world shows the same moon on the same night; the renderers do the geometry.
//
// ⚠ THE ARITHMETIC MOVED TO client/shared/moon.js AND THIS IS NOW THE SERVER'S NAME FOR IT. It had
// to: the answer only reached the client as `moonPhase` on `getHUDPayload()`, which rides
// `environment.sync`, `environment.daily` and the REST route and NOT `environment.clockTick` — the
// per-minute broadcast, which carries the DATE. So the frequent route advanced a client's date while
// saying nothing about the moon, and the two client seats that asked for it off the snapshot
// (helm-view, freelook-view) got `undefined` and drew a fixed half moon for as long as they existed.
// The date is the only input and both sides have it, so both sides derive it and the answers are
// identical by construction. A second copy of this is forbidden — see the note in that file.
export function getMoonPhase(dateStr) {
  return moonPhaseOf(dateStr || state.date);
}

// The one definition of what season a date falls in. Exported because the vat's
// starter outfit and the weather plugin both key off it, and a second copy is a
// second thing to forget when the calendar changes (the weather plugin carried a
// verbatim duplicate until 2026-08-20). Null-safe in the same direction as
// isDeepCleanDay: no date at all means a caller running before the clock has
// loaded, which is a state to handle rather than an error to throw.
export function seasonForDate(dateStr) {
  if (!dateStr) return null;
  const month = Number(dateStr.slice(5, 7)) - 1;
  return SEASON_BY_MONTH[month] || null;
}

function dayOfWeekFor(dateStr) {
  const d = new Date(`${dateStr}T00:00:00Z`);
  const jsDay = d.getUTCDay(); // 0=Sun..6=Sat
  return jsDay === 0 ? 7 : jsDay; // 1=Mon..7=Sun
}

// ---------------------------------------------------------------------------
// Time / phase helpers
// ---------------------------------------------------------------------------

const DAY_PHASES = [
  { name: 'dawn', startMin: 5 * 60, endMin: 7 * 60, icon: '🌅' },
  { name: 'day', startMin: 7 * 60, endMin: 17 * 60, icon: '☀' },
  { name: 'dusk', startMin: 17 * 60, endMin: 20 * 60, icon: '🌇' },
  { name: 'night', startMin: 20 * 60, endMin: 5 * 60, icon: '🌙' }, // wraps midnight
];

function phaseForMinutes(minutesOfDay) {
  const m = minutesOfDay;
  if (m >= 5 * 60 && m < 7 * 60) return DAY_PHASES[0];
  if (m >= 7 * 60 && m < 17 * 60) return DAY_PHASES[1];
  if (m >= 17 * 60 && m < 20 * 60) return DAY_PHASES[2];
  return DAY_PHASES[3];
}

function clamp01(n) { return Math.max(0, Math.min(1, n)); }

// Diurnal temperature offset: cosine curve peaking at 2pm (+2°C above daily base)
// and troughing at 2am (-9°C below) — an 11°C day/night swing.
//
// Was amplitude 8.5 (a 17°C swing, +5°C/-12°C) until 2026-07-21. 17°C is continental
// desert; Coldwater is a basin wrapped around a large body of water, and the live
// climate profile is maritime (monthly_temp_c peaks at 16°C), where 6-10°C is normal.
// It also became the single largest temperature movement in the game once the
// day-to-day model was fixed to a 1.6°C mean step, so a player felt 17°C every night
// and under 2°C between days.
//
// MIDPOINT IS DELIBERATELY UNCHANGED at -3.5, so the daily MEAN offset does not move
// — nights warm by 3°C and days cool by 3°C in exchange. Cold keeps its teeth:
// modelled against gameLoop's 0.002*(10-warmthTemp)^1.75 drift, a January night
// (-3°C base) still takes a naked survivor from 37°C core to the 30°C lethal floor in
// ~16 game minutes, ~35 in a starter outfit. See systems-weather-extreme.md.
function diurnalOffset(minutesOfDay) {
  const peakMinute = 14 * 60; // 2 pm
  const amplitude  = 5.5;
  const midpoint   = -3.5;
  const t = (minutesOfDay - peakMinute) / (24 * 60);
  return Math.round(midpoint + amplitude * Math.cos(2 * Math.PI * t));
}

function ambientLightForMinutes(minutesOfDay) {
  const phase = phaseForMinutes(minutesOfDay);
  if (phase.name === 'day') return 1.0;
  if (phase.name === 'night') return 0.0;
  if (phase.name === 'dawn') {
    const t = (minutesOfDay - phase.startMin) / (phase.endMin - phase.startMin);
    return clamp01(t);
  }
  // dusk
  const t = (minutesOfDay - phase.startMin) / (phase.endMin - phase.startMin);
  return clamp01(1 - t);
}

function formatHHMM(minutesOfDay) {
  const h = Math.floor(minutesOfDay / 60) % 24;
  const m = minutesOfDay % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function logError(err) {
  // eslint-disable-next-line no-console
  console.error('[environment]', err);
}

// ---------------------------------------------------------------------------
// Initialization
// ---------------------------------------------------------------------------

export async function initEnvironment({ query, emitHook, broadcast, getOccupiedZones }) {
  deps = { query, emitHook, broadcast, getOccupiedZones };

  const clockRow = await ensureClockRow(query);
  state.date = toDateString(clockRow.game_date);
  state.minutes = clockRow.game_time_minutes;
  state.dayOfWeek = clockRow.day_of_week;
  state.season = clockRow.season;
  state.lastTick30m = new Date(clockRow.last_tick_30m).getTime();
  state.lastTick24h = new Date(clockRow.last_tick_24h).getTime();
  const lastTick1m = clockRow.last_tick_1m ? new Date(clockRow.last_tick_1m).getTime() : state.lastTick30m;

  state.weatherOverrideActive = clockRow.weather_override_active || false;
  state.weatherOverrideBackup = clockRow.weather_override_backup || null;
  state.lightningKills = clockRow.lightning_kills || [];

  // Game-speed knob: how many game minutes elapse per real minute (default 1).
  // Publish to gametime.js so every duration-scaling consumer reads one value.
  state.timeScale = (clockRow.time_scale && clockRow.time_scale > 0) ? clockRow.time_scale : 1;
  setTimeScale(state.timeScale);

  state.activeClimateProfileId = clockRow.active_climate_profile_id || null;
  if (state.activeClimateProfileId) {
    const { rows: cpRows } = await query('SELECT * FROM climate_profiles WHERE id = $1', [state.activeClimateProfileId]);
    if (cpRows[0]) state.activeClimateProfile = { monthly_temp_c: cpRows[0].monthly_temp_c, monthly_precip_chance: cpRows[0].monthly_precip_chance, monthly_wind_kph: cpRows[0].monthly_wind_kph, monthly_humidity: cpRows[0].monthly_humidity };
  }

  // Weather plugin initializes the forecast via this hook. Must run before
  // loadZonePowerAndLighting + recalcAmbientAndVisibility so state.weatherType
  // is populated when those functions read it.
  if (emitHook) await emitHook('environment.init', { setWeatherState, setCurrentPrecip, climateProfile: state.activeClimateProfile, registerWeatherField, registerWeatherFieldSnapshot, registerWeatherFieldAdvance, registerWeatherEventStep, registerWeatherEventTrigger, registerWeatherRegionRefresh });
  // The live roll is RAM, so a restart came up dry: a forced blizzard stopped falling at the
  // first restart and stayed off until a 30-minute roll at the climate's chance happened to win.
  // Put back a forced chance (precipChance is never stored), then roll once.
  if (state.forecast[0]) {
    const forced = state.weatherOverrideActive ? state.weatherOverrideBackup?.forcedPrecipChance : null;
    if (Number.isFinite(forced)) state.forecast[0] = { ...state.forecast[0], precipChance: forced };
    rollAndSetCurrentPrecip(state.weatherType, state.tempC + diurnalOffset(state.minutes), dayPrecipChance());
  }

  await loadPowerTopology(query);
  loadZonePowerAndLighting();
  // Self-luminous zones (flags.always_lit) — loaded independently of the power sim
  // so getZoneVisibility can honor the property for zones with no power_zones row.
  const { rows: alwaysLitRows } = await query("SELECT id FROM zones WHERE flags->>'always_lit' = 'true'");
  state.alwaysLitZones = new Set(alwaysLitRows.map(r => r.id));

  // Light-beacon zones (flags.light_beacon) — a tile that glows bright enough to
  // flood itself AND every same-level tile one grid-step away (Chebyshev radius 1)
  // to full brightness, overriding night/power (getZoneVisibility short-circuit).
  // The beacon flag sits on the source tile only; we expand it to the lit set here
  // so content marks one tile and the engine handles the spill (like the perimeter
  // gate glowing over its approach). Loaded once at init, same as always_lit.
  await loadBeaconLitZones(query);
  recalcAmbientAndVisibility();
  initIndoorTemps();

  // Catch up on time missed during downtime. Advance by the FULL elapsed interval
  // scaled by the game-speed knob — not a single tick. (The old once-each version
  // under-counted: a 3-hour outage only added 30 minutes, leaving the world clock
  // permanently behind after every cold start.)
  const now = Date.now();

  // Time-of-day: jump straight to the correct minute based on elapsed real time
  // since the last 1-minute clock tick, scaled by the game-speed knob. This is
  // exact for any outage length. Day rollover is derived from the minute wrap
  // (one tick24h per game-day crossed), matching the runtime driver — so the
  // date and time-of-day can never disagree after a cold start.
  const msPerGameMin = 60_000 / state.timeScale;
  let anchor1m = lastTick1m;
  const missedGameMin = Math.floor((now - anchor1m) / msPerGameMin);
  if (missedGameMin > 0) {
    const sum = state.minutes + missedGameMin;
    // Replay one tick24h per game-day so the weather plugin's rolling forecast
    // and the power sim advance day-by-day. Capped for sanity.
    const dayCrosses = Math.floor(sum / 1440);
    for (let i = 0; i < Math.min(dayCrosses, MAX_CATCHUP_DAYS); i++) await tick24h(true);
    if (dayCrosses > 0) state.lastTick24h = now;
    state.minutes = sum % 1440;
    // Advance the anchor by whole game-minutes only, keeping the sub-minute
    // remainder, so restarts can't shed a fraction of a minute each time.
    anchor1m += missedGameMin * msPerGameMin;
    recalcAmbientAndVisibility();
    await query(
      `UPDATE world_clock SET game_time_minutes = $1, last_tick_1m = to_timestamp($2) WHERE id = 1`,
      [state.minutes, anchor1m / 1000]
    );
  }
  state.lastTick1m = anchor1m;
  // after the catch-up, so the thaw over the downtime reads today's temperature
  restoreGround(clockRow.ground);

  scheduleTicks();
  state.ready = true;

  // Sync streetlights on boot — each zone lit per its own local ambient visibility.
  await syncStreetlights().catch(() => {});
  await recomputePower().catch(() => {});
}

function scheduleTicks() {
  if (ticksScheduled) return; // schedule() is append-only; guard against double-init
  ticksScheduled = true;
  // Single time driver: advances the game clock (scaled by state.timeScale) and
  // fires the 30-minute environmental tick and 24-hour world tick on GAME-minute
  // boundaries — not on fixed real intervals — so the date, day-phase and
  // streetlights stay in lockstep with the sped-up day. (tick30m/tick24h are no
  // longer registered on the real '30m'/'24h' cadences.)
  schedule('1m',  () => {
    if (!state.frozen) tick1m().catch(logError);
    setOutdoorTemp(outdoorTempC()); // warm enough for NPCs to leave the coat at home (summer-wear.js)
  });

  // 5-minute brownout rotation: only runs the full power redistribution when
  // at least one zone is overloaded, so there's zero cost on a healthy grid.
  schedule('5m', () => {
    if (state.frozen) return;
    const anyOverloaded = [...state.zones.values()].some(z => z.powerStatus === 'overloaded');
    // Also run while severe weather can fault the grid, or while a storm fault is
    // still recovering — so blackouts trigger and clear on a 5-minute cadence
    // rather than waiting for the daily tick.
    const severity = weatherFieldSnapshot ? (weatherFieldSnapshot()?.baseSeverity ?? 0) : 0;
    const storm = stormFaultActive || severity >= STORM_FAULT_SEVERITY;
    // storm takes priority over overload when both trip (see Commit 2 plan).
    if (anyOverloaded || storm) tick5m(storm ? 'storm' : 'overload').catch(logError);
  });

  // 30-second flicker: pure broadcast to overloaded zones — no DB writes,
  // just keeps the visual effect alive between redistribution ticks. Also
  // advects the moving weather field one step and pushes local outdoor weather
  // to occupied zones (in-memory only; no DB writes).
  schedule('30s', () => {
    flickerOverloadedZones().catch((e) => console.warn('⚠ flicker:', e.message));
    if (!state.frozen && advanceWeatherField) {
      advanceWeatherField();
      // Drive the named-event lifecycle (approach→peak→passing) + auto-roll,
      // announce phase transitions sky-wide, and signal FX + audio on any change.
      if (weatherEventStep) {
        const r = weatherEventStep() || {};
        announceWeatherEvent(r.lines);
        syncWeatherEventSignal(r.event ?? null);
        // A benign event is delivered by vantage, and the signal above is
        // change-detected — so a player who moved between phases would keep (or
        // never get) it. Re-sweep the occupied zones every tick while one runs.
        if (r.event?.benign) broadcastEventByVantage(r.event);
      }
      const occupied = deps.getOccupiedZones ? [...deps.getOccupiedZones()] : [];
      broadcastZoneWeather(occupied);
      // Snappy streetlights: reconcile only the zones players are standing in so
      // a storm rolling overhead lights their block at once; the 30-minute tick
      // still sweeps the whole map.
      if (occupied.length) {
        syncStreetlights(occupied)
          .then(changed => (changed ? recomputePower() : null))
          .catch(() => {});
      }
    }
  });
}

// The world is set in the future — a fresh DB seeds its game_date to this fixed
// anchor and advances from there.
const START_DATE = '2076-07-13';

// Exported for the regress harness, which deliberately does NOT boot the
// environment but still has suites that read the calendar (birthday, cleaning).
// A CI database is built from the content files, and world_clock is runtime — so
// without this the singleton row simply does not exist there, and gameToday()
// answers null on CI while passing on any dev DB that has ever run the server.
export async function ensureClockRow(query) {
  const today = START_DATE;
  await query(
    `INSERT INTO world_clock (id, game_date, game_time_minutes, day_of_week, season)
     VALUES (1, $1, $2, $3, $4)
     ON CONFLICT (id) DO NOTHING`,
    [today, 8 * 60, dayOfWeekFor(today), seasonForDate(today)]
  );
  const { rows } = await query('SELECT * FROM world_clock WHERE id = 1');
  return rows[0];
}

// loadForecast and regenerateFullForecast have moved to plugins/weather/index.js.
// Forecast state (state.weatherType, state.tempC, state.forecast) is still
// stored here and set via setWeatherState() — exported below.

// ─── Power topology: RAM-resident, loaded once ──────────────────────────────
// power_zones / generators / lighting_states are mirrored here at boot and
// mutated in place by the sim. The per-cycle SELECTs these replaced were pure
// egress: the sim computed from state.zones, wrote the derived columns to
// Postgres, then read them straight back to rebuild state.zones — a remote
// round trip in the middle of an in-memory calculation, ~3 MB every 5 minutes
// while the grid was overloaded or storming.
//
// The derived columns (power_zones.status/available_kw/current_load_kw,
// lighting_states.fixture_count/total_lumens) are no longer persisted at all.
// content-registry.js already declares them excludeColumns — "recomputed every
// power cycle (self-healing)" — so nothing durable depended on them, and the
// sim recomputes the lot from topology + furniture on the next cycle anyway.
//
// Topology IS durable (rows, generator_id, capacity_kw), as is generator fuel
// and status. Those still write the DB. Every site that mutates topology must
// call reloadPowerTopology() afterwards — including the dev-panel power tools,
// which are NOT blocked by CONTENT_READONLY (routes.js classifies /environment/
// as live-ops), so they can and do run against prod.
const powerZones = new Map();    // id      -> power_zones row
const generatorRows = new Map(); // id      -> generators row
const lightingRows = new Map();  // zone_id -> lighting_states row

async function loadPowerTopology(query) {
  const [pz, gens, lights] = await Promise.all([
    packedRows('power_zones', 'SELECT * FROM power_zones').then((rows) => ({ rows })),
    query('SELECT * FROM generators'),
    query('SELECT * FROM lighting_states').catch(() => ({ rows: [] })),
  ]);
  // ⚠ status/available_kw are DERIVED and no longer persisted, so the value sitting
  // in the column is a FOSSIL — whatever the sim last wrote before that change.
  // Adopting it is not harmless, because status is read back as `wasOk` when
  // applyPowerLightEffects decides whether power has just come back.
  //
  // Trusting a fossil strands lights permanently. Cutting a zone writes the
  // fixture's intent to the DB (light_on=0, light_on_intended=1) where it survives
  // a restart — but the zone's status does not. So the next boot loads a fossil
  // 'powered', computes 'powered', sees no transition, and never runs the restore:
  // the room stays dark with its lights "installed" and its intent recorded, which
  // looks exactly like a fixture nobody wired up. 22 rooms were in that state.
  //
  // So a FIRST load starts at null — unknown — and the boot cycle that follows
  // immediately (init calls recomputePower) becomes a real transition into
  // whatever is true now, restoring anything that was stranded. A RELOAD keeps the
  // live RAM value instead, because a dev-panel power edit must not stage a fake
  // blackout under the feet of whoever is standing there.
  const carried = new Map();
  for (const [id, r] of powerZones) carried.set(id, { status: r.status, available_kw: r.available_kw });
  powerZones.clear();
  for (const r of pz.rows) {
    const prev = carried.get(r.id);
    r.status = prev ? prev.status : null;
    r.available_kw = prev ? prev.available_kw : 0;
    powerZones.set(r.id, r);
  }
  generatorRows.clear();
  for (const r of gens.rows) generatorRows.set(r.id, r);
  lightingRows.clear();
  for (const r of lights.rows) lightingRows.set(r.zone_id, r);
}

// Topology mutations (a player deploying a genset, dev-panel power tools, zone
// deletes, the studio builder) invalidate the RAM mirror. They mark it dirty
// rather than reloading inline: marking is free, so callers can be liberal,
// and a burst of INSERTs collapses into ONE reload before the next sim rather
// than one per row. The reload cannot live in recomputePower() unconditionally
// — that runs on every light switch, which would put the egress straight back.
let topologyDirty = false;
export function markPowerTopologyDirty() { topologyDirty = true; }

async function refreshTopologyIfDirty(query) {
  if (!topologyDirty) return;
  topologyDirty = false;
  await loadPowerTopology(query);
}

// A lighting_states row, created on demand. Mirrors the INSERT ... ON CONFLICT
// upserts the sim used to issue.
function lightingFor(zoneId) {
  let row = lightingRows.get(zoneId);
  if (!row) {
    row = { zone_id: zoneId, has_emergency_lighting: 0, artificial_light_level: 0, fixture_count: 0, total_lumens: 0 };
    lightingRows.set(zoneId, row);
  }
  return row;
}

// The furniture-draw predicate that used to live in Phase 2's SQL and in
// recalcZoneLoad's SQL — now expressed exactly once, over the world.furniture
// RAM mirror. Streetlights count as drawing whenever it's dark regardless of
// light_on, which is what stops demand oscillating as they switch.
// A fixture's draw: explicit power_draw_kw wins, else the per-light-type
// default. Mirrors the CASE expression the replaced SQL used.
// A light that makes its own light — gas, oil, candle, carbide. It is an ordinary
// `object_type: 'light'` row, so `look`, `examine`, the lumen tally and the dev power
// map all read it with no change of their own, and it differs from every other fixture
// in exactly two ways: THE GRID CANNOT SWITCH IT OFF, and it never draws from the grid.
//
// ⚠ Without this the sim gets both halves wrong and neither is visible in a log. The
// offline branch below cuts every `object_type='light'` in a dead zone, so a gas lantern
// authored the obvious way is switched off by the grid it does not use — and `drawKwFor`
// falls through to DRAW_DEFAULT_W for an unrecognised light_type, so a room lit by
// paraffin bills the city for it and can brown its own junction box out.
//
// This is what the off-grid regions have always described and never modelled: Deadwater
// and the Under are dark by construction and every light in their renderer arms is flame,
// oil or carbide.
const OFFGRID_LIGHT_TYPES = new Set(['gas', 'oil', 'candle', 'carbide', 'flame']);
const isOffGridLight = (f) => f?.object_type === 'light' && OFFGRID_LIGHT_TYPES.has(f.light_type);
// The SQL half of the same predicate, for the UPDATEs that cut a zone's lights.
const OFFGRID_LIGHT_SQL = [...OFFGRID_LIGHT_TYPES];

function drawKwFor(f) {
  if (isOffGridLight(f)) return 0;
  if (f.power_draw_kw != null) return Number(f.power_draw_kw);
  return f.light_type === 'overhead'    ? DRAW_OVERHEAD_W
       : f.light_type === 'streetlight' ? DRAW_STREETLIGHT_W
       : f.light_type === 'lamp'        ? DRAW_LAMP_W
       : DRAW_DEFAULT_W;
}

function computeZoneLoad(zoneId) {
  const isDark = state.phase === 'night' || state.phase === 'dusk';
  let load = 0;
  for (const f of getZoneFurniture(zoneId)) {
    const draws = f.object_type === 'light'
      ? (f.light_type === 'streetlight' ? isDark : (f.light_on_intended ?? f.light_on) === 1)
      : Number(f.power_draw_kw) > 0;
    if (draws) load += drawKwFor(f);
  }
  return load;
}

// Streetlights INSTALLED in a zone, lit or not. A streetlight only draws after
// dark (computeZoneLoad above), so draw alone cannot tell a road with lamp
// columns on it from open ground — by day every lit street in the city reads as
// unwired. The dev power map wants the wiring, not the hour.
function countStreetlights(zoneId) {
  let n = 0;
  for (const f of getZoneFurniture(zoneId)) {
    if (f.object_type === 'light' && f.light_type === 'streetlight') n++;
  }
  return n;
}

// Lit-fixture count/lumens for a zone — the RAM form of the GROUP BY the sim
// used to run over the whole furniture table. Uses light_on (actual), not
// light_on_intended, matching the original.
function computeZoneLighting(zoneId) {
  let cnt = 0, lm = 0;
  for (const f of getZoneFurniture(zoneId)) {
    if (f.object_type !== 'light' || f.light_on !== 1) continue;
    cnt++;
    // a dimmed light (flags.dim, 0-100, plugins/envcontrol) gives that share of its lumens
    const dim = Number(f.flags?.dim);
    lm += Number(f.lumen_output ?? 0) * (Number.isFinite(dim) ? Math.max(0, Math.min(100, dim)) / 100 : 1);
  }
  return { cnt, lm };
}

function loadZonePowerAndLighting() {
  state.zones.clear();
  for (const z of powerZones.values()) {
    const light = lightingRows.get(z.id);
    const wz = world.zones.get(z.id);
    const zf = wz?.flags || {};
    state.zones.set(z.id, {
      powerStatus: z.status,
      capacityKw: z.capacity_kw,
      loadKw: z.current_load_kw,
      availableKw: z.available_kw,
      maxCapacityKw: z.max_capacity_kw ?? 1000,
      generatorId: z.generator_id,
      generatorType: z.generator_id ? (generatorRows.get(z.generator_id)?.generator_type ?? null) : null,
      hasEmergencyLighting: light ? !!light.has_emergency_lighting : false,
      streetlights: countStreetlights(z.id),
      artificialLight: computeArtificialLight(z.status, light),
      flags: zf,
      gridX: wz?.grid_x ?? null,
      gridY: wz?.grid_y ?? null,
      mapId: wz?.map_id ?? null,
    });
  }
  // Commit 3 prep: stamp/clear the continuous-overload clock off the same live
  // state the 5-minute schedule's `anyOverloaded` check reads from.
  const anyOverloaded = [...state.zones.values()].some(z => z.powerStatus === 'overloaded');
  if (anyOverloaded) overloadSince ??= Date.now();
  else overloadSince = null;
  // Last, so a `zone.power.changed` subscriber asking getZonePowerStatus or
  // getZoneVisibility about the zone it was just told about gets this cycle's
  // answer. See pendingPowerTransitions.
  flushPowerTransitions();
}

// ── Windows are a ZONE FLAG ──────────────────────────────────────────────────
//
// A window used to be its own table, its own content files and its own dev-panel
// CRUD — and in a world of five thousand rooms that bought exactly THREE windows,
// two of them in the same building. The cost of authoring one was the reason
// nobody did. As a flag it is a property of the room, so a residence gets a
// window by being a residence.
//
//   flags.window = true                      // a plain window, default prose
//   flags.window = { name, description, light, visibility }
//
// Faces OUTDOORS, always. The old table could point a window at another interior
// zone; exactly one row ever did, and carrying that case meant every reader
// handling a recursive light path for a feature nobody used.
//
// ⚠ THE FLAG IS AUTHORED; THE STATE IS RUNTIME. `zones.flags` is a content
// column — git-owned, exported, diffed — so a drawn curtain must never be
// written into it or every closed curtain becomes a content diff. Curtain and
// glass live in RAM, exactly the way `door.lock_state` does, and reset to the
// authored default on boot. Nothing in the game breaks glass today; when
// something does, this is the map it writes to.
const DEFAULT_WINDOW = { name: 'window', description: 'A window.', light: 0.8, visibility: 0.8 };
const windowState = new Map();   // zoneId -> { curtain_open, glass_state }

function windowFlagOf(zoneId) {
  const f = world.zones.get(zoneId)?.flags?.window;
  if (!f) return null;
  return typeof f === 'object' ? { ...DEFAULT_WINDOW, ...f } : { ...DEFAULT_WINDOW };
}

// The row shape the rest of the game already speaks. Keeping it identical is
// what let this migration touch describe/housing/movement not at all: they were
// written against `{ id, name, curtain_open, glass_state, … }` and still are.
// `id` is derived from the zone, so it survives a restart the way a table pk did.
function windowRowFor(zoneId) {
  const flag = windowFlagOf(zoneId);
  if (!flag) return null;
  const st = windowState.get(zoneId) || { curtain_open: 1, glass_state: 'intact' };
  return {
    id: `win:${zoneId}`,
    name: flag.name,
    description: flag.description,
    zone_interior: zoneId,
    zone_exterior: null,
    curtain_open: st.curtain_open,
    glass_state: st.glass_state,
    light_transmission: flag.light,
    visibility_transmission: flag.visibility,
  };
}

// Build the set of zones flooded to full brightness by a light beacon: each
// `flags.light_beacon` tile plus every same-map, same-level tile one grid-step
// away (the 8 surrounding cells). One cheap query per beacon at init; there are
// only a handful of beacons in the world.
async function loadBeaconLitZones(query) {
  const lit = new Set();
  const { rows: beacons } = await query(
    "SELECT id, map_id, grid_x, grid_y, grid_z FROM zones WHERE flags->>'light_beacon' = 'true'"
  ).catch(() => ({ rows: [] }));
  for (const b of beacons) {
    if (b.grid_x == null || b.grid_y == null) { lit.add(b.id); continue; } // no coords → light just itself
    const { rows: near } = await query(
      `SELECT id FROM zones
        WHERE map_id = $1 AND grid_z IS NOT DISTINCT FROM $2
          AND grid_x BETWEEN $3 - 1 AND $3 + 1
          AND grid_y BETWEEN $4 - 1 AND $4 + 1`,
      [b.map_id, b.grid_z, b.grid_x, b.grid_y]
    ).catch(() => ({ rows: [] }));
    for (const r of near) lit.add(r.id);
  }
  state.beaconLitZones = lit;
}

// Light reaching a zone through its window. Outdoor ambient, attenuated by
// weather and then by the glass. A drawn curtain blocks it; broken glass passes
// everything, which is the one way a window gets BETTER at its job.
export function getWindowLightContribution(zoneId) {
  const w = windowRowFor(zoneId);
  if (!w) return 0;
  if (!w.curtain_open && w.glass_state !== 'broken') return 0;
  const weatherFactor = WEATHER_VISIBILITY_FACTOR[state.weatherType] ?? 1.0;
  const fogFactor = FOG_FACTOR[state.weatherType] ?? DEFAULT_FOG_FACTOR;
  const transmission = w.glass_state === 'broken' ? 1.0 : (w.light_transmission ?? 0.8);
  return clamp01(state.ambientLight * weatherFactor * fogFactor * transmission);
}

// The zone's window as a one-element list (or none). A LIST because every caller
// was written against one and because a room with two windows is a thing this
// could grow back into — the flag would become an array and nothing downstream
// would care.
export function getWindowsForZone(zoneId) {
  const w = windowRowFor(zoneId);
  return w ? [w] : [];
}

// Mutate a window's curtain or glass. RAM only, and deliberately: this is the
// runtime half of the split above. `async` because every caller awaits it and
// because breaking glass may one day want to persist somewhere that isn't a
// content column.
export async function setWindowState(windowId, updates) {
  const zoneId = String(windowId || '').startsWith('win:') ? String(windowId).slice(4) : null;
  if (!zoneId || !windowFlagOf(zoneId)) return null;
  const st = windowState.get(zoneId) || { curtain_open: 1, glass_state: 'intact' };
  if (updates.curtain_open !== undefined) st.curtain_open = updates.curtain_open;
  if (updates.glass_state !== undefined) st.glass_state = updates.glass_state;
  windowState.set(zoneId, st);
  return windowRowFor(zoneId);
}

// Lumen thresholds for the log curve. 400 lm (1 lamp) → ~0.64 (just clear);
// 1200 lm (1 overhead) → ~0.73; 8000 lm (streetlight) → ~0.95; 12000+ → 1.0.
const LUMEN_LOG_SCALE = 400;
const LUMEN_LOG_SAT   = 12000;

function computeArtificialLight(powerStatus, light) {
  if (powerStatus === 'powered') {
    const lumens = light ? (light.total_lumens || 0) : 0;
    if (lumens === 0) return 0.3; // powered but no lights on → dim ambient
    return clamp01(0.55 + 0.45 * Math.log(1 + lumens / LUMEN_LOG_SCALE) / Math.log(1 + LUMEN_LOG_SAT / LUMEN_LOG_SCALE));
  }
  if (powerStatus === 'overloaded') return 0.6;
  return light && light.has_emergency_lighting ? EMERGENCY_LIGHT_LEVEL : 0.0;
}

// ---------------------------------------------------------------------------
// Indoor Temperature Simulation
// ---------------------------------------------------------------------------

// Exported as the SSOT for "is this zone climatically sheltered" — the weather
// half of the world asks it (indoor temp sim here; quests' 'survive' objective,
// which must not credit someone who sat the storm out in a bar).
export function isIndoorZone(z) {
  // open_sky = an open roof/deck: structurally part of a building (kept in the
  // power/building network via its raw is_interior flag) but climatically
  // OUTDOORS — it takes sky light, weather, and outdoor temp, not HVAC shelter.
  if (z?.flags?.open_sky) return false;
  // UNDERGROUND IS SHELTERED BY DEFINITION. The Under's tiles carry no
  // `is_interior` — they are district tiles on a lower level — so every
  // climate question answered "outdoors" for them: a sewer was lit by the sun
  // and dark at night, took wind chill, received the local rain broadcast, and
  // ran the rain overlay on the client. Nothing down there has a sky.
  //
  // Answered HERE rather than by flagging forty tiles, because this function is
  // the stated SSOT for "is this zone climatically sheltered" and a flag we
  // would have to remember on every future sewer tile is a bug with a delay on
  // it. Same predicate `skyVantage` reads for `buried`.
  if ((z?.grid_z ?? 0) < 0) return true;
  return !!(z?.flags?.is_interior || z?.flags?.is_apartment || z?.flags?.is_building);
}

// Seed indoor zones that have no entry yet with the current outdoor temp.
// Safe to call repeatedly — skips zones already tracked.
function initIndoorTemps() {
  const outdoorTemp = state.tempC + diurnalOffset(state.minutes);
  for (const [zoneId, z] of state.zones) {
    if (isIndoorZone(z) && !state.zoneTemps.has(zoneId)) {
      state.zoneTemps.set(zoneId, outdoorTemp);
    }
  }
}

// Called every 1-minute tick. Steps each indoor zone one minute toward its target.
function stepIndoorTemps() {
  const outdoorTemp = state.tempC + diurnalOffset(state.minutes);
  for (const [zoneId, z] of state.zones) {
    if (!isIndoorZone(z)) continue;
    const current = state.zoneTemps.get(zoneId) ?? outdoorTemp;
    const powered = z.powerStatus === 'powered' || z.powerStatus === 'overloaded';
    let step;
    if (powered) {
      // HVAC pulls toward the setpoint at a fixed rate (linear crawl, capped so it can't overshoot).
      const diff = INDOOR_HVAC_TARGET_C - current;
      step = Math.sign(diff) * Math.min(Math.abs(diff), INDOOR_HVAC_RATE_PER_MIN);
    } else {
      // Unpowered: passive conduction toward outdoor temp, proportional to the gap.
      // Asymptotic (never overshoots); accelerates automatically in extreme weather.
      step = (outdoorTemp - current) * INDOOR_PASSIVE_CONDUCTION;
    }
    state.zoneTemps.set(zoneId, Math.round((current + step) * 10) / 10);
  }
}

// ---------------------------------------------------------------------------
// Vehicle cabins — climate control that travels with you
// ---------------------------------------------------------------------------
//
// A ROOM IS A PLACE; A CABIN IS A PLAYER. The indoor HVAC above is keyed on the zone, which
// is the only honest model for a building: everyone standing in the bar is the same
// temperature. It cannot describe a truck. A driver's `current_zone` is the ROAD TILE the
// rig is over — a public outdoor tile shared with anyone walking past — so warming the zone
// would heat the street for the pedestrians too, and a pilot's `current_zone` is the airfield
// they took off from, which is not where their body is in any sense the weather cares about.
// So this is a per-PLAYER override rather than another `registerHeatSource`: while you are
// sealed in a running vehicle you take the cabin's temperature and none of the sky's.
//
// It is a CONTRIBUTOR SEAM for the same reason the heat sources are: the engine must not know
// what an aircraft or a rig is. A plugin that owns vehicles answers "which cabins exist right
// now, who is sitting in them, and is the climate control running" — the engine owns nothing
// but the thermometer. IN-MEMORY ONLY and SYNC BY CONTRACT (this is read once per player per
// minute by the body-temperature drift and again by frostbite): never a query, never a write.
//
// The setpoint is deliberately the SAME 20°C the buildings hold. A cab is not a better room
// than a room, and the moment it is, every interior in the game is the wrong place to shelter.
const CABIN_HVAC_TARGET_C      = INDOOR_HVAC_TARGET_C;
// …but it reaches it far faster. A cabin is a few cubic metres with a heater matrix sized for
// an engine, not a building with an HVAC plant sized for a budget: turning the key is supposed
// to FIX the cold, within a minute or two, rather than start a slow argument with it.
const CABIN_HVAC_RATE_PER_MIN  = 12.0;
// And loses it far faster once the engine stops. A metal box with windows has almost no
// thermal mass and no insulation worth the name — twenty times a building's conduction — which
// is what makes a breakdown in a blizzard a real problem rather than a long wait in a warm car.
const CABIN_PASSIVE_CONDUCTION = 0.20;

const cabinProviders = [];
export function registerCabinProvider(fn) { if (typeof fn === 'function') cabinProviders.push(fn); }

// cabinId -> °C. Runtime only; a restart puts every cabin back at ambient, which is correct —
// nobody was sitting in it.
const cabinTemps = new Map();

// Every cabin currently occupied, from every provider. Shape per entry:
//   { id, on, zoneId, occupants }  — occupants is a Set or array of player ids.
function listCabins() {
  const out = [];
  for (const fn of cabinProviders) {
    try { const r = fn(); if (r) for (const c of r) if (c?.id) out.push(c); }
    catch { /* a broken provider heats nothing */ }
  }
  return out;
}

// The temperature the cabin is bleeding toward with its engine off: the air outside it,
// including any zone temp_offset, but NOT the wind chill — a cab you are sitting inside stops
// the wind even when it has stopped doing anything else.
function cabinOutsideC(zoneId) {
  if (!zoneId) return state.tempC + diurnalOffset(state.minutes);
  return getZoneTemperature(zoneId) + (world.zones.get(zoneId)?.flags?.temp_offset || 0);
}

// Whether somebody's shut in a vehicle, and so out of the air outside it: one with a cabin of its own, or any seat.
export const inCabin = (player) => !!(player?.aircraftId || player?._inCab || player?._ridingRig || cabinOf(player?.id));

function cabinOf(playerId) {
  if (!playerId) return null;
  for (const c of listCabins()) {
    const occ = c.occupants;
    if (!occ) continue;
    if (typeof occ.has === 'function' ? occ.has(playerId) : Array.prototype.includes.call(occ, playerId)) return c;
  }
  return null;
}

// °C inside the cabin this player is sitting in, or null if they are not in one. Falls back to
// the outside air for a cabin the tick has not seeded yet, so a rig mounted between two ticks
// reads honestly for its first minute rather than reading undefined.
export function cabinTemperature(playerId) {
  const c = cabinOf(playerId);
  if (!c) return null;
  return cabinTemps.get(c.id) ?? cabinOutsideC(c.zoneId);
}

// Called every 1-minute tick, beside stepIndoorTemps — same model, different constants.
// Exported only so the regress suite can drive the curve without a running clock; nothing in
// the server calls it but tick1m.
export function stepCabinTemps() {
  const alive = new Set();
  for (const c of listCabins()) {
    alive.add(c.id);
    const outside = cabinOutsideC(c.zoneId);
    const current = cabinTemps.get(c.id) ?? outside;
    let step;
    if (c.on) {
      const diff = CABIN_HVAC_TARGET_C - current;
      step = Math.sign(diff) * Math.min(Math.abs(diff), CABIN_HVAC_RATE_PER_MIN);
    } else {
      step = (outside - current) * CABIN_PASSIVE_CONDUCTION;
    }
    cabinTemps.set(c.id, Math.round((current + step) * 10) / 10);
  }
  // A cabin nobody is in is not a cabin. Dropping it means the next person to get in starts
  // from the outside air rather than inheriting a temperature from a journey they never took.
  for (const id of [...cabinTemps.keys()]) if (!alive.has(id)) cabinTemps.delete(id);
}

// ---------------------------------------------------------------------------
// 5-Minute Brownout Rotation Tick (only active when grid is overloaded)
// ---------------------------------------------------------------------------

async function tick5m(reason = 'overload') {
  const { query } = deps;
  await simulatePowerNetwork(query, { weatherType: state.weatherType, reason });
  loadZonePowerAndLighting();
}

function _pluralizeLastWord(name) {
  const words = name.split(' ');
  const last = words[words.length - 1];
  let plural;
  if (/(s|sh|ch|x|z)$/i.test(last))   plural = last + 'es';
  else if (/[^aeiou]y$/i.test(last))   plural = last.slice(0, -1) + 'ies';
  else                                  plural = last + 's';
  return [...words.slice(0, -1), plural].join(' ');
}

// Formats a list of light names into a readable phrase, deduplicating repeated
// names and pluralizing them (e.g. three "overhead light" → "the overhead lights").
// Returns { text, isSingular } — isSingular is true only when exactly one fixture.
function _fmtLightNames(names) {
  if (!names.length) return { text: 'the lights', isSingular: false };
  const counts = new Map();
  // (a fitting can be named "the oil lamps": its own article goes, and one row can be several lamps)
  for (const q of names) { const n = String(q).replace(/^(?:the|an?)\s+/i, ''); counts.set(n, (counts.get(n) ?? 0) + 1); }
  const parts = [...counts.entries()].map(([n, c]) => `the ${c > 1 ? _pluralizeLastWord(n) : n}`);
  const isSingular = counts.size === 1 && [...counts.values()][0] === 1 && !/[^s]s$/i.test([...counts.keys()][0]);
  const text = parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
  return { text, isSingular };
}

const _cap = s => s.charAt(0).toUpperCase() + s.slice(1);

const FLICKER_MSGS = [
  (n, s) => `${_cap(n)} ${s ? 'flickers' : 'flicker'} erratically as the power supply struggles.`,
  (n, s) => `${_cap(n)} ${s ? 'stutters' : 'stutter'}, casting unsteady light.`,
  (n, s) => `${_cap(n)} ${s ? 'pulses' : 'pulse'} weakly. The grid is under strain.`,
  (n, s) => `${_cap(n)} ${s ? 'dims' : 'dim'} and ${s ? 'brightens' : 'brighten'} in an uneven rhythm.`,
];

// Sends flicker broadcasts to overloaded zones — no DB writes.
async function flickerOverloadedZones() {
  const { broadcast } = deps;
  if (!broadcast) return;
  // Only overloaded zones a player is actually standing in produce an observable
  // flicker (Phase 8) — skip empty zones. Same source of
  // truth broadcastZoneWeather uses one function away; don't re-derive occupancy.
  const occupied = deps.getOccupiedZones ? new Set(deps.getOccupiedZones()) : null;
  const zoneIds = [];
  for (const [zoneId, z] of state.zones) {
    if (z.powerStatus !== 'overloaded') continue;
    if (occupied && !occupied.has(zoneId)) continue;
    zoneIds.push(zoneId);
  }
  if (!zoneIds.length) return;
  // Three lit lights a zone, named from the furniture cache. This ran a furniture
  // query up to three times a minute for as long as someone stood in a browned-out
  // room, for rows the cache already holds.
  for (const zoneId of zoneIds) {
    const names = getZoneFurniture(zoneId)
      .filter(f => f.object_type === 'light' && Number(f.light_on) === 1)
      .slice(0, 3)
      .map(f => f.name);
    const { text: nameStr, isSingular } = _fmtLightNames(names);
    const pick = FLICKER_MSGS[Math.floor(Math.random() * FLICKER_MSGS.length)];
    broadcast(zoneId, { type: 'zone_event', message: `<br><span class="power-flicker">${pick(nameStr, isSingular)}</span><br>` });
  }
}

// ---------------------------------------------------------------------------
// Time Driver (runs on the '1m' cadence)
// Advances game time by the scaled game-minutes elapsed, persists, and fires the
// 30-minute environmental tick and 24-hour world tick on GAME-minute boundaries
// so the whole environment scales with state.timeScale in lockstep. Then does the
// per-real-minute work (indoor temps, clock broadcast, flicker).
// ---------------------------------------------------------------------------

async function tick1m() {
  const { query, broadcast } = deps;
  // Advance by however many whole GAME-minutes of (scaled) real time have actually
  // elapsed, not a blind +1. setInterval only ever fires late (event-loop lag, GC),
  // so counting fires makes the clock drift permanently behind; anchoring to the
  // wall clock makes a late or delayed tick self-correcting. The sub-minute
  // remainder is carried in the anchor so nothing is lost.
  const now = Date.now();
  const msPerGameMin = 60_000 / state.timeScale;
  const elapsedMin = Math.floor((now - state.lastTick1m) / msPerGameMin);
  if (elapsedMin >= 1) {
    const prevMinutes = state.minutes;
    const sum = prevMinutes + elapsedMin;
    // Crossing a 30-game-minute boundary drives the environmental recalc; each
    // whole day (1440 game-min) crossed advances the calendar. elapsedMin is
    // small, so dayCrosses is 0 or 1 in practice.
    const crossed30 = Math.floor(sum / 30) !== Math.floor(prevMinutes / 30);
    const dayCrosses = Math.floor(sum / 1440);
    state.minutes = sum % 1440;
    state.lastTick1m += elapsedMin * msPerGameMin;
    // Persist the anchor only on 30-game-minute/day boundaries — the boot
    // catch-up math reconstructs exact time from any anchor, so a finer
    // anchor buys nothing and costs a write every minute forever.
    if (crossed30 || dayCrosses > 0) {
      // last_tick_30m rides the same write when a 30-minute boundary is crossed,
      // rather than tick30m sending a second UPDATE to the same row.
      await query(
        `UPDATE world_clock SET game_time_minutes = $1, last_tick_1m = to_timestamp($2),
                last_tick_30m = CASE WHEN $3 THEN now() ELSE last_tick_30m END, ground = $4::jsonb WHERE id = 1`,
        [state.minutes, state.lastTick1m / 1000, crossed30, groundForSave()]
      );
    }
    for (let i = 0; i < dayCrosses; i++) await tick24h().catch(logError);
    if (crossed30) await tick30m({ clockWritten: true }).catch(logError);
  }
  stepIndoorTemps();
  stepCabinTemps();
  if (broadcast) {
    broadcast({ type: 'environment.clockTick', time: formatHHMM(state.minutes), date: state.date, dayOfWeek: state.dayOfWeek, tempC: state.tempC + diurnalOffset(state.minutes), currentWeatherType: state.currentPrecip !== 'none' ? state.currentPrecip : (PRECIP_FORECAST_TYPES.has(state.weatherType) ? 'cloudy' : state.weatherType), currentIntensity: currentIntensityLabel() });
    // Per-zone indoor temp broadcasts so indoor HUDs stay current — only for
    // zones a player is in (Phase 8); an empty zone has no HUD to update.
    const occupiedTemp = deps.getOccupiedZones ? new Set(deps.getOccupiedZones()) : null;
    for (const [zoneId, tempC] of state.zoneTemps) {
      if (occupiedTemp && !occupiedTemp.has(zoneId)) continue;
      broadcast(zoneId, { type: 'environment.zoneTempTick', tempC });
    }
    // ⚠ NO CABIN BROADCAST HERE, DELIBERATELY. The obvious move is to push each cabin's
    // temperature to its occupants right after this loop, and it does not work: an occupied
    // cabin sits in an OUTDOOR zone, and `broadcastZoneWeather` sends that zone the very same
    // `environment.zoneTempTick` every 30s carrying `cloudCover`/`precipRate`. The client reads
    // the presence of those keys as "this is the outdoor tick" and their absence as "this is an
    // indoor room" (see updateZoneTempHUD's weather-FX side-channel), so a per-player cabin push
    // would fight the zone push twice a minute — the thermometer flicking between 20°C and the
    // weather, and the rain overlay switching off and on with it. The body-temperature model is
    // per player; this wire is per zone, and one of them has to change before they can meet.
    // Until then the thermometer reads the air OUTSIDE a moving cab, which is at least stable.
  }
  await flickerOverloadedZones();
}

// Per-zone ambient visibility: time-of-day light attenuated by that zone's LOCAL
// weather (the moving cloud/storm field on map_world falls back to global weather
// factors elsewhere). Deliberately excludes artificial light so streetlights are
// decided without feedback from the very lights being toggled. Mirrors the
// outdoor blend in getZoneVisibility.
function zoneAmbientVisibility(gridX, gridY, mapId) {
  const weatherFactor = WEATHER_VISIBILITY_FACTOR[state.weatherType] ?? 1.0;
  const fogFactor     = FOG_FACTOR[state.weatherType] ?? DEFAULT_FOG_FACTOR;
  let factor = weatherFactor * fogFactor;
  if (sampleField && mapId === 'map_world' && gridX != null) {
    const f = sampleField(gridX, gridY);
    const activePrecip = state.currentPrecip !== 'none' ? f.precipRate : 0;
    const localCloudFactor = clamp01(1 - 0.5 * f.cloudCover - 0.4 * activePrecip);
    factor = Math.min(factor, localCloudFactor);
  }
  return state.ambientLight * factor;
}

// Reconcile streetlights to each zone's LOCAL ambient visibility, so lights come
// on tile-by-tile — a storm cell rolling over one block lights it while a clear
// block nearby stays dark, and nightfall lights everything. Only powered zones
// light up; unpowered or clearing zones go dark. Sends a zone_event + look
// refresh to zones that changed. Returns true if anything changed so the caller
// can recompute power. Pass zoneFilter (array of zoneIds) to reconcile only
// those zones — the 30-second tick uses this to react instantly for the zones
// players are actually standing in, while the 30-minute tick sweeps everything.
async function syncStreetlights(zoneFilter = null) {
  const { broadcast } = deps;

  // Both halves of this read are already in RAM, so it does not touch the DB.
  // It was a `furniture JOIN zones` every 30 s (68 round trips in a 26-minute
  // session) for two things the process holds: `furniture` is a boot-loaded,
  // write-funneled Map (the same move describeZone's per-move read made), and
  // the grid coords come off `world.zones` — note the powerStatus lookup below
  // was ALREADY reading a zone from memory on the very next line. The WRITES
  // stay in SQL and stay on updateFurnitureWhere, which re-caches the rows
  // Postgres says it touched.
  const filter = zoneFilter && zoneFilter.length ? [...zoneFilter] : null;
  const rows = filter
    ? filter.flatMap(id => getZoneFurniture(id).filter(f => f.light_type === 'streetlight'))
    : [...world.furniture.values()].filter(f => f.light_type === 'streetlight');
  if (!rows.length) return false;

  const want = new Map();     // zoneId -> 1|0 desired
  const wasOn = new Set();    // zones with >=1 streetlight currently on
  for (const r of rows) {
    if (r.light_on) wasOn.add(r.zone_id);
    if (!want.has(r.zone_id)) {
      const z = state.zones.get(r.zone_id);
      const powered = z && (z.powerStatus === 'powered' || z.powerStatus === 'overloaded');
      const wz = world.zones.get(r.zone_id);
      const vis = zoneAmbientVisibility(wz?.grid_x, wz?.grid_y, wz?.map_id);
      want.set(r.zone_id, (powered && vis < VISIBILITY_DIM) ? 1 : 0);
    }
  }

  const onZones = [], offZones = [];
  for (const [zoneId, w] of want) {
    const on = wasOn.has(zoneId);
    if (w && !on) onZones.push(zoneId);
    else if (!w && on) offZones.push(zoneId);
  }
  if (!onZones.length && !offZones.length) return false;

  if (onZones.length)  await updateFurnitureWhere(`UPDATE furniture SET light_on = 1 WHERE light_type = 'streetlight' AND zone_id = ANY($1)`, [onZones]).catch(() => {});
  if (offZones.length) await updateFurnitureWhere(`UPDATE furniture SET light_on = 0 WHERE light_type = 'streetlight' AND zone_id = ANY($1)`, [offZones]).catch(() => {});

  if (broadcast) {
    const isDarkPhase = state.phase === 'night' || state.phase === 'dusk';
    const onMsg = isDarkPhase
      ? '<br><span class="power-restore">The streetlights flicker to life as darkness falls.</span><br>'
      : '<br><span class="power-restore">The streetlights flicker on against the gloom.</span><br>';
    const offMsg = isDarkPhase
      ? '<br><span class="ambient">The streetlights go dark as conditions clear.</span><br>'
      : '<br><span class="ambient">The streetlights dim and go dark as daylight returns.</span><br>';
    for (const zoneId of onZones)  broadcast(zoneId, { type: 'zone_event', message: onMsg,  refresh: true });
    for (const zoneId of offZones) broadcast(zoneId, { type: 'zone_event', message: offMsg, refresh: true });
  }
  return true;
}

// ---------------------------------------------------------------------------
// 30-Minute Environmental Tick
// Ambient light → visibility baseline → streetlights → full client sync.
// Time is already up-to-date from the 1-minute tick — do NOT add 30 here.
// ---------------------------------------------------------------------------

async function tick30m({ clockWritten = false } = {}) {
  const { query, emitHook, broadcast } = deps;

  state.lastTick30m = Date.now();

  const prevPhase = state.phase;
  recalcAmbientAndVisibility();

  // tick1m already wrote last_tick_30m with the clock; the dev paths haven't.
  if (!clockWritten) await query(`UPDATE world_clock SET last_tick_30m = now() WHERE id = 1`);

  // Reconcile streetlights against each zone's LOCAL ambient visibility, so a
  // block under a passing storm cell lights up while clear blocks stay dark —
  // as well as the usual nightfall/fog darkening.
  if (await syncStreetlights().catch(() => false)) await recomputePower().catch(() => {});

  // Precipitation roll: start if dry and roll wins; stop if raining and roll loses.
  const precipChance = dayPrecipChance();
  const precipRoll = Math.random();
  if (precipRoll < precipChance && state.currentPrecip === 'none') {
    const precipType = (state.weatherType === 'snow' || state.weatherType === 'blizzard') ? 'snow'
      : state.tempC <= 1 ? 'snow' : 'rain';
    setCurrentPrecip(precipType, precipRateFromChance(precipChance));
  } else if (precipRoll >= precipChance && state.currentPrecip !== 'none') {
    setCurrentPrecip('none', 0);
  }

  const payload = getHUDPayload();
  if (broadcast) broadcast({ type: 'environment.sync', ...payload });

  if (emitHook) {
    await emitHook('environment.tick30m', { ...payload, setCurrentPrecip, getHUDPayload, broadcast });
    if (prevPhase !== state.phase) {
      if (state.phase === 'day' && prevPhase === 'dawn') await emitHook('environment.sunrise', payload);
      if (state.phase === 'night' && prevPhase === 'dusk') await emitHook('environment.sunset', payload);
    }
  }
}

function recalcAmbientAndVisibility() {
  state.ambientLight = ambientLightForMinutes(state.minutes);
  state.phase = phaseForMinutes(state.minutes).name;
  // Per-zone visibility is computed on demand via getZoneVisibility(); only
  // the ambient baseline is refreshed here, per GDD §7: "Ambient light is
  // recalculated every 30-minute environmental tick."
}

// ---------------------------------------------------------------------------
// 24-Hour World Tick
// Calendar → forecast → weather/temp model → power simulation → lighting
// ---------------------------------------------------------------------------

async function tick24h(fromCatchup = false) {
  const { query, emitHook, broadcast } = deps;

  state.date = addDays(state.date, 1);
  state.dayOfWeek = dayOfWeekFor(state.date);
  state.season = seasonForDate(state.date);
  state.lastTick24h = Date.now();

  // A forced rain chance is for the day it was forced on. Kept past midnight, the next restart put it
  // on whatever day it then was. The override itself stays, so a gale can still be reset.
  if (state.weatherOverrideBackup?.forcedPrecipChance !== undefined) {
    const { forcedPrecipChance: _spent, ...backup } = state.weatherOverrideBackup;
    state.weatherOverrideBackup = backup;
  }

  await query(
    `UPDATE world_clock SET game_date = $1, day_of_week = $2, season = $3, last_tick_24h = now(), weather_override_backup = $4 WHERE id = 1`,
    [state.date, state.dayOfWeek, state.season, state.weatherOverrideBackup ? JSON.stringify(state.weatherOverrideBackup) : null]
  );

  // Weather plugin advances the forecast and updates state.weatherType/tempC
  // via setWeatherState() BEFORE simulatePowerNetwork reads weatherType for
  // snow-load calculations.
  if (emitHook) await emitHook('environment.advanceWeather', { setWeatherState, rollAndSetCurrentPrecip, getHUDPayload, broadcast, currentForecast: state.forecast, currentDate: state.date, climateProfile: state.activeClimateProfile });
  await simulatePowerNetwork(query, { weatherType: state.weatherType, reason: 'daily' });
  loadZonePowerAndLighting();
  recalcAmbientAndVisibility();

  const payload = { ...getHUDPayload(), forecast: getForecast() };
  if (broadcast) broadcast({ type: 'environment.daily', ...payload });
  if (emitHook) {
    await emitHook('environment.tick24h', payload);
    await emitHook('environment.weatherChange', { weatherType: state.weatherType, tempC: state.tempC });
  }

  // Engine-side once-per-GAME-day housekeeping (corpse/ground-item/stain cleanup,
  // vendor restock) subscribes to this on the events bus, so it now runs per game
  // day rather than per real day. Suppressed during boot catch-up — replaying it
  // once per missed day would needlessly restock every vendor N times on startup.
  if (!fromCatchup) emit('environment.dayRollover', payload);
}

// advanceForecast has moved to plugins/weather/index.js (environment.advanceWeather hook).

// ---------------------------------------------------------------------------
// Power Network Simulation
// ---------------------------------------------------------------------------

// Handles light-state side-effects when a zone's power status changes.
// prevStatus = status stored in DB before this tick; newStatus = just computed.
async function applyPowerLightEffects(zoneId, prevStatus, newStatus, available, maxCap, opts = {}) {
  const broadcast = deps.broadcast;

  const wasOk = prevStatus === 'powered';
  const nowOk  = newStatus === 'powered';
  const nowDown = newStatus === 'offline';
  const nowBrown = newStatus === 'overloaded';

  if (nowDown) {
    // This branch runs for EVERY offline zone on EVERY cycle, not just on the
    // transition into offline — so a permanently blacked-out zone used to pay
    // three round trips a cycle forever. The reads come off the furniture cache
    // and each write is gated on a row actually needing it, so a zone that is
    // already dark (the steady state) now costs nothing at all.
    // ⚠ OFF-GRID FIXTURES ARE EXCLUDED FROM ALL THREE WRITES BELOW. A gas lantern does
    // not go out because the junction box did, it has no intended state for the grid to
    // restore, and it is the only reason a blacked-out room is not pitch dark.
    const allLights = getZoneFurniture(zoneId).filter(f => f.object_type === 'light');
    const lights = allLights.filter(f => !isOffGridLight(f));
    const flames = allLights.filter(f => isOffGridLight(f) && f.light_on === 1);
    // Capture which lights are on before cutting them.
    const activeLights = lights.filter(f => f.light_on === 1);
    // Preserve intended state for non-streetlights only.
    // Streetlights are managed by the day/night cycle — they don't need
    // light_on_intended because syncStreetlights sets them correctly on restore.
    if (lights.some(f => f.light_type !== 'streetlight' && f.light_on_intended == null)) {
      await updateFurnitureWhere(`UPDATE furniture SET light_on_intended = COALESCE(light_on_intended, light_on) WHERE zone_id=$1 AND object_type='light' AND light_type != 'streetlight' AND COALESCE(light_type,'') <> ALL($2::text[])`, [zoneId, OFFGRID_LIGHT_SQL]);
    }
    if (activeLights.length) {
      await updateFurnitureWhere(`UPDATE furniture SET light_on=0 WHERE zone_id=$1 AND object_type='light' AND COALESCE(light_type,'') <> ALL($2::text[])`, [zoneId, OFFGRID_LIGHT_SQL]);
    }
    // Do NOT zero current_load_kw — demand stays constant; only available_kw=0 signals no supply.
    const dark = lightingFor(zoneId);
    dark.fixture_count = flames.length;
    dark.total_lumens = flames.reduce((s, f) => s + Number(f.lumen_output ?? 0), 0);
    // A room with a lantern burning in it is on its own light, which is exactly what the
    // emergency-lighting level already means — see computeArtificialLight, which reads
    // this and nothing else once a zone is offline. Only ever RAISED here: the portable
    // generator pass owns the zones it lights and must not be overwritten by a zone with
    // no flame in it.
    if (flames.length) dark.has_emergency_lighting = 1;
    // prevStatus == null means the sim has no idea what this zone was doing a
    // moment ago — the first cycle after a topology load. Announcing a cut-out
    // there is a claim we cannot make, and at boot it would be ~17k of them.
    if (broadcast && prevStatus != null && prevStatus !== 'offline' && !opts.silent) {
      const { text: nameStr, isSingular } = _fmtLightNames(activeLights.map(f => f.name));
      const CUTOUT_MSGS = [
        `${_cap(nameStr)} ${isSingular ? 'cuts' : 'cut'} out abruptly. Darkness.`,
        `${_cap(nameStr)} ${isSingular ? 'dies' : 'die'} with a sharp click as power fails.`,
        `Power lost. ${nameStr} ${isSingular ? 'goes' : 'go'} dark without warning.`,
      ];
      const msg = CUTOUT_MSGS[Math.floor(Math.random() * CUTOUT_MSGS.length)];
      broadcast(zoneId, { type: 'zone_event', message: `<span class="power-out">${msg}</span><br>`, refresh: true });
    }
  } else if (nowBrown) {
    // Preserve intended state before any changes — gated, as above, so a zone
    // sitting in a steady brownout doesn't rewrite rows that already carry it.
    // ⚠ Off-grid fixtures are excluded here for the same reason as in the offline branch,
    // plus one of its own: `wantOn` below is sorted by draw and shed cheapest-last against
    // the pool, and a lantern drawing 0 would sit at the head of that queue taking a slot
    // in an auction it is not bidding in.
    const lights = getZoneFurniture(zoneId).filter(f => f.object_type === 'light' && !isOffGridLight(f))
      .map(f => ({ ...f, draw_kw: drawKwFor(f) }));
    //
    // ⚠ Non-streetlights ONLY, in the gate AND in the SQL — as the offline branch
    // above already does. Including streetlights made this a two-cycle ping-pong
    // that never settled: this write put an intended value on the streetlight,
    // the streetlight sync twelve lines below NULLed it again because streetlights
    // answer to the day/night phase alone, and the next brownout cycle saw a null
    // and wrote it back. A steady brownout paid two round trips a cycle forever.
    if (lights.some(f => f.light_type !== 'streetlight' && f.light_on_intended == null)) {
      await updateFurnitureWhere(`UPDATE furniture SET light_on_intended = COALESCE(light_on_intended, light_on) WHERE zone_id=$1 AND object_type='light' AND light_type != 'streetlight' AND COALESCE(light_type,'') <> ALL($2::text[])`, [zoneId, OFFGRID_LIGHT_SQL]);
    }

    // Streetlights are infrastructure — always on when dark, never compete for brownout pool.
    // NOTE: the SQL this replaced never selected light_type, so both filters below
    // saw `undefined` — streetlights were silently competing for the pool and were
    // never day/night-synced here. Reading the cached row makes the code do what
    // this comment always claimed.
    const isDark = state.phase === 'night' || state.phase === 'dusk';
    // Only the streetlights actually out of step with the day/night phase.
    const streetlightIds = lights
      .filter(l => l.light_type === 'streetlight'
        && (l.light_on !== (isDark ? 1 : 0) || l.light_on_intended != null))
      .map(l => l.id);
    if (streetlightIds.length) {
      await updateFurnitureWhere(`UPDATE furniture SET light_on=$1, light_on_intended=NULL WHERE id=ANY($2::text[])`, [isDark ? 1 : 0, streetlightIds]);
    }
    const wantOn = lights.filter(l => l.light_on_intended === 1 && l.light_type !== 'streetlight').sort((a, b) => a.draw_kw - b.draw_kw);

    let pool = available;
    const fullyOn = [], flickering = [], forcedOff = [];

    for (const light of wantOn) {
      if (pool + POWER_KW_EPSILON >= light.draw_kw) {
        fullyOn.push(light);
        pool -= light.draw_kw;
      } else if (pool > 0) {
        flickering.push(light.id);
        pool = 0;
      } else {
        forcedOff.push(light);
      }
    }

    // Write only the fixtures whose state actually changes; a stable brownout
    // re-derives the same allocation every cycle and should touch nothing.
    const turnOn  = fullyOn.filter(l => l.light_on !== 1).map(l => l.id);
    const turnOff = forcedOff.filter(l => l.light_on !== 0).map(l => l.id);
    if (turnOn.length)  await updateFurnitureWhere(`UPDATE furniture SET light_on=1 WHERE id=ANY($1::text[])`, [turnOn]);
    if (turnOff.length) await updateFurnitureWhere(`UPDATE furniture SET light_on=0 WHERE id=ANY($1::text[])`, [turnOff]);
    // Flickering devices randomly toggle each tick, in the cache only. The toggle
    // is cosmetic and re-rolled every pass, so it isn't worth a write: this was one
    // UPDATE per browned-out zone every five minutes, which is Neon's whole suspend
    // window. The stored light_on keeps the last real state, and the next pass that
    // turns the light fully on or off writes that state through the helpers above.
    for (const id of flickering) {
      const f = getFurnitureById(id);
      if (f) f.light_on = Math.random() > 0.5 ? 1 : 0;
    }

    recalcZoneLoad(zoneId);
    const lc = computeZoneLighting(zoneId);
    const ls = lightingFor(zoneId);
    ls.fixture_count = lc.cnt;
    ls.total_lumens = lc.lm;

    if (broadcast) {
      if (forcedOff.length) {
        const { text: nameStr, isSingular } = _fmtLightNames(forcedOff.map(l => l.name).filter(Boolean));
        broadcast(zoneId, { type: 'zone_event', message: `<br><span class="power-flicker">${_cap(nameStr)} ${isSingular ? 'cuts' : 'cut'} out abruptly: not enough power to keep everything on.</span><br>`, refresh: true });
      } else if (flickering.length) {
        const { text: nameStr, isSingular } = _fmtLightNames(flickering.map(id => lights.find(l => l.id === id)?.name).filter(Boolean));
        broadcast(zoneId, { type: 'zone_event', message: `<br><span class="power-flicker">${_cap(nameStr)} ${isSingular ? 'flickers' : 'flicker'} as the supply runs thin.</span><br>`, refresh: true });
      }
    }
  } else if (nowOk && !wasOk) {
    // Power restored — recover intended light states for non-streetlights.
    //
    // Gated on the cached rows, exactly as the offline and brownout branches
    // above are. This branch only fires on a TRANSITION, so it looks like it
    // can't be hot — but a zone that flaps in and out of its ceiling transitions
    // every other power cycle, and both writes then run forever against rows
    // that already carry the value (measured 43 + 43 in a 26-minute session).
    const lights = getZoneFurniture(zoneId).filter(f => f.object_type === 'light');
    const isDark = state.phase === 'night' || state.phase === 'dusk';
    // The write sets light_on = COALESCE(intended, light_on) and clears intended,
    // so a row with no intended value is written to itself. That is the whole gate.
    const needsRestore = lights.some(f => f.light_type !== 'streetlight' && f.light_on_intended != null);
    if (needsRestore) {
      await updateFurnitureWhere(`
        UPDATE furniture
        SET light_on = COALESCE(light_on_intended, light_on),
            light_on_intended = NULL
        WHERE zone_id = $1 AND object_type = 'light' AND light_type != 'streetlight'
      `, [zoneId]);
    }
    // Streetlights follow the day/night cycle exclusively — set them to the
    // correct state for the current phase regardless of what light_on_intended was.
    const needsStreet = lights.some(f => f.light_type === 'streetlight'
      && (f.light_on !== (isDark ? 1 : 0) || f.light_on_intended != null));
    if (needsStreet) {
      await updateFurnitureWhere(`UPDATE furniture SET light_on=$1, light_on_intended=NULL WHERE zone_id=$2 AND light_type='streetlight'`, [isDark ? 1 : 0, zoneId]);
    }
    recalcZoneLoad(zoneId);
    const lc2 = computeZoneLighting(zoneId);
    const ls2 = lightingFor(zoneId);
    ls2.fixture_count = lc2.cnt;
    ls2.total_lumens = lc2.lm;
    // Same rule as the cut-out line above: with no known previous status this is
    // the first cycle after a topology load, and the lights being restored were
    // stranded rather than just switched back on. Fix them silently.
    if (broadcast && prevStatus != null) {
      // Not an emergency system — there isn't one on this path. This fires when a
      // zone that was offline or browned out fits back under its ceiling, so it is
      // the ORDINARY grid recovering, and it says so. "The supply" deliberately
      // echoes the flicker line above it ("as the supply runs thin"), which is the
      // state this one ends.
      broadcast(zoneId, { type: 'zone_event', message: '<span class="power-restore">The grid comes back up. The supply steadies, and the lights with it.</span><br>', refresh: true });
    }
  }

  // Same rule the two broadcasts above use: a null previous status is the first
  // cycle after a topology load, where nothing has actually changed — it's just
  // the first time the sim has looked. Announcing ~17k transitions at boot is the
  // version of this bug that already got fixed once for the light lines.
  if (prevStatus != null && prevStatus !== newStatus) {
    pendingPowerTransitions.push({ zoneId, prevStatus, status: newStatus, silent: !!opts.silent });
  }
}

// Zone power transitions, queued here and emitted by flushPowerTransitions()
// once the sim has finished and state.zones has been rebuilt.
//
// ⚠ THE DELAY IS THE WHOLE POINT. `state.zones` — what getZonePowerStatus and
// getZoneVisibility read — is not rebuilt until loadZonePowerAndLighting() runs
// AFTER simulatePowerNetwork returns. Emitting from inside applyPowerLightEffects
// would hand every subscriber a world that still reports the OLD status for the
// very zone the event says just changed, which is the failure reconcileDevicePower
// has its own comment about one screen down.
const pendingPowerTransitions = [];

// Drained at the end of loadZonePowerAndLighting(), which is called after every
// call to simulatePowerNetwork and after the two direct applyPowerLightEffects
// callers (drainZonePower, the EMP path). Putting it there rather than at the six
// call sites makes the ordering true by construction instead of by everybody
// remembering — a new power path gets the event for free, and cannot get it early.
function flushPowerTransitions() {
  if (!pendingPowerTransitions.length) return;
  const batch = pendingPowerTransitions.splice(0, pendingPowerTransitions.length);
  for (const t of batch) {
    // `silent` means something else is already narrating this blackout to the
    // room (the ion storm's sky-wide announce, a ghost-mode sabotage emote), so
    // the generic "the lights cut out" line was suppressed. It is NOT a reason to
    // suppress a subscriber: a person swearing at a dead freezer is not a second
    // copy of "the lights cut out", it's the reaction to it. Subscribers that
    // genuinely would duplicate the announce can read the flag and abstain.
    emit('zone.power.changed', t);
  }
}

// Applies the newly computed status/available/capacity to the RAM power_zones
// row. All three are derived state — recomputed from topology + furniture every
// cycle — so they are no longer persisted at all; `zone` IS the live row, and
// mutating it is the write. Callers pass the previous zone.status to
// applyPowerLightEffects BEFORE calling this, so transition detection still sees
// the old value.
function writeZonePower(zone, status, availableKw, capacityKw) {
  zone.status = status;
  zone.available_kw = availableKw;
  zone.capacity_kw = capacityKw;
}

// Sibling of writeZonePower for the generators table. remaining_kw is the
// plant/junction-box allocation left after distribution — derived, recomputed
// every cycle, so it lives in RAM only. A generator written twice in one pass
// (a JB gets a Phase-4 city allocation then a Phase-5 leftover) sees the first
// value on the second call, same as before.
function writeGeneratorRemaining(genRow, remainingKw) {
  if (!genRow) return;
  genRow.remaining_kw = remainingKw;
}

async function simulatePowerNetwork(query, { weatherType, reason = 'unknown', silentBlackout = false, noFaults = false } = {}) {
  // An EMP blacks out every zone at once; one "the lights cut out" line per zone
  // would bury the event's own sky-wide announce, so the caller can mute them.
  const lightOpts = silentBlackout ? { silent: true } : undefined;
  powerSimCounts.set(reason, (powerSimCounts.get(reason) || 0) + 1);
  await refreshTopologyIfDirty(query);
  const allGenerators = [...generatorRows.values()];
  const genById = generatorRows; // rows are mutated in place; remaining_kw is RAM-only
  const loadMultiplier = weatherType === 'snow' ? SNOW_LOAD_MULTIPLIER : 1.0;
  // Global outdoor severity, defined once in the weather plugin and read here via
  // the field snapshot (no duplicated thresholds). Drives storm faults below.
  const severity = weatherFieldSnapshot ? (weatherFieldSnapshot()?.baseSeverity ?? 0) : 0;
  const now = Date.now();
  let anyRecovering = false;

  // ── Phase 1: Resolve generator statuses ─────────────────────────────────
  // city_plant and junction_box are permanent (no fuel). Only player generators
  // consume fuel or stay permanently offline. Severe storms fault individual
  // junction_boxes OFFLINE — the building-level distribution feeds fail before the
  // hardened central plant, giving scattered per-building blackouts rather than a
  // city-wide one — and hold them there for a recovery window (recover_after in
  // flags), so a downed building doesn't snap back the instant the weather eases.
  const updatedStatus = new Map();
  const genLightByZone = new Map(); // zoneId → any portable gen wants its work light on
  // Writes are collected and flushed as a fixed number of batched statements after
  // the loop rather than awaited per generator. The diff-gates below decide WHETHER
  // a row is written exactly as before; this only changes how many round trips that
  // costs. It matters under storm load: every junction_box faults independently, so
  // the naive form was one sequential round trip per faulted box (~100) on the
  // 5-minute storm cadence.
  const wOffline = [];        // id           — destroyed units, status only
  const wStatusFuel = [];     // [id, status, fuel]
  const wStatusFuelFlags = []; // [id, status, fuel, flagsJson]
  for (const gen of allGenerators) {
    // A destroyed unit (its physical furniture was smashed apart) stays dark
    // regardless of type — this is what cuts power to everything downstream.
    //
    // `flags.faulted` is the same OUTCOME from a different cause, and it is a separate
    // flag rather than a second meaning for `destroyed` because the two are repaired by
    // different people: a smashed box is replaced, a faulted one is a maintenance call
    // nobody has answered. Nothing upstream is wrong — the feed is live to the wall and
    // the fault is on this side of it — so it must NOT be expressed by cutting the
    // building off its city plant, which would read as the grid failing to reach a
    // district. Authored as content, so it survives a restart and a deploy; the storm
    // path below stays untouched, being a rolled fault with its own recovery window.
    if (gen.flags?.destroyed || gen.flags?.faulted) {
      updatedStatus.set(gen.id, { ...gen, status: 'offline' });
      if (gen.status !== 'offline') wOffline.push(gen.id);
      gen.status = 'offline'; // keep the RAM row in step — nothing re-SELECTs it
      continue;
    }
    let status = (gen.generator_type === 'player') ? gen.status : 'online';
    if (status === 'flickering') status = 'online';
    let fuelRemaining = gen.fuel_remaining;
    // A portable generator only burns fuel while it's actually running (online).
    // A stopped unit (offline) holds its tank; an empty tank stalls it out.
    if (gen.generator_type === 'player' && gen.fuel_type && status === 'online') {
      fuelRemaining = Math.max(0, fuelRemaining - gen.fuel_burn_rate * 30);
      if (fuelRemaining <= 0) status = 'offline';
    }

    // Storm-fault persistence: honour an active recovery window, expire a lapsed
    // one, and roll a fresh fault only in severe weather. Only city_plant faults.
    let flags = gen.flags || {};
    let flagsChanged = false;
    let inRecovery = false;
    const recoverAfter = flags.recover_after ? new Date(flags.recover_after).getTime() : 0;
    if (recoverAfter && now < recoverAfter) {
      inRecovery = true;
      // Junction boxes fault in ordinary storms; an EMP pulse knocks the CITY
      // PLANTS down too (forceGridBlackout), which is why this holds anything
      // that isn't a player's own portable unit.
      if (gen.generator_type !== 'player') status = 'offline';        // still knocked out
      anyRecovering = true;
    } else if (recoverAfter) {
      const { recover_after, ...rest } = flags;                       // window elapsed — clear the scar
      flags = rest; flagsChanged = true;
    }
    // `noFaults`: a lightning resim already decided which boxes went; rolling the
    // ordinary storm faults again on every strike would multiply the fault rate.
    if (gen.generator_type === 'junction_box' && !inRecovery && status !== 'offline' && !noFaults
        && severity >= STORM_FAULT_SEVERITY && Math.random() < STORM_GENERATOR_FAULT_CHANCE * severity) {
      status = 'offline';
      const recoverMs = (STORM_RECOVER_BASE_MIN + severity * STORM_RECOVER_SPAN_MIN) * 60_000;
      flags = { ...flags, recover_after: new Date(now + recoverMs).toISOString() };
      flagsChanged = true;
      anyRecovering = true;
    }

    // Portable-generator battery + work light. Recharge while running, drain
    // while lit off the battery (stopped), and note the room so its emergency
    // light is applied after the loop (aggregated, so two units don't fight).
    if (gen.generator_type === 'player') {
      const bmax = gen.flags?.battery_max ?? GEN_BATTERY_MAX;
      let battery = gen.flags?.battery ?? bmax;
      if (status === 'online') battery = Math.min(bmax, battery + GEN_BATTERY_RECHARGE);
      else if (battery > 0) battery = Math.max(0, battery - GEN_BATTERY_DRAIN);
      flags = { ...flags, battery, battery_max: bmax };
      flagsChanged = true;
      if (gen.zone_id) {
        const lit = status === 'online' || battery > 0;
        genLightByZone.set(gen.zone_id, (genLightByZone.get(gen.zone_id) || false) || lit);
      }
    }

    updatedStatus.set(gen.id, { ...gen, status, fuel_remaining: fuelRemaining, flags });
    // Diff-gate: city plants and junction boxes are permanent (status always
    // 'online', no fuel), so their status/fuel write is pure churn on a stable
    // grid. flagsChanged means the flags object was rebuilt (storm scar or
    // player-gen battery drift) — still only persist if it actually differs.
    // Generator status/fuel/flags ARE durable (a player's genset burning down
    // has to survive a restart), so unlike the zone columns these still write.
    const stateChanged = gen.status !== status || Number(gen.fuel_remaining) !== Number(fuelRemaining);
    if (flagsChanged) {
      if (stateChanged || JSON.stringify(gen.flags ?? {}) !== JSON.stringify(flags ?? {})) {
        wStatusFuelFlags.push([gen.id, status, fuelRemaining, JSON.stringify(flags)]);
      }
    } else if (stateChanged) {
      wStatusFuel.push([gen.id, status, fuelRemaining]);
    }
    // The RAM row is the only basis the next cycle's diff-gate compares against
    // (nothing re-SELECTs generators any more), so it must carry the new values
    // whether or not they were persisted.
    gen.status = status;
    gen.fuel_remaining = fuelRemaining;
    gen.flags = flags;
  }
  // Flush the collected generator writes — at most three statements regardless of
  // how many units changed. The two shapes stay separate on purpose: the
  // status+fuel form must NOT touch flags — its diff-gate never established that
  // flags moved, so folding it in would widen what that branch claims to persist.
  // Columns are cast explicitly — a bare VALUES list gives Postgres nothing to
  // infer parameter types from.
  if (wOffline.length) {
    await query(`UPDATE generators SET status='offline' WHERE id = ANY($1)`, [wOffline]);
  }
  if (wStatusFuel.length) {
    const vals = wStatusFuel.map((_, i) => `($${i*3+1}::text, $${i*3+2}::text, $${i*3+3}::real)`).join(',');
    await query(
      `UPDATE generators g SET status = v.status, fuel_remaining = v.fuel
         FROM (VALUES ${vals}) AS v(id, status, fuel)
        WHERE g.id = v.id`,
      wStatusFuel.flat()
    );
  }
  if (wStatusFuelFlags.length) {
    const vals = wStatusFuelFlags.map((_, i) => `($${i*4+1}::text, $${i*4+2}::text, $${i*4+3}::numeric, $${i*4+4}::jsonb)`).join(',');
    await query(
      `UPDATE generators g SET status = v.status, fuel_remaining = v.fuel, flags = v.flags
         FROM (VALUES ${vals}) AS v(id, status, fuel, flags)
        WHERE g.id = v.id`,
      wStatusFuelFlags.flat()
    );
  }
  stormFaultActive = anyRecovering;

  // Drive each portable generator's room emergency light off its battery/run
  // state. We only ever write zones that hold a portable generator, so this
  // owns nothing else's lighting. This is what lets a unit dropped in a
  // blacked-out room light itself before it back-feeds the building's fixtures.
  for (const [zoneId, lit] of genLightByZone) {
    lightingFor(zoneId).has_emergency_lighting = lit ? 1 : 0;
  }

  // ── Phase 2: Recalculate zone loads from active furniture ────────────────
  // Streetlights are always counted as drawing power when it's dark, regardless
  // of light_on — this prevents demand oscillation where lights turning off drops
  // demand to 0, causing the zone to flip to 'powered' and back on every tick.
  for (const z of powerZones.values()) z.current_load_kw = computeZoneLoad(z.id);
  // Sync fixture counts and total lumens so visibility is always based on current light_on state.
  // Only zones that actually hold a lit fixture are touched, matching the GROUP BY
  // this replaced — a zone with nothing lit keeps its previous counts, which
  // applyPowerLightEffects zeroes explicitly when it cuts a zone's power.
  for (const zoneId of powerZones.keys()) {
    const { cnt, lm } = computeZoneLighting(zoneId);
    if (!cnt) continue;
    const row = lightingFor(zoneId);
    row.fixture_count = cnt;
    row.total_lumens = lm;
  }
  const allZones = [...powerZones.values()];
  const zonesByGen = new Map();
  for (const z of allZones) {
    const key = z.generator_id ?? '__orphan__';
    if (!zonesByGen.has(key)) zonesByGen.set(key, []);
    zonesByGen.get(key).push(z);
  }

  // ── Phase 3: Calculate each junction box's aggregate demand ─────────────
  // A junction box's "ask" to its city plant = sum of its building zone loads,
  // capped at the junction box's own throughput rating.
  const jbDemand = new Map(); // jbId → watts demanded from city plant
  for (const gen of allGenerators) {
    if (gen.generator_type !== 'junction_box') continue;
    // A faulted/destroyed junction box draws nothing — don't let its dead load
    // consume city-plant capacity that Phase 5 would then discard.
    if (updatedStatus.get(gen.id)?.status === 'offline') { jbDemand.set(gen.id, 0); continue; }
    const jbZones = zonesByGen.get(gen.id) || [];
    const raw = jbZones.reduce((s, z) => s + (z.current_load_kw ?? 0), 0) * loadMultiplier;
    jbDemand.set(gen.id, Math.min(raw, gen.capacity_kw));
  }

  // ── Phase 4: City plant distributes to outdoor zones + junction boxes ────
  const jbAlloc = new Map(); // jbId → watts allocated by city plant
  const cityPlants = allGenerators.filter(g => g.generator_type === 'city_plant');

  for (const cp of cityPlants) {
    const cpSt = updatedStatus.get(cp.id);
    const directZones = zonesByGen.get(cp.id) || [];
    const connectedJBs = allGenerators.filter(g =>
      g.generator_type === 'junction_box' && g.city_generator_id === cp.id
    );

    if (!cpSt || cpSt.status === 'offline' || Number(cpSt.capacity_kw) === 0) {
      // City plant down — kill everything it feeds.
      writeGeneratorRemaining(cp, 0);
      for (const z of directZones) {
        const cap = z.max_capacity_kw ?? 1000;
        const prev_z = z.status; // capture before writeZonePower mutates the row
        writeZonePower(z, 'offline', 0, cap);
        await applyPowerLightEffects(z.id, prev_z, 'offline', 0, cap, lightOpts);
      }
      for (const jb of connectedJBs) {
        jbAlloc.set(jb.id, 0);
        writeGeneratorRemaining(jb, 0);
      }
      continue;
    }

    // Build a unified consumer list: direct outdoor zones + junction boxes.
    // Shuffle randomly — plant distributes in a different order each tick so
    // brownout load rotates naturally, causing the flicker effect on equipment.
    const consumers = [
      ...directZones.map(z => ({
        kind: 'zone', id: z.id, zone: z,
        demand: (z.current_load_kw ?? 0) * loadMultiplier,
        ceiling: z.max_capacity_kw ?? 1000,
      })),
      ...connectedJBs.map(jb => ({
        kind: 'jb', id: jb.id,
        demand: jbDemand.get(jb.id) ?? 0,
        ceiling: jb.capacity_kw,
      })),
    ];
    for (let i = consumers.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [consumers[i], consumers[j]] = [consumers[j], consumers[i]];
    }

    let pool = cpSt.capacity_kw;
    for (const c of consumers) {
      const ask  = Math.min(c.demand, c.ceiling);
      const alloc = Math.min(ask, Math.max(0, pool));
      pool -= alloc;
      if (c.kind === 'zone') {
        const { zone, demand, ceiling } = c;
        const status = demand === 0 ? 'powered'
          : alloc <= 0 ? 'offline'
          : alloc + POWER_KW_EPSILON < demand ? 'overloaded'
          : 'powered';
        const prev_zone = zone.status; // capture before writeZonePower mutates the row
        writeZonePower(zone, status, alloc, ceiling);
        await applyPowerLightEffects(zone.id, prev_zone, status, alloc, ceiling, lightOpts);
      } else {
        jbAlloc.set(c.id, alloc);
        writeGeneratorRemaining(genById.get(c.id), alloc);
      }
    }
    writeGeneratorRemaining(cp, Math.max(0, pool));
  }

  // ── Phase 5: Junction boxes distribute their city-plant allocation ───────
  for (const gen of allGenerators) {
    if (gen.generator_type !== 'junction_box') continue;
    const jbSt = updatedStatus.get(gen.id);
    const cityAlloc = jbAlloc.get(gen.id) ?? 0;
    const jbZones = zonesByGen.get(gen.id) || [];
    const jbTotalDemand = jbDemand.get(gen.id) ?? 0;

    // Backup power: portable player generators plugged into this junction box
    // (flags.junction_box_id) that are running with fuel left. Their pooled
    // capacity feeds the building whenever the city plant can't — the outage a
    // player rides out on a generator. A physically destroyed panel can't
    // distribute, so a smashed junction box voids the backup.
    let backupKw = 0;
    if (!gen.flags?.destroyed) {
      for (const pg of allGenerators) {
        if (pg.generator_type !== 'player' || pg.flags?.junction_box_id !== gen.id) continue;
        const pst = updatedStatus.get(pg.id);
        if (pst?.status === 'online' && (pst.fuel_remaining ?? 0) > 0) backupKw += pg.capacity_kw || 0;
      }
    }

    // City feed is down when the JB is offline, or it had demand but the plant
    // gave it nothing. Fall back to plugged-in generator power if there is any.
    // (`offgrid`: there is no city feed, so it's down whatever it wants. Going by demand, a ship with every lamp switched
    // off read as powered with no generator running, and the first lamp switched on blacked her out.)
    const cityDown = !jbSt || jbSt.status === 'offline' || ((jbTotalDemand > 0 || !!gen.flags?.offgrid) && cityAlloc <= 0);
    const onBackup = cityDown && backupKw > 0;
    const allocation = cityDown ? backupKw : cityAlloc;

    // Only mark building offline if the JB itself is down, or it had demand but
    // the city plant gave it nothing — and no backup generator is carrying it.
    if (cityDown && !onBackup) {
      for (const z of jbZones) {
        const cap = z.max_capacity_kw ?? 1000;
        const prev_z = z.status; // capture before writeZonePower mutates the row
        writeZonePower(z, 'offline', 0, cap);
        await applyPowerLightEffects(z.id, prev_z, 'offline', 0, cap, lightOpts);
      }
      if (jbSt) writeGeneratorRemaining(gen, 0);
      continue;
    }

    const sorted = [...jbZones];
    for (let i = sorted.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [sorted[i], sorted[j]] = [sorted[j], sorted[i]];
    }
    let pool = allocation;
    for (const zone of sorted) {
      const demand  = (zone.current_load_kw ?? 0) * loadMultiplier;
      const ceiling = zone.max_capacity_kw ?? 1000;
      const ask     = Math.min(demand, ceiling);
      const alloc   = Math.min(ask, Math.max(0, pool));
      pool -= alloc;
      const status = demand === 0 ? 'powered'
        : alloc <= 0 ? 'offline'
        : alloc + POWER_KW_EPSILON < demand ? 'overloaded'
        : 'powered';
      const prev_zone = zone.status; // capture before writeZonePower mutates the row
      writeZonePower(zone, status, alloc, ceiling);
      await applyPowerLightEffects(zone.id, prev_zone, status, alloc, ceiling, lightOpts);
    }
    writeGeneratorRemaining(gen, Math.max(0, pool));
  }

  // ── Phase 6: Orphan zones (no valid generator_id) go offline ────────────
  for (const z of (zonesByGen.get('__orphan__') || [])) {
    const cap = z.max_capacity_kw ?? 1000;
    const prev_z = z.status; // capture before writeZonePower mutates the row
    writeZonePower(z, 'offline', 0, cap);
    await applyPowerLightEffects(z.id, prev_z, 'offline', 0, cap, lightOpts);
  }

  reconcileDevicePower();
}

// Tracks the last-known operational state of each destructible power device
// (generator / junction box) so we fire a one-shot event — the power-up/down
// sound + flash — only on a transition, never every tick. Operational is keyed
// on the device's own zone power status, which uniformly captures both a smashed
// unit (its generator offlines → zone dark) and an upstream blackout.
const _devicePowerState = new Map(); // furnitureId -> boolean

// Runs at the end of every power cycle. Reads the power_zones RAM rows rather
// than state.zones, because state.zones isn't rebuilt until after the sim
// returns — the rows here already carry this cycle's freshly computed status,
// which is what the DB read this replaced was picking up.
function reconcileDevicePower() {
  for (const f of world.furniture.values()) {
    if (f.hp_max == null) continue;
    const zoneStatus = powerZones.get(f.zone_id)?.status ?? 'offline';
    const destroyed = (f.hp ?? 1) <= 0;
    const operational = !destroyed && zoneStatus === 'powered';
    const prev = _devicePowerState.get(f.id);
    _devicePowerState.set(f.id, operational);
    if (prev === undefined || prev === operational) continue; // first sight / no change
    emit('device.power.changed', {
      zoneId: f.zone_id, deviceId: f.id, name: f.name,
      deviceType: f.object_type, operational,
    });
  }
}

// ---------------------------------------------------------------------------
// Visibility
// ---------------------------------------------------------------------------

/**
 * Visibility = max(ambient, artificial) × weather × fog
 *
 * GDD §7 diagrams this as a straight product (Ambient × Artificial × Weather
 * × Fog). Taken literally, that zeroes out daytime visibility in any zone
 * with its lights off (artificial = 0) — clearly not the intent. Light
 * sources are combined with max() instead — the brighter of sun-or-bulb
 * wins — and weather/fog then act as a shared multiplicative dampener on top
 * of whatever light is present. This preserves every documented interaction
 * (storms/fog/snow reduce visibility; no power + night = true darkness;
 * daylight is unaffected by indoor light switches) without the degenerate
 * zero case the literal formula produces.
 */
export function getZoneVisibility(zoneId) {
  // Self-luminous zones (zones.flags.always_lit) are lit by their own nature, not
  // by power, windows, or daylight — so they short-circuit BEFORE the power-sim
  // lookup below (which only knows zones that have a power_zones row). Loaded once
  // at init from the zones table, so it works for any zone, powered or not.
  //
  // ⚠ THE SET IS A DB SNAPSHOT, SO IT CANNOT SEE A TRANSIENT ZONE. Dreamscape and
  // void-crossing rooms are registered into world.zones at runtime and have no
  // zones row to have been in that query — so a dream room, built always_lit
  // precisely so it needs no light system, fell through to the power sim, found no
  // row, took the outdoor ambient, and came out PITCH DARK at night. Which is when
  // people sleep: the dream rendered as "It is completely dark here" over its own
  // exits for most of the hours it can happen in. The live flag is the same value
  // the query reads, so consulting it is a superset rather than a second source.
  //
  // `needs_power` beside it: lit, as long as the room has mains. A ship with both her generators down is dark aboard.
  const own = world.zones.get(zoneId)?.flags;
  if ((state.alwaysLitZones?.has(zoneId) || own?.always_lit) && !(own?.needs_power && getZonePowerStatus(zoneId) === 'offline')) {
    return {
      visibility: 0.85, category: 'bright',
      ambientLight: 0.85, artificialLight: 0.85, windowLight: 0,
      outdoor: false, weatherType: state.weatherType,
      precipType: 'none', precipRate: 0, cloudCover: 0,
      windKph: getZoneWindKph(zoneId),
    };
  }
  const zone = state.zones.get(zoneId);
  const artificial = zone ? zone.artificialLight : 0;

  // Interior zones (is_apartment / is_interior flag) don't receive outdoor
  // ambient directly — only through windows. Exterior zones use global ambient.
  const windowLight = getWindowLightContribution(zoneId);
  const isInterior = isIndoorZone(zone);
  const ambientContrib = isInterior ? windowLight : state.ambientLight;

  // A light beacon floods this tile to full brightness regardless of night, power,
  // or weather — the source tile and its grid neighbours (see loadBeaconLitZones).
  const beaconLit = state.beaconLitZones?.has(zoneId);
  const effectiveLight = Math.max(ambientContrib, artificial);
  const weatherFactor = WEATHER_VISIBILITY_FACTOR[state.weatherType] ?? 1.0;
  const fogFactor = FOG_FACTOR[state.weatherType] ?? DEFAULT_FOG_FACTOR;
  // Interior zones aren't directly affected by outdoor weather/fog —
  // that attenuation was already applied inside getWindowLightContribution.
  let envFactor = isInterior ? 1.0 : weatherFactor * fogFactor;
  // Outdoor zones under a local cloud/precip cell get extra attenuation so a
  // passing storm dims that tile specifically. Fog/ash/haze stay global.
  const f = isInterior ? null : fieldAt(zoneId);
  if (!isInterior && f) {
    const activePrecip = state.currentPrecip !== 'none' ? f.precipRate : 0;
    const localCloudFactor = clamp01(1 - 0.5 * f.cloudCover - 0.4 * activePrecip);
    envFactor = Math.min(envFactor, localCloudFactor);
  }
  const visibility = beaconLit ? 1.0 : clamp01(effectiveLight * envFactor);

  // 8-step light ladder, brightest → darkest. The bright half is finer-grained
  // (blazing/bright/clear) so well-lit zones read with more nuance; the dark
  // half adds gloomy (between dim and dark) and murk (between dark and black).
  // Consumers: describe.js render gating, client HUD LIGHT_CATS, lightview.
  let category;
  if (visibility === 0) category = 'pitch_dark';
  else if (visibility >= 0.90) category = 'blazing';
  else if (visibility >= 0.75) category = 'bright';
  else if (visibility >= 0.60) category = 'clear';
  else if (visibility >= 0.42) category = 'dim';
  else if (visibility >= 0.26) category = 'gloomy';
  else if (visibility >= 0.10) category = 'dark';
  else category = 'murk';

  // Local outdoor weather so the client can drive its immersion overlay the
  // instant a room is entered (the 30s zoneTempTick still keeps it live). Indoor
  // zones report outdoor:false → the client suppresses the effect. Additive keys;
  // existing consumers read only visibility/category.
  const lp = isInterior ? DRY : getZonePrecip(zoneId);
  return {
    visibility, category, ambientLight: ambientContrib, artificialLight: artificial, windowLight,
    // READABILITY, not perception. `daylight` is the raw sky level and `buried`
    // is "there is no sky above this room at all" — the client's low-light text
    // filter lifts its floor a little by day, on the reasoning that a dark room
    // with any daylight around it is a room you can still read in.
    //
    // Deliberately NOT folded into `visibility`: that number feeds combat
    // to-hit, the stealth notice roll and what `look` shows you, so brightening
    // it to fix legibility would quietly rebalance three systems. The dark room
    // stays exactly as dangerous; it is only the text that gets easier to read.
    daylight: state.ambientLight,
    buried: skyVantage(zoneId) === 'buried',
    outdoor: !isInterior,
    weatherType: state.weatherType,
    // The tile's own precipitation, the same answer the 30s zoneTempTick gives. This sent the
    // day's headline TYPE, so a tile between cells drew the overlay's rain for the moment
    // between entering it and the next tick.
    precipType: lp.precipType,
    precipRate: lp.precipRate,
    cloudCover: f ? f.cloudCover : 0,
    windKph: getZoneWindKph(zoneId),
    // The HUD's current-weather line for this tile (getZoneWeather), so the label beside the
    // clock says what is falling HERE. The per-minute clockTick carries the city's.
    ...(isInterior ? {} : currentWeatherKeys(zoneId)),
  };
}

// The three keys getZoneVisibility and the 30s zoneTempTick both send for a tile's HUD line.
function currentWeatherKeys(zoneId) {
  const zw = getZoneWeather(zoneId);
  return { current: zw.current, currentIcon: zw.icon, currentIntensity: zw.intensity };
}

// Ordered light ladder (dimmest → brightest), matching the category thresholds
// in getZoneVisibility. Exposed so a per-player light source (a carried, lit
// flashlight) can raise how bright THIS player perceives a room without
// duplicating the ladder. See plugins/flashlight.
export const LIGHT_LADDER = ['pitch_dark', 'murk', 'dark', 'gloomy', 'dim', 'clear', 'bright', 'blazing'];
// The visibility value at the bottom of each category band (from getZoneVisibility).
const CATEGORY_MIN_VIS = { pitch_dark: 0, murk: 0.05, dark: 0.10, gloomy: 0.26, dim: 0.42, clear: 0.60, bright: 0.75, blazing: 0.90 };

// Return a copy of `vis` raised to at least `floorCategory`. If it's already that
// bright or brighter (or either category is unknown), returns `vis` unchanged.
// Move `vis` up or down the ladder by whole steps. Used by sight acuity: a keen
// eye reads a gloomy room as dim, a dark one as gloomy; smoked lenses do the
// reverse. Unlike floorVisibility this is RELATIVE, so it composes with whatever
// a light source already did rather than overriding it — a keen-eyed player with
// a flashlight gets both.
export function shiftVisibility(vis, steps) {
  const cur = LIGHT_LADDER.indexOf(vis?.category);
  if (cur < 0 || !steps) return vis;
  const tgt = Math.max(0, Math.min(LIGHT_LADDER.length - 1, cur + steps));
  if (tgt === cur) return vis;
  const category = LIGHT_LADDER[tgt];
  return { ...vis, category, visibility: CATEGORY_MIN_VIS[category] };
}

export function floorVisibility(vis, floorCategory) {
  const cur = LIGHT_LADDER.indexOf(vis.category);
  const tgt = LIGHT_LADDER.indexOf(floorCategory);
  if (cur < 0 || tgt < 0 || tgt <= cur) return vis;
  return { ...vis, category: floorCategory, visibility: Math.max(vis.visibility || 0, CATEGORY_MIN_VIS[floorCategory]) };
}

// To-hit penalty from darkness: every ladder step dimmer than `clear` is −1,
// bottoming out at −5 in pitch dark. Brighter-than-clear rooms give no bonus —
// darkness only ever hurts. Combat reads this per-attacker (combat.js), using
// the attacker's own perceived light (a carried flashlight can lift it).
const LIGHT_HIT_BASELINE = 'clear';
export function lightHitPenalty(category) {
  const base = LIGHT_LADDER.indexOf(LIGHT_HIT_BASELINE);
  const idx = LIGHT_LADDER.indexOf(category);
  if (idx < 0 || base < 0) return 0;
  return Math.min(0, idx - base);
}

// ---------------------------------------------------------------------------
// HUD / Forecast / Power accessors
// ---------------------------------------------------------------------------

export function getHUDPayload() {
  const phase = phaseForMinutes(state.minutes);
  return {
    date: state.date,
    time: formatHHMM(state.minutes),
    dayOfWeek: state.dayOfWeek,
    season: state.season,
    // Tonight's moon, alongside the other facts DERIVED from the date rather than stored beside
    // it. On the HUD payload rather than somewhere flight-specific because every canopy in the
    // world reads this snapshot — the yacht helm gets the same moon as the cockpit for free.
    moonPhase: getMoonPhase(),
    weatherType: state.weatherType,
    weatherIcon: WEATHER_ICON[state.weatherType],
    windKph: state.forecast[0]?.windKph ?? 0,
    humidityPct: state.forecast[0]?.humidityPct ?? null,
    feelsLikeC: apparentTemperature(state.tempC + diurnalOffset(state.minutes), state.forecast[0]?.windKph ?? 0, state.forecast[0]?.humidityPct ?? null),
    tempC: state.tempC + diurnalOffset(state.minutes),
    tempF: Math.round(((state.tempC + diurnalOffset(state.minutes)) * 9) / 5 + 32),
    timePhase: phase.name,
    timeIcon: phase.icon,
    frozen: state.frozen,
    timeScale: state.timeScale,
    weatherOverrideActive: state.weatherOverrideActive,
    activeClimateProfileId: state.activeClimateProfileId,
    currentWeatherType: state.currentPrecip !== 'none'
      ? state.currentPrecip
      : (PRECIP_FORECAST_TYPES.has(state.weatherType) ? 'cloudy' : state.weatherType),
    currentWeatherIcon: WEATHER_ICON[state.currentPrecip !== 'none'
      ? state.currentPrecip
      : (PRECIP_FORECAST_TYPES.has(state.weatherType) ? 'cloudy' : state.weatherType)],
    currentIntensity: currentIntensityLabel(),
    powerSimCounts: Object.fromEntries(powerSimCounts),
    overloadSince,
  };
}

export function getForecast() {
  return state.forecast.map((f) => ({ ...f, icon: WEATHER_ICON[f.weatherType] }));
}

// Setter used by the weather plugin to update in-memory weather state.
// Keep weather logic in the plugin; keep state here where the rest of the
// engine can read it without importing the plugin.
export function setWeatherState(weatherType, tempC, forecast) {
  // close the ground's stretch at the old temperature before the thaw rate moves (as setCurrentPrecip does)
  if (tempC !== undefined && tempC !== state.tempC) groundAccum();
  if (weatherType !== undefined) state.weatherType = weatherType;
  if (tempC !== undefined) state.tempC = tempC;
  if (forecast !== undefined) state.forecast = forecast;
}

// Setter used by the clothing-wetness plugin to update live precipitation state.
// Separate from the daily forecast weatherType — this changes every 30-min tick.
export function setCurrentPrecip(type, rate) {
  // ⚠ BRING THE GROUND UP TO DATE BEFORE THE RATE MOVES. groundAccum integrates one constant-rate
  // stretch at a time, exactly, so every change of rate has to close the stretch before it. Skip
  // this and the whole interval since the last read is integrated at the NEW rate — a shower that
  // has just stopped would still be filling the gutters for as long as nobody asked.
  groundAccum();
  state.currentPrecip = type ?? 'none';
  state.precipRate    = rate ?? 0;
}

// ── HOW WET / HOW DEEP THE GROUND IS, SERVER-SIDE ────────────────────────────
//
// ⚠ THIS EXISTS TO SEED A CLIENT, AND FOR NOTHING ELSE YET. The renderer has integrated its own
// wetness, ponding and snow depth since each was built, and every one of them started at ZERO on
// page load — so a player logging in ten minutes into a blizzard stood on bare summer grass beside
// somebody standing in snow, and they did not converge until it thawed. The numbers below are
// shipped with the sky (plugins/flight/state.js) and adopted once by each client.
//
// ⚠ AND IT IS LAZY, NOT A TICK. It is the same idiom bionic heat and NPC relations use: the state
// is a base plus a timestamp, and the integral from one to the other is arithmetic. A tick would
// buy nothing — nobody reads this except a packet that is already being built — and would cost a
// scheduler slot that runs whether or not anyone is flying.
//
// ⚠ RAM ONLY, deliberately. Its durable residue is the weather itself: a restart takes the ground
// back to dry and bare, which is wrong for a few minutes and is much cheaper than a DB write on a
// path that has no other reason to touch one. See the persistence tiers in docs/architecture.md.
const GROUND = freshGround();
let GROUND_AT = Date.now();

/**
 * The ground as it stands now, integrated forward from the last call.
 *
 * ⚠ IT READS THE HEADLINE ONLY, which is the right half for a seed. The renderer refines this with
 * the weather CELL the player is standing under; the server's answer is the day's own
 * precipitation, which is what every client agrees about and therefore what they should all start
 * from. `fallRates` with no local type is exactly that.
 */
export function groundAccum(now = Date.now()) {
  const dt = Math.max(0, (now - GROUND_AT) / 1000);   // ⚠ floored: a clock stepping backwards would run the exponentials the wrong way
  GROUND_AT = now;
  const frozen = groundFrozen();
  if (dt > 0) stepGround(GROUND, dt, { ...fallRates(state.currentPrecip, null, 0), frozen });
  return { wet: GROUND.wet, pond: GROUND.pond, snow: GROUND.snow, fell: GROUND.fell, frozen };
}

// How frozen the ground is now, from the air temperature the HUD shows.
const groundFrozen = () => frozenness(state.tempC + diurnalOffset(state.minutes));

// ⚠ SAVED ON THE CLOCK WRITE, NEVER ON ITS OWN. The ground rides the world_clock UPDATE the
// 30-minute boundary already makes, so it costs no extra round trip, and a restart picks up the
// snow that was lying instead of starting bare. `at` is the wall clock it was true at.
function groundForSave() {
  const g = groundAccum();
  return JSON.stringify({ wet: g.wet, pond: g.pond, snow: g.snow, fell: g.fell, at: GROUND_AT });
}

// At boot: adopt the saved ground and thaw it across the time the server was down. Nothing is
// known about what fell while it was off, so that stretch is integrated as dry at today's
// temperature: a frozen city keeps its snow over a restart and a mild one has lost it.
function restoreGround(saved, now = Date.now()) {
  if (!saved || typeof saved !== 'object') return;
  for (const k of ['wet', 'pond', 'snow', 'fell']) if (Number.isFinite(saved[k])) GROUND[k] = saved[k];
  const at = Number.isFinite(saved.at) ? Math.min(saved.at, now) : now;
  stepGround(GROUND, (now - at) / 1000, { ...fallRates('none', null, 0), frozen: groundFrozen() });
  GROUND_AT = now;
}

// ---------------------------------------------------------------------------
// Per-zone weather field
//
// The weather plugin owns a moving field of cloud/storm cells over the outdoor
// map (map_world). It injects a synchronous sampler here at boot; the engine
// samples it without importing the plugin — mirroring the setWeatherState /
// rollAndSetCurrentPrecip injection style. If no sampler is registered (field
// disabled), every per-zone path below falls back to the global weather.
// ---------------------------------------------------------------------------
let sampleField = null;             // (gridX, gridY) => { cloudCover, precipRate, precipType, tempOffset, stormIntensity, severity }
let weatherFieldSnapshot = null;    // () => { bounds, systems[] } — for the dev map
let advanceWeatherField = null;     // () => void — advect one step

export function registerWeatherField(fn)          { sampleField = fn; }
export function registerWeatherFieldSnapshot(fn)  { weatherFieldSnapshot = fn; }
export function registerWeatherFieldAdvance(fn)   { advanceWeatherField = fn; }

// Public read of the weather field (moving cloud/precip/storm cells + map bounds),
// for callers that project it themselves — e.g. the flight sim renders these cells
// as the actual clouds/rain out the canopy and advects them client-side. Empty when
// the field plugin isn't wired.
export function getWeatherFieldSnapshot(gx = null, gy = null) {
  return weatherFieldSnapshot ? weatherFieldSnapshot(gx, gy) : { bounds: null, systems: [] };
}

// Named-event lifecycle (step 7): the weather plugin owns the events; the engine
// drives them. weatherEventStep() is called on the 30s tick and returns announce
// lines to broadcast; weatherEventTrigger(type) starts one on demand (dev tool).
let weatherEventStep = null;        // () => string[]  (announce lines this step)
let weatherEventTrigger = null;     // (type) => { ok, line?, label?, error? }
let weatherRegionRefresh = null;    // async () => void — rebuild the per-region climate boxes
export function registerWeatherEventStep(fn)     { weatherEventStep = fn; }
export function registerWeatherEventTrigger(fn)  { weatherEventTrigger = fn; }
// What is running RIGHT NOW, if anything — { type, phase } | null. Added so the
// dev panel can show whether a hero event is live instead of guessing: without
// it the panel could offer a trigger but never report the result, which is the
// kind of control that makes you press it twice.
let weatherEventCurrent = null;     // () => { type, phase } | null
export function registerWeatherEventCurrent(fn)  { weatherEventCurrent = fn; }
export function activeWeatherEvent() { return weatherEventCurrent ? weatherEventCurrent() : null; }
export function registerWeatherRegionRefresh(fn) { weatherRegionRefresh = fn; }

// ── Can you see the sky from here? ───────────────────────────────────────────
//
// FOUR answers, because a hero weather event is announced as a thing you are
// LOOKING AT and the announce used to go to everybody: a player in a windowless
// bathroom was told that a sick green glow was crawling up the horizon.
//
//   open    outdoors or on an open deck → the authored `line`, unchanged
//   window  indoors, with a window you can see out of → the `window` variant:
//           the same sky, framed. You are watching it rather than standing in
//           it, and the line says so — weather you are looking at through glass
//           is not weather happening to you, and a player who went inside
//           deserves to be told the difference
//   sealed  indoors with no view out → the `inside` variant: same beat, told as
//           what reaches you through a wall
//   buried  below ground → nothing at all. The Under has no horizon and no roof
//           to hear rain on, so a line about either is fiction.
//
// A WINDOW IS SEE-THROUGH by the same rule the light sim already uses: it must
// face outdoors (no `zone_exterior`) and be unobstructed (curtain open, or the
// glass broken). So drawing the curtain against an acid storm drops you to
// `sealed`, which is what a player would expect it to do.
//
// Unknown zone ⇒ `open`. This is the only announce a hero event gets, so the
// failure mode of a zone the engine can't place must be saying too much rather
// than leaving somebody standing in an ion storm nobody mentioned.
export function skyVantage(zoneId) {
  const z = world.zones.get(zoneId);
  if (!z) return 'open';
  if ((z.grid_z ?? 0) < 0) return 'buried';
  if (!isIndoorZone(z)) return 'open';
  return hasSkyWindow(zoneId) ? 'window' : 'sealed';
}

function hasSkyWindow(zoneId) {
  const w = windowRowFor(zoneId);
  return !!w && (!!w.curtain_open || w.glass_state === 'broken');
}

// Deliver weather-event announce lines by vantage.
//
// A line may be a plain string — that goes to everybody — or a
// `{ open, window, sealed }` set keyed by vantage, delivered per zone. Occupied
// zones only: nobody is listening in the other five thousand.
function announceWeatherEvent(lines) {
  if (!deps.broadcast || !lines?.length) return;
  const wrap = (line) => ({ type: 'zone_event', message: `<br><span class="weather-event">${line}</span><br>` });
  for (const line of lines) {
    if (typeof line === 'string') { deps.broadcast(wrap(line)); continue; }
    const occupied = deps.getOccupiedZones ? [...deps.getOccupiedZones()] : [];
    for (const zoneId of occupied) {
      // One key per vantage. `buried` has no key by design — it hears nothing.
      const text = line[skyVantage(zoneId)];
      if (text) deps.broadcast(zoneId, wrap(text));
    }
  }
}

// When the active named-event phase changes, tell clients (weather-FX overlay)
// via a `weather_event` WS message and re-emit `weather.event` for the audio
// plugin's event soundscape bed. Change-detected so it fires once per transition.
let lastWeatherEventKey = 'none';
function syncWeatherEventSignal(event) {
  const key = event ? `${event.type}:${event.phase}` : 'none';
  if (key === lastWeatherEventKey) return;
  lastWeatherEventKey = key;
  // A SEVERE event's client signal is global: an ion storm's overlay reaches
  // everybody, because what it is doing to the city reaches everybody. A BENIGN
  // one (a rainbow) is delivered by vantage instead — its whole payload is light,
  // and there is no light nine metres under the street. The plugin tells us which
  // this is; the engine never learns the type names.
  if (deps.broadcast) {
    if (event?.benign) broadcastEventByVantage(event);
    else deps.broadcast({ type: 'weather_event', eventType: event?.type ?? null, phase: event?.phase ?? null });
  }
  emit('weather.event', { type: event?.type ?? null, phase: event?.phase ?? null });
  // The EMP pulse. This is the only change-detected event seam in the file, so
  // it's the one place a "fires exactly once, during the peak" effect can live.
  //
  // NOT AT THE INSTANT THE PEAK BEGINS. The peak line and the blackout landing in
  // the same tick made the storm one beat — sky screams, city dies, done — with
  // no stretch of being IN it. The pulse now falls a minute into the peak, which
  // leaves time to read the sky, decide the lights are about to go, and get
  // somewhere. Re-checked on arrival: a peak that somehow ended early (a dev
  // trigger stepping on it) must not fire a pulse into a clear sky.
  if (event?.type === 'ion_storm' && event.phase === 'peak') {
    clearTimeout(pulseTimer);
    pulseTimer = setTimeout(() => {
      const live = weatherEventCurrent?.();
      if (live?.type === 'ion_storm' && live.phase === 'peak') firePulse();
    }, EMP_PULSE_DELAY_MS);
  } else if (event?.type !== 'ion_storm') {
    clearTimeout(pulseTimer);
    pulseTimer = null;
  }
}
// Per-zone delivery of a benign event's client signal, keyed by the same vantage
// rule the announce prose uses. `buried` is told the event is OVER (a null), not
// left alone: the zones are re-swept every 30s while one is running (below), so
// walking down into The Under mid-rainbow has to take the colour off the room
// text, and walking back up has to put it back. The client's toggle is
// idempotent, so a repeated send costs nothing.
function broadcastEventByVantage(event) {
  if (!deps.broadcast) return;
  const occupied = deps.getOccupiedZones ? [...deps.getOccupiedZones()] : [];
  for (const zoneId of occupied) {
    const seen = event && skyVantage(zoneId) !== 'buried';
    deps.broadcast(zoneId, {
      type: 'weather_event',
      eventType: seen ? event.type : null,
      phase: seen ? event.phase : null,
    });
  }
}

// How far into the peak the grid goes down. The peak runs 240s, so this is the
// first quarter of it spent underneath the thing before it takes the lights.
const EMP_PULSE_DELAY_MS = 60_000;
let pulseTimer = null;

// The moment the sky takes the city's power out. Kept separate from the signal
// above so the ordering is explicit: black the grid out FIRST, then say so, then
// let subscribers (fried gear, augments, aircraft avionics) react to the same beat.
async function firePulse() {
  const minutes = EMP_BLACKOUT_MIN;
  let res = null;
  try { res = await forceGridBlackout({ minutes, reason: 'emp' }); }
  catch (e) { console.error(`[weather] EMP blackout failed: ${e.message}`); }
  // TWO SIDES OF THE EDGE. Now that a pulse takes a section rather than the
  // whole map, "every light in the city dies" is only true if you are standing
  // in it. From outside you watch a piece of the skyline go out, which is the
  // better line of the two and only exists because the blackout has an edge.
  //
  // Nobody outside the blast in a sealed room or underground hears anything:
  // nothing happened to their lights and they cannot see the skyline.
  //
  // ⚠ AND A PULSE THAT DARKENED NOTHING SAYS NOTHING. One that lands out in the
  // void has an epicentre, a reach and consequences, and no feeds in it — so
  // there is no blackout to report and the peak line a minute ago was the beat.
  // Announcing it anyway would tell the whole city its lights had gone while
  // they were plainly still on.
  const darkened = res?.darkened;
  if (darkened && !res.wholeGrid && darkened.size === 0) {
    // nothing went dark — say nothing
  } else if (!darkened || res.wholeGrid) {
    announceWeatherEvent([
      'Every light in the city dies at once. Screens, streetlamps, the hum behind the walls: all of it, gone between one breath and the next.',
    ]);
  } else if (deps.broadcast) {
    const wrap = (line) => ({ type: 'zone_event', message: `<br><span class="weather-event">${line}</span><br>` });
    const occupied = deps.getOccupiedZones ? [...deps.getOccupiedZones()] : [];
    for (const zoneId of occupied) {
      if (darkened.has(zoneId)) {
        deps.broadcast(zoneId, wrap('Every light around you dies at once. Screens, streetlamps, the hum behind the walls: all of it, gone between one breath and the next.'));
      } else if (skyVantage(zoneId) !== 'buried' && skyVantage(zoneId) !== 'sealed') {
        deps.broadcast(zoneId, wrap("Across the rooftops a whole quarter of the city goes out at once, block after block, and doesn't come back."));
      }
    }
  }
  // ⚠ THE PULSE CARRIES ITS OWN FOOTPRINT. Until this it carried a duration and
  // nothing else, so every subscriber's only possible rule was "everybody,
  // everywhere" — which is why a pilot on the far side of the Basin lost their
  // avionics to a storm that took a quarter of Coldwater's lights. Epicentre,
  // reach and the whole-grid flag ride along, and `empReaches` is the one thing
  // that reads them, so a subscriber decides who was IN it without knowing how
  // the blast is shaped.
  const epi = res?.epicentre || null;
  emit('weather.empPulse', {
    minutes,
    mapId: epi?.mapId ?? null,
    x: epi?.x ?? null,
    y: epi?.y ?? null,
    radius: EMP_RADIUS_TILES,
    wholeGrid: !res || !!res.wholeGrid,
  });
}
// How long the grid stays down after a pulse, before generators start coming
// back (jittered per unit inside forceGridBlackout, so recovery is ragged).
const EMP_BLACKOUT_MIN = 6;

// The live named event as { type, phase } | null, for anything that needs to
// render or reason about it outside the change-detected broadcast — the flight
// sim's canopy and hazard roll, the tablet's weather widget. Reads the last
// signalled state rather than asking the plugin, so it's free.
export function getWeatherEvent() {
  if (lastWeatherEventKey === 'none') return null;
  const [type, phase] = lastWeatherEventKey.split(':');
  return { type, phase };
}

// Dev tool: force a named weather event immediately (sibling to devMaxStorm).
export function devTriggerWeatherEvent(type) {
  if (!weatherEventTrigger) return { ok: false, error: 'Weather plugin not loaded' };
  const res = weatherEventTrigger(type);
  if (res?.ok) { announceWeatherEvent(res.line ? [res.line] : []); syncWeatherEventSignal(res.event ?? null); }
  return res;
}

// Dev tool: set (or clear) a region's static climate lean, then rebuild the field's
// per-region boxes so it takes effect live. bias = { temp, dryness } | null.
export async function devSetRegionClimateBias(regionId, bias) {
  if (!regionId) return { ok: false, error: 'region_id is required' };
  if (!deps.query) return { ok: false, error: 'DB unavailable' };
  let value = null;
  if (bias && (Number(bias.temp) || bias.dryness != null)) {
    value = { temp: Number(bias.temp) || 0 };
    if (bias.dryness != null && bias.dryness !== '') value.dryness = Math.max(0, Math.min(1, Number(bias.dryness)));
  }
  const { rowCount } = await deps.query(
    `UPDATE regions SET climate_bias = $2 WHERE id = $1`,
    [regionId, value]
  ).catch(() => ({ rowCount: 0 }));
  if (!rowCount) return { ok: false, error: `Region ${regionId} not found` };
  if (weatherRegionRefresh) await weatherRegionRefresh();
  return { ok: true, climate_bias: value };
}

// Sample the field for an outdoor zone. Returns null for interiors / zones off
// the outdoor map / null coords / when the field is disabled → callers fall back
// to the global model.
function fieldAt(zoneId) {
  const z = state.zones.get(zoneId);
  if (!sampleField || !z || z.mapId !== 'map_world') return null;
  return sampleField(z.gridX, z.gridY);
}

// Which world tile's sky is over this zone, or null when it has none. A map_world zone is its own
// tile. An open_sky interior deck (roofless but on its own building map, e.g. the Echelon's sun
// deck) is climatically outdoors, so it borrows the tile it sits on (world_exit_zone /
// parent_zone); for the yacht that tile moves as she sails. Read off world.zones, the live coords,
// since a deck isn't necessarily in the power model's state.zones. broadcastZoneWeather and
// getZonePrecip both resolve through this, so a deck hears, sees and gets soaked by the same sky.
function skyTileOf(zoneId) {
  const wz = world.zones.get(zoneId);
  if (wz?.map_id === 'map_world' && wz.grid_x != null && wz.grid_y != null) return { gx: wz.grid_x, gy: wz.grid_y };
  if (!wz) {
    const z = state.zones.get(zoneId);
    return z && z.mapId === 'map_world' && z.gridX != null ? { gx: z.gridX, gy: z.gridY } : null;
  }
  if (!wz.flags?.open_sky) return null;
  const worldId = wz.flags.world_exit_zone || wz.parent_zone;
  const ext = worldId ? world.zones.get(worldId) : null;
  if (!ext || ext.map_id !== 'map_world' || ext.grid_x == null) return null;
  return { gx: ext.grid_x, gy: ext.grid_y };
}
function skyFieldAt(zoneId) {
  const t = sampleField ? skyTileOf(zoneId) : null;
  return t ? sampleField(t.gx, t.gy) : null;
}

// What is falling on one tile, given its field sample `f`. The global 30-minute roll is the
// map-wide "is anything falling" switch; the field decides WHERE. Rain falls only under a precip
// or storm cell: between cells the sky is grey (the plugin's baseCloud) and the ground is dry.
// A zone the field can't place (no `f`) falls back to the day's headline.
//
// ⚠ THERE IS NO FLOOR, ON PURPOSE. Until 2026-10-03 a `precipFloor` raised every outdoor tile to
// the day's headline rate, so on a rain day it rained everywhere and the cells only made it
// heavier. It went in because the renderer drew rain everywhere off the headline WORD while the
// audio, gated on the local rate, stayed silent between cells. Now every reader takes this one
// answer (room overlay, HUD, audio, wetness, the flight canopy through `falling`), so they agree
// without it. The cell rate already arrives scaled by any hero event from the plugin's sampler.
//
// ⚠ ONE DERIVATION. getZonePrecip (and through it the per-room visibility payload,
// broadcastZoneWeather and getZoneWeatherType, the per-tile weather WORD for prose and the HUD),
// getPrecipAtGrid and the dev weather map all call this, so they cannot disagree about a tile.
function localPrecip(f) {
  if (state.currentPrecip === 'none') return { precipType: 'none', precipRate: 0 };
  if (!f) return { precipType: state.currentPrecip, precipRate: state.precipRate || 0 };
  const rate = f.precipRate || 0;
  if (rate <= 0) return { precipType: 'none', precipRate: 0 };
  return { precipType: f.precipType && f.precipType !== 'none' ? f.precipType : state.currentPrecip, precipRate: rate };
}

const DRY = Object.freeze({ precipType: 'none', precipRate: 0 });

// Local precipitation for a zone. See localPrecip.
// ⚠ NOTHING FALLS INDOORS. A building zone has no tile of its own, so it used to land on the
// headline fallback and report the day's rain: `wash` found rain to wash in inside a building.
// isIndoorZone is the SSOT for "sheltered", sewers included.
export function getZonePrecip(zoneId) {
  const wz = world.zones.get(zoneId);
  if (wz && isIndoorZone(wz)) return DRY;
  return localPrecip(skyFieldAt(zoneId));
}

// The weather WORD for one zone: what the sky is doing over this tile, in WEATHER_TYPES.
//
// ⚠ state.weatherType IS THE DAY'S HEADLINE, NOT THE SKY OVER YOU. It says 'rain' on every tile of
// a rain day, and since rain only falls under a cell (see localPrecip) that is wrong for most of
// the map. Anything that tells a player what the weather is doing where they stand (the room's
// weather line, `look sky`, ambient lines, emotes, the HUD) asks this instead. A forecast or a
// city-wide report keeps the headline, because that is what it is.
//
// Under a cell it is the day's own word when that agrees on rain or snow, since it says more
// (sleet, blizzard, thunderstorm), and the cell's word otherwise. On a wet day with nothing
// falling here, it is the cloud overhead, which on a wet day is grey. A dry day's word (clear,
// fog, haze, ash, cloudy, overcast) is the same on every tile.
export function getZoneWeatherType(zoneId) {
  return getZoneAsh(zoneId) >= ASH_WORD ? 'ash' : weatherWordFor(getZonePrecip(zoneId), skyFieldAt(zoneId));
}
// The same two questions for a world grid position rather than a zone, for things that move
// between tiles (a truck, an aircraft) and are placed by coordinates.
export function getPrecipAtGrid(gx, gy) {
  return localPrecip(sampleField ? sampleField(gx, gy) : null);
}
export function getWeatherTypeAtGrid(gx, gy) {
  if (getAshAtGrid(gx, gy) >= ASH_WORD) return 'ash';
  const f = sampleField ? sampleField(gx, gy) : null;
  return weatherWordFor(localPrecip(f), f);
}
// ── Ash falling on one place ──
//
// A plugin registers fn(gx, gy) -> 0..1, how thick ash is falling on a world tile right now (plugins/volcano has the only
// one). Past ASH_WORD the tile's weather is 'ash' whatever else is going on over it, rain included, so the room's line, the
// HUD, the ambience, the views and a truck's dirt all follow. A day whose own word is ash is a different thing, and is
// everywhere. Called several times a tick, so a source must be arithmetic: no query, no walk.
const ashSources = [];
export function registerAshSource(fn) { if (typeof fn === 'function') ashSources.push(fn); }
export function getAshAtGrid(gx, gy) {
  let k = 0;
  for (const fn of ashSources) k = Math.max(k, fn(gx, gy) || 0);
  return k;
}
// Nothing falls indoors, as getZonePrecip has it.
export function getZoneAsh(zoneId) {
  const wz = world.zones.get(zoneId);
  if (!ashSources.length || (wz && isIndoorZone(wz))) return 0;
  const t = skyTileOf(zoneId);
  return t ? getAshAtGrid(t.gx, t.gy) : 0;
}
// The day's wind as the renderers have it: `dir` the compass bearing it blows TOWARD (0 = -y north, 90 = +x east). The
// gust and a storm cell's lift are getWindKphAtGrid's. Null with no weather plugin.
export function getDayWind() {
  const w = getWeatherFieldSnapshot().wind;
  return w ? { dir: (Math.atan2(Math.cos(w.angle), -Math.sin(w.angle)) * 180 / Math.PI + 360) % 360, kph: w.kph || 0 } : null;
}

function weatherWordFor({ precipType, precipRate }, f) {
  const day = state.weatherType;
  if (precipRate > 0) {
    const snow = precipType === 'snow';
    if (PRECIP_FORECAST_TYPES.has(day) && (day === 'snow' || day === 'blizzard') === snow) return day;
    return snow ? 'snow' : 'rain';
  }
  if (!PRECIP_FORECAST_TYPES.has(day)) return day;
  const cover = f ? f.cloudCover : 0.72;
  return cover >= 0.5 ? 'overcast' : cover >= 0.2 ? 'cloudy' : 'clear';
}

// The HUD's "current weather" for one zone, in the vocabulary of getHUDPayload's
// `currentWeatherType`: what is falling here ('rain', 'snow', 'acid') or, when nothing is, the
// sky's word. With its icon and an intensity label for this tile's own rate. For anything that
// answers "is it raining on me" (the tablet's place card and wallpaper).
export function getZoneWeather(zoneId) {
  const { precipType, precipRate } = getZonePrecip(zoneId);
  const word = getZoneWeatherType(zoneId), current = precipRate > 0 && word !== 'ash' ? precipType : word;
  let intensity = '';
  if (current === precipType) {
    const r = Math.min(1, Math.max(0.1, Math.round(precipRate * 10) / 10));
    intensity = (precipType === 'snow' ? SNOW_INTENSITY_LABELS : RAIN_INTENSITY_LABELS).get(r) ?? '';
  }
  return { current, icon: WEATHER_ICON[current === 'acid' ? 'rain' : current], intensity };
}

// Local storm intensity (0..1) driving lightning frequency/lethality per tile.
// Field disabled / off-map → uniform fallback matching the old global behaviour.
export function getZoneStormIntensity(zoneId) {
  const f = fieldAt(zoneId);
  if (f) return f.stormIntensity;
  return (state.weatherType === 'thunderstorm' || state.weatherType === 'storm') ? 0.5 : 0;
}

// Local extreme-weather severity (0..1) — the scalar the extreme-weather layer
// (thermal/wind/blackout/breathing channels + telegraph) reads per tile. Field
// disabled / off-map → 0 (indoor and non-outdoor zones are never "severe").
// See docs/systems-weather-extreme.md.
export function getZoneSeverity(zoneId) {
  const f = fieldAt(zoneId);
  return f ? f.severity : 0;
}

// Full outdoor-zone weather snapshot for the dev weather map. Walks every placed
// map_world zone in world.zones (not just those in state.zones). It was a SELECT
// of about 5,400 rows the boot already holds, every 12 s while the panel was open.
export async function getWeatherMap() {
  const snap = weatherFieldSnapshot ? weatherFieldSnapshot() : { bounds: null, systems: [] };
  const base = state.tempC + diurnalOffset(state.minutes);
  const active = state.currentPrecip !== 'none';
  const baseHum = state.forecast[0]?.humidityPct ?? 60;
  const zones = [];
  {
    const rows = [];
    for (const z of world.zones.values()) {
      if (z.map_id !== 'map_world' || z.grid_x == null || z.grid_y == null || (z.grid_z ?? 0) < 0) continue;
      rows.push({ id: z.id, name: z.name, grid_x: z.grid_x, grid_y: z.grid_y, region_id: z.flags?.region_id ?? null });
    }
    for (const z of rows) {
      const f = sampleField ? sampleField(z.grid_x, z.grid_y) : null;
      const cloud  = f ? f.cloudCover : 0;
      // ⚠ BOTH CLOUD CHANNELS, BECAUSE THE MAP AND THE GAME ARE ASKING DIFFERENT QUESTIONS.
      //
      // 'cloud' is EFFECTIVE, the day's baseCloud floor folded in: what a player stands under.
      // 'cloudCell' is the CELL CONTRIBUTION ALONE. At a storm's 0.8 floor every tile reads alike,
      // so an overlay shaded by the effective value went flat and the cells (the only thing on
      // this screen that varies, and the whole reason to open it) disappeared into the floor.
      //
      // Rain has no floor (see localPrecip), so 'precip' is what getZonePrecip and
      // broadcastZoneWeather hand the player AND the cell's own rain. 'precipCell' is the same
      // number, kept because the panel shades by it.
      const lp = f ? localPrecip(f) : { precipType: 'none', precipRate: 0 };
      const precip = lp.precipRate;
      // Day humidity is the floor; tiles under cloud / active precip read damper.
      const localHum = localHumidity(baseHum, cloud, precip);
      zones.push({
        id: z.id, name: z.name, grid_x: z.grid_x, grid_y: z.grid_y, region_id: z.region_id,
        tempC: f ? Math.round(base + f.tempOffset) : Math.round(base),
        cloudCover: cloud,
        cloudCell: f ? (f.cloudCell || 0) : 0,
        precipRate: precip,
        precipCell: precip,
        precipType: lp.precipType,
        humidityPct: localHum,
        severity: f ? f.severity : 0,
      });
    }
  }
  // 'baseCloud' is the cloud floor itself, so the panel's legend can NAME what it has subtracted
  // rather than leaving a dev to wonder why a tile shaded 0 on a day the whole map is under cloud.
  // 'falling' is the 30-minute roll, so a precip overlay with nothing on it can say why.
  return {
    bounds: snap.bounds, systems: snap.systems, zones, regionBias: snap.regionBias || [],
    baseCloud: snap.baseCloud || 0,
    falling: active,
  };
}

// Muffled rain bleed: a tile that isn't directly under a storm cell but sits
// exit-adjacent to one shouldn't go completely silent — it borrows a fainter
// version of the loudest nearby cell, attenuated per hop. Only zones whose own
// local sample is weak bother looking; roofs and other open_sky zones are
// never map_world so they never enter this path — they always get their own
// (unmuffled) sample instead. Walked over the outdoor exit graph the same way
// sounds.js walks zone exits for SFX/yell propagation. Returns the winning
// bleed rate and the hop distance it came from, so the audio layer can spread
// the falloff out (a cell 2 tiles away reads quieter than one 1 tile away).
const MUFFLE_LOCAL_THRESHOLD = 0.12;
const MUFFLE_RADIUS = 2;
const MUFFLE_FALLOFF = 0.45; // per-hop attenuation

function muffledNeighborPrecip(zoneId) {
  const visited = new Set([zoneId]);
  let frontier = [zoneId];
  let best = 0;
  let bestHops = 0;
  for (let hop = 1; hop <= MUFFLE_RADIUS; hop++) {
    const next = [];
    for (const id of frontier) {
      const z = world.zones.get(id);
      if (!z) continue;
      for (const neighborId of neighborZoneIds(z)) {
        if (visited.has(neighborId)) continue;
        visited.add(neighborId);
        next.push(neighborId);
        const nz = world.zones.get(neighborId);
        if (nz && nz.map_id === 'map_world' && nz.grid_x != null && nz.grid_y != null) {
          const nf = sampleField(nz.grid_x, nz.grid_y);
          if (nf && nf.precipRate > 0) {
            const bleed = nf.precipRate * Math.pow(MUFFLE_FALLOFF, hop);
            if (bleed > best) { best = bleed; bestHops = hop; }
          }
        }
      }
    }
    frontier = next;
  }
  return { rate: best, hops: bestHops };
}

// Broadcast local outdoor weather to player-occupied outdoor zones. Additive to
// the existing environment.zoneTempTick — old clients ignore the extra keys.
// Iterates occupied zones only (via deps.getOccupiedZones) so cost scales with
// active players, not world size.
function broadcastZoneWeather(occupied) {
  const { broadcast } = deps;
  if (!broadcast || !sampleField || !occupied) return;
  const base = state.tempC + diurnalOffset(state.minutes);
  const active = state.currentPrecip !== 'none';
  for (const zoneId of occupied) {
    // Which world tile's weather is over this zone: see skyTileOf (open_sky decks borrow theirs).
    const t = skyTileOf(zoneId);
    if (!t) continue;
    const f = sampleField(t.gx, t.gy);
    // What is falling on this tile (getZonePrecip → localPrecip): the cell's own rain, or nothing.
    // Local precip TYPE comes from the field (rain/snow, plus 'acid' where a region or a hero event
    // makes it burn) rather than the global roll, so a passing cell renders and sounds like what it
    // actually is over this exact tile. The overlay, the HUD line and the audio bed all start from
    // this, so they can never disagree: see it → hear it.
    // ⚠ Two words wide, not the fuller list this comment used to name — see precipTypeForFieldTemp.
    const { precipType: localType, precipRate } = getZonePrecip(zoneId);
    // ⚠ THE BLEED IS HEARD, NOT SEEN. A tile beside a downpour borrows a fainter copy of it for the
    // audio bed, so the street next to a shower isn't silent. It used to go to the overlay too,
    // which drew rain on a tile with no cell over it, and rain only falls under a cell.
    let heardRate = precipRate, heardType = localType;
    let muffled = false;
    let muffleHops = 0;
    if (active && precipRate < MUFFLE_LOCAL_THRESHOLD) {
      const { rate: bleed, hops } = muffledNeighborPrecip(zoneId);
      // The bleed carries no type of its own, so it takes the day's headline precip.
      if (bleed > heardRate) { heardRate = bleed; muffled = true; muffleHops = hops; heardType = state.currentPrecip; }
    }
    broadcast(zoneId, {
      type: 'environment.zoneTempTick',
      tempC: Math.round(base + f.tempOffset),
      cloudCover: f.cloudCover,
      precipType: localType,
      precipRate,
      severity: f.severity,
      ...currentWeatherKeys(zoneId),
    });
    // Signal the audio layer what weather ambience this tile is under: the SAME
    // localType/precipRate the FX overlay just got, or a neighbour's bleed when it is louder.
    // The audio plugin runs two reactive beds off this: a precip bed (gated + gain-scaled by
    // precipRate, further cut if `muffled`) and a wind bed (gain-scaled by the day's windKph).
    emit('weather.zoneAmbience', {
      zoneId,
      precipType: heardType,
      active: heardRate > 0,
      precipRate: heardRate,
      windKph: getZoneWindKph(zoneId),
      muffled,
      muffleHops,
    });
  }
}

// Push the per-zone weather NOW, outside the 30s tick.
//
// ⚠ A WEATHER OVERRIDE THAT ONLY BROADCASTS THE HUD PAYLOAD CHANGES NOTHING A PLAYER CAN SEE.
// The client's FX overlay decides rain/snow from its fxPrecipType/fxPrecipRate, and those are
// written by exactly two things: this broadcast, and the per-room visibility fetch. The HUD
// payload carries neither, so 'environment.weatherOverride' moved the text in the corner and
// left the sky alone until the next 30s tick caught up.
//
// And that tick is gated on !state.frozen — with the Time & Weather panel's Freeze button on
// (one control away from Max Storm, and exactly what you press to STUDY the weather), the 30s
// block and the 1m clock tick both stop, so the catch-up never came at all: Max Storm forced a
// rate-1.0 downpour onto every outdoor tile and not one player saw a drop.
//
// Deliberately NOT gated on 'frozen'. A frozen clock means time is not passing; it does not
// mean a dev action is not happening. In-memory only, and it scales with occupied zones.
export function pushZoneWeatherNow() {
  const occupied = deps.getOccupiedZones ? [...deps.getOccupiedZones()] : [];
  if (occupied.length) broadcastZoneWeather(occupied);
}

const WEATHER_DESCRIPTIONS = {
  clear:        ['The sky above is open and clear.', 'A crisp stillness hangs in the air.', 'Pale light cuts through the haze overhead.'],
  cloudy:       ['Broken clouds drift across the sky.', 'Grey-white clouds roll overhead.'],
  overcast:     ['Heavy cloud cover blankets the sky, diffusing what little light reaches the street.', 'The sky is a flat, featureless grey.'],
  rain:         ['Rain falls in a steady drizzle, pooling in the cracks of the pavement.', 'The hiss of rain fills the air.', 'Gutters run with dark water.'],
  sleet:        ['Freezing sleet pelts down, stinging exposed skin.', 'Half-frozen rain rattles against every surface.'],
  thunderstorm: ['Thunder rolls in distant waves overhead.', 'Lightning fractures the sky. A thunderstorm rages.', 'The air smells of ozone. Thunder follows every flicker of lightning.'],
  storm:        ['Wind howls between the buildings, carrying debris.', 'A violent storm tears through the area.', 'The force of the wind makes every step an effort.'],
  snow:         ["Snow falls quietly, softening the city's sharp edges.", 'A thin coat of snow covers everything in sight.', 'Snowflakes spiral down through the amber glow of the streetlights.'],
  blizzard:     ['A blizzard rages, cutting visibility to almost nothing.', 'Snow and wind form a near-solid wall of white.'],
  fog:          ['Thick fog clings to the streets, muffling sound and swallowing distance.', 'Visibility is poor. Shapes dissolve into grey at any distance.'],
  haze:         ['A chemical haze hangs low over the street, yellow-brown and faintly acrid.', 'The air tastes of something industrial. A murky haze obscures the skyline.'],
  ash:          ['Grey ash drifts down from somewhere upwind, coating every surface.', 'A fine layer of ash has settled over everything. The air smells of burning.'],
};

// With a zone, the line is for the sky over that tile (getZoneWeatherType): on a rain day a street
// between showers is grey and dry, and its room text says so. Without one it is the day's headline.
export function getWeatherDescription(zoneId = null) {
  if (!state.ready) return null;
  const descs = WEATHER_DESCRIPTIONS[zoneId != null ? getZoneWeatherType(zoneId) : state.weatherType];
  if (!descs?.length) return null;
  return descs[Math.floor(Math.random() * descs.length)];
}

// Returns the effective temperature for a zone. Indoor zones (is_interior /
// is_apartment) return their HVAC-simulated temp; outdoor zones return the
// global outdoor temp with diurnal offset.
// ── Heat sources ─────────────────────────────────────────────────────────────
// A contributor seam, exactly like the smell/sound gather hooks: a plugin registers a
// function that answers "how many °C is this room warmed by things standing in it", and the
// engine sums them into the ambient. IN-MEMORY ONLY by contract — a heat source is runtime
// state (a burning fire, a battery with charge left in it), never a persisted zone flag, so
// this must never write anything and must stay cheap enough for a per-player tick.
//
// It lives here rather than in whichever plugin needs it first because the whole point is
// that everything sees the same number: the body-temp drift, frostbite's peripheral skin
// temperature, and the HUD thermometer all read `getZoneTemperature`, and a fire that warmed
// your core but not your fingers would be a bug nobody could find.
// A source is called with the room's temperature BEFORE any heating, which is what lets it be
// a TARGET ("hold this room at 20C, however cold it started") rather than only a flat offset.
// A thermostat is the honest model for a heater; a flat bonus is the honest model for a fire.
const heatSources = [];
export function registerHeatSource(fn) { if (typeof fn === 'function') heatSources.push(fn); }
export function getZoneHeatBonus(zoneId, baseC) {
  let total = 0;
  for (const fn of heatSources) {
    try { total += Number(fn(zoneId, baseC)) || 0; } catch { /* a broken source warms nothing */ }
  }
  return total;
}

// The day's temperature out of doors at this hour, before anything local changes it (a weather cell, a room, a
// heater). Null until the world clock has loaded. What the vat dresses a body for (gameLoop.js suitSeasonFor).
export function outdoorTempC() { return state.date ? state.tempC + diurnalOffset(state.minutes) : null; }

export function getZoneTemperature(zoneId) {
  const z = state.zones.get(zoneId);
  // Applied to indoor and outdoor alike: a brazier works in a blacked-out flat and it works
  // in an alley. What it CANNOT do is beat the weather in an open field, because the bonus is
  // a fixed number of degrees rather than a target the room is driven to.
  const raw = (isIndoorZone(z) && state.zoneTemps.has(zoneId))
    ? state.zoneTemps.get(zoneId)
    : (() => { const b = state.tempC + diurnalOffset(state.minutes); const f = fieldAt(zoneId); return f ? Math.round(b + f.tempOffset) : b; })();
  return heatSources.length ? raw + getZoneHeatBonus(zoneId, raw) : raw;
}

// Prevailing wind speed (kph) for the current day. Global — one figure for the
// whole world, driven by the active forecast. 0 until the forecast is ready. This is
// the HEADLINE (the forecast, the HUD); what blows on a particular tile is below.
export function getWindKph() {
  return state.forecast[0]?.windKph ?? 0;
}

// ── THE WIND ON A TILE, WHICH FOLLOWS THE WEATHER THAT IS ACTUALLY OVERHEAD ────────────────
//
// The day's wind already knows the day's weather TYPE (the weather plugin's WIND_BY_WEATHER
// doubles it on a storm day), but it is one number for twenty-four hours, so a storm cell
// crossing the map changed nothing that blows. Every reader of wind that has a place took
// that flat figure: wind chill, the zone snapshot the client renders sea, windsocks, flags,
// rain slant and spray from, and the ambience wind bed.
//
// ⚠ IT IS THE DAY'S WIND SCALED BY THE LIVE FIELD, NEVER A SECOND WIND. The moving cells
// already say where it is stormy (stormIntensity) and raining hard (precipRate), and a squall
// under a cell is the day's wind with gusts on it. On a storm day's ~46 kph a cell's core
// reaches ~85, about 46 kt, which is the top of the sea's scale (SEA_FULL_KT).
// ⚠ AND IT CANNOT FEED BACK. Severity is derived from the FORECAST wind in the weather
// plugin, not from this, so a gust never raises the severity that raises the gust.
// Off the field (interiors, other maps) it is the day's wind unchanged.
export const WIND_STORM_GAIN = 0.85;   // at stormIntensity 1
export const WIND_PRECIP_GAIN = 0.25;  // at precipRate 1
export const BLIZZARD_GUST = 0.7;      // a blizzard's storminess floor, for wind alone
// ── AND THE DAY'S WIND HAS A DAY IN IT ─────────────────────────────────────────────────────
// Surface wind follows the sun: the afternoon's warm ground mixes the faster air above down to
// the surface, and the night's cool air settles and decouples from it. So it peaks about 3 pm
// and drops to its lull before dawn, about ±20% round the day's figure. The forecast and HUD
// keep the day's figure; what blows on a tile follows the clock.
export const WIND_DIURNAL = 0.2;
export function windDiurnal(minutesOfDay) {
  return 1 + WIND_DIURNAL * Math.cos(2 * Math.PI * ((minutesOfDay ?? 900) - 15 * 60) / (24 * 60));
}
function windFromField(f) {
  const base = (state.forecast[0]?.windKph ?? 0) * windDiurnal(state.minutes);
  if (!f) return Math.round(base);
  // A blizzard blows hard on every tile, not only under a cell: its storminess never drops
  // below BLIZZARD_GUST, on top of the weather plugin's doubled day wind.
  const storm = Math.max(f.stormIntensity || 0, state.weatherType === 'blizzard' ? BLIZZARD_GUST : 0);
  const gust = 1 + WIND_STORM_GAIN * Math.max(0, Math.min(1, storm))
                 + WIND_PRECIP_GAIN * Math.max(0, Math.min(1, f.precipRate || 0));
  return Math.round(base * gust);
}
export function getZoneWindKph(zoneId) { return windFromField(fieldAt(zoneId)); }
// The same answer by world_map grid coordinate, for a viewer that is between zones: a pilot.
export function getWindKphAtGrid(gridX, gridY) {
  if (!sampleField || !Number.isFinite(gridX) || !Number.isFinite(gridY)) return windFromField(null);
  return windFromField(sampleField(Math.round(gridX), Math.round(gridY)));
}

// Relative humidity (%) for the current day, or null if unknown. Global, from
// the active forecast. Feeds apparent-temperature and clothing drying.
export function getHumidityPct() {
  return state.forecast[0]?.humidityPct ?? null;
}

// Apparent ("feels like") temperature. Wind chill bites in the cold and rising
// wind; humidity pushes the heat index up when it's hot and makes deep cold
// feel damper. Returns the dry-air temp unchanged when neither applies.
//   tempC       — actual air temperature (°C)
//   windKph     — prevailing wind speed (km/h); 0 indoors/sheltered
//   humidityPct — relative humidity 0–100, or null if unknown
export function apparentTemperature(tempC, windKph = 0, humidityPct = null) {
  let feels = tempC;
  // Wind chill — only meaningful in cold air moving faster than a light breeze.
  if (tempC <= 10 && windKph >= 5) {
    const v = Math.pow(windKph, 0.16);
    feels = 13.12 + 0.6215 * tempC - 11.37 * v + 0.3965 * tempC * v;
  }
  if (humidityPct != null) {
    if (tempC >= 27) {
      // Heat index: muggy heat feels hotter, scaling with how far over 27°C.
      const humidExcess = Math.max(0, Math.min(100, humidityPct) - 40) / 100; // 0..0.6
      feels += (tempC - 27) * humidExcess * 1.2;
    } else if (tempC < 8 && humidityPct > 70) {
      // Damp cold cuts deeper than dry cold.
      feels -= (humidityPct - 70) / 100 * 2;
    }
  }
  return Math.round(feels * 10) / 10;
}

// Per-zone relative humidity formula. The day's humidity is the floor; tiles
// under cloud / active precip read damper. Kept in one place so the feels-like
// calc and the dev weather-map agree.
function localHumidity(baseHum, cloudCover, precipRate) {
  return Math.min(100, Math.round(baseHum + cloudCover * 8 + precipRate * 15));
}

// Relative humidity (%) at a specific zone, folding in its local cloud/precip.
// Falls back to the global day value for zones off the outdoor weather field.
export function getZoneHumidity(zoneId) {
  const base = state.forecast[0]?.humidityPct ?? null;
  if (base == null) return null;
  const f = fieldAt(zoneId);
  if (!f) return base;
  const precip = state.currentPrecip !== 'none' ? f.precipRate : 0;
  return localHumidity(base, f.cloudCover, precip);
}

// Feels-like temperature for a zone: outdoors it folds in the day's wind and
// the zone's local humidity; indoors (and for a sheltered interior) it's just
// the ambient temp. extraOffsetC lets callers add a zone temp_offset flag
// before the wind bites.
export function getZoneApparentTemperature(zoneId, extraOffsetC = 0) {
  const ambient = getZoneTemperature(zoneId) + extraOffsetC;
  const z = state.zones.get(zoneId);
  if (isIndoorZone(z)) return ambient;
  return apparentTemperature(ambient, getZoneWindKph(zoneId), getZoneHumidity(zoneId));
}

// The wind's share of the feels-like temperature at a zone, in °C — always ≤ 0, and 0
// indoors or in calm air. Isolated by running the apparent-temperature curve twice, once at
// the real wind and once at zero, so the humidity terms cancel exactly and what's left is
// wind alone. Exists so a WINDPROOF shell can give that share back: wind chill is a
// skin-cooling effect a sealed outer layer largely defeats, but the model applies it to the
// ambient BEFORE clothing, which otherwise chills a bundled-up player exactly as hard as a
// naked one. See the windproof handling in gameLoop's driftBodyTemperature.
export function windChillDelta(zoneId, extraOffsetC = 0) {
  const z = state.zones.get(zoneId);
  if (isIndoorZone(z)) return 0;
  const ambient = getZoneTemperature(zoneId) + extraOffsetC;
  const hum = getZoneHumidity(zoneId);
  return apparentTemperature(ambient, getZoneWindKph(zoneId), hum)
       - apparentTemperature(ambient, 0, hum);
}

// ── Places with no climate ───────────────────────────────────────────────────
// Some zones are not places: the prologue corridor has no floor, no sky and no weather on the
// HUD. A body standing there has nothing to trade heat with, so the body-temperature drift and
// frostbite skip it. A seam rather than a flag read here, because the engine does not know what
// a prologue is; the plugin that owns the zone says so. In-memory and sync by contract: it is
// read once per player per minute by the drift and again by frostbite.
const climateExemptions = [];
export function registerClimateExemption(fn) { if (typeof fn === 'function') climateExemptions.push(fn); }
export function isClimateExempt(zoneId) {
  for (const fn of climateExemptions) {
    try { if (fn(zoneId)) return true; } catch { /* a broken exemption exempts nothing */ }
  }
  return false;
}

// THE ONE ANSWER TO "how cold is it where this body is". Everything that asks about a player
// rather than about a room goes through here: the body-temperature drift and frostbite's
// peripheral skin temperature both used to spell the same three-term expression out
// themselves, which is exactly the shape of duplication the heat-source seam above warns
// about — a cab that warmed your core but not your fingers would be a bug nobody could find.
//
// Returns the cabin temperature outright when the player is sealed in a running vehicle: a
// cabin is climate-controlled AIR, so it replaces the ambient rather than offsetting it, and
// it takes no wind chill and no zone temp_offset because neither reaches inside it. Otherwise
// it is the feels-like temperature with the windproofed share of the chill given back.
//
// Does NOT include clothing insulation — that is the caller's, and frostbite deliberately
// refuses it.
export function feltAmbientC(player, zoneId, extraOffsetC = 0) {
  const cabin = cabinTemperature(player?.id);
  if (cabin != null) return cabin;
  const chill = windChillDelta(zoneId, extraOffsetC);
  return getZoneApparentTemperature(zoneId, extraOffsetC) - chill * (player?.windproof || 0);
}

// The temperature a SUBMERGED swimmer's body drifts toward — water conducts heat far faster
// than air, so a long swim pulls the core toward hypothermia. Read by the body-temperature
// tick when player._submerged. Authorable per tile via flags.water_temp_c (e.g. a heated pool
// or a warm lagoon), which short-circuits everything below.
//
// SEASONAL, BUT LAGGING. This was a flat 12°C/7°C year-round, which made a midsummer swim
// exactly as lethal as a January one — the single least realistic thing in the thermal model.
// Water now tracks the CLIMATE MONTH rather than the day: a body of water has enormous
// thermal mass, so it neither cares what time it is (no diurnal term) nor what today's
// weather anomaly did (no `state.tempC`, which carries a ±11°C wander). It follows the
// monthly mean, damped and offset, which is why a temperate sea sits well above freezing in
// winter and well below air temperature in a heatwave.
const WATER_DAMPING = 0.5;      // half the seasonal swing reaches the water
const WATER_BASE_C = 4;         // …around this floor-ish anchor
const WATER_MIN_C = 2;          // liquid, but only just — the ice edge
const WATER_MAX_C = 24;         // a shallow temperate sea at the end of a hot summer
const DEEP_WATER_DROP_C = 5;    // below the thermocline, colder and far more stable
const DEEP_WATER_MAX_C = 12;
// A geothermal spring, held at a bathing temperature all year. Hot enough to be a genuine warm
// refuge against the body-temperature model (comfortably above skin), and deliberately NOT scalding:
// a tile that boils people needs a damage channel, and this feature does not have one. A spring
// that should hurt authors `water_temp_c` and gets it, since that check runs first.
const THERMAL_WATER_C = 39;
export function waterTemperature(zoneId) {
  // Flags come from the WORLD, not from `state.zones`. The environment's own zone map is a
  // snapshot of the POWER graph and only ever contains zones that belong to a power zone —
  // which no body of water does. Reading flags from it meant `flags.underwater` was never
  // seen on any of the 82 underwater tiles, so every dive silently used the surface
  // temperature and the deep-water branch below had never once executed; an authored
  // `water_temp_c` was dead for the same reason.
  const z = world.zones.get(zoneId);
  const authored = z?.flags?.water_temp_c;
  if (Number.isFinite(authored)) return authored;
  const surface = Math.max(WATER_MIN_C, Math.min(WATER_MAX_C,
    WATER_BASE_C + seasonalMeanTempC() * WATER_DAMPING));
  // `underwater` is a RESOLVED PROPERTY now, preset by the underwater terrain, not a raw
  // flag — the 82 tiles the comment above found unreadable were migrated to that terrain.
  // So this asks the build what the tile resolved to, which also means a tile that
  // overrides the property one way or the other gets the matching temperature for free.
  // GEOTHERMAL WATER. A hot spring is not a seasonal body of water — what heats it is under it,
  // not above it — so it ignores the seasonal derivation entirely rather than offsetting it. This
  // is deliberately the ONLY thing the feature adds: gameLoop uses waterTemperature as the
  // effective ambient while submerged, so a spring warms you through the ordinary body-temperature
  // model, with wet clothing and insulation working exactly as they do in cold water. There is no
  // second warming system, no buff and no timer.
  //
  // Below the authored `water_temp_c` check on purpose: a tile that names a number still wins.
  if (propsOf(zoneId).thermal) return THERMAL_WATER_C;
  if (!propsOf(zoneId).underwater) return Math.round(surface * 10) / 10;
  return Math.round(Math.max(WATER_MIN_C, Math.min(DEEP_WATER_MAX_C, surface - DEEP_WATER_DROP_C)) * 10) / 10;
}

// This month's mean air temperature from the active climate profile — the seasonal signal
// with the day's weather, the anomaly and the diurnal cycle all stripped out. Falls back to
// the day's base temp when no profile is loaded (dev DBs, early boot), which is wrong by the
// anomaly but never wildly so.
function seasonalMeanTempC() {
  const monthly = state.activeClimateProfile?.monthly_temp_c;
  if (!Array.isArray(monthly) || monthly.length !== 12) return state.tempC;
  const month = Number(String(state.date || '').slice(5, 7)) - 1;
  const v = monthly[Number.isInteger(month) && month >= 0 && month <= 11 ? month : 0];
  return Number.isFinite(v) ? v : state.tempC;
}

export function getPowerMap() {
  return [...state.zones.entries()].map(([zoneId, z]) => ({
    zoneId,
    status: z.powerStatus,
    capacityKw: z.capacityKw,
    loadKw: z.loadKw,
    availableKw: z.availableKw,
    maxCapacityKw: z.maxCapacityKw,
    artificialLight: z.artificialLight,
    streetlights: z.streetlights,
    generatorId: z.generatorId,
    generatorType: z.generatorType,
  }));
}

// Current in-world date/time, formatted the same way the lightning-kill log
// stamps its entries. Used by the deaths plugin to timestamp deaths in-fiction.
export function getGameDateTime() {
  return { date: state.date, time: formatHHMM(state.minutes) };
}

// The hour, and nothing else. `getEnvironmentState()` also carries it, but that spreads the whole
// HUD payload to build one integer — which is fine for a caller that wants the weather and wrong
// for one on the every-move describe path.
export function getGameHour() { return Math.floor(state.minutes / 60); }
// 'spring' | 'summer' | 'autumn' | 'winter', or null before the clock has loaded (plugins/audio's beds)
export function getSeason() { return state.season || null; }
// The clock fields of `getEnvironmentState()` and none of its weather, power or moon: what the NPC AI
// asks for, once or more an NPC every pass, when it wants to know who should be at work.
export function getGameClock() {
  return { minutes: state.minutes, hour: Math.floor(state.minutes / 60), dayOfWeek: state.dayOfWeek, timePhase: phaseForMinutes(state.minutes).name, timeScale: state.timeScale };
}
// The bird clock: the FRACTIONAL hour, the wall time it is true at, and the rate it runs at, which is
// the shape client/shared/birds.js reads so a starling's evening lands on the same minute here as out of
// the canopy. The floored hour above would put the room text up to an hour behind the picture.
export function getBirdClock() { return { hour: state.minutes / 60, hourMs: Date.now(), rate: state.timeScale || 1 }; }

// The game DATE, for the same reason and on the same path. A caller that wants to know what month
// the Basin is in — the starling's year in client/shared/birds.js is the one so far — is on the
// every-move describe path too, and `getEnvironmentState()` would build the whole HUD payload,
// rebuild the forecast and allocate an object per power zone to hand back one string.
export function getGameDate() { return state.date; }

// The whole-world snapshot. Most callers want one clock or weather field off it —
// the NPC/enemy AI asks for `minutes`, `hour`, `dayOfWeek` or `timePhase` on a
// per-entity basis, every second — but building it eagerly also rebuilt the
// forecast AND allocated one object per power-model zone, thousands of them, for
// a caller that wanted an integer.
//
// So `forecast` and `powerMap` are lazy: computed on first access, memoised per
// snapshot. They stay ENUMERABLE, so anything that spreads or JSON-stringifies
// the whole state (the HUD sync payload, the dev panel) is completely unaffected
// and still gets both fields. Callers that never touch them now pay nothing.
export function getEnvironmentState() {
  const snap = { ...getHUDPayload(), minutes: state.minutes, hour: Math.floor(state.minutes / 60), timeScale: state.timeScale, ambientLight: state.ambientLight, precipRate: state.precipRate, currentPrecip: state.currentPrecip, lightningKills: state.lightningKills };
  let forecast, powerMap;
  Object.defineProperty(snap, 'forecast', {
    enumerable: true, configurable: true,
    get() { return forecast !== undefined ? forecast : (forecast = getForecast()); },
  });
  Object.defineProperty(snap, 'powerMap', {
    enumerable: true, configurable: true,
    get() { return powerMap !== undefined ? powerMap : (powerMap = getPowerMap()); },
  });
  return snap;
}

// Records a player killed by storm lightning (not smite). Appends
// { handle, date, time } stamped with the current in-game date/time and
// persists the log to world_clock so it survives restarts.
export async function recordLightningKill(handle) {
  const entry = { handle, date: state.date, time: formatHHMM(state.minutes) };
  state.lightningKills.push(entry);
  if (deps.query) {
    await deps.query(`UPDATE world_clock SET lightning_kills = $1 WHERE id = 1`,
      [JSON.stringify(state.lightningKills)]).catch(logError);
  }
  return entry;
}

// ---------------------------------------------------------------------------
// Dev Tools (called from server/api/environment.routes.js)
// ---------------------------------------------------------------------------

export async function devSetTime({ date, minutes }) {
  const { query, broadcast } = deps;
  if (date) state.date = date;
  if (minutes !== undefined) state.minutes = ((Number(minutes) % (24 * 60)) + 24 * 60) % (24 * 60);
  // Re-anchor so the elapsed-based tick continues 1:1 from the newly set time
  // rather than jumping forward by the gap since the last real tick.
  state.lastTick1m = Date.now();
  state.dayOfWeek = dayOfWeekFor(state.date);
  recalcAmbientAndVisibility();
  await query(
    `UPDATE world_clock SET game_date = $1, game_time_minutes = $2, day_of_week = $3 WHERE id = 1`,
    [state.date, state.minutes, state.dayOfWeek]
  );
  if (await syncStreetlights().catch(() => false)) await recomputePower().catch(() => {});
  const payload = getHUDPayload();
  if (broadcast) broadcast({ type: 'environment.sync', ...payload });
  // A manual clock jump can move NPCs on or off shift — let the game loop force
  // an immediate work re-check rather than waiting for the next wander tick
  // (and, for a sleeping NPC, until its scheduled wake).
  emit('environment.timeSet', { minutes: state.minutes, date: state.date, phase: state.phase });
  return payload;
}

export async function devAdvanceTime(minutesToAdd) {
  return devSetTime({ minutes: state.minutes + Number(minutesToAdd || 0) });
}

// A forward skip that behaves like time passing: each midnight crossed runs
// tick24h once (date, forecast, power, the daily hooks), the same as the 1m tick
// does, then one tick30m for the environment. devAdvanceTime above only moves the
// hands, wrapping at midnight without turning the calendar. Capped at 7 days so
// a typo can't run a month of daily ticks.
export async function devSkipTime(minutesToAdd) {
  const add = Math.floor(Number(minutesToAdd));
  if (!Number.isFinite(add) || add <= 0 || add > 7 * 1440) throw new Error('Skip must be 1 minute to 7 days');
  const sum = state.minutes + add;
  const days = Math.floor(sum / 1440);
  state.minutes = sum % 1440;
  state.lastTick1m = Date.now();
  for (let i = 0; i < days; i++) await tick24h().catch(logError);
  await tick30m().catch(logError);
  return devSetTime({ minutes: state.minutes });
}

// Game-speed knob: game minutes elapsed per real minute. 1 = the historical 1:1
// clock; 3 = an 8-hour game day. Re-anchors lastTick1m to now so the change in
// rate takes effect from this instant with NO discontinuity — the clock neither
// jumps forward nor rewinds. Every in-world duration reads the new value through
// gametime.js on its next tick/write. `actor` is the dev auth ({ playerId, role })
// so the change is attributed in the server activity log.
export async function devSetTimeScale(scale, actor = null) {
  const s = Number(scale);
  const prev = state.timeScale;
  state.timeScale = (Number.isFinite(s) && s > 0) ? s : 1;
  setTimeScale(state.timeScale);
  state.lastTick1m = Date.now();
  await deps.query(`UPDATE world_clock SET time_scale = $1 WHERE id = 1`, [state.timeScale]);

  // Announce in the game logs, attributed to whoever submitted it. Resolve the
  // handle server-side from the auth token's playerId so it can't be spoofed.
  let who = 'a developer';
  if (actor?.playerId) {
    const { rows } = await deps.query(`SELECT handle FROM players WHERE id = $1`, [actor.playerId]).catch(() => ({ rows: [] }));
    if (rows[0]?.handle) who = rows[0].handle;
  }
  logActivity('timescale', who, null, `changed game speed ${prev}× → ${state.timeScale}× (24h day = ${(24 / state.timeScale).toFixed(1)}h real)`);

  const payload = getHUDPayload();
  if (deps.broadcast) deps.broadcast({ type: 'environment.sync', ...payload });
  return payload;
}

export function devFreeze(frozen) {
  const wasFrozen = state.frozen;
  state.frozen = !!frozen;
  // Re-anchor on unfreeze so the paused span isn't counted as elapsed real time
  // by the next tick (which would snap the clock forward). Freeze stays a true
  // pause; the elapsed-based tick simply resumes from now.
  if (wasFrozen && !state.frozen) state.lastTick1m = Date.now();
  return { frozen: state.frozen };
}

export async function devForceTick5()  { await tick5m('dev_action');  return getHUDPayload(); }
export async function devForceTick30() { await tick30m(); return getHUDPayload(); }
export async function devForceTick24() { await tick24h(); return { ...getHUDPayload(), forecast: state.forecast }; }

export async function devGetClimateProfiles() {
  const { rows } = await deps.query('SELECT * FROM climate_profiles ORDER BY name ASC');
  return rows.map(r => ({ id: r.id, name: r.name, monthly_temp_c: r.monthly_temp_c, monthly_precip_chance: r.monthly_precip_chance, monthly_wind_kph: r.monthly_wind_kph, monthly_humidity: r.monthly_humidity }));
}

export async function devSaveClimateProfile({ id, name, monthly_temp_c, monthly_precip_chance, monthly_wind_kph, monthly_humidity }) {
  const { query } = deps;
  if (!id) id = `climate_${Date.now()}`;
  if (!name) throw new Error('Profile name required');
  await query(
    `INSERT INTO climate_profiles (id, name, monthly_temp_c, monthly_precip_chance, monthly_wind_kph, monthly_humidity)
     VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (id) DO UPDATE SET name = $2, monthly_temp_c = $3, monthly_precip_chance = $4, monthly_wind_kph = $5, monthly_humidity = $6`,
    [id, name, JSON.stringify(monthly_temp_c), JSON.stringify(monthly_precip_chance), JSON.stringify(monthly_wind_kph ?? []), JSON.stringify(monthly_humidity ?? [])]
  );
  return { id, name, monthly_temp_c, monthly_precip_chance, monthly_wind_kph, monthly_humidity };
}

export async function devDeleteClimateProfile(id) {
  await deps.query('DELETE FROM climate_profiles WHERE id = $1', [id]);
  if (state.activeClimateProfileId === id) {
    state.activeClimateProfileId = null;
    state.activeClimateProfile = null;
    await deps.query('UPDATE world_clock SET active_climate_profile_id = NULL WHERE id = 1');
  }
  return { ok: true };
}

export async function devSetActiveClimate(id) {
  const { query } = deps;
  if (!id) {
    state.activeClimateProfileId = null;
    state.activeClimateProfile = null;
    await query('UPDATE world_clock SET active_climate_profile_id = NULL WHERE id = 1');
    return { activeClimateProfileId: null };
  }
  const { rows } = await query('SELECT * FROM climate_profiles WHERE id = $1', [id]);
  if (!rows[0]) throw new Error('Climate profile not found');
  state.activeClimateProfileId = id;
  state.activeClimateProfile = { monthly_temp_c: rows[0].monthly_temp_c, monthly_precip_chance: rows[0].monthly_precip_chance, monthly_wind_kph: rows[0].monthly_wind_kph, monthly_humidity: rows[0].monthly_humidity };
  await query('UPDATE world_clock SET active_climate_profile_id = $1 WHERE id = 1', [id]);
  return { activeClimateProfileId: id };
}

export async function devRecalculateForecast({ monthly_temp_c, monthly_precip_chance, monthly_wind_kph, monthly_humidity } = {}) {
  const { emitHook, broadcast } = deps;
  const climateProfile = (monthly_temp_c && monthly_precip_chance)
    ? { monthly_temp_c, monthly_precip_chance, monthly_wind_kph, monthly_humidity }
    : state.activeClimateProfile;
  if (emitHook) await emitHook('environment.recalculateForecast', { setWeatherState, climateProfile, currentDate: state.date });
  // Re-roll current precip against the newly forecasted precipChance.
  rollAndSetCurrentPrecip(state.weatherType, state.tempC + diurnalOffset(state.minutes), state.forecast[0]?.precipChance ?? 0.05);
  const payload = { ...getHUDPayload(), forecast: getForecast() };
  if (broadcast) broadcast({ type: 'environment.sync', ...payload });
  return payload;
}

export async function devOverrideWeather({ weatherType, tempC, precipChance, windKph }) {
  const { query, broadcast, emitHook } = deps;
  if (!WEATHER_TYPES.includes(weatherType)) throw new Error(`Unknown weather type: ${weatherType}`);
  if (!state.weatherOverrideActive) {
    state.weatherOverrideBackup = { weatherType: state.weatherType, tempC: state.tempC, precipChance: state.forecast[0]?.precipChance ?? 0.05 };
  }
  // precipChance has no column, so keep the forced one with the backup for a restart to restore.
  if (precipChance !== undefined) state.weatherOverrideBackup = { ...state.weatherOverrideBackup, forcedPrecipChance: Number(precipChance) };
  state.weatherOverrideActive = true;
  state.weatherType = weatherType;
  // tempC from the client is already offset-adjusted (getHUDPayload adds diurnalOffset).
  // Strip the offset before storing so the base value stays stable across applies.
  if (tempC !== undefined) state.tempC = Number(tempC) - diurnalOffset(state.minutes);
  const wind = windKph !== undefined && Number.isFinite(Number(windKph)) ? Math.max(0, Math.round(Number(windKph))) : null;
  await query(`UPDATE weather_forecast SET weather_type = $1, temp_c = $2, wind_kph = COALESCE($3, wind_kph) WHERE forecast_day = 0`, [weatherType, state.tempC, wind]);
  await query(`UPDATE world_clock SET weather_override_active = TRUE, weather_override_backup = $1 WHERE id = 1`,
    [JSON.stringify(state.weatherOverrideBackup)]);
  state.forecast[0] = { ...state.forecast[0], weatherType, tempC: state.tempC, ...(precipChance !== undefined ? { precipChance: Number(precipChance) } : {}), ...(wind !== null ? { windKph: wind } : {}) };
  // Roll current precip against the new precipChance, replacing whatever was active.
  rollAndSetCurrentPrecip(weatherType, state.tempC + diurnalOffset(state.minutes), Number(precipChance ?? state.forecast[0]?.precipChance ?? 0.05));
  // Re-seed the moving field to match the forced weather/intensity.
  if (emitHook) await emitHook('environment.weatherFieldSync', { forecast0: state.forecast[0] });
  if (await syncStreetlights().catch(() => false)) await recomputePower().catch(() => {});
  if (broadcast) broadcast({ type: 'environment.weatherOverride', ...getHUDPayload() });
  pushZoneWeatherNow();   // ...and the half of it the FX overlay actually reads
  return getHUDPayload();
}

export async function devClearWeatherOverride() {
  const { query, broadcast, emitHook } = deps;
  if (!state.weatherOverrideActive) return getHUDPayload();
  state.weatherOverrideActive = false;
  state.weatherOverrideBackup = null;
  await query(`UPDATE world_clock SET weather_override_active = FALSE, weather_override_backup = NULL WHERE id = 1`);
  // Recalculate forecast so state reflects real forecast values (not the backed-up override values).
  // (The recalculateForecast hook also re-seeds the weather field.)
  if (emitHook) await emitHook('environment.recalculateForecast', { setWeatherState, climateProfile: state.activeClimateProfile, currentDate: state.date });
  rollAndSetCurrentPrecip(state.weatherType, state.tempC + diurnalOffset(state.minutes), state.forecast[0]?.precipChance ?? 0.05);
  if (await syncStreetlights().catch(() => false)) await recomputePower().catch(() => {});
  const payload = { ...getHUDPayload(), forecast: getForecast() };
  if (broadcast) broadcast({ type: 'environment.sync', ...payload });
  pushZoneWeatherNow();   // clearing an override has to stop the rain as promptly as it started it
  return payload;
}

// Edits a single upcoming forecast day (1-6) directly — schedules an extreme
// weather event ahead of time instead of forcing "now" like devOverrideWeather.
// Day 0 (today) isn't valid here since that's what the override already owns.
export async function devScheduleForecastDay({ forecastDay, weatherType, tempC, windKph, humidityPct }) {
  const { broadcast, emitHook } = deps;
  const day = Number(forecastDay);
  if (!Number.isInteger(day) || day < 1 || day > 6) throw new Error('forecastDay must be 1-6 — use weather/override to force today (day 0)');
  if (weatherType !== undefined && !WEATHER_TYPES.includes(weatherType)) throw new Error(`Unknown weather type: ${weatherType}`);
  if (!emitHook) throw new Error('Weather plugin not loaded');
  await emitHook('environment.scheduleForecastDay', { forecastDay: day, weatherType, tempC, windKph, humidityPct, setWeatherState, currentForecast: state.forecast });
  const payload = { ...getHUDPayload(), forecast: getForecast() };
  if (broadcast) broadcast({ type: 'environment.sync', ...payload });
  return payload;
}

// precipChance: 1.0 forces the roll so the trigger actually precipitates — otherwise
// it sets the weather type but rolls precip at the ambient (~5%) chance, so the sky
// says "snow" while nothing falls and the client weather-FX overlay stays empty.
export async function devTriggerStorm() { return devOverrideWeather({ weatherType: 'storm', precipChance: 1.0 }); }
export async function devTriggerSnow() { return devOverrideWeather({ weatherType: 'snow', precipChance: 1.0 }); }

export async function devMaxStorm() {
  const { broadcast } = deps;
  // Override to thunderstorm at current temp, then force precipRate to maximum.
  await devOverrideWeather({ weatherType: 'thunderstorm', tempC: state.tempC + diurnalOffset(state.minutes), precipChance: 1.0 });
  setCurrentPrecip('rain', 1.0);
  if (broadcast) broadcast({ type: 'environment.weatherOverride', ...getHUDPayload() });
  // ⚠ AFTER setCurrentPrecip, not only inside devOverrideWeather. That call already pushed once,
  // at whatever rate its own roll produced; the maximum is forced a line later, so the push that
  // carries it is this one. Cheap enough to do twice, wrong to do only first.
  pushZoneWeatherNow();
  return getHUDPayload();
}

export function devResetBuildingTemps() {
  let count = 0;
  for (const [zoneId, z] of state.zones) {
    if (isIndoorZone(z)) {
      state.zoneTemps.set(zoneId, 20);
      count++;
    }
  }
  return { reset: count };
}

export async function devSpawnGenerator({ id, zoneId, generatorType, capacityKw, fuelType, fuelRemaining, fuelBurnRate, connectionRange }) {
  markPowerTopologyDirty(); // writes power_zones/generators below
  const { query } = deps;
  await query(
    `INSERT INTO generators (id, zone_id, generator_type, capacity_kw, fuel_type, fuel_remaining, fuel_burn_rate, connection_range, status)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'online')
     ON CONFLICT (id) DO UPDATE SET zone_id = $2, generator_type = $3, capacity_kw = $4,
       fuel_type = $5, fuel_remaining = $6, fuel_burn_rate = $7, connection_range = $8`,
    [id, zoneId ?? null, generatorType ?? 'player', Number(capacityKw) || 0, fuelType ?? null, Number(fuelRemaining) || 0, Number(fuelBurnRate) || 0, Number(connectionRange) || 0]
  );
  return { ok: true, id };
}

export async function devModifyLoad(zoneId, loadKw) {
  const { query } = deps;
  // current_load_kw is RAM-only derived state. Note the sim recomputes load from
  // furniture in Phase 2, so this forced value only survives to the end of this
  // call — same as before, when the UPDATE was overwritten by the same pass.
  const row = powerZones.get(zoneId);
  if (row) row.current_load_kw = Number(loadKw) || 0;
  await simulatePowerNetwork(query, { weatherType: state.weatherType, reason: 'dev_action' });
  loadZonePowerAndLighting();
  return getPowerMap();
}

export async function devSimulateFailure(generatorId) {
  const { query } = deps;
  await query(`UPDATE generators SET status = 'offline' WHERE id = $1`, [generatorId]);
  await simulatePowerNetwork(query, { weatherType: state.weatherType, reason: 'dev_action' });
  loadZonePowerAndLighting();
  return getPowerMap();
}

// ---------------------------------------------------------------------------
// Generator install/remove — dev panel feature. A 'building' generator
// auto-connects to every zone in the same building cluster (the install
// zone plus anything reachable through is_apartment/is_interior exit
// linkage, transitively — the same notion of "building" the Rooms: list
// and dev panel nesting already use). A 'city_plant' generator connects to
// every outdoor zone on the map (every zone that ISN'T is_apartment/
// is_interior) — this is what powers street lights and outdoor equipment.
// ---------------------------------------------------------------------------

async function getBuildingNetwork(query, startZoneId) {
  const { rows: allZones } = await query('SELECT id, exits, flags FROM zones');
  const byId = new Map(allZones.map(z => [z.id, z]));
  const isInterior = z => !!(z?.flags?.is_apartment || z?.flags?.is_interior);
  const visited = new Set([startZoneId]);
  const queue = [startZoneId];
  while (queue.length) {
    const id = queue.shift();
    const zone = byId.get(id);
    if (!zone) continue;
    const neighbors = new Set(neighborZoneIds(zone));
    for (const other of allZones) {
      if (neighborZoneIds(other).includes(id)) neighbors.add(other.id);
    }
    for (const nId of neighbors) {
      if (visited.has(nId)) continue;
      const neighbor = byId.get(nId);
      if (isInterior(neighbor)) {
        visited.add(nId);
        queue.push(nId);
      }
    }
  }
  return [...visited];
}

// Where on the world map a zone actually IS, for the one question that needs it: which
// city plant a junction box should answer to.
//
// ⚠ THE TEST IS `map_id`, NOT THE COORDINATES, AND SNIFFING THE COORDINATES IS THE BUG.
// Every interior sits at grid 0,0, so `grid_x != null` is true for all of them (0 passes)
// and measuring from it puts a thousand rooms at the origin together. Rejecting 0,0 is not
// enough either: **251 zones carry non-zero coordinates on a map that is not the world** —
// apartments at (1,0) and (-1,0) laid out on `map_interior_*`, the Leviathan's flight deck
// at (0,-1) on `map_aircraft_leviathan` — and those are LOCAL LAYOUT positions that mean
// nothing to a distance. A near-miss rule that only excluded 0,0 measured the Leviathan
// from one tile off the origin, which is the same bug with a different number in it.
//
// So: a zone is somewhere only if it is on the world map. `map_world` is the single real
// map (every region lives on it, the Under is its z −1 layer); everything else is a local
// frame. This returns null rather than a coordinate for an unplaced zone, which is what
// lets the caller fall back instead of quietly measuring nonsense.
//
// An interior's `flags.world_exit_zone` names its FACADE, which IS a world tile with a
// region. (On a facade the same key means the STREET instead, which is why this follows it
// exactly ONE hop, and only from a zone that is not on the world map itself.)
export function powerAnchorOf(zone) {
  if (!zone) return null;
  const placed = (z) => z && z.map_id === 'map_world' && z.grid_x != null && z.grid_y != null;
  const asAnchor = (z) => ({ x: z.grid_x, y: z.grid_y, region: z.flags?.region_id || null, id: z.id });
  if (placed(zone)) return asAnchor(zone);
  const facade = world.zones.get(zone.flags?.world_exit_zone);
  return placed(facade) ? asAnchor(facade) : null;
}

// Point a set of zones at a generator and refresh their fixture counts: two
// statements for the whole set. This used to be three awaited queries per zone,
// which for a region's plant was hundreds of round trips to the remote DB.
async function attachZonesToGenerator(zones, sourceType, generatorId, capacity) {
  const byId = new Map();
  for (const z of zones) if (z?.id) byId.set(z.id, z.name || z.id);   // ON CONFLICT can't touch a row twice
  if (!byId.size) return;
  const ids = [...byId.keys()];
  const { query } = deps;
  await query(
    `INSERT INTO power_zones (id, name, source_type, generator_id, capacity_kw, current_load_kw, status)
     SELECT z.id, z.name, $3, $4, $5, 0, 'powered' FROM unnest($1::text[], $2::text[]) AS z(id, name)
     ON CONFLICT (id) DO UPDATE SET name=EXCLUDED.name, source_type=EXCLUDED.source_type,
       generator_id=EXCLUDED.generator_id, capacity_kw=EXCLUDED.capacity_kw`,
    [ids, [...byId.values()], sourceType, generatorId, capacity]
  );
  await query(
    `INSERT INTO lighting_states (zone_id, has_emergency_lighting, artificial_light_level, fixture_count, total_lumens)
     SELECT z.id, 0, 0, COALESCE(f.cnt, 0), COALESCE(f.lm, 0)
     FROM unnest($1::text[]) AS z(id)
     LEFT JOIN (
       SELECT zone_id, COUNT(*)::int AS cnt, COALESCE(SUM(COALESCE(lumen_output,0)),0)::int AS lm
       FROM furniture WHERE zone_id = ANY($1) AND object_type='light' GROUP BY zone_id
     ) f ON f.zone_id = z.id
     ON CONFLICT (zone_id) DO UPDATE SET fixture_count=EXCLUDED.fixture_count, total_lumens=EXCLUDED.total_lumens`,
    [ids]
  );
}

export async function installGenerator({ zoneId, generatorType = 'junction_box', capacityKw, name, cityGeneratorId }) {
  markPowerTopologyDirty(); // writes power_zones/generators below
  const { query } = deps;
  if (!zoneId) throw new Error('zoneId is required');
  // From world.zones, which this module already imports — the install only reads
  // flags, name and the grid coords, all of which the Map carries verbatim.
  const zone = world.zones.get(zoneId);
  if (!zone) throw new Error(`Zone ${zoneId} doesn't exist`);

  // Junction boxes serve building interiors only. Every external/outdoor tile is
  // fed straight from a city power plant (city_grid), so a JB there is meaningless
  // and would double-power the tile. Guard it out.
  if (generatorType === 'junction_box') {
    const f = zone.flags || {};
    if (!f.is_interior && !f.is_apartment)
      throw new Error(
        `${zone.name || zoneId} is an external tile — it's served by the city power plant. ` +
        `Junction boxes go in building interiors only.`);
  }

  // Junction boxes are a converge-to-stable self-heal: one per building, keyed on
  // the (deterministic) utility-room zone. A DETERMINISTIC id (matching committed
  // convention gen_<zoneId>) means re-running the power fixer never mints a divergent
  // duplicate — the ON CONFLICT below makes the whole install idempotent. City plants
  // stay timestamped (rare, one-off). This is what stops the gen_*_<timestamp> churn.
  const id = generatorType === 'junction_box' ? `gen_${zoneId}` : `gen_${zoneId}_${Date.now()}`;
  // city_plant: 10 000 W. junction_box: 5 000 W default throughput (enough
  // for a multi-room building with several lights).
  const capacity = Number(capacityKw) || (generatorType === 'city_plant' ? 10000 : 5000);
  const genName = name || (generatorType === 'city_plant' ? 'City Power Plant' : `${zone.name} Junction Box`);

  // Pick the city plant this junction box answers to, if the caller did not name one.
  //
  // ⚠ THIS CANNOT BE DONE ON THE ZONE'S OWN COORDINATES, AND DOING IT ANYWAY IS WHY 49
  // COLDWATER BUILDINGS DREW FROM TERMINUS'S SUBSTATION FOR MONTHS. A junction box lives
  // in a utility ROOM, every interior zone in the game sits at grid 0,0 on its own
  // `map_int_*` map, and 0,0 is UNSET rather than a tile. The old form tested
  // `zone.grid_x != null`, which 0 passes, so it measured from the origin; two of the four
  // city plants are themselves interiors at 0,0, both scored distance 0, and `d < minDist`
  // is a strict less-than, so the FIRST row won every tie. The SELECT had no ORDER BY, so
  // which plant that was came down to Postgres's row order. Power still flowed, because
  // distribution does not care about distance, which is exactly why nobody saw it.
  //
  // The link that does work is `flags.world_exit_zone`, which on an interior names the
  // FACADE — a real `map_world` tile carrying real coordinates and a `region_id`. Both
  // ends resolve through it: every city plant in the game anchors to a map tile this way
  // (Coldwater's turbine hall to 925,911, Terminus's charge house to 1227,946) or is
  // already outdoors and is its own anchor. So the question becomes region first, then a
  // distance between two places that genuinely have one.
  // The building network, hoisted: the plant choice below needs it, and so do the
  // power_zones inserts further down. One call, not two.
  const networkZoneIds = generatorType === 'city_plant'
    ? (await query(`SELECT id FROM zones WHERE NOT COALESCE((flags->>'is_apartment')::boolean,false) AND NOT COALESCE((flags->>'is_interior')::boolean,false)`)).rows.map(r => r.id)
    : await getBuildingNetwork(query, zoneId);

  let cityGenId = cityGeneratorId || null;
  if (generatorType === 'junction_box' && !cityGenId) {
    const { rows: cpRows } = await query(
      `SELECT id, zone_id FROM generators WHERE generator_type = 'city_plant'`);
    // ⚠ THE UTILITY ROOM IS THE ONE ROOM IN A BUILDING LEAST LIKELY TO HAVE A FACADE.
    // It is a plant cupboard reached from inside, so a good number of them carry no
    // `world_exit_zone` at all while the LOBBY two doors away carries the right one.
    // Asking the whole building rather than just the cupboard takes the unresolvable
    // cases from 15 to 2 (an airfield hangar and the Leviathan's cabin, neither of which
    // has a street door to name). First hit in network order, which getBuildingNetwork
    // returns deterministically from a breadth-first walk off this zone.
    const me = powerAnchorOf(zone)
      || networkZoneIds.map(id => powerAnchorOf(world.zones.get(id))).find(Boolean)
      || null;
    const plants = cpRows
      .map(cp => ({ id: cp.id, anchor: powerAnchorOf(world.zones.get(cp.zone_id)) }))
      // ⚠ Sorted by id BEFORE choosing, so a tie resolves the same way on every machine
      // and every re-run. That is the half of this bug that would survive the fix.
      .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    const sameRegion = me?.region
      ? plants.filter(p => p.anchor?.region === me.region)
      : [];
    const pool = sameRegion.length ? sameRegion : plants;
    let best = null, minDist = Infinity;
    for (const p of pool) {
      if (!me || !p.anchor) continue;
      const d = Math.hypot(me.x - p.anchor.x, me.y - p.anchor.y);
      if (d < minDist) { minDist = d; best = p; }
    }
    cityGenId = (best || pool[0] || null)?.id || null;
  }

  await query(
    `INSERT INTO generators (id, zone_id, name, generator_type, capacity_kw, fuel_type, fuel_remaining, fuel_burn_rate, connection_range, status, city_generator_id)
     VALUES ($1,$2,$3,$4,$5,NULL,0,0,0,'online',$6)
     ON CONFLICT (id) DO UPDATE SET zone_id=EXCLUDED.zone_id, name=EXCLUDED.name, generator_type=EXCLUDED.generator_type, capacity_kw=EXCLUDED.capacity_kw, city_generator_id=EXCLUDED.city_generator_id`,
    [id, zoneId, genName, generatorType, capacity, cityGenId]
  );

  const { rows: zRows } = await query('SELECT id, name FROM zones WHERE id = ANY($1)', [networkZoneIds]);
  const nameOf = new Map(zRows.map((r) => [r.id, r.name]));
  await attachZonesToGenerator(
    networkZoneIds.map((zid) => ({ id: zid, name: nameOf.get(zid) || zid })),
    generatorType === 'city_plant' ? 'city_grid' : 'junction_box', id, capacity);

  await recomputePower();
  return { id, zoneId, name: genName, generatorType, capacityKw: capacity, poweredZones: networkZoneIds };
}

// Region-scoped city plant. Unlike installGenerator's city_plant path — which re-points
// EVERY outdoor tile map-wide to the new plant (last-installed steals the whole grid) —
// this powers only the tiles carrying `flags.region_id = regionId`, so each region can own
// its own plant. It also re-points the junction boxes of buildings that sit in the region
// (utility room → parent facade → region_id) to this plant, so the region draws off its own
// power rather than a distant one. Deterministic id `gen_region_<regionId>` → re-runnable.
// Writes exportable content (generators + power_zones + lighting_states are class:'content').
export async function installRegionPlant({ regionId, zoneId = null, capacityKw, name } = {}) {
  markPowerTopologyDirty();
  const { query } = deps;
  if (!regionId) throw new Error('regionId is required');

  // The region's outdoor tiles (facades included; interiors never carry region_id).
  const { rows: tiles } = await query(
    `SELECT id, name, grid_x, grid_y, flags FROM zones
      WHERE map_id='map_world' AND flags->>'region_id' = $1
        AND NOT COALESCE((flags->>'is_apartment')::boolean,false)
        AND NOT COALESCE((flags->>'is_interior')::boolean,false)`,
    [regionId]
  );
  if (!tiles.length) throw new Error(`Region "${regionId}" has no placed outdoor tiles to power.`);

  // Host the plant: an explicit zone, else a power-type building facade in the region,
  // else the tile nearest the region's centroid (so it reads as "central").
  let host = zoneId ? tiles.find(t => t.id === zoneId) || { id: zoneId } : null;
  if (!host) host = tiles.find(t => (t.flags?.building_type) === 'power');
  if (!host) {
    const withGrid = tiles.filter(t => t.grid_x != null);
    const cx = withGrid.reduce((s, t) => s + t.grid_x, 0) / (withGrid.length || 1);
    const cy = withGrid.reduce((s, t) => s + t.grid_y, 0) / (withGrid.length || 1);
    host = withGrid.slice().sort((a, b) =>
      Math.hypot(a.grid_x - cx, a.grid_y - cy) - Math.hypot(b.grid_x - cx, b.grid_y - cy))[0] || tiles[0];
  }

  const id = `gen_region_${regionId}`;
  const capacity = Number(capacityKw) || 10000;
  const genName = name || `${regionId.replace(/^region_/, '').replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase())} Power Plant`;

  await query(
    `INSERT INTO generators (id, zone_id, name, generator_type, capacity_kw, fuel_type, fuel_remaining, fuel_burn_rate, connection_range, status, city_generator_id)
     VALUES ($1,$2,$3,'city_plant',$4,NULL,0,0,0,'online',NULL)
     ON CONFLICT (id) DO UPDATE SET zone_id=EXCLUDED.zone_id, name=EXCLUDED.name, generator_type='city_plant', capacity_kw=EXCLUDED.capacity_kw`,
    [id, host.id, genName, capacity]
  );

  // city_grid power_zones for the region's outdoor tiles ONLY (the scoping fix).
  await attachZonesToGenerator(tiles.map((t) => ({ id: t.id, name: t.name || t.id })), 'city_grid', id, capacity);

  // Re-point the region's building junction boxes to this plant: utility room →
  // parent facade → region_id. Their interior power still flows through the JB, but the
  // JB now hangs off the region's own plant instead of a distant one.
  const { rows: repointed } = await query(
    `UPDATE generators SET city_generator_id=$1
      WHERE generator_type='junction_box'
        AND zone_id IN (
          SELECT u.id FROM zones u JOIN zones f ON f.id = u.parent_zone
           WHERE f.flags->>'region_id' = $2)
      RETURNING id`,
    [id, regionId]
  );

  await recomputePower();
  return { id, zoneId: host.id, name: genName, capacityKw: capacity, poweredTiles: tiles.length, repointedBuildings: repointed.length };
}

export async function removeGenerator(generatorId) {
  markPowerTopologyDirty(); // writes power_zones/generators below
  const { query } = deps;
  const { rows } = await query('SELECT * FROM generators WHERE id=$1', [generatorId]);
  if (!rows.length) throw new Error('Generator not found');
  const zoneId = rows[0].zone_id;
  await query('DELETE FROM power_zones WHERE generator_id=$1', [generatorId]);
  await query('DELETE FROM generators WHERE id=$1', [generatorId]);
  // If the generator was in a dedicated room (is_interior), and that room is
  // now empty of content, remove it so a stale roof/basement isn't left behind.
  if (zoneId) {
    const [npcs, furn, otherGen] = await Promise.all([
      query('SELECT 1 FROM npcs WHERE zone_id=$1 LIMIT 1', [zoneId]),
      query('SELECT 1 FROM furniture WHERE zone_id=$1 LIMIT 1', [zoneId]),
      query('SELECT 1 FROM generators WHERE zone_id=$1 LIMIT 1', [zoneId]),
    ]);
    const zoneRow = await query(`SELECT flags FROM zones WHERE id=$1`, [zoneId]);
    const isInterior = zoneRow.rows[0]?.flags?.is_interior;
    if (isInterior && !npcs.rows.length && !furn.rows.length && !otherGen.rows.length) {
      // Remove exit from parent zones pointing at this room, then delete it.
      // New wiring lives in zone_exit_overrides; the authored-exits sweep below
      // handles rooms wired before overrides existed (legacy installs wrote
      // zones.exits directly).
      const { rows: ovr } = await query('SELECT * FROM zone_exit_overrides WHERE target_zone=$1', [zoneId]);
      for (const o of ovr) await removeExitOverride(o.zone_id, o.direction, o.target_zone);
      await query('DELETE FROM zone_exit_overrides WHERE zone_id=$1', [zoneId]);
      const { rows: parents } = await query(
        `SELECT id, exits FROM zones WHERE exits::text LIKE $1`, [`%${zoneId}%`]
      );
      for (const p of parents) {
        const newExits = {};
        for (const { dir, target } of allExits(p)) {
          if (target !== zoneId) addExit(newExits, dir, target);
        }
        await query('UPDATE zones SET exits=$1 WHERE id=$2', [JSON.stringify(newExits), p.id]);
      }
      await query('DELETE FROM lighting_states WHERE zone_id=$1', [zoneId]);
      await query('DELETE FROM zones WHERE id=$1', [zoneId]);
    }
  }
  await recomputePower();
  return { ok: true, deletedZone: zoneId };
}

// ---------------------------------------------------------------------------
// Power fix tools — dev panel utilities to auto-connect unlinked zones.
// ---------------------------------------------------------------------------

// Finds outdoor zones with no power_zones row and connects each to the
// nearest city_plant generator (by Euclidean grid distance).
export async function fixZonePowerConnections() {
  markPowerTopologyDirty(); // writes power_zones/generators below
  const { query } = deps;

  const { rows: cityGens } = await query(`
    SELECT g.id, g.name, g.capacity_kw, z.grid_x, z.grid_y
    FROM generators g
    LEFT JOIN zones z ON z.id = g.zone_id
    WHERE g.generator_type = 'city_plant' AND g.status = 'online'
  `);
  if (!cityGens.length) throw new Error('No online city plant generators found');

  const { rows: unpowered } = await query(`
    SELECT z.id, z.name, z.grid_x, z.grid_y FROM zones z
    WHERE NOT COALESCE((z.flags->>'is_apartment')::boolean, false)
      AND NOT COALESCE((z.flags->>'is_interior')::boolean, false)
      AND z.id NOT IN (
        SELECT pz.id FROM power_zones pz
        WHERE pz.generator_id IS NOT NULL
          AND pz.generator_id IN (SELECT id FROM generators)
      )
  `);

  const connected = [];
  for (const zone of unpowered) {
    let nearest = null;
    let minDist = Infinity;
    for (const gen of cityGens) {
      if (zone.grid_x != null && zone.grid_y != null && gen.grid_x != null && gen.grid_y != null) {
        const d = Math.hypot(zone.grid_x - gen.grid_x, zone.grid_y - gen.grid_y);
        if (d < minDist) { minDist = d; nearest = gen; }
      } else if (!nearest) {
        nearest = gen;
      }
    }
    if (!nearest) continue;
    await query(
      `INSERT INTO power_zones (id, name, source_type, generator_id, capacity_kw, current_load_kw, status, max_capacity_kw)
       VALUES ($1, $2, 'city_grid', $3, $4, 0, 'powered', $4)
       ON CONFLICT (id) DO UPDATE SET source_type='city_grid', generator_id=$3, capacity_kw=$4, max_capacity_kw=$4`,
      [zone.id, zone.name, nearest.id, nearest.capacity_kw]
    );
    const { rows: ls } = await query(`SELECT COUNT(*)::int AS cnt, COALESCE(SUM(COALESCE(lumen_output,0)),0)::int AS lm FROM furniture WHERE zone_id=$1 AND object_type='light'`, [zone.id]);
    await query(
      `INSERT INTO lighting_states (zone_id, has_emergency_lighting, artificial_light_level, fixture_count, total_lumens)
       VALUES ($1, 0, 0, $2, $3) ON CONFLICT (zone_id) DO UPDATE SET fixture_count=$2, total_lumens=$3`,
      [zone.id, ls[0]?.cnt || 0, ls[0]?.lm || 0]
    );
    connected.push({ zoneId: zone.id, zoneName: zone.name, generatorName: nearest.name });
  }

  if (connected.length) await recomputePower();
  return { connected };
}

// Junction-box furniture HP (matches setup-destructible-power.js so auto-created
// boxes are as damageable as retrofitted ones).
const UTILITY_JBOX_HP = 1200;

// Auto-create a below-grade utility room (grid_z − 1 by default) wired into a
// building network via up/down, then install a junction box in it. Used by
// fixBuildingPowerConnections to self-heal buildings that have no power source.
// Idempotent by zone id (re-running just refreshes the room + box).
async function createUtilityRoomWithJunctionBox(query, network, root) {
  markPowerTopologyDirty(); // writes power_zones/generators below
  // Anchor on the building's own interior map: prefer the is_building entry room,
  // else the network root. Both are interior zones already in the network.
  const { rows: anchorRows } = await query(
    `SELECT id, name, map_id, parent_zone, grid_x, grid_y, grid_z, flags
       FROM zones WHERE id = ANY($1::text[])
       ORDER BY COALESCE((flags->>'is_building')::boolean, false) DESC
       LIMIT 1`,
    [network]
  );
  const anchor = anchorRows[0];
  if (!anchor) throw new Error(`No anchor zone for building network ${root.id}`);

  const utilId = `zone_util_${anchor.id}`;
  const gx = anchor.grid_x ?? 0;
  const gy = anchor.grid_y ?? 0;
  const gz = (anchor.grid_z ?? 0) - 1;                       // z-1 by default
  const worldExit = anchor.flags?.world_exit_zone || anchor.parent_zone || null;

  // MERGE the flags on re-heal, never replace them. A utility room that has since
  // been adopted into content — renamed, re-described, given flags of its own —
  // was silently reset to the bare {is_interior} pair every time this ran, because
  // a self-heal is not supposed to be an edit. The Leviathan's Belly Crawlspace is
  // the case that found it: it carries `aircraft_cabin`, without which disembarking
  // from it does not work. Authored keys win; the keys this function owns are
  // re-asserted underneath them.
  //
  // No `utility_room` marker: what makes this room the junction box's home is the
  // junction box, which is furniture (`generator_id`) and is installed below. The
  // flag was written here and by tools/lib/utility-room.mjs and read by nothing —
  // 67 tiles asserting a fact no code ever asked for (removed 2026-08-02).
  await query(
    `INSERT INTO zones (id, name, description, map_id, parent_zone, grid_x, grid_y, grid_z, flags, exits)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
     ON CONFLICT (id) DO UPDATE SET map_id=$4, parent_zone=$5, grid_x=$6, grid_y=$7, grid_z=$8,
       flags = EXCLUDED.flags || zones.flags`,
    [utilId, `${anchor.name} — Utility Room`,
     'A cramped below-grade utility room: bare concrete, sweating pipes, and the building junction box humming in its steel cabinet.',
     anchor.map_id || null, anchor.parent_zone || null, gx, gy, gz,
     JSON.stringify({ is_interior: true, ...(worldExit ? { world_exit_zone: worldExit } : {}) }),
     JSON.stringify({ up: anchor.id })]
  );

  // Wire the anchor down into the utility room. The anchor is an AUTHORED zone
  // whose exits column a content re-deploy overwrites — record the wiring as a
  // runtime override so the deploy can never orphan the utility room.
  await addExitOverride(anchor.id, 'down', utilId, 'power');

  // ⚠ The room exists in the DB and NOWHERE ELSE until this line. installGenerator
  // resolves its zone from world.zones (the RAM Map), not from the table, so the
  // install below threw `Zone <id> doesn't exist` for every building this
  // self-heal was written to rescue — the whole path could only ever succeed on a
  // room that survived to a restart. Reload the anchor too: its 'down' exit was
  // just added as an override and the Map is still holding the old exits.
  await reloadZone(utilId);
  await reloadZone(anchor.id);

  // A worklight, so the room reads and has a load to power.
  await insertFurniture({
    id: `furn_light_${utilId}`, zone_id: utilId,
    name: 'Caged Worklight', description: 'A dust-caked worklight in a wire cage, throwing hard shadows.',
    object_type: 'light', light_type: 'overhead', light_on: 1, light_on_intended: 1,
    power_draw_kw: 0.02, lumen_output: 900, flags: '{}',
  }, 'ON CONFLICT (id) DO NOTHING');

  // Install the junction box — the room is interior so the install guard passes.
  // This wires the whole building network's power_zones and links the nearest
  // city plant, then recomputes.
  const gen = await installGenerator({ zoneId: utilId, generatorType: 'junction_box' });

  // Destructible junction-box furniture linked to the generator row (so attack /
  // repair work on it like every other box).
  await insertFurniture({
    id: `furn_jbox_${utilId}`, zone_id: utilId,
    name: 'Junction Box',
    description: 'A grey steel junction cabinet of breakers and humming busbars, feeding the building. A small sealed hacking port sits below the latch.',
    object_type: 'junction_box',
    flags: JSON.stringify({ destructible: true, generator_id: gen.id }),
    hp: UTILITY_JBOX_HP, hp_max: UTILITY_JBOX_HP,
  }, 'ON CONFLICT (id) DO UPDATE SET zone_id=EXCLUDED.zone_id, flags=EXCLUDED.flags, hp_max=EXCLUDED.hp_max');

  return { utilityRoomId: utilId, generatorId: gen.id, anchorId: anchor.id };
}

// For each distinct building cluster (is_apartment/is_interior zone network),
// checks how many generators serve it and either connects (1 gen), auto-creates
// a utility room + junction box (0 gens), or returns an error (2+ gens).
export async function fixBuildingPowerConnections() {
  markPowerTopologyDirty(); // writes power_zones/generators below
  const { query } = deps;

  const { rows: interiorZones } = await query(`
    SELECT id, name FROM zones
    WHERE COALESCE((flags->>'is_apartment')::boolean, false)
       OR COALESCE((flags->>'is_interior')::boolean, false)
  `);

  const visited = new Set();
  const results = { connected: [], created: [], needsGenerator: [], multipleGenerators: [] };

  for (const root of interiorZones) {
    if (visited.has(root.id)) continue;
    const network = await getBuildingNetwork(query, root.id);
    for (const id of network) visited.add(id);

    const { rows: gens } = await query(
      `SELECT id, name, capacity_kw FROM generators WHERE zone_id = ANY($1::text[]) AND generator_type = 'junction_box'`,
      [network]
    );

    // A network that houses the city plant itself (e.g. Coldwater's turbine hall)
    // is powered at the source — it never needs its own junction box.
    const { rows: cityPlantHere } = await query(
      `SELECT 1 FROM generators WHERE zone_id = ANY($1::text[]) AND generator_type = 'city_plant' LIMIT 1`,
      [network]
    );
    if (cityPlantHere.length) continue;

    // Representative name: prefer an is_building-flagged zone, else first alphabetically
    const { rows: namedRows } = await query(
      `SELECT name FROM zones WHERE id = ANY($1::text[])
         AND COALESCE((flags->>'is_building')::boolean, false) = true
       LIMIT 1`,
      [network]
    );
    const buildingName = namedRows[0]?.name || root.name;

    if (gens.length === 0) {
      // …unless the "building" is a VEHICLE. An aircraft cabin and a deck of the
      // Echelon both carry is_building/is_interior — they are walk-in interiors and
      // want to be, but you cannot dig a room under something that flies. The
      // Leviathan got one before this guard existed; rather than delete it, it was
      // adopted as her Belly Crawlspace (content/zones), which is why it is skipped
      // here by the same flag rather than by id. A vehicle interior that genuinely
      // needs power gets a junction box authored into it, like any other content.
      const { rows: vehicle } = await query(
        `SELECT 1 FROM zones WHERE id = ANY($1::text[])
           AND (flags ? 'aircraft_cabin' OR COALESCE((flags->>'vessel')::boolean, false)
                OR COALESCE((flags->>'echelon')::boolean, false)) LIMIT 1`,
        [network]
      );
      if (vehicle.length) continue;
      // …and never under a SEALED room. An interior with no exits anywhere in its
      // network is off-map on purpose: Cathode's den (plugins/strays) is a real,
      // exitless zone whose seal is a system invariant — hiding is absence, and
      // the strays suite asserts the den has no exits. The utility room arrives
      // as a 'down' exit override, so digging one breaks that seal at runtime
      // while leaving zones.exits looking innocent. It would also be pointless:
      // nothing can walk into a sealed room, and a room with no fixtures has
      // nothing to power.
      const { rows: reachable } = await query(
        `SELECT 1 FROM zones WHERE id = ANY($1::text[])
           AND COALESCE(exits::text, '{}') <> '{}' LIMIT 1`,
        [network]
      );
      if (!reachable.length) continue;
      // Self-heal: dig a utility room below the building and drop a junction box.
      try {
        const made = await createUtilityRoomWithJunctionBox(query, network, root);
        visited.add(made.utilityRoomId);
        results.created.push({ buildingName, utilityRoomId: made.utilityRoomId, generatorId: made.generatorId });
      } catch (e) {
        results.needsGenerator.push({ buildingName, rootId: root.id, error: e.message });
      }
    } else if (gens.length >= 2) {
      results.multipleGenerators.push({ buildingName, generators: gens.map(g => g.name) });
    } else {
      const gen = gens[0];
      // Only write rows that are missing or pointing at the wrong generator.
      const { rows: already } = await query(
        `SELECT id FROM power_zones WHERE id = ANY($1::text[]) AND generator_id = $2`,
        [network, gen.id]
      );
      const alreadyIds = new Set(already.map(r => r.id));
      const toFix = network.filter(zid => !alreadyIds.has(zid));
      for (const zid of toFix) {
        const { rows: zRows } = await query('SELECT name FROM zones WHERE id=$1', [zid]);
        const zName = zRows[0]?.name || zid;
        await query(
          `INSERT INTO power_zones (id, name, source_type, generator_id, capacity_kw, current_load_kw, status)
           VALUES ($1, $2, 'building_generator', $3, $4, 0, 'powered')
           ON CONFLICT (id) DO UPDATE SET source_type='building_generator', generator_id=$3, capacity_kw=$4`,
          [zid, zName, gen.id, gen.capacity_kw]
        );
      }
      // Always sync lighting_states for every zone in the network.
      for (const zid of network) {
        const { rows: ls } = await query(`SELECT COUNT(*)::int AS cnt, COALESCE(SUM(COALESCE(lumen_output,0)),0)::int AS lm FROM furniture WHERE zone_id=$1 AND object_type='light'`, [zid]);
        await query(
          `INSERT INTO lighting_states (zone_id, has_emergency_lighting, artificial_light_level, fixture_count, total_lumens)
           VALUES ($1, 0, 0, $2, $3) ON CONFLICT (zone_id) DO UPDATE SET fixture_count=$2, total_lumens=$3`,
          [zid, ls[0]?.cnt || 0, ls[0]?.lm || 0]
        );
      }
      if (toFix.length > 0) results.connected.push({ buildingName, generatorName: gen.name, zonesCount: toFix.length });
    }
  }

  // Auto-assign city_generator_id to any junction box that lacks one.
  const { rows: cityGens } = await query(`
    SELECT g.id, z.grid_x, z.grid_y FROM generators g
    LEFT JOIN zones z ON z.id = g.zone_id
    WHERE g.generator_type = 'city_plant'
  `);
  const { rows: unlinkedJBs } = await query(`
    SELECT g.id, g.zone_id, z.grid_x, z.grid_y FROM generators g
    LEFT JOIN zones z ON z.id = g.zone_id
    WHERE g.generator_type = 'junction_box' AND g.city_generator_id IS NULL
      AND COALESCE((g.flags->>'offgrid')::boolean, false) = false
  `);
  for (const jb of unlinkedJBs) {
    let nearest = null, minDist = Infinity;
    for (const cp of cityGens) {
      if (jb.grid_x != null && cp.grid_x != null) {
        const d = Math.hypot(jb.grid_x - cp.grid_x, jb.grid_y - cp.grid_y);
        if (d < minDist) { minDist = d; nearest = cp; }
      } else if (!nearest) nearest = cp;
    }
    if (!nearest) continue;
    await query(`UPDATE generators SET city_generator_id=$1 WHERE id=$2`, [nearest.id, jb.id]);
    results.connected.push({ buildingName: jb.id, generatorName: `linked to city plant ${nearest.id}`, zonesCount: 0 });
  }

  if (results.connected.length || results.created.length) await recomputePower();
  return results;
}

// One-click power repair: connect every outdoor zone to the city grid, then
// give every building a junction box (auto-digging a utility room where one is
// missing), then recompute the whole grid.
export async function autoResolvePower() {
  const zones = await fixZonePowerConnections();
  const buildings = await fixBuildingPowerConnections();
  await recomputePower();
  return { zones, buildings };
}

export async function toggleGeneratorStatus(generatorId) {
  markPowerTopologyDirty(); // writes power_zones/generators below
  const { query } = deps;
  const { rows } = await query(`SELECT capacity_kw, flags FROM generators WHERE id=$1`, [generatorId]);
  if (!rows.length) throw new Error(`Generator ${generatorId} not found`);
  const { capacity_kw, flags } = rows[0];
  const f = flags || {};
  let newCapacity, newFlags;
  if (capacity_kw > 0) {
    // Turn off: zero out capacity, save original so toggle-on can restore it.
    newCapacity = 0;
    newFlags = { ...f, saved_capacity_kw: capacity_kw };
  } else {
    // Turn on: restore saved capacity (fall back to 3000 if no saved value).
    newCapacity = f.saved_capacity_kw ?? 3000;
    newFlags = { ...f };
    delete newFlags.saved_capacity_kw;
  }
  await query(`UPDATE generators SET capacity_kw=$1, flags=$2::jsonb WHERE id=$3`, [newCapacity, JSON.stringify(newFlags), generatorId]);
  await recomputePower();
  return { id: generatorId, capacity_kw: newCapacity, isOn: newCapacity > 0 };
}

export async function setGeneratorCapacity(generatorId, capacityKw, name) {
  markPowerTopologyDirty(); // writes power_zones/generators below
  const { query } = deps;
  const kw = Math.max(0, Number(capacityKw) || 0);
  const { rowCount } = await query(
    `UPDATE generators SET capacity_kw = $1${name ? ', name = $3' : ''} WHERE id = $2`,
    name ? [kw, generatorId, name] : [kw, generatorId]
  );
  if (!rowCount) throw new Error(`Generator ${generatorId} not found`);
  await recomputePower();
  return (await getGeneratorsList()).find(g => g.id === generatorId);
}

export async function getGeneratorsList() {
  const { query } = deps;
  const { rows } = await query(`
    SELECT g.*, z.name as zone_name,
      CASE
        WHEN g.generator_type = 'city_plant' AND COALESCE((z.flags->>'is_interior')::boolean, false)
          THEN COALESCE(z.parent_zone, z.flags->>'world_exit_zone', g.zone_id)
        ELSE g.zone_id
      END AS map_zone_id
    FROM generators g LEFT JOIN zones z ON z.id = g.zone_id
    ORDER BY g.generator_type, g.id
  `);
  // The load/supply aggregates were SUM()s over power_zones' derived columns,
  // which are no longer persisted — they come off the RAM model instead.
  return rows.map(g => {
    const direct = getGeneratorLoad(g.id);
    let jbDemand = 0;
    for (const jb of generatorRows.values()) {
      if (jb.generator_type !== 'junction_box' || jb.city_generator_id !== g.id) continue;
      jbDemand += getGeneratorLoad(jb.id).totalLoad;
    }
    let supply = 0;
    for (const z of powerZones.values()) {
      if (z.generator_id === g.id) supply += Number(z.available_kw ?? 0);
    }
    return {
      ...g,
      zone_load_w: direct.totalLoad,
      zone_supply_w: supply,
      total_demand_w: direct.totalLoad + jbDemand,
    };
  });
}

export async function getCityGenerators() {
  const { query } = deps;
  const { rows } = await query(`
    SELECT g.id, g.name, g.capacity_kw, g.status, z.name as zone_name
    FROM generators g LEFT JOIN zones z ON z.id = g.zone_id
    WHERE g.generator_type = 'city_plant'
    ORDER BY g.id
  `);
  return rows;
}

export async function setJunctionBoxCityGenerator(jbId, cityGenId) {
  markPowerTopologyDirty(); // writes power_zones/generators below
  const { query } = deps;
  const { rows } = await query(
    `UPDATE generators SET city_generator_id=$1 WHERE id=$2 AND generator_type='junction_box' RETURNING *`,
    [cityGenId || null, jbId]
  );
  if (!rows.length) throw new Error('Junction box not found');
  return rows[0];
}

export async function getGeneratorZones(generatorId) {
  const { query } = deps;
  const { rows: genRows } = await query('SELECT * FROM generators WHERE id=$1', [generatorId]);
  if (!genRows.length) throw new Error('Generator not found');
  // power_zones' status/load/available are RAM-only derived state now; the zone
  // name/grid/flags come from the world cache rather than a join.
  const zones = [];
  for (const pz of powerZones.values()) {
    if (pz.generator_id !== generatorId) continue;
    const z = world.zones.get(pz.id);
    zones.push({
      id: pz.id, status: pz.status, capacity_kw: pz.capacity_kw,
      current_load_kw: pz.current_load_kw, available_kw: pz.available_kw,
      max_capacity_kw: pz.max_capacity_kw,
      name: z?.name ?? null, grid_x: z?.grid_x ?? null, grid_y: z?.grid_y ?? null,
      is_interior: !!z?.flags?.is_interior, is_apartment: !!z?.flags?.is_apartment,
    });
  }
  zones.sort((a, b) => String(a.name ?? '').localeCompare(String(b.name ?? '')));
  return { generator: genRows[0], zones };
}

// Sums intended demand for a zone and writes it to power_zones.current_load_kw.
// Demand = COALESCE(light_on_intended, light_on) for non-streetlights (stable
// through supply interruptions), plus streetlight draw when dark. Call this
// whenever a light or device is toggled so the power sim has fresh demand data.
// Recompute one zone's draw after its lights change. current_load_kw is derived
// state held in RAM, so this is now a synchronous walk of the zone's furniture
// (the same predicate the sim's Phase 2 uses) rather than a query pair. Kept
// exported and callable per light-switch — it no longer costs a round trip.
export function recalcZoneLoad(zoneId) {
  const load = computeZoneLoad(zoneId);
  const row = powerZones.get(zoneId);
  if (row) row.current_load_kw = load;
  return load;
}

// Total draw and zone count behind one generator — the `examine <generator>`
// readout. Reads the RAM model because current_load_kw is no longer persisted.
export function getGeneratorLoad(generatorId) {
  let totalLoad = 0, zoneCount = 0;
  for (const z of powerZones.values()) {
    if (z.generator_id !== generatorId) continue;
    zoneCount++;
    totalLoad += Number(z.current_load_kw ?? 0);
  }
  return { totalLoad, zoneCount };
}

// Re-derive one zone's lit-fixture count/lumens after its lights change. The
// counterpart to recalcZoneLoad for callers outside the sim (the light switch,
// the dev-panel zone builder), replacing a COUNT/SUM query plus a
// lighting_states UPDATE with a walk of the zone's cached furniture.
export function syncZoneLighting(zoneId) {
  const { cnt, lm } = computeZoneLighting(zoneId);
  const row = lightingFor(zoneId);
  row.fixture_count = cnt;
  row.total_lumens = lm;
  return row;
}

export async function assignZoneToJunctionBox(zoneId, generatorId) {
  markPowerTopologyDirty(); // writes power_zones/generators below
  const { query } = deps;
  const { rows: genRows } = await query(`SELECT id, name, capacity_kw FROM generators WHERE id=$1 AND generator_type='junction_box'`, [generatorId]);
  if (!genRows.length) throw new Error('Junction box not found');
  const gen = genRows[0];
  const { rows: zRows } = await query('SELECT name FROM zones WHERE id=$1', [zoneId]);
  if (!zRows.length) throw new Error('Zone not found');
  await query(
    `INSERT INTO power_zones (id, name, source_type, generator_id, capacity_kw, current_load_kw, status)
     VALUES ($1, $2, 'building_generator', $3, $4, 0, 'powered')
     ON CONFLICT (id) DO UPDATE SET source_type='building_generator', generator_id=$3, capacity_kw=$4`,
    [zoneId, zRows[0].name, gen.id, gen.capacity_kw]
  );
  const { rows: ls } = await query(`SELECT COUNT(*)::int AS cnt, COALESCE(SUM(COALESCE(lumen_output,0)),0)::int AS lm FROM furniture WHERE zone_id=$1 AND object_type='light'`, [zoneId]);
  await query(
    `INSERT INTO lighting_states (zone_id, has_emergency_lighting, artificial_light_level, fixture_count, total_lumens)
     VALUES ($1, 0, 0, $2, $3) ON CONFLICT (zone_id) DO UPDATE SET fixture_count=$2, total_lumens=$3`,
    [zoneId, ls[0]?.cnt || 0, ls[0]?.lm || 0]
  );
  await recomputePower();
  return { zoneId, generatorId: gen.id, generatorName: gen.name };
}

export async function reassignZoneGenerator(zoneId, generatorId) {
  markPowerTopologyDirty(); // writes power_zones/generators below
  const { query } = deps;
  const { rows: genRows } = await query('SELECT id, name, capacity_kw FROM generators WHERE id=$1', [generatorId]);
  if (!genRows.length) throw new Error('Generator not found');
  const gen = genRows[0];
  await query(
    `UPDATE power_zones SET generator_id=$1, source_type='city_grid', capacity_kw=$2 WHERE id=$3`,
    [gen.id, gen.capacity_kw, zoneId]
  );
  await recomputePower();
  return { zoneId, generatorId: gen.id, generatorName: gen.name };
}

export function getZonePowerInfo(zoneId) {
  const pz = powerZones.get(zoneId);
  if (!pz) return null;
  const g = pz.generator_id ? generatorRows.get(pz.generator_id) : null;
  return {
    status: pz.status, capacity_kw: pz.capacity_kw, available_kw: pz.available_kw,
    max_capacity_kw: pz.max_capacity_kw, current_load_kw: pz.current_load_kw,
    generator_id: pz.generator_id,
    generator_name: g?.name ?? null, generator_type: g?.generator_type ?? null,
    gen_capacity_kw: g?.capacity_kw ?? null, gen_status: g?.status ?? null,
  };
}

export async function setZoneMaxCapacity(zoneId, maxCapacityKw) {
  markPowerTopologyDirty(); // writes power_zones/generators below
  const { query } = deps;
  const kw = Math.max(0, Number(maxCapacityKw) || 50);
  const { rowCount } = await query(
    `UPDATE power_zones SET max_capacity_kw = $1 WHERE id = $2`,
    [kw, zoneId]
  );
  if (!rowCount) throw new Error(`Zone ${zoneId} not found in power_zones`);
  await recomputePower();
  return getPowerMap().find(z => z.zoneId === zoneId);
}

// Resyncs lighting_states.total_lumens for every zone from its actual furniture.
// Fixes zones (e.g. studio interiors) where lighting_states was never populated
// or went stale. Safe to call at any time — all updates are upserts.
// Dev repair tool. Note its counting rule differs from the sim's: fixture_count
// here is EVERY light fixture in the zone, while lumens sum only the lit ones
// (the sim counts only lit fixtures for both). Preserved as-is — this exists to
// repair zones whose counts drifted, and changing the rule would change what
// "repaired" means.
export async function resyncAllLightingStates() {
  const byZone = new Map();
  for (const f of world.furniture.values()) {
    if (f.object_type !== 'light' || !f.zone_id) continue;
    let agg = byZone.get(f.zone_id);
    if (!agg) byZone.set(f.zone_id, (agg = { cnt: 0, lm: 0 }));
    agg.cnt++;
    if (f.light_on === 1) agg.lm += Number(f.lumen_output ?? 0);
  }
  for (const [zoneId, agg] of byZone) {
    const row = lightingFor(zoneId);
    row.fixture_count = agg.cnt;
    row.total_lumens = agg.lm;
  }
  await recomputePower();
  return { fixed: byZone.size };
}

// Change a generator's own row: `status`, `fuel_remaining`, or `flags` (merged in; `drop` names keys to take off). Call
// recomputePower() after it.
// ⚠ THE ROW HAS TWO COPIES, the table's and the one the sim runs on (generatorRows), and only a reload brings them
// together. An UPDATE by itself changed nothing till the next restart, and the sim then wrote its own old flags back over
// it. A reload (markPowerTopologyDirty) reads every power zone in the world, so this changes both and reads nothing.
export async function patchGenerator(ids, { status = null, fuel_remaining = null, flags = null, drop = [] } = {}) {
  const list = [].concat(ids);
  await (deps.query || dbQuery)(
    `UPDATE generators SET status = COALESCE($2, status), fuel_remaining = COALESCE($3::real, fuel_remaining),
       flags = (COALESCE(flags, '{}'::jsonb) || $4::jsonb) - $5::text[] WHERE id = ANY($1)`,
    [list, status, fuel_remaining, JSON.stringify(flags || {}), drop]);
  for (const id of list) {
    const row = generatorRows.get(id); if (!row) continue;
    if (status != null) row.status = status;
    if (fuel_remaining != null) row.fuel_remaining = fuel_remaining;
    if (flags || drop.length) { const f = { ...(row.flags || {}), ...flags }; for (const k of drop) delete f[k]; row.flags = f; }
  }
}

// Regress only: the power sim isn't running there, so a suite puts a row in by hand and reads it back
export const _powerTest = { seed: (row) => generatorRows.set(row.id, row), row: (id) => generatorRows.get(id), drop: (id) => generatorRows.delete(id) };

// Re-runs the power simulation immediately (instead of waiting for the next
// 24h tick) — used after install/remove so the dev panel's power map and
// any live "look at generator" reflect the change right away.
export async function recomputePower() {
  const { query } = deps;
  await simulatePowerNetwork(query, { weatherType: state.weatherType, reason: 'generator_change' });
  loadZonePowerAndLighting();
  return getPowerMap();
}

// Where the pulse lands, as a map + grid coordinate.
//
// PREFERENTIALLY SOMEWHERE SOMEBODY IS STANDING. A blackout nobody is present
// for is a database write; the storm is a thing that happens to players, so the
// epicentre is rolled from the occupied zones and only falls back to a random
// powered tile when the world is empty. That is a deliberate thumb on the scale
// and it is invisible in play — the storm arrives where the game is being
// played, which is the only place it could have been noticed anyway.
// ⚠ AND A CREWED VEHICLE IS A PLACE SOMEBODY IS STANDING. `getOccupiedZones`
// reads `current_zone`, and for anybody in a vehicle that field is a lie about
// where they are: an airborne pilot's is the field they left, and a trucker's is
// the void room they are notionally still in while the rig is four hundred tiles
// down a corridor that has no zones on it at all. Rolled from zones alone the
// pulse could never land anywhere near the three surfaces whose electronics it
// exists to take, so the vehicle plugins hand their own positions over through
// `vehicle.crewed` and those join the pool. SYNC, because this is a pass over
// three in-memory registries and the caller has no business awaiting one.
function pulseEpicentre() {
  const spots = [];
  for (const id of (deps.getOccupiedZones ? deps.getOccupiedZones() : [])) {
    const z = world.zones.get(id);
    if (z && z.grid_x != null && z.grid_y != null) spots.push({ mapId: z.map_id, x: z.grid_x, y: z.grid_y });
  }
  for (const v of gatherHookSync('vehicle.crewed')) {
    if (v?.x == null || v?.y == null) continue;
    spots.push({ mapId: v.mapId || 'map_world', x: Math.round(v.x), y: Math.round(v.y) });
  }
  // Nobody anywhere: fall back to a random powered tile, so a storm that breaks
  // over an empty world still happened.
  if (!spots.length) {
    const keys = [...powerZones.keys()];
    for (let i = keys.length - 1; i >= 0; i--) {
      const z = world.zones.get(keys[Math.floor(Math.random() * keys.length)]);
      if (z && z.grid_x != null && z.grid_y != null) return { mapId: z.map_id, x: z.grid_x, y: z.grid_y };
    }
    return null;
  }
  return spots[Math.floor(Math.random() * spots.length)];
}

// Chebyshev distance in tiles — a SQUARE footprint, because the map is a grid
// and a circle drawn on one is a circle nobody can see the edge of anyway.
// Deliberately ignores grid_z: the pulse takes the block, cellars included.
export const EMP_RADIUS_TILES = 12;

// ⚠ ONE GEOMETRY FUNCTION, AND EVERYTHING THAT ASKS "WAS I IN IT" ASKS THIS.
// The blast has three readers now — the junction boxes below, the fry rule in
// the weather plugin, and every crewed vehicle — and a second copy of the
// Chebyshev test anywhere would be a second opinion about where the edge of the
// pulse is, which is exactly the number a player standing on that edge can see.
// `pulse` is the payload `weather.empPulse` carries, so a subscriber needs
// nothing from this module but this function.
export function empReaches(pulse, x, y, mapId = 'map_world') {
  if (!pulse) return false;
  if (pulse.wholeGrid) return true;          // the fallback path took everything
  if (pulse.x == null || pulse.y == null || x == null || y == null) return false;
  if (pulse.mapId && mapId && pulse.mapId !== mapId) return false;
  const r = pulse.radius ?? EMP_RADIUS_TILES;
  return Math.max(Math.abs(x - pulse.x), Math.abs(y - pulse.y)) <= r;
}

// The junction boxes inside the blast, as a Set of generator ids. A box is in if
// ANY zone it feeds is in — a building straddling the edge goes dark rather than
// half-dark, which is both simpler and what a player would expect.
function generatorsWithin(epi) {
  const hit = new Set();
  if (!epi) return hit;
  for (const [zoneId, pz] of powerZones) {
    if (!pz.generator_id) continue;
    const gen = generatorRows.get(pz.generator_id);
    // City plants are hardened and player generators are somebody's preparation
    // paying off. Only the building-level distribution feeds fail — the same
    // layer ordinary storm faults take out, one at a time instead of in a block.
    if (!gen || gen.generator_type !== 'junction_box') continue;
    const z = world.zones.get(zoneId);
    if (!z || z.map_id !== epi.mapId || z.grid_x == null) continue;
    if (Math.max(Math.abs(z.grid_x - epi.x), Math.abs(z.grid_y - epi.y)) <= EMP_RADIUS_TILES) hit.add(gen.id);
  }
  return hit;
}

// EMP: knock a SECTION of the grid down.
//
// It cannot write generators.status — Phase 1 of simulatePowerNetwork forcibly
// resets every non-player generator to 'online' each cycle, so a raw status
// write would be undone within 30 seconds. The durable lever is the same
// `flags.recover_after` window ordinary storm faults already use; this just
// applies it to every city plant and junction box at once, jittered per unit so
// the city comes back raggedly rather than snapping on like a light switch.
//
// Player generators are deliberately untouched: an unplugged portable genset in
// a back room is exactly the sort of preparation that should pay off here.
//
// ── IT IS A SECTION OF THE CITY, NOT THE CITY ────────────────────────────────
// This used to take every non-player generator in the world, which made an ion
// storm a light switch: everything, everywhere, at once. A pulse now lands on an
// epicentre and reaches EMP_RADIUS_TILES around it, so a quarter of the map goes
// dark with an edge you can walk to — and "where was it centred" becomes a thing
// worth asking. The city plants stay up, so the dark is the building-level
// distribution failing in a block: the same layer ordinary storm faults take out
// one box at a time.
//
// `all: true` keeps the old everything-everywhere behaviour for any caller that
// genuinely means the whole grid.
export async function forceGridBlackout({ minutes = 6, jitterMinutes = 6, reason = 'emp', all = false } = {}) {
  const { query } = deps;
  const now = Date.now();
  const writes = [];
  const epi = all ? null : pulseEpicentre();
  const inBlast = all ? null : generatorsWithin(epi);
  // ⚠ AN EMPTY BLAST IS A PULSE OVER OPEN COUNTRY, NOT A FAILURE TO PLACE ONE.
  // This used to fall back to the whole grid whenever the blast held no junction
  // boxes, on the grounds that "a hero event that announces itself and then does
  // nothing is worse than one that overreaches" — sound while the only thing a
  // pulse could do was take lights. It isn't the only thing any more: a pulse
  // that lands on a rig four hundred tiles out in the void has a crewed vehicle
  // in it and no buildings, and blacking out every generator in the world
  // because of that would be the light-switch behaviour this radius exists to
  // end. So the whole grid is now only for a pulse we could not PLACE at all.
  const takeAll = all || !epi;
  for (const gen of generatorRows.values()) {
    if (gen.generator_type === 'player') continue;
    if (!takeAll && !inBlast.has(gen.id)) continue;
    const ms = (minutes + Math.random() * jitterMinutes) * 60_000;
    const flags = { ...(gen.flags || {}), recover_after: new Date(now + ms).toISOString() };
    gen.flags = flags;
    gen.status = 'offline';
    writes.push([gen.id, JSON.stringify(flags)]);
  }
  // Nothing to write is now a real outcome rather than an error: the pulse landed
  // where there are no feeds to take. It still HAPPENED — it has an epicentre, and
  // the vehicles in it are about to find out — so this reports a blackout of zero
  // zones rather than `ok: false`, and the announce reads `darkened` and stays
  // quiet. Returning a falsy `darkened` here would trip firePulse's whole-grid arm
  // and tell the entire map every light in the city had died.
  if (!writes.length) return { ok: true, generators: 0, epicentre: epi, wholeGrid: false, darkened: new Set() };
  // One round trip for the lot — an EMP touches every generator in the world,
  // so the per-row form would be ~100 sequential round trips to remote Postgres.
  await query(
    `UPDATE generators SET status='offline', flags = d.flags::jsonb
       FROM (SELECT * FROM unnest($1::text[], $2::text[]) AS t(id, flags)) d
      WHERE generators.id = d.id`,
    [writes.map(w => w[0]), writes.map(w => w[1])]
  );
  // The per-zone "the lights cut out" lines are suppressed: the ion storm's own
  // sky-wide announce is the beat, and one line per zone would bury it.
  await simulatePowerNetwork(query, { weatherType: state.weatherType, reason, silentBlackout: true });
  loadZonePowerAndLighting();
  // The zones that actually went dark, so the announce can tell the people
  // standing in it from the people watching it happen a few blocks away.
  const hitGens = new Set(writes.map(w => w[0]));
  const darkened = new Set();
  for (const [zoneId, pz] of powerZones) if (pz.generator_id && hitGens.has(pz.generator_id)) darkened.add(zoneId);
  return { ok: true, generators: writes.length, epicentre: takeAll ? null : epi, wholeGrid: takeAll, darkened };
}

// ── Lightning on buildings ──────────────────────────────────────────────────
// Every building on the world map that a junction box feeds, one entry per box
// at its facade: [{ x, y, genId, zoneId }]. RAM only (powerZones + generatorRows),
// so it is fine on the 5s storm tick.
export function strikeableBuildings() {
  const byGen = new Map();
  for (const [zoneId, pz] of powerZones) {
    if (!pz.generator_id || byGen.has(pz.generator_id)) continue;
    const gen = generatorRows.get(pz.generator_id);
    if (!gen || gen.generator_type !== 'junction_box') continue;
    const anchor = powerAnchorOf(world.zones.get(zoneId));
    if (!anchor) continue;
    byGen.set(gen.id, { x: anchor.x, y: anchor.y, genId: gen.id, zoneId: anchor.id });
  }
  return [...byGen.values()];
}

// A strike that lands on a building overloads its junction box. It's the same
// `recover_after` scar a storm fault leaves, so recovery, persistence and the
// 5-minute tick staying alive come for free. One UPDATE for the lot, then one
// resim with the fault roll off. Not silent: the people inside get the ordinary
// "the lights cut out" line. Returns the zones that went dark.
export async function overloadJunctionBoxes(genIds, { minutes = 8, jitterMinutes = 10 } = {}) {
  const { query } = deps;
  const now = Date.now();
  const writes = [];
  for (const id of new Set(genIds)) {
    const gen = generatorRows.get(id);
    if (!gen || gen.generator_type !== 'junction_box') continue;
    const until = gen.flags?.recover_after ? new Date(gen.flags.recover_after).getTime() : 0;
    if (until > now) continue;                       // already down
    const ms = (minutes + Math.random() * jitterMinutes) * 60_000;
    const flags = { ...(gen.flags || {}), recover_after: new Date(now + ms).toISOString() };
    gen.flags = flags;
    gen.status = 'offline';
    writes.push([gen.id, JSON.stringify(flags)]);
  }
  if (!writes.length) return new Set();
  await query(
    `UPDATE generators SET status='offline', flags = d.flags::jsonb
       FROM (SELECT * FROM unnest($1::text[], $2::text[]) AS t(id, flags)) d
      WHERE generators.id = d.id`,
    [writes.map(w => w[0]), writes.map(w => w[1])]
  );
  await simulatePowerNetwork(query, { weatherType: state.weatherType, reason: 'lightning', noFaults: true });
  loadZonePowerAndLighting();
  const hit = new Set(writes.map(w => w[0]));
  const darkened = new Set();
  for (const [zoneId, pz] of powerZones) if (pz.generator_id && hit.has(pz.generator_id)) darkened.add(zoneId);
  return darkened;
}

// Ghost-mode sabotage: force a zone fully offline right now. Zeroes its supply
// and load, cuts the lights via the standard blackout path (which broadcasts a
// zone_event with refresh:true, so clients re-look and the visibility filter
// fades to darkness), then reloads in-memory power state so getZoneVisibility()
// drops immediately. Returns { ok, prevStatus }; ok:false when the zone has no
// power_zones row to drain.
export async function drainZonePower(zoneId) {
  const { query } = deps;
  const row = powerZones.get(zoneId);
  if (!row) return { ok: false };
  const prevStatus = row.status;
  const cap = row.max_capacity_kw ?? 0;
  writeZonePower(row, 'offline', 0, row.capacity_kw);
  row.current_load_kw = 0;
  // silent: the generic "lights cut out" line is suppressed so the ghost layer
  // can broadcast its own dramatic, sourceless blackout emote (with refresh) instead.
  await applyPowerLightEffects(zoneId, prevStatus, 'offline', 0, cap, { silent: true });
  loadZonePowerAndLighting();
  return { ok: true, prevStatus };
}

// Used by commands.js (light switches, generator examine) to check whether
// a zone currently has any power at all before allowing an indoor light to
// be switched on.
export function getZonePowerStatus(zoneId) {
  const z = state.zones.get(zoneId);
  return z ? z.powerStatus : 'unpowered';
}

// What a zone is drawing, kW, as the power sim last had it
export const getZonePowerLoad = (zoneId) => Number(state.zones.get(zoneId)?.loadKw) || 0;

// Whether a zone has power, for the plugins that gate a machine on it (cameras, ATMs,
// the bounty board). Unlike getZonePowerStatus, a zone with no power row counts as
// powered: that's the rule those plugins always used.
//
// ⚠ ASK THIS, NEVER getPowerMap().find(). getPowerMap builds a fresh object for every
// zone in the world (18,000 of them), so a find() per device was 1.6 million objects
// each time the cameras' battery tick ran. On prod's 0.1 CPU the GC for that froze the
// loop past Render's health check, and visitors got 503s (2026-12-20).
export function isZonePowered(zoneId) {
  const z = state.zones.get(zoneId);
  return !z || z.powerStatus === 'powered' || z.powerStatus === 'overloaded';
}

// Every zone's power status as [zoneId, status], with no object per zone. For a tick
// that walks the whole map; getPowerMap is for the dev panel's one-off reads.
export function* zonePowerStatuses() {
  for (const [zoneId, z] of state.zones) yield [zoneId, z.powerStatus];
}

// Whether a zone keeps a light on when the grid drops. The sim has honoured this
// indoors since it shipped — computeArtificialLight returns EMERGENCY_LIGHT_LEVEL
// for a dark zone that has it — and the flight window now asks the same question,
// so a blacked-out hospital reads differently from a blacked-out tenement.
//
// A sibling of getZonePowerStatus rather than a field on it, and sync by contract
// for the same reason: deriveSurfaceCell runs for every cell of a ~73x73 window, so
// both are O(1) Map reads off live RAM and neither may ever grow a query.
export function getZoneEmergencyLighting(zoneId) {
  return !!state.zones.get(zoneId)?.hasEmergencyLighting;
}

// Is this zone WIRED TO ANYTHING? A `power_zones` row with no `generator_id` is a zone that was
// never connected, and its darkness is structural rather than a fault: 4,836 Deadwater tiles and
// 117 in the Under are exactly that, one orphan row apiece, offline from the first power cycle.
//
// ⚠ THE RENDERER NEEDS THIS AND THE SIM DOES NOT, which is why it is new rather than something the
// sim already asked. Both read 'offline', and for every purpose inside this file they are the same
// thing — no light, no HVAC, no ATM. Out of a cockpit they are opposites: a city block whose feed
// has failed should go dark, and the Null's powerhouse should not, because every light in those
// arms is flame, oil or carbide and has never had anything to do with a grid.
//
// ⚠ A DEAD GENERATOR IS STILL A GENERATOR. Out of fuel, smashed, storm-faulted — the row still
// names one, so the zone IS on the grid and its blackout is a real one. What this answers no to is
// a zone that has no connection to lose.
export function getZoneOnGrid(zoneId) {
  return !!state.zones.get(zoneId)?.generatorId;
}

// ---------------------------------------------------------------------------
// Plugin hook names this module emits — register these in your plugin
// loader's known-hooks list alongside tick.minute / player.enterZone / etc.
// ---------------------------------------------------------------------------

