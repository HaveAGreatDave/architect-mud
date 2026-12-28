// patrons: NPCs out for the evening at a bar or a lounge.
//
// plugins/freetime decides who goes out, when and where. This plugin tells it what bars and lounges there
// are (the sync `npc.hangouts` hook) and looks after people once they arrive (`npc.visit`): it keeps a RAM
// table of visits, answers the engine's `npc.lingering` from it, and a 30s tick does the sitting, the
// serving, the sipping and the set in the corner. A venue is a room with a `bar_counter`; a lounge is a
// public room with a TV and somewhere to sit. A visit anywhere else is only a seat. Nothing here queries the DB.

import { isHomeOf } from '../../server/engine/home-rooms.js';
import { world, getZoneFurniture, getZonePlayers } from '../../server/engine/world.js';
import { schedule } from '../../server/engine/scheduler.js';
import { setPosture, getPosture } from '../../server/engine/posture.js';
import { sendToZone } from '../../server/engine/messaging.js';
import { getGameHour } from '../../server/engine/environment.js';
import { isNpcAtWork, moveEntity } from '../../server/engine/ai-behaviour.js';
import { getBroadcast } from '../../server/engine/messaging.js';
import { on } from '../../server/engine/events.js';
import { isDwellingZone } from '../../server/engine/zone-tags.js';
import { query } from '../../server/models/db.js';
import { stainZone } from '../../server/engine/bodily.js';
import { setNpcMood } from '../../server/engine/npc-mood.js';
import { DRUNK_TYPES, drunkTypeOf } from '../../client/shared/drunk-type.js';
import { wayOutOf } from '../ambient-life/eviction.js';
import { archetypeOf, formOf } from '../../client/shared/room-layout.js';
import { drinkUp, tipsyOf } from '../ambient-life/tipsy.js';

const STAY_MS = [15 * 60_000, 35 * 60_000];   // a visit nobody gave an end to
const FULL = 6;                       // patrons in one bar before it's not offered to anybody else
const SIP_CHANCE = 0.25, ROUND_MS = 3.5 * 60_000, MAX_ROUNDS = 6;
const VENUE_TTL_MS = 10 * 60_000;
const LOUNGE_NAME = /lounge|bar|pub|tavern|saloon|club|common room|waiting|rec room|break room|den/i;

const DRINKS = {
  night: ['a beer', 'a whisky', 'a vodka tonic', 'a rum and cola', 'a glass of red', 'a pint of the house lager'],
  late: ['a whisky, neat', 'a double vodka', 'a last beer', 'a glass of water, under protest'],
};

export const visits = new Map();   // npcId -> { zone, kind, since, until, arrived, seat, rounds, nextRound }
const tvBy = new Map();            // zoneId -> npcId who put the set on

const rnd = (a, b) => a + Math.random() * (b - a);
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const evening = (h) => h >= 19 || h <= 1;
const say = (zoneId, message) => { if (getZonePlayers(zoneId).length) sendToZone(zoneId, { type: 'zone_event', message }); };

// ── Venues ──────────────────────────────────────────────────────────────────────
const seatKind = (f) => {
  const arche = archetypeOf(f.flags || {}, Number(f.weight) || 0, f.name || '');
  if (!['seat', 'bench', 'sofa'].includes(arche)) return null;
  return { arche, form: formOf(arche, f.flags || {}, Number(f.weight) || 0), room: arche === 'seat' ? 1 : 2 };
};
const isTv = (f) => !!(f.flags?.tv || f.flags?.broadcast_receiver);

let venues = null, venuesAt = 0;
function venueList(anchorOf) {
  if (venues && Date.now() - venuesAt < VENUE_TTL_MS) return venues;
  const out = [];
  for (const [id, z] of world.zones) {
    if (isDwellingZone(z) || z.flags?.private_to || z.flags?.no_patrons) continue;   // a bar in somebody's flat is theirs
    const furn = getZoneFurniture(id);
    if (!furn.length) continue;
    const seats = furn.filter(seatKind);
    if (!seats.length) continue;
    const bar = furn.some((f) => f.flags?.bar_counter);
    const tv = furn.find(isTv);
    const lounge = !bar && tv && LOUNGE_NAME.test(z.name || '');
    if (!bar && !lounge) continue;
    const a = anchorOf ? anchorOf(z) : z;
    out.push({ id, kind: bar ? 'bar' : 'lounge', x: a?.grid_x, y: a?.grid_y });
  }
  venues = out; venuesAt = Date.now();
  return out;
}

const patronsIn = (zoneId) => [...visits.entries()].filter(([, v]) => v.zone === zoneId);

function freeSeat(zoneId, kind) {
  const furn = getZoneFurniture(zoneId);
  const used = new Map();
  const count = (name) => { if (name) used.set(name, (used.get(name) || 0) + 1); };
  for (const n of world.npcs.values()) if (n.zone_id === zoneId) count(n.sittingOn);
  for (const p of getZonePlayers(zoneId)) count(p.sittingOn);
  const free = furn.map((f) => ({ f, k: seatKind(f) })).filter(({ f, k }) => k && (used.get(f.name) || 0) < k.room);
  if (!free.length) return null;
  // at a bar the stools go first; in a lounge the sofas
  const rank = ({ k }) => kind === 'bar' ? (k.form === 'stool' || k.form === 'stools' ? 0 : 1) : (k.arche === 'sofa' ? 0 : 1);
  free.sort((a, b) => rank(a) - rank(b) || Math.random() - 0.5);
  return free[0];
}

// ── Hooks ───────────────────────────────────────────────────────────────────────
// Every bar and lounge there is, or with `npc` the ones that would have them now: not full, and not barred.
// A bartender doesn't spend a night off in a bar.
function hangouts({ npc, anchorOf }) {
  if (npc?.flags?.personality === 'bartender') return null;
  return venueList(anchorOf).filter((v) => !npc || (!isBarred(npc.id, v.id) && patronsIn(v.id).length < FULL))
    .map((v) => ({ zone: v.id, kind: v.kind, x: v.x, y: v.y }));
}

// Somebody's come in. The next tick finds them a seat.
function visit({ npc, zone, kind, until }) {
  if (!npc || npc._dead || !zone) return;
  visits.set(npc.id, { zone, kind, since: Date.now(), until, arrived: false, seat: null, rounds: 0, nextRound: 0 });
}
on('npc.visit', visit);

function lingering({ npc, zoneId }) {
  const v = npc && visits.get(npc.id);
  return v && v.arrived && v.zone === zoneId ? { why: 'patron' } : null;
}

const tvOn = (zoneId) => tvBy.has(zoneId);

// (homeward is a function declaration further down)
export const hooks = { 'npc.hangouts': hangouts, 'npc.lingering': lingering, 'room.tvOn': tvOn, 'npc.homeward': (c) => homeward(c) };

// ── The evening, one tick at a time ───────────────────────────────────────────
function bartenderIn(zoneId) {
  for (const n of world.npcs.values()) {
    if (n.zone_id === zoneId && !n._dead && n.flags?.personality === 'bartender' && isNpcAtWork(n)) return n;
  }
  return null;
}

function leave(npc, v, why) {
  visits.delete(npc.id);
  // (sent home by the weather with the stool still under them, they'd walk there sitting down)
  if (getPosture(npc) !== 'standing' && (npc.zone_id === v.zone || npc.sittingOn === v.seat)) setPosture(npc, 'standing');
  if (why && npc.zone_id === v.zone) say(v.zone, `${npc.name} ${why}`);
  if (tvBy.get(v.zone) === npc.id) {
    const next = patronsIn(v.zone).find(([, o]) => o.arrived);
    if (next) tvBy.set(v.zone, next[0]);
    else { tvBy.delete(v.zone); say(v.zone, `${npc.name} turns the set off on the way out.`); }
  }
}

function arrive(npc, v, now) {
  v.arrived = true;
  v.until ??= now + rnd(...STAY_MS);
  const s = freeSeat(v.zone, v.kind);
  if (s) {
    v.seat = s.f.name;
    setPosture(npc, 'sitting', { sittingOn: s.f.name });
    say(v.zone, `${npc.name} sits down on ${s.f.name}.`);
  }
  v.nextRound = now + rnd(20_000, 70_000);
  // a lounge's set: whoever sits down first puts it on
  if (v.kind === 'lounge' && !tvBy.has(v.zone) && !getZoneFurniture(v.zone).some((f) => f.flags?.tv_public)) {
    const set = getZoneFurniture(v.zone).find(isTv);
    if (set) { tvBy.set(v.zone, npc.id); say(v.zone, `${npc.name} finds the remote and puts ${set.name} on.`); }
  }
}

// ── Drink ───────────────────────────────────────────────────────────────────────
// Heavy drinkers (happy, sloppy, angry) are on doubles from the third round, so they get there.
const HEAVY = new Set(['happy', 'sloppy', 'angry']);
const CUT_OFF = ['"That\'s your lot. Water from here."', '"No. Go home."', '"You\'re done, friend."'];

function serve(npc, v, now) {
  const keep = bartenderIn(v.zone);
  if (!keep) { v.nextRound = Infinity; return; }
  if (tipsyOf(npc, now) >= 3) {
    v.nextRound = Infinity;
    say(v.zone, `${npc.name} waves for another. ${keep.name} shakes their head: ${pick(CUT_OFF)}`);
    return;
  }
  const drink = pick(getGameHour() <= 1 ? DRINKS.late : DRINKS.night);
  say(v.zone, v.rounds
    ? `${npc.name} catches ${keep.name}'s eye for another, and ${keep.name} pours ${drink}.`
    : `${npc.name} orders ${drink}. ${keep.name} pours it and slides it across.`);
  drinkUp(npc, v.rounds >= 2 && HEAVY.has(drunkTypeOf(npc)) ? 2 : 1);
  v.rounds++;
  const most = drunkTypeOf(npc) === 'restrained' ? 3 : MAX_ROUNDS;
  v.nextRound = v.rounds >= most ? Infinity : now + ROUND_MS * rnd(0.7, 1.2);
}

// ── Being drunk ─────────────────────────────────────────────────────────────────
// Somebody else in the room to aim a line at: another patron first, then anyone, then a player.
function otherIn(npc, zoneId) {
  const pats = patronsIn(zoneId).map(([id]) => world.npcs.get(id)).filter((n) => n && n !== npc && n.zone_id === zoneId);
  if (pats.length) return pick(pats);
  const npcs = [...world.npcs.values()].filter((n) => n !== npc && n.zone_id === zoneId && !n._dead && !n.flags?.animal);
  if (npcs.length) return pick(npcs);
  const ps = getZonePlayers(zoneId);
  return ps.length ? { name: pick(ps).handle, player: true } : null;
}

function actDrunk(npc, v, level) {
  const type = DRUNK_TYPES[drunkTypeOf(npc)];
  const stage = level >= 3 ? type.gone : level >= 2 ? type.loose : type.merry;
  const other = otherIn(npc, v.zone);
  const lines = stage.filter((l) => other || !l.includes('{other}'));
  if (!lines.length) return;
  const line = pick(lines).replace(/\{other\}/g, other?.name || '');
  say(v.zone, `${npc.name} ${line}`);
  setNpcMood(npc, level >= 2 ? 'drunk' : (drunkTypeOf(npc) === 'angry' ? 'annoyed' : drunkTypeOf(npc) === 'weepy' ? 'sad' : 'happy'), { secs: 90 });
  if (/throws? up/.test(line)) { stainZone(v.zone, 'vomit'); cleanUp(v.zone); }
  if (/falls? over/.test(line)) { setPosture(npc, 'lying'); v.down = true; }
}

function cleanUp(zoneId) {
  const keep = bartenderIn(zoneId);
  if (keep) setTimeout(() => say(zoneId, `${keep.name} sighs and fetches the mop.`), 6000);
}

// ── Fights ──────────────────────────────────────────────────────────────────────
// An angry drunk at two drinks or more picks on another NPC in the room. It's a scuffle in beats, not combat:
// nobody dies at the bar. Staff on shift (the bartender, a guard) throw the one who started it out and bar
// them for the night; with no staff, the one who started it storms off.
const fights = new Set();            // zoneIds with a fight going
export const barred = new Map();     // npcId -> { zone, until }
const BAR_MS = 3 * 60 * 60_000;
const FIGHT_CHANCE = 0.35;
const STAFF = new Set(['bartender', 'guard', 'police', 'thug']);

function staffIn(zoneId, not) {
  for (const n of world.npcs.values()) {
    if (n === not || n.zone_id !== zoneId || n._dead || !STAFF.has(n.flags?.personality)) continue;
    if (n.flags?.personality === 'bartender' ? isNpcAtWork(n) : n.work_zone_id === zoneId || isNpcAtWork(n)) return n;
  }
  return null;
}

function fightTarget(npc, zoneId) {
  const pool = [...world.npcs.values()].filter((n) => n !== npc && n.zone_id === zoneId && !n._dead
    && !n.flags?.animal && !STAFF.has(n.flags?.personality) && n.npc_type !== 'enemy');
  return pool.length ? pick(pool) : null;
}

export function startFight(a, b, zoneId, wait = (ms) => new Promise((r) => setTimeout(r, ms))) {
  fights.add(zoneId);
  const here = () => a.zone_id === zoneId && !a._dead && !b._dead;
  const step = async () => {
    try {
      if (getPosture(a) !== 'standing') setPosture(a, 'standing');
      say(zoneId, `${a.name} gets up and squares up to ${b.name}.`);
      setNpcMood(a, 'angry', { secs: 120, force: true }); setNpcMood(b, 'surprised', { secs: 30 });
      await wait(3500); if (!here()) return;
      const lands = Math.random() < 0.5;
      say(zoneId, lands ? `${a.name} swings at ${b.name} and catches them on the jaw. ${b.name} reels.`
        : `${a.name} swings at ${b.name}, misses by a mile and stumbles into the bar.`);
      await wait(3500); if (!here()) return;
      const bType = drunkTypeOf(b);
      if (bType === 'angry' || (lands && Math.random() < 0.3)) {
        say(zoneId, `${b.name} punches back, and the two of them go over a stool together.`);
        setNpcMood(b, 'angry', { secs: 120, force: true });
      } else {
        say(zoneId, `${b.name} backs off with both hands up.`);
        setNpcMood(b, lands ? 'afraid' : 'annoyed', { secs: 90, force: true });
      }
      await wait(4000); if (!here()) return;
      const staff = staffIn(zoneId, a);
      if (staff) {
        say(zoneId, `${staff.name} comes round, grabs ${a.name} by the collar and hauls them out the door. "And stay out."`);
        throwOut(a, zoneId);
      } else {
        say(zoneId, `${a.name} shouts something nobody catches and storms out.`);
        const v = visits.get(a.id); if (v) leave(a, v, null);
        stagger(a);
        walkOut(a, zoneId);
      }
    } finally { fights.delete(zoneId); }
  };
  return step();
}

function walkOut(npc, zoneId) {
  const out = wayOutOf(zoneId);
  if (out) moveEntity(npc, out, getBroadcast(), query);
}

function throwOut(npc, zoneId) {
  const v = visits.get(npc.id);
  if (v) leave(npc, v, null);
  if (getPosture(npc) !== 'standing') setPosture(npc, 'standing');
  barred.set(npc.id, { zone: zoneId, until: Date.now() + BAR_MS });
  stagger(npc);
  walkOut(npc, zoneId);
  if (npc._ai) { npc._ai._lifeActivity = 'home'; npc._ai.patrolPath = []; npc._ai.patrolTarget = null; }
}

const isBarred = (npcId, zoneId) => { const b = barred.get(npcId); return !!b && b.zone === zoneId && b.until > Date.now(); };

// ── The walk home ───────────────────────────────────────────────────────────────
// Somebody who leaves two drinks down or more staggers home (the engine's `npc.homeward`), stumbling, now and
// then sitting down in the road or being sick in it.
export const staggering = new Map(); // npcId -> until
const STAGGER_MS = 25 * 60_000;
function stagger(npc) { if (npc?.home_zone) staggering.set(npc.id, Date.now() + STAGGER_MS); }
const STAGGER_LINES = ['staggers along, one hand on the wall.', 'weaves across the street.', 'stumbles, rights themselves, and carries on.', 'sings a bit of something, badly.', 'stops, sways on their feet, and works out which way home is.'];

function homeward({ npc }) {
  const until = npc && staggering.get(npc.id);
  return until && until > Date.now() ? { why: 'drunk' } : null;
}

function staggerTick(now) {
  for (const [id, until] of [...staggering]) {
    const npc = world.npcs.get(id);
    if (!npc || npc._dead || until < now || isHomeOf(npc, npc.zone_id)) {
      staggering.delete(id);
      if (npc && isHomeOf(npc, npc.zone_id) && getZonePlayers(npc.zone_id).length) say(npc.zone_id, `${npc.name} gets the door open at the third go and falls in.`);
      continue;
    }
    if (getPosture(npc) === 'lying') { setPosture(npc, 'standing'); say(npc.zone_id, `${npc.name} gets back up, slowly.`); continue; }
    const r = Math.random();
    if (r < 0.08) {
      say(npc.zone_id, `${npc.name} doubles over and throws up in the gutter.`);
      stainZone(npc.zone_id, 'vomit');
    } else if (r < 0.13) {
      setPosture(npc, 'lying');
      say(npc.zone_id, `${npc.name} falls over and stays down a moment.`);
    } else if (r < 0.35) {
      say(npc.zone_id, `${npc.name} ${pick(STAGGER_LINES)}`);
    }
  }
}

// ── The tick ────────────────────────────────────────────────────────────────────
export function patronTick(now = Date.now()) {
  const shut = !evening(getGameHour());
  for (const [id, b] of barred) if (b.until < now) barred.delete(id);
  for (const [id, v] of [...visits]) {
    const npc = world.npcs.get(id);
    if (!npc || npc._dead) { visits.delete(id); if (tvBy.get(v.zone) === id) tvBy.delete(v.zone); continue; }
    const late = shut && (v.kind === 'bar' || v.kind === 'lounge');
    if (!v.arrived) {
      if (npc.zone_id === v.zone) arrive(npc, v, now); else visits.delete(id);
      continue;
    }
    if (npc.zone_id !== v.zone) { leave(npc, v, null); continue; }
    if (fights.has(v.zone)) continue;
    const level = tipsyOf(npc, now);
    if (isNpcAtWork(npc)) { leave(npc, v, 'checks the time and goes.'); if (level >= 2) stagger(npc); continue; }
    if (now > v.until || late) {
      leave(npc, v, level >= 3 ? 'lurches off the stool and staggers out.' : v.rounds ? 'finishes the drink and heads out.' : v.seat ? 'gets up and heads out.' : 'heads out.');
      if (level >= 2) stagger(npc);
      continue;
    }
    if (v.down) { v.down = false; say(v.zone, `${npc.name} gets up off the floor, with help from the bar.`); }
    if (v.seat && getPosture(npc) !== 'sitting') setPosture(npc, 'sitting', { sittingOn: v.seat });
    if (v.kind === 'bar' && now >= v.nextRound) { serve(npc, v, now); continue; }
    if (level >= 2 && drunkTypeOf(npc) === 'angry' && Math.random() < FIGHT_CHANCE) {
      const b = fightTarget(npc, v.zone);
      if (b) { startFight(npc, b, v.zone).catch((e) => console.error('[patrons] fight:', e.message)); continue; }
    }
    if (level >= 1 && Math.random() < 0.3) { actDrunk(npc, v, level); continue; }
    if (v.rounds && Math.random() < SIP_CHANCE) {
      say(v.zone, `${npc.name} ${pick(['sips the drink.', 'takes a long sip and sets the glass down.', 'nurses the drink.'])}`);
    } else if (v.kind === 'lounge' && Math.random() < 0.1) {
      say(v.zone, `${npc.name} ${pick(['watches the set.', 'flicks through the channels and settles on one.', 'laughs at something on the set.'])}`);
    }
  }
  staggerTick(now);
}

schedule('30s', () => patronTick());

export const _test = { visits, tvBy, barred, staggering, fights, hangouts, visit, lingering, tvOn, homeward, patronTick, staggerTick, actDrunk, startFight, throwOut, isBarred, freeSeat, venueList, seatKind, evening, resetVenues: () => { venues = null; } };
