// scenes: cutscenes in the room you walk into (client/shared/room-scene.js, client panels/room-scene.js).
//
// A scene is a media_graphics row of type 'scene', loaded once at boot. The first time you walk into its room while
// its `trigger.npc` is there and awake, the client is sent the scene and who's in it (`room_scene`); it plays it on
// the room as drawn, in GLASS on foot or on the Stage, and answers `scenedone <id>` when it's over (or skipped). That
// answer is what marks it seen (`scene_seen_<id>`, a player flag), so a scene that never got played plays next time.
// A client that can't draw the room answers `scenedone <id> text`, and the scene is told as prose.
//
// RAM only on the way in: `zone.entered` fires on every move, so the miss is a Map read, the flag is read off the
// hydrated cache (a player whose flags aren't loaded is left alone), and nothing is queried.

import { on } from '../../server/engine/events.js';
import { getZoneNpcs, getLivePlayer } from '../../server/engine/world.js';
import { sendToPlayer } from '../../server/engine/messaging.js';
import { setFlag } from '../../server/engine/flags.js';
import { isNpcAsleep } from '../../server/engine/ai-behaviour.js';
import { escapeHtml } from '../../server/engine/html.js';
import { packedRows } from '../../server/models/boot-pack.js';
import { parseScene, checkScene, sceneMarks, sceneTimeline, sceneProse } from '../../client/shared/room-scene.js';

const DELAY_MS = 900;          // after the move, so the room's view has gone out first
const RESEND_MS = 120000;      // a scene sent and not yet answered isn't sent again for this long
const flagOf = (id) => `scene_seen_${id}`;

const byId = new Map(), byZone = new Map();
const sentAt = new Map();      // `${player}|${scene}` -> ms

export function loadScenes(rows) {
  byId.clear(); byZone.clear();
  for (const row of rows || []) {
    if (row.type !== 'scene') continue;
    const doc = parseScene(row.content);
    if (!doc) continue;
    const bad = checkScene(doc);
    if (bad.length) { console.warn(`[scenes] ${row.id} left out: ${bad.join('; ')}`); continue; }
    doc.id = row.id;
    byId.set(row.id, doc);
    if (!byZone.has(doc.zone)) byZone.set(doc.zone, []);
    byZone.get(doc.zone).push(doc);
  }
}
try { loadScenes(await packedRows('media_graphics', 'SELECT id, name, type, content FROM media_graphics')); } catch (err) { console.error('[scenes] load error:', err.message); }

const seen = (player, id) => player?._flags instanceof Map ? player._flags.has(flagOf(id)) : true;
const castOf = (doc, npcs) => {
  const out = {};
  for (const [r, v] of Object.entries(doc.roles || {})) {
    if (!v.npc) continue;
    const n = npcs.find((x) => x.id === v.npc);
    if (n) out[r] = { id: n.id, name: n.name, sex: n.sex || null };
  }
  return out;
};
const youOf = (p) => ({ id: p.id, name: p.name || p.handle || 'you', sex: p.sex || null });

// The scene this player walking into this zone should see now, or null.
export function sceneFor(player, zoneId, npcs = getZoneNpcs(zoneId), now = Date.now()) {
  for (const doc of byZone.get(zoneId) || []) {
    if (doc.trigger?.once !== false && seen(player, doc.id)) continue;
    if (now - (sentAt.get(`${player.id}|${doc.id}`) || 0) < RESEND_MS) continue;
    const need = doc.trigger?.npc;
    const n = need ? npcs.find((x) => x.id === need) : null;
    if (need && (!n || isNpcAsleep(n))) continue;
    // every npc the scene casts has to be here
    if (Object.values(doc.roles || {}).some((v) => v.npc && !npcs.some((x) => x.id === v.npc))) continue;
    return doc;
  }
  return null;
}

export function sendScene(player, doc) {
  sentAt.set(`${player.id}|${doc.id}`, Date.now());
  sendToPlayer(player.id, { type: 'room_scene', scene: doc, cast: castOf(doc, getZoneNpcs(doc.zone)), you: youOf(player) });
}

on('zone.entered', ({ actor, zone }) => {
  if (!actor?.id || !actor.handle || actor.npc_type || !byZone.has(zone)) return;
  const doc = sceneFor(actor, zone);
  if (!doc) return;
  setTimeout(() => {
    const p = getLivePlayer(actor.id) || actor;
    if (p.current_zone !== zone || !sceneFor(p, zone)) return;
    sendScene(p, doc);
  }, DELAY_MS);
});

// The scene as prose, for a screen with no room drawn.
export function sceneText(doc, player) {
  const cast = { ...castOf(doc, getZoneNpcs(doc.zone)) };
  for (const [r, v] of Object.entries(doc.roles || {})) if (v.you) cast[r] = youOf(player);
  const tl = sceneTimeline(doc, sceneMarks(doc, null), { cast, seed: String(player.id) });
  return sceneProse(doc, tl, cast).map((l) => l.kind === 'say'
    ? `<span class="speech-line">${escapeHtml(l.who)} says, "${escapeHtml(l.text)}"</span>`
    : `<span class="scene-line">${escapeHtml(l.text)}</span>`).join('<br>');
}

// `scenedone <id> [skipped|text]`: the client's answer when a scene is over. Not typed by players.
async function scenedone(args, raw, player) {
  const [id, how] = args || [];
  const doc = byId.get(id);
  if (!doc) return { type: 'noop' };
  sentAt.delete(`${player.id}|${id}`);
  try { await setFlag('player', flagOf(id), how === 'skipped' ? 'skipped' : how === 'text' ? 'text' : 'seen', player); } catch (err) { console.error('[scenes] flag:', err.message); }
  if (how === 'text') return { type: 'output', message: sceneText(doc, player) };
  return { type: 'noop' };
}

// `rewatch`: a scene you've seen in this room, played again (its npcs have to be here).
async function rewatch(args, raw, player) {
  const docs = (byZone.get(player.current_zone) || []).filter((d) => seen(player, d.id));
  if (!docs.length) return { type: 'error', message: 'Nothing has happened here worth watching again.' };
  const npcs = getZoneNpcs(player.current_zone);
  const doc = docs.find((d) => Object.values(d.roles || {}).every((v) => !v.npc || npcs.some((n) => n.id === v.npc)));
  if (!doc) return { type: 'error', message: "Not everyone's here for that." };
  sendScene(player, doc);
  return { type: 'noop' };
}

export const commands = { scenedone, rewatch };
export const _test = { byId, byZone, sentAt, sceneFor, sceneText, loadScenes, flagOf };
