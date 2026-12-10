// STREETFOES: placed enemies stand in the street on foot, notice you when you walk close, come at you, and give up if
// you get away quickly (the Yakuza street encounter). Once one reaches you the fight is the ordinary tick
// (server/engine/gameLoop.js); this only decides WHEN it starts for someone walking in GLASS, and tells their view where
// each enemy stands and what it is doing.
//
// Everything is RAM. An enemy's street state is `enemy._street`; a walker's position is `_footPos` (plugins/aerialmap,
// from freelook-view.js footPos) and whether they're on foot is `_onFoot` (plugins/freelook).
//
// ⚠ SOMEBODY ON FOOT IS NEVER AGGROED BY THE ZONE ROLL. The threat roll and a graph's ACQUIRE_TARGET pick anybody in the
// zone; the gate below takes walkers out of that pool, so the only way into a fight on foot is an enemy that walked up to
// you here, or you swinging first. A walker an enemy has engaged stays in its pool, so its graph keeps them.
import { world, getLivePlayer, getZone, zoneAtTile, isStreetLanding, fallenEnemies, moveEnemyToZone, onFoeBeat } from '../../server/engine/world.js';
import { registerAggroGate, registerSwingContributor, formatBattleCry } from '../../server/engine/combat.js';
import { ensureTunables, getTunable } from '../../server/engine/tunables.js';
import { ENEMY_BEAT_MS } from '../../server/engine/stance.js';
import { moveEntity } from '../../server/engine/ai-behaviour.js';
import { neighborZoneIds } from '../../server/engine/exits.js';
import { query } from '../../server/models/db.js';
import { emit } from '../../server/engine/events.js';
import { sendToPlayer, getBroadcast } from '../../server/engine/messaging.js';
import { schedule } from '../../server/engine/scheduler.js';
import { on } from '../../server/engine/events.js';
import { hasActivePlayers } from '../../server/engine/world.js';
import { TILE_M } from '../../client/shared/world-scale.js';
import { foeSpot, foeToken } from '../../client/shared/foe-spot.js';
import { token } from '../../server/engine/street-actors.js';
import { mobility, LOSABLE, supportOf } from '../../client/shared/foe-support.js';
import { weaponGuard } from '../../client/shared/paper-doll.js';
import { reachOf } from '../../client/shared/weapon-reach.js';

// Every number in one place, close for now so it can be balanced (metres, seconds).
export const STREETFOE_TUNE = {
  NOTICE_M: 8,        // walk inside this and it sees you
  LOSE_M: 14,         // get this far away inside GRACE_MS and it gives up
  ENGAGE_M: 2.5,      // this close and it's a fight
  GRACE_MS: 3000,     // how long you have to get away once it's seen you
  SPEED_MS: 1.7,      // its walk at you, metres a second
  HOME_SPEED_MS: 1.1, // its walk home
  LEASH_TILES: 1,     // how far from its own tile it will follow
  VIEW_TILES: 6,      // how far a walker's view gets enemies
  REACH_M: 3.2,       // a fist, a blade or a claw lands within this; step out of it and the swing finds air
  SHOT_M: 30,         // a gun or a thrown thing reaches this far
  BACK_DEG: 120,      // turned further than this from an enemy, it has your back
  BACK_HIT: 2,        // what having your back is worth to its swing
  BLIND_HIT: -3,      // swinging at something you've turned from
  STARE_M: 12,        // look straight at it from inside this, past where it would notice you walking,
  STARE_DEG: 12,      // within this of dead on,
  STARE_MS: 2500,     // for this long, and it takes it personally
};
const T = STREETFOE_TUNE;
const STEP_S = 1;     // the tick ('1s')

const canNotice = (e) => e.behavior === 'aggressive' || e.behavior === 'territorial' || !!e.behaviour_graph?._start;
const surface = (z) => z && z.map_id === 'map_world' && (z.grid_z ?? 0) === 0 && z.grid_x != null && z.grid_y != null;
const walkable = (gx, gy) => { const z = zoneAtTile('map_world', gx, gy, 0); return !!z && isStreetLanding(z.id) && !z.flags?.is_building && !z.flags?.building_type; };

// Where a walker is, in absolute tiles: their last foot report, or their tile's middle.
function walkerAt(p) {
  const z = getZone(p.current_zone);
  if (!surface(z)) return null;
  const f = p._footPos;
  if (f && Math.abs(f.x - z.grid_x) < 4 && Math.abs(f.y - z.grid_y) < 4) return { x: f.x, y: f.y };
  return { x: z.grid_x, y: z.grid_y };
}

// An enemy's street state, made on first sight at its own spot.
function streetOf(e) {
  if (e._street) return e._street;
  const z = getZone(e.zoneId);
  if (!surface(z)) return null;
  const lurk = lurkFor(e, z), s = lurk ? null : foeSpot(e.instanceId);
  const home = lurk ? { x: lurk.x, y: lurk.y, gx: z.grid_x, gy: z.grid_y } : { x: z.grid_x + s.ox, y: z.grid_y + s.oy, gx: z.grid_x, gy: z.grid_y };
  e._street = { x: home.x, y: home.y, home, state: 'idle', since: Date.now(), who: null, ...(lurk ? { lurk } : {}) };
  return e._street;
}

// LURKING: a zone's `flags.foe_lurk` puts its enemies of one kind at authored spots instead of the hashed one:
// `{ <enemy id>: { notice_m, spots: [{ x, y, face }] } }`, x and y in absolute tiles, face in degrees (0 east, 90
// south). Each stands at a free spot leaning on the wall behind it, facing `face`, and only notices a walker inside
// its own `notice_m`. A spot may be off the street (the alley between two buildings): it walks the tiles its kind's
// spots are on, and stays in its own zone while it's there.
function lurkFor(e, z) {
  const L = z.flags?.foe_lurk?.[e.templateId];
  if (!Array.isArray(L?.spots) || !L.spots.length) return null;
  const taken = new Set();
  for (const o of world.enemies.values()) if (o !== e && !o._dead && o._street?.lurk?.zone === z.id) taken.add(o._street.lurk.i);
  const i = L.spots.findIndex((_, k) => !taken.has(k));
  const sp = L.spots[i];
  if (!sp || !Number.isFinite(+sp.x) || !Number.isFinite(+sp.y)) return null;
  return { i, zone: z.id, x: +sp.x, y: +sp.y, face: (+sp.face || 0) * Math.PI / 180,
    notice: +L.notice_m > 0 ? +L.notice_m : null, tiles: L.spots.map((q) => Math.round(+q.x) + ',' + Math.round(+q.y)) };
}
const noticeOf = (s) => s.lurk?.notice || T.NOTICE_M;

// STARING: a walker who stands looking straight at it (their eye's heading, `_footPos.hdg`, within STARE_DEG of it)
// from inside STARE_M for STARE_MS has been seen looking, and it comes over, whatever its own notice range. The stare
// is kept on the street state as { who, since } and lapses the tick they look away or step out. Returns the walker.
function stareOf(e, s, near, now) {
  const w = near.find((n) => mOf(n.at, s) < T.STARE_M && Number.isFinite(n.p._footPos?.hdg) && facingOff(n.p, s) < T.STARE_DEG);
  if (!w) { s.stare = null; return null; }
  if (!s.stare || s.stare.who !== w.p.id) { s.stare = { who: w.p.id, since: now }; return null; }
  if (now - s.stare.since < T.STARE_MS) return null;
  s.stare = null;
  sendToPlayer(w.p.id, { type: 'zone_event', message: `${e.name} catches you staring.` });
  return w;
}

registerAggroGate((e, p) => {
  if (!p?._onFoot) return true;
  const s = e._street;
  return !!s && s.state === 'engaged' && s.who === p.id;
});

const say = (e, msg) => getBroadcast()?.(e.zoneId, { type: 'zone_event', message: msg });

function setState(e, s, state, who = s.who) {
  s.state = state; s.since = Date.now(); s.who = who;
}

// One step toward (tx, ty) at `speed` m/s, held on walkable tiles and inside the leash; it changes zone as it crosses.
function stepToward(e, s, tx, ty, speed) {
  const dx = tx - s.x, dy = ty - s.y, d = Math.hypot(dx, dy);
  if (d < 1e-6) return 0;
  // what it has left to stand on (client/shared/foe-support.js): a leg off and it hops, both off and it drags itself
  const step = Math.min(d, speed * mobilityOf(e).speed * STEP_S / TILE_M);
  let nx = s.x + dx / d * step, ny = s.y + dy / d * step;
  const gx = Math.round(nx), gy = Math.round(ny);
  const street = walkable(gx, gy);
  if (Math.abs(gx - s.home.gx) > T.LEASH_TILES || Math.abs(gy - s.home.gy) > T.LEASH_TILES || (!street && !s.lurk?.tiles.includes(gx + ',' + gy))) return 0;
  s.x = nx; s.y = ny;
  const z = getZone(e.zoneId);
  if (z && street && (z.grid_x !== gx || z.grid_y !== gy)) {
    const to = zoneAtTile('map_world', gx, gy, 0);
    if (to) moveEnemyToZone(e.instanceId, to.id);
  }
  return step;
}

const mOf = (a, b) => Math.hypot(a.x - b.x, a.y - b.y) * TILE_M;

// LINE OF SIGHT: it can only notice a walker it can see. The line between them, walked every quarter metre, mustn't
// cross the body of a building tile (the middle 0.8 of the tile, where the model stands). Their own tiles don't count,
// so an enemy in an alley mouth or a walker in a doorway is still seen. Tiles only: the server has no model geometry.
const SIGHT_STEP_M = 0.25, SIGHT_CORE = 0.4;
const isBuildingTile = (gx, gy) => { const z = zoneAtTile('map_world', gx, gy, 0); return !!z && !!(z.flags?.is_building || z.flags?.building_type); };
function canSee(a, b) {
  const dx = b.x - a.x, dy = b.y - a.y, n = Math.floor(Math.hypot(dx, dy) * TILE_M / SIGHT_STEP_M);
  const ends = new Set([Math.round(a.x) + ',' + Math.round(a.y), Math.round(b.x) + ',' + Math.round(b.y)]);
  const memo = new Map();
  for (let i = 1; i < n; i++) {
    const px = a.x + dx * i / n, py = a.y + dy * i / n, gx = Math.round(px), gy = Math.round(py), k = gx + ',' + gy;
    if (ends.has(k) || Math.abs(px - gx) > SIGHT_CORE || Math.abs(py - gy) > SIGHT_CORE) continue;
    if (!memo.has(k)) memo.set(k, isBuildingTile(gx, gy));
    if (memo.get(k)) return false;
  }
  return true;
}

// The walkers near an enemy's tile.
function walkersNear(s) {
  const out = [];
  for (const p of world.players.values()) {
    if (!p?._onFoot) continue;
    const at = walkerAt(p);
    if (at && Math.abs(at.x - s.x) < T.VIEW_TILES && Math.abs(at.y - s.y) < T.VIEW_TILES) out.push({ p, at });
  }
  return out;
}

function spot(e, s, p, now, quiet = false) {
  setState(e, s, 'spotted', p.id);
  s.beat = { c: 'spot', at: now };
  if (quiet) return;
  const cries = e.flags?.battle_cries;
  const cry = Array.isArray(cries) && cries.length ? cries[Math.floor(Math.random() * cries.length)] : null;
  // what it shouts, for the speech balloon over its head (street-tags.js): the line as said, with no markup
  if (cry) s.cry = { text: cry.replace(/\$enemy/g, e.name).replace(/\$player/g, p.handle || 'you').replace(/<[^>]*>/g, ''), at: now };
  say(e, cry ? formatBattleCry(e.name, cry.replace(/\$enemy/g, e.name).replace(/\$player/g, p.handle || 'you')) : `${e.name} has seen ${p.handle || 'you'} and is coming over.`);
}

// ── THE FIGHT'S OPENING SHOT ────────────────────────────────────────────────────────────────────────────────────────
// The moment a fight starts on foot, the walker's view takes the camera off them for a few seconds (freelook-view.js
// with fight-intro.js): out from behind them, round to the side to show who they're fighting, in on one of the enemies
// as it says its line, and back to their eyes. This picks who's in the shot and the line, and sends `street_engage`.
// The gang squares up while it plays: their first swing is put back to INTRO.holdMs (through `lastAttack`, which the
// tick's own interval reads), so nobody's hit while the camera's away. The view winds the swing up as it comes home.
// One per fight: not when another enemy is already on them, and not again inside INTRO.gapMs.
// The line, best first: the speaker's `flags.engage_lines`, a quoted (spoken) line from its `battle_cries`, the same off
// another of the gang, and last a narrated cry as a caption (a dog doesn't talk). Never the line it shouted on sight.
export const INTRO = { gapMs: 45000, gangM: 12, holdMs: 6200 };   // holdMs: the shot (5.4 s) and its longest run on a slow frame rate (fight-intro.js INTRO_MAX_S)
const introAt = new Map();   // pid -> when their last opening shot was sent
const spoken = (c) => /^\s*["“]/.test(c);
const fill = (c, e, p) => c.replace(/\$enemy/g, e.name).replace(/\$player/g, p.handle || 'you');
function introLine(e, p) {
  const shouted = e._street?.cry?.text || '';
  const own = Array.isArray(e.flags?.engage_lines) ? e.flags.engage_lines.filter(Boolean) : [];
  const cries = (Array.isArray(e.flags?.battle_cries) ? e.flags.battle_cries : []).filter((c) => fill(c, e, p).replace(/<[^>]*>/g, '') !== shouted);
  const said = own.length ? own : cries.filter(spoken);
  if (said.length) return { text: fill(said[Math.floor(Math.random() * said.length)], e, p).replace(/<[^>]*>/g, '').replace(/^\s*["“]|["”]\s*$/g, ''), said: true };
  const told = cries.filter((c) => !spoken(c));
  if (told.length) return { text: fill(told[Math.floor(Math.random() * told.length)], e, p).replace(/<[^>]*>/g, ''), said: false };
  return null;
}
export function engageIntro(e, p, now = Date.now()) {
  if (!p?._onFoot || !e?._street) return null;
  const last = introAt.get(p.id) || 0;
  // one that joins while the shot's still on holds its swing with the rest
  if (now - last < INTRO.holdMs) { e.lastAttack = Math.max(e.lastAttack || 0, last + INTRO.holdMs - SWING_MS()); return null; }
  if (now - last < INTRO.gapMs) return null;
  for (const o of world.enemies.values()) if (o !== e && !o._dead && o._street?.state === 'engaged' && o._street.who === p.id) return null;
  // the gang: everyone on the street that's seen this walker and is near the one that's started it
  const gang = [...world.enemies.values()].filter((o) => !o._dead && o._street && (o === e
    || ((o._street.who === p.id || o.targetId === p.id) && mOf(o._street, e._street) < INTRO.gangM)));
  const lead = gang.find((o) => e._street.gang && o.instanceId === e._street.gang) || e;
  // the speaker: the leader if it has a spoken line, else anybody in the gang who has one, else the leader narrated
  let who = lead, line = introLine(lead, p);
  if (!line?.said) for (const o of gang) { const l = introLine(o, p); if (l?.said) { who = o; line = l; break; } }
  if (!line) line = { text: `${lead.name} comes at you.`, said: false };
  introAt.set(p.id, now);
  // said aloud: over its head too (street-tags.js reads `cy`), and in the text for anyone reading the log
  if (line.said) { who._street.cry = { text: line.text, at: now }; say(who, formatBattleCry(who.name, `"${line.text}"`)); }
  const msg = { type: 'street_engage', lead: foeToken(who.instanceId), name: who.name, line: line.text, said: line.said,
    foes: gang.map((o) => foeToken(o.instanceId)), at: now };
  for (const o of gang) o.lastAttack = Math.max(o.lastAttack || 0, now + INTRO.holdMs - SWING_MS());
  sendToPlayer(p.id, msg);
  return msg;
}

// ── THE STREET REACTS ───────────────────────────────────────────────────────────────────────────────────────────────
// A fight starting on a tile empties it: each NPC standing there backs off to the next street tile away from it
// (BYSTANDER.flee), stays and watches (the rest), or gets on the phone to SPECTER (BYSTANDER.call, one at most). Their
// routines walk them back once it's over. Once a tile a BYSTANDER.gapMs, so a long fight isn't a stampede every swing.
// Law, a vendor at work, and anybody flagged `fearless` stand their ground.
// ⚠ NO PATROL COMES. SPECTER's dispatch is keyed to a player suspect (plugins/surveillance policeCall), and here the
// suspect is an enemy, so the call is the sirens and the `police.dispatch` event (gossip hears it), nothing more.
const BYSTANDER = { flee: 0.55, call: 0.2, gapMs: 30000 };
const shaken = new Map();   // zoneId -> when its street last reacted
function bystanders(e, p, now) {
  const zid = e.zoneId, z = getZone(zid);
  if (!z || now - (shaken.get(zid) || 0) < BYSTANDER.gapMs) return;
  shaken.set(zid, now);
  const npcs = [...(z.npcs || [])].map((id) => world.npcs.get(id)).filter((n) => n && !n._dead && !n._aboard && !n._charterHeld
    && !n.flags?.fearless && !/police|specter|guard|law/i.test(n.npc_type || '') && !(n.npc_type === 'vendor' && n.work_zone_id === zid));
  if (!npcs.length) return;
  // the way out: a neighbouring street tile, the one furthest from the enemy
  const s = e._street, outs = neighborZoneIds(z).map((id) => getZone(id)).filter((n) => surface(n) && walkable(n.grid_x, n.grid_y));
  outs.sort((a, b) => Math.hypot(b.grid_x - s.x, b.grid_y - s.y) - Math.hypot(a.grid_x - s.x, a.grid_y - s.y));
  const away = outs[0] || null, broadcast = getBroadcast();
  let called = false;
  for (const n of npcs) {
    const roll = Math.random();
    if (!called && roll < BYSTANDER.call) {
      called = true;
      say(e, `${n.name} backs off with a phone out, calling it in to SPECTER.`);
      getBroadcast()?.(zid, { type: 'ambient', message: 'Somewhere a siren starts up, a long way off.' });
      emit('police.dispatch', { zoneId: zid, reason: 'a fight in the street', suspect: null });
    } else if (away && roll < BYSTANDER.call + BYSTANDER.flee) {
      try { moveEntity(n, away.id, broadcast, query); } catch { /* blocked: they stay */ }
    } else {
      say(e, `${n.name} stops to watch from a safe distance.`);
    }
  }
}

// ── BODIES ──────────────────────────────────────────────────────────────────────────────────────────────────────────
// A killed enemy lies where it fell for as long as its corpse is in the world (plugins/weapon spawnEnemyCorpse,
// `corpse_<instance id>`), so you can walk up to it and loot or butcher it there (the HUD offers both within BODY_M).
// The corpse is made just after the kill, so a body has BODY_WAIT_MS to get one before it's let go.
const bodies = new Map();   // instanceId -> { e, at }
const BODY_M = 2.5, BODY_WAIT_MS = 15000, BODY_MAX_MS = 60 * 60 * 1000;
const corpseOf = (e) => world.corpses.get(`corpse_${e.instanceId}`) || null;
function bodiesNow(now) {
  for (const [id, B] of bodies) {
    const has = !!corpseOf(B.e);
    if (now - B.at > BODY_MAX_MS || (!has && now - B.at > BODY_WAIT_MS)) bodies.delete(id);
  }
  return bodies;
}

// ── LIMBS OFF IN A FIGHT ────────────────────────────────────────────────────────────────────────────────────────────
// A critical on an arm, a leg, a side's legs or a tail that doesn't kill can take it off (LIMB.p). `e._missing` is
// { part: when }, RAM. What it has left to stand on sets how fast it can move (mobility: the share of its legs left,
// harder for the fewer-legged), and the view leans and wobbles it over the gap (windshield.js). An arm gone costs its
// swing LIMB.armHit for each.
const LIMB = { p: 0.4, armHit: -2 };
const partsOf = (e) => (e.body_parts || []).map((b) => b.part);
function mobilityOf(e) {
  const m = !e._missing ? { speed: 1 } : e._mob || (e._mob = mobility(e.templateId, partsOf(e), e._missing));
  // a wounded leg (plugins/injury enemy.js _injurySlow) slows it; down (_dazedUntil on a maimed leg) it doesn't move
  const k = e._dazedUntil > Date.now() && (e._injurySlow || 1) < 0.5 ? 0 : (e._injurySlow || 1);
  return k < 1 ? { ...m, speed: m.speed * k } : m;
}
const LIMB_NAME = { left_arm: 'left arm', right_arm: 'right arm', left_leg: 'left leg', right_leg: 'right leg', left_legs: 'legs down its left side', right_legs: 'legs down its right side', tail: 'tail' };
function loseLimb(e, part, now = Date.now()) {
  e._missing = { ...(e._missing || {}), [part]: now };
  e._mob = null;
  const M = mobilityOf(e), S = supportOf(e.templateId, partsOf(e));
  const how = M.down ? (S.wings ? ' It hits the ground and drags itself.' : ' It goes down and drags itself after you.')
    : S.legs[part] ? " It staggers, finding its balance on what's left." : '';
  say(e, `${e.name}'s ${LIMB_NAME[part] || part} comes off.${how}`);
}

// ── A GANG ──────────────────────────────────────────────────────────────────────────────────────────────────────────
// Enemies that saw you together fight together: the first of them on you comes straight in and holds your front, and
// each of the others takes a place round you, the first two at your back quarters and the next behind you, where the
// facing rule (BACK_HIT) pays them. When the one that leads them falls, each of the rest may break (GANG.breakP) and
// run (`rout`) for GANG.routMs before it comes back to its spot.
const GANG = { slots: [0, 130, -130, 180, 70, -70], breakP: 0.6, routMs: 5000 };
function flankSpot(e, s, p, at) {
  const mates = [...world.enemies.values()].filter((o) => o._street && o._street.state === 'engaged' && o._street.who === p.id && !o._dead)
    .sort((a, b) => (a.instanceId < b.instanceId ? -1 : 1));
  const i = Math.max(0, mates.indexOf(e));
  const r = (T.ENGAGE_M * 0.8) / TILE_M;
  if (i === 0 || !Number.isFinite(p._footPos?.hdg)) {
    // straight in, to arm's length on the line it's on
    const dx = s.x - at.x, dy = s.y - at.y, d = Math.hypot(dx, dy) || 1;
    return { x: at.x + dx / d * r, y: at.y + dy / d * r };
  }
  const a = (p._footPos.hdg + GANG.slots[i % GANG.slots.length]) * Math.PI / 180;
  return { x: at.x + Math.sin(a) * r, y: at.y - Math.cos(a) * r };
}
// Its leader down: each of the rest may run.
function leaderFell(lead) {
  const now = Date.now();
  let ran = 0;
  for (const o of world.enemies.values()) {
    const os = o._street;
    if (!os || os.gang !== lead.instanceId || o._dead || o === lead) continue;
    os.gang = null;
    if (Math.random() >= GANG.breakP) continue;
    o.targetId = null; o.aggroedAt = null;
    os.routFrom = os.who; setState(o, os, 'rout', null); ran++;
  }
  if (ran) say(lead, ran > 1 ? `With ${lead.name} down, the rest of them scatter.` : `With ${lead.name} down, one of them turns and runs.`);
}

export function stepEnemy(e, now = Date.now()) {
  if (e._dead) return;
  const s = streetOf(e);
  if (!s) return;
  if (s.state === 'rout') {
    // running from whoever it was fighting, until it's been long enough, then home
    const p = getLivePlayer(s.routFrom), at = p && walkerAt(p);
    if (now - s.since > GANG.routMs || !at) { setState(e, s, 'return', null); return; }
    const dx = s.x - at.x, dy = s.y - at.y, d = Math.hypot(dx, dy) || 1;
    stepToward(e, s, s.x + dx / d, s.y + dy / d, T.SPEED_MS * 1.4);
    return;
  }
  if (s.state === 'engaged') {
    if (e.targetId && e.targetId === s.who) {
      // the tick is fighting; it keeps coming at you, so a step back buys one swing and no more
      const p = getLivePlayer(s.who), at = p?._onFoot && walkerAt(p);
      if (at) {
        const to = flankSpot(e, s, p, at);
        if (mOf(to, s) > 0.6) stepToward(e, s, to.x, to.y, T.SPEED_MS);
      }
      return;
    }
    setState(e, s, 'return', null);
  }
  // a fight somebody else started (a walker swung first): its target is who it's engaged with
  if (e.targetId && getLivePlayer(e.targetId)?._onFoot) { engageIntro(e, getLivePlayer(e.targetId), now); setState(e, s, 'engaged', e.targetId); return; }
  const near = walkersNear(s);
  if (s.state === 'idle' || s.state === 'return') {
    // only the walkers it can see (canSee): nobody is threatened through a wall
    const seenNear = near.filter((w) => canSee(s, w.at));
    if (canNotice(e)) {
      const seen = seenNear.find((w) => mOf(w.at, s) < noticeOf(s)) || (s.state === 'idle' ? stareOf(e, s, seenNear, now) : null);
      if (seen) {
        spot(e, s, seen.p, now);
        // a gang moves as one: the others on its tile who aren't busy see them too. The toughest of them leads
        // (GANG below): the rest take the flanks, and may run when it falls.
        const gang = [e];
        for (const id of getZone(e.zoneId)?.enemies || []) {
          const o = world.enemies.get(id);
          if (!o || o === e || o.targetId || !canNotice(o)) continue;
          const os = streetOf(o);
          if (os && (os.state === 'idle' || os.state === 'return') && mOf(os, s) < T.NOTICE_M) { spot(o, os, seen.p, now, true); gang.push(o); }
        }
        const lead = gang.reduce((a, b) => ((b.hp_max || 0) > (a.hp_max || 0) ? b : a));
        for (const g of gang) g._street.gang = gang.length > 1 ? lead.instanceId : null;
        return;
      }
    }
    if (s.state === 'return') {
      stepToward(e, s, s.home.x, s.home.y, T.HOME_SPEED_MS);
      if (mOf(s, s.home) < 0.3) setState(e, s, 'idle', null);
    }
    return;
  }
  if (s.state === 'spotted') {
    const p = getLivePlayer(s.who), at = p?._onFoot && walkerAt(p);
    if (!at) { setState(e, s, 'return', null); return; }
    const d = mOf(at, s), late = now - s.since > T.GRACE_MS;
    if (d > T.LOSE_M && !late) {
      setState(e, s, 'return', null);
      say(e, `${e.name} gives up and wanders back.`);
      return;
    }
    if (d > T.LOSE_M) { setState(e, s, 'return', null); return; }   // out of its reach anyway
    if (d <= T.ENGAGE_M || late) {
      // it has to be on your tile to swing (the tick drops a target in another zone)
      if (e.zoneId !== p.current_zone) {
        stepToward(e, s, at.x, at.y, T.SPEED_MS);
        if (e.zoneId !== p.current_zone) return;
      }
      engageIntro(e, p, now);
      setState(e, s, 'engaged', p.id);
      bystanders(e, p, now);
      e.targetId = p.id; e.aggroedAt = now;
      return;
    }
    stepToward(e, s, at.x, at.y, T.SPEED_MS);
  }
}

// What a walker's view is sent: every enemy (and every one just killed) within VIEW_TILES, as a street-actor record.
// the tick's own pace for an enemy's swing (combat.js enemyAttackPlayer), read from the tunables once they're in
let _tun = false;
const SWING_MS = () => { if (!_tun) { _tun = true; ensureTunables().catch(() => {}); } return getTunable('enemy_attack_interval_ms', ENEMY_BEAT_MS); };
const CRY_MS = 3500;
function foeRecord(e, s, pid, dead) {
  const b = e._beat && (!s.beat || e._beat.at > s.beat.at) ? e._beat : s.beat || null;
  return {
    t: foeToken(e.instanceId), x: Math.round(s.x), y: Math.round(s.y),
    b: { k: 'foe', tp: e.templateId, px: +s.x.toFixed(3), py: +s.y.toFixed(3), st: dead ? 'dead' : s.state, c: b ? b.c : null, at: b ? b.at : 0,
      // the blow: which part, and a critical (a kill's X-ray breaks that bone; a critical kill on a limb takes it off)
      ...(b && b.part ? { pt: b.part } : {}), ...(b && b.crit ? { cr: 1 } : {}),
      // what it's lost and when (server ms): the view cuts each off and leans it over what's left
      ...(e._missing ? { ms: Object.entries(e._missing) } : {}),
      // its taunt, while it's fresh (CRY_MS), and whether it leads its gang (the encounter card names the leader)
      ...(s.cry && Date.now() - s.cry.at < CRY_MS && !dead ? { cy: s.cry.text } : {}), ...(s.gang && s.gang === e.instanceId ? { ld: 1 } : {}),
      // lurking at home, the way it faces with its back to the wall (radians, 0 east): the view leans it there
      ...(s.lurk && s.state === 'idle' && !dead ? { ln: +s.lurk.face.toFixed(3) } : {}),
      n: e.name, hp: Math.max(0, e.hp ?? 0), hm: e.hp_max ?? e.hp ?? 1, tg: e.targetId === pid ? 1 : 0, id: e.instanceId,
      // when its next swing is due (server ms), while it's fighting you: the view winds it up before it lands
      ...(e.targetId === pid && !dead && e.lastAttack ? { nx: Math.max(e.lastAttack + SWING_MS() + (e._injurySwingMs || 0), e._dazedUntil || 0) } : {}),
      // dazed or down (plugins/injury): the view and the lock say so
      ...(e._dazedUntil > Date.now() && !dead ? { dz: 1 } : {}) },
  };
}
export function foesFor(p) {
  const at = walkerAt(p);
  if (!at) return [];
  const out = [];
  const near = (s) => Math.abs(s.x - at.x) <= T.VIEW_TILES && Math.abs(s.y - at.y) <= T.VIEW_TILES;
  for (const e of world.enemies.values()) {
    if (e._dead) continue;
    const z = getZone(e.zoneId);
    if (!surface(z) || Math.abs(z.grid_x - at.x) > T.VIEW_TILES + 1 || Math.abs(z.grid_y - at.y) > T.VIEW_TILES + 1) continue;
    const s = streetOf(e);
    if (s && near(s)) out.push(foeRecord(e, s, p.id, false));
  }
  for (const { e } of bodiesNow(Date.now()).values()) if (e._street && near(e._street)) {
    const rec = foeRecord(e, e._street, p.id, true), c = corpseOf(e);
    if (c) { rec.b.body = c.id; if (mOf(at, e._street) <= BODY_M) rec.b.near = 1; }
    out.push(rec);
  }
  return out;
}

// The other walkers near you who are in a fight, so your view poses their street figure (windshield.js streetActorPose):
// keyed by the street token they're drawn by, with their last beat and whether an enemy is on them. You're drawn
// yourself (freelook-view.js selfFightClip), so you're left out.
const FIGHT_BEAT_MS = 6000;
// The guard a walker stands in for what's in their hand (paper-doll.js weaponGuard), off the worn cache in RAM, or null
// for fists, when the view takes their stance's guard.
const guardOfWalker = (q) => weaponGuard((q._wornLook || []).find((w) => w.slot === 'weapon_hand')) || null;
function fightersFor(p) {
  const at = walkerAt(p);
  if (!at) return [];
  const now = Date.now(), on = new Set();
  for (const e of world.enemies.values()) if (e.targetId && !e._dead) on.add(e.targetId);
  const out = [];
  for (const q of world.players.values()) {
    if (!q || q === p || !q._onFoot) continue;
    const engaged = on.has(q.id) || !!q.combatTargetId;
    const b = q._beat && now - q._beat.at < FIGHT_BEAT_MS ? q._beat : null;
    if (!engaged && !b) continue;
    const w = walkerAt(q);
    if (!w || Math.abs(w.x - at.x) > T.VIEW_TILES || Math.abs(w.y - at.y) > T.VIEW_TILES) continue;
    const wg = guardOfWalker(q);
    out.push({ t: token(q.id), e: engaged ? 1 : 0, c: b ? b.c : null, at: b ? b.at : 0, s: q.combat_stance || 'normal', ...(wg ? { w: wg } : {}) });
  }
  return out;
}
// ── REACH AND FACING, FOR SOMEBODY ON FOOT ─────────────────────────────────────────────────────────────────────────
// The tick's rules decide every swing; this only bends one by where the two of them stand in the street, through the
// swing seam (combat.js registerSwingContributor). Sync and RAM only, as the seam requires.
//   · an enemy's swing at a walker who has stepped out of its reach finds air (negate), which is how you slip a swing
//     you saw coming (the view shows its wind-up: `nx` on the record);
//   · one that has your back is easier to land;
//   · a walker's own melee swing out of reach finds air, and one thrown while turned away is harder.
const RANGED = new Set(['firearms', 'thrown']);
function facingOff(p, s) {
  const f = p._footPos, at = walkerAt(p);
  if (!f || !Number.isFinite(f.hdg) || !at) return 0;
  const h = f.hdg * Math.PI / 180, fx = Math.sin(h), fy = -Math.cos(h);
  const dx = s.x - at.x, dy = s.y - at.y, d = Math.hypot(dx, dy) || 1;
  return Math.acos(Math.max(-1, Math.min(1, (fx * dx + fy * dy) / d))) * 180 / Math.PI;
}
const reachLine = new Map();   // pid -> when they were last told they're out of reach
function swingCheck(phase, ctx) {
  if (phase !== 'pre') return;
  const p = ctx.player, e = ctx.enemy, s = e && e._street;
  if (!p?._onFoot || !s || s.state === 'idle') return;
  const at = walkerAt(p);
  if (!at) return;
  const d = mOf(at, s), off = facingOff(p, s);
  if (ctx.kind === 'incoming') {
    const arms = ['left_arm', 'right_arm'].filter((a) => e._missing?.[a]).length;
    if (arms && !supportOf(e.templateId, partsOf(e)).legs.left_arm) ctx.hitMod += LIMB.armHit * arms;
    if (d > T.REACH_M) { ctx.negate = true; ctx.negateLine = `${e.name} swings at where you were. You're not there any more.`; return; }
    if (off > T.BACK_DEG) { ctx.hitMod += T.BACK_HIT; ctx.lines.push(' It catches you with your back turned.'); }
  } else if (ctx.kind === 'outgoing') {
    // your weapon's own reach (client/shared/weapon-reach.js): a knife has you step in, a bat doesn't
    const reach = RANGED.has(ctx.weaponStats?.weapon_skill) ? T.SHOT_M : reachOf(ctx.weaponStats);
    if (d > reach) {
      ctx.hitMod -= 999;
      const now = Date.now();
      if (now - (reachLine.get(p.id) || 0) > 5000) { reachLine.set(p.id, now); ctx.lines.push(` ${e.name} is out of reach. Get closer.`); }
      return;
    }
    if (off > 90) ctx.hitMod += T.BLIND_HIT;
  }
}
registerSwingContributor(swingCheck, 'streetfoes');

const sent = new Map();   // pid -> signature of the last push
function push(p, force = false) {
  const foes = foesFor(p), fighters = fightersFor(p), you = guardOfWalker(p);
  const sig = JSON.stringify([foes, fighters, you]);
  if (!force && sent.get(p.id) === sig) return;
  sent.set(p.id, sig);
  // `you`: the guard your own body stands in for your weapon (freelook-view.js selfFightClip), null for fists
  sendToPlayer(p.id, { type: 'street_foes', foes, fighters, you, now: Date.now() });
}

export function tick(now = Date.now()) {
  if (!hasActivePlayers()) return;
  const walkers = [...world.players.values()].filter((p) => p?._onFoot);
  if (!walkers.length) { sent.clear(); return; }
  const tiles = walkers.map(walkerAt).filter(Boolean);
  for (const e of world.enemies.values()) {
    if (e._dead) continue;
    const z = getZone(e.zoneId);
    if (!surface(z)) continue;
    if (!tiles.some((t) => Math.abs(z.grid_x - t.x) <= T.VIEW_TILES + 1 && Math.abs(z.grid_y - t.y) <= T.VIEW_TILES + 1)) continue;
    stepEnemy(e, now);
  }
  for (const p of walkers) push(p);
  for (const pid of sent.keys()) if (!getLivePlayer(pid)?._onFoot) sent.delete(pid);
}
schedule('1s', tick);

// A beat (a swing, a hit, a death) goes out at once rather than on the next second.
export function pushNow(pid) { const p = getLivePlayer(pid); if (p?._onFoot) push(p); }
on('foot.pos', ({ playerId }) => pushNow(playerId));
on('player.logout', ({ id } = {}) => sent.delete(id));
onFoeBeat((e) => {
  // a critical that didn't kill may take a limb off
  const B = e._beat;
  if (B?.c === 'hit' && B.crit && B.part && LOSABLE.has(B.part) && e.instanceId && (e.hp ?? 1) > 0 && !e._missing?.[B.part]
    && partsOf(e).includes(B.part) && Math.random() < LIMB.p) loseLimb(e, B.part);
  // a body, kept while its corpse lasts
  if (e._beat?.c === 'die' && e._street && e.instanceId) bodies.set(e.instanceId, { e, at: Date.now() });
  // a gang's leader falling breaks it
  if (e._beat?.c === 'die' && e._street && e.instanceId && [...world.enemies.values()].some((o) => o._street?.gang === e.instanceId)) leaderFell(e);
  // an enemy's beat, or a player's (their swing, a blow landing on them, their death)
  const s = e._street || (e.current_zone && e._onFoot ? walkerAt(e) : null);
  if (!s) return;
  for (const p of world.players.values()) {
    if (!p?._onFoot) continue;
    const at = walkerAt(p);
    if (at && Math.abs(at.x - s.x) <= T.VIEW_TILES && Math.abs(at.y - s.y) <= T.VIEW_TILES) push(p);
  }
});

export const hooks = {};
export const commands = {};
export const _test = { lurkFor, stepEnemy, foesFor, streetOf, sent, swingCheck, loseLimb, mobilityOf, bodies, bystanders, shaken, leaderFell, BYSTANDER, GANG, introAt, engageIntro, guardOfWalker };
