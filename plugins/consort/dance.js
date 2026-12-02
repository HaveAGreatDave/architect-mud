// A consort dances for their keeper.
//
// Strippers dance because they're at work (plugins/roomstage gives a dancer on shift the club's pole or its floor).
// A consort dances because their keeper is there: in one of their private rooms, awake, fed, on their feet, and
// either asked to (the keeper says so: "dance for me") or warmed up enough that they get up and do it anyway
// (arousal at AROUSED_AT, which index.js owns). They dance the club's set, the floor's, or the pole's where the room has
// one (a `stage` or `runway` piece: plugins/roomstage polePostsOf), and the hot half of it once they've half their
// layers off. What they dance is ROOM's (actor3d.js ACTOR_IDLES floorwork, floorHot, pole, poleHot): nothing here moves
// a bone, it only says where they stand and which set it is.
//
// All of it is RAM, like the rest of a consort's state: `_danceUntil` (asked, till when) and `_dancing` (as the room
// last heard it).

import { getZonePlayers, getZoneNpcs } from '../../server/engine/world.js';
import { sendToZone } from '../../server/engine/messaging.js';
import { emit } from '../../server/engine/events.js';
import { polePostsOf } from '../roomstage/index.js';
import { consortAsleep, needsOf } from './life.js';
import { renderLine } from './archetypes.js';

const ASKED_MS = 4 * 60_000;   // how long a dance they were asked for goes on
let AROUSAL = new Map(), AROUSED_AT = Infinity, layersOf = () => [], isPrivate = () => false;
const keeperInRoom = (npc, zoneId) => getZonePlayers(zoneId).some((p) => p.handle && p.handle === npc.flags?.devoted_to);
let keeperIn = keeperInRoom;
// index.js owns arousal, the line it turns at, the layers and which rooms are private: it hands them over at load
export function bindDance(o) {
  if (o.arousal) AROUSAL = o.arousal;
  if (Number.isFinite(o.arousedAt)) AROUSED_AT = o.arousedAt;
  if (o.layersOf) layersOf = o.layersOf;
  if (o.isPrivate) isPrivate = o.isPrivate;
  // (the regress suite says who's in the room: null puts it back)
  if ('keeperIn' in o) keeperIn = o.keeperIn || keeperInRoom;
}

const isConsort = (npc) => !!npc?.flags?.consort && !npc._dead;
// Whether they could dance here and now, asked or not: in their keeper's company in a room of their own, awake, not
// starving, on their feet, not fighting.
function free(npc, zoneId) {
  if (!isConsort(npc) || npc.zone_id !== zoneId || npc._combatTargetId) return false;
  if (npc.onFurniture || npc.sittingOn || (npc.posture && npc.posture !== 'standing')) return false;
  if (!(npc.zone_id === npc.home_zone || isPrivate(zoneId))) return false;
  if (consortAsleep(npc) || needsOf(npc).starving) return false;
  return keeperIn(npc, zoneId);
}
export function consortDancing(npc, zoneId, now = Date.now()) {
  return free(npc, zoneId) && (now < (npc._danceUntil || 0) || (AROUSAL.get(npc.id) || 0) >= AROUSED_AT);
}

// `room.npcStage` (plugins/roomstage, sync): a consort dancing stands at the room's pole if it has one and takes the
// club's set, the hot half once they've half their layers off.
export function danceStage(npc, zoneId, pieces, spec) {
  if (!isConsort(npc) || !consortDancing(npc, zoneId)) return undefined;
  const layers = layersOf(npc).length, hot = layers && (npc._clothingPeeled || 0) / layers >= 0.5;
  const post = polePostsOf(pieces || [], spec)[0];
  if (post) return { manner: hot ? 'poleHot' : 'pole', at: post.at, face: post.face, lift: post.lift, posture: 'standing' };
  return { manner: hot ? 'floorHot' : 'floorwork', posture: 'standing' };
}

// The consort tick's look at a room (index.js consortTick): a consort who's started or stopped dancing is sent to the
// room's people (room.peopleChanged), and one who gets up to dance on their own says so.
const STARTS = [
  '§ gets up, puts some music on, and starts to dance for you.',
  '§ stands up without a word and starts to move, slow, eyes on you.',
  '§ puts the music on low and dances, just for you.',
];
export function danceTick(zoneId, consorts) {
  const now = Date.now();
  for (const npc of consorts) {
    const on = consortDancing(npc, zoneId, now);
    if (on === !!npc._dancing) continue;
    npc._dancing = on;
    emit('room.peopleChanged', { zoneId });
    if (on && !(now < (npc._danceUntil || 0))) sendToZone(zoneId, { type: 'zone_event', message: `<span class="text-dim">${renderLine(STARTS[Math.floor(Math.random() * STARTS.length)], npc)}</span>` });
  }
}

// The keeper asking (`player.say`): "dance for me", "give me a dance", "show me some moves". Every consort of theirs in
// the room who's free to dances for ASKED_MS. True when somebody took it as meant for them.
export const DANCE_ASK = /\b(dance (for|with) me|give (me )?a dance|show me (a |some |your )?(dance|moves)|(will|would|can|could) you dance)\b|^\s*dance[.!?]*\s*$/i;
const YES = [
  '§ grins and gets up. "Thought you\'d never ask."',
  '§ laughs, puts the music on and starts to move.',
  '§ stands up slowly. "Sit back, then."',
];
export function askedToDance(player, text) {
  if (!player?.handle || !DANCE_ASK.test(String(text || ''))) return false;
  const zoneId = player.current_zone;
  if (!zoneId) return false;
  let any = false;
  for (const npc of getZoneNpcs(zoneId)) {
    if (!isConsort(npc) || npc.flags?.devoted_to !== player.handle || !free(npc, zoneId)) continue;
    npc._danceUntil = Date.now() + ASKED_MS;
    any = true;
    setTimeout(() => sendToZone(zoneId, { type: 'zone_event', message: `<span class="text-dim">${renderLine(YES[Math.floor(Math.random() * YES.length)], npc)}</span>` }), 700).unref?.();
  }
  if (any) { danceTick(zoneId, getZoneNpcs(zoneId).filter(isConsort)); }
  return any;
}
