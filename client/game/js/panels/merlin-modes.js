// THE MERLIN'S FOUR BUTTONS: HOVER, LOCK, BOOST AND PIT (docs/proposals/road-vtol.md).
//
// The Corvane Merlin flies on the heli model's `merlin` row and drives on `merlin_road`
// (flight-model.js `stepRoad`): a hover car held a hand's width over whatever is under it. This module
// is the glue cockpit.js calls once a frame after the physics, and the four buttons' actions:
//
//   HOVER  in the air, low and slow: a four-second descent to ride height, levelling and slowing, and
//          then the road row takes over. On the road: back up to hover height and the heli row again.
//          Refused over water, on a roof, too high or too fast, and the toast says which.
//          You don't need it to come down: see THE SETTLE below.
//   LOCK   over a pad, slow: the pad takes it, easing it onto the pad's centre and heading, the feet
//          clamp and it's down. The landing is the ordinary landing, so the server parks it where it
//          is, as it parks any VTOL. Pads are the car parks' painted pads (CAR_PARK_PADS, the same
//          numbers the `car_park` arm paints) and the ground helipads; a rooftop pad already catches
//          a heli on its own (pad-catch.js).
//   BOOST  held (Space) or tapped (the key: a 1.5 s burst): more thrust, in the air and on the road.
//          It heats the fans; past the top of the gauge it cuts out for four seconds.
//   PIT    a speed limiter for the road: holds it to PIT_KT. It does nothing in the air.
//
// THE SETTLE. Let the lever down anywhere and it lands itself: the fans brake the sink near the ground
// (flight-model.js `settleSink`) and at ride height it goes over to the road row, still rolling if it
// was moving, as if HOVER had been pressed. On a roof or a hill, where HOVER won't go, it comes down as
// gently onto its feet. Over water it slows but won't hover, and going in still drowns it. Past
// SETTLE_VNE of its top speed, or with the engine off, there's no settle and it arrives as hard as it falls.
//
// ⚠ The server never hears about the modes. Road mode is flight at a couple of feet, so the server's
// reconcile, odometer and landing rules all apply to it unchanged; nothing here can move the
// aircraft further than the sim it rides on.

import { TYPES } from './flight-model.js';
import { HOVER_CARS } from '../../../shared/hover-cars.js';
import { hoverCraft } from '../../../shared/hover-bikes.js';
import { altitudeTiles } from '../../../shared/flight-height.js';

// Every hover car (client/shared/hover-cars.js) has the Merlin's four buttons on its own pair of
// rows: the one it flies on and the one it drives on. Its state carries which car it is as `M.cls`;
// the times, the limits and the pad rules below are the class's.
// A hover bike runs the same four buttons on its own rows (hover-bikes.js).
const carOf = (F) => hoverCraft(F.mr && F.mr.cls) || HOVER_CARS.merlin;
export const airRow = (F) => TYPES[carOf(F).air];
export const roadRow = (F) => TYPES[carOf(F).road];

export const MR = {
  HOVER_MAX_AGL_FT: 100,   // about 30 m: higher than this, HOVER refuses
  HOVER_MAX_KT: 32,        // about 60 km/h
  DOWN_S: 3.6,             // the descent to ride height
  UP_S: 2.4,               // the climb back to hover
  UP_FT: 14,               // where the climb hands over to the heli row
  LOCK_R: 0.16,            // tiles from a pad's centre that LOCK will take
  LOCK_KT: 7,              // slower than this, or LOCK won't take it
  LOCK_S: 2.4,             // the guided set-down
  BOOST_HEAT_S: 6,         // seconds of boost from cold to the cut-out
  COOL_S: 8,               // seconds from hot to cold
  OVER_S: 4,               // how long an overheat cuts the boost
  TAP_S: 1.5,              // a click on BOOST is this long a burst
  PIT_KT: 16,              // the pit limiter, about 30 km/h
  SETTLE_VNE: 0.75,        // of the air row's vne: faster than this and it won't settle itself
  SETTLE_ARM_FT: 8,        // it has to have been this high first, or lifting off would drop it onto the road row
  SETTLE_WARN_S: 3,        // too fast to settle: say so this long before it hits
};

// The car park's three pads in the arm's tile units (models/greenside.js `car_park`, PADS), and the
// café lot's two are its own business: the café isn't a car park tile.
export const CAR_PARK_PADS = [[0.20, -0.25], [0.20, 0.17], [-0.14, -0.05]];
const CAR_PARK_TYPES = new Set(['car_park', 'staff_lot']);
const faceVec = (ent) => (ent === 'north' ? [0, -1] : ent === 'south' ? [0, 1] : ent === 'east' ? [1, 0] : ent === 'west' ? [-1, 0] : [0, 1]);
// windshield.js `facePt`: model-local onto the world, turned to the entrance.
const facePt = (dx, dy, lx, ly, E) => [dx + lx * E[1] + ly * E[0], dy - lx * E[0] + ly * E[1]];

// THE EYE NEAR WHATEVER IT STANDS ON. The aircraft eye (altitudeTiles) is 0.24 tiles over the ground and its sqrt curve
// adds 0.2 more by 3 ft, about 8 m: over the street lights at ride height. Under EYE_BLEND_FT over its floor (`groundFt`)
// a hover craft's eye eases from the seat's own height (`seat`, tiles) to that curve. What comes back is spread into the
// view: `eyeH` is the eye, and `standZ` how high the floor under it is, for the craft's own mesh (ownShipBaseWz).
// ⚠ FROM THE FLOOR IT STANDS ON, NOT FROM THE STREET. A roof pad's floor is its roof: measured from the street, the seat
// opened inside the building, in the showroom under the Carriage House's pad and in the dark under the Solenne's
// (2026-12-29). On the street and the wildlands the height goes as 0 and the renderer adds the hill (groundLift).
export const EYE_BLEND_FT = 30;
export function seatEyeOver(s, seat, reliefFt = 0) {
  const floor = s.groundFt || 0, agl = Math.max(0, s.altitude - floor);
  if (agl >= EYE_BLEND_FT) return {};
  const u = agl / EYE_BLEND_FT, k = u * u * (3 - 2 * u), z0 = altitudeTiles(0), z = altitudeTiles(s.altitude), fz = altitudeTiles(floor) - z0;
  const eye = seat + (z - fz - seat) * k;   // over the floor, tiles
  return floor > 0 && floor > (reliefFt || 0) ? { eyeH: eye + fz - (z - z0), standZ: fz } : { height: 0, highZ: 0, eyeH: eye };
}

export const newMerlinState = (cls = 'merlin') => ({ cls: hoverCraft(cls) ? cls : 'merlin', mode: 'air', t: 0, heat: 0, over: 0, key: false, tap: 0, pit: false, lock: null, near: null, lit: 0, flame: 0 });
export const merlinRoad = (F) => !!F.mr && (F.mr.mode === 'road' || F.mr.mode === 'down');
export const merlinBoostOn = (F) => !!F.mr && !(F.mr.over > 0) && (F.mr.key || F.mr.tap > 0) && F.engineOn;

// The nearest pad within reach, or null: { x, y, hdg, kind }.
export function nearestPad(F, cellAt) {
  if (!F.pos) return null;
  const cx = Math.round(F.pos.x), cy = Math.round(F.pos.y);
  let best = null;
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
    const c = cellAt(cx + dx, cy + dy);
    if (!c) continue;
    const pads = [];
    if (CAR_PARK_TYPES.has(c.bt)) {
      const E = faceVec(c.ent);
      for (const [lx, ly] of CAR_PARK_PADS) { const [x, y] = facePt(cx + dx, cy + dy, lx, ly, E); pads.push({ x, y, hdg: (Math.atan2(E[0], -E[1]) * 180 / Math.PI + 360) % 360, kind: 'car park' }); }
    } else if (c.kind === 'field' && c.pad && !c.bt) {
      pads.push({ x: cx + dx, y: cy + dy, hdg: null, kind: 'helipad' });
    }
    for (const p of pads) {
      const d = Math.hypot(p.x - F.pos.x, p.y - F.pos.y);
      if (!best || d < best.d) best = { ...p, d };
    }
  }
  return best;
}

const overWater = (F) => !!(F.waterBelow ?? F.biomeBelow === 'water');
// Why the road row can't take it here, whatever its height and speed, or null if it can.
function noRoadHere(F, s) {
  if ((s.groundFt || 0) > 0.5) return 'HOVER: not on a roof, there\'s no road up here';
  if (overWater(F)) return 'HOVER: not over water, it would drown the fans';
  return null;
}
// Why HOVER can't come down here, or null if it can.
export function hoverDownRefusal(F, s) {
  const agl = s.altitude - (s.groundFt || 0);
  if (!F.engineOn) return 'HOVER: start the fans first';
  if (agl > MR.HOVER_MAX_AGL_FT) return 'HOVER: come down below 100 ft first';
  if (Math.abs(s.airspeed) > MR.HOVER_MAX_KT) return 'HOVER: slow below 32 kt first';
  return noRoadHere(F, s);
}

// The settle (see the top of the file): the fastest it works at, in knots; and that again while it's on, or 0.
export const settleMaxKt = (F) => airRow(F).vne * MR.SETTLE_VNE;
export const merlinSettle = (F) => (F.mr && F.mr.mode === 'air' && !F.mr.lock && F.engineOn && !F.deadStick && F.s
  && Math.abs(F.s.airspeed) <= settleMaxKt(F) ? settleMaxKt(F) : 0);

// The dash's STALL lamp: the fans have wound down in the air. That's the lever let down too fast to settle,
// or pulled up with the engine off. The settle never lets them, and a hard climb's droop isn't it.
export const fansStalled = (F) => !!(F.mr && F.mr.mode === 'air' && !F.mr.lock && F.s && !F.s.onGround && F.s.rpm < 0.3);

// Down onto the cushion: the road row from here. The lever is the accelerator now, so whatever the
// collective was at is let go of, or it would drive itself off.
function ontoRoad(F, fx) {
  const M = F.mr;
  M.mode = 'road'; M.t = 0; M.high = false; M.brakeOnly = true;
  F.P = roadRow(F); F.heli = false; F.input.throttle = 0;
  fx.toast('ROAD: on the cushion · hold R to go, F or S to brake, A/D steer, K to lift off');
  fx.settle?.();
}

// The road's brake, 0 or 1, from whether F or S is held. Held from a standstill it backs up, but not
// while it's the same press that brought it down out of the air: that one only stops it.
export function merlinBrake(F, held) {
  const M = F.mr;
  if (!M) return 0;
  if (!held) { M.brakeOnly = false; return 0; }
  if (!merlinRoad(F)) return 0;
  return M.brakeOnly && F.s.airspeed <= 0.5 ? 0 : 1;
}

// The HOVER button: down from the air, up from the road, or turned round mid-transition.
export function merlinHover(F, toast) {
  const M = F.mr, s = F.s; if (!M || !s) return;
  if (M.lock) return;
  if (M.mode === 'air') {
    if (s.onGround) { toast('HOVER: lift off first; on the ground it drives from a hover'); return; }
    const why = hoverDownRefusal(F, s);
    if (why) { toast(why); return; }
    M.mode = 'down'; M.t = 0; toast('HOVER: coming down to ride height');
  } else if (M.mode === 'road') {
    M.mode = 'up'; M.t = 0; F.P = airRow(F); F.heli = true; F.input.throttle = Math.max(F.input.throttle || 0, 0.62);
    toast('HOVER: up to flight');
  } else if (M.mode === 'down') { M.mode = 'air'; M.t = 0; toast('HOVER: cancelled'); }
  else if (M.mode === 'up') { M.mode = 'down'; M.t = 0; toast('HOVER: back down'); }
}

// The LOCK button.
export function merlinLock(F, toast, cellAt) {
  const M = F.mr, s = F.s; if (!M || !s || M.lock) return;
  const pad = nearestPad(F, cellAt);
  if (!pad || pad.d > MR.LOCK_R) { toast(pad ? 'LOCK: line up over the pad' : 'LOCK: no pad here'); return; }
  if (Math.abs(s.airspeed) > MR.LOCK_KT) { toast('LOCK: too fast, slow right down'); return; }
  if (s.altitude - (s.groundFt || 0) > 40 && M.mode === 'air') { toast('LOCK: come down over the pad first'); return; }
  M.lock = { x: pad.x, y: pad.y, hdg: pad.hdg, t: 0, x0: F.pos.x, y0: F.pos.y, h0: s.heading, a0: s.altitude };
  toast('LOCK: the ' + pad.kind + ' has it');
}

const ease = (t) => t * t * (3 - 2 * t);
const wrap = (d) => ((d % 360) + 540) % 360 - 180;

// The settle's last foot, and its two warnings. The slowing itself is the flight model's.
function stepSettle(F, s, fx) {
  const M = F.mr;
  if (s.onGround) { M.high = false; M.said = null; return; }
  const agl = s.altitude - (s.groundFt || 0);
  if (agl > MR.SETTLE_ARM_FT) M.high = true;
  if (!M.high || !F.engineOn || F.deadStick || s.vs > 0) { M.said = null; return; }
  if (!merlinSettle(F)) {
    // Only when it would be a crash: over 800 ft/min (cockpit.js), and close.
    if (s.vs < -800 && agl < -s.vs / 60 * MR.SETTLE_WARN_S && M.said !== 'fast') {
      M.said = 'fast'; fx.toast('⚠ TOO FAST TO SETTLE: slow below ' + Math.round(settleMaxKt(F)) + ' kt or pull up');
    }
    return;
  }
  if (overWater(F)) {
    if (agl < 40 && M.said !== 'water') { M.said = 'water'; fx.toast('⚠ WATER: it can\'t settle here, hold R to climb'); }
    return;
  }
  // Holding R is asking to climb, so that never puts it on the road.
  if (agl <= roadRow(F).rideFt + 0.5 && !(F.throttleKey > 0) && !noRoadHere(F, s)) ontoRoad(F, fx);
}

// Once a frame after the physics. `fx` carries the sounds and the toast.
export function stepMerlin(F, s, dt, fx, cellAt) {
  const M = F.mr; if (!M) return;
  // BOOST heat: up while it's on, down while it isn't, and a cut-out at the top.
  const on = merlinBoostOn(F);
  if (M.tap > 0) M.tap = Math.max(0, M.tap - dt);
  if (M.over > 0) { M.over = Math.max(0, M.over - dt); M.heat = Math.max(0, M.heat - dt / MR.COOL_S); }
  else if (on) {
    M.heat = Math.min(1, M.heat + dt / MR.BOOST_HEAT_S);
    if (M.heat >= 1) { M.over = MR.OVER_S; M.tap = 0; fx.toast('BOOST: fans overheated, cooling'); fx.over?.(); }
  } else M.heat = Math.max(0, M.heat - dt / MR.COOL_S);
  M.boostOn = merlinBoostOn(F);
  // The boost's flame (windshield.js drawMerlinBoost): it lights over a tenth of a second, flares
  // hardest just after (the 0.6 that fades in about a third of a second), settles, and dies down as
  // the heat climbs toward the cut-out, so you can see the boost running out. Off, it goes out fast.
  if (M.boostOn) {
    M.lit = (M.lit || 0) + dt;
    const light = Math.min(1, M.lit / 0.1), flare = 1 + 0.6 * Math.exp(-M.lit * 3);
    M.flame = light * flare * (1 - 0.85 * Math.pow(M.heat, 1.5));
  } else {
    M.lit = 0;
    M.flame = Math.max(0, (M.flame || 0) - dt * 5);
  }

  // HOVER's transitions.
  if (M.mode === 'down') {
    M.t += dt;
    const tgt = (s.groundFt || 0) + roadRow(F).rideFt, k = Math.min(1, dt * 1.3);
    s.altitude += (tgt - s.altitude) * k; s.vs = 0;
    if (s.airspeed > 20) s.airspeed -= Math.min(s.airspeed - 20, 12 * dt);
    s.pitch += (0 - s.pitch) * Math.min(1, dt * 3); s.bank += (0 - s.bank) * Math.min(1, dt * 3);
    if (M.t >= MR.DOWN_S && Math.abs(s.altitude - tgt) < 0.8) ontoRoad(F, fx);
  } else if (M.mode === 'up') {
    M.t += dt;
    const tgt = (s.groundFt || 0) + MR.UP_FT;
    if (s.altitude < tgt) { s.altitude += (tgt - s.altitude) * Math.min(1, dt * 1.6); s.vs = Math.max(s.vs, 300); }
    if (M.t >= MR.UP_S) { M.mode = 'air'; M.t = 0; }
  } else if (M.mode === 'air' && !M.lock) stepSettle(F, s, fx);

  // Whether LOCK would take it now: the wheel's LOCK key lights on it.
  const pad = nearestPad(F, cellAt);
  M.near = pad && pad.d <= MR.LOCK_R * 1.8 ? pad : null;
  M.lockReady = !!(pad && pad.d <= MR.LOCK_R && Math.abs(s.airspeed) <= MR.LOCK_KT && !M.lock
    && (M.mode !== 'air' || s.altitude - (s.groundFt || 0) <= 40) && !s.onGround);

  // LOCK's guided set-down: onto the pad's centre and heading, down onto the feet, and the clamp.
  if (M.lock) {
    const L = M.lock;
    L.t += dt;
    const u = ease(Math.min(1, L.t / MR.LOCK_S));
    F.pos.x = L.x0 + (L.x - L.x0) * u; F.pos.y = L.y0 + (L.y - L.y0) * u;
    if (L.hdg != null) {
      // Square to the pad, whichever way round is nearer.
      const turn = [0, 90, 180, 270].map((q) => wrap(L.hdg + q - L.h0)).reduce((a, b) => (Math.abs(b) < Math.abs(a) ? b : a));
      s.heading = (L.h0 + turn * u + 360) % 360;
    }
    s.airspeed = 0; s.vs = 0; s.pitch *= 1 - u; s.bank *= 1 - u;
    s.altitude = (s.groundFt || 0) + (L.a0 - (s.groundFt || 0)) * (1 - u);
    if (L.t >= MR.LOCK_S) {
      M.lock = null; M.mode = 'air'; M.t = 0;
      if (F.P !== airRow(F)) { F.P = airRow(F); F.heli = true; }
      F.input.throttle = 0; F.touchVs = -40;
      s.altitude = s.groundFt || 0; s.onGround = true;
      fx.clamp?.(); fx.toast('LOCKED: feet clamped');
    }
  }
}

// PARKING WITHOUT LOCK. LOCK is for pads; anywhere else a hover car or bike parks where it is.
// On the ground it's already parked. In hover (road) mode with no way on, it sets straight down:
// the same hand-over as the end of LOCK, so the next frame's touchdown is the ordinary landing and
// the server parks it. Returns whether it's down now. Power-off, the doors and getting out ask this.
export const PARK_KT = 1.5;   // slower than this is "no momentum"
export function merlinPark(F, fx) {
  const M = F.mr, s = F.s; if (!s) return false;
  if (s.onGround) return true;
  if (!M || M.mode !== 'road' || M.lock || Math.abs(s.airspeed) > PARK_KT) return false;
  M.mode = 'air'; M.t = 0;
  if (F.P !== airRow(F)) { F.P = airRow(F); F.heli = true; }
  F.input.throttle = 0; F.touchVs = -40;
  s.airspeed = 0; s.vs = 0; s.pitch = 0; s.bank = 0;
  s.altitude = s.groundFt || 0; s.onGround = true;
  fx?.settle?.();
  return true;
}
// Whether merlinPark would take it now, for the controls' lamps and labels.
export const merlinParkable = (F) => !!(F.s && (F.s.onGround
  || (F.mr && F.mr.mode === 'road' && !F.mr.lock && Math.abs(F.s.airspeed) <= PARK_KT)));

// The road's glancing blow off a building (cockpit.js CFIT): slowed, turned off the wall, a scrape.
// Hull damage only at real speed. Returns the hull points lost.
export function merlinGlance(F, s) {
  const v = Math.abs(s.airspeed), hd = (s.heading || 0) * Math.PI / 180;
  F.pos.x -= Math.sin(hd) * 0.06; F.pos.y += Math.cos(hd) * 0.06;
  const side = Math.sin((F.pos.x * 7.1 + F.pos.y * 3.3)) >= 0 ? 1 : -1;
  s.heading = (s.heading + side * Math.min(35, 8 + v * 0.3) + 360) % 360;
  s.airspeed *= v > 40 ? 0.3 : 0.45;
  return v > 30 ? Math.round((v - 30) * 0.25) : 0;
}
