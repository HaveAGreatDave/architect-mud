// plugins/yacht/crew.js: the people who work her.
//
// One of them is an NPC with `flags.ship_crew` (docs/flags-keys.md). Their shift is their `vendor_schedule`, their post their
// `work_zone_id` and their bunk their `home_zone`, as for anybody with a job, so the ordinary graph gets them up, to work
// and to bed. This adds what a shop hasn't got:
//
//   a ROUND   another room for an hour or so of the shift (`rounds: [{ from, to, zone }]`, game hours)
//   a CALL    something that wants them now: the telegraph rings, a line wants handling, there's a visitor in the foyer
//   a SPOT    where in the room they are and what they're at (`spots: { zone: [spot] }`), so the engineer's at his board
//             and the chef's at her range, and moves on to the next one every so often
//
// A spot is `{ sit: <furniture id> }`, `{ at: <furniture id>, side?: 'behind' }` or `{ xy: [u, v], face: [u, v] }`, with a
// `clip` and what they're `doing`, which the room text says. One with `when` is only used while that's so (index.js `is`),
// and then it's the only one used: the captain at the wheel while nobody else has it.
//
// ⚠ THE SPOT IS THE SERVER'S, and everybody in the room is sent the same one. Which spot comes off the clock; when they set
// off for it is kept here, so a change that isn't the clock's (somebody takes the wheel) is walked like any other.
//
// RAM only and sync: it runs per person per tick.
import { getZone, getZoneNpcs, getNpcsByFlag, getZonePlayers } from '../../server/engine/world.js';
import { neighborZoneIds } from '../../server/engine/exits.js';
import { registerLifeDriver, walkNpcToward, isNpcAsleep, wakeNpc, isVendorWorkTime, formatChitchat, pickFresh } from '../../server/engine/ai-behaviour.js';
import { getGameClock } from '../../server/engine/environment.js';
import { getBroadcast, sendToZone } from '../../server/engine/messaging.js';
import { npcSay } from '../../server/engine/npc-speech.js';
import { emit } from '../../server/engine/events.js';
import { query } from '../../server/models/db.js';
import { hourInBlock } from '../../client/shared/work-schedule.js';
import { roomLayout, roomPath, pathLength, pathAt } from '../../client/shared/room-layout.js';
import { placeOf } from './spots.js';
import { hash } from '../../client/shared/npc-day.js';

export const DWELL_MS = 50_000;     // at one spot
const WALK = 1.1;                   // metres a second from one to the next
export const STEP_MS = 1600;        // a room, for somebody who's been called
const HOLD_MS = 60_000;             // and how long they stay once they're there
const CHAT_MS = 75_000;             // between two lines said to the room on a round

const here = (n) => n.zoneId ?? n.zone_id;
let crewIs = [], crewAt = 0;
export function crewOf() { const t = Date.now(); if (t - crewAt > 20_000 || !crewIs.length) { crewIs = getNpcsByFlag('ship_crew'); crewAt = t; } return crewIs; }
const job = (n) => n?.flags?.ship_crew || null;
const about = (n) => !!n && !n._dead && !n._combatTargetId && !n._heldBy && !n._ai?.dosedOut;
export const isUp = (n) => about(n) && !isNpcAsleep(n);
export const onShift = (n) => !!isVendorWorkTime(n, getGameClock()).working;
export const roundOf = (n, hour = getGameClock().hour ?? 0) => (job(n)?.rounds || []).find((r) => hourInBlock(r, hour)) || null;

// How many rooms it is from one to another, by her own doors
export function roomsBetween(from, to) {
  if (from === to) return 0;
  const seen = new Set([from]); let edge = [from];
  for (let d = 1; edge.length && d < 20; d++) {
    const next = [];
    for (const id of edge) {
      const z = getZone(id);
      for (const t of neighborZoneIds(z)) {
        if (t === to) return d;
        if (!seen.has(t) && getZone(t)?.flags?.yacht) { seen.add(t); next.push(t); }
      }
    }
    edge = next;
  }
  return Infinity;
}

// `is` is what's so just now, by name, for a spot's `when`: { conn: () => … }
export function createCrew({ is = {}, now = () => Date.now() } = {}) {
  const calls = new Map();      // npcId -> { zone, until, onArrive, timer }
  const stood = new Map();      // npcId -> { zone, spot, was, at, seen }: where they've been put, and where they came from
  const said = new Map();       // npcId -> when they last said something on a round
  const shown = new Map();      // zone -> what its people were at when it was last sent
  const arrive = new Map();     // npcId -> when the walk they were last sent on ends

  // ── where they go ──
  function drive(n, { broadcast, query: q, zoneId, ai }) {
    if (!job(n)) return false;
    const c = calls.get(n.id);
    if (c && (!about(n) || (c.until && now() > c.until))) { release(n.id); ai.patrolPath = []; ai.patrolTarget = null; }
    if (!isUp(n)) return false;
    if (calls.has(n.id)) return true;       // their own steps (below) are walking them, or they're there
    const r = onShift(n) && roundOf(n);
    if (!r || !getZone(r.zone) || (r.unless && is[r.unless]?.())) return false;
    if (zoneId !== r.zone) return walkNpcToward(n, r.zone, broadcast, q) !== 'stuck';
    if (now() - (said.get(n.id) || 0) > CHAT_MS && Math.random() < 0.25) {
      said.set(n.id, now());
      const line = Array.isArray(n.chitchat) && n.chitchat.length ? pickFresh(n, n.chitchat, 'work') : null;
      if (line && getZonePlayers(zoneId).length) broadcast(zoneId, formatChitchat(n.name, line));
    }
    return true;
  }
  registerLifeDriver(drive);
  function release(id) { const c = calls.get(id); if (c?.timer) clearTimeout(c.timer); calls.delete(id); }

  // Whoever does this and is up; the ones on shift first, and nobody else with `duty`. `wake` turns somebody out of their
  // bunk if nobody's up.
  function who(does, { wake = false, duty = false } = {}) {
    const all = [].concat(does).flatMap((d) => crewOf().filter((n) => job(n).does === d && about(n)));
    return all.find((n) => isUp(n) && onShift(n)) || (duty ? null : all.find((n) => isUp(n)) || (wake ? all[0] : null)) || null;
  }
  // How long before somebody who does this could be in `zone`, or null if there's nobody to come
  function eta(does, zone, o) {
    const n = who(does, o), d = n ? roomsBetween(here(n), zone) : Infinity;
    return Number.isFinite(d) ? d * STEP_MS : null;
  }
  // Send for them. They come a room every STEP_MS, stay `hold`, and go back to what they were at.
  function call(does, zone, { wake = false, duty = false, hold = HOLD_MS, onArrive = null } = {}) {
    const n = who(does, { wake, duty });
    if (!n || !n._ai || !Number.isFinite(roomsBetween(here(n), zone))) return null;
    if (isNpcAsleep(n)) wakeNpc(n, { mood: 'confused' });
    release(n.id);
    const c = { zone, until: 0, timer: null };
    calls.set(n.id, c);
    const step = () => {
      c.timer = null;
      if (calls.get(n.id) !== c) return;
      const r = about(n) ? walkNpcToward(n, zone, getBroadcast() || (() => {}), query, 1) : 'stuck';
      if (r === 'stuck') { release(n.id); return; }
      if (r === 'moving') { c.timer = setTimeout(step, STEP_MS); c.timer.unref?.(); return; }
      c.until = now() + hold;
      emit('room.peopleChanged', { zoneId: zone });
      onArrive?.(n);
    };
    if (here(n) === zone) step(); else { c.timer = setTimeout(step, STEP_MS); c.timer.unref?.(); }
    return n;
  }

  // ── where they are in the room ──
  const working = (n) => calls.has(n.id) || onShift(n);
  function spotsOf(n, zoneId) {
    const all = job(n)?.spots?.[zoneId] || [], now_ = all.filter((s) => s.when && is[s.when]?.());
    return now_.length ? now_ : all.filter((s) => !s.when);
  }
  // Which spot they're on, the one they came from and how long ago they set off: { spot, was, into }, or null with none.
  // A room nobody's looked at for a while has them there already.
  function spotNow(n, zoneId, t = now()) {
    const list = spotsOf(n, zoneId);
    if (!list.length) { stood.delete(n.id); return null; }
    const spot = list[Math.floor((t + hash(n.id + ':spot') * DWELL_MS) / DWELL_MS) % list.length];
    let h = stood.get(n.id);
    const fresh = !h || h.zone !== zoneId || t - h.seen > 8000;
    if (fresh || h.spot !== spot) stood.set(n.id, h = { zone: zoneId, spot, was: fresh ? null : h.spot, at: t, seen: t });
    h.seen = t;
    return { spot, was: h.was, into: t - h.at };
  }
  const layouts = new WeakMap();   // the room's pieces -> its layout
  const layOut = (spec, pieces) => { let L = layouts.get(pieces); if (!L) layouts.set(pieces, L = roomLayout(spec, pieces)); return L; };
  // `room.npcStage` (docs/server.md, sync)
  function stage(n, zoneId, pieces, spec, t = now()) {
    const j = job(n); if (!j) return undefined;
    if (isNpcAsleep(n)) {
      const own = n.flags.bunk; if (!own || zoneId !== n.home_zone || !spec) return undefined;
      const L = layOut(spec, pieces), beds = L.seats.map((q, i) => ({ q, i })).filter(({ q }) => q.piece === own && q.lie), b = beds[j.top ? 1 : 0] || beds[0];
      return b ? { posture: 'lying', on: own, seat: b.i } : undefined;
    }
    if (!about(n) || !spec || !working(n)) return undefined;
    const q = spotNow(n, zoneId, t); if (!q) return undefined;
    const L = layOut(spec, pieces), to = placeOf(q.spot, L); if (!to) return undefined;
    const from = q.was && placeOf(q.was, L), path = from && roomPath(L, from.at, to.at), len = path ? pathLength(path) : 0, ms = len / WALK * 1000;
    arrive.set(n.id, path && len > 0.4 && q.into < ms ? t + ms - q.into : 0);
    if (arrive.get(n.id)) {
      const p = pathAt(path, q.into / ms * len);
      return { posture: 'standing', on: null, at: p.at.map((x) => +x.toFixed(2)), ...(to.face ? { face: to.face } : {}), route: { path: [p.at, ...path.slice(p.leg)], ms: Math.round(ms - q.into) } };
    }
    return to.on ? { posture: 'sitting', on: to.on, seat: to.seat, ...(q.spot.clip ? { clip: q.spot.clip } : {}) }
      : { posture: 'standing', on: null, at: to.at, face: to.face, ...(q.spot.clip ? { clip: q.spot.clip } : {}) };
  }
  // …and the same thing in words, a sentence for each of them who's at something
  function describe(zone, t = now()) {
    const out = [];
    for (const n of getZoneNpcs(zone.id)) {
      if (!job(n) || !isUp(n) || !working(n)) continue;
      const doing = spotNow(n, zone.id, t)?.spot.doing;
      if (doing) out.push(`${n.name} is ${doing}.`);
    }
    return out.join(' ') || undefined;
  }
  // A room somebody's watching is sent again when anybody in it moves on: once as they set off, once when they get there
  function tick(t = now()) {
    for (const z of new Set(crewOf().map(here))) {
      if (!z || !getZonePlayers(z).length) { shown.delete(z); continue; }
      const sig = getZoneNpcs(z).filter((n) => job(n)).map((n) => { const q = isUp(n) && working(n) ? spotNow(n, z, t) : null; return `${n.id}:${q ? `${stood.get(n.id).at}${t < (arrive.get(n.id) || 0) ? 'w' : ''}` : isNpcAsleep(n) ? 'z' : ''}`; }).join('|');
      if (shown.has(z) && shown.get(z) !== sig) emit('room.peopleChanged', { zoneId: z });
      shown.set(z, sig);
    }
  }
  const say = (n, line, zoneId = here(n)) => sendToZone(zoneId, npcSay(n, `"${line}"`));
  // One of them who does this and is standing in one of these rooms, up and working
  const at = (does, zones) => crewOf().find((n) => [].concat(does).includes(job(n).does) && zones.includes(here(n)) && isUp(n) && working(n)) || null;

  return { drive, call, release, who, eta, at, say, stage, describe, tick, spotNow, called: (id) => calls.has(id), calls };
}
