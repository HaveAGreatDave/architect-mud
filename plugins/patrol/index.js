// SPECTER-PD on patrol (docs/proposals/specter-patrols.md): units that walk a beat at all hours, shake the locals
// down, and stand in the street as their bestiary look in GLASS. Plus the WARDEN plate cameras' alarm and the line
// a WARDEN gets when it picks somebody up.
//
// A beat is content: any zone (a precinct) carrying `flags.patrol_beats`. This file names no place.
//
// What it leans on rather than redoes:
//   - arrest: a unit is flagged `police` (officers and K9s), so surveillance's copInZone sees it and its wantedTick
//     runs the usual policeSpot (submit/run at 3.5 stars or less, a radio call above). A scout is `patrol_eye`: it
//     witnesses, it can't arrest.
//   - the street: a unit is an enemy instance whose `_street` this plugin owns while it's in the `patrol` state.
//     plugins/streetfoes leaves that state alone and sends the record to walkers, and windshield draws it.
//
// RAM only. The 1s tick is idle-gated and does no awaited query: templates are read once per kind at spawn.
import { world, getZone, getLivePlayer, getZonePlayers, getZoneNpcs, zoneAtTile, isStreetLanding, spawnEnemySync,
  removeEnemyInstance, moveEnemyToZone, foeBeat } from '../../server/engine/world.js';
import { query } from '../../server/models/db.js';
import { schedule } from '../../server/engine/scheduler.js';
import { on } from '../../server/engine/events.js';
import { sendToPlayer, sendToZone, getBroadcast } from '../../server/engine/messaging.js';
import { dispatchAction } from '../../server/engine/actions.js';
import { getFlag, setFlag } from '../../server/engine/flags.js';
import { moveEntity } from '../../server/engine/ai-behaviour.js';
import { setNpcMood } from '../../server/engine/npc-mood.js';
import { adjustRelation } from '../../server/engine/relations.js';
import { getGameHour } from '../../server/engine/environment.js';
import { gameMsToReal } from '../../server/engine/gametime.js';
import { TILE_M } from '../../client/shared/world-scale.js';
import { foeSpot } from '../../client/shared/foe-spot.js';
import { WARDEN_SITES } from '../../client/shared/warden-sites.js';
import { WARDEN, wardenTrackWindow } from '../../client/shared/warden.js';
import { foeToken } from '../../client/shared/foe-spot.js';
import { token as personToken } from '../../client/shared/person-token.js';

export const PATROL_TUNE = {
  SPEED_MS: { enemy_wanted_patrol_drone: 1.9, enemy_specter_scout: 2.6, default: 1.25 },   // walking pace, m/s
  DWELL_P: 0.3, DWELL_S: [4, 16],   // the chance of stopping on a tile, and for how long
  SHAKEDOWN_S: 20,                  // how long a shakedown takes, while somebody can step in
  SHAKE_P: 0.35,                    // the chance an officer starts one on a tile with somebody to pick on
  HOLD_GAME_MS: 24 * 3600_000,      // a haul-in sits in Holding a game day
  ROUGH_HP: 0.35,                   // what a rough-up takes off an NPC's hp
  // the blows of a rough-up (and the one before a haul), seconds before the end: each is the officer's swing, which
  // GLASS lands on the NPC (windshield.js drawStreetFoes `sk`); the last, at the end, puts them down
  ROUGH_BLOWS_S: { rough: [7, 4.8, 2.6], haul: [2.6] },
  DOWN_S: 14,                       // how long a beaten NPC stays down on the pavement before getting up
  STANDING: { assist: [3, -3], intervene: [-5, 3] },   // [specter, street] for each
  LET_SLIDE: 40,                    // SPECTER standing at which they let you get in the way without a charge
  ALARM_LINE_MS: 8000,              // one alarm line per pole per this long
};
const T = PATROL_TUNE;
const HOLDING = 'zone_mq_precinct_holding';
const NIGHT = (h) => h >= 20 || h < 6;
const tileKey = (x, y) => `${x},${y}`;

// ── beats ────────────────────────────────────────────────────────────────────────────────────────────────────────────
let BEATS = null;            // [{ id, home, label, tiles: ['x,y'], set: Set, day, night, shakedown }]
let _beatsAt = 0;
function beats(now = Date.now()) {
  if (BEATS && now - _beatsAt < 300_000) return BEATS;
  _beatsAt = now;
  const out = [];
  for (const z of world.zones.values()) {
    const list = z.flags?.patrol_beats;
    if (!Array.isArray(list)) continue;
    for (const b of list) {
      if (!b?.id || !b.tiles) continue;
      const tiles = tilesOf(b.tiles);
      if (tiles.length) out.push({ ...b, home: z.id, tiles, set: new Set(tiles) });
    }
  }
  BEATS = out;
  return out;
}
function tilesOf(spec) {
  const out = [];
  const only = spec.districts && new Set(spec.districts), not = new Set(spec.not_districts || []);
  for (const z of world.zones.values()) {
    if (z.map_id !== 'map_world' || (z.grid_z ?? 0) !== 0 || z.grid_x == null) continue;
    const f = z.flags || {};
    if (spec.region && f.region_id !== spec.region) continue;
    if (f.is_building || f.building_type || !isStreetLanding(z.id)) continue;
    if (only && !only.has(f.district)) continue;
    if (not.has(f.district)) continue;
    if (spec.x_max != null && z.grid_x > spec.x_max) continue;
    if (spec.x_min != null && z.grid_x < spec.x_min) continue;
    out.push(tileKey(z.grid_x, z.grid_y));
  }
  return out;
}
export function __resetBeats() { BEATS = null; }

// ── units ────────────────────────────────────────────────────────────────────────────────────────────────────────────
const units = new Map();    // instanceId -> { beat, tp }
const _tpl = new Map();
async function template(id) {
  if (_tpl.has(id)) return _tpl.get(id);
  const { rows } = await query('SELECT * FROM enemies WHERE id=$1 LIMIT 1', [id]).catch(() => ({ rows: [] }));
  _tpl.set(id, rows[0] || null);
  return rows[0] || null;
}
const speedOf = (tp) => (T.SPEED_MS[tp] ?? T.SPEED_MS.default) / TILE_M;   // tiles a second

function spawnUnit(tpl, beat, key) {
  const [x, y] = key.split(',').map(Number);
  const z = zoneAtTile('map_world', x, y, 0);
  if (!z) return null;
  const e = spawnEnemySync(tpl, z.id);
  // on patrol it notices nobody and starts nothing: passive, no graph. Arrest goes through surveillance's policeSpot.
  e.behavior = 'passive';
  e.behaviour_graph = {};
  const eye = !!tpl.flags?.patrol_eye;
  e.flags = { ...(e.flags || {}), patrol: beat.id, ...(eye ? { patrol_eye: true } : { police: true }), leash_radius: -1 };
  const o = foeSpot(e.instanceId + key);
  e._street = { x: x + o.ox, y: y + o.oy, home: { x: x + o.ox, y: y + o.oy, gx: x, gy: y }, state: 'patrol', since: Date.now(), who: null };
  e._patrol = { beat: beat.id, to: null, prev: null, waitUntil: 0, nextShake: 0 };
  units.set(e.instanceId, { beat: beat.id, tp: tpl.id });
  return e;
}

// the roster a beat wants now, against what it has; spawns one short unit per call (a beat fills over a few ticks)
async function staff(beat) {
  const want = (NIGHT(getGameHour()) ? beat.night : beat.day) || beat.day || [];
  const have = new Map();
  for (const [id, u] of units) {
    if (u.beat !== beat.id) continue;
    const e = world.enemies.get(id);
    if (!e || e._dead || (e.hp ?? 1) <= 0) { units.delete(id); continue; }
    have.set(u.tp, (have.get(u.tp) || 0) + 1);
  }
  for (const [tp, n] of want) {
    if ((have.get(tp) || 0) >= n) continue;
    const tpl = await template(tp);
    if (!tpl) continue;
    const key = beat.tiles[Math.floor(Math.random() * beat.tiles.length)];
    if (spawnUnit(tpl, beat, key)) return;
  }
  // the shift changed and it has too many of a kind: one goes off shift, out of sight of walkers if it can
  for (const [tp, n] of have) {
    const cap = (want.find(([t]) => t === tp) || [0, 0])[1];
    if (n <= cap) continue;
    for (const [id, u] of units) {
      const e = world.enemies.get(id);
      if (u.beat !== beat.id || u.tp !== tp || !e || e.targetId) continue;
      if ((getZonePlayers(e.zoneId) || []).length) continue;
      removeEnemyInstance(id); units.delete(id);
      return;
    }
  }
}

// the next tile: a neighbour on the beat, not the one it just left if it has a choice
function nextTile(beat, gx, gy, prev) {
  const n = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([dx, dy]) => tileKey(gx + dx, gy + dy)).filter((k) => beat.set.has(k));
  if (!n.length) return null;
  const fresh = n.filter((k) => k !== prev);
  const pool = fresh.length ? fresh : n;
  return pool[Math.floor(Math.random() * pool.length)];
}

function stepUnit(e, beat, now) {
  const s = e._street, P = e._patrol;
  if (!s || !P) return;
  // sent to a crime (plugins/surveillance pulls a unit off its beat): surveillance and streetfoes have it now, and the
  // pursuit's end removes it, when the beat staffs a fresh one
  if (e.flags?.hunter) return;
  // a fight or an arrest is somebody else's: streetfoes runs a fight; once it's walked home and stood down, patrol again
  if (e.targetId) return;
  if (s.state === 'idle' || s.state === 'return') { if (s.state === 'idle') { s.state = 'patrol'; s.since = now; } else return; }
  if (s.state !== 'patrol') return;
  if (now < P.waitUntil) return;
  const gx = Math.round(s.x), gy = Math.round(s.y);
  if (!P.to) {
    const k = nextTile(beat, gx, gy, P.prev);
    if (!k) return;
    const [tx, ty] = k.split(',').map(Number), o = foeSpot(e.instanceId + k);
    P.to = { x: tx + o.ox, y: ty + o.oy, k };
  }
  const dx = P.to.x - s.x, dy = P.to.y - s.y, d = Math.hypot(dx, dy), v = speedOf(e.templateId);
  if (d <= v) {
    s.x = P.to.x; s.y = P.to.y;
    P.prev = tileKey(gx, gy);
    P.to = null;
    if (Math.random() < T.DWELL_P) P.waitUntil = now + 1000 * (T.DWELL_S[0] + Math.random() * (T.DWELL_S[1] - T.DWELL_S[0]));
    arrived(e, beat, now);
  } else { s.x += dx / d * v; s.y += dy / d * v; }
  // crossing onto the next tile moves it to that zone, so a room's text and the tick's same-zone checks hold
  const z = zoneAtTile('map_world', Math.round(s.x), Math.round(s.y), 0);
  if (z && z.id !== e.zoneId) {
    const from = e.zoneId;
    moveEnemyToZone(e.instanceId, z.id);
    passBy(e, from, z.id);
  }
}

// the room hears a patrol come and go, once in a while: not every step of every unit
const _passSaid = new Map();
const PASS_LINES = {
  enemy_wanted_patrol_drone: ['A SPECTER K9 trots through, its blue eye sweeping the doorways.', 'A SPECTER K9 pads past, sniffing at the kerb.'],
  enemy_specter_scout: ['A SPECTER scout drone drifts over at rooftop height, its searchlight sliding across the street.', 'A scout drone hums overhead, strobing red and blue.'],
  default: ['A pair of SPECTER-PD officers walk their beat through here, looking at everyone.', 'A SPECTER-PD officer strolls past, baton swinging, eyes on the doorways.'],
};
function passBy(e, from, to) {
  if (!(getZonePlayers(to) || []).length) return;
  const now = Date.now();
  if (now - (_passSaid.get(to) || 0) < 45_000) return;
  _passSaid.set(to, now);
  const L = PASS_LINES[e.templateId] || PASS_LINES.default;
  sendToZone(to, { type: 'ambient', message: L[Math.floor(Math.random() * L.length)] });
}

// ── shakedowns ───────────────────────────────────────────────────────────────────────────────────────────────────────
const shakedowns = new Map();   // zoneId -> { unit, npc, kind, ends, zone }
const held = new Map();         // npcId -> { until, home }
const SHAKE_TEXT = {
  start: {
    search: (o, n) => `${o} stops ${n} and starts going through their pockets. "Hands on the wall."`,
    rough: (o, n) => `${o} shoves ${n} up against the wall. "Something funny?"`,
    haul: (o, n) => `${o} grabs ${n} by the collar. "You're coming in."`,
  },
  done: {
    search: (o, n) => `${o} finishes with ${n}, pockets something, and moves on.`,
    rough: (o, n) => `${o} puts ${n} on the ground with the baton and walks off.`,
    haul: (o, n) => `${o} cuffs ${n} and marches them off toward the Precinct.`,
  },
};
function eligible(npc) {
  const f = npc.flags || {};
  if (npc._dead || npc._heldBy || f.police || f.no_shakedown || f.animal || f.fearless) return false;
  // a shopkeeper at their counter and anybody somebody's quest needs are left alone
  if (f.vendor || f.shop || f.shopkeeper || f.quest_giver) return false;
  return true;
}
function pickKind(weights) {
  const w = Object.entries(weights || { search: 1 });
  let r = Math.random() * w.reduce((a, [, n]) => a + n, 0);
  for (const [k, n] of w) if ((r -= n) <= 0) return k;
  return w[0][0];
}
function arrived(e, beat, now) {
  if (!beat.shakedown || !e.flags?.police || e.templateId === 'enemy_wanted_patrol_drone') return;
  const P = e._patrol;
  if (now < P.nextShake || shakedowns.has(e.zoneId) || Math.random() >= T.SHAKE_P) return;
  const npcs = (getZoneNpcs(e.zoneId) || []).filter(eligible);
  if (!npcs.length) return;
  P.nextShake = now + 1000 * (beat.shakedown.every_s || 240);
  startShakedown(e, npcs[Math.floor(Math.random() * npcs.length)], pickKind(beat.shakedown.kinds), now);
}
export function startShakedown(e, npc, kind, now = Date.now()) {
  const sd = { unit: e.instanceId, npc: npc.id, kind, zone: e.zoneId, t0: now, ends: now + T.SHAKEDOWN_S * 1000, hits: 0 };
  shakedowns.set(e.zoneId, sd);
  // who it's working on, for the street: plugins/streetfoes sends it as the record's `sk`
  e._shake = { t: personToken(npc.id), k: kind };
  e._patrol.waitUntil = sd.ends;
  setNpcMood(npc, 'afraid', { i: 0.9, secs: T.SHAKEDOWN_S + 30, force: true });
  sendToZone(e.zoneId, { type: 'ambient', message: SHAKE_TEXT.start[kind](e.name, npc.name) });
  const watchers = (getZonePlayers(e.zoneId) || []);
  for (const p of watchers) sendToPlayer(p.id, { type: 'system', message: `<span class="text-dim">You could <span class="cmd-link" data-cmd="intervene">intervene</span>, or <span class="cmd-link" data-cmd="assist">assist</span> the officer.</span>` });
  return sd;
}
// the consequence lands: what it is, done to the NPC
function finish(sd, kind = sd.kind) {
  shakedowns.delete(sd.zone);
  const e = world.enemies.get(sd.unit), npc = world.npcs.get(sd.npc);
  if (e?._patrol) e._patrol.waitUntil = 0;
  if (!npc || npc._dead) { if (e) e._shake = null; return; }
  const o = e?.name || 'The officer';
  if (kind === 'rough' || kind === 'haul') {
    // the last blow, and the NPC goes down on the pavement under it (streetPose `down`); the officer still has them
    // in its sights until the blow has landed, then walks on
    if (e) { e._shake = { t: personToken(npc.id), k: kind }; foeBeat(e, 'atk'); setTimeout(() => { if (e._shake?.t === personToken(npc.id)) e._shake = null; }, 2500); }
    if (kind === 'rough') downed.set(npc.id, { at: Date.now(), by: e ? foeToken(e.instanceId) : null, until: Date.now() + T.DOWN_S * 1000 });
  } else if (e) e._shake = null;
  sendToZone(sd.zone, { type: 'ambient', message: SHAKE_TEXT.done[kind](o, npc.name) });
  if (kind === 'search') setNpcMood(npc, 'annoyed', { i: 0.8, secs: 600, force: true });
  if (kind === 'rough') {
    const max = npc.hp_max ?? 20;
    npc.hp = Math.max(1, Math.round((npc.hp ?? max) - max * T.ROUGH_HP));
    setNpcMood(npc, 'crying', { i: 0.9, secs: 1800, force: true });
  }
  if (kind === 'haul') haulIn(npc);
}
function haulIn(npc) {
  if (!world.zones.get(HOLDING)) return;
  held.set(npc.id, { until: Date.now() + gameMsToReal(T.HOLD_GAME_MS), home: npc.home_zone || npc.zone_id });
  npc._heldBy = 'patrol';
  moveEntity(npc, HOLDING, getBroadcast(), query, { teleport: true });
}
function releaseDue(now) {
  for (const [id, h] of held) {
    if (now < h.until) continue;
    held.delete(id);
    const npc = world.npcs.get(id);
    if (!npc) continue;
    npc._heldBy = null;
    if (h.home) moveEntity(npc, h.home, getBroadcast(), query, { teleport: true });
  }
}
function shakedownsDue(now) {
  for (const sd of [...shakedowns.values()]) {
    const e = world.enemies.get(sd.unit);
    // the officer is gone or busy with somebody: it's off
    if (!e || e._dead || e.targetId || e.zoneId !== sd.zone) { shakedowns.delete(sd.zone); if (e) e._shake = null; continue; }
    if (now >= sd.ends) { finish(sd); continue; }
    // a blow due: the officer swings (foeBeat), and GLASS lands it on the NPC
    const due = T.ROUGH_BLOWS_S[sd.kind] || [];
    if (sd.hits < due.length && now >= sd.ends - due[sd.hits] * 1000) { sd.hits++; sd.lastHit = now; foeBeat(e, 'atk'); }
  }
  for (const [id, d] of downed) if (now >= d.until) downed.delete(id);
}
// NPCs a rough-up put down, by id: { at, by, until } (RAM; DOWN_S)
const downed = new Map();
// How the NPC being shaken down stands in GLASS (server/engine/street-actors.js `npc.streetPose`): `by` the officer's
// street token, `kind`, `t` ms since it started, `n` the blows so far, `down` once a rough-up has put them down.
export function shakePose(npc, now = Date.now()) {
  if (!npc) return undefined;
  const d = downed.get(npc.id);
  if (d && now < d.until) return { k: 'shake', by: d.by, kind: 'rough', down: 1, t: now - d.at };
  for (const sd of shakedowns.values()) {
    if (sd.npc !== npc.id) continue;
    return { k: 'shake', by: foeToken(sd.unit), kind: sd.kind, t: now - sd.t0, n: sd.hits };
  }
  return undefined;
}

// SPECTER standing and street rep, each -100..100, as player flags
async function nudge(player, specter, street) {
  const clamp = (v) => Math.max(-100, Math.min(100, v));
  const a = clamp((Number(await getFlag('player', 'specter_standing', player)) || 0) + specter);
  const b = clamp((Number(await getFlag('player', 'street_rep', player)) || 0) + street);
  await setFlag('player', 'specter_standing', a, player);
  await setFlag('player', 'street_rep', b, player);
  return { specter: a, street: b };
}

async function cmdAssist(args, raw, player) {
  const sd = shakedowns.get(player.current_zone);
  if (!sd) return sendToPlayer(player.id, { type: 'system', message: "There's nobody here for SPECTER to lean on." });
  const e = world.enemies.get(sd.unit), npc = world.npcs.get(sd.npc);
  const o = e?.name || 'the officer';
  sendToZone(player.current_zone, { type: 'ambient', message: `${player.handle} steps in to help ${o} with ${npc?.name || 'them'}.` }, player.id);
  sendToPlayer(player.id, { type: 'system', message: `You help ${o} with ${npc?.name || 'them'}. ${o} gives you a nod. Nobody else on the street does.` });
  if (npc) adjustRelation(player, npc.id, { warmth: -15, reason: 'helped SPECTER shake them down' });
  // with help, a search turns into a beating
  finish(sd, sd.kind === 'search' ? 'rough' : sd.kind);
  await nudge(player, ...T.STANDING.assist);
}

async function cmdIntervene(args, raw, player) {
  const sd = shakedowns.get(player.current_zone);
  if (!sd) return sendToPlayer(player.id, { type: 'system', message: "There's nothing here to get in the middle of." });
  const e = world.enemies.get(sd.unit), npc = world.npcs.get(sd.npc);
  const o = e?.name || 'the officer';
  shakedowns.delete(sd.zone);
  if (e?._patrol) e._patrol.waitUntil = 0;
  if (e) e._shake = null;
  if (npc) { setNpcMood(npc, 'surprised', { i: 0.7, secs: 120, force: true }); adjustRelation(player, npc.id, { warmth: 15, reason: 'stood up to SPECTER for them' }); }
  const standing = Number(await getFlag('player', 'specter_standing', player)) || 0;
  sendToZone(player.current_zone, { type: 'ambient', message: `${player.handle} gets between ${o} and ${npc?.name || 'them'}. ${npc?.name || 'They'} take the chance and get clear.` }, player.id);
  if (standing >= T.LET_SLIDE) {
    sendToPlayer(player.id, { type: 'system', message: `You get between ${o} and ${npc?.name || 'them'}. ${o} recognises you, sighs, and lets it go. This once.` });
  } else {
    sendToPlayer(player.id, { type: 'system', message: `You get between ${o} and ${npc?.name || 'them'}. ${o} looks at you for a long second and reaches for the radio.` });
    await dispatchAction({ type: 'CHARGE_CRIME', actor: player, params: { key: 'obstructing_police', zoneId: player.current_zone } });
  }
  await nudge(player, ...T.STANDING.intervene);
}

// ── WARDENs ──────────────────────────────────────────────────────────────────────────────────────────────────────────
const WARDEN_AT = new Map(WARDEN_SITES.map((s) => [s.zone, s]));
const alarmSaid = new Map();   // site id -> last line, ms
const tracked = new Map();     // `${site}|${player}` -> window already said
function alarm(site, p, now = Date.now()) {
  const at = p._footPos || { x: site.x, y: site.y };
  const msg = { type: 'warden_alarm', id: site.id, px: +(+at.x).toFixed(2), py: +(+at.y).toFixed(2), s: WARDEN.ALARM_S };
  for (const q of getZonePlayers(site.zone) || []) sendToPlayer(q.id, msg);
  if (now - (alarmSaid.get(site.id) || 0) > T.ALARM_LINE_MS) {
    alarmSaid.set(site.id, now);
    sendToZone(site.zone, { type: 'ambient', message: `The WARDEN on the corner whoops and flashes red, its lens locked on ${p.handle}.` });
  }
}
async function wardenSweep(now) {
  for (const site of WARDEN_SITES) {
    for (const p of getZonePlayers(site.zone) || []) {
      const r = await dispatchAction({ type: 'WANTED_STARS', actor: p });
      if ((r?.stars || 0) > 0) alarm(site, p, now);
    }
  }
}
function onEntered({ actor, zone }) {
  const site = WARDEN_AT.get(zone);
  if (!site || !actor?.id || !actor.handle) return;
  const w = wardenTrackWindow(site.id, actor.id, Date.now() / 1000);
  if (!w) return;
  const k = `${site.id}|${actor.id}`;
  if (tracked.get(k) === w.win) return;
  tracked.set(k, w.win);
  sendToPlayer(actor.id, { type: 'ambient', message: 'The WARDEN on the corner swivels to follow you, its lens whirring out.' });
}
function onWitnessed({ player, zoneId }) {
  const site = WARDEN_AT.get(zoneId), p = player?.id && getLivePlayer(player.id);
  if (site && p) alarm(site, p);
}

// ── the tick ─────────────────────────────────────────────────────────────────────────────────────────────────────────
let _busy = false;
export async function patrolTick(now = Date.now()) {
  if (_busy) return;
  _busy = true;
  try {
    const B = beats(now), byId = new Map(B.map((b) => [b.id, b]));
    for (const b of B) await staff(b);
    for (const [id, u] of units) {
      const e = world.enemies.get(id), b = byId.get(u.beat);
      if (!e || e._dead) { units.delete(id); continue; }
      if (b) stepUnit(e, b, now);
    }
    shakedownsDue(now);
    releaseDue(now);
    await wardenSweep(now);
  } catch (err) { console.error('[patrol] tick:', err.message); }
  finally { _busy = false; }
}

schedule('1s', () => patrolTick());
on('zone.entered', onEntered);
on('crime.witnessed', onWitnessed);

export const commands = { assist: cmdAssist, intervene: cmdIntervene };
export const hooks = { 'npc.streetPose': (npc) => shakePose(npc) };

export const _test = { beats, units, shakedowns, held, downed, shakePose, shakedownsDue, spawnUnit, stepUnit, finish, nextTile, template, WARDEN_AT, alarm, onEntered, releaseDue, T };

console.log('[patrol] Plugin loaded.');
