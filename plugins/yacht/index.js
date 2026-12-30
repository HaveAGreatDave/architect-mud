// plugins/yacht/index.js
//
// The Echelon — the admin superyacht in Coldwater Basin. This plugin owns the
// vessel's access control; the rooms, furniture, and NPCs themselves are plain
// world content (JSON under content/, flagged flags.yacht).
//
// Access model:
//   • OPEN HOUSE (house.js): while the owner has her open (`invite everyone`), anybody may
//     come up the gangway, and has the rooms flagged `open_house` and no others.
//   • The con (`con <name>`) is the owner handing somebody the wheel and the engines. Whoever
//     has it is as good as on the list till it's taken back.
//   • Otherwise the owner (Cyd) is always approved, and EVERYONE else — admins included — must be
//     on the invite list (the yacht_invites table) to board or even see the boat.
//     Being staff grants no access; an uninvited admin is treated like anyone else.
//     Cyd starts as the only approved occupant.
//   • The Admin Console aboard adds/removes/lists invitees (invite/uninvite/invites
//     verbs, admin-gated — an admin operates the console, but must add themselves to
//     the list before they can board).
//   • Three layers keep the riff-raff off, in order of how a body gets aboard:
//       1. yachtlock — the lock type on interior doors (e.g. Cyd's suite).
//       2. yacht:board move gate — you can't WALK into a yacht zone uninvited
//          (the "non-NPC bouncer": the vessel refuses the gangway).
//       3. zone.entered smite — anyone force-teleported / glitched aboard while
//          uninvited is erased on arrival. This is the backstop the move gate
//          can't cover (TELEPORT bypasses move gates by design).
//
// Owner: Cyd (an admin). Movement, docking, and the emergency broadcast live in
// later slices; this slice is "boardable and secure."

import { query } from '../../server/models/db.js';
import { schedule } from '../../server/engine/scheduler.js';
import { getZone, getLivePlayer, world, addExitOverride, removeExitOverride, registerMinimapNodeFilter, getMinimapData, zoneTerrain, getZoneFurniture } from '../../server/engine/world.js';
import { sendToPlayer, sendToZone, getBroadcast, teachVerb } from '../../server/engine/messaging.js';
import { streetActors } from '../../server/engine/street-actors.js';
import { describeZone } from '../../server/engine/commands/describe.js';
import { on, emit } from '../../server/engine/events.js';
import { getFlag, setFlag } from '../../server/engine/flags.js';
import { dispatchAction } from '../../server/engine/actions.js';
import { registerLockType } from '../../server/engine/locks.js';
import { STARBOARD_TO } from '../../client/shared/yacht-hull.js';
import { turnTo } from '../../client/shared/ship-motion.js';
import { TILE_M } from '../../client/shared/world-scale.js';
import { createShip } from './ship.js';
import { createWheel } from './wheel.js';
import { createEngines } from './engines.js';
import { createHouse, GRACE_MS } from './house.js';
import { createCrew, crewOf } from './crew.js';
import { getGameClock, getGameDate } from '../../server/engine/environment.js';
import { spawnInContainer } from '../../server/engine/inventory.js';
import { ALL, MAINS, GENS, MACHINES } from '../../client/shared/ship-plant.js';
import { patchGenerator, recomputePower, getZonePowerStatus, getZonePowerLoad } from '../../server/engine/environment.js';
import { bellFrom, bellName, notchOf } from '../../client/shared/helm-console.js';
import { neighborZoneIds } from '../../server/engine/exits.js';
import { cmdMove } from '../../server/engine/commands/movement.js';
import { registerMoveGate } from '../../server/engine/movement-gates.js';
import { handlePlayerDeath } from '../../server/engine/gameLoop.js';

// ── Invite list ────────────────────────────────────────────────────────────────
// One row per approved non-admin player. Admins bypass the list entirely.

// The owner. The Echelon answers to exactly one person — Cyd — who is always aboard-
// worthy and always sees the vessel, listed or not. EVERYONE else (admins included)
// must be explicitly invited: an admin isn't Cyd, so an uninvited admin can neither
// see the boat on the minimap nor board it until Cyd (or another admin, via the
// console) adds them. Cyd starts as the only approved occupant.
const OWNER_HANDLE = 'Cyd';
const isOwner = (player) => player?.handle === OWNER_HANDLE;

// In-memory mirror of the invite list, for the SYNC minimap filter (getMinimapData
// can't await a DB hit per tile). The DB stays the source of truth for the security
// gates; a briefly-stale cache only means an invitee's boat icon lags a moment.
const invitedIds = new Set();
query('SELECT player_id FROM yacht_invites', [])
  .then(({ rows }) => rows.forEach(r => invitedIds.add(r.player_id)))
  .catch(e => console.error('[yacht] invite cache load:', e.message));

// ── Position persistence (runtime, not content) ──────────────────────────────────
// Her tile + heading are runtime state, kept in world_flags (NOT the zones content
// row git owns). The live zone in world.zones is the read surface everyone uses; this
// only survives a restart. Written when she stops, restored once at boot below.
// ⚠ A RESTART IN THE MIDDLE OF A PASSAGE PUTS HER BACK WHERE SHE CAST OFF. A tile is a few
// seconds, and a write for each is what the free database tier can't take.
const YACHT_POS_FLAG = 'yacht_echelon_pos';

// `at` is exactly where she lies on that tile: stopped in open water she's seldom on its middle, and the middle can be aground
async function persistYachtPos(x, y, heading, at = null) {
  await setFlag('world', YACHT_POS_FLAG, JSON.stringify({ x, y, heading, ...(at ? { at } : {}) })).catch(
    e => console.error('[yacht] position persist:', e.message)
  );
}

// Restore her last tile onto the live zone at boot (after initWorld, before any
// flight coord-index query). Nothing rebuilds that index during the boot window.
getFlag('world', YACHT_POS_FLAG)
  .then(async raw => {
    const pos = raw ? JSON.parse(raw) : {};
    const ext = getZone(EXTERIOR);
    if (!ext) return;
    if (pos.x == null || pos.y == null) { layShip(ext); return; }
    ext.grid_x = pos.x;
    ext.grid_y = pos.y;
    ext.flags = { ...(ext.flags || {}), heading: pos.heading ?? ext.flags?.heading ?? 0 };
    // Her gangway persists in zone_exit_overrides across a reboot without re-running dockTo,
    // so re-derive her live door from the pier she's alongside (buildingEntranceDir reads it).
    const pier = adjacentPier(pos.x, pos.y);
    if (pier) ext.flags.entrance = pier.dir; else delete ext.flags.entrance;
    layShip(ext, pos.at);
    // Her tile and a parked craft's tile persist through SEPARATE paths (this world-flag vs the
    // aircraft row), so on a cold boot they can come back apart — she restores here, but a heli left
    // on her deck reloads at whatever tile it was last written. Re-marry them: rebuild the flight
    // coord index (so landings still find her here) and snap every aircraft parked on her exterior
    // to her restored tile, so a takeoff off her deck always lifts from where she actually is.
    try { const m = await import('../flight/state.js'); m.buildCoordIndex?.(); await m.moveParkedAircraftTo?.(EXTERIOR, pos.x, pos.y); } catch {}
  })
  .catch(e => console.error('[yacht] position restore:', e.message));

async function isInvitedById(playerId) {
  if (!playerId) return false;
  const { rows } = await query('SELECT 1 FROM yacht_invites WHERE player_id=$1 LIMIT 1', [playerId]);
  return rows.length > 0;
}

// The load-bearing check every gate funnels through: the owner, or a player on the
// invite list. NOT admins by default — being staff doesn't grant access to the boat.
export async function isInvited(player) {
  if (!player?.id) return false;
  if (isOwner(player)) return true;
  return isInvitedById(player.id);
}

// Sync counterpart, cache-backed — used only by the minimap filter (display, not security).
function isInvitedSync(player) {
  if (!player?.id) return false;
  return isOwner(player) || invitedIds.has(player.id);
}

async function addInvite(playerId, byHandle) {
  await query(
    `INSERT INTO yacht_invites (player_id, added_by) VALUES ($1, $2)
     ON CONFLICT (player_id) DO NOTHING`,
    [playerId, byHandle || null]
  );
  invitedIds.add(playerId);
}

async function removeInvite(playerId) {
  await query('DELETE FROM yacht_invites WHERE player_id=$1', [playerId]);
  invitedIds.delete(playerId);
}

// THE CON: who the owner's handed her to, for as long as they like. RAM only, so a restart gives it back.
let con = null;   // { id, name }
const hasCon = (player) => !!player?.id && con?.id === player.id;
const isHers = (player) => isInvitedSync(player) || hasCon(player);
// Whether she's open, and who's aboard because of it (house.js)
const house = createHouse(), HOUSE_FLAG = 'yacht_open_house';
getFlag('world', HOUSE_FLAG).then((v) => { if (String(v) === '1') house.set(true); }).catch((e) => console.error('[yacht] open house:', e.message));

// Hide the Echelon from anyone not on the list: any map surface drops a yacht tile
// for a viewer who isn't invited, leaving the open water tile beneath it. Open, she's on everybody's.
registerMinimapNodeFilter((zone, viewer) => !zone?.flags?.yacht || house.open || isHers(viewer) || house.has(viewer?.id));

// Resolve a typed handle to { id, handle } — online first (exact/prefix), then the
// DB (offline players can be invited by name).
async function resolveHandle(nameStr) {
  const needle = nameStr.trim().toLowerCase();
  if (!needle) return null;
  for (const p of world.players.values()) {
    if (p.handle?.toLowerCase() === needle) return { id: p.id, handle: p.handle };
  }
  const { rows } = await query(
    'SELECT id, handle FROM players WHERE lower(handle)=lower($1) LIMIT 1',
    [nameStr.trim()]
  );
  return rows.length ? { id: rows[0].id, handle: rows[0].handle } : null;
}

// ── Access gate: the yachtlock lock type ────────────────────────────────────────
// A door tagged { 'lock:yachtlock': {} } opens for any invited player (or admin).
// Tag it { ownerOnly: true } to tighten a threshold to the owner (admins) alone —
// that's how Cyd's private suite stays private from ordinary guests who are
// otherwise cleared to be aboard. Not hackable; the list (or ownership) is the key.
registerLockType('yachtlock', {
  tagType: 'lock:yachtlock',
  kitTag:  'lockkit:yachtlock',
  defaults: {
    messages: {
      lock:   'The Echelon seals the hatch with a whisper of hydraulics.',
      unlock: 'The hatch releases, recognising you.',
      denied: "The hatch doesn't acknowledge you. You aren't welcome here.",
    },
  },
  authFn: async (lockTag, door, player) => {
    if (lockTag.ownerOnly) return isOwner(player);  // Cyd's private quarters — the owner alone
    return isInvited(player);
  },
});

// ── Access gate: the boarding move gate (the "non-NPC bouncer") ─────────────────
// You cannot WALK into a yacht zone (flags.yacht) unless you're invited/admin.
// Only fires on the crossing FROM a non-yacht tile — moving between yacht rooms
// once you're legitimately aboard never re-queries. Teleports skip move gates, so
// the smite backstop below covers that path.
//
// Her weather deck (the `vessel` tile) is the one place an uninvited body can end up,
// and only by ONE route: swimming out and climbing the hull (the swimming plugin's
// VESSEL_EMBARK, which teleports and so never reaches a move gate). The gangway still
// refuses them on the way up from the pier, and the hatch off the deck into her rooms
// is a real boarding — so the deck counts as OUTSIDE when leaving it inward.
const isOpenDeck = (z) => !!z?.flags?.vessel;
registerMoveGate(async ({ player, from, to }) => {
  if (!to?.flags?.yacht) return;                        // not boarding the yacht
  // Between two of her rooms it's the RAM list, never the table: that's every step anybody aboard takes.
  const within = from?.flags?.yacht && !isOpenDeck(from);
  const why = house.bars(player.id, isHers(player) || (!within && await isInvited(player)), from, to);
  if (!why) return;
  return { block: true, message: why === 'private' ? `That door isn't open to visitors. ${openRooms()} are.` : "The gate at the foot of the gangway stays shut. The Echelon isn't expecting you." };
}, 'yacht:board');
// The rooms a visitor has, as somebody would say them
const roomSaid = (z) => String(z.name || '').replace(/^.*?:\s*/, '').replace(/^/, 'the ').toLowerCase();
function openRooms() {
  const n = yachtZones().filter((z) => z.flags.open_house === 'room').map(roomSaid).sort();
  const s = n.length > 1 ? `${n.slice(0, -1).join(', ')} and ${n[n.length - 1]}` : n[0] || 'the deck';
  return s[0].toUpperCase() + s.slice(1);
}
// What a doorway shows a visitor who can't use it (plugins/roomstage `room.barred`, sync)
const barred = (zoneId, to, player) => (player && house.has(player.id) && !isHers(player) && house.bars(player.id, false, getZone(zoneId), getZone(to)) === 'private' ? { name: 'Private' } : undefined);

// ── Smite backstop ──────────────────────────────────────────────────────────────
// Any player who ends up in a yacht zone while uninvited — forced, teleported, or
// glitched past the move gate — is erased on arrival. NPCs and admins are exempt.
const SMITE_LABEL = 'Erased by The Echelon';
on('zone.entered', async ({ actor, zone }) => {
  if (!actor?.id) return;
  if (!getLivePlayer(actor.id)) return;          // only real, online players — never NPCs
  const z = getZone(zone);
  if (!z?.flags?.yacht) { house.drop(actor.id); return; }
  // The weather deck is reachable from the water by anyone (see the move gate above),
  // so the backstop must not erase a swimmer for standing on it — it guards her ROOMS.
  if (isOpenDeck(z)) return;
  if (hasCon(actor) || await isInvited(actor)) { house.drop(actor.id); return; }
  const as = house.arrived(actor.id, z);
  if (as === 'visitor') return;
  if (as === 'lost') { await putDown(getLivePlayer(actor.id), FOYER, 'Somebody takes you by the elbow and walks you back up to the foyer.'); return; }
  const bc = getBroadcast();
  bc?.(zone, { type: 'zone_event', message: `${actor.handle} sets foot aboard the Echelon... and is gone in a flash of white light.` }, actor.id);
  sendToPlayer(actor.id, { type: 'output', message: "The deck recognises an intruder. There's a flash of white, and then nothing at all." });
  await handlePlayerDeath(actor, null, { type: 'admin', label: SMITE_LABEL }).catch(e => console.error('[yacht] smite:', e.message));
});

// Somebody put down somewhere by her people, and shown where they are
const FOYER = 'zone_echelon_foyer';
async function putDown(player, zoneId, message) {
  const z = getZone(zoneId); if (!player || !z) return;
  if (message) sendToPlayer(player.id, { type: 'output', message });
  await dispatchAction({ type: 'TELEPORT', actor: player, params: { zone_id: zoneId }, context: { broadcast: getBroadcast() } });
  sendToPlayer(player.id, { type: 'move', message: await describeZone(z, player), zone: zoneId, minimap: getMinimapData(zoneId, 8, player) });
}
// ⚠ A RESTART FORGETS WHO CAME ABOARD AS A VISITOR, and they're still standing in her saloon. Whoever logs in aboard with
// no other business there is one, or the first step they took would be answered by the smite.
on('player.login', ({ id }) => {
  const p = getLivePlayer(id), z = p && getZone(p.current_zone);
  if (!z?.flags?.yacht || isOpenDeck(z) || isHers(p)) return;
  house.add(id);
  if (!z.flags.open_house) putDown(p, FOYER, 'You wake up on the bench in the foyer. Somebody moved you while you were asleep.').catch((e) => console.error('[yacht] visitor:', e.message));
});
on('player.logout', ({ id }) => { if (id) house.drop(id); });
// She's shut, and there are still visitors aboard: two minutes' notice, and then the pier (house.js)
async function seeOff() {
  const ext = getZone(EXTERIOR), pier = ext?.flags?.entrance && !underway() ? adjacentPier(ext.grid_x, ext.grid_y) : null, { told, off } = house.tick(!!pier);
  for (const id of told) sendToPlayer(id, { type: 'output', message: `The visit's over. You've got ${Math.round(GRACE_MS / 60_000)} minutes to finish your drink and go ashore: she's alongside ${pier.pier.name}.` });
  for (const id of off) { house.drop(id); const p = getLivePlayer(id); if (getZone(p?.current_zone)?.flags?.yacht) await putDown(p, pier.pier.id, 'You\'re walked to the gangway and down it, politely.'); }
}
schedule('5s', () => seeOff().catch((e) => console.error('[yacht] seeing off:', e.message)));

// ── The walk ashore ─────────────────────────────────────────────────────────────
// On foot in the street view, out of her foyer's door is onto her accommodation ladder (freelook-view.js ladderHead), not
// onto her weather deck: so a walker who steps out onto the deck while the gangway's down goes straight on down it to
// the pier, as the view has them walking. Typed, `out` still leaves you on deck. After the move that brought them here
// has finished, so its own room text and window go first.
on('zone.entered', ({ actor, zone, from }) => {
  if (zone !== EXTERIOR || !actor?.id || !actor._onFoot || !getLivePlayer(actor.id)) return;
  const was = getZone(from), dir = getZone(EXTERIOR)?.flags?.entrance;
  if (!dir || !was?.flags?.yacht || was.id === EXTERIOR) return;
  setTimeout(() => {
    if (actor.current_zone !== EXTERIOR) return;
    cmdMove(dir, actor, getBroadcast()).catch((e) => console.error('[yacht] ashore:', e.message));
  }, 0);
});

// ── Admin Console: invite management ────────────────────────────────────────────
const ADMIN_ONLY = { type: 'error', message: "You don't have the clearance for that." };
// Guest-list management is the OWNER's prerogative (it's his boat) — or an admin's. Being aboard
// isn't enough; an ordinary invited guest can't add or drop other guests.
const canManageInvites = (player) => isOwner(player) || player.role === 'admin';

// `invite everyone` opens her: anybody may board while she's alongside, and has the rooms flagged `open_house`.
// `uninvite everyone` shuts her again, and whoever's still aboard is seen off (seeOff).
const EVERYONE = /^(everyone|everybody|anyone|anybody|all|visitors)$/i;
async function openHouse(v) {
  if (house.open === v) return { type: 'system', message: v ? "The Echelon's already open to visitors." : "The Echelon isn't open to visitors." };
  house.set(v);
  await setFlag('world', HOUSE_FLAG, v ? '1' : '0');
  for (const z of yachtZones()) emit('room.ticketed', { zoneId: z.id });   // the doorways show it
  const n = house.ids().length;
  return { type: 'system', message: v ? `The Echelon's open to visitors. Anybody can come up the gangway while she's alongside. ${openRooms()} are open, and the rest of her isn't. <span class="action-link cmd-link" data-action="cmd" data-cmd="uninvite everyone">uninvite everyone</span> shuts her again.`
    : `The Echelon's shut to visitors.${n ? ` There ${n === 1 ? 'is one' : `are ${n}`} still aboard, and they'll be seen off when she's alongside.` : ''}` };
}

// `con`: who has her. `con <name>` hands somebody the wheel and the engines, and `con back` takes them back.
async function cmdCon(args, raw, player) {
  const word = (args || []).join(' ').trim(), aboard_ = !!getZone(player.current_zone)?.flags?.yacht;
  const chief = con ? con.name : crew.who('bridge')?.name;
  if (!word) {
    if (!canManageInvites(player) && !hasCon(player) && !aboard_) return { type: 'error', message: 'Whose con? You aren\'t aboard anything.' };
    return { type: 'system', message: hasCon(player) ? 'You have the con. You can steer the Echelon and run her engines.' : `${chief || 'Nobody'} has the con.` };
  }
  if (!canManageInvites(player)) return { type: 'error', message: `Only ${OWNER_HANDLE} hands out the con.` };
  if (/^(back|me|off|none|nobody)$/i.test(word)) {
    if (!con) return { type: 'system', message: "Nobody's been given the con." };
    const was = con; con = null;
    if (wheel.holder?.id === was.id) { wheel.drop(was.id); sendToPlayer(was.id, { type: 'helm_wheel', on: false }); }
    sendToPlayer(was.id, { type: 'output', message: `${player.handle} takes the con back. The Echelon isn't yours to steer any more.` });
    const p = getLivePlayer(was.id); if (p && !isHers(p) && getZone(p.current_zone)?.flags?.yacht && !isOpenDeck(getZone(p.current_zone))) house.add(was.id);
    return { type: 'system', message: `You take the con back from ${was.name}.` };
  }
  const target = [...world.players.values()].find((p) => p.handle?.toLowerCase() === word.toLowerCase());
  if (!target) return { type: 'error', message: `There's nobody called "${word}" about to give it to.` };
  if (target.id === player.id) return { type: 'system', message: 'You can steer her whenever you like.' };
  if (hasCon(target)) return { type: 'system', message: `${target.handle} already has the con.` };
  if (con) await cmdCon(['back'], 'con back', player);
  con = { id: target.id, name: target.handle };
  house.drop(target.id);
  sendToPlayer(target.id, { type: 'output', message: `${player.handle} gives you the con of the Echelon. Her bridge is yours: ${teachVerb('helm')} takes the wheel, and ${teachVerb('engine')} has the engines.` });
  if (aboard_) sayBridge(`${target.handle} has the con.`, target.id);
  return { type: 'system', message: `You give ${target.handle} the con. They can steer her and run her engines till you type <span class="action-link cmd-link" data-action="cmd" data-cmd="con back">con back</span>.` };
}

async function cmdInvite(args, raw, player) {
  if (!canManageInvites(player)) return ADMIN_ONLY;
  const nameStr = (args || []).join(' ').trim();
  if (!nameStr) return { type: 'error', message: 'Usage: invite <player>. Adds them to the Echelon invite list. invite everyone opens her to visitors.' };
  if (EVERYONE.test(nameStr)) return openHouse(true);
  const target = await resolveHandle(nameStr);
  if (!target) return { type: 'error', message: `No player named "${nameStr}" found.` };
  if (await isInvitedById(target.id)) return { type: 'system', message: `${target.handle} is already on the Echelon invite list.` };
  await addInvite(target.id, player.handle);
  return { type: 'system', message: `${target.handle} added to the Echelon invite list. They may now board.` };
}

async function cmdUninvite(args, raw, player) {
  if (!canManageInvites(player)) return ADMIN_ONLY;
  const nameStr = (args || []).join(' ').trim();
  if (!nameStr) return { type: 'error', message: 'Usage: uninvite <player>. Removes them from the Echelon invite list. uninvite everyone shuts her to visitors.' };
  if (EVERYONE.test(nameStr)) return openHouse(false);
  const target = await resolveHandle(nameStr);
  if (!target) return { type: 'error', message: `No player named "${nameStr}" found.` };
  if (!(await isInvitedById(target.id))) return { type: 'system', message: `${target.handle} isn't on the Echelon invite list.` };
  await removeInvite(target.id);
  // still aboard, they're a visitor now, and go when the visitors go
  const there = getLivePlayer(target.id); if (there && !hasCon(there) && getZone(there.current_zone)?.flags?.yacht && !isOpenDeck(getZone(there.current_zone))) house.add(target.id);
  return { type: 'system', message: `${target.handle} removed from the Echelon invite list.` };
}

async function cmdInvites(args, raw, player) {
  if (!canManageInvites(player)) return ADMIN_ONLY;
  const { rows } = await query(
    `SELECT y.player_id, p.handle, y.added_by, y.added_at
       FROM yacht_invites y LEFT JOIN players p ON p.id = y.player_id
      ORDER BY y.added_at ASC`,
    []
  );
  const also = `${house.open ? 'Open to visitors.' : 'Shut to visitors.'} ${con ? `${con.name} has the con.` : ''}`.trim();
  if (!rows.length) {
    return { type: 'system', message: `The Echelon invite list is empty. ${also}` };
  }
  const lines = rows.map(r => `  ${(r.handle || r.player_id).padEnd(24)} added by ${r.added_by || 'unknown'}`).join('\n');
  return { type: 'system', message: `<span class="help-header">ECHELON INVITE LIST (${rows.length})</span>\n${lines}\n\n${also}` };
}

// ── Helm: moving the vessel ─────────────────────────────────────────────────────
// She's one ship under way on a clock (./ship.js, docs/proposals/echelon-superyacht.md "How she moves"): an order from
// the bridge changes what her engines and rudder are doing, and she goes on doing it until told otherwise. Her exterior
// zone's grid_x/grid_y follow her tile by tile; the interior map is coordinate-independent, so nothing inside moves.
// When she comes to rest beside a pier a gangway exit is wired both ways (guarded by yacht:board) so invitees can walk
// aboard; that exit is torn down the moment she gets under way again.
//
//   sail <dir> [bell]     come round to that heading and hold it, till told to stop or the water runs out
//   sailto <x> <y> [bell] a charted passage, and alongside if there's a pier there
//   stop                  all stop: she comes astern till the way's off her
const EXTERIOR = 'zone_echelon_exterior';
const DEFAULT_BELL = 0.5;               // a typed order with no bell = Half Ahead
const CRUISE_KN = 13, SLOW_KN = 4;      // the telegraph's top and bottom: her service speed, and as slow as she'll steer
const bellKnots = (t) => +(SLOW_KN + (CRUISE_KN - SLOW_KN) * t).toFixed(1);
const bellFor = (kn) => Math.max(0, Math.min(1, (kn - SLOW_KN) / (CRUISE_KN - SLOW_KN)));   // the bell that rings for a speed: she may be given less than was asked
const knots = (ms) => ms / 0.5144;
const DOCK_SOURCE = 'yacht_dock';
// A typed order names one of the eight points
const DIR_ALIAS = {
  n: 'north', s: 'south', e: 'east', w: 'west', ne: 'northeast', nw: 'northwest', se: 'southeast', sw: 'southwest',
  north: 'north', south: 'south', east: 'east', west: 'west',
  northeast: 'northeast', northwest: 'northwest', southeast: 'southeast', southwest: 'southwest',
};
const DIR_DEG = { north: 0, northeast: 45, east: 90, southeast: 135, south: 180, southwest: 225, west: 270, northwest: 315 };
const REVERSE = { north: 'south', south: 'north', east: 'west', west: 'east', northeast: 'southwest', southwest: 'northeast', northwest: 'southeast', southeast: 'northwest' };
// The gangway only ever lowers to an ORTHOGONALLY adjacent pier (you can't walk a diagonal between
// zones), so pier-finding stays four-way even though she can sail the diagonals.
const ORTHO_DELTA = { north: [0, -1], south: [0, 1], east: [1, 0], west: [-1, 0] };

// ── THE SHIP ────────────────────────────────────────────────────────────────────
// Made once her zone's in, and put where the zone says she is. Everything about where she is goes out from the four
// calls in `on`: a knot to every page, a tile to the world, and how it ended.
let ship = null, skipped = 0;
const clock = () => Date.now() + skipped;   // hers and her engines' (the regress suite runs it on)
function layShip(ext = getZone(EXTERIOR), at = null) {
  if (!ext || ext.grid_x == null) return null;
  ship ||= createShip({
    id: EXTERIOR, isWater: isWaterTile, wind: windOnHer, now: clock,
    // she lies starboard-to a pier (dockTo)
    berthAt: (x, y) => { const p = adjacentPier(x, y); return p ? STARBOARD_TO[p.dir[0]] ?? null : null; },
    on: { knot: sendKnot, tile: crossTile, done: (how) => { settle(how).catch((e) => console.error('[yacht] settle:', e.message)); } },
  });
  const [x, y] = Array.isArray(at) && Math.round(at[0]) === ext.grid_x && Math.round(at[1]) === ext.grid_y ? at : [ext.grid_x, ext.grid_y];
  ship.place(x, y, Number(ext.flags?.heading) || 0);
  ship.limit(engines.out);
  return ship;
}
const theShip = () => ship || layShip();
const underway = () => !!ship?.underway;
// What blows on her, as the sim wants it: metres a second, and where it comes FROM (the weather's own is where it goes)
function windOnHer() {
  const ext = getZone(EXTERIOR), sky = ext && flightStateMod?.skyState?.(ext.grid_x, ext.grid_y);
  const kph = Number(sky?.wind) || 0, to = Number(sky?.field?.wind?.dir);
  return kph > 0 && Number.isFinite(to) ? { ms: kph / 3.6, from: (to + 180) % 360 } : null;
}
// ⚠ TO EVERYBODY ONLINE, NOT TO WHOEVER'S NEAR. It's 250 bytes every five seconds and only while she's under way, and
// who can see her (a pilot, a rig on the coast road, a walker, somebody in one of her own rooms) is worked out in five
// different places. A page with no 3-D view up keeps it for when it opens one.
function sendKnot() {
  const kn = flightStateMod?.shipKnot?.(EXTERIOR);
  if (!kn) return;
  for (const p of world.players.values()) sendToPlayer(p.id, { type: 'ship_knot', kn });
}
// Over the line into another tile. RAM only: the DB hears when she stops.
function crossTile(x, y) {
  const ext = getZone(EXTERIOR); if (!ext) return;
  const x0 = ext.grid_x, y0 = ext.grid_y;
  ext.grid_x = x; ext.grid_y = y;
  if (ext.flags) ext.flags.heading = +ship.state.hdg.toFixed(1);
  flightStateMod?.moveShipTile?.(EXTERIOR, x0, y0, x, y);
  // A helicopter parked on her deck sails with her, so its next takeoff lifts off from where she is now
  flightStateMod?.moveParkedAircraftTo?.(EXTERIOR, x, y, { save: false }).catch?.(() => {});
  emit('vessel.moved', { zone: EXTERIOR, x, y, x0, y0 });
}

// Players with the visual helm console open — we push them the live sky (real weather field) on a
// timer, exactly like the flight sim streams its sky. Pruned as they leave the bridge / go offline.
const helmViewers = new Set();
// The flight plugin owns the authoritative sky/weather field + the shared "making way" wake. Soft-
// imported (yacht → flight is the correct direction) and cached so the sky push isn't a dynamic
// import every tick.
let flightStateMod = null;
import('../flight/state.js').then(m => { flightStateMod = m; m.registerShipSim(EXTERIOR, () => ship); }).catch(() => {});

// Fast water lookup for the ship. Water tiles are static content (git owns them; they never change at runtime), so the
// coordinate set is built once and kept: planning one passage asks it thousands of times.
// Navigable water is `flags.terrain` — the ground-surface SSOT (docs/systems-terrain.md).
// The legacy `flags.water` boolean this used to test was DELETED 2026-07-30 and now sits on
// no tile in the game, so every test here read `undefined`: `waterSet()` built EMPTY (so
// `sailto` could never chart a course) and `sail <dir>` broke out on its first step (so a
// manual order never found a tile to move to). Both helm controls were dead, silently and
// together, because they share this one predicate. Same test the swimming plugin, the
// pathfinder and combat's `isWaterZone` migrated to.
// Exported ONLY so regress can cross-check it against the world's own terrain rather than
// re-stating the predicate (a test that repeats the implementation would have gone green on
// the dead flag too — which is exactly how this survived).
export const isWater = (z) => !!z && zoneTerrain(z) === 'water';

// ⚠ AND A PIER IS WATER TOO, BY ITS TERRAIN. A quay's planks stand on `terrain: 'water'` tiles with `flags.pier` or a
// building on them, so the old passage took her straight through the finger piers. She goes over open water only.
export const isNavigable = (z) => isWater(z) && !z.flags?.pier && !z.flags?.is_building && !z.flags?.building_type;

let _basin = null;
function basin() {
  if (_basin) return _basin;
  const water = new Set(), dry = new Set(), piers = new Map();
  for (const z of world.zones.values()) {
    if (z.map_id !== 'map_world' || z.id === EXTERIOR || (z.grid_z ?? 0) !== 0) continue;
    const k = z.grid_x + ',' + z.grid_y;
    if (z.flags?.pier) piers.set(k, z);
    if (isNavigable(z)) water.add(k); else dry.add(k);
  }
  for (const k of dry) water.delete(k);   // two zones on one tile: anything standing on it stops her
  return (_basin = { water, piers });
}
const isWaterTile = (x, y) => basin().water.has(x + ',' + y);

// A pier tile (flags.pier) orthogonally adjacent to (x,y), or null.
function adjacentPier(x, y) {
  for (const [dir, [dx, dy]] of Object.entries(ORTHO_DELTA)) {
    const t = basin().piers.get((x + dx) + ',' + (y + dy));
    if (t) return { pier: t, dir };
  }
  return null;
}

async function isDocked() {
  const { rows } = await query('SELECT 1 FROM zone_exit_overrides WHERE source=$1 LIMIT 1', [DOCK_SOURCE]);
  return rows.length > 0;
}

// The gangway goes up and down one at a time: an order and an arrival can land together, and each is two or three writes
let gangway = Promise.resolve();
const inTurn = (fn) => (gangway = gangway.then(fn, fn));

// Tear down every gangway exit, wherever it points. Robust across restarts — reads
// the persisted overrides rather than trusting in-memory state.
async function undockAll() {
  const { rows } = await query('SELECT zone_id, direction, target_zone FROM zone_exit_overrides WHERE source=$1', [DOCK_SOURCE]);
  for (const r of rows) await removeExitOverride(r.zone_id, r.direction, r.target_zone);
  // No gangway ⇒ no entrance. The Echelon is the one facade whose door is dynamic:
  // buildingEntranceDir reads flags.entrance, so clear it while she's underway.
  const ext = getZone(EXTERIOR);
  if (ext?.flags?.entrance != null) { ext.flags = { ...ext.flags }; delete ext.flags.entrance; }
}

// Wire the gangway both ways between the exterior tile and an adjacent pier.
async function dockTo(pierZoneId, dirYachtToPier) {
  await addExitOverride(EXTERIOR, dirYachtToPier, pierZoneId, DOCK_SOURCE);
  await addExitOverride(pierZoneId, REVERSE[dirYachtToPier], EXTERIOR, DOCK_SOURCE);
  // Her door faces the pier the gangway drops onto — authored live (see buildingEntranceDir).
  // She lies starboard-to: her boarding door is the foyer's starboard front, where its room stands you, and her
  // accommodation ladder comes down from it (yacht-hull.js STARBOARD_TO, docs/proposals/echelon-decks.md "Boarding her").
  // The ship brings herself round to that before this is called (settle, cmdDock).
  const ext = getZone(EXTERIOR);
  if (ext) ext.flags = { ...(ext.flags || {}), entrance: dirYachtToPier };
  sendKnot();   // the ladder's down, for everybody looking at her
}
// Whether she's lying on that pier as she should be: starboard-to, and not a ladder's length off
const alongside = (pier) => !!ship && Math.abs(turnTo(ship.state.hdg, STARBOARD_TO[pier.dir[0]] ?? 999)) < 4
  && Math.hypot(ship.state.x - ship.tile[0], ship.state.y - ship.tile[1]) < 0.12;

// WHAT SHE'S BEEN TOLD, for the console and for anybody asking: { to, course, hdg, kn, bell, at, sec }. Null at rest.
let orders = null;
const leftOf = () => (orders?.sec ? Math.max(0, orders.at + orders.sec * 1000 - clock()) : 0);
const wayNow = () => (underway() && orders ? { ...(orders.hands ? { hands: true } : {}), to: orders.to || null, course: orders.course || null, hdg: orders.hdg ?? null, bell: orders.bell, left: leftOf(), ...(orders.stopping ? { stopping: true } : {}) } : null);
const POINTS = ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'];
const pointOf = (deg) => POINTS[Math.round((((deg % 360) + 360) % 360) / 45) % 8];
const about = (sec) => (sec < 90 ? `${Math.max(5, Math.round(sec / 5) * 5)} seconds` : `${Math.round(sec / 60)} minutes`);

function helmStatus(ext, dockedPierName) {
  const s = theShip()?.state, way = wayNow(), kn = s ? knots(Math.hypot(s.u, s.v)) : 0;
  const doing = !way ? (dockedPierName ? `Lying alongside ${dockedPierName}.` : 'Lying still, no pier alongside.')
    : `Making ${kn.toFixed(1)} knots, heading ${pointOf(s.hdg)}${way.stopping ? ', and stopping' : way.hdg != null && Math.abs(turnTo(s.hdg, way.hdg)) > 10 ? ` and coming round to ${way.hdg % 45 ? way.hdg + '°' : pointOf(way.hdg)}` : ''}${way.to ? `, for ${way.to[0]}, ${way.to[1]}: about ${about(way.left / 1000)} to go` : ''}.`;
  return `<span class="help-header">ECHELON: HELM</span>\nPosition: ${ext.grid_x}, ${ext.grid_y} (Coldwater Basin)\n${doing}\nUsage: sail &lt;n|ne|e|se|s|sw|w|nw or 0-359&gt; [bell 1-100], sailto &lt;x&gt; &lt;y&gt;, stop`;
}

const DECK_ZONES = [EXTERIOR, 'zone_echelon_bridge', 'zone_echelon_stern', 'zone_echelon_foyer'];
const tellDeck = (bc, message, except = null) => { for (const zid of DECK_ZONES) bc?.(zid, { type: 'zone_event', message }, except); };

// She's come to rest: at the end of a passage ('arrived'), because she was told to ('stopped'), or because there was no
// more water ahead of her ('shoal'). Now her place is worth writing down, and if she's lying on a pier the gangway goes
// down.
async function settle(how) {
  const ext = getZone(EXTERIOR);
  if (!ext) return;
  orders = null; anchored = how === 'anchor';
  ext.flags = { ...(ext.flags || {}), heading: +ship.state.hdg.toFixed(1) };
  const { grid_x: x, grid_y: y } = ext, bc = getBroadcast();
  tellDeck(bc, how === 'anchor' ? 'The chain stops running and comes taut. The Echelon swings to her anchor and lies still.' : how === 'shoal' ? 'The engines go hard astern and the deck shudders. The Echelon stops with nothing left ahead of her but shallows.'
    : how === 'arrived' ? 'The engines ease back to idle. The Echelon has stopped.' : 'The engines go astern, then quiet. The Echelon lies stopped in the water.');
  broadcastSettled(bc);   // let the making-way roar fall away everywhere aboard
  for (const pid of helmViewers) sendHelmWorld(pid, 'helm_arrived');
  tellBridge();
  await persistYachtPos(x, y, ext.flags.heading, [+ship.state.x.toFixed(3), +ship.state.y.toFixed(3)]);
  await flightStateMod?.moveParkedAircraftTo?.(EXTERIOR, x, y);
  const pier = adjacentPier(x, y);
  if (pier && alongside(pier)) handLines('drops a line over the bollard and makes it fast');
  // ⚠ SHE MAY BE OFF AGAIN BY NOW. Both writes waited, and an order given meanwhile has had the gangway up.
  if (pier) await inTurn(async () => { if (!underway() && alongside(pier)) await dockTo(pier.pier.id, pier.dir); });
}

// The unified `stop` verb takes her way off. Cheap-guarded so it's a no-op for every other player's `stop`
// (combat/scavenging/etc.).
on('player.stop', ({ player, stopped }) => {
  if (!underway()) { if (forgetRung(player)) stopped.push('ringing for engines'); return; }
  if (!mayRun(player)) return;
  if (!getZone(player.current_zone)?.flags?.echelon_bridge) return;
  stopped.push('the Echelon');
  ringDown();
});
function ringDown() {
  captainSays(['All stop.', 'Stopping her.', 'All stop, aye.']);
  ship.halt();
  telegraph('The telegraph rings all stop, and then astern.');
  orders = { ...orders, hands: false, hdg: null, to: null, course: null, sec: 0, stopping: true };
  tellHelms();
}

// The window a helm is sent: the real basin round her, and again when she's gone HELM_RECENTRE tiles from its middle
const HELM_RECENTRE = 12, helmAt = new Map();   // player -> the middle of the window they have
function sendHelmWorld(pid, type) {
  const ext = getZone(EXTERIOR); if (!ext) return;
  const { grid_x: gx, grid_y: gy } = ext;
  helmAt.set(pid, [gx, gy]);
  sendToPlayer(pid, { type, gx, gy, map: flightStateMod?.yachtHelmWindow?.(gx, gy) || null, way: wayNow(), ...helmFar(gx, gy) });
}
const tellHelms = () => { for (const pid of helmViewers) sendToPlayer(pid, { type: 'helm_underway', way: wayNow() }); tellBridge(); };

// THE BRIDGE ITSELF (docs/systems-helm.md): what its displays need that a page can't work out from her knot, sent to
// everybody standing on it. What's moving near her, what she's been told, whether her electronics are up, and who has
// the wheel. ⚠ A dead radar is sent an EMPTY list, for pushHelmContacts' reason.
// (her bridge is the wheelhouse and its two wings, each with a console: every room flagged `echelon_bridge`)
let bridgeIds = null;
const bridgeRooms = () => { if (!bridgeIds?.length) bridgeIds = [...(world.zones?.values() || [])].filter((z) => z.flags?.echelon_bridge).map((z) => z.id); return bridgeIds; };
const onBridge = () => bridgeRooms().flatMap((id) => [...(getZone(id)?.players || [])]);
function plotNow() {
  const r = (x, k = 100) => Math.round((Number(x) || 0) * k) / k;
  return { type: 'helm_plot', dead: bridgeDead(), way: wayNow(), wheel: wheel.holder,
    contacts: helmContacts().slice(0, 24).map((c) => ({ id: c.id, x: r(c.x), y: r(c.y), hdg: Math.round(c.hdg || 0), alt: Math.round(c.alt || 0), cls: c.cls || null, name: c.reg || c.name || null })) };
}
function tellBridge() { const ids = onBridge(); if (ids.length) { const m = plotNow(); for (const pid of ids) sendToPlayer(pid, m); } }
schedule('2s', tellBridge);
on('zone.entered', ({ actor, zone }) => {
  if (!actor?.id) return;
  // walking off, out to a wing included: the hands were on the console in the room you've left
  if (wheelIn !== zone) wheel.drop(actor.id);
  if (getZone(zone)?.flags?.echelon_bridge) sendToPlayer(actor.id, plotNow());
});
on('player.logout', ({ id }) => { if (id) wheel.drop(id); });

let wheelIn = null;   // the room whose console the hands are on
const wheel = createWheel({
  ship: theShip, may: (p) => conRefusal(p),
  // their hands want an engine that isn't running: it's rung for, and what they asked is asked again when it's up
  cold: (player) => ringFor(player, () => { const p = getLivePlayer(player.id); if (p) wheel.again(p); }),
  castOff: (player, was) => {
    const fresh = !orders?.hands, top = Math.max(0, ship.job?.stages[0].o.port || 0, ship.job?.stages[0].o.stbd || 0);
    ringNotch(ship.job?.stages[0].o);
    if (was && !fresh) { orders.bell = top; return; }     // still the same pair of hands: nothing to say, and nothing to do
    getUnderway({ hands: true, bell: top }, player, null, was).catch((e) => console.error('[yacht] casting off:', e.message));
  },
  changed: () => tellBridge(),
  letGo: (S) => {
    if (!S) return;
    if (S.stopping) orders = { ...orders, hands: false, stopping: true }; else orders = { hdg: Math.round(ship.job.hdg), kn: S.kn, bell: bellFor(S.kn), at: clock() };
    tellHelms();
  },
});
on('helm.hands', (m) => { const p = getLivePlayer(m.playerId); if (p) wheel.hands(p, m); });
on('vessel.moved', ({ zone, x, y }) => {
  if (zone !== EXTERIOR) return;
  for (const pid of helmViewers) { const at = helmAt.get(pid); if (!at || Math.max(Math.abs(at[0] - x), Math.abs(at[1] - y)) >= HELM_RECENTRE) sendHelmWorld(pid, 'helm_world'); }
});

// Push the live sky (time/weather + the REAL moving weather field) to every open helm console —
// the same field the flight sim renders out its canopy.
function pushHelmLive() {
  if (!helmViewers.size) return;
  const sky = flightStateMod?.skyState?.() || null;
  for (const pid of [...helmViewers]) {
    const p = getLivePlayer(pid);
    if (!p || !getZone(p.current_zone)?.flags?.echelon_bridge) { helmViewers.delete(pid); continue; }
    // The people on the quay ride the sky's clock, as the free camera's do: an NPC steps a tile every
    // 15 s and the client walks them between.
    if (sky) sendToPlayer(pid, { type: 'helm_sky', sky, actors: helmActors() });
  }
}
schedule('15s', pushHelmLive);

// Planes over the Basin: stream airborne craft near the Echelon to every open helm so the chase
// view paints them (charter + player aircraft), refreshed briskly since they move. Only while
// someone's at the helm; sends an empty list to clear when the sky's empty.
function pushHelmContacts() {
  if (!helmViewers.size) return;
  const ext = getZone(EXTERIOR); if (!ext) return;
  // ⚠ AN EMPTY LIST, NOT A SKIPPED PUSH. This scheduler already uses the empty
  // list to mean "the sky is clear", and the client clears its plot off it — so
  // simply not sending while the radar is cooked would leave the last contacts
  // frozen on the screen, which is worse than a blank one: a driver would fly
  // her past traffic that is no longer there.
  for (const pid of helmViewers) sendToPlayer(pid, { type: 'helm_contacts', contacts: helmContacts() });
}
// The plot itself, so the rule about a cooked radar has exactly one statement of
// it and the regress suite reads that one rather than a copy that could agree
// with it today and not next month.
// What a helm is sent beside the window, so the basin from her bridge is the city everybody else
// sees: the towers past the window, the highway past it, the region's grade and the quay's people.
function helmFar(x, y) {
  const m = flightStateMod; if (!m) return {};
  return { skyline: m.skylineNear(x, y), regions: m.nearbyRegions(x, y), roads: m.farRoadsNear(x, y, m.FAR_ROAD_R), actors: helmActors() };
}
function helmActors() {
  const ext = getZone(EXTERIOR);
  return ext && ext.grid_x != null ? streetActors(ext.grid_x, ext.grid_y, 36) : [];
}
function helmContacts() {
  const ext = getZone(EXTERIOR);
  if (!ext) return [];
  // Everything moving near her, not only what flies: the boats she passes and the rigs on the quay.
  return bridgeDead() ? [] : (flightStateMod?.worldContactsNear?.(ext.grid_x, ext.grid_y, 26) || []);
}
schedule('2s', pushHelmContacts);

// ── THE BRIDGE ELECTRONICS, AND WHAT AN EMP PULSE DOES TO THEM ───────────────
//
// She is not a vehicle anybody sims — she is a zone at a tile — so the whole of
// her state here is one timestamp, RAM-only, and the two things that read it are
// the radar plot above and the chart plotter (`sailto`).
//
// ⚠ `sail <direction>` KEEPS WORKING AND `sailto <place>` DOES NOT, and that
// split is the feature rather than an inconsistency. A ship is steered by eye
// off a compass and always has been; what the pulse took is the box that knows
// where things ARE. Refusing to let her move at all would strand a player on the
// water for the duration, which is the "never fatal on its own" rule the aircraft
// hazard is built to and which applies here with more force — she is a building
// people live in.
let bridgeEmpUntil = 0;
const bridgeElecDead = () => Date.now() < bridgeEmpUntil;
// Her displays want mains as well as not being cooked. ⚠ `offline` and nothing else: a room the power sim hasn't been
// round yet isn't a blacked-out one.
const shipDark = () => getZonePowerStatus('zone_echelon_bridge') === 'offline';
const bridgeDead = () => bridgeElecDead() || shipDark();

function knockOutBridge(until) {
  if (until <= Date.now()) return;
  const already = bridgeElecDead();
  bridgeEmpUntil = Math.max(bridgeEmpUntil, until);
  const bc = getBroadcast();
  if (!already) {
    for (const z of yachtZones()) {
      bc?.(z.id, { type: 'zone_event', message:
        '<span class="text-red">Every screen aboard whites out and dies. The engines never falter (they do not need to be told anything) but the plot, the radar and the radios are gone.</span>' }, null);
    }
  }
  clearTimeout(bridgeEmpTimer);
  bridgeEmpTimer = setTimeout(() => {
    if (bridgeElecDead()) return;             // a later pulse owns it now
    bridgeEmpUntil = 0;
    for (const z of yachtZones()) {
      getBroadcast()?.(z.id, { type: 'zone_event', message:
        '<span class="text-cyan">The bridge comes back a console at a time, each one announcing itself with a chime nobody asked for.</span>' }, null);
    }
  }, bridgeEmpUntil - Date.now() + 250);
  bridgeEmpTimer.unref?.();
}
let bridgeEmpTimer = null;

// ⚠ CREWED MEANS SOMEBODY IS ABOARD, and it has to, because this list also
// decides where a pulse can LAND. An empty ship moored at the quay is a place
// with no electronics anybody is using; putting the storm's epicentre on her
// would be rolling it onto furniture.
function crewedYacht() {
  const ext = getZone(EXTERIOR);
  if (!ext || ext.grid_x == null || ext.grid_y == null) return [];
  const aboard = yachtZones().some(z => z.players?.size);
  if (!aboard) return [];
  return [{ mapId: ext.map_id || 'map_world', x: ext.grid_x, y: ext.grid_y, knockOut: knockOutBridge }];
}

// Regress only (never loaded in production — see plugin-standard.md). The pulse
// arrives through a gather hook and an event, neither of which a suite can fire
// without a storm, so the two states and the plot are reachable directly.
// `helmContactsNow` is the function the scheduler pushes, not a restatement of
// it — a second copy of the rule would agree today and drift tomorrow, and the
// test would be testing itself.
export const _yachtTest = {
  wheel, plotNow, skip(ms) { skipped = ms ? skipped + ms : 0; }, get engines() { return engines; }, ringing: () => !!rungFor, shipDark,
  // the pier she's lying alongside, if she is
  berthed() { const z = getZone(EXTERIOR), b = !underway() && adjacentPier(z.grid_x, z.grid_y); return b && alongside(b) ? b : null; },
  bridgeElecDead,
  knockOutBridge,
  clearBridgeEmp() { clearTimeout(bridgeEmpTimer); bridgeEmpUntil = 0; },
  ship: theShip,
  wayNow,
  isNavigable: isWaterTile,
  // put her somewhere with nothing running, as a boot does: the suite gives real orders, and they'd be written down
  lay(x, y, heading, at = null) {
    const ext = getZone(EXTERIOR), x0 = ext.grid_x, y0 = ext.grid_y;
    ext.grid_x = x; ext.grid_y = y; ext.flags = { ...ext.flags, heading }; orders = null;
    flightStateMod?.moveShipTile?.(EXTERIOR, x0, y0, x, y);
    return layShip(ext, at);
  },
  helmContactsNow: helmContacts,
  house, get crew() { return crew; }, crewOf, seeOff, serveMeals, giveCon(p) { con = { id: p.id, name: p.handle }; }, takeCon() { con = null; }, forgetMet() { met.clear(); },
  crewedYacht,
};

// Walking off the bridge closes the helm at once (you can only steer from the bridge) — don't wait
// for the 15s prune. The client `helm_close` hands the pane back to the room view.
on('zone.entered', ({ actor, zone }) => {
  if (!actor?.id || !helmViewers.has(actor.id)) return;
  if (getZone(zone)?.flags?.echelon_bridge) return;   // still on the bridge — keep the console up
  helmViewers.delete(actor.id); helmAt.delete(actor.id);
  sendToPlayer(actor.id, { type: 'helm_close' });
});

// ── Engine audio: the making-way roar, heard through the whole ship ───────────
// Every yacht zone hears the engines while she's under way, roaring to life then settling — but at
// a per-zone loudness: full in the engine room, muted in the owner's suite, mid everywhere else.
let herIds = null;
const yachtZones = () => { if (!herIds?.length) herIds = [...world.zones.values()].filter((z) => z.flags?.yacht).map((z) => z.id); return herIds.map((id) => getZone(id)).filter(Boolean); };
function engineLevelFor(z) {
  const id = z.id || '';
  if (z.flags?.echelon_engine || z.flags?.echelon_engineering || /engine|engineering/.test(id)) return 1.0;
  if (z.flags?.echelon_suite || /suite|boudoir/.test(id)) return 0.22;   // quieter in the suite
  return 0.55;
}
// `yacht_settled` ends the roar; this is only how long a page that never hears it goes on. An order to hold a heading has
// no end to name.
const ROAR_MS = 15 * 60_000;
function broadcastUnderway(bc, durationMs = ROAR_MS) {
  for (const z of yachtZones()) bc?.(z.id, { type: 'yacht_underway', level: engineLevelFor(z), durationMs }, null);
}
function broadcastSettled(bc) {
  for (const z of yachtZones()) bc?.(z.id, { type: 'yacht_settled' }, null);
}
// Entering a yacht zone mid-passage picks up that zone's roar level (so walking from the deck down
// into the engine room gets louder, and into the suite quieter, without waiting for the next sail).
on('zone.entered', ({ actor, zone }) => {
  if (!actor?.id || !underway()) return;
  const z = getZone(zone);
  if (!z?.flags?.yacht) return;
  sendToPlayer(actor.id, { type: 'yacht_underway', level: engineLevelFor(z), durationMs: ROAR_MS });
});

let toldCastOff = 0;
// An order's been given: the gangway comes in, everybody aboard hears it, and every console knows what she's doing.
async function getUnderway(what, player, broadcast, wasUnderway) {
  orders = { ...what, at: clock() };
  const bc = broadcast || getBroadcast();
  if (!wasUnderway) {
    // (nudging her on to a berth by hand casts her off every few seconds, and the deck doesn't need telling each time)
    if (!what.hands || Date.now() - toldCastOff > 60_000) tellDeck(bc, anchored ? 'The anchor comes up, the engines come up under the deck and the Echelon gets under way.' : 'The engines come up under the deck and the Echelon gets under way.', player.id);
    anchored = false;
    toldCastOff = Date.now();
    broadcastUnderway(bc);
  }
  if (!what.hands) { telegraph(`The telegraph rings for ${what.kn} knots.`); captainSays(what.to ? ["Course looks good. I'll keep an eye on her.", 'Got it. Taking her there now.', "That's fine. There's plenty of water that way."] : ['Okay, coming round now.', 'Got it.', "Coming round. I'll hold her there."]); }
  tellBelow();
  tellHelms();
  if (wasUnderway) return;
  if (getZone(EXTERIOR)?.flags?.entrance) handLines('casts off the last of the lines and coils it down');
  await inTurn(undockAll);
  sendKnot();   // the ladder's up
}
// Who may give her orders, on the bridge or below
const mayRun = (player) => isOwner(player) || player?.role === 'admin' || hasCon(player);
const NO_CON = { type: 'error', message: `You haven't got the con. ${OWNER_HANDLE} decides who steers her.` };
// Only from her bridge, and only by whoever has the con. Null when they may give an order.
function conRefusal(player) {
  if (!mayRun(player)) return getZone(player.current_zone)?.flags?.echelon_bridge ? NO_CON : ADMIN_ONLY;
  if (!getZone(EXTERIOR) || !theShip()) return { type: 'error', message: "The Echelon isn't on the water right now." };
  if (!getZone(player.current_zone)?.flags?.echelon_bridge) return { type: 'error', message: 'You can only steer the Echelon from her bridge.' };
  return null;
}
const bellArg = (a) => { const n = parseInt(a, 10); return Number.isFinite(n) ? Math.max(0, Math.min(1, n / 100)) : DEFAULT_BELL; };
// an order she can't carry out: she keeps the last one, and the console stops waiting for this one
function refuse(player, message) {
  if (helmViewers.has(player.id)) sendToPlayer(player.id, { type: 'helm_hold', way: wayNow() });
  return { type: 'error', message };
}

async function cmdSail(args, raw, player, broadcast) {
  const no = conRefusal(player); if (no) return no;
  // one of the eight points, or a bearing: the helm's wheel sends `sail 137 60`
  const ext = getZone(EXTERIOR), a0 = String(args?.[0] || '').toLowerCase(), deg = /^\d{1,3}$/.test(a0) && Number(a0) <= 360 ? Number(a0) % 360 : null;
  const dirWord = DIR_ALIAS[a0] || (deg != null ? (deg % 45 ? `${String(deg).padStart(3, '0')}°` : pointOf(deg)) : null);
  if (!dirWord) return { type: 'system', message: helmStatus(ext, adjacentPier(ext.grid_x, ext.grid_y)?.pier?.name) };
  // the helm's telegraph sends the bell as 1–100; a typed order defaults to half
  const asked = bellKnots(bellArg(args?.[1])), hdg = deg ?? DIR_DEG[dirWord];
  const wait = whenUp(player, () => { const why = ship.wouldSteer(hdg, asked); return why ? noRun(player, why, dirWord) : null; }, () => sailTo(hdg, asked, dirWord, player, broadcast));
  return wait || sailTo(hdg, asked, dirWord, player, broadcast);
}
const noRun = (player, why, dirWord) => refuse(player, why === 'short' ? `There's no run of water to the ${dirWord}. She'd be stopping again before she'd got going.`
    : `She'd be aground before she was round. There isn't the water to take her ${dirWord} from here.`);
async function sailTo(hdg, asked, dirWord, player, broadcast) {
  const was = underway(), S = ship.steer(hdg, asked), kn = S.kn;
  if (S.why) return noRun(player, S.why, dirWord);
  await getUnderway({ hdg, kn, bell: bellFor(kn) }, player, broadcast, was);
  return { type: 'system', message: `You put the helm over and ring for ${kn} knots${kn < asked ? ", which is all there's room for" : ''}. The Echelon comes round to the ${dirWord}, and she'll hold it until you <span class="action-link cmd-link" data-action="cmd" data-cmd="stop">stop</span> her or run out of water.` };
}

const NO_PASSAGE = {
  land: "That isn't open water.",
  there: "She's already there.",
  narrow: "There's nowhere near there to turn her round, so she'd have to come out backwards. She won't go in.",
  'no channel': "There's no channel to it that she'll fit through.",
  'no room': "Every way of doing it puts her aground. Try somewhere with more water round it.",
};
// A charted passage to a water tile, laid in and rehearsed by the ship before she moves (ship.js plan), and alongside if
// there's a pier there. An EMP pulse takes this and leaves `sail` (knockOutBridge).
async function cmdSailTo(args, raw, player, broadcast) {
  const no = conRefusal(player); if (no) return no;
  if (bridgeDead()) {
    return { type: 'error', message: 'The chart plotter is a dead pane of glass. You could still take her out on the compass (<span class="text-dim">sail &lt;direction&gt;</span>) but nothing aboard will plot you a course.' };
  }
  const tx = parseInt(args?.[0], 10), ty = parseInt(args?.[1], 10);
  if (!Number.isFinite(tx) || !Number.isFinite(ty)) return { type: 'error', message: 'Usage: sailto <x> <y> [bell 1-100]. Lay in a course to a water tile.' };
  const bell = bellArg(args?.[2]), kn = bellKnots(bell);
  const wait = whenUp(player, () => { const why = ship.wouldGo(tx, ty, kn); return why ? noPassage(player, why) : null; }, () => layIn(tx, ty, bell, player, broadcast));
  return wait || layIn(tx, ty, bell, player, broadcast);
}
const noPassage = (player, why) => refuse(player, NO_PASSAGE[why] || NO_PASSAGE['no room']);
async function layIn(tx, ty, bell, player, broadcast) {
  const kn = bellKnots(bell), was = underway(), P = ship.goTo(tx, ty, kn);
  if (P.why) return noPassage(player, P.why);
  await getUnderway({ to: [tx, ty], course: P.course, sec: P.sec, kn, bell }, player, broadcast, was);
  const m = P.course.reduce((a, c, i) => (i ? a + Math.hypot(c[0] - P.course[i - 1][0], c[1] - P.course[i - 1][1]) : 0), 0) * TILE_M, pier = adjacentPier(tx, ty);
  return { type: 'system', message: `Course laid in: ${m > 950 ? (m / 1000).toFixed(1) + ' km' : Math.round(m / 10) * 10 + ' m'} to ${tx}, ${ty}${pier ? `, alongside ${pier.pier.name}` : ''}. About ${about(P.sec)}.` };
}

async function cmdDock(args, raw, player) {
  if (!mayRun(player)) return ADMIN_ONLY;
  const ext = getZone(EXTERIOR);
  if (!ext || !theShip()) return { type: 'error', message: "The Echelon isn't on the water right now." };
  if (underway()) return { type: 'error', message: "She's under way. Stop her first." };
  if (await isDocked()) {
    await undockAll();
    sendKnot();
    return { type: 'system', message: 'The gangway retracts. The Echelon is free to move.' };
  }
  const pier = adjacentPier(ext.grid_x, ext.grid_y);
  if (!pier) return { type: 'error', message: "There's no pier alongside. Bring her beside one first." };
  // lying on some other heading, or a few metres off: she brings herself in, and settling puts the gangway down
  if (!alongside(pier)) {
    const wait = whenUp(player, null, () => cmdDock(args, raw, player)); if (wait) return wait;
    const P = ship.goTo(ext.grid_x, ext.grid_y, SLOW_KN);
    if (P.why) return { type: 'error', message: `There isn't room to bring her round alongside ${pier.pier.name} from here. Take her off and come in again.` };
    await getUnderway({ to: [ext.grid_x, ext.grid_y], sec: P.sec, kn: SLOW_KN, bell: 0 }, player, null, false);
    return { type: 'system', message: `The thrusters start up, and the Echelon comes round to lie alongside ${pier.pier.name}. The gangway goes down when she's there, in about ${about(P.sec)}.` };
  }
  await dockTo(pier.pier.id, pier.dir);
  return { type: 'system', message: `The gangway lowers to ${pier.pier.name}. ${house.open ? 'Anybody may board or step ashore.' : 'Invited guests may now board or step ashore.'}` };
}

// ── Secret teleporter closet ────────────────────────────────────────────────────
// A hidden furniture (flags.teleporter, flags.teleport_target=<zone id>) links Cyd's
// Embassy apartment to a secure room aboard the Echelon, and back — the owner's
// private way aboard regardless of where the yacht is or whether it's docked. To
// anyone not approved it is, and must appear to be, an ordinary closet: the secret
// is never disclosed. It bypasses embarkation/docking but still respects the same
// approval check as every other way aboard.
const CLOSET_MUNDANE = [
  'You rummage through the closet. Coats, a dead umbrella, the smell of old cedar. Nothing else.',
  'You open the closet. Empty hangers chime against each other. Just a closet.',
  'You poke around inside the closet. Dust, a single lost glove, bare shelving. Nothing of interest.',
];

async function doUseTeleporter(args, raw, player, broadcast) {
  // Key presence off the write-funneled world.furniture Map — the old
  // `flags::text LIKE '%"teleporter"%'` cast every furniture row's JSONB to text
  // (unindexable) on a `use` path, to answer something already in RAM.
  const teleporter = getZoneFurniture(player.current_zone).find(f => f.flags && 'teleporter' in f.flags);
  if (!teleporter) return undefined; // no teleporter here — fall through to normal `use`
  const flags = teleporter.flags || {};

  // Not approved → it's just a closet. Never reveal the mechanism.
  if (!(await isInvited(player))) {
    return { type: 'emote', message: CLOSET_MUNDANE[Math.floor((player.id?.length || 0) % CLOSET_MUNDANE.length)] };
  }
  const dest = flags.teleport_target;
  if (!getZone(dest)) return { type: 'error', message: 'The closet hums, but the far end is dark. Nothing happens.' };
  // ⚠ THE SUITE'S MIRROR OPENS ONLY IN THE DARK (flags.opens_dark). Its glass is two-way and the boudoir's lamp behind
  // it never goes right down, so with the suite's own lights on it's a mirror like any other. Put them all out and a
  // thin pink line shows round one panel, and that panel gives under your hand. Lit means any of the room's own
  // fixtures burning (RAM, the furniture Map), never the room's `always_lit`, which is about seeing, not switches.
  if (flags.opens_dark && getZoneFurniture(player.current_zone).some((f) => f.object_type === 'light' && Number(f.light_on) === 1)) {
    return { type: 'emote', message: 'You press the mirror. It\'s cool, solid glass, and the suite behind you is lit up in it, every lamp twice. Near one edge the glass looks very slightly warmer than the rest, the way it would with something lit behind it.' };
  }

  const bc = broadcast || getBroadcast();
  sendToPlayer(player.id, { type: 'output', message: flags.opens_dark
    ? 'In the dark the pink line round the third panel is plain. You lay your palm on it and the glass gives a centimetre, unlatches, and swings inward on a warm red room.'
    : 'You press the false back of the closet. It swings inward onto a lit alcove, and the world folds sideways around you.' });
  await dispatchAction({ type: 'TELEPORT', actor: player, params: { zone_id: dest }, context: { broadcast: bc } });
  const zone = getZone(dest);
  return zone
    ? { type: 'move', message: await describeZone(zone, player), zone: dest, minimap: getMinimapData(dest, 8, player) }
    : { type: 'emote', message: 'You step through into somewhere else.' };
}

export const specializedActions = [
  { verb: 'use', requiredTag: 'teleporter', handler: doUseTeleporter },
];

// `helm` (admin, on the bridge) opens the visual helm console — the client takes over the area
// pane with the chase view + wheel (dispatch `helm_open`), exactly like the flight sim's cockpit.
// AHEAD in that UI fires the ordinary `sail` command, so all the movement rules stay server-side.
async function cmdHelmConsole(args, raw, player) {
  // Leaving is DETERMINISTIC — the client's ✕ sends `helm close`, which always steps back and never
  // re-opens. Routing the exit through the plain toggle below let a helmViewers desync (see the
  // pushHelmLive zone sweep) flip it back OPEN, so you had to close a second time. Handle it first,
  // before the admin/bridge gates, so closing always works even if you've since left the bridge.
  // ⚠ AND ONLY WHEN THE CLOSE IS OURS. This verb is shared with the marina's race boat (see the
  // BOAT_HELM delegation below), so an unconditional intercept here answers `helm close` for a
  // helmsman who has never been aboard the Echelon and sends a `helm_close` to a client with no
  // helm open — harmless, and it swallows the word from whoever it was meant for.
  if ((args[0] || '').toLowerCase() === 'close' && helmViewers.has(player.id)) {
    helmViewers.delete(player.id);
    sendToPlayer(player.id, { type: 'helm_close' });
    return { type: 'noop' };
  }
  // ── ⚠ `helm` IS TWO BOATS' WORD, AND THIS PLUGIN IS ONLY THE ONE THAT WON THE LOADER ──────
  //
  // `plugins/powerboat` declares `helm` too and loads first, so the last writer — this file — took
  // the verb outright: every `helm` a race-boat owner typed reached the Echelon and was refused for
  // not being on a bridge they have no business standing on. A collision is not a load error, it is
  // two systems quietly ceasing to work, which is the powerboat README's own warning landing on it.
  //
  // So the gate comes BEFORE the admin check and hands the word on rather than spending it: not on
  // her bridge ⇒ dispatch `BOAT_HELM` BY NAME, the `CHARGE_CRIME` idiom, so this file never imports
  // the marina and the marina never learns the Echelon exists. ⚠ An unregistered action RETURNS an
  // error rather than throwing, so a world with no powerboat plugin falls back to the refusal that
  // has always been here instead of answering "Unknown action: BOAT_HELM".
  const ext = getZone(EXTERIOR);
  if (!getZone(player.current_zone)?.flags?.echelon_bridge) {
    const { dispatchAction } = await import('../../server/engine/actions.js');
    const out = await dispatchAction({ type: 'BOAT_HELM', actor: player, params: { args, raw } });
    if (!(out?.type === 'error' && /^Unknown action:/.test(out.message || ''))) return out;
    return { type: 'error', message: 'You can only take the helm from her bridge.' };
  }
  if (!mayRun(player)) return NO_CON;
  if (!ext) return { type: 'error', message: "The Echelon isn't on the water right now." };
  const word = String(args[0] || '').toLowerCase();
  // `helm wheel`: from the chase console back to the wheel in the room. Shutting the console puts the room up again, so the
  // page is told the wheel's on its way (`soon`) and takes it when there's a room to stand in.
  const soon = word === 'wheel' && helmViewers.delete(player.id);
  if (soon) { helmAt.delete(player.id); sendToPlayer(player.id, { type: 'helm_close' }); }
  if (word && word !== 'chase' && word !== 'wheel') return helmOrder(word, args.slice(1).map((a) => String(a).toLowerCase()), player);
  // `helm` puts your hands on the wheel in the room (panels/room-helm.js), and again takes them off. A page with no room
  // to stand in asks for `helm chase` instead, the console and the view of her from astern.
  if (word === 'wheel' || (!word && !helmViewers.has(player.id))) {
    if (wheel.has(player.id)) return word ? { type: 'noop' } : helmOrder('leave', [], player);
    const other = wheel.take(player);
    if (other) return { type: 'error', message: `${other} has the wheel.` };
    wheelIn = player.current_zone;
    sendToPlayer(player.id, { ...plotNow(), type: 'helm_wheel', on: true, soon });
    getBroadcast()?.(player.current_zone, { type: 'zone_event', message: `${player.handle} takes the wheel.` }, player.id);
    captainSays(["She's all yours.", 'You have her.', "Go ahead, she's yours."]);
    return { type: 'system', message: `You take the wheel. <span class="text-dim">${underway() ? 'She holds what she was last told until you touch something.' : 'She lies where she is until you ask something of her.'}</span>` };
  }
  wheel.drop(player.id);
  // `helm chase` toggles: a second call while the console is up steps back from it (closes the client view).
  if (helmViewers.has(player.id)) {
    helmViewers.delete(player.id);
    sendToPlayer(player.id, { type: 'helm_close' });
    return { type: 'system', message: 'You step back from the helm.' };
  }
  // `way` is what she's doing already, so the console opens on it; the live sky (real weather field) goes up front and
  // pushHelmLive keeps it current. Where she is comes with her cell in the window, and then with her knots.
  const sky = flightStateMod?.skyState?.() || null, { grid_x: gx, grid_y: gy } = ext;
  const map = flightStateMod?.yachtHelmWindow?.(gx, gy) || null;   // the real basin around her
  sendToPlayer(player.id, { type: 'helm_open', gx, gy, heading: theShip()?.state.hdg ?? (Number(ext.flags?.heading) || 0), way: wayNow(), sky, map, ...helmFar(gx, gy) });
  helmAt.set(player.id, [gx, gy]);
  helmViewers.add(player.id);
  return { type: 'system', message: 'You take the helm. The console wakes under your hands.' };
}

// THE CONSOLE'S CONTROLS, SAID OUT LOUD. What the keys on it do, and what the levers and the wheel do for somebody typing:
// `helm half ahead`, `helm port slow astern`, `helm starboard 15`, `helm midships`, `helm thruster port`.
const SIDE = { port: 'port', p: 'port', left: 'port', starboard: 'stbd', stbd: 'stbd', s: 'stbd', right: 'stbd' };
const SIDE_NAME = { port: 'port', stbd: 'starboard' };
const HELM_USE = 'Usage: helm &lt;full|half|slow|dead slow&gt; [ahead|astern], helm &lt;port|starboard&gt; &lt;0-35&gt;, helm midships, helm thruster &lt;port|starboard|off&gt;, helm auto, helm berth, helm horn, helm wheel, helm chase, helm leave';
let hornAt = 0;
async function helmOrder(word, rest, player) {
  if (word === 'leave') {
    const had = wheel.has(player.id), was = underway() && !!orders?.hands;
    wheel.drop(player.id);
    sendToPlayer(player.id, { type: 'helm_wheel', on: false });
    if (!had) return { type: 'noop' };
    if (underway()) captainSays(['Okay, I have her.', "I've got her, thanks.", 'I have the wheel.']);
    return { type: 'system', message: !was ? 'You let go of the wheel.' : orders?.stopping ? "You let go of the wheel. There's no way on her to speak of, so she stops." : `You let go of the wheel. She holds ${String(orders?.hdg ?? 0).padStart(3, '0')}° at ${orders?.kn ?? 0} knots by herself.` };
  }
  const no = conRefusal(player); if (no) return no;
  const held = wheel.holder;
  if (held && held.id !== player.id) return { type: 'error', message: `${held.name} has the wheel.` };
  if (word === 'horn') return soundHorn(player);
  if (word === 'stop') {
    if (!underway()) return forgetRung(player) ? { type: 'system', message: 'You ring down again. She stays where she is.' } : { type: 'system', message: "She's already lying still." };
    ringDown();
    return { type: 'system', message: 'All stop. The engines go astern to take the way off her.' };
  }
  if (word === 'auto') {
    if (!underway()) return { type: 'error', message: 'There has to be some way on her before the autopilot has anything to hold.' };
    // off again: the wheel's yours, with the engines where they are
    if (orders && !orders.hands && !orders.stopping) { wheel.say(player, { rud: 0, thr: 0 }); return { type: 'system', message: 'Autopilot off. She answers to the wheel.' }; }
    const s = ship.state, kn = Math.round(Math.max(SLOW_KN, Math.min(CRUISE_KN, knots(s.u))) * 2) / 2, hdg = Math.round(s.hdg) % 360, S = ship.steer(hdg, kn);
    if (S.why) return refuse(player, "There isn't the water ahead of her to leave her to it.");
    await getUnderway({ hdg, kn: S.kn, bell: bellFor(S.kn) }, player, null, true);
    return { type: 'system', message: `Autopilot on: holding ${String(hdg).padStart(3, '0')}° at ${S.kn} knots.` };
  }
  if (word === 'berth') return goAlongside(player);
  if (word === 'midships' || word === 'amidships') return spoke(wheel.say(player, { rud: 0 }), 'Wheel amidships.');
  if (word === 'thruster') {
    const to = SIDE[rest[0]], off = /^(off|stop)$/.test(rest[0] || '');
    if (!to && !off) return { type: 'system', message: HELM_USE };
    return spoke(wheel.say(player, { thr: off ? 0 : to === 'port' ? -1 : 1 }), off ? 'Bow thruster off.' : `The bow thruster pushes her head to ${SIDE_NAME[to]}.`);
  }
  // one engine, or so many degrees of wheel
  const side = SIDE[word];
  if (side) {
    const deg = /^\d{1,2}$/.test(rest[0] || '') ? Math.min(35, Number(rest[0])) : null, v = deg == null ? bellFrom(rest.filter((w) => w !== 'engine').join(' ')) : null;
    if (deg != null) return spoke(wheel.say(player, { rud: side === 'port' ? -deg : deg }), deg ? `Wheel to ${SIDE_NAME[side]}, ${deg} degrees.` : 'Wheel amidships.');
    if (v != null) return spoke(wheel.say(player, { [side]: v }), `${side === 'port' ? 'Port' : 'Starboard'} engine ${bellName(v)}.`);
    return { type: 'system', message: HELM_USE };
  }
  const v = bellFrom([word, ...rest].join(' '));
  if (v == null) return { type: 'system', message: HELM_USE };
  return spoke(wheel.say(player, { port: v, stbd: v }), v ? `Both engines ${bellName(v)}.` : 'Both engines stopped. She runs on.');
}
const spoke = (r, message) => (r?.why === 'cold' ? { type: 'system', message: `${message} ${rungSaid()}` } : r?.why === 'anchor' ? { type: 'error', message: "She has no engines and the anchor's gone down. Nothing you ring for is answered till she's stopped." } : r?.why ? { type: 'error', message: "The watch has her engines astern to keep her off the shallows. Nothing you ring for is answered till she's stopped." } : { type: 'system', message });

// BERTH: alongside the nearest pier she can really get to. Each try rehearses a whole passage, so only the nearest few are.
const BERTH_REACH = 40, BERTH_TRIES = 5;
async function goAlongside(player) {
  if (bridgeDead()) return { type: 'error', message: 'The chart plotter is a dead pane of glass, and nothing aboard will find you a berth.' };
  const { x, y } = ship.state, here = getZone(EXTERIOR), mine = !underway() && adjacentPier(here.grid_x, here.grid_y);
  if (mine) {
    if (alongside(mine)) return { type: 'system', message: `She's already alongside ${mine.pier.name}.` };
    return cmdDock([], '', player);
  }
  const wait = whenUp(player, null, () => goAlongside(player)); if (wait) return wait;
  const at = new Map();
  for (const p of basin().piers.values()) for (const [dx, dy] of Object.values(ORTHO_DELTA)) {
    const tx = p.grid_x + dx, ty = p.grid_y + dy, d = Math.hypot(tx - x, ty - y);
    if (d <= BERTH_REACH && isWaterTile(tx, ty)) at.set(tx + ',' + ty, { tx, ty, d, name: p.name });
  }
  const near = [...at.values()].sort((a, b) => a.d - b.d), was = underway(), tried = [];
  for (const b of near) {
    if (tried.length >= BERTH_TRIES) break;
    // (the next plank along the same pier is the same answer)
    if (tried.some((t) => Math.hypot(t.tx - b.tx, t.ty - b.ty) < 2.5)) continue;
    tried.push(b);
    const P = ship.goTo(b.tx, b.ty, bellKnots(DEFAULT_BELL));
    if (P.why) continue;
    await getUnderway({ to: [b.tx, b.ty], course: P.course, sec: P.sec, kn: bellKnots(DEFAULT_BELL), bell: DEFAULT_BELL }, player, null, was);
    return { type: 'system', message: `Berth laid in: alongside ${b.name}, about ${about(P.sec)}. She'll bring herself in.` };
  }
  return refuse(player, near.length ? "There's no berth near here she can get into from where she is. Give her more water and try again." : "There's no pier within reach. Take her closer in.");
}

// HER HORN: heard all over her, and across the water by anybody out of doors within a mile's walk of her
const HORN_TILES = 42, HORN_MS = 5000;
function soundHorn(player) {
  if (Date.now() - hornAt < HORN_MS) return { type: 'noop' };
  hornAt = Date.now();
  const { x, y } = ship.state;
  for (const p of world.players.values()) {
    const z = getZone(p.current_zone); if (!z) continue;
    if (z.flags?.yacht) { sendToPlayer(p.id, { type: 'yacht_horn', m: 0, in: !z.flags.vessel }); if (p.id !== player.id) sendToPlayer(p.id, { type: 'zone_event', message: "The ship's horn sounds over your head: one long note you can feel in the deck." }); continue; }
    if (z.map_id !== 'map_world' || (z.grid_z ?? 0) !== 0 || z.flags?.is_building) continue;
    const d = Math.hypot(z.grid_x - x, z.grid_y - y);
    if (d > HORN_TILES) continue;
    sendToPlayer(p.id, { type: 'yacht_horn', m: Math.round(d * TILE_M) });
    sendToPlayer(p.id, { type: 'zone_event', message: `A ship's horn sounds ${d < 6 ? 'close by, loud enough to make you duck' : 'out on the Basin, one long low note'}.` });
  }
  return { type: 'system', message: 'You lean on the horn.' };
}

// A persistent "take the helm" call-to-action on her bridge — mirrors the airfield's
// hangar-bay line (flight's zone.describeRoom). The visual helm console is the primary
// way to steer her, so make it a click target on every look rather than a remembered
// verb. Fires per zone; returns undefined off the bridge so it never touches other rooms.
function describeBridge(zone) {
  if (!zone?.flags?.echelon_bridge) return undefined;
  if (zone.flags.echelon_wing) return `<span class="furniture-label">Docking console:</span> <span class="action-link cmd-link" data-action="cmd" data-cmd="helm" title="work the docking console">work the levers</span>`;
  return `<span class="furniture-label">Helm:</span> <span class="action-link cmd-link" data-action="cmd" data-cmd="helm" title="take the wheel">take the wheel</span> <span class="text-dim">or see her from astern, with the whole Basin to lay a course across:</span> <span class="action-link cmd-link" data-action="cmd" data-cmd="helm chase" title="the chase view">chase view</span>`;
}

// ── THE ENGINE ROOM ─────────────────────────────────────────────────────────────
// engines.js runs her four machines; this is what they're joined to. What's out goes to the ship as a limit (ship.js), the
// two generators are two rows the power sim already reads, and what's said goes to whoever's in her engine spaces (every
// room flagged `echelon_engines`: the gallery, the plates and the control room).
const GEN_ROW = { one: 'gen_echelon_one', two: 'gen_echelon_two' }, SPARE_GEN = 'gen_echelon_engine_portable';
let engineIds = null, anchored = false;
const engineRooms = () => { if (!engineIds?.length) engineIds = [...(world.zones?.values() || [])].filter((z) => z.flags?.echelon_engines).map((z) => z.id); return engineIds; };
const isBelow = (player) => !!getZone(player?.current_zone)?.flags?.echelon_engines;
const aboard = () => yachtZones().flatMap((z) => [...(z.players || [])]);
const sayBelow = (message, except = null) => { const bc = getBroadcast(); for (const id of engineRooms()) bc?.(id, { type: 'zone_event', message }, except); };
const sayBridge = (message, except = null) => { const bc = getBroadcast(); for (const id of bridgeRooms()) bc?.(id, { type: 'zone_event', message }, except); };

const namesOf = (ids) => (ids.length === 2 && ids.every((i) => MAINS.includes(i)) ? 'both engines' : ids.length === 2 && ids.every((i) => GENS.includes(i)) ? 'both generators' : ids.map((i) => 'the ' + MACHINES[i].name).join(' and '));
const capital = (s) => s[0].toUpperCase() + s.slice(1);
const heardOf = (what, ids, by) => {
  // with nobody else's hand on it, it's the engineer's when they're down there
  const eng = !by && what !== 'up' && what !== 'trip' ? crew.at('engines', engineRooms()) : null;
  if (eng) return `${eng.name} ${what === 'start' ? 'starts' : what === 'stop' ? 'shuts down' : 'resets'} ${namesOf(ids)}.${what === 'start' ? ` ${ids.length > 1 ? 'They begin' : 'It begins'} to turn over, slowly at first.` : ''}`;
  const n = capital(namesOf(ids)), many = ids.length > 1, v = (one, two) => (many ? two : one);
  return what === 'start' ? `${n} ${v('starts', 'start')} to turn over, slowly at first.` : what === 'up' ? `${n} ${v('is', 'are')} up to speed and ready.`
    : what === 'stop' ? `${n} ${v('runs', 'run')} down and ${v('stops', 'stop')}.` : what === 'trip' ? `${n} ${v('trips', 'trip')}. The steam shuts off with a bang and ${v('it runs', 'they run')} down.`
    : `The trip on ${namesOf(ids)} is reset.`;
};

const engines = createEngines({
  below: () => engineRooms().some((id) => [...(getZone(id)?.players || [])].some((pid) => mayRun(getLivePlayer(pid)))),
  underway, now: clock,
  // the engineer walks to the board, and the watch is as quick as that is
  quick: () => crew.eta('engines', CONTROL, { wake: true }) ?? 0,
  on: {
    sick() { crew.call('engines', CONTROL, { wake: true, hold: 90_000 }); },
    heard(what, ids, by) {
      sayBelow(heardOf(what, ids, by), by?.id);
      const mains = ids.filter((i) => MAINS.includes(i));
      if (what === 'trip' && mains.length) sayBridge(`An alarm goes on the engine panel: ${namesOf(mains)} tripped.`, by?.id);
    },
    limits(out) {
      const how = ship?.limit(out);
      if (how !== 'anchor' && how !== 'off') return;
      if (orders?.stopping && !(how === 'anchor' && !orders.anchor)) return;
      orders = { ...orders, hands: false, hdg: null, to: null, course: null, sec: 0, stopping: true, ...(how === 'anchor' ? { anchor: true } : {}) };
      tellDeck(getBroadcast(), how === 'anchor' ? "The engines aren't there to stop her. The anchor goes, and the chain runs out with a roar you feel through the deck." : "She's lost an engine. The passage is off, and the other one goes astern to stop her.");
      tellHelms();
    },
    power(up) { powerFrom(up).catch((e) => console.error('[yacht] power:', e.message)); },
    ready() { const r = rungFor; rungFor = null; if (r) Promise.resolve(r.run()).then((said) => { if (said?.message) sendToPlayer(r.id, { type: 'output', message: `The engines are ready. ${said.message}` }); }).catch((e) => console.error('[yacht] rung for:', e.message)); },
    changed() { tellBelow(); },
  },
});
schedule('1s', () => engines.tick());

async function powerFrom(up) {
  const on = GENS.filter((g) => up.includes(g)).map((g) => GEN_ROW[g]), off = GENS.filter((g) => !up.includes(g)).map((g) => GEN_ROW[g]);
  if (on.length) await patchGenerator(on, { status: 'online' });
  if (off.length) await patchGenerator(off, { status: 'offline' });
  await recomputePower();
}
// The rows say how the generators were when the server stopped. The portable set is for a dark ship, so with one of her
// own running it's put away, or tripping both would leave the lights on.
query('SELECT id, status FROM generators WHERE id = ANY($1)', [[...Object.values(GEN_ROW), SPARE_GEN]]).then(async ({ rows }) => {
  const is = (id) => rows.find((r) => r.id === id)?.status !== 'offline', up = GENS.filter((g) => is(GEN_ROW[g]));
  engines.wake(up);
  if (up.length && rows.some((r) => r.id === GEN_ROW[up[0]]) && rows.some((r) => r.id === SPARE_GEN && r.status !== 'offline')) await patchGenerator(SPARE_GEN, { status: 'offline' });
}).catch((e) => console.error('[yacht] generators:', e.message));
on('zone.power.changed', ({ zoneId }) => { if (zoneId !== 'zone_echelon_bridge') return; const S = theShip(); if (S) S.dark = shipDark(); sendKnot(); tellBridge(); tellBelow(); });

// What the panels below and the engine display on the bridge show. On a change, and to whoever walks in.
function plantMsg() {
  const load = yachtZones().reduce((a, z) => a + (getZonePowerLoad(z.id) || 0), 0);
  return { type: 'yacht_plant', plant: engines.now(), kw: Math.round(load), dark: shipDark(), way: underway(), ringing: engines.rung };
}
function tellBelow() { const ids = aboard(); if (ids.length) { const m = plantMsg(); for (const pid of ids) sendToPlayer(pid, m); } }
on('zone.entered', ({ actor, zone }) => { if (actor?.id && getZone(zone)?.flags?.yacht) sendToPlayer(actor.id, plantMsg()); });

// THE TELEGRAPH RINGS BELOW as it's worked on the bridge: once for each notch either lever goes over
let rungAt = '';
function telegraph(message) { rungAt = ''; sayBelow(message); for (const id of engineRooms()) getBroadcast()?.(id, { type: 'yacht_bell' }, null); }
function ringNotch(o) {
  if (!o) return;
  const p = notchOf(o.port), s = notchOf(o.stbd), k = p + ',' + s; if (k === rungAt) return;
  const [p0, s0] = rungAt ? rungAt.split(',').map(Number) : [0, 0];
  if (p === s ? p !== p0 || s !== s0 : true) telegraph(p === s ? `The telegraph rings: both engines ${bellName(o.port)}.` : `The telegraph rings: port ${bellName(o.port)}, starboard ${bellName(o.stbd)}.`);
  rungAt = k;
}

// ⚠ AN ORDER THAT WANTS ENGINES WAITS FOR THEM. It's checked now as if they were up, so she isn't warmed through for
// twenty seconds to be told there's no water that way; then it's rung down, and given when they're ready (engines.js).
let rungFor = null;
function ringFor(player, run) {
  const r = engines.ring(); if (!r) return null;
  const fresh = rungFor?.id !== player.id;
  rungFor = { id: player.id, run };
  if (fresh) { telegraph('The telegraph rings: the bridge wants engines.'); crew.call('engines', CONTROL, { wake: true, hold: 90_000 }); }
  return r;
}
function rungSaid() {
  const r = engines.ring(); if (!r) return '';
  return r.warming ? `The engines are still warming through: about ${about(r.left / 1000)}. She'll go when they're ready.`
    : r.below ? "The engines aren't running. There's somebody below to start them, and if they don't the watch will." : `The engines aren't running, so ${crew.who('engines', { wake: true })?.name || 'the watch below'} starts them: about ${about(r.left / 1000)}. She'll go when they're ready.`;
}
function whenUp(player, whyNot, run) {
  if (engines.ready()) return null;
  const no = whyNot?.(); if (no) return no;
  ringFor(player, run);
  if (helmViewers.has(player.id)) sendToPlayer(player.id, { type: 'helm_hold', way: wayNow(), warming: true });
  return { type: 'system', message: `You ring down. ${rungSaid()}` };
}
function forgetRung(player) {
  if (!rungFor || rungFor.id !== player?.id) return false;
  rungFor = null; engines.belay(); wheel.forget();
  sayBelow('The telegraph rings: finished with engines.');
  return true;
}

// `engine`: how they are; `engine start|stop|trip|reset [port|starboard|both|one|two|generators|all]`. From the bridge
// it's the telegraph, so `engine start` rings down and the watch does it.
const ENGINE_WORD = { port: ['port'], p: ['port'], left: ['port'], starboard: ['stbd'], stbd: ['stbd'], right: ['stbd'], both: MAINS, engines: MAINS, mains: MAINS, main: MAINS,
  one: ['one'], 1: ['one'], two: ['two'], 2: ['two'], generators: GENS, gens: GENS, generator: GENS, gen: GENS, all: ALL, everything: ALL };
const ENGINE_DO = { start: 'start', run: 'start', light: 'start', stop: 'stop', shut: 'stop', off: 'stop', trip: 'trip', kill: 'trip', reset: 'reset', clear: 'reset' };
const DONE = { start: 'You start', stop: 'You shut down', trip: 'You hit the trip on', reset: 'You reset' };
const WHY_NOT = { tripped: 'has tripped and wants resetting first', warming: 'is already warming through', up: 'is already running', cold: "isn't running", 'no power': 'needs a generator running before it can start', fine: "hasn't tripped" };
const STATE_SAID = { cold: 'stopped', ready: 'ready', running: 'running', tripped: 'tripped' };
const saidOf = (m) => (m.s === 'warming' ? `warming, ${Math.ceil(m.left / 1000)} seconds` : STATE_SAID[m.s]);
const engineLink = (cmd, text) => `<span class="action-link cmd-link" data-action="cmd" data-cmd="${cmd}">${text}</span>`;
function engineBoard() {
  const N = engines.now(), word = { port: 'port', stbd: 'starboard', one: 'one', two: 'two' };
  const next = (id) => (N[id].s === 'tripped' ? engineLink('engine reset ' + word[id], 'reset') : N[id].s === 'cold' ? engineLink('engine start ' + word[id], 'start') : `${engineLink('engine stop ' + word[id], 'stop')} ${engineLink('engine trip ' + word[id], 'trip')}`);
  return `<span class="help-header">ECHELON: ENGINES</span>\n${ALL.map((id) => `${capital(MACHINES[id].name)}: ${saidOf(N[id])}. ${next(id)}`).join('\n')}\n${shipDark() ? 'There is no power aboard.' : `Load: ${plantMsg().kw} kW.`}`;
}
async function cmdEngine(args, raw, player) {
  const z = getZone(player.current_zone), onBridge_ = !!z?.flags?.echelon_bridge;
  if (!onBridge_ && !isBelow(player)) return { type: 'error', message: "There's no engine here you can work." };
  const words = args.map((a) => String(a).toLowerCase()), what = words.map((w) => ENGINE_DO[w]).find(Boolean);
  // `engine board` is your hands on the board, where there's one to stand at (panels/room-engines.js); the words are the same either way
  if (words[0] === 'board') sendToPlayer(player.id, { ...plantMsg(), type: 'yacht_plant' }), sendToPlayer(player.id, { type: 'engine_board' });
  if (!what) return { type: 'system', message: engineBoard() };
  if (!mayRun(player)) return { type: 'error', message: "The Echelon's own people run her engines. You can look." };
  const named = words.filter((w) => !ENGINE_DO[w] && ENGINE_WORD[w]), both = named.filter((w) => !/^(engines?|generators?|gens?|mains?)$/.test(w));
  const ids = ALL.filter((id) => (both.length ? both : named.length ? named : ['both']).some((w) => ENGINE_WORD[w].includes(id)));
  if (onBridge_) {
    if (what === 'start') { if (engines.ready()) return { type: 'system', message: 'Both engines are ready.' }; ringFor(player, () => null); return { type: 'system', message: `You ring down for engines. ${rungSaid().replace("She'll go", 'You\'ll hear')}` }; }
    if (what !== 'stop') return { type: 'error', message: "That's done below, in the engine room or from the control room." };
    if (underway()) return { type: 'error', message: "She's under way. Stop her first." };
    forgetRung(player); telegraph('The telegraph rings: finished with engines.'); engines.act('stop', MAINS);
    return { type: 'system', message: "You ring finished with engines, and they're shut down." };
  }
  const { did, why } = engines.act(what, ids, player);
  if (!did.length) { const [id, no] = Object.entries(why)[0]; return { type: 'error', message: `${capital('the ' + MACHINES[id].name)} ${WHY_NOT[no]}.` }; }
  const then = what === 'start' ? ` ${did.length > 1 ? 'They\'ll' : 'It\'ll'} be ready in ${about(Math.max(...did.map((id) => engines.now()[id].left || 0)) / 1000)}.` : what === 'trip' || what === 'stop' ? (engines.dark() ? ' The ship goes dark.' : '') : ' It can be started again.';
  return { type: 'system', message: `${DONE[what]} ${namesOf(did)}.${then}` };
}
// ── HER CREW ────────────────────────────────────────────────────────────────────
// crew.js walks them round; this is what they're wanted for. The captain has the wheel when nobody else does and she's
// under way, the engineer's called to the board when it rings, there's a hand on the lines as she ties up and casts off,
// the steward's in the foyer for anybody who comes aboard, and the chef sends lunch and supper up in the lift.
const CONTROL = 'zone_echelon_control', LINES = 'zone_echelon_side_starboard', DINING = 'zone_echelon_dining';
const crew = createCrew({ is: { underway, conn: () => underway() && !wheel.holder } });
schedule('2s', () => { if (aboard().length) crew.tick(); });

let captainAt = 0;
function captainSays(lines) {
  const n = crew.at(['bridge', 'deck'], bridgeRooms());
  if (!n || Date.now() - captainAt < 12_000) return;
  captainAt = Date.now();
  const line = lines[Math.floor(Math.random() * lines.length)];
  setTimeout(() => crew.say(n, line), 700).unref?.();   // after whoever gave the order has read what they did
}
function handLines(doing) {
  crew.call(['deck', 'house'], LINES, { duty: true, hold: 40_000, onArrive: (n) => sendToZone(LINES, { type: 'zone_event', message: `${n.name} ${doing}.` }) });
}
// Somebody's come up the gangway: they're met once in half an hour. The owner isn't, being home.
const MET_MS = 30 * 60_000, met = new Map();   // player -> when
on('zone.entered', ({ actor, zone, from }) => {
  if (zone !== FOYER || !actor?.id || (getZone(from)?.flags?.yacht && !isOpenDeck(getZone(from)))) return;
  const p = getLivePlayer(actor.id);
  if (!p || isOwner(p) || !(house.has(p.id) || isHers(p) || house.open) || Date.now() - (met.get(p.id) || 0) < MET_MS) return;
  met.set(p.id, Date.now());
  crew.call('house', FOYER, { duty: true, hold: 75_000, onArrive: (n) => {
    if (!(getZone(FOYER)?.players?.has(p.id))) return;
    crew.say(n, isHers(p) ? 'Hi, welcome aboard. Can I get you anything?' : "Hi, welcome aboard. The saloon's up the stairs, and the sun deck's right at the top. Have a look round.");
  } });
});
on('player.logout', ({ id }) => { if (id) met.delete(id); });

// Lunch and supper: a few plates in the dining room's lift, if there's anybody aboard to eat them and the last ones are gone.
let servedAt = '';
async function serveMeals() {
  const n = crew.who('galley', { duty: true }), s = n?.flags.ship_crew.serves; if (!s) return;
  const h = getGameClock().hour, meal = s.meals.find((m) => m.hour === h); if (!meal || !aboard().length) return;
  const key = `${getGameDate()?.toString?.() ?? ''}:${h}`; if (servedAt === key) return; servedAt = key;
  const lift = getZoneFurniture(DINING).find((f) => f.id === s.into); if (!lift) return;
  const { rows } = await query('SELECT count(*)::int AS n FROM player_inventory WHERE container_id = ANY($1)', [[lift.id, lift.flags?.hoist_to].filter(Boolean)]);
  if (rows[0]?.n) return;
  await spawnInContainer(meal.item, lift.id, meal.plates || 3);
  for (const z of yachtZones()) if (!z.flags.vessel && z.players?.size) sendToZone(z.id, { type: 'zone_event', message: `${n.name} on the speaker: "${meal.line}"` });
  sendToZone(DINING, { type: 'zone_event', message: 'A bell rings and the hatch on the lift slides open.' });
}
schedule('30s', () => serveMeals().catch((e) => console.error('[yacht] meals:', e.message)));

// A machine she runs on (`flags.ship_engine`): what it's doing when you look at it, and what you can do to it
const engineOf = (f) => (ALL.includes(f?.flags?.ship_engine) && getZone(f.zone_id)?.flags?.echelon_engines ? f.flags.ship_engine : null);
const WORD_OF = { port: 'port', stbd: 'starboard', one: 'one', two: 'two' };
const engineActs = (f) => { const id = engineOf(f); return id ? ['start', 'stop', 'trip', 'reset'].map((w) => ({ verb: w, cmd: `engine ${w} ${WORD_OF[id]}` })) : []; };
function engineLooks(f) { const id = engineOf(f); if (!id) return undefined; const m = engines.now()[id]; return `It's ${saidOf(m)}.`; }

// The foot of her gangway, on a day anybody may use it
function describePier(zone) {
  if (!house.open || !zone?.flags?.pier || zone.flags.yacht) return undefined;
  // (by name: the water beside her is the same way, and `north` would ask which)
  return neighborZoneIds(zone).includes(EXTERIOR) ? `The Echelon lies alongside with her gangway down, and a board at the foot of it says visitors are welcome. <span class="action-link cmd-link" data-action="cmd" data-cmd="go echelon" title="go aboard">go aboard</span>` : undefined;
}
const describeRoom = (zone) => (zone?.flags?.yacht ? [crew.describe(zone), describeHers(zone)].filter(Boolean) : describePier(zone));
const describeHers = (zone) => {
  if (!zone?.flags?.echelon_engines) return describeBridge(zone);
  const N = engines.now(), one = (id) => `${id === 'port' ? 'port' : id === 'stbd' ? 'starboard' : id} ${saidOf(N[id])}`;
  return `<span class="furniture-label">Engines:</span> ${MAINS.map(one).join(', ')}. <span class="furniture-label">Generators:</span> ${GENS.map(one).join(', ')}. ${engineLink('engine', 'engine board')}`;
};

export const hooks = {
  'zone.describeRoom': describeRoom,
  'furniture.acts': engineActs,
  'furniture.describe': engineLooks,
  // where each of her crew is in a room, and the doors a visitor finds shut (plugins/roomstage)
  'room.npcStage': (npc, zoneId, pieces, spec, full) => (npc.flags?.ship_crew ? crew.stage(npc, zoneId, pieces, full?.() || spec) : undefined),
  'room.barred': barred,
  // The water's answer to "where is every crewed vehicle". One consumer — the EMP
  // pulse — and the entry carries its own `knockOut`, so the weather plugin never
  // learns what a yacht is. See crewedYacht.
  'vehicle.crewed': () => crewedYacht(),
};

export const commands = {
  invite:   cmdInvite,
  uninvite: cmdUninvite,
  invites:  cmdInvites,
  con:      cmdCon,
  sail:     cmdSail,
  sailto:   cmdSailTo,
  helm:     cmdHelmConsole,
  engine:   cmdEngine,
  dock:     cmdDock,
};
