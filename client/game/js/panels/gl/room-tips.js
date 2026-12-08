// ROOM · PAPER MONEY. A tip as real notes in the room: each one a little sheet of cloth-like paper, a grid that bends
// and flutters, thrown from your hand at the dancer and then dealt with the way the money says (client/shared/
// tip-bills.js tipHow), in time with her clip (actor3d.js tipPickUpPose, tipTakePose, tipChestPose):
//   floor  thrown up over the rail, they tumble down onto the stage, lie there till her right hand comes down for
//          each in turn (0.38, 0.48, 0.58 of the clip), ride in her hand as she rolls up, and go in at her hip
//   hip    flown into her right hand as she reaches for it, held, and tucked in the side of her g-string
//   chest  flown to her as she leans in, standing up out of her cleavage, then pressed in by her right hand
// Tucked notes stay on her, riding her pelvis or chest bone, for TUCK_S, then fade. A picture only: the money is the
// verb's (plugins/strippers); the server's answer (`tip_bills`) starts it (room-stage.js roomTipped).
//
// Posed every frame into the room's props layer, after the held things, into the same batch.

import { vtx, lin, MAT } from './ballpark-mesh.js';
import { FIGURE_BONES, FIGURE_BONE } from '../figure.js';
import { palmOf } from './room-held.js';
import { billsFor, tipHow, TIP_CLIPS } from '../../../../shared/tip-bills.js';

const HL = 0.078, HW = 0.033;              // a note's half length and half width (a real one is 156 by 66 mm)
const NX = 7, NY = 3;                      // its grid: cells along and across
const TUCK_S = 90, FADE_S = 2;             // how long tucked notes stay on her, and their fade
const MAX_ON_HER = 24;

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
const lerp3 = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
const clamp01 = (x) => Math.max(0, Math.min(1, x));
const ease = (x) => 1 - (1 - x) ** 3;
const smooth = (x) => x * x * (3 - 2 * x);

// where each bone's joint sits in bind space (every rest rotation is identity, so it's the offsets added up)
const BIND = FIGURE_BONES.map(() => null);
FIGURE_BONES.forEach(([, parent, off], i) => { BIND[i] = parent < 0 ? off.slice() : add(BIND[parent], off); });
const bindAt = (bone, d) => add(BIND[FIGURE_BONE[bone]], d);
// a bind-space point, and a direction, carried into the room by a bone of a posed record (its 3×4 rows)
function onBone(rec, bone, p) {
  const m = rec.rows, o = FIGURE_BONE[bone] * 12;
  return [0, 1, 2].map((r) => m[o + r * 4] * p[0] + m[o + r * 4 + 1] * p[1] + m[o + r * 4 + 2] * p[2] + m[o + r * 4 + 3]);
}
function dirOn(rec, bone, d) {
  const m = rec.rows, o = FIGURE_BONE[bone] * 12;
  return unit([0, 1, 2].map((r) => m[o + r * 4] * d[0] + m[o + r * 4 + 1] * d[1] + m[o + r * 4 + 2] * d[2]));
}

// Where a tucked note sits on her, in her own bones' terms: `bone`, its point `p` (bind space), the way the note runs
// out of her (`x`), the way its face looks (`n`), and how much of it shows (`s0`: from -1, all of it, up to 1).
// The hip spots go round the right side of the waistband front to back; the chest stands them in her cleavage.
const HIP_SPOTS = [[-0.125, 0.04], [-0.105, 0.075], [-0.14, 0.0], [-0.08, 0.095], [-0.135, -0.04], [-0.05, 0.105]];
function tuckSpot(how, i) {
  if (how === 'chest') {
    const sx = ((i % 3) - 1) * 0.006, lean = ((i % 3) - 1) * 0.18;
    return { bone: 'chest', p: bindAt('chest', [sx, 0.115, 0.115]), x: [lean, 0.85, 0.45], n: [1, 0, -lean * 0.3], s0: -0.05 };
  }
  const [hx, hz] = HIP_SPOTS[i % HIP_SPOTS.length], up = Math.floor(i / HIP_SPOTS.length) * 0.006;
  // out from her body where it's tucked: the waistband's own outward, round the hip
  const out = unit([hx * 1.4, 0, hz * 1.2 + 0.02]);
  return { bone: 'pelvis', p: bindAt('pelvis', [hx, 0.015 + up, hz]), x: unit([out[0] * 0.15, 1, out[2] * 0.15]), n: out, s0: -0.15 };
}

// THE TIPS IN A ROOM: one list for the whole room, kept by its caller (room-stage.js S.tips)
export function createTips() { return { notes: [] }; }

// A tip just taken: `to` the dancer's id, `amount`, `how` (tipHow, as the server worked it out), `from` where it left
// your hand (null: from the eye's side of her), `t` now (seconds, the frame's clock).
export function tipToss(T, { to, amount, how, from = null, t }) {
  how = how || tipHow(amount);
  const bills = billsFor(amount, how === 'chest' ? 8 : 10);
  const dur = (TIP_CLIPS[how] || TIP_CLIPS.hip).dur;
  // whatever she's still wearing from before stays; a big pile is trimmed from the oldest
  const onHer = T.notes.filter((n) => n.to === to);
  if (onHer.length + bills.length > MAX_ON_HER) {
    const drop = new Set(onHer.slice(0, onHer.length + bills.length - MAX_ON_HER));
    T.notes = T.notes.filter((n) => !drop.has(n));
  }
  const base = onHer.filter((n) => n.how === (how === 'chest' ? 'chest' : 'hip') || (how !== 'chest' && n.how === 'floor')).length;
  bills.forEach((b, i) => {
    const r = (k) => { const x = Math.sin((i + 1) * 12.9898 * k + amount * 0.13) * 43758.5453; return x - Math.floor(x); };
    T.notes.push({
      to, how, i, t0: t, dur, from,
      paper: lin(b.paper), ink: lin(b.ink),
      // its own tumble: a spin axis and rate, a flutter phase, where on the stage it lands, how it lies
      axis: unit([r(1) - 0.5, r(2) - 0.2, r(3) - 0.5]), spin: 9 + 8 * r(4), ph: r(5) * 6.28,
      land: [(r(6) - 0.5) * 0.5, (r(7) - 0.5) * 0.35], lie: r(8) * 6.28,
      tuck: tuckSpot(how, base + i), // where it ends up on her
    });
  });
}

// Rodrigues: v turned by angle a about the unit axis k
function turn(v, k, a) {
  const c = Math.cos(a), s = Math.sin(a), d = k[0] * v[0] + k[1] * v[1] + k[2] * v[2], x = cross(k, v);
  return [v[0] * c + x[0] * s + k[0] * d * (1 - c), v[1] * c + x[1] * s + k[1] * d * (1 - c), v[2] * c + x[2] * s + k[2] * d * (1 - c)];
}

// One note as cloth: its middle O, X along it, N its face; `bend(s, r)` how far each point is pushed off the face
// (s -1..1 along, r -1..1 across); `s0` where it starts showing (a tucked note's hidden end); `fade` 0..1.
function sheet(b, O, X, N, bend, { paper, ink }, s0 = -1, fade = 1) {
  const Y = unit(cross(N, X)), Xn = unit(cross(Y, N));
  const pt = (s, r) => add(add(add(O, mul(Xn, s * HL)), mul(Y, r * HW)), mul(N, bend(s, r)));
  const col = (i, j) => {
    // the paper with its print: a darker border, a portrait oval in the middle, the value's corner blocks
    const edge = i === 0 || i === NX - 1 || j === 0 && (i === 1 || i === NX - 2), mid = i === (NX >> 1) && j === 1;
    const k = edge ? 0.55 : mid ? 0.4 : 0.08;
    return [0, 1, 2].map((c) => (paper[c] + (ink[c] - paper[c]) * k) * fade);
  };
  const sA = Math.max(-1, s0);
  for (let i = 0; i < NX; i++) {
    const a0 = -1 + (2 * i) / NX, a1 = -1 + (2 * (i + 1)) / NX;
    if (a1 <= sA) continue;
    const u0 = Math.max(a0, sA), u1 = a1;
    for (let j = 0; j < NY; j++) {
      const r0 = -1 + (2 * j) / NY, r1 = -1 + (2 * (j + 1)) / NY;
      const p00 = pt(u0, r0), p10 = pt(u1, r0), p11 = pt(u1, r1), p01 = pt(u0, r1);
      const n = unit(cross(sub(p10, p00), sub(p01, p00))), c = col(i, j), back = mul(n, -1);
      // both faces: a note is seen from either side as it turns over
      for (const v of [p00, p10, p11, p00, p11, p01]) vtx(b, v, n, [0, 0], c, MAT.MATTE);
      for (const v of [p00, p11, p10, p00, p01, p11]) vtx(b, v, back, [0, 0], c, MAT.MATTE);
    }
  }
}

// a fluttering bend in flight, a curl lying down, a fold in the hand, a gentle sag tucked
const flutter = (t, ph, amp) => (s, r) => amp * Math.sin(3.2 * s + 13 * t + ph) * (0.6 + 0.4 * Math.abs(s)) + amp * 0.4 * Math.sin(2.1 * r + 9 * t + ph * 1.7);
const curl = (s) => 0.005 * s * s;
const fold = (s, r) => 0.012 * (1 - r * r) - 0.004 * s * s;
const sag = (s) => 0.006 * Math.max(0, s) ** 2;

// Into `b`: every note this frame. `bodies` and `recs` as figurePeople gave them, one for one; `eye` the camera in
// the room (notes thrown from below and to the side of it). Returns whether any note is still going.
export function tipProps(b, T, bodies, recs, t, eye) {
  if (!T?.notes.length) return false;
  const recOf = new Map();
  bodies.forEach((bd, i) => { if (recs[i]?.rows) recOf.set(bd.id, recs[i]); });
  const keep = [];
  for (const n of T.notes) {
    const rec = recOf.get(n.to), age = t - n.t0;
    // a tucked note fades after a while, and is gone with her
    if (age > n.dur + TUCK_S + FADE_S) continue;
    keep.push(n);
    if (!rec) continue;
    const p = age / n.dur, palm = palmOf(rec, 'R');
    const sp = n.tuck, tuckAt = onBone(rec, sp.bone, sp.p), tX = dirOn(rec, sp.bone, sp.x), tN = dirOn(rec, sp.bone, sp.n);
    const fade = 1 - clamp01((age - n.dur - TUCK_S) / FADE_S);
    // where the throw starts: low and a little to the right of your eye, toward her
    const feet = lerp3(onBone(rec, 'toeL', bindAt('toeL', [0, 0, 0])), onBone(rec, 'toeR', bindAt('toeR', [0, 0, 0])), 0.5);
    const from = n.from || (eye ? (() => { const d = unit([feet[0] - eye[0], 0, feet[2] - eye[2]]), right = [-d[2], 0, d[0]]; return add(add(eye, mul(d, 0.35)), add(mul(right, 0.16), [0, -0.32, 0])); })() : add(feet, [0, 1.2, 1]));
    n.from = from;
    // a throw from `from` to wherever `to` is now, `k` 0..1 of the way, with an arc
    const fly = (to, k, apex) => add(lerp3(from, to, ease(k)), [0, apex * 4 * k * (1 - k), 0]);
    const tumble = (k) => { const a = n.spin * k + n.ph; return { X: turn([1, 0, 0], n.axis, a), N: turn([0, 1, 0], n.axis, a) }; };

    if (n.how === 'floor') {
      const launch = n.i * 0.1, airT = 0.55, u = (age - launch) / airT;
      if (u < 0) continue;
      const pickAt = [0.38, 0.48, 0.58][n.i % 3] + Math.floor(n.i / 3) * 0.05, gotK = clamp01((p - pickAt) / 0.04);
      // where it lands: on the stage around her feet, at the height her soles stand on
      const ground = add(feet, [n.land[0], -0.015, n.land[1]]);
      if (u < 1) {
        // up over the rail and down, tumbling and fluttering
        const at = fly(ground, u, 0.55), o = tumble(u);
        sheet(b, at, o.X, o.N, flutter(t, n.ph, 0.012), n);
      } else if (p < pickAt) {
        // lying on the stage, curled at the ends
        const X = [Math.cos(n.lie), 0, Math.sin(n.lie)];
        sheet(b, add(ground, [0, 0.004, 0]), X, [0, 1, 0], curl, n);
      } else if (p < 0.88 && palm) {
        // off the floor and into her hand, and in it as she rolls up
        const X = [Math.cos(n.lie), 0, Math.sin(n.lie)], g = smooth(gotK);
        const O = lerp3(add(ground, [0, 0.004, 0]), palm.o, g), Xh = unit(lerp3(X, palm.fwd, g)), Nh = unit(lerp3([0, 1, 0], unit(cross(palm.fwd, [0, 1, 0])), g));
        sheet(b, O, Xh, Nh, g < 1 ? curl : fold, n);
      } else {
        // from her hand in at her hip, and there after
        const k = smooth(clamp01((p - 0.88) / 0.08)), O = palm ? lerp3(palm.o, tuckAt, k) : tuckAt;
        sheet(b, O, palm ? unit(lerp3(palm.fwd, tX, k)) : tX, palm ? unit(lerp3(unit(cross(palm.fwd, [0, 1, 0])), tN, k)) : tN, k < 1 ? fold : sag, n, -1 + (sp.s0 + 1) * k, fade);
      }
    } else if (n.how === 'hip') {
      // into her right hand as it reaches out (0.12..0.26 of the clip), held, then in at her hip (0.32..0.46)
      const launch = 0.03 * n.dur + n.i * 0.1, airT = 0.4, u = (age - launch) / airT;
      if (u < 0) continue;
      const tuckK = smooth(clamp01((p - 0.34 - n.i * 0.02) / 0.1));
      if (u < 1 && palm) {
        const o = tumble(u * 0.4);
        sheet(b, fly(palm.o, u, 0.25), unit(lerp3(o.X, palm.fwd, u)), o.N, flutter(t, n.ph, 0.01 * (1 - u)), n);
      } else if (tuckK <= 0 && palm) {
        sheet(b, palm.o, palm.fwd, unit(cross(palm.fwd, [0, 1, 0])), fold, n);
      } else {
        const O = palm ? lerp3(palm.o, tuckAt, tuckK) : tuckAt;
        sheet(b, O, palm ? unit(lerp3(palm.fwd, tX, tuckK)) : tX, palm ? unit(lerp3(unit(cross(palm.fwd, [0, 1, 0])), tN, tuckK)) : tN, tuckK < 1 ? fold : sag, n, -1 + (sp.s0 + 1) * tuckK, fade);
      }
    } else {
      // straight to her cleavage as she leans in (arriving by 0.3 of the clip), standing up out of it, then pressed
      // in further by her hand (0.56..0.64)
      const launch = 0.08 * n.dur + n.i * 0.08, airT = 0.5, u = (age - launch) / airT;
      if (u < 0) continue;
      const press = smooth(clamp01((p - 0.56) / 0.08)), s0 = sp.s0 + 0.35 * press;
      if (u < 1) {
        const o = tumble(u * 0.5);
        sheet(b, fly(tuckAt, u, 0.2), unit(lerp3(o.X, tX, u)), unit(lerp3(o.N, tN, u)), flutter(t, n.ph, 0.01 * (1 - u)), n, -1 + (s0 + 1) * smooth(clamp01((u - 0.8) / 0.2)));
      } else {
        sheet(b, tuckAt, tX, tN, sag, n, s0, fade);
      }
    }
  }
  T.notes = keep;
  return keep.length > 0;
}
