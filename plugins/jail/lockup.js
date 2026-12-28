// THE LOCK-UP: the people of the city who get thrown in the cells (docs/proposals/precinct-9.md, section 5).
//
// An officer walks somebody in from Holding, slides a cell door back, puts them in and shuts it; half an hour to an
// hour later he lets them out again. With a player in the Block it's played out, in the room and as lines of text.
// With nobody there to see it, they're simply put in or let go.
//
// Which cells there are is content: `flags.lockup` on the cell block (docs/flags-keys.md). This file names no place.
//
//   - A cell with one of ours in it is never one a player can walk into. Its door is a piece that's solid all the
//     while, open or shut (client/shared/room-layout.js `celldoor`), so nobody can be shut in by one.
//   - Whoever's held has `_heldBy = 'jail'`, which keeps the behaviour tick off them (gameLoop.js), and `_noAttack`,
//     which turns a blow away (combat.js playerAttackNpc): there are bars in the way.
//   - Where they are and what they're doing is `room.npcStage`; the doors are `room.pieceState`.
//   - A cell can have a regular (`regular` on it): somebody who lives there, never let out and never counted in MOST.
//   - The officer walks the row every few minutes (`playRound`), and the slate by the way in says who's inside
//     (`roll`, sent through `room.boards`).
//   - The floor gets dirty while anybody's in there (`dirty`), since cleaning it is how a player works time off.
//
// RAM only. A restart lets everybody go, since NPCs come up at home.
import { world, getZone, getZonePlayers, getZoneNpcs, getMap } from '../../server/engine/world.js';
import { query } from '../../server/models/db.js';
import { emit, on } from '../../server/engine/events.js';
import { schedule } from '../../server/engine/scheduler.js';
import { registerAction } from '../../server/engine/actions.js';
import { sendToZone, getBroadcast, teachVerb } from '../../server/engine/messaging.js';
import { moveEntity, isNpcAsleep, isNpcAtWork } from '../../server/engine/ai-behaviour.js';
import { isNpcScheduledNow } from '../../server/engine/broadcast-bridge.js';
import { gatherHookSync } from '../../server/engine/plugins.js';
import { setNpcMood } from '../../server/engine/npc-mood.js';
import { npcSay } from '../../server/engine/npc-speech.js';
import { stainZone } from '../../server/engine/bodily.js';
import { filthCount } from '../../server/engine/zone-filth.js';
import { holdBanterZone } from '../../server/engine/npc-banter.js';
import { getGameHour } from '../../server/engine/environment.js';
import { pathAt, pathLength } from '../../client/shared/room-layout.js';

const MIN = 60_000;
export const LOCKUP_TUNE = {
  STAY: [25 * MIN, 70 * MIN],       // how long somebody's in for, real time
  EVERY: [25 * MIN, 55 * MIN],      // between one arrest and the next, with nobody in the Block
  EVERY_SEEN: [6 * MIN, 12 * MIN],  // and with a player in there to see it
  SOON: [1.5 * MIN, 4 * MIN],       // the longest a player who's just come in waits for the first
  MOST: 3,                          // the most held at once, not counting the regulars (a bed each is what's left)
  ROUND: [5 * MIN, 9 * MIN],        // between one of the officer's rounds and the next, with a player to see it
  ROUND_SOON: [2 * MIN, 3.5 * MIN], // and to the first, for somebody just come in
  MESS: [75_000, 150_000],          // between one patch of dirt and the next, while a player's in there
  MESS_MOST: 4,                     // and the most on the floor at once
  SICK_P: 0.35,                     // the chance a drunk is sick on the way in
  WALK: 1.15,                       // metres a second
  K: 1,                             // the round's own pauses, times this (the suite plays one through quickly)
  CHANGE_P: 0.22,                   // the chance, each look, that somebody gets up or sits down
  SAY_P: 0.16,                      // and that one of them says something
  SAY_GAP: 70_000,                  // but never two lines closer together than this
};
const T = LOCKUP_TUNE;
const between = ([a, b]) => a + Math.random() * (b - a);
const pick = (list) => list[Math.floor(Math.random() * list.length)];

// What they're in for, and what they have to say about it.
const CHARGES = [
  { why: 'being drunk and disorderly', say: ["I'd had three. Four, maybe.", 'Keep it down, will you? My head.'] },
  { why: 'an unpaid fine', say: ['I was going to pay it Friday.', 'It was forty credits, and they sent two of them.'] },
  { why: 'fighting', say: ['He started it.', 'Is my eye as bad as it feels?'] },
  { why: 'having no papers', say: ["They're in my other jacket.", "I've lived here my whole life. Ask anybody."] },
  { why: 'sleeping in a stairwell', say: ["I lost my keys. That's all it was.", 'At least this one has a bed.'] },
  { why: 'giving a false name', say: ['I panicked, all right?', "I can't even remember what I told them."] },
  { why: 'shouting at a patrol', say: ["I'd say it again, too.", 'All I did was ask him a question.'] },
  { why: 'a stolen coat', say: ['It looked exactly like mine.', 'Who reports a coat?'] },
];
const MUTTERS = ['How long have I been in here?', 'Has anybody got the time?', 'Is somebody coming, or what?', 'What did they get you for?',
  "That light's driving me mad.", 'Does the tap in yours run warm?', "I've got work in the morning.", 'Can I at least have a blanket that smells better?'];
const IN_LINES = ['In you go.', "Inside. Somebody'll be down for you later.", 'You know how this works. In.', 'Pick a bunk.'];
const OUT_LINES = ['Up. You can go.', "That's you done. Come on.", "You're free to go. Try to stay that way."];

// What an officer says to the row on his way along it, and when the floor needs doing
const ROUND_LINES = ['Everybody all right?', 'Evening, all.', 'Anybody ill? Say so now.', 'Keep it down in here.', "Who's banging on the pipes?", "Right. Who's awake?"];
const MESS_LINES = ["This floor's filthy. There's a mop over there. A minute off for every patch, if anybody wants it.", "Somebody get that mop out. You get a minute off a patch, I'm not asking for charity."];
const ANSWERS = ["When's food?", 'Can we have the heating up?', "Fine, thanks.", 'What time is it?', 'Any chance of a blanket?'];

// ── the cells ────────────────────────────────────────────────────────────────────────────────────────
let BLOCK = null, wash = { watched: () => false, busy: () => false, lookIn: async () => false }, dutyOfficer = () => null, spareOfficers = () => [], afterDuty = () => {}, prisoners = () => [];
// index.js says which room is the block, who's on duty, who else there is, what puts an officer back where he belongs, and
// which players are doing time ([{ name, charge, left }], `left` in ms). `wash` is the room he looks into on his way
// (grate.js): is anybody in it, is anybody at the grate, and the look itself
export function initLockup(o) { BLOCK = o.zone; wash = o.wash || wash; dutyOfficer = o.officer; spareOfficers = o.spare || spareOfficers; afterDuty = o.done; prisoners = o.prisoners || prisoners; }
export const rows = () => { const l = getZone(BLOCK)?.flags?.lockup; return Array.isArray(l?.cells) ? l : null; };
const cellOf = (n) => rows()?.cells.find((c) => c.cell === n) || null;

const held = new Map();     // npcId -> { cell, why, say, until, act, regular }, in the order they came in
const stage = new Map();    // npcId -> { at, face, clip, clipT0, toss, on, posture, walk } for whoever we're placing, officers too
const ajar = new Set();     // furniture ids of the doors standing back
let nextAt = 0, saidAt = 0, roundAt = 0, messAt = 0, scene = null;
let hush = 0;               // nobody's walked in, let out or heard till then: a player's own arrival is on (arrival.js)
// (and no chat between the people in the room starts over the top of it: npc-banter.js)
export const hushTill = (t) => { hush = Math.max(hush, t); holdBanterZone(BLOCK, Math.max(0, t - Date.now())); };

const inCell = (n) => [...held].filter(([, h]) => h.cell === n);
const visitors = () => [...held].filter(([, h]) => !h.regular);
export const watched = () => (getZonePlayers(BLOCK) || []).length > 0;
export const redraw = (zoneId = BLOCK) => { emit('room.peopleChanged', { zoneId }); if (zoneId === BLOCK) chalk(); };
// a move we tell ourselves, or that nobody saw: the room still refreshes, without the stock "arrives" line
const quietly = (zone, msg, ...rest) => getBroadcast()?.(zone, msg?._movement ? { ...msg, message: '' } : msg, ...rest);
export const send = (npc, to) => { if (npc.zone_id !== to && world.zones.get(to)) moveEntity(npc, to, quietly, query, { teleport: true }); };

// ── who can be picked up ─────────────────────────────────────────────────────────────────────────────
// Somebody with a home in this city, no job and no part in anything: nobody's shop shuts and nobody's quest stalls.
// (a patrol's own arrest, LOCK_UP_NPC, has its own rules and isn't held to these)
const NEVER = ['police', 'essential', 'animal', 'pet', 'set_aside', 'no_attack', 'no_shakedown', 'fearless', 'quest_giver', 'vendor', 'shop', 'shopkeeper',
  'studio_npc', 'cphl', 'tonight_guest', 'posted', 'post', 'stand', 'aa_crew', 'aa_engineer', 'charter_pilot', 'sky_rider', 'bouncer', 'stripper', 'consort', 'consort_house_of',
  'job_board_dispatcher', 'camera_droid', 'bookie', 'bank_teller', 'follows', 'roams', 'ice_crew', 'mule_counter', 'trust_flag', 'drug_buyer', 'chess_player', 'devoted_to'];
// a room says its region through the tile its building stands on
function regionOf(zoneId) {
  let z = getZone(zoneId);
  for (let i = 0; z && i < 6; i++) {
    if (z.flags?.region_id) return z.flags.region_id;
    z = getZone(z.parent_zone || getMap(z.map_id)?.parent_zone_id);
  }
  return null;
}
let inQuests = null;   // every NPC a quest names, read once
async function questNpcs() {
  if (inQuests) return inQuests;
  const { rows: q } = await query('SELECT objectives, rewards, meta, fail_on FROM quests');
  inQuests = new Set(JSON.stringify(q).match(/npc_[a-z0-9_]+/g) || []);
  return inQuests;
}
export function couldBeHeld(npc, quests) {
  const f = npc?.flags || {};
  return !!npc && npc.npc_type === 'npc' && !!npc.home_zone && !npc.work_zone_id && !npc.studio_zone_id && !npc.vendor_inventory?.length
    && !quests.has(npc.id) && !NEVER.some((k) => f[k]) && regionOf(npc.home_zone) === regionOf(BLOCK);
}
const freeNow = (npc) => !npc._dead && !npc._heldBy && !npc._escorting && !npc._charterHeld && !npc._aboard && !npc._combatTargetId && !npc.onFurniture && !npc.sittingOn
  && !isNpcAsleep(npc) && !isNpcAtWork(npc) && !isNpcScheduledNow(npc.id) && !(getZonePlayers(npc.zone_id) || []).length
  && !gatherHookSync('npc.lingering', { npc, zoneId: npc.zone_id }).length;

// ── putting somebody in ──────────────────────────────────────────────────────────────────────────────
// the emptiest cell, the lowest number of those; null when they're all full
function roomFor() {
  const cells = rows()?.cells || [];
  let best = null;
  for (const c of cells) { const n = inCell(c.cell).length; if (n < 2 && (!best || n < best.n)) best = { c, n }; }
  return best?.c || null;
}
export const wait = (ms) => new Promise((r) => { setTimeout(r, ms).unref?.(); });
export const face = (from, to) => [+(to[0] - from[0]).toFixed(2), +(to[1] - from[1]).toFixed(2)];
// Walk somebody along `path` (each [u, v]) and stand them at the end of it. How long it takes, in ms.
export function walk(npc, path, then = {}) {
  const len = pathLength(path), ms = len / T.WALK * 1000;
  stage.set(npc.id, { at: path[path.length - 1], posture: 'standing', on: null, ...then, walk: { path, len, ms, t0: Date.now() } });
  return ms;
}
// Stood where they are, doing something else: a clip that plays once says when it began (`clipT0`), so it's played from there.
export const doing = (npc, what) => { const { walk: _w, clip: _c, clipT0: _t, toss: _s, ...at } = stage.get(npc.id) || {}; stage.set(npc.id, { ...at, ...what }); };
function setDoor(cell, open) {
  if (ajar.has(cell.door) === open) return;
  if (open) ajar.add(cell.door); else ajar.delete(cell.door);
  emit('furniture.changed', { zoneId: BLOCK, id: cell.door });
  if (watched()) sendToZone(BLOCK, { type: 'audio_sfx_proc', tier: 'full', gain: 0.7, params: { action: 'door', surface: 'grate', state: open ? 'open' : 'close', intensity: 0.8, seed: (Math.random() * 0xffffffff) >>> 0 } });
}
export const say = (npc, line, zoneId = BLOCK) => sendToZone(zoneId, npcSay(npc, `"${line}"`));
export const tell = (message, zoneId = BLOCK) => sendToZone(zoneId, { type: 'zone_event', message, refresh: true });

function hold(npc, cell, charge) {
  if (npc.onFurniture) npc.onFurniture = null;
  if (npc.sittingOn) npc.sittingOn = null;
  npc.posture = 'standing';
  npc._heldBy = 'jail';
  npc._noAttack = 'There are bars in the way.';
  held.set(npc.id, { cell: cell.cell, why: charge.why, say: charge.say || [], until: Date.now() + between(T.STAY), act: null });
}
// The regulars, each in their own cell: put there as the world comes up, and again if one's ever been moved.
export function seatRegulars() {
  for (const c of rows()?.cells || []) {
    const npc = c.regular && world.npcs.get(c.regular.npc);
    if (!npc || npc._dead || held.has(npc.id)) continue;
    // what they come out with is their own chitchat: a line in quotes is said, anything else is something they do
    const chat = npc.chitchat || [];
    hold(npc, c, { why: c.regular.why, say: chat });
    Object.assign(held.get(npc.id), { until: Infinity, regular: c.regular });
    send(npc, BLOCK);
    settle(npc, c);
  }
}
// Everything we put on somebody, off again. `home` sends them back there.
function letGo(id, home = true) {
  held.delete(id); stage.delete(id);
  const npc = world.npcs.get(id);
  if (!npc) return;
  if (npc._heldBy === 'jail') npc._heldBy = null;
  npc._noAttack = null;
  npc.posture = 'standing';
  if (home && !npc._dead && (npc.zone_id === BLOCK || npc.zone_id === rows()?.from) && npc.home_zone) send(npc, npc.home_zone);
}

// An officer free to bring somebody down, taken off the desk for as long as the scene lasts. `any`: one off his shift will
// do, when the one on duty is busy.
export function takeOfficer({ any = false } = {}) {
  const o = [dutyOfficer(), ...(any ? spareOfficers() : [])].find((n) => n && !n._dead && !n._heldBy && !n._combatTargetId && n.zone_id !== BLOCK);
  if (!o) return null;
  o._heldBy = 'jail';
  if ((getZonePlayers(o.zone_id) || []).length) sendToZone(o.zone_id, { type: 'zone_event', message: `${o.name} picks up the keys and goes down to the cells.` });
  return o;
}
export function dismiss(o) { stage.delete(o.id); if (o._heldBy === 'jail') o._heldBy = null; try { afterDuty(quietly); } catch { /* the minute tick puts him back */ } }
function endScene(o) { if (o) dismiss(o); scene = null; }

// Somebody's arrested. `reason` is what for (one of CHARGES when it's left out). Returns the cell's number, or null
// when there's no room for them. The scene, when somebody's there to see it, plays on after this has returned.
export function lockUp(npc, { reason = null } = {}) {
  if (!npc || npc._dead || held.has(npc.id) || !rows() || visitors().length >= T.MOST) return null;
  const cell = roomFor();
  if (!cell) return null;
  const charge = reason ? { why: reason, say: CHARGES.find((c) => c.why === reason)?.say || [] } : pick(CHARGES);
  hold(npc, cell, charge);
  setNpcMood(npc, pick(['annoyed', 'sad', 'annoyed']), { i: 0.7, secs: 1800, force: true });
  // (while a player's own arrival is on, they wait in Holding, and are brought through after it)
  if (Date.now() < hush && watched() && getZone(rows().from)) {
    held.get(npc.id).waiting = true;
    send(npc, rows().from);
    afterHush().then(() => { const h = held.get(npc.id); if (h?.waiting) { h.waiting = false; bringIn(npc, cell); } });
  } else bringIn(npc, cell);
  return cell.cell;
}
const afterHush = async () => { while (Date.now() < hush) await wait(hush - Date.now() + 1500); };
function bringIn(npc, cell) {
  const officer = !scene && watched() ? takeOfficer() : null;
  if (officer) { scene = { npc: npc.id }; playIn(npc, officer, cell).catch((e) => console.error('[jail] lock-up:', e.message)).finally(() => { setDoor(cell, false); settle(npc, cell, inCell(cell.cell).some(([, q]) => q.act === 'bars') ? null : 'bars'); endScene(officer); redraw(); }); }
  else { send(npc, BLOCK); settle(npc, cell); if (watched()) tell(`${npc.name} is put in cell ${cell.cell}.`); redraw(); }
}
const still = (npc) => held.has(npc.id) && !npc._dead && npc.zone_id === BLOCK;

async function playIn(npc, o, cell) {
  const { way } = rows(), behind = [way[0][0] + 0.9, way[0][1]];
  if (way.length > 1 && (getZonePlayers(rows().from) || []).length) sendToZone(rows().from, { type: 'zone_event', message: `${o.name} comes down with ${npc.name} in cuffs and takes them through to the cells.` });
  const a = walk(npc, [...way, cell.out], { face: [-1, 0] }), b = walk(o, [behind, ...way, cell.post], { face: face(cell.post, cell.out) });
  send(npc, BLOCK); send(o, BLOCK);
  tell(`${o.name} walks ${npc.name} in from Holding in cuffs.`);
  redraw();
  await wait(Math.max(a, b) + 300);
  if (!still(npc)) return;
  setDoor(cell, true);
  tell(`${o.name} unlocks cell ${cell.cell} and slides the door back.`);
  say(o, pick(IN_LINES));
  await wait(1500);
  if (!still(npc)) return;
  const c = walk(npc, [cell.out, cell.in], { face: cell.face });
  redraw();
  await wait(c + 500);
  setDoor(cell, false);
  tell(`The door of cell ${cell.cell} slides shut and locks.`);
  await wait(900);
  // (whatever was on their boots is on the floor now)
  if (/drunk/.test(held.get(npc.id)?.why || '') && Math.random() < T.SICK_P) { stainZone(BLOCK, 'vomit'); tell(`${npc.name} leans on the bars and is sick on the gangway.`); }
  else stainZone(BLOCK, 'dirt');
  const d = walk(o, [cell.post, ...[...way].reverse()], { face: [1, 0] });
  redraw();
  await wait(d);
}

// Let out: the same the other way round.
function release(id) {
  const h = held.get(id), npc = world.npcs.get(id), cell = h && cellOf(h.cell);
  if (!npc || !cell || !still(npc)) { letGo(id); return; }
  const officer = !scene && watched() ? takeOfficer() : null;
  if (!officer) { const seen = watched(); letGo(id); if (seen) tell(`${npc.name} is let out of cell ${cell.cell}.`); redraw(); return; }
  scene = { npc: id };
  playOut(npc, officer, cell, h).catch((e) => console.error('[jail] release:', e.message)).finally(() => { setDoor(cell, false); letGo(id); endScene(officer); redraw(); });
}
async function playOut(npc, o, cell, h) {
  const { way } = rows(), back = [...way].reverse(), was = stage.get(npc.id);
  const a = walk(o, [...way, cell.post], { face: face(cell.post, cell.out) });
  send(o, BLOCK);
  tell(`${o.name} comes in from Holding, looking for a key.`);
  redraw();
  await wait(a + 300);
  if (!still(npc)) return;
  setDoor(cell, true);
  tell(`${o.name} slides back the door of cell ${cell.cell}.`);
  say(o, pick(OUT_LINES));
  const b = walk(npc, [h.act === 'bars' ? cell.bars : was?.on ? cell.front : cell.in, cell.in, cell.out], { face: [1, 0] });
  redraw();
  await wait(b + 1200);
  setDoor(cell, false);
  if (!still(npc)) return;
  tell(`${npc.name} leaves with ${o.name}.`);
  const c = walk(npc, [cell.out, ...back], { face: [1, 0] }), d = walk(o, [cell.post, ...back], { face: [1, 0] });
  redraw();
  await wait(Math.max(c, d));
}

// ── the round ────────────────────────────────────────────────────────────────────────────────────────
// A look into the wash block when there's somebody in it (grate.js), then along the row and back, a look into each cell (`lockup.round`: [{ at, face, cell? , slate? }]), a word with whoever's
// awake, and the slate brought up to date on the way out. A player's own arrival cuts it short.
async function playRound(o) {
  if (wash.watched() || wash.busy()) {
    await wash.lookIn(o);
    if (!watched()) return;   // (that was all there was to come down for)
  }
  const { way, round } = rows(), back = [...way].reverse(), rest = (ms) => wait(ms * T.K);
  let at = way[way.length - 1];
  const go = async (to, then, path = [at, to]) => { const ms = walk(o, path, then); at = to; redraw(); await wait(ms); };
  const first = round[0], start = walk(o, [...way, first.at], { face: first.face });
  send(o, BLOCK);
  tell(`${o.name} comes in from Holding and walks along the cells.`);
  redraw();
  await wait(start);
  at = first.at;
  // one stop to speak at: a cell with somebody in it, if there is one
  const manned = round.filter((s) => s.cell && inCell(s.cell).some(([, h]) => !h.waiting)), talkAt = pick(manned.length ? manned : round.filter((s) => s.cell));
  for (const s of round) {
    if (Date.now() < hush) break;
    if (at !== s.at) await go(s.at, { face: s.face });
    if (s.slate) {
      doing(o, { clip: 'write' });
      tell(`${o.name} rubs out some of the slate with his sleeve and chalks it in again.`);
      redraw();
      await rest(3600);
      continue;
    }
    doing(o, { clip: s === talkAt ? null : 'idleLook' });
    if (s === talkAt) {
      const foul = filthCount(BLOCK) >= 2, who = s.cell && inCell(s.cell).map(([id]) => world.npcs.get(id)).find((n) => n && !n._dead);
      say(o, pick(foul ? MESS_LINES : ROUND_LINES));
      if (foul) tell(`<span class="text-dim">${teachVerb('clean')} the floor to take time off your sentence.</span>`);
      redraw();
      await rest(foul ? 5200 : 2600);
      if (!foul && who && Date.now() >= hush) { saidAt = Date.now(); say(who, pick(ANSWERS)); await rest(2200); }
    } else { redraw(); await rest(1100); }
  }
  const end = walk(o, [at, ...back], { face: [1, 0] });
  redraw();
  await wait(end);
  // (somebody who started on the grate behind his back hasn't got away with it yet)
  if (wash.busy() && wash.watched()) { redraw(); await wash.lookIn(o, { after: true }); }
}
function sendRound(now) {
  const o = rows()?.round?.length ? takeOfficer() : null;
  roundAt = now + between(T.ROUND);
  if (!o) return false;
  scene = { round: true };
  playRound(o).catch((e) => console.error('[jail] round:', e.message)).finally(() => { endScene(o); redraw(); });
  return true;
}
const anybody = () => watched() || wash.watched();
// The next round, no later than `ms` from now. With something else going on it waits for the next look round.
export function hurry(ms) {
  roundAt = Math.min(roundAt, Date.now() + ms);
  setTimeout(() => { if (!scene && anybody() && Date.now() >= Math.max(roundAt, hush)) sendRound(Date.now()); }, ms + 50).unref?.();
}

// ── the slate ────────────────────────────────────────────────────────────────────────────────────────
// Who's inside, by cell and then the players: [{ cell, name, charge, left }]. `left` is words, since a regular's is written
// up by hand ('?') and everybody else's is minutes. RAM only, so it can be asked for on every look.
export function roll(now = Date.now()) {
  const mins = (ms) => `${Math.max(1, Math.ceil(ms / MIN))} min`, out = [];
  for (const c of rows()?.cells || []) for (const [id, h] of inCell(c.cell)) {
    const npc = world.npcs.get(id);
    if (npc && !h.waiting) out.push({ cell: String(c.cell), name: npc.name, charge: h.regular?.charge || h.why, left: h.regular?.left || mins(h.until - now) });
  }
  for (const p of prisoners(now)) out.push({ cell: '-', name: p.name, charge: p.charge, left: p.left > 0 ? mins(p.left) : 'out' });
  return out;
}
// `room.boards` (sync)
export const slateBoard = (zoneId) => (zoneId === BLOCK && rows()?.slate ? { [rows().slate]: { roll: { head: ['IN CUSTODY', 'cell', 'name', 'in for', 'left'], rows: roll() } } } : undefined);
// sent again only when what's written on it is different
let chalked = '';
export function chalk() {
  const id = rows()?.slate;
  if (!id || !watched()) { chalked = ''; return; }
  const now = JSON.stringify(roll());
  if (now === chalked) return;
  chalked = now;
  emit('room.boardChanged', { zoneId: BLOCK, furnitureId: id });
}

// ── the floor ────────────────────────────────────────────────────────────────────────────────────────
// A patch every couple of minutes while a player's in there, up to a few: enough that there's always something to clean.
function dirty(now) {
  if (now < messAt) return;
  messAt = now + between(T.MESS);
  if (filthCount(BLOCK) < T.MESS_MOST) stainZone(BLOCK, 'dirt');
}

// ── doing time ───────────────────────────────────────────────────────────────────────────────────────
// Sat on the bottom bunk, lying down, or stood at the bars. The bottom bunk is the first one in's: nobody sits on it
// while somebody's lying there, and only one stands at the bars.
const ACTS = { sit: 0.45, lie: 0.25, bars: 0.3 };
export function actFor(npcId, night = false, r = Math.random()) {
  const h = held.get(npcId);
  if (!h) return null;
  const mates = inCell(h.cell), first = mates[0][0] === npcId, other = mates.find(([id]) => id !== npcId)?.[1].act;
  const can = Object.entries(ACTS).map(([k, w]) => [k, k === 'lie' && night ? w * 4 : w])
    .filter(([k]) => !(k === 'bars' && other === 'bars') && !(first && k === 'lie' && other === 'sit') && !(!first && k === 'sit' && other === 'lie'));
  let left = r * can.reduce((a, [, w]) => a + w, 0);
  for (const [k, w] of can) if ((left -= w) <= 0) return k;
  return can[can.length - 1][0];
}
const SAT = ['sitLean', 'sitClasp', 'sitRest', 'sitBack', 'sitFold'], LAID = ['lieBack', 'lieArm', 'lieSide'];
const placeOf = (cell, act) => (act === 'bars' ? { at: cell.bars, face: cell.face, posture: 'standing', on: null, clip: 'holdBars' }
  : { on: cell.bunk, posture: act === 'lie' ? 'lying' : 'sitting', clip: pick(act === 'lie' ? LAID : SAT) });
function settle(npc, cell, act = null) {
  const h = held.get(npc.id);
  if (!h || !cell) return;
  h.act = act || actFor(npc.id, isNight());
  stage.set(npc.id, placeOf(cell, h.act));
}
const isNight = () => { const h = getGameHour(); return h >= 22 || h < 6; };
// Up off the bunk to the bars, or back to it: a few steps, then whatever it is.
function change(npc, cell, h) {
  const to = actFor(npc.id, isNight());
  if (!to || to === h.act) return false;
  const from = h.act === 'bars' ? cell.bars : cell.front;
  if (to !== 'bars' && h.act !== 'bars') { settle(npc, cell, to); return true; }
  h.act = to;
  const ms = walk(npc, [from, to === 'bars' ? cell.bars : cell.front], to === 'bars' ? placeOf(cell, 'bars') : { face: cell.face });
  setTimeout(() => { if (held.get(npc.id) === h && h.act === to && scene?.npc !== npc.id) { stage.set(npc.id, placeOf(cell, to)); redraw(); } }, ms + 150).unref?.();
  return true;
}

// ── the look round, every 30 s while anybody's playing ───────────────────────────────────────────────
export async function look(now = Date.now()) {
  if (!rows()) return;
  // somebody gone from under us (moved by a dev, dead, their row reloaded)
  for (const [id, h] of [...held]) {
    const npc = world.npcs.get(id);
    if (scene?.npc === id || h.waiting) continue;
    if (!npc || npc._dead || npc.zone_id !== BLOCK) { letGo(id, false); continue; }
    npc._heldBy = 'jail'; npc._noAttack ||= 'There are bars in the way.';
  }
  seatRegulars();
  if (!scene && now >= hush) {
    const due = [...held].find(([, h]) => now >= h.until);
    if (due) release(due[0]);
    else if (now >= nextAt) {
      nextAt = now + between(watched() ? T.EVERY_SEEN : T.EVERY);
      await arrest();
    } else if (anybody() && now >= roundAt) sendRound(now);
  }
  if (!watched()) return;
  dirty(now);
  chalk();
  let moved = false;
  for (const [id, h] of held) {
    if (scene?.npc === id || h.waiting || Math.random() >= T.CHANGE_P) continue;
    if (change(world.npcs.get(id), cellOf(h.cell), h)) moved = true;
  }
  if (moved) redraw();
  if (!scene && held.size && now >= hush && now - saidAt > T.SAY_GAP && Math.random() < T.SAY_P * held.size) {
    saidAt = now;
    const [id, h] = pick([...held]), npc = world.npcs.get(id);
    const line = pick(h.regular ? h.say.length ? h.say : MUTTERS : h.say.length && Math.random() < 0.5 ? h.say : MUTTERS);
    // (a regular's lines are written as an NPC's chitchat is: said in quotes, or something they do)
    if (h.regular && line && !line.startsWith('"')) tell(`${npc.name} ${line}`);
    else say(npc, line.replace(/^"|"$/g, ''));
  }
}
// Somebody in a cell asks the new one something, if there's anybody in to ask.
export function heckle(lines) {
  const there = [...held.keys()].map((id) => world.npcs.get(id)).filter((n) => n && !n._dead && n.zone_id === BLOCK && !isNpcAsleep(n));
  if (!there.length || scene) return false;
  saidAt = Date.now();
  say(pick(there), pick(lines));
  return true;
}
// One more in: somebody at random out of everybody who could be. A full lock-up lets the longest in go first.
async function arrest() {
  const now = visitors();
  if (now.length >= T.MOST || !roomFor()) { if (now.length) release(now[0][0]); return; }
  const quests = await questNpcs().catch(() => null);
  if (!quests) return;
  const could = [...world.npcs.values()].filter((n) => couldBeHeld(n, quests) && freeNow(n));
  if (could.length) lockUp(pick(could));
}
schedule('30s', () => look());

// a player just come in needn't wait long to see somebody brought down
on('zone.entered', ({ actor, zone }) => {
  if (!actor?.id || (zone !== BLOCK && zone !== wash.zone?.())) return;
  const now = Date.now();
  if (zone === BLOCK) nextAt = Math.min(nextAt, now + between(T.SOON));
  if (roundAt <= now) roundAt = now + between(T.ROUND_SOON);
});

// Anybody else's arrest (plugins/patrol): `{ npcId, reason }`. `{ ok: false }` when the cells are full.
registerAction({
  type: 'LOCK_UP_NPC',
  validate: ({ params }) => (world.npcs.get(params?.npcId) ? null : 'LOCK_UP_NPC: no such person.'),
  handler: async ({ params }) => { const cell = lockUp(world.npcs.get(params.npcId), { reason: params.reason }); return { type: 'lock_up_npc', ok: cell != null, cell }; },
});

// ── what the room shows and says ─────────────────────────────────────────────────────────────────────
// `room.npcStage` (sync): where somebody of ours is. A walk is sent as what's left of it, so whoever opens the room
// half-way through sees it from there.
export function npcStage(npc, zoneId, now = Date.now()) {
  const s = stage.get(npc?.id);
  if (!s || (s.zone || BLOCK) !== zoneId) return undefined;
  const { walk: w, clipT0, zone: _z, ...there } = s;
  if (clipT0) there.clipAge = Math.max(0, now - clipT0);   // how far through a clip that plays once they are, as of now
  if (!w || now >= w.t0 + w.ms) return there;
  const q = pathAt(w.path, Math.max(0, now - w.t0) / w.ms * w.len);
  return { posture: 'standing', on: null, at: q.at.map((x) => +x.toFixed(2)), ...(there.face ? { face: there.face } : {}), route: { path: [q.at, ...w.path.slice(q.leg)], ms: Math.round(w.t0 + w.ms - now) } };
}
// `room.pieceState` (sync): the doors standing back
export function pieceState(zoneId) {
  return zoneId === BLOCK && ajar.size ? Object.fromEntries([...ajar].map((id) => [id, { ajar: true }])) : undefined;
}
// `zone.describeRoom`: who's in which cell, and what for
export function describeCells(zone) {
  const cells = zone?.id === BLOCK ? rows()?.cells : null;
  if (!cells) return undefined;
  const full = [], empty = [];
  for (const c of cells) {
    const who = inCell(c.cell).filter(([id]) => world.npcs.get(id)?.zone_id === BLOCK && scene?.npc !== id);
    if (who.length) full.push(`Cell ${c.cell}: ${who.map(([id, h]) => `${world.npcs.get(id).name}, in for ${h.why}`).join('; ')}.`);
    else empty.push(c.cell);
  }
  if (!full.length) return '<span class="text-dim">Nobody is in the locked cells.</span>';
  return `<span class="text-dim">${full.join(' ')}</span>`;
}

export const _test = { held, stage, ajar, roomFor, visitors, arrest, playRound, sendRound, dirty, ROUND_LINES, MESS_LINES, ANSWERS, regionOf, questNpcs, letGo, release, freeNow, CHARGES, MUTTERS, IN_LINES, OUT_LINES,
  get nextAt() { return nextAt; }, set nextAt(v) { nextAt = v; }, get scene() { return scene; }, get roundAt() { return roundAt; }, set roundAt(v) { roundAt = v; }, get messAt() { return messAt; }, set messAt(v) { messAt = v; }, set hush(v) { hush = v; }, occupants: () => getZoneNpcs(BLOCK).map((n) => n.id) };
