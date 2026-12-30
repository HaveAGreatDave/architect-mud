// Rinkside · the rig. A body's state (position, heading, stride, the action it is doing
// and how far through it) goes in, 21 world-space joints come out:
//
//   0 pelvis  1 chest  2 neck  3 head
//   4 shoulder L  5 elbow L  6 hand L     7 shoulder R  8 elbow R  9 hand R
//   10 hip L  11 knee L  12 ankle L       13 hip R  14 knee R  15 ankle R
//   16 toe L  17 toe R                    18 stick butt  19 blade heel  20 blade toe
//
// Body space is u forward, v to his left, z up. Every pose is built there and turned into
// the world at the end, so a pose is authored once and works at any heading.
//
// A man knocked flat is a RAGDOLL: verlet particles on the first 18 joints, held together
// by his bones and a few braces, falling under gravity into the ice and the boards. Where he
// hits decides how he lands, which is the whole point of a board check. Getting up blends
// from wherever the ragdoll left him back into his stance.

import { TAU, V, clamp, lerp, ik, rotZ, easeOut, easeIO, hyp, hyp3 } from './util.js';
import { insideRink, GLASS_H } from './geo.js';

export const DT = 1 / 120;
export const G = 32;

// Shots and passes: blade wound back to `back`, through the puck at `hit`, out to `fol`.
// `wind` is the fraction of the action spent loading; the puck leaves at `release`. `flex`
// is how far the shaft bows at contact (feet), `bh` marks the backhand side, where the
// weight shifts the other way. `fin` is the finish: where the top hand ends up off the hips, and
// the way the shaft points from it. `grip` is the top hand off the hips, where a big wind-up needs it:
// the shaft has to pass in front of his chest on its way up to the blade, not through it.
export const SHOTS = {
  // (`dur` runs well past the release: a shot is half follow-through. The wind-up and the swing are
  // the first part of it, so `releaseAt` is 0.6 s for a slapshot, 0.16 for a snap shot.)
  slap:     { wind: 0.42, back: [-0.45, 3.5, 6.4], grip: [1.35, -0.2, 0.7], hit: [1.45, 1.0, 0.08], fol: [3.0, -0.3, 4.6], fin: [[1.3, -0.15, 0.75], [3.1, -0.7, 1.9]], dur: 1.15, flex: 0.8 },
  onetimer: { wind: 0.16, back: [-0.3, 3.3, 5.2], grip: [1.3, -0.2, 0.75], hit: [1.5, 1.0, 0.08], fol: [3.0, -0.2, 4.0], fin: [[1.3, -0.15, 0.7], [3.3, -0.5, 1.5]], dur: 0.85, flex: 0.72 },
  wrist:    { wind: 0.28, back: [-0.45, 1.95, 0.2], hit: [1.6, 0.9, 0.1], fol: [3.0, 0.2, 3.0], fin: [[1.25, -0.2, 0.5], [3.8, -0.1, -0.5]], dur: 0.75, flex: 0.4 },
  snap:     { wind: 0.16, back: [0.2, 1.85, 0.9], hit: [1.5, 0.9, 0.08], fol: [2.9, 0.2, 2.3], fin: [[1.2, -0.2, 0.45], [3.7, 0.2, -1.2]], dur: 0.62, flex: 0.55 },
  backhand: { wind: 0.25, back: [-0.2, -1.95, 0.5], hit: [1.4, -0.7, 0.1], fol: [2.2, 0.3, 3.4], fin: [[1.2, 0.1, 0.6], [3.4, 0.9, 1.0]], dur: 0.72, flex: 0.2, bh: true },
  tip:      { wind: 0.2, back: [1.8, 0.8, 0.6], hit: [2.2, 0.6, 0.5], fol: [2.4, 0.5, 0.9], dur: 0.3, flex: 0 },
  wrap:     { wind: 0.24, back: [-0.5, 1.95, 0.2], hit: [0.6, 1.6, 0.08], fol: [1.9, 1.0, 1.4], dur: 0.66, flex: 0.15 },
  pass:     { wind: 0.35, back: [0.8, 1.85, 0.1], hit: [1.9, 0.7, 0.08], fol: [2.5, 0.4, 0.5], dur: 0.32, flex: 0.05 },
  saucer:   { wind: 0.3, back: [0.7, 1.85, 0.1], hit: [1.8, 0.8, 0.25], fol: [2.6, 0.3, 1.6], dur: 0.34, flex: 0.05 },
  backpass: { wind: 0.35, back: [0.5, -1.85, 0.1], hit: [1.6, -0.7, 0.08], fol: [2.3, -0.3, 0.6], dur: 0.34, flex: 0.05, bh: true },
  drop:     { wind: 0.35, back: [2.0, 0.7, 0.05], hit: [0.7, 0.6, 0.05], fol: [1.3, 0.6, 0.35], dur: 0.32, flex: 0 },
  dump:     { wind: 0.4, back: [0.0, 1.9, 0.6], hit: [1.5, 0.9, 0.08], fol: [2.8, 0.4, 2.0], dur: 0.45, flex: 0.2 },
};
// THE BLADE MEETS THE PUCK. The downswing, from the top of the wind-up to contact, takes
// SWING of the shot, and the puck leaves at contact. The director releases on `releaseAt`,
// the rig draws the blade on `shotPath` and the sim keeps the puck on it, so all three
// agree on where and when the blade and the puck meet.
export const SWING = 0.1;
export const releaseAt = (type) => { const s = SHOTS[type] || SHOTS.wrist; return s.dur * (s.wind + SWING); };
// a shot whose wind-up lifts the blade leaves the puck waiting on the ice where the blade
// comes down; the rest (wrist, backhand, the passes) carry it on the blade through the sweep
export const sweeps = (sh) => sh.back[2] <= 0.8;
// the blade through a shot, in body space, from where it was (`from`) back to the top of the
// wind-up, down through the contact point at the release, and out to the follow-through
// (`v`, how he's taking this one, `W.shotStyle` in sim.js: how far back, how high he finishes, and
// where the puck is if it isn't on his stick, a one-timer or a tip, in body space)
export function shotPath(sh, at, from, v = null) {
  const w = sh.wind, back = v ? V.lerp(from, sh.back, v.load) : sh.back, hit = (v && v.hit) || sh.hit;
  // (he gets it back there with a moment in hand, and it hangs)
  if (at < w) return V.lerp(from, back, easeIO(Math.min(1, at / (w * 0.88))));
  if (at < w + SWING) { const k = (at - w) / SWING; return V.lerp(back, hit, k * (0.55 + 0.45 * k)); }
  const fol = v ? [sh.fol[0], sh.fol[1], sh.fol[2] * (0.65 + 0.6 * v.high)] : sh.fol;
  return V.lerp(hit, fol, folAt(sh, at));
}
// how far through the follow-through he is: up in the first half of it, and it stays up a beat
const folAt = (sh, at) => easeOut(clamp((at - sh.wind - SWING) / (0.62 * (1 - sh.wind - SWING)), 0, 1));
// a shot nobody's given a style to
const PLAIN = { load: 1, drive: 1, knee: 0, kick: 0, fade: 0, high: 0.58, strike: null };
// strides a second, per leg: slow and long cruising, quicker on the first pushes from a stop.
// The sim advances the stride by it and the rig turns the skates by it, so they agree.
export const cadence = (sp, effort) => 0.42 + sp * 0.03 + 0.7 * effort * clamp(1 - sp / 13, 0, 1) * (sp > 0.8 ? 1 : 0);

// Moves a puck carrier makes with the blade, as a path of [u, v, z] the blade follows
// through the action. The puck rides the blade, so the sim reads the same function.
const DEKES = {
  // pull it back across the body with the toe turned over it, then push it out
  toedrag: [[2.4, 1.3, 0.05], [1.5, -0.5, 0.05], [2.8, 0.1, 0.05]],
  // forehand to backhand and back, wide, the move in front of a goalie
  deke: [[2.3, 1.2, 0.05], [2.2, -0.9, 0.05], [2.7, 1.0, 0.05]],
  // a shot that isn't: the blade loads, the goalie bites, the puck goes to the side
  fake: [[2.2, 0.9, 0.05], [0.7, 1.7, 0.5], [2.0, -0.6, 0.05]],
  // between the legs is beyond a CPhL roster; a quick lateral drag is not
  drag: [[2.4, 0.4, 0.05], [2.0, 1.6, 0.05], [2.6, 0.9, 0.05]],
};
const path3 = (pts, t) => {
  const n = pts.length - 1, f = clamp(t, 0, 1) * n, i = Math.min(n - 1, Math.floor(f)), k = easeIO(f - i);
  return V.lerp(pts[i], pts[i + 1], k);
};

// THE SKATES ARE SOLID. A blade or a puck that passes through a man's own feet is the
// clipping a viewer notices first, so both are kept outside an ellipse round them.
export const FEET = { u: 0.25, ru: 1.35, rv: 1.0 };
export function keepOut(u, v, pad = 0) {
  const du = (u - FEET.u) / (FEET.ru + pad), dv = v / (FEET.rv + pad), r = hyp(du, dv);
  if (r >= 1) return [u, v];
  if (r < 1e-3) return [FEET.u + FEET.ru + pad, v];
  return [FEET.u + du / r * (FEET.ru + pad), dv / r * (FEET.rv + pad)];
}

// ⚠ LEFTIES AND RIGHTIES. Every pose here is authored for a left-handed shot: top hand on
// the right, blade on his left. A right-handed shot holding his stick is the same man in a
// mirror: his body space is flipped across his forward axis going in, and his joints are
// flipped back, left for right, coming out. The blade the sim leashes the puck to is flipped
// the same way, so the puck is always on the side his blade is.
const mirrorOf = (s) => (s.hand === 'R' && s.stick && s.kind !== 'official' && s.kind !== 'medic' ? -1 : 1);
const SWAP = [0, 1, 2, 3, 7, 8, 9, 4, 5, 6, 13, 14, 15, 10, 11, 12, 17, 16, 18, 19, 20];

// Where the blade (and so the puck) is in body space. One function for the rig and the sim,
// so a carried puck can never drift off the stick.
export function bladeLocal(s, T, carrying) { const [u, v] = bladeRig(s, T, carrying); return [u, v * mirrorOf(s)]; }
// the same, in the rig's own (left-handed) space
function bladeRig(s, T, carrying) { const [u, v] = bladeRaw(s, T, carrying); return keepOut(u, v, 0.1); }
function bladeRaw(s, T, carrying) {
  if (carrying || s.carrying) {
    if (DEKES[s.act]) { const p = path3(DEKES[s.act], s.actT); return [p[0], p[1]]; }
    const sh = SHOTS[s.act];
    if (sh) {
      if (!sweeps(sh)) return [sh.hit[0], sh.hit[1]];
      const [u, v] = carryRaw(s, T), p = shotPath(sh, s.actT, [u, v, 0.06]);
      return [p[0], p[1]];
    }
    return carryRaw(s, T);
  }
  // (in close when he's stood waiting for it, out ahead when he's skating)
  const w = Math.min(1, hyp(s.vx || 0, s.vy || 0) / 9);
  return [2.6 + 0.6 * w, 0.75 + 0.18 * w * Math.sin(s.phase * TAU)];
}
function carryRaw(s, T) {
  {
    const sp = hyp(s.vx || 0, s.vy || 0);
    // on the far side from the man, and still working it there: little taps in and out
    if (s.protect) return [1.5 + 0.18 * Math.cos(T * 9 + s.seed), -s.protect * mirrorOf(s) * (1.3 + 0.12 * Math.sin(T * 11 + s.seed))];
    // a man of theirs coming but not on him yet: carried out ahead on the side away from him,
    // forehand or backhand as that falls, rather than dangled across into his stick
    if (s.keep) return [2.9 + 0.2 * Math.cos(T * 6 + s.seed), -s.keep * mirrorOf(s) * (0.95 + 0.25 * Math.sin(T * 7 + s.seed))];
    if (sp > 21) return [3.7, 0.45 + 0.15 * Math.sin(T * 4 + s.seed)];  // pushed ahead, one hand
    // the dangle: forehand to backhand and back, a little ahead and behind, never the same twice
    const f = 1.55 + (s.seed % 7) * 0.06;
    return [3.25 + 0.22 * Math.cos(T * f * 2.1 + s.seed), 0.5 + 0.7 * Math.sin(T * f * TAU * 0.5 + s.seed)];
  }
}
export function bladeWorld(s, T, carrying) {
  const [u, v] = bladeLocal(s, T, carrying), c = Math.cos(s.h), n = Math.sin(s.h);
  return [s.x + u * c - v * n, s.y + u * n + v * c];
}

// (m is -1 for a mirrored man: v flips going into his space and coming back out of it)
const toLocalFn = (s, m = 1) => { const ch = Math.cos(s.h), sn = Math.sin(s.h); return (X, Y, Z) => { const dx = X - s.x, dy = Y - s.y; return [dx * ch + dy * sn, (-dx * sn + dy * ch) * m, Z]; }; };
// ── BLOWS THAT LAND ON HIM ──────────────────────────────────────────────────
// The street's strike IK (fight-strike.js, gl/figure-reach.js) in the rink's terms. A fist goes to where the other
// man's head IS, as his rig last drew it (`_hd`, world feet, kept by every full rig), not to a point over his skates;
// an uppercut to under his chin, a miss past the side of it. And a blow that lands (`s.hit`: { at, d, k }, set by the
// director or the sim when it lands) knocks his head along the fist's line, `d` world, and it springs back with one
// overshoot (hitKick). The slower rocked-back posture is still `react`.
const FRESH_S = 0.3;
// the other man's head (or chest, `part` 1), in this man's body space, or null when his rig hasn't been drawn lately
export function partOf(o, T, part = 3) {
  const w = o && (part === 1 ? o._ch : o._hd);
  return w && o._jT != null && Math.abs(T - o._jT) < FRESH_S ? w : null;
}
// how far a blow has him knocked along it, `tau` seconds after it lands: up in 50 ms, back through rest once, gone by 0.6 s
export function hitKick(tau) {
  if (!(tau >= 0) || tau > 0.6) return 0;
  if (tau < 0.05) return Math.sin((tau / 0.05) * Math.PI / 2);
  const u = tau - 0.05;
  return Math.exp(-u * 7) * Math.cos(u * 11);
}
// the blow on him in his own body space: { d (unit, local), k (its weight times the kick) }, or null
function hitOn(s, T, toLocal) {
  const H = s.hit;
  if (!H) return null;
  const kick = hitKick(T - H.at);
  if (!kick) return null;
  const d = toLocal(s.x + H.d[0], s.y + H.d[1], H.d[2] || 0);
  return { d, k: kick * (H.k || 1) };
}
// where a fist is aimed: the other man's head (an uppercut under his chin), a miss past the side of it
function fistAt(s, T, toLocal, act, fallZ) {
  const f = s.foe, w = partOf(f, T);
  let t = w ? toLocal(w[0], w[1], w[2] - (act === 'uppercut' ? 0.4 : 0)) : toLocal(f.x, f.y, fallZ);
  if (s.punchMiss) t = V.add(t, [0.35, (act === 'punchL' || act === 'jab' ? 1 : -1) * 0.75, 0.15]);
  return t;
}
const toWorld = (s, loc, m = 1) => { const ch = Math.cos(s.h), sn = Math.sin(s.h); return loc.map((p) => (p ? [s.x + p[0] * ch - p[1] * m * sn, s.y + p[0] * sn + p[1] * m * ch, p[2]] : null)); };
const dirWorld = (s, d, m = 1) => { const ch = Math.cos(s.h), sn = Math.sin(s.h); return [d[0] * ch - d[1] * m * sn, d[0] * sn + d[1] * m * ch, d[2]]; };
// roll about the body's forward axis, pivoting at the ice: leaning into a turn
const roll = (p, a) => { const c = Math.cos(a), s = Math.sin(a); return [p[0], p[1] * c - p[2] * s, p[1] * s + p[2] * c]; };
const bump = (t) => Math.sin(clamp(t, 0, 1) * Math.PI);

// ── the stick in his hands ───────────────────────────────────────────────────
// A stick is a fixed length. The old rig put the top hand where the pose wanted it and
// drew the shaft to wherever the blade was, so a stick grew and shrank through a dangle
// and a glove could float a foot off the shaft. Now the BLADE goes where it must (on the
// puck), the TOP HAND sits at the knob a stick's length from it, as close to where the
// pose wants the hand as that allows and never beyond the arm's reach (if it can't reach,
// the blade comes in instead), and the BOTTOM HAND slides along the shaft to wherever the
// other arm reaches it comfortably, near the grip the action asks for.
export const STICK = 4.5;            // top hand to the heel of the blade, feet
const GSTICK = 2.45;                 // a goalie's blocker to his heel, at the top of the paddle
const ARM = 2.12;                    // shoulder to glove at full stretch
// THE CHEST IS SOLID. A stick's length from a blade near his feet is a spot inside his sweater,
// and a top hand left there took the forearm through the chest and, when the blade came in, out
// through his back, which read as his arms going behind him. So a hand is kept outside the
// sweater (arena-mesh.js SK_RINGS, about 0.8 by 0.55 through the chest, plus the glove), in front
// of him if it was behind his middle. `T` is his torso: pelvis, up, side, forward, length.
const CHEST = { rs: 0.8, rf: 0.55 };
const torsoOf = (pel, neck, shL, shR) => {
  const U = V.norm(V.sub(neck, pel)), s = V.sub(shL, shR), S = V.norm(V.sub(s, V.mul(U, V.dot(s, U))));
  return { pel, U, S, F: V.cross(S, U), len: V.len(V.sub(neck, pel)) };
};
function clearChest(p, T, pad) {
  const d = V.sub(p, T.pel), f = V.dot(d, T.U) / T.len;
  if (f < -0.25 || f > 1.05) return p;
  const side = V.dot(d, T.S), fwd = V.dot(d, T.F), a = CHEST.rs + pad, b = CHEST.rf + pad, r = hyp(side / a, fwd / b);
  if (r >= 1) return p;
  const k = 1 / Math.max(r, 0.05), f2 = Math.abs(fwd) * k, s2 = side * k;
  // (dead centre has no direction of its own: straight out of his front)
  const out = r < 0.05 ? b : f2;
  return V.add(p, V.add(V.mul(T.S, s2 - side), V.mul(T.F, out - fwd)));
}
// THE TOP HAND STAYS IN FRONT OF HIM. With the blade on the ice the knob is somewhere on a circle
// round it, a stick's length off, at whatever height the glove is. Keeping the shaft's heading (the
// first fit) put the knob behind him whenever the blade came in close: taking a pass, stickhandling
// in tight, a back pass, a lift. Both gloves ended up in the small of his back, 10% of the time he
// carried the puck. So the knob is chosen round that circle and up and down a little: as near the
// pose's hand as it can be, within the arm's reach, outside the sweater, on the top hand's side,
// and in front of his hips. A coarse ring, then refined, so the grip moves smoothly with the pose.
// `T` is his torso (torsoOf); every cost is in feet squared.
const GRIP_RING = 32, GRIP_DZ = [-0.9, -0.6, -0.3, 0, 0.3], RING_C = new Float64Array(GRIP_RING), RING_S = new Float64Array(GRIP_RING);
// (a blade lifted as high as a lift or a saucer takes it is fitted the same way; above that, a
// wind-up's or a slash's, the hand goes straight along the shaft to the grip the action asks for)
const GRIP_HIGH = 1.6;
// (in plain numbers, not vectors: it's asked about 180 times a man a step)
function gripCost(px, py, pz, R0, shR, T, blade) {
  const O = T.pel, S = T.S, F = T.F, dx = px - O[0], dy = py - O[1], dz = pz - O[2];
  const side = dx * S[0] + dy * S[1] + dz * S[2], fwd = dx * F[0] + dy * F[1] + dz * F[2];
  const ex = px - R0[0], ey = py - R0[1], ez = pz - R0[2];
  let c = ex * ex + ey * ey + ez * ez;
  const r = hyp3(px - shR[0], py - shR[1], pz - shR[2]);
  // ⚠ Out of reach is out. A grip past it has fitStick bring the blade in to the hand, and the sim
  // carries the puck in the drawn blade's pocket (sim.js pocketOf), so a stretch here moves the puck.
  if (r > ARM) c += 1e3 + 40 * (r - ARM) * (r - ARM);
  // folded right up, the elbow juts out behind him
  if (r < 0.95) c += 6 * (0.95 - r) * (0.95 - r);
  const e = hyp(side / (CHEST.rs + 0.3), fwd / (CHEST.rf + 0.3));
  if (e < 1) c += 30 * (1 - e) * (1 - e);
  // behind his hips: the further in toward his spine, the worse
  const inward = clamp(1.25 - Math.abs(side), 0, 1);
  if (fwd < 0.15) c += (3 + 14 * inward) * (0.15 - fwd) * (0.15 - fwd);
  // the top hand on its own side (his right: S points to his left)
  if (side > -0.15) c += 3 * (side + 0.15) * (side + 0.15);
  // and the shaft lying the way a stick lies, not stood up beside him like a flagpole
  const rise = pz - blade[2] - 0.84 * STICK;
  if (rise > 0) c += 5 * rise * rise;
  return c;
}
function gripOnIce(R0, blade0, shR, T) {
  const span = (z) => { const dz = z - blade0[2]; return Math.sqrt(Math.max(0.04, STICK * STICK - dz * dz)); };
  const at = (a, z) => { const h = span(z); return [blade0[0] + h * Math.cos(a), blade0[1] + h * Math.sin(a), z]; };
  const costAt = (a, z) => { const h = span(z); return gripCost(blade0[0] + h * Math.cos(a), blade0[1] + h * Math.sin(a), z, R0, shR, T, blade0); };
  const a0 = Math.atan2(R0[1] - blade0[1], R0[0] - blade0[0]);
  let best = Infinity, ba = a0, bz = R0[2];
  for (let i = 0; i < GRIP_RING; i++) { const a = a0 + (i / GRIP_RING) * TAU; RING_C[i] = Math.cos(a); RING_S[i] = Math.sin(a); }
  for (const dz of GRIP_DZ) {
    const z = R0[2] + dz, h = span(z);
    for (let i = 0; i < GRIP_RING; i++) {
      const c = gripCost(blade0[0] + h * RING_C[i], blade0[1] + h * RING_S[i], z, R0, shR, T, blade0);
      if (c < best) { best = c; ba = a0 + (i / GRIP_RING) * TAU; bz = z; }
    }
  }
  // refined by halving steps round the best, in angle and height together
  let sa = TAU / GRIP_RING, sz = 0.15;
  for (let it = 0; it < 6; it++) {
    for (const [da, dz] of [[sa, 0], [-sa, 0], [0, sz], [0, -sz]]) {
      const z = clamp(bz + dz, R0[2] - 1.0, R0[2] + 0.4), c = costAt(ba + da, z);
      if (c < best) { best = c; ba += da; bz = z; }
    }
    sa *= 0.5; sz *= 0.5;
  }
  return at(ba, bz);
}
function fitStick(R0, blade0, shR, shL, wantT, oneHand, T) {
  // a stick's length from the blade: on the ice, the grip round the blade that keeps him whole
  // (gripOnIce, as is a blade up to GRIP_HIGH); higher, straight along the shaft
  const onStick = (p) => {
    if (blade0[2] < 0.3) {
      const dz = p[2] - blade0[2], du = p[0] - blade0[0], dv = p[1] - blade0[1], k = Math.sqrt(Math.max(0.04, STICK * STICK - dz * dz)) / (hyp(du, dv) || 1);
      return [blade0[0] + du * k, blade0[1] + dv * k, p[2]];
    }
    const b = V.sub(p, blade0);
    return V.add(blade0, V.mul(b, STICK / (V.len(b) || 1)));
  };
  let hand = blade0[2] < GRIP_HIGH ? gripOnIce(R0, blade0, shR, T) : onStick(R0);
  // look for a grip that keeps the blade where it is, the hand within reach and out of his chest:
  // alternate between the constraints, which settles on a point they all allow whenever one exists
  for (let i = 0; i < 8; i++) {
    const a = V.sub(hand, shR), al = V.len(a);
    const out = clearChest(al > ARM ? V.add(shR, V.mul(a, ARM / al)) : hand, T, 0.3);
    if (out === hand) break;
    hand = onStick(out);
  }
  let blade = blade0;
  const a = V.sub(hand, shR), al = V.len(a);
  if (al > ARM * 1.01) {
    // no such grip: the hand stays within reach and the blade comes in to meet it
    hand = V.add(shR, V.mul(a, ARM / al));
    const bd = V.sub(blade0, hand), bl = V.len(bd) || 1;
    blade = V.add(hand, V.mul(bd, STICK / bl));
  }
  if (blade0[2] < 0.3) {
    // a blade that belongs on the ice stays on it: keep the shaft's heading, fix its length
    const dz = 0.06 - hand[2], horiz = Math.sqrt(Math.max(0.04, STICK * STICK - dz * dz));
    const hd = V.norm([blade[0] - hand[0], blade[1] - hand[1], 0]);
    blade = [hand[0] + hd[0] * horiz, hand[1] + hd[1] * horiz, 0.06];
  }
  const dir = V.norm(V.sub(blade, hand));
  let L = null;
  if (!oneHand) {
    let bs = 1e9;
    for (let t = 0.8; t <= 2.8; t += 0.1) {
      const p = V.add(hand, V.mul(dir, t)), r = V.len(V.sub(p, shL));
      if (r > ARM * 1.02) continue;
      const sc = Math.abs(t - wantT) + Math.max(0, 1.3 - r) * 2;
      if (sc < bs) { bs = sc; L = p; }
    }
  }
  return { R: hand, blade, L, dir };
}
// A hand at chest or belly height kept off his back: straight behind him it comes round to his
// front, and out at his side it may sit a little behind his hip, as an arm hangs. Above his head
// (a celebration) or down by his knees it goes where it was sent.
function handFront(p, T) {
  const d = V.sub(p, T.pel), up = V.dot(d, T.U) / T.len;
  if (up < -0.3 || up > 1.15) return p;
  const side = V.dot(d, T.S), fwd = V.dot(d, T.F), most = lerp(-0.35, 0.3, clamp((1.2 - Math.abs(side)) / 0.5, 0, 1));
  return fwd >= most ? p : V.add(p, V.mul(T.F, most - fwd));
}
// keep a hand within a fraction of full arm reach, so elbows stay bent
const reach = (sh, h, frac) => { const d = V.sub(h, sh), l = V.len(d), max = 2.25 * frac; return l > max ? V.add(sh, V.mul(d, max / l)) : h; };
// head direction in body space: yaw left of forward, pitch up
const lookDir = (yaw, pitch) => [Math.cos(yaw) * Math.cos(pitch), Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch)];

// ── skaters, officials and medics ───────────────────────────────────────────
export function skaterRig(s, T) {
  if (s.rag) return s.rag.pts.map((p) => [p.x, p.y, p.z]);
  const J = standRig(s, T, false);
  if (s.blend) {
    // getting up: from where the ragdoll left him into his stance, hips first
    const k = easeIO(clamp(s.blend.t, 0, 1));
    for (let i = 0; i < 18; i++) J[i] = V.lerp(s.blend.from[i], J[i], i <= 3 ? k : Math.min(1, k * 1.25));
    if (k < 0.7) J[18] = J[19] = J[20] = null;
  }
  return J;
}
// THE SKATES ALONE, for the marks they cut in the ice: the sim asks for them fourteen times a
// second for every man moving, and the arms and the stick are most of a rig's work. The hips and
// legs (J[10] to J[17]) are skaterRig's to the bit, and the blade is eased just as a full rig
// eases it, so asking for one or the other leaves him the same. The other joints are null.
export function skaterFeet(s, T) {
  return s.rag || s.blend ? skaterRig(s, T) : standRig(s, T, true);
}

// ── the stride ───────────────────────────────────────────────────────────────
// SKATING IS NOT RUNNING. A runner's feet swing fore and aft and leave the ground; a
// skater's never really do. Each skate PUSHES OUT SIDEWAYS AND A LITTLE BACK on its edge,
// toe turned out, the leg straightening to full extension, then comes back under him
// barely off the ice and glides while the other one pushes. The weight rocks over the
// gliding skate, the hips drop on every push, the free arm swings across the body, and the
// head and shoulders stay level over all of it. The first version of this rig swung the
// feet fore and aft and lifted them, and everybody in the league looked like they were
// stepping across a kitchen floor.
//
// Five strides, each a function of the leg's place in its cycle, BLENDED by weights that
// come from how he is moving, so a man going from a crossover into a glide into a pivot
// backwards never pops between them:
//   forward    push out and back, recover in under the body
//   crossover  in a turn: the inside skate pushes UNDER him to the outside, the outside
//              skate lifts and crosses OVER to land on the inside
//   backward   C-cuts: each heel sweeps out and forward and draws back in, toes in
//   start      the first strides from a stop: short, quick, toes out like a V, all drive
//   glide      a stride with no amplitude: skates under him, staggered, knees bent
const PUSH = 0.56;                                // fraction of a leg's cycle spent pushing
const smooth = (x, a, b) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
function legCycle(p) { const q = ((p / TAU) % 1 + 1) % 1; return q < PUSH ? { push: true, k: q / PUSH } : { push: false, k: (q - PUSH) / (1 - PUSH) }; }
const pushW = (c) => (c.push ? Math.sin(Math.PI * c.k) : 0);
function strideForward(sg, c, a) {
  // the gliding skate tracks in under his centre; the pushing one drives out to near full
  // extension, about 45 degrees out and a little back, before it comes home
  const base = 0.48 - 0.26 * a;
  const outU = 0.3 - 0.95 * a, outV = base + 1.85 * a;
  if (c.push) {
    const k = c.k * c.k * (3 - 2 * c.k);
    return { u: 0.3 - 0.95 * a * k, v: sg * (base + 1.85 * a * k), z: 0.55 + 0.08 * a * smooth(c.k, 0.82, 1), yaw: sg * (0.12 + 0.6 * a * k) };
  }
  const e = easeIO(c.k), arc = Math.sin(Math.PI * c.k);
  return { u: lerp(outU, 0.34 + 0.2 * a, e), v: sg * (lerp(outV, base, e) - 0.18 * a * arc), z: 0.55 + 0.2 * a * arc, yaw: sg * lerp(0.12 + 0.6 * a, -0.04, e) };
}
function strideCross(sg, c, a, sd) {
  // sd: the side the turn bends toward (+1 = his left). The inside leg is sg === sd.
  if (sg === sd) {
    if (c.push) { const k = easeIO(c.k); return { u: 0.15 - 0.3 * k, v: lerp(sd * 0.45, -sd * (0.35 + 0.35 * a), k), z: 0.55, yaw: -sd * 0.2 * k }; }
    const e = easeIO(c.k), arc = Math.sin(Math.PI * c.k);
    return { u: lerp(-0.15, 0.2, e), v: lerp(-sd * (0.35 + 0.35 * a), sd * 0.45, e), z: 0.55 + 0.16 * arc, yaw: 0 };
  }
  if (c.push) { const k = easeIO(c.k); return { u: 0.25 - 0.5 * k, v: sg * (0.4 + (0.9 + 0.3 * a) * k), z: 0.55, yaw: sg * 0.45 * k }; }
  const e = easeIO(c.k), arc = Math.sin(Math.PI * c.k);
  // over the top: lifted, carried across in front of the inside skate, landing on the inside
  return { u: lerp(-0.25, 0.55, e), v: lerp(sg * (1.3 + 0.3 * a), sd * 0.3, e), z: 0.55 + 0.42 * arc, yaw: lerp(sg * 0.45, sd * 0.25, e) };
}
function strideBack(sg, c, a) {
  if (c.push) { const s1 = Math.sin(Math.PI * c.k); return { u: -0.1 + 0.55 * a * c.k, v: sg * (0.5 + 0.85 * a * s1), z: 0.55, yaw: -sg * 0.45 * s1 }; }
  const e = easeIO(c.k), arc = Math.sin(Math.PI * c.k);
  return { u: lerp(-0.1 + 0.55 * a, -0.1, e), v: sg * 0.5, z: 0.55 + 0.08 * arc, yaw: 0 };
}
function strideStart(sg, c) {
  if (c.push) { const k = easeIO(c.k); return { u: 0.25 - 0.45 * k, v: sg * (0.5 + 0.45 * k), z: 0.55, yaw: sg * 0.8 }; }
  const e = easeIO(c.k), arc = Math.sin(Math.PI * c.k);
  return { u: lerp(-0.2, 0.5, e), v: sg * lerp(0.95, 0.5, e), z: 0.55 + 0.38 * arc, yaw: sg * 0.75 };
}
const strideGlide = (sg) => ({ u: 0.2 + sg * 0.28, v: sg * 0.55, z: 0.55, yaw: sg * 0.08 });
// How far into an action its pose has taken over: up fast, back down at the end, so every
// action layers onto the stride and lets go of it again instead of snapping to a pose.
const envelope = (t, inF, outF) => easeIO(clamp(t / inF, 0, 1)) * easeIO(clamp((1 - t) / outF, 0, 1));

function standRig(s, T, feet) {
  const at = s.actT, act = s.act;
  const official = s.kind === 'official' || s.kind === 'medic';
  const m = mirrorOf(s), toLocal = toLocalFn(s, m);
  const carrying = !!s.carrying;
  const shot = SHOTS[act], deke = DEKES[act];

  // ── how he is moving ────────────────────────────────────────────────────
  const sp = hyp(s.vx, s.vy);
  const rel = sp > 1 ? angWrapL(Math.atan2(s.vy, s.vx) - s.h) * m : 0;
  const turn = clamp((s.turnRate || 0) * m, -3, 3);
  const sd = turn >= 0 ? 1 : -1;
  const a = s.amp, P = s.phase * TAU;
  const wBack = smooth(Math.abs(rel), 1.5, 2.3) * smooth(sp, 1.5, 4);
  const wCross = official ? 0 : (1 - wBack) * smooth(Math.abs(turn), 0.45, 0.9) * smooth(sp, 7, 12);
  const wStart = official ? 0 : (1 - wBack) * (1 - wCross) * smooth(s.effort, 0.75, 0.95) * (1 - smooth(sp, 9, 14)) * smooth(sp, 0.8, 2);
  const wGlide = (1 - wBack) * (1 - smooth(a, 0.05, 0.22)) * smooth(sp, 3, 6);
  const wFwd = Math.max(0, 1 - wBack - wCross - wStart - wGlide);
  // left, right, in the rig's space: a mirrored man's rig-left is his real right leg, which keeps its own phase
  const cyc = m > 0 ? [legCycle(P), legCycle(P + Math.PI)] : [legCycle(P + Math.PI), legCycle(P)];
  const stridePush = (pushW(cyc[1]) - pushW(cyc[0])) * a * (wFwd + wCross * 0.6 + wStart);   // + while the right leg drives

  // ── body from the stride: weight over the gliding skate, hips dropping on the push ──
  // knees bent with the work, but never into a squat: the stride's share is capped
  let crouch = s.crouch + Math.min(0.55, 0.4 * a * (1 - wBack) + 0.35 * wBack + 0.06 * wCross + 0.12 * wStart + 0.1 * wGlide) + s.duck * 0.5;
  let lean = (official ? 0.08 : s.stick ? 0.36 : 0.24) + 0.42 * a + 0.12 * crouch + 0.3 * wStart - 0.2 * wBack;
  // into the acceleration, back against the braking: weight moves with the speed change
  lean += clamp((s.accel || 0) * 0.012, -0.22, 0.26) * (1 - wBack);
  // (a stick in both hands brings the bottom hand's shoulder round to it)
  let twist = -0.16 * stridePush - (s.stick && !official ? 0.24 : 0);
  // ⚠ INTO THE TURN. roll() tips a positive angle to his right (-v) and a positive turn
  // bends to his left (+v), so the lean is the turn's negative. It was the other way, and the
  // whole league leaned out of every corner.
  let tilt = -clamp(turn * sp * (official ? 0.008 : 0.014), -0.42, 0.42);
  let shiftV = 0.36 * stridePush;
  let bob = 0.13 * a * (pushW(cyc[0]) + pushW(cyc[1])) * (1 - wBack);
  let stance = s.stance;
  let yaw = 0, pitch = -0.12;
  // THE READY STANCE. Stood or drifting with a stick, he stood nearly upright with the blade a
  // long way out, then folded forward only when the puck came. Knees bent, chest over them,
  // feet a little wider and the blade in closer is how a skater waits for it.
  const ready = s.stick && !official && !s.guard && (!act || act === 'receive' || act === 'tap') ? 1 - smooth(sp, 3, 9) : 0;
  if (ready) { crouch += 0.26 * ready; lean += 0.2 * ready; stance = Math.max(stance, 0.35 * ready); pitch = lerp(pitch, -0.05, ready); }

  // ── action layer ─────────────────────────────────────────────────────────
  // envU: how much the action owns the upper body; envL: the legs. A wrist shot or a pass
  // is taken in stride, so it only half-owns the legs; a slapshot plants him.
  let envU = 0, envL = 0;
  if (act) {
    envU = shot ? envelope(at, 0.04, 0.22) : deke ? envelope(at, 0.06, 0.15) : envelope(at, 0.12, 0.18);
    const planted = act === 'slap' || act === 'onetimer' || act === 'stop' || act === 'block' || act === 'sweep' || act === 'faceoff' || act === 'checkHip';
    const inStride = shot && !planted;
    envL = planted ? envU : inStride ? envU * 0.5 : 0;
  }
  // THE SHOT, FROM THE ICE UP. He loads: shoulders round, hips after them, down over his back leg.
  // Then it unwinds in order, the hips opening first and the weight going with them, the shoulders
  // whipping through after, and the stick last. How he finishes is his own (`shotVar`): up on the
  // front leg with the back one kicked up behind him, down on a knee, or falling away from it.
  let weight = 0, wShift = 0, hipTw = null, surge = 0, kneel = 0, kick = 0, fall = 0;
  const SV = shot && s.shotVar && s.shotVar.act === act ? s.shotVar : PLAIN;
  if (shot) {
    const w = shot.wind, sg2 = shot.bh ? -1 : 1, heavy = act === 'slap' || act === 'onetimer' ? 1 : 0;
    const light = act === 'pass' || act === 'tip' || act === 'drop' || act === 'backpass' || act === 'saucer';
    const up = easeIO(Math.min(1, at / (w * 0.88))) * SV.load;
    const hips = clamp((at - w + SWING * 0.7) / (SWING * 1.5), 0, 1), thru = clamp((at - w) / (SWING * 1.5), 0, 1);
    const out = clamp((at - w - SWING * 1.5) / (1 - w - SWING * 1.5), 0, 1), rest = 1 - easeIO(out);
    let tw = (at < w ? 1.02 * up : lerp(1.02 * SV.load, -0.62, thru) * (thru < 1 ? 1 : rest)) * sg2;
    let cr = at < w ? (0.34 + 0.16 * heavy) * up : lerp(0.34 + 0.16 * heavy, 0.42 + 0.2 * heavy, thru) * rest;
    weight = lerp(-up, 1, hips) * (thru < 1 ? 1 : lerp(1, 0.45, easeIO(out)));
    let ln = at < w ? -0.1 * heavy * up : lerp(-0.1 * heavy, 0.26 * SV.drive, thru) * rest;
    if (light) { tw *= 0.45; cr = cr * 0.6 - 0.12 * envU; weight *= 0.4; ln *= 0.3; } else {
      hipTw = lerp(0.42 * up, -0.4, hips) * (thru < 1 ? 1 : rest) * sg2;
      surge = 0.34 * SV.drive * Math.max(0, weight) * rest;
      kneel = SV.knee * easeIO(thru) * (1 - smooth(out, 0.5, 0.95));
      kick = SV.kick * Math.sin(Math.PI * Math.min(1, out * 1.15)) * (out < 0.87 ? 1 : 0);
      fall = SV.fade * easeIO(thru) * (1 - smooth(out, 0.45, 1));
      weight = lerp(weight, -0.7, fall); ln = lerp(ln, -0.22, fall); tilt += 0.16 * fall * sg2;
      cr += 1.7 * kneel - 0.1 * kick; ln += 0.1 * kneel + 0.14 * kick;
      envL = Math.max(envL, envU * Math.max(kneel, 0.95 * kick, 0.85 * fall));
    }
    twist += tw * envU; crouch += cr * envU; lean += ln * envU; surge *= envU;
    wShift = -0.32 * weight * sg2;
    pitch = lerp(pitch, -0.05, envU);
  }
  // a slash: up over the shoulder, then down hard; he leans into it as it comes down
  if (act === 'slash') { const k = at < 0.42 ? easeIO(at / 0.42) : 1 - clamp((at - 0.42) / 0.5, 0, 1); twist += (at < 0.42 ? 0.5 * k : -0.35 * k) * envU; lean += (at < 0.42 ? -0.1 : 0.3) * k * envU; }
  if (deke) { twist += 0.3 * Math.sin(at * TAU) * envU; crouch += 0.2 * envU; pitch = -0.35; }
  if (act === 'check' || act === 'checkElbow' || act === 'checkHip' || act === 'crosscheck') {
    if (at < 0.35) crouch += 0.45 * easeIO(at / 0.35);
    else {
      const m = clamp((at - 0.35) / 0.2, 0, 1), f = 1 - clamp((at - 0.7) / 0.3, 0, 1);
      crouch += 0.45 * (1 - m);
      if (act === 'checkHip') { crouch += 0.7 * m * f; twist += 1.3 * m * f; tilt += 0.35 * m * f; }
      else { lean += 0.4 * m * f; twist -= 0.85 * m * f; }
    }
  }
  if (act === 'block') { const k = bump(at); crouch += 1.2 * k; stance = Math.max(stance, k); lean += 0.2 * k; }
  if (act === 'sweep') { const k = bump(at); crouch += 1.0 * k; stance = Math.max(stance, k); lean += 0.45 * k; twist += 0.9 * Math.sin(at * Math.PI * 2) * k; }
  if (act === 'lift') lean += 0.2 * bump(at);
  if (act === 'faceoff') { crouch += 0.75 * envU; lean += 0.35 * envU; stance = Math.max(stance, 0.9 * envU); pitch = -0.6; }
  // a hockey stop: turned side-on, knees bent, leaning back against the slide (he turned
  // toward actData's side, so he skids the other way)
  if (act === 'stop') { const k = bump(at); crouch += 0.55 * k; lean -= 0.4 * k; tilt -= 0.3 * k * (s.actData || 1) * m; }
  if (act === 'poke') lean += 0.35 * bump(at);
  if (act === 'receive') { crouch += 0.15 * envU; pitch = -0.3; }
  if (act === 'brace') { crouch += 0.3 * envU; lean -= 0.1 * envU; }
  if (act === 'cover') { crouch += 1.1; lean += 0.8; }
  if (act === 'slumped') { lean += 0.5; crouch += 0.3; pitch = -0.7; }
  // denied: he straightens up, head back, a glove to the side of his helmet
  if (act === 'rue') { lean -= 0.3 * envU; crouch -= 0.15 * envU; pitch = lerp(pitch, 0.5, envU); }
  if (carrying && !shot && !deke) {
    const up = Math.sin(T * 0.9 + s.seed) > 0.25;
    pitch = up ? -0.1 : -0.55; yaw = up ? 0.35 * Math.sin(T * 0.7 + s.seed) : 0.2;
    // shielding it: the shoulder goes into the man (on the +protect side), the puck goes away
    if (s.protect) { tilt -= 0.18 * s.protect * m; lean += 0.15; crouch += 0.15; yaw = -0.5 * s.protect * m; }
  }
  // fighting a man for the puck (`tussle`, from the sim's battle pass): down low with his
  // weight into him, shoulder first (the man with it shields it instead, above)
  if (s.tussle && !carrying && !shot && !deke) {
    const fl = toLocal(s.tussle.x, s.tussle.y, 0), sd2 = fl[1] >= 0 ? 1 : -1;
    crouch += 0.22; lean += 0.16; tilt -= 0.14 * sd2; twist -= 0.22 * sd2;
  }
  // AT A WHISTLE HE TAKES A BREATHER: once he's coasted down, bent over with his gloves on his
  // knees and the stick across them, and up again as play goes on. (`idle` is the sim's, set
  // while play is stopped; its `t` is when he pulled up.)
  const rest = s.idle && !act && !official && s.stick && !carrying && !s.guard ? smooth(T - s.idle.t, 1.6, 2.6) * (1 - smooth(sp, 5, 8)) : 0;
  if (rest) { crouch += 0.32 * rest; lean += 0.6 * rest; pitch = lerp(pitch, 0.2, rest); bob *= 1 - rest; }
  if (s.guard) { crouch = Math.max(s.crouch, 0.18); lean = 0.12 + 0.2 * crouch; tilt = 0; pitch = 0; shiftV = 0; bob = 0; twist = 0; }
  let pk = 0, lunge = surge;
  if (act === 'punchR' || act === 'punchL' || act === 'jab' || act === 'uppercut' || act === 'hook') {
    // (a right and a hook are cocked first, the shoulder turned away, then thrown through;
    // a jab just goes)
    pk = act === 'jab' || act === 'punchL'
      ? (at < 0.36 ? easeOut(at / 0.36) : 1 - easeIO((at - 0.36) / 0.64))
      : act === 'punchR'
        ? (at < 0.16 ? -0.45 * easeIO(at / 0.16) : at < 0.42 ? -0.45 + 1.45 * easeOut((at - 0.16) / 0.26) : 1 - easeIO((at - 0.42) / 0.58))
        : (at < 0.35 ? -easeIO(at / 0.35) : at < 0.6 ? -1 + 2 * easeOut((at - 0.35) / 0.25) : 1 - easeIO((at - 0.6) / 0.4));
    const side = act === 'punchL' || act === 'jab' ? -1 : 1;
    const turn = act === 'hook' ? 0.9 : act === 'punchR' ? 0.7 : 0.55;
    twist += side * (turn * Math.max(0, pk)) - (act === 'hook' ? 0.5 : 0.3) * Math.max(0, -pk);
    // he puts his weight into it, and more when the head he's after is past his arm: he leans in until it isn't
    lean += 0.22 * Math.max(0, pk) - 0.08 * Math.max(0, -pk);
    // and what the lean can't make up, his hips come forward for (`lunge`, feet; his skates stay where they are)
    if (s.foe && pk > 0) {
      const t = fistAt(s, T, toLocal, act, 5.35), need = hyp(t[0], t[1]) - 2.0 * Math.sin(lean) - 2.1;
      if (need > 0) { const dl = Math.min(0.35, need * 0.5); lean += dl * pk; lunge = Math.min(1.1, Math.max(0, need - 2.0 * (Math.sin(lean) - Math.sin(lean - dl * pk)) - 0.1)) * pk; }
    }
    if (act === 'uppercut') crouch += 0.3 * Math.max(0, -pk) - 0.1 * Math.max(0, pk);
  }
  // a yank on the sweater: he sits back and drags the other man's head down
  if (act === 'yank') { const k = bump(at); lean -= 0.35 * k; crouch += 0.2 * k; twist += 0.35 * Math.sin(at * Math.PI * 2); }
  if (act === 'pull') lean += 0.3 * Math.sin(Math.min(1, at * 1.5) * Math.PI / 2);
  if (act === 'shove' || act === 'break') lean += 0.3 * bump(at);
  if (act === 'stagger') lean -= 0.4 * bump(at);
  lean -= 0.65 * s.react;
  // a punch turns his head away from the side it came from
  twist -= (s.reactSide || 0) * 0.45 * s.react;
  // the blow itself, along its line (hitOn): his head goes with it (below), and in a fight his shoulders too.
  // ⚠ Out of a fight only the head: the shoulders carry the hands, the hands the stick, and the drawn blade carries
  // the puck, so a shove that turned them changed the play (rink-smoke 289).
  const HB = feet ? null : hitOn(s, T, toLocal);
  if (HB && (s.guard || !s.stick)) { lean -= HB.d[0] * 0.2 * HB.k; twist += HB.d[1] * 0.35 * HB.k; }
  shiftV = lerp(shiftV, wShift, envL);
  if (s.look) {
    const l = toLocal(s.look[0], s.look[1], s.look[2] ?? 1);
    yaw = clamp(Math.atan2(l[1], l[0]) - twist, -1.4, 1.4);
    pitch = clamp(Math.atan2(l[2] - 5.6, hyp(l[0], l[1])), -0.8, 0.3);
  }
  if (!feet) [yaw, pitch] = easeLook(s, T, yaw, pitch, shot || deke ? 18 : 7);

  // ── upper body, upright ──────────────────────────────────────────────────
  const zp = 3.45 - 0.64 * crouch - bob;
  const pelvis = [lunge, shiftV, zp];
  const lsd = [Math.sin(lean), 0, Math.cos(lean)];
  const chest = V.add(pelvis, V.mul(lsd, 1.1)), neck = V.add(pelvis, V.mul(lsd, 2.0));
  // the head rides level: it takes back most of the hip drop and the sideways rock
  const hl = lean * 0.45 - (act === 'slumped' ? 0.6 : 0) + Math.max(-0.3, pitch * 0.35);
  // neck craned, head up and ahead of the shoulders, which is how a skater looks up the ice
  let head = V.add(neck, [Math.sin(hl) * 0.55 + 0.14 * Math.min(1, lean) - s.react * 0.32, Math.sin(yaw) * 0.06 - shiftV * 0.4, Math.cos(hl) * 0.55 + s.react * 0.05 + bob * 0.6]);
  if (HB) head = V.add(head, V.mul(HB.d, 0.5 * HB.k));
  const shL = V.add(neck, rotZ([-0.05, 0.84, -0.24], twist)), shR = V.add(neck, rotZ([-0.05, -0.84, -0.24], twist));
  const hipA = hipTw != null ? lerp(-twist * 0.5, hipTw, envU) : -twist * 0.5;
  const hipL = V.add(pelvis, rotZ([0, 0.44, -0.05], hipA)), hipR = V.add(pelvis, rotZ([0, -0.44, -0.05], hipA));

  // ── hands and stick: a base from the stride, an action blended over it ───
  let L, R, blade = null, flex = 0, stickDir = null, stickFit = null, oneHanded = false, held = null;
  if (s.stick && !official) {
    const [bu, bv] = bladeRig(s, T, carrying);
    // base: blade on the ice ahead, top hand at the hip swinging a little across with the stride
    let bBlade = [bu, bv, 0.08];
    // the blade goes to the puck, cupping it from his side, wherever it has slid to; and
    // reaches for one that's coming to him, so it's already there when it arrives
    let aimAt = carrying && s.puckAt ? s.puckAt : !carrying && s.reachTo ? s.reachTo : null;
    // Stickhandling, the blade is aimed where the puck is going as well as where it is: the
    // blade below eases toward its aim over about a sixteenth of a second, and aimed at the
    // puck alone it trailed a puck on the move, which read as the puck moving by itself and
    // the stick chasing it. (Not through a wind-up or a deke: the puck rides the blade there,
    // see `pocket` in sim.js's dribble, and a lead would push it along on its own.)
    if (aimAt && carrying && s.puckV && !SHOTS[act] && !DEKES[act]) aimAt = [aimAt[0] + s.puckV[0] / 16, aimAt[1] + s.puckV[1] / 16];
    if (aimAt) {
      const pl = toLocal(aimAt[0], aimAt[1], 0), r = hyp(pl[0], pl[1]);
      if (r < 4.2) {
        const k = 0.12 / (r || 1);
        bBlade = [clamp(pl[0] - pl[0] * k, 0.7, 3.9), clamp(pl[1] - pl[1] * k, -2.2, 2.2), 0.06];
      }
    }
    // (the top hand is out in front of his belt, which is where the belt is as he leans: at his
    // hip once he's bent well over, not up by his chest)
    const fT = [Math.cos(lean), 0, -Math.sin(lean)];
    let bR = V.add(pelvis, [lsd[0] * 1.15 + fT[0] * 0.72 + 0.16 * stridePush, -0.4 + 0.16 * stridePush, lsd[2] * 1.15 + fT[2] * 0.72]);
    let bL = null;
    const fast = sp > 21 && !carrying ? true : (carrying && sp > 21 && !s.protect);
    if (s.defend && !carrying) {
      const d = toLocal(s.defend[0], s.defend[1], 0), ang = clamp(Math.atan2(d[1], d[0]), -1.0, 1.3);
      bBlade = [Math.cos(ang) * 3.4, Math.sin(ang) * 3.4, 0.05]; bR = [0.9, -0.15, zp + 0.55];
    }
    if (carrying && s.protect) { bR = [0.7, -s.protect * 0.25, zp + 0.55]; bL = [0.6, s.protect * 1.6, zp + 1.3]; }
    if (fast || (s.defend && !carrying)) {
      // one hand on the stick, the other arm swinging across the body with the stride
      // (the stick hand out ahead of him, the arm long, as far down his lean as his belt: held at
      // his hip under a shoulder that far forward, the arm folded and the elbow stood out flat)
      if (fast) bR = V.add(pelvis, [lsd[0] * 1.0 + fT[0] * 1.25, -0.35, lsd[2] * 1.0 + fT[2] * 1.25]);
      bL = [0.5 + 0.55 * stridePush, 0.95 - 0.6 * Math.max(0, stridePush), zp + 0.3 + 0.35 * Math.abs(stridePush)];
    }
    // (in a battle for it, the free hand is on the man)
    if (s.tussle && !carrying) bL = toLocal(s.tussle.x, s.tussle.y, 4.1);
    // ⚠ THE BLADE EASES, IT NEVER JUMPS. Taking or losing the puck changes where the pose
    // wants the blade by a foot or two in one step, which read as the stick snapping. The
    // rig is a pure function of the body and the time, so the eased blade is kept on the
    // body against the time it was worked out for: asked twice for the same instant (the
    // picture and its reflection), it eases once.
    if (s.bladeM !== m) { s.bladeE = null; s.bladeM = m; }
    if (s.bladeT != null && s.bladeE && T > s.bladeT && T - s.bladeT < 0.25) {
      const k = 1 - Math.exp(-(T - s.bladeT) * 16);
      bBlade = [lerp(s.bladeE[0], bBlade[0], k), lerp(s.bladeE[1], bBlade[1], k), lerp(s.bladeE[2], bBlade[2], k)];
    } else if (s.bladeT === T && s.bladeE) bBlade = s.bladeE.slice();
    if (s.bladeT !== T) { s.bladeE = bBlade.slice(); s.bladeT = T; }
    // action targets
    let aBlade = null, aR = null, aL = null;
    if (shot) {
      const w = shot.wind;
      // (one he's hitting first time is met where it is, as far as his stick goes)
      let hit = null;
      if (SV.strike) { const q = toLocal(SV.strike[0], SV.strike[1], SV.strike[2] || 0), d = hyp(q[0], q[1]); if (d < 5.2) hit = [clamp(q[0], 0.5, 3.6), clamp(q[1], -1.9, 2.3), Math.max(0.08, Math.min(1.6, q[2]))]; }
      aBlade = shotPath(shot, at, bBlade, SV === PLAIN ? null : { load: SV.load, high: SV.high, hit });
      aR = shot.grip ? [shot.grip[0], shot.grip[1], zp + shot.grip[2]] : shot.bh ? [0.5, 0.25, zp + 0.95] : [0.35, -0.25, zp + 0.95];
      // ⚠ A BIG SWING IS AN ARC, the stick turning round his hands with them out in front of him.
      // Taken as a line for the blade it came nearer him than the stick is long, and the top glove
      // went up past his face on the way back and round behind him on the way through to make room.
      if (shot.grip && at <= w + SWING) {
        const g = aR, back = V.lerp(bBlade, shot.back, SV.load), dk = V.norm(V.sub(back, g));
        if (at < w) {
          const k = easeIO(Math.min(1, at / (w * 0.88)));
          aR = V.lerp(bR, g, Math.min(1, k * 1.6));
          aBlade = V.add(aR, V.mul(V.norm(V.lerp(V.norm(V.sub(bBlade, bR)), dk, k)), STICK));
        } else {
          const q = (at - w) / SWING, k = q * (0.55 + 0.45 * q), c0 = hit || shot.hit;
          aBlade = V.lerp(V.add(g, V.mul(V.norm(V.lerp(dk, V.norm(V.sub(c0, g)), k)), STICK)), c0, smooth(q, 0.45, 1));
        }
        aBlade[2] = Math.max(0.06, aBlade[2]);
      }
      if (shot.fin && at > w + SWING) {
        const k = folAt(shot, at), h0 = aR, c0 = hit || shot.hit, [fh, fd] = shot.fin;
        const d0 = V.norm(V.sub(c0, h0)), d1 = V.norm([fd[0], fd[1], fd[2] + 3.4 * (SV.high - 0.58)]);
        aR = V.lerp(h0, [fh[0], fh[1], zp + fh[2]], k);
        const arc = V.add(aR, V.mul(V.norm(V.lerp(d0, d1, k)), STICK));
        aBlade = V.lerp(c0, arc, smooth(k, 0, 0.3)); aBlade[2] = Math.max(0.06, aBlade[2]);
      }
      // the shaft loads through the downswing and is at its deepest bend as it strikes
      if (at > w && at < w + SWING * 1.8) flex = (shot.flex || 0) * bump((at - w) / (SWING * 1.8));
    } else if (deke) { aBlade = path3(DEKES[act], at); aR = [0.6, -0.2 + aBlade[1] * 0.2, zp + 0.6]; }
    else if (act === 'receive') {
      const from = s.actData ? toLocal(s.actData[0], s.actData[1], 0) : [6, 2, 0];
      const ang = clamp(Math.atan2(from[1], from[0]), -1.2, 1.4), give = at > 0.75 ? (at - 0.75) * 1.6 : 0;
      aBlade = [Math.cos(ang) * (2.4 - give), Math.sin(ang) * 1.6 + 0.4, 0.06]; aR = [0.6, -0.3, zp + 0.55];
    } else if (act === 'onetimerReady') { aBlade = [-0.9, 1.6, 2.6]; aR = [0.3, -0.25, zp + 0.95]; twist += 0.6 * envU; }
    else if (act === 'poke') { const k = bump(at); aBlade = V.lerp(bBlade, [3.7, 0.25, 0.05], k); aR = V.lerp(bR, [1.2, -0.1, zp + 0.5], k); }
    else if (act === 'sweep') { const k = bump(at); aBlade = V.lerp(bBlade, [2.8 * Math.cos(1.2 - at * 2.4), 2.8 * Math.sin(1.2 - at * 2.4), 0.05], k); aR = V.lerp(bR, [1.0, -0.6, zp + 0.1], k); }
    else if (act === 'lift') { const k = bump(at); aBlade = V.lerp([2.6, 0.3, 0.05], [2.2, 0.1, 1.4], k); aR = [0.7, -0.3, zp + 0.9]; }
    else if (act === 'faceoff') { aBlade = [1.9, 0.25, 0.05]; aR = [0.75, -0.2, zp + 0.45]; }
    else if (act === 'block') { const k = bump(at); aBlade = V.lerp(bBlade, [1.4, 1.8, 0.06], k); aR = V.lerp(bR, [1.0, -1.0, zp + 0.2], k); }
    else if ((act === 'check' || act === 'checkElbow') && at > 0.3 && at < 0.9) { const m = bump((at - 0.3) / 0.6); aR = V.lerp(bR, [2.2, -0.6, zp + 1.45], m); aBlade = V.lerp(bBlade, [2.5, 2.4, zp + 1.25], m); }
    else if (act === 'celebrate') {
      // both arms up and the stick held over his head, the way it has always looked
      const k = easeOut(clamp(at * 3, 0, 1)), pump = Math.sin(T * 7) * 0.12 * k;
      aR = V.lerp(bR, [0.3, -0.62, zp + 2.75 + pump], k); aL = V.lerp(bR, [0.3, 0.62, zp + 2.75 + pump], k); aBlade = V.lerp(bBlade, [0.35, -2.9, zp + 3.4 + pump], k);
    }
    else if (act === 'slumped') { aBlade = [1.6, 0.4, 0.06]; aR = [0.6, -0.4, zp + 0.3]; }
    // calling for it: two quick taps of the blade on the ice
    else if (act === 'tap') { aBlade = [bBlade[0], bBlade[1], 0.06 + 0.5 * Math.abs(Math.sin(at * TAU))]; aR = V.add(bR, [0, 0, 0.25 * Math.abs(Math.sin(at * TAU))]); }
    else if (act === 'rue') { aBlade = [2.5, -0.5, 0.06]; aR = [0.75, -0.45, zp + 0.55]; aL = [0.2, 0.62, zp + 2.45]; }
    else if (act === 'brace') { aL = [0.9, 0.7, zp + 1.6]; aR = [0.9, -0.5, zp + 1.5]; }
    else if (act === 'slash') {
      // two hands, raised behind the top shoulder, then chopped down to 'low' in front of him
      const up = at < 0.3 ? easeIO(at / 0.3) : at < 0.42 ? 1 - easeIO((at - 0.3) / 0.12) : 0;
      const low = (s.actData && s.actData.low) || 2.4;
      aR = [0.45 + 0.4 * (1 - up), -0.4, zp + 0.95 + 1.3 * up];
      aBlade = [1.2 + 2.4 * (1 - up), 0.6 - 1.4 * up, low + (5.2 - low) * up];
    }
    const ka = (aBlade || aR || aL) ? envU : 0;
    blade = aBlade ? V.lerp(bBlade, aBlade, ka) : bBlade;
    R = aR ? V.lerp(bR, aR, ka) : bR;
    // the bottom hand rides the shaft unless something has taken it off
    const onShaft = V.add(R, V.mul(V.sub(blade, R), shot ? lerp(0.36, 0.28, ka) : 0.36));
    L = aL ? V.lerp(bL || onShaft, aL, ka) : bL ? V.lerp(bL, onShaft, ka) : onShaft;
    // the stick is fitted after the body leans into the turn (below), so the lean can't bend it
    stickFit = {
      oneHand: !!bL && !aL && ka < 0.5, aL: !!aL, ka,
      wantT: shot ? (act === 'slap' || act === 'onetimer' ? 2.1 : act === 'pass' || act === 'saucer' || act === 'drop' ? 1.5 : 1.75) : act === 'faceoff' ? 2.0 : 1.55,
    };
    if (act === 'checkElbow' && at > 0.3 && at < 0.9) { const m = bump((at - 0.3) / 0.6); R = V.lerp(R, [0.2, -0.7, zp + 2.3], m); }
    // ⚠ NOBODY LETS GO OF HIS STICK TO HUG A TEAMMATE. It stays in the top hand, pointing up
    // behind him; braced for a hit, it's held across his chest in both hands.
    if (act === 'hug' && s.target) { const t = s.target; L = toLocal(t.x, t.y, 4.6); L[1] += 0.9; R = toLocal(t.x, t.y, 4.4); R[1] -= 0.9; held = 'up'; stickFit = null; }
    if (act === 'brace' && ka > 0.5) { held = 'across'; stickFit = null; }
    if (rest > 0.5) { const k = (rest - 0.5) * 2; L = V.lerp(L, [1.05, 0.62, zp - 0.95], k); R = V.lerp(R, [1.05, -0.62, zp - 0.95], k); held = 'across'; stickFit = null; }
  } else if (s.guard || (act && !official) || s.jerseyUp > 0.5) {
    const gb = Math.sin(T * 6.5 + s.seed) * 0.07;
    L = [1.0, 0.36, zp + 1.78 + gb]; R = [0.78, -0.4, zp + 1.58 - gb];
    // The hold: a fistful of sweater at his shoulder, worked all the time, pulling him in
    // and shoving him off so the man he's hitting can't set his feet.
    if (s.grab) {
      L = toLocal(s.grab.x, s.grab.y, 4.85); L[1] += 0.35;
      const work = Math.sin(T * 7.3 + s.seed * 1.7);
      L[0] -= 0.28 * Math.max(0, work); L[2] -= 0.18 * Math.max(0, -work);
    }
    if (pk && s.foe) {
      const tgt = fistAt(s, T, toLocal, act, act === 'uppercut' ? 5.0 : 5.35);
      // (a jab that misses stops short; one that lands gets there)
      const left = act === 'punchL' || act === 'jab', k = act === 'jab' && s.punchMiss ? pk * 0.8 : pk;
      if (left) L = pk >= 0 ? V.lerp(L, tgt, k) : L;
      else if (act === 'hook') {
        // round the outside: out wide at shoulder height, then in at the side of his head
        const wide = [0.35, -1.55, zp + 1.95];
        R = pk >= 0 ? (k < 0.5 ? V.lerp(wide, V.lerp(wide, tgt, 0.5), k * 2) : V.lerp(V.lerp(wide, tgt, 0.5), V.add(tgt, [0, 0.25, 0]), (k - 0.5) * 2)) : V.lerp(R, wide, -pk);
      } else R = pk >= 0 ? V.lerp(R, tgt, k) : V.lerp(R, act === 'punchR' ? [-0.2, -0.65, zp + 1.85] : [0.5, -0.4, zp + 0.55], -pk);
    }
    if (act === 'yank' && s.foe) { const k = bump(at); L = toLocal(s.foe.x, s.foe.y, 4.9 - 1.3 * k); L[1] += 0.45; L[0] -= 0.6 * k; R = toLocal(s.foe.x, s.foe.y, 4.8 - 1.3 * k); R[1] -= 0.45; R[0] -= 0.6 * k; }
    if (act === 'pull' && s.foe) { const k = Math.min(1, at * 1.4); L = toLocal(s.foe.x, s.foe.y, 5.0 - 2.2 * k); L[1] += 0.55; R = toLocal(s.foe.x, s.foe.y, 5.0 - 2.2 * k); R[1] -= 0.55; }
    if (act === 'celebrate') R = [0.4, -0.5, zp + 3.0 + Math.sin(T * 9) * 0.25];
    if (act === 'stagger') { const k = bump(at); L = V.lerp(L, [0.2, 1.6, zp + 1.5], k); R = V.lerp(R, [0.2, -1.6, zp + 1.5], k); }
    if (s.jerseyUp > 0.5) { L = [0.55, 0.6, zp + 2.3 + gb * 3]; R = [0.6, -0.6, zp + 2.2 - gb * 3]; }
  } else {
    // no stick (officials, medics): arms swing across the body with the stride
    L = [0.3 + 0.3 * stridePush, 0.85 - 0.35 * Math.max(0, stridePush), zp - 0.05];
    R = [0.3 - 0.3 * stridePush, -0.85 + 0.35 * Math.max(0, -stridePush), zp - 0.05];
    if (act === 'drop') { const k = at < 0.6 ? easeIO(at / 0.6) : 1; R = V.lerp([0.9, -0.3, zp + 1.2], [1.1, -0.25, zp + 0.35], k); }
    if ((act === 'break' || act === 'shove' || act === 'crosscheck') && s.target) { const t = s.target; L = toLocal(t.x, t.y, 4.4); L[1] += 0.4; R = toLocal(t.x, t.y, 4.3); R[1] -= 0.4; }
    if (act === 'carry') { L = [1.25, 0.65, zp - 0.5]; R = [1.25, -0.65, zp - 0.5]; }
    if (act === 'point') R = [0.6, -0.5, zp + 2.9];
    // a referee's penalty call at the scorer's bench: one arm out straight at shoulder
    // height toward the box (actData -1 his right, 1 his left), pumped twice
    if (act === 'signal') {
      const k = Math.min(1, at * 4), pump = 0.25 * Math.max(0, Math.sin(at * Math.PI * 4));
      const arm = V.lerp([0.4, 0, zp + 1.0], [0.5 + pump, 2.3, zp + 1.95], k);
      if ((s.actData || -1) < 0) R = [arm[0], -arm[1], arm[2]]; else L = arm;
    }
    if (act === 'washout') { const k = bump(Math.min(1, at * 1.3)); L = V.lerp(L, [0.6, 2.0, zp + 1.2], k); R = V.lerp(R, [0.6, -2.0, zp + 1.2], k); }
  }
  // a shove with the stick is a cross-check: both hands on it, the shaft across his chest
  // (on his chest as his rig last drew it, where there is one)
  if ((act === 'shove' || act === 'crosscheck') && s.target && s.stick) { const t = s.target, c = partOf(t, T, 1), C = c ? toLocal(c[0], c[1], c[2] + 0.2) : toLocal(t.x, t.y, 4.4); L = V.add(C, [0, 0.4, 0]); R = V.add(C, [0, -0.4, -0.1]); held = 'across'; stickFit = null; }
  if (s.grab || act === 'pull' || act === 'yank' || act === 'hug' || act === 'shove' || act === 'crosscheck' || act === 'break' || (s.tussle && !carrying)) { L = reach(shL, L, 0.86); R = reach(shR, R, act === 'pull' || act === 'hug' ? 0.86 : 0.95); }
  else if (s.guard) { const lp = pk > 0.6 && (act === 'punchL' || act === 'jab'), rp = pk > 0.6 && !lp; L = reach(shL, L, lp ? 0.98 : 0.8); R = reach(shR, R, rp ? 0.98 : 0.8); }
  // (a quarter of a second to get anywhere, unless it's an action, quicker; a shot, a deke or a
  // punch is its own path and only smoothed at the joins)
  const handRate = shot || deke || pk ? 45 : act ? 22 : 11;
  if (!feet && L && R && !stickFit) [L, R] = easeHands(s, T, L, R, handRate, m);

  // lean into the turn first: the body and the hands' targets roll together about the ice;
  // a blade on the ice stays on it
  const [rPel, rChest, rNeck, rHead, rShL, rShR, rHipL, rHipR] = [pelvis, chest, neck, head, shL, shR, hipL, hipR].map((p) => roll(p, tilt));
  // (the skates alone go straight on to the legs: see skaterFeet)
  let rElL = null, rHL = null, rElR = null, rHR = null;
  if (!feet) {
    L = roll(L, tilt); R = roll(R, tilt);
    if (blade) { const onIce = blade[2] < 0.3; blade = roll(blade, tilt); if (onIce) blade[2] = 0.06; }
    if (blade && stickFit) {
      // fit the stick: fixed length, top hand at the knob, bottom hand on the shaft
      if (blade[2] < 1.4) { const ko = keepOut(blade[0], blade[1], 0.05); blade = [ko[0], ko[1], blade[2]]; }
      const fit = fitStick(R, blade, rShR, rShL, stickFit.wantT, stickFit.oneHand, torsoOf(rPel, rNeck, rShL, rShR));
      R = fit.R; blade = fit.blade; stickDir = fit.dir;
      if (!stickFit.oneHand && !stickFit.aL) {
        // no comfortable grip for the bottom hand: it comes off the stick and swings free
        // rather than hovering beside the shaft
        if (fit.L) L = fit.L; else { L = roll([0.55 + 0.35 * stridePush, 0.95, zp + 0.35], tilt); oneHanded = true; }
      } else if (stickFit.aL && stickFit.ka < 1) L = fit.L ? V.lerp(fit.L, L, stickFit.ka) : L;
      if (stickFit.oneHand) oneHanded = true;
      [R, L] = easeStick(s, T, R, L, blade, handRate, m);
    }
    // A free hand is kept in front of him too (the top hand on a stick already is: gripOnIce). A
    // hand sent to a man beside or behind him, a shove or a hold, went round his back to get there.
    {
      const Tb = torsoOf(rPel, rNeck, rShL, rShR);
      if (!(blade && stickFit)) { L = handFront(L, Tb); R = handFront(R, Tb); } else if (oneHanded) L = handFront(L, Tb);
    }
    // ⚠ AN ELBOW ONLY FOLDS ONE WAY. The pole sits behind him and turns with his shoulders: one
    // with any forward in it, or left facing up the ice while he winds up, puts the elbow in
    // front of the arm whenever a hand drops behind the shoulder, and the forearm bends back.
    [rElL, rHL] = ik(rShL, L, 1.12, 1.05, roll(rotZ([-0.5, 0.6, -0.95], twist), tilt));
    [rElR, rHR] = ik(rShR, R, 1.12, 1.05, roll(rotZ([-0.5, -0.6, -0.95], twist), tilt));
  }

  // ── legs: the blended stride, then whatever the action wants of them ─────
  // ⚠ A SKATE ON THE ICE GOES WHERE ITS BLADE POINTS. A blade only runs along its length,
  // so a skate that's down is turned to face the way it is really moving over the ice: his
  // own speed, plus the stride carrying it out and back, plus his turn. Without this the
  // skates crabbed sideways through every push. A hockey stop is the one time a blade skids
  // across its length, so a stop is left alone.
  // (the strides blended by weight, and one with none not worked out at all: this runs several
  // times a leg in every rig)
  const strideAt = (sg, c, aa = a) => {
    let u = 0, v = 0, z = 0, yw = 0, w = 0, f;
    if (wFwd > 0) { f = strideForward(sg, c, aa); u += f.u * wFwd; v += f.v * wFwd; z += f.z * wFwd; yw += f.yaw * wFwd; w += wFwd; }
    if (wCross > 0) { f = strideCross(sg, c, aa, sd); u += f.u * wCross; v += f.v * wCross; z += f.z * wCross; yw += f.yaw * wCross; w += wCross; }
    if (wBack > 0) { f = strideBack(sg, c, aa); u += f.u * wBack; v += f.v * wBack; z += f.z * wBack; yw += f.yaw * wBack; w += wBack; }
    if (wStart > 0) { f = strideStart(sg, c); u += f.u * wStart; v += f.v * wStart; z += f.z * wStart; yw += f.yaw * wStart; w += wStart; }
    if (wGlide > 0) { f = strideGlide(sg); u += f.u * wGlide; v += f.v * wGlide; z += f.z * wGlide; yw += f.yaw * wGlide; w += wGlide; }
    return w ? { u: u / w, v: v / w, z: z / w, yaw: yw / w } : { u: 0.2, v: 0.5, z: 0.55, yaw: 0 };
  };
  const pRate = TAU * cadence(sp, s.effort || 0), dP = 0.03, vB = [sp * Math.cos(rel), sp * Math.sin(rel)];
  const om = s.hRate != null ? clamp(s.hRate * m, -7, 7) : turn, aRate = s.ampRate || 0;
  const legs = [];
  for (const sg of [1, -1]) {
    const c = cyc[sg > 0 ? 0 : 1];
    let f = strideAt(sg, c);
    // the foot's own speed over the ice, in his frame, from how the stride is moving it
    const f2 = strideAt(sg, legCycle(P + dP + ((sg > 0) === (m > 0) ? 0 : Math.PI))), own = (pRate / dP) * (1 - envL);
    // (and the stride widening as he speeds up carries the feet out too)
    const f3 = Math.abs(aRate) > 0.02 ? strideAt(sg, c, a + 0.02) : f, wide = (aRate / 0.02) * (1 - envL);
    const vu = vB[0] + (f2.u - f.u) * own + (f3.u - f.u) * wide - om * f.v, vv = vB[1] + (f2.v - f.v) * own + (f3.v - f.v) * wide + om * f.u;
    if (stance) { f.u += sg * 0.38 * stance; f.v = sg * Math.max(Math.abs(f.v), 0.62 + 0.3 * stance); }
    if (envL > 0) {
      let g = null;
      if (shot) {
        // weight from the back skate to the front, the back leg trailing on its toe at the finish
        const front = (shot.bh ? 1 : -1) === sg;
        const wt = Math.max(0, weight);
        g = front ? { u: 0.62 + 0.25 * kneel, v: sg * 0.75, z: 0.55 + 0.55 * fall, yaw: sg * 0.4 }
          : { u: -0.45 - 0.4 * wt - 0.75 * kick - 0.45 * kneel, v: sg * (0.85 - 0.3 * kick), z: 0.55 + 0.25 * wt * (1 - kneel) + 1.15 * kick, yaw: sg * 0.5 };
      } else if (act === 'stop') {
        // both blades across the line he's sliding on, side by side, skidding on their edges
        let ys = angWrapL(rel + Math.PI / 2);
        if (Math.abs(ys) > Math.PI / 2) ys = angWrapL(ys + Math.PI);
        g = { u: 0.3 + 0.1 * sg, v: sg * 0.8, z: 0.55, yaw: ys * smooth(sp, 1, 3) };
      }
      else if (act === 'block' && sg < 0) g = { u: f.u - 1.0 * bump(at), v: f.v, z: 0.6, yaw: f.yaw };
      else if (act === 'sweep' && sg < 0) g = { u: f.u - 1.2 * bump(at), v: f.v, z: 0.45, yaw: f.yaw };
      else if (act === 'faceoff' || act === 'checkHip') g = { u: 0.15 + sg * 0.3, v: sg * 0.95, z: 0.55, yaw: sg * 0.35 };
      if (g) f = { u: lerp(f.u, g.u, envL), v: lerp(f.v, g.v, envL), z: lerp(f.z, g.z, envL), yaw: lerp(f.yaw, g.yaw, envL) };
    }
    f.v -= tilt * 1.3;                                         // the skates stay under a leaning man
    // down on the ice and moving: turned along its own track (a blade runs either way)
    const down = (1 - smooth(f.z, 0.58, 0.7)) * smooth(hyp(vu, vv), 1.5, 4) * (act === 'stop' ? 0 : 1 - 0.7 * envL);
    if (down > 0.01) {
      let yv = Math.atan2(vv, vu);
      if (Math.abs(angWrapL(yv - f.yaw)) > Math.PI / 2) yv = angWrapL(yv + Math.PI);
      f.yaw += angWrapL(yv - f.yaw) * down * 0.9;
    }
    const [kn, an] = ik(sg > 0 ? rHipL : rHipR, [f.u, f.v, f.z], 1.62, 1.55, [1, sg * 0.3, 0.1]);
    legs.push([kn, an, V.add(an, [0.74 * Math.cos(f.yaw), 0.74 * Math.sin(f.yaw), -0.3])]);
  }
  if (feet) {
    const F = toWorld(s, [null, null, null, null, null, null, null, null, null, null, rHipL, legs[0][0], legs[0][1], rHipR, legs[1][0], legs[1][1], legs[0][2], legs[1][2], null, null, null], m);
    return m < 0 ? SWAP.map((i) => F[i]) : F;
  }

  let butt = null, heel = null, toe = null, bend = null;
  if (held && s.stick && !official) {
    // held, not fitted to a blade target: up behind his shoulder, or across his chest through
    // both gloves
    const dir = held === 'across' ? V.norm(V.sub(rHL, rHR)) : V.norm(roll([-0.35, -0.3, 1], tilt));
    blade = V.add(rHR, V.mul(dir, STICK));
  }
  if (blade) {
    const shf = V.sub(blade, rHR);
    butt = V.add(rHR, V.mul(V.norm(shf), -0.28));
    heel = blade;
    const perp = V.norm([-shf[1] * 0.6 + 0.8, shf[0] * 0.6, 0]);
    toe = act === 'celebrate' ? V.add(blade, [0.3, 0.2, 0.7]) : act === 'toedrag' && at > 0.25 && at < 0.6 ? V.add(blade, [0.5, 0.75, 0]) : V.add(blade, V.mul(perp, 0.95));
    if (flex > 0.01) { const mid = V.lerp(butt, heel, 0.55); bend = V.add(mid, [-flex, 0.1 * flex, flex * 0.3]); }
  }
  let out = toWorld(s, [rPel, rChest, rNeck, rHead, rShL, rElL, rHL, rShR, rElR, rHR, rHipL, legs[0][0], legs[0][1], rHipR, legs[1][0], legs[1][1], legs[0][2], legs[1][2], butt, heel, toe], m);
  if (m < 0) out = SWAP.map((i) => out[i]);                 // back out of the mirror: his left is his left
  out.meta = { look: dirWorld(s, roll(lookDir(yaw + twist * 0.8, pitch), tilt), m), bend: bend ? toWorld(s, [bend], m)[0] : null, oneHanded };
  // where his head and chest are, for a fist or a shove coming at him (partOf)
  s._hd = out[3]; s._ch = out[1]; s._jT = T;
  return out;
}

// A goalie throwing himself across (the stack, the dive) is down in about a third of a second
// whatever the action's length, stays down, and gets back up over the last 0.6 s of it, so the
// end of the action doesn't stand him up in one frame. `at` runs 0 to 1 over `dur` seconds.
const layOut = (at, dur = 1) => { const d = Math.max(0.5, dur), t = at * d; return easeOut(clamp(t / 0.35, 0, 1)) * (1 - easeIO(clamp((t - d + 0.6) / 0.6, 0, 1))); };

// ⚠ THE HANDS EASE, THEY NEVER JUMP. A pose that changes its mind (one-handed at speed and
// back, shielding the puck, reaching to defend, a pass ending) used to move both hands to the
// new place in one frame, stick and all. Each hand is eased toward where the pose wants it at
// `rate` per second, against the time it was worked out for (the blade's way): asked twice for
// the same instant, it eases once, and a gap of a quarter second or more starts it afresh.
// Kept on the body as [L, R] in his own frame, `mirror` the side he's drawn on.
function easeHands(s, T, L, R, rate, mirror) {
  if (s.handM !== mirror) { s.handE = null; s.handM = mirror; }
  if (s.handE && !s.handE.stick && s.handT != null && T > s.handT && T - s.handT < 0.25) {
    const k = 1 - Math.exp(-(T - s.handT) * rate);
    L = V.lerp(s.handE[0], L, k); R = V.lerp(s.handE[1], R, k);
  } else if (s.handE && !s.handE.stick && s.handT === T) { L = s.handE[0].slice(); R = s.handE[1].slice(); }
  if (s.handT !== T) { s.handE = [L.slice(), R.slice()]; s.handT = T; }
  return [L, R];
}
// With a stick in his hands the stick decides them (fitStick), and its blade is where a puck
// he carries rides, so the blade is never eased. What eases is the stick about its blade: the
// top hand's direction from the blade, at the stick's length exactly, and the bottom hand with
// it, kept relative to the blade. The shaft swings smoothly round a blade that stays put.
function easeStick(s, T, R, L, blade, rate, mirror) {
  const v = V.sub(R, blade), len = V.len(v) || 1, lv = L ? V.sub(L, blade) : null;
  if (s.handM !== mirror) { s.handE = null; s.handM = mirror; }
  if (s.handE && s.handE.stick && s.handT != null && T > s.handT && T - s.handT < 0.25) {
    const k = 1 - Math.exp(-(T - s.handT) * rate);
    const pv = V.lerp(s.handE[0], v, k), pl = V.len(pv) || 1;
    R = V.add(blade, V.mul(pv, len / pl));
    if (lv && s.handE[1]) L = V.add(blade, V.lerp(s.handE[1], lv, k));
  } else if (s.handE && s.handE.stick && s.handT === T) {
    R = V.add(blade, s.handE[0]); if (lv && s.handE[1]) L = V.add(blade, s.handE[1]);
  }
  if (s.handT !== T) { const e = [V.sub(R, blade), L ? V.sub(L, blade) : null]; e.stick = true; s.handE = e; s.handT = T; }
  return [R, L];
}
// The head's turn and tilt the same way, slower: a man looks round, he doesn't snap round.
function easeLook(s, T, yaw, pitch, rate) {
  if (s.lookE && s.lookT != null && T > s.lookT && T - s.lookT < 0.25) {
    const k = 1 - Math.exp(-(T - s.lookT) * rate);
    yaw = s.lookE[0] + (yaw - s.lookE[0]) * k; pitch = s.lookE[1] + (pitch - s.lookE[1]) * k;
  } else if (s.lookE && s.lookT === T) { yaw = s.lookE[0]; pitch = s.lookE[1]; }
  if (s.lookT !== T) { s.lookE = [yaw, pitch]; s.lookT = T; }
  return [yaw, pitch];
}

const angWrapL = (d) => { d = (d + Math.PI) % TAU; if (d < 0) d += TAU; return d - Math.PI; };

// ── goalies ─────────────────────────────────────────────────────────────────
// The stance is the base: crouched, weight on the balls of the feet, glove open at the hip,
// blocker at the side, paddle covering the five-hole, head on the puck. Lateral movement
// reads off his own sideways speed (small shuffles, or a T-push when he has to get across),
// and saves are actions on top:
//
//   butterfly · bslide (sliding butterfly) · rvh (post seal) · kick (stand-up kick save)
//   stack (two-pad stack) · glove (gloveTarget) · blocker · chest · poke · dive · cover
//   recover (up from the butterfly) · playPuck · pass · stretch · drink · tapPosts · slump
//   celebrate · screen (leaning to see round a man)
//
// `actData` carries a side (±1, positive is his glove side) for the moves that have one.
export function goalieRig(g, T) {
  if (g.rag) return g.rag.pts.map((p) => [p.x, p.y, p.z]);
  const act = g.act, at = g.actT, side = g.actData || 1;
  const toLocal = toLocalFn(g);
  // how fast he is moving across his own crease
  const ch = Math.cos(g.h), sn = Math.sin(g.h);
  const lat = -(g.vx || 0) * sn + (g.vy || 0) * ch;
  const tpush = Math.abs(lat) > 7 && !act;
  const shuffle = !tpush && Math.abs(lat) > 1.2 && !act;
  let bf = g.bfly;
  // A goalie in a fight (a brawl's last pair): stood up, stick and blocker gone, fists up.
  const fighting = !g.stick && !!g.foe;
  if (fighting) bf = 0;
  // (a haymaker turns his whole upper body: wound back, then through)
  const hay = fighting && (act === 'punchR' || act === 'hook' || act === 'uppercut' || act === 'punchL')
    ? (at < 0.4 ? -easeIO(at / 0.4) : at < 0.55 ? -1 : at < 0.68 ? -1 + 2 * easeOut((at - 0.55) / 0.13) : 1 - easeIO((at - 0.68) / 0.32)) * (act === 'punchL' ? -1 : 1) : 0;
  const tauntK = fighting && act === 'taunt' ? bump(at) : 0;
  if (act === 'butterfly' || act === 'bslide' || act === 'pad' || act === 'cover') bf = Math.max(bf, easeOut(clamp(at * 3, 0, 1)));
  if (act === 'recover') bf = 1 - easeIO(at);
  if (act === 'dive' || act === 'rvh') bf = Math.max(bf, 0.6);
  // ⚠ HE GETS UP, HE DOESN'T POP UP. The drop into the butterfly is quick; coming out of it
  // takes a beat. The depth is eased against the time it was worked out for (as a skater's
  // blade is), so the rig stays a function of the moment and asking twice eases once.
  if (g.bfT != null && g.bfE != null && T > g.bfT && T - g.bfT < 0.25) bf = lerp(g.bfE, bf, 1 - Math.exp(-(T - g.bfT) * (bf > g.bfE ? 16 : 3.5)));
  else if (g.bfT === T && g.bfE != null) bf = g.bfE;
  if (g.bfT !== T) { g.bfE = bf; g.bfT = T; }
  let zp = lerp(2.3, 1.3, bf);
  let lean = 0.42 + 0.1 * bf, tilt = 0, twist = 0;
  const GB = fighting ? hitOn(g, T, toLocal) : null;
  if (fighting) { lean = 0.18 + 0.3 * hay - 0.25 * tauntK - 0.4 * (g.react || 0) - (GB ? GB.d[0] * 0.2 * GB.k : 0); twist = 0.75 * hay + (GB ? GB.d[1] * 0.35 * GB.k : 0); }
  let yaw = 0, pitch = -0.2;
  if (g.track) { const l = toLocal(g.track[0], g.track[1], g.track[2] ?? 0.2); yaw = clamp(Math.atan2(l[1], l[0]), -1.1, 1.1); pitch = clamp(Math.atan2(l[2] - 4.6, hyp(l[0], l[1])), -0.9, 0.4); }
  if (act === 'cover') { lean += 0.75 * Math.min(1, at * 2); pitch = -1.0; }
  if (act === 'slump') { lean += 0.45 + 0.15 * Math.sin(at * 3); pitch = -0.8; }
  if (act === 'chest') lean -= 0.25 * bump(at);
  if (act === 'screen') { tilt = side * 0.35 * bump(Math.min(1, at * 1.5)); }
  if (act === 'stretch') { tilt = 0.4 * Math.sin(at * TAU * 2); zp -= 0.6 * Math.max(0, Math.sin(at * TAU)); }
  if (act === 'drink') { lean -= 0.15 * bump(at); pitch = 0.5 * bump(at); }
  if (act === 'celebrate') { lean = 0.1; zp = 2.9; }
  if (act === 'kick') { tilt = side * 0.3 * bump(at); }      // the pad goes out to `side`, the body leans off it
  if (act === 'rvh') { tilt = side * 0.35; lean += 0.15; }
  if (tpush) { twist = 0; zp += 0.15; }
  const pelvis = [0, 0, zp], sd = [Math.sin(lean), 0, Math.cos(lean)];
  const chest = V.add(pelvis, V.mul(sd, 1.0)), neck = V.add(pelvis, V.mul(sd, 1.8));
  let head = V.add(neck, [0.18 - (act === 'slump' ? 0.25 : 0) + Math.min(0, pitch) * 0.12, Math.sin(yaw) * 0.08, 0.55 - (act === 'slump' ? 0.12 : 0)]);
  if (GB) head = V.add(head, V.mul(GB.d, 0.5 * GB.k));
  const shL = V.add(neck, rotZ([0, 1.08, -0.25], twist)), shR = V.add(neck, rotZ([0, -1.08, -0.25], twist));
  const hipL = [0, 0.55, zp - 0.05], hipR = [0, -0.55, zp - 0.05];

  // hands: glove left, blocker and stick right
  let L = [1.0, 1.42, zp + 0.25], R = [1.05, -1.3, zp - 0.1];
  let blade = [2.35, -0.35, 0.08], toeOff = [0.1, 1.35, 0];
  // (down in the butterfly his hands are up over his pads; the glove and the blocker still go to
  // a shot from there, below)
  if (act === 'butterfly' || act === 'bslide') { L = [1.1, 1.65, 2.0]; R = [1.1, -1.55, 1.7]; blade = [1.9, 0.0, 0.06]; toeOff = [0.05, 1.3, 0]; }
  if (act === 'cover') { L = [1.3, 0.35, 0.5]; R = [1.3, -0.35, 0.6]; }
  if (act === 'slump') { L = [0.6, 0.9, zp - 0.5]; R = [0.6, -0.9, zp - 0.6]; }
  if (act === 'chest') { const k = bump(at); L = V.lerp(L, [0.9, 0.5, zp + 1.0], k); R = V.lerp(R, [0.9, -0.5, zp + 0.9], k); }
  if (act === 'blocker') { const k = bump(at); const hi = g.actData2 || 1.0; R = V.lerp(R, [1.0, -2.1, zp + hi], k); }
  if (act === 'poke') { const k = bump(at); blade = V.lerp(blade, [4.6, -0.2, 0.05], k); R = V.lerp(R, [1.8, -0.6, zp - 0.5], k); }
  if (act === 'rvh') { L = [0.8, 1.5 * side, 2.2]; R = [0.9, -0.9 * side, 1.9]; blade = [1.6, -0.2 * side, 0.06]; }
  if (act === 'stack') { L = [0.3, 0.9, zp + 2.2]; R = [0.9, -0.5, zp - 1.1]; blade = [1.2, -0.4, 0.3]; toeOff = [0.4, -0.9, 0]; }
  if (act === 'playPuck' || act === 'pass') {
    const k = act === 'pass' ? bump(at) : 0;
    const sw = act === 'playPuck' ? Math.sin(T * 4) * 0.6 : 0;
    R = [0.9, -0.6, zp + 0.5]; blade = [2.4 - 0.8 * k, 0.2 + sw - 1.0 * k, 0.06]; zp += 0.2;
  }
  if (act === 'drink') { L = V.lerp(L, [0.75, 0.15, zp + 2.55], bump(at)); }
  if (act === 'tapPosts') {
    const ph = at < 0.5 ? 1 : -1, k = bump((at % 0.5) * 2);
    blade = V.lerp(blade, [0.2, ph * 2.6, 1.0], k); R = V.lerp(R, [0.4, ph * 1.2, zp + 0.3], k);
  }
  if (act === 'celebrate') { L = [0.3, 1.0, zp + 3.0]; R = [0.3, -1.0, zp + 3.0]; blade = [0.6, -0.6, zp + 6]; }
  if (act === 'dive') { L = [0.6, 2.4 * side, zp + 1.2]; R = [1.0, 2.0 * side, zp + 0.4]; blade = [1.0, 3.2 * side, 0.06]; toeOff = [0.6, 0.6 * side, 0]; }
  if (act === 'stretch') { L = [0.5, 1.4, zp + 1.6]; R = [0.5, -1.4, zp + 1.6]; }
  // THE GLOVE AND THE BLOCKER GO TO THE PUCK, on his feet or on his knees: the glove to a point
  // on its way (`gloveTarget`, `gloveW` 0..1), and the blocker the same, bringing the stick up
  // off the ice with it. He leans after either of them.
  const free = act !== 'cover' && act !== 'stack' && act !== 'slump' && act !== 'celebrate' && !fighting;
  if (free && g.gloveW > 0 && g.gloveTarget) {
    const G1 = toLocal(...g.gloveTarget); L = V.lerp(L, G1, g.gloveW);
    if (act !== 'dive') tilt -= 0.24 * g.gloveW * clamp((G1[1] - 1.1) / 1.1, 0, 1);
  }
  if (free && g.blockW > 0 && g.blockTarget) {
    const B1 = toLocal(...g.blockTarget), up = V.sub(B1, [0.1, 0, 0]);
    R = V.lerp(R, up, g.blockW);
    const hang = V.add(up, V.mul(V.norm([0.35, 0.55, -1]), GSTICK)); hang[2] = Math.max(0.06, hang[2]);
    blade = V.lerp(blade, hang, g.blockW);
    if (act !== 'dive') tilt += 0.24 * g.blockW * clamp((-B1[1] - 1.1) / 1.1, 0, 1);
  }
  if (fighting && act !== 'celebrate') {
    const gb = Math.sin(T * 5.5 + g.seed) * 0.1;
    L = [1.0, 0.55, zp + 2.0 + gb]; R = [0.85, -0.55, zp + 1.85 - gb];
    if (g.grab) { L = toLocal(g.grab.x, g.grab.y, 4.9); L[1] += 0.4; L[0] -= 0.3 * Math.max(0, Math.sin(T * 6.1 + g.seed)); }
    const punch = act === 'punchR' || act === 'punchL' || act === 'jab' || act === 'uppercut' || act === 'hook';
    if (punch) {
      const tgt = fistAt(g, T, toLocal, act, act === 'uppercut' ? 5.0 : 5.4);
      if (act === 'jab') { const k = at < 0.4 ? easeOut(at / 0.4) : 1 - easeIO((at - 0.4) / 0.6); L = V.lerp(L, tgt, k); }
      else {
        // a haymaker: drawn back behind his head, held a beat, then thrown through him
        const left = act === 'punchL', sy = left ? 1 : -1;
        const back = [-0.55, sy * 1.0, zp + 2.75];
        const k = at < 0.4 ? easeIO(at / 0.4) : at < 0.55 ? 1 : at < 0.68 ? 1 - easeOut((at - 0.55) / 0.13) : 0;
        const thru = at < 0.55 ? 0 : at < 0.68 ? easeOut((at - 0.55) / 0.13) : 1 - easeIO((at - 0.68) / 0.32);
        const rest = left ? L : R;
        const hand = V.lerp(V.lerp(rest, back, k), V.add(tgt, [0.4, -sy * 0.3, act === 'uppercut' ? 0.3 : 0]), thru);
        if (left) L = hand; else R = hand;
      }
    }
    // "come on, then": arms out wide, chest up
    if (act === 'taunt') { const k = bump(at), w = Math.sin(at * Math.PI * 4) * 0.15; L = V.lerp(L, [0.5, 2.1, zp + 2.0 + w], k); R = V.lerp(R, [0.5, -2.1, zp + 2.0 - w], k); }
    if (act === 'yank') { const k = bump(at); L = toLocal(g.foe.x, g.foe.y, 4.8 - 1.2 * k); R = toLocal(g.foe.x, g.foe.y, 4.7 - 1.2 * k); L[1] += 0.45; R[1] -= 0.45; }
    blade = [1.2, -0.6, 0.06];
  }

  // ⚠ A GOALIE'S STICK IS ONE LENGTH. The blocker holds it at the top of the paddle, GSTICK
  // from the heel, and the shaft goes on above his hand. Out of reach, the blade comes in.
  // (A goalie fighting has dropped it.)
  if (!fighting) {
    const onIce = blade[2] < 0.3, d = V.sub(R, blade), dl = V.len(d) || 1;
    R = V.add(blade, V.mul(d, GSTICK / dl));
    const a = V.sub(R, shR), al = V.len(a);
    if (al > 2.1) {
      R = V.add(shR, V.mul(a, 2.1 / al));
      const bd = V.sub(blade, R), bl = V.len(bd) || 1;
      blade = V.add(R, V.mul(bd, GSTICK / bl));
    }
    if (onIce) {
      // a paddle on the ice stays on it: keep the shaft's heading, fix its length
      const dz = 0.06 - R[2], horiz = Math.sqrt(Math.max(0.04, GSTICK * GSTICK - dz * dz)), hd = V.norm([blade[0] - R[0], blade[1] - R[1], 0]);
      blade = [R[0] + hd[0] * horiz, R[1] + hd[1] * horiz, 0.06];
    }
  }
  // (his hands ease too, quickly: a save is a fast thing, but not a teleport)
  [L, R] = easeHands(g, T, L, R, 24, 1);
  const [elL, hL] = ik(shL, L, 1.1, 1.05, [-0.4, 1, -0.6]);
  const [elR, hR] = ik(shR, R, 1.1, 1.05, [-0.4, -1, -0.6]);
  let upper = [pelvis, chest, neck, head, shL, elL, hL, shR, elR, hR, hipL, hipR].map((p) => roll(p, tilt));
  const [rPel, rChest, rNeck, rHead, rShL, rElL, rHL, rShR, rElR, rHR, rHipL, rHipR] = upper;

  // legs
  const legs = [];
  for (const sg of [1, -1]) {
    let kn, an;
    const hip = sg > 0 ? rHipL : rHipR;
    const standKnee = (ank) => ik(hip, ank, 1.5, 1.45, [1, -sg * 0.7, 0]);
    if (act === 'rvh' && sg === side) { kn = [0.5, sg * 0.7, 0.4]; an = [-0.4, sg * 2.3, 0.3]; }        // pad flat along the ice to the post
    else if (act === 'kick' && sg === side) { const k = bump(at); [kn, an] = standKnee(V.lerp([0.25, sg * 1.25, 0.5], [0.4, sg * 2.8, 0.55], k)); }
    else if (act === 'bslide' && sg === side) { kn = [0.75, sg * 0.75, 0.42]; an = [-0.4, sg * 2.5, 0.32]; }
    // the stack is built standing, legs straight and together, then the whole man is rolled
    // onto his side below, which lays one pad on top of the other along the ice
    else if (act === 'stack') { kn = [0.25, sg * 0.32, zp * 0.5]; an = [0.15, sg * 0.32, 0.45]; }
    else if (act === 'recover' && sg === -side) { [kn, an] = standKnee([0.4, sg * 1.2, 0.5]); }
    else {
      let ank = [0.25, sg * 1.25, 0.5];
      if (shuffle) { const q = Math.sin(T * 9 + (sg > 0 ? 0 : Math.PI)); ank = [0.25, sg * 1.25 + Math.sign(lat) * 0.25 * q, 0.5 + 0.12 * Math.max(0, q)]; }
      if (tpush) {
        // T-push: the lead skate turns to point where he's going, the back leg drives
        const lead = Math.sign(lat) === sg;
        ank = lead ? [0.3, sg * 1.0, 0.5] : [0.0, sg * 2.0, 0.5];
      }
      const [kn0, an0] = standKnee(ank);
      kn = V.lerp(kn0, [0.85, sg * 0.6, 0.45], bf); an = V.lerp(an0, [-0.55, sg * 2.0, 0.35], bf);
    }
    const lead = tpush && Math.sign(lat) === sg;
    const toeD = lead ? [0.05, sg * 0.8, -0.3] : [0.8, sg * 0.25, -0.3];
    legs.push([kn, an, V.add(an, toeD)]);
  }
  if (act === 'stack') {
    // the whole man laid on his side, pads stacked toward the shooter's side
    const k = layOut(at, g.actDur), ang = side * 1.45 * k;
    const all = [rPel, rChest, rNeck, rHead, rShL, rElL, rHL, rShR, rElR, rHR, rHipL, legs[0][0], legs[0][1], rHipR, legs[1][0], legs[1][1], legs[0][2], legs[1][2]];
    const c = Math.cos(ang), s2 = Math.sin(ang);
    for (const p of all) { const y = p[1], z = p[2]; p[1] = y * c - (z - 0.4) * s2; p[2] = y * s2 + (z - 0.4) * c + 0.4; }
    for (const p of [blade]) { const y = p[1], z = p[2]; p[1] = y * c - (z - 0.4) * s2; p[2] = Math.max(0.06, y * s2 + (z - 0.4) * c + 0.4); }
  }
  const butt = V.add(rHR, V.mul(V.norm(V.sub(blade, rHR)), -1.55));
  const toe = V.add(blade, toeOff);
  let loc = [rPel, rChest, rNeck, rHead, rShL, rElL, rHL, rShR, rElR, rHR, rHipL, legs[0][0], legs[0][1], rHipR, legs[1][0], legs[1][1], legs[0][2], legs[1][2], butt, blade, toe];
  if (act === 'dive') {
    // laid out across the crease toward `side`, head and glove first, the pads trailing
    // (rolled the other way, as it was before anything used it, he went head away from the
    // save and feet in the air)
    const k = layOut(at, g.actDur), ang = -side * 1.0 * k;
    const c = Math.cos(ang), s2 = Math.sin(ang);
    loc = loc.map((p) => [p[0], p[1] * c - (p[2] - 0.4) * s2 + side * 1.2 * k, p[1] * s2 + (p[2] - 0.4) * c + 0.4]);
  }
  // (stood up, he's lifted clear of the ice as one piece; laid out in a dive, whatever reaches
  // the ice rests on it, or the arm down on the ice held the rest of him up in the air)
  const lo = Math.min(...loc.map((p) => p[2]));
  if (act === 'dive') loc = loc.map((p) => [p[0], p[1], Math.max(0.22, p[2])]);
  else if (lo < 0.22) loc = loc.map((p) => [p[0], p[1], p[2] + 0.22 - lo]);
  // (a goalie fighting has no stick to draw: the butt, blade and toe go)
  if (fighting) loc = loc.slice(0, 18);
  const out = toWorld(g, loc);
  out.meta = {
    look: dirWorld(g, roll(lookDir(yaw, pitch), tilt)),
    bottle: act === 'drink' && at > 0.15 && at < 0.85 ? toWorld(g, [V.add(L, [0.25, 0, 0.1])])[0] : null,
  };
  g._hd = out[3]; g._ch = out[1]; g._jT = T;
  return out;
}

// ── ragdolls ─────────────────────────────────────────────────────────────────
const BONES = [[0, 1], [1, 2], [2, 3], [2, 4], [4, 5], [5, 6], [2, 7], [7, 8], [8, 9], [0, 10], [10, 11], [11, 12], [0, 13], [13, 14], [14, 15], [12, 16], [15, 17]];
const BRACE = [[4, 7], [10, 13], [4, 10], [7, 13], [4, 13], [7, 10], [1, 4], [1, 7], [0, 4], [0, 7], [3, 4], [3, 7], [1, 3], [11, 16], [14, 17], [0, 2], [10, 12], [13, 15]];

// impU/impL: velocity added to the upper and lower body (ft/s). A hit that drives the
// shoulders harder than the skates is what tips a man over instead of sliding him.
export function makeRag(s, J, impU, impL) {
  const pts = [];
  for (let i = 0; i < 18; i++) {
    const j = J[i], imp = i <= 9 ? impU : impL, k = i === 3 ? 1.15 : 1;
    const vx = s.vx + imp[0] * k, vy = s.vy + imp[1] * k, vz = imp[2] * k;
    pts.push({ x: j[0], y: j[1], z: j[2], px: j[0] - vx * DT, py: j[1] - vy * DT, pz: j[2] - vz * DT, r: i === 3 ? 0.45 : 0.24 });
  }
  const cons = [...BONES, ...BRACE].map(([a, b]) => [a, b, hyp3(pts[a].x - pts[b].x, pts[a].y - pts[b].y, pts[a].z - pts[b].z)]);
  return { pts, cons, age: 0, lastHit: -1, poolAt: 0, smearAt: 0, still: 0 };
}
// Returns the hardest wall impact this step as { x, y, z, speed } or null.
export function stepRag(r, dt) {
  r.age += dt;
  for (const p of r.pts) {
    const vx = (p.x - p.px) * 0.999, vy = (p.y - p.py) * 0.999, vz = (p.z - p.pz) * 0.999;
    p.px = p.x; p.py = p.y; p.pz = p.z; p.x += vx; p.y += vy; p.z += vz - G * dt * dt;
  }
  let hit = null;
  for (let it = 0; it < 6; it++) {
    for (const [a, b, l] of r.cons) {
      const A = r.pts[a], B = r.pts[b];
      let dx = B.x - A.x, dy = B.y - A.y, dz = B.z - A.z;
      const d = hyp3(dx, dy, dz) || 1e-6, k = (d - l) / d * 0.5;
      dx *= k; dy *= k; dz *= k; A.x += dx; A.y += dy; A.z += dz; B.x -= dx; B.y -= dy; B.z -= dz;
    }
    for (const p of r.pts) {
      if (p.z < p.r) { p.z = p.r; if (p.pz < p.z) p.pz = p.z; }
      if (p.z < GLASS_H + 0.2) {
        const c = insideRink(p.x, p.y, p.r);
        if (c) {
          const vx = p.x - p.px, vy = p.y - p.py, vn = vx * c.nx + vy * c.ny;
          p.x = c.x; p.y = c.y;
          if (vn < 0) {
            const sp = -vn / dt;
            if (!hit || sp > hit.speed) hit = { x: p.x, y: p.y, z: p.z, speed: sp };
            p.px = p.x - (vx - 1.3 * vn * c.nx); p.py = p.y - (vy - 1.3 * vn * c.ny);
          }
        }
      }
    }
  }
  let moving = 0;
  for (const p of r.pts) {
    if (p.z <= p.r + 0.03) { p.px = lerp(p.px, p.x, 0.03); p.py = lerp(p.py, p.y, 0.03); }
    moving += Math.abs(p.x - p.px) + Math.abs(p.y - p.py) + Math.abs(p.z - p.pz);
  }
  r.still = moving / dt < 3 ? r.still + dt : 0;
  if (hit && (hit.speed < 7 || r.age - r.lastHit < 0.25)) hit = null;
  if (hit) r.lastHit = r.age;
  return hit;
}

// ── severed parts ────────────────────────────────────────────────────────────
// A limb that comes off is a short chain of verlet points of its own, thrown from where it
// was attached. Same integrator idea as the ragdoll, so it slides, tumbles off the boards
// and comes to rest where friction leaves it; meat glides far worse than rubber.
export const SEVER = {
  armL: [5, 6], armR: [8, 9], legL: [11, 12, 16], legR: [14, 15, 17], head: [3],
};
export function makeLimb(part, J, vel) {
  const idx = SEVER[part] || [];
  const pts = idx.map((i, k) => ({ x: J[i][0], y: J[i][1], z: Math.max(0.2, J[i][2]), px: 0, py: 0, pz: 0, r: part === 'head' ? 0.45 : 0.2 }));
  // a little spin on the throw, so it doesn't fly off as a rigid stick
  pts.forEach((p, k) => { const sv = 1 + k * 0.35; p.px = p.x - vel[0] * sv * DT; p.py = p.y - vel[1] * sv * DT; p.pz = p.z - vel[2] * DT; });
  const cons = [];
  for (let i = 0; i + 1 < pts.length; i++) cons.push([i, i + 1, hyp3(pts[i].x - pts[i + 1].x, pts[i].y - pts[i + 1].y, pts[i].z - pts[i + 1].z)]);
  // (the spin from where it came off, not Math.random: the world plays the same every time)
  const sp = Math.sin(pts[0].x * 12.9898 + pts[0].y * 78.233) * 43758.5453;
  return { part, pts, cons, age: 0, spin: (sp - Math.floor(sp) - 0.5) * 18, rot: 0 };
}
export function stepLimb(l, dt) {
  l.age += dt;
  for (const p of l.pts) {
    const vx = (p.x - p.px) * 0.998, vy = (p.y - p.py) * 0.998, vz = (p.z - p.pz) * 0.998;
    p.px = p.x; p.py = p.y; p.pz = p.z; p.x += vx; p.y += vy; p.z += vz - G * dt * dt;
  }
  for (let it = 0; it < 3; it++) {
    for (const [a, b, len] of l.cons) {
      const A = l.pts[a], B = l.pts[b];
      let dx = B.x - A.x, dy = B.y - A.y, dz = B.z - A.z;
      const d = hyp3(dx, dy, dz) || 1e-6, k = (d - len) / d * 0.5;
      dx *= k; dy *= k; dz *= k; A.x += dx; A.y += dy; A.z += dz; B.x -= dx; B.y -= dy; B.z -= dz;
    }
    for (const p of l.pts) {
      if (p.z < p.r) { p.z = p.r; if (p.pz < p.z) p.pz = p.z + (p.z - p.pz) * 0.35; }
      const c = insideRink(p.x, p.y, p.r);
      if (c && p.z < GLASS_H) { const vx = p.x - p.px, vy = p.y - p.py, vn = vx * c.nx + vy * c.ny; p.x = c.x; p.y = c.y; if (vn < 0) { p.px = p.x - (vx - 1.5 * vn * c.nx); p.py = p.y - (vy - 1.5 * vn * c.ny); } }
    }
  }
  let onIce = false;
  for (const p of l.pts) if (p.z <= p.r + 0.03) { p.px = lerp(p.px, p.x, 0.045); p.py = lerp(p.py, p.y, 0.045); onIce = true; }
  l.spin *= onIce ? Math.exp(-dt * 3) : 1;
  l.rot += l.spin * dt;
  return onIce;
}
