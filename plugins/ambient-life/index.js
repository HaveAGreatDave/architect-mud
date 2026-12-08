// ambient-life — the city's daily routine.
//
// The engine's ambient pool (getRandomAmbient) is a flat, one-shot, theme-keyed
// list with no sense of *when* or *where* something belongs. This plugin is the
// layer that gives street zones a lived-in rhythm: the right vignette in the
// right place at the right time of day. Kids play by daylight; buskers set up at
// dusk; dogs bark two rooms over at any hour; a delivery drone whirs overhead and
// banks north. It's the world breathing.
//
// Content lives in the DB, never here — table `ambient_routines`, loaded into
// `routines` by loadRoutines() (at boot and after a dev edit). Each row is a
// vignette gated by day-phase, ambient_theme, weather, and/or an explicit zone
// allowlist, with an ordered `lines` array (one entry = a one-shot; several = a
// paced scene, like npc-banter). `loudness > 0` makes an audible routine bleed to
// neighbouring rooms through the same sound propagation the rest of the game uses.
// The library ships as content/ambient_routines files.
//
// Zones opt in with `flags.street_life` (the fishing/mining opt-in convention) so
// street life never sprays across the frozen bay or a quiet apartment — only the
// pedestrian hubs feel it.
//
// Two routines are *interactive* (`interactive` = 'tip' | 'order'): firing arms a
// short-lived per-zone opportunity and appends a clickable [Tip]/[Buy] link. The
// `tip` and `order` verbs resolve whatever opportunity is live in the player's
// room — no target to disambiguate, so no SIFT/Action needed.

import { schedule } from '../../server/engine/scheduler.js';
import { eligibleNpcs, registerBanterFrames } from '../../server/engine/npc-banter.js';
import { BANTER_FRAMES } from './banter-frames.js';
registerBanterFrames(BANTER_FRAMES);
import { world, getZonePlayers } from '../../server/engine/world.js';
import { query } from '../../server/models/db.js';
import { adjustSanity } from '../../server/engine/condition.js';
import { getEnvironmentState, getZoneWeatherType } from '../../server/engine/environment.js';
import { propagateSound } from '../../server/engine/sounds.js';
import { sendToZone, getBroadcast } from '../../server/engine/messaging.js';
import { adjustCredits } from '../../server/engine/economy.js';
import { foodLoad } from '../../server/engine/bodily.js';
import { commands as stripperCommands } from '../strippers/index.js';
import { homeLifeTick, bedtimeTeeth } from './home-life.js';
import { on as onEvent } from '../../server/engine/events.js';
// teeth before bed (server/engine/ai-behaviour.js AT_HOME_LIFE fires it as they undress)
onEvent('npc.bedtime', ({ npc, zoneId }) => { try { if (npc && zoneId) bedtimeTeeth(zoneId, npc); } catch (e) { console.error('[ambient-life] bedtime:', e.message); } });
import { remarksTick } from './remarks.js';   // NPCs saying something to the player near them, and hello on the way in
import './intrusion.js';   // registers the zone.entered "someone's in my flat" reaction
import './panic.js';       // registers the lock.hackAttempt "they're breaking in, I'm calling the police" reaction
import './eviction.js';    // registers the npc.lockup "you don't belong here, out" escort
import { shelterFromWeather } from './shelter.js'; // a bad day sends people home (npc.homeward)
import './blackout.js';    // registers the zone.power.changed "the lights just went" reaction
import { randInt } from '../../server/engine/util.js';

// ── Tunables ──────────────────────────────────────────────────────────────────
const START_CHANCE     = 0.5;             // per eligible zone, per tick
const ZONE_COOLDOWN_MS  = [90_000, 180_000]; // quiet spell after a scene ends (min..max)
const TURN_GAP_MS       = [3500, 6500];   // delay between lines of a paced vignette
const MAX_LINES         = 4;              // cap a vignette's length
const OPPORTUNITY_TTL_MS = 120_000;       // how long a tip/order stays clickable

// Interactive payouts (the mechanic's own flavour + effect — deliberately fixed,
// so the buy result always matches the one interactive busker/cart it belongs to).
const TIP_PRICE   = 5;                     // credits into the busker's case
const TIP_SANITY  = 2;                     // a small moment of grace
const ORDER_PRICE = 3;                     // credits for a hot skewer
const ORDER_HUNGER = 25;                   // hunger it restores

// ── Library (loaded from DB) ────────────────────────────────────────────────────
let routines = [];
let loaded = false; // true once a load has SUCCEEDED (0 rows still counts as loaded)

// Returns true if the query ran (so the tick stops retrying once the table's there,
// even when the library is legitimately empty). The engine loads the banter library
// with an explicit boot call; a plugin can't add one without editing boot, so we
// self-heal in the tick instead — retry until the DB pool is up and the query lands.
export async function loadRoutines() {
  try {
    const { rows } = await query(
      `SELECT id, category, themes, zones, phases, weather, lines, loudness, interactive, weight, enabled
         FROM ambient_routines ORDER BY sort_order, id`);
    routines = rows
      .filter(r => r.enabled !== false && Array.isArray(r.lines) && r.lines.length)
      .map(r => ({
        id: r.id,
        category: r.category,
        themes: Array.isArray(r.themes) ? r.themes : [],
        zones: Array.isArray(r.zones) ? r.zones : [],
        phases: Array.isArray(r.phases) ? r.phases : [],
        weather: Array.isArray(r.weather) ? r.weather : [],
        lines: r.lines,
        loudness: Number(r.loudness) || 0,
        interactive: r.interactive || null,
        weight: Number(r.weight) || 100,
      }));
    return true;
  } catch {
    routines = []; // table not applied / DB not ready yet — try again next tick
    return false;
  }
}

// ── Live interactive opportunities ──────────────────────────────────────────────
// zoneId → { kind:'tip'|'order', expiresAt, actedBy:Set } while a clickable
// busker/cart is present. Cleared on expiry (lazily) or when the scene rolls over.
const opportunities = new Map();

function liveOpportunity(zoneId, kind) {
  const opp = opportunities.get(zoneId);
  if (!opp || opp.kind !== kind) return null;
  if (opp.expiresAt < Date.now()) { opportunities.delete(zoneId); return null; }
  return opp;
}

// ── Per-zone scene bookkeeping ──────────────────────────────────────────────────
const zoneCooldown = new Map(); // zoneId → ts; no new scene before this
const activeScene  = new Set(); // zoneId with a paced vignette mid-run

const rand    = (arr) => arr[Math.floor(Math.random() * arr.length)];
const actionLink = (cmd, label) =>
  `<span class="action-link" data-raw-cmd="${cmd}" data-label="${label}">[${label}]</span>`;

// A zone that can host routine life right now: opted in, outdoors, and witnessed.
function isStreetZone(zone) {
  return zone && zone.flags?.street_life && !zone.is_interior && !zone.is_building && !zone.is_apartment;
}

// ── {npc} — a vignette about somebody who is actually here ────────────────────
//
// Most routines are the street talking to itself and name nobody. A line carrying
// `{npc}` is instead ABOUT a person: it needs a real, idle, present NPC to be
// about, and it is skipped entirely when there isn't one. Same token convention
// as npc-banter's weather/sports tokens, and the same eligibility predicate, so
// an NPC asleep in a doorway or on shift behind a counter is never the one
// described crouching over a bootlace in the road.
//
// The name is substituted ONCE per routine and reused across every line of a
// paced vignette, so a three-line scene stays about the same person.
const NPC_TOKEN = /\{npc\}/;

// Null-safe on `lines`: loadRoutines() only keeps rows that have them, but
// matches() is also called directly with hand-built routines, and a gate that
// throws on a missing field would take the whole tick down with it.
const needsNpc = (routine) => (routine?.lines || []).some(l => NPC_TOKEN.test(l));

function matches(routine, zone, phase, weather) {
  if (routine.zones.length && !routine.zones.includes(zone.id)) return false;
  if (routine.themes.length && !routine.themes.includes(zone.ambient_theme)) return false;
  if (routine.phases.length && !routine.phases.includes(phase)) return false;
  if (routine.weather.length && !routine.weather.includes(weather)) return false;
  if (needsNpc(routine) && !eligibleNpcs(zone.id).length) return false;
  return true;
}

function pickRoutine(zone, phase, weather) {
  const pool = routines.filter(r => matches(r, zone, phase, weather));
  if (!pool.length) return null;
  const total = pool.reduce((s, r) => s + r.weight, 0);
  let roll = Math.random() * total;
  for (const r of pool) { roll -= r.weight; if (roll <= 0) return r; }
  return pool[pool.length - 1];
}

// Emit one scenery line — through sound propagation if it's audible (so it bleeds
// muffled into neighbouring rooms), otherwise just to the room it happens in.
function emitLine(zoneId, text, loudness) {
  const html = `<span class="msg-ambient">${text}</span>`;
  // `flavour` — NPC business happening near you is scenery, so it is dropped at
  // the Display Mode `log` rung, where it would otherwise be read aloud on top of
  // everything the player needs to hear. The interactive routines in fireRoutine
  // are deliberately NOT marked: they carry a clickable opportunity, which makes
  // them a decision rather than a mood.
  if (loudness > 0) {
    const broadcast = getBroadcast();
    if (broadcast) propagateSound(zoneId, text, loudness, broadcast, true);
  } else {
    sendToZone(zoneId, { type: 'ambient', message: html, flavour: true });
  }
}

function startCooldown(zoneId) {
  zoneCooldown.set(zoneId, Date.now() + randInt(ZONE_COOLDOWN_MS[0], ZONE_COOLDOWN_MS[1]));
}

// Play a multi-line vignette line-by-line, re-checking the room still has an
// audience before each line so a scene doesn't perform to an empty street.
function playVignette(zoneId, lines, loudness) {
  activeScene.add(zoneId);
  let i = 0;
  const step = () => {
    if (i >= lines.length || !getZonePlayers(zoneId).length) {
      activeScene.delete(zoneId);
      startCooldown(zoneId);
      return;
    }
    emitLine(zoneId, lines[i++], loudness);
    if (i >= lines.length) { activeScene.delete(zoneId); startCooldown(zoneId); return; }
    setTimeout(step, randInt(TURN_GAP_MS[0], TURN_GAP_MS[1]));
  };
  step();
}

function fireRoutine(zoneId, routine) {
  // Interactive routines are a single setup line + a clickable opportunity.
  if (routine.interactive === 'tip' || routine.interactive === 'order') {
    opportunities.set(zoneId, { kind: routine.interactive, expiresAt: Date.now() + OPPORTUNITY_TTL_MS, actedBy: new Set() });
    const label = routine.interactive === 'tip' ? `Tip ₵${TIP_PRICE}` : `Buy a skewer ₵${ORDER_PRICE}`;
    sendToZone(zoneId, { type: 'ambient', message: `<span class="msg-ambient">${routine.lines[0]} ${actionLink(routine.interactive, label)}</span>` });
    startCooldown(zoneId);
    return;
  }
  // Resolve {npc} once for the whole routine. `matches()` already refused this
  // routine if the room had nobody eligible, but the tick and the fire are not
  // the same instant — an NPC can walk out in between — so a late miss drops the
  // vignette rather than printing the token at the player.
  let lines = routine.lines.slice(0, MAX_LINES);
  if (needsNpc(routine)) {
    const actor = rand(eligibleNpcs(zoneId));
    if (!actor) { startCooldown(zoneId); return; }
    lines = lines.map(l => l.replace(/\{npc\}/g, actor.name));
  }
  if (lines.length === 1) { emitLine(zoneId, lines[0], routine.loudness); startCooldown(zoneId); return; }
  playVignette(zoneId, lines, routine.loudness);
}

// ── Tick ────────────────────────────────────────────────────────────────────────
let ticking = false;
function routineTick() {
  if (ticking) return;
  // First ticks after boot: keep trying to load until the query lands, then act.
  if (!loaded) { loadRoutines().then(ok => { loaded = ok; }); return; }
  if (!routines.length) return;
  ticking = true;
  try {
    const now = Date.now();
    const { timePhase } = getEnvironmentState();

    // Only zones with a player in them are candidates (someone to witness it).
    const candidates = new Set();
    for (const player of world.players.values()) {
      if (player.current_zone) candidates.add(player.current_zone);
    }

    for (const zoneId of candidates) {
      if (activeScene.has(zoneId)) continue;                 // a vignette is mid-run
      if ((zoneCooldown.get(zoneId) ?? 0) > now) continue;   // resting
      const zone = world.zones.get(zoneId);
      if (!isStreetZone(zone) || !getZonePlayers(zoneId).length) continue;
      if (Math.random() > START_CHANCE) continue;
      // The sky over this street, not the day's word: rain only falls under a cell, so a
      // rain-gated routine (umbrellas, shop awnings) belongs to the streets it is falling on.
      const routine = pickRoutine(zone, timePhase, getZoneWeatherType(zoneId));
      if (routine) fireRoutine(zoneId, routine);
    }
  } finally {
    ticking = false;
  }
}

// Home life rides the same tick, so it inherits the same idle gating: no
// players anywhere means no candidates and no work for either half. Remarks too.
schedule('30s', () => { routineTick(); homeLifeTick(); remarksTick().catch((e) => console.error('[ambient-life] remarks:', e.message)); });

// ── Interactive verbs ─────────────────────────────────────────────────────────
// `order` resolves the food-cart opportunity in the room. `tip` is shared with the
// strippers plugin — a busker on the street and a dancer on a stage are the same
// verb in mutually-exclusive places. We win the verb (manifest `after:["strippers"]`)
// and delegate to the strip club when there's no busker here (the gametable `watch`
// router pattern — delegate by context, don't duplicate).

async function cmdBuskerTip(player, broadcast) {
  const opp = liveOpportunity(player.current_zone, 'tip');
  if (!opp) return { type: 'error', message: `There's no one here worth tipping.` };
  if (opp.actedBy.has(player.id)) return { type: 'error', message: `You've already tipped the busker.` };
  if (!(await adjustCredits(player, -TIP_PRICE, undefined, 'ambient:tip'))) return { type: 'error', message: `You dig for change and come up empty.` };
  opp.actedBy.add(player.id);
  adjustSanity(player, TIP_SANITY, 'busker_tip');
  await query('UPDATE players SET sanity=$1 WHERE id=$2', [player.sanity, player.id]).catch(() => {});
  broadcast(player.current_zone, { type: 'zone_event', message: `${player.handle} flips a few credits into the busker's open case.` }, player.id);
  return {
    type: 'tip',
    message: `You drop ₵${TIP_PRICE} into the case. The busker catches your eye and bends the next phrase just for you. (+${TIP_SANITY} Sanity)`,
    player_update: { credits: player.credits, sanity: player.sanity },
  };
}

async function cmdOrder(player, broadcast) {
  const opp = liveOpportunity(player.current_zone, 'order');
  if (!opp) return { type: 'error', message: `There's no cart here taking orders.` };
  if (!(await adjustCredits(player, -ORDER_PRICE, undefined, 'ambient:order'))) return { type: 'error', message: `You're a few credits short.` };
  player.hunger = Math.min(100, (player.hunger ?? 0) + ORDER_HUNGER);
  player.digestive_load = Math.min(120, (player.digestive_load ?? 0) + foodLoad(ORDER_HUNGER));
  await query('UPDATE players SET hunger=$1, digestive_load=$2 WHERE id=$3', [player.hunger, player.digestive_load, player.id]).catch(() => {});
  broadcast(player.current_zone, { type: 'zone_event', message: `${player.handle} buys a skewer off the cart and eats on the spot.` }, player.id);
  return {
    type: 'order',
    message: `You hand over ₵${ORDER_PRICE}. The skewer is charred, greasy, and exactly what you needed. (+${ORDER_HUNGER} Hunger)`,
    player_update: { hunger: player.hunger, credits: player.credits },
  };
}

export const commands = {
  // Busker tip if one's playing here; otherwise fall through to the strip club's tip.
  tip: (args, raw, player, broadcast) => {
    if (liveOpportunity(player.current_zone, 'tip')) return cmdBuskerTip(player, broadcast);
    if (stripperCommands?.tip) return stripperCommands.tip(args, raw, player, broadcast);
    return cmdBuskerTip(player, broadcast); // strippers absent → the busker miss line
  },
  order: (args, raw, player, broadcast) => cmdOrder(player, broadcast),
};

/**
 * Emit ONE line from a category, spoken by a named NPC, on demand.
 *
 * Built for the dead-drop courier, and the whole point is that it draws from the
 * SAME pool the ordinary tick draws from. A courier stashing something emits a
 * `handling` line; so do fourteen routines' worth of people who are not couriers
 * and are not doing anything. That is the rule the deniability rests on:
 *
 *   > A line is deniable if and only if non-couriers emit it more often than
 *   > couriers do.
 *
 * No amount of careful phrasing survives a line that only ever appears when a
 * stash happened — players would have it pinned inside a week and it would be a
 * notification with extra steps. So the caller does not get to supply prose, and
 * there is deliberately no way to ask for a line nobody else can produce.
 *
 * ⚠ The NPC is NAMED rather than resolved from the room, because the courier is
 * the actor and may well be the only eligible body present. Returns false when
 * the category has nothing enabled, which the caller must treat as "no line" and
 * never as "no stash".
 */
export function emitCategoryLine(zoneId, category, npcName) {
  if (!zoneId || !category) return false;
  const pool = routines.filter((r) => r.category === category && r.enabled !== false && Array.isArray(r.lines) && r.lines.length);
  if (!pool.length) return false;
  const routine = rand(pool);
  const line = String(rand(routine.lines) || '').replace(/\{npc\}/g, npcName || 'Somebody');
  if (!line) return false;
  emitLine(zoneId, line, routine.loudness);
  return true;
}

export const hooks = {
  // Offered as a HOOK rather than an import, because nothing in this codebase
  // imports across plugins — the same reason the ESP actions live inside
  // plugins/emergency. A caller that wants a line asks the world for one and does
  // not learn that ambient-life exists.
  'ambient.categoryLine': ({ zoneId, category, npcName }) => emitCategoryLine(zoneId, category, npcName),
  'npc.homeward': shelterFromWeather,
};

// Exposed for the regress suite.
export const _test = { matches, pickRoutine, liveOpportunity, opportunities, zoneCooldown, isStreetZone, setRoutines: (r) => { routines = r; }, emitCategoryLine };

console.log('[ambient-life] Plugin loaded.');
