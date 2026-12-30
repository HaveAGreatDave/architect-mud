// VEHICLE ACCESS: who may climb into a parked vehicle, and what is standing on each open tile.
//
// One rule for every vehicle (trucks, racers, boats, aircraft): parked on an open world tile, the
// owner can always get in, and anybody else can if it is unlocked. Parking locks it; the owner
// leaves it open with `unlock <vehicle>` standing beside it. A stranger who takes one doesn't come
// to own it: the row keeps its owner, and the taking is `vehicle.taken`, which surveillance charges
// as `vehicle_theft` on its ordinary witness roll. Inside a depot, a hangar or a marina only the
// owner gets in: the counter deals the owner's cards and nobody else's.
//
// A vehicle is locked unless its row says `locked: false`. Rows written before this existed carry
// no key, and they read as locked, which is what parking would have done to them.
//
// THE INDEX is RAM, so the room description can say what is parked here without a query per look.
// Each vehicle plugin seeds it at boot (one query) and keeps it on its own writes: `noteParked` when
// something is left on an open tile, `noteGone` when it leaves one. It is only ever read for prose
// and the lock verbs' "which one"; climbing in always re-reads the row, so a stale entry costs a
// wrong line, never a wrong vehicle.

import { emit } from './events.js';
import { getZone, getLivePlayer, removePlayerFromZone } from './world.js';
import { query } from '../models/db.js';
import { sendToPlayer } from './messaging.js';
import { textMinigamesSync as noThreeD } from './presentation.js';
import { m2t, TILE_M } from '../../client/shared/world-scale.js';
import { stopRunOn } from './vehicle-runon.js';

export const isLocked = (cd) => cd?.locked !== false;

/** An open world tile: a placed map tile that isn't a building, a room or a crossing. */
export function isOpenTile(zoneId) {
  const z = getZone(zoneId);
  return !!z && z.map_id === 'map_world' && z.grid_x != null && !z.flags?.is_interior;
}

/**
 * May `player` climb into this vehicle where it stands? The owner always may. Anybody else may only
 * on an open tile, and only if it is unlocked. { ok, stranger, why }.
 */
export function boardCheck(player, { ownerId, cd, zoneId }) {
  if (!ownerId || ownerId === player?.id) return { ok: true, stranger: false };
  if (!isOpenTile(zoneId)) return { ok: false, stranger: true, why: 'It isn\'t yours.' };
  if (isLocked(cd)) return { ok: false, stranger: true, why: 'It\'s locked.' };
  return { ok: true, stranger: true };
}

/** A stranger has climbed in and is going: fire the event surveillance charges. */
export function noteTaken(player, { kind, id, ownerId, zoneId, name }) {
  if (!player?.id || !ownerId || ownerId === player.id) return;
  emit('vehicle.taken', { player, kind, id, ownerId, zoneId: zoneId || player.current_zone, name: name || null });
}

// ── Out of the seat, on foot ─────────────────────────────────────────────
// Every vehicle's seat closes through here, so getting out is the same in all of them: the street on foot opens where you
// stopped, with no text between, and the client holds the seat's last frame up till it's drawn (`view` on the close,
// client panels/board-cover.js leaveSeat). Somewhere with no street to stand on (a room, a crossing, the Under), or on a
// display mode with no 3-D, it's the plain close. RAM only.

/** Whether leaving a seat onto this tile puts you on foot in the 3-D street. */
export function opensStreet(player, zoneId) {
  const z = getZone(zoneId);
  return !noThreeD(player) && isOpenTile(zoneId) && !((z.grid_z ?? 0) < 0);   // (a hangar's own tile too: its bay's walked in the street view)
}
/**
 * Close the seat with its own message, `closeType`, and put the player on foot on `zoneId`. `at` is where the vehicle
 * stands, { x, y, hdg }, and `side` how many metres to its left you get down; without `at` you're on the middle of the
 * tile. `ride` is the client's shot of you getting off (plugins/flight). Call it before the seat's own teardown moves
 * anybody. Returns true when a view is coming.
 */
export function leaveSeat(player, closeType, zoneId, { at = null, side = 0, ride = null } = {}) {
  if (!opensStreet(player, zoneId)) { sendToPlayer(player.id, { type: closeType }); return false; }
  sendToPlayer(player.id, { type: closeType, view: 'street', ...(ride ? { ride: true } : null) });
  const pid = player.id, till = Date.now() + 2000;
  // a turn later, for the close to land first, and once whatever moves you has
  const go = () => {
    const p = getLivePlayer(pid);
    if (!p) return;
    if (p.current_zone !== zoneId) { if (Date.now() < till) setTimeout(go, 100); return; }
    const r = typeof ride === 'function' ? ride() : ride;
    emit('roomstage.onfoot', { player: p, zone: zoneId, open: true, spot: at ? standBeside(getZone(zoneId), at, side) : null, ...(r ? { ride: r } : null) });
  };
  setTimeout(go, 60);
  return true;
}
// Beside it, facing the way it does, on the tile it's on
function standBeside(z, at, side) {
  const deg = Number(at.hdg) || 0, h = deg * Math.PI / 180, d = m2t(side), on = (v, c) => Math.max(c - 0.49, Math.min(c + 0.49, v));
  return { x: on(at.x - Math.cos(h) * d, z.grid_x), y: on(at.y - Math.sin(h) * d, z.grid_y), yaw: (deg % 360 + 360) % 360 };
}

// ── Getting out of a moving one ──────────────────────────────────────────────
// H in any seat is one verb, `bail`, and flight owns it with the fall (plugins/flight/skydive.js getOut). Each plugin with
// seats registers what somebody in one of its own does: `fn(player)` is sync and gives null when they aren't in one, or
//   moving            whether it's going too fast to step down from
//   step(broadcast)   the ordinary way out, for a stopped one
//   x, y, hdg, v, z, side, pace, name
//                     where it is, its speed in m/s on its own dial, how high its door is and how far out to the left you
//                     land (metres), and the world metres it covers for each of the dial's (world-scale.js PACE)
//   go(broadcast)     take them out of it and let it run on. Everything that says they're in the seat goes before the
//                     first await; what it returns is only waited for
//   nowhere           no street under it (the void highway): `go` puts them down itself and answers with the message
//   fly(broadcast)    it's off the ground: this instead of all of the above
const exits = new Map();
export function registerVehicleExit(kind, fn) { exits.set(kind, fn); }
export function vehicleExitOf(player) {
  if (player) for (const fn of exits.values()) { const e = fn(player); if (e) return e; }
  return null;
}

// ── The index ────────────────────────────────────────────────────────────────
// zoneId → Map('kind:id' → { kind, id, name, ownerId, locked, cmd, since })
// `since` is when it was left there, or when the server came up; a second note on the same tile keeps it.
const byZone = new Map();
const where = new Map();   // 'kind:id' → zoneId

/** `v` is { kind, id, name, ownerId, locked, cmd, at?, seen? }; `cmd` is the verb that climbs in, `at` where on the map it
 *  stands, for the views that draw it (parkedNear), and `seen` how it looked as it was left: the record its plugin gives
 *  `vehicle.contacts`. A second note on the same tile that doesn't say keeps the first one's. */
export function noteParked(zoneId, v) {
  const key = v.kind + ':' + v.id, was = where.get(key) === zoneId ? byZone.get(zoneId)?.get(key) : null;
  if (was?.seen && !v.seen) v = { ...v, at: v.at || was.at, seen: was.seen };
  const since = was?.since ?? Date.now();
  noteGone(v.kind, v.id);
  if (!isOpenTile(zoneId)) return;
  if (!byZone.has(zoneId)) byZone.set(zoneId, new Map());
  byZone.get(zoneId).set(key, { ...v, zoneId, since, locked: v.locked !== false });
  where.set(key, zoneId);
}
export function noteGone(kind, id) {
  const key = kind + ':' + id;
  stopRunOn(kind, id);   // climbed into while it was still rolling, or gone altogether
  const z = where.get(key);
  if (!z) return;
  where.delete(key);
  const m = byZone.get(z);
  if (m) { m.delete(key); if (!m.size) byZone.delete(z); }
}
export function noteLock(kind, id, locked) {
  const z = where.get(kind + ':' + id);
  const v = z && byZone.get(z)?.get(kind + ':' + id);
  if (v) v.locked = !!locked;
}
/** Everything parked on this tile, from RAM. */
export function parkedIn(zoneId) { return [...(byZone.get(zoneId)?.values() || [])]; }
/** Everything parked in the open anywhere, from RAM. The entries themselves: only this file writes them. */
export function allParked() { return [...byZone.values()].flatMap((m) => [...m.values()]); }
/** Its owner is with it, so the time it has been left starts again from `at`. */
export function notePresent(kind, id, at = Date.now()) {
  const v = byZone.get(where.get(kind + ':' + id))?.get(kind + ':' + id);
  if (v) v.since = at;
}
/** Everything parked within `range` tiles (Chebyshev) of (x, y) that said where it stands (`at`: { x, y, ... }), for
 *  a view that draws them: the street on foot (plugins/freelook). Walks the index, which holds only what's parked. */
export function parkedNear(x, y, range) {
  const out = [];
  for (const m of byZone.values()) for (const v of m.values()) {
    if (v.at && Math.max(Math.abs(v.at.x - x), Math.abs(v.at.y - y)) <= range) out.push(v);
  }
  return out;
}
export function _resetParked() { byZone.clear(); where.clear(); }

// ── Reaching over a tile's edge ──────────────────────────────────────────────
// On foot in the street you get into what's beside you, and a tile's edge is nothing you can see.
const REACH_M = 5;
/** The parked vehicle of a kind (that one, or the nearest) within reach of where they're stood on foot, or null. RAM only. */
export function inReach(player, kind, id = null) {
  const at = player?._onFoot && player._footPos;
  if (!at || getZone(player.current_zone)?.map_id !== 'map_world') return null;
  const want = id ? String(id).toLowerCase() : null;
  let best = null, near = REACH_M;
  for (const v of parkedNear(at.x, at.y, 1)) {
    const d = Math.hypot(v.at.x - at.x, v.at.y - at.y) * TILE_M;
    if (v.kind === kind && d <= near && (!want || String(v.id).toLowerCase() === want)) { best = v; near = d; }
  }
  return best;
}
/** Where one was left on a tile, to the metre: { x, y, hdg }, or null when it isn't in the index. Read it before `noteGone`. */
export const stoodAt = (kind, id, zoneId) => parkedIn(zoneId).find((v) => v.kind === kind && v.id === id)?.at || null;
/** On to a vehicle's tile, as if they'd stepped across. */
export function standOn(player, zoneId) {
  if (!getZone(zoneId) || zoneId === player.current_zone) return;
  removePlayerFromZone(player.id, player.current_zone);
  player.current_zone = zoneId; getZone(zoneId).players.add(player.id);
  query('UPDATE players SET current_zone=$1 WHERE id=$2', [zoneId, player.id]).catch((e) => console.error('[vehicle-access] boarding position write failed:', e.message));
}
/** For a verb that looks on your own tile: one of that kind on the next tile over, in reach and open to them, puts them
 *  on its tile first. With no `id` one on their own tile comes first, so they stay put. */
export function stepAcross(player, kind, id = null) {
  if (!id && parkedIn(player?.current_zone).some((v) => v.kind === kind)) return;
  const v = inReach(player, kind, id);
  if (v && (v.ownerId === player.id || !v.locked)) standOn(player, v.zoneId);
}

/** The room description's line. Sync, from the index only. */
export function parkedLine(zoneId, player) {
  const list = parkedIn(zoneId);
  if (!list.length) return '';
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const items = list.map((v) => {
    const mine = v.ownerId === player?.id;
    const tag = mine ? (v.locked ? 'yours, locked' : 'yours, unlocked') : (v.locked ? 'locked' : 'unlocked');
    const link = (mine || !v.locked) && v.cmd
      ? `<span class="action-link" data-action="cmd" data-cmd="${esc(v.cmd)}" title="climb in">${esc(v.name)}</span>`
      : `<span class="text-dim">${esc(v.name)}</span>`;
    return `${link} <span class="text-dim">(${tag})</span>`;
  });
  return `<span class="furniture-label">Parked here:</span> ${items.join(', ')}`;
}

// ── lock / unlock from outside ───────────────────────────────────────────────
// Each vehicle plugin registers how to set its latch. The verbs (trucking's lock/unlock router)
// find the player's own vehicle on this tile through the index and call it.
const lockers = new Map();
/** `setLocked(id, ownerId, locked)` writes the row; resolves true when it did. */
export function registerVehicleLock(kind, setLocked) { lockers.set(kind, setLocked); }

// ── towed away ───────────────────────────────────────────────────────────────
// What's left in the open too long goes to the pound (plugins/towing owns the clock, the bill and the verb). How a
// vehicle's row is moved belongs to its plugin, which registers it here. A kind with no entry is never towed.
//   kept(zoneId)                 whether this open tile is a parking place for the kind (a field, a depot's yard)
//   busy(id)                     somebody's sitting in it (sync, RAM)
//   tow(v, lotId, bill)          move it from v.zoneId to the pound, guarded on it still standing there. `bill(price)` is
//                                the fee for one worth that; put it on the row. { fee }, or null when it had gone
//   held(playerId, lotId)        what the pound holds of theirs: [{ id, name, fee, collect }], `collect` false for one
//                                that can't leave under its own power
//   places(player, id)           where it can be delivered: [{ id, name, zone }], `zone` where that is, for the distance
//   deliver(player, id, lotId, placeId)   put it there and clear the bill. False when it couldn't
//   collect(player, id, lotId, streetId)  clear the bill and hand it over. What to do next, as a line, or null
const tows = new Map();
export function registerVehicleTow(kind, def) { tows.set(kind, def); }
export const vehicleTow = (kind) => tows.get(kind) || null;
export const vehicleTows = () => [...tows.entries()];
/** What the pound wants for a row that carries its own bill (`custom_data.towed`), or 0 when it isn't there. */
export const towedFee = (cd) => (cd?.towed ? Math.max(0, Math.round(Number(cd.towed.fee) || 0)) : 0);
export const IN_POUND = 'It\'s in the pound. <b>impound</b> shows what they want for it.';

/** What the player owns parked where they stand, matching `word` (a name, an id, a kind). */
export function ownParkedHere(player, word = '') {
  const w = String(word || '').trim().toLowerCase();
  const mine = parkedIn(player?.current_zone).filter((v) => v.ownerId === player?.id && lockers.has(v.kind));
  if (!w) return mine;
  return mine.filter((v) => v.id.toLowerCase() === w || v.kind === w || v.name.toLowerCase().includes(w)
    || (v.words || []).includes(w));
}

/**
 * `lock`/`unlock` on a vehicle of yours parked here. Undefined when nothing of yours matches, so the
 * caller falls through to doors.
 */
export async function setParkedLock(player, want, word) {
  const list = ownParkedHere(player, word);
  if (!list.length) return undefined;
  if (list.length > 1 && word) return { type: 'output', message: `Which one? ${list.map((v) => `<b>${v.name}</b> (${want ? 'lock' : 'unlock'} ${v.id})`).join(', ')}` };
  const v = list[0];
  if (v.locked === want) return { type: 'output', message: `<span class="text-dim">The ${v.name} is already ${want ? 'locked' : 'unlocked'}.</span>` };
  const ok = await lockers.get(v.kind)(v.id, player.id, want);
  if (!ok) return { type: 'output', message: '<span class="text-dim">It won\'t take the key.</span>' };
  noteLock(v.kind, v.id, want);
  return { type: 'output', message: want
    ? `<span class="text-dim">You lock the ${v.name}. Nobody else gets into it now.</span>`
    : `<span class="text-dim">You leave the ${v.name} unlocked. Anybody passing can climb in and take it.</span>` };
}
