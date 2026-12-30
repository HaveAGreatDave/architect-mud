// column regression suite: run by tests/regress.js, never loaded in production.
//
// What it proves: the tour is this week's roads end to end, over open ground everywhere it isn't on
// one; the column is the same at the same instant after a restart, keeps its shape and never jumps;
// the hounds the client works out from the Howl's contact agree with the server's road; and the
// encounter: a hail, the toll paid and refused, the chase, a ram, coming aboard, a load lost and a
// load kept, being taken prisoner and each way out, wrecks and what's in them, and a held road's
// prices. Its own clock throughout: no tick runs in the regress and nothing here waits.
import { _test as T, commands, marketPressure, freightHazard, freightNote, columnTick, roadName } from './index.js';
import { C, place, advance, contactsNear, chasers, howl, inLine, slotOf, nearest, send } from './convoy.js';
import { buildTour, placeAt, nextStop, roadAt, HOME } from './tour.js';
import { sight, meetingOf, tollFor, shareOf, tickMeet, board, provoke, collide, forgetMeetings, isCrew, TOLL, HAIL_S, UNLOAD_S, boardedAt, _meet } from './meet.js';
import { onRespawnZone, lockUp, isHeld, hasPass, ransomFor, tickCages, CAGES, OUTSIDE, HOLD_S, _cages } from './cages.js';
import { strike, strip, struckFromAir, forgetHurt, shotAtUs, LOOT_ITEMS } from './hurt.js';
import { setDown, aboard } from './ride.js';
import { whereIs, DECK } from './where.js';
import * as L from './lines.js';
import { on, off as unhear, emit } from '../../server/engine/events.js';
import { VEHICLES, LANES, HOUNDS, HOUND_AHEAD, HOUND_REST, HOUND_SIDE, HOUND_SURGE, HOUND_WEAVE, pathPoint, makePath, nearestOn, houndsAt, mphToTiles, CRUISE_MPH } from '../../client/shared/column-route.js';
import { zoneAtTile, getZone, getZonePlayers, addPlayerToZone, removePlayerFromZone, registerTransientZone, removeTransientZone, world } from '../../server/engine/world.js';
import { getBroadcast, setBroadcast } from '../../server/engine/messaging.js';
import { rigs } from '../trucking/state.js';
import { REGIONS, COMMODITIES } from '../trucking/market.js';
import { _test as truckTest } from '../trucking/index.js';
import { roadNetwork } from '../trucking/roadnet.js';
import { damageOf } from '../trucking/damage.js';
import { TYPES } from '../../client/game/js/panels/flight-model.js';
import { query } from '../../server/models/db.js';
import { readFileSync } from 'node:fs';

export default async function regress({ check, getPlayer }) {
  // The client drops a message whose type it has no handler for, and says nothing: four of these were 'success' until
  // somebody rode the Howl and got no line for it.
  {
    const src = (f) => readFileSync(new URL(f, import.meta.url), 'utf8'), heard = new Set([...src('../../client/game/js/dispatch.js').matchAll(/^ {2}(\w+):/gm)].map((m) => m[1]));
    const said = ['index', 'meet', 'hurt', 'cages', 'ride', 'where'].flatMap((f) => [...src(`./${f}.js`).matchAll(/type: '(\w+)'[^}\n]{0,40}\bmessage\b|\btype = '(\w+)'|\b(?:msg|out)\([^\n]*, '(\w+)'\);/g)].map((m) => `${f}:${m[1] || m[2] || m[3]}`));
    const lost = said.filter((t) => !heard.has(t.split(':')[1]));
    check('column: every line it says is a kind the client shows', heard.has('output') && said.length > 5 && !lost.length, lost.join(', ') || `${said.length} found`);
  }
  const T0 = 1_800_000_000_000;

  // ── The tour ──
  const tour = buildTour();
  const pairs = new Set(tour.roads.map((r) => [r.a, r.b].sort().join('|')));
  check('column: the tour drives all six void highways', pairs.size === 6, [...pairs].join(', '));
  check('column: it goes home in the middle and at the end', tour.roads.filter((r) => r.b === HOME).length === 2 && tour.roads.at(-1)?.b === HOME);
  check('column: a tour is about an hour', tour.period > 40 * 60 && tour.period < 80 * 60, (tour.period / 60).toFixed(1) + ' min');
  const bad = new Set(), p = {};
  for (let s = 0; s < tour.path.L; s += 0.1) {
    if (roadAt(tour, s)) continue;
    for (const lane of Object.values(LANES.region)) {
      pathPoint(tour.path, s, lane, p);
      const x = Math.round(p.x), y = Math.round(p.y), f = zoneAtTile('map_world', x, y, 0)?.flags;
      if (!f || f.building_type || f.terrain === 'cliff' || f.terrain === 'water') bad.add(`${x},${y} (${f?.building_type || f?.terrain || 'no tile'})`);
    }
  }
  check('column: off the highways it only drives over open ground', bad.size === 0, [...bad].slice(0, 8).join('; '));
  // Its turn round at a city is on the open ground at the edge, a road's end at most, and never in a street.
  const streets = [], rim = new Map();
  for (const r of tour.roads) for (let s = r.s0; s < r.s1; s += 0.5) {
    pathPoint(tour.path, s, 0, p);
    const z = zoneAtTile('map_world', Math.round(p.x), Math.round(p.y), 0), f = z?.flags;
    if (!f?.region_id || f.region_id === HOME) continue;
    rim.set(r, (rim.get(r) || 0) + 0.5);
    if (f.building_type || /street|road|plaza|park/.test(f.terrain || '')) streets.push(z.id);
  }
  check('column: it never drives into a city\'s streets', !streets.length, streets.join());
  check('column: and only just onto its edge', Math.max(0, ...rim.values()) <= 13, [...rim.values()].join());
  const at = (kind) => { const m = tour.stops.find((q) => q.kind === kind); pathPoint(tour.path, m.s, 0, p); return zoneAtTile('map_world', Math.round(p.x), Math.round(p.y), 0)?.id; };
  check('column: the yard stop is the Deadleg, and the north stop is the North Gate\'s apron', at('yard') === 'zone_scw_1024_957' && at('north') === 'zone_scw_1046_967', `${at('yard')} ${at('north')}`);
  check('column: it stops outside four cities', new Set(tour.stops.filter((m) => m.kind === 'gate').map((m) => m.region)).size === 4);
  check('column: every stop has somewhere to set you down', tour.stops.every((m) => setDown(m)), tour.stops.filter((m) => !setDown(m)).map((m) => m.name).join());

  // ── The clock ──
  const a = placeAt(tour, 1234.5), b = placeAt(tour, 1234.5 + tour.period);
  check('column: a restart puts it where the clock says, tour after tour', Math.abs(a.s - b.s) < 1e-6, `${a.s} ${b.s}`);
  // One whole tour at a tick a second: nobody jumps, nobody leaves the road, everybody keeps their gap.
  place(T0, { s: 0, stop: tour.stops[0], left: 5 }, tour);
  let jump = 0, prev = null, gap = Infinity, off = 0, home = 0, stops = 0, wasStop = C.stop, secs = 0, hidden = 0;
  const hs = [], hPrev = [], span = VEHICLES.map((v) => v.ahead), stray = LANES.void.in + HOUND_SIDE + HOUND_WEAVE + 0.02;
  let hJump = 0, hOff = 0, hAhead = [Infinity, -Infinity], hLie = 0, hStates = new Set(), hWrong = 0;
  for (let t = T0; secs < 75 * 60 && home < 2; t += 1000, secs++) {
    advance(t);
    const now = [...C.vehicles.values()].map((v) => ({ id: v.id, x: v.x, y: v.y }));
    if (prev) for (let i = 0; i < now.length; i++) jump = Math.max(jump, Math.hypot(now[i].x - prev[i].x, now[i].y - prev[i].y));
    for (let i = 0; i < now.length; i++) for (let j = i + 1; j < now.length; j++) if (Math.abs(span[i] - span[j]) > 0.5) gap = Math.min(gap, Math.hypot(now[i].x - now[j].x, now[i].y - now[j].y));
    prev = now;
    if (C.stop !== wasStop) { if (C.stop) { stops++; if (C.stop.kind === 'yard') home++; } wasStop = C.stop; }
    if (secs % 3 === 0) {
      const h = howl(), c = contactsNear(h.x, h.y, 26, t).find((q) => q.id === 'column_howl');
      if (!c?.way) { hidden++; continue; }
      houndsAt(t, hs, c.way);
      for (const d of hs) {
        hStates.add(d.state);
        hOff = Math.max(hOff, nearestOn(C.tour.path, d.x, d.y).d);
        if (c.way.stop && d.state !== 'lie') hWrong++;
        // At a dead end the pack comes back past the Howl on the other side of the road, which is right.
        const turning = Math.abs(((pathPoint(C.tour.path, C.s + 2, 0, p).hdg - h.hdg) % 360 + 540) % 360 - 180) > 50;
        if (d.state === 'run' && !turning && c.way.since > 10) { const e = Math.hypot(d.x - h.x, d.y - h.y); hAhead = [Math.min(hAhead[0], e), Math.max(hAhead[1], e)]; }
        else if (d.state === 'lie') hLie = Math.max(hLie, Math.hypot(d.x - h.x, d.y - h.y));
      }
      // The same way read half a second on must be the same pack a half second further along.
      houndsAt(t + 500, hPrev, c.way);
      for (let i = 0; i < hs.length; i++) hJump = Math.max(hJump, Math.hypot(hs[i].x - hPrev[i].x, hs[i].y - hPrev[i].y));
    }
  }
  check('column: it gets round and home again', home === 2 && stops >= tour.stops.length - 1, `${home} homecomings, ${stops} stops in ${(secs / 60).toFixed(0)} min`);
  check('column: nobody jumps, corners and turnarounds included', jump < mphToTiles(CRUISE_MPH) * 1.9, jump.toFixed(2));
  check('column: nobody drives through anybody, even where it turns round and passes itself', gap > 0.25, gap.toFixed(3));
  check('column: the Howl always says what road it\'s on', hidden === 0, hidden);
  check('column: a hound never leaves the road', hOff <= stray, `${hOff.toFixed(3)} of ${stray.toFixed(3)}`);
  check('column: a hound never jumps', hJump < mphToTiles(CRUISE_MPH) * 0.5 * 2.2, hJump.toFixed(3));
  check('column: the pack runs, waits and lies down', ['run', 'walk', 'lie'].every((s) => hStates.has(s)), [...hStates].join());
  check('column: it runs in front of the plough and not into the distance', hAhead[0] > 0.6 && hAhead[1] < HOUND_AHEAD[1] + HOUND_SURGE + 0.3, hAhead.map((n) => n.toFixed(2)).join('..'));
  check('column: it lies down by the Howl at a stop', hWrong === 0 && hLie < HOUND_REST[1] + 0.3, `${hWrong} up, ${hLie.toFixed(2)} away`);
  check('column: with no way there are no hounds, so nobody sees them from forty tiles off', houndsAt(T0, []).length === 0 && HOUNDS.length >= 4 && HOUNDS.length <= 6);

  // ── The contact feed ──
  const road = tour.roads[0], midRoad = (road.s0 + road.s1) / 2;
  const onRoad = (nowMs = T0) => { place(nowMs, { s: midRoad, stop: null, left: 0 }, tour); forgetMeetings(); _meet.met.clear(); forgetHurt(); return howl(); };
  let h = onRoad();
  const near = contactsNear(h.x, h.y, 26, T0);
  check('column: all nine are published as ground contacts', near.length === 9 && near.every((c) => c.cls === 'column' && c.band === 'ground' && c.onGround && c.hullPct === 100 && c.mode === 'convoy'), near.length);
  const mesh = JSON.parse(readFileSync(new URL('../../content/vehicle_models/mesh_column.json', import.meta.url), 'utf8'));
  const known = new Set(['howl', ...Object.keys(mesh.params?.variants || {})]);
  check('column: every vehicle\'s variant is a model the class file draws', VEHICLES.every((v) => known.has(v.variant)), VEHICLES.filter((v) => !known.has(v.variant)).map((v) => v.variant).join());
  const far = contactsNear(h.x + 40, h.y + 40, 26, T0);
  check('column: from a long way off there\'s only the Howl\'s smoke', far.length === 1 && far[0].far === 1 && !far[0].way, JSON.stringify(far).slice(0, 120));
  check('column: and from across the map there\'s nothing', contactsNear(h.x + 200, h.y + 200, 26, T0).length === 0);
  check('column: the hounds are not contacts', near.every((c) => !/hound_/.test(c.id)));

  // ── What a held road does to trade ──
  const key = Object.keys(COMMODITIES).find((k) => (REGIONS[road.b]?.[k] ?? 1) < 0.9 && !((REGIONS[road.a]?.[k] ?? 1) < 0.9));
  T.setRolling(false);
  check('column: with no tick run it has no say in a price', marketPressure(road.a, key) === undefined && freightHazard(road.a, road.b) === undefined);
  T.setRolling(true);
  const others = Object.keys(REGIONS).filter((r) => r !== road.a && r !== road.b);
  check('column: what\'s made at one end of a held road is dear at the other', !key || marketPressure(road.a, key) > 1, key);
  check('column: and only there', others.every((r) => Object.keys(COMMODITIES).every((k) => marketPressure(r, k) === undefined)));
  check('column: a run down that road pays danger money, either way', freightHazard(road.a, road.b) > 1 && freightHazard(road.b, road.a) > 1 && freightHazard(road.a, others[0]) === undefined);
  check('column: the depot board says why', /column/.test(freightNote(road.a) || '') && freightNote(others[0]) === undefined);
  const roadWas = C.s;
  C.s = 0;
  check('column: at home it holds no road, and a place with no region is nobody\'s end of one', [road.a, road.b, undefined].every((r) => marketPressure(r, key) === undefined && freightNote(r) === undefined) && freightHazard(undefined, undefined) === undefined);
  C.s = roadWas;
  check('column: nor while it\'s out on one', marketPressure(undefined, key) === undefined && freightNote(undefined) === undefined);
  const day = 20000, board0 = truckTest.quotesNow(road.a, day);
  check('column: a short good still can\'t be bought and sold in one town at a profit', board0.every((q) => q.bid < q.ask) && Object.keys(COMMODITIES).every((k) => {
    const plain = (T.setRolling(false), truckTest.quotesNow(road.a, day).find((q) => q.key === k)); T.setRolling(true);
    return truckTest.quotesNow(road.a, day).find((q) => q.key === k).bid <= plain.ask;
  }));
  T.setRolling(false);

  // ── Tolls ──
  const goods = { kind: 'goods', key: 'scrap', name: 'Scrap', qty: 20, kg: 1000, unitPaid: 50 }, job = { name: 'a reefer of protein', kg: 2400, pay: 1456, to: 'x', toName: 'X' };
  check('column: the toll goes by the load, between its floor and its ceiling', tollFor('truck', null) === TOLL.min && tollFor('truck', job) === 175 && tollFor('truck', { ...job, pay: 99999 }) === TOLL.max && tollFor('foot') === TOLL.foot);
  check('column: their share comes off the goods, or off the pay', shareOf(goods).left.qty === 17 && shareOf(goods).left.kg === 850 && shareOf(job).left.pay === 1165 && shareOf({ ...goods, qty: 1 }).left === null);

  const P = getPlayer();
  if (!P) return;
  const saved = getBroadcast(), wasZone = P.current_zone, wasCredits = P.credits, wasHp = P.hp;
  const got = [], alerts = [];
  setBroadcast((zone, m, _ex, to) => {
    if (to !== P.id && zone !== P.current_zone) return;
    if (m?.type === 'column_alert') alerts.push(m); else if (m?.message) got.push(m.message);
  });
  const text = () => got.join(' | ');
  const ROOM = 'zone_test_column_road';
  h = onRoad();
  registerTransientZone({ id: ROOM, name: 'The Road', description: '', map_id: null, grid_x: Math.round(h.x), grid_y: Math.round(h.y) + 2, grid_z: 0, flags: { void_crossing: true, lawless: true }, exits: {} });
  const stand = (id) => { removePlayerFromZone(P.id, P.current_zone); P.current_zone = id; addPlayerToZone(P.id, id); };
  await query('DELETE FROM players WHERE id=$1', [P.id]).catch(() => {});
  await query('INSERT INTO players (id, username, handle, password_hash) VALUES ($1,$1,$2,$3)', [P.id, P.handle, 'x']);
  const purseOf = async (n) => { await query('UPDATE players SET credits=$2 WHERE id=$1', [P.id, n]); P.credits = n; };
  const run = async (from, secs, each) => { for (let t = from + 1000; t <= from + secs * 1000; t += 1000) { advance(t); await tickMeet(t); if (each?.(t)) return t; } return from + secs * 1000; };
  const RIG = { playerId: P.id, truckId: 't_regress_column', leg: 'corridor', instanceId: 'regress', x: h.x, y: h.y - 3, heading: 0, speed: 0, s: 0, t: 0, node: 0, chain: [], fuel: 1, zoneId: 'zone_where_it_joined',
    route: roadNetwork(tour.window).routes[0], dmg: damageOf({}), condition: 1, cd: {}, params: TYPES.hauler, type: TYPES.hauler, typeId: 'hauler', cargo: null, trailer: null };
  try {
    P.hp = P.hp_max || 100; await purseOf(5000);
    stand(ROOM);
    check('column: somebody on foot out on the highway is somebody it can stop', whereIs(P)?.open === true && whereIs(P).kind === 'foot');

    // The hail, and paying it.
    got.length = 0;
    const how = await sight(P, whereIs(P), T0);
    const e1 = meetingOf(P.id);
    if (how === 'hail') {
      check('column: a stranger is asked for the toll, by name of price', /40₵/.test(text()) && alerts.at(-1)?.state === 'hail', text().slice(0, 160));
      const t1 = await run(T0, 5);
      check('column: the column slows down beside you while it waits', C.v < mphToTiles(CRUISE_MPH) * 0.5, C.v.toFixed(3));
      const before = P.credits, r = await commands.toll(['pay'], 'toll pay', P);
      check('column: paying settles it', meetingOf(P.id).state === 'over' && meetingOf(P.id).why === 'paid' && r.type === 'output', JSON.stringify(r).slice(0, 120));
      check('column: and costs the toll', P.credits === before - TOLL.foot, `${before} ${P.credits}`);
      await run(t1, 20);
      check('column: it doesn\'t ask twice in a trip', meetingOf(P.id).why === 'paid');
    } else check('column: a meeting is a hail, a wave or a fight', ['friend', 'hostile'].includes(how), how);
    check('column: a toll nobody asked for is refused politely', /Nobody/.test((await commands.toll(['pay'], '', { id: 'nobody' })).message));

    // Refusing, and coming aboard.
    h = onRoad();
    got.length = 0;
    const e2 = _meet.begin(P.id, 'hail', whereIs(P)); Object.assign(e2, { until: T0 + HAIL_S * 1000, price: 40 });
    await commands.toll(['refuse'], 'toll refuse', P);
    check('column: refusing sends the hunters, the bike and the pole trucks', e2.state === 'chase' && chasers(P.id).length === 5 && inLine().length === 4, `${e2.state} ${chasers(P.id).length}`);
    // The verb used the wall clock; put the encounter on ours.
    Object.assign(e2, { until: T0 + 120_000, nextBoard: T0 });
    for (const v of chasers(P.id)) v.phaseAt = T0;
    let boarded = await run(T0, 40, () => e2.state === 'board');
    check('column: stand still and they get down', e2.state === 'board' && e2.raiders.length === 2, `${e2.state} ${e2.raiders.length} ${text().slice(-200)}`);
    const crew = e2.raiders.map((id) => world.enemies.get(id));
    check('column: raiders are the column\'s own crew', crew.length > 0 && crew.every(isCrew), JSON.stringify(crew[0]?.flags)?.slice(0, 120));
    check('column: and nobody else is', !isCrew({ flags: { hijacker: true } }) && !isCrew(null));
    const purse = P.credits;
    await run(boarded, UNLOAD_S + 2);
    check('column: with nothing to unload they take cash and go', e2.state === 'over' && e2.why === 'robbed' && !chasers().length && P.credits <= purse, `${e2.why} ${purse} ${P.credits}`);
    check('column: the raiders go with them', crew.every((c) => !world.enemies.has(c.instanceId)));
    await run(boarded + (UNLOAD_S + 2) * 1000, 200);
    check('column: the chasers drive back into their places', inLine().length === 9, [...C.vehicles.values()].filter((v) => v.mode !== 'convoy').map((v) => `${v.id}:${v.mode}`).join());

    // Beating them.
    h = onRoad();
    const e3 = _meet.begin(P.id, 'chase', whereIs(P)); e3.until = T0 + 120_000;
    send(C.vehicles.get('column_hunter_1'), P.id, 0, T0);
    await board(e3, P, whereIs(P), T0);
    for (const id of e3.raiders) world.enemies.get(id).hp = 0;
    await run(T0, 2);
    check('column: put them down and it\'s over', e3.state === 'over' && e3.why === 'beaten', `${e3.state} ${e3.why}`);

    // In a truck: outrunning them, being rammed, and hitting back.
    h = onRoad();
    rigs.set(P.id, RIG);
    // It comes right up to a stopped truck before it stops, and the clock waits for it.
    const far = { ...pathPoint(tour.path, C.s + 9, -0.5) };
    Object.assign(RIG, { x: far.x, y: far.y, heading: 0, speed: 0 });
    const e0 = _meet.begin(P.id, 'hail', whereIs(P)); Object.assign(e0, { until: T0 + 6000, price: 60 });
    alerts.length = 0;
    const up = await run(T0, 60, () => e0.slowed || e0.state !== 'hail'), beside = Math.hypot(howl().x - RIG.x, howl().y - RIG.y);
    check('column: the Howl comes up beside you before the line stops', e0.state === 'hail' && beside < 1.4 && up > T0 + 6000, `${e0.state} ${beside.toFixed(2)} ${(up - T0) / 1000}`);
    check('column: and you get your time to answer once it has', e0.until - up >= 14_000 && alerts.at(-1)?.state === 'hail', `${(e0.until - up) / 1000}`);
    await run(up, 6);
    check('column: it stands there and waits', C.v === 0 && Math.hypot(howl().x - RIG.x, howl().y - RIG.y) < 1.6, `${C.v}`);
    _meet.finish(e0, 'paid', null, true);
    // Passing it in your own lane, or being passed, isn't a ram. Going into it is.
    h = onRoad();
    const bump0 = (x, mph, hdg) => { howl().touch = null; return collide(P, { kind: 'truck', rig: RIG, x: howl().x + x * Math.cos(howl().hdg * Math.PI / 180), y: howl().y + x * Math.sin(howl().hdg * Math.PI / 180), hdg, mph, open: true }, T0); };
    check('column: a truck in the other lane goes by without a scratch', !bump0(-0.42, 90, howl().hdg + 180) && !bump0(0, 0, howl().hdg) && _meet.met.size === 0);
    // A truck stood in its lane isn't driven through.
    h = onRoad();
    const lane = { ...pathPoint(tour.path, C.s + 12, 0.2) };
    Object.assign(RIG, { x: lane.x, y: lane.y });
    const eL = _meet.begin(P.id, 'hail', whereIs(P)); Object.assign(eL, { until: T0 + HAIL_S * 1000, price: 60 });
    let least = 9;
    await run(T0, 30, () => { least = Math.min(least, nearest(RIG.x, RIG.y).d); return eL.state !== 'hail'; });
    check('column: it drives round a truck stood in its own lane', least > 0.3 && RIG.dmg.body === damageOf({}).body, least.toFixed(2));
    _meet.finish(eL, 'paid', null, true);
    // Dragged out, your own truck is the one standing there when you come back to it.
    await query('INSERT INTO trucks (id, type_id, owner_id, depot_zone) VALUES ($1,$2,$3,$4) ON CONFLICT (id) DO NOTHING', [RIG.truckId, 'hauler', P.id, 'somewhere_else']);
    const eD = _meet.begin(P.id, 'chase', whereIs(P));
    await board(eD, P, whereIs(P), T0);
    const { rows: [stood] } = await query('SELECT depot_zone FROM trucks WHERE id=$1', [RIG.truckId]);
    check('column: a truck they pull you out of is left in the room you\'re in', !rigs.has(P.id) && eD.state === 'board' && stood?.depot_zone === ROOM, JSON.stringify(stood));
    _meet.finish(eD, 'robbed', null, true);
    await query('DELETE FROM trucks WHERE id=$1', [RIG.truckId]);
    rigs.set(P.id, RIG);
    // While it's being unloaded the crew stay with the truck, wherever the driver's got to.
    const eB = _meet.begin(P.id, 'board', whereIs(P)); eB.spot = { ...whereIs(P), kind: 'foot' };
    check('column: a boarding is where the truck is', boardedAt(P.id)?.x === RIG.x && (_meet.finish(eB, 'robbed', null, true), boardedAt(P.id) === null));
    h = onRoad();
    Object.assign(RIG, { x: h.x, y: h.y - 3, heading: 0, speed: 0 });
    check('column: a truck out there is somebody it can stop', whereIs(P)?.kind === 'truck' && whereIs(P).open);
    const e4 = _meet.begin(P.id, 'hail', whereIs(P)); Object.assign(e4, { until: T0 + HAIL_S * 1000, price: 60 });
    const fast = (mph) => (t) => { RIG.speed = mph; RIG.y -= mphToTiles(mph); return e4.state === 'over'; };
    await run(T0, 150, fast(116));
    check('column: a fast truck gets away, bike or no bike', e4.state === 'over' && e4.why === 'lost', `${e4.state} ${e4.why}`);
    h = onRoad();
    Object.assign(RIG, { x: h.x, y: h.y - 3, speed: 0, dmg: damageOf({}) });
    const e5 = _meet.begin(P.id, 'hail', whereIs(P)); Object.assign(e5, { until: T0 + HAIL_S * 1000, price: 60 });
    await run(T0, 140, (t) => { RIG.speed = 90; RIG.y -= mphToTiles(90); return e5.rammed > 0; });
    check('column: a slow one is caught and rammed, and it shows on the truck', e5.rammed > 0 && Object.values(RIG.dmg).some((n) => typeof n === 'number' && n < 1), `${e5.state} ${e5.rammed}`);
    const hunter = C.vehicles.get('column_hunter_2');
    Object.assign(hunter, { mode: 'chase', phase: 'close', target: P.id, x: RIG.x, y: RIG.y - 0.35, hdg: 0, mph: 60 });
    const hp = hunter.hp, bump = collide(P, { ...whereIs(P), mph: 110 }, T0 + 200_000);
    check('column: a truck driven into one hurts it', bump && hunter.hp < hp && shotAtUs(P.id), JSON.stringify(bump));
    // The load goes over the side, or it doesn't.
    const cargo = { kind: 'goods', key: 'scrap', name: 'Scrap', qty: 9, kg: 90, unitPaid: 10 };
    _meet.finish(e5, 'lost', null, true);
    rigs.delete(P.id);
    h = onRoad();
    const e6 = _meet.begin(P.id, 'board', whereIs(P));
    Object.assign(e6, { zone: ROOM, until: T0 + 1000, haul: { trailerId: 'no-such-trailer', cargo, stash: null } });
    got.length = 0;
    await run(T0, 4);
    check('column: leave them to it and the load\'s gone', e6.why === 'robbed' && /Scrap/.test(text()) && e6.haul === null, text().slice(-160));

    // ── Damage ──
    h = onRoad();
    stand(ROOM);
    const bike = C.vehicles.get('column_bike');
    check('column: a hit comes off one vehicle\'s own health', strike(bike, 40, P, T0).pct === 60 && howl().hp === howl().def.hp);
    check('column: the Howl\'s plate takes some of it', (strike(howl(), 100, P, T0), Math.abs(howl().def.hp - howl().hp - 70) < 1e-6));
    got.length = 0;
    const dead = strike(bike, 500, P, T0);
    check('column: a wreck is a wreck', dead.wrecked && bike.mode === 'wreck' && contactsNear(bike.x, bike.y, 26, T0).find((c) => c.id === 'column_bike')?.mode === 'wreck');
    check('column: it stays where it stopped while the rest drive on', (() => { const x = bike.x, y = bike.y; advance(T0 + 5000); return bike.x === x && bike.y === y && howl().mph > 0; })());
    const loot = await strip(P, { x: bike.x, y: bike.y, kind: 'foot', mph: 0 });
    check('column: whoever wrecked it can strip it, once', loot.took > 0 && (await strip(P, { x: bike.x, y: bike.y, kind: 'foot', mph: 0 })).took === undefined, loot.message);
    bike.stripped.clear(); bike.did = new Set(['somebody_else']);
    check('column: nobody else can', /somebody else/.test((await strip(P, { x: bike.x, y: bike.y, kind: 'foot', mph: 0 })).message));
    const drum = C.vehicles.get('column_drum'), dh = drum.hp;
    const air = struckFromAir({ x: drum.x, y: drum.y, r: 0.6, dmg: [100, 100], player: P }, T0 + 5000);
    check('column: an aircraft\'s guns hit the nearest one under it', air?.length === 1 && drum.hp === dh - 90, JSON.stringify(air));
    check('column: and nothing with nothing under it', struckFromAir({ x: drum.x + 50, y: drum.y, r: 1, dmg: [100, 100], player: P }, T0 + 5000) === undefined);
    strike(howl(), 99999, P, T0 + 5000);
    check('column: with the Howl gone the rest run for home', C.rout && howl().mode === 'wreck' && !provoke(P, T0 + 5000));
    let mended = null;
    for (let t = T0 + 6000; t < T0 + 3600_000 && !mended; t += 1000) { advance(t); if (C.stop?.kind === 'yard') mended = t; }
    check('column: they get there, and everything\'s back on its wheels', !!mended && !C.rout && [...C.vehicles.values()].every((v) => v.mode === 'convoy' && v.hp === v.def.hp), mended);
    check('column: a rebuilt Howl keeps them in the yard a good while longer', C.stopLeft > 600, C.stopLeft);
    const { rows: items } = await query('SELECT id FROM items WHERE id = ANY($1)', [LOOT_ITEMS]);
    check('column: everything in a wreck is a real item', items.length === LOOT_ITEMS.length, LOOT_ITEMS.filter((i) => !items.some((r) => r.id === i)).join());

    // ── The Cages ──
    check('column: the Cages, the road outside and the deck are real rooms', getZone(CAGES) && getZone(OUTSIDE) && getZone(DECK), `${!!getZone(CAGES)} ${!!getZone(OUTSIDE)} ${!!getZone(DECK)}`);
    if (getZone(CAGES)) {
      check('column: an ordinary death is none of its business', (await onRespawnZone(P, { flags: {} })) === undefined);
      const o = await onRespawnZone(P, { name: 'Column Raider', flags: { column_crew: true } });
      check('column: going down to the crew wakes you in a cage, with your things', o?.zone === CAGES && o.custody === true && o.skipOutfit === true && isHeld(P) && !!o.headline);
      check('column: die in the cage and the vats have you', (await onRespawnZone(P, null)) === undefined && !isHeld(P));
      P.statuses = [...(P.statuses || []), { name: 'corroding', duration: 60, elapsed: 0 }];
      stand(CAGES); lockUp(P, T0); got.length = 0;
      check('a prisoner has the acid rain washed off them, since nobody can wash in here', !P.statuses.some((e) => e.name === 'corroding'));
      check('column: the ransom is a share of what you have, with a floor', ransomFor({ credits: 2000 }) === 300 && ransomFor({ credits: 0 }) === 50 && ransomFor({ credits: 999999 }) === 600);
      check('column: you can\'t pay what you haven\'t got', (await commands.ransom([], '', (await purseOf(0), P)))?.type === 'output' && isHeld(P));
      await commands.pry([], '', P);
      check('column: working the pin takes a while', _cages.held.get(P.id).pry > 0);
      _cages.held.get(P.id).pry = 0;
      await tickCages(T0 + (HOLD_S - 1) * 1000);
      check('column: they hold you', isHeld(P));
      await tickCages(T0 + (HOLD_S + 1) * 1000);
      check('column: and then they let you out onto the road, with a lift home in hand', !isHeld(P) && hasPass(P.id) && P.current_zone === OUTSIDE, P.current_zone);
      check('column: the words do nothing to somebody who isn\'t locked up', (await commands.plead([], '', P)) === undefined && (await commands.ransom([], '', P)) === undefined && (await commands.pry([], '', P)) === undefined);
      // Riding along on the turnkey's word.
      const north = tour.stops.find((m) => m.kind === 'north');
      place(Date.now(), { s: north.s, stop: north, left: 60 }, tour);
      const up = await commands.column(['ride'], 'column ride', P);
      check('column: his word gets you a ride', up.message === L.RIDE_UP && P.current_zone === DECK && !hasPass(P.id), up.message);
      const feet = [], foot = (m) => feet.push(m), rung = P.displayRung;
      on('roomstage.onfoot', foot); P.displayRung = 'visual';
      try {
        check('column: you get off where it stops', (await commands.column(['off'], 'column off', P)).message === L.RIDE_OFF && P.current_zone === OUTSIDE, P.current_zone);
        check('column: and you\'re stood in the 3-D street there, as out of any other vehicle', feet.length === 1 && feet[0].zone === OUTSIDE && feet[0].open === true, JSON.stringify(feet.map((m) => m.zone)));
      } finally { unhear('roomstage.onfoot', foot); emit('roomstage.onfoot', { player: P, zone: OUTSIDE, close: true }); P._onFoot = false; P.displayRung = rung; }
    }
    check('column: anybody can ask where it is', /Word is/.test((await commands.column([], 'column', P)).message));
    check('column: shoot is nobody\'s verb with nothing to shoot at', (onRoad(Date.now()), stand(OUTSIDE), await commands.shoot([], 'shoot', P)) === undefined);
    check('column: no line carries an em dash', !got.some((m) => m.includes('\u2014')) && !Object.values(await import('./lines.js')).flat(3).some((l) => typeof l === 'string' && l.includes('\u2014')));
  } finally {
    rigs.delete(P.id);
    _cages.held.delete(P.id); _cages.passes.delete(P.id);
    for (const e of _meet.met.values()) _meet.finish(e, 'gone', null, true);
    _meet.met.clear(); forgetHurt(); T.setRolling(false);
    setBroadcast(saved);
    stand(wasZone); removeTransientZone(ROOM);
    await query('DELETE FROM player_inventory WHERE player_id=$1', [P.id]).catch(() => {});
    await query('DELETE FROM players WHERE id=$1', [P.id]).catch(() => {});
    Object.assign(P, { credits: wasCredits, hp: wasHp });
    C.tour = null;
  }
}
