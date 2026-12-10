/**
 * Bodily plugin — bowel/bladder pressure (digestive_load / hydration_load,
 * hidden 0–110+ floats on the player row), threshold messages, involuntary
 * release, and the pee/poop/flush verbs. Extracted from engine/bodily.js +
 * commands/bodily.js (Phase 2, docs/proposals/engine-plugin-boundary.md).
 *
 * The engine keeps the substrate half of the old module: stains
 * (stainClothing/stainZone — also written by mis and butchering) and the
 * digestion loads (foodLoad/drinkLoad/applyThirst — read by drugs, inventory,
 * fillable, water). This plugin owns the pressure simulation and the verbs.
 *
 * SIFT ambiguous picks replay through the bodily.pee_target / bodily.poop_target
 * Actions (the builtin replay path can't reach plugin verbs).
 */
import { query } from '../../server/models/db.js';
import { stainClothing, stainZone, stainCreatureBodyPart, soilBareSkin, taintAir, depositIntoVessel, takeFilthInHand } from '../../server/engine/bodily.js';
import { isMisActive } from '../../server/engine/mis.js';
import { getZonePlayers, getZoneEnemies, getZoneNpcs, getAllLivePlayers, getZoneFurniture } from '../../server/engine/world.js';
import { resolve as siftResolve, createSelectionState, formatSelectionPage } from '../../server/engine/sift.js';
import { resolveInventoryItem } from '../../server/engine/inventory.js';
import { registerAction } from '../../server/engine/actions.js';
import { registerStatusEffect, applyEffect, preemptEpisode } from '../../server/engine/effects.js';
import { schedule } from '../../server/engine/scheduler.js';
import { setPosture } from '../../server/engine/posture.js';
import { emit, on } from '../../server/engine/events.js';
import { registerInputMatcher } from '../../server/engine/plugins.js';
import { isOwnedZone } from '../../server/engine/zone-filth.js';
import './help.js';
import { sendToPlayer, sendToZone, teachVerb } from '../../server/engine/messaging.js';
import { coolSweat, coolSewerGrime, coolDirt, markWashed, checkFilthy } from '../../server/engine/hygiene.js';
import { adjustRelation } from '../../server/engine/relations.js';
import { pick } from '../../server/engine/util.js';
import { applyTopical } from '../../server/engine/topical.js';

// What counts as a toilet. Historically this only checked object_type==='toilet'
// or a flags.toilet key, but most toilet furniture in content is typed 'furniture'
// or 'fixture' with neither — so relief, flush, and the fouled/peed describe line
// all silently missed them. Recognise a toilet by name too, so any furniture
// named "…toilet…" just works whether or not the dev remembered to tag it.
//
// ⚠ ONE definition, in JS, and every caller reads the world.furniture Map
// through getZoneFurniture(). There used to be a second copy as a SQL fragment
// (TOILET_SQL / SHOWER_SQL) used by six per-command queries — a second source of
// truth for the predicate AND a remote round trip to answer "is there a toilet
// in this room", which the process already knows. Both are gone. If you widen
// what counts as a toilet, you widen it here and nowhere else.
export const isToilet = (f) =>
  f?.object_type === 'toilet' || !!f?.flags?.toilet || /\btoilet\b/i.test(f?.name || '');

// What counts as a shower — the same three-way match as a toilet (object_type,
// a flags.shower key, or the word in the name), so a fixture named "…shower…"
// just works whether or not the dev remembered to type it.
export const isShower = (f) =>
  f?.object_type === 'shower' || !!f?.flags?.shower || /\bshower\b/i.test(f?.name || '');

// Anything you can get clean under: a shower, a sink, or an authored water source.
const isWaterSource = (f) =>
  isShower(f) || f?.object_type === 'sink' || !!f?.flags?.water_source;

// Runtime-only state. A toilet stays fouled (poop) / full of piss until flushed;
// toiletSessions guards against starting a toilet routine twice at once.
// Unflushed toilets. ONE map rather than three sets, because the nightly sweep
// has to ask which ZONE a bowl is in to honour the owned-room exemption, and a
// set of bare furniture ids can't answer that.
//
//   id → { zoneId, poop: <count>, peed: bool, residue: bool }
//
// `poop` is a COUNT, not a flag. That is what makes a toilet fill up: five
// deposits and it overflows onto the floor and onto whoever is sitting on it.
// `residue` means the mass is gone (somebody scooped it out) but the WATER is
// still what it was sitting in — taking the solid out is not the same act as
// flushing. Only a flush moves water.
const toiletState = new Map();

// How many deposits a bowl takes before it stops coping. Low on purpose: this
// number is the entire teaching mechanism for `flush`, and a threshold nobody
// ever reaches teaches nothing.
export const TOILET_CAPACITY = 5;

const stateOf = (id) => toiletState.get(id) || null;
const isFouled  = (id) => (stateOf(id)?.poop || 0) > 0;
const isPeed    = (id) => !!stateOf(id)?.peed;
const isResidue = (id) => !!stateOf(id)?.residue;
const isOverflowing = (id) => (stateOf(id)?.poop || 0) >= TOILET_CAPACITY;
const toiletSessions = new Map(); // playerId -> { mode, target, zoneId, seated, sitOn, droppedLegs, timers }
const showerSessions = new Map(); // playerId -> { zoneId, timers } — the timed shower ritual

// Foul / un-foul a toilet by furniture id. finishRelief fouls it; flush clears
// it. Contamination (the describe line + the water/fillable sickness) is derived
// live from these two sets, so clearing them here removes the pee, the poo, and
// thus the contamination in one shot. Exported so the round-trip is testable.
// Returns { count, overflowed } so the caller can narrate the moment it stops
// coping. `zoneId` is optional only so the regress suite can foul a bare id; a
// real deposit always knows its room, and the nightly sweep needs it.
export function foulToilet(id, mode, zoneId = null) {
  const s = stateOf(id) || { zoneId, poop: 0, peed: false, residue: false, pees: 0 };
  if (zoneId) s.zoneId = zoneId;
  // what the Room Stage draws as the water's level and colour (plumbingOf): every deposit adds to it
  s.pees = (s.pees || 0) + 1;
  if (mode === 'poop') {
    s.poop += 1;
    // Nobody sits down and does only the one thing. A bowl somebody shat in has
    // piss in it too, which is why scooping the solid out leaves water that is
    // still worth being sick over. The reverse is NOT true — a piss is just a
    // piss — so this is a one-way rule, not a pair of them.
    s.peed = true;
  } else {
    s.peed = true;
  }
  toiletState.set(id, s);
  return { count: s.poop, overflowed: s.poop >= TOILET_CAPACITY };
}

export function clearToiletFilth(id) {
  toiletState.delete(id);
}

// Scooping the solid out: ONE deposit leaves, the water does not. Deliberately
// not a flush — the contamination query keeps answering `fouled` so the water
// and fillable plugins go on making you sick with no idea anything changed.
//
// It decrements rather than emptying, which is what makes bare hands a real (if
// grim) answer to an overflowing bowl: you can bail one turd at a time, and each
// one is a `measure of filth` you now have to do something with.
export function scoopToilet(id) {
  const s = stateOf(id);
  if (!s || s.poop <= 0) return { count: 0, emptied: false };
  s.poop -= 1;
  if (s.poop === 0) s.residue = true;   // nothing solid left, water still foul
  toiletState.set(id, s);
  return { count: s.poop, emptied: s.poop === 0 };
}

// The city cleans itself nightly; YOUR bathroom doesn't. Exactly the cadence
// zones.stains runs on (server/engine/zone-filth.js), read off the same
// `deepClean` flag rather than re-derived here so the two can never drift: an
// unowned bowl is flushed by whoever works there, an owned one is your problem
// until the STAIN_KEEP_DAYS backstop. Stateless — the engine derives the day
// from the game date, so a restart can't hand everyone a clean slate.
//
// Exported for regress; the live path is the `world.dailyMaintenance` listener.
export function sweepToilets({ deepClean = false } = {}) {
  let cleared = 0, spared = 0;
  for (const [id, s] of toiletState) {
    // A bowl with no zone recorded can't be owned by anyone, so it gets swept.
    if (!deepClean && s.zoneId && isOwnedZone(s.zoneId)) { spared++; continue; }
    toiletState.delete(id);
    cleared++;
  }
  return { cleared, spared };
}

on('world.dailyMaintenance', ({ deepClean }) => {
  const { cleared, spared } = sweepToilets({ deepClean });
  if (cleared) console.log(`[bodily] Flushed ${cleared} unattended toilet(s).`);
  if (spared) console.log(`[bodily] Left ${spared} toilet(s) in owned rooms exactly as found.`);
});

// Disconnecting mid-routine cleanly cancels it: the live player object is about
// to be dropped (removeLivePlayer), so the setTimeout closures would otherwise
// fire against a stale object and race the reconnect. Clear the timers, restore
// any dropped legwear (don't leave them bottomless), and forget the session. No
// load reduction — they didn't finish, so they're still full. The loads
// themselves are persisted columns, so those survive reconnect regardless.
on('player.logout', ({ id }) => {
  const session = toiletSessions.get(id);
  if (!session) return;
  toiletSessions.delete(id);
  if (session.target?.kind === 'toilet') plumbingChanged(session.zoneId);
  for (const t of session.timers) clearTimeout(t);
  for (const it of session.droppedLegs || []) {
    query(`UPDATE player_inventory SET is_equipped=1, slot='legs', layer=$1 WHERE id=$2`, [it.layer, it.id]).catch(() => {});
  }
});

// Same for a shower in progress: drop the timers so they don't fire against a
// stale player object after disconnect. They didn't finish, so nothing is cleaned.
on('player.logout', ({ id }) => endShower(id));

// How full you are, 0..1 — the intensity every bodily sound scales on. Both
// meters run 0..110 before an involuntary release, so this is simply "how badly
// did you need that". A full bladder is a hard, high, splattering jet; an almost
// empty one is a loose dribble that barely reaches.
// BODILY NEEDS. Off (the default) means nobody ever HAS to go: no urges, no
// involuntary farts, no accidents, and the fart gamble is never lost. The
// verbs still work whenever you like, for roleplay, and play as a comfortable
// middling load. On restores the full pressure simulation. No player toggle yet.
export const BODILY_NEEDS = false;
const ROLEPLAY_LOAD = 70;
// The load the routines read: the real meter with needs on, never below a
// comfortable middling load with them off, so a roleplay pee isn't a dribble.
const loadOf = (v) => BODILY_NEEDS ? (Number(v) || 0) : Math.max(ROLEPLAY_LOAD, Number(v) || 0);

const pressureOf = (v) => Math.max(0, Math.min(1, (Number(v) || 0) / 110));

// ── Pressure simulation (was engine tickBodily, on gameLoop's minute tick) ───

async function equippedSlotsFor(player, slotNames) {
  const { rows } = await query(
    `SELECT pi.slot FROM player_inventory pi WHERE pi.player_id=$1 AND pi.is_equipped=1 AND pi.slot = ANY($2)`,
    [player.id, slotNames]
  );
  return rows.map(r => r.slot);
}

// It doesn't stop at the hem. When legwear soaks a release, whatever is on the
// feet gets it too — the alternative was boots that stayed factory-fresh through
// a wetting, which is the one detail everybody notices.
//
// The FLOOR decision stays keyed on legwear alone, deliberately: boots don't stop
// a stream. Feet are stained when the legs were, never instead of them, so a
// clean unzip and a deliberate ground pee still leave them alone.
async function stainLegsAndFeet(player, legSlots, type) {
  const feet = await equippedSlotsFor(player, ['feet']);
  await stainClothing(player, [...legSlots, ...feet], type);
}

async function involuntaryBowelRelease(player) {
  const coveredSlots = await equippedSlotsFor(player, ['legs']);
  // Legwear on → it soaks into the clothing and never reaches the floor.
  if (coveredSlots.length) {
    await stainLegsAndFeet(player, coveredSlots, 'feces');
    player.digestive_load = 0;
    sendToZone(player.current_zone, { type:'zone_event', message:`Something smells suddenly and sharply wrong nearby.` }, player.id);
    return `<span style="color:var(--red)">Your body gives out. You lose control entirely. Your clothing is stained. The world will notice.</span>`;
  }

  // Nothing to catch it. It goes on the FLOOR and on YOU — both, because the
  // puddle is anonymous and walking away from it used to be a full clean-up.
  // Boots still catch what runs that far; bare feet wear it.
  await stainZone(player.current_zone, 'feces');
  const feet = await equippedSlotsFor(player, ['feet']);
  if (feet.length) await stainClothing(player, feet, 'feces');
  await soilBareSkin(player, 'feces', feet.length ? ['legs'] : ['legs', 'feet']);
  player.digestive_load = 0;
  sendToZone(player.current_zone, { type:'zone_event', message:`Something smells suddenly and sharply wrong nearby.` }, player.id);
  return `<span style="color:var(--red)">Your body gives out. You lose control entirely. There was nothing in the way, so it goes down your legs and onto the floor both. The world will notice.</span>`;
}

async function involuntaryBladderRelease(player) {
  const coveredSlots = await equippedSlotsFor(player, ['legs']);
  // Legwear on → it soaks into the clothing and never reaches the floor.
  if (coveredSlots.length) await stainLegsAndFeet(player, coveredSlots, 'urine');
  else await stainZone(player.current_zone, 'urine');
  sendToZone(player.current_zone, { type:'zone_event', message:`A small puddle spreads near someone's feet.` }, player.id);
  player.hydration_load = 0;
  return `<span style="color:var(--red)">You can't hold it any longer. It just… happens. Your clothing is wet. You stand very still for a moment.</span>`;
}

// Once per minute for each awake player (sleeping players' meters pause, same
// as the old engine tick, which skipped them).
async function tickBodily(player) {
  const messages = [];
  if (!BODILY_NEEDS) return messages;
  let digestive  = player.digestive_load  || 0;
  let hydration  = player.hydration_load  || 0;
  let changed = false;

  // No natural decay: waste doesn't evaporate by waiting — the load only rises
  // with intake (foodLoad/drinkLoad) and falls when you relieve yourself. The
  // >110 involuntary-release valve below is the only automatic way down.

  // Threshold ambient messages (fire occasionally, not every tick).
  // _tickCounter is maintained by the engine resource tick.
  const tickN = player._tickCounter || 0;

  if (digestive >= 80 && digestive < 110 && tickN % 3 === 0) {
    messages.push(pick(DIGESTIVE_PRESSURE));
  }
  if (hydration >= 80 && hydration < 110 && tickN % 3 === 0) {
    messages.push(pick(HYDRATION_PRESSURE));
  }

  // Involuntary fart — a growing warning as the pressure builds. Chance ramps
  // from ~2%/min at 60 up to ~20%/min by 110 (no farts below 60).
  if (digestive >= 60) {
    const p = 0.02 + (Math.min(110, digestive) - 60) / 50 * 0.18;
    if (Math.random() < p) {
      // This fires on its own, so it gets the same treatment a deliberate one
      // does: a rolled style, a matching line, and an actual SOUND. It used to
      // be a bare ambient string with no audio, and the person it happened to
      // wasn't even told — the room heard something and they didn't.
      const pressure = pressureOf(digestive);
      const style = rollFlatusStyle(pressure);
      const line = FART_STYLE_LINES[style] || FART_STYLE_LINES.brassy;
      messages.push(`<span style="color:var(--red)">It gets away from you. ${line.self}</span>`);
      sendToZone(player.current_zone, {
        type: 'ambient',
        message: `<span class="msg-ambient">${line.zone.replace('{who}', player.handle)}</span>`,
      }, player.id);
      emit('bodily.sfx', { zoneId: player.current_zone, playerId: player.id, cue: 'fart', intensity: pressure, style });
      // The sound is the joke; the smell is the consequence. It hangs for about
      // a minute, so walking away really does escape it and standing there
      // really doesn't.
      taintAir(player.current_zone, 'fart');
    }
  }

  // Overflow — involuntary release
  if (digestive > 110) {
    messages.push(await involuntaryBowelRelease(player));
    digestive = 0;
    changed = true;
  }
  if (hydration > 110) {
    messages.push(await involuntaryBladderRelease(player));
    hydration = 0;
    changed = true;
  }

  if (changed) {
    player.digestive_load  = digestive;
    player.hydration_load  = hydration;
    await query('UPDATE players SET digestive_load=$1, hydration_load=$2 WHERE id=$3',
      [digestive, hydration, player.id]);
  }

  return messages;
}

schedule('1m', async () => {
  for (const player of getAllLivePlayers()) {
    // Sweat dries on everyone, asleep or not — it's the one part of this that
    // isn't digestion. In memory, no write (engine hygiene owns the meter).
    coolSweat(player);
    coolSewerGrime(player);
    coolDirt(player);
    // Slow cadence on purpose: the filth latch must not live on the smell path.
    checkFilthy(player);
    if (player.sleeping) continue;
    const messages = await tickBodily(player);
    if (messages.length) sendToPlayer(player.id, { type: 'resource_tick', messages });
  }
});

// ── Relief (was engine relieveBladder/relieveBowels) ─────────────────────────
// target: optional { type: 'toilet'|'ground'|'player'|'furniture', name, target: playerObj }

async function relieveBladder(player, hasFacility, broadcast, target = null) {
  if (BODILY_NEEDS && (player.thirst || 0) === 0) {
    return { ok: false, message: `You're too dehydrated. There's nothing to release.` };
  }

  // Pissing on a creature (player / enemy / NPC), optionally aimed at a body part
  if (target?.type === 'player') {
    const tp = target.target;
    const name = tp.handle || tp.name || 'them';
    const part = target.part || null;
    const where = part ? `${name}'s ${part}` : name;
    const reduction = 55;
    player.hydration_load = Math.max(0, (player.hydration_load || 0) - reduction);
    await query('UPDATE players SET hydration_load=$1 WHERE id=$2', [player.hydration_load, player.id]);
    if (tp._bkind === 'player') await stainCreatureBodyPart(tp, 'urine', part);
    broadcast(player.current_zone, {
      type: 'zone_event',
      message: `${player.handle} pisses on ${where}.`,
    }, player.id, tp.id);
    if (tp.handle) broadcast(null, { type: 'output', message: `${player.handle} pisses on your ${part || 'body'}.` }, null, tp.id);
    // Decoupled: the MIS plugin listens and turns this into arousal for the
    // opted-in (a watersports kink). Bodily stays ignorant of who cares.
    emit('bodily.pissedOnCreature', { actor: player, target: tp, part, zoneId: player.current_zone });
    return { ok: true, message: `You piss on ${where}.` };
  }

  // Pissing on furniture
  if (target?.type === 'furniture') {
    const reduction = 55;
    player.hydration_load = Math.max(0, (player.hydration_load || 0) - reduction);
    await query('UPDATE players SET hydration_load=$1 WHERE id=$2', [player.hydration_load, player.id]);
    await stainZone(player.current_zone, 'urine');
    broadcast(player.current_zone, { type: 'zone_event', message: `The sharp smell of urine rises near the ${target.name}.` }, player.id);
    return { ok: true, message: `You relieve yourself all over the ${target.name}. It didn't deserve that. Or maybe it did.` };
  }

  const covered = await equippedSlotsFor(player, ['legs']);
  // A man just unzips and pushes his boxers aside — no need to undress and no
  // stain. Anyone else soaks their legwear if there's no facility to sit at.
  const unzips = player.biological_sex === 'male' && covered.length > 0;
  let stained = false;
  if (!hasFacility && covered.length && !unzips) {
    await stainLegsAndFeet(player, covered, 'urine');
    stained = true;
  }
  // Sitting/standing at a toilet you fully void; a rushed pee elsewhere doesn't.
  const reduction = hasFacility ? 90 : 55;
  player.hydration_load = Math.max(0, (player.hydration_load || 0) - reduction);
  await query('UPDATE players SET hydration_load=$1 WHERE id=$2', [player.hydration_load, player.id]);

  if (hasFacility) {
    return { ok: true, message: pick(TOILET_PEE_MSGS), private: true };
  }
  // Soaked into legwear → nothing reaches the floor.
  if (!stained) {
    await stainZone(player.current_zone, 'urine');
    broadcast(player.current_zone, { type:'zone_event', message: `A stream hits the ground nearby.` }, player.id);
  }
  return {
    ok: true,
    message: stained
      ? `You go where you stand. Your ${covered[0] || 'clothing'} soaks it all up.`
      : unzips
      ? `You unzip, push your boxers aside, and let go. No fuss, no mess.`
      : pick(GROUND_PEE_MSGS),
  };
}

async function relieveBowels(player, hasFacility, broadcast, target = null) {
  if (BODILY_NEEDS && (player.hunger || 0) === 0 && !(player.statuses || []).some(s => s.name === 'food_poisoning')) {
    return { ok: false, message: `You haven't eaten enough to produce anything.` };
  }

  // Shitting on a creature (player / enemy / NPC) — the lying gate is enforced
  // upstream. Optionally aimed at a body part.
  if (target?.type === 'player') {
    const tp = target.target;
    const name = tp.handle || tp.name || 'them';
    const part = target.part || null;
    const where = part ? `${name}'s ${part}` : name;
    const reduction = 60;
    player.digestive_load = Math.max(0, (player.digestive_load || 0) - reduction);
    await query('UPDATE players SET digestive_load=$1 WHERE id=$2', [player.digestive_load, player.id]);
    if (tp._bkind === 'player') await stainCreatureBodyPart(tp, 'feces', part);
    broadcast(player.current_zone, {
      type: 'zone_event',
      message: `${player.handle} squats over ${where} and shits on ${part ? 'it' : 'them'}.`,
    }, player.id, tp.id);
    if (tp.handle) broadcast(null, { type: 'output', message: `${player.handle} squats over you and shits on your ${part || 'body'}.` }, null, tp.id);
    return { ok: true, message: `You squat over ${where} and do it. That's a statement.` };
  }

  // Shitting on furniture
  if (target?.type === 'furniture') {
    const reduction = 60;
    player.digestive_load = Math.max(0, (player.digestive_load || 0) - reduction);
    await query('UPDATE players SET digestive_load=$1 WHERE id=$2', [player.digestive_load, player.id]);
    broadcast(player.current_zone, {
      type: 'zone_event',
      message: `The smell of something biological hits the air near the ${target.name}.`,
    }, player.id);
    return { ok: true, message: `You squat over the ${target.name} and relieve yourself on it. It needed that.` };
  }

  const covered = await equippedSlotsFor(player, ['legs']);
  let stained = false;
  if (!hasFacility && covered.length) {
    await stainClothing(player, covered, 'feces');
    stained = true;
  }
  const reduction = hasFacility ? 75 : 60;
  player.digestive_load = Math.max(0, (player.digestive_load || 0) - reduction);
  await query('UPDATE players SET digestive_load=$1 WHERE id=$2', [player.digestive_load, player.id]);

  if (hasFacility) {
    return { ok: true, message: pick(TOILET_POOP_MSGS), private: true };
  }
  // Soaked into legwear → nothing reaches the floor (the smell still carries).
  if (!stained) await stainZone(player.current_zone, 'feces');
  broadcast(player.current_zone, { type:'zone_event', message: `The smell of something biological drifts through the air.` }, player.id);
  return {
    ok: true,
    message: stained
      ? `You go where you stand. Your clothing is stained. Dignity: impacted.`
      : pick(GROUND_POOP_MSGS),
  };
}

// ── Relief routine (shared by every pee/poop, whatever the target) ───────────
// Relief is never instant. You take a posture (pooping drops your legwear and
// squats; peeing stands, or sits if you're a woman with something to sit on),
// hold it for a timed spell punctuated by sound and the odd fart, and only then
// does anything land. What changes per target is purely where it goes — a
// toilet, the ground, a piece of furniture, or a hapless creature. No MIS gate.

function getToilet(zoneId) {
  return getZoneFurniture(zoneId).find(isToilet) || null;
}

// Poop needs a lying victim: a player who's lying/sleeping, or a sleeping-at-home
// NPC (the AI sets posture 'lying'). Enemies have no posture, so they never
// qualify. Pee has no such gate.
function isLyingTarget(being) {
  return being?.posture === 'lying' || being?.sleeping || being?.offline_sleeping;
}

// True while the actor is still in position: a seated routine needs them still
// sitting where they sat; a standing one only needs them not to have left.
function stillInPosition(player, session) {
  if (player.current_zone !== session.zoneId) return false;
  if (!session.seated) return true;
  return player.posture === 'sitting' && player.sittingOn === session.sitOn;
}

// A fart during the routine — private line, a zone noise, and the sound cue.
function tickFart(player, session, chance) {
  if (!toiletSessions.has(player.id) || !stillInPosition(player, session)) return;
  if (Math.random() < chance) {
    // Only a toilet gets the toilet lines. Everywhere else — ground, furniture,
    // a person you are squatting over — draws from the pool that names nothing.
    const f = pick(session.target?.kind === 'toilet'
      ? [...FART_LINES, ...FART_LINES_TOILET]
      : FART_LINES);
    sendToPlayer(player.id, { type: 'output', message: `<span class="text-dim">${f.self}</span>` });
    sendToZone(session.zoneId, { type: 'ambient', message: `<span class="msg-ambient">${f.zone}</span>` }, player.id);
    emit('bodily.sfx', { zoneId: session.zoneId, playerId: player.id, cue: 'fart', intensity: pressureOf(loadOf(player.digestive_load)) });
    // And it HANGS. A fart isn't a stain — there's nothing on the floor — so it
    // goes in the air channel and fades on its own in about a minute. Anyone who
    // walks in during that window and types `smell` finds out.
    taintAir(session.zoneId, 'fart');
  }
  session.timers.push(setTimeout(() => tickFart(player, session, chance), 5000 + Math.random() * 4000));
}

// Occasional wet plop while pooping — sound only, no text spam.
function tickPlop(player, session) {
  if (!toiletSessions.has(player.id) || !stillInPosition(player, session)) return;
  // A plop is water taking something. Squatting on concrete there is no water to
  // take it, so the cue carries the same surface the stream does and the wet drop
  // is reserved for the one surface that can actually make it — otherwise the room
  // hears a bowl that isn't there, which is the audible half of the same lie the
  // fart lines used to tell.
  if (Math.random() < 0.5) emit('bodily.sfx', { zoneId: session.zoneId, playerId: player.id, cue: 'plop', surface: session.streamSurface });
  session.timers.push(setTimeout(() => tickPlop(player, session), 5000 + Math.random() * 4000));
}

// Pee stream — a steady flow for the 10s hold that never just cuts off: every so
// often it tapers into a soft fade, dribbles a couple of times, then picks back
// up. The surface tag varies the splash: water (toilet), concrete, soft
// (furniture), body.
function tickStream(player, session) {
  if (!toiletSessions.has(player.id) || !stillInPosition(player, session)) return;

  // Taper into a lull instead of another steady pulse.
  if (Math.random() < 0.3) {
    emit('bodily.sfx', { zoneId: session.zoneId, playerId: player.id, cue: 'stream_fade', surface: session.streamSurface, intensity: session.pressure });
    const dribbles = 1 + Math.floor(Math.random() * 3);
    let delay = 500 + Math.random() * 300;
    for (let i = 0; i < dribbles; i++) {
      session.timers.push(setTimeout(() => {
        if (!toiletSessions.has(player.id) || !stillInPosition(player, session)) return;
        emit('bodily.sfx', { zoneId: session.zoneId, playerId: player.id, cue: 'stream_dribble', surface: session.streamSurface, intensity: session.pressure });
      }, delay));
      delay += 350 + Math.random() * 300;
    }
    session.timers.push(setTimeout(() => tickStream(player, session), delay + 400 + Math.random() * 500));
    return;
  }

  emit('bodily.sfx', { zoneId: session.zoneId, playerId: player.id, cue: 'stream', surface: session.streamSurface, intensity: session.pressure });
  session.timers.push(setTimeout(() => tickStream(player, session), 1800 + Math.random() * 900));
}

const STREAM_SURFACE = { toilet: 'water', ground: 'concrete', furniture: 'soft', creature: 'body' };

// More bowel pressure → more escaping farts: a desperate poop is noisier than a
// routine one. (digestive_load only drops at the finish, so this reads once at
// the start — which is exactly the "how full were you" signal we want.)
function poopFartChance(player) {
  const load = loadOf(player.digestive_load);
  return 0.5 * (0.5 + Math.min(1, load / 90) * 0.8); // ~0.29 near-empty → ~0.65 very full
}

// The waste's destination + how the actor stands/sits for it.
// target: { kind:'toilet'|'furniture', furniture }
//       | { kind:'ground' }
//       | { kind:'creature', being, isNpc, isEnemy }
async function startRelief(player, mode, target, broadcast) {
  const isPoop = mode === 'poop';

  // 1. Anything to release? Food poisoning always has something.
  const sickRun = isPoop && (player.statuses || []).some(s => s.name === 'food_poisoning');
  if (BODILY_NEEDS && isPoop && !sickRun && (player.hunger || 0) === 0)
    return { type: 'error', message: `You haven't eaten enough to produce anything.` };
  if (BODILY_NEEDS && !isPoop && (player.thirst || 0) === 0)
    return { type: 'error', message: `You're too dehydrated. There's nothing to release.` };
  // 2. Already mid-business?
  if (toiletSessions.has(player.id))
    return { type: 'error', message: `You're already busy, doing your business.` };
  // 3. Poop needs a lying victim.
  if (isPoop && target.kind === 'creature' && !isLyingTarget(target.being)) {
    const who = target.being.name || target.being.handle || 'They';
    return { type: 'error', message: `${who} would have to be lying down for that.` };
  }

  // 4. Into a carried vessel. Short-circuits the whole timed routine — you are
  //    aiming at something in your hands, not settling in — and produces an
  //    ingredient item inside it, which the cooking plugin then treats as any
  //    other ingredient. The load still empties, so this is a legitimate way to
  //    relieve yourself with no toilet in sight, at a cost to your dignity.
  if (target.kind === 'vessel') {
    const ok = await depositIntoVessel(player, target.vessel, isPoop ? 'feces' : 'urine');
    if (!ok) return { type: 'error', message: `You can't do that into the ${target.vessel.name}.` };
    if (isPoop) player.digestive_load = 0; else player.hydration_load = 0;
    if (sickRun) preemptEpisode(player, 'feces');
    await query('UPDATE players SET digestive_load=$1, hydration_load=$2 WHERE id=$3',
      [player.digestive_load || 0, player.hydration_load || 0, player.id]).catch(() => {});
    sendToZone(player.current_zone, { type: 'zone_event',
      message: `${player.handle} relieves themselves into a ${target.vessel.name}, with the composure of someone who has decided this is normal.` }, player.id);
    emit('bodily.publicRelief', { player, zoneId: player.current_zone });
    return { type: 'output', message: isPoop
      ? `You squat over the ${target.vessel.name} and fill it. It's warm, and it's yours, and it's in a bowl.`
      : `You piss into the ${target.vessel.name} until it sloshes. Nobody was going to use it for anything else. Probably.` };
  }

  const surface = (target.kind === 'toilet' || target.kind === 'furniture') ? target.furniture.name : null;
  // Pooping always squats (sitting). Peeing sits only for a woman with somewhere
  // to sit; otherwise she — and every man — stands.
  const seated = isPoop || (player.biological_sex === 'female' && !!surface);
  const sitOn = seated ? surface : null;

  // Poop drops every layer off the legs first — remembered so we can pull them
  // back up when the deed is done (an interrupted run leaves you bottomless).
  let dropped = '';
  let droppedLegs = [];
  if (isPoop) {
    const { rows: legItems } = await query(
      `SELECT pi.id, pi.layer, i.name FROM player_inventory pi JOIN items i ON i.id=pi.item_id
       WHERE pi.player_id=$1 AND pi.is_equipped=1 AND pi.slot='legs'`, [player.id]);
    await query(
      `UPDATE player_inventory SET is_equipped=0, slot=NULL, layer=NULL, equipped_at=NULL
       WHERE player_id=$1 AND slot='legs' AND is_equipped=1`, [player.id]);
    droppedLegs = legItems.map(r => ({ id: r.id, layer: r.layer }));
    dropped = legItems.length ? `You drop your ${legItems[legItems.length - 1].name}. ` : '';
  }

  if (seated) setPosture(player, 'sitting', { sittingOn: sitOn });

  const streamSurface = STREAM_SURFACE[target.kind] || 'concrete';
  // Snapshot the pressure at the start. The load is zeroed the moment relief
  // finishes, so reading it live would make the stream change character
  // mid-flow and the final dribble come out at zero intensity.
  const pressure = pressureOf(loadOf(mode === 'poop' ? player.digestive_load : player.hydration_load));
  const session = { mode, target, zoneId: player.current_zone, seated, sitOn, droppedLegs, streamSurface, pressure, timers: [], broadcast };
  toiletSessions.set(player.id, session);
  // Squatting before a food-poisoning episode lands spends it on your terms.
  if (sickRun) preemptEpisode(player, 'feces');

  if (isPoop) {
    // Duration scales with how full the bowel is: a full one (load ≥100) takes the
    // full 20–40s, a barely-full one tapers down toward an ~8s floor (poop stays a
    // commitment — never instant).
    const scale = Math.min(1, loadOf(player.digestive_load) / 100);
    const duration = 8000 + Math.round(12000 * scale) + Math.floor(Math.random() * Math.round(20000 * scale));
    const fartChance = poopFartChance(player);
    session.timers.push(setTimeout(() => tickFart(player, session, fartChance), 4000));
    session.timers.push(setTimeout(() => tickPlop(player, session), 6000));
    session.timers.push(setTimeout(() => finishRelief(player, session).catch(logErr), duration));
  } else {
    // Duration scales with how full the bladder is: a full one (load ≥100) takes
    // the full 10s, a barely-full one tapers down toward a ~3.5s floor (never
    // instant — the onset + swell-in alone is ~1.2s).
    const load = loadOf(player.hydration_load);
    const duration = 3500 + Math.round(6500 * Math.min(1, load / 100));
    // Onset first (the pressure release / swell-in), then the steady stream once
    // the jet has found its footing (~1s in).
    session.timers.push(setTimeout(() => {
      if (toiletSessions.has(player.id) && stillInPosition(player, session)) {
        emit('bodily.sfx', { zoneId: session.zoneId, playerId: player.id, cue: 'stream_start', surface: session.streamSurface, intensity: session.pressure });
        // the Room Stage draws the stream from here until it ends (plumbingOf)
        session.flowing = true;
        if (target.kind === 'toilet') plumbingChanged(session.zoneId);
      }
    }, 300));
    session.timers.push(setTimeout(() => tickStream(player, session), 1200));
    session.timers.push(setTimeout(() => tickFart(player, session, 0.12), Math.min(5000, duration * 0.5)));
    session.timers.push(setTimeout(() => finishRelief(player, session).catch(logErr), duration));
  }

  return { type: 'output', message: dropped + openingLine(mode, target, seated) };
}

function logErr(e) { console.error(`[bodily] relief error: ${e.message}`); }

function targetLabel(target) {
  if (target.kind === 'creature') {
    const name = target.being.name || target.being.handle || 'them';
    return target.part ? `${name}'s ${target.part}` : name;
  }
  if (target.kind === 'ground') return null;
  return target.furniture.name;
}

function openingLine(mode, target, seated) {
  const t = targetLabel(target);
  if (mode === 'pee') {
    if (target.kind === 'creature') return `You aim at ${t} and let go.`;
    if (t) return seated ? `You settle onto the ${t} and let go.` : `You step up to the ${t} and let go.`;
    return `You plant your feet and let go where you stand.`;
  }
  if (target.kind === 'creature') return `You squat over ${t}. Nature won't be rushed.`;
  if (t) return `You settle onto the ${t}. Nature won't be rushed.`;
  return `You squat down where you stand. Nature won't be rushed.`;
}

// Land the result — reuse the target-specific effects in relieveBladder/Bowels,
// then push the private line (they run delayed, so we can't return it).
async function finishRelief(player, session) {
  toiletSessions.delete(player.id);
  for (const t of session.timers) clearTimeout(t);
  try { return await finishReliefInner(player, session); }
  finally { if (session.target?.kind === 'toilet') plumbingChanged(session.zoneId); }
}
async function finishReliefInner(player, session) {
  if (!stillInPosition(player, session)) return; // interrupted — nothing lands

  const { mode, target, broadcast } = session;
  const isPoop = mode === 'poop';
  const relieve = isPoop ? relieveBowels : relieveBladder;
  let result;

  let overflow = null;
  if (target.kind === 'toilet') {
    result = await relieve(player, true, broadcast);
    const f = foulToilet(target.furniture.id, mode, session.zoneId);
    // THE LESSON. A bowl holds TOILET_CAPACITY deposits and no more, and the
    // person who finds that out is the one sitting on it. Everything past the
    // threshold overflows too — it does not get better on its own, and the only
    // thing that fixes it is the verb people were not using.
    if (f.overflowed && isPoop) overflow = await overflowToilet(player, target.furniture, session, broadcast);
  } else if (target.kind === 'furniture') {
    result = await relieve(player, false, broadcast, { type: 'furniture', name: target.furniture.name });
  } else if (target.kind === 'creature') {
    result = await relieve(player, false, broadcast, { type: 'player', target: target.being, part: target.part });
    if (target.isNpc) antagonizeNpc(player, target.being, mode, broadcast);
  } else {
    result = await relieve(player, false, broadcast); // ground
  }

  // Sometimes cap a poop with a big fart + plop.
  if (isPoop && Math.random() < 0.55)
    emit('bodily.sfx', { zoneId: session.zoneId, playerId: player.id, cue: 'finale', intensity: pressureOf(loadOf(player.digestive_load)) });

  // Cap a pee with a few isolated residual drips at irregular intervals (the
  // spec's "final drips" — the stream never just cuts off). Fire-and-forget:
  // the session is already torn down, and the drips are personal sound only.
  if (!isPoop) {
    let d = 300 + Math.random() * 200;
    const drips = 2 + Math.floor(Math.random() * 3);
    for (let i = 0; i < drips; i++) {
      setTimeout(() => emit('bodily.sfx', { zoneId: session.zoneId, playerId: player.id, cue: 'final_drip', surface: session.streamSurface, intensity: session.pressure }), d);
      d += 250 + Math.random() * 350;
    }
  }

  // Doing your business anywhere but a toilet is public indecency: disgusted
  // bystanders + an indecent-exposure charge (surveillance witness-gates it, so
  // it only heats you if a camera/cop/player actually caught you).
  if (result?.ok && target.kind !== 'toilet') {
    emit('bodily.publicRelief', { player, zoneId: session.zoneId });
    if (target.kind !== 'creature') reactBystanderNpc(session.zoneId, mode, broadcast);
  }

  // Pull your clothes back up (we're here, so the run wasn't interrupted).
  let restored = '';
  if (session.droppedLegs?.length) {
    for (const it of session.droppedLegs) {
      await query(
        `UPDATE player_inventory SET is_equipped=1, slot='legs', layer=$1 WHERE id=$2`,
        [it.layer, it.id]
      );
    }
    restored = ` You pull your clothes back up.`;
  }

  if (session.seated) setPosture(player, 'standing');
  if (result) sendToPlayer(player.id, {
    type: result.ok ? 'output' : 'error',
    message: result.message + (result.ok ? restored : '') + (overflow || ''),
  });
}

// The bowl gives up. Fires on the deposit that reaches TOILET_CAPACITY and on
// every one after it, because an overflowing toilet does not repair itself.
//
// Three things happen, and all three are the point: the FLOOR is stained (so the
// room now needs a mop as well as a flush), the person sitting on it is stained
// (so it is a personal cost, not just scenery), and the whole room is told (so
// the culprit is not anonymous). Returns a line to append to their private
// result — the relief message is already built by the time we get here.
const OVERFLOW_SELF = [
  `And then the water keeps rising. It comes over the rim, over your feet, and across the floor, and there's a moment where you understand exactly how much of this was avoidable.`,
  `The bowl makes a sound you have never heard a bowl make. Then it gives up entirely, and so does the floor.`,
  `It doesn't go down. It comes up. You get off it far too late.`,
];

async function overflowToilet(player, furniture, session, broadcast) {
  // The floor is now a cleaning job (plugins/cleaning `mop`). Two marks, because
  // this is worse than a puddle.
  await stainZone(session.zoneId, 'feces');
  await stainZone(session.zoneId, 'feces');
  // On the person. Feet, not legs — their legwear is round their ankles, which
  // is exactly why this lands where it lands. Gloves-style rule applies: shoes
  // take it if they're wearing any.
  await stainCreatureBodyPart(player, 'feces', 'feet');

  broadcast(session.zoneId, {
    type: 'zone_event',
    message: `<span style="color:var(--red)">The ${furniture.name} overflows. ${player.handle} is standing in it, and shortly so is everyone else.</span>`,
  }, player.id);
  emit('bodily.sfx', { zoneId: session.zoneId, playerId: player.id, cue: 'flush', intensity: 1 });
  // Same charge as any other public mess — the room is now fouled and somebody
  // watched you do it. Witness-gated by surveillance like every other emit.
  emit('bodily.publicRelief', { player, zoneId: session.zoneId });
  reactBystanderNpc(session.zoneId, 'poop', broadcast);

  return `\n<span style="color:var(--red)">${pick(OVERFLOW_SELF)}</span>`
    + `\n<span class="text-dim">(It needed flushing about ${TOILET_CAPACITY} visits ago. The floor needs a mop now too.)</span>`;
}

// A peed-/pooped-on NPC yells about it.
function antagonizeNpc(player, npc, mode, broadcast) {
  const line = pick(mode === 'pee' ? NPC_PEE_YELLS : NPC_POOP_YELLS);
  broadcast(player.current_zone, { type: 'zone_event', message: `${npc.name} shouts, "${line}"` });
}

// A random bystander NPC recoils at a public elimination.
function reactBystanderNpc(zoneId, mode, broadcast) {
  const npcs = getZoneNpcs(zoneId).filter(n => !n._dead);
  if (!npcs.length) return;
  const npc = pick(npcs);
  const line = pick(mode === 'pee' ? NPC_PEE_WITNESS : NPC_POOP_WITNESS);
  broadcast(zoneId, { type: 'zone_event', message: `${npc.name} ${line}` });
}

// ── Target resolution ────────────────────────────────────────────────────────

function creatureTarget(being, part = null) {
  return { kind: 'creature', being, isNpc: being._bkind === 'npc', isEnemy: being._bkind === 'enemy', part };
}

async function defaultTarget(player) {
  const toilet = getToilet(player.current_zone);
  return toilet ? { kind: 'toilet', furniture: toilet } : { kind: 'ground' };
}

// Resolve "on <name>" / "in <name>" / "on <name>'s <part>" to a target
// descriptor. Returns null for no args (caller falls back to the
// toilet-or-ground default), or a descriptor with kind 'ambiguous' |
// 'notfound' | 'toilet' | 'furniture' | 'creature'.
async function resolveBodilyTarget(args, player, dispatchType) {
  const str = args.join(' ').replace(/^(?:on|in|at)\s+/i, '').trim();
  if (!str) return null;

  // A carried vessel wins over everything else in the room, because "pee in the
  // bowl" can only sensibly mean the bowl you are holding. The product is an
  // ordinary ingredient item dropped inside it — see depositIntoVessel — so the
  // cooking plugin picks it up with no changes of its own.
  const vessel = await resolveInventoryItem(player, { tag: 'vessel', name: str, topLevel: true });
  if (vessel) return { kind: 'vessel', vessel };

  // "<name>'s <part>" — aim at a specific body part (e.g. "alice's face").
  const partMatch = str.match(/^(.+?)'s\s+(.+)$/i);
  const searchStr = partMatch ? partMatch[1].trim() : str;
  const part = partMatch ? partMatch[2].trim() : null;

  // Any creature in the zone — players, enemies, NPCs — in one SIFT pass.
  const candidates = [
    ...getZonePlayers(player.current_zone).filter(p => p.id !== player.id)
      .map(p => ({ ...p, name: p.handle, _bkind: 'player' })),
    ...getZoneEnemies(player.current_zone).map(e => ({ ...e, name: e.name, _bkind: 'enemy' })),
    ...getZoneNpcs(player.current_zone).filter(n => !n._dead).map(n => ({ ...n, name: n.name, _bkind: 'npc' })),
  ];
  const r = siftResolve(searchStr, candidates);
  if (r.type === 'ambiguous') {
    createSelectionState(player.id, r.candidates, { dispatchType, dispatchParam: 'target' });
    return { kind: 'ambiguous', selection: formatSelectionPage({ allCandidates: r.candidates, visibleIndex: 0, pageSize: 5 }) };
  }
  if (r.type === 'match') return creatureTarget(r.candidate, part);

  // Offline sleeping body (a valid poop victim).
  const { rows: sleepers } = await query(
    `SELECT * FROM players WHERE LOWER(handle) LIKE $1 AND current_zone=$2 AND offline_sleeping=TRUE LIMIT 1`,
    [`%${searchStr.toLowerCase()}%`, player.current_zone]
  );
  if (sleepers.length) return creatureTarget({ ...sleepers[0], name: sleepers[0].handle, _bkind: 'player' }, part);

  // Furniture — a toilet gets the fouled/flush treatment; anything else is fair game.
  // Substring match off the Map, exactly what `name ILIKE '%str%'` did.
  const needle = String(str).toLowerCase();
  const f = getZoneFurniture(player.current_zone)
    .find(x => (x.name || '').toLowerCase().includes(needle));
  if (f) return { kind: isToilet(f) ? 'toilet' : 'furniture', furniture: f };

  return { kind: 'notfound', str };
}

// ── Verbs (was commands/bodily.js) ───────────────────────────────────────────

async function cmdRelief(mode, args, player, broadcast) {
  const dispatchType = mode === 'pee' ? 'bodily.pee_target' : 'bodily.poop_target';
  const res = await resolveBodilyTarget(args, player, dispatchType);
  if (res?.kind === 'ambiguous') return { type: 'output', message: res.selection };
  if (res?.kind === 'notfound')  return { type: 'error',  message: `You don't see "${res.str}" here.` };
  const target = res || await defaultTarget(player);
  return startRelief(player, mode, target, broadcast);
}

const cmdPee  = (args, player, broadcast) => cmdRelief('pee',  args, player, broadcast);
const cmdPoop = (args, player, broadcast) => cmdRelief('poop', args, player, broadcast);

async function cmdFlush(args, player) {
  const rows = getZoneFurniture(player.current_zone).filter(isToilet);
  if (!rows.length) return { type:'error', message:`There's no toilet here to flush.` };
  // Was any toilet here actually fouled? Clear every toilet in the room so none
  // is left dirty — this wipes the pee, the poo, and thus the water contamination.
  // Residue counts: a scooped bowl still has fouled water in it, and moving that
  // water is the one thing only a flush does.
  const wasDirty = rows.some(r => isFouled(r.id) || isPeed(r.id) || isResidue(r.id));
  const wasOverflowing = rows.some(r => isOverflowing(r.id));
  for (const r of rows) { clearToiletFilth(r.id); flushedAt.set(r.id, Date.now()); }
  emit('bodily.sfx', { zoneId: player.current_zone, cue: 'flush' });
  plumbingChanged(player.current_zone);
  return {
    type: 'output',
    message: wasOverflowing
      ? `You flush, and hold your nerve while it decides. The level climbs, hesitates, and then goes down: all of it. <span class="text-dim">(The floor is still your problem.)</span>`
      : wasDirty
      ? `You flush. The mess swirls away and the water runs clean again.`
      : `You flush. The sound is deeply satisfying.`,
  };
}

// ── Taking it back out ───────────────────────────────────────────────────────
//
// A fouled toilet holds something, and until now the only thing you could do
// about it was flush it. This is the other option, and it exists because the
// filth ITEM already existed: `pee in <bowl>` / `poop in <bowl>` produce an
// ordinary inventory row (engine depositIntoVessel), so a scooped turd needs no
// new item, no new tag, and no changes to drop/put/stow/containers/cooking. It
// is the same `measure of filth` a bowl would have caught, arriving by a worse
// route.
//
// Two things make it a decision rather than a free pickup: it clears the toilet
// (you took the mess, so the bowl is clean and nobody is going to smell it in
// here anymore), and it goes on your HANDS. Gloves take it instead of your skin
// — stainCreatureBodyPart soaks the garment covering a part when there is one —
// which is a real reason to be wearing some.
export const FILTH_WORDS = /\b(poop|poo|shit|turd|crap|dump|stool|filth|leavings|deposit|log)\b/i;

async function cmdTakeFilth(args, player) {
  const str = args.join(' ').toLowerCase();
  if (!FILTH_WORDS.test(str)) return undefined;
  // "take shit from the toilet" is the same act as "take shit"; anything naming a
  // different source is somebody else's command.
  const source = str.split(/\bfrom\b/)[1];
  if (source && !/toilet|bowl|pan|latrine/.test(source)) return undefined;

  const here = getZoneFurniture(player.current_zone).filter(isToilet);
  if (!here.length) return undefined;                       // no toilet — fall through
  const fouled = here.find(f => isFouled(f.id));
  if (!fouled) {
    // A toilet IS here, so this was aimed at it. Answering beats falling through
    // to "Can't find "shit" here." — the player wants to know the bowl is empty.
    if (here.some(f => isPeed(f.id)) && !here.some(f => isResidue(f.id)))
      return { type: 'error', message: `There's nothing solid in the ${here[0].name} to take. Just piss, and you'd need a vessel for that.` };
    if (here.some(f => isResidue(f.id)))
      return { type: 'error', message: `There's nothing left in the ${here[0].name} to take. Only the water, and you're not that far gone yet.` };
    return { type: 'error', message: `The ${here[0].name} is empty. Small mercies.` };
  }

  const ok = await takeFilthInHand(player, 'feces', { from: 'toilet', scavenged: true });
  if (!ok) return { type: 'error', message: `You can't bring yourself to do it after all.` };
  // NOT a flush. You removed the mass; the water is exactly as foul as it was.
  scoopToilet(fouled.id);
  plumbingChanged(player.current_zone);

  const { rows: gloves } = await query(
    `SELECT i.name FROM player_inventory pi JOIN items i ON i.id=pi.item_id
      WHERE pi.player_id=$1 AND pi.is_equipped=1 AND pi.slot='hands' LIMIT 1`,
    [player.id]
  );
  // Always leaves a mark: on the glove if there's one, on the skin if there isn't.
  await stainCreatureBodyPart(player, 'feces', 'hands');
  emit('inventory.changed', { actor: player });

  sendToZone(player.current_zone, {
    type: 'zone_event',
    message: `${player.handle} reaches into the ${fouled.name} and takes something out of it.`,
  }, player.id);

  const handline = gloves.length
    ? `Your ${gloves[0].name} take the worst of it, which is the first time they've earned their keep.`
    : `<span style="color:var(--red)">It's on your hands now. Bare skin. You'll be able to smell yourself.</span>`;
  return {
    type: 'take',
    message: `You reach into the ${fouled.name} and lift out a measure of filth. It's warmer than you expected and heavier than it looks. The water it came out of stays exactly where it is, and stays exactly what it is. <span class="text-dim">(Flushing is a separate act.)</span>\n${handline}`,
  };
}

// ── Throwing it at somebody ──────────────────────────────────────────────────
//
// `throw <filth> at <someone>`. DELIBERATELY NOT a general throw mechanic: there
// is no such thing in the game (`throw` is an alias for `stow`, and it stays
// one), and inventing ballistics for every item is a system, not a joke. This is
// the filth-only version, and it's cheap because the landing is already built —
// `stainCreatureBodyPart` is the same call behind `shit on <someone>'s face`,
// including the rule that a worn garment takes it instead of skin.
//
// Registered as an input matcher so it only claims `throw X at Y`. A bare
// `throw <thing>` still reaches the stow alias, which is what every existing
// player has it bound to.
const THROW_MISS_LINES = [
  `It goes wide, hits the wall with a sound nobody in this room will forget, and slides.`,
  `You misjudge the weight entirely. It lands short, and it lands open.`,
  `It clips past them and breaks up on the floor behind.`,
];

// The item that was thrown decides what lands on them — the reverse of the map
// depositIntoVessel writes with, so piss thrown at somebody reads as piss.
const FILTH_BY_ITEM = { item_vessel_filth: 'feces', item_vessel_piss: 'urine', item_vessel_seed: 'ejaculate' };

async function cmdThrowFilth(args, raw, player, broadcast) {
  const m = raw.match(/^throw\s+(.+?)\s+at\s+(.+)$/i);
  if (!m) return undefined;
  const [, itemStr, targetStrRaw] = m;

  // Only filth is throwable. Anything else falls through to `stow`, which is
  // what `throw` has always meant — no existing muscle memory breaks.
  const row = await resolveInventoryItem(player, { tag: 'bodily_filth', name: itemStr.replace(/^(the|my|a)\s+/i, '').trim() });
  if (!row) return undefined;

  const targetStr = targetStrRaw.replace(/^the\s+/i, '').trim();
  const partMatch = targetStr.match(/^(.+?)'s\s+(.+)$/i);
  const searchStr = partMatch ? partMatch[1].trim() : targetStr;
  const part = partMatch ? partMatch[2].trim() : null;

  const candidates = [
    ...getZonePlayers(player.current_zone).filter(p => p.id !== player.id)
      .map(p => ({ ...p, name: p.handle, _bkind: 'player' })),
    ...getZoneEnemies(player.current_zone).map(e => ({ ...e, name: e.name, _bkind: 'enemy' })),
    ...getZoneNpcs(player.current_zone).filter(n => !n._dead).map(n => ({ ...n, name: n.name, _bkind: 'npc' })),
  ];
  const r = siftResolve(searchStr, candidates);
  if (r.type === 'ambiguous') {
    createSelectionState(player.id, r.candidates, { dispatchType: 'bodily.throw_target', dispatchParam: 'target', extra: { invId: row.inv_id, part } });
    return { type: 'output', message: formatSelectionPage({ allCandidates: r.candidates, visibleIndex: 0, pageSize: 5 }) };
  }
  if (r.type !== 'match') return { type: 'error', message: `You don't see "${searchStr}" here to throw it at.` };

  return landThrow(player, r.candidate, row, part, broadcast);
}

async function landThrow(player, target, row, part, broadcast) {
  const type = FILTH_BY_ITEM[row.item_id] || 'feces';
  const name = target.handle || target.name || 'them';

  // It leaves your hands whatever happens next — a miss is a miss, not a refund.
  if (row.quantity > 1) await query('UPDATE player_inventory SET quantity=quantity-1 WHERE id=$1', [row.inv_id]);
  else await query('DELETE FROM player_inventory WHERE id=$1', [row.inv_id]);
  emit('inventory.changed', { actor: player });

  // A flat one-in-four miss. No stat roll on purpose: there is no throwing skill
  // and inventing one for this would be the general mechanic this deliberately
  // isn't. It's a coin the game flips so the act isn't a guaranteed win.
  if (Math.random() < 0.25) {
    await stainZone(player.current_zone, type);
    broadcast(player.current_zone, { type: 'zone_event', message: `${player.handle} throws something at ${name} and misses.` }, player.id);
    return { type: 'output', message: pick(THROW_MISS_LINES) };
  }

  // Same landing as shitting on somebody: garment first, bare skin otherwise.
  // Only players carry the contamination columns — an NPC or enemy takes the
  // insult and the reaction, exactly as the relief path already handles them.
  if (target._bkind === 'player') await stainCreatureBodyPart(target, type, part);

  const where = part ? `${name}'s ${part}` : name;
  broadcast(player.current_zone, {
    type: 'zone_event',
    message: `${player.handle} throws a handful of filth at ${where}. It connects.`,
  }, player.id, target.id);
  if (target.handle) {
    broadcast(null, { type: 'output', message: `<span style="color:var(--red)">${player.handle} throws filth at you. It hits your ${part || 'chest'} and stays there.</span>` }, null, target.id);
  }

  if (target._bkind === 'npc') {
    broadcast(player.current_zone, { type: 'zone_event', message: `${target.name} shouts, "${pick(NPC_POOP_YELLS)}"` });
    // They will remember this one. The biggest single warmth hit in the plugin,
    // and cheap to justify: somebody threw shit at them.
    adjustRelation(player, target.id, { familiarity: 3, warmth: -35, reason: 'filth thrown' });
  }

  // The charge. Emitted, never raised here — surveillance owns the witness roll
  // and the star value, same as public relief and graffiti.
  emit('bodily.filthThrown', { player, target, zoneId: player.current_zone });

  return { type: 'output', message: `You throw it. It hits ${where} with a sound like a wet towel, and the room stops.` };
}

// SIFT replay for the ambiguous case — the candidates are always creatures.
registerAction({
  type: 'bodily.throw_target',
  handler: async ({ actor, params, context }) => {
    const row = await resolveInventoryItem(actor, { tag: 'bodily_filth' });
    if (!row) return { type: 'error', message: `You're not holding anything to throw.` };
    return landThrow(actor, params.target, row, params.part || null, context.broadcast);
  },
});

// A brief cosmetic badge after a shower — no mechanical tick, just a visible
// "Refreshed" status (same purely-visual pattern as weightbench's Exhausted).
registerStatusEffect({ name: 'refreshed', label: 'Refreshed', onTick() {} });

// Shower — the thorough clean, played as a short, unhurried ritual rather than a
// one-liner. `wash` (owned by the MIS plugin) rinses off dried fluid + blood at
// any sink/rain in a single line; a shower is the luxury version: hot water over
// three beats (~15s), and only at the end does it strip EVERYTHING — the pee/poop
// stains bodily itself produces (clothing_contamination + bare-skin soiled_state)
// as well as the dried fluid and blood — and leave you briefly Refreshed. Gated on
// a shower fixture in the zone (object_type='shower' / flags.shower / named).
const SHOWER_OPEN = `You twist the valve and step in. The water comes through hot and heavy, drumming across your shoulders, and steam climbs the glass until the room beyond it blurs.`;
const SHOWER_MID = [
  `You tip your head back and let it run over your face, through your hair, down your back. The day starts to come off you.`,
  `The heat gets into your shoulders and they finally drop. Lather, steam, a long breath out.`,
];
const SHOWER_STILL_ON = ` <span class="text-dim">(The water's still running: <span class="action-link" data-action="shower off" data-target="">shower off</span> when you're done.)</span>`;
const SHOWER_DONE_DIRTY = `Every trace of the day has gone down the drain. You feel human again.` + SHOWER_STILL_ON;
const SHOWER_DONE_CLEAN = `Nothing needed scrubbing, but the heat alone was worth the water bill.` + SHOWER_STILL_ON;
const SHOWER_BROKEN = `You step out of the water half-rinsed.`;
const SHOWER_OFF = `You turn the water off and step out, dripping on the floor.`;
const SHOWER_COLD = `The hot water runs out. It goes cold fast enough to make the decision for you, and you shut it off.`;

// The running water, as a loop for everybody in the room. Its id is the fixture's, so two showers side by side in a
// changing room are two voices and stopping one doesn't stop the other.
const SHOWER_BEAT_MS = 5000, SHOWER_CLEAN_BEATS = 3, SHOWER_MAX_BEATS = 24;   // clean at 15 s, hot water out at 2 min
const showerLoop = (fid) => ({
  id: `sfx_shower_run_${fid}`, name: 'sfx_shower_run', category: 'sfx', priority: 2,
  config: { gain: 0.55, layers: [
    { noiseMix: 1, filter: { type: 'bandpass', freq: 2600, q: 0.6 }, adsr: { a: 0.4, d: 0.2, s: 0.9, r: 0.8 }, gain: 0.22 },
    { noiseMix: 1, filter: { type: 'lowpass', freq: 700, q: 0.7 }, tremolo: { rate: 3.1, depth: 0.25 }, adsr: { a: 0.5, d: 0.2, s: 0.85, r: 0.9 }, gain: 0.16 },
    { noiseMix: 1, filter: { type: 'highpass', freq: 6000, q: 0.5 }, tremolo: { rate: 11, depth: 0.4 }, adsr: { a: 0.3, d: 0.2, s: 0.8, r: 0.6 }, gain: 0.05 },
  ] },
});
// furniture id -> { zoneId, by }: which showers are running. RAM only; a restart turns every tap off.
const showerRunning = new Map();

// Turn a player's shower off and forget the session. Keyed by player id so the logout hook can call it without a
// live player object. `why` picks the line that goes with it, returned (and sent, unless `quiet`).
function endShower(id, why = null, { quiet = false } = {}) {
  const s = showerSessions.get(id);
  if (!s) return null;
  showerSessions.delete(id);
  for (const t of s.timers) clearTimeout(t);
  clearInterval(s.iv);
  showerRunning.delete(s.furnId);
  sendToZone(s.zoneId, { type: 'audio_stop', scope: 'ambience', id: showerLoop(s.furnId).id });
  plumbingChanged(s.zoneId);
  const line = why === 'off' ? (s.cleaned ? SHOWER_OFF : SHOWER_BROKEN) : why === 'cold' ? SHOWER_COLD : why === 'left' ? (s.cleaned ? null : SHOWER_BROKEN) : null;
  if (line && !quiet) sendToPlayer(id, { type: 'output', private: true, message: line });
  return line;
}

// Each beat under the water: it soaks you (the topical substrate's wetting pass, so clothes left on get wet too),
// the ritual's lines go by, and after SHOWER_CLEAN_BEATS you're clean. The water runs until you turn it off, walk
// off, or the hot water runs out.
function showerBeat(player, session) {
  if (showerSessions.get(player.id) !== session) return;
  if (player.current_zone !== session.zoneId || player.offline_sleeping) { endShower(player.id, 'left'); return; }
  session.beats++;
  applyTopical(player, { fluid: 'water', potency: 0.45, source: 'The shower' }).catch(logErr);
  if (session.beats <= SHOWER_MID.length) sendToPlayer(player.id, { type: 'output', private: true, message: SHOWER_MID[session.beats - 1] });
  if (session.beats === SHOWER_CLEAN_BEATS) finishShower(player, session).catch(logErr);
  if (session.beats >= SHOWER_MAX_BEATS) endShower(player.id, 'cold');
}

async function cmdShower(player, args = []) {
  const word = String(args[0] || '').toLowerCase();
  const here = getZoneFurniture(player.current_zone).filter(isShower);
  if (word === 'off' || word === 'stop') {
    if (showerSessions.has(player.id)) return { type: 'output', private: true, message: endShower(player.id, 'off', { quiet: true }) };
    // somebody else's: you can reach in and shut it off on them
    const theirs = here.map((f) => showerRunning.get(f.id)).find(Boolean);
    if (!theirs) return { type: 'error', message: here.length ? `The shower isn't on.` : `There's no shower here.` };
    if (theirs.npc) { npcShowerOff(theirs.by); return { type: 'output', message: `You reach in and turn the water off on them.` }; }
    endShower(theirs.by);
    sendToPlayer(theirs.by, { type: 'output', private: true, message: `${player.handle} reaches in and turns your water off.` });
    return { type: 'output', message: `You reach in and turn the water off on them.` };
  }
  if (!here.length) return { type:'error', message:`There's no shower here.` };
  if (showerSessions.has(player.id)) return { type:'error', message:`You're already under the water.` };
  const f = here.find((x) => !showerRunning.has(x.id));
  if (!f) return { type: 'error', message: `Somebody's already in it.` };

  const session = { zoneId: player.current_zone, furnId: f.id, timers: [], beats: 0, cleaned: false, iv: null };
  showerSessions.set(player.id, session);
  showerRunning.set(f.id, { zoneId: session.zoneId, by: player.id });
  sendToZone(session.zoneId, { type: 'audio_ambience', def: showerLoop(f.id) });
  emit('bodily.sfx', { zoneId: player.current_zone, playerId: player.id, cue: 'shower' });
  plumbingChanged(session.zoneId);
  session.iv = setInterval(() => showerBeat(player, session), SHOWER_BEAT_MS);
  applyTopical(player, { fluid: 'water', potency: 0.45, source: 'The shower' }).catch(logErr);
  sendToZone(session.zoneId, { type: 'zone_event', message: `${player.handle} turns the shower on.` }, player.id);
  return { type:'output', private:true, message: SHOWER_OPEN };
}

// Somebody came into a room with a shower running, or left one: start or stop its water for them.
on('zone.entered', ({ actor, zone, from }) => {
  if (!actor?.id) return;
  for (const [fid, r] of showerRunning) {
    if (r.zoneId === zone) sendToPlayer(actor.id, { type: 'audio_ambience', def: showerLoop(fid) });
    else if (r.zoneId === from) sendToPlayer(actor.id, { type: 'audio_stop', scope: 'ambience', id: showerLoop(fid).id });
  }
  // and walking out from under your own water turns it off
  const mine = showerSessions.get(actor.id);
  if (mine && mine.zoneId !== zone) endShower(actor.id, 'left');
});

// ── What ROOM draws (plugins/roomstage `room.plumbing`) ──────────────────────
// Per furniture id in a zone: a shower that's running, and a toilet's water (how high and how yellow, anything
// solid in it), a stream going into it, and when it was last flushed. RAM only, from the maps above.
const flushedAt = new Map();
const FLUSH_SHOWN_MS = 4000;
export function plumbingOf(zoneId) {
  const out = {};
  for (const f of getZoneFurniture(zoneId)) {
    if (isShower(f) && showerRunning.has(f.id)) out[f.id] = { shower: true, by: showerRunning.get(f.id).by };
    if (!isToilet(f)) continue;
    const st = stateOf(f.id), fl = flushedAt.get(f.id);
    if (fl && Date.now() - fl > FLUSH_SHOWN_MS) flushedAt.delete(f.id);
    const o = {};
    if (st) {
      const n = (st.pees || 0) + (st.poop || 0);
      o.level = Math.min(1, n / TOILET_CAPACITY);
      o.tint = st.peed ? Math.min(1, 0.35 + 0.15 * (st.pees || 0)) : 0;
      if (st.poop) o.poop = st.poop;
    }
    if (flushedAt.has(f.id)) o.flushed = flushedAt.get(f.id);
    for (const [pid, se] of toiletSessions) {
      if (se.flowing && se.target?.kind === 'toilet' && se.target.furniture?.id === f.id) o.stream = { by: pid, seated: !!se.seated, strength: se.pressure };
    }
    const nt = npcOnToilet.get(f.id);
    if (nt?.flowing) o.stream = { by: nt.by, seated: true, strength: nt.strength };
    if (Object.keys(o).length) out[f.id] = o;
  }
  return out;
}
function plumbingChanged(zoneId) { if (zoneId) emit('room.plumbingChanged', { zoneId }); }

// ── An NPC at the fixtures (plugins/ambient-life home-life.js, the trip to the bathroom) ──────────────────
// The same maps a player's use writes, so the bowl, the smell, the running water and ROOM's picture all read it
// and nothing downstream needs to know it was an NPC. No session, no clock of its own: the trip owns the timing
// and calls these at its beats. RAM only, like everything above.
const npcOnToilet = new Map();   // furniture id -> { by: npcId, zoneId, mode, flowing, strength }
const freeFixture = (f) => !showerRunning.has(f.id) && !npcOnToilet.has(f.id)
  && ![...toiletSessions.values()].some((se) => se.target?.furniture?.id === f.id);
// The fixture an NPC would use for `intent` in a zone: a toilet for pee/poop, a shower, a sink. Null when there's
// none free.
export function npcFixtureFor(zoneId, intent) {
  const want = intent === 'shower' ? isShower : intent === 'wash' || intent === 'teeth' ?(f) => f?.object_type === 'sink' || /\b(sink|basin)\b/i.test(f?.name || '') : isToilet;
  return getZoneFurniture(zoneId).find((f) => want(f) && freeFixture(f)) || null;
}
// Sat down on the bowl. A piss is heard and drawn as it goes; anything else goes in quietly and lands at the end.
export function npcSitToilet(npcId, zoneId, furnId, mode) {
  const pee = mode === 'pee', t = { by: npcId, zoneId, mode, flowing: pee, strength: 0.5 + Math.random() * 0.3 };
  npcOnToilet.set(furnId, t);
  if (pee) {
    emit('bodily.sfx', { zoneId, cue: 'stream_start', surface: 'water', intensity: t.strength });
    // the stream runs a while and tails off; they sit on a bit after it
    const end = setTimeout(() => {
      if (npcOnToilet.get(furnId) !== t || !t.flowing) return;
      t.flowing = false;
      emit('bodily.sfx', { zoneId, cue: 'stream_fade', surface: 'water', intensity: t.strength });
      plumbingChanged(zoneId);
    }, 6_000 + Math.random() * 5_000);
    end.unref?.();
  }
  plumbingChanged(zoneId);
}
// Done on the bowl: what went in stays in it, and most of the time they flush. True when they flushed.
export function npcLeaveToilet(npcId, { flush = true } = {}) {
  for (const [fid, t] of npcOnToilet) {
    if (t.by !== npcId) continue;
    npcOnToilet.delete(fid);
    if (t.mode === 'poop') emit('bodily.sfx', { zoneId: t.zoneId, cue: 'plop', surface: 'water' });
    else if (t.flowing) emit('bodily.sfx', { zoneId: t.zoneId, cue: 'stream_fade', surface: 'water', intensity: t.strength });
    foulToilet(fid, t.mode === 'poop' ? 'poop' : 'pee', t.zoneId);
    if (flush) {
      clearToiletFilth(fid);
      flushedAt.set(fid, Date.now());
      emit('bodily.sfx', { zoneId: t.zoneId, cue: 'flush' });
    }
    plumbingChanged(t.zoneId);
    return flush;
  }
  return false;
}
// The water on, for everybody in the room, as a player's is.
export function npcShowerOn(npcId, zoneId, furnId) {
  if (showerRunning.has(furnId)) return false;
  showerRunning.set(furnId, { zoneId, by: npcId, npc: true });
  sendToZone(zoneId, { type: 'audio_ambience', def: showerLoop(furnId) });
  emit('bodily.sfx', { zoneId, cue: 'shower' });
  plumbingChanged(zoneId);
  return true;
}
export function npcShowerOff(npcId) {
  for (const [fid, r] of showerRunning) {
    if (!r.npc || r.by !== npcId) continue;
    showerRunning.delete(fid);
    sendToZone(r.zoneId, { type: 'audio_stop', scope: 'ambience', id: showerLoop(fid).id });
    plumbingChanged(r.zoneId);
    return true;
  }
  return false;
}
// Whatever they had on or were sat on, given up: a trip cut short (a fight, a death) leaves no tap running.
export function npcDoneWithFixtures(npcId) {
  npcShowerOff(npcId);
  for (const [fid, t] of npcOnToilet) if (t.by === npcId) { npcOnToilet.delete(fid); plumbingChanged(t.zoneId); }
}

// The pay-off, applied only if the player stayed under the water the whole ritual.
async function finishShower(player, session) {
  session.cleaned = true;

  let cleaned = false;

  // Clothing stains (urine/feces) — clear every soiled slot.
  if (player.clothing_contamination && Object.keys(player.clothing_contamination).length) {
    player.clothing_contamination = {};
    await query(`UPDATE players SET clothing_contamination='{}'::jsonb WHERE id=$1`, [player.id]);
    cleaned = true;
  }

  // Bare-skin soiling + any dried fluid — a full rinse takes both. (These are
  // plain appearance_data fields read openly by appearance.js; clearing them
  // here is a rinse, not MIS logic — no cross-plugin coupling.)
  const ad = player.appearance_data || {};
  if (ad.soiled_state || ad.ejaculate_state) {
    ad.soiled_state = null;
    ad.ejaculate_state = null;
    player.appearance_data = ad;
    await query('UPDATE players SET appearance_data=$1 WHERE id=$2', [JSON.stringify(ad), player.id]);
    cleaned = true;
  }

  // Blood.
  if (player.covered_in_blood) {
    player.covered_in_blood = 0;
    await query('UPDATE players SET covered_in_blood=0 WHERE id=$1', [player.id]);
    cleaned = true;
  }

  // A shower is the most thorough wash in the game — it resets the hygiene clock
  // and the sweat with it.
  await markWashed(player);
  applyEffect(player, 'refreshed', 180); // ~3 min visible badge
  sendToPlayer(player.id, { type:'output', private:true, message: cleaned ? SHOWER_DONE_DIRTY : SHOWER_DONE_CLEAN });
}

// An unflushed toilet reads that way on a look, until someone flushes it.
export const hooks = {
  // What the Room Stage's card offers. A shower and a toilet are matched by name too, so no flag gates these.
  'room.plumbing': (zoneId) => plumbingOf(zoneId),
  'furniture.acts': (f) => (isShower(f) ? [{ verb: 'shower', bare: true }] : isToilet(f) ? [{ verb: 'pee' }, { verb: 'poop' }, { verb: 'flush' }] : undefined),
  // An unflushed toilet has no floor stain — the mess is in the bowl — so
  // nothing else would ever report it. It's also the single most useful thing
  // smell can tell you before you decide to use one.
  'zone.smells': (zone) => {
    const here = getZoneFurniture(zone.id).filter(isToilet);
    const out = [];
    // A fouled bowl is also a peed-in one (see foulToilet), so the piss line is
    // suppressed underneath it — the stronger line already covers it, and two
    // entries for one bowl reads like two bowls.
    const anyFouled = here.some(f => isFouled(f.id));
    if (here.some(f => isOverflowing(f.id))) {
      // A bowl that has given up is not the same smell as a bowl somebody left.
      // Strongest thing the plugin can contribute, and it should be: you can
      // smell this one from the doorway, which is the warning.
      out.push({ text: 'a toilet that has stopped coping, and the floor around it', strength: 10, source: 'feces' });
    } else if (anyFouled) {
      out.push({ text: "a toilet somebody used and didn't flush", strength: 9, source: 'feces' });
    } else if (here.some(f => isResidue(f.id))) {
      // Weaker than an unflushed deposit, and worded to say why: the mass is gone
      // and the water it sat in is not. Only reported when nothing worse is here,
      // so a room with one scooped bowl and one fouled one reports the fouled one.
      out.push({ text: 'a bowl of water that something was recently taken out of', strength: 6, source: 'feces' });
    }
    if (!anyFouled && here.some(f => isPeed(f.id))) {
      out.push({ text: 'stale piss standing in a bowl', strength: 7, source: 'urine' });
    }
    return out;
  },
  'furniture.describe': (f) => {
    // A shower says what it is for. `shower` was reachable only from inside the
    // `use shower` panel, which a player has to already suspect exists, and `clean`
    // belongs on the same fixture because a bathroom is the room you wash
    // yourself in AND the room you wash. Both are offered on sight.
    if (isShower(f)) {
      return `<span class="text-dim">${teachVerb('shower')} to get under it. ${teachVerb('clean')} for the floor.</span>`;
    }
    if (!isToilet(f)) return undefined;
    const lines = [];
    if (isOverflowing(f.id)) lines.push(`It's full to the brim and past it. The next person to use this is going to regret it, and so is the floor.`);
    else if (isFouled(f.id)) {
      const n = stateOf(f.id).poop;
      lines.push(n > 1
        ? `Nobody has flushed this in a while. You can count the visits.`
        : `Someone left a grim deposit behind and never flushed.`);
    }
    else if (isResidue(f.id)) lines.push(`Whatever was in here has been taken out of it. The water it was sitting in hasn't gone anywhere, and it's the wrong colour.`);
    else if (isPeed(f.id))   lines.push(`The bowl is full of stale, unflushed piss.`);
    return lines.length ? `<span style="color:var(--red)">${lines.join(' ')}</span>` : undefined;
  },
};

// ── Contaminated water ───────────────────────────────────────────────────────
// A toilet keeps its water_source capability (you can still drink/fill from it),
// but once it's been peed/pooped in and not flushed, that water is foul. The
// fouled/peed state lives in the runtime Sets above; the water + fillable plugins
// don't import them — they ask over the action registry. Drinking foul water
// still slakes thirst (you did swallow it), but you catch something for it.

// Dysentery from foul water: nausea comes in waves, not a per-second drip.
// Every ~20s a bout hits, draining stamina AND HP together. It's miserable but
// never lethal on its own — cramps leave you doubled over, not dead.
registerStatusEffect({
  name: 'sick',
  label: 'Sick',
  onTick(player) {
    // Hold off ~20s between bouts so the log isn't spammed every tick.
    player._sickWaveIn = (player._sickWaveIn ?? 20) - 1;
    if (player._sickWaveIn > 0) return undefined;
    player._sickWaveIn = 20;

    const parts = [];
    const staBefore = player.stamina ?? (player.stamina_max ?? 100);
    const sta = Math.max(0, staBefore - 15);
    if (sta < staBefore) { parts.push(`-${staBefore - sta} STA`); player.stamina = sta; }

    // Floor at 1 — sickness can lay you low but won't be the thing that kills you.
    const hp = Math.max(1, player.hp - 6);
    if (hp < player.hp) { parts.push(`-${player.hp - hp} HP`); player.hp = hp; }

    if (!parts.length) return undefined;
    return `A wave of nausea doubles you over: your stomach cramps and heaves. (${parts.join(', ')})`;
  },
});

// Query: is this toilet (by furniture id) currently fouled? Returns booleans so a
// caller can tailor the flavour ("piss", "worse") without touching the Sets.
registerAction({
  type: 'bodily.toiletContamination',
  handler: ({ params }) => {
    const id = params.furnitureId;
    // `fouled` is the WATER question, not the "is there a turd in it" question —
    // which is why scooped-but-unflushed still answers true. Callers (water,
    // fillable) ask "is this safe to drink", and the answer did not change when
    // somebody lifted the solid out of it.
    return {
      type: 'data',
      fouled: isFouled(id) || isResidue(id),
      peed: isPeed(id),
    };
  },
});

// Effect: swallow foul water. Applies the sickness and returns the flavour line
// (tailored by which contamination is present). Callers append it to their own
// "you drink" message.
registerAction({
  type: 'bodily.drinkContaminated',
  handler: ({ actor, params }) => {
    applyEffect(actor, 'sick', 40);
    const worse = params.fouled;
    return {
      type: 'data',
      message: worse
        ? `<span style="color:var(--red)">It's fouled with someone's leavings. You gag it down anyway. Your gut lurches in protest: this was a mistake.</span>`
        : `<span style="color:var(--red)">The water is warm, stale, and reeks of piss. You drink it anyway, and immediately regret it.</span>`,
    };
  },
});

// SIFT selection replays for the on-creature variants (candidates are always
// creatures — players/enemies/NPCs — so the pick is a creature target).
registerAction({
  type: 'bodily.pee_target',
  handler: ({ actor, params, context }) => startRelief(actor, 'pee', creatureTarget(params.target), context.broadcast),
});
registerAction({
  type: 'bodily.poop_target',
  handler: ({ actor, params, context }) => startRelief(actor, 'poop', creatureTarget(params.target), context.broadcast),
});

// ── `use toilet` / `use sink` panels ─────────────────────────────────────────
// (Previously dead code — commands/bodily.js exported bodilyUseHandler but
// nothing ever called it. Wired here as a self-gated `use` specialized action.)

async function cmdUseToilet(player) {
  const t = getToilet(player.current_zone);
  if (!t) return undefined;

  const peeLink   = `<span class="action-link" data-action="pee" data-target="">pee</span>`;
  const poopLink  = `<span class="action-link" data-action="poop" data-target="">poop</span>`;
  const flushLink = `<span class="action-link" data-action="flush" data-target="">flush</span>`;

  let msg = `${t.name}\n${t.description}`;
  msg += `\n<span class="text-dim">Actions:</span> ${peeLink}  ${poopLink}  ${flushLink}`;

  // The one place the scoop is discoverable, and only while there's something in
  // there to scoop — an empty bowl shouldn't be advertising it.
  if (isFouled(t.id)) {
    msg += `  <span class="action-link" data-action="take" data-target="filth">take filth</span>`;
  }

  if (isMisActive(player)) {
    msg += `\n<span class="text-dim">The stall offers a moment of total privacy.</span>`;
  }

  return { type:'output', message: msg };
}

async function cmdUseSink(player) {
  const s = getZoneFurniture(player.current_zone)
    .find(f => f.object_type === 'sink' || !!f.flags?.water_source);
  if (!s) return undefined;

  const washHandsLink = `<span class="action-link" data-action="wash" data-target="hands">wash hands</span>`;
  const washLink      = `<span class="action-link" data-action="wash" data-target="">wash</span>`;

  let msg = `${s.name}\n${s.description}`;
  msg += `\n<span class="text-dim">Actions:</span> ${washHandsLink}  ${washLink}`;

  if (isMisActive(player)) {
    msg += `\n<span class="text-dim">The running water is cold and good for cleaning up after intimate encounters.</span>`;
  }

  return { type:'output', message: msg };
}

async function cmdUseShower(player) {
  const s = getZoneFurniture(player.current_zone).find(isShower);
  if (!s) return undefined;

  const showerLink = `<span class="action-link" data-action="shower" data-target="">shower</span>`;

  let msg = `${s.name}\n${s.description}`;
  msg += `\n<span class="text-dim">Actions:</span> ${showerLink}`;
  return { type:'output', message: msg };
}

export const specializedActions = [{
  verb: 'use',
  handler: async (args, raw, player) => {
    const target = args.filter(a => a !== 'on').join(' ').toLowerCase();
    if (!target) return undefined; // bare `use` stays with the inventory builtin
    if (target.includes('toilet')) return cmdUseToilet(player);
    if (target.includes('sink') || target.includes('faucet') || target.includes('tap')) return cmdUseSink(player);
    if (target.includes('shower')) return cmdUseShower(player);
    return undefined;
  },
}, {
  // `take shit` only means anything in a room with a toilet in it, so this is
  // self-gating and returns undefined everywhere else — an item on the floor
  // called anything at all still reaches the builtin. (`get` aliases to `take`
  // upstream, so both spellings arrive here.)
  verb: 'take',
  handler: async (args, raw, player) => cmdTakeFilth(args, player),
}];

// `fart` — deliberately, on purpose, in public.
//
// Scales on the same bowel pressure everything else does: barely need to go and
// you get a squeak, genuinely need to go and the room knows about it. The
// cooldown is the only thing stopping it being a spam button, and it's real time
// rather than a resource because the joke is the frequency, not the cost.
//
// It does NOT relieve pressure. You still have to find a toilet.
const FART_COOLDOWN_MS = 5 * 60 * 1000;

// Pushing your luck.
//
// Below the floor there is no risk at all — a fart on a comfortable gut is just
// a fart. Past it you are relying on equipment that is already telling you it
// wants a toilet, and the chance ramps to a coin-flip-ish 45% as you approach
// the involuntary-release ceiling. The player has been getting DIGESTIVE_PRESSURE
// warnings since 80/110, so nobody arrives here uninformed; choosing to fart
// anyway is the gamble, and losing it is the joke.
const FART_RISK_FLOOR = 0.75;   // ~82 of 110 — the same band the urgent messages fire in
const FART_MAX_RISK   = 0.45;

// Exported for the regression suite: the curve matters more than the roll.
export function fartRisk(pressure) {
  const p = Math.max(0, Math.min(1, Number(pressure) || 0));
  if (p <= FART_RISK_FLOOR) return 0;
  return ((p - FART_RISK_FLOOR) / (1 - FART_RISK_FLOOR)) * FART_MAX_RISK;
}

// Which shape this one takes.
//
// The style NAME is a shared vocabulary, like a material token — bodily owns
// when each one can happen (a gameplay rule) and the prose that goes with it,
// the audio generator owns what it sounds like. Neither imports the other, and
// adding a style needs a line in both, which is honest: a new style genuinely
// needs a sound AND something for the room to read.
function rollFlatusStyle(pressure) {
  const ok = Object.keys(FART_STYLE_LINES).filter(k => {
    const l = FART_STYLE_LINES[k];
    return pressure >= (l.min ?? 0) && pressure <= (l.max ?? 1);
  });
  return ok.length ? pick(ok) : 'brassy';
}
const lastFart = new Map(); // playerId -> epoch ms

// The prose follows the SOUND. The audio system rolls a style from the pressure
// (squeak, drone, staccato, silent…) and reports which one it landed on, so the
// line the room reads matches what they just heard instead of being a separate
// random draw that contradicts it.
export const FART_STYLE_LINES = {
  brassy:   { min: 0.2,  max: 1,    self: `You brace, concentrate, and deliver.`,            zone: `{who} farts, with visible commitment.` },
  squeak:   { min: 0,    max: 0.55, self: `It comes out as a thin squeak. Undignified.`,     zone: `{who} emits a small, high squeak.` },
  drone:    { min: 0.5,  max: 1,    self: `It goes on. And on. You wait it out.`,            zone: `{who} produces a long, low note that doesn't seem to end.` },
  flutter:  { min: 0.3,  max: 1,    self: `A loose, flapping affair. Not your best work.`,   zone: `{who} lets out something loose and flapping.` },
  staccato: { min: 0.35, max: 1,    self: `It arrives in instalments. You count four.`,      zone: `{who} fires off a rapid volley.` },
  falter:   { min: 0.25, max: 0.9,  self: `A false start, a pause, then the real thing.`,    zone: `{who} starts, stops, then commits.` },
  silent:   { min: 0.2,  max: 1,    self: `Almost nothing. The room will find out shortly.`, zone: `{who} shifts their weight, and says nothing.` },
  ripper:   { min: 0.6,  max: 1,    self: `That one had real force behind it.`,              zone: `{who} tears one off with genuine violence.` },
};

async function cmdFart(args, player, broadcast) {
  const now = Date.now();
  const last = lastFart.get(player.id) || 0;
  const left = FART_COOLDOWN_MS - (now - last);
  if (left > 0) {
    const mins = Math.ceil(left / 60000);
    return { type: 'error', message: `You've nothing left in the tank. Give it ${mins} minute${mins === 1 ? '' : 's'}.` };
  }

  const pressure = pressureOf(loadOf(player.digestive_load));
  lastFart.set(player.id, now);

  // THE GAMBLE. On a gut this full the muscle you are relying on is already
  // failing, and it does not always distinguish between the two jobs.
  const risk = BODILY_NEEDS ? fartRisk(pressure) : 0;
  if (risk > 0 && Math.random() < risk) {
    // Reuse the overflow path wholesale — same staining, same public shame, same
    // zeroed meter. A deliberate accident and an involuntary one are the same
    // event; only the reason differs.
    const shame = await involuntaryBowelRelease(player);
    await query('UPDATE players SET digestive_load=$1 WHERE id=$2', [player.digestive_load, player.id]);
    // It still made a noise on the way out.
    emit('bodily.sfx', { zoneId: player.current_zone, playerId: player.id, cue: 'fart', intensity: pressure, style: 'flutter' });
    taintAir(player.current_zone, 'fart');
    return { type: 'output', message: `You commit. It wasn't only gas.\n${shame}` };
  }

  // Below about a quarter full there is simply nothing to work with, and trying
  // is its own small humiliation.
  const empty = pressure < 0.22;
  // Roll the STYLE here rather than in the audio layer, so the prose and the
  // sound are the same event. The audio plugin is handed the result.
  const style = rollFlatusStyle(empty ? 0.1 : pressure);
  const line = FART_STYLE_LINES[style] || FART_STYLE_LINES.brassy;
  // Getting away with it is the only warning the system gives, and it's enough:
  // the player now knows the risk band exists and roughly where they are in it.
  const closeCall = risk > 0
    ? `\n<span style="color:var(--red)">That was closer than it needed to be. Find a toilet.</span>`
    : '';
  const self = (empty ? `You push. Nothing arrives but a thin, apologetic hiss.` : line.self) + closeCall;

  emit('bodily.sfx', { zoneId: player.current_zone, playerId: player.id, cue: 'fart', intensity: empty ? 0.1 : pressure, style });
  taintAir(player.current_zone, 'fart');
  sendToZone(player.current_zone, {
    type: 'zone_event',
    message: empty
      ? `${player.handle} strains at nothing in particular.`
      : line.zone.replace('{who}', player.handle),
  }, player.id);

  return { type: 'output', message: self };
}

// `vomit` — bring it back up on purpose.
//
// The cure food poisoning never had. Purging takes the rest of the stomach with
// it (hunger, water, digestive load) and cuts what's left of a bout in half, so
// it's the right call straight after a spoiled mouthful and a poor one on a
// full belly of good food. Over a toilet it goes in the bowl; anywhere else it
// goes on you and the floor, and the room sees it, same as an episode.
const VOMIT_COOLDOWN_MS = 60 * 1000;
const lastVomit = new Map();

export async function cmdVomit(player) {
  const now = Date.now();
  const left = VOMIT_COOLDOWN_MS - (now - (lastVomit.get(player.id) || 0));
  if (left > 0) return { type: 'error', message: `Your throat is raw. Give it ${Math.ceil(left / 1000)} seconds.` };
  lastVomit.set(player.id, now);

  const bout = (player.statuses || []).find(s => s.name === 'food_poisoning');
  const staMax = player.stamina_max ?? 100;
  player.stamina = Math.max(0, (player.stamina ?? staMax) - 5);

  // Nothing in there to bring up.
  if (!bout && (player.digestive_load || 0) < 3) {
    sendToZone(player.current_zone, { type: 'zone_event', message: `${player.handle} retches, and nothing comes up.` }, player.id);
    return { type: 'output', message: 'You heave until your eyes water. Nothing comes up but a thread of bile.' };
  }

  player.hunger = Math.max(0, (player.hunger || 0) - 20);
  player.thirst = Math.max(0, (player.thirst || 0) - 6);
  player.digestive_load = (player.digestive_load || 0) * 0.3;
  let relief = 'You feel emptied out, and a little lighter.';
  if (bout) {
    bout.duration = Math.ceil(bout.duration / 2);
    preemptEpisode(player, 'vomit');   // the one that was coming, on your terms
    relief = 'The cramps ease off. The worst of it is out of you.';
  }

  // Chosen, so aimed: it goes on the floor, not on you. Only an episode you
  // didn't get ahead of (effects.js) lands on your clothes.
  const toilet = getZoneFurniture(player.current_zone).find(isToilet);
  let self;
  if (toilet) {
    self = `You get to the ${toilet.name} in time and bring everything up into it. ${relief}`;
    sendToZone(player.current_zone, { type: 'zone_event', message: `${player.handle} is noisily sick into the ${toilet.name}.` }, player.id);
  } else {
    stainZone(player.current_zone, 'vomit');
    self = `You lean well forward and bring it all up on the floor, clear of your shoes. ${relief}`;
    sendToZone(player.current_zone, { type: 'zone_event', message: `${player.handle} doubles over and is sick on the floor.` }, player.id);
  }
  await query('UPDATE players SET hunger=$1, thirst=$2, digestive_load=$3 WHERE id=$4',
    [player.hunger, player.thirst, player.digestive_load, player.id]);
  return { type: 'output', message: `${self}\n<span class="text-dim">Your stomach is empty and you're thirsty.</span>` };
}

export const commands = {
  vomit:    (args, raw, player) => cmdVomit(player),
  puke:     (args, raw, player) => cmdVomit(player),
  throwup:  (args, raw, player) => cmdVomit(player),
  fart:     (args, raw, player, broadcast) => cmdFart(args, player, broadcast),
  pee:      (args, raw, player, broadcast) => cmdPee(args, player, broadcast),
  urinate:  (args, raw, player, broadcast) => cmdPee(args, player, broadcast),
  piss:     (args, raw, player, broadcast) => cmdPee(args, player, broadcast),
  poop:     (args, raw, player, broadcast) => cmdPoop(args, player, broadcast),
  defecate: (args, raw, player, broadcast) => cmdPoop(args, player, broadcast),
  shit:     (args, raw, player, broadcast) => cmdPoop(args, player, broadcast),
  flush:    (args, raw, player)            => cmdFlush(args, player),
  shower:   (args, raw, player)            => cmdShower(player, args),
};

const TOILET_PEE_MSGS = [
  `You use the toilet. Relief washes over you.`,
  `You sit down and handle your business. Much better.`,
  `A long, satisfying stream. You feel significantly lighter.`,
];
const TOILET_POOP_MSGS = [
  `You take care of business. A profound sense of relief.`,
  `You use the facilities. The weight of the world, literally, lifts.`,
  `Done. You feel like a new person. Marginally.`,
];
const GROUND_PEE_MSGS = [
  `You relieve yourself on the ground.`,
  `You piss where you stand. No ceremony.`,
  `A long stream hits the concrete. Better out than in.`,
];
const GROUND_POOP_MSGS = [
  `You squat and take care of business on the ground. No one can judge you. (You can judge yourself.)`,
  `You find a spot, crouch, and handle it. Desperate times.`,
  `You take a shit on the ground. The post-singularity hasn't improved this experience.`,
];

const NPC_PEE_YELLS = [
  `What the: are you PISSING on me?! Get away, you animal!`,
  `AGH! Stop! That's disgusting: someone call the enforcers!`,
  `You filthy freak! I'll remember your face!`,
  `Is this a joke to you?! You're urinating on a person!`,
];
const NPC_POOP_YELLS = [
  `Oh god: are you... are you SHITTING on me?! GET OFF!`,
  `This is the worst day of my life. You absolute monster!`,
];

// Bystander disgust at a public elimination (emote form — no name-prefix "says").
const NPC_PEE_WITNESS = [
  `gags and turns away. "Did that freak just piss in the open?!"`,
  `stares in disgust. "There's a whole city and you pick HERE?"`,
  `covers their nose. "Absolutely revolting. Someone report this."`,
  `recoils. "Animals. We're surrounded by animals."`,
];
const NPC_POOP_WITNESS = [
  `retches. "Oh that's VILE: they're actually doing it right there!"`,
  `backs away, horrified. "I didn't need to see that. Ever."`,
  `shouts, "Public defecation! Someone call an enforcer!"`,
  `dry-heaves. "The smell. Oh god, the smell."`,
];

// A fart during the routine. TWO POOLS, because half of these lines were written
// with a porcelain bowl under them and then played over every other target: a man
// squatting in an alley was told his fart echoed off the bowl, and the street was
// told the noise came from "the toilet nearby" when there wasn't one in the
// district. The bowl is what makes those lines funny, and it's also what makes
// them a lie anywhere else. So the acoustics of a toilet live in their own pool
// and are only reachable from a toilet; everything below works squatting anywhere.
const FART_LINES = [
  { self: `You let one rip. No dignity in this position anyway.`,      zone: `An unmistakable trumpeting noise rings out nearby.` },
  { self: `A long, mournful fart announces your progress.`,            zone: `A long, mournful sound drifts from somewhere close by.` },
  { self: `Something squeaks out. You wince.`,                         zone: `A brief squeak carries through the air nearby.` },
];
export const _test = { get FART_LINES() { return FART_LINES; }, get FART_LINES_TOILET() { return FART_LINES_TOILET; } };
const FART_LINES_TOILET = [
  { self: `A fart escapes you, echoing off the bowl.`,                 zone: `A wet, echoing sound comes from the toilet nearby.` },
  { self: `The bowl turns a small noise into a large one. Acoustics.`, zone: `Something amplified and undignified rings out of the toilet.` },
];

const DIGESTIVE_PRESSURE = [
  `Your stomach shifts uncomfortably.`,
  `A low gurgling echoes from within you. You ignore it. It doesn't care.`,
  `Something inside you makes its demands known.`,
  `Your gut is sending you a very clear message.`,
  `The pressure building in your abdomen is becoming hard to ignore.`,
];

const HYDRATION_PRESSURE = [
  `You feel increasing internal pressure. Structural.`,
  `A growing sense of urgency develops somewhere you'd rather not think about.`,
  `Your bladder registers a formal complaint.`,
  `The pressure is reaching a point where it's affecting your concentration.`,
  `You really need to find a bathroom soon.`,
];

console.log('[bodily] Plugin loaded.');

// ── Washing somebody else ────────────────────────────────────────────────────
//
// `soap <target>` — the altruistic half of hygiene. Everything else in the system
// is something you do to yourself; this is the one verb that spends your own
// resource on another person's state, which is why it's worth having in a game
// this mean. It needs a water source in the room and a carried item tagged `soap`,
// and it consumes the soap whether the target is a player or an NPC.
//
// No consent gate beyond the obvious: this is help, it removes nothing but filth,
// and it can't be used on anyone hostile to you. A player target is told who did it.
async function consumeSoap(player) {
  const { rows } = await query(
    `SELECT pi.id, pi.quantity FROM player_inventory pi JOIN items i ON i.id = pi.item_id
      WHERE pi.player_id = $1 AND jsonb_exists(i.tags, 'soap') LIMIT 1`,
    [player.id]
  );
  if (!rows.length) return false;
  const row = rows[0];
  if (row.quantity > 1) await query('UPDATE player_inventory SET quantity=quantity-1 WHERE id=$1', [row.id]);
  else await query('DELETE FROM player_inventory WHERE id=$1', [row.id]);
  return true;
}

// Strip the visible filth off a creature (player or NPC) and reset their clock.
async function scrubCreature(target, isPlayer) {
  const ad = target.appearance_data || {};
  ad.soiled_state = null;
  ad.ejaculate_state = null;
  target.appearance_data = ad;
  target.clothing_contamination = {};
  target.covered_in_blood = 0;
  delete target._sweat;
  if (isPlayer) {
    await query(
      `UPDATE players SET appearance_data=$1, clothing_contamination='{}'::jsonb, covered_in_blood=0 WHERE id=$2`,
      [JSON.stringify(ad), target.id]
    ).catch(() => {});
    await markWashed(target);
  } else {
    target._hygieneSince = Date.now();   // NPCs keep hygiene in memory only
  }
}

async function cmdSoap(args, raw, player, broadcast) {
  const nameStr = args.filter(a => !['up', 'down', 'off'].includes(a)).join(' ')
    .replace(/^(the|my)\s+/i, '').trim();

  if (!getZoneFurniture(player.current_zone).some(isWaterSource)) {
    return { type: 'error', message: `You need running water for that.` };
  }

  // No target (or yourself) → wash yourself, which is what SOAP plainly means.
  // (It used to fall through here on the assumption mis owned a bare `soap`; mis
  // only registers `wash`, so bare `soap` reached no handler at all.)
  if (!nameStr || /^(me|myself|self)$/i.test(nameStr)) {
    if (!await consumeSoap(player)) return { type: 'error', message: `You have no soap.` };
    await scrubCreature(player, true);
    sendToZone(player.current_zone, {
      type: 'zone_event',
      message: `${player.handle} works a block of soap over themselves at the water.`,
    }, player.id);
    return { type: 'output', message: `You work the soap over yourself and rinse off. Clean: properly clean, the kind that lasts a while. <span class="text-dim">(A block of soap, well spent.)</span>` };
  }

  const others = getZonePlayers(player.current_zone).filter(p => p.id !== player.id);
  const npcs = getZoneNpcs(player.current_zone).filter(n => !n._dead);
  const r = siftResolve(nameStr, [...others.map(p => ({ ...p, name: p.handle })), ...npcs]);
  if (r.type !== 'match') return { type: 'error', message: `Soap who?` };

  const target = r.candidate;
  const isPlayer = others.some(p => p.id === target.id);
  const live = isPlayer ? others.find(p => p.id === target.id) : npcs.find(n => n.id === target.id);
  const name = isPlayer ? live.handle : live.name;

  if (!isPlayer && (live._combatTargetId === player.id || live.flags?.hostile)) {
    return { type: 'error', message: `${name} is in no mood to be washed.` };
  }

  if (!await consumeSoap(player)) {
    return { type: 'error', message: `You have no soap.` };
  }

  await scrubCreature(live, isPlayer);

  // An NPC remembers who did this. It is a small kindness and the substrate is
  // right there — this is one of the cheapest warmth moves in the game.
  if (!isPlayer) adjustRelation(player, live.id, { familiarity: 2, warmth: 6, reason: 'soap' });

  sendToZone(player.current_zone, {
    type: 'zone_event',
    message: `${player.handle} works a block of soap over ${name} until the worst of it comes off.`,
  }, player.id);
  if (isPlayer) {
    sendToPlayer(live.id, { type: 'output', message: `${player.handle} scrubs you down. You come out the other side clean, and oddly moved.` });
  }
  return { type: 'output', message: `You scrub ${name} down. It takes a while, and a whole block of soap, and they look like a different person at the end of it.` };
}

commands.soap  = cmdSoap;
commands.scrub = cmdSoap;

// `throw <filth> at <someone>` — an input matcher, not a command, because `throw`
// is an alias for `stow` and must stay one. This claims only the `X at Y` shape,
// and only when X resolves to something tagged `bodily_filth`; everything else
// falls through untouched.
registerInputMatcher(/^throw\s+.+\s+at\s+.+/i, (args, raw, player, broadcast) => cmdThrowFilth(args, raw, player, broadcast), 'bodily');

// Deliberately NOT a specializedAction: registering it put a SOAP button on the
// smartbar beside every sink in the world, which is far too much prominence for a
// verb this incidental. Discovered via the soap item's own description instead.
