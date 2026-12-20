/**
 * Weather plugin — owns the 7-day deterministic forecast.
 *
 * Subscribes to hooks from environment.js:
 *   environment.init             — load (or generate) forecast at boot
 *   environment.advanceWeather   — shift forecast forward one day (tick24h)
 *   environment.recalculateForecast — full regeneration from climate profile
 */
import { createHash } from 'node:crypto';
import { query } from '../../server/models/db.js';
import { on, emit } from '../../server/engine/events.js';
import { getAllLivePlayers, world } from '../../server/engine/world.js';
import { sendToPlayer } from '../../server/engine/messaging.js';
import { recomputeEquipped } from '../../server/engine/commands/inventory.js';
import { registerAction } from '../../server/engine/actions.js';
import { getFlag, setFlag } from '../../server/engine/flags.js';
import { devTriggerWeatherEvent, registerWeatherEventCurrent, getEnvironmentState, getBirdClock, seasonForDate, empReaches, powerAnchorOf } from '../../server/engine/environment.js';
import { gatherHook } from '../../server/engine/plugins.js';
import { mulberry32 } from '../../server/engine/rng.js';

const SEASON_BASE_TEMP_C  = { winter: 2,    spring: 12, summer: 24, autumn: 11 };
const SEASON_BASE_PRECIP  = { winter: 0.35, spring: 0.40, summer: 0.35, autumn: 0.45 };
// Prevailing wind runs higher in the cold, unsettled seasons and drops in summer.
const SEASON_BASE_WIND_KPH = { winter: 22, spring: 18, summer: 13, autumn: 20 };
// Damp air pools in the cold seasons; summer runs drier by default.
const SEASON_BASE_HUMIDITY = { winter: 82, spring: 70, summer: 58, autumn: 78 };

// How each weather type scales the day's wind. Fog and haze only form in near-still
// air, so they pull wind right down; storms and blizzards are wind events by nature.
const WIND_BY_WEATHER = {
  clear: 0.7, fog: 0.25, haze: 0.4, cloudy: 1.0, overcast: 1.1,
  rain: 1.2, sleet: 1.25, snow: 1.0, thunderstorm: 1.9, blizzard: 2.0, storm: 2.0,
};

function seedFromString(str) {
  const hash = createHash('sha256').update(str).digest();
  return hash.readUInt32LE(0);
}

function pick(rand, arr) {
  return arr[Math.floor(rand() * arr.length) % arr.length];
}

// Turn a climate/season baseline into a concrete day's wind. The weather type sets
// the ceiling (a foggy day can't be a gale); on top of that rides the day's
// "windiness".
//
// ⚠ WINDINESS IS A SPELL, NOT A COIN. It was an independent roll per day, so a windy
// day sat between two ordinary ones and the sea never had a blow to build on. Wind
// comes with weather systems that take days to cross, so it's smooth noise over the
// day index like the temperature: a ~4-day synoptic swing, a ~1.5-day wobble and a
// little per-day jitter, mapped through exp so it's skewed the way wind is (gales
// are rarer than calms are deep). About 15% of days come out at 1.4x or more and
// they come in runs, about two days on average and sometimes four or five.
// Still a pure function of the date, so a forecast day matches the day it becomes.
const WIND_OCTAVES = [[4.0, 0.62], [1.5, 0.28]];   // [period in days, weight]
function windNoise(t, salt) {
  const anchor = (n) => mulberry32(seedFromString(`windnoise:${salt}:${n}`))() * 2 - 1;
  const i = Math.floor(t), f = t - i, u = f * f * (3 - 2 * f);
  return anchor(i) * (1 - u) + anchor(i + 1) * u;
}
export function windinessFor(dayIndex, jitter = 0) {
  let n = 0.15 * jitter;
  for (const [period, w] of WIND_OCTAVES) n += w * windNoise(dayIndex / period, period);
  return Math.exp(0.95 * n - 0.02);   // -0.02 keeps the mean near the old roll's 1.07
}
function windForDay(baseWind, weatherType, rand, dayIndex) {
  const typeMult = WIND_BY_WEATHER[weatherType] ?? 1.0;
  // Two draws, as the old roll took, so the humidity rolled after this doesn't move.
  const jitter = rand() * 2 - 1; rand();
  return Math.max(0, Math.round(baseWind * typeMult * windinessFor(dayIndex, jitter)));
}

// Turn a climate/season baseline into a concrete day's relative humidity. The
// weather type drives it hard: fog and rain mean saturated air, clear skies dry
// it out. Small day-to-day jitter on top. Deterministic via the shared stream.
function humidityForDay(baseHumidity, weatherType, rand) {
  let h = baseHumidity;
  if (weatherType === 'fog')              h += 18;
  else if (weatherType === 'haze')        h += 6;
  else if (weatherType === 'clear')       h -= 15;
  else if (weatherType === 'cloudy')      h += 2;
  else if (weatherType === 'overcast')    h += 8;
  else if (PRECIP_TYPES.has(weatherType)) h += 14;   // rain/sleet/snow/blizzard/thunderstorm/storm
  h += Math.round((rand() - 0.5) * 12);              // ±6 day jitter
  return Math.max(15, Math.min(100, Math.round(h)));
}

function precipTypeForTemp(tempC, rand) {
  const heavy = rand() < 0.25;
  if (tempC > 3)  return heavy ? 'thunderstorm' : 'rain';
  if (tempC > -1) return 'sleet';
  if (tempC > -8) return heavy ? 'blizzard' : 'snow';
  return 'blizzard';
}

// ── Day-to-day temperature: an autocorrelated anomaly, not a fresh coin flip ──
// Until 2026-07-21 this was `variance = (rand() - 0.5) * (isExtreme ? 40 : 20)` — an
// INDEPENDENT UNIFORM roll per day. Measured over a simulated year that produced a
// mean day-to-day jump of 7.4°C (real temperate climates run 2-3°C), moved 10°C or
// more on 32% of days, and spread winter across -18°C..21°C — so a winter day could
// come out warmer than a summer one. Uniform also made a +10°C day exactly as likely
// as an average one, which is not how air temperature is distributed.
//
// Air masses persist for days, so the anomaly is smooth value noise over the day
// index, summed over three octaves: a slow regime, the synoptic (frontal) week, and
// short-term wobble. Consecutive days now differ by a couple of degrees, hot and cold
// spells last several days instead of teleporting in and out, and most days sit near
// the seasonal mean with the tails getting rarer.
//
// Still a pure function of the date — no state, no chaining — so a day generated a
// week ahead in the forecast matches the day when it arrives.
//
// Octaves alone come out unnaturally SMOOTH (mean day-to-day change 0.45°C, i.e. most
// consecutive days identical once rounded). Real daily temperature carries a
// mesoscale/local component on top of the synoptic signal, so a small independent
// per-day jitter rides the octaves. Tuned against a 3,000-day simulation to
// mean |Δday| 1.5°C, σ 2.7°C, range about ±9°C — a maritime basin, which is what
// Coldwater is.
const TEMP_OCTAVES = [[25, 3.4], [6.5, 2.9], [2.8, 2.0], [1.4, 1.1]];  // [period in days, amplitude °C]
const TEMP_JITTER_C = 2.0;                                              // ± per-day mesoscale noise

function dayIndexOf(dateStr) {
  return Math.floor(Date.UTC(+dateStr.slice(0, 4), +dateStr.slice(5, 7) - 1, +dateStr.slice(8, 10)) / 86400000);
}
function noiseAnchor(n) { return mulberry32(seedFromString(`tempnoise:${n}`))() * 2 - 1; }  // -1..1
function smoothNoise(t) {
  const i = Math.floor(t), f = t - i;
  const u = f * f * (3 - 2 * f);                             // smoothstep — C1, no kinks at anchors
  return noiseAnchor(i) * (1 - u) + noiseAnchor(i + 1) * u;
}
// Signed °C departure from the seasonal base for a given day. Bounded by the octave
// sum plus jitter (±11.4°C worst case); typical magnitude is ~2.7°C.
function tempAnomalyC(dayIndex) {
  let a = TEMP_JITTER_C * (mulberry32(seedFromString(`tempjit:${dayIndex}`))() * 2 - 1);
  for (const [period, amp] of TEMP_OCTAVES) a += amp * smoothNoise(dayIndex / period);
  return a;
}

function generateWeatherForDate(dateStr, climateProfile) {
  const rand = mulberry32(seedFromString(`weather:${dateStr}`));
  const month = Number(dateStr.slice(5, 7)) - 1;
  const season = seasonForDate(dateStr);

  const baseTemp     = climateProfile?.monthly_temp_c?.[month]        ?? SEASON_BASE_TEMP_C[season];
  const precipChance = climateProfile?.monthly_precip_chance?.[month] ?? SEASON_BASE_PRECIP[season];
  const baseWind     = climateProfile?.monthly_wind_kph?.[month]      ?? SEASON_BASE_WIND_KPH[season];
  const baseHumidity = climateProfile?.monthly_humidity?.[month]      ?? SEASON_BASE_HUMIDITY[season];

  const tempC = Math.round(baseTemp + tempAnomalyC(dayIndexOf(dateStr)));

  let weatherType;
  if (rand() < precipChance) {
    weatherType = precipTypeForTemp(tempC, rand);
  } else {
    // Dry days: cloudiness scales with precipChance
    const r = rand();
    if (r < precipChance * 0.5)           weatherType = 'overcast';
    else if (r < precipChance * 0.85)     weatherType = 'cloudy';
    else if (rand() < precipChance * 0.3) weatherType = rand() < 0.5 ? 'fog' : 'haze';
    else                                  weatherType = 'clear';
  }

  // Wind and humidity are rolled last so adding them never shifts the
  // temp/precip/type outcomes above for a given date+climate.
  const windKph     = windForDay(baseWind, weatherType, rand, dayIndexOf(dateStr));
  const humidityPct = humidityForDay(baseHumidity, weatherType, rand);

  return { weatherType, tempC, precipChance, windKph, humidityPct };
}

function addDays(dateStr, days) {
  const d = new Date(`${dateStr}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function toDateString(value) {
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return String(value).slice(0, 10);
}

// Replace the stored forecast with `days` ([forecastDay, date, weatherType,
// tempC, windKph, humidityPct] each): the DELETE, then every day in one INSERT.
async function writeForecast(days) {
  await query('DELETE FROM weather_forecast');
  if (!days.length) return;
  const values = days.map((_, i) => `(${[1, 2, 3, 4, 5, 6].map(k => `$${i * 6 + k}`).join(', ')})`);
  await query(
    `INSERT INTO weather_forecast (forecast_day, game_date, weather_type, temp_c, wind_kph, humidity_pct)
     VALUES ${values.join(', ')}`,
    days.flat()
  );
}

// Always replaces all 7 days — no locking.
async function regenerateFullForecast(startDate, climateProfile) {
  const days = [];
  for (let i = 0; i < 7; i++) {
    const date = addDays(startDate, i);
    const { weatherType, tempC, windKph, humidityPct } = generateWeatherForDate(date, climateProfile);
    days.push([i, date, weatherType, tempC, windKph, humidityPct]);
  }
  await writeForecast(days);
}

async function loadForecast(setWeatherState, climateProfile) {
  let { rows } = await query('SELECT * FROM weather_forecast ORDER BY forecast_day ASC');
  if (rows.length === 0) {
    const { rows: clockRows } = await query('SELECT game_date FROM world_clock WHERE id = 1');
    const startDate = clockRows[0] ? toDateString(clockRows[0].game_date) : new Date().toISOString().slice(0, 10);
    await regenerateFullForecast(startDate, climateProfile);
    ({ rows } = await query('SELECT * FROM weather_forecast ORDER BY forecast_day ASC'));
  }
  const forecast = rows.map(r => {
    const date = toDateString(r.game_date);
    const { precipChance } = generateWeatherForDate(date, climateProfile);
    return {
      forecastDay: r.forecast_day,
      date,
      weatherType: r.weather_type,
      tempC: r.temp_c,
      windKph: r.wind_kph,
      humidityPct: r.humidity_pct,
      precipChance,
      severity: severityForForecast0(r.weather_type, r.temp_c, r.wind_kph),
      // Derived, never stored — which is why it survives the forecast being
      // regenerated, rescheduled, or overridden from the dev panel.
      ...heroFieldsFor(date),
    };
  });
  setWeatherState(forecast[0].weatherType, forecast[0].tempC, forecast);
  return forecast;
}

// ---------------------------------------------------------------------------
// Per-zone weather field
//
// A handful of moving "systems" (cloud / precip / storm cells) drift across the
// outdoor map (map_world). Each outdoor zone samples the field by its grid_x/
// grid_y to get local cloud cover, precip, a temperature offset and storm
// intensity. Deterministic per day (same seed scheme as the forecast). The
// engine never imports this plugin — it holds the sampler we hand it at init
// (registerWeatherField), exactly like setWeatherState / rollAndSetCurrentPrecip.
// The field is fully re-derivable from (date, forecast[0], seed): no DB table,
// no per-tick writes. See docs/systems-world.md.
// ---------------------------------------------------------------------------

const K_TEMP = 4;                                   // °C pulled down at a cell core
const STORM_TYPES  = new Set(['thunderstorm', 'storm']);
const PRECIP_TYPES = new Set(['rain', 'sleet', 'snow', 'blizzard', 'thunderstorm', 'storm']);

// ── Extreme-weather severity (0..1) ─────────────────────────────────────────
// One derived scalar the whole extreme-weather layer reads (see
// docs/systems-weather-extreme.md). baseSeverity is a day-level property rolled
// from forecast[0]; sampleWeatherAt intensifies it locally under storm/precip
// cells. Cold and heat use raw forecast tempC (the engine folds wind chill into
// the thermal channel separately); wind and type contribute via max(), so
// "very cold OR gale OR blizzard" all read severe without double-counting.
const COLD_LETHAL_C = -12, COLD_RANGE = 25;   // -12°C → 0 … -37°C → 1
const HEAT_LETHAL_C = 38,  HEAT_RANGE = 12;   //  38°C → 0 …  50°C → 1
const GALE_KPH      = 45,  WIND_RANGE = 45;   //  45kph → 0 …  90kph → 1
const PRECIP_SEVERE = 0.7;                    // local precipRate above this adds severity
const TYPE_FLOOR    = { blizzard: 0.5, storm: 0.5, thunderstorm: 0.35, ash: 0.4, sleet: 0.2 };

function clamp01(n) { return Math.max(0, Math.min(1, n)); }

function severityForForecast0(weatherType, tempC, windKph) {
  const cold = (COLD_LETHAL_C - tempC) / COLD_RANGE;
  const heat = (tempC - HEAT_LETHAL_C) / HEAT_RANGE;
  const wind = ((windKph ?? 0) - GALE_KPH) / WIND_RANGE;
  const type = TYPE_FLOOR[weatherType] ?? 0;
  return clamp01(Math.max(cold, heat, wind, type));
}

const field = {
  systems: [],        // moving cells (below)
  baseCloud: 0,       // ambient cloudiness floor from weatherType
  basePrecip: 0,      // map-wide snow rate (blizzard only)
  date: null,         // the game date the field was seeded for (drives hero-event scheduling)
  precipType: 'rain', // what the day's precip cells drop (rain/snow) — read by the rainbow gate
  baseSeverity: 0,    // day-level extreme-weather severity floor from forecast[0]
  bounds: null,       // { minX, maxX, minY, maxY } of map_world, cached
  wind: null,         // { angle, kph } — the prevailing wind that drifts every cell
  regionBoxes: [],    // [{ id, temp, dryness, minX..maxY, area }] — regions that BIAS something
  regionSpans: [],    // the same shape for EVERY region, baseline included — the gap blend reads this
};

// ── Per-region climate bias ─────────────────────────────────────────────────
// A STATIC lean folded into the field sampler so a whole region reads warmer/
// drier (or cooler/wetter) than the global forecast — WITHOUT its own forecast.
// Because both the visual field (weather map, ambient light) and felt temperature
// (getZoneTemperature → body-temp/survival) read sampleWeatherAt, this single spot
// covers both. Regions absent here are the baseline (no bias).
//   temp    — °C added to every cell's tempOffset in the region (felt warmer/cooler)
//   dryness — 0..1 multiplier on local precip + cloud (0.6 = ~40% drier/clearer)
//   acid    — 0..1 chance that precipitation falling HERE falls as acid
//
// `acid` exists because acid rain was, until this, a purely GLOBAL hero event: one
// world-wide day in ~25 (HERO_EVENT_DAY_CHANCE). A region that is meant to be acid
// most of the time cannot be expressed that way, and raising the global chance to
// get it would make the entire world acidic to flavour one corner of it.
//
// It needs no new machinery downstream, which is the whole reason it lands here.
// The acid HAZARD is already local, not global: gameLoop's resourceTick fires on
// getZonePrecip(zone).precipType === 'acid' per tile. So a region whose sampled
// precipType reads 'acid' gets the corroding effect, acidCover shielding, gear
// durability wear, the rain audio route and the forecast copy for free.
//
// The roll is per WEATHER CELL (s.seed), never per tile: rain is acid or it is not,
// and it stays that way as the cell drifts. A per-tile roll would put the boundary
// between burning and not burning one step apart, which is not weather.
// A global hero acid day still overrides everything, everywhere, including here.
//
// Boxes are resolved from each region's zone extent; a cell picks the SMALLEST box
// it falls in, so a small region nested inside a big one wins. The effective bias
// per region is regions.climate_bias (dev-panel editable) if set, else the
// hardcoded default below — so The Reach ships hot+dry with no DB write required,
// and a dev can retune any region (or bias a new one) from the Weather tab.
const REGION_BIAS = {
  region_the_reach: { temp: 9, dryness: 0.6 },   // far-future frontier: hotter + drier
};

function effectiveBias(id, dbBias) {
  const b = dbBias || REGION_BIAS[id] || null;
  if (!b) return null;
  const temp = Number(b.temp) || 0;
  const dryness = (b.dryness == null) ? null : Number(b.dryness);
  const acid = (b.acid == null) ? null : Math.max(0, Math.min(1, Number(b.acid) || 0));
  if (!temp && dryness == null && !acid) return null;   // baseline — no box
  return { temp, dryness, acid };
}

async function computeRegionBoxes() {
  // Join each region's stored bias to its zone extent on the outdoor map. Regions
  // with neither a stored bias nor a hardcoded default fall out (baseline).
  const { rows } = await query(
    `SELECT r.id AS id, r.climate_bias AS bias,
            MIN(z.grid_x) AS minx, MAX(z.grid_x) AS maxx,
            MIN(z.grid_y) AS miny, MAX(z.grid_y) AS maxy
       FROM regions r
       JOIN zones z ON z.flags->>'region_id' = r.id
      WHERE z.map_id = 'map_world' AND z.grid_x IS NOT NULL AND z.grid_y IS NOT NULL
      GROUP BY r.id, r.climate_bias`
  ).catch(() => ({ rows: [] }));
  const span = (r, eff) => ({
    id: r.id, temp: eff?.temp || 0, dryness: eff?.dryness ?? null, acid: eff?.acid ?? null,
    minX: r.minx, maxX: r.maxx, minY: r.miny, maxY: r.maxy,
    area: (r.maxx - r.minx + 1) * (r.maxy - r.miny + 1),
  });
  const placed = rows.filter(r => r.minx != null);
  return {
    // Containment: only regions that actually bias something. A baseline region containing a point
    // has nothing to say about it, and saying so with a zeroed box would beat a nested region.
    boxes: placed
      .map(r => ({ r, eff: effectiveBias(r.id, r.bias) }))
      .filter(({ eff }) => eff)
      .map(({ r, eff }) => span(r, eff))
      .sort((a, b) => a.area - b.area),   // smallest first → nested region wins
    // ⚠ EVERY REGION, INCLUDING THE BASELINE ONES, FOR THE GAP BLEND. Coldwater has a null
    // `climate_bias` and no REGION_BIAS default, so it is absent from `boxes` entirely — and a blend
    // that only knows biased regions would skip the busiest region on the map on all three of its
    // roads and mix Deadwater with the Reach instead. A region with no opinion contributes BASELINE.
    spans: placed.map(r => span(r, effectiveBias(r.id, r.bias))),
  };
}

// ── WHERE A POINT'S CLIMATE COMES FROM ───────────────────────────────────────
//
// A box wins if it contains the point, smallest first, so a nested region beats the one around it.
// That answered every question while the only places anybody stood were INSIDE a region.
//
// ⚠ THE GAP BETWEEN REGIONS IS OUTSIDE EVERY BOX, AND IT IS NOT EMPTY ANY MORE. A void crossing is
// walked through it and a highway is driven along it, and both used to happen in flat baseline
// weather: no heat coming off Terminus, no acid drifting out of the Scarletwastes, a hundred miles
// of nothing in every sense. The gap is the country BETWEEN two climates, so it is interpolated
// between them by distance rather than being its own authored thing.
//
// ⚠ AND A BASELINE REGION HAS TO BE IN THE LIST FOR THAT TO WORK. `computeRegionBoxes` filters on
// `eff &&`, and `effectiveBias` returns null when a region has no temp, dryness or acid — so a
// region at baseline contributed NO BOX AT ALL. Coldwater's `climate_bias` is null and it has no
// REGION_BIAS default, which means the busiest region on the map was simply absent: "blend the two
// nearest" would have skipped it on all three of its roads and mixed Deadwater with the Reach
// instead. A region with no opinion has to contribute BASELINE, not ABSENCE, so the blend below
// reads `field.regionSpans` (every region, zeroed where it has nothing to say) and containment above
// still reads `regionBoxes` (only regions that actually bias something).
const BLEND_FALLOFF = 2;   // inverse-distance power: 2 keeps the near region dominant

function regionBiasAt(gx, gy) {
  for (const r of field.regionBoxes) {
    if (gx >= r.minX && gx <= r.maxX && gy >= r.minY && gy <= r.maxY) return r;
  }
  return blendedBiasAt(gx, gy);
}

// Squared distance from a point to a box (zero inside it).
function boxDist2(r, gx, gy) {
  const dx = gx < r.minX ? r.minX - gx : (gx > r.maxX ? gx - r.maxX : 0);
  const dy = gy < r.minY ? r.minY - gy : (gy > r.maxY ? gy - r.maxY : 0);
  return dx * dx + dy * dy;
}

// Inverse-distance blend of the two nearest regions. Two, not all of them: the gap a player is
// actually in runs between a specific pair of gates, and letting a region on the far side of the map
// pull on it would smear every climate into one lukewarm average.
function blendedBiasAt(gx, gy) {
  const spans = field.regionSpans;
  if (!spans || spans.length === 0) return null;
  const near = spans
    .map(r => ({ r, d2: boxDist2(r, gx, gy) }))
    .sort((a, b) => a.d2 - b.d2)
    .slice(0, 2);
  if (!near.length) return null;
  if (near.length === 1 || near[0].d2 === 0) {
    const r = near[0].r;
    return (r.temp || r.dryness != null || r.acid != null) ? r : null;
  }
  let wsum = 0, temp = 0, dry = 0, acid = 0, anyDry = false, anyAcid = false;
  for (const { r, d2 } of near) {
    const w = 1 / Math.pow(Math.max(1, d2), BLEND_FALLOFF / 2);
    wsum += w;
    temp += (r.temp || 0) * w;
    if (r.dryness != null) { dry += r.dryness * w; anyDry = true; }
    if (r.acid != null) { acid += r.acid * w; anyAcid = true; }
  }
  if (!wsum) return null;
  const out = {
    id: 'gap:' + near.map(n => n.r.id).join('+'),
    temp: temp / wsum,
    dryness: anyDry ? dry / wsum : null,
    acid: anyAcid ? acid / wsum : null,
  };
  // A blend of two baselines is a baseline. Returning a zeroed object instead of null would make
  // every consumer think the gap had an opinion it does not have.
  if (!out.temp && out.dryness == null && !out.acid) return null;
  return out;
}

// The gap blend, for the suite. `field` rides along so a test can install spans without a DB.
// `systemsForForecast` is pure given a rand stream (it mutates nothing), so the suite can assert
// the ambient cloud floors without seeding the live field out from under the other cases.
export const _testWeather = {
  computeRegionBoxes, blendedBiasAt, regionBiasAt, boxDist2, field,
  systemsForForecast, getWeatherFieldSnapshot, mulberry32, seedFromString,
  sampleWeatherAt,   // so a suite that swaps the engine's field sampler can put the real one back
};

// ── Named "hero" weather events (step 7) ────────────────────────────────────
// Rare, announced events that ride ON TOP of the forecast/field with an
// approach→peak→passing lifecycle, forcing a severity preset (and, for acid
// rain, a precip override) instead of deriving it. Owned here (the field owner);
// the engine drives the lifecycle by calling stepWeatherEvent() on its 30s tick
// and broadcasting the returned announce lines. See docs/systems-weather-extreme.md.
//
// Every entry MUST carry a `present` block. A hero event is not just a severity
// preset — it is the thing the whole world talks about while it happens, and the
// surfaces that talk about it (forecast icon, weather FX overlay, soundscape bed,
// weatherman pools, tablet news) all read this one block rather than each keeping
// their own `if (type === 'ion_storm')`. Adding a third hero event should be a
// matter of filling this in, not of hunting through eight files.
//
//   icon      forecast/tablet glyph for a day carrying this event
//   fx        weather-FX overlay key (client/game/js/panels/weather-fx.js)
//   audio     ambience id / route suffix (plugins/audio WEATHER_EVENT_*)
//   pool      `.bsm` pool suffix — sky.<pool> / warn.<pool> / weather.<pool>
//   sky       the pseudo weather-type the flight windshield renders it as
//   severe    the one-word severity the news and the weatherman lean on
// EVERY PHASE LINE IS WRITTEN FROM A PLACE.
//
// THREE, keyed to `skyVantage` in engine/environment.js:
//
//   line     the sky in front of you — outdoors, or on an open deck
//   window   the same sky, framed. You are watching it, not standing in it, and
//            the prose is deliberately calmer for it: glass between you and a
//            thing is the whole reason going inside was worth doing
//   inside   a room with a roof and no view out. Nobody in a windowless bathroom
//            watches a green glow crawl up the horizon, and the announce used to
//            tell them they did
//
// `window` and `inside` are OPTIONAL and fall back to `line`, so a hero event
// authored without them behaves exactly as it did before. Underground gets none
// of the three. What DOES still reach everybody is the CONSEQUENCE — the EMP
// blackout is announced by the engine off the zones that actually went dark,
// because the lights dying is news wherever you are standing.
const NAMED_EVENTS = {
  ion_storm: {
    label: 'ion storm', severity: 0.9,
    // A heavy, low deck and very little rain: the storm is the lightning, not
    // the water. Both ramp like severity (half in approach/passing).
    cloudFloor: 0.95, precipScale: 0.25,
    present: { icon: '⚡', fx: 'ion_storm', audio: 'ion', pool: 'ion', sky: 'ion_storm', severe: 'catastrophic' },
    phases: {
      approach: {
        secs: 90,
        line: 'A sick green glow crawls up the horizon and the air begins to hum with static.',
        window: 'Through the glass, a sick green glow is crawling up the horizon. The window itself has started to buzz.',
        inside: 'The lights dim, steady themselves, and dim again. The air goes thick and prickly, and the hair on your arms lifts.',
      },
      peak: {
        secs: 240,
        line: 'The ion storm breaks overhead: the sky screams white and every hair stands on end.',
        window: "The sky goes white in the window frame, once and then again, and the glass sings in it. Whatever else it is, it isn't out on the horizon any more.",
        inside: "Every screen in the room whites out at once and the walls sing with it. Whatever is out there's directly overhead.",
      },
      passing: {
        secs: 90,
        line: 'The screaming static bleeds away. The ion storm is passing.',
        window: "The white goes out of the window and the glass stops singing. It's moving on.",
        inside: 'The prickle goes out of the air and the lights find their level again.',
      },
    },
  },
  acid_rain: {
    label: 'acid rain', severity: 0.6, precipOverride: 'acid',
    present: { icon: '☣', fx: 'acid_rain', audio: 'acid', pool: 'acid', sky: 'acid_rain', severe: 'lethal' },
    phases: {
      approach: {
        secs: 90,
        line: 'The rain thickens and takes on a yellow, chemical reek. Something is wrong with it.',
        window: "The rain on the glass has gone yellow and slow, and it's leaving streaks behind it. Whatever is falling out there, it isn't water.",
        inside: 'A chemical reek works its way in under the door, sharp enough to taste. Something has changed about the rain.',
      },
      peak: {
        secs: 300,
        line: 'The downpour turns caustic: acid rain, hissing where it lands.',
        window: "The glass is running with something that fizzes where it pools on the sill. You're on the right side of it. Stay there.",
        inside: 'The rain on the roof has stopped drumming and started hissing, like something being slowly dissolved. Stay in.',
      },
      passing: {
        secs: 90,
        line: 'The rain loses its bite and washes clean again. The acid storm is passing.',
        window: 'The streaks on the glass thin out and start running clear again.',
        inside: 'The hissing overhead softens back into ordinary rain.',
      },
    },
  },
  // ── The benign ones ────────────────────────────────────────────────────────
  // A rainbow is a hero event by machinery and nothing else: it rides the same
  // lifecycle, the same vantage-keyed announce, the same client signal. What it
  // is NOT is a severity preset, so `severity: 0` leaves currentBaseSeverity()
  // exactly where the forecast put it and no gear-gated channel notices it.
  //
  // `benign` keeps it out of the SCHEDULED pool: a rainbow cannot be forecast a
  // week out, because it is not a property of the day. It is a property of a
  // moment where a shower has just walked off the map and the sun is still up,
  // which is a condition the FIELD knows and the forecast never could. See
  // rollRainbow() below for the sun-after-rain test that fires it.
  rainbow: {
    label: 'rainbow', severity: 0, benign: true,
    present: { icon: '🌈', fx: 'rainbow', audio: 'rainbow', pool: 'rainbow', sky: 'clear', severe: 'none' },
    phases: {
      approach: {
        secs: 30,
        line: 'The last of the rain walks off east and the light comes back all at once, low and gold and wrong-coloured.',
        window: "The rain stops running down the glass. Outside, the light has come back low and gold, and something in it is beginning to bend.",
        inside: 'The drumming overhead stops. Whatever light finds its way in has gone warm and strange at the edges.',
      },
      peak: {
        secs: 120,
        line: 'A rainbow stands over the rooftops, whole and shameless, and for a couple of minutes the whole street is lit in colours nothing here was built to hold.',
        window: 'A rainbow stands in the window frame, whole and shameless, and it puts colour across the sill and the floor and your hands.',
        inside: "Colour comes in under the door and along the walls, banded and impossible, thrown from something outside you can't see.",
      },
      passing: {
        secs: 30,
        line: 'The colours thin out and let the sky go back to being the sky.',
        window: 'The bands go pale in the frame and the window is just a window again.',
        inside: 'The banded light on the wall fades out, and the room goes back to its ordinary colours.',
      },
    },
  },
  // The common good one. A real secondary bow shows in maybe a third of good
  // bows: fainter, wider, colours reversed, with a darker band of sky between
  // the two. The client draws two arcs.
  double_rainbow: {
    label: 'double rainbow', severity: 0, benign: true,
    present: { icon: '🌈', fx: 'double_rainbow', audio: 'rainbow', pool: 'rainbow', sky: 'clear', severe: 'none' },
    phases: {
      approach: {
        secs: 30,
        line: 'The last of the rain walks off east and the light comes back all at once, low and gold and wrong-coloured.',
        window: "The rain stops running down the glass. Outside, the light has come back low and gold, and something in it is beginning to bend.",
        inside: 'The drumming overhead stops. Whatever light finds its way in has gone warm and strange at the edges.',
      },
      peak: {
        secs: 150,
        line: 'A rainbow stands over the rooftops with a second one above it, fainter and backwards, and the sky between them has gone dark. People point. Nobody can explain the dark bit.',
        window: 'Two rainbows stand in the window frame, the upper one faint and backwards, and the strip of sky between them is darker than the rest.',
        inside: "Banded colour comes in under the door, doubled, one set fainter than the other, thrown from something outside you can't see.",
      },
      passing: {
        secs: 30,
        line: 'The upper bow goes first. The lower one holds a little longer, then lets the sky go back to being the sky.',
        window: 'The fainter bow goes first, then the other, and the window is just a window again.',
        inside: 'The doubled light on the wall fades out, and the room goes back to its ordinary colours.',
      },
    },
  },
  // A real tertiary bow stands on the SUN's side of the sky and is almost never
  // seen, so three nested arcs opposite the sun is deliberately impossible: the
  // sky here is wrong sometimes. Same shape, longer peak, and
  // every line written a rung brighter — the client renders three arcs and turns
  // the shimmer up to match (see RAINBOW_TYPES on both sides).
  triple_rainbow: {
    label: 'triple rainbow', severity: 0, benign: true,
    present: { icon: '🌈', fx: 'triple_rainbow', audio: 'rainbow', pool: 'rainbow', sky: 'clear', severe: 'none' },
    phases: {
      approach: {
        secs: 30,
        line: 'The rain quits mid-stride. The air goes glassy and clean, and the light coming through it has too many colours in it already.',
        window: 'The rain quits mid-stride and the glass clears. The light coming through it has too many colours in it already.',
        inside: 'The rain quits mid-stride, and the light working its way in has gone to pieces on the way.',
      },
      peak: {
        secs: 180,
        line: "Three rainbows stand over the city, one inside the next inside the next, burning clean through the smog like the sky forgot what century it is. People stop walking. Somebody starts crying and doesn't explain.",
        window: "Three rainbows fill the window, one inside the next inside the next, and the room behind you goes to colour with them. You don't look away.",
        inside: 'Banded colour floods in from every gap at once, layered three deep and far too bright to be coming from anything ordinary. Whatever is out there, people are shouting about it.',
      },
      passing: {
        secs: 45,
        line: 'The outer arcs go first, then the second, and the last one holds a while longer before it lets go. The sky is only a sky again, and the street starts moving.',
        window: 'The arcs go out one after another in the frame, and the last one holds a while longer before it lets go.',
        inside: 'The layered colour drains off the walls a band at a time until the room is only lit again.',
      },
    },
  },
};
const PHASE_ORDER = ['approach', 'peak', 'passing'];
// Scheduled and ambush events pick from here — never from Object.keys, which
// would put rainbows in the seven-day forecast and hand them a severity slot.
// Everything in NAMED_EVENTS stays directly triggerable (dev panel, VINE).
const SCHEDULABLE_EVENTS = Object.keys(NAMED_EVENTS).filter(t => !NAMED_EVENTS[t].benign);
const RAINBOW_TYPES = new Set(['rainbow', 'double_rainbow', 'triple_rainbow']);
// An unscheduled event can still ambush you, but it's now the rare case — the
// ordinary path is a scheduled day (below), which the forecast has been warning
// about for a week.
const AUTO_EVENT_CHANCE_PER_30S = 0.00002;

// ── Scheduled hero days ─────────────────────────────────────────────────────
//
// Derived from the date, exactly like everything else in this file: no table, no
// state, no chaining. That is what lets the SEVEN-DAY FORECAST know a hero event
// is coming — a scheduled day is knowable a week out, which is the whole point
// of giving these events teeth. You get to prepare, or you get to find out.
//
// What stays hidden is WHEN in the day it lands: the roll below is per-30s
// against a rate that makes arrival near-certain across a game day, so the band
// is a warning, never a timetable.
// 0.04 = ~1 hero day in 25. Read that in REAL time before tuning it: the world
// runs at time_scale 3, so a game day is 8 real hours and three of them pass per
// real day. With the ~98% arrival probability below, that is 0.04 × 3 × 0.98 =
// 0.12 scheduled events per real day, plus the 0.058 the ambush path contributes,
// for one hero event every ~5.7 real days of server uptime. It was 0.12, which is
// one every ~2.4 days — the constant read as "rare" while the game clock quietly
// tripled it.
const HERO_EVENT_DAY_CHANCE = 0.04;              // ~1 hero day in 25
const SCHEDULED_EVENT_CHANCE_PER_30S = 0.004;    // ~1-in-250 per tick on its day; ~98% across a game day's 960 ticks

export function heroEventForDate(dateStr) {
  if (!dateStr) return null;
  const rand = mulberry32(seedFromString(`heroevent:${dateStr}`));
  if (rand() >= HERO_EVENT_DAY_CHANCE) return null;
  return SCHEDULABLE_EVENTS[Math.floor(rand() * SCHEDULABLE_EVENTS.length)];
}

// The announce pair for one phase of one event, or null — exported so regress
// can assert that every phase says something from BOTH vantages, indoors
// included, rather than the fallback quietly covering an unwritten line.
export function heroEventAnnounce(type, phase) {
  const p = NAMED_EVENTS[type]?.phases?.[phase];
  return p ? announceFor(p) : null;
}

// Presentation block for a type, or null. The one accessor every surface uses.
export function heroEventPresentation(type) {
  const def = NAMED_EVENTS[type];
  // `benign` and `severity` ride along so a surface can ask whether this event is
  // something to shelter from without keeping its own list of the two that aren't.
  return def ? { type, label: def.label, benign: !!def.benign, severity: def.severity, ...def.present } : null;
}

// Every named event, for a picker (the admin app). Order is NAMED_EVENTS order.
export function heroEventTypes() {
  return Object.keys(NAMED_EVENTS).map(type => ({ type, label: NAMED_EVENTS[type].label, benign: !!NAMED_EVENTS[type].benign }));
}

// The three fields a forecast row carries for a hero day. Attached HERE rather
// than looked up in the engine's WEATHER_ICON table, because the plugin owns
// what a hero event looks like and the engine must not import the plugin.
function heroFieldsFor(dateStr) {
  const type = heroEventForDate(dateStr);
  if (!type) return { heroEvent: null, heroEventIcon: null, heroEventLabel: null };
  const p = heroEventPresentation(type);
  return { heroEvent: type, heroEventIcon: p.icon, heroEventLabel: p.label };
}

let activeEvent = null;   // { type, phase, phaseEndsAtMs } | null
// The date string whose scheduled event already ran — the ONE piece of state in a
// file that otherwise derives everything from the date, and so the one thing a
// restart could lose. It did: this was memory-only, so every boot re-armed the
// day's event, including after it had already been and gone. At ~38% arrival
// within the following real hour, a session with a few restarts on a hero day saw
// the same storm two or three times from a system that believed it fired once.
//
// Persisted as a world flag, hydrated ONCE at init and written at most once per
// hero day, so the 30s tick stays synchronous and query-free — it is read on the
// hot path and must never learn to await.
const HERO_FIRED_FLAG = 'weather_hero_fired';
let scheduledFiredFor = null;

// Phase-ramped severity: half in approach/passing, full at peak.
function eventSeverity() {
  if (!activeEvent) return 0;
  const mult = activeEvent.phase === 'peak' ? 1 : 0.5;
  return NAMED_EVENTS[activeEvent.type].severity * mult;
}
// Cloud floor and precip scale an event lays over the field, phase-ramped like
// severity. No event: floor 0, scale 1.
function eventCloudFloor() {
  const f = activeEvent && NAMED_EVENTS[activeEvent.type].cloudFloor;
  return f ? f * (activeEvent.phase === 'peak' ? 1 : 0.6) : 0;
}
function eventPrecipScale() {
  const k = activeEvent && NAMED_EVENTS[activeEvent.type].precipScale;
  if (k == null) return 1;
  return activeEvent.phase === 'peak' ? k : (1 + k) / 2;
}
// Acid precip override applies only at peak.
function eventPrecipOverride() {
  if (!activeEvent || activeEvent.phase !== 'peak') return null;
  return NAMED_EVENTS[activeEvent.type].precipOverride ?? null;
}
// The severity floor the whole extreme-weather layer reads — the forecast-derived
// day floor, lifted by any active named event.
function currentBaseSeverity() {
  return Math.min(1, Math.max(field.baseSeverity, eventSeverity()));
}

// One phase's announce, keyed by the vantage the engine will look it up with.
// Always all three keys, so the engine never has to know which events bothered
// to author the variants — an unauthored one is the outdoor line, as before.
const announceFor = (phase) => ({
  open: phase.line,
  window: phase.window || phase.line,
  sealed: phase.inside || phase.line,
});

function startWeatherEvent(type) {
  const def = NAMED_EVENTS[type];
  if (!def) return null;
  activeEvent = { type, phase: 'approach', phaseEndsAtMs: Date.now() + def.phases.approach.secs * 1000 };
  return announceFor(def.phases.approach);
}

// Current event as { type, phase } | null — the signal the engine broadcasts to
// clients (FX overlay) and re-emits for the audio plugin (soundscape bed).
// `benign` rides along because the engine decides how to DELIVER the signal from
// it: a severe event's overlay goes to everybody, a rainbow's goes only to zones
// that can see the sky. The engine must not learn the type names to work that
// out — see broadcastEventByVantage in environment.js.
function currentEventSnapshot() {
  return activeEvent
    ? { type: activeEvent.type, phase: activeEvent.phase, benign: !!NAMED_EVENTS[activeEvent.type].benign }
    : null;
}

// Advance the lifecycle by wall-clock and/or auto-roll a new event. Returns
// { lines, event } — announce lines to broadcast + the current event snapshot.
// Called by the engine every 30s.
// Hand the engine a live read of the current event, for the dev panel badge.
registerWeatherEventCurrent(currentEventSnapshot);

// ── Sun after rain ──────────────────────────────────────────────────────────
//
// The one hero event with a CONDITION instead of a schedule. A rainbow is not a
// kind of day, it is a moment at the back edge of a shower, so it is rolled
// against the live field rather than against the date: the shower has to have
// been real, it has to be moving off with rain still falling somewhere, the sky
// has to have opened, and the sun has to be up but LOW: a primary bow sits 42°
// from the antisolar point, so a sun higher than that puts the whole arc under
// the horizon. That rules out the middle of the day, as it does outside.
//
// Each shower gets ONE roll, the first step its trailing edge meets a low sun.
// Rolling every 30s across the memory window made a bow near-certain (1 - 0.95^50).
//
// The field is sampled on a coarse grid rather than at one point, because "it
// stopped raining" asked of a single tile is answered by a cell drifting two
// steps sideways. This is the sky over the whole map, which is the scope a hero
// event is announced at. 25 samples over single-digit cells, once per 30s.
const RAINBOW_GRID = 5;                          // samples per axis across the map
const RAINBOW_MEMORY_MS = 25 * 60 * 1000;        // how long after a shower the light can still catch it
const RAINBOW_WET_ENOUGH = 0.20;                 // map fraction under rain that counts as "it rained"
const RAINBOW_CLEAR_ENOUGH = 0.50;               // map fraction still under thick cloud
const RAINBOW_SUN_MIN_DEG = 3;                   // the sun is genuinely up
const RAINBOW_SUN_MAX_DEG = 38;                  // crown clears the horizon by a few degrees (42° is the cutoff)
const RAINBOW_CHANCE_PER_SHOWER = 0.28;          // the one roll each shower gets
const DOUBLE_SHARE = 0.33;                       // a visible secondary: common in good conditions
const TRIPLE_SHARE = 0.005;                      // the impossible one, 1 in 200 bows
let lastRainAtMs = 0;

function sampleSkyCoarse() {
  const b = field.bounds;
  if (!b) return null;
  let wet = 0, thick = 0, n = 0;
  for (let i = 0; i < RAINBOW_GRID; i++) {
    for (let j = 0; j < RAINBOW_GRID; j++) {
      const gx = b.minX + ((b.maxX - b.minX) * i) / (RAINBOW_GRID - 1);
      const gy = b.minY + ((b.maxY - b.minY) * j) / (RAINBOW_GRID - 1);
      const s = sampleWeatherAt(gx, gy);
      n++;
      if (s.precipRate > 0.05) wet++;
      if (s.cloudCover >= 0.7) thick++;
    }
  }
  return { wetFrac: wet / n, cloudFrac: thick / n };
}

// The wet-memory clock. Stepped EVERY tick, including while another event is
// running, so a shower that fell during an ion storm still counts once the storm
// has gone. Returns the sky it sampled so the roll below can reuse it.
function noteWetSky() {
  const sky = sampleSkyCoarse();
  if (sky && sky.wetFrac >= RAINBOW_WET_ENOUGH) lastRainAtMs = Date.now();
  return sky;
}

// Returns 'rainbow' | 'triple_rainbow' | null, given this step's sampled sky.
// Sun elevation in degrees, the same curve the client draws the sky with
// (windshield.js: sin((hour-6)/12 · π) · 62). The two must agree, or the server
// announces a bow the canopy then refuses to draw.
function sunElevationDeg() {
  const hour = getBirdClock().hour;
  if (hour <= 5.5 || hour >= 18.5) return -1;
  const dayT = Math.min(1, Math.max(0, (hour - 6) / 12));
  return Math.sin(dayT * Math.PI) * 62;
}

// Returns 'rainbow' | 'double_rainbow' | 'triple_rainbow' | null, given this step's sampled sky.
function rollRainbow(sky) {
  if (!sky) return null;
  const now = Date.now();
  if (sky.wetFrac >= RAINBOW_WET_ENOUGH) return null;                           // the shower is still overhead
  if (!lastRainAtMs || now - lastRainAtMs > RAINBOW_MEMORY_MS) return null;     // no shower to be the back edge of
  if (sky.wetFrac <= 0) return null;                                            // a bow needs rain still falling somewhere
  if (sky.cloudFrac > RAINBOW_CLEAR_ENOUGH) return null;                        // ...and open sky for the sun to come through
  // Snow and sleet make no rainbow, and acid rain has other things on its mind.
  if (field.precipType !== 'rain') return null;
  const el = sunElevationDeg();
  if (el < RAINBOW_SUN_MIN_DEG || el > RAINBOW_SUN_MAX_DEG) return null;        // wait: the sun may still drop into range
  lastRainAtMs = 0;   // this shower has had its roll, hit or miss
  if (Math.random() >= RAINBOW_CHANCE_PER_SHOWER) return null;
  const r = Math.random();
  return r < TRIPLE_SHARE ? 'triple_rainbow' : r < TRIPLE_SHARE + DOUBLE_SHARE ? 'double_rainbow' : 'rainbow';
}

function stepWeatherEvent() {
  const now = Date.now();
  const lines = [];
  const sky = noteWetSky();
  if (!activeEvent) {
    // Today's scheduled hero event, if this is one of its days and it hasn't
    // already been and gone. The forecast has shown this coming all week; only
    // the hour of arrival was ever a secret.
    const today = field.date;
    const scheduled = today && scheduledFiredFor !== today ? heroEventForDate(today) : null;
    if (scheduled && Math.random() < SCHEDULED_EVENT_CHANCE_PER_30S) {
      scheduledFiredFor = today;
      // Fire-and-forget: the in-memory latch has already closed, so this write is
      // only about surviving a restart. A failed write costs at worst one repeat
      // after a reboot — never a stalled tick.
      setFlag('world', HERO_FIRED_FLAG, today).catch(err => console.error('[weather] hero-fired flag write failed:', err.message));
      const line = startWeatherEvent(scheduled);
      if (line) lines.push(line);
    } else if (Math.random() < AUTO_EVENT_CHANCE_PER_30S) {
      const line = startWeatherEvent(SCHEDULABLE_EVENTS[Math.floor(Math.random() * SCHEDULABLE_EVENTS.length)]);
      if (line) lines.push(line);
    } else {
      // Nothing severe is due. Is the sky doing the other thing?
      const bow = rollRainbow(sky);
      if (bow) { const line = startWeatherEvent(bow); if (line) lines.push(line); }
    }
    return { lines, event: currentEventSnapshot() };
  }
  const def = NAMED_EVENTS[activeEvent.type];
  while (activeEvent && now >= activeEvent.phaseEndsAtMs) {
    const next = PHASE_ORDER[PHASE_ORDER.indexOf(activeEvent.phase) + 1];
    if (!next) { activeEvent = null; break; }
    activeEvent.phase = next;
    activeEvent.phaseEndsAtMs = now + def.phases[next].secs * 1000;
    lines.push(announceFor(def.phases[next]));
  }
  return { lines, event: currentEventSnapshot() };
}

// Dev trigger (engine devTriggerWeatherEvent → here).
function triggerWeatherEvent(type) {
  if (!NAMED_EVENTS[type]) return { ok: false, error: `Unknown event "${type}". Options: ${Object.keys(NAMED_EVENTS).join(', ')}` };
  const line = startWeatherEvent(type);
  return { ok: true, line, label: NAMED_EVENTS[type].label, event: currentEventSnapshot() };
}

function smoothstep(t) {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  return t * t * (3 - 2 * t);
}

// ⚠ THE FIELD'S PRECIP TAXONOMY IS TWO WORDS WIDE. Anything downstream that branches on a
// richer set off a field precipType — 'thunderstorm', 'sleet', 'blizzard' — is unreachable,
// and several such branches were written on the strength of comments claiming otherwise.
// `severity` and `stormIntensity` are how the field says "worse than rain"; the TYPE is not.
// (`acid` is the one addition, and it is applied in sampleWeatherAt, not here.)
function precipTypeForFieldTemp(tempC) {
  return tempC <= 1 ? 'snow' : 'rain';
}

async function computeBounds() {
  const { rows } = await query(
    `SELECT MIN(grid_x) AS minx, MAX(grid_x) AS maxx, MIN(grid_y) AS miny, MAX(grid_y) AS maxy
     FROM zones WHERE map_id = 'map_world' AND grid_x IS NOT NULL AND grid_y IS NOT NULL`
  ).catch(() => ({ rows: [] }));
  const r = rows[0] || {};
  if (r.minx == null) return { minX: 0, maxX: 10, minY: 0, maxY: 10 };
  return { minX: r.minx, maxX: r.maxx, minY: r.miny, maxY: r.maxy };
}

// ⚠ A CELL IS SIZED IN TILES, NEVER AS A FRACTION OF THE MAP — and until 2026-09-10 it was the
// fraction: span * (0.22 + rand() * 0.18), over the extent of the WHOLE outdoor map. That reads as
// scale-independence and is the opposite of it — every cell in the world grew whenever a region was
// added anywhere. When Coldwater WAS the map, span was 92 and a cell came out 20-37 tiles across a
// 93x52 region: a front with an edge that crossed you. Deadwater, Terminus and the Scarletwastes
// (2026-08-11/12) sit far apart on a shared bounding box, which stretched span to 513, so a cell
// became 113-205 tiles — two to four times wider than all of Coldwater, and always taller than the
// map. Nothing broke and nothing was removed: every tile simply sat deep in the smooth middle of one
// blob with no edge to reach it. Measured over Coldwater on a rain day, 92% of tiles read the
// identical map-wide floor, the whole region's cloud spread was 0.018, and a tile watched for two
// real hours moved 0.07. A solid overcast sheet, drawn by a system that still believed it was
// drawing weather.
const CELL_R_MIN = 20, CELL_R_RANGE = 17;   // tiles — restores the pre-expansion 20-37 tile front
// ⚠ AND THE COUNTS BELOW WERE TUNED ON THAT SAME 93x52 MAP, so a fixed radius alone trades one flat
// sky for an empty one: three cells of 20-37 tiles scattered over a box seventeen times the area is
// seventeen times sparser, and most of the world carries no cell at all. Density per unit area is
// what the counts always meant, so they scale with the area they are scattered over. Cells landing
// on the void between regions are not waste — they drift, and weather arriving from off the edge of
// the land is the point.
const CELL_REF_AREA = 92 * 51;
// The blizzard's map-wide snow rate. Each tile reads 80-120% of it, re-rolled every ten
// minutes, and about one tile in twenty gets a lull with nothing falling.
const BLIZZARD_FLOOR = 0.6;              // the map the counts were tuned on (Coldwater alone)

// Build the day's systems from forecast[0]. count/intensity scale with weather
// type + precipChance; positions/velocities are seeded so the layout and the
// prevailing wind are reproducible for a given date.
function systemsForForecast(weatherType, precipChance, tempC, windKph, bounds, rand) {
  const width  = Math.max(1, bounds.maxX - bounds.minX);
  const height = Math.max(1, bounds.maxY - bounds.minY);
  const density = Math.max(1, Math.round((width * height) / CELL_REF_AREA));

  // One prevailing wind for the day; each cell jitters around it. When the
  // forecast carries a wind speed, the fronts drift proportionally faster — a
  // calm day barely moves, a gale rips across the map. Falls back to a random
  // breeze when no wind figure is available.
  const windAngle = rand() * Math.PI * 2;
  const windSpeed = windKph != null
    ? 0.05 + Math.min(1, windKph / 60) * 0.30       // ~0.05 (calm) → 0.35 (gale)
    : 0.08 + rand() * 0.22;                          // grid units per 30s advect
  const baseVx = Math.cos(windAngle) * windSpeed;
  const baseVy = Math.sin(windAngle) * windSpeed;

  const pType = precipTypeForFieldTemp(tempC);
  const systems = [];
  const spawn = (type, intensity) => {
    const radius = CELL_R_MIN + rand() * CELL_R_RANGE;   // tiles, not a fraction — see CELL_R_MIN
    systems.push({
      x: bounds.minX + rand() * width,
      y: bounds.minY + rand() * height,
      vx: baseVx * (0.7 + rand() * 0.6),
      vy: baseVy * (0.7 + rand() * 0.6),
      radius, type, intensity, precipType: pType,
      // A stable 0..1 draw that belongs to this CELL for its whole life. Used by the
      // per-region acid bias in sampleWeatherAt: the question "is this rain acid?" has
      // to be asked of the weather, not of the tile, or a player walking two steps west
      // would leave the acid behind. Seeded from the day's rand, so it is reproducible.
      seed: rand(),
    });
  };

  // ⚠ THE FLOOR HAS TO RISE WITH THE WEATHER, and until 2026-08-31 it did not: storm sat at
  // 0.5 and rain at 0.45, both BELOW a plain overcast day's 0.7. Measured across the map that
  // made a maximum thunderstorm (mean cloud 0.578) visibly clearer than a grey Tuesday (0.703),
  // so forcing Max Storm made most of the world LESS cloudy — the opposite of what the button
  // is for. A precipitating sky is overcast by definition; a storm is more so. The cells still
  // decide where it thickens on top of this, and severity still comes from them alone.
  let baseCloud = 0, basePrecip = 0, cloudCells = 0, precipCells = 0, stormCells = 0;
  // A blizzard is the one day with a map-wide fall: snow on nearly every tile at a steady
  // BLIZZARD_FLOOR, with extra cells thickening it where they pass. Rain keeps no floor.
  if (weatherType === 'blizzard')               { baseCloud = 0.9; basePrecip = BLIZZARD_FLOOR; cloudCells = 2; precipCells = 3; }
  else if (weatherType === 'clear')                  { cloudCells = rand() < 0.5 ? 1 : 0; }
  else if (weatherType === 'fog' || weatherType === 'haze') { baseCloud = 0.3; cloudCells = 1; }
  else if (weatherType === 'cloudy')            { baseCloud = 0.4; cloudCells = 2 + Math.floor(rand() * 2); }
  else if (weatherType === 'overcast')          { baseCloud = 0.7; cloudCells = 2 + Math.floor(rand() * 3); }
  else if (STORM_TYPES.has(weatherType))        { baseCloud = 0.8; cloudCells = 1 + Math.floor(rand() * 2); stormCells = 1 + Math.floor(rand() * 2); }
  else if (PRECIP_TYPES.has(weatherType))       { baseCloud = 0.72; cloudCells = 2; precipCells = 1 + Math.floor(rand() * 2); }
  else                                          { cloudCells = 1; }

  for (let i = 0; i < cloudCells  * density; i++) spawn('cloud',  0.5 + rand() * 0.4);
  for (let i = 0; i < precipCells * density; i++) spawn('precip', 0.5 + precipChance * 0.5);
  for (let i = 0; i < stormCells  * density; i++) spawn('storm',  0.6 + precipChance * 0.4);

  // The day's prevailing wind — the one that drifts every cell — so the same wind can drive the
  // flight sim's HUD wind arrow + turbulence, not a separate per-hour formula. Angle is in grid
  // (x,y) space (baseVx/baseVy); windKph is the forecast speed the drift already scales with.
  return { systems, baseCloud, basePrecip, wind: { angle: windAngle, kph: windKph } };
}

function seedField(date, forecast0, bounds) {
  const rand = mulberry32(seedFromString(`weatherfield:${date}`));
  const weatherType  = forecast0?.weatherType ?? 'clear';
  const tempC        = forecast0?.tempC ?? 12;
  const precipChance = forecast0?.precipChance ?? 0.05;
  const windKph      = forecast0?.windKph ?? null;
  const { systems, baseCloud, basePrecip, wind } = systemsForForecast(weatherType, precipChance, tempC, windKph, bounds, rand);
  field.date         = toDateString(date);   // the day whose hero event is due
  field.systems      = systems;
  field.baseCloud    = baseCloud;
  field.basePrecip   = basePrecip || 0;
  field.baseSeverity = severityForForecast0(weatherType, tempC, windKph);
  field.precipType   = precipTypeForFieldTemp(tempC);   // what the day's cells are dropping — a rainbow needs it to be rain
  field.bounds       = bounds;
  field.wind         = wind;
  // a client drawing the cells itself (the stands) takes a fresh copy now, and only now
  emit('weather.field', { reason: 'seed' });
}

// Drift every cell one step; torus-wrap (with padding) so cells re-enter the
// map naturally and the system count stays stable. Pure in-memory math.
function advectField() {
  const b = field.bounds;
  if (!b) return;
  const pad = 2;
  for (const s of field.systems) {
    s.x += s.vx;
    s.y += s.vy;
    const lo = b.minX - s.radius - pad, spanX = (b.maxX - b.minX) + s.radius * 2 + pad * 2;
    const loY = b.minY - s.radius - pad, spanY = (b.maxY - b.minY) + s.radius * 2 + pad * 2;
    if (s.x < lo)  s.x += spanX; else if (s.x > lo + spanX)  s.x -= spanX;
    if (s.y < loY) s.y += spanY; else if (s.y > loY + spanY) s.y -= spanY;
  }
}

// The shared sampler handed to the engine. O(systems) — and systems stopped being single digits on
// 2026-09-10: a tile-sized cell over a four-region map is ~40-70 of them (see CELL_R_MIN). Measured,
// that is still nothing here — 150k samples in 4 ms — and the two callers that sweep are the 88
// streetlight zones on the 30s tick and the dev weather map's 2,236 tiles on a panel refresh. What
// it is NOT free for is the WIRE: see CLIENT_CELL_RANGE in plugins/flight/state.js.
// ⚠ 'cloudCell' IS THE CELL CONTRIBUTION ALONE, AND IT IS NOT THE SAME QUESTION AS 'cloudCover'.
// Two readers want two different numbers. The GAME wants "how much cloud is over this tile",
// which is the floor and the cells together — that is what a player is standing under. A DEV MAP
// wants "where are the cells", which is the floor EXCLUDED, because the floor is identical
// everywhere and is therefore the one part of the number that can tell you nothing. Collapsing
// them cost a readout: with the storm floor at 0.8, max(floor, cell) put 1952 of 2236 tiles in a
// single shade and the weather map went flat grey — every cell invisible, on the screen whose
// entire job is showing you where the cells are. Cheap to carry both; impossible to recover
// either from the other afterwards.
function sampleWeatherAt(gx, gy) {
  let cloudCover = Math.max(field.baseCloud, eventCloudFloor()), precipRate = 0, stormIntensity = 0, tempOffset = 0;
  let cloudCell = 0;                  // cell-only cloud, floor excluded — see above
  let precipType = 'none';
  let wetCell = null;                 // the cell actually raining on this tile (owns the acid roll)
  if (gx == null || gy == null) return { cloudCover, cloudCell, precipRate, precipType, tempOffset, stormIntensity, severity: currentBaseSeverity() };
  for (const s of field.systems) {
    const dist = Math.hypot(gx - s.x, gy - s.y);
    if (dist >= s.radius) continue;
    const f = s.intensity * smoothstep(1 - dist / s.radius);
    if (f <= 0) continue;
    cloudCover = Math.max(cloudCover, f);
    cloudCell  = Math.max(cloudCell, f);
    tempOffset -= f * K_TEMP;
    if (s.type === 'precip' || s.type === 'storm') {
      if (f > precipRate) { precipRate = f; precipType = s.precipType; wetCell = s; }
      if (s.type === 'storm') stormIntensity = Math.max(stormIntensity, f);
    }
  }
  // Static per-region climate lean (e.g. The Reach reads hotter + drier). Applied
  // before severity so a drier region also reads a touch less precip-severe. Felt
  // downstream because getZoneTemperature folds this tempOffset into ambient temp.
  const bias = regionBiasAt(gx, gy);
  if (bias) {
    tempOffset += bias.temp;
    if (bias.dryness != null) { precipRate *= bias.dryness; cloudCover *= bias.dryness; cloudCell *= bias.dryness; }
    // Does the rain here burn? Asked of the CELL, not the tile: s.seed is fixed for
    // that cell's whole life, so a squall is acid or it is not and stays that way as
    // it drifts. Applied after dryness so a region that is both drier and acidic
    // rains less often, and burns when it does.
    if (bias.acid && precipRate > 0 && wetCell && wetCell.seed < bias.acid) precipType = 'acid';
  }
  if (field.basePrecip > 0) {
    const n = Math.sin(gx * 12.9898 + gy * 78.233 + Math.floor(Date.now() / 600000) * 3.17) * 43758.5453;
    const r = n - Math.floor(n);
    const floor = r < 0.05 ? 0 : field.basePrecip * (0.8 + 0.4 * r);
    if (floor > precipRate) { precipRate = floor; precipType = 'snow'; }
  }
  precipRate *= eventPrecipScale();
  // Local severity: the day-level floor (lifted by any named event), intensified
  // where a storm cell sits overhead or precip runs torrential on this tile.
  const precipSev = precipRate >= PRECIP_SEVERE ? (precipRate - PRECIP_SEVERE) / (1 - PRECIP_SEVERE) : 0;
  const severity = Math.min(1, Math.max(currentBaseSeverity(), stormIntensity, precipSev));
  // Acid-rain overlay: an active acid event makes whatever precip is falling on
  // this tile acidic (rides existing rain — no new weather type). 7b reads this.
  const acid = eventPrecipOverride();
  if (acid && precipRate > 0) precipType = acid;
  return {
    cloudCover: Math.min(1, cloudCover),
    cloudCell: Math.min(1, cloudCell),
    precipRate: Math.min(1, precipRate),
    precipType,
    tempOffset,
    stormIntensity: Math.min(1, stormIntensity),
    severity,
  };
}

// `gx`/`gy` are optional: with them the snapshot also carries `floorAt`, the cloud floor at that
// tile, cut by its region's dryness exactly as sampleWeatherAt cuts it. The canopy draws the floor
// as cloud, so a dry region has to be handed its own.
function getWeatherFieldSnapshot(gx = null, gy = null) {
  const floor = Math.max(field.baseCloud, eventCloudFloor());
  const dry = gx == null || gy == null ? null : regionBiasAt(gx, gy)?.dryness;
  return {
    floorAt: Math.min(1, floor * (dry ?? 1)),
    bounds: field.bounds,
    baseSeverity: currentBaseSeverity(),
    // ⚠ THE CELLS ARE NOT THE WHOLE SKY. sampleWeatherAt opens at this floor and only then
    // takes the max over the cells, so a snapshot that omitted it described a sky 0.5–0.8
    // less cloudy everywhere than the one the ground was standing under. The flight sim
    // consumes exactly this snapshot and opened its own sampler at zero to match.
    baseCloud: Math.max(field.baseCloud, eventCloudFloor()),
    precipScale: eventPrecipScale(),
    // The blizzard's map-wide snow, the same floor sampleWeatherAt opens at. Without it the
    // client's sampler saw only the cells and stopped the flakes between them.
    basePrecip: field.basePrecip,
    wind: field.wind,
    regionBias: field.regionBoxes.map(b => ({ id: b.id, temp: b.temp, dryness: b.dryness, acid: b.acid })),
    systems: field.systems.map(s => ({
      x: s.x, y: s.y, radius: s.radius, vx: s.vx, vy: s.vy,
      type: s.type, intensity: s.intensity, precipType: s.precipType,
    })),
  };
}

async function reseedFromForecast0(forecast0) {
  if (!forecast0) return;
  const bounds = field.bounds || await computeBounds();
  seedField(forecast0.date, forecast0, bounds);
}

// Move the nearest wet cell so it sits over (gx, gy), for staff who force rain and want to see it.
// The seeded layout is a function of the date, so pressing "rain" again lands the cells in the same
// places, often a hundred tiles from the person pressing it. A storm day moves a storm cell, so the
// lightning comes too. Returns false when the day has no wet cell to move.
export function bringWetCellOver(gx, gy) {
  if (gx == null || gy == null) return false;
  const wet = field.systems.filter(s => s.type === 'precip' || s.type === 'storm');
  const storms = wet.filter(s => s.type === 'storm');
  const pool = storms.length ? storms : wet;
  if (!pool.length) return false;
  let best = pool[0], bestD = Infinity;
  for (const s of pool) {
    const d = Math.hypot(gx - s.x, gy - s.y);
    if (d < bestD) { best = s; bestD = d; }
  }
  best.x = gx;
  best.y = gy;
  emit('weather.field', { reason: 'moved' });
  return true;
}

// ── EMP consequences ────────────────────────────────────────────────────────
//
// The blackout itself is the engine's (forceGridBlackout). What a pulse does to
// things PEOPLE are carrying is content-shaped, so it lives out here.
//
// Two different lifetimes, deliberately:
//   • Gear is fried DURABLY (`custom_data.fried`) and stays dead until someone
//     repairs it — losing your tablet to a storm you were warned about is the
//     teeth, and the fix is an existing bench repair, not a new system.
//   • Chrome is knocked out TRANSIENTLY, in memory only. Permanently bricking an
//     augment the player paid surgery for is a different, much crueller game, and
//     a minutes-long transient has no business in the DB (see the persistence
//     tiers in docs/architecture.md).
const AUG_BLACKOUT_MS_PER_MIN = 60_000;

async function fryCarriedElectronics(playerIds) {
  if (!playerIds.length) return new Map();
  // One round trip for every live player's carried gear. `container_id` rides
  // along so a device tucked inside a faraday sleeve can be spared.
  const { rows } = await query(
    `SELECT pi.id, pi.player_id, pi.container_id, pi.item_id, pi.custom_data, i.name, i.tags
       FROM player_inventory pi JOIN items i ON i.id = pi.item_id
      WHERE pi.player_id = ANY($1::text[])`,
    [playerIds]
  );
  const byId = new Map(rows.map(r => [r.id, r]));
  const isShielded = r => !!r?.tags?.shielded;
  const victims = rows.filter(r => {
    if (!r.tags?.electronic || isShielded(r)) return false;
    if (r.custom_data?.fried) return false;                 // already dead
    return !isShielded(byId.get(r.container_id));           // in a faraday bag = spared
  });
  if (!victims.length) return new Map();
  await query(
    `UPDATE player_inventory SET custom_data = COALESCE(custom_data, '{}'::jsonb) || '{"fried":true}'::jsonb
      WHERE id = ANY($1::text[])`,
    [victims.map(v => v.id)]
  );
  const namesByPlayer = new Map();
  for (const v of victims) {
    if (!namesByPlayer.has(v.player_id)) namesByPlayer.set(v.player_id, []);
    namesByPlayer.get(v.player_id).push(v.name);
  }
  return namesByPlayer;
}

// The pulse is scoped by ZONE when a caller supplies one, and global otherwise.
//
// That parameter exists so a hand-thrown EMP charge (Nullcraft) is the SAME
// pulse the ion storm fires — same fry rule, same `fried` instance flag, same
// faraday-bag exemption, same chrome blackout, same bench repair — rather than a
// second implementation that would inevitably disagree about what a shielded
// container does. A charge is a small storm; the sky is a large one.
// Every strike goes to every client, because the server can't tell who's looking at the sky: a boat,
// a cab, a free-look walker and an aeroplane each hold their own position. The client culls on range.
// `d` is tiles from the player's body, for the views that have no world position of their own.
on('weather.lightningStrike', ({ gx, gy, intensity, cc }) => {
  if (!Number.isFinite(gx) || !Number.isFinite(gy)) return;
  for (const p of getAllLivePlayers()) {
    const a = powerAnchorOf(world.zones.get(p.current_zone));
    sendToPlayer(p.id, { type: 'lightning_strike', gx, gy, intensity, cc: !!cc, d: a ? Math.round(Math.hypot(a.x - gx, a.y - gy)) : null });
  }
});

on('weather.empPulse', async (pulse) => {
  const { minutes, zoneId = null } = pulse;

  // ── WHAT A PULSE DOES TO A VEHICLE ─────────────────────────────────────────
  //
  // A third lifetime, and the reason it is a third rather than a case of one of
  // the two above: a truck's GPS head is not in anybody's pockets (so the fry
  // rule cannot see it) and it is not chrome (so the augment path cannot either).
  // It is a box bolted to a thing at a grid coordinate, and the only question
  // that decides its fate is whether that coordinate was inside the blast.
  //
  // ⚠ TRANSIENT, LIKE CHROME AND UNLIKE POCKET GEAR. Permanently bricking the
  // nav head of a rig somebody paid sixteen thousand credits for — with no way
  // to carry it to a bench, because it is welded into the dash — is the crueller
  // game the chrome rule already refuses to play. The boards reboot.
  //
  // ⚠ AND THE ENGINE IS NEVER TOUCHED. A diesel needs no electronics to keep
  // running and a piston aero engine needs a magneto; what dies is everything
  // that was listening to the sky. Losing the drive would make this a hazard
  // that kills you, and the whole point of it is the one that doesn't.
  //
  // The targets arrive by gather hook and carry their own `knockOut`, the same
  // arrangement `tech.targets` uses: this file never learns what an aircraft is,
  // and a fourth vehicle joins by answering the hook.
  const vehUntil = Date.now() + (minutes || 1) * AUG_BLACKOUT_MS_PER_MIN;
  for (const v of await gatherHook('vehicle.crewed')) {
    if (!empReaches(pulse, v?.x, v?.y, v?.mapId || 'map_world')) continue;
    try { v.knockOut?.(vehUntil); }
    catch (e) { console.error(`[weather] EMP knockout failed: ${e.message}`); }
  }

  const players = getAllLivePlayers().filter(p => !zoneId || p.current_zone === zoneId);
  if (!players.length) return;
  let fried;
  try { fried = await fryCarriedElectronics(players.map(p => p.id)); }
  catch (e) { console.error(`[weather] EMP fry failed: ${e.message}`); return; }

  const until = Date.now() + (minutes || 1) * AUG_BLACKOUT_MS_PER_MIN;
  for (const player of players) {
    const lines = [];
    if (player.chromed) {
      player._augFriedUntil = until;
      // Soak is cached on the live player, so the window only bites if we
      // recompute at both ends of it. Twice per hero event, on a deliberate-
      // action tier path — not a tick.
      recomputeEquipped(player).catch(() => {});
      setTimeout(() => {
        if (player._augFriedUntil !== until) return;   // a later pulse owns it now
        player._augFriedUntil = 0;
        recomputeEquipped(player).catch(() => {});
        sendToPlayer(player.id, { type: 'output', message: `<span class="msg-system">Your chrome comes back up with a lurch, rebooting somewhere behind your eyes.</span>` });
      }, until - Date.now()).unref?.();
      lines.push(`<span class="msg-system">Your chrome stutters and drops out. Whatever it was doing for you, it isn't doing it now.</span>`);
    }
    const names = fried.get(player.id);
    if (names?.length) {
      const list = names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
      lines.push(`<span class="msg-system">Something in your pockets pops. ${list}: dead. Cooked right through.</span>`);
    }
    for (const message of lines) sendToPlayer(player.id, { type: 'output', message });
  }
});

// The sky isn't the only thing that can cause one of these. A VINE quest step,
// a corp sabotage script, or a reactor someone shouldn't have touched can all
// reach for a hero event through the ordinary action registry.
//
//   { type: 'WEATHER_EVENT', event: 'ion_storm' }
registerAction({
  type: 'WEATHER_EVENT',
  handler: ({ params }) => {
    const type = String(params?.event || params?.value || '').trim();
    if (!NAMED_EVENTS[type]) return { ok: false, error: `Unknown weather event "${type}".` };
    return devTriggerWeatherEvent(type);
  },
});

// A city plant coming apart takes the grid's regulation with it, and the sky
// notices. Blowing the turbine hall is now a way to CAUSE an ion storm, which
// makes the destructible-power path something a player might do on purpose.
on('generator.destroyed', ({ generatorType }) => {
  if (generatorType !== 'generator') return;   // a plant, not a junction box
  if (activeEvent) return;                     // one hero event at a time
  devTriggerWeatherEvent('ion_storm');
});

export const hooks = {
  'environment.init': async ({ setWeatherState, climateProfile, registerWeatherField, registerWeatherFieldSnapshot, registerWeatherFieldAdvance, registerWeatherEventStep, registerWeatherEventTrigger, registerWeatherRegionRefresh }) => {
    // Recover the fired-latch before anything can tick, so a boot in the middle of
    // a hero day knows the storm has already been.
    scheduledFiredFor = (await getFlag('world', HERO_FIRED_FLAG)) ?? null;
    const forecast = await loadForecast(setWeatherState, climateProfile);
    const bounds = await computeBounds();
    seedField(forecast[0].date, forecast[0], bounds);
    const rb = await computeRegionBoxes();            // static per-region climate lean
    field.regionBoxes = rb.boxes; field.regionSpans = rb.spans;
    if (registerWeatherRegionRefresh) registerWeatherRegionRefresh(async () => {
      const next = await computeRegionBoxes();
      field.regionBoxes = next.boxes; field.regionSpans = next.spans;
    });
    if (registerWeatherField) registerWeatherField(sampleWeatherAt);
    if (registerWeatherFieldSnapshot) registerWeatherFieldSnapshot(getWeatherFieldSnapshot);
    if (registerWeatherFieldAdvance) registerWeatherFieldAdvance(advectField);
    if (registerWeatherEventStep) registerWeatherEventStep(stepWeatherEvent);
    if (registerWeatherEventTrigger) registerWeatherEventTrigger(triggerWeatherEvent);
  },

  'environment.advanceWeather': async ({ setWeatherState, rollAndSetCurrentPrecip, getHUDPayload, broadcast, currentForecast, climateProfile }) => {
    const shifted = currentForecast.slice(1);
    const newDate = addDays(currentForecast[6].date, 1);
    const generated = generateWeatherForDate(newDate, climateProfile);

    const nextForecast = [
      ...shifted,
      { date: newDate, weatherType: generated.weatherType, tempC: generated.tempC, windKph: generated.windKph, humidityPct: generated.humidityPct, precipChance: generated.precipChance },
    ].map((f, i) => ({ ...f, forecastDay: i, severity: severityForForecast0(f.weatherType, f.tempC, f.windKph), ...heroFieldsFor(f.date) }));

    await writeForecast(nextForecast.map(f =>
      [f.forecastDay, f.date, f.weatherType, f.tempC, f.windKph ?? 0, f.humidityPct ?? 60]));
    setWeatherState(nextForecast[0].weatherType, nextForecast[0].tempC, nextForecast);
    // Roll current precip against the new day's forecasted precipChance.
    rollAndSetCurrentPrecip(nextForecast[0].weatherType, nextForecast[0].tempC, nextForecast[0].precipChance ?? 0.05);
    // Re-seed the moving field for the new day.
    seedField(nextForecast[0].date, nextForecast[0], field.bounds || await computeBounds());
    if (broadcast) broadcast({ type: 'environment.sync', ...getHUDPayload() });
  },

  'environment.recalculateForecast': async ({ setWeatherState, climateProfile, currentDate }) => {
    await regenerateFullForecast(currentDate, climateProfile);
    const forecast = await loadForecast(setWeatherState, climateProfile);
    seedField(forecast[0].date, forecast[0], field.bounds || await computeBounds());
  },

  // Fired by the engine after a dev weather override so the field re-seeds to
  // match the forced weather/intensity (Max Storm → full storm cells; clear → drain).
  'environment.weatherFieldSync': async ({ forecast0 }) => {
    await reseedFromForecast0(forecast0);
  },

  // Devpanel "schedule future weather" — edits a single upcoming forecast day
  // (1-6) in place, ahead of it becoming today. Unlike the day-0 override this
  // doesn't touch current conditions or the live field; it just rewrites the
  // stored forecast row so the day arrives severe when it rolls around.
  'environment.scheduleForecastDay': async ({ forecastDay, weatherType, tempC, windKph, humidityPct, setWeatherState, currentForecast }) => {
    const idx = currentForecast.findIndex(f => f.forecastDay === forecastDay);
    if (idx === -1) throw new Error('Forecast day not found');
    const existing = currentForecast[idx];
    const next = {
      ...existing,
      weatherType: weatherType ?? existing.weatherType,
      tempC: tempC !== undefined ? Number(tempC) : existing.tempC,
      windKph: windKph !== undefined ? Number(windKph) : existing.windKph,
      humidityPct: humidityPct !== undefined ? Number(humidityPct) : existing.humidityPct,
    };
    next.severity = severityForForecast0(next.weatherType, next.tempC, next.windKph);
    await query(
      `UPDATE weather_forecast SET weather_type = $1, temp_c = $2, wind_kph = $3, humidity_pct = $4 WHERE forecast_day = $5`,
      [next.weatherType, next.tempC, next.windKph ?? 0, next.humidityPct ?? 60, forecastDay]
    );
    const nextForecast = currentForecast.map((f, i) => (i === idx ? next : f));
    setWeatherState(nextForecast[0].weatherType, nextForecast[0].tempC, nextForecast);
  },
};
