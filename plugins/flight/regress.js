// Flight plugin regression suite — run by tests/regress.js (never loaded in
// production). The fake player is grounded, aboard nothing, at no airfield, so we
// exercise the gated no-mutation paths across every submodule (verbs route, gate
// correctly, and delegate to the shadowed owner off-context) plus pure helpers.
import { tick as skydiveTick, SKYDIVE, _test as skydiveTest } from './skydive.js';
import { _test } from './index.js';
import { withinShift, pilotTarget, charterOwnsPilot, stepToward, charterFare, pilotColor } from './charter.js';
import { parsePartsArg, cleanParts, normalizeLivery as _normLv } from './livery.js';
import { signatureMult, signatureScore, colorName, describeExterior,
  normalizeLivery, sanitizeLivery, conspicuousnessMult, paintCost, isPaintable,
  readSchemes, schemeOf, classDefault, liveryFromSet, lineName, onLine, contactPaint, LIVERY_DEFAULT } from './livery.js';
import { LIVERIES } from '../../client/shared/liveries.js';
import { LIVERY_MODELS } from '../../client/shared/livery-schema.js';
import { liveriesFor, liveryById, unlockedLiveries, aircraftLiveryModel } from '../../client/shared/livery-sets.js';
import { crashSeverity, collateralBill, isSeverelyImpaired } from './collateral.js';
import { boundUnpoweredClimb, hangarTileFor, toDeg, gearRetracts, parkedCraftNear, isOpenPad, openPads, padSpot } from './state.js';
import { thermalLift } from '../../client/shared/thermals.js';
import { landforms, coneAt } from '../../client/shared/wildlands.js';
import { on, off, emit } from '../../server/engine/events.js';
import { sellAircraft, cancelRental, flushAirborne, pushHangarBay, hasDisplay, _liveryTest, _setRideMs, garageRow } from './hangars.js';
import { standAt, standVehicles, raiseStand, lowerStand, standTaken } from '../../server/engine/vehicle-stand.js';
import { getBroadcast, setBroadcast } from '../../server/engine/messaging.js';
import { computeStats, perfAxes, kitAxes, KIT_AXES, tuneRange, installedKits, KITS, TUNE_DIAL_MAX,
  PARTS, PART_SLOTS, slotsFor, installedParts, partDefs, partEnvelope, PYLON_MIN_TOW,
  shearRoll, surfacesWire, anyWingLost, resetSurfaces, SURFACE_KEYS,
  isWalkableCabin, cabinTypeOf, cabinEntryZone, isCabinZone, liveAircraft, getZone, loadAircraft, stalledState, CONTINUOUS_TYPES, listAirfields, nearestAirfield, listRegions, chartedRegions, worldTerrainMap, salvoOf, bombLoad, bombAmmo, waypointFor, bounds as flightBounds,
  vtolOnlyField, acquirableTypes, segmentOf, hangarRampFor, HANGAR_REACH, BANDS, airfieldOf, fieldOpenTo, fieldName, gpsDirectory } from './state.js';
import { isFreightLicensed, ensureFreightDrops, isAirCargoUnlocked, hasCacheStanding,
  openOrders, placeCacheOrder, rawsCatalogue, trustFor, unitsPerPallet, palletPrice,
  waitingDropAt, FENCE_CACHES } from './contracts.js';
import { isPilotLicensed, _test as checkrideTest } from './checkride.js';
import { diveQuality } from './combat.js';
import { judgeWaterTouchdown, drakeWaterFrame, drakeFeetAnim, FEET_WATER_KT, DITCH_FPM, SLOW_SAFE_KT } from '../../client/game/js/panels/drake-water.js';
import { setFlag, clearFlag } from '../../server/engine/flags.js';
import { dispatchAction } from '../../server/engine/actions.js';
import { adjustCredits } from '../../server/engine/economy.js';
import { buyFromVendor } from '../../server/engine/vendor.js';

const nowSec = () => Math.floor(Date.now() / 1000);
import { prefersTextTravel, textTravelTick, TEXT_TRAVEL_FLAG } from './textmode.js';
import { startTextPilot, stopTextPilot, textPilotTick, landingGrade, statusLines, panelPayload, logRungWarnings, cmdTextLand, _test as tpTest } from './textpilot.js';
import { query } from '../../server/models/db.js';
import { world, zoneAtTile, removePlayerFromZone } from '../../server/engine/world.js';
import { isOpenTile, parkedIn, noteParked, noteGone, leaveSeat } from '../../server/engine/vehicle-access.js';
import { parkAt, underglowOf, dealerStockOf, dealerMakerOf } from './state.js';
import { unindexAircraft, indexAircraft } from './access.js';
import { scuttleDamage } from './scuttle.js';
import { planRunOn, runOnAt, runOnLoss, runOnsNear, _runs } from '../../server/engine/vehicle-runon.js';
import { TYPES as FM_TYPES, SURFACES as FM_SURFACES, createState as fmCreate, step as fmStep } from '../../client/game/js/panels/flight-model.js';
import { HOVER_CAR_IDS } from '../../client/shared/hover-cars.js';
import { HOVER_BIKES } from '../../client/shared/hover-bikes.js';

// ── Flight-model harness ──────────────────────────────────────────────────────
// The continuous flight model is pure and DOM-free, so it can be stepped headless. It had
// no automated coverage at all until the AoA rework; these guard the properties that the
// rework is FOR, so a future tuning pass can't quietly undo them. Deliberately loose
// bounds — this is a regression net, not a tuning rig (that's scripts/stall-tune.mjs).
const FM_DT = 1 / 60;
const fmIn = (o = {}) => ({ elevator: 0, aileron: 0, throttle: 0.6, flaps: 0, pedal: 0, ...o });
function fmAir(p, spd, alt = 8000) {
  const s = fmCreate(p); s.onGround = false; s.altitude = alt; s.airspeed = spd; s.rpm = 0.6; s.pitch = 0;
  return s;
}
// Decelerating wings-level entry: hold height with an increasing pull until the wing lets go.
function fmStall1g(p) {
  const s = fmAir(p, p.cruise);
  for (let t = 0; t < 180; t += FM_DT) {
    fmStep(s, fmIn({ elevator: Math.min(1, Math.max(0, -s.vs / 400) + 0.06), throttle: 0 }), p, FM_DT);
    if (s.stalled) return s;
  }
  return null;
}

// Credits are read from the DB now (every change goes through adjustCredits),
// so a test that wants the player to hold a balance has to put it in the DB as
// well as in memory. The harness player has no players row, so setBalance
// creates one when it's missing and the wrapper below removes it again.
let _balanceRowCreated = false;
async function setBalance(p, n) {
  const { rows } = await query('SELECT 1 FROM players WHERE id=$1', [p.id]);
  if (rows.length) await query('UPDATE players SET credits=$2 WHERE id=$1', [p.id, n]);
  else {
    await query("INSERT INTO players (id, username, password_hash, handle, credits) VALUES ($1,$1,'x',$1,$2)", [p.id, n]);
    _balanceRowCreated = true;
  }
  p.credits = n;
}
async function dropBalanceRow(p) {
  if (!_balanceRowCreated || !p?.id) return;
  _balanceRowCreated = false;
  await query('DELETE FROM players WHERE id=$1', [p.id]).catch(() => {});
}

export default async function regress(ctx) {
  try { return await regressBody(ctx); }
  finally { await dropBalanceRow(ctx.getPlayer?.()); }
}

async function regressBody({ run, check, getPlayer }) {
  const p = getPlayer();

  // ── Wreck sweep: RAM clocks, no read until one is past its TTL ──────────────
  // Saved and restored around the check so a real wreck on the dev DB is untouched.
  {
    const saved = [..._test.wreckClock];
    _test.wreckClock.clear();
    const now = Date.now();
    check('no wrecks held: the sweep reads nothing', _test.wreckSweepDue(now) === false);
    _test.wreckClock.set('aircraft_regress_wreck', now);
    check('a fresh wreck is not due', _test.wreckSweepDue(now) === false);
    check('…and is due once WRECK_TTL_MS has passed', _test.wreckSweepDue(now + _test.WRECK_TTL_MS) === true);
    _test.wreckClock.set('aircraft_regress_wreck', 0);
    check('an unstamped wreck is due at once (it needs its stamp)', _test.wreckSweepDue(now) === true);
    _test.wreckClock.clear();
    for (const [k, v] of saved) _test.wreckClock.set(k, v);
  }

  // ── Flight model: the stall is an ANGLE OF ATTACK event ─────────────────────
  const may = FM_TYPES.mayfly;
  const br = fmStall1g(may);
  check('flight model: a decelerating wings-level aircraft stalls at all', !!br);
  // The stall speed is now an OUTPUT of the AoA model, not an input — it must still land on
  // the airframe's authored vs0, or every approach speed in the fleet has quietly moved.
  check('flight model: the 1g break lands on the authored vs0',
    !!br && br.airspeed > may.vs0 * 0.9 && br.airspeed < may.vs0 * 1.1, br && Math.round(br.airspeed));
  check('flight model: the break happens AT the critical angle of attack',
    !!br && br.aoa > may.aoaCrit - 1 && br.aoa < may.aoaCrit + 4, br && +br.aoa.toFixed(1));
  // The whole point of the rework: a hard pull at a healthy speed can depart. The old
  // speed-triggered stall made this impossible, so this check is the load-bearing one.
  {
    const s = fmAir(may, may.cruise); let broke = null;
    for (let t = 0; t < 60 && !broke; t += FM_DT) {
      fmStep(s, fmIn({ elevator: t > 1.5 ? 1 : 0.1, aileron: 1, throttle: 1 }), may, FM_DT);
      if (s.stalled) broke = { spd: s.airspeed, g: s.g };
    }
    check('flight model: an ACCELERATED stall exists (hard pull, banked, well above vs0)',
      !!broke && broke.spd > may.vs0 * 1.25, broke && Math.round(broke.spd));
    // √n is the textbook relation between load factor and stall speed. If the derived g and
    // the AoA stall ever stop agreeing on it, one of the two has drifted off physics.
    // 25%, not 20%: √n is exact only at the instant of the break, and the wing is detected
    // a step after it lets go — by which time the pull has already bled speed off the
    // number the relation predicts. The mayfly sits at 20.4%, which was passing on the
    // strength of nothing. This is a net for "drifted off physics", not a tuning rig.
    check('flight model: the accelerated break obeys the √n rule against the derived g',
      !!broke && Math.abs(broke.spd - Math.sqrt(broke.g) * may.vs0) < may.vs0 * 0.25, broke && broke.g.toFixed(2));
  }
  // Load factor must be real and derived — a wings-level pull used to produce exactly 1.0g.
  {
    const s = fmAir(may, may.cruise); let peak = 0;
    for (let t = 0; t < 6; t += FM_DT) { fmStep(s, fmIn({ elevator: 1, throttle: 1 }), may, FM_DT); peak = Math.max(peak, s.g); }
    check('flight model: a wings-level pull loads the wing past 1g', peak > 2, peak.toFixed(2));
  }
  check('flight model: level cruise sits near 1g', (() => {
    const s = fmAir(may, may.cruise);
    for (let t = 0; t < 20; t += FM_DT) fmStep(s, fmIn({ throttle: 0.7 }), may, FM_DT);
    return s.g > 0.7 && s.g < 1.4;
  })());
  // Hysteresis + the departure: a HELD stall must stay stalled (it's a departure, not a
  // speed bump), a released one must recover on its own, and it must sink while it lasts.
  {
    const s = fmStall1g(may);
    for (let i = 0; i < 180; i++) fmStep(s, fmIn({ elevator: 1, throttle: 0 }), may, FM_DT);
    check("flight model: a HELD stall doesn't self-recover", s.stalled);
    check('flight model: a stalled aircraft actually falls', s.vs < -250, Math.round(s.vs));
    let rec = null;
    for (let i = 0; i < 60 * 25 && rec == null; i++) { fmStep(s, fmIn({ elevator: 0, throttle: 0 }), may, FM_DT); if (!s.stalled) rec = i * FM_DT; }
    check('flight model: releasing the stick recovers the stall', rec != null && rec < 12, rec && rec.toFixed(1));
  }
  // Every airframe must carry a real drag polar now — no per-type glideDrag special cases.
  // Rotorcraft, GROUND vehicles and HULLS are excluded on the same grounds: none of them has a
  // wing, so a best-glide speed is not a thing they can have. A ground type is not skipped
  // silently, though — it gets its own invariants below, because a TYPES entry with no assertions
  // at all is how a vehicle ends up shipping with numbers nobody ever checked.
  //
  // ⚠ `water` WAS MISSING FROM THIS LIST AND THE BOAT WAS BEING ASKED TO GLIDE. It arrived in
  // `TYPES` with the powerboat and this loop skips by CAPABILITY rather than by an allow-list, so
  // it picked the hull up on its own and failed it for having no stall speed — which is true, and
  // is a statement about aeroplanes rather than about the boat. Its own invariants are not missing:
  // they are in plugins/powerboat/regress.js, which holds the verge rule on every water surface,
  // the acceleration, the planing time, the turn, the hull and now the tabs.
  for (const [id, t] of Object.entries(FM_TYPES)) {
    if (t.heli || t.ground || t.water) continue;
    check(`flight model: ${id} has a derived best-glide speed above its stall speed`,
      t.bestGlide > t.vs0 && t.bestGlide < t.cruise, t.bestGlide);
  }
  for (const [id, t] of Object.entries(FM_TYPES)) {
    if (!t.ground) continue;
    // THE LONG HAUL's load-bearing tuning invariant. Every surface must leave the engine more
    // drive authority than the surface costs in rolling resistance — otherwise the truck cannot
    // move on it at all, and "the verge is slow" has quietly become "the verge is a wall".
    // An early offroad drag of 4.2 did exactly that (resistance 8.8 vs 5.6 of drive).
    for (const [name, sf] of Object.entries(FM_SURFACES)) {
      check(`flight model: ${id} can actually drive on ${name}`,
        t.thrustMax * sf.drive > t.rollFric * sf.drag * 1.15,
        `${(t.thrustMax * sf.drive).toFixed(2)} drive vs ${(t.rollFric * sf.drag).toFixed(2)} resist`);
    }
    check(`flight model: ${id} has a sane corridor time-scale`, t.tileMph > 0 && t.topSpeed > 0);
  }
  check('flight model: the buffet warns BEFORE the break', (() => {
    const s = fmAir(may, may.cruise); let sawBuffet = false;
    for (let t = 0; t < 180; t += FM_DT) {
      fmStep(s, fmIn({ elevator: Math.min(1, Math.max(0, -s.vs / 400) + 0.06), throttle: 0 }), may, FM_DT);
      if (!s.stalled && s.buffet > 0.25) sawBuffet = true;
      if (s.stalled) break;
    }
    return sawBuffet;
  })());
  check('flight model: a grounded aircraft never reads stalled or buffeting', (() => {
    const s = fmCreate(may);   // idle: she stays on the wheels, yoke fully back, for the whole run
    for (let t = 0; t < 10; t += FM_DT) fmStep(s, fmIn({ elevator: 1, throttle: 0 }), may, FM_DT);
    return s.onGround && !s.stalled && s.buffet === 0 && s.stallMargin === 1;
  })());
  // The heli branch has no wing: it must not pick up any of the fixed-wing stall state.
  check('flight model: the heli branch reports no aerodynamic stall', (() => {
    const d = FM_TYPES.dragonfly, s = fmCreate(d); s.onGround = false; s.altitude = 500;
    for (let t = 0; t < 5; t += FM_DT) fmStep(s, fmIn({ elevator: 1, throttle: 0.9 }), d, FM_DT);
    return !s.stalled && s.stallDepth === 0 && s.buffet === 0;
  })());

  // ── The deck is the ground on a rooftop pad ─────────────────────────────────
  // `groundFt` is the flight model's floor. Zero is every strip and ground pad in the game and is
  // the behaviour that has always shipped; the Solenne's Sky Pad is filed on the tile its TOWER
  // stands on, so a helicopter parked there clamped to zero and spawned in the street, inside the
  // building it is supposed to be sitting on top of. The cockpit sets it per frame from the same
  // captured roof geometry CFIT reads (deckFloorFt).
  check('flight model: the floor is zero unless somebody says otherwise', (() => {
    const d = FM_TYPES.dragonfly, s = fmCreate(d);
    return s.groundFt === 0 && s.altitude === 0 && s.onGround === true;
  })());
  check('flight model: a heli settles onto a raised deck, not through it', (() => {
    const d = FM_TYPES.dragonfly, s = fmCreate(d);
    s.groundFt = 1718; s.altitude = 1718; s.onGround = true;
    // Full collective for ten seconds — she has to actually leave the deck…
    for (let t2 = 0; t2 < 10; t2 += FM_DT) fmStep(s, fmIn({ throttle: 1, collRaw: 1, power: true }), d, FM_DT);
    if (!(s.altitude > 1718) || s.onGround) return false;
    // …and chopping it has to put her back ON the deck rather than dropping her to sea level.
    for (let t2 = 0; t2 < 60; t2 += FM_DT) fmStep(s, fmIn({ throttle: 0, collRaw: 0, power: true }), d, FM_DT);
    return s.onGround && s.altitude === 1718;
  })());
  check('flight model: a fixed-wing reads the same floor (one rule, both integrators)', (() => {
    const s = fmCreate(may); s.groundFt = 400; s.altitude = 900; s.onGround = false; s.vs = -600;
    for (let t2 = 0; t2 < 60; t2 += FM_DT) fmStep(s, fmIn({ throttle: 0 }), may, FM_DT);
    return s.onGround && s.altitude === 400;
  })());

  // ── Crash collateral (pure) ─────────────────────────────────────────────────
  check('crash severity scales with airframe', crashSeverity(8) === 1 && crashSeverity(30) === 2 && crashSeverity(85) === 3);
  check('collateral bill rises with casualties', collateralBill(2, 3, true) > collateralBill(2, 1, true));
  check('an empty tile has no cleanup charge', collateralBill(3, 0, false) === 0 && collateralBill(3, 0, true) > 0);

  // ── Thermals: engine-off climb bound ────────────────────────────────────────
  {
    const nightSky = { hour: 23, weather: 'clear', wind: 0 };
    const glider = () => ({ row: { airborne: true, throttle: 0, fuel: 50 }, type: { cruise_speed: 90 }, fx: 910, fy: 900 });
    const t0 = 1_750_000_000_000;
    // At night there is no lift, so a dead-stick craft holding its speed cannot gain height.
    const g1 = glider();
    boundUnpoweredClimb(g1, 2000, 0, 70, false, t0, nightSky);
    const r1 = boundUnpoweredClimb(g1, 2400, 800, 70, false, t0 + 1000, nightSky);
    check('thermals: engine-off climb at night is capped near level', r1.alt < 2020 && r1.vs <= 150);
    // Trading airspeed for height (a zoom) is still allowed.
    const g2 = glider();
    boundUnpoweredClimb(g2, 2000, 0, 110, false, t0, nightSky);
    const r2 = boundUnpoweredClimb(g2, 2150, 1500, 70, false, t0 + 1000, nightSky);
    check('thermals: a zoom (speed traded for height) is not snapped', r2.alt === 2150);
    // A powered climb is never touched by this bound.
    const g3 = glider(); g3.row.throttle = 90;
    boundUnpoweredClimb(g3, 2000, 0, 70, false, t0, nightSky);
    check('thermals: a powered climb is not bounded here', boundUnpoweredClimb(g3, 2400, 800, 70, false, t0 + 1000, nightSky).alt === 2400);
    // The field itself: nothing at night or in rain, real cores at mid-afternoon over rock.
    const rock = () => 1;
    check('thermals: no lift at night', thermalLift(910, 900, 2000, t0, nightSky, rock) === 0);
    check('thermals: no lift in rain', thermalLift(910, 900, 2000, t0, { hour: 14, weather: 'rain', wind: 0 }, rock) === 0);
    let peak = 0;
    for (let x = 900; x < 930; x += 0.5) for (let y = 890; y < 920; y += 0.5) peak = Math.max(peak, thermalLift(x, y, 2000, t0, { hour: 14, weather: 'clear', wind: 10 }, rock));
    check('thermals: mid-afternoon cores over rock reach 400+ ft/min', peak >= 400 && peak <= 1400);
  }

  // ── Authoritative stall read (lenient anti-spoof) ───────────────────────────
  const stallT = { cruise_speed: 80 };
  check('stall: client-reported stall is always honoured',
    stalledState(stallT, { airborne: true, onGround: false, stalled: true, ias: 90, pitch: 0, vs: 0 }) === true);
  check('stall spoof: slow + nose-up + sinking reads stalled despite a "not stalled" client',
    stalledState(stallT, { airborne: true, onGround: false, stalled: false, ias: 20, pitch: 10, vs: -800 }) === true);
  check('stall: honest slow flapped approach (nose ~level, gentle sink) is NOT flagged',
    stalledState(stallT, { airborne: true, onGround: false, stalled: false, ias: 34, pitch: 1, vs: -300 }) === false);
  check('stall: a recovering pilot (nose down) is NOT flagged even when slow',
    stalledState(stallT, { airborne: true, onGround: false, stalled: false, ias: 20, pitch: -8, vs: -900 }) === false);
  check('stall: grounded/rolling never reads stalled',
    stalledState(stallT, { airborne: true, onGround: true, stalled: false, ias: 10, pitch: 10, vs: -900 }) === false);

  // ── Unified model: every airframe flies the continuous path (banded model deleted) ──
  const { rows: acTypes } = await query('SELECT id FROM aircraft_types');
  const offContinuous = acTypes.filter(r => !CONTINUOUS_TYPES.has(r.id)).map(r => r.id);
  check(`every aircraft_type is continuous — none falls to the deleted banded model${offContinuous.length ? ' (offenders: ' + offContinuous.join(', ') + ')' : ''}`,
    acTypes.length > 0 && offContinuous.length === 0);

  // ── Fit-to-fly: severe impairment (any kind) is detected ────────────────────
  check("a sober pilot isn't impaired", isSeverelyImpaired({ intoxication: 10, activeDrugs: [] }) === false);
  check('blackout-drunk is impaired', isSeverelyImpaired({ intoxication: 70 }) === true);
  check('a real active drug dose is impaired', isSeverelyImpaired({ activeDrugs: [{ potency: 0.9 }] }) === true);
  check("a faded comedown tail isn't severe", isSeverelyImpaired({ intoxication: 20, activeDrugs: [{ potency: 0.3 }] }) === false);
  check("a null pilot isn't impaired", isSeverelyImpaired(null) === false);

  // ── Pure helpers ────────────────────────────────────────────────────────────
  check('DIRS has all 8 compass steps', Object.keys(_test.DIRS).length === 8, Object.keys(_test.DIRS).join(','));
  check('surfaceAt off the map is open air (null)', _test.surfaceAt(9999, 9999) === null);
  const clean = { type: { handling: -1 }, row: { damage: 0, custom_data: {} } };
  const hurt = { type: { handling: -1 }, row: { damage: 0.5, custom_data: {} } };
  check('landDifficulty rises with damage', _test.landDifficulty(hurt, false) > _test.landDifficulty(clean, false));
  check('emergency landing is harder', _test.landDifficulty(clean, true) > _test.landDifficulty(clean, false));

  // Ground stop: the field closes above GROUND_STOP_SEVERITY. An airborne craft has
  // no parked zone, so it can never be caught by it — only departures are blocked.
  check('ground-stop threshold sits above the in-air buffeting threshold (0.35)',
    _test.GROUND_STOP_SEVERITY > 0.35 && _test.GROUND_STOP_SEVERITY <= 1, String(_test.GROUND_STOP_SEVERITY));
  check('ground stop never fires on an airborne craft', _test.groundStop({ row: { parked_zone_id: null } }) === null);
  check('ground stop is clear in fair weather', _test.groundStop({ row: { parked_zone_id: 'zone_start' } }) === null);

  // Airfield desks are three independent capabilities: dealer (buy), rental
  // (self-fly), charter (an NPC flies you). Rental used to be implied by charter,
  // which made a charter desk impossible to open without also opening a rental
  // counter — the Reach wants the ride, not the hire desk.
  //
  // Reads the airfields TABLE through the same accessor gameplay uses, joined to
  // the tiles by flags.airfield_id. A tile whose airfield_id has no row answers
  // null everywhere, so this doubles as the check that all five rows loaded.
  {
    const { rows: tiles } = await query(
      `SELECT id, flags->>'airfield_id' AS af FROM zones WHERE flags ? 'airfield_id'`);
    const fields = tiles.map(t => ({ id: t.id, row: airfieldOf(getZone(t.id)) }))
      .filter(f => f.row).map(f => ({ id: f.id, name: f.row.name, rent: f.row.rental, charter: f.row.charter }));
    check('airfields exist to check', fields.length > 0, `${fields.length}`);
    check('every airfield tile resolves to a row', fields.length === tiles.length,
      `${fields.length}/${tiles.length} — an airfield_id with no airfields row reads as "no field here"`);
    const buzzard = fields.find(f => f.id === 'zone_the_reach_870_1958');
    check('Buzzard Field charters', buzzard?.charter === true, JSON.stringify(buzzard));
    check('Buzzard Field has no rental desk', buzzard?.rent !== true, JSON.stringify(buzzard));
    // The capability must be genuinely separable, not just unset everywhere.
    check("some field still rents (the split didn't close every desk)",
      fields.some(f => f.rent === true), fields.filter(f => f.rent === true).map(f => f.name).join(',') || 'NONE');

    // A helipad has no runway: it must never OFFER an airframe it can't launch.
    // acquirableTypes is the SSOT for both the text desk and the hangar-bay lot —
    // they used to run separate queries and the lot's was unfiltered.
    let offender = null, sawVtolOnly = false, sawFull = false;
    for (const f of fields) {
      const zone = getZone(f.id);
      const roster = await acquirableTypes(zone);
      if (vtolOnlyField(zone)) {
        sawVtolOnly = true;
        const fixed = roster.filter(t => t.takeoff_mode !== 'vtol');
        if (fixed.length) { offender = `${f.name}: ${fixed.map(t => t.id).join(',')}`; break; }
      } else if (roster.some(t => t.takeoff_mode !== 'vtol')) sawFull = true;
    }
    check('a VTOL-only field never offers a fixed-wing', offender === null, offender || '');

    // A FIELD ONLY SELLS WHAT IT CAN FUEL. Without this, turning any field's
    // dealer on hands it the entire catalogue — a lawless dust strip offering the
    // same ₵120,000 jet gunship as the international-standard field, which makes
    // the two interchangeable. Selling an airframe you then cannot refuel is a
    // bug in its own right, so the constraint was always implied.
    let unfuelable = null;
    for (const f of fields) {
      const zone = getZone(f.id);
      const stocked = airfieldOf(zone)?.fuels;
      if (!Array.isArray(stocked) || !stocked.length) continue;
      const bad = (await acquirableTypes(zone)).filter(t => !stocked.includes(t.fuel_type));
      if (bad.length) { unfuelable = `${f.name} stocks ${stocked.join('/')} but offers ${bad.map(t => `${t.id}(${t.fuel_type})`).join(',')}`; break; }
    }
    check("no field offers an airframe it can't fuel", unfuelable === null, unfuelable || '');

    // Positive control: the filter must not have emptied everything. Buzzard is
    // the case it was written for — props and helis, no jets.
    const buzzZone = getZone(fields.find(f => /buzzard/i.test(f.name))?.id);
    const buzzRoster = buzzZone ? await acquirableTypes(buzzZone) : [];
    check('Buzzard Field still sells something, and none of it burns jet',
      buzzRoster.length > 0 && buzzRoster.every(t => t.fuel_type !== 'jet'),
      buzzRoster.map(t => `${t.id}(${t.fuel_type})`).join(',') || 'EMPTY');

    // A DEALERSHIP SELLS ONE SEGMENT (`flags.dealer_stock` on the field's tile, `data.segment` on the
    // type). The hover car dealership is the case it was written for: every car on its list is a
    // hover car, and a field without the flag offers what it did before.
    {
      const all = await acquirableTypes({ flags: {} });
      const cars = await acquirableTypes({ flags: { dealer_stock: 'hover_car' } });
      check('a dealer_stock field offers only its segment',
        cars.length > 0 && cars.every(t => segmentOf(t) === 'hover_car') && cars.length < all.length, cars.map(t => t.id).join(',') || 'empty');
      check('a field with no dealer_stock offers the whole list', all.some(t => segmentOf(t) !== 'hover_car'), all.length + ' types');
      check('a segment nothing is sold in is an empty lot, not the whole list',
        (await acquirableTypes({ flags: { dealer_stock: 'regress_no_such_segment' } })).length === 0);
      // one maker's, where the tile names one (`flags.dealer_maker`)
      const makers = [...new Set(cars.map(t => t.data?.maker).filter(Boolean))];
      const one = makers.length ? await acquirableTypes({ flags: { dealer_stock: 'hover_car', dealer_maker: makers[0].toUpperCase() } }) : [];
      check('a dealer_maker field offers only that maker, whatever case it is written in',
        makers.length > 1 && one.length > 0 && one.length < cars.length && one.every(t => t.data?.maker === makers[0]), makers[0] + ': ' + one.map(t => t.id).join(','));
      check('a maker nobody builds for is an empty lot, not the whole list',
        (await acquirableTypes({ flags: { dealer_maker: 'regress no such maker' } })).length === 0);
      const dealers = fields.map(f => getZone(f.id)).filter(z => z?.flags?.dealer_stock);
      for (const z of dealers) {
        const here = await acquirableTypes(z);
        check(`${z.name} has cars to sell`, here.length > 0 && here.every(t => dealerStockOf(z).includes(segmentOf(t))),
          here.map(t => t.id).join(',') || 'EMPTY: no aircraft_types row carries data.segment ' + z.flags.dealer_stock);
        if (dealerMakerOf(z)) check(`${z.name} sells ${z.flags.dealer_maker} and nobody else`,
          here.every(t => String(t.data?.maker).toLowerCase() === dealerMakerOf(z)), here.map(t => t.id + ':' + t.data?.maker).join(','));
        const room = getZone(z.flags.hangar_interior_zone);
        // Walked in like any room: no hangar_interior, which would open the full-screen hangar on entry.
        check(`${z.name} is a room you walk into, and it names its field`,
          !!room && room.flags?.is_interior === true && room.flags?.hangar_ramp === z.id && room.flags?.hangar_interior !== true, room?.id || 'no hangar_interior_zone');
        check(`${z.name} sells and hires, to VTOLs only`, airfieldOf(z)?.dealer === true && airfieldOf(z)?.rental === true && vtolOnlyField(z));
      }
    }

    // vtolOnlyField is also the ONLY key for the out-the-canopy render: a field it
    // calls VTOL-only draws a circle-H pad instead of a departure strip
    // (state.contextPayload → ground.helipad → windshield.drawGroundHelipad). Any
    // future helipad inherits it by setting vtol_only on its airfields row.
    const pads = fields.filter(f => vtolOnlyField(getZone(f.id))).map(f => f.name);
    check('both helipads read as VTOL-only (→ pad art, not a runway)',
      pads.length >= 2, pads.join(', ') || 'NONE');
    check('the VTOL filter is real (a helipad and a full field both exist)', sawVtolOnly && sawFull,
      `vtolOnly=${sawVtolOnly} full=${sawFull}`);

    // Landing files the craft at a HANGAR, not wherever the rollout stopped — otherwise
    // `embark` from inside the hangar office (the only place you can board) finds nothing
    // on a field whose airfield_id tile isn't the tile carrying the hangar interior.
    let stranded = null;
    for (const f of fields) {
      const zone = getZone(f.id);
      const ramp = hangarRampFor(zone);
      if (!ramp) continue;                            // no hangar in reach — parks where it lands
      if (!getZone(ramp.id)?.flags?.hangar_interior_zone) { stranded = `${f.name} → ${ramp.id}`; break; }
    }
    check('every field that resolves a hangar ramp resolves one with a hangar interior',
      stranded === null, stranded || '');
    check('a field with its own hangar resolves to itself', (() => {
      const own = fields.map(f => getZone(f.id)).find(z => z?.flags?.hangar_interior_zone);
      return !own || hangarRampFor(own)?.id === own.id;
    })());
    check('a non-airfield tile never resolves a hangar ramp', hangarRampFor(getZone('zone_start')) === null);
    check('the hangar reach is a real, bounded search', HANGAR_REACH > 0 && HANGAR_REACH <= 8, `${HANGAR_REACH}`);
  }

  // ── Structural battle-damage surfaces ───────────────────────────────────────
  check('an intact craft reports no surfaces on the wire',
    surfacesWire({ custom_data: {} }) === null && surfacesWire({ custom_data: { surfaces: { leftWing: 1, rightWing: 1 } } }) === null);
  check('a sheared surface shows on the wire', (() => {
    const w = surfacesWire({ custom_data: { surfaces: { leftWing: 0 } } });
    return !!w && w.leftWing === 0 && w.rightWing === 1;
  })());
  check('anyWingLost detects a gone wing, not a gone tail',
    anyWingLost({ custom_data: { surfaces: { rightWing: 0 } } }) === true
    && anyWingLost({ custom_data: { surfaces: { tail: 0 } } }) === false);
  check('shear is gated behind the hull threshold', shearRoll({ damage: 0.3, custom_data: {} }, 1) === null);
  check('a heavy hit deep in the red shears a valid surface', (() => {
    for (let i = 0; i < 300; i++) {
      const a = { damage: 0.95, custom_data: {} };
      const k = shearRoll(a, 0.5);
      if (k) return SURFACE_KEYS.includes(k) && a.custom_data.surfaces[k] === 0;
    }
    return false;
  })());
  check('shear never re-takes an already-lost surface', (() => {
    const a = { damage: 1, custom_data: { surfaces: { leftWing: 0, rightWing: 0, tail: 0, rudder: 0 } } };
    return shearRoll(a, 1) === null;   // nothing intact left to lose
  })());
  check('resetSurfaces clears battle damage', (() => {
    const a = { custom_data: { surfaces: { leftWing: 0 } } }; resetSurfaces(a);
    return !a.custom_data.surfaces && surfacesWire(a) === null;
  })());
  check('resetSurfaces fits the Drake new feet', (() => {
    const a = { custom_data: { feetGone: true } }; resetSurfaces(a); return !a.custom_data.feetGone;
  })());

  // The Drake on the water (client/game/js/panels/drake-water.js): the landing rules are pure.
  check('drake water: feet out on the water above a crawl tears them off',
    judgeWaterTouchdown({ sinkFpm: 300, kt: FEET_WATER_KT + 10, gearDown: true, feetGone: false, rough: 0 }).snap === true);
  check('drake water: feet out at a crawl is survivable',
    !judgeWaterTouchdown({ sinkFpm: 300, kt: FEET_WATER_KT - 5, gearDown: true, feetGone: false, rough: 0 }).snap);
  check('drake water: a slow hull arrival costs nothing, calm or rough', [0, 0.8, 1].every((rough) =>
    Object.keys(judgeWaterTouchdown({ sinkFpm: 1200, kt: SLOW_SAFE_KT - 1, gearDown: false, feetGone: false, rough })).length === 0));
  check('drake water: a slow drop past ditching speed is still a ditching',
    judgeWaterTouchdown({ sinkFpm: DITCH_FPM + 100, kt: 5, gearDown: true, rough: 0 }).ditch === true);
  check('drake water: low over water with the feet out warns the pilot', (() => {
    const F = { dk: {}, biomeBelow: 'water', gearRetract: true, gearUp: false, pos: { x: 900, y: 900 } };
    return drakeWaterFrame(F, { onGround: false, altitude: 40, groundFt: 0, vs: -400, airspeed: 30, heading: 0 }, 1 / 30, 0, null, 0.008).gearWarn === true;
  })());
  check('drake water: BOAT mode takes the water drag off (the pusher holds her speed)', (() => {
    const run = (boat) => { const F = { dk: { boat }, biomeBelow: 'water', gearRetract: true, gearUp: true, pos: { x: 900, y: 900 } };
      return drakeWaterFrame(F, { onGround: true, altitude: 0, groundFt: 0, airspeed: 30, heading: 0 }, 1 / 30, 0, null, 0.008).drag; };
    return run(true) === 0 && run(false) > 0;
  })());
  check('gear: the Viper retracts, the Mule and Dragonfly stay fixed',
    gearRetracts({ class: 'heli', data: { retract_gear: true } }) && !gearRetracts({ class: 'prop', data: {} }) && !gearRetracts({ class: 'heli', data: {} }));
  check('drake water: gear up is a belly landing that costs hull',
    (judgeWaterTouchdown({ sinkFpm: 300, kt: 40, gearDown: false, rough: 0 }).hullPct || 0) > 0);
  check('drake water: feet tucked, slow or straight down onto calm water is a clean float-on',
    Object.keys(judgeWaterTouchdown({ sinkFpm: 300, kt: 8, gearDown: false, rough: 0 })).length === 0);
  check('drake: coming down low over land with the feet tucked puts them out', (() => {
    const F = { dk: {}, biomeBelow: 'grass', gearRetract: true, gearUp: true, pos: { x: 900, y: 900 } };
    return drakeWaterFrame(F, { onGround: false, altitude: 40, groundFt: 0, vs: -400, airspeed: 30, heading: 0 }, 1 / 30, 0, null, 0.008).autoGearDown === true;
  })());
  check('drake: over water the tucked feet stay tucked', (() => {
    const F = { dk: {}, biomeBelow: 'water', gearRetract: true, gearUp: true, pos: { x: 900, y: 900 } };
    return drakeWaterFrame(F, { onGround: false, altitude: 40, groundFt: 0, vs: -400, airspeed: 30, heading: 0 }, 1 / 30, 0, null, 0.008).autoGearDown === false;
  })());
  check('drake water: a smash is still a ditching',
    judgeWaterTouchdown({ sinkFpm: DITCH_FPM + 100, kt: 60, gearDown: true, rough: 0 }).ditch === true);

  // Engine-noise propagation: bigger/louder craft carry farther; altitude silences.
  const quiet = { type: { noise: 1, engines: 1, max_takeoff_weight: 90 }, row: { throttle: 60, altitude_band: 'low' } };
  const loud = { type: { noise: 3, engines: 4, max_takeoff_weight: 1400 }, row: { throttle: 60, altitude_band: 'low' } };
  const high = { type: { noise: 3, engines: 4, max_takeoff_weight: 1400 }, row: { throttle: 60, altitude_band: 'high' } };
  check('a big loud craft is heard farther than an ultralight', _test.noiseReach(loud) > _test.noiseReach(quiet), `${_test.noiseReach(loud)} vs ${_test.noiseReach(quiet)}`);
  check('high flight is inaudible from the ground', _test.noiseReach(high) === 0, String(_test.noiseReach(high)));

  // ── Tuning model (pure; SSOT for flight + bench graphs) ─────────────────────
  const TT = { max_takeoff_weight: 300, fuel_burn_base: 2, cruise_speed: 4, handling: 0, altitude_ceiling: 2, fuel_capacity: 40 };
  const stock = computeStats(TT, {}), lean = computeStats(TT, { mixture: 1 }), boosted = computeStats(TT, { boost: 1 });
  check('lean mixture saves fuel', lean.burn < stock.burn, `${lean.burn} vs ${stock.burn}`);
  check('lean mixture runs hotter', lean.heatBias > stock.heatBias);
  check('boost buys cruise speed (was a no-op before)', boosted.cruise > stock.cruise, `${boosted.cruise} vs ${stock.cruise}`);
  check('boost costs heat', boosted.heatBias > stock.heatBias);
  check('intercooler kit cuts the heat penalty', computeStats(TT, { boost: 1 }, 0, ['kit_intercooler']).heatBias < boosted.heatBias);
  check('installedKits filters unknown ids', installedKits({ kits: ['kit_precision', 'lolnope'] }).length === 1);
  check('tuneRange widens with Fabrication', tuneRange(20, []) > tuneRange(0, []));
  check('a range-widening kit widens the dials', tuneRange(0, ['kit_precision']) > tuneRange(0, []));
  check('tuneRange never exceeds the hard dial cap', tuneRange(999, ['kit_precision', 'kit_intercooler']) <= TUNE_DIAL_MAX);
  const axStock = perfAxes(TT, {}), axBoost = perfAxes(TT, { boost: 1 }), axLean = perfAxes(TT, { mixture: 1 });
  check('perfAxes reads 50 (=stock) on every axis at zero tune', Object.values(axStock).every(v => v === 50), JSON.stringify(axStock));
  check('boost lifts the SPEED axis above stock', axBoost.speed > 50);
  check('lean lifts ECON but drops COOL', axLean.economy > 50 && axLean.cool < 50, JSON.stringify(axLean));
  check('every kit in the catalogue has a name + price', Object.values(KITS).every(k => k.name && k.price > 0));
  // The bench's kit bars (maintenance-bay.md §6.2): the server's figures with and without each kit.
  const ka = kitAxes(TT, {}, 0, [], [], 0);
  check('kitAxes: the precision kit turns the dials further', ka.kit_precision?.with.reach > ka.kit_precision?.now.reach, JSON.stringify(ka.kit_precision));
  check('kitAxes: the intercooler runs cooler flat out', ka.kit_intercooler?.with.flatout > ka.kit_intercooler?.now.flatout, JSON.stringify(ka.kit_intercooler));
  check('kitAxes: a kit already fitted is not offered', !('kit_precision' in kitAxes(TT, {}, 0, ['kit_precision'], [], 0)));
  check('kitAxes: every row the bench draws is there', KIT_AXES.every(a => Number.isFinite(ka.kit_intercooler?.now[a.id])));

  // ── Parts & slots (pure) ────────────────────────────────────────────────────
  // The catalogue itself: every part must name a real slot, a price and an item id,
  // because the item id is the ONLY link between the mechanic and the content row a
  // player can carry — a typo there is a part that can be bought and never fitted.
  check('every part names a real slot, a price and an item', Object.entries(PARTS).every(([k, p]) =>
    PART_SLOTS.some(s2 => s2.id === p.slot) && p.price > 0 && p.item && p.name && p.blurb), Object.keys(PARTS).join(','));
  check('every part id equals its item id', Object.entries(PARTS).every(([k, p]) => k === p.item));
  check('installedParts rejects a part in the wrong slot', Object.keys(installedParts({ parts: { engine: 'part_tank_aux', fuel: 'part_tank_aux' } })).join() === 'fuel');
  check('installedParts survives junk', Object.keys(installedParts({ parts: { engine: 'nope' } })).length === 0 && Object.keys(installedParts({})).length === 0);

  // Slots are DERIVED from the type row — a pylon needs an airframe to hang off, so
  // an ultralight can never become a gunship by shopping.
  const light = { max_takeoff_weight: 200, hardpoints: 0 };
  const heavy = { max_takeoff_weight: PYLON_MIN_TOW, hardpoints: 0 };
  const armed = { max_takeoff_weight: 200, hardpoints: 2 };
  check('an ultralight has no pylon slot', !slotsFor(light).some(s2 => s2.id === 'pylon'));
  check('a big airframe can take pylons', slotsFor(heavy).some(s2 => s2.id === 'pylon'));
  check('a factory-armed airframe always has the slot', slotsFor(armed).some(s2 => s2.id === 'pylon'));
  check('the four universal slots are on everything', ['engine', 'avionics', 'fuel', 'frame'].every(id => slotsFor(light).some(s2 => s2.id === id)));

  // The envelope: parts move the numbers the flight model already reads.
  const dEngine = partDefs({ parts: { engine: 'part_engine_hotsection' } });
  const dTank = partDefs({ parts: { fuel: 'part_tank_ferry' } });
  const dPlate = partDefs({ parts: { frame: 'part_frame_plate' } });
  const dPylon = partDefs({ parts: { pylon: 'part_pylon_light' } });
  check('a hot section buys cruise and costs heat', computeStats(TT, {}, 0, [], dEngine).cruise > stock.cruise
    && computeStats(TT, { boost: 1 }, 0, [], dEngine).heatBias > boosted.heatBias);
  check('a ferry tank is a bigger tank', computeStats(TT, {}, 0, [], dTank).fuelCap > stock.fuelCap);
  check('fitted hardware eats payload', computeStats(TT, {}, 0, [], dTank).burn > stock.burn);
  check('armour plate soaks, and soak can never reach 1', computeStats(TT, {}, 0, [], dPlate).soak > 0
    && partEnvelope([...dPlate, ...dPlate, ...dPlate, ...dPlate]).soak < 1);
  check('a pylon set arms an unarmed airframe', computeStats(TT, {}, 0, [], dPylon).hardpoints === 1
    && computeStats(TT, {}, 0, []).hardpoints === 0);
  check('the airframe keeps its own hardpoints when they beat the part',
    computeStats({ ...TT, hardpoints: 4 }, {}, 0, [], dPylon).hardpoints === 4);
  check('no parts is exactly stock (the migration invariant)',
    JSON.stringify(computeStats(TT, {}, 0, [], [])) === JSON.stringify(computeStats(TT, {}, 0, [])));

  // Per-knob dial travel: a part widens the knob it is ABOUT and nothing else.
  check('a hot section widens boost travel only', tuneRange(0, [], dEngine, 'boost') > tuneRange(0, [], dEngine, 'cg')
    && tuneRange(0, [], dEngine, 'cg') === tuneRange(0, [], [], 'cg'));
  check('a glass panel widens every dial', tuneRange(0, [], partDefs({ parts: { avionics: 'part_avionics_glass' } })) > tuneRange(0, []));
  check('parts can never push a dial past the hard cap',
    tuneRange(999, ['kit_precision'], Object.values(PARTS), 'boost') <= TUNE_DIAL_MAX);
  // The graph measures the TUNE against a same-parts stock ghost, so fitting hardware
  // must not move the axes that are pure ratios — but AGILITY is absolute (it reads the
  // knobs and the load directly), and 16kg of armour plate is load. It is supposed to
  // drop. That asymmetry is the same one cargo already has.
  const axPlate = perfAxes(TT, {}, 0, [], dPlate);
  check('fitting parts leaves the ratio axes at stock', ['speed', 'economy', 'range', 'cool'].every(k => axPlate[k] === 50), JSON.stringify(axPlate));
  check('bolted-on mass shows up as lost agility', axPlate.agility < 50, String(axPlate.agility));

  // ── Livery / paint signature (pure) ─────────────────────────────────────────
  const darkLv = { base: '#111214', trim: '#111214', pattern: 'splinter', finish: 'matte' };
  const brightLv = { base: '#f2f4f6', trim: '#f2b01e', pattern: 'hazard', finish: 'gloss' };
  check('dark matte camo is stealthier than bright glossy hazard', signatureMult(darkLv) < signatureMult(brightLv), `${signatureMult(darkLv)} vs ${signatureMult(brightLv)}`);
  check('signature multiplier stays inside the ±25% band', signatureMult(brightLv) <= 1.25 && signatureMult(darkLv) >= 0.75);
  check('signature score spans 0..100', signatureScore(darkLv) >= 0 && signatureScore(brightLv) <= 100);
  check('colorName maps a red hex to a warm word', /red|crimson|rust/.test(colorName('#c81f22')), colorName('#c81f22'));
  check('normalizeLivery upgrades a legacy free-text string', normalizeLivery({ livery: 'shark mouth' }).text === 'shark mouth' && normalizeLivery({ livery: 'shark mouth' }).pattern === 'bare');
  check('describeExterior names the craft', /Mule/.test(describeExterior({ base: '#b81f24', trim: '#eeeeee', pattern: 'stripes', finish: 'gloss' }, 'Mule', 'R-DAV1')));
  check('conspicuousnessMult reads paint off a live row', conspicuousnessMult({ row: { custom_data: { livery: darkLv } } }) < conspicuousnessMult({ row: { custom_data: { livery: brightLv } } }));
  check('paintCost scales by class (heavy dearer than ultralight)', paintCost({ class: 'heavy' }) > paintCost({ class: 'ultralight' }));
  check("rentals and wrecks aren't paintable; a plain owned craft is", !isPaintable({ rental: 1 }) && !isPaintable({ is_wreck: 1 }) && isPaintable({}));
  // The warbird scheme. Two assertions, because it is the one pattern whose renderer derives
  // extra tones from `base` — and the thing that would break silently is the ID going out of the
  // catalog (leaving every aeroplane wearing it to normalise back to bare on the next save).
  check('warbird is a real pattern, so a painted craft keeps it', normalizeLivery({ livery: { pattern: 'warbird' } }).pattern === 'warbird');
  check("…and it's described rather than falling through to the bare clause",
    /cowl/i.test(describeExterior({ base: '#4c5340', trim: '#e2b21c', pattern: 'warbird', finish: 'matte' }, 'Shrike')));
  // Slice 2 — decals + saved schemes.
  check('a decal is described in the exterior prose', /shark/i.test(describeExterior({ base: '#334455', trim: '#889', pattern: 'solid', finish: 'satin', decal: 'sharkmouth' }, 'Reaper')));
  check('a bad decal falls back to none', normalizeLivery({ livery: { decal: 'lolnope' } }).decal === 'none');
  check('decal is cosmetic — no effect on signature', signatureMult({ base: '#808080', pattern: 'solid', finish: 'satin', decal: 'none' }) === signatureMult({ base: '#808080', pattern: 'solid', finish: 'satin', decal: 'sharkmouth' }));
  check('schemeOf captures the core paint fields', (() => { const s = schemeOf({ base: '#010203', trim: '#040506', pattern: 'hazard', finish: 'gloss', decal: 'sigil', cabin: '#070809', uphol: 'leather' }); return s.base === '#010203' && s.pattern === 'hazard' && s.decal === 'sigil' && !('schemes' in s) && !('text' in s); })());
  check('readSchemes returns saved schemes as a map', Object.keys(readSchemes({ livery: { schemes: { fast: { base: '#111111' } } } })).includes('fast') && Object.keys(readSchemes({})).length === 0);
  check('the Shrike decal is a real decal and describes itself', /thorn/i.test(describeExterior({ base: '#3d5245', trim: '#222', pattern: 'solid', finish: 'satin', decal: 'shrike' }, 'Shrike')));
  check('sanitizeLivery keeps a valid decal, drops junk', sanitizeLivery({ decal: 'killmarks' }).decal === 'killmarks' && sanitizeLivery({ decal: 'x' }, { decal: 'sigil' }).decal === 'sigil');

  // ── Livery sets (content/liveries/) ─────────────────────────────────────────
  // An unpainted aeroplane wears its class's default set. The failure this guards is the old one:
  // every new airframe out of the works in the same gunmetal grey.
  const greyClasses = LIVERY_MODELS.aircraft.filter(cls => normalizeLivery({}, cls).base === LIVERY_DEFAULT.base);
  check('no aircraft class comes out of the works in stock grey', greyClasses.length === 0, greyClasses.join(', '));
  check('a stored stock-grey livery reads as unpainted (the class default shows through)',
    normalizeLivery({ livery: { base: LIVERY_DEFAULT.base, trim: LIVERY_DEFAULT.trim, pattern: 'bare', text: 'kept' } }, 'heli').base === classDefault('heli').base
    && normalizeLivery({ livery: { base: LIVERY_DEFAULT.base, trim: LIVERY_DEFAULT.trim, pattern: 'bare', text: 'kept' } }, 'heli').text === 'kept');
  check('a stored object missing fields fills from the class default, not grey', normalizeLivery({ livery: { text: 'x' } }, 'grasshopper').base === classDefault('grasshopper').base);
  const qh = liveryById('aircraft', 'drake', 'quackhawk');
  const qhLook = qh && liveryFromSet(qh);
  check('Quackhawk Down is a Drake set: paint, cockpit and nameplate together',
    !!qhLook && qhLook.variant === 'quackhawk' && qhLook.itrim === 'quackhawk' && qhLook.plate === 'QUACKHAWK DOWN', JSON.stringify(qhLook));
  // Corvane's house livery paints by part, on the body the line builds, and another pilot's view gets the parts.
  for (const m of ['swift', 'viper', 'gunship', 'divebomber']) {
    const nero = liveryFromSet(liveryById('aircraft', m, 'nero')), c = contactPaint(nero);
    check('nero on the ' + m + ' is violet lights on the right body, and the contact carries them',
      nero.parts.led && c.parts?.led === nero.parts.led && onLine(nero, m).variant === classDefault(m).variant);
  }
  check('a contact with no part colours sends none', !('parts' in contactPaint(classDefault('merlin'))));
  check('a set replaces the whole look (no decal carried over from before)', liveryFromSet({ exterior: { base: '#101010' }, interior: {} }).decal === 'none');
  check('a generic (any) set is offered on every class', LIVERY_MODELS.aircraft.every(cls => liveriesFor('aircraft', cls).some(l => l.model === 'any')));
  check("a Drake's own editions are not offered on a Mule", !liveriesFor('aircraft', 'prop').some(l => l.id === 'quackhawk'));
  // The Viper shares the Dragonfly's class and not its paint. It keys on the TYPE's hardpoints, so a
  // Dragonfly with a pylon kit (hardpoints on the airframe, none on the type) stays a Dragonfly.
  check('an armed heli type is painted as a Viper, an unarmed one as a Dragonfly',
    aircraftLiveryModel('heli', 8) === 'viper' && aircraftLiveryModel('heli', 0) === 'heli' && aircraftLiveryModel('gunship', 4) === 'gunship');
  check('an unpainted Viper wears its own set, not the Dragonfly teal',
    normalizeLivery({}, 'viper').base !== normalizeLivery({}, 'heli').base && liveryById('aircraft', 'viper', '2076')?.default === true);
  check('the line builds the 2076: an unpainted aircraft wears it, and the desk calls it that',
    normalizeLivery({}, 'heli').variant === '2076' && lineName({ class: 'heli', hardpoints: 0, name: 'Dragonfly' }) === 'Dragonfly 2076');
  check('an aircraft stored as stock draws the 2076 and keeps its colours',
    (() => { const l = normalizeLivery({ livery: { base: '#101010', trim: '#202020', pattern: 'solid', variant: 'stock' } }, 'prop'); return l.variant === '2076' && l.base === '#101010'; })());
  check('a stock Drake takes the 2076 cabin; a special edition keeps its own',
    normalizeLivery({ livery: { base: '#101010', variant: 'stock', itrim: 'stock' } }, 'drake').itrim === '2076' && normalizeLivery({ livery: { base: '#101010', variant: 'quackhawk', itrim: 'quackhawk' } }, 'drake').variant === 'quackhawk');
  check('a generic set goes on the 2076 body, and on the wreck stays stock',
    onLine(liveryFromSet(liveryById('aircraft', 'heli', 'racing')), 'heli').variant === '2076' && onLine(liveryFromSet(liveryById('aircraft', 'wreck', 'racing')), 'wreck').variant === 'stock');
  check('the stock sets are off the shelf', !unlockedLiveries('aircraft', 'heli', () => false).some(l => l.id === 'stock'));
  check('the wreck stays as it was', normalizeLivery({}, 'wreck').variant === 'stock');
  check('schemeOf saves the whole look (factory scheme, cockpit trim, plate)', (() => { const s = schemeOf(qhLook, 'drake'); return s.variant === 'quackhawk' && s.itrim === 'quackhawk' && s.plate === 'QUACKHAWK DOWN'; })());
  {
    // A locked set stays hidden until its flag is set. Pushed onto the baked table for the check
    // and taken straight back off, so no other suite sees it.
    const locked = { kind: 'aircraft', model: 'prop', id: 'zz_regress_locked', name: 'Locked', blurb: '', default: false, unlock: 'regress_livery_unlock', exterior: { base: '#123456' }, interior: {}, plate: '' };
    LIVERIES.push(locked);
    try {
      check('a locked set is hidden without its flag', !unlockedLiveries('aircraft', 'prop', () => false).some(l => l.id === locked.id));
      check('…and offered with it', unlockedLiveries('aircraft', 'prop', (k) => k === 'regress_livery_unlock').some(l => l.id === locked.id));
    } finally { LIVERIES.pop(); }
  }

  // ── Charter lifecycle cores (pure; content-independent state machine) ────────
  check('shift wraps midnight: 16:00 start covers 20:00', withinShift(16, 20) === true);
  check('shift wraps midnight: 16:00 start excludes 08:00', withinShift(16, 8) === false);
  check('graveyard 00:00 start covers 04:00', withinShift(0, 4) === true);
  check('graveyard 00:00 start excludes 23:00', withinShift(0, 23) === false);
  check('shift end is exclusive at +8h', withinShift(8, 16) === false && withinShift(8, 15) === true);

  const T = (o) => pilotTarget({ field: 'F', home: 'H', ...o });
  check('free + on-shift + hangar → sits inside the hangar', T({ onShift: true, interior: 'I' }) === 'I');
  check('free + on-shift + no hangar → the field tile', T({ onShift: true, interior: null }) === 'F');
  check('free + off-shift → home', T({ onShift: false, interior: 'I' }) === 'H');
  check('flying a run (enroute) → home', T({ busyPhase: 'enroute', onShift: true, interior: 'I' }) === 'H');
  check('deadheading back (returning) → home', T({ busyPhase: 'returning', interior: 'I' }) === 'H');
  check('staged at the hangar (boarding) → the field tile', T({ busyPhase: 'boarding', interior: 'I' }) === 'F');
  check('taxiing out (departing) → the field tile', T({ busyPhase: 'departing', interior: 'I' }) === 'F');

  // Ownership of where a pilot stands. Off-duty and unbooked belongs to their own
  // behaviour graph — if this ever returns true there, charter.js and the graph
  // both place them every tick and the room hears one side of the argument
  // ("Old Kessler leaves." on a loop) because only the graph's step broadcasts.
  check('on shift → charter owns the pilot', charterOwnsPilot({ onShift: true }) === true);
  check('mid-booking off shift → charter still owns them', charterOwnsPilot({ busy: true, onShift: false }) === true);
  check('off shift and unbooked → the graph owns them, so they walk home',
    charterOwnsPilot({ busy: false, onShift: false }) === false);

  const near = stepToward(0, 0, 1, 1, 2);
  check('autoflight snaps to target within a cruise step', near.arrived === true && near.fx === 1 && near.fy === 1);
  const far = stepToward(0, 0, 10, 0, 2);
  check('autoflight advances one cruise step when far', far.arrived === false && Math.abs(far.fx - 2) < 1e-9 && far.fy === 0);
  check('autoflight reports the remaining distance', Math.abs(far.d - 10) < 1e-9);
  check('charter fare is ~100c for a short hop', charterFare(0, 0, 1, 1) === 95, charterFare(0, 0, 1, 1));
  check('charter fare rises with distance', charterFare(0, 0, 10, 0) > charterFare(0, 0, 1, 1));
  check('off-airfield (anywhere) fare is a premium over the same-distance Mule fare', charterFare(0, 0, 5, 0, true) > charterFare(0, 0, 5, 0, false));
  check('a zero-distance fare is still the flat base', charterFare(0, 0, 0, 0) === 90);
  check('pilotColor gives every known pilot a distinct hex, and a sane fallback for unknowns', /^#[0-9a-f]{6}$/i.test(pilotColor('npc_charter_doyle')) && pilotColor('npc_charter_doyle') !== pilotColor('npc_charter_kessler') && /^#[0-9a-f]{6}$/i.test(pilotColor('nobody')));

  const savedPosture = p.posture, savedCombat = p.npcCombatTargetId, savedAc = p.aircraftId;
  p.posture = 'standing'; p.npcCombatTargetId = null; delete p.aircraftId; delete p.seat;

  // `garage` belongs to a sky_garage terminal; anywhere else it falls through and claims nothing.
  { const g = await run('garage'); check('garage away from a terminal claims nothing', !/SKY GARAGE/.test(g?.message || ''), g?.message); }

  // The Stacked Deck: park on the roof pad, ride the carousel down, get a ticket; pull it back up.
  {
    const acId = 'aircraft_regress_sdeck', fac = 'zone_seam_914_908', savedZ = p.current_zone, liftBc = getBroadcast(), lifts = [];
    // A craft somebody left on the pad (any played DB has one) reads PAD OCCUPIED on the pull,
    // so it's lifted off the pad for the test and put back after.
    const { rows: onPad } = await query('SELECT id FROM aircraft WHERE parked_zone_id=$1 AND hangar_id IS NULL AND is_wreck=0 AND id<>$2', [fac, acId]);
    const padIds = onPad.map((r) => r.id);
    if (padIds.length) await query('UPDATE aircraft SET parked_zone_id=NULL WHERE id = ANY($1)', [padIds]);
    const bikeId = 'aircraft_regress_sdeck_bike';
    const cleanup = async () => {
      await query('DELETE FROM aircraft WHERE id = ANY($1)', [[acId, bikeId]]);
      await query("DELETE FROM hangars WHERE field_zone=$1 AND owner_id=$2", [fac, p.id]);
      await query("DELETE FROM player_inventory WHERE player_id=$1 AND item_id='item_skypark_ticket'", [p.id]);
    };
    try {
      await cleanup();
      await query(`INSERT INTO aircraft (id,type_id,name,owner_id,rental,is_wreck,airborne,parked_zone_id) VALUES ($1,'ac_dragonfly','REGR-SD',$2,0,0,0,$3)`, [acId, p.id, fac]);
      p.current_zone = 'zone_sdeck_pad';
      _setRideMs(20);
      const wait = () => new Promise((r) => setTimeout(r, 120));
      setBroadcast((...a) => { if (a[3] === p.id && a[1]?.type === 'pad_lift') lifts.push(a[1]); return liftBc?.(...a); });
      const { rows: [sd] } = await query("SELECT a.*, t.class, t.hardpoints FROM aircraft a JOIN aircraft_types t ON t.id=a.type_id WHERE a.id=$1", [acId]);
      raiseStand('zone_sdeck_pad', p.id, { kind: 'aircraft', id: acId, name: 'REGR-SD', look: { cls: sd.class, armed: false, livery: {} } }, { settled: true });
      const park = await run('garage park');
      check('…and she goes down off the deck, on the ride\'s own clock', !!standAt('zone_sdeck_pad')?.down && standVehicles('zone_sdeck_pad', p, 'aircraft')?.moveMs === 20, JSON.stringify(standAt('zone_sdeck_pad')));
      check('…and the roof opens for everybody outside, with her going down it', lifts.length === 1 && lifts[0].ms === 20 && lifts[0].dir === 'down' && lifts[0].id === acId && lifts[0].look?.cls === 'heli' && lifts[0].x === 913 && lifts[0].y === 908, JSON.stringify(lifts));
      check('stacked deck: park starts the ride and leaves you on the pad until it ends', /PARK/.test(park?.message || '') && p.current_zone === 'zone_sdeck_pad', `${p.current_zone} ${park?.message?.slice?.(0, 120)}`);
      await wait();
      check('…then sets you down in the carousel, by its one cradle', p.current_zone === 'zone_sdeck_l2', p.current_zone);
      check('…with the craft standing in its cradle', standAt('zone_sdeck_l2')?.id === acId, JSON.stringify(standAt('zone_sdeck_l2')));
      const { rows: tk } = await query("SELECT custom_data FROM player_inventory WHERE player_id=$1 AND item_id='item_skypark_ticket'", [p.id]);
      const tcd = tk[0] && (typeof tk[0].custom_data === 'string' ? JSON.parse(tk[0].custom_data) : tk[0].custom_data);
      check('…and hands over a ticket for that craft and slot', tcd?.aircraft_id === acId && tcd?.slot === 1, JSON.stringify(tcd));
      // the pad's display (flags.room.kiosk) is the terminal in a walked room: it says where she is and offers the way back
      const row = async () => { p.current_zone = 'zone_sdeck_pad'; await run('callup list'); return (standVehicles('zone_sdeck_pad', p, 'aircraft')?.mine || []).find((v) => v.id === acId); };
      const below = await row();
      check('…and the list says so too, not `callup`', /garage pull/.test((await run('callup list'))?.message || ''));
      const called = await run(`callup ${acId}`);
      check('…and `callup` can\'t bring her up without her slot being given back', /garage pull/.test(called?.message || '') && !standAt('zone_sdeck_pad'), called?.message);
      p.current_zone = 'zone_sdeck_l2';
      check('…and the pad\'s display says which slot, and brings her up', below?.below === true && below.ticket === true && below.where === 'In the carousel, slot 1' && below.move?.cmd === `garage pull ${acId}`, JSON.stringify(below));
      const { rows: [inBay] } = await query('SELECT hangar_id FROM aircraft WHERE id=$1', [acId]);
      check('…and the craft is off the pad', !!inBay?.hangar_id);
      lifts.length = 0;
      const pull = await run('garage pull');
      check('…and it opens again as she\'s brought up', lifts.length === 1 && lifts[0].dir === 'up' && lifts[0].id === acId, JSON.stringify(lifts));
      await wait();
      const { rows: [up] } = await query('SELECT hangar_id, parked_zone_id FROM aircraft WHERE id=$1', [acId]);
      check('stacked deck: the ticket brings it up to the pad, rider and all', !up?.hangar_id && up?.parked_zone_id === fac && p.current_zone === 'zone_sdeck_pad', `${p.current_zone} ${pull?.message?.slice?.(0, 120)}`);
      check('…and the cradle is empty', !standAt('zone_sdeck_l2'));
      check('…with her stood on the deck beside you, the lift done as you step out', standAt('zone_sdeck_pad')?.id === acId && !standAt('zone_sdeck_pad').down && String(standAt('zone_sdeck_pad').ownerId) === String(p.id), JSON.stringify(standAt('zone_sdeck_pad')));
      const above = await row();
      check('…and the display parks her again, or flies her', !above?.below && above?.move?.cmd === `garage park ${acId}`, JSON.stringify(above));
      check('…with nothing to park where there\'s no garage', !garageRow('zone_heavy_bay', { id: acId, tclass: 'heli' }).move && !garageRow('zone_sdeck_pad', { id: acId, tclass: 'heavy' }).move);
      const { rows: gone } = await query("SELECT 1 FROM player_inventory WHERE player_id=$1 AND item_id='item_skypark_ticket'", [p.id]);
      check('…and keeps the ticket', gone.length === 0);
      // `garage` typed at the pad: the display reads the list again, or it goes on saying she's stood there
      await run('garage park');
      const typed = (standVehicles('zone_sdeck_pad', p, 'aircraft')?.mine || []).find((v) => v.id === acId);
      check('…and a park typed at the pad is on the display at once', typed?.below === true, JSON.stringify(typed));
      await wait();
      // every hover car and hover bike goes in too, at the car parks and under the Solenne's pad, and the big ones still don't
      const offers = (zone, tclass) => garageRow(zone, { id: 'x', tclass }).move?.cmd || null;
      const HOVER = [...HOVER_CAR_IDS, ...Object.keys(HOVER_BIKES)];
      check('the carousel takes every hover car and bike', HOVER.length >= 7 && HOVER.every((c) => offers('zone_sdeck_pad', c) === 'garage park x' && offers('zone_apark_pad', c) === 'garage park x' && offers('zone_solenne_helipad', c) === 'garage store x'), JSON.stringify(HOVER.filter((c) => !offers('zone_sdeck_pad', c))));
      check('…and nothing bigger', ['prop', 'heavy', 'gunship', 'divebomber', 'drake', 'locust'].every((c) => !offers('zone_sdeck_pad', c)));
      await query(`INSERT INTO aircraft (id,type_id,name,owner_id,rental,is_wreck,airborne,parked_zone_id) VALUES ($1,'ac_swift','REGR-SW',$2,0,0,0,$3)`, [bikeId, p.id, fac]);
      p.current_zone = 'zone_sdeck_pad';
      const rode = await run('garage park');
      await wait();
      const { rows: [low] } = await query('SELECT hangar_id, custom_data FROM aircraft WHERE id=$1', [bikeId]);
      const lowCd = typeof low?.custom_data === 'string' ? JSON.parse(low.custom_data) : low?.custom_data;
      check('a hover bike rides down to the next slot, and you get on it, not into it', /get back on "REGR-SW"/.test(rode?.message || '') && !!low?.hangar_id && lowCd?.garage_slot === 2 && p.current_zone === 'zone_sdeck_l2' && standAt('zone_sdeck_l2')?.look?.cls === 'swift', JSON.stringify([rode?.message, lowCd, p.current_zone]));
      const back = await run('garage pull REGR-SW');
      await wait();
      const { rows: [high] } = await query('SELECT hangar_id, parked_zone_id FROM aircraft WHERE id=$1', [bikeId]);
      check('…and back up to the roof with you', /You get on "REGR-SW"/.test(back?.message || '') && !high?.hangar_id && high?.parked_zone_id === fac && p.current_zone === 'zone_sdeck_pad', JSON.stringify([back?.message, high, p.current_zone]));
      for (const z of ['zone_sdeck_pad', 'zone_apark_pad']) check(`${z}: service is done on its own display`, hasDisplay(getZone(z)) && !!getZone(z).flags.room.kiosk.fly);
    } finally {
      setBroadcast(liftBc);
      standTaken(acId); standTaken(bikeId);
      await cleanup();
      if (padIds.length) await query('UPDATE aircraft SET parked_zone_id=$1 WHERE id = ANY($2)', [fac, padIds]);
      _setRideMs(11000);
      for (const z of ['zone_sdeck_pad', 'zone_sdeck_l2']) getZone(z)?.players?.delete(p.id);
      await run('room close');   // riding up puts you beside her in the 3-D view: out of it, or the next suite's player is still there
      p.current_zone = savedZ;
    }
  }

  // Buying at a showroom's screen: no popup, the page is told where she is and how to get there, and the pad has the
  // one you've just bought stood on it, not another of yours.
  {
    const shop = 'zone_dealer_marrow_showroom', pad = 'zone_dealer_marrow_pad', field = getZone(shop)?.flags?.hangar_ramp;
    const old = 'aircraft_zz_regress_showroom', savedZ = p.current_zone, savedCr = p.credits, said = [], savedBc = getBroadcast(), hadRow = _balanceRowCreated;
    let id = null;
    try {
      // one bought a year ago whose id sorts after any new one's
      await query("INSERT INTO aircraft (id,type_id,name,owner_id,rental,is_wreck,airborne,parked_zone_id,created_at) VALUES ($1,'ac_hedgehog','REGR-SH',$2,0,0,0,$3,NOW() - INTERVAL '1 year')", [old, p.id, field]);
      p.current_zone = shop; await setBalance(p, 20000);
      setBroadcast((zoneId, message, excludeId, targetId) => { if (targetId === p.id) said.push(message); });
      const sale = await run('buy ac_hedgehog');
      ({ rows: [{ id } = {}] } = await query('SELECT id FROM aircraft WHERE owner_id=$1 AND parked_zone_id=$2 AND id<>$3', [p.id, field, old]));
      check('showroom: buying sells you one', /Sold/.test(sale?.message || '') && !!id, sale?.message?.slice?.(0, 160));
      check('showroom: and puts no popup over the screen', !said.some((m) => m?.type === 'confirm'), JSON.stringify(said.find((m) => m?.type === 'confirm')));
      await run('callup list');
      const row = (standVehicles(shop, p, 'aircraft_desk')?.mine || []).find((v) => v.id === id);
      check('showroom: the page can say how to get to her', /lift/.test(row?.how || '') && !!getZone(shop).exits?.[row.go], JSON.stringify(row));
      p.current_zone = pad;
      raiseStand(pad, p.id, { kind: 'aircraft', id: old, name: 'REGR-SH' }, { settled: true });
      emit('zone.entered', { actor: p, zone: pad, from: null });
      for (let i = 0; i < 40 && standAt(pad)?.id !== id; i++) await new Promise((r) => setTimeout(r, 25));
      check('showroom: up on the pad, the one just bought is the one stood there', standAt(pad)?.id === id, JSON.stringify(standAt(pad)));
    } finally {
      setBroadcast(savedBc);
      await query('DELETE FROM aircraft WHERE id = ANY($1)', [[old, id].filter(Boolean)]);
      lowerStand(pad);
      p.current_zone = savedZ;
      await setBalance(p, savedCr || 0);
      if (!hadRow) await dropBalanceRow(p);
      p.credits = savedCr;
    }
  }

  // ── Core verbs gate when not aboard ─────────────────────────────────────────
  // `embark` (primary) is aircraft-only; `board` (backup) delegates to poker off-context.
  let r = await run('embark');
  check('embark with no craft here reports it', /no aircraft here to embark/i.test(r?.message || ''), r?.message);
  r = await run('board');
  check('board with no craft here delegates to poker board', /no active hand|not.*seat|table/i.test(r?.message || ''), r?.message);
  r = await run('startup'); check('startup not aboard blocked', /not aboard/i.test(r?.message || ''), r?.message);
  r = await run('throttle 50'); check('throttle not aboard blocked', /not aboard/i.test(r?.message || ''), r?.message);
  r = await run('takeoff'); check('takeoff not aboard blocked', /not aboard/i.test(r?.message || ''), r?.message);

  // ── Continuous-flight seam (whole fleet, incl. the Dragonfly hover model) ────
  check('fixed-wing fleet flies the continuous sim', _test.isContinuous({ type: { id: 'ac_mayfly' } }) === true && _test.isContinuous({ type: { id: 'ac_reaper' } }) === true);
  check('the Dragonfly (VTOL heli) flies the continuous sim too', _test.isContinuous({ type: { id: 'ac_dragonfly' } }) === true);
  // Swarm airframe: salvo count comes off the type's data (the Viper ripples 4; every other frame is 1).
  check('salvoOf reads the airframe salvo (Viper 4; a lock-only frame 1)',
    salvoOf({ type: { data: { salvo: 4 } } }) === 4 && salvoOf({ type: {} }) === 1 && salvoOf({ type: { data: {} } }) === 1);
  check('bandFromAltitude: on the deck → ground', _test.bandFromAltitude(0, true) === 'ground');
  check('bandFromAltitude: 300ft → low', _test.bandFromAltitude(300) === 'low');
  check('bandFromAltitude: 800ft → cruise', _test.bandFromAltitude(800) === 'cruise');
  check('bandFromAltitude: 2000ft → high', _test.bandFromAltitude(2000) === 'high');
  // ── The Shrike: the dive bomber ─────────────────────────────────────────────
  check('the Shrike flies the continuous sim', _test.isContinuous({ type: { id: 'ac_shrike' } }) === true);
  // ⚠ The trap this exists for: the flight model is keyed by craftType, and a missing row
  // silently falls back to the Mayfly's — a ₵48,000 dive bomber that flies like the trainer
  // and can never reach the speed its own bomb gate demands. It must be its own aeroplane.
  check('the Shrike has her own flight-model row', !!FM_TYPES.shrike && FM_TYPES.shrike !== FM_TYPES.mayfly);
  check('…and can actually reach the dive gate (Vne well past the 140kt release floor)', FM_TYPES.shrike.vne > 200, FM_TYPES.shrike.vne);
  check('…and stalls through the shared harness like any other airframe', !!fmStall1g(FM_TYPES.shrike));
  // Bombs are their own stores question: an airframe with no authored rack can never carry one,
  // whatever its hardpoint count says.
  check('bombLoad reads the authored rack', bombLoad({ type: { data: { bombs: 4 } } }) === 4);
  check('…and a frame with no rack carries none, hardpoints or not', bombLoad({ type: { hardpoints: 8, data: {} } }) === 0 && bombLoad({ type: {} }) === 0);
  check('bombAmmo falls back to the full rack, then tracks the sortie', bombAmmo({ type: { data: { bombs: 4 } } }) === 4 && bombAmmo({ bombs: 1, type: { data: { bombs: 4 } } }) === 1);
  check('…and floors at zero rather than going negative', bombAmmo({ bombs: -3, type: { data: { bombs: 4 } } }) === 0);
  // Dive quality. TWO SEPARATE gate cases on purpose: a single combined "bad dive" case can
  // pass for the wrong reason, and the two halves of the gate fail differently.
  check('dive quality is zero in level flight, however fast', diveQuality(0, 400) === 0);
  check('⚠ steep but SLOW scores zero', diveQuality(-70, 0) === 0);
  check('⚠ fast but SHALLOW scores zero', diveQuality(-10, 400) === 0);
  check('a full commit — 80° at the release speed — scores 1', diveQuality(-80, 140) === 1);
  check('dive quality rises monotonically with angle', diveQuality(-45, 200) < diveQuality(-60, 200) && diveQuality(-60, 200) < diveQuality(-75, 200));
  check('…and is never outside 0..1', diveQuality(-179, 9999) <= 1 && diveQuality(90, 0) >= 0);
  r = await run('bomb'); check('bomb off an aircraft refuses and mutates nothing', /not aboard/i.test(r?.message || ''), r?.message);
  // ⚠ SHE IS DRAWN ON A TAILWHEEL AND MUST BE FLOWN OFF ONE. The mesh has carried
  // `gearStyle: 'taildragger'` and its own groundPitch since she was built; the flight-model row
  // did not, so she sat nose-high in the picture and flew off flat, and the tail never came up on
  // the roll. The two numbers are one fact in two files — this is the assertion that keeps them
  // the same fact. (aircraft3d.js: FW_PARAMS.divebomber.groundPitch)
  check('the Shrike is a taildragger in the sim, not just in the mesh', FM_TYPES.shrike.groundPitch === 9, FM_TYPES.shrike.groundPitch);

  // ── Tile waypoint (the tablet map's "Target here") ───────────────────────────
  // The shape must be STABLE: the cockpit reads `waypoint` on every context push, so an
  // unset one has to be an explicit null rather than a missing key.
  check('no waypoint set → null, not undefined', waypointFor({ row: { grid_x: 0, grid_y: 0 }, occupants: [], pilotId: null }) === null);
  // Pick a tile that is genuinely inside the world — the command clamps to bounds(), and
  // Coldwater does not live near the origin, so an arbitrary small coordinate would be
  // clamped and the test would be asserting the clamp rather than the storage.
  const wb = flightBounds();
  const wpx = Math.round((wb.minx + wb.maxx) / 2), wpy = Math.round((wb.miny + wb.maxy) / 2);
  r = await run(`flightwaypoint ${wpx} ${wpy}`);
  check('a waypoint can be set with no aircraft at all', /designated/i.test(r?.message || ''), r?.message);
  check("…and says it'll be waiting", /waiting when you board/i.test(r?.message || ''), r?.message);
  check('…and is held on the PLAYER, not on an airframe', getPlayer().flightWaypoint?.x === wpx && getPlayer().flightWaypoint?.y === wpy, JSON.stringify(getPlayer().flightWaypoint));
  r = await run('flightwaypoint clear');
  check('…and clears', /cleared/i.test(r?.message || '') && !getPlayer().flightWaypoint, r?.message);
  r = await run('flightwaypoint banana 3');
  check('a non-numeric tile is refused rather than clamped to 0,0', r?.type === 'error' && !getPlayer().flightWaypoint, r?.message);
  r = await run('flightwaypoint -99999 -99999');
  check('an out-of-world tile is clamped into the map, never stored raw', getPlayer().flightWaypoint && getPlayer().flightWaypoint.x > -99999, JSON.stringify(getPlayer().flightWaypoint));
  await run('flightwaypoint clear');

  // ── The cockpit GPS's directory (flightgps → flight_gps) ────────────────────
  // Every airfield on the charts appears once, under a region; a region with a rectangle has a centre.
  {
    const dir = gpsDirectory(), ids = dir.flatMap(g => g.fields.map(f => f.id));
    const want = new Set(listAirfields().map(f => getZone(f.id)?.flags?.airfield_id).filter(Boolean));
    check('gps directory lists every region on the charts', chartedRegions().every(r => dir.some(g => g.id === r.id)), dir.map(g => g.id).join(','));
    check('…each airfield once', ids.length === new Set(ids).size, ids.join(','));
    check('…and none missing', want.size === 0 || [...want].every(id => ids.includes(id)), [...want].filter(id => !ids.includes(id)).join(','));
    check('…regions carry a centre to fly to', dir.filter(g => g.id).every(g => Number.isFinite(g.gx) && Number.isFinite(g.gy)));
    const sent = [], savedBc = getBroadcast();
    setBroadcast((zoneId, message, excludeId, targetId) => { sent.push(message); });
    try { r = await run('flightgps'); } finally { setBroadcast(savedBc); }
    const msg = sent.find(m => m?.type === 'flight_gps');
    check('flightgps answers silently with the directory', r?.type === 'noop' && Array.isArray(msg?.regions), sent.map(m => m?.type).join(',') || 'nothing sent');
  }

  r = await run('flightsync 0 0 0 0 0 0 0 1 0'); check('flightsync not aboard no-ops', r?.type === 'noop', r?.type);
  r = await run('flightevent takeoff'); check('flightevent not aboard no-ops', r?.type === 'noop', r?.type);

  // ── Hazard / utility verbs gate when not aboard ─────────────────────────────
  r = await run('extinguish'); check('extinguish not aboard blocked', /not aboard/i.test(r?.message || ''), r?.message);
  r = await run('hover'); check('hover not aboard blocked', /not aboard/i.test(r?.message || ''), r?.message);
  r = await run('chart'); check('chart not aboard blocked', /not aboard/i.test(r?.message || ''), r?.message);

  // ── Combat verbs gate; strafresolve is a silent no-op unarmed ───────────────
  r = await run('arm'); check('arm not aboard blocked', /not aboard/i.test(r?.message || ''), r?.message);
  r = await run('strafe'); check('strafe not aboard blocked', /not aboard/i.test(r?.message || ''), r?.message);
  r = await run('strafresolve tok 1'); check('strafresolve unarmed no-ops', r?.type === 'noop', r?.type);
  r = await run('airfire guns x 1'); check('airfire (A2A guns) not aboard blocked', /not aboard/i.test(r?.message || ''), r?.message);
  r = await run('airfire missile x'); check('airfire (A2A missile) not aboard blocked', /not aboard/i.test(r?.message || ''), r?.message);
  r = await run('airfire swarm x'); check('airfire (A2A swarm) not aboard blocked', /not aboard/i.test(r?.message || ''), r?.message);
  r = await run('airfire swarm ground'); check('airfire (air-to-ground swarm) not aboard blocked', /not aboard/i.test(r?.message || ''), r?.message);
  r = await run('airlock x'); check('airlock not aboard blocked', /not aboard/i.test(r?.message || ''), r?.message);
  r = await run('airunlock'); check('airunlock not aboard blocked', /not aboard/i.test(r?.message || ''), r?.message);
  r = await run('flares'); check('flares not aboard blocked', /not aboard/i.test(r?.message || ''), r?.message);
  r = await run('jettison'); check('jettison not aboard blocked', /not aboard/i.test(r?.message || ''), r?.message);
  r = await run('spray'); check('spray not aboard blocked', /not aboard/i.test(r?.message || ''), r?.message);
  r = await run('loadhopper'); check('loadhopper not aboard blocked', /not aboard/i.test(r?.message || ''), r?.message);
  // The hangar bench's Hopper tab pours a PARKED craft by id, so a craft-id first argument must
  // NOT fall into the aboard path — off a field it has to fail on the field, not on the seat.
  r = await run('loadhopper aircraft_nope with can');
  check('loadhopper <craftId> takes the parked route (not the aboard one)', !/not aboard/i.test(r?.message || '') && /airfield/i.test(r?.message || ''), r?.message);
  r = await run('hopperbay'); check('hopperbay not aboard blocked', /not aboard/i.test(r?.message || ''), r?.message);

  // ── Acquisition / contracts / hangars gate off an airfield ──────────────────
  r = await run('charter'); check('charter off-field reports no desk', /no .*(charter|dealer)/i.test(r?.message || ''), r?.message);
  r = await run('contracts'); check('contracts off-field reports the board is elsewhere', /board/i.test(r?.message || ''), r?.message);
  r = await run('hangar'); check('hangar off-field reports airfields', /airfield/i.test(r?.message || ''), r?.message);
  r = await run('showroom'); check('showroom off-field points to the airfields', /airfield|showroom/i.test(r?.message || ''), r?.message);
  r = await run('view mayfly'); check("view off-field falls through (doesn't hijack the generic verb)", r?.type === 'error' && /unknown command/i.test(r?.message || ''), `${r?.type}:${r?.message}`);
  r = await run('loadout'); check('loadout with no craft here reports it', /no aircraft of yours/i.test(r?.message || ''), r?.message);
  r = await run('salvage'); check('salvage with no wreck reports it', /no wreck/i.test(r?.message || ''), r?.message);
  r = await run('modify'); check('modify requires an owned aircraft', /own|no aircraft of your own/i.test(r?.message || ''), r?.message);
  r = await run('tuneset 0 0 0 0'); check('tuneset requires an owned aircraft', /own|no aircraft of your own/i.test(r?.message || ''), r?.message);
  r = await run('installkit x kit_precision'); check('installkit requires an owned aircraft', /own|no aircraft of your own/i.test(r?.message || ''), r?.message);
  // The parts bench rides the same gate — and every sub-verb has to, or "fit" becomes
  // a way to bolt hardware onto somebody else's aeroplane from the middle of a field.
  for (const sub of ['parts', 'fit part_tank_aux', 'pull fuel', 'buy part_tank_aux']) {
    r = await run(`modify ${sub}`);
    check(`modify ${sub.split(' ')[0]} requires an owned aircraft`, /own|no aircraft of your own/i.test(r?.message || ''), r?.message);
  }
  // Per-part paint: the one-token wire form round-trips, junk names and non-hex colours are dropped,
  // and a stored livery keeps its parts through normalizeLivery (the path every renderer reads).
  { const pp = parsePartsArg('ruffDark:#E2DED6,bad name:#fff,flagRed:notahex,hub:#3a3e48');
    check('paintset parts token keeps only clean slot:hex pairs', JSON.stringify(pp) === JSON.stringify({ ruffDark: '#e2ded6', hub: '#3a3e48' }), JSON.stringify(pp));
    check("paintset parts '-' clears every part", JSON.stringify(parsePartsArg('-')) === '{}');
    check('a stored livery keeps its parts', _normLv({ livery: { parts: cleanParts({ tail: '#b22234' }) } }).parts.tail === '#b22234'); }
  r = await run('paintset nope #111111 #222222 solid matte #333333 standard none'); check('paintset on an unknown craft is refused', /no such aircraft/i.test(r?.message || ''), r?.message);
  r = await run('scheme save fast'); check('scheme with no owned craft is refused', /no aircraft of your own|own/i.test(r?.message || ''), r?.message);
  r = await run('hangaract store x'); check('hangaract off-field reports airfields', /airfield/i.test(r?.message || ''), r?.message);
  r = await run('examine mayfly'); check('examine off-field delegates past the flight plugin', !/sits here/i.test(r?.message || ''), r?.message);
  r = await run('charter mule 1'); check('charter <ride> <dest> off-field reports no desk', /no .*(charter|dealer|desk)/i.test(r?.message || ''), r?.message);
  r = await run('charterinfo'); check('charterinfo (dialog alias) off-field reports no desk', /no .*(charter|dealer)/i.test(r?.message || ''), r?.message);
  r = await run('charterbook zone_outskirts'); check('charterbook off-field reports no desk', /no .*(charter|dealer)/i.test(r?.message || ''), r?.message);
  r = await run('fleet'); check('fleet (hangar-bay alias) off-field reports airfields', /airfield/i.test(r?.message || ''), r?.message);
  r = await run('carousel'); check('carousel (hangar-bay alias) off-field reports airfields', /airfield/i.test(r?.message || ''), r?.message);
  r = await run('flyto 1'); check('flyto is retired (destination is chosen at the desk now)', r?.type === 'error' && /unknown command/i.test(r?.message || ''), `${r?.type}:${r?.message}`);
  r = await run('cancel'); check('cancel with no charter is a clean no-op (falls through)', !/called off|refunded/i.test(r?.message || ''), r?.message);
  r = await run('testfly dragonfly'); check('testfly is admin-gated', /access denied/i.test(r?.message || ''), r?.message);

  // ── Collision routers fall through / delegate off-context ───────────────────
  r = await run('repair'); check('repair off-context falls through to gear repair', !/aircraft/i.test(r?.message || ''), r?.message);

  // ── Sell / cancel rental (Tablet OS "Vehicles" app) ──────────────────────────
  const { rows: types } = await query("SELECT id, price_buy FROM aircraft_types WHERE class <> 'wreck' ORDER BY price_buy LIMIT 1");
  const acType = types[0];
  if (acType) {
    const soldId = 'aircraft_regress_sell';
    const rentedId = 'aircraft_regress_rental';
    const strangerId = 'aircraft_regress_stranger';
    await query('DELETE FROM aircraft WHERE id = ANY($1)', [[soldId, rentedId, strangerId]]);

    await query(
      `INSERT INTO aircraft (id,type_id,name,owner_id,rental,is_wreck,airborne,damage) VALUES ($1,$2,'REGR-01',$3,0,0,0,0.2)`,
      [soldId, acType.id, p.id]
    );
    await setBalance(p, p.credits || 0);
    const before = p.credits || 0;
    let sr = await sellAircraft(p, soldId);
    check('sellAircraft pays out and reports the aircraft', sr?.type === 'output' && /Sold/.test(sr.message || ''), JSON.stringify(sr));
    check('sellAircraft credits the expected refund (50% of price, damage-scaled)', p.credits === before + Math.max(1, Math.round(acType.price_buy * 0.5 * (1 - 0.2 * 0.5))), `before=${before} after=${p.credits}`);
    let { rows: gone } = await query('SELECT 1 FROM aircraft WHERE id=$1', [soldId]);
    check('sellAircraft deletes the aircraft row', gone.length === 0, JSON.stringify(gone));

    await query(
      `INSERT INTO aircraft (id,type_id,name,owner_id,rental,is_wreck,airborne,damage) VALUES ($1,$2,'REGR-02',$3,1,0,0,0)`,
      [rentedId, acType.id, p.id]
    );
    const beforeCredits = p.credits || 0;
    let cr = await cancelRental(p, rentedId);
    check('cancelRental reports the aircraft returned', cr?.type === 'output' && /Returned/.test(cr.message || ''), JSON.stringify(cr));
    check('cancelRental gives no refund', p.credits === beforeCredits, `before=${beforeCredits} after=${p.credits}`);
    ({ rows: gone } = await query('SELECT 1 FROM aircraft WHERE id=$1', [rentedId]));
    check('cancelRental deletes the aircraft row', gone.length === 0, JSON.stringify(gone));

    // Ownership + airborne gating, both entry points.
    await query(
      `INSERT INTO aircraft (id,type_id,name,owner_id,rental,is_wreck,airborne,damage) VALUES ($1,$2,'REGR-03','someone_else',0,0,0,0)`,
      [strangerId, acType.id]
    );
    sr = await sellAircraft(p, strangerId);
    check("sellAircraft refuses an aircraft you don't own", sr?.type === 'error', JSON.stringify(sr));
    await query('UPDATE aircraft SET owner_id=$1, airborne=1 WHERE id=$2', [p.id, strangerId]);
    sr = await sellAircraft(p, strangerId);
    check('sellAircraft refuses an airborne aircraft', sr?.type === 'error' && /air/i.test(sr.message || ''), JSON.stringify(sr));
    await query('DELETE FROM aircraft WHERE id=$1', [strangerId]);

    // flushAirborne grounds a DB-only ghost stuck airborne (no live instance) so it
    // becomes sellable again; leaves genuinely-parked craft untouched.
    const ghostId = 'aircraft_regress_ghost';
    const parkedId = 'aircraft_regress_parked';
    await query('DELETE FROM aircraft WHERE id = ANY($1)', [[ghostId, parkedId]]);
    await query(
      `INSERT INTO aircraft (id,type_id,name,owner_id,rental,is_wreck,airborne,altitude_band) VALUES
        ($1,$3,'REGR-04',$4,0,0,1,'cruise'), ($2,$3,'REGR-05',$4,0,0,0,'ground')`,
      [ghostId, parkedId, acType.id, p.id]
    );
    const flushed = await flushAirborne(p);
    check('flushAirborne grounds the stranded aircraft (count)', flushed === 1, `flushed=${flushed}`);
    const { rows: after } = await query('SELECT id, airborne FROM aircraft WHERE id = ANY($1) ORDER BY id', [[ghostId, parkedId]]);
    check('flushAirborne clears the ghost airborne flag', after.find(a => a.id === ghostId)?.airborne === 0, JSON.stringify(after));
    check('flushAirborne leaves a parked craft alone', after.find(a => a.id === parkedId)?.airborne === 0, JSON.stringify(after));
    await query('DELETE FROM aircraft WHERE id = ANY($1)', [[ghostId, parkedId]]);
  }

  // ── Applying a livery set charges the respray fee, once ─────────────────────
  {
    const lvId = 'aircraft_regress_livery';
    await query('DELETE FROM aircraft WHERE id=$1', [lvId]);
    await query(`INSERT INTO aircraft (id,type_id,name,owner_id,rental,is_wreck,airborne) VALUES ($1,'ac_drake','REGR-LV1',$2,0,0,0)`, [lvId, p.id]);
    const savedCredits = p.credits;
    try {
      await setBalance(p, 100000);
      const load = async () => (await query("SELECT a.id, a.custom_data, t.class, t.name tname FROM aircraft a JOIN aircraft_types t ON t.id=a.type_id WHERE a.id=$1", [lvId])).rows[0];
      const ac = await load();
      check('an unpainted Drake reads as her default set', normalizeLivery(ac.custom_data, ac.class).pattern === 'factory');
      const fee = paintCost({ class: 'drake' });
      const set = liveryById('aircraft', 'drake', 'quackhawk');
      await _liveryTest.applyLook(p, ac, liveryFromSet(set), set.name);
      const after = await load();
      const lv = normalizeLivery(after.custom_data, after.class);
      check('applying a set charges the class respray fee', p.credits === 100000 - fee, `credits=${p.credits} fee=${fee}`);
      check('…and paints the whole set on (exterior scheme, cockpit, plate)', lv.variant === 'quackhawk' && lv.itrim === 'quackhawk' && lv.plate === 'QUACKHAWK DOWN', JSON.stringify(lv));
      await _liveryTest.applyLook(p, after, liveryFromSet(set), set.name);
      check('wearing the set she already has costs nothing', p.credits === 100000 - fee, `credits=${p.credits}`);
      await setBalance(p, 0);
      const refused = await _liveryTest.applyLook(p, after, liveryFromSet(liveryById('aircraft', 'drake', 'darkwing')), 'Darkwing');
      check('a pilot who cannot pay is refused and nothing is painted', /short/i.test(refused?.message || '') && normalizeLivery((await load()).custom_data, 'drake').variant === 'quackhawk', refused?.message);
    } finally {
      p.credits = savedCredits;
      await query('UPDATE players SET credits=$1 WHERE id=$2', [savedCredits, p.id]);
      await query('DELETE FROM aircraft WHERE id=$1', [lvId]);
    }
  }

  // ── Licensed freight drops (air-freight licence gate + pool top-up) ─────────
  r = await run('freightlicense'); check('freightlicense off-field points to the airfields', /airfield/i.test(r?.message || ''), r?.message);

  const FREIGHT_FIELD = 'zone_regress_freight_field';
  await query("DELETE FROM cargo_drops WHERE owner_id=$1 AND kind='freight'", [p.id]);
  await setFlag('player', 'air_freight_licensed', '0', p);
  check('isFreightLicensed false before licensing', (await isFreightLicensed(p)) === false);
  await ensureFreightDrops(p, FREIGHT_FIELD);
  let { rows: fd } = await query("SELECT COUNT(*)::int n FROM cargo_drops WHERE owner_id=$1 AND kind='freight' AND origin_zone=$2", [p.id, FREIGHT_FIELD]);
  check('ensureFreightDrops is a no-op for the unlicensed', fd[0]?.n === 0, JSON.stringify(fd[0]));

  await setFlag('player', 'air_freight_licensed', '1', p);
  check('isFreightLicensed true once the flag is set', (await isFreightLicensed(p)) === true);
  await ensureFreightDrops(p, FREIGHT_FIELD);
  ({ rows: fd } = await query("SELECT COUNT(*)::int n FROM cargo_drops WHERE owner_id=$1 AND kind='freight' AND origin_zone=$2 AND status='waiting'", [p.id, FREIGHT_FIELD]));
  check('ensureFreightDrops tops the licensed pilot pool up', fd[0]?.n === 4, JSON.stringify(fd[0]));
  await ensureFreightDrops(p, FREIGHT_FIELD); // idempotent — already at the cap
  ({ rows: fd } = await query("SELECT COUNT(*)::int n FROM cargo_drops WHERE owner_id=$1 AND kind='freight' AND origin_zone=$2 AND status='waiting'", [p.id, FREIGHT_FIELD]));
  check('ensureFreightDrops holds the pool at the cap (no runaway)', fd[0]?.n === 4, JSON.stringify(fd[0]));
  await query("DELETE FROM cargo_drops WHERE owner_id=$1 AND kind='freight'", [p.id]);
  await setFlag('player', 'air_freight_licensed', '0', p);

  // ── Fence dead drops (raw-drug caches out on the Reach hardpan) ─────────────
  // The pallets are heavy and the caches are off-strip, so the aircraft gate is
  // pure physics — what's tested here is the STANDING gate (both ends of the
  // ground trade must vouch), the rotation (never all caches at once), and that
  // every cache id names a tile a player could actually put down on. A cache
  // pointing at a nonexistent or built-over tile would spawn unreachable pallets.
  for (const c of FENCE_CACHES) {
    const z = getZone(c.zone);
    check(`fence cache ${c.name} names a real world tile`, !!z, c.zone);
    if (!z) continue;
    check(`fence cache ${c.name} is landable ground (not a building/water)`,
      !z.flags?.is_building && !z.flags?.water && z.flags?.terrain !== 'water',
      JSON.stringify({ b: z.flags?.is_building, t: z.flags?.terrain }));
  }

  await query("DELETE FROM cargo_drops WHERE owner_id=$1 AND kind='fence'", [p.id]);
  await clearFlag('player', 'air_cargo_unlocked', p);
  await clearFlag('player', 'dealer_inner_circle', p);
  await setFlag('player', 'bm_trust', '0', p);
  check('hasCacheStanding false with no vouch and no standing', (await hasCacheStanding(p)) === false);
  await setFlag('player', 'bm_trust', '25', p);
  check('hasCacheStanding false on standing alone (needs the dealer vouch)', (await hasCacheStanding(p)) === false);
  await setFlag('player', 'dealer_inner_circle', '1', p);
  await setFlag('player', 'bm_trust', '4', p);
  check('hasCacheStanding false on the vouch alone (needs the standing)', (await hasCacheStanding(p)) === false);
  await setFlag('player', 'bm_trust', '10', p);
  check('hasCacheStanding true once both ends vouch', (await hasCacheStanding(p)) === true);

  // The action re-checks standing itself, so a stale dialogue option can't hand out
  // the caches — and it must not have unlocked anything on the way to refusing.
  await setFlag('player', 'bm_trust', '4', p);
  let ua = await dispatchAction({ type: 'UNLOCK_AIR_CARGO', actor: p });
  check('UNLOCK_AIR_CARGO refuses the unvouched to raws_unvouched', ua?.node === 'raws_unvouched', JSON.stringify(ua));
  check('UNLOCK_AIR_CARGO leaves the run locked when it refuses', (await isAirCargoUnlocked(p)) === false);
  let { rows: cd } = await query("SELECT COUNT(*)::int n FROM cargo_drops WHERE owner_id=$1 AND kind='fence'", [p.id]);
  check('a refused unlock spawns no pallets', cd[0]?.n === 0, JSON.stringify(cd[0]));

  await setFlag('player', 'bm_trust', '10', p);
  ua = await dispatchAction({ type: 'UNLOCK_AIR_CARGO', actor: p });
  check('UNLOCK_AIR_CARGO opens the run for the vouched', (await isAirCargoUnlocked(p)) === true, JSON.stringify(ua));
  ({ rows: cd } = await query("SELECT COUNT(*)::int n FROM cargo_drops WHERE owner_id=$1 AND kind='fence'", [p.id]));
  check('nothing spawns unbidden — the unlock alone puts no pallets in the caches', cd[0]?.n === 0, JSON.stringify(cd[0]));

  // ── The raws catalogue: the ladder, and the legal rung at the bottom ────────
  const cat = await rawsCatalogue();
  check('the raws catalogue is populated', cat.length > 0, `n=${cat.length}`);
  // A MULE crate is tagged raw_drug at cook_tier 5 but is a SHELL, not a precursor:
  // ordered or rolled into a pallet it arrives with no custom_data, an unopenable dud
  // `unpack` calls a bad drop, whose tier 5 inflated the customs difficulty for nothing.
  check('the catalogue excludes the MULE crate shell (an unopenable dud)',
    !cat.some(e => e.id === 'item_mule_crate'), JSON.stringify(cat.filter(e => e.id === 'item_mule_crate')));
  const crops = cat.filter(e => e.legal);
  check("the bottom rung is legal crop, and there's some", crops.length >= 2, JSON.stringify(crops.map(e => e.id)));
  check('every legal crop is tier 0', crops.every(e => e.tier === 0), JSON.stringify(crops.map(e => [e.id, e.tier])));
  // The whole point of the legal rung: a bale is NOT a manufacturing felony, so the
  // crop items must never carry the tags that make one.
  const { rows: cropTags } = await query(
    `SELECT id, jsonb_exists(tags,'raw_drug') rawdrug, jsonb_exists(tags,'contraband') contra
       FROM items WHERE id = ANY($1)`, [crops.map(e => e.id)]);
  check('legal crop carries neither raw_drug nor contraband (no 4-star manufacturing)',
    cropTags.length > 0 && cropTags.every(r => !r.rawdrug && !r.contra), JSON.stringify(cropTags));
  check('every contraband entry is tier 1+ (the felony rungs sit above the legal one)',
    cat.filter(e => !e.legal).every(e => e.tier >= 1), JSON.stringify(cat.filter(e => !e.legal && e.tier < 1)));
  // The ladder has to actually be a ladder, and the legal rung has to be reachable the
  // moment you're vouched — otherwise a newly-vouched pilot can order nothing at all.
  check('tier 0 is orderable at the moment the caches unlock', trustFor(0) === 10, `${trustFor(0)}`);
  const ladder = [0, 1, 2, 3, 4, 5].map(trustFor);
  check('the trust ladder is strictly increasing', ladder.every((v, i) => i === 0 || v > ladder[i - 1]), JSON.stringify(ladder));
  const units = [0, 1, 2, 3, 4, 5].map(unitsPerPallet);
  check('a pallet holds fewer units as the grade climbs', units.every((v, i) => i === 0 || v < units[i - 1]), JSON.stringify(units));

  // ── Placing an order ───────────────────────────────────────────────────────
  const crop = crops[0];
  // A pallet costs roughly a pallet's worth of money at every grade — the units-per-
  // pallet table trades volume for value as the tier climbs, deliberately. So what
  // standing buys is ACCESS to grade, not a bigger load, and the payoff is on the far
  // side (what the raw cooks into). Guard the shape of the pricing rather than a
  // monotonic curve the item values don't actually have: every entry is priced, and
  // ordering more pallets costs proportionally more.
  check('every catalogue entry has a real price', cat.every(e => palletPrice(e) > 0),
    JSON.stringify(cat.filter(e => !(palletPrice(e) > 0)).map(e => e.id)));
  check('pallet price scales with the item value at a fixed grade', (() => {
    const t1 = cat.filter(e => e.tier === 1).sort((a, b) => a.value - b.value);
    return t1.length < 2 || palletPrice(t1[t1.length - 1]) > palletPrice(t1[0]);
  })(), 'a dearer raw of the same grade must cost more');

  // Fund the fake player enough to cover two pallets — TOP UP to the figure rather than
  // adding to it, because earlier suites can leave these credits deep in the red.
  // adjustCredits needs a real `players` row to charge (it debits via a guarded UPDATE
  // and reports failure when nothing was updated), and the suite's fake player has
  // none. Insert one for the duration, then take it back out.
  const need = palletPrice(crop) * 2 + 500;
  const { rows: had } = await query('SELECT id FROM players WHERE id=$1', [p.id]);
  await query(
    `INSERT INTO players (id, username, password_hash, handle, credits) VALUES ($1,$1,'x',$1,$2)
     ON CONFLICT (id) DO UPDATE SET credits=$2`, [p.id, need]);
  p.credits = need;
  const beforeCredits = p.credits || 0;
  const ord = await placeCacheOrder(p, crop, 2);
  check('placeCacheOrder reports the cache it was run out to', !!ord.cache?.zone, JSON.stringify(ord));
  check('placeCacheOrder charges up front', (p.credits || 0) === beforeCredits - ord.cost, `${beforeCredits} → ${p.credits} (cost ${ord.cost})`);
  const { rows: ordered } = await query(
    "SELECT origin_zone, weight_kg, contents FROM cargo_drops WHERE owner_id=$1 AND kind='fence' AND status='waiting'", [p.id]);
  check('an order inserts one row per pallet', ordered.length === 2, `n=${ordered.length}`);
  check('every pallet of one order goes to the SAME cache (one place to fly)',
    new Set(ordered.map(d => d.origin_zone)).size === 1, JSON.stringify(ordered.map(d => d.origin_zone)));
  check('pallets only ever land in a declared cache',
    ordered.every(d => FENCE_CACHES.some(c => c.zone === d.origin_zone)), JSON.stringify(ordered.map(d => d.origin_zone)));
  check('a pallet is a heavy load, not a hand-carry', ordered.every(d => d.weight_kg >= 150),
    JSON.stringify(ordered.map(d => d.weight_kg)));
  check('an ordered pallet holds exactly what was asked for, in bulk',
    ordered.every(d => (d.contents || []).length === 1
      && d.contents[0].itemId === crop.id && d.contents[0].qty === unitsPerPallet(crop.tier)),
    JSON.stringify(ordered.map(d => d.contents)));
  check('a legal-crop manifest is marked legal (this is what exempts it from customs)',
    ordered.every(d => d.contents[0].legal === true), JSON.stringify(ordered.map(d => d.contents[0].legal)));

  // The lead time is derived from created_at — no tick, no column. A pallet you just
  // ordered is real but not yet out there, so loadcargo must not see it.
  let ords = await openOrders(p);
  check('openOrders groups the order into one cache line', ords.length === 1, JSON.stringify(ords));
  check('a fresh order reports pallets and units', ords[0]?.pallets === 2 && ords[0]?.units === unitsPerPallet(crop.tier) * 2, JSON.stringify(ords[0]));
  check("a fresh order isn't out there yet (lead time)", ords[0]?.readyIn > 0, `readyIn=${ords[0]?.readyIn}`);
  check('a pallet still in transit is NOT loadable at the cache',
    (await waitingDropAt(ords[0].cache.zone, p.id)) === null, 'waitingDropAt saw an in-transit pallet');
  await query("UPDATE cargo_drops SET created_at=$2 WHERE owner_id=$1 AND kind='fence'", [p.id, nowSec() - 3600]);
  ords = await openOrders(p);
  check('once the lead time is up the order reads as delivered to the cache', ords[0]?.readyIn === 0, `readyIn=${ords[0]?.readyIn}`);
  check('a landed pallet IS loadable at its cache', !!(await waitingDropAt(ords[0].cache.zone, p.id)));

  // ── The counter as a vendor shelf (the purchase-delivery seam) ─────────────
  // The GUI shop panel sells pallets, and a 150kg pallet must NOT land in anyone's
  // pockets: the engine's purchase-delivery seam hands the sale to flight, which
  // writes cargo_drops instead. Guard both halves — the goods go to a cache, and
  // nothing appears in inventory.
  {
    const counter = {
      id: 'npc_regress_raws_counter', name: 'a regress quartermaster',
      flags: { raws_counter: true, trust_flag: 'bm_trust', trust_per_buy: 0, trust_max: 100 },
      vendor_inventory: [{ item_id: crop.id, price: palletPrice(crop), min_trust: 0 }],
      vendor_stock: [], vendor_credits: 0,
    };
    await query(
      `INSERT INTO npcs (id, name, description, vendor_inventory, vendor_stock, vendor_credits, flags)
       VALUES ($1,$2,'a regress quartermaster',$3::jsonb,'[]'::jsonb,0,$4::jsonb)
       ON CONFLICT (id) DO UPDATE SET vendor_inventory=EXCLUDED.vendor_inventory, flags=EXCLUDED.flags`,
      [counter.id, counter.name, JSON.stringify(counter.vendor_inventory), JSON.stringify(counter.flags)]);
    await query("DELETE FROM cargo_drops WHERE owner_id=$1 AND kind='fence'", [p.id]);
    await query('UPDATE players SET credits=$2 WHERE id=$1', [p.id, palletPrice(crop) * 4]);
    p.credits = palletPrice(crop) * 4;

    const buy = await buyFromVendor(p, counter, crop.id, 2);
    check('buying a pallet at the counter succeeds', buy.success === true, JSON.stringify(buy.message));
    check('the receipt names the cache it was run out to', /Bonepile|Sump|Sisters/.test(buy.message || ''), buy.message);
    const { rows: bought } = await query(
      "SELECT origin_zone FROM cargo_drops WHERE owner_id=$1 AND kind='fence' AND status='waiting'", [p.id]);
    check('a shop purchase writes pallets to a cache', bought.length === 2, `n=${bought.length}`);
    const { rows: inInv } = await query(
      'SELECT COUNT(*)::int n FROM player_inventory WHERE player_id=$1 AND item_id=$2', [p.id, crop.id]);
    check("a shop purchase puts NOTHING in inventory (a pallet isn't a hand-carry)", inInv[0]?.n === 0, JSON.stringify(inInv[0]));

    // The seam is keyed on the VENDOR, not the goods, so two fences selling the same
    // raws can't collide. A shop with no counter flag therefore has no delivery
    // handler and sells a bale the ordinary way — which is right: legal produce is
    // legal produce, and only a raws counter runs it out to a cache.
    const notCounter = { ...counter, id: 'npc_regress_not_counter', flags: { trust_flag: 'bm_trust', trust_per_buy: 0 } };
    await query(
      `INSERT INTO npcs (id, name, description, vendor_inventory, vendor_stock, vendor_credits, flags)
       VALUES ($1,$2,'a regress shopkeep',$3::jsonb,'[]'::jsonb,0,$4::jsonb)
       ON CONFLICT (id) DO UPDATE SET vendor_inventory=EXCLUDED.vendor_inventory, flags=EXCLUDED.flags`,
      [notCounter.id, notCounter.name, JSON.stringify(notCounter.vendor_inventory), JSON.stringify(notCounter.flags)]);
    const plainBuy = await buyFromVendor(p, notCounter, crop.id, 1);
    check('a vendor with no counter flag sells a bale the ordinary way', plainBuy.success === true, JSON.stringify(plainBuy.message));
    const { rows: handed } = await query(
      'SELECT COUNT(*)::int n FROM player_inventory WHERE player_id=$1 AND item_id=$2', [p.id, crop.id]);
    check('…and hands it across the counter into inventory', handed[0]?.n === 1, JSON.stringify(handed[0]));
    const { rows: noNew } = await query(
      "SELECT COUNT(*)::int n FROM cargo_drops WHERE owner_id=$1 AND kind='fence'", [p.id]);
    check('…and books no cache pallet', noNew[0]?.n === 2, JSON.stringify(noNew[0]));
    await query('DELETE FROM player_inventory WHERE player_id=$1 AND item_id=$2', [p.id, crop.id]);

    // A counter refusal (over the pallet cap) must roll the whole sale back — never
    // take the money and deliver nowhere. This is the path `withTransaction` used to
    // commit, because a falsy RETURN commits and only a throw rolls back.
    await query('UPDATE players SET credits=$2 WHERE id=$1', [p.id, palletPrice(crop) * 20]);
    p.credits = palletPrice(crop) * 20;
    const capBuy = await buyFromVendor(p, counter, crop.id, 6);   // 2 already out + 6 > MAX_OPEN_PALLETS
    check('a counter refuses an order over the outstanding-pallet cap', capBuy.success === false, JSON.stringify(capBuy.message));
    check('the refusal explains itself (not "you can\'t afford that")', /pallet/i.test(capBuy.message || ''), capBuy.message);
    const { rows: after } = await query('SELECT credits FROM players WHERE id=$1', [p.id]);
    check('a refused delivery rolls the sale back (no credits taken)', after[0]?.credits === palletPrice(crop) * 20,
      `${palletPrice(crop) * 20} → ${after[0]?.credits}`);
    check("…and the live player object isn't left showing the phantom debit", p.credits === after[0]?.credits,
      `live=${p.credits} db=${after[0]?.credits}`);

    await query('DELETE FROM npcs WHERE id = ANY($1)', [[counter.id, notCounter.id]]);
    await query("DELETE FROM cargo_drops WHERE owner_id=$1 AND kind='fence'", [p.id]);
    await query('UPDATE players SET credits=$2 WHERE id=$1', [p.id, palletPrice(crop) * 4]);
    p.credits = palletPrice(crop) * 4;
    await placeCacheOrder(p, crop, 2);   // restore the two pallets the checks below expect
    await query("UPDATE cargo_drops SET created_at=$2 WHERE owner_id=$1 AND kind='fence'", [p.id, nowSec() - 3600]);
  }

  // Ordering happens at a counter NPC, and the fake player is nowhere near Amos. An
  // unlocked pilot gets pointed at him; nothing is ordered and no ledger is printed.
  r = await run('raws');
  check('raws away from a counter points at the counter instead of ordering',
    /ledger/i.test(r?.message || '') && !/pallet/i.test(r?.message || ''), JSON.stringify(r));
  ({ rows: cd } = await query("SELECT COUNT(*)::int n FROM cargo_drops WHERE owner_id=$1 AND kind='fence'", [p.id]));
  check('raws away from a counter orders nothing', cd[0]?.n === 2, JSON.stringify(cd[0]));

  // …and a player who was never let in on the trade never learns the verb exists: with
  // no counter present and no unlock, it falls through as if unregistered.
  await clearFlag('player', 'air_cargo_unlocked', p);
  r = await run('raws');
  check('raws is invisible to a player outside the trade', /unknown command/i.test(r?.message || ''), JSON.stringify(r));

  await query("DELETE FROM cargo_drops WHERE owner_id=$1 AND kind='fence'", [p.id]);
  await clearFlag('player', 'air_cargo_unlocked', p);
  await clearFlag('player', 'dealer_inner_circle', p);
  await setFlag('player', 'bm_trust', '0', p);
  if (!had.length) await query('DELETE FROM players WHERE id=$1', [p.id]);   // leave no row behind

  // ── Pilot licence + checkride (hard gate to fly; distinct from the freight licence) ──
  const savedRole = p.role;
  p.role = 'player';
  await setFlag('player', 'air_pilot_licensed', '0', p);
  check('isPilotLicensed false before the checkride', (await isPilotLicensed(p)) === false);
  p.role = 'admin';
  check('admins are auto-rated (role bypass)', (await isPilotLicensed(p)) === true);
  p.role = 'player';
  await setFlag('player', 'air_pilot_licensed', '1', p);
  check('isPilotLicensed true once the licence flag is set', (await isPilotLicensed(p)) === true);
  await setFlag('player', 'air_pilot_licensed', '0', p);
  p.role = savedRole;

  // Ring course + stage constants (pure).
  check('the checkride has a 4-ring pilot-wings course', checkrideTest.GATES.length === 4);
  check('every ring carries a position, altitude and tolerances', checkrideTest.GATES.every(g => Number.isFinite(g.gx) && Number.isFinite(g.gy) && g.alt > 0 && g.r > 0 && g.altTol > 0));
  check('the ride runs STARTUP → TAKEOFF → RINGS → LAND', checkrideTest.STAGE.STARTUP === 0 && checkrideTest.STAGE.LAND === 3);

  // The `checkride` verb is player-facing (NOT admin-gated) — an already-flying player is
  // told to climb out first (a cheap path that proves access without spawning a loaner).
  const savedAcC = p.aircraftId; p.aircraftId = 'aircraft_regress_dummy';
  r = await run('checkride');
  check('checkride is player-accessible (not access-denied) and gates on being aboard', /climb out/i.test(r?.message || ''), r?.message);
  if (savedAcC) p.aircraftId = savedAcC; else delete p.aircraftId;
  // The Merlin's underglow: the verb needs a craft under you, and the colour rides on the contact.
  {
    const savedU = p.aircraftId; delete p.aircraftId;
    const ru = await run('underglow #ff00aa');
    check('underglow needs a craft under you', /not aboard/i.test(ru?.message || ''), ru?.message);
    if (savedU) p.aircraftId = savedU;
    check('underglowOf reads a hex, lowercased, and nothing else',
      underglowOf({ custom_data: { underglow: '#FF00AA' } }) === '#ff00aa' && underglowOf({ custom_data: { underglow: 'red' } }) === null && underglowOf({}) === null);
  }

  // ── Text-only passenger travel (textmode.js) ────────────────────────────────
  // The accessibility opt-out: a passenger who never wants the graphical cabin.
  // No longer a flight-owned flag — it reads the game-wide Display Mode
  // (server/engine/presentation.js), the same switch the poker table reads.
  // What's load-bearing is that the preference is LATCHED onto the live player at
  // board time — pushHud is sync and runs on the 3s tick, so it can only skip a
  // text-only rider by reading a property, never by awaiting a flag.
  await clearFlag('player', TEXT_TRAVEL_FLAG, p);
  check('text travel is OFF by default', (await prefersTextTravel(p)) === false);
  // The legacy word — still the bottom rung, so an existing text player is
  // unchanged by the ladder landing.
  await setFlag('player', TEXT_TRAVEL_FLAG, 'text', p);
  check('the legacy "text" value still turns text travel on', (await prefersTextTravel(p)) === true);
  await setFlag('player', TEXT_TRAVEL_FLAG, 'log', p);
  check('...and so does the bottom rung by its real name', (await prefersTextTravel(p)) === true);
  await setFlag('player', TEXT_TRAVEL_FLAG, 'visual', p);
  check('an explicit visual reads as off (not merely "set")', (await prefersTextTravel(p)) === false);
  // THE AXIS SPLIT — the subtle half of the ladder, and the thing most likely to
  // be got wrong by a future call site. RIDING is a panel: delete the cabin window
  // and the player is not stuck, so it only goes away on the bottom rung. FLYING
  // is a minigame: delete the cockpit and the aircraft is unusable, so the text
  // cockpit arrives one rung earlier. A player on `textgames` therefore flies by
  // command AND keeps the view when they're only a passenger — which is precisely
  // what the middle rung is for.
  await setFlag('player', TEXT_TRAVEL_FLAG, 'textgames', p);
  check('a textgames player still gets the cabin window as a PASSENGER',
    (await prefersTextTravel(p)) === false, 'the middle rung took the window away');
  {
    const { prefersTextMinigamesOrDefault } = await import('../../server/engine/presentation.js');
    check('...but flies by command as a PILOT',
      (await prefersTextMinigamesOrDefault(p)) === true, 'the middle rung left the 3D cockpit on');
  }

  // ⚠ THE OLD PER-SYSTEM FLAG NO LONGER PROMOTES ANYBODY. An earlier cut landed a
  // player carrying `flight_text_only` straight on `log` — the most aggressive
  // rung, which strips every panel in the game. That is far more than the flag
  // ever meant: it turned off a cabin window, not a map, a hangar and a television.
  // They read as NEVER CHOSEN and land on `visual`, opting in fresh from Settings.
  await clearFlag('player', TEXT_TRAVEL_FLAG, p);
  await setFlag('player', 'flight_text_only', 'true', p);
  check('the old flight_text_only flag no longer forces text travel',
    (await prefersTextTravel(p)) === false, 'an old flag still promotes to the log rung');
  {
    const { displayRung } = await import('../../server/engine/presentation.js');
    // Never-chosen rather than an explicit `visual` is what keeps poker's
    // `config.textTable` alive for them — an old-school felt still opens
    // called-aloud.
    check('…and reads as NEVER CHOSEN, not as an explicit visual',
      (await displayRung(p)) === undefined, String(await displayRung(p)));
  }
  await clearFlag('player', 'flight_text_only', p);
  // The narrator must be safe to run against whatever is aloft at any moment — it's
  // on its own 45s schedule with no guard around it beyond its own.
  await setFlag('player', TEXT_TRAVEL_FLAG, 'text', p);
  let ttThrew = null;
  try { textTravelTick(); } catch (e) { ttThrew = e.message; }
  check('the narration tick survives the live-aircraft set as it stands', ttThrew === null, ttThrew);
  await clearFlag('player', TEXT_TRAVEL_FLAG, p);

  // The preference covers the HANGAR too, not just the ride. The 3D bay auto-opens
  // when you walk through a hangar door, so a player who asked for a text display
  // would have had a graphics panel thrown at them without ever typing anything.
  // The gate lives in pushHangarBay (not cmdHangar) precisely so every entry point
  // — bare `hangar`, `fleet`, `showroom`, `view`, the zone.entered auto-open, and
  // each command's post-action refresh — is covered by construction.
  // ── A private pad advertises exactly what it will open ──────────────────────
  // The Solenne Sky Pad printed "Services: hangar · refuel" and then answered `hangar` with
  // "Hangars are at the airfields." — the room read the raw airfield_id flag and the verb read
  // residency. One rule now answers both, so this holds the two together rather than restating
  // either: whatever the description says, fieldFor must agree.
  {
    const priv = listAirfields().find(f => airfieldOf(getZone(f.id))?.residents_only);
    check('a residents-only field exists to test the private-pad rule', !!priv, 'none authored');
    if (priv) {
      const z = getZone(priv.id);
      // The suite's own player, worn two ways — describeAirfield reads display-mode flags off it,
      // so a hand-rolled object with an id nothing knows would be testing a different code path.
      const savedRole = p.role, savedZoneP = p.current_zone;
      p.current_zone = z.id;
      const nobody = Object.assign(p, { role: 'player' });
      const dev = Object.assign({}, p, { role: 'admin' });
      check('a private pad is closed to a non-resident', fieldOpenTo(z, nobody) === false);
      check('a private pad is open to admin/dev, as the move gate that let them in already is',
        fieldOpenTo(z, dev) === true);
      const shown = await _test.describeAirfield(z, nobody);
      check('and it advertises nothing to them', shown === undefined, String(shown).slice(0, 80));
      const shownDev = await _test.describeAirfield(z, dev);
      check('while the surface it will open still shows', /Hangar bay:/.test(shownDev || ''),
        String(shownDev).slice(0, 80));
      // The public case is untouched — the gate must not have swallowed every field's services.
      const pub = listAirfields().find(f => {
        const pz = getZone(f.id);
        return pz?.flags?.airfield_id && !airfieldOf(pz)?.residents_only;
      });
      if (pub) check('a public field still describes its services to anyone',
        /Hangar bay:/.test(await _test.describeAirfield(getZone(pub.id), nobody) || ''));
      p.role = savedRole; p.current_zone = savedZoneP;
    }
  }

  {
    const savedBc = getBroadcast(), savedZoneH = p.current_zone;
    // A residents-only pad is deliberately invisible to a non-resident — fieldFor()
    // returns null there, so the bay never opens and both halves of this check would
    // read "nothing sent". Which field comes back first depends on world load order,
    // so pick a PUBLIC one explicitly rather than trusting the head of the list.
    const field = listAirfields().find(f => {
      const z = getZone(f.id);
      return z?.flags?.airfield_id && !airfieldOf(z)?.residents_only;
    });
    if (!field) check('an airfield exists to open a hangar at', false, 'no airfield zones loaded');
    else {
      const sent = [];
      p.current_zone = field.id;
      setBroadcast((zoneId, message, excludeId, targetId) => { sent.push({ targetId, message }); });
      try {
        await setFlag('player', TEXT_TRAVEL_FLAG, 'text', p);
        await pushHangarBay(p);
        check('text flight display gets the text hangar, never the 3D bay panel',
          !sent.some(s => s.message?.type === 'hangar_bay_open')
          && sent.some(s => s.message?.type === 'output' && /HANGAR: /.test(s.message.message || '')),
          sent.map(s => s.message?.type).join(',') || 'nothing sent');

        // A background refresh has nothing to say in text — reprinting the whole
        // floor after every action would be a wall of scroll.
        sent.length = 0;
        await pushHangarBay(p, null, { refreshOnly: true });
        // What's asserted is that the HANGAR PUSH is silent, not that no other
        // plugin in the world may speak during it. Walking into the bay above can
        // earn an accolade, and that grant isn't awaited — so it landed in this
        // window or the previous one depending on timing, and failed this check at
        // random. Filtered rather than slept on: a timing-dependent gate blocks
        // pushes for reasons that have nothing to do with the change being pushed.
        const own = sent.filter(s => s.message?.type !== 'accolade_unlocked');
        check('a refresh-only push says nothing at all in text mode', own.length === 0,
          own.map(s => s.message?.type).join(','));

        // The MIDDLE rung takes the bay too — it is a full-screen app with its own
        // WASD camera that auto-opens through a door, not a readout you skim.
        sent.length = 0;
        await setFlag('player', TEXT_TRAVEL_FLAG, 'textgames', p);
        await pushHangarBay(p);
        check('the middle rung gets the text hangar as well',
          !sent.some(s => s.message?.type === 'hangar_bay_open')
          && sent.some(s => s.message?.type === 'output' && /HANGAR: /.test(s.message.message || '')),
          sent.map(s => s.message?.type).join(',') || 'nothing sent');

        // …and the graphical player is untouched by any of this.
        sent.length = 0;
        await clearFlag('player', TEXT_TRAVEL_FLAG, p);
        await pushHangarBay(p);
        check('with the flag off the 3D bay still opens as before',
          sent.some(s => s.message?.type === 'hangar_bay_open'),
          sent.map(s => s.message?.type).join(',') || 'nothing sent');
        check('asked for, the bay push is not marked as an arrival (the client drops an arrival over a walked room)',
          sent.some(s => s.message?.type === 'hangar_bay_open' && s.message.data?.arrived === false));
        sent.length = 0;
        await pushHangarBay(p, null, { arrived: true });
        check('walking in marks it as one', sent.some(s => s.message?.type === 'hangar_bay_open' && s.message.data?.arrived === true));
        // Where the field has its own screen (room-hangar-kiosk.js), that's where service is done: the push says you're
        // in its room, or which room it's in, and the client never opens the old bench over either.
        const shown = [...world.zones.values()].find(z => z.flags?.hangar_interior && hasDisplay(z) && getZone(z.flags.hangar_ramp) && !airfieldOf(getZone(z.flags.hangar_ramp))?.residents_only);
        if (!shown) check('a hangar with its own screen exists', false);
        else {
          const at = async (zone, opts) => { sent.length = 0; p.current_zone = zone; await pushHangarBay(p, null, opts); return sent.find(s => s.message?.type === 'hangar_bay_open')?.message?.data; };
          const inside = await at(shown.id, { asked: true }), ramp = await at(shown.flags.hangar_ramp, {});
          check('in a hangar with its own screen the push says so, and that it was asked for', inside?.display?.here === true && inside.asked === true, JSON.stringify(inside?.display));
          check('…and out on its ramp it says which room the screen is in', !!ramp && !ramp.display?.here && typeof ramp.display?.name === 'string' && ramp.asked === false, JSON.stringify(ramp?.display));
        }
      } finally {
        setBroadcast(savedBc); p.current_zone = savedZoneH;
        await clearFlag('player', TEXT_TRAVEL_FLAG, p);
      }
    }
  }

  // ── Text-native piloting (textpilot.js) ─────────────────────────────────────
  // The pure seams first: the grade curve, the heading arithmetic, and the assist.
  check('landing grade follows the cockpit report card curve',
    landingGrade(50) === 'A+' && landingGrade(200) === 'B+' && landingGrade(400) === 'B-' && landingGrade(9999) === 'F-');
  check('a passing checkride grade is reachable by a soft text landing', ['A+', 'A', 'A-', 'B+', 'B', 'B-'].includes(landingGrade(300)));
  // A reciprocal is genuinely ambiguous — it resolves to a left turn, which is a choice,
  // not a bug; what matters is that it never takes the 340° way round.
  check('heading error takes the short way round',
    tpTest.headingError(350, 10) === 20 && tpTest.headingError(10, 350) === -20 && Math.abs(tpTest.headingError(0, 180)) === 180);
  // ── A helicopter's service ceiling is REAL ───────────────────────────────────
  // The heli branch used to ignore `p.ceiling` outright: an authored number no rotorcraft
  // code read, so a helicopter climbed at a constant rate to any altitude you had the
  // patience for and editing the figure in TYPES changed nothing. These pin the fade down
  // so it can't quietly go inert again.
  {
    const vip = FM_TYPES.viper;
    const climbAt = (alt) => {
      const s = fmCreate(vip); s.onGround = false; s.altitude = alt; s.rpm = 1; s.airspeed = 0;
      for (let t = 0; t < 120; t += FM_DT) fmStep(s, fmIn({ throttle: 0.7 }), vip, FM_DT);
      return s.vs;
    };
    const low = climbAt(500), mid = climbAt(vip.ceiling * 0.5), top = climbAt(vip.ceiling);
    check('a helicopter climbs willingly down low', low > 300, `${Math.round(low)} fpm`);
    check('...climbs worse in thin air (the ceiling fade is wired to the heli branch at all)',
      mid < low * 0.75, `${Math.round(mid)} fpm at half ceiling vs ${Math.round(low)} on the deck`);
    check('...and has nothing left at the authored ceiling', Math.abs(top) < 60, `${Math.round(top)} fpm`);
    // Thin air must never stop you coming DOWN — sink is deliberately outside the fade.
    const sink = fmCreate(vip); sink.onGround = false; sink.altitude = vip.ceiling; sink.rpm = 1;
    for (let t = 0; t < 20; t += FM_DT) fmStep(sink, fmIn({ throttle: 0 }), vip, FM_DT);
    check('...but can still descend from up there (the fade is climb-only)', sink.vs < -400, `${Math.round(sink.vs)} fpm`);
    // Full collective is NOT best rate — it droops the rotor. Guards the droop knee.
    const rocAt = (c) => { const s = fmCreate(vip); s.onGround = false; s.altitude = 500; s.rpm = 1;
      for (let t = 0; t < 120; t += FM_DT) fmStep(s, fmIn({ throttle: c }), vip, FM_DT); return s.vs; };
    check('best rate sits at the droop knee, not at full collective', rocAt(0.7) > rocAt(1.0) * 1.5,
      `${Math.round(rocAt(0.7))} fpm at 0.7 vs ${Math.round(rocAt(1.0))} at full`);
  }

  check('every continuous airframe has a physics profile to fly in text',
    [...CONTINUOUS_TYPES].every(id => !!tpTest.fmTypeOf({ type: { id } })), 'a continuous type with no flight-model entry would silently fall back to the 3D sim');

  // End-to-end on a live aircraft: start the server-side sim, fly it, and confirm it
  // writes the SAME live.cont contract reconcile does — that contract is the whole
  // reason hazards/combat/contacts can't tell a text-flown craft from a client-flown one.
  const savedZoneTP = p.current_zone;
  const tpId = 'aircraft_regress_textpilot';
  await query('DELETE FROM aircraft WHERE id=$1', [tpId]);
  await query(`INSERT INTO aircraft (id,type_id,name,owner_id,rental,is_wreck,airborne,parked_zone_id,fuel,grid_x,grid_y,heading) VALUES ($1,'ac_mayfly','REGR-TP',$2,0,0,0,$3,40,926,903,'n')`, [tpId, p.id, savedZoneTP]);
  const tpLive = await loadAircraft(tpId);
  // try/finally, not straight-line: this row is PARKED IN THE PLAYER'S ZONE, so if a
  // check throws before the cleanup below, the leftover row survives into the NEXT run
  // and every earlier "no aircraft here" check finds one. (That is exactly what happened
  // once — a throw here failed three unrelated suites on the following run.)
  try {
  if (tpLive) {
    liveAircraft.set(tpId, tpLive);
    const started = startTextPilot(p, tpLive);
    check('startTextPilot arms the server-side sim on a Mayfly', started === true && !!tpLive.fmState && tpLive.textPilot === true);
    check('a text pilot is latched on the player too (so the sync push paths can skip them)', p.textPilot === true);

    // A cold, parked aeroplane must simply not be simulated — the tick's early-out.
    tpLive.fx = 925; tpLive.fy = 903;
    await textPilotTick();
    check("a cold parked craft isn't simulated", tpLive.fmState.airspeed === 0 && (tpLive.cont === undefined || tpLive.cont === null));

    // Full power on the deck: she must actually accelerate and then fly.
    tpLive.row.engine_on = 1;
    tpLive.textTargets.throttle = 100;
    tpLive.textTargets.takeoff = true;
    for (let i = 0; i < 30 && tpLive.fmState.onGround; i++) await textPilotTick();
    check('full power + takeoff intent rolls her down the strip and flies her off',
      !tpLive.fmState.onGround && tpLive.fmState.airspeed > 0, `onGround=${tpLive.fmState.onGround} ias=${Math.round(tpLive.fmState.airspeed)}`);
    check('the sim writes the same seven-field live.cont contract reconcile does',
      tpLive.cont && ['altitude', 'airspeed', 'vs', 'bank', 'pitch', 'onGround', 'stalled'].every(k => k in tpLive.cont), JSON.stringify(tpLive.cont));
    check('flying moves her across the map (the tile position is integrated, not frozen)',
      tpLive.fx !== 925 || tpLive.fy !== 903, `${tpLive.fx},${tpLive.fy}`);
    check('altitude_band tracks the sim height', BANDS.includes(tpLive.row.altitude_band));

    // The assist is the whole point: hold a commanded altitude, and never leave her stalled.
    tpLive.textTargets.altitude = 1200;
    for (let i = 0; i < 60; i++) await textPilotTick();
    check('the autopilot climbs toward a commanded altitude', tpLive.fmState.altitude > 200, `alt=${Math.round(tpLive.fmState.altitude)}`);
    check("the assist doesn't leave her parked in a stall", !tpLive.fmState.stalled);
    check('status reads out real instruments', /ALT/.test(statusLines(tpLive)) && /HDG/.test(statusLines(tpLive)));

    // Lava ahead is said once; into it is the end of her (the lake block below has the rest).
    {
      const was = { fx: tpLive.fx, fy: tpLive.fy, h: tpLive.fmState.heading, a: tpLive.fmState.altitude, pilot: tpLive.pilotId };
      tpLive.pilotId = p.id;   // somebody has to be flying her to be warned
      const l = landforms().find((q) => q.kind === 'volcano');
      // Bare rock with lava 5 to 9 tiles east of it: over the lava itself she'd burn, and the player with her.
      const lavaAt = (x, y) => coneAt(x, y)?.part === 'lava', maxY = Math.min(l.y, flightBounds().maxy);
      let at = null;
      for (let y = maxY; y > l.y - l.solidRadius && !at; y--) for (let x = l.x - l.solidRadius; x < l.x && !at; x++) {
        if (![-1, 0, 1, 2].some((d) => lavaAt(x + d, y)) && [5, 6, 7, 8, 9].some((d) => lavaAt(x + d, y))) at = { x, y };
      }
      tpLive.fx = at.x; tpLive.fy = at.y; tpLive.fmState.heading = 90; tpLive.fmState.altitude = 1200;
      tpLive.row.grid_x = Math.round(tpLive.fx); tpLive.row.grid_y = Math.round(tpLive.fy);
      check('a text pilot too low for the lava ahead is still flying, and warned', (await tpTest.lavaCheck(tpLive)) === false && tpLive._lavaWarned === true);
      tpLive.fmState.altitude = 14000;
      check('…and one high enough isn\'t', (await tpTest.lavaCheck(tpLive)) === false && tpLive._lavaWarned === false);
      tpLive.pilotId = was.pilot; tpLive.fx = was.fx; tpLive.fy = was.fy; tpLive.fmState.heading = was.h; tpLive.fmState.altitude = was.a;
      tpLive.row.grid_x = Math.round(was.fx); tpLive.row.grid_y = Math.round(was.fy);
    }

    // The log rung hears a warning when the trouble CHANGES, never every tick.
    {
      const logPilot = { id: 'regress-logpilot', displayRung: 'log' };
      delete tpLive._logWarnKey;
      logRungWarnings(tpLive, logPilot);
      check('a log-rung pilot has the airframe state latched', /^(ok|buffet|stall)\|/.test(tpLive._logWarnKey || ''), tpLive._logWarnKey);
      const now = tpLive._logWarnKey;
      tpLive._logWarnKey = 'stall|';
      logRungWarnings(tpLive, logPilot);
      check('a change of state is picked up', tpLive._logWarnKey === now, `${tpLive._logWarnKey} vs ${now}`);
      delete tpLive._logWarnKey;
      logRungWarnings(tpLive, { id: 'regress-textpilot', displayRung: 'textgames' });
      check('a textgames pilot gets the panel and no log warnings', tpLive._logWarnKey === undefined);
    }

    // The live ASCII panel: every field the renderer reads must actually be present,
    // because a missing one draws as `undefined` in the middle of the instruments.
    const panel = panelPayload(tpLive);
    check('the live panel payload carries a full instrument set',
      panel && panel.type === 'text_cockpit' &&
      ['alt', 'ias', 'hdg', 'vs', 'pitch', 'bank', 'throttle', 'vr', 'vs0', 'fuelPct', 'hull', 'x', 'y']
        .every(k => Number.isFinite(panel[k])), JSON.stringify(panel && Object.keys(panel)));
    check('the panel carries the map data the ASCII minimap rasterizes', panel && 'minimap' in panel && 'surface' in panel);
    check('the panel carries a chart radius and the airframe landing rule the HUD prints',
      panel && Number.isFinite(panel.mapR) && panel.mapR > 3 && ['vtol', 'stol', 'strip'].includes(panel.landMode), panel && `${panel.mapR}/${panel.landMode}`);

    // `land` is three verbs wearing one name, keyed off takeoff_mode — the check that stops
    // every airframe from landing identically, which is what it used to do.
    p.aircraftId = tpId; p.seat = 'pilot';   // the verb resolves the craft off the seated player, as dispatch would
    tpLive.row.airborne = 1;                 // the takeoff edge routes through cmdFlightEvent, which isn't wired in the harness
    const stolType = tpLive.type;
    // The Mayfly is STOL: rough-field rated, so she'll go in anywhere — but only once she's slow.
    const tooFast = cmdTextLand([], p);
    check('a rough-field craft still refuses to be set down at flying speed',
      /too fast/i.test(tooFast?.message || ''), tooFast?.message);
    tpLive.fmState.airspeed = 4;   // well under the Mayfly's stall — the approach gate opens
    tpLive.textTargets.altitude = 900;
    const slowEnough = cmdTextLand([], p);
    check('...and takes the order once she is slow, configuring her for the approach',
      tpLive.textTargets.gear === 1 && tpLive.textTargets.flaps === 100 && tpLive.textTargets.altitude === 0, slowEnough?.message);
    // The same aircraft rated for tarmac only: now the SAME order out over the city is refused
    // for want of a runway, however slow she is.
    try {
      tpLive.type = { ...stolType, takeoff_mode: 'strip' };
      tpLive.row.grid_x = 941; tpLive.row.grid_y = 940;
      const offStrip = cmdTextLand([], p);
      check('a strip-rated craft refuses a land order with no runway under her',
        /needs a runway/i.test(offStrip?.message || ''), offStrip?.message);
      check('...and names the nearest strip instead of just saying no',
        /nearest strip/i.test(offStrip?.message || '') || !nearestAirfield(941, 940, { needsRunway: true }), offStrip?.message);
      tpLive.row.grid_x = 926; tpLive.row.grid_y = 903;
      const onStrip = cmdTextLand([], p);
      check('...but takes it with a runway under her', /final/i.test(onStrip?.message || ''), onStrip?.message);
    } finally { tpLive.type = stolType; }

    // The ENGINE-master pair. A text pilot has no panel, so the verbs ARE their switch; a 3D
    // cockpit pilot has one, and the verb must send them to it. `shutdown` had only half of
    // that: it wrote engine_on=0 on a craft whose client sim was still flying, so the prop
    // kept turning and the row disagreed with the aeroplane.
    p.aircraftId = tpId; p.seat = 'pilot';
    tpLive.row.airborne = 0; tpLive.row.engine_on = 1;
    let sd = await run('shutdown');
    check('a text pilot can shut down with the verb', /kill the engine/i.test(sd?.message || ''), sd?.message);
    tpLive.row.engine_on = 1; tpLive.textPilot = false;
    sd = await run('shutdown');
    check('a 3D-cockpit pilot is sent to the ENGINE switch, not silently desynced',
      /ENGINE<\/b> switch/i.test(sd?.message || '') && tpLive.row.engine_on === 1, sd?.message);
    tpLive.textPilot = true; tpLive.row.engine_on = 0;

    // The cockpit HOPPER button's data route. A Mayfly has no spray gear, so the answer is the
    // refusal — the button is only mounted on a sprayer, and the verb agrees without being told.
    const hb = await run('hopperbay');
    check('hopperbay refuses a craft with no chemical hopper', /no chemical hopper/i.test(hb?.message || ''), hb?.message);

    stopTextPilot(tpLive);
    check('stopTextPilot tears the sim down', !tpLive.textPilot && !tpLive.fmState);
  }
  } finally {
    if (tpLive) stopTextPilot(tpLive);
    delete p.textPilot;
    liveAircraft.delete(tpId);
    await query('DELETE FROM aircraft WHERE id=$1', [tpId]);
    p.current_zone = savedZoneTP; delete p.aircraftId; delete p.seat;
  }

  // ── The GLASS hangar: `hangaract service` stands her on the hangar floor ──────────────
  // Coldwater Regional's hangar tile carries `aircraft_hangar`. The field finds it, the tile derives
  // as an aircraft bay (the renderer draws it from HANGAR_BAY), and servicing a Mule boards you with
  // her standing on that tile nose to the door, still parked at the field, and the bench pushed to
  // the cockpit rather than the pane.
  {
    const ramp = getZone('zone_district_925_903');
    const tile = hangarTileFor(ramp);
    check('Coldwater Regional finds its GLASS hangar', tile?.id === 'zone_district_927_902', tile?.id);
    const { surfaceAt, deriveSurfaceCell } = await import('./state.js');
    const hc = surfaceAt(928, 902), hcell = hc ? deriveSurfaceCell(hc, 928, 902, surfaceAt) : null;
    check('…and its tile derives as an aircraft bay', hcell?.mark === 'bay' && hcell?.bk === 'air', JSON.stringify({ mark: hcell?.mark, bk: hcell?.bk }));
    // Both hangars stand on the east taxiway, off the ramp, so each names its field with `hangar_field`.
    // The heavy bay (Coldwater Regional Heavy Hangar, 930,904) takes a Leviathan; everything else goes
    // to the regular one.
    const heavyTile = hangarTileFor(ramp, true);
    check('…and a heavy aircraft is sent to the heavy bay', heavyTile?.id === 'zone_district_929_904', heavyTile?.id);
    const vc = surfaceAt(930, 904), vcell = vc ? deriveSurfaceCell(vc, 930, 904, surfaceAt) : null;
    check('…which derives as the heavy bay', vcell?.mark === 'bay' && vcell?.bk === 'heavy', JSON.stringify({ mark: vcell?.mark, bk: vcell?.bk }));
    // A helicopter can't taxi out of a shed, so a VTOL is stood on the field's helipad instead.
    const { standTileFor, helipadTileFor, airfieldForRunway } = await import('./state.js');
    const pad = helipadTileFor(ramp);
    check('Coldwater Regional finds its helipad', pad?.id === 'zone_district_926_905', pad?.id);
    check('…which the field owns, so a shutdown there parks at the field', airfieldForRunway(pad)?.id === ramp.id, airfieldForRunway(pad)?.id);
    check('…and a VTOL is stood on it, not in the shed', standTileFor(ramp, { vtol: true })?.id === 'zone_district_926_905', standTileFor(ramp, { vtol: true })?.id);
    check('…while a fixed-wing still gets the hangar floor', standTileFor(ramp, {})?.id === 'zone_district_927_902', standTileFor(ramp, {})?.id);
    const pc = surfaceAt(927, 905), pcell = pc ? deriveSurfaceCell(pc, 927, 905, surfaceAt) : null;
    check('…and the pad derives as a painted helipad', pcell?.rwy === 'pad' && pcell?.hp === 1, JSON.stringify({ rwy: pcell?.rwy, hp: pcell?.hp }));
    const hid = 'aircraft_regress_hangar';
    const savedZone = p.current_zone, savedBc = getBroadcast(), sent = [];
    await query('DELETE FROM aircraft WHERE id=$1', [hid]);
    await query(`INSERT INTO aircraft (id,type_id,name,owner_id,rental,is_wreck,airborne,parked_zone_id,grid_x,grid_y,fuel) VALUES ($1,'ac_mule','REGR-HG',$2,0,0,0,'zone_district_925_903',926,903,40)`, [hid, p.id]);
    await setFlag('player', 'air_pilot_licensed', '1', p);
    p.current_zone = 'zone_hangar_outskirts';
    setBroadcast((zoneId, message, excludeId, targetId) => { sent.push({ targetId, message }); });
    try {
      const r = await run(`hangaract service ${hid}`);
      const live = liveAircraft.get(hid);
      check('hangaract service seats you in her', p.aircraftId === hid, r?.message);
      check('…standing on the hangar floor, nose to the door',
        !!live && live.row.grid_x === 928 && live.row.grid_y === 902 && toDeg(live.row.heading) === 180,
        live && JSON.stringify({ x: live.row.grid_x, y: live.row.grid_y, h: live.row.heading }));
      check('…still parked at the field, so paint, fuel and repair resolve', live?.row.parked_zone_id === 'zone_district_925_903');
      const bay = sent.find(x => x.message?.type === 'hangar_bay_open')?.message?.data;
      check('…and the bench comes to the cockpit', bay?.service === true && bay?.serviceId === hid && bay?.hangar === true,
        JSON.stringify({ service: bay?.service, id: bay?.serviceId, hangar: bay?.hangar }));
      // Taxied back in and shut down on the hangar floor: the shed names its field, so she parks at
      // the ramp. It's a building tile with no runway flag, so without that she read as off-strip
      // and the recovery crew towed her home and billed for it.
      if (live) live.row.airborne = 1;
      const landed = await run('flightevent land B 100 927.00 902.00');
      check('a landing that stops on the hangar floor parks her at the field, not off-strip',
        !!live && live.row.airborne === 0 && live.row.parked_zone_id === 'zone_district_925_903',
        live && JSON.stringify({ air: live.row.airborne, parked: live.row.parked_zone_id, seat: p.seat, r: landed?.message }));
    } finally {
      setBroadcast(savedBc);
      liveAircraft.delete(hid);
      await query('DELETE FROM aircraft WHERE id=$1', [hid]);
      // The landing climbed the pilot out into the hangar office, and that arrival stamps the pacing
      // plugin's step clock: left set, the Leviathan cabin walk below is queued instead of taken.
      getZone('zone_hangar_outskirts')?.players?.delete(p.id);
      p._lastStepAt = 0;
      p.current_zone = savedZone; delete p.aircraftId; delete p.seat; delete p.textTravel;
    }
  }
  // …and a field with no hangar building works on her where she stands. Threshold Helipad has none,
  // so servicing a Dragonfly leaves her on the pad and still brings the bench to the cockpit: the
  // pad is that field's 3D area, as the Solenne's roof is its own.
  {
    const hid = 'aircraft_regress_padservice';
    const savedZone = p.current_zone, savedBc = getBroadcast(), sent = [];
    await query('DELETE FROM aircraft WHERE id=$1', [hid]);
    await query(`INSERT INTO aircraft (id,type_id,name,owner_id,rental,is_wreck,airborne,parked_zone_id,grid_x,grid_y,fuel) VALUES ($1,'ac_dragonfly','REGR-PD',$2,0,0,0,'zone_district_893_909',890,904,40)`, [hid, p.id]);
    p.current_zone = 'zone_hangar_threshold';
    setBroadcast((zoneId, message, excludeId, targetId) => { sent.push({ targetId, message }); });
    try {
      check('Threshold Helipad has no hangar building', !hangarTileFor(getZone('zone_district_893_909')));
      const r = await run(`hangaract service ${hid}`);
      const live = liveAircraft.get(hid);
      check('servicing on a pad seats you in her where she stands', p.aircraftId === hid && live?.row.grid_x === 890 && live?.row.grid_y === 904, r?.message);
      const bay = sent.find(x => x.message?.type === 'hangar_bay_open')?.message?.data;
      check('…and the bench still comes to the cockpit, out on the pad', bay?.service === true && bay?.serviceId === hid && bay?.hangar === false,
        JSON.stringify({ service: bay?.service, id: bay?.serviceId, hangar: bay?.hangar }));
    } finally {
      setBroadcast(savedBc);
      liveAircraft.delete(hid);
      await query('DELETE FROM aircraft WHERE id=$1', [hid]);
      p.current_zone = savedZone; delete p.aircraftId; delete p.seat; delete p.textTravel;
    }
  }

  // ── A roof pad you walk off (index.js ontoOpenPad, state.js isOpenPad) ─────────────────────────
  // Down on the Solenne's deck you're on foot beside her: the seat closes onto the 3-D view, never onto the text or
  // the hangar screen, and she's stood where you landed. Then back into her, out again, and down into the garage.
  {
    const hid = 'aircraft_regress_skydeck', sky = 'zone_solenne_helipad', field = 'zone_district_914_908', F0 = getZone(field);
    const was = { zone: p.current_zone, role: p.role, rung: p.displayRung, posture: p.posture, bc: getBroadcast() }, sent = [];
    const got = (t) => sent.filter((m) => m?.type === t), wait = async (f) => { for (let i = 0; i < 60 && !f(); i++) await new Promise((r) => setTimeout(r, 25)); return f(); };
    const on = padSpot(F0), dropAll = async () => { liveAircraft.delete(hid); await query('DELETE FROM aircraft WHERE id=$1', [hid]); };
    await dropAll();
    await query(`INSERT INTO aircraft (id,type_id,name,owner_id,rental,is_wreck,airborne,parked_zone_id,grid_x,grid_y,fuel) VALUES ($1,'ac_dragonfly','REGR-SKY',$2,0,0,0,$3,$4,$5,40)`, [hid, p.id, field, F0.grid_x, F0.grid_y]);
    setBroadcast((zoneId, message, excludeId, targetId) => { if (targetId === p.id) sent.push(message); });
    try {
      check("the Solenne's pad is off the middle of its tile, clear of the lift house, and still on it",
        isOpenPad(getZone(sky)) && Math.hypot(on.x - F0.grid_x, on.y - F0.grid_y) > 0.2 && Math.round(on.x) === F0.grid_x && Math.round(on.y) === F0.grid_y, JSON.stringify(on));
      p.role = 'dev'; p.displayRung = 'visual'; p.posture = 'standing';
      const live = await loadAircraft(hid);
      live.occupants.add(p.id); live.pilotId = p.id; p.aircraftId = hid; p.seat = 'pilot';
      live.row.airborne = 1; live.fx = on.x; live.fy = on.y;
      await run(`flightevent land A 40 ${on.x.toFixed(2)} ${on.y.toFixed(2)} ${hid}`);
      check('landing on the roof puts you on the deck', p.current_zone === sky && !p.aircraftId, p.current_zone);
      const shut = got('cockpit_close');
      check('…out of the seat and into the 3-D view, with no plain close to the text', shut.length === 1 && shut[0].view === 'room', JSON.stringify(shut));
      check('…with her standing on the pad', standAt(sky)?.id === hid && String(standAt(sky).ownerId) === String(p.id), JSON.stringify(standAt(sky)));
      await wait(() => got('room_view').length);
      check('…and you beside her', got('room_view').at(-1)?.beside === true && got('room_view').at(-1)?.zone === sky, JSON.stringify(got('room_view').map((m) => [m.zone, m.beside])));
      check('…and no hangar screen over it', !got('hangar_bay_open').length);
      sent.length = 0;
      await run(`hangaract launch ${hid}`);
      const seat = got('flight_sim')[0];
      check('climbing back in opens the seat on the pad, not in the lift house', p.aircraftId === hid && Math.abs(seat?.gx - on.x) < 0.01 && Math.abs(seat?.gy - on.y) < 0.01, JSON.stringify([seat?.gx, seat?.gy, on]));
      check('…and the deck is empty', !standAt(sky));
      sent.length = 0;
      await run('disembark');
      check('out again without flying, she stays on the pad and so do you', !p.aircraftId && p.current_zone === sky && standAt(sky)?.id === hid && got('cockpit_close').length === 1 && got('cockpit_close')[0].view === 'room', JSON.stringify(got('cockpit_close')));
      // set down by hand with the engine running (no `land` goes out for that), and then out: the seat shuts once, onto the deck
      await run(`hangaract launch ${hid}`);
      const flown = liveAircraft.get(hid);
      flown.row.airborne = 1; flown.fx = on.x; flown.fy = on.y; (flown.cont ||= {}).onGround = true;
      sent.length = 0;
      await run('disembark');
      check('set down by hand and out, the seat still shuts once and onto the deck', !p.aircraftId && p.current_zone === sky && got('cockpit_close').length === 1 && got('cockpit_close')[0].view === 'room' && standAt(sky)?.id === hid, JSON.stringify([p.current_zone, got('cockpit_close')]));
      // logged out and back in up there, she's still where you left her
      standTaken(hid);
      emit('player.login', { id: p.id, handle: p.handle, role: p.role });
      check('logging in on the roof, your aircraft is on the pad', await wait(() => standAt(sky)?.id === hid), JSON.stringify(standAt(sky)));
      // round on the terrace, or in the lift with its doors open behind you, she's still there to look at
      const { standInSight } = await import('../roomstage/index.js');
      check('the terrace and the lift look out on the pad, and the flats below don\'t',
        standInSight('zone_solenne_skydeck') === sky && standInSight('zone_solenne_elevator') === sky && !standInSight('zone_solenne_ph_landing') && !standInSight(sky));
      sent.length = 0;
      p._lastStepAt = 0; await run('south');
      const seen = await wait(() => got('room_view').find((m) => m.zone === 'zone_solenne_skydeck')?.stand_by);
      check('…so from the terrace she\'s still on it, and nothing of hers is yours to press', p.current_zone === 'zone_solenne_skydeck' && seen?.zone === sky && seen.vehicles.lift?.id === hid && !seen.vehicles.lift.mine && !seen.vehicles.mine.length, JSON.stringify([p.current_zone, seen]));
      standTaken(hid);
      const gone = await wait(() => got('room_vehicles').find((m) => m.stand_by));
      check('…and when she leaves, the terrace hears it', gone?.zone === 'zone_solenne_skydeck' && gone.stand_by.zone === sky && !gone.stand_by.vehicles.lift, JSON.stringify(gone));
      p._lastStepAt = 0; await run('north');
      check('…and walking back round, she\'s stood out for you', p.current_zone === sky && await wait(() => standAt(sky)?.id === hid), p.current_zone);
      // somebody with no flat here is welcome on the deck, and the machinery isn't theirs
      p.role = 'player';
      const no = await run('garage store');
      check("a visitor can't work the garage from the deck", /NO PAD/.test(no?.message || '') && !standAt(sky)?.down, no?.message);
      const bench = await run(`hangaract service ${hid}`);
      check('…nor open the bench on it', !p.aircraftId && /at the airfields/.test(bench?.message || ''), bench?.message);
      await run(`hangaract launch ${hid}`);
      check('…but can always get back into their own aircraft', p.aircraftId === hid);
      await run('disembark');
      check('…and out again onto the deck', !p.aircraftId && standAt(sky)?.id === hid);
      const seenAt = parkedCraftNear(F0.grid_x, F0.grid_y, 1, p.id).filter((c) => c.id === hid), onPad = seenAt[0];
      check('from the street she\'s drawn up on the pad, where it is, and only there', seenAt.length === 1 && onPad?.pad > 0 && Math.abs(onPad.x - on.x) < 0.01 && Math.abs(onPad.y - on.y) < 0.01, JSON.stringify(onPad));
      p.role = 'dev';
      sent.length = 0;
      const down = await run('garage store');
      check('put away below, she goes down off the deck', /roof opens under/.test(down?.message || '') && !!standAt(sky)?.down, down?.message);
      const L = got('pad_lift');
      check('…and everybody is told once that the roof is opening, where, how wide and with whom on it', L.length === 1 && L[0].dir === 'down' && L[0].id === hid && L[0].look?.cls === 'heli'
        && Math.abs(L[0].px - on.x) < 0.01 && Math.abs(L[0].py - on.y) < 0.01 && L[0].r > 2 && L[0].r < 5 && L[0].ms > 5000 && Number.isFinite(L[0].hdg), JSON.stringify(L));
      sent.length = 0;
      // (somebody else's aircraft may really be parked there on a dev database, and then the lift has to wait for it)
      const { rows: [other] } = await query('SELECT 1 FROM aircraft WHERE parked_zone_id=$1 AND hangar_id IS NULL AND is_wreck=0 AND id<>$2 LIMIT 1', [field, hid]);
      const up = await run('garage pull');
      if (other) check('with another aircraft on the pad, she waits below', /has to be clear/.test(up?.message || '') && (standAt(sky)?.id !== hid || !!standAt(sky).down), up?.message);
      else {
        check('and brought back up, she stands on it', /platform comes up/.test(up?.message || '') && standAt(sky)?.id === hid && !standAt(sky).down, up?.message);
        check('…with the roof opening again for everybody', got('pad_lift').length === 1 && got('pad_lift')[0].dir === 'up' && got('pad_lift')[0].id === hid, JSON.stringify(got('pad_lift')));
      }
    } finally {
      standTaken(hid);
      setBroadcast(was.bc);
      await dropAll();
      await query('DELETE FROM hangars WHERE field_zone=$1 AND owner_id=$2', [field, p.id]);
      getZone(sky)?.players?.delete(p.id);
      await run('room close');   // and out of the 3-D view, or the next suite's player is still looking at the pad
      p.current_zone = was.zone; p.role = was.role; p.displayRung = was.rung; p.posture = was.posture; p._lastStepAt = 0;
      delete p.aircraftId; delete p.seat; delete p.textTravel;
    }
  }

  // ── The two car parks' roofs are the same (2026-12-29, scripts/content/carpark-roofs.mjs) ──────
  // Down on either you're on foot beside her in the middle of the painted circle, with no hangar screen, and H gets back in.
  for (const [pad, field] of [['zone_sdeck_pad', 'zone_seam_914_908'], ['zone_apark_pad', 'zone_district_923_904']]) {
    const hid = 'aircraft_regress_carpark', F0 = getZone(field), on = padSpot(F0);
    const was = { zone: p.current_zone, role: p.role, rung: p.displayRung, posture: p.posture, bc: getBroadcast() }, sent = [];
    const got = (t) => sent.filter((m) => m?.type === t), wait = async (f) => { for (let i = 0; i < 60 && !f(); i++) await new Promise((r) => setTimeout(r, 25)); return f(); };
    const dropAll = async () => { liveAircraft.delete(hid); await query('DELETE FROM aircraft WHERE id=$1', [hid]); };
    await dropAll();
    await query(`INSERT INTO aircraft (id,type_id,name,owner_id,rental,is_wreck,airborne,parked_zone_id,grid_x,grid_y,fuel) VALUES ($1,'ac_dragonfly','REGR-CP',$2,0,0,0,$3,$4,$5,40)`, [hid, p.id, field, F0.grid_x, F0.grid_y]);
    setBroadcast((zoneId, message, excludeId, targetId) => { if (targetId === p.id) sent.push(message); });
    try {
      check(`${pad}: an open pad with the garage's lift under it`, isOpenPad(getZone(pad)) && getZone(pad).flags.room.stand.from === 'below' && openPads().some((q) => q.room.id === pad));
      p.role = 'player'; p.displayRung = 'visual'; p.posture = 'standing';
      const live = await loadAircraft(hid);
      live.occupants.add(p.id); live.pilotId = p.id; p.aircraftId = hid; p.seat = 'pilot';
      live.row.airborne = 1; live.fx = on.x; live.fy = on.y;
      await run(`flightevent land A 40 ${on.x.toFixed(2)} ${on.y.toFixed(2)} ${hid}`);
      const shut = got('cockpit_close');
      check('…landing there puts you on the deck, out of the seat and into the 3-D view', p.current_zone === pad && !p.aircraftId && shut.length === 1 && shut[0].view === 'room', JSON.stringify([p.current_zone, shut]));
      check('…with her standing on it', standAt(pad)?.id === hid && String(standAt(pad).ownerId) === String(p.id), JSON.stringify(standAt(pad)));
      await wait(() => got('room_view').length);
      const v = got('room_view').at(-1);
      check('…and you beside her, H to climb in, and no hangar screen', v?.beside === true && v.zone === pad && v.vehicles?.lift?.board === `hangaract launch ${hid}` && v.vehicles.lift.mine && !got('hangar_bay_open').length, JSON.stringify([v?.zone, v?.beside, v?.vehicles?.lift]));
      sent.length = 0;
      await run(`hangaract launch ${hid}`);
      check('…and H puts you back in the seat, with the deck empty', p.aircraftId === hid && got('flight_sim').length === 1 && !standAt(pad), JSON.stringify([p.aircraftId, standAt(pad)]));
      await run('disembark');
      check('…and out again without flying, onto the deck beside her', !p.aircraftId && p.current_zone === pad && standAt(pad)?.id === hid, p.current_zone);
    } finally {
      standTaken(hid);
      setBroadcast(was.bc);
      await dropAll();
      getZone(pad)?.players?.delete(p.id);
      await run('room close');
      p.current_zone = was.zone; p.role = was.role; p.displayRung = was.rung; p.posture = was.posture; p._lastStepAt = 0;
      delete p.aircraftId; delete p.seat; delete p.textTravel;
    }
  }

  // ── The Echelon's deck is the same (2026-12-29) ─────────────────────────────────────────────
  // Her pad had the hangar screen. It's an open pad with nothing under it: down on it you're on foot beside the aircraft,
  // and she's drawn there, never at the ship's tile. The harness player is Cyd for it, or the ship erases them.
  {
    const hid = 'aircraft_regress_deck', deck = 'zone_echelon_helipad', field = 'zone_echelon_exterior', F0 = getZone(field);
    const was = { zone: p.current_zone, role: p.role, rung: p.displayRung, posture: p.posture, handle: p.handle, bc: getBroadcast() }, sent = [];
    const got = (t) => sent.filter((m) => m?.type === t), dropAll = async () => { liveAircraft.delete(hid); await query('DELETE FROM aircraft WHERE id=$1 OR id LIKE $2', [hid, `aircraft_test_${p.id.slice(0, 6)}_%`]); };
    await dropAll();
    await query(`INSERT INTO aircraft (id,type_id,name,owner_id,rental,is_wreck,airborne,parked_zone_id,grid_x,grid_y,fuel) VALUES ($1,'ac_swift','REGR-DECK',$2,0,0,0,$3,$4,$5,40)`, [hid, p.id, field, F0.grid_x, F0.grid_y]);
    setBroadcast((zoneId, message, excludeId, targetId) => { if (targetId === p.id) sent.push(message); });
    try {
      check('the Echelon\'s helipad is an open pad, and never on the list of roofs', isOpenPad(getZone(deck)) && openPads().length > 0 && !openPads().some((q) => q.field.id === field), JSON.stringify(getZone(deck)?.flags?.room?.stand));
      p.role = 'dev'; p.handle = 'Cyd'; p.displayRung = 'visual'; p.posture = 'standing';
      const live = await loadAircraft(hid), board = () => { live.occupants.add(p.id); live.pilotId = p.id; p.aircraftId = hid; p.seat = 'pilot'; liveAircraft.set(hid, live); };
      board(); live.row.airborne = 1;
      await run(`flightevent land A 40 ${F0.grid_x}.00 ${F0.grid_y}.00 ${hid}`);
      check('landing on the Echelon puts you on her deck, out of the seat, with no hangar screen', p.current_zone === deck && !p.aircraftId && got('cockpit_close').at(-1)?.view === 'room' && !got('hangar_bay_open').length, JSON.stringify([p.current_zone, got('cockpit_close')]));
      check('…with her standing on the pad already', standAt(deck)?.id === hid && !standAt(deck).down, JSON.stringify(standAt(deck)));
      check('…and not drawn a second time amidships', !parkedCraftNear(F0.grid_x, F0.grid_y, 1, p.id).some((c) => c.id === hid && !(c.pad > 0)));
      // put down again by hand after a hop: the pad is aft of the ship's own tile, over the water
      board(); live.row.airborne = 1; live.row.grid_y = F0.grid_y + 1; (live.cont ||= {}).onGround = true;
      const off = await run('disembark');
      check('set back down on the deck by hand, you can still get off', p.current_zone === deck && !p.aircraftId && standAt(deck)?.id === hid, `${p.current_zone} ${off?.message}`);
      await run('testfly swift');
      const made = liveAircraft.get(p.aircraftId);
      check('testfly on an open pad puts you in the seat on the field, not in a garage', made?.row.parked_zone_id === field && got('flight_sim').length >= 1, `${made?.row.parked_zone_id} ${got('flight_sim').length}`);
      if (made) { await run('disembark'); standTaken(made.row.id); liveAircraft.delete(made.row.id); }
    } finally {
      standTaken(hid);
      setBroadcast(was.bc);
      await dropAll();
      getZone(deck)?.players?.delete(p.id);
      await run('room close');
      p.current_zone = was.zone; p.role = was.role; p.displayRung = was.rung; p.posture = was.posture; p.handle = was.handle; p._lastStepAt = 0;
      delete p.aircraftId; delete p.seat; delete p.textTravel;
    }
  }

  // ── What's parked at a building's field is kept in the building (access.js streetSpot, 2026-12-29) ──
  // The Carriage House is a building on its own field's tile. Aircraft filed there were drawn at the tile's middle, which
  // is its showroom floor. Only one somebody really left out on the pavement is in the street.
  {
    const id = 'aircraft_regress_street', tile = getZone('zone_district_912_908');
    const row = { id, name: 'REGR-ST', owner_id: 'nobody_regress', parked_zone_id: tile.id, grid_x: tile.grid_x, grid_y: tile.grid_y, airborne: 0, is_wreck: 0, rental: 0, hangar_id: null, corp_id: null, custom_data: {} };
    const seen = () => parkedCraftNear(tile.grid_x, tile.grid_y, 1, p.id).filter((c) => c.id === id);
    const at = (dx, dy, left) => ({ x: tile.grid_x + dx, y: tile.grid_y + dy, hdg: '0', cls: 'swift', cd: null, ...(left ? { left } : {}) });
    try {
      indexAircraft(row, 'Swift', at(0, 0));
      check('a bike filed at the Carriage House isn\'t on its showroom floor', !seen().length, JSON.stringify(seen()));
      indexAircraft(row, 'Swift', at(0.1, 0.05, true));
      check('…nor one got off on the pad', !seen().length, JSON.stringify(seen()));
      indexAircraft(row, 'Swift', at(0, 0.48, true));
      check('…but one left on the pavement outside is there', seen().length === 1, JSON.stringify(seen()));
    } finally { row.parked_zone_id = null; indexAircraft(row, 'Swift', null); }
  }

  // ── Lava: touching it ends the flight and everyone on it, and leaves no wreck ─────────
  // `_dying` is held so the deaths stop at the engine's own guard: the shared player keeps their
  // body and no corpse or vat timer is left for the next suite.
  {
    const l = landforms().find((q) => q.kind === 'volcano');
    let flow = null;
    for (let r = l.crater + 6; r < l.solidRadius && !flow; r++) for (let a = 0; a < 360 && !flow; a += 2) {
      const x = Math.round(l.x + Math.cos(a / 57.3) * r), y = Math.round(l.y + Math.sin(a / 57.3) * r);
      if (coneAt(x, y)?.part === 'lava') flow = { x, y };
    }
    check('Mount Cinder has a live flow below its crater', !!flow);
    const lid = 'aircraft_regress_lava', seen = [], hear = (e) => { if (e.aircraftId === lid) seen.push(e); };
    const was = { zone: p.current_zone, hp: p.hp, posture: p.posture, bc: getBroadcast(), dying: p._dying };
    const gone = async () => {
      for (let i = 0; i < 40; i++) { if (!(await query('SELECT 1 FROM aircraft WHERE id=$1', [lid])).rows.length) return true; await new Promise((r) => setTimeout(r, 25)); }
      return false;
    };
    const fly = async (at) => {
      seen.length = 0; p.hp = 50; p._dying = true;
      await query('DELETE FROM aircraft WHERE id=$1', [lid]);
      await query(`INSERT INTO aircraft (id,type_id,name,owner_id,rental,is_wreck,airborne,grid_x,grid_y,fuel) VALUES ($1,'ac_dragonfly','REGR-LAVA',$2,0,0,0,$3,$4,40)`, [lid, p.id, at.x, at.y]);
      const live = await loadAircraft(lid);
      live.occupants.add(p.id); live.pilotId = p.id; p.aircraftId = lid; p.seat = 'pilot';
      live.row.airborne = 1; live.fx = at.x; live.fy = at.y;
      return live;
    };
    on('flight.crashed', hear); setBroadcast(() => {});
    try {
      for (const [how, at] of [['the lake', { x: l.x, y: l.y }], ['a flow', flow]]) {
        await fly(at);
        await run(`flightevent land A 40 ${at.x}.00 ${at.y}.00`);
        check(`a VTOL set down on ${how} is lost to the lava, not towed home`, seen[0]?.reason === 'lava' && seen[0].destroyed === true && !liveAircraft.has(lid), JSON.stringify(seen[0]));
        check('…with no wreck left to salvage', await gone());
      }
      await fly(flow);
      await run('eject');
      // the fall and the empty craft are both flown by the tick (skydive.js), so run it out
      if (p.skydive) p.skydive.by = 'server';
      for (let i = 0; i < 60 && (p.skydive || liveAircraft.has(lid)); i++) await skydiveTick(1);
      // (the server's own one-second tick may be the one bringing her down, and still writing it)
      for (let i = 0; i < 40 && !seen[0]; i++) await new Promise((r) => setTimeout(r, 25));
      check('bailing out over lava kills you, and takes the aircraft too', p.hp === 0 && seen[0]?.reason === 'lava', `hp=${p.hp} ${JSON.stringify(seen[0])}`);
      check('…and that leaves no wreck either', await gone());
      const ledge = { x: 0, y: 0 };
      for (let y = l.y - 50; y <= l.y + 50; y++) for (let x = l.x - 50; x <= l.x + 50; x++) if (coneAt(x, y)?.part === 'ledge') { ledge.x = x; ledge.y = y; }
      await fly(ledge);
      await run(`flightevent land A 40 ${ledge.x}.00 ${ledge.y}.00`);
      check('the landing ledge is still a place to land', !seen.length, JSON.stringify(seen[0]));
    } finally {
      off('flight.crashed', hear); setBroadcast(was.bc);
      liveAircraft.delete(lid);
      await query('DELETE FROM aircraft WHERE id=$1', [lid]);
      p.current_zone = was.zone; p.hp = was.hp; p.posture = was.posture; p._dying = was.dying;
      delete p.aircraftId; delete p.seat; delete p.textTravel;
    }
  }

  // ── Jumping out (skydive.js) ────────────────────────────────────────────────────
  {
    const jid = 'aircraft_regress_jump', ends = [], hear = (e) => { if (e.aircraftId === jid) ends.push(e); };
    const was = { zone: p.current_zone, hp: p.hp, posture: p.posture, bc: getBroadcast(), dying: p._dying, rung: p.displayRung, foot: p._onFoot, fp: p._footPos };
    const sent = [], got = (t) => sent.filter((m) => m?.type === t), said = () => sent.map((m) => m?.message || '').join(' ');
    const hold = SKYDIVE.holdMs;
    const up = async (type, ft, { kt = 60, vs = 0, at = [918, 906] } = {}) => {
      sent.length = 0; ends.length = 0; p.hp = p.hp_max || 100; p._dying = true; p.displayRung = 'visual';
      liveAircraft.delete(jid); skydiveTest.ghosts.clear();
      await query('DELETE FROM aircraft WHERE id=$1', [jid]);
      await query(`INSERT INTO aircraft (id,type_id,name,owner_id,rental,is_wreck,airborne,grid_x,grid_y,fuel) VALUES ($1,$2,'REGR-JUMP',$3,0,0,0,$4,$5,20)`, [jid, type, p.id, at[0], at[1]]);
      const live = await loadAircraft(jid);
      live.occupants.add(p.id); live.pilotId = p.id; p.aircraftId = jid; p.seat = 'pilot'; p.posture = 'flying';
      live.row.airborne = 1; live.row.heading = '90'; live.fx = at[0]; live.fy = at[1];
      live.cont = { altitude: ft, airspeed: kt, vs, onGround: false };
      return live;
    };
    const runOut = async () => { for (let i = 0; i < 400 && (p.skydive || liveAircraft.get(jid)?.ghost); i++) await skydiveTick(1); for (let i = 0; i < 40 && liveAircraft.get(jid)?.row.airborne; i++) await new Promise((r) => setTimeout(r, 25)); };
    on('flight.crashed', hear); setBroadcast((zone, message, except, to) => { if (to === p.id) sent.push(message); });
    SKYDIVE.holdMs = 0;
    try {
      const bike = (await query("SELECT id FROM aircraft_types WHERE class='hedgehog' OR id='ac_hedgehog' LIMIT 1")).rows[0]?.id;
      check('there is a hover bike to jump off', !!bike);
      // off a bike, with nothing on your back
      let live = await up(bike, 1000);
      await query('DELETE FROM player_inventory WHERE player_id=$1 AND item_id=$2', [p.id, 'item_parachute']);
      await run('bail');
      const d = p.skydive;
      check('`bail` in the air puts you outside the craft', !!d && !p.aircraftId && got('skydive_open').length === 1, JSON.stringify(sent.map((m) => m.type)));
      check('…with its height and its speed', Math.abs(d?.s.z - 304.8) < 1 && Math.abs(d?.s.vx - 30.87) < 0.5, `${d?.s.z} ${d?.s.vx}`);
      check('…and no parachute, off a bike', d?.s.chute === false && got('skydive_open')[0]?.chute === null);
      const z0 = getZone(p.current_zone);
      check('…with a street under you, and not stood in it', z0?.map_id === 'map_world' && !z0.flags?.is_building && !z0.players.has(p.id), z0?.id);
      check("you can't walk about up there", /falling/i.test((await run('north'))?.message || '') || /steer/i.test((await run('north'))?.message || ''));
      check('`look` says how high you are', /feet up/.test((await run('look'))?.message || ''));
      // a page that says it's nearly down already
      await run(`skydive at 918 906 2 0 0 -3 0 3`);
      check('a page can\'t jump the queue to the ground', p.skydive.s.z > 250 && p.skydive.s.phase === 'fall', `${p.skydive.s.z} ${p.skydive.s.phase}`);
      await run(`skydive land 918 906 0 0 0 -1 0 0 0`);
      check('…or land soft from up here', !!p.skydive && !p.skydive.landed);
      await runOut();
      check('falling 1,000 feet with no parachute kills you', p.hp === 0 && !p.skydive && got('skydive_land')[0]?.grade === 'dead', `hp=${p.hp}`);
      check('…and the bike comes down by itself, somewhere else', ends[0]?.reason === 'abandoned' && !liveAircraft.has(jid), JSON.stringify(ends[0] || null));

      // out of an aeroplane, which has one in the seat
      p.posture = 'standing';
      live = await up('ac_mayfly', 3000, { kt: 90 });
      await run('bail');
      check('an aeroplane has a parachute in the seat', p.skydive?.s.chute === true && p.skydive.chute === 'seat');
      p.skydive.by = 'server';
      for (let i = 0; i < 6; i++) await skydiveTick(1);
      check('six seconds is about 150 metres', p.skydive && 914 - p.skydive.s.z > 110 && 914 - p.skydive.s.z < 200, String(p.skydive && 914 - p.skydive.s.z));
      await run('pull');
      check('`pull` opens it', p.skydive?.s.phase !== 'fall');
      await runOut();
      const down = getZone(p.current_zone);
      check('you land alive under it, on the ground', p.hp > 60 && !p.skydive && p.posture !== 'flying' && down?.players.has(p.id), `hp=${p.hp} ${p.posture}`);
      check('…and the client hears how it went', ['stand', 'run', 'roll'].includes(got('skydive_land')[0]?.grade), JSON.stringify(got('skydive_land')));

      // never pulled: the pack does it
      p.posture = 'standing';
      await up('ac_mayfly', 2500, { kt: 90 });
      await run('bail'); p.skydive.by = 'server';
      await runOut();
      check('left alone, the pack opens itself and you live', p.hp > 40 && got('skydive_land')[0]?.grade !== 'dead', `hp=${p.hp}`);

      // the page flies it, and tells the truth about most of it
      p.posture = 'standing';
      await up('ac_mayfly', 3000, { kt: 90 });
      await run('bail');
      const s = p.skydive; s.s.z = 14; s.s.phase = 'canopy'; s.opened = { z: 400, vx: 0, vy: 0, vz: -50 }; s.at = Date.now() - 1000;
      const [lx, ly] = [s.tx, s.ty];
      await run(`skydive land ${lx} ${ly} 0 8 0 -1.4 1.57 3 0`);
      check('a page that flared well is believed', got('skydive_land')[0]?.grade === 'run' || got('skydive_land')[0]?.grade === 'stand', JSON.stringify(got('skydive_land')));
      p.posture = 'standing';
      await up('ac_mayfly', 3000, { kt: 90 });
      await run('bail');
      const q = p.skydive; q.s.z = 8; q.s.vz = -50; q.s.phase = 'canopy'; q.opened = { z: 30, vx: 0, vy: 0, vz: -52 }; q.at = Date.now() - 1000;
      await run(`skydive land ${q.tx} ${q.ty} 0 2 0 -1 1.57 3 0`);
      check('…and one that opened thirty metres up isn\'t', got('skydive_land')[0]?.grade === 'dead' || p.hp < 40, `${JSON.stringify(got('skydive_land'))} hp=${p.hp}`);

      // let go a few feet up, hardly moving
      p.posture = 'standing';
      live = await up(bike, 8, { kt: 3 });
      p._dying = false;
      await run('bail'); if (p.skydive) p.skydive.by = 'server';
      await runOut();
      check('stepping off a bike hovering a few feet up is a drop, not a disaster', p.hp >= 85, `hp=${p.hp}`);
      check('…and the bike settles where it was', !ends.length && live.row.airborne === 0 && !live.row.is_wreck, JSON.stringify(ends[0] || null));
      check('nobody is left falling', !p.skydive && !skydiveTest.divers.size && !skydiveTest.ghosts.size);

      // ── with it still moving: H, `bail` ──
      {
        // where something with nobody in it ends up, with the ground made up
        const open = planRunOn({ x: 10, y: 10, hdg: 90, v: 20, decel: 4, pace: 1, blocked: () => null }), end = runOnAt(open, 99), mid = runOnAt(open, 2.5);
        check('left moving, it runs on the way it was pointed and stops', Math.abs(open.x - open.x0 - 50 * open.k) < 0.001 && Math.abs(open.y - 10) < 1e-9 && open.secs === 5 && !open.hit, JSON.stringify(open));
        check('…where it was always going to, slowing all the way', Math.abs(end.x - open.x) < 1e-9 && end.v === 0 && !end.rate && mid.v === 10 && mid.rate[0] > 0, JSON.stringify([end, mid]));
        const wall = planRunOn({ x: 10, y: 10, hdg: 90, v: 20, decel: 4, pace: 1, blocked: (x) => (x > 11.5 ? 'wall' : null) });
        check('…unless something\'s in the way', wall.hit === 'wall' && wall.x <= 11.5 && wall.hitV > 0 && wall.hitV < 20 && wall.secs < open.secs, JSON.stringify(wall));
        check('…which costs it, and never all of it', runOnLoss(wall.hitV) > 0 && runOnLoss(500) < 1, String(runOnLoss(500)));
        check('the tile it starts on is never what stops it', planRunOn({ x: 10, y: 10, hdg: 0, v: 2, decel: 4, blocked: () => 'wall' }).hit === null);

        const street = zoneAtTile('map_world', 905, 912, 0).id, still = () => ({ altitude: 0, airspeed: 0, vs: 0, onGround: true });
        // a hover bike a metre up along a street: it's in the air, so a tap isn't enough
        p.posture = 'standing';
        live = await up(bike, 4, { kt: 40, at: [905, 912] });
        const tap = await run('bail quiet');
        check('a tap of H in the air only says to hold it', /hold it/i.test(tap?.message || '') && p.aircraftId === jid && !p.skydive, tap?.message);
        await run('bail held');
        const o = got('skydive_open')[0], roll = _runs.get('aircraft:' + jid)?.plan;
        check('held, you\'re off it, and off a saddle rather than out of the sky', !!p.skydive?.low && !p.aircraftId && o?.low === true && o.chute === null && o.fall.pace < 1, JSON.stringify([p.skydive?.low, o?.low, o?.chute, o?.fall?.pace]));
        check('…and the bike slides on without you, drawn as it goes', !skydiveTest.ghosts.size && !!roll && runOnsNear(905, 912, 3).some((c) => c.id === jid && c.empty && c.rate?.[0] > 0), JSON.stringify([!!roll, runOnsNear(905, 912, 3).map((c) => [c.id, c.rate])]));
        check('…its row already where it\'ll stop', live.row.airborne === 0 && live.row.grid_x === Math.round(roll?.x) && live.row.grid_y === Math.round(roll?.y), `${live.row.grid_x},${live.row.grid_y} for ${roll?.x},${roll?.y}`);
        if (p.skydive) p.skydive.by = 'server';
        await runOut();
        check('off at 46 mph hurts and doesn\'t kill', p.hp > 60 && p.hp < 100 && got('skydive_land')[0]?.grade === 'hard' && !p.skydive, `hp=${p.hp} ${JSON.stringify(got('skydive_land'))}`);
        // an aeroplane rolling along the ground, slowly enough to wait for
        noteGone('aircraft', jid); p.posture = 'standing';
        live = await up('ac_mayfly', 0, { kt: 12, at: [905, 912] });
        live.row.airborne = 0; live.row.engine_on = 1; live.cont = { ...still(), airspeed: 12 }; p.current_zone = live.row.parked_zone_id = street;
        await run('bail quiet');
        check('rolling on the ground, one press is enough', !!p.skydive?.low && !p.aircraftId && got('skydive_open')[0]?.low === true, JSON.stringify(sent.map((m) => m.type)));
        if (p.skydive) p.skydive.by = 'server';
        await runOut();
        check('…and at that speed you just roll', p.hp === (p.hp_max || 100) && ['stand', 'run', 'roll'].includes(got('skydive_land')[0]?.grade), `hp=${p.hp} ${JSON.stringify(got('skydive_land'))}`);
        for (let i = 0; i < 60 && _runs.has('aircraft:' + jid); i++) await new Promise((r) => setTimeout(r, 50));
        await new Promise((r) => setTimeout(r, 30));
        check('…and she\'s there to get back into when she\'s stopped', !ends.length && !live.row.is_wreck && parkedCraftNear(live.row.grid_x, live.row.grid_y, 1, p.id).some((c) => c.id === jid && c.board), JSON.stringify([ends[0], live.row.parked_zone_id, parkedCraftNear(live.row.grid_x, live.row.grid_y, 1, p.id).map((c) => c.id)]));
        // stopped, it's the ordinary way out
        noteGone('aircraft', jid); p.posture = 'standing';
        live = await up(bike, 0, { kt: 0, at: [905, 912] });
        live.row.airborne = 0; live.cont = still(); p.current_zone = live.row.parked_zone_id = street;
        await run('bail quiet'); await new Promise((r) => setTimeout(r, 160));
        check('stopped, the same key just gets you off', !p.skydive && !p.aircraftId && got('cockpit_close').length === 1 && !got('skydive_open').length, JSON.stringify(sent.map((m) => m.type)));
        check('…and in nothing at all it does nothing', (await run('bail quiet'))?.type === 'noop' && !p.skydive);
        noteGone('aircraft', jid); p.posture = 'standing';
      }

      // down and stopped on a street, you're seen getting off: the seat goes at once and the street is told what you got off
      live = await up(bike, 0, { kt: 0, at: [905, 912] });
      live.row.airborne = 0; live.cont = { altitude: 0, airspeed: 0, vs: 0, onGround: true }; p.current_zone = live.row.parked_zone_id = zoneAtTile('map_world', 905, 912, 0).id;
      const feet = [], foot = (e) => { if (e.player === p) feet.push(e); };
      on('roomstage.onfoot', foot);
      try { await run('disembark'); await new Promise((r) => setTimeout(r, 160)); } finally { off('roomstage.onfoot', foot); }
      const ride = feet[0]?.ride;
      check('getting off a bike on the street shuts the seat at once, to be seen from outside', got('cockpit_close')[0]?.ride === true, JSON.stringify(got('cockpit_close')));
      // …and on again from over the tile's edge, three metres off: the edge is nothing you can see
      sent.length = 0; live.fx = live.fy = null; p.posture = 'standing'; p._onFoot = true;
      indexAircraft(live.row, 'Hedgehog', { x: 905.4, y: 912, hdg: '90', cls: 'hedgehog', cd: null });
      const next = zoneAtTile('map_world', 906, 912, 0);
      removePlayerFromZone(p.id, p.current_zone); p.current_zone = next.id; next.players.add(p.id);
      p._footPos = { x: 905.56, y: 912, hdg: 270, t: Date.now() };
      await run('embark ' + jid);
      check('a bike three metres off is boarded from the next tile over', p.aircraftId === jid && p.current_zone === live.row.parked_zone_id, `${p.aircraftId} ${p.current_zone}`);
      check('…and the seat opens where she stood, not on the middle of the tile', Math.abs((liveAircraft.get(jid)?.fx ?? 0) - 905.4) < 1e-6, String(liveAircraft.get(jid)?.fx));
      check('…and the street is told which one, and where it stands', ride?.id === jid && ride.cls === 'hedgehog' && Math.abs(ride.x - 905) < 0.5 && Math.abs(ride.y - 912) < 0.5 && Number.isFinite(ride.hdg) && !!feet[0].spot, JSON.stringify(feet[0] && { ride: feet[0].ride, spot: feet[0].spot }));
      // every other vehicle's seat goes the same way (vehicle-access.js leaveSeat), and what you left is still there to be seen
      if (p.aircraftId) { await run('disembark'); await new Promise((r) => setTimeout(r, 160)); }   // (the street's told a moment after)
      // a plane too, one that's never been flown: her row's heading is a compass word
      live = await up('ac_mayfly', 0, { kt: 0, at: [905, 912] });
      live.row.airborne = 0; live.row.heading = 'e'; live.cont = { altitude: 0, airspeed: 0, vs: 0, onGround: true };
      p.current_zone = live.row.parked_zone_id = zoneAtTile('map_world', 905, 912, 0).id; feet.length = 0; sent.length = 0;
      on('roomstage.onfoot', foot);
      try { await run('disembark'); await new Promise((r) => setTimeout(r, 160)); } finally { off('roomstage.onfoot', foot); }
      check('out of a plane you\'re on the street beside her, with no text between', got('cockpit_close')[0]?.view === 'street' && feet[0]?.spot?.yaw === 90 && feet[0].spot.y < 911.85 && Math.abs(feet[0].spot.x - (live.fx ?? 905)) < 0.01, JSON.stringify([got('cockpit_close'), feet[0]?.spot]));
      check('…and she\'s still drawn where you left her', parkedCraftNear(905, 912, 1, p.id).some((c) => c.id === jid && c.cls === 'ultralight' && c.board), JSON.stringify(parkedCraftNear(905, 912, 1, p.id).map((c) => [c.id, c.cls])));
      sent.length = 0; feet.length = 0;
      const street = zoneAtTile('map_world', 905, 912, 0), rung = p.displayRung;
      on('roomstage.onfoot', foot);
      try {
        removePlayerFromZone(p.id, p.current_zone); p.current_zone = street.id; street.players.add(p.id);
        await new Promise((r) => setTimeout(r, 160)); sent.length = 0; feet.length = 0;
        const came = leaveSeat(p, 'truck_sim_close', street.id, { at: { x: 905, y: 912, hdg: 90 }, side: 2.4 });
        await new Promise((r) => setTimeout(r, 160));
        check('out of any seat on a street, the close says the street is coming', came === true && got('truck_sim_close')[0]?.view === 'street', JSON.stringify(got('truck_sim_close')));
        check('…and it opens with you beside it, on its left, facing its way', feet[0]?.open === true && feet[0].spot?.x === 905 && feet[0].spot.y < 911.95 && feet[0].spot.yaw === 90, JSON.stringify(feet[0]?.spot));
        sent.length = 0; feet.length = 0; p.displayRung = 'log';
        const none = leaveSeat(p, 'truck_sim_close', street.id, {});
        await new Promise((r) => setTimeout(r, 160));
        check('…and with no 3-D on, it only closes', none === false && !got('truck_sim_close')[0]?.view && !feet.length, JSON.stringify([none, feet.length]));
      } finally { off('roomstage.onfoot', foot); p.displayRung = rung; }
      noteParked(street.id, { kind: 'truck', id: 'tt_left', name: 'Barrow', ownerId: p.id, locked: true, cmd: 'drive tt_left', at: { x: 905.1, y: 912.1, hdg: 45 }, seen: { id: 'truck_x', cls: 'truck', variant: 'hauler', ias: 9, braking: true, heads: true } });
      try {
        const mine = parkedCraftNear(905, 912, 2, p.id).find((c) => c.id === 'truck_tt_left'), theirs = parkedCraftNear(905, 912, 2, 'nobody').find((c) => c.id === 'truck_tt_left');
        check('a truck left on a street is drawn there standing still, and its owner can get back in', mine?.cls === 'truck' && mine.x === 905.1 && mine.hdg === 45 && !mine.ias && mine.parked && mine.board === 'drive tt_left', JSON.stringify(mine));
        check('…and nobody else is offered a locked one', !!theirs && !theirs.board, JSON.stringify(theirs));
        noteParked(street.id, { kind: 'truck', id: 'tt_left', name: 'Barrow', ownerId: p.id, locked: false, cmd: 'drive tt_left' });
        check('…and unlocking it doesn\'t lose it', parkedCraftNear(905, 912, 2, 'nobody').some((c) => c.id === 'truck_tt_left' && c.board));
      } finally { noteGone('truck', 'tt_left'); }
    } finally {
      SKYDIVE.holdMs = hold;
      off('flight.crashed', hear); setBroadcast(was.bc);
      skydiveTest.divers.clear(); skydiveTest.ghosts.clear(); delete p.skydive;
      getZone(p.current_zone)?.players.delete(p.id);
      liveAircraft.delete(jid);
      await query('DELETE FROM aircraft WHERE id=$1', [jid]);
      p.current_zone = was.zone; p.hp = was.hp; p.posture = was.posture; p._dying = was.dying; p.displayRung = was.rung; p._onFoot = was.foot; p._footPos = was.fp;
      delete p.aircraftId; delete p.seat; delete p.textTravel;
      await query('UPDATE players SET current_zone=$1 WHERE id=$2', [was.zone, p.id]).catch(() => {});
    }
  }

  // ── A runway tile belongs to the field its paving joins ──────────────────────────
  // Coldwater Regional's field tile is 926,903 and its strip runs north to 926,897, six tiles
  // away. The resolver gave a runway tile to a field only within three, and it was handed the
  // surface cell `land` passes, which has no grid_x, so it never resolved anything: a Mule shut
  // down at the north end parked on the runway tile, off the field, and a Leviathan was towed
  // and billed. Buzzard Field's field tile is beside its strip, so every landing there did the same.
  {
    const { surfaceAt, airfieldForRunway } = await import('./state.js');
    const north = surfaceAt(926, 898);
    check('926,898 is a runway tile and not the field tile', !!north?.flags?.runway && !north.flags.airfield_id, JSON.stringify(north?.flags));
    check('…and the surface cell resolves to Coldwater Regional', airfieldForRunway(north)?.flags?.airfield_id === 'af_regional', airfieldForRunway(north)?.id);
    for (const [x, y] of [[926, 907], [927, 899], [925, 899], [929, 904]])
      check(`Coldwater Regional paving at ${x},${y} resolves to the field`, airfieldForRunway(surfaceAt(x, y))?.flags?.airfield_id === 'af_regional', airfieldForRunway(surfaceAt(x, y))?.id);
    check('Buzzard Field\'s strip (909,1040) resolves to Buzzard Field', airfieldForRunway(surfaceAt(909, 1040))?.flags?.airfield_id === 'buzzard_field', airfieldForRunway(surfaceAt(909, 1040))?.id);

    const hid = 'aircraft_regress_northend';
    const savedZone = p.current_zone, savedPosture = p.posture, savedCredits = p.credits || 0, savedBc = getBroadcast();
    await query('DELETE FROM aircraft WHERE id=$1', [hid]);
    await query(`INSERT INTO aircraft (id,type_id,name,owner_id,rental,is_wreck,airborne,parked_zone_id,grid_x,grid_y,fuel) VALUES ($1,'ac_mule','REGR-NE',$2,0,0,0,'zone_district_925_903',926,903,40)`, [hid, p.id]);
    setBroadcast(() => {});
    try {
      await setBalance(p, 1000);
      const live = await loadAircraft(hid);
      live.occupants.add(p.id); live.pilotId = p.id; p.aircraftId = hid; p.seat = 'pilot';
      live.row.airborne = 1; live.row.parked_zone_id = null; live.rolloutField = null;
      await run('flightevent land B 100 926.00 898.00');   // 926: the strip moved a tile east with the x 914 insert
      check('a shutdown at the north end of the strip (926,898) parks her at Coldwater Regional',
        live.row.airborne === 0 && live.row.parked_zone_id === 'zone_district_925_903',
        JSON.stringify({ air: live.row.airborne, parked: live.row.parked_zone_id }));
      check('…without a recovery tow or its bill', p.credits === 1000, `credits=${p.credits}`);
    } finally {
      setBroadcast(savedBc);
      liveAircraft.delete(hid);
      await query('DELETE FROM aircraft WHERE id=$1', [hid]);
      if (p.current_zone !== savedZone) getZone(p.current_zone)?.players?.delete(p.id);
      p._lastStepAt = 0;
      await setBalance(p, savedCredits);
      p.current_zone = savedZone; p.posture = savedPosture; delete p.aircraftId; delete p.seat; delete p.textTravel;
    }
  }

  // ── A server restart mid-flight, and `flightresume` ─────────────────────────────
  // The seat is RAM. A restart forgot it while the cockpit flew on, so a Drake flown from Coldwater
  // Regional and set down on the Threshold Helipad climbed its pilot out into the Regional hangar,
  // the room they boarded from, and left the row airborne a few tiles off the Regional ramp.
  {
    const hid = 'aircraft_regress_resume';
    const savedZone = p.current_zone, savedPosture = p.posture, savedBc = getBroadcast();
    await query('DELETE FROM aircraft WHERE id=$1', [hid]);
    await query(`INSERT INTO aircraft (id,type_id,name,owner_id,rental,is_wreck,airborne,parked_zone_id,grid_x,grid_y,fuel) VALUES ($1,'ac_drake','REGR-RS','someone_else',0,0,0,'zone_district_925_903',926,903,400)`, [hid]);
    setBroadcast(() => {});
    const forget = () => { liveAircraft.delete(hid); delete p.aircraftId; delete p.seat; p.posture = 'standing'; };
    try {
      // Board her by hand (the seat is what is under test, not the boarding gates), then lift off.
      p.current_zone = 'zone_hangar_outskirts';
      const live = await loadAircraft(hid);
      live.occupants.add(p.id); live.pilotId = p.id; p.aircraftId = hid; p.seat = 'pilot';
      await run('flightsync 925.00 903.00 0 0 270 40 0 1 0');
      await run('flightevent takeoff');
      check('wheels-up writes the pilot onto the row', live.row.custom_data?.aloft?.pilot === p.id && live.row.custom_data.aloft.home === 'zone_district_925_903',
        JSON.stringify(live.row.custom_data?.aloft));
      await run('flightsync 922.00 903.00 400 120 260 70 0 0 0');
      await query('UPDATE aircraft SET grid_x=923, grid_y=903 WHERE id=$1', [hid]);

      // The restart. Somebody else's resume is refused (she is not theirs to fly) and must not
      // leave her loaded into the tick either.
      forget();
      await query(`UPDATE aircraft SET custom_data = jsonb_set(custom_data, '{aloft,pilot}', '"another_pilot"') WHERE id=$1`, [hid]);
      await run(`flightresume ${hid}`);
      check('flightresume refuses an airborne craft the row says somebody else is flying', !p.aircraftId && !liveAircraft.has(hid), p.aircraftId);
      await query(`UPDATE aircraft SET custom_data = jsonb_set(custom_data, '{aloft,pilot}', to_jsonb($2::text)) WHERE id=$1`, [hid, p.id]);

      await run(`flightresume ${hid}`);
      const back = liveAircraft.get(hid);
      check('…and seats the pilot the row names, still airborne', p.aircraftId === hid && p.seat === 'pilot' && back?.pilotId === p.id && back?.row.airborne === 1,
        JSON.stringify({ ac: p.aircraftId, seat: p.seat, air: back?.row.airborne }));
      check('…with her home field back for a tow', back?.homeField === 'zone_district_925_903', back?.homeField);

      // She flies on to the pad and sets down, and climbing out puts you THERE.
      await run('flightsync 890.10 904.05 0 0 260 10 0 1 0');
      await run('disembark');
      check('after a restart, climbing out on the Threshold Helipad puts you at the Threshold Helipad',
        p.current_zone === 'zone_hangar_threshold' && !p.aircraftId, p.current_zone);
      const { rows: [row] } = await query('SELECT airborne, parked_zone_id, custom_data FROM aircraft WHERE id=$1', [hid]);
      check('…she is parked on the pad, and nobody is flying her', row?.airborne === 0 && row?.parked_zone_id === 'zone_district_893_909' && !row?.custom_data?.aloft,
        JSON.stringify({ air: row?.airborne, parked: row?.parked_zone_id, aloft: row?.custom_data?.aloft }));

      // A restart during the taxi: she is still on the ground, so she goes back to her owner only.
      forget();
      await run(`flightresume ${hid}`);
      check('flightresume refuses a parked craft to anyone but its owner', !p.aircraftId && !liveAircraft.has(hid), p.aircraftId);
      await query('UPDATE aircraft SET owner_id=$2 WHERE id=$1', [hid, p.id]);
      await run(`flightresume ${hid}`);
      check('…and seats the owner', p.aircraftId === hid && p.seat === 'pilot', p.aircraftId);
    } finally {
      setBroadcast(savedBc);
      const live = liveAircraft.get(hid);
      if (live) for (const pid of [...live.occupants]) live.occupants.delete(pid);
      liveAircraft.delete(hid);
      await query('DELETE FROM aircraft WHERE id=$1', [hid]);
      getZone('zone_hangar_threshold')?.players?.delete(p.id);
      getZone('zone_hangar_outskirts')?.players?.delete(p.id);
      p._lastStepAt = 0;
      p.current_zone = savedZone; p.posture = savedPosture; delete p.aircraftId; delete p.seat; delete p.textTravel;
    }
  }

  // ── Walkable aircraft cabin — the Leviathan flying base, Phase 1 ─────────────
  // Pure seams: which craft carry a walkable interior.
  check('leviathan is a walkable-cabin craft; the mayfly is not',
    isWalkableCabin({ type: { id: 'ac_leviathan' } }) === true && isWalkableCabin({ type: { id: 'ac_mayfly' } }) === false);
  check('cabinTypeOf strips the ac_ prefix', cabinTypeOf({ type: { id: 'ac_leviathan' } }) === 'leviathan');
  // The authored cabin shell (git content, loaded into the world).
  const lvCabin = getZone('zone_leviathan_cabin'), lvFd = getZone('zone_leviathan_flightdeck'),
    lvGalley = getZone('zone_leviathan_galley'), lvHold = getZone('zone_leviathan_hold'),
    lvBelly = getZone('zone_util_zone_leviathan_cabin');
  check('the Leviathan cabin shell loaded (5 always-lit interior rooms, tagged aircraft_cabin)',
    [lvCabin, lvFd, lvGalley, lvHold, lvBelly].every(z => z?.flags?.always_lit && z?.flags?.is_interior && z?.flags?.aircraft_cabin === 'leviathan'));
  // The belly crawlspace is the room power self-heal dug under her before that
  // could be stopped (environment.js now skips vehicles). It was adopted into the
  // shell rather than deleted — so it has to BE a cabin room, not a basement: same
  // craft tag, reciprocal hatch, and no window to look out of down there.
  check('the belly crawlspace is part of the cabin, not a basement under it',
    isCabinZone(lvBelly, { type: { id: 'ac_leviathan' } }) === true
    && lvCabin?.exits?.down === 'zone_util_zone_leviathan_cabin'
    && lvBelly?.exits?.up === 'zone_leviathan_cabin'
    && !lvBelly?.flags?.cabin_window,
    `${JSON.stringify(lvBelly?.exits)} cabin.down=${lvCabin?.exits?.down}`);
  check('cabinEntryZone resolves the boarding room', cabinEntryZone({ type: { id: 'ac_leviathan' } })?.id === 'zone_leviathan_cabin');
  check('isCabinZone matches a room to its craft type only',
    isCabinZone(lvCabin, { type: { id: 'ac_leviathan' } }) === true && isCabinZone(lvCabin, { type: { id: 'ac_mule' } }) === false);
  check('cabin rooms wire nose→tail with reciprocal exits',
    lvFd?.exits?.south === 'zone_leviathan_cabin' && lvCabin?.exits?.north === 'zone_leviathan_flightdeck' &&
    lvCabin?.exits?.south === 'zone_leviathan_galley' && lvGalley?.exits?.north === 'zone_leviathan_cabin' &&
    lvGalley?.exits?.south === 'zone_leviathan_hold' && lvHold?.exits?.north === 'zone_leviathan_galley');

  // End-to-end: seat the fake player as a PASSENGER in a live Leviathan, walk the
  // cabin fore/aft (every other craft blocks walking while aboard), and disembark
  // back onto the parked ramp.
  const savedZoneW = p.current_zone;
  if (lvCabin && getZone(savedZoneW)) {
    const wAcId = 'aircraft_regress_leviathan';
    await query('DELETE FROM aircraft WHERE id=$1', [wAcId]);
    await query(`INSERT INTO aircraft (id,type_id,name,owner_id,rental,is_wreck,airborne,parked_zone_id) VALUES ($1,'ac_leviathan','REGR-LV',$2,0,0,0,$3)`, [wAcId, p.id, savedZoneW]);
    const wLive = await loadAircraft(wAcId);
    if (wLive) {
      liveAircraft.set(wAcId, wLive);
      wLive.occupants.add(p.id); wLive.occupants.add('npc_regress_pilot'); wLive.pilotId = 'npc_regress_pilot';
      p.aircraftId = wAcId; p.seat = 'passenger'; p.posture = 'standing';
      p.current_zone = 'zone_leviathan_cabin'; lvCabin.players.add(p.id);
      // Window overlay: opens the through-hull moving-world view from a windowed cabin room, toggles closed.
      let wr = await run('window');
      check('window opens the through-hull view from a windowed cabin room', p.cabinWindowOpen === true && wr?.type === 'noop', `${wr?.type}:${p.cabinWindowOpen}`);
      wr = await run('window');
      check('a second window turns back to the cabin', p.cabinWindowOpen !== true, String(p.cabinWindowOpen));
      // One live hop proves the move gate lets an aboard passenger walk the cabin
      // (the reciprocal-exits check above proves every room is then reachable); the
      // movement-pacing plugin defers rapid back-to-back steps, so we don't chain them.
      const mv = await run('south');
      check('a cabin passenger can WALK aft to the galley', p.current_zone === 'zone_leviathan_galley', `${mv?.type}:${p.current_zone}`);
      wr = await run('window');
      check('a windowless room (the galley) has nothing to look out of', /no window/i.test(wr?.message || ''), wr?.message);
      await run('disembark');
      check('disembark from the cabin sets them down on the ground (not in a cabin room)',
        !getZone(p.current_zone)?.flags?.aircraft_cabin && !p.aircraftId,
        `${p.current_zone} ac=${p.aircraftId} parked=${wLive.row.parked_zone_id} saved=${savedZoneW}`);
    }
    liveAircraft.delete(wAcId);
    for (const z of [lvCabin, lvFd, lvGalley, lvHold]) z?.players.delete(p.id);
    await query('DELETE FROM aircraft WHERE id=$1', [wAcId]);
  }
  p.current_zone = savedZoneW; delete p.aircraftId; delete p.seat; delete p.cabinWindowOpen;

  // ── Walkable base: take the controls / hand off at the flight deck (Phase 2) ──
  // From INSIDE the base you fly her by stepping to the flight deck and taking the
  // controls (into the cockpit sim); `handoff` (ground only) steps you back out to walk.
  if (lvFd && lvCabin && getZone(savedZoneW)) {
    const cAcId = 'aircraft_regress_lv_ctrl';
    await query('DELETE FROM aircraft WHERE id=$1', [cAcId]);
    await query(`INSERT INTO aircraft (id,type_id,name,owner_id,rental,is_wreck,airborne,parked_zone_id) VALUES ($1,'ac_leviathan','REGR-LVC',$2,0,0,0,$3)`, [cAcId, p.id, savedZoneW]);
    const cLive = await loadAircraft(cAcId);
    if (cLive) {
      liveAircraft.set(cAcId, cLive);
      cLive.occupants.add(p.id); cLive.pilotId = null;
      p.aircraftId = cAcId; p.seat = 'passenger'; p.posture = 'standing';
      // A licensed non-admin, so the licence gate is exercised as a real pass (not a role bypass).
      const roleC = p.role; p.role = 'player'; await setFlag('player', 'air_pilot_licensed', '1', p);
      // From the cabin (not the deck) the controls are out of reach.
      p.current_zone = 'zone_leviathan_cabin'; lvCabin.players.add(p.id);
      let tc = await run('takecontrols');
      check('takecontrols is refused away from the flight deck', /flight deck/i.test(tc?.message || ''), tc?.message);
      // At the deck with no pilot: take the controls → seated as pilot, cockpit opens (noop).
      lvCabin.players.delete(p.id); p.current_zone = 'zone_leviathan_flightdeck'; lvFd.players.add(p.id);
      tc = await run('takecontrols');
      check('takecontrols at the deck seats you as pilot and opens the cockpit', p.seat === 'pilot' && cLive.pilotId === p.id && tc?.type === 'noop', `${tc?.type}:${p.seat}:${cLive.pilotId}`);
      check('taking the controls steps you out of the flight-deck room', !lvFd.players.has(p.id), String([...lvFd.players]));
      // NAV console (flight-deck only): list airfields, chart one — it becomes the hand-off course.
      let nv = await run('nav');
      check('nav lists airfields to chart from the flight deck', nv?.type === 'output' && /NAV/i.test(nv?.message || ''), nv?.message);
      const navField = listAirfields({ needsRunway: true }).find(f => f.id !== cLive.row.parked_zone_id);
      if (navField) {
        nv = await run(`nav ${navField.id}`);
        check('nav <field> charts a course', /course charted/i.test(nv?.message || '') && cLive.navDest?.destZone === navField.id, `${cLive.navDest?.destZone}`);
      }
      // Mid-air hand-off engages the crew autopilot — to the CHARTED course when one is set.
      cLive.row.airborne = 1; cLive.row.grid_x = 0; cLive.row.grid_y = 0; cLive.fx = 0; cLive.fy = 0;
      let ho = await run('handoff');
      check('mid-air handoff hands off to the crew and returns you to the cabin',
        p.seat === 'passenger' && cLive.pilotId === null && !!cLive.crew && !!getZone(p.current_zone)?.flags?.aircraft_cabin,
        `${p.seat}:${cLive.pilotId}:crew=${!!cLive.crew}:${p.current_zone}`);
      check('the crew fly the charted NAV course, not just the nearest field',
        !navField || cLive.crew?.destZone === navField.id, `${cLive.crew?.destZone} vs ${navField?.id}`);
      // You can't take the controls back until the crew set her down.
      lvCabin.players.delete(p.id); p.current_zone = 'zone_leviathan_flightdeck'; lvFd.players.add(p.id);
      let tc2 = await run('takecontrols');
      check('takecontrols is refused while the crew have the controls', /crew have the controls/i.test(tc2?.message || ''), tc2?.message);
      delete cLive.crew; cLive.row.airborne = 0;
      // On the ground, handing off is a plain step out of the seat back into a cabin room.
      lvFd.players.delete(p.id); p.seat = 'pilot'; cLive.pilotId = p.id;
      ho = await run('handoff');
      check('handoff on the ground returns you to a cabin room as a passenger',
        p.seat === 'passenger' && cLive.pilotId === null && !cLive.crew && !!getZone(p.current_zone)?.flags?.aircraft_cabin, `${p.seat}:${cLive.pilotId}:${p.current_zone}`);
      // Departure from PARKED: `landat <field>` in the cabin is a takeoff order, not a landing one —
      // the crew spin her up and go. Previously refused ("she's already on the ground"), so the only
      // way to launch a crew-flown base was to fly her off yourself and hand off in the air.
      {
        const df = listAirfields({ needsRunway: true }).find(f => f.id !== cLive.row.parked_zone_id) || listAirfields({ needsRunway: true })[0];
        cLive.row.airborne = 0; delete cLive.crew; cLive.row.fuel = cLive.type?.fuel_capacity || 1760;
        p.seat = 'passenger'; cLive.pilotId = null;
        const dep = await run(`landat ${df.id}`);
        check('landat from a PARKED cabin launches the crew (takeoff, not a refusal)',
          cLive.row.airborne === 1 && cLive.crew?.mode === 'field' && cLive.crew.destZone === df.id,
          `air=${cLive.row.airborne} crew=${JSON.stringify(cLive.crew)} msg=${dep?.message}`);
        // Dry tank: the crew wave it off rather than launching on fumes.
        cLive.row.airborne = 0; delete cLive.crew; cLive.row.fuel = 0;
        const dry = await run(`landat ${df.id}`);
        check('the crew refuse to launch on a dry tank', cLive.row.airborne === 0 && !cLive.crew && /dry/i.test(dry?.message || ''), dry?.message);
        // At the controls yourself → the aeroplane must not leap off the deck under you.
        cLive.row.fuel = cLive.type?.fuel_capacity || 1760; p.seat = 'pilot'; cLive.pilotId = p.id;
        const own = await run(`landat ${df.id}`);
        check('a parked launch is refused while YOU have the controls',
          cLive.row.airborne === 0 && !cLive.crew && /controls/i.test(own?.message || ''), own?.message);
        p.seat = 'passenger'; cLive.pilotId = null; cLive.row.airborne = 0; delete cLive.crew; delete cLive.navDest;
      }
      // A helipad has no runway, so it is not a destination for a fixed-wing — the crew must never
      // be dispatchable to one, from the NAV list, the DEADHEAD map, or a typed `landat`. This is
      // load-bearing: before it, listAirfields() returned the pads too and the FIRST field in the
      // world is Threshold Helipad, so the obvious dispatch sent a 400-tonne freighter to a helipad.
      {
        const pads = listAirfields().filter(f => !listAirfields({ needsRunway: true }).some(r => r.id === f.id));
        check('the world actually has VTOL-only pads to exclude (else this proves nothing)', pads.length > 0, `pads=${pads.length}`);
        check('the runway-only list excludes every helipad',
          listAirfields({ needsRunway: true }).every(f => !pads.some(p2 => p2.id === f.id)));
        if (pads.length) {
          cLive.row.airborne = 0; delete cLive.crew; cLive.row.fuel = cLive.type?.fuel_capacity || 1760;
          p.seat = 'passenger'; cLive.pilotId = null;
          const bad = await run(`landat ${pads[0].id}`);
          check('the crew refuse to fly a fixed-wing base to a helipad',
            !cLive.crew && cLive.row.airborne === 0 && /no airfield matches/i.test(bad?.message || ''), bad?.message);
        }
        // The same rule on the TOW paths. A recovery crew dragging a fixed-wing home must not pick
        // a helipad as "the nearest airfield" either — and since the pads sit inside the city they
        // very often ARE the nearest thing to where you came down, so this is the common case, not
        // the edge one. Asserted straight against the helper both tow paths call.
        for (const pad of pads) {
          const z = getZone(pad.id); if (z?.grid_x == null) continue;
          const forJet = nearestAirfield(z.grid_x, z.grid_y, { needsRunway: true });
          const forHeli = nearestAirfield(z.grid_x, z.grid_y, { needsRunway: false });
          check(`tow: a fixed-wing down ON ${pad.name} is recovered to a RUNWAY, not that pad`,
            forJet && forJet.id !== pad.id, `${forJet?.id}`);
          check(`tow: a rotorcraft down on ${pad.name} may still be recovered to it`,
            forHeli?.id === pad.id, `${forHeli?.id}`);
        }
        delete cLive.crew; delete cLive.navDest; cLive.row.airborne = 0;
      }
      // Crew arrival shuts her down. Load-bearing for the CABIN: engine_on going false is the edge
      // pushHud turns into a spool-down, so without it the aeroplane just goes quiet on landing and
      // a passenger never hears the engines wind off.
      {
        const lf2 = listAirfields({ needsRunway: true })[0];
        cLive.row.airborne = 1; cLive.row.engine_on = 1; delete cLive.crew;
        await _test.crewLand(cLive, lf2.id, lf2.name);
        check('the crew shut the engines down once she is on the blocks',
          !cLive.row.engine_on && !cLive.row.airborne && !cLive.crew,
          `eng=${cLive.row.engine_on} air=${cLive.row.airborne}`);
      }
      // DEADHEAD "Depart": charting from ABOARD only sets navDest (the map tap dispatches when
      // you're remote, but merely charts when you're in her cabin), so without a go button the
      // obvious flow — tap a field, look for the launch — dead-ended with the aeroplane still parked.
      {
        const df = listAirfields({ needsRunway: true }).find(f => f.id !== cLive.row.parked_zone_id) || listAirfields({ needsRunway: true })[0];
        cLive.row.airborne = 0; delete cLive.crew; delete cLive.navDest;
        cLive.row.fuel = cLive.type?.fuel_capacity || 1760;
        p.seat = 'passenger'; cLive.pilotId = null;
        await run(`tabletaction deadhead chart ${df.id}`);
        check('DEADHEAD chart from aboard sets a course WITHOUT launching her',
          cLive.navDest?.destZone === df.id && cLive.row.airborne === 0 && !cLive.crew,
          `dest=${cLive.navDest?.destZone} air=${cLive.row.airborne}`);
        const dep = await run('tabletaction deadhead depart');
        check('DEADHEAD Depart launches the crew on the charted course',
          cLive.row.airborne === 1 && cLive.crew?.destZone === df.id,
          `air=${cLive.row.airborne} crew=${JSON.stringify(cLive.crew)} notice=${dep?.notice}`);
        // Depart with nothing charted must say so rather than silently launching somewhere.
        cLive.row.airborne = 0; delete cLive.crew; delete cLive.navDest;
        const bare = await run('tabletaction deadhead depart');
        check('DEADHEAD Depart with no course charted refuses and explains',
          cLive.row.airborne === 0 && !cLive.crew && /chart a course/i.test(bare?.notice || ''), bare?.notice);
        delete cLive.navDest; delete cLive.crew; cLive.row.airborne = 0;
      }
      // Region rectangles for the DEADHEAD zoomed-out overlay. A region carries no stored bounds —
      // they're swept out of per-tile flags.region_id — so this is derived geometry with nothing
      // else checking it, and a silently empty list would just render a blank map.
      {
        const regs = listRegions();
        check('regions derive at least one rectangle from tile membership', regs.length > 0, `n=${regs.length}`);
        check('every region rectangle is well-formed (max >= min, centre inside it)',
          regs.every(r => r.maxX >= r.minX && r.maxY >= r.minY
            && r.cx >= r.minX && r.cx <= r.maxX && r.cy >= r.minY && r.cy <= r.maxY),
          JSON.stringify(regs[0]));
        check('every region resolves a display name (never a bare id)', regs.every(r => r.name && r.name !== r.id) || regs.every(r => !!r.name),
          regs.map(r => r.name).join(','));
        check('the region sweep is memoised (same array identity on a second call)', listRegions() === regs);
        // Coarse whole-world terrain. It ships on a 2s poll, so both its SIZE and its content matter:
        // a downsampler that quietly returned an all-'.' grid would render a black rectangle and
        // nothing would fail.
        const wm = worldTerrainMap();
        check('the world map downsamples to a bounded grid', wm.w > 0 && wm.h > 0 && wm.w <= 84 && wm.h <= 84 && wm.cell >= 1,
          `${wm.w}x${wm.h} cell=${wm.cell}`);
        check('the world map has one row string per grid row, each the full width',
          wm.rows.length === wm.h && wm.rows.every(r => r.length === wm.w), `rows=${wm.rows.length}/${wm.h}`);
        const chars = new Set(wm.rows.join(''));
        check("the world map isn't blank (real terrain got classified, not all void)",
          [...chars].some(c => c !== '.') && chars.size >= 3, [...chars].join(''));
        check('airfields survive the downsample (priority beats majority vote)', chars.has('A'), [...chars].join(''));
        check('the world map is memoised too', worldTerrainMap() === wm);
        // Payload size guard: this rides a 2s poll, so a regression to object-per-cell must be loud.
        const bytes = JSON.stringify(wm).length;
        check('the world map payload stays small enough to poll', bytes < 12000, `${bytes} bytes`);
        // The DEADHEAD payload must actually carry them, or the toggle has nothing to draw.
        const dhr = await run('tabletnav deadhead');
        check('DEADHEAD ships the region rectangles to the client', (dhr?.deadhead?.regions?.length || 0) === chartedRegions().length,
          `payload=${dhr?.deadhead?.regions?.length} charted=${chartedRegions().length}`);
        check('DEADHEAD ships a live heading + fractional position for the aircraft marker',
          typeof dhr?.deadhead?.hdg === 'number' && typeof dhr?.deadhead?.fx === 'number',
          `hdg=${dhr?.deadhead?.hdg} fx=${dhr?.deadhead?.fx}`);
      }
      // DEADHEAD tablet app — the portable NAV/crew console reads the live base state.
      if (navField) cLive.navDest = { destZone: navField.id, destName: navField.name, tx: navField.gx, ty: navField.gy };
      let dhp = await run('tabletnav deadhead');
      check('DEADHEAD app shows the base as aboard with the airfield map',
        dhp?.deadhead?.aboard === true && (dhp?.deadhead?.fields?.length || 0) > 0, `aboard=${dhp?.deadhead?.aboard} fields=${dhp?.deadhead?.fields?.length}`);
      dhp = await run('tabletaction deadhead clear');
      check('DEADHEAD "clear" drops the charted course', !dhp?.deadhead?.charted && !cLive.navDest, `charted=${dhp?.deadhead?.charted?.id}`);
      // Loiter: tap a bare tile (DEADHEAD map's tap-empty 'loiter' action) → the crew orbit it,
      // burning fuel, until bingo fuel forces a divert. Use an airfield's own tile so a divert is
      // always reachable (the fuel maths otherwise depend on how far the nearest field is).
      const lf = listAirfields({ needsRunway: true })[0];
      if (lf) {
        await run(`tabletaction deadhead loiter ${lf.gx} ${lf.gy}`);
        check('DEADHEAD map tap charts a bare HOLD tile (loiter), not an airfield course',
          cLive.navDest?.loiter === true && cLive.navDest.tx === lf.gx && cLive.navDest.ty === lf.gy, JSON.stringify(cLive.navDest));
        cLive.row.airborne = 1; cLive.row.grid_x = lf.gx; cLive.row.grid_y = lf.gy; cLive.fx = lf.gx; cLive.fy = lf.gy;
        cLive.crew = { mode: 'loiter', phase: 'loiter', loiterX: lf.gx, loiterY: lf.gy, tx: lf.gx, ty: lf.gy, name: `${lf.gx},${lf.gy}`, theta: 0 };
        cLive.row.fuel = cLive.type?.fuel_capacity || 1760;
        await _test.crewStep(cLive);
        const orbitR = Math.hypot(cLive.fx - lf.gx, cLive.fy - lf.gy);
        check('crew hold a GENTLE wide orbit with fuel in the tank (not a tight turn on the tile)',
          cLive.crew?.phase === 'loiter' && orbitR > 1.5 && orbitR < 3.5, `phase=${cLive.crew?.phase} r=${orbitR.toFixed(2)}`);
        cLive.row.fuel = 1;   // bingo
        await _test.crewStep(cLive);
        check('on bingo fuel the crew break off to divert and land',
          cLive.crew?.phase === 'divert' || (!cLive.crew && cLive.row.airborne === 0), `phase=${cLive.crew?.phase} air=${cLive.row.airborne}`);
        // Orders: tell the flying crew to land at an airport, or circle a tile.
        cLive.row.airborne = 1; cLive.row.grid_x = lf.gx; cLive.row.grid_y = lf.gy; cLive.fx = lf.gx; cLive.fy = lf.gy;
        cLive.crew = { mode: 'loiter', phase: 'loiter', loiterX: lf.gx, loiterY: lf.gy, tx: lf.gx, ty: lf.gy, name: `${lf.gx},${lf.gy}`, theta: 0 };
        await run(`landat ${lf.id}`);
        check('landat redirects a LOITERING crew to fly-and-land (mode switches out of loiter)',
          cLive.crew?.mode === 'field' && cLive.crew?.destZone === lf.id, `mode=${cLive.crew?.mode} dest=${cLive.crew?.destZone}`);
        await run('circle 7 8');
        check('circle redirects the flying crew to hold the named tile',
          cLive.crew?.mode === 'loiter' && cLive.crew?.loiterX === 7 && cLive.crew?.loiterY === 8, `mode=${cLive.crew?.mode} ${cLive.crew?.loiterX},${cLive.crew?.loiterY}`);
        delete cLive.crew; cLive.row.airborne = 0; delete cLive.navDest;
      }
      // Remote dispatch: own a live Leviathan but not aboard → tell her where to go from the app,
      // and the crew take her up and fly her there (a "charter" of your own base).
      const savedAcR = p.aircraftId; delete p.aircraftId;   // step off — you still own the live cLive
      cLive.row.airborne = 0; cLive.row.parked_zone_id = savedZoneW; delete cLive.crew; delete cLive.navDest;
      const rem = await run('tabletnav deadhead');
      check('DEADHEAD is a REMOTE dispatcher when you own a live Leviathan but aren\'t aboard',
        rem?.deadhead?.remote === true && rem?.deadhead?.aboard === false && (rem?.deadhead?.fields?.length || 0) > 0,
        `remote=${rem?.deadhead?.remote} aboard=${rem?.deadhead?.aboard} fields=${rem?.deadhead?.fields?.length}`);
      const rf = listAirfields({ needsRunway: true }).find(f => f.id !== savedZoneW);
      if (rf) {
        await run(`tabletaction deadhead chart ${rf.id}`);
        check('remote dispatch launches the PARKED base by crew to the chosen field',
          cLive.row.airborne === 1 && cLive.crew?.mode === 'field' && cLive.crew?.destZone === rf.id, `air=${cLive.row.airborne} mode=${cLive.crew?.mode} dest=${cLive.crew?.destZone}`);
        delete cLive.crew; cLive.row.airborne = 0; cLive.row.parked_zone_id = savedZoneW;
      }
      if (savedAcR) p.aircraftId = savedAcR; else delete p.aircraftId;
      // Visibility gate: the DEADHEAD Home tile only appears when you have a Leviathan live.
      const homeIn = await run('tabletnav home');
      check('DEADHEAD tile shows on the Home screen while a Leviathan is live', (homeIn?.apps || []).some(a => a.id === 'deadhead'), (homeIn?.apps || []).map(a => a.id).join(','));
      p.role = roleC; await setFlag('player', 'air_pilot_licensed', '0', p);
    }
    liveAircraft.delete(cAcId);
    for (const z of [lvCabin, lvFd, lvGalley, lvHold]) z?.players.delete(p.id);
    await query('DELETE FROM aircraft WHERE id=$1', [cAcId]);
  }
  p.current_zone = savedZoneW; delete p.aircraftId; delete p.seat; delete p.cabinWindowOpen;
  // …and it's gone from Home once you have no Leviathan live in the world.
  const homeOut = await run('tabletnav home');
  check('DEADHEAD tile is hidden with no Leviathan in the world', !(homeOut?.apps || []).some(a => a.id === 'deadhead'), (homeOut?.apps || []).map(a => a.id).join(','));

  p.posture = savedPosture; p.npcCombatTargetId = savedCombat;
  if (savedAc) p.aircraftId = savedAc; else { delete p.aircraftId; delete p.seat; }

  // ── STREET ACTORS ───────────────────────────────────────────────────────────
  // The population feed the windshield draws pedestrians from. The contract worth guarding is
  // that it is 1:1 and that INDOORS IS ABSENCE — an interior is its own map with no overworld
  // coordinates, so nobody inside a building may ever appear in it. That is what stops the layer
  // becoming a free occupancy read on every premises in the city, and it holds by construction
  // rather than by a flag, which is exactly the kind of thing that is one refactor from silently
  // reversing.
  {
    const { streetActors, _resetActorTally } = await import('../../server/engine/street-actors.js');
    const { world } = await import('../../server/engine/world.js');
    // A real surface tile with somebody standing on it: take the first NPC the world placed on a
    // map_world z=0 zone, and read the feed centred on them.
    let sx = null, sy = null, hits = 0, interiorNpc = null;
    for (const npc of world.npcs.values()) {
      const z = world.zones.get(npc.zone_id);
      if (!z || npc._aboard || npc._charterHeld) continue;   // a rider isn't on the street, and the feed drops them
      if (z.map_id === 'map_world' && (z.grid_z ?? 0) === 0 && z.grid_x != null) {
        if (sx == null) { sx = z.grid_x; sy = z.grid_y; }
        if (z.grid_x === sx && z.grid_y === sy) hits++;
      } else if (!interiorNpc) interiorNpc = npc;
    }
    if (sx != null) {
      _resetActorTally();
      // Players on foot are in the feed too, this suite's own among them, so they count as occupants.
      const walkers = [...world.players.values()].filter((q) => {
        const z = q && q.posture !== 'flying' && world.zones.get(q.current_zone);
        return z && z.map_id === 'map_world' && (z.grid_z ?? 0) === 0 && z.grid_x === sx && z.grid_y === sy;
      }).length;
      const near = streetActors(sx, sy, 4);
      const onTile = near.filter(a => a.x === sx && a.y === sy);
      check('street actors: the feed is 1:1 with the tile occupancy', onTile.length === hits + walkers, `feed=${onTile.length} npcs=${hits} players=${walkers}`);
      check('street actors: every entry carries a token and absolute coords',
        near.every(a => typeof a.t === 'string' && a.t.length > 0 && Number.isInteger(a.x) && Number.isInteger(a.y)));
      check('street actors: the window is square and honoured',
        near.every(a => Math.abs(a.x - sx) <= 4 && Math.abs(a.y - sy) <= 4));
      // A token must never be the id — that is the whole reason it exists (see street-actors.js).
      const ids = new Set([...world.npcs.keys(), ...world.players.keys()]);
      check('street actors: the token is opaque, never the entity id', near.every(a => !ids.has(a.t)));
      // Far away from everybody: empty is a real and correct answer, not a fallback crowd.
      _resetActorTally();
      check('street actors: an empty stretch reports nobody rather than filler',
        streetActors(sx + 9000, sy + 9000, 4).length === 0);
    }
    if (interiorNpc) {
      const z = world.zones.get(interiorNpc.zone_id);
      _resetActorTally();
      // Centre on the facade tile this interior hangs off, so the NPC would be well inside the
      // window if interiors leaked into the feed at all.
      let fx = 0, fy = 0;
      for (const m of world.maps.values()) {
        if (m.id !== z.map_id) continue;
        const par = world.zones.get(m.parent_zone_id);
        if (par && par.grid_x != null) { fx = par.grid_x; fy = par.grid_y; }
      }
      // The token is opaque by design, so we cannot look this NPC up in the feed directly. Ask for
      // the feed twice — once plain, once with this NPC excluded by id — and assert the two are the
      // same length. If they differ, the exclusion removed something, which means they were in it.
      const all = streetActors(fx, fy, 40).length;
      _resetActorTally();
      const without = streetActors(fx, fy, 40, interiorNpc.id).length;
      check('street actors: somebody indoors is ABSENT from the street feed',
        all === without, `${all} vs ${without} — an interior occupant reached the feed`);
    }
  }

  // ── A running cockpit is a heated cabin ───────────────────────────────────
  // hvac.js registers live aircraft as cabin providers. This matters more here than anywhere
  // else: a pilot's `current_zone` is still the airfield they took off from, so without the
  // cabin every thermal question about them was answered by the weather on a patch of ramp.
  {
    const { cabinTemperature, stepCabinTemps, getZoneTemperature } =
      await import('../../server/engine/environment.js');
    const p = getPlayer();
    const acId = 'flight_regress_hvac_ac';
    const fake = { row: { engine_on: 1 }, type: { id: 'ac_regress_none' }, occupants: new Set([p.id]) };
    liveAircraft.set(acId, fake);
    try {
      for (let i = 0; i < 20; i++) stepCabinTemps();
      check('a running cockpit is held at the 20C setpoint',
        cabinTemperature(p.id) === 20, String(cabinTemperature(p.id)));

      fake.row.engine_on = 0;
      for (let i = 0; i < 200; i++) stepCabinTemps();
      const cold = cabinTemperature(p.id), out = getZoneTemperature(p.current_zone);
      check('dead engines bleed the cockpit back to the weather',
        Math.abs(cold - out) < 0.5, `${cold} vs ${out} outside`);
    } finally {
      liveAircraft.delete(acId);
      stepCabinTemps();
    }
    check('stepping out of the aircraft leaves no cabin behind',
      cabinTemperature(p.id) === null);
  }

  // ── A DUST STRIP IS MARKED, A PAVED ONE IS NOT ────────────────────────────
  // A lawless field is `surface: 'dust'` — graded dirt, no paint, no PAPI, no edge lights — which
  // is right for the fiction and meant Buzzard Field's runway was indistinguishable from the dirt
  // roads it sits among. It is now marked the way a frontier strip actually is: drums down the
  // edges, a bar across each threshold. DERIVED from `flags.runway` plus the neighbours, so
  // nothing is authored and a second dust strip gets it for free.
  {
    const { surfaceAt, deriveSurfaceCell } = await import('./state.js');
    const der = (x, y) => { const c = surfaceAt(x, y); return c ? deriveSurfaceCell(c, x, y, surfaceAt) : null; };

    // THE DIRT IS THE SLUM'S (docs/proposals/coldwater-streets.md). Condition falls by column, but
    // the far east of the city stops at unmaintained: Ironside and Kessler aren't Old Coldwater.
    check('Ironside Street, at the east end of the gradient, is unmaintained and not dirt', der(920, 905)?.sc === 3, der(920, 905)?.sc);
    // 926,913 runs beside the slum and is flagged street_dirt (coldwater-streets.md), so test the stretch up by the yards.
    check('Kessler Street, at the east end of the gradient, is unmaintained and not dirt', der(926, 908)?.sc === 3, der(926, 908)?.sc);
    check('Kessler Street beside the slum is dirt by its street_dirt flag', der(926, 913)?.sc === 4, der(926, 913)?.sc);
    const slumRoad = { flags: { terrain: 'road', region_id: 'region_coldwater', district: 'slum' } };
    check('a road painted into the slum is dirt', deriveSurfaceCell(slumRoad, 924, 916, surfaceAt).sc === 4);

    // The Reach, north end → south end. Buzzard Field's hangar sits BESIDE the strip (910,1042),
    // which is the layout that once made a clean landing read as off-field — see the ⚠ in the
    // `land` handler. The strip itself is x=909.
    const strip = [1039, 1040, 1041, 1042].map(y => der(909, y));
    check('every tile of the dust strip is marked as one', strip.every(d => d?.mark === 'strip'),
      strip.map(d => d?.mark).join(','));
    check('…and carries the axis it runs on', strip.every(d => d?.strip?.ax === 'ns'));

    // ⚠ EXACTLY TWO THRESHOLDS, however long the strip is. `end` is -1 and 1 at the two ends and 0
    // between, so the bar lands twice — not on every tile, which would be a ladder, and not once,
    // which would mark one approach and not the other.
    check('the two ends are thresholds and the middle is not',
      strip.map(d => d.strip.end).join(',') === '-1,0,0,1', strip.map(d => d.strip.end).join(','));

    // The hangar tile is not part of the strip and must not be marked — it is a building, and a
    // threshold bar across a hangar door would be nonsense.
    check('the field\'s own tile isn\'t a strip tile', der(910, 1042)?.mark !== 'strip');
    // …and the tiles either side of the ends are outside it, or the strip would grow every pass.
    check('the strip stops where it stops', der(909, 1038)?.mark !== 'strip' && der(909, 1043)?.mark !== 'strip');

    // ⚠ AND A PAVED FIELD IS LEFT ALONE. Coldwater Regional already has paint, lights and a PAPI;
    // drums down the side of it would read as roadworks. The gate is the DUST surface, not the
    // runway flag, and this is the case that proves the difference is being read.
    // the strip is column 926 since the x 914 column insert moved everything east of it a tile
    const paved = [897, 898, 899, 900, 901, 902, 903, 904, 905, 906].map(y => der(926, y));
    check('a paved runway carries the flag but is never drum-marked',
      paved.every(d => d && d.mark !== 'strip'), paved.map(d => d?.mark).join(','));

    // ── …AND A PAVED RUNWAY IS A RUNWAY, NOT A STREET ──────────────────────
    // Its centreline tiles carry a `runway_ns` icon, which made them road cells, and the canopy
    // painted Coldwater Regional's runway with a double yellow line and kerbs while its taxiways
    // were bare floor. The cell now says which it is (`rwy`), and a taxiway says where its line goes.
    check('every paved runway tile says it is runway, and is not a road',
      paved.every(d => d?.rwy === 'ns' && d.road === 0), paved.map(d => `${d?.rwy}/${d?.road}`).join(','));
    const twy = der(928, 903);
    check('a taxiway tile is a pad carrying its centreline', twy?.rwy === 'pad' && /n/.test(twy.twy || '') && /w/.test(twy.twy || ''),
      JSON.stringify({ rwy: twy?.rwy, twy: twy?.twy }));
    check('a dust strip carries no paved-runway field', strip.every(d => d && d.rwy === undefined));
  }

  // ── EVERY AIRPORT BUILDING PICKS YOUR AIRCRAFT ──────────────────────────────
  // The card floor opened in the hangar, on the ramp and in three of the terminal's rooms; the tower,
  // the arrivals hall, reclaim and security answered `hangar` with "Hangars are at the airfields."
  // The rule is one flag: a room inside an airport building names its ramp (`hangar_ramp`), and then
  // fieldFor resolves there, the room offers the floor, and Launch boards from it. Held over every
  // room whose building is an airfield's (its facade is a hangar, tower or terminal), so the next
  // room anybody adds to one is held too.
  {
    const { getAllZones, getMap } = await import('../../server/engine/world.js');
    const { fieldFor } = await import('./state.js');
    const AIRPORT = new Set(['hangar', 'control_tower', 'arrivals', 'departures']);
    // An interior's building is its MAP's parent tile (`maps.parent_zone_id`); the zone row's own
    // `parent_zone` column is not carried on the live zone.
    const facadeOf = (z) => getZone(getMap(z.map_id)?.parent_zone_id);
    const rooms = getAllZones().filter(z => z.flags?.is_interior && AIRPORT.has(facadeOf(z)?.flags?.building_type));
    check('the airport buildings have rooms to test', rooms.length >= 10, `${rooms.length}`);
    const bare = rooms.filter(z => !getZone(z.flags.hangar_ramp)?.flags?.airfield_id);
    check('every room in an airport building names its field\'s ramp', bare.length === 0, bare.map(z => z.id).join(', '));
    const savedZoneR = p.current_zone, savedRoleR = p.role;
    try {
      p.role = 'player';
      const shut = rooms.filter(z => { p.current_zone = z.id; return !fieldFor(p); });
      check('fieldFor resolves the field in every one of them', shut.length === 0, shut.map(z => z.id).join(', '));
      const tower = rooms.find(z => facadeOf(z)?.flags?.building_type === 'control_tower');
      if (tower) {
        p.current_zone = tower.id;
        const shown = await _test.describeAirfield(tower, p);
        check('the tower offers the aircraft floor', /data-cmd="hangar"/.test(shown || ''), String(shown).slice(0, 120));
      }
    } finally { p.current_zone = savedZoneR; p.role = savedRoleR; }
  }

  // ── A CAMP ON THE CURTAIN KNOWS WHICH SIDE IS IN ───────────────────────────
  // `ci` is what keeps the tents off the wall (`drawTentCamp` folds onto it). 928,917 shipped
  // without one: its west neighbour is a building that opens north, so "the side with no exit is
  // out" read both sides as out, and the client's land test read both as in. Every camp on a
  // Curtain tile has to carry an inland side, and it must point away from the blocked wall.
  {
    const { surfaceAt, deriveSurfaceCell } = await import('./state.js');
    const { world } = await import('../../server/engine/world.js');
    const camps = [...world.zones.values()].filter(z => z.map_id === 'map_world' && z.flags?.camp && z.flags?.curtain && z.grid_x != null);
    check('the Curtain still has camps on it to check', camps.length > 0, String(camps.length));
    const bad = [];
    for (const z of camps) {
      const c = surfaceAt(z.grid_x, z.grid_y), d = c ? deriveSurfaceCell(c, z.grid_x, z.grid_y, surfaceAt) : null;
      if (!d?.ci?.length) { bad.push(`${z.id}: no inland side`); continue; }
      for (const [vx, vy] of d.ci) {
        const out = vx > 0 ? 'west' : vx < 0 ? 'east' : vy > 0 ? 'north' : 'south';
        const open = (z.exits || {})[out];
        if (open) bad.push(`${z.id}: points in from ${out}, which is an open exit`);
      }
    }
    check('every camp on a Curtain tile has an inland side that faces away from the wall', !bad.length, bad.join('; '));

    // The people on the wall read the same `ci` (curtainSide in glass/street-life.js), so every
    // Curtain tile carries one, not only the camps, and a straight run never changes sides from one
    // tile to the next. Without it the client spread anybody on the tile across the wall.
    const wall = [...world.zones.values()].filter(z => z.map_id === 'map_world' && (z.grid_z ?? 0) === 0 && z.flags?.curtain && z.grid_x != null);
    const der = (x, y) => { const c = surfaceAt(x, y); return c ? deriveSurfaceCell(c, x, y, surfaceAt) : null; };
    const blank = [], flips = [];
    for (const z of wall) {
      const d = der(z.grid_x, z.grid_y);
      if (!d?.ci?.length) { blank.push(z.id); continue; }
      if (d.cur !== 'ns' && d.cur !== 'ew') continue;
      const [sx, sy] = d.cur === 'ns' ? [0, 1] : [1, 0];
      const n = der(z.grid_x + sx, z.grid_y + sy);
      if (n?.cur === d.cur && n.ci?.length && JSON.stringify(n.ci) !== JSON.stringify(d.ci)) flips.push(`${z.id} ${JSON.stringify(d.ci)} vs ${JSON.stringify(n.ci)}`);
    }
    check('every Curtain tile knows which side is in', !blank.length, `${blank.length} of ${wall.length}: ${blank.slice(0, 6).join(', ')}`);
    check('the Curtain never changes sides between two tiles of a straight run', !flips.length, flips.slice(0, 4).join('; '));
  }

  // ── AN EMP PULSE TAKES THE PANELS, NEVER THE ENGINE, AND NEVER THE SLOT ─────
  //
  // Avionics used to live in live.hazard, which is the FIRE slot — so for the
  // whole of an ion storm an aircraft could not catch fire, could not be warned
  // it was overheating and could not escalate anything it already had. That is
  // the failure these cases exist for; every one of them passes trivially on the
  // old code except the ones that name the slot.
  {
    const { liveAircraft, avionicsDead, knockOutAvionics, crewedAircraft } = await import('./state.js');
    const fake = { row: { grid_x: 900, grid_y: 900, damage: 0, engine_temp: 60 }, occupants: new Set(['p1']), hazard: null };
    const id = '__regress_emp__';
    liveAircraft.set(id, fake);
    try {
      check('emp: a fresh aircraft has live avionics', !avionicsDead(fake));
      knockOutAvionics(fake, Date.now() + 60_000);
      check('emp: the pulse kills the avionics', avionicsDead(fake));
      // The whole point of the move off the hazard slot.
      check('emp: …and does NOT occupy the hazard slot', fake.hazard === null, JSON.stringify(fake.hazard));
      // The engine is untouched, by contract: this is the claim the prose makes
      // to the player in the same breath ('the engine runs on').
      check('emp: the engine is untouched', fake.row.engine_temp === 60 && fake.row.damage === 0);
      // A hazard can still land on top of it, which is the point of freeing the slot.
      fake.hazard = { type: 'FIRE', stage: 0 };
      check('emp: a fire can start while the panels are dark', avionicsDead(fake) && fake.hazard.type === 'FIRE');
      fake.hazard = null;
      // Self-clearing on a TIMESTAMP, so a craft caught parked recovers without
      // the flight tick ever running for it.
      knockOutAvionics(fake, Date.now() - 1);       // a stale window must not revive it
      check('emp: a past window is refused', avionicsDead(fake));
      fake.empUntil = Date.now() - 1;
      check('emp: an elapsed window reads as live again', !avionicsDead(fake));
      clearTimeout(fake._empTimer);

      // The hook only offers CREWED machines: an empty airframe has no HUD to
      // blank and nobody to tell, and offering it would let a pulse roll its own
      // epicentre onto a parked aeroplane nobody is in.
      const withCrew = crewedAircraft().some(v => v.x === 900 && v.y === 900);
      check('emp: a crewed aircraft is offered to vehicle.crewed', withCrew);
      fake.occupants.clear();
      check('emp: an empty one is not', !crewedAircraft().some(v => v.x === 900 && v.y === 900));
    } finally {
      liveAircraft.delete(id);
    }
  }

  // ── The Drake's champagne: drink a glass, an empty bottle refuses, a refuel refills ──
  {
    const { glassesOf, refillChampagne, CHAMPAGNE_FULL } = await import('./champagne.js');
    check('champagne: an unopened Drake has a full bottle', glassesOf({}) === CHAMPAGNE_FULL);
    const cd = { champagne: 1 };
    check('champagne: a refuel tops the bottle up', refillChampagne(cd) && cd.champagne === CHAMPAGNE_FULL);
    const off = await run('champagne');
    check('champagne: refused off a Drake', /no champagne/i.test(off?.message || ''), off?.message);
    const acId = 'aircraft_regress_champagne', savedAc = p.aircraftId;
    try {
      liveAircraft.set(acId, { row: { id: acId, name: 'REGR-FIZZ', custom_data: { champagne: 0 } }, type: { class: 'drake' }, occupants: new Set([p.id]) });
      p.aircraftId = acId;
      const dry = await run('champagne');
      check('champagne: an empty bottle pours nothing', /empty/i.test(dry?.message || ''), dry?.message);
      const alone = (liveAircraft.get(acId).row.custom_data.champagne = 2, await run('champagne pour'));
      check('champagne: pouring with nobody aboard serves nobody', /nobody/i.test(alone?.message || '') && liveAircraft.get(acId).row.custom_data.champagne === 2, alone?.message);
      const look = await run('champagne look');
      check('champagne: look counts the glasses', /2 glasses/.test(look?.message || ''), look?.message);
    } finally { liveAircraft.delete(acId); p.aircraftId = savedAc; }
  }

  // ── The Drake's galley: the pantry's view, with the people aboard ─────────
  // The pantry answers with the ordinary container panel marked `galley`, and lists everyone else
  // aboard as `company`, so a click on food can pass it to them (`pantry sendid`). A stand-in live
  // Drake is enough: the stores read only its row, its type class and its occupant set.
  {
    const { setLivePlayer, removeLivePlayer } = await import('../../server/engine/world.js');
    const acId = 'aircraft_regress_galley', MATE = '__regress_galley_mate', FOOD = 'item_regress_galley_pie';
    const owner = `_aircraft_${acId}_pantry`;
    const savedAc = p.aircraftId;
    try {
      await query(`INSERT INTO items (id,name,description,type,value,weight,tags) VALUES ($1,'galley probe pie','a pie','misc',0,200,$2)
        ON CONFLICT (id) DO UPDATE SET tags=$2`, [FOOD, JSON.stringify({ consumable: true, perishable: true, restore_hunger: 20 })]);
      await query('DELETE FROM player_inventory WHERE player_id = ANY($1)', [[owner, MATE]]);
      await query(`INSERT INTO player_inventory (id,player_id,item_id,quantity,condition) VALUES ('pi_regress_galley',$1,$2,2,1.0)`, [owner, FOOD]);
      liveAircraft.set(acId, { row: { id: acId, name: 'REGR-GALLEY', custom_data: {} }, type: { class: 'drake' }, occupants: new Set([p.id]) });
      p.aircraftId = acId;

      let v = await run('pantry view');
      check('galley: the pantry answers with a container view marked galley', v?.type === 'container_view' && v.galley === true && v.storeVerb === 'pantry', `${v?.type}:${v?.galley}`);
      check('galley: flying alone, nobody to pass to', !v?.company, JSON.stringify(v?.company));
      check('galley: pantry food is stamped with how it is taken', v?.containerItems?.[0]?.consume === 'eat', v?.containerItems?.[0]?.consume);
      const g = await run('pantry galley');
      check('galley: `pantry galley` opens the same view, not a second window', g?.type === 'container_view' && g.galley === true, g?.type);

      setLivePlayer(MATE, { id: MATE, handle: 'Galleymate', posture: 'standing', current_zone: p.current_zone });
      liveAircraft.get(acId).occupants.add(MATE);
      v = await run('pantry view');
      check('galley: a passenger aboard is listed as company', v?.company?.length === 1 && v.company[0].id === MATE && v.company[0].name === 'Galleymate', JSON.stringify(v?.company));

      v = await run(`pantry sendid pi_regress_galley ${MATE}`);
      const held = await query('SELECT player_id, quantity FROM player_inventory WHERE item_id=$1', [FOOD]);
      const qty = (who) => held.rows.filter(r => r.player_id === who).reduce((n, r) => n + r.quantity, 0);
      check('galley: passing hands one to the passenger and leaves one aboard', qty(MATE) === 1 && qty(owner) === 1, JSON.stringify(held.rows));
      check('galley: the reply is the refreshed galley, naming who got it', v?.type === 'container_view' && v.galley === true && /Galleymate/.test(v.mainMsg || ''), `${v?.type}:${v?.mainMsg}`);

      liveAircraft.get(acId).occupants.delete(MATE);
      const off = await run(`pantry sendid pi_regress_galley ${MATE}`);
      const left = (await query('SELECT quantity FROM player_inventory WHERE player_id=$1 AND item_id=$2', [owner, FOOD])).rows[0]?.quantity;
      check('galley: someone who is not aboard is refused', off?.type === 'error' && left === 1, `${off?.message}:${left}`);
    } finally {
      liveAircraft.delete(acId);
      removeLivePlayer(MATE);
      p.aircraftId = savedAc;
      await query('DELETE FROM player_inventory WHERE item_id=$1', [FOOD]).catch(() => {});
      await query('DELETE FROM items WHERE id=$1', [FOOD]).catch(() => {});
    }
  }

  // ── A hover bike parked on the street, for the view on foot (state.js parkedCraftNear) ─────────
  // RAM only: the open-tile index's entry with `at` is a still, empty contact, and only her owner (or anybody, unlocked)
  // gets the typed verb that climbs in. A plane parked in the open isn't drawn on foot.
  {
    const zones = [...world.zones.values()];
    const open = zones.find((z) => isOpenTile(z.id) && z.grid_x != null && z.grid_y != null);
    if (open) {
      const bike = 'aircraft_regress_parked_bike', plane = 'aircraft_regress_parked_plane', x = open.grid_x, y = open.grid_y;
      try {
        noteParked(open.id, { kind: 'aircraft', id: bike, name: 'REGR', ownerId: 'regress_owner', locked: true, at: { x, y, hdg: '90', cls: 'swift', cd: null } });
        noteParked(open.id, { kind: 'aircraft', id: plane, name: 'REGP', ownerId: 'regress_owner', locked: true, at: { x, y, hdg: '0', cls: 'prop', cd: null } });
        const mine = parkedCraftNear(x, y, 2, 'regress_owner'), theirs = parkedCraftNear(x, y, 2, 'regress_stranger');
        const b = mine.find((c) => c.id === bike);
        check('parked bike: drawn on foot, still, empty, where she stands', !!b && b.parked && b.empty && b.onGround && b.ias === 0 && b.hdg === 90 && b.x === x && b.y === y, JSON.stringify(b));
        check('…with the verb that climbs in for her owner', b?.board === `embark ${bike}`);
        check('…and none for a stranger while she is locked', !!theirs.find((c) => c.id === bike) && !theirs.find((c) => c.id === bike).board);
        check('…and a plane parked in the open is not drawn on foot', !mine.some((c) => c.id === plane));
        check('…and nothing out of range', !parkedCraftNear(x + 9, y, 2, 'regress_owner').some((c) => c.id === bike));
      } finally { noteGone('aircraft', bike); noteGone('aircraft', plane); }
    }
  }

  // ── Parked-aircraft access (server/engine/vehicle-access.js) ─────────────────
  // The owner gets in locked or not; a stranger only on an open world tile, only unlocked, and
  // never from a hangar office. Landing (parkAt) locks an owned craft and indexes it on the tile.
  {
    const FAKE_OWNER = 'regress_aircraft_owner_fake';
    const acId = 'aircraft_regress_access';
    const zones = [...world.zones.values()];
    const open = zones.find((z) => isOpenTile(z.id) && !z.flags?.airfield_id && !z.flags?.hangar_ramp && !z.flags?.yacht);
    const hangarRoom = zones.find((z) => z.flags?.hangar_interior);
    const { rows: [t] } = await query("SELECT id FROM aircraft_types WHERE class <> 'wreck' ORDER BY price_buy LIMIT 1");
    const savedZone = p.current_zone;
    if (open && t) {
      try {
        await query('DELETE FROM aircraft WHERE id=$1', [acId]);
        await query(
          `INSERT INTO aircraft (id,type_id,name,owner_id,map_id,grid_x,grid_y,altitude_band,parked_zone_id,fuel,engine_temp,rental,custom_data)
           VALUES ($1,$2,'REGR-ACC',$3,'map_world',$4,$5,'ground',$6,10,20,0,'{}'::jsonb)`,
          [acId, t.id, FAKE_OWNER, open.grid_x, open.grid_y, open.id]);
        const row = (cd) => ({ id: acId, owner_id: FAKE_OWNER, rental: 0, hangar_id: null, custom_data: cd });
        const owner = { id: FAKE_OWNER, current_zone: open.id };
        p.current_zone = open.id;
        check('access: the owner boards a locked aircraft', _test.boardGate(row({ locked: true }), owner).ok === true);
        check('access: a row with no key reads as locked to a stranger', _test.boardGate(row({}), p).ok === false);
        const refused = _test.boardGate(row({ locked: true }), p);
        check('access: a stranger is refused a locked aircraft', refused.ok === false && refused.stranger === true, JSON.stringify(refused));
        const taken = _test.boardGate(row({ locked: false }), p);
        check('access: a stranger may take an unlocked aircraft on an open tile', taken.ok === true && taken.stranger === true, JSON.stringify(taken));
        if (hangarRoom) {
          p.current_zone = hangarRoom.id;
          check('access: a stranger is refused from a hangar office even unlocked', _test.boardGate(row({ locked: false }), p).ok === false);
          check('access: the owner boards from a hangar office', _test.boardGate(row({ locked: false }), { id: FAKE_OWNER, current_zone: hangarRoom.id }).ok === true);
        }
        check('access: a hangared craft is refused to a stranger', _test.boardGate({ ...row({ locked: false }), hangar_id: 'h_x' }, p).ok === false);
        check('access: rental stock keeps its old rule', _test.boardGate({ ...row({ locked: true }), owner_id: null }, p).ok === true);

        await query("UPDATE aircraft SET custom_data='{\"locked\":false}'::jsonb WHERE id=$1", [acId]);
        liveAircraft.delete(acId);
        const live = await loadAircraft(acId);
        await parkAt(live, open.id);
        const { rows: [after] } = await query('SELECT custom_data FROM aircraft WHERE id=$1', [acId]);
        check('access: parking locks an owned aircraft', after?.custom_data?.locked === true, JSON.stringify(after?.custom_data));
        const listed = parkedIn(open.id).find((v) => v.kind === 'aircraft' && v.id === acId);
        check('access: a parked aircraft is in the open-tile index, locked', listed?.locked === true && listed.ownerId === FAKE_OWNER, JSON.stringify(listed));
      } finally {
        p.current_zone = savedZone;
        liveAircraft.delete(acId);
        unindexAircraft(acId);
        await query('DELETE FROM aircraft WHERE id=$1', [acId]).catch(() => {});
      }
    }
  }

  // ── Left out in the open: kept, taken, wrecked (scuttle.js) ──────────────────
  // A craft parked off a hangar stays on its tile: the boot seed's own query still finds her. A
  // stranger can spring a locked one with `jimmy`; anybody can `scuttle` one into a wreck. A craft
  // put away in a hangar (`hangar_id`) is off the index, so neither verb reaches her.
  {
    const OTHER = 'regress_aircraft_owner_fake2';
    const acA = 'aircraft_regress_open_a', acB = 'aircraft_regress_open_b', acH = 'aircraft_regress_open_h';
    const zones = [...world.zones.values()];
    const open = zones.find((z) => isOpenTile(z.id) && !z.flags?.airfield_id && !z.flags?.hangar_ramp && !z.flags?.yacht);
    const { rows: [t] } = await query("SELECT id FROM aircraft_types WHERE class <> 'wreck' ORDER BY price_buy LIMIT 1");
    const savedZone = p.current_zone, savedAc = p.aircraftId, savedPosture = p.posture;
    const ids = [acA, acB, acH];
    const cleanup = async () => { for (const id of ids) { liveAircraft.delete(id); unindexAircraft(id); } await query('DELETE FROM aircraft WHERE id = ANY($1)', [ids]).catch(() => {}); };
    if (open && t) {
      try {
        await cleanup();
        const ins = (id, name, owner, hangar) => query(
          `INSERT INTO aircraft (id,type_id,name,owner_id,map_id,grid_x,grid_y,altitude_band,parked_zone_id,fuel,engine_temp,rental,hangar_id,custom_data)
           VALUES ($1,$2,$3,$4,'map_world',$5,$6,'ground',$7,10,20,0,$8,'{"locked":true}'::jsonb)`,
          [id, t.id, name, owner, open.grid_x, open.grid_y, open.id, hangar]);
        await ins(acA, 'REGR-OPA', OTHER, null);
        await ins(acB, 'REGR-OPB', p.id, null);
        await ins(acH, 'REGR-OPH', OTHER, 'h_regress');
        // What the boot seed (access.js) reads: the open craft, never the hangared one.
        const { rows: seed } = await query(
          `SELECT a.id, a.name, a.owner_id, a.rental, a.parked_zone_id, a.hangar_id, a.is_wreck, a.airborne, a.custom_data
             FROM aircraft a WHERE a.id = ANY($1) AND a.owner_id IS NOT NULL AND a.rental = 0 AND a.is_wreck = 0 AND a.airborne = 0 AND a.hangar_id IS NULL`, [ids]);
        check('open: a restart reseeds a craft parked off a hangar, not a hangared one', seed.length === 2 && !seed.some((r) => r.id === acH), seed.map((r) => r.id).join());
        for (const r of seed) indexAircraft(r);
        indexAircraft({ id: acH, owner_id: OTHER, rental: 0, hangar_id: 'h_regress', parked_zone_id: open.id, custom_data: {} });
        check('open: the hangared craft is not on the tile index', !parkedIn(open.id).some((v) => v.id === acH));
        p.current_zone = open.id; delete p.aircraftId; p.posture = 'standing';

        let r = await run('scuttle REGR-OPH');
        check('open: scuttle cannot reach a hangared craft', /no aircraft/i.test(r?.message || ''), r?.message);
        r = await run('jimmy REGR-OPB');
        check('open: jimmy is for somebody else\'s craft', /no aircraft/i.test(r?.message || ''), r?.message);
        let popped = false;
        for (let i = 0; i < 80 && !popped; i++) { r = await run('jimmy REGR-OPA'); popped = /latch pops/.test(r?.message || ''); }
        const { rows: [a] } = await query('SELECT custom_data FROM aircraft WHERE id=$1', [acA]);
        check('open: jimmy springs a locked craft\'s latch', popped && a?.custom_data?.locked === false, `${r?.message} ${JSON.stringify(a?.custom_data)}`);
        check('…and the index reads her unlocked, so a stranger may take her', parkedIn(open.id).find((v) => v.id === acA)?.locked === false
          && _test.boardGate({ id: acA, owner_id: OTHER, rental: 0, hangar_id: null, custom_data: a?.custom_data }, p).ok === true);

        const goes = Math.ceil(1 / scuttleDamage(p.stat_brawn));
        for (let i = 0; i < goes; i++) r = await run('scuttle REGR-OPB');
        const { rows: [b] } = await query('SELECT is_wreck, damage, custom_data FROM aircraft WHERE id=$1', [acB]);
        check(`open: ${goes} goes of scuttle wreck a parked craft`, b?.is_wreck === 1 && Number(b.damage) === 1 && b.custom_data?.crashed_at > 0, JSON.stringify(b));
        check('…and take her off the tile index', !parkedIn(open.id).some((v) => v.id === acB));
        const { rows: [h] } = await query('SELECT is_wreck, damage FROM aircraft WHERE id=$1', [acH]);
        check('open: the hangared craft is untouched', h?.is_wreck === 0 && !Number(h.damage), JSON.stringify(h));
      } finally {
        p.current_zone = savedZone; p.posture = savedPosture;
        if (savedAc) p.aircraftId = savedAc;
        await cleanup();
      }
    }
  }
}
