// Jail — get downed while WANTED and the resurrection grid reroutes you: an open
// file outranks the civic queue, so your pattern is pulled off the clone facility
// mid-print and finished in Precinct 9's own custodial vat
// (furn_precinct_clone_vat, at the end of the cell block). You come up in custody, gear
// confiscated, and do
// 1 base-minute per wanted star, scaled up by the world clock (so at 3× a 5★
// stretch is 15 real minutes). A guard then walks you out to the lobby and hands
// back your legal property; contraband (weapons/drugs/hacking decks) is logged to
// a shared police evidence locker and never returned. The cell door is an
// unhackable detention lock that stays engaged and reads your record instead of a
// key: no wanted stars and no sentence left to serve and it opens for you,
// otherwise it doesn't. Leaving the block any other way is a jailbreak (heat comes
// back) and forfeits everything the police were holding.
//
// Integration seams (no engine coupling beyond the hook):
//   - engine `player.respawnZone` hook: diverts respawn to the cell + skips the
//     lootable corpse (gameLoop.handlePlayerDeath), while inventory is intact so
//     we can confiscate rather than drop.
//   - `zone.entered` event: leaving the cell any other way = escape.
//   - actions: TELEPORT (release), WANTED_RAISE (surveillance, on jailbreak).
// See docs/systems-jail.md.

import { randomUUID } from 'crypto';
import { query } from '../../server/models/db.js';
import { world, getZone, getLivePlayer, getMinimapData, getDoorById, getZoneDoors, setDoorCache, getZoneFurniture } from '../../server/engine/world.js';
import { resolveInventoryItem } from '../../server/engine/inventory.js';
import { getItem } from '../../server/engine/items-cache.js';
import { hasTag } from '../../server/engine/tags.js';
import { getFlag, setFlag, setFlagById, registerConditionShape } from '../../server/engine/flags.js';
import { skillCheck, effectiveSkill, awardSkillUse } from '../../server/engine/skills.js';
import { on, emit } from '../../server/engine/events.js';
import { dispatchAction, registerAction } from '../../server/engine/actions.js';
import { registerLockType } from '../../server/engine/locks.js';
import { getBroadcast, sendToPlayer } from '../../server/engine/messaging.js';
import { describeZone } from '../../server/engine/commands/describe.js';
import { recomputeEquipped } from '../../server/engine/commands/inventory.js';
import { moveEntity } from '../../server/engine/ai-behaviour.js';
import { getEnvironmentState } from '../../server/engine/environment.js';
import { schedule } from '../../server/engine/scheduler.js';
import { gameMsToReal, realMsToGame, getTimeScale } from '../../server/engine/gametime.js';
import { getTunable } from '../../server/engine/tunables.js';
import { equipStarterOutfit } from '../../server/engine/gameLoop.js';
import { initLockup, npcStage, pieceState, describeCells, seatRegulars, roll, slateBoard, chalk } from './lockup.js';
import { initArrival, arrive, vatFree } from './arrival.js';
import { initScratches, cmdScratch, readWall, wallBoards, describeWall } from './scratches.js';
import { GRATE_TUNE, initGrate, cmdUnscrew, cmdCrawl, drainAlarm, washZone, washWatched, washBusy, lookIn, grateState, grateActs, describeGrate, describeDrain, atTheGrate } from './grate.js';

// Global scalar on booking fines AND jail time. Default 6 (penalties are 6× the old
// baseline); dev-editable in the Crime panel via the `crime_penalty_multiplier` tunable.
const penaltyMult = () => Math.max(0, Number(getTunable('crime_penalty_multiplier', 6)) || 6);

const CELL_ZONE = 'zone_mq_precinct_block';     // the cell block you wake in
const HOLDING_ZONE = 'zone_mq_precinct_holding'; // the foot of the stair, on this side of the one locked door
const RELEASE_ZONE = 'zone_mq_precinct_lobby';  // where the guard walks you out to
const BUNK_ZONE = 'zone_mq_precinct_bullpen';   // where off-shift officers wait (their desks)
const PRISON_JUMPSUIT = 'item_prison_jumpsuit'; // issued at booking (torso+legs, via its `covers` tag)
const MINUTE = 60 * 1000;
const EVIDENCE_CAP = 50;                         // max rows in the shared locker
const PURGE_MS = 3 * 24 * 60 * 60 * 1000;        // wipe evidence older than 3 days
const FINE_PER_HALF_STAR = 50;                   // ₵ booking fine per half wanted-star
const TAB_MOST = 200;                            // ₵ that can be bought onto the fine in one stay (BUY_ON_FINE)
const PATCH_OFF = MINUTE;                        // base time off for each patch of floor cleaned
const CAUGHT_ADDS = MINUTE;                      // base time on top for being found at the grate, a star's worth
const TIME_OFF_SHARE = 3;                        // and the most, as one part in this many of the whole sentence
// What booking puts on somebody besides the jumpsuit (equipStarterOutfit): the desk's, so it stays behind
const ISSUED = ['item_underwear_male', 'item_underwear_female_top', 'item_underwear_female_bottom', 'item_basic_shoes'];

// ── Conceal / search tuning ──────────────────────────────────────────────────
// Contraband can be hidden from a search two ways: proactively (`conceal <item>`,
// a Deception stash that the scanner then rolls against) or reactively (a live
// scan-sweep palm the instant you're searched). Both mark the inventory row's
// custom_data.concealed; confiscate() honors it.
const SCAN_DIFFICULTY = 6;        // Deception target the scanner sets for a *proactively* stashed item
const PALM_MAX_WEIGHT = 3;        // only small contraband can be palmed/stashed (no rifles up a sleeve)
const CONCEAL_DIFFICULTY = 5;     // Deception target for the proactive `conceal` stash
const CONCEAL_TIMEOUT_MS = 20000; // if the palm minigame never resolves, book anyway (everything given up)

// A contraband item small enough to slip up a sleeve or into a waistband.
function isPalmable(tags, weight) {
  return isContraband(null, tags || {}) && (Number(weight) || 0) <= PALM_MAX_WEIGHT;
}

// Duty roster, in shift order: officer[0] works 00:00–08:00, [1] 08:00–16:00,
// [2] 16:00–24:00 (game time runs 1:1 with real time, so a shift = 8 real hours).
// Kohl is the pre-existing detention officer; the other two are content/npcs
// files like him. Off-duty officers wait in the bullpen.
const OFFICERS = ['npc_precinct_guard', 'npc_precinct_officer_2', 'npc_precinct_officer_3'];

// Lines the on-duty officer says as they walk you out at the end of your stretch.
const RELEASE_LINES = [
  `"Time's served. Try to make it a week this time."`,
  `"Sobered up? Good. The door's that way: don't make me see you again."`,
  `"You're free to go. Your file says otherwise, but that's tomorrow's problem."`,
  `"Up. Out. Sign for your things at the desk and stay off the cameras."`,
  `"Congratulations, you're rehabilitated. Statistically, for about six hours."`,
  `"On your feet. The city's forgotten you already: do it a favor and stay forgotten."`,
];

const timers = new Map();       // playerId -> release setTimeout handle
const releasing = new Set();    // playerIds mid-release (suppress escape detection)

// ── Prisoner roster: a NEGATIVE cache for the escape check ───────────────────
// The escape detector runs on zone.entered — i.e. on every step every player
// takes — and used to ask Postgres "is this player doing time?" every single
// time, to hear "no" for essentially everyone forever. That's a remote round
// trip on the hottest path in the game (docs/architecture.md → Read Tiers).
//
// Absence from the roster is trusted (skip the query); presence only means
// "maybe, go ask" for the escape check. That asymmetry is what makes it safe
// even if a DELETE is missed: a stale positive costs one query and then
// self-corrects. Only a missed INSERT could cause a wrong answer, and the sole
// INSERT is in booking below.
//
// The roster is also what the minute tick counts the HUD down from, so it holds
// playerId -> { releaseAt (epoch ms), stars, handle, charge, off, tab } and is read
// once at boot, never again. The slate in the block is written from it too. Every writer keeps it current: booking sets it, release / escape /
// pardon clear it (all through release() or escape()), and the two writers
// outside this plugin (reincarnatePlayer and purgePlayers, which DELETE the row
// in their wipe lists) emit `player.wiped`, handled below.
const imprisoned = new Map();
let rosterReady = false;        // until boot seeds it, fall back to querying

// `off` is the ms of time off already given and `tab` what's been bought onto the fine (RAM only: a restart forgives it)
function markImprisoned(playerId, releaseAt, stars, { handle = null, charge = null, off = 0 } = {}) {
  imprisoned.set(playerId, { releaseAt: new Date(releaseAt).getTime(), stars: Number(stars) || 0, handle, charge, off: Number(off) || 0, tab: 0 });
}
function markFreed(playerId) { if (imprisoned.delete(playerId)) chalk(); }
function reseedRoster(rows) {
  imprisoned.clear();
  for (const r of rows) markImprisoned(r.player_id, r.release_at, r.stars, { handle: r.handle, charge: r.charge, off: r.time_off_ms });
  rosterReady = true;
}
// Everybody doing time, for the slate, soonest out first. A long sheet is its first charge and a count.
function onTheRoll(now = Date.now()) {
  return [...imprisoned].map(([id, r]) => {
    const all = String(r.charge || 'outstanding warrants').split(', ');
    return { name: r.handle || getLivePlayer(id)?.handle || 'unnamed', charge: all[0] + (all.length > 1 ? ` +${all.length - 1}` : ''), left: r.releaseAt - now };
  }).sort((a, b) => a.left - b.left);
}

// ── Confiscation ─────────────────────────────────────────────────────────────
// An item is contraband if it's a weapon, a drug, or a hacking deck. Quest items
// are never taken (they'd soft-lock a quest — same carve-out spawnPlayerCorpse makes).
// Gated on the `hack_device` capability tag (see tagCatalog.js), not a specific id.
function isContraband(itemId, tags) {
  return ('weapon' in tags) || ('drug' in tags) || ('hack_device' in tags) || ('contraband' in tags);
}

// Bag confiscated contraband into the shared evidence locker, then evict the
// oldest rows past the 50-item cap.
async function lockUp(items, handle) {
  if (items.length) {
    const params = [];
    const rows = items.map((it) => {
      const b = params.length;
      params.push(randomUUID(), it.item_id, it.quantity, it.condition, JSON.stringify(it.custom_data || {}), handle || null);
      return `($${b + 1},$${b + 2},$${b + 3},$${b + 4},$${b + 5},$${b + 6})`;
    });
    await query(
      `INSERT INTO police_evidence (id, item_id, quantity, condition, custom_data, source_handle)
       VALUES ${rows.join(',')}`,
      params
    );
    noteEvidenceAdded();   // the purge's clock (see purgeEvidence)
    await query(
      `DELETE FROM police_evidence WHERE id IN (
         SELECT id FROM police_evidence ORDER BY created_at DESC OFFSET $1)`,
      [EVIDENCE_CAP]
    );
  }
}

// Strip everything off the player: contraband → evidence, the rest → held snapshot
// (returned on release). Concealed contraband gets a shot at slipping through —
// a live palm (custom_data.concealed.palmed) is a guaranteed keep this search; a
// proactive stash rolls Deception vs the scanner. Survivors stay on the player,
// hidden. Runs while inventory is still intact (respawn hook or a live arrest).
// `actor` (a live player) is needed only to roll a proactive stash; when absent
// (the regress harness passes a synthetic id) concealment simply can't hide.
async function confiscate(playerId, handle, actor = null) {
  const { rows } = await query(
    `SELECT pi.id AS inv_id, pi.item_id, pi.quantity, pi.condition, pi.is_equipped, pi.slot, pi.layer,
            pi.custom_data, pi.container_id, i.tags
       FROM player_inventory pi JOIN items i ON i.id = pi.item_id
      WHERE pi.player_id = $1`,
    [playerId]
  );
  const held = [], contraband = [], survivedIds = [];
  const who = actor || getLivePlayer(playerId);
  for (const r of rows) {
    const tags = r.tags || {};
    if (tags.quest_item === true) continue;   // stays on the player
    const cd = r.custom_data || {};
    if (cd.packaged) { survivedIds.push(r.inv_id); continue; }   // sealed climate crate — tamper-proof, survives the search
    const con = isContraband(r.item_id, tags);
    if (con && cd.concealed && who) {
      let keep = cd.concealed.palmed === true;                       // a clean live palm always holds
      if (!keep) { const chk = await skillCheck(who, 'deception', SCAN_DIFFICULTY); keep = chk.success; }
      if (keep) { survivedIds.push(r.inv_id); continue; }            // slipped through — stays on the player
    }
    const snap = {
      id: r.inv_id, item_id: r.item_id, quantity: r.quantity, condition: r.condition,
      is_equipped: r.is_equipped, slot: r.slot, layer: r.layer,
      custom_data: cd, container_id: r.container_id,
    };
    (con ? contraband : held).push(snap);
  }
  // Remove all non-quest items EXCEPT any that beat the search (quest items untouched).
  await query(
    `DELETE FROM player_inventory pi USING items i
      WHERE i.id = pi.item_id AND pi.player_id = $1
        AND NOT (i.tags @> '{"quest_item":true}')
        AND pi.id <> ALL($2::text[])`,
    [playerId, survivedIds]
  );
  // whatever's left was in a bag the desk has now: into their hands, or it'd be inside something they haven't got
  await query('UPDATE player_inventory SET container_id = NULL WHERE player_id = $1 AND container_id IS NOT NULL', [playerId]);
  await lockUp(contraband, handle);
  return held;
}

// Issue the prison jumpsuit, with underwear and shoes, and put it on. Worn on the
// torso; its `covers` tag (see items) fills the legs from the same single garment.
// The jumpsuit is kept at release: restoreHeld() takes the rest of the issue back and
// leaves the garb in the inventory, unequipped. Skips whatever's already on, so it's safe
// to ask for twice, and recomputes what the room draws them in.
const dressInGarb = (player) => equipStarterOutfit(player.id, player.biological_sex || 'male', { suit: PRISON_JUMPSUIT });
// What a player's carrying went in or out from under them, by row: let everything
// that remembers it forget (their weapon, their load, a scanner's reading).
const pocketsChanged = (player) => { if (player) emit('inventory.changed', { actor: player }); };

// Take back what booking issued and restore the held snapshot. Everything else they
// have on them is theirs and stays: the jumpsuit (Precinct 9 doesn't want it back),
// a quest item, whatever beat the search, and anything they got hold of inside. It's
// all unequipped on the way out so it can't fight the restored clothes for a slot:
// you walk out in your own gear, carrying the garb.
async function restoreHeld(playerId, held) {
  const items = Array.isArray(held) ? held : [];
  await query('DELETE FROM player_inventory WHERE player_id = $1 AND item_id = ANY($2::text[])', [playerId, ISSUED]);
  await query('UPDATE player_inventory SET is_equipped = 0, slot = NULL WHERE player_id = $1 AND is_equipped = 1', [playerId]);
  if (!items.length) return;
  const params = [];
  const rows = items.map((it) => {
    const b = params.length;
    // under the id it had, so what was in a bag is still in it (a sheet from before ids were kept has none)
    params.push(it.id || randomUUID(), playerId, it.item_id, it.quantity ?? 1, it.condition ?? 1.0,
      it.is_equipped ?? 0, it.slot ?? null, it.layer ?? 1,
      JSON.stringify(it.custom_data || {}), it.container_id ?? null);
    return `(${Array.from({ length: 10 }, (_, i) => `$${b + i + 1}`).join(',')})`;
  });
  await query(
    `INSERT INTO player_inventory
       (id, player_id, item_id, quantity, condition, is_equipped, slot, layer, custom_data, container_id)
     VALUES ${rows.join(',')}`,
    params
  );
}

// ── Timers ───────────────────────────────────────────────────────────────────
function clearTimer(playerId) {
  const t = timers.get(playerId);
  if (t) { clearTimeout(t); timers.delete(playerId); }
}
function scheduleRelease(playerId, ms) {
  clearTimer(playerId);
  timers.set(playerId, setTimeout(() => {
    timers.delete(playerId);
    release(playerId).catch(e => console.error('[jail] release error:', e.message));
  }, Math.max(0, ms)));
}

// ── Duty roster / shifts ─────────────────────────────────────────────────────
// The officer on duty right now, by the in-game hour (three 8-hour shifts).
function onDutyOfficerId() {
  const hour = getEnvironmentState().hour ?? 0;   // 0–23
  return OFFICERS[Math.floor(hour / 8) % OFFICERS.length];
}

// Keep exactly the on-duty officer in the lobby and the rest in the bunk room.
// Idempotent — moveEntity no-ops (and stays silent) when an officer is already
// in place, so this is cheap to run every minute and safe against boot ordering.
function syncShift(bc = getBroadcast()) {
  if (typeof bc !== 'function') return;   // broadcast not wired yet (or headless test harness)
  const dutyId = onDutyOfficerId();
  for (const id of OFFICERS) {
    const npc = world.npcs.get(id);
    if (!npc || npc._dead || npc._heldBy) continue;   // (`_heldBy`: down in the cells with somebody, lockup.js)
    const dest = id === dutyId ? RELEASE_ZONE : BUNK_ZONE;
    if (npc.zone_id !== dest) moveEntity(npc, dest, bc, query, { teleport: true });   // shift swap, not a walk
  }
}

// ── Booking (shared by the down-and-out respawn hook AND a live non-lethal arrest) ─
// Books the player into Precinct 9: fine, confiscation, sentence, release timer,
// booking popup. `teleport:false` (the death path) just returns {zone,message} for
// the engine to respawn them; `teleport:true` (a cop apprehending you at ≤3.5★, no
// death) walks them to the cell itself and clears their street heat (no player.death
// fires to do it). Returns { booked, zone, message }.
async function bookIntoCell(player, { teleport = false } = {}) {
  const current = parseFloat(await getFlag('player', 'wanted', player) || '0') || 0;
  // Book on the PEAK heat of this spree, not the current (possibly decayed) level:
  // run 5★ and whittle it down to ½★ and you're still charged for the full 5★.
  let wanted = current;
  try {
    const r = await dispatchAction({ type: 'WANTED_PEAK', actor: player });
    if (typeof r?.peak === 'number') wanted = Math.max(wanted, r.peak);
  } catch { /* surveillance not loaded — fall back to the current flag */ }
  const stars = Math.floor(wanted);
  if (stars < 1) return { booked: false };  // clean → normal respawn / no arrest

  // Booking fine — ₵50 per half wanted-star, collected on RELEASE. The desk empties
  // your pockets now: all on-hand cash is held (with your gear) and returned at
  // release minus the fine. A fine bigger than what you were carrying leaves you
  // owing (debt allowed). Escaping forfeits the held cash along with the gear.
  const mult = penaltyMult();
  const halfStars = Math.round(wanted / 0.5);
  const fine = Math.round(halfStars * FINE_PER_HALF_STAR * mult);
  const cap = await query('SELECT credits FROM players WHERE id = $1', [player.id]).catch(() => null);
  const heldCredits = cap?.rows[0]?.credits ?? player.credits ?? 0;
  await query('UPDATE players SET credits = 0 WHERE id = $1', [player.id]).catch(() => {});
  player.credits = 0;
  sendToPlayer(player.id, { type: 'player_update', credits: 0 });   // (the cash in the header goes with it)

  // Rap sheet for the booking record — read now, while surveillance still holds it.
  let charges = [];
  try {
    const r = await dispatchAction({ type: 'WANTED_CHARGES', actor: player });
    if (Array.isArray(r?.charges)) charges = r.charges;
  } catch { /* surveillance not loaded — fall back below */ }
  const charge = charges.length ? charges.join(', ') : 'multiple outstanding warrants';

  // Everything the cops take (contraband → evidence, the rest held for release).
  const confiscated = (await query(
    `SELECT COUNT(*)::int AS n FROM player_inventory pi JOIN items i ON i.id = pi.item_id
      WHERE pi.player_id = $1 AND NOT (i.tags @> '{"quest_item":true}')`,
    [player.id]
  ).catch(() => ({ rows: [{ n: 0 }] }))).rows[0].n;

  const held = await confiscate(player.id, player.handle, player);
  pocketsChanged(player);
  // stripped and re-clothed in a Precinct 9 jumpsuit. Out of the vat, that waits until it's thrown to them (arrival.js).
  if (teleport) await dressInGarb(player);
  else player._vatDressing = true;   // (nothing on, and nobody's charged for it)
  // Sentence is stars base-minutes, scaled UP by the game-speed knob so a faster
  // world clock means a proportionally longer lockout (at 3× a 5★ stretch is 15
  // real minutes). release_at + the release timer both use this real duration.
  const ms = realMsToGame(stars * MINUTE * mult);
  const booked = await query(
    `INSERT INTO jail_prisoners (player_id, cell_zone, release_zone, release_at, stars, held_items, held_credits, fine, charge)
     VALUES ($1,$2,$3, NOW() + ($4 || ' milliseconds')::interval, $5,$6,$7,$8,$9)
     ON CONFLICT (player_id) DO UPDATE SET
       cell_zone=$2, release_zone=$3, release_at=NOW() + ($4 || ' milliseconds')::interval,
       stars=$5, held_items=$6, held_credits=$7, fine=$8, charge=$9, time_off_ms=0, created_at=NOW()
     RETURNING release_at`,
    [player.id, CELL_ZONE, RELEASE_ZONE, String(ms), stars, JSON.stringify(held), heldCredits, fine, charge]
  );
  // The one INSERT, and the roster's only hard requirement. The deadline is the
  // database's own, so the HUD counts down to the same instant release_at holds.
  markImprisoned(player.id, booked.rows[0]?.release_at ?? Date.now() + ms, stars, { handle: player.handle, charge });
  chalk();
  // Jail's half of the permanent record (surveillance keeps the priors tally).
  // `jail_prisoners` is the CURRENT stint only — the row is deleted on release —
  // so a lifetime count of collars has to be kept somewhere that outlives it.
  await setFlag('player', 'crime_arrests', (Number(await getFlag('player', 'crime_arrests', player).catch(() => 0)) || 0) + 1, player)
    .catch(() => {});
  scheduleRelease(player.id, ms);
  // Engage the detention lock behind the new prisoner. The door ships locked in
  // content and re-locks here on every booking, so an admin poking at it can't
  // leave the next stretch servable by walking out.
  await secureCellDoor().catch(() => {});

  // Label the sentence in the real minutes actually served (base stars × the
  // world-clock scale), so the desk sergeant and booking notice don't undersell it.
  const realMins = Math.max(1, Math.round(stars * mult * getTimeScale()));
  const mins = realMins === 1 ? '1 minute' : `${realMins} minutes`;
  // Keep the wanted HUD showing your stars (it decays over the sentence via the
  // minute tick). Deferred so it lands after any HUD-zeroing (death, or
  // WANTED_CLEAR below). The booking record comes with the officer (arrival.js).
  setTimeout(() => { if (imprisoned.has(player.id)) sendToPlayer(player.id, { type: 'wanted_level', stars }); }, 700);
  const info = { mins, vat: !teleport && vatFree(), notice: () => sendToPlayer(player.id, { type: 'arrest_notice', charge, stars, sentence: mins, confiscated, fine, held: heldCredits }) };

  const message = teleport
    ? `<span class="clone-vat-message">The cuffs bite in and a knee folds you down, then a counter upstairs where they take everything you had on you, and then the stairs. You're stood in Precinct 9's cell block in an orange jumpsuit. Anything the law calls contraband has gone to evidence, and you won't be seeing that again.</span>`
    : info.vat ? `<span class="clone-vat-message">The dark takes you, and the grid catches you, but the print never reaches the civic hall. An open file outranks the queue: your pattern is pulled mid-print and finished in Precinct 9's custodial vat. You come to under warm fluid, behind glass, looking down a row of barred cells. Everything you had on you is at the desk upstairs. Anything the law calls contraband has gone to evidence, and you won't be seeing that again.</span>`
    : `<span class="clone-vat-message">The dark takes you, and the grid catches you, but the print never reaches the civic hall. An open file outranks the queue, and Precinct 9 has a vat of its own. By the time you're properly awake somebody has pulled you out of it, put you in an orange jumpsuit and stood you against the wall of the cell block, because there's another one going in. Everything you had on you is at the desk upstairs.</span>`;

  if (teleport) {
    // No death occurred, so nothing has moved them or cleared their heat — do both.
    const bc = getBroadcast();
    await dispatchAction({ type: 'TELEPORT', actor: player, params: { zone_id: CELL_ZONE }, context: { broadcast: bc } });
    const zone = getZone(CELL_ZONE);
    if (zone) sendToPlayer(player.id, { type: 'move', message: await describeZone(zone, player), zone: CELL_ZONE, minimap: getMinimapData(CELL_ZONE, 8, player) });
    try { await dispatchAction({ type: 'WANTED_CLEAR', actor: player }); } catch { /* surveillance not loaded */ }
    sendToPlayer(player.id, { type: 'output', message });
    arrive(player, info);
  }
  return { booked: true, zone: CELL_ZONE, message, info };
}

// ── Jailing (the respawn hook) ───────────────────────────────────────────────
async function onRespawnZone(player, killer) {
  // A lawless zone (the Reach, the wastes, the slags) is a haven — no precinct hauls
  // you off for going down here, however wanted you are elsewhere. The cops don't come
  // to a no-cop zone to book a corpse; you clone-vat back like any clean death.
  if (getZone(player.current_zone)?.flags?.lawless) return undefined;
  const r = await bookIntoCell(player, { teleport: false });
  if (!r.booked) return undefined;   // clean death → normal clone-vat respawn
  // `custody: true` is what suppresses the lootable corpse in handlePlayerDeath.
  // It is an explicit opt-in rather than a side effect of returning an override,
  // because the OTHER override in the game (the Ascendant cortical restore)
  // deliberately leaves a body. We took the gear off them ourselves, upstairs in
  // bookIntoCell, so there is genuinely nothing on the floor here.
  // `skipOutfit`: they're dressed on the way out of the vat, not before (arrival.js).
  // `jailed` is ours, read back off the winning override once they've been moved.
  return { zone: r.zone, message: r.message, custody: true, skipOutfit: true, jailed: r.info };
}
// The engine has them in the block by now: play it. Another plugin's override can
// have beaten ours to where they went; they're still booked, so they're dressed and
// told where they are at once, with nobody to walk up to them.
async function comeRound({ player, override }) {
  const info = override?.jailed;
  if (!player || !info) return;
  if (!info.vat) { await dressInGarb(player); player._vatDressing = false; }
  await arrive(player, info);
}
on('player.death', (e) => { comeRound(e).catch((err) => console.error('[jail] arrival:', err.message)); });

// ── Conceal: hide contraband from a search ────────────────────────────────────
// Proactive `conceal <item>` stashes a small contraband item (Deception check →
// the scanner rolls against it later). Reactive: on a live arrest, any *open*
// palmable contraband triggers a scan-sweep minigame — palm what you can before
// the scanner passes; a fumbled palm is caught (contraband-possession charge +
// heat). The arrest can't finish until the palm resolves, so ARREST arms it and
// books on reply. Both paths mark custom_data.concealed, which confiscate() honors.
const GLYPH = (tags) => tags?.weapon ? '▮' : tags?.hack_device ? '◈' : tags?.drug ? '☣' : '✦';

// Open (not-yet-concealed) palmable contraband the player is carrying.
async function openPalmableContraband(playerId) {
  const rows = await resolveInventoryItem(playerId, { topLevel: false, all: true }).catch(() => []);
  const out = [];
  for (const r of rows) {
    const tags = r.tags || {};
    if ((r.custom_data || {}).concealed) continue;   // already hidden
    if (!isPalmable(tags, r.weight)) continue;
    out.push({ invId: r.inv_id, name: r.name, glyph: GLYPH(tags) });
  }
  return out;
}

// Merge a `concealed` marker into an inventory row's custom_data.
async function markConcealed(invId, data) {
  await query(
    `UPDATE player_inventory
        SET custom_data = COALESCE(custom_data,'{}'::jsonb) || jsonb_build_object('concealed', $2::jsonb)
      WHERE id = $1`,
    [invId, JSON.stringify(data)]
  );
}

// conceal <item> — proactively palm a small contraband item out of sight. A later
// search rolls Deception against it; a good stash beats the scanner.
async function cmdConceal(args, raw, player) {
  const hint = args.join(' ').trim();
  const rows = await resolveInventoryItem(player, { name: hint || undefined, topLevel: false, all: true });
  const cand = rows.find(r => isPalmable(r.tags, r.weight) && !((r.custom_data || {}).concealed));
  if (!cand) {
    return { type: 'error', message: hint
      ? `You can't palm a "${hint}": it's not small contraband, or it's already tucked away.`
      : "You've nothing small and illicit to conceal." };
  }
  const chk = await skillCheck(player, 'deception', CONCEAL_DIFFICULTY);
  await awardSkillUse(player.id, 'deception', chk.margin);
  await markConcealed(cand.inv_id, { quality: Math.max(1, 3 + chk.margin), palmed: false });
  const how = chk.success
    ? 'It vanishes into a fold of clothing: you barely feel it there.'
    : "It's hidden, but not well: a thorough pat-down would turn it up.";
  return { type: 'output', message: `You slip the ${cand.name} out of sight. ${how}` };
}

// ── Live palm minigame handshake ─────────────────────────────────────────────
const pendingConceal = new Map();   // playerId -> { nonce, items:Set(invId), maxPalm, timer }

function clearConceal(playerId) {
  const p = pendingConceal.get(playerId);
  if (p?.timer) clearTimeout(p.timer);
  pendingConceal.delete(playerId);
}

// Arm the scan-sweep for a live arrest; book once the client replies (or times out).
async function armConceal(player, open) {
  const dex = await effectiveSkill(player, 'deception');
  const cool = Number(player.stat_cool) || 0;
  const scanMs = Math.round(2500 + 350 * dex + 120 * cool);          // steadier hands ⇒ a slower sweep
  const maxPalm = Math.max(1, Math.min(open.length, 1 + Math.floor(dex / 3)));
  const nonce = randomUUID().slice(0, 8);
  const timer = setTimeout(() => finishArrest(player.id).catch(e => console.error('[jail] conceal timeout:', e.message)), CONCEAL_TIMEOUT_MS);
  pendingConceal.set(player.id, { nonce, items: new Set(open.map(o => o.invId)), maxPalm, timer });
  sendToPlayer(player.id, {
    type: 'conceal_search', nonce, scanMs, maxPalm,
    items: open.map(o => ({ id: o.invId, name: o.name, glyph: o.glyph })),
  });
}

// concealresolve <nonce> <palmedIds csv> <botchedIds csv> — silent; the scan-sweep fires it.
async function cmdConcealResolve(args, raw, player) {
  const pend = pendingConceal.get(player.id);
  if (!pend || args[0] !== pend.nonce) return { type: 'noop' };   // stale / not armed
  // Claim it before any await: the timeout (or a second resolve) could otherwise
  // book the player too, or book them before their palmed items were flagged.
  clearConceal(player.id);
  const inSet = (csv) => (csv || '').split(',').filter(Boolean).filter(id => pend.items.has(id));
  const palmed = inSet(args[1]).slice(0, pend.maxPalm);           // server caps how many you can hold
  const botched = inSet(args[2]);
  for (const invId of palmed) await markConcealed(invId, { palmed: true, quality: 6 });
  if (botched.length) {
    // Caught mid-palm — a fresh contraband-possession charge (stars + heat, forced witness).
    await dispatchAction({ type: 'CHARGE_CRIME', actor: player, params: { key: 'contraband_possession' } }).catch(() => {});
    sendToPlayer(player.id, { type: 'system', message: `<span class="text-red">A hand clamps your wrist mid-reach: "What've you got there?" It goes on the sheet.</span>` });
  }
  await finishArrest(player.id);
  return { type: 'noop' };
}

// Complete booking after the palm resolves (or on timeout). Palmed items are
// already flagged concealed, so confiscate() leaves them on the player.
async function finishArrest(playerId) {
  clearConceal(playerId);
  const player = getLivePlayer(playerId);
  if (!player) return;
  await bookIntoCell(player, { teleport: true });
}

// Logging out mid-search used to cancel the arrest outright: the timer was the
// only path to finishArrest. The booking is now owed and paid at the next login,
// with nothing palmed (the search never resolved). RAM-only, so a restart in
// between forgives it, which is the same as the old behaviour, not worse.
const owedBooking = new Set();
on('player.logout', ({ id }) => {
  if (pendingConceal.has(id)) owedBooking.add(id);
  clearConceal(id);
});
on('player.login', ({ id }) => {
  if (!owedBooking.delete(id)) return;
  const player = getLivePlayer(id);
  if (player) bookIntoCell(player, { teleport: true }).catch(e => console.error('[jail] owed booking:', e.message));
});

// TAKEN ALIVE at 4-5 stars. The manhunt unit beat them unconscious rather than
// killing them (gameLoop, via enemy._takesAlive), so no player.death fires and
// the respawn hook never runs -- book them here instead. This is what stops
// maximum heat being the one way to skip jail entirely.
on('police.tookAlive', ({ player }) => {
  if (!player?.id) return;
  if (getZone(player.current_zone)?.flags?.lawless) return;   // no precinct out here
  bookIntoCell(player, { teleport: true }).catch(e => console.error('[jail] takedown booking:', e.message));
});

// Cross-plugin seam: the surveillance apprehend engine books a *live* suspect (no
// death) once they submit to a ≤3.5★ arrest. If they're carrying open palmable
// contraband, the scan-sweep palm runs first; booking follows the client reply.
registerAction({
  type: 'ARREST',
  handler: async ({ actor }) => {
    if (!actor?.id) return { type: 'arrest', booked: false };
    const open = await openPalmableContraband(actor.id);
    if (open.length) { await armConceal(actor, open); return { type: 'arrest', pending: true }; }
    const r = await bookIntoCell(actor, { teleport: true });
    return { type: 'arrest', booked: r.booked };
  },
});

// ── The permanent record (jail's half) ───────────────────────────────────────
// Lifetime totals that a deleted `jail_prisoners` row can no longer answer for:
//
//   crime_arrests     collars, incremented at booking
//   crime_fines       ₵ actually kept as fines, summed at release
//   crime_served_min  minutes actually served, summed at release
//
// Two flag writes per release — a release is a once-per-stretch event, never a
// tick — and read back sync off the flag cache by the tablet's Crime app.
async function recordStint(playerId, rec) {
  const p = getLivePlayer(playerId);
  const bump = async (key, add) => {
    if (!add) return;
    const cur = Number(p ? await getFlag('player', key, p) : 0) || 0;
    // Offline: setFlagById writes without a cached read, so the running total can
    // only be trusted for a live player. An offline release still records the
    // stint; it just adds to whatever the DB last held via the same read path.
    if (p) await setFlag('player', key, cur + add, p);
    else {
      const { rows } = await query('SELECT flag_value FROM player_flags WHERE player_id=$1 AND flag_key=$2', [playerId, key]);
      await setFlagById(playerId, key, (Number(rows[0]?.flag_value) || 0) + add);
    }
  };
  const served = rec.created_at && rec.release_at
    ? Math.max(0, Math.round((new Date(rec.release_at) - new Date(rec.created_at)) / 60000))
    : 0;
  // Only what the desk actually kept — a fine larger than the cash you were
  // carrying still charges in full, which is the point of the debt.
  await bump('crime_fines', Math.max(0, Number(rec.fine) || 0));
  await bump('crime_served_min', served);
}

// The current stint, or null. One query, and only on the screen that asks for it —
// the tablet's Crime app reads this rather than touching jail's table itself.
export async function custodyOf(playerId) {
  if (!playerId) return null;
  const { rows } = await query(
    'SELECT cell_zone, release_at, stars, fine, held_credits, charge, created_at FROM jail_prisoners WHERE player_id=$1',
    [playerId],
  );
  const r = rows[0];
  if (!r) return null;
  return {
    cellZone: r.cell_zone,
    charge: r.charge || null,
    stars: Number(r.stars) || 0,
    fine: Number(r.fine) || 0,
    held: Number(r.held_credits) || 0,
    minutesLeft: Math.max(0, Math.ceil((new Date(r.release_at) - Date.now()) / 60000)),
  };
}

// ── Release (guard walks you out) ────────────────────────────────────────────
async function release(playerId) {
  // Claim the row: only the caller whose DELETE returns it returns the goods and
  // the cash. A timer and an escape (or a pardon) racing each other get one winner.
  const { rows } = await query('DELETE FROM jail_prisoners WHERE player_id = $1 RETURNING *', [playerId]);
  const rec = rows[0];
  if (!rec) { markFreed(playerId); return; }   // the row went some other way: stop counting it down
  clearTimer(playerId);
  releasing.add(playerId);
  try {
    markFreed(playerId);
    // File the stint before the row is gone from memory: fine actually paid and
    // minutes actually served. setFlagById works for an offline release (the
    // boot-time sweep frees prisoners whose deadline passed while they were away).
    await recordStint(playerId, rec).catch(() => {});
    await restoreHeld(playerId, rec.held_items);

    // Return the cash the desk was holding, minus the booking fine. A fine larger
    // than what you were carrying leaves you owing (un-clamped, debt allowed).
    const refund = (rec.held_credits || 0) - (rec.fine || 0);
    const balRes = refund !== 0
      ? await query('UPDATE players SET credits = credits + $1 WHERE id = $2 RETURNING credits', [refund, playerId]).catch(() => null)
      : null;

    const player = getLivePlayer(playerId);
    if (player) {
      if (balRes?.rows[0]) { player.credits = balRes.rows[0].credits; sendToPlayer(playerId, { type: 'player_update', credits: player.credits }); }
      // back in their own clothes, as the room draws them and as the armour counts
      pocketsChanged(player);
      await recomputeEquipped(player).catch(() => {});
      const bc = getBroadcast();
      // The officer on duty right now walks into the cell, says their piece, and
      // walks the prisoner out. Their name is whoever's shift it is.
      const officer = world.npcs.get(onDutyOfficerId());
      const officerName = officer?.name || 'The duty officer';
      const line = RELEASE_LINES[Math.floor(Math.random() * RELEASE_LINES.length)];
      // The lock stays engaged — it doesn't need to open for anyone. Your record
      // is clear the moment the row is deleted above, and the detention lock reads
      // records, so the door simply stops refusing *you*. A cellmate still doing
      // time gets no such courtesy.
      // Clear the countdown HUD — you walk out clean.
      sendToPlayer(playerId, { type: 'wanted_level', stars: 0 });
      bc?.(rec.cell_zone, {
        type: 'zone_event',
        message: `<span class="text-yellow">${officerName} steps into the block, keys jangling. "${player.handle}. ${line}"</span> The lock on the stair reads ${player.handle}'s file, finds it closed, and lets them through.`,
      }, playerId);
      await dispatchAction({ type: 'TELEPORT', actor: player, params: { zone_id: rec.release_zone }, context: { broadcast: bc } });
      const zone = getZone(rec.release_zone);
      if (zone) sendToPlayer(playerId, { type: 'move', message: await describeZone(zone, player), zone: rec.release_zone, minimap: getMinimapData(rec.release_zone, 8, player) });
      sendToPlayer(playerId, { type: 'output', message: `<span class="msg-system">${officerName} slides a plastic tub across the counter: your things, minus anything the law keeps. "Stay out of trouble."</span>` });
      // Nobody launders a jumpsuit for a second occupant. You change back into your
      // own clothes and the garb goes in the tub with them.
      sendToPlayer(playerId, { type: 'output', message: `<span class="msg-system">Nobody asks for the jumpsuit back. You bundle it under one arm on the way out.</span>` });
      if (rec.held_credits || rec.fine) {
        const ledger = rec.fine > 0
          ? `₵${Math.max(0, rec.held_credits)} seized, ₵${rec.fine} kept for your fine: ₵${Math.max(0, refund)} back${refund < 0 ? ` and you're ₵${-refund} in the hole` : ''}.`
          : `₵${Math.max(0, rec.held_credits)} returned in full.`;
        sendToPlayer(playerId, { type: 'output', message: `<span class="msg-system">A receipt is stapled to the tub: ${ledger}</span>` });
      }
    } else {
      // Offline (e.g. released at boot after the deadline passed) — DB-only move.
      await query('UPDATE players SET current_zone = $1 WHERE id = $2', [rec.release_zone, playerId]);
    }
  } finally {
    releasing.delete(playerId);
  }
}

// ── Doing time: the readout ──────────────────────────────────────────────────
// The booking popup states the sentence exactly once and is dismissible, and the
// star HUD only counts down in whole stars (indistinguishable from street heat),
// so without this a prisoner has no way to ask how long they're in for. `sentence`
// answers from anywhere; `read sheet` answers off the form clipped to the bars.
async function prisonerRow(playerId) {
  const { rows } = await query(
    'SELECT release_at, stars, fine, held_credits, charge FROM jail_prisoners WHERE player_id = $1',
    [playerId]
  ).catch(() => ({ rows: [] }));
  return rows[0] || null;
}

function fmtRemaining(ms) {
  const secs = Math.max(0, Math.round(ms / 1000));
  const mins = Math.floor(secs / 60), rem = secs % 60;
  if (!mins) return `${secs} second${secs === 1 ? '' : 's'}`;
  return `${mins} minute${mins === 1 ? '' : 's'}${rem ? ` ${rem} seconds` : ''}`;
}

function renderRecord(rec) {
  const left = new Date(rec.release_at).getTime() - Date.now();
  const lines = [
    '[ PRECINCT 9: DETENTION RECORD ]',
    `Charge:    ${rec.charge || 'multiple outstanding warrants'}`,
    `Booked at: ${rec.stars}★`,
    `Remaining: ${left > 0 ? fmtRemaining(left) : 'time served: the duty officer is on their way'}`,
  ];
  if (rec.held_credits || rec.fine) {
    // (somebody booked in debt has nothing at the desk: what they owe is their balance, not cash)
    lines.push(`Property:  ₵${Math.max(0, rec.held_credits)} held at the desk. Fine: ₵${rec.fine}`);
  }
  return { type: 'output', message: lines.join('\n') };
}

async function cmdSentence(args, raw, player) {
  const rec = await prisonerRow(player.id);
  if (!rec) return { type: 'output', message: "You're not doing time." };
  return renderRecord(rec);
}

// read <sheet> — the same record, read off the charge sheet clipped to the bars.
// Self-resolves its target and self-gates on the tag, falling through (undefined)
// to whatever else owns `read` when the thing you named isn't a charge sheet.
async function readChargeSheet(args, raw, player) {
  const target = args.join(' ').replace(/^(the)\s+/i, '').trim();
  // Off the in-memory room furniture, not a round trip per `read`.
  const here = getZoneFurniture(player.current_zone);
  const needle = target.toLowerCase();
  const furn = target
    ? here.find(f => (f.name || '').toLowerCase().includes(needle))
    : here.find(f => f.flags && 'charge_sheet' in f.flags);
  if (!furn || !hasTag(furn, 'charge_sheet')) return undefined;   // fall through
  const rec = await prisonerRow(player.id);
  if (!rec) return { type: 'output', message: 'The form clipped to the bars is blank. Nobody has filled one out in your name, yet.' };
  return renderRecord(rec);
}

// read <slate> — everybody in the cells: name, charge and time left, off the same RAM the slate on the wall is chalked from.
export function slateText() {
  const rows = roll();
  if (!rows.length) return 'The slate has been wiped. Nobody is in.';
  // Each column is as wide as its longest entry: the wall has to cut a long charge short, and words don't.
  const cols = rows.map((r) => [r.cell === '-' ? 'floor' : `cell ${r.cell}`, r.name, r.charge].map(String));
  const wide = [0, 1, 2].map((i) => Math.max(...cols.map((c) => c[i].length)));
  return ['[ PRECINCT 9: IN CUSTODY ]', ...rows.map((r, j) => `${cols[j].map((t, i) => t.padEnd(wide[i])).join('  ')}  ${r.left}`)].join('\n');
}
function readSlate(args, raw, player) {
  const target = args.join(' ').replace(/^(the)\s+/i, '').trim().toLowerCase();
  const slates = getZoneFurniture(player.current_zone).filter((f) => hasTag(f, 'prison_roll'));
  const named = (f) => [f.name, ...String(f.flags?.aliases || '').split(',')].some((n) => n && String(n).toLowerCase().trim() === target);
  if (!slates.length || (target && !slates.some(named))) return undefined;   // fall through
  return { type: 'output', message: slateText() };
}

// ── Working it off ───────────────────────────────────────────────────────────
// Cleaning any floor in the cell block takes time off: a base minute a patch, up to a
// third of the whole sentence. The limit is worked out and held in the one UPDATE, so
// two cleans at once can't pass it between them. `zone.cleaned` asks; what comes back
// is a line on the end of the cleaning's own message.
async function onCleaned({ player, zoneId, marks } = {}) {
  const r = player?.id && imprisoned.get(player.id);
  if (!r || !(marks > 0) || !inCellBlock(zoneId)) return undefined;
  const room = `LEAST($2::bigint, FLOOR((EXTRACT(EPOCH FROM (release_at - created_at)) * 1000 + time_off_ms) / ${TIME_OFF_SHARE})::bigint - time_off_ms)`;
  const { rows } = await query(
    `UPDATE jail_prisoners SET release_at = release_at - (${room}) * INTERVAL '1 millisecond', time_off_ms = time_off_ms + ${room}
      WHERE player_id = $1 AND ${room} > 0 RETURNING release_at, time_off_ms`,
    [player.id, Math.round(realMsToGame(marks * PATCH_OFF))]
  );
  const now = imprisoned.get(player.id);
  if (!now) return undefined;   // let out while we asked
  if (!rows[0]) return '<span class="text-dim">You\'ve had all the time off that cleaning gets you. The floor is still better for it.</span>';
  const off = Number(rows[0].time_off_ms), took = off - now.off;
  Object.assign(now, { off, releaseAt: new Date(rows[0].release_at).getTime() });
  scheduleRelease(player.id, now.releaseAt - Date.now());
  chalk();
  return `<span class="text-green">${fmtRemaining(took)} off your sentence. ${fmtRemaining(now.releaseAt - Date.now())} left.</span>`;
}

// Found at the grate (grate.js): a star's worth on top, and it's on the sheet from now on. Returns both as words.
async function moreTime(player, why = 'tampering with a drain') {
  const added = Math.round(realMsToGame(CAUGHT_ADDS * penaltyMult()));
  const { rows } = await query(
    `UPDATE jail_prisoners SET release_at = release_at + $2 * INTERVAL '1 millisecond',
       charge = CASE WHEN POSITION($3 IN COALESCE(charge, '')) > 0 THEN charge ELSE CONCAT_WS(', ', NULLIF(charge, ''), $3::text) END
      WHERE player_id = $1 RETURNING release_at, charge`,
    [player.id, added, why]
  );
  const now = imprisoned.get(player.id);
  if (!now || !rows[0]) return null;   // let out while we asked
  Object.assign(now, { releaseAt: new Date(rows[0].release_at).getTime(), charge: rows[0].charge });
  scheduleRelease(player.id, now.releaseAt - Date.now());
  chalk();
  return { added: fmtRemaining(added), left: fmtRemaining(now.releaseAt - Date.now()) };
}

// ── Buying inside ────────────────────────────────────────────────────────────
// A prisoner has no cash, so what they buy goes on the fine they'll be charged at the
// desk. Flat dialogue params: { item_id, price, full, out }, where `full` is the node to
// go to when they've had all they can this stay and `out` for somebody not doing time.
registerAction({
  type: 'BUY_ON_FINE',
  handler: async ({ actor, params = {}, context }) => {
    const price = Math.round(Number(params.price)), r = actor?.id && imprisoned.get(actor.id);
    if (!(price > 0) || !getItem(params.item_id)) return { type: 'error', message: 'BUY_ON_FINE requires item_id and price.' };
    if (!r) return params.out ? { type: 'goto_node', node: params.out } : { type: 'error', message: 'not in custody' };
    if (r.tab + price > TAB_MOST) return params.full ? { type: 'goto_node', node: params.full } : { type: 'error', message: 'tab full' };
    r.tab += price;   // (before the await, so a second click can't slip past the limit)
    const { rowCount } = await query('UPDATE jail_prisoners SET fine = fine + $2 WHERE player_id = $1', [actor.id, price]).catch(() => ({ rowCount: 0 }));
    if (!rowCount) { r.tab -= price; return { type: 'error', message: 'no open record' }; }
    return dispatchAction({ type: 'GRANT_ITEM', actor, params: { item_id: params.item_id, quantity: 1, once: false }, context });
  },
});
// { in_custody: true|false } on a dialogue option: is this player doing time? Sync, off the roster.
registerConditionShape('in_custody', (condition, player) => imprisoned.has(player?.id) === (condition.in_custody !== false));

// ── Escape (any exit from the cell that isn't the guard) ─────────────────────
async function escape(player) {
  // Claim the row first; if a release or pardon already took it, do nothing.
  const { rows } = await query('DELETE FROM jail_prisoners WHERE player_id = $1 RETURNING *', [player.id]);
  const rec = rows[0];
  const byDrain = player._byDrain;   // through the grate in the wash block (grate.js)
  player._byDrain = false;
  if (!rec) { markFreed(player.id); return; }
  clearTimer(player.id);
  markFreed(player.id);
  // Skipped processing — the legal gear the desk was holding gets bagged into
  // evidence too. Nothing comes back.
  await lockUp(Array.isArray(rec.held_items) ? rec.held_items : [], player.handle);
  // ⚠ NOBODY BREAKS OUT OF A DEBT. The desk takes the whole balance, and somebody who came in owing has a balance
  // under nought: that part follows them out.
  if (rec.held_credits < 0) {
    const bal = await query('UPDATE players SET credits = credits + $1 WHERE id = $2 RETURNING credits', [rec.held_credits, player.id]).catch(() => null);
    if (bal?.rows[0]) { player.credits = bal.rows[0].credits; sendToPlayer(player.id, { type: 'player_update', credits: player.credits }); }
  }
  // Breaking out is a fresh crime: the heat you shed on arrest comes roaring back.
  await dispatchAction({ type: 'WANTED_RAISE', actor: player, params: { amount: rec.stars, reason: 'a jailbreak', ...(byDrain ? { head_start: GRATE_TUNE.HEAD_START } : {}) } });
  sendToPlayer(player.id, { type: 'output', message: `<span class="text-red">${byDrain ? "You're out. An alarm starts up behind you, a long way back down the pipe." : "You're out, but the cell logged the breach."} You're wanted again, and everything the police were holding has gone into evidence${rec.held_credits > 0 ? `, your ₵${rec.held_credits} included` : ''}.</span>` });
  getBroadcast()?.(rec.cell_zone, { type: 'zone_event', message: byDrain ? "An alarm goes off over the cells. They're one short." : 'An alarm goes off over the cells. Somebody has got past the lock.' }, player.id);
  if (byDrain) drainAlarm();
}

// The cell block is everything a prisoner may walk to WITHOUT it being a breakout:
// the block itself plus any room behind the same lock (Holding, the wash block,
// the exercise room). Membership is authored on the zone as `flags.cell_block`, not
// listed here, so adding another room to the block is a content change and never
// a code one — and a room that forgets the flag fails safe as an escape, which is
// the direction you want that mistake to break in.
function inCellBlock(zoneId) {
  return zoneId === CELL_ZONE || getZone(zoneId)?.flags?.cell_block === true;
}

on('zone.entered', async ({ actor, zone }) => {
  if (!actor?.id || releasing.has(actor.id) || inCellBlock(zone)) return;
  // The free exit for ~every step ever taken: nobody who isn't on the roster is
  // escaping, so there is nothing to ask the database. Until the roster is
  // seeded at boot we fail safe by querying, exactly as before.
  if (rosterReady && !imprisoned.has(actor.id)) return;
  const { rows } = await query('SELECT 1 FROM jail_prisoners WHERE player_id = $1', [actor.id]);
  if (!rows.length) { markFreed(actor.id); return; }   // stale positive — self-correct
  await escape(actor).catch(e => console.error('[jail] escape error:', e.message));
});

// ── The detention lock: a door that reads your file, not your keys ───────────
// The cell block's lock stays engaged permanently. What it checks isn't a
// credential — it's your record: **clean walks, wanted stays**. Anyone with no
// outstanding stars and no sentence still to serve (a visitor, a lawyer, a
// prisoner the desk has just released) passes straight through; a suspect with
// heat on them, or a prisoner mid-stretch, gets the flat refusal. Not hackable —
// there's no deck bypass and never was.
//
// Two reads, both only on an actual attempt to walk the block's one door:
//   - live wanted stars (surveillance's WANTED_STARS, falling back to the flag)
//   - an open `jail_prisoners` row (doing time is its own gate)
async function detentionAuth(lockTag, door, player) {
  if (!player?.id) return false;
  let stars = 0;
  try {
    const r = await dispatchAction({ type: 'WANTED_STARS', actor: player });
    if (typeof r?.stars === 'number') stars = r.stars;
  } catch { /* surveillance not loaded */ }
  if (!stars) stars = parseFloat(await getFlag('player', 'wanted', player) || '0') || 0;
  if (stars > 0) return false;
  const { rows } = await query('SELECT 1 FROM jail_prisoners WHERE player_id = $1', [player.id]).catch(() => ({ rows: [] }));
  return rows.length === 0;
}

registerLockType('detentionlock', {
  tagType: 'lock:detentionlock',
  kitTag:  'lockkit:detentionlock',
  defaults: {
    canHack: false,
    messages: {
      lock:   'The detention lock seats itself with a heavy magnetic clunk.',
      unlock: 'The detention lock disengages.',
      denied: "The detention lock reads your file, finds it open, and doesn't move.",
    },
  },
  authFn: detentionAuth,
});

// ── Fail-safe: re-lock the cell behind an admin ──────────────────────────────
// An admin can pop the holding-cell detention lock (to fish someone out, or just testing).
// If they wander off and forget to re-lock it, the block sits wide open and any prisoner
// strolls free. So: track an admin from the moment they step INTO the cell, and the moment
// they step back OUT, slam the lock shut + closed behind them. Only admins trip this —
// prisoners/guards run their own (escape / walk-out) paths, untouched.
const ADMIN_ROLES = new Set(['admin', 'dev', 'builder', 'designer']);
const CELL_DOOR = 'door_precinct_cell';
const adminInCell = new Set();

async function secureCellDoor() {
  const door = getDoorById(CELL_DOOR) || getZoneDoors(HOLDING_ZONE)[0];
  if (!door) return false;
  if (door.lock_state === 'locked' && !door.is_open) return false;   // already shut + locked
  door.lock_state = 'locked'; door.is_open = 0;
  setDoorCache(door.id, door);
  emit('door.toggled', { zoneId: door.zone_id, targetZoneId: door.target_zone });
  return true;
}

on('zone.entered', async ({ actor, zone }) => {
  if (!actor?.id || !ADMIN_ROLES.has(actor.role)) return;
  if (inCellBlock(zone)) { adminInCell.add(actor.id); return; }   // block-wide: stepping to the showers isn't leaving
  if (!adminInCell.delete(actor.id)) return;   // this admin wasn't in the cell
  if (await secureCellDoor().catch(() => false)) {
    sendToPlayer(actor.id, { type: 'output', message: '<span class="text-dim">The cell detention lock re-engages behind you.</span>' });
    getBroadcast()?.(HOLDING_ZONE, { type: 'zone_event', message: 'The detention lock on the stair slams shut with a heavy magnetic clunk.', refresh: true }, actor.id);
  }
});

// ── Minute tick: rotate shifts + decay the prison countdown HUD ──────────────
// Your wanted stars ride the sentence down: each minute the HUD shows the stars
// still left to serve (ceil of the remaining time), so it visibly declines and
// hits zero right as the officer walks you out. Purely a HUD countdown — your
// actual street heat was cleared on arrest.
//
// The countdown is worked out from the in-memory roster, so this tick costs no
// round trip. The only read left is the fallback for a boot whose roster read
// failed: it retries the seed each minute until one succeeds.
const ROSTER_SQL = 'SELECT j.player_id, j.release_at, j.stars, j.charge, j.time_off_ms, p.handle FROM jail_prisoners j LEFT JOIN players p ON p.id = j.player_id';

// One HUD push per online prisoner, from the roster. Exported to the regress
// suite through _test, which is why it returns what it sent.
function pushCountdowns(now = Date.now()) {
  const sent = [];
  for (const [playerId, r] of imprisoned) {
    if (!getLivePlayer(playerId)) continue;
    // Each star == MINUTE of real time × the world-clock scale (matching the
    // scaled-up sentence), so divide the remaining real time back down by scale.
    const remaining = Math.max(0, Math.min(r.stars, Math.ceil(gameMsToReal(r.releaseAt - now) / MINUTE)));
    sendToPlayer(playerId, { type: 'wanted_level', stars: remaining });
    sent.push({ playerId, stars: remaining });
  }
  return sent;
}

schedule('1m', async () => {
  syncShift();
  if (!rosterReady) {
    const { rows } = await query(ROSTER_SQL).catch(() => ({ rows: null }));
    if (!rows) return;   // a failed read must not be mistaken for an empty jail
    reseedRoster(rows);
  }
  pushCountdowns();
});

// A wiped or purged character (reincarnatePlayer, purgePlayers) loses its
// jail_prisoners row outside this plugin. Drop it from the roster and cancel its
// release timer, or a reincarnated player would see the old sentence's stars on
// the HUD until the timer fired.
on('player.wiped', ({ playerIds } = {}) => {
  for (const id of playerIds || []) { markFreed(id); clearTimer(id); }
});

// ── Evidence purge ───────────────────────────────────────────────────────────
// The hourly purge used to send a DELETE whether or not anything was old enough.
// The oldest created_at is kept in RAM instead: read once at boot, set by
// lockUp (the only INSERT) when the locker was empty, and re-read by the purge
// itself in the same statement as its DELETE. undefined means "not known yet",
// which purges as before; null means the locker is empty.
// Rows the 50-item cap evicts can leave this older than the truth, which only
// means one early purge that deletes nothing and re-reads the real oldest.
let oldestEvidenceAt;
let lastEvidenceAddAt = 0;   // so a read racing an INSERT can't lose the new row
function noteEvidenceAdded(at = Date.now()) {
  lastEvidenceAddAt = at;
  if (oldestEvidenceAt == null || at < oldestEvidenceAt) oldestEvidenceAt = at;
}
// Set the clock from a read of the table, keeping anything lockUp added since
// the read began (the read may not have seen it).
function settleEvidenceClock(oldest, readStartedAt) {
  let next = oldest ? new Date(oldest).getTime() : null;
  if (lastEvidenceAddAt >= readStartedAt && (next === null || lastEvidenceAddAt < next)) next = lastEvidenceAddAt;
  oldestEvidenceAt = next;
}

function evidencePurgeDue(now = Date.now()) {
  if (oldestEvidenceAt === undefined) return true;
  if (oldestEvidenceAt === null) return false;
  return now - oldestEvidenceAt >= gameMsToReal(PURGE_MS);
}

async function purgeEvidence() {
  if (!evidencePurgeDue()) return;
  const startedAt = Date.now();
  const age = `${gameMsToReal(PURGE_MS)} milliseconds`;
  // The SELECT sees the table as it was before the DELETE, so it filters to the
  // rows the DELETE keeps rather than trusting MIN() over the whole table.
  const r = await query(
    `WITH gone AS (DELETE FROM police_evidence WHERE created_at < NOW() - $1::interval RETURNING 1)
     SELECT MIN(created_at) AS oldest FROM police_evidence WHERE created_at >= NOW() - $1::interval`,
    [age]
  ).catch(() => null);
  if (!r) return;   // failed: leave the clock alone so the next hour tries again
  settleEvidenceClock(r.rows[0]?.oldest, startedAt);
}
schedule('1h', () => purgeEvidence());

// Seed the evidence clock once. A failed read leaves it undefined, which purges.
{
  const startedAt = Date.now();
  query('SELECT MIN(created_at) AS oldest FROM police_evidence')
    .then(({ rows }) => settleEvidenceClock(rows[0]?.oldest, startedAt))
    .catch(() => {});
}

// ── Boot: reschedule / catch up on any prisoners across a restart ────────────
(async () => {
  const { rows } = await query(ROSTER_SQL).catch(() => ({ rows: null }));
  if (!rows) return;   // table not migrated yet: the minute tick retries the seed until it reads
  reseedRoster(rows);  // seed BEFORE the release loop below, which prunes as it goes
  for (const r of rows) {
    const ms = new Date(r.release_at).getTime() - Date.now();
    if (ms <= 0) await release(r.player_id).catch(e => console.error('[jail] boot release error:', e.message));
    else scheduleRelease(r.player_id, ms);
  }
})().catch(e => console.error('[jail] boot restore error:', e.message));

// The people in the locked cells (lockup.js): which room, whose shift it is, and an officer back to the desk after
initLockup({ zone: CELL_ZONE, officer: () => world.npcs.get(onDutyOfficerId()), spare: () => OFFICERS.map((id) => world.npcs.get(id)), done: (bc) => syncShift(bc), prisoners: onTheRoll,
  wash: { zone: washZone, watched: washWatched, busy: washBusy, lookIn } });
// and how a prisoner comes in (arrival.js)
initArrival({ zone: CELL_ZONE, inside: (id) => imprisoned.has(id), dress: dressInGarb });
// and what they scratch on the walls (scratches.js)
initScratches({ zone: CELL_ZONE, inside: (id) => imprisoned.has(id), busy: (p) => !!p._vatDressing });
// and the way out through the wash block (grate.js)
initGrate({
  rooms: () => [...world.zones.values()].filter((z) => z.flags?.cell_block).map((z) => z.id),
  inside: (id) => imprisoned.has(id), more: moreTime,
  stars: async (p) => { const r = await dispatchAction({ type: 'WANTED_STARS', actor: p }).catch(() => null); return Number(r?.stars) || 0; },
});
// a restart in the few seconds between the vat and the jumpsuit leaves somebody with nothing on: dressed as they come back
on('player.login', async ({ id }) => {
  if (!imprisoned.has(id)) return;
  const { rows } = await query('SELECT 1 FROM player_inventory WHERE player_id=$1 AND item_id=$2 LIMIT 1', [id, PRISON_JUMPSUIT]).catch(() => ({ rows: [1] }));
  const p = getLivePlayer(id);
  if (p && !rows.length && !p._vatDressing) dressInGarb(p);
});

// Place the duty roster once the world has loaded (the minute tick maintains it).
setTimeout(() => { try { syncShift(); seatRegulars(); } catch (e) { console.error('[jail] shift sync error:', e.message); } }, 5000);

// ── Dev routes: the prison roll + the pardon ─────────────────────────────────
// A pardon is an early release with the fine forgiven, so it reuses release()
// wholesale rather than re-implementing the walk-out: zero the fine (which makes
// the refund whole), pull the deadline to now, and let the ordinary release path
// return the gear, the cash and the freedom. Nothing here writes a jail row that
// release() doesn't then delete.
function _devOk(auth) {
  return auth && ['dev', 'admin', 'builder', 'designer'].includes(auth.role);
}

export const routeHandler = async (path, method, body, auth) => {
  if (!path.startsWith('/jail')) return null;
  if (!_devOk(auth)) return { status: 403, body: { error: 'Dev access required' } };

  if (path === '/jail/prisoners' && method === 'GET') {
    const { rows } = await query(
      `SELECT jp.player_id, p.handle, jp.stars, jp.fine, jp.charge, jp.cell_zone,
              jp.release_at, jp.created_at
         FROM jail_prisoners jp LEFT JOIN players p ON p.id = jp.player_id
        ORDER BY jp.release_at ASC`
    ).catch(() => ({ rows: [] }));
    const now = Date.now();
    return { status: 200, body: {
      prisoners: rows.map(r => ({
        playerId: r.player_id,
        handle: r.handle || r.player_id,
        stars: Number(r.stars) || 0,
        fine: Number(r.fine) || 0,
        charge: r.charge || 'unspecified',
        cellZone: r.cell_zone,
        // Real seconds left, not game ms — the panel counts down in the dev's clock.
        remainingSec: Math.max(0, Math.round(gameMsToReal(new Date(r.release_at).getTime() - now) / 1000)),
        online: !!getLivePlayer(r.player_id),
      })),
    } };
  }

  if (path === '/jail/pardon' && method === 'POST') {
    const playerId = String(body?.playerId || '');
    if (!playerId) return { status: 400, body: { error: 'playerId required' } };
    // Strike the fine and read what it was in one guarded step. release() below
    // then claims the row with DELETE ... RETURNING, so a pardon racing the timer
    // or an escape refunds once at most.
    const { rows } = await query(
      `UPDATE jail_prisoners j SET fine = 0, release_at = NOW()
         FROM jail_prisoners o WHERE j.player_id = $1 AND o.player_id = j.player_id
       RETURNING o.fine`, [playerId]);
    if (!rows[0]) return { status: 404, body: { error: "That player isn't in jail" } };
    const forgiven = Number(rows[0].fine) || 0;
    // The guard's line reads as a normal walk-out; the pardon itself is announced
    // separately so a released prisoner knows the fine was struck, not paid.
    const player = getLivePlayer(playerId);
    if (player && forgiven > 0) {
      sendToPlayer(playerId, { type: 'output', message: `<span class="msg-system">A pardon comes down the wire from somewhere above Precinct 9. Your fine of ₵${forgiven} is struck from the record.</span>` });
    }
    await release(playerId);
    return { status: 200, body: { ok: true, forgiven } };
  }

  return { status: 404, body: { error: 'Unknown jail route' } };
};

export const commands = {
  conceal: cmdConceal,
  concealresolve: cmdConcealResolve,
  sentence: cmdSentence,
  time: cmdSentence,
  scratch: cmdScratch,
  unscrew: cmdUnscrew,
  crawl: cmdCrawl,
};

export const specializedActions = [
  { verb: 'read', requiredTag: 'charge_sheet', handler: readChargeSheet },
  { verb: 'read', requiredTag: 'prison_roll', handler: readSlate },
  { verb: 'read', requiredTag: 'cell_wall', handler: readWall },
];

export const hooks = { 'player.respawnZone': onRespawnZone, 'room.npcStage': (npc, zoneId) => npcStage(npc, zoneId), 'room.pieceState': (zoneId) => pieceState(zoneId) || grateState(zoneId), 'zone.describeRoom': (zone) => describeCells(zone) ?? describeDrain(zone),
  'furniture.acts': grateActs, 'player.appearanceNotes': atTheGrate,
  'room.boards': (zoneId) => { const a = slateBoard(zoneId), b = wallBoards(zoneId); return a || b ? { ...a, ...b } : undefined; }, 'zone.cleaned': onCleaned,
  'furniture.describe': (f, player) => (hasTag(f, 'prison_roll') ? slateText() : describeWall(f, player) ?? describeGrate(f)) };

// Exposed for the regression harness.
export const _test = { confiscate, comeRound, restoreHeld, release, escape, onRespawnZone, isContraband, onDutyOfficerId, inCellBlock, secureCellDoor, detentionAuth, CELL_DOOR, OFFICERS, CELL_ZONE, HOLDING_ZONE, RELEASE_ZONE, BUNK_ZONE,
  roster: imprisoned, reseedRoster, ROSTER_SQL, onTheRoll, onCleaned, readSlate, TAB_MOST, ISSUED, markImprisoned, markFreed, pushCountdowns, evidencePurgeDue,
  get oldestEvidenceAt() { return oldestEvidenceAt; }, set oldestEvidenceAt(v) { oldestEvidenceAt = v; } };

console.log('[jail] Plugin loaded.');
