// Proximity voice: players with voice on hear the others in the same room, and,
// quieter and muffled, the people in a room joined to theirs by an open way through.
// docs/proposals/proximity-voice.md (phases 1 and 2)
//
// The audio goes between the players' browsers (WebRTC) and never through this
// server. What the server does:
//   - decides who hears whom and tells each client its peers as `voice_peers`, from
//     RAM, on every move and when a door opens, shuts, locks or unlocks: `clear` for
//     the same room, `through` for a room next door the minimap would draw open
//     (shutStatus and lockedOnLink, movement-gates.js), with the exit it's heard through;
//   - forwards the connection messages (`voice_signal`) between paired players
//     only, so a client can't connect to someone it isn't paired with;
//   - hands each client the ICE servers: Cloudflare TURN credentials when
//     CF_TURN_KEY_ID and CF_TURN_API_TOKEN are set, Cloudflare's STUN alone when not;
//   - keeps the opt-in (`voice.on`) and the block list (`voice.blocks`) in player_flags.
//
// A guest can listen but not speak. Their peers are told `speak: false` and an
// honest client plays nothing from them; a guest's own client sends no microphone.
import { getLivePlayer, getZonePlayers, getZone, isEnterableFacade, getMapByParentZone, facadeStreetTile } from '../../server/engine/world.js';
import { sendToPlayer } from '../../server/engine/messaging.js';
import { on } from '../../server/engine/events.js';
import { getFlag, setFlag, clearFlag } from '../../server/engine/flags.js';
import { isGuest } from '../../server/engine/guest.js';
import { exitTargets } from '../../server/engine/exits.js';
import { shutStatus, lockedOnLink } from '../../server/engine/movement-gates.js';
import { schedule } from '../../server/engine/scheduler.js';

export const FLAG_ON = 'voice.on';
export const FLAG_BLOCKS = 'voice.blocks';
// A room's voice group. Each member hears the other 8; the 10th to arrive waits.
export const ROOM_CAP = 9;
const SIGNAL_MAX_BYTES = 16_000;
// How often the rooms of everyone with voice on are checked for a lock nobody announced.
const SWEEP = '10s';
// Each pair needs an offer and an answer (candidates ride inside them), so a full
// room is about 16 messages. This allows rejoining a few times in a few seconds.
const SIGNAL_BUCKET_CAP = 60;
const SIGNAL_REFILL_PER_SEC = 4;
const ICE_TTL_S = 86_400;
const STUN_ONLY = [{ urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.cloudflare.com:443'] }];

// playerId -> { sid, since, zone, blocks: Map<id, handle>, peers: Map<id, peer>, sent, bucket }
const active = new Map();
// playerId -> { servers, until }. Survives voice off and on, so toggling costs no fetch.
const iceCache = new Map();
let sidCounter = 0;
let warnedNoTurn = false;

// ── ICE servers ─────────────────────────────────────────────────────────────

export async function iceServersFor(playerId, now = Date.now()) {
  const cached = iceCache.get(playerId);
  if (cached && cached.until > now) return cached.servers;
  const keyId = process.env.CF_TURN_KEY_ID?.trim();
  const token = process.env.CF_TURN_API_TOKEN?.trim();
  if (!keyId || !token) {
    if (!warnedNoTurn) { warnedNoTurn = true; console.warn('[voice] CF_TURN_KEY_ID / CF_TURN_API_TOKEN unset: STUN only, so some pairs will not connect'); }
    return STUN_ONLY;
  }
  try {
    const res = await fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(keyId)}/credentials/generate-ice-servers`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ttl: ICE_TTL_S }),
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const body = await res.json();
    if (!Array.isArray(body?.iceServers)) throw new Error('no iceServers in the reply');
    // Refresh an hour before they lapse, so a long session never holds dead credentials.
    iceCache.set(playerId, { servers: body.iceServers, until: now + (ICE_TTL_S - 3600) * 1000 });
    return body.iceServers;
  } catch (e) {
    console.warn('[voice] TURN credentials failed, using STUN only:', e.message);
    return STUN_ONLY;
  }
}

// ── Who hears whom ──────────────────────────────────────────────────────────

// The voice group of a room: active players in it, first arrivals first, up to ROOM_CAP.
export function roomGroup(zoneId) {
  const here = getZonePlayers(zoneId).filter(p => active.has(p.id) && p.current_zone === zoneId);
  here.sort((a, b) => active.get(a.id).since - active.get(b.id).since || (a.id < b.id ? -1 : 1));
  return { members: here.slice(0, ROOM_CAP), waiting: here.slice(ROOM_CAP) };
}

const indoor = z => !!(z?.flags?.is_interior || z?.flags?.is_apartment);

// Where each exit of a room leads, as a walk would land (movement.js resolveFacadeTransit):
// through a facade into its building's entry room, or out of a building onto its street
// tile. `legs` are the links a body crosses on the way, which is where a door hangs.
export function exitLinks(zone) {
  const out = [];
  for (const dir of Object.keys(zone?.exits || {})) {
    for (const id of exitTargets(zone, dir)) {
      const to = getZone(id);
      if (!to || to.id === zone.id) continue;
      if (!isEnterableFacade(to)) { out.push({ dir, room: to.id, legs: [[zone, dir, to]] }); continue; }
      const inside = getMapByParentZone(to.id);
      if (zone.map_id === inside.id) {
        const street = facadeStreetTile(to);
        if (street) out.push({ dir, room: street, legs: [[zone, dir, to]] });
        continue;
      }
      const entry = getZone(inside.entry_zone_id);
      if (!entry) continue;
      // the front door is on the facade's link to the entry room (frontDoorOf)
      const inDir = Object.keys(to.exits || {}).find(d => exitTargets(to, d).includes(entry.id));
      out.push({ dir, room: entry.id, legs: [[zone, dir, to], ...(inDir ? [[to, inDir, entry]] : [])] });
    }
  }
  return out;
}

// Asked with no viewer, so it's the door as it stands for anybody: a resident's key or
// a shop's let-you-out-at-closing doesn't carry a voice through it.
const linkOpen = l => l.legs.every(([a, d, b]) => !lockedOnLink(null, a, d, b));

// The rooms next door that a voice carries to and from: joined by an exit each way, at
// least one way through open each way, and one side indoors (street to street is phase 3).
// Map roomId -> the exit it's heard through. Symmetric by construction: both sides ask
// the same two questions.
export function throughOf(zoneId) {
  const zone = getZone(zoneId), out = new Map();
  if (!zone) return out;
  for (const l of exitLinks(zone)) {
    if (out.has(l.room) || !linkOpen(l)) continue;
    const far = getZone(l.room);
    if (!far || !(indoor(zone) || indoor(far))) continue;
    if (!exitLinks(far).some(b => b.room === zone.id && linkOpen(b))) continue;
    // a shop shut for the night is shut to the street (commerce's shop hours, the shut seam)
    if (zone.map_id !== far.map_id && (shutStatus(null, zone) || shutStatus(null, far))) continue;
    out.set(l.room, l.dir);
  }
  return out;
}

// One pass's groups and links, worked out once however many people ask.
function pass() {
  const groups = new Map(), links = new Map();
  return {
    group: z => groups.get(z) || (groups.set(z, roomGroup(z)), groups.get(z)),
    through: z => links.get(z) || (links.set(z, throughOf(z)), links.get(z)),
  };
}

// What one player should hear, as the list `voice_peers` carries, and whether they're
// waiting for a place in a full room. Symmetric by construction: membership, links and
// blocks read the same from both sides.
function hearingOf(playerId, ctx) {
  const me = active.get(playerId), player = getLivePlayer(playerId);
  if (!me || !player) return { peers: [], full: false };
  const g = ctx.group(player.current_zone);
  if (!g.members.some(p => p.id === playerId)) return { peers: [], full: g.waiting.some(p => p.id === playerId) };
  const out = [], seen = new Set([playerId]);
  const add = (p, level, dir) => {
    if (seen.has(p.id)) return;
    seen.add(p.id);
    const them = active.get(p.id);
    if (me.blocks.has(p.id) || them.blocks.has(playerId)) return;
    out.push({ id: p.id, name: p.handle, sid: them.sid, level, ...(dir ? { dir } : {}), speak: !isGuest(p) });
  };
  for (const p of g.members) add(p, 'clear');
  for (const [room, dir] of ctx.through(player.current_zone)) for (const p of ctx.group(room).members) add(p, 'through', dir);
  return { peers: out, full: false };
}

export function peersOf(playerId) { return hearingOf(playerId, pass()).peers; }

// Recompute these rooms and every room next door to them, and send `voice_peers` to each
// active player there whose list changed. Sync and RAM only.
export function refreshAround(...zoneIds) {
  if (!active.size) return;
  const ctx = pass(), rooms = new Set();
  for (const z of zoneIds) {
    if (!z) continue;
    rooms.add(z);
    for (const l of exitLinks(getZone(z))) rooms.add(l.room);
  }
  for (const room of rooms) {
    const g = ctx.group(room);
    for (const p of [...g.members, ...g.waiting]) { const h = hearingOf(p.id, ctx); send(p.id, h.peers, h.full); }
  }
}
export const refreshZone = zoneId => refreshAround(zoneId);

function send(playerId, peers, full) {
  const me = active.get(playerId);
  if (!me) return;
  const key = JSON.stringify([peers, full]);
  me.peers = new Map(peers.map(p => [p.id, p]));
  const player = getLivePlayer(playerId);
  if (player) me.zone = player.current_zone;
  if (key === me.sent) return;
  me.sent = key;
  sendToPlayer(playerId, { type: 'voice_peers', peers, full });
}

// ── On and off ──────────────────────────────────────────────────────────────

function parseBlocks(raw) {
  try {
    const obj = raw ? JSON.parse(raw) : {};
    return new Map(Object.entries(obj && typeof obj === 'object' ? obj : {}));
  } catch { return new Map(); }
}

export async function enable(player) {
  const blocks = parseBlocks(await getFlag('player', FLAG_BLOCKS, player));
  const prev = active.get(player.id);
  const entry = {
    sid: ++sidCounter,
    since: prev?.since ?? Date.now(),
    zone: player.current_zone,
    blocks, peers: new Map(), sent: '',
    bucket: { tokens: SIGNAL_BUCKET_CAP, last: Date.now() },
  };
  active.set(player.id, entry);
  const iceServers = await iceServersFor(player.id);
  // Turned off, or reconnected, while the credentials were on their way.
  if (active.get(player.id) !== entry) return;
  sendToPlayer(player.id, { type: 'voice_on', sid: entry.sid, speak: !isGuest(player), iceServers });
  refreshAround(player.current_zone);
}

export function disable(playerId, { tell = true } = {}) {
  const me = active.get(playerId);
  if (!me) return;
  active.delete(playerId);
  if (tell) sendToPlayer(playerId, { type: 'voice_off' });
  refreshAround(me.zone);
}

// ── Signalling ──────────────────────────────────────────────────────────────

function bucketAllows(me, now = Date.now()) {
  const b = me.bucket;
  b.tokens = Math.min(SIGNAL_BUCKET_CAP, b.tokens + ((now - b.last) / 1000) * SIGNAL_REFILL_PER_SEC);
  b.last = now;
  if (b.tokens < 1) return false;
  b.tokens -= 1;
  return true;
}

// Forward one offer, answer or candidate. Returns why it was dropped, or null.
export function relaySignal(fromId, toId, data) {
  const me = active.get(fromId);
  if (!me) return 'off';
  if (typeof toId !== 'string' || !me.peers.has(toId) || !active.get(toId)?.peers.has(fromId)) return 'not paired';
  if (!data || typeof data !== 'object') return 'no data';
  if (JSON.stringify(data).length > SIGNAL_MAX_BYTES) return 'too big';
  if (!bucketAllows(me)) return 'rate';
  sendToPlayer(toId, { type: 'voice_signal', from: fromId, sid: me.sid, data });
  return null;
}

// ── Events ──────────────────────────────────────────────────────────────────

on('voice.signal', ({ playerId, to, data }) => { relaySignal(playerId, to, data); });

// Sync and RAM only: this runs on every move in the game.
on('zone.entered', ({ actor, zone, from }) => {
  if (!actor?.id || !active.has(actor.id)) return;
  refreshAround(from !== zone ? from : null, zone);
  // Not in the new room's set (a room the world doesn't hold): hear nobody.
  if (active.get(actor.id)?.zone !== zone) send(actor.id, [], false);
});

// A door opening, shutting, locking or unlocking changes who's heard through it. Some
// emitters say so before they set the door's state, so this waits for the stack to
// unwind, and a burst of them (a shop closing up) is one recompute.
const doorRooms = new Set();
let doorFlush = null;
function doorChanged(...zoneIds) {
  if (!active.size) return;
  for (const z of zoneIds) if (z) doorRooms.add(z);
  doorFlush ??= setImmediate(() => { doorFlush = null; const z = [...doorRooms]; doorRooms.clear(); refreshAround(...z); });
}
on('door.toggled', ({ zoneId, targetZoneId }) => doorChanged(zoneId, targetZoneId));
const DOOR_CUES = new Set(['open', 'close', 'lock', 'unlock']);
on('door.sfx', ({ door, cue }) => { if (DOOR_CUES.has(cue)) doorChanged(door?.zone_id, door?.target_zone); });

// Not every lock says so (shop hours, an apartment's auto-lock), so the rooms of everyone
// with voice on are looked at again every few seconds. Only a change is sent.
schedule(SWEEP, () => { if (active.size) refreshAround(...new Set([...active.values()].map(m => m.zone))); });

on('player.login', async ({ id }) => {
  const player = getLivePlayer(id);
  if (!player) return;
  if (await getFlag('player', FLAG_ON, player) === '1') await enable(player);
});

on('player.logout', ({ id }) => { disable(id, { tell: false }); });

// ── The verb ────────────────────────────────────────────────────────────────

const out = message => ({ type: 'output', message });
const err = message => ({ type: 'error', message });
const sys = text => `<span class="msg-system">${text}</span>`;
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Someone in the room by name: an exact handle first, then the start of one.
export function findInRoom(player, name) {
  const n = String(name || '').trim().toLowerCase();
  if (!n) return null;
  const here = getZonePlayers(player.current_zone).filter(p => p.id !== player.id);
  return here.find(p => p.handle?.toLowerCase() === n) || here.find(p => p.handle?.toLowerCase().startsWith(n)) || null;
}

async function saveBlocks(player, blocks) {
  if (blocks.size) await setFlag('player', FLAG_BLOCKS, JSON.stringify(Object.fromEntries(blocks)), player);
  else await clearFlag('player', FLAG_BLOCKS, player);
}

const HELP = [
  '<b>voice on</b> / <b>voice off</b>: talk to the people in the same room who have voice on, and faintly to the room next door through an open door.',
  'Hold your talk key (<b>F8</b> unless you changed it in Settings → Controls) to talk, or click 🎙 at the top to leave your microphone open.',
  '<b>voice who</b>: who can hear you. <b>voice mute</b> / <b>unmute &lt;name&gt;</b>: silence someone for you.',
  '<b>voice block</b> / <b>unblock &lt;name&gt;</b>: never hear each other again. <b>voice blocks</b>: your list.',
].join('<br>');

async function cmdVoice(args, raw, player) {
  const words = (args || []).map(String);
  const sub = (words.shift() || '').toLowerCase();
  const name = words.join(' ');
  const me = active.get(player.id);

  if (!sub) return out(sys(`Voice is ${me ? 'on' : 'off'}.`) + '<br>' + HELP);

  if (sub === 'on') {
    if (me) return out(sys('Voice is already on.'));
    await setFlag('player', FLAG_ON, '1', player);
    await enable(player);
    return out(sys(isGuest(player)
      ? 'Voice is on. You can hear the people in this room who have voice on. Type <b>register</b> to talk back.'
      : 'Voice is on. People in the same room who have voice on hear your microphone while you hold your talk key (<b>F8</b> unless you changed it) or while 🎙 is lit.'));
  }

  if (sub === 'off') {
    if (!me) return out(sys('Voice is already off.'));
    await clearFlag('player', FLAG_ON, player);
    disable(player.id);
    return out(sys('Voice is off. Nobody hears you and you hear nobody.'));
  }

  if (sub === 'who') {
    if (!me) return out(sys('Voice is off. Type <b>voice on</b> to turn it on.'));
    if (!me.peers.size) {
      const waiting = roomGroup(player.current_zone).waiting.some(p => p.id === player.id);
      return out(sys(waiting ? `This room's voice is full (${ROOM_CAP} people). You'll join when someone leaves.` : 'Nobody here has voice on.'));
    }
    const name = p => esc(p.name) + (p.speak ? '' : ' (listening only)');
    const clear = [...me.peers.values()].filter(p => p.level !== 'through'), next = [...me.peers.values()].filter(p => p.level === 'through');
    const lines = [];
    if (clear.length) lines.push(`You can hear, and be heard by: ${clear.map(name).join(', ')}.`);
    if (next.length) lines.push(`Next door, faintly: ${next.map(p => `${name(p)} (${esc(p.dir)})`).join(', ')}.`);
    return out(sys(lines.join('<br>')));
  }

  if (sub === 'mute' || sub === 'unmute') {
    const target = findInRoom(player, name);
    if (!target) return err(name ? `Nobody here called ${esc(name)}.` : `Usage: voice ${sub} <name>`);
    sendToPlayer(player.id, { type: 'voice_mute', id: target.id, muted: sub === 'mute' });
    return out(sys(sub === 'mute' ? `You won't hear ${esc(target.handle)}. They aren't told.` : `You can hear ${esc(target.handle)} again.`));
  }

  if (sub === 'block') {
    const target = findInRoom(player, name);
    if (!target) return err(name ? `Nobody here called ${esc(name)}.` : 'Usage: voice block <name>');
    const blocks = me?.blocks ?? parseBlocks(await getFlag('player', FLAG_BLOCKS, player));
    blocks.set(target.id, target.handle);
    await saveBlocks(player, blocks);
    if (me) { me.blocks = blocks; refreshAround(player.current_zone); }
    return out(sys(`You and ${esc(target.handle)} won't hear each other again. They aren't told.`));
  }

  if (sub === 'unblock') {
    const blocks = me?.blocks ?? parseBlocks(await getFlag('player', FLAG_BLOCKS, player));
    const n = name.trim().toLowerCase();
    const id = [...blocks].find(([, handle]) => handle.toLowerCase() === n)?.[0]
      ?? [...blocks].find(([, handle]) => handle.toLowerCase().startsWith(n))?.[0];
    if (!n || !id) return err(n ? `${esc(name)} isn't on your block list.` : 'Usage: voice unblock <name>');
    const handle = blocks.get(id);
    blocks.delete(id);
    await saveBlocks(player, blocks);
    if (me) { me.blocks = blocks; refreshAround(player.current_zone); }
    return out(sys(`${esc(handle)} is off your block list.`));
  }

  if (sub === 'blocks') {
    const blocks = me?.blocks ?? parseBlocks(await getFlag('player', FLAG_BLOCKS, player));
    return out(sys(blocks.size ? `Blocked: ${[...blocks.values()].map(esc).join(', ')}.` : 'Your block list is empty.'));
  }

  return out(HELP);
}

export const commands = { voice: cmdVoice };

export const _test = { active, iceCache, STUN_ONLY, flushDoors: () => { if (doorFlush) { clearImmediate(doorFlush); doorFlush = null; const z = [...doorRooms]; doorRooms.clear(); refreshAround(...z); } } };
