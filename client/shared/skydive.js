// FALLING, AND A RAM-AIR PARACHUTE (docs/proposals/skydiving.md): one set of sums, in metres, kilograms and seconds.
//
// The view flies it (client/game/js/panels/skydive-view.js), the server checks a player's reports against it and runs it
// itself for anybody with no 3-D view (plugins/flight/skydive.js), and scripts/flight/skydive-smoke.mjs holds its numbers
// to the published ones. Pure: no imports, no clock, no randomness, so the same inputs always fall the same way.
//
// THE BODY. Gravity against drag, 0.5 rho V^2 CdA, along the wind you make by falling, plus some lift across it when you
// track. Nothing sets a terminal velocity: it's where the two meet, so it's 54 m/s belly down, more head down, and more
// up high where the air is thin. You leave a moving aircraft with its speed, and the drag takes it off you as you drop.
//
// THE OPENING. A canopy fills over a DISTANCE, not a time (Knacke's filling distance: a constant times its size). Open
// it fast and it fills quickly and hits hard; open it slowly, off a hovering bike, and it takes longer. So there's a
// height below which there's no room left for it, and nobody has to write that height down (openingRoom works it out).
//
// THE WING. Lift and drag coefficients on the canopy's area, set by what your hands are doing. A flare isn't an event:
// the brakes raise the lift while you still have speed, so the path flattens and the speed is spent. Do it too high and
// the speed's gone before the ground arrives; hold it and the wing stalls. A turn tilts the lift, so it costs height.

export const G = 9.80665;
export const RHO0 = 1.225;          // sea-level air, kg/m^3
const SCALE_H = 8500;               // the height the air thins by e, metres
export const airDensity = (z) => RHO0 * Math.exp(-Math.max(0, z) / SCALE_H);

export const DIVE = {
  mass: 90,                         // you, your clothes and the pack
  // the body, by how far it's tipped from belly down (0) to head down (1)
  cdaFlat: 0.494,                   // m^2: 54 m/s belly down at sea level
  cdaBack: 0.60,                    // spread as wide as you'll go (S): 49 m/s
  cdaHead: 0.225,                   // 80 m/s head down
  trackLift: 0.62,                  // lift over drag at its best, tracking
  trackAt: 0.45,                    // how far tipped that is
  tipRate: 2.6, turnRate: 1.9,      // how quickly you tip (1/s) and turn (rad/s)
  // the canopy
  area: 21,                         // m^2, about 226 sq ft: a big, docile emergency canopy
  packS: 0.45,                      // from the pull to the lines coming tight
  openV: 78,                        // m/s: the pack holds the canopy till you've slowed to this, or a jump from a fast craft tears it
  fillK: 9,                         // the filling distance over the canopy's size (its root area)
  cdaFill: 20,                      // m^2 of drag at the end of the filling, before it flies as a wing
  // the wing: [lift, drag] coefficients, the drag being the canopy's, the lines' and yours
  trim: [0.60, 0.20],               // hands up
  riser: [0.40, 0.155],             // front risers pulled: faster and steeper
  brake: [1.05, 0.42],              // brakes at brakeAt
  brakeAt: 0.8,
  stall: [0.45, 0.85],              // held past it: the wing gives up
  stallS: 1.6,                      // how long past brakeAt it holds before it does
  bank: 0.95,                       // rad, one toggle all the way down
  bankRate: 2.2, handRate: 3.6,     // how quickly the wing rolls, and your hands move (1/s)
  lines: 6.2,                       // metres from the wing to you, which sets how you swing under it
  swingDamp: 0.55,
};
// The pack fires itself if you're still falling fast this low (metres, m/s), as a real one does: room for the opening and
// a few seconds under it.
export const AAD = { z: 130, v: 35 };

export const PHASES = ['fall', 'pack', 'fill', 'canopy', 'down'];
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const mix = (a, b, k) => a + (b - a) * k;
const toward = (v, to, rate, dt) => v + (to - v) * (1 - Math.exp(-rate * dt));
export const fillDistance = (D = DIVE) => D.fillK * Math.sqrt(D.area);

/** Somebody who's just left: `z` metres over the ground, the velocity they left with (x east, y south, z up), and the
 *  way they face (radians, 0 north, clockwise). `chute`: they're wearing a pack. */
export function newDive({ x = 0, y = 0, z = 0, vx = 0, vy = 0, vz = 0, yaw = 0, chute = true } = {}) {
  return { t: 0, x, y, z, vx, vy, vz, yaw, chute: !!chute, phase: 'fall', since: 0,
    tip: 0.15, roll: 0, fill: 0, brake: 0, riser: 0, bank: 0, over: 0, stalled: false,
    swing: 0, swingV: 0, side: 0, sideV: 0, g: 0, peakG: 0 };
}

/** Pull. False with no pack on, or if it's already out. */
export function pull(s) {
  if (!s.chute || s.phase !== 'fall') return false;
  s.phase = 'pack'; s.since = 0;
  return true;
}

// the wind at a height: weaker near the ground (the 1/7 power law, from its strength at 10 m)
export const windAt = (wind, z) => { const k = Math.pow(clamp(z, 1, 600) / 10, 1 / 7); return [(wind?.[0] || 0) * k, (wind?.[1] || 0) * k]; };

/** The body's [CdA, lift over drag] when it's tipped `tip` (below 0 it's spread wide, to -0.3). */
export function bodyAero(tip, D = DIVE) {
  if (tip < 0) return [mix(D.cdaFlat, D.cdaBack, clamp(-tip / 0.3, 0, 1)), 0];
  const cda = mix(D.cdaFlat, D.cdaHead, Math.pow(clamp(tip, 0, 1), 1.4));
  // tracking: lift builds to trackAt, and it's gone again by the time you're on your head
  const k = tip < D.trackAt ? tip / D.trackAt : Math.max(0, 1 - (tip - D.trackAt) / (0.95 - D.trackAt));
  return [cda, D.trackLift * Math.sin(k * Math.PI / 2)];
}
/** The wing's [CL, CD] for these hands. */
export function wingAero(s, D = DIVE) {
  if (s.stalled) return D.stall;
  const r = clamp(s.riser, 0, 1), b = clamp(s.brake, 0, 1);
  const cl = mix(D.trim[0], D.riser[0], r), cd = mix(D.trim[1], D.riser[1], r);
  const k = clamp(b / D.brakeAt, 0, 1), over = clamp((b - D.brakeAt) / (1 - D.brakeAt), 0, 1);
  // the drag comes on later than the lift, which is what leaves something to flare with
  return [mix(cl, D.brake[0], k) + 0.12 * over, mix(cd, D.brake[1], k * k) + 0.16 * over];
}

/**
 * One step of `dt` seconds (keep it to 1/60 or less; `advance` does). `inp`: { fwd (-1..1), turn (-1..1, right), dive
 * (0..1), flare (0..1) }. `wind`: [east, south] m/s at 10 m. Falling, fwd tips you to track or spreads you to slow down and
 * dive puts you on your head. Under the canopy, fwd is the front risers one way and half brakes the other, turn is one toggle, and
 * flare is both, all the way.
 */
export function stepDive(s, inp, dt, wind = null, D = DIVE) {
  if (s.phase === 'down') return s;
  s.t += dt; s.since += dt;
  const fwd = clamp(inp?.fwd || 0, -1, 1), turn = clamp(inp?.turn || 0, -1, 1), dive = clamp(inp?.dive || 0, 0, 1), flare = clamp(inp?.flare || 0, 0, 1);
  const [wx, wy] = windAt(wind, s.z), rho = airDensity(s.z);
  // the air you feel: your velocity through it
  const ax = s.vx - wx, ay = s.vy - wy, az = s.vz, V = Math.hypot(ax, ay, az) || 1e-6, q = 0.5 * rho * V * V;
  let fx = 0, fy = 0, fz = 0;
  const lift = (cl, bank) => {
    // across the air, in the vertical plane you're going in, then tipped over by the bank toward the turn
    const h = Math.hypot(ax, ay), dx = h > 0.3 ? ax / h : Math.sin(s.yaw), dy = h > 0.3 ? ay / h : -Math.cos(s.yaw);
    const cg = h / V, sg = -az / V;                      // how steeply you're coming down
    const ux = dx * sg, uy = dy * sg, uz = cg;           // up and across the path
    const rx = -dy, ry = dx;                             // your right
    const c = Math.cos(bank), k = Math.sin(bank);
    fx += cl * (ux * c + rx * k); fy += cl * (uy * c + ry * k); fz += cl * uz * c;
  };
  const drag = (f) => { fx -= f * ax / V; fy -= f * ay / V; fz -= f * az / V; };

  if (s.phase === 'fall' || s.phase === 'pack') {
    const want = s.phase === 'pack' ? 0 : dive > 0 ? mix(D.trackAt, 1, dive) : fwd > 0 ? fwd * D.trackAt : fwd * 0.3;
    s.tip = toward(s.tip, want, D.tipRate, dt);
    s.roll = toward(s.roll, turn, 4, dt);
    s.yaw += s.roll * D.turnRate * dt;
    const [cda, ld] = bodyAero(s.tip, D);
    drag(q * cda);
    if (ld > 0) {
      // the lift goes the way you face, not the way you happen to be drifting
      const F = q * cda * ld, cg = -az / V;
      fx += F * Math.sin(s.yaw) * cg; fy -= F * Math.cos(s.yaw) * cg; fz += F * Math.hypot(ax, ay) / V;
    }
    if (s.phase === 'pack' && s.since >= D.packS && V < D.openV) { s.phase = 'fill'; s.since = 0; s.fill = 0; }
  } else if (s.phase === 'fill') {
    s.fill = Math.min(1, s.fill + V * dt / fillDistance(D));
    s.tip = toward(s.tip, 0, 3, dt);
    // it hardly bites at first, then all at once
    const k = Math.pow(s.fill, 2.4);
    drag(q * (D.cdaFlat + D.cdaFill * k));
    // the nose swings round to the way you're going as it comes up over you
    const h = Math.hypot(ax, ay);
    if (h > 2) { let d = Math.atan2(ax, -ay) - s.yaw; d -= Math.round(d / (2 * Math.PI)) * 2 * Math.PI; s.yaw += d * Math.min(1, dt * 1.5); }
    if (s.fill >= 1) { s.phase = 'canopy'; s.since = 0; s.bank = 0; s.swingV += 0.5; }
  } else {
    s.brake = toward(s.brake, Math.max(flare, fwd < 0 ? -fwd * 0.5 : 0), flare > 0 ? D.handRate * 1.6 : D.handRate, dt);
    s.riser = toward(s.riser, fwd > 0 && !flare ? fwd : 0, D.handRate, dt);
    // held past the stall, it goes; hands up and it's flying again in a moment
    if (s.brake > D.brakeAt + 0.08) s.over += dt; else s.over = Math.max(0, s.over - dt * 3);
    if (!s.stalled && s.over > D.stallS) s.stalled = true;
    else if (s.stalled && s.brake < 0.45) { s.stalled = false; s.over = 0; }
    s.bank = toward(s.bank, s.stalled ? 0 : turn * D.bank * (1 - 0.35 * s.brake), D.bankRate, dt);
    const [cl, cd] = wingAero(s, D);
    // a wing only just open hasn't its speed yet: it comes on over the first second
    const on = clamp(0.35 + s.since / 1.1, 0, 1);
    drag(q * D.area * mix(D.cdaFill / D.area, cd, on));
    lift(q * D.area * cl * on, s.bank);
    // the wing points where it's going through the air, and with no way on it a toggle still brings the nose round
    const h = Math.hypot(ax, ay);
    if (h > 1.5) { let d = Math.atan2(ax, -ay) - s.yaw; d -= Math.round(d / (2 * Math.PI)) * 2 * Math.PI; s.yaw += d * Math.min(1, dt * 6); }
    else { s.yaw += turn * 0.8 * dt; fx += Math.sin(s.yaw) * 60 * on; fy -= Math.cos(s.yaw) * 60 * on; }
  }
  const gx = fx / D.mass, gy = fy / D.mass, gz = fz / D.mass;
  s.vx += gx * dt; s.vy += gy * dt; s.vz += (gz - G) * dt;
  s.x += s.vx * dt; s.y += s.vy * dt; s.z += s.vz * dt;
  s.g = Math.hypot(gx, gy, gz) / G;                      // what you feel in the harness
  if (s.phase === 'fill') s.peakG = Math.max(s.peakG, s.g);
  // YOU SWING UNDER IT. A pendulum hung from the wing: the wing slows and you carry on, forward (`swing`) and out to the
  // side (`side`). For the picture and for how hard you come down in the middle of a turn; the wing flies on regardless.
  if (s.phase === 'canopy' || s.phase === 'fill') {
    const w2 = G / D.lines, w = Math.sqrt(w2), sn = Math.sin(s.yaw), cs = Math.cos(s.yaw);
    const along = gx * sn - gy * cs, k = s.phase === 'fill' ? s.fill : 1;
    s.swingV += (-w2 * s.swing - 2 * D.swingDamp * w * s.swingV - clamp(along, -12, 12) / D.lines * k) * dt;
    s.sideV += (-w2 * (s.side - s.bank) - 2 * D.swingDamp * w * s.sideV) * dt;
    s.swing = clamp(s.swing + s.swingV * dt, -1.1, 1.1); s.side = clamp(s.side + s.sideV * dt, -1.3, 1.3);
  }
  if (s.yaw > Math.PI) s.yaw -= 2 * Math.PI; else if (s.yaw < -Math.PI) s.yaw += 2 * Math.PI;
  return s;
}
const STEP = 1 / 120;
/** `dt` seconds in steps the opening can take, stopping at the ground (`floor` metres). True once down. */
export function advance(s, inp, dt, wind = null, floor = 0, D = DIVE) {
  let left = Math.min(dt, 5);
  while (left > 1e-6 && s.phase !== 'down') {
    const h = Math.min(STEP, left);
    left -= h;
    stepDive(s, inp, h, wind, D);
    if (s.z <= floor) { s.z = floor; s.phase = 'down'; return true; }
  }
  return s.phase === 'down';
}
/** Whether the pack should fire itself now. */
export const aadDue = (s, over = s.z) => s.chute && s.phase === 'fall' && over < AAD.z && -s.vz > AAD.v;

// ── COMING DOWN ──────────────────────────────────────────────────────────────
// Half the people who fall 48 feet onto a hard surface die (the usual trauma figure), which is 17 m/s; a body gives with
// about 4.5 m/s, a drop off a wall. Between the two it goes by energy. Water gives, so it takes half as fast again.
export const LAND = { soft: 4.5, lethal: 17, runOut: 6, waterK: 0.66 };
/** What a touchdown at these speeds does: { v (what your legs take), frac (of your whole health, 1 or over is death),
 *  grade: 'stand' | 'run' | 'roll' | 'hard' | 'broken' | 'dead' }. */
export function landing(vz, vh, water = false) {
  const down = Math.max(0, -vz), along = Math.max(0, vh - LAND.runOut);
  const v = Math.hypot(down, along * 0.45) * (water ? LAND.waterK : 1);
  const frac = Math.max(0, (v * v - LAND.soft ** 2) / (LAND.lethal ** 2 - LAND.soft ** 2));
  const grade = frac >= 1 ? 'dead' : v > 9 ? 'broken' : v > 6 ? 'hard' : v > 3 ? 'roll' : vh > 3 ? 'run' : 'stand';
  return { v, frac, grade };
}

/** How much height an opening takes from this state, metres: from the pull to the wing flying at under 6 m/s of sink. */
export function openingRoom(s0, D = DIVE) {
  const s = { ...s0, z: 3000, phase: 'fall', chute: true };
  pull(s);
  for (let t = 0; t < 12; t += STEP) {
    stepDive(s, null, STEP, null, D);
    if (s.phase === 'canopy' && -s.vz < 6) break;
  }
  return 3000 - s.z;
}

/** The fastest somebody can really be going, for the server to hold a report to: [down, along] m/s. */
export function speedCeil(phase, D = DIVE) {
  return phase === 'canopy' ? [22, 24] : [Math.sqrt(2 * D.mass * G / (RHO0 * D.cdaHead)) * 1.25, 140];
}
