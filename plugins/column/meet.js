// MEETING IT: what happens between the column and one person on the road.
//
// It sees you, and what you are to the Wildblood decides the rest. A friend is waved through. A sworn
// Long Watch or Ascendant is attacked. Everybody else is asked for a toll, and what they do about it
// is the encounter: pay, refuse, run, or say nothing.
//
//   hail    25 seconds to answer. The column comes right up to you, stops with the Howl alongside, and waits
//   chase   the hunters and the bike ram you, the pole trucks wait for you to stop
//   board   you're out of the seat, there are raiders round you and the load is going over the side
//   over    done with, until the column is next home
//
// ⚠ ONLY ON THE VOID HIGHWAY. On a region's own tiles, the Scarletwastes included, it leaves people
// alone unless they've shot at it.
//
// ⚠ THE DATABASE IS ASKED ONCE A MEETING, on the sighting, for your standing with three orders. Everything after that
// is RAM. The tick runs once a second, idle-gated by the scheduler.
import { sendToPlayer, sendToZone, getBroadcast } from '../../server/engine/messaging.js';
import { getLivePlayer, spawnEnemySync, removeEnemyInstance, world } from '../../server/engine/world.js';
import { getReputation } from '../../server/engine/ideologies.js';
import { adjustCredits } from '../../server/engine/economy.js';
import { isAway } from '../../server/engine/away.js';
import { emit } from '../../server/engine/events.js';
import { query } from '../../server/models/db.js';
import { applyDamage, impactSplit } from '../trucking/damage.js';
import { wearForImpact } from '../trucking/rig.js';
import { closingMph } from '../trucking/collide.js';
import { pushCab, rigOf } from '../trucking/state.js';
import { saveLoad } from '../trucking/trailers.js';
import { dragFromCab } from '../trucking/index.js';
import { parkRacer } from '../podracer/seat.js';
import { rigs as racers } from '../podracer/index.js';
import { C, inLine, chasers, alive, nearest, send, recall, howl } from './convoy.js';
import { whereIs, everybody } from './where.js';
import { mphToTiles } from '../../client/shared/column-route.js';
import { COLUMN_RIGS, RIG_M_PER_TILE } from '../../client/shared/column-rigs.js';
import { strike, shotAtUs } from './hurt.js';
import * as L from './lines.js';

export const SEE_R = 9;             // tiles at which the column notices you
const RUN_R = 10;                   // and at which you've plainly gone
const BESIDE_R = 1.3;               // how near the Howl comes before the line stops for you
const WAIT_S = 15;                  // and how long you always get to answer once it has
export const HAIL_S = 25;
const CHASE_S = 120;                // the longest they'll keep it up
const LOSE_R = 14, LOSE_S = 8;      // this far clear for this long and you've lost them
const STOPPED_MPH = 4, STOPPED_S = 2.5;
export const UNLOAD_S = 25;         // how long the load takes to go over the side
const RAM_R = 0.75;
const HALF = { truck: [0.2, 0.07], racer: [0.12, 0.08] };   // half a player's vehicle, in tiles: along, across
const RAM_CAP = 0.5;                // the most of a truck one chase can take off by ramming
export const TOLL = { share: 0.12, min: 60, max: 900, foot: 40, racer: 60, late: 1.5, load: 0.15, pay: 0.2 };

const met = new Map();              // playerId -> the encounter
export const meetingOf = (playerId) => met.get(playerId) || null;
export const busyWith = (playerId) => { const e = met.get(playerId); return !!e && e.state !== 'over'; };
const say = (id, message) => sendToPlayer(id, { type: 'output', message });
const card = (e, extra = {}) => sendToPlayer(e.id, { type: 'column_alert', state: e.state, why: e.why || null, price: e.price ?? null, load: !!e.load,
  secs: e.until ? Math.max(0, Math.round((e.until - Date.now()) / 1000)) : null, hostile: !!e.hostile, ...extra });
const money = (n) => `${n}₵`;
const fill = (line, vars) => line.replace(/\$(\w+)/g, (m, k) => vars[k] ?? m);

/** The column's home: everybody it met this trip is a stranger again. */
export function forgetMeetings() { for (const [id, e] of met) if (e.state === 'over') met.delete(id); }

// ── Who you are to them ───────────────────────────────────────────────────────
const RIVALS = ['ideology_long_watch', 'ideology_ascendants'];
const SWORN = 10;                   // the rung of an order's ladder where you've taken its oath
export async function standing(player) {
  const arc = (id) => player._ideologyArcs?.[id] || 0;
  if (arc('ideology_wildblood') >= SWORN) return 'friend';
  if (RIVALS.some((id) => arc(id) >= SWORN)) return 'hostile';
  const [ours, ...theirs] = await Promise.all(['ideology_wildblood', ...RIVALS].map((id) => getReputation(player.id, id)));
  if (ours >= 200) return 'friend';
  if (ours < -200 || theirs.some((r) => r >= 500)) return 'hostile';
  return 'stranger';
}

// ── The toll ──────────────────────────────────────────────────────────────────
const worthOf = (cargo) => (!cargo ? 0 : cargo.kind === 'goods' ? (cargo.qty || 0) * (cargo.unitPaid || 0) : cargo.pay || 0);
export function tollFor(kind, cargo) {
  if (kind === 'foot') return TOLL.foot;
  if (kind === 'racer') return TOLL.racer;
  return Math.max(TOLL.min, Math.min(TOLL.max, Math.round(worthOf(cargo) * TOLL.share / 5) * 5));
}
// The load less the column's share: a cut of a contract's pay, or some of the goods themselves.
export function shareOf(cargo) {
  if (cargo.kind !== 'goods') {
    const cut = Math.max(1, Math.round((cargo.pay || 0) * TOLL.pay));
    return { left: { ...cargo, pay: (cargo.pay || 0) - cut }, what: 'some of the load', note: `The load's light now, so it pays ${cut}₵ less.` };
  }
  const took = Math.max(1, Math.ceil(cargo.qty * TOLL.load)), qty = cargo.qty - took;
  return { left: qty > 0 ? { ...cargo, qty, kg: Math.round(cargo.kg * qty / cargo.qty) } : null, what: `${took} of the ${cargo.name}`, note: null };
}

function begin(id, state, w) {
  const e = { id, state, kind: w.kind, at: Date.now(), until: 0, price: 0, load: false, hostile: false, grudge: false,
    clearAt: 0, stillAt: 0, nextBoard: 0, rammed: 0, touched: new Map(), raiders: [], zone: null, haul: null, why: null };
  met.set(id, e);
  return e;
}
/** Look the player over once, and wave, ask or attack. Returns what was decided. */
export async function sight(p, w, nowMs = Date.now()) {
  const e = begin(p.id, 'deciding', w);
  const how = await standing(p).catch(() => 'stranger');
  if (met.get(p.id) !== e || e.state !== 'deciding') return e.state;
  if (how === 'friend') { say(p.id, L.amb(L.pick(L.FRIEND))); finish(e, 'friend', null, true); return 'friend'; }
  if (how === 'hostile') { attack(e, L.pick(L.HOSTILE), nowMs); return 'hostile'; }
  const cargo = w.kind === 'truck' ? w.rig.cargo : null;
  Object.assign(e, { state: 'hail', until: nowMs + HAIL_S * 1000, price: tollFor(w.kind, cargo), load: !!(cargo && w.rig.trailer) });
  say(p.id, L.amber(fill(L.pick(e.load || w.kind !== 'truck' ? L.HAIL[w.kind] : [L.HAIL.foot[1]]), { price: money(e.price) })) + ' ' + L.dim(L.TOLL_HELP(L.act, e.load)));
  card(e);
  return 'hail';
}

export async function cmdToll(args, raw, player) {
  const e = met.get(player.id), want = (args[0] || '').toLowerCase();
  const msg = (message, type = 'output') => ({ type, message });
  if (!e || e.state === 'over' || e.state === 'deciding') return msg(L.NO_TOLL);
  if (e.state === 'board' || (e.state === 'chase' && e.hostile)) return msg(L.TOO_LATE);
  const late = e.state === 'chase', price = Math.round(e.price * (late ? TOLL.late : 1));
  if (!want) return msg(`They want ${money(price)}. ${L.TOLL_HELP(L.act, e.load && !late)}`);
  if (want === 'refuse' || want === 'no') {
    if (late) return msg('They worked that out.');
    attack(e, L.REFUSED);
    return { type: 'noop' };
  }
  if (want === 'cargo' || want === 'load' || want === 'share') {
    const rig = rigOf(player);
    if (late) return msg('They\'re past asking for a share.');
    if (!rig?.cargo || !rig.trailer) return msg('You aren\'t carrying anything they want.');
    const { left, what, note } = shareOf(rig.cargo);
    rig.cargo = left; rig.trailer.cargo = left;
    await saveLoad(rig.trailer.id, left, rig.trailer.stash);
    pushCab(rig, { stopped: false });
    finish(e, 'paid');
    return msg(fill(L.pick(L.PAID_LOAD), { what }) + (note ? ` ${L.dim(note)}` : ''));
  }
  if (want !== 'pay' && want !== 'yes') return msg(`They want ${money(price)}. ${L.TOLL_HELP(L.act, e.load && !late)}`);
  const has = player.credits || 0, give = Math.min(has, price);
  if (late && has < price) return msg(`They want ${money(price)} now, and you've got ${money(has)}.`);
  if (give < 10) { finish(e, 'skint'); return msg(L.pick(L.SKINT)); }
  if (!(await adjustCredits(player, -give, undefined, 'column:toll'))) return msg('You haven\'t got it.');
  sendToPlayer(player.id, { type: 'player_update', credits: player.credits });
  finish(e, 'paid');
  return msg(fill(late ? L.PAID_LATE : give < price ? L.pick(L.POCKETS) : L.pick(L.PAID), { price: money(give) }));
}

// ── The chase ─────────────────────────────────────────────────────────────────
function attack(e, line, nowMs = Date.now(), { hostile = e.hostile, grudge = e.grudge } = {}) {
  const w = whereIs(e.id);
  const out = inLine().filter((v) => v.def.role === 'ram' || v.def.role === 'board');
  if (line) say(e.id, L.red(line));
  if (!w || !out.length) { say(e.id, L.amb(L.NOBODY_LEFT)); finish(e, 'nobody'); return false; }
  Object.assign(e, { state: 'chase', hostile, grudge, until: nowMs + CHASE_S * 1000, clearAt: 0, stillAt: 0, nextBoard: nowMs + 3000 });
  out.forEach((v, i) => send(v, e.id, i, nowMs));
  say(e.id, w.kind === 'foot' ? L.SENT_FOOT : L.pick(L.SENT));
  card(e);
  emit('column.chase', { playerId: e.id });
  return true;
}
/** Somebody's hurt the column. It doesn't matter what they'd paid. */
export function provoke(player, nowMs = Date.now()) {
  if (C.rout) return false;
  const e = met.get(player.id), w = whereIs(player);
  if (!w || (e && e.state !== 'over' && e.state !== 'hail') || nearest(w.x, w.y).d > RUN_R) return false;
  if (e?.state === 'over' && e.grudge && nowMs - e.endedAt < 15_000) return false;
  const f = begin(player.id, 'deciding', w);
  return attack(f, L.GRUDGE, nowMs, { hostile: true, grudge: true });
}

const areaFrom = (w, v) => {
  const off = ((Math.atan2(v.x - w.x, -(v.y - w.y)) * 180 / Math.PI - w.hdg) % 360 + 540) % 360 - 180;
  return Math.abs(off) < 50 ? 'front' : Math.abs(off) > 130 ? 'rear' : off > 0 ? 'right' : 'left';
};
function hurtRig(w, total, area) {
  if (w.kind === 'truck') { applyDamage(w.rig, impactSplit(total, area)); pushCab(w.rig, { collided: true }); }
  else if (w.kind === 'racer') w.rig.hull = Math.max(0.12, (w.rig.hull ?? 1) - total);
}
// A chaser that's gone in and got there.
function ramming(e, w, nowMs) {
  if (w.kind === 'foot') return;
  for (const v of chasers(e.id)) {
    if (v.phase !== 'ram' || nowMs - (v.hitAt || 0) < 3500 || Math.hypot(v.x - w.x, v.y - w.y) > RAM_R) continue;
    v.hitAt = nowMs; v.phase = 'off'; v.phaseAt = nowMs;
    const total = Math.min(RAM_CAP - e.rammed, 0.05 + Math.random() * 0.04 * v.def.mass);
    if (total > 0) { e.rammed += total; hurtRig(w, total, areaFrom(w, v)); }
    say(e.id, L.red(L.pick(L.RAMMED)));
    card(e, { hit: 1 });
  }
}
// Did the two of them touch in the last second, and how hard did the player go in? Their real sizes,
// looked at ten times back along the way they came, since at these speeds a second is a tile and a half.
// ⚠ It's the player's own speed that has to do it: being passed, or standing still, is never a ram.
function touched(v, w) {
  const rig = COLUMN_RIGS[v.def.variant], [hl, hw] = HALF[w.kind];
  const L = rig.len / 2 / RIG_M_PER_TILE + hl, W = rig.wide / 2 / RIG_M_PER_TILE + hw;
  const a = v.hdg * Math.PI / 180, b = w.hdg * Math.PI / 180, vs = mphToTiles(v.mph), ws = mphToTiles(w.mph);
  const ux = Math.sin(a), uy = -Math.cos(a), px = Math.sin(b), py = -Math.cos(b);
  for (let t = 0; t <= 1; t += 0.1) {
    const at = { x: w.x - px * ws * t, y: w.y - py * ws * t, speed: w.mph, heading: w.hdg };
    const it = { x: v.x - ux * vs * t, y: v.y - uy * vs * t, speed: v.mph, heading: v.hdg };
    const dx = at.x - it.x, dy = at.y - it.y;
    if (Math.abs(dx * ux + dy * uy) > L || Math.abs(dx * uy - dy * ux) > W) continue;
    if (closingMph(at, { ...it, speed: 0 }) >= 10) return closingMph(at, it);
  }
  return 0;
}
/** The player's own vehicle against one of theirs: a truck is a weapon, and it costs the truck too. */
export function collide(p, w, nowMs = Date.now()) {
  if (w.kind === 'foot') return null;
  for (const v of C.vehicles.values()) {
    if (!alive(v) || v.phase === 'ram' && v.mode === 'chase') continue;
    if (Math.hypot(v.x - w.x, v.y - w.y) > 3 || nowMs - (v.touch?.get(p.id) || 0) < 2500) continue;
    const closing = touched(v, w);
    if (closing < 10) continue;
    (v.touch ||= new Map()).set(p.id, nowMs);
    const weight = w.kind === 'racer' ? 0.6 : w.rig.cargo ? 1.4 : 1.1;
    const hit = strike(v, (14 + closing) * weight, p, nowMs);
    hurtRig(w, wearForImpact(closing) * 0.6 * Math.min(1.4, 0.6 + v.def.mass * 0.4), areaFrom(w, v));
    if (hit && !hit.wrecked) say(p.id, fill(L.pick(L.YOU_RAM), { who: v.def.name }) + ' ' + L.dim(`${hit.pct}% of it left.`));
    provoke(p, nowMs);
    return hit;
  }
  return null;
}

// ── Coming aboard ─────────────────────────────────────────────────────────────
let templates = null;
async function crew() {
  if (!templates) {
    const { rows } = await query(`SELECT * FROM enemies WHERE id = ANY($1)`, [['enemy_column_raider', 'enemy_column_rider']]);
    templates = rows;
  }
  return templates;
}
export const isCrew = (killer) => !!killer?.flags?.column_crew;
const clearRaiders = (e) => { for (const id of e.raiders) removeEnemyInstance(id); if (e.raiders.length && e.zone) sendToZone(e.zone, { type: 'zone_event', message: '', refresh: true }); e.raiders = []; };
// Set a raider on somebody. Left to itself an enemy takes half a minute to pick a fight.
const setOn = (id, playerId) => { const r = world.enemies.get(id); if (r && !r.targetId) { r.targetId = playerId; r.aggroedAt = Date.now(); } };
const standingRaiders = (e) => e.raiders.filter((id) => (world.enemies.get(id)?.hp ?? 0) > 0);

export async function board(e, p, w, nowMs = Date.now()) {
  e.state = 'board'; e.until = nowMs + UNLOAD_S * 1000;
  e.spot = w.kind === 'foot' ? null : { x: w.x, y: w.y, hdg: w.hdg, mph: 0, kind: 'foot' };
  const kinds = await crew().catch(() => []);
  if (w.kind === 'truck') { say(p.id, L.red(L.BOARD_TRUCK)); e.haul = await dragFromCab(p); }
  else if (w.kind === 'racer') { e.haul = null; await parkRacer(p, getBroadcast(), true, L.red(L.BOARD_RACER)); }
  else { e.haul = null; say(p.id, L.red(L.BOARD_FOOT)); }
  if (e.state !== 'board') return e;
  e.zone = p.current_zone;
  const n = w.kind === 'truck' ? 3 : 2;
  for (let i = 0; i < n && kinds.length; i++) e.raiders.push(spawnEnemySync(kinds[i % kinds.length], e.zone).instanceId);
  sendToZone(e.zone, { type: 'zone_event', message: L.red('Raiders off the column are getting down all round you.'), refresh: true });
  if (e.raiders.length) setOn(e.raiders[0], p.id);     // one keeps you busy while the rest unload
  if (e.haul?.trailerId) say(p.id, e.haul.cargo ? L.UNLOADING : L.EMPTY);
  card(e);
  return e;
}
async function takeLoad(e) {
  const h = e.haul;
  if (!h?.cargo || !h.trailerId) return null;
  e.haul = null;
  await saveLoad(h.trailerId, null, h.stash).catch(() => {});
  return h.cargo.name;
}
async function unload(e, p) {
  const what = await takeLoad(e);
  if (what) { say(e.id, L.red(fill(L.TOOK_LOAD, { what }))); finish(e, 'robbed', null, true); return; }
  const cash = p && p.hp > 0 && p.current_zone === e.zone ? Math.min(p.credits || 0, Math.max(20, Math.round((e.price || TOLL.foot) * TOLL.late))) : 0;
  if (cash > 0 && await adjustCredits(p, -cash, undefined, 'column:robbed')) {
    sendToPlayer(p.id, { type: 'player_update', credits: p.credits });
    say(e.id, L.red(fill(L.TOOK_CASH, { price: money(cash) })));
  } else say(e.id, L.TOOK_NOTHING);
  finish(e, 'robbed', null, true);
}

function finish(e, why, line = null, quiet = false) {
  if (e.state === 'over') return;
  const was = e.state;
  for (const v of chasers(e.id)) recall(v);
  clearRaiders(e);
  Object.assign(e, { state: 'over', why, endedAt: Date.now(), until: 0 });
  if (line) say(e.id, line);
  if (!quiet || was !== 'deciding') card(e);
  emit('column.met', { playerId: e.id, why });
}
/** The crew have got them: called when somebody goes down to a raider (cages.js). */
export async function carryOff(playerId) { const e = met.get(playerId); if (!e || e.state === 'over') return; await takeLoad(e); finish(e, 'taken', null, true); }
/** They died of something else, or they've gone. A load half over the side has gone with it. */
export async function dropMeeting(playerId, { left = false } = {}) {
  const e = met.get(playerId);
  if (!e || e.state === 'over') return;
  if (e.state === 'board' && left) await takeLoad(e);
  const hail = e.state === 'hail' || e.state === 'deciding';
  finish(e, 'gone', null, true);
  if (hail) met.delete(playerId);          // hanging up on a hail doesn't settle it
}

// ── One second of it ──────────────────────────────────────────────────────────
// Is the Howl still on its way up to them? It stops when it's alongside, or when it isn't getting any
// nearer. The cars in front go past and round.
function stillComing(e, w) {
  const h = howl(), d = Math.hypot(h.x - w.x, h.y - w.y), was = e.near ?? Infinity;
  e.near = Math.min(was, d);
  return d >= BESIDE_R && d <= was - 0.02;
}
/** Where somebody was boarded. The crew stay at the vehicle, whatever room the driver is thrown into. */
export const boardedAt = (playerId) => { const e = met.get(playerId); return e?.state === 'board' ? e.spot : null; };

const stepOf = {
  hail(e, p, w, nowMs) {
    if (!w) return finish(e, 'gone');
    const { d } = nearest(w.x, w.y);
    if (d > RUN_R) return attack(e, L.RUNS, nowMs);
    if (!w.open) return finish(e, 'safe');
    if (e.slowed && nowMs > e.until) return attack(e, L.SILENT, nowMs);
    if (!e.slowed) {
      if (stillComing(e, w)) return;
      e.slowed = true;
      e.until = Math.max(e.until, nowMs + WAIT_S * 1000);
      // Near a city it pulls up at its own stop, which can be some way short of them.
      say(e.id, L.amb(w.mph > STOPPED_MPH ? L.SLOWS : e.near > BESIDE_R + 0.7 ? L.STOPS_SHORT : L.STOPS));
      card(e);
    }
    C.hold = Math.max(C.hold, nowMs + 1600);
  },
  chase(e, p, w, nowMs) {
    const after = chasers(e.id);
    if (!after.length) return finish(e, 'beaten', L.green(L.ALL_WRECKED));
    if (!w) { e.goneAt ||= nowMs; if (nowMs - e.goneAt > 4000) finish(e, 'lost', L.pick(L.LOST_THEM)); return; }
    e.goneAt = 0; e.kind = w.kind;
    if (!w.open && !e.grudge) return finish(e, 'safe', L.SAFE_HERE);
    if (nowMs > e.until) return finish(e, 'bored', L.BORED);
    // The bike keeps up with anything, so it doesn't count while there's something heavier after you.
    const heavy = after.filter((v) => v.def.mass > 0.5);
    const d = Math.min(...(heavy.length ? heavy : after).map((v) => Math.hypot(v.x - w.x, v.y - w.y)));
    if (d > LOSE_R) { e.clearAt ||= nowMs; if (nowMs - e.clearAt > LOSE_S * 1000) finish(e, 'lost', L.pick(L.LOST_THEM)); return; }
    e.clearAt = 0;
    ramming(e, w, nowMs);
    if (w.mph > STOPPED_MPH) { e.stillAt = 0; return; }
    if (!e.stillAt) { e.stillAt = nowMs; if (w.kind !== 'foot') say(e.id, L.CLOSE_IN); }
    if (nowMs - e.stillAt < STOPPED_S * 1000 || nowMs < e.nextBoard || d > 1.3) return;
    return board(e, p, w, nowMs).catch((err) => { console.error('[column] boarding:', err.message); finish(e, 'lost'); });
  },
  board(e, p, w, nowMs) {
    if (e.zone == null) return;                // still coming through the door
    if (!(p.hp > 0)) return;                   // down: cages.js has them from here
    if (rigOf(p) || racers.get(p.id)) {        // back in the seat before they'd finished
      say(e.id, L.BACK_IN);
      clearRaiders(e);
      Object.assign(e, { state: 'chase', zone: null, haul: null, until: nowMs + 60_000, nextBoard: nowMs + 9000, stillAt: 0 });
      card(e);
      return;
    }
    if (e.raiders.length && !standingRaiders(e).length) return finish(e, 'beaten', L.green(L.BEAT_THEM + (e.haul?.cargo ? ' ' + L.BEAT_THEM_LOAD : '')));
    // Hit one of them and you've got all of them.
    if (e.raiders.some((id) => { const r = world.enemies.get(id); return !r || r.hp < (r.hp_max ?? r.hpMax ?? r.hp); })) for (const id of standingRaiders(e)) setOn(id, p.id);
    if (nowMs > e.until) return unload(e, p);
  },
};

export async function tickMeet(nowMs = Date.now()) {
  const here = everybody(), at = new Map(here.map((q) => [q.p.id, q]));
  // What the line has to drive round: anybody's rig that's standing there, and the ones they've emptied.
  C.round = here.filter(({ w }) => w.kind !== 'foot' && w.mph < 20).map(({ w }) => w);
  for (const e of met.values()) if (e.spot && !C.round.some((q) => Math.hypot(q.x - e.spot.x, q.y - e.spot.y) < 0.3)) C.round.push(e.spot);
  for (const e of [...met.values()]) {
    if (e.state === 'over' || e.state === 'deciding') continue;
    const p = getLivePlayer(e.id);
    if (!p) { await dropMeeting(e.id, { left: true }); continue; }
    await stepOf[e.state]?.(e, p, at.get(e.id)?.w || null, nowMs);
  }
  for (const { p, w } of here) {
    collide(p, w, nowMs);
    const e = met.get(p.id);
    if (e || !w.open || C.rout || !alive(howl()) || p.sleeping || isAway(p) || !(p.hp > 0)) continue;
    if (nearest(w.x, w.y, (v) => v.mode === 'convoy').d > SEE_R) continue;
    if (shotAtUs(p.id)) provoke(p, nowMs);
    else await sight(p, w, nowMs);
  }
}
export const _meet = { met, attack, finish, begin, ramming, areaFrom, crew, standingRaiders, stepOf };
