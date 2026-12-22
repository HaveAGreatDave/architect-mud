// Same person: which characters one player plays, so that value can't pass
// between them. Every character is its own players row and its own login, so
// nothing in the data says that two of them belong to one person; this module
// keeps that link.
//
// THE MARKS. Each login records up to three marks in player_links (one row per
// character, kind and key, counted up on every login):
//   device  a random id the browser keeps in localStorage (client/game/js/net.js
//           sends it as the socket's first message). Links characters.
//   email   the account's address, when two accounts give the same one. Links.
//   addr    the address the login came from. Kept for staff to read and never
//           links anything: a household, a school or a phone network shares one.
// Every key is a keyed hash (auth-tokens.js keyedHash), so the table holds no
// address and no device id.
//
// THE LINK. Two characters are the same person when a device or an email mark
// joins them, directly or through other characters: a main played on two browsers
// joins both browsers' characters. The graph is in RAM (loaded once at boot,
// added to at each login), so samePerson() is sync and costs no query, and the
// transfer paths can ask it on every give, pay and pickup.
//
// THE LAW. linkedRefusal() is the one check: give, pay, trade, peddle, a player
// shop's shelf and buy orders, wagers, a poker table with a buy-in, bounty claims,
// floor pickups of what a linked character dropped, and looting a linked
// character's corpse or sleeping body all ask it. Training Dodge in PvP against a
// linked character pays nothing (combat.js pvpSwing). And one browser plays one
// character at a time (deviceRivals, read by server/index.js finishAuth).
//
// Staff are exempt on either side, and a local dev database makes every character
// staff (new-player.js localRole), so none of this bites in development. Guests
// are covered: they can't hand anything over (guest.js), but they can be handed
// things, and a guest becomes a full account with `register`.
//
// The combat_config tunable `same_person_gate` set to 0 turns the law off, and the
// marks are still recorded.

import { query } from '../models/db.js';
import { keyedHash } from './auth-tokens.js';
import { getTunable } from './tunables.js';
import { getLivePlayer } from './world.js';

// A mark older than this no longer links: a browser sold on, an address changed.
export const LINK_WINDOW_DAYS = 120;
// The walk through the graph stops here. A real person has a handful of characters.
const MAX_WALK = 400;
// How long a ground row remembers who dropped it.
export const DROP_MEMORY_MS = 30 * 60 * 1000;
const DROP_MEMORY_MAX = 5000;

const LINKING_KINDS = ['device', 'email'];
const playerMarks = new Map();   // playerId -> Set('device:<key>' | 'email:<key>')
const markPlayers = new Map();   // 'kind:<key>' -> Set(playerId)

function addMark(playerId, mark) {
  if (!playerId || !mark) return;
  let marks = playerMarks.get(playerId);
  if (!marks) playerMarks.set(playerId, marks = new Set());
  marks.add(mark);
  let players = markPlayers.get(mark);
  if (!players) markPlayers.set(mark, players = new Set());
  players.add(playerId);
}

// A device id as the client makes it (crypto.randomUUID, or the fallback's hex),
// or null for anything else. A client that sends none simply isn't linked by device.
export function cleanDeviceId(raw) {
  const s = typeof raw === 'string' ? raw.trim() : '';
  return /^[A-Za-z0-9_-]{16,64}$/.test(s) ? s : null;
}

export function deviceMark(deviceId) {
  const id = cleanDeviceId(deviceId);
  return id ? `device:${keyedHash('device', id)}` : null;
}

function emailMark(email) {
  const e = typeof email === 'string' ? email.trim().toLowerCase() : '';
  return e && e.includes('@') ? `email:${keyedHash('email', e)}` : null;
}

// Boot: every linking mark seen inside the window. One read.
export async function loadPlayerLinks() {
  const since = Math.floor(Date.now() / 1000) - LINK_WINDOW_DAYS * 86400;
  const { rows } = await query(
    `SELECT player_id, kind, key FROM player_links WHERE kind = ANY($1) AND last_seen > $2`,
    [LINKING_KINDS, since],
  );
  for (const r of rows) addMark(r.player_id, `${r.kind}:${r.key}`);
  if (rows.length) console.log(`✓ Loaded ${rows.length} character link(s)`);
}

// A login: link the character in RAM at once and record the marks. The write is
// one statement and isn't waited on; a failure loses a record, not the login.
export function noteLogin(player, { device = null, addr = null } = {}) {
  if (!player?.id) return;
  const marks = [deviceMark(device), emailMark(player.email)].filter(Boolean);
  for (const m of marks) addMark(player.id, m);
  const rows = marks.map(m => m.split(':'));
  if (addr) rows.push(['addr', keyedHash('addr', String(addr))]);
  if (!rows.length) return;
  query(
    `INSERT INTO player_links (player_id, kind, key, first_seen, last_seen, logins)
     SELECT $1, k, v, $4, $4, 1 FROM unnest($2::text[], $3::text[]) AS t(k, v)
     ON CONFLICT (player_id, kind, key) DO UPDATE
       SET last_seen = EXCLUDED.last_seen, logins = player_links.logins + 1`,
    [player.id, rows.map(r => r[0]), rows.map(r => r[1]), Math.floor(Date.now() / 1000)],
  ).catch(err => console.error('[same-person] link write failed:', err.message));
}

const idOf = (p) => (typeof p === 'string' ? p : p?.id) || null;

// Are these two characters one person? Sync, RAM only.
export function samePerson(a, b) {
  const aId = idOf(a), bId = idOf(b);
  if (!aId || !bId) return false;
  if (aId === bId) return true;
  if (!playerMarks.has(aId) || !playerMarks.has(bId)) return false;
  const seenPlayers = new Set([aId]);
  const seenMarks = new Set();
  const queue = [aId];
  while (queue.length) {
    const p = queue.shift();
    for (const m of playerMarks.get(p) || []) {
      if (seenMarks.has(m)) continue;
      seenMarks.add(m);
      for (const q of markPlayers.get(m) || []) {
        if (q === bId) return true;
        if (seenPlayers.has(q)) continue;
        seenPlayers.add(q);
        if (seenPlayers.size > MAX_WALK) return false;
        queue.push(q);
      }
    }
  }
  return false;
}

const STAFF_FREE = new Set(['player', 'guest']);
function isStaff(p) {
  const role = typeof p === 'object' && p?.role ? p.role : getLivePlayer(idOf(p))?.role;
  return !!role && !STAFF_FREE.has(role);
}

function gateOn() {
  const v = getTunable('same_person_gate', 1);
  return !(v === 0 || v === '0' || v === false);
}

// The law. A refusal for `actor` moving value to or from `other` (a player
// object, or just an id for a character who may be offline), else null.
// `handle` names the other character when `other` is only an id.
export function linkedRefusal(actor, other, { handle = null, what = 'pass credits or goods to each other' } = {}) {
  if (!gateOn()) return null;
  const otherId = idOf(other);
  if (!actor?.id || !otherId || otherId === actor.id) return null;
  if (isStaff(actor) || isStaff(other)) return null;
  if (!samePerson(actor.id, otherId)) return null;
  const name = handle || (typeof other === 'object' && other.handle) || getLivePlayer(otherId)?.handle || 'That character';
  return {
    type: 'error',
    message: `${name} is played from the same device or email as you, and one player's characters can't ${what}.`,
  };
}

// One browser, one character: the other non-staff characters online right now on
// this device. finishAuth signs them out before the new one comes in.
export function deviceRivals(player, device) {
  if (!gateOn() || isStaff(player)) return [];
  const mark = deviceMark(device);
  if (!mark) return [];
  const out = [];
  for (const id of markPlayers.get(mark) || []) {
    if (id === player.id) continue;
    const live = getLivePlayer(id);
    if (live && !isStaff(live)) out.push(live);
  }
  return out;
}

// ── Who dropped what ─────────────────────────────────────────────────────────
// A ground row remembers its dropper for DROP_MEMORY_MS, so a linked character
// can't drop gear for the main to pick up. RAM only: after a restart a dropped
// item is anybody's, which is the old behaviour.
const drops = new Map();   // ground row id -> { by, at }

export function noteGroundDrop(rowId, playerId) {
  if (!rowId || !playerId) return;
  drops.delete(rowId);
  drops.set(rowId, { by: playerId, at: Date.now() });
  if (drops.size > DROP_MEMORY_MAX) {
    const cutoff = Date.now() - DROP_MEMORY_MS;
    for (const [id, d] of drops) {
      if (d.at < cutoff || drops.size > DROP_MEMORY_MAX) drops.delete(id);
      else break;   // insertion order is time order
    }
  }
}

export function droppedBy(rowId) {
  const d = drops.get(rowId);
  if (!d) return null;
  if (Date.now() - d.at > DROP_MEMORY_MS) { drops.delete(rowId); return null; }
  return d.by;
}

// For the regress suite: link characters by hand and start clean.
export const _test = {
  link(playerId, mark) { addMark(playerId, mark); },
  reset() { playerMarks.clear(); markPlayers.clear(); drops.clear(); },
};
