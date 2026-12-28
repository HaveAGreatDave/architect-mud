// Elevator plugin regression suite (harness-only, never loaded in production).
import { _test } from './index.js';
import { getZone, addPlayerToZone, removePlayerFromZone } from '../../server/engine/world.js';
import { TIMES, CAR_HOLDS, nextStop, dueAt, travelMs, restAt, carState } from './car.js';
import { _test as stage } from '../roomstage/index.js';
import { allExits } from '../../server/engine/exits.js';
import { moveEntity } from '../../server/engine/ai-behaviour.js';
import { emit } from '../../server/engine/events.js';
import { getBroadcast, setBroadcast } from '../../server/engine/messaging.js';

export default async function regress({ run, check, getPlayer }) {
  // Verb routes and self-gates: pin the player to a definitely-non-elevator zone
  // (a bogus id → getZone() is undefined → not an elevator) so `floor` reaches the
  // plugin and refuses cleanly regardless of which zone the harness happened to
  // spawn into — otherwise a real elevator car in the world makes `floor 50` ride.
  const p = getPlayer();
  const savedZone = p.current_zone;
  p.current_zone = 'zone_regress_not_an_elevator';
  const r = await run('floor 50');
  p.current_zone = savedZone;
  check('floor routes to plugin', r?.type === 'error', r?.message);
  check('floor gates on being in a car', /elevator/i.test(r?.message || ''), r?.message);

  // Directory builder: display numbers survive, sorted high→low, buttons carry the raw cmd.
  const floors = _test.floorsOf({ flags: { elevator_floors: [
    { n: 50, zone: 'z_a', label: 'Arcade' },
    { n: 54, zone: 'z_b', label: 'Executive' },
    { n: 'x', zone: 'z_bad' },        // garbled — dropped
    { n: 52, zone: 'z_c', label: 'Claims' },
  ] } });
  check('floors parsed + garbage dropped', floors.length === 3, `got ${floors.length}`);
  check('floors sorted top-first', floors[0].n === 54 && floors[2].n === 50, floors.map(f => f.n).join(','));

  const panel = _test.buildPanel(floors);
  check('panel lists floor 50+', panel.includes('floor 54') && panel.includes('floor 50'), panel);
  check('panel buttons are clickable', panel.includes('data-raw-cmd="floor 54"'), panel);
  check('idle panel has no out exit-link', !panel.includes('exit-link'), panel);

  // Parked on a floor, the panel carries a real exit-link for `out` — that markup
  // is what the client reads to light the d-pad `out` button.
  const parked = _test.buildPanel(floors, { n: 54, zone: 'z_b', label: 'Executive' });
  check('parked panel emits an out exit-link', /class="action-link exit-link"[^>]*data-target="out"/.test(parked), parked);
  check('parked panel marks the current floor', parked.includes('▶'), parked);

  // Non-elevator zone gets no panel.
  check('non-elevator has no panel', !_test.describeRoom({ flags: {}, exits: {} }), 'panel leaked into a normal room');

  // ── Input matchers: they only bite inside a car ─────────────────────────────
  // Outside an elevator, a bare number and up/down must fall through untouched.
  p.current_zone = 'zone_regress_not_an_elevator';

  const bareOut = await _test.matchBareFloor([], '44', p, () => {});
  check('bare number falls through outside a car', bareOut === undefined, `got ${bareOut?.type}`);

  const dirOut = _test.matchElevatorDir([], 'up', p, () => {});
  check('up falls through outside a car', dirOut === undefined, `got ${dirOut?.type}`);

  const outOutside = await _test.matchElevatorOut([], 'out', p, () => {});
  check('out falls through outside a car', outOutside === undefined, `got ${outOutside?.type}`);

  // Confirm the driven pipeline agrees: `up` in a non-elevator is NOT claimed by
  // the elevator redirect — it falls through to normal movement handling.
  const upDriven = await run('up');
  check('up not claimed by elevator outside a car', upDriven?.type !== 'output' || !/Enter a number/i.test(upDriven?.message || ''), upDriven?.message);

  // Inside a real car, up/down reprint the panel instead of moving (no ride).
  // The zone may not exist in a minimal harness world — self-skip if absent.
  const car = getZone('zone_solenne_elevator');
  if (_test.isElevator(car)) {
    p.current_zone = car.id;
    const dirIn = _test.matchElevatorDir([], 'up', p, () => {});
    check('up in a car reprints the panel', dirIn?.type === 'output' && /floor/i.test(dirIn.message), dirIn?.message);
    check('panel redirect never rides', !p._elevator, 'a redirect started a ride');

    // A bare number routes to the floor picker; an off-panel number is refused
    // cleanly (nothing pressed), proving the number reached cmdFloor.
    const badFloor = await _test.matchBareFloor([], '999', p, () => {});
    check('off-panel number refused, nothing pressed', badFloor?.type === 'error' && !_test.carIfAny(car.id)?.presses.size, badFloor?.message);

    // Ground floor is an implicit default: floorsOf injects Floor 1 riding to the
    // car's `out` target (the lobby), even though the content never lists it.
    const carFloors = _test.floorsOf(car);
    const ground = carFloors.find((f) => f.n === 1);
    const lobbyId = car.exits?.out;
    check('ground floor injected as Floor 1', !!ground && ground.zone === lobbyId, JSON.stringify(carFloors.map((f) => f.n)));

    // The graph stays intact for NPC pathfinding: hiding exits is display-only, so
    // the car keeps its real up/out targets.
    check('car keeps real up-exit (NPC pathing)', getZone(car.id).exits?.up?.length > 0 || typeof getZone(car.id).exits?.up === 'string', JSON.stringify(car.exits));
    check('car keeps real out-exit (NPC pathing)', !!car.exits?.out, JSON.stringify(car.exits));

    // hide_exits (display-only) suppresses the engine exit/room/building list, but
    // the floor panel (the real exit UI) still renders. Toggle it on the live zone
    // object so this holds whether or not the flag has been imported to the DB yet.
    const prevHide = car.flags.hide_exits;
    car.flags.hide_exits = true;
    const lookHidden = await run('look');
    check('hide_exits suppresses the exit list', !/(Exits|Buildings|Rooms):/.test(lookHidden?.message || ''), lookHidden?.message);
    check('floor panel survives the hide', /FLOOR SELECT/i.test(lookHidden?.message || ''), lookHidden?.message);
    car.flags.hide_exits = prevHide;

    removePlayerFromZone(p.id, car.id);
  }

  arithmetic(check);
  if (_test.isElevator(car)) await shared({ run, check, p, car, savedZone });

  p.current_zone = savedZone;
}

// ── Where the car goes next, and when its doors shut (car.js) ───────────────
function arithmetic(check) {
  const T = Date.now();
  const C = (o = {}) => ({ at: 1, moving: null, dir: 0, openedAt: T, passedAt: 0, pressedAt: 0, calls: new Map(), presses: new Map(), folk: new Set(), ...o });
  const ask = (...ns) => new Map(ns.map((n, i) => [n, { t: T + i, by: new Set() }]));
  check('nobody wants it: it goes nowhere', nextStop(C()) === null);
  check('idle, it sets off towards whoever asked first', nextStop(C({ at: 5, calls: ask(2, 14) })) === 2);
  check('it stops for whoever is on the way', nextStop(C({ dir: 1, presses: ask(14), calls: ask(5) })) === 5);
  check('it finishes going up before it comes back down', nextStop(C({ at: 6, dir: 1, presses: ask(8), calls: ask(5) })) === 8);
  check('with nobody further up it turns round', nextStop(C({ at: 8, dir: 1, calls: ask(5, 2) })) === 5);
  check('the floor it is standing at is not somewhere to go', nextStop(C({ at: 5, calls: ask(5) })) === null);
  const packed = (n) => new Set(Array.from({ length: n }, () => ({ _lift: { stage: 'ride', n: 14 } })));
  check('full, it goes by a floor where only NPCs are waiting', nextStop(C({ dir: 1, presses: ask(14), calls: ask(5), folk: packed(CAR_HOLDS) })) === 14);
  check('full, it still stops for a player', nextStop(C({ dir: 1, presses: ask(14), calls: new Map([[5, { t: T, by: new Set(['p']) }]]), folk: packed(CAR_HOLDS) })) === 5);
  check('with room for one more it stops for an NPC', nextStop(C({ dir: 1, presses: ask(14), calls: ask(5), folk: packed(CAR_HOLDS - 1) })) === 5);
  check('unwanted, the doors stand open a while', dueAt(C()) === T + TIMES.idle);
  check('wanted elsewhere, they shut soon after the last person through', dueAt(C({ passedAt: T + 100, calls: ask(5) })) === T + 100 + TIMES.step);
  check('a player it came for gets the full dwell', dueAt(C({ calls: ask(5) }), { expected: true }) === T + TIMES.dwell);
  check('nobody holds them past the limit', dueAt(C({ passedAt: T + 60_000, calls: ask(5) })) === T + TIMES.hold);
  check('a player still choosing goes before a call', dueAt(C({ calls: ask(5) }), { choosing: T }) === T + TIMES.pick);
  check('coming empty to a call is never under three seconds, and a ride keeps its own time', travelMs(2, 1, true) === 3000 && travelMs(2, 1) === 1600 && travelMs(60, 1, true) === 5000);
  check('but not before somebody aboard who has pressed', dueAt(C({ presses: ask(5) }), { choosing: T }) === T + TIMES.step);
}

// ── One car, shared: calling it, waiting, riding it with somebody ───────────
async function shared({ run, check, p, car, savedZone }) {
  const lobby = car.exits?.out, stops = _test.floorsOf(car).filter((f) => f.n !== 1 && allExits(car).some((e) => e.target === f.zone)).sort((a, b) => a.n - b.n);
  if (!lobby || stops.length < 3) return;
  const [low, mid, high] = [stops[0], stops[1], stops.at(-1)];
  const times = { ...TIMES }, savedBc = getBroadcast(), sent = [], said = [], bots = [];
  // a hundredth of the real waits, and a ride in a fiftieth
  for (const k of Object.keys(TIMES)) TIMES[k] = k === 'ride' ? 0.02 : Math.max(4, TIMES[k] / 100);
  setBroadcast((zone, m, _ex, to) => { if (to === p.id) sent.push(m); else if (zone && m?.message) said.push({ zone, message: m.message }); });
  const until = async (fn, ms = 4000) => { const t = Date.now(); while (Date.now() - t < ms) { if (fn()) return true; await new Promise((r) => setTimeout(r, 4)); } return !!fn(); };
  const put = (id) => { removePlayerFromZone(p.id, p.current_zone); p.current_zone = id; if (getZone(id)) addPlayerToZone(p.id, id); p._elevator = p._elevatorAt = p._liftWait = null; p._lastStepAt = 0; };
  const bot = (name, zone, ...path) => { const n = { id: 'zzz_regress_' + name.toLowerCase(), name, zone_id: zone, _ai: { patrolPath: path, patrolTarget: path.at(-1) } }; getZone(zone).npcs.add(n.id); bots.push(n); return n; };
  const walk = (n) => moveEntity(n, n._ai.patrolPath.shift(), getBroadcast(), () => {});
  const at = (z) => `${z} (car ${JSON.stringify(_test.carIfAny(car.id) && { at: _test.carIfAny(car.id).at, moving: _test.carIfAny(car.id).moving?.to })})`;
  const ground = { n: 1, zone: lobby };
  // the car stood at a floor with its doors shut (or `open`), nobody having asked for it
  const stand = (f, open = false) => { _test.reset(car.id); return Object.assign(_test.carOf(car.id), { at: f.n, zone: f.zone, open, openedAt: Date.now() }); };
  const lit = (z) => carState(car.id).lit.includes(z);
  try {
    // a car nobody has asked for is upstairs, so there's one to wait for coming in off the street
    _test.reset(car.id); put(lobby);
    check('a car left alone is never waiting at the lobby', Array.from({ length: 60 }, (_, i) => restAt(car.id, i * 600_000)).every((f) => f && f.n !== 1 && getZone(f.zone)));
    check('and is left on different floors at different times', new Set(Array.from({ length: 60 }, (_, i) => restAt(car.id, i * 600_000).n)).size > 5);
    check('with its doors shut and nothing lit', !carState(car.id).open && !lit(lobby) && carState(car.id).at === restAt(car.id).n);

    // the call button, from the lobby
    check('a landing\'s room text has a button to press', /data-raw-cmd="call lift"/.test(_test.describeRoom(getZone(lobby)) || ''), _test.describeRoom(getZone(lobby)));
    sent.length = 0;
    const rung = await run('press the call button');
    check('pressing it lights it and says where the car is', rung?.type === 'output' && /You press the button and it lights up\. The elevator is on Floor/.test(rung.message) && lit(lobby), rung?.message);
    check('and tells the client so, with the doors still shut', sent.some((m) => m.type === 'lift_state' && m.lit?.includes(lobby) && !m.open) && sent.some((m) => m.type === 'audio_sfx' && m.def.id === 'sfx_elevator_button'), JSON.stringify(sent.map((m) => m.type)));
    const again = await run('press button');
    check('pressing it again only says it\'s lit', /already lit/.test(again?.message || '') && _test.carIfAny(car.id).calls.size === 1, again?.message);
    check('the doors stay shut till it gets here', !_test.carIfAny(car.id).open && !sent.some((m) => m.type === 'lift_state' && m.open));
    check('it comes, the doors open and the light goes out', await until(() => _test.carIfAny(car.id)?.open) && _test.carIfAny(car.id).at === 1 && !lit(lobby) && p.current_zone === lobby, at(p.current_zone));
    check('with the chime at the landing', sent.some((m) => m.type === 'audio_sfx' && m.def.id === 'sfx_elevator_chime'));

    // here already, behind shut doors: a beat between the button and the doors
    stand(mid); put(mid.zone); sent.length = 0;
    const near = await run('press the elevator button');
    check('a car that\'s already here still takes a moment to open', /It's already here/.test(near?.message || '') && !_test.carIfAny(car.id).open && lit(mid.zone), near?.message);
    check('and then does', await until(() => _test.carIfAny(car.id)?.open) && !_test.carIfAny(car.id).moving && !lit(mid.zone), at(p.current_zone));
    stand(mid); put(mid.zone);
    await run('in');
    check('in at shut doors waits for them, and steps in when they open', p.current_zone === mid.zone && await until(() => p.current_zone === car.id), at(p.current_zone));
    put(savedZone);
    check('press button away from a lift is not the lift\'s', _test.matchButton([], 'press button', p) === undefined);

    // the car's at the lobby and you're upstairs: `in` is a button and a wait, not a step
    stand(ground); put(mid.zone); sent.length = 0;
    const asked = await run('in');
    check('in presses the button when the car is on another floor', asked == null && p.current_zone === mid.zone && sent.some((m) => m.type === 'elevator_wait' && m.car === car.id), `${asked?.type} ${at(p.current_zone)}`);
    check('and says where the car is', sent.some((m) => /You press the button\. The elevator is down in the lobby/.test(m.message || '')), sent.map((m) => m.message).filter(Boolean).join(' | '));
    check('the client is told the car is coming', sent.some((m) => m.type === 'lift_state' && m.car === car.id && m.to === mid.n && m.toZone === mid.zone && !m.open), JSON.stringify(sent.filter((m) => m.type === 'lift_state')));
    check('when it comes you step in', await until(() => p.current_zone === car.id), at(p.current_zone));
    check('with its doors open on the floor you got in at', _test.doorsOpenAt(car)?.zone === mid.zone && p._elevatorAt?.zone === mid.zone && /data-target="out"/.test(_test.describeRoom(car) || ''), JSON.stringify(_test.doorsOpenAt(car)));

    // pressing the floor you're at
    sent.length = 0;
    const already = await _test.matchBareFloor([], String(mid.n), p, () => {});
    check("pressing your own floor isn't an error, and signals the open doors", already?.type === 'output' && sent.some((m) => m.type === 'elevator_doors' && m.zone === mid.zone && m.floor === mid.n), already?.message);
    check('pressing your own floor starts no ride', !_test.carIfAny(car.id).moving && !_test.carIfAny(car.id).presses.size);

    // a ride
    sent.length = 0;
    const pressed = await run(`floor ${high.n}`);
    check('a floor is a press', pressed?.type === 'output' && /You press/.test(pressed.message), pressed?.message);
    check('the car sets off with you in it', await until(() => sent.some((m) => m.type === 'elevator_ride' && m.from === mid.n && m.to === high.n && m.zone === high.zone)) && p._elevator?.floor.zone === high.zone, JSON.stringify(sent.map((m) => m.type)));
    const midRide = await run('out');
    check('out refused while the car is moving', midRide?.type === 'error' && p.current_zone === car.id, midRide?.message);
    check('it settles with you still in it', await until(() => sent.some((m) => m.type === 'elevator_doors' && m.zone === high.zone)) && p.current_zone === car.id && !p._elevator && p._elevatorAt?.n === high.n, at(p.current_zone));
    const stepped = await run('out');
    check('out steps onto that floor', p.current_zone === high.zone, at(p.current_zone));
    check('stepping out reads as a lift, not stairs', /You head out to/i.test(stepped?.narration || '') && !/head up to/i.test(stepped?.narration || ''), stepped?.narration);

    // with nobody in the building an NPC hops through as it always did, and the car keeps no state
    _test.reset(car.id); put(savedZone);
    const alone = bot('Alone', mid.zone, car.id, high.zone);
    check('unwatched, an NPC steps straight into the car', walk(alone) && alone.zone_id === car.id && !alone._heldBy && !_test.carIfAny(car.id), alone.zone_id);
    check('and straight out on its own floor', walk(alone) && alone.zone_id === high.zone && !_test.carIfAny(car.id), alone.zone_id);

    // somebody's home: they call it, wait, ride and get out
    put(lobby); said.length = 0;
    const rider = bot('Liftbot', mid.zone, car.id, high.zone, 'zone_somewhere_on');
    check('watched, an NPC calls the car and its step is taken on', walk(rider) === true && rider.zone_id === mid.zone && rider._heldBy === 'elevator', `${rider.zone_id} ${rider._heldBy}`);
    check('asked again while it waits, it is still on its way', moveEntity(rider, car.id, getBroadcast(), () => {}) === true && rider.zone_id === mid.zone);
    check('the 3D room stands it at the button first', _test.liftStage(rider, mid.zone)?.press === true && !lit(mid.zone), JSON.stringify(_test.liftStage(rider, mid.zone)));
    check('it lights when they press it, and they stand back to wait', await until(() => lit(mid.zone)) && await until(() => rider.zone_id !== mid.zone || _test.liftStage(rider, mid.zone)?.i === 0), JSON.stringify(_test.liftStage(rider, mid.zone)));
    check('it gets in when the doors open', await until(() => rider.zone_id === car.id), at(rider.zone_id));
    check('and out at its own floor', await until(() => rider.zone_id === high.zone && !rider._heldBy), at(rider.zone_id));
    check('with the rest of its route in front of it', rider._ai.patrolPath.join() === 'zone_somewhere_on', JSON.stringify(rider._ai.patrolPath));
    const lines = said.map((m) => m.message).join(' | ');
    check('NPC boarding reads as the elevator', /steps into the (elevator|car)/i.test(lines) && /presses the button for the elevator/.test(lines), lines);
    check('NPC exit reads as the elevator', /elevator chimes|steps out of the elevator/i.test(lines), lines);
    check('no "stairs" wording on elevator moves', !/the stairs/i.test(lines), lines);

    // a walker counting along its own path says what comes after the car
    const counted = bot('Counted', mid.zone);
    counted._ai.patrolPath = [];
    check('a walker off the route graph is taken where it says it is going', moveEntity(counted, car.id, getBroadcast(), () => {}, { then: low.zone }) === true && await until(() => counted.zone_id === low.zone && !counted._heldBy), at(counted.zone_id));

    // both aboard: it stops for each
    stand(ground, true); put(lobby); p._lastStepAt = 0;
    await run('in');
    check('at the lobby with the doors open, in is a step', p.current_zone === car.id, at(p.current_zone));
    const mate = bot('Mate', lobby, car.id, mid.zone);
    check('somebody else gets in beside you', walk(mate) && mate.zone_id === car.id && mate._heldBy === 'elevator', mate.zone_id);
    sent.length = 0;
    await run(`floor ${high.n}`);
    check('it stops at their floor on the way to yours', await until(() => mate.zone_id === mid.zone && !mate._heldBy), at(mate.zone_id));
    check('and you are still aboard', p.current_zone === car.id && !sent.some((m) => m.type === 'elevator_doors' && m.zone === high.zone));
    check('then it takes you to yours', await until(() => sent.some((m) => m.type === 'elevator_doors' && m.zone === high.zone)), at(p.current_zone));

    // an enemy only presses the button, and is never held
    const foe = { id: 'zzz_foe', instanceId: 'zzz_regress_foe', name: 'Foe', zoneId: low.zone };
    check('an enemy is refused and never held', _test.liftStep({ entity: foe, enemy: true, from: low.zone, to: car.id, opts: {} })?.block === true && !foe._heldBy && _test.carIfAny(car.id).calls.has(low.n));

    const foeStep = { id: 'zzz_foe2', name: 'Foe', zone_id: high.zone, _combatTargetId: 'zzz_somebody' };
    _test.reset(car.id);
    check('and somebody in a fight has the step refused, and stays put', moveEntity(foeStep, car.id, getBroadcast(), () => {}) === false && foeStep.zone_id === high.zone && !foeStep._heldBy, `${foeStep.zone_id} ${foeStep._heldBy}`);

    // where they stand while they wait and while they ride (plugins/roomstage byDoorway)
    const spots = (zone, by, n) => Array.from({ length: n }, (_, i) => stage.byDoorway(zone, [], by, i));
    const apart = (ps) => ps.every((a, i) => a && ps.every((b, j) => j <= i || Math.hypot(a.at[0] - b.at[0], a.at[1] - b.at[1]) > 0.4));
    const queue = spots(mid.zone, car.id, 4), riders = spots(car.id, mid.zone, 5), presser = stage.byDoorway(mid.zone, [], car.id, 0, true);
    check('whoever\'s pressing the button stands at it, square to the wall, and nobody waiting stands in front of it', presser && presser.face.map(Math.abs).sort().join() === '0,1' && queue.every((q) => Math.hypot(q.at[0] - presser.at[0], q.at[1] - presser.at[1]) > 0.45), JSON.stringify([presser, queue]));
    check('four waiting at a landing each have a place of their own', apart(queue), JSON.stringify(queue));
    check('five riding each have a place of their own in the car', apart(riders), JSON.stringify(riders));
    // who can see in: a landing sees into the car only while it's there
    stand(ground); put(lobby);
    check('the lobby sees into a car standing there', stage.seesInto(lobby).includes(car.id) && stage.seesInto(car.id).join() === lobby);
    check('and a floor it is not at does not', !stage.seesInto(mid.zone).includes(car.id));

    // the last player out of the building with the car standing shut at the lobby: it isn't there waiting when they're back
    stand(ground); put(savedZone);
    emit('zone.entered', { actor: p, zone: savedZone, from: lobby });
    check('left alone, the car goes back to where the building has it', !_test.carIfAny(car.id) && carState(car.id).at !== 1);
    // killed on the landing: let go, and the car gets on with it
    stand(ground); put(lobby);
    const dead = bot('Deadbot', high.zone, car.id, low.zone);
    walk(dead); dead._dead = true;
    check('somebody who dies waiting is let go', await until(() => !dead._heldBy), dead._heldBy);

    // the last player leaves the building with somebody still waiting
    stand(ground); put(lobby);
    const left = bot('Leftbot', high.zone, car.id, low.zone);
    walk(left); put(savedZone);
    check('with nobody left to see it, whoever was waiting walks on by themselves', await until(() => !left._heldBy && !_test.carIfAny(car.id)) && left.zone_id === high.zone, at(left.zone_id));

    // `call lift`: the button and nothing else
    stand(high); put(mid.zone); p._lastStepAt = 0;
    const rang = await run('call lift');
    check('call lift presses the button', rang?.type === 'output' && /You press the button/.test(rang.message), rang?.message);
    check('and leaves the walking to you', await until(() => _test.carIfAny(car.id)?.open && _test.carIfAny(car.id).at === mid.n) && p.current_zone === mid.zone && !p._liftWait, at(p.current_zone));
    // it stays where it's left: nothing sends it back down
    check('unwanted, it shuts its doors and stays where it is', await until(() => !_test.carIfAny(car.id)?.open) && _test.carIfAny(car.id).at === mid.n && !_test.carIfAny(car.id).timer && !_test.carIfAny(car.id).moving, at(p.current_zone));
    put(savedZone);
    check('call lift away from one says so', (await run('call lift'))?.type === 'error');
  } finally {
    for (const n of bots) getZone(n.zone_id)?.npcs?.delete(n.id);
    _test.reset(car.id);
    Object.assign(TIMES, times);
    setBroadcast(savedBc);
    put(savedZone);
  }
}
