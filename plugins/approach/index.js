// approach: people come up to you. Two cases:
//
//   - Out in public, somebody who knows you sees you arrive and comes over to say
//     hello. Not in a shop (they're working, or you're both shopping), not while
//     they're asleep, at work or on duty, and not every time: the better they know
//     you, the likelier, and each pair has a long cooldown.
//   - In their home, uninvited, the person who lives there wants to know what you're
//     doing there. A friend is welcomed; a stranger is told to get out. A forced
//     door is plugins/burglary's (the panic and the call to the cops), not this.
//
// Either way they speak first, out loud to the room, and your dialogue panel opens
// on what they said: a few answers to click, "Talk properly" for their dialogue
// tree, and the parley box to answer in your own words. Your typed answer is read
// as the answer to their question (parley's setAsked). In the log display mode the
// opener is a line in the log and `say` answers it.
//
// RAM only: cooldowns in Maps, no queries, no ticks. The trigger is `zone.entered`,
// which fires on every move, so the miss path is a few Map reads.

import { on } from '../../server/engine/events.js';
import { getZoneNpcs, getZone, getLivePlayer } from '../../server/engine/world.js';
import { getRelation, relationTier, relationAtLeast, adjustRelation } from '../../server/engine/relations.js';
import { isNpcAsleep, isNpcAtWork } from '../../server/engine/ai-behaviour.js';
import { ownsZone } from '../../server/engine/zone-filth.js';
import { isDwellingZone } from '../../server/engine/zone-tags.js';
import { isHomeOf } from '../../server/engine/home-rooms.js';
import { sendToPlayer, getBroadcast } from '../../server/engine/messaging.js';
import { setNpcMood, npcMoodOf } from '../../server/engine/npc-mood.js';
import { isAnimal, handlers as social } from '../../server/engine/commands/social.js';
import { loggedPanelsSync } from '../../server/engine/presentation.js';
import { escapeHtml } from '../../server/engine/html.js';
import { answer, beginTalk, partnerOf } from '../parley/index.js';
import { fillName, namedPool } from '../parley/names.js';
import { OPEN_PUBLIC, OPEN_HOME, HOME_REPLIES, PUBLIC_REPLIES } from './lines.js';

export const PREFIX = 'approach:';
const PAIR_COOLDOWN_MS = 30 * 60_000;     // one hello per person per half hour
const PLAYER_COOLDOWN_MS = 2 * 60_000;    // one approach of any kind per two minutes
const HOME_COOLDOWN_MS = 3 * 60_000;      // asked again if you're still in their home
const DELAY_MS = [1400, 2600];            // they notice you, then come over
export const CHANCE = { known: 0.12, familiar: 0.35, close: 0.6 };

const lastPair = new Map();     // `${playerId}|${npcId}` → at
const lastPlayer = new Map();   // playerId → at
const lastHome = new Map();     // `${playerId}|${zoneId}` → at
const forced = new Map();       // zoneId → at: a door forced here recently (burglary's)
const open = new Map();         // playerId → { npcId, kind, at }

let rand = Math.random;
export function _setRand(fn) { rand = fn || Math.random; }
export function _reset() { lastPair.clear(); lastPlayer.clear(); lastHome.clear(); forced.clear(); open.clear(); }

const first = (s) => String(s || '').split(/\s+/)[0] || 'Nobody';
// {name} is whatever they know you as (parley/names.js); lines that need it are left
// out while they don't.
const fill = (line, npc, player) => fillName(line, player, npc).replace(/\{first\}/g, first(npc.name));
const pickOf = (list) => list[Math.floor(rand() * list.length)];
const splitLine = (line) => { const m = /^\s*\*([^*]+)\*\s*(.*)$/.exec(line); return m ? { act: m[1].trim(), say: m[2].trim() } : { act: '', say: line.trim() }; };

const TERSE = new Set(['gruff', 'thug', 'stoic', 'quiet', 'mercenary']);
const ON_DUTY = new Set(['guard', 'police']);

// Who could come up to anybody at all.
function able(npc) {
  if (!npc || isAnimal(npc) || npc.flags?.parley === false || npc.flags?.approach === false) return false;
  if (npc.flags?.consort) return false;                  // plugins/consort owns them
  if (npc._heldBy) return false;                         // a plugin has them where they are: somebody locked in a cell can't come over, and it isn't their front room
  if (npc.flags?.personality === 'robot') return false;
  if (npc.npc_type === 'enemy' || npc.flags?.hostile) return false;
  if (isNpcAsleep(npc)) return false;
  const m = npcMoodOf(npc)?.m;
  return m !== 'afraid' && m !== 'angry';
}

// A shop: somebody's selling here, or the room says so.
function isShop(zone, npcs) {
  const f = zone?.flags || {};
  if (f.shop || f.storefront || f.shop_id || f.vendor) return true;
  return npcs.some((n) => n.npc_type === 'vendor' || n.vendor_inventory?.length || n.flags?.personality === 'vendor');
}

// The tier ladder for lines, falling toward neutral.
const LADDER = { close: ['close', 'familiar', 'known', 'stranger'], familiar: ['familiar', 'known', 'stranger'], known: ['known', 'stranger'], stranger: ['stranger'], wary: ['wary', 'stranger'], hostile: ['hostile', 'wary', 'stranger'] };
export function linesFor(table, tier, npc) {
  const reg = TERSE.has(npc?.flags?.personality) ? 'terse' : null;
  for (const t of LADDER[tier] || ['stranger']) {
    const pool = (reg && table[`${t}_${reg}`]) || table[t];
    if (pool?.length) return pool;
  }
  return table.stranger;
}

// ── Deciding ─────────────────────────────────────────────────────────────────

// → { npc, kind: 'home' | 'public', tier } for who comes up to a player who just
// arrived in a zone, or null. Pure apart from the cooldown Maps; `now` and `rand`
// are passed so regress can pin them.
export function whoApproaches(player, zoneId, { now = Date.now(), npcs = null, zone = null } = {}) {
  if (!player?.id || !zoneId) return null;
  if (now - (lastPlayer.get(player.id) || 0) < PLAYER_COOLDOWN_MS) return null;
  const here = (npcs || getZoneNpcs(zoneId) || []).filter(able);
  if (!here.length) return null;
  const z = zone || getZone(zoneId);

  // Their home, and you don't live here. A street or open ground isn't anybody's
  // home to defend, even when a vagrant's home_zone is the tile they sleep on.
  const outdoors = !!(z?.flags?.terrain || z?.flags?.street_life);
  // Nor is a counter or a duty desk: most of the cast has their post as home_zone, so ask isDwellingZone, as
  // home life and ambient-life's intrusion do, or an officer in the precinct lobby wants you out of his house.
  const residents = outdoors || !isDwellingZone(z) ? [] : here.filter((n) => isHomeOf(n, zoneId));
  if (residents.length && !ownsZone(zoneId, player.id) && !player.flags?.guest_of?.includes?.(zoneId)) {
    if (now - (forced.get(zoneId) || 0) < 10 * 60_000) return null;    // burglary has it
    if (now - (lastHome.get(`${player.id}|${zoneId}`) || 0) < HOME_COOLDOWN_MS) return null;
    // The one who knows you best speaks; a stranger's home, whoever's nearest the door.
    const ranked = residents.map((n) => ({ n, rel: getRelation(player, n.id) }))
      .sort((a, b) => (b.rel?.familiarity || 0) - (a.rel?.familiarity || 0));
    const { n, rel } = ranked[0];
    return { npc: n, kind: 'home', tier: relationTier(rel) };
  }

  if (isShop(z, here)) return null;
  // Out in public: somebody who knows you, isn't working, and hasn't said hello lately.
  let best = null;
  for (const n of here) {
    if (!outdoors && isHomeOf(n, zoneId)) continue;
    if (ON_DUTY.has(n.flags?.personality) || isNpcAtWork(n)) continue;
    const rel = getRelation(player, n.id);
    if (!relationAtLeast(rel, 'known')) continue;
    const tier = relationTier(rel);
    if (!CHANCE[tier]) continue;
    if (now - (lastPair.get(`${player.id}|${n.id}`) || 0) < PAIR_COOLDOWN_MS) continue;
    if (!best || (rel.familiarity || 0) > (best.rel.familiarity || 0)) best = { n, rel, tier };
  }
  if (!best || rand() >= CHANCE[best.tier]) return null;
  return { npc: best.n, kind: 'public', tier: best.tier };
}

// ── Speaking ─────────────────────────────────────────────────────────────────

function frame(npc, player, text, options, stage = '') {
  return {
    type: 'dialogue', npcId: PREFIX + npc.id, npcName: npc.name, npcSex: npc.sex || null,
    node: 'approach', text: escapeHtml(text), options, stage, mood: npcMoodOf(npc)?.m || null, parley: true,
  };
}

// The answers you can click, then Talk properly (not for a stranger in their home) and goodbye.
const optionsFor = (kind, tier, used = new Set()) => [
  ...(kind === 'home' ? HOME_REPLIES : PUBLIC_REPLIES).filter((o) => !used.has(o.id)).map((o) => ({ label: o.label, next: o.id })),
  ...(kind === 'home' && !relationAtLeast(tierRel(tier), 'familiar') ? [] : [{ label: 'Talk properly.', next: '__talk__' }]),
  { label: kind === 'home' ? "I'll go." : 'See you around.', next: '__end__' },
];
const tierRel = (tier) => ({ close: { familiarity: 20, warmth: 70 }, familiar: { familiarity: 8, warmth: 30 }, known: { familiarity: 3, warmth: 0 } }[tier] || { familiarity: 0, warmth: 0 });

// Come over and say it. `broadcast` is the room's.
export function approachNow(player, pick, broadcast) {
  const { npc, kind, tier } = pick;
  const now = Date.now();
  lastPlayer.set(player.id, now);
  if (kind === 'home') lastHome.set(`${player.id}|${player.current_zone}`, now);
  else lastPair.set(`${player.id}|${npc.id}`, now);

  const raw = fill(pickOf(namedPool(linesFor(kind === 'home' ? OPEN_HOME : OPEN_PUBLIC, tier, npc), player, npc)), npc, player);
  const line = splitLine(raw);
  if (kind === 'home') {
    const friendly = relationAtLeast(tierRel(tier), 'familiar');
    setNpcMood(npc, friendly ? 'surprised' : 'afraid', { i: friendly ? 0.4 : 0.6, secs: 90 });
  } else {
    setNpcMood(npc, 'happy', { i: 0.4, secs: 60 });
    adjustRelation(player, npc.id, { familiarity: 1, reason: 'approach:hello' });
  }
  const zone = player.current_zone;
  const arrive = kind === 'home' ? `${npc.name} turns and sees you.` : `${npc.name} spots you and comes over.`;
  broadcast?.(zone, { type: 'zone_event', message: line.act ? `${npc.name} ${line.act}` : arrive }, null);
  if (line.say) broadcast?.(zone, { type: 'output', message: `<span class="speech-line">${npc.name} says, "${escapeHtml(line.say)}"</span>` }, player.id);

  beginTalk(player, npc, kind === 'home' ? 'approach_home' : 'approach_public');
  open.set(player.id, { npcId: npc.id, kind, at: now, tier });
  if (loggedPanelsSync(player)) {
    sendToPlayer(player.id, { type: 'output', message: `<span class="speech-line">${npc.name} says to you, "${escapeHtml(line.say || '...')}"</span> <span class="msg-ambient">(Answer with <b>say</b>.)</span>` });
    return;
  }
  sendToPlayer(player.id, frame(npc, player, line.say || '...', optionsFor(kind, tier), line.act ? `${npc.name} ${line.act}` : arrive));
}

// A clicked answer → the next frame, or the end.
async function choose(player, npc, conv, choice) {
  if (choice === '__end__') {
    open.delete(player.id);
    const bye = conv.kind === 'home' && !relationAtLeast(tierRel(conv.tier), 'familiar') ? 'Good.' : 'See you.';
    return { type: 'dialogue_end', message: `<span class="speech-line">${npc.name} says, "${bye}"</span>` };
  }
  if (choice === '__talk__') {
    open.delete(player.id);
    return social.talk([npc.name], null, player, null);
  }
  const list = conv.kind === 'home' ? HOME_REPLIES : PUBLIC_REPLIES;
  const opt = list.find((o) => o.id === choice);
  if (!opt) return { type: 'dialogue_end', message: '' };
  let say, stage = '';
  if (opt.react) {
    // Home answers have their own consequence: a line by tier, warmth and mood.
    const r = opt.react(relationAtLeast(getRelation(player, npc.id), 'familiar'));
    say = fill(pickOf(r.lines), npc, player);
    if (r.warmth) adjustRelation(player, npc.id, { warmth: r.warmth, reason: `approach:${opt.id}` });
    if (r.mood) setNpcMood(npc, r.mood, { i: 0.6, secs: 120 });
    if (r.end) {
      open.delete(player.id);
      return { type: 'dialogue_end', message: `<span class="speech-line">${npc.name} says, "${escapeHtml(say)}"</span>` };
    }
  } else {
    // Public answers are said as words, so parley reads and answers them like typing.
    const out = answer(npc, player, opt.say || opt.label, { direct: true });
    say = out?.line?.say || '*nods.*';
    if (out?.line?.act) stage = `${npc.name} ${out.line.act}`;
  }
  conv.used = new Set([...(conv.used || []), choice]);
  const tier = relationAtLeast(getRelation(player, npc.id), 'familiar') ? 'familiar' : conv.tier;
  const options = optionsFor(conv.kind, tier, conv.used);
  return frame(npc, player, say, options, stage);
}

// ── Wiring ───────────────────────────────────────────────────────────────────

let roomBroadcast = null;   // regress sets its own; the server's is getBroadcast()
const bc = () => roomBroadcast || getBroadcast();
on('zone.entered', ({ actor, zone }) => {
  if (!actor?.id || !actor.handle || actor.npc_type || !bc()) return;     // players only
  if (partnerOf(actor)) return;                                    // already talking to someone
  const pick = whoApproaches(actor, zone);
  if (!pick) return;
  const wait = DELAY_MS[0] + rand() * (DELAY_MS[1] - DELAY_MS[0]);
  setTimeout(() => {
    const p = getLivePlayer(actor.id) || actor;
    if (p.current_zone !== zone) return;                                     // moved on
    if (!getZoneNpcs(zone).some((n) => n.id === pick.npc.id)) return;        // so did they
    approachNow(p, pick, bc());
  }, wait);
});
// A forced door is burglary's alarm, not a question at the door.
on('breakin.attempt', ({ unitZoneIds = [], entranceZoneId }) => {
  const now = Date.now();
  for (const z of [entranceZoneId, ...unitZoneIds]) if (z) forced.set(z, now);
});

export const hooks = {
  // Our own conversations come back here when an answer is clicked.
  'dialogue.synthetic': async ({ player, npcId, choice }) => {
    if (!player || typeof npcId !== 'string' || !npcId.startsWith(PREFIX)) return undefined;
    const conv = open.get(player.id);
    const npc = getZoneNpcs(player.current_zone).find((n) => n.id === npcId.slice(PREFIX.length));
    if (!conv || !npc || conv.npcId !== npc.id) { open.delete(player.id); return { type: 'dialogue_end', message: 'They\'ve gone.' }; }
    return choose(player, npc, conv, choice);
  },
};

export const commands = {};
export const _test = { whoApproaches, approachNow, choose, open, linesFor, isShop, setBroadcast: (b) => { roomBroadcast = b; } };
