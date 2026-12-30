// Flight plugin — the verb + tick-loop wiring hub. Shared state lives in
// state.js; the systems live in their own modules (hazards / combat / contracts /
// hangars / acquisition) and this file composes them. Full design:
// docs/systems-flight.md (as-built) and docs/proposals/systems-flight.md.
//
// The aircraft is a first-class object that owns its occupant set (no cabin zone;
// the cockpit HUD is synthesized). The sky is a computed overlay over map_world
// coords. Flight is a `flying` posture tick loop; takeoff/landing are flown from the
// continuous cockpit, not commanded. See state.js for the shared substrate.

import { fuelName, fuelUnit, fmtFuel } from '../../client/shared/fuels.js';
import { randomUUID } from 'crypto';
import { cmdChampagne } from './champagne.js';
import { query } from '../../server/models/db.js';
// A player names their aircraft (`modify name`), and the name lands in a data-cmd attribute.
import { escapeHtml } from '../../server/engine/html.js';
import { adjustCredits } from '../../server/engine/economy.js';
import { effectiveSkill, awardSkillUse, skillCheck } from '../../server/engine/skills.js';
import { grantSkillIp } from '../../server/engine/ip.js';
import { registerMoveGate } from '../../server/engine/movement-gates.js';
import { registerStandKind, standKindDef, standTaken, standVehicles, standAt, raiseStand } from '../../server/engine/vehicle-stand.js';
import { registerZoneReloadHook } from '../../server/engine/world.js';
import { invalidateCoordIndex, parkedCraftNear, crewedAircraft, standTileFor, clearHangarTiles, hangarHeading, gearRetracts, isOpenPad, padOffset, padSpot } from './state.js';

// A DEV-PANEL TILE EDIT MOVES THE WORLD, and `surfaceAt` is an index OVER positions rather than
// a read THROUGH them — so without this it answers with the world as it stood at boot, for the
// life of the process. Everything spatial rides on it: the flight sim's ground, the truck
// corridor's composition, groundObstructionAt, the map rim that decides where a region's gates
// are. Nulling is O(1) and the rebuild is paid by the next reader that wants it.
registerZoneReloadHook(() => { invalidateCoordIndex(); clearHangarTiles(); });
import { registerInputMatcher } from '../../server/engine/plugins.js';
import { on, emit } from '../../server/engine/events.js';
import { getTimeScale } from '../../server/engine/gametime.js';
import { dispatchAction, registerAction } from '../../server/engine/actions.js';
import { resolve as siftResolve, createSelectionState, formatSelectionPage } from '../../server/engine/sift.js';
import { getZoneEnemies, getZoneNpcs, removePlayerFromZone } from '../../server/engine/world.js';
import { schedule } from '../../server/engine/scheduler.js';
import { getEnvironmentState, getZoneSeverity } from '../../server/engine/environment.js';
import {
  TICK_MS, BANDS, BAND_LABEL, BAND_BURN, DIRS, DIR_ALIASES,
  liveAircraft, surfaceAt, lavaUnder, bounds, loadAircraft, pilotOf, persist, persistIfChanged, reap, effStats,
  pushHud, out, toOccupants, detach, takeoffDifficulty, landDifficulty,
  parkAt, crash, setHeading, getZone, getLivePlayer, sendToZone, sendToZoneExcept, sendToPlayer, setPosture,
  initFloat, initEngines, enginesAllStable, engineCount, syncEngineTemp,
  ENGINE_IDLE, ENGINE_STABLE_BAND, toDeg, degToCardinal, bearingDeg, groundTheme, vtolOnlyField,
  isContinuous, reconcile, pushContext, contextPayload, bandFromAltitude, effLoadout,
  RENTAL_BILL_MS, rentalOpFee, fieldFor, nearestAirfield, listAirfields, chartedRegions, gpsDirectory, worldTerrainMap, craftIsVtol, runwayFor, airfieldForRunway, yachtFieldNear, isGroundRolling,
  isWalkableCabin, isCabinZone, boardCabin, lookPayload, pushWindowTo, closeHud,
  airfieldOf, fieldOpenTo, fieldName, PILOT_IP, acquirableTypes,
} from './state.js';
import { lineName, lineVariant } from './livery.js';
import './hvac.js';   // registers a running cockpit as a climate-controlled cabin — see the file header
import { boardCompanions } from './companions.js';
import { describeExterior, rampColorWord, conspicuousnessMult, normalizeLivery } from './livery.js';
import { aircraftLiveryModel } from '../../client/shared/livery-sets.js';
import { PAD_LIFT } from '../../client/shared/pad-lift.js';
import { isHoverCraft, isHoverBike } from '../../client/shared/hover-bikes.js';
import { packOf } from '../roomstage/pack.js';
import { districtBiome } from './biomes.js';
import { rollHazards, commands as hazardCommands } from './hazards.js';
import { rollVolcano } from './volcano.js';
import { commands as skydiveCommands, diversNear, lookDown, steer, bailOut, coast } from './skydive.js';
import { runOnsNear } from '../../server/engine/vehicle-runon.js';
import { commands as drakeStoreCommands } from './drake-stores.js';
import { commands as acquisitionCommands, refuelAt, refuelParked, fieldStocks, lastBought, forgetBought } from './acquisition.js';
import { commands as combatCommands, tickCombat, relayContacts } from './combat.js';
import { commands as contractCommands, checkContractDelivery, checkCargoDropDelivery, waitingDropAt, ensureFreightDrops, isFreightLicensed } from './contracts.js';
import { commands as hangarCommands, pushHangarBay, hasDisplay, garageRow, setHangarBoarder } from './hangars.js';
import { commands as scuttleCommands } from './scuttle.js';
import { commands as charterCommands, charterDebug, charterParkedAt, embarkCharter, activeCharters, chaseCont, stepToward, CRUISE_TILES } from './charter.js';
import { isPilotLicensed, beginCheckride, evaluateCheckride, checkrideEvent, getCheckrideState, hasActiveCheckride } from './checkride.js';
import './onboard.js';   // the once-ever "this is an airfield, and the licence is free" briefing
import { prefersTextTravel, boardingLine, textTravelTick } from './textmode.js';
import { prefersTextMinigamesOrDefault, textMinigamesSync } from '../../server/engine/presentation.js';
import {
  startTextPilot, stopTextPilot, wireTextPilot, statusLines as textPilotStatus,
  cmdTextThrottle, cmdTextClimb, cmdTextLevel, cmdTextTurn, cmdTextFlaps, cmdTextGear,
  cmdTextStatus, cmdTextTakeoff, cmdTextLand,
} from './textpilot.js';
import { registerTabletApp } from '../tablet/registry.js';
import { boardCheck, noteTaken, IN_POUND, registerVehicleLock, registerVehicleExit, vehicleExitOf, inReach, standOn, parkedIn, leaveSeat, opensStreet } from '../../server/engine/vehicle-access.js';
import { KT_MS, PACE } from '../../client/shared/world-scale.js';
import { isPrivateCraft, indexAircraft, unindexAircraft } from './access.js';
import './tow.js';

// Verb-collision routers (see plugin.json `after`): flight wins `board`/`refuel`
// and delegates to the prior owner by context.
import { commands as gametableCommands } from '../gametable/index.js';
import { commands as generatorCommands } from '../generator/index.js';
// The third claimant on `refuel`. One-way: trucking has never heard of this file (it imports
// flight/state.js for the map window and nothing else), so this edge adds no cycle.
import { commands as truckingCommands } from '../trucking/index.js';
import { rigOf as rigOfPlayer } from '../trucking/state.js';
import { commands as interactionsCommands } from '../interactions/index.js';

// ── Boarding under fire ───────────────────────────────────────────────────────
// Getting into the cockpit mid-fight is a scramble: a Reflexes check (harder the
// more things are on you). Succeed and you slam the hatch — every enemy/NPC loses
// its lock on you and combat breaks off.
function roll2d8() { return Math.floor(Math.random() * 8) + 1 + Math.floor(Math.random() * 8) + 1; }
function attackersOf(player) {
  const zoneId = player.current_zone;
  return {
    enemies: getZoneEnemies(zoneId).filter(e => e && e.targetId === player.id),
    npcs: getZoneNpcs(zoneId).filter(n => n && n._combatTargetId === player.id),
  };
}
function countAttackers(player) {
  const a = attackersOf(player);
  return a.enemies.length + a.npcs.length + (player.pvpTargetId ? 1 : 0);
}
function reflexCheck(player, difficulty) {
  return ((player.stat_reflexes || 0) - difficulty) + (roll2d8() - roll2d8()) >= 0;
}
function breakOffAttackers(player) {
  const { enemies, npcs } = attackersOf(player);
  for (const e of enemies) { e.targetId = null; e.aggroedAt = null; }
  for (const n of npcs) { n._combatTargetId = null; }
  player.combatTargetId = null; player.npcCombatTargetId = null; player.pvpTargetId = null;
  player.disengagedUntil = Date.now() + 6000;
  return enemies.length + npcs.length;
}

// ── Boarding ──────────────────────────────────────────────────────────────────
// Every flyable (non-wreck, non-charter) aircraft parked here, named for SIFT —
// `name` falls back to the type name so "embark mule" matches an unlettered craft.
async function parkedPool(zoneId) {
  const { rows } = await query(
    `SELECT a.id, a.name, a.type_id, a.is_wreck, a.owner_id, a.hangar_id, a.rental, a.custom_data, t.name tname, t.class tclass, t.takeoff_mode tmode
     FROM aircraft a JOIN aircraft_types t ON t.id=a.type_id WHERE a.parked_zone_id=$1`, [zoneId]);
  return rows.filter(r => !r.is_wreck && r.custom_data?.charter !== true)
    .map(r => ({ ...r, name: r.name || r.tname }));
}

// Resolve which parked craft `embark`/`board` means: bare (no name arg) with
// exactly one candidate auto-picks it; otherwise SIFT scores the name against the
// pool, prompting a disambiguation page (replayed via the `flight.board` Action)
// when more than one is a close match.
async function resolveBoard(zoneId, nameArg) {
  const pool = await parkedPool(zoneId);
  if (!pool.length) return { none: true };
  if (!nameArg) return pool.length === 1 ? { found: pool[0] } : { ambiguous: pool };
  // an exact id (a link's `embark <id>`: the delivery prompt, the kiosk) before any name matching
  const exact = pool.find((r) => String(r.id).toLowerCase() === nameArg);
  if (exact) return { found: exact };
  const r = siftResolve(nameArg, pool);
  if (r.type === 'match') return { found: r.candidate };
  if (r.type === 'ambiguous') return { ambiguous: r.candidates };
  return { none: true };
}

// ── Taking the controls: the ONE place that decides which cockpit you get ──────
// Riding is a panel — delete the cabin window and you are not stuck — so a rider only
// loses it at the `log` rung (textmode.js). FLYING is a minigame: delete the cockpit and
// the aircraft is unusable, so the text cockpit (textpilot.js) arrives one rung earlier,
// at `textgames`. That is the whole point of the middle rung — fly her by command, keep
// the map. Falls back to the 3D sim if the airframe has no physics profile.
//
// ⚠ EVERY PATH THAT PUTS SOMEBODY IN THE PILOT'S SEAT MUST COME THROUGH HERE. This used
// to live inline in `cmdBoard` alone, and there are SIX such paths: board, the yacht/
// flight-deck seat, taxi-out-of-the-hangar, testfly, the checkride loaner, and reconnect.
// The other five called `sendFlightSim` unconditionally, so a text pilot who taxied out
// of a hangar — or who simply reloaded the page — had the 3D sim thrown over their text
// panel, which is exactly the preference they had set. One function, one decision.
//
// Returns true if she's being flown in TEXT (so callers can adjust their own prose).
async function enterCockpit(player, live) {
  // Already flying her in text (taxi out of the hangar happens with the pilot ALREADY
  // seated) — re-running startTextPilot would throw away the live fmState and restart
  // the sim from a cold parked aeroplane mid-manoeuvre. Nothing to do but stay put.
  if (live.textPilot) return true;
  if (isContinuous(live) && await prefersTextMinigamesOrDefault(player) && startTextPilot(player, live)) return true;
  if (isContinuous(live)) sendFlightSim(player, live); else pushHud(live);
  return false;
}

// `embark <id>` for a craft beside you on foot boards her though she's parked on the next tile over (vehicle-access.js
// inReach). Her zone, or null.
const reachZone = (player, id) => (id ? inReach(player, 'aircraft', id)?.zoneId || null : null);

async function cmdBoard(args, raw, player, broadcast) {
  if (player.aircraftId) return { type: 'emote', message: "You're already aboard." };

  // Aircraft sit on the ramp, but you BOARD from inside the walk-in hangar (less
  // ambiguity). From the hangar office, reach the aircraft parked on the linked ramp;
  // standing on the ramp of a field that HAS a hangar, you're pointed inside instead.
  // A terminal room that names its ramp (`hangar_ramp` without `hangar_interior`:
  // Coldwater Regional's departure gate) boards the same way, so a charter booked at
  // the gate desk is embarked at the gate.
  const here = getZone(player.current_zone);
  let parkZoneId = player.current_zone;
  if (here?.flags?.hangar_ramp) {
    parkZoneId = here.flags.hangar_ramp;
  } else if (here?.flags?.airfield_id && here.flags.hangar_interior_zone) {
    const verb = (raw || '').trim().toLowerCase().split(/\s+/)[0];
    if (verb === 'board') return gametableCommands.board(args, raw, player, broadcast);
    return { type: 'emote', message: 'Aircraft are boarded from inside the hangar office: head <span class="action-link" data-action="cmd" data-cmd="in">in</span>.' };
  }

  // A chartered aircraft parked on the ramp → board as a passenger (the NPC pilot
  // flies it). Only the player who chartered it may board; anyone else falls through
  // to normal boarding (the reserved charter stays invisible to them).
  const parkedCharter = charterParkedAt(parkZoneId);
  if (parkedCharter && (!parkedCharter.chartererId || parkedCharter.chartererId === player.id)) {
    if ((player.posture || 'standing') !== 'standing')
      return { type: 'emote', message: 'You need to be on your feet to climb aboard.' };
    return embarkCharter(player, parkedCharter);
  }

  const nameArg = args.join(' ').trim().toLowerCase(), reach = reachZone(player, nameArg);
  if (reach) parkZoneId = reach;
  const { found, ambiguous, none } = await resolveBoard(parkZoneId, nameArg);
  if (ambiguous) {
    createSelectionState(player.id, ambiguous, { dispatchType: 'flight.board', dispatchParam: 'target' });
    return { type: 'output', message: formatSelectionPage({ allCandidates: ambiguous, visibleIndex: 0, pageSize: 5 }) };
  }
  if (none || !found) {
    // No aircraft here — but this verb is the one everyone reaches for to get aboard
    // ANYTHING. Offer the swim-up boarding seam first (a `flags.vessel` boat alongside
    // the water you're treading; swimming owns the action, we just own the verb), then
    // the `board` backup still delegates to poker's community-board.
    const vessel = await tryVesselAction('VESSEL_EMBARK', player, broadcast);
    if (vessel) return vessel;
    // …and then a boat of your own tied up where you are standing. A third rung on the same ladder,
    // offered AFTER the vessel one on purpose: swimming's vessel is a zone you are treading water
    // beside, so a swimmer alongside the Echelon should still get the Echelon.
    const boat = await tryVesselAction('BOAT_EMBARK', player, broadcast);
    if (boat) return boat;
    const verb = (raw || '').trim().toLowerCase().split(/\s+/)[0];
    if (verb === 'board') return gametableCommands.board(args, raw, player, broadcast);
    return { type: 'emote', message: "There's no aircraft here to embark." };
  }
  const res = await boardFound(found, player, broadcast);
  // aboard one on the next tile over: you're on her tile now, as if you'd stepped across
  if (reach && reach !== player.current_zone && player.aircraftId === found.id) {
    standOn(player, reach);
  }
  return res;
}

// May `player` climb into this parked craft (a parkedPool row)? Sync, no query. { ok, stranger, why }.
function boardGate(found, player) {
  if (found.custom_data?.towed) return { ok: false, stranger: found.owner_id !== player.id, why: IN_POUND };
  if (found.hangar_id && found.owner_id !== player.id)
    return { ok: false, stranger: true, hangar: true, why: 'That aircraft is locked away in someone else\'s hangar.' };
  if (!isPrivateCraft(found) || liveAircraft.get(found.id)?.occupants?.has(found.owner_id)) return { ok: true, stranger: false };
  return boardCheck(player, { ownerId: found.owner_id, cd: found.custom_data, zoneId: player.current_zone });
}

// The actual boarding — shared by the direct-match path above and the SIFT
// disambiguation replay (registerAction('flight.board') below).
async function boardFound(found, player, broadcast, opts = {}) {
  if ((player.posture || 'standing') !== 'standing')
    return { type: 'emote', message: 'You need to be on your feet to climb aboard.' };

  // Boarding under fire — a Reflexes check, harder the more attackers are on you.
  const inCombat = !!(player.combatTargetId || player.pvpTargetId || player.npcCombatTargetId);
  if (inCombat) {
    const diff = 4 + Math.max(0, countAttackers(player) - 1);
    if (!reflexCheck(player, diff)) {
      broadcast(player.current_zone, { type: 'zone_event', message: `${player.handle} lunges for the cockpit but is beaten back into the fight.` }, player.id);
      return { type: 'emote', message: '<span class="text-amber">You break for the cockpit, but they\'re all over you and drive you back. Try again.</span>' };
    }
  }

  // Parked security is the shared vehicle rule (server/engine/vehicle-access.js): the owner always
  // gets in; anybody else only on an open world tile, and only if she was left unlocked. A craft in
  // a hangar bay, or boarded from a hangar office, is never an open tile. Rental stock and charters
  // keep their own rules (access.js). Climbing in beside her owner, who is already aboard, is being
  // given a lift, not taking her.
  const gate = boardGate(found, player);
  if (!gate.ok) return { type: 'emote', message: gate.hangar ? gate.why : `<span class="text-dim">${gate.why}</span>` };
  const stranger = gate.stranger;

  const live = await loadAircraft(found.id);
  if (!live) return { type: 'error', message: 'That aircraft is in no state to fly.' };
  const stood = parkedIn(live.row.parked_zone_id).find((v) => v.kind === 'aircraft' && v.id === found.id)?.at;
  // Keep a parked craft glued to its ramp: re-snap its tile to the parking zone's CURRENT coords at
  // board time. For the Echelon this means an aircraft on her helipad always launches from wherever
  // she is NOW — even if she sailed, or the server restarted, since it parked. Her exterior tile and
  // the aircraft's tile are persisted through separate paths (a world-flag vs the aircraft row) and
  // can otherwise drift apart; the parking zone is the single source of truth, so re-anchor to it.
  const park = getZone(live.row.parked_zone_id);
  if (park && park.grid_x != null && (live.row.grid_x !== park.grid_x || live.row.grid_y !== park.grid_y)) {
    live.row.grid_x = park.grid_x; live.row.grid_y = park.grid_y; live.fx = park.grid_x; live.fy = park.grid_y;
    await persist(live).catch(() => {});
  }
  // left in the street, she's where she was left, to the metre: the seat opens where you saw her, not on the tile's middle
  else if (stood && !opts.at && Math.max(Math.abs(stood.x - live.row.grid_x), Math.abs(stood.y - live.row.grid_y)) <= 0.5) { live.fx = stood.x; live.fy = stood.y; }
  // on a pad that isn't in the middle of its tile (flags.pad_at), she's on the pad
  if (park && !opts.at && padOffset(park)) { const on = padSpot(park); live.fx = on.x; live.fy = on.y; }
  // ON THE HANGAR FLOOR (hangaract service|launch): she stands on the field's hangar tile, nose to
  // the door, instead of on the ramp. Only her position moves; parked_zone_id stays the field, so
  // every service (paint, fuel, repair) still resolves against it, and the next ordinary board
  // re-snaps her to the ramp by the rule above.
  if (opts.at) {
    live.row.grid_x = opts.at.grid_x; live.row.grid_y = opts.at.grid_y;
    live.fx = opts.at.grid_x; live.fy = opts.at.grid_y;
    live.row.heading = hangarHeading(opts.at);
    await persist(live).catch(() => {});
  }
  const seat = pilotOf(live) ? 'passenger' : 'pilot';
  if (seat === 'passenger' && live.occupants.size >= effLoadout(live.row, live.type).seats)
    return { type: 'emote', message: `The ${live.type.name} is full${live.row.custom_data?.loadout ? ': it\'s rigged for freight' : ''}.` };

  // Pilot licence gate — you can't take the pilot seat of ANY aircraft unrated. The
  // one exception is your own checkride loaner (marked custom_data.checkride === your
  // id), so you can re-board it to retry the landing. Passengers/charter are ungated.
  const isLoaner = found.custom_data?.checkride === player.id;
  if (seat === 'pilot' && !isLoaner && !(await isPilotLicensed(player)))
    return { type: 'emote', message: '<span class="text-amber">You\'re not rated to fly. See the flight examiner at Coldwater Regional (its hangar office) for a checkride.</span>' };

  live.occupants.add(player.id);
  player.aircraftId = found.id;
  player.seat = seat;
  if (seat === 'pilot') live.pilotId = player.id;
  // A stranger at the controls of somebody's plane: the row keeps its owner, and surveillance
  // charges the taking on its witness roll (vehicle.taken).
  if (stranger) {
    noteTaken(player, { kind: 'aircraft', id: found.id, ownerId: found.owner_id, zoneId: player.current_zone, name: found.name });
    broadcast(player.current_zone, { type: 'zone_event', message: `${player.handle} climbs into a parked aircraft that isn't theirs.` }, player.id);
  }
  // Re-link the in-progress checkride to this fresh live object on a loaner re-board,
  // so the cockpit resumes showing the current stage instruction.
  if (isLoaner) { live.checkridePilotId = player.id; live.checkride = getCheckrideState(player.id); }
  // Made it in under fire — slam the hatch and everything on you loses its lock.
  let broke = 0;
  if (inCombat) {
    broke = breakOffAttackers(player);
    broadcast(player.current_zone, { type: 'zone_event', message: `${player.handle} throws themselves into the ${live.type.name} and hauls the hatch shut.` }, player.id);
  } else {
    broadcast(player.current_zone, { type: 'zone_event', message: `${player.handle} climbs into the ${live.type.name}.` }, player.id);
  }
  // Anyone walking with you climbs in too (an escortee, today) — asked for through
  // the `aircraft.companions` hook, so flight never learns why they're with you.
  await boardCompanions(player, live, { seats: effLoadout(live.row, live.type).seats || 1 });
  // Walkable cabin (the Leviathan): a passenger boards into the real interior rooms and
  // walks them on foot, instead of the synthesized cabin-window HUD. The pilot (an NPC on
  // a charter, or a player who takes the controls) still flies the cockpit sim — untouched.
  if (seat !== 'pilot' && isWalkableCabin(live)) {
    const look = await boardCabin(player, live);
    if (isContinuous(live)) pushContext(live);   // refresh a seated pilot's cabin-occupancy readout
    const climb = `<span class="text-green">You climb aboard the ${live.type.name} and step into the cabin.</span>`;
    if (look) { look.message = `${climb}\n${look.message}`; return look; }
    return { type: 'emote', message: climb };
  }
  // A pilot flies the live cockpit sim; everyone else (passengers on any craft, and legacy
  // craft occupants) rides the cabin-window HUD — they look out a window, nothing to fly.
  // Unless they've asked not to: a text-only rider is latched here (ONE flag read per
  // boarding, never on the tick) so pushHud can skip them without an await, and gets
  // narrated flight instead of a panel. See textmode.js.
  player.textTravel = seat !== 'pilot' && await prefersTextTravel(player);
  // The pilot's seat reads the OTHER axis of the ladder. Riding is a panel — delete
  // the cabin window and you are not stuck — so a rider only loses it at the `log`
  // rung. FLYING is a minigame: delete the cockpit and the aircraft is unusable, so
  // the text cockpit (textpilot.js) arrives one rung earlier, at `textgames`. That
  // is the whole point of the middle rung — fly her by command, keep the map.
  // Falls back to the 3D sim if the airframe has no physics profile.
  const flyingHer = seat === 'pilot' && isContinuous(live);
  const textFly = flyingHer && await enterCockpit(player, live);
  if (!flyingHer) pushHud(live);   // a passenger's cabin window, or a legacy banded craft
  // Refresh the cabin-occupancy readout on a seated pilot when a rider joins.
  if (seat !== 'pilot' && isContinuous(live)) pushContext(live);
  const hint = seat !== 'pilot'
    ? (player.textTravel ? boardingLine(live) : 'You strap into a passenger seat and wait on the pilot.')
    : textFly
      ? "You settle into the seat and run your hands over the panel. <span class=\"text-dim\">startup</span>, <span class=\"text-dim\">throttle 100</span>, then <span class=\"text-dim\">takeoff</span>, and <span class=\"text-dim\">status</span> any time for the gauges."
      : isContinuous(live)
      ? "You drop into the seat. <b>Flip the ENGINE switch</b>, ease the <b>THROTTLE</b> up, and <b>pull back</b> on the yoke as she comes alive to fly her off."
      : "You settle into the pilot's seat. <span class=\"text-dim\">startup</span>, set a <span class=\"text-dim\">throttle</span>, then <span class=\"text-dim\">takeoff</span>.";
  const scramble = inCombat
    ? `<span class="text-green">You throw yourself aboard and slam the hatch: ${broke ? 'they lose you' : 'the fight breaks off'}.</span> `
    : '';
  // A standing cargo drop at this field only comes up for the pilot, and only
  // once there's actually one waiting here — see contracts.js `waitingDropAt`.
  // Fence cache pallets are never topped up here — nothing spawns unbidden, so the
  // only pallets out there are ones the player ordered at the counter (`raws`).
  let drop = null;
  if (seat === 'pilot') { await ensureFreightDrops(player, player.current_zone); drop = await waitingDropAt(player.current_zone, player.id); }
  const cargoHint = drop
    ? drop.kind === 'fence'
      ? `\n<span class="text-cyan">📦 A sealed shipment is waiting on the ramp: <span class="action-link" data-action="cmd" data-cmd="loadcargo">load it</span> and fly it home.</span>`
      : `\n<span class="text-cyan">📦 ${drop.label} (${drop.weight_kg}kg) is waiting on the ramp: <span class="action-link" data-action="cmd" data-cmd="loadcargo">load it</span> and fly it home for ${drop.reward}₵.</span>`
    : '';
  // Nudge unlicensed pilots toward the licence that turns those standing loads on.
  const licenseHint = (seat === 'pilot' && !drop && !(await isFreightLicensed(player)))
    ? `\n<span class="text-dim">An air-freight licence (<b>freightlicense</b>) puts standing cargo loads on the ramp wherever you board.</span>`
    : '';
  return { type: 'emote', message: `${scramble}You climb aboard the ${live.type.name}. ${hint}${cargoHint}${licenseHint}` };
}

// ── Aboard for the bench ─────────────────────────────────────────────────────
// `hangaract service|launch <id>` (hangars.js) asks for this: board your own aircraft to work on
// her or take her out. On a field with a GLASS hangar she stands on its floor, nose to the door,
// unless she's a VTOL and the field has a helipad (standTileFor): skids can't taxi out of a shed,
// so she's stood on the pad instead. On a field without either (a helipad, the Solenne's roof, a
// desert strip) she stays where she is parked, and
// that pad is the 3D area the bench works in. Null only off a field. Registered into hangars.js
// rather than imported by it, because this file already imports that one.
async function boardIntoHangar(player, acId, broadcast) {
  const field = fieldFor(player) || openPadField(player);
  if (!field) return null;
  if (player.aircraftId) return { type: 'emote', message: "You're already aboard." };
  const found = (await parkedPool(field.id)).find(r => r.id === acId);
  if (!found) return { type: 'emote', message: "She isn't parked here." };
  if (found.owner_id !== player.id) return { type: 'emote', message: 'Only her owner takes her out of here.' };
  const tile = standTileFor(field, { vtol: found.tmode === 'vtol', heavy: found.tclass === 'heavy' });
  const res = await boardFound(found, player, broadcast, tile ? { at: tile } : {});
  // climbed in off the hangar floor: the stand is empty (server/engine/vehicle-stand.js)
  if (player.aircraftId === acId) standTaken(acId, 'aircraft');
  return res;
}
setHangarBoarder(boardIntoHangar);
// The field of the open pad you're standing on, whoever's it is: a visitor who came down on a private roof can always
// get back into their own aircraft and leave. Everything else a field does still asks fieldFor.
function openPadField(player) {
  const z = getZone(player.current_zone);
  return isOpenPad(z) ? getZone(z.flags.hangar_ramp) : null;
}

// The aircraft's kind of vehicle stand (server/engine/vehicle-stand.js): `callup` in a hangar has the tug pull one
// of yours parked at this field out onto the floor, where the Room Stage draws it; climbing in is `hangaract launch`,
// the counter's Fly. A hangar room is a bay when its spec carries a stand, or when it's a hangar interior with a spec.
registerStandKind('aircraft', {
  // a room with a display but no stand (a showroom) has no floor to bring one out onto: that's the desk's below
  isBay: (zone) => !!(zone?.flags?.hangar_interior && zone.flags.room && !(zone.flags.room.kiosk && !zone.flags.room.stand)),
  // a room whose stand says `from: 'below'` brings her up on the floor lift (room-hoist.js plays the carousel:
  // the floor parts, the turntable rises turning, the deck locks); the tug's from the back otherwise
  from: 'back', label: 'TUG', moveMs: PAD_LIFT.MS,
  board: (id) => `hangaract launch ${id}`,
  // what the field's dealer sells, for the hangar's display (`callup list`). One query, on that verb only
  shop: async (player) => {
    const field = fieldFor(player);
    const af = airfieldOf(field);
    if (!field || !(af?.dealer || af?.rental)) return null;
    const types = await acquirableTypes(field), cr = player.credits || 0;
    return types.map((t) => ({ id: t.id, name: lineName(t), seats: t.seats, fuel: t.fuel_type,
      ...(t.data?.maker ? { maker: t.data.maker } : {}), ...(t.data?.feel ? { feel: t.data.feel } : {}),
      // the display's bars, each measured against the best on this field's list
      stats: { speed: t.cruise_speed, handling: t.handling, hull: t.hull_hp, range: t.fuel_burn_base > 0 ? Math.round(t.fuel_capacity / t.fuel_burn_base) : 0, cargo: t.cargo_capacity },
      ...(af.dealer ? { price: t.price_buy, afford: cr >= t.price_buy, cmd: `buy ${t.id}` } : {}),
      ...(af.rental && t.price_rent_hourly > 0 ? { rent: t.price_rent_hourly, affordRent: cr >= t.price_rent_hourly, rentCmd: `rent ${t.id}` } : {}),
      look: { cls: t.class, variant: lineVariant(t), armed: t.class === 'heli' && (t.hardpoints || 0) > 0,
        livery: normalizeLivery({}, aircraftLiveryModel(t.class, t.hardpoints)) } }));
  },
  busy: (player) => (player.aircraftId ? "You're aboard already." : null),
  list: async (player, zone) => {
    const field = fieldFor(player) || openPadField(player);
    if (!field) return [];
    const { rows } = await query(
      `SELECT a.id, a.name, a.custom_data, a.hangar_id, t.name tname, t.class tclass, t.hardpoints
       FROM aircraft a JOIN aircraft_types t ON t.id = a.type_id
       WHERE a.parked_zone_id = $1 AND a.owner_id = $2 AND a.is_wreck = 0 ORDER BY a.created_at, a.id`, [field.id, player.id]);
    return rows.filter((r) => r.custom_data?.charter !== true).map((r) => ({
      id: r.id, name: r.name || r.tname,
      look: standLook(r, { class: r.tclass, hardpoints: r.hardpoints }),
      ...garageRow(zone?.id, r),
    }));
  },
  words: {
    noun: 'aircraft',
    up: (name, zone) => (zone?.flags?.room?.stand?.from === 'deck' ? `The ${name} is unlashed and rolled out onto the pad.`
      : zone?.flags?.room?.stand?.from === 'below'
      ? `A klaxon goes. The deck plates draw back, and the turntable comes up out of the floor with the ${name} on it, turning, and locks with a bang.`
      : `The tug backs in under the ${name}'s nose, takes the weight and pulls her out onto the hangar floor.`),
    down: (name, zone) => (zone?.flags?.room?.stand?.from === 'deck' ? `The ${name} is rolled off the pad and lashed down beside it.`
      : zone?.flags?.room?.stand?.from === 'below'
      ? `The locks let go with a bang and the turntable takes the ${name} down into the floor. The deck closes over her.`
      : `The tug hooks on and pushes the ${name} back into the hangar's far bay.`),
    none: "Nothing of yours is parked at this field. Buy or hire one at the counter.",
  },
});

// UNDER A PAD THAT LIFTS: the room its platform comes down into (`flags.under_pad`, the pad's own tile). What you've stored
// is stood on the platform when you walk in, to look at: she's got into up on the pad, where the switch is, and never here.
registerStandKind('aircraft_below', {
  isBay: (zone) => !!zone?.flags?.under_pad, from: 'deck', label: 'PLATFORM', moveMs: PAD_LIFT.MS,
  board: () => 'callup out',
  call: () => ({ type: 'emote', message: 'She\'s clamped to the platform, and the switch for it is up on the pad. Go up, and send for her from there.' }),
  list: async (player, zone) => {
    const { rows } = await query(
      `SELECT a.id, a.name, a.custom_data, t.name tname, t.class tclass, t.hardpoints
       FROM aircraft a JOIN aircraft_types t ON t.id = a.type_id
       WHERE a.parked_zone_id = $1 AND a.owner_id = $2 AND a.is_wreck = 0 AND a.hangar_id IS NOT NULL ORDER BY a.created_at, a.id`, [zone.flags.under_pad, player.id]);
    return rows.map((r) => ({ id: r.id, name: r.name || r.tname, look: standLook(r, { class: r.tclass, hardpoints: r.hardpoints }) }));
  },
  words: { noun: 'aircraft', none: 'Nothing of yours is down here.' },
});

// THE TERMINAL'S DISPLAY: the same display as the hangar's (room-hangar-kiosk.js) in a room of the field that has
// one (`flags.room.kiosk`) but no floor to bring an aircraft out onto, a check-in hall, an arrivals hall. It lists
// and sells what the hangar does; `callup` here sends you to the hangar, since nothing is raised in a terminal.
{
  const hangar = standKindDef('aircraft');
  // the room's own exit into a lift, or null
  const liftOut = (zone) => Object.entries(zone?.exits || {}).find(([, z]) => getZone(Array.isArray(z) ? z[0] : z)?.flags?.elevator)?.[0] || null;
  registerStandKind('aircraft_desk', {
    // a terminal's hall, or a showroom: a field's room with a display (`flags.room.kiosk`) and no stand to raise one on
    isBay: (zone) => !!(zone?.flags?.room?.kiosk && !zone.flags.room.stand && zone.flags.hangar_ramp),
    desk: true, label: 'DESK', shop: hangar.shop, board: hangar.board,
    // a dealer that delivers to another field's roof (`flags.delivers_to`) lists the cars waiting there too, each
    // with where it is and the way to it (the screen's TO THE LIFT key sends `lift`, the room's own exit to it)
    // Each of the rest says how to get to it from here (`how`, and `go` where that's a lift), for the page a sale ends on.
    // A pad's own display (`fly`) is stood beside them already.
    list: async (player, zone) => {
      const lift = liftOut(zone), fly = !!zone?.flags?.room?.kiosk?.fly;
      const way = fly ? {} : lift ? { how: 'Take the lift up to the roof and walk up to it.', go: lift } : { how: 'Walk through to the hangar and bring it up on the floor lift there.' };
      const mine = (await hangar.list(player, zone)).map((r) => ({ ...r, ...way }));
      const field = fieldFor(player), to = getZone(field?.flags?.delivers_to);
      if (!to) return mine;
      const { rows } = await query(
        `SELECT a.id, a.name, a.custom_data, t.name tname, t.class tclass, t.hardpoints
         FROM aircraft a JOIN aircraft_types t ON t.id = a.type_id
         WHERE a.parked_zone_id = $1 AND a.owner_id = $2 AND a.is_wreck = 0 ORDER BY a.id DESC`, [to.id, player.id]);
      return [...rows.map((r) => ({ id: r.id, name: r.name || r.tname, away: `Waiting on the roof of ${fieldName(to)}. Proceed to the lift.`,
        ...(lift ? { go: lift } : {}),
        look: { cls: r.tclass, armed: false, livery: normalizeLivery(r.custom_data, aircraftLiveryModel(r.tclass, r.hardpoints)) } })), ...mine];
    },
    // a showroom with a lift up to its own pad says the way to the pad; a terminal sends you to the hangar
    call: (player, words, zone) => {
      const lift = liftOut(zone);
      return { type: 'emote', message: zone?.flags?.hangar_interior || lift
        ? `Nothing is brought down onto this floor. Yours wait up on the pad${lift ? `: take the lift, <b>${lift}</b>` : "; go out to them to fly"}.`
        : "Your aircraft are kept in the hangar. Walk through to it and bring her up on the floor lift there." };
    },
    words: { noun: 'aircraft', none: hangar.words.none },
  });
}

// The latch trucking's `lock`/`unlock` router turns (vehicle-access.js). Guarded on owner_id, so it
// only ever turns your own key; the live row is set too, or the next persist() writes the old one back.
registerVehicleLock('aircraft', async (id, ownerId, locked) => {
  const r = await query(
    `UPDATE aircraft SET custom_data = jsonb_set(COALESCE(custom_data, '{}'::jsonb), '{locked}', to_jsonb($3::boolean), true)
     WHERE id = $1 AND owner_id = $2 AND rental = 0`, [id, ownerId, !!locked]).catch(() => null);
  if (!(r?.rowCount > 0)) return false;
  const live = liveAircraft.get(id);
  if (live) live.row.custom_data = { ...(live.row.custom_data || {}), locked: !!locked };
  return true;
});

// Boarding a boat from the water lives in the swimming plugin (it owns the waterline);
// `embark`/`disembark` are ours, so we hand the verb over when there's no aircraft in
// play. A null means "not applicable here" — fall through to the aircraft answer. The
// action registry answers an unregistered type with an error rather than a null, so a
// world booted without the swimming plugin must not eat our own message.
async function tryVesselAction(type, player, broadcast, params = {}) {
  const r = await dispatchAction({ type, actor: player, params, context: { broadcast } });
  if (!r || (r.type === 'error' && /^Unknown action/.test(r.message || ''))) return null;
  return r;
}

// The Merlin's underglow from its LIGHTS page: `underglow #rrggbb` or `underglow off` (the panel adds
// `quiet`). Kept on the
// craft (custom_data.underglow) and sent with it to other pilots (airContact). Taps on the wheel come
// fast, so the write is put off a moment and the last colour wins.
// Colours a player can type by name. The seat's Shift+G steps through the same list.
const UNDERGLOW_NAMED = { blue: '#2f7bff', cyan: '#30e6ff', violet: '#a060ff', magenta: '#ff3ccf', orange: '#ff7a1a', white: '#e8f0ff', green: '#3cff7a', red: '#ff2a2a' };
async function cmdUnderglow(args, raw, player) {
  const live = player.aircraftId ? liveAircraft.get(player.aircraftId) : null;
  if (!live) return { type: 'emote', message: "You're not aboard anything." };
  if (!isHoverCraft(live.type?.class)) return { type: 'emote', message: 'This craft has no underglow.' };
  const w = String(args[0] || '').toLowerCase();
  const hex = /^#[0-9a-f]{6}$/.test(w) ? w : (w === 'off' || w === 'none') ? null : UNDERGLOW_NAMED[w];
  if (hex === undefined) return { type: 'emote', message: 'Usage: underglow #rrggbb, a colour (' + Object.keys(UNDERGLOW_NAMED).join(', ') + '), or underglow off.' };
  const cd = live.row.custom_data || (live.row.custom_data = {});
  if (hex) cd.underglow = hex; else delete cd.underglow;
  clearTimeout(live._glowSave);
  live._glowSave = setTimeout(() => { persist(live).catch(() => {}); }, 1500);
  if (live.row.airborne) relayContacts(live);
  // The panel's own wheel shows the pick, so a tap says nothing in the log; typed, it answers.
  if (String(args[1] || '').toLowerCase() === 'quiet') return { type: 'noop' };
  return { type: 'emote', message: hex ? `Underglow set to ${hex}.` : 'Underglow off.' };
}

// OUT ONTO AN OPEN PAD (state.js isOpenPad): she stands on the deck where she came down, and you're on foot beside her
// in the 3-D view, with the seat's last frame held till it's drawn (`view` on the close). True when it took the
// player; on a display with no 3-D the caller's own way out runs. `gone`: she's being scrapped, so nothing is stood there.
async function ontoOpenPad(player, live, { gone = false } = {}) {
  const zone = getZone(player.current_zone);
  if (!isOpenPad(zone)) return false;
  if (!gone && live.row.owner_id && live.row.custom_data?.charter !== true && !live.row.is_wreck)
    raiseStand(zone.id, live.row.owner_id, { kind: 'aircraft', id: live.row.id, name: live.row.name || live.type.name, look: standLook(live.row, live.type) }, { settled: true });
  if (textMinigamesSync(player)) return false;
  const pid = player.id, doors = isHoverCraft(live.type?.class) && !isHoverBike(live.type?.class);
  sendToPlayer(pid, { type: 'cockpit_close', view: 'room' });
  detach(player, { restore: false });
  setTimeout(() => {
    const p = getLivePlayer(pid);
    if (p && p.current_zone === zone.id && !p.aircraftId) emit('roomstage.open', { player: p, world: true, beside: true });
  }, doors ? 1200 : 60).unref?.();
  return true;
}
// what a stand draws of an aircraft: its class, its armed mesh or not, and its paint
const standLook = (row, type) => ({ cls: type.class, armed: type.class === 'heli' && (type.hardpoints || 0) > 0,
  livery: normalizeLivery(row.custom_data, aircraftLiveryModel(type.class, type.hardpoints)) });

async function cmdDisembark(args, raw, player, broadcast) {
  const live = player.aircraftId ? liveAircraft.get(player.aircraftId) : null;
  if (!live) {
    const vessel = await tryVesselAction('VESSEL_DISEMBARK', player, broadcast);
    if (vessel) return vessel;
    const boat = await tryVesselAction('BOAT_DISEMBARK', player, broadcast);
    if (boat) return boat;
    // a truck or a racer, which have their own words for it
    const e = vehicleExitOf(player);
    if (e) return e.moving ? { type: 'emote', message: "It's still moving. Stop first, or <b>bail</b> to jump." } : e.step(broadcast);
    return { type: 'emote', message: "You're not aboard anything." };
  }
  // A continuous heli sets down off-field without sending a `land` event — the client
  // keeps the sim "flying" so the pilot can lift straight off again, so the server still
  // marks it airborne even while it's sitting on the ground. Commit the set-down HERE,
  // on climb-out: park it on the tile it's actually on, so you step out where you landed
  // rather than back at the field you took off from (parkAt moves everyone's current_zone).
  if (live.row.airborne && player.seat === 'pilot' && isContinuous(live) && live.cont?.onGround) {
    const under = surfaceAt(live.row.grid_x, live.row.grid_y);
    // (over water a VTOL that's standing on something is on the Echelon's pad, which is aft of the ship's own tile)
    const spot = under && districtBiome(under) !== 'water' ? under : craftIsVtol(live) ? yachtFieldNear(live.row.grid_x, live.row.grid_y) : null;
    if (spot) await parkAt(live, spot.id, { leaving: player.id });
  }
  if (live.row.airborne) return { type: 'emote', message: "You can't step out: you're in the air. <b>bail</b> jumps." };
  const name = live.type.name;
  const wasWalkable = isWalkableCabin(live);
  // A hover bike parked empty shows nobody on its saddle.
  if (player.seat === 'pilot') live._rider = null;
  // Shutting down and climbing out of the pilot's seat parks her: an owned craft's latch goes on,
  // whoever was flying her (a stranger who took her leaves her locked against the next one), and
  // the open-tile index learns where she stands. One write, through persist().
  if (player.seat === 'pilot' && isPrivateCraft(live.row) && !live.row.is_wreck) {
    live.row.custom_data = { ...(live.row.custom_data || {}), locked: true };
    await persist(live).catch(() => {});
    // where she stands, to the metre the client flew her to, so the street on foot draws her there (parkedCraftNear)
    indexAircraft(live.row, live.type.name, { x: live.fx ?? live.row.grid_x ?? 0, y: live.fy ?? live.row.grid_y ?? 0, hdg: live.row.heading, cls: live.type.class, cd: live.row.custom_data || null, left: true });
  }
  // Out of any aircraft on the street you're on foot in GLASS beside her, with no text or loading screen between
  // (vehicle-access.js leaveSeat): the seat goes at once, its last frame held till the street's drawn. Off a hover craft
  // with nobody left in her, the view on foot plays you getting off her (panels/ride-shot.js), and puts you beside her.
  // In a room (a showroom, a hangar) it's the room, for a hover craft; plugins/roomstage answers `roomstage.open`.
  const hover = isHoverCraft(live.type?.class), pid = player.id, zone0 = getZone(player.current_zone);
  // On a roof pad, never left it: she's still standing on the deck, and you're beside her
  if (!wasWalkable && await ontoOpenPad(player, live)) {
    if (liveAircraft.has(live.row.id) && isContinuous(live)) pushContext(live);
    broadcast(zone0.id, { type: 'zone_event', message: `${player.handle} climbs down out of the ${name}.` }, pid);
    return { type: 'emote', message: `You climb down out of the ${name}.` };
  }
  const street = !wasWalkable && !zone0?.flags?.hangar_interior && opensStreet(player, player.current_zone);
  // A hangar with its own screen is walked too, off anything that flies: the bay used to open over it.
  const room = !street && !textMinigamesSync(player) && (hasDisplay(zone0) || (hover && !zone0?.flags?.hangar_interior && zone0?.map_id !== 'map_world'));
  if (street) {
    const at = { x: live.fx ?? live.row.grid_x, y: live.fy ?? live.row.grid_y, hdg: toDeg(live.row.heading) };   // (the row's is text, a compass word on one that's never flown)
    leaveSeat(player, 'cockpit_close', player.current_zone, { at, side: hover ? 1.6 : 3, ride: hover && player.seat === 'pilot' && live.occupants?.size === 1 && (() => {
      const c = parkedCraftNear(at.x, at.y, 2, pid).find((q) => q.id === live.row.id);
      return c ? { id: c.id, cls: c.cls, x: c.x, y: c.y, hdg: c.hdg } : null;
    }) });
  } else if (room) sendToPlayer(pid, { type: 'cockpit_close', view: 'room' });
  detach(player, { restore: !street && !room });   // for a walkable cabin, this also steps the player out onto the parked ramp
  // A remaining pilot's cabin readout updates as riders leave.
  if (liveAircraft.has(live.row.id) && isContinuous(live)) pushContext(live);
  broadcast(player.current_zone, { type: 'zone_event', message: `${player.handle} climbs down out of the ${name}.` }, player.id);
  // Climbed out inside a walk-in hangar (a charter set you down here, or you taxied
  // your own craft in) → drop straight onto the hangar floor, same as walking in.
  const inHangarBay = getZone(player.current_zone)?.flags?.hangar_interior;
  if (inHangarBay && !room) await pushHangarBay(player);
  // The room, once the client has shown the doors swing and shut the cockpit (cockpit.js holdForDoors, 950 ms), or the
  // cockpit's close lands on top of the view. A bike has no doors to wait for.
  if (room) setTimeout(() => {
    const p = getLivePlayer(pid);
    if (p && p.current_zone === zone0.id && !p.aircraftId) emit('roomstage.open', { player: p, world: true });
  }, hover && !isHoverBike(live.type?.class) ? 1200 : 60);
  // Walkable cabin: detach relocated us onto the ramp — render that room so the client
  // leaves the cabin cleanly (there was no cockpit HUD whose close would trigger it).
  if (wasWalkable && !inHangarBay) {
    const look = await lookPayload(player);
    if (look) { look.message = `<span class="text-dim">You climb down out of the ${name}.</span>\n${look.message}`; return look; }
  }
  return { type: 'emote', message: `You climb down out of the ${name}.` };
}

// Out of an aircraft at any time (`bail`, H: skydive.js getOut). Off the ground it's the fall; rolling along it, off the
// door sill, and with nobody left in her she rolls to a stop by herself.
const ROLLING_KT = 3;
registerVehicleExit('aircraft', (player) => {
  const live = player.aircraftId ? liveAircraft.get(player.aircraftId) : null;
  if (!live) return null;
  if (live.row.airborne && !live.cont?.onGround) return { kind: 'aircraft', name: live.type.name, fly: (broadcast) => bailOut(player, live, broadcast) };
  const near = (f, g) => (Number.isFinite(f) && Math.abs(f - g) <= 1 ? f : g), v = Math.abs(live.cont?.airspeed || 0) * KT_MS;
  const x = near(live.fx, live.row.grid_x), y = near(live.fy, live.row.grid_y);
  return {
    kind: 'aircraft', name: live.type.name, moving: v > ROLLING_KT * KT_MS && !!live.row.engine_on, x, y, hdg: toDeg(live.row.heading), v, z: 1, side: 1.4, pace: PACE.air.ground * 8, close: 'cockpit_close',
    step: (broadcast) => cmdDisembark([], 'disembark', player, broadcast),
    go: async () => {
      const pilot = player.seat === 'pilot';
      if (pilot) live._rider = null;
      detach(player, { restore: false });
      if (!pilot) return;
      if (!live.occupants.size) return coast(live, { x, y, v });
      // somebody's still in it: it rolls to a stop with them
      live.row.engine_on = 0; live.row.throttle = 0;
      live.cont = { ...(live.cont || {}), airspeed: 0 };
      toOccupants(live, `<span class="text-amber">${player.handle} jumps out of the pilot's seat. The engine cuts out and the ${live.type.name} rolls to a stop.</span>`);
      await persist(live);
    },
  };
});

// ── Cabin window — look out at the moving world from a walkable cabin ──────────
// Opens the through-hull passenger view (the same windshield a charter passenger
// rides) as an overlay over the cabin room; a second `window` (or `window close`)
// turns back to the room. Only from a windowed cabin room aboard a walkable craft.
async function cmdWindow(args, raw, player) {
  const live = player.aircraftId ? liveAircraft.get(player.aircraftId) : null;
  if (!live) return { type: 'emote', message: "There's no window here to look out of." };
  // A text-only rider on an ORDINARY craft has no cabin room to be in — the same verb
  // is their way to take the view for one leg without giving up the preference. The
  // toggle-off below closes it and pushHud goes back to skipping them.
  if (!isWalkableCabin(live) && player.textTravel) {
    const shut = /^(close|shut|off|away)$/i.test((args[0] || '').trim());
    if (player.cabinWindowOpen || shut) {
      player.cabinWindowOpen = false;
      closeHud(player.id);
      return { type: 'emote', message: 'You turn away from the window and let the flight be a sound again.' };
    }
    player.cabinWindowOpen = true;
    pushWindowTo(live, player);
    return { type: 'noop' };
  }
  if (!isWalkableCabin(live)) return { type: 'emote', message: "There's no window here to look out of." };
  const zone = getZone(player.current_zone);
  if (!isCabinZone(zone, live)) return { type: 'emote', message: "You're not in the cabin." };
  const closing = /^(close|shut|off|away)$/i.test((args[0] || '').trim());
  if (player.cabinWindowOpen || closing) {
    player.cabinWindowOpen = false;
    closeHud(player.id);   // client drops the overlay and re-renders the cabin room
    return { type: 'emote', message: 'You turn back from the window into the cabin.' };
  }
  if (!zone?.flags?.cabin_window) return { type: 'emote', message: "There's no window in here. Try the main cabin or the flight deck." };
  player.cabinWindowOpen = true;
  pushWindowTo(live, player);   // pushHud then keeps it live each tick while open
  return { type: 'noop' };
}
// Walking to another room (or stepping off) closes any open window overlay — the move
// renders the new room, and pushHud should stop feeding the now-stale window.
on('zone.entered', ({ actor }) => { if (actor?.cabinWindowOpen) actor.cabinWindowOpen = false; });

// ── Flight-deck control: take the controls / hand off (walkable base) ──────────
// The keystone of a walkable flying base (the Leviathan). A base is BOARDED into its
// cabin and walked on foot; you fly her by stepping up to the flight deck and taking
// the controls (into the real cockpit sim), and step back out with `handoff`. Mirrors
// the Echelon's "take the helm": control is gated to the one room that holds the seat.
async function cmdTakeControls(args, raw, player) {
  const live = player.aircraftId ? liveAircraft.get(player.aircraftId) : null;
  if (!live) return { type: 'emote', message: "You're not aboard anything." };
  if (!isWalkableCabin(live)) return { type: 'emote', message: 'There are no controls to take here.' };
  if (player.seat === 'pilot') return { type: 'emote', message: 'You already have the controls.' };
  const zone = getZone(player.current_zone);
  if (!zone?.flags?.flightdeck || !isCabinZone(zone, live))
    return { type: 'emote', message: 'You have to be up at the <b>flight deck</b> to take the controls.' };
  const other = pilotOf(live);
  if (other) return { type: 'emote', message: `${getLivePlayer(other)?.handle || 'Someone'} already has the controls. They'd have to <b>handoff</b> first.` };
  if (live.crew) return { type: 'emote', message: `The crew have the controls until they set her down at ${live.crew.destName}.` };
  if (!(await isPilotLicensed(player)))
    return { type: 'emote', message: '<span class="text-amber">You\'re not rated to fly. See the flight examiner at Coldwater Regional (its hangar office) for a checkride.</span>' };
  // Take the seat: step out of the flight-deck room (you're flying her now, not walking
  // it) and into the cockpit sim. She stays parked until you fly her off the deck.
  removePlayerFromZone(player.id, zone.id);
  player.seat = 'pilot'; live.pilotId = player.id; player.cabinWindowOpen = false;
  await enterCockpit(player, live);
  if (isContinuous(live)) pushContext(live);   // refresh the cabin-occupancy readout for anyone still walking aft
  sendToZoneExcept(zone.id, { type: 'zone_event', message: `${player.handle} drops into the pilot's seat and takes the controls.`, refresh: true }, new Set([player.id]));
  return { type: 'noop' };
}

// The counterpart: leave the seat and step back into the walkable cabin. On the ground
// only for now — leaving the controls AIRBORNE (to an NPC pilot who keeps her flying) is
// a later slice, so here you set her down first.
async function cmdHandoff(args, raw, player) {
  const live = player.aircraftId ? liveAircraft.get(player.aircraftId) : null;
  if (!live) return { type: 'emote', message: "You're not aboard anything." };
  if (!isWalkableCabin(live)) return { type: 'emote', message: "There's nothing to hand off here." };
  if (player.seat !== 'pilot') return { type: 'emote', message: "You don't have the controls." };
  // Mid-air hand-off: the crew take over and fly her to the nearest field, setting her down
  // there, while you go walk the cabin. (Dispatching the crew to ANY charted destination waits
  // on the NAV console; for now it's the nearest field.) On the ground it's just a straight
  // step out of the seat — the base sits parked as a landmark.
  let handedToCrew = null;
  if (live.row.airborne) {
    const nd = live.navDest;
    if (nd?.loiter) {
      // Charted a bare tile → the crew hold a gentle orbit over it until fuel forces a divert.
      live.crew = { mode: 'loiter', phase: 'ingress', loiterX: nd.tx, loiterY: nd.ty, name: nd.name || `${nd.tx},${nd.ty}`, tx: nd.tx, ty: nd.ty, theta: 0 };
      handedToCrew = `a holding orbit over ${live.crew.name}`;
    } else {
      // Charted a field (or nothing → nearest): run straight there and set down.
      const target = navTarget(live);
      if (!target) return { type: 'emote', message: "There's no field within reach for the crew to make. You'll have to set her down yourself." };
      live.crew = { mode: 'field', destZone: target.id, destName: target.name, tx: target.tx, ty: target.ty };
      handedToCrew = target.name;
    }
    live.fx = live.row.grid_x; live.fy = live.row.grid_y;
    delete live._contHdg; delete live._contPitch; live._contAlt = live.cont?.altitude ?? 480;
    chaseCont(live);   // seed the moving-world attitude the cabin windows read
  }
  live.pilotId = null; player.seat = 'passenger';
  closeHud(player.id);
  const look = await boardCabin(player, live);
  if (isContinuous(live)) pushContext(live);
  if (handedToCrew) toOccupants(live, `<span class="text-cyan">The crew take the controls. "We'll bring her into ${handedToCrew}. Make yourself at home."</span>`);
  const msg = handedToCrew
    ? `<span class="text-dim">You hand the controls to the crew and step back into the cabin, they're taking her into ${handedToCrew}.</span>`
    : '<span class="text-dim">You ease back from the controls and leave the seat. She\'s yours to walk.</span>';
  if (look) { look.message = `${msg}\n${look.message}`; return look; }
  return { type: 'emote', message: msg };
}

// ── Orders to the crew: circle an area / land at an airport ─────────────────────
// Plain imperative verbs over the same NAV+crew machinery. `circle [x y]` holds an
// orbit (here or a tile); `landat <field>` brings her down at an airport. Each either
// REDIRECTS a crew already flying, or (if you're at the controls) hands off to the crew
// with that order so they fly it while you walk. Thin wrappers over cmdNav/cmdHandoff.
async function cmdCircle(args, raw, player) {
  const live = player.aircraftId ? liveAircraft.get(player.aircraftId) : null;
  if (!live || !isWalkableCabin(live)) return { type: 'emote', message: "You're not aboard a Leviathan." };
  let tx = live.row.grid_x || 0, ty = live.row.grid_y || 0;
  const m = args.join(' ').match(/(-?\d+)\D+(-?\d+)/);
  if (m) { tx = +m[1]; ty = +m[2]; }
  if (live.crew) return cmdNav(['loiter', String(tx), String(ty)], `nav loiter ${tx} ${ty}`, player);   // redirect the flying crew
  if (player.seat === 'pilot' && live.row.airborne) { live.navDest = { loiter: true, tx, ty, name: `${tx},${ty}` }; return cmdHandoff([], 'handoff', player); }
  // Parked → the crew take her off themselves. Same dispatch the DEADHEAD app uses to launch her
  // remotely; there was never a reason it should work from a tablet across town but not from a seat
  // in her own cabin. Refused while YOU hold the controls — she must not leap off the deck with a
  // player sitting in the cockpit sim.
  if (!live.row.airborne) {
    if (player.seat === 'pilot') return { type: 'emote', message: "You've got the controls: fly her off yourself, or <b>handoff</b> and ask again." };
    const dep = crewLaunchCheck(live); if (dep) return dep;
    remoteDispatchLoiter(live, tx, ty);
    return { type: 'emote', message: `<span class="text-dim">You pass the word forward. The crew spin her up for a hold over ${tx},${ty}.</span>` };
  }
  return { type: 'emote', message: 'No crew is flying her. Take the controls or hand off first.' };
}
async function cmdLandAt(args, raw, player) {
  const live = player.aircraftId ? liveAircraft.get(player.aircraftId) : null;
  if (!live || !isWalkableCabin(live)) return { type: 'emote', message: "You're not aboard a Leviathan." };
  const arg = args.join(' ').trim();
  if (!arg) return cmdNav([], 'nav', player);   // no field named → show the list to choose from
  if (live.crew) return cmdNav([arg], `nav ${arg}`, player);   // redirect the flying crew to land there
  if (player.seat === 'pilot' && live.row.airborne) {
    const r = await cmdNav([arg], `nav ${arg}`, player);
    if (r?.type === 'emote' && /course charted/i.test(r.message || '')) return cmdHandoff([], 'handoff', player);
    return r;   // couldn't resolve the field → pass the error back
  }
  // Parked → this is a DEPARTURE order, not a landing one: the crew take off and fly you there.
  if (!live.row.airborne) {
    if (player.seat === 'pilot') return { type: 'emote', message: "You've got the controls: fly her off yourself, or <b>handoff</b> and ask again." };
    const dep = crewLaunchCheck(live); if (dep) return dep;
    if (!remoteDispatchField(live, arg)) return { type: 'emote', message: `No airfield matches "${_stripTags(arg)}". Try <b>nav</b> for the list.` };
    return { type: 'emote', message: `<span class="text-dim">You pass the word forward. The crew spin her up: next stop ${live.crew?.destName || arg}.</span>` };
  }
  return { type: 'emote', message: 'No crew is flying her. Take the controls or hand off first.' };
}

// Can the crew legally take her off right now? Returns an emote to REFUSE with, or null to go.
// The crew are competent, not miracle workers: an empty aeroplane on a dead tank stays put, and
// they won't launch out of a hangar bay she has to be towed out of first.
function crewLaunchCheck(live) {
  if ((live.row.fuel || 0) <= 0) return { type: 'emote', message: "<span class=\"text-amber\">The crew wave it off: she's dry. Refuel her first.</span>" };
  if (live.row.is_wreck) return { type: 'emote', message: "She's a wreck. Nobody's flying her anywhere." };
  return null;
}

// The crew's destination: a NAV-charted airfield if one is set, else the nearest field.
// Returns { id, name, tx, ty } (grid coords resolved) or null if there's no field at all.
function navTarget(live) {
  if (live.navDest) {
    const z = getZone(live.navDest.destZone);
    return { id: live.navDest.destZone, name: live.navDest.destName, tx: live.navDest.tx ?? z?.grid_x, ty: live.navDest.ty ?? z?.grid_y };
  }
  const near = nearestAirfield(live.row.grid_x, live.row.grid_y, { needsRunway: !craftIsVtol(live) });
  if (!near) return null;
  const z = getZone(near.id);
  return { id: near.id, name: near.name, tx: z?.grid_x, ty: z?.grid_y };
}

// ── NAV console: chart the crew's course from the flight deck ──────────────────
// `nav` lists the airfields (distance in tiles) the crew can make; `nav <field>` charts one;
// `nav clear` drops it. A charted course is where a mid-air `handoff` sends the crew — and if
// they're already flying it retargets them in place. Flight-deck only (that's where the console is).
async function cmdNav(args, raw, player) {
  const live = player.aircraftId ? liveAircraft.get(player.aircraftId) : null;
  if (!live) return { type: 'emote', message: "You're not aboard anything." };
  if (!isWalkableCabin(live)) return { type: 'emote', message: "There's no NAV console here." };
  const arg = args.join(' ').trim().toLowerCase();
  if (/^(clear|off|cancel|none)$/.test(arg)) {
    if (!live.navDest) return { type: 'emote', message: 'No course is charted.' };
    const was = live.navDest.name; delete live.navDest;
    return { type: 'emote', message: `Course to ${was} cleared: a hand-off now defaults to the nearest field.` };
  }
  // `nav loiter <x> <y>` — chart a bare tile the crew will circle (also how the DEADHEAD map's
  // tap-empty-space sets a hold point). Fuel-aware: the crew orbit it until they must divert.
  const lm = arg.match(/^loiter\s+(-?\d+)\s+(-?\d+)$/);
  if (lm) {
    const tx = +lm[1], ty = +lm[2];
    live.navDest = { loiter: true, tx, ty, name: `${tx},${ty}` };
    if (live.crew) {   // already flying → bring the crew around to hold it now
      live.crew = { mode: 'loiter', phase: 'ingress', loiterX: tx, loiterY: ty, name: `${tx},${ty}`, tx, ty, theta: 0 };
      toOccupants(live, `<span class="text-cyan">The crew come around for a holding orbit over ${tx},${ty}.</span>`);
      return { type: 'emote', message: `<span class="text-green">Loiter point set at <b>${tx},${ty}</b>: the crew are bringing her around.</span>` };
    }
    return { type: 'emote', message: `<span class="text-green">Loiter point set at <b>${tx},${ty}</b>.</span> <span class="text-dim">Hand off and the crew orbit it until fuel forces a divert to land.</span>` };
  }
  const fields = listAirfields({ needsRunway: !craftIsVtol(live) }).filter(f => f.id !== live.row.parked_zone_id);
  const cheb = (f) => Math.max(Math.abs(f.gx - (live.row.grid_x || 0)), Math.abs(f.gy - (live.row.grid_y || 0)));
  if (!arg) {
    if (!fields.length) return { type: 'emote', message: 'No airfields on the charts.' };
    const cur = live.navDest ? `\n<span class="text-cyan">Charted: <b>${live.navDest.name}</b>: <span class="action-link" data-action="cmd" data-cmd="nav clear">clear</span></span>` : '';
    const rows = fields.sort((a, b) => cheb(a) - cheb(b)).map(f =>
      `<span class="furniture-label">${cheb(f)}</span> <span class="action-link" data-action="cmd" data-cmd="nav ${f.id}" title="chart a course">${f.name}</span>`);
    return { type: 'output', message: `<span class="text-dim">NAV: chart the crew's destination (distance in tiles):</span>\n${rows.join('\n')}${cur}` };
  }
  const dest = fields.find(f => f.id.toLowerCase() === arg || f.name.toLowerCase() === arg)
    || fields.find(f => f.name.toLowerCase().includes(arg) || f.id.toLowerCase().includes(arg));
  if (!dest) return { type: 'emote', message: `No airfield matches "${args.join(' ')}". Type <b>nav</b> for the list.` };
  live.navDest = { destZone: dest.id, destName: dest.name, tx: dest.gx, ty: dest.gy };
  if (live.crew) {   // already flying → bring them around to land at the new field (drops any loiter)
    live.crew = { mode: 'field', destZone: dest.id, destName: dest.name, tx: dest.gx, ty: dest.gy };
    toOccupants(live, `<span class="text-cyan">The crew adjust course, now inbound to land at ${dest.name}.</span>`);
    return { type: 'emote', message: `<span class="text-green">Course reset for <b>${dest.name}</b>: the crew are bringing her around.</span>` };
  }
  return { type: 'emote', message: `<span class="text-green">Course charted for <b>${dest.name}</b>.</span> <span class="text-dim">Hand off (<b>handoff</b>) and the crew will take her there.</span>` };
}

// ── Crew autopilot: fly a handed-off base, hold or land it, burning fuel as she goes ──
// Engaged by a mid-air `handoff` (live.crew). Two modes:
//   field  — run straight to a charted airfield and set her down.
//   loiter — fly to a chosen tile and circle it in a GENTLE, cruise-speed orbit, burning fuel,
//            until only bingo fuel remains to reach the nearest field and land — then divert
//            there and set down ("brings her home"). Occupants stay aboard the whole time.
// Uses charter's stepToward + chaseCont for the cabin-window attitude.
const CREW_ORBIT_R = 2.5;        // loiter radius (tiles) — a wide, lazy circle, not a tight turn
const CREW_RESERVE_TICKS = 6;    // fuel margin kept on top of the run-to-field estimate
function crewBurn(live) { return effStats(live).burn || live.type.fuel_burn_base || 2; }   // fuel per crew tick

// Fuel the crew needs to reach `field` from the current tile and land (with a margin).
function crewDivertFuel(live, field) {
  if (!field) return Infinity;
  const z = getZone(field.id);
  const d = Math.max(Math.abs((z?.grid_x ?? 0) - (live.row.grid_x || 0)), Math.abs((z?.grid_y ?? 0) - (live.row.grid_y || 0)));
  return (d / CRUISE_TILES + CREW_RESERVE_TICKS) * crewBurn(live);
}

// Set the base down where she's arrived — PARK in place (occupants stay aboard, unlike a charter).
async function crewLand(live, destZone, destName) {
  const z = getZone(destZone);
  if (z) { live.row.grid_x = z.grid_x; live.row.grid_y = z.grid_y; live.fx = z.grid_x; live.fy = z.grid_y; const rw = runwayFor(z); if (rw) live.row.heading = String(rw.hdg); }
  live.row.airborne = 0; live.row.altitude_band = 'ground'; live.row.parked_zone_id = destZone; live.row.throttle = 0; live.cont = null;
  // The crew SHUT HER DOWN once she's on the blocks. Beyond being what a crew does, this is what
  // makes the arrival audible from the cabin: engine_on going false is the edge pushHud turns into
  // the spool-down arc, so you hear the engines wind off after the wheels touch instead of the
  // aeroplane simply going quiet. It also leaves her cold, which is the state the visor opens in.
  live.row.engine_on = 0;
  delete live.crew;
  await persist(live);
  pushHud(live);
  toOccupants(live, `<span class="text-green">A gentle thump: the crew bring her home at ${destName}. Step up to the flight deck to <b>takecontrols</b> again, or <b>disembark</b>.</span>`);
}

// One crew-autopilot tick for one base. Exported (via _test) so the regress can drive it.
async function crewStep(live) {
  const c = live.crew; if (!c) return;
  live.row.fuel = Math.max(0, (live.row.fuel || 0) - crewBurn(live));   // every tick burns fuel — the point of the divert

  if (c.mode === 'loiter' && c.phase === 'loiter') {
    const near = nearestAirfield(live.row.grid_x, live.row.grid_y, { needsRunway: !craftIsVtol(live) });
    if (!near || live.row.fuel <= crewDivertFuel(live, near)) {
      c.phase = 'divert';
      const z = getZone(near?.id);
      c.destZone = near?.id; c.destName = near?.name || 'the nearest field';
      c.tx = z?.grid_x ?? c.loiterX; c.ty = z?.grid_y ?? c.loiterY;
      toOccupants(live, `<span class="text-cyan">The crew break off the orbit, down to divert fuel. Bringing her into ${c.destName} to set down.</span>`);
      // fall through to the transit leg below
    } else {
      // Gentle cruise-speed orbit: advance a small arc so tangential speed ≈ cruise (dθ = v / R).
      c.theta = (c.theta || 0) + CRUISE_TILES / CREW_ORBIT_R;
      live.fx = c.loiterX + Math.cos(c.theta) * CREW_ORBIT_R;
      live.fy = c.loiterY + Math.sin(c.theta) * CREW_ORBIT_R;
      live.row.grid_x = Math.round(live.fx); live.row.grid_y = Math.round(live.fy);
      live.row.heading = String((Math.round(c.theta * 180 / Math.PI + 90) % 360 + 360) % 360);   // nose on the tangent
      chaseCont(live, 999);
      pushHud(live);
      return;
    }
  }
  // Transit leg: ingress toward the loiter tile, or run in to a field (charted or divert).
  const step = stepToward(live.fx, live.fy, c.tx, c.ty, CRUISE_TILES);
  live.fx = step.fx; live.fy = step.fy;
  live.row.grid_x = Math.round(live.fx); live.row.grid_y = Math.round(live.fy);
  live.row.heading = String(Math.round(bearingDeg(live.fx, live.fy, c.tx, c.ty)));
  if (step.arrived) {
    if (c.mode === 'loiter' && c.phase === 'ingress') {
      c.phase = 'loiter'; c.theta = 0;
      toOccupants(live, `<span class="text-cyan">The crew settle into a wide, lazy orbit over ${c.name}. "We'll hold here till the fuel says otherwise."</span>`);
      chaseCont(live, 999); pushHud(live);
    } else {
      await crewLand(live, c.destZone, c.destName);
    }
  } else {
    chaseCont(live, step.d); pushHud(live);
  }
}

async function crewTick() {
  for (const live of [...liveAircraft.values()].filter(l => l.crew)) {
    try { await crewStep(live); } catch (e) { console.error('[flight] crew step error:', e.message); }
  }
}
schedule('2.5s', () => crewTick().catch(e => console.error('[flight] crew tick error:', e.message)));

// ── Engine / throttle ─────────────────────────────────────────────────────────
export function requirePilot(player) {
  const live = player.aircraftId ? liveAircraft.get(player.aircraftId) : null;
  if (!live) return { err: { type: 'emote', message: "You're not aboard an aircraft." } };
  if (player.seat !== 'pilot') return { err: { type: 'emote', message: "You're not in the pilot's seat." } };
  return { live };
}

async function cmdStartup(args, raw, player, broadcast) {
  const { live, err } = requirePilot(player); if (err) return err;
  // A text pilot has no ENGINE switch to flip — the verb IS their switch, so the
  // continuous-craft refusal below only applies to someone sitting in the 3D cockpit.
  if (isContinuous(live) && !live.textPilot) return { type: 'emote', message: 'Flip the <b>ENGINE</b> switch on the cockpit panel.' };
  if (live.row.airborne) return { type: 'emote', message: "The engine's already running: you're flying it." };
  if (live.row.engine_on && enginesAllStable(live)) return { type: 'emote', message: 'Engines are lit and stable.' };
  if (live.row.engine_on && live.runup) return { type: 'emote', message: 'Already running up. Watch the gauges settle.' };
  if (live.row.fuel <= 0) return { type: 'emote', message: 'Dry tank. Nothing to burn: you\'ll need to refuel.' };
  const chk = await skillCheck(player, 'piloting', Math.max(2, takeoffDifficulty(live) - 3));
  if (!chk.success) {
    return { type: 'emote', message: 'A starter cartridge misfires: the engine coughs and dies. Reset and try again.' };
  }
  // Begin a live run-up: engines spin and warm toward their stable idle band.
  live.row.engine_on = 1;
  live.runup = true;
  initEngines(live);
  live.engines.forEach((e, i) => { e.spoolAt = i * 1.2; e.t = 0; });  // stagger multi-engine starts
  await persist(live);
  pushHud(live);
  await awardSkillUse(player.id, 'piloting', PILOT_IP.ROUTINE);
  // A text pilot's `startup` IS the engine-master switch, so it's what advances the
  // checkride out of its STARTUP stage (the 3D cockpit reports `flightevent engineon`).
  if (live.textPilot && live.checkride) await checkrideEvent(live, 'engineon', [], player);
  const n = engineCount(live);
  broadcast(player.current_zone, { type: 'zone_event', message: `The ${live.type.name} whines and its ${n > 1 ? n + ' engines' : 'engine'} spin up.` }, player.id);
  return { type: 'emote', message: `<span class="text-cyan">Starter engaged: ${n > 1 ? 'all ' + n + ' engines' : 'the engine'} spooling up.</span> Watch the temps climb and <b>settle to green</b> before you roll: a cold engine can fail on takeoff.` };
}

// Run-up ticker (1s) — warms each engine toward its stable idle band; announces
// when the whole plant is green. Faster than the flight tick so the gauges live.
async function runupTick() {
  for (const live of liveAircraft.values()) {
    if (!live.runup || !live.engines) continue;
    let allStable = true;
    for (const e of live.engines) {
      e.t = (e.t || 0) + 1;
      if (e.t < (e.spoolAt || 0)) { allStable = false; continue; }   // not yet cranking
      e.temp += (ENGINE_IDLE - e.temp) * 0.28 + (Math.random() - 0.5) * 3;
      if (Math.abs(e.temp - ENGINE_IDLE) <= ENGINE_STABLE_BAND) { e.stableFor = (e.stableFor || 0) + 1; }
      else e.stableFor = 0;
      e.stable = (e.stableFor || 0) >= 3;
      if (!e.stable) allStable = false;
    }
    syncEngineTemp(live);
    if (allStable) {
      live.runup = false;
      await persist(live);
      toOccupants(live, '<span class="text-green">All engines stable and in the green. Cleared to roll: <b>throttle</b> up and <b>takeoff</b>.</span>');
    }
    pushHud(live);
  }
}
schedule('1s', () => runupTick().catch(e => console.error('[flight] runup error:', e.message)));

async function cmdShutdown(args, raw, player, broadcast) {
  const { live, err } = requirePilot(player); if (err) return err;
  // Mirror of cmdStartup's refusal, and it's here for the same reason: in the 3D cockpit the
  // ENGINE switch IS the master, and `updateCockpit` returns early while the continuous sim owns
  // the pane — so a pushed HUD never reaches it. Without this guard the verb wrote engine_on=0 on
  // a craft whose sim was still running: the prop kept turning and the lights stayed lit, and the
  // row disagreed with the aeroplane until the panel sent its next flightevent.
  if (isContinuous(live) && !live.textPilot) return { type: 'emote', message: 'Flip the <b>ENGINE</b> switch on the cockpit panel.' };
  if (live.row.airborne) return { type: 'emote', message: "You're NOT shutting the engine down up here." };
  if (!live.row.engine_on) return { type: 'emote', message: "The engine's already cold." };
  live.row.engine_on = 0; live.row.throttle = 0;
  await persist(live); pushHud(live);
  return { type: 'emote', message: 'You kill the engine. It winds down to a tick and then silence.' };
}

async function cmdThrottle(args, raw, player) {
  const { live, err } = requirePilot(player); if (err) return err;
  if (!live.row.engine_on) return { type: 'emote', message: 'The engine is off. Nothing to throttle.' };
  if (live.textPilot) return cmdTextThrottle(args, player);   // sets the target the sim flies, not the row directly
  const n = parseInt(args[0], 10);
  if (Number.isNaN(n)) return { type: 'emote', message: 'Throttle to what? Try `throttle 0`–`throttle 100`.' };
  live.row.throttle = Math.max(0, Math.min(100, n));
  pushHud(live);
  return { type: 'emote', message: `Throttle set to ${live.row.throttle}%.` };
}

// ── Heading / altitude ────────────────────────────────────────────────────────
async function cmdHeading(args, raw, player) {
  const { live, err } = requirePilot(player); if (err) return err;
  if (live.textPilot) return cmdTextTurn(args, player);
  if (!live.row.airborne) return { type: 'emote', message: 'Set a heading once you\'re in the air.' };
  const arg = (args[0] || '').toLowerCase();
  const card = DIR_ALIASES[arg] || arg;
  let deg;
  if (DIRS[card]) deg = toDeg(card);
  else if (/^\d{1,3}$/.test(arg)) deg = ((parseInt(arg, 10) % 360) + 360) % 360;
  else return { type: 'emote', message: 'Heading where? A compass point (n, se, …) or a bearing (`heading 247`).' };
  setHeading(live, deg); live.hover = false; pushHud(live);
  return { type: 'emote', message: `Coming around to <b>${String(deg).padStart(3, '0')}°</b> (${degToCardinal(deg).toUpperCase()}).` };
}

async function cmdClimb(args, raw, player) {
  const { live, err } = requirePilot(player); if (err) return err;
  if (live.textPilot) return cmdTextClimb(args, player);
  if (!live.row.airborne) return { type: 'emote', message: 'You need to be airborne to climb.' };
  const cur = BANDS.indexOf(live.row.altitude_band), ceil = effStats(live).ceiling;
  if (cur >= ceil) return { type: 'emote', message: `The ${live.type.name} won't climb past ${BAND_LABEL[BANDS[ceil]]}.` };
  const chk = await skillCheck(player, 'piloting', 4 + effStats(live).handling);
  live.row.fuel = Math.max(0, live.row.fuel - 0.5);
  if (!chk.success) return { type: 'emote', message: 'You haul back on the stick but the climb mushes out. Try again.' };
  live.row.altitude_band = BANDS[cur + 1];
  // A real check just ran, so pass its own margin: a climb scraped by the
  // handling ceiling teaches, a comfortable one barely does. See PILOT_IP.
  await awardSkillUse(player.id, 'piloting', chk.margin); pushHud(live);
  return { type: 'emote', message: `<span class="text-cyan">You climb to ${BAND_LABEL[live.row.altitude_band]}.</span>` };
}

async function cmdDive(args, raw, player) {
  const { live, err } = requirePilot(player); if (err) return err;
  if (live.textPilot) return cmdTextClimb(args, player);   // `descend to 800` is the same setpoint, read the other way
  if (!live.row.airborne) return { type: 'emote', message: 'You need to be airborne to descend.' };
  const cur = BANDS.indexOf(live.row.altitude_band);
  if (cur <= 1) return { type: 'emote', message: "You're as low as you fly without landing. Try `land`." };
  live.row.altitude_band = BANDS[cur - 1]; pushHud(live);
  return { type: 'emote', message: `You nose down to ${BAND_LABEL[live.row.altitude_band]}.` };
}

// ── Ground stop ───────────────────────────────────────────────────────────────
// Weather already has teeth in the air (hazards.js buffets and can break you up
// above severity 0.35). This is the other half: past GROUND_STOP_SEVERITY the
// field simply doesn't launch. It is the only weather rule in the game that
// *blocks* a player action rather than taxing it — justified because the
// alternative isn't "a harder flight", it's a scripted crash.
//
// The Reach feels this hardest by design: it's air-only, so a blown field means
// nobody arrives, nobody leaves, and everyone already there ends up in the bar.
const GROUND_STOP_SEVERITY = 0.7;

// Returns a refusal message while the departure field is closed, else null.
function groundStop(live) {
  const zoneId = live?.row?.parked_zone_id;
  if (!zoneId) return null;
  const severity = getZoneSeverity(zoneId) || 0;
  if (severity < GROUND_STOP_SEVERITY) return null;
  const airfield = airfieldOf(zoneId)?.name || 'The field';
  return `<span class="text-amber">${airfield} is closed.</span> The air is solid grit and you can't see the far end of the strip. `
    + `Nothing is going up in this. Sit it out somewhere with a roof.`;
}

// ── Takeoff / land ────────────────────────────────────────────────────────────
// Both are flown, not commanded — the continuous cockpit owns the roll, the rotate,
// the glideslope and the flare. These verbs survive only to tell a pilot who typed
// them where the controls actually are.
// ── Text-pilot-only verbs ─────────────────────────────────────────────────────
// Each returns `undefined` when the player isn't a text pilot, so the dispatcher
// falls through to whoever else owns the word (`status`, `gear` and `level` are
// generic enough that flight must not swallow them for everyone else).
function textOnlyVerb(fn) {
  return async (args, raw, player) => {
    const live = player.aircraftId ? liveAircraft.get(player.aircraftId) : null;
    if (!live?.textPilot || player.seat !== 'pilot') return undefined;
    return fn(args, player);
  };
}
const cmdTurnVerb = textOnlyVerb(cmdTextTurn);
const cmdLevelVerb = textOnlyVerb(cmdTextLevel);
const cmdFlapsVerb = textOnlyVerb(cmdTextFlaps);
const cmdGearVerb = textOnlyVerb(cmdTextGear);
const cmdStatusVerb = textOnlyVerb(cmdTextStatus);

async function cmdTakeoff(args, raw, player) {
  const { live, err } = requirePilot(player); if (err) return err;
  if (live.textPilot) return cmdTextTakeoff(args, player);
  return { type: 'emote', message: 'No command needed: <b>throttle up</b> in the cockpit and ease back on the yoke as she comes alive to fly her off.' };
}

async function cmdLand(args, raw, player) {
  const { live, err } = requirePilot(player); if (err) return err;
  if (live.textPilot) return cmdTextLand(args, player);
  return { type: 'emote', message: 'No command needed: line her up on a runway and fly her down; brake to a stop and cut the <b>ENGINE</b> to taxi in and park.' };
}

// The hangar-bay panel names its craft by real id (`refuel <id>`); a typed command
// never does, so this is invisible to players — an id-shaped first token routes
// straight to refuelParked (the client re-fetches the bay to refresh the fuel bar).
const REFUEL_CRAFT_ID = /^(?:aircraft_[a-z0-9_]+|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;

async function cmdRefuel(args, raw, player, broadcast) {
  if (!player.aircraftId) {
    // Not aboard: `refuel <id|name>` off the room examine-menu / hangar bay tops off
    // that parked owned craft at the field. Anything else → generator refuel.
    if (REFUEL_CRAFT_ID.test(args[0] || '')) return refuelParked(player, args[0]);
    const m = await matchCraftHere(args, player);
    if (m && m.owner_id === player.id) return refuelParked(player, m.id);
    // …and if they are sitting in a truck, `refuel` means the truck. A forecourt is the one place
    // in the game where the word is ambiguous between three systems, and a driver at a pump who
    // types it and gets told there is no generator deployed has been failed by a router, not by a
    // rule. Trucking's own verb re-checks the pump — this only decides WHOSE question it is.
    if (truckingCommands.fuel && rigOfPlayer(player)) return truckingCommands.fuel(args, raw, player, broadcast);
    // …and a boat of theirs lying at a fuel float. A FOURTH claimant on the word, added the way
    // the vessel rungs above are rather than as a fifth import: `tryVesselAction` already knows
    // that a null means "not applicable, carry on" and that an unregistered action answers with an
    // error rather than a null, so a world booted without powerboat falls through to the generator
    // exactly as it does today. The action re-checks that the asker is at the yard the hull is in.
    const boat = await tryVesselAction('BOAT_FUEL', player, broadcast, { want: (args || []).join(' ').trim() });
    if (boat) return boat;
    return generatorCommands.refuel(args, raw, player, broadcast);
  }
  const res = await refuelAt(args, raw, player);
  // The continuous cockpit only gets fuel pushes while airborne — sync it now so a
  // ground refuel actually reaches the client (clears dead-stick, restores thrust).
  const live = liveAircraft.get(player.aircraftId);
  if (live && isContinuous(live)) pushContext(live);
  return res;
}

// ── Continuous flight (client-sim + server-reconcile) ─────────────────────────
// The Mayfly (and, later, every generalized type) flies a continuous 60fps client
// physics loop. The client streams state via `flightsync` and reports the discrete
// transitions (wheels-up / touchdown / crash) via `flightevent`. The server clamps
// the reported state to a sane envelope, owns fuel + all world consequences, and
// pushes the world context back each tick. See docs/proposals/flight-overhaul.md.

// Graded-landing → piloting IP (mirrors the client report card's fpm→A+…F- bands): A- or
// better = 3, B+ through C- = 2, D through F- = 1. A crash never sends `land`, so it earns 0.
const LANDING_IP = { 'A+': 3, 'A': 3, 'A-': 3, 'B+': 2, 'B': 2, 'B-': 2, 'C+': 2, 'C': 2, 'C-': 2, 'D': 1, 'F-': 1 };
// Only a real flight (≥5 min airborne) earns landing IP — stops circuits-and-bumps farming.
const LANDING_IP_MIN_MS = 5 * 60 * 1000;

// Open the continuous cockpit on the client (parked, ready to fly). Sent on board —
// the whole flight is flown from the cockpit UI (engine switch, throttle, yoke); no
// startup/takeoff commands.
function sendFlightSim(player, live) {
  const zone = getZone(live.row.parked_zone_id);
  const ctx = contextPayload(live);
  // A cockpit that has just opened has no map of its own yet, whatever this occupant was
  // sent before: the next tick's flight_ctx carries the full window (state.js pushContext).
  live._ctxMapSent?.delete(player.id);
  sendToPlayer(player.id, {
    type: 'flight_sim',
    aircraftId: live.row.id,   // the cockpit hands it back in `flightresume` if the server forgets the seat
    craftType: live.type.id.replace(/^ac_/, ''),
    craftClass: live.type.class,
    livery: normalizeLivery(live.row.custom_data, aircraftLiveryModel(live.type.class, live.type.hardpoints)),   // paint-bay scheme the external chase model renders in
    deviceName: live.type.name,
    airport: groundTheme(zone), helipad: vtolOnlyField(zone),
    // (parked on a pad off its tile's middle, that's where the seat opens, or she'd be standing in the lift house)
    ...(!live.row.airborne && padOffset(getZone(live.row.parked_zone_id)) ? { gx: live.fx, gy: live.fy } : { gx: live.row.grid_x, gy: live.row.grid_y }), heading: toDeg(live.row.heading),
    runway: runwayFor(zone), // real departure runway from the map's centreline tiles (null = VTOL pad / no strip)
    engineOn: !!live.row.engine_on,
    registration: String(live.row.name || live.type.name || 'MAYFLY').toUpperCase(),
    rented: !!live.row.rental,
    // Registered owner on the cockpit certificate: a rental names the hangar/operator it's from
    // (stamped into custom_data.operator at the rental desk; falls back to the field it's parked
    // at). An owned craft names you; anyone else's reads PRIVATE; a stock/wreck reads UNREGISTERED.
    owner: live.row.rental
      ? String(live.row.custom_data?.operator || fieldName(zone) || 'RENTAL FLEET').toUpperCase()
      : (!live.row.owner_id ? 'UNREGISTERED'
        : (live.row.owner_id === player.id ? String(player.name || player.username || 'OWNER').toUpperCase() : 'PRIVATE')),
    fuel: ctx.fuel, fuelCap: ctx.fuelCap, map: ctx.map, sky: ctx.sky, biomeBelow: ctx.biomeBelow, minimap: ctx.minimap, fields: ctx.fields,
    checkride: ctx.checkride,   // guided-checkride state carried on the initial cockpit open
    engines: ctx.engines, seats: ctx.seats, occupants: ctx.occupants,   // gauge count + cabin-occupancy readout
    // Per-airframe capabilities the continuous cockpit adapts to (Phase 3): gear that
    // retracts; hardpoints arm the weapons; cargo enables jettison.
    gearRetract: gearRetracts(live.type),
    hardpoints: effStats(live).hardpoints,   // pylon set included — a retrofit arms through the same path
    salvo: (live.type.data && live.type.data.salvo) || 0,   // swarm airframe (Viper): >1 → no-lock ripple-fire, not the locked single shot
    sprayer: !!(live.type.data && live.type.data.spray),   // ag-plane crop-duster (Locust): shows the SPRAY control
    cargoCap: live.type.cargo_capacity || 0, cargoKg: ctx.cargo,
  });
  // A hover bike's rider is in plain sight from the chase view, so it's you, dressed as the Pack dresses
  // you (the boat helm's `self`, plugins/powerboat/helm.js): worn rows only. One read at boarding, never on
  // the tick, and after the open so the seat never waits on it; it rides a flight_ctx the cockpit already reads.
  if (isHoverBike(live.type.class)) {
    packOf(player).then((pack) => {
      if (!pack) return;
      // Only what the figure reads (player-figure.js figureWorn): it rides every contact push, so it's kept small.
      const rider = { you: pack.you, sex: pack.sex, look: pack.look,
        items: pack.items.filter((x) => x.worn).map((x) => ({ id: x.id, slot: x.slot, layer: x.layer, look: x.look, worn: true })) };
      // Kept on the craft too, so anybody else who sees the bike sees who's on it (state.js airContact).
      if (player.seat === 'pilot' || !live._rider) live._rider = rider;
      sendToPlayer(player.id, { type: 'flight_ctx', rider });
    }).catch(() => {});
  }
}

// Where the pilot's GPU murmurations really are against their shared centres: `flocksync sp:ax,ay dx dy dz …`.
// The strike test (hazards.js) moves each cloud's ellipsoid by this so a strike lands on the birds the
// pilot can see. Pilot only, a handful of flocks, finite numbers only; the clamp to the body's size
// lives with the ellipsoid in birdContacts. RAM on the live aircraft and nowhere else.
async function cmdFlockSync(args, raw, player) {
  const live = player.aircraftId ? liveAircraft.get(player.aircraftId) : null;
  if (!live || player.seat !== 'pilot') return { type: 'noop' };
  const m = live._murmurOff || (live._murmurOff = new Map());
  const now = Date.now();
  for (let i = 0; i + 3 < args.length && m.size < 32; i += 4) {
    const key = String(args[i]);
    if (!/^[a-z]+:-?\d+,-?\d+$/.test(key)) continue;
    const d = [args[i + 1], args[i + 2], args[i + 3]].map(Number);
    if (!d.every(Number.isFinite)) continue;
    m.set(key, { dx: d[0], dy: d[1], dz: d[2], at: now });
  }
  for (const [k, v] of m) if (now - v.at > 60000) m.delete(k);
  return { type: 'noop' };
}

async function cmdFlightSync(args, raw, player) {
  const live = player.aircraftId ? liveAircraft.get(player.aircraftId) : null;
  if (!live || player.seat !== 'pilot' || !isContinuous(live)) return { type: 'noop' };
  // packed: gx gy alt ias hdg thr vs onground stalled [bank pitch]
  const n = args.map(Number);
  if (n.length < 9 || n.some(Number.isNaN)) return { type: 'noop' };
  reconcile(live, { gx: n[0], gy: n[1], alt: n[2], ias: n[3], hdg: n[4], thr: n[5], vs: n[6], onGround: n[7] === 1, stalled: n[8] === 1, bank: n[9], pitch: n[10] });
  // The Drake's shape (wings, rotor fold, ramp, gear, each 0..100): cosmetic, relayed to other
  // pilots so they see it converted or wheels-up. Kept in RAM on the live aircraft only.
  if (n.length >= 15 && live.type?.class === 'drake') {
    const c = (x) => Math.max(0, Math.min(1, x / 100));
    live.shape = { wings: c(n[11]), rotorFold: c(n[12]), ramp: c(n[13]), gear: c(n[14]),
      // The feet on water (optional tail): how far they are swung out as skis. The last field is 1 when
      // she is in BOAT (or already under): plugins/submersible lets her dive only from there.
      ski: n.length >= 16 ? c(n[15]) : 0, boat: n[16] === 1, skid: n[16] === 2 ? Math.max(0.15, Math.min(1, (n[3] || 0) / 60)) : 0 };
  }
  if (live.checkride) evaluateCheckride(live);   // guided-checkride stage progression off the fresh telemetry
  checkDiveSiren(live);   // a dive bomber tipping over — warn everything underneath (rate-limited; see checkDiveSiren)
  live.lastSync = Date.now();   // the pilot is actively flying — reset the unattended-recovery clock
  // While rolling out on the ground over an airfield, remember it — the shutdown `land`
  // parks here even if the roll drifts a tile off the runway before the engine's cut.
  if (n[7] === 1) { const b = surfaceAt(live.row.grid_x, live.row.grid_y); if (b?.flags?.airfield_id) live.rolloutField = b.id; }
  // Event-driven contact relay: this craft just moved, so refresh its own traffic picture and push
  // its fresh position to nearby pilots. Fires when airborne OR rolling under power on the deck
  // (taxi / takeoff roll / landing rollout), so other pilots see the whole ground movement — not a
  // craft that teleports from parked to airborne.
  if ((live.row.airborne && !live.cont?.onGround) || isGroundRolling(live)) relayContacts(live);
  return { type: 'noop' };
}

// Tow an off-strip landing in. The craft set down away from a field but under the
// crash threshold, so she's fine — the hangar dispatches a recovery crew, parks her at
// the nearest airfield to where she came down, and bills the pilot a retrieval fee
// scaled to the airframe's value. Short on credits? We garnish what you have — the
// aircraft still comes back; consider the rest a debt to your dignity.
async function retrieveOffField(live, player, { abort = false } = {}) {
  const spot = surfaceAt(live.row.grid_x, live.row.grid_y);
  const home = nearestAirfield(live.row.grid_x, live.row.grid_y, { needsRunway: !craftIsVtol(live) });   // a helipad is only a tow destination for something that can operate off one
  const fee = Math.max(120, Math.round((live.type.price_buy || 400) * 0.05));
  const paid = Math.min(player.credits || 0, fee);
  if (paid > 0) await adjustCredits(player, -paid, undefined, 'flight:tow');
  sendToPlayer(player.id, { type: 'player_update', credits: player.credits });
  const where = spot?.name || 'open country';
  // No airfield in the world to tow to (shouldn't happen) — just leave her parked where she sits.
  const dest = home?.id || spot?.id || live.row.parked_zone_id;
  await parkAt(live, dest);
  const lead = abort
    ? `<span class="text-amber">You break off the flight: a mayday call, and you're out.</span> `
    : `<span class="text-amber">You set the ${live.type.name} down clean, but this is no airstrip: you've put down in ${where}.</span> `;
  out(player.id, lead +
    `<span class="item-grant">A hangar recovery crew tows her back to ${home?.name || 'the field'} and hands you the bill: <b>${fee}₵</b> for the retrieval${paid < fee ? ` (only ${paid}₵ of it covered, the rest is owed)` : ''}.</span>`);
}

async function cmdFlightEvent(args, raw, player, broadcast) {
  // A `land` carries the aircraft id (args[5]). If the server lost the seat mid-flight (a restart
  // the login resume missed), take it back here, or the landing is dropped as "not aboard" and the
  // pilot is left in the room they boarded from with a dead cockpit on screen.
  if (!player.aircraftId && String(args[0] || '').toLowerCase() === 'land' && args[5]) await cmdFlightResume([args[5]], '', player);
  const live = player.aircraftId ? liveAircraft.get(player.aircraftId) : null;
  if (!live || player.seat !== 'pilot' || !isContinuous(live)) return { type: 'noop' };
  const ev = (args[0] || '').toLowerCase();

  if (ev === 'takeoff') {
    if (live.row.airborne) return { type: 'noop' };
    const zone = getZone(live.row.parked_zone_id);
    // Remember where she left from, so an off-strip landing can be towed home to a field
    // the player actually uses (falls back to the nearest airfield if this is ever lost).
    if (zone?.flags?.airfield_id) live.homeField = zone.id;
    live.row.airborne = 1; live.row.parked_zone_id = null; live.starving = false; live.flameout = false; live.ashIn = 0; live.runup = false; live.rolloutField = null;
    unindexAircraft(live.row.id);   // gone from the tile she stood on
    live.lastSync = Date.now();   // fresh unattended-recovery clock at wheels-up
    if (!live.flightStartMs) live.flightStartMs = Date.now();   // trip clock for landing-IP eligibility (persists across touch-and-goes)
    // Who is flying her, on the ROW. Everything else that says so (`occupants`, `pilotId`,
    // `player.aircraftId`) is RAM, and a server restart mid-flight wiped it: the cockpit flew on,
    // every sync and the landing were dropped as "not aboard", and climbing out left the pilot in
    // the room they boarded from. `flightresume` reads this to seat them again. parkAt clears it.
    live.row.custom_data = { ...(live.row.custom_data || {}), aloft: { pilot: player.id, home: live.homeField || null } };
    initFloat(live);
    for (const pid of live.occupants) {
      const p = getLivePlayer(pid); if (!p) continue;
      getZone(p.current_zone)?.players.delete(pid);
      setPosture(p, 'flying');
    }
    await persist(live);
    if (zone) broadcast(zone.id, { type: 'zone_event', message: `The ${live.type.name} lifts off and climbs away.` }, player.id);
    await awardSkillUse(player.id, 'piloting', PILOT_IP.TAKEOFF);
    out(player.id, '<span class="text-green">Wheels up. You claw into the sky.</span>');
    if (live.checkride) await checkrideEvent(live, 'takeoff', args, player);
    return { type: 'noop' };
  }

  if (ev === 'land') {
    if (!live.row.airborne) return { type: 'noop' };
    // Authoritative touchdown tile from the client (args[3],[4]) — a deck landing reports the Echelon's
    // own tile, a field landing its touchdown tile. Set it BEFORE resolving the field so this never
    // races the separate `flightsync` message: the ws handler runs a player's commands concurrently, so
    // without this `land` could read the stale airborne position and tow/ditch the craft off the yacht
    // (why a deck-landed heli only *sometimes* made it into her hangar). Omitted ⇒ use live position.
    const lx = Number(args[3]), ly = Number(args[4]);
    // Snap the touchdown tile to the integer grid before the surface lookup: `grid_x/grid_y`
    // are the rounded tile (reconcile's contract), but the client reports a sub-tile float
    // (F.pos.x.toFixed(2)). `surfaceAt` keys the coord index by integer tile, so a float here
    // misses every cell and `field` comes back null — which silently kills the runway→airfield
    // resolve below (`airfieldForRunway` never sees its runway tile). At Coldwater the rollout
    // over the on-centreline airfield tile masked it via `rolloutField`; at Buzzard Field, whose
    // hangar sits BESIDE the strip, nothing masked it, so a clean landing read as off-field and
    // augered the pilot back to the Coldwater clone vats. Keep fx/fy as the smooth sub-tile pos.
    if (Number.isFinite(lx) && Number.isFinite(ly)) { live.row.grid_x = Math.round(lx); live.row.grid_y = Math.round(ly); live.fx = lx; live.fy = ly; }
    // Lava takes anything that touches it, whatever she's rated for.
    if (lavaUnder(live) != null) { await crash(live, 'lava'); return { type: 'noop' }; }
    let field = surfaceAt(live.row.grid_x, live.row.grid_y);
    // A long roll-out can drift the plane a tile off the runway before you shut down —
    // fall back to the airfield we actually touched down on (recorded while grounded over it).
    if (!field?.flags?.airfield_id && live.rolloutField) field = getZone(live.rolloutField);
    // Shut down on a runway, taxiway or apron tile that isn't the field tile: resolve to the
    // field that paving belongs to (Buzzard Field's strip, Coldwater Regional's north end and
    // east taxiway) so it parks here instead of towing home off-strip. `field` is a surface
    // cell here, with no grid_x, which is why the resolver looks tiles up by id.
    if (!field?.flags?.airfield_id && field?.flags?.runway) field = airfieldForRunway(field) || field;
    // Taxied into a hangar and shut down on its floor. The shed is a building tile with no runway
    // flag, and a pilot who left the runway before the ramp never rolled over the field tile that
    // `rolloutField` records, so the hangar names its field.
    if (!field?.flags?.airfield_id && field?.flags?.aircraft_hangar) field = getZone(field.flags.hangar_field || field.flags.world_exit_zone) || field;
    // Fixed-wing sets down on a real airfield; a VTOL (the Dragonfly) can flare onto any
    // cleared surface tile below it. STOL craft (the Reaper) are rated for rough-field ops
    // too, so like a VTOL they simply put down where they landed instead of being towed home.
    const isVtol = live.type.takeoff_mode === 'vtol';
    const offstripRated = isVtol || live.type.takeoff_mode === 'stol';
    // A VTOL setting down alongside the Echelon lands on her helipad — she's a small, moving
    // target, so a set-down within a tile of her snaps to the pad instead of ditching in the
    // Basin. Resolve this BEFORE the water check below so an approach over open water still lands.
    if (isVtol) { const yf = yachtFieldNear(live.row.grid_x, live.row.grid_y); if (yf) field = yf; }
    // Open water is no place to set her down — nothing in the fleet has floats, so ditching
    // in the bay is a crash, not a courtesy tow. BIOME is the test: it reads authored
    // `flags.terrain` first and falls back to the district, so a bay tile that only reads as
    // water via its id-prefix still ditches you. An airfield tile is never water, so this
    // only bites off-strip.
    // ⚠ EXCEPT THE DRAKE: a boat hull and paddle feet, so the water is a runway to her. How hard she
    // came down is judged by the cockpit, which reports a ditching as a `crash` and wave damage as
    // `wave` (drake-water.js); this path only ever sees a Drake that floated.
    if (field && !field.flags?.airfield_id && districtBiome(field) === 'water' && live.type?.class !== 'drake') { await crash(live, 'ditched'); return { type: 'noop' }; }
    // Graded-landing IP: a clean touchdown teaches piloting. The client reports the grade it
    // showed the pilot (`land <grade> <fpm>`); award it here for any survivable set-down (a
    // crash lands on the `crash` path with 0), but only once the trip has been ≥5 min airborne.
    // `field` is truthy for both a real airfield and an off-strip tow; a void/water landing
    // (field falsy / water) crashed above and never reaches here.
    if (field) {
      const grade = String(args[1] || '').toUpperCase();
      const fpm = Math.round(Number(args[2]) || 0);
      const flewMs = Date.now() - (live.flightStartMs || Date.now());
      live.flightStartMs = null;   // trip over — a re-takeoff starts a fresh clock
      const ip = LANDING_IP[grade] || 0;
      if (ip > 0 && flewMs >= LANDING_IP_MIN_MS) {
        const res = await grantSkillIp(player.id, 'piloting', ip);
        out(player.id, `<span class="ip-gain">Landing grade ${grade} (${fpm} fpm): +${res.awarded} IP · Piloting${res.leveledUp ? `: skill rises to level ${res.level}` : ''}</span>`);
      } else if (ip > 0) {
        out(player.id, `<span class="text-dim">Landing grade ${grade} (${fpm} fpm): no IP earned (flight under 5 min).</span>`);
      }
    }
    if (field?.flags?.airfield_id || (offstripRated && field)) {
      // Grade the checkride landing while the pilot's still aboard (a pass issues the
      // licence; a miss leaves the loaner parked for a retry). crDone → the loaner is a
      // free trainer that's served its purpose, so scrap it after everyone climbs out.
      let crDone = false;
      if (live.checkride) {
        const grade = String(args[1] || '').toUpperCase();
        const fpm = Math.round(Number(args[2]) || 0);
        crDone = await checkrideEvent(live, 'land', [grade, fpm, field.id], player);
      }
      await parkAt(live, field.id, { hold: true });
      await awardSkillUse(player.id, 'piloting', PILOT_IP.LANDING);
      await checkContractDelivery(player, live, field.id);
      await checkCargoDropDelivery(player, live, field.id);
      // Everyone climbs out onto the tile where she settled (parkAt set their zone to it).
      // At a real airfield the client opens straight into the hangar bay; off-field — a VTOL
      // or STOL rated for rough fields — they're simply put down where they landed and can walk
      // away, then `embark` the parked craft again to lift back off.
      // On an open pad you're on the deck beside her (ontoOpenPad).
      for (const pid of [...live.occupants]) { const p = getLivePlayer(pid); if (p && !(await ontoOpenPad(p, live, { gone: crDone }))) detach(p); }
      if (crDone) await deleteAircraft(live.row.id);
      return { type: 'noop' };
    }
    // Off-strip, but she made it down in one piece: the client only sends `land` for a
    // survivable touchdown (a sink >600 fpm reports `crash hardlanding` instead). So a
    // fixed-wing that put down in a field/street doesn't die — the hangar sends a crew to
    // tow her back and bills you for the retrieval. Nothing solid below at all (open water/
    // the void off the map edge) is still a crash — there's nowhere to set down.
    //
    // Rough-field-rated craft (VTOL/STOL) are the exception: a survivable flare onto UNAUTHORED
    // ground (field null) is still a good landing, not a plunge off the world's edge. This is the
    // common case out at a frontier strip like Buzzard Field, where the tiled scrub is a small
    // island — flaring a tile wide of it left the coord index with no surface below and augered
    // the pilot in, respawning them clear back at the Coldwater clone vats. Tow them to the
    // nearest field (Buzzard Field itself, so they end up in its hangar) instead of killing them.
    if (field || offstripRated) {
      await retrieveOffField(live, player);
      // retrieveOffField parks the craft + relocates everyone via parkAt, but (like the abort
      // path) we still have to climb them OUT — otherwise the pilot is left welded into a parked
      // aircraft (aircraftId set, cockpit HUD live) and the player.login hook re-seats them on
      // every reconnect. This is the common Reach case: a tile wide of Buzzard's island strip.
      for (const pid of [...live.occupants]) { const p = getLivePlayer(pid); if (p) detach(p); }
      return { type: 'noop' };
    }
    await crash(live, 'offfield');
    return { type: 'noop' };
  }

  if (ev === 'crash') {
    if (!liveAircraft.has(live.row.id)) return { type: 'noop' };
    await crash(live, (args[1] || 'crash').slice(0, 24));
    return { type: 'noop' };
  }

  // A glancing building clip (survivable CFIT hit reported by the sim): real hull damage,
  // and if it tips her past the edge she goes down as a controlled-flight-into-terrain loss.
  if (ev === 'clip') {
    if (!live.row.airborne) return { type: 'noop' };
    live.row.damage = Math.min(1, (live.row.damage || 0) + 0.2);
    out(player.id, '<span class="text-amber">You clip a rooftop: the airframe shudders and something tears.</span>');
    if (live.row.damage >= 1) { await crash(live, 'cfit'); return { type: 'noop' }; }
    await persist(live);
    pushHud(live);
    return { type: 'noop' };
  }

  // The Merlin on the road glancing off a wall (client merlin-modes.js merlinGlance): `scrape <pct>`,
  // 0 to 15, nothing under 30 kt. A road scrape is a car's, not a roof clip's fifth of the hull.
  // Rate-limited as the wave is, so a client can't grind the hull down by repeating it.
  if (ev === 'scrape' && isHoverCraft(live.type?.class)) {
    if (!live.row.airborne) return { type: 'noop' };
    const now = Date.now();
    if (now - (live._lastScrape || 0) < 700) return { type: 'noop' };
    live._lastScrape = now;
    const pct = Math.max(0, Math.min(15, Number(args[1]) || 0));
    if (!pct) { out(player.id, '<span class="text-dim">You nudge the wall.</span>'); return { type: 'noop' }; }
    live.row.damage = Math.min(1, (live.row.damage || 0) + pct / 100);
    out(player.id, '<span class="text-amber">The ' + (live.type?.name || 'car') + ' glances off the wall in a spray of sparks.</span>');
    if (live.row.damage >= 1) { await crash(live, 'cfit'); return { type: 'noop' }; }
    await persist(live);
    pushHud(live);
    return { type: 'noop' };
  }

  // The Drake on the water: a wave hit hard enough to hurt the hull (`wave <pct>`, 1-40), and the
  // feet snapping off on a bad landing (`footsnap`). Neither needs her airborne — she is ON the
  // water for both. Rate-limited so a client cannot hammer the hull down by repeating the event.
  if (ev === 'wave' && live.type?.class === 'drake') {
    const now = Date.now();
    if (now - (live._lastWave || 0) < 700) return { type: 'noop' };
    live._lastWave = now;
    const pct = Math.max(1, Math.min(40, Number(args[1]) || 0));
    live.row.damage = Math.min(1, (live.row.damage || 0) + pct / 100);
    out(player.id, pct >= 15 ? '<span class="text-red">A wave slams into the hull. Something gives.</span>' : '<span class="text-amber">The hull bangs off a wave.</span>');
    if (live.row.damage >= 1) { await crash(live, 'ditched'); return { type: 'noop' }; }
    await persist(live);
    pushHud(live);
    return { type: 'noop' };
  }
  if (ev === 'footsnap' && live.type?.class === 'drake') {
    const cd = live.row.custom_data || (live.row.custom_data = {});
    if (!cd.feetGone) {
      cd.feetGone = true;
      out(player.id, '<span class="text-red">The feet catch the water wrong and tear away. She sits on her hull now, until a hangar fits new ones.</span>');
      await persist(live);
      pushHud(live);
    }
    return { type: 'noop' };
  }

  // Abort — the pilot bails out of the flight from anywhere (airborne or a stuck ground state).
  // A hangar recovery crew tows the craft back to a field and bills the retrieval fee (same as
  // an off-strip tow), then everyone climbs out on the ground. Never a crash — she comes back.
  if (ev === 'abort') {
    await retrieveOffField(live, player, { abort: true });
    for (const pid of [...live.occupants]) { const p = getLivePlayer(pid); if (p) detach(p); }
    return { type: 'noop' };
  }

  // A checkride ring fly-through, reported by the client (which owns the plane's
  // world position). The state machine advances to the next gate / the landing stage.
  if (ev === 'gate') { if (live.checkride) await checkrideEvent(live, 'gate', args, player); return { type: 'noop' }; }

  // Engine master switch (the on-panel replacement for `startup`). This is the
  // continuous sim's departure gate, so the ground stop lands here rather than on
  // the wheels-up event — refusing mid-takeoff-roll would be worse than useless.
  if (ev === 'engineon') {
    const closed = !live.row.airborne && groundStop(live);
    if (closed) { out(player.id, closed); pushContext(live); return { type: 'noop' }; }
    live.row.engine_on = 1; await persist(live); pushContext(live); if (live.checkride) await checkrideEvent(live, 'engineon', args, player); return { type: 'noop' };
  }
  if (ev === 'engineoff') { if (!live.row.airborne) { live.row.engine_on = 0; live.row.throttle = 0; await persist(live); } return { type: 'noop' }; }
  return { type: 'noop' };
}

// ── No-fly airspace enforcement ───────────────────────────────────────────────
async function checkAirspace(live) {
  const below = surfaceAt(live.row.grid_x, live.row.grid_y);
  const restricted = below?.flags?.airspace_restricted;
  if (!restricted) { live.noflyStage = 0; return; }
  const pilot = pilotOf(live);
  if (!pilot) return;
  live.noflyStage = (live.noflyStage || 0) + 1;
  if (live.noflyStage === 1) {
    out(pilot.id, '<span class="text-amber">⚠ TOWER: You\'re entering RESTRICTED AIRSPACE. Come about and leave now.</span>');
  } else if (live.noflyStage === 2 && !live.noflyRaised) {
    live.noflyRaised = true;
    await dispatchAction({ type: 'WANTED_RAISE', actor: pilot, params: { amount: 2, reason: 'violating restricted airspace' } });
    out(pilot.id, '<span class="text-red">TOWER: You\'re now a hostile contact. Interceptors are being vectored to you.</span>');
    sendToZone(below.id, { type: 'zone_event', message: 'Police interceptors scramble skyward with a rising howl.' });
  }
}

// ── Engine noise → the ground ─────────────────────────────────────────────────
// Each class has its own signature; loudness scales with the type's noise rating,
// engine count and size, and is cut hard by altitude (high = quiet) and helped by
// speed. That loudness becomes a reach radius over the tile grid: nearby ground
// zones hear an identified pass, farther ones a fainter directional rumble.
const CLASS_SOUND = {
  ultralight: { near: 'buzzes past low overhead like an angry wasp',            far: 'the thin two-stroke whine of an ultralight' },
  heli:       { near: 'clatters low overhead, rotors thudding the air flat',    far: 'the flat thudding of rotor blades' },
  drake:      { near: 'beats low overhead on two stacked rotors, a big painted duck in the sky', far: 'a deep double beat of rotors, and something that sounds like a pusher fan' },
  prop:       { near: 'drones past low overhead, prop clawing the air',         far: 'the steady drone of a piston aircraft' },
  heavy:      { near: 'thunders past low overhead, the ground trembling',       far: 'a deep, building roar' },
  gunship:    { near: 'screams past low and fast: you feel it in your chest',  far: 'a hard, fast howl closing in' },
  // The Shrike is meant to be identifiable by ear from a long way off, BEFORE she ever tips
  // over — the siren is the second act, not the first. So her level-flight line is about the
  // blade, slow and heavy and unmistakable, which is what makes the wail that follows land.
  divebomber: { near: 'hammers past low overhead, one big slow blade beating the air',  far: 'a heavy, deliberate thudding somewhere above' },
  wreck:      { near: 'sputters past low overhead trailing a thread of smoke',  far: 'a rough, misfiring engine somewhere aloft' },
};
function classSound(cls) { return CLASS_SOUND[cls] || CLASS_SOUND.prop; }

// Reach in tiles (0 = inaudible from the ground). Only the LOW band produces an
// identified, sound-carried pass — cruise/high are handled by the sight channel.
function noiseReach(live) {
  const t = live.type, a = live.row;
  let loud = (t.noise || 2) + Math.max(0, (t.engines || 1) - 1) * 0.4 + ((t.max_takeoff_weight || 0) > 800 ? 1 : 0);
  loud += (a.throttle - 50) / 60;                       // firewalled = louder; idling = quieter
  loud *= conspicuousnessMult(live);                    // paint: dark/matte/camo hides, bright/gloss/hazard shouts
  if (a.altitude_band !== 'low') return 0;              // only a low pass is loud enough to identify
  return Math.max(0, Math.min(4, Math.round(loud)));
}

// Ground-observer airspeed readout (knots). Continuous craft report true IAS;
// discrete craft derive it from cruise × throttle (the 84 kt/tile scale the charter uses).
function overflySpeed(live) {
  if (isContinuous(live)) return Math.max(0, Math.round(live.cont?.airspeed || 0));
  return Math.round(effStats(live).cruise * (live.row.throttle / 100) * 84);
}
function speedWord(kt) {
  if (kt < 70) return 'crawling';
  if (kt < 150) return 'at a steady clip';
  if (kt < 240) return 'moving fast';
  return 'screaming past';
}

// Anti-spam: a given ground zone catches at most one overhead line per this window,
// no matter how many ticks a craft loiters or circles over it. The physics tick runs
// every few seconds for flight itself; this gate is what keeps the sky from chattering.
const SKY_COOLDOWN_MS = 45000;
const skyLastSeen = new Map();   // zoneId → last overhead-line timestamp
function skyReady(zoneId) {
  const now = Date.now();
  if (now - (skyLastSeen.get(zoneId) || 0) < SKY_COOLDOWN_MS) return false;
  skyLastSeen.set(zoneId, now);
  return true;
}
// Overhead lines land in the client's sky banner (pinned at the top of the room pane,
// auto-fading) rather than the scrollback — excluding our own occupants, who are aloft.
function emitSky(live, zoneId, message) {
  sendToZoneExcept(zoneId, { type: 'sky', message }, live.occupants);
}

// Dispatch by altitude: LOW = a detailed, identified, sound-carried pass (type +
// heading + speed, plus a directional rumble to neighbours and ground reactions);
// CRUISE/HIGH = a brief, non-identifying visual sighting directly below.
function overflyNoise(live) {
  if (live.row.altitude_band === 'low') return overflyLow(live);
  return overflySight(live);
}

function overflyLow(live) {
  const a = live.row, t = live.type;
  const reach = noiseReach(live);
  if (reach <= 0) return;
  const snd = classSound(t.class), hdg = degToCardinal(toDeg(a.heading)).toUpperCase();
  for (let dx = -reach; dx <= reach; dx++) for (let dy = -reach; dy <= reach; dy++) {
    const dist = Math.max(Math.abs(dx), Math.abs(dy));
    if (dist > reach) continue;
    const cell = surfaceAt(a.grid_x + dx, a.grid_y + dy);
    if (!cell) continue;
    // Ground reactions (enemies looking up / potshots) track every low pass; the
    // player-facing line is rate-limited per zone so a loitering craft can't spam it.
    if (dist === 0) groundReact(live, cell.id, reach);
    if (!skyReady(cell.id)) continue;
    if (dist === 0) {
      const kt = overflySpeed(live);
      emitSky(live, cell.id, `A <b>${t.name}</b> ${snd.near}, heading ${hdg}, ${speedWord(kt)} (~${kt} kt).`);
    } else {
      const from = degToCardinal(bearingDeg(a.grid_x + dx, a.grid_y + dy, a.grid_x, a.grid_y)).toUpperCase();
      emitSky(live, cell.id, `You hear ${snd.far} to the ${from}${dist >= reach ? ', distant' : ''}.`);
    }
  }
}

// ── THE QUACK ─────────────────────────────────────────────────────────────────
// The Drake quacks out of its bill, on a button in the cockpit that plays a quack
// through it. The pilot hears it in the cockpit (client cue); this is everybody else: the tiles
// under and around the aircraft, the same sweep a low pass uses, three tiles out.
const QUACK_REACH = 3, QUACK_GAP_MS = 900;
const _lastQuack = new Map();
async function cmdQuack(args, raw, player) {
  const live = player.aircraftId ? liveAircraft.get(player.aircraftId) : null;
  if (!live || live.type?.class !== 'drake') return { type: 'error', message: 'There is nothing here to quack with.' };
  const now = Date.now();
  if (now - (_lastQuack.get(live.row.id) || 0) < QUACK_GAP_MS) return { type: 'noop' };
  _lastQuack.set(live.row.id, now);
  const a = live.row;
  for (let dx = -QUACK_REACH; dx <= QUACK_REACH; dx++) for (let dy = -QUACK_REACH; dy <= QUACK_REACH; dy++) {
    const cell = surfaceAt(a.grid_x + dx, a.grid_y + dy);
    if (!cell) continue;
    const dist = Math.max(Math.abs(dx), Math.abs(dy));
    // Close enough to HEAR it, not just read about it: the client plays the cue (dispatch.js `sky`).
    const cue = dist <= 2 ? 'quack' : undefined;
    if (dist === 0) sendToZoneExcept(cell.id, { type: 'sky', message: 'A tremendous mechanical <b>QUACK</b> booms down from the Drake overhead.', cue }, live.occupants);
    else {
      const from = degToCardinal(bearingDeg(a.grid_x + dx, a.grid_y + dy, a.grid_x, a.grid_y)).toUpperCase();
      sendToZoneExcept(cell.id, { type: 'sky', message: 'Somewhere to the ' + from + ', an enormous duck quacks.', cue }, live.occupants);
    }
  }
  // And the other pilots near enough to hear it over their own engines.
  for (const other of liveAircraft.values()) {
    if (other === live || !other.row?.airborne) continue;
    if (Math.max(Math.abs(other.row.grid_x - a.grid_x), Math.abs(other.row.grid_y - a.grid_y)) > 6) continue;
    for (const pid of other.occupants) sendToPlayer(pid, { type: 'sky', message: 'A Drake nearby QUACKS at you.', cue: 'quack' });
  }
  return { type: 'noop' };
}

// ── THE DIVE SIREN, HEARD FROM UNDERNEATH ─────────────────────────────────────
// The pilot's own siren is a client loop and reaches nobody else. This is the other half, and
// it is the half that matters: the whole point of the noise is that the people it is aimed at
// hear it coming and have a few seconds to know it.
//
// THREE AUDIENCES, because a siren that only reached players standing in a room outdoors would
// miss most of the people who would actually be under it:
//   • the GROUND — a tile sweep in the shape overflyLow already uses, so it reaches indoors,
//     across the street and down the stairs;
//   • OTHER AIRCRAFT — swept out of liveAircraft here, where no cross-plugin import is needed;
//   • ANYTHING ELSE WITH A CAB — announced as `flight.diveSiren` carrying raw world coords, so
//     trucking (and whatever comes next) can answer for its own drivers without this file
//     learning what a truck is.
//
// ⚠ FIRES ONCE PER DIVE, ON THE WAY IN, AND IS RATE-LIMITED THREE WAYS. It is a warning, not an
// ambience, and the client reports at ~4 Hz, so a per-report broadcast would be a hundred lines
// per pass. But the per-dive latch ALONE is not enough, because it re-arms on the pull-up: a
// pilot porpoising the nose over and back — thirty degrees down, twelve up, repeat — would re-arm
// it every couple of seconds and carpet the neighbourhood in sirens without ever dropping
// anything. Griefing with prose is still griefing. So:
//   1. the per-aircraft latch (one line per dive, not per telemetry frame);
//   2. a per-aircraft FLOOR between announcements, which is what actually kills porpoising;
//   3. a per-zone cooldown, so a room being fought over by three of them still reads.
// (3) is deliberately its own map and not `skyReady`: that gate is 45 s and shared with routine
// overflight, and a genuine second attack run 25 s later is exactly the pass you must not miss.
const DIVE_ANNOUNCE_DEG = 30;    // she is committed by here, and still has seconds to run
const DIVE_ANNOUNCE_RESET = 12;  // nose back up past this = the run is over, arm the next one
const DIVE_SIREN_REACH = 7;      // tiles — deliberately wider than any engine note carries
const DIVE_CRAFT_FLOOR_MS = 18000;   // (2) one announcement per aircraft per this, whatever the nose does
const DIVE_ZONE_COOLDOWN_MS = 15000; // (3) one dive line per zone per this, whoever is flying
const diveLastHeard = new Map();     // zoneId → ms of last dive line
function diveZoneReady(zoneId) {
  const now = Date.now();
  if (now - (diveLastHeard.get(zoneId) || 0) < DIVE_ZONE_COOLDOWN_MS) return false;
  diveLastHeard.set(zoneId, now);
  return true;
}
export function checkDiveSiren(live) {
  if (live.type?.class !== 'divebomber') return;
  const a = live.row, pitch = live.cont?.pitch ?? 0, down = -pitch;
  if (!a.airborne || live.cont?.onGround) { live.diveAnnounced = false; return; }
  if (down < DIVE_ANNOUNCE_RESET) { live.diveAnnounced = false; return; }
  if (down < DIVE_ANNOUNCE_DEG || live.diveAnnounced) return;
  const now = Date.now();
  if (now - (live.diveAnnouncedAt || 0) < DIVE_CRAFT_FLOOR_MS) return;   // the anti-porpoise floor
  live.diveAnnounced = true; live.diveAnnouncedAt = now;

  const name = live.type.name;
  for (let dx = -DIVE_SIREN_REACH; dx <= DIVE_SIREN_REACH; dx++) for (let dy = -DIVE_SIREN_REACH; dy <= DIVE_SIREN_REACH; dy++) {
    const dist = Math.max(Math.abs(dx), Math.abs(dy));
    if (dist > DIVE_SIREN_REACH) continue;
    const cell = surfaceAt(a.grid_x + dx, a.grid_y + dy);
    if (!cell) continue;
    if (!diveZoneReady(cell.id)) continue;   // (3) — see the header
    const line = dist === 0
      ? `<span class="text-red">Something up there tips over and starts to <b>scream</b>: a rising mechanical wail, getting louder, coming down at you.</span>`
      : dist <= 3
        ? `<span class="text-amber">A wail starts up somewhere above, climbing in pitch: a ${name}, going down after something.</span>`
        : `A thin rising note somewhere off to the ${degToCardinal(bearingDeg(a.grid_x + dx, a.grid_y + dy, a.grid_x, a.grid_y)).toUpperCase()}, high up. It's getting higher.`;
    emitSky(live, cell.id, line);
  }
  // The sound itself, propagated from the tile she is diving at — so it fades through walls
  // and doors on the way out rather than arriving at full volume three streets away.
  const under = surfaceAt(a.grid_x, a.grid_y);
  if (under) emit('flight.diveSiren', { zoneId: under.id });

  // Other aircraft in earshot: their occupants get it in the log, since a pilot has no room
  // pane to put a sky banner in.
  for (const other of liveAircraft.values()) {
    if (other === live || !other.row.airborne || !other.occupants?.length) continue;
    if (Math.max(Math.abs(other.row.grid_x - a.grid_x), Math.abs(other.row.grid_y - a.grid_y)) > DIVE_SIREN_REACH) continue;
    toOccupants(other, `<span class="text-amber">⚠ A siren winds up somewhere off your wing: a ${name} in a dive.</span>`);
  }
  // And everybody else with a cab, via the event.
  emit('vehicle.diveSiren', { gx: a.grid_x, gy: a.grid_y, reach: DIVE_SIREN_REACH, name });
}

// The sighting text follows the light: by day a shape or a distant speck, at dawn/dusk
// it catches the low sun, at night you see only its blinking nav lights.
function sightLine(high, hdg, phase) {
  const dark = phase === 'night';
  const golden = phase === 'dawn' || phase === 'dusk';
  if (high) {
    if (dark)   return `Navigation lights blink across the sky, high overhead, tracking ${hdg}.`;
    if (golden) return `An aircraft catches the low sun: a bright fleck crossing high overhead, heading ${hdg}.`;
    return `A distant aircraft crosses high overhead, heading ${hdg}.`;
  }
  if (dark)   return `An aircraft passes overhead, running lights winking, heading ${hdg}.`;
  if (golden) return `An aircraft passes overhead, its underside lit gold by the low sun, heading ${hdg}.`;
  return `An aircraft passes overhead, heading ${hdg}.`;
}

// A cruise/high pass: too far up to identify or hear the engine — the ground just
// catches a shape crossing overhead. One brief sighting over the tiles it's above.
function overflySight(live) {
  const a = live.row;
  const high = a.altitude_band === 'high';
  const reach = 1;
  const hdg = degToCardinal(toDeg(a.heading)).toUpperCase();
  const msg = sightLine(high, hdg, getEnvironmentState().timePhase);
  for (let dx = -reach; dx <= reach; dx++) for (let dy = -reach; dy <= reach; dy++) {
    const dist = Math.max(Math.abs(dx), Math.abs(dy));
    if (dist > reach) continue;
    const cell = surfaceAt(a.grid_x + dx, a.grid_y + dy);
    if (!cell) continue;
    if (!skyReady(cell.id)) continue;   // rate-limited per zone — no every-tick spam
    emitSky(live, cell.id, msg);
  }
}

// Ground threats notice a loud, low pass: hostiles snarl and the aggressive ones
// throw up small-arms fire (a lighter cousin of the AA in combat.js).
async function groundReact(live, zoneId, loud) {
  const enemies = getZoneEnemies(zoneId);
  if (!enemies.length) return;
  const hostiles = enemies.filter(e => e && (e.behavior === 'aggressive' || e.behavior === 'defensive'));
  if (!hostiles.length) return;
  const e = hostiles[Math.floor(Math.random() * hostiles.length)];
  sendToZoneExcept(zoneId, { type: 'zone_event', message: `${e.name} snaps its head up, tracking the aircraft overhead.` }, live.occupants);
  // Aggressive things take a potshot; louder/lower = a fatter, easier target.
  if (e.behavior === 'aggressive' && Math.random() < 0.15 + loud * 0.05) {
    live.row.damage = Math.min(1, live.row.damage + 0.05);
    toOccupants(live, `<span class="text-amber">Ground fire from below cracks off the hull: hull ${Math.round((1 - live.row.damage) * 100)}%.</span>`);
    sendToZoneExcept(zoneId, { type: 'zone_event', message: `${e.name} looses a burst of fire up at the passing aircraft.` }, live.occupants);
    if (live.row.damage >= 1) await crash(live, 'groundfire');
  }
}

// ── The airborne tick loop ────────────────────────────────────────────────────
let ticking = false;
// The rental meter: a self-flown rental (rental=1, owner_id=the renter) racks up an
// operating fee every RENTAL_BILL_MS of FLIGHT time — gas + upkeep bundled, so the renter
// never pays at the pump or for repairs. Only ticks while airborne; parked time is free.
async function billRental(live) {
  if (!live.row.rental || !live.row.airborne) return;
  live.rentalMs = (live.rentalMs || 0) + TICK_MS;
  if (live.rentalMs < RENTAL_BILL_MS) return;
  live.rentalMs -= RENTAL_BILL_MS;
  const renter = getLivePlayer(live.row.owner_id);
  if (!renter) return;   // renter offline — skip this window (no debt modelled)
  const fee = rentalOpFee(live.type);
  const pay = Math.min(fee, renter.credits || 0);
  if (pay > 0) await adjustCredits(renter, -pay, undefined, 'flight:rental');
  sendToPlayer(renter.id, { type: 'player_update', credits: renter.credits });
  out(renter.id, `<span class="text-amber">⏱ Rental meter: <b>${fee}₵</b> for the last half-hour aloft (gas &amp; upkeep).${pay < fee ? ' <span class="text-red">You couldn\'t cover it: the desk will settle up when you return her.</span>' : ''} Balance ${renter.credits}₵.</span>`);
}

// Fuel endurance is calibrated in GAME time, not real time: the per-type tanks are
// sized so a full tank lasts a fixed number of *real* minutes at the x3 baseline
// game speed (Mayfly 10, Mule 20, Leviathan 30, Reaper 10 — full-throttle cruise).
// The tank is really a game-world quantity, so the burn scales with the live game
// speed: run the world faster and the fuel drains proportionally faster in real
// time (a leg still covers the same span of game-time). Baseline x3 ⇒ factor 1.
const BASELINE_TIMESCALE = 3;
function fuelBurnScale() { return (getTimeScale() || BASELINE_TIMESCALE) / BASELINE_TIMESCALE; }
// One tick's burn, which is the only place the rate lives, and the same thing by the hour.
const burnPerTick = (a, eff) => eff.burn * (0.15 + (a.throttle / 100)) * (BAND_BURN[a.altitude_band] || 1) * fuelBurnScale();
const burnPerHour = (a, eff) => burnPerTick(a, eff) * 3600000 / TICK_MS;

const AUTO_RETURN_MS = 10 * 60 * 1000;   // an unattended airborne craft is flown back to a hangar after 10 real minutes

// A hangar crew recovers an ABANDONED airborne craft: park her at the field she launched from
// (else the nearest airfield), setting anyone still aboard down in the hangar, and clear any
// offline crew association so she's boardable fresh. Mirrors the off-field tow, minus the fee.
async function autoReturn(live) {
  const homeZone = (live.homeField && getZone(live.homeField)?.flags?.airfield_id) ? live.homeField : null;
  const near = nearestAirfield(live.row.grid_x, live.row.grid_y, { needsRunway: !craftIsVtol(live) });
  const dest = homeZone || near?.id || live.row.parked_zone_id;
  if (!dest) return;   // nowhere to send her (no airfield in the world) — leave her be
  toOccupants(live, '<span class="text-amber">⏱ Left unattended aloft: a hangar recovery crew flies her back and puts her away.</span>');
  await parkAt(live, dest);
  for (const pid of [...live.occupants]) { if (!getLivePlayer(pid)) live.occupants.delete(pid); }
  if (live.pilotId && !getLivePlayer(live.pilotId)) live.pilotId = null;
  live.lastSync = Date.now();
}

async function flightTick() {
  if (ticking) return;
  ticking = true;
  try {
    for (const live of [...liveAircraft.values()]) {
      if (live.charter) continue;   // NPC-flown charters are driven by charter.js, not the physics tick
      if (live.ghost) continue;     // the pilot jumped: skydive.js flies her into the ground
      // Recover an airborne craft left UNATTENDED: if the pilot's cockpit hasn't synced (tab
      // closed / disconnected / abandoned) for AUTO_RETURN_MS, a hangar crew flies her home — so
      // ghost aircraft don't linger aloft forever. Parked craft (airborne 0) are exempt.
      if (live.row.airborne) {
        if (!live.lastSync) live.lastSync = Date.now();
        else if (Date.now() - live.lastSync > AUTO_RETURN_MS) { await autoReturn(live); continue; }
      }
      await billRental(live);       // self-flown rentals: the airborne operating meter (gas + upkeep)

      // Continuous craft (the Mayfly slice): the client owns motion/attitude, so we
      // don't advance or run the deck hazards here — we burn fuel authoritatively,
      // run the world consequences off the last reported position, and push context.
      if (isContinuous(live)) {
        if (!live.row.airborne) {
          // Taxi/roll is client-side until wheels-up — no fuel burn or world consequences here.
          // But she IS moving (reconcile re-parks her onto the tile she rolls to), so persist
          // that on the same cadence as flight; otherwise a shutdown mid-taxi loses the move.
          // persistIfChanged: an idling craft that hasn't rolled anywhere skips the UPDATE.
          if (live.row.engine_on && ++live.persistCtr % 4 === 0) await persistIfChanged(live);
          continue;
        }
        const a = live.row, eff = effStats(live);
        // After touchdown the client keeps the sim open and rolls out on the ground
        // (airborne stays 1 until it shuts down or lifts off again). Skip the airborne
        // consequences — fuel burn, airspace/combat, overfly noise — while it's grounded;
        // a taxiing plane mustn't "buzz past overhead" or trip no-fly rules.
        const grounded = !!live.cont?.onGround;
        // Set down on a volcano's slopes she's still where its bombs land.
        if (grounded && (await rollVolcano(live))) continue;
        if (!grounded) {
          a.fuel = Math.max(0, a.fuel - burnPerTick(a, eff));
          if (a.fuel <= 0 && !live.starving) { live.starving = true; toOccupants(live, '<span class="text-red">⚠ ENGINE OUT: the tank\'s dry. Dead stick. Get it down.</span>'); }
          // Stall consequences (authoritative). A BRIEF stall is free — nose down, unload, and the
          // energy model flies again; that IS the recovery, no verb. But a SUSTAINED stall (a held
          // mush or a spin you refuse to break) stresses the airframe past a short grace window and
          // bleeds hull; carry it into the ground and it's already the emergent terrain crash below.
          if (live.cont?.stalled) {
            live.stallTicks = (live.stallTicks || 0) + 1;
            if (live.stallTicks >= 2) {   // ~6s unbroken at TICK_MS=3s — a real, held stall, not a flick
              a.damage = Math.min(1, a.damage + 0.05);
              if (live.stallTicks === 2) toOccupants(live, '<span class="text-amber">⚠ Held in the stall: the airframe groans under the load. Nose down, unload, power up.</span>');
              if (a.damage >= 1) { await crash(live, 'stall'); continue; }
            }
          } else live.stallTicks = 0;
          // Thermal — engine temp tracks throttle (+ a cold-start bias), per engine. Without it a
          // continuous craft would never run hot, so the overheat→fire hazard below could never arm.
          const target = 20 + a.throttle * 1.1 + eff.heatBias + (live.coldStart > 0 ? 22 : 0);
          if (live.engines?.length) {
            for (const e of live.engines) e.temp += (target + (e.seed % 2 ? 4 : -4) - e.temp) * 0.3;
            syncEngineTemp(live);
          } else { a.engine_temp += (target - a.engine_temp) * 0.3; }
          // Deck hazards — cold-start fire, weather buffeting, bird strike, overheat fire, and the
          // escalation of any persistent one. (Stalls are the energy model's own, handled above.)
          await rollHazards(live);
          if (!liveAircraft.has(live.row.id)) continue;   // a hazard may have crashed it
          await checkAirspace(live);
          if (!liveAircraft.has(live.row.id)) continue;
          await tickCombat(live);
          if (!liveAircraft.has(live.row.id)) continue;
          overflyNoise(live);
          if (!liveAircraft.has(live.row.id)) continue;
        }
        // While airborne the pilot is in the AIRCRAFT, not the field — keep them out
        // of the zone's player set so room ambience/banter/vendor chatter doesn't leak
        // into the cockpit. (Belt-and-suspenders against anything re-adding them.)
        for (const pid of live.occupants) { const p = getLivePlayer(pid); if (p) getZone(p.current_zone)?.players.delete(pid); }
        pushContext(live);
        // Passengers ride the cabin-window HUD (not the pilot's live sim) — refresh it each
        // tick so their out-the-window scenery keeps pace with the flight.
        for (const pid of live.occupants) { const p = getLivePlayer(pid); if (p && p.seat !== 'pilot') { pushHud(live); break; } }
        // Once a minute (every 20th 3 s tick). Fuel burns every tick, so the diff gate
        // never skipped an airborne craft and this was a write every 12 s. Landing,
        // a crash and logout persist on their own; a server crash mid-flight restores
        // her up to a minute back.
        if (++live.persistCtr % 20 === 0) await persistIfChanged(live);
        continue;
      }

      // No banded/server-side flight model any more — EVERY aircraft_type is continuous
      // (client-sim + reconcile; the tick above is the whole model). A craft reaching here is a
      // content error (a type missing from CONTINUOUS_TYPES); skip it rather than run a physics
      // model that no longer exists. See docs/proposals/flight-unified-model.md.
    }
  } finally { ticking = false; }
}
schedule('3s', () => flightTick().catch(e => console.error('[flight] tick error:', e.message)));   // TICK_MS
// Hand textpilot.js the two things it can't import without a cycle: the flight-event
// handler (so a server-flown takeoff/landing runs the SAME consequence chain a
// client-flown one does) and a zone broadcaster.
wireTextPilot({ flightEvent: cmdFlightEvent, broadcast: sendToZone });
// Text-only riders get narrated flight on their OWN, much slower clock — the 3s tick
// above is the physics cadence, and a line of prose every three seconds is a wall of
// scroll rather than a journey. Matches the engine's 45s zone-ambience beat.
schedule('45s', () => { try { textTravelTick(); } catch (e) { console.error('[flight] text-travel tick error:', e.message); } });

// ── Delete one aircraft instance for good ─────────────────────────────────────
// The shared teardown used by the dev-panel DELETE route AND the wreck-maintenance
// sweep: detach any live occupant, drop it from in-memory flight/charter state (so no
// player's aircraftId is left dangling), then remove the row. Returns the DB rowCount.
async function deleteAircraft(id) {
  const live = liveAircraft.get(id);
  if (live) {
    for (const pid of [...live.occupants]) {
      const p = getLivePlayer(pid);
      if (p) detach(p);
    }
    liveAircraft.delete(id);
  }
  activeCharters.delete(id);   // in case a ghost charter row still pointed at it
  wreckClock.delete(id);
  loanerOwners.delete(id);
  unindexAircraft(id);
  const { rowCount } = await query('DELETE FROM aircraft WHERE id=$1', [id]);
  return rowCount;
}

// ── Wreck-maintenance sweep ───────────────────────────────────────────────────
// A crash drops a salvageable wreck row on the tile it hit. Those are meant to be
// picked over (salvage/rebuild), but otherwise they linger forever and clutter the
// map. This periodic sweep clears wrecks that have sat untouched past WRECK_TTL_MS,
// leaving players a window to salvage first. Legacy wrecks with no crash timestamp are
// stamped on first pass (given the full window) rather than all vanishing at once.
const WRECK_TTL_MS = 20 * 60 * 1000;    // untouched wreck lifespan before auto-clear

// The sweep used to read every wreck and every loaner on each fire. RAM now
// holds both, so a fire with nothing past its TTL and no loaner to reap costs no
// query:
//   wreckClock:   wreck id -> crashed_at (ms; 0 = never stamped). Set by the
//                 flight.crashed event (crash() in state.js is the only place a
//                 craft becomes a wreck). The table is read again only when a
//                 clock here is past WRECK_TTL_MS, and that read re-seeds the map,
//                 so a wreck rebuilt or salvaged elsewhere drops out then.
//   loanerOwners: checkride loaner id -> owner id. Set where the loaner is
//                 INSERTed (startCheckrideRide).
// deleteAircraft clears both. The first fire after boot reads the table to seed them.
const wreckClock = new Map();
const loanerOwners = new Map();
let wrecksSeeded = false, loanersSeeded = false;

on('flight.crashed', ({ aircraftId, destroyed } = {}) => {
  if (!aircraftId) return;
  if (destroyed) return deleteAircraft(aircraftId);   // gone into the lava: there's no wreck to age
  wreckClock.set(aircraftId, Date.now());
});

function wreckSweepDue(now = Date.now()) {
  for (const at of wreckClock.values()) if (!at || now - at >= WRECK_TTL_MS) return true;
  return false;
}

async function wreckSweep() {
  if (!wrecksSeeded || wreckSweepDue()) {
    const readAt = Date.now();
    const { rows } = await query("SELECT id, custom_data FROM aircraft WHERE is_wreck=1");
    // Re-seed. A clock with no row is a wreck that's gone or was rebuilt, unless
    // it crashed after the read began and the read couldn't see it.
    const read = new Set(rows.map(r => r.id));
    for (const [id, at] of wreckClock) if (!read.has(id) && at < readAt) wreckClock.delete(id);
    wrecksSeeded = true;
    const now = Date.now();
    for (const r of rows) {
      const at = Number(r.custom_data?.crashed_at) || 0;
      wreckClock.set(r.id, at);
      if (liveAircraft.has(r.id)) continue;   // mid-interaction in memory — leave it
      if (!at) {
        await query("UPDATE aircraft SET custom_data = jsonb_set(custom_data, '{crashed_at}', to_jsonb($1::bigint)) WHERE id=$2", [now, r.id]);
        wreckClock.set(r.id, now);
        continue;
      }
      if (now - at >= WRECK_TTL_MS) await deleteAircraft(r.id);
    }
  }
  // Reap abandoned checkride loaners: a free trainer whose ride has ended (passed,
  // crashed, or the player walked off and the in-memory state is gone) and that no one
  // is currently sitting in. A ride still in progress keeps its Map entry, so its parked
  // loaner survives for a re-board.
  if (!loanersSeeded) {
    const { rows: loaners } = await query("SELECT id, owner_id FROM aircraft WHERE id LIKE 'aircraft_checkride_%'");
    for (const l of loaners) loanerOwners.set(l.id, l.owner_id);
    loanersSeeded = true;
  }
  for (const [id, ownerId] of [...loanerOwners]) {
    if (liveAircraft.has(id) || hasActiveCheckride(ownerId)) continue;
    await deleteAircraft(id);
  }
}
schedule('5m', () => wreckSweep().catch(e => console.error('[flight] wreck sweep error:', e.message)));

// ── Move gate: can't walk while aboard — EXCEPT within a walkable cabin ────────
// A cockpit-sim occupant is strapped in and blocked. But a walkable-cabin craft
// (the Leviathan) has real interior rooms: its occupants walk freely between them.
// Any exit that would leave the aircraft is still blocked — the door is sealed while
// airborne and opens on landing (deplane handled by the charter/land flow).
registerMoveGate(({ player, from, to }) => {
  if (!player.aircraftId) return undefined;
  const live = liveAircraft.get(player.aircraftId);
  if (live && isCabinZone(from, live) && isCabinZone(to, live)) return undefined;   // walk the cabin
  return { block: true, message: live?.row.airborne ? "You can't walk out of the sky." : "You're strapped in. `disembark` first." };
}, 'flight');

// ── Cardinal-while-airborne → set heading (else fall through to the ground mover)
registerInputMatcher(/^(n|s|e|w|ne|nw|se|sw|north|south|east|west|northeast|northwest|southeast|southwest)$/i,
  async (args, raw, player) => {
    if (player.skydive) return steer(player, toDeg(DIR_ALIASES[raw.toLowerCase()] || raw.toLowerCase())) || undefined;   // under a parachute
    const live = player.aircraftId ? liveAircraft.get(player.aircraftId) : null;
    if (!live || !live.row.airborne || player.seat !== 'pilot') return undefined;
    const d = DIR_ALIASES[raw.toLowerCase()] || raw.toLowerCase();
    // A continuous craft's heading is an output of the sim, so writing the row only snaps it
    // until the next sync. A text pilot gets the turn flown; the 3D pilot has the stick.
    if (isContinuous(live)) {
      if (live.textPilot) return cmdTextTurn([String(toDeg(d))], player);
      return { type: 'emote', message: 'She goes where the stick points. Bank her round to face ' + d.toUpperCase() + '.' };
    }
    setHeading(live, d); live.hover = false; pushHud(live);
    return { type: 'emote', message: `Coming around to ${d.toUpperCase()}.` };
  }, 'flight');

// SIFT disambiguation replay for `embark`/`board` (docs/commands.md — plugin verbs
// can't reach the builtin replay path, so ambiguous picks go through an Action).
registerAction({
  type: 'flight.board',
  handler: ({ actor, params, context }) => boardFound(params.target, actor, context.broadcast),
});

// ── Airfield / hangar services ────────────────────────────────────────────────
// A clickable command link, and the shared "Services:" line built from a field's
// flags — used identically on the exterior ramp and inside the walk-in hangar so
// the two can't drift.
const svcLink = (cmd, label) => `<span class="action-link cmd-link" data-action="cmd" data-cmd="${cmd}" title="${label}">${label}</span>`;
function serviceBits(field) {
  const af = airfieldOf(field);
  const bits = [svcLink('hangar', 'hangar')];
  const stocks = fieldStocks(field);
  if (stocks.length) bits.push(`${svcLink('refuel', 'refuel')} <span class="text-dim">(${stocks.join('/')})</span>`);
  if (af?.dealer) bits.push(svcLink('buy', 'buy'));
  if (af?.rental) bits.push(svcLink('rent', 'rent'));
  if (af?.charter) bits.push(svcLink('charter', 'charter'));
  return `<span class="furniture-label">Services:</span> ${bits.join('   ·   ')}`;
}

// Inside a walk-in hangar: the same services (they resolve to the ramp via fieldFor),
// a way `out` to the ramp, the charter pilot when one's on shift — and this is where
// you BOARD: the `embark` link reaches the aircraft parked on the linked ramp.
async function describeHangarInterior(zone, player) {
  const ramp = getZone(zone.flags.hangar_ramp);
  if (!ramp) return `<span class="furniture-label">Hangar:</span> ${svcLink('out', 'out')} <span class="text-dim">back out to the ramp</span>`;
  // A private pad's services are the resident's; see fieldOpenTo. Nothing is advertised to
  // somebody the verbs behind it would turn away.
  if (!fieldOpenTo(ramp, player)) return undefined;
  const textOnly = await prefersTextTravel(player);
  let line = `${serviceBits(ramp)}\n<span class="furniture-label">Ramp:</span> ${svcLink('out', 'out')} <span class="text-dim">step back out onto the ramp</span>`;
  line += textOnly
    ? `\n<span class="furniture-label">Hangar bay:</span> ${svcLink('hangar', 'hangar')} <span class="text-dim">the floor, written out: charter, buy/rent, maintenance</span>`
    : `\n<span class="furniture-label">Hangar bay:</span> ${svcLink('hangar', 'hangar')} <span class="text-dim">walk the floor: your aircraft up close in 3D; charter, buy/rent, maintenance</span>`;
  // Board straight from the office — the aircraft on the linked ramp are in reach.
  const { rows } = await query(
    "SELECT name FROM aircraft WHERE parked_zone_id=$1 AND is_wreck=0 AND (custom_data->>'charter') IS DISTINCT FROM 'true' LIMIT 1",
    [ramp.id]
  ).catch(() => ({ rows: [] }));
  if (rows.length) {
    const craftLink = `<span class="action-link" data-action="cmd" data-cmd="examine ${escapeHtml(rows[0].name)}" title="its actions: embark / refuel / maintenance">an aircraft is parked outside</span>`;
    line += `\n<span class="furniture-label">On the ramp:</span> ${svcLink('embark', 'embark')} <span class="text-dim">${craftLink}: board it from here</span> · ${svcLink('loadout', 'loadout')} <span class="text-dim">(seats ⇄ cargo)</span>`;
  }
  const ch = charterParkedAt(ramp.id);
  if (ch) {
    const who = getLivePlayer(ch.chartererId)?.handle;
    line += `\n<span class="furniture-label">Charter waiting:</span> ${svcLink('embark', 'embark')} <span class="text-dim">${ch.pilotName}'s aircraft is on the ramp${who ? `, held for ${who}` : ''}</span>`;
  }
  const pilot = getZoneNpcs(zone.id).find(n => n?.flags?.charter_pilot);
  if (pilot) line += `\n<span class="text-dim">${pilot.name} sits at the ops desk, feet up, a mug going cold on the console.</span>`;
  return line;
}

// Fires unconditionally per zone (unlike zone.furniturePanel, which only fires
// when the zone has furniture rows) — several airfields have none, so this is
// the only reliable way to surface "there's a hangar here" at every field.
// A room that names its ramp but is not its hangar (every other room at Coldwater Regional: the
// tower, the arrivals hall, reclaim, check-in, security, the lounge and the gate). Your aircraft are
// chosen here as in the hangar: `hangar` opens the same card floor and Launch boards her on the
// hangar floor. Then the charter desk, and the way aboard once your booked flight is waiting.
function describeTerminal(zone, player) {
  const ramp = getZone(zone.flags.hangar_ramp);
  if (!ramp || !fieldOpenTo(ramp, player)) return undefined;
  const af = airfieldOf(ramp);
  const desks = [af?.dealer && 'buy', af?.rental && 'rent'].filter(Boolean);
  const lines = [`<span class="furniture-label">Aircraft:</span> ${svcLink('hangar', 'hangar')} <span class="text-dim">choose one of yours and fly her${desks.length ? `, or ${desks.join(' or ')} one` : ''}</span>`];
  if (af?.charter) lines.push(`<span class="furniture-label">Charter:</span> ${svcLink('charter', 'charter')} <span class="text-dim">book a seat on a flight out</span>`);
  const ch = charterParkedAt(ramp.id);
  if (ch && ch.chartererId === player.id) lines.push(`<span class="furniture-label">Your flight:</span> ${svcLink('embark', 'embark')} <span class="text-dim">${ch.pilotName} is on the ramp, ready to go</span>`);
  return lines.join('\n');
}

async function describeAirfield(zone, player) {
  if (zone?.flags?.hangar_interior) return await describeHangarInterior(zone, player);
  if (zone?.flags?.hangar_ramp) return describeTerminal(zone, player);
  // Walkable-base flight deck (the Leviathan): the seat that flies the whole ship.
  if (zone?.flags?.flightdeck)
    return `<span class="furniture-label">Controls:</span> ${svcLink('takecontrols', 'take the controls')} <span class="text-dim">· drop into the seat and fly her; step back out with <b>handoff</b> once she's down</span>`
      + `\n<span class="furniture-label">NAV console:</span> ${svcLink('nav', 'chart a course')} <span class="text-dim">· set where the crew fly her when you <b>handoff</b> in the air (also on the <b>DEADHEAD</b> tablet app)</span>`;
  if (!zone?.flags?.airfield_id) return undefined;
  // ⚠ THE SAME RULE THE VERBS ANSWER TO. A field flag on a tile is not permission to use it: a
  // building's own pad serves its residents, and this line used to advertise a hangar bay, pumps
  // and desks to every passer-by that `hangar` would then refuse. One gate, both surfaces.
  if (!fieldOpenTo(zone, player)) return undefined;
  const f = zone.flags;
  let line = serviceBits(zone);
  // A prominent, dedicated line for the 3D hangar bay so the look scene has an
  // obvious call-to-action to open it (matches the walk-in interior's line) — the
  // terse `hangar` link in the Services row is easy to miss.
  line += (await prefersTextTravel(player))
    ? `\n<span class="furniture-label">Hangar bay:</span> ${svcLink('hangar', 'Hangar Bay')} <span class="text-dim">what's on the floor, written out: charter, buy/rent, maintenance</span>`
    : `\n<span class="furniture-label">Hangar bay:</span> ${svcLink('hangar', 'Open Hangar Bay')} <span class="text-dim">your aircraft up close in 3D: charter, buy/rent, maintenance</span>`;
  // If this field has a walk-in hangar, boarding is done INSIDE it (less ambiguity) —
  // point players in through the bay doors; the embark links live in the office.
  if (f.hangar_interior_zone) {
    line += `\n<span class="furniture-label">${svcLink('in', 'Hangar')}:</span> <span class="text-dim">desk, tools, the charter pilot, and where you board your aircraft; through the bay doors</span>`;
    return line;
  }
  // No walk-in hangar here → board straight off the ramp. Name each craft by its
  // livery colour so the paint reads at a glance; `examine` gives the full look.
  const { rows } = await query(
    "SELECT a.name, a.custom_data, t.name tname, t.class, t.hardpoints FROM aircraft a JOIN aircraft_types t ON t.id=a.type_id WHERE a.parked_zone_id=$1 AND a.is_wreck=0 AND (a.custom_data->>'charter') IS DISTINCT FROM 'true' ORDER BY a.name LIMIT 4",
    [zone.id]
  ).catch(() => ({ rows: [] }));
  if (rows.length) {
    // Each craft name is a click → `examine <name>`, which opens its action menu
    // (embark / refuel / maintenance + cargo) rather than just a static description.
    const names = rows.map(r => { const c = rampColorWord(r.custom_data?.livery, aircraftLiveryModel(r.class, r.hardpoints)); return `<span class="action-link" data-action="cmd" data-cmd="examine ${escapeHtml(r.name)}" title="look it over: embark / refuel / maintenance">a ${c ? c + ' ' : ''}${r.tname}</span>`; });
    const list = names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
    line += `\n<span class="furniture-label">On the ramp:</span> ${svcLink('embark', 'embark')} <span class="text-dim">${list} parked here: click one for its actions</span>`;
  }
  // A chartered aircraft waiting for its passenger — held for whoever chartered it.
  const ch = charterParkedAt(zone.id);
  if (ch) {
    const who = getLivePlayer(ch.chartererId)?.handle;
    line += `\n<span class="furniture-label">Charter waiting:</span> ${svcLink('embark', 'embark')} <span class="text-dim">${ch.pilotName}'s aircraft is on the ramp${who ? `, held for ${who}` : ''}</span>`;
  }
  return line;
}

// Walking into a walk-in hangar drops you straight at the ops desk — auto-open the
// bay panel instead of making them type `hangar`. Walking back out (to anywhere,
// not just the ramp) closes it client-side; re-entering re-opens fresh.
// who's been looked up for on which open pad, so strolling round a roof doesn't ask the database at every step onto it
const padAsked = new WeakMap(), PAD_ASK_MS = 5 * 60 * 1000;
// A PAD WITH A STAND (the dealers' sky pads, the Solenne's roof): your car parked at this field is already standing on
// it when you walk out, or log in there, not kept below to be called up. One query, on coming into that room only; the
// floor is one car's, so a stand already taken is left alone. One you've just bought is the exception: the sale's page
// sent you up here to walk up to it, so it takes the place of another of yours.
async function standWaiting(actor, zoneId) {
  const z = getZone(zoneId);
  if (!actor || actor.aircraftId || z?.flags?.room?.stand?.kind !== 'aircraft' || !z.flags.hangar_ramp || (z.flags.hangar_interior && !isOpenPad(z))) return;
  const fresh = lastBought(actor.id), free = () => { const S = standAt(zoneId); return !S || (fresh && S.ownerId === actor.id); };
  const asked = padAsked.get(actor), lately = !fresh && asked?.zone === zoneId && Date.now() - asked.at < PAD_ASK_MS;
  if (!free() || lately) return;
  padAsked.set(actor, { zone: zoneId, at: Date.now() });
  // (one put away in the garage under the pad stays there till it's asked for)
  const mine = (await standKindDef('aircraft').list(actor, z).catch(() => [])).filter((v) => !v.below), it = mine.find((v) => v.id === fresh);
  if (it) forgetBought(actor.id);
  const pick = it || (standAt(zoneId) ? null : mine[mine.length - 1]);
  if (!pick || !free()) return;
  padAsked.delete(actor);   // (the wait is for finding nothing: with her gone from the deck, the next look is worth asking)
  raiseStand(zoneId, actor.id, { kind: 'aircraft', ...pick }, { settled: true });
}
on('zone.entered', async ({ actor, zone: zoneId, from }) => {
  const z = getZone(zoneId);
  await standWaiting(actor, zoneId);
  if (z?.flags?.under_pad && actor && !standAt(zoneId)) {   // one query, on walking into this room only
    const mine = await standKindDef('aircraft_below').list(actor, z).catch(() => []), it = mine[mine.length - 1];
    if (it && !standAt(zoneId)) raiseStand(zoneId, actor.id, { kind: 'aircraft_below', ...it }, { settled: true });
  }
  // (an open pad is a deck you stroll on: its display is there to walk up to, and nothing opens by itself)
  if (z?.flags?.hangar_interior) { if (!isOpenPad(z) || (actor && textMinigamesSync(actor))) await pushHangarBay(actor, null, { arrived: true }); return; }
  if (from && !isOpenPad(getZone(from)) && getZone(from)?.flags?.hangar_interior) sendToPlayer(actor.id, { type: 'hangar_close' });
});

// Reconnect resume — a hard refresh (or any dropped connection) tears down the
// in-memory live player entirely (server/index.js's ws `close` handler), which
// loses `player.aircraftId`/`seat` even though the aircraft's own `occupants` set
// (and, for whoever was flying it, `live.pilotId` — the durable seat marker that
// survives exactly this teardown) still lists them as aboard. The fresh login
// snapshot would otherwise show whatever their stale pre-flight zone renders as.
// Re-attach + push the SAME panel they'd get boarding fresh — the continuous
// cockpit for a reconnecting pilot on a continuous airframe, the cabin-window HUD
// for everyone else — the instant they log back in. Mounting either replaces the
// area pane outright, so it overrides the plain look/whatever already went out
// ahead of this.
// A death from any cause (combat, radiation, seppuku, ...) while aboard leaves
// `player.aircraftId` dangling — death teleports to the respawn zone without
// firing `zone.entered`, so the usual disembark path never runs. Detach so the
// aircraft's occupant set and the player's flying posture don't stay stale.
on('player.death', ({ player }) => {
  if (player.aircraftId) detach(player);
});

on('player.login', async ({ id }) => {
  const player = getLivePlayer(id);
  if (!player) return;
  // Any aircraft (owner/rental-flown, or an NPC-piloted charter) that still lists
  // this player as aboard. `live.pilotId` is null on a charter (an NPC flies it),
  // so a charter passenger correctly falls to the `else` (cabin-window HUD) below.
  for (const live of liveAircraft.values()) {
    if (!live.occupants.has(id)) continue;
    live._ctxMapSent?.delete(id);   // a reloaded client has no map: next flight_ctx sends it whole
    const seat = live.pilotId === id ? 'pilot' : 'passenger';
    player.aircraftId = live.row.id;
    player.seat = seat;
    getZone(player.current_zone)?.players.delete(id);
    setPosture(player, 'flying');
    // Reconnect. A text pilot's panel has to come back as a TEXT panel — this used to
    // send the 3D sim on every reload, which is the one moment a preference must hold.
    if (seat === 'pilot' && isContinuous(live)) await enterCockpit(player, live);
    else pushHud(live);
    return;
  }
  await standWaiting(player, player.current_zone);
});

// ── Resume a flight the server forgot ─────────────────────────────────────────
// `flightresume <aircraftId>`, sent by the cockpit after any login while its sim is still open.
// The login hook above re-seats a reconnecting pilot from `liveAircraft`, which is RAM; a server
// restart (a deploy, or `node --watch` on any file save) empties it while the cockpit keeps
// flying. The pilot then logs back in to a server that thinks they are standing in the room they
// boarded from: every `flightsync`, the landing and `disembark` are dropped as "not aboard", and
// they climb out of a Drake on the Threshold Helipad into the Coldwater Regional hangar.
//
// The row is the only record that survives, so it decides who may take the seat back: an
// airborne craft goes to the pilot stamped on it at wheels-up (custom_data.aloft), never merely
// its owner, so a thief's flight can't be claimed by the owner and the other way round. A craft
// still on the ground (the restart came during the taxi) goes to its owner. Anyone else gets
// nothing, and a craft this loaded only to refuse is dropped again, so a guessed id can't wake
// somebody's stranded aircraft into the tick.
async function cmdFlightResume(args, raw, player) {
  const id = String(args[0] || '');
  if (!id || player.aircraftId) return { type: 'noop' };   // already seated: the login hook got there first
  const wasLive = liveAircraft.has(id);
  const live = await loadAircraft(id);
  if (!live) return { type: 'noop' };
  const a = live.row, other = pilotOf(live);
  const mine = a.airborne ? a.custom_data?.aloft?.pilot === player.id : a.owner_id === player.id;
  if (!mine || a.is_wreck || !isContinuous(live) || a.custom_data?.charter === true || (other && other.id !== player.id)) {
    if (!wasLive) liveAircraft.delete(id);
    return { type: 'noop' };
  }
  live.occupants.add(player.id);
  live.pilotId = player.id;
  player.aircraftId = id;
  player.seat = 'pilot';
  if (a.airborne) {
    getZone(player.current_zone)?.players.delete(player.id);
    setPosture(player, 'flying');
    live.lastSync = Date.now();   // a fresh unattended-recovery clock, as at wheels-up
    if (!live.homeField) live.homeField = a.custom_data?.aloft?.home || null;   // where a tow takes her
    if (!live.flightStartMs) live.flightStartMs = Date.now();
  }
  live._ctxMapSent?.delete(player.id);   // the cockpit asking to resume holds no map yet
  pushContext(live);
  return { type: 'noop' };
}

// ── Admin: free test-fly any aircraft from a field ────────────────────────────
async function cmdTestFly(args, raw, player) {
  if (!['admin', 'dev'].includes(player.role)) return { type: 'error', message: 'Access denied.' };
  if (player.aircraftId) return { type: 'emote', message: 'Disembark first.' };
  // The hangar counts as its field: conjure from inside the walk-in hangar too,
  // resolving the exterior ramp via fieldFor. Standing in the hangar spawns her "in
  // the garage" — you `taxi` her out onto the runway before she'll fly (see cmdTaxi).
  const zone = getZone(player.current_zone);
  const field = fieldFor(player);
  if (!field) return { type: 'emote', message: 'Stand at an airfield (or in its hangar) to conjure a test aircraft.' };
  const inHangar = !!zone?.flags?.hangar_interior && !isOpenPad(zone);   // an open pad has no garage: she's on the deck, and you're in her seat
  const wanted = (args[0] || '').toLowerCase();
  const { rows } = await query("SELECT id, name, fuel_capacity FROM aircraft_types WHERE (id=$1 OR lower(name)=$1) AND class <> 'wreck'", [wanted]);
  if (!rows.length) {
    const all = await query("SELECT id FROM aircraft_types WHERE class <> 'wreck' ORDER BY price_buy");
    return { type: 'output', message: `Usage: <b>.testfly &lt;type&gt;</b>. Types: ${all.rows.map(r => r.id.replace('ac_', '')).join(', ')}` };
  }
  const t = rows[0];
  // She always sits on the map_world grid at the ramp's coords; parked_zone_id is the
  // garage (interior) when conjured inside, else the ramp — that's what gates takeoff.
  const parkZone = inHangar ? zone.id : field.id;
  const id = `aircraft_test_${player.id.slice(0, 6)}_${randomUUID().slice(0, 6)}`;
  await query(
    `INSERT INTO aircraft (id,type_id,name,owner_id,map_id,grid_x,grid_y,altitude_band,parked_zone_id,fuel,engine_temp,rental)
     VALUES ($1,$2,$3,$4,'map_world',$5,$6,'ground',$7,$8,20,0)`,
    [id, t.id, `TEST ${t.name}`, player.id, field.grid_x, field.grid_y, parkZone, t.fuel_capacity]
  );
  const live = await loadAircraft(id);
  live.occupants.add(player.id); player.aircraftId = id; player.seat = 'pilot'; live.pilotId = player.id;
  if (inHangar) {
    // In the garage: no cockpit yet — she has to be taxied out onto the runway first.
    return { type: 'emote', message: `<span class="text-green">[TEST] A free <b>${t.name}</b>, full tank, waits in the hangar with you at the controls. <b>taxi</b> her out of the garage onto the runway before you fly. It's yours: scrap it when done.</span>` };
  }
  // The prose has to match the cockpit they actually got — telling a text pilot to
  // "pull back on the yoke" names a control that isn't on their panel.
  const textFly = await enterCockpit(player, live);
  const how = textFly || !isContinuous(live)
    ? 'startup · throttle · takeoff'
    : 'flip the <b>ENGINE</b> switch, throttle up, and pull back as she comes alive';
  return { type: 'emote', message: `<span class="text-green">[TEST] A free <b>${t.name}</b>, full tank, and you're in the pilot's seat. ${how}. It's yours: scrap it when done.</span>` };
}

// ── Checkride: conjure the free loaner Mayfly and start the ride ───────────────
// Shared by the examiner NPC's START_CHECKRIDE dialogue action and the `.checkride`
// admin command. Spawns a throwaway full-tank Mayfly on the Coldwater Regional ramp
// (marked custom_data.checkride so the boarding gate + cleanup key on it), seats the
// player as pilot, opens the cockpit, and hands off to the checkride state machine.
const CHECKRIDE_FIELD = 'zone_district_925_903';   // Coldwater Regional runway (fixed-wing)
async function startCheckrideRide(player) {
  if (player.aircraftId) return { type: 'emote', message: 'Climb out of what you\'re in first.' };
  if (hasActiveCheckride(player.id)) return { type: 'emote', message: 'Your trainer\'s already on the ramp: <b>embark</b> it to pick up where you left off.' };
  const field = getZone(CHECKRIDE_FIELD);
  if (!field) return { type: 'emote', message: 'The examiner can\'t raise the tower right now. Try again shortly.' };
  const { rows } = await query("SELECT fuel_capacity FROM aircraft_types WHERE id='ac_mayfly'");
  const fuelCap = rows[0]?.fuel_capacity || 40;
  const id = `aircraft_checkride_${player.id.slice(0, 6)}_${randomUUID().slice(0, 6)}`;
  await query(
    `INSERT INTO aircraft (id,type_id,name,owner_id,map_id,grid_x,grid_y,altitude_band,parked_zone_id,fuel,engine_temp,rental,custom_data)
     VALUES ($1,'ac_mayfly',$2,$3,'map_world',$4,$5,'ground',$6,$7,20,1,$8)`,
    [id, 'TRAINER Mayfly', player.id, field.grid_x, field.grid_y, field.id, fuelCap, JSON.stringify({ checkride: player.id })]
  );
  loanerOwners.set(id, player.id);   // the wreck sweep reaps it from here once the ride ends
  const live = await loadAircraft(id);
  live.occupants.add(player.id); player.aircraftId = id; player.seat = 'pilot'; live.pilotId = player.id;
  live.checkridePilotId = player.id;
  await enterCockpit(player, live);
  beginCheckride(player, live);
  return { type: 'emote', message: '<span class="text-green">The examiner walks you out to a trainer Mayfly on the ramp and drops into the seat beside you. "Right, let\'s see if you can fly. Follow my calls."</span>' };
}

// The examiner NPC dispatches this from its dialogue tree (`{ action: "START_CHECKRIDE" }`).
registerAction({
  type: 'START_CHECKRIDE',
  handler: async ({ actor }) => {
    const res = await startCheckrideRide(actor);
    if (res?.message) out(actor.id, res.message);
    return { type: 'ok' };
  },
});

// Take the checkride. Player-facing entry point (alongside the examiner NPC dialogue and
// the hangar-bay charter tile): any unrated pilot can start the ride here. Admins are
// auto-licensed but may still run it to exercise the flow.
async function cmdCheckride(args, raw, player) {
  return startCheckrideRide(player);
}

// Taxi a craft out of the walk-in hangar (the "garage") onto the exterior ramp (the
// runway) — the gate between sitting in the garage and flying. Only meaningful when
// she's parked inside a hangar interior; out on the ramp already there's nothing to
// taxi out of. Rolling her out is what starts the cockpit and clears her to take off.
async function cmdTaxi(args, raw, player, broadcast) {
  const { live, err } = requirePilot(player); if (err) return err;
  if (live.row.airborne) return { type: 'emote', message: "You're already flying." };
  const here = getZone(live.row.parked_zone_id);
  const ramp = here?.flags?.hangar_interior ? getZone(here.flags.hangar_ramp) : null;
  if (!ramp) return { type: 'emote', message: "She's already out on the ramp: nothing to taxi out of." };

  // Roll her out: park on the ramp at its map_world coords, and walk the crew out with her.
  live.row.parked_zone_id = ramp.id;
  live.row.grid_x = ramp.grid_x; live.row.grid_y = ramp.grid_y;
  for (const pid of live.occupants) {
    const p = getLivePlayer(pid); if (!p) continue;
    getZone(p.current_zone)?.players.delete(pid);
    p.current_zone = ramp.id;
    ramp.players?.add(pid);
  }
  await persist(live);
  broadcast(ramp.id, { type: 'zone_event', message: `A ${live.type.name} noses out of the hangar and onto the ramp.`, refresh: true }, player.id);

  // On the runway now — bring the cockpit alive.
  const pilot = pilotOf(live) || player;
  const textFly = await enterCockpit(pilot, live);
  const how = textFly || !isContinuous(live)
    ? '<span class="text-dim">startup · throttle · takeoff</span>.'
    : 'Flip the <b>ENGINE</b> switch, throttle up, and pull back as she comes alive.';
  return { type: 'emote', message: `<span class="text-green">You ease her out of the garage and onto the runway. ${how}</span>` };
}

// ── Admin: rewind to the departure hangar (test tool) ─────────────────────────
// Sets the craft straight back down at the field she launched from (else the nearest
// airfield) with the pilot still aboard — no flying. Fired by the cockpit's admin ⏪
// button; the client then closes the sim and reopens the hangar bay. Dev/admin only.
async function cmdAirHome(args, raw, player) {
  if (!devOk(player)) return { type: 'error', message: 'Access denied.' };
  const { live, err } = requirePilot(player); if (err) return err;
  const homeZone = (live.homeField && getZone(live.homeField)?.flags?.airfield_id) ? live.homeField : null;
  const dest = homeZone || nearestAirfield(live.row.grid_x, live.row.grid_y, { needsRunway: !craftIsVtol(live) })?.id || live.row.parked_zone_id;
  if (!dest) return { type: 'emote', message: 'No hangar to rewind to.' };
  await parkAt(live, dest);
  detach(player);   // climb out cleanly at the hangar (clears aircraftId/posture) so you can re-fly or manage her
  return { type: 'emote', message: `<span class="text-cyan">⏪ REWIND: ${live.type.name} set back down at ${getZone(dest)?.name || 'the hangar'}.</span>` };
}

// ── flightwaypoint — designate a world tile as the flight target ───────────────
// Fired silently by the tablet map's "✜ Target here" button, and typeable by hand
// (`flightwaypoint 42 17`, `flightwaypoint clear`).
//
// Held in RAM on the PLAYER, not on the aircraft: it must work standing on the ground
// with no airframe at all — setting a target before you walk to the hangar is the
// obvious way to use it — and it is a pilot's intent, so it should follow the pilot
// across a swap rather than stay with the machine. It is also emphatically not worth a
// DB write per UI click; `custom_data` is persisted JSONB (see the persistence tiers in
// docs/architecture.md), so a waypoint has no business in it.
async function cmdFlightWaypoint(args, raw, player) {
  const live = player.aircraftId ? liveAircraft.get(player.aircraftId) : null;
  if (String(args[0] || '').toLowerCase() === 'clear' || args.length === 0) {
    player.flightWaypoint = null;
    if (live && isContinuous(live)) pushContext(live);
    return { type: 'emote', message: '<span class="text-cyan">◎ Target designation cleared.</span>' };
  }
  const x = parseInt(args[0], 10), y = parseInt(args[1], 10);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return { type: 'error', message: 'Usage: flightwaypoint <x> <y> | clear' };
  const b = bounds();
  const cx = Math.max(b.minx, Math.min(b.maxx, x)), cy = Math.max(b.miny, Math.min(b.maxy, y));
  player.flightWaypoint = { x: cx, y: cy };
  if (live && isContinuous(live)) pushContext(live);
  // No aircraft is a success, not an error — the designation simply waits for one.
  const tail = live ? '' : " It'll be waiting when you board.";
  return { type: 'emote', message: `<span class="text-cyan">✜ Target designated: tile ${cx}, ${cy}.</span>${tail}` };
}

// ── flightgps: the cockpit GPS asks for its directory ─────────────────────────
// Sent silently the first time the pilot opens the GPS picker: every region and the airfields in
// each (state.js gpsDirectory). It goes once, on request, rather than in the 2 s flight_ctx push,
// because it is a few KB that only changes when the world does. A craft that needs a runway isn't
// offered the helipads, as `nav` doesn't offer them; with no aircraft, everything is listed.
async function cmdFlightGps(args, raw, player) {
  const live = player.aircraftId ? liveAircraft.get(player.aircraftId) : null;
  const vtol = live ? craftIsVtol(live) : true;
  const regions = gpsDirectory().map(g => ({ ...g, fields: vtol ? g.fields : g.fields.filter(f => !f.pad) }));
  sendToPlayer(player.id, { type: 'flight_gps', regions });
  return { type: 'noop' };
}

// ── flight / status — a text readout of the aircraft you're aboard ─────────────
async function cmdFlightStatus(args, raw, player) {
  const live = player.aircraftId ? liveAircraft.get(player.aircraftId) : null;
  if (!live) return { type: 'emote', message: "You're not aboard an aircraft." };
  const a = live.row, eff = effStats(live), deg = toDeg(a.heading);
  const loc = a.airborne ? (surfaceAt(a.grid_x, a.grid_y)?.name || 'open air') : (getZone(a.parked_zone_id)?.name || 'unknown');
  const cap = Math.round(eff.fuelCap) || 1, fuel = Math.round(a.fuel);
  const lines = [
    `<span class="text-cyan">${live.type.name} "${a.name || live.type.name}": ${player.seat === 'passenger' ? 'PASSENGER' : a.airborne ? 'AIRBORNE' : 'on the ground'}</span>`,
    `Position: <b>${loc}</b> (${a.grid_x}, ${a.grid_y})` + (a.airborne ? ` · ALT ${BAND_LABEL[a.altitude_band] || a.altitude_band} · HDG <b>${String(deg).padStart(3, '0')}°</b> ${degToCardinal(deg).toUpperCase()} · ${Math.round(eff.cruise * (a.throttle / 100) * 84)}kt` : ''),
    `Fuel: <b>${fuel}/${fmtFuel(live.type.fuel_type, cap)}</b> (${Math.round(fuel / cap * 100)}% ${fuelName(live.type.fuel_type)}${a.airborne ? `, burning ${Math.round(burnPerHour(a, eff))} ${fuelUnit(live.type.fuel_type)} an hour` : ''}) · Hull: <b>${Math.round((1 - a.damage) * 100)}%</b> · Throttle: ${a.throttle}%`,
  ];
  if (eff.cargo) lines.push(`Cargo: ${eff.cargo}/${eff.maxTOW}kg${eff.overweight ? ' <span class="text-red">⚠ OVERWEIGHT</span>' : ''}`);
  if (live.type.hardpoints) {
    const salvo = (live.type.data && live.type.data.salvo) || 0;
    const wpn = salvo > 1 ? `${live.type.hardpoints} rails · ${salvo}-missile swarm` : `${live.type.hardpoints} hardpoints`;
    lines.push(`Weapons: <b>${a.weapons_hot ? 'ARMED' : 'safe'}</b> (${wpn})`);
  }
  return { type: 'output', message: lines.join('\n') };
}

// Room examine of a parked aircraft. Flight shadows `examine` (owned by interactions)
// and `look` (owned by gametable); on anything that ISN'T naming a craft on the ramp
// here we DELEGATE to that prior owner (never just return undefined — that would skip
// them and drop straight to the engine, killing `examine surroundings` / the poker
// table view). The description reads the livery live, so it reflects a repaint at once.
// The parked craft on this field named by the args (or any, for a generic word) — the
// full row + type fields the examine-menu / refuel-by-name both read.
async function matchCraftHere(args, player) {
  const arg = args.join(' ').toLowerCase().trim();
  if (!arg) return null;
  const field = fieldFor(player);
  if (!field) return null;
  const { rows } = await query(
    `SELECT a.id, a.name, a.owner_id, a.rental, a.custom_data, a.fuel,
            t.name tname, t.class, t.hardpoints, t.fuel_capacity, t.fuel_type, t.cargo_capacity, t.seats
       FROM aircraft a JOIN aircraft_types t ON t.id=a.type_id
      WHERE a.parked_zone_id=$1 AND a.is_wreck=0 AND (a.custom_data->>'charter') IS DISTINCT FROM 'true'`,
    [field.id]);
  const generic = ['aircraft', 'plane', 'craft', 'jet', 'chopper', 'heli'].includes(arg);
  return rows.find(r => generic || (r.name || '').toLowerCase().includes(arg) || (r.tname || '').toLowerCase().includes(arg)) || null;
}

// One cargo slot ≈ this many kg of hold — turns each craft's kg capacity into a
// per-plane number of slots for the examine-menu cargo readout.
const CARGO_SLOT_KG = 60;
// The click-menu appended under a parked craft's examine: embark for anyone; refuel +
// maintenance for the owner; and a cargo readout drawn as one pip per slot the plane has.
function craftActionMenu(m, player) {
  const owned = m.owner_id === player.id;
  const nm = m.name || m.tname;
  const links = [`<span class="action-link" data-action="cmd" data-cmd="embark ${nm}">embark</span>`];
  if (owned) {
    const cap = Math.round(m.fuel_capacity || 1), pct = Math.max(0, Math.round((m.fuel || 0) / cap * 100));
    links.push(`<span class="action-link" data-action="cmd" data-cmd="refuel ${nm}">refuel</span> <span class="text-dim">(${pct}% ${fuelName(m.fuel_type)})</span>`);
    links.push(`<span class="action-link" data-action="cmd" data-cmd="hangar" title="hangar bay: maintenance">maintenance</span>`);
  }
  let out = `\n<span class="furniture-label">Actions:</span> ${links.join('   ·   ')}`;
  const capKg = m.cargo_capacity || 0;
  if (capKg > 0) {
    const slots = Math.max(1, Math.round(capKg / CARGO_SLOT_KG));
    const loadKg = Math.max(0, Math.round(m.custom_data?.cargoWeight || 0));
    const filled = Math.min(slots, Math.round(loadKg / CARGO_SLOT_KG));
    const pips = '▮'.repeat(filled) + '▯'.repeat(Math.max(0, slots - filled));
    out += `\n<span class="furniture-label">Cargo:</span> <span class="text-cyan">${pips}</span> <span class="text-dim">${loadKg}/${capKg}kg · ${slots} slot${slots > 1 ? 's' : ''}</span>`;
  } else {
    out += `\n<span class="furniture-label">Cargo:</span> <span class="text-dim">no hold · ${m.seats} seat${m.seats > 1 ? 's' : ''}</span>`;
  }
  return out;
}
async function cmdExamineCraft(args, raw, player, broadcast) {
  const m = await matchCraftHere(args, player);
  if (m) return { type: 'examine', message: describeExterior(m.custom_data?.livery, m.tname, m.name, aircraftLiveryModel(m.class, m.hardpoints)) + craftActionMenu(m, player) };
  return interactionsCommands.examine(args, raw, player, broadcast);   // prior owner → engine
}
async function cmdLookCraft(args, raw, player, broadcast) {
  if (player.skydive) { const down = lookDown(player); if (down) return down; }
  const m = await matchCraftHere(args, player);
  if (m) return { type: 'examine', message: describeExterior(m.custom_data?.livery, m.tname, m.name, aircraftLiveryModel(m.class, m.hardpoints)) + craftActionMenu(m, player) };
  return gametableCommands.look(args, raw, player, broadcast);         // prior owner → engine
}

// ── DEADHEAD — the Leviathan crew-dispatch Tablet app ─────────────────────────
// A portable NAV console + status board for a walkable flying base: see where she is,
// chart the crew's course on a map, hand off / take the controls. Registered on the Tablet
// OS registry (kept HERE so all the flight state + verbs stay in the flight plugin).
const _stripTags = (s) => String(s || '').replace(/<[^>]+>/g, '');
// The player's Leviathan "live in the world": the one they're ABOARD, else a live instance
// they OWN. Drives both the app's visibility gate and its (remote) status when off the base.
function ownLeviathan(player) {
  const mine = player.aircraftId ? liveAircraft.get(player.aircraftId) : null;
  if (mine && isWalkableCabin(mine)) return { live: mine, aboard: true };
  for (const live of liveAircraft.values()) if (isWalkableCabin(live) && live.row.owner_id === player.id) return { live, aboard: false };
  return { live: null, aboard: false };
}
// Dispatch an owned base with NO ONE at the controls — the crew fly her (a "charter" of your own
// aircraft). Takes off if she's parked, or redirects one already flying. Occupants (if any) ride along.
function crewDispatch(live, order) {
  if (!live.row.airborne) {   // parked → the crew spin her up and go
    live.row.airborne = 1; live.row.altitude_band = 'low'; live.row.parked_zone_id = null;
    live.row.throttle = 75; live.row.engine_on = 1;
    unindexAircraft(live.row.id);
    live.fx = live.row.grid_x || 0; live.fy = live.row.grid_y || 0;
    delete live._contHdg; delete live._contPitch; live._contAlt = 0;   // climb from the deck
    chaseCont(live);
    toOccupants(live, '<span class="text-cyan">The crew spin her up and roll. Wheels up.</span>');
  }
  live.crew = order.loiter
    ? { mode: 'loiter', phase: 'ingress', loiterX: order.tx, loiterY: order.ty, name: `${order.tx},${order.ty}`, tx: order.tx, ty: order.ty, theta: 0 }
    : { mode: 'field', destZone: order.destZone, destName: order.destName, tx: order.tx, ty: order.ty };
}
function remoteDispatchField(live, arg) {
  const a = String(arg || '').toLowerCase(), fields = listAirfields({ needsRunway: !craftIsVtol(live) });
  const dest = fields.find(f => f.id.toLowerCase() === a || f.name.toLowerCase() === a)
    || fields.find(f => f.name.toLowerCase().includes(a) || f.id.toLowerCase().includes(a));
  if (!dest) return false;
  live.navDest = { destZone: dest.id, destName: dest.name, tx: dest.gx, ty: dest.gy };
  crewDispatch(live, { destZone: dest.id, destName: dest.name, tx: dest.gx, ty: dest.gy });
  return true;
}
function remoteDispatchLoiter(live, tx, ty) {
  live.navDest = { loiter: true, tx, ty, name: `${tx},${ty}` };
  crewDispatch(live, { loiter: true, tx, ty });
}
function buildDeadhead(player) {
  const { live, aboard } = ownLeviathan(player);
  if (!live) return { view: 'deadhead', deadhead: { none: true } };
  const gx = live.row.grid_x || 0, gy = live.row.grid_y || 0;
  const fields = listAirfields({ needsRunway: !craftIsVtol(live) }).map(f => ({ id: f.id, name: f.name, gx: f.gx, gy: f.gy, dist: Math.max(Math.abs(f.gx - gx), Math.abs(f.gy - gy)) }));
  let status;
  if (live.crew) {
    const c = live.crew;
    if (c.mode === 'loiter') status = { state: 'crew', text:
      c.phase === 'loiter' ? `Holding: a lazy orbit over ${c.name}.`
      : c.phase === 'divert' ? `Bingo fuel: diverting to ${c.destName} to set down.`
      : `Crew inbound to hold over ${c.name}.` };
    else status = { state: 'crew', text: `The crew have her, inbound to ${c.destName}.` };
  } else if (live.row.airborne) status = { state: 'flying', text: (aboard && pilotOf(live) === player.id) ? 'You have the controls.' : 'In the air.' };
  else status = { state: 'parked', text: `Parked${getZone(live.row.parked_zone_id)?.name ? ' at ' + getZone(live.row.parked_zone_id).name : ''}.` };
  return { view: 'deadhead', deadhead: {
    // fx/fy are the FRACTIONAL position the crew autopilot advances each tick; gx/gy are that
    // rounded to a tile. The marker reads the fractional pair so she creeps across the map between
    // tiles instead of teleporting a whole tile at a time, and `hdg` lets it point where she's going.
    aboard, remote: !aboard, name: live.type.name, gx, gy, fields, status,
    fx: live.fx ?? gx, fy: live.fy ?? gy, hdg: toDeg(live.row.heading), moving: !!live.row.airborne,
    // Region rectangles for the map's zoomed-out mode. Sent every push (they're memoised server-side
    // and tiny) so the toggle is instant and client-side — no round trip to change view.
    regions: chartedRegions().map(r => ({ id: r.id, name: r.name, terrain: r.terrain,
      minX: r.minX, maxX: r.maxX, minY: r.minY, maxY: r.maxY, cx: r.cx, cy: r.cy })),
    world: worldTerrainMap(),   // coarse whole-world terrain the map paints under everything else
    charted: live.navDest ? (live.navDest.loiter
      ? { loiter: true, tx: live.navDest.tx, ty: live.navDest.ty, name: live.navDest.name }
      : { id: live.navDest.destZone, name: live.navDest.destName }) : null,
    fuel: Math.round((live.row.fuel || 0) / (effStats(live).fuelCap || live.type.fuel_capacity || 1) * 100),
    seat: player.seat === 'pilot' ? 'pilot' : 'cabin',
    atDeck: !!getZone(player.current_zone)?.flags?.flightdeck,
    airborne: !!live.row.airborne, crew: !!live.crew,
  } };
}
registerTabletApp({
  id: 'deadhead', name: 'DEADHEAD', icon: '✈', category: 'General',
  verbs: ['nav', 'courier'],
  visible(player) { return !!ownLeviathan(player).live; },   // Home tile only when you have a Leviathan live in the world
  buildScreen(player) { return buildDeadhead(player); },
  async handleAction(player, actionId, params) {
    const { live, aboard } = ownLeviathan(player);
    if (aboard) {
      // On the base → the orders run through the real verbs (gate + narrate as usual).
      if (actionId === 'chart' && params) await cmdNav([params], `nav ${params}`, player);
      else if (actionId === 'loiter' && params) { const [gx, gy] = params.split(/\s+/); await cmdNav(['loiter', gx, gy], `nav loiter ${gx} ${gy}`, player); }
      else if (actionId === 'circlehere') { const r = await cmdCircle([], 'circle', player); return { ...buildDeadhead(player), notice: _stripTags(r?.message) }; }
      // DEPART — launch the crew to the charted course from a PARKED base. Without this, charting
      // from aboard set a destination and then nothing could act on it: the map tap dispatches when
      // you're remote but only charts when you're in her cabin, so the obvious flow (tap a field,
      // then look for the go button) dead-ended. Routed through the ordinary verbs so the fuel /
      // helipad / you-have-the-controls gates all apply exactly as if you'd typed it.
      else if (actionId === 'depart') {
        const nd = live?.navDest;
        let r;
        if (!nd) r = { message: 'Chart a course first: tap a field, or anywhere to hold.' };
        else if (nd.loiter) r = await cmdCircle([String(nd.tx), String(nd.ty)], `circle ${nd.tx} ${nd.ty}`, player);
        else r = await cmdLandAt([nd.destZone], `landat ${nd.destZone}`, player);
        return { ...buildDeadhead(player), notice: _stripTags(r?.message) };
      }
      else if (actionId === 'clear') await cmdNav(['clear'], 'nav clear', player);
      else if (actionId === 'take') { const r = await cmdTakeControls([], 'takecontrols', player); if (r?.type === 'noop') return { type: 'tablet_close' }; return { ...buildDeadhead(player), notice: _stripTags(r?.message) }; }
      else if (actionId === 'hand') { const r = await cmdHandoff([], 'handoff', player); return { ...buildDeadhead(player), notice: _stripTags(r?.message) }; }
      return buildDeadhead(player);
    }
    if (live) {
      // Remote: dispatch the owned base by crew — she takes off if parked and flies there herself.
      let note;
      if (actionId === 'chart' && params) note = remoteDispatchField(live, params) ? 'Dispatched: the crew are taking her there.' : 'No airfield by that name.';
      else if (actionId === 'loiter' && params) { const [x, y] = params.split(/\s+/); remoteDispatchLoiter(live, +x, +y); note = 'Dispatched: the crew are holding that spot.'; }
      else if (actionId === 'circlehere') { remoteDispatchLoiter(live, live.row.grid_x || 0, live.row.grid_y || 0); note = 'The crew hold a lazy orbit.'; }
      return { ...buildDeadhead(player), notice: note };
    }
    return buildDeadhead(player);
  },
});

// ── deadhead — dispatch your flying base while you are NOT aboard ────────────
// Aboard, everything routes to real verbs (`nav`, `circle`, `landat`,
// `takecontrols`, `handoff`). REMOTE was the gap: `remoteDispatchField` and
// `remoteDispatchLoiter` were reachable only from the DEADHEAD tablet app, so a
// player who didn't use the tablet could own a Leviathan and never send for her.
async function cmdDeadhead(args, raw, player) {
  const { live, aboard } = ownLeviathan(player);
  if (!live) return { type: 'error', message: 'You have no flying base out there.' };

  const sub = (args[0] || '').toLowerCase();
  const rest = args.slice(1).join(' ').trim();

  // Aboard, this verb has nothing of its own to say — the real controls are the
  // real verbs, and quietly duplicating them here would give two ways to fly with
  // one of them subtly behind.
  if (aboard) {
    return {
      type: 'output',
      message: "You're aboard her. Fly her yourself: "
        + '<span class="action-link" data-action="cmd" data-cmd="takecontrols">takecontrols</span> · '
        + '<span class="action-link" data-action="cmd" data-cmd="nav">nav</span> · '
        + '<span class="action-link" data-action="cmd" data-cmd="landat">landat</span>',
    };
  }

  const where = `${live.row.grid_x || 0},${live.row.grid_y || 0}`;
  if (!sub) {
    const state = live.row.airborne ? (live.crew ? 'under way with the crew' : 'aloft') : 'parked';
    return {
      type: 'output',
      message: `<span class="text-cyan">${live.type?.name || 'Your base'}</span> <span class="text-dim">· ${state} at ${where}</span>\n`
        + '<span class="text-dim">deadhead to &lt;airfield&gt; · deadhead hold &lt;x&gt; &lt;y&gt; · deadhead here</span>',
    };
  }

  if (sub === 'to' || sub === 'chart') {
    if (!rest) return { type: 'error', message: 'Send her where? "deadhead to <airfield>".' };
    return remoteDispatchField(live, rest)
      ? { type: 'output', message: `<span class="msg-system">Dispatched: the crew are taking her to ${rest}.</span>` }
      : { type: 'error', message: `No airfield by that name${craftIsVtol(live) ? '' : ' with a runway she can use'}.` };
  }

  if (sub === 'hold' || sub === 'loiter') {
    const [x, y] = rest.split(/\s+/).map(Number);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return { type: 'error', message: 'Hold where? "deadhead hold <x> <y>".' };
    remoteDispatchLoiter(live, x, y);
    return { type: 'output', message: `<span class="msg-system">Dispatched: the crew are holding ${x},${y}.</span>` };
  }

  if (sub === 'here' || sub === 'circlehere') {
    remoteDispatchLoiter(live, live.row.grid_x || 0, live.row.grid_y || 0);
    return { type: 'output', message: '<span class="msg-system">The crew hold a lazy orbit.</span>' };
  }

  return { type: 'error', message: 'Try "deadhead to <airfield>", "deadhead hold <x> <y>", or "deadhead here".' };
}

export const commands = {
  deadhead: cmdDeadhead,
  examine: cmdExamineCraft, look: cmdLookCraft,
  embark: cmdBoard, board: cmdBoard, disembark: cmdDisembark, deplane: cmdDisembark, window: cmdWindow, testfly: cmdTestFly, taxi: cmdTaxi,
  takecontrols: cmdTakeControls, controls: cmdTakeControls, handoff: cmdHandoff, standdown: cmdHandoff, nav: cmdNav,
  circle: cmdCircle, orbit: cmdCircle, landat: cmdLandAt, divert: cmdLandAt,
  flight: cmdFlightStatus, fs: cmdFlightStatus,
  startup: cmdStartup, shutdown: cmdShutdown, throttle: cmdThrottle,
  heading: cmdHeading, climb: cmdClimb, dive: cmdDive,
  takeoff: cmdTakeoff, land: cmdLand, refuel: cmdRefuel,
  // Text-pilot verbs (textpilot.js). `turn`/`descend` are aliases onto the same
  // setpoints `heading`/`dive` already route; `level`, `flaps`, `gear` and `status`
  // have no banded-craft equivalent, so they answer only for a text pilot.
  turn: cmdTurnVerb, descend: cmdDive, level: cmdLevelVerb,
  flaps: cmdFlapsVerb, gear: cmdGearVerb, status: cmdStatusVerb,
  underglow: cmdUnderglow, flightsync: cmdFlightSync, flocksync: cmdFlockSync, flightevent: cmdFlightEvent, flightresume: cmdFlightResume, airhome: cmdAirHome,
  flightwaypoint: cmdFlightWaypoint, flightgps: cmdFlightGps,
  checkride: cmdCheckride,
  quack: cmdQuack,   // the Drake's loudspeaker
  champagne: cmdChampagne,   // the ice bucket (champagne.js)
  ...hazardCommands, ...skydiveCommands, ...drakeStoreCommands, ...acquisitionCommands, ...combatCommands, ...contractCommands, ...hangarCommands, ...scuttleCommands, ...charterCommands,
};

// A dealership's sales desk (`flags.dealer_desk`) offers Showroom, on examine and on the Room
// Stage's card. Declaration only: `showroom` is the ordinary command, which deals the counter.
export const specializedActions = [
  { verb: 'showroom', requiredFlag: 'dealer_desk', handler: null },
];

export const hooks = {
  'zone.describeRoom': describeAirfield,
  // One of yours pulled out onto a hangar's floor by the tug, for the Room Stage (server/engine/vehicle-stand.js). Sync, RAM.
  'room.vehicles': (zoneId, player) => standVehicles(zoneId, player, 'aircraft') ?? standVehicles(zoneId, player, 'aircraft_desk') ?? standVehicles(zoneId, player, 'aircraft_below') ?? standVehicles(zoneId, player, 'sdeck'),
  // Where our crewed machines are, for anything that needs to reach a vehicle at
  // a coordinate rather than a player in a zone. One consumer today — the EMP
  // pulse, which lands somewhere and takes the electronics of whatever was in
  // it — and the entry carries its own `knockOut`, so the weather plugin never
  // learns what an aircraft is. See state.js: crewedAircraft.
  'vehicle.crewed': () => crewedAircraft(),
  // Anybody falling, or under a parachute (skydive.js), for every view that draws what's moving.
  // And anything rolling on with nobody in it (vehicle-runon.js).
  'vehicle.contacts': (x, y, range) => [...diversNear(x, y, range), ...runOnsNear(x, y, range)],
  // Where a pilot or passenger is between tiles, for the aerial minimap (plugins/aerialmap). Sync, RAM.
  'map.position': (player) => {
    const live = player?.aircraftId ? liveAircraft.get(player.aircraftId) : null;
    if (!live || !live.occupants?.has(player.id)) return null;
    const x = live.fx ?? live.row.grid_x, y = live.fy ?? live.row.grid_y;
    return x == null || y == null ? null : { x, y, hdg: toDeg(live.row.heading), kind: 'air', band: live.row.altitude_band || null };   // band: streettraffic waits behind one on the ground
  },
};

// ── Dev-panel routes ────────────────────────────────────────────────────────
// GET /flight/debug — charter pilot status + flight log.
// GET /flight/aircraft — every aircraft row (owned/rental/test/charter/wreck),
//   for the dev panel's cleanup table. DELETE /flight/aircraft/:id removes one —
//   this is the ONLY way to delete an aircraft instance (test-flight conjures and
//   player buy/rent purchases otherwise just accumulate forever). Deleting one
//   that's currently airborne/occupied first detaches any rider and clears it out
//   of the live in-memory state, so it can't leave a player's aircraftId dangling.
function devOk(auth) { return auth && ['dev', 'admin', 'builder', 'designer'].includes(auth.role); }
const AIRCRAFT_KIND = (r) => {
  if (r.id.startsWith('aircraft_test_')) return 'test';
  if (r.id.startsWith('aircraft_charter_') || r.custom_data?.charter) return 'charter';
  if (r.is_wreck) return 'wreck';
  if (r.rental) return 'rental';
  return r.owner_id ? 'owned' : 'stock';
};
export const routeHandler = async (path, method, body, auth) => {
  if (!path.startsWith('/flight')) return null;
  // Every method, reads included: the aircraft list carries owner handles and
  // parked zones, and /flight/debug runs a charter dump. Only the dev panel calls these.
  if (!devOk(auth)) return { status: 403, body: { error: 'Dev access required' } };
  const parts = path.split('/').filter(Boolean);
  if (parts[1] === 'debug' && method === 'GET') return { status: 200, body: await charterDebug() };

  if (parts[1] === 'aircraft') {
    const id = parts[2];
    if (!id && method === 'GET') {
      const { rows } = await query(`
        SELECT a.id, a.name, a.type_id, t.name AS type_name, t.class,
               a.owner_id, p.handle AS owner_handle,
               a.parked_zone_id, z.name AS zone_name,
               a.is_wreck, a.rental, a.damage, a.fuel, a.custom_data
        FROM aircraft a
        LEFT JOIN aircraft_types t ON t.id = a.type_id
        LEFT JOIN players p ON p.id = a.owner_id
        LEFT JOIN zones z ON z.id = a.parked_zone_id
        ORDER BY a.id`);
      return { status: 200, body: rows.map(r => ({ ...r, kind: AIRCRAFT_KIND(r), live: liveAircraft.has(r.id) })) };
    }
    if (id && method === 'DELETE') {
      const rowCount = await deleteAircraft(id);
      return rowCount ? { status: 200, body: { ok: true } } : { status: 404, body: { error: 'No such aircraft.' } };
    }
  }
  return null;
};

export const _test = { boardGate, describeAirfield, surfaceAt, takeoffDifficulty, landDifficulty, DIRS, liveAircraft, noiseReach, isContinuous, bandFromAltitude, crewStep, crewLand, crewDivertFuel, groundStop, GROUND_STOP_SEVERITY,
  wreckClock, loanerOwners, wreckSweepDue, WRECK_TTL_MS };

console.log('[flight] Plugin loaded.');
