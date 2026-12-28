/**
 * Elevator plugin.
 *
 * A building can hoist its floors onto separate z-levels and connect them with a
 * single elevator car instead of a stairwell hub. The car is an ordinary interior
 * zone carrying two flags:
 *
 *   flags.elevator        = true
 *   flags.elevator_floors = [ { n: 54, zone: "zone_...", label: "Executive Suite" }, ... ]
 *
 * `n` is the DISPLAY floor number the panel shows and the player types (`floor 54`);
 * it is deliberately decoupled from the destination zone's real grid_z — that's how
 * a tower reads as "Floor 54" while only using a handful of actual z-levels.
 *
 * THE CAR IS ONE CAR (car.js). It stands on one floor, with one pair of doors, for
 * everybody: players and NPCs call it, wait for it, ride it together and get out where
 * each of them asked to. So:
 *
 *   - `in` from a landing steps you aboard if the doors are open there. If they aren't, `in`
 *     presses the button, and you're stepped in when they open. `call lift` only presses it.
 *   - The doors open on a landing because the car has come to it. Its button stays lit till
 *     then (carState `lit`), for everybody there, whoever pressed it.
 *   - `floor <n>` is a request on the car's list, not a private ride. It stops for
 *     anybody else on the way.
 *   - Riding does NOT move you between zones. When the car settles you are still in it,
 *     with the doors open on that floor, and `out` is the step onto it. The panel renders
 *     a real `exit-link` for the open doors, which is what lights `out` on the d-pad.
 *   - An NPC's step into or out of a car goes through the same doors (liftStep, a step
 *     gate on moveEntity): it's held (`_heldBy: 'elevator'`) until the car has done it.
 *
 * ⚠ ALL OF IT IS ONLY FOR A BUILDING WITH A PLAYER IN IT. With nobody there to see, NPCs
 * hop landing to car to floor a step a tick as they always did, and the car has no state
 * and no timers. The last player leaving puts it back that way (settle).
 *
 * A rider's `_elevator` (the ride under way) and `_elevatorAt` (the floor the doors are
 * open on) are still kept on the player, copied off the car, because plugins/roomstage and
 * plugins/freelook read them. Nothing here reads them back.
 *
 * The car still needs real up-exits to each floor for graph connectivity (NPC
 * pathfinding, the zone-connectivity validator); the content wires those.
 */
import { getZone, getMinimapData, addPlayerToZone, removePlayerFromZone, getAllLivePlayers, getLivePlayer, getZonePlayers, getZoneNpcs } from '../../server/engine/world.js';
import { exitTargets, allExits } from '../../server/engine/exits.js';
import { cmdMove } from '../../server/engine/commands/movement.js';
import { moveEntity } from '../../server/engine/ai-behaviour.js';
import { runMoveGates, registerMoveGate, registerStepGate } from '../../server/engine/movement-gates.js';
import { describeZone } from '../../server/engine/commands/describe.js';
import { emit, on } from '../../server/engine/events.js';
import { sendToPlayer, sendToZone, getBroadcast } from '../../server/engine/messaging.js';
import { registerInputMatcher } from '../../server/engine/plugins.js';
import { query } from '../../server/models/db.js';
import { GROUND_FLOOR, isElevator, floorsOf } from './floors.js';
import { TIMES, CAR_HOLDS, travelMs, carOf, carIfAny, forgetCar, allCars, wanted, nextStop, dueAt, carState, carsOnMap, restAt } from './car.js';

const sys = (s) => `<span class="msg-system">${s}</span>`;

// The arrival chime — the classic two-note elevator "bing-bong" (a descending
// major third, E5→C5), played to the rider's own socket when the doors open on
// their floor. A self-contained synth def (like the audio plugin's inline vat /
// ghost cues), so it needs no DB row: the client's `audio_sfx` handler feeds it
// straight to AudioEngine.playSfx.
const SFX_ELEVATOR_CHIME = {
  id: 'sfx_elevator_chime', name: 'sfx_elevator_chime', category: 'sfx', priority: 6,
  config: {
    duration: 1.1,
    layers: [
      // "bing" — E5, with a soft octave shimmer on top.
      { waveform: 'sine', freq: 659.25, adsr: { a: 0.004, d: 0.18, s: 0.25, r: 0.5 }, gain: 0.5 },
      { waveform: 'triangle', freq: 1318.5, adsr: { a: 0.003, d: 0.12, s: 0.1, r: 0.4 }, gain: 0.12 },
      // "bong" — C5, a beat later.
      { waveform: 'sine', freq: 523.25, delay: 0.3, adsr: { a: 0.004, d: 0.2, s: 0.3, r: 0.6 }, gain: 0.5 },
      { waveform: 'triangle', freq: 1046.5, delay: 0.3, adsr: { a: 0.003, d: 0.14, s: 0.12, r: 0.5 }, gain: 0.12 },
    ],
  },
};
// The call button: the click of it going in, the knock of the plate behind it, and the small tone it lights with.
const SFX_ELEVATOR_BUTTON = {
  id: 'sfx_elevator_button', name: 'sfx_elevator_button', category: 'sfx', priority: 5,
  config: {
    duration: 0.3,
    layers: [
      { waveform: 'noise', noiseMix: 1, filter: { type: 'bandpass', freq: 3200, q: 1.4 }, adsr: { a: 0.001, d: 0.014, s: 0, r: 0.01 }, gain: 0.32 },
      { waveform: 'sine', freq: 210, pitchBend: { to: 120, time: 0.03 }, adsr: { a: 0.001, d: 0.045, s: 0, r: 0.02 }, gain: 0.4 },
      { waveform: 'sine', freq: 988, delay: 0.02, adsr: { a: 0.006, d: 0.07, s: 0.2, r: 0.14 }, gain: 0.1 },
    ],
  },
};
const click = (player) => sendToPlayer(player.id, { type: 'audio_sfx', def: SFX_ELEVATOR_BUTTON });

// The clickable floor directory. Each button sends `floor <n>` verbatim.
//
// `at` (optional) is the floor the car is currently parked on for this rider —
// it gets a ▶ marker and, above the list, the doors-open line carrying a real
// exit-link. That link is what lights `out` on the client d-pad (render.js reads
// `.action-link.exit-link[data-target]` out of the room text), which matters here
// because the car sets `hide_exits` and so has no engine exit row of its own.
function buildPanel(floors, at = null) {
  if (!floors.length) return '';
  const lines = floors.map(
    (f) => `${at && f.n === at.n ? '<span class="accent">▶</span>' : ' '} <span class="action-link" data-raw-cmd="floor ${f.n}" data-label="floor ${f.n}">[${String(f.n).padStart(2, ' ')}]</span> ${f.label}`
  );
  const head = ['<span class="accent">▣ FLOOR SELECT</span>: say <b>floor &lt;number&gt;</b> or tap a button:'];
  if (at) {
    head.unshift(
      `<span class="accent">▣ The doors stand open on ${at.n === GROUND_FLOOR ? 'the lobby' : `Floor ${at.n}`}</span>... ` +
      `<span class="dir-tag">[Out]</span> <span class="action-link exit-link" data-action="go" data-target="out"` +
      ` data-dest="${String(at.label || '').replace(/&/g, '&amp;').replace(/"/g, '&quot;')}" title="Step out into ${String(at.label || 'the hall').replace(/"/g, '&quot;')}">${at.label || 'Out'}</span>\n`
    );
  }
  return [...head, ...lines].join('\n');
}

// What `out` opens onto right now, as a panel entry, or null while the car is between floors. A lobby reached by the
// car's own authored `out` is marked `viaExit`: stepping onto it is an ordinary move.
function doorsOpenAt(zone) {
  // (somebody in a car nobody has called yet: its row is made now, so the floor they're told is the one they step onto)
  const C = getZonePlayers(zone.id).length ? carOf(zone.id) : carIfAny(zone.id);
  if (C?.moving) return null;
  const lobbyId = exitTargets(zone, 'out')[0];
  const id = C ? C.zone : restAt(zone.id)?.zone || lobbyId, there = id && getZone(id);
  if (!there) return null;
  const f = floorsOf(zone).find((x) => x.zone === id);
  return { n: f?.n ?? GROUND_FLOOR, zone: id, label: f && id !== lobbyId ? f.label : there.name, ...(id === lobbyId ? { viaExit: true } : {}) };
}

// The car whose doors are on this landing, with its floor here: { car, floor }, or null.
function carAt(zone) {
  for (const e of allExits(zone)) {
    const car = getZone(e.target), floor = isElevator(car) && floorsOf(car).find((f) => f.zone === zone.id);
    if (floor) return { car, floor };
  }
  return null;
}

// zone.describeRoom hook: the directory in an elevator car, and the call button on a landing.
function describeRoom(zone) {
  if (isElevator(zone)) return buildPanel(floorsOf(zone), doorsOpenAt(zone));
  if (carAt(zone)) return '<span class="accent">▣ ELEVATOR</span>: <span class="action-link" data-raw-cmd="call lift" data-label="call lift">[Press the call button]</span>';
}

// "The doors are open on floor N, and N is that zone." A machine-readable twin of
// the prose the rider reads, because a ride is the one hop on a GPS route that a
// direction can't express: the car answers `up` with a shrug, so the auto-walker
// presses the button and then has to know WHEN to step out. Ignored by a human
// client that isn't auto-walking. Sent from both places the doors can come to rest
// open — the end of a ride, and pressing the button for the floor you're already on.
function signalDoorsOpen(player, floor) {
  sendToPlayer(player.id, { type: 'elevator_doors', floor: floor.n, zone: floor.zone });
}

// ── THE CAR AT WORK ─────────────────────────────────────────────────────────
// Every change to a car ends in `plan`, which looks at how it stands and sets its one timer: the next person through
// the doors, the doors shutting, the doors opening, or the ride. Nothing polls.

const floorAt = (C, n) => floorsOf(getZone(C.id)).find((f) => f.n === n) || null;
const floorName = (n) => (n === GROUND_FLOOR ? 'the lobby' : `Floor ${n}`);

// Everybody in the car's building, on its one interior map.
function inBuilding(carId) {
  const m = getZone(carId)?.map_id;
  return getAllLivePlayers().filter((p) => p.current_zone === carId || (m && getZone(p.current_zone)?.map_id === m));
}
const watched = (carId) => inBuilding(carId).length > 0;

// Where the car is and what its doors are doing, to everybody who could see either. The 3D view draws the doors, the
// dial over them and the car from this alone (client freelook-view.js liftState).
function push(C) {
  const s = carState(C.id);
  for (const p of inBuilding(C.id)) sendToPlayer(p.id, { type: 'lift_state', ...s });
  // who can see into the car, and out of it, goes by whether its doors stand open and where (plugins/roomstage)
  emit('elevator.changed', { car: C.id, zone: s.zone, open: s.open });
}

// One timer a car. A car that throws is put back to rest rather than left with people held at its doors.
function later(C, ms, fn) {
  clearTimeout(C.timer);
  C.next = fn;
  C.timer = setTimeout(() => {
    C.timer = C.next = null;
    try { fn(C); } catch (e) { console.error(`[elevator] ${C.id}: ${e.message}`); settle(C); }
  }, Math.max(0, ms));
  C.timer.unref?.();
}

function plan(C) {
  if (C.moving || carIfAny(C.id) !== C) return;         // the ride's own timer comes back here
  // (somebody already on their way through isn't put back by the next thing that happens)
  if (nextThrough(C)) return C.timer && C.next === through ? undefined : later(C, TIMES.gap, through);
  if (C.open) return later(C, dueAt(C, standing(C)) - Date.now(), shut);
  if (C.calls.has(C.at) || C.presses.has(C.at)) return C.timer && C.next === part ? undefined : later(C, TIMES.part, part);
  if (wanted(C).length) return depart(C);
  clearTimeout(C.timer); C.timer = null;                 // it stays where it was left
}

// The doors open where the car stands, for whoever asked for this floor: called to it from the landing, or picked aboard.
function openHere(C) {
  const pressed = C.presses.get(C.at), called = C.calls.get(C.at);
  C.presses.delete(C.at); C.calls.delete(C.at);
  Object.assign(C, { open: true, openedAt: Date.now(), passedAt: 0, pressedAt: 0 });
  C.here = new Set([...(pressed?.by || []), ...(called?.by || [])]);
  if (!wanted(C).length) C.dir = 0;
  for (const p of getZonePlayers(C.zone)) sendToPlayer(p.id, { type: 'audio_sfx', def: SFX_ELEVATOR_CHIME });
  return pressed;
}
function part(C) {
  openHere(C);
  sendToZone(C.zone, { type: 'zone_event', message: 'The elevator doors slide open.' });
  push(C);
  plan(C);
}

// Who the doors are being kept for (car.js dueAt), with anybody who has gone left out.
function standing(C) {
  for (const id of C.here) { const z = getLivePlayer(id)?.current_zone; if (z !== C.id && z !== C.zone) C.here.delete(id); }
  let choosing = 0;
  for (const [id, t] of C.picks) if (getLivePlayer(id)?.current_zone !== C.id) C.picks.delete(id); else choosing = Math.max(choosing, t);
  return { expected: C.here.size > 0, choosing };
}

// The doors stand open: those getting out go first, then those getting in, one at a time.
function nextThrough(C) {
  if (C.moving || !C.open) return null;
  prune(C);
  const riding = [...C.folk].filter((n) => n._lift.stage === 'ride');
  const off = riding.find((n) => n._lift.n === C.at);
  if (off) return () => stepNpc(off, C.zone);
  const p = getZonePlayers(C.zone).find((x) => x._liftWait?.car === C.id && x._liftWait.zone === C.zone);
  if (p) return () => { stepPlayer(p, C).catch((e) => console.error('[elevator] boarding:', e.message)); };
  if (riding.length >= CAR_HOLDS) return null;
  const on = [...C.folk].find((n) => n._lift.stage === 'wait' && n._lift.n === C.at);
  return on ? () => stepNpc(on, C.id) : null;
}
function through(C) {
  const go = nextThrough(C);
  if (go) { C.passedAt = Date.now(); go(); }
  plan(C);
}

// The doors have been open long enough. Off to whoever is next; with nobody wanting it they shut, unless a player's
// inside, who can always walk back out of a car that isn't going anywhere.
function shut(C) {
  if (!watched(C.id)) return settle(C);
  if (dueAt(C, standing(C)) > Date.now() + 20) return plan(C);
  if (wanted(C).length) return depart(C);
  C.dir = 0;
  if (getZonePlayers(C.id).length) return;
  C.open = false;
  push(C);
  plan(C);
}

// Seal the doors and send the car. Everybody aboard goes with it, whoever pressed what.
function depart(C) {
  const n = nextStop(C), to = floorAt(C, n);
  if (!to || !getZone(to.zone)) { C.calls.delete(n); C.presses.delete(n); return plan(C); }
  const from = C.at, ms = travelMs(from, n, !getZonePlayers(C.id).length), rising = n > from;
  prune(C);
  Object.assign(C, { open: false, dir: Math.sign(n - from), moving: { from, to: n, zone: to.zone, t0: Date.now(), ms } });
  C.here.clear();
  // whoever it had no room for wants it back
  if ([...C.folk].some((x) => x._lift.stage === 'wait' && x._lift.n === from)) C.calls.set(from, { t: Date.now(), by: new Set() });
  for (const p of getZonePlayers(C.id)) {
    p._elevator = { floor: to, carZone: C.id };
    // the view out of the window is set at the floor it's going to (plugins/roomstage), and the street view builds that
    // landing during the ride (plugins/freelook, client freelook-view.js freelookRide)
    emit('elevator.boarded', { player: p, car: C.id, zone: to.zone, n });
    sendToPlayer(p.id, { type: 'elevator_ride', car: C.id, from, to: n, zone: to.zone, ms });
    sendToPlayer(p.id, { type: 'output', message: sys(`The doors glide shut. The car ${rising ? 'rises' : 'descends'} toward <b>Floor ${n}</b>${to.label ? `: ${to.label}` : ''}…`) });
  }
  push(C);
  // two counter ticks, the floors sliding by behind the doors
  if (Math.abs(n - from) > 2) for (const frac of [0.42, 0.76]) {
    const ride = C.moving, passing = Math.round(from + (n - from) * frac);
    setTimeout(() => {
      if (C.moving === ride) for (const p of getZonePlayers(C.id)) sendToPlayer(p.id, { type: 'output', message: sys(`      ${rising ? '▲' : '▼'} ${passing}`) });
    }, Math.round(ms * frac)).unref?.();
  }
  later(C, ms, arrive);
}

// The car SETTLES: its doors open on the floor and everybody in it is still in it. Only a step out puts anybody there.
function arrive(C) {
  const m = C.moving, floor = floorAt(C, m.to);
  C.moving = null;
  if (!watched(C.id)) return settle(C);
  Object.assign(C, { at: m.to, zone: floor?.zone ?? m.zone });
  const pressed = openHere(C), aboard = getZonePlayers(C.id);
  sendToZone(C.zone, { type: 'zone_event', message: 'The elevator settles and its doors slide open.' });
  push(C);
  for (const p of aboard) settleRider(C, p, !!pressed?.by.has(p.id)).catch((e) => console.error('[elevator] arrival:', e.message));
  plan(C);
}

// One player in a car that has just stopped: the floor remembered for the views that ask (`_elevatorAt`), the chime, a
// fresh room push so the panel and the d-pad's `out` show the open doors, and the line.
async function settleRider(C, player, theirs) {
  const { at, zone } = C, target = getZone(zone), car = getZone(C.id);
  player._elevator = null;
  parkFor(player, C);
  // the Room Stage opens the car's doors on this floor (plugins/roomstage)
  emit('elevator.parked', { player, car: C.id, zone, n: at });
  // The chime the flavour text describes: an actual bing-bong as the doors open.
  sendToPlayer(player.id, { type: 'audio_sfx', def: SFX_ELEVATOR_CHIME });
  sendToPlayer(player.id, { type: 'look', message: await describeZone(car, player), zone: C.id, minimap: getMinimapData(C.id, 8, player) });
  sendToPlayer(player.id, {
    type: 'output',
    message: sys(theirs ? `▣ A soft chime. The doors part on <b>Floor ${at}</b>: ${target?.name}. Step <b>out</b> to leave the car.`
      : `▣ The car stops at <b>Floor ${at}</b>: ${target?.name}. The doors part.`),
  });
  signalDoorsOpen(player, { n: at, zone });
}
function parkFor(player, C) {
  const f = floorAt(C, C.at);
  player._elevatorAt = { n: C.at, zone: C.zone, car: C.id, label: f?.label || getZone(C.zone)?.name };
}

// Everybody's gone: whoever it had hold of goes back to their own feet, and the car is wherever `restAt` has it.
function settle(C) {
  clearTimeout(C.timer); C.timer = null;
  C.moving = null;
  for (const n of [...C.folk]) letGo(n);
  for (const p of getZonePlayers(C.id)) { p._elevator = null; p._elevatorAt = null; }
  forgetCar(C.id);
}

// Doors open where it stands (again), and kept open a while longer.
function hold(C) {
  if (C.moving) return;
  if (!C.open) { Object.assign(C, { open: true, openedAt: Date.now(), passedAt: 0, pressedAt: 0 }); push(C); }
  else C.passedAt = Date.now();
  plan(C);
}
// Somebody on a landing presses the button (`playerId` null for an NPC). With the doors open there it keeps them open.
function call(C, n, playerId = null) {
  if (!C.moving && C.at === n && C.open) { if (playerId) C.here.add(playerId); return hold(C); }
  const lit = C.calls.has(n), c = C.calls.get(n) || { t: Date.now(), by: new Set() };
  if (playerId) c.by.add(playerId);
  C.calls.set(n, c);
  if (!lit) push(C);
  plan(C);
}
// Somebody aboard wants a floor.
function press(C, n, playerId = null) {
  if (playerId) { C.picks.delete(playerId); C.pressedAt = Date.now(); }
  const p = C.presses.get(n) || { t: Date.now(), by: new Set() };
  if (playerId) p.by.add(playerId);
  C.presses.set(n, p);
  plan(C);
}

// ── NPCs AT THE DOORS ───────────────────────────────────────────────────────
// `npc._lift` is what the car has them doing: { car, stage, n, to, t }. Waiting ('wait') on floor `n` for a car that will
// take them `to`, or riding ('ride') to floor `n`. `press` while they're at the button, before they stand back to wait. While it's set they're `_heldBy: 'elevator'`, which keeps the
// behaviour tick off them, and it's this file that walks them through the doors.
const STUCK_MS = 180_000;
const stepping = new Set();       // who `stepNpc` is moving now, so the gate lets them by
const headed = new WeakMap();     // an NPC let straight on -> the floor it's going to, until `npc.moved` says it's aboard

function keep(npc, C, rec) {
  npc._lift = { car: C.id, t: Date.now(), ...rec };
  npc._heldBy = 'elevator';
  C.folk.add(npc);
}
function unhand(npc) {
  if (npc._lift) carIfAny(npc._lift.car)?.folk.delete(npc);
  npc._lift = null;
  if (npc._heldBy === 'elevator') npc._heldBy = null;
}
// Back on their own feet. Their route goes on from the room they're in now, and is worked out again if it doesn't pass
// through it.
function letGo(npc) {
  if (!npc._lift) return;
  unhand(npc);
  const ai = npc._ai;
  if (!ai) return;
  const i = ai.patrolPath?.indexOf(npc.zone_id) ?? -1;
  if (i >= 0) ai.patrolPath = ai.patrolPath.slice(i + 1); else { ai.patrolPath = []; ai.patrolTarget = null; }
}
// Dead, in a fight, taken somewhere else, or held for minutes: not the car's any more.
function prune(C) {
  const now = Date.now();
  for (const n of [...C.folk]) {
    const r = n._lift;
    if (r && r.car === C.id && n._heldBy === 'elevator' && !n._dead && !n._combatTargetId && now - r.t < STUCK_MS
      && n.zone_id === (r.stage === 'ride' ? C.id : floorAt(C, r.n)?.zone)) continue;
    C.folk.delete(n);
    letGo(n);
  }
}
function stepNpc(npc, to) {
  stepping.add(npc);
  let moved = false;
  try { moved = moveEntity(npc, to, getBroadcast() || (() => {}), query); } finally { stepping.delete(npc); }
  if (!moved) letGo(npc);
}

// The floor an NPC stepping into the car is on its way to: what its walker says comes next (`opts.then`), or the next
// room on its route.
function floorFrom(npc, carId, landing, then) {
  const stops = floorsOf(getZone(carId));
  for (const z of [then, npc._ai?.patrolPath?.[0]]) {
    const f = z && z !== landing && stops.find((x) => x.zone === z);
    if (f) return f.n;
  }
  return null;
}

// Every mob's step into or out of a car, asked by moveEntity (movement-gates.js registerStepGate). Through at once when
// the car's standing at that landing; otherwise an NPC is held until the car has come and taken it, and an enemy has
// only pressed the button.
function liftStep({ entity, enemy, from, to, opts }) {
  const inward = isElevator(getZone(to)), carId = inward ? to : from, landing = inward ? from : to;
  if (!inward && !isElevator(getZone(from))) return;
  if (stepping.has(entity)) return;
  const floor = floorsOf(getZone(carId)).find((f) => f.zone === landing);
  // following a player through the doors, or somebody else's to move: they go where they're taken
  if (!floor || entity._escorting || (entity._heldBy && entity._heldBy !== 'elevator') || !watched(carId)) { if (entity._lift) letGo(entity); return; }
  const C = carOf(carId);
  if (!C.moving && C.at === floor.n && C.open) {
    if (inward && !enemy) headed.set(entity, floorFrom(entity, carId, landing, opts?.then));
    hold(C);
    return;
  }
  if (enemy || entity._combatTargetId || entity.flags?.animal) {
    if (!entity.flags?.animal) (inward ? call : press)(C, floor.n);
    return { block: true };
  }
  // (a walker that asks again while it waits is already on its way)
  if (entity._lift?.car === carId && (inward ? entity._lift.stage === 'wait' && entity._lift.n === floor.n : entity._lift.stage === 'ride' && entity._lift.n === floor.n)) return { hold: true };
  if (inward) {
    const lit = C.calls.has(floor.n);
    keep(entity, C, { stage: 'wait', n: floor.n, to: floorFrom(entity, carId, landing, opts?.then), press: !lit });
    if (!lit) goPress(entity, C, landing);
    emit('room.peopleChanged', { zoneId: landing });
    if (lit) plan(C);
  } else {
    keep(entity, C, { stage: 'ride', n: floor.n });
    press(C, floor.n);
  }
  return { hold: true };
}
registerStepGate(liftStep, 'elevator');

// Over to the button, press it, and stand back to wait (liftStage has where they stand for each). Somebody else pressing
// it while they're on their way saves them the trouble.
function goPress(npc, C, landing) {
  const rec = npc._lift, waiting = () => npc._lift === rec && npc.zone_id === landing && carIfAny(C.id) === C;
  const back = () => { if (waiting()) { rec.press = false; emit('room.peopleChanged', { zoneId: landing }); } };
  setTimeout(() => {
    if (!waiting()) return;
    if (C.calls.has(rec.n)) return back();
    sendToZone(landing, { type: 'zone_event', message: `${npc.name} presses the button for the elevator.` });
    call(C, rec.n);
    setTimeout(back, TIMES.reach / 2).unref?.();
  }, TIMES.reach).unref?.();
}

on('npc.moved', ({ npc, from, to }) => {
  if (isElevator(getZone(to)) && !npc._escorting && watched(to)) {
    const C = carOf(to), n = npc._lift?.to ?? headed.get(npc) ?? null;
    headed.delete(npc);
    unhand(npc);                                         // (their route is as it was: the floor they want is next on it)
    C.passedAt = Date.now();
    if (n == null || C.moving) return plan(C);          // nobody knows where it's going: it picks a floor when it next takes a step
    keep(npc, C, { stage: 'ride', n });
    sendToZone(C.id, { type: 'zone_event', message: `${npc.name} presses ${n === GROUND_FLOOR ? 'the button for the lobby' : n}.` });
    return press(C, n);
  }
  if (npc._lift) letGo(npc);
  const C = isElevator(getZone(from)) ? carIfAny(from) : null;
  if (C && !C.moving) { C.passedAt = Date.now(); plan(C); }
});

// Where the 3D rooms stand them (plugins/roomstage `room.npcStage`): waiting to the side of the lift's doors and facing
// them, or in the car with their back to its walls. `by` is the room the doorway leads to and `i` the place along it.
const WAITING = ['wait', 'idleWatch', 'phoneScroll', 'idleArms', 'idleShift'];
function liftStage(npc, zoneId) {
  const r = npc._lift;
  if (r?.stage === 'wait' && npc.zone_id === zoneId) {
    if (r.press) return { by: r.car, press: true, clip: 'reach' };
    const C = carIfAny(r.car), line = C ? [...C.folk].filter((n) => n._lift?.stage === 'wait' && n._lift.n === r.n) : [npc];
    return { by: r.car, i: Math.max(0, line.indexOf(npc)), clip: WAITING[[...String(npc.id)].reduce((a, c) => a + c.charCodeAt(0), 0) % WAITING.length] };
  }
  if (!isElevator(getZone(zoneId)) || npc.sittingOn || npc.onFurniture) return undefined;
  return { by: carState(zoneId).zone, i: Math.max(0, getZoneNpcs(zoneId).findIndex((n) => n.id === npc.id)), clip: r ? 'wait' : undefined };
}

// `out` while parked on a floor — the actual step off the car. Prefers the real
// exit (so doors, gates, ambience and the room broadcasts all behave like any
// walked step); falls back to the teleport bookkeeping when the content never
// wired a direct exit from the car to that floor.
async function stepOut(player, at, broadcast) {
  const car = getZone(player.current_zone);
  const dest = getZone(at.zone);
  if (!dest) return { type: 'error', message: 'The doors grind against nothing. That floor is out of service.' };

  const dir = allExits(car).find((e) => e.target === at.zone)?.dir;
  if (dir) {
    // bypassEncumbrance for the same reason the panel does: stepping through open
    // doors isn't the walk the pacing/load laws are about.
    // narrateDir 'out': the step rides the car's shared `up` exit, but you are
    // stepping OUT of a lift, not climbing a flight of stairs.
    return await cmdMove(dir, player, broadcast, { targetZoneId: at.zone, bypassEncumbrance: true, narrateDir: 'out' });
  }

  const from = car.id;
  removePlayerFromZone(player.id, from);
  sendToZone(from, { type: 'zone_event', message: `${player.handle} steps out of the car.`, refresh: true }, player.id);
  addPlayerToZone(player.id, at.zone);
  player.current_zone = at.zone;
  player.combatTargetId = null;
  await query('UPDATE players SET current_zone=$1 WHERE id=$2', [at.zone, player.id]);
  sendToZone(at.zone, { type: 'zone_event', message: `The elevator chimes and ${player.handle} steps out onto Floor ${at.n}.`, refresh: true }, player.id);
  emit('zone.entered', { actor: player, zone: at.zone, from });

  return {
    type: 'move',
    message: await describeZone(dest, player),
    zone: at.zone,
    narration: `<span class="msg-system">▣</span> You step out onto <b>Floor ${at.n}</b>: ${dest.name}.`,
    minimap: getMinimapData(at.zone, 8, player),
  };
}

// Stepped into the car that's come for them, by the ordinary move, as they'd asked with `in`.
async function stepPlayer(player, C) {
  player._liftWait = null;
  const dir = allExits(getZone(C.zone)).find((e) => e.target === C.id)?.dir;
  if (!dir || (player.hp ?? 1) <= 0 || player.sleeping || player._dissociating) return;
  const r = await cmdMove(dir, player, getBroadcast(), { targetZoneId: C.id, bypassEncumbrance: true });
  if (r) sendToPlayer(player.id, r);
}

// Where the car is, for somebody who has just pressed the button for it.
function whereabouts(C, n) {
  const m = C.moving;
  if (!m) return C.at === n ? "It's already here." : `The elevator is ${C.at === GROUND_FLOOR ? 'down in the lobby' : `on Floor ${C.at}`}.`;
  return m.to === n ? "It's on its way." : `The elevator is moving, on its way to ${floorName(m.to)}.`;
}

// A player's step into or out of a car. In: through if its doors are open here, or the button's pressed and they're stepped
// in when they are. Out: only onto the floor it's standing at.
registerMoveGate(({ player, from, to, opts }) => {
  if (opts?.liftPanel) return;                          // cmdFloor asking the other gates about a floor it isn't at yet
  const inward = isElevator(to);
  if (!inward && !isElevator(from)) return;
  const car = inward ? to : from, landing = inward ? from.id : to.id, floor = floorsOf(car).find((f) => f.zone === landing);
  if (!floor) return;
  const C = carOf(car.id);
  if (!C.moving && C.at === floor.n && (C.open || !inward)) { hold(C); return; }
  if (!inward) return { block: true, message: C.moving ? 'The car is still moving. Wait for the doors.' : `The car's doors are open on ${floorName(C.at)}, not there.` };
  const asked = player._liftWait?.car === car.id && player._liftWait.zone === landing;
  const where = whereabouts(C, floor.n);
  player._liftWait = { car: car.id, zone: landing };
  if (!asked) click(player);
  call(C, floor.n, player.id);
  // an auto-walker on this hop waits for the car instead of deciding the way is blocked (client minimap.js)
  sendToPlayer(player.id, { type: 'elevator_wait', car: car.id, zone: landing });
  if (!asked) sendToPlayer(player.id, { type: 'output', message: sys(`You press the button. ${where} You'll step in when the doors open.`) });
  return { block: true, silent: true };
}, 'elevator');

async function cmdFloor(args, raw, player, broadcast) {
  const zone = getZone(player.current_zone);
  if (!isElevator(zone)) {
    return { type: 'error', message: "There's no elevator here. Find one and step inside first." };
  }
  const floors = floorsOf(zone);
  if (!floors.length) {
    return { type: 'error', message: 'The floor panel is dark: this elevator goes nowhere.' };
  }

  const at = doorsOpenAt(zone);
  const arg = (args[0] || '').trim();
  if (!arg) {
    return { type: 'output', message: buildPanel(floors, at) };
  }

  const n = Number(arg.replace(/[^\d-]/g, ''));
  const floor = floors.find((f) => f.n === n);
  if (!floor) {
    const valid = floors.map((f) => f.n).join(', ');
    return { type: 'error', message: `No Floor ${arg} on this panel. Try: ${valid}.` };
  }
  const C = carOf(zone.id);
  if (at && at.n === floor.n) {
    // Not an error: pressing the button for the floor you're standing at is a
    // no-op with the doors already open, and an auto-walker that plotted this hop
    // needs to hear that so it steps out instead of treating a blocked ride as a
    // wall to route around.
    C.picks.delete(player.id);
    C.here.add(player.id);
    hold(C);
    signalDoorsOpen(player, floor);
    return { type: 'output', message: sys(`The doors are already open on ${floorName(floor.n)}. Step <b>out</b>.`) };
  }
  // A ride isn't a walked step, so it would otherwise skip every law one obeys,
  // including the residents-only gate on a private amenity floor. Run the same
  // chain here, refusing at the panel rather than the doorway. (Somebody riding up
  // with a resident presses nothing, and the same gate refuses them at the doors.)
  // bypassEncumbrance marks this a system move: the pacing cadence and load
  // laws are about walking and have no business queuing an elevator ride.
  const target = getZone(floor.zone);
  if (!target) return { type: 'error', message: 'The button clicks and nothing lights. That floor is out of service.' };
  const gate = await runMoveGates({ player, from: zone, to: target, direction: 'up', door: null, opts: { bypassEncumbrance: true, liftPanel: true } });
  // Same contract as the walking path (see the note in commands/movement.js):
  // a gate's message is prose, and it renders as HTML unless it opts out.
  if (gate?.block) return gate.silent ? null : { type: 'error', message: gate.message, html: gate.html !== false };
  const m = C.moving, others = !m && C.presses.size > 0;
  press(C, floor.n, player.id);
  return { type: 'output', message: sys(`You press <b>${floor.n}</b>.${m ? (m.to === floor.n ? " The car's already on its way there." : ` The car stops at ${floorName(m.to)} first.`) : others ? ' Somebody else has a floor lit too.' : ''}`) };
}

// ── Input matchers (run before movement routing) ────────────────────────────
// Conveniences that only bite inside a car or at one's doors; anywhere else they
// return undefined so the input falls straight through to its normal handling.

// Bare number typed in a car → press that floor, exactly as `floor <n>` would
// ("enter the number only"). Outside a car, a stray number stays "unknown
// command" as before.
async function matchBareFloor(_args, raw, player, broadcast) {
  if (!isElevator(getZone(player.current_zone))) return undefined;
  const n = raw.trim();
  return cmdFloor([n], `floor ${n}`, player, broadcast);
}

// up / down inside a car don't cabin-move it: the timed ride is the ONLY way
// between floors (the real up-exits still exist for NPC pathfinding, but the
// player never rides them raw). Reprint the panel and point them at the number.
function matchElevatorDir(_args, _raw, player, _broadcast) {
  const zone = getZone(player.current_zone);
  if (!isElevator(zone)) return undefined;      // normal movement everywhere else
  const floors = floorsOf(zone);
  if (!floors.length) return undefined;
  // The panel goes out as a separate paneFallback line: a d-pad tap shouldn't
  // reprint the whole directory into the log of someone already looking at it.
  sendToPlayer(player.id, { type: 'output', paneFallback: true, message: buildPanel(floors, doorsOpenAt(zone)) });
  return { type: 'output', message: 'The car only moves to a floor you choose. Enter a number.' };
}

// `out` inside a car: the doors only open on the floor the car is at, so this
// leaves you THERE rather than on the car's authored `out` exit (the lobby).
// At the lobby it falls through to that ordinary exit.
async function matchElevatorOut(_args, _raw, player, broadcast) {
  const zone = getZone(player.current_zone);
  if (!isElevator(zone)) return undefined;
  if (carIfAny(zone.id)?.moving) return { type: 'error', message: 'The car is still moving. Wait for the doors.' };
  const at = doorsOpenAt(zone);
  // At the lobby, `out` IS the car's authored exit: fall through and let ordinary
  // movement handle it (the panel still drew the link, so the d-pad lit).
  if (!at || at.viaExit) return undefined;
  return await stepOut(player, at, broadcast);
}

// How the car stands, told again to somebody at the button, so a view that missed a change is put right by pressing it.
const say = (player, C) => sendToPlayer(player.id, { type: 'lift_state', ...carState(C.id) });

// `call lift` at its doors, or `press button`: the button, and nothing else. `in` presses it too and steps you in when the
// doors open; this is for somebody who means to walk in themselves, which is what the 3D view's button sends.
function matchCall(_args, _raw, player) {
  const zone = getZone(player.current_zone);
  if (isElevator(zone)) return { type: 'error', message: "You're in it. Pick a floor." };
  const here = zone && carAt(zone);
  if (!here) return { type: 'error', message: "There's no elevator here to call." };
  const C = carOf(here.car.id), n = here.floor.n;
  click(player);
  if (!C.moving && C.at === n && C.open) { call(C, n, player.id); say(player, C); return { type: 'output', message: sys('The elevator doors are open.') }; }
  const lit = C.calls.has(n), where = whereabouts(C, n);
  call(C, n, player.id);
  say(player, C);
  return { type: 'output', message: sys(lit ? `The button's already lit. ${where}` : `You press the button and it lights up. ${where}`) };
}
// (`press button` is only this at a lift's doors, and anywhere else it's whatever it was)
const matchButton = (args, raw, player) => { const z = getZone(player.current_zone); return z && !isElevator(z) && carAt(z) ? matchCall(args, raw, player) : undefined; };

registerInputMatcher(/^\d+$/, matchBareFloor, 'elevator');
registerInputMatcher(/^(up|down)$/i, matchElevatorDir, 'elevator');
registerInputMatcher(/^(out|exit)$/i, matchElevatorOut, 'elevator');
registerInputMatcher(/^call\s+(?:the\s+|an?\s+)?(?:lift|elevator)$/i, matchCall, 'elevator');
registerInputMatcher(/^(?:press|push)\s+(?:the\s+|a\s+)?(?:(?:call|lift|elevator)\s+){0,2}button$/i, matchButton, 'elevator');

// ── A player through the doors, by any way in or out ────────────────────────
on('zone.entered', ({ actor, zone, from }) => {
  if (!actor) return;
  const inCar = isElevator(getZone(zone));
  if (actor._liftWait && actor._liftWait.zone !== zone) actor._liftWait = null;
  if (!inCar) {
    actor._elevator = null;
    // The remembered floor only holds while they're still on it (or back in the car).
    if (actor._elevatorAt && actor._elevatorAt.zone !== zone) actor._elevatorAt = null;
  }
  if (from === zone) return;
  const left = from && isElevator(getZone(from)) ? carIfAny(from) : null;
  if (left) { left.here.delete(actor.id); left.picks.delete(actor.id); left.passedAt = Date.now(); plan(left); }
  if (!inCar) return;
  const C = carOf(zone), floors = floorsOf(getZone(zone));
  parkFor(actor, C);
  if (C.moving) actor._elevator = { floor: floorAt(C, C.moving.to), carZone: C.id };   // (put into it mid-ride by staff)
  C.here.delete(actor.id);
  C.picks.set(actor.id, Date.now());
  hold(C);
  // Boarding also SPEAKS the panel into the message log, but ONLY as a fallback for
  // a rider who can't see the room pane at all. The directory itself is drawn by the
  // describeRoom hook into the pane on every entry, and mobile starts that pane
  // collapsed (`#area-pane.mob-pane-hidden`), leaving a rider staring at a car with
  // no visible floors. So the copy is marked `paneFallback` and the client drops it
  // whenever the pane is on screen (see dispatch.js `output`); otherwise the same
  // buttons landed in the log next to the identical set already in the pane, several
  // times a ride.
  if (!from || !floors.length) return;
  sendToPlayer(actor.id, {
    type: 'output',
    paneFallback: true,
    message: `${sys('The panel lights up as the doors settle.')}\n${buildPanel(floors, doorsOpenAt(getZone(zone)))}`,
  });
});
// Logged in standing in a car: where it is now, with its doors open.
on('player.login', ({ id }) => {
  const p = getLivePlayer(id), C = p && isElevator(getZone(p.current_zone)) ? carOf(p.current_zone) : null;
  if (!C) return;
  parkFor(p, C);
  hold(C);
});
on('player.death', ({ player }) => { if (player) player._liftWait = player._elevator = null; });
// A car stood open for somebody inside it has no timer. If they drop, it's looked at again once they're out of the world.
// (and one standing shut is put back to rest, with nobody left in the building)
const leave = (C) => { if (!C.timer && !C.open && !watched(C.id)) settle(C); };
on('player.logout', () => { for (const C of allCars()) if (!C.timer) later(C, TIMES.step, C.open ? shut : leave); });
on('zone.entered', ({ zone, from }) => { if (from && getZone(from)?.map_id !== getZone(zone)?.map_id) for (const C of allCars()) leave(C); });

export const hooks = {
  'zone.describeRoom': describeRoom,
  'room.npcStage': liftStage,
  // the building's cars as they stand, with the room a 3D view opens; `lift_state` says every change after that. (Its row
  // is made now, so the floor on the dial is the one it comes from)
  'room.viewer': (zoneId) => {
    const lifts = carsOnMap(getZone(zoneId)?.map_id).map((id) => carState((watched(id) ? carOf(id) : { id }).id));
    return lifts.length ? { lifts } : undefined;
  },
};

export const commands = {
  floor: cmdFloor,
};

export const _test = {
  floorsOf, buildPanel, isElevator, describeRoom, matchBareFloor, matchElevatorDir, matchElevatorOut, matchCall, doorsOpenAt,
  TIMES, carOf, carIfAny, liftStep, liftStage, plan, carAt, matchButton, restAt,
  reset: (id) => { const C = carIfAny(id); if (C) settle(C); },
};

console.log('[elevator] Plugin loaded.');
