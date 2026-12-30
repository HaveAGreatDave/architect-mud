// What an eruption does to the people round it. When a mountain goes off, and how, is client/shared/eruption.js; where its
// ash comes down and its bombs land is client/shared/fallout.js. Both are sums off the clock and the day's wind that the
// page does too, so nothing here is sent to keep a picture in step. This is the server's half:
//
//   the ash    registered with the weather (registerAshSource), which makes 'ash' the weather of the tiles it falls on
//   the bombs  hurt anybody on foot they land beside (an aircraft's own are plugins/flight/volcano.js)
//   the words  for people who can't see it, and what's worth knowing for those who can
//
// RAM only: one tick a second, no query. Any landform with an `eruption` counts; nothing here knows its name but by asking.
import { world, getZone } from '../../server/engine/world.js';
import { registerAshSource, getDayWind, getAshAtGrid, skyVantage, inCabin, pushZoneWeatherNow } from '../../server/engine/environment.js';
import { sendToPlayer } from '../../server/engine/messaging.js';
import { schedule } from '../../server/engine/scheduler.js';
import { isAway } from '../../server/engine/away.js';
import { applyStrikeToPlayer } from '../../server/engine/combat.js';
import { getZoneProtection } from '../../server/engine/protection.js';
import { landforms } from '../../client/shared/wildlands.js';
import { BUILD, eruptionAt, eruptionSlot, quakesIn } from '../../client/shared/eruption.js';
import { ASH_WORD, ASH_CHOKE, BOMB_HIT, ashAt, ashDue, bombsUp } from '../../client/shared/fallout.js';
import { liveAircraft } from '../flight/state.js';
import { wayOf } from '../flight/volcano.js';
import { whereIs } from '../column/where.js';
import * as L from './lines.js';

export const PEAKS = landforms().filter((l) => l.eruption);
const NEAR = 60, MID = 150, FAR = 340;   // tiles: you feel it, you see and hear all of them, you see a blast
const fill = (s, v) => s.replace(/\{(\w+)\}/g, (_, k) => v[k] ?? '');
const cap = (s) => s[0].toUpperCase() + s.slice(1);

// ── The ash ──
// The wind is the day's, so a few seconds old is the same wind.
let wind = null, windAt = -1e9;
function windNow(now) { if (Math.abs(now - windAt) > 5000) { wind = getDayWind(); windAt = now; } return wind; }
registerAshSource((x, y) => {
  const now = Date.now();
  let k = 0;
  for (const l of PEAKS) k = Math.max(k, ashAt(l, x, y, now, windNow(now)));
  return k;
});

/** Where somebody is, in world tiles, and whether they can see out: { x, y, see, foot }, or null. */
export function standing(p) {
  if (!p || p.sleeping || isAway(p)) return null;
  const air = p.aircraftId && liveAircraft.get(p.aircraftId);
  if (air) return Number.isFinite(air.row.grid_x) ? { x: air.fx ?? air.row.grid_x, y: air.fy ?? air.row.grid_y, see: true, foot: false } : null;
  const w = whereIs(p);
  if (w && w.kind !== 'foot') return { x: w.x, y: w.y, see: true, foot: false };
  const z = getZone(p.current_zone), out = z?.map_id === 'map_world' ? z : getZone(z?.flags?.world_exit_zone || z?.parent_zone), at = w || (out?.map_id === 'map_world' && out.grid_x != null ? { x: out.grid_x, y: out.grid_y } : null);
  if (!at) return null;
  const v = skyVantage(p.current_zone);
  return { x: at.x, y: at.y, see: v === 'open' || v === 'window', foot: v === 'open' && !inCabin(p) };
}

const time = (s) => (s < 45 ? 'less than a minute' : s < 90 ? 'about a minute' : `about ${Math.round(s / 60)} minutes`);
const pick = (lines, see) => (typeof lines === 'string' ? (see ? lines : null) : see ? lines.open : lines.in);
/** What somebody `d` tiles off is told as an eruption bursts, or null. */
export function burstLine(kind, d, see) {
  if (d <= NEAR) return pick(L.BURST.near[kind], see);
  if (d <= MID) return pick(L.BURST.mid[kind], see);
  return d <= FAR && see ? L.BURST.far[kind] || null : null;
}

let last = 0;
const inAsh = new Map();   // player id -> 0 none, 1 falling, 2 too thick to breathe
export async function tick(now = Date.now(), send = sendToPlayer) {
  const from = last; last = now;
  if (!PEAKS.length || !(now - from > 0) || now - from > 10_000) return;   // the first tick, or back from an empty server
  const people = [];
  for (const [pid, p] of world.players) { const at = standing(p); if (at) people.push([pid, p, at]); }
  if (!people.length) return;
  const say = (pid, text, more) => text && send(pid, { type: 'output', message: text, ...more });

  for (const l of PEAKS) {
    const spec = l.eruption, s = eruptionSlot(spec, Math.floor(now / 1000 / spec.every)), t0 = (from - s.start) / 1000, t = (now - s.start) / 1000, passed = (at) => t0 < at && t >= at;
    const began = passed(0), burst = passed(BUILD), over = passed(s.last), quakes = quakesIn(spec, from, now);
    const e = eruptionAt(spec, now), dt = (now - from) / 1000, landed = bombsUp(l, e).filter((b) => b.up >= b.T && b.up - dt < b.T);
    if (!began && !burst && !over && !quakes.length && !landed.length) continue;
    for (const [pid, p, at] of people) {
      const d = Math.hypot(at.x - l.x, at.y - l.y), v = { name: l.name, way: wayOf(l.x - at.x, l.y - at.y) };
      if (d > FAR) continue;
      const put = (line) => line && say(pid, cap(fill(line, v)));
      if (began && d <= NEAR) put(pick(L.RUMBLE, at.see));
      if (burst) {
        const line = burstLine(s.kind, d, at.see), due = s.kind === 'blast' && at.see && !inAsh.get(pid) ? ashDue(l, at.x, at.y, now, windNow(now)) : null;
        put(line && (due ? line + L.DUE.replace('{time}', time(due.in)) : line));
      }
      if (over && d <= NEAR) put(pick(L.OVER, at.see));
      for (const q of quakes) if (d <= NEAR + 90 * q.size && !(inCabin(p))) put(pick(q.size > 0.55 ? L.QUAKE.big : L.QUAKE.small, at.see));
      if (at.foot) for (const b of landed) await bombBy(p, pid, at, b, say);
    }
  }

  // Ash starting and stopping where you are.
  let changed = false;
  for (const [pid, p, at] of people) {
    const k = at.foot ? getAshAtGrid(at.x, at.y) : 0, was = inAsh.get(pid) || 0, is = k >= ASH_CHOKE ? 2 : k >= (was ? ASH_WORD * 0.8 : ASH_WORD) ? 1 : 0;
    if (is === was) continue;
    if (is) inAsh.set(pid, is); else inAsh.delete(pid);
    changed = true;
    if (!at.foot) continue;
    const peak = PEAKS.reduce((a, b) => (Math.hypot(b.x - at.x, b.y - at.y) < Math.hypot(a.x - at.x, a.y - at.y) ? b : a));
    if (!was) say(pid, fill(L.ASH.start, { name: peak.name }));
    if (is === 2) say(pid, p.sealed ? L.ASH.masked : L.ASH.thick);
    if (!is) say(pid, L.ASH.over);
  }
  if (changed) pushZoneWeatherNow();
  if (inAsh.size > world.players.size) for (const pid of inAsh.keys()) if (!world.players.has(pid)) inAsh.delete(pid);
}

async function bombBy(p, pid, at, b, say) {
  const d = Math.hypot(at.x - b.x, at.y - b.y);
  if (d > BOMB_HIT) { if (d < 9) say(pid, fill(L.BOMB.near, { way: wayOf(b.x - at.x, b.y - at.y) })); return; }
  if (getZoneProtection(p.current_zone)) return;
  const hit = await applyStrikeToPlayer(p, { min: 18, max: 40, damageType: 'explosive' });
  say(pid, fill(L.BOMB.hit, { part: hit.partLabel, n: hit.damage }), { player_update: { hp: p.hp } });
  if (hit.killed) {
    const { handlePlayerDeath } = await import('../../server/engine/gameLoop.js');
    await handlePlayerDeath(p, null, { type: 'volcano', label: 'Hit by a lava bomb' });
  }
}

/** The line a room gets while a mountain near it is going off. */
export function eruptionLine(zone, now = Date.now()) {
  if (zone?.map_id !== 'map_world' || zone.grid_x == null || (zone.grid_z ?? 0) < 0) return null;
  for (const l of PEAKS) {
    const e = eruptionAt(l.eruption, now), d = Math.hypot(zone.grid_x - l.x, zone.grid_y - l.y);
    if (!e || e.t < BUILD || Math.max(e.power, e.ash, e.steam) < 0.12 || d > (e.kind === 'blast' ? FAR : MID)) continue;
    return cap(fill(L.LOOK[e.kind], { name: l.name, way: wayOf(l.x - zone.grid_x, l.y - zone.grid_y) }));
  }
  return null;
}
export const hooks = { 'zone.describeRoom': (zone) => eruptionLine(zone) };
export const _test = { inAsh, bombBy, reset: () => { last = 0; inAsh.clear(); windAt = -1e9; } };
schedule('1s', () => tick());
