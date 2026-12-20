// Admin plugin: in-game staff controls. The typed verb is `sysop` (the engine
// already owns `admin`, which opens the older command reference panel). The
// Tablet app in tablet-app.js is a skin over these verbs: every button runs a
// sysop subcommand, so everything the app can do can also be typed.
//
// Built: weather, time, the ESP, unrest and the Coliseum roof. Players and the staff channel follow; see
// docs/systems-admin.md.
import {
  WEATHER_TYPES, PRECIP_FORECAST_TYPES, getHUDPayload, getForecast, getWeatherEvent,
  devOverrideWeather, devClearWeatherOverride, devTriggerWeatherEvent, devScheduleForecastDay,
  powerAnchorOf, pushZoneWeatherNow,
} from '../../server/engine/environment.js';
import { getZone } from '../../server/engine/world.js';
import { logActivity } from '../../server/models/db.js';
import { heroEventTypes, bringWetCellOver } from '../weather/index.js';
import { timeView, skipTime, setClock, setFrozen, setSpeed } from './time.js';
import { espView, setEsp } from './esp.js';
import { setFestive, festiveText } from './festive.js';
import { spawnSantaHat } from './santa-hat.js';
import * as unrest from './unrest.js';
import { setVenueRoof, venueRoofView } from '../broadcast/index.js';
import { renameNpc } from './rename.js';
import * as npcLook from './npc-look.js';
import './tablet-app.js';

export const STAFF_ROLES = ['dev', 'admin', 'builder', 'designer'];
export const isStaff = (player) => !!player && STAFF_ROLES.includes(player.role);

const DENIED = { type: 'error', message: 'Unknown command: "sysop". Type HELP for commands.' };

// Everything the Weather tab shows, from engine memory. No query.
export function weatherView() {
  const hud = getHUDPayload() || {};
  const today = getForecast()?.[0] || {};
  const event = getWeatherEvent();
  return {
    weatherType: hud.weatherType,
    icon: hud.currentWeatherIcon || hud.weatherIcon,
    humidityPct: hud.humidityPct,
    current: hud.currentWeatherType,
    intensity: hud.currentIntensity,
    tempC: Math.round(hud.tempC ?? 0),
    feelsLikeC: Math.round(hud.feelsLikeC ?? hud.tempC ?? 0),
    windKph: Math.round(hud.windKph ?? 0),
    precipPct: Math.round((today.precipChance ?? 0) * 100),
    override: !!hud.weatherOverrideActive,
    event,
  };
}

// Change today's weather. Any field left undefined keeps its current value, so
// "set the temperature" doesn't also reset the condition.
export async function setWeather(player, { weatherType, tempC, precipPct, windKph } = {}) {
  const now = weatherView();
  let type = (weatherType || now.weatherType || '').toLowerCase();
  if (!WEATHER_TYPES.includes(type)) return { ok: false, error: `Unknown weather "${weatherType}". Options: ${WEATHER_TYPES.join(', ')}.` };
  // A cell drops snow only at 1 °C or below (precipTypeForFieldTemp), so "set blizzard" on a mild
  // day kept the warm temperature and rained: one snowy push, then every tile sampled rain.
  // Picking a snow type without a temperature brings the cold with it.
  const COLD_FOR = { snow: -3, blizzard: -10, sleet: 0 };
  const keep = tempC === undefined ? now.tempC : Number(tempC);
  const t = tempC === undefined && weatherType && type in COLD_FOR && !(keep <= 1) ? COLD_FOR[type] : keep;
  if (!Number.isFinite(t) || t < -60 || t > 60) return { ok: false, error: 'Temperature must be between -60 and 60 °C.' };
  // Picking a condition without a chance means "make it do that": rain at 100%, clear at 0%.
  // Keeping today's chance (often 5-30%) made "set rain" a coin flip that usually came up dry.
  // Asking for rain alone on a dry day makes it a wet one: a dry day has no cloud to rain from.
  const wetter = !weatherType && Number(precipPct) > 0 && !PRECIP_FORECAST_TYPES.has(type);
  if (wetter) type = t <= 1 ? 'snow' : 'rain';
  const wet = PRECIP_FORECAST_TYPES.has(type);
  const p = precipPct !== undefined ? Number(precipPct) : weatherType ? (wet ? 100 : 0) : now.precipPct;
  if (!Number.isFinite(p) || p < 0 || p > 100) return { ok: false, error: 'Precipitation chance must be 0 to 100.' };
  const k = windKph === undefined ? now.windKph : Number(windKph);
  if (!Number.isFinite(k) || k < 0 || k > 200) return { ok: false, error: 'Wind must be 0 to 200 kph.' };
  await devOverrideWeather({ weatherType: type, tempC: t, precipChance: p / 100, windKph: k });
  // Rain only falls under a cell, and the reseed scatters them across the whole map. Put one over
  // whoever pressed the button, so they see the change they asked for.
  let overhead = false;
  if ((weatherType || wetter) && wet && p > 0) {
    const at = powerAnchorOf(getZone(player.current_zone));
    overhead = !!at && bringWetCellOver(at.x, at.y);
    if (overhead) pushZoneWeatherNow();
  }
  logActivity('admin_cmd', player.handle, null, `weather set ${type} ${t}C ${p}% ${k}kph`);
  return { ok: true, message: `Weather forced: ${type}, ${t}°C, ${p}% precipitation, wind ${k} kph.${overhead ? ' Moved a rain cell over you.' : ''}` };
}

export async function resetWeather(player) {
  if (!weatherView().override) return { ok: true, message: 'The weather is already on its forecast.' };
  await devClearWeatherOverride();
  logActivity('admin_cmd', player.handle, null, 'weather reset to forecast');
  return { ok: true, message: 'Override cleared. The weather is back on its forecast.' };
}

// A gale: several days of high wind the way a deep low brings them. It builds, peaks in
// the middle of the spell and eases off, so the sea gets a blow to build on and a swell
// that outlasts it. Today is forced (the override), the days after are written into the
// forecast so they arrive as they roll over; 'sysop time skip 24' walks through it.
// The peak is the day's figure; each tile still adds the hour (windDiurnal) and the
// storm cells overhead (WIND_STORM_GAIN), so a cell's core can blow well past it.
export async function scheduleGale(player, days = 3, peakKph = 75) {
  const n = Number(days), peak = Number(peakKph);
  if (!Number.isInteger(n) || n < 1 || n > 7) return { ok: false, error: 'A gale lasts 1 to 7 days (the forecast holds seven).' };
  if (!Number.isFinite(peak) || peak < 30 || peak > 150) return { ok: false, error: 'Peak wind must be 30 to 150 kph.' };
  const forecast = getForecast() || [];
  const plan = [];
  for (let i = 0; i < n; i++) {
    // A sine over the spell: one day is all peak, three go strong / peak / strong.
    const shape = n === 1 ? 1 : Math.pow(Math.sin(Math.PI * (i + 0.5) / n), 0.6);
    const kph = Math.round(Math.max(28, peak * shape));
    // Fog and clear skies don't come with a gale; the worst day is a storm.
    const was = forecast[i]?.weatherType || 'overcast';
    const type = kph >= 90 ? 'storm' : ['fog', 'haze', 'clear', 'cloudy'].includes(was) ? 'overcast' : was;
    plan.push({ day: i, kph, type });
  }
  const today = await setWeather(player, { weatherType: plan[0].type, windKph: plan[0].kph });
  if (!today.ok) return today;
  for (const p of plan.slice(1)) {
    await devScheduleForecastDay({ forecastDay: p.day, weatherType: p.type, windKph: p.kph });
  }
  logActivity('admin_cmd', player.handle, null, `weather gale ${n}d peak ${peak}kph`);
  return { ok: true, message: `Gale scheduled: ${plan.map(p => `day ${p.day} ${p.kph} kph ${p.type}`).join(' · ')}. Skip a day with <b>sysop time skip 24</b>; <b>sysop weather reset</b> ends it and regenerates the whole forecast.` };
}

export function fireWeatherEvent(player, type) {
  const t = String(type || '').toLowerCase().replace(/\s+/g, '_');
  const known = heroEventTypes();
  if (!known.some(e => e.type === t)) return { ok: false, error: `Unknown event "${type}". Options: ${known.map(e => e.type).join(', ')}.` };
  const res = devTriggerWeatherEvent(t);
  if (!res?.ok) return { ok: false, error: res?.error || "Couldn't start that event." };
  logActivity('admin_cmd', player.handle, null, `weather event ${t}`);
  return { ok: true, message: `Started ${res.label}. It begins to approach.` };
}

// The Coliseum's roof: open or shut it now, or hand it back to the forecast. A staff call holds
// until the forecast day turns over. The shells take ROOF_MS (five minutes) to travel.
export function roofView() { return venueRoofView(); }
export function setRoof(player, mode) {
  const m = String(mode || '').toLowerCase();
  const want = m === 'close' ? 'shut' : m === 'forecast' ? 'auto' : m;
  if (!['open', 'shut', 'auto'].includes(want)) return { ok: false, error: 'Roof: open, shut or auto.' };
  if (!venueRoofView().venue) return { ok: false, error: 'No venue has a roof to move.' };
  setVenueRoof(want);
  logActivity('admin_cmd', player.handle, null, `roof ${want}`);
  return { ok: true, message: want === 'auto' ? 'The roof is back on the forecast.' : `The roof is ${want === 'shut' ? 'closing' : 'opening'}. It takes about five minutes.` };
}

function roofText() {
  const r = venueRoofView();
  if (!r.venue) return '<b>Roof</b>: no venue';
  const f = r.forecast;
  return `<b>Roof</b> (${r.venue}): ${r.shut ? 'shut' : 'open'} · ${r.manual ? `held ${r.manual} by staff today` : 'on the forecast'}${f ? ` · forecast ${f.weatherType}, ${f.tempC}C, ${f.precipPct}% (says ${f.shut ? 'shut' : 'open'})` : ''}${r.rained ? ' · rained on today' : ''}`;
}

export function weatherEventOptions() { return heroEventTypes(); }

function weatherText() {
  const w = weatherView();
  return [
    `<b>Weather</b>: ${w.weatherType} (now ${w.current}${w.intensity ? `, ${w.intensity}` : ''})`,
    `${w.tempC}°C, feels ${w.feelsLikeC}°C · wind ${w.windKph} kph · ${w.precipPct}% precipitation`,
    `Override: ${w.override ? 'ON' : 'off'} · Event: ${w.event ? `${w.event.type.replace(/_/g, ' ')} (${w.event.phase})` : 'none'}`,
  ].join('<br>');
}

const USAGE = [
  'sysop weather',
  'sysop weather set &lt;type&gt; [tempC] [precip%]',
  'sysop weather temp &lt;C&gt;  |  sysop weather rain &lt;0-100&gt;  |  sysop weather wind &lt;kph&gt;',
  'sysop weather event &lt;type&gt;  |  sysop weather gale [days 1-7] [peak kph]',
  'sysop weather reset',
  'sysop time  |  sysop time skip &lt;4|8|12|24&gt;  |  sysop time set &lt;HH:MM&gt;',
  'sysop time freeze  |  sysop time unfreeze  |  sysop time speed &lt;1|2|3|6&gt;',
  'sysop esp  |  sysop esp on [message]  |  sysop esp off',
  'sysop rename &lt;npc here&gt; to &lt;new name&gt;',
  'sysop look &lt;npc&gt;  |  sysop look &lt;npc&gt; set &lt;key&gt; &lt;value|none|roll&gt;  |  sysop look &lt;npc&gt; clear',
  'sysop roof  |  sysop roof open  |  sysop roof shut  |  sysop roof auto',
  'sysop festive  |  sysop festive on  |  sysop festive off',
  'sysop santahat  (spawn a christmas hat and wear it)',
  'sysop unrest [block|here]  |  sysop unrest tick  |  sysop unrest calm &lt;block|here|all&gt;  |  sysop unrest stir &lt;block|here&gt;',
  'sysop unrest set &lt;block|here&gt; &lt;grip|heat|pressure&gt; &lt;0-100&gt;  |  sysop unrest stage &lt;block|here&gt; &lt;incident&gt;  |  sysop unrest end &lt;block|here&gt;',
].map(l => `<span class="text-dim">${l}</span>`).join('<br>');

function timeText() {
  const t = timeView();
  return `<b>Time</b>: ${t.time}, ${t.dayOfWeek || ''} ${t.date} (${t.phase}) · ${t.frozen ? 'FROZEN' : 'running'} · ${t.scale}x speed`;
}

function espText() {
  return `<b>ESP</b>: ${espView().active ? 'ACTIVE. The city is locked down.' : 'off'}`;
}

async function cmdTime(player, sub, rest) {
  if (!sub) return { type: 'output', message: timeText() };
  if (sub === 'skip' || sub === 'advance') return out(await skipTime(player, String(rest[0] || '').replace(/h$/i, '')));
  if (sub === 'set') return out(await setClock(player, rest[0]));
  if (sub === 'freeze') return out(setFrozen(player, true));
  if (sub === 'unfreeze' || sub === 'resume') return out(setFrozen(player, false));
  if (sub === 'speed' || sub === 'scale') return out(await setSpeed(player, rest[0]));
  return { type: 'error', message: USAGE };
}

// Unrest by block. A block is its key (7,8) or `here`; `sysop unrest` alone lists them all.
async function cmdUnrest(player, sub, rest) {
  if (!sub) return { type: 'output', message: await unrest.unrestText(player) };
  if (sub === 'tick') return out(await unrest.runTick(player));
  const cell = (arg) => unrest.resolveCell(player, arg);
  const noCell = (arg) => ({ type: 'error', message: `No block "${arg ?? ''}". Use a key from <b>sysop unrest</b>, or <b>here</b>.` });
  if (sub === 'calm') {
    if (rest[0] === 'all') return out(await unrest.calm(player, 'all'));
    return cell(rest[0]) ? out(await unrest.calm(player, cell(rest[0]))) : noCell(rest[0]);
  }
  if (sub === 'stir') return cell(rest[0]) ? out(await unrest.stir(player, cell(rest[0]))) : noCell(rest[0]);
  if (sub === 'set') return cell(rest[0]) ? out(await unrest.setScalar(player, cell(rest[0]), rest[1], rest[2])) : noCell(rest[0]);
  if (sub === 'stage') return cell(rest[0]) ? out(await unrest.stageIncident(player, cell(rest[0]), rest[1])) : noCell(rest[0]);
  if (sub === 'end') return out(await unrest.endIncident(player, cell(rest[0]) || rest[0]));
  const key = cell(sub);
  return key ? { type: 'output', message: await unrest.unrestText(player, key) } : noCell(sub);
}

// An NPC's look (npc-look.js). The name can have spaces, so the words are read off `raw` around `set` or `clear`.
async function cmdLook(player, raw) {
  const words = String(raw || '').trim().split(/\s+/).slice(2);
  const at = words.findIndex((w) => /^(set|clear)$/i.test(w));
  const who = (at < 0 ? words : words.slice(0, at)).join(' ');
  if (!who) return { type: 'error', message: 'Usage: <b>sysop look &lt;npc&gt;</b>, then <b>set &lt;key&gt; &lt;value&gt;</b> or <b>clear</b>. Or <b>restyle &lt;npc&gt;</b> for the editor with a picture.' };
  const npc = npcLook.findNpc(player, who);
  if (!npc) return { type: 'error', message: `No NPC called "${who}".` };
  if (at < 0) return { type: 'output', message: npcLook.lookText(npc) };
  if (/^clear$/i.test(words[at])) return out(await npcLook.clearLook(player, npc));
  return out(await npcLook.setLookKey(player, npc, words[at + 1], words.slice(at + 2).join(' ').toLowerCase()));
}

const out = (res) => res.ok
  ? { type: 'output', message: `<span class="msg-system">${res.message}</span>` }
  : { type: 'error', message: res.error };

async function cmdSysop(args, raw, player) {
  if (!isStaff(player)) return DENIED;
  const [area, sub, ...rest] = args || [];
  if (!area) return { type: 'output', message: `${weatherText()}<br>${timeText()}<br>${espText()}<br>${roofText()}<br>${festiveText()}<br><br>${USAGE}` };
  if (area === 'time') return cmdTime(player, sub, rest);
  if (area === 'esp') {
    if (!sub) return { type: 'output', message: espText() };
    if (sub === 'on' || sub === 'start') return out(await setEsp(player, true, rest.join(' ')));
    if (sub === 'off' || sub === 'stop') return out(await setEsp(player, false));
    return { type: 'error', message: USAGE };
  }
  if (area === 'unrest') return cmdUnrest(player, sub, rest);
  if (area === 'rename') return out(await renameNpc(player, [sub, ...rest].filter(Boolean)));
  if (area === 'look') return cmdLook(player, raw);
  if (area === 'festive') {
    if (!sub) return { type: 'output', message: festiveText() };
    if (sub === 'on') return out(await setFestive(player, true));
    if (sub === 'off') return out(await setFestive(player, false));
    return { type: 'error', message: 'Usage: <b>sysop festive on</b> | <b>sysop festive off</b>' };
  }
  if (area === 'santahat') return out(await spawnSantaHat(player));
  if (area === 'roof') return sub ? out(setRoof(player, sub)) : { type: 'output', message: roofText() };
  if (area !== 'weather') return { type: 'error', message: `Unknown sysop area "${area}".<br>${USAGE}` };

  if (!sub) return { type: 'output', message: weatherText() };
  if (sub === 'set') {
    const [type, temp, precip] = rest;
    if (!type) return { type: 'error', message: `Options: ${WEATHER_TYPES.join(', ')}.` };
    return out(await setWeather(player, { weatherType: type, tempC: temp, precipPct: precip }));
  }
  if (sub === 'temp') return out(await setWeather(player, { tempC: rest[0] ?? NaN }));
  if (sub === 'wind') return out(await setWeather(player, { windKph: rest[0] ?? NaN }));
  if (sub === 'rain' || sub === 'precip') return out(await setWeather(player, { precipPct: rest[0] ?? NaN }));
  if (sub === 'event') {
    if (!rest.length) return { type: 'error', message: `Events: ${weatherEventOptions().map(e => e.type).join(', ')}.` };
    return out(fireWeatherEvent(player, rest.join('_')));
  }
  if (sub === 'gale') return out(await scheduleGale(player, rest[0] ?? 3, rest[1] ?? 75));
  if (sub === 'reset' || sub === 'clear') return out(await resetWeather(player));
  return { type: 'error', message: USAGE };
}

// `restyle <npc>`: the tablet opens on that NPC's look, the Admin app's Brand New You screen (npc-look.js).
async function cmdRestyle(args, raw, player) {
  if (!isStaff(player)) return { type: 'error', message: 'Unknown command: "restyle". Type HELP for commands.' };
  const who = String(raw || '').trim().split(/\s+/).slice(1).join(' ');
  if (!who) return { type: 'error', message: 'Usage: <b>restyle &lt;npc name or id&gt;</b>. Somebody in the room is found first.' };
  const npc = npcLook.findNpc(player, who);
  if (!npc) return { type: 'error', message: `No NPC called "${who}".` };
  const { lookScreen } = await import('./tablet-app.js');
  return { type: 'tablet_panel', screen: 'app', appId: 'admin', appName: 'Admin', ...(await lookScreen(player, npc.id)) };
}

export const commands = { sysop: cmdSysop, restyle: cmdRestyle };
