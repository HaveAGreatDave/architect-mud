import { state } from '../state.js';
import { formatTemp } from '../../../shared/settings.js';
import { setWeatherFx, setDrugFieldFx as aimDrugSlot, setWeatherFxLight } from './weather-fx.js';
import { lightAt } from '../../../shared/sky-keys.js';
import { doyOf } from '../../../shared/moon.js';
import { PRECIP_SEEN_RATE } from '../../../shared/precip-look.js';
import { moonPhaseOf } from '../../../shared/moon.js';

// ── THE RENDERER HAS TO BE TOLD WHAT MONTH IT IS ──────────────────────────────
//
// ⚠ PUSHED, NOT PULLED, AND THAT DIRECTION IS THE WHOLE OF IT. The starling's year in
// client/shared/birds.js swings a flock from a party of nine to a cloud of a thousand, and the only
// place in the client that knows the game's calendar is this module. windshield.js may NOT import it
// back: the cold open paints that file before there is a session at all, and every one of the
// `scripts/shapes/*` gates loads it against a DOM stub with no environment in reach.
//
// So the owner of the fact hands it over, optionally, exactly as helm-view and freelook-view import
// THIS module — a renderer that is not there simply never gets told, and `BIRD_DOY` stays null,
// which `seasonalSize` reads as "no season information" and answers unseasoned.
//
// ⚠ AND ONLY ONCE THE RENDERER IS ALREADY HERE. This used to `import('./windshield.js')` at load,
// which fetched all 5 MB of GLASS on the login screen for every player. Now whoever loads a view
// with GLASS in it (lazy-views.js) hands the module over through wireGlass(), and the values this
// module has been keeping are pushed across at that point.
let _setBirdSeason = null, _setBirdWeather = null;
export function wireGlass(m) {
  if (!m || _setBirdSeason || _setBirdWeather) return;
  _setBirdSeason = m.setBirdSeason || null;
  _setBirdWeather = m.setBirdWeather || null;
  m.setLockBoardFeed?.(lockBoardFeed);
  if (_setBirdSeason && envDoy != null) _setBirdSeason(envDoy);   // the clock may have beaten the renderer
  if (_setBirdWeather && (envWxToday || envWxTomorrow)) _setBirdWeather(envWxToday, envWxTomorrow);
}
let envDoy = null;
// Today's weather and tomorrow's, for the hawks (weatherTell in birds.js). Tomorrow only arrives on the
// messages that carry the forecast (sync, daily), so it is kept between them.
let envWxToday = null, envWxTomorrow = null;

const DAY_PHASES_CLIENT = [
  { name: 'dawn',  start: 5 * 60,  end: 7 * 60,  icon: '🌅' },
  { name: 'day',   start: 7 * 60,  end: 17 * 60, icon: '☀' },
  { name: 'dusk',  start: 17 * 60, end: 20 * 60, icon: '🌇' },
  { name: 'night', start: 20 * 60, end: 5 * 60,  icon: '🌙' },
];

function timeIconForMinutes(m) {
  if (m >= 5 * 60 && m < 7 * 60)  return DAY_PHASES_CLIENT[0].icon;
  if (m >= 7 * 60 && m < 17 * 60) return DAY_PHASES_CLIENT[1].icon;
  if (m >= 17 * 60 && m < 20 * 60) return DAY_PHASES_CLIENT[2].icon;
  return DAY_PHASES_CLIENT[3].icon;
}

function parseHHMM(str) {
  const [h, m] = (str || '0:0').split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

function formatHHMM(m) {
  const h = Math.floor(m / 60) % 24;
  const mm = m % 60;
  return `${String(h).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

const DAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// "Thu 14 Jul 2087" from the server's `YYYY-MM-DD` game date + 1..7 day index.
// The day index comes off the payload rather than being derived here so the HUD
// can never disagree with the scheduler about what day it is.
function formatGameDate(dateStr, dow) {
  if (!dateStr) return '';
  const [y, m, d] = String(dateStr).slice(0, 10).split('-').map(Number);
  if (!y || !m || !d) return '';
  const day = DAY_NAMES[(dow || 0) - 1];
  return `${day ? day + ' ' : ''}${d} ${MONTH_NAMES[m - 1]} ${y}`;
}

// Mirrors WETNESS_LABELS in markup.js — the same ladder the `$wet` token uses,
// so the HUD and the prose never describe the same soaking differently.
const WETNESS_BANDS = [
  [85, 'Sopping'],
  [70, 'Drenched'],
  [50, 'Soaked'],
  [30, 'Wet'],
  [10, 'Damp'],
];

function wetnessLabel(v) {
  for (const [floor, label] of WETNESS_BANDS) if (v >= floor) return label;
  return 'Dry';   // bone dry still reads — the panel says where you stand, always
}

let clientMinutes = null;
let envDateStr = '';
// Tonight's moon, derived from the game date above. ⚠ null until the clock arrives, and it must
// stay null rather than defaulting to 0.5 here: `paintWindshield` already applies that default, and
// a second copy of it would be this module quietly asserting a half moon on a client that has not
// been told the date yet — indistinguishable, from the seat, from the bug this replaced.
let envMoon = null;
let envWeatherIcon = '—';
let envDayWeatherIcon = '—';   // the day's icon off the HUD payload, put back when you go indoors
let envTempC = null;
let envCurrentWeatherType = null;
let envCurrentPrecipIntensity = null;
// ⚠ WHO OWNS THE CURRENT-WEATHER LINE. Outdoors it is the tile you stand on (the zone tick and
// the visibility payload); indoors it is the city's (clockTick / sync). Rain only falls under a
// cell, and the per-minute clockTick used to overwrite the local line with the day's headline,
// so a dry street on a rain day said "Light rain" for most of every minute.
let envLocalWx = false;
let envBodyTempC = null;
let envWindKph = null;
let envHumidity = null;
let envFeelsLikeC = null;

// --- Weather FX overlay driver ---
// Tracked separately from the HUD labels because the overlay needs the raw
// weather taxonomy + local precip rate + indoor flag, not the display strings.
let fxIndoor = true;             // default suppressed until a visibility fetch confirms outdoors
let fxWeatherType = null;        // headline type: fog/haze/ash/clear/...
let fxPrecipType = 'none';       // active precip taxonomy (rain/snow/sleet/...)
let fxPrecipRate = 0;            // 0..1 local precip intensity
const WIND_FX_KPH = 40;          // gust streaks only show in genuinely windy weather

// ── Dream / hallucination FX override ───────────────────────────────────────
//
// A dream or a trip drives the particle field directly, ignoring the real
// weather and the indoor gate entirely. Ash falling in a windowless corridor is
// exactly the point — the room is not obeying the rules, and the cheapest way to
// SHOW that (rather than describe it) is to run weather where weather cannot be.
//
// Held here rather than pushed straight at weather-fx.js because environment
// re-resolves on every tick and would otherwise stamp the override out within a
// second.
let dreamFx = null;   // { effect, intensity } | null

// A DRUG's own field symptom, from the `drug_fx` message. Held separately from
// `dreamFx` and ranked BELOW it: inside a dreamzone the room is the dream's to
// describe, and a drug that put you there has already had its say. Outside one
// they never both exist, so the ordering only ever settles the dissociatives.
//
// ⚠ THAT ORDERING IS NOW WITHIN THE SYMPTOM SLOT ONLY. It used to rank against the
// WEATHER as well, in one ladder that returned a single effect — so a drug returned
// early and the rain stopped falling. See resolveFieldFx below.
let drugFieldFx = null;   // { effect, intensity } | null

export function setDreamFx(fx) {
  dreamFx = fx && fx.effect && fx.effect !== 'none'
    ? { effect: fx.effect, intensity: Math.max(0, Math.min(1, Number(fx.intensity) || 0.5)) }
    : null;
  refreshWeatherFx();
}

export function setDrugFieldFx(fx) {
  drugFieldFx = fx && fx.effect && fx.effect !== 'none'
    ? { effect: fx.effect, intensity: Math.max(0, Math.min(1, Number(fx.intensity) || 0.5)) }
    : null;
  refreshWeatherFx();
}

// ── TWO SLOTS: THE WEATHER OUTSIDE, AND THE SYMPTOM BEHIND YOUR EYE ─────────
//
// These were one function and one ladder, which meant the field canvas could show
// exactly one of them. A drug returned first, so taking a psychedelic in the rain
// STOPPED THE RAIN — the sky is not on drugs. weather-fx.js holds a slot for each
// now and composites them, so what these two resolve is independent.

// The SYMPTOM slot. No indoor gate and no unreal gate, on purpose: a symptom is
// inside you and travels with you into a windowless corridor.
function resolveFieldFx() {
  if (dreamFx) return { effect: dreamFx.effect, intensity: dreamFx.intensity };
  if (drugFieldFx) return { effect: drugFieldFx.effect, intensity: drugFieldFx.intensity };
  return { effect: 'none', intensity: 0 };
}

// The WEATHER slot.
function resolveWeatherFx() {
  // ⚠ A DREAM STILL TAKES THE SKY, AND IT IS THE ONE THING THAT DOES. Your body is in
  // the room but the dreamscape is where you are, and its field is the dream's to
  // describe — ash falling in a windowless corridor is the whole point, and rain
  // falling through it alongside would be the city leaking back in. An ORDINARY drug
  // takes no such claim, which is the change: you are high in Coldwater, in the rain.
  if (dreamFx) return { effect: 'none', intensity: 0, windKph: 0 };
  // Real weather cannot fall in an unreal room. A scripted override still can, and now
  // does it through the SYMPTOM slot (resolveFieldFx) rather than by borrowing this one —
  // that's a thing the corridor is DOING, not the city leaking in.
  if (envUnreal) return { effect: 'none', intensity: 0, windKph: 0 };
  if (fxIndoor) return { effect: 'none', intensity: 0, windKph: envWindKph || 0 };
  // a trace too thin to draw isn't drawn, as it isn't heard (PRECIP_SEEN_RATE)
  const pt = fxPrecipRate > 0 && fxPrecipRate < PRECIP_SEEN_RATE ? 'none' : fxPrecipType;
  if (pt === 'rain' || pt === 'sleet' || pt === 'thunderstorm' || pt === 'storm' || pt === 'acid')
    return { effect: 'rain', intensity: fxPrecipRate || 0.5, windKph: envWindKph || 0 };  // acid renders as rain; the green tint is the event overlay
  if (pt === 'snow' || pt === 'blizzard')
    return { effect: 'snow', intensity: fxPrecipRate || 0.5, windKph: envWindKph || 0 };
  if (fxWeatherType === 'ash') return { effect: 'ash', intensity: 0.6, windKph: envWindKph || 0 };
  if (fxWeatherType === 'fog' || fxWeatherType === 'haze')
    return { effect: 'fog', intensity: fxWeatherType === 'fog' ? 0.85 : 0.5, windKph: envWindKph || 0 };
  if ((envWindKph || 0) >= WIND_FX_KPH)
    return { effect: 'wind', intensity: Math.min(1, ((envWindKph || 0) - 30) / 45), windKph: envWindKph || 0 };
  return { effect: 'none', intensity: 0, windKph: envWindKph || 0 };
}

function refreshWeatherFx() {
  setWeatherFx(resolveWeatherFx());
  aimDrugSlot(resolveFieldFx());
}

function bodyFeelLabel(tempC) {
  if (tempC === null) return '';
  if (tempC <= 0)  return 'Freezing';
  if (tempC <= 8)  return 'Cold';
  if (tempC <= 15) return 'Chilly';
  if (tempC <= 24) return 'Comfortable';
  if (tempC <= 30) return 'Warm';
  if (tempC <= 37) return 'Hot';
  return 'Overheating';
}

// ── The unreal environment (the prologue's corridor) ────────────────────────
//
// The Inbetween is not a place with weather in it. A HUD reading "☁ 14°C, light
// rain" over a room with no floor is the single loudest immersion break in the
// whole prologue — it tells a brand-new player that the metaphysical corridor
// they're standing in is really just a room in Coldwater. So while the server
// says the zone is unreal (`env_unreal`, pushed by plugins/prologue off
// `flags.prologue`), the weather rows come off entirely and the clock stops
// telling the truth: time doesn't run here either.
//
// Driven by a push rather than read off the zone because the client is never
// told a zone's flags — same seam, and for the same reason, as `tablet_access`.
let envUnreal = false;
const UNREAL_GLYPHS = ['?', '–', '∅', '8', '0'];

export function setEnvUnreal(on) {
  const next = !!on;
  if (next === envUnreal) return;
  envUnreal = next;
  // the intro's screen is bare but for the way out: no pack, arrange, tablet or camera chips till the Clone Facility
  // (freelook-view.js reads it)
  if (next) document.documentElement.dataset.intro = '1'; else delete document.documentElement.dataset.intro;
  // The weather rows and the temperature come off outright; the clock stays,
  // scrambled, because a missing clock reads as a broken HUD where a wrong one
  // reads as a wrong world.
  const hide = envUnreal ? 'none' : '';
  for (const el of document.querySelectorAll('#env-hud-sidebar .env-hud-weather, #mob-hud-env .env-hud-weather'))
    el.style.display = hide;
  renderEnvironmentHUD();   // repaints the clock and the weather rows
  refreshWeatherFx();       // and stops any rain that was already falling
}

export function isEnvUnreal() { return envUnreal; }

// A clock that means nothing, and means something different every tick.
function unrealClockStr() {
  const g = () => UNREAL_GLYPHS[Math.floor(Math.random() * UNREAL_GLYPHS.length)];
  return `${g()}${g()}:${g()}${g()}`;
}

function renderEnvironmentHUD() {
  if (clientMinutes === null) return;
  const timeStr = envUnreal ? unrealClockStr() : formatHHMM(clientMinutes);
  const timeIcon = envUnreal ? '∞' : timeIconForMinutes(clientMinutes);
  const tempStr = envTempC !== null ? formatTemp(envTempC) : '—';
  const feelStr = bodyFeelLabel(envTempC);
  const precipLabel = envCurrentPrecipIntensity && envCurrentPrecipIntensity !== 'none'
    ? envCurrentPrecipIntensity.charAt(0).toUpperCase() + envCurrentPrecipIntensity.slice(1)
    : '';
  for (const suffix of ['', '-m']) {
    const w  = document.getElementById(`env-weather-icon${suffix}`);
    const c  = document.getElementById(`env-clock${suffix}`);
    const t  = document.getElementById(`env-time-icon${suffix}`);
    const p  = document.getElementById(`env-temp${suffix}`);
    const bf = document.getElementById(`env-body-feel${suffix}`);
    const pl = document.getElementById(`env-precip-intensity${suffix}`);
    if (w)  w.textContent  = envWeatherIcon;
    if (c)  c.textContent  = timeStr;
    // The date goes with the clock: the corridor has no calendar either, so it
    // comes off outright rather than being scrambled (a garbled date reads as a bug).
    const dt = document.getElementById(`env-date${suffix}`);
    if (dt) dt.textContent = envUnreal ? '' : envDateStr;
    if (t)  t.textContent  = timeIcon;
    if (p)  p.textContent  = tempStr;
    // `bf` is how the AIR feels and stays — it sits at the right edge of the
    // wetness row in the sidebar (the temp row's own right edge is the reading),
    // which is what keeps every value on one column. It is how the AIR feels and stays — that's the world describing itself.
    // Your own core temperature does NOT appear here any more: it is one of the
    // things you are meant to feel through prose (shivering, sweating, the
    // hypothermia lines) rather than read off a gauge to two decimal places.
    // The value is still tracked and still drives everything it drove before.
    if (bf) bf.textContent = feelStr;
    if (pl) pl.textContent = precipLabel;
  }
  // The mobile precip line has a row to itself (the sidebar shares one with the
  // light readout), so an empty label has to take the row with it or it leaves a
  // gap in a column where every pixel is contested.
  const mPrecipRow = document.getElementById('env-precip-intensity-m')?.parentElement;
  if (mPrecipRow && !envUnreal) mPrecipRow.style.display = precipLabel ? '' : 'none';
  renderWetnessRow();
  renderFatigueRow();
}

// Your own soaking, read straight off the live player object — the wetness tick
// already pushes `player_update: { wetness }`, so there is nothing new on the wire.
// Bone dry reads "Dry" rather than vanishing — a row that disappears leaves the
// panel looking incomplete, and "Dry" is an answer. Only the unreal (dream/void)
// case drops it, where there is no body weather to report.
function renderWetnessRow() {
  const label = envUnreal ? '' : wetnessLabel(Math.round(state.player?.wetness ?? 0));
  for (const suffix of ['', '-m']) {
    const row = document.getElementById(`env-wet-row${suffix}`);
    const el  = document.getElementById(`env-wetness${suffix}`);
    if (el) el.textContent = label;
    if (row) row.style.display = label ? '' : 'none';
  }
}

// Mirrors FATIGUE_BANDS in server/engine/condition.js — the same ladder the
// tablet's Health app reads, so the pane and the app never disagree about
// whether you are tired or exhausted.
const FATIGUE_BANDS = [
  [85, 'Wrecked', 'env-wrecked'],
  [65, 'Exhausted', 'env-exhausted'],
  [50, 'Tired', 'env-tired'],
];

function fatigueBand(v) {
  for (const [floor, label, cls] of FATIGUE_BANDS) if (v >= floor) return [label, cls];
  return ['Rested', ''];
}

// Your own clock, off the live player object — the resource tick carries
// `fatigue` on a band change and login seeds it, so there is no polling here.
// The row never hides: "Rested" is an answer, and a rail that only appears once
// you are suffering reads as broken rather than as fine. Only the unreal
// (dream/void) case drops it, same rule as wetness — a body asleep somewhere
// else has no waking hours to report.
function renderFatigueRow() {
  const [label, cls] = fatigueBand(Math.round(state.player?.fatigue ?? 0));
  for (const suffix of ['', '-m']) {
    const row = document.getElementById(`env-fatigue-row${suffix}`);
    const el  = document.getElementById(`env-fatigue${suffix}`);
    const pct = document.getElementById(`env-fatigue-pct${suffix}`);
    if (el) {
      el.textContent = label;
      el.className = `env-fatigue-label ${cls}`.trim();
    }
    if (pct) pct.textContent = envUnreal ? '' : `${Math.round(state.player?.fatigue ?? 0)}%`;
    if (row) row.style.display = envUnreal ? 'none' : '';
  }
}

// Called when the player object changes (resource ticks carry wetness).
export function refreshWetnessHUD() { renderWetnessRow(); renderFatigueRow(); }

let _lastServerTick = 0;

export function updateEnvironmentHUD(env) {
  if (!env) return;
  if (env.weatherType !== undefined || Array.isArray(env.forecast)) {
    if (env.weatherType !== undefined) envWxToday = env.weatherType || null;
    if (Array.isArray(env.forecast)) envWxTomorrow = env.forecast[1]?.weatherType || null;
    if (_setBirdWeather) _setBirdWeather(envWxToday, envWxTomorrow);
  }
  if (env.time) clientMinutes = parseHHMM(env.time);
  if (env.date !== undefined) {
    envDateStr = formatGameDate(env.date, env.dayOfWeek);
    // ⚠ THE RAW DATE USED TO BE THROWN AWAY HERE. It arrived, was formatted into a string for the
    // HUD, and the number nothing else could recover was gone — which is why the client had no
    // calendar at all before this and the birds could not have had a year.
    envDoy = doyOf(env.date);
    // ⚠ THE MOON IS DERIVED HERE AND NEVER READ OFF THE WIRE, THOUGH THE WIRE CARRIES ONE.
    // `moonPhase` is on `getHUDPayload()` and therefore on `environment.sync`, `environment.daily`
    // and the REST route — but NOT on `environment.clockTick`, which is the per-minute broadcast and
    // the one that brings the date. Kept as a wire field, the moon would be whatever the last daily
    // tick said while the date moved on underneath it. The date is the only input the server uses
    // either, so this is the same answer by construction rather than by a field name agreeing.
    envMoon = moonPhaseOf(env.date);
    if (_setBirdSeason) _setBirdSeason(envDoy);
  }
  if (clientMinutes === null) return; // not ready yet
  if (env.weatherIcon !== undefined) { envDayWeatherIcon = env.weatherIcon || '—'; if (!envLocalWx) envWeatherIcon = envDayWeatherIcon; }
  if (env.tempC !== undefined) envTempC = env.tempC;
  if (env.currentWeatherType !== undefined && !envLocalWx) envCurrentWeatherType = env.currentWeatherType;
  if (env.currentIntensity !== undefined && !envLocalWx) envCurrentPrecipIntensity = env.currentIntensity;
  if (env.windKph !== undefined) envWindKph = env.windKph;
  if (env.humidityPct !== undefined) envHumidity = env.humidityPct;
  if (env.feelsLikeC !== undefined) envFeelsLikeC = env.feelsLikeC;
  // Headline weather type (carries fog/haze/ash) + wind feed the FX overlay; the
  // visibility fetch below refines indoor/outdoor and local precip authoritatively.
  if (env.currentWeatherType !== undefined) { fxWeatherType = env.currentWeatherType; refreshWeatherFx(); }
  _lastServerTick = Date.now();
  renderEnvironmentHUD();
  if (env.time) refreshZoneVisibility();
}

export function refreshTempDisplay() {
  const tempStr = envTempC !== null ? formatTemp(envTempC) : null;
  if (tempStr === null) return;
  for (const suffix of ['', '-m']) {
    const p  = document.getElementById(`env-temp${suffix}`);
    if (p) p.textContent = tempStr;
  }
}

export function updateBodyTempHUD(tempC) {
  envBodyTempC = tempC;
  renderEnvironmentHUD();
}

// Called with a zone's current temperature. For indoor zones this carries only
// tempC (overwrites the HUD outdoor temp while inside). For outdoor zones the
// weather field also sends local cloudCover/precipType/precipRate — additive
// keys we use to reflect the player's actual tile (a passing storm cell shows
// local rain even if the global headline is "cloudy"). Old servers omit them.
export function updateZoneTempHUD(tempC, local) {
  if (clientMinutes === null) return;
  envTempC = tempC;
  // Indoor updates carry no weather payload — there's no wind chill indoors, so
  // feels-like tracks the ambient temp (matches the server's apparent temp).
  if (!(local && local.cloudCover !== undefined)) envFeelsLikeC = tempC;
  if (local && local.cloudCover !== undefined) applyLocalWeather(local);
  else if (local) leaveLocalWeather();   // indoors: the city's line, from the next clockTick
  // Weather-FX side-channel. Only touch indoor/precip state when a real zoneTempTick
  // carries `local` — the move handler calls us with tempC only, and the per-room
  // visibility fetch is the authoritative indoor/outdoor source for that path.
  if (local && local.cloudCover !== undefined) {          // outdoor tick
    fxIndoor = false;
    fxPrecipType = (local.precipType && local.precipType !== 'none') ? local.precipType : 'none';
    fxPrecipRate = local.precipRate || 0;
    refreshWeatherFx();
  } else if (local) {                                       // indoor per-minute tick
    fxIndoor = true;
    refreshWeatherFx();
  }
  renderEnvironmentHUD();
}

// The current-weather line for the tile you're on, from a zone tick or the visibility payload.
// The server sends its own words (`current`/`currentIcon`/`currentIntensity`, getZoneWeather) so
// both sources say the same thing; a payload without them derives a line from the numbers.
function applyLocalWeather(local) {
  if (local.current !== undefined) {
    envCurrentWeatherType = local.current;
    envCurrentPrecipIntensity = local.currentIntensity || '';
    if (local.currentIcon) envWeatherIcon = local.currentIcon;
  } else if (local.precipType !== undefined && local.precipType !== 'none') {
    envCurrentWeatherType = local.precipType;
    envCurrentPrecipIntensity = localPrecipLabel(local.precipType, local.precipRate || 0);
  } else {
    envCurrentWeatherType = local.cloudCover >= 0.5 ? 'overcast' : (local.cloudCover >= 0.2 ? 'cloudy' : 'clear');
    envCurrentPrecipIntensity = '';
  }
  envLocalWx = true;
}

// Indoors the line is the city's again. The icon comes back at once, because the clockTick that
// will restore the words never carries an icon.
function leaveLocalWeather() {
  if (envLocalWx) envWeatherIcon = envDayWeatherIcon;
  envLocalWx = false;
}

// Coarse local intensity label from a 0..1 precip rate (the fine server labels
// live server-side; this is just enough for the local HUD line).
function localPrecipLabel(type, rate) {
  const band = rate < 0.25 ? 'light' : rate < 0.5 ? 'moderate' : rate < 0.75 ? 'heavy' : 'severe';
  return `${band} ${type === 'snow' ? 'snow' : 'rain'}`;
}

// The flicker + pop fire only on a real grid power cut, which the server signals with a
// `power-out` zone_event. dispatch.js arms this with the affected zone; the next
// visibility refresh consumes it. Ordinary day/night dimming just fades.
let _powerOutArmedZone = null;
let _visPrevBrightness = '';
let _visFlickering = false;

// Called from the zone_event handler when the server broadcasts a `power-out` for the
// player's current zone. Arms the next refresh to flicker the lights out with a pop.
export function signalPowerOut() {
  _powerOutArmedZone = state.currentZone;
}

// Apply the brightness filter to the light-sensitive panes. `instant` bypasses the
// CSS fade (used for the rapid flicker steps).
// The dim is for text. An app that has claimed the room pane (a cockpit, a boat, a 3-D room)
// draws its own light, so #area-pane stays at full brightness while one holds it.
let _lastBrightness = 'none';
function _applyBrightnessFilter(brightness, instant) {
  _lastBrightness = brightness;
  // Inverse factor for panes that opt out of the dimming (e.g. the Exits line):
  // a child brightness(1/x) cancels the parent's brightness(x) back to normal.
  const m = /brightness\(([\d.]+)\)/.exec(brightness);
  const undim = m ? (1 / parseFloat(m[1])).toFixed(3) : '1';
  const claimed = !!document.documentElement.dataset.paneClaimed;
  for (const id of ['area-pane', 'output']) {
    const el = document.getElementById(id);
    if (!el) continue;
    const lit = id === 'area-pane' && claimed;
    el.style.transition = instant ? 'none' : '';
    el.style.filter = lit ? 'none' : brightness;
    el.style.setProperty('--vis-undim', lit ? '1' : undim);
  }
}
// main.js sets data-pane-claimed in its own listener; wait a tick so it has run whichever loaded first.
for (const ev of ['pane:claimed', 'pane:released']) {
  window.addEventListener(ev, () => setTimeout(() => _applyBrightnessFilter(_lastBrightness, true)));
}

// Power-cut flicker: stutter between the previous (lit) brightness and the new dark
// level a handful of times, then settle dark. Deliberately paced (~90–200 ms/step,
// 4–6 steps → ~5–11 Hz) so it reads as a dying light, not a strobe.
function _flickerLightsOut(litBrightness, darkBrightness) {
  _visFlickering = true;
  const steps = 4 + Math.floor(Math.random() * 3); // 4–6
  let i = 0;
  const step = () => {
    if (i >= steps) {
      _applyBrightnessFilter(darkBrightness, true); // land dark without the slow fade
      for (const id of ['area-pane', 'output']) {   // restore the CSS fade for later changes
        const el = document.getElementById(id);
        if (el) el.style.transition = '';
      }
      _visFlickering = false;
      return;
    }
    _applyBrightnessFilter(i % 2 === 0 ? darkBrightness : litBrightness, true);
    i++;
    setTimeout(step, 90 + Math.random() * 110); // 90–200 ms
  };
  step();
}

// Short electric pop + buzz for a sudden power cut. Two layered one-shots on the SFX
// bus, together well under half a second so they punctuate the flicker without dragging.
function _playPowerOutSfx() {
  const eng = window.AudioEngine;
  if (!eng?.playSfx) return;
  // Buzz — a brief mains-hum crackle that pitches down as the supply dies.
  eng.playSfx({
    id: 'power_out_buzz', category: 'sfx', priority: 4,
    config: {
      waveform: 'sawtooth', freq: 120, duration: 0.22, noiseMix: 0.25, gain: 0.35,
      tremolo: { rate: 60, depth: 0.7 },
      pitchBend: { to: 40, time: 0.15 },
      filter: { type: 'lowpass', freq: 2000, q: 1 },
      adsr: { a: 0.001, d: 0.05, s: 0.4, r: 0.12 },
    },
  });
  // Pop — a sharp broadband transient: the click of the cut.
  eng.playSfx({
    id: 'power_out_pop', category: 'sfx', priority: 4,
    config: {
      waveform: 'noise', noiseMix: 1, duration: 0.05, gain: 0.5,
      filter: { type: 'bandpass', freq: 1800, q: 0.8 },
      adsr: { a: 0.001, d: 0.03, s: 0, r: 0.03 },
    },
  });
}

// `preloaded` is a visibility object the server already sent (the move payload
// carries one — describeZone computes the same value the /environment/visibility
// route would, so re-fetching it is a wasted round trip). Callers without one
// still fetch.
export function refreshZoneVisibility(preloaded) {
  if (!state.currentZone) return;
  const zone = state.currentZone;
  const apply = (v) => {
      const vis = Math.max(0, Math.min(1, v.visibility ?? 1));
      // VISIBILITY_CLEAR on the server is 0.6 — any zone at or above that is
      // considered well-lit, so clear the filter entirely to preserve theme colors.
      // Below 0.6, remap 0→0.6 to t=0→1 and dim the text toward DARK_FLOOR.
      //
      // The floor was 0.2 and a pitch-dark room was a log you squinted at rather
      // than read. This is a READABILITY setting and nothing else: the server's
      // `visibility` still drives to-hit, the stealth notice roll and what `look`
      // shows you, all untouched, so the room is exactly as dangerous as it was.
      //
      // DAYLIGHT LIFT. A dark room with a bright day outside it is a room you can
      // still read in — light gets in around a door, through a gap, off the
      // street. So the floor lifts by up to DAY_LIFT at noon, tapering to nothing
      // at night, and never past 1 (normal text is the ceiling; nothing about
      // being in the dark should make the log brighter than usual).
      //
      // Except underground, where there is no sky to leak in. `buried` is the
      // server's own answer (`skyVantage`), the same predicate that decides
      // whether The Under hears a weather announcement.
      const DARK_FLOOR = 0.35;
      const DAY_LIFT = 0.15;
      const daylight = v.buried ? 0 : Math.max(0, Math.min(1, v.daylight ?? 0));
      // The rain's light is the shared sky's (sky-keys.js), so it dims at the minute the
      // windscreen's does; the server's coarser `daylight` stays for the log's brightness.
      setWeatherFxLight(v.buried ? 0 : clientMinutes == null ? daylight : lightAt(clientMinutes / 60));
      const lift = 1 + DAY_LIFT * daylight;
      const level = Math.min(1, (DARK_FLOOR + (1 - DARK_FLOOR) * (vis / 0.6)) * lift);
      const brightness = vis >= 0.6 ? '' : `brightness(${level.toFixed(3)})`;

      // Flicker + pop only when the server signalled a grid power cut for this zone;
      // everything else (day/night, curtains, moving rooms) just fades.
      const powerCut = _powerOutArmedZone === zone;

      if (!_visFlickering) {
        if (powerCut) { _playPowerOutSfx(); _flickerLightsOut(_visPrevBrightness, brightness); }
        else _applyBrightnessFilter(brightness, false);
      }

      if (powerCut) _powerOutArmedZone = null;
      _visPrevBrightness = brightness;

      const LIGHT_CATS = {
        blazing:    { label: 'Blazing',    color: 'var(--cyan)' },
        bright:     { label: 'Bright',     color: 'var(--green)' },
        clear:      { label: 'Well Lit',   color: 'var(--green)' },
        dim:        { label: 'Dim',        color: 'var(--yellow)' },
        gloomy:     { label: 'Gloomy',     color: 'var(--orange)' },
        dark:       { label: 'Dark',       color: 'var(--red)' },
        murk:       { label: 'Murky',      color: 'var(--purple)' },
        pitch_dark: { label: 'Pitch Dark', color: 'var(--text-dim)' },
      };
      // Authoritative per-room weather for the FX overlay — drives it the instant
      // a room is entered (old servers omit these keys; the periodic ticks still
      // keep it live). `outdoor` present ⇒ new server; treat absent as "no change".
      if (v.outdoor !== undefined) {
        fxIndoor = !v.outdoor;
        fxWeatherType = v.weatherType ?? fxWeatherType;
        fxPrecipType = v.precipType ?? 'none';
        fxPrecipRate = v.precipRate || 0;
        if (v.windKph !== undefined) envWindKph = v.windKph;
        refreshWeatherFx();
        // …and the HUD's current-weather line, which is this tile's outdoors (see envLocalWx).
        if (v.outdoor) applyLocalWeather(v); else leaveLocalWeather();
        renderEnvironmentHUD();
      }

      const lc = LIGHT_CATS[v.category] || LIGHT_CATS.clear;
      for (const suffix of ['', '-m']) {
        const iconEl = document.getElementById(`env-light-icon${suffix}`);
        const labelEl = document.getElementById(`env-light-label${suffix}`);
        if (iconEl) iconEl.style.color = lc.color;
        if (labelEl) { labelEl.textContent = lc.label; labelEl.style.color = lc.color; }
      }
  };

  if (preloaded) { apply(preloaded); return; }

  // Send the player's API token so the server can apply THIS player's perception
  // (a carried lit flashlight lifts the room's visibility for them) — otherwise
  // the brightness filter reflects only ambient zone lighting.
  const token = sessionStorage.getItem('devpanel-token');
  fetch(`/api/environment/visibility/${encodeURIComponent(zone)}`,
    token ? { headers: { Authorization: `Bearer ${token}` } } : undefined)
    .then(r => r.json())
    .then(apply)
    .catch(() => {});
}

export function getEnvSnapshot() {
  if (clientMinutes === null) return null;
  return {
    time: formatHHMM(clientMinutes),
    timeIcon: timeIconForMinutes(clientMinutes),
    weatherIcon: envWeatherIcon,
    tempC: envTempC,
    bodyTempC: envBodyTempC,
    precipIntensity: envCurrentPrecipIntensity,
    weatherType: envCurrentWeatherType,
    windKph: envWindKph,
    humidityPct: envHumidity,
    feelsLikeC: envFeelsLikeC,
    // Comfort reflects the apparent temperature (wind chill / humidity), not the
    // raw thermometer reading — falls back to actual temp before the first sync.
    bodyFeel: bodyFeelLabel(envFeelsLikeC ?? envTempC),
    // ⚠ TWO SEATS HAVE BEEN READING THIS FIELD SINCE THEY SHIPPED AND IT WAS NEVER HERE.
    // helm-view.js and freelook-view.js both build `{ moon: s.moonPhase }` off this snapshot, under
    // a comment in helm-view asserting that "moonPhase rides the same snapshot, so the yacht helm
    // gets the same moon as the cockpit for free". It did not: the field was absent, `v.moon` was
    // undefined, and `paintWindshield` fell back to 0.5 — a permanent half moon on a fixed
    // 18:00-06:00 arc, on the two seats that spend the most time looking at the night sky.
    // The cockpit was never affected; it takes its moon by a different route (`F.sky?.moon`).
    moonPhase: envMoon,
  };
}

// Whether the player is currently indoors, per the authoritative visibility/tick state.
// Consumers that only make sense outdoors (e.g. the on-foot fireworks sky-flash) gate on this.
export function isFxIndoors() {
  return fxIndoor;
}

// Fallback tick — only increments if the server hasn't pushed in over 90 seconds
// (i.e. WS is disconnected). Normal operation is driven entirely by server pushes.
setInterval(() => {
  if (clientMinutes === null) return;
  if (Date.now() - _lastServerTick < 90_000) return;
  clientMinutes = (clientMinutes + 1) % (24 * 60);
  renderEnvironmentHUD();
}, 60_000);


// The gate lock's board in GLASS (lockBoardText in windshield.js). Also left on globalThis, because
// a seat that loads GLASS statically never goes through wireGlass.
function lockBoardFeed() {
  const e = getEnvSnapshot();
  if (!e) return null;
  return { time: e.time, weather: e.weatherType ? String(e.weatherType).replace(/_/g, ' ').toUpperCase() : null,
    temp: e.tempC != null ? formatTemp(e.tempC) : null };
}
globalThis.__lockBoardFeed = lockBoardFeed;
