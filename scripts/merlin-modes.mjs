// THE GATE FOR THE MERLIN'S HOVER, LOCK, BOOST AND PIT (client/game/js/panels/merlin-modes.js).
//
// Drives the flight model's `merlin` and `merlin_road` rows and the mode glue headlessly, the way
// cockpit.js does each frame, and asks what a player would notice:
//   HOVER refuses high, fast and over water, comes down to the road row at ride height, and climbs
//         back to the heli row;
//   the road row accelerates like a car and BOOST makes it faster, then overheats and cuts out;
//   PIT holds the limiter;
//   LOCK finds the car park's painted pads (the same numbers the `car_park` arm paints) and puts it
//         on the pad's centre, squared to the lot, landed, with the collective shut;
//   the settle lands every hover car and bike by itself from a dropped lever, and only stops doing it
//         when it's going too fast;
//   the bikes come down much quicker than the cars, no car or bike raises a helicopter's rotor warnings, and
//         the dash's STALL lamp means the fans have stopped in the air.
// `node scripts/merlin-modes.mjs`, exit 1 on failure.
import { TYPES, createState, step } from '../client/game/js/panels/flight-model.js';
import { MR, newMerlinState, merlinHover, merlinLock, merlinBoostOn, merlinSettle, merlinBrake, merlinRoad, merlinParkable, fansStalled, settleMaxKt, stepMerlin, seatEyeOver, EYE_BLEND_FT, CAR_PARK_PADS } from '../client/game/js/panels/merlin-modes.js';
import { altitudeTiles, flightHeight, flightHighZ, FLIGHT_EYE_H, FLIGHT_CLIMB_LIFT } from '../client/shared/flight-height.js';
import { HOVER_CARS } from '../client/shared/hover-cars.js';
import { HOVER_BIKES } from '../client/shared/hover-bikes.js';
import { m2t, t2m } from '../client/shared/world-scale.js';

let fails = 0, checks = 0;
const ok = (c, m) => { checks++; if (!c) { fails++; console.log('  FAIL  ' + m); } };
const toasts = [];
const fx = { toast: (t) => toasts.push(t) };
const last = () => toasts[toasts.length - 1] || '';

const s = createState(TYPES.merlin);
Object.assign(s, { onGround: false, altitude: 40, airspeed: 20, groundFt: 0 });
const F = { s, P: TYPES.merlin, heli: true, engineOn: true, pos: { x: 10, y: 10 }, input: { throttle: 0.5 }, mr: newMerlinState(), biomeBelow: 'urban' };
const cells = { '11,10': { bt: 'car_park', ent: 'north' } };
const cellAt = (x, y) => cells[x + ',' + y] || { biome: 'urban' };
const run = (secs, inp = {}) => {
  for (let i = 0; i < secs * 60; i++) {
    step(s, { power: true, ...F.input, ...inp, boost: merlinBoostOn(F), pit: F.mr.pit }, F.P, 1 / 60);
    stepMerlin(F, s, 1 / 60, fx, cellAt);
  }
};

// HOVER's refusals.
s.altitude = 300; merlinHover(F, fx.toast);
ok(F.mr.mode === 'air' && /100 ft/.test(last()), 'HOVER came down from 300 ft');
s.altitude = 40; s.airspeed = 60; merlinHover(F, fx.toast);
ok(F.mr.mode === 'air' && /32 kt/.test(last()), 'HOVER came down at 60 kt');
s.airspeed = 20; F.waterBelow = true; merlinHover(F, fx.toast);
ok(F.mr.mode === 'air' && /water/.test(last()), 'HOVER came down over water');
F.waterBelow = false;

// Down to the road.
merlinHover(F, fx.toast); ok(F.mr.mode === 'down', 'HOVER did not start the descent');
run(MR.DOWN_S + 0.6);
ok(F.mr.mode === 'road' && F.P === TYPES.merlin_road && !F.heli, 'the descent did not hand over to the road row');
ok(Math.abs(s.altitude - TYPES.merlin_road.rideFt) < 0.3, 'not at ride height on the road (' + s.altitude.toFixed(2) + ' ft)');

// The road: a car's pull-away, then BOOST, then the cut-out.
s.airspeed = 0; F.input.throttle = 1; run(3);
ok(s.airspeed > 45 && s.airspeed < 60, '0 to ~52 kt in 3 s, got ' + s.airspeed.toFixed(1));
run(6);
const flat = s.airspeed;
F.mr.key = true; run(3);
ok(s.airspeed > flat + 10, 'BOOST did not add speed (' + flat.toFixed(1) + ' to ' + s.airspeed.toFixed(1) + ')');
run(MR.BOOST_HEAT_S);
ok(F.mr.over > 0 && !merlinBoostOn(F) && /overheat/.test(last()), 'BOOST did not overheat and cut out');
F.mr.key = false;

// PIT.
F.mr.pit = true; run(6);
ok(Math.abs(s.airspeed - TYPES.merlin_road.pitKt) < 0.5, 'PIT did not hold ' + TYPES.merlin_road.pitKt + ' kt (' + s.airspeed.toFixed(1) + ')');
F.mr.pit = false;

// Brake to a stop, then back up into flight.
F.input.throttle = 0; run(4, { brake: 1 });
ok(s.airspeed <= 0.5, 'the brake did not stop it (' + s.airspeed.toFixed(1) + ' kt)');
merlinHover(F, fx.toast); F.input.throttle = 0.62; run(MR.UP_S + 0.5);
ok(F.mr.mode === 'air' && F.P === TYPES.merlin && F.heli && s.altitude > 5, 'HOVER did not climb back to the heli row');

// LOCK, onto the car park's nearest pad.
merlinLock(F, fx.toast, cellAt);
ok(!F.mr.lock && /no pad|line up/.test(last()), 'LOCK took it away from a pad');
const [lx, ly] = CAR_PARK_PADS[0];
const px = 11 - lx, py = 10 - ly;   // facePt with the entrance north
F.pos = { x: px + 0.05, y: py - 0.03 }; s.airspeed = 2; s.altitude = 10; s.vs = 0;
stepMerlin(F, s, 1 / 60, fx, cellAt);
ok(F.mr.lockReady, 'LOCK is not lit over a pad, slow');
merlinLock(F, fx.toast, cellAt);
ok(!!F.mr.lock, 'LOCK did not take it over a pad');
for (let i = 0; i < (MR.LOCK_S + 0.5) * 60; i++) stepMerlin(F, s, 1 / 60, fx, cellAt);
ok(Math.hypot(F.pos.x - px, F.pos.y - py) < 1e-6, 'LOCK did not centre it on the pad');
ok(s.onGround && s.altitude === 0 && F.input.throttle === 0, 'LOCK did not land it with the collective shut');
ok(s.heading % 90 < 1e-6 || 90 - (s.heading % 90) < 1e-6, 'LOCK did not square it to the lot (' + s.heading + ')');

// The boost's flame: strongest just after it lights, weaker as the heat runs up, out when let go.
{
  const F2 = { s: createState(TYPES.merlin), P: TYPES.merlin, heli: true, engineOn: true, pos: { x: 0, y: 0 }, input: { throttle: 0.5 }, mr: newMerlinState() };
  const tick = (n) => { for (let i = 0; i < n; i++) stepMerlin(F2, F2.s, 1 / 60, fx, () => null); };
  F2.mr.key = true;
  tick(9);
  const flare = F2.mr.flame;
  tick(60);
  const settled = F2.mr.flame;
  tick(Math.round((MR.BOOST_HEAT_S - 1.3) * 60));
  const late = F2.mr.flame;
  ok(flare > 1.2, 'the boost flame does not flare as it lights (' + flare.toFixed(2) + ')');
  ok(flare > settled && settled > late, 'the boost flame does not settle and then die down as the heat runs up (' + [flare, settled, late].map((v) => v.toFixed(2)).join(' > ') + ')');
  F2.mr.key = false; tick(30);
  ok(F2.mr.flame === 0, 'the boost flame is still lit after letting go');
}

// THE SETTLE, for every hover car and bike. `fly` is the cockpit's frame: F held (`down`) runs the lever
// off in the air and is the brake on the road, and the seat's own numbers decide what a contact is
// (over 800 ft/min is a crash). Returns what happened on the way down.
const CRASH_FPM = 800;
function fly(cls, { alt, kt = 0, secs = 20, down = true, groundFt = 0, water = false, engineOn = true, hz = 60, lever = 0.38, boost = false, push = false }) {
  const row = TYPES[(HOVER_CARS[cls] || HOVER_BIKES[cls]).air];
  const st = createState(row);
  Object.assign(st, { onGround: false, altitude: groundFt + alt, airspeed: kt, groundFt, rpm: 1 });
  const said = [], G = { s: st, P: row, heli: true, engineOn, pos: { x: 0, y: 0 }, input: { throttle: lever }, mr: newMerlinState(cls), waterBelow: water, throttleKey: down ? -1 : 0 };
  const out = { G, st, said, touch: null, lowNr: false, back: 0, roadAt: null, roadKt: null, roadVs: null };
  const dt = 1 / hz, sub = Math.max(1, Math.round(60 / hz));
  for (let t = 0; t < secs; t += dt) {
    if (G.throttleKey) G.input.throttle = merlinRoad(G) ? (G.throttleKey > 0 ? 1 : 0) : Math.min(1, Math.max(0, G.input.throttle + G.throttleKey * dt * 0.5));
    if (boost) st.airspeed = kt;
    for (let i = 0; i < sub; i++) {
      const vs = st.vs, was = st.onGround;
      step(st, { power: engineOn, throttle: G.input.throttle, elevator: push && !merlinRoad(G) ? -1 : 0, settle: merlinSettle(G), brake: merlinBrake(G, G.throttleKey < 0) }, G.P, 1 / 60);
      if (st.onGround && !was && out.touch == null) out.touch = -vs;
    }
    const vs = st.vs;
    stepMerlin(G, st, dt, { toast: (m) => said.push(m) }, () => null);
    if (G.mr.mode === 'road' && out.roadAt == null) { out.roadAt = t; out.roadKt = st.airspeed; out.roadVs = -vs; }
    if (G.mr.mode === 'air' && !st.onGround && st.lowNr) out.lowNr = true;
    out.back = Math.min(out.back, st.airspeed);
  }
  return out;
}
for (const cls of [...Object.keys(HOVER_CARS), ...Object.keys(HOVER_BIKES)]) {
  const top = settleMaxKt({ mr: { cls } });
  // Hold F and nothing else, from a hover and moving: down on the cushion, softly, stopped, and not backing up.
  for (const [alt, kt] of [[60, 0], [200, 0], [200, 100], [40, Math.floor(top)]]) {
    const o = fly(cls, { alt, kt }), at = cls + ' from ' + alt + ' ft at ' + kt + ' kt: ';
    ok(o.G.mr.mode === 'road' && o.touch == null, at + 'did not settle onto the cushion (' + o.G.mr.mode + (o.touch != null ? ', touched at ' + o.touch.toFixed(0) + ' ft/min' : '') + ')');
    ok(o.roadVs < 260, at + 'reached the cushion at ' + (o.roadVs || 0).toFixed(0) + ' ft/min');
    ok(!o.lowNr, at + 'the low RPM horn sounded on the way down');
    ok(Math.abs(o.st.airspeed) < 0.6 && merlinParkable(o.G), at + 'still doing ' + o.st.airspeed.toFixed(1) + ' kt with the brake held');
    ok(o.back > -0.6, at + 'the press that brought it down backed it up (' + o.back.toFixed(1) + ' kt)');
  }
  // W and F together: the push must not carry it past the limit, and one that was flat out slows down into it.
  for (const [alt, kt] of [[200, 0], [200, TYPES[(HOVER_CARS[cls] || HOVER_BIKES[cls]).air].vne]]) {
    const o = fly(cls, { alt, kt, push: true });
    ok(o.G.mr.mode === 'road' && o.touch == null && o.roadVs < 260, cls + ' from ' + alt + ' ft at ' + kt + ' kt, W and F held: did not settle (' + o.G.mr.mode + (o.touch != null ? ', touched at ' + o.touch.toFixed(0) + ' ft/min' : '') + ')');
  }
  // The limit is only for coming down: with the lever up it still flies past it.
  { const row = TYPES[(HOVER_CARS[cls] || HOVER_BIKES[cls]).air], st = createState(row); Object.assign(st, { onGround: false, altitude: 900, airspeed: 60, groundFt: 0, rpm: 1 });
    for (let i = 0; i < 6 * 60; i++) step(st, { power: true, throttle: 0.4, elevator: -1, settle: st.airspeed <= top ? top : 0 }, row, 1 / 60);
    ok(st.airspeed > row.vne, cls + ': level flight no longer reaches its top speed (' + st.airspeed.toFixed(0) + ' of ' + row.vne + ' kt)'); }
  // A slow machine drops frames: ten a second is still a soft arrival.
  { const o = fly(cls, { alt: 200, kt: 60, hz: 10 }); ok(o.G.mr.mode === 'road' && o.touch == null && o.roadVs < 400, cls + ': at 10 frames a second it did not settle (' + o.G.mr.mode + ', ' + (o.touch ?? o.roadVs ?? 0).toFixed(0) + ' ft/min)'); }
  // Moving, with the lever down and nothing held, it goes over still rolling and doesn't drive itself on.
  { const o = fly(cls, { alt: 60, kt: 90, down: false, lever: 0, secs: 12 }); ok(o.roadKt > 40 && o.st.airspeed < o.roadKt, cls + ': did not roll on from its landing and slow (' + (o.roadKt || 0).toFixed(0) + ' to ' + o.st.airspeed.toFixed(0) + ' kt)'); }
  // Flat out it won't, and it says so; with the engine off it won't either.
  { const o = fly(cls, { alt: 300, kt: Math.ceil(top) + 5, boost: true, secs: 12 }); ok(o.touch > CRASH_FPM && o.said.some((m) => /TOO FAST/.test(m)), cls + ': flat out it did not come down hard, warned (' + (o.touch || 0).toFixed(0) + ' ft/min, "' + o.said.join('", "') + '")'); }
  { const o = fly(cls, { alt: 300, engineOn: false, secs: 14 }); ok(o.touch > CRASH_FPM && o.G.mr.mode === 'air', cls + ': the settle caught it with the engine off'); }
  // On a roof or a hill it lands softly on its feet; over water it warns and never goes over to the road.
  { const o = fly(cls, { alt: 120, groundFt: 60 }); ok(o.G.mr.mode === 'air' && o.st.onGround && o.touch < 260, cls + ': on a roof it did not land softly on its feet (' + o.G.mr.mode + ', ' + (o.touch || 0).toFixed(0) + ' ft/min)'); }
  { const o = fly(cls, { alt: 120, water: true }); ok(o.G.mr.mode === 'air' && o.said.some((m) => /WATER/.test(m)), cls + ': over water it did not warn'); }
}
// THE BIKES' DROP (flight-model.js BIKE_LIFT): much quicker down than the cars, and as fine near the hover.
{
  const held = (cls, lever) => { const row = TYPES[(HOVER_CARS[cls] || HOVER_BIKES[cls]).air], st = createState(row); Object.assign(st, { onGround: false, altitude: 4000, airspeed: 0, groundFt: 0, rpm: 1 });
    for (let i = 0; i < 6 * 60; i++) step(st, { power: true, throttle: lever, settle: 100 }, row, 1 / 60); return -st.vs; };
  const car = fly('merlin', { alt: 200 }).roadAt, carSink = held('merlin', 0), carFine = held('merlin', 0.36);
  for (const cls of Object.keys(HOVER_BIKES)) {
    const row = TYPES[HOVER_BIKES[cls].air], at = fly(cls, { alt: 200 }).roadAt;
    ok(at < car * 0.7, cls + ': not much quicker down from 200 ft than a car (' + (at || 0).toFixed(1) + ' s to ' + car.toFixed(1) + ')');
    ok(held(cls, 0) > carSink * 1.8, cls + ': the lever on the floor sinks at only ' + held(cls, 0).toFixed(0) + ' ft/min');
    ok(held(cls, 0.36) < carFine + 150, cls + ': just under the hover it drops away (' + held(cls, 0.36).toFixed(0) + ' ft/min)');
  }
}
// NO ROTOR (`rotor: false`), car or bike. Every way a helicopter would sound its horn: a pull-up out of a drop, the
// lever down or up past the settle's limit, and the engine off. Pulled up out of the fastest drop it climbs away,
// where a helicopter sinks on in its vortex ring. STALL lights when the fans run down (the lever down too
// fast to settle, or up with the engine off) and at no other time here.
{
  for (const cls of [...Object.keys(HOVER_CARS), ...Object.keys(HOVER_BIKES)]) {
    const row = TYPES[(HOVER_CARS[cls] || HOVER_BIKES[cls]).air];
    for (const [what, kt, engineOn, levers] of [['pulled up out of a drop', 0, true, [0, 1]], ['lever down at top speed', row.vne, true, [0]], ['full lever at top speed', row.vne, true, [1]], ['engine off', 60, false, [0, 1]]]) {
      const st = createState(row); Object.assign(st, { onGround: false, altitude: 4000, airspeed: kt, groundFt: 0, rpm: 1 });
      const G = { s: st, mr: newMerlinState(cls) };
      let warned = 0, lamp = 0;
      for (const lever of levers) for (let i = 0; i < 6 * 60; i++) { if (kt > 100) st.airspeed = kt; step(st, { power: engineOn, throttle: lever, settle: engineOn && kt < 100 ? 100 : 0 }, row, 1 / 60); if (st.lowNr || st.vrs || st.stallMargin < 0.35) warned++; if (fansStalled(G)) lamp++; }
      ok(!warned, cls + ', ' + what + ': a rotor warning sounded');
      ok(what === 'lever down at top speed' || !engineOn ? lamp > 200 : !lamp, cls + ', ' + what + ': the STALL lamp was ' + (lamp ? 'lit' : 'dark'));
      if (what.startsWith('pulled')) ok(st.vs > 1000, cls + ': did not climb out of the drop (' + st.vs.toFixed(0) + ' ft/min)');
    }
  }
}
{
  // Lifting off isn't landing, a hop under SETTLE_ARM_FT comes back onto its feet, and R held near the ground climbs.
  const st = createState(TYPES.merlin), G = { s: st, P: TYPES.merlin, heli: true, engineOn: true, pos: { x: 0, y: 0 }, input: { throttle: 0 }, mr: newMerlinState(), waterBelow: false, throttleKey: 1 };
  let modes = new Set();
  const go = (secs) => { for (let i = 0; i < secs * 60; i++) { G.input.throttle = Math.min(1, Math.max(0, G.input.throttle + G.throttleKey / 120)); step(st, { power: true, throttle: G.input.throttle, settle: merlinSettle(G) }, G.P, 1 / 60); stepMerlin(G, st, 1 / 60, fx, () => null); modes.add(G.mr.mode); } };
  go(4);
  ok(st.altitude > 20 && modes.size === 1, 'lifting off put it on the road row, or did not climb (' + st.altitude.toFixed(0) + ' ft, ' + [...modes] + ')');
  Object.assign(st, { altitude: 5, vs: -200, onGround: false }); G.mr.high = false; G.input.throttle = 0; G.throttleKey = 0; go(4);
  ok(st.onGround && G.mr.mode === 'air', 'a hop did not come back down onto its feet (' + G.mr.mode + ')');
  Object.assign(st, { altitude: 6, vs: -200, onGround: false }); G.mr.high = true; G.input.throttle = 0.1; G.throttleKey = 1; go(4);
  ok(G.mr.mode === 'air' && st.altitude > 10, 'holding R near the ground did not climb (' + G.mr.mode + ', ' + st.altitude.toFixed(0) + ' ft)');
}
{
  // The HOVER button's own descent lets go of the collective too, or it drives itself off.
  const st = createState(TYPES.merlin); Object.assign(st, { onGround: false, altitude: 40, airspeed: 10, groundFt: 0, rpm: 1 });
  const G = { s: st, P: TYPES.merlin, heli: true, engineOn: true, pos: { x: 0, y: 0 }, input: { throttle: 0.38 }, mr: newMerlinState(), waterBelow: false };
  merlinHover(G, fx.toast);
  for (let i = 0; i < 12 * 60; i++) { step(st, { power: true, ...G.input }, G.P, 1 / 60); stepMerlin(G, st, 1 / 60, fx, () => null); }
  ok(G.mr.mode === 'road' && st.airspeed < 10, 'HOVER left the lever up and it drove itself off (' + st.airspeed.toFixed(0) + ' kt)');
  // After that a fresh press of the brake at a standstill still backs it up.
  st.airspeed = 0; merlinBrake(G, false);
  ok(merlinBrake(G, true) === 1, 'a fresh press of the brake at a standstill no longer reverses');
}

{
  // THE SEAT'S EYE IS OVER WHAT IT STANDS ON. On a roof pad it was measured from the street, so a bike boarded on the
  // Carriage House's pad opened in the showroom under it (2026-12-29). The eye's height is put together as windshield.js
  // does it: the view's own eye, and the climb its `height` and `highZ` stand for.
  const SEAT = m2t(1.5), roofs = [['the street', 0], ['the Carriage House', 10.5], ['the Solenne', 2517.6]];
  const eyeAt = (alt, floor, relief) => { const v = { height: flightHeight(alt), highZ: flightHighZ(alt), ...seatEyeOver({ altitude: alt, groundFt: floor }, SEAT, relief) }; return { z: (v.eyeH ?? FLIGHT_EYE_H) + v.height * FLIGHT_CLIMB_LIFT + v.highZ, v }; };
  for (const [name, floor] of roofs) {
    const top = altitudeTiles(floor) - altitudeTiles(0), at = eyeAt(floor, floor);
    ok(Math.abs(at.z - top - SEAT) < 1e-9, 'parked on ' + name + ' the eye is ' + t2m(at.z - top).toFixed(2) + ' m over what it stands on, not the seat\'s 1.5 m');
    ok(Math.abs((at.v.standZ || 0) - top) < 1e-9, 'on ' + name + ' the craft is drawn ' + t2m((at.v.standZ || 0) - top).toFixed(2) + ' m off its floor');
    let was = at.z, jump = 0;
    for (let agl = 0; agl <= EYE_BLEND_FT + 5; agl += 0.05) { const z = eyeAt(floor + agl, floor).z; jump = Math.max(jump, Math.abs(z - was)); if (z < was - 1e-9) jump = 9; was = z; }
    ok(jump < 0.02, 'climbing off ' + name + ' the eye steps ' + jump.toFixed(3) + ' tiles, or drops');
    ok(Math.abs(eyeAt(floor + EYE_BLEND_FT, floor).z - altitudeTiles(floor + EYE_BLEND_FT)) < 1e-9, EYE_BLEND_FT + ' ft over ' + name + ' the eye is not the aircraft\'s own');
  }
  // the wildlands: the floor is a hill, which the renderer lifts the view by itself while `height` is 0
  const hill = eyeAt(120, 120, 120);
  ok(hill.v.height === 0 && !hill.v.standZ && Math.abs(hill.z - SEAT) < 1e-9, 'on a hill the view was lifted twice');
}

console.log('merlin modes: ' + (fails ? fails + ' of ' + checks + ' FAILED' : checks + ' checks passed'));
process.exit(fails ? 1 : 0);
