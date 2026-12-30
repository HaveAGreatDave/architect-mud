// plugins/roomstage/index.js
//
// THE ROOM STAGE, server side: a room you can walk round in first person (docs/proposals/room-stage.md,
// docs/proposals/home-stage.md). `room` opens it; the client builds the room from one payload,
// `room_view`, and draws it in GLASS (client/game/js/panels/room-stage.js).
//
// ⚠ THE STAGE DECIDES NOTHING. Every gesture on it sends a verb a player could type (`sit sofa`,
// `lie sleep pod`, `watch tv`, `open fridge`, `stand`), so the room text, the text rung and the log
// rung lose nothing. What this plugin owns is the picture's state: where each piece stands, and
// where each person in the room is standing.
//
// ⚠ WHERE A PIECE STANDS IS SERVER STATE. A player's piece has `flags.spot` stamped the moment it
// lands in a room (`furniture.changed`, fired by `place` and by a vendor's delivery), worked out by
// client/shared/room-layout.js placeSpot, the same rules the client lays the room out by. After
// that only `arrange` moves it. An authored piece is never written to (git is the only writer of
// content); its spot is worked out the same way every time, before any player piece, so it never moves.
//
// ⚠ POSITIONS ARE RAM AND ARRIVE WHEN THEY SETTLE. The client sends `room_pos` when you stop walking
// or sit, not every step, so a walk round the room is a few messages; this relays them to whoever
// else has the room open and writes nothing. A restart forgets them, and everybody starts at the door.
//
// Which rooms have a Stage: a flat (`flags.is_apartment`, let or vacant) at FLAT_ROOM's size, or any zone
// carrying `flags.room` ({ w, d, h } in metres). Either way a room big enough is a studio (studioPlan). Everyone in the room may open it, the tenant or a visitor.
// An `is_dwelling` zone is not a flat: a bunkroom or a cistern has no kitchen or balcony, so it needs its own `flags.room`.
//
// ⚠ A FLAT AND ITS EN-SUITE ARE ONE STAGE. The room you reach by `in` from a flat, whose `out` comes
// back and whose parent is the flat, is drawn behind the flat's back wall (`withAnnex`). Everything is
// keyed on the flat (`mainOf`): walking through the door sends the ordinary `in`, the server moves the
// player as it always does, and `zone.entered` keeps the Stage open and says `room_here`.
//
// ⚠ A BUILDING'S ROOMS ARE ONE WALK (docs/proposals/building-stage.md). A room on a building's walk
// carries `spec.openings`, its doorways; walking through one sends the ordinary `move <dir>`, and
// `zone.entered` sends the next room's `room_view` with `via` instead of `room_close`. A move that's
// refused sends nothing, and the client puts you back inside the doorway.
//
// ⚠ THE OUTLOOK IS WORLD DATA, SENT WHEN IT'S ASKED FOR. `room_outlook` has the map window round the
// building and where in it the flat is (the tile, its storey, the way its front wall faces), so the
// client can paint the city out of a high window. It costs what the freelook payload costs, and most
// clients never read it, so nothing sends it until the client asks (`outlookFor`), and never on a tick.
//
// The sky past the window isn't sent on a tick any more: `room_sky` fed the Room Stage's painted window, and GLASS
// has the street view's own sky and contacts (2026-12-08).

import { TIP_CLIPS, favouriteOf } from '../../client/shared/tip-bills.js';
import { furnitureActs } from '../../server/engine/furnitureActions.js';
import { gatherHook, gatherHookSync } from '../../server/engine/plugins.js';
import { aloneIn, isHiddenFrom } from '../../server/engine/stealth.js';
import { world, bodyZoneOf, planExitsOf, exitsVersion, wingOf, wingsOf, getZone, getRegion, facadeStreetTile, getZoneFurniture, getFurnitureById, getZonePlayers, getZoneNpcs, getZoneEnemies, getApartment, updateFurniture, updateFurnitureWhere, insertFurniture, deleteFurnitureWhere, getLivePlayer, doorOnLink, frontDoorOf, getMap, moveNpcToZone, getNpc, templateOf } from '../../server/engine/world.js';
import { walkPlans, buildingView, placeFrom, streetDoorAt } from '../../client/shared/building-graph.js';
import { streetDoorKind, streetDoorLook } from '../../client/shared/street-door.js';
import { doorStyleFor } from '../../client/shared/door-styles.js';
import { npcFigure } from '../../client/shared/figure-text.js';
import { getItem, getItemCache } from '../../server/engine/items-cache.js';
import { bodyRest } from '../../server/engine/dreamscape.js';
import { isAway } from '../../server/engine/away.js';
import { primaryExits } from '../../server/engine/exits.js';
import { on, emit } from '../../server/engine/events.js';
import { createNpcLife } from './npc-life.js';
import { createActs } from './acts.js';
import { cmdRoomPack } from './pack.js';
import { isNpcAsleep, isNpcAtWork, registerLifeDriver, walkNpcToward } from '../../server/engine/ai-behaviour.js';
import { npcMoodOf, onNpcMoodChange } from '../../server/engine/npc-mood.js';
import { resolve as siftResolve } from '../../server/engine/sift.js';
import { sendToPlayer } from '../../server/engine/messaging.js';
// only the visual rung has any 3-D: textgames and log are the text versions
import { textMinigamesSync as noThreeD } from '../../server/engine/presentation.js';
import { getZoneTemperature, getEnvironmentState, getZonePowerStatus, getZoneEmergencyLighting } from '../../server/engine/environment.js';
import { isDwellingZone } from '../../server/engine/zone-tags.js';
import { isHomeOf } from '../../server/engine/home-rooms.js';
import { feelOf, feelBand } from '../../client/shared/comfort.js';
import { playerControlsApt, doorGuardsOnlyUnownedApartment, isApartmentZone, getNpcResidence } from '../../server/engine/apartments.js';
import { getLockTagPublic, lockCanHack, lockNoun, checkLockAuth } from '../../server/engine/commands/doors.js';
import { lockTypePassesWhileLocked } from '../../server/engine/locks.js';
import { lockedOnLink } from '../../server/engine/movement-gates.js';
import { exitTargets, allExits } from '../../server/engine/exits.js';
import { ownsZone } from '../../server/engine/zone-filth.js';
import { lookOfPlayer } from '../../client/shared/player-figure.js';
import { placeSpot, roomSpecOf, resolveSpot, withAnnex, annexFrame, rowDrawn, coverOf, layRows, facing, pitFloorAt, doorwaysOf, stairwellWaysOf, spotFits, rowLook, parseLayout, liftCallAt } from '../../client/shared/room-layout.js';
import { randomUUID, createHash } from 'crypto';
import { instanceOf, copyId } from '../../server/engine/instances.js';
import { isStaff } from '../admin/index.js';
import { isLocalUrl } from '../../scripts/content/lib.mjs';
import { syncEntityFile } from '../../server/api/content-sync.js';
import { query } from '../../server/models/db.js';
import { furnitureInteractions, furnitureObjectType, authoredFurnitureRows, copiedFurnitureRows } from '../../client/shared/furniture-row.js';
import { roomLayout, roomPath, pathLength, pathAt, seatApproach, openingInside, roomNearFree } from '../../client/shared/room-layout.js';
import { polesOf, POLE_RANK, POLE_BACK } from '../../client/shared/club-stage.js';
import { clubNight, rotaPosts } from '../../client/shared/club-rota.js';
import { workingAt } from '../../client/shared/work-schedule.js';
import { schedule } from '../../server/engine/scheduler.js';
import { roomsThroughWindows } from './sight.js';
import { zoneOwnerId } from '../../server/engine/zone-filth.js';
import { mapWindow, FLIGHT_RADIUS, skylineNear, farBlocksNear, nearbyRegions, farRoadsNear, FAR_ROAD_R, worldContactsNear, fieldsNear, skyState } from '../flight/state.js';
// The storey from which a window's view gets the city past the map window (farBlocksNear).
const FAR_BLOCKS_STOREY = 5;
import { streetActors } from '../../server/engine/street-actors.js';
import { TRAFFIC } from '../../client/shared/window-sky.js';
import { floorsOf, GROUND_FLOOR, isElevator } from '../elevator/floors.js';
import { landingOf, carsOnMap } from '../elevator/car.js';
import { shopClosedFor, shopEntranceLocks, shopPlaceName, tradingHoursLine, reopensPhrase, shutOnPresenceOnly } from '../commerce/shopdoor.js';
import { fillOf, noteView, warm } from './fill.js';
import { loadPlants, plantsOf, plantPieces, isPlantId, savePlants, loadRugs, rugMovable, rugOf, rugPiece, isRugId, saveRug } from './plants.js';
import { loadDecor, decorOf, decorPieces, isDecorId, saveDecor, dropDecor, saveDecorOverrides } from './decor-pieces.js';
import { wornLayers, dressedForWork } from '../../client/shared/work-wear.js';

// zoneId -> Set of player ids with the Stage open there
const viewers = new Map();
// playerId -> { zone, at: [u, v], yaw, seat }: where they last settled, in the room's metres
const where = new Map();
// Where a player last settled, for a plugin that needs to know which part of a room they're in: null for somebody who's
// only ever had the words (plugins/jail scratches.js, which cell). Check `zone`: it can be a room they've since left.
export const whereIs = (playerId) => where.get(playerId) || null;
// playerId -> last room_pos time, so a client can't flood the relay
const lastPos = new Map();
const POS_MS = 150;

// The furniture rows a room's Stage draws are `rowDrawn`'s (client/shared/room-layout.js).
const drawn = rowDrawn;

// The en-suite off a flat: the zone `in` reaches, whose `out` comes back and whose parent is the
// flat. Anything else behind an `in` (a lift, a stairwell) is somewhere else.
export function annexOf(zoneId) {
  const zone = getZone(zoneId), id = zone ? primaryExits(zone).in : null, inner = id ? getZone(id) : null;
  return inner && primaryExits(inner).out === zoneId && inner.parent_zone === zoneId ? inner : null;
}
// The room a zone's Stage is keyed on: the flat, from its en-suite as from itself.
export function mainOf(zoneId) {
  const parent = getZone(zoneId)?.parent_zone;
  return parent && annexOf(parent)?.id === zoneId ? parent : zoneId;
}

export function specOf(zoneId) {
  const zone = getZone(zoneId);
  const mark = zone ? parseInt(zone.marker, 10) : NaN;
  // a flat is the zone's own flag: an `apartments` row only exists once somebody has rented it, and a
  // vacant flat has a Stage too
  const spec = zone ? roomSpecOf(zone.flags, !!(zone.flags?.is_apartment || getApartment(zoneId)), { storey: Number.isFinite(mark) ? mark : null }) : null;
  if (!spec) return null;
  // what its doors are made of, by the place it stands in (client/shared/door-styles.js); steel goes unsaid
  const doors = doorStyleFor(zone, getZone, getRegion);
  if (doors !== 'steel') spec.door_style = doors;
  // a vessel's swim platform (plugins/swimming `flags.swim_off`): the walk offers `swim` at the end of its deck
  if (zone.flags?.swim_off) spec.swim = true;
  // the room's potted plants come out of its decor and are sent as pieces you can move (plants.js)
  if (spec.decor?.plants) { spec.pots = plantsOf(zoneId, spec.decor.plants); spec.decor = { ...spec.decor }; delete spec.decor.plants; }
  // …and so does a rug with a place of its own (plants.js rugOf); the decor then lays none
  if (rugMovable(spec.decor?.rug)) { spec.rug = rugOf(zoneId, spec.decor.rug); spec.decor = { ...spec.decor, rug: false }; }
  // …and so does every other object in it: a picture, a sign, a standard lamp, a heap of rubbish (decor-pieces.js)
  if (spec.decor) { const d = decorOf(zoneId, spec.decor); if (d.list.length) { spec.decor = d.decor; spec.decorPieces = d.list; } }
  const annex = annexOf(zoneId);
  return annex ? withAnnex(spec, annex.id, annex.name) : spec;
}

// A ROOM'S LAYOUT, KEPT UNTIL SOMETHING IN IT CHANGES. layRows tries hundreds of spots for a piece with none of its own,
// and the street asks for every room of every building near each player on foot, again whenever ROOMS_KEEP_MS lapses:
// 100 to 240 ms a time on a dev PC, over a second of everybody's game on Render, to work out the same rooms
// (2026-12-24). So a layout is kept under a hash of all layRows reads: the rows, the spec, and what it asks of each item
// (rowLook). A furniture row changed anywhere, by any writer, makes another hash.
// ⚠ A KEPT LAYOUT IS SHARED, so nobody writes to its pieces: spread them into new ones, as piecesOf does.
const laid = new Map(), LAID_MAX = 600;
const itemOfRow = (f) => (f.flags?.item_id ? getItem(f.flags.item_id) : null);
function layKept(zoneId, spec, { annex = false, finish } = {}) {
  const rows = getZoneFurniture(zoneId), items = rows.map((f) => { const i = itemOfRow(f); return i ? [i.weight, i.value] : 0; });
  const key = createHash('sha1').update(JSON.stringify([annex, finish, spec, rows, items])).digest('base64');
  const had = laid.get(key);
  if (had) { laid.delete(key); laid.set(key, had); return had; }   // (to the back: the longest unused goes first)
  const out = layRows(rows, spec, { annex, finish, itemOf: itemOfRow });
  // (a layout with spots to write is worked out once more after they're written, on the rows as they then are)
  if (out.stamps.length) return out;
  laid.set(key, out);
  if (laid.size > LAID_MAX) laid.delete(laid.keys().next().value);
  return out;
}

// One room's pieces with their spots, laid out by layRows (client/shared/room-layout.js). With
// `stamp`, a player's piece that has no spot yet has the one it was given written to its row.
async function piecesOf(zoneId, spec, { stamp, annex, finish }) {
  // the plants are pieces now (plants.js), but a new piece laid out by the rules still keeps off them
  const laySpec = spec.pots?.length && !annex ? { ...spec, decor: { ...spec.decor, plants: spec.pots } } : spec;
  const { pieces, stamps } = layKept(zoneId, laySpec, { annex, finish });
  if (stamp && stamps.length) await Promise.all(stamps.map(({ row, spot }) => updateFurniture(row.id, { flags: JSON.stringify({ ...row.flags, spot }) })));
  const rows = new Map(getZoneFurniture(zoneId).map((f) => [f.id, f]));
  // a chess table carries the position on it (plugins/gametable `room.boards`, RAM)
  const boards = Object.assign({}, ...gatherHookSync('room.boards', zoneId));
  // `fill`: how full a container is drawn, 0 to 3 (fill.js, RAM); left off until it's known
  warm(fillWarmed);
  const fillsOf = (p) => { const f = p.container ? fillOf(p.id) : null; return f == null ? {} : { fill: f }; };
  // what a plugin says a piece is showing now (`room.pieceState`, sync, RAM): { [pieceId]: { ...fields } }, laid over
  // the piece as it's drawn, as a pet's bowls carry how full they are (plugins/pets). A plugin that changes one emits
  // furniture.changed with the piece's id, and it's sent again
  const shown = Object.assign({}, ...gatherHookSync('room.pieceState', zoneId));
  // `placed`: a player's piece, which the room's owner may move (`arrange`); an authored one never moves
  const pressing = pressingIn(zoneId, pieces);
  return pieces.map((p) => ({ ...p, ...(pressing.has(p.id) ? { racked: false } : {}), acts: coverOf(rows.get(p.id)) ? [] : furnitureActs(rows.get(p.id)), ...(rows.get(p.id)?.origin === 'player' ? { placed: true } : {}), ...(boards[p.id] ? { board: boards[p.id] } : {}), ...fillsOf(p), ...(shown[p.id] || {}) }));
}

// ── a building's rooms (docs/proposals/building-stage.md) ────────────────────────────────────────
// The rooms of a building whose entry has a Stage, laid out as one plan (client/shared/building-graph.js),
// so a room's doorways can be cut and walking through one keeps the Stage open. Built from the world
// Maps the first time a room is opened and again when the authored zones, their exits or the maps change,
// never on a move.
// ⚠ AUTHORED ZONES, NOT world.zones.size. Every guest's copy of the intro, void room and dream is a zone too, so
// each one coming or going had every building in the world planned again (330 ms on a dev PC, seconds on Render,
// at each new player), and every kept room thrown away with the plans (2026-12-24). No plan holds a copy. A building whose plan has problems isn't joined up: the content gate
// (scripts/content/building-stage.mjs) fails it, and here each of its rooms stays a Stage of its own.
let plans = null, plansKey = '';
export function buildingOfRoom(zoneId) {
  const key = `${world.zones.size - world.transientZones.size}|${world.maps.size}|${exitsVersion()}`;
  if (!plans || key !== plansKey) {
    plansKey = key;
    // from the exits as authored: a wing's folded exits (world.js applyWings) would lay the building out wrong
    const authored = new Map();
    for (const [id, z] of world.zones) if (!world.transientZones.has(id)) { const ex = planExitsOf(id); authored.set(id, ex ? { ...z, exits: ex } : z); }
    plans = walkPlans({ zones: authored, maps: world.maps.values(), specOf: (z) => specOf(z.id) });
    doorList = null; roomsKept.clear();   // (kept by the old plans' own objects)
  }
  return plans.get(zoneId) || null;
}
const clearBuildings = () => { plans = null; doorList = null; roomsKept?.clear(); cards.clear(); };
// WHERE A BUILDING IS, for the loading veil going in (client glass-veil.js `place`): its name, the street its door is
// on, the region, and the start of its facade's own description, cut at a sentence. From RAM, kept per facade with
// the plans.
const cards = new Map(), CARD_BLURB = 200;
export function entryCard(facadeId) {
  if (!facadeId) return null;
  if (cards.has(facadeId)) return cards.get(facadeId);
  const f = getZone(facadeId);
  let card = null;
  if (f) {
    const street = getZone(facadeStreetTile(f))?.name || '', region = getRegion(f.flags?.region_id)?.name || '';
    const text = String(f.description || '').replace(/\s+/g, ' ').trim();
    let blurb = '';
    for (const s of text.match(/[^.!?]+[.!?]+["')\]]*\s*/g) || []) { if (blurb && (blurb + s).length > CARD_BLURB) break; blurb += s; }
    blurb = blurb.trim();
    if (blurb.length > CARD_BLURB) blurb = blurb.slice(0, CARD_BLURB).replace(/\s+\S*$/, '') + '...';
    card = { name: f.flags?.building_name || f.name || '', ...(street && street !== f.name ? { street } : {}), ...(region ? { region } : {}), ...(blurb ? { blurb } : {}) };
  }
  cards.set(facadeId, card);
  return card;
}
// THE STREET DOORS of every building with a Stage, for somebody on foot outside (plugins/freelook sends them with
// the street's window): the facade's tile, the edge its door is on (`flags.entrance`), how wide the doorway is
// in metres and whether it's a pair of automatic glass doors. The street view makes such a building solid and
// lets you in at its door. Built with the plans, from RAM; a building whose facade has no entrance has no door.
let doorList = null;
const EDGES = new Set(['north', 'south', 'east', 'west']);
export function streetDoorsNear(gx, gy, r) {
  buildingOfRoom(null);
  if (!doorList) {
    doorList = [];
    for (const bld of new Set(plans.values())) {
      const entry = bld.b.entry, spec = entry && specOf(entry), f = spec ? getZone(streetDoorOf(entry)) : null;
      const edge = String(f?.flags?.entrance || '').toLowerCase();
      // ⚠ NEVER A SHIP. Her `entrance` is her gangway while it's down, her tile moves, and this list is kept. In it, her
      // rooms were kept once as a building's and once as a vessel's under the one key, and buildingRoomsNear threw for
      // everybody near her: no rooms at all, on the pier or aboard, for as long as the gangway was down (2026-12-29)
      if (f?.flags?.vessel) continue;
      if (!f || !EDGES.has(edge) || !Number.isFinite(f.grid_x) || !Number.isFinite(f.grid_y)) continue;
      const o = (buildingView(bld, entry, spec, { specOf }).spec.openings || []).find((x) => x.kind === 'front' && x.to === f.id);
      if (!o) continue;
      // the building rides along unsent (not enumerable), for buildingRoomsNear
      // what kind of door it is and how it looks from the street, as the entry room's flags.room.street_door says
      // (client/shared/street-door.js: the kinds, and every look key with what it does)
      const sd = getZone(entry)?.flags?.room?.street_door, say = streetDoorLook(sd), look = spec.door_style ? { ...say, style: spec.door_style } : say;
      const kind = sd ? streetDoorKind(sd) : o.slide ? (o.swing ? 'swing' : 'sliding') : 'hololock';
      const card = entryCard(f.id);
      doorList.push(Object.defineProperty({ gx: f.grid_x, gy: f.grid_y, edge, w: +Math.abs(o.b - o.a).toFixed(2), kind, slide: !!o.slide, ...(o.swing ? { swing: true } : {}), ...(look ? { look } : {}), ...(card ? { place: card } : {}) }, 'bld', { value: bld }));
      Object.defineProperty(doorList[doorList.length - 1], 'fid', { value: f.id });   // the facade, for its lock (plugins/freelook)
    }
  }
  return doorList.filter((d) => Math.abs(d.gx - gx) <= r && Math.abs(d.gy - gy) <= r);
}
// THE ROOMS OF EACH BUILDING WITH A STAGE NEAR A TILE, for the street view on foot to draw inside the city
// (docs/proposals/one-world-interiors.md): each room's spec as its Stage draws it, its pieces laid out and its
// frame (frameOf). Built from the world Maps and the furniture cache, never a query, and kept per building for
// ROOMS_KEEP_MS, since it rides along with every step's window. A lift car moves, so it goes once for every landing it
// stops at, placed at that floor and open onto it (`key` the car and the landing, `stop` the landing), and GLASS takes
// the copy at the landing the car's at (one-world phase E).
const ROOMS_KEEP_MS = 30000, roomsKept = new Map();
// (every set past its time goes as a new one is kept, or each guest's copy of the intro stayed for good)
function keepRooms(key, kept) {
  for (const [k, v] of roomsKept) if (kept.at - v.at > ROOMS_KEEP_MS) roomsKept.delete(k);
  roomsKept.set(key, kept);
}
// ⚠ A TALL BUILDING GOES A FEW FLOORS AT A TIME. Every room of every floor went, and the Solenne's ~100 (a flat a floor
// and a lift copy at each landing) were laid out and held by the client from the street, which ran the tab out of
// memory (2026-11-25). `atZone` (the player's room) picks the floor: a building more than FLOOR_BAND_M * 2 metres
// tall sends only the floors within FLOOR_BAND_M of yours (the ground floor from the street), with `band` saying which,
// so plugins/freelook sends it again when you change floor. A shorter building goes whole, as it always did.
// ⚠ A ROOM'S `floor` IS ITS HEIGHT IN METRES (building-graph.js `floor: r2(y)`), NOT A STOREY NUMBER. Read as storeys,
// "one floor either side" kept only the rooms within a metre of yours, and the next room past a doorway, the lift's copy
// at your landing and the rooms off a half-landing never reached the page: every door in the Solenne was a wall
// (2026-11-25). FLOOR_BAND_M is a tall storey and a bit either side. A lift copy counts at the landing it opens onto
// (`stop`), not where the real car happens to be parked, or the lobby's copy went whenever the car was upstairs.
// ⚠ AND THE ROOMS TWO STEPS FROM YOURS, HOWEVER FAR UP. The band alone stopped short of the floor a flight goes to
// wherever a storey is tall or a stair skips some (Corbett's lobby to its fourth floor is 10.9 m), and of the flight
// after it: up the Penthouse's stairs from 28, floor 30 wasn't there, so the view took the flight as a way out of the
// building and the server stood it up again behind the loading screen (2026-12-24). Two steps, as the view builds them
// ahead (freelook-view.js interiorHere); plugins/freelook sends the next ones as you walk.
const FLOOR_BAND_M = 5;
const isTall = (bld) => {
  const f = Object.values(bld.plan.rooms).map((r) => Number(r.floor) || 0);
  return f.length > 0 && Math.max(...f) - Math.min(...f) > FLOOR_BAND_M * 2;
};
function twoSteps(bld, zone) {
  const rooms = bld.plan.rooms, out = new Set(rooms[zone] ? [zone] : []);
  for (let i = 0; i < 2; i++) for (const id of [...out]) for (const d of bld.plan.doors) {
    const to = d.kind === 'lift' ? null : d.from === id ? d.to : d.to === id ? d.from : null;
    if (to && rooms[to] && !bld.plan.lifts?.[to]) out.add(to);
  }
  return out;
}
// The rooms the view needs with you in `zone`, and its building's tile: null in a building short enough to go whole,
// and in a lift car, whose ride sends its own floors (plugins/freelook elevator.boarded). Read off the plan alone.
export function roomsRound(zone) {
  const bld = buildingOfRoom(zone);
  if (!bld?.plan?.rooms[zone] || bld.plan.lifts?.[zone] || !isTall(bld)) return null;
  const f = getZone(streetDoorOf(bld.b.entry));
  if (!f || !Number.isFinite(f.grid_x) || !Number.isFinite(f.grid_y)) return null;
  return { x: f.grid_x, y: f.grid_y, zones: twoSteps(bld, zone) };
}
// ⚠ WHAT A PIECE IS SHOWING NOW (`room.pieceState`) goes over the kept pieces as they're sent, never into the cache, as
// roomPieces lays it for the Stage. Left off, a room walked in GLASS drew Scrappy's bowls empty while `refill` said they
// were full (Residence 24, 2026-12-07)
function withState(rooms) {
  return rooms.map((rm) => {
    const shown = Object.assign({}, ...gatherHookSync('room.pieceState', rm.zone), ...(rm.spec?.annex?.zone ? gatherHookSync('room.pieceState', rm.spec.annex.zone) : []));
    return Object.keys(shown).length ? { ...rm, pieces: rm.pieces.map((p) => (shown[p.id] ? { ...p, ...shown[p.id] } : p)) } : rm;
  });
}
function floorBand(data, bld, atZone) {
  data = { ...data, rooms: withState(data.rooms) };
  const floorOf = (x) => Number(x.stop ? bld.plan.rooms[x.stop]?.floor : x.frame?.floor) || 0;
  const floors = data.rooms.map(floorOf);
  if (!floors.length || Math.max(...floors) - Math.min(...floors) <= FLOOR_BAND_M * 2) { goesWhole.add(bld); return data; }
  const mine = atZone && buildingOfRoom(atZone) === bld ? bld.plan.rooms[atZone] : null;
  const at = Number(mine?.floor) || 0, near = mine ? twoSteps(bld, atZone) : new Set();
  const inBand = (i) => Math.abs(floors[i] - at) <= FLOOR_BAND_M;
  const rooms = data.rooms.filter((x, i) => inBand(i) || near.has(x.stop || x.zone));
  // (rooms past the band are yours, not your floor's, so the key says whose they are)
  const past = data.rooms.some((x, i) => !inBand(i) && near.has(x.stop || x.zone));
  return { ...data, rooms, band: Math.round(at) + (past ? ':' + atZone : '') };
}
// ⚠ AND THE BUILDINGS A DOOR INSIDE ONE OF THEM GOES STRAIGHT INTO (building-graph.js `link`: the ballpark and its
// bleachers, four tiles off). Not sent, that door's move landed in a room the view didn't have, and it was all stood up
// again behind the loading screen.
function withLinked(doors) {
  const had = new Set(doors.map((d) => d.bld)), out = doors.slice();
  for (const d of doors) for (const l of d.bld?.b.links || []) {
    const far = buildingOfRoom(l.to);
    if (!far || had.has(far) || !far.b.entry) continue;
    had.add(far);
    const t = getZone(streetDoorOf(far.b.entry));
    if (Number.isFinite(t?.grid_x)) out.push(...streetDoorsNear(t.grid_x, t.grid_y, 0).filter((q) => q.bld === far));
  }
  return out;
}
// `have`: the tiles ('x,y') of buildings the asker already holds. One that goes whole, whoever asks, is left out without
// being worked out: each step on foot asked for every building near, and dropped all but the new ones (plugins/freelook
// interiorsFor). A tall one goes by floor, so it's always answered.
const goesWhole = new WeakSet();   // buildings floorBand has sent without a band (a new plan is a new object)
export function buildingRoomsNear(gx, gy, r, atZone = null, have = null) {
  const out = [], now = Date.now();
  for (const d of withLinked(streetDoorsNear(gx, gy, r))) {
    const f = d.bld;
    if (!f || (have?.has(d.gx + ',' + d.gy) && goesWhole.has(f))) continue;
    let kept = roomsKept.get(f);
    if (!kept || now - kept.at > ROOMS_KEEP_MS) {
      const tile = getZone(streetDoorOf(f.b.entry)), rooms = [];
      for (const id of Object.keys(f.plan.rooms)) {
        const car = f.plan.lifts?.[id];
        if (car) {
          // the ground floor's copy first (parked null, open onto the lobby): without it the lobby's lift doors had
          // nothing behind them in GLASS, and stepping in took the lowest upper floor's copy instead
          const ground = car.ground ? [{ zone: car.ground, ground: true }] : [];
          for (const stop of [...ground, ...(car.stops || [])]) {
            // a stand-in rider with the car parked at this stop, as the ride ahead's (elevator.boarded) is
            const there = stop.ground ? null : { _elevatorAt: { car: id, zone: stop.zone } };
            const spec = specOf(id) ? buildingView(f, id, specOf(id), { specOf, parked: stop.ground ? null : stop.zone }).spec : null, frame = spec && tile ? frameOf(id, tile, there) : null;
            if (!frame) continue;
            const pieces = [...layKept(id, spec, { finish: spec.finish }).pieces, ...loosePieces(spec)];
            rooms.push({ zone: id, key: id + '@' + stop.zone, stop: stop.zone, spec, pieces, frame, lift: panelOf(id, stop.ground ? null : stop.zone) });
          }
          continue;
        }
        const spec = stageSpec(id), frame = spec && tile ? frameOf(id, tile, null) : null;
        if (!frame) continue;
        const pieces = [...layKept(id, spec, { finish: spec.finish }).pieces, ...loosePieces(spec)];
        // ⚠ AND ITS EN-SUITE'S, as roomPieces sends them to the Stage: left off, a flat walked in GLASS had an empty
        // bathroom (Residence 24, 2026-12-07)
        if (spec.annex) pieces.push(...layKept(spec.annex.zone, annexFrame(spec).spec, { annex: true, finish: spec.annex.finish }).pieces);
        rooms.push({ zone: id, spec, pieces, frame });
      }
      kept = { at: now, data: { tile: { x: d.gx, y: d.gy }, rooms } };
      keepRooms(f, kept);
    }
    out.push(floorBand(kept.data, f, atZone));
  }
  // A VESSEL (flags.vessel on the facade: the Echelon). She has no street door and she doesn't stay on her tile: she
  // swings at anchor, sails and rides the swell. So her rooms go with where each stands in her own frame (`vessel`:
  // `sx` metres to starboard and `fz` forward of her middle, its compass `face` off her bow, its `floor` over her main
  // deck, which is `deck` metres over the water), and the view puts them on her hull every frame (freelook-view.js
  // owVesselTick). Her plan's middle is `flags.vessel_plan.fz` forward (scripts/content/echelon-fit.mjs writes it).
  for (const bld of new Set(plans?.values() || [])) {
    const f = getZone(bld.b.facade);
    if (!f?.flags?.vessel || !Number.isFinite(f.grid_x) || !Number.isFinite(f.grid_y) || Math.abs(f.grid_x - gx) > r || Math.abs(f.grid_y - gy) > r) continue;
    let kept = roomsKept.get(bld);
    if (!kept || now - kept.at > ROOMS_KEEP_MS) {
      const vp = f.flags.vessel_plan || {}, fz0 = Number(vp.fz) || 0, deck = Number(vp.deck_m) || 0, rooms = [];
      for (const id of Object.keys(bld.plan.rooms)) {
        const spec = stageSpec(id), R = bld.plan.rooms[id];
        if (!spec || !R) continue;
        const pieces = [...layKept(id, spec, { finish: spec.finish }).pieces, ...loosePieces(spec)];
        rooms.push({ zone: id, spec, pieces, frame: { vessel: { sx: R.at[0], fz: +(R.at[1] + fz0).toFixed(3), face: R.face, floor: R.floor, deck } } });
      }
      kept = { at: now, rooms };
      keepRooms(bld, kept);
    }
    // ⚠ A HIDDEN ROOM GOES ONLY TO WHOEVER IS IN IT. A room the plan stands `behind` another (the Echelon's boudoir,
    // building-graph.js) has no door, and its name and its people are the secret: sent with the rest, anyone on the pier
    // had them in their window. So it's left out unless the viewer is in it, and then the bundle's key changes (`band`),
    // so freelook sends it again with the room in it.
    const hidden = (id) => !!bld.plan.rooms[id]?.behind;
    const rooms = withState(kept.rooms.filter((rm) => !hidden(rm.zone) || rm.zone === atZone));
    const inHidden = rooms.some((rm) => hidden(rm.zone));
    // the tile she's on now, not the one she was on when her rooms were laid out
    // (`ship`: whose rooms they are. She moves, so nothing may tell them by the tile)
    out.push({ tile: { x: f.grid_x, y: f.grid_y }, vessel: true, ship: f.id, rooms, ...(inHidden ? { band: atZone } : {}) });
  }
  return out;
}

// A PLACE (docs/proposals/the-inbetween.md): rooms with no building and no street, walked in GLASS on their own patch of
// empty ground far from any region (PLACE_AT), the prologue's first. A map is a place when its entry room says so
// (`flags.room.place`). Its rooms go as a vessel's do, where each stands in its plan's frame, so the rooms of the walk
// stand on one line through their doorways; the client places them once and never moves them (room-interiors.js).
export const PLACE_AT = Object.freeze({ gx: 200, gy: 200 });
// (a player's own copy of an instanced room, the prologue's, is looked up by the authored room it copies: the plan is the
// template's, and buildingOfRoom doesn't know the copies)
export function isPlace(zoneId) {
  const z = getZone(mainOf(templateOf(zoneId))), bld = z ? buildingOfRoom(z.id) : null;
  return !!(bld && getZone(bld.b.entry)?.flags?.room?.place);
}
export function placeRooms(zoneId) {
  const bld = isPlace(zoneId) ? buildingOfRoom(mainOf(templateOf(zoneId))) : null;
  if (!bld) return null;
  // in a copy, each room is this player's copy of it (its id is what their room_view names, its furniture the copy's),
  // kept apart from the authored rooms' and every other player's
  const inst = instanceOf(zoneId), key = inst ? bld.b.entry + '|' + inst.owner : bld;
  let kept = roomsKept.get(key);
  if (!kept || Date.now() - kept.at > ROOMS_KEEP_MS) {
    const rooms = [];
    for (const tid of Object.keys(bld.plan.rooms)) {
      const cid = inst ? copyId(tid, inst.owner) : tid, id = getZone(cid) ? cid : tid;
      const spec = stageSpec(id), R = bld.plan.rooms[tid];
      if (!spec || !R) continue;
      const pieces = layKept(id, spec, { finish: spec.finish }).pieces;
      rooms.push({ zone: id, spec, pieces, frame: { vessel: { sx: R.at[0], fz: R.at[1], face: R.face, floor: R.floor, deck: 0 } } });
    }
    kept = { at: Date.now(), rooms };
    keepRooms(key, kept);
  }
  return { tile: { x: PLACE_AT.gx, y: PLACE_AT.gy }, vessel: true, place: true, rooms: withState(kept.rooms) };
}

// Both rooms on one building's walk: going between them is walking across the Stage.
// (a player's copies of an instanced building's rooms are on its walk too: asked by the authored rooms they copy)
const sameWalk = (a, b) => { const x = buildingOfRoom(templateOf(a)); return !!x && x === buildingOfRoom(templateOf(b)); };
// A room's spec as its Stage draws it: with its building's doorways when it's on a walk, so a piece
// laid out by the rules (placeSpot's keepClear) keeps out of them. Every layout of a room's pieces
// reads this, so the server stamps, the client draws and a resident walks round the same furniture.
function stageSpec(zoneId) {
  // (a copy of an instanced room is on its template's walk: the plan, and so its doorways, are the authored room's)
  const tid = templateOf(zoneId), spec = specOf(zoneId), bld = spec && buildingOfRoom(tid);
  const out = bld ? buildingView(bld, tid, spec, { specOf }).spec : spec;
  // ...and its doorways lead into this player's copies of the rooms past them, which are the rooms their page holds
  const inst = tid !== zoneId ? instanceOf(zoneId) : null;
  if (!inst || !out?.openings) return out;
  const mine = (z) => { const c = z ? copyId(z, inst.owner) : null; return c && getZone(c) ? c : z; };
  return { ...out, openings: out.openings.map((o) => (o.to ? { ...o, to: mine(o.to) } : o)) };
}
// The rooms one doorway (or one flight of stairs) away on a building's walk. Somebody with one of them open sees into this
// room, so they're sent its people and pieces as they change.
function nextDoor(zoneId) {
  // (a copy's neighbours are the same player's copies of the authored room's neighbours)
  const tid = templateOf(zoneId), inst = tid !== zoneId ? instanceOf(zoneId) : null;
  if (inst) return nextDoor(tid).map((z) => { const c = copyId(z, inst.owner); return getZone(c) ? c : z; });
  const bld = buildingOfRoom(zoneId), out = new Set();
  // (and a floor up or down a flight: you see up and down the well)
  if (bld) for (const d of bld.plan.doors) if ((d.kind === 'door' || (d.kind === 'stairs' && d.flight)) && d.to) { if (d.from === zoneId) out.add(d.to); else if (d.to === zoneId) out.add(d.from); }
  return [...out];
}
// The rooms that see into this one, and that it sees into: those next door, except that a lift's doors only lead
// anywhere while the car is standing at them (plugins/elevator car.js). A car sees the landing it's at and no other, and
// a landing sees into the cars standing at it, whichever floor that is.
function seesInto(zoneId) {
  const z = getZone(zoneId), car = isElevator(z), at = car ? landingOf(zoneId) : null;
  if (car) return at ? [at] : [];
  const cars = carsOnMap(z?.map_id);
  return cars.length ? [...nextDoor(zoneId).filter((id) => !cars.includes(id)), ...cars.filter((id) => landingOf(id) === zoneId)] : nextDoor(zoneId);
}
// Everybody who sees into a room: those with it open, those next door to it, and those on the street in front of one of
// its windows (peeks, the sight sweep below).
function watchersOf(zoneId) {
  const ids = new Set(viewers.get(zoneId) || []);
  for (const z of seesInto(zoneId)) for (const id of viewers.get(z) || []) ids.add(id);
  for (const id of peeks.get(zoneId) || []) ids.add(id);
  return ids;
}
// zoneId -> Set of player ids on foot outside who can see into it through a window (sight.js)
const peeks = new Map();

// What a room has that isn't furniture: its plants, its rug and its movable decor (decor-pieces.js), as pieces.
// ⚠ EVERY LIST OF A ROOM'S PIECES NEEDS THEM, the ones that go with the street's window (buildingRoomsNear) too. `stageSpec`
// takes the decor out of the spec, so left off here the Embassy's lobby had no clocks, wall lights, standard lamps or
// rug from a login until something in it moved (2026-12-15).
const loosePieces = (spec) => [...plantPieces(spec.pots || [], true), ...(spec.rug ? [rugPiece(spec.rug, true)] : []), ...decorPieces(spec.decorPieces || [], true)];
// The pieces of a flat, and of its en-suite when it has one. A piece in the en-suite carries `annex`
// and its spot is in the en-suite's own frame.
export async function roomPieces(zoneId, spec, { stamp = false } = {}) {
  const out = [...await piecesOf(zoneId, spec, { stamp, annex: false, finish: spec.finish }), ...loosePieces(spec)];
  if (!spec.annex) return out;
  const A = annexFrame(spec);
  return [...out, ...await piecesOf(spec.annex.zone, A.spec, { stamp, annex: true, finish: spec.annex.finish })];
}

// Which way the flat looks: the door to the landing is in the back wall, so the front wall faces away
// from it. `flags.room.face` says otherwise when the door doesn't.
const BEARING = { north: 0, northeast: 45, east: 90, southeast: 135, south: 180, southwest: 225, west: 270, northwest: 315 };
function bearingOf(zone) {
  const own = Number(zone.flags?.room?.face);
  if (Number.isFinite(own)) return ((own % 360) + 360) % 360;
  for (const dir of Object.keys(primaryExits(zone))) if (BEARING[dir] !== undefined) return (BEARING[dir] + 180) % 360;
  return 0;
}

// The tile a room's building stands on, walking up its parents. An interior zone carries grid 0,0 to
// mean unset, so the test is the map, never the numbers.
function buildingOf(zone) {
  let z = zone;
  for (let hop = 0; hop < 4 && z; hop++) {
    if (z.map_id === 'map_world') return z;
    z = z.parent_zone ? getZone(z.parent_zone) : null;
  }
  return null;
}

// How far up the building a flat is: `flags.room.storey`, else the number on its floor's marker, else
// the first floor. `storeys` is how many it has when the content says.
function storeyOf(zone) {
  const own = Number(zone.flags?.room?.storey), mark = parseInt(zone.marker, 10);
  return Number.isFinite(own) ? own : Number.isFinite(mark) && mark > 0 ? mark : 1;
}

// Where the window looks out from: the tile, the storey and the bearing of the front wall.
function outlookOf(zoneId, player = null) {
  const zone = getZone(zoneId), tile = zone ? buildingOf(zone) : null;
  if (!tile) return null;
  const frame = frameOf(zoneId, tile, player);
  return { gx: tile.grid_x, gy: tile.grid_y, storey: storeyOf(zone), storeys: Number(zone.flags?.room?.storeys) || null, bearing: frame ? frame.face : bearingOf(zone), ...(frame ? { frame } : {}) };
}

// Where a room of a building's walk stands in the world (client/game/js/panels/room-view.js inBuilding): the
// entry room's front wall as seen from this room, the tile edge the street door is on, and this room's floor in
// metres. A lift car is at the height of the floor it's open on for this rider. The plan's facings are compass
// bearings, so `face` is the room's own.
function frameOf(zoneId, tile, player) {
  const bld = buildingOfRoom(zoneId), R = bld?.plan.rooms[zoneId];
  if (!R) return null;
  const entry = placeFrom(bld.plan, zoneId, bld.b.entry);
  if (!entry) return null;
  let floor = R.floor;
  const car = bld.plan.lifts?.[zoneId];
  if (car) { const parked = liftOf(player, zoneId).parked, stop = parked && car.stops.find((s) => s.zone === parked); if (stop) floor = stop.y; }
  const side = BEARING[String(tile.flags?.entrance || '').toLowerCase()] ?? bld.plan.rooms[bld.b.entry]?.face ?? 0;
  // `along`: a street door off its tile's middle along the street (room-view.js anchorOf), the Solenne's on its block's
  const along = Number(getZone(bld.b.entry)?.flags?.room?.street_door?.along) || 0;
  return { entry: entry.at, front: bld.plan.rooms[bld.b.entry].face, side, floor, face: R.face, door: streetDoorAt(bld.plan, bld.b.entry), ...(along ? { along } : {}) };
}

// The world round the building, for GLASS to draw out of the window.
function outlookPayload(zoneId, player = null) {
  const at = outlookOf(zoneId, player);
  if (!at) return null;
  return { type: 'room_outlook', zone: zoneId, ...at, map: mapWindow({ grid_x: at.gx, grid_y: at.gy }, FLIGHT_RADIUS),
    // from a high floor, the ordinary buildings past the window too, as mass (flight/state.js farBlocksNear)
    skyline: at.storey >= FAR_BLOCKS_STOREY ? skylineNear(at.gx, at.gy, FLIGHT_RADIUS).concat(farBlocksNear(at.gx, at.gy, FLIGHT_RADIUS)) : skylineNear(at.gx, at.gy, FLIGHT_RADIUS), sky: skyState(at.gx, at.gy), roads: farRoadsNear(at.gx, at.gy, FAR_ROAD_R), regions: nearbyRegions(at.gx, at.gy),
    fields: fieldsNear(at.gx, at.gy, TRAFFIC.routeRange), contacts: pilotsNear(at), actors: streetActors(at.gx, at.gy, FLIGHT_RADIUS) };
}

// ⚠ ONLY WHEN IT'S ASKED FOR (2026-12-24). It's 256 KB and took 59 ms to put together on a dev PC, over half a second at
// Render's tenth of a core, and it went out with every room anybody walked into. The client only reads it where the page
// paints a room 12 m up or more itself (freelook-view.js owPanoWanted), so on a desktop it was thrown away every time.
// Now that client asks with `room_outlook`. `outlookFor` is the room each player last asked about, so a lift they ride
// still sends the next floor's view ahead of the doors.
const outlookFor = new Map();   // player id -> { zone, at }
const OUTLOOK_ASK_MS = 1000;
function sendOutlook(playerId, zoneId, as) {
  const o = outlookPayload(zoneId, as);
  if (o) sendToPlayer(playerId, o);
}
on('room.outlook', ({ playerId, zone }) => {
  const p = getLivePlayer(playerId), last = outlookFor.get(playerId);
  if (!p || !viewers.get(zone)?.has(playerId) || (last?.zone === zone && Date.now() - last.at < OUTLOOK_ASK_MS)) return;
  outlookFor.set(playerId, { zone, at: Date.now() });
  sendOutlook(playerId, zone, p);
});

// Everything really moving past the window, in the contact shape every GLASS view draws: aircraft, boats, trucks.
const pilotsNear = (at) => worldContactsNear(at.gx, at.gy, TRAFFIC.range);


// A player who isn't up and about, as the room's text has it (dreamscape.js bodyRest): asleep, out cold, or away in their
// head with the body left behind. The page lays them where they dropped, or slumps them on what they're sat on.
const REST_MARK = { sleep: { asleep: true }, out: { out: true }, away: { away: true } };
const restMark = (pl, zoneId) => REST_MARK[bodyRest(pl, zoneId)] || null;
// Where somebody asleep, out cold or laid down by the engine lies when nothing has put them on a piece: a bed,
// else a sofa, else a chair to slump in, one body a piece. The room text says "(sleeping)" or "(lying down)",
// and without this the Stage stood them by the door.
const LIE_ON = ['bed', 'sofa'], SIT_ON = ['seat', 'bench', 'sofa'];
function restingOn(pieces, inside, taken) {
  for (const arches of [LIE_ON, SIT_ON]) for (const a of arches) {
    const p = pieces.find((q) => q.arche === a && !!q.annex === inside && !taken.has(q.id));
    if (p) return { posture: arches === LIE_ON ? 'lying' : 'sitting', on: p.id };
  }
  return null;
}
// What an NPC idles at, by the work they do (gl/room-people.js, actor3d.js ACTOR_IDLES): behind a bar or a shop
// counter while they're at work, on guard, or living rough. Nothing the text doesn't already say about them.
const MANNER = { bartender: 'bar', vendor: 'shop', clerk: 'shop', dealer: 'shop', travelling_vendor: 'shop', guard: 'guard', police: 'guard', mercenary: 'guard', thug: 'guard', vagrant: 'rough', lowlife: 'rough' };
function mannerOf(n) {
  const m = MANNER[n.flags?.personality] || (n.npc_type === 'vendor' ? 'shop' : null);
  return m === 'bar' || m === 'shop' ? (isNpcAtWork(n) ? m : null) : m;
}

// Everyone in the room, players and NPCs: where they settled (players who've opened the Stage),
// their posture and the piece they're on. A body nobody has placed is the client's to stand by the
// door or put on its piece.
// A club's dancers on shift: where each pole is, as a place to stand and a way to face. Where the poles
// stand on each kind of stage is client/shared/club-stage.js polesOf, which the drawing reads too: the
// middle of a round stage, two along a leaf, the runway's tip, the front half of a plain stage. The
// dancer stands POLE_BACK behind it on the piece's top, looking out the way the piece faces. Headline
// posts first (POLE_RANK). `lift` is over the floor under her feet, which is the pit's where a runway
// crosses one.
export function polePostsOf(pieces, spec) {
  const out = [];
  for (const p of pieces) {
    if (POLE_RANK[p.form] === undefined || !Array.isArray(p.spot?.at) || !Array.isArray(p.dims)) continue;
    const [w, d, h] = p.dims, [fu, fv] = facing(p.spot.turn || 0), su = -fv, sv = fu;
    for (const q of polesOf({ ...p, w, d, h })) {
      const z = q.z - POLE_BACK;
      const at = [p.spot.at[0] + su * q.x + fu * z, p.spot.at[1] + sv * q.x + fv * z].map((x) => +x.toFixed(2));
      out.push({ at, face: [+fu.toFixed(3), +fv.toFixed(3)], lift: +(h - (spec ? pitFloorAt(spec, at[0], at[1]) : 0)).toFixed(3), rank: POLE_RANK[p.form], piece: p.id });
    }
  }
  return out.sort((a, b) => a.rank - b.rank || String(a.piece).localeCompare(String(b.piece)));
}
// Where a club's dancers wait out an interval: through the curtain behind the knot (club-stage.js), out of the room's
// sight on the backstage strip, side by side facing it. Without this a dancer on her break was stood wherever her day
// put her, so she vanished off her pole and appeared on the floor. Null in a room with no knot.
const BACKSTAGE = 0.9, BACKSTAGE_GAP = 0.7;
export function backstageOf(pieces, k, n) {
  const p = pieces.find((q) => q.form === 'knot' && Array.isArray(q.spot?.at) && Array.isArray(q.dims));
  if (!p) return null;
  const R = p.dims[0] / 2, [fu, fv] = facing(p.spot.turn || 0), su = -fv, sv = fu, x = (k - (n - 1) / 2) * BACKSTAGE_GAP, z = -(R + BACKSTAGE);
  return { at: [p.spot.at[0] + su * x + fu * z, p.spot.at[1] + sv * x + fv * z].map((v) => +v.toFixed(2)), face: [+fu.toFixed(3), +fv.toFixed(3)] };
}
// The dancers of a club (flags.stripper, this work zone), found once a zone and read live after, and where the
// night stands by their shifts (client/shared/club-rota.js): null in a room that isn't anybody's club.
const clubCrews = new Map();
function clubDancers(zoneId) {
  let ids = clubCrews.get(zoneId);
  if (!ids) { ids = [...world.npcs.values()].filter((n) => n.flags?.stripper && n.work_zone_id === zoneId).map((n) => n.id); clubCrews.set(zoneId, ids); }
  return ids.map((id) => getNpc(id)).filter(Boolean);
}
export function clubNightIn(zoneId) {
  const crew = clubDancers(zoneId);
  if (!crew.length) return null;
  const env = getEnvironmentState(), day = (env.dayOfWeek || 0) % 7;
  // between the last shift and the first (the small hours to the afternoon) there's no show: the lights are just up
  if (!crew.some((n) => workingAt(n.vendor_schedule, day, env.hour ?? 0))) return { house: true, since: 0, set: 0, left: 0, shut: true };
  return clubNight(crew.map((n) => n.vendor_schedule), day, env.minutes || 0);
}
// What the viewer's lights are told (gl/club-show.js setClubHouse): the house lights up through an interval
const clubOf = (zoneId) => { const c = clubNightIn(zoneId); return c ? { house: !!c.house, left: c.left } : null; };
// Who's on which stage this set, for the club to say so (plugins/strippers): [{ npc, piece }], the piece by its
// name. The same rota peopleIn stands them by, so what's said is what's drawn. Empty through an interval.
export async function clubLineup(zoneId) {
  const night = clubNightIn(zoneId), spec = stageSpec(zoneId);
  if (!night || night.house || !spec) return [];
  const pieces = await roomPieces(zoneId, spec), posts = polePostsOf(pieces, spec);
  const on = getZoneNpcs(zoneId).filter((n) => !(n.onFurniture || n.sittingOn) && dancing(n, zoneId));
  return rotaPosts(on.map((n) => n.id), posts, night.set).map((r) => ({ npc: getNpc(r.id), piece: pieces.find((p) => p.id === r.post.piece)?.name || 'the stage' })).filter((r) => r.npc);
}
// Somebody whose work is behind a piece (flags.post, a furniture id: a hotel's front desk, a counter):
// on shift in their work zone, they stand half a metre behind it (or `flags.post_gap` metres: a bartender works
// closer than a clerk), facing the way it faces.
function deskPostOf(n, zoneId, pieces) {
  const id = n.flags?.post;
  if (!id || n.work_zone_id !== zoneId || !isNpcAtWork(n)) return null;
  const p = pieces.find((q) => q.id === id);
  if (!p || !Array.isArray(p.spot?.at) || !Array.isArray(p.dims)) return null;
  const gap = Number(n.flags?.post_gap), [fu, fv] = facing(p.spot.turn || 0), back = p.dims[1] / 2 + (gap > 0 && gap < 1.5 ? gap : 0.5);
  return { at: [p.spot.at[0] - fu * back, p.spot.at[1] - fv * back].map((x) => +x.toFixed(2)), face: [+fu.toFixed(3), +fv.toFixed(3)] };
}
// A dancer at work: on her work zone's floor during her shift
const dancing = (n, zoneId) => !!n.flags?.stripper && n.work_zone_id === zoneId && isNpcAtWork(n);
// What an NPC is dressed for: work on shift, bed asleep at home, home off shift, and an evening out anywhere
// that isn't somebody's flat. Nothing by day in the street's clothes.
const asleepOf = (n) => !!n._ai?.homeSleeping || isNpcAsleep(n);
const atHome = (n, zoneId) => !!n.home_zone && (mainOf(n.home_zone) === mainOf(zoneId) || isHomeOf(n, mainOf(zoneId)));
function occasionOf(n, zoneId, asleep = asleepOf(n)) {
  if (asleep) return atHome(n, zoneId) ? 'sleep' : null;
  if (isNpcAtWork(n)) return 'work';
  // undressed for bed and not in it yet (server/engine/ai-behaviour.js AT_HOME_LIFE `_undressed`)
  if (n._undressed && atHome(n, zoneId)) return 'sleep';
  if (atHome(n, zoneId)) return 'home';
  const hour = parseInt(getEnvironmentState().time, 10);
  return (hour >= 18 || hour < 3) && !isDwellingZone(getZone(zoneId)) ? 'out' : null;
}
// The look an NPC wears. An authored one for the occasion (flags.figure_work, figure_home, figure_sleep,
// figure_out) or the temperature (figure_cold, figure_hot) goes over their own. Where there's none, `wear` says
// what the client should dress them for by its own rules (client/shared/comfort.js wearFor): the occasion, and
// the temperature band. A uniform stays on whatever the weather, and somebody whose own look is authored
// doesn't dress up for the evening unless figure_out says how.
function dressedAs(n, zoneId, asleep, feel) {
  const own = npcFigure(n), occ = occasionOf(n, zoneId, asleep), over = occ ? n.flags?.['figure_' + occ] : null;
  const band = feelBand(feel), temp = band < 0 ? n.flags?.figure_cold : band > 0 ? n.flags?.figure_hot : null;
  const figure = over || temp ? { ...(own || {}), ...(over || {}), ...(temp || {}) } : own;
  const wear = {};
  if (occ && occ !== 'work' && !over && !(occ === 'out' && own?.cut)) wear.occasion = occ;
  if (band && !temp && !(occ === 'work' && (over || dressedForWork(n)))) wear.feel = band;
  // changed at the wardrobe (npc-life.js USE_STEPS): a different top at home, counted in RAM
  if (n._outfit && occ === 'home' && !over) wear.change = n._outfit;
  // under the shower (ambient-life home-life.js): stripped to a vest and shorts, whatever the look or the weather
  if (n._showering) return { figure: own, wear: { occasion: 'bath' } };
  // on a trip to the beach (plugins/beach, RAM only), there and back: flat sandals, whoever they are
  if (n._beach) wear.beach = 1;
  return { figure, wear: wear.occasion || wear.feel || wear.change || wear.beach ? wear : null };
}

// Somebody who's just come in at a card table's door (plugins/gametable `entered`): their route from just inside it
// to their chair or the dealer's end, and how much of it is left, or null once they're there. Worked out once per
// arrival; a room_people goes out when the walk ends so they're sat down. RAM only.
const WALK_IN_SPEED = 1.2;
const walkIns = new Map();
function walkIn(zoneId, pieces, t) {
  const key = `${zoneId}|${t.id}|${t.entered}`;
  let r = walkIns.get(key);
  if (r === undefined) {
    r = null;
    try {
      const spec = stageSpec(zoneId), L = spec && roomLayout(spec, pieces), annex = annexOf(zoneId)?.id;
      const o = L && doorwaysOf(spec).find((x) => x.to && x.to !== annex);
      let goal = null;
      if (o && t.on) { const s = L.seats.find((q) => q.piece === t.on); if (s) goal = seatApproach(L, s, 1.2); }
      if (o && t.dealerAt) {
        const q = L.placed.find((x) => x.id === t.dealerAt);
        if (q) { const [fu, fv] = facing(q.turn), back = q.d / 2 + 0.42; goal = roomNearFree(L, q.u - fu * back, q.v - fv * back, 1); }
      }
      const from = o && goal ? openingInside(L, o).at : null, path = from && roomPath(L, from, goal);
      if (path?.length > 1) r = { path, len: pathLength(path), ms: pathLength(path) / WALK_IN_SPEED * 1000 };
    } catch { r = null; }
    walkIns.set(key, r);
    for (const k of walkIns.keys()) if (walkIns.size > 64) walkIns.delete(k);
    if (r) { const left = t.entered + r.ms - Date.now(); if (left > 0) setTimeout(() => { walkIns.delete(key); sendPeople(zoneId).catch(() => {}); }, left + 60).unref?.(); }
  }
  if (!r) return null;
  const gone = Date.now() - t.entered;
  if (gone >= r.ms) return null;
  const q = pathAt(r.path, gone / r.ms * r.len);
  return { at: q.at.map((x) => +x.toFixed(2)), route: { path: [q.at, ...r.path.slice(q.leg)], ms: Math.round(r.ms - gone) } };
}

// Somebody knocking at a shut door (plugins/gametable `door.knock`): seen from the room they're knocking from, stood
// just inside its doorway to the room they want, facing it. They rap for KNOCK_HOLD_MS after each knock, then stand
// there waiting until the next one (the event's `waitMs`), and go back to their own life once they give up.
const KNOCK_HOLD_MS = 7_000;   // one loop of actor3d's 'knock' clip
const knockers = new Map();   // npcId -> { to, at, until }
function knockPost(npcId, zoneId, pieces) {
  const k = knockers.get(npcId), now = Date.now();
  if (!k || now > k.until) { if (k) knockers.delete(npcId); return null; }
  const spec = stageSpec(zoneId), o = spec && doorwaysOf(spec).find((x) => x.to === k.to);
  if (!o) return null;
  const L = roomLayout(spec, pieces), p = openingInside(L, o).at;
  // facing out through the doorway: the way into the room from it, turned round
  const face = o.wall === 'front' ? [0, -1] : o.wall === 'back' ? [0, 1] : o.wall === 'left' ? [-1, 0] : [1, 0];
  return { at: p.map((x) => +x.toFixed(2)), face, ...(now - k.at < KNOCK_HOLD_MS ? { clip: 'knock' } : {}) };
}
on('door.knock', ({ outside, inside, knockerId, waitMs }) => {
  if (!viewers.size) return;
  const now = Date.now();
  if (knockerId && outside) knockers.set(knockerId, { to: inside, at: now, until: now + Math.max(KNOCK_HOLD_MS, waitMs || 0) });
  // (the knock itself is heard through plugins/audio; the room outside is sent its people, the knocker at the door)
  const z = outside && mainOf(outside);
  if (z && viewersOf(z).size) sendPeople(z).catch(() => {});
  // and again once the rap's done, so they stand and wait rather than rapping on a loop till the next knock
  if (z) setTimeout(() => { if (viewersOf(z).size) sendPeople(z).catch(() => {}); }, KNOCK_HOLD_MS + 100).unref?.();
});

// Somebody a plugin has stood at a doorway (`room.npcStage` { by, i }: waiting for a lift, or riding one). `by` is the
// room the doorway leads to and `i` their place at it. On a landing they stand off to its two sides, so the way through
// and the call button stay clear, turned towards it, or at the button with `press`; in a car, which is one doorway and four corners, the back corners fill first and they
// face the doors.
const CAR_SPOTS = [[1.6, -0.6], [1.6, 0.6], [0.85, -0.68], [0.85, 0.68], [1.7, 0], [1.2, 0]];   // [in from the doors, along the wall], metres
function byDoorway(zoneId, pieces, by, i, press = false) {
  const spec = stageSpec(zoneId), ways = spec?.openings || [], car = isElevator(getZone(zoneId));
  const o = ways.find((x) => x.to === by && x.kind !== 'stair') || (car ? ways.find((x) => x.kind === 'shut') || ways[0] : null);
  if (!o || !['front', 'back', 'left', 'right'].includes(o.wall)) return null;
  const L = roomLayout(spec, pieces), c = (o.a + o.b) / 2, half = (o.b - o.a) / 2;
  const [base, inn, along] = o.wall === 'front' ? [[c, 0], [0, 1], [1, 0]] : o.wall === 'back' ? [[c, L.d], [0, -1], [1, 0]]
    : o.wall === 'left' ? [[-L.w / 2, c], [1, 0], [0, 1]] : [[L.w / 2, c], [-1, 0], [0, 1]];
  const call = !car && o.lift ? liftCallAt(L, o) : null, side = call ? Math.sign(call.a - c) || 1 : 0;
  const n = Math.floor(i / 2), sg = call ? (i % 2 ? side : -side) : i % 2 ? 1 : -1;
  const [deep, off] = car ? CAR_SPOTS[i % CAR_SPOTS.length] : press && call ? [0.5, call.a - c] : [0.8 + 0.22 * (n % 2), sg * (half + (sg === side ? 0.85 : 0.4) + 0.65 * n)];
  const want = [base[0] + inn[0] * deep + along[0] * off, base[1] + inn[1] * deep + along[1] * off];
  const at = car ? want : roomNearFree(L, want[0], want[1], 1.4) || want;
  if (press && call) return { at: at.map((x) => +x.toFixed(2)), face: [-inn[0], -inn[1]] };
  const turn = car ? [0, 0] : [base[0] - at[0], base[1] - at[1]], reach = Math.hypot(...turn) || 1;
  return { at: at.map((x) => +x.toFixed(2)), face: [-inn[0] + 0.6 * turn[0] / reach, -inn[1] + 0.6 * turn[1] / reach].map((x) => +x.toFixed(2)) };
}
function stagedAt(s, zoneId, pieces) {
  if (!s?.by) return s;
  const { by, i, press, ...rest } = s, at = byDoorway(zoneId, pieces, by, i || 0, !!press);
  return at ? { ...rest, ...at } : null;
}

// A player mid-set on a press bench (plugins/weightbench: posture 'working_out' on the `lift` station, sittingOn the
// bench's name): the bench as laid out, or null.
function pressOf(pl, pieces) {
  if (pl.posture !== 'working_out' || pl.workoutState?.station !== 'lift') return null;
  return pieces.find((q) => q.name === pl.sittingOn && q.form === 'pressbench') || null;
}
// The press benches somebody's pressing on in a room, by piece id: a player mid-set or a resident on the bench's job
// (npc-life.js 'press'). Their bar is in their hands, so the bench is sent with its hooks empty (`racked: false`).
function pressingIn(zoneId, pieces) {
  const ids = new Set();
  for (const pl of getZonePlayers(zoneId)) { const q = pressOf(pl, pieces); if (q) ids.add(q.id); }
  for (const l of life.lives.values()) if (l.main === zoneId && l.kind === 'press' && l.on != null && !l.route) ids.add(l.on);
  return ids;
}
const pressSeen = new Map();
// Who one viewer sees of a room's people: in a room where everybody is alone (`flags.room.alone`, the In Between)
// that's the NPCs and themselves, never another player.
function seenBy(zoneId, people, viewerId) {
  return aloneIn(zoneId) ? people.filter((p) => p.npc || p.id === viewerId) : people;
}
function peopleIn(zoneId, pieces) {
  // how the room feels (client/shared/comfort.js): everybody in it idles and dresses by it
  const feel = feelOf(getZoneTemperature(zoneId));
  const byName = new Map(), posts = polePostsOf(pieces, specOf(zoneId));
  // a club's night (club-rota.js): through an interval nobody's on a pole and the house lights are up; after it
  // the dancers on shift take the posts in turn, moved round one a set, so each has her go on the cherries.
  // A room with poles and no rota (nobody's club) hands them out first come, as it always has.
  const night = posts.length ? clubNightIn(zoneId) : null;
  const rota = night ? new Map(night.house ? [] : rotaPosts(getZoneNpcs(zoneId).filter((n) => !(n.onFurniture || n.sittingOn) && dancing(n, zoneId)).map((n) => n.id), posts, night.set).map((r) => [r.id, r.post])) : null;
  const postFor = (n) => (rota ? rota.get(n.id) || null : posts.shift());
  // through an interval the club's dancers wait backstage, each her own place along it: the ones coming on and the
  // ones whose shift has just ended and haven't gone yet alike (an interval starts as one shift hands to the next)
  const crew = night?.house ? new Set(clubDancers(zoneId).map((n) => n.id)) : null;
  const resting = crew ? getZoneNpcs(zoneId).filter((n) => crew.has(n.id) && !(n.onFurniture || n.sittingOn)).map((n) => n.id) : [];
  for (const p of pieces) if (!byName.has(p.name)) byName.set(p.name, p.id);
  const out = [], annex = annexOf(zoneId);
  // the room's escort (below) is drawn as its escort, even when the NPC has come into the room with you
  const esc = specOf(zoneId) && getZone(zoneId)?.flags?.room?.escort;
  const isEscort = (n) => !!esc?.npc && (n.id === esc.npc || n.instance_of === esc.npc);
  for (const [id, inside] of [[zoneId, false], ...(annex ? [[annex.id, true]] : [])]) {
    const mark = inside ? { annex: true } : {};
    for (const pl of getZonePlayers(id)) {
      const w = where.get(pl.id);
      // what they're doing with their hands, as acts.js has it
      const a = acts.of(pl.id);
      // on a press bench mid-set (plugins/weightbench `lift`): lying on it, pressing, with the bench's own plates
      const press = pressOf(pl, pieces);
      // scavenging (plugins/scavenging): stood, with the clip told: a shovel digs, bare hands go through it on one knee
      // and any other work done stood or knelt says its own clip (`_doing`, set by the plugin that has them at it)
      const scav = press ? null : pl.posture === 'scavenging' ? { clip: pl.scavengeState?.tool ? 'dig' : 'scavenge' } : pl._doing?.clip && !pl.sittingOn ? { clip: pl._doing.clip } : null;
      out.push({ id: pl.id, name: pl.handle || pl.name, posture: press ? 'lying' : scav ? 'standing' : pl.posture || 'standing', on: press ? press.id : pl.sittingOn ? byName.get(pl.sittingOn) || null : null, ...(press ? { clip: 'liePress', ...(press.dress === 'concrete' ? { bar: 'concrete' } : {}) } : {}), ...(scav || {}), sex: pl.biological_sex, look: lookOfPlayer(pl), worn: pl._wornLook || [], ...restMark(pl, id), ...mark,
        ...(w && w.zone === zoneId ? { at: w.at, yaw: w.yaw, seat: w.seat } : {}), ...(a ? { act: a.act, hold: a.hold, beat: a.beat } : {}) });
    }
    let walls = null;   // the room with its doorways and stairwells in, for a hook that walks somebody across it
    for (const n of getZoneNpcs(id)) {
      // an animal (a pet: plugins/pets) is drawn as itself by beastsIn, not as a person
      if (npcBeastOf(n) || isEscort(n)) continue;
      // a plugin that has them doing something of its own here says where (`room.npcStage`, sync): the ice crew at a
      // break (plugins/stands crew.js), friends at a party (plugins/outings scenes.js). `hide` leaves them out; anything else is laid over what's worked out below
      // (`by` a doorway, `i` along it: byDoorway works the spot out)
      const staged = stagedAt(gatherHookSync('room.npcStage', n, id, pieces, specOf(zoneId), () => (walls ||= stageSpec(zoneId)))[0] || null, id, pieces);
      if (staged?.hide) continue;
      const on = n.onFurniture || n.sittingOn;
      // a dancer on shift takes the next free pole, and with none left works the floor
      const dancer = !inside && !on && dancing(n, id), post = dancer ? postFor(n) : null;
      // (a plugin that seats them on a piece, or walks them a route, places them itself: a spot behind their post as
      // well stood the ice crew up inside the stool they were sat on)
      const placed = !!(staged?.on || staged?.at);
      const desk = !inside && !on && !post && !placed ? deskPostOf(n, id, pieces) : null;
      // somebody who stands in one place in their room (`flags.stand`: { at: [u, v], face: [u, v] }, the In Between's attendant)
      const stand = !inside && !on && Array.isArray(n.flags?.stand?.at) && (!n.flags.stand.zone || n.flags.stand.zone === id) ? { at: n.flags.stand.at, face: n.flags.stand.face || [0, 1] } : null;
      const back = !inside && !on && resting.includes(n.id) ? backstageOf(pieces, resting.indexOf(n.id), resting.length) : null;
      const st = placed ? null : knockPost(n.id, id, pieces) || (post ? { at: post.at, face: post.face, lift: post.lift } : back || desk || stand || life.stageOf(n, zoneId));
      // an NPC's order, when it has one, so the client can dress them as it dresses (gl/room-people.js);
      // the room already shows who they are by name, so this tells a viewer nothing the tag doesn't
      const order = typeof n.faction === 'string' && n.faction.startsWith('ideology_') ? n.faction : undefined;
      // asleep or out cold, as the room text tags them, laid somewhere; and what they idle at
      const asleep = asleepOf(n), ko = !asleep && !!n._ai?.dosedOut, dressed = dressedAs(n, zoneId, asleep, feel);
      const lay = (asleep || ko || n.posture === 'lying') && !on && !st ? restingOn(pieces, inside, new Set(out.map((o) => o.on).filter(Boolean))) : null;
      // a dancer half undressed or more (plugins/strippers peels her as the tips come in) dances hotter
      const worn = wornLayers(n) || [], layers = worn.length;
      const peel = dancer && layers ? Math.max(0, Math.min(layers, n._clothingPeeled || 0)) / layers : 0;
      // anybody with garments off (plugins/strippers, consort, the MIS strip): which, outermost first, and how many, so
      // the figure takes each off in the hands (client/shared/undress.js). Names only, already said in the room's text.
      const offN = layers ? Math.min(layers, n._forcedNude ? layers : n._clothingPeeled || 0) : 0;
      const undress = offN > 0 ? { layers: worn.map(String), off: offN } : null;
      const hot = peel >= 0.5 ? 'Hot' : '';
      // somebody at their post behind a bar or a counter still idles at their work there
      // (through the interval she's on her break: no floor work, and no Tip on her card)
      const onBreak = dancer && !!night?.house;
      const manner = post ? 'pole' + hot : dancer && !onBreak && !asleep && !ko ? 'floor' + (hot || 'work') : (st && st !== desk) || asleep || ko ? null : mannerOf(n);
      // the mood their face shows (server/engine/npc-mood.js, client/shared/expressions.js)
      const mood = npcMoodOf(n);
      // who may touch them with the mouse, and whether somebody is now (`room.npcTouch`, sync: plugins/consort life.js)
      const touch = gatherHookSync('room.npcTouch', n)[0] || null;
      // their sex and any settled look, which the close-up figure draws them by (gl/room-people.js)
      out.push({ id: n.id, name: n.name, npc: true, posture: n.posture || 'standing', on: on ? byName.get(on) || null : null, sex: n.sex, ...(n.flags?.accent ? { accent: n.flags.accent } : {}), ...(dressed.figure ? { figure: dressed.figure } : {}), ...(dressed.wear ? { wear: dressed.wear } : {}), ...(undress ? { undress } : {}), ...(feel ? { feel } : {}), ...mark, ...(order ? { order } : {}),
        ...(asleep ? { asleep: true } : {}), ...(ko ? { out: true } : {}), ...(manner ? { manner } : {}), ...(mood ? { mood } : {}), ...(touch || {}), ...(lay || {}), ...(st || {}),
          // a dancer on shift takes tips (the Stage puts a Tip button on her card), and how much she has off
          ...(st?.clip === 'liePress' && st.on && pieces.find((q) => q.id === st.on)?.dress === 'concrete' ? { bar: 'concrete' } : {}),
          ...(dancer && !onBreak && n.flags?.stripper ? { tip: true, ...(peel ? { peel: Math.round(peel * 100) / 100 } : {}), ...(post ? { stage: post.piece } : {}) } : {}), ...(staged ? { ...staged, manner: staged.manner } : {}) });
    }
  }
  // somebody who follows you through a run of rooms (`flags.room.escort`: { npc, at, face }, the In Between's attendant
  // walking you on): drawn standing here as himself, though the NPC stays in his own room. The client prints him into
  // being as you come in (freelook-view.js owReprint). Where he stands is the escort's `at`, whether or not the NPC
  // has come in too (plugins/prologue walks the player's own copy of the attendant along, so the verbs find him).
  const en = esc?.npc && (getZoneNpcs(zoneId).find(isEscort) || getNpc(esc.npc));
  if (en && Array.isArray(esc.at) && !out.some((o) => o.id === en.id)) {
    const dressed = dressedAs(en, zoneId, false, feel);
    out.push({ id: en.id, name: en.name, npc: true, escort: true, posture: 'standing', on: null, sex: en.sex, ...(dressed.figure ? { figure: dressed.figure } : {}), ...(dressed.wear ? { wear: dressed.wear } : {}), at: esc.at, face: esc.face || [0, 1], ...(esc.near ? { near: +esc.near } : {}) });
  }
  // who's at a card table (plugins/gametable `room.tablePeople`): somebody in the room already goes onto their chair,
  // and a gambler seated from elsewhere, or a hired dealer, is added. Only pieces this room lays out.
  const ids = new Set(pieces.map((p) => p.id));
  for (const t0 of gatherHookSync('room.tablePeople', zoneId).flat()) {
    if (!t0 || (t0.on && !ids.has(t0.on)) || (t0.dealerAt && !ids.has(t0.dealerAt))) continue;
    // just come in at the door: walked from it to their place, and put there once the walk is over
    const w = t0.entered ? walkIn(zoneId, pieces, t0) : null, { entered: _e, ...t1 } = t0;
    const t = w ? { id: t1.id, name: t1.name, npc: t1.npc, sex: t1.sex, posture: 'standing', ...w } : t1;
    const have = out.find((o) => o.id === t.id);
    if (have && w) { Object.assign(have, { posture: 'standing', on: null, ...w }); delete have.manner; continue; }
    if (have) { Object.assign(have, t.on ? { posture: 'sitting', on: t.on } : { dealerAt: t.dealerAt }); delete have.at; delete have.manner; continue; }
    out.push({ ...t, ...(feel ? { feel } : {}) });
  }
  return clubFloor(out, pieces);
}
// A dancer and her crowd (plugins/strippers calls tipped()): whoever handed her a note in the last few seconds holds
// it out and she comes down for it, turned to them; and everybody else in the room who isn't working keeps an eye on
// the nearest dancer, an NPC among them idling as a punter does (actor3d.js ACTOR_IDLES.punter). RAM only.
const TIP_GIVE_MS = 2600;
// Where on her stage a dancer comes to for a tip: the point on its top nearest whoever gave it, RAIL_IN inside its edge
// (a round stage by its radius, any other by its box), at the stage's own height. Null off a stage.
const RAIL_IN = 0.35;
function railSpot(pieces, d, by) {
  const p = d.stage && pieces?.find((q) => q.id === d.stage);
  if (!p || !Array.isArray(p.spot?.at) || !Array.isArray(p.dims)) return null;
  const [w, dp] = p.dims, c = p.spot.at, [fu, fv] = facing(p.spot.turn || 0), su = -fv, sv = fu;
  const gu = by.at[0] - c[0], gv = by.at[1] - c[1];
  let x = gu * su + gv * sv, z = gu * fu + gv * fv;
  if (p.form === 'round' || Math.abs(w - dp) < 0.01) {
    const r = Math.hypot(x, z), R = Math.max(0, w / 2 - RAIL_IN);
    if (r > R && r > 0) { x *= R / r; z *= R / r; }
  } else {
    x = Math.max(-(w / 2 - RAIL_IN), Math.min(w / 2 - RAIL_IN, x));
    z = Math.max(-(dp / 2 - RAIL_IN), Math.min(dp / 2 - RAIL_IN, z));
  }
  return [+(c[0] + su * x + fu * z).toFixed(2), +(c[1] + sv * x + fv * z).toFixed(2)];
}
function clubFloor(out, pieces = null) {
  const now = Date.now(), dancers = out.filter((o) => o.tip && Array.isArray(o.at));
  if (!dancers.length) return out;
  for (const d of dancers) {
    const live = world.npcs.get(d.id), tip = live?._tipped, take = TIP_CLIPS[tip?.how] || TIP_CLIPS.hip;
    // who she's playing to (plugins/strippers `_fans`): her eyes on them, and once they've put enough on her, on the
    // floor she turns to them as well. `fav` goes to the client, which holds her eyes on that player's own eye.
    const fav = favouriteOf(live?._fans, now), fan = fav && out.find((o) => o.id === fav.id && !o.npc && Array.isArray(o.at));
    if (fan) {
      d.fav = { id: fav.id, k: +fav.k.toFixed(2) };
      d.watch = [fan.at[0], fan.at[1], +((fan.lift || 0) + (fan.posture === 'sitting' ? 1.2 : 1.6)).toFixed(2)];
      const du = fan.at[0] - d.at[0], dv = fan.at[1] - d.at[1], m = Math.hypot(du, dv);
      if (fav.k >= 0.35 && m > 0.1 && /^floor/.test(d.manner || '')) d.face = [+(du / m).toFixed(3), +(dv / m).toFixed(3)];
    }
    if (!tip || now - tip.at > take.dur * 1000) continue;
    Object.assign(d, { clip: take.clip, beat: tip.n, ...(tip.amount ? { tipAmt: tip.amount } : {}) });
    const by = out.find((o) => o.id === tip.by);
    if (by && Array.isArray(by.at)) {
      // off her pole and over to the edge of the stage nearest them, looking at them while she takes it
      const rail = railSpot(pieces, d, by);
      if (rail) { d.at = rail; delete d.manner; }
      d.tipBy = tip.by;
      d.watch = [by.at[0], by.at[1], +((by.lift || 0) + (by.posture === 'sitting' ? 1.2 : 1.6)).toFixed(2)];
      const du = by.at[0] - d.at[0], dv = by.at[1] - d.at[1], m = Math.hypot(du, dv);
      // notes thrown on the stage she bends over for with her back to whoever threw them
      const sg = tip.how === 'floor' ? -1 : 1;
      if (m > 0.1) d.face = [+(sg * du / m).toFixed(3), +(sg * dv / m).toFixed(3)];
    }
  }
  for (const o of out) {
    if (o.tip || o.annex || o.asleep || o.out) continue;
    const gave = o.npc ? world.npcs.get(o.id)?._tipGave : null;
    if (gave && now - gave.at < TIP_GIVE_MS) Object.assign(o, { clip: o.on ? 'sitTipOffer' : 'tipOffer', beat: gave.n });
    // somebody at work (behind the bar, on the door) watches the room, not the stage
    if (o.manner && o.manner !== 'punter') continue;
    if (o.npc && !o.clip && !o.manner) o.manner = 'punter';
    let best = null, bd = Infinity;
    for (const d of dancers) { const q = Array.isArray(o.at) ? Math.hypot(d.at[0] - o.at[0], d.at[1] - o.at[1]) : 0; if (q < bd) { bd = q; best = d; } }
    if (best) o.watch = [best.at[0], best.at[1], +((best.lift || 0) + 1.25).toFixed(2)];
  }
  return out;
}
// A tip just handed over (plugins/strippers): the dancer comes down for it and the giver holds it out, a player by
// their act and an NPC by a mark on them, and the room is sent again once she's back up so the clips end on time.
export function tipped(zoneId, dancer, giver, { how = 'hip', amount = 0 } = {}) {
  if (!dancer) return;
  const now = Date.now(), takeMs = (TIP_CLIPS[how] || TIP_CLIPS.hip).dur * 1000;
  dancer._tipped = { at: now, by: giver?.id, n: (dancer._tipped?.n || 0) + 1, how, amount };
  if (giver?.npc) giver.npc._tipGave = { at: now, n: (giver.npc._tipGave?.n || 0) + 1 };
  else if (giver?.id) acts.play(giver.id, 'tip', null, TIP_GIVE_MS);
  const z = mainOf(zoneId);
  if (!z || !watchersOf(z).size) return;
  sendPeople(z).catch(() => {});
  setTimeout(() => { if (watchersOf(z).size) sendPeople(z).catch(() => {}); }, takeMs + 150).unref?.();
}

// The animals in a room: an enemy whose content names a fauna model (flags.fauna, "kind/id") is drawn on the Stage's
// floor from the model GLASS draws it with (client gl/room-beasts.js). One without a model isn't drawn: there's
// nothing to draw it from, and a person-shaped stand-in for a hound would be a lie. Sync and RAM-only.
function beastsIn(zoneId) {
  const out = [], annex = annexOf(zoneId);
  for (const [id, inside] of [[zoneId, false], ...(annex ? [[annex.id, true]] : [])]) {
    for (const e of getZoneEnemies(id)) {
      const fauna = e.flags?.fauna;
      if (e._dead || typeof fauna !== 'string' || !fauna.includes('/')) continue;
      out.push({ id: e.instanceId, name: e.name, fauna, ...(inside ? { annex: true } : {}) });
    }
    // and an NPC that a plugin says is an animal (a pet), drawn from what it answers with
    for (const n of getZoneNpcs(id)) {
      const b = npcBeastOf(n);
      if (b) out.push({ ...b, ...(inside ? { annex: true } : {}) });
    }
  }
  return out;
}
// Whether an NPC is an animal the stage should draw as one: the first plugin to answer `roomstage.npcBeast` with
// { id, name, cat | fauna } owns it (plugins/pets for a pet). Sync, RAM-only; null for a person.
function npcBeastOf(n) {
  if (!n?.flags?.animal) return null;
  return gatherHookSync('roomstage.npcBeast', n)[0] || null;
}
const beastSig = (zoneId) => beastsIn(zoneId).map((b) => b.id).join('|');

function controls(player, zoneId) {
  return playerControlsApt(player, getApartment(zoneId)) || ownsZone(zoneId, player?.id);
}

// ── THE LOCKS ON A ROOM'S DOORWAYS (docs/proposals/room-hololock.md) ─────────────────────────────
// A doorway the Stage cuts is a hole, so a locked door was a hole you walked into for 1.8 s before it said no.
// For each doorway whose door carries a lock, this says what the Stage needs to draw the door and its hololock:
// whether it's locked, whether it would let this player walk through (`pass`, the move gate's own answer), whether
// they could unlock it (`yours`) and whether it can be hacked. It draws and offers; `unlock`, `lock` and `hack`
// are still the verbs that do it, and the move gate still refuses the step.
// ⚠ `pass` READS lockedOnLink, THE GATE'S DRAWN HALF, so a shop an NPC locked up still lets you walk out of it.
// ⚠ AUTH IS ASYNC (a keycard is an inventory read), so this runs when a room opens and when a lock changes, never
// on a tick. The sweep below compares `lockSig`, which is RAM.
// ⚠ ONE DOOR ON ONE SPOT. A building's street door is drawn by the street view, from both sides (glass/street-doors.js),
// whatever its kind: so its lock goes out as `glass`, which gives the room its reader and hologram and no leaves of its
// own. Only the glass pair was marked, so a steel, painted or vault street door had the room's leaves standing in it as
// well: Tunstall's, the Cherry Pit's, Voltage's, Eastern Marina's and four hangars' (2026-12-25). A front way that isn't
// the building's street door (a boatshed's quay door) has nothing drawn on it but the room's, and keeps them.
const streetLeaves = (zoneId, o) => {
  if (o.kind !== 'front') return false;
  streetDoorsNear(0, 0, -1);   // builds the list when the plans have changed; asks for none of it
  return doorList.some((d) => d.fid === o.to && d.bld.b.entry === zoneId);
};
const lockDoorOf = (zoneId, o) => doorOnLink(zoneId, o.dir, o.to) || (o.kind === 'front' ? frontDoorOf(getZone(o.to)) : null);
// ⚠ EVERY DOOR, NOT ONLY A LOCKED ONE, AND `open` IS THE DOOR'S OWN `is_open`. A door in the Stage is shut until
// somebody opens it (`open door <dir>`) and stays open until somebody closes it, so the client draws exactly what
// the door row says and never opens one because you walked up to it. A broken door (hp 0) is an open
// archway. Every other doorway between two rooms has a door row, and one without fails scripts/client/door-sight.mjs
// (scripts/content/fit-room-doors.mjs fits them). The street's glass doors and a lift's are automatic
// (`slide`) and aren't in this list. A lock on a flat nobody rents is vestigial, so that door reads unlocked.
// A closed shop's doorway is a hololock like any other (plugins/commerce shopdoor.js), with its hours on the card.
const shopShut = (o, door) => {
  const to = getZone(o.to), shop = to && door.lock_state === 'locked' && shopClosedFor(to);
  if (!shop || !shopEntranceLocks(to).includes(door)) return null;
  return { shop: true, owner: shopPlaceName(to) || to.name || '', hours: tradingHoursLine(shop) || '',
    reopens: shutOnPresenceOnly(shop) ? `${shop.name} isn't in yet.` : `Opens again ${reopensPhrase(shop)}.` };
};
// A DOORWAY A TICKET OPENS (plugins/stands, a ballpark's box): no door row and no lock to work, only somebody who checks
// tickets, so it had nothing across it and you were turned back in an open doorway. It goes as a lock like any other, a
// pair of leaves and a hologram, and what the hologram offers is the ticket (client/shared/room-locks.js `ticket`).
// `room.ticketDoor` is a sync gather, so it's RAM: { price, live, name, cmd, passes(player) }, or `inside` from the box.
const ticketDoorOf = (zoneId, o) => {
  const ticket = gatherHookSync('room.ticketDoor', zoneId, o.to)[0];
  return ticket ? { o, ticket, tag: null, door: { id: 'ticket:' + (ticket.inside ? zoneId : o.to), hp: 1, lock_state: 'locked', is_open: ticket.inside ? 1 : 0 } } : null;
};
const ticketLock = ({ o, ticket, door }, player) => {
  const pass = !!ticket.inside || (!!player && ticket.passes(player));
  return { to: o.to, dir: o.dir, door: door.id, open: pass, lock: true, locked: !pass, pass, yours: false, hack: false, noun: 'ticket door', owner: ticket.name,
    ...(ticket.inside ? {} : { shop: true, hours: ticket.live ? 'Ticket holders only' : 'No game on', ticket: { price: ticket.price, live: !!ticket.live, cmd: ticket.cmd } }) };
};
function lockedWays(zoneId, spec) {
  const out = [];
  for (const o of doorwaysOf(spec || {})) {
    // a glass street door is a lock like any other when it's a glass hololock (street-door.js 'glasslock'): its reader
    // and hologram stand by it inside (`glass` on the lock, so gl/room-lock.js draws no steel leaves over the glass)
    if (o.slide && !(o.kind === 'front' && o.door === 'glasslock')) continue;
    // ⚠ AN OPEN WALL (`whole`) OR THE WAY INTO THIS ROOM'S OWN WING HAS NO DOOR. The wing's exits are this room's
    // (world.js applyWings), so the kitchen's open wall east into a flat's hall looked up the kitchen's `east`, which is
    // now the bedroom door, and hung its hololock and steel leaves across the open L.
    if (o.whole || getZone(o.to)?.flags?.room?.wing_of === zoneId) continue;
    const door = lockDoorOf(zoneId, o);
    if (!door) { const t = ticketDoorOf(zoneId, o); if (t) out.push(t); }
    if (!door || !(door.hp > 0)) continue;
    const tag = doorGuardsOnlyUnownedApartment(door) ? null : getLockTagPublic(door);
    out.push({ o, door, tag, street: !!o.slide || streetLeaves(zoneId, o) });
  }
  // THE STAIRS DOOR (`flags.room.stairwell`): it isn't a doorway either, and it's shut with or without a lock, so only a
  // way with a real lock on it goes (the Embassy's cellar): the reader by the door, and its lines on the door's card
  for (const o of stairwellWaysOf(spec)) {
    const d = lockDoorOf(zoneId, o), tag = d && d.hp > 0 && !doorGuardsOnlyUnownedApartment(d) ? getLockTagPublic(d) : null;
    if (tag) out.push({ o, door: d, tag, stairs: true });
  }
  // THE EN-SUITE'S DOOR. It isn't one of the doorways (doorwaysOf leaves it out: it's the annex's own gap in the
  // back wall), but its door row is a lock like any other, a privacy bolt, so it's drawn and offered the same way.
  const A = spec?.annex, door = A && doorOnLink(zoneId, 'in', A.zone);
  if (door && door.hp > 0) out.push({ o: { kind: 'door', annex: true, dir: 'in', to: A.zone }, door, tag: getLockTagPublic(door) });
  // THE DOORS IN THIS ROOM'S WINGS (a flat's hall open onto its living room): nobody stands in a wing, so its front
  // door and bedroom door are worked, and drawn, from here (`wing` on each; room-stage.js draws them on the wing's own
  // layout). Their exits are this room's (world.js applyWings), so the verbs are typed from here as they are.
  for (const w of wingsOf(zoneId)) {
    for (const o of doorwaysOf(stageSpec(w) || {})) {
      if (o.slide || o.to === zoneId) continue;
      const d = lockDoorOf(w, o);
      if (!d || !(d.hp > 0)) continue;
      out.push({ o, door: d, tag: doorGuardsOnlyUnownedApartment(d) ? null : getLockTagPublic(d), wing: w });
    }
  }
  return out;
}
// whether a room's Stage carries locks at all: a building's rooms, and any flat with an en-suite
const hasLocks = (zoneId, spec) => !!buildingOfRoom(zoneId) || !!spec?.annex;
// WHOSE UNIT A DOOR IS (`owner` on a lock, lettered on its hologram): the flat past the doorway, or the one you're
// stood in. The resident NPC's name, the tenant's handle, or "Vacant"; a door on no flat has none. It's what the
// room text says inside (describeApartmentStatus). The residence table is cached, so this is RAM after the first.
const unitOf = (zoneId, o) => [o.to, zoneId].find((z) => isApartmentZone(getZone(z))) || null;
async function unitOwner(zoneId, o) {
  const unit = unitOf(zoneId, o);
  if (!unit) return null;
  return (await getNpcResidence(unit))?.npc_name || getApartment(unit)?.owner_handle || 'Vacant';
}
const lockSig = (zoneId, spec) => lockedWays(zoneId, spec).map(({ o, door, ticket }) => `${door.id}:${ticket ? !!ticket.live : door.lock_state}:${door.is_open ? 1 : 0}:${door._autoLockedInside || ''}:${getApartment(unitOf(zoneId, o))?.owner_id || ''}`).join('|');
// Whether its leaves stand open. A shop's row is open all day (`_openForTrade`) while its street door is shut till
// somebody uses it, as plugins/freelook doorsWithLocks has it: read raw, the hologram by a shut door said OPEN
const standsOpen = (door, street) => !!door.is_open && !(street && door._openForTrade);
async function locksOf(player, zoneId, spec) {
  return Promise.all(lockedWays(zoneId, spec).map(async (w) => {
    if (w.ticket) return ticketLock(w, player);
    const { o: way, door, tag, wing, street, stairs } = w;
    let o = way;
    // the en-suite's door is worked from whichever side you're on: from inside it's `out` to the flat
    const inside = !!o.annex && player.current_zone === o.to;
    if (inside) o = { ...o, dir: 'out', to: zoneId };
    const from = inside ? player.current_zone : zoneId;
    // a plugin that won't let this one person through says so (`room.barred`, sync): it's a shut door to them, whatever it is to anybody else
    const no = player ? gatherHookSync('room.barred', from, o.to, player)[0] : null;
    if (no) return { to: o.to, dir: o.dir, door: door.id, open: false, ...(stairs ? { stairs: true } : {}), ...(o.annex ? { annex: true, inside } : {}), ...(wing ? { wing } : {}), ...(no.name ? { owner: no.name } : {}), lock: true, noun: 'door', locked: true, yours: false, pass: false, hack: false };
    const open = standsOpen(door, street), owner = o.annex ? null : await unitOwner(zoneId, o), base = { to: o.to, dir: o.dir, door: door.id, open, ...(street ? { glass: true } : {}), ...(stairs ? { stairs: true } : {}), ...(owner ? { owner } : {}), ...(o.annex ? { annex: true, inside } : {}), ...(wing ? { wing } : {}) };
    if (!tag) return { ...base, lock: false, locked: false, yours: false, pass: true, hack: false };
    const locked = door.lock_state === 'locked';
    const auth = await checkLockAuth(tag, door, player), staff = ['admin', 'dev'].includes(player.role);
    const shut = locked && !!lockedOnLink(player, getZone(from), o.dir, getZone(o.to));
    // staff at a lock that doesn't know them: the card offers Override and won't let them push through, so opening
    // somebody's flat goes through `unlock` and plays the override on the hologram
    const over = locked && staff && !auth;
    return { ...base, ...shopShut(o, door), lock: true, noun: lockNoun(tag), locked, yours: auth || staff, ...(over ? { staff: true } : {}),
      pass: !over && (!shut || (auth && lockTypePassesWhileLocked(tag.type))), hack: lockCanHack(tag) };
  }));
}
// THE DOORS OF THE ROOMS ROUND YOURS (`near_doors` on room_view, then `room_near`): { zone: [locks] } for every room up to
// NEAR_HOPS doorways or flights away, so a door down the hall is a door before you're in the room it belongs to. With
// only the room you're in sent, every other doorway you could see was an empty hole, and its door appeared as you walked
// in (2026-12-16). Each door once, from the side nearer you. How it stands and nothing about you: `pass` and `yours` need
// an inventory read, and nobody's at it yet. RAM only.
const NEAR_HOPS = 2, NEAR_DOORS = 28;
const plainLock = (zoneId, w) => {
  if (w.ticket) return ticketLock(w, null);
  const { o, door, tag, wing, street, stairs } = w;
  const at = { to: o.to, dir: o.dir, ...(street ? { glass: true } : {}), ...(stairs ? { stairs: true } : {}), ...(o.annex ? { annex: true } : {}), ...(wing ? { wing } : {}), yours: false };
  const locked = !!tag && door.lock_state === 'locked';
  return { ...at, door: door.id, open: standsOpen(door, street), lock: !!tag, locked, pass: !locked, hack: !!tag && lockCanHack(tag), ...(tag ? { noun: lockNoun(tag) } : {}), ...shopShut(o, door) };
};
function nearWays(zoneId) {
  const had = new Set(lockedWays(zoneId, stageSpec(zoneId)).map((w) => w.door?.id)), seen = new Set([zoneId]), out = [];
  let edge = [zoneId];
  for (let hop = 0; hop < NEAR_HOPS && edge.length; hop++) {
    const next = [];
    for (const z of edge) for (const t of nextDoor(z)) {
      const m = mainOf(t);
      if (seen.has(m)) continue;
      seen.add(m); next.push(m);
      const spec = stageSpec(m);
      for (const w of spec ? lockedWays(m, spec) : []) {
        if (had.has(w.door.id)) continue;
        had.add(w.door.id);
        out.push({ zone: m, way: w });
        if (out.length >= NEAR_DOORS) return out;
      }
    }
    edge = next;
  }
  return out;
}
const nearSig = (zoneId) => nearWays(zoneId).map(({ zone, way: { o, door } }) => `${zone}>${o.to}:${door.id}:${door.lock_state}:${door.is_open ? 1 : 0}`).join('|');
const nearSeen = new Map();   // zoneId -> the last nearSig its viewers were sent
async function nearDoors(zoneId) {
  const out = {};
  for (const { zone, way } of nearWays(zoneId)) {
    const owner = way.o.annex ? null : await unitOwner(zone, way.o);
    (out[zone] ||= []).push({ ...plainLock(zone, way), ...(owner ? { owner } : {}) });
  }
  return out;
}
async function nearSweep() {
  for (const z of [...nearSeen.keys()]) if (!viewers.has(z)) nearSeen.delete(z);
  for (const [zoneId, set] of viewers) {
    if (!set.size || !buildingOfRoom(zoneId)) continue;
    const sig = nearSig(zoneId);
    if (sig === (nearSeen.get(zoneId) ?? '')) continue;
    nearSeen.set(zoneId, sig);
    const near = await nearDoors(zoneId);
    for (const id of viewersOf(zoneId)) sendToPlayer(id, { type: 'room_near', zone: zoneId, near });
  }
}
// a building's rooms with how the doors in them stand, for whoever sees in from the street (plugins/freelook interiorsFor)
export const withDoors = (b) => ({ ...b, rooms: b.rooms.map((r) => {
  const doors = r.stop || !hasLocks(r.zone, r.spec) ? [] : lockedWays(r.zone, r.spec).map((w) => plainLock(r.zone, w));
  return doors.length ? { ...r, doors } : r;
}) });
// zoneId -> the last lockSig its viewers were sent
const lockSeen = new Map();
async function sendLocks(zoneId, override = null, fx = null) {
  const set = viewersOf(zoneId);
  if (!set.size) return;
  const spec = stageSpec(zoneId);
  lockSeen.set(zoneId, lockSig(zoneId, spec));
  for (const id of set) { const p = getLivePlayer(id); if (p) sendToPlayer(id, { type: 'room_locks', zone: zoneId, locks: await locksOf(p, zoneId, spec), ...(override ? { override } : {}), ...(fx ? { fx } : {}) }); }
}
// A lock somebody worked by hand is sent at once; the sweep catches the rest (an NPC locking up, closing time, a
// rent lapsing), which write `lock_state` with no event. With no room open it's one Map.size.
const lockTouched = (door, override = false, fx = null) => {
  if (!door || !viewers.size) return;
  for (const z of new Set([door.zone_id, door.target_zone, ...exitTargets(getZone(door.zone_id), door.exit_dir)].filter(Boolean).map((z) => wingOf(z) || mainOf(z)))) sendLocks(z, override ? door.id : null, fx).catch(() => {});
  nearSweep().catch(() => {});
};
// (every cue: a door opened or shut by hand, and one somebody walked through, which the engine opens for the
// step and shuts behind them)
// `override`: staff opened a lock that wasn't theirs to open, which the hologram plays as an override
// `npcPass`: a resident keyed through their own locked door with a player watching; the lock's state never
// changed, so the card is told to play it (`fx`)
on('door.sfx', ({ door, override, npcPass, cue }) => lockTouched(door, !!override, npcPass ? { door: door.id, cue } : null));
on('hololock.breached', ({ door }) => lockTouched(door));
// a ticket bought at the door it opens (plugins/stands)
on('room.ticketed', ({ zoneId }) => { if (viewers.has(zoneId)) sendLocks(zoneId).catch(() => {}); });
export function lockSweep() {
  for (const z of [...lockSeen.keys()]) if (!viewers.has(z)) lockSeen.delete(z);
  for (const [zoneId, set] of viewers) {
    if (!set.size || !hasLocks(zoneId, stageSpec(zoneId))) continue;
    if (lockSig(zoneId, stageSpec(zoneId)) !== (lockSeen.get(zoneId) ?? '')) sendLocks(zoneId).catch(() => {});
  }
  nearSweep().catch(() => {});
}
schedule('5s', () => { if (viewers.size) lockSweep(); });
// An enemy coming in, leaving or dying has no event of its own (ai-behaviour.js moves it, combat.js kills it), so
// the rooms somebody has open are compared against what was last sent. RAM only, and nothing runs with nobody looking.
const beastSeen = new Map();
// a pet's beat (plugins/pets: greeting somebody at the door, being stroked) goes out at once, not on the next sweep
on('pet.beat', ({ zoneId }) => {
  const z = zoneId && mainOf(zoneId);
  if (z && watchersOf(z).size) sendPeople(z).catch(() => {});
});
schedule('2s', () => {
  if (!viewers.size) return;
  for (const zoneId of viewers.keys()) {
    if (beastSig(zoneId) !== (beastSeen.get(zoneId) ?? '')) { beastSeen.set(zoneId, beastSig(zoneId)); sendPeople(zoneId).catch(() => {}); }
  }
  for (const z of beastSeen.keys()) if (!viewers.has(z)) beastSeen.delete(z);
});

// Whether a room's set is on: a resident watching it (npc-life.js), or a venue's sets (`flags.tv_public`: a concourse's,
// a bar's), which are on whenever anybody's in the room to see them
const setOn = (zoneId) => life.tvOf(zoneId) || getZoneFurniture(zoneId).some((f) => f.flags?.tv_public === true)
  || gatherHookSync('room.tvOn', zoneId).some(Boolean); // a patron put the lounge's set on (plugins/patrons)
async function viewPayload(player, zoneId, spec, { stamp = true, locks = true } = {}) {
  const zone = getZone(zoneId);
  // a room in a building carries its doorways, which the client cuts and walks through, and the rooms
  // past them, furnished and with whoever's in them, which it draws through the doorways
  const bld = buildingOfRoom(zoneId);
  let building = null;
  // a lift car is open on the floor it stands at for this rider (plugins/elevator), and carries its
  // panel: every floor it really stops at, the lowest first, and which one it's at
  const lift = bld?.plan.lifts?.[zoneId] ? liftOf(player, zoneId) : null;
  if (bld) {
    ({ spec, building } = buildingView(bld, zoneId, spec, { specOf, nameOf: (id) => getZone(id)?.name || '', parked: lift?.parked || null }));
    // (the rooms next door go as their specs alone: their pieces, people, lift panels, power and locks were for the
    // Room Stage to draw past the doorways, and GLASS has every room of the building already, 2026-12-08)
  }
  const pieces = await roomPieces(zoneId, spec, { stamp });
  // the locks on its doorways (locksOf); a room sent ahead goes without, since nobody's at its doors yet
  const lockable = locks && (bld || spec?.annex);
  const ways = lockable ? await locksOf(player, zoneId, spec) : [];
  if (lockable) lockSeen.set(zoneId, lockSig(zoneId, spec));
  const near = lockable && bld ? await nearDoors(zoneId) : {};
  if (lockable && bld) nearSeen.set(zoneId, nearSig(zoneId));
  return { type: 'room_view', zone: zoneId, here: player.current_zone, name: zone?.name || '', spec, ...(zone?.flags?.floor ? { ground: zone.flags.floor } : {}), ...(building ? { building } : {}), ...(lift ? { lift: { floors: lift.floors, at: lift.at, ...(lift.parked ? { parked: lift.parked } : {}), ...(lift.brand ? { brand: lift.brand } : {}), ...(lift.skin ? { skin: lift.skin } : {}) } } : {}), mine: !!(controls(player, zoneId) || staffMoves(player)), ...(adminHere(player) ? { admin: true } : {}), you: player.id,
    pieces, people: seenBy(zoneId, peopleIn(zoneId, pieces), player.id), beasts: beastsIn(zoneId), tv: setOn(zoneId), ...(ways.length ? { locks: ways } : {}), ...(Object.keys(near).length ? { near_doors: near } : {}),
    // whether the mains are on (powerOf); the switch by the door is the viewer's own, kept per room on the client
    power: powerOf(zoneId),
    // a club's house lights (clubOf): up through the interval between dancers
    ...(clubOf(zoneId) ? { club: clubOf(zoneId) } : {}),
    // what's over the glass (glassOf): a control panel's shutters and the scene on them (plugins/envcontrol)
    ...(glassOf(zoneId) ? { glass: glassOf(zoneId) } : {}),
    // and over the rest of the flat's glass, which GLASS draws too (glassFlatOf)
    ...(glassFlatOf(zoneId) ? { glassFlat: glassFlatOf(zoneId) } : {}),
    // water that moves (plumbingOf): a running shower, a toilet's bowl, a stream into it (plugins/bodily)
    plumbing: plumbingOf(zoneId),
    // what stands on a depot shed's lift, and this viewer's trucks to call up (plugins/trucking hoist.js)
    ...(vehiclesOf(zoneId, player) ? { vehicles: vehiclesOf(zoneId, player) } : {}),
    // and what's on the roof pad this room looks out on (standInSight), to look at and nothing more
    ...(sightOf(zoneId) ? { stand_by: sightOf(zoneId) } : {}),
    // what a plugin has for this viewer in this room (`room.viewer`, sync): the tickets you hold, at a seat door (plugins/stands)
    ...Object.assign({}, ...gatherHookSync('room.viewer', zoneId, player)),
    // what's sprayed on its walls (plugins/graffiti `room.tags`), drawn on the plaster
    ...(tagsOf(zoneId).length ? { tags: tagsOf(zoneId) } : {}),
    // paper on its walls that hangs as a run (plugins/posters `room.sheets`), joined once the run's whole
    ...(sheetsOf(zoneId).length ? { sheets: sheetsOf(zoneId) } : {}),
    ...(messOf(zoneId).length ? { mess: messOf(zoneId) } : {}),
    // as the keypad's advert goes (plugins/concealment): an owned room's is the owner's business
    keypad: pieces.some((p) => p.keypad) && (!zoneOwnerId(zoneId) || String(zoneOwnerId(zoneId)) === String(player.id)) };
}

// The rooms past the next doorway were sent ahead (`room_ahead`) for the Room Stage to build in advance; GLASS loads
// the building's rooms itself (buildingRoomsNear), so nothing is sent ahead any more (2026-12-08).

// A lift car's panel for one rider: its floors and where it's parked (plugins/elevator/floors.js).
function liftOf(player, zoneId) {
  const at = player?._elevatorAt;
  return panelOf(zoneId, at && at.car === zoneId && at.zone !== zoneId ? at.zone : null);
}
// the same at one of its landings (`parked`, null the ground floor), for nobody in particular: a car seen from outside it
function panelOf(zoneId, parked) {
  const car = getZone(zoneId), here = parked ? floorsOf(car).find((f) => f.zone === parked) : null;
  const floors = floorsOf(car).map((f) => ({ n: f.n, label: f.label })).sort((a, b) => a.n - b.n);
  // the building's name for the plate over the panel (`flags.building_name` on the car), if it has one
  const brand = typeof car?.flags?.building_name === 'string' ? car.flags.building_name : '';
  // the panel's own look (`flags.lift_panel` on the car, a skin in room-lift.css), else the default hologram
  const skin = typeof car?.flags?.lift_panel === 'string' ? car.flags.lift_panel : '';
  return { floors, parked, at: here ? here.n : GROUND_FLOOR, ...(brand ? { brand } : {}), ...(skin ? { skin } : {}) };
}

const viewersOf = (zoneId) => viewers.get(zoneId) || new Set();
function dropViewer(playerId, zoneId) {
  const set = viewers.get(zoneId);
  if (!set) return;
  set.delete(playerId);
  if (!set.size) viewers.delete(zoneId);
}

// Another plugin changed how somebody in a room looks or what they're at (plugins/strippers, a dancer peeling or
// dressing): send the room's people again to whoever has it open. Nothing is sent when nobody has.
export function peopleChanged(zoneId) { sendPeople(zoneId).catch(() => {}); }
// WHO'S JUST WALKED OUT OR IN, by an exit (a player's step, an NPC's `npc.moved`): `gone` and `came` ride with the
// room's people for a few seconds, so the client walks a leaver to the doorway they took and through it, the door
// opening for them and shutting behind, and walks somebody in from the doorway they came by. Without it they
// were dropped from one room and dropped into the next. A jump (a teleport, a death, logging out) isn't noted, so
// they still just go. RAM only, and only for a room somebody can see.
const MOVE_MS = 4_000;
const moves = new Map();   // main zone -> Map(id -> { gone: to } | { came: from }, with t)
function noteMove(id, from, to) {
  const a = from && mainOf(from), b = to && mainOf(to), t = Date.now();
  if (!id || !a || !b || a === b) return false;
  const put = (z, rec) => {
    if (!watchersOf(z).size) return;
    let m = moves.get(z);
    if (!m) moves.set(z, (m = new Map()));
    m.set(id, { ...rec, t });
    for (const [k, r] of m) if (t - r.t > MOVE_MS) m.delete(k);
  };
  put(a, { gone: to });
  put(b, { came: from });
  return true;
}
function movesOf(zoneId) {
  const m = moves.get(zoneId);
  if (!m) return null;
  const now = Date.now(), gone = [], came = [];
  for (const [id, r] of m) {
    if (now - r.t > MOVE_MS) m.delete(id);
    else if (r.gone) gone.push({ id, to: r.gone });
    else came.push({ id, from: r.came });
  }
  if (!m.size) moves.delete(zoneId);
  return gone.length || came.length ? { gone, came } : null;
}
// whether somebody went from one zone to the other by an exit, and didn't jump
const walkedBy = (from, to) => !!from && !!to && allExits(getZone(from)).some((e) => e.target === to);
// A plugin moved somebody in a room without moving them between zones (plugins/stands crew.js: the ice crew
// climbing onto the machine): its people again, to whoever has it open
on('room.peopleChanged', ({ zoneId }) => {
  const z = zoneId && mainOf(zoneId);
  if (z && watchersOf(z).size) sendPeople(z).catch(() => {});
});
on('npc.moved', ({ npc, from, to }) => {
  if (!viewers.size || !npc?.id || !noteMove(npc.id, from, to)) return;
  for (const z of new Set([from, to].map(mainOf))) if (watchersOf(z).size) sendPeople(z).catch(() => {});
});

// Who's in the room, to everybody with it open, and to anybody next door to it (they see in).
// `only`: send to that one viewer (somebody who's just come to see into the room), not everybody watching it.
async function sendPeople(zoneId, only = null) {
  const set = only ? new Set([only]) : watchersOf(zoneId);
  if (!set.size) return;
  const spec = stageSpec(zoneId);
  if (!spec) return;
  const pieces = await roomPieces(zoneId, spec), people = peopleIn(zoneId, pieces);
  const beasts = beastsIn(zoneId), moved = movesOf(zoneId), club = clubOf(zoneId);
  // a bar lifted off its hooks or put back: the bench is sent again
  const pk = [...pressingIn(zoneId, pieces)].sort().join('|');
  if ((pressSeen.get(zoneId) || '') !== pk) { pressSeen.set(zoneId, pk); emit('furniture.changed', { zoneId }); }
  beastSeen.set(zoneId, beasts.map((b) => b.id).join('|'));
  for (const id of set) sendToPlayer(id, { type: 'room_people', zone: zoneId, people: seenBy(zoneId, people, id), beasts, tv: setOn(zoneId), ...(club ? { club } : {}), ...(moved || {}) });
}

// Which seats and pieces somebody's already on, so a resident doesn't sit on them.
function busy(zoneId, pieces) {
  const seats = new Set(), held = new Set();
  for (const p of peopleIn(zoneId, pieces)) { if (Number.isInteger(p.seat)) seats.add(p.seat); else if (p.on) held.add(p.on); }
  for (const l of life.lives.values()) if (l.main === zoneId && Number.isInteger(l.job?.seat)) seats.add(l.job.seat);
  return { seats, pieces: held };
}
// Residents going about their flat while it's open (npc-life.js).
const watching = new Set();
const tvOn = (zoneId) => [...viewersOf(zoneId)].some((id) => watching.has(id));
// (residents walk round the room as its Stage lays it out, doorways and all)
const life = createNpcLife({ viewers, annexOf, mainOf, specOf: stageSpec, roomPieces, sendPeople, busy, tvOn, feelOf: (zoneId) => feelOf(getZoneTemperature(zoneId)), whereOf: (id) => where.get(id) || null });
// a player's act changed: the room they're in, if anybody has it open
// a MORPHEX change shows on the body at once, to everyone with the room open (client/shared/player-figure.js)
on('appearance.changed', ({ actor }) => { const z = actor?.current_zone && mainOf(actor.current_zone); if (z && watchersOf(z).size) sendPeople(z).catch(() => {}); });
// and so does what they put on or take off (inventory.js recomputeEquipped), a helmet on the head the moment it's equipped
on('worn.changed', ({ actor }) => { const z = actor?.current_zone && mainOf(actor.current_zone); if (z && watchersOf(z).size) sendPeople(z).catch(() => {}); });
const acts = createActs({ changed: (playerId) => { const z = getLivePlayer(playerId)?.current_zone; if (z && watchersOf(mainOf(z)).size) sendPeople(mainOf(z)).catch(() => {}); } });
// What everybody in a watched room is dressed for, and the band they're dressed against. When it changes (a
// shift starts, somebody goes to bed, the evening comes, the heating fails) the room's viewers get the people
// again, so the clothes change on the screen. RAM and no query: a string per watched room every 5 s.
const wearSeen = new Map();
function wearSweep() {
  for (const zoneId of wearSeen.keys()) if (!viewers.get(zoneId)?.size) wearSeen.delete(zoneId);
  for (const [zoneId, set] of viewers) {
    if (!set.size) continue;
    const annex = annexOf(zoneId), band = feelBand(feelOf(getZoneTemperature(zoneId)));
    const sig = band + '|' + [...getZoneNpcs(zoneId), ...(annex ? getZoneNpcs(annex.id) : [])].map((n) => n.id + ':' + (occasionOf(n, zoneId) || '')).sort().join()
      // and what the players have on (inventory.js recomputeEquipped's _wornLook), so the gantry's vat suit shows
      + '|' + [...getZonePlayers(zoneId), ...(annex ? getZonePlayers(annex.id) : [])].map((p) => p.id + ':' + (p._wornLook || []).map((w) => w.slot + w.name).join()).sort().join();
    const was = wearSeen.get(zoneId);
    wearSeen.set(zoneId, sig);
    if (was !== undefined && was !== sig) sendPeople(zoneId).catch(() => {});
  }
}
schedule('5s', wearSweep);

// ── WHAT EACH PLAYER IN GLASS CAN SEE INTO ───────────────────────────────────────────────────────────────────────────
// GLASS draws the rooms round you, and the people in one go only to whoever can see them (docs/proposals/one-world-
// interiors.md): your own room's come with `room_view`; this says which OTHER rooms' people you're sent, `room_seen`,
// so the client keeps exactly those and lets the rest go. They are the rooms a doorway away from yours (nextDoor) and,
// out on the street, the rooms whose windows you're standing in front of (sight.js). RAM only, once a second, and a
// player's list is sent only when it changes; anybody newly able to see into a room is sent its people at once.
const seenSent = new Map();   // pid -> { key: 'zone|zone', at } last sent
const SEEN_RESEND_MS = 10000;   // sent again this often though unchanged, so a view opened afresh learns it
const SIGHT_R = 1;            // tiles round you whose buildings' windows are tried
function seenFrom(p) {
  const out = new Set();
  const here = p.current_zone && mainOf(p.current_zone);
  if (here && viewers.get(here)?.has(p.id)) for (const z of seesInto(here)) out.add(z);
  const fp = p._onFoot ? p._footPos : null, z = getZone(p.current_zone);
  if (fp && Date.now() - fp.t < 5000 && z?.map_id === 'map_world' && !(z.grid_z)) {
    for (const id of roomsThroughWindows(buildingRoomsNear(Math.round(fp.x), Math.round(fp.y), SIGHT_R), fp.x, fp.y)) out.add(id);
  }
  out.delete(here);
  return out;
}
function sightSweep() {
  for (const set of peeks.values()) set.clear();
  const fresh = [];
  for (const p of world.players.values()) {
    if (!p?.id) continue;
    const seen = p._onFoot || viewers.get(p.current_zone && mainOf(p.current_zone))?.has(p.id) ? seenFrom(p) : new Set();
    for (const zid of seen) {
      // (a room next door already counts them as a watcher; a window doesn't)
      let set = peeks.get(zid);
      if (!set) peeks.set(zid, (set = new Set()));
      set.add(p.id);
    }
    const key = [...seen].sort().join('|'), was = seenSent.get(p.id), now = Date.now();
    if (key === (was?.key ?? '') && (!key || now - was.at < SEEN_RESEND_MS)) continue;
    // (a resend sends their people again too, for a view that started over)
    const resend = !!was && key === was.key, before = new Set(was?.key ? was.key.split('|') : []);
    if (key) seenSent.set(p.id, { key, at: now }); else seenSent.delete(p.id);
    sendToPlayer(p.id, { type: 'room_seen', zones: [...seen] });
    for (const zid of seen) if (resend || !before.has(zid)) fresh.push([zid, p.id]);
  }
  for (const [zid, set] of [...peeks]) if (!set.size) peeks.delete(zid);
  for (const id of [...seenSent.keys()]) if (!getLivePlayer(id)) seenSent.delete(id);
  for (const [zid, pid] of fresh) sendPeople(zid, pid).catch(() => {});
}
schedule('1s', () => { if (world.players.size) sightSweep(); });
// a lift's doors opened or shut: who can see through them is worked out now, not up to a second into them standing open
on('elevator.changed', () => { if (viewers.size) sightSweep(); });
const tvMoved = (playerId) => { for (const [zoneId, set] of viewers) if (set.has(playerId)) life.tvChanged(zoneId); };
on('tv.watch', ({ playerId }) => { watching.add(playerId); tvMoved(playerId); });
on('tv.unwatch', ({ playerId }) => { watching.delete(playerId); tvMoved(playerId); });
on('tv.poweroff', ({ playerId }) => { watching.delete(playerId); tvMoved(playerId); });
schedule('5s', () => life.tick());
on('npc.home.scene', (e) => life.scene(e));
on('npc.bathroom', (e) => { life.bathroom(e).catch((err) => console.error('[roomstage] bathroom:', err.message)); });
// a face changes as soon as the mood does
onNpcMoodChange((n) => { const z = n.zoneId ?? n.zone_id; if (z && watchersOf(mainOf(z)).size) sendPeople(mainOf(z)).catch(() => {}); });
on('npc.ritual', (e) => life.ritual(e));
on('npc.panic', (e) => { if (e?.npc) life.panic(e); });
on('npc.moment', (e) => life.moment(e));
on('npc.banter.start', (e) => life.talkStart(e));
on('npc.banter.end', (e) => life.talkEnd(e));
// home talk (plugins/ambient-life/home-talk.js): a gesture per line, and what they do about how it went
on('npc.talk.line', (e) => life.talkLine(e));
on('npc.talk.after', (e) => life.afterTalk(e));

// A vatdrop's NPC: held in the vat while the Stage plays the cycle, then, dressed, walked out of the facility and
// back to where they died, the same road-graph walk as any commute. VAT_DONE_MS is VAT_CYCLE.done in
// panels/room-vatcycle.js, when the body steps out. RAM only; a walk that sticks or runs long just lets go.
const VAT_DONE_MS = 16600, VAT_WALK_LIMIT_MS = 10 * 60_000;
const vatWalks = new Map();
registerLifeDriver((npc, { broadcast, query, ai }) => {
  const w = vatWalks.get(npc.id);
  if (!w) return false;
  const now = Date.now();
  if (npc._dead) { vatWalks.delete(npc.id); return false; }
  if (now < w.out) return true;
  const r = now - w.out > VAT_WALK_LIMIT_MS ? 'stuck' : walkNpcToward(npc, w.home, broadcast, query);
  if (r === 'moving') return true;
  vatWalks.delete(npc.id);
  if (ai) { ai.patrolPath = []; ai.patrolTarget = null; }
  return false;
});

// ── room ────────────────────────────────────────────────────────────────────────────────────────
// `beside` (roomstage.open): you're put down next to the aircraft on this room's stand, not at its way in
async function cmdRoom(args, raw, player, _broadcast = null, { beside = false } = {}) {
  const zoneId = mainOf(player.current_zone), a0 = String(args[0] || '').toLowerCase();
  // On a street tile there's no Stage: the room button opens the street on foot in GLASS instead
  // (plugins/freelook answers `roomstage.onfoot`), and the same verb shuts it.
  const spec = specOf(zoneId);
  if (!spec && onStreet(player)) {
    if (noThreeD(player)) return { type: 'error', message: 'The 3-D view needs the Visual display mode.' };
    emit('roomstage.onfoot', { player, zone: player.current_zone, close: a0 === 'close' || a0 === 'leave' });
    return { type: 'noop' };
  }
  // `room vatdrop` (staff, a local server; the Stage's Vat test button): a random NPC from anywhere else in the world
  // dies there and is reprinted here, down a tube into a release vat, so the vat cycle can be watched on somebody
  if (a0 === 'vatdrop') {
    if (!adminHere(player)) return { type: 'error', message: 'The vat test is for staff, on a local server.' };
    if (!spec) return { type: 'error', message: 'There are no vats here.' };
    const L = roomLayout(spec, await roomPieces(zoneId, spec));
    if (!L.placed.some((p) => p.form === 'vat' && p.state === 'release')) return { type: 'error', message: 'There are no release vats here.' };
    const pool = [...world.npcs.values()].filter((n) => n && !n._dead && n.zone_id && mainOf(n.zone_id) !== zoneId && !npcBeastOf(n) && !n.flags?.animal);
    if (!pool.length) return { type: 'error', message: 'Nobody out there to reprint.' };
    const n = pool[Math.floor(Math.random() * pool.length)], from = getZone(n.zone_id)?.name || 'somewhere';
    vatWalks.set(n.id, { home: n.zone_id, out: Date.now() + VAT_DONE_MS });
    moveNpcToZone(n.id, zoneId);
    emit('vat.emerging', { actor: n, zone: zoneId, t0: Date.now(), npc: true });
    return { type: 'output', message: `<span class="clone-vat-message">${n.name} dies in ${from}. The trunk overhead thumps, and something starts down a tube.</span>` };
  }
  if (a0 === 'close' || a0 === 'leave') {
    dropViewer(player.id, zoneId);
    sendToPlayer(player.id, { type: 'room_close' });
    return { type: 'noop' };
  }
  if (!spec) return { type: 'error', message: "There's no walking round this place in 3-D. Flats and furnished rooms have it." };
  if (noThreeD(player)) return { type: 'error', message: 'The 3-D room needs the Visual display mode. Everything in it is in the room text.' };
  // `room world` (the room button on a desktop): the 3-D world itself, the room drawn inside the city (one-world,
  // docs/proposals/one-world-interiors.md). The street view goes up at the building's own door first (plugins/freelook
  // answers `roomstage.worldin`), and the room's view after it carries `world`, so the client waits for that view
  // to take it, as walking in off the street does. A room it doesn't take still opens as the Room Stage.
  let worldIn = false;
  // a place has no street and no tile: its own patch of ground (plugins/freelook answers `roomstage.placein`)
  if (a0 === 'world' && isPlace(zoneId)) { emit('roomstage.placein', { player, zone: zoneId }); worldIn = true; }
  else if (a0 === 'world') {
    // a vessel has no street: the view goes up over her own tile (buildingRoomsNear sends her rooms)
    const facade = getMap(getZone(zoneId)?.map_id)?.parent_zone_id, fz = facade ? getZone(facade) : null, street = fz ? (fz.flags?.vessel ? facade : facadeStreetTile(fz)) : null;
    if (street && buildingOfRoom(zoneId)) { emit('roomstage.worldin', { player, zone: street, facade }); worldIn = true; }
  }
  let set = viewers.get(zoneId);
  if (!set) viewers.set(zoneId, (set = new Set()));
  set.add(player.id);
  await life.settleIn(zoneId);
  const view = await viewPayload(player, zoneId, spec);
  if (worldIn) view.world = true;
  if (beside) view.beside = true;
  // the way you came in, when that was from somewhere with no 3-D: up out of a cellar stands you at its stairs door
  const ci = cameIn.get(player.id);
  if (ci && ci.zone === zoneId) view.via = ci.from;
  sendToPlayer(player.id, view);
  return { type: 'noop' };
}

// Another plugin opening a room's 3-D view for somebody, as if they'd pressed the room button (`world` for the desktop's
// GLASS, which a phone takes as the Stage): the prologue does it as the cold open ends (plugins/prologue beginArrival).
on('roomstage.open', ({ player, world, beside }) => {
  const p = player?.id ? getLivePlayer(player.id) : null;
  if (p) cmdRoom(world ? ['world'] : [], '', p, null, { beside }).catch((e) => console.error('[roomstage] open:', e.message));
});

// ── arrange <piece> [wall] ──────────────────────────────────────────────────────────────────────
// Moves one player piece to another wall, or with no wall back to the spot `place` would pick now.
// The new spot comes from placeSpot over the room without the piece, so the door's way in, the
// window and every other piece stay clear. One updateFurniture write, then furniture.changed sends
// the piece to whoever has the Stage open. The room text doesn't change, so this works at every rung.
const WALLS = { left: 'left', right: 'right', front: 'front', back: 'back', window: 'front', door: 'back' };
const WALL_NAME = { left: 'the left wall', right: 'the right wall', front: 'the window wall', back: 'the door wall' };
const FILLER = /^(against|to|by|on|onto|at|under|beside|next|the)$/;

function parseArrange(args) {
  const words = args.join(' ').toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length > 1 && words.at(-1) === 'wall') words.pop();
  let wall = null;
  if (words.length > 1 && WALLS[words.at(-1)]) {
    wall = WALLS[words.pop()];
    while (words.length > 1 && FILLER.test(words.at(-1))) words.pop();
  }
  return { target: words.join(' ').replace(/^(the|a|an|my)\s+/, '').trim(), wall };
}

// Someone sitting or lying on it, a player or an NPC (as furnishing's take checks).
function occupied(f, zoneId) {
  if (getZonePlayers(zoneId).some((p) => (p.posture === 'sitting' || p.posture === 'lying') && p.sittingOn === f.name)) return true;
  return getZoneNpcs(zoneId).some((n) => n.onFurniture === f.name || (n.posture === 'sitting' && n.sittingOn === f.name));
}

async function cmdArrange(args, raw, player, broadcast) {
  if (args[0] === 'layout') return arrangeLayout(raw, player, broadcast);
  if (args[0] === 'catalog') return arrangeCatalog(player);
  if (args[0] === 'sheets') return arrangeSheetStock(player);
  const zoneId = player.current_zone;
  const { target, wall } = parseArrange(args);
  if (!target) return { type: 'output', message: 'Arrange what? `arrange <piece> <wall>`, where the wall is left, right, window or door. Leave the wall off to put it back where it goes.' };
  const spec = stageSpec(zoneId);
  if (!spec) return { type: 'error', message: 'You can only arrange furniture in a flat or a furnished room.' };
  if (!controls(player, zoneId)) return { type: 'error', message: "This isn't your place to rearrange." };

  const r = siftResolve(target, getZoneFurniture(zoneId).filter(drawn));
  if (r.type === 'none') return { type: 'error', message: `There's no "${target}" in here to move.` };
  if (r.type === 'ambiguous') return { type: 'error', message: `Which one? ${[...new Set(r.candidates.map((c) => c.name))].join(', ')}.` };
  const row = r.candidate;
  if (row.origin !== 'player') return { type: 'error', message: "It's fixed in place." };
  if (occupied(row, zoneId)) return { type: 'error', message: `Someone's using the ${row.name}.` };

  const pieces = await roomPieces(zoneId, spec);
  const me = pieces.find((p) => p.id === row.id);
  if (!me) return { type: 'error', message: `The ${row.name} isn't there any more.` };
  if (wall && me.spot?.wall === wall) return { type: 'error', message: `The ${row.name} is already against ${WALL_NAME[wall]}.` };
  const spot = placeSpot(spec, pieces.filter((p) => p.id !== row.id && !p.annex), me.arche, me.dims, { crt: me.crt, form: me.form, wall });
  if (!spot) return { type: 'error', message: wall ? `There's no room for the ${row.name} against that wall.` : `There's no room for the ${row.name} anywhere else in here.` };
  if (JSON.stringify(spot) === JSON.stringify(me.spot)) return { type: 'error', message: `The ${row.name} is already where it goes.` };

  const saved = await updateFurniture(row.id, { flags: JSON.stringify({ ...row.flags, spot }) });
  if (!saved) return { type: 'error', message: `The ${row.name} isn't there any more.` };
  emit('furniture.changed', { zoneId, id: row.id });
  const where = spot.wall ? `against ${WALL_NAME[spot.wall]}` : 'out into the room';
  broadcast?.(zoneId, { type: 'zone_event', message: `${player.handle} moves the ${row.name} ${where}.` }, player.id);
  return { type: 'output', message: wall ? `You move the ${row.name} ${where}.` : `You put the ${row.name} back ${where}.` };
}

// ── arrange layout <id>@<spot> … ──────────────────────────────────────────────────────────────────
// The arrange mode's Save (client/game/js/panels/room-arrange.js): every piece the owner moved, at once. A spot is
// `<wall>:<along>` with its back to that wall, or `<u>,<v>,<turn>` out in the room, in metres and quarter turns.
// ⚠ ONE WRITE FOR THE WHOLE LAYOUT. The draft lives on the client while they drag; nothing is sent until Save, and
// then this checks every moved piece against the room as it would stand afterwards (spotFits, placeSpot's own
// rules) and writes all of them in one UPDATE, or none. Then one furniture.changed sends the room's pieces again.
// `room_arranged` tells the arrange mode how it went, so it can close or point at what didn't fit.
//
// ⚠ THE ADMIN MODE: STAFF, ON A LOCAL DATABASE ONLY (adminHere). Staff set rooms up for content: any room with a Stage,
// every piece in it (authored ones too), anywhere in the room whether or not it fits by the rules, `+<item>@<spot>`
// to add a furniture item from the catalog (`arrange catalog`) and `-<id>` to take a piece out. What it adds is an
// authored row, and every authored row it touches is mirrored to its content/furniture file (syncEntityFile, the dev
// panel's own writer), so the room goes to prod through git like any other content. On prod staff get the owner's rules instead (staffMoves):
// any room, move what fits, add or take out nothing; an authored piece moved there goes back on the next deploy.
const LAYOUT_MAX = 80;
export const adminHere = (player) => isStaff(player) && isLocalUrl(process.env.DATABASE_URL);
const staffMoves = (player) => isStaff(player);   // staff on prod: the owner's rules in any room (move what fits, nothing added or taken out, no content files)
let syncFiles = true;   // regress turns the content-file mirror off, so a run writes nothing in content/
// A player's layouts are a query each, so a client sending them in a loop is held to one every LAYOUT_GAP_MS. Only a
// layout that would write is held: a refusal costs nothing. RAM only; staff on a local server aren't held.
const LAYOUT_GAP_MS = 4000, lastLayout = new Map();
// Staff taking a room's decor out (adminHere only): plants (`plant:<i>`), the rug and the decor objects
// (`decor:<key>:<i>`) come out of flags.room.decor on the zone, its row and the live zone both, and the zone's
// content file is rewritten, so it goes to prod through git. Plants keep where they were last put; a decor object's
// override is re-keyed past the gap (decor-pieces.js dropDecor). Returns whether a file was written.
async function dropRoomDecor(main, ids) {
  const zone = getZone(main), room = zone?.flags?.room;
  if (!room?.decor) return false;
  let decor = { ...room.decor };
  const plants = ids.filter(isPlantId).map((id) => +id.slice(6));
  if (plants.length) {
    const pots = plantsOf(main, decor.plants).filter((_, i) => !plants.includes(i));
    if (pots.length) decor.plants = pots; else delete decor.plants;
    await savePlants(main, pots);
  }
  if (ids.some(isRugId)) decor.rug = false;
  const objs = ids.filter(isDecorId);
  if (objs.length) { const r = dropDecor(main, decor, objs); decor = r.decor; await saveDecorOverrides(main, r.moved); }
  zone.flags = { ...zone.flags, room: { ...room, decor } };
  await query('UPDATE zones SET flags = $1::jsonb WHERE id = $2', [JSON.stringify(zone.flags), main]);
  if (!syncFiles) return false;
  await syncEntityFile('zones', main).catch((e) => console.warn('[roomstage] content file', main, e.message));
  return true;
}
async function arrangeLayout(raw, player, broadcast) {
  const zoneId = player.current_zone, main = mainOf(zoneId), admin = adminHere(player);
  const tell = (ok, message, bad = []) => { sendToPlayer(player.id, { type: 'room_arranged', zone: main, ok, message, bad }); return { type: ok ? 'output' : 'error', message }; };
  const spec = stageSpec(main);
  if (!spec) return tell(false, 'You can only arrange furniture in a flat or a furnished room.');
  if (!admin && !controls(player, main) && !staffMoves(player)) return tell(false, "This isn't your place to rearrange.");
  const words = String(raw || '').trim().split(/\s+/).slice(2);
  // paper on the walls rides in the same Save: `sheet:<id>@<spot>` moves a hung sheet, `sheet+<inv>@<spot>` hangs one
  // the player carries, `sheet-<id>` takes a hung one down into their hands (arrangeSheets below); the rest is furniture
  const sheetOps = parseSheetOps(words.filter((w) => w.startsWith('sheet')));
  if (!sheetOps) return tell(false, "That layout didn't make sense. Nothing moved.");
  const all = parseLayout(words.filter((w) => !w.startsWith('sheet')), LAYOUT_MAX);
  if (!all) return tell(false, "That layout didn't make sense. Nothing moved.");
  if (!all.length && !sheetOps.length) return tell(true, 'Nothing to move.');
  if (!all.length) {
    const r = await arrangeSheets(sheetOps, player, main, admin);
    if (!r.ok) return tell(false, r.message, r.bad);
    broadcast?.(zoneId, { type: 'zone_event', message: `${player.handle} rearranges the posters.` }, player.id);
    return tell(true, r.message);
  }
  if (sheetOps.length) {
    const r = await arrangeSheets(sheetOps, player, main, admin, { check: true });
    if (!r.ok) return tell(false, r.message, r.bad);
  }
  const adds = all.filter((m) => m.add), removes = all.filter((m) => m.remove), moves = all.filter((m) => !m.add && !m.remove);
  if (!admin && (adds.length || removes.length)) return tell(false, 'Adding and removing pieces is for staff, on a local server. Nothing moved.');
  const rows = new Map(getZoneFurniture(main).filter(drawn).map((f) => [f.id, f]));
  const pieces = (await roomPieces(main, spec)).filter((p) => !p.annex);
  const byId = new Map(pieces.map((p) => [p.id, p]));
  for (const m of [...moves, ...removes]) {
    // a potted plant (plants.js): moved, never taken out
    // staff take decor out as they do furniture (dropRoomDecor below); an owner only moves it
    if ((isPlantId(m.id) || isRugId(m.id) || isDecorId(m.id)) && m.remove && admin) { if (!byId.has(m.id)) return tell(false, "Something you took out isn't there any more. Nothing moved.", [m.id]); continue; }
    if (isPlantId(m.id)) { if (m.remove || !byId.has(m.id)) return tell(false, "The plants stay; you can only move them. Nothing moved.", [m.id]); continue; }
    if (isRugId(m.id)) { if (m.remove || !byId.has(m.id)) return tell(false, "The rug stays; you can only move it. Nothing moved.", [m.id]); continue; }
    if (isDecorId(m.id)) { if (m.remove || !byId.has(m.id)) return tell(false, `The ${byId.get(m.id)?.name || 'decor'} stays; you can only move it. Nothing moved.`, [m.id]); continue; }
    const row = rows.get(m.id);
    if (!row || !byId.has(m.id)) return tell(false, "Something you moved isn't there any more. Nothing moved.", [m.id]);
    if (admin) continue;
    if (row.origin !== 'player') return tell(false, `The ${row.name} is fixed in place. Nothing moved.`, [m.id]);
    if (occupied(row, main) && JSON.stringify(m.spot) !== JSON.stringify(row.flags?.spot)) return tell(false, `Someone's using the ${row.name}. Nothing moved.`, [m.id]);
  }
  // `+row:<furniture id>@<spot>` copies an authored piece that has no item (the catalog lists those too)
  const items = adds.map((m) => (m.item.startsWith('row:') ? catalogRow(m.item.slice(4)) : getItem(m.item)));
  const noItem = adds.find((m, i) => !(m.item.startsWith('row:') ? items[i] : items[i]?.type === 'furniture'));
  if (noItem) return tell(false, `There's no furniture item "${noItem.item}". Nothing moved.`);
  // the room as it would stand, then each moved piece checked against the pieces that stayed put (staff place freely).
  // Pieces moved together keep their own shape (chairs tucked under a table overlap it), so they aren't checked
  // against each other: the client's arrange mode moves a group the same way (room-arrange.js moveHeld)
  if (!admin) {
    const moved = new Set(moves.map((m) => m.id));
    const after = pieces.map((p) => { const m = moves.find((x) => x.id === p.id); return m ? { ...p, spot: m.spot } : p; });
    const bad = moves.filter((m) => { const p = after.find((x) => x.id === m.id); return !spotFits(spec, after.filter((x) => x !== p && (m.spot.on || !moved.has(x.id))), p, m.spot, { byHand: true }); });
    if (bad.length) {
      const names = [...new Set(bad.map((m) => byId.get(m.id).name))];
      return tell(false, `There's no room for the ${names.slice(0, 3).join(', the ')} where you put ${names.length > 1 ? 'them' : 'it'}. Nothing moved.`, bad.map((m) => m.id));
    }
  }
  if (!admin) {
    const now = Date.now();
    if (now - (lastLayout.get(player.id) || 0) < LAYOUT_GAP_MS) return tell(false, 'Give it a moment before you save again. Nothing moved.');
    lastLayout.set(player.id, now);
  }
  const touched = [];
  const plantMoves = moves.filter((m) => isPlantId(m.id));
  if (plantMoves.length) {
    const pots = (spec.pots || []).map((c) => c.slice());
    for (const m of plantMoves) { const i = +m.id.slice(6), p = byId.get(m.id), q = resolveSpot(spec, m.spot, p.dims); if (pots[i]) pots[i] = [q.u, q.v, pots[i][2] || 1]; }
    await savePlants(main, pots);
  }
  const rugMove = moves.find((m) => isRugId(m.id));
  if (rugMove) { const q = resolveSpot(spec, rugMove.spot, byId.get('rug').dims); await saveRug(main, q.u, q.v, q.turn); }
  const decorMoves = moves.filter((m) => isDecorId(m.id));
  if (decorMoves.length) await saveDecor(main, decorMoves);
  const furnMoves = moves.filter((m) => !isPlantId(m.id) && !isRugId(m.id) && !isDecorId(m.id));
  if (furnMoves.length) {
    const spots = Object.fromEntries(furnMoves.map((m) => [m.id, m.spot]));
    const saved = await updateFurnitureWhere(
      `UPDATE furniture SET flags = jsonb_set(COALESCE(flags, '{}'::jsonb), '{spot}', ($1::jsonb) -> id)${admin ? " || '{\"spot_staff\": true}'::jsonb" : " - 'spot_staff'"} WHERE id = ANY($2::text[]) AND zone_id = $3${admin ? '' : " AND origin = 'player'"}`,
      [JSON.stringify(spots), furnMoves.map((m) => m.id), main]);
    if (saved.length !== furnMoves.length) console.warn(`[roomstage] arrange layout wrote ${saved.length} of ${furnMoves.length} pieces in ${main}`);
    touched.push(...saved.filter((r) => r.origin === 'authored').map((r) => r.id));
  }
  const decorOut = removes.filter((m) => isPlantId(m.id) || isRugId(m.id) || isDecorId(m.id)).map((m) => m.id);
  const furnOut = removes.filter((m) => !decorOut.includes(m.id));
  if (furnOut.length) {
    await deleteFurnitureWhere('DELETE FROM furniture WHERE id = ANY($1::text[]) AND zone_id = $2', [furnOut.map((m) => m.id), main]);
    touched.push(...furnOut.filter((m) => rows.get(m.id)?.origin === 'authored').map((m) => m.id));
  }
  const zoneFile = decorOut.length ? await dropRoomDecor(main, decorOut) : false;
  for (const [i, m] of adds.entries()) {
    if (m.item.startsWith('row:')) { touched.push(...(await copyAuthoredRow(items[i], main, m.spot))); continue; }
    // an item that hides another (a Cachet) brings it, behind it (furniture-row.js authoredFurnitureRows)
    const [row, ...inner] = authoredFurnitureRows(items[i], main, m.spot, randomUUID().slice(0, 4));
    row.flags = { ...row.flags, spot_staff: true };
    for (const r of [row, ...inner]) { await insertFurniture({ ...r, flags: JSON.stringify(r.flags) }); touched.push(r.id); }
  }
  if (admin && syncFiles) for (const id of touched) await syncEntityFile('furniture', id).catch((e) => console.warn('[roomstage] content file', id, e.message));
  if (sheetOps.length) await arrangeSheets(sheetOps, player, main, admin);
  emit('furniture.changed', { zoneId: main });
  broadcast?.(zoneId, { type: 'zone_event', message: `${player.handle} rearranges the furniture.` }, player.id);
  const files = (admin && syncFiles && touched.length ? ` ${touched.length} content file${touched.length > 1 ? 's' : ''} written under content/furniture.` : '') + (zoneFile ? ` content/zones/${main}.json written.` : '');
  const what = [moves.length && `${moves.length} moved`, adds.length && `${adds.length} added`, removes.length && `${removes.length} removed`].filter(Boolean).join(', ');
  return tell(true, (all.length === 1 && moves.length === 1 ? `You move the ${byId.get(moves[0].id).name}.` : `You rearrange the room: ${what}.`) + files);
}

// ── paper on the walls in the arrange mode ────────────────────────────────────────────────────────
// A sheet (`room.sheets`) is a furniture row a plugin hangs as a run; where the run goes is `flags.sheet_spot`
// `{ wall, along? }` on its rows (along in the room's units; none, the clearest stretch of that wall). The arrange mode drags a
// run along the walls and sends `sheet:<id>@<wall>[:<along>]` for each of its sheets, and hangs a carried one from its
// Posters menu (`arrange sheets`, the `room.sheetStock` gather) as `sheet+<inv>@<spot>`, which the plugin that owns
// the roll does (`room.sheetHang`). The stage only checks the wall is one of the room's and the row is a sheet.
function parseSheetOps(words) {
  const out = [];
  for (const w of words) {
    const peel = /^sheet-([A-Za-z0-9_:.-]{1,80})$/.exec(w);
    if (peel) { out.push({ id: peel[1], peel: true }); continue; }
    const m = /^sheet([:+])([\w:.-]{1,80})@(left|right|front|back)(?::(-?\d+(?:\.\d+)?))?$/.exec(w);
    if (!m) return null;
    const spot = { wall: m[3], ...(m[4] != null ? { along: Math.round(Number(m[4]) * 100) / 100 } : {}) };
    out.push(m[1] === '+' ? { inv: m[2], spot } : { id: m[2], spot });
  }
  return out.length > 14 ? null : out;
}
// `check`: say whether they'd all go, writing nothing. Otherwise do them: one write per moved sheet (a run is seven at
// most), then each carried roll hung by its plugin.
async function arrangeSheets(ops, player, main, admin, { check = false } = {}) {
  const spec = stageSpec(main);
  const hung = new Set(sheetsOf(main).map((s) => s.id)), rows = new Map(getZoneFurniture(main).map((f) => [f.id, f]));
  for (const op of ops) {
    if (op.spot?.wall && Array.isArray(spec?.glass) && spec.glass.includes(op.spot.wall)) return { ok: false, message: "Paper won't stick to glass. Nothing moved.", bad: [op.id || op.inv] };
    if (op.inv) continue;
    const f = rows.get(op.id);
    if (!f || !hung.has(op.id)) return { ok: false, message: "A poster you moved isn't there any more. Nothing moved.", bad: [op.id] };
    if (!admin && f.origin !== 'player') return { ok: false, message: `The ${f.name} is pasted down for good. Nothing moved.`, bad: [op.id] };
  }
  if (new Set(ops.filter((o) => o.id).map((o) => o.id)).size !== ops.filter((o) => o.id).length) return { ok: false, message: "That layout didn't make sense. Nothing moved." };
  if (check) return { ok: true };
  let moved = 0, put = 0, peeled = 0;
  // down first, so a roll taken down and put up again in one Save is the same roll
  for (const op of ops.filter((o) => o.peel)) {
    const done = await gatherHook('room.sheetPeel', { player, zoneId: main, furniture: rows.get(op.id) });
    if (done.some(Boolean)) peeled++;
  }
  for (const op of ops.filter((o) => o.id && !o.peel)) {
    const f = rows.get(op.id);
    if (JSON.stringify(f.flags?.sheet_spot || null) === JSON.stringify(op.spot)) continue;
    await updateFurniture(f.id, { flags: JSON.stringify({ ...(f.flags || {}), sheet_spot: op.spot }) });
    moved++;
  }
  for (const op of ops.filter((o) => o.inv)) {
    const done = await gatherHook('room.sheetHang', { player, zoneId: main, inv: op.inv, spot: op.spot });
    if (done.some(Boolean)) put++;
  }
  if (moved) emit('room.sheetsChanged', { zoneId: main });
  const what = [peeled && `${peeled} poster${peeled > 1 ? 's' : ''} taken down`, put && `${put} poster${put > 1 ? 's' : ''} put up`, moved && 'the posters moved'].filter(Boolean).join(', ');
  return { ok: true, message: what ? `You rearrange the walls: ${what}.` : 'The posters stay where they are.' };
}
// The Posters menu: what this player carries that would hang as a sheet. Sent once when the menu opens.
async function arrangeSheetStock(player) {
  if (!controls(player, mainOf(player.current_zone)) && !adminHere(player) && !staffMoves(player)) return { type: 'error', message: "This isn't your place to rearrange." };
  const items = (await gatherHook('room.sheetStock', player)).flat().filter((s) => s && s.inv && s.set);
  sendToPlayer(player.id, { type: 'room_sheet_stock', items });
  return { type: 'noop' };
}

// ── arrange catalog ───────────────────────────────────────────────────────────────────────────────
// The admin mode's menu: every furniture item, with how it's drawn (rowLook), so the client can lay a new piece out
// before it exists. Staff on a local database only; sent once when the menu opens, never with the room.
// An authored row the catalog offers by id; a player's piece or a hidden one is never a template.
function catalogRow(id) {
  const f = getFurnitureById(id);
  return f && f.origin !== 'player' && !f.flags?.concealed ? f : null;
}
// A copy of an authored row into `main` (furniture-row.js copiedFurnitureRows). Returns the new ids.
async function copyAuthoredRow(src, main, spot) {
  const hidden = src.flags?.conceal_hides ? getFurnitureById(src.flags.conceal_hides) : null;
  const rows = copiedFurnitureRows(src, hidden, main, spot, randomUUID().slice(0, 4));
  for (const r of rows) await insertFurniture({ ...r, flags: JSON.stringify(r.flags) });
  return rows.map((r) => r.id);
}
function arrangeCatalog(player) {
  if (!adminHere(player)) return { type: 'error', message: 'The furniture catalog is for staff, on a local server.' };
  const items = [];
  for (const item of getItemCache().values()) {
    if (item.type !== 'furniture') continue;
    const flags = { ...(item.flags || {}), item_id: item.id }, row = { id: item.id, name: item.name, object_type: furnitureObjectType(flags), flags, price: item.value };
    if (!rowDrawn(row)) continue;
    items.push({ id: item.id, name: item.name, value: item.value ?? null, ...rowLook(row, item), verbs: furnitureInteractions(item), container: row.object_type === 'container' });
  }
  // and every authored piece in the world that isn't an item (the Vantage 900, a bar, a bespoke bench), one per name
  const names = new Set(items.map((it) => it.name.toLowerCase()));
  for (const f of world.furniture.values()) {
    if (f.origin === 'player' || f.flags?.item_id || f.flags?.concealed || f.flags?.sheet || !rowDrawn(f)) continue;
    const key = String(f.name || '').toLowerCase();
    if (!key || names.has(key)) continue;
    names.add(key);
    items.push({ id: 'row:' + f.id, name: f.name, value: f.price ?? null, ...rowLook(f, null), verbs: f.flags?.interactions || [], container: f.object_type === 'container' });
  }
  items.sort((a, b) => a.name.localeCompare(b.name));
  sendToPlayer(player.id, { type: 'room_catalog', items });
  return { type: 'noop' };
}

// A piece placed, taken or boxed. A new player piece gets its spot now, and whoever has the room
// open is sent the piece again, told it's gone, or (no `id`: a whole room boxed) sent them all. So is
// anybody next door to it, who sees it through the doorway.
on('furniture.changed', ({ zoneId, id, gone }) => {
  (async () => {
    const main = mainOf(zoneId), spec = stageSpec(main);
    if (!spec) return;
    const pieces = await roomPieces(main, spec, { stamp: true });
    const set = watchersOf(main);
    if (!set.size) return;
    const piece = id && !gone ? pieces.find((p) => p.id === id) : null;
    const msg = !id ? { pieces } : piece ? { piece } : { id, gone: true };
    for (const pid of set) sendToPlayer(pid, { type: 'room_piece', zone: main, ...msg });
  })().catch((e) => console.error('[roomstage] furniture.changed:', e.message));
});

// ⚠ A BOX FILLING UP OR EMPTYING (fill.js). The engine's `container.view` counts the box on every open, put and take,
// and a piece whose level moved is sent again to whoever sees into its room, as a moved piece is: the piece alone,
// or the room's pieces when more than one moved (the warm landing). Nothing is read to do it.
function sendFills(ids) {
  const rooms = new Map();
  for (const id of ids) {
    const f = getFurnitureById(id), main = f ? mainOf(f.zone_id) : null;
    if (main && watchersOf(main).size) rooms.set(main, [...(rooms.get(main) || []), id]);
  }
  for (const [main, list] of rooms) {
    const spec = stageSpec(main);
    if (!spec) continue;
    roomPieces(main, spec).then((pieces) => {
      const one = list.length === 1 ? pieces.find((p) => p.id === list[0]) : null;
      if (list.length === 1 && !one) return;
      for (const pid of watchersOf(main)) sendToPlayer(pid, { type: 'room_piece', zone: main, ...(one ? { piece: one } : { pieces }) });
    }).catch((e) => console.error('[roomstage] fill:', e.message));
  }
}
function fillWarmed(ids) { sendFills(ids.filter((id) => fillOf(id) != null)); }

// ⚠ WHAT'S OVER THE GLASS: shutters a room's control panel has lowered and the scene they show (plugins/envcontrol
// `room.glass`, a sync gather, so it's RAM). `room_view` carries it, and a change is sent to whoever has the room open.
const glassOf = (zoneId) => gatherHookSync('room.glass', zoneId)[0] || null;
// A FLAT'S OTHER ROOMS: its apartment zone and every room `flags.private_to` it (upstairs, a whole-floor flat's
// landing). GLASS draws them all as you walk the flat, so their shutters go to whoever is in any of them: on
// room_view as `glassFlat` and on every change. Indexed lazily; the zone list doesn't change under a running server.
let flatRooms = null;
function flatOf(zoneId) {
  if (!flatRooms) {
    flatRooms = new Map();
    for (const z of world.zones.values()) { const root = z.flags?.private_to; if (root) { if (!flatRooms.has(root)) flatRooms.set(root, [root]); flatRooms.get(root).push(z.id); } }
  }
  const root = getZone(zoneId)?.flags?.private_to || zoneId;
  return flatRooms.get(root) || [zoneId];
}
function glassFlatOf(zoneId) {
  const out = {};
  for (const z of flatOf(zoneId)) { if (z === zoneId) continue; const g = glassOf(z); if (g) out[z] = g; }
  return Object.keys(out).length ? out : null;
}
on('room.glassChanged', ({ zoneId, glass }) => {
  const main = mainOf(zoneId), sent = new Set();
  for (const z of flatOf(main)) for (const pid of viewersOf(z)) {
    if (sent.has(pid)) continue;
    sent.add(pid);
    sendToPlayer(pid, { type: 'room_glass', zone: main, glass });
  }
});

// ⚠ THE LIGHTS GO WITH THE MAINS (server/engine/environment.js). A room's lights are on unless its zone is on the grid and
// the grid is down ('offline'): then 'low' if it keeps emergency lighting, else 'off'. 'powered' and 'overloaded' are on,
// and so is a room with no power_zones row (getZonePowerStatus answers 'unpowered' for it) or one the sim hasn't reached
// yet: a room nobody wired is lit as it always was. Two Map reads, so it's safe on every view. A change is sent to
// whoever has a room of that building open, since the rooms next door are drawn lit or dark too.
function powerOf(zoneId) {
  if (getZonePowerStatus(zoneId) !== 'offline') return 'on';
  return getZoneEmergencyLighting(zoneId) ? 'low' : 'off';
}
on('zone.power.changed', ({ zoneId, prevStatus, status }) => {
  if ((prevStatus === 'offline') === (status === 'offline') || !viewers.size) return;
  const bld = buildingOfRoom(zoneId), power = powerOf(zoneId);
  for (const [z, set] of viewers) {
    if (z !== zoneId && (!bld || buildingOfRoom(z) !== bld)) continue;
    for (const pid of set) sendToPlayer(pid, { type: 'room_power', zone: zoneId, power });
  }
});

// ⚠ WATER THAT MOVES: a running shower, a toilet's bowl and a stream into it (plugins/bodily `room.plumbing`, a sync
// gather, so it's RAM), keyed by furniture id, for the flat and its en-suite together. `room_view` carries it, and a
// change is sent to whoever has the room open as `room_plumbing`.
function plumbingOf(zoneId) {
  const annex = annexOf(zoneId), out = {};
  for (const id of [zoneId, ...(annex ? [annex.id] : [])]) Object.assign(out, ...gatherHookSync('room.plumbing', id));
  return out;
}
on('room.plumbingChanged', ({ zoneId }) => {
  const main = mainOf(zoneId), set = watchersOf(main);
  if (!set.size) return;
  const plumbing = plumbingOf(main);
  for (const pid of set) sendToPlayer(pid, { type: 'room_plumbing', zone: main, plumbing });
});

// ⚠ THE POSITION ON A CHESS TABLE (plugins/gametable `room.boards`): `room_view` carries it on the table's piece, and
// each move is sent to whoever has the room open as `room_board`, so the client redraws that piece and nothing else.
on('room.boardChanged', ({ zoneId, furnitureId }) => {
  const main = mainOf(zoneId), set = viewersOf(main);
  if (!set.size) return;
  // a change that names its piece (a slot machine's pull) sends only that piece's board, not every board in the room
  for (const [piece, board] of Object.entries(Object.assign({}, ...gatherHookSync('room.boards', zoneId)))) {
    if (furnitureId && piece !== furnitureId) continue;
    for (const pid of set) sendToPlayer(pid, { type: 'room_board', zone: main, piece, board });
  }
  // and the people again when who's at a card table changed: somebody sat in, got up, a dealer came or went
  const sig = gatherHookSync('room.tablePeople', zoneId).flat().filter(Boolean).map((t) => `${t.id}@${t.on || t.dealerAt}`).join('|');
  if (tableSeen.get(zoneId) !== sig) { tableSeen.set(zoneId, sig); sendPeople(main).catch(() => {}); }
});
const tableSeen = new Map();

// ⚠ PAINT ON THE WALLS: a tag sprayed on the room's own wall, or its en-suite's (plugins/graffiti `room.tags`, a sync
// gather, so it's RAM). `room_view` carries them, and a tag going up or coming down is sent to whoever has the room
// open as `room_tags`, the whole list. A street wall's tag is GLASS's (`wall.tags`) and never reaches a room.
function tagsOf(zoneId) {
  const annex = annexOf(zoneId);
  return [zoneId, ...(annex ? [annex.id] : [])].flatMap((id) => gatherHookSync('room.tags', id).flat()).filter((t) => t && t.t);
}
function tagsChanged({ zoneId, targetZoneId }) {
  if (!zoneId || (targetZoneId && targetZoneId !== zoneId)) return;
  const main = mainOf(zoneId), set = viewersOf(main);
  if (!set.size) return;
  const tags = tagsOf(main);
  for (const pid of set) sendToPlayer(pid, { type: 'room_tags', zone: main, tags });
}
on('graffiti.tagged', tagsChanged);
on('graffiti.removed', tagsChanged);

// ⚠ SHEETS ON THE WALLS: paper hung as a run, edge to edge in slot order (plugins/posters `room.sheets`, a sync gather,
// so it's RAM). `room_view` carries them, and one going up or coming down is sent to whoever has the room open as
// `room_sheets`, the whole list. With every slot of a run hung, the client plays the join (panels/room-sheets.js).
const sheetsOf = (zoneId) => gatherHookSync('room.sheets', zoneId).flat().filter((s) => s && s.set && Number.isInteger(s.slot));
on('room.sheetsChanged', ({ zoneId }) => {
  if (!zoneId) return;
  const main = mainOf(zoneId), set = viewersOf(main);
  if (!set.size) return;
  const sheets = sheetsOf(main);
  for (const pid of set) sendToPlayer(pid, { type: 'room_sheets', zone: main, sheets });
});

// ⚠ WHAT'S ON THE FLOOR: the zone's stains (server/engine/bodily.js `stainZone`, RAM), as [{ t, n }]. `room_view` carries
// them as `mess` and a change is sent as `room_mess`, the whole list; the client finds somewhere for each
// (panels/room-mess.js). ⚠ One type isn't sent: it belongs to the opt-in layer (docs/systems-mis.md), and a picture goes
// to everybody in the room.
const messOf = (zoneId) => Object.entries(getZone(zoneId)?.stains || {}).filter(([t, n]) => n > 0 && t !== 'ejaculate').map(([t, n]) => ({ t, n }));
on('zone.stainsChanged', ({ zoneId }) => {
  const set = zoneId && viewers.get(zoneId);
  if (!set?.size) return;
  const mess = messOf(zoneId);
  for (const pid of set) sendToPlayer(pid, { type: 'room_mess', zone: zoneId, mess });
});

// ⚠ WHAT STANDS ON THE FLOOR: a truck on a depot shed's lift (plugins/trucking `room.vehicles`, a sync gather, so
// it's RAM). It's per viewer (your own trucks are the ones you can call up), so a change is gathered for each.
const vehiclesOf = (zoneId, player) => gatherHookSync('room.vehicles', zoneId, player)[0] || null;
on('room.vehiclesChanged', ({ zoneId }) => {
  const main = mainOf(zoneId);
  for (const pid of viewersOf(main)) { const p = getLivePlayer(pid); if (p) sendToPlayer(pid, { type: 'room_vehicles', zone: main, vehicles: vehiclesOf(main, p) }); }
  for (const [z, set] of viewers) if (z !== main && set.size && standInSight(z) === main) for (const pid of set) sendToPlayer(pid, { type: 'room_vehicles', zone: z, stand_by: sightOf(z) });
});
// ⚠ AN OPEN DECK'S STAND IS SEEN FROM THE REST OF THE DECK. `vehicles` goes to the room it stands in, so an aircraft on
// the Solenne's pad vanished as you walked round to the terrace, or stepped into the lift with its doors open behind you.
// The room whose stand this one looks out on: open to the sky on the same floor, or a door (a lift's too) onto it. Null
// for nearly every room, and kept with the building's plan.
const sightKept = new WeakMap();
export function standInSight(zoneId) {
  const bld = buildingOfRoom(zoneId), rooms = bld?.plan?.rooms, me = rooms?.[zoneId];
  if (!me) return null;
  let kept = sightKept.get(bld);
  if (!kept) sightKept.set(bld, kept = new Map());
  if (!kept.has(zoneId)) {
    const open = (id) => !!getZone(id)?.flags?.room?.open, pads = Object.keys(rooms).filter((id) => id !== zoneId && open(id) && getZone(id).flags.room.stand);
    kept.set(zoneId, pads.find((id) => (open(zoneId) && rooms[id].floor === me.floor)
      || (bld.plan.doors || []).some((d) => (d.from === id && d.to === zoneId) || (d.from === zoneId && d.to === id))) || null);
  }
  return kept.get(zoneId);
}
// what stands there, as somebody passing sees it: nobody's to board or call up from here
function sightOf(zoneId) {
  const at = standInSight(zoneId), v = at && vehiclesOf(at, null);
  if (!v || v.machine) return null;
  const { mine, shop, ...rest } = v;
  return { zone: at, vehicles: { ...rest, mine: [], sight: true, lift: v.lift ? { ...v.lift, mine: false } : null } };
}
/** Open the room a player's in, in GLASS, if it has one and they play with the panels. False: there's nothing to open. */
export function openRoomFor(player) {
  const main = player && mainOf(player.current_zone);
  if (!main || !specOf(main) || noThreeD(player)) return false;
  if (!viewersOf(main).has(player.id)) cmdRoom(['world'], 'room world', player).catch(() => {});
  return true;
}
// Called one of yours out from the counter (server/engine/vehicle-stand.js `callUp`): the room opens round you, so
// you're stood in it as the vehicle comes out and can walk up to it. Already open, the change above is enough.
// ⚠ `world`, as the room button sends it: the street view goes up at the depot's door and GLASS takes the room
// (one-world). A plain `room` opened the Room Stage whenever you weren't already walking the depot in GLASS.
on('vehicle.calledUp', ({ player, zoneId }) => {
  const main = mainOf(zoneId);
  if (!player || viewersOf(main).has(player.id) || !specOf(main) || noThreeD(player)) return;
  cmdRoom(['world'], 'room world', player).catch(() => {});
});

// A body reprinted in a room with release vats (the Vat Hall; the engine's `vat.emerging`): one of them, in turn, is
// the one it comes down to. They're stood just out of its front, where they'll be when the picture hands them back,
// and everybody with the room open is told which vat and when, so the Stage plays it (panels/room-vatcycle.js). RAM only.
// A vat is taken from its cue's t0 until its glass has shut again (VAT_CYCLE.close's end in panels/room-vatcycle.js).
// A body goes to the first vat that's free, in the room's order; with all of them taken it waits for the first to free.
const VAT_BUSY_MS = 19600;
const bayFree = new Map();   // main zone -> Map(piece id -> when it's free, ms)
on('vat.emerging', async ({ actor, zone, t0, npc = false, hold = 0, soak = 0 }) => {
  try {
    const main = zone && mainOf(zone), spec = main && stageSpec(main);
    if (!actor?.id || !spec) return;
    const L = roomLayout(spec, await roomPieces(main, spec));
    const bays = L.placed.filter((p) => p.form === 'vat' && p.state === 'release');
    if (!bays.length) return;
    const now = t0 || Date.now(), free = bayFree.get(main) || new Map();
    bayFree.set(main, free);
    const p = bays.find((b) => (free.get(b.id) || 0) <= now) || bays.reduce((a, b) => ((free.get(b.id) || 0) < (free.get(a.id) || 0) ? b : a));
    const start = Math.max(now, free.get(p.id) || 0);
    free.set(p.id, start + VAT_BUSY_MS + (hold || 0) + (soak || 0));
    const [fu, fv] = facing(p.turn), o = L.world(p.u, p.v, 0), f = L.world(p.u + fu, p.v + fv, 0);
    where.set(actor.id, { zone: main, at: [+(p.u + fu).toFixed(2), +(p.v + fv).toFixed(2)], yaw: +Math.atan2(f[0] - o[0], f[2] - o[2]).toFixed(3), seat: null });
    const cue = { type: 'room_vat', zone: main, who: actor.id, piece: p.id, t0: start, ...(hold > 0 ? { hold } : {}), ...(soak > 0 ? { soak } : {}) };   // hold: the gantry's hello; soak: a stop in the full vat (room-vatcycle.js atOf)
    // the room opens round somebody who plays with the panels, so they wake in the vat; the log and text rungs keep
    // the words alone. `world`, as the prologue's vat does: a desktop wakes in GLASS (one-world), a phone takes it as the
    // Stage. Plain `room` opened the Stage on a desktop too, with its painted outlook in the windows.
    if (!npc && !viewersOf(main).has(actor.id) && !noThreeD(actor)) await cmdRoom(['world'], 'room world', actor).catch(() => {});
    const send = () => {
      for (const id of new Set([...watchersOf(main), ...(npc ? [] : [actor.id])])) sendToPlayer(id, cue);
      sendPeople(main).catch(() => {});
    };
    // every vat taken: this body waits its turn for the first one to free
    const wait = start - Date.now();
    if (wait > 50) setTimeout(send, wait).unref?.(); else send();
  } catch (e) { console.warn('[roomstage] vat.emerging:', e?.message); }
});

// Somebody settled: where they stand now, sent on to everybody else with the room open. `seat` is
// which seat of the layout they took, so two people on one sofa sit side by side.
// `zone` is the room the view measured `at` in: one step behind on a crossing, it would put them at the wrong end of the next.
on('room.pos', ({ playerId, zone = null, at, yaw, seat }) => {
  const now = Date.now();
  if (now - (lastPos.get(playerId) || 0) < POS_MS) return;
  lastPos.set(playerId, now);
  const zoneId = [...viewers].find(([, s]) => s.has(playerId))?.[0];
  const spec = zoneId && (!zone || zone === zoneId) && specOf(zoneId);
  if (!spec || !Array.isArray(at) || at.length !== 2 || !at.every(Number.isFinite)) return;
  where.set(playerId, { zone: zoneId, at: insideOf(spec, at), yaw: Number.isFinite(yaw) ? +yaw.toFixed(3) : 0, seat: Number.isInteger(seat) ? seat : null });
  sendPeople(zoneId).catch(() => {});
});
// A spot a client sent, kept to the room and its balcony.
function insideOf(spec, at) {
  const ring = spec.balcony?.wrap ? spec.balcony : null;
  const u = Math.max(ring ? ring.u[0] : -spec.w / 2, Math.min(ring ? ring.u[1] : spec.w / 2, at[0])), v = Math.max(spec.balcony ? -spec.balcony.d - 0.14 : 0, Math.min(ring ? ring.wrap + ring.d : spec.annex ? annexFrame(spec).v0 + spec.annex.d : spec.d, at[1]));
  return [+u.toFixed(2), +v.toFixed(2)];
}

// A JUMP they've just landed (`foot.jump` with a zone; one on the street is plugins/freelook's): sent straight on to
// everybody else in the room, whose view plays it on that body (client panels/jump-seen.js). Nobody hears of a walk
// across a room until it stops, so where they left the floor is where they are now, and their body walks there first.
const JUMP_MS = 250, JUMP_MOVED = 0.3;
const lastJump = new Map();
on('foot.jump', ({ playerId, zone, at, yaw, lead }) => {
  const p = zone ? getLivePlayer(playerId) : null, now = Date.now();
  if (!p || !['standing', 'sneaking'].includes(p.posture || 'standing') || now - (lastJump.get(playerId) || 0) < JUMP_MS) return;
  const spec = viewers.get(zone)?.has(playerId) && !aloneIn(zone) && specOf(zone);
  if (!spec || !Array.isArray(at) || at.length !== 2 || !at.every(Number.isFinite)) return;
  lastJump.set(playerId, now);
  const spot = insideOf(spec, at), was = where.get(playerId);
  if (was?.zone !== zone || Math.hypot(was.at[0] - spot[0], was.at[1] - spot[1]) > JUMP_MOVED) {
    where.set(playerId, { zone, at: spot, yaw: Number.isFinite(yaw) ? +yaw.toFixed(3) : 0, seat: null });
    sendPeople(zone).catch(() => {});
  }
  for (const id of viewers.get(zone)) if (id !== playerId && !isHiddenFrom(p, id)) sendToPlayer(id, { type: 'foot_jump', zone, who: playerId, at: spot, lead });
});

// Whether the room you're in has a Stage, for the d-pad's room button. RAM only, and sent when the
// answer changes rather than on every step, so a walk down a street sends nothing.
const told = new Map();
// a tile of the world map, where `room` opens the street on foot
function onStreet(player) { const z = getZone(player.current_zone); return z?.map_id === 'map_world' && !z.flags?.is_building; }
function tellAvail(player, force = false) {
  const on = (!!specOf(mainOf(player.current_zone)) || onStreet(player)) && !noThreeD(player);
  if (!force && told.get(player.id) === on) return;
  told.set(player.id, on);
  sendToPlayer(player.id, { type: 'room_avail', on });
}
on('player.login', ({ id }) => { const p = id ? getLivePlayer(id) : null; if (p?.current_zone) tellAvail(p, true); });

// Walking out closes your Stage and tells both rooms who's in them now.
// (An NPC walking in or out changes who's there too.)
// Going between a flat and its en-suite is walking across the same Stage, so it stays open and the
// client is told which side of the door it's on; where they stood is kept, since it's still true.
const cameIn = new Map();   // player id -> { zone, from }: the room they came into, and the one they came from
on('zone.entered', ({ actor, zone, from }) => {
  if (!actor?.id) return;
  if (isAway(getLivePlayer(actor.id))) return;   // a step in their head: the body, and the room round it, are where they were
  if (getLivePlayer(actor.id)) tellAvail({ ...actor, current_zone: zone });
  const main = mainOf(zone), was = from ? mainOf(from) : null;
  if (getLivePlayer(actor.id)) { if (from && from !== zone && getZone(from)?.map_id !== 'map_world') cameIn.set(actor.id, { zone: main, from }); else cameIn.delete(actor.id); }
  // somebody in from elsewhere: the room looks round at them (npc-life.js arrived), once they're stood somewhere
  if (was !== main && getLivePlayer(actor.id) && viewersOf(main).size) setTimeout(() => life.arrived(main, actor.id), 400).unref?.();
  // a step through a doorway: whoever's watching either room sees them walk out of one and into the other
  if (was && was !== main && walkedBy(from, zone)) noteMove(actor.id, from, zone);
  if (was && was === main) {
    if (viewersOf(main).has(actor.id)) {
      sendToPlayer(actor.id, { type: 'room_here', zone: main, here: zone });
      // the en-suite's door is worked from the side you're on now
      const p = getLivePlayer(actor.id), spec = stageSpec(main);
      if (p && spec?.annex) locksOf(p, main, spec).then((locks) => sendToPlayer(actor.id, { type: 'room_locks', zone: main, locks })).catch(() => {});
    }
    sendPeople(main).catch(() => {});
    return;
  }
  // Through a doorway to the next room of the same building: the Stage stays open on the room you're
  // in now, and `via` tells the client which doorway you came through, so it stands you inside it.
  // ⚠ AND STRAIGHT INTO ANOTHER BUILDING'S ROOM (a tunnel, a ladder up into the next shed, Gate C to the bleachers). It got only
  // the `room_close` below, so the text had you there and the picture stayed in the room you'd left (Blackdamp's Mast House, 2026-12-30).
  if (was && viewersOf(was).has(actor.id) && (sameWalk(was, main) || (walkedBy(from, zone) && buildingOfRoom(was) && buildingOfRoom(main) && specOf(main)))) {
    dropViewer(actor.id, was);
    where.delete(actor.id);
    crossInto(actor.id, main, was).catch((e) => console.error('[roomstage] crossing:', e.message));
    sendPeople(was).catch(() => {});
    return;
  }
  // Out of the street door (building-stage.md step 5): the street, on foot, in GLASS (plugins/freelook
  // answers `roomstage.street`), and the Stage stays up until that view is drawn
  const facade = was && viewersOf(was).has(actor.id) && getZone(zone)?.map_id === 'map_world' && buildingOfRoom(was) ? streetDoorOf(was, zone) : null;
  if (facade) {
    dropViewer(actor.id, was);
    where.delete(actor.id);
    sendToPlayer(actor.id, { type: 'room_close', street: true });
    emit('roomstage.street', { player: getLivePlayer(actor.id) || actor, from: was, zone, facade });
    sendPeople(was).catch(() => {});
    return;
  }
  // In off the street on foot, into a building drawn as a Stage: it opens stood in its street door
  const walker = getLivePlayer(actor.id);
  if (walker?._onFoot && from && getZone(from)?.map_id === 'map_world' && buildingOfRoom(main) && specOf(main)) {
    walker._onFoot = false;
    emit('roomstage.indoors', { player: walker, zone: main });
    crossInto(actor.id, main, streetDoorOf(main) || from).catch((e) => console.error('[roomstage] in off the street:', e.message));
    if (was) sendPeople(was).catch(() => {});
    return;
  }
  if (was && viewersOf(was).has(actor.id)) {
    dropViewer(actor.id, was);
    const p = getLivePlayer(actor.id), street = p && buildingOfRoom(was) && getZone(zone)?.map_id === 'map_world' && !getZone(zone).flags?.is_building;
    sendToPlayer(actor.id, { type: 'room_close', ...(street ? { street: true } : {}) });
    // ⚠ OUT ONTO A STREET THAT ISN'T YOUR DOOR'S (a teleport, being moved by a script). Nothing told the view, so the
    // picture stayed in the room while the text and the map were outside (The Flute, 2026-12-16): you're stood on it.
    if (street) emit('roomstage.street', { player: p, from: was, zone, facade: null });
    // ⚠ INTO A ROOM WITH NO 3-D (a cellar, a roof). `room_close` alone left the picture in the room you'd come from while
    // the text had you in the cellar, since the street view draws both (2026-12-26): plugins/freelook shuts it, and opens
    // it again when you're back somewhere it can draw.
    else if (p && !specOf(main)) emit('roomstage.textroom', { player: p, from: was, zone });
  }
  where.delete(actor.id);
  if (was) sendPeople(was).catch(() => {});
  sendPeople(main).catch(() => {});
});
// The car has settled on a floor: whoever rode it, with its Stage open, sees its doors open there.
// As the doors shut (plugins/elevator `elevator.boarded`), the view out of the window is set at the floor the car is
// going to, worked out for a stand-in rider parked there; nothing is written.
on('elevator.boarded', ({ player, car, zone, n }) => {
  (async () => {
    const p = getLivePlayer(player.id), spec = specOf(car);
    if (!p || !spec || !viewersOf(car).has(p.id) || outlookFor.get(p.id)?.zone !== car) return;
    const there = Object.create(p);
    there._elevatorAt = { n, zone, car };
    // the lobby's street is up and lined up with its glass before the doors part, not moved there as they do
    sendOutlook(p.id, car, there);
  })().catch((e) => console.error('[roomstage] ride outlook:', e.message));
});
on('elevator.parked', ({ player, car, zone }) => {
  if (!player?.id || !viewersOf(car).has(player.id)) return;
  (async () => { const p = getLivePlayer(player.id), spec = specOf(car); if (!p || !spec) return; const view = await viewPayload(p, car, spec); sendToPlayer(p.id, { ...view, via: zone, ride: true }); if (outlookFor.get(p.id)?.zone === car) sendOutlook(p.id, car, p); })()
    .catch((e) => console.error('[roomstage] lift:', e.message));
});
// The Stage in a building's entry room asks for the street outside ahead of time (client room-stage.js): the
// doorstep it would walk out onto, for plugins/freelook to send as a view to build hidden. Nothing moves anybody.
on('roomstage.warm', ({ playerId }) => {
  const p = getLivePlayer(playerId), room = p ? mainOf(p.current_zone) : null, bld = room ? buildingOfRoom(room) : null;
  if (!bld || !viewersOf(room).has(p.id)) return;
  // from the room with the street door, or from anywhere else on the walk (a lift on its way down): the building's
  // entry room is where its street door is
  const facade = streetDoorOf(room) || streetDoorOf(bld.b.entry), f = facade ? getZone(facade) : null, zone = f ? facadeStreetTile(f) : null;
  if (zone) emit('roomstage.streetwarm', { player: p, zone, facade });
});
// A room's street door: the facade its exit opens onto. Walking out never stands you on it (the
// engine's facade pass-through puts you on its street tile), so with `street` given it's the facade
// that tile is in front of.
export function streetDoorOf(roomId, street = null) {
  // a room with two ways out to the street (a boatshed's water door) has the one onto its own building's facade first
  const own = getMap(getZone(roomId)?.map_id)?.parent_zone_id;
  const out = Object.values(getZone(roomId)?.exits || {}).flat();
  for (const id of own && out.includes(own) ? [own, ...out.filter((x) => x !== own)] : out) {
    const f = getZone(id);
    if (f?.map_id !== 'map_world') continue;
    if (!street || id === street || facadeStreetTile(f) === street) return id;
  }
  return null;
}
async function crossInto(playerId, zoneId, via) {
  const p = getLivePlayer(playerId), spec = specOf(zoneId);
  if (!p || !spec || noThreeD(p)) { sendToPlayer(playerId, { type: 'room_close' }); return; }
  let set = viewers.get(zoneId);
  if (!set) viewers.set(zoneId, (set = new Set()));
  set.add(playerId);
  await life.settleIn(zoneId);
  const view = await viewPayload(p, zoneId, spec);
  // ⚠ GONE AGAIN WHILE IT WAS BEING PUT TOGETHER: somebody who stepped straight back out was stood in the room once more,
  // with the server holding them on the street (2026-12-16)
  if (mainOf(getLivePlayer(playerId)?.current_zone) !== mainOf(zoneId)) { dropViewer(playerId, zoneId); return; }
  sendToPlayer(playerId, { ...view, via });
  sendPeople(zoneId).catch(() => {});
}
// somebody has gone down where they stood, or got up again: knocked out, or away on a dissociative (plugins/trip). `zone`
// is where the body is, which for the second isn't their current zone.
on('body.rest', ({ zone }) => { if (zone) sendPeople(mainOf(zone)).catch(() => {}); });
for (const e of ['being.knockedOut', 'being.cameRound']) on(e, ({ being }) => { const z = being && (being.zone_id || bodyZoneOf(being)); if (z) sendPeople(mainOf(z)).catch(() => {}); });
on('posture.changed', ({ player }) => { if (player?.current_zone) sendPeople(mainOf(player.current_zone)).catch(() => {}); });
on('player.logout', ({ id }) => {
  if (!id) return;
  for (const [zoneId, set] of [...viewers]) if (set.has(id)) { dropViewer(id, zoneId); sendPeople(zoneId).catch(() => {}); }
  where.delete(id); lastPos.delete(id); lastJump.delete(id); told.delete(id); cameIn.delete(id); outlookFor.delete(id); acts.forget(id); lastLayout.delete(id);
});

// What a player is doing with their hands (acts.js): their own first-person ritual says so as it goes, and a dose
// taken from the log plays its route once. Everybody else with the room open sees it.
on('room.act', (msg) => acts.fromClient(msg));
on('player.drugUsed', (e) => acts.fromDose(e));

// `roompack`: the Pack, ROOM's inventory and paper doll (pack.js)
export const commands = { room: cmdRoom, arrange: cmdArrange, roompack: cmdRoomPack };

await loadRugs().catch((e) => console.error(`[roomstage] room rugs failed to load: ${e.message}`));
await loadDecor().catch((e) => console.error(`[roomstage] room decor failed to load: ${e.message}`));
await loadPlants().catch((e) => console.error(`[roomstage] room plants failed to load: ${e.message}`));

// On prod the plans are made here, at boot, not inside the first player's sign-in: half a second at full speed is
// several on the free instance, with everyone's loop held. Production only, as the road network's is (plugins/trucking).
if (process.env.NODE_ENV === 'production') {
  const t0 = Date.now();
  try { streetDoorsNear(0, 0, 0); console.log(`  ⇢ building plans made at boot: ${new Set(plans.values()).size} in ${Date.now() - t0} ms`); }
  catch (e) { console.error('[roomstage] plans at boot failed (the first caller makes them instead):', e.message); }
  // …and then the rooms' layouts (layKept), a building every couple of seconds once the server's up: the Solenne alone is
  // a quarter of a second at full speed, which fell on whoever first walked down Meltwater Row
  const todo = new Set((doorList || []).map((d) => d.gx + ',' + d.gy));
  const next = () => {
    const [at] = todo;
    if (!at) return;
    todo.delete(at);
    const [x, y] = at.split(',').map(Number);
    try { buildingRoomsNear(x, y, 0); } catch (e) { console.error(`[roomstage] rooms at ${at} not laid out ahead: ${e.message}`); }
    setTimeout(next, 2000).unref();
  };
  setTimeout(next, 10000).unref();
}

// a box's count on every open, put and take (fill.js); the view is only read, never changed
export const hooks = {
  // what an NPC is dressed for now, so the examine line names what the Stage draws them in (commands/world.js)
  'npc.dressedFor': (n) => (n?._showering ? 'bath' : n?.zone_id ? occasionOf(n, n.zone_id) : null),
  'container.view': ({ view }) => { const moved = noteView(view); if (moved.length) sendFills(moved); },
};

export const _test = { peopleIn, roomPieces, locksOf, nearDoors, seesInto, byDoorway, seenFrom, sightSweep, peeks, setSyncFiles: (on) => { syncFiles = !!on; }, adminHere, noteMove, movesOf, acts,powerOf, occasionOf, dressedAs, wearSweep, buildingOfRoom, clearBuildings, stageSpec, nextDoor, watchersOf, tellAvail, told, life, watching, viewers, where, roomPieces, specOf, viewPayload, locksOf, lockSweep, peopleIn, beastsIn, resolveSpot, parseArrange, annexOf, mainOf, outlookOf, outlookPayload, layKept,
  // each building's street door and what its entry room is sent for the lock on it
  streetLocks: () => { streetDoorsNear(0, 0, -1); return doorList.map((d) => { const e = d.bld.b.entry; return { entry: e, facade: d.fid, locks: lockedWays(e, stageSpec(e)).filter((w) => w.o.to === d.fid).map((w) => plainLock(e, w)) }; }); } };
