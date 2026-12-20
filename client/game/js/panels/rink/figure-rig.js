// RINKSIDE · THE FIGURE ON THE RINK'S RIG. Phase 0 of docs/proposals/cluster-puck-players-v2.md: a skater's body
// is ROOM's close-up figure (figure.js, drawn by gl/figure-hd.js), hung on the rink's own 21 joints (rink/rig.js).
//
// The rig is read, never changed: the drawn blade carries the puck and a ragdoll starts from the hands, so a change
// there is a change to the play. This turns the rig's points into the figure's bone rows, one 3×4 a figure bone,
// from the figure's bind space (metres, Y up, facing +Z, its left hand on +X) into the rink (in metres: the rink's
// feet times FT_M, Z up), as gl/arena-ken.js hands Ken's rows to the figure layer.
//
// The rig gives positions only, no turns, so every frame is worked out from the points:
//   · the torso keeps the figure's own shape. The pelvis stands on the rig's pelvis, turned to the hips and the line
//     up to the chest; the chest puts the figure's shoulders' middle on the rig's, turned to the shoulders and the
//     line up to the neck; the spine is halfway between. All three at one scale (RINK_BODY), so the rig's longer back
//     stretches the waist a little, under a jersey, rather than widening him;
//   · a limb starts at the figure's own shoulder or hip and runs to the rig's elbow or knee, then on to the rig's
//     wrist or ankle, each bone turned the least that points it there and scaled whole to reach (every row is a turn
//     and one scale, which is all the figure's skinning takes: diamond/figure-rig.js says why). Its bend is the plane
//     of its three joints, and a straight limb takes the torso's forward instead, so it can't flip;
//   · a foot lies flat along the skate's sole (rink/util.js footFrame), its ankle on the rig's;
//   · the head goes exactly where gl/arena-mesh.js puts the arena's head (headRecord), so its helmets still fit;
//   · a hand on the stick closes round the shaft as Deadball's closes round a bat (GRIP_HOLE, scaled out with the
//     glove), both thumbs down the shaft toward the blade as a player's are, the top hand capping the knob. The rig's
//     elbow is where its old body's arm went and suits no real grip (the top arm hangs at his side with the forearm
//     up to the knob, which only a hand turned thumb to the knob can hold), so a hand on the stick picks its own
//     elbow: the one its arm can reach that turns the forearm and bends the wrist least, near the rig's and where it
//     was a frame ago (stickElbow). The rig's elbow isn't the play's (that's the hands and the blade). A free hand
//     carries on along its forearm, from the rig's elbow.
// So the hands and the skates land where the rig put them, and the joints the figure keeps (the shoulders and hips)
// are the figure's. A ragdoll's 18 points go through the same sums.
//
// Pure: no DOM, no GL. The gate (scripts/shapes/rink-figure-rig.mjs) runs every kind of man through it.

import { FIGURE_BONES, FIGURE_BONE, FIGURE_BONE_COUNT, handDown, handScaleOf } from '../figure.js';
import { FIG_JOINT, GRIP_HOLE } from '../diamond/figure-rig.js';
import { HAND_WRIST } from '../gl/figure-hands.js';
import { footFrame } from './util.js';
import { HEAD_S, HEAD_AT, FACE_UP, STICK_R } from '../gl/arena-mesh.js';
import { FT_M } from '../../../../shared/world-scale.js';

const FT = 1 / FT_M;   // feet in a metre
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const norm = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
// a, less its part along unit u
const ortho = (a, u) => sub(a, mul(u, dot(a, u)));
const lerp3 = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
const smooth = (e0, e1, x) => { const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };

// The rig's man against the figure: the same height on his skates' soles, about 1.83 m bare, so the torso goes on at
// this many of the figure's metres a metre. His limbs are each scaled to reach (about 1.15 the figure's legs, 1.2 its
// arms: an athlete's reach, as Deadball's are).
export const RINK_BODY = 1.05;
// The figure's upper arm and forearm (bind metres)
const ARM_LEN = Object.freeze({ u: len(sub(FIG_JOINT.uarmL, FIG_JOINT.farmL)), f: len(sub(FIG_JOINT.farmL, FIG_JOINT.handL)) });
// The rig's joints by name (rink/rig.js says the numbering).
export const RJ = Object.freeze({ pelvis: 0, chest: 1, neck: 2, head: 3, shL: 4, elL: 5, haL: 6, shR: 7, elR: 8, haR: 9, hipL: 10, knL: 11, anL: 12, hipR: 13, knR: 14, anR: 15, toeL: 16, toeR: 17, butt: 18, heel: 19, toe: 20 });
// The arena's head on the head joint (gl/arena-mesh.js HEAD_A: the bind-space point between chin and crown that it
// puts at HEAD_AT off the joint). The gate holds this to the arena's own headRecord.
export const RINK_HEAD_A = Object.freeze([0, 1.635, -0.006]);
// A free hand: the rig's hand point is the middle of the glove, this far down the hand from the figure's wrist
// (bind metres, before the hand's own scale).
export const PALM_IN = 0.085;
// A hand within this of the shaft (feet) is on the stick.
export const ON_STICK = 0.35;
// (STICK_R, the shaft's radius where the hands go, is gl/arena-mesh.js's: the fist closes round what it draws)
export { STICK_R };
// The top hand caps the knob: the middle of its fist at least this far down the shaft from the butt (feet), so the
// glove's little-finger side ends at the knob's tape instead of hanging past the end.
export const KNOB_IN = 0.2;
// How a hand on the stick picks its elbow (stickElbow): this many places round the circle the arm can reach, and
// what each costs. A forearm turns about 80 degrees either way from the hand hanging at the side, and a wrist bends
// about 60 forward and less back and sideways; past these the cost climbs steeply. Near the rig's elbow and near
// last frame's are kept as tie-breakers, the second so it doesn't hop.
// A player's elbows stay behind his hands: the top one tucked back at his side with the forearm running forward to
// the knob, the bottom arm reaching forward and a little bent (David's reference, 2026-12-18: a pro carrying the
// puck). An elbow less than `behind` (feet) back of its wrist costs, which keeps a folded top arm from winging out
// in front of him at shoulder height. (The reference's elbows are above the hands too, but the rig carries the top
// hand high, near the chest, and an arm folded that far has nowhere above to put its elbow.)
export const ELBOW_TUNE = Object.freeze({ n: 16, tuck: 0.15, tuckW: 0.2, near: 2, every: 12, twist: 1.3, bend: 0.75, rig: 0.9, hold: 0.25, holdW: 0.35, rigW: 0.25, body: 0.55, behind: 0.1, behindW: 0.25, clear: -0.02, clip: 0.035, clipW: 2, reach: [0, 0.2, 0.4], reachW: 0.6, turnMax: 1.4, roll: [-1.5, 0.9], rollMid: -0.2, rollW: 0.8 });
// (roll: how far the shoulder may turn the upper arm, radians, in to the elbow pointing out from his side (-) and out
// to it pointing forward (+), as rollOf measures it: past either end the elbow points where no shoulder puts it, a
// knee-like bend backward. Inside, rollMid is the comfortable middle, which the rig's own stick arms sit about.)
// Switches for the lab and the gate: solve 0 puts every elbow on the rig's, as phase 0 did.
export const RINK_ARMS = { solve: 1 };
// How far his chest turns toward his hands on the stick: this part of the way, at most this far (radians).
export const CHEST_TURN = Object.freeze({ k: 0.6, max: 0.45 });
// (tuck: an elbow further out from his side than the shoulder by more than this (feet) costs, as the top arm's
// elbow stays tucked at his side in the reference. near: after the first frame each arm looks only this many places
// either side of last frame's elbow, at last frame's reach and the ones beside it, and every `every` frames all round.)
// (reach: how far forward a shoulder may come, feet, as a man reaching across his chest brings it: his collarbone
// slides round the ribs and carries the shoulder's skin. reachW is what the furthest costs.)

// ── the arms clear of the torso ─────────────────────────────────────────────────────────────────────────
// The padded sweater's sections (figure.js cut 'padded' over figure-kits.js rink's pads), in bind metres: at height
// y its half-width, and its back and front. Fitted 2026-12-18 off the built figure; the pads set it, so it's the
// same for every build.
export const TORSO_SECT = Object.freeze([
  [0.86, 0.248, -0.204, 0.128], [0.92, 0.228, -0.215, 0.125], [0.98, 0.222, -0.215, 0.137], [1.04, 0.199, -0.182, 0.146],
  [1.1, 0.191, -0.163, 0.158], [1.16, 0.192, -0.166, 0.18], [1.22, 0.208, -0.178, 0.194], [1.28, 0.209, -0.183, 0.219],
  [1.34, 0.222, -0.18, 0.212], [1.4, 0.227, -0.169, 0.183],
].map(Object.freeze));
function sectAt(y) {
  const T = TORSO_SECT;
  if (y <= T[0][0]) return T[0];
  for (let i = 1; i < T.length; i++) if (y <= T[i][0]) { const a = T[i - 1], b = T[i], t = (y - a[0]) / (b[0] - a[0]); return a.map((v, j) => v + (b[j] - v) * t); }
  return T[T.length - 1];
}
// A point (rink feet) in a bone's bind space (metres), off its row.
function toBind(rows, b, p) {
  const r = b * 12, q = [p[0] * FT_M - rows[r + 3], p[1] * FT_M - rows[r + 7], p[2] * FT_M - rows[r + 11]];
  const s2 = rows[r] * rows[r] + rows[r + 4] * rows[r + 4] + rows[r + 8] * rows[r + 8];
  return [0, 1, 2].map((j) => (rows[r + j] * q[0] + rows[r + 4 + j] * q[1] + rows[r + 8 + j] * q[2]) / s2);
}
// How far a point (rink feet) is inside the sweater, in bind metres (negative: that far outside it), taken into the
// torso bone's space at its height: the chest above the ribs, the spine at the waist, the pelvis below. Off the
// sweater's top and bottom it's outside.
export function insideTorso(rows, p) {
  let x = toBind(rows, FIGURE_BONE.chest, p);
  if (x[1] < 1.22) x = toBind(rows, FIGURE_BONE.spine, p);
  if (x[1] < 1.0) x = toBind(rows, FIGURE_BONE.pelvis, p);
  if (x[1] < 0.8 || x[1] > 1.46) return -1;
  const [, X, zb, zf] = sectAt(x[1]), zc = (zb + zf) / 2, Z = (zf - zb) / 2;
  const rho = Math.hypot(x[0] / X, (x[2] - zc) / Z);
  return (1 - rho) * Math.min(X, Z);
}
// The deepest an arm's line goes into the sweater (bind metres): the upper arm from three quarters of the way down
// (above that it's the shoulder and the top of the arm, which the shoulder pad's cap rides over: a straight arm
// reaching across measured several centimetres in there with nothing to see) and the forearm to the wrist. Its own skin is about 6 cm round
// that line, so a line just outside the cloth is an arm lying against his side; past ELBOW_TUNE.clip in, it's
// through him.
function armDepth(rows, sh, el, wr) {
  let d = -1;
  for (const t of [0.75, 1]) d = Math.max(d, insideTorso(rows, add(sh, mul(sub(el, sh), t))));
  for (const t of [0.33, 0.67, 1]) d = Math.max(d, insideTorso(rows, add(el, mul(sub(wr, el), t))));
  return d;
}
// ── the shoulder's roll ──────────────────────────────────────────────────────────────────────────────────
// An elbow is a hinge, and which way it points is the upper arm's roll in the shoulder: hanging at his side the
// elbow points back, and a shoulder turns the arm only so far either way from there. This is that roll (radians,
// + turning the elbow out from his side), as the swing from the arm hanging to where it points is taken off: the
// twist about the arm's own line of the upper arm's turn in the chest's frame. Rc and Ru are 3×3 turns, bind to rink,
// as columns.
function rollOf(Rc, Ru, side) {
  // R = Rcᵀ Ru, the upper arm's turn in the chest's frame
  const R = [0, 1, 2].map((r) => [0, 1, 2].map((c) => Rc[r][0] * Ru[c][0] + Rc[r][1] * Ru[c][1] + Rc[r][2] * Ru[c][2]));
  // its quaternion, then the twist about the bind arm's line (straight down, -y)
  const w = Math.sqrt(Math.max(0, 1 + R[0][0] + R[1][1] + R[2][2])) / 2;
  let vy;
  if (w > 1e-3) vy = (R[2][0] - R[0][2]) / (4 * w);
  else vy = Math.sqrt(Math.max(0, 1 - R[0][0] + R[1][1] - R[2][2])) / 2;
  let a = 2 * Math.atan2(-vy, w);
  if (a > Math.PI) a -= 2 * Math.PI;
  if (a < -Math.PI) a += 2 * Math.PI;
  return side * a;
}
// R as columns from a put's frames: x ↦ Σ Fd[k] (Ff[k]·x), so column c is Σ_k Fd[k] Ff[k][c]
const turnOf = (Fd, Ff) => [0, 1, 2].map((c) => [0, 1, 2].map((r) => Fd[0][r] * Ff[0][c] + Fd[1][r] * Ff[1][c] + Fd[2][r] * Ff[2][c]));
// The same off the rows (the gate): a row's turn, its scale taken off
function rowTurn(rows, b) {
  const r = b * 12, s = Math.hypot(rows[r], rows[r + 4], rows[r + 8]);
  return [0, 1, 2].map((c) => [0, 1, 2].map((i) => rows[r + i * 4 + c] / s));
}
export function armRoll(rows) {
  const Rc = rowTurn(rows, FIGURE_BONE.chest);
  return { L: rollOf(Rc, rowTurn(rows, FIGURE_BONE.uarmL), 1), R: rollOf(Rc, rowTurn(rows, FIGURE_BONE.uarmR), -1) };
}

export function armClip(rows) {
  const fj = figureJoints(rows);
  return { L: armDepth(rows, fj.shL, fj.elL, fj.wrL), R: armDepth(rows, fj.shR, fj.elR, fj.wrR) };
}

// A frame from its Y (down the limb) and a hint for its Z (the way the knee or elbow points): [X, Y, Z], X = Y × Z.
const frameOf = (Y, Z) => { const y = norm(Y), z = norm(ortho(Z, y)); return [cross(y, z), y, z]; };
const DOWN = [0, -1, 0];
// The figure's own limb frames, matched to the ones below: a limb's Y down it, its Z the way its knee points
// (forward) or its elbow points (back), as diamond/figure-rig.js has them.
const FIG_FRAME = Object.freeze({
  thigh: frameOf(DOWN, [0, 0, 1]), shin: frameOf(DOWN, [0, 0, 1]),
  uarm: frameOf(DOWN, [0, 0, -1]), farm: frameOf(DOWN, [0, 0, -1]),
});
const I3 = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
// the figure's bone lengths, joint to joint (bind metres)
const FIG_LEN = Object.freeze({
  uarm: FIG_JOINT.uarmL[1] - FIG_JOINT.farmL[1], farm: FIG_JOINT.farmL[1] - FIG_JOINT.handL[1],
  thigh: FIG_JOINT.thighL[1] - FIG_JOINT.shinL[1], shin: FIG_JOINT.shinL[1] - FIG_JOINT.footL[1],
  neck: FIG_JOINT.head[1] - FIG_JOINT.neck[1],
});
// the figure's shoulders' middle, which the chest puts on the rig's
const FIG_SHOULDERS = Object.freeze(mul(add(FIG_JOINT.uarmL, FIG_JOINT.uarmR), 0.5));

// One row: x (bind, m) → o + Fd · diag(sc) · Ffᵀ · (x − h), in feet, written as metres (diamond/figure-rig.js put).
function put(out, b, Fd, o, Ff, h, sc) {
  const r = b * 12;
  for (let i = 0; i < 3; i++) {
    let m0 = 0, m1 = 0, m2 = 0;
    for (let k = 0; k < 3; k++) { const f = Fd[k][i] * sc[k]; m0 += f * Ff[k][0]; m1 += f * Ff[k][1]; m2 += f * Ff[k][2]; }
    out[r + i * 4] = m0 * FT_M; out[r + i * 4 + 1] = m1 * FT_M; out[r + i * 4 + 2] = m2 * FT_M;
    out[r + i * 4 + 3] = (o[i] - (m0 * h[0] + m1 * h[1] + m2 * h[2])) * FT_M;
  }
}
const one = (x) => [x, x, x];
// A bind point carried by one bone's rows, in the rink's feet.
export function atRow(rows, b, p) {
  const r = b * 12;
  return [0, 1, 2].map((i) => (rows[r + i * 4] * p[0] + rows[r + i * 4 + 1] * p[1] + rows[r + i * 4 + 2] * p[2] + rows[r + i * 4 + 3]) * FT);
}
// where a torso frame [L, U, F] at scale k, its bind joint h on o, carries bind point p (feet)
const carry = (Fd, o, h, k, p) => { const d = sub(p, h); return add(o, add(add(mul(Fd[0], d[0] * k), mul(Fd[1], d[1] * k)), mul(Fd[2], d[2] * k))); };
// a torso frame from its up and a left hint: [left, up, forward], forward = left × up
const torsoFrame = (U, Lh) => { const u = norm(U), l = norm(ortho(Lh, u)); return [l, u, cross(l, u)]; };
// the same with the left line kept and the up squared to it: the shoulders and the hips tilt as the rig tilts them
// (a punch drops a shoulder), where squaring the left to the spine would level them
const levelFrame = (L, Uh) => { const l = norm(L), u = norm(ortho(Uh, l)); return [l, u, cross(l, u)]; };

// A hand round the shaft: the hole its fingers close round in the left hand's bind space, the handle's line through
// it, and the wrist off the line, as diamond/figure-rig.js gripBind works it out (its GRIP_HOLE, fitted to a bat's
// handle, which is within a millimetre of a stick shaft's round).
// The hole was fitted on a bare hand of HK_FIT; a bigger hand, a glove (figure-kits.js glove.k), is built bigger
// about the wrist (figure-hands.js HAND_WRIST), so its hole is that much further out, or the shaft goes through
// the heel of the glove.
export const HK_FIT = handScaleOf({});
// How the shaft lies across the palm. The top hand holds the knob diagonally, from the base of the forefinger to the
// heel of the hand, more than a bat's (Deadball's GRIP_HOLE.tilt): about 140 degrees off the forearm's line. The
// bottom hand holds it square across the fingers, as the bat. So with each hand lined up on its forearm the wrist
// hardly bends; at one tilt for both, one hand or the other was bent 35 to 45 degrees toward the thumb every frame.
export const GRIP_TILT = GRIP_HOLE.tilt - 0.6, GRIP_TILT_LOW = GRIP_HOLE.tilt;
// How far the grip may shift in the hand from those, frame by frame (radians of tilt)
export const GRIP_SHIFT = Object.freeze({ lo: GRIP_TILT - 0.5, hi: GRIP_TILT_LOW + 0.3, step: 0.02 });
// How steep the stick (its fall, butt to heel, 1 straight down) before the top hand holds it thumb up, and back
export const STICK_TURN = Object.freeze([0.8, 0.88]);
// The most a wrist on the stick bends (radians): back, toward the back of the hand, and to either side. The gate's.
export const WRIST = Object.freeze({ back: 0.35, side: 0.5 });
function gripBindAt(S, hk, tilt) {
  const side = S === 'L' ? 1 : -1, wr = FIG_JOINT['hand' + S], s = hk / HK_FIT, w0 = [side * HAND_WRIST[0], HAND_WRIST[1], HAND_WRIST[2]];
  const h0 = [wr[0] - side * GRIP_HOLE.in, wr[1] - handDown(GRIP_HOLE.down), GRIP_HOLE.z], hole = h0.map((x, i) => w0[i] + (x - w0[i]) * s);
  const yf = [0, Math.sin(tilt), Math.cos(tilt)];
  const v = sub(wr, hole), along = dot(v, yf), foot = hole.map((x, i) => x + yf[i] * along), off = sub(wr, foot);
  return { hole, yf, foot, zf: norm(off), out: len(off), Ff: [cross(yf, norm(off)), yf, norm(off)] };
}
const BINDS = new Map();
// The grip for side S on a hand of scale hk (handScaleOf) at a tilt, kept by the scale to the half percent.
export function gripBind(S, hk = HK_FIT, tilt = GRIP_TILT) {
  const q = Math.round(hk * 200), key = S + q + ':' + tilt;
  let G = BINDS.get(key);
  if (!G) BINDS.set(key, (G = gripBindAt(S, q / 200, tilt)));
  return G;
}
export const GRIP_BIND = Object.freeze({ L: gripBind('L'), R: gripBind('R') });
// The shaft as a hand of scale hk holds it, for the figure's fingers (gl/figure-hands.js handsUniforms): in the left
// hand's bind space, the line through its hole at the shaft's radius. `tilt` the hand's (rinkFigureRows keeps it on
// the grip it's given, grip['el' + S].tilt).
export function rinkGripHold(hk = HK_FIT, tilt = GRIP_TILT) {
  const G = gripBind('L', hk, tilt ?? GRIP_TILT);
  return { at: G.hole, dir: G.yf, r: STICK_R * FT_M };
}

// Where a hand is on the stick, or null if it's off it: on the figure's stick (figureStick), at the place it holds
// there, with the shaft's direction (butt to heel) and how far down it the hand is (feet).
export function onStick(J, S) {
  const st = figureStick(J);
  if (!st || st.t[S] === null) return null;
  // (a hand at the knob caps it, KNOB_IN down)
  const t = Math.min(st.L, Math.max(KNOB_IN, st.t[S]));
  return { at: add(st.butt, mul(st.d, t)), d: st.d, t };
}
// How far down the rig's shaft a hand is (feet), or null if it's off it
function stickT(J, S) {
  const h = J[S === 'L' ? RJ.haL : RJ.haR], a = J[RJ.butt], b = J[RJ.heel];
  if (!h || !a || !b) return null;
  const ab = sub(b, a), L = len(ab);
  if (L < 1e-6) return null;
  const d = mul(ab, 1 / L), t = Math.max(0, Math.min(L, dot(sub(h, a), d)));
  return len(sub(h, add(a, mul(d, t)))) < ON_STICK ? t : null;
}

// THE FIGURE'S STICK. The rig carries the stick with both hands in against his belly, where its old body's short arms
// reached it, so the figure's arms, a man's, had to fold up to hold it there. A player carries it out in front of him
// (David's references, 2026-12-18: the photo and his 3-D player in the Rink Lab): the top hand out at the front of
// its own hip, the stick across him to the blade; the bottom hand down the shaft wherever that arm is nearly
// straight. (The rig's blade is close in, about 2.8 ft ahead of his pelvis, and the stick 4.8 ft long, so the stick
// can't lie flatter than the rig's about 57 degrees unless the butt goes out to his side: a top hand out in front of
// him stood it up at 72.) The play reads only the blade, so the figure's stick keeps the rig's heel and its length and swings the
// butt round the heel to the top hand's place (STICK_HOLD.top: forward of his pelvis, out to the top hand's side and
// up, along his level frame; feet), and the bottom hand slides along it to STICK_HOLD.reach of its arm's length from its shoulder (the
// figure's arm), keeping a hand's width or more below the top one. With his top hand up at his shoulder or above
// (a wind-up, a celebration) the rig's stick is kept, easing between (STICK_HOLD.high, the rig's top hand's height
// over his pelvis). A hand off the stick is off it here too. gl/arena-mesh.js draws this stick round a kitted
// figure. Kept on J (J.figStick), as one rigOf serves the frame.
// The legs the stick keeps clear of (feet): round the rig's hip-to-knee a thigh in its pants, round knee-to-ankle a
// shin in its pad; the shaft from the butt to STICK_LEGS.blade short of the heel; the butt tried at these offsets
// round its place (out to the top hand's side, forward, up), each foot of them costing like 1/move of penetration.
export const STICK_LEGS = Object.freeze({ thigh: 0.6, shin: 0.36, blade: 0.9, du: [-0.6, -0.3, 0, 0.3, 0.6, 0.9], dv: [-0.6, -0.3, 0, 0.3, 0.6], dz: [0, 0.3, 0.6], move: 0.5 });
// The closest two segments come
function segDist(p1, q1, p2, q2) {
  const d1 = sub(q1, p1), d2 = sub(q2, p2), r = sub(p1, p2), a = dot(d1, d1), e = dot(d2, d2), f = dot(d2, r);
  let s1 = 0, t = 0;
  if (a < 1e-9 && e < 1e-9) return len(r);
  if (a < 1e-9) t = Math.max(0, Math.min(1, f / e));
  else {
    const c = dot(d1, r);
    if (e < 1e-9) s1 = Math.max(0, Math.min(1, -c / a));
    else {
      const bb = dot(d1, d2), den = a * e - bb * bb;
      s1 = den > 1e-9 ? Math.max(0, Math.min(1, (bb * f - c * e) / den)) : 0;
      t = (bb * s1 + f) / e;
      if (t < 0) { t = 0; s1 = Math.max(0, Math.min(1, -c / a)); } else if (t > 1) { t = 1; s1 = Math.max(0, Math.min(1, (bb - c) / a)); }
    }
  }
  return len(sub(add(p1, mul(d1, s1)), add(p2, mul(d2, t))));
}
// How much of the stick goes through his legs (feet), the deepest of the four: for the gate
export function stickInLegs(J) {
  const st = figureStick(J);
  if (!st) return 0;
  const lo = add(st.butt, mul(st.d, st.L - STICK_LEGS.blade));
  let worst = -Infinity;
  for (const [h, k, r] of [[RJ.hipL, RJ.knL, STICK_LEGS.thigh], [RJ.knL, RJ.anL, STICK_LEGS.shin], [RJ.hipR, RJ.knR, STICK_LEGS.thigh], [RJ.knR, RJ.anR, STICK_LEGS.shin]]) {
    if (J[h] && J[k]) worst = Math.max(worst, r - segDist(st.butt, lo, J[h], J[k]));
  }
  return worst;
}
export const STICK_HOLD = Object.freeze({ top: [0.55, 1.0, -0.05], reach: 0.95, gap: 0.8, choke: 0.4, high: [1.6, 2.4] });
export function figureStick(J) {
  if (J.figStick !== undefined) return J.figStick;
  const a = J[RJ.butt], b = J[RJ.heel];
  let st = null;
  const tL = stickT(J, 'L'), tR = stickT(J, 'R');
  if (a && b && (tL !== null || tR !== null)) {
    const L = len(sub(b, a)), d0 = norm(sub(b, a));
    st = { butt: a, d: d0, L, t: { L: tL, R: tR } };
    if (RINK_ARMS.solve && tL !== null && tR !== null && J[RJ.hipL] && J[RJ.chest] && J[RJ.shL] && J[RJ.shR]) {
      const top = tL <= tR ? 'L' : 'R', bot = top === 'L' ? 'R' : 'L', side = top === 'L' ? 1 : -1;
      const P = J[RJ.pelvis], pel = levelFrame(sub(J[RJ.hipL], J[RJ.hipR]), sub(J[RJ.chest], P));
      const up = [0, 0, 1], fwd = norm(ortho(pel[2], up)), lft = cross(up, fwd);
      // how high the rig has his top hand: a carry, or up for a wind-up
      const hTop = add(a, mul(d0, st.t[top])), w = 1 - smooth(STICK_HOLD.high[0], STICK_HOLD.high[1], dot(sub(hTop, P), up));
      // (with the rig's own stick, w 0, the legs still steer it)
      {
        const [F, O, U] = STICK_HOLD.top;
        const want = add(add(P, mul(fwd, F)), add(mul(up, U), mul(lft, side * O)));
        // the butt round the heel toward there (the top hand KNOB_IN or more below it), eased in by w; and of the
        // places near that, the nearest whose shaft clears his legs (STICK_LEGS: the pads and pants round the rig's
        // thigh and shin, and the shaft short of the blade, which works in by his skates)
        const goal0 = sub(want, mul(norm(sub(b, want)), -st.t[top]));
        let butt = null, bestC = Infinity;
        for (const du of STICK_LEGS.du) for (const dv of STICK_LEGS.dv) for (const dz of STICK_LEGS.dz) {
          const g = add(lerp3(a, goal0, w), add(add(mul(lft, side * du), mul(fwd, dv)), mul(up, dz)));
          const bt = add(b, mul(norm(sub(g, b)), L)), dn = norm(sub(b, bt)), lo = sub(b, mul(dn, STICK_LEGS.blade));
          let c = (du * du + dv * dv + dz * dz) / STICK_LEGS.move ** 2;
          for (const [h, k, r] of [[RJ.hipL, RJ.knL, STICK_LEGS.thigh], [RJ.knL, RJ.anL, STICK_LEGS.shin], [RJ.hipR, RJ.knR, STICK_LEGS.thigh], [RJ.knR, RJ.anR, STICK_LEGS.shin]]) {
            if (!J[h] || !J[k]) continue;
            const pen = r - segDist(bt, lo, J[h], J[k]);
            if (pen > 0) c += (pen / 0.03) ** 2;
          }
          if (c < bestC) { bestC = c; butt = bt; }
        }
        const d = norm(sub(b, butt));
        // with the blade in close the stick stands up and the butt goes high: the top hand then holds it lower down,
        // as near the place as the shaft passes (never past STICK_HOLD.choke of its length)
        const tTop = st.t[top] + (Math.max(st.t[top], Math.min(L * STICK_HOLD.choke, dot(sub(want, butt), d))) - st.t[top]) * w;
        // the bottom hand to where its arm is nearly straight, nearest the rig's place
        const shB = J[RJ['sh' + bot]], arm = (ARM_LEN.u + ARM_LEN.f) * FT * RINK_BODY;
        const R = STICK_HOLD.reach * arm, m = sub(shB, butt), tc = dot(m, d), q2 = dot(m, m) - tc * tc;
        let tb = tc + Math.sqrt(Math.max(0, R * R - q2));
        tb = Math.max(tTop + STICK_HOLD.gap, Math.min(L - 1, tb));
        st = { butt, d, L, t: { [top]: tTop, [bot]: Math.max(tTop + STICK_HOLD.gap * w, st.t[bot] + (tb - st.t[bot]) * w) } };
      }
    }
  }
  J.figStick = st;
  return st;
}
// The butt of the stick the figure holds (the rig's, but for a carry)
export function figureButt(J) {
  const st = figureStick(J);
  return st ? st.butt : J[RJ.butt];
}

// The way a bent limb's middle joint points, off the line from its root to its end, or `fallback` when it's nearly
// straight. ⚠ The rig's straight arm wanders a little either side of its line, and taken as it is the elbow's way
// swung half a turn from frame to frame and spun the forearm with it (and turned the grip on the stick over a quarter
// of the time). So the bend counts only once it's real, about 15 degrees, and the fallback is the way a relaxed
// elbow or knee points.
function bendOf(root, mid, end, fallback) {
  const ax = sub(end, root), L = len(ax);
  const off = L > 1e-6 ? ortho(sub(mid, root), mul(ax, 1 / L)) : [0, 0, 0];
  const w = smooth(0.07, 0.2, len(off) / Math.max(L, 1e-6));
  const f = norm(fallback), o = len(off) > 1e-9 ? norm(off) : f;
  return norm(add(mul(o, w), mul(f, 1 - w)));
}
// A bone from a to b, its bend `z`, scaled whole to reach: the frame and the scale (feet a bind metre). Never thinner
// than LIMB_MIN of the body's scale: the rig folds a limb short in a few poses (a goalie's stacked pads, a hook thrown
// across him), and scaled whole the figure's leg came out half as thick. Short of that it reaches past the joint and
// the skinning folds the overlap there. `end` pins such a bone at b instead of a, so a forearm still meets its wrist
// and a shin its ankle, and the elbow or the knee, under the pads, takes the overlap.
export const LIMB_MIN = 0.82;
function boneTo(a, b, z, figLen, k0, end = false) {
  const F = frameOf(sub(b, a), z), k = Math.max(LIMB_MIN * k0, len(sub(b, a)) / figLen);
  return { F, k, o: end ? sub(b, mul(F[1], figLen * k)) : a };
}

export const RINK_ROW_FLOATS = FIGURE_BONE_COUNT * 12;
// The figure's rows for one man's rig. `J` is W.rigOf(b) (21 points, or a ragdoll's 18; feet, Z up). `grip` is
// kept per man between frames by the caller: where each hand on the stick put its elbow last frame (stickElbow), and
// L and R, which way round each hand holds the stick (true: the thumb up the shaft, STICK_TURN). `hk` is his
// hands' scale (figure.js handScaleOf with his key: a glove's bigger), a number or { L, R }.
export function rinkFigureRows(J, out = new Float32Array(RINK_ROW_FLOATS), grip = null, hk = null) {
  rowsOnce(J, out, grip, hk);
  return out;
}

// Where a hand on the stick puts its elbow (feet). The arm keeps its lengths (the figure's shoulder to the rig's
// elbow, and the rig's elbow to the wrist), and the elbow goes somewhere round the circle those reach from the
// shoulder to the wrist: the place that costs least by ELBOW_TUNE. The wrist sits off the shaft on the elbow's side
// (the hand's turned about the shaft to face it), so each place has its own wrist, and its own forearm turn and wrist
// bend, both measured the way forearmTwist measures the rows. Also returned: the elbow off the shoulder in the
// chest's frame, which the caller keeps for next frame.
function stickElbow(S, sh0, elRig, stick, G, k, T, J, prev, rows) {
  const E = ELBOW_TUNE, side = S === 'L' ? 1 : -1;
  let best = null;
  if (!RINK_ARMS.solve) { const b = elbowRound(S, sh0, elRig, stick, G, k, T, J, null, rows, sh0, 0, null); return { ...b, sh: sh0, ri: 0, n: 0 }; }
  // all round every so often, else round last frame's elbow
  const full = !prev || prev.n % E.every === 0;
  for (let ri = 0; ri < E.reach.length; ri++) {
    if (!full && Math.abs(ri - prev.ri) > 1) continue;
    const p = E.reach[ri];
    // forward round the ribs
    const shp = add(sh0, mul(T.che[2], p));
    const b = elbowRound(S, shp, elRig, stick, G, k, T, J, prev && prev.rel, rows, sh0, E.reachW * (p / E.reach[E.reach.length - 1]) ** 2, full ? undefined : prev.i);
    if (!best || b.c < best.c) best = { ...b, sh: shp, ri };
  }
  best.n = (prev ? prev.n : 0) + 1;
  return best;
}
// One reach's circle: all round (`around` undefined), a few places either side of place `around`, or (null) only the
// rig's own elbow.
function elbowRound(S, shp, elRig, stick, G, k, T, J, prev, rows, sh0, c0, around) {
  const rigOnly = around === null;
  const E = ELBOW_TUNE, side = S === 'L' ? 1 : -1, dd = stick.d;
  // The hand turned round the shaft so it lines up with the forearm: its own line (the bind's up) square to the shaft
  // pointing the way the forearm does, so the wrist bends only along the shaft, which the elbow then keeps small. (It
  // had the back of the hand toward the elbow, which bent the wrist back 20 degrees and over 40 to the side on every
  // frame.) The wrist is off the shaft toward the back of the hand (G.out), so it takes the turn twice to settle.
  const ux = G.Ff[0][1], uz = G.Ff[2][1], ur = Math.hypot(ux, uz) || 1, ca = uz / ur, sa = ux / ur;
  const wrOf = (el) => {
    let o = ortho(sub(el, stick.at), dd);
    if (len(o) < 1e-6) o = ortho(mul(T.che[2], -1), dd);
    let bk = norm(o), wr = add(stick.at, mul(bk, G.out * k));
    for (let it = 0; it < 2; it++) {
      let n = ortho(sub(el, wr), dd);
      if (len(n) < 1e-6) break;
      n = norm(n);
      bk = norm(sub(mul(n, ca), mul(cross(dd, n), sa)));
      wr = add(stick.at, mul(bk, G.out * k));
    }
    return { bk, wr };
  };
  // (the figure's own arm, full length: the rig's arms are its old body's, shorter, and held to them the figure's
  // folded up and kept the stick in against his belly)
  const w0 = wrOf(elRig).wr, Lu = ARM_LEN.u * k, Lf = ARM_LEN.f * k;
  const D0 = sub(w0, shp), D = Math.max(1e-6, len(D0)), u = mul(D0, 1 / D);
  // the circle: its middle a along the shoulder-to-wrist line, its radius rho (none when the arm can't reach)
  const a = D >= Lu + Lf ? D * Lu / (Lu + Lf) : D <= Math.abs(Lu - Lf) ? Lu : (D * D + Lu * Lu - Lf * Lf) / (2 * D);
  const rho = Math.sqrt(Math.max(0, Lu * Lu - a * a));
  let e1 = ortho(mul(T.che[2], -1), u);
  if (len(e1) < 1e-3) e1 = ortho(T.che[1], u);
  e1 = norm(e1);
  const e2 = cross(u, e1), mid = add(shp, mul(u, a));
  const rel = (el) => { const v = sub(el, shp); return [dot(v, T.che[0]), dot(v, T.che[1]), dot(v, T.che[2])]; };
  const P = J[RJ.pelvis], N = J[RJ.neck], spine = sub(N, P), sl = Math.max(1e-6, len(spine));
  const Ff = FIG_FRAME.farm, Rc = turnOf(T.che, I3);
  let best = null;
  const tries = rigOnly ? [0] : around === undefined ? [...Array(E.n).keys()] : Array.from({ length: 2 * E.near + 1 }, (_, j) => (around + j - E.near + E.n) % E.n);
  for (const i of tries) {
    const ph = (2 * Math.PI * i) / E.n;
    let dir = add(mul(e1, Math.cos(ph)), mul(e2, Math.sin(ph)));
    if (rigOnly) { const o = ortho(sub(elRig, mid), u); dir = len(o) > 1e-6 ? norm(o) : e1; }
    const el = rigOnly ? elRig : add(mid, mul(dir, rho)), { bk, wr } = wrOf(el);
    // the hand's turn (bind to rink) and the forearm's, as the rows will have them
    const H = [cross(dd, bk), dd, bk], Fd = frameOf(sub(wr, el), bendOf(shp, el, wr, dir));
    const R = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
    for (let b = 0; b < 3; b++) {
      const w = [0, 1, 2].map((c) => H[0][c] * G.Ff[0][b] + H[1][c] * G.Ff[1][b] + H[2][c] * G.Ff[2][b]);
      const fj = [dot(Fd[0], w), dot(Fd[1], w), dot(Fd[2], w)];
      for (let r = 0; r < 3; r++) R[r][b] = Ff[0][r] * fj[0] + Ff[1][r] * fj[1] + Ff[2][r] * fj[2];
    }
    const qw = Math.sqrt(Math.max(0, 1 + R[0][0] + R[1][1] + R[2][2])) / 2, qy = (R[0][2] - R[2][0]) / (4 * Math.max(qw, 1e-6));
    let tw = 2 * Math.atan2(qy, qw);
    if (tw > Math.PI) tw -= 2 * Math.PI;
    if (tw < -Math.PI) tw += 2 * Math.PI;
    tw *= side;
    // the wrist's bend: the hand's own line up to the wrist against the forearm's
    const up = [0, 1, 2].map((c) => H[0][c] * G.Ff[0][1] + H[1][c] * G.Ff[1][1] + H[2][c] * G.Ff[2][1]);
    const bend = Math.acos(Math.max(-1, Math.min(1, dot(norm(up), norm(sub(el, wr))))));
    // and which way: back (the forearm toward the back of the hand, + ) or forward, and to the thumb's side or the
    // little finger's
    const fa = norm(sub(el, wr)), axis = (b) => [0, 1, 2].map((c) => H[0][c] * G.Ff[0][b] + H[1][c] * G.Ff[1][b] + H[2][c] * G.Ff[2][b]);
    const ext = Math.atan2(dot(fa, mul(axis(0), side)), dot(fa, norm(up))), dev = Math.atan2(dot(fa, axis(2)), dot(fa, norm(up)));
    let c = c0 + (tw / E.twist) ** 2 + (bend / E.bend) ** 2 + E.rigW * (len(sub(el, elRig)) / E.rig) ** 2;
    // past what a forearm turns, it's out of the question
    if (Math.abs(tw) > E.turnMax) c += ((Math.abs(tw) - E.turnMax) / 0.1) ** 2;
    // and the shoulder's roll: an elbow points only where a shoulder can turn it
    const ro = rollOf(Rc, turnOf(frameOf(sub(el, shp), bendOf(shp, el, wr, dir)), FIG_FRAME.uarm), side);
    c += E.rollW * ((ro - E.rollMid) / 1) ** 2;
    if (ro < E.roll[0]) c += ((E.roll[0] - ro) / 0.1) ** 2;
    if (ro > E.roll[1]) c += ((ro - E.roll[1]) / 0.1) ** 2;
    const r = rel(el);
    if (prev) c += E.holdW * (Math.hypot(r[0] - prev[0], r[1] - prev[1], r[2] - prev[2]) / E.hold) ** 2;
    // not into his body: off the line of his spine, and not up past his shoulder
    const t = Math.max(0, Math.min(sl, dot(sub(el, P), spine) / sl)), dB = len(sub(el, add(P, mul(spine, t / sl))));
    if (dB < E.body) c += ((E.body - dB) / 0.12) ** 2;
    if (r[1] > 0.15) c += ((r[1] - 0.15) / 0.25) ** 2;
    const ahead = dot(sub(el, wr), T.pel[2]) + E.behind;
    if (ahead > 0) c += (ahead / E.behindW) ** 2;
    // not through his sweater: the arm's line kept E.clear outside it
    const dc = armDepth(rows, shp, el, wr) + E.clear;
    if (dc > 0) c += E.clipW * (dc / 0.03) ** 2;
    // tucked at his side: out from his middle no further than the shoulder and a little
    const out = Math.abs(dot(sub(el, T.sh), T.che[0])) - Math.abs(dot(sub(shp, T.sh), T.che[0])) - E.tuck;
    if (out > 0) c += (out / E.tuckW) ** 2;
    if (!best || c < best.c) best = { c, el, wr, bk, dir, tw, bend, ext, dev, rel: r, i };
  }
  return best;
}

// The torso's three frames and the head's, as rowsOnce and the gate want them.
export function torsoOf(J) {
  const P = J[RJ.pelvis], C = J[RJ.chest], N = J[RJ.neck];
  const sh = mul(add(J[RJ.shL], J[RJ.shR]), 0.5);
  const pel = levelFrame(sub(J[RJ.hipL], J[RJ.hipR]), sub(C, P));
  let che = levelFrame(sub(J[RJ.shL], J[RJ.shR]), sub(N, C));
  // with both hands on the stick his chest turns toward them, as a player's does (David's reference, 2026-12-18): the
  // bottom shoulder comes round to the arm reaching across him, so it isn't drawn through his chest. Part of the way
  // (CHEST_TURN.k), and never past CHEST_TURN.max.
  const sL = onStick(J, 'L'), sR = onStick(J, 'R');
  if (RINK_ARMS.solve && sL && sR) {
    const m = ortho(sub(mul(add(sL.at, sR.at), 0.5), sh), che[1]);
    if (len(m) > 1e-3) {
      const a = Math.atan2(dot(cross(che[2], norm(m)), che[1]), dot(che[2], norm(m)));
      const y = Math.max(-CHEST_TURN.max, Math.min(CHEST_TURN.max, a * CHEST_TURN.k)), c = Math.cos(y), s = Math.sin(y);
      const turn = (v) => add(add(mul(v, c), mul(cross(che[1], v), s)), mul(che[1], dot(che[1], v) * (1 - c)));
      che = [turn(che[0]), che[1], turn(che[2])];
    }
  }
  const spi = torsoFrame(add(pel[1], che[1]), add(pel[0], che[0]));
  // the head as gl/arena-mesh.js buildBody faces it: where he looks, or his front a little down
  const U = norm(sub(N, P)), F = cross(norm(ortho(sub(J[RJ.shL], J[RJ.shR]), U)), U);
  const look = J.meta && J.meta.look ? norm(J.meta.look) : norm([F[0], F[1], F[2] * 0.4 - 0.05]);
  const Sd = norm(cross([0, 0, 1], look)), Uh = cross(look, Sd);
  const hc = add(add(J[RJ.head], mul(look, HEAD_AT[0])), mul(Uh, HEAD_AT[1]));
  return { pel, che, spi, sh, head: { F: [Sd, Uh, look], at: hc } };
}

function rowsOnce(J, out, grip, handK) {
  const k = FT * RINK_BODY;
  const T = torsoOf(J);
  // the torso: the pelvis on the rig's pelvis, the chest's shoulders on the rig's, the spine between
  put(out, FIGURE_BONE.pelvis, T.pel, J[RJ.pelvis], I3, FIG_JOINT.pelvis, one(k));
  put(out, FIGURE_BONE.chest, T.che, T.sh, I3, FIG_SHOULDERS, one(k));
  const sp = mul(add(carry(T.pel, J[RJ.pelvis], FIG_JOINT.pelvis, k, FIG_JOINT.spine), carry(T.che, T.sh, FIG_SHOULDERS, k, FIG_JOINT.spine)), 0.5);
  put(out, FIGURE_BONE.spine, T.spi, sp, I3, FIG_JOINT.spine, one(k));
  // the head where the arena's goes, and the neck from the chest's neck to the head's, scaled to reach
  const hk = HEAD_S, hA = [RINK_HEAD_A[0], RINK_HEAD_A[1] + FACE_UP, RINK_HEAD_A[2]];
  put(out, FIGURE_BONE.head, T.head.F, T.head.at, I3, hA, one(hk));
  const n0 = carry(T.che, T.sh, FIG_SHOULDERS, k, FIG_JOINT.neck), n1 = carry(T.head.F, T.head.at, hA, hk, FIG_JOINT.head);
  // (a ragdoll's head drifts from its neck: the reach is let run to twice and more before it stops)
  const nk = Math.max(0.7 * k, Math.min(2.4 * k, len(sub(n1, n0)) / FIG_LEN.neck));
  put(out, FIGURE_BONE.neck, torsoFrame(sub(n1, n0), T.che[0]), n0, I3, FIG_JOINT.neck, one(nk));

  // how far each shoulder came forward (feet), for its collarbone
  const reach = { L: null, R: null };
  for (const S of ['L', 'R']) {
    // the legs: from the figure's hip to the rig's knee and ankle, the knee pointing the way it bends (forward when
    // straight), and the foot flat on the skate's sole
    const hip = carry(T.pel, J[RJ.pelvis], FIG_JOINT.pelvis, k, FIG_JOINT['thigh' + S]);
    const kn = J[RJ['kn' + S]], an = J[RJ['an' + S]], toe = J[RJ['toe' + S]];
    const side = S === 'L' ? 1 : -1;
    const kz = bendOf(hip, kn, an, add(T.pel[2], mul(T.pel[0], side * 0.15)));
    const th = boneTo(hip, kn, kz, FIG_LEN.thigh, k), sh = boneTo(kn, an, kz, FIG_LEN.shin, k, true);
    put(out, FIGURE_BONE['thigh' + S], th.F, hip, FIG_FRAME.thigh, FIG_JOINT['thigh' + S], one(th.k));
    put(out, FIGURE_BONE['shin' + S], sh.F, sh.o, FIG_FRAME.shin, FIG_JOINT['shin' + S], one(sh.k));
    const fr = footFrame(an, toe, kn), foot = [norm(fr.Y), norm(fr.Z), norm(fr.X)];
    put(out, FIGURE_BONE['foot' + S], foot, an, I3, FIG_JOINT['foot' + S], one(k));
    put(out, FIGURE_BONE['toe' + S], foot, an, I3, FIG_JOINT['foot' + S], one(k));

    // the arms: from the figure's shoulder to the rig's elbow, then to the wrist, which is on the stick's grip or
    // short of the rig's hand point along the forearm; the elbow pointing the way it bends (back when straight)
    const sh0 = carry(T.che, T.sh, FIG_SHOULDERS, k, FIG_JOINT['uarm' + S]);
    let shp = sh0;
    const elR = J[RJ['el' + S]], ha = J[RJ['ha' + S]]; let stick = onStick(J, S); const hd = 'hand' + S;
    let wr, handRow, el = elR, hint = add(mul(T.che[2], -1), mul(T.che[0], side * 0.5));
    if (stick) {
      // round the shaft: the grip's hole on the shaft's line at the hand, the thumb toward the blade, the wrist out
      // toward the elbow it picks
      const isTop = !!onStick(J, S === 'L' ? 'R' : 'L') && stick.t < onStick(J, S === 'L' ? 'R' : 'L').t, alone = !onStick(J, S === 'L' ? 'R' : 'L');
      // the shaft's tilt across the palm: the hand's own (top or bottom) to start, or last frame's, then moved by
      // as much as the wrist would bend to the side and solved again, so the wrist stays straight (a grip shifts in
      // the hand that much); in steps of GRIP_SHIFT.step, so the binds kept stay few
      const hkS = handK == null ? HK_FIT : typeof handK === 'number' ? handK : handK[S] ?? HK_FIT, was = grip && grip['el' + S];
      const q = (x) => Math.round(Math.max(GRIP_SHIFT.lo, Math.min(GRIP_SHIFT.hi, x)) / GRIP_SHIFT.step) * GRIP_SHIFT.step;
      let tilt = q(was && was.tilt !== undefined ? was.tilt : isTop || alone ? GRIP_TILT : GRIP_TILT_LOW);
      let G = gripBind(S, hkS, tilt);
      // the top hand on a stick stood up (the blade in by his skates) holds it thumb up, as a staff: thumb down a
      // shaft that steep only reaches with the elbow up past his ear. Turned past STICK_TURN[1] of straight down,
      // back under STICK_TURN[0], so it doesn't flicker.
      const other = onStick(J, S === 'L' ? 'R' : 'L'), steep = -stick.d[2];
      const turned = !!other && stick.t < other.t && (grip && grip[S] ? steep > STICK_TURN[0] : steep > STICK_TURN[1]);
      if (grip) grip[S] = turned;
      if (turned) stick = { ...stick, d: mul(stick.d, -1) };
      let sol = stickElbow(S, shp, elR, stick, G, k, T, J, was, out);
      if (Math.abs(sol.dev) > GRIP_SHIFT.step * 3) {
        const t2 = q(tilt + sol.dev);
        if (t2 !== tilt) { tilt = t2; G = gripBind(S, hkS, tilt); sol = stickElbow(S, shp, elR, stick, G, k, T, J, was, out); }
      }
      el = sol.el; wr = sol.wr; hint = sol.dir; shp = sol.sh; reach[S] = sub(sol.sh, sh0);
      if (grip) grip['el' + S] = { rel: sol.rel, i: sol.i, ri: sol.ri, n: sol.n, ext: sol.ext, dev: sol.dev, tw: sol.tw, tilt };
      handRow = () => put(out, FIGURE_BONE[hd], [cross(stick.d, sol.bk), stick.d, sol.bk], stick.at, G.Ff, G.foot, one(k));
    } else {
      if (grip) grip['el' + S] = null;
      wr = sub(ha, mul(norm(sub(ha, elR)), PALM_IN * k));
      handRow = null;
    }
    // a relaxed elbow points back and out
    const ez = bendOf(shp, el, wr, hint);
    const ua = boneTo(shp, el, ez, FIG_LEN.uarm, k), fa = boneTo(el, wr, ez, FIG_LEN.farm, k, true);
    put(out, FIGURE_BONE['uarm' + S], ua.F, shp, FIG_FRAME.uarm, FIG_JOINT['uarm' + S], one(ua.k));
    put(out, FIGURE_BONE['farm' + S], fa.F, fa.o, FIG_FRAME.farm, FIG_JOINT['farm' + S], one(fa.k));
    // a free hand carries on along its forearm, turned as it is
    if (handRow) handRow();
    else put(out, FIGURE_BONE[hd], fa.F, wr, FIG_FRAME.farm, FIG_JOINT[hd], one(k));
  }
  // every bone past the skeleton rides the pelvis, but the collarbones, which the shoulders are weighted to, ride the chest,
  // each moved forward with its shoulder when that arm reaches across him (stickElbow)
  for (let b = FIGURE_BONES.length; b < FIGURE_BONE_COUNT; b++) {
    const src = b === FIGURE_BONE.clavL || b === FIGURE_BONE.clavR ? FIGURE_BONE.chest : FIGURE_BONE.pelvis;
    out.set(out.subarray(src * 12, src * 12 + 12), b * 12);
    const r = b === FIGURE_BONE.clavL ? reach.L : b === FIGURE_BONE.clavR ? reach.R : null;
    if (r) for (let i = 0; i < 3; i++) out[b * 12 + i * 4 + 3] += r[i] * FT_M;
  }
  return out;
}

// Where each of the rig's joints that the figure takes as its own ends up, for the gate and for anything laid on
// him: the figure's knee, ankle, elbow and wrist (feet). The knees, ankles and elbows are the rig's.
export function figureJoints(rows) {
  const at = (b, p) => atRow(rows, FIGURE_BONE[b], p);
  const o = {};
  for (const S of ['L', 'R']) {
    o['hip' + S] = at('thigh' + S, FIG_JOINT['thigh' + S]);
    o['kn' + S] = at('thigh' + S, FIG_JOINT['shin' + S]);
    o['an' + S] = at('shin' + S, FIG_JOINT['foot' + S]);
    o['sh' + S] = at('uarm' + S, FIG_JOINT['uarm' + S]);
    o['el' + S] = at('uarm' + S, FIG_JOINT['farm' + S]);
    o['wr' + S] = at('farm' + S, FIG_JOINT['hand' + S]);
  }
  return o;
}

// His build as the figure's: heavier the heavier he is (rink/sim.js makeBody `mass`, about 0.86 to 1.17), in tenths
// so men share meshes.
export function rinkFigureFit(b) {
  const m = b?.mass ?? 1;
  return { weight: Math.round(Math.max(0.3, Math.min(0.85, 0.5 + (m - 0.95) * 1.1)) * 10) / 10, build: 'average' };
}


