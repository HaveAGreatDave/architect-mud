// freetime: what somebody does with the hours they aren't working.
//
// plan.js gives everybody a day off its own date and their id: several hours at home, or a trip out
// with a few stops. This answers the engine's HAVE_LIFE hooks from that plan. `npc.homeward` keeps
// them in for a home block, `npc.outing` names the place for a stop (places.js) and `npc.lingering`
// holds them there until it's over. Arriving is announced as `npc.visit`, and plugins/patrons finds
// them a seat and, at a bar, a drink.
//
// At home they use the whole of it. `npc.homeroom` names the room they'd be in now, and a life driver
// walks them there. A plugin that wants somebody in a room of their own home answers the same hook.
//
// All of it is RAM and sync. The plan is never stored; what's kept is where each stop turned out to be.

import { getZone, getZoneFurniture } from '../../server/engine/world.js';
import { gatherHookSync } from '../../server/engine/plugins.js';
import { emit } from '../../server/engine/events.js';
import { getGameClock, getGameDate } from '../../server/engine/environment.js';
import { gameMsToReal } from '../../server/engine/gametime.js';
import { registerLifeDriver, walkNpcToward, isNpcAsleep, isVendorWorkTime } from '../../server/engine/ai-behaviour.js';
import { isNpcScheduledNow } from '../../server/engine/broadcast-bridge.js';
import { isHomeOf, homeRoomsOf } from '../../server/engine/home-rooms.js';
import { getPosture } from '../../server/engine/posture.js';
import { wanderTiles } from '../../server/engine/wander-pool.js';
import { hash } from '../../client/shared/npc-day.js';
import { planAt, dayPlan, routineAt, isOwl, dayNumber } from './plan.js';
import { placesFor, favouritesOf, inReach, openAt, gameOn, weightOf, pickBy, _test as placesTest } from './places.js';

const FANS = 0.35;                 // the share of people who follow the sport
const FAN_GOES = 0.6, OTHERS_GO = 0.12;   // chance a stop is the game, while one's on
const GAME_REACH = 30;             // tiles they'll go for one
const STROLL = 0.35;               // chance a stop is a walk round the block, which is what keeps the streets busy
const STROLL_R = 8;
const FAVOURITE = 0.65;            // chance a stop is one of their favourite spots, if one's open
const TRIES = 2;                   // asked again from the same tile this often: they can't get in, so go elsewhere
const ROOM_MIN = [50, 110];        // how long they stay in one room of their home
const BED_FROM = 23, BED_TO = 7;   // at home between these hours, a room with a bed
const STUCK_MS = 10 * 60_000;      // a room they couldn't reach isn't tried again for this long

const BED = /\b(bed|cot|couch|mattress|futon|bunk|hammock)\b/i;

/** Somebody whose time off this plans: a person with a home. A consort's day is plugins/consort's. */
export const plansFor = (npc) => !!npc && !npc._dead && !!npc.home_zone && npc.npc_type !== 'enemy'
  && !npc.flags?.animal && !npc.flags?.no_outing && !npc.flags?.consort && npc.flags?.personality !== 'robot';

const now = (npc) => { const c = getGameClock(); return { ...planAt(npc, getGameDate(), c.minutes || 0), hour: c.hour || 0 }; };

// ── Out ─────────────────────────────────────────────────────────────────────────
const stops = new Map();   // npcId -> { key, block, zone, kind, n, there, from, asked, shut }

function choose(npc, s, hour, anchorOf) {
  const home = anchorOf(getZone(npc.home_zone)), r = (k) => hash(`${npc.id}|${s.key}|${s.n}|${k}`);
  const all = placesFor(npc, anchorOf).filter((p) => !s.shut.has(p.zone));
  if (r('game') < (hash(`${npc.id}:fan`) < FANS ? FAN_GOES : OTHERS_GO)) {
    const on = all.filter((p) => p.kind === 'game' && inReach(p, home, GAME_REACH) && gameOn(p));
    if (on.length) return on[Math.floor(r('which') * on.length)];
  }
  if (r('stroll') < STROLL) return null;
  const open = all.filter((p) => p.kind !== 'game' && inReach(p, home) && openAt(p, hour));
  if (r('fav') < FAVOURITE) {
    const here = new Set(open.map((p) => p.zone));
    const favs = favouritesOf(npc, home, anchorOf).filter((p) => !s.shut.has(p.zone) && (p.kind === 'haunt' || here.has(p.zone)));
    if (favs.length) return favs[Math.floor(r('which') * favs.length)];
  }
  return pickBy(open, r('place'), (p) => weightOf(p, hour));
}

const settle = (npc, s, hour, anchorOf) => {
  const p = choose(npc, s, hour, anchorOf);
  Object.assign(s, { zone: p?.zone || null, kind: p?.kind || 'stroll', x: p?.x, y: p?.y, there: false, from: null, asked: 0 });
};

function outing({ npc, zoneId, anchorOf }) {
  if (!plansFor(npc)) return null;
  const p = now(npc);
  if (p.what !== 'out') return null;
  let s = stops.get(npc.id);
  if (!s || s.key !== p.key) {
    s = { key: p.key, block: p.block, n: 0, shut: s?.block === p.block ? s.shut : new Set() };
    stops.set(npc.id, s);
    settle(npc, s, p.hour, anchorOf);
  } else if (s.zone) {
    // asked again while the stop's still on: they've been put out, or they can't get in
    s.asked = s.from === zoneId ? s.asked + 1 : 0;
    if (s.there || s.asked >= TRIES) { s.shut.add(s.zone); s.n++; settle(npc, s, p.hour, anchorOf); }
  }
  s.from = zoneId;
  if (s.zone) return { zone: s.zone };
  const tiles = wanderTiles(anchorOf(getZone(zoneId) || getZone(npc.home_zone)), STROLL_R, !!npc.flags?.safe_zones_only);
  return tiles.length ? { zone: tiles[Math.floor(Math.random() * tiles.length)] } : null;
}

function lingering({ npc, zoneId }) {
  const s = npc && stops.get(npc.id);
  if (!s || s.zone !== zoneId || !plansFor(npc)) return null;
  const p = now(npc);
  if (p.what !== 'out' || p.key !== s.key) return null;
  if (s.kind === 'game' && !gameOn(s)) return null;      // the final whistle
  if (!s.there) {
    s.there = true;
    emit('npc.visit', { npc, zone: zoneId, kind: s.kind, until: Date.now() + gameMsToReal(p.left * 60_000) });
  }
  return { why: 'out' };
}

// ── In ──────────────────────────────────────────────────────────────────────────
// Whoever is already being kept somewhere (a patron with a drink in front of them) finishes that first.
function homeward({ npc, zoneId }) {
  if (!plansFor(npc) || now(npc).what !== 'home') return null;
  if (!isHomeOf(npc, zoneId) && gatherHookSync('npc.lingering', { npc, zoneId }).length) return null;
  return { why: 'staying in' };
}

const hasBed = (zoneId) => getZoneFurniture(zoneId).some((f) => BED.test(f.name || ''));

function homeroom({ npc }) {
  if (!plansFor(npc)) return null;
  const rooms = homeRoomsOf(npc);
  if (rooms.length < 2) return null;
  const p = now(npc);
  if (p.what === 'out') return { zone: null };
  if (p.room) return rooms.includes(p.room) ? { zone: p.room } : null;
  const beds = p.hour >= BED_FROM || p.hour < BED_TO ? rooms.filter(hasBed) : [];
  if (beds.length) return { zone: beds[0] };
  const every = ROOM_MIN[0] + Math.floor(hash(`${npc.id}:room`) * (ROOM_MIN[1] - ROOM_MIN[0]));
  const slot = Math.floor((getGameClock().minutes || 0) / every);
  return { zone: rooms[Math.floor(hash(`${npc.id}|${getGameDate()}|room${slot}`) * rooms.length)] };
}

const walking = new Map();   // npcId -> the room they're on their way to
const stuck = new Map();     // `npcId|zone` -> don't try again before

const held = (npc, ai) => npc._combatTargetId || npc._heldBy || isNpcAsleep(npc) || getPosture(npc) !== 'standing'
  || ai.bedtimeAt || (ai.waitUntil && Date.now() < ai.waitUntil);
const onShift = (npc) => isNpcScheduledNow(npc.id) || !!isVendorWorkTime(npc, getGameClock()).working;

export function homeDriver(npc, { broadcast, query, ai, zoneId }) {
  if (!walking.has(npc.id) && !isHomeOf(npc, zoneId)) return false;
  const drop = () => { if (walking.delete(npc.id)) { ai.patrolPath = []; ai.patrolTarget = null; } return false; };
  if (homeRoomsOf(npc).length < 2 || held(npc, ai) || onShift(npc)) return drop();
  const want = gatherHookSync('npc.homeroom', { npc })[0]?.zone;
  if (!want || want === zoneId || (stuck.get(`${npc.id}|${want}`) || 0) > Date.now()) return drop();
  walking.set(npc.id, want);
  const r = walkNpcToward(npc, want, broadcast, query);
  if (r === 'moving') return true;
  if (r === 'stuck') stuck.set(`${npc.id}|${want}`, Date.now() + STUCK_MS);
  drop();
  return r === 'arrived';
}
registerLifeDriver(homeDriver);

export const hooks = { 'npc.homeward': homeward, 'npc.outing': outing, 'npc.lingering': lingering, 'npc.homeroom': homeroom };

export const _test = { stops, walking, stuck, homeward, outing, lingering, homeroom, choose, dayPlan, planAt, routineAt, isOwl, dayNumber, places: placesTest, placesFor, favouritesOf, now };
