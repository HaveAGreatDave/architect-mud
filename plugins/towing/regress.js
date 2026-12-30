// towing regression suite, run by tests/regress.js: the clock and who stops it, a hover car, a truck and a racer towed off
// a street, the ways round the bill (boarding, selling, the yard's flatbed), and getting each one back.
import { query } from '../../server/models/db.js';
import { getZone, getAllZones } from '../../server/engine/world.js';
import { parkedIn, noteParked, noteGone, vehicleTow, isOpenTile } from '../../server/engine/vehicle-access.js';
import { indexAircraft } from '../flight/access.js';
import { sellAircraft } from '../flight/hangars.js';
import { liveAircraft } from '../flight/state.js';
import { getBroadcast, setBroadcast } from '../../server/engine/messaging.js';
import { noteRacerParked, mountRacer } from '../podracer/seat.js';
import { sweep, towFee, shipFee, TOW_AFTER_MS, WARN_AFTER_MS, NEAR_TILES, _test } from './index.js';

const CAR = 'aircraft_regress_tow_car', PLANE = 'aircraft_regress_tow_plane', TRUCK = 'truck_regress_tow', RACER = 'racer_regress_tow';
const MIN = 60_000;

export default async function regress({ run, check, getPlayer }) {
  const p = getPlayer(), savedZone = p.current_zone, savedCredits = p.credits;
  const text = (r) => String(r?.message || '');

  // the money: more for further and for dearer, never over a tenth of it
  check('fees: a dearer machine and a longer tow cost more', towFee(18000, 20) > towFee(9000, 20) && towFee(9000, 900) > towFee(9000, 20));
  check('…never over a tenth of what it is worth new', towFee(1200, 2000) === 120 && towFee(1300, 10) <= 130, `${towFee(1200, 2000)} ${towFee(1300, 10)}`);
  check('…and delivery in the city is small', shipFee(30) < 75, shipFee(30));

  const P = _test.pound();
  check('the city has a pound, with a gate onto a street', !!P?.lot && isOpenTile(P.street?.id) && P.street.id !== P.gate.id, JSON.stringify([P?.lot?.id, P?.gate?.id, P?.street?.id]));
  if (!P) return;
  const kinds = ['aircraft', 'truck', 'racer'];
  const street = getAllZones().find((z) => z.map_id === 'map_world' && z.flags?.terrain === 'road' && z.flags.region_id === 'region_coldwater' && !z.flags.is_building
    && kinds.every((k) => !vehicleTow(k).kept(z.id)) && !parkedIn(z.id).length && Math.max(Math.abs(z.grid_x - P.street.grid_x), Math.abs(z.grid_y - P.street.grid_y)) > NEAR_TILES + 3);
  check('a street that is nobody\'s garage', !!street);
  if (!street) return;

  const mine = (v) => [CAR, PLANE, TRUCK, RACER].includes(v.id);
  const craft = async (id) => (await query('SELECT * FROM aircraft WHERE id = $1', [id])).rows[0];
  const park = async (id) => indexAircraft((await query('SELECT a.*, t.name tname, t.class tclass FROM aircraft a JOIN aircraft_types t ON t.id = a.type_id WHERE a.id = $1', [id])).rows[0]);
  const standing = (kind, id) => parkedIn(street.id).find((v) => v.kind === kind && v.id === id);
  let madeRow = false;
  const purse = async (n) => {
    const { rowCount } = await query('UPDATE players SET credits = $2 WHERE id = $1', [p.id, n]);
    if (!rowCount) { await query("INSERT INTO players (id, username, password_hash, handle, credits) VALUES ($1,$1,'x',$1,$2)", [p.id, n]); madeRow = true; }
    p.credits = n;
  };
  const cleanup = async () => {
    for (const id of [CAR, PLANE]) { noteGone('aircraft', id); liveAircraft.delete(id); }
    noteGone('truck', TRUCK); noteGone('racer', RACER);
    await Promise.all([query('DELETE FROM aircraft WHERE id = ANY($1)', [[CAR, PLANE]]), query('DELETE FROM trucks WHERE id = $1', [TRUCK]),
      query('DELETE FROM podracers WHERE id = $1', [RACER]), query('DELETE FROM hangars WHERE owner_id = $1 AND rent_per_period = 0', [p.id])]);
  };
  const plane = (id, type, zone) => query(`INSERT INTO aircraft (id,type_id,name,owner_id,rental,is_wreck,airborne,parked_zone_id,grid_x,grid_y) VALUES ($1,$2,$1,$3,0,0,0,$4,$5,$6)`,
    [id, type, p.id, zone.id, zone.grid_x, zone.grid_y]);

  try {
    await cleanup();
    await purse(50000);
    p.current_zone = street.id;

    // ── the clock ──
    await plane(CAR, 'ac_merlin', street);
    await park(CAR);
    let now = Date.now();
    check('its owner beside it: never towed', (await sweep(now + 5 * TOW_AFTER_MS, mine)).length === 0 && !!standing('aircraft', CAR));
    p.current_zone = P.street.id;
    now += 5 * TOW_AFTER_MS;
    check('…and the hour starts when they walk away', (await sweep(now + WARN_AFTER_MS - MIN, mine)).length === 0 && !_test.warned.has('aircraft:' + CAR));
    check('then a ticket', (await sweep(now + WARN_AFTER_MS + MIN, mine)).length === 0 && _test.warned.has('aircraft:' + CAR));
    const took = await sweep(now + TOW_AFTER_MS + MIN, mine);
    let row = await craft(CAR);
    check('and after the hour it goes to the pound', took.length === 1 && row.parked_zone_id === P.lot.id && row.custom_data?.towed?.fee === took[0].fee && !standing('aircraft', CAR), JSON.stringify([took, row.parked_zone_id, row.custom_data]));
    const fee = took[0]?.fee || 0;

    // ── no way round the bill ──
    p.current_zone = P.lot.id;
    const board = await run(`embark ${CAR}`);
    check('you can\'t climb into it in the pound', !p.aircraftId && /in the pound/.test(text(board)), text(board));
    check('…or sell it from there', /in the pound/.test(text(await sellAircraft(p, CAR))) && !!(await craft(CAR)));

    // ── delivered ──
    p.current_zone = savedZone;
    const list = await run('impound');
    check('impound lists it, with the fee, from anywhere', text(list).includes(`${fee}₵`) && text(list).includes(CAR), text(list).slice(0, 160));
    check('…but you collect it in person', /in person/.test(text(await run('impound collect 1'))) && !!(await craft(CAR)).custom_data.towed);
    const where = text(await run('impound ship 1'));
    check('delivery offers the car parks and the airport, and no dealer\'s roof', /Marrow Street Parking, in the garage/.test(where) && /Airport Parking Plaza, in the garage/.test(where) && /Coldwater Regional/.test(where) && !/Strike Price|Echelon/.test(where), where.slice(0, 600));
    const dest = (await vehicleTow('aircraft').places(p, CAR)).find((x) => /Marrow Street Parking/.test(x.name));
    await purse(fee);
    await run(`impound ship 1 ${dest.id}`);
    check('…refused without the money, and nothing moves', p.credits === fee && (await craft(CAR)).parked_zone_id === P.lot.id, p.credits);
    await purse(5000);
    const sent = await run(`impound ship 1 ${dest.id}`);
    row = await craft(CAR);
    check('delivered to a car park: in a numbered slot, bill paid', row.parked_zone_id === dest.zone.id && !!row.hangar_id && row.custom_data?.garage_slot >= 1 && !row.custom_data.towed, JSON.stringify([row.parked_zone_id, row.custom_data, text(sent)]));
    check('…for the tow and a small charge', 5000 - p.credits > fee && 5000 - p.credits <= fee + 100, `${5000 - p.credits} for a ${fee} tow`);
    p.current_zone = 'zone_sdeck_lobby';
    check('…and the car park knows it', text(await run('garage')).includes(CAR));

    // ── collected ──
    await query("UPDATE aircraft SET hangar_id = NULL, parked_zone_id = $2, custom_data = custom_data - 'garage_slot' WHERE id = $1", [CAR, street.id]);
    await park(CAR);
    p.current_zone = P.lot.id;
    await sweep(Date.now() + TOW_AFTER_MS + MIN, mine);
    const runs = [], bc = getBroadcast();
    setBroadcast((...a) => { if (a[1]?.type === 'pound_run' && a[3] === p.id) runs.push(a[1]); return bc?.(...a); });
    const before = p.credits;
    let got;
    try { got = await run('impound collect'); } finally { setBroadcast(bc); }
    row = await craft(CAR);
    check('the carousel is sent to fetch it, in its own paint', runs.length === 1 && runs[0].id === CAR && runs[0].look?.cls === 'merlin' && !!runs[0].look.livery && runs[0].x === P.gate.grid_x && runs[0].wait === 0, JSON.stringify(runs));
    check('…and it is on its way, not in the street yet, but the row already says so', _test.coming.has(CAR) && !parkedIn(P.street.id).some((v) => v.id === CAR) && row.parked_zone_id === P.street.id && /seconds/.test(text(got)), text(got));
    await _test.coming.get(CAR)?.finish();
    check('collected at the pound: out on the street, for the tow and nothing else', row.parked_zone_id === P.street.id && !row.custom_data.towed && before - p.credits === fee && parkedIn(P.street.id).some((v) => v.id === CAR), JSON.stringify([row.parked_zone_id, before - p.credits, fee, text(got)]));
    check('…and nothing is left in there', /nothing of yours/.test(text(await run('impound'))));

    // ── one kept at a field, and one that needs a runway ──
    const field = getZone('zone_district_895_905');
    await query('UPDATE aircraft SET parked_zone_id = $2 WHERE id = $1', [CAR, field.id]);
    await park(CAR);
    check('one on an airfield is parked', (await sweep(Date.now() + 3 * TOW_AFTER_MS, mine)).length === 0 && (await craft(CAR)).parked_zone_id === field.id);
    noteGone('aircraft', CAR);
    await plane(PLANE, 'ac_mule', street);
    await park(PLANE);
    await sweep(Date.now() + TOW_AFTER_MS + MIN, mine);
    const heavy = await run('impound collect');
    check('one that needs a runway can\'t be collected', /can't get off the ground/.test(text(heavy)) && !!(await craft(PLANE)).custom_data.towed, text(heavy));
    const strips = (await vehicleTow('aircraft').places(p, PLANE)).map((x) => x.name);
    check('…and is only delivered where there is one', strips.includes('Coldwater Regional') && !strips.some((n) => /Parking|Helipad|Shingle/.test(n)), JSON.stringify(strips));
    await query('DELETE FROM aircraft WHERE id = $1', [PLANE]);

    // ── a truck ──
    await query("INSERT INTO trucks (id,type_id,name,owner_id,depot_zone) VALUES ($1,'scrapper','REGR-TOW',$2,$3)", [TRUCK, p.id, street.id]);
    noteParked(street.id, { kind: 'truck', id: TRUCK, name: 'REGR-TOW', ownerId: p.id, locked: true, cmd: `drive ${TRUCK}` });
    await sweep(Date.now() + TOW_AFTER_MS + MIN, mine);
    const truck = async () => (await query('SELECT depot_zone, impound_fee FROM trucks WHERE id = $1', [TRUCK])).rows[0];
    let t = await truck();
    check('a truck is impounded, as the weighbridge does it', t.depot_zone === P.lot.id && t.impound_fee > 0, JSON.stringify(t));
    const yards = await vehicleTow('truck').places(p, TRUCK);
    check('…and goes to any depot but the pound', yards.length >= 4 && !yards.some((y) => y.id === P.lot.id), yards.map((y) => y.name).join(', '));
    await run(`impound ship ${TRUCK} ${yards[0].id}`);
    t = await truck();
    check('…delivered, with nothing owing', t.depot_zone === yards[0].id && !t.impound_fee, JSON.stringify(t));

    // ── a racer ──
    await query("INSERT INTO podracers (id,type_id,name,owner_id,park_zone) VALUES ($1,'skitter','REGR-POD',$2,$3)", [RACER, p.id, street.id]);
    const racer = async () => (await query('SELECT * FROM podracers WHERE id = $1', [RACER])).rows[0];
    noteRacerParked(await racer(), street.id, true);
    await sweep(Date.now() + TOW_AFTER_MS + MIN, mine);
    let r = await racer();
    check('a racer is towed, and won\'t start till it is paid for', r.park_zone === P.lot.id && r.custom_data.towed?.fee > 0 && /in the pound/.test(text(await mountRacer(p, r))), JSON.stringify([r.park_zone, r.custom_data]));
    const bay = getAllZones().find((z) => z.flags?.podracer_lot);
    p.current_zone = bay.id;
    const cash = p.credits;
    check('…nor does the yard\'s flatbed fetch it out', /in the pound/.test(text(await run(`podracer recover ${RACER}`))) && p.credits === cash && (await racer()).park_zone === P.lot.id);
    p.current_zone = P.lot.id;
    await run(`impound collect ${RACER}`);
    r = await racer();
    check('…and collecting it leaves it in the rows, yours to drive out', r.park_zone === P.lot.id && !r.custom_data.towed && p.credits < cash, JSON.stringify([r.custom_data, p.credits]));
  } finally {
    await cleanup();
    if (madeRow) await query('DELETE FROM players WHERE id = $1', [p.id]).catch(() => {});
    p.current_zone = savedZone; p.credits = savedCredits;
  }
}
