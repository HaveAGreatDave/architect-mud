// plugins/freelook/index.js
//
// FREELOOK — the detached camera, with nothing under it.
//
// GLASS has had a free camera for a while (client/game/js/panels/freecam.js) and it has always
// carried one precondition nobody argued for: you had to be in a SEAT. The camera is described as a
// thing you take off its mount, and there are exactly three mounts — a cab, a cockpit and a
// wheelhouse — so looking at a corner of Coldwater meant buying a truck, driving it there and
// pressing O. For the person the camera was built for, that is the whole job with a vehicle bolted
// to the front of it.
//
// This is the same camera with the vehicle removed. `freelook` hands the client a world window and a
// sky and says "here, at this tile"; the client opens the ordinary windshield with `hideOwnShip`,
// binds the ordinary free camera, and there is no vehicle in the picture because there is none.
//
// ⚠ IT IS A CAMERA AND NOTHING ELSE. Nothing here moves the player and the player's body does not
// move while it is open: `current_zone` is untouched, the room they are standing in is still the
// room they are standing in, and closing hands the pane back with a `look`. Not a teleport, not a
// spectator mode, and it grants no reach — point it at a tile on the far side of the Curtain and
// you are still not there.
//
// ⚠ AND THE LOADED WINDOW IS THE EDGE OF THE WORLD, the same real limit the debug `__freecam`
// carries and for the same reason (it is written out at `FREE` in windshield.js): `map` is ONE
// window the server chose at the moment you asked. Flying past its rim does not crash, it runs out
// of city. Following the camera with a fresh window would mean the client asking the server for
// ground somewhere else mid-flight, which is a much larger job than a camera — so `freelook <x> <y>`
// re-centres it instead, which is the same affordance for a tenth of the machinery.
//
// ⚠ NO TRAFFIC, DELIBERATELY. The helm streams air contacts to its chase view every 2s because it
// is a seat somebody is using. A dev camera cannot justify a 2s push, and at any cadence it CAN
// justify an aeroplane would jump rather than fly — which is worse than an empty sky, because a
// camera you are composing a shot through is exactly where a stuttering object is most obvious. The
// sky itself drifts slowly enough to ride the 15s tick below.
//
// Staff only, for the reason every dev camera is staff only: it is a way to look at ground you have
// not walked to, and in a game where finding a place IS the content, that is a spoiler with a verb
// attached.

import { world, getMap, getZone, getLivePlayer, getZoneFurniture, getAllZones, getZoneNpcs, getZonePlayers } from '../../server/engine/world.js';
import { isHiddenFrom } from '../../server/engine/stealth.js';
import { sendToPlayer, getBroadcast } from '../../server/engine/messaging.js';
import { cmdMove } from '../../server/engine/commands/movement.js';
import { zoneAtTile, frontDoorOf } from '../../server/engine/world.js';
import { playerControlsDoor, getLockTagPublic, lockCanHack, lockNoun } from '../../server/engine/commands/doors.js';
import { hasTag } from '../../server/engine/tags.js';
import { schedule } from '../../server/engine/scheduler.js';
import { on } from '../../server/engine/events.js';
import { isAway } from '../../server/engine/away.js';
import { mapWindow, skyState, FLIGHT_RADIUS, skylineNear, nearbyRegions, farRoadsNear, FAR_ROAD_R, worldContactsNear, parkedCraftNear, shipKnot } from '../flight/state.js';
import { streetActors, streetWalkers, token } from '../../server/engine/street-actors.js';
import { streetDoorsNear, buildingRoomsNear, withDoors, placeRooms, PLACE_AT, buildingOfRoom, streetDoorOf, roomsRound, openRoomFor } from '../roomstage/index.js';

// The same roster the fireworks command takes, and deliberately not the narrower `role === 'admin'`
// the helm console uses: the helm steers a boat and this looks at a wall, so the people who build
// walls should have it. A builder checking a shopfront they just sited is the likeliest caller.
const ROLES = ['admin', 'dev', 'builder', 'designer'];
const DENIED = { type: 'error', message: "You don't have the clearance for that." };
const USAGE = 'Usage: <b>freelook</b> · <b>freelook &lt;x&gt; &lt;y&gt;</b> · <b>freelook under</b> · <b>freelook close</b>';

// The flight sim's own window radius — 36 tiles, which is ≥ the renderer's VISIBLE_FAR_F, so the
// whole skyline the camera can draw is in the payload from the moment it opens. A smaller window
// would be cheaper and would reveal the city in as you flew, which is the one thing a camera you
// are composing a shot through must not do.
const RADIUS = FLIGHT_RADIUS;

// Everyone with the view open, and the tile their window is centred on. The sky push below is
// idle-gated on this, so with nobody looking the tick is one `Map.size` read.
const viewers = new Map();   // playerId -> { gx, gy }

// ── WHERE THE CAMERA OPENS ───────────────────────────────────────────────────
//
// The tile under the caller. Somebody standing on the surface IS on a map_world tile and answers
// directly; somebody indoors is not, and the honest answer for them is the tile their building
// stands on rather than a refusal — you type this from wherever you happen to be, and "step outside
// first" is a rule with nothing behind it.
//
// ⚠ IT FOLLOWS THE HOP `world_exit_zone` ACTUALLY MAKES. On an interior room that field is the
// FACADE and on the facade it is the STREET — two meanings on one field name, see the ⚠ in
// docs/proposals/coldwater-infill.md — so from inside a shop the first hop lands on the facade,
// which is placed, and it stops there. Nothing walks further than it has to.
//
// ⚠ AND 0,0 IS NOT A TILE. An interior zone carries grid 0,0 to mean "unset", so a placed test that
// only checks `grid_x != null` cheerfully returns the top-left corner of the map and opens the
// camera over empty grass a long way from anything.
export function placedTile(zone) {
  if (!zone || zone.map_id !== 'map_world' || zone.grid_x == null || zone.grid_y == null) return null;
  if (zone.grid_x === 0 && zone.grid_y === 0) return null;
  return { gx: zone.grid_x, gy: zone.grid_y };
}

export function tileUnder(player) {
  let z = getZone(player?.current_zone);
  for (let hop = 0; hop < 3 && z; hop++) {
    const at = placedTile(z);
    if (at) return at;
    const nextId = z.flags?.world_exit_zone || z.parent_zone;
    z = nextId ? getZone(nextId) : null;
  }
  return null;
}

// One assembler, because the open and the re-centre send the identical thing and a second copy is a
// second chance for one of them to forget the sky.
//
// The sky is sampled at the tile BEING LOOKED AT rather than at the caller: a camera pointed across
// the Basin would otherwise show the weather over the room its owner is standing in.
//
// ⚠ AND A VANTAGE CLEARS `self` ON ITS OWN TILE. `mapWindow` stamps the centre cell `self: 1`,
// which is what stops a cab being drawn inside its own building — right for a camera in a vehicle
// and exactly wrong for a camera standing ON something, because the thing under your feet is then
// the one thing in the window that is not drawn. This is `yachtHelmWindow`'s own line, and the
// helm needs it for the same reason: you are looking at the ship you are on.
// the buildings whose rooms each player on foot has been sent, so each goes once (the client keeps them)
const roomsSent = new Map();
// player -> tile -> the zones of a tall building they were last sent, so a climb sends more only when the view is short
// of a room (sendFloors). Kept when roomsSent is cleared: the page keeps what it was sent (freelook-view.js sentInteriors).
const floorsSent = new Map();
function noteFloors(pid, b) {
  if (b.vessel || b.band == null) return;
  if (!floorsSent.has(pid)) floorsSent.set(pid, new Map());
  floorsSent.get(pid).set(b.tile.x + ',' + b.tile.y, new Set(b.rooms.map((r) => r.zone)));
}
// 3, not 2 (2026-12-05): a building's rooms are a little JSON sent once, and the client only builds meshes inside its
// own `warm` (interiors-near.js), so a wider ring costs the socket a little and the GPU nothing, and the data is in hand
// before the meshes are asked for. INTERIOR_AHEAD adds a second ring that many tiles on in the way you're walking.
const INTERIOR_R = 3, INTERIOR_AHEAD = 2;
const lastFootAt = new Map();   // pid -> [gx, gy] of the last view sent, for the way you're walking
function viewPayload(gx, gy, stand, pid = null) {
  const map = mapWindow({ grid_x: gx, grid_y: gy }, RADIUS, undefined, { foot: true });
  if (stand && map[RADIUS]?.[RADIUS]) map[RADIUS][RADIUS].self = undefined;
  // Everybody standing in that window, so the street under the camera is not empty.
  // ⚠ AND WHAT A COCKPIT IS SENT, SO THE CAMERA SEES WHAT A PILOT DOES: the highway past the window,
  // the region's colour grade, and everything moving (kept current by pushContacts below).
  return { type: 'freelook_open', gx, gy, map, skyline: skylineNear(gx, gy, RADIUS), sky: skyState(gx, gy), actors: streetActors(gx, gy, RADIUS, pid), stand,
    roads: farRoadsNear(gx, gy, FAR_ROAD_R), regions: nearbyRegions(gx, gy), contacts: [...worldContactsNear(gx, gy, RADIUS), ...parkedCraftNear(gx, gy, RADIUS, pid)],
    // on foot: the street door of each building you can walk into (plugins/roomstage), which the client makes
    // solid everywhere else
    ...(stand?.foot ? { drains: drainsNear(gx, gy, RADIUS), doors: doorsWithLocks(streetDoorsNear(gx, gy, RADIUS), getLivePlayer(pid)), here: hereFor(getLivePlayer(pid)), ...interiorsFor(gx, gy, pid) } : {}) };
}
// THE WAYS DOWN INTO THE UNDER: every surface tile on map_world whose `down` exit leads to a sewer tile (terrain
// `sewer`, grid_z below 0), so the view on foot draws its manhole and F opens it (freelook-view.js footDrain). The
// move itself is the ordinary `down`. One scan of the zone map, kept a minute: RAM only, and a tile's exits change
// only by a content deploy or the Studio.
let drainCache = null, drainAt = 0;
const DRAIN_TTL_MS = 60000;
export function drainTiles(all = getAllZones((z) => z.exits?.down || z.flags?.terrain === 'sewer')) {
  const byId = new Map(all.map((z) => [z.id, z]));
  const out = [];
  for (const z of all) {
    const to = z.exits?.down && byId.get(z.exits.down);
    if (z.map_id !== 'map_world' || !(z.grid_z >= 0) || !to || !(to.grid_z < 0) || to.flags?.terrain !== 'sewer') continue;
    out.push({ x: z.grid_x, y: z.grid_y });
  }
  return out;
}
function drainsNear(gx, gy, r) {
  const now = Date.now();
  if (!drainCache || now - drainAt > DRAIN_TTL_MS) { drainCache = drainTiles(); drainAt = now; }
  return drainCache.filter((q) => Math.abs(q.x - gx) <= r && Math.abs(q.y - gy) <= r);
}
// HOW EACH STREET DOOR STANDS for this player: `locked` when the building's front door is locked (frontDoorOf), so the
// view on foot keeps it shut instead of opening it as you come up, and `mine` when the lock is on a home the player
// controls (playerControlsDoor, sync and RAM-only), so F unlocks it first. The move gate still decides who gets in.
function doorsWithLocks(doors, player) {
  return doors.map((d) => {
    const fd = d.fid ? frontDoorOf(getZone(d.fid)) : null;
    // `held`: the door row stands open (`open <dir> door`, or Open on its hologram), so its leaves stand open for
    // everybody until somebody closes it; shut, only F or a person going through opens it
    // ⚠ NOT A SHOP THAT'S ONLY TRADING (`_openForTrade`, plugins/commerce workDoor). Its row is open all day, so every
    // open shop's leaves stood slid into the jambs and the Embassy looked as if it had no doors (David, 2026-12-16)
    if (fd && fd.hp > 0 && fd.is_open && !fd._openForTrade && fd.lock_state !== 'locked') return { ...d, held: true };
    if (!fd || !(fd.hp > 0)) return d;
    // unlocked, a lock that's yours is marked, for the Lock on its card as you leave (freelook-view.js streetLock)
    if (fd.lock_state !== 'locked') return getLockTagPublic(fd) && (playerControlsDoor(player, fd) || ['admin', 'dev'].includes(player?.role)) ? { ...d, mine: true } : d;
    // `hack` and `noun` are what the Stage's own locks carry (roomstage locksOf), so the card at a street door offers
    // the same buttons as one inside: Unlock, and Hack where the lock can be hacked and isn't yours
    const tag = getLockTagPublic(fd), mine = playerControlsDoor(player, fd);
    return { ...d, locked: true, ...(mine ? { mine: true } : {}), ...(tag && lockCanHack(tag) ? { hack: true } : {}), noun: lockNoun(tag) };
  });
}
// WHO'S HERE, BY NAME: the people on the tile you're standing on, keyed by their street token, so the view on foot can put
// up a card to talk to one you walk up to (freelook-view.js streetCardTick). Only your own tile, which `look` already
// lists by name, with the same sneakers left out; everybody further off stays a nameless figure
// (docs/reference/world-rendering.md, street actors). RAM only.
export function hereFor(player) {
  const z = player ? getZone(player.current_zone) : null;
  if (!placedTile(z) || (z.grid_z ?? 0) !== 0) return [];
  const out = [];
  for (const n of getZoneNpcs(z.id)) if (n.name && !n._aboard && !n._charterHeld) out.push({ t: token(n.id), n: n.name, npc: 1 });
  for (const p of getZonePlayers(z.id)) if (p.id !== player.id && p.handle && p.posture !== 'flying' && !isHiddenFrom(p, player.id)) out.push({ t: token(p.id), n: p.handle });
  return out;
}
// On foot: the rooms of each building with a Stage within INTERIOR_R tiles, not sent to this player yet, for the client to
// draw inside the city (docs/proposals/one-world-interiors.md). From the roomstage plugin's cache, never a query.
// The room whose floor picks a tall building's band: yours, or in a lift car the landing it's riding to or parked at
// (plugins/elevator `_elevator` / `_elevatorAt`), since the car is one zone on every floor.
function bandZone(p) {
  if (!p) return null;
  const z = p.current_zone, ride = p._elevator, at = p._elevatorAt;
  if (ride?.carZone === z && ride.floor?.zone) return ride.floor.zone;
  if (at?.car === z && at.zone) return at.zone;
  return z || null;
}
function interiorsFor(gx, gy, pid) {
  if (pid == null) return {};
  // a tall building comes a few floors at a time (roomstage floorBand), so its key carries the floor: a new floor sends
  // it again, and the client replaces the building's rooms with the new set
  // (a ship's go by which ship: she's on another tile every couple of seconds)
  const baseOf = (b) => b.ship || b.tile.x + ',' + b.tile.y, keyOf = (b) => baseOf(b) + (b.band != null ? '@' + b.band : '');
  const sent = roomsSent.get(pid) || new Set();
  const band = bandZone(getLivePlayer(pid)), near = buildingRoomsNear(gx, gy, INTERIOR_R, band, sent);
  // the ring ahead: where you're heading, from the last tile this player was sent a view at (a step of one tile or so;
  // a jump, a respawn or the first view sends no ring ahead)
  const was = lastFootAt.get(pid);
  lastFootAt.set(pid, [gx, gy]);
  const dx = was ? Math.sign(gx - was[0]) : 0, dy = was ? Math.sign(gy - was[1]) : 0;
  if ((dx || dy) && Math.abs(gx - was[0]) <= 2 && Math.abs(gy - was[1]) <= 2) {
    const have = new Set(near.map(keyOf));
    for (const b of buildingRoomsNear(gx + dx * INTERIOR_AHEAD, gy + dy * INTERIOR_AHEAD, INTERIOR_R, band, sent)) if (!have.has(keyOf(b))) { have.add(keyOf(b)); near.push(b); }
  }
  const fresh = near.filter((b) => !sent.has(keyOf(b)));
  if (!fresh.length) return {};
  for (const b of fresh) {
    // only one floor's set of a building stands as sent, so walking back down sends that one again
    const tile = baseOf(b);
    for (const k of sent) if (k === tile || k.startsWith(tile + '@')) sent.delete(k);
    sent.add(keyOf(b));
    noteFloors(pid, b);
  }
  roomsSent.set(pid, sent);
  return { interiors: fresh.map(withDoors) };
}

// ── A VANTAGE: THE SAME CAMERA, BOLTED DOWN ──────────────────────────────────
//
// Furniture carrying `flags.telescope` is a place you can stand and look from. It is the free
// camera with three constraints — feet on something, an eye height that is not yours to set, and a
// leash — and the reason it lives in THIS plugin rather than a new one is that there is exactly one
// camera-over-a-tile on the wire: one viewer set, one sky push, one close. A second plugin sending
// `freelook_open` would be a second owner of a pane whose `freelook close` reached only one of them.
//
// ⚠ AND IT IS DELIBERATELY NOT BEHIND THE STAFF GATE. `freelook` is staff-only because it is a way
// to look at ground you have not walked to; a telescope is a thing in a room you already got into,
// pointed at ground you can already see from it. The gate on a vantage is the door you came
// through.
//
// The flag is an object, so the furniture says what KIND of vantage it is:
//   { mount: 'yacht_scope', leash: 0.09, yaw: 200, label: 'TELESCOPE' }
// `mount` names a fixture the RENDERER knows how to find — a deck whose height is a property of a
// model and whose position is a function of the swell, neither of which this process knows or
// should. Anything standing on ground that does not move authors a plain `eye` instead.
const VANTAGE_DEFAULTS = { leash: 0.09, yaw: 0, label: 'VANTAGE' };

function vantageIn(zoneId) {
  return getZoneFurniture(zoneId).find((f) => f.flags?.telescope);
}

// What goes on the wire, normalised here rather than trusted off a content row: a leash is a
// distance and a yaw is a bearing, and a string in either would reach the camera as NaN, which
// draws nothing and says nothing.
function standBlock(furn) {
  const f = furn.flags.telescope;
  const raw = (f && typeof f === 'object') ? f : {};
  const num = (v, d) => (Number.isFinite(Number(v)) ? Number(v) : d);
  return {
    mount: raw.mount ? String(raw.mount) : null,
    eye: raw.eye != null ? num(raw.eye, null) : null,
    x: num(raw.x, 0), y: num(raw.y, 0),
    leash: Math.max(0.02, Math.min(4, num(raw.leash, VANTAGE_DEFAULTS.leash))),
    yaw: num(raw.yaw, VANTAGE_DEFAULTS.yaw),
    label: String(raw.label || furn.name || VANTAGE_DEFAULTS.label),
    // the fitting itself, so a client walking the room in GLASS puts your eye to it where it stands (freelook-view.js owScope)
    fid: furn.id,
    // a telescope that knows the sky: C held draws the constellations over it (client star-chart.js)
    ...(raw.stars ? { stars: true } : {}),
    // a telescope proper (the client's round eyepiece and long lens): one that knows the sky, says `scope`, or is
    // named for one; a balcony or a pair of binoculars stays the plain camera
    ...(raw.stars || raw.scope || /telescope|refractor/i.test(`${raw.label || ''} ${furn.name || ''}`) ? { scope: true } : {}),
  };
}

function cmdTelescope(args, raw, player) {
  const a0 = String(args[0] || '').toLowerCase();
  // Closing FIRST, and ahead of everything — the same rule `freelook close` is written on. The
  // client's ✕ fires this, and a view you cannot shut because you have since walked out of the room
  // is a pane nobody can get out of.
  if (a0 === 'close' || a0 === 'off' || a0 === 'stop') {
    viewers.delete(player.id); roomsSent.delete(player.id); lastFootAt.delete(player.id);
    sendToPlayer(player.id, { type: 'freelook_close' });
    return { type: 'noop' };
  }
  // the client took the telescope inside the room you're walking in GLASS (owScope): drop the viewer row and send
  // nothing, since a freelook_close would shut the street view you're standing in
  if (a0 === 'release') { viewers.delete(player.id); return { type: 'noop' }; }
  const furn = vantageIn(player.current_zone);
  // ⚠ NO HINT AS TO WHAT WOULD HAVE WORKED. A refusal that named the flag, the room or the fitting
  // would turn a verb anybody can type into a detector for vantages they have not found.
  if (!furn) return { type: 'error', message: "There's nothing here to look through." };
  const at = tileUnder(player);
  if (!at) return { type: 'error', message: `${furn.name} looks out on nothing: this room isn't placed on the map.` };
  const stand = standBlock(furn);
  // with no mount and no authored eye, the view stands you on your floor of the building rather than flying the staff
  // camera over the tile (as roomstage's storeyOf reckons the floor: flags.room.storey, else the number on its marker)
  if (!stand.mount && stand.eye == null) {
    const z = getZone(player.current_zone), own = Number(z?.flags?.room?.storey), mark = parseInt(z?.marker, 10);
    stand.storey = Number.isFinite(own) ? own : Number.isFinite(mark) && mark > 0 ? mark : 1;
  }
  sendToPlayer(player.id, viewPayload(at.gx, at.gy, stand, player.id));
  viewers.set(player.id, { ...at, stand });   // (`stand`: sent again with a new window if what it's on moves)
  return { type: 'system', message: `You put your eye to ${furn.name.toLowerCase()}. <b>O</b> or <b>✕</b> steps back.` };
}

function cmdFreelook(args, raw, player) {
  // Closing is handled FIRST, ahead of the clearance gate, for the reason the helm's own close is:
  // the client's ✕ fires this, and a view you can open and then cannot close because your role
  // changed underneath you is a pane nobody can get out of.
  const a0 = String(args[0] || '').toLowerCase();
  if (a0 === 'close' || a0 === 'off' || a0 === 'stop') {
    viewers.delete(player.id); roomsSent.delete(player.id); lastFootAt.delete(player.id);
    player._onFoot = false;
    sendToPlayer(player.id, { type: 'freelook_close' });
    return { type: 'noop' };
  }
  if (!ROLES.includes(player.role)) return DENIED;

  // The Under has no GLASS: `freelook under` (or a bare `freelook` from down there) sends the
  // tile graph instead, and client/game/js/panels/under-view.js builds the tunnels from it.
  const here = getZone(player.current_zone);
  if (a0 === 'under' || (args.length === 0 && here?.map_id === 'map_world' && here.grid_z < 0)) return openUnder(player, here);

  let at, follow = false;
  if (args.length >= 2) {
    const gx = Number(args[0]), gy = Number(args[1]);
    if (!Number.isFinite(gx) || !Number.isFinite(gy)) return { type: 'error', message: USAGE };
    at = { gx: Math.round(gx), gy: Math.round(gy) };
    follow = String(args[2] || '').toLowerCase() === 'follow';
  } else if (args.length === 1) {
    return { type: 'error', message: USAGE };
  } else {
    at = tileUnder(player);
    if (!at) return { type: 'error', message: "There's no world tile under you: this room isn't placed on the map. Name one: <b>freelook &lt;x&gt; &lt;y&gt;</b>." };
  }

  const moving = viewers.has(player.id);
  sendToPlayer(player.id, viewPayload(at.gx, at.gy));
  viewers.set(player.id, at);
  // ⚠ THE CAMERA ASKS FOR THIS TOO, AND IT MUST NOT NARRATE. The view re-centres its own window as
  // the camera flies out of it (see RECENTER_R in freelook-view.js) — every 18 tiles, which at the
  // fast ladder is a couple of seconds — so the ordinary confirmation would be a line in the log
  // for something nobody did. `follow` is the camera saying the move is its own; a person typing a
  // tile still gets told the window moved.
  if (follow) return { type: 'noop' };
  return { type: 'system', message: moving
    ? `Window re-centred on ${at.gx},${at.gy}.`
    : `Camera up over ${at.gx},${at.gy}. <b>O</b> or <b>✕</b> puts it away; <b>freelook &lt;x&gt; &lt;y&gt;</b> moves the window.` };
}

// ── KEEPING THE SKY CURRENT ──────────────────────────────────────────────────
// The weather field drifts and the clock runs, so a camera left open for ten minutes would be
// showing the sky it opened under. Same 15s cadence the helm console uses, idle-gated the same way.
//
// ⚠ THE WINDOW IS NOT RE-SENT. The map is a 73×73 grid of derived cells and the ground does not
// change while you look at it; re-sending it every fifteen seconds would be the largest recurring
// payload in the game for no observable difference. Moving the window is `freelook x y`.
// ── THE UNDER ────────────────────────────────────────────────────────────────
// Every sewer tile on map_world's z -1 layer, with its name and the directions it has exits in
// ('NSEW', plus 'U' for a way up). The Basin floor shares the layer and is the submersible's
// (GLASS draws it), so it is left out. A staff verb, run rarely, so one scan of the zone map.
const DIR_LETTER = { north: 'N', south: 'S', east: 'E', west: 'W', up: 'U' };
// ⚠ A DIRECTION COUNTS ONLY WHERE IT LEADS. The Watch Threshold's east exit goes into the Long
// Watch's base, and the tile east of it on the grid is a Drain Sump it doesn't connect to; read
// as a bare letter, that drew a sewer tunnel between the two that isn't there.
export function underTiles(all = getAllZones()) {
  const out = [];
  const byId = new Map(all.map((z) => [z.id, z]));
  const OFF = { north: [0, -1], south: [0, 1], east: [1, 0], west: [-1, 0] };
  for (const z of all) {
    if (z.map_id !== 'map_world' || !(z.grid_z < 0) || z.flags?.terrain !== 'sewer') continue;
    let e = '';
    for (const [k, to] of Object.entries(z.exits || {})) {
      if (k === 'up') { e += 'U'; continue; }
      const o = OFF[k], t = byId.get(to);
      if (o && t && t.map_id === 'map_world' && t.grid_z === z.grid_z && t.grid_x === z.grid_x + o[0] && t.grid_y === z.grid_y + o[1]) e += DIR_LETTER[k];
    }
    out.push({ x: z.grid_x, y: z.grid_y, n: z.name, e, id: z.id });
  }
  return out;
}

// ── WHAT HANGS OFF THE UNDER ─────────────────────────────────────────────────
// An interior map entered sideways from a sewer tile (the Long Watch's base off the Watch
// Threshold is the one there is) is placed on the Under's grid so the room the exit leads to sits
// on the far side of that exit, and the rest of the map follows by its own grid. Nothing names the
// base: any interior map joined to the sewer this way comes along.
// Room exits: 'NSEW' to a room of the same map one step away on its grid, 'D'/'U' for a way down
// or up out of it (a hatch).
const STEP = { north: [0, -1], south: [0, 1], east: [1, 0], west: [-1, 0] };
export function underAnnexes(all = getAllZones(), tiles = underTiles(all)) {
  const byId = new Map(all.map((z) => [z.id, z]));
  const annexes = [], seen = new Set();
  for (const t of tiles) {
    const z = byId.get(t.id);
    for (const [dir, to] of Object.entries(z?.exits || {})) {
      const r = byId.get(to), st = STEP[dir];
      if (!st || !r || r.map_id === 'map_world' || seen.has(r.map_id)) continue;
      const rooms = all.filter((q) => q.map_id === r.map_id && Number.isFinite(q.grid_x) && Number.isFinite(q.grid_y));
      if (rooms.length < 2) continue;
      seen.add(r.map_id);
      const ox = t.x + st[0] - r.grid_x, oy = t.y + st[1] - r.grid_y;
      const at = new Map(rooms.map((q) => [q.id, q]));
      annexes.push({
        map: r.map_id,
        link: { x: t.x, y: t.y, d: DIR_LETTER[dir] },
        rooms: rooms.map((q) => {
          let e = '';
          for (const [d2, to2] of Object.entries(q.exits || {})) {
            const o = at.get(to2), s2 = STEP[d2];
            if (o && s2 && o.grid_x - q.grid_x === s2[0] && o.grid_y - q.grid_y === s2[1]) e += DIR_LETTER[d2];
            else if ((d2 === 'down' || d2 === 'up') && !o) e += d2 === 'down' ? 'D' : 'U';
          }
          return { x: q.grid_x + ox, y: q.grid_y + oy, n: q.name, e, f: q.flags?.floor || null, id: q.id };
        }),
      });
    }
  }
  return annexes;
}

function openUnder(player, here) {
  const all = getAllZones();
  const tiles = underTiles(all);
  if (!tiles.length) return { type: 'error', message: 'There is no Under on this map.' };
  const annexes = underAnnexes(all, tiles);
  // Start where the player is, if they're down there (or in a room hanging off it); else at a way
  // down, else the first tile.
  const inside = here && here.grid_z < 0 && tiles.find((t) => t.x === here.grid_x && t.y === here.grid_y);
  const inRoom = here && annexes.flatMap((a) => a.rooms).find((q) => q.id === here.id);
  const s = inside || inRoom || tiles.find((t) => t.e.includes('U')) || tiles[0];
  viewers.delete(player.id); roomsSent.delete(player.id); lastFootAt.delete(player.id);   // no sky to push down there
  sendToPlayer(player.id, { type: 'freelook_under', gx: s.x, gy: s.y, start: { x: s.x, y: s.y, annex: !!inRoom }, tiles, annexes });
  return { type: 'system', message: `Camera down in the Under at ${s.x},${s.y} (${tiles.length} tiles). <b>L</b> lamp, <b>G</b> ghost through the walls, <b>O</b> or <b>✕</b> puts it away.` };
}

function pushLive() {
  if (!viewers.size) return;
  for (const [pid, at] of [...viewers]) {
    if (!getLivePlayer(pid)) { viewers.delete(pid); continue; }
    // The people ride the sky's clock: an NPC steps a tile every 15 s, and the client walks them between.
    sendToPlayer(pid, { type: 'freelook_sky', sky: skyState(at.gx, at.gy), actors: streetActors(at.gx, at.gy, RADIUS, pid), ...(at.foot ? { here: hereFor(getLivePlayer(pid)) } : {}) });
  }
}
schedule('15s', pushLive);

// ── WHAT IS MOVING IN FRONT OF IT ────────────────────────────────────────────
// Aircraft, boats and trucks in the window, once a second, which is the cadence the cab and the
// boat get theirs at; the client dead-reckons between pushes. RAM only (worldContactsNear), and
// idle-gated on the viewer set like the sky. ⚠ AN EMPTY LIST IS SENT, NOT SKIPPED: it is how the
// client learns the sky has cleared, the helm's rule.
function pushContacts() {
  if (!viewers.size) return;
  for (const [pid, at] of viewers) {
    const moving = worldContactsNear(at.gx, at.gy, RADIUS);
    // and the hover cars and bikes parked round you (parkedCraftNear), which stand still: they alone don't make a
    // push, only a change in which are there does
    const parked = parkedCraftNear(at.gx, at.gy, RADIUS, pid), psig = parked.map((c) => c.id + (c.board ? '+' : '')).join();
    const contacts = parked.length ? [...moving, ...parked] : moving;
    // and the other players on foot round you, where each really is, at the same 1 s (streetWalkers): the 15 s crowd
    // push would have them a tile behind. Sent only when it changed, an empty list included, which clears them.
    const walkers = streetWalkers(at.gx, at.gy, RADIUS, pid), wsig = JSON.stringify(walkers);
    const wnew = wsig !== (at.wsig || '[]');
    at.wsig = wsig;
    // One empty list clears the picture; a second one says nothing new, so an empty sky costs nothing.
    if (!moving.length && at.quiet && !wnew && psig === (at.psig || '')) continue;
    at.quiet = !moving.length; at.psig = psig;
    sendToPlayer(pid, { type: 'freelook_contacts', contacts, ...(wnew ? { walkers } : {}) });
  }
}
schedule('1s', pushContacts);

// ── A JUMP, TO WHOEVER CAN SEE IT ────────────────────────────────────────────
// `foot.jump` (server/index.js) is a jump a walker has just landed. It's passed straight on, by street token, to everybody
// on foot or on a camera within HOP_R tiles, whose view plays it on that figure (client panels/jump-seen.js); the 1 s walker
// push above is far too slow for one. Not from somebody sat down or anywhere but on foot near where the server has
// them, and never to somebody they're hidden from. RAM only. A jump in a room is plugins/roomstage's.
const HOP_R = 10, HOP_GAP_MS = 250, HOP_REACH = 4, HOP_UP = 1.5;
const HOPS_FROM = new Set(['standing', 'sneaking']), lastHop = new Map();
on('foot.jump', ({ playerId, zone, x, y, z0, z1, lead, run, fall }) => {
  const p = zone ? null : getLivePlayer(playerId), now = Date.now();
  if (!p?._onFoot || !(HOPS_FROM.has(p.posture || 'standing')) || now - (lastHop.get(playerId) || 0) < HOP_GAP_MS) return;
  const z = getZone(p.current_zone);
  if (!Number.isFinite(x) || !Number.isFinite(y) || !placedTile(z) || Math.max(Math.abs(x - z.grid_x), Math.abs(y - z.grid_y)) > HOP_REACH) return;
  lastHop.set(playerId, now);
  const up = (m) => (m > 0 ? Math.min(HOP_UP, m) : 0), msg = { type: 'foot_jump', t: token(playerId), x, y, z0: up(z0), z1: up(z1), lead, run, fall };
  if (p._footPos) p._footPos.z = msg.z1;
  for (const [pid, at] of viewers) {
    if (pid === playerId || Math.max(Math.abs(at.gx - x), Math.abs(at.gy - y)) > HOP_R || isHiddenFrom(p, pid)) continue;
    sendToPlayer(pid, msg);
  }
});
on('player.logout', ({ id }) => { if (id) lastHop.delete(id); });

// A pane cannot survive its owner leaving. The client's own teardown covers a reload; a disconnect
// that never reaches it would leave a row in here being pushed sky at nobody until the next prune.
// ⚠ AND WHICH BUILDINGS' ROOMS IT WAS SENT GOES WITH IT. The page that had them is gone, so a reconnect has none; kept,
// the street after a reload had no rooms in it until the server restarted, and every lobby opened the Stage.
on('player.logout', ({ id }) => { if (id) { viewers.delete(id); roomsSent.delete(id); floorsSent.delete(id); lastFootAt.delete(id); below.delete(id); windowAt.delete(id); } });

// ── ON FOOT: OUT OF A BUILDING'S STREET DOOR ─────────────────────────────────
//
// docs/proposals/building-stage.md step 5. Walking through the street door of a building drawn as a
// Room Stage (plugins/roomstage emits `roomstage.street`) puts you on the pavement in GLASS: this
// camera, standing, unleashed, at eye height, by the door with your back to it. Not for staff only:
// it's the tile you're on, and the camera goes where you walk and nowhere else.
//
// ⚠ EVERY STEP IS STILL A MOVE. The client sends the ordinary `move <dir>` when you cross a tile's
// edge, and this answers `freelook_step` with where the server put you. Nothing here moves anybody.
// Nobody stands on a facade (the engine passes you through it), so walking into a building's tile is
// walking in, and walking out lands on the street tile in front of it.
const STEP_OF = { north: [0, -1], south: [0, 1], east: [1, 0], west: [-1, 0] };
const YAW_OF = { north: 0, east: 90, south: 180, west: 270 };
// ⚠ NOTHING BELOW THE STREET. A sewer room has the street's own coordinates over it, so coming out in the Under stood you
// on the road above it, in the rain, with the text saying a drain (Precinct 9's grate, 2026-12-26). The view closes.
function footStep(z) {
  const t = (z?.grid_z ?? 0) < 0 ? null : placedTile(z);
  return t ? { gx: t.gx, gy: t.gy, zone: z.id } : null;
}
// Whoever it closed on, going down. It comes back by itself when they're on a street or in a room again, however they
// got there: up a ladder, or in cuffs. Otherwise a trip down a manhole left you in the text view for good.
const below = new Set();
const isBelow = (z) => z?.map_id === 'map_world' && (z.grid_z ?? 0) < 0;
on('zone.entered', ({ actor }) => {
  if (!actor?.id || !below.has(actor.id) || isAway(getLivePlayer(actor.id))) return;
  // (a turn later: whatever moved them may be opening a view of its own)
  setImmediate(() => {
    const p = getLivePlayer(actor.id), z = p && getZone(p.current_zone);
    if (!z || isBelow(z) || !below.has(p.id)) return;
    if (z.map_id === 'map_world' ? z.flags?.is_building || viewers.get(p.id)?.foot || openOnFoot(p, z.id) : openRoomFor(p)) below.delete(p.id);
  });
});
// The same for a room with no 3-D, a cellar or a roof up the back stairs (plugins/roomstage): the room you left was drawn
// in this view, so it's shut, and it opens again by itself at the stairs door you come back through.
on('roomstage.textroom', ({ player }) => {
  const p = player?.id ? getLivePlayer(player.id) : null;
  if (!p) return;
  below.add(p.id);
  viewers.delete(p.id); p._onFoot = false;
  sendToPlayer(p.id, { type: 'freelook_close' });
});
function openOnFoot(player, zoneId, facadeId = null, spot = null, ride = null) {
  const z = getZone(zoneId), step = footStep(z), out = getZone(facadeId)?.flags?.entrance;
  if (!player?.id || !step) return false;
  // a step out from the door: the building's side of the tile, facing away from it
  const [ox, oy] = STEP_OF[out] || [0, 0];
  const stand = { foot: true, x: -ox * 0.36, y: -oy * 0.36, yaw: YAW_OF[out] ?? 0, leash: 0, label: z.name || 'STREET', step };
  // or exactly where you are already, for somebody who came down there (plugins/flight/skydive.js): absolute tiles
  if (spot && Math.abs(spot.x - step.gx) <= 0.5 && Math.abs(spot.y - step.gy) <= 0.5) Object.assign(stand, { x: spot.x - step.gx, y: spot.y - step.gy, yaw: spot.yaw ?? 0 });
  player._onFoot = true;
  // ⚠ AND THAT'S WHERE YOU ARE TILL THE VIEW SAYS OTHERWISE (`foot_pos`, plugins/aerialmap). The last spot reported was
  // from before you went indoors, so for the second or two till the next one a typed way out had you stood there, and
  // if it was in the middle of the road a hover car ran you down on the pavement (plugins/streettraffic, 2026-12-15).
  player._footPos = { x: step.gx + stand.x, y: step.gy + stand.y, hdg: stand.yaw, t: Date.now() };
  // (`ride`: the hover craft you've just got off, for the view to show you doing it: panels/ride-shot.js)
  sendToPlayer(player.id, { ...viewPayload(step.gx, step.gy, stand, player.id), ...(ride ? { ride } : null) });
  viewers.set(player.id, { gx: step.gx, gy: step.gy, foot: true });
  return true;
}
// The street outside a building's door, sent ahead while somebody's in its entry room, for the client to build the
// view hidden (`prewarm`): a GLASS view's first paints compile its shaders and build its city, which is the
// loading screen. Walking out then shows it at once. It registers no viewer and puts nobody on foot.
on('roomstage.streetwarm', ({ player, zone, facade }) => {
  const z = getZone(zone), step = footStep(z), out = getZone(facade)?.flags?.entrance;
  if (!player?.id || !step) return;
  const [ox, oy] = STEP_OF[out] || [0, 0];
  sendToPlayer(player.id, { ...viewPayload(step.gx, step.gy, { foot: true, x: -ox * 0.36, y: -oy * 0.36, yaw: YAW_OF[out] ?? 0, leash: 0, label: z.name || 'STREET', step }, player.id), prewarm: true });
});
// The room button on a street tile (plugins/roomstage): a toggle, the street on foot where you stand. `open` never
// shuts it (stepping off a hover craft, plugins/flight): the row kept from before you got on is sent again.
on('roomstage.onfoot', ({ player, zone, close, open, spot, ride }) => {
  const p = player?.id ? getLivePlayer(player.id) : null;
  if (!p) return;
  if (viewers.get(p.id)?.foot && !open) { viewers.delete(p.id); roomsSent.delete(p.id); lastFootAt.delete(p.id); p._onFoot = false; sendToPlayer(p.id, { type: 'freelook_close' }); return; }
  if (close) return;
  if (!openOnFoot(p, zone, null, spot, ride)) sendToPlayer(p.id, { type: 'error', message: "There's no 3-D view of this spot." });
});
on('roomstage.street', ({ player, zone, facade }) => {
  const p = player?.id ? getLivePlayer(player.id) : null;
  if (p && openOnFoot(p, zone, facade)) return;
  sendToPlayer(player?.id, { type: 'room_close' });
  if (p && isBelow(getZone(zone))) below.add(p.id);
  sendToPlayer(player?.id, { type: 'freelook_close' });   // (the room was drawn in this view, and it's not one you're in now)
});
// The room button in a building, on a desktop (plugins/roomstage `room world`): the street view at the building's door,
// with its rooms, for the room's own view to be taken into it as walking in takes it. Nobody's put on foot and no
// viewer is kept, which is how walking in leaves it (roomstage.indoors); the rooms are sent again in case the page
// lost them.
on('roomstage.worldin', ({ player, zone, facade }) => {
  const p = player?.id ? getLivePlayer(player.id) : null, z = getZone(zone), step = footStep(z), out = getZone(facade)?.flags?.entrance;
  if (!p || !step) return;
  roomsSent.delete(p.id); lastFootAt.delete(p.id);
  const [ox, oy] = STEP_OF[out] || [0, 0];
  windowAt.set(p.id, { gx: step.gx, gy: step.gy });
  // `worldin`: only the room's backdrop, so the client keeps the room's loading veil over it (dispatch.js freelook_open)
  sendToPlayer(p.id, { ...viewPayload(step.gx, step.gy, { foot: true, x: -ox * 0.36, y: -oy * 0.36, yaw: YAW_OF[out] ?? 0, leash: 0, label: z.name || 'STREET', step }, p.id), worldin: true });
});
// The room button in a place (plugins/roomstage `room world`, docs/proposals/the-inbetween.md): GLASS on the place's own
// patch of empty ground, with its rooms, for the room's view to be taken into it. `place` tells the view there's no city
// to draw. Nobody's put on foot and no viewer is kept, as `worldin` above; walking between the place's rooms is the
// Stage's crossing, and leaving the place for a map with a street takes the view down as usual.
on('roomstage.placein', ({ player, zone }) => {
  const p = player?.id ? getLivePlayer(player.id) : null, data = placeRooms(zone);
  if (!p || !data) return;
  roomsSent.delete(p.id); lastFootAt.delete(p.id);
  const z = getZone(zone), step = { gx: PLACE_AT.gx, gy: PLACE_AT.gy, zone };
  const view = viewPayload(PLACE_AT.gx, PLACE_AT.gy, { foot: true, x: 0, y: 0, yaw: 0, leash: 0, label: z?.name || 'PLACE', step }, p.id);
  sendToPlayer(p.id, { ...view, doors: [], here: [], interiors: [data], place: true, worldin: true });
});
// The Stage opened on the building you walked into: the street view goes, and the Stage takes the pane.
on('roomstage.indoors', ({ player }) => {
  const v = player?.id ? viewers.get(player.id) : null;
  if (!v?.foot) return;
  windowAt.set(player.id, { gx: v.gx, gy: v.gy });
  viewers.delete(player.id); roomsSent.delete(player.id); lastFootAt.delete(player.id);
  // `indoors`: a Stage is taking the pane, so the client keeps the street view asleep for the walk back out
  sendToPlayer(player.id, { type: 'freelook_close', indoors: true });
});
// Each step on foot: where you are now. Into a room that has no Stage, the view goes and the room
// text comes back; roomstage takes the ones that do (above), and runs in the same tick, so this
// waits a turn to see whether it did.
// ⚠ A MOVE THE VIEW DIDN'T MAKE IS `moved`. A typed `north`, a click on the minimap, a GPS walk, a step the pacing
// queue held, being dragged: the server moved you and the view has to follow, or the text map and the 3-D eye are on
// different tiles. Only a footstep's own answer (opts.footTo) leaves the eye where it is.
// ⚠ A LIFT RIDE CHANGES YOUR FLOOR AND NOT YOUR ROOM. A tall building's rooms come a floor band at a time (roomstage
// floorBand), and indoors nothing re-centres, so a ride past the band landed in a copy of the car the page didn't have:
// the car never moved and its doors opened on nothing you could step onto (2026-11-25). As the doors shut, the band at
// the floor it's going to goes to the rider (client freelookInteriors), built during the ride. Once a ride, never a tick.
on('elevator.boarded', ({ player }) => {
  const p = player?.id ? getLivePlayer(player.id) : null, bld = p && buildingOfRoom(p.current_zone);
  const f = bld && getZone(streetDoorOf(bld.b.entry));
  if (!f || !Number.isFinite(f.grid_x) || !Number.isFinite(f.grid_y)) return;
  sendFloors(p, f.grid_x, f.grid_y, bandZone(p));
});
// ⚠ AND SO DO THE STAIRS. Only a ride sent the next floors, so two flights up from where the lift let you out there was
// no room to walk into (the Penthouse's floor 30, 2026-12-24). Sent as you enter a room, and only when one of the rooms
// two steps from it (roomstage roomsRound) isn't among those you have, so most steps indoors send nothing.
on('zone.entered', ({ actor, zone }) => {
  const p = actor?.id ? getLivePlayer(actor.id) : null;
  if (!p || isAway(p) || p.displayRung === 'textgames' || p.displayRung === 'log' || getZone(zone)?.map_id === 'map_world') return;
  const r = roomsRound(zone), have = r && floorsSent.get(p.id)?.get(r.x + ',' + r.y);
  if (!r || (have && [...r.zones].every((id) => have.has(id)))) return;
  sendFloors(p, r.x, r.y, zone);
});
function sendFloors(p, x, y, at) {
  const tile = x + ',' + y;
  const mine = buildingRoomsNear(x, y, 0, at).filter((b) => b.tile.x === x && b.tile.y === y && b.band != null);
  if (!mine.length) return;
  const sent = roomsSent.get(p.id) || new Set();
  for (const k of sent) if (k === tile || k.startsWith(tile + '@')) sent.delete(k);
  sent.add(tile + '@' + mine[0].band); roomsSent.set(p.id, sent);
  noteFloors(p.id, mine[0]);
  sendToPlayer(p.id, { type: 'freelook_interiors', interiors: mine.map(withDoors) });
}
on('zone.entered', ({ actor, zone, opts }) => {
  const v = actor?.id ? viewers.get(actor.id) : null;
  if (!v?.foot) return;
  const p = getLivePlayer(actor.id), z = getZone(zone);
  if (!p || isAway(p)) return;   // a step in their head (away.js): the view under it stays on the body
  const step = z?.map_id === 'map_world' ? footStep(z) : null;
  if (step) {
    // far from the window's middle: a new window round you, as a re-centre
    if (Math.max(Math.abs(step.gx - v.gx), Math.abs(step.gy - v.gy)) > RADIUS / 2) {
      sendToPlayer(p.id, { ...viewPayload(step.gx, step.gy, { foot: true }, p.id), recentre: true });
      v.gx = step.gx; v.gy = step.gy;
    } else {
      // ⚠ THE ROOMS GO BY WHERE YOU ARE, NOT BY THE WINDOW. They went only with a new window, so a few tiles from its
      // middle you stood at a door whose rooms had never been sent: a flat slab in the doorway, for as long as you stood
      // there (the Meridian and the Lucky Bastard, 2026-12-16). Each building still goes once (roomsSent).
      const near = interiorsFor(step.gx, step.gy, p.id);
      if (near.interiors) sendToPlayer(p.id, { type: 'freelook_interiors', ...near });
    }
    sendToPlayer(p.id, { type: 'freelook_step', ...step, here: hereFor(p), ...(opts?.footTo ? {} : { moved: true }) });
    return;
  }
  setImmediate(() => {
    if (!viewers.get(actor.id)?.foot) return;
    viewers.delete(actor.id);
    p._onFoot = false;
    if (isBelow(getZone(p.current_zone))) below.add(p.id);
    sendToPlayer(p.id, { type: 'freelook_close' });
  });
});

// A SHIP CROSSED INTO ANOTHER TILE (plugins/yacht crossTile; docs/proposals/echelon-superyacht.md). Every page works out
// where she is by itself, so this is only about the window round whoever's looking.
// Aboard her, the city's sent again once she's taken them far enough from the middle of what they have, as it is for
// anyone on foot. ⚠ INDOORS NOBODY HAS A VIEWER ROW, since a room never moved before: `windowAt` is the last window each was
// sent. And whoever she has just come into sight of gets the window with her in it, once, or she'd stay a shape on the
// skyline with no ladder all the way in to the pier.
const windowAt = new Map();   // pid -> { gx, gy }, the middle of the window somebody indoors has
on('vessel.moved', ({ zone, x, y, x0, y0 }) => {
  const near = (v, px, py, r) => Math.max(Math.abs(px - v.gx), Math.abs(py - v.gy)) <= r;
  for (const p of world.players.values()) {
    const z = getZone(p.current_zone), deck = z?.id === zone, inside = !!z && !deck && getMap(z.map_id)?.parent_zone_id === zone;
    if (isAway(p) || p.displayRung === 'textgames' || p.displayRung === 'log') continue;
    const v = viewers.get(p.id);
    if (!deck && !inside) {
      if (v?.foot && near(v, x, y, RADIUS) && !near(v, x0, y0, RADIUS)) sendToPlayer(p.id, { ...viewPayload(v.gx, v.gy, { foot: true }, p.id), recentre: true });
      continue;
    }
    const at = v || windowAt.get(p.id);
    if (!at || !near(at, x, y, RADIUS / 2)) {
      if (v) { v.gx = x; v.gy = y; } else windowAt.set(p.id, { gx: x, gy: y });
      sendToPlayer(p.id, { ...viewPayload(x, y, v?.stand || { foot: true }, p.id), recentre: true, aboard: true });
    }
    if (deck && v?.foot) sendToPlayer(p.id, { type: 'freelook_step', ...footStep(z) });
  }
});

// PAINT ON A WALL YOU CAN SEE. A tag going up on a building or being scrubbed off it (plugins/graffiti) is drawn
// from the window's cells (`gft`, deriveSurfaceCell), so whoever's on foot within reach of that building is sent
// the window again, as a re-centre on the middle it already has: the cells nothing changed in are interned and kept
// (map-intern.js), and the one wall repaints. Once per act of spraying or cleaning, never on a tick.
function paintChanged({ zoneId, targetZoneId }) {
  const b = getZone(targetZoneId || zoneId);
  if (b?.map_id !== 'map_world' || b.grid_x == null || b.grid_y == null) return;
  for (const [pid, v] of viewers) {
    if (!v?.foot || Math.max(Math.abs(b.grid_x - v.gx), Math.abs(b.grid_y - v.gy)) > RADIUS) continue;
    sendToPlayer(pid, { ...viewPayload(v.gx, v.gy, { foot: true }, pid), recentre: true });
  }
}
on('graffiti.tagged', paintChanged);
on('graffiti.removed', paintChanged);

// A STREET DOOR'S LOCK, WORKED BY HAND. Somebody unlocking, locking or hacking a building's front door: whoever's on foot
// within reach is sent that window's street doors again (doorsWithLocks), so the door they're stood at opens to them or
// shuts, and its card changes, at once rather than at their next step. Only the door list, never the window. As the
// Stage's room_locks, a lock nobody touched (a rent lapsing) waits for the next window; a shop locking up or opening
// says so (`shop.doorWorked`, plugins/commerce), or you'd stand at a closed shop with no hologram to hack.
// ⚠ ONE MESSAGE FOR A WHOLE PASS, AND ONLY THE DOORS THAT CHANGED. Each change used to send the window's whole list
// (17 KB), and commerce's 30 s sweep works every shop whose hours have turned in one go, so the first player back after
// a quiet spell was sent the same list 45 times and more in 10 ms (2026-12-24). The changes are gathered here and go out
// together once the code that made them is done. The view takes the doors it's sent and leaves the rest as they were
// (freelook-view.js freelookDoors).
const locksChanged = new Set();   // the facades whose door has changed since the last send
function streetLockChanged({ door }) {
  const f = door?.zone_id ? getZone(door.zone_id) : null;
  if (!f || f.map_id !== 'map_world' || f.grid_x == null || frontDoorOf(f)?.id !== door.id) return;
  if (!locksChanged.size) setImmediate(sendLocksChanged);
  locksChanged.add(f.id);
}
function sendLocksChanged() {
  const changed = new Set(locksChanged);
  locksChanged.clear();
  for (const [pid, v] of viewers) {
    const p = v?.foot ? getLivePlayer(pid) : null;
    if (!p) continue;
    const doors = streetDoorsNear(v.gx, v.gy, RADIUS).filter((d) => changed.has(d.fid));
    if (doors.length) sendToPlayer(pid, { type: 'freelook_doors', doors: doorsWithLocks(doors, p) });
  }
}
on('door.sfx', ({ door, cue }) => { if (cue === 'lock' || cue === 'unlock' || cue === 'open' || cue === 'close') streetLockChanged({ door }); });
on('hololock.breached', streetLockChanged);
on('shop.doorWorked', streetLockChanged);

// THE 3-D VIEW IS THE AUTHORITY ON FOOT. `footstep <gx> <gy>`, sent silently by the street view when the eye crosses
// into a neighbouring tile: the server follows it there. The view's own collision (the buildings' walls, the doors) is
// what says where you can walk, so the grid's exits don't, and the pace is the camera's, so pacing doesn't queue it
// (cmdMove `footTo`). The gates still run: a locked door, a checkpoint or too much to carry still stops you, and then
// the view is told where you really are (`freelook_step` with `refused`) and puts you back.
// ⚠ EVERY FOOTSTEP IS ANSWERED, even one onto the tile you're on, because the view keeps asking until the server's tile
// is the eye's (freelook-view.js watchFoot): a step the rate limit dropped is sent again, and an unanswered one would be
// sent forever.
// ⚠ AN ALLEY IS A BUILDING'S TILE. The gap between two buildings is inside one of their tiles, and nobody stands on a
// facade, so the view doesn't report a step into it: the server keeps you on the street tile nearest the eye, and the
// step out the other end can land FOOT_REACH tiles away. Only onto open ground, never onto a building that far.
const FOOT_REACH = 3;
const isBuildingTile = (z) => !!(z?.flags?.is_building || z?.flags?.building_type || (z && hasTag(z, 'facade')));
// ⚠ A FOOTSTEP FROM A VIEW THE SERVER FORGOT IS TAKEN UP AGAIN. A reconnect (player.logout), a restart, or any path
// that dropped the row leaves the client walking the street with no viewer here, and every footstep was ignored
// without an answer: the text self stayed put while the eye walked on. Only a step from a placed street tile is
// adopted, and only when no other view (a staff camera, a vantage) holds the row; the move still runs every gate.
async function cmdFootstep(args, raw, player) {
  if (!player?.id) return null;
  let v = viewers.get(player.id);
  const gx = Number(args[0]), gy = Number(args[1]);
  const here = getZone(player.current_zone), at = placedTile(here);
  if (!Number.isInteger(gx) || !Number.isInteger(gy) || !at) return null;
  if (!v) { v = { gx: at.gx, gy: at.gy, foot: true }; viewers.set(player.id, v); player._onFoot = true; }
  if (!v.foot) return null;
  const dx = gx - at.gx, dy = gy - at.gy;
  if (!dx && !dy) { sendToPlayer(player.id, { type: 'freelook_step', gx: at.gx, gy: at.gy, zone: here.id, here: hereFor(player) }); return null; }
  // a ship under way: there's nowhere to step but the water, and the tile you'd have stepped onto is already behind you
  const kn = here.flags?.vessel ? shipKnot(here.id) : null;
  if (kn && !kn.still) { sendToPlayer(player.id, { type: 'freelook_step', gx: at.gx, gy: at.gy, zone: here.id, here: hereFor(player) }); return null; }
  // the gate's own words go with the refusal, so the view can say why rather than just putting you back
  const back = (message) => sendToPlayer(player.id, { type: 'freelook_step', gx: at.gx, gy: at.gy, zone: here.id, refused: true, ...(message ? { message } : {}) });
  const reach = Math.max(Math.abs(dx), Math.abs(dy));
  let to = reach <= FOOT_REACH ? zoneAtTile('map_world', gx, gy) : null;
  if (to && reach > 1 && isBuildingTile(to)) to = null;
  if (!to) { back(); return null; }
  const dir = Math.abs(dx) >= Math.abs(dy) ? (dx > 0 ? 'east' : 'west') : (dy > 0 ? 'south' : 'north');
  const r = await cmdMove(dir, player, getBroadcast(), { footTo: to.id, targetZoneId: to.id });
  if (!r || r.type === 'error' || player.current_zone === here.id) { back(r?.type === 'error' ? r.message : null); return r; }
  // ⚠ UP A SHIP'S LADDER, ON IN THROUGH HER DOOR. On foot the only way onto a vessel's tile is her accommodation ladder
  // (freelook-view.js ladderAt), which comes up at her boarding door, so the step aboard goes on into the room her `in`
  // reaches (the Echelon's foyer) and the view stands you inside it. Her weather deck stays a typed place.
  if (to.flags?.vessel && player.current_zone === to.id && to.exits?.in) {
    const r2 = await cmdMove('in', player, getBroadcast());
    if (r2 && r2.type !== 'error') return r2;
  }
  return r;
}

export const commands = {
  footstep: cmdFootstep,
  freelook: cmdFreelook,
  telescope: cmdTelescope,
};

// Declaration-only (handler: null) — `telescope` is an ordinary command-map verb that self-resolves
// the vantage in the room. This row exists purely so `availableActions()` advertises TELESCOPE when
// you examine the instrument; see plugins/instrument for the same arrangement and the same reason.
export const specializedActions = [
  { verb: 'telescope', requiredFlag: 'telescope', handler: null },
];

// The viewer set is the only state this plugin owns — handed to the regress suite so it can assert
// that opening registers and closing does not leave a row behind.
export const _test = { viewers, below, floorsSent, RADIUS, ROLES, openOnFoot, footStep, standBlock, vantageIn, VANTAGE_DEFAULTS, viewPayload, underTiles, underAnnexes, drainTiles, doorsWithLocks };
