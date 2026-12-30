// THE SEAT, FROM THE SERVER'S SIDE.
//
// The client steps podracer-model.js at frame rate and reports four times a second; the server keeps
// the row and checks the report against an envelope. The powerboat's helm.js is the pattern, with
// one thing it lacks: a position check. A boat on open water is bounded by the water; a racer on
// hardpan is bounded by nothing, so a report that moved further than the racer could have is
// refused and the client is put back.
//
// The server trusts only the pod's position. The turbines' offset from it is for drawing other
// players' racers and is clamped to the length of the cables.
//
// WHERE IT MAY GO: anywhere there is ground, and nowhere there is not. There is no box. A racer in
// a region runs on the region's placed tiles; past a road mouth on the rim it is on the void
// highway, the same corridor the trucks drive, through the same code (plugins/trucking/state.js:
// `providerFor` says what is under it, `reconcileCorridor` where that is along the road and which
// room, `walkToNode` walks the player down the crossing, `landOn` steps off at either end). The
// racer has two legs like a rig does, `city` and `corridor`, and the ground test is the leg's
// provider. A report over no ground at all is refused as `edge`; a report off the placed map where a
// void begins is the racer leaving the world, and the crossing is launched under it.

import { query } from '../../server/models/db.js';
import { sendToPlayer } from '../../server/engine/messaging.js';
import { getZone, getAllZones, getMinimapData, addPlayerToZone, removePlayerFromZone } from '../../server/engine/world.js';
import { dispatchAction } from '../../server/engine/actions.js';
import { applyStrikeToPlayer } from '../../server/engine/combat.js';
import { handlePlayerDeath } from '../../server/engine/gameLoop.js';
import { describeZone } from '../../server/engine/commands/describe.js';
import { prefersTextMinigamesOrDefault, prefersLoggedPanelsOrDefault } from '../../server/engine/presentation.js';
import { getFlag, setFlag } from '../../server/engine/flags.js';
import { mapWindow, skyState, worldContactsNear, skylineNear, nearbyRegions, farRoadsNear, FAR_ROAD_R, surfaceAt } from '../flight/state.js';
import { streetActors } from '../../server/engine/street-actors.js';
import { PODRACER_TYPES } from '../../client/game/js/panels/podracer-model.js';
import { IN_POUND, isOpenTile, leaveSeat as outOnFoot, noteParked, noteGone, noteTaken, registerVehicleExit, stoodAt } from '../../server/engine/vehicle-access.js';
import { planRunOn, landStops, runOn, runOnLoss } from '../../server/engine/vehicle-runon.js';
import { MPH_MS, TILE_M } from '../../client/shared/world-scale.js';
import { typeOf, isLot, isGarage, rowEng, rowCables, rowBinder, recoverFee, racerLiveryOf, hireOf, hireLeft, sweepHires, racerPanel, rowKit, paramsOf } from './lot.js';
import { adjustCredits } from '../../server/engine/economy.js';
// The crossing and the road over it, read where the trucks read them. voidwalking owns the rooms;
// trucking owns the tarmac and the leg a vehicle rides along it.
import { launchCrossing, voidGateOf, crossingInfo, crossingChain, crossingDest } from '../voidwalking/index.js';
import { joinCorridor, providerFor, reconcileCorridor, walkToNode, landOn, unbog } from '../trucking/state.js';
import { corridorLocate, corridorPos, sOfNode } from '../trucking/corridor.js';
// A cycle with index.js, safe because `rigs` and `seated` are only read inside function bodies.
import { rigs, seated, racerContactsNear } from './index.js';
import { startTextPod, stopTextPod } from './texthelm.js';

export const RADIUS = 20;               // must match RAD in client/game/js/panels/podracer-view.js
// Backing to the gate you came in by leaves by it, once you have been further out than this.
const RETREAT_ARM = 2;
const FLUSH_MS = 10_000;
const CONTACT_PUSH_MS = 1000;
const ACTOR_PUSH_MS = 2000;
// How much faster than its top speed a report may claim to have moved, plus a tile of slack for
// rounding and a recentre landing between two packets.
const JUMP_SLACK = 1.5, JUMP_TILES = 1;
// The longest gap between packets the check will scale up to. A tab that was hidden for a minute
// has not earned a minute of travel.
const JUMP_MAX_S = 3;
const STOP_MPH = 5;                     // parking needs it all but stopped
const TAUGHT = 'podracer_taught';

const clamp01 = (v) => Math.max(0, Math.min(1, Number(v ?? 1)));
const say = (pid, message) => sendToPlayer(pid, { type: 'emote', message });
const dim = (t) => `<span class="text-dim">${t}</span>`;

/**
 * What is under a racer, tile by tile: the leg's provider. In a region that is the placed world, and
 * near a road mouth the approach composes the highway it leads to, so the tarmac is there before you
 * reach the rim. On the corridor it is the road, its verge and the world underneath. A racer with no
 * leg yet (the pure envelope tests build one from a bare position) gets the placed world.
 */
export function groundFor(rig) { return rig?.leg ? providerFor(rig) : surfaceAt; }
// The racer's flat-out in tiles a second, with the envelope's slack: the odometer clamp on the road.
const racerTilesPerSec = (p) => (envelopeMph(p) / p.tileMph) * JUMP_SLACK;
// The fastest a racer's row lets it go: its top speed, and more with injectors bigger than the
// factory's, whose boost holds a higher terminal (thrust goes as the square of the speed).
export const envelopeMph = (p) => p.topSpeed * Math.sqrt(Math.max(1, (p.boost ?? 1.5) / 1.5));


// ── The bay ────────────────────────────────────────────────────────────────────
//
// A racer kept in a lot room comes out through the building's bay door: it starts on the facade
// tile, inside the shed, facing out the way the door faces (`flags.entrance`), and you drive it out
// onto the yard. The truck's own arrangement (`drive` mounts the rig inside the bay). Driven back
// onto that door and parked, it goes back up on the blocks in the lot room.
const HEADING_OF = { north: 0, east: 90, south: 180, west: 270 };
let _bays = null;
// 'x,y' of each garage's bay door, to the garage room: every lot, and every truck depot's bay room
// (lot.js isGarage), so a racer parks in any shed a truck does. Lots go in first and keep their
// door: the Deadleg's racer bay and its truck shed share one, and a racer parked there goes to the
// racer bay. Content, so built once.
function bays() {
  if (_bays) return _bays;
  _bays = new Map();
  const garages = getAllZones().filter(isGarage).sort((a, b) => isLot(b) - isLot(a));
  for (const z of garages) {
    const door = getZone(z.flags.world_exit_zone || z.parent_zone);
    const key = door && door.map_id === 'map_world' ? door.grid_x + ',' + door.grid_y : null;
    if (key && !_bays.has(key)) _bays.set(key, z.id);
  }
  return _bays;
}
export const _forgetBays = () => { _bays = null; };
/** Every bay door, as world tiles: where the text helm's `pod home` steers for. */
export function bayDoors() { return [...bays().keys()].map((k) => { const [x, y] = k.split(',').map(Number); return { x, y }; }); }
/** The lot room whose bay door is the tile under (x, y), or null. */
export function bayLotAt(x, y) { return bays().get(Math.round(x) + ',' + Math.round(y)) || null; }

/** Where a racer starts, in world tiles and degrees, or null if it cannot be started where it is. */
export function startOf(row) {
  const zone = getZone(row.park_zone);
  if (!zone) return null;
  if (isGarage(zone)) {
    const door = getZone(zone.flags.world_exit_zone || zone.parent_zone);
    if (!door || door.map_id !== 'map_world') return null;
    return { x: door.grid_x, y: door.grid_y, heading: HEADING_OF[door.flags?.entrance] ?? 180, bay: zone.id };
  }
  // Any placed tile in any region. A crossing room has no grid and is mounted from the road instead
  // (mountRacer, below).
  if (zone.map_id !== 'map_world' || zone.grid_x == null) return null;
  return { x: zone.grid_x, y: zone.grid_y, heading: Number(row.custom_data?.heading) || 0, bay: null };
}

async function seatedRow(player) {
  const id = seated.get(player.id);
  if (!id) return null;
  // Not guarded on the owner: somebody who took an unlocked racer is sitting in it too, and
  // mountRacer has already decided they may (vehicle-access.js boardCheck).
  const r = await query('SELECT * FROM podracers WHERE id = $1', [id]);
  return r.rows[0] || null;
}

function farOf(x, y) {
  return { skyline: skylineNear(x, y, RADIUS), regions: nearbyRegions(x, y), roads: farRoadsNear(x, y, FAR_ROAD_R) };
}

export function seatContext(row, at, playerId, rig = null) {
  const sky = skyState(at.x, at.y) || {};
  return {
    name: row.name || typeOf(row.type_id)?.name || 'racer',
    typeId: row.type_id,
    gx: at.x, gy: at.y,
    heading: at.heading ?? (Number(row.custom_data?.heading) || 0),
    map: mapWindow({ grid_x: at.x, grid_y: at.y }, RADIUS, groundFor(rig)),
    // The type's row with the kit fitted (lot.js paramsOf): the numbers the seat steps.
    params: paramsOf(row), kit: rowKit(row),
    hull: clamp01(row.condition), fuel: clamp01(row.fuel), eng: rowEng(row), cables: rowCables(row), binder: rowBinder(row),
    recoverFee: typeOf(row.type_id) ? recoverFee(typeOf(row.type_id)) : 0,
    livery: racerLiveryOf(row),
    hour: sky.hour, weather: sky.weather, moon: sky.moon, wind: sky.wind,
    wxField: sky.field || null, wxGround: sky.ground || null, wxEvent: sky.event || null,
    contacts: worldContactsNear(at.x, at.y, 26, 'pod_' + playerId),
    ...farOf(at.x, at.y),
    actors: streetActors(at.x, at.y, RADIUS, playerId),
  };
}

// ── Climbing in ────────────────────────────────────────────────────────────────
export async function mountRacer(player, row) {
  const t = typeOf(row.type_id);
  if (!t) return { type: 'error', message: 'That racer is a type the yard no longer knows how to start.' };
  if (row.custom_data?.towed) return { type: 'error', message: IN_POUND };
  let at = startOf(row);
  // Left on the highway: the row's park_zone is the crossing room you are standing in, and the racer
  // goes back onto the road at that room, as a truck does (trucking's mountOnCrossing).
  const road = !at && player._crossing && row.park_zone === player.current_zone ? roadJoinFor(player) : null;
  if (!at && !road) return { type: 'error', message: 'It is not sitting anywhere it could be started from.' };
  if (hireOf(row) && hireLeft(row) <= 0) {
    await sweepHires(player.id);
    return { type: 'error', message: 'The hire has run out. The yard has taken it back.' };
  }
  if (clamp01(row.condition) <= 0) return { type: 'error', message: 'The pod is wrecked. The yard can rebuild it: <b>podracer service</b>.' };
  if (rowEng(row).every((e) => e <= 0)) return { type: 'error', message: 'Both turbines are dead. <b>podracer service</b> in the yard.' };
  if (clamp01(row.fuel) <= 0) return { type: 'error', message: 'The tank is dry. <b>podracer service</b> in the yard fills it.' };
  if (!rowBinder(row)) {
    return { type: 'error', message: isLot(getZone(row.park_zone))
      ? 'The binder is torn out. The turbines will not light without it: <b>podracer service</b> welds a new one in.'
      : 'The binder is torn out and it is going nowhere. The racer bay at the Deadleg can send the flatbed: <b>podracer recover</b>.' };
  }
  seated.set(player.id, row.id);
  // on a street, from where it was left and not the middle of the tile
  const left = at && !at.bay ? stoodAt('racer', row.id, row.park_zone) : null;
  if (left) at = { ...at, x: left.x, y: left.y };
  // Off the tile, and if it wasn't yours, that is somebody seeing you take it.
  noteGone('racer', row.id);
  noteTaken(player, { kind: 'racer', id: row.id, ownerId: row.owner_id, zoneId: row.park_zone, name: row.name || t.name });
  svcState.delete(player.id);
  // The live racer, seeded now rather than on the first report, so its leg is known from the first
  // map the seat is sent: the approach road is in that window.
  const rig = seedRig(player, row.id, row);
  if (road) {
    joinCorridor(rig, { ...road, speedCap: Infinity });
    const i = rig.chain.indexOf(player.current_zone);
    if (i > 0) { rig.node = i; rig.s = sOfNode(rig.route, i); rig.sMax = rig.s; }
    const pp = corridorPos(rig.route, rig.s, 0);
    rig.x = pp.x; rig.y = pp.y; rig.heading = pp.heading; rig.zoneId = player.current_zone;
    at = { x: rig.x, y: rig.y, heading: rig.heading, bay: null, road: true };
  } else {
    rig.x = at.x; rig.y = at.y; rig.heading = at.heading;
    rig.zoneId = surfaceAt(Math.round(at.x), Math.round(at.y))?.id || null;
  }
  const line = at.bay
    ? 'The yard lets the racer down off the blocks in the shed door, turbines out at the hardpan. You climb into the pod and pull the straps over your shoulders.'
    : at.road
      ? 'You climb back into the pod where you left it, on the shoulder of the highway. The turbines are cold.'
      : 'You climb down into the pod and pull the straps over your shoulders. The turbines are cold.';
  // The text rungs drive the same racer by orders (texthelm.js). The rung is read here, once, and
  // latched on the run: the tick never asks.
  if (await prefersTextMinigamesOrDefault(player)) {
    startTextPod(player, row, at, (await prefersLoggedPanelsOrDefault(player)) ? 'log' : 'textgames');
    sendToPlayer(player.id, { type: 'podracer_close' });
    return { type: 'emote', message: line
      + ` <span class="text-dim">Heading ${Math.round(at.heading ?? 0)}. <b>pod start</b> lights the turbines, <b>pod half</b> or <b>pod full</b> for thrust, <b>pod 270</b> to steer for a heading, <b>pod look</b> for what is round you, <b>pod park</b> to climb out. <b>pod help</b> has every order.</span>` };
  }
  const first = !(await getFlag('player', TAUGHT, player));
  sendToPlayer(player.id, { type: 'podracer_close' });
  sendToPlayer(player.id, { type: 'podracer_sim', ...seatContext(row, at, player.id, rig), first });
  return { type: 'emote', message: line };
}

// The crossing you are standing in, as the arguments joinCorridor takes, or null. The first limb
// offered from this mouth; the wheels take another at the fork.
function roadJoinFor(player) {
  const instanceId = player._crossing?.instanceId;
  const info = instanceId ? crossingInfo(instanceId) : null;
  const destKey = info?.dests?.[0]?.key;
  const chain = destKey ? crossingChain(instanceId, destKey) : [];
  if (!chain.length) return null;
  return { instanceId, destKey, voidKey: info.voidKey, window: info.window, chain,
    dest: crossingDest(instanceId, destKey), trunk: info.trunk };
}

// ── The telemetry ──────────────────────────────────────────────────────────────
//
// podsync x y heading speed hull engL engR fuel leverL leverR cables binder ex ey eh
//   cables is a bitmask, bit 0 the left cable intact, bit 1 the right
//   binder is 1 while the binder holds
//   ex ey eh are the turbines' centre and heading, for other players' screens
//
// Pure, so the regress suite can drive it without a socket. Returns { ok, rig } or { ok: false, why }.
// `at` is the ground: the leg's provider (groundFor). A report over nothing is `edge`: the client
// already treats a tile with no ground as rock, so a report there is a client that disagrees with
// the server about where the world is, and the server wins.
export function checkSync(was, n, now, p, at = groundFor(was)) {
  const [x, y, heading, speed, hull, engL, engR, fuel, leverL, leverR, cables, binder, ex, ey, eh] = n;
  if (!at(Math.round(x), Math.round(y))) return { ok: false, why: 'edge' };
  if (Number.isFinite(was.x) && Number.isFinite(was.y) && was.at) {
    const dt = Math.min(JUMP_MAX_S, Math.max(0, (now - was.at) / 1000));
    const reach = (envelopeMph(p) / p.tileMph) * dt * JUMP_SLACK + JUMP_TILES;
    if (Math.hypot(x - was.x, y - was.y) > reach) return { ok: false, why: 'jump' };
  }
  const keep = (a, b) => Math.max(0, Math.min(clamp01(a), clamp01(b)));
  // The turbines' offset from the pod can be no longer than everything between them.
  const maxSep = (p.podHalfLen + p.cableLen + p.cableV + p.halfSpan) * 1.15;
  let ox = ex - x, oy = ey - y;
  const sep = Math.hypot(ox, oy);
  if (!(sep <= maxSep)) { const k = sep > 0 ? maxSep / sep : 0; ox *= k; oy *= k; }
  const rig = {
    ...was,
    x: +x.toFixed(3), y: +y.toFixed(3),
    heading: ((Math.round(heading) % 360) + 360) % 360,
    speed: Math.max(0, Math.min(envelopeMph(p) * 1.2, Math.round(speed))),
    hull: keep(was.hull, hull),
    eng: [keep(was.eng?.[0], engL), keep(was.eng?.[1], engR)],
    fuel: keep(was.fuel, fuel),
    lever: [clamp01(leverL), clamp01(leverR)],
    // Once snapped, a cable stays snapped, and once torn, the binder stays torn, until the yard.
    cables: [(was.cables?.[0] !== false) && !!(cables & 1), (was.cables?.[1] !== false) && !!(cables & 2)],
    binder: was.binder !== false && !!binder,
    ex: +(x + ox).toFixed(3), ey: +(y + oy).toFixed(3),
    eh: ((Math.round(eh) % 360) + 360) % 360,
    at: now,
  };
  return { ok: true, rig };
}

export async function cmdPodSync(args = [], raw, player, broadcast) {
  const id = seated.get(player.id);
  if (!id) return null;
  const n = args.map(Number);
  if (n.length < 15 || n.some((v) => !Number.isFinite(v))) return null;
  const was = rigs.get(player.id) || await seedRig(player, id);
  if (!was) return null;
  const p = was.p || PODRACER_TYPES[was.typeId] || PODRACER_TYPES.podracer;
  const now = Date.now();
  const res = checkSync(was, n, now, p, groundFor(was));
  if (!res.ok) {
    // Put the client back where the server last believed it was.
    if (Number.isFinite(was.x)) sendToPlayer(player.id, { type: 'podracer_ctx', snap: { x: was.x, y: was.y, heading: was.heading } });
    return null;
  }
  const rig = res.rig;
  rigs.set(player.id, rig);
  // Where that puts it in the world: the tile under it, or the room along the road, or off the map
  // and onto the highway. A move the server made (the shoulder, the far gate) is snapped on the client.
  const moved = await trackRacer(player, rig, was.at ? now - was.at : 0, p, broadcast);
  if (!seated.has(player.id)) return null;
  if (moved.snap) sendToPlayer(player.id, { type: 'podracer_ctx', snap: { x: rig.x, y: rig.y, heading: rig.heading } });

  const cx = Math.round(rig.x), cy = Math.round(rig.y);
  if (!Number.isFinite(rig.mapX)) { rig.mapX = cx; rig.mapY = cy; }
  else if (Math.abs(cx - rig.mapX) > 8 || Math.abs(cy - rig.mapY) > 8 || moved.remap) {
    rig.mapX = cx; rig.mapY = cy;
    const sky = skyState(cx, cy) || {};
    sendToPlayer(player.id, { type: 'podracer_ctx', gx: cx, gy: cy, map: mapWindow({ grid_x: cx, grid_y: cy }, RADIUS, groundFor(rig)),
      hour: sky.hour, weather: sky.weather, wxField: sky.field || null, wxGround: sky.ground || null,
      contacts: worldContactsNear(cx, cy, 26, 'pod_' + player.id), ...farOf(cx, cy),
      actors: streetActors(cx, cy, RADIUS, player.id) });
    rig.actAt = Date.now(); rig.conAt = Date.now();
  } else if (Date.now() - (rig.actAt || 0) > ACTOR_PUSH_MS) {
    rig.actAt = Date.now();
    sendToPlayer(player.id, { type: 'podracer_ctx', actors: streetActors(rig.mapX, rig.mapY, RADIUS, player.id) });
  }
  if (Date.now() - (rig.conAt || 0) > CONTACT_PUSH_MS) {
    rig.conAt = Date.now();
    sendToPlayer(player.id, { type: 'podracer_ctx', contacts: worldContactsNear(rig.x, rig.y, 26, 'pod_' + player.id) });
  }
  svcTick(player, rig);
  if (Date.now() - (rig.flushed || 0) > FLUSH_MS) await flushRig(rig);
  return null;
}

// ── Where the racer is, in the world ───────────────────────────────────────────
//
// Run after every accepted report, from the seat's sync and the text helm's tick alike. In a region
// it notes the tile under the racer; off the placed map it launches the crossing; on the corridor it
// derives the odometer and the room from the position, as the trucks do (reconcileCorridor), walks
// the player down the crossing, takes the fork with the wheels, and steps off at either end.
// Returns { snap, remap }: snap when the server moved the racer and the client must follow, remap
// when the ground under it changed kind and the map window must be dealt again.
export async function trackRacer(player, rig, dtMs, p, broadcast) {
  const cx = Math.round(rig.x), cy = Math.round(rig.y);
  if (rig.leg !== 'corridor') {
    const cell = surfaceAt(cx, cy);
    if (cell) { rig.zoneId = cell.id; return { snap: false }; }
    return leaveTheMap(player, rig, broadcast);
  }
  const chainBefore = rig.chain;
  const r = reconcileCorridor(rig, Math.max(1, dtMs), racerTilesPerSec(p));
  if (r.bogged) {
    // No road has it. Over placed ground that is a region, and the racer is in it; over nothing it
    // is put back on the shoulder, facing down the road, stopped.
    const cell = surfaceAt(cx, cy);
    if (cell?.grid_x != null) return settle(player, rig, cell, 'The road lets go of you and there is placed ground under the turbines again.');
    unbog(rig);
    say(player.id, '<span class="text-amber">The turbines dig into soft waste and the pod slews round behind them. It takes a long while to haul it back onto the graded road.</span>');
    return { snap: true };
  }
  // ⚠ Both ends are checked every report, not only on `moved`: the node stops changing in the last room.
  if (rig.s >= rig.route.L - 1) return arriveRacer(player, rig);
  if (rig.s <= 0.5 && (rig.sMax || 0) > RETREAT_ARM) return retreatRacer(player, rig);
  if (r.tookFork) {
    say(player.id, `<span class="text-amber">The turbines find the other road and hold it. You are on the ${r.tookFork.name} limb now.</span> ${dim('Steer back across if that was not what you meant.')}`);
  }
  if (r.moved) {
    // ONE ROOM AT A TIME, however many the report crossed, and back through the old limb to the
    // shared trunk when the wheels took the fork (walkToNode says why). A room still missing after
    // that is an instance torn down under the racer: out of the seat, where you stand.
    const zone = await walkToNode(player, rig, r.node, r.tookFork ? chainBefore : null);
    if (!zone || player.current_zone !== zone.id) { await parkRacer(player, broadcast, true); return { snap: false }; }
    rig.zoneId = zone.id;   // the room you are in now: where parking out here leaves you
    if (rig.trunk && r.node === rig.trunk - 1) {
      const info = crossingInfo(rig.instanceId);
      const others = (info?.dests || []).filter((d) => d.key !== rig.destKey);
      if (others.length) {
        say(player.id, '<span class="text-amber">A junction: the graded road splits round a stand of dead pylons and both halves go on being road.</span> '
          + dim(`You are on the ${info.dests.find((d) => d.key === rig.destKey)?.heading || 'far'} side of it. ${others.map((d) => `<b>${d.heading}</b>`).join(', ')} the other way: steer onto it.`));
      }
    }
    sendToPlayer(player.id, { type: 'zone_event', message: dim(`(${zone.name})`), minimap: getMinimapData(zone.id, 8, player) });
  }
  return { snap: false };
}

// ── The rim: region to corridor ────────────────────────────────────────────────
//
// The racer is off the placed map. Behind a road mouth there is a void, and leaving the world there
// is the same event as walking off the edge, so it goes through voidwalking's own launchCrossing and
// the racer lays its road over the chain that produced, as a truck does. Anywhere else the map
// simply ends: the racer is stopped on the last tile and the client follows.
async function leaveTheMap(player, rig, broadcast) {
  const from = getZone(rig.zoneId);
  const gate = from && voidGateOf(from);
  const back = () => {
    if (from?.grid_x != null) { rig.x = from.grid_x; rig.y = from.grid_y; }
    rig.speed = 0;
    return { snap: true };
  };
  if (!gate || player._crossing) {
    say(player.id, '<span class="text-amber">The ground runs out. Past the last of the hardpan nobody has made a way across.</span>');
    return back();
  }
  // The crossing hangs off the tile you leave from, so stand on it first. RAM only: the launch writes
  // the row with the room it puts you in.
  if (player.current_zone !== from.id) {
    removePlayerFromZone(player.id, player.current_zone);
    addPlayerToZone(player.id, from.id);
    player.current_zone = from.id;
  }
  const px = rig.x, py = rig.y, ph = rig.heading, speed = rig.speed;
  await launchCrossing(player, gate, broadcast, null);
  const road = roadJoinFor(player);
  if (!road) {
    say(player.id, '<span class="text-amber">The road out of here goes nowhere anyone has charted.</span>');
    return back();
  }
  joinCorridor(rig, { ...road, speedCap: Infinity });
  // The racer stays exactly where it reported if the road has it there; otherwise it starts at the
  // gate. A truck leaves the world at a crawl and is re-seated; a racer leaves it at speed, and being
  // moved under the driver at 250 mph is a crash the server caused.
  const hit = corridorLocate(rig.route, px, py);
  let snap = true;
  if (hit) {
    rig.x = px; rig.y = py; rig.heading = ph;
    rig.s = Math.max(0, Math.min(rig.route.L, hit.s)); rig.sMax = rig.s;
    rig.t = Math.max(-rig.route.R, Math.min(rig.route.R, hit.t));
    snap = false;
  }
  rig.speed = speed;
  rig.zoneId = player.current_zone;
  const info = crossingInfo(road.instanceId);
  const aimed = info?.dests?.find((d) => d.key === road.destKey);
  say(player.id, '<span class="text-amber">The last of the placed ground goes under the turbines and the map ends. The road does not.</span>'
    + (aimed ? `\n${dim(`Running for ${aimed.heading}.${(info.dests?.length || 0) > 1 ? ` The road forks ${info.trunk} rooms out: steer onto the limb you want.` : ''}`)}` : ''));
  return { snap, remap: true };
}

// ── Either end of the road ─────────────────────────────────────────────────────
//
// Off the corridor and onto a placed tile, through the shared landOn: the player is moved and the
// instance torn down by the event it fires. The racer keeps the pose it reported if that pose is
// over placed ground, and is put on the tile if not.
async function settle(player, rig, zone, line) {
  const px = rig.x, py = rig.y, ph = rig.heading;
  await landOn(player, rig, zone);
  const over = surfaceAt(Math.round(px), Math.round(py));
  if (over) { rig.x = px; rig.y = py; rig.heading = ph; rig.zoneId = over.id; }
  say(player.id, `<span class="text-green">${line}</span>`);
  return { snap: !over, remap: true };
}
async function arriveRacer(player, rig) {
  const dest = rig.dest && getZone(rig.dest);
  if (!dest || dest.grid_x == null) { await parkRacer(player, null, true); return { snap: false }; }
  return settle(player, rig, dest, 'The haze thins and there is a town in it: low buildings, lights somebody pays for. The turbines are over placed ground again.');
}
async function retreatRacer(player, rig) {
  const info = rig.instanceId ? crossingInfo(rig.instanceId) : null;
  const home = info && getZone(info.originZone);
  if (!home || home.grid_x == null) { await parkRacer(player, null, true); return { snap: false }; }
  return settle(player, rig, home, 'The waste lets go and the rim comes back up out of the dust, from the wrong side. You are where you started.');
}

// ── The bay overlay ────────────────────────────────────────────────────────────
//
// Stopped on a bay door, the counter's payload goes onto the seat as its overlay (`service: 'bay'`):
// the depot standard's bay, the truck's `pushBayService` and the marina's `svcTick`. It only says
// where the payload goes; every button on it is still a verb. Pushed on a change, never per sync.
export const svcState = new Map();
const BAY_STOP_MPH = 3;
function svcTick(player, rig) {
  const lot = rig.speed <= BAY_STOP_MPH ? bayLotAt(rig.x, rig.y) : null;
  const cur = svcState.get(player.id) || null;
  if (cur === lot) return;
  if (lot) { svcState.set(player.id, lot); pushBay(player, lot).catch(() => {}); }
  else { svcState.delete(player.id); sendToPlayer(player.id, { type: 'podracer_service_close' }); }
}
export async function pushBay(player, lotId = svcState.get(player.id)) {
  if (!lotId || await prefersLoggedPanelsOrDefault(player)) return false;
  const panel = await racerPanel(player, lotId, { seatedId: seated.get(player.id) || null });
  if (!panel) return false;
  sendToPlayer(player.id, { ...panel, service: 'bay', serviceId: seated.get(player.id) || null });
  return true;
}

// The live racer from its row. Given the row it is sync (mountRacer has one); without, it is read.
function seedRig(player, racerId, row = null) {
  const build = (b) => {
    const rig = {
      playerId: player.id, racerId: b.id, typeId: b.type_id, name: b.name || 'racer',
      hull: clamp01(b.condition), fuel: clamp01(b.fuel), eng: rowEng(b), cables: rowCables(b), binder: rowBinder(b),
      livery: racerLiveryOf(b),
      // The kit and the row it makes: what the envelope checks this racer against.
      kit: rowKit(b), p: paramsOf(b),
      x: null, y: null, heading: 0, speed: 0, lever: [0, 0],
      leg: 'city', zoneId: null,
      flushed: Date.now(),
    };
    rigs.set(player.id, rig);
    return rig;
  };
  if (row) return build(row);
  return query('SELECT * FROM podracers WHERE id = $1', [racerId]).then((r) => (r.rows[0] ? build(r.rows[0]) : null));
}

export async function flushRig(rig) {
  if (!rig?.racerId) return;
  rig.flushed = Date.now();
  await query(
    `UPDATE podracers SET condition = $2, fuel = $3,
       custom_data = jsonb_set(jsonb_set(jsonb_set(COALESCE(custom_data, '{}'::jsonb), '{eng}', $4::jsonb), '{cables}', $5::jsonb), '{binder}', to_jsonb($6::boolean))
     WHERE id = $1`,
    [rig.racerId, rig.hull, rig.fuel, JSON.stringify(rig.eng), JSON.stringify(rig.cables), rig.binder !== false]);
}

// ── Where you climb out ────────────────────────────────────────────────────────
//
// The nearest tile to (x, y) a person can stand on: a placed zone that is not a building facade and
// not high ground. Searched outward in rings, so a racer stopped against a cliff leaves you at its
// foot. On the corridor there is no placed tile and the answer is the crossing room (parkRacer).
export function standTileNear(x, y) {
  const cx = Math.round(x), cy = Math.round(y);
  for (let r = 0; r <= 4; r++) {
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
      const c = surfaceAt(cx + dx, cy + dy);
      if (!c?.id) continue;
      const t = c.flags?.terrain;
      if (c.flags?.building_type || t === 'cliff' || t === 'plateau' || t === 'water') continue;
      return c.id;
    }
  }
  return null;
}

async function leaveSeat(player, rig, zoneId, line, broadcast) {
  stopTextPod(player.id);
  seated.delete(player.id);
  rigs.delete(player.id);
  // On foot beside it (vehicle-access.js), or in a shed, whose counter opens
  outOnFoot(player, 'podracer_sim_close', zoneId, rig && Number.isFinite(rig.x) ? { at: { x: rig.x, y: rig.y, hdg: rig.heading || 0 }, side: 2 } : {});
  if (zoneId && player.current_zone !== zoneId) {
    await dispatchAction({ type: 'TELEPORT', actor: player, params: { zone_id: zoneId }, context: { broadcast } }).catch(() => {});
  }
  const zone = zoneId ? getZone(zoneId) : null;
  if (!zone) return { type: 'emote', message: line };
  return { type: 'move', message: `<span class="text-cyan">${line}</span>\n${await describeZone(zone, player)}`,
    zone: zoneId, minimap: getMinimapData(zoneId, 8, player) };
}

// Where a stopped racer leaves you: the lot behind a bay door, the crossing room on the corridor
// (the racer is parked in that room, and comes back out of it with `podracer`), or the nearest
// standable tile.
function restingZone(row, rig) {
  if (rig && Number.isFinite(rig.x)) {
    const bay = bayLotAt(rig.x, rig.y);
    if (bay) return { bay, zoneId: bay };
    if (rig.leg === 'corridor' && getZone(rig.zoneId)) return { bay: null, zoneId: rig.zoneId };
    return { bay: null, zoneId: standTileNear(rig.x, rig.y) || row.park_zone };
  }
  const bay = isGarage(getZone(row.park_zone)) ? row.park_zone : null;
  return { bay, zoneId: bay || row.park_zone };
}

// `forced`: the ground went (a crossing torn down under the racer), so speed is no refusal.
export async function parkRacer(player, broadcast, forced = false, line = null) {
  const row = await seatedRow(player);
  if (!row) { stopTextPod(player.id); seated.delete(player.id); rigs.delete(player.id); sendToPlayer(player.id, { type: 'podracer_sim_close' }); return null; }
  const rig = rigs.get(player.id);
  if (!forced && rig && rig.speed > STOP_MPH) {
    return { type: 'error', message: 'Not at this speed. Take the levers off and let it stop, or <b>bail</b>.' };
  }
  // On a bay door it goes back up on the blocks in that lot. Never moved, it is still in its bay.
  const { bay, zoneId } = restingZone(row, rig);
  // how it looks where it stands, for the street on foot to go on drawing it
  const seen = rig && Number.isFinite(rig.x) ? racerContactsNear(rig.x, rig.y, 1).find((c) => c.id === 'pod_' + player.id) : null;
  if (rig) await flushRig(rig);
  // Parking locks it. Left on an open tile it goes on the parked index (vehicle-access.js).
  await query(`UPDATE podracers SET park_zone = $2,
      custom_data = COALESCE(custom_data, '{}'::jsonb) || jsonb_build_object('heading', $3::int, 'locked', true)
    WHERE id = $1`, [row.id, zoneId, Math.round(rig?.heading || 0)]);
  noteRacerParked(row, zoneId, true, seen);
  svcState.delete(player.id);
  sendToPlayer(player.id, { type: 'podracer_service_close' });
  const lot = bay && isLot(getZone(bay));
  const out = await leaveSeat(player, rig, zoneId, line ? line : lot
    ? 'You run it back in under the shed roof and shut it down. The yard puts it up on the blocks in the racer bay.'
    : bay ? 'You run it in under the shed roof, tuck it along the back wall out of the way of the rigs and shut it down.'
    : 'You shut the turbines down and climb out of the pod. The heat comes off the casings in waves.', broadcast);
  // Back in a shed, its counter is dealt again: the racer bay's, or the truck yard's, which shows the
  // racer on its hand (lot.js parkedCards).
  if (lot) { const { pushDepot } = await import('./index.js'); await pushDepot(player).catch(() => {}); }
  else if (bay) { const { repush } = await import('../trucking/index.js'); await repush(player).catch(() => {}); }
  return out;
}

// ── Out of it with it moving (`bail`, H: plugins/flight/skydive.js getOut) ─────
//
// It runs on over the sand without you and stops, or hits something. The row gets the resting place now, the parked
// index when it's stopped (server/engine/vehicle-runon.js). Never a wreck: the hull keeps its last few points.
async function jumpFromRacer(player, rig, id) {
  const seen = racerContactsNear(rig.x, rig.y, 1).find((c) => c.id === 'pod_' + player.id) || null;
  const plan = planRunOn({ x: rig.x, y: rig.y, hdg: rig.heading || 0, v: Math.abs(rig.speed || 0) * MPH_MS, pace: paceOf(rig), decel: 8, blocked: landStops });
  stopTextPod(player.id);
  seated.delete(player.id);
  rigs.delete(player.id);
  svcState.delete(player.id);
  if (plan.hit) rig.hull = Math.max(0.05, rig.hull - runOnLoss(plan.hitV));
  const zone = surfaceAt(Math.round(plan.x), Math.round(plan.y)), end = standTileNear(plan.x, plan.y) || zone?.id;
  const wrote = flushRig(rig).then(() => query(`UPDATE podracers SET park_zone = COALESCE($2, park_zone),
      custom_data = COALESCE(custom_data, '{}'::jsonb) || jsonb_build_object('heading', $3::int, 'locked', true)
    WHERE id = $1 RETURNING id, name, type_id, owner_id, park_zone`, [id, end || null, Math.round(rig.heading || 0)])).then((r) => r.rows[0]);
  runOn('racer', id, { plan, seen, done: async () => {
    const row = await wrote;
    if (!row) return;
    noteRacerParked(row, row.park_zone, true, seen && { ...seen, x: plan.x, y: plan.y });
    sendToPlayer(player.id, { type: 'emote', message: `<span class="text-amber">Your ${row.name || 'racer'} ${plan.hit && plan.hitV > 2 ? 'runs into something and stops' : 'slides to a stop'} in ${getZone(row.park_zone)?.name || 'the sand'}.</span>` });
  } });
  await wrote;
}
// the world metres it covers for each of its dial's
const paceOf = (rig) => TILE_M / ((rig.p?.tileMph || 95) * MPH_MS);
registerVehicleExit('racer', (player) => {
  const id = seated.get(player.id);
  if (!id) return null;
  const rig = rigs.get(player.id), v = Math.abs(rig?.speed || 0) * MPH_MS, nowhere = !rig || rig.leg === 'corridor' || !Number.isFinite(rig.x);
  return {
    kind: 'racer', name: rig?.name || 'racer', moving: !!rig && v > STOP_MPH * MPH_MS, nowhere, x: rig?.x, y: rig?.y, hdg: rig?.heading || 0, v, z: 0.9, side: 1.4,
    pace: rig ? paceOf(rig) : 1, close: 'podracer_sim_close',
    step: (broadcast) => parkRacer(player, broadcast),
    go: (broadcast) => (nowhere ? parkRacer(player, broadcast, true, 'The racer runs on a way without you and stops.') : jumpFromRacer(player, rig, id)),
  };
});

// ── The wreck ──────────────────────────────────────────────────────────────────
//
// A pod beaten to nothing. The racer is gone and the person in it takes strikes sized by how fast it
// was going, through applyStrikeToPlayer so armour and soak apply. A lethal strike goes to the
// engine's death path. A torn binder is not this: see breakdownRacer.
export function wreckPlan(speed, top) {
  const s = Math.max(0, Math.min(1, speed / Math.max(1, top)));
  const sev = s * s;
  return { hits: 2 + Math.round(4 * sev), min: Math.round(4 + 16 * sev), max: Math.round(10 + 40 * sev), sev };
}

export async function wreckRacer(player, why, broadcast) {
  const row = await seatedRow(player);
  if (!row) return null;
  const rig = rigs.get(player.id);
  const t = typeOf(row.type_id) || PODRACER_TYPES.podracer;
  const speed = rig?.speed ?? 0;
  await query('DELETE FROM podracers WHERE id = $1', [row.id]).catch(() => {});
  const zoneId = restingZone(row, rig).zoneId;
  const plan = wreckPlan(speed, (rig?.p || t).topSpeed);
  const parts = [];
  let killed = false;
  for (let i = 0; i < plan.hits && !killed; i++) {
    const r = await applyStrikeToPlayer(player, { min: plan.min, max: plan.max, damageType: 'explosive' });
    parts.push(r.partLabel || r.part);
    killed = !!r.killed;
  }
  const how = 'The pod folds up around you and the whole thing comes down in a cloud of red grit.';
  const hurt = parts.length ? ` It got your ${[...new Set(parts)].join(', ')}.` : '';
  const out = await leaveSeat(player, rig, zoneId, how + hurt, broadcast);
  if (killed) await handlePlayerDeath(player, null, { type: 'crash', label: `Killed racing a ${t.name}` });
  return out;
}

// ── The flatbed ────────────────────────────────────────────────────────────────
//
// Called from the seat (the breakdown panel's button, or podracer recover typed): the yard's flatbed
// comes out, the racer goes up on its back and you ride home in the cab, to the racer's own bay.
export async function recoverSeated(player, broadcast) {
  const row = await seatedRow(player);
  if (!row) return null;
  const rig = rigs.get(player.id);
  if (rig && rig.speed > STOP_MPH) return { type: 'error', message: 'The flatbed will not chase you. Stop first.' };
  if (row.owner_id !== player.id) return { type: 'error', message: "The yard only sends the flatbed for the racer's owner, and that isn't you." };
  const t = typeOf(row.type_id) || PODRACER_TYPES.podracer;
  const fee = recoverFee(t);
  if ((player.credits ?? 0) < fee) return { type: 'error', message: `The flatbed is ₵${fee.toLocaleString()}. You have ₵${Math.round(player.credits ?? 0).toLocaleString()}.` };
  if (fee && !(await adjustCredits(player, -fee, query, 'podracer recovery'))) return { type: 'error', message: 'The money does not go through.' };
  // Home is the shed it lives in (a truck depot's too); a racer that has only ever been parked
  // outside goes to the first racer bay. A torn binder goes to a racer bay whatever shed it lives
  // in, because only the racer bay can weld one.
  const torn = rig ? rig.binder === false : !rowBinder(row);
  const keep = torn ? isLot : isGarage;
  const lot = keep(getZone(row.park_zone)) ? row.park_zone : (homeLot() || row.park_zone);
  if (rig) await flushRig(rig);
  await query(`UPDATE podracers SET park_zone = $2, custom_data = COALESCE(custom_data, '{}'::jsonb) - 'heading' WHERE id = $1`, [row.id, lot]);
  svcState.delete(player.id);
  sendToPlayer(player.id, { type: 'podracer_service_close' });
  const out = await leaveSeat(player, rig, lot,
    `The yard's flatbed grinds out across the waste and winches the racer up onto its back, turbines strapped down either side. You ride back in the cab. ₵${fee.toLocaleString()}.`
    + (rig && rig.binder === false ? ' The binder is still torn out: podracer service welds it.' : ''), broadcast);
  if (isLot(getZone(lot))) { const { pushDepot } = await import('./index.js'); await pushDepot(player).catch(() => {}); }
  else { const { repush } = await import('../trucking/index.js'); await repush(player).catch(() => {}); }
  return out;
}

// ── The breakdown ──────────────────────────────────────────────────────────────
//
// A torn binder. The turbines cut out and flail apart on their cables, the pod skids to a stop behind
// them, and you are jolted in the straps: a lighter beating than a wreck, and the racer is kept. It
// is saved torn, so it will not start again until the yard welds it, wherever you leave it.
export function breakdownPlan(speed, top) {
  const s = Math.max(0, Math.min(1, speed / Math.max(1, top)));
  if (s < 0.15) return { hits: 0, min: 0, max: 0 };
  return { hits: 1 + Math.round(2 * s * s), min: Math.round(2 + 4 * s), max: Math.round(5 + 15 * s * s) };
}

export async function breakdownRacer(player, broadcast) {
  const rig = rigs.get(player.id);
  if (!rig || rig.binder === false) return null;
  const t = PODRACER_TYPES[rig.typeId] || PODRACER_TYPES.podracer;
  rig.binder = false;
  await flushRig(rig).catch(() => {});
  const plan = breakdownPlan(rig.speed ?? 0, (rig.p || t).topSpeed);
  const parts = [];
  let killed = false;
  for (let i = 0; i < plan.hits && !killed; i++) {
    const r = await applyStrikeToPlayer(player, { min: plan.min, max: plan.max, damageType: 'blunt' });
    parts.push(r.partLabel || r.part);
    killed = !!r.killed;
  }
  if (killed) {
    await dropSeat(player.id);
    sendToPlayer(player.id, { type: 'podracer_sim_close' });
    await handlePlayerDeath(player, null, { type: 'crash', label: `Killed when a ${t.name}'s binder tore out` });
    return null;
  }
  const hurt = parts.length ? ` The straps bite and you take it in the ${[...new Set(parts)].join(', ')}.` : '';
  return { type: 'emote', message: 'The binder tears out with a bang and a flash. Both turbines cut out and flail apart on their cables, and the pod skids to a stop behind them.'
    + hurt + ' <span class="text-dim">It will not start again without a binder. Climb out (Esc), then <b>podracer recover</b> at the racer bay sends the flatbed.</span>' };
}

// ── podevent ───────────────────────────────────────────────────────────────────
//
// What the model reported that the server has to act on. A claim is checked against the speed the
// server holds, so a binder that tore at walking pace is not believed.
export async function cmdPodEvent(args = [], raw, player, broadcast) {
  if (!seated.has(player.id)) return null;
  const what = String(args[0] || '').toLowerCase();
  const rig = rigs.get(player.id);
  if (what === 'park') return parkRacer(player, broadcast);
  if (what === 'started') return { type: 'emote', message: 'The starters wind up and both turbines light with a bang you feel in your teeth.' };
  if (what === 'stopped') return { type: 'emote', message: 'You shut the turbines down. They run down through a long falling whine.' };
  if (what === 'snap') return { type: 'emote', message: 'A cable lets go with a crack like a rifle and whips away into the dust.' };
  // A torn binder only ever costs the person reporting it, so it needs no speed check: the jolt is
  // sized by the speed the server holds.
  if (what === 'binder') return breakdownRacer(player, broadcast);
  if (what === 'wrecked') return wreckRacer(player, what, broadcast);
  if (what === 'learned') { await setFlag('player', TAUGHT, 1, player); return null; }
  return null;
}

/** Drop the seat without a word: logout, login, death. Flushes what the racer had. */
export async function dropSeat(playerId) {
  const rig = rigs.get(playerId);
  stopTextPod(playerId);
  svcState.delete(playerId);
  seated.delete(playerId);
  rigs.delete(playerId);
  if (rig) await flushRig(rig).catch(() => {});
}

/** Put a racer on the parked index when it stands on an open tile, off it otherwise. */
export function noteRacerParked(row, zoneId, locked, seen = null) {
  if (isOpenTile(zoneId)) {
    noteParked(zoneId, { kind: 'racer', id: row.id, name: row.name || typeOf(row.type_id)?.name || 'racer', ownerId: row.owner_id,
      locked, cmd: `podracer take ${row.id}`, words: ['racer', 'pod', 'podracer'], ...(seen ? { at: { x: seen.x, y: seen.y, hdg: seen.hdg }, seen } : null) });
  } else noteGone('racer', row.id);
}

/** The first racer bay's lot room: where a racer with no home is sent. */
export function homeLot() { return [...bays().values()].find((id) => isLot(getZone(id))) || null; }

export const _test = { checkSync, wreckPlan, breakdownPlan, standTileNear, startOf, bayLotAt, groundFor, trackRacer, restingZone, RETREAT_ARM };
